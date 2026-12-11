// Pocket Scout server — single-file Worker (paste into worker.js in the dashboard).
// Merged from server/src/{config,coingecko,screen,brief,scout,index}.ts.
// Plain JavaScript (no TypeScript types) so it deploys as worker.js.
//   Cron (every 15 min): run the scout, save the brief to KV, push new vetted pools.
//   GET  /api/latest            — last brief (vetted + watchlist + timestamp + source)
//   POST /api/register-push     — { "expoPushToken": "ExponentPushToken[...]" }
//   GET  /api/scan?address=... — live verdict for one token mint
//   GET  /api/alerts            — alert history (newest first, max 100)
//   GET  /api/wallet?address=... — wallet PnL (Mode B / Analyst plan only)
//   GET  /                     — health check
// All CoinGecko calls go through this Worker. The API key lives only as the
// Worker secret COINGECKO_API_KEY and is never logged or sent to the app.

// --- config ---------------------------------------------------------------
const CONFIG = {
  minPoolAgeHours: 1,
  maxPoolAgeHours: 24,
  minLiquidityUsd: 10_000,
  freshMinLiquidityUsd: 1_000,
  fdvMinUsd: 10_000,
  fdvMaxUsd: 5_000_000,
  minUniqueTraders24h: 50,
  minBuyRatio: 0.55,
  maxTop10HolderPct: 50,
  enrichFresh: 8,
  enrichTrending: 8,
  requestDelayMs: 600,
};

const WSOL = "So11111111111111111111111111111111111111112";

// --- coingecko (onchain client) -------------------------------------------
const CG_BASE = "https://pro-api.coingecko.com/api/v3";
const GT_BASE = "https://api.geckoterminal.com/api/v2";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class OnchainClient {
  constructor(apiKey) {
    this.apiKey = apiKey;
    this.mode = apiKey ? "coingecko" : "geckoterminal";
    this.fellBack = false;
    this.lastCallAt = 0;
  }

  getMode() {
    return this.mode;
  }

  getSourceLabel() {
    return this.mode === "coingecko"
      ? "CoinGecko Pro API (pro-api.coingecko.com, onchain)"
      : "GeckoTerminal (api.geckoterminal.com, CoinGecko onchain data, no key)";
  }

  poolPageUrl(poolAddress) {
    return this.mode === "coingecko"
      ? `https://www.coingecko.com/en/pools/solana/${poolAddress}`
      : `https://www.geckoterminal.com/solana/pools/${poolAddress}`;
  }

  tokenPageUrl(tokenAddress) {
    return `https://www.geckoterminal.com/solana/tokens/${tokenAddress}`;
  }

  async throttle() {
    const wait = this.lastCallAt + CONFIG.requestDelayMs - Date.now();
    if (wait > 0) await sleep(wait);
    this.lastCallAt = Date.now();
  }

  async fetchJson(url, headers, retryCount = 0) {
    await this.throttle();
    let res;
    try {
      res = await fetch(url, { headers: { Accept: "application/json", ...headers } });
    } catch (err) {
      console.error(`[coingecko] network error for ${new URL(url).pathname}: ${err.message}`);
      return { status: 0, json: null };
    }
    if ((res.status === 429 || res.status >= 500) && retryCount < 2) {
      const retryAfter = Number(res.headers.get("retry-after"));
      const waitMs = Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter * 1000, 5000) : 3000 * (retryCount + 1);
      console.log(`[coingecko] HTTP ${res.status} on ${new URL(url).pathname} — retrying in ${waitMs / 1000}s`);
      await sleep(waitMs);
      return this.fetchJson(url, headers, retryCount + 1);
    }
    if (!res.ok) return { status: res.status, json: null };
    try {
      return { status: res.status, json: await res.json() };
    } catch {
      return { status: res.status, json: null };
    }
  }

  async dualGet(cgPath, gtPath) {
    if (this.mode === "coingecko") {
      // Header value is never logged.
      const r = await this.fetchJson(`${CG_BASE}${cgPath}`, { "x-cg-pro-api-key": this.apiKey });
      if (r.status === 401 || r.status === 403) {
        if (!this.fellBack) {
          console.log(`[coingecko] Mode B rejected (HTTP ${r.status}) — falling back to GeckoTerminal (Mode A)`);
          this.fellBack = true;
        }
        this.mode = "geckoterminal";
      } else if (r.json !== null) {
        return r.json;
      } else {
        console.error(`[coingecko] Mode B request failed (HTTP ${r.status}): ${cgPath}`);
        return null;
      }
    }
    const r = await this.fetchJson(`${GT_BASE}${gtPath}`, {});
    if (r.json === null) {
      console.error(`[coingecko] GeckoTerminal request failed (HTTP ${r.status}): ${gtPath}`);
      return null;
    }
    return r.json;
  }

  async getTrendingPools() {
    const json = await this.dualGet(
      "/onchain/networks/solana/trending_pools",
      "/networks/solana/trending_pools",
    );
    if (json === null) return [];
    return dataArray(json).map(parsePool).filter((p) => p !== null);
  }

  async getNewPools(page = 1) {
    const json = await this.dualGet(
      "/onchain/networks/solana/new_pools",
      `/networks/solana/new_pools?page=${page}`,
    );
    if (json === null) return [];
    return dataArray(json).map(parsePool).filter((p) => p !== null);
  }

  async getPool(poolAddress) {
    const json = await this.dualGet(
      `/onchain/networks/solana/pools/${poolAddress}`,
      `/networks/solana/pools/${poolAddress}`,
    );
    if (json === null) return null;
    return parsePool(dataObject(json));
  }

  async getPoolsForToken(tokenAddress) {
    const json = await this.dualGet(
      `/onchain/networks/solana/tokens/${tokenAddress}/pools`,
      `/networks/solana/tokens/${tokenAddress}/pools`,
    );
    if (json === null) return [];
    return dataArray(json)
      .map(parsePool)
      .filter((p) => p !== null)
      .sort((a, b) => (b.liquidityUsd ?? 0) - (a.liquidityUsd ?? 0));
  }

  async getTokenInfo(tokenAddress) {
    const json = await this.dualGet(
      `/onchain/networks/solana/tokens/${tokenAddress}/info`,
      `/networks/solana/tokens/${tokenAddress}/info`,
    );
    if (json === null) return null;
    return parseTokenInfo(dataObject(json));
  }

  async getWalletPnl(address) {
    if (this.mode !== "coingecko") return null;
    const r = await this.fetchJson(`${CG_BASE}/onchain/wallets/${address}/pnl?networks=solana`, {
      "x-cg-pro-api-key": this.apiKey,
    });
    if (r.json === null) {
      console.error(`[coingecko] wallet PnL request failed (HTTP ${r.status})`);
      return null;
    }
    return parseWalletPnl(address, r.json);
  }
}

// --- parsing (same shapes as the scout) ------------------------------------
function toNum(v) {
  if (v === null || v === undefined) return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

function toStr(v) {
  return typeof v === "string" && v.length > 0 ? v : null;
}

function stripNetwork(id) {
  return typeof id === "string" ? id.replace(/^solana_/, "") : "";
}

function parsePool(raw) {
  if (!raw || typeof raw !== "object") return null;
  const r = raw;
  const a = r.attributes ?? {};
  const rel = r.relationships ?? {};
  const address = toStr(a.address);
  if (!address) return null;
  const name = toStr(a.name) ?? address;
  const parts = name.split(" / ");
  const tx24 = a.transactions?.h24 ?? {};
  const vol24 = a.volume_usd?.h24;
  const chg24 = a.price_change_percentage?.h24;
  const baseMint = stripNetwork(rel.base_token?.data?.id);
  const quoteMint = stripNetwork(rel.quote_token?.data?.id);
  return {
    poolAddress: address,
    baseMint,
    quoteMint,
    dex: toStr(rel.dex?.data?.id) ?? "unknown",
    name,
    baseSymbol: parts[0] ?? name,
    quoteSymbol: parts[1] ?? (quoteMint === WSOL ? "SOL" : "unknown"),
    priceUsd: toNum(a.base_token_price_usd),
    fdvUsd: toNum(a.fdv_usd),
    marketCapUsd: toNum(a.market_cap_usd),
    liquidityUsd: toNum(a.reserve_in_usd),
    volume24hUsd: toNum(vol24),
    buys24h: toNum(tx24.buys),
    sells24h: toNum(tx24.sells),
    uniqueTraders24h: toNum(tx24.unique_traders),
    priceChange24hPct: toNum(chg24),
    poolCreatedAt: toStr(a.pool_created_at),
  };
}

function parseWalletPnl(address, raw) {
  if (!raw || typeof raw !== "object") return null;
  const a = raw.data?.attributes;
  if (!a) return null;
  const stats = Array.isArray(a.token_stats) ? a.token_stats : [];
  return {
    address,
    realizedPnlUsd: toNum(a.total_realized_pnl_usd) ?? 0,
    unrealizedPnlUsd: toNum(a.total_unrealized_pnl_usd) ?? 0,
    totalTokens: toNum(a.total_tokens) ?? stats.length,
    tokenStats: stats
      .map((t) => {
        if (!t || typeof t !== "object") return null;
        const s = t;
        const tokenAddress = toStr(s.address);
        if (!tokenAddress) return null;
        return {
          address: tokenAddress,
          symbol: toStr(s.symbol),
          name: toStr(s.name),
          realizedPnlUsd: toNum(s.realized_pnl_usd) ?? 0,
          unrealizedPnlUsd: toNum(s.unrealized_pnl_usd),
        };
      })
      .filter((t) => t !== null),
  };
}

function parseTokenInfo(raw) {
  if (!raw || typeof raw !== "object") return null;
  const a = raw.attributes ?? {};
  const address = toStr(a.address);
  if (!address) return null;
  const holders = a.holders ?? {};
  return {
    address,
    name: toStr(a.name),
    symbol: toStr(a.symbol),
    mintAuthority: toStr(a.mint_authority),
    freezeAuthority: toStr(a.freeze_authority),
    isHoneypot: toStr(a.is_honeypot),
    gtScore: toNum(a.gt_score),
    holdersCount: toNum(holders.count),
    top10HolderPct: toNum(holders.distribution_percentage),
    developerHoldingPct: toNum(a.developer_holding_percentage),
    coingeckoCoinId: toStr(a.coingecko_coin_id),
  };
}

function dataArray(json) {
  if (!json || typeof json !== "object") return [];
  const d = json.data;
  return Array.isArray(d) ? d : [];
}

function dataObject(json) {
  if (!json || typeof json !== "object") return null;
  const d = json.data;
  return Array.isArray(d) ? (d[0] ?? null) : d;
}

// --- screening rules --------------------------------------------------------
function fmtAge(ms) {
  const mins = Math.floor(ms / 60_000);
  if (mins < 60) return `${mins}m`;
  const h = ms / 3_600_000;
  return `${h < 10 ? h.toFixed(1) : Math.round(h)}h`;
}

/**
 * Full strict screen (vetted tier): age 1–24h, liquidity, traders,
 * buy ratio, FDV band, security.
 */
function screenPool(pool, info, now = new Date()) {
  const ok = [];
  const bad = [];
  const notes = [];

  // 1. Age
  if (!pool.poolCreatedAt) {
    bad.push("pool_created_at missing — age unknown, cannot verify pool is new");
  } else {
    const ageMs = now.getTime() - Date.parse(pool.poolCreatedAt);
    if (Number.isNaN(ageMs) || ageMs < 0) {
      bad.push("pool_created_at unparsable — age unknown");
    } else if (ageMs < CONFIG.minPoolAgeHours * 3_600_000) {
      bad.push(`pool only ${fmtAge(ageMs)} old (< ${CONFIG.minPoolAgeHours}h minimum) — too new to judge`);
    } else if (ageMs > CONFIG.maxPoolAgeHours * 3_600_000) {
      bad.push(`pool ${fmtAge(ageMs)} old (> ${CONFIG.maxPoolAgeHours}h) — no longer new`);
    } else {
      ok.push(`pool age ${fmtAge(ageMs)} (within 24h window, ≥ ${CONFIG.minPoolAgeHours}h)`);
    }
  }

  // 2. Liquidity
  if (pool.liquidityUsd === null) {
    bad.push("liquidity unknown (reserve_in_usd missing)");
  } else if (pool.liquidityUsd < CONFIG.minLiquidityUsd) {
    bad.push(`liquidity ${fmtUsd(pool.liquidityUsd)} < minimum ${fmtUsd(CONFIG.minLiquidityUsd)}`);
  } else {
    ok.push(`liquidity ${fmtUsd(pool.liquidityUsd)} ≥ ${fmtUsd(CONFIG.minLiquidityUsd)}`);
  }

  // 3. Activity: unique traders + buy ratio
  const buys = pool.buys24h;
  const sells = pool.sells24h;
  if (buys === null || sells === null) {
    notes.push("note: 24h buy/sell counts unavailable (unknown)");
  } else if (buys + sells === 0) {
    bad.push("no trades in the last 24h");
  } else {
    const ratio = buys / (buys + sells);
    const pct = (ratio * 100).toFixed(0);
    if (ratio < CONFIG.minBuyRatio) {
      bad.push(`buy ratio ${pct}% < 55% (buys ${buys}, sells ${sells})`);
    } else {
      ok.push(`buy ratio ${pct}% (buys ${buys}, sells ${sells})`);
    }
  }
  if (pool.uniqueTraders24h === null) {
    notes.push("note: 24h unique trader count unknown");
  } else if (pool.uniqueTraders24h < CONFIG.minUniqueTraders24h) {
    bad.push(`only ${pool.uniqueTraders24h} unique traders in 24h (< ${CONFIG.minUniqueTraders24h})`);
  } else {
    ok.push(`${pool.uniqueTraders24h} unique traders in 24h (≥ ${CONFIG.minUniqueTraders24h})`);
  }

  // 4. FDV band ($10k–$5M), market_cap_usd as fallback
  const fdv = pool.fdvUsd ?? pool.marketCapUsd;
  if (fdv === null) {
    notes.push("note: FDV unknown (fdv_usd and market_cap_usd both null)");
  } else if (fdv < CONFIG.fdvMinUsd) {
    bad.push(`FDV ${fmtUsd(fdv)} below ${fmtUsd(CONFIG.fdvMinUsd)} floor`);
  } else if (fdv > CONFIG.fdvMaxUsd) {
    bad.push(`FDV ${fmtUsd(fdv)} above ${fmtUsd(CONFIG.fdvMaxUsd)} cap`);
  } else {
    ok.push(`FDV ${fmtUsd(fdv)} within ${fmtUsd(CONFIG.fdvMinUsd)}–${fmtUsd(CONFIG.fdvMaxUsd)} band`);
  }

  // 5. Security, from token info (only when available)
  checkSecurity(info, ok, bad, notes);

  const verdict = bad.length === 0 ? "pass" : "fail";
  return { verdict, reasons: verdict === "pass" ? [...ok, ...notes] : [...bad, ...notes] };
}

/**
 * Fresh-pool screen (watchlist tier). Minutes-old pools have no trading
 * history to judge, so this only asks: some liquidity + clean security.
 * A pass means "worth watching", not "vetted".
 */
function screenFresh(pool, info) {
  const ok = [];
  const bad = [];
  const notes = [];

  if (pool.liquidityUsd === null) {
    bad.push("liquidity unknown (reserve_in_usd missing)");
  } else if (pool.liquidityUsd < CONFIG.freshMinLiquidityUsd) {
    bad.push(`liquidity ${fmtUsd(pool.liquidityUsd)} < ${fmtUsd(CONFIG.freshMinLiquidityUsd)} watch floor`);
  } else {
    ok.push(`liquidity ${fmtUsd(pool.liquidityUsd)} ≥ ${fmtUsd(CONFIG.freshMinLiquidityUsd)}`);
  }

  checkSecurity(info, ok, bad, notes);

  const verdict = bad.length === 0 ? "pass" : "fail";
  return { verdict, reasons: verdict === "pass" ? [...ok, ...notes] : [...bad, ...notes] };
}

function checkSecurity(info, ok, bad, notes) {
  if (info === null) {
    notes.push("note: token security info unavailable — mint/freeze authority, honeypot and holders not checked");
    return;
  }
  if (info.mintAuthority === "yes") {
    bad.push("mint authority still active (supply can be inflated)");
  } else if (info.mintAuthority === "no") {
    ok.push("mint authority revoked");
  } else {
    notes.push("note: mint authority unknown");
  }
  if (info.freezeAuthority === "yes") {
    bad.push("freeze authority still active (holders can be frozen)");
  } else if (info.freezeAuthority === "no") {
    ok.push("freeze authority revoked");
  } else {
    notes.push("note: freeze authority unknown");
  }
  if (info.isHoneypot === "yes") {
    bad.push("flagged as honeypot");
  } else if (info.isHoneypot === "no") {
    ok.push("not flagged as honeypot");
  } else {
    notes.push("note: honeypot status unknown");
  }
  if (info.top10HolderPct === null) {
    notes.push("note: top-10 holder share not yet indexed (unknown)");
  } else if (info.top10HolderPct > CONFIG.maxTop10HolderPct) {
    bad.push(`top-10 holders own ${info.top10HolderPct.toFixed(1)}% (> ${CONFIG.maxTop10HolderPct}% max)`);
  } else {
    ok.push(`top-10 holders own ${info.top10HolderPct.toFixed(1)}% (≤ ${CONFIG.maxTop10HolderPct}%)`);
  }
  if (info.gtScore === null) {
    notes.push("note: gt_score not yet computed (null)");
  } else {
    notes.push(`note: gt_score ${info.gtScore}`);
  }
  if (info.developerHoldingPct !== null) {
    notes.push(`note: developer holds ${info.developerHoldingPct.toFixed(1)}%`);
  }
}

// --- brief ------------------------------------------------------------------
function fmtUsd(n) {
  if (n === null) return "unknown";
  return "$" + Math.round(n).toLocaleString("en-US");
}

function fmtPrice(n) {
  if (n === null) return "unknown";
  if (n >= 0.01) return "$" + String(parseFloat(n.toFixed(4)));
  return "$" + n.toPrecision(3);
}

function toPoolResult(client, pool, reasons) {
  return {
    base_symbol: pool.baseSymbol,
    quote_symbol: pool.quoteSymbol,
    name: pool.name,
    pool_address: pool.poolAddress,
    base_mint: pool.baseMint ?? null,
    liquidity_usd: pool.liquidityUsd,
    volume_24h_usd: pool.volume24hUsd,
    price_usd: pool.priceUsd,
    pool_created_at: pool.poolCreatedAt,
    coingecko_url: client.poolPageUrl(pool.poolAddress),
    reasons,
  };
}

function buildBrief(args) {
  return {
    generated_at: new Date().toISOString(),
    source: args.source,
    screened: args.screened,
    passed: args.passed,
    watch: args.watch,
    failed: args.failed,
    notes: args.notes,
  };
}

// --- cron scout run + Expo Push ---------------------------------------------
const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";

async function kvJson(kv, key, fallback) {
  const raw = await kv.get(key);
  if (!raw) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

/** Send one Expo Push message to many tokens in a single POST. No FCM key needed server-side. */
async function sendExpoPush(tokens, title, body, data) {
  if (tokens.length === 0) return 0;
  const messages = tokens.map((to) => ({ to, sound: "default", title, body, data }));
  let res;
  try {
    res = await fetch(EXPO_PUSH_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(messages),
    });
  } catch (err) {
    console.error(`[push] network error: ${err.message}`);
    return 0;
  }
  if (!res.ok) {
    console.error(`[push] Expo returned HTTP ${res.status}`);
    return 0;
  }
  let sent = 0;
  try {
    const json = await res.json();
    sent = (json.data ?? []).filter((d) => d.status === "ok").length;
  } catch {
    sent = tokens.length; // 200 but unparsable receipt — assume delivered
  }
  return sent;
}

async function runScout(env) {
  const client = new OnchainClient(env.COINGECKO_API_KEY ?? "");
  console.log(`[scout] mode: ${client.getMode()} (${client.getSourceLabel()})`);

  const notes = [
    `Source: ${client.getSourceLabel()}.`,
    "Vetted = full strict screen (age 1-24h, liquidity, traders, buy ratio, FDV band, security). Watchlist = fresh pools passing the security-only screen — worth watching, not vetted.",
    "Scores and labels are computed by this scout, not CoinGecko fields.",
    "Not investment advice — verify every pool at its linked source before acting.",
  ];

  const [fresh, trending] = await Promise.all([client.getNewPools(1), client.getTrendingPools()]);
  console.log(`[scout] fetched ${fresh.length} new pools + ${trending.length} trending pools`);

  const passed = [];
  const watch = [];
  const failed = [];
  let screened = 0;

  async function enrich(pool) {
    let info = null;
    try {
      info = pool.baseMint ? await client.getTokenInfo(pool.baseMint) : null;
    } catch (err) {
      console.error(`[scout] token info failed for ${pool.baseMint}: ${err.message}`);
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
  const alerted = await kvJson(env.SCOUT_KV, "alerted", []);
  const alertedSet = new Set(alerted);
  const newlyAlerted = passed.map((p) => p.pool_address).filter((a) => !alertedSet.has(a));
  let pushSent = 0;
  const tokens = await kvJson(env.SCOUT_KV, "push_tokens", []);
  if (newlyAlerted.length > 0 && tokens.length > 0) {
    for (const pool of passed.filter((p) => newlyAlerted.includes(p.pool_address))) {
      const sent = await sendExpoPush(
        tokens,
        "Pool passed screening!",
        `${pool.base_symbol}/${pool.quote_symbol} passed every rule — liq ${fmtUsd(pool.liquidity_usd)}, price ${fmtPrice(pool.price_usd)}`,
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
    const history = await kvJson(env.SCOUT_KV, "alert_history", []);
    const newRecords = passed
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

// --- HTTP handlers ----------------------------------------------------------
const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

async function handleLatest(env) {
  const raw = await env.SCOUT_KV.get("latest");
  if (!raw) {
    return json({ brief: null, message: "No brief yet — the next cron run (every 15 min) will produce one." });
  }
  return json({ brief: JSON.parse(raw) });
}

async function handleAlerts(env) {
  const raw = await env.SCOUT_KV.get("alert_history");
  let alerts = [];
  if (raw) {
    try {
      alerts = JSON.parse(raw);
    } catch {
      alerts = [];
    }
  }
  return json({ alerts, count: alerts.length });
}

async function handleRegisterPush(req, env) {
  let body;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid JSON body" }, 400);
  }
  const token = body?.expoPushToken;
  if (typeof token !== "string" || !token.startsWith("ExponentPushToken[")) {
    return json({ error: "expoPushToken must be an Expo push token (ExponentPushToken[...])" }, 400);
  }
  const raw = await env.SCOUT_KV.get("push_tokens");
  const tokens = raw ? JSON.parse(raw) : [];
  if (!tokens.includes(token)) {
    tokens.push(token);
    await env.SCOUT_KV.put("push_tokens", JSON.stringify(tokens));
  }
  return json({ ok: true, tokens: tokens.length });
}

async function handleScan(req, env) {
  const address = new URL(req.url).searchParams.get("address")?.trim();
  if (!address) {
    return json({ error: "Missing query param: ?address=<token mint>" }, 400);
  }
  const client = new OnchainClient(env.COINGECKO_API_KEY ?? "");
  const pools = await client.getPoolsForToken(address);
  if (pools.length === 0) {
    return json({ verdict: "tolak", address, pool: null, reasons: ["no Solana pool found for this token address"] }, 404);
  }
  const pool = pools[0]; // highest liquidity first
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

async function handleWallet(req, env) {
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
  async fetch(req, env) {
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

  async scheduled(_event, env, ctx) {
    ctx.waitUntil(
      runScout(env).catch((err) => console.error("[scout] cron run failed:", err.message)),
    );
  },
};
