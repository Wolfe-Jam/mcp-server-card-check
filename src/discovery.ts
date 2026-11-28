/**
 * conformance/discovery — a portable checker for MCP Server Card discovery
 * (SEP-2127, Final), the AI Catalog (v0.9), and the Streamable HTTP
 * transport's security rules, run against any server URL.
 *
 * Self-contained on purpose: no imports from this package, only the global
 * `fetch` (and `node:http` for the one check that must forge a Host header,
 * which `fetch` drops), so the file can be lifted into another tool as-is.
 * The transport checks send one JSON-RPC `ping`, which changes nothing. Point it at a
 * server's Streamable HTTP endpoint and it returns one result per requirement,
 * each tagged MUST or SHOULD exactly as the spec words it. Requirements the
 * spec leaves at MAY (where the card lives, whether a catalog exists) are
 * never failures: a missing optional document turns its checks into skips.
 *
 * JSON Schema validation is optional: pass `validateCard` (for example Ajv
 * against the official v1 schema) and it runs as one more card check.
 */

export const SERVER_CARD_SCHEMA_URL =
  "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json";
export const SERVER_CARD_TYPE = "application/mcp-server-card+json";
export const AI_CATALOG_TYPE = "application/ai-catalog+json";

const NAME_RE = /^[a-zA-Z0-9.-]+\/[a-zA-Z0-9._-]+$/;
const EXT_KEY_RE = /^(https?:\/\/\S+|[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)+)$/;
// urn:air:{publisher-domain}:{name}[:{kind}] (AI Catalog v0.9): neither the name nor the optional kind
// contains a colon, so one or two segments follow the publisher. (Before v0.9: {namespace}:{name}.)
export const URN_AIR_RE = /^urn:air:[^:]+\.[^:]+:[^:]+(?::[^:]+)?$/i;
/** AI Catalog § Version Format: "Major.Minor", non-negative integers. */
const SPEC_VERSION_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
/** Released AI Catalog versions. v0.9 (2026-11-22) is the release candidate; "1.0" is not published yet. */
export const AI_CATALOG_SPEC_VERSIONS = ["0.9"];
/** RFC 3986 absolute URI: a scheme, then ":". */
const ABS_URI_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:\S+$/;
/** Keys whose string value is a credential when it is set to anything but a placeholder. */
const SECRET_KEY_RE = /^(api[_-]?key|apikey|x-api-key|secret|client[_-]?secret|password|passwd|token|access[_-]?token|refresh[_-]?token|auth[_-]?token|bearer[_-]?token|authorization|private[_-]?key)$/i;
/** Well-known credential shapes, wherever they appear. */
const TOKEN_SHAPES: RegExp[] = [
  /\bsk-[A-Za-z0-9_-]{16,}/, // OpenAI-style secret keys
  /\bgh[pousr]_[A-Za-z0-9]{30,}/, // GitHub tokens
  /\bgithub_pat_[A-Za-z0-9_]{30,}/,
  /\bxox[abposr]-[A-Za-z0-9-]{10,}/, // Slack
  /\bAKIA[0-9A-Z]{16}\b/, // AWS access key id
  /\bAIza[0-9A-Za-z_-]{35}\b/, // Google API key
];
/** A bearer token: checked separately so the token itself can be tested for placeholders. */
const BEARER_RE = /\bBearer\s+([A-Za-z0-9._~+/-]{20,}=*)/;
/** A JWT. Only a credential after "Bearer" or under a secret-named key: signed public artifacts are JWS too. */
const JWT_RE = /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/;
/** Values that stand for "fill this in", never a credential. */
const PLACEHOLDER_RE =
  /^\s*$|^[{<$]|[{}]|<[^>]+>|\.\.\.|…|x{4,}|\*{3,}|^https?:\/\/|^(your|my|example|demo|test|sample|changeme|placeholder|redacted|none|null)\b/i;
/** An environment-variable-style name (API_KEY_HERE, ACCESS_TOKEN): case-sensitive on purpose. */
const ENV_NAME_RE = /^[A-Z][A-Z0-9_]{5,}$/;
/** Keys that hold documentation of a value, never the value itself. */
const DOC_KEYS = new Set(["placeholder", "example", "examples", "description", "title", "hint"]);
const isPlaceholder = (v: string) => PLACEHOLDER_RE.test(v) || ENV_NAME_RE.test(v.trim()) || v.trim().length < 6;

/** The first credential value in a card, or null. Prose that merely mentions "api_key" is not a credential. */
export function findCredential(card: unknown): string | null {
  // Iterative (an explicit stack), so a hostile card nested thousands deep can't overflow the call stack.
  const check = (v: string, key: string | undefined, parent: Record<string, unknown> | undefined): string | null => {
    const doc = key !== undefined && DOC_KEYS.has(key.toLowerCase());
    for (const re of TOKEN_SHAPES) {
      const m = re.exec(v);
      if (m && !PLACEHOLDER_RE.test(m[0])) return m[0].slice(0, 12) + "…";
    }
    const bearer = BEARER_RE.exec(v);
    if (bearer && !doc && !isPlaceholder(bearer[1])) return "Bearer " + bearer[1].slice(0, 5) + "…";
    if (key && !doc && SECRET_KEY_RE.test(key) && !isPlaceholder(v)) return `${key}: ${v.slice(0, 4)}…`;
    if (key && SECRET_KEY_RE.test(key) && JWT_RE.test(v)) return `${key}: a JWT`;
    if (key === "value" && parent?.isSecret === true && !isPlaceholder(v)) return "a pre-set value for an isSecret input";
    return null;
  };
  const stack: [unknown, string | undefined, Record<string, unknown> | undefined][] = [[card, undefined, undefined]];
  while (stack.length) {
    const [v, key, parent] = stack.pop()!;
    if (typeof v === "string") {
      const hit = check(v, key, parent);
      if (hit) return hit;
    } else if (Array.isArray(v)) {
      for (let i = v.length - 1; i >= 0; i--) stack.push([v[i], key, parent]);
    } else if (isObject(v)) {
      const kids = Object.entries(v);
      for (let i = kids.length - 1; i >= 0; i--) stack.push([kids[i][1], kids[i][0], v]);
    }
  }
  return null;
}
const PRIVATE_HOST_RE =
  /\b(localhost|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)\b/i;

/** Semantic Versioning 2.0.0 (semver.org), no leading "v". */
const SEMVER_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$/;

/** Released MCP protocol versions (modelcontextprotocol/modelcontextprotocol schema/, checked 2026-10-12). */
export const KNOWN_PROTOCOL_VERSIONS = ["2024-11-05", "2025-03-26", "2025-06-18", "2025-11-25", "2026-07-28"] as const;

/**
 * Protocol version strings that are not real: not a YYYY-MM-DD date, or a date on or
 * before the newest known release that is not one. Dates newer than the newest known
 * release pass, so a future MCP version doesn't make the checker wrong.
 */
export function unknownProtocolVersions(values: unknown, known: readonly string[] = KNOWN_PROTOCOL_VERSIONS): string[] {
  if (!Array.isArray(values)) return [];
  const newest = [...known].sort().at(-1) ?? "";
  return values
    .map((v) => String(v))
    .filter((v) => !/^\d{4}-\d{2}-\d{2}$/.test(v) || (v <= newest && !known.includes(v)));
}

export type Tier = "card" | "hosting" | "catalog" | "transport" | "consistency";
export type Level = "must" | "should";
export type Status = "pass" | "fail" | "skip";

export interface CheckResult {
  id: string;
  tier: Tier;
  level: Level;
  title: string;
  status: Status;
  detail?: string;
}

export interface DiscoveryTarget {
  /** The server's Streamable HTTP endpoint, e.g. `https://ctx.example.com/mcp`. */
  mcpUrl: string;
  /** Where to read the card. Default: `<mcpUrl>/server-card`, then the catalog's card entry. */
  cardUrl?: string;
  /** Where to read the catalog. Default: `<origin>/.well-known/ai-catalog.json`. */
  catalogUrl?: string;
  /** The server's MCP Registry name (server.json `name`), to compare with the card's `name`. Optional. */
  registryName?: string;
}

export interface DiscoveryOptions {
  fetch?: typeof fetch;
  /** Returns null when the card is valid, else a short error. */
  validateCard?: (card: unknown) => string | null;
  /** Per-request timeout in milliseconds (default 10000). */
  timeoutMs?: number;
  /** Most bytes read from any response (default 1 MiB, as on the web). */
  maxBytes?: number;
  /** POST with exact headers (Host included); returns the status, or null. Default: node:http. */
  rawStatus?: (url: string, headers: Record<string, string>, body: string, timeoutMs: number) => Promise<number | null>;
}

/** POST through node:http, which (unlike fetch) sends a Host header as given. */
async function rawStatus(url: string, headers: Record<string, string>, body: string, timeoutMs: number): Promise<number | null> {
  try {
    const u = new URL(url);
    const mod = u.protocol === "https:" ? await import("node:https") : await import("node:http");
    return await new Promise((resolve) => {
      const req = mod.request(
        u,
        { method: "POST", headers: { ...headers, "Content-Length": String(Buffer.byteLength(body)) }, timeout: timeoutMs },
        (res) => {
          res.resume();
          resolve(res.statusCode ?? null);
        },
      );
      req.on("error", () => resolve(null));
      req.on("timeout", () => {
        req.destroy();
        resolve(null);
      });
      req.end(body);
    });
  } catch {
    return null;
  }
}

export interface DiscoveryReport {
  mcpUrl: string;
  cardUrl: string | null;
  catalogUrl: string;
  results: CheckResult[];
  passed: number;
  failed: number;
  skipped: number;
  /** Failed MUST checks: zero means nothing the spec requires is broken. */
  mustFailures: number;
}

interface Fetched {
  status: number;
  headers: Headers;
  text: string;
  /** The body was larger than the cap; `text` holds only the first part. */
  tooLarge?: boolean;
  /** The URL that answered, after any redirects (falls back to the URL requested). */
  url: string;
}

/** Default cap on any response body: the same 1 MiB the web checker uses. */
const DEFAULT_MAX_BYTES = 1024 * 1024;

/** Reads at most `max` bytes, then cancels the stream: a huge or endless body can't exhaust memory. */
async function readCapped(res: Response, max: number): Promise<{ text: string; tooLarge: boolean }> {
  if (!res.body) return { text: "", tooLarge: false };
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) {
      await reader.cancel().catch(() => {});
      chunks.push(value.subarray(0, value.length - (size - max)));
      return { text: new TextDecoder().decode(concat(chunks)), tooLarge: true };
    }
    chunks.push(value);
  }
  return { text: new TextDecoder().decode(concat(chunks)), tooLarge: false };
}

function concat(chunks: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const isLoopback = (u: URL) => ["localhost", "127.0.0.1", "[::1]", "::1"].includes(u.hostname);

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** What the server says once connected, from server/discover or (legacy servers) initialize. */
interface LiveServer {
  status: number;
  via?: "server/discover" | "initialize";
  /** server/discover: the versions the server supports. initialize: the one version agreed. */
  supportedVersions?: string[];
  serverInfo?: { name?: unknown; version?: unknown; title?: unknown; description?: unknown };
  error?: string;
}

/** The data of each event in an SSE body: data lines joined with "\n", comments and other fields ignored. */
function sseData(text: string): string[] {
  const out: string[] = [];
  let data: string[] = [];
  for (const line of text.split(/\r\n|\r|\n/)) {
    if (line === "") {
      if (data.length) out.push(data.join("\n"));
      data = [];
    } else if (line.startsWith("data:")) {
      data.push(line.slice(5).replace(/^ /, ""));
    }
  }
  if (data.length) out.push(data.join("\n"));
  return out;
}

/** Reads a JSON-RPC response with the given id from a JSON or an SSE body. */
function rpcResult(text: string, contentType: string, id: number): Record<string, unknown> | undefined {
  const bodies = contentType.includes("text/event-stream") ? sseData(text) : [text];
  for (const b of bodies) {
    const msg = parseJson(b);
    if (isObject(msg) && msg.id === id) return msg;
  }
  return undefined;
}

interface RpcReply {
  status: number;
  msg?: Record<string, unknown>;
  error?: string;
}

/** One JSON-RPC POST; closes any session it opens (DELETE with its Mcp-Session-Id, best effort). */
async function rpcPost(
  doFetch: typeof fetch,
  url: string,
  headers: Record<string, string>,
  timeoutMs: number,
  id: number,
  method: string,
  params: Record<string, unknown>,
  maxBytes: number = DEFAULT_MAX_BYTES,
): Promise<RpcReply | null> {
  let res: Response;
  let text: string;
  try {
    res = await doFetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const read = await readCapped(res, maxBytes);
    if (read.tooLarge) return { status: res.status, error: `the ${method} response is larger than ${maxBytes} bytes` };
    text = read.text;
  } catch {
    return null;
  }
  const msg = res.ok ? rpcResult(text, res.headers.get("content-type") ?? "", id) : undefined;

  // Close any session we opened. 2025-11-25 transports: after initialize, every request carries
  // Mcp-Session-Id AND MCP-Protocol-Version (the negotiated one), the DELETE included.
  const session = res.headers.get("mcp-session-id");
  if (session) {
    const result = msg && isObject(msg.result) ? msg.result : {};
    const version = typeof result.protocolVersion === "string" ? result.protocolVersion : headers["MCP-Protocol-Version"];
    try {
      const del = await doFetch(url, {
        method: "DELETE",
        headers: { "Mcp-Session-Id": session, ...(version ? { "MCP-Protocol-Version": version } : {}) },
        signal: AbortSignal.timeout(timeoutMs),
      });
      await del.body?.cancel();
    } catch {
      // closing is a courtesy; the server expires the session anyway
    }
  }
  if (!res.ok) return { status: res.status, error: `answered ${res.status}` };
  if (!msg) return { status: res.status, error: `no JSON-RPC response to ${method}` };
  if (isObject(msg.error)) return { status: res.status, error: `${method} error: ${String(msg.error.message ?? msg.error.code)}` };
  return { status: res.status, msg };
}

/**
 * Asks the server who it is: server/discover first (2026-07-28: "Servers MUST implement it"),
 * then initialize for legacy servers. Returns null when nothing answered.
 */
async function connect(
  doFetch: typeof fetch,
  url: string,
  headers: Record<string, string>,
  timeoutMs: number,
  maxBytes: number = DEFAULT_MAX_BYTES,
): Promise<LiveServer | null> {
  const latest = KNOWN_PROTOCOL_VERSIONS[KNOWN_PROTOCOL_VERSIONS.length - 1];
  const clientInfo = { name: "server-card-check", version: "1" };
  // streamable-http § Protocol Version Header: every 2026-07-28 POST carries MCP-Protocol-Version
  // and Mcp-Method matching the body, or a conforming server answers 400 (-32020).
  const discover = await rpcPost(doFetch, url, { ...headers, "MCP-Protocol-Version": latest, "Mcp-Method": "server/discover" }, timeoutMs, 2, "server/discover", {
    _meta: {
      "io.modelcontextprotocol/protocolVersion": latest,
      "io.modelcontextprotocol/clientInfo": clientInfo,
      "io.modelcontextprotocol/clientCapabilities": {},
    },
  }, maxBytes);
  if (!discover) return null;
  if (discover.status === 401 || discover.status === 403) return { status: discover.status };
  const result = discover.msg && isObject(discover.msg.result) ? discover.msg.result : undefined;
  if (result && Array.isArray(result.supportedVersions)) {
    const meta = isObject(result._meta) ? result._meta : {};
    const info = meta["io.modelcontextprotocol/serverInfo"];
    return {
      status: discover.status,
      via: "server/discover",
      supportedVersions: result.supportedVersions.filter((v): v is string => typeof v === "string"),
      serverInfo: isObject(info) ? info : undefined,
    };
  }

  // Legacy server: no server/discover, so the initialize handshake.
  const init = await rpcPost(doFetch, url, headers, timeoutMs, 3, "initialize", {
    protocolVersion: latest,
    capabilities: {},
    clientInfo,
  }, maxBytes);
  if (!init) return { status: discover.status, error: discover.error ?? "no server/discover result" };
  if (init.status === 401 || init.status === 403) return { status: init.status };
  if (init.error) return { status: init.status, error: `${discover.error ?? "no server/discover result"}; ${init.error}` };
  const r = init.msg && isObject(init.msg.result) ? init.msg.result : {};
  if (typeof r.protocolVersion !== "string") return { status: init.status, error: "initialize result has no protocolVersion" };
  return {
    status: init.status,
    via: "initialize",
    supportedVersions: [r.protocolVersion],
    serverInfo: isObject(r.serverInfo) ? r.serverInfo : undefined,
  };
}

export async function checkDiscovery(
  target: DiscoveryTarget,
  opts: DiscoveryOptions = {},
): Promise<DiscoveryReport> {
  const doFetch = opts.fetch ?? fetch;
  const timeoutMs = opts.timeoutMs ?? 10_000;
  const maxBytes = opts.maxBytes ?? DEFAULT_MAX_BYTES;
  const results: CheckResult[] = [];
  const add = (tier: Tier, level: Level, id: string, title: string, status: Status, detail?: string) =>
    results.push({ id, tier, level, title, status, ...(detail ? { detail } : {}) });
  const check = (tier: Tier, level: Level, id: string, title: string, ok: boolean, detail?: string) =>
    add(tier, level, id, title, ok ? "pass" : "fail", ok ? undefined : detail);

  // A 429 is the server's rate limit, not an answer about the card: retry once after
  // Retry-After (capped), and let the checks that read it say "not checked" if it persists.
  const RETRY_CAP_MS = 5_000;
  const get = async (url: string, headers: Record<string, string> = {}, method = "GET"): Promise<Fetched | null> => {
    try {
      let r = await doFetch(url, { method, headers, signal: AbortSignal.timeout(timeoutMs) });
      if (r.status === 429) {
        // Retry-After in seconds; absent or an HTTP-date → 1 s.
        const raw = r.headers.get("retry-after")?.trim() ?? "";
        const after = /^\d+$/.test(raw) ? Number(raw) * 1000 : 1_000;
        await r.body?.cancel();
        await new Promise((ok) => setTimeout(ok, Math.min(after, RETRY_CAP_MS)));
        r = await doFetch(url, { method, headers, signal: AbortSignal.timeout(timeoutMs) });
      }
      if (method === "OPTIONS") {
        await r.body?.cancel();
        return { status: r.status, headers: r.headers, text: "", url: r.url || url };
      }
      const { text, tooLarge } = await readCapped(r, maxBytes);
      return { status: r.status, headers: r.headers, text, tooLarge, url: r.url || url };
    } catch {
      return null;
    }
  };

  const mcp = new URL(target.mcpUrl);
  const catalogUrl = target.catalogUrl ?? new URL("/.well-known/ai-catalog.json", mcp).href;

  // ── Catalog first: it may be where the card is found ──────────────────────
  const catRes = await get(catalogUrl, { Accept: AI_CATALOG_TYPE });
  const catalog = catRes && catRes.status === 200 ? parseJson(catRes.text) : undefined;
  const entries = isObject(catalog) && Array.isArray(catalog.entries) ? (catalog.entries as unknown[]) : [];
  // Server Card entries in the catalog. A catalog can list several servers: prefer the card
  // whose remotes include this endpoint, so the card checked is this server's.
  const norm = (u: string) => {
    try {
      return new URL(u).href;
    } catch {
      return u;
    }
  };
  const mcpNorm = norm(target.mcpUrl);
  const servesThis = (c: unknown) =>
    isObject(c) && Array.isArray(c.remotes) &&
    c.remotes.some((r) => isObject(r) && typeof r.url === "string" && norm(r.url) === mcpNorm);
  const cardEntries = entries.filter((e): e is Record<string, unknown> => isObject(e) && e.type === SERVER_CARD_TYPE);
  const entryUrls = cardEntries
    .filter((e) => typeof e.url === "string")
    .slice(0, 5)
    .map((e) => norm(new URL(e.url as string, catalogUrl).href));

  // ── Find the card: explicit → <mcp>/server-card → the catalog's card entries ──
  const direct = [target.cardUrl, `${target.mcpUrl.replace(/\/+$/, "")}/server-card`].filter((u): u is string => !!u);
  const candidates = [...new Set([...direct, ...entryUrls])];
  let cardUrl: string | null = null;
  let cardRes: Fetched | null = null;
  let fallback: { u: string; r: Fetched } | null = null;
  let cardLimited = 0;
  for (const u of candidates) {
    const r = await get(u, { Accept: SERVER_CARD_TYPE });
    if (r?.status === 429) cardLimited++;
    if (!r || r.status !== 200) continue;
    // A card at the explicit or default location is this server's; one found through the
    // catalog counts only if it lists this endpoint (else it is kept as a last resort).
    if (direct.includes(u) || servesThis(parseJson(r.text))) {
      cardUrl = u;
      cardRes = r;
      break;
    }
    fallback ??= { u, r };
  }
  if (!cardRes && fallback) ({ u: cardUrl, r: cardRes } = fallback);
  const dataEntries = cardEntries.filter((e) => isObject(e.data));
  const inlineEntry = cardRes ? undefined : dataEntries.find((e) => servesThis(e.data)) ?? dataEntries[0];
  const inlineCard = inlineEntry?.data;

  // ── Tier: card ────────────────────────────────────────────────────────────
  const card = cardRes ? parseJson(cardRes.text) : inlineCard;
  if (card === undefined && !cardRes && cardLimited && cardLimited === candidates.length) {
    // Every place the card could be answered 429: the server's rate limit, not an absent card.
    add("card", "should", "card.found", "A Server Card is published (hosted or in the catalog)", "skip",
      "rate-limited (HTTP 429): not checked");
  } else if (card === undefined && !cardRes) {
    add("card", "should", "card.found", "A Server Card is published (hosted or in the catalog)", "fail",
      `none at ${candidates.join(", ")}`);
  } else {
    add("card", "should", "card.found", "A Server Card is published (hosted or in the catalog)", "pass");
    check("card", "must", "card.json", "The card is a JSON object", isObject(card),
      cardRes?.tooLarge ? `the response is larger than ${maxBytes} bytes (reading stopped there)` : "body is not a JSON object");
    if (isObject(card)) {
      check("card", "must", "card.schema-url", "$schema is the v1 Server Card schema URL",
        card.$schema === SERVER_CARD_SCHEMA_URL, `got ${JSON.stringify(card.$schema)}`);
      check("card", "must", "card.name", "name is reverse-DNS with one slash",
        typeof card.name === "string" && NAME_RE.test(card.name) && card.name.length >= 3 && card.name.length <= 200,
        `got ${JSON.stringify(card.name)}`);
      if (target.registryName) {
        check("card", "should", "card.registry-name", "name matches the server's MCP Registry name",
          card.name === target.registryName,
          `card ${JSON.stringify(card.name)} vs registry ${JSON.stringify(target.registryName)} — SEP-2127: cards and server.json "use compatible metadata where practical", identity included`);
      } else {
        add("card", "should", "card.registry-name", "name matches the server's MCP Registry name", "skip",
          "no registry name given");
      }
      check("card", "must", "card.version", "version is present",
        typeof card.version === "string" && card.version.length > 0 && card.version.length <= 255,
        `got ${JSON.stringify(card.version)}`);
      check("card", "must", "card.description", "description is 1–100 characters",
        typeof card.description === "string" && card.description.length >= 1 && card.description.length <= 100,
        typeof card.description === "string" ? `${card.description.length} characters` : "missing");
      if (opts.validateCard) {
        const err = opts.validateCard(card);
        check("card", "must", "card.schema-valid", "The card validates against the v1 JSON Schema", err === null, err ?? "");
      } else {
        add("card", "must", "card.schema-valid", "The card validates against the v1 JSON Schema", "skip",
          "no schema validator supplied");
      }
      let text = "";
      try {
        text = JSON.stringify(card);
      } catch {
        // nested too deep to serialise: the credential walk below still covers every value
      }
      const leak = findCredential(card) ?? PRIVATE_HOST_RE.exec(text)?.[0] ?? null;
      check("card", "must", "card.no-secrets", "No credentials or private endpoints in the card",
        !leak || isLoopback(mcp), `found ${leak}`);
      const remotes = Array.isArray(card.remotes) ? (card.remotes as unknown[]) : [];
      if (typeof card.version === "string" && card.version.length > 0) {
        check("card", "should", "card.version-semver", "version follows semantic versioning", SEMVER_RE.test(card.version),
          `got ${JSON.stringify(card.version)} (v1 schema: "SHOULD follow semantic versioning")`);
      } else {
        add("card", "should", "card.version-semver", "version follows semantic versioning", "skip", "no version");
      }
      const declared = remotes.filter(isObject).filter((r) => r.supportedProtocolVersions !== undefined);
      if (declared.length) {
        const bad = [...new Set(declared.flatMap((r) => unknownProtocolVersions(r.supportedProtocolVersions)))];
        check("card", "should", "card.protocol-versions", "supportedProtocolVersions lists released MCP protocol versions",
          bad.length === 0, `not MCP versions: ${bad.join(", ")} (released: ${KNOWN_PROTOCOL_VERSIONS.join(", ")})`);
      } else {
        add("card", "should", "card.protocol-versions", "supportedProtocolVersions lists released MCP protocol versions",
          "skip", "no remote declares supportedProtocolVersions");
      }
    }
  }

  // ── Tier: hosting (only for a hosted card) ───────────────────────────────
  // discovery.md § CORS Requirements: hosted card endpoints "MUST include appropriate CORS headers"
  // and lists four. Read against the Fetch standard, appropriate CORS means: on the GET response,
  // Allow-Origin and Expose-Headers; on the preflight (OPTIONS) response, Allow-Origin, Allow-Methods
  // and Allow-Headers. Browsers read Allow-Methods / Allow-Headers only from the preflight, and a
  // client sending If-None-Match (as § Caching asks) always preflights: it isn't a CORS-safelisted
  // request header. `*` counts for Allow-Methods, Allow-Headers and Expose-Headers (no credentials).
  // History: 0.3.0–0.3.3 read all four from the GET, which failed servers whose preflight works
  // (found by a version comparison on 200 live endpoints).
  const hostingTitles: [Level, string, string][] = [
    ["should", "hosting.content-type", `Served as ${SERVER_CARD_TYPE}`],
    ["must", "hosting.cors-origin", "CORS: Access-Control-Allow-Origin is *"],
    ["must", "hosting.cors-methods", "CORS preflight: Access-Control-Allow-Methods includes GET"],
    ["must", "hosting.cors-headers", "CORS preflight: Access-Control-Allow-Headers includes Content-Type and If-None-Match"],
    ["must", "hosting.cors-expose", "CORS: ETag is exposed"],
    ["must", "hosting.cors-preflight", "CORS preflight succeeds with Access-Control-Allow-Origin (* or the request origin)"],
    ["should", "hosting.cache-control", "Cache-Control is public with a max-age"],
    ["should", "hosting.etag", "An ETag is returned and If-None-Match gets 304"],
    ["must", "hosting.https", "Served over HTTPS (HTTP only for local development)"],
  ];
  const T = (id: string) => hostingTitles.find((t) => t[1] === id)![2];
  if (!cardRes || !cardUrl) {
    for (const [level, id, title] of hostingTitles) add("hosting", level, id, title, "skip", "no hosted card");
  } else {
    const h = cardRes.headers;
    const ct = h.get("content-type") ?? "";
    check("hosting", "should", "hosting.content-type", T("hosting.content-type"),
      ct.split(";")[0].trim().toLowerCase() === SERVER_CARD_TYPE, `got "${ct}"`);

    const withOrigin = await get(cardUrl, { Origin: "https://conformance.example" });
    const limited = "rate-limited (HTTP 429): not checked";
    const listHas = (value: string, item: string) =>
      value.split(",").map((v) => v.trim().toLowerCase()).includes(item.toLowerCase());
    // Fetch: for requests without credentials, `*` in these lists is a wildcard.
    const allows = (value: string, item: string) => listHas(value, "*") || listHas(value, item);
    const acao = withOrigin?.headers.get("access-control-allow-origin") ?? "";
    const expose = withOrigin?.headers.get("access-control-expose-headers") ?? "";
    if (withOrigin?.status === 429) {
      for (const id of ["hosting.cors-origin", "hosting.cors-expose"]) add("hosting", "must", id, T(id), "skip", limited);
    } else {
      check("hosting", "must", "hosting.cors-origin", T("hosting.cors-origin"), acao === "*",
        `got "${acao}"; Allow-Origin must be * (discovery.md lists it; the card is publicly cacheable, so an echoed origin can be served to the wrong origin)`);
      check("hosting", "must", "hosting.cors-expose", T("hosting.cors-expose"), allows(expose, "etag"),
        `got "${expose}"`);
    }

    const pre = await get(cardUrl, {
      Origin: "https://conformance.example",
      "Access-Control-Request-Method": "GET",
      "Access-Control-Request-Headers": "content-type, if-none-match",
    }, "OPTIONS");
    const methods = pre?.headers.get("access-control-allow-methods") ?? "";
    const allowed = pre?.headers.get("access-control-allow-headers") ?? "";
    const preOrigin = pre?.headers.get("access-control-allow-origin") ?? "";

    // Allow-Methods / Allow-Headers: read from the preflight, where browsers read them.
    const getMethods = withOrigin?.headers.get("access-control-allow-methods") ?? "";
    const getHeaders = withOrigin?.headers.get("access-control-allow-headers") ?? "";
    const preflightOk = !!pre && pre.status >= 200 && pre.status < 300;
    const noPreflight = !pre ? "no preflight response" : !preflightOk ? `no preflight response (HTTP ${pre.status})` : "";
    if (pre?.status === 429) {
      for (const id of ["hosting.cors-methods", "hosting.cors-headers", "hosting.cors-preflight"]) add("hosting", "must", id, T(id), "skip", limited);
    } else {
      // Fetch: a preflight without an ok status fails outright, so its headers count for nothing.
      check("hosting", "must", "hosting.cors-methods", T("hosting.cors-methods"), preflightOk && allows(methods, "GET"),
        noPreflight || `preflight "${methods}"` + (listHas(getMethods, "GET")
          ? "; sent on the GET only; discovery.md requires it, and it belongs on the preflight (GET itself is CORS-safelisted)" : ""));
      check("hosting", "must", "hosting.cors-headers", T("hosting.cors-headers"),
        preflightOk && allows(allowed, "content-type") && allows(allowed, "if-none-match"),
        noPreflight || `preflight "${allowed}"` + (listHas(getHeaders, "content-type") && listHas(getHeaders, "if-none-match")
          ? "; sent on the GET only: browsers read it from the preflight" : ""));
      // Fetch: a preflight needs an ok status (2xx) and passes the CORS check: Allow-Origin is `*`
      // or the request's own Origin (both work for requests without credentials).
      check("hosting", "must", "hosting.cors-preflight", T("hosting.cors-preflight"),
        preflightOk && (preOrigin === "*" || preOrigin === "https://conformance.example"),
        pre ? `preflight ${pre.status}, Allow-Origin "${preOrigin}"` : "no answer to the preflight");
    }

    const cc = (h.get("cache-control") ?? "").toLowerCase();
    check("hosting", "should", "hosting.cache-control", T("hosting.cache-control"),
      /\bpublic\b/.test(cc) && /\bmax-age=\d+/.test(cc), `got "${cc}"`);

    const etag = h.get("etag");
    const again = etag ? await get(cardUrl, { "If-None-Match": etag }) : null;
    if (etag && again?.status === 429) add("hosting", "should", "hosting.etag", T("hosting.etag"), "skip", limited);
    else check("hosting", "should", "hosting.etag", T("hosting.etag"), !!etag && again?.status === 304,
      etag ? `If-None-Match answered ${again?.status}` : "no ETag header");

    const u = new URL(cardUrl);
    if (u.protocol === "https:") add("hosting", "must", "hosting.https", T("hosting.https"), "pass");
    else if (isLoopback(u)) add("hosting", "must", "hosting.https", T("hosting.https"), "skip", "local development");
    else add("hosting", "must", "hosting.https", T("hosting.https"), "fail", `served from ${u.protocol}//${u.host}`);
  }

  // ── Tier: catalog (optional: absent → skipped) ───────────────────────────
  const catTitles: [Level, string, string][] = [
    ["should", "catalog.content-type", `Served as ${AI_CATALOG_TYPE}`],
    ["must", "catalog.spec-version", "specVersion is present"],
    ["must", "catalog.entries", "entries is an array"],
    ["must", "catalog.host", "host.displayName is present when host is"],
    ["must", "catalog.entry-fields", "Every entry has identifier and type"],
    ["must", "catalog.entry-one-of", "Every entry has exactly one of url or data"],
    ["must", "catalog.entry-unique", "No two entries share an identifier (and version, when given)"],
    ["should", "catalog.identifiers", "Identifiers use urn:air:{publisher-domain}:{name}[:{kind}], the form kept across catalogs"],
    ["must", "catalog.extensions", "extensions keys are URLs or reverse-DNS strings"],
    ["should", "catalog.card-entry-lean", "The card's entry omits any displayName, description or version the card already carries"],
    ["should", "catalog.card-entry-version", "A version on the card's entry equals the card's version"],
    ["should", "catalog.links", "Every entry URL resolves with the type its entry declares"],
    ["must", "catalog.spec-version-format", 'specVersion is "Major.Minor"'],
    ["should", "catalog.spec-version-released", `specVersion is a released AI Catalog version (${AI_CATALOG_SPEC_VERSIONS.join(", ")})`],
    ["should", "catalog.trust-manifests", "Trust Manifests sit in trustManifests, an array (not the earlier drafts' single trustManifest)"],
    ["must", "catalog.trust-contributor", "Every Trust Manifest has a contributor, an absolute URI"],
  ];
  if (!catRes || catRes.status !== 200 || !isObject(catalog)) {
    const why = !catRes ? "unreachable" : catRes.status !== 200 ? `HTTP ${catRes.status}` : catRes.tooLarge ? `larger than ${maxBytes} bytes` : "not a JSON object";
    for (const [level, id, title] of catTitles) add("catalog", level, id, title, "skip", `no catalog (${why})`);
  } else {
    const t = (i: number) => catTitles[i];
    const ct = catRes.headers.get("content-type") ?? "";
    check("catalog", t(0)[0], t(0)[1], t(0)[2], ct.split(";")[0].trim().toLowerCase() === AI_CATALOG_TYPE, `got "${ct}"`);
    check("catalog", t(1)[0], t(1)[1], t(1)[2], typeof catalog.specVersion === "string", "missing");
    check("catalog", t(2)[0], t(2)[1], t(2)[2], Array.isArray(catalog.entries), "missing or not an array");
    check("catalog", t(3)[0], t(3)[1], t(3)[2],
      catalog.host === undefined || (isObject(catalog.host) && typeof catalog.host.displayName === "string"),
      "host without displayName");

    const objs = entries.filter(isObject);
    const bad = (pred: (e: Record<string, unknown>) => boolean) =>
      objs.filter((e) => !pred(e)).map((e) => String(e.identifier ?? "(no identifier)"));
    const noFields = bad((e) => typeof e.identifier === "string" && typeof e.type === "string");
    check("catalog", t(4)[0], t(4)[1], t(4)[2], noFields.length === 0 && objs.length === entries.length,
      noFields.join(", ") || "non-object entry");
    const notOne = bad((e) => (e.url !== undefined) !== (e.data !== undefined));
    check("catalog", t(5)[0], t(5)[1], t(5)[2], notOne.length === 0, notOne.join(", "));
    // AI Catalog § Multi-Version Entries: with a version, identifier + version MUST be unique;
    // without one, identifier alone MUST be unique.
    // The key is a JSON tuple, so "a @ 1" (no version) never collides with "a" at version "1".
    // A version that isn't a string counts as absent; the detail says so.
    const seen = new Map<string, { label: string; n: number }>();
    const nonString = new Set<string>();
    for (const e of objs) {
      if (typeof e.identifier !== "string") continue;
      const v = typeof e.version === "string" ? e.version : undefined;
      if (e.version !== undefined && v === undefined) nonString.add(e.identifier);
      const key = JSON.stringify(v === undefined ? [e.identifier] : [e.identifier, v]);
      const hit = seen.get(key);
      if (hit) hit.n++;
      else seen.set(key, { label: v === undefined ? e.identifier : `${e.identifier} @ ${v}`, n: 1 });
    }
    const note = (id: string) => (nonString.has(id) ? " (version is not a string)" : "");
    const unversioned = new Set(objs.filter((e) => typeof e.identifier === "string" && typeof e.version !== "string").map((e) => e.identifier as string));
    const mixed = [...unversioned].filter((id) => objs.some((e) => e.identifier === id && typeof e.version === "string"));
    const dupes = [...seen.values()].filter(({ n }) => n > 1).map(({ label, n }) => `${label} ×${n}${unversioned.has(label) ? note(label) : ""}`);
    for (const id of mixed) dupes.push(`${id} appears with and without a version${note(id)}`);
    check("catalog", t(6)[0], t(6)[1], t(6)[2], dupes.length === 0, dupes.join("; "));
    const notUrn = bad((e) => typeof e.identifier === "string" && URN_AIR_RE.test(e.identifier));
    check("catalog", t(7)[0], t(7)[1], t(7)[2], notUrn.length === 0, notUrn.join(", "));
    // extensions: on the catalog, every entry and each of its trustManifests (AI Catalog § Extensions:
    // keys MUST be a URL or reverse-DNS). EXT_KEY_RE checks the key's shape only: any dotted string
    // passes, so it can't tell reverse-DNS (com.example.x) from forward-DNS (example.com).
    const extKeys = (o: unknown) => (isObject(o) && isObject(o.extensions) ? Object.keys(o.extensions) : []);
    const badExt = [
      ...extKeys(catalog),
      ...objs.flatMap((e) => [...extKeys(e), ...(Array.isArray(e.trustManifests) ? e.trustManifests : []).flatMap(extKeys)]),
    ].filter((k) => !EXT_KEY_RE.test(k));
    check("catalog", t(8)[0], t(8)[1], t(8)[2], badExt.length === 0, badExt.join(", "));

    // The entry for THIS card: its url (normalised, or after redirects) is the card checked,
    // or it carries the same card inline (matched by the card's name).
    const cardObj = isObject(card) ? card : undefined;
    const checked = new Set([cardUrl, cardRes?.url].filter((u): u is string => !!u).map(norm));
    let ownEntry = cardEntries.find((e) =>
      (typeof e.url === "string" && checked.has(norm(new URL(e.url, catalogUrl).href))) ||
      (isObject(e.data) && cardObj !== undefined && e.data.name === cardObj.name),
    );
    if (!ownEntry && checked.size) {
      // an entry url that redirects to the card
      for (const e of cardEntries.filter((x) => typeof x.url === "string").slice(0, 5)) {
        const r = await get(new URL(e.url as string, catalogUrl).href, { Accept: SERVER_CARD_TYPE });
        if (r && checked.has(norm(r.url))) {
          ownEntry = e;
          break;
        }
      }
    }
    if (!ownEntry || !cardObj) {
      const why = !ownEntry ? "no catalog entry points at this card" : "no card to compare";
      add("catalog", t(9)[0], t(9)[1], t(9)[2], "skip", why);
      add("catalog", t(10)[0], t(10)[1], t(10)[2], "skip", why);
    } else {
      // AI Catalog § Catalog Entry: displayName / description / version SHOULD be omitted when the
      // card carries its own (title, description, version); version is REQUIRED when the catalog
      // lists several versions of one identifier, so it isn't flagged then.
      // multi-version = the same identifier with different versions (AI Catalog § Multi-Version Entries)
      const versions = new Set(objs
        .filter((e) => e.identifier === ownEntry.identifier && typeof e.version === "string")
        .map((e) => e.version));
      const repeated: string[] = [];
      const field = (entryKey: string, cardKey: string) => {
        if (ownEntry[entryKey] === undefined || typeof cardObj[cardKey] !== "string") return;
        repeated.push(ownEntry[entryKey] === cardObj[cardKey]
          ? `${entryKey} repeats the card's ${cardKey}`
          : `${entryKey} overrides the card's ${cardKey} (a deliberate override is allowed)`);
      };
      field("displayName", "title");
      field("description", "description");
      if (versions.size < 2) field("version", "version");
      check("catalog", t(9)[0], t(9)[1], t(9)[2], repeated.length === 0, repeated.join("; "));
      if (ownEntry.version === undefined) add("catalog", t(10)[0], t(10)[1], t(10)[2], "skip", "the entry has no version");
      else if (typeof cardObj.version !== "string") add("catalog", t(10)[0], t(10)[1], t(10)[2], "skip", "the card has no version");
      else check("catalog", t(10)[0], t(10)[1], t(10)[2], ownEntry.version === cardObj.version,
        `the entry says ${JSON.stringify(ownEntry.version)}, the card says ${JSON.stringify(cardObj.version)}`);
    }

    const linked = objs.filter((e) => typeof e.url === "string");
    if (!linked.length) {
      add("catalog", t(11)[0], t(11)[1], t(11)[2], "skip", "no entry has a url");
    } else {
      const broken: string[] = [];
      let rateLimited = 0;
      for (const e of linked) {
        const u = new URL(e.url as string, catalogUrl).href;
        const r = await get(u, { Accept: String(e.type) });
        const rt = (r?.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
        if (r?.status === 429) rateLimited++;
        else if (!r || r.status !== 200) broken.push(`${u} → ${r ? `HTTP ${r.status}` : "unreachable"}`);
        else if (rt !== String(e.type).toLowerCase()) broken.push(`${u} → "${rt}"`);
      }
      // A real broken link fails; links that only hit a rate limit leave the check not checked.
      if (!broken.length && rateLimited) add("catalog", t(11)[0], t(11)[1], t(11)[2], "skip", "rate-limited (HTTP 429): not checked");
      else check("catalog", t(11)[0], t(11)[1], t(11)[2], broken.length === 0, broken.join("; "));
    }

    // AI Catalog § Version Format and § Producer Behavior ("SHOULD NOT set specVersion to a
    // version higher than they actually conform to"): a version that isn't released yet is higher.
    const sv = catalog.specVersion;
    if (typeof sv !== "string") {
      add("catalog", t(12)[0], t(12)[1], t(12)[2], "skip", "no specVersion");
      add("catalog", t(13)[0], t(13)[1], t(13)[2], "skip", "no specVersion");
    } else {
      check("catalog", t(12)[0], t(12)[1], t(12)[2], SPEC_VERSION_RE.test(sv), `got "${sv}"`);
      check("catalog", t(13)[0], t(13)[1], t(13)[2], AI_CATALOG_SPEC_VERSIONS.includes(sv), `got "${sv}"`);
    }

    // AI Catalog § Catalog Entry (trustManifests) and § Trust Manifest: an array of manifests, each
    // with contributor (§ Contributor Identity: an absolute URI). A single trustManifest (the shape of
    // earlier drafts) is not a v0.9 member: a consumer treats it as unrecognized and takes no trust data from it.
    const legacy = objs.filter((e) => e.trustManifest !== undefined).map((e) => `${String(e.identifier ?? "(no identifier)")} uses trustManifest`);
    const notArray = objs.filter((e) => e.trustManifests !== undefined && !Array.isArray(e.trustManifests)).map((e) => `${String(e.identifier ?? "(no identifier)")}: trustManifests is not an array`);
    const withManifests = objs.filter((e) => Array.isArray(e.trustManifests) && e.trustManifests.length);
    if (!legacy.length && !notArray.length && !withManifests.length) add("catalog", t(14)[0], t(14)[1], t(14)[2], "skip", "no Trust Manifests");
    else check("catalog", t(14)[0], t(14)[1], t(14)[2], legacy.length + notArray.length === 0, [...legacy, ...notArray].join("; "));
    if (!withManifests.length) {
      add("catalog", t(15)[0], t(15)[1], t(15)[2], "skip", "no trustManifests");
    } else {
      const noContributor = withManifests.flatMap((e) => (e.trustManifests as unknown[])
        .map((m, i) => ({ m, i }))
        .filter(({ m }) => !isObject(m) || typeof m.contributor !== "string" || !ABS_URI_RE.test(m.contributor))
        .map(({ i }) => `${String(e.identifier ?? "(no identifier)")} trustManifests[${i}]`));
      check("catalog", t(15)[0], t(15)[1], t(15)[2], noContributor.length === 0, noContributor.join(", "));
    }
  }

  // ── Tier: transport (Streamable HTTP, Security & Endpoint) ─────────────────
  const ping = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" });
  const rpcHeaders = { "Content-Type": "application/json", Accept: "application/json, text/event-stream" };
  let foreign: Response | null = null;
  try {
    foreign = await doFetch(target.mcpUrl, {
      method: "POST",
      headers: { ...rpcHeaders, Origin: "https://conformance-check.invalid" },
      body: ping,
      signal: AbortSignal.timeout(timeoutMs),
    });
    await foreign.body?.cancel();
  } catch {
    foreign = null;
  }
  // The spec: servers MUST validate Origin and answer 403 when it is "invalid", to prevent DNS
  // rebinding. It doesn't define "invalid", and the attack it names is on local servers. A public
  // remote server may accept every origin by design (Access-Control-Allow-Origin: *), so the check
  // is a MUST for local servers and a SHOULD for remote ones.
  const local = isLoopback(mcp);
  const originLevel: Level = local ? "must" : "should";
  if (!foreign) {
    add("transport", originLevel, "transport.origin-403", "A foreign Origin is refused with 403", "skip", "MCP endpoint unreachable");
  } else {
    check("transport", originLevel, "transport.origin-403", "A foreign Origin is refused with 403", foreign.status === 403,
      local
        ? `answered ${foreign.status}`
        : `answered ${foreign.status}; fine if this public server accepts every origin by design (the spec leaves "invalid" to the server)`);
  }
  if (!isLoopback(mcp)) {
    add("transport", "should", "transport.rebinding", "A local server refuses a foreign Host (DNS rebinding)", "skip",
      "not a local server");
  } else {
    const status = await (opts.rawStatus ?? rawStatus)(target.mcpUrl, { ...rpcHeaders, Host: "rebind.invalid" }, ping, timeoutMs);
    if (status === null) {
      add("transport", "should", "transport.rebinding", "A local server refuses a foreign Host (DNS rebinding)", "skip",
        "MCP endpoint unreachable");
    } else {
      check("transport", "should", "transport.rebinding", "A local server refuses a foreign Host (DNS rebinding)",
        status === 403, `Host: rebind.invalid answered ${status}`);
    }
  }

  // ── Tier: consistency (discovery.md § Consistency with Runtime Behavior) ─
  // The card is read before connecting; these compare it with what the server says once
  // connected (server/discover, or initialize for a legacy server). All SHOULD NOT contradict,
  // as in the spec. `name` is compared only when serverInfo.name is itself reverse-DNS: a short
  // name is not a contradiction of the card's reverse-DNS name.
  const cardObj = isObject(card) ? card : undefined;
  const remote = cardObj && Array.isArray(cardObj.remotes)
    ? (cardObj.remotes as unknown[]).filter(isObject).find((r) => r.url === target.mcpUrl)
    : undefined;
  const CONSISTENCY = [
    ["consistency.transport", "The card's remote for this endpoint says streamable-http, and it answers as one"],
    ["consistency.protocol-version", "The card's protocol versions don't contradict the server's"],
    ["consistency.version", "The card's version doesn't contradict the server's"],
    ["consistency.name", "The card's name doesn't contradict a reverse-DNS serverInfo.name"],
    ["consistency.title", "The card's title doesn't contradict the server's"],
    ["consistency.description", "The card's description doesn't contradict the server's"],
  ] as const;
  const C = Object.fromEntries(CONSISTENCY) as Record<(typeof CONSISTENCY)[number][0], string>;
  const cAdd = (id: keyof typeof C, status: Status, detail?: string) => add("consistency", "should", id, C[id], status, detail);
  const cCheck = (id: keyof typeof C, ok: boolean, detail: string) => check("consistency", "should", id, C[id], ok, detail);
  const skipAll = (why: string) => { for (const [id] of CONSISTENCY) cAdd(id, "skip", why); };
  if (!cardObj) {
    skipAll("no card to compare");
  } else {
    const live = await connect(doFetch, target.mcpUrl, rpcHeaders, timeoutMs, maxBytes);
    if (!live) {
      skipAll("MCP endpoint unreachable");
    } else if (live.status === 401 || live.status === 403) {
      skipAll(`needs authorization (${live.status})`);
    } else if (live.error) {
      if (remote) cAdd("consistency.transport", "fail", `card says ${String(remote.type)}; ${live.error}`);
      else cAdd("consistency.transport", "skip", "the card declares no remote for this endpoint");
      for (const [id] of CONSISTENCY.slice(1)) cAdd(id, "skip", "the server gave no server/discover or initialize result");
    } else {
      const via = `via ${live.via}`;
      if (!remote) {
        cAdd("consistency.transport", "skip", "the card declares no remote for this endpoint");
      } else {
        cCheck("consistency.transport", remote.type === "streamable-http",
          `card says ${JSON.stringify(remote.type)}; the endpoint answered ${live.via} over Streamable HTTP`);
      }

      const listed = remote && Array.isArray(remote.supportedProtocolVersions)
        ? remote.supportedProtocolVersions.filter((v): v is string => typeof v === "string")
        : undefined;
      const server = live.supportedVersions ?? [];
      if (!listed) {
        cAdd("consistency.protocol-version", "skip", "the card's remote lists no supportedProtocolVersions");
      } else if (live.via === "server/discover") {
        const extra = listed.filter((v) => !server.includes(v));
        cCheck("consistency.protocol-version", extra.length === 0,
          `card lists ${extra.join(", ")}, which the server doesn't support (server: ${server.join(", ")}; ${via})`);
      } else {
        cCheck("consistency.protocol-version", listed.includes(server[0]),
          `server agreed ${server[0]}; card lists ${listed.join(", ")} (${via})`);
      }

      const info = live.serverInfo ?? {};
      const compare = (id: "consistency.version" | "consistency.title" | "consistency.description", field: "version" | "title" | "description") => {
        const mine = cardObj[field];
        const theirs = info[field];
        if (typeof mine !== "string" || typeof theirs !== "string") cAdd(id, "skip", `card or server gives no ${field} (${via})`);
        else cCheck(id, mine === theirs, `card ${JSON.stringify(mine)} vs server ${JSON.stringify(theirs)} (${via})`);
      };
      compare("consistency.version", "version");
      if (typeof info.name === "string" && NAME_RE.test(info.name) && typeof cardObj.name === "string") {
        cCheck("consistency.name", info.name === cardObj.name, `card ${JSON.stringify(cardObj.name)} vs server ${JSON.stringify(info.name)} (${via})`);
      } else {
        cAdd("consistency.name", "skip", `serverInfo.name is not reverse-DNS, so it can't contradict the card's (${via})`);
      }
      compare("consistency.title", "title");
      compare("consistency.description", "description");
    }
  }

  // An optional observer for the test-coverage gate (scripts/check-coverage.mjs). A no-op unless
  // a test harness installs it; it never changes a verdict.
  (globalThis as { __serverCardCheckObserve?: (r: CheckResult[]) => void }).__serverCardCheckObserve?.(results);
  const count = (s: Status) => results.filter((r) => r.status === s).length;
  return {
    mcpUrl: target.mcpUrl,
    cardUrl,
    catalogUrl,
    results,
    passed: count("pass"),
    failed: count("fail"),
    skipped: count("skip"),
    mustFailures: results.filter((r) => r.status === "fail" && r.level === "must").length,
  };
}
