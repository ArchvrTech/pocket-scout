// Pocket Scout server — Cloudflare Worker.
//   Cron (every 15 min): run the scout, save the brief to KV, push new vetted pools.
//   GET  /api/latest            — last brief (vetted + watchlist + timestamp + source)
//   POST /api/register-push     — { "expoPushToken": "ExponentPushToken[...]" }
//   GET  /api/scan?address=... — live verdict for one token mint
//   GET  /api/alerts            — alert history (newest first, max 100)
//   GET  /api/wallet?address=... — wallet PnL (Mode B / Analyst plan only)
//   GET  /                     — health check
// All CoinGecko calls go through this Worker. The API key lives only as the
// Worker secret COINGECKO_API_KEY and is never logged or sent to the app.
import { OnchainClient } from "./coingecko.js";
import { screenPool, screenFresh } from "./screen.js";
import { runScout, type AlertRecord, type ScoutEnv } from "./scout.js";
import { fmtUsd } from "./brief.js";

export interface Env extends ScoutEnv {
  COINGECKO_API_KEY?: string;
  SCOUT_KV: KVNamespace;
}

const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

async function handleLatest(env: Env): Promise<Response> {
  const raw = await env.SCOUT_KV.get("latest");
  if (!raw) {
    return json({ brief: null, message: "No brief yet — the next cron run (every 15 min) will produce one." });
  }
  return json({ brief: JSON.parse(raw) });
}

async function handleAlerts(env: Env): Promise<Response> {
  const raw = await env.SCOUT_KV.get("alert_history");
  let alerts: AlertRecord[] = [];
  if (raw) {
    try {
      alerts = JSON.parse(raw) as AlertRecord[];
    } catch {
      alerts = [];
    }
  }
  return json({ alerts, count: alerts.length });
}

async function handleRegisterPush(req: Request, env: Env): Promise<Response> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid JSON body" }, 400);
  }
  const token = (body as Record<string, unknown>)?.expoPushToken;
  if (typeof token !== "string" || !token.startsWith("ExponentPushToken[")) {
    return json({ error: "expoPushToken must be an Expo push token (ExponentPushToken[...])" }, 400);
  }
  const raw = await env.SCOUT_KV.get("push_tokens");
  const tokens: string[] = raw ? (JSON.parse(raw) as string[]) : [];
  if (!tokens.includes(token)) {
    tokens.push(token);
    await env.SCOUT_KV.put("push_tokens", JSON.stringify(tokens));
  }
  return json({ ok: true, tokens: tokens.length });
}

async function handleScan(req: Request, env: Env): Promise<Response> {
  const address = new URL(req.url).searchParams.get("address")?.trim();
  if (!address) {
    return json({ error: "Missing query param: ?address=<token mint>" }, 400);
  }
  const client = new OnchainClient(env.COINGECKO_API_KEY ?? "");
  const pools = await client.getPoolsForToken(address);
  if (pools.length === 0) {
    return json({ verdict: "tolak", address, pool: null, reasons: ["no Solana pool found for this token address"] }, 404);
  }
  const pool = pools[0]!; // highest liquidity first
  const info = pool.baseMint ? await client.getTokenInfo(pool.baseMint) : null;
  const full = screenPool(pool, info);
  const fresh = screenFresh(pool, info);
  // lolos = passes the full strict screen; pantau = clean security but too
  // new / too thin to vet yet; tolak = fails both.
  const verdict = full.verdict === "pass" ? "lolos" : fresh.verdict === "pass" ? "pantau" : "tolak";
  const reasons = verdict === "lolos" ? full.reasons : verdict === "pantau" ? fresh.reasons : full.reasons;
  return json({
    verdict,
    address,
    token: { symbol: pool.baseSymbol, name: pool.name, mint: pool.baseMint },
    pool: {
      pool_address: pool.poolAddress,
      name: pool.name,
      dex: pool.dex,
      liquidity_usd: fmtUsd(pool.liquidityUsd),
      price_usd: pool.priceUsd,
      pool_created_at: pool.poolCreatedAt,
      url: client.poolPageUrl(pool.poolAddress),
    },
    reasons,
    source: client.getSourceLabel(),
  });
}

async function handleWallet(req: Request, env: Env): Promise<Response> {
  const address = new URL(req.url).searchParams.get("address")?.trim();
  if (!address) {
    return json({ error: "Missing query param: ?address=<solana wallet address>" }, 400);
  }
  const client = new OnchainClient(env.COINGECKO_API_KEY ?? "");
  const pnl = await client.getWalletPnl(address);
  if (pnl === null) {
    return json(
      {
        available: false,
        error: "Wallet PnL requires the CoinGecko Analyst plan (Mode B) — active once the Worker is deployed with the key.",
      },
      503,
    );
  }
  const topTokens = [...pnl.tokenStats]
    .sort((a, b) => b.realizedPnlUsd - a.realizedPnlUsd)
    .slice(0, 10)
    .map((t) => ({
      symbol: t.symbol,
      address: t.address,
      realized_pnl_usd: t.realizedPnlUsd,
      unrealized_pnl_usd: t.unrealizedPnlUsd,
    }));
  return json({
    available: true,
    address: pnl.address,
    realized_pnl_usd: pnl.realizedPnlUsd,
    unrealized_pnl_usd: pnl.unrealizedPnlUsd,
    total_tokens: pnl.totalTokens,
    top_tokens: topTokens,
  });
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (req.method === "GET" && url.pathname === "/api/latest") return handleLatest(env);
    if (req.method === "POST" && url.pathname === "/api/register-push") return handleRegisterPush(req, env);
    if (req.method === "GET" && url.pathname === "/api/alerts") return handleAlerts(env);
    if (req.method === "GET" && url.pathname === "/api/scan") return handleScan(req, env);
    if (req.method === "GET" && url.pathname === "/api/wallet") return handleWallet(req, env);
    if (req.method === "GET" && url.pathname === "/") {
      return json({ ok: true, service: "pocket-scout-server", endpoints: ["GET /api/latest", "POST /api/register-push", "GET /api/scan?address=<mint>", "GET /api/wallet?address=<wallet>", "GET /api/alerts"] });
    }
    return json({ error: "Not found" }, 404);
  },

  async scheduled(_event: ScheduledEvent, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(
      runScout(env).catch((err) => console.error("[scout] cron run failed:", (err as Error).message)),
    );
  },
};
