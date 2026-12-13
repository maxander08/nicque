"use client"

import * as React from "react"
import { ToggleGroup as ToggleGroupPrimitive } from "@base-ui/react/toggle-group"
import { type VariantProps } from "class-variance-authority"
import { cn } from "cn"

import {
  Toggle,
  toggleVariants,
  type ToggleProps,
} from "@/components/ui/toggle"
import {
  LiquidMaterial,
  LiquidOpaqueSurface,
  liquidOpaqueSurfaceProps,
  LiquidSurfaceBackdrop,
  OverGlass,
  useInheritedGlass,
  useOverGlass,
} from "@/components/ui/liquid-surface"

type ToggleGroupContextValue = VariantProps<typeof toggleVariants> & {
  spacing?: number
  orientation?: "horizontal" | "vertical"
}

/**
 * Item heights inside a joined capsule: the capsule (4px / 2px inset) matches
 * the `Button` / `<ButtonGroup>` heights (default: 44pt iOS / 32px macOS), so
 * a segmented control lines up with the other controls in a toolbar row.
 */
const capsuleItemSizes = {
  sm: "h-7 min-w-7 md:h-5 md:min-w-5",
  default: "h-9 min-w-9 md:h-7 md:min-w-7",
  lg: "h-10 min-w-10 md:h-8 md:min-w-8",
} as const

const ToggleGroupContext = React.createContext<ToggleGroupContextValue>({
  size: "default",
  variant: "default",
  spacing: 0,
  orientation: "horizontal",
})

export interface ToggleGroupProps
  extends ToggleGroupPrimitive.Props, VariantProps<typeof toggleVariants> {
  /**
   * Gap between items (Tailwind spacing scale). `0` joins the items into an
   * Apple 27 Segmented Control: one shared capsule with hairline separators.
   * @default 0
   */
  spacing?: number
  orientation?: "horizontal" | "vertical"
  /**
   * When `spacing === 0`, renders the whole group as one shared Liquid Glass
   * capsule (or the exact same capsule 100% opaque when `glass={false}`).
   * When `spacing > 0`, child items inherit this `glass` setting as spaced
   * glass or opaque `Toggle`s.
   * @default true
   */
  glass?: boolean
}

function ToggleGroup({
  className,
  variant,
  size,
  spacing = 0,
  orientation = "horizontal",
  glass: glassProp,
  children,
  ...props
}: ToggleGroupProps) {
  const glass = useInheritedGlass(glassProp)
  const onGlass = useOverGlass()
  const joined = spacing === 0
  const isCapsuleSurface = joined && !onGlass
  const opaque = isCapsuleSurface && !glass

  return (
    <ToggleGroupPrimitive
      data-slot="toggle-group"
      data-variant={variant}
      data-size={size}
      data-spacing={spacing}
      data-orientation={orientation}
      data-glass={isCapsuleSurface && glass ? "" : undefined}
      orientation={orientation}
      style={{ "--gap": spacing } as React.CSSProperties}
      className={cn(
        "group/toggle-group relative isolate flex w-fit flex-row items-center gap-[--spacing(var(--gap))] rounded-full",
        "data-vertical:flex-col data-vertical:items-stretch data-vertical:rounded-[22px] md:data-vertical:rounded-[14px]",
        joined && "p-1 md:p-0.5",
        isCapsuleSurface && "text-(--lq-text) dark:text-white",
        joined && onGlass && "bg-(--liquid-fill-over-glass)",
        className,
      )}
      {...liquidOpaqueSurfaceProps(opaque)}
      {...props}
    >
      <LiquidOpaqueSurface enabled={opaque}>
        {isCapsuleSurface ? <LiquidSurfaceBackdrop size="small" /> : null}
        <OverGlass enabled={isCapsuleSurface} opaque={opaque}>
          <LiquidMaterial glass={glass}>
            <ToggleGroupContext.Provider
              value={{ variant, size, spacing, orientation }}
            >
              {children}
            </ToggleGroupContext.Provider>
          </LiquidMaterial>
        </OverGlass>
      </LiquidOpaqueSurface>
    </ToggleGroupPrimitive>
  )
}

function ToggleGroupItem({
  className,
  children,
  variant = "default",
  size = "default",
  ...props
}: Omit<ToggleProps, "glass">) {
  const context = React.useContext(ToggleGroupContext)
  const joined = context.spacing === 0
  const resolvedVariant = context.variant || variant
  const resolvedSize = context.size || size

  return (
    <Toggle
      // Joined items sit on the group's capsule; spaced items inherit the group's `glass`.
      glass={joined ? false : undefined}
      data-slot="toggle-group-item"
      data-spacing={context.spacing}
      variant={joined ? "default" : resolvedVariant}
      size={resolvedSize}
      className={cn(
        "focus:z-10 focus-visible:z-10",
        joined && [
          // Segments share the container fill; only hover / press wash them
          "group-data-vertical/toggle-group:w-full group-data-vertical/toggle-group:justify-start",
          // Hairline separators (kit `Separator`), hidden next to a pressed segment
          "not-first:before:pointer-events-none not-first:before:absolute not-first:before:bg-black/12 not-first:before:transition-opacity dark:not-first:before:bg-white/14",
          "group-data-horizontal/toggle-group:not-first:before:top-1/2 group-data-horizontal/toggle-group:not-first:before:start-0 group-data-horizontal/toggle-group:not-first:before:h-[55%] group-data-horizontal/toggle-group:not-first:before:w-px group-data-horizontal/toggle-group:not-first:before:-translate-y-1/2",
          "group-data-vertical/toggle-group:not-first:before:top-0 group-data-vertical/toggle-group:not-first:before:left-1/2 group-data-vertical/toggle-group:not-first:before:h-px group-data-vertical/toggle-group:not-first:before:w-[70%] group-data-vertical/toggle-group:not-first:before:-translate-x-1/2",
          "hover:before:opacity-0 data-pressed:before:opacity-0 [:hover+&]:before:opacity-0 [[data-pressed]+&]:before:opacity-0",
          capsuleItemSizes[resolvedSize ?? "default"],
        ],
        className,
      )}
      {...props}
    >
      {children}
    </Toggle>
  )
}

export { ToggleGroup, ToggleGroupItem }
