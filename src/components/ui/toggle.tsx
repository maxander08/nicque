import * as React from "react"
import { Toggle as TogglePrimitive } from "@base-ui/react/toggle"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"
import { motion } from "motion/react"

import { useLiquidReducedMotion } from "@/components/ui/liquid-glass-provider"

import { useIsMobile } from "@/hooks/use-mobile"
import { LIQUID_PRESS_SCALE, LIQUID_SPRINGS } from "@/lib/liquid-motion"
import {
  LiquidSurfaceBackdrop,
  OverGlass,
  useInheritedGlass,
  useOverGlass,
} from "@/components/ui/liquid-surface"

const MotionTogglePrimitive = motion.create(TogglePrimitive)

/**
 * Apple 27 toggle button.
 *
 * Sizes follow the shared control ladder of `Button` (iOS 27 touch targets on
 * mobile, macOS 27 toolbar / segmented control heights on desktop). The
 * pressed state follows the kits' `Segmented Controls / On` segment: a solid
 * accent fill with a white glyph, identical on content, glass and Over-Glass.
 */
const toggleVariants = cva(
  [
    "group/toggle relative isolate inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full border border-transparent font-medium whitespace-nowrap outline-none select-none",
    "transition-[background-color,color,border-color,box-shadow,opacity] duration-200 ease-out",
    "focus-visible:ring-3 focus-visible:ring-(--liquid-blue)/40 focus-visible:ring-offset-1 focus-visible:ring-offset-background",
    "disabled:pointer-events-none disabled:opacity-45",
    "aria-invalid:border-(--liquid-red) aria-invalid:ring-3 aria-invalid:ring-(--liquid-red)/25",
    "[&_svg]:pointer-events-none [&_svg]:shrink-0",
    "tracking-[-0.015em] md:tracking-[-0.005em]",
    // Pressed: kit `Segmented Controls / On` (solid accent, white glyph).
    // `!important` so hover / press washes (incl. `md:` / `dark:` /
    // Over-Glass ones) never turn it gray under the white glyph.
    "data-pressed:bg-(--liquid-blue)! data-pressed:text-white! data-pressed:active:bg-(--liquid-blue-pressed)!",
  ].join(" "),
  {
    variants: {
      variant: {
        // Borderless toolbar item: neutral wash on hover / press
        default: [
          "bg-transparent text-foreground/85",
          "hover:bg-(--liquid-fill-bordered-ios) active:bg-(--liquid-fill-bordered-ios-pressed)",
          "md:hover:bg-(--liquid-fill-bordered-mac-hover) md:active:bg-(--liquid-fill-bordered-mac-pressed)",
          "data-[surface=over-glass]:hover:bg-(--liquid-fill-over-glass) data-[surface=over-glass]:active:bg-(--liquid-fill-over-glass-pressed)",
        ].join(" "),

        // Bordered: kit `Bordered` neutral fill (iOS tertiary fill -> macOS 8%)
        outline: [
          "bg-(--liquid-fill-bordered-ios) text-foreground/90 active:bg-(--liquid-fill-bordered-ios-pressed)",
          "md:bg-(--liquid-fill-bordered-mac) md:hover:bg-(--liquid-fill-bordered-mac-hover) md:active:bg-(--liquid-fill-bordered-mac-pressed)",
          "data-[surface=over-glass]:bg-(--liquid-fill-over-glass) data-[surface=over-glass]:active:bg-(--liquid-fill-over-glass-pressed)",
        ].join(" "),
      },
      size: {
        // iOS 27 34px -> macOS 27 Regular 24px toolbar / segment
        sm: "h-[34px] min-w-[34px] gap-1 px-2.5 text-[15px] [&_svg:not([class*='size-'])]:size-4 md:h-6 md:min-w-6 md:px-2 md:text-[12px] md:[&_svg:not([class*='size-'])]:size-3.5",
        // iOS 27 44px HIG touch target -> macOS 27 Large 28px
        default:
          "h-11 min-w-11 gap-1.5 px-3 text-[16px] [&_svg:not([class*='size-'])]:size-[18px] md:h-7 md:min-w-7 md:gap-1 md:px-2.5 md:text-[13px] md:[&_svg:not([class*='size-'])]:size-4",
        // iOS 27 Toolbar 48pt -> macOS 27 XL 36px
        lg: "h-12 min-w-12 gap-2 px-3.5 text-[17px] [&_svg:not([class*='size-'])]:size-5 md:h-9 md:min-w-9 md:gap-1.5 md:px-3 md:text-[14px] md:[&_svg:not([class*='size-'])]:size-[18px]",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

type ToggleBaseProps = Omit<
  TogglePrimitive.Props,
  "onAnimationStart" | "onDrag" | "onDragStart" | "onDragEnd" | "style"
> & {
  style?: React.CSSProperties
}

export interface ToggleProps
  extends ToggleBaseProps,
    VariantProps<typeof toggleVariants> {
  /**
   * Renders the toggle as an Apple Liquid Glass `Regular - Small` control.
   * When pressed, an accent wash tints the glass. Disabled automatically on
   * an Over-Glass surface (no glass on glass).
   * @default true
   */
  glass?: boolean
  /**
   * Placement context from the Apple 27 UI Kits. Detected automatically from
   * the enclosing glass surface; pass it explicitly to override.
   */
  surface?: "content" | "over-glass"
  /** Disables Motion spring press animations. */
  disableMotion?: boolean
}

function Toggle({
  className,
  variant = "default",
  size = "default",
  glass: glassProp,
  surface: surfaceProp,
  disableMotion: disableMotionProp,
  disabled,
  children,
  ...props
}: ToggleProps) {
  const glass = useInheritedGlass(glassProp)
  const isMobile = useIsMobile()
  const reduceMotion = useLiquidReducedMotion(disableMotionProp)
  const onGlass = useOverGlass()
  const surface = surfaceProp ?? (onGlass ? "over-glass" : "content")
  const useGlass = glass && surface !== "over-glass"
  const shouldAnimate = !reduceMotion && !disabled
  // Icon-only toggles render as squares / circles (toolbar symbol buttons)
  const iconOnly = React.Children.toArray(children).every(
    (child) => React.isValidElement(child)
  )

  return (
    <MotionTogglePrimitive
      data-slot="toggle"
      data-variant={variant ?? "default"}
      data-size={size ?? "default"}
      data-surface={surface}
      data-glass={useGlass ? "" : undefined}
      data-icon-only={iconOnly ? "" : undefined}
      disabled={disabled}
      className={cn(
        toggleVariants({ variant: useGlass ? null : variant, size }),
        iconOnly && "aspect-square px-0 md:px-0",
        useGlass && [
          // The glass layer replaces the variant fill; washes sit between the
          // glass and the label
          "border-0 text-(--lq-text) dark:text-white",
          "after:pointer-events-none after:absolute after:inset-0 after:-z-5 after:rounded-[inherit] after:transition-colors after:duration-200",
          "hover:after:bg-white/10 active:after:bg-black/6 dark:hover:after:bg-white/6 dark:active:after:bg-white/16",
          // Pressed glass: the accent washes over the glass (kit `Tinted`)
          "data-pressed:bg-transparent! data-pressed:active:bg-transparent!",
          "data-pressed:after:bg-(--liquid-blue)/90! data-pressed:active:after:bg-(--liquid-blue-pressed)!",
          // Opacity on the host would make it a Backdrop Root and blank the glass
          "disabled:opacity-100 disabled:*:opacity-45 disabled:text-(--lq-text-dim)",
        ],
        className
      )}
      whileTap={shouldAnimate ? { scale: isMobile ? LIQUID_PRESS_SCALE.ios : LIQUID_PRESS_SCALE.macos } : undefined}
      transition={isMobile ? LIQUID_SPRINGS.iosPress : LIQUID_SPRINGS.macosPress}
      {...props}
    >
      {useGlass ? <LiquidSurfaceBackdrop size="small" /> : null}
      <OverGlass enabled={useGlass}>{children}</OverGlass>
    </MotionTogglePrimitive>
  )
}

export { Toggle, toggleVariants }
