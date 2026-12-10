// Pocket Scout server — shared config/thresholds.
// Ported from ~/workspace/superteam-longtail-scout/src/config.ts + screen.ts.
// No secrets here. The CoinGecko key lives only as a Worker secret
// (env.COINGECKO_API_KEY) and is never logged or written to any file.
export const CONFIG = {
  /** Vetted tier: minimum pool age in hours (pool must be >= this old). */
  minPoolAgeHours: 1,
  /** Vetted tier: maximum pool age in hours (older = no longer "new"). */
  maxPoolAgeHours: 24,
  /** Vetted tier: minimum liquidity in USD. */
  minLiquidityUsd: 10_000,
  /** Watchlist tier: minimum liquidity in USD (fresh pools). */
  freshMinLiquidityUsd: 1_000,
  /** FDV band in USD. */
  fdvMinUsd: 10_000,
  fdvMaxUsd: 5_000_000,
  /** Minimum unique traders in 24h (vetted tier). */
  minUniqueTraders24h: 50,
  /** Minimum buy ratio (buys / (buys + sells)) in 24h (vetted tier). */
  minBuyRatio: 0.55,
  /** Maximum top-10 holders share in % (both tiers). */
  maxTop10HolderPct: 50,
  /** How many fresh / trending pools to enrich + screen per cron run. */
  enrichFresh: 8,
  enrichTrending: 8,
  /** Delay between upstream calls (ms) — keeps us polite to the API. */
  requestDelayMs: 600,
};

export const WSOL = "So11111111111111111111111111111111111111112";
