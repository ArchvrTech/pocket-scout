// CoinGecko onchain client for the Worker (no Node APIs — global fetch only).
// Ported from ~/workspace/superteam-longtail-scout/src/coingecko.ts.
//
// Mode B (env.COINGECKO_API_KEY set): CoinGecko Pro API,
//   https://pro-api.coingecko.com/api/v3/onchain/..., header x-cg-pro-api-key.
//   On 401/403 it falls back automatically to Mode A.
// Mode A (no key): GeckoTerminal, https://api.geckoterminal.com/api/v2 —
//   the same CoinGecko onchain data model, no key needed. This is the
//   local-test mode (see README); in production the Worker runs Mode B.
// The API key value is NEVER logged.
import { CONFIG, WSOL } from "./config.js";

export type ApiMode = "coingecko" | "geckoterminal";

const CG_BASE = "https://pro-api.coingecko.com/api/v3";
const GT_BASE = "https://api.geckoterminal.com/api/v2";

/** Normalised pool, same shape whichever mode served it. */
export interface PoolData {
  poolAddress: string;
  baseMint: string;
  quoteMint: string;
  dex: string;
  name: string;
  baseSymbol: string;
  quoteSymbol: string;
  priceUsd: number | null;
  fdvUsd: number | null;
  marketCapUsd: number | null;
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  buys24h: number | null;
  sells24h: number | null;
  uniqueTraders24h: number | null;
  priceChange24hPct: number | null;
  poolCreatedAt: string | null;
}

/** Normalised token security info (from .../tokens/{address}/info). */
export interface TokenInfo {
  address: string;
  name: string | null;
  symbol: string | null;
  /** "yes" = still active, "no" = revoked, null = unknown */
  mintAuthority: string | null;
  freezeAuthority: string | null;
  /** "yes" | "no" | "unknown" | null */
  isHoneypot: string | null;
  gtScore: number | null;
  holdersCount: number | null;
  /** Top-10 holders' share (%), null when not yet indexed (very new tokens). */
  top10HolderPct: number | null;
  developerHoldingPct: number | null;
  coingeckoCoinId: string | null;
}

/** One token's PnL inside a wallet (from .../onchain/wallets/{address}/pnl). */
export interface WalletPnlToken {
  address: string;
  symbol: string | null;
  name: string | null;
  realizedPnlUsd: number;
  unrealizedPnlUsd: number | null;
}

/** Wallet PnL summary (CoinGecko Pro only — no GeckoTerminal equivalent). */
export interface WalletPnl {
  address: string;
  realizedPnlUsd: number;
  unrealizedPnlUsd: number;
  totalTokens: number;
  tokenStats: WalletPnlToken[];
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class OnchainClient {
  private mode: ApiMode;
  private fellBack = false;
  private lastCallAt = 0;

  constructor(private apiKey: string) {
    this.mode = apiKey ? "coingecko" : "geckoterminal";
  }

  getMode(): ApiMode {
    return this.mode;
  }

  getSourceLabel(): string {
    return this.mode === "coingecko"
      ? "CoinGecko Pro API (pro-api.coingecko.com, onchain)"
      : "GeckoTerminal (api.geckoterminal.com, CoinGecko onchain data, no key)";
  }

  poolPageUrl(poolAddress: string): string {
    return this.mode === "coingecko"
      ? `https://www.coingecko.com/en/pools/solana/${poolAddress}`
      : `https://www.geckoterminal.com/solana/pools/${poolAddress}`;
  }

  tokenPageUrl(tokenAddress: string): string {
    return `https://www.geckoterminal.com/solana/tokens/${tokenAddress}`;
  }

  private async throttle(): Promise<void> {
    const wait = this.lastCallAt + CONFIG.requestDelayMs - Date.now();
    if (wait > 0) await sleep(wait);
    this.lastCallAt = Date.now();
  }

  private async fetchJson(url: string, headers: Record<string, string>, retryCount = 0): Promise<{ status: number; json: unknown }> {
    await this.throttle();
    let res: Response;
    try {
      res = await fetch(url, { headers: { Accept: "application/json", ...headers } });
    } catch (err) {
      console.error(`[coingecko] network error for ${new URL(url).pathname}: ${(err as Error).message}`);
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
      return { status: res.status, json: (await res.json()) as unknown };
    } catch {
      return { status: res.status, json: null };
    }
  }

  /**
   * One logical GET, tried in Mode B first when a key exists, falling back
   * to Mode A (GeckoTerminal, same path shape minus the /onchain prefix) on
   * 401/403. Returns the parsed JSON body, or null on failure.
   */
  private async dualGet(cgPath: string, gtPath: string): Promise<unknown> {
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

  /** Trending Solana pools (top 20 by traction). */
  async getTrendingPools(): Promise<PoolData[]> {
    const json = await this.dualGet(
      "/onchain/networks/solana/trending_pools",
      "/networks/solana/trending_pools",
    );
    if (json === null) return [];
    return dataArray(json).map(parsePool).filter((p): p is PoolData => p !== null);
  }

  /** Newest Solana pools, newest first (20 per page). */
  async getNewPools(page = 1): Promise<PoolData[]> {
    const json = await this.dualGet(
      "/onchain/networks/solana/new_pools",
      `/networks/solana/new_pools?page=${page}`,
    );
    if (json === null) return [];
    return dataArray(json).map(parsePool).filter((p): p is PoolData => p !== null);
  }

  /** Detail for one pool. */
  async getPool(poolAddress: string): Promise<PoolData | null> {
    const json = await this.dualGet(
      `/onchain/networks/solana/pools/${poolAddress}`,
      `/networks/solana/pools/${poolAddress}`,
    );
    if (json === null) return null;
    return parsePool(dataObject(json));
  }

  /** All pools for one token, best (highest liquidity) first. */
  async getPoolsForToken(tokenAddress: string): Promise<PoolData[]> {
    const json = await this.dualGet(
      `/onchain/networks/solana/tokens/${tokenAddress}/pools`,
      `/networks/solana/tokens/${tokenAddress}/pools`,
    );
    if (json === null) return [];
    return dataArray(json)
      .map(parsePool)
      .filter((p): p is PoolData => p !== null)
      .sort((a, b) => (b.liquidityUsd ?? 0) - (a.liquidityUsd ?? 0));
  }

  /** Security info for one token (mint/freeze authority, honeypot, holders, GT score). */
  async getTokenInfo(tokenAddress: string): Promise<TokenInfo | null> {
    const json = await this.dualGet(
      `/onchain/networks/solana/tokens/${tokenAddress}/info`,
      `/networks/solana/tokens/${tokenAddress}/info`,
    );
    if (json === null) return null;
    return parseTokenInfo(dataObject(json));
  }

  /**
   * PnL for one Solana wallet, Mode B only.
   * There is no GeckoTerminal equivalent for this endpoint, so in Mode A
   * (or when the Pro call fails / is rejected) this returns null — callers
   * must surface that as "unavailable", never silently fall back.
   * Header value is never logged.
   */
  async getWalletPnl(address: string): Promise<WalletPnl | null> {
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

// --- parsing (same shapes as the scout) ---------------------------------------
function toNum(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

function toStr(v: unknown): string | null {
  return typeof v === "string" && v.length > 0 ? v : null;
}

function stripNetwork(id: unknown): string {
  return typeof id === "string" ? id.replace(/^solana_/, "") : "";
}

function parsePool(raw: unknown): PoolData | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const a = (r.attributes ?? {}) as Record<string, unknown>;
  const rel = (r.relationships ?? {}) as Record<string, { data?: { id?: string } }>;
  const address = toStr(a.address);
  if (!address) return null;
  const name = toStr(a.name) ?? address;
  const parts = name.split(" / ");
  const tx24 = (a.transactions as Record<string, Record<string, unknown>> | undefined)?.h24 ?? {};
  const vol24 = (a.volume_usd as Record<string, unknown> | undefined)?.h24;
  const chg24 = (a.price_change_percentage as Record<string, unknown> | undefined)?.h24;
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

function parseWalletPnl(address: string, raw: unknown): WalletPnl | null {
  if (!raw || typeof raw !== "object") return null;
  const a = ((raw as Record<string, unknown>).data as Record<string, unknown> | undefined)?.attributes as
    | Record<string, unknown>
    | undefined;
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
        const s = t as Record<string, unknown>;
        const tokenAddress = toStr(s.address);
        if (!tokenAddress) return null;
        return {
          address: tokenAddress,
          symbol: toStr(s.symbol),
          name: toStr(s.name),
          realizedPnlUsd: toNum(s.realized_pnl_usd) ?? 0,
          unrealizedPnlUsd: toNum(s.unrealized_pnl_usd),
        } satisfies WalletPnlToken;
      })
      .filter((t): t is WalletPnlToken => t !== null),
  };
}

function parseTokenInfo(raw: unknown): TokenInfo | null {
  if (!raw || typeof raw !== "object") return null;
  const a = ((raw as Record<string, unknown>).attributes ?? {}) as Record<string, unknown>;
  const address = toStr(a.address);
  if (!address) return null;
  const holders = (a.holders ?? {}) as Record<string, unknown>;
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

function dataArray(json: unknown): unknown[] {
  if (!json || typeof json !== "object") return [];
  const d = (json as Record<string, unknown>).data;
  return Array.isArray(d) ? d : [];
}

function dataObject(json: unknown): unknown {
  if (!json || typeof json !== "object") return null;
  const d = (json as Record<string, unknown>).data;
  return Array.isArray(d) ? (d[0] ?? null) : d;
}
