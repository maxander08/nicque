"use client"

import * as React from "react"
import { Progress as ProgressPrimitive } from "@base-ui/react/progress"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"

import { useLiquidReducedMotion } from "@/components/ui/liquid-glass-provider"

/**
 * Indeterminate sweep, hoisted and de-duplicated by React 19 so the component
 * works without any global CSS.
 */
const PROGRESS_KEYFRAMES = `@keyframes liquid-progress-sweep{0%{translate:-100% 0}100%{translate:300% 0}}`

/**
 * Apple 27 linear progress indicator (`Progress Indicators / Linear /
 * Determinate`): a capsule track (`rgba(0,0,0,.06)` + 0.5px hairline) with a
 * solid accent fill that is never narrower than it is tall.
 */
const progressTrackVariants = cva(
  [
    "relative flex h-(--progress-h) w-full items-center overflow-hidden rounded-full",
    "bg-black/[0.06] shadow-[inset_0_0_0_0.5px_rgba(0,0,0,0.07)] dark:bg-white/[0.1] dark:shadow-[inset_0_0_0_0.5px_rgba(255,255,255,0.06)]",
  ].join(" "),
  {
    variants: {
      size: {
        // iOS 27 4px -> macOS 27 `2 Sm` 6px
        sm: "[--progress-h:4px] md:[--progress-h:6px]",
        // iOS 27 6px -> macOS 27 `3 Rg` 10px
        default: "[--progress-h:6px] md:[--progress-h:10px]",
      },
    },
    defaultVariants: {
      size: "default",
    },
  }
)

const ProgressSizeContext = React.createContext<"sm" | "default">("default")

export interface ProgressProps
  extends ProgressPrimitive.Root.Props,
    VariantProps<typeof progressTrackVariants> {}

function Progress({
  className,
  children,
  value,
  size = "default",
  ...props
}: ProgressProps) {
  return (
    <ProgressPrimitive.Root
      value={value}
      data-slot="progress"
      data-size={size}
      className={cn("flex w-full flex-wrap items-center gap-x-3 gap-y-2", className)}
      {...props}
    >
      <ProgressSizeContext.Provider value={size ?? "default"}>
        {children}
        <ProgressTrack>
          <ProgressIndicator />
        </ProgressTrack>
      </ProgressSizeContext.Provider>
    </ProgressPrimitive.Root>
  )
}

function ProgressTrack({ className, ...props }: ProgressPrimitive.Track.Props) {
  const size = React.useContext(ProgressSizeContext)

  return (
    <ProgressPrimitive.Track
      className={cn(progressTrackVariants({ size }), className)}
      data-slot="progress-track"
      {...props}
    />
  )
}

function ProgressIndicator({
  className,
  ...props
}: ProgressPrimitive.Indicator.Props) {
  const reduceMotion = useLiquidReducedMotion()
  return (
    <>
      <style href="liquid-glass-progress" precedence="default">
        {PROGRESS_KEYFRAMES}
      </style>
      <ProgressPrimitive.Indicator
        data-slot="progress-indicator"
        className={cn(
          "h-full min-w-(--progress-h) rounded-full bg-(--liquid-blue)",
          "transition-[width] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
          reduceMotion && "transition-none",
          // Indeterminate: a capsule sweeping across the track
          "data-indeterminate:w-1/3 data-indeterminate:animate-[liquid-progress-sweep_1.4s_cubic-bezier(0.45,0,0.55,1)_infinite] motion-reduce:data-indeterminate:animate-[liquid-progress-sweep_2.8s_linear_infinite]",
          reduceMotion && "data-indeterminate:animate-[liquid-progress-sweep_2.8s_linear_infinite]",
          className
        )}
        {...props}
      />
    </>
  )
}

function ProgressLabel({ className, ...props }: ProgressPrimitive.Label.Props) {
  return (
    <ProgressPrimitive.Label
      className={cn(
        "text-[15px] font-medium tracking-[-0.01em] md:text-[13px] md:tracking-normal",
        className
      )}
      data-slot="progress-label"
      {...props}
    />
  )
}

function ProgressValue({ className, ...props }: ProgressPrimitive.Value.Props) {
  return (
    <ProgressPrimitive.Value
      className={cn(
        "ms-auto text-[13px] text-muted-foreground tabular-nums md:text-[11.5px]",
        className
      )}
      data-slot="progress-value"
      {...props}
    />
  )
}

export {
  Progress,
  ProgressTrack,
  ProgressIndicator,
  ProgressLabel,
  ProgressValue,
  progressTrackVariants,
}
