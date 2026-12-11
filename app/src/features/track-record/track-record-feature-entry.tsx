import { useRouter } from 'expo-router'
import { Button } from 'heroui-native/button'
import { Card } from 'heroui-native/card'
import { ActivityIndicator, Pressable, Text, View } from 'react-native'

import { formatPrice, formatUsd } from '@/features/scan/verdict-card'
import type { AlertRecord } from '@/features/scout/data-access/api'
import { useTheme } from '@/features/shell/data-access/use-theme'
import type { TrackRecordState } from '@/features/track-record/data-access/use-track-record'

function formatAlertTime(iso: string): string {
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

export function TrackRecordFeatureEntry({ trackRecord }: { trackRecord: TrackRecordState }) {
  const { mutedColor } = useTheme()
  const { alerts, count, error, isLoading, refresh } = trackRecord

  if (isLoading) {
    return (
      <View className="items-center gap-3 py-10">
        <ActivityIndicator size="large" />
        <Text className="text-sm text-neutral-600 dark:text-neutral-300">Loading history...</Text>
      </View>
    )
  }

  if (error && alerts.length === 0) {
    return (
      <Card className="gap-4 p-5">
        <Card.Body className="gap-1">
          <Card.Title className="text-xl font-bold">Failed to load alert history</Card.Title>
          <Card.Description className="leading-relaxed">{error}</Card.Description>
        </Card.Body>
        <Button variant="outline" onPress={refresh}>
          Try again
        </Button>
      </Card>
    )
  }

  return (
    <>
      {error ? (
        <Card className="gap-4 p-5">
          <Card.Body className="gap-1">
            <Card.Title className="text-xl font-bold">Failed to refresh history</Card.Title>
            <Card.Description className="leading-relaxed">{error}</Card.Description>
          </Card.Body>
          <Button variant="outline" onPress={refresh}>
            Try again
          </Button>
        </Card>
      ) : null}

      <View className="gap-1">
        <Text className="text-xl font-bold">Alert History</Text>
        <Text className="text-sm" style={{ color: mutedColor }}>
          {count} alerts sent
        </Text>
        <Text className="text-xs" style={{ color: mutedColor }}>
          Data by CoinGecko
        </Text>
      </View>

      {alerts.length === 0 ? (
        <Card className="gap-4 p-5">
          <Card.Body className="gap-1">
            <Card.Description className="leading-relaxed">
              No alerts yet — the first alert appears as soon as a pool passes screening.
            </Card.Description>
          </Card.Body>
        </Card>
      ) : (
        <View className="gap-3">
          {alerts.map((alert) => (
            <AlertItem key={`${alert.pool_address}-${alert.alerted_at}`} alert={alert} />
          ))}
        </View>
      )}
    </>
  )
}

function AlertItem({ alert }: { alert: AlertRecord }) {
  const router = useRouter()
  const { mutedColor } = useTheme()

  return (
    <Pressable
      onPress={() => {
        router.push({ params: { poolAddress: alert.pool_address }, pathname: '/verdict' })
      }}
    >
      <Card className="gap-3 p-4">
        <View className="flex-row items-center justify-between gap-3">
          <View className="flex-1 gap-0.5">
            <Card.Title className="text-base font-bold">
              {alert.base_symbol}/{alert.quote_symbol}
            </Card.Title>
            <Card.Description className="leading-relaxed" numberOfLines={1}>
              {alert.name}
            </Card.Description>
          </View>
          <View className="rounded-full px-3 py-1.5" style={{ backgroundColor: '#16A34A' }}>
            <Text className="text-xs font-extrabold text-white">VETTED</Text>
          </View>
        </View>
        <Text className="text-xs" style={{ color: mutedColor }}>
          Alert {formatAlertTime(alert.alerted_at)}
        </Text>
        <View className="flex-row flex-wrap gap-x-4 gap-y-1">
          <Text className="text-sm">
            Liquidity <Text className="font-semibold">{formatUsd(alert.liquidity_usd) ?? '—'}</Text>
          </Text>
          <Text className="text-sm">
            Price <Text className="font-semibold">{formatPrice(alert.price_usd)}</Text>
          </Text>
        </View>
        <Text className="text-xs" style={{ color: mutedColor }}>
          {alert.reasons.length} reasons
        </Text>
      </Card>
    </Pressable>
  )
}
