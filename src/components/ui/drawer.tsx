import * as React from "react"
import { createPortal } from "react-dom"
import { Button as ButtonPrimitive } from "@base-ui/react/button"
import { Drawer as DrawerPrimitive } from "@base-ui/react/drawer"
import { cn } from "cn"
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react"

import {
  DrawerPagesContext,
  type DrawerPageEntry,
  type DrawerPageHandle,
  type DrawerPagesContextValue,
} from "@/hooks/use-drawer-page"
import { useIsMobile } from "@/hooks/use-mobile"
import {
  LiquidOpaqueSurface,
  liquidOpaqueSurfaceProps,
  LiquidSurfaceBackdrop,
  OverGlass,
  useInheritedGlass,
} from "@/components/ui/liquid-surface"
import {
  LiquidGlassComponentConfig,
  LiquidGlassConfig,
  type LiquidGlassLocale,
  type LiquidGlassTextProps,
  useLiquidGlassPortalProps,
  useLiquidGlassTranslation,
  useLiquidReducedMotion,
} from "@/components/ui/liquid-glass-provider"

export interface DrawerMessages {
  /** Leads from a menu or popover opened inside the drawer to the page before it. */
  back: string
}

const DRAWER_MESSAGES: Record<LiquidGlassLocale, DrawerMessages> = {
  en: { back: "Back" },
  "zh-CN": { back: "返回" },
  "zh-TW": { back: "返回" },
  ja: { back: "戻る" },
  ko: { back: "뒤로" },
  es: { back: "Atrás" },
  fr: { back: "Retour" },
  de: { back: "Zurück" },
  pt: { back: "Voltar" },
  ru: { back: "Назад" },
  it: { back: "Indietro" },
  ar: { back: "رجوع" },
}

type DrawerContextProps = {
  hasSnapPoints: boolean
  modal: DrawerPrimitive.Root.Props["modal"]
  /** Open pages (menus and popovers shown inside the drawer), first to last. */
  pagesRef: React.RefObject<Map<string, DrawerPageEntry>>
  showSwipeHandle: boolean
  swipeDirection: NonNullable<DrawerPrimitive.Root.Props["swipeDirection"]>
}

const DrawerContext = React.createContext<DrawerContextProps | null>(null)

function useDrawer() {
  const context = React.useContext(DrawerContext)

  if (!context) {
    throw new Error("useDrawer must be used within a Drawer.")
  }

  return context
}

type DrawerRootProps = DrawerPrimitive.Root.Props & {
  showSwipeHandle?: boolean
}

function Drawer({
  locale,
  messages,
  ...props
}: DrawerRootProps & LiquidGlassTextProps<DrawerMessages>) {
  return (
    <LiquidGlassComponentConfig
      component="drawer"
      locale={locale}
      messages={messages}
    >
      <DrawerRoot {...props} />
    </LiquidGlassComponentConfig>
  )
}

function DrawerRoot({
  modal = true,
  showSwipeHandle = true,
  snapPoints,
  swipeDirection = "down",
  onOpenChange,
  onOpenChangeComplete,
  ...props
}: DrawerRootProps) {
  const hasSnapPoints = snapPoints != null && snapPoints.length > 0
  const pagesRef = React.useRef(new Map<string, DrawerPageEntry>())
  const contextValue = React.useMemo(
    () => ({ hasSnapPoints, modal, pagesRef, showSwipeHandle, swipeDirection }),
    [hasSnapPoints, modal, showSwipeHandle, swipeDirection]
  )

  const handleOpenChange: NonNullable<DrawerRootProps["onOpenChange"]> = (
    open,
    eventDetails
  ) => {
    const page = Array.from(pagesRef.current.values()).at(-1)
    if (
      !open &&
      page &&
      (eventDetails.reason === "escape-key" ||
        eventDetails.reason === "close-watcher")
    ) {
      // Escape and the Android back gesture leave the current page first
      eventDetails.cancel()
      if (eventDetails.isCanceled) {
        page.back()
        return
      }
    }
    onOpenChange?.(open, eventDetails)
  }

  return (
    <DrawerContext.Provider value={contextValue}>
      <DrawerPrimitive.Root
        data-slot="drawer"
        modal={modal}
        snapPoints={snapPoints}
        swipeDirection={swipeDirection}
        onOpenChange={handleOpenChange}
        onOpenChangeComplete={(open) => {
          // Once off screen, so the drawer does not change pages while it leaves
          if (!open) {
            for (const page of Array.from(pagesRef.current.values()).reverse()) {
              page.close()
            }
          }
          onOpenChangeComplete?.(open)
        }}
        {...props}
      />
    </DrawerContext.Provider>
  )
}

function DrawerTrigger({ ...props }: DrawerPrimitive.Trigger.Props) {
  return <DrawerPrimitive.Trigger data-slot="drawer-trigger" {...props} />
}

function DrawerPortal({ ...props }: DrawerPrimitive.Portal.Props) {
  const portalProps = useLiquidGlassPortalProps()
  return <DrawerPrimitive.Portal {...portalProps} data-slot="drawer-portal" {...props} />
}

function DrawerClose({ ...props }: DrawerPrimitive.Close.Props) {
  return <DrawerPrimitive.Close data-slot="drawer-close" {...props} />
}

function DrawerOverlay({
  className,
  ...props
}: DrawerPrimitive.Backdrop.Props) {
  const reduceMotion = useLiquidReducedMotion()
  return (
    <DrawerPrimitive.Backdrop
      data-slot="drawer-overlay"
      className={cn(
        "fixed inset-0 z-50 min-h-dvh bg-black/[0.03] opacity-[max(var(--drawer-overlay-min-opacity,0),calc(1-var(--drawer-swipe-progress)))] transition-opacity duration-450 ease-[cubic-bezier(0.32,0.72,0,1)] select-none data-ending-style:pointer-events-none data-ending-style:opacity-0 data-ending-style:duration-[calc(var(--drawer-swipe-strength)*400ms)] data-snap-points:[--drawer-overlay-min-opacity:0.5] data-starting-style:opacity-0 data-swiping:duration-0 dark:bg-black/12 supports-[-webkit-touch-callout:none]:absolute",
        // As long as the popup's own fade
        reduceMotion && "duration-200 data-ending-style:duration-200",
        className
      )}
      {...props}
    />
  )
}

function DrawerSwipeHandle({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="drawer-swipe-handle"
      aria-hidden="true"
      className={cn(
        "relative z-10 flex shrink-0 cursor-grab transition-opacity duration-200 group-data-nested-drawer-open/drawer-popup:opacity-0 group-data-nested-drawer-swiping/drawer-popup:opacity-100",
        "group-data-[swipe-axis=x]/drawer-popup:h-full group-data-[swipe-axis=x]/drawer-popup:w-4 group-data-[swipe-axis=x]/drawer-popup:items-center",
        "group-data-[swipe-axis=y]/drawer-popup:h-4 group-data-[swipe-axis=y]/drawer-popup:w-full group-data-[swipe-axis=y]/drawer-popup:justify-center",
        "group-data-[swipe-direction=down]/drawer-popup:items-end group-data-[swipe-direction=left]/drawer-popup:order-last group-data-[swipe-direction=left]/drawer-popup:justify-start group-data-[swipe-direction=right]/drawer-popup:justify-end group-data-[swipe-direction=up]/drawer-popup:order-last group-data-[swipe-direction=up]/drawer-popup:items-start",
        "after:block after:shrink-0 after:rounded-full after:bg-black/20 dark:after:bg-white/25",
        "group-data-[swipe-axis=x]/drawer-popup:after:h-10 group-data-[swipe-axis=x]/drawer-popup:after:w-[5px]",
        "group-data-[swipe-axis=y]/drawer-popup:after:h-[5px] group-data-[swipe-axis=y]/drawer-popup:after:w-9",
        "active:cursor-grabbing",
        className
      )}
      {...props}
    />
  )
}

export interface DrawerContentProps extends DrawerPrimitive.Popup.Props {
  /**
   * Custom backdrop node (used internally by composite components like Dialog / Select).
   * When omitted, renders a default `<LiquidSurfaceBackdrop />` (opaque when `glass={false}`).
   */
  backdrop?: React.ReactNode
  /**
   * Apple 27 Liquid Glass surface. `false` renders the same surface opaque
   * (Tinted-end colors at 100% opacity, no refraction).
   * @default true
   */
  glass?: boolean
}

function DrawerContent(props: React.ComponentProps<typeof DrawerContentImpl>) {
  // The component's own settings reach everything it renders (parts, children, overlays)
  return (
    <LiquidGlassConfig
      glass={props.glass}
    >
      <DrawerContentImpl {...props} />
    </LiquidGlassConfig>
  )
}

function DrawerContentImpl({
  className,
  children,
  backdrop,
  glass: glassProp,
  ...props
}: DrawerContentProps) {
  const glass = useInheritedGlass(glassProp)
  const reduceMotion = useLiquidReducedMotion()
  const { hasSnapPoints, modal, showSwipeHandle, swipeDirection } = useDrawer()
  const swipeAxis =
    swipeDirection === "down" || swipeDirection === "up" ? "y" : "x"

  const resolvedBackdrop =
    backdrop !== undefined ? (
      backdrop
    ) : (
      <LiquidSurfaceBackdrop
        size="medium"
        radius={swipeAxis === "y" ? 32 : 28}
        bezel={24}
        openBottom={swipeDirection === "down"}
      />
    )

  return (
    <DrawerPortal data-slot="drawer-portal">
      {modal === true && (
        <DrawerOverlay data-snap-points={hasSnapPoints ? "" : undefined} />
      )}
      <DrawerPrimitive.Viewport
        data-slot="drawer-viewport"
        data-modal={modal}
        className="pointer-events-none fixed inset-0 z-50 select-none data-[modal=true]:pointer-events-auto"
      >
        <DrawerPrimitive.Popup
          data-slot="drawer-popup"
          data-swipe-axis={swipeAxis}
          data-snap-points={hasSnapPoints ? "" : undefined}
          data-glass={glass ? "true" : "false"}
          className={cn(
            // Base
            "group/drawer-popup pointer-events-auto fixed isolate z-50 m-(--drawer-inset,0px) flex h-(--drawer-content-height) max-h-(--drawer-content-max-height,none) min-h-0 w-(--drawer-content-width,auto) transform-[translate3d(var(--translate-x,0px),var(--translate-y,0px),0)_scale(var(--stack-scale))] flex-col text-sm ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform outline-none select-none [interpolate-size:allow-keywords]",
            // Apple 27 Liquid Glass surface (`glass={false}`: the same surface, opaque)
            [
                  "[--drawer-inset:0px] [--drawer-bleed-background:transparent]",
                  "border-0 bg-transparent text-neutral-900 dark:text-white",
                  "data-[swipe-direction=down]:rounded-t-[32px] data-[swipe-direction=down]:rounded-b-none",
                  "data-[swipe-direction=up]:rounded-b-[32px] data-[swipe-direction=up]:rounded-t-none",
                  "data-[swipe-direction=left]:rounded-r-[28px] data-[swipe-direction=left]:rounded-l-none",
                  "data-[swipe-direction=right]:rounded-l-[28px] data-[swipe-direction=right]:rounded-r-none",
                  "shadow-[0_-16px_48px_-12px_rgba(0,0,0,0.22),0_0_0_0.5px_rgba(0,0,0,0.08),inset_0_1px_0_rgba(255,255,255,0.92)]",
                  "dark:shadow-[0_-20px_56px_-12px_rgba(0,0,0,0.68),0_0_0_0.5px_rgba(255,255,255,0.16),inset_0_1px_0_rgba(255,255,255,0.22)]",
                  "after:hidden",
            ],
            // Nested
            "data-nested-drawer-open:overflow-hidden data-nested-drawer-open:brightness-95",
            // Sizing: as tall as the content, up to 90% of the screen (then the content scrolls)
            "[--drawer-content-height:var(--drawer-height,auto)] data-[swipe-axis=x]:[--drawer-content-width:82%] data-[swipe-axis=y]:[--drawer-content-max-height:90dvh] data-[swipe-axis=y]:data-snap-points:[--drawer-content-height:100dvh] data-[swipe-axis=x]:sm:[--drawer-content-width:24rem]",
            // Stack
            "[--bleed:3rem] [--peek:1rem] [--stack-height:var(--drawer-frontmost-height,var(--drawer-height,0px))] [--stack-peek-offset:max(0px,calc((var(--nested-drawers)-var(--stack-progress))*var(--peek)))] [--stack-progress:clamp(0,var(--drawer-swipe-progress),1)] [--stack-scale-base:max(0,calc(1-(var(--nested-drawers)*var(--stack-step))))] [--stack-scale:clamp(0,calc(var(--stack-scale-base)+(var(--stack-step)*var(--stack-progress))),1)] [--stack-shrink:calc(1-var(--stack-scale))] [--stack-step:0.05]",
            // Transitions
            reduceMotion
              ? [
                  "transition-opacity duration-200 data-starting-style:opacity-0 data-ending-style:opacity-0",
                  // A drawer swiped away keeps following the finger
                  "data-ending-style:data-swipe-dismiss:transform-(--closed-transform) data-ending-style:data-swipe-dismiss:opacity-[0.9999] data-ending-style:data-swipe-dismiss:transition-[transform,opacity] data-ending-style:data-swipe-dismiss:duration-[calc(var(--drawer-swipe-strength)*400ms)]",
                ]
              : [
                  "transition-[transform,height,opacity,filter] duration-450",
                  "data-ending-style:transform-(--closed-transform) data-ending-style:opacity-[0.9999] data-ending-style:duration-[calc(var(--drawer-swipe-strength)*400ms)] data-nested-drawer-swiping:duration-0 data-ending-style:data-nested-drawer-swiping:duration-[calc(var(--drawer-swipe-strength)*400ms)] data-starting-style:transform-(--closed-transform) data-swiping:duration-0 data-ending-style:data-swiping:duration-[calc(var(--drawer-swipe-strength)*400ms)]",
                ],
            // Axis: y
            "data-[swipe-axis=y]:inset-x-0 data-[swipe-axis=y]:data-nested-drawer-open:h-(--stack-height)",
            // Axis: x
            "data-[swipe-axis=x]:inset-y-0 data-[swipe-axis=x]:flex-row",
            // Direction: down
            "data-[swipe-direction=down]:bottom-0 data-[swipe-direction=down]:origin-bottom data-[swipe-direction=down]:[--closed-transform:translate3d(0,calc(100%+var(--drawer-inset,0px)+2px),0)] data-[swipe-direction=down]:[--translate-y:calc(var(--drawer-snap-point-offset,0px)+var(--drawer-swipe-movement-y)-var(--stack-peek-offset)-(var(--stack-shrink)*var(--stack-height)))]",
            // Direction: up
            "data-[swipe-direction=up]:top-0 data-[swipe-direction=up]:origin-top data-[swipe-direction=up]:[--closed-transform:translate3d(0,calc(-100%-var(--drawer-inset,0px)-2px),0)] data-[swipe-direction=up]:[--translate-y:calc(var(--drawer-snap-point-offset,0px)+var(--drawer-swipe-movement-y)+var(--stack-peek-offset)+(var(--stack-shrink)*var(--stack-height)))]",
            // Direction: left
            "data-[swipe-direction=left]:left-0 data-[swipe-direction=left]:origin-left data-[swipe-direction=left]:[--closed-transform:translate3d(calc(-100%-var(--drawer-inset,0px)-2px),0,0)] data-[swipe-direction=left]:[--translate-x:calc(var(--drawer-swipe-movement-x)+var(--stack-peek-offset)+(var(--stack-shrink)*100%))]",
            // Direction: right
            "data-[swipe-direction=right]:right-0 data-[swipe-direction=right]:origin-right data-[swipe-direction=right]:[--closed-transform:translate3d(calc(100%+var(--drawer-inset,0px)+2px),0,0)] data-[swipe-direction=right]:[--translate-x:calc(var(--drawer-swipe-movement-x)-var(--stack-peek-offset)-(var(--stack-shrink)*100%))]",
            className
          )}
          {...liquidOpaqueSurfaceProps(!glass)}
          {...props}
        >
          <LiquidOpaqueSurface enabled={!glass}>
          {resolvedBackdrop}
          {showSwipeHandle && <DrawerSwipeHandle />}
          <DrawerPages enabled={swipeDirection === "down"}>
            <OverGlass enabled={Boolean(resolvedBackdrop)} opaque={!glass}>{children}</OverGlass>
          </DrawerPages>
          </LiquidOpaqueSurface>
        </DrawerPrimitive.Popup>
      </DrawerPrimitive.Viewport>
    </DrawerPortal>
  )
}
/* -------------------------------------------------------------------------- */
/* Pages                                                                      */
/* -------------------------------------------------------------------------- */

const PAGE_TIMING: KeyframeAnimationOptions = {
  duration: 380,
  easing: "cubic-bezier(0.32,0.72,0,1)",
}

/**
 * Moves the drawer from its previous height to the current one with `translate`
 * only. Animating `height` would rebuild the glass refraction on every frame.
 */
function animateDrawerHeight(popup: HTMLElement, from: number) {
  const delta = popup.offsetHeight - from
  if (!from || Math.abs(delta) < 1) return
  if (delta > 0) {
    popup.animate({ translate: [`0 ${delta}px`, "0 0"] }, PAGE_TIMING)
    return
  }
  // Shorter page: keep the height while it slides down, then drop the rest off screen
  // (without the popup's own `height` transition)
  popup.style.transitionProperty = "transform, opacity, filter"
  popup.style.height = `${from}px`
  const animation = popup.animate(
    { translate: ["0 0", `0 ${-delta}px`] },
    { ...PAGE_TIMING, fill: "forwards" }
  )
  const settle = () => {
    popup.style.height = ""
    void popup.offsetHeight
    popup.style.transitionProperty = ""
    animation.cancel()
  }
  animation.onfinish = settle
  return settle
}

/** What `getSnapshotBeforeUpdate` keeps of the page that is about to leave. */
interface LeavingPage {
  height: number
  ghosts: HTMLElement[]
  scrolls: [element: Element, top: number, left: number][]
}

const runningPush = new WeakMap<HTMLElement, () => void>()

/** Elements of the visible page: the drawer's own content or an opened page. */
function getPageElements(parent: HTMLElement): HTMLElement[] {
  return Array.from(parent.children).flatMap((child) => {
    if (
      !(child instanceof HTMLElement) ||
      child.hasAttribute("data-drawer-ghost") ||
      child.getClientRects().length === 0
    ) {
      return []
    }
    return child.dataset.slot === "drawer-pages"
      ? getPageElements(child)
      : [child]
  })
}

/**
 * Copies the visible page, which is hidden or unmounted by the time it should
 * slide out. The copies are inert and never submit or load anything.
 */
function copyPage(content: HTMLElement): LeavingPage {
  runningPush.get(content)?.()
  const scrolls: LeavingPage["scrolls"] = []
  const ghosts = getPageElements(content).map((element) => {
    const ghost = element.cloneNode(true) as HTMLElement
    const originals = [element, ...element.querySelectorAll("*")]
    const copies = [ghost, ...ghost.querySelectorAll("*")]
    copies.forEach((copy, index) => {
      const { scrollTop, scrollLeft } = originals[index]
      if (scrollTop || scrollLeft) scrolls.push([copy, scrollTop, scrollLeft])
      copy.removeAttribute("name")
      if (copy.matches("iframe, video, audio")) copy.removeAttribute("src")
    })
    ghost.setAttribute("data-drawer-ghost", "")
    ghost.setAttribute("aria-hidden", "true")
    ghost.inert = true
    const style = {
      display: getComputedStyle(element).display,
      position: "absolute",
      inset: "auto",
      top: `${element.offsetTop}px`,
      left: `${element.offsetLeft}px`,
      width: `${element.offsetWidth}px`,
      height: `${element.offsetHeight}px`,
      "max-width": "none",
      "max-height": "none",
      margin: "0",
    }
    for (const [property, value] of Object.entries(style)) {
      ghost.style.setProperty(property, value, "important")
    }
    return ghost
  })
  const popup = content.closest<HTMLElement>("[data-swipe-axis]")
  return { height: popup?.offsetHeight ?? 0, ghosts, scrolls }
}

/**
 * iOS navigation push: the new page slides in from the trailing edge and moves
 * the old one out; going back reverses it. They travel side by side, since
 * overlapping pages would show through each other on glass.
 */
function pushPage(
  content: HTMLElement,
  { height, ghosts, scrolls }: LeavingPage,
  forward: boolean
) {
  const entering = getPageElements(content)
  const popup = content.closest<HTMLElement>("[data-swipe-axis]")
  const inline = getComputedStyle(content).direction === "rtl" ? -1 : 1
  const width = content.clientWidth * inline
  const trailing = { translate: `${width}px 0` }
  const leading = { translate: `${-width}px 0` }
  const center = { translate: "0 0" }

  content.append(...ghosts)
  for (const [element, top, left] of scrolls) {
    element.scrollTo({ top, left, behavior: "instant" })
  }

  const animations = [
    ...entering.map((element) =>
      element.animate([forward ? trailing : leading, center], PAGE_TIMING)
    ),
    ...ghosts.map((ghost) =>
      ghost.animate([center, forward ? leading : trailing], {
        ...PAGE_TIMING,
        fill: "forwards",
      })
    ),
  ]
  const settleHeight = popup ? animateDrawerHeight(popup, height) : undefined
  const stop = () => {
    runningPush.delete(content)
    for (const animation of animations) animation.cancel()
    for (const ghost of ghosts) ghost.remove()
    settleHeight?.()
  }
  runningPush.set(content, stop)
  const last = animations.at(-1)
  if (last) last.onfinish = stop
  else stop()
}

interface DrawerPushProps {
  /** Grows when a page opens, shrinks on the way back. */
  depth: number
  /** The drawer's content or anything in it. */
  within: React.RefObject<HTMLElement | null>
}

// A class for `getSnapshotBeforeUpdate`: the only moment the old page is still there
class DrawerPushTransition extends React.Component<
  DrawerPushProps & { disabled: boolean }
> {
  getContent() {
    return (
      this.props.within.current?.closest<HTMLElement>(
        "[data-slot=drawer-content]"
      ) ?? null
    )
  }

  getSnapshotBeforeUpdate(previous: DrawerPushProps): LeavingPage | null {
    const content = this.getContent()
    return content && !this.props.disabled && previous.depth !== this.props.depth
      ? copyPage(content)
      : null
  }

  componentDidUpdate(
    previous: DrawerPushProps,
    _state: unknown,
    leaving: LeavingPage | null
  ) {
    const content = this.getContent()
    if (content && leaving) {
      pushPage(content, leaving, this.props.depth > previous.depth)
    }
  }

  render() {
    return null
  }
}

/** Slides between the pages or levels of a bottom drawer when `depth` changes. */
function DrawerPush(props: DrawerPushProps) {
  return <DrawerPushTransition {...props} disabled={useLiquidReducedMotion()} />
}

/**
 * Content of the drawer plus the pages opened in it (see `useDrawerPage`). The
 * content stays mounted behind a page, so it keeps its state and scroll position.
 */
function DrawerPages({
  enabled,
  children,
}: {
  enabled: boolean
  children?: React.ReactNode
}) {
  const { pagesRef } = useDrawer()
  const contentRef = React.useRef<HTMLDivElement>(null)
  const [slot, setSlot] = React.useState<HTMLElement | null>(null)
  const [stack, setStack] = React.useState<readonly string[]>([])
  const shownDepth = React.useRef(0)
  const returnFocus = React.useRef<HTMLElement | null>(null)
  const cancelFocus = React.useRef<(() => void) | undefined>(undefined)

  const value = React.useMemo<Omit<DrawerPagesContextValue, "slot" | "stack">>(
    () => ({
      add(id, entry) {
        pagesRef.current.set(id, entry)
        setStack((prev) => (prev.includes(id) ? prev : [...prev, id]))
      },
      remove(id) {
        const entry = pagesRef.current.get(id)
        if (!entry) return
        returnFocus.current = entry.trigger
        pagesRef.current.delete(id)
        setStack((prev) => prev.filter((item) => item !== id))
      },
    }),
    [pagesRef]
  )

  React.useLayoutEffect(() => {
    const content = contentRef.current
    const depth = shownDepth.current
    if (!content || depth === stack.length) return
    shownDepth.current = stack.length

    const forward = stack.length > depth
    const page = getPageElements(content)[0]

    // A search field only where that does not bring up an on-screen keyboard
    const search = window.matchMedia("(pointer: fine)").matches
      ? page?.querySelector<HTMLElement>("[data-page-search]")
      : null
    const moveFocus = () => {
      const targets = forward
        ? [
            search,
            ...Array.from(
              page?.querySelectorAll<HTMLElement>("[data-slot=drawer-back]") ?? []
            ),
          ]
        : [returnFocus.current]
      const target = targets.find((element) => element?.getClientRects().length)
      if (target !== document.activeElement) target?.focus({ preventScroll: true })
    }
    moveFocus()
    // Again: a `PopoverHeader` replaces the navigation bar right after mounting
    cancelFocus.current?.()
    const focusFrame = requestAnimationFrame(moveFocus)
    cancelFocus.current = () => cancelAnimationFrame(focusFrame)
  }, [stack])

  const contextValue = React.useMemo(
    () => (enabled ? { ...value, slot, stack } : null),
    [enabled, slot, stack, value]
  )

  return (
    <DrawerPagesContext.Provider value={contextValue}>
      <DrawerPageContext.Provider value={null}>
        <DrawerPrimitive.Content
          ref={contentRef}
          data-slot="drawer-content"
          data-page-open={stack.length > 0 ? "" : undefined}
          className={cn(
            "flex min-h-0 flex-1 flex-col overflow-hidden overscroll-contain rounded-[inherit] transition-opacity duration-300 ease-[cubic-bezier(0.45,1.005,0,1.005)] select-text group-data-nested-drawer-open/drawer-popup:opacity-0 group-data-nested-drawer-swiping/drawer-popup:opacity-100 group-data-swiping/drawer-popup:select-none",
            "data-page-open:[&>:not([data-slot=drawer-pages])]:hidden!"
          )}
        >
          {children}
          <DrawerPush depth={stack.length} within={contentRef} />
          {enabled ? (
            <div
              ref={setSlot}
              data-slot="drawer-pages"
              className={stack.length > 0 ? "flex min-h-0 flex-1 flex-col" : "hidden"}
            />
          ) : null}
        </DrawerPrimitive.Content>
      </DrawerPageContext.Provider>
    </DrawerPagesContext.Provider>
  )
}

interface DrawerPageContextValue {
  titleId: string
  /** Replaces the page's own navigation bar (`PopoverHeader`). */
  barSlot: HTMLElement | null
  back: () => void
}

const DrawerPageContext = React.createContext<DrawerPageContextValue | null>(null)

/** The drawer page this component is rendered in, if any. */
function useDrawerPageContext() {
  return React.useContext(DrawerPageContext)
}

export interface DrawerPageProps
  extends Omit<React.ComponentProps<"div">, "title"> {
  /** From `useDrawerPage()`. */
  page: DrawerPageHandle
  title?: React.ReactNode
}

/** One page of a bottom drawer: navigation bar ("Back" and title) and content. */
function DrawerPage({ page, title, className, children, ...props }: DrawerPageProps) {
  const portalProps = useLiquidGlassPortalProps()
  const titleId = React.useId()
  const [barSlot, setBarSlot] = React.useState<HTMLElement | null>(null)
  const { back } = page
  const contextValue = React.useMemo(
    () => ({ titleId, barSlot, back }),
    [back, barSlot, titleId]
  )

  if (!page.active || !page.slot) return null

  return createPortal(
    <DrawerPageContext.Provider value={contextValue}>
      <div
        role="group"
        aria-labelledby={titleId}
        data-slot="drawer-page"
        className={cn(
          "flex min-h-0 flex-1 flex-col",
          className,
          !page.current && "hidden"
        )}
        {...portalProps}
        {...props}
      >
        <div ref={setBarSlot} className="peer/bar shrink-0 empty:hidden" />
        <DrawerPageHeader className="peer-[:not(:empty)]/bar:hidden">
          {title ? <DrawerTitle className="truncate">{title}</DrawerTitle> : null}
        </DrawerPageHeader>
        {children}
      </div>
    </DrawerPageContext.Provider>,
    page.slot
  )
}

/** `ref` of a list in a drawer: opens it with the selected row in the middle. */
function scrollToSelected(list: HTMLElement | null) {
  const row = list?.querySelector<HTMLElement>('[aria-selected="true"]')
  if (!list || !row) return
  // Not `scrollIntoView`: it would also scroll the drawer and the page behind it
  const offset =
    row.getBoundingClientRect().top - list.getBoundingClientRect().top
  list.scrollTop += offset - (list.clientHeight - row.offsetHeight) / 2
}

/** Navigation bar of a page: "Back" unless `leading` replaces it. */
function DrawerPageHeader({ leading, className, ...props }: DrawerHeaderProps) {
  return (
    <DrawerHeader
      leading={leading ?? <DrawerBackButton />}
      className={cn("px-4 pt-2.5 pb-2", className)}
      {...props}
    />
  )
}

function DrawerBackButton() {
  const page = useDrawerPageContext()
  const t = useLiquidGlassTranslation("drawer", DRAWER_MESSAGES)
  return (
    <button
      type="button"
      data-slot="drawer-back"
      onClick={page?.back}
      className="relative inline-flex h-8 w-fit shrink-0 cursor-pointer items-center gap-0.5 rounded-full pe-2 ps-0.5 text-[15px] leading-none font-medium text-(--liquid-blue) transition-opacity outline-none after:absolute after:-inset-2 focus-visible:ring-3 focus-visible:ring-(--liquid-blue)/40 active:opacity-60"
    >
      <ChevronLeftIcon
        aria-hidden="true"
        className="-ms-0.5 size-[18px] shrink-0 stroke-[2.25] rtl:rotate-180"
      />
      <span>{t.back}</span>
    </button>
  )
}

/**
 * Arrow of a trigger: `children` (↓, ↕), or "›" in a bottom drawer on phones,
 * where the menu or picker opens as the next page.
 */
function DrawerPageChevron({ children }: { children: React.ReactNode }) {
  const isMobile = useIsMobile()
  const pages = React.useContext(DrawerPagesContext)
  return isMobile && pages ? (
    <ChevronRightIcon
      aria-hidden="true"
      className="pointer-events-none size-4 shrink-0 text-muted-foreground/80 rtl:rotate-180"
    />
  ) : (
    children
  )
}

/** Trigger of a component that opens as a drawer page. */
function DrawerPageTrigger({
  page,
  onClick,
  ...props
}: ButtonPrimitive.Props & { page: DrawerPageHandle }) {
  return (
    <ButtonPrimitive
      aria-haspopup="dialog"
      aria-expanded={page.open}
      data-popup-open={page.open ? "" : undefined}
      onClick={(event) => {
        onClick?.(event)
        if (!event.defaultPrevented) page.show(event.currentTarget)
      }}
      {...props}
    />
  )
}

function isDrawerTitleNode(node: React.ReactNode): boolean {
  if (!React.isValidElement(node)) return false
  const type = node.type as { displayName?: string; name?: string } | string
  if (type === DrawerTitle) return true
  if (typeof type === "function" || typeof type === "object") {
    const name = type?.displayName ?? type?.name
    if (name && /Title$/.test(name)) return true
  }
  return false
}

export interface DrawerHeaderProps extends React.ComponentProps<"div"> {
  /**
   * Optional action rendered to the left of the title, vertically aligned on the same midline.
   * When `leading` or `trailing` is provided, the title bar uses a symmetric 3-column grid so the title stays horizontally centered.
   */
  leading?: React.ReactNode
  /**
   * Optional action rendered to the right of the title, vertically aligned on the same midline.
   */
  trailing?: React.ReactNode
}

function DrawerHeader({
  className,
  leading,
  trailing,
  children,
  ...props
}: DrawerHeaderProps) {
  const hasActionSlots = leading !== undefined || trailing !== undefined

  if (hasActionSlots) {
    const childArray = React.Children.toArray(children)
    const explicitTitles = childArray.filter(isDrawerTitleNode)
    const titleNodes =
      explicitTitles.length > 0 ? explicitTitles : childArray.slice(0, 1)
    const restNodes =
      explicitTitles.length > 0
        ? childArray.filter((child) => !isDrawerTitleNode(child))
        : childArray.slice(1)

    return (
      <div
        data-slot="drawer-header"
        className={cn(
          "flex w-full shrink-0 flex-col gap-1 px-5 pt-3 pb-2 group-data-[swipe-axis=y]/drawer-popup:items-center group-data-[swipe-axis=y]/drawer-popup:text-center",
          className
        )}
        {...props}
      >
        <div
          data-slot="drawer-header-bar"
          className="grid min-h-8 w-full grid-cols-[minmax(4.5rem,1fr)_minmax(0,auto)_minmax(4.5rem,1fr)] items-center gap-2"
        >
          <div className="flex min-w-0 items-center justify-start">
            {leading}
          </div>
          <div className="flex min-w-0 items-center justify-center text-center">
            {titleNodes}
          </div>
          <div className="flex min-w-0 items-center justify-end">
            {trailing}
          </div>
        </div>
        {restNodes.length > 0 ? (
          <div className="flex w-full flex-col gap-1 group-data-[swipe-axis=y]/drawer-popup:items-center group-data-[swipe-axis=y]/drawer-popup:text-center">
            {restNodes}
          </div>
        ) : null}
      </div>
    )
  }

  return (
    <div
      data-slot="drawer-header"
      className={cn(
        "flex w-full shrink-0 flex-col gap-1 px-5 pt-4 pb-2 group-data-[swipe-axis=y]/drawer-popup:items-center group-data-[swipe-axis=y]/drawer-popup:text-center",
        className
      )}
      {...props}
    >
      {children}
    </div>
  )
}

function DrawerFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="drawer-footer"
      className={cn(
        "mt-auto flex shrink-0 flex-col gap-2.5 px-5 pt-2 pb-[max(1.25rem,env(safe-area-inset-bottom))]",
        className
      )}
      {...props}
    />
  )
}

function DrawerTitle({ className, ...props }: DrawerPrimitive.Title.Props) {
  const page = useDrawerPageContext()
  const titleClassName = cn(
    "m-0 font-heading text-[17px] leading-[1.25] font-semibold tracking-[-0.015em] text-foreground md:text-[16px]",
    className
  )

  // Titles the page; the drawer itself keeps the name from its own title
  if (page) {
    return (
      <h2
        id={page.titleId}
        data-slot="drawer-title"
        {...(props as React.ComponentProps<"h2">)}
        className={titleClassName}
      />
    )
  }

  return (
    <DrawerPrimitive.Title
      data-slot="drawer-title"
      className={titleClassName}
      {...props}
    />
  )
}
DrawerTitle.displayName = "DrawerTitle"

function DrawerDescription({
  className,
  ...props
}: DrawerPrimitive.Description.Props) {
  const page = useDrawerPageContext()
  const descriptionClassName = cn(
    "text-[14px] leading-relaxed text-balance text-muted-foreground md:text-[13px]",
    className
  )

  if (page) {
    return (
      <p
        data-slot="drawer-description"
        {...(props as React.ComponentProps<"p">)}
        className={descriptionClassName}
      />
    )
  }

  return (
    <DrawerPrimitive.Description
      data-slot="drawer-description"
      className={descriptionClassName}
      {...props}
    />
  )
}

export {
  Drawer,
  DrawerPortal,
  DrawerOverlay,
  DrawerSwipeHandle,
  DrawerTrigger,
  DrawerClose,
  DrawerContent,
  DrawerHeader,
  DrawerFooter,
  DrawerTitle,
  DrawerDescription,
  DrawerPage,
  DrawerPageChevron,
  DrawerPageHeader,
  DrawerPageTrigger,
  DrawerPush,
  scrollToSelected,
  useDrawerPageContext,
}
