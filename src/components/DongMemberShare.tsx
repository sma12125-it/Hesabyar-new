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
      <div className="share-note">
        متصل به شناسه <b>{link.handle}</b>
        {link.displayName ? ` · ${link.displayName}` : ''}
      </div>
    )
  }

  // Creator / owner does not need to enter a handle
  const isOwnerUser = !guest && (participant.id === event.participants[0]?.id || participant.name.trim() === 'من')
  if (isOwnerUser) {
    return (
      <div className="dng-owner-pill">
        <span>شما (سازنده رویداد)</span>
        <span style={{ fontSize: 11, opacity: 0.78, fontWeight: 500 }}>· نیازی به اتصال شناسه نیست</span>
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
    <div className="share-handle-row">
      {link ? (
        <>
          <span className="dng-badge is-info" style={{ fontSize: 11.5 }}>
            @{link.handle}
            {link.displayName ? ` · ${link.displayName}` : ''}
          </span>
          <button className="dng-ghost-btn is-danger" type="button" disabled={busy} onClick={() => void revoke()}>
            قطع دسترسی
          </button>
        </>
      ) : (
        <>
          <input
            className="field-input"
            value={handle}
            placeholder="User ID یا شناسه @handle عضو"
            aria-label={`شناسه حسابیار ${participant.name}`}
            onChange={(e) => setHandle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                void connect()
              }
            }}
          />
          <button className="dng-ghost-btn is-accent" type="button" disabled={busy || !handle.trim()} onClick={() => void connect()}>
            {busy ? '…' : 'اتصال'}
          </button>
        </>
      )}
    </div>
  )
}
