// Shared API client for the Pocket Scout server (Cloudflare Worker).
// Base URL is configurable via build-time env EXPO_PUBLIC_POCKET_SCOUT_API_URL.
// Dev default http://localhost:8787 — reachable on a device via
// `adb reverse tcp:8787 tcp:8787` (local wrangler dev), or set the env var to
// the deployed Worker URL (https://pocket-scout-server.<subdomain>.workers.dev).
// No secrets here — the CoinGecko key lives only server-side.

export function getApiBaseUrl(): string {
  const raw = process.env.EXPO_PUBLIC_POCKET_SCOUT_API_URL ?? 'http://localhost:8787'
  return raw.replace(/\/+$/, '')
}

export interface PoolResult {
  base_symbol: string
  quote_symbol: string
  name: string
  pool_address: string
  /** Token mint — added by the server so tap/scan can re-verify a pool. May be absent in older briefs. */
  base_mint?: string
  liquidity_usd: number | null
  volume_24h_usd: number | null
  price_usd: number | null
  pool_created_at: string | null
  coingecko_url: string
  reasons: string[]
}

export interface Brief {
  generated_at: string
  source: string
  screened: number
  passed: PoolResult[]
  watch: PoolResult[]
  failed: PoolResult[]
  notes: string[]
}

export type Verdict = 'lolos' | 'pantau' | 'tolak'

export interface ScanResult {
  verdict: Verdict
  address: string
  token?: { symbol: string; name: string; mint: string | null }
  pool?: {
    pool_address: string
    name: string
    dex: string
    liquidity_usd: string
    price_usd: number | null
    pool_created_at: string | null
    url: string
  } | null
  reasons: string[]
  source?: string
}

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(`${getApiBaseUrl()}${path}`)
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`GET ${path} failed (${res.status}): ${text.slice(0, 200)}`)
  }
  return (await res.json()) as T
}

export async function fetchLatest(): Promise<{ brief: Brief | null; message?: string }> {
  return getJson('/api/latest')
}

/** One alerted pool, as stored by the server (newest first from /api/alerts). */
export interface AlertRecord {
  pool_address: string
  base_symbol: string
  quote_symbol: string
  name: string
  base_mint: string | null
  alerted_at: string
  liquidity_usd: number | null
  price_usd: number | null
  coingecko_url: string
  reasons: string[]
}

/** Alert history (track record): every pool that passed screening and was pushed. */
export async function fetchAlerts(): Promise<{ alerts: AlertRecord[]; count: number }> {
  return getJson('/api/alerts')
}

export async function registerPushToken(expoPushToken: string): Promise<{ ok: boolean; tokens: number }> {
  const res = await fetch(`${getApiBaseUrl()}/api/register-push`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ expoPushToken }),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`register-push failed (${res.status}): ${text.slice(0, 200)}`)
  }
  return (await res.json()) as { ok: boolean; tokens: number }
}

export async function scanToken(address: string): Promise<ScanResult> {
  const res = await fetch(`${getApiBaseUrl()}/api/scan?address=${encodeURIComponent(address.trim())}`)
  const body = (await res.json()) as ScanResult
  // 404 still carries a meaningful verdict ("tolak", pool not found) — return it.
  if (!res.ok && res.status !== 404) {
    throw new Error(`scan failed (${res.status})`)
  }
  return body
}

export interface WalletPnlToken {
  symbol: string | null
  address: string
  realized_pnl_usd: number
  unrealized_pnl_usd: number | null
}

export type WalletPnl =
  | {
      available: true
      address: string
      realized_pnl_usd: number
      unrealized_pnl_usd: number
      total_tokens: number
      top_tokens: WalletPnlToken[]
    }
  | { available: false }

/** Wallet PnL from the server. 503 means Mode B is not active — returned as
 *  `{ available: false }`, not thrown, so the UI can show the unavailable state. */
export async function fetchWalletPnl(address: string): Promise<WalletPnl> {
  const res = await fetch(`${getApiBaseUrl()}/api/wallet?address=${encodeURIComponent(address.trim())}`)
  if (res.status === 503) {
    return { available: false }
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`wallet pnl failed (${res.status}): ${text.slice(0, 200)}`)
  }
  return (await res.json()) as WalletPnl
}

const WSOL_MINT = 'So11111111111111111111111111111111111111112'

/** Jupiter swap deep link (SOL -> token). Opens jup.ag in the browser; the
 *  swap itself is executed there, never inside the app. */
export function jupiterSwapUrl(outputMint: string): string {
  return `https://jup.ag/swap?inputMint=${WSOL_MINT}&outputMint=${encodeURIComponent(outputMint)}`
}

export function solscanTokenUrl(mint: string): string {
  return `https://solscan.io/token/${mint}`
}

export function solscanPoolUrl(poolAddress: string): string {
  return `https://solscan.io/account/${poolAddress}`
}
