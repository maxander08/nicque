import * as React from "react"

const isVisible = (element: HTMLElement) => element.getClientRects().length > 0

/**
 * Phone menus show a submenu in place of its parent, which hides the focused
 * row. Moves the focus to "Back" on the way in and to the row that opened the
 * submenu (`data-submenu={id}`) on the way out.
 */
export function useSubmenuFocus(
  menuRef: React.RefObject<HTMLElement | null>,
  stack: readonly { id: string }[]
) {
  const previous = React.useRef(stack)

  React.useLayoutEffect(() => {
    const before = previous.current
    previous.current = stack
    const menu = menuRef.current
    if (!menu || before.length === stack.length) return

    const selector =
      stack.length > before.length
        ? "[data-slot=drawer-back]"
        : `[data-submenu="${CSS.escape(before[before.length - 1].id)}"]`
    // The title bar with "Back" sits next to the menu
    const candidates = menu.parentElement?.querySelectorAll<HTMLElement>(selector)
    Array.from(candidates ?? [])
      .find(isVisible)
      ?.focus({ preventScroll: true })
  }, [menuRef, stack])
}
