// Push registration status card (Settings). Reads the status written by
// <PushSetup/> — no token is shown in full.
import Ionicons from '@expo/vector-icons/Ionicons'
import { Card } from 'heroui-native/card'
import { Text, View } from 'react-native'

import { useTheme } from '@/features/shell/data-access/use-theme'
import { usePushStatus } from '../data-access/push-status'

const TITLES = {
  idle: 'Push alert',
  requesting: 'Push alert',
  ready: 'Push alert aktif',
  blocked: 'Push alert belum aktif',
  denied: 'Push alert belum aktif',
  error: 'Push alert bermasalah',
} as const

const ICONS = {
  idle: 'notifications-outline',
  requesting: 'notifications-outline',
  ready: 'notifications',
  blocked: 'warning-outline',
  denied: 'notifications-off-outline',
  error: 'alert-circle-outline',
} as const

export function PushStatusCard() {
  const { tintColor } = useTheme()
  const { state, detail } = usePushStatus()

  return (
    <Card className="gap-2 p-5">
      <View className="flex-row items-center gap-2">
        <Ionicons color={tintColor} name={ICONS[state]} size={22} />
        <Card.Title className="flex-1 text-xl font-bold">{TITLES[state]}</Card.Title>
      </View>
      <Text className="text-sm leading-relaxed text-neutral-600 dark:text-neutral-300">{detail}</Text>
    </Card>
  )
}
