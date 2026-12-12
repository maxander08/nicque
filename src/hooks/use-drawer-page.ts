import * as React from "react"

export interface DrawerPageEntry {
  /** Leaves the page: its own sub-level first, then the page itself. */
  back: () => void
  /** Closes the component that owns the page. */
  close: () => void
  /** Row that opened the page; gets the focus back. */
  trigger: HTMLElement | null
}

export interface DrawerPagesContextValue {
  /** Element inside the drawer that the pages are portaled into. */
  slot: HTMLElement | null
  /** Ids of the open pages, first to last; the last one is visible. */
  stack: readonly string[]
  add: (id: string, entry: DrawerPageEntry) => void
  remove: (id: string) => void
}

/**
 * Set by a bottom `<DrawerContent>`: a menu or popover opened inside it becomes
 * the next page of that drawer instead of a second drawer on top (iOS).
 * Surfaces that open above the drawer (Dialog, AlertDialog, Sheet) reset it to
 * `null`, so their own menus do not land in the drawer behind them.
 */
export const DrawerPagesContext =
  React.createContext<DrawerPagesContextValue | null>(null)

export interface UseDrawerPageOptions {
  /** Phone layout. Otherwise the component keeps its floating popup. */
  enabled: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Handles "Back" inside the page; return `true` when it did. */
  onBack?: () => boolean
}

export interface DrawerPageHandle {
  slot: HTMLElement | null
  /** Rendered: stays `true` until the drawer has switched to the previous page. */
  active: boolean
  /** The visible page. */
  current: boolean
  open: boolean
  /** Opens the page from its trigger. */
  show: (trigger: HTMLElement) => void
  back: () => void
  close: () => void
}

/**
 * Turns a popup component into a page of the bottom drawer it sits in. Returns
 * `null` outside of one; render the component's own popup then.
 */
export function useDrawerPage({
  enabled,
  open,
  onOpenChange,
  onBack,
}: UseDrawerPageOptions): DrawerPageHandle | null {
  const pages = React.useContext(DrawerPagesContext)
  const id = React.useId()
  const add = enabled ? pages?.add : undefined
  const remove = enabled ? pages?.remove : undefined
  const triggerRef = React.useRef<HTMLElement | null>(null)
  const latest = React.useRef({ onOpenChange, onBack })

  React.useLayoutEffect(() => {
    latest.current = { onOpenChange, onBack }
  })

  const close = React.useCallback(() => latest.current.onOpenChange(false), [])
  const back = React.useCallback(() => {
    if (!latest.current.onBack?.()) latest.current.onOpenChange(false)
  }, [])
  const show = React.useCallback((trigger: HTMLElement) => {
    triggerRef.current = trigger
    latest.current.onOpenChange(true)
  }, [])

  React.useLayoutEffect(() => {
    if (!add || !remove) return
    if (!open) {
      remove(id)
      return
    }
    const focused = document.activeElement
    add(id, {
      back,
      close,
      trigger:
        triggerRef.current ?? (focused instanceof HTMLElement ? focused : null),
    })
    triggerRef.current = null
  }, [add, back, close, id, open, remove])

  React.useLayoutEffect(() => () => remove?.(id), [id, remove])

  const inDrawer = enabled && pages !== null
  const slot = pages?.slot ?? null
  const active = pages?.stack.includes(id) ?? false
  const current = pages?.stack[pages.stack.length - 1] === id

  return React.useMemo(
    () =>
      inDrawer ? { slot, active, current, open, show, back, close } : null,
    [active, back, close, current, inDrawer, open, show, slot]
  )
}
