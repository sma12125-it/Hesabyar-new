import { useState } from 'react'
import { lookupHandle, revokeDongShare, shareDongWithHandle } from '../lib/profileApi'
import { HANDLE_PATTERN, isDongGuest, normalizeHandle } from '../lib/profile'
import { lookupUserByIdOrHandle } from '../lib/userShare'
import { notifyUser } from '../lib/sync'
import { useExtras } from '../store/Extras'
import type { DongEvent, DongParticipant } from '../types'

export function DongMemberShare({ event, participant }: { event: DongEvent; participant: DongParticipant }) {
  const { saveDongEvent } = useExtras()
  const link = event.memberLinks?.find((item) => item.participantId === participant.id)
  const [handle, setHandle] = useState('')
  const [busy, setBusy] = useState(false)
  const guest = isDongGuest(event)

  if (guest) {
    if (!link) return null
    return (
      <div className="dng-share-row is-linked">
        <span className="dng-share-status">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
            <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
          </svg>
          <span>@{link.handle}{link.displayName ? ` · ${link.displayName}` : ''}</span>
        </span>
      </div>
    )
  }

  const isOwnerUser = !guest && (participant.id === event.participants[0]?.id || participant.name.trim() === 'من')
  if (isOwnerUser) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, color: 'var(--hy-text-secondary)', paddingRight: 2 }}>
        <span className="dng-role-badge">شما</span>
        <span>سازنده رویداد</span>
      </div>
    )
  }

  async function connect() {
    const clean = normalizeHandle(handle)
    if (!clean) {
      notifyUser('شناسه کاربری یا User ID را وارد کنید')
      return
    }
    setBusy(true)
    try {
      let resolvedHandle = ''
      let resolvedDisplay = ''

      const profileMatch = await lookupUserByIdOrHandle(clean)
      if (profileMatch) {
        resolvedHandle = profileMatch.handle
        resolvedDisplay = profileMatch.displayName
      } else if (HANDLE_PATTERN.test(clean)) {
        const direct = await lookupHandle(clean)
        if (direct) {
          resolvedHandle = direct.handle
          resolvedDisplay = direct.displayName
        }
      }

      if (!resolvedHandle || !HANDLE_PATTERN.test(resolvedHandle)) {
        notifyUser(
          profileMatch
            ? 'این کاربر هنوز شناسه کاربری دستی (@handle) در پروفایل خود تنظیم نکرده است'
            : 'کاربری با این User ID یا شناسه پیدا نشد',
        )
        return
      }

      const links = [
        ...(event.memberLinks ?? []).filter((item) => item.participantId !== participant.id && item.handle !== resolvedHandle),
        { participantId: participant.id, handle: resolvedHandle, displayName: resolvedDisplay || resolvedHandle },
      ]
      const next: DongEvent = { ...event, memberLinks: links, linksUpdatedAt: Date.now() }
      const shared = await shareDongWithHandle(next, resolvedHandle, participant.id)
      await saveDongEvent({ ...next, remoteId: shared.eventId, memberLinks: links, linksUpdatedAt: next.linksUpdatedAt })
      setHandle('')
      notifyUser(`${participant.name} به ${resolvedDisplay || resolvedHandle} (@${resolvedHandle}) وصل شد و سفر را زنده می‌بیند`)
    } catch (err) {
      notifyUser(err instanceof Error ? err.message : 'اتصال انجام نشد')
    } finally {
      setBusy(false)
    }
  }

  async function revoke() {
    if (!link) return
    setBusy(true)
    try {
      await revokeDongShare(event.id, link.handle)
      const links = (event.memberLinks ?? []).filter((item) => item.participantId !== participant.id)
      await saveDongEvent({ ...event, memberLinks: links, linksUpdatedAt: Date.now() })
      notifyUser(`دسترسی ${link.handle} قطع شد`)
    } catch (err) {
      notifyUser(err instanceof Error ? err.message : 'قطع دسترسی انجام نشد')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={`dng-share-row${link ? ' is-linked' : ''}`}>
      {link ? (
        <>
          <span className="dng-share-status">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M20 6 9 17l-5-5" />
            </svg>
            <span>متصل به @{link.handle}{link.displayName ? ` · ${link.displayName}` : ''}</span>
          </span>
          <button className="dng-link-btn is-danger" type="button" disabled={busy} onClick={() => void revoke()}>
            قطع دسترسی
          </button>
        </>
      ) : (
        <>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--hy-text-tertiary)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }} aria-hidden="true">
            <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
            <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
          </svg>
          <input
            className="dng-share-input"
            value={handle}
            placeholder="اتصال زنده با User ID یا @handle"
            aria-label={`شناسه حسابیار ${participant.name}`}
            onChange={(e) => setHandle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                void connect()
              }
            }}
          />
          <button className="dng-link-btn" type="button" disabled={busy || !handle.trim()} onClick={() => void connect()}>
            {busy ? '…' : 'اتصال'}
          </button>
        </>
      )}
    </div>
  )
}
