// Push setup, mounted once inside <AppProviders/>.
// - Notification handler (sound + banner + badge + list).
// - Android notification channel 'default' BEFORE asking permission.
// - Requests permission, fetches the Expo push token, registers it to the
//   server on every app start (idempotent server-side).
// - Tapping a notification opens /verdict for that pool (screen built by
//   the Scan feature agent).
// No EAS projectId is invented here: it is read from app config. Until the
// user creates the EAS project, token fetch is skipped and the blocker is
// shown in <PushStatusCard/> (Settings).
import Constants from 'expo-constants'
import * as Notifications from 'expo-notifications'
import { AndroidImportance } from 'expo-notifications'
import { router } from 'expo-router'
import { useEffect } from 'react'
import { Platform } from 'react-native'

import { registerPushToken } from '@/features/scout/data-access/api'
import { setPushStatus } from './push-status'

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: true,
    shouldSetBadge: true,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
})

function getProjectId(): string | undefined {
  return Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId
}

async function setupPush(): Promise<void> {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'Default',
      importance: AndroidImportance.MAX,
    })
  }

  const projectId = getProjectId()
  if (!projectId) {
    setPushStatus({
      state: 'blocked',
      detail:
        'EAS projectId belum ada di app config — push tidak bisa aktif sampai proyek EAS dibuat (login akun Expo).',
    })
    return
  }

  setPushStatus({ state: 'requesting', detail: 'Meminta izin notifikasi…' })
  const { status } = await Notifications.requestPermissionsAsync()
  if (status !== 'granted') {
    setPushStatus({
      state: 'denied',
      detail: 'Izin notifikasi ditolak — aktifkan di pengaturan HP untuk menerima alert pool.',
    })
    return
  }

  try {
    const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data
    await registerPushToken(token)
    setPushStatus({
      state: 'ready',
      detail: `Push aktif — token terdaftar ke server (${token.slice(0, 22)}…).`,
    })
  } catch (error) {
    setPushStatus({
      state: 'error',
      detail: error instanceof Error ? error.message : 'Gagal mengambil / mendaftarkan push token.',
    })
  }
}

export function PushSetup() {
  useEffect(() => {
    const responseSubscription = Notifications.addNotificationResponseReceivedListener((response) => {
      const data = response.notification.request.content.data as Record<string, unknown>
      const poolAddress = typeof data?.poolAddress === 'string' ? data.poolAddress : ''
      const mint = typeof data?.baseMint === 'string' ? data.baseMint : ''
      if (poolAddress) {
        router.push(`/verdict?poolAddress=${encodeURIComponent(poolAddress)}&mint=${encodeURIComponent(mint)}`)
      }
    })
    setupPush().catch((error: unknown) => {
      setPushStatus({
        state: 'error',
        detail: error instanceof Error ? error.message : 'Push setup gagal.',
      })
    })
    return () => responseSubscription.remove()
  }, [])

  return null
}
