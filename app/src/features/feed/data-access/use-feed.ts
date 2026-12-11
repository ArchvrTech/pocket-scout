import { useCallback, useEffect, useRef, useState } from 'react'

import type { Brief } from '@/features/scout/data-access/api'
import { fetchLatest } from '@/features/scout/data-access/api'

export interface FeedState {
  brief: Brief | null
  isLoading: boolean
  isRefreshing: boolean
  error: string | null
  refresh: () => void
}

function toErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : 'Failed to load the feed. Try again.'
}

// Small hook for the vetted-pool feed: fetches GET /api/latest once on
// mount, refresh() re-fetches (pull-to-refresh or the retry button).
export function useFeed(): FeedState {
  const [brief, setBrief] = useState<Brief | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  useEffect(() => {
    let cancelled = false

    async function loadInitial() {
      try {
        const { brief: latest } = await fetchLatest()
        if (!cancelled) {
          setBrief(latest)
        }
      } catch (err) {
        if (!cancelled) {
          setError(toErrorMessage(err))
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false)
        }
      }
    }

    void loadInitial()
    return () => {
      cancelled = true
    }
  }, [])

  const refresh = useCallback(() => {
    async function loadRefresh() {
      setIsRefreshing(true)
      setError(null)
      try {
        const { brief: latest } = await fetchLatest()
        if (mountedRef.current) {
          setBrief(latest)
        }
      } catch (err) {
        if (mountedRef.current) {
          setError(toErrorMessage(err))
        }
      } finally {
        if (mountedRef.current) {
          setIsRefreshing(false)
        }
      }
    }

    void loadRefresh()
  }, [])

  return { brief, error, isLoading, isRefreshing, refresh }
}
