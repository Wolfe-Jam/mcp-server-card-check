// Step 2 of the census: run the SEP-2127 discovery checks against every registry remote.
// Read-only by construction: the fetch passed to the checker refuses anything but GET / OPTIONS,
// so the transport tier (a POST ping) is recorded as "skip" and nothing is ever sent to an MCP endpoint.
// Resumable: results append to data/census.jsonl; URLs already there are skipped.
import { readFileSync, appendFileSync, existsSync, writeFileSync } from "node:fs";
import Ajv2020 from "ajv/dist/2020.js";
import addFormatsModule from "ajv-formats";
import { checkDiscovery } from "../../dist/discovery.js";
import { inShard } from "./shard.mjs";

const UA = "server-card-check census (read-only SEP-2127 survey; +https://github.com/Wolfe-Jam/mcp-server-card-check)";
const CONCURRENCY = Number(process.env.CONCURRENCY ?? 8);
const TIMEOUT_MS = 10_000;
const OUT = process.env.CENSUS_DIR + "/census.jsonl";

const schema = JSON.parse(readFileSync(new URL("../../schema/server-card.schema.v1.json", import.meta.url), "utf8"));
const ajv = new Ajv2020({ strict: false, allErrors: true });
(addFormatsModule.default ?? addFormatsModule)(ajv);
ajv.addSchema(schema, "server-card");
const validate = ajv.getSchema("server-card#/$defs/ServerCard");
const validateCard = (card) => (validate(card) ? null : ajv.errorsText(validate.errors).slice(0, 300));

const readOnlyFetch = (url, init = {}) => {
  const method = (init.method ?? "GET").toUpperCase();
  if (method !== "GET" && method !== "OPTIONS") return Promise.reject(new Error(`census is read-only: ${method} refused`));
  return fetch(url, { ...init, redirect: "follow", headers: { ...(init.headers ?? {}), "User-Agent": UA } });
};

const reg = JSON.parse(readFileSync(process.env.CENSUS_DIR + "/registry-remotes.json", "utf8"));
const done = new Set(existsSync(OUT) ? readFileSync(OUT, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l).url) : []);
// Split runs (the weekly workflow): SHARD_PLAN = shards.json from plan.mjs, SHARD = this job's index.
const split = process.env.SHARD_PLAN ? JSON.parse(readFileSync(process.env.SHARD_PLAN, "utf8")) : null;
const shard = Number(process.env.SHARD ?? 0);
const todo = reg.servers.filter((s) => !s.templated && !done.has(s.url) && (!split || inShard(s.url, split, shard)));
const limit = Number(process.env.LIMIT ?? todo.length);
const queue = todo.slice(0, limit);
console.log(`${split ? `shard ${shard} · ` : ""}registry ${reg.fetched_at} · unique ${reg.unique} · templated skipped ${reg.servers.filter((s) => s.templated).length} · already done ${done.size} · this run ${queue.length}`);

async function probe(s) {
  const started = Date.now();
  try {
    const r = await checkDiscovery({ mcpUrl: s.url }, { fetch: readOnlyFetch, validateCard, timeoutMs: TIMEOUT_MS });
    const st = Object.fromEntries(r.results.map((x) => [x.id, x.status]));
    const detail = Object.fromEntries(r.results.filter((x) => x.status === "fail" && x.detail).map((x) => [x.id, x.detail.slice(0, 200)]));
    // Checks the server's rate limit left unchecked (HTTP 429 after the checker's own retry).
    const limited = r.results.filter((x) => x.status === "skip" && x.detail?.startsWith("rate-limited")).map((x) => x.id);
    return { url: s.url, name: s.name, version: s.version, checked_at: new Date().toISOString(), ms: Date.now() - started,
      card_url: r.cardUrl, must_failures: r.mustFailures, passed: r.passed, failed: r.failed, skipped: r.skipped, status: st, fail_detail: detail,
      ...(limited.length ? { rate_limited: limited } : {}) };
  } catch (e) {
    return { url: s.url, name: s.name, version: s.version, checked_at: new Date().toISOString(), error: String(e).slice(0, 200) };
  }
}

let n = 0;
const limitedRows = [];
async function worker() {
  while (queue.length) {
    const s = queue.shift();
    const row = await probe(s);
    if (row.rate_limited) limitedRows.push(s);
    appendFileSync(OUT, JSON.stringify(row) + "\n");
    if (++n % 100 === 0) console.log(`${n} checked`);
  }
}
await Promise.all(Array.from({ length: CONCURRENCY }, worker));
console.log(`done: ${n} this run`);

// Second pass, gentle: the rows a rate limit left unchecked, one at a time with a pause, so the
// census doesn't measure its own load. A row is replaced only when fewer checks stay unchecked.
// RECHECK_PAUSE_MS (default 2000) sets the pause; RECHECK=0 turns the pass off.
const pause = Number(process.env.RECHECK_PAUSE_MS ?? 2000);
if (process.env.RECHECK !== "0" && limitedRows.length) {
  console.log(`re-checking ${limitedRows.length} rate-limited row(s), one at a time, ${pause} ms apart`);
  const better = new Map();
  for (const s of limitedRows) {
    await new Promise((ok) => setTimeout(ok, pause));
    const again = await probe(s);
    if (!again.error) better.set(s.url, again);
  }
  const lines = readFileSync(OUT, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
  let replaced = 0, cleared = 0;
  const out = lines.map((row) => {
    const b = better.get(row.url);
    if (!b || (b.rate_limited?.length ?? 0) >= (row.rate_limited?.length ?? 0)) return row;
    replaced++;
    if (!b.rate_limited) cleared++;
    return b;
  });
  writeFileSync(OUT, out.map((r) => JSON.stringify(r)).join("\n") + "\n");
  console.log(`re-check: ${replaced} row(s) improved, ${cleared} now fully checked, ${limitedRows.length - cleared} still rate-limited`);
}
