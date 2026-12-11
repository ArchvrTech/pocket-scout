// Shared push-registration status: written by <PushSetup/> and read by
// <PushStatusCard/> (Settings). Tiny module store, no new abstraction.
import { useSyncExternalStore } from 'react'

export type PushState = 'idle' | 'requesting' | 'ready' | 'blocked' | 'denied' | 'error'

export interface PushStatus {
  state: PushState
  detail: string
}

let status: PushStatus = { state: 'idle', detail: 'Push setup has not run yet.' }
const listeners = new Set<() => void>()

export function setPushStatus(next: PushStatus): void {
  status = next
  listeners.forEach((listener) => listener())
}

export function usePushStatus(): PushStatus {
  return useSyncExternalStore(
    (onChange) => {
      listeners.add(onChange)
      return () => {
        listeners.delete(onChange)
      }
    },
    () => status,
  )
}
