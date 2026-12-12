"use client"

import * as React from "react"
import { Tabs as TabsPrimitive } from "@base-ui/react/tabs"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"

import {
  LiquidGlassConfig,
  useLiquidReducedMotion,
} from "@/components/ui/liquid-glass-provider"

import { useIsMobile } from "@/hooks/use-mobile"
import { useLiquidIndicator } from "@/components/ui/liquid-indicator"
import {
  LiquidSurfaceBackdrop,
  OverGlass,
  useInheritedGlass,
  useOverGlass,
} from "@/components/ui/liquid-surface"

type TabValue = TabsPrimitive.Tab.Value

interface TabsContextValue {
  orientation: "horizontal" | "vertical"
  activeValue: TabValue | undefined
  selectValue: (value: TabValue) => void
}

const TabsContext = React.createContext<TabsContextValue | null>(null)

function Tabs({
  className,
  orientation = "horizontal",
  value,
  defaultValue,
  onValueChange,
  ...props
}: TabsPrimitive.Root.Props) {
  const isControlled = value !== undefined
  const [uncontrolledValue, setUncontrolledValue] = React.useState<
    TabValue | undefined
  >(defaultValue)
  const activeValue = isControlled ? value : uncontrolledValue

  const handleValueChange: NonNullable<
    TabsPrimitive.Root.Props["onValueChange"]
  > = React.useCallback(
    (nextValue, eventDetails) => {
      if (!isControlled) {
        setUncontrolledValue(nextValue)
      }
      onValueChange?.(nextValue, eventDetails)
    },
    [isControlled, onValueChange]
  )

  const selectValue = React.useCallback(
    (nextValue: TabValue) => {
      if (nextValue === activeValue) return
      if (!isControlled) {
        setUncontrolledValue(nextValue)
      }
      onValueChange?.(nextValue, {
        reason: "none",
        event: new Event("change"),
        cancel: () => {},
        allowPropagation: () => {},
        isCanceled: false,
        isPropagationAllowed: false,
        trigger: undefined,
      } as Parameters<NonNullable<TabsPrimitive.Root.Props["onValueChange"]>>[1])
    },
    [activeValue, isControlled, onValueChange]
  )

  const ctx = React.useMemo<TabsContextValue>(
    () => ({
      orientation: orientation ?? "horizontal",
      activeValue,
      selectValue,
    }),
    [orientation, activeValue, selectValue]
  )

  return (
    <TabsContext.Provider value={ctx}>
      <TabsPrimitive.Root
        data-slot="tabs"
        data-orientation={orientation}
        orientation={orientation}
        {...(activeValue !== undefined ? { value: activeValue } : {})}
        onValueChange={handleValueChange}
        className={cn(
          "group/tabs flex gap-3 data-horizontal:flex-col",
          className
        )}
        {...props}
      />
    </TabsContext.Provider>
  )
}

const tabsListVariants = cva(
  [
    // `isolate` keeps the pill / label / droplet z-layers inside the list so they
    // never paint over the host page's sticky headers or popovers; `shrink-0`
    // prevents sibling vertical tab panels from squishing the tab list during transitions
    "group/tabs-list relative isolate inline-flex w-fit shrink-0 items-center justify-center select-none",
    "group-data-vertical/tabs:h-fit group-data-vertical/tabs:flex-col group-data-vertical/tabs:items-stretch",
  ].join(" "),
  {
    variants: {
      variant: {
        // Apple 27 Segmented Control (`glass={false}`): exact same geometry, padding,
        // radius, shadow and typography as `glass`, differing only in its opaque solid surface
        default: [
          "rounded-full p-1 text-neutral-800/75 dark:text-white/75",
          "bg-white dark:bg-[#1c1c1e]",
          "shadow-[0_10px_30px_-8px_rgba(0,0,0,0.12),0_2px_8px_-2px_rgba(0,0,0,0.06),0_0_0_0.5px_rgba(0,0,0,0.07),inset_0_1px_0_rgba(255,255,255,0.92),inset_0_-0.5px_0_rgba(255,255,255,0.5)]",
          "dark:shadow-[0_12px_32px_-8px_rgba(0,0,0,0.48),0_0_0_0.5px_rgba(255,255,255,0.14),inset_0_1px_0_rgba(255,255,255,0.22),inset_0_-0.5px_0_rgba(255,255,255,0.08)]",
          "group-data-horizontal/tabs:min-h-12 md:group-data-horizontal/tabs:min-h-10",
          "group-data-vertical/tabs:rounded-[24px] group-data-vertical/tabs:p-1.5",
        ].join(" "),

        // Floating Apple Liquid Glass Capsule Bar (`<TabsList glass>`; glass fill/blur lives on
        // a sibling backdrop layer so TabsList does not create a Backdrop Root that traps
        // LiquidLens refraction)
        glass: [
          "rounded-full p-1 text-neutral-800/75 dark:text-white/75",
          "shadow-[0_10px_30px_-8px_rgba(0,0,0,0.12),0_2px_8px_-2px_rgba(0,0,0,0.06),0_0_0_0.5px_rgba(0,0,0,0.07),inset_0_1px_0_rgba(255,255,255,0.92),inset_0_-0.5px_0_rgba(255,255,255,0.5)]",
          "dark:shadow-[0_12px_32px_-8px_rgba(0,0,0,0.48),0_0_0_0.5px_rgba(255,255,255,0.14),inset_0_1px_0_rgba(255,255,255,0.22),inset_0_-0.5px_0_rgba(255,255,255,0.08)]",
          "group-data-horizontal/tabs:min-h-12 md:group-data-horizontal/tabs:min-h-10",
          "group-data-vertical/tabs:rounded-[24px] group-data-vertical/tabs:p-1.5",
        ].join(" "),

        // Apple iOS 27 Floating Tab Bar (62px stacked icon+label) <-> iPad/macOS 27 (44px inline)
        "tab-bar": [
          "rounded-full p-1.5 text-neutral-800/75 dark:text-white/75",
          "shadow-[0_12px_34px_-8px_rgba(0,0,0,0.14),0_2px_8px_-2px_rgba(0,0,0,0.06),0_0_0_0.5px_rgba(0,0,0,0.07),inset_0_1px_0_rgba(255,255,255,0.95),inset_0_-0.5px_0_rgba(255,255,255,0.55)]",
          "dark:shadow-[0_14px_36px_-8px_rgba(0,0,0,0.52),0_0_0_0.5px_rgba(255,255,255,0.14),inset_0_1px_0_rgba(255,255,255,0.22),inset_0_-0.5px_0_rgba(255,255,255,0.08)]",
          "group-data-horizontal/tabs:h-[62px] md:p-1 md:group-data-horizontal/tabs:h-11",
          // Solid bar when `glass={false}` (the glass fill lives on the sibling backdrop)
          "not-data-glass:bg-white dark:not-data-glass:bg-[#1c1c1e]",
        ].join(" "),

        // Minimal borderless underline tabs
        line: [
          "gap-1 rounded-none border-b border-border/70 bg-transparent p-0 text-muted-foreground",
          "group-data-horizontal/tabs:h-10 md:group-data-horizontal/tabs:h-9",
          "group-data-vertical/tabs:border-e group-data-vertical/tabs:border-b-0",
        ].join(" "),
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

type TabsListLayout = NonNullable<
  VariantProps<typeof tabsListVariants>["variant"]
>

export interface TabsListProps extends TabsPrimitive.List.Props {
  /**
   * Layout: `default` (Apple 27 Segmented Control), `tab-bar` (iOS 27
   * floating Tab Bar) or `line` (minimal underline).
   * @default "default"
   */
  variant?: Exclude<TabsListLayout, "glass">
  /**
   * Liquid Glass material. On `default` it renders the floating Liquid Glass
   * capsule tabs (`glass={false}`: the opaque Segmented Control); on `tab-bar`
   * a glass bar (`glass={false}`: an opaque bar); ignored on `line`. The
   * resting indicator is the same either way; only on glass does it turn into
   * a lens while held.
   * @default true
   */
  glass?: boolean
  /**
   * Disables interactive drag-scrubbing and liquid lens refraction.
   */
  disableMotion?: boolean
  /**
   * Chromatic prism dispersion intensity on the floating liquid glass droplet
   * while pressing, dragging, or gliding across tabs (default `0.18`).
   */
  dispersion?: number
  /**
   * Optical Snell refraction intensity multiplier for the floating liquid glass droplet (default `1`).
   */
  refraction?: number
  /**
   * Spherical dome curvature across the droplet window (`0..1`, default `0.18`).
   */
  curvature?: number
}

function getSwellPad(
  variant: TabsListLayout,
  isMobile: boolean
): { padX: number; padY: number } {
  if (variant === "tab-bar") {
    return isMobile ? { padX: 12, padY: 12 } : { padX: 12, padY: 10 }
  }
  return { padX: 11, padY: 9 }
}

function TabsList(props: React.ComponentProps<typeof TabsListImpl>) {
  // The component's own settings reach everything it renders (parts, children, overlays)
  return (
    <LiquidGlassConfig
      glass={props.glass}
      disableMotion={props.disableMotion}
    >
      <TabsListImpl {...props} />
    </LiquidGlassConfig>
  )
}

function TabsListImpl({
  className,
  variant = "default",
  glass: glassProp,
  disableMotion: disableMotionProp,
  dispersion = 0.18,
  refraction = 1,
  curvature = 0.18,
  children,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
  ...props
}: TabsListProps) {
  const ctx = React.useContext(TabsContext)
  const isMobile = useIsMobile()
  const reduceMotion = useLiquidReducedMotion(disableMotionProp)
  const isMotionEnabled = !reduceMotion

  const publicVariant = variant ?? "default"
  const glass = useInheritedGlass(glassProp)
  // On a glass surface the bar itself is a flat well in that glass; its droplet still bends
  const onGlass = useOverGlass()
  // Internal layout: glass segmented tabs use the floating capsule layout
  const resolvedVariant: TabsListLayout =
    publicVariant === "default" && glass ? "glass" : publicVariant
  const isHorizontal = (ctx?.orientation ?? "horizontal") === "horizontal"
  const isLine = resolvedVariant === "line"
  const isGlass =
    resolvedVariant === "glass" || (resolvedVariant === "tab-bar" && glass)
  const isGlassSurface = isGlass && !onGlass
  const useLensDroplet = isMotionEnabled && !isLine && isGlass
  const canScrub = isMotionEnabled && !isLine

  const { listRef, isDragging, pointerHandlers, indicator, droplet } =
    useLiquidIndicator({
      slot: "tabs",
      item: '[data-slot="tabs-trigger"]',
      valueAttribute: "data-tab-value",
      activeValue: ctx?.activeValue,
      onSelect: (value) => ctx?.selectValue(value),
      horizontal: isHorizontal,
      line: isLine,
      motion: isMotionEnabled,
      lens: useLensDroplet,
      scrub: canScrub,
      swell: getSwellPad(resolvedVariant, isMobile),
      layoutKey: `${resolvedVariant}-${isMobile}`,
      dispersion,
      refraction,
      curvature,
    })

  return (
    <TabsPrimitive.List
      ref={listRef}
      data-slot="tabs-list"
      data-variant={resolvedVariant}
      data-glass={isGlassSurface ? "true" : undefined}
      data-surface={onGlass ? "over-glass" : undefined}
      data-dragging={isDragging ? "true" : undefined}
      onPointerDown={(event) => {
        onPointerDown?.(event)
        pointerHandlers.onPointerDown(event)
      }}
      onPointerMove={(event) => {
        onPointerMove?.(event)
        pointerHandlers.onPointerMove(event)
      }}
      onPointerUp={(event) => {
        onPointerUp?.(event)
        pointerHandlers.onPointerUp(event)
      }}
      onPointerCancel={(event) => {
        onPointerCancel?.(event)
        pointerHandlers.onPointerCancel(event)
      }}
      className={cn(
        tabsListVariants({ variant: resolvedVariant }),
        onGlass &&
          !isLine &&
          "bg-(--liquid-fill-over-glass) shadow-none not-data-glass:bg-(--liquid-fill-over-glass) dark:bg-(--liquid-fill-over-glass) dark:shadow-none dark:not-data-glass:bg-(--liquid-fill-over-glass)",
        canScrub && (isHorizontal ? "touch-pan-y" : "touch-pan-x"),
        className
      )}
      {...props}
    >
      {/* Control-height sibling glass backdrop so background edges survive for the droplet to refract */}
      {isGlassSurface ? (
        <LiquidSurfaceBackdrop
          size="small"
          data-slot="tabs-glass-backdrop"
          className="z-0"
        />
      ) : null}

      {indicator}
      <OverGlass enabled={isGlassSurface}>{children}</OverGlass>
      {droplet}
    </TabsPrimitive.List>
  )
}

function TabsTrigger({
  className,
  value,
  ...props
}: TabsPrimitive.Tab.Props) {
  return (
    <TabsPrimitive.Tab
      data-slot="tabs-trigger"
      data-tab-value={String(value ?? "")}
      value={value}
      className={cn(
        [
          "relative z-10 inline-flex flex-1 cursor-pointer items-center justify-center font-medium whitespace-nowrap outline-none select-none",
          "transition-colors duration-200 ease-out",
          "focus-visible:ring-3 focus-visible:ring-(--liquid-blue)/40",
          "disabled:pointer-events-none disabled:opacity-40 aria-disabled:pointer-events-none aria-disabled:opacity-40",
          "[&_svg]:pointer-events-none [&_svg]:shrink-0",

          // Vertical orientation defaults
          "group-data-vertical/tabs:w-full group-data-vertical/tabs:justify-start",

          // Variant: default (Opaque Segmented Control — identical geometry & typography to glass)
          "group-data-[variant=default]/tabs-list:min-h-10 group-data-[variant=default]/tabs-list:gap-1.5 group-data-[variant=default]/tabs-list:rounded-full group-data-[variant=default]/tabs-list:px-4 group-data-[variant=default]/tabs-list:text-[15px] md:group-data-[variant=default]/tabs-list:min-h-8 md:group-data-[variant=default]/tabs-list:px-3.5 md:group-data-[variant=default]/tabs-list:text-[13.5px]",
          "group-data-[variant=default]/tabs-list:text-neutral-700 group-data-[variant=default]/tabs-list:hover:text-neutral-950 group-data-[variant=default]/tabs-list:data-active:font-semibold group-data-[variant=default]/tabs-list:data-active:text-neutral-950 dark:group-data-[variant=default]/tabs-list:text-white/75 dark:group-data-[variant=default]/tabs-list:hover:text-white dark:group-data-[variant=default]/tabs-list:data-active:text-white",
          "group-data-[variant=default]/tabs-list:[&_svg:not([class*='size-'])]:size-4",

          // Variant: glass (Floating Liquid Glass Capsule Tabs)
          "group-data-[variant=glass]/tabs-list:min-h-10 group-data-[variant=glass]/tabs-list:gap-1.5 group-data-[variant=glass]/tabs-list:rounded-full group-data-[variant=glass]/tabs-list:px-4 group-data-[variant=glass]/tabs-list:text-[15px] md:group-data-[variant=glass]/tabs-list:min-h-8 md:group-data-[variant=glass]/tabs-list:px-3.5 md:group-data-[variant=glass]/tabs-list:text-[13.5px]",
          "group-data-[variant=glass]/tabs-list:text-neutral-700 group-data-[variant=glass]/tabs-list:hover:text-neutral-950 group-data-[variant=glass]/tabs-list:data-active:font-semibold group-data-[variant=glass]/tabs-list:data-active:text-neutral-950 dark:group-data-[variant=glass]/tabs-list:text-white/75 dark:group-data-[variant=glass]/tabs-list:hover:text-white dark:group-data-[variant=glass]/tabs-list:data-active:text-white",
          "group-data-[variant=glass]/tabs-list:[&_svg:not([class*='size-'])]:size-4",

          // Variant: tab-bar (iOS 27 stacked icon+label <-> macOS/iPad 27 inline pill)
          "group-data-[variant=tab-bar]/tabs-list:h-full group-data-[variant=tab-bar]/tabs-list:min-w-[64px] group-data-[variant=tab-bar]/tabs-list:flex-col group-data-[variant=tab-bar]/tabs-list:gap-0.5 group-data-[variant=tab-bar]/tabs-list:rounded-full group-data-[variant=tab-bar]/tabs-list:px-3 group-data-[variant=tab-bar]/tabs-list:text-[11px] group-data-[variant=tab-bar]/tabs-list:leading-tight",
          "md:group-data-[variant=tab-bar]/tabs-list:min-w-0 md:group-data-[variant=tab-bar]/tabs-list:flex-row md:group-data-[variant=tab-bar]/tabs-list:gap-2 md:group-data-[variant=tab-bar]/tabs-list:px-4 md:group-data-[variant=tab-bar]/tabs-list:text-[13.5px]",
          "group-data-[variant=tab-bar]/tabs-list:text-neutral-600 group-data-[variant=tab-bar]/tabs-list:hover:text-neutral-950 group-data-[variant=tab-bar]/tabs-list:data-active:font-semibold group-data-[variant=tab-bar]/tabs-list:data-active:text-neutral-950 dark:group-data-[variant=tab-bar]/tabs-list:text-white/70 dark:group-data-[variant=tab-bar]/tabs-list:hover:text-white dark:group-data-[variant=tab-bar]/tabs-list:data-active:text-white",
          "group-data-[variant=tab-bar]/tabs-list:[&_svg:not([class*='size-'])]:size-5 md:group-data-[variant=tab-bar]/tabs-list:[&_svg:not([class*='size-'])]:size-4",

          // Variant: line (Minimal underline)
          "group-data-[variant=line]/tabs-list:h-full group-data-[variant=line]/tabs-list:gap-1.5 group-data-[variant=line]/tabs-list:rounded-none group-data-[variant=line]/tabs-list:px-3 group-data-[variant=line]/tabs-list:text-[15px] md:group-data-[variant=line]/tabs-list:text-[13.5px]",
          "group-data-[variant=line]/tabs-list:text-muted-foreground group-data-[variant=line]/tabs-list:hover:text-foreground group-data-[variant=line]/tabs-list:data-active:font-semibold group-data-[variant=line]/tabs-list:data-active:text-(--liquid-blue)",
          "group-data-[variant=line]/tabs-list:[&_svg:not([class*='size-'])]:size-4",
        ].join(" "),
        className
      )}
      {...props}
    />
  )
}

function TabsContent({ className, ...props }: TabsPrimitive.Panel.Props) {
  return (
    <TabsPrimitive.Panel
      data-slot="tabs-content"
      className={cn(
        "min-w-0 flex-1 text-sm outline-none data-[hidden]:hidden",
        className
      )}
      {...props}
    />
  )
}

export { Tabs, TabsList, TabsTrigger, TabsContent, tabsListVariants }
