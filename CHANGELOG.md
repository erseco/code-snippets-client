# Changelog

## Unreleased

## 0.3.1 — 2026-12-25

- Document the CLI through the installed scoped package,
  `node ./node_modules/@erseco/code-snippets-client/dist/bin.js`, instead of
  `npx wp-code-snippets`. That unscoped name is not this package: without the
  client installed, npx could download and run whatever is published under it.
- The `wp-code-snippets` agent skill now stops if the client is missing, and
  checks the project, npm scripts and destination before using credentials.
- Update `domutils` to 4.1.2 in the lockfile. The CLI and library code is
  unchanged.

## 0.3.0 — 2026-12-24

- Add `wp-code-snippets backup --prefix PREFIX --output DIR`, a read-only copy of
  the data of one application before a deployment: the native WordPress export of
  its post types, plus its options, user metadata and terms. It needs the new
  `snippets/backup.php` on the site, included in the package. Credentials stay on
  the site and nothing is written unless the copy is complete.
- Add `CodeSnippetsClient.exportContent(postType)`, the native WordPress export
  (WXR) of a post type.

## 0.2.1 — 2026-11-23

- Remove the npm `overrides` for transitive development dependencies of
  `@wordpress/env` and follow its own dependency ranges. The published package
  is unaffected: `npm audit --omit=dev` reports nothing.
- Test against Code Snippets 4.1.0 as the latest plugin lane, keeping 3.10.2 as
  a fixed lane, and advance the CI WordPress pins to 6.9.12, 7.0.9 and 7.1.5.
  No client change was needed for 4.1.0.
- Add the `wp-code-snippets` agent skill in `skills/`, following the
  [Agent Skills](https://agentskills.io/specification) format, so coding agents
  use the CLI safely. It is not part of the npm package.
- Claude Security scan of `8f177b8` on 2026-10-20 with Claude Mythos 5.1: no
  findings across `src`, `scripts` and `.github`; `tests` and `docs` were
  skipped as non-shipped code.
- Type `validateSnippetInput(input)` as accepting `unknown` and asserting
  `Partial<SnippetInput>`; the runtime check is unchanged.

## 0.2.0 — 2026-10-15

- Add `CodeSnippetsClient.rest(route, { method, body, query })` to call any REST
  route of the same site with the configured authentication, for routes that
  snippets register. Validates the route, method and query before any request;
  errors carry the HTTP status, never the body.
- Export `clientOptions(env)`, the CLI's mapping of `WP_*`/`CAS_*` variables, for
  scripts that build their own client from an explicit `.env`.

## 0.1.7 — 2026-09-19

- Reject updates that change the `code` or `name` of a locked snippet: Code Snippets
  3.10.0+ restores both fields inside `save_snippet()` and still answers HTTP 200.
- Verify those fields after writing, before any activation recovery, so a lock set
  between the read and the write cannot report a silent success.
- Send `locked` only when explicitly supplied, instead of resending the stale value
  read before the write.
- Keep metadata editable while locked and support unlocking and editing in one update.
- Validate the optional `locked` field in responses; 3.9.6 has no locking and omits it.

## 0.1.6 — 2026-09-13

- Expose the existing request timeout through CLI `WP_TIMEOUT_MS`.
- Document timeout and User-Agent configuration for slow CAS/WordPress servers.
- Validate timeout values before networking; preserve the 30000 ms default.

## 0.1.5 — 2026-09-13

- Add an optional `userAgent` client option and CLI `WP_USER_AGENT` configuration.
- Send it consistently on CAS/WordPress login, redirects, nonce retrieval and REST.
- Reject empty or unsafe header values before network access; preserve the runtime default when omitted.

## 0.1.4 — 2026-09-13

- Omit the network query parameter for site/subsite operations. Legacy Code
  Snippets controllers treat the string `false` as true and can read the network
  table instead of the selected subsite. Network requests still send `network=true`;
  JSON write bodies retain explicit booleans.
- Add regression coverage for default and explicit site scope across reads and writes.

## 0.1.3 — 2026-09-13

- Replace Cheerio with its existing htmlparser2 parser for login forms, removing
  15 transitive packages and the deprecated whatwg-encoding installation warning.
- Keep hidden-field decoding, form selection and cross-origin credential guards;
  add regression checks for disabled fields and password inputs outside forms.
- Stop Node from consuming the CLI's --env-file option before CLI validation,
  and exercise the npm launcher on Windows, macOS and Linux.
- Reject deprecated runtime dependencies in the installed-package check.

## [0.1.2] — 2026-09-13

- Start CAS login from the admin URL to avoid Cassify 2.4.9 callback cookie loops.
- Accept Code Snippets 3.9.6 responses without the optional trash-state field.
- Keep latest test-version lanes current through Renovate PRs, preserving the fixed baseline.
- Test WordPress/PHP/plugin compatibility and the fixed 6.9.5/3.9.6 baseline.
- Add an opt-in real Cassify 2.4.9 check against the public pac4j CAS server.

## [0.1.1] — 2026-09-13

- License the project under GPL-3.0-or-later.
- Publish to npm when a GitHub Release is published; attach the tested package.
- Add tokenless Codecov uploads, a coverage badge and a file coverage treemap.
- Require at least 90% project and patch coverage in Codecov.

## [0.1.0] — 2026-09-13

- Typed REST client: list, get, create, update, activate, deactivate, trash,
  restore and permanently delete snippets.
- Application passwords, WordPress login, existing sessions and CAS forms.
- CLI for PHP/JSON files, explicit write confirmation and JSON output for agents.
- Metadata preservation and single-use snippet safeguards.
- Unit, local HTTP, disposable WordPress and installed-package tests.
