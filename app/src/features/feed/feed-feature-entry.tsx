import { useRouter } from 'expo-router'
import { Button } from 'heroui-native/button'
import { Card } from 'heroui-native/card'
import { ActivityIndicator, Pressable, Text, View } from 'react-native'

import type { FeedState } from '@/features/feed/data-access/use-feed'
import { formatPrice, poolResultToView } from '@/features/scan/verdict-card'
import type { PoolResult } from '@/features/scout/data-access/api'
import { useTheme } from '@/features/shell/data-access/use-theme'

const BADGE_STYLE: Record<'lolos' | 'pantau', { backgroundColor: string; label: string }> = {
  lolos: { backgroundColor: '#16A34A', label: 'VETTED' },
  pantau: { backgroundColor: '#D97706', label: 'WATCH' },
}

function formatBriefTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) {
    return iso
  }
  return date.toLocaleString('en-US', {
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    month: 'short',
    year: 'numeric',
  })
}

export function FeedFeatureEntry({ feed }: { feed: FeedState }) {
  const { mutedColor } = useTheme()
  const { brief, error, isLoading, refresh } = feed

  if (isLoading) {
    return (
      <View className="items-center gap-3 py-10">
        <ActivityIndicator size="large" />
        <Text className="text-sm text-neutral-600 dark:text-neutral-300">Loading feed...</Text>
      </View>
    )
  }

  if (error && !brief) {
    return (
      <Card className="gap-4 p-5">
        <Card.Body className="gap-1">
          <Card.Title className="text-xl font-bold">Failed to load feed</Card.Title>
          <Card.Description className="leading-relaxed">{error}</Card.Description>
        </Card.Body>
        <Button variant="outline" onPress={refresh}>
          Try again
        </Button>
      </Card>
    )
  }

  if (!brief) {
    return (
      <Card className="gap-4 p-5">
        <Card.Body className="gap-1">
          <Card.Title className="text-xl font-bold">No brief yet</Card.Title>
          <Card.Description className="leading-relaxed">
            The scout server runs every 15 minutes — try again shortly.
          </Card.Description>
        </Card.Body>
        <Button variant="outline" onPress={refresh}>
          Reload
        </Button>
      </Card>
    )
  }

  const isEmpty = brief.passed.length === 0 && brief.watch.length === 0

  return (
    <>
      {error ? (
        <Card className="gap-4 p-5">
          <Card.Body className="gap-1">
            <Card.Title className="text-xl font-bold">Failed to refresh feed</Card.Title>
            <Card.Description className="leading-relaxed">{error}</Card.Description>
          </Card.Body>
          <Button variant="outline" onPress={refresh}>
            Try again
          </Button>
        </Card>
      ) : null}

      <View className="gap-1">
        <Text className="text-xl font-bold">Vetted Pool Feed</Text>
        <Text className="text-sm" style={{ color: mutedColor }}>
          Brief {formatBriefTime(brief.generated_at)} · {brief.screened} pools screened
        </Text>
        <Text className="text-xs" style={{ color: mutedColor }}>
          Data by CoinGecko
        </Text>
      </View>

      {isEmpty ? (
        <Card className="gap-4 p-5">
          <Card.Body className="gap-1">
            <Card.Description className="leading-relaxed">
              No vetted or watchlist pools in the latest brief.
            </Card.Description>
          </Card.Body>
        </Card>
      ) : (
        <>
          <FeedSection pools={brief.passed} title="Passed screening" verdict="lolos" />
          <FeedSection pools={brief.watch} title="Watchlist" verdict="pantau" />
        </>
      )}
    </>
  )
}

function FeedSection({ pools, title, verdict }: { pools: PoolResult[]; title: string; verdict: 'lolos' | 'pantau' }) {
  if (pools.length === 0) {
    return null
  }
  return (
    <View className="gap-3">
      <Text className="text-base font-bold">
        {title} ({pools.length})
      </Text>
      {pools.map((pool) => (
        <FeedItem key={pool.pool_address} pool={pool} verdict={verdict} />
      ))}
    </View>
  )
}

function FeedItem({ pool, verdict }: { pool: PoolResult; verdict: 'lolos' | 'pantau' }) {
  const router = useRouter()
  const { mutedColor } = useTheme()
  const view = poolResultToView(pool, verdict)
  const badge = BADGE_STYLE[verdict]

  return (
    <Pressable
      onPress={() => {
        router.push({ params: { poolAddress: pool.pool_address }, pathname: '/verdict' })
      }}
    >
      <Card className="gap-3 p-4">
        <View className="flex-row items-center justify-between gap-3">
          <View className="flex-1 gap-0.5">
            <Card.Title className="text-base font-bold">{view.title}</Card.Title>
            <Card.Description className="leading-relaxed" numberOfLines={1}>
              {view.subtitle}
            </Card.Description>
          </View>
          <View className="rounded-full px-3 py-1.5" style={{ backgroundColor: badge.backgroundColor }}>
            <Text className="text-xs font-extrabold text-white">{badge.label}</Text>
          </View>
        </View>
        <View className="flex-row flex-wrap gap-x-4 gap-y-1">
          <Text className="text-sm">
            Liquidity <Text className="font-semibold">{view.liquidity ?? '—'}</Text>
          </Text>
          <Text className="text-sm">
            Price <Text className="font-semibold">{formatPrice(view.price)}</Text>
          </Text>
          <Text className="text-sm">
            Age <Text className="font-semibold">{view.poolAge ?? '—'}</Text>
          </Text>
        </View>
        <Text className="text-xs" style={{ color: mutedColor }}>
          {view.reasons.length} reasons
        </Text>
      </Card>
    </Pressable>
  )
}
