// The census re-check (scripts/census/probe.mjs): rate-limited rows get a second look that never
// loses, duplicates or corrupts a row, and a resumed run re-checks rows an earlier run left.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { execFile } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const checker = new URL("../src/discovery.ts", import.meta.url).href;

type Handler = (req: IncomingMessage, res: ServerResponse) => void;
async function withServer(handle: Handler, run: (url: string) => Promise<void>) {
  const srv = createServer(handle);
  await new Promise<void>((ok) => srv.listen(0, "127.0.0.1", ok));
  const port = (srv.address() as { port: number }).port;
  try {
    await run(`http://127.0.0.1:${port}/mcp`);
  } finally {
    srv.close();
  }
}

function census(mcpUrl: string, dir = mkdtempSync(join(tmpdir(), "census-")), env: Record<string, string> = {}) {
  writeFileSync(join(dir, "registry-remotes.json"),
    JSON.stringify({ fetched_at: "test", unique: 1, servers: [{ url: mcpUrl, name: "io.example/x", version: "1.0.0" }] }));
  return new Promise<{ dir: string; out: string; rows: Record<string, any>[] }>((ok, fail) =>
    execFile(process.execPath, ["--import", "tsx", "scripts/census/probe.mjs"],
      { cwd: root, env: { ...process.env, CENSUS_DIR: dir, CENSUS_CHECKER: checker, RECHECK_PAUSE_MS: "10", ...env } },
      (err, stdout) => {
        if (err) return fail(err);
        const rows = readFileSync(join(dir, "census.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
        ok({ dir, out: stdout, rows });
      }));
}

const card = (mcpUrl: string) => JSON.stringify({
  $schema: "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json",
  name: "io.example/x", version: "1.0.0", description: "x", remotes: [{ type: "streamable-http", url: mcpUrl }],
});
const tooMany = (res: ServerResponse) => { res.writeHead(429, { "Retry-After": "0" }); res.end(); };
const preflightOk = (res: ServerResponse) => {
  res.writeHead(204, { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET",
    "Access-Control-Allow-Headers": "Content-Type, If-None-Match" });
  res.end();
};
const serveCard = (res: ServerResponse, mcpUrl: string) => {
  res.writeHead(200, { "Content-Type": "application/mcp-server-card+json", "Access-Control-Allow-Origin": "*",
    "Access-Control-Expose-Headers": "ETag" });
  res.end(card(mcpUrl));
};

test("re-check: a row rate-limited in the main pass is replaced in place once the server answers", async () => {
  let preflights = 0;
  await withServer((req, res) => {
    if (req.url !== "/mcp/server-card") return void res.writeHead(404).end();
    if (req.method === "OPTIONS") return preflights++ < 2 ? tooMany(res) : preflightOk(res); // main pass + its retry
    serveCard(res, `http://${req.headers.host}/mcp`);
  }, async (url) => {
    const { rows, out } = await census(url);
    assert.equal(rows.length, 1, "one row, no duplicate");
    assert.equal(rows[0].rate_limited, undefined);
    assert.equal(rows[0].status["hosting.cors-preflight"], "pass");
    assert.match(out, /1 row\(s\) improved, 1 now fully checked/);
  });
});

test("re-check: a re-probe that loses the card never replaces a row that had one", async () => {
  let cardGets = 0;
  await withServer((req, res) => {
    if (req.url !== "/mcp/server-card") return void res.writeHead(404).end();
    if (req.method === "OPTIONS") return tooMany(res); // CORS always rate-limited
    // the main pass reads the card twice (plain and with Origin); after that the card GET is 429 too
    if (cardGets++ >= 2) return tooMany(res);
    serveCard(res, `http://${req.headers.host}/mcp`);
  }, async (url) => {
    const { rows, out } = await census(url);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].status["card.json"], "pass", "the card the main pass found is kept");
    assert.deepEqual(rows[0].rate_limited, ["hosting.cors-methods", "hosting.cors-headers", "hosting.cors-preflight"]);
    assert.match(out, /0 row\(s\) improved/);
  });
});

test("re-check: a resumed run re-checks rows an earlier run left rate-limited", async () => {
  let limit = true;
  await withServer((req, res) => {
    if (req.url !== "/mcp/server-card") return void res.writeHead(404).end();
    if (req.method === "OPTIONS") return limit ? tooMany(res) : preflightOk(res);
    serveCard(res, `http://${req.headers.host}/mcp`);
  }, async (url) => {
    const first = await census(url, undefined, { RECHECK: "0" }); // stopped before its re-check
    assert.ok(first.rows[0].rate_limited);
    limit = false;
    const again = await census(url, first.dir);
    assert.match(again.out, /this run 0/);
    assert.equal(again.rows.length, 1);
    assert.equal(again.rows[0].rate_limited, undefined);
    assert.equal(existsSync(join(first.dir, "census.jsonl.tmp")), false, "the temp file is renamed away");
  });
});
