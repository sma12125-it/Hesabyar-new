import { useCallback, useEffect, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'

export interface PointerDragState {
  id: string
  pointerId: number
  x: number
  y: number
  insertIndex: number
  originIndex: number
  itemWidth: number
  itemHeight: number
}

interface SlotMetric {
  id: string
  top: number
  bottom: number
  midY: number
  left: number
  right: number
  height: number
}

interface PendingHold {
  id: string
  pointerId: number
  startX: number
  startY: number
  timer: number
}

function reorderList(ids: string[], movingId: string, targetIndex: number): string[] {
  const without = ids.filter((item) => item !== movingId)
  const clamped = Math.max(0, Math.min(without.length, targetIndex))
  without.splice(clamped, 0, movingId)
  return without
}

function findScrollParent(el: HTMLElement | null): HTMLElement | null {
  let cur = el
  while (cur) {
    const style = window.getComputedStyle(cur)
    if (/(auto|scroll)/.test(style.overflowY) && cur.scrollHeight > cur.clientHeight) {
      return cur
    }
    cur = cur.parentElement
  }
  return document.querySelector('.app-scroll') as HTMLElement | null
}

export function usePointerReorder({
  items,
  enabled,
  allowLongPress = true,
  longPressDelay = 420,
  refreshMetricsOnDragStart = false,
  onEnterEditMode,
  onReorder,
}: {
  items: string[]
  enabled: boolean
  allowLongPress?: boolean
  longPressDelay?: number
  refreshMetricsOnDragStart?: boolean
  onEnterEditMode?: () => void
  onReorder: (nextIds: string[]) => void
}) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const itemRefs = useRef<Map<string, HTMLElement>>(new Map())
  const itemsRef = useRef(items)
  itemsRef.current = items
  const onReorderRef = useRef(onReorder)
  onReorderRef.current = onReorder
  const onEnterEditModeRef = useRef(onEnterEditMode)
  onEnterEditModeRef.current = onEnterEditMode

  const [dragState, setDragState] = useState<PointerDragState | null>(null)
  const dragRef = useRef<PointerDragState | null>(null)
  const slotMetricsRef = useRef<SlotMetric[]>([])
  const pendingHoldRef = useRef<PendingHold | null>(null)
  const autoScrollRafRef = useRef<number | null>(null)
  const autoScrollSpeedRef = useRef(0)
  const lastPointerYRef = useRef(0)

  const registerItemRef = useCallback((id: string) => {
    return (el: HTMLElement | null) => {
      if (el) itemRefs.current.set(id, el)
      else itemRefs.current.delete(id)
    }
  }, [])

  const stopAutoScroll = useCallback(() => {
    autoScrollSpeedRef.current = 0
    if (autoScrollRafRef.current !== null) {
      cancelAnimationFrame(autoScrollRafRef.current)
      autoScrollRafRef.current = null
    }
  }, [])

  const captureMetrics = useCallback(() => {
    const order = itemsRef.current
    const list: SlotMetric[] = []
    for (const id of order) {
      const el = itemRefs.current.get(id)
      if (!el) continue
      const r = el.getBoundingClientRect()
      list.push({
        id,
        top: r.top,
        bottom: r.bottom,
        midY: r.top + r.height / 2,
        left: r.left,
        right: r.right,
        height: r.height,
      })
    }
    slotMetricsRef.current = list
  }, [])

  const computeInsertIndex = useCallback((clientY: number): number => {
    const metrics = slotMetricsRef.current
    if (metrics.length === 0) return 0
    for (let i = 0; i < metrics.length; i++) {
      if (clientY < metrics[i].midY) return i
    }
    return metrics.length
  }, [])

  const updateAutoScroll = useCallback((clientY: number) => {
    const scroller = findScrollParent(containerRef.current)
    if (!scroller) return
    const rect = scroller.getBoundingClientRect()
    const edge = 76
    let speed = 0
    if (clientY < rect.top + edge) {
      speed = -Math.ceil(((rect.top + edge - clientY) / edge) * 14)
    } else if (clientY > rect.bottom - edge) {
      speed = Math.ceil(((clientY - (rect.bottom - edge)) / edge) * 14)
    }
    autoScrollSpeedRef.current = speed
    if (speed === 0) {
      stopAutoScroll()
      return
    }
    if (autoScrollRafRef.current === null) {
      const tick = () => {
        if (autoScrollSpeedRef.current === 0 || !dragRef.current) {
          autoScrollRafRef.current = null
          return
        }
        const s = findScrollParent(containerRef.current)
        if (s) s.scrollTop += autoScrollSpeedRef.current
        captureMetrics()
        const refreshedIdx = computeInsertIndex(lastPointerYRef.current)
        if (dragRef.current && refreshedIdx !== dragRef.current.insertIndex) {
          const next = { ...dragRef.current, insertIndex: refreshedIdx }
          dragRef.current = next
          setDragState(next)
        }
        autoScrollRafRef.current = requestAnimationFrame(tick)
      }
      autoScrollRafRef.current = requestAnimationFrame(tick)
    }
  }, [captureMetrics, computeInsertIndex, stopAutoScroll])

  const clearHold = useCallback(() => {
    if (pendingHoldRef.current) {
      window.clearTimeout(pendingHoldRef.current.timer)
      pendingHoldRef.current = null
    }
  }, [])

  const cancelDrag = useCallback(() => {
    clearHold()
    dragRef.current = null
    slotMetricsRef.current = []
    setDragState(null)
    stopAutoScroll()
    if (typeof document !== 'undefined') {
      document.body.classList.remove('hy-item-dragging')
    }
  }, [clearHold, stopAutoScroll])

  const beginDrag = useCallback((id: string, pointerId: number, clientX: number, clientY: number, fromLongPress: boolean) => {
    clearHold()
    if (fromLongPress && !enabled) {
      onEnterEditModeRef.current?.()
    }
    captureMetrics()
    const originIndex = itemsRef.current.indexOf(id)
    if (originIndex < 0) return
    const el = itemRefs.current.get(id)
    const rect = el?.getBoundingClientRect()
    lastPointerYRef.current = clientY
    const insertIndex = computeInsertIndex(clientY)
    const next: PointerDragState = {
      id,
      pointerId,
      x: clientX,
      y: clientY,
      insertIndex,
      originIndex,
      itemWidth: rect?.width ?? 300,
      itemHeight: rect?.height ?? 64,
    }
    dragRef.current = next
    setDragState(next)
    if (refreshMetricsOnDragStart || fromLongPress) {
      window.requestAnimationFrame(() => {
        if (!dragRef.current || dragRef.current.pointerId !== pointerId) return
        captureMetrics()
        const refreshedIdx = computeInsertIndex(lastPointerYRef.current)
        const nextFl = { ...dragRef.current, insertIndex: refreshedIdx }
        dragRef.current = nextFl
        setDragState(nextFl)
      })
      // Second frame safety after cards collapse into slim bars
      window.setTimeout(() => {
        if (!dragRef.current || dragRef.current.pointerId !== pointerId) return
        captureMetrics()
        const refreshedIdx = computeInsertIndex(lastPointerYRef.current)
        const nextFl = { ...dragRef.current, insertIndex: refreshedIdx }
        dragRef.current = nextFl
        setDragState(nextFl)
      }, 90)
    }
    if (typeof document !== 'undefined') {
      document.body.classList.add('hy-item-dragging')
    }
    try {
      navigator.vibrate?.(18)
    } catch {
      // ignore unsupported
    }
  }, [captureMetrics, clearHold, computeInsertIndex, enabled, refreshMetricsOnDragStart])

  useEffect(() => {
    if (!enabled && !allowLongPress) {
      cancelDrag()
      return
    }

    const onMove = (e: PointerEvent) => {
      const fl = dragRef.current
      if (fl && e.pointerId === fl.pointerId) {
        e.preventDefault()
        lastPointerYRef.current = e.clientY
        updateAutoScroll(e.clientY)
        captureMetrics()
        const insertIndex = computeInsertIndex(e.clientY)
        const next: PointerDragState = { ...fl, x: e.clientX, y: e.clientY, insertIndex }
        dragRef.current = next
        setDragState(next)
        return
      }
      const hold = pendingHoldRef.current
      if (hold && e.pointerId === hold.pointerId) {
        if (Math.hypot(e.clientX - hold.startX, e.clientY - hold.startY) > 8) {
          clearHold()
        }
      }
    }

    const onTouchMove = (e: TouchEvent) => {
      if (dragRef.current) e.preventDefault()
    }

    const onUp = (e: PointerEvent) => {
      const fl = dragRef.current
      if (fl && e.pointerId === fl.pointerId) {
        captureMetrics()
        const finalInsert = computeInsertIndex(e.clientY)
        const currentOrder = itemsRef.current
        const fromIdx = fl.originIndex
        const targetIdx = finalInsert > fromIdx ? finalInsert - 1 : finalInsert
        cancelDrag()
        if (targetIdx !== fromIdx && fromIdx >= 0) {
          onReorderRef.current(reorderList(currentOrder, fl.id, targetIdx))
          try {
            navigator.vibrate?.(14)
          } catch {
            // ignore
          }
        }
        return
      }
      const hold = pendingHoldRef.current
      if (hold && e.pointerId === hold.pointerId) {
        clearHold()
      }
    }

    const onCancel = (e: PointerEvent) => {
      if (dragRef.current && e.pointerId === dragRef.current.pointerId) {
        cancelDrag()
        return
      }
      if (pendingHoldRef.current && e.pointerId === pendingHoldRef.current.pointerId) {
        clearHold()
      }
    }

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && dragRef.current) cancelDrag()
    }

    window.addEventListener('pointermove', onMove, { passive: false })
    window.addEventListener('touchmove', onTouchMove, { passive: false })
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('touchmove', onTouchMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
      window.removeEventListener('keydown', onKey)
      cancelDrag()
    }
  }, [allowLongPress, cancelDrag, captureMetrics, clearHold, computeInsertIndex, enabled, updateAutoScroll])

  const startHandleDrag = useCallback((e: ReactPointerEvent<HTMLElement>, id: string) => {
    if (!enabled) return
    if (e.button !== 0 && e.pointerType === 'mouse') return
    if (dragRef.current) return
    e.stopPropagation()
    e.preventDefault()
    beginDrag(id, e.pointerId, e.clientX, e.clientY, false)
  }, [beginDrag, enabled])

  const startLongPressDrag = useCallback((e: ReactPointerEvent<HTMLElement>, id: string) => {
    if (!allowLongPress && !enabled) return
    if (e.button !== 0 && e.pointerType === 'mouse') return
    const target = e.target as HTMLElement | null
    if (target?.closest('.hy-drag-handle') || target?.closest('button.cat-mini') || target?.closest('.acc-shared-info-btn')) return
    if (dragRef.current) return
    const { pointerId, clientX, clientY } = e
    const delay = enabled ? 200 : longPressDelay
    clearHold()
    pendingHoldRef.current = {
      id,
      pointerId,
      startX: clientX,
      startY: clientY,
      timer: window.setTimeout(() => {
        if (!pendingHoldRef.current || pendingHoldRef.current.pointerId !== pointerId) return
        beginDrag(id, pointerId, clientX, clientY, true)
      }, delay),
    }
  }, [allowLongPress, beginDrag, clearHold, enabled, longPressDelay])

  const moveByStep = useCallback((id: string, delta: -1 | 1) => {
    const order = itemsRef.current
    const idx = order.indexOf(id)
    if (idx < 0) return
    const nextIdx = Math.max(0, Math.min(order.length - 1, idx + delta))
    if (nextIdx === idx) return
    onReorderRef.current(reorderList(order, id, nextIdx))
  }, [])

  return {
    containerRef,
    registerItemRef,
    dragState,
    startHandleDrag,
    startLongPressDrag,
    moveByStep,
  }
}
