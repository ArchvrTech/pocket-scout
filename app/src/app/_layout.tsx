import '../global.css'

import { Stack } from 'expo-router'
import { AppProviders } from '@/features/core/data-access/app-providers'

export default function Layout() {
  return (
    <AppProviders>
      <Stack>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="verdict" options={{ title: 'Verdict' }} />
        <Stack.Screen name="track-record" options={{ title: 'Alert History' }} />
      </Stack>
    </AppProviders>
  )
}
