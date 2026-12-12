import * as React from "react"
import { Slider as SliderPrimitive } from "@base-ui/react/slider"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"

import { useLiquidReducedMotion } from "@/components/ui/liquid-glass-provider"

import { useIsMobile } from "@/hooks/use-mobile"
import {
  buildLensMaps,
  clamp,
  CONVEX,
  createSpringLoop,
  LENS_LIGHT_ANGLE,
  LensFilter,
  lensProfile,
  lerp,
  spring,
  type LensMaps,
  type LensScale,
} from "@/components/ui/liquid-lens"
import {
  LiquidSurfaceBackdrop,
  useInheritedGlass,
  useOverGlass,
} from "@/components/ui/liquid-surface"
import { useLiquidGlLens, type LiquidGlOptics } from "@/components/ui/liquid-gl"

type SliderSize = "sm" | "default" | "lg"

const REST_SCALE = 0.6
const PRESS_SCALE = 1.0
const REST_RATIO = 0.4
const PRESS_RATIO = 0.9
const REST_FILL = 1
const PRESS_FILL = 0.14
const PRESS_FILL_NO_LENS = 0.72
const SPECULAR_OPACITY = 0.45
const SPECULAR_SATURATION = 7

const REST_THUMB_DIMS: Record<
  "mobile" | "desktop",
  Record<SliderSize, { w: number; h: number }>
> = {
  mobile: {
    sm: { w: 26, h: 17 },
    default: { w: 34, h: 22 },
    lg: { w: 40, h: 26 },
  },
  desktop: {
    sm: { w: 22, h: 14 },
    default: { w: 26, h: 16 },
    lg: { w: 32, h: 20 },
  },
}

const sliderTrackVariants = cva(
  [
    "relative isolate grow overflow-hidden rounded-full select-none",
    "data-horizontal:w-full data-vertical:h-full",
  ].join(" "),
  {
    variants: {
      size: {
        sm: "data-horizontal:h-[5px] md:data-horizontal:h-[4px] data-vertical:w-[5px] md:data-vertical:w-[4px]",
        default:
          "data-horizontal:h-[7px] md:data-horizontal:h-[5px] data-vertical:w-[7px] md:data-vertical:w-[5px]",
        lg: "data-horizontal:h-[10px] md:data-horizontal:h-[7px] data-vertical:w-[10px] md:data-vertical:w-[7px]",
      },
      glass: {
        false:
          "bg-[color-mix(in_srgb,rgb(137_137_143)_38%,var(--liquid-fill-base,var(--background)))] dark:bg-[color-mix(in_srgb,rgb(137_137_143)_44%,var(--liquid-fill-base,var(--background)))]",
        true:
          "bg-transparent shadow-[0_0_0_0.5px_rgba(0,0,0,0.06)] dark:shadow-[0_0_0_0.5px_rgba(255,255,255,0.16)]",
      },
    },
    defaultVariants: {
      size: "default",
      glass: false,
    },
  }
)

interface SliderLensThumbProps {
  index: number
  restW: number
  restH: number
  disabled?: boolean
  glass: boolean
  isMotionEnabled: boolean
  refraction: number
  dispersion: number
  curvature: number
}

function SliderLensThumb({
  index,
  restW,
  restH,
  disabled,
  glass,
  isMotionEnabled,
  refraction,
  dispersion,
  curvature,
}: SliderLensThumbProps) {
  const filterId = `liquid-slider-${React.useId().replace(/[^a-zA-Z0-9]/g, "")}`
  const thumbRef = React.useRef<HTMLDivElement | null>(null)
  const lensRef = React.useRef<HTMLSpanElement | null>(null)
  const scaleRef = React.useRef<LensScale | null>(null)
  const pointerDownRef = React.useRef(false)
  const hasLens = React.useRef(false)
  const [maps, setMaps] = React.useState<LensMaps | null>(null)

  const lensW = Math.round(restW / REST_SCALE)
  const lensH = Math.round(restH / REST_SCALE)
  const minDim = Math.min(lensW, lensH)
  const lensR = minDim / 2
  const bezel = 0.417 * lensR
  const intensity =
    refraction > 4 ? refraction / 24 : Math.max(0.1, refraction)
  const peak = 1.178 * minDim * intensity

  // The thumb's lens: WebGL2 wherever it exists, the SVG lens otherwise
  const lensOptics = React.useMemo<LiquidGlOptics>(
    () => ({
      radius: lensR,
      bezel,
      profile: lensProfile(CONVEX),
      curvature,
      peak: peak * REST_RATIO,
      blur: 0,
      rimFocus: 0,
      specularOpacity: SPECULAR_OPACITY,
      specularSaturation: SPECULAR_SATURATION,
      colouredRimOpacity: 1,
      dispersion,
      saturation: 1,
      lightAngle: LENS_LIGHT_ANGLE,
    }),
    [bezel, curvature, dispersion, lensR, peak]
  )
  const lens = useLiquidGlLens(glass && isMotionEnabled, lensOptics)
  const glLensRef = React.useRef(lens)
  glLensRef.current = lens
  const setLens = React.useCallback(
    (node: HTMLSpanElement | null) => {
      lensRef.current = node
      lens.ref(node)
    },
    [lens.ref]
  )

  React.useEffect(() => {
    if (lens.active) {
      hasLens.current = true
      setMaps(null)
      return
    }
    if (!glass || !isMotionEnabled || lens.renderer !== "svg") {
      hasLens.current = false
      setMaps(null)
      return
    }
    hasLens.current = true
    setMaps(
      buildLensMaps({
        width: lensW,
        height: lensH,
        radius: lensR,
        bezel,
        surface: CONVEX,
        curvature,
        dpr: Math.min(window.devicePixelRatio || 1, 3),
      })
    )
  }, [bezel, curvature, glass, isMotionEnabled, lens.active, lens.renderer, lensH, lensR, lensW])

  const press = React.useRef(spring(2000, 80)).current
  const peakRef = React.useRef(peak)
  peakRef.current = peak
  const motionRef = React.useRef(isMotionEnabled)
  motionRef.current = isMotionEnabled
  const glassRef = React.useRef(glass)
  glassRef.current = glass

  const paint = React.useCallback(() => {
    const t = motionRef.current ? press.value : 0
    const el = lensRef.current
    if (el) {
      if (glassRef.current) {
        el.style.scale = `${lerp(REST_SCALE, PRESS_SCALE, t)}`
        const floor = hasLens.current ? PRESS_FILL : PRESS_FILL_NO_LENS
        const alpha = clamp(lerp(REST_FILL, floor, t), 0, 1)
        el.style.backgroundColor = `rgba(255,255,255,${alpha})`
      } else {
        el.style.scale = `${lerp(REST_SCALE, REST_SCALE * 1.08, t)}`
        el.style.backgroundColor = `rgba(255,255,255,${REST_FILL})`
      }
    }
    if (motionRef.current && glassRef.current) {
      scaleRef.current?.set(peakRef.current * lerp(REST_RATIO, PRESS_RATIO, t))
      // The opaque resting thumb hides the lens: drawn only while it clears
      if (t > 0.001) glLensRef.current.paint(peakRef.current * lerp(REST_RATIO, PRESS_RATIO, t))
    }
  }, [press])

  const paintRef = React.useRef(paint)
  paintRef.current = paint
  const loopRef = React.useRef<ReturnType<typeof createSpringLoop> | null>(null)
  loopRef.current ??= createSpringLoop([press], () => paintRef.current())
  const loop = loopRef.current

  const syncPressState = React.useCallback(() => {
    const node = thumbRef.current
    if (!node || disabled || !motionRef.current) {
      loop.alive = false
      loop.settle(press, 0)
      return
    }
    const active =
      node.hasAttribute("data-dragging") || pointerDownRef.current
    // The slider moves the thumb, not a spring: its lens is drawn anew for as long as it is held
    loop.alive = active && glLensRef.current.active
    loop.settle(press, active ? 1 : 0)
  }, [disabled, loop, press])

  React.useEffect(() => {
    loop.reduced = !isMotionEnabled
    paintRef.current()
  }, [glass, isMotionEnabled, peak, loop])

  React.useEffect(() => {
    const node = thumbRef.current
    if (!node) return

    paintRef.current()
    const observer = new MutationObserver(() => {
      syncPressState()
    })
    observer.observe(node, {
      attributes: true,
      attributeFilter: ["data-dragging"],
    })

    const onGlobalRelease = () => {
      if (!pointerDownRef.current) return
      pointerDownRef.current = false
      syncPressState()
    }
    window.addEventListener("pointerup", onGlobalRelease)
    window.addEventListener("pointercancel", onGlobalRelease)

    return () => {
      observer.disconnect()
      window.removeEventListener("pointerup", onGlobalRelease)
      window.removeEventListener("pointercancel", onGlobalRelease)
      loop.stop()
    }
  }, [loop, syncPressState])

  return (
    <SliderPrimitive.Thumb
      ref={thumbRef}
      index={index}
      data-slot="slider-thumb"
      onPointerDown={() => {
        if (disabled || !isMotionEnabled) return
        pointerDownRef.current = true
        syncPressState()
      }}
      style={{ width: restW, height: restH }}
      className={cn(
        "relative z-10 block shrink-0 cursor-grab rounded-full outline-none select-none active:cursor-grabbing",
        "after:absolute after:-inset-2.5",
        "focus-visible:ring-3 focus-visible:ring-(--liquid-blue)/45 focus-visible:ring-offset-2 focus-visible:ring-offset-background",
        "disabled:pointer-events-none disabled:opacity-50"
      )}
    >
      {maps ? (
        <LensFilter
          id={filterId}
          maps={maps}
          width={lensW}
          height={lensH}
          scale={peak * REST_RATIO}
          blur={0}
          specularOpacity={SPECULAR_OPACITY}
          specularSaturation={SPECULAR_SATURATION}
          dispersion={dispersion}
          scaleRef={scaleRef}
        />
      ) : null}

      {/* Single pre-scaled CONVEX lens that swells and magnifies the rail underneath */}
      <span
        ref={setLens}
        data-slot="slider-lens"
        aria-hidden="true"
        className="pointer-events-none overflow-hidden will-change-transform"
        style={{
          position: "absolute",
          width: lensW,
          height: lensH,
          borderRadius: lensR,
          left: (restW - lensW) / 2,
          top: (restH - lensH) / 2,
          scale: REST_SCALE,
          backgroundColor: `rgba(255,255,255,${REST_FILL})`,
          boxShadow:
            "0 3px 14px rgba(0,0,0,0.12), inset 0 0.5px 1px rgba(255,255,255,0.45)",
          ...(maps
            ? {
                backdropFilter: `url(#${filterId})`,
                WebkitBackdropFilter: `url(#${filterId})`,
              }
            : null),
        }}
      >
        {lens.layer}
      </span>
    </SliderPrimitive.Thumb>
  )
}

export interface SliderProps
  extends SliderPrimitive.Root.Props,
    Omit<VariantProps<typeof sliderTrackVariants>, "glass"> {
  /**
   * Translucent Liquid Glass track and a thumb that turns into a lens while
   * held; `glass={false}` gives the opaque gray track and a solid thumb. The
   * range is the accent color either way.
   * @default true
   */
  glass?: boolean
  /**
   * Optional macOS-style evenly spaced tick marks along the track.
   * Pass a number (e.g. `5`) for explicit tick count, or `true` to derive from `step`.
   */
  ticks?: boolean | number
  /**
   * Disables press/drag liquid lens refraction and spring physics.
   */
  disableMotion?: boolean
  /**
   * Optical Snell refraction intensity multiplier for the magnifying Convex droplet (default `1`).
   */
  refraction?: number
  /**
   * Chromatic prism dispersion intensity on the droplet bezel (default `0.04`).
   */
  dispersion?: number
  /**
   * Spherical dome curvature across the magnifying lens (`0..1`, default `0.4`).
   */
  curvature?: number
}

function Slider({
  className,
  size = "default",
  glass: glassProp,
  ticks = false,
  disableMotion: disableMotionProp,
  refraction = 1,
  dispersion = 0.04,
  curvature = 0.4,
  defaultValue,
  value,
  min = 0,
  max = 100,
  step = 1,
  disabled,
  orientation = "horizontal",
  ...props
}: SliderProps) {
  const glass = useInheritedGlass(glassProp)
  // On a glass surface the track is flat and lets the surface's own glass through; the thumb
  // still turns into a lens under the finger
  const onGlass = useOverGlass()
  const glassTrack = glass && !onGlass
  const isMobile = useIsMobile()
  const reduceMotion = useLiquidReducedMotion(disableMotionProp)
  const isMotionEnabled = !reduceMotion

  const resolvedSize: SliderSize = size ?? "default"
  const isVertical = orientation === "vertical"

  const baseDims = REST_THUMB_DIMS[isMobile ? "mobile" : "desktop"][resolvedSize]
  const restW = isVertical ? baseDims.h : baseDims.w
  const restH = isVertical ? baseDims.w : baseDims.h

  const thumbCount = React.useMemo(() => {
    if (Array.isArray(value)) return Math.max(1, value.length)
    if (typeof value === "number") return 1
    if (Array.isArray(defaultValue)) return Math.max(1, defaultValue.length)
    if (typeof defaultValue === "number") return 1
    return 1
  }, [value, defaultValue])

  const tickCount = React.useMemo(() => {
    if (!ticks) return 0
    if (typeof ticks === "number") {
      return Math.max(2, Math.min(25, Math.round(ticks)))
    }
    if (step > 0 && max > min) {
      const derived = Math.round((max - min) / step) + 1
      if (derived >= 2 && derived <= 21) return derived
    }
    return 5
  }, [ticks, step, max, min])

  return (
    <SliderPrimitive.Root
      data-slot="slider"
      data-size={resolvedSize}
      data-glass={glass ? "true" : undefined}
      defaultValue={defaultValue}
      value={value}
      min={min}
      max={max}
      step={step}
      disabled={disabled}
      orientation={orientation}
      thumbAlignment="edge"
      className={cn(
        "group/slider relative select-none data-horizontal:w-full data-vertical:h-full",
        className
      )}
      {...props}
    >
      <SliderPrimitive.Control
        data-slot="slider-control"
        className={cn(
          // `isolate` contains the z-10 thumb within the slider
          "relative isolate flex cursor-pointer touch-none items-center select-none data-disabled:cursor-not-allowed data-disabled:opacity-45",
          "data-horizontal:w-full data-horizontal:py-3 md:data-horizontal:py-2.5",
          "data-vertical:h-full data-vertical:min-h-40 data-vertical:w-auto data-vertical:flex-col data-vertical:px-3 md:data-vertical:px-2.5"
        )}
      >
        <SliderPrimitive.Track
          data-slot="slider-track"
          className={cn(
            sliderTrackVariants({
              size: resolvedSize,
              glass: glassTrack,
            })
          )}
        >
          {glassTrack ? (
            // The groove is drawn by the glass layer: on the track it would lie under it
            <LiquidSurfaceBackdrop
              size="small"
              className="shadow-[inset_0_1px_2px_rgba(0,0,0,0.16),inset_0_0_0_10px_rgba(0,0,0,0.05),inset_0_-0.5px_0_rgba(255,255,255,0.45)] dark:shadow-[inset_0_1px_2px_rgba(0,0,0,0.4),inset_0_0_0_10px_rgba(255,255,255,0.08)]"
            />
          ) : null}
          <SliderPrimitive.Indicator
            data-slot="slider-range"
            className={cn(
              "rounded-full select-none data-horizontal:h-full data-vertical:w-full",
              "bg-(--liquid-blue)"
            )}
          />
        </SliderPrimitive.Track>

        {/* Optional macOS-style evenly spaced tick marks */}
        {tickCount > 0 ? (
          <span
            aria-hidden="true"
            data-slot="slider-ticks"
            className={cn(
              "pointer-events-none absolute flex justify-between",
              isVertical
                ? "inset-y-2 start-full ms-1.5 flex-col"
                : "inset-x-2 top-full -mt-1.5 flex-row"
            )}
          >
            {Array.from({ length: tickCount }, (_, i) => (
              <span
                key={i}
                className={cn(
                  "rounded-full bg-foreground/25 dark:bg-white/25",
                  isVertical ? "h-[1.5px] w-1.5" : "h-1.5 w-[1.5px]"
                )}
              />
            ))}
          </span>
        ) : null}

        {Array.from({ length: thumbCount }, (_, index) => (
          <SliderLensThumb
            key={index}
            index={index}
            restW={restW}
            restH={restH}
            disabled={disabled}
            glass={glass}
            isMotionEnabled={isMotionEnabled}
            refraction={refraction}
            dispersion={dispersion}
            curvature={curvature}
          />
        ))}
      </SliderPrimitive.Control>
    </SliderPrimitive.Root>
  )
}

export { Slider, sliderTrackVariants }
