import type { CSSProperties } from 'react'
import { MASKED_AMOUNT, useHideAmounts } from '../lib/hideAmounts'

const AVATAR_GRADIENTS = [
  'linear-gradient(135deg, #0d9488, #0f766e)', // Teal (Hesabyar brand)
  'linear-gradient(135deg, #2563eb, #1d4ed8)', // Royal blue
  'linear-gradient(135deg, #7c3aed, #6d28d9)', // Violet
  'linear-gradient(135deg, #d97706, #b45309)', // Amber
  'linear-gradient(135deg, #059669, #047857)', // Emerald
  'linear-gradient(135deg, #db2777, #be185d)', // Rose
  'linear-gradient(135deg, #0284c7, #0369a1)', // Sky
  'linear-gradient(135deg, #ea580c, #c2410c)', // Orange
]

export function dongAvatarBg(seed: string): string {
  let hash = 0
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0
  }
  const idx = Math.abs(hash) % AVATAR_GRADIENTS.length
  return AVATAR_GRADIENTS[idx] ?? AVATAR_GRADIENTS[0]!
}

export function dongInitial(name: string): string {
  const clean = (name || '').trim()
  if (!clean) return '؟'
  return clean.slice(0, 1)
}

export function DongAvatar({
  name,
  seed,
  size = 'md',
  round = false,
  className = '',
  style,
}: {
  name: string
  seed?: string
  size?: 'sm' | 'md' | 'lg'
  round?: boolean
  className?: string
  style?: CSSProperties
}) {
  const sizeClass = size === 'sm' ? ' is-sm' : size === 'lg' ? ' is-lg' : ''
  const roundClass = round ? ' is-round' : ''
  return (
    <span
      className={`dng-avatar${sizeClass}${roundClass}${className ? ` ${className}` : ''}`}
      style={{ background: dongAvatarBg(seed || name), ...style }}
      aria-hidden="true"
    >
      {dongInitial(name)}
    </span>
  )
}

/** Renders Home-style inline compact money with bold tabular number and smaller muted currency unit */
export function DongMoney({
  amount,
  formatMoney,
  unitLabel,
  signed = false,
  showPlus = false,
  className = '',
}: {
  amount: number
  formatMoney: (amount: number, withUnit?: boolean) => string
  unitLabel?: string
  signed?: boolean
  showPlus?: boolean
  className?: string
}) {
  const [hideAmounts] = useHideAmounts()
  if (hideAmounts) {
    return (
      <span className={`hm-money${className ? ` ${className}` : ''}`}>
        <span className="hm-num">{MASKED_AMOUNT}</span>
      </span>
    )
  }
  const absNum = formatMoney(Math.abs(amount), false)
  let unitText = unitLabel ?? ''
  if (!unitText) {
    const absWithUnit = formatMoney(Math.abs(amount))
    unitText = absWithUnit.startsWith(absNum) ? absWithUnit.slice(absNum.length).trim() : ''
  }
  const sign = signed ? (amount < -5 ? '−' : showPlus && amount > 5 ? '+' : '') : ''
  return (
    <span className={`hm-money${className ? ` ${className}` : ''}`}>
      <span className="hm-num">
        <bdi dir="ltr">{sign}{absNum}</bdi>
      </span>
      {unitText ? <span className="hm-unit">{unitText}</span> : null}
    </span>
  )
}
