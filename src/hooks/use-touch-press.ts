import * as React from "react"

/** iOS long-press recognizer duration (UILongPressGestureRecognizer ≈ 0.5s). */
const LONG_PRESS_DELAY = 450
/** Finger travel (px) that turns a press into a scroll / drag and cancels it. */
const MOVE_TOLERANCE = 10
/** Window after the finger lifts in which the synthetic click is swallowed. */
const CLICK_SUPPRESS_WINDOW = 600

export interface TouchPressOptions {
  /** Short tap with a finger or pen. Mouse input is ignored (hover handles it). */
  onTap?: (event: React.PointerEvent<HTMLElement>) => void
  /** Finger held still for {@link LONG_PRESS_DELAY}ms. */
  onLongPress?: (element: HTMLElement) => void
  /** Finger lifted (or gesture cancelled) after a long press fired. */
  onLongPressEnd?: () => void
}

export type TouchPressHandlers = Pick<
  React.HTMLAttributes<HTMLElement>,
  | "onPointerDown"
  | "onPointerMove"
  | "onPointerUp"
  | "onPointerCancel"
  | "onClickCapture"
  | "onContextMenu"
>

/**
 * Touch / pen tap and long-press recognizer for hover-only popups (HoverCard,
 * Tooltip), which never open from a finger because there is no hover on touch
 * screens. A recognized long press swallows the click that follows it (so the
 * trigger's own action / link navigation does not fire) and the long-press
 * context menu.
 */
export function useTouchPress({
  onTap,
  onLongPress,
  onLongPressEnd,
}: TouchPressOptions): TouchPressHandlers {
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null)
  const start = React.useRef<{ x: number; y: number; id: number } | null>(null)
  const longPressed = React.useRef(false)
  /** Time the last long press ended; the click right after it is swallowed. */
  const longPressEndedAt = React.useRef(0)

  const latest = React.useRef({ onTap, onLongPress, onLongPressEnd })
  React.useEffect(() => {
    latest.current = { onTap, onLongPress, onLongPressEnd }
  })

  const clearTimer = React.useCallback(() => {
    if (timer.current !== null) {
      clearTimeout(timer.current)
      timer.current = null
    }
  }, [])

  React.useEffect(() => clearTimer, [clearTimer])

  const finish = React.useCallback(() => {
    clearTimer()
    start.current = null
    if (longPressed.current) {
      longPressed.current = false
      longPressEndedAt.current = performance.now()
      latest.current.onLongPressEnd?.()
    }
  }, [clearTimer])

  return React.useMemo<TouchPressHandlers>(
    () => ({
      onPointerDown(event) {
        if (event.pointerType === "mouse" || !event.isPrimary) return
        clearTimer()
        longPressed.current = false
        start.current = {
          x: event.clientX,
          y: event.clientY,
          id: event.pointerId,
        }
        const element = event.currentTarget
        timer.current = setTimeout(() => {
          timer.current = null
          longPressed.current = true
          latest.current.onLongPress?.(element)
        }, LONG_PRESS_DELAY)
      },
      onPointerMove(event) {
        const origin = start.current
        if (!origin || origin.id !== event.pointerId || longPressed.current) {
          return
        }
        if (
          Math.hypot(event.clientX - origin.x, event.clientY - origin.y) >
          MOVE_TOLERANCE
        ) {
          clearTimer()
          start.current = null
        }
      },
      onPointerUp(event) {
        const origin = start.current
        if (!origin || origin.id !== event.pointerId) return
        if (!longPressed.current && timer.current !== null) {
          latest.current.onTap?.(event)
        }
        finish()
      },
      onPointerCancel(event) {
        if (start.current?.id === event.pointerId) finish()
      },
      onClickCapture(event) {
        const swallow =
          longPressed.current ||
          performance.now() - longPressEndedAt.current < CLICK_SUPPRESS_WINDOW
        if (!swallow) return
        longPressEndedAt.current = 0
        event.preventDefault()
        event.stopPropagation()
      },
      onContextMenu(event) {
        if (longPressed.current || timer.current !== null) {
          event.preventDefault()
        }
      },
    }),
    [clearTimer, finish]
  )
}

/**
 * Chains the touch handlers in front of the matching handlers in `props`. The user handler is
 * skipped once a touch handler stops propagation (the click swallowed after a long press).
 */
export function withTouchPress<P extends Partial<TouchPressHandlers>>(
  touchProps: TouchPressHandlers,
  props: P
): P {
  const merged: Record<string, unknown> = { ...props }
  for (const key of Object.keys(touchProps) as (keyof TouchPressHandlers)[]) {
    const ours = touchProps[key] as ((event: React.SyntheticEvent) => void) | undefined
    const theirs = props[key] as ((event: React.SyntheticEvent) => void) | undefined
    merged[key] = (event: React.SyntheticEvent) => {
      ours?.(event)
      if (!event.isPropagationStopped()) theirs?.(event)
    }
  }
  return merged as P
}

/** Disables the iOS link callout / text selection a long press would trigger. */
export const touchPressTriggerClassName =
  "touch-manipulation [-webkit-touch-callout:none] select-none"
