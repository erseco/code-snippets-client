// Backup command against the disposable WordPress; called by integration.mjs.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runCli } from "../dist/cli.js";
import { CodeSnippetsClient } from "../dist/index.js";

const route = "/code-snippets-client/v1/backup";
const fixtures = `
$parent = wp_insert_term( 'Parent', 'bkt_topic' );
$child = wp_insert_term( 'Child', 'bkt_topic', array( 'parent' => $parent['term_id'] ) );
update_term_meta( $child['term_id'], 'color', 'blue' );
foreach ( array( 'publish', 'draft', 'trash' ) as $status ) {
	$post = wp_insert_post( array( 'post_type' => 'bkt_item', 'post_title' => $status, 'post_status' => $status, 'meta_input' => array( '_bkt_kind' => $status ) ) );
	wp_set_object_terms( $post, array( $child['term_id'] ), 'bkt_topic' );
}
update_option( 'bkt_settings', array( 'label' => 'Área «x»', 'secretary' => 'kept', 'mail' => array( 'smtpPassword' => 'hidden-value', 'secret' => '' ) ) );
update_option( 'bkt_api_key', 'hidden-value' );
update_option( 'bkt_sync_lock', 1 );
update_option( 'bktother', 'hidden-value' );
update_user_option( 1, 'bkt_area', array( 7 ) );
update_user_meta( 1, 'bkt_seen', 'yes' );
update_user_meta( 1, 'other_bkt_seen', 'hidden-value' );`;
const cleanup = `
foreach ( get_posts( array( 'post_type' => 'bkt_item', 'post_status' => array( 'publish', 'draft', 'trash' ), 'numberposts' => -1 ) ) as $post ) { wp_delete_post( $post->ID, true ); }
foreach ( get_terms( array( 'taxonomy' => 'bkt_topic', 'hide_empty' => false, 'fields' => 'ids' ) ) as $term ) { wp_delete_term( $term, 'bkt_topic' ); }
array_map( 'delete_option', array( 'bkt_settings', 'bkt_api_key', 'bkt_sync_lock', 'bktother' ) );
delete_user_option( 1, 'bkt_area' );
delete_user_meta( 1, 'bkt_seen' );
delete_user_meta( 1, 'other_bkt_seen' );`;

export async function testBackup({ client, options, wp, ids }) {
  const parent = mkdtempSync(join(tmpdir(), "snippets-backup-"));
  const env = {
    WP_URL: options.baseUrl,
    WP_ALLOW_HTTP: "true",
    WP_AUTH: "wordpress",
    WP_USERNAME: options.auth.username,
    WP_PASSWORD: options.auth.password,
  };
  const backup = () =>
    runCli(["backup", "--prefix", "bkt", "--output", parent], env);
  const install = async (name, code) => {
    const { id } = await client.create({ name, code });
    ids.push(id);
    assert.equal((await client.activate(id)).active, true);
  };
  await assert.rejects(backup, { status: 404 });
  await install(
    "Backup fixtures",
    `add_action( 'init', static function () {
	register_taxonomy( 'bkt_topic', 'bkt_item', array( 'public' => false, 'hierarchical' => true ) );
	register_post_type( 'bkt_item', array( 'public' => false ) );
} );`,
  );
  await install(
    "Backup route",
    readFileSync("snippets/backup.php", "utf8").replace(/^<\?php/, ""),
  );
  wp("eval", fixtures);
  try {
    const result = await backup();
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- A temporary folder of this test.
    assert.deepEqual(readdirSync(parent).length, 1);
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- A temporary folder of this test.
    assert.deepEqual(readdirSync(result.output).sort(), [
      "bkt_item.xml",
      "settings.json",
    ]);
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- A temporary folder of this test.
    const text = readFileSync(join(result.output, "settings.json"), "utf8");
    assert.doesNotMatch(text, /hidden-value/);
    const saved = JSON.parse(text);
    assert.equal(saved.site, options.baseUrl);
    assert.deepEqual(saved.post_types, { bkt_item: 3 });
    // WordPress caches the hierarchy of a taxonomy in `<taxonomy>_children`.
    delete saved.options.bkt_topic_children;
    assert.deepEqual(Object.keys(saved.options), [
      "bkt_api_key",
      "bkt_settings",
    ]);
    assert.deepEqual(saved.options.bkt_settings, {
      label: "Área «x»",
      secretary: "kept",
      mail: { smtpPassword: null, secret: "" },
    });
    assert.deepEqual(result.omitted, [
      "bkt_api_key",
      "bkt_settings.mail.smtpPassword",
    ]);
    assert.deepEqual(
      saved.user_meta.map(({ user_id, key, value }) => [user_id, key, value]),
      [
        [1, "bkt_seen", "yes"],
        [1, "wp_bkt_area", [7]],
      ],
    );
    const [child, top] = saved.terms.bkt_topic;
    assert.deepEqual(
      [child.name, child.parent, child.meta, top.name],
      ["Child", top.term_id, { color: ["blue"] }, "Parent"],
    );
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- A temporary folder of this test.
    const xml = readFileSync(join(result.output, "bkt_item.xml"), "utf8");
    for (const status of ["publish", "draft", "trash"])
      assert.ok(xml.includes(`<wp:meta_value><![CDATA[${status}]]>`), status);

    const url = `${options.baseUrl}/?rest_route=${route}&prefix=bkt`;
    assert.equal((await fetch(url)).status, 401);
    await assert.rejects(() => client.rest(route, { query: { prefix: "%" } }), {
      status: 400,
    });
    await assert.rejects(() => client.rest(route), { status: 400 });
    wp(
      "user",
      "create",
      "backup_editor",
      "backup_editor@example.test",
      "--role=editor",
      "--user_pass=local-test-only",
    );
    const editor = new CodeSnippetsClient({
      ...options,
      auth: {
        type: "wordpress",
        username: "backup_editor",
        password: "local-test-only",
      },
    });
    await assert.rejects(
      () => editor.rest(route, { query: { prefix: "bkt" } }),
      { status: 403 },
    );
    console.log("PASS: backup command, route permissions and omissions.");
  } finally {
    wp("eval", cleanup);
    try {
      wp("user", "delete", "backup_editor", "--yes");
    } catch {
      /* Created only when the previous assertions pass. */
    }
    rmSync(parent, { recursive: true, force: true });
  }
}
