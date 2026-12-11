import { useLocalSearchParams } from 'expo-router'
import { Button } from 'heroui-native/button'
import { Card } from 'heroui-native/card'
import { useEffect, useState } from 'react'
import { ActivityIndicator, Text, View } from 'react-native'

import { VerdictCard, poolResultToView, scanResultToView, type VerdictView } from '@/features/scan/verdict-card'
import type { PoolResult, Verdict } from '@/features/scout/data-access/api'
import { fetchLatest, scanToken } from '@/features/scout/data-access/api'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'

// Shared verdict screen — reached from a scan (params.mint) and from a push
// notification tap (params.poolAddress).
function findPoolInBrief(
  brief: { failed: PoolResult[]; passed: PoolResult[]; watch: PoolResult[] } | null,
  poolAddress: string,
): { pool: PoolResult; verdict: Verdict } | null {
  if (!brief) {
    return null
  }
  const passed = brief.passed.find((pool) => pool.pool_address === poolAddress)
  if (passed) {
    return { pool: passed, verdict: 'lolos' }
  }
  const watch = brief.watch.find((pool) => pool.pool_address === poolAddress)
  if (watch) {
    return { pool: watch, verdict: 'pantau' }
  }
  const failed = brief.failed.find((pool) => pool.pool_address === poolAddress)
  if (failed) {
    return { pool: failed, verdict: 'tolak' }
  }
  return null
}

export default function VerdictScreen() {
  const params = useLocalSearchParams<{ mint?: string; poolAddress?: string }>()
  const mint = typeof params.mint === 'string' ? params.mint : undefined
  const poolAddress = typeof params.poolAddress === 'string' ? params.poolAddress : undefined
  const [view, setView] = useState<VerdictView | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [reverifyMint, setReverifyMint] = useState<string | null>(null)
  const [isReverifying, setIsReverifying] = useState(false)
  const [retryNonce, setRetryNonce] = useState(0)

  useEffect(() => {
    let cancelled = false

    async function load() {
      setIsLoading(true)
      setError(null)
      setView(null)
      setReverifyMint(null)
      try {
        if (mint) {
          const result = await scanToken(mint)
          if (!cancelled) {
            setView(scanResultToView(result))
          }
        } else if (poolAddress) {
          const { brief } = await fetchLatest()
          if (cancelled) {
            return
          }
          const found = findPoolInBrief(brief, poolAddress)
          if (!found) {
            setView({
              verdict: 'tolak',
              title: 'Pool tidak ditemukan',
              subtitle: poolAddress,
              liquidity: null,
              price: null,
              poolAge: null,
              volume24h: null,
              reasons: ['Pool tidak ditemukan di brief terakhir — mungkin sudah lewat dari jendela screening.'],
              tokenMint: null,
              poolAddress,
              coingeckoUrl: null,
            })
          } else {
            setView(poolResultToView(found.pool, found.verdict))
            setReverifyMint(found.pool.base_mint ?? null)
          }
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Gagal memuat verdict. Coba lagi.')
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false)
        }
      }
    }

    if (mint || poolAddress) {
      void load()
    }
    return () => {
      cancelled = true
    }
  }, [mint, poolAddress, retryNonce])

  async function handleReverify() {
    if (!reverifyMint) {
      return
    }
    setIsReverifying(true)
    setError(null)
    try {
      const result = await scanToken(reverifyMint)
      setView(scanResultToView(result))
      setReverifyMint(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verifikasi ulang gagal. Coba lagi.')
    } finally {
      setIsReverifying(false)
    }
  }

  return (
    <ShellUiPage centered={!view && !isLoading && !error}>
      {isLoading ? (
        <View className="items-center gap-3 py-10">
          <ActivityIndicator size="large" />
          <Text className="text-sm text-neutral-600 dark:text-neutral-300">Memuat verdict...</Text>
        </View>
      ) : null}

      {error ? (
        <Card className="gap-4 p-5">
          <Card.Body className="gap-1">
            <Card.Title className="text-xl font-bold">Gagal memuat verdict</Card.Title>
            <Card.Description className="leading-relaxed">{error}</Card.Description>
          </Card.Body>
          <Button variant="outline" onPress={() => setRetryNonce((n) => n + 1)}>
            Coba lagi
          </Button>
        </Card>
      ) : null}

      {!mint && !poolAddress ? (
        <Card className="gap-4 p-5">
          <Card.Body className="gap-1">
            <Card.Title className="text-xl font-bold">Tidak ada pool untuk ditampilkan</Card.Title>
            <Card.Description className="leading-relaxed">
              Buka layar Scout untuk memindai token, atau ketuk notifikasi pool yang lolos screening.
            </Card.Description>
          </Card.Body>
        </Card>
      ) : null}

      {view ? <VerdictCard view={view} /> : null}

      {view && reverifyMint ? (
        <Button isDisabled={isReverifying} variant="outline" onPress={() => void handleReverify()}>
          {isReverifying ? 'Memverifikasi...' : 'Verifikasi ulang (live scan)'}
        </Button>
      ) : null}
    </ShellUiPage>
  )
}
