# Server Card census: method and results

A read-only census of every MCP Registry entry with a remote endpoint, checked for a Server Card with this repository's checker. First run: 2026-10-12, six days after [SEP-2127](https://github.com/modelcontextprotocol/modelcontextprotocol/pull/2127) merged as Final on 2026-10-06. Second run: 2026-10-20, third run: 2026-10-24, fourth run: 2026-11-20 (weekly on Fridays from then). Every published run is in [`census/`](census/); the tables below cover some of them.

## Method

1. **Scope.** Every *latest* version in the [MCP Registry](https://registry.modelcontextprotocol.io/v0.1/servers) with a `streamable-http` remote, de-duplicated by URL. URLs with template variables (`{tenant}`) are skipped; they can't be requested as written.
2. **Checks.** For each endpoint, `checkDiscovery` from this package with the v1 schema ([ext-server-card@526201bb](https://github.com/modelcontextprotocol/ext-server-card/tree/526201bbc80231daa40ffcdecfc9da4e54e5dc93); from checker 0.5.0, [@28db12c9](https://github.com/modelcontextprotocol/ext-server-card/tree/28db12c9b4a379489d46e49bf1bd4a991f05c9b7), which adds `Remote.extensionsInfo`):
   - the card at `<url>/server-card`, else the AI Catalog's card entry at `/.well-known/ai-catalog.json`;
   - schema validity, the hosting headers (CORS, caching), and the catalog.
3. **Read-only.** GET and OPTIONS only. The transport checks (POST) are skipped for every endpoint. One pass, a 10-second timeout, at most 16 requests in flight (from 2026-11-25, the [weekly workflow](../.github/workflows/census.yml) splits the endpoints by host across parallel jobs, each with at most 8), and a User-Agent naming this repository.
4. **Rate limits** (from the 2026-12-04 run, checker 0.7.3). A request answered HTTP 429 is retried once; if it is still 429, the checks that read it are recorded as not checked (`skip`), not failed, and listed in the row's `rate_limited`. After the main pass, each job re-checks those rows once more, one at a time with a 2-second pause. `json_cards_cors_rate_limited` counts the cards whose CORS still couldn't be read. Earlier runs counted a 429 as a CORS failure: on 2026-11-25, 939 of one publisher's 1,230 JSON cards (`io.usefulapi`) failed CORS on a 429 to the census's own requests, and on 2026-11-27, 1,417 of 1,506. Their CORS figures are lower bounds; the pass counts keep the same method, so the runs still compare.
5. **Counting.** A *card* is a 200 response at a card location that parses as JSON. A *valid card* also passes the v1 schema. Endpoints that answer 200 with something that isn't JSON (catch-all pages) are counted separately.

## Results, 2026-10-12

Registry read: 2026-10-12 01:47 UTC (145,157 entries across all versions). Census window: 01:51–04:15 UTC. Full figures: [`census/2026-10-12/summary.json`](census/2026-10-12/summary.json).

| | Count |
|---|---|
| Endpoints checked | **26,105** (270 templated URLs skipped; 0 errors) |
| Answered 200 at a card location | 3,609 |
| …of which not JSON | 637 |
| JSON cards | 2,972 |
| **Schema-valid cards** | **2,194 (8.40% of endpoints)** |
| …from the single largest emitter (one gateway) | 1,791 |
| **Valid, excluding that emitter** | **403 of 24,314 (1.66%)** |
| **By distinct host** | **352 of 18,268 (1.93%)** |
| **By registry namespace** | **344 of 15,926 (2.16%)** |
| Single-endpoint namespaces | 308 of 14,815 (2.08%) |
| Valid cards at the reserved `<url>/server-card` path | 2,096 of 2,194 |
| JSON cards with `Access-Control-Allow-Origin: *` | 2,731 of 2,972 |
| JSON cards with all four CORS headers [discovery.md lists](https://github.com/modelcontextprotocol/ext-server-card/blob/526201bbc80231daa40ffcdecfc9da4e54e5dc93/docs/discovery.md#cors-requirements) | 179 of 2,972 |
| JSON cards with an ETag that answers `If-None-Match` with 304 | 433 of 2,972 |

**About 2% of MCP servers with a remote endpoint publish a valid Server Card, whichever way you count.** The per-endpoint figure (8.4%) is dominated by one gateway that publishes a card for each of its 1,791 registry entries; it was an early implementer of the draft.

## Results, 2026-10-20

Registry read: 2026-10-20 12:02 UTC (162,532 entries across all versions). Census window: 12:02–15:14 UTC. Checker v0.4.1, same method and schema snapshot. Full figures: [`census/2026-10-20/summary.json`](census/2026-10-20/summary.json).

| | 2026-10-12 | 2026-10-20 |
|---|---|---|
| Endpoints checked | 26,105 | **29,838** (304 templated URLs skipped; 0 errors) |
| Answered 200 at a card location | 3,609 | 4,184 |
| …of which not JSON | 637 | 733 |
| JSON cards | 2,972 | 3,451 |
| **Schema-valid cards** | 2,194 (8.40%) | **2,539 (8.51% of endpoints)** |
| …from the single largest emitter (one gateway) | 1,791 | 1,872 |
| **Valid, excluding that emitter** | 403 of 24,314 (1.66%) | **667 of 27,966 (2.39%)** |
| **By distinct host** | 352 of 18,268 (1.93%) | **586 of 21,526 (2.72%)** |
| **By registry namespace** | 344 of 15,926 (2.16%) | **528 of 18,856 (2.80%)** |
| Single-endpoint namespaces | 308 of 14,815 (2.08%) | 471 of 17,519 (2.69%) |
| Valid cards at the reserved `<url>/server-card` path | 2,096 of 2,194 | 2,423 of 2,539 |
| JSON cards with `Access-Control-Allow-Origin: *` | 2,731 of 2,972 | 3,192 of 3,451 |
| JSON cards with all four CORS headers, 2026-10-12 method | 179 of 2,972 | 324 of 3,451 |
| JSON cards with an ETag that answers `If-None-Match` with 304 | 433 of 2,972 | 553 of 3,451 |

In eight days the registry's hosts grew by 17.8%; hosts with a valid card grew by 66.5%.

**CORS, two rules.** The CORS row above uses the 2026-10-12 formula (`json_cards_with_all_listed_cors`), so the two columns compare. The checks behind it changed between 0.1.1 and 0.4.1, so both versions were run on 200 endpoints from this census in the same minute (`census:diff`, seed 20261018): on the 100 JSON cards in the sample, the formula gave the same verdict under both. The 0.4.1 preflight check alone passes 90 more of the 200 endpoints, because Allow-Methods and Allow-Headers became checks of their own; those endpoints still fail on Expose-Headers, so the combined count doesn't move. Under the current rule (Allow-Origin and Expose-Headers on the GET; Allow-Methods and Allow-Headers on the preflight, from 0.3.4), 298 of 3,451 JSON cards send all four (`json_cards_with_all_four_cors`), and 2,837 answer the preflight.

## Results, 2026-10-24

Registry read: 2026-10-24 05:42 UTC (173,183 entries across all versions). Census window: 05:42–09:14 UTC. Checker v0.4.1, same method and schema snapshot. Full figures: [`census/2026-10-24/summary.json`](census/2026-10-24/summary.json).

| | 2026-10-20 | 2026-10-24 |
|---|---|---|
| Endpoints checked | 29,838 | **31,706** (322 templated URLs skipped; 0 errors) |
| Answered 200 at a card location | 4,184 | 4,434 |
| …of which not JSON | 733 | 763 |
| JSON cards | 3,451 | 3,671 |
| **Schema-valid cards** | 2,539 (8.51%) | **2,689 (8.48% of endpoints)** |
| …from the single largest emitter (one gateway) | 1,872 | 1,898 |
| **Valid, excluding that emitter** | 667 of 27,966 (2.39%) | **791 of 29,808 (2.65%)** |
| **By distinct host** | 586 of 21,526 (2.72%) | **681 of 23,074 (2.95%)** |
| **By registry namespace** | 528 of 18,856 (2.80%) | **613 of 20,107 (3.05%)** |
| Single-endpoint namespaces | 471 of 17,519 (2.69%) | 538 of 18,655 (2.88%) |
| Valid cards at the reserved `<url>/server-card` path | 2,423 of 2,539 | 2,539 of 2,689 |
| JSON cards with `Access-Control-Allow-Origin: *` | 3,192 of 3,451 | 3,373 of 3,671 |
| JSON cards with all four CORS headers, 2026-10-12 method | 324 of 3,451 | 365 of 3,671 |
| JSON cards with all four CORS headers, current rule | 298 of 3,451 | 334 of 3,671 |
| JSON cards that answer the preflight | 2,837 of 3,451 | 2,968 of 3,671 |
| JSON cards with an ETag that answers `If-None-Match` with 304 | 553 of 3,451 | 638 of 3,671 |

In four days the registry's hosts grew by 7.2%; hosts with a valid card grew by 16.2%.

## Results, 2026-11-20

Registry read: 2026-11-20 06:45 UTC (275,546 entries across all versions). Census window: 06:46–12:18 UTC. Checker v0.4.1, same method and schema snapshot as the earlier runs, so the columns compare; 0.4.1 doesn't check `Remote.extensionsInfo` (added in 0.5.0). The first run on the weekly Friday schedule. Full figures: [`census/2026-11-20/summary.json`](census/2026-11-20/summary.json).

| | 2026-10-24 | 2026-11-20 |
|---|---|---|
| Endpoints checked | 31,706 | **46,118** (433 templated URLs skipped; 0 errors) |
| Answered 200 at a card location | 4,434 | 8,469 |
| …of which not JSON | 763 | 1,147 |
| JSON cards | 3,671 | 7,322 |
| **Schema-valid cards** | 2,689 (8.48%) | **5,544 (12.02% of endpoints)** |
| …from the single largest emitter (one gateway) | 1,898 | 1,936 |
| Valid, excluding that emitter | 791 of 29,808 (2.65%) | 3,608 of 44,182 (8.17%) |
| **Valid, excluding the three largest emitters** | 767 of 29,433 (2.61%) | **1,734 of 42,308 (4.10%)** |
| By distinct host | 681 of 23,074 (2.95%) | 2,616 of 34,654 (7.55%) |
| **By distinct host, excluding the three largest emitters** | 679 of 22,721 (2.99%) | **1,536 of 33,574 (4.57%)** |
| **By registry namespace** | 613 of 20,107 (3.05%) | **1,429 of 29,714 (4.81%)** |
| Single-endpoint namespaces | 538 of 18,655 (2.88%) | 1,268 of 27,465 (4.62%) |
| Valid cards at the reserved `<url>/server-card` path | 2,539 of 2,689 | 4,509 of 5,544 |
| JSON cards with `Access-Control-Allow-Origin: *` | 3,373 of 3,671 | 6,036 of 7,322 |
| JSON cards with all four CORS headers, 2026-10-12 method | 365 of 3,671 | 1,028 of 7,322 |
| JSON cards with all four CORS headers, current rule | 334 of 3,671 | 972 of 7,322 |
| JSON cards that answer the preflight | 2,968 of 3,671 | 4,189 of 7,322 |
| JSON cards with an ETag that answers `If-None-Match` with 304 | 638 of 3,671 | 3,272 of 7,322 |

**Two new large emitters.** Besides the gateway above (`io.github.pipeworx-io`, 1,936 valid), `io.usefulapi` (1,078) and `dev.cotlet` (796, up from 24) now publish valid cards for many entries each. `io.usefulapi` puts every server on its own subdomain; the three account for 1,080 of the 2,616 hosts with a valid card. Without the three, valid cards went from 2.61% to 4.10% of endpoints and from 2.99% to 4.57% of hosts in four weeks. By namespace, where each publisher counts once, 3.05% → 4.81%.

## Results, 2026-12-18

Registry read: 2026-12-18 09:24 UTC (366,615 entries across all versions). Census window: 09:25–13:46 UTC. Both columns: checker v0.7.3, run in GitHub Actions, so they compare. The 2026-11-20 table above used checker v0.4.1 and the earlier schema snapshot (Method 2 and 4), so don't read these columns straight across from it. Full figures: [`census/2026-12-18/summary.json`](census/2026-12-18/summary.json).

| | 2026-12-04 | 2026-12-18 |
|---|---|---|
| Endpoints checked | 56,233 | **68,508** (573 templated URLs skipped; 0 errors) |
| Answered 200 at a card location | 11,267 | 13,959 |
| …of which not JSON | 1,447 | 2,346 |
| JSON cards | 9,820 | 11,613 |
| **Schema-valid cards** | 7,507 (13.35%) | **8,705 (12.71%)** |
| …from the three largest emitters | 4,985 | 5,191 |
| **Valid, excluding the three largest emitters** | 2,522 of 51,248 (4.92%) | **3,514 of 63,232 (5.56%)** |
| By distinct host | 4,099 of 43,114 (9.51%) | 5,166 of 52,476 (9.84%) |
| **By distinct host, excluding the three largest emitters** | 2,232 of 41,247 (5.41%) | **3,095 of 50,405 (6.14%)** |
| **By registry namespace** | 2,103 of 36,463 (5.77%) | **2,902 of 44,577 (6.51%)** |
| Single-endpoint namespaces | 1,877 of 33,624 (5.58%) | 2,575 of 41,051 (6.27%) |
| Valid cards at the reserved `<url>/server-card` path | 6,190 of 7,507 | 7,394 of 8,705 |
| JSON cards with `Access-Control-Allow-Origin: *` | 8,105 of 9,820 | 9,769 of 11,613 |
| JSON cards with all four CORS headers, 2026-10-12 method | 3,192 of 9,820 | 3,858 of 11,613 |
| JSON cards with all four CORS headers, current rule | 3,116 of 9,820 | 3,743 of 11,613 |
| JSON cards that answer the preflight | 6,950 of 9,820 | 8,230 of 11,613 |
| JSON cards with an ETag that answers `If-None-Match` with 304 | 4,840 of 9,820 | 5,694 of 11,613 |

In two weeks, without the three largest emitters, hosts checked grew by 22.2% and hosts with a valid card by 38.7%. The share of all endpoints with a valid card fell because those three added 206 valid cards while the census checked 12,275 more endpoints.

The run between these two, finished on 2026-12-12, checked 60,102 of 62,270 endpoints before a job ran out of time, so it isn't published. `vs_previous` in [`census/2026-12-18/weekly.json`](census/2026-12-18/weekly.json) compares against that incomplete run. Most of the endpoints it missed belong to one gateway (`io.github.pipeworx-io`) and count there as new, so use the table above instead.

## Results, 2026-12-25

Registry read: 2026-12-25 10:11 UTC (396,716 entries across all versions). Census window: 10:11–13:57 UTC. Both columns: checker v0.7.3, run in GitHub Actions, so they compare. Full figures: [`census/2026-12-25/summary.json`](census/2026-12-25/summary.json).

| | 2026-12-18 | 2026-12-25 |
|---|---|---|
| Endpoints checked | 68,508 | **75,349** (603 templated URLs skipped; 0 errors) |
| Answered 200 at a card location | 13,959 | 15,317 |
| …of which not JSON | 2,346 | 2,528 |
| JSON cards | 11,613 | 12,789 |
| **Schema-valid cards** | 8,705 (12.71%) | **9,531 (12.65%)** |
| …from the three largest emitters | 5,191 | 5,255 |
| **Valid, excluding the three largest emitters** | 3,514 of 63,232 (5.56%) | **4,276 of 70,009 (6.11%)** |
| By distinct host | 5,166 of 52,476 (9.84%) | 5,840 of 58,080 (10.06%) |
| **By distinct host, excluding the three largest emitters** | 3,095 of 50,405 (6.14%) | **3,756 of 55,996 (6.71%)** |
| **By registry namespace** | 2,902 of 44,577 (6.51%) | **3,527 of 49,370 (7.14%)** |
| Single-endpoint namespaces | 2,575 of 41,051 (6.27%) | 3,143 of 45,424 (6.92%) |
| Valid cards at the reserved `<url>/server-card` path | 7,394 of 8,705 | 8,182 of 9,531 |
| JSON cards with `Access-Control-Allow-Origin: *` | 9,769 of 11,613 | 10,866 of 12,789 |
| JSON cards with all four CORS headers, 2026-10-12 method | 3,858 of 11,613 | 4,186 of 12,789 |
| JSON cards with all four CORS headers, current rule | 3,743 of 11,613 | 4,038 of 12,789 |
| JSON cards that answer the preflight | 8,230 of 11,613 | 8,963 of 12,789 |
| JSON cards with an ETag that answers `If-None-Match` with 304 | 5,694 of 11,613 | 6,213 of 12,789 |

In one week, without the three largest emitters, hosts checked grew by 11.1% and hosts with a valid card by 21.4%. Those three added 64 of the 826 additional valid cards. The share of all endpoints with a valid card fell slightly because only 606 of the 7,126 new endpoints (8.5%) have one.

Since 2026-12-18, 7,126 endpoints are new, 606 of them with a valid card, and 285 are gone. Of the endpoints in both runs, 295 gained a valid card and 69 lost one. The previous run was complete, so these come straight from `vs_previous` in [`census/2026-12-25/weekly.json`](census/2026-12-25/weekly.json).

## Caveats

- **Registry entries are not servers.** Several publishers put hundreds or thousands of entries behind one host. That's why the table counts by host and by namespace as well as by endpoint.
- **CORS.** discovery.md says hosted cards "MUST include appropriate CORS headers" and lists four. The table counts cards carrying all four; it doesn't treat each missing header as a separate MUST failure.
- **Credentials.** The run on 2026-10-12 used an earlier `card.no-secrets` rule that matched words such as `api_key`, so its no-secrets counts are not reported. The current rule checks values; re-run on the 487 cards the old rule flagged, it flags 1.
- **Schema-valid is not correct.** The v1 schema accepts any string in `supportedProtocolVersions`, and doesn't relate a card's `name` to its registry entry. `card.protocol-versions` and `card.registry-name` were added after the census for that reason.
- **A snapshot.** Cards change. The census is meant to be repeated with the same method.

## Reproduce

```sh
npm ci && npm run build
export CENSUS_DIR=./census-data && mkdir -p "$CENSUS_DIR"
node scripts/census/registry.mjs       # the registry's remote endpoints (about 20 minutes)
CONCURRENCY=16 node scripts/census/probe.mjs     # the checks, read-only (about 2.5 hours); resumable
node scripts/census/summarize.mjs      # the figures above, as summary.json
node scripts/census/weekly.mjs         # the rows about the three largest emitters, as weekly.json
```

Together, `summarize.mjs` and `weekly.mjs` reproduce the figures in the tables above from each run's rows.

## Comparing two versions

Before a release, compare the new version with an earlier one on the same live endpoints:

```sh
CENSUS_DIR=./census-data A=0.1.1 B=0.3.3 SAMPLE=200 npm run census:diff
```

- **Same endpoint, same minute.** Each endpoint is checked by version A and then by version B, so a changed verdict comes from the code, not from the server changing in between. Both versions are installed from npm into their own folders.
- **The sample** comes from a previous census (`census.jsonl`), weighted towards endpoints that serve something at a card location (half JSON cards, a quarter non-JSON 200s, a quarter at random), in a seeded order (`SEED`) so a run can be repeated.
- **Read-only**, like the census: GET and OPTIONS only.
- **The report** (`diff-A-B.md` and `.json` in `CENSUS_DIR`) lists endpoints whose exit code changes, checks whose level changed (MUST ↔ SHOULD), every changed verdict with examples, and the checks added or retired.

