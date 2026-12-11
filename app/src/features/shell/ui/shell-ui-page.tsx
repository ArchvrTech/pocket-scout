import { ScrollView, View } from 'react-native'
import type { PropsWithChildren, ReactElement } from 'react'
import { cn } from 'heroui-native/utils'

type ShellUiPageProps = PropsWithChildren<{
  centered?: boolean
  contentClassName?: string
  contentContainerClassName?: string
  refreshControl?: ReactElement
}>

export function ShellUiPage({
  centered,
  contentClassName,
  contentContainerClassName,
  refreshControl,
  children,
}: ShellUiPageProps) {
  return (
    <ScrollView
      className="flex-1 bg-white dark:bg-black"
      contentContainerStyle={{ flexGrow: 1 }}
      contentContainerClassName={cn(
        'gap-6 px-4 py-2',
        {
          'flex-grow justify-center ': centered,
        },
        contentContainerClassName,
      )}
      contentInsetAdjustmentBehavior="automatic"
      refreshControl={refreshControl}
    >
      <View className={cn('gap-6', contentClassName)}>{children}</View>
    </ScrollView>
  )
}
