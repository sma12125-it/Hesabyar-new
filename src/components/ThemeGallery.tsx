import { useState, useEffect } from 'react'
import { THEMES, getCurrentTheme, applyTheme, type ThemeId } from '../lib/theme'
import { notifyUser } from '../lib/sync'
import { AppIcon } from './AppIcon'

export function ThemeGallery() {
  const [activeTheme, setActiveTheme] = useState<ThemeId>(() => getCurrentTheme())

  useEffect(() => {
    const onThemeChange = (e: Event) => {
      const custom = e as CustomEvent<{ theme: ThemeId }>
      if (custom.detail?.theme) {
        setActiveTheme(custom.detail.theme)
      }
    }
    window.addEventListener('hy-theme-change', onThemeChange)
    return () => window.removeEventListener('hy-theme-change', onThemeChange)
  }, [])

  const handleSelect = (id: ThemeId, name: string) => {
    setActiveTheme(id)
    applyTheme(id)
    notifyUser(`تم «${name}» فعال شد`)
  }

  return (
    <div className="hy-theme-list">
      {THEMES.map((theme) => {
        const isSelected = activeTheme === theme.id
        const p = theme.preview

        return (
          <button
            key={theme.id}
            type="button"
            onClick={() => handleSelect(theme.id, theme.name)}
            className={`theme-item-card hy-theme-card${isSelected ? ' is-selected' : ''}`}
            aria-pressed={isSelected}
          >
            <div className="hy-theme-card-top">
              <div className="hy-theme-card-lead">
                <span className={`hy-theme-icon-box${isSelected ? ' is-selected' : ''}`}>
                  <AppIcon name={theme.iconName} size={18} />
                </span>
                <div className="hy-theme-card-copy">
                  <div className="hy-theme-card-title">
                    <span>{theme.name}</span>
                    {theme.badge ? <span className="hy-theme-card-note">{theme.badge}</span> : null}
                  </div>
                  <div className="hy-theme-card-sub">{theme.subtitle}</div>
                </div>
              </div>

              <span className={`theme-radio-dot hy-theme-check${isSelected ? ' is-selected' : ''}`} aria-hidden="true">
                {isSelected ? <AppIcon name="check" size={14} strokeWidth={2.6} /> : null}
              </span>
            </div>

            <div
              className="hy-theme-preview"
              style={{
                background: p.bg,
                borderColor: p.border,
              }}
            >
              <span className="hy-theme-preview-label" style={{ color: p.text }}>
                پیش‌نمایش:
              </span>
              <span
                className="hy-theme-preview-chip"
                style={{ background: p.card, borderColor: p.border, color: p.text }}
              >
                کارت
              </span>
              <span
                className="hy-theme-preview-chip is-cta"
                style={{ background: p.accent, color: '#ffffff' }}
              >
                دکمه اصلی
              </span>
              <span className="hy-theme-preview-mode" style={{ color: p.text }}>
                <AppIcon name={theme.isDark ? 'moon' : 'sun'} size={13} />
                <span>{theme.isDark ? 'شب' : 'روز'}</span>
              </span>
            </div>
          </button>
        )
      })}
    </div>
  )
}
