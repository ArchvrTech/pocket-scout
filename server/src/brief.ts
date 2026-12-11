// Brief schema — same shape as the scout's brief
// (~/workspace/superteam-longtail-scout/src/brief.ts), minus the
// Telegram/Markdown renderers (the Worker only serves JSON + push).
// passed = vetted (full strict screen, trending pools 1–24h old).
// watch = fresh minutes-old pools passing the security-only screen —
//   "worth watching", not vetted. failed = everything rejected.
import type { OnchainClient, PoolData } from "./coingecko.js";

export interface PoolResult {
  base_symbol: string;
  quote_symbol: string;
  name: string;
  pool_address: string;
  /** Base token mint — carried so a push tap / scan can re-verify the pool. */
  base_mint: string | null;
  liquidity_usd: number | null;
  volume_24h_usd: number | null;
  price_usd: number | null;
  pool_created_at: string | null;
  coingecko_url: string;
  reasons: string[];
}

export interface Brief {
  generated_at: string;
  source: string;
  screened: number;
  passed: PoolResult[];
  watch: PoolResult[];
  failed: PoolResult[];
  notes: string[];
}

export function toPoolResult(client: OnchainClient, pool: PoolData, reasons: string[]): PoolResult {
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

export function buildBrief(args: {
  source: string;
  screened: number;
  passed: PoolResult[];
  watch: PoolResult[];
  failed: PoolResult[];
  notes: string[];
}): Brief {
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

export function fmtUsd(n: number | null): string {
  if (n === null) return "unknown";
  return "$" + Math.round(n).toLocaleString("en-US");
}

export function fmtPrice(n: number | null): string {
  if (n === null) return "unknown";
  if (n >= 0.01) return "$" + String(parseFloat(n.toFixed(4)));
  return "$" + n.toPrecision(3);
}
