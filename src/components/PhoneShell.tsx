import type { ReactNode } from 'react'
import { useEffect } from 'react'

function useFullBleedClass() {
  useEffect(() => {
    const nav = navigator as Navigator & { standalone?: boolean }
    const query = window.matchMedia('(max-width: 768px), (max-height: 560px), (orientation: landscape), (display-mode: standalone), (display-mode: fullscreen)')
    
    let isInputFocused = false

    const handleFocusIn = (e: FocusEvent) => {
      const target = e.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        isInputFocused = true
      }
    }

    const handleFocusOut = () => {
      isInputFocused = false
      // Reset scroll position on document to prevent stuck offset on iOS
      window.scrollTo(0, 0)
      document.body.scrollTop = 0
    }

    const apply = () => {
      const standalone =
        nav.standalone === true ||
        window.matchMedia('(display-mode: standalone)').matches ||
        window.matchMedia('(display-mode: fullscreen)').matches
      const full = query.matches || standalone
      document.documentElement.classList.toggle('hy-standalone', standalone)
      document.documentElement.classList.toggle('hy-fullbleed', full)

      const viewport = window.visualViewport
      // On mobile when keyboard opens, window.innerHeight or visualViewport.height shrinks.
      // If an input is focused, set keyboard-open flag and update --hy-keyboard-h
      const visualH = viewport?.height ?? window.innerHeight
      const screenH = window.screen?.height ?? window.innerHeight
      const keyboardOpen = isInputFocused && visualH < screenH * 0.85

      document.documentElement.classList.toggle('hy-keyboard-open', keyboardOpen)

      // Always maintain stable full viewport height when keyboard is closed
      if (!isInputFocused) {
        const baseH = Math.max(window.innerHeight, visualH)
        document.documentElement.style.setProperty('--hy-vh', `${Math.round(baseH)}px`)
      }
      document.documentElement.style.setProperty('--hy-viewport-h', `${Math.round(visualH)}px`)
      if (keyboardOpen) {
        const keyboardHeight = Math.max(0, window.innerHeight - visualH)
        document.documentElement.style.setProperty('--hy-keyboard-h', `${Math.round(keyboardHeight)}px`)
      } else {
        document.documentElement.style.setProperty('--hy-keyboard-h', '0px')
      }
    }

    const resyncStandaloneViewport = () => {
      if (isInputFocused) return
      const standalone =
        nav.standalone === true ||
        window.matchMedia('(display-mode: standalone)').matches ||
        window.matchMedia('(display-mode: fullscreen)').matches
      if (!standalone) return
      window.scrollTo(0, 0)
      document.body.scrollTop = 0
      document.documentElement.scrollTop = 0
      apply()
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        resyncStandaloneViewport()
      }
    }

    apply()
    const settleTimer = window.setTimeout(resyncStandaloneViewport, 120)
    query.addEventListener('change', apply)
    window.addEventListener('resize', apply)
    window.addEventListener('orientationchange', apply)
    window.addEventListener('pageshow', resyncStandaloneViewport)
    document.addEventListener('visibilitychange', handleVisibilityChange)
    window.screen?.orientation?.addEventListener?.('change', apply)
    window.visualViewport?.addEventListener('resize', apply)
    window.visualViewport?.addEventListener('scroll', apply)
    document.addEventListener('focusin', handleFocusIn)
    document.addEventListener('focusout', handleFocusOut)

    return () => {
      window.clearTimeout(settleTimer)
      query.removeEventListener('change', apply)
      window.removeEventListener('resize', apply)
      window.removeEventListener('orientationchange', apply)
      window.removeEventListener('pageshow', resyncStandaloneViewport)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      window.screen?.orientation?.removeEventListener?.('change', apply)
      window.visualViewport?.removeEventListener('resize', apply)
      window.visualViewport?.removeEventListener('scroll', apply)
      document.removeEventListener('focusin', handleFocusIn)
      document.removeEventListener('focusout', handleFocusOut)
      document.documentElement.classList.remove('hy-fullbleed')
      document.documentElement.classList.remove('hy-keyboard-open')
    }
  }, [])
}

export function PhoneShell({ children }: { children: ReactNode }) {
  useFullBleedClass()
  return (
    <div className="page-stage">
      <div className="device">
        <div className="device-screen">
          <div className="wallpaper" aria-hidden="true" />
          {children}
        </div>
      </div>
    </div>
  )
}
