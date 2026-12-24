import { afterEach, expect, it } from "vitest";
import {
  mkdtemp,
  mkdir,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CodeSnippetsClient } from "../src/client.js";
import { runCli } from "../src/cli.js";
import { server, json } from "./helpers.js";

const clean: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  await Promise.all(clean.splice(0).map((f) => f()));
});
async function folder() {
  const dir = await mkdtemp(join(tmpdir(), "snippets-backup-"));
  clean.push(() => rm(dir, { recursive: true, force: true }));
  return dir;
}
const settings = {
  prefix: "evt",
  options: { evt_org: "Área", evt_mail: { from: "a@example.test" } },
  user_meta: [{ user_id: 3, key: "evt_area", value: [7] }],
  terms: { evt_topic: [{ term_id: 7, slug: "one" }] },
  post_types: { evt_event: 2 },
  omitted: ["evt_mail.password"],
};
const wxr = (type: string, count: number) =>
  `<?xml version="1.0" encoding="UTF-8" ?>\n<rss><channel>${`<item><wp:post_type><![CDATA[${type}]]></wp:post_type></item>`.repeat(count)}</channel></rss>\n`;

async function site(
  answers: {
    settings?: unknown;
    status?: number;
    xml?: string;
    xmlStatus?: number;
    location?: string;
  } = {},
) {
  const requests: string[] = [];
  const s = await server((req, res) => {
    const url = new URL(req.url!, "http://test");
    requests.push(url.pathname + url.search);
    if (url.searchParams.has("rest_route"))
      return json(res, answers.settings ?? settings, answers.status);
    if (answers.location) {
      res.writeHead(302, { location: answers.location });
      return res.end();
    }
    res.writeHead(answers.xmlStatus ?? 200, { "content-type": "text/xml" });
    res.end(answers.xml ?? wxr("evt_event", 2));
  });
  clean.push(s.close);
  const env = {
    WP_URL: s.url,
    WP_ALLOW_HTTP: "true",
    WP_AUTH: "session",
    WP_COOKIE: "a=b",
    WP_NONCE: "n",
  };
  return { requests, env };
}
const run = (output: string, env: Record<string, string>, prefix = "evt") =>
  runCli(["backup", "--prefix", prefix, "--output", output], env);

it("saves the settings and the native export of each post type in a new folder", async () => {
  const { env, requests } = await site();
  const parent = join(await folder(), "backups");
  const result = (await run(parent, env)) as { output: string };
  expect(result).toEqual({
    output: result.output,
    entries: { evt_event: 2 },
    options: 2,
    user_meta: 1,
    terms: 1,
    omitted: ["evt_mail.password"],
  });
  expect(await readdir(parent)).toHaveLength(1);
  expect(result.output).toMatch(/\d{4}-\d\d-\d\dT\d{6}Z$/);
  expect(
    JSON.parse(await readFile(join(result.output, "settings.json"), "utf8")),
  ).toEqual(settings);
  expect(await readFile(join(result.output, "evt_event.xml"), "utf8")).toBe(
    wxr("evt_event", 2),
  );
  expect(requests).toEqual([
    "/?rest_route=%2Fcode-snippets-client%2Fv1%2Fbackup&prefix=evt",
    "/wp-admin/export.php?download=true&content=evt_event",
  ]);
});

it.skipIf(process.platform === "win32")(
  "keeps the copy readable only by its owner",
  async () => {
    const { env } = await site();
    const { output } = (await run(await folder(), env)) as { output: string };
    expect((await stat(output)).mode & 0o777).toBe(0o700);
    for (const file of await readdir(output))
      expect((await stat(join(output, file))).mode & 0o777).toBe(0o600);
  },
);

it("downloads no export when the site has no entries", async () => {
  const { env, requests } = await site({
    settings: { ...settings, post_types: {} },
  });
  const { output } = (await run(await folder(), env)) as { output: string };
  expect(await readdir(output)).toEqual(["settings.json"]);
  expect(requests).toHaveLength(1);
});

it.each([
  ["fewer entries than the site reports", { xml: wxr("evt_event", 1) }],
  ["another post type", { xml: wxr("post", 9) }],
  ["a truncated export", { xml: wxr("evt_event", 2).slice(0, -9) }],
  ["a login page", { xml: "<!DOCTYPE html><title>Login</title>" }],
  ["a redirect to the login", { location: "/wp-login.php" }],
  ["a denied export", { xmlStatus: 403 }],
  ["an unexpected settings response", { settings: { options: {} } }],
  [
    "an invalid post type",
    { settings: { ...settings, post_types: { "../x": 1 } } },
  ],
])("writes nothing after %s", async (_, answers) => {
  const { env } = await site(answers);
  const parent = await folder();
  await expect(run(parent, env)).rejects.toMatchObject({
    name: "CodeSnippetsError",
  });
  expect(await readdir(parent)).toEqual([]);
});

it("explains that the site lacks the backup snippet", async () => {
  const { env } = await site({ status: 404 });
  await expect(run(await folder(), env)).rejects.toMatchObject({
    status: 404,
    message: expect.stringContaining("snippets/backup.php"),
  });
});

it("leaves no partial copy when it cannot be put in place", async () => {
  const { env } = await site();
  const parent = await folder();
  const second = (offset: number) =>
    new Date(Date.now() + offset * 1000)
      .toISOString()
      .slice(0, 19)
      .replaceAll(":", "") + "Z";
  const taken = Array.from({ length: 15 }, (_, i) => second(i));
  for (const name of taken) {
    await mkdir(join(parent, name));
    await writeFile(join(parent, name, "previous"), "keep");
  }
  await expect(run(parent, env)).rejects.toThrow();
  expect((await readdir(parent)).sort()).toEqual(taken);
  expect(await readFile(join(parent, taken[0]!, "previous"), "utf8")).toBe(
    "keep",
  );
});

it("requires a prefix and a folder, and only for backup", async () => {
  const { env, requests } = await site();
  const dir = await folder();
  for (const args of [
    ["backup"],
    ["backup", "--prefix", "evt"],
    ["backup", "--output", dir],
    ["backup", "7", "--prefix", "evt", "--output", dir],
    ["backup", "--prefix", "evt_", "--output", dir],
    ["backup", "--prefix", "%", "--output", dir],
    ["list", "--prefix", "evt"],
  ])
    await expect(runCli(args, env)).rejects.toMatchObject({
      code: "VALIDATION",
    });
  expect(requests).toEqual([]);
});

it("exports content only with a wp-admin session", async () => {
  const client = new CodeSnippetsClient({
    baseUrl: "https://example.test",
    auth: { type: "application-password", username: "u", password: "p" },
  });
  await expect(client.exportContent("evt_event")).rejects.toMatchObject({
    code: "CONFIG",
  });
});
