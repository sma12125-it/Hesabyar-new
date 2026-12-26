import { useRef, useState, type PointerEvent } from 'react'

const GRID_SIZE = 240
const CENTERS: Array<{ x: number; y: number }> = Array.from({ length: 9 }, (_, i) => {
  const col = i % 3
  const row = Math.floor(i / 3)
  return {
    x: 40 + col * 80,
    y: 40 + row * 80,
  }
})

/** Drag across dots. Draws smooth live SVG connecting lines as the pointer moves. */
export function PatternLock({
  value,
  onChange,
  onRelease,
  status = 'idle',
}: {
  value: number[]
  onChange: (next: number[]) => void
  onRelease?: (next: number[]) => void
  status?: 'idle' | 'error' | 'success'
}) {
  const board = useRef<HTMLDivElement>(null)
  const path = useRef<number[]>([])
  const drawing = useRef(false)
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null)

  function localPoint(clientX: number, clientY: number) {
    const rect = board.current?.getBoundingClientRect()
    if (!rect || rect.width === 0 || rect.height === 0) return null
    return {
      x: ((clientX - rect.left) / rect.width) * GRID_SIZE,
      y: ((clientY - rect.top) / rect.height) * GRID_SIZE,
    }
  }

  function dotAt(clientX: number, clientY: number): number | null {
    const pt = localPoint(clientX, clientY)
    if (!pt) return null
    const hitRadiusSq = 32 * 32
    for (let i = 0; i < CENTERS.length; i += 1) {
      const c = CENTERS[i]!
      const dx = pt.x - c.x
      const dy = pt.y - c.y
      if (dx * dx + dy * dy <= hitRadiusSq) return i
    }
    return null
  }

  function pushDot(index: number | null) {
    if (index == null || path.current.includes(index)) return
    path.current = [...path.current, index]
    onChange(path.current)
  }

  function start(event: PointerEvent<HTMLDivElement>) {
    drawing.current = true
    path.current = []
    onChange([])
    event.currentTarget.setPointerCapture(event.pointerId)
    pushDot(dotAt(event.clientX, event.clientY))
    setCursor(localPoint(event.clientX, event.clientY))
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    if (!drawing.current) return
    pushDot(dotAt(event.clientX, event.clientY))
    setCursor(localPoint(event.clientX, event.clientY))
  }

  function end() {
    if (!drawing.current) return
    drawing.current = false
    setCursor(null)
    onRelease?.(path.current)
  }

  const linePoints = value
    .map((idx) => CENTERS[idx])
    .filter((c): c is { x: number; y: number } => Boolean(c))

  const lastCenter = linePoints.length > 0 ? linePoints[linePoints.length - 1]! : null
  const polylineStr = linePoints.map((p) => `${p.x},${p.y}`).join(' ')

  return (
    <div
      ref={board}
      className={`pattern-grid-v2${status === 'error' ? ' is-error' : status === 'success' ? ' is-success' : ''}`}
      aria-label="الگوی ورود"
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
    >
      <svg
        className="pattern-lines-svg"
        viewBox={`0 0 ${GRID_SIZE} ${GRID_SIZE}`}
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        {linePoints.length > 1 ? (
          <polyline
            points={polylineStr}
            className="pattern-polyline"
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : null}
        {lastCenter && cursor && drawing.current ? (
          <line
            x1={lastCenter.x}
            y1={lastCenter.y}
            x2={cursor.x}
            y2={cursor.y}
            className="pattern-polyline is-trail"
            strokeLinecap="round"
          />
        ) : null}
      </svg>

      {CENTERS.map((center, index) => {
        const activeIdx = value.indexOf(index)
        const isActive = activeIdx !== -1
        return (
          <span
            key={index}
            data-dot={index}
            className={`pattern-node${isActive ? ' is-on' : ''}`}
            style={{
              left: `${(center.x / GRID_SIZE) * 100}%`,
              top: `${(center.y / GRID_SIZE) * 100}%`,
            }}
          >
            <span className="pattern-node-ring" />
            <span className="pattern-node-core" />
          </span>
        )
      })}
    </div>
  )
}
