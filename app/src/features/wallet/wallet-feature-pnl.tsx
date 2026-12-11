import Ionicons from '@expo/vector-icons/Ionicons'
import type { Account } from '@wallet-ui/react-native-kit'
import { useQuery } from '@tanstack/react-query'
import { Button } from 'heroui-native/button'
import { Card } from 'heroui-native/card'
import { Linking, Pressable, Text, View } from 'react-native'

import { fetchWalletPnl, jupiterSwapUrl } from '@/features/scout/data-access/api'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { formatError } from './util/format-error'
import { WalletUiStatusAlert } from './ui/wallet-ui-status-alert'

const PNL_POSITIVE_COLOR = '#16A34A'
const PNL_NEGATIVE_COLOR = '#DC2626'

function formatPnl(value: number | null): string {
  if (value === null) {
    return '—'
  }
  const sign = value < 0 ? '-' : value > 0 ? '+' : ''
  return `${sign}$${Math.abs(value).toLocaleString('en-US', { maximumFractionDigits: 2, minimumFractionDigits: 2 })}`
}

function pnlColor(value: number | null): string {
  if (value === null || value === 0) {
    return '#737373'
  }
  return value > 0 ? PNL_POSITIVE_COLOR : PNL_NEGATIVE_COLOR
}

function openUrl(url: string) {
  void Linking.openURL(url).catch(() => undefined)
}

export function WalletFeaturePnl({ account }: { account: Account }) {
  const { tintColor } = useTheme()
  const pnl = useQuery({
    queryFn: () => fetchWalletPnl(account.address.toString()),
    queryKey: ['wallet-pnl', account.address],
  })
  const data = pnl.data

  return (
    <Card className="w-full gap-3 p-4">
      <Card.Body className="gap-3">
        <View className="flex-row items-center gap-2">
          <Ionicons color={tintColor} name="trending-up-outline" size={22} />
          <Card.Title className="flex-1 text-xl font-bold">Wallet PnL</Card.Title>
          <Pressable accessibilityLabel="Refresh PnL" disabled={pnl.isFetching} onPress={() => void pnl.refetch()}>
            <Ionicons color={tintColor} name={pnl.isFetching ? 'sync-outline' : 'refresh-outline'} size={20} />
          </Pressable>
        </View>

        {pnl.isPending ? (
          <Text className="text-sm text-neutral-500 dark:text-neutral-400">Loading...</Text>
        ) : pnl.isError ? (
          <WalletUiStatusAlert description={formatError(pnl.error)} status="danger" title="PnL error" />
        ) : data && !data.available ? (
          <Text className="text-sm leading-relaxed text-neutral-600 dark:text-neutral-300">
            PnL unavailable — needs the Worker in Mode B (CoinGecko Analyst plan).
          </Text>
        ) : data?.available ? (
          <View className="gap-3">
            <View className="gap-2">
              <View className="flex-row items-center justify-between">
                <Text className="text-sm text-neutral-600 dark:text-neutral-300">Realized</Text>
                <Text className="text-base font-bold" style={{ color: pnlColor(data.realized_pnl_usd) }}>
                  {formatPnl(data.realized_pnl_usd)}
                </Text>
              </View>
              <View className="flex-row items-center justify-between">
                <Text className="text-sm text-neutral-600 dark:text-neutral-300">Unrealized</Text>
                <Text className="text-base font-bold" style={{ color: pnlColor(data.unrealized_pnl_usd) }}>
                  {formatPnl(data.unrealized_pnl_usd)}
                </Text>
              </View>
              <View className="flex-row items-center justify-between">
                <Text className="text-sm text-neutral-600 dark:text-neutral-300">Tokens</Text>
                <Text className="text-sm font-semibold">{data.total_tokens}</Text>
              </View>
            </View>

            {data.top_tokens.length > 0 ? (
              <View className="gap-2">
                <Text className="text-sm font-bold">Top tokens</Text>
                {data.top_tokens.map((token) => (
                  <View className="flex-row items-center justify-between gap-2" key={token.address}>
                    <Text className="flex-1 text-sm font-semibold" numberOfLines={1}>
                      {token.symbol ?? token.address.slice(0, 8)}
                    </Text>
                    <Text className="text-sm font-semibold" style={{ color: pnlColor(token.realized_pnl_usd) }}>
                      {formatPnl(token.realized_pnl_usd)}
                    </Text>
                    <Button size="sm" variant="outline" onPress={() => openUrl(jupiterSwapUrl(token.address))}>
                      Swap
                    </Button>
                  </View>
                ))}
              </View>
            ) : null}
          </View>
        ) : null}
      </Card.Body>
    </Card>
  )
}
