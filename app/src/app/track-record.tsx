import { RefreshControl } from 'react-native'

import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'
import { useTrackRecord } from '@/features/track-record/data-access/use-track-record'
import { TrackRecordFeatureEntry } from '@/features/track-record/track-record-feature-entry'

export default function TrackRecord() {
  const trackRecord = useTrackRecord()

  return (
    <ShellUiPage
      refreshControl={<RefreshControl onRefresh={trackRecord.refresh} refreshing={trackRecord.isRefreshing} />}
    >
      <TrackRecordFeatureEntry trackRecord={trackRecord} />
    </ShellUiPage>
  )
}
