"use client"

import * as React from "react"
import { createPortal } from "react-dom"
import { cn } from "cn"

import {
  LiquidGlassMaterialContext,
  useLiquidGlass,
} from "@/components/ui/liquid-glass-provider"
import {
  BEVEL,
  buildLensMaps,
  decodeLensMaps,
  isLensMapsReady,
  LENS_LIGHT_ANGLE,
  LensFilter,
  type LensMaps,
} from "@/components/ui/liquid-lens"
import {
  getLiquidRenderer,
  LIQUID_PANEL_PROFILE,
  LIQUID_PANEL_PULL,
  LIQUID_RIM_PROFILE,
  useLiquidGl,
  type LiquidGlOptics,
  type LiquidRenderer,
} from "@/components/ui/liquid-gl"

/* -------------------------------------------------------------------------- */
/* Material                                                                   */
/* -------------------------------------------------------------------------- */

/**
 * Apple 27 UI Kit Liquid Glass size classes. Apple ships a single Liquid Glass
 * material whose optics scale with the surface: the larger it gets, the thicker
 * (more blur, softer scattering) it reads.
 *
 * - `small`: controls (glass `Button`, `Input`, `Textarea`) — `Regular - Small`
 * - `menu`: menus, popovers, tooltips, select lists — `Menus`
 * - `medium`: cards, toasts, calendars, command palette, dialogs, sheets, drawers — `Regular - Medium`
 * - `large`: full-height persistent surfaces (`Sidebar`) — `Regular - Large`
 */
export type LiquidGlassSize = "small" | "menu" | "medium" | "large"

/**
 * Sketch glass-blur specs from `Apple macOS 27 UI Kit` / `Apple iOS 27 UI Kit`
 * (`Liquid Glass/{Light,Dark}/Regular - Small|Medium|Large`, `Menus`, `Clear`).
 * `blur` is the Sketch radius at Regular; `distortion` is the kit's lens
 * distortion. The kits set `chromaticAberrationMultiplier: 0` on every style.
 */
const GLASS_SPECS: Record<LiquidGlassSize, { blur: number; distortion: number }> = {
  small: { blur: 6, distortion: 0.4 },
  menu: { blur: 20, distortion: 0.3 },
  medium: { blur: 24, distortion: 0.3 },
  large: { blur: 30, distortion: 0.3 },
}
/**
 * Backdrop blur (CSS `stdDeviation`, px) at Clear and at Tinted.
 *
 * Calibrated to Apple macOS 27 / iOS 27 Liquid Glass, scaling smoothly with
 * surface thickness from `small` (Sketch radius 6) up to `large` (Sketch radius
 * 30). Controls drawn with WebGL2 stay clear instead (`clearBlurPx`): frost over
 * a whole button hides the bend of its rim, and the button reads as frosted glass.
 */
// Mirrored as CSS tokens `--liquid-blur-{small,menu,medium,large}` (app/liquid-glass.css)
// for frost-only surfaces; keep both in sync.
const GLASS_BLUR: Record<LiquidGlassSize, { clear: number; tinted: number }> = {
  small: { clear: 1.1, tinted: 2.7 },
  menu: { clear: 1.6, tinted: 4 },
  medium: { clear: 1.8, tinted: 4.6 },
  large: { clear: 2.2, tinted: 5.4 },
}

const GLASS_RIM_BLUR_CLEAR: Record<LiquidGlassSize, number> = {
  small: 0.3,
  menu: 0.4,
  medium: 0.5,
  large: 0.6,
}

export interface LiquidGlassMaterial {
  /** Interior Gaussian blur (CSS `stdDeviation`, px) baked into the refraction filter. */
  blurPx: number
  /**
   * Lighter optical blur (`stdDeviation`, px) along the sculpted curved bezel
   * rim so edge refraction stays vividly legible while the body stays frosted.
   */
  rimBlurPx: number
  /**
   * Strength (`0..1`) of the crisper refracted bezel rim (`0.95` at Clear ->
   * `0.37` at Regular -> `0` at Tinted).
   */
  rimFocus: number
  /**
   * Refraction gain: `2.5` at Clear -> `1` at Regular -> `0.2` at Tinted.
   * Non-linearly amplified toward Clear so sliding left noticeably boosts the
   * optical glass bending just like Apple's native Liquid Glass.
   */
  refractionGain: number
  /** Peak bezel displacement per px of bezel width (panels, SVG lens). */
  displacementPerBezel: number
  /**
   * How far into the glass its very edge looks, per px of bezel width (WebGL2):
   * `1.45` at Clear -> `0.8` at Tinted. Near `1` and above, the page folds back
   * along the rim; the fill hides the bend by itself toward Tinted.
   */
  edgePull: number
  /** Blur (`stdDeviation`, px) of clear controls (WebGL2), see `clear`. */
  clearBlurPx: number
  /** Saturation of the page behind the glass; mirrors `--liquid-saturate`. */
  saturation: number
  /** White specular rim opacity (SVG lens). */
  specularOpacity: number
  /** Coloured (backdrop-saturated) rim opacity (SVG lens). */
  colouredRimOpacity: number
  /**
   * Opacity of the control fill layer (`small` only), applied to the opaque
   * `--lq-control-from` / `--lq-control-to` base colors. It follows the same
   * curve as the menu surface token (`--liquid-surface-menu-alpha`:
   * `0.18 + 0.76 * ease`), so a glass control and the popover it opens are
   * equally opaque at every tint. Panels use `--liquid-surface-*`.
   */
  fillOpacity: number
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v))
const round = (v: number, digits = 2) => Number(v.toFixed(digits))

/**
 * The single Liquid Glass material, continuous in `tint`
 * (`0` Clear -> `0.5` Regular (kit values) -> `1` Tinted) and scaled by size.
 * Every glass surface and control in the library resolves its optics here, so
 * a glass button, a glass field and the popover they sit next to are the same
 * material at every tint.
 */
export function getLiquidGlassMaterial(
  size: LiquidGlassSize,
  tint: number
): LiquidGlassMaterial {
  const t = clamp01(tint)
  const spec = GLASS_SPECS[size]
  // Perceptual ease-in, shared with the CSS `--liquid-glass-ease` token:
  // keeps Clear airy and shifts the balanced frosted veil to Regular (0.5)
  const ease = 0.1 * t + 0.9 * t * t
  const { clear, tinted } = GLASS_BLUR[size]
  const blurPx = clear + (tinted - clear) * t
  // Curved bezel stays optically crisper at Clear so bent light bands pop,
  // then dissolves into uniform frost as the slider approaches Tinted
  const rimClear = GLASS_RIM_BLUR_CLEAR[size]
  const rimBlurPx = rimClear + (tinted - rimClear) * t
  const rimFocus = 0.95 * Math.pow(1 - t, 1.35)

  // Clear shows strong liquid bending (2.5x), Regular = 1.0x, Tinted = 0.2x
  const inv = 1 - t
  const refractionGain = 0.2 + 0.9 * inv + 1.4 * inv * inv
  const displacementPerBezel = spec.distortion * 4 * refractionGain

  return {
    blurPx: round(blurPx, 1),
    rimBlurPx: round(rimBlurPx, 1),
    rimFocus: round(rimFocus, 3),
    refractionGain: round(refractionGain, 3),
    displacementPerBezel: round(displacementPerBezel, 3),
    edgePull: round(1.45 - t * 0.65, 3),
    clearBlurPx: round(0.3 + t * t * 0.8),
    saturation: round(1.2 + t * 0.2, 3),
    specularOpacity: round(0.68 - t * 0.42),
    colouredRimOpacity: round(0.85 - t * 0.65),
    // Control body wash: the menu surface curve (single ease, never applied
    // twice), so controls and overlays share one opacity at every tint
    fillOpacity: round(0.18 + 0.76 * ease, 3),
  }
}

/* -------------------------------------------------------------------------- */
/* Over-Glass context                                                         */
/* -------------------------------------------------------------------------- */

const OverGlassContext = React.createContext(false)

// Material inherited by glass-capable descendants that leave `glass` unset:
// `LiquidGlassMaterialContext` (from the provider) — `true` by default, the
// global `<LiquidGlassProvider glass>` / `<LiquidGlassConfig glass>`, and
// `false` inside an opaque (`glass={false}`) surface or group. Read it only
// inside functions: the provider imports this module indirectly (via Slider),
// so a module-level reference would hit the import cycle before it is defined.

/** Sets the material inherited by descendants that leave `glass` unset. */
function LiquidMaterial({
  glass,
  children,
}: {
  glass: boolean
  children?: React.ReactNode
}) {
  return (
    <LiquidGlassMaterialContext.Provider value={glass}>
      {children}
    </LiquidGlassMaterialContext.Provider>
  )
}

/**
 * Resolves a component's `glass` prop: an explicit value wins, otherwise the
 * material of the enclosing surface, else the global `glass` setting (glass
 * by default).
 */
function useInheritedGlass(glass?: boolean | null) {
  const inherited = React.useContext(LiquidGlassMaterialContext)
  return glass ?? inherited
}

/**
 * Marks its subtree as sitting on a Liquid Glass surface ("Over-Glass" in the
 * Apple 27 UI Kits). Glass surfaces (Dialog, Popover, Sheet, Drawer, glass Card,
 * Toast, ...) wrap their content in it, so controls inside automatically switch
 * from their own glass to the kit's flat Over-Glass fills — Apple never stacks
 * glass on glass.
 */
function OverGlass({
  enabled = true,
  opaque = false,
  children,
}: {
  enabled?: boolean
  /** The surface renders opaque (`glass={false}`): descendants inherit it. */
  opaque?: boolean
  children?: React.ReactNode
}) {
  const onGlass = useOverGlass()
  const material = useInheritedGlass()
  // (Off, it passes on what is around it: the content keeps its state when `glass` changes)
  return (
    <OverGlassContext.Provider value={enabled || onGlass}>
      <LiquidMaterial glass={enabled ? !opaque : material}>{children}</LiquidMaterial>
    </OverGlassContext.Provider>
  )
}

/** `true` when rendered inside a Liquid Glass surface (`<OverGlass>`). */
function useOverGlass() {
  return React.useContext(OverGlassContext)
}

/* -------------------------------------------------------------------------- */
/* Refraction                                                                 */
/* -------------------------------------------------------------------------- */

export interface LiquidRefractionOptions {
  /** Material size class. @default "medium" */
  size?: LiquidGlassSize
  /**
   * Corner radius in CSS px, or `"auto"` to read the element's computed
   * `border-top-left-radius` (clamped to a capsule).
   * @default 26
   */
  radius?: number | "auto"
  /** Width of the sculpted bezel band in CSS px. @default 22 */
  bezel?: number
  /**
   * Bezel width as a fraction of the corner radius (overrides `bezel`), the
   * geometry of the Tabs / Slider / Switch lenses (`0.42..0.48 * r`).
   */
  bezelRatio?: number
  /**
   * Spherical dome across the whole lens (`-1..1`, `> 0` magnifies), so the
   * backdrop bends through the entire control, not only along the rim.
   * @default 0
   */
  curvature?: number
  /**
   * Peak displacement as a fraction of the shorter side at Regular (scaled by
   * the material's `refractionGain`). Defaults to the bezel-based panel optics.
   */
  peakRatio?: number
  /** Refraction intensity multiplier. @default 1 */
  refraction?: number
  /** Chromatic dispersion along the bezel rim (the kits use none). @default 0 */
  dispersion?: number
  /** Keep the bottom edge square/open. @default false */
  openBottom?: boolean
  /**
   * Clear glass (WebGL2): the page shows through almost sharp, so its bend along
   * the rim is visible. Off for text fields, whose text needs the frost behind it.
   * @default true for `small` glass
   */
  clear?: boolean
  /**
   * Caps the peak displacement to `height * heightRatio` so short controls
   * bend proportionally instead of warping.
   */
  heightRatio?: number
  /** Snap the measured size to this step (px) before rebuilding maps. @default 4 */
  quantize?: number
  /** Map resolution multiplier. @default 1 */
  dpr?: number
  /** @default true */
  enabled?: boolean
  /**
   * Draw with the WebGL2 renderer (every engine), falling back to the SVG lens
   * (Chromium) / frost without WebGL2. `false` skips WebGL2.
   * @default true
   */
  webgl?: boolean
}

/**
 * Width of the bending rim (WebGL2), as a fraction of the glass's shorter side
 * and at most this many px. On a control the two rims leave a clear middle for
 * the label. How far the rim looks into the glass goes by this width.
 */
const GL_RIM = {
  control: { ratio: 0.34, max: 17 },
  panel: { ratio: 0.3, max: 26 },
}
/** A larger panel is thicker glass: it looks no further in, but bends over a wider band. */
const GL_THICK_RIM = { ratio: 0.16, max: 64 }

/** Tint quantization for the refraction filter (0.02 steps). */
const TINT_STEPS = 50

/** Tint-driven `<LensFilter>` attributes held by one double-buffer slot. */
interface FilterParams {
  key: string
  scale: number
  blur: number
  rimBlur: number
  rimFocus: number
  specularOpacity: number
  colouredRimOpacity: number
  dispersion: number
}

/**
 * Double-buffered SVG filter switching.
 *
 * Chromium does not repaint a `backdrop-filter: url(#id)` when the referenced
 * filter's attributes change, and re-pointing it at a *new* filter id repaints
 * with a frame or two of missing refraction (the fresh resource and its
 * `feImage` maps are not ready yet), which flickers while dragging the tint.
 * Two filters therefore stay mounted: new params are written into the idle one
 * (unreferenced, so it can change freely) and, once that has been painted, the
 * surface switches its reference to it. Every switch targets a filter that is
 * already resolved, so the glass updates smoothly without flashing.
 */
function useFilterDoubleBuffer(params: FilterParams) {
  const [slots, setSlots] = React.useState<{
    params: [FilterParams, FilterParams]
    active: 0 | 1
  }>(() => ({ params: [params, params], active: 0 }))
  const frameRef = React.useRef(0)
  const latest = React.useRef(params)
  latest.current = params

  React.useEffect(() => () => cancelAnimationFrame(frameRef.current), [])

  React.useEffect(() => {
    const { params: buffered, active } = slots
    if (buffered[active].key === params.key) return
    const idle = (1 - active) as 0 | 1
    if (buffered[idle].key !== params.key) {
      // Write the idle (unreferenced) filter first
      setSlots((s) => {
        const next: [FilterParams, FilterParams] = [s.params[0], s.params[1]]
        next[(1 - s.active) as 0 | 1] = latest.current
        return { ...s, params: next }
      })
      return
    }
    if (frameRef.current) return
    // Let the idle filter's new attributes paint once, then point at it
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = requestAnimationFrame(() => {
        frameRef.current = 0
        setSlots((s) => ({ ...s, active: (1 - s.active) as 0 | 1 }))
      })
    })
  }, [params.key, slots])

  return slots
}

export interface LiquidRefraction {
  /** SVG filter id to reference from `backdrop-filter: url(#id)`. */
  filterId: string
  /** `true` once the SDF filter is ready (Chromium only). */
  refracting: boolean
  /** The `<LensFilter>` SVG node to mount (in place or via a portal). */
  filter: React.ReactNode
  /** Resolved material for the current `tint`. */
  material: LiquidGlassMaterial
  /** `backdrop-filter` value: SDF refraction, or frosted blur where unsupported. */
  backdropFilter: string
  /** How this glass refracts (never `webgl` when the `webgl` option is off). */
  renderer: LiquidRenderer
  /** Optics for the WebGL2 renderer (`renderer === "webgl"`). */
  glOptics: LiquidGlOptics | null
}

/**
 * Measures an element and builds its rounded-rect SDF bezel refraction filter
 * from the shared Liquid Glass material, continuously driven by
 * `LiquidGlassProvider` (`tint`: 0 Clear <-> 1 Tinted).
 */
export function useLiquidRefraction(
  element: HTMLElement | null,
  {
    size = "medium",
    radius = 26,
    bezel = 22,
    bezelRatio,
    curvature = 0,
    peakRatio,
    refraction = 1,
    dispersion = 0,
    openBottom = false,
    clear = size === "small",
    heightRatio,
    quantize = 4,
    dpr = 1,
    enabled = true,
    webgl = true,
  }: LiquidRefractionOptions = {}
): LiquidRefraction {
  const { tint: rawTint } = useLiquidGlass()
  // Quantized so a tint drag switches filters at most every 0.02
  const tint = Math.round(clamp01(rawTint) * TINT_STEPS) / TINT_STEPS
  const material = getLiquidGlassMaterial(size, tint)
  const baseId = `liquid-surface-${React.useId().replace(/[^a-zA-Z0-9]/g, "")}`
  const [box, setBox] = React.useState<{
    w: number
    h: number
    r: number
  } | null>(null)
  const [renderer, setRenderer] = React.useState<LiquidRenderer>("frost")
  const canRefract = renderer === "svg"

  React.useLayoutEffect(() => {
    if (!enabled || !element) return
    setRenderer(getLiquidRenderer(webgl))
    const step = Math.max(1, quantize)

    const update = () => {
      // Layout (border-box) size: unaffected by padding or open/close transforms
      const qw = Math.max(2, Math.round(element.offsetWidth / step) * step)
      const qh = Math.max(2, Math.round(element.offsetHeight / step) * step)
      if (qw <= 4 || qh <= 4) return
      const r =
        radius === "auto"
          ? Number.parseFloat(getComputedStyle(element).borderTopLeftRadius) ||
            0
          : radius
      setBox((prev) =>
        prev && prev.w === qw && prev.h === qh && prev.r === r
          ? prev
          : { w: qw, h: qh, r }
      )
    }

    update()
    const ro = new ResizeObserver(update)
    ro.observe(element)
    return () => ro.disconnect()
  }, [element, enabled, quantize, radius, webgl])

  const clampedR = box
    ? Math.min(box.r, box.w / 2, openBottom ? box.h : box.h / 2)
    : 0
  const clampedBezel = box
    ? bezelRatio
      ? Math.max(2, Math.min(bezelRatio * clampedR, clampedR))
      : clampedR > 0
        ? Math.max(4, Math.min(bezel, clampedR, Math.min(box.w, box.h) / 3))
        : 0
    : bezel

  const maps = React.useMemo(() => {
    if (!enabled || !box || !canRefract) return null
    return buildLensMaps({
      width: box.w,
      height: box.h,
      radius: clampedR,
      bezel: clampedBezel,
      surface: BEVEL,
      curvature,
      lightAngle: LENS_LIGHT_ANGLE,
      openBottom,
      dpr,
    })
  }, [box, canRefract, clampedBezel, clampedR, curvature, dpr, enabled, openBottom])

  const [committedMaps, setCommittedMaps] = React.useState<LensMaps | null>(null)

  React.useEffect(() => {
    if (!maps) {
      setCommittedMaps(null)
      return
    }
    if (isLensMapsReady(maps)) {
      setCommittedMaps(maps)
      return
    }
    let cancelled = false
    void decodeLensMaps(maps).then(() => {
      if (!cancelled) {
        setCommittedMaps(maps)
      }
    })
    return () => {
      cancelled = true
    }
  }, [maps])

  const activeMaps = !maps ? null : isLensMapsReady(maps) ? maps : committedMaps

  const peak =
    (peakRatio && box
      ? peakRatio * Math.min(box.w, box.h) * material.refractionGain
      : material.displacementPerBezel * clampedBezel) * refraction
  const scalePx = round(
    heightRatio && box ? Math.min(peak, box.h * heightRatio) : peak,
    1
  )
  const activeDispersion =
    tint < 0.85 ? round(dispersion * (1 - tint * 0.65), 3) : 0

  const { params: buffered, active } = useFilterDoubleBuffer({
    key: `${scalePx}|${material.blurPx}|${material.rimBlurPx}|${material.rimFocus}|${material.specularOpacity}|${material.colouredRimOpacity}|${activeDispersion}`,
    scale: scalePx,
    blur: material.blurPx,
    rimBlur: material.rimBlurPx,
    rimFocus: material.rimFocus,
    specularOpacity: material.specularOpacity,
    colouredRimOpacity: material.colouredRimOpacity,
    dispersion: activeDispersion,
  })
  const filterId = `${baseId}-${active}`

  const filter =
    activeMaps && box ? (
      <>
        {buffered.map((p, i) => (
          <LensFilter
            key={i}
            id={`${baseId}-${i}`}
            maps={activeMaps}
            width={box.w}
            height={box.h}
            scale={p.scale}
            blur={p.blur}
            rimBlur={p.rimBlur}
            rimFocus={p.rimFocus}
            specularOpacity={p.specularOpacity}
            specularSaturation={5}
            colouredRimOpacity={p.colouredRimOpacity}
            dispersion={p.dispersion}
          />
        ))}
      </>
    ) : null

  // WebGL2 glass bends the page the way a thick rounded edge does: the last few
  // px look far into the glass, so the page folds back along the rim and the
  // middle stays calm. The rim light is drawn above the fill (`liquidRimLightClassName`),
  // not here, where the fill would cover it.
  const isControlOptics = size === "small"
  const side = box ? Math.min(box.w, box.h) : 0
  const rimOf = (rim: { ratio: number; max: number }) => Math.min(side * rim.ratio, rim.max)
  const glRim = rimOf(isControlOptics ? GL_RIM.control : GL_RIM.panel)
  const glBezel = round(isControlOptics ? glRim : Math.max(glRim, rimOf(GL_THICK_RIM)), 1)
  const glPull = round(glRim * material.edgePull * (isControlOptics ? 1 : LIQUID_PANEL_PULL) * refraction, 1)
  const glOptics = React.useMemo<LiquidGlOptics | null>(
    () =>
      renderer === "webgl" && enabled && box
        ? {
            radius: clampedR,
            bezel: glBezel,
            profile: isControlOptics ? LIQUID_RIM_PROFILE : LIQUID_PANEL_PROFILE,
            // No dome: it folds the page at the ends of a short control, and what lies still
            // behind a panel would creep as the panel scrolls over it
            curvature: 0,
            // The shader pulls by half the peak (`feDisplacementMap`'s scale)
            peak: glPull * 2,
            blur: clear ? material.clearBlurPx : material.blurPx,
            rimFocus: 0,
            rimSoftness: round(clear ? 0.35 : Math.max(0.35, material.blurPx * 0.35)),
            specularOpacity: 0,
            specularSaturation: 1,
            colouredRimOpacity: 0,
            dispersion: activeDispersion,
            saturation: material.saturation,
            lightAngle: LENS_LIGHT_ANGLE,
            openBottom,
          }
        : null,
    [
      activeDispersion,
      box,
      clampedR,
      clear,
      enabled,
      glBezel,
      glPull,
      isControlOptics,
      material.blurPx,
      material.clearBlurPx,
      material.saturation,
      openBottom,
      renderer,
    ]
  )

  const refracting = filter !== null || glOptics !== null
  // Same saturation on every tier; frosted fallback adds slight extra blur
  // to stand in for the missing lens on Safari / Firefox
  const frost = `blur(${round(material.blurPx * 1.25, 1)}px) saturate(var(--liquid-saturate, 1.35))`
  const backdropFilter = filter
    ? `url(#${filterId}) saturate(var(--liquid-saturate, 1.35))`
    : frost

  return {
    filterId,
    refracting,
    filter,
    material,
    backdropFilter,
    renderer,
    glOptics,
  }
}

/* -------------------------------------------------------------------------- */
/* Control glass (Button / Input / Textarea)                                  */
/* -------------------------------------------------------------------------- */

/**
 * Shared optics for `small` control glass (glass `Button`, `SelectTrigger`,
 * `Input`, `Textarea`, `Toggle`, `ButtonGroup glass`): a sculpted cubic bevel plus
 * a magnifying dome across the whole control so the softly diffused backdrop
 * bends unmistakably at Clear and calms down toward Tinted.
 */
const CONTROL_REFRACTION: LiquidRefractionOptions = {
  size: "small",
  radius: "auto",
  bezelRatio: 0.6,
  curvature: 0.28,
  peakRatio: 0.38,
  heightRatio: 0.95,
  // 1px steps keep the thin rim aligned with the control edge
  quantize: 1,
  dpr: 2,
}

/** Gentle whole-surface lens dome per overlay size class. */
const PANEL_CURVATURE: Record<Exclude<LiquidGlassSize, "small">, number> = {
  menu: 0.11,
  medium: 0.09,
  large: 0.07,
}

/**
 * Rim light of a glass surface (the kits' inner shadows): brightest along the top
 * and bottom, leaning to the upper left with an echo on the lower right, and a
 * faint line all around. It belongs above the glass fill, which would dull it.
 */
export const liquidRimLightClassName =
  "shadow-[inset_0.75px_1.25px_0.75px_-0.5px_rgba(255,255,255,0.95),inset_-0.75px_-1.25px_0.75px_-0.5px_rgba(255,255,255,0.7),inset_0_0_0_0.5px_rgba(255,255,255,0.35)] dark:shadow-[inset_0.75px_1.25px_0.75px_-0.5px_rgba(255,255,255,0.46),inset_-0.75px_-1.25px_0.75px_-0.5px_rgba(255,255,255,0.32),inset_0_0_0_0.5px_rgba(255,255,255,0.1)]"

/**
 * Fill + rim classes for `small` control glass, shared by glass `Button`s and
 * glass text fields so they read as one material side by side: an opaque
 * `--lq-control-from` -> `--lq-control-to` base (the menu / panel surface
 * colors, with a faint lift in dark mode) washed in at `--lq-glass-fill`
 * opacity, the hairline and rim light of the menu surfaces and a soft drop
 * shadow. Override the two base colors inline to tint a control (e.g. the
 * prominent accent `Button`).
 */
const liquidControlBaseVars =
  "[--lq-control-from:rgb(255_255_255)] [--lq-control-to:rgb(248_249_252)] dark:[--lq-control-from:rgb(36_36_42)] dark:[--lq-control-to:rgb(28_28_32)]"

// Same hairline and rim light as the panels (`liquidRimLightClassName`), a lift
// scaled down for control size and, in light mode, the kit's darker top and sides
// (they give a clear capsule its volume)
const liquidControlRim =
  "shadow-[0_6px_16px_-6px_rgba(0,0,0,0.16),0_1px_4px_rgba(0,0,0,0.06),0_0_0_0.5px_rgba(0,0,0,0.08),inset_0.75px_1px_0.5px_-0.25px_rgba(255,255,255,0.95),inset_-0.75px_-1px_0.5px_-0.25px_rgba(255,255,255,0.8),inset_0_9px_9px_-9px_rgba(0,0,0,0.13),inset_9px_0_9px_-9px_rgba(0,0,0,0.11),inset_-9px_0_9px_-9px_rgba(0,0,0,0.11)] dark:shadow-[0_8px_20px_-6px_rgba(0,0,0,0.5),0_0_0_0.5px_rgba(255,255,255,0.14),inset_0.75px_1px_0.5px_-0.25px_rgba(255,255,255,0.58),inset_-0.75px_-1px_0.5px_-0.25px_rgba(255,255,255,0.4),inset_0_0_0_0.5px_rgba(255,255,255,0.1)]"

// Opaque controls (`glass={false}` groups) are no lens: a hairline and a plain top
// catch light only
const liquidControlOpaqueRim =
  "shadow-[0_6px_16px_-6px_rgba(0,0,0,0.16),0_1px_4px_rgba(0,0,0,0.06),0_0_0_0.5px_rgba(0,0,0,0.08),inset_0_1px_0_rgba(255,255,255,0.92)] dark:shadow-[0_8px_20px_-6px_rgba(0,0,0,0.5),0_0_0_0.5px_rgba(255,255,255,0.16),inset_0_1px_0_rgba(255,255,255,0.2)]"

export const liquidControlGlassClassName = cn(
  liquidControlBaseVars,
  "bg-[linear-gradient(135deg,color-mix(in_srgb,var(--lq-control-from)_calc(var(--lq-glass-fill,0.39)*100%),transparent),color-mix(in_srgb,var(--lq-control-to)_calc(var(--lq-glass-fill,0.39)*100%),transparent))]",
  liquidControlRim
)

/**
 * Kernel frost (blur + saturation) per size class, driven by the
 * `--liquid-blur-*` tokens that mirror `getLiquidGlassMaterial()`'s blur. For
 * glass that has no SDF lens (frost-only panels, bars, badges).
 */
export const liquidFrostClassName: Record<LiquidGlassSize, string> = {
  small:
    "[backdrop-filter:blur(var(--liquid-blur-small))_saturate(var(--liquid-saturate))]",
  menu: "[backdrop-filter:blur(var(--liquid-blur-menu))_saturate(var(--liquid-saturate))]",
  medium:
    "[backdrop-filter:blur(var(--liquid-blur-medium))_saturate(var(--liquid-saturate))]",
  large:
    "[backdrop-filter:blur(var(--liquid-blur-large))_saturate(var(--liquid-saturate))]",
}

/**
 * Control glass applied straight onto an element that hosts its own states
 * (bar triggers, badges): the same base color, fill curve
 * (`--liquid-surface-menu-alpha` = `fillOpacity`) and rim as
 * `liquidControlGlassClassName`, as a flat `background-color` so state
 * classes (`data-popup-open:bg-*`) can override it, plus `small` frost. Add
 * `liquidControlSurfaceHoverClassName` for interactive hosts.
 */
export const liquidControlSurfaceClassName = cn(
  liquidControlBaseVars,
  "bg-[color-mix(in_srgb,var(--lq-control-from)_calc(var(--liquid-surface-menu-alpha,0.39)*100%),transparent)]",
  liquidControlRim,
  liquidFrostClassName.small
)

/** Hover state for `liquidControlSurfaceClassName`: 10% more fill. */
export const liquidControlSurfaceHoverClassName =
  "hover:bg-[color-mix(in_srgb,var(--lq-control-from)_calc(min(1,var(--liquid-surface-menu-alpha,0.39)+0.1)*100%),transparent)]"

/**
 * The hover / focus washes of glass fields again, as `--lq-field-wash`: a field
 * drawn with WebGL2 shows its bent page as a background image, which a
 * `background-color` cannot cover, so the wash is a layer above it.
 */
export const liquidFieldWashClassName =
  "hover:[--lq-field-wash:rgb(255_255_255/0.1)] focus-visible:[--lq-field-wash:rgb(255_255_255/0.08)] dark:hover:[--lq-field-wash:rgb(255_255_255/0.06)] dark:focus-visible:[--lq-field-wash:rgb(255_255_255/0.05)]"

/** `liquidControlGlassClassName`'s fill, as a CSS value (a field's layers are set inline). */
const CONTROL_FILL_IMAGE =
  "linear-gradient(135deg, color-mix(in srgb, var(--lq-control-from) calc(var(--lq-glass-fill, 0.39) * 100%), transparent), color-mix(in srgb, var(--lq-control-to) calc(var(--lq-glass-fill, 0.39) * 100%), transparent))"

/**
 * Repaints a glass element's own fill and rim above the lens canvas right before it. Not there
 * until the canvas has its first frame: over the bare frost the fill would be there twice.
 * (By `display`: `visible` would show it in a glass layer that is itself `invisible`.)
 */
const liquidRepaintClassName = "hidden [[data-ready]+&]:block"

/**
 * Surface classes for glass text fields: control glass plus hover / focus washes
 * and the glass secondary label. Pair with `useLiquidFieldRefraction()`.
 */
export const liquidFieldGlassClassName = cn(
  // (The lens lies between the field's own background and what is in it)
  "relative isolate",
  liquidControlGlassClassName,
  "hover:bg-white/10 focus-visible:bg-white/8 dark:hover:bg-white/6 dark:focus-visible:bg-white/5",
  liquidFieldWashClassName,
  "placeholder:text-(--lq-text-dim)"
)

export interface LiquidFieldRefraction<T extends HTMLElement> {
  /** Callback ref for the field (also forwards to the caller's own `ref`). */
  ref: React.RefCallback<T>
  /**
   * Inline control material: `backdrop-filter` plus `--lq-glass-fill`, the
   * fill opacity consumed by `liquidFieldGlassClassName`. `undefined` when off.
   */
  style: React.CSSProperties | undefined
  /** The lens inside the field, or its SVG `<filter>`; render it next to the field. */
  portal: React.ReactNode
}

/** A form element cannot hold the lens: it is shown as the bottom layer of its background. */
const isFormField = (node: Element | null) =>
  node !== null && /^(INPUT|TEXTAREA|SELECT)$/.test(node.tagName)

/** The layers of a form element's background: hover / focus wash, fill, then the bent page. */
const fieldBackground = (...images: (string | null)[]) =>
  [
    "linear-gradient(var(--lq-field-wash, transparent), var(--lq-field-wash, transparent))",
    CONTROL_FILL_IMAGE,
    ...images.filter(Boolean).map((image) => `url("${image}")`),
  ].join(", ")

/**
 * Small-glass refraction applied straight onto a field: the DOM stays a single element, and
 * the optics are exactly those of `<LiquidSurfaceBackdrop size="small">` used by glass buttons.
 *
 * A field that can have children (a search bar, a code box) holds the lens like any other glass.
 * `<input>` / `<textarea>` cannot, so their lens is drawn into a detached canvas and shown as
 * the bottom layer of their background. Without WebGL2 the lens is a `backdrop-filter`, its SVG
 * `<filter>` portaled to `document.body`.
 */
export function useLiquidFieldRefraction<T extends HTMLElement>(
  enabled: boolean,
  forwardedRef?: React.Ref<T>
): LiquidFieldRefraction<T> {
  const [node, setNode] = React.useState<T | null>(null)
  const { filter, material, backdropFilter, glOptics } = useLiquidRefraction(
    node,
    { ...CONTROL_REFRACTION, clear: false, enabled }
  )
  const drawsGl = glOptics !== null
  const asImage = isFormField(node)
  const [canvas, setCanvas] = React.useState<HTMLCanvasElement | null>(null)
  React.useLayoutEffect(() => {
    if (drawsGl && asImage) setCanvas((c) => c ?? document.createElement("canvas"))
  }, [asImage, drawsGl])

  // The image is set in the frame it was drawn for, and as a `data:` URL: that one is there at
  // once, where a `blob:` URL first loads and leaves the field without its lens while it scrolls
  const [imageReady, setImageReady] = React.useState(false)
  const images = React.useRef<{ shown: string | null; loading: boolean }>({
    shown: null,
    loading: false,
  })
  const onFrame = React.useCallback(
    (drawn: HTMLCanvasElement) => {
      if (!node) return
      const state = images.current
      const image = drawn.toDataURL()
      // (Engines that load it later keep showing the last one that has arrived, under it)
      node.style.backgroundImage = fieldBackground(image, state.shown)
      if (state.loading) return
      state.loading = true
      const probe = new Image()
      const loaded = () => {
        state.loading = false
        state.shown = image
        setImageReady(true)
      }
      probe.src = image
      probe.decode().then(loaded, loaded)
    },
    [node]
  )
  React.useLayoutEffect(() => {
    if (!drawsGl || !asImage || !node) return
    const state = images.current
    return () => {
      node.style.removeProperty("background-image")
      state.shown = null
      setImageReady(false)
    }
  }, [asImage, drawsGl, node])

  const gl = useLiquidGl(canvas, node, glOptics, {
    enabled: drawsGl,
    // (Its blur hides the difference, and every frame of a scroll turns the canvas into an image)
    maxDpr: asImage ? 1 : undefined,
    onFrame: asImage ? onFrame : undefined,
  })
  const ready = drawsGl && (asImage ? imageReady : gl.ready)

  const ref = React.useCallback(
    (element: T | null) => {
      // Ignore detach (`null`) so a changing caller ref never toggles state
      if (element) setNode(element)
      if (typeof forwardedRef === "function") {
        forwardedRef(element)
      } else if (forwardedRef) {
        forwardedRef.current = element
      }
    },
    [forwardedRef]
  )

  let portal: React.ReactNode = null
  if (filter) portal = createPortal(filter, document.body)
  else if (node && glOptics && !asImage) {
    // Over the field's border too, which is repainted with its fill and rim
    const inset = `${-node.clientTop}px ${-node.clientLeft}px`
    portal = createPortal(
      <>
        <canvas
          ref={setCanvas}
          aria-hidden="true"
          data-liquid-gl=""
          className="pointer-events-none absolute -z-10 rounded-[inherit]"
          style={{
            inset,
            width: `calc(100% + ${node.clientLeft * 2}px)`,
            height: `calc(100% + ${node.clientTop * 2}px)`,
          }}
        />
        <span
          aria-hidden="true"
          data-liquid-gl=""
          className={cn(
            "pointer-events-none absolute -z-10 rounded-[inherit] [background:inherit] [border:inherit] [box-shadow:inherit]",
            liquidRepaintClassName
          )}
          // (What its shadow casts outside the field is already there)
          style={{ inset, clipPath: `inset(0 round ${glOptics.radius}px)` }}
        />
      </>,
      node
    )
  }

  return {
    ref,
    style: enabled
      ? {
          // Frost until the first WebGL2 frame (and wherever there is no lens)
          ...(ready ? null : { backdropFilter, WebkitBackdropFilter: backdropFilter }),
          ...(drawsGl && asImage
            ? {
                backgroundSize: "100% 100%",
                backgroundRepeat: "no-repeat",
                backgroundOrigin: "border-box",
              }
            : null),
          ["--lq-glass-fill" as string]: material.fillOpacity,
        }
      : undefined,
    portal,
  }
}

/* -------------------------------------------------------------------------- */
/* Glass layer                                                                */
/* -------------------------------------------------------------------------- */

export interface LiquidSurfaceBackdropProps
  extends React.HTMLAttributes<HTMLDivElement> {
  /**
   * Material size class (Apple 27 UI Kit). Defaults from `tone`, else `"medium"`.
   */
  size?: LiquidGlassSize
  /**
   * @deprecated Use `size`. `"menu"` -> `size="menu"`, `"sheet"` -> `size="medium"`.
   */
  tone?: "sheet" | "menu"
  /**
   * Corner radius of the host in CSS px (matched to its `rounded-[...]`), or
   * `"auto"` to read it from the computed style.
   * @default 26 (`"auto"` for `small`)
   */
  radius?: number | "auto"
  /**
   * Width of the sculpted optical refraction bezel band in CSS px.
   * @default 22 (12 for `small`)
   */
  bezel?: number
  /** Refraction intensity multiplier. @default 1 */
  refraction?: number
  /** Chromatic dispersion along the rim (the Apple kits use none). @default 0 */
  dispersion?: number
  /**
   * Keep the bottom edge square/open (no bottom corner radius or bottom rim).
   * Useful for bottom-docked edge-to-edge mobile Drawers.
   * @default false
   */
  openBottom?: boolean
  /**
   * Refract with the WebGL2 renderer (`liquid-gl`) in every engine. `false`
   * keeps the SVG lens (Chromium) / frost.
   * @default true
   */
  webgl?: boolean
}

/**
 * The Liquid Glass layer: an independent `-z-10` child that turns its host into
 * glass. Used by every glass surface (Dialog, Popover, Select, Drawer, Card, ...)
 * and by glass `Button`s (`size="small"`).
 *
 * 1. WebGL2 (`liquid-gl`) bends the page behind the host along its rim, while the center stays
 *    flat for legibility. Without it, an SVG displacement lens (Chromium) or frost of the same
 *    color and blur takes over.
 * 2. The host never needs `backdrop-filter`, avoiding nested Backdrop Roots that
 *    would cut off child `LiquidLens` controls (Switch, Slider, Tabs).
 * 3. Optics come from `getLiquidGlassMaterial()`, continuous in `tint`.
 * 4. Cut the host's corners with `overflow-clip`, not `overflow-hidden`: what stays still behind
 *    glass that scrolls is held in place by a sticky canvas, which `hidden` would keep from it.
 */
export function LiquidSurfaceBackdrop({
  size: sizeProp,
  tone,
  radius,
  bezel,
  refraction = 1,
  dispersion = 0,
  openBottom = false,
  webgl = true,
  className,
  style,
  children,
  ...props
}: LiquidSurfaceBackdropProps) {
  const size: LiquidGlassSize =
    sizeProp ?? (tone === "menu" ? "menu" : "medium")
  const isControl = size === "small"
  // `glass={false}` surfaces: an opaque fill, so refraction / frost would be invisible
  const opaque = useOpaqueSurface()
  const [node, setNode] = React.useState<HTMLDivElement | null>(null)
  const [canvas, setCanvas] = React.useState<HTMLCanvasElement | null>(null)
  const { filter, material, backdropFilter, glOptics } = useLiquidRefraction(node, {
    ...(isControl
      ? CONTROL_REFRACTION
      : { size, curvature: PANEL_CURVATURE[size], dpr: 1 }),
    ...(radius !== undefined ? { radius } : isControl ? {} : { radius: 26 }),
    // An explicit bezel width replaces the radius-proportional control rim
    ...(bezel !== undefined ? { bezel, bezelRatio: undefined } : {}),
    refraction,
    dispersion,
    openBottom,
    enabled: !opaque,
    webgl,
  })
  const host = node?.parentElement ?? null
  const gl = useLiquidGl(canvas, node, glOptics, {
    enabled: glOptics !== null,
    surface: host,
  })
  const drawsGl = glOptics !== null
  // Glass always refracts; engines without SVG backdrop filters get frosted
  // blur (WebGL2 glass until its first frame is drawn)
  const glassFilter = drawsGl && gl.ready ? undefined : backdropFilter

  return (
    <div
      ref={setNode}
      aria-hidden="true"
      data-slot="liquid-surface-backdrop"
      data-size={size}
      data-opaque={opaque ? "" : undefined}
      data-refract={!opaque && filter ? "" : undefined}
      className={cn(
        // (`clip`, not `hidden`: the still part of the backdrop has to stick to the scroller around the glass)
        "pointer-events-none absolute inset-0 -z-10 overflow-clip rounded-[inherit]",
        openBottom && "rounded-b-none",
        isControl
          ? [liquidControlGlassClassName, opaque && liquidControlOpaqueRim]
          : size === "menu"
            ? "bg-(--liquid-surface-menu)"
            : "bg-(--liquid-surface-sheet)",
        className
      )}
      style={{
        ...(opaque || !glassFilter
          ? null
          : { backdropFilter: glassFilter, WebkitBackdropFilter: glassFilter }),
        ...(isControl
          ? { ["--lq-glass-fill" as string]: opaque ? 1 : material.fillOpacity }
          : null),
        ...style,
      }}
      {...props}
    >
      {opaque ? null : filter}
      {drawsGl ? (
        <>
          {/* The bent page, under the glass fill and rim (repainted above it) */}
          <canvas
            ref={setCanvas}
            data-liquid-gl=""
            className="absolute inset-0 size-full"
          />
          <span
            data-liquid-gl=""
            className={cn(
              "absolute inset-0 rounded-[inherit] [background:inherit] [box-shadow:inherit]",
              liquidRepaintClassName
            )}
          />
        </>
      ) : null}
      {/* Controls carry their rim light in the box-shadow repainted above */}
      {opaque || isControl ? null : (
        <span
          data-liquid-gl=""
          className={cn(
            "absolute inset-0 rounded-[inherit]",
            liquidRimLightClassName,
            // The glass runs on below the screen: its bottom rim is clipped off
            openBottom && "-bottom-2"
          )}
        />
      )}
      {children}
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Panel glass (Card-style content surfaces)                                  */
/* -------------------------------------------------------------------------- */

/**
 * Resolves a content surface's placement: glass by default, never stacked on
 * an Over-Glass surface, opt out with `glass={false}`.
 */
function useGlassSurface(
  glass: boolean | undefined,
  surfaceProp?: "default" | "over-glass"
) {
  const onGlass = useOverGlass()
  const resolvedGlass = useInheritedGlass(glass)
  const surface = surfaceProp ?? (onGlass ? "over-glass" : "default")
  return { surface, isGlass: surface !== "over-glass" && resolvedGlass }
}

/* -------------------------------------------------------------------------- */
/* Opaque surfaces (`glass={false}`)                                          */
/* -------------------------------------------------------------------------- */

const OpaqueSurfaceContext = React.createContext(false)

/**
 * Host attributes for a surface rendered with `glass={false}`: the same
 * material colors as the Tinted end of the transparency slider at 100%
 * opacity. `[data-liquid-glass-scope]` re-derives the `--liquid-*` tokens on
 * the host and `[data-liquid-glass-opaque]` pins their alpha at `1`. Pair with
 * `<LiquidOpaqueSurface>` around the host's children so backdrops drop their
 * (now invisible) refraction and frost.
 */
function liquidOpaqueSurfaceProps(opaque: boolean) {
  return opaque
    ? ({
        "data-liquid-glass-scope": "",
        "data-liquid-glass-opaque": "",
      } as const)
    : {}
}

/** Backdrops in its subtree render as opaque fills (no refraction / frost). */
function LiquidOpaqueSurface({
  enabled = true,
  children,
}: {
  enabled?: boolean
  children?: React.ReactNode
}) {
  const isOpaque = useOpaqueSurface()
  // (As in `OverGlass`: the same tree either way)
  return (
    <OpaqueSurfaceContext.Provider value={enabled || isOpaque}>
      {children}
    </OpaqueSurfaceContext.Provider>
  )
}

/** `true` inside an opaque (`glass={false}`) surface. */
function useOpaqueSurface() {
  return React.useContext(OpaqueSurfaceContext)
}

/**
 * Material of a *surface* (panels, overlays, bars): glass unless it sits on
 * another glass surface (Over-Glass). `glass={false}` keeps the surface (and
 * its Over-Glass content) but renders it opaque (`opaque`): the Tinted-end
 * colors at 100% opacity, independent of the transparency slider.
 */
function useGlassPanel(
  glass: boolean | undefined,
  surfaceProp?: "default" | "over-glass"
) {
  const onGlass = useOverGlass()
  const resolvedGlass = useInheritedGlass(glass)
  const surface = surfaceProp ?? (onGlass ? "over-glass" : "default")
  const isGlass = surface !== "over-glass"
  return { surface, isGlass, opaque: isGlass && !resolvedGlass }
}

/**
 * Host classes for a glass content panel (same rim and lift as `Card`). The
 * host also needs `relative isolate` and a `<LiquidSurfaceBackdrop />` child.
 */
const liquidPanelGlassClassName =
  "bg-transparent shadow-[0_14px_38px_-10px_rgba(0,0,0,0.16),0_2px_10px_-2px_rgba(0,0,0,0.06),0_0_0_0.5px_rgba(0,0,0,0.08),inset_0_1px_0_rgba(255,255,255,0.88)] dark:shadow-[0_18px_44px_-10px_rgba(0,0,0,0.58),0_0_0_0.5px_rgba(255,255,255,0.16),inset_0_1px_0_rgba(255,255,255,0.22)]"

/**
 * Host classes for a compact glass panel (chat bubbles, attachment chips):
 * the panel hairline + top catch light with the control-sized lift, so small
 * panels do not carry a card's deep drop shadow. Pair with `relative isolate`
 * and a `<LiquidSurfaceBackdrop size="menu" />` child.
 */
const liquidCompactPanelGlassClassName = cn("bg-transparent", liquidControlRim)

/**
 * A frost-only glass layer (no SDF lens), kept for custom surfaces; library
 * components always use the refracting `<LiquidSurfaceBackdrop>`. An independent `-z-10`
 * sibling, so the host never becomes a Backdrop Root and nested `LiquidLens`
 * controls keep refracting. It is the kernel material without the SDF lens:
 * the same surface color as `<LiquidSurfaceBackdrop size>` and the kernel blur
 * for that size (`--liquid-blur-*`), continuous in `--liquid-glass-tint`.
 */
function LiquidPanelBackdrop({
  size = "medium",
  className,
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & {
  /** Material size class. @default "medium" */
  size?: LiquidGlassSize
}) {
  const opaque = useOpaqueSurface()
  return (
    <span
      aria-hidden="true"
      data-slot="liquid-panel-backdrop"
      data-size={size}
      data-opaque={opaque ? "" : undefined}
      className={cn(
        "pointer-events-none absolute inset-0 -z-10 rounded-[inherit]",
        size === "small" || size === "menu"
          ? "bg-(--liquid-surface-menu)"
          : "bg-(--liquid-surface-sheet)",
        !opaque && liquidFrostClassName[size],
        className
      )}
      {...props}
    />
  )
}

export {
  liquidCompactPanelGlassClassName,
  LiquidPanelBackdrop,
  liquidPanelGlassClassName,
  LiquidMaterial,
  LiquidOpaqueSurface,
  liquidOpaqueSurfaceProps,
  OverGlass,
  useGlassPanel,
  useGlassSurface,
  useInheritedGlass,
  useOpaqueSurface,
  useOverGlass,
}
