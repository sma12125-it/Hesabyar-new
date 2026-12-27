import { useCallback, useEffect, useRef, useState } from 'react'
import { toFaDigits } from '../lib/money'
import {
  UPDATE_CHECK_EVENT,
  applyAppUpdate,
  cleanupUpdateQueryParam,
  dismissBuildId,
  fetchRemoteBuildInfo,
  getCurrentBuildInfo,
  getDismissedBuildId,
  isNewerBuild,
  wasRecentlyAttempted,
  type RemoteBuildInfo,
} from '../lib/appUpdate'

const CHECK_INTERVAL_MS = 5 * 60 * 1000

function formatBuildTimeFa(iso?: string): string {
  if (!iso) return ''
  try {
    const d = new Date(iso)
    if (Number.isNaN(d.getTime())) return ''
    return new Intl.DateTimeFormat('fa-IR', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(d)
  } catch {
    return ''
  }
}

export function AppUpdatePrompt() {
  const [availableUpdate, setAvailableUpdate] = useState<RemoteBuildInfo | null>(null)
  const [swHasUpdate, setSwHasUpdate] = useState(false)
  const [updating, setUpdating] = useState(false)
  const [justUpdatedToast, setJustUpdatedToast] = useState(false)
  const checkingRef = useRef(false)
  const currentBuildRef = useRef(getCurrentBuildInfo())

  const runCheck = useCallback(async (ignoreDismissed = false) => {
    if (checkingRef.current || updating) return
    checkingRef.current = true
    try {
      const current = currentBuildRef.current
      const remote = await fetchRemoteBuildInfo()
      if (remote && isNewerBuild(current, remote)) {
        if (!wasRecentlyAttempted(remote.buildId)) {
          if (ignoreDismissed || getDismissedBuildId() !== remote.buildId) {
            setAvailableUpdate(remote)
          }
        }
      }
      if ('serviceWorker' in navigator) {
        try {
          const reg = await navigator.serviceWorker.getRegistration()
          if (reg) {
            await reg.update()
          }
        } catch {
          // ignore SW update check failures offline
        }
      }
    } finally {
      checkingRef.current = false
    }
  }, [updating])

  useEffect(() => {
    const { justUpdated } = cleanupUpdateQueryParam()
    if (justUpdated) {
      setJustUpdatedToast(true)
      const t = window.setTimeout(() => setJustUpdatedToast(false), 4500)
      return () => window.clearTimeout(t)
    }
    return undefined
  }, [])

  useEffect(() => {
    const initialTimer = window.setTimeout(() => {
      void runCheck(false)
    }, 600)

    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void runCheck(false)
      }
    }, CHECK_INTERVAL_MS)

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void runCheck(false)
      }
    }
    const onFocus = () => {
      void runCheck(false)
    }
    const onOnline = () => {
      void runCheck(false)
    }
    const onManualCheck = () => {
      void runCheck(true)
    }

    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('focus', onFocus)
    window.addEventListener('online', onOnline)
    window.addEventListener(UPDATE_CHECK_EVENT, onManualCheck)

    let cleanupSw: (() => void) | undefined
    if ('serviceWorker' in navigator && currentBuildRef.current.buildId !== 'dev-local') {
      const watchRegistration = (reg: ServiceWorkerRegistration) => {
        const onUpdateFound = () => {
          const installing = reg.installing
          if (!installing) return
          const onStateChange = () => {
            if (installing.state === 'installed' && navigator.serviceWorker.controller) {
              setSwHasUpdate(true)
              void runCheck(false)
            }
          }
          installing.addEventListener('statechange', onStateChange)
        }
        reg.addEventListener('updatefound', onUpdateFound)
        cleanupSw = () => reg.removeEventListener('updatefound', onUpdateFound)
      }

      void navigator.serviceWorker
        .getRegistration()
        .then((reg) => {
          if (reg) watchRegistration(reg)
        })
        .catch(() => {})
    }

    return () => {
      window.clearTimeout(initialTimer)
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('online', onOnline)
      window.removeEventListener(UPDATE_CHECK_EVENT, onManualCheck)
      cleanupSw?.()
    }
  }, [runCheck])

  const handleUpdate = useCallback(async () => {
    setUpdating(true)
    await applyAppUpdate(availableUpdate?.buildId)
  }, [availableUpdate])

  const handleDismiss = useCallback(() => {
    if (availableUpdate?.buildId) {
      dismissBuildId(availableUpdate.buildId)
    }
    setAvailableUpdate(null)
    setSwHasUpdate(false)
  }, [availableUpdate])

  const visible = Boolean(availableUpdate || swHasUpdate)
  const buildTimeLabel = formatBuildTimeFa(availableUpdate?.builtAt)

  return (
    <>
      {justUpdatedToast ? (
        <div className="hy-update-toast" role="status" aria-live="polite">
          <span className="hy-update-toast-dot" aria-hidden="true" />
          <span>حساب‌یار با موفقیت به آخرین نسخه آپدیت شد</span>
        </div>
      ) : null}

      {visible ? (
        <div
          className="hy-update-scrim"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="hy-update-title"
        >
          <div className="hy-update-card">
            <div className="hy-update-head">
              <div className="hy-update-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 12a9 9 0 1 1-2.64-6.36" />
                  <polyline points="21 3 21 9 15 9" />
                </svg>
              </div>
              <div className="hy-update-copy">
                <div className="hy-update-kicker">
                  <span className="hy-update-pulse" aria-hidden="true" />
                  به‌روزرسانی در دسترس است
                </div>
                <h3 id="hy-update-title" className="hy-update-title">
                  نسخه جدید حساب‌یار منتشر شد
                </h3>
              </div>
            </div>

            <p className="hy-update-desc">
              تغییرات تازه منتشر شده است. برای دریافت آخرین قابلیت‌ها و اصلاحات، دکمه آپدیت را بزنید.
            </p>

            {availableUpdate ? (
              <div className="hy-update-meta">
                <span className="hy-update-chip">نسخه {toFaDigits(availableUpdate.version)}</span>
                {availableUpdate.commitSha ? (
                  <span className="hy-update-chip is-mono">#{availableUpdate.commitSha}</span>
                ) : null}
                {buildTimeLabel ? (
                  <span className="hy-update-chip">{buildTimeLabel}</span>
                ) : null}
              </div>
            ) : null}

            <div className="hy-update-actions">
              <button
                type="button"
                className="hy-update-btn is-primary"
                disabled={updating}
                onClick={handleUpdate}
              >
                {updating ? (
                  <>
                    <span className="hy-update-spinner" aria-hidden="true" />
                    در حال اعمال آپدیت...
                  </>
                ) : (
                  'آپدیت کن'
                )}
              </button>
              <button
                type="button"
                className="hy-update-btn is-secondary"
                disabled={updating}
                onClick={handleDismiss}
              >
                بعداً
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  )
}
