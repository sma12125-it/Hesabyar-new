import { useEffect, useState } from 'react'

export interface ConfirmOptions {
  title?: string
  message: string
  confirmLabel?: string
  cancelLabel?: string
  tone?: 'danger' | 'primary'
}

interface PendingConfirm extends ConfirmOptions {
  resolve: (accepted: boolean) => void
}

type ConfirmListener = (req: PendingConfirm | null) => void

let currentRequest: PendingConfirm | null = null
const listeners = new Set<ConfirmListener>()

function emit(req: PendingConfirm | null) {
  currentRequest = req
  for (const fn of listeners) fn(req)
}

export function showConfirm(options: ConfirmOptions | string): Promise<boolean> {
  const opts: ConfirmOptions = typeof options === 'string' ? { message: options } : options
  // If another dialog was open, cancel it cleanly first.
  if (currentRequest) {
    currentRequest.resolve(false)
  }
  return new Promise<boolean>((resolve) => {
    emit({ ...opts, resolve })
  })
}

function settle(accepted: boolean) {
  const req = currentRequest
  emit(null)
  req?.resolve(accepted)
}

export function ConfirmModalHost() {
  const [req, setReq] = useState<PendingConfirm | null>(currentRequest)

  useEffect(() => {
    listeners.add(setReq)
    return () => {
      listeners.delete(setReq)
    }
  }, [])

  useEffect(() => {
    if (!req) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        settle(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [req])

  if (!req) return null

  const isDanger = req.tone !== 'primary'
  const title = req.title ?? (isDanger ? 'تأیید عملیات' : 'تأیید')
  const confirmLabel = req.confirmLabel ?? (isDanger ? 'تأیید و ادامه' : 'تأیید')
  const cancelLabel = req.cancelLabel ?? 'انصراف'

  return (
    <div
      className="hy-confirm-scrim"
      role="presentation"
      onClick={() => settle(false)}
    >
      <div
        className={`hy-confirm-dialog${isDanger ? ' is-danger' : ''}`}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="hy-confirm-title"
        aria-describedby="hy-confirm-desc"
        onClick={(e) => e.stopPropagation()}
      >
        <div className={`hy-confirm-icon${isDanger ? ' is-danger' : ' is-primary'}`} aria-hidden="true">
          {isDanger ? (
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 9v4" />
              <path d="M12 17h.01" />
              <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z" />
            </svg>
          ) : (
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10" />
              <path d="M12 16v-4" />
              <path d="M12 8h.01" />
            </svg>
          )}
        </div>
        <h3 id="hy-confirm-title" className="hy-confirm-title">{title}</h3>
        <p id="hy-confirm-desc" className="hy-confirm-message">{req.message}</p>
        <div className="hy-confirm-actions">
          <button
            type="button"
            className="hy-confirm-btn is-cancel"
            onClick={() => settle(false)}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            autoFocus
            className={`hy-confirm-btn${isDanger ? ' is-danger' : ' is-primary'}`}
            onClick={() => settle(true)}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
