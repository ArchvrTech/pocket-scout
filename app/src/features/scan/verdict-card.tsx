import { Button } from 'heroui-native/button'
import { Card } from 'heroui-native/card'
import { Linking, Text, View } from 'react-native'

import type { PoolResult, ScanResult, Verdict } from '@/features/scout/data-access/api'
import { jupiterSwapUrl, solscanPoolUrl, solscanTokenUrl } from '@/features/scout/data-access/api'
import { useTheme } from '@/features/shell/data-access/use-theme'

// Shared verdict card — used by the /verdict route for both a live scan
// (ScanResult) and a brief pool (PoolResult, tapped from a notification).
export interface VerdictView {
  verdict: Verdict
  title: string
  subtitle: string
  liquidity: string | null
  price: number | null
  poolAge: string | null
  volume24h: number | null
  reasons: string[]
  tokenMint: string | null
  poolAddress: string | null
  coingeckoUrl: string | null
  source?: string
}

const VERDICT_STYLE: Record<Verdict, { backgroundColor: string; label: string }> = {
  lolos: { backgroundColor: '#16A34A', label: 'LOLOS' },
  pantau: { backgroundColor: '#D97706', label: 'PANTAU' },
  tolak: { backgroundColor: '#DC2626', label: 'TOLAK' },
}

export function formatUsd(value: number | null): string | null {
  if (value === null) {
    return null
  }
  return `$${Math.round(value).toLocaleString('en-US')}`
}

export function formatPrice(value: number | null): string {
  if (value === null) {
    return '—'
  }
  if (value === 0) {
    return '$0'
  }
  if (value < 0.01) {
    return `$${value.toFixed(6)}`
  }
  return `$${value.toLocaleString('en-US', { maximumFractionDigits: 4 })}`
}

export function formatPoolAge(poolCreatedAt: string | null): string | null {
  if (!poolCreatedAt) {
    return null
  }
  const ageMs = Date.now() - Date.parse(poolCreatedAt)
  if (Number.isNaN(ageMs) || ageMs < 0) {
    return null
  }
  const mins = Math.floor(ageMs / 60_000)
  if (mins < 60) {
    return `${mins} mnt`
  }
  const hours = ageMs / 3_600_000
  if (hours < 24) {
    return `${hours < 10 ? hours.toFixed(1) : Math.round(hours)} jam`
  }
  return `${Math.round(hours / 24)} hari`
}

export function scanResultToView(result: ScanResult): VerdictView {
  return {
    verdict: result.verdict,
    title: result.token?.symbol ?? 'Token tidak dikenal',
    subtitle: result.pool?.name ?? result.address,
    liquidity: result.pool?.liquidity_usd ?? null,
    price: result.pool?.price_usd ?? null,
    poolAge: formatPoolAge(result.pool?.pool_created_at ?? null),
    volume24h: null,
    reasons: result.reasons,
    tokenMint: result.token?.mint ?? null,
    poolAddress: result.pool?.pool_address ?? null,
    coingeckoUrl: result.pool?.url ?? null,
    source: result.source,
  }
}

export function poolResultToView(pool: PoolResult, verdict: Verdict): VerdictView {
  return {
    verdict,
    title: pool.base_symbol,
    subtitle: pool.name,
    liquidity: formatUsd(pool.liquidity_usd),
    price: pool.price_usd,
    poolAge: formatPoolAge(pool.pool_created_at),
    volume24h: pool.volume_24h_usd,
    reasons: pool.reasons,
    tokenMint: pool.base_mint ?? null,
    poolAddress: pool.pool_address,
    coingeckoUrl: pool.coingecko_url,
  }
}

// Reason markers follow the server's own split (see server/src/screen.ts):
// "note: ..." lines are unknowns (info), the rest are pass criteria when the
// verdict is lolos/pantau and failed checks when it is tolak. The reason
// text itself is always shown verbatim.
function reasonMark(reason: string, verdict: Verdict): { color: string; mark: string } {
  if (reason.startsWith('note:')) {
    return { color: '#D97706', mark: '!' }
  }
  if (verdict === 'tolak') {
    return { color: '#DC2626', mark: '!' }
  }
  return { color: '#16A34A', mark: '✓' }
}

function openUrl(url: string) {
  void Linking.openURL(url).catch(() => undefined)
}

export function VerdictCard({ view }: { view: VerdictView }) {
  const { mutedColor } = useTheme()
  const badge = VERDICT_STYLE[view.verdict]

  return (
    <Card className="gap-4 p-5">
      <Card.Body className="gap-4">
        <View className="flex-row items-center justify-between gap-3">
          <View className="flex-1 gap-1">
            <Card.Title className="text-xl font-bold">{view.title}</Card.Title>
            <Card.Description className="leading-relaxed">{view.subtitle}</Card.Description>
          </View>
          <View className="rounded-full px-4 py-2" style={{ backgroundColor: badge.backgroundColor }}>
            <Text className="text-base font-extrabold text-white">{badge.label}</Text>
          </View>
        </View>

        <View className="gap-2">
          <StatRow label="Likuiditas" value={view.liquidity ?? '—'} />
          <StatRow label="Harga" value={formatPrice(view.price)} />
          <StatRow label="Umur pool" value={view.poolAge ?? '—'} />
          {view.volume24h !== null ? <StatRow label="Volume 24j" value={formatUsd(view.volume24h) ?? '—'} /> : null}
        </View>

        <View className="gap-2">
          <Text className="text-sm font-bold">Alasan per aturan</Text>
          {view.reasons.length === 0 ? (
            <Text className="text-sm text-neutral-600 dark:text-neutral-300">Tidak ada alasan dari server.</Text>
          ) : (
            view.reasons.map((reason, index) => {
              const { color, mark } = reasonMark(reason, view.verdict)
              return (
                <View className="flex-row items-start gap-2" key={`${index}-${reason}`}>
                  <Text className="text-sm font-bold" style={{ color }}>
                    {mark}
                  </Text>
                  <Text className="flex-1 text-sm leading-relaxed">{reason}</Text>
                </View>
              )
            })
          )}
        </View>

        {view.source ? (
          <Text className="text-xs" style={{ color: mutedColor }}>
            Sumber: {view.source}
          </Text>
        ) : null}

        <View className="gap-2">
          {view.tokenMint ? (
            <Button variant="outline" onPress={() => openUrl(jupiterSwapUrl(view.tokenMint as string))}>
              Beli di Jupiter
            </Button>
          ) : null}
          {view.tokenMint ? (
            <Button variant="outline" onPress={() => openUrl(solscanTokenUrl(view.tokenMint as string))}>
              Lihat token di Solscan
            </Button>
          ) : null}
          {view.poolAddress ? (
            <Button variant="outline" onPress={() => openUrl(solscanPoolUrl(view.poolAddress as string))}>
              Lihat pool di Solscan
            </Button>
          ) : null}
          {view.coingeckoUrl ? (
            <Button variant="outline" onPress={() => openUrl(view.coingeckoUrl as string)}>
              Halaman pool CoinGecko
            </Button>
          ) : null}
        </View>
      </Card.Body>
    </Card>
  )
}

function StatRow({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-row items-center justify-between">
      <Text className="text-sm text-neutral-600 dark:text-neutral-300">{label}</Text>
      <Text className="text-sm font-semibold">{value}</Text>
    </View>
  )
}
