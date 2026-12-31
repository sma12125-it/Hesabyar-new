import { AppIcon, type AppIconName } from './AppIcon'

export interface SegmentedOption<T extends string> {
  value: T
  label: string
  icon?: AppIconName
  badge?: string | number
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  size = 'md',
  fullWidth = false,
  className,
}: {
  options: Array<SegmentedOption<T>>
  value: T
  onChange: (next: T) => void
  ariaLabel?: string
  size?: 'sm' | 'md'
  fullWidth?: boolean
  className?: string
}) {
  return (
    <div
      className={`hy-seg-control is-${size}${fullWidth ? ' is-full' : ''}${className ? ` ${className}` : ''}`}
      role="tablist"
      aria-label={ariaLabel}
    >
      {options.map((opt) => {
        const active = opt.value === value
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            className={`hy-seg-item${active ? ' is-active' : ''}`}
            onClick={() => onChange(opt.value)}
          >
            {opt.icon ? <AppIcon name={opt.icon} size={size === 'sm' ? 14 : 16} /> : null}
            <span>{opt.label}</span>
            {opt.badge !== undefined ? (
              <span className="hy-seg-badge tabular-nums">{opt.badge}</span>
            ) : null}
          </button>
        )
      })}
    </div>
  )
}
