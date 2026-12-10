// Screening rules for new Solana pools.
// Ported verbatim (logic) from ~/workspace/superteam-longtail-scout/src/screen.ts.
// Rules are the scout's own computation — not CoinGecko fields.
// Unknown data is recorded as a "note: ..." reason and never invented.
// A missing value only fails a check when that check cannot be evaluated
// without it (age, liquidity, trades).
import { CONFIG } from "./config.js";
import type { PoolData, TokenInfo } from "./coingecko.js";

export interface ScreenResult {
  verdict: "pass" | "fail";
  reasons: string[];
}

const fmtUsd = (n: number): string => "$" + Math.round(n).toLocaleString("en-US");

function fmtAge(ms: number): string {
  const mins = Math.floor(ms / 60_000);
  if (mins < 60) return `${mins}m`;
  const h = ms / 3_600_000;
  return `${h < 10 ? h.toFixed(1) : Math.round(h)}h`;
}

/**
 * Full strict screen (vetted tier): age 1–24h, liquidity, traders,
 * buy ratio, FDV band, security.
 */
export function screenPool(pool: PoolData, info: TokenInfo | null, now = new Date()): ScreenResult {
  const ok: string[] = [];
  const bad: string[] = [];
  const notes: string[] = [];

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
export function screenFresh(pool: PoolData, info: TokenInfo | null): ScreenResult {
  const ok: string[] = [];
  const bad: string[] = [];
  const notes: string[] = [];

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

function checkSecurity(info: TokenInfo | null, ok: string[], bad: string[], notes: string[]): void {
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
