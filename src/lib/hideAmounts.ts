import { useCallback, useEffect, useRef, useState } from 'react'

export const HIDE_AMOUNTS_KEY = 'hy_session_hide_amounts'
export const HIDE_AMOUNTS_EVENT = 'hy-hide-amounts-changed'
export const MASKED_AMOUNT = '••••••'

export function readHideAmounts(): boolean {
  try {
    const saved = sessionStorage.getItem(HIDE_AMOUNTS_KEY)
    return saved === null ? true : saved === '1'
  } catch {
    return true
  }
}

export function writeHideAmounts(next: boolean): void {
  try {
    sessionStorage.setItem(HIDE_AMOUNTS_KEY, next ? '1' : '0')
  } catch {
    // ignore sessionStorage restrictions
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<boolean>(HIDE_AMOUNTS_EVENT, { detail: next }))
  }
}

export function maskMoney(text: string, hide: boolean): string {
  return hide ? MASKED_AMOUNT : text
}

/** Shared privacy state synchronized across all pages and dashboard widgets. */
export function useHideAmounts(): [boolean, (next: boolean | ((prev: boolean) => boolean)) => void] {
  const [hideAmounts, setHideAmountsState] = useState<boolean>(() => readHideAmounts())
  const latestRef = useRef(hideAmounts)
  latestRef.current = hideAmounts

  useEffect(() => {
    const onChange = (e: Event) => {
      const custom = e as CustomEvent<boolean>
      const resolved = typeof custom.detail === 'boolean' ? custom.detail : readHideAmounts()
      latestRef.current = resolved
      setHideAmountsState(resolved)
    }
    window.addEventListener(HIDE_AMOUNTS_EVENT, onChange)
    return () => window.removeEventListener(HIDE_AMOUNTS_EVENT, onChange)
  }, [])

  const setHideAmounts = useCallback((next: boolean | ((prev: boolean) => boolean)) => {
    const resolved = typeof next === 'function' ? next(latestRef.current) : next
    latestRef.current = resolved
    setHideAmountsState(resolved)
    writeHideAmounts(resolved)
  }, [])

  return [hideAmounts, setHideAmounts]
}
