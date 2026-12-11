import { useCallback, useEffect, useRef, useState } from 'react'

import type { AlertRecord } from '@/features/scout/data-access/api'
import { fetchAlerts } from '@/features/scout/data-access/api'

export interface TrackRecordState {
  alerts: AlertRecord[]
  count: number
  isLoading: boolean
  isRefreshing: boolean
  error: string | null
  refresh: () => void
}

function toErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : 'Failed to load the alert history. Try again.'
}

// Small hook for the alert history: fetches GET /api/alerts once on
// mount, refresh() re-fetches (pull-to-refresh or the retry button).
export function useTrackRecord(): TrackRecordState {
  const [alerts, setAlerts] = useState<AlertRecord[]>([])
  const [count, setCount] = useState(0)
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
        const { alerts: latest, count: total } = await fetchAlerts()
        if (!cancelled) {
          setAlerts(latest)
          setCount(total)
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
        const { alerts: latest, count: total } = await fetchAlerts()
        if (mountedRef.current) {
          setAlerts(latest)
          setCount(total)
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

  return { alerts, count, error, isLoading, isRefreshing, refresh }
}
