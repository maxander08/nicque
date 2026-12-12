import * as React from "react"
import { Switch as SwitchPrimitive } from "@base-ui/react/switch"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"

import { useLiquidReducedMotion } from "@/components/ui/liquid-glass-provider"

import { useIsMobile } from "@/hooks/use-mobile"
import {
  buildLensMaps,
  clamp,
  createSpringLoop,
  LensFilter,
  lerp,
  LENS_LIGHT_ANGLE,
  lensProfile,
  LIP,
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

type SwitchSize = "sm" | "default" | "lg"
type SwitchVariant = "default" | "green" | "blue"

interface SwitchGeometry {
  trackW: number
  trackH: number
  pad: number
  lensW: number
  lensH: number
  lensR: number
  travel: number
  thumbLeft: number
  bezel: number
  blur: number
}

const REST_SCALE = 0.62
const PRESS_SCALE = 0.96
const REST_RATIO = 0.4
const PRESS_RATIO = 0.9
const REST_FILL = 1
const PRESS_FILL = 0.14
const PRESS_FILL_NO_LENS = 0.72
const DRAG_SLOP = 4
const OVERDRAG = 22
const SPECULAR_OPACITY = 0.55
const SPECULAR_SATURATION = 6

function createGeometry(
  trackW: number,
  trackH: number,
  restThumbW: number,
  restThumbH: number
): SwitchGeometry {
  const pad = (trackH - restThumbH) / 2
  const lensW = Math.round(restThumbW / REST_SCALE)
  const lensH = Math.round(restThumbH / REST_SCALE)
  const lensR = lensH / 2
  const travel = trackW - restThumbW - pad * 2
  const thumbLeft = pad - (lensW * (1 - REST_SCALE)) / 2
  const k = trackH / 67

  return {
    trackW,
    trackH,
    pad,
    lensW,
    lensH,
    lensR,
    travel,
    thumbLeft,
    bezel: 0.45 * lensR,
    blur: Math.max(0.05, 0.2 * k),
  }
}

const SWITCH_GEOMETRY: Record<
  "mobile" | "desktop",
  Record<SwitchSize, SwitchGeometry>
> = {
  mobile: {
    sm: createGeometry(46, 22, 26, 18),
    default: createGeometry(60, 28, 36, 24),
    lg: createGeometry(68, 32, 40, 28),
  },
  desktop: {
    sm: createGeometry(36, 18, 20, 14),
    default: createGeometry(42, 22, 24, 18),
    lg: createGeometry(52, 26, 30, 22),
  },
}

const switchVariants = cva(
  [
    // `isolate` contains the z-10 lens thumb within the switch
    "peer group/switch relative isolate inline-flex shrink-0 cursor-pointer items-center rounded-full outline-none select-none",
    "focus-visible:ring-3 focus-visible:ring-(--liquid-blue)/45 focus-visible:ring-offset-2 focus-visible:ring-offset-background",
    "aria-invalid:ring-3 aria-invalid:ring-destructive/30",
    "data-disabled:cursor-not-allowed data-disabled:opacity-45",
  ].join(" "),
  {
    variants: {
      size: {
        sm: "h-[22px] w-[46px] md:h-[18px] md:w-[36px]",
        default: "h-[28px] w-[60px] md:h-[22px] md:w-[42px]",
        lg: "h-[32px] w-[68px] md:h-[26px] md:w-[52px]",
      },
      variant: {
        default: "",
        green: "",
        blue: "",
      },
    },
    defaultVariants: {
      size: "default",
      variant: "default",
    },
  }
)

export interface SwitchProps
  extends Omit<SwitchPrimitive.Root.Props, "size">,
    VariantProps<typeof switchVariants> {
  /**
   * Translucent Liquid Glass track (the "on" accent becomes a softer wash over
   * the glass); `glass={false}` gives the opaque track. The lens thumb is the
   * same either way.
   * @default true
   */
  glass?: boolean
  /**
   * Optional subtle I / O accessibility glyphs inside the switch track.
   */
  showLabels?: boolean
  /**
   * Disables press/drag liquid lens refraction and spring physics.
   */
  disableMotion?: boolean
  /**
   * Optical Snell refraction intensity multiplier for the floating Lip droplet (default `1`).
   */
  refraction?: number
  /**
   * Chromatic prism dispersion intensity on the droplet bezel (default `0.15`).
   */
  dispersion?: number
  /**
   * Spherical dome curvature across the droplet window (`-1..1`, default `-0.38` for Apple concave zoom-out).
   */
  curvature?: number
}

function Switch({
  className,
  size = "default",
  variant = "default",
  glass: glassProp,
  showLabels = false,
  disableMotion: disableMotionProp,
  refraction = 1,
  dispersion = 0.15,
  curvature = -0.38,
  disabled,
  readOnly,
  onPointerDown,
  ...props
}: SwitchProps) {
  const glass = useInheritedGlass(glassProp)
  // On a glass surface the track is flat and lets the surface's own glass through; the thumb
  // still turns into a lens under the finger
  const onGlass = useOverGlass()
  const glassTrack = glass && !onGlass
  const isMobile = useIsMobile()
  const reduceMotion = useLiquidReducedMotion(disableMotionProp)
  const isMotionEnabled = !reduceMotion
  const isInteractive = !disabled && !readOnly

  const resolvedSize: SwitchSize = size ?? "default"
  const resolvedVariant: SwitchVariant = variant ?? "default"
  const geo = SWITCH_GEOMETRY[isMobile ? "mobile" : "desktop"][resolvedSize]
  const filterId = `liquid-switch-${React.useId().replace(/[^a-zA-Z0-9]/g, "")}`

  const intensity =
    refraction > 4 ? refraction / 24 : Math.max(0.1, refraction)
  const peak = 0.46 * geo.lensH * intensity
  const kShadow = geo.trackH / 67
  const restShadow = `0 ${(9 * kShadow).toFixed(2)}px ${(49 * kShadow).toFixed(2)}px rgba(0,0,0,0.1)`
  const draggingShadow =
    `${restShadow}, inset ${(2 * kShadow).toFixed(2)}px ${(7 * kShadow).toFixed(2)}px ${(24 * kShadow).toFixed(2)}px rgba(0,0,0,0.09),` +
    ` inset ${(-2 * kShadow).toFixed(2)}px ${(-7 * kShadow).toFixed(2)}px ${(24 * kShadow).toFixed(2)}px rgba(255,255,255,0.09)`

  const rootRef = React.useRef<HTMLSpanElement | null>(null)
  const thumbRef = React.useRef<HTMLSpanElement | null>(null)
  const accentRef = React.useRef<HTMLSpanElement | null>(null)
  const labelOnRef = React.useRef<HTMLSpanElement | null>(null)
  const scaleRef = React.useRef<LensScale | null>(null)
  const hasLens = React.useRef(false)
  const [maps, setMaps] = React.useState<LensMaps | null>(null)

  // The thumb's lens: WebGL2 wherever it exists, the SVG lens otherwise
  const lensOptics = React.useMemo<LiquidGlOptics>(
    () => ({
      radius: geo.lensR,
      bezel: geo.bezel,
      profile: lensProfile(LIP),
      curvature,
      peak: peak * REST_RATIO,
      blur: geo.blur,
      rimFocus: 0,
      specularOpacity: SPECULAR_OPACITY,
      specularSaturation: SPECULAR_SATURATION,
      colouredRimOpacity: 1,
      dispersion,
      saturation: 1,
      lightAngle: LENS_LIGHT_ANGLE,
    }),
    [curvature, dispersion, geo.bezel, geo.blur, geo.lensR, peak]
  )
  const lens = useLiquidGlLens(glass && isMotionEnabled, lensOptics)
  const lensRef = React.useRef(lens)
  lensRef.current = lens
  const setThumb = React.useCallback(
    (node: HTMLSpanElement | null) => {
      thumbRef.current = node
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
        width: geo.lensW,
        height: geo.lensH,
        radius: geo.lensR,
        bezel: geo.bezel,
        surface: LIP,
        curvature,
        dpr: Math.min(window.devicePixelRatio || 1, 3),
      })
    )
  }, [curvature, geo.bezel, geo.lensH, geo.lensR, geo.lensW, glass, isMotionEnabled, lens.active, lens.renderer])

  const engine = React.useRef({
    pos: spring(1000, 80),
    press: spring(2000, 80),
    tint: spring(1000, 80),
    dragging: false,
    moved: 0,
    startX: 0,
    startPos: 0,
    /** `-1` in right-to-left layouts, where the thumb travels leftwards. */
    dir: 1,
  }).current

  const metricsRef = React.useRef({
    travel: geo.travel,
    thumbLeft: geo.thumbLeft,
    peak,
    restShadow,
    draggingShadow,
    isMotionEnabled,
    glass,
  })
  metricsRef.current = {
    travel: geo.travel,
    thumbLeft: geo.thumbLeft,
    peak,
    restShadow,
    draggingShadow,
    isMotionEnabled,
    glass,
  }

  const paint = React.useCallback(() => {
    const { pos, press, tint, dragging } = engine
    const m = metricsRef.current
    const thumb = thumbRef.current
    const p = m.isMotionEnabled ? press.value : 0

    if (thumb) {
      // Logical inset, not a translate: it mirrors itself in right-to-left layouts
      thumb.style.insetInlineStart = `${m.thumbLeft + pos.value * m.travel}px`
      if (m.glass) {
        thumb.style.scale = `${lerp(REST_SCALE, PRESS_SCALE, p)}`
        const floor = hasLens.current ? PRESS_FILL : PRESS_FILL_NO_LENS
        const alpha = clamp(lerp(REST_FILL, floor, p), 0, 1)
        thumb.style.backgroundColor = `rgba(255,255,255,${alpha})`
        thumb.style.boxShadow = dragging ? m.draggingShadow : m.restShadow
      } else {
        thumb.style.scale = `${lerp(REST_SCALE, REST_SCALE * 1.06, p)}`
        thumb.style.backgroundColor = `rgba(255,255,255,${REST_FILL})`
        thumb.style.boxShadow = m.restShadow
      }
    }

    const tintAlpha = clamp(tint.value, 0, 1)
    if (accentRef.current) {
      accentRef.current.style.opacity = `${tintAlpha}`
    }
    if (labelOnRef.current) {
      labelOnRef.current.style.opacity = `${tintAlpha}`
    }
    if (m.isMotionEnabled && m.glass) {
      scaleRef.current?.set(m.peak * lerp(REST_RATIO, PRESS_RATIO, p))
      // The opaque resting thumb hides the lens: drawn only while it clears
      if (p > 0.001) lensRef.current.paint(m.peak * lerp(REST_RATIO, PRESS_RATIO, p))
    }
  }, [engine])

  const paintRef = React.useRef(paint)
  paintRef.current = paint
  const loopRef = React.useRef<ReturnType<typeof createSpringLoop> | null>(null)
  loopRef.current ??= createSpringLoop(
    [engine.pos, engine.press, engine.tint],
    () => paintRef.current()
  )
  const loop = loopRef.current

  React.useEffect(() => {
    loop.reduced = !isMotionEnabled
    paintRef.current()
  }, [isMotionEnabled, glass, geo.travel, peak, loop])

  React.useEffect(() => {
    const root = rootRef.current
    if (!root) return

    const read = () => (root.hasAttribute("data-checked") ? 1 : 0)
    engine.pos.value = engine.pos.target = read()
    engine.tint.value = engine.tint.target = engine.pos.value
    paintRef.current()

    const observer = new MutationObserver(() => {
      if (engine.dragging) return
      const next = read()
      loop.settle(engine.pos, next)
      loop.settle(engine.tint, next)
    })
    observer.observe(root, {
      attributes: true,
      attributeFilter: ["data-checked"],
    })

    return () => {
      observer.disconnect()
      loop.stop()
    }
  }, [engine, loop])

  const onPointerMove = React.useCallback(
    (event: PointerEvent) => {
      const m = metricsRef.current
      const dx = (event.clientX - engine.startX) * engine.dir
      engine.moved = Math.max(engine.moved, Math.abs(dx))
      if (engine.moved < DRAG_SLOP || !m.isMotionEnabled) return

      engine.dragging = true
      engine.pos.held = true
      const raw = engine.startPos + dx / Math.max(1, m.travel)
      const over = raw < 0 ? -raw : raw > 1 ? raw - 1 : 0
      engine.pos.value =
        Math.min(1, Math.max(0, raw)) + Math.sign(raw) * (over / OVERDRAG)
      engine.pos.velocity = 0
      loop.settle(engine.tint, engine.pos.value > 0.5 ? 1 : 0)
      loop.wake()
    },
    [engine, loop]
  )

  const finishDrag = React.useCallback(
    (cancelled: boolean) => {
      const root = rootRef.current
      window.removeEventListener("pointermove", onPointerMove)
      window.removeEventListener("pointerup", handleGlobalUp)
      window.removeEventListener("pointercancel", handleGlobalCancel)
      loop.settle(engine.press, 0)

      if (!engine.dragging || !root) return
      engine.dragging = false
      engine.pos.held = false

      const wants = engine.pos.value > 0.5 ? 1 : 0
      const current = root.hasAttribute("data-checked") ? 1 : 0

      loop.settle(engine.pos, current)
      loop.settle(engine.tint, current)

      if (cancelled || wants === current) {
        const swallow = (e: Event) => {
          e.preventDefault()
          e.stopPropagation()
        }
        root.addEventListener("click", swallow, { capture: true, once: true })
        setTimeout(() => {
          root.removeEventListener("click", swallow, { capture: true })
        }, 60)
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [engine, loop, onPointerMove]
  )

  const handleGlobalUp = React.useCallback(() => {
    finishDrag(false)
  }, [finishDrag])

  const handleGlobalCancel = React.useCallback(() => {
    finishDrag(true)
  }, [finishDrag])

  React.useEffect(() => {
    return () => {
      window.removeEventListener("pointermove", onPointerMove)
      window.removeEventListener("pointerup", handleGlobalUp)
      window.removeEventListener("pointercancel", handleGlobalCancel)
    }
  }, [handleGlobalCancel, handleGlobalUp, onPointerMove])

  const activeTrackColorClass = glassTrack
    ? cn(
        resolvedVariant === "blue"
          ? "bg-(--liquid-blue)/86"
          : resolvedVariant === "green"
            ? "bg-(--liquid-green)/84"
            : "bg-(--liquid-green)/84 md:bg-(--liquid-blue)/86",
        "shadow-[inset_0_1px_1px_rgba(255,255,255,0.4)]"
      )
    : resolvedVariant === "blue"
      ? "bg-(--liquid-blue)"
      : resolvedVariant === "green"
        ? "bg-(--liquid-green)"
        : "bg-(--liquid-green) md:bg-(--liquid-blue)"

  return (
    <SwitchPrimitive.Root
      ref={rootRef}
      data-slot="switch"
      data-size={resolvedSize}
      data-variant={resolvedVariant}
      data-glass={glass ? "true" : undefined}
      disabled={disabled}
      readOnly={readOnly}
      onPointerDown={(event) => {
        onPointerDown?.(event)
        if (event.defaultPrevented || !isInteractive || event.button !== 0) {
          return
        }
        event.currentTarget.setPointerCapture?.(event.pointerId)
        engine.moved = 0
        engine.startX = event.clientX
        engine.dir =
          getComputedStyle(event.currentTarget).direction === "rtl" ? -1 : 1
        engine.startPos = engine.pos.value
        if (isMotionEnabled) {
          loop.settle(engine.press, 1)
        }
        window.addEventListener("pointermove", onPointerMove)
        window.addEventListener("pointerup", handleGlobalUp)
        window.addEventListener("pointercancel", handleGlobalCancel)
      }}
      className={cn(
        switchVariants({ size: resolvedSize, variant: resolvedVariant }),
        isInteractive && isMotionEnabled && "touch-pan-y",
        className
      )}
      {...props}
    >
      {/* Sibling glass track layer so Root never traps Thumb backdrop-filter */}
      {glassTrack ? (
        <LiquidSurfaceBackdrop
          size="small"
          className="shadow-none"
        />
      ) : null}
      <span
        aria-hidden="true"
        data-slot="switch-track"
        className={cn(
          "pointer-events-none absolute inset-0 overflow-hidden rounded-full",
          glassTrack
            ? "shadow-[inset_0_1px_2px_rgba(0,0,0,0.12),0_0_0_0.5px_rgba(0,0,0,0.08),inset_0_-0.5px_0_rgba(255,255,255,0.5)] dark:shadow-[inset_0_1px_2px_rgba(0,0,0,0.45),0_0_0_0.5px_rgba(255,255,255,0.16)]"
            : "bg-[color-mix(in_srgb,rgb(148_148_159)_47%,var(--liquid-fill-base,var(--background)))] shadow-[inset_0_1px_2px_rgba(0,0,0,0.08)] dark:shadow-[inset_0_1px_2px_rgba(0,0,0,0.28)]"
        )}
      >
        <span
          ref={accentRef}
          aria-hidden="true"
          style={{ opacity: 0 }}
          className={cn(
            "pointer-events-none absolute inset-0 rounded-full",
            activeTrackColorClass
          )}
        />

        {showLabels ? (
          <span className="pointer-events-none absolute inset-0 flex items-center justify-between px-[7px]">
            <span
              ref={labelOnRef}
              style={{ opacity: 0 }}
              className="h-[8px] w-[1.5px] rounded-full bg-white/90"
            />
            <span className="size-[7px] rounded-full border-[1.5px] border-neutral-500/65 dark:border-white/45" />
          </span>
        ) : null}
      </span>

      {maps ? (
        <LensFilter
          id={filterId}
          maps={maps}
          width={geo.lensW}
          height={geo.lensH}
          scale={peak * REST_RATIO}
          blur={geo.blur}
          specularOpacity={SPECULAR_OPACITY}
          specularSaturation={SPECULAR_SATURATION}
          dispersion={dispersion}
          scaleRef={scaleRef}
        />
      ) : null}

      {/* Single pre-scaled capsule thumb that swells and melts into a LIP glass lens */}
      <SwitchPrimitive.Thumb
        ref={setThumb}
        data-slot="switch-thumb"
        className="pointer-events-none absolute z-10 overflow-hidden will-change-transform"
        style={{
          width: geo.lensW,
          height: geo.lensH,
          borderRadius: geo.lensR,
          insetInlineStart: geo.thumbLeft,
          top: geo.trackH / 2,
          translate: "0px -50%",
          scale: REST_SCALE,
          backgroundColor: `rgba(255,255,255,${REST_FILL})`,
          boxShadow: restShadow,
          ...(maps
            ? {
                backdropFilter: `url(#${filterId})`,
                WebkitBackdropFilter: `url(#${filterId})`,
              }
            : null),
        }}
      >
        {lens.layer}
      </SwitchPrimitive.Thumb>
    </SwitchPrimitive.Root>
  )
}

export { Switch, switchVariants }
