import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLocation } from 'react-router-dom'
import { AppIcon } from './AppIcon'
import { toFaDigits } from '../lib/money'
import {
  PAGE_GUIDES,
  PAGE_GUIDES_CHANGE_EVENT,
  hasSeenPageGuide,
  isPageGuidesEnabled,
  markPageGuideSeen,
  resolvePageGuideKey,
  skipAllPageGuides,
  type PageGuideKey,
} from '../lib/pageGuides'

interface SpotlightRect {
  top: number
  left: number
  width: number
  height: number
}

function findVisibleTarget(selector?: string): HTMLElement | null {
  if (!selector || typeof document === 'undefined') return null
  const parts = selector.split(',').map((s) => s.trim()).filter(Boolean)
  for (const part of parts) {
    const nodes = document.querySelectorAll<HTMLElement>(part)
    for (const el of nodes) {
      const style = window.getComputedStyle(el)
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') continue
      const rect = el.getBoundingClientRect()
      if (rect.width >= 24 && rect.height >= 24) return el
    }
  }
  return null
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

export function PageGuideTour({ blocked }: { blocked: boolean }) {
  const { pathname } = useLocation()
  const [activeKey, setActiveKey] = useState<PageGuideKey | null>(null)
  const [stepIndex, setStepIndex] = useState(0)
  const [targetRect, setTargetRect] = useState<SpotlightRect | null>(null)
  const [guidesTick, setGuidesTick] = useState(0)
  const [cardHeight, setCardHeight] = useState(210)
  const cardRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const bump = () => setGuidesTick((t) => t + 1)
    window.addEventListener(PAGE_GUIDES_CHANGE_EVENT, bump)
    return () => window.removeEventListener(PAGE_GUIDES_CHANGE_EVENT, bump)
  }, [])

  // Decide whether to open the guide for the current route
  useEffect(() => {
    if (blocked || !isPageGuidesEnabled()) {
      setActiveKey(null)
      return
    }
    const key = resolvePageGuideKey(pathname)
    if (!key || hasSeenPageGuide(key)) {
      setActiveKey(null)
      return
    }
    const timer = window.setTimeout(() => {
      if (!isPageGuidesEnabled() || hasSeenPageGuide(key)) return
      setActiveKey(key)
      setStepIndex(0)
    }, 420)
    return () => window.clearTimeout(timer)
  }, [pathname, blocked, guidesTick])

  const guide = activeKey ? PAGE_GUIDES[activeKey] : null
  const currentStep = guide ? guide.steps[stepIndex] ?? guide.steps[0] : null
  const totalSteps = guide?.steps.length ?? 0
  const isLastStep = stepIndex >= totalSteps - 1

  const measure = useCallback(
    (shouldScroll = false) => {
      if (!currentStep) {
        setTargetRect(null)
        return
      }
      const el = findVisibleTarget(currentStep.selector)
      if (!el) {
        setTargetRect(null)
        return
      }
      if (shouldScroll) {
        const rect = el.getBoundingClientRect()
        const isFixed = window.getComputedStyle(el).position === 'fixed'
        if (!isFixed && (rect.top < 12 || rect.bottom > window.innerHeight - 90)) {
          try {
            el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' })
          } catch {
            // ignore scroll errors
          }
        }
      }
      const rect = el.getBoundingClientRect()
      const pad = 6
      const top = Math.max(4, rect.top - pad)
      const left = Math.max(4, rect.left - pad)
      const right = Math.min(window.innerWidth - 4, rect.right + pad)
      const bottom = Math.min(window.innerHeight - 4, rect.bottom + pad)
      setTargetRect({
        top,
        left,
        width: Math.max(24, right - left),
        height: Math.max(24, bottom - top),
      })
    },
    [currentStep],
  )

  useLayoutEffect(() => {
    if (!activeKey || !currentStep) {
      setTargetRect(null)
      return
    }
    measure(true)
    const t1 = window.setTimeout(() => measure(false), 280)
    const t2 = window.setTimeout(() => measure(false), 550)
    const onChange = () => measure(false)
    window.addEventListener('resize', onChange)
    window.addEventListener('scroll', onChange, true)
    return () => {
      window.clearTimeout(t1)
      window.clearTimeout(t2)
      window.removeEventListener('resize', onChange)
      window.removeEventListener('scroll', onChange, true)
    }
  }, [activeKey, currentStep, measure])

  useLayoutEffect(() => {
    if (!cardRef.current) return
    const h = cardRef.current.getBoundingClientRect().height
    if (h > 80) setCardHeight(h)
  }, [activeKey, stepIndex, targetRect])

  const handleCloseCurrent = useCallback(() => {
    if (activeKey) markPageGuideSeen(activeKey)
    setActiveKey(null)
  }, [activeKey])

  const handleSkipAll = useCallback(() => {
    skipAllPageGuides()
    setActiveKey(null)
  }, [])

  const handleNext = useCallback(() => {
    if (!guide) return
    if (stepIndex < guide.steps.length - 1) {
      setStepIndex((i) => i + 1)
    } else {
      handleCloseCurrent()
    }
  }, [guide, stepIndex, handleCloseCurrent])

  const handlePrev = useCallback(() => {
    setStepIndex((i) => Math.max(0, i - 1))
  }, [])

  useEffect(() => {
    if (!activeKey) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        handleCloseCurrent()
      } else if (e.key === 'Enter' || e.key === 'ArrowLeft') {
        e.preventDefault()
        handleNext()
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        handlePrev()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [activeKey, handleCloseCurrent, handleNext, handlePrev])

  const cardStyle = useMemo(() => {
    if (typeof window === 'undefined') return undefined
    const vw = window.innerWidth
    const vh = window.innerHeight
    const cardW = Math.min(340, vw - 24)
    if (!targetRect) {
      return {
        width: `${cardW}px`,
        top: `${Math.max(24, Math.round((vh - cardHeight) / 2))}px`,
        left: `${Math.round((vw - cardW) / 2)}px`,
      }
    }
    const gap = 14
    const preferTop = currentStep?.placement === 'top'
    const spaceBelow = vh - (targetRect.top + targetRect.height)
    const spaceAbove = targetRect.top
    const placeAbove = preferTop
      ? spaceAbove >= cardHeight + gap + 12 || spaceAbove > spaceBelow
      : spaceBelow < cardHeight + gap + 12 && spaceAbove > spaceBelow

    const rawTop = placeAbove
      ? targetRect.top - cardHeight - gap
      : targetRect.top + targetRect.height + gap
    const top = clamp(Math.round(rawTop), 16, Math.max(16, vh - cardHeight - 16))
    const targetCenterX = targetRect.left + targetRect.width / 2
    const left = clamp(Math.round(targetCenterX - cardW / 2), 12, Math.max(12, vw - cardW - 12))
    return {
      width: `${cardW}px`,
      top: `${top}px`,
      left: `${left}px`,
    }
  }, [targetRect, cardHeight, currentStep?.placement])

  if (!activeKey || !guide || !currentStep || blocked) return null

  const overlay = (
    <div
      className="hy-guide-layer"
      role="dialog"
      aria-modal="true"
      aria-label={`راهنمای صفحه ${guide.pageLabel}`}
    >
      {targetRect ? (
        <div
          className="hy-guide-spotlight"
          aria-hidden="true"
          style={{
            top: `${Math.round(targetRect.top)}px`,
            left: `${Math.round(targetRect.left)}px`,
            width: `${Math.round(targetRect.width)}px`,
            height: `${Math.round(targetRect.height)}px`,
          }}
        />
      ) : (
        <div className="hy-guide-scrim" aria-hidden="true" onClick={handleCloseCurrent} />
      )}

      {/* Invisible click shield so taps outside don't trigger underlying actions accidentally */}
      <div className="hy-guide-shield" aria-hidden="true" onClick={handleNext} />

      <div ref={cardRef} className="hy-guide-card" style={cardStyle}>
        <div className="hy-guide-head">
          <div className="hy-guide-brand">
            <span className="hy-guide-ico" aria-hidden="true">
              <AppIcon name={currentStep.icon} size={18} />
            </span>
            <div className="hy-guide-meta">
              <span className="hy-guide-kicker">راهنمای {guide.pageLabel}</span>
              <h3 className="hy-guide-title">{currentStep.title}</h3>
            </div>
          </div>
          <span className="hy-guide-counter tabular-nums">
            {toFaDigits(stepIndex + 1)} از {toFaDigits(totalSteps)}
          </span>
        </div>

        <p className="hy-guide-desc">{currentStep.description}</p>

        <div className="hy-guide-dots" aria-hidden="true">
          {guide.steps.map((s, idx) => (
            <span
              key={s.id}
              className={`hy-guide-dot${idx === stepIndex ? ' is-active' : idx < stepIndex ? ' is-done' : ''}`}
            />
          ))}
        </div>

        <div className="hy-guide-actions">
          <div className="hy-guide-skip-group">
            <button type="button" className="hy-guide-skip" onClick={handleCloseCurrent}>
              رد کردن
            </button>
            <button type="button" className="hy-guide-skip-all" onClick={handleSkipAll}>
              خاموش کردن راهنما
            </button>
          </div>

          <div className="hy-guide-nav-btns">
            {stepIndex > 0 ? (
              <button type="button" className="hy-guide-btn is-ghost" onClick={handlePrev}>
                قبلی
              </button>
            ) : null}
            <button type="button" className="hy-guide-btn is-primary" onClick={handleNext}>
              {isLastStep ? 'متوجه شدم' : 'بعدی'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )

  return typeof document !== 'undefined' ? createPortal(overlay, document.body) : overlay
}
