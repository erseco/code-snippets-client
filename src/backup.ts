import { mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { CodeSnippetsClient } from "./client.js";
import { CodeSnippetsError } from "./errors.js";

/** Registered on the site by `snippets/backup.php`. */
const ROUTE = "/code-snippets-client/v1/backup";

interface Settings {
  options: Record<string, unknown>;
  user_meta: unknown[];
  terms: Record<string, unknown[]>;
  /** Entries per post type, as counted by the site. */
  post_types: Record<string, number>;
  /** Paths of the credentials that stayed on the site. */
  omitted: string[];
}

function isSettings(value: unknown): value is Settings {
  const map = (v: unknown) => !!v && typeof v === "object" && !Array.isArray(v);
  const s = value as Settings;
  return (
    map(s) &&
    map(s.options) &&
    map(s.terms) &&
    map(s.post_types) &&
    Array.isArray(s.user_meta) &&
    Array.isArray(s.omitted)
  );
}

/**
 * Save the data of one application in a new folder of `parent`. Everything is
 * downloaded and checked first, so a folder that exists is a complete copy.
 */
export async function backup(
  client: CodeSnippetsClient,
  prefix: string,
  parent: string,
) {
  const settings = await client
    .rest(ROUTE, { query: { prefix } })
    .catch((error: unknown) => {
      if (error instanceof CodeSnippetsError && error.status === 404)
        throw new CodeSnippetsError(
          "HTTP",
          "The site has no backup route; install snippets/backup.php first (HTTP 404)",
          404,
        );
      throw error;
    });
  if (!isSettings(settings))
    throw new CodeSnippetsError("RESPONSE", "Invalid backup response");
  const files = new Map([
    ["settings.json", JSON.stringify(settings, null, 2) + "\n"],
  ]);
  for (const [type, count] of Object.entries(settings.post_types)) {
    const xml = await client.exportContent(type);
    // WordPress exports other content when the type is missing or not exportable.
    const found =
      xml.split(`<wp:post_type><![CDATA[${type}]]></wp:post_type>`).length - 1;
    if (!(found >= count))
      throw new CodeSnippetsError(
        "RESPONSE",
        `Incomplete export of ${type}: ${found} of ${count} entries`,
      );
    files.set(`${type}.xml`, xml);
  }
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- --output names the folder; post types are validated.
  await mkdir(parent, { recursive: true });
  const partial = await mkdtemp(join(parent, ".partial-"));
  const stamp = new Date().toISOString().slice(0, 19).replaceAll(":", "");
  const output = join(parent, `${stamp}Z`);
  try {
    for (const [name, content] of files)
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- --output names the folder; post types are validated.
      await writeFile(join(partial, name), content, { mode: 0o600 });
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- --output names the folder; post types are validated.
    await rename(partial, output);
  } catch (error) {
    await rm(partial, { recursive: true, force: true });
    throw error;
  }
  return {
    output,
    entries: settings.post_types,
    options: Object.keys(settings.options).length,
    user_meta: settings.user_meta.length,
    terms: Object.values(settings.terms).flat().length,
    omitted: settings.omitted,
  };
}
