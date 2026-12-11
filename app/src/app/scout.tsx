import { useRouter } from 'expo-router'
import { Button } from 'heroui-native/button'
import { Card } from 'heroui-native/card'
import { RefreshControl } from 'react-native'

import { useFeed } from '@/features/feed/data-access/use-feed'
import { FeedFeatureEntry } from '@/features/feed/feed-feature-entry'
import { ScanCard } from '@/features/scan/scan-feature-entry'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'

export default function Scout() {
  const feed = useFeed()
  const router = useRouter()

  return (
    <ShellUiPage refreshControl={<RefreshControl onRefresh={feed.refresh} refreshing={feed.isRefreshing} />}>
      <ScanCard />
      <FeedFeatureEntry feed={feed} />
      <Card className="gap-4 p-5">
        <Card.Body className="gap-1">
          <Card.Title className="text-xl font-bold">Riwayat Alert</Card.Title>
          <Card.Description className="leading-relaxed">
            Semua pool yang pernah lolos screening dan dikirim sebagai alert.
          </Card.Description>
        </Card.Body>
        <Button
          variant="outline"
          onPress={() => {
            router.push('/track-record')
          }}
        >
          Lihat riwayat alert
        </Button>
      </Card>
    </ShellUiPage>
  )
}
