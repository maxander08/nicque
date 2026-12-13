"use client"

import { Checkbox as CheckboxPrimitive } from "@base-ui/react/checkbox"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"
import { CheckIcon, MinusIcon } from "lucide-react"
import { motion } from "motion/react"

import { useLiquidReducedMotion } from "@/components/ui/liquid-glass-provider"

import { LIQUID_SPRINGS } from "@/lib/liquid-motion"
import {
  LiquidSurfaceBackdrop,
  useInheritedGlass,
  useOverGlass,
} from "@/components/ui/liquid-surface"

const checkboxVariants = cva(
  [
    "peer group/checkbox relative isolate inline-flex shrink-0 cursor-pointer items-center justify-center outline-none select-none",
    "transition-[transform,background-color,box-shadow] duration-150 ease-out active:scale-[0.9] motion-reduce:transition-none motion-reduce:active:scale-100",
    // Expanded touch hit target without affecting layout
    "after:absolute after:-inset-2.5 md:after:-inset-1.5",
    // Focus & validation
    "focus-visible:ring-3 focus-visible:ring-(--liquid-blue)/45 focus-visible:ring-offset-2 focus-visible:ring-offset-background",
    "aria-invalid:ring-3 aria-invalid:ring-(--liquid-red)/35",
    "group-has-disabled/field:opacity-45 disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-45",
    // Checked / Indeterminate (constant high-contrast Apple accent fill, never fades at tint=0)
    "data-checked:bg-(--liquid-blue) data-checked:text-white",
    "data-indeterminate:bg-(--liquid-blue) data-indeterminate:text-white",
    "dark:data-checked:bg-(--liquid-blue)",
    "dark:data-indeterminate:bg-(--liquid-blue)",
  ].join(" "),
  {
    variants: {
      size: {
        // Unified rounded-square checkbox across mobile & desktop (square = multi-select, circle = radio)
        sm: "size-[18px] rounded-[5px] md:size-[14px] md:rounded-[4px]",
        default: "size-[22px] rounded-[6px] md:size-4 md:rounded-[5px]",
        lg: "size-[26px] rounded-[7px] md:size-5 md:rounded-[6px]",
      },
      glass: {
        false:
          "not-data-checked:not-data-indeterminate:bg-[color-mix(in_srgb,black_8%,var(--liquid-fill-base,var(--background)))] not-data-checked:not-data-indeterminate:shadow-[inset_0_1px_1.5px_rgba(0,0,0,0.08),0_0_0_0.5px_rgba(0,0,0,0.14)] not-data-checked:not-data-indeterminate:hover:bg-[color-mix(in_srgb,black_12%,var(--liquid-fill-base,var(--background)))] dark:not-data-checked:not-data-indeterminate:bg-[color-mix(in_srgb,white_11%,var(--liquid-fill-base,var(--background)))] dark:not-data-checked:not-data-indeterminate:shadow-[inset_0_1px_1.5px_rgba(0,0,0,0.32),0_0_0_0.5px_rgba(255,255,255,0.18)] dark:not-data-checked:not-data-indeterminate:hover:bg-[color-mix(in_srgb,white_16%,var(--liquid-fill-base,var(--background)))]",
        true:
          "data-checked:shadow-[inset_0_1px_0_rgba(255,255,255,0.42),0_1px_3px_color-mix(in_srgb,var(--liquid-blue)_36%,transparent)] dark:data-checked:shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_1px_4px_color-mix(in_srgb,var(--liquid-blue)_42%,transparent)] data-indeterminate:shadow-[inset_0_1px_0_rgba(255,255,255,0.42),0_1px_3px_color-mix(in_srgb,var(--liquid-blue)_36%,transparent)] dark:data-indeterminate:shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_1px_4px_color-mix(in_srgb,var(--liquid-blue)_42%,transparent)] not-data-checked:not-data-indeterminate:before:pointer-events-none not-data-checked:not-data-indeterminate:before:absolute not-data-checked:not-data-indeterminate:before:inset-0 not-data-checked:not-data-indeterminate:before:-z-5 not-data-checked:not-data-indeterminate:before:rounded-[inherit] not-data-checked:not-data-indeterminate:before:transition-colors not-data-checked:not-data-indeterminate:hover:before:bg-white/12 dark:not-data-checked:not-data-indeterminate:hover:before:bg-white/8",
      },
    },
    defaultVariants: {
      size: "default",
      glass: true,
    },
  }
)

const iconSizeMap = {
  sm: "size-[11px] md:size-[10px]",
  default: "size-[13px] md:size-[11px]",
  lg: "size-[15px] md:size-[13px]",
} as const

export interface CheckboxProps
  extends Omit<CheckboxPrimitive.Root.Props, "size">,
    VariantProps<typeof checkboxVariants> {
  /**
   * Disables the spring pop animation on the check / indeterminate indicator.
   */
  disableMotion?: boolean
}

function Checkbox({
  className,
  size = "default",
  glass: glassProp,
  disableMotion: disableMotionProp,
  indeterminate,
  ...props
}: CheckboxProps) {
  // Flat on a glass surface, where the box lets the surface's own glass through
  const onGlass = useOverGlass()
  const glass = useInheritedGlass(glassProp) && !onGlass
  const reduceMotion = useLiquidReducedMotion(disableMotionProp)
  const animateIndicator = !reduceMotion
  const resolvedSize = size ?? "default"

  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      data-size={resolvedSize}
      data-glass={glass ? "true" : undefined}
      data-surface={onGlass ? "over-glass" : undefined}
      indeterminate={indeterminate}
      className={cn(
        checkboxVariants({ size: resolvedSize, glass: Boolean(glass) }),
        onGlass &&
          "not-data-checked:not-data-indeterminate:bg-(--liquid-fill-over-glass) not-data-checked:not-data-indeterminate:hover:bg-(--liquid-fill-over-glass-hover) dark:not-data-checked:not-data-indeterminate:bg-(--liquid-fill-over-glass) dark:not-data-checked:not-data-indeterminate:hover:bg-(--liquid-fill-over-glass-hover)",
        reduceMotion && "transition-none active:scale-100",
        className
      )}
      {...props}
    >
      {glass ? (
        <LiquidSurfaceBackdrop
          size="small"
          className="shadow-[inset_0.75px_1px_0.5px_-0.25px_rgba(255,255,255,0.9),inset_-0.75px_-1px_0.5px_-0.25px_rgba(255,255,255,0.7),0_1px_3px_rgba(0,0,0,0.08),0_0_0_0.5px_rgba(0,0,0,0.1)] group-data-checked/checkbox:invisible group-data-indeterminate/checkbox:invisible dark:shadow-[inset_0.75px_1px_0.5px_-0.25px_rgba(255,255,255,0.45),inset_-0.75px_-1px_0.5px_-0.25px_rgba(255,255,255,0.3),0_1px_4px_rgba(0,0,0,0.35),0_0_0_0.5px_rgba(255,255,255,0.18)]"
        />
      ) : null}
      <CheckboxPrimitive.Indicator
        data-slot="checkbox-indicator"
        className="flex items-center justify-center text-current"
      >
        <motion.span
          key={indeterminate ? "indeterminate" : "checked"}
          initial={animateIndicator ? { scale: 0.45, opacity: 0 } : false}
          animate={{ scale: 1, opacity: 1 }}
          transition={LIQUID_SPRINGS.iosPress}
          className="flex items-center justify-center"
        >
          {indeterminate ? (
            <MinusIcon
              className={cn(iconSizeMap[resolvedSize], "stroke-[3]")}
            />
          ) : (
            <CheckIcon
              className={cn(iconSizeMap[resolvedSize], "stroke-[2.85]")}
            />
          )}
        </motion.span>
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  )
}

export { Checkbox, checkboxVariants }
