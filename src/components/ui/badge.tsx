"use client"

import * as React from "react"
import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"

import { useLiquidGlass } from "@/components/ui/liquid-glass-provider"
import {
  LiquidSurfaceBackdrop,
  OverGlass,
  useGlassSurface,
} from "@/components/ui/liquid-surface"

const badgeVariants = cva(
  [
    "group/badge relative isolate inline-flex w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-full border border-transparent font-medium whitespace-nowrap transition-[background-color,color,box-shadow,transform] duration-150 outline-none select-none",
    "focus-visible:ring-3 focus-visible:ring-(--liquid-blue)/40",
    "has-data-[icon=inline-end]:pe-1.5 has-data-[icon=inline-start]:ps-1.5",
    "aria-invalid:border-(--liquid-red) aria-invalid:ring-(--liquid-red)/25",
    "[&>svg]:pointer-events-none [&>svg]:shrink-0",
  ].join(" "),
  {
    variants: {
      size: {
        sm: "h-5 px-2 text-[11px] [&>svg]:size-3",
        default: "h-6 px-2.5 text-[12px] md:h-[22px] md:px-2.5 md:text-[11.5px] [&>svg]:size-3",
        lg: "h-7 px-3 text-[13px] md:h-6.5 md:text-[12.5px] [&>svg]:size-3.5",
      },
      variant: {
        default: "",
        secondary: "",
        destructive: "",
        outline: "",
        ghost:
          "bg-transparent text-foreground/80 hover:bg-black/[0.06] hover:text-foreground dark:hover:bg-white/[0.1]",
        link: "bg-transparent px-1 text-(--liquid-blue) underline-offset-4 hover:underline",
      },
      glass: {
        true: "",
        false: "",
      },
    },
    compoundVariants: [
      {
        variant: "default",
        glass: true,
        className:
          "overflow-visible border-0 text-white after:pointer-events-none after:absolute after:inset-0 after:-z-5 after:rounded-[inherit] after:transition-colors after:duration-200 [a]:hover:after:bg-white/12",
      },
      {
        variant: "default",
        glass: false,
        className:
          "bg-(--liquid-blue) text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.32)] [a]:hover:brightness-105 data-[surface=over-glass]:shadow-none",
      },
      {
        variant: "secondary",
        glass: true,
        className:
          "overflow-visible border-0 text-foreground after:pointer-events-none after:absolute after:inset-0 after:-z-5 after:rounded-[inherit] after:transition-colors after:duration-200 [a]:hover:after:bg-white/12 dark:[a]:hover:after:bg-white/8",
      },
      {
        variant: "secondary",
        glass: false,
        className:
          "bg-[color-mix(in_srgb,black_7%,var(--liquid-fill-base,var(--background)))] text-foreground [a]:hover:bg-[color-mix(in_srgb,black_11%,var(--liquid-fill-base,var(--background)))] dark:bg-[color-mix(in_srgb,white_12%,var(--liquid-fill-base,var(--background)))] dark:[a]:hover:bg-[color-mix(in_srgb,white_18%,var(--liquid-fill-base,var(--background)))] data-[surface=over-glass]:bg-black/[0.07] data-[surface=over-glass]:[a]:hover:bg-black/[0.11] dark:data-[surface=over-glass]:bg-white/[0.12] dark:data-[surface=over-glass]:[a]:hover:bg-white/[0.18]",
      },
      {
        variant: "destructive",
        glass: true,
        className:
          "overflow-visible border-0 text-(--liquid-red) after:pointer-events-none after:absolute after:inset-0 after:-z-5 after:rounded-[inherit] after:transition-colors after:duration-200 dark:text-[#ff6961] [a]:hover:after:bg-(--liquid-red)/8",
      },
      {
        variant: "destructive",
        glass: false,
        className:
          "bg-[color-mix(in_srgb,var(--liquid-red)_14%,var(--liquid-fill-base,var(--background)))] text-(--liquid-red) [a]:hover:bg-[color-mix(in_srgb,var(--liquid-red)_20%,var(--liquid-fill-base,var(--background)))] dark:bg-[color-mix(in_srgb,var(--liquid-red)_22%,var(--liquid-fill-base,var(--background)))] dark:text-[#ff6961] data-[surface=over-glass]:bg-(--liquid-red)/14 data-[surface=over-glass]:[a]:hover:bg-(--liquid-red)/20 dark:data-[surface=over-glass]:bg-(--liquid-red)/22",
      },
      {
        variant: "outline",
        glass: true,
        className:
          "overflow-visible border-black/[0.14] text-foreground after:pointer-events-none after:absolute after:inset-0 after:-z-5 after:rounded-[inherit] after:transition-colors after:duration-200 dark:border-white/[0.2] [a]:hover:after:bg-white/12 dark:[a]:hover:after:bg-white/8",
      },
      {
        variant: "outline",
        glass: false,
        className:
          "border-black/[0.14] bg-background text-foreground [a]:hover:bg-[color-mix(in_srgb,black_5%,var(--liquid-fill-base,var(--background)))] dark:border-white/[0.18] dark:[a]:hover:bg-[color-mix(in_srgb,white_8%,var(--liquid-fill-base,var(--background)))] data-[surface=over-glass]:bg-transparent data-[surface=over-glass]:[a]:hover:bg-black/[0.06] dark:data-[surface=over-glass]:bg-transparent dark:data-[surface=over-glass]:[a]:hover:bg-white/[0.1]",
      },
    ],
    defaultVariants: {
      size: "default",
      variant: "default",
      glass: true,
    },
  }
)

function getProminentBadgeGlassStyle(tint: number): React.CSSProperties {
  const t = Math.max(0, Math.min(1, tint))
  const colorVar = "var(--liquid-blue)"
  return {
    ["--lq-control-from" as string]: `color-mix(in srgb, ${colorVar} ${Math.round(90 + t * 10)}%, transparent)`,
    ["--lq-control-to" as string]: `color-mix(in srgb, ${colorVar} ${Math.round(82 + t * 16)}%, transparent)`,
    ["--lq-glass-fill" as string]: Number((0.84 + t * 0.14).toFixed(3)),
  }
}

export interface BadgeProps
  extends useRender.ComponentProps<"span">,
    VariantProps<typeof badgeVariants> {
  /**
   * Placement context; detected automatically inside glass surfaces.
   */
  surface?: "default" | "over-glass"
}

function Badge({
  className,
  variant = "default",
  size = "default",
  glass: glassProp,
  surface: surfaceProp,
  render,
  children,
  ...props
}: BadgeProps) {
  const { surface, isGlass } = useGlassSurface(glassProp ?? undefined, surfaceProp)
  const { tint } = useLiquidGlass()
  const resolvedVariant = variant ?? "default"
  const useGlass = Boolean(
    isGlass && resolvedVariant !== "ghost" && resolvedVariant !== "link"
  )

  const backdropClassName =
    resolvedVariant === "default"
      ? "shadow-[inset_0.75px_1px_0.75px_-0.25px_rgba(255,255,255,0.6),inset_-0.75px_-1px_0.75px_-0.25px_rgba(255,255,255,0.38),0_2px_8px_-2px_color-mix(in_srgb,var(--liquid-blue)_42%,transparent)] dark:shadow-[inset_0.75px_1px_0.75px_-0.25px_rgba(255,255,255,0.6),inset_-0.75px_-1px_0.75px_-0.25px_rgba(255,255,255,0.38),0_2px_8px_-2px_color-mix(in_srgb,var(--liquid-blue)_42%,transparent)]"
      : resolvedVariant === "destructive"
        ? "[--lq-control-from:color-mix(in_srgb,var(--liquid-red)_26%,rgb(255_255_255))] [--lq-control-to:color-mix(in_srgb,var(--liquid-red)_20%,rgb(248_249_252))] shadow-[inset_0.75px_1px_0.5px_-0.25px_rgba(255,255,255,0.75),inset_-0.75px_-1px_0.5px_-0.25px_rgba(255,255,255,0.5),0_2px_8px_-3px_color-mix(in_srgb,var(--liquid-red)_24%,transparent),0_0_0_0.5px_color-mix(in_srgb,var(--liquid-red)_28%,transparent)] dark:[--lq-control-from:color-mix(in_srgb,var(--liquid-red)_32%,rgb(36_36_42))] dark:[--lq-control-to:color-mix(in_srgb,var(--liquid-red)_26%,rgb(28_28_32))] dark:shadow-[inset_0.75px_1px_0.5px_-0.25px_rgba(255,255,255,0.42),inset_-0.75px_-1px_0.5px_-0.25px_rgba(255,255,255,0.28),0_2px_8px_-3px_rgba(0,0,0,0.4),0_0_0_0.5px_color-mix(in_srgb,var(--liquid-red)_35%,transparent)]"
        : undefined

  return useRender({
    defaultTagName: "span",
    props: mergeProps<"span">(
      {
        className: cn(
          badgeVariants({ variant: resolvedVariant, size, glass: useGlass }),
          className
        ),
        children: useGlass ? (
          <>
            <LiquidSurfaceBackdrop
              size="small"
              className={backdropClassName}
              style={
                resolvedVariant === "default"
                  ? getProminentBadgeGlassStyle(tint)
                  : undefined
              }
            />
            <OverGlass>{children}</OverGlass>
          </>
        ) : (
          children
        ),
      },
      props
    ),
    render,
    state: {
      slot: "badge",
      variant: resolvedVariant,
      size,
      glass: useGlass,
      surface,
    },
  })
}

export { Badge, badgeVariants }
