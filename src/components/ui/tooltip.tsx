"use client"

import * as React from "react"
import { Tooltip as TooltipPrimitive } from "@base-ui/react/tooltip"
import { cn } from "cn"

import {
  touchPressTriggerClassName,
  useTouchPress,
  withTouchPress,
} from "@/hooks/use-touch-press"

import {
  LiquidOpaqueSurface,
  liquidOpaqueSurfaceProps,
  LiquidSurfaceBackdrop,
  OverGlass,
  useInheritedGlass,
} from "@/components/ui/liquid-surface"
import {
  LiquidGlassConfig,
  useLiquidGlassPortalProps,
  useLiquidReducedMotion,
} from "@/components/ui/liquid-glass-provider"

function TooltipProvider({
  delay = 250,
  ...props
}: TooltipPrimitive.Provider.Props) {
  return (
    <TooltipPrimitive.Provider
      data-slot="tooltip-provider"
      delay={delay}
      {...props}
    />
  )
}

type TooltipHandle = ReturnType<typeof TooltipPrimitive.createHandle>

/** Handle shared by the root and its triggers so a touch long press can show the tooltip. */
const TooltipHandleContext = React.createContext<TooltipHandle | null>(null)

/** How long a tooltip revealed by a long press stays up after the finger lifts. */
const TOUCH_TOOLTIP_LINGER = 1500

function Tooltip({ handle: handleProp, ...props }: TooltipPrimitive.Root.Props) {
  const [ownHandle] = React.useState(() => TooltipPrimitive.createHandle())
  const handle = (handleProp as TooltipHandle | undefined) ?? ownHandle
  return (
    <TooltipHandleContext.Provider value={handle}>
      <TooltipPrimitive.Root data-slot="tooltip" handle={handle} {...props} />
    </TooltipHandleContext.Provider>
  )
}

/**
 * Hover / keyboard focus shows the tooltip with a mouse (macOS). Touch screens have no hover, so
 * with a finger (iOS) a tap keeps running the trigger's own action, and a long press reveals the
 * tooltip (without firing that action), which hides again shortly after the finger lifts.
 */
function TooltipTrigger({
  handle: handleProp,
  id: idProp,
  className,
  ...props
}: TooltipPrimitive.Trigger.Props) {
  const contextHandle = React.useContext(TooltipHandleContext)
  const handle = (handleProp as TooltipHandle | undefined) ?? contextHandle ?? undefined
  const generatedId = React.useId()
  const id = idProp ?? generatedId
  const lingerTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null)

  const clearLinger = React.useCallback(() => {
    if (lingerTimer.current !== null) {
      clearTimeout(lingerTimer.current)
      lingerTimer.current = null
    }
  }, [])
  React.useEffect(() => clearLinger, [clearLinger])

  const touchProps = useTouchPress({
    onLongPress() {
      clearLinger()
      handle?.open(id)
    },
    onLongPressEnd() {
      clearLinger()
      lingerTimer.current = setTimeout(() => {
        lingerTimer.current = null
        handle?.close()
      }, TOUCH_TOOLTIP_LINGER)
    },
  })

  return (
    <TooltipPrimitive.Trigger
      data-slot="tooltip-trigger"
      id={id}
      handle={handle}
      className={
        typeof className === "function"
          ? (state) => cn(touchPressTriggerClassName, className(state))
          : cn(touchPressTriggerClassName, className)
      }
      {...withTouchPress(touchProps, props)}
    />
  )
}

export interface TooltipContentProps
  extends TooltipPrimitive.Popup.Props,
    Pick<
      TooltipPrimitive.Positioner.Props,
      "align" | "alignOffset" | "side" | "sideOffset"
    > {
  /**
   * Enable Apple 27 Liquid Glass optical refraction backdrop.
   * @default true
   */
  glass?: boolean
  /**
   * Render a subtle directional pointer arrow (disabled by default to match macOS 27 floating pills).
   * @default false
   */
  showArrow?: boolean
}

function TooltipContent(props: React.ComponentProps<typeof TooltipContentImpl>) {
  // The component's own settings reach everything it renders (parts, children, overlays)
  return (
    <LiquidGlassConfig
      glass={props.glass}
    >
      <TooltipContentImpl {...props} />
    </LiquidGlassConfig>
  )
}

function TooltipContentImpl({
  className,
  side = "top",
  sideOffset = 7,
  align = "center",
  alignOffset = 0,
  glass: glassProp,
  showArrow = false,
  children,
  ...props
}: TooltipContentProps) {
  const reduceMotion = useLiquidReducedMotion()
  const portalProps = useLiquidGlassPortalProps()
  const glass = useInheritedGlass(glassProp)
  return (
    <TooltipPrimitive.Portal {...portalProps}>
      <TooltipPrimitive.Positioner
        align={align}
        alignOffset={alignOffset}
        side={side}
        sideOffset={sideOffset}
        className="isolate z-50 outline-none"
      >
        <TooltipPrimitive.Popup
          data-slot="tooltip-content"
          data-glass={glass ? "true" : "false"}
          {...liquidOpaqueSurfaceProps(!glass)}
          className={cn(
            "relative isolate z-50 inline-flex w-fit max-w-xs origin-(--transform-origin) items-center gap-1.5 rounded-[11px] px-2.5 py-1.5 text-[12px] leading-snug font-medium outline-none",
            "has-data-[slot=kbd]:pe-1.5 **:data-[slot=kbd]:relative **:data-[slot=kbd]:isolate **:data-[slot=kbd]:z-10 **:data-[slot=kbd]:rounded-[5px]",
            [
                  "bg-transparent text-neutral-900 dark:text-white",
                  "**:data-[slot=kbd]:bg-black/[0.08] **:data-[slot=kbd]:text-foreground/80 dark:**:data-[slot=kbd]:bg-white/[0.14] dark:**:data-[slot=kbd]:text-white/85",
                  "shadow-[0_10px_28px_-6px_rgba(0,0,0,0.2),0_2px_8px_-2px_rgba(0,0,0,0.08),0_0_0_0.5px_rgba(0,0,0,0.08),inset_0_1px_0_rgba(255,255,255,0.9),inset_0_-0.5px_0_rgba(255,255,255,0.3)]",
                  "dark:shadow-[0_12px_32px_-6px_rgba(0,0,0,0.62),0_0_0_0.5px_rgba(255,255,255,0.16),inset_0_1px_0_rgba(255,255,255,0.22)]",
                ],
            "duration-160 ease-[cubic-bezier(0.22,1,0.36,1)] data-starting-style:opacity-0 data-ending-style:opacity-0",
            reduceMotion
              ? "transition-opacity"
              : "transition-[transform,opacity] data-starting-style:scale-[0.94] data-ending-style:scale-[0.96]",
            className
          )}
          {...props}
        >
          <LiquidOpaqueSurface enabled={!glass}>
            <LiquidSurfaceBackdrop radius={11} bezel={10} refraction={0.75} size="menu" />
          </LiquidOpaqueSurface>
          <OverGlass opaque={!glass}>{children}</OverGlass>
          {showArrow && (
            <TooltipPrimitive.Arrow
              className={cn(
                "z-50 size-2 translate-y-[calc(-50%-1px)] rotate-45 rounded-[2px]",
                "bg-(--liquid-surface-menu) shadow-[0_0_0_0.5px_rgba(0,0,0,0.08)] dark:shadow-[0_0_0_0.5px_rgba(255,255,255,0.16)]",
                "data-[side=bottom]:top-1 data-[side=inline-end]:top-1/2! data-[side=inline-end]:-start-1 data-[side=inline-end]:-translate-y-1/2 data-[side=inline-start]:top-1/2! data-[side=inline-start]:-end-1 data-[side=inline-start]:-translate-y-1/2 data-[side=left]:top-1/2! data-[side=left]:-right-1 data-[side=left]:-translate-y-1/2 data-[side=right]:top-1/2! data-[side=right]:-left-1 data-[side=right]:-translate-y-1/2 data-[side=top]:-bottom-2"
              )}
            />
          )}
        </TooltipPrimitive.Popup>
      </TooltipPrimitive.Positioner>
    </TooltipPrimitive.Portal>
  )
}

export { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider }
