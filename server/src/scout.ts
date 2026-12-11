// Cron scout run + Expo Push.
// Same two-stream logic as ~/workspace/superteam-longtail-scout/src/scout.ts:
//   FRESH: newest pools -> security-only screen -> watchlist.
//   VETTED: trending pools -> full strict screen -> vetted.
// The brief is saved to KV ("latest"). Vetted pools that were never
// alerted before (KV "alerted": pool addresses) trigger ONE Expo Push
// each to every registered token (KV "push_tokens"), then are marked alerted.
import { CONFIG } from "./config.js";
import { OnchainClient, type PoolData, type TokenInfo } from "./coingecko.js";
import { screenPool, screenFresh } from "./screen.js";
import { buildBrief, toPoolResult, fmtUsd, fmtPrice, type Brief, type PoolResult } from "./brief.js";

export interface ScoutEnv {
  COINGECKO_API_KEY?: string;
  SCOUT_KV: KVNamespace;
}

export interface ScoutRunResult {
  brief: Brief;
  newlyAlerted: string[];
  pushSent: number;
  pushTokens: number;
}

/** One alerted pool as stored in KV "alert_history" (max 100, newest first). */
export interface AlertRecord {
  pool_address: string;
  base_symbol: string;
  quote_symbol: string;
  name: string;
  base_mint: string | null;
  alerted_at: string;
  liquidity_usd: number | null;
  price_usd: number | null;
  coingecko_url: string;
  reasons: string[];
}

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";

async function kvJson<T>(kv: KVNamespace, key: string, fallback: T): Promise<T> {
  const raw = await kv.get(key);
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

/** Send one Expo Push message to many tokens in a single POST. No FCM key needed server-side. */
export async function sendExpoPush(tokens: string[], title: string, body: string, data: Record<string, string>): Promise<number> {
  if (tokens.length === 0) return 0;
  const messages = tokens.map((to) => ({ to, sound: "default", title, body, data }));
  let res: Response;
  try {
    res = await fetch(EXPO_PUSH_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(messages),
    });
  } catch (err) {
    console.error(`[push] network error: ${(err as Error).message}`);
    return 0;
  }
  if (!res.ok) {
    console.error(`[push] Expo returned HTTP ${res.status}`);
    return 0;
  }
  let sent = 0;
  try {
    const json = (await res.json()) as { data?: Array<{ status?: string; message?: string; details?: { error?: string } }> };
    sent = (json.data ?? []).filter((d) => d.status === "ok").length;
  } catch {
    sent = tokens.length; // 200 but unparsable receipt — assume delivered
  }
  return sent;
}

export async function runScout(env: ScoutEnv): Promise<ScoutRunResult> {
  const client = new OnchainClient(env.COINGECKO_API_KEY ?? "");
  console.log(`[scout] mode: ${client.getMode()} (${client.getSourceLabel()})`);

  const notes: string[] = [
    `Source: ${client.getSourceLabel()}.`,
    "Vetted = full strict screen (age 1-24h, liquidity, traders, buy ratio, FDV band, security). Watchlist = fresh pools passing the security-only screen — worth watching, not vetted.",
    "Scores and labels are computed by this scout, not CoinGecko fields.",
    "Not investment advice — verify every pool at its linked source before acting.",
  ];

  const [fresh, trending] = await Promise.all([client.getNewPools(1), client.getTrendingPools()]);
  console.log(`[scout] fetched ${fresh.length} new pools + ${trending.length} trending pools`);

  const passed: PoolResult[] = [];
  const watch: PoolResult[] = [];
  const failed: PoolResult[] = [];
  let screened = 0;

  async function enrich(pool: PoolData): Promise<TokenInfo | null> {
    let info: TokenInfo | null = null;
    try {
      info = pool.baseMint ? await client.getTokenInfo(pool.baseMint) : null;
    } catch (err) {
      console.error(`[scout] token info failed for ${pool.baseMint}: ${(err as Error).message}`);
    }
    if (info === null) {
      notes.push(`Token info unavailable for ${pool.baseSymbol} (${pool.baseMint || "unknown mint"}) — security checks skipped for that pool.`);
    }
    return info;
  }

  if (fresh.length === 0 && trending.length === 0) {
    notes.push("No pools returned by the API in this run — nothing screened.");
  } else {
    for (const pool of fresh.slice(0, CONFIG.enrichFresh)) {
      const result = screenFresh(pool, await enrich(pool));
      screened += 1;
      const pr = toPoolResult(client, pool, result.reasons);
      if (result.verdict === "pass") watch.push(pr);
      else failed.push(pr);
      console.log(`[scout] FRESH ${result.verdict.toUpperCase()} ${pool.name} — ${result.reasons[0] ?? ""}`);
    }
    for (const pool of trending.slice(0, CONFIG.enrichTrending)) {
      const result = screenPool(pool, await enrich(pool));
      screened += 1;
      const pr = toPoolResult(client, pool, result.reasons);
      if (result.verdict === "pass") passed.push(pr);
      else failed.push(pr);
      console.log(`[scout] VETTED ${result.verdict.toUpperCase()} ${pool.name} — ${result.reasons[0] ?? ""}`);
    }
    if (fresh.length > CONFIG.enrichFresh) {
      notes.push(`Only the ${CONFIG.enrichFresh} newest pools were screened (rate-limit budget); ${fresh.length - CONFIG.enrichFresh} more were returned on page 1.`);
    }
    if (trending.length > CONFIG.enrichTrending) {
      notes.push(`Only the top ${CONFIG.enrichTrending} trending pools were screened (rate-limit budget).`);
    }
  }

  const brief = buildBrief({ source: client.getSourceLabel(), screened, passed, watch, failed, notes });
  await env.SCOUT_KV.put("latest", JSON.stringify(brief));
  console.log(`[scout] SUMMARY: screened=${screened} vetted=${passed.length} watch=${watch.length} failed=${failed.length} mode=${client.getMode()}`);

  // Push ONLY for vetted pools never alerted before.
  const alerted = await kvJson<string[]>(env.SCOUT_KV, "alerted", []);
  const alertedSet = new Set(alerted);
  const newlyAlerted = passed.map((p) => p.pool_address).filter((a) => !alertedSet.has(a));
  let pushSent = 0;
  const tokens = await kvJson<string[]>(env.SCOUT_KV, "push_tokens", []);
  if (newlyAlerted.length > 0 && tokens.length > 0) {
    for (const pool of passed.filter((p) => newlyAlerted.includes(p.pool_address))) {
      const sent = await sendExpoPush(
        tokens,
        "Pool lolos screening!",
        `${pool.base_symbol}/${pool.quote_symbol} lolos semua aturan — liq ${fmtUsd(pool.liquidity_usd)}, harga ${fmtPrice(pool.price_usd)}`,
        { pool: `${pool.base_symbol}/${pool.quote_symbol}`, poolAddress: pool.pool_address, baseMint: pool.base_mint ?? "", url: pool.coingecko_url },
      );
      pushSent += sent;
      console.log(`[scout] push for ${pool.name}: ${sent}/${tokens.length} delivered`);
    }
  } else if (newlyAlerted.length > 0) {
    console.log(`[scout] ${newlyAlerted.length} new vetted pool(s) but no push tokens registered — no push sent`);
  }
  if (newlyAlerted.length > 0) {
    await env.SCOUT_KV.put("alerted", JSON.stringify([...alerted, ...newlyAlerted]));
    // Alert history (KV "alert_history"): newest first, capped at 100 records.
    const alertedAt = new Date().toISOString();
    const history = await kvJson<AlertRecord[]>(env.SCOUT_KV, "alert_history", []);
    const newRecords: AlertRecord[] = passed
      .filter((p) => newlyAlerted.includes(p.pool_address))
      .map((p) => ({
        pool_address: p.pool_address,
        base_symbol: p.base_symbol,
        quote_symbol: p.quote_symbol,
        name: p.name,
        base_mint: p.base_mint,
        alerted_at: alertedAt,
        liquidity_usd: p.liquidity_usd,
        price_usd: p.price_usd,
        coingecko_url: p.coingecko_url,
        reasons: p.reasons,
      }));
    await env.SCOUT_KV.put("alert_history", JSON.stringify([...newRecords, ...history].slice(0, 100)));
  }

  return { brief, newlyAlerted, pushSent, pushTokens: tokens.length };
}
