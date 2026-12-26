import { useEffect, useState } from 'react'

export function HesabyarLogoMark({ size = 56 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="hyLogoBg" x1="8" y1="6" x2="56" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#14b8a6" />
          <stop offset="55%" stopColor="#0d9488" />
          <stop offset="100%" stopColor="#047857" />
        </linearGradient>
        <linearGradient id="hyLogoAccent" x1="16" y1="18" x2="48" y2="46" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="100%" stopColor="#ccfbf1" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="60" height="60" rx="18" fill="url(#hyLogoBg)" />
      <rect
        x="2.75"
        y="2.75"
        width="58.5"
        height="58.5"
        rx="17.25"
        stroke="rgba(255,255,255,0.28)"
        strokeWidth="1.5"
      />
      <path
        className="hy-logo-stroke"
        d="M19 24.5C19 21.4624 21.4624 19 24.5 19H42.5C43.8807 19 45 20.1193 45 21.5V24.5M19 24.5V40.5C19 43.5376 21.4624 46 24.5 46H42.5C44.433 46 46 44.433 46 42.5V28C46 26.067 44.433 24.5 42.5 24.5H19Z"
        stroke="url(#hyLogoAccent)"
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        className="hy-logo-check"
        d="M27.5 35.5L31.2 39.1L38.2 31.8"
        stroke="#ffffff"
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export function SplashScreen({ ready, onDone }: { ready: boolean; onDone: () => void }) {
  const [minElapsed, setMinElapsed] = useState(false)
  const [exiting, setExiting] = useState(false)

  useEffect(() => {
    const minTimer = window.setTimeout(() => setMinElapsed(true), 700)
    // Hard safety cap so splash never hangs even if storage is slow
    const maxTimer = window.setTimeout(() => {
      setMinElapsed(true)
      setExiting(true)
    }, 1800)
    return () => {
      window.clearTimeout(minTimer)
      window.clearTimeout(maxTimer)
    }
  }, [])

  useEffect(() => {
    if (minElapsed && ready && !exiting) {
      setExiting(true)
    }
  }, [minElapsed, ready, exiting])

  useEffect(() => {
    if (!exiting) return
    const doneTimer = window.setTimeout(() => onDone(), 300)
    return () => window.clearTimeout(doneTimer)
  }, [exiting, onDone])

  return (
    <div
      className={`hy-splash${exiting ? ' is-exiting' : ''}`}
      role="status"
      aria-live="polite"
      aria-label="در حال بارگذاری حساب‌یار"
    >
      <div className="hy-splash-glow is-a" aria-hidden="true" />
      <div className="hy-splash-glow is-b" aria-hidden="true" />

      <div className="hy-splash-center">
        <div className="hy-splash-mark-wrap">
          <span className="hy-splash-ring is-outer" aria-hidden="true" />
          <span className="hy-splash-ring is-inner" aria-hidden="true" />
          <div className="hy-splash-mark">
            <HesabyarLogoMark size={76} />
          </div>
        </div>

        <h1 className="hy-splash-title">حساب‌یار</h1>
        <p className="hy-splash-sub">مدیریت هوشمند مالی شخصی</p>

        <div className="hy-splash-bar" aria-hidden="true">
          <span className="hy-splash-bar-fill" />
        </div>
      </div>
    </div>
  )
}
