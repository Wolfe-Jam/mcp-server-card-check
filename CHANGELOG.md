# Changelog

## 0.7.3 — 2026-11-28

A rate limit (HTTP 429) is no longer counted as a failure. 44 checks, 121 tests.

- **A 429 is a rate limit, not a missing header.** A request answered 429 is retried once, after `Retry-After` (capped at 5 s). If it is still 429, the CORS checks that read it (`hosting.cors-origin` and `-expose` from the GET with `Origin`; `-methods`, `-headers` and `-preflight` from the preflight) are left as **skip** ("rate-limited (HTTP 429): not checked"), not fail. Found in the 2026-11-27 census: 240 of the 244 cards that "lost" CORS since 11-25 were one publisher's preflights answered 429. The census summary gains `json_cards_cors_rate_limited`, the cards whose CORS couldn't be read.
- **Follow-ups from review.** A 429 with no `Retry-After` now waits 1 s before the retry (it retried at once). `hosting.etag` and `catalog.links` treat a 429 the same way (a real broken link still fails). The census re-checks rate-limited rows once more at the end, one at a time with a pause (`RECHECK_PAUSE_MS`, default 2000; `RECHECK=0` turns it off), and each row records the checks left unchecked in `rate_limited`. `json_cards_cors_rate_limited` counts hosted cards only (it also counted catalog-inline cards, 50 a run). README: "skip" means not checked, never passed.
- **Second review.** `card.found` is left not checked when every place the card could be answered 429 (a plain 404 still fails). The re-check replaces a row only when it keeps the same card and leaves fewer checks unchecked, takes its list from the whole file (a resumed run re-checks earlier rows), writes atomically (temp file + rename) and saves every 100 re-checks. Tests for the census re-check run against a local server (`CENSUS_CHECKER` points the probe at `src/` through tsx).

## 0.7.2 — 2026-11-25

Wording only; the checks and `migrate` behave as in 0.7.1. 44 checks, 115 tests.

- **Claims about the spec match its text.** A one-segment `urn:air` id "can't be read the wrong way round" (v0.9 reads it as a name with no kind); it doesn't "read the same in both versions", since the drafts before v0.9 stated the format as `urn:air:{publisher}:{namespace}:{name}`. The single `trustManifest` is the earlier drafts' shape, which a v0.9 consumer treats as unrecognized. The first-incorporation rule is quoted with "publisher-authorized". README, `--help`, the `catalog.trust-manifests` title, and the 0.6.0/0.7.0 notes follow.

## 0.7.1 — 2026-11-24

Docs only; no code changes. 44 checks, 115 tests.

- **The README demo is current:** re-recorded with 0.7.1 (it showed 0.2.0 and 35 checks). Its script is now in the repo (`docs/demo.tape`), so it can be re-recorded with `vhs docs/demo.tape`.
- **README, migrate section:** references in entries whose ids aren't `urn:air` with a domain publisher follow a re-issue (it said "aren't `urn:air`"); the example output is labelled abridged.

## 0.7.0 — 2026-11-24

AI Catalog v0.9 reads an `urn:air` id with two segments after the publisher the other way round from earlier drafts, and defines no way to change an id once published. New `migrate` command re-issues a publisher's ids. 44 checks, 115 tests.

- **New `server-card-check migrate <catalog>`:** with `--order namespace-name`, re-issues `urn:air:{publisher}:{namespace}:{name}` as `urn:air:{publisher}:{name}`, which can't be read the wrong way round (v0.9 reads it as a name with no kind), or as you name it (`--rename`, `--map` shared across catalogs). With `--order name-kind` the ids are valid v0.9 and only renames apply. Without `--order` it refuses to guess. A dry run unless `--out FILE`; a second run changes nothing.
- **Only the publisher's own ids:** a catalog with more than one publisher needs `--publisher`; others' ids and entries stay as they are (§ Catalog Projection). The output names the publisher being re-issued and why each id stays.
- **The former id stays on the new entry** in a namespaced extension. Old entries as stubs are experimental and opt-in (`--stubs-until`), marked with the lifecycle extension proposed (not adopted) in ai-catalog PR #97.
- **Left whole, with a warning:** inline `data` (opaque, may carry a digest or signatures), signed Trust Manifests, and ids outside the entries; a signed catalog is flagged for re-signing.
- **Library:** `mcp-server-card-check/migrate` exports `migrateCatalog`. The main entry now exports `URN_AIR_RE`, the v0.9 `urn:air` pattern the checks use.

## 0.6.0 — 2026-11-24

AI Catalog v0.9.0 (2026-11-22), the release candidate for v1.0, changed the `urn:air` identifier form. Trust Manifests sit in a `trustManifests` array (in the drafts since 2026-10-28; the checker's earlier pin, `9316f00`, had a single `trustManifest`). The checker follows v0.9 and gains four catalog checks. Verdicts change: a catalog that passed 0.5.0 can fail. 44 checks, 84 tests.

- **Fix: `catalog.identifiers` checks `urn:air:{publisher}:{name}[:{kind}]`** (§ Catalog Entry: `identifier`). Before v0.9 the form was `{namespace}:{name}`, and the check wanted two or more segments after the publisher. It flagged v0.9's own examples (`urn:air:acme.com:code-review`) and passed ids v0.9 rules out (three segments after the publisher). Now one or two segments follow the publisher. An id in the old order (`urn:air:example.com:mcp:weather`) still has a valid shape; v0.9 reads it as name `mcp`, kind `weather`, which no checker can tell apart.
- **Fix: `catalog.extensions` reads `trustManifests`** (an array, § Catalog Entry), so a bad key inside any manifest fails the MUST. The earlier drafts' single `trustManifest` is not a v0.9 member and is no longer judged here.
- **New `catalog.spec-version-format` (MUST):** `specVersion` is "Major.Minor" (§ Version Format). `"draft"` and `"1.0.0"` fail.
- **New `catalog.spec-version-released` (SHOULD):** `specVersion` is a released version, `0.9` today (§ Producer Behavior: "SHOULD NOT set `specVersion` to a version higher than they actually conform to"). `"1.0"` fails until v1.0 is published; the list grows with each release.
- **New `catalog.trust-manifests` (SHOULD):** Trust Manifests sit in `trustManifests`, an array. A single `trustManifest` is flagged: a v0.9 consumer treats it as unrecognized and takes no trust data from it.
- **New `catalog.trust-contributor` (MUST):** every manifest in `trustManifests` has `contributor`, an absolute URI (§ Trust Manifest, § Contributor Identity).
- **AI Catalog links pin v0.9.0** (`19208af`, was `9316f00`). Every cited section exists there. The Server Card spec (ext-server-card) has no commits since the `28db12c9` pin.
- The new checks follow `catalog.links`, so earlier results keep their places in `results`.
- The weekly census runs these checks, so its catalog counts change from the next run. The figures posted in #server-card-wg on 2026-10-12 (cards, CORS, ETag) don't use them.

## 0.5.0 — 2026-11-20

The card schema now includes `Remote.extensionsInfo` (ext-server-card #55), and the AI Catalog check gains `catalog.entry-unique`. Verdicts change: a card or catalog that passed 0.4.1 can fail.

- **Schema pin moves to ext-server-card @28db12c9** (was @526201bb, the snapshot SEP-2127 cites). The only upstream change between the two is #55 (merged 2026-11-19): `Remote.extensionsInfo`, whose entries MUST be objects. A card with a non-object entry passed `card.schema-valid` before and fails it now, in the CLI, the library and servercard.wolfejam.dev. At this pin `schema.json` also rejects a non-integer number or `null` anywhere inside an entry, which upstream `schema.ts` (the source of truth) allows; the checker validates against `schema.json` as published, unchanged. #55's own valid and invalid examples are tests. Spec links in the README and `SPEC_REFS` point at the new commit; every cited section still exists there and the rule each check cites is unchanged (§ Consistency with Runtime Behavior gained text on `extensionsInfo`). 40 checks, 83 tests.

- **New `catalog.entry-unique` (MUST):** no two entries share an identifier, or an identifier and version when a version is given (AI Catalog § Multi-Version Entries: "the combination of `identifier` and `version` MUST be unique… When `version` is absent, `identifier` alone MUST be unique"). An identifier listed both with and without a version fails too. ai-catalog #127 (type in the key) was closed unmerged, so the key stays the identifier, plus the version when one is given. An identifier containing " @ " never collides with an identifier and version, and a version that isn't a string is named in the detail. It runs after `catalog.entry-one-of`, so the catalog results after it move down one place in `results`: look results up by `id`.

## 0.4.1 — 2026-10-18

Catalog checks re-read against the AI Catalog spec, after an independent review. Verdicts change.

- **`catalog.card-entry-lean` cites the AI Catalog spec** (§ Catalog Entry), not discovery.md. discovery.md's "an entry does not need to repeat" grants permission and has no keyword; the AI Catalog spec says `displayName`, `description` and `version` SHOULD be omitted when the card carries its own. So `displayName` is flagged only when the card has a `title`, and the detail says whether the entry *repeats* or *overrides* it. `version` isn't flagged when the catalog lists several versions of one identifier, where the spec makes it REQUIRED.
- **New `catalog.card-entry-version` (SHOULD):** a version on the card's entry equals the card's version. The spec calls a contradiction "a publishing error".
- **The entry checked is the one for this card**, not the first card entry in the catalog: its `url` matches the card checked (normalised, or after redirects), or it carries the same card inline (matched by `name`). When the card is found through a catalog that lists several servers, the card whose `remotes` include this endpoint is preferred.
- **Multi-version** means the same identifier with different versions (AI Catalog § Multi-Version Entries), not any repeat of the identifier. `card-entry-version` skips when the card has no version.
- **`catalog.card-entry` is retired.** No spec keyword makes listing the card a SHOULD; publishing a catalog is itself a MAY.
- **`catalog.extensions` is a MUST** ("the keys MUST be a valid URL or a reverse-DNS string") and covers the catalog's own `extensions` and each entry's Trust Manifest, not only entries'.
- **Fix: `catalog.identifiers`** accepts a namespace of several colon-separated categories (`urn:air:example.com:finance:agent:ledger`), as the spec allows.
- Every AI Catalog link is pinned to commit `9316f00` and points at its section; `catalog.links` now cites § Catalog Entry (`url`), where its rule is. SEP-2127 links are pinned too.
- Schema links point at the pinned `schema.json`: the `$schema` id cards must declare (`static.modelcontextprotocol.io/schemas/v1/server-card.schema.json`) isn't served yet (HTTP 404). `card.schema-url` is unchanged: the spec defines that id.
- A second independent review checked this change; its seven edge cases are now tests. Still 39 checks (one retired, one added). 80 tests.

## 0.4.0 — 2026-10-17

A browser entry, for extensions and Workers. No verdict changes.

- **`mcp-server-card-check/browser`:** the checker, `SPEC_REFS` (each check's spec link) and a precompiled `validateCard`, for browser extensions and Workers, where compiling the schema at run time isn't allowed. The web checker now uses the same validator, so there's one source. The generated validator moves from `worker/validator.cjs` to `src/validator-standalone.cjs` and ships in `dist`. Tests: the browser validator agrees with the library's, the entry has no static `node:` imports and no code generation, and a read-only run never sends POST. The pack smoke test loads the new entry. 74 tests.

## 0.3.4 — 2026-10-16

Width suite, parts 3 and 4: comparing versions on live endpoints, and parity (no parity bug found; the tests keep it that way).

- **Fix: the CORS checks read the preflight, as browsers do.** From 0.3.0, `hosting.cors-methods` and `hosting.cors-headers` read `Access-Control-Allow-Methods` and `Allow-Headers` only from the GET response; browsers read them only from the preflight, so servers whose browser access works failed a MUST. The first version comparison (0.1.1 → 0.3.3, 200 live endpoints) found 2 such servers. Now, read against the Fetch standard: Allow-Origin and Expose-Headers on the GET; Allow-Origin, Allow-Methods and Allow-Headers on the preflight. `*` counts as a wildcard. `hosting.cors-preflight` becomes a MUST again: the preflight must answer 2xx with `Access-Control-Allow-Origin` of `*` or the request's origin. A header sent on the GET only fails, and the detail says so. The census summary field is renamed `json_cards_with_all_four_cors` (no census has used it yet). The rule was reviewed independently in two rounds before release.
- **`npm run census:diff`** (`scripts/census/diff.mjs`): compare two published versions on the same live endpoints, read-only, each endpoint checked by both within the same minute. The report lists endpoints whose exit code changes, MUST ↔ SHOULD level changes, every changed verdict with examples, and the checks added or retired. Method in `docs/reference.md` § Comparing two versions.
- **Tests:** the web's precompiled validator and the library's agree on 11 valid and invalid cards; the CLI's `--json` verdicts equal the library's; the README's table, its "All N checks" count, `SPEC_REFS` and a full run name the same checks; every check cites an https spec source. 70 tests.
- **Coverage gate:** `npm run coverage:checks` runs the suite with an observer and fails unless every check is driven to both pass and fail and is asserted (39/39 today). CI runs it on ubuntu with Node 24. The core gains a no-op observer hook for it; it never changes a verdict.
- The web checker's `validateCard` is exported for the parity test.

## 0.3.3 — 2026-10-15

Width suite, parts 1 and 5: strict fake servers that record every client violation, and a guard on every URL the web checker fetches.

- **Fix: closing a 2025-11-25 session.** The `DELETE` that closes a session sent `Mcp-Session-Id` but not `MCP-Protocol-Version`, which 2025-11-25 transports require on every request after `initialize`. A strict server could reject it and leave the session open. The session is now closed after the reply is read, with the negotiated version. Found by the strict fakes on their first run (6 tests).
- **Web checker: every URL it fetches is guarded.** The public-hostname check (`targetError`) ran only on the URL the visitor typed. URLs the target supplied (catalog entry links, cards found through a catalog) and redirect hops were fetched without it, so a target could make the web checker send GET requests to any URL. Every outbound URL now passes the guard; redirects are followed by hand (at most 5), each hop re-checked. Workers can't reach private networks, so the practical risk was low; this closes it. 4 tests, proven by a mutation check (2 fail without the guard).
- **Tests:** 8 strict-server tests (`test/width/strict.test.ts`): a strict 2026-07-28 server (read only via `server/discover`), a strict 2025-11-25 server, every way a legacy server can answer `server/discover` (400, an HTML 404, 405, a 200 with an error, a result without `supportedVersions`), each falling back to `initialize` and closing its session, and a card claiming a version the server rejects. Each asserts the checker made no client violations. 62 tests. Plus 4 web-guard tests: 66 in all.

## 0.3.2 — 2026-10-14

Hostile-server tests (`test/width/`) found three bugs, each proven failing before its fix:

- **Fix: event streams split across lines.** A JSON-RPC message spread over several `data:` lines of one SSE event was read line by line and missed, so a correct server got a false failure. Events are now parsed per the event-stream format (data lines joined with a newline; comments and other fields ignored; CRLF, CR and LF line endings).
- **Fix: no size limit in the CLI and library.** Responses were read whole: a huge body used memory without limit, and an endless one hung the run. Every response is now read through a 1 MiB cap (the web checker's limit; `maxBytes` option). An oversized card fails `card.json` with "larger than … bytes".
- **Fix: deep nesting crashed the run.** The credential scan was recursive, so a card nested about 100,000 levels deep threw "Maximum call stack size exceeded" and produced no verdicts. It is now iterative.
- **Tests:** 12 hostile-server tests (timeouts, a 20 MB and an endless body, deep nesting, duplicate CORS headers, ETag edge cases, wrong Content-Type, BOM, `__proto__` keys, wrong JSON-RPC id and batches, redirects, multi-line SSE). 54 tests.

## 0.3.1 — 2026-10-14

- **Fix:** the `server/discover` request now sends the `Mcp-Method` header, which streamable-http § Protocol Version Header requires on every 2026-07-28 POST. Without it a conforming server answers 400 (-32020), and the checker fell back to `initialize` against servers that do support `server/discover`. The test fake server now rejects a missing header, as a conforming server does.
- **Tests:** three catalog fixtures close the coverage gaps found by an audit: `catalog.entries` and `catalog.card-entry` now have failing cases, and `catalog.links` a passing one. Every one of the 39 checks is now driven to both pass and fail, and asserted. 42 tests.

## 0.3.0 — 2026-10-14

Aligns the checker with the conformance proposal (modelcontextprotocol/conformance#550). 39 checks.

- **Consistency via `server/discover`**, falling back to `initialize` for legacy servers. The report says which answered. Protocol versions: every version the card lists must be in the server's `supportedVersions`.
- **New:** `consistency.name` (only when `serverInfo.name` is reverse-DNS), `consistency.description`, `card.version-semver` (SHOULD), `hosting.cors-methods` and `hosting.cors-headers` (MUST, read from the GET response).
- **Changed:** `hosting.cors-preflight` is now a SHOULD, labelled as browser behaviour (Fetch standard), not Server Card spec text. `consistency.title` and `.version` read "doesn't contradict".
- **Removed:** `card.remote-matches` (no spec sentence behind it; `consistency.transport` covers the endpoint's remote).
- **For `--json` consumers:** `hosting.cors-preflight` → `hosting.cors-methods` + `hosting.cors-headers` (+ the SHOULD preflight); `card.remote-matches` → `consistency.transport`.
- Census: `summarize.mjs` adds `json_cards_with_all_four_cors_on_get` and `json_cards_with_preflight_ok` for runs from this version; the 2026-10-12 summary still reproduces exactly.

## 0.2.0 — 2026-10-13

Compare the card with the live server: four consistency checks (discovery.md § Consistency with Runtime Behavior).

- **`consistency.transport`**, **`consistency.protocol-version`**, **`consistency.version`**, **`consistency.title`**, all SHOULD. With `--transport`, the checker sends one MCP `initialize` (JSON or event-stream response), closes the session, and compares the server's protocol version, `serverInfo.version` and `serverInfo.title` with the card's remote and fields. `name` is not compared (reverse-DNS on the card, a short name in `serverInfo`). Servers that need authorization are skipped.
- Read-only runs and the web checker skip the tier, as they do the transport checks. 35 checks in all.
- **`transport.origin-403` is a MUST only for local servers.** For a remote server it is a SHOULD, and a failure says the server may accept every origin by design. The spec leaves "invalid" `Origin` to the server, and the DNS-rebinding attack it guards against targets local servers. Remote servers that accept a foreign Origin no longer exit 1 for it.
- Spec links for the transport checks name the section correctly: Streamable HTTP § Security & Endpoint.

## 0.1.1 — 2026-10-12

Docs only: the README on npm now matches GitHub.

- The README opens with a TL;DR, a plain-English explanation, what you can do now (check in the browser, fail CI on a broken card, check a server before you trust it), and "Did you know?" findings from the 2026-10-12 census. The technical detail follows under "How it works".
- No change to the checks, the CLI or the library.

## 0.1.0 — 2026-10-12

First release: check an MCP server's Server Card (SEP-2127) and AI Catalog discovery against the spec, rule by rule, from the command line, from code, or in the browser.

- **31 checks** across the card, its hosting (CORS, caching, HTTPS), the AI Catalog and the transport. Each is MUST or SHOULD per the spec's wording and names its source: a section of `discovery.md` (ext-server-card@526201bb), a v1 schema field, the AI Catalog spec or SEP-2127.
- **CLI:** `server-card-check <mcp-url>` (also `mcp-server-card-check`), with `--json`, `--registry-name`, `--card-url`, `--catalog-url`, `--timeout`, `--transport`. Read-only by default: GET and OPTIONS only; the two POST checks run only with `--transport`. Exit 0 / 1 (a MUST fails) / 2 (usage, or unreachable).
- **Library:** `checkDiscovery` with an injectable `fetch`; `cardValidator` from `mcp-server-card-check/validate`.
- **Web checker** on workers.dev: the same checks, read-only, nothing to install.
- **Checks prompted by the 2026-10-12 census:**
  - `card.no-secrets` looks for credential values, not words.
  - `card.protocol-versions` flags strings that aren't released MCP versions.
  - `card.registry-name` compares the card's name with the registry entry (optional).
- **Census method and results** in `docs/reference.md`, with scripts that reproduce every figure.
