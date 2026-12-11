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
          <Card.Title className="text-xl font-bold">Alert History</Card.Title>
          <Card.Description className="leading-relaxed">
            Every pool that passed screening and was sent as an alert.
          </Card.Description>
        </Card.Body>
        <Button
          variant="outline"
          onPress={() => {
            router.push('/track-record')
          }}
        >
          View alert history
        </Button>
      </Card>
    </ShellUiPage>
  )
}
