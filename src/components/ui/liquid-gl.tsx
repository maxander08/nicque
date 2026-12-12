"use client"

import * as React from "react"

import {
  drawAttached,
  drawDom,
  isPinned,
  isScroller,
  type SnapshotPart,
} from "@/components/ui/liquid-snapshot"
import { supportsRefraction } from "@/components/ui/liquid-lens"

/* -------------------------------------------------------------------------- */
/* Renderer selection                                                         */
/* -------------------------------------------------------------------------- */

/**
 * How Liquid Glass refracts the page behind it:
 *
 * - `webgl` (default): the page behind the glass is painted into a canvas
 *   (`liquid-snapshot`) and bent by a WebGL2 shader. One implementation in
 *   every engine (Chromium, Safari, Firefox).
 * - `svg`: `backdrop-filter: url(#filter)` with an SVG displacement lens, the
 *   same optics. Chromium only; kept for glass not yet drawn with WebGL2.
 * - `frost`: blur + saturate only (neither is available).
 */
export type LiquidRenderer = "svg" | "webgl" | "frost"

const RENDERERS: LiquidRenderer[] = ["svg", "webgl", "frost"]

/**
 * The renderer for a piece of glass: WebGL2 wherever it exists, else the SVG
 * lens (Chromium), else frost. `webgl: false` skips WebGL2. Force one with `<html data-liquid-renderer="svg">`
 * or `?liquid-renderer=svg` in the URL (for comparing renderers).
 */
export function getLiquidRenderer(webgl = true): LiquidRenderer {
  if (typeof window === "undefined") return "frost"
  const forced =
    document.documentElement.dataset.liquidRenderer ??
    new URLSearchParams(window.location.search).get("liquid-renderer")
  if (forced && (RENDERERS as string[]).includes(forced)) {
    if (forced === "svg" && supportsRefraction()) return "svg"
    if (forced === "frost") return "frost"
  }
  if (webgl && getEngine()) return "webgl"
  if (supportsRefraction()) return "svg"
  return "frost"
}

/** `getLiquidRenderer()`, resolved after mount (`frost` on the server). */
export function useLiquidRenderer(webgl = true): LiquidRenderer {
  const [renderer, setRenderer] = React.useState<LiquidRenderer>("frost")
  React.useLayoutEffect(() => setRenderer(getLiquidRenderer(webgl)), [webgl])
  return renderer
}

/* -------------------------------------------------------------------------- */
/* Optics                                                                     */
/* -------------------------------------------------------------------------- */

/**
 * One glass shape, in the host's own (untransformed) CSS px. Mirrors the
 * `<LensFilter>` chain of `liquid-lens`: blur -> displacement (body, plus a
 * crisper bezel rim) -> saturated coloured rim + white specular rim ->
 * saturation.
 */
export interface LiquidGlOptics {
  /** Corner radius (already clamped to the box). */
  radius: number
  /** Width of the refracting bezel band. */
  bezel: number
  /** Snell shift across the bezel (`lensProfile()` of a `LensSurface`), 128 samples. */
  profile: Float32Array
  /** Spherical dome across the whole lens (`-1..1`). */
  curvature: number
  /** Peak displacement in px (the `<LensFilter scale>`). */
  peak: number
  /** Gaussian deviation of the backdrop, px. */
  blur: number
  /** Lighter deviation along the bezel rim (dual-rim surfaces). */
  rimBlur?: number
  /** Strength of the crisper rim (`0..1`). */
  rimFocus: number
  /** Softens the bent picture across the rim, deviation in px (not with `dispersion`). */
  rimSoftness?: number
  specularOpacity: number
  specularSaturation: number
  colouredRimOpacity: number
  /** RGB split along the bend (`0` = none). */
  dispersion: number
  /** Saturation of the result (`backdrop-filter: … saturate()`), `1` = none. */
  saturation: number
  /** Key light, degrees clockwise from straight up. */
  lightAngle: number
  /** No bottom corners / rim (bottom-docked drawers). */
  openBottom?: boolean
}

/**
 * Bend across a glass rim, the profile of a quarter-round edge: steepest at the
 * very edge, easing to nothing inside. The last few px look far into the glass,
 * so the page folds back along the rim, which is what tells thick glass from frost.
 */
export const LIQUID_RIM_PROFILE = Float32Array.from({ length: 128 }, (_, i) => {
  const x = 1 - i / 128
  return 1 - Math.sqrt(1 - x * x)
})

/** How much further the very edge of a panel looks into the glass than its rounded rim does. */
const PANEL_DEPTH = 0.9
/**
 * The same rim on a thick panel: light that grazes the edge comes from deep inside, so a thin
 * line all around picks up the colours of what lies further in, and the bend behind it stays as
 * calm as that of a control. `1`: the pull of `LIQUID_RIM_PROFILE` plus `PANEL_DEPTH`.
 */
export const LIQUID_PANEL_PROFILE = LIQUID_RIM_PROFILE.map((bend, i) => {
  const edge = Math.max(0, 1 - i / 128 / 0.42)
  return (bend + PANEL_DEPTH * edge ** 3) / (1 + PANEL_DEPTH)
})
/** Pull at the very edge of a panel, as a multiple of that of its rounded rim. */
export const LIQUID_PANEL_PULL = 1 + PANEL_DEPTH

/* -------------------------------------------------------------------------- */
/* Shaders                                                                    */
/* -------------------------------------------------------------------------- */

const VERTEX = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`

// Separable gaussian (edge pixels repeat, like `edgeMode="duplicate"`)
const BLUR = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec2 uStep;
uniform float uSigma;
in vec2 vUv;
out vec4 outColor;
void main() {
  int r = int(ceil(uSigma * 3.0));
  float k = -0.5 / (uSigma * uSigma);
  vec4 sum = texture(uTex, vUv);
  float total = 1.0;
  for (int i = 1; i <= 64; i++) {
    if (i > r) break;
    float w = exp(float(i * i) * k);
    sum += (texture(uTex, vUv + uStep * float(i)) + texture(uTex, vUv - uStep * float(i))) * w;
    total += 2.0 * w;
  }
  outColor = sum / total;
}`

const LENS = `#version 300 es
precision highp float;
uniform sampler2D uBody;
uniform sampler2D uRim;
uniform vec2 uSnapSize;
uniform vec4 uMap;
uniform vec2 uSize;
uniform float uDpr;
uniform float uRadius;
uniform float uBezel;
uniform float uRounding;
uniform float uTurn;
uniform float uCalm;
uniform float uCurvature;
uniform float uPeak;
uniform float uOpenBottom;
uniform vec4 uProfile[32];
uniform float uDual;
uniform float uRimFocus;
uniform float uRimFromBody;
uniform float uSpecOpacity;
uniform float uSpecSat;
uniform float uColRim;
uniform float uLight;
uniform float uDispersion;
uniform float uSaturate;
uniform vec2 uOrigin;
uniform vec2 uRows;
uniform float uPart;
uniform float uSoft;
out vec4 outColor;

const float DOME_CAP = 0.6;
const float DOME_RADIUS = (1.0 + DOME_CAP * DOME_CAP) / (2.0 * DOME_CAP);

float profileSample(int i) {
  i = min(i, 127);
  return uProfile[i / 4][i - (i / 4) * 4];
}

float profileAt(float u) {
  float x = clamp(u, 0.0, 1.0) * 128.0;
  return mix(profileSample(int(x)), profileSample(int(x) + 1), fract(x));
}

// Rounded box: signed distance to its edge (x) and the outward normal there (yz)
vec3 roundBox(vec2 p, vec2 halfSize, float r) {
  vec2 sgn = vec2(p.x < 0.0 ? -1.0 : 1.0, p.y < 0.0 ? -1.0 : 1.0);
  vec2 q = abs(p) - (halfSize - vec2(r));
  vec2 n = q.x > 0.0 && q.y > 0.0
    ? normalize(q) * sgn
    : (q.x > q.y ? vec2(sgn.x, 0.0) : vec2(0.0, sgn.y));
  return vec3(length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r, n);
}

// How deep a point lies under the glass's edge. The lines of equal depth have the glass's own
// corners at the edge and rounder ones further in (by k px per px of depth).
float rimDepth(vec2 p, vec2 halfSize, float r, float k) {
  vec2 e = halfSize - abs(p);
  float d = min(e.x, e.y);
  float m = 1.0 + k;
  if (max(e.x, e.y) >= r + m * d) return d;
  // On the round part of its line: |centre(d) - e| = r + k d, with centre(d) = r + m d
  vec2 q = e - r;
  float a = 2.0 * m * m - k * k;
  float b = m * (q.x + q.y) + r * k;
  float c = dot(q, q) - r * r;
  float root = sqrt(max(b * b - a * c, 0.0));
  return abs(a) > 0.1 ? (b + root) / a : c / (b - root);
}

float smootherstep(float t) {
  t = clamp(t, 0.0, 1.0);
  return t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
}

float domeShift(float u) {
  float a = min(abs(u), 1.0);
  float edge = 1.0 / sqrt(DOME_RADIUS * DOME_RADIUS - 1.0);
  return sign(u) * (a / sqrt(DOME_RADIUS * DOME_RADIUS - a * a)) / edge;
}

vec3 saturateColor(vec3 c, float s) {
  return vec3(
    dot(c, vec3(0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s)),
    dot(c, vec3(0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s)),
    dot(c, vec3(0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s))
  );
}

vec2 snapUv(vec2 q) {
  return (q * uMap.xy + uMap.zw) / uSnapSize;
}

void main() {
  // CSS px of the glass, top-left origin (some of its rows, drawn into a part of a shared canvas)
  vec2 local = gl_FragCoord.xy - uOrigin;
  vec2 p = vec2(local.x, uRows.y - local.y) / uDpr + vec2(0.0, uRows.x);
  vec2 c = uSize * 0.5;
  vec2 hp = p - c;
  vec2 halfSize = c;
  if (uOpenBottom > 0.5) {
    // No bottom edge: the box runs on below the glass
    halfSize.y = uSize.y;
    hp.y = p.y - halfSize.y;
  }
  // Between the two ends of a glass its bend runs straight in from the sides
  float inner = halfSize.x - abs(hp.x);
  vec2 sides = vec2(hp.x < 0.0 ? -1.0 : 1.0, 0.0);
  vec2 sideBend = uBezel > 0.0 && inner <= uBezel ? sides * profileAt(inner / uBezel) : vec2(0.0);

  vec3 shape = uPart == 1.0 ? vec3(-inner, sides) : roundBox(hp, halfSize, uRadius);
  float aa = clamp(1.0 - shape.x * uDpr, 0.0, 1.0);
  if (aa <= 0.0) {
    outColor = vec4(0.0);
    return;
  }
  float depth = -shape.x;
  vec2 n = shape.yz;
  // The bend is as strong as the point is deep under the glass's own edge, corners included.
  // Its direction turns along rounder corners: around tight ones it would break at the diagonal.
  float bendDepth = uPart == 1.0 ? inner : rimDepth(hp, halfSize, uRadius, uRounding);
  vec2 bendWay = uPart == 1.0 ? sides : uTurn > uRadius ? roundBox(hp, halfSize, uTurn).yz : n;
  // Around a corner the rim is seen at a slant, wider than along the sides, and pulls both ways at
  // once: with all of the bend, what lies behind it would be drawn out into a drop.
  float strength = 1.0 - uCalm * 2.0 * abs(bendWay.x * bendWay.y);

  vec2 s = vec2(0.0);
  float bezelWeight = 0.0;
  if (uBezel > 0.0 && bendDepth <= uBezel) {
    float u = clamp(bendDepth / uBezel, 0.0, 1.0);
    s = bendWay * strength * profileAt(u);
    bezelWeight = (1.0 - smootherstep(u)) * aa;
  }
  if (uCurvature != 0.0) {
    vec2 h = uSize * 0.5;
    s += uCurvature * vec2(domeShift((p.x - h.x) / h.x), domeShift((p.y - h.y) / h.y));
  }
  s = clamp(s, -1.0, 1.0);
  // feDisplacementMap: P'(p) = P(p + scale * (map - 0.5))
  vec2 offset = -0.5 * uPeak * s * aa;

  vec4 bent;
  if (uSoft > 0.0 && uBezel > 0.0 && bendDepth < uBezel + uSoft) {
    // The rim packs a lot of the page into a few px: softened across it, as frost over the bent
    // picture would (the frost under it is packed as well)
    bent = vec4(0.0);
    float total = 0.0;
    for (int i = -2; i <= 2; i++) {
      float across = max(float(i) * 0.9 * uSoft, -bendDepth);
      float weight = exp(-0.405 * float(i * i));
      float pull = profileAt(clamp((bendDepth + across) / uBezel, 0.0, 1.0));
      vec2 rest = s - bendWay * strength * profileAt(clamp(bendDepth / uBezel, 0.0, 1.0));
      vec2 way = clamp(rest + bendWay * strength * pull, -1.0, 1.0);
      bent += texture(uBody, snapUv(p - bendWay * across - 0.5 * uPeak * way * aa)) * weight;
      total += weight;
    }
    bent /= total;
  } else if (uDispersion > 0.0) {
    vec4 r = texture(uBody, snapUv(p + offset * (1.0 - uDispersion)));
    vec4 g = texture(uBody, snapUv(p + offset));
    vec4 b = texture(uBody, snapUv(p + offset * (1.0 + uDispersion)));
    bent = vec4(r.r, g.g, b.b, g.a);
  } else {
    bent = texture(uBody, snapUv(p + offset));
  }
  if (uDual > 0.5) {
    vec4 rim = texture(uRim, snapUv(p + offset));
    bent = mix(bent, rim, bezelWeight * uRimFocus);
  }

  // Coloured + white specular rim along the hairline
  float value = 0.0;
  if (depth < 1.5 && uSpecOpacity + uColRim > 0.0) {
    float lit = cos(atan(n.y, n.x) - uLight);
    lit *= lit;
    float across = abs(depth - 0.5);
    float rim = across >= 1.0 ? 0.0 : cos(1.5707963 * across);
    value = clamp(lit * rim * aa, 0.0, 1.0);
  }
  vec4 color = bent;
  if (value > 0.0) {
    vec4 source = uRimFromBody > 0.5 ? texture(uBody, snapUv(p)) : bent;
    vec3 vivid = source.a > 0.0 ? clamp(saturateColor(source.rgb / source.a, uSpecSat), 0.0, 1.0) : vec3(0.0);
    float ca = source.a * value * uColRim;
    color = vec4(vivid * ca, ca) + color * (1.0 - ca);
    float wa = value * uSpecOpacity;
    color = vec4(vec3(sqrt(value)) * wa, wa) + color * (1.0 - wa);
  }
  if (uSaturate != 1.0) {
    color.rgb = clamp(saturateColor(color.rgb, uSaturate), 0.0, color.a);
  }
  // At the ends only: solid where the bend differs from that of the sides, which another canvas shows
  if (uPart == 2.0) aa *= smoothstep(0.1, 0.9, distance(offset, -0.5 * uPeak * clamp(sideBend, -1.0, 1.0) * aa));
  outColor = color * aa;
}`

/* -------------------------------------------------------------------------- */
/* Engine                                                                     */
/* -------------------------------------------------------------------------- */

// Lays one picture of what is behind a glass over those already there (blended by
// the caller), cut to the box it shows in.
const LAYER = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec4 uMap;
uniform vec2 uTexSize;
uniform vec4 uClip;
uniform float uClipRadius;
uniform float uExtend;
out vec4 outColor;

void main() {
  vec2 p = gl_FragCoord.xy;
  vec2 q = p * uMap.xy + uMap.zw;
  // A picture that fills its surroundings goes on past its edge (glass drawn before it scrolls in)
  if (uExtend > 0.5) q = clamp(q, vec2(0.5), uTexSize - 0.5);
  else if (q.x < 0.0 || q.y < 0.0 || q.x > uTexSize.x || q.y > uTexSize.y) discard;
  vec2 half_ = (uClip.zw - uClip.xy) * 0.5;
  vec2 d = abs(p - uClip.xy - half_) - half_ + uClipRadius;
  float cut = length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - uClipRadius;
  if (cut > 0.0) discard;
  outColor = texture(uTex, q / uTexSize);
}`

/** How much rounder the corners of the bending rim get towards the inside, px per px of depth. */
const RIM_ROUNDING = 0.5
/** Corner radius the direction of the bend turns along, in widths of the bending rim. */
const RIM_TURN = 1.6
/** How much of the bend is taken back on the diagonal of a corner (not at the round end of a capsule). */
const CORNER_CALM = 0.5
/** Device px per CSS px for pictures and glass canvases (capped for cost). */
const MAX_DPR = 2
/** Largest picture side, device px. */
const MAX_SNAPSHOT = 4096
/** Room the picture behind a scroller keeps around its box, CSS px. */
const OUTER_ROOM = 96
/** Room a picture keeps around glass that is moving (an overlay animating in), CSS px. */
const MOVING_ROOM = 48
/**
 * Room a picture keeps along the scroll for what passes under the glass (the page under a
 * sticky or fixed bar, a list under a floating button), CSS px: it is taken again only every
 * this far.
 */
const DRIFT_ROOM = 360
/** Most pictures put together for one glass; what is left is painted on the last one. */
const MAX_LAYERS = 6
/** How long glass is redrawn every frame after an animation or transition around it starts, ms. */
const ANIMATION_WINDOW = 700
/** Shortest time between two pictures of something that keeps moving behind the glass, ms. */
const ALIVE_PACE = 12
/** The same where the glass is read back from the GPU (a text field), which waits for it to finish. */
const ALIVE_READ_PACE = 50
/** Part of the time all such pictures of the page may take together. */
const ALIVE_SHARE = 0.35
/** Most of that time saved up for one frame, and most that may be overdrawn, ms. */
const ALIVE_CREDIT = 6
const ALIVE_DEBT = 80
/** A frame that comes later than this after the last one was held up, ms. */
const LATE_FRAME = 21
/** How long after the last scroll event a stale picture is kept, ms. */
const SCROLL_SETTLE = 160
/** How long the boxes around the glass have to keep their size before a stale picture is taken again, ms. */
const LAYOUT_SETTLE = 120
/** While they keep changing (an accordion opening), it is taken again only this often, ms. */
const LAYOUT_PACE = 400
/** Glass this far outside the viewport still follows a scroll every frame, CSS px. */
const FOLLOW_ROOM = 64
/**
 * Glass this far outside the viewport (in viewport heights) gets its first frame ahead of time,
 * so it never scrolls in as plain frost and then changes into a lens.
 */
const AHEAD = 1.5
/** Time a frame may spend on glass that is not on screen yet, ms. */
const AHEAD_BUDGET = 5
/** Rows of tall glass drawn on one canvas, CSS px. */
const STRIP = 1024
/** Glass with at least this much room between its bending ends has its still backdrop held in place, CSS px. */
const HOLD_MIDDLE = 48
/** Room a still backdrop keeps above and below glass shorter than the screen, CSS px. */
const HOLD_ROOM = 200
/** Scrolls no longer wait for the glass once it is drawn later than this into a frame, ms. */
const PACE_LIMIT = 14
/** How long the page then scrolls freely before that is tried again, ms. */
const PACE_RETRY = 10_000
/** Frames a scroll is ahead of what was drawn for it, where the browser does not wait for the page (iOS). */
const LEAD = 2
/** A scroll counts as going on until this long after it last moved, ms. */
const LEAD_HOLD = 40
/** Most GPU memory kept for the next frame's blurs, bytes. */
const POOL_LIMIT = 48e6

interface Target {
  tex: WebGLTexture
  fbo: WebGLFramebuffer
  w: number
  h: number
}

interface Box {
  left: number
  top: number
  width: number
  height: number
}

/** A painted part of the page, uploaded to the GPU. */
interface Picture extends Box {
  canvas: HTMLCanvasElement
  ctx: CanvasRenderingContext2D | null
  tex: WebGLTexture | null
  /** Device px per CSS px. `left`, `top`: in the coordinates of what it moves with. */
  dpr: number
  /** Counts up with every picture taken, over all pictures. */
  version: number
}

/**
 * What a picture moves with: the content of a scroller, a box pinned to the viewport or its
 * scroller, the viewport (`attached`), or, without an element, the page.
 */
interface Frame {
  element: Element | null
  kind: SnapshotPart["kind"]
}

/** One picture of what lies behind something, and how it is laid over those under it. */
interface Layer {
  frame: Frame
  picture: Picture
  /** Blur of what lies under it (a frosted bar), CSS px. */
  veil: number
  /** Corner radius of the scroller that cuts it. */
  radius: number
  /** Fixed to the viewport: no scroller cuts it. */
  fixed: boolean
}

/**
 * Everything painted behind `target` within the content it scrolls with: one picture for each
 * thing that moves by itself when the page scrolls, so that a scroll only shifts them.
 * `target` is a piece of glass, or a scroller with glass inside (then shared by that glass).
 */
interface Backing {
  target: Element
  paintTarget: "box" | "background" | undefined
  /** Nearest scroller around the target (`null`: the page). */
  scroller: Element | null
  /** The outermost box around the target that is pinned within that scroller. */
  pin: Element | null
  /** Does that scroller scroll now? */
  scrolls: boolean
  /** Does it scroll up and down, and would a sticky box inside the target hold on to it? */
  holds: boolean
  /** Plain colour of the page itself, under everything (premultiplied). */
  ground: number[] | null
  /** What was painted, and how far it reaches in the coordinates it moves with. */
  areas: (Box & { frame: Frame })[]
  layers: Layer[]
  /** Its own pictures, kept for the next time. */
  pictures: Picture[]
  /** Scrollers (`null`: the page) that move things in one of its pictures against each other. */
  mixed: Set<Element | null>
  taken: boolean
  takenAt: number
  dirty: boolean
  /** Taken again even while the page scrolls: the scroll is what made it stale. */
  urgent: boolean
  /** Something in it is moving: a running animation, a playing video. */
  alive: boolean
  /** It is its turn to follow that in this frame. */
  turn: boolean
  videos: HTMLVideoElement[]
  /** How long it took, and how long it then took to read its glass back from the GPU, ms. */
  cost: number
  readCost: number
  /** Glass using it. */
  users: number
}

/** A pinned box or a background attached to the viewport, behind the glass that scrolls over it. */
interface Pinned {
  frame: Frame & { element: Element }
  picture: Picture
  mixed: Set<Element | null>
  taken: boolean
  takenAt: number
  dirty: boolean
  alive: boolean
}

/** A canvas of a glass: all of it, or some rows where it is tall. */
interface Strip {
  canvas: HTMLCanvasElement
  /** First row and number of rows, CSS px of the glass. */
  top: number
  rows: number
  /** What it shows now. */
  key: string
}

/**
 * The part of a backdrop that stays in place while the glass scrolls over it (a wallpaper behind a
 * scroller), on a canvas that stays in place too: `position: sticky` inside the glass, which cuts
 * it to its shape. The browser scrolls both by itself, a frame or more before any script can draw
 * the glass anew, so what stands still on the page never flickers inside the glass. It has the
 * bend of the two sides, which is the same on every row; only the ends are drawn again.
 */
interface Still extends Strip {
  /** Reaches a screenful past the glass on both ends, so the canvas inside can stay put. */
  rail: HTMLElement
  /** Correction of its sticky offset (padding of the scroller, a moved host), CSS px. */
  shift: number
}

/** One picture behind a glass, and where it lies. */
interface Item {
  layer: Layer
  /** Takes viewport coordinates to those of the picture, CSS px. */
  x: number
  y: number
  clip: Box | null
  /** The picture goes on past its edge. */
  extend: boolean
  /** How far it, and what clips it, still moves until the frame is shown. */
  lead: Step
  clipLead: Step
}

/** A distance on the screen, CSS px. */
type Step = [x: number, y: number]
const REST: Step = [0, 0]

/** Pictures put together and seen through the lens of a glass. */
interface Pass {
  items: Item[]
  /** Plain colour under them. */
  ground: number[] | null
  /** What the lens reads (viewport). */
  box: Box
  /** Top left corner of the glass (viewport). */
  left: number
  top: number
  /** `0`: the whole bend, `1`: that of the two sides, `2`: only where the ends differ from that. */
  part: 0 | 1 | 2
}

/** How a glass lies on the page, and where it bends. */
interface Shape {
  w: number
  h: number
  scaleX: number
  scaleY: number
  dpr: number
  radius: number
  bezel: number
  rounding: number
  turn: number
  calm: number
  /** From here on, seen from either end, the bend is that of the sides. */
  ends: number
}

interface ViewState {
  canvas: HTMLCanvasElement
  host: HTMLElement
  /** Glass in the page with its own layer, not a field or a moving lens: it may use canvases of its own. */
  panel: boolean
  optics: LiquidGlOptics
  /** Most px its canvases have per CSS px. */
  maxDpr: number
  live: boolean
  manual: boolean
  onReady?: () => void
  /** Called with the view's canvas after each frame is copied onto it: glass that is read back from the GPU. */
  onFrame?: (canvas: HTMLCanvasElement) => void
  ready: boolean
  /** Redrawn every frame until then (an animation or transition around it). */
  movingUntil: number
  /** Where the glass last was in its content's coordinates, and until when it counts as drifting. */
  lastSpot: [x: number, y: number] | null
  driftUntil: number
  /** Something about the drawing may have changed (optics, size, position). */
  pending: boolean
  /** How far off screen it was, and how far things had scrolled by then: until they scroll that far, it stays away. */
  away: { far: number; at: number } | null
  backing: Backing
  strips: Map<string, Strip>
  still: Still | null
  /** It scrolls over something that stays in place: every scroll offset shows it differently. */
  follows: boolean
  /** Drawn for where a scroll was going: looked at again in the next frame, in case it went elsewhere. */
  leads: boolean
  /** Bumped by every change of optics. */
  version: number
}

export interface LiquidGlView {
  /** Replace the optics; redraws on the next frame. */
  setOptics(optics: LiquidGlOptics): void
  /** Take a new picture of the page on the next frame. */
  invalidate(): void
  /** Draw now (and take a picture of the page first when `live`). */
  render(): void
  /** Picture the page on every `render()`, e.g. while the glass moves. */
  setLive(live: boolean): void
  dispose(): void
}

interface Engine {
  register(options: {
    canvas: HTMLCanvasElement
    /** The glass: its box is what the lens covers. */
    host: HTMLElement
    /** The element whose backdrop it shows, with its own background (default: what is behind `host`). */
    surface?: Element | null
    optics: LiquidGlOptics
    maxDpr?: number
    live?: boolean
    manual?: boolean
    onReady?: () => void
    onFrame?: (canvas: HTMLCanvasElement) => void
  }): LiquidGlView
}

let engine: Engine | null | undefined

const newPicture = (): Picture => ({
  canvas: document.createElement("canvas"),
  ctx: null,
  tex: null,
  left: 0,
  top: 0,
  width: 0,
  height: 0,
  dpr: 1,
  version: 0,
})

const newBacking = (target: Element, paintTarget: Backing["paintTarget"]): Backing => ({
  target,
  paintTarget,
  scroller: null,
  pin: null,
  scrolls: false,
  holds: false,
  ground: null,
  areas: [],
  layers: [],
  pictures: [],
  mixed: new Set(),
  taken: false,
  takenAt: 0,
  dirty: true,
  urgent: false,
  alive: false,
  turn: false,
  videos: [],
  cost: 0,
  readCost: 0,
  users: 0,
})

export const PAGE: Frame = { element: null, kind: "content" }

/** Layout boxes sit on 1/64 px: rounded to that, a box keeps its place whatever the scroll offset. */
const snap = (v: number) => Math.round(v * 64) / 64

const grow = (box: Box, x: number, y = x): Box => ({
  left: box.left - x,
  top: box.top - y,
  width: box.width + x * 2,
  height: box.height + y * 2,
})

/** The part two boxes share (no size: none). */
const cut = (a: Box, b: Box): Box => {
  const left = Math.max(a.left, b.left)
  const top = Math.max(a.top, b.top)
  return {
    left,
    top,
    width: Math.max(0, Math.min(a.left + a.width, b.left + b.width) - left),
    height: Math.max(0, Math.min(a.top + a.height, b.top + b.height) - top),
  }
}

const isFlat = (box: Box) => box.width <= 0 || box.height <= 0

/** Does `area` hold all of `box`, moved by `x`, `y` into its coordinates? */
const holds = (area: Box, box: Box, x: number, y: number) =>
  isFlat(box) ||
  (box.left + x >= area.left - 0.5 &&
    box.top + y >= area.top - 0.5 &&
    box.left + box.width + x <= area.left + area.width + 0.5 &&
    box.top + box.height + y <= area.top + area.height + 0.5)

const toRegion = (box: Box) => ({
  left: box.left,
  top: box.top,
  right: box.left + box.width,
  bottom: box.top + box.height,
})

/**
 * What a box scrolls with, the outermost box around it pinned in there, and whether a sticky box
 * inside it would hold on to that scroller: one that hides its overflow on the way would keep it
 * (`overflow: clip` does not).
 */
interface Home {
  scroller: Element | null
  pin: Element | null
  sticks: boolean
}
const PAGE_HOME: Home = { scroller: null, pin: null, sticks: true }

/** The home of `target`; `known`: those of what is directly inside the boxes around it. */
function homeOf(target: Element, known: Map<Element, Home>): Home {
  const within = (el: Element | null): Home => {
    if (!el || el === document.body || el === document.documentElement) return PAGE_HOME
    let home = known.get(el)
    if (!home) {
      const style = getComputedStyle(el)
      home = isScroller(style) ? { scroller: el, pin: null, sticks: true } : of(el, style)
      known.set(el, home)
    }
    return home
  }
  const of = (el: Element, style: CSSStyleDeclaration): Home => {
    if (style.position === "fixed") return { scroller: null, pin: el, sticks: false }
    const { scroller, pin, sticks } = within(el.parentElement)
    return {
      scroller,
      pin: pin ?? (isPinned(style) ? el : null),
      sticks: sticks && !/hidden|auto|scroll|overlay/.test(style.overflow),
    }
  }
  return of(target, getComputedStyle(target))
}

/** Can it scroll now, sideways and up and down? (`null`: the page, unless an overlay has locked it.) */
function scrollsNow(scroller: Element | null): [x: boolean, y: boolean] {
  const root = document.documentElement
  const el = scroller ?? document.scrollingElement ?? root
  const style = getComputedStyle(scroller ?? root)
  const body = scroller ? null : getComputedStyle(document.body)
  const can = (own: string, inner: string | undefined) =>
    scroller ? /auto|scroll|overlay/.test(own) : !/hidden|clip/.test(own === "visible" ? (inner ?? "") : own)
  return [
    el.scrollWidth > el.clientWidth + 1 && can(style.overflowX, body?.overflowX),
    el.scrollHeight > el.clientHeight + 1 && can(style.overflowY, body?.overflowY),
  ]
}

const colours = new Map<string, number[]>()
let swatch: CanvasRenderingContext2D | null | undefined
/** A CSS colour as premultiplied `0..1` channels. */
function channelsOf(color: string) {
  let value = colours.get(color)
  if (!value) {
    if (swatch === undefined) {
      const canvas = document.createElement("canvas")
      canvas.width = canvas.height = 1
      swatch = canvas.getContext("2d", { willReadFrequently: true })
    }
    if (!swatch) return [0, 0, 0, 0]
    swatch.clearRect(0, 0, 1, 1)
    swatch.fillStyle = "transparent"
    swatch.fillStyle = color
    swatch.fillRect(0, 0, 1, 1)
    const [r, g, b, a] = swatch.getImageData(0, 0, 1, 1).data
    value = [(r * a) / 65025, (g * a) / 65025, (b * a) / 65025, a / 255]
    if (colours.size > 100) colours.clear()
    colours.set(color, value)
  }
  return value
}

function createEngine(): Engine | null {
  const glCanvas = document.createElement("canvas")
  glCanvas.width = glCanvas.height = 1
  const gl = glCanvas.getContext("webgl2", {
    alpha: true,
    premultipliedAlpha: true,
    antialias: false,
    depth: false,
    stencil: false,
  })
  if (!gl) return null

  const compile = (type: number, source: string) => {
    const shader = gl.createShader(type)
    if (!shader) return null
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    return shader
  }
  const link = (fragment: string) => {
    const vs = compile(gl.VERTEX_SHADER, VERTEX)
    const fs = compile(gl.FRAGMENT_SHADER, fragment)
    const program = gl.createProgram()
    if (!vs || !fs || !program) return null
    gl.attachShader(program, vs)
    gl.attachShader(program, fs)
    gl.bindAttribLocation(program, 0, "aPos")
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      for (const shader of [vs, fs]) {
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
          console.warn("[liquid-gl]", gl.getShaderInfoLog(shader))
        }
      }
      return null
    }
    return program
  }
  const uniforms = (program: WebGLProgram, names: string[]) =>
    Object.fromEntries(
      names.map((name) => [name, gl.getUniformLocation(program, name)])
    ) as Record<string, WebGLUniformLocation | null>

  /** Readies the GPU: at the start, and when it comes back after it was lost. */
  const prepare = () => {
    const layerProgram = link(LAYER)
    const blurProgram = link(BLUR)
    const lensProgram = link(LENS)
    if (!layerProgram || !blurProgram || !lensProgram) return null
    // One triangle covering the viewport
    gl.bindVertexArray(gl.createVertexArray())
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    gl.disable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    return {
      layerProgram,
      layerU: uniforms(layerProgram, [
        "uTex",
        "uMap",
        "uTexSize",
        "uClip",
        "uClipRadius",
        "uExtend",
      ]),
      blurProgram,
      blurU: uniforms(blurProgram, ["uTex", "uStep", "uSigma"]),
      lensProgram,
      lensU: uniforms(lensProgram, [
        "uBody",
        "uRim",
        "uSnapSize",
        "uMap",
        "uSize",
        "uDpr",
        "uRadius",
        "uBezel",
        "uRounding",
        "uTurn",
        "uCalm",
        "uCurvature",
        "uPeak",
        "uOpenBottom",
        "uProfile",
        "uDual",
        "uRimFocus",
        "uRimFromBody",
        "uSpecOpacity",
        "uSpecSat",
        "uColRim",
        "uLight",
        "uDispersion",
        "uSaturate",
        "uOrigin",
        "uRows",
        "uPart",
        "uSoft",
      ]),
    }
  }
  const prepared = prepare()
  if (!prepared) return null
  let gpu = prepared

  const isWebKit = navigator.vendor.startsWith("Apple")
  /** iOS scrolls on its own, whatever the page draws (see `leadOf`); elsewhere it can be made to wait (see `keepPace`). No CSS API ⇒ not WebKit. */
  const scrollsAhead = typeof CSS !== "undefined" && CSS.supports("-webkit-touch-callout", "none")

  let lost = false
  const views = new Set<ViewState>()
  /** What lies behind each scroller with glass inside. */
  const scrollers = new Map<Element, Backing>()
  /** Pinned boxes and attached backgrounds behind glass that scrolls over them. */
  const pinned = new Map<string | Element, Pinned>()

  const newTexture = () => {
    const tex = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    return tex
  }

  const newTarget = (w: number, h: number): Target => {
    const tex = newTexture()
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    const fbo = gl.createFramebuffer()
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    return { tex, fbo, w, h }
  }
  const dropTarget = (t: Target) => {
    gl.deleteTexture(t.tex)
    gl.deleteFramebuffer(t.fbo)
  }
  /** Targets no one uses right now, the most recently used last: glass that moves needs the same sizes every frame. */
  const pool: Target[] = []
  const borrow = (w: number, h: number): Target => {
    const at = pool.findLastIndex((t) => t.w === w && t.h === h)
    return at < 0 ? newTarget(w, h) : pool.splice(at, 1)[0]
  }
  const giveBack = (...targets: Target[]) => {
    for (const t of new Set(targets)) pool.push(t)
  }
  const trimPool = () => {
    let size = 0
    for (let i = pool.length - 1; i >= 0; i--) {
      size += pool[i].w * pool[i].h * 4
      if (size > POOL_LIMIT) {
        pool.splice(0, i + 1).forEach(dropTarget)
        return
      }
    }
  }

  const dropPicture = (picture: Picture) => {
    if (picture.tex) gl.deleteTexture(picture.tex)
    picture.tex = null
    picture.canvas.width = picture.canvas.height = 0
  }
  const dropBacking = (backing: Backing) => {
    backing.pictures.forEach(dropPicture)
    backing.pictures.length = 0
    backing.layers = []
    backing.areas = []
    backing.taken = false
  }

  const free = (view: ViewState) => {
    letGo(view)
    for (const name of view.strips.keys()) dropStrip(view, name)
    dropBacking(view.backing)
    release(view.backing)
  }

  /* ------------------------------ Geometry ------------------------------- */

  // Read once for each frame drawn
  const boxes = new Map<Element, DOMRect>()
  const homes = new Map<Element, Home>()
  const scrolling = new Map<Element | null, [x: boolean, y: boolean]>()
  /** Something may have moved since: everything is read again. */
  const forget = () => {
    boxes.clear()
    homes.clear()
    scrolling.clear()
  }
  const movesNow = (scroller: Element | null) => {
    let value = scrolling.get(scroller)
    if (!value) scrolling.set(scroller, (value = scrollsNow(scroller)))
    return value
  }
  const boxOf = (element: Element) => {
    let rect = boxes.get(element)
    if (!rect) {
      rect = element.getBoundingClientRect()
      boxes.set(element, rect)
    }
    return rect
  }

  /** Takes viewport coordinates to those of what `frame` moves with. */
  const offsetOf = ({ element, kind }: Frame): [x: number, y: number] => {
    if (kind === "attached") return [0, 0]
    if (!element) return [window.scrollX, window.scrollY]
    const rect = boxOf(element)
    return kind === "pinned"
      ? [-rect.left, -rect.top]
      : [element.scrollLeft - rect.left, element.scrollTop - rect.top]
  }

  /** Where things lay on the screen when they last moved, and how far they go in a frame. */
  const courses = new Map<string, { x: number; y: number; at: number; step: Step; more: Step }>()
  /**
   * How far what `frame` moves with goes on moving until the frame drawn now is on the screen. iOS
   * scrolls the page by itself, some frames ahead of any script: glass is drawn there for where
   * the scroll is going, or the page inside it would trail behind and catch up at every stop.
   */
  const leadOf = (frame: Frame): Step => {
    const { element, kind } = frame
    if (!scrollsAhead || kind === "attached") return REST
    const now = performance.now()
    if (now - lastScroll > LEAD_HOLD) return REST
    const key = `${kind}:${element ? idOf(element) : 0}`
    const [ox, oy] = offsetOf(frame)
    const [x, y] = [-ox, -oy]
    const last = courses.get(key)
    if (!last) {
      if (courses.size > 200) courses.clear()
      courses.set(key, { x, y, at: now, step: REST, more: REST })
      return REST
    }
    const since = now - last.at
    const gone: Step = [x - last.x, y - last.y]
    const far = Math.max(Math.abs(gone[0]), Math.abs(gone[1]))
    if (far > 0.1) {
      // Out of rest, a short way is the first frame of a scroll, a long one a jump that ends there
      const starts = since > LEAD_HOLD * 2
      const frames = starts ? 1 : Math.max(1, Math.round((since * 60) / 1000))
      const step: Step = starts && far > 40 ? REST : [gone[0] / frames, gone[1] / frames]
      last.more = starts ? REST : [step[0] - last.step[0], step[1] - last.step[1]]
      last.step = step
      last.x = x
      last.y = y
      last.at = now
    } else if (since > LEAD_HOLD) last.step = last.more = REST
    const { step, more } = last
    // As far as at the speed of this frame, and on the way up or down of that speed (but not for
    // the unsteadiness of a finger)
    const go = (axis: 0 | 1) =>
      LEAD * (step[axis] + Math.sign(more[axis]) * Math.max(0, Math.abs(more[axis]) - 1))
    if (kind === "pinned") return [go(0), go(1)]
    // Not past the ends of what scrolls
    const el = element ?? document.scrollingElement ?? document.documentElement
    const within = (way: number, at: number, room: number) =>
      at < 0 || at > room ? 0 : -Math.max(-at, Math.min(room - at, -way))
    return [
      within(go(0), el.scrollLeft, el.scrollWidth - el.clientWidth),
      within(go(1), el.scrollTop, el.scrollHeight - el.clientHeight),
    ]
  }

  /** Where a scroller shows its content (viewport). */
  const portOf = (scroller: Element): Box => {
    const rect = boxOf(scroller)
    return {
      left: rect.left + scroller.clientLeft,
      top: rect.top + scroller.clientTop,
      width: scroller.clientWidth,
      height: scroller.clientHeight,
    }
  }

  const viewport = (): Box => ({
    left: 0,
    top: 0,
    width: window.innerWidth,
    height: window.innerHeight,
  })

  /** What the scrollers around it leave visible of something inside `scroller`. */
  const windowOf = (scroller: Element | null): Box | null => {
    let shown: Box | null = null
    for (let s = scroller; s; s = scrollers.get(s)?.scroller ?? null) {
      shown = shown ? cut(shown, portOf(s)) : portOf(s)
    }
    return shown
  }

  /* ------------------------------- Pictures ------------------------------- */

  let pictureCount = 0

  /** Readies a picture for `box` (viewport) of what moves with `frame`; one unit of its canvas is 1 CSS px of the viewport. */
  const sheetFor = (picture: Picture, box: Box, frame: Frame, dpr: number) => {
    const width = Math.max(1, box.width)
    const height = Math.max(1, box.height)
    const scale = Math.min(dpr, MAX_SNAPSHOT / Math.max(width, height))
    const cw = Math.max(1, Math.round(width * scale))
    const ch = Math.max(1, Math.round(height * scale))
    const { canvas } = picture
    const ctx = (picture.ctx ??= canvas.getContext("2d"))
    if (!ctx) throw new Error("no 2d canvas")
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw
      canvas.height = ch
    } else if (ctx.reset) ctx.reset()
    else canvas.width = cw
    ctx.setTransform(
      cw / width,
      0,
      0,
      ch / height,
      (-box.left * cw) / width,
      (-box.top * ch) / height
    )
    const [x, y] = offsetOf(frame)
    picture.left = box.left + x
    picture.top = box.top + y
    picture.width = width
    picture.height = height
    picture.dpr = cw / width
    picture.version = ++pictureCount
    return ctx
  }

  const upload = (picture: Picture) => {
    picture.tex ??= newTexture()
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, picture.tex)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
    const { canvas, ctx } = picture
    // WebKit takes two to three times as long to turn a canvas into a texture as the same pixels from memory
    if (isWebKit && ctx) {
      const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, data)
    } else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas)
  }

  /** The picture of a pinned box (or attached background) itself, shared by all glass over it. */
  const pinnedOf = (element: Element, kind: "pinned" | "attached") => {
    const key = kind === "pinned" ? element : `attached:${idOf(element)}`
    let pin = pinned.get(key)
    if (!pin) {
      pin = {
        frame: { element, kind },
        picture: newPicture(),
        mixed: new Set(),
        taken: false,
        takenAt: 0,
        dirty: true,
        alive: false,
      }
      pinned.set(key, pin)
    }
    return pin
  }
  const ids = new WeakMap<Element, number>()
  let idCount = 0
  const idOf = (element: Element) => {
    let id = ids.get(element)
    if (!id) ids.set(element, (id = ++idCount))
    return id
  }

  /** Is the box painted where it shows now? Else takes a picture of it. */
  const ensurePinned = (pin: Pinned, dpr: number) => {
    const { element, kind } = pin.frame
    const seen = kind === "attached" ? viewport() : cut(boxOf(element), grow(viewport(), FOLLOW_ROOM))
    const [x, y] = offsetOf(pin.frame)
    const now = performance.now()
    const due = pin.dirty || (pin.alive && now - pin.takenAt >= ALIVE_PACE)
    if (pin.taken && !due && holds(pin.picture, seen, x, y)) return
    const area = kind === "attached" ? viewport() : cut(boxOf(element), grow(viewport(), OUTER_ROOM))
    pin.mixed.clear()
    try {
      const ctx = sheetFor(pin.picture, area, pin.frame, dpr)
      const onStale = () => {
        pin.dirty = true
        for (const view of views) view.pending = true
        schedule()
      }
      if (kind === "attached") drawAttached(ctx, element, onStale)
      else {
        drawDom(element, {
          region: toRegion(area),
          open: () => ctx,
          split: (part) => {
            if (part.kind === "content") pin.mixed.add(part.element)
            return null
          },
          onStale,
        })
      }
    } catch (error) {
      console.warn("[liquid-gl] snapshot failed", error)
    }
    upload(pin.picture)
    pin.taken = true
    pin.takenAt = now
    pin.dirty = false
  }

  /**
   * Pictures everything behind `backing.target` that shows in `box` (viewport). `room`: how much
   * more of it the target may come to lie over without a scroll; `whole`: on a single picture.
   */
  const take = (backing: Backing, box: Box, room: number, dpr: number, whole: boolean) => {
    // Text fields already drawn in this frame that show in the picture need their new image (for
    // other glass see `onGlass`)
    if (copies.some(({ view }) => view.onFrame && !isFlat(cut(boxOf(view.host), grow(box, DRIFT_ROOM))))) flush()
    const began = performance.now()
    settle(backing)
    const { target, scroller } = backing
    const home: Frame = { element: scroller, kind: "content" }
    const homeScrolls = movesNow(scroller)
    const pageScrolls = scroller ? movesNow(null) : homeScrolls
    const along = (box: Box, [x, y]: [boolean, boolean]) =>
      grow(box, x ? DRIFT_ROOM : 0, y ? DRIFT_ROOM : 0)

    const areas: Backing["areas"] = []
    const layers: Layer[] = []
    const add = (frame: Frame, area: Box) => {
      const [x, y] = offsetOf(frame)
      areas.push({ frame, ...area, left: area.left + x, top: area.top + y })
      return area
    }
    const near = grow(box, room)
    // Glass that stays in place while its scroller moves needs more of what passes under it
    // (not over something that moves, unless it scrolls: that is pictured again in no time)
    const still = backing.alive && began - lastScroll > SCROLL_SETTLE
    const around = !whole && backing.pin && !still ? along(near, homeScrolls) : near
    const parts = new Map<SnapshotPart, Box>()
    let used = 0
    let ground: number[] | null = null
    backing.mixed.clear()
    backing.videos.length = 0
    add(home, around)
    try {
      drawDom(scroller ?? document.documentElement, {
        target,
        paintTarget: backing.paintTarget,
        paintRoot: !scroller,
        region: toRegion(around),
        open: (part) => {
          const picture = (backing.pictures[used++] ??= newPicture())
          const frame = part ?? home
          layers.push(layerOf(frame, picture))
          return sheetFor(picture, (part && parts.get(part)) ?? around, frame, dpr)
        },
        split: (part, holdsTarget) => {
          const { element, kind } = part
          // (The still canvas inside other glass is part of that glass)
          const full = whole || layers.length >= MAX_LAYERS || element.hasAttribute("data-liquid-gl")
          if (kind === "content") {
            const scrolls = movesNow(element)
            if (full || !(scrolls[0] || scrolls[1])) {
              backing.mixed.add(element)
              return null
            }
            // (Glass fixed to the viewport may sit inside a scroller it does not move with)
            const shown = cut(near, portOf(element))
            const area = add(part, along(isFlat(shown) ? near : shown, scrolls))
            parts.set(part, area)
            return toRegion(area)
          }
          // It moves against the content when the scroller it is pinned in, or the page, scrolls
          const moves = homeScrolls.includes(true) || pageScrolls.includes(true)
          const rect = kind === "attached" ? viewport() : boxOf(element)
          if (full || !moves || rect.width <= 0 || rect.height <= 0) {
            backing.mixed.add(scroller).add(null)
            return null
          }
          if (holdsTarget && kind === "pinned") {
            const area = add(part, near)
            parts.set(part, area)
            return toRegion(area)
          }
          // Only what a scroll can bring the glass over, however far away it is now
          const far = (axis: 0 | 1) => (homeScrolls[axis] || pageScrolls[axis] ? 1e7 : 0)
          if (isFlat(cut(rect, grow(near, far(0), far(1))))) return "skip"
          layers.push(layerOf(part, pinnedOf(element, kind).picture))
          return "apart"
        },
        ground: scroller
          ? undefined
          : (color) => {
              ground = channelsOf(color)
            },
        onVideo: (video) => backing.videos.push(video),
        // Drawn in this frame, but not copied onto its canvas yet
        onGlass: (glass) => {
          if (copies.some(({ canvas }) => canvas === glass)) flush()
        },
        veil: whole
          ? undefined
          : (blur) => {
              layers[layers.length - 1].veil = blur
            },
        onStale: () => {
          backing.dirty = true
          for (const view of views) {
            if (uses(view, backing)) view.pending = true
          }
          schedule()
        },
      })
    } catch (error) {
      console.warn("[liquid-gl] snapshot failed", error)
    }
    for (let i = 0; i < used; i++) upload(backing.pictures[i])
    backing.areas = areas
    backing.layers = layers
    backing.ground = ground
    backing.taken = true
    backing.takenAt = performance.now()
    backing.cost = backing.takenAt - began
    backing.dirty = backing.urgent = backing.turn = false
  }

  /**
   * Is it time to take a stale picture again? While the page scrolls it is kept (a picture is the
   * most a frame can cost), and while the page is being laid out anew it is taken now and then.
   */
  const isDue = (backing: Backing, now: number) => {
    if (backing.turn) return true
    if (!backing.dirty) return false
    if (backing.urgent || !backing.taken) return true
    if (now - lastScroll >= SCROLL_SETTLE) {
      if (now - lastLayout >= LAYOUT_SETTLE || now - backing.takenAt >= LAYOUT_PACE) return true
    }
    settleLater()
    return false
  }

  const layerOf = (frame: Frame, picture: Picture): Layer => {
    const style = frame.element && getComputedStyle(frame.element)
    return {
      frame,
      picture,
      veil: 0,
      radius: (frame.kind === "content" && style && Number.parseFloat(style.borderTopLeftRadius)) || 0,
      fixed: frame.kind === "pinned" && style?.position === "fixed",
    }
  }

  /** Works out what the target scrolls with, and gets hold of what lies behind that scroller. */
  const settle = (backing: Backing) => {
    const { scroller, pin, sticks } = homeOf(backing.target, homes)
    backing.pin = pin
    const [x, y] = movesNow(scroller)
    backing.scrolls = x || y
    backing.holds = sticks && !pin && y
    if (scroller === backing.scroller) return
    release(backing)
    backing.scroller = scroller
    if (!scroller) return
    let outer = scrollers.get(scroller)
    if (!outer) {
      outer = newBacking(scroller, "box")
      scrollers.set(scroller, outer)
    }
    outer.users++
  }
  const release = (backing: Backing) => {
    const outer = backing.scroller && scrollers.get(backing.scroller)
    if (outer && --outer.users <= 0) {
      scrollers.delete(outer.target)
      dropBacking(outer)
      release(outer)
    }
    backing.scroller = null
  }

  /** Everything behind a glass, from the page inwards. */
  const chainOf = (backing: Backing) => {
    const chain = [backing]
    for (let b = backing; b.scroller; ) {
      const outer = scrollers.get(b.scroller)
      if (!outer) break
      chain.unshift((b = outer))
    }
    return chain
  }
  const uses = (view: ViewState, backing: Backing) =>
    view.backing === backing || chainOf(view.backing).includes(backing)

  /** Does the backing show all of `box` (viewport) where things are now? */
  const reaches = (backing: Backing, box: Box) =>
    backing.areas.every((area) => {
      const { element, kind } = area.frame
      const need =
        kind === "content" && element && element !== backing.scroller
          ? cut(box, portOf(element))
          : box
      const [x, y] = offsetOf(area.frame)
      return holds(area, need, x, y)
    })

  /** Blurs `source` into `out` (or itself) with a deviation of `sigma` device px. */
  const blur = (source: Target, out: Target, sigma: number) => {
    const { blurProgram, blurU } = gpu
    const between = borrow(source.w, source.h)
    gl.useProgram(blurProgram)
    gl.uniform1i(blurU.uTex, 0)
    gl.uniform1f(blurU.uSigma, Math.min(sigma, 21))
    gl.viewport(0, 0, source.w, source.h)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindFramebuffer(gl.FRAMEBUFFER, between.fbo)
    gl.bindTexture(gl.TEXTURE_2D, source.tex)
    gl.uniform2f(blurU.uStep, 1 / source.w, 0)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    gl.bindFramebuffer(gl.FRAMEBUFFER, out.fbo)
    gl.bindTexture(gl.TEXTURE_2D, between.tex)
    gl.uniform2f(blurU.uStep, 0, 1 / source.h)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    giveBack(between)
  }
  /** A blurred copy of `source`, or `source` itself where the blur would not show. */
  const blurred = (source: Target, sigma: number) => {
    if (sigma < 0.3) return source
    const out = borrow(source.w, source.h)
    blur(source, out, sigma)
    return out
  }

  /** Does a bend with this profile read past the glass's own edge somewhere? */
  const outward = new WeakMap<Float32Array, boolean>()
  const pullsOutward = (profile: Float32Array) => {
    let value = outward.get(profile)
    if (value === undefined) {
      value = profile.some((v) => v < 0)
      outward.set(profile, value)
    }
    return value
  }

  const profileData = new WeakMap<Float32Array, Float32Array>()
  const profileOf = (profile: Float32Array) => {
    let data = profileData.get(profile)
    if (!data) {
      data = new Float32Array(128)
      data.set(profile.subarray(0, 128))
      profileData.set(profile, data)
    }
    return data
  }

  /** How far the glass is outside what its viewport and scrollers show, CSS px (0: on screen). */
  const distanceOf = (view: ViewState) => {
    const rect = boxOf(view.host)
    let far = 0
    const past = (port: Box) => {
      far = Math.max(
        far,
        port.top - rect.bottom,
        rect.top - port.top - port.height,
        port.left - rect.right,
        rect.left - port.left - port.width
      )
    }
    past(viewport())
    const shown = windowOf(view.backing.scroller)
    if (shown) past(shown)
    return far
  }

  /** How the glass lies on the page now, and where it bends (as far as it has room for). */
  const shapeOf = ({ host, optics }: ViewState, rect: DOMRect): Shape => {
    const w = host.offsetWidth
    const h = host.offsetHeight
    const half = Math.min(w / 2, optics.openBottom ? h : h / 2)
    const radius = Math.min(optics.radius, half)
    const bezel = Math.max(0, Math.min(optics.bezel, Math.min(w, h) / 2 - 1))
    // (A capsule has no room to round: the bend follows its own curve)
    const rounding = bezel > 0 ? Math.max(-1, Math.min(RIM_ROUNDING, (half - radius) / bezel - 1)) : 0
    const turn = Math.max(radius, Math.min(bezel * RIM_TURN, half))
    return {
      w,
      h,
      scaleX: rect.width / w,
      scaleY: rect.height / h,
      dpr: Math.min(window.devicePixelRatio || 1, MAX_DPR),
      radius,
      bezel,
      rounding,
      turn,
      calm: (CORNER_CALM * Math.max(0, rounding)) / RIM_ROUNDING,
      ends: Math.ceil(Math.max(radius + (1 + Math.max(0, rounding)) * bezel, turn)) + 1,
    }
  }

  /** Takes the pictures again that do not show `box` (viewport) as it is now. Tells whether it did. */
  const cover = (view: ViewState, box: Box, now: number, dpr: number) => {
    let took = false
    // What lies behind each scroller around the glass, shared by all glass in there
    for (let inner = view.backing; inner.scroller; ) {
      const outer = scrollers.get(inner.scroller)
      if (!outer) break
      inner = outer
      if (!outer.taken) settle(outer)
      // Only what the scroller shows of the glass needs the page behind it: glass half
      // scrolled out is cut there, and must not have the picture taken again and again
      const port = grow(boxOf(outer.target), OUTER_ROOM / 2)
      const need = cut(cut(box, port), grow(viewport(), OUTER_ROOM))
      if (outer.taken && !isDue(outer, now) && reaches(outer, need)) continue
      const seen = cut(
        boxOf(outer.target),
        grow(viewport(), outer.scroller ? DRIFT_ROOM : OUTER_ROOM)
      )
      const area = grow(isFlat(seen) ? need : seen, OUTER_ROOM)
      const left = Math.floor(Math.min(area.left, need.left))
      const top = Math.floor(Math.min(area.top, need.top))
      take(
        outer,
        {
          left,
          top,
          width: Math.ceil(Math.max(area.left + area.width, need.left + need.width)) - left,
          height: Math.ceil(Math.max(area.top + area.height, need.top + need.height)) - top,
        },
        0,
        dpr,
        false
      )
      took = true
    }
    return took
  }

  /**
   * All pictures behind a glass that covers `box` (viewport), from the page inwards. The first
   * `still` of them stay in place while the glass scrolls (none if they cannot be shown apart from
   * the rest); `follows`: some do not ride along with it.
   */
  const itemsOf = (backing: Backing, box: Box, dpr: number) => {
    const chain = chainOf(backing)
    const items: Item[] = []
    let still = 0
    let follows = false
    let apart = true
    for (const { layers, target: holder, scroller } of chain) {
      const own = holder === backing.target
      const clipLead = leadOf({ element: scroller, kind: "content" })
      for (const layer of layers) {
        const { element, kind } = layer.frame
        const { picture } = layer
        if (kind !== "content" && element) {
          const pin = pinnedOf(element, kind)
          if (pin.picture === picture) ensurePinned(pin, dpr)
        }
        // (What its own scrollers cut off is cut off the glass as well)
        let clip: Box | null = null
        if (kind === "content" && element && element !== backing.scroller && own) clip = portOf(element)
        else if (kind === "attached" && element && element !== document.body && element !== document.documentElement) {
          // (A box around the glass cuts nothing off it, and goes on doing so as both scroll)
          const { left, top, width, height } = boxOf(element)
          if (!holds({ left, top, width, height }, box, 0, 0)) clip = { left, top, width, height }
        }
        const [x, y] = offsetOf(layer.frame)
        items.push({
          layer,
          x: x - picture.left,
          y: y - picture.top,
          clip,
          lead: leadOf(layer.frame),
          clipLead,
          // Behind the scroller around the glass, or filling the viewport behind the page
          extend:
            !own ||
            (kind !== "content" &&
              picture.width >= window.innerWidth - 1 &&
              picture.height >= window.innerHeight - 1),
        })
        if (layer.veil) apart = false
        if (!own || kind !== "content") follows = true
        const stays = !own || layer.fixed || (kind === "attached" && !clip)
        if (still === items.length - 1 && stays) still++
      }
    }
    return { items, still: apart ? still : 0, follows, ground: chain[0].ground }
  }

  /** The item where it will lie behind a glass that goes `lead` further until the frame is shown. */
  const moved = (item: Item, [gx, gy]: Step): Item => {
    const { lead, clipLead, clip } = item
    const x = gx - lead[0]
    const y = gy - lead[1]
    if (!x && !y) return item
    return {
      ...item,
      x: item.x + x,
      y: item.y + y,
      clip: clip && { ...clip, left: clip.left + clipLead[0] - gx, top: clip.top + clipLead[1] - gy },
    }
  }

  /** What a pass looks like: the same again, the same picture. */
  const keyOf = ({ items, ground, box, left, top, part }: Pass) => {
    let key = `${part}:${ground ?? ""}:${box.width}x${box.height}@${(left - box.left).toFixed(2)},${(top - box.top).toFixed(2)}`
    for (const { layer, x, y, clip } of items) {
      key += `|${layer.picture.version}:${(box.left + x).toFixed(2)},${(box.top + y).toFixed(2)}`
      if (layer.veil) key += `~${layer.veil}`
      if (clip) {
        // (Edges outside the glass make no difference)
        const c = cut(clip, box)
        key += `[${(c.left - box.left).toFixed(1)},${(c.top - box.top).toFixed(1)},${c.width.toFixed(1)},${c.height.toFixed(1)}]`
      }
    }
    return key
  }

  /** Puts the pictures of a pass together, as the page shows them. */
  const compose = ({ items, ground, box }: Pass, out: Target) => {
    const { layerProgram, layerU } = gpu
    const kx = out.w / box.width
    const ky = out.h / box.height
    const [r, g, b, a] = ground ?? [0, 0, 0, 0]
    gl.bindFramebuffer(gl.FRAMEBUFFER, out.fbo)
    gl.viewport(0, 0, out.w, out.h)
    gl.clearColor(r, g, b, a)
    gl.clear(gl.COLOR_BUFFER_BIT)
    for (const { layer, x, y, clip, extend } of items) {
      const { picture } = layer
      if (layer.veil) blur(out, out, layer.veil * kx)
      if (!picture.tex || (clip && isFlat(clip))) continue
      gl.bindFramebuffer(gl.FRAMEBUFFER, out.fbo)
      gl.viewport(0, 0, out.w, out.h)
      gl.useProgram(layerProgram)
      gl.enable(gl.BLEND)
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, picture.tex)
      gl.uniform1i(layerU.uTex, 0)
      gl.uniform4f(
        layerU.uMap,
        picture.dpr / kx,
        picture.dpr / ky,
        (box.left + x) * picture.dpr,
        (box.top + y) * picture.dpr
      )
      gl.uniform2f(layerU.uTexSize, picture.canvas.width, picture.canvas.height)
      if (clip) {
        gl.uniform4f(
          layerU.uClip,
          (clip.left - box.left) * kx,
          (clip.top - box.top) * ky,
          (clip.left + clip.width - box.left) * kx,
          (clip.top + clip.height - box.top) * ky
        )
      } else gl.uniform4f(layerU.uClip, -1e5, -1e5, 1e5, 1e5)
      gl.uniform1f(
        layerU.uClipRadius,
        clip ? Math.min(layer.radius, clip.width / 2, clip.height / 2) * kx : 0
      )
      gl.uniform1f(layerU.uExtend, extend ? 1 : 0)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      gl.disable(gl.BLEND)
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  }

  /** Draws some rows of a glass, one pass over the other, unless that is what their canvas shows. */
  const paint = (view: ViewState, strip: Strip, shape: Shape, passes: Pass[]) => {
    const { lensProgram, lensU } = gpu
    const { optics } = view
    const { canvas, top, rows } = strip
    const { w, h, scaleX, scaleY, dpr, bezel } = shape
    const density = Math.min(dpr, view.maxDpr, MAX_ATLAS / Math.max(w, rows))
    const cw = Math.max(1, Math.round(w * density))
    const ch = Math.max(1, Math.round(rows * density))
    let key = `${view.version}|${cw}x${ch}|${top}/${h}|${scaleX.toFixed(3)},${scaleY.toFixed(3)}`
    for (const pass of passes) key += `||${keyOf(pass)}`
    if (key === strip.key && canvas.width === cw && canvas.height === ch) return
    strip.key = key
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw
      canvas.height = ch
    }
    const at = slot(cw, ch)
    const gy = glCanvas.height - at.y - ch
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.enable(gl.SCISSOR_TEST)
    gl.scissor(at.x, gy, cw, ch)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.disable(gl.SCISSOR_TEST)

    const sigmaRim = optics.rimBlur
    const dual =
      sigmaRim !== undefined && optics.rimFocus * (optics.blur - sigmaRim) > 0.3
    const lightRad = (optics.lightAngle * Math.PI) / 180
    passes.forEach((pass, i) => {
      const { box } = pass
      const fit = Math.min(dpr, MAX_SNAPSHOT / Math.max(box.width, box.height))
      const base = borrow(
        Math.max(1, Math.round(box.width * fit)),
        Math.max(1, Math.round(box.height * fit))
      )
      compose(pass, base)
      const kx = base.w / box.width
      const ky = base.h / box.height
      const spread = (kx * (scaleX + scaleY)) / 2
      const body = blurred(base, optics.blur * spread)
      const rim = dual ? blurred(base, sigmaRim * spread) : base

      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      gl.viewport(at.x, gy, cw, ch)
      gl.useProgram(lensProgram)
      gl.uniform2f(lensU.uOrigin, at.x, gy)
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, body.tex)
      gl.activeTexture(gl.TEXTURE1)
      gl.bindTexture(gl.TEXTURE_2D, rim.tex)
      gl.uniform1i(lensU.uBody, 0)
      gl.uniform1i(lensU.uRim, 1)
      gl.uniform2f(lensU.uSnapSize, base.w, base.h)
      gl.uniform4f(
        lensU.uMap,
        scaleX * kx,
        scaleY * ky,
        (pass.left - box.left) * kx,
        (pass.top - box.top) * ky
      )
      gl.uniform2f(lensU.uSize, w, h)
      gl.uniform2f(lensU.uRows, top, ch)
      gl.uniform1f(lensU.uPart, pass.part)
      gl.uniform1f(lensU.uSoft, optics.dispersion > 0 ? 0 : (optics.rimSoftness ?? 0))
      gl.uniform1f(lensU.uDpr, cw / w)
      gl.uniform1f(lensU.uRadius, shape.radius)
      gl.uniform1f(lensU.uBezel, bezel)
      gl.uniform1f(lensU.uRounding, shape.rounding)
      gl.uniform1f(lensU.uTurn, shape.turn)
      gl.uniform1f(lensU.uCalm, shape.calm)
      gl.uniform1f(lensU.uCurvature, optics.curvature)
      gl.uniform1f(lensU.uPeak, optics.peak)
      gl.uniform1f(lensU.uOpenBottom, optics.openBottom ? 1 : 0)
      gl.uniform4fv(lensU.uProfile, profileOf(optics.profile))
      gl.uniform1f(lensU.uDual, dual ? 1 : 0)
      gl.uniform1f(lensU.uRimFocus, optics.rimFocus)
      gl.uniform1f(lensU.uRimFromBody, sigmaRim !== undefined ? 1 : 0)
      gl.uniform1f(lensU.uSpecOpacity, optics.specularOpacity)
      gl.uniform1f(lensU.uSpecSat, optics.specularSaturation)
      gl.uniform1f(lensU.uColRim, optics.colouredRimOpacity)
      gl.uniform1f(lensU.uLight, Math.atan2(-Math.cos(lightRad), Math.sin(lightRad)))
      gl.uniform1f(lensU.uDispersion, optics.dispersion)
      gl.uniform1f(lensU.uSaturate, optics.saturation)
      if (i > 0) gl.enable(gl.BLEND)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      gl.disable(gl.BLEND)
      giveBack(base, body, rim)
    })
    copies.push({ view, canvas, x: at.x, y: at.y, w: cw, h: ch })
  }

  /** The canvas for some rows of a glass (`"all"`: the one the glass came with). */
  const stripOf = (view: ViewState, name: string, top: number, rows: number) => {
    let strip = view.strips.get(name)
    if (!strip) {
      const canvas = name === "all" ? view.canvas : document.createElement("canvas")
      if (name !== "all") {
        canvas.setAttribute("data-liquid-gl", "")
        canvas.style.cssText = "position:absolute;left:0;width:100%"
        view.canvas.before(canvas)
      }
      strip = { canvas, top: -1, rows: -1, key: "" }
      view.strips.set(name, strip)
    }
    if (strip.top !== top || strip.rows !== rows) {
      strip.top = top
      strip.rows = rows
      if (name !== "all") {
        strip.canvas.style.top = `${top}px`
        strip.canvas.style.height = `${rows}px`
      }
    }
    return strip
  }
  const dropStrip = (view: ViewState, name: string) => {
    const strip = view.strips.get(name)
    if (!strip) return
    view.strips.delete(name)
    strip.canvas.width = strip.canvas.height = 0
    if (strip.canvas !== view.canvas) strip.canvas.remove()
  }

  /** Readies the canvas that holds the still part of the backdrop in place. Tells where it is, if it can. */
  const hold = (view: ViewState, rect: DOMRect, h: number): { still: Still; box: Box } | null => {
    const { scroller } = view.backing
    const port = scroller ? portOf(scroller) : viewport()
    const all = Math.floor(port.height)
    let { still } = view
    if (!still) {
      const rail = document.createElement("span")
      const canvas = document.createElement("canvas")
      rail.setAttribute("data-liquid-gl", "")
      canvas.setAttribute("data-liquid-gl", "")
      rail.style.cssText = "position:absolute;left:0;right:0"
      canvas.style.cssText = "position:sticky;display:block;width:100%"
      rail.append(canvas)
      view.host.prepend(rail)
      // WebKit goes on cutting a sticky box to where the glass was before the page scrolled (on iOS
      // until something else changes), unless the glass that cuts it is a layer of its own
      if (isWebKit) view.host.style.transform = "translateZ(0)"
      still = view.still = { rail, canvas, top: -1, rows: -1, shift: 0, key: "" }
    }
    const { canvas, rail } = still
    const rows = h > all * 0.6 ? all : Math.min(all, Math.ceil(h) + HOLD_ROOM * 2)
    // It follows glass shorter than the screen in steps, long before the glass gets to its end
    const first = rect.top - port.top
    const last = rect.bottom - port.top
    let { top } = still
    if (
      rows !== still.rows ||
      (top > 0 && first - top < HOLD_ROOM / 2) ||
      (top + rows < all && top + rows - last < HOLD_ROOM / 2)
    ) {
      top = Math.max(0, Math.min(all - rows, Math.round(first) - HOLD_ROOM))
    }
    if (top !== still.top || rows !== still.rows) {
      still.top = top
      still.rows = rows
      rail.style.top = rail.style.bottom = `${-all}px`
      canvas.style.top = `${top + still.shift}px`
      canvas.style.height = `${rows}px`
      boxes.delete(canvas)
    }
    const box: Box = { left: rect.left, top: port.top + top, width: rect.width, height: rows }
    // (Off screen it does not stick yet)
    if (first >= all || last <= 0) return { still, box }
    const off = () => boxOf(canvas).top - box.top
    if (Math.abs(off()) > 0.25) {
      still.shift -= off()
      canvas.style.top = `${top + still.shift}px`
      boxes.delete(canvas)
      if (Math.abs(off()) > 1) return null
    }
    return { still, box }
  }
  const letGo = (view: ViewState) => {
    if (!view.still) return
    view.still.rail.remove()
    view.still = null
    if (isWebKit) view.host.style.removeProperty("transform")
  }

  const draw = (view: ViewState) => {
    if (lost) return
    const { host, optics, backing } = view
    if (!(host.offsetWidth > 1 && host.offsetHeight > 1) || !host.isConnected) return
    if (!backing.taken) settle(backing)
    const rect = boxOf(host)
    if (rect.width < 0.5 || rect.height < 0.5) {
      view.pending = true
      return
    }
    view.pending = false
    const now = performance.now()
    const shape = shapeOf(view, rect)
    const { w, h, scaleX, scaleY, dpr, bezel, ends } = shape

    // A bend that only pulls inward needs no more of the page than the glass
    // covers, unless it is strong enough to reach across and out the other side
    const pull = optics.peak * 0.5
    const past =
      optics.curvature < 0 || pullsOutward(optics.profile)
        ? pull
        : Math.max(0, pull - Math.min(w, h))
    const margin = snap(
      (past + Math.max(optics.blur, optics.rimBlur ?? 0) * 3 + 2) * Math.max(scaleX, scaleY)
    )
    const own: Frame = backing.pin
      ? { element: backing.pin, kind: "pinned" }
      : { element: backing.scroller, kind: "content" }
    const [ox, oy] = offsetOf(own)
    // The part of the page some rows of the lens read (viewport, CSS px), on whole px of what the
    // glass itself moves with: it stays the same box of that content however far it is scrolled
    const read = (top: number, rows: number): Box => {
      const x = Math.floor(snap(rect.left + ox) - margin)
      const y = Math.floor(snap(rect.top + top * scaleY + oy) - margin)
      return {
        left: x - ox,
        top: y - oy,
        width: Math.ceil(snap(rect.right + ox) + margin) - x,
        height: Math.ceil(snap(rect.top + (top + rows) * scaleY + oy) + margin) - y,
      }
    }

    // Tall glass: only the rows near the screen, on several canvases
    const tall = view.panel && !view.live && h > STRIP * 1.25
    const screen = viewport()
    const far = view.ready ? 0 : distanceOf(view)
    const within = (room: number): [from: number, to: number] => [
      Math.max(0, Math.min(h, (screen.top - room - rect.top) / scaleY)),
      Math.max(0, Math.min(h, (screen.top + screen.height + room - rect.top) / scaleY)),
    ]
    const [from, to] = tall ? within(far + screen.height / 2) : [0, h]
    if (from >= to) return

    // Glass moving over its content by itself (a drawer following the finger)
    const moving = now < view.movingUntil
    const spot = view.lastSpot
    const sx = rect.left + ox
    const sy = rect.top + oy
    if (spot && (Math.abs(spot[0] - sx) > 0.75 || Math.abs(spot[1] - sy) > 0.75)) {
      view.driftUntil = now + 1000
    }
    view.lastSpot = [sx, sy]
    const drifting = now < view.driftUntil

    const box = read(from, to - from)
    if (view.live || !backing.taken || isDue(backing, now) || !reaches(backing, box)) {
      const room = view.live ? 0 : drifting ? DRIFT_ROOM : moving ? MOVING_ROOM : 0
      const [a, b] = tall ? within(far + screen.height) : [0, h]
      take(backing, read(a, b - a), room, dpr, view.live)
    }
    cover(view, box, now, dpr)
    let { items, still, follows, ground } = itemsOf(backing, box, dpr)

    // What stays in place behind glass that scrolls goes on a canvas that stays in place too
    const held =
      still > 0 &&
      view.panel &&
      !view.live &&
      !view.manual &&
      backing.holds &&
      optics.curvature === 0 &&
      !optics.openBottom &&
      Math.abs(scaleX - 1) + Math.abs(scaleY - 1) < 0.002 &&
      h >= bezel * 2 + HOLD_MIDDLE
        ? hold(view, rect, h)
        : null
    if (held) {
      const area = { ...held.box, top: held.box.top - margin, height: held.box.height + margin * 2, left: box.left, width: box.width }
      if (cover(view, area, now, dpr)) ({ items, still, follows, ground } = itemsOf(backing, box, dpr))
      paint(view, held.still, { ...shape, h: held.still.rows }, [
        {
          items: items.slice(0, still),
          ground,
          box: area,
          left: rect.left,
          top: held.box.top - held.still.top,
          part: 1,
        },
      ])
    } else if (view.still) letGo(view)

    const seen = (first: number, last: number) =>
      rect.top + last * scaleY > -FOLLOW_ROOM && rect.top + first * scaleY < screen.height + FOLLOW_ROOM
    view.follows =
      follows &&
      !backing.pin &&
      backing.scrolls &&
      (held ? seen(0, ends) || seen(h - ends, h) : seen(0, h))

    const lead = view.manual || view.live ? REST : leadOf(own)
    const drifts = (step: Step) => Math.abs(step[0] - lead[0]) + Math.abs(step[1] - lead[1]) > 0.1
    view.leads = items.some((item) => drifts(item.lead))

    // What rides with the glass, and all of it at its ends
    const wanted = new Set<string>()
    const strip = (name: string, top: number, rows: number, isEnd: boolean) => {
      wanted.add(name)
      const room = isEnd && held ? FOLLOW_ROOM + Math.min(screen.height / 2, scrollSpeed * 2) : screen.height / 2
      const [first, last] = tall ? within(far + room) : [0, h]
      if (top >= last || top + rows <= first) return
      // (The ends look as far into the glass as their bend pulls)
      const a = Math.max(0, top - pull)
      const b = Math.min(h, top + rows + pull)
      const pass = { box: read(a, b - a), left: rect.left, top: rect.top }
      const ahead = items.map((item) => moved(item, lead))
      const riding = ahead.slice(still)
      paint(
        view,
        stripOf(view, name, top, rows),
        shape,
        !held
          ? [{ ...pass, items: ahead, ground, part: 0 }]
          : [
              ...(isEnd ? [{ ...pass, items: ahead.slice(0, still), ground, part: 2 as const }] : []),
              ...(riding.length ? [{ ...pass, items: riding, ground: null, part: 0 as const }] : []),
            ]
      )
    }
    if (held && ends * 2 < h) {
      strip("start", 0, ends, true)
      strip("end", h - ends, ends, true)
      if (items.length > still) {
        for (let top = ends; top < h - ends; top += STRIP) strip(`at ${top}`, top, Math.min(STRIP, h - ends - top), false)
      }
    } else if (tall) {
      for (let top = 0; top < h; top += STRIP) strip(`at ${top}`, top, Math.min(STRIP, h - top), !!held)
    } else strip("all", 0, h, true)
    for (const name of view.strips.keys()) if (!wanted.has(name)) dropStrip(view, name)
  }

  /* --------------------------------- Atlas -------------------------------- */

  // Every view of a frame is drawn into its own part of the shared canvas and
  // copied out at the end: one wait for the GPU per frame, not one per view.
  const MAX_ATLAS = Math.min(4096, gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number)
  glCanvas.width = glCanvas.height = Math.min(2048, MAX_ATLAS)
  let atlasX = 0
  let atlasY = 0
  let rowHeight = 0
  const copies: {
    view: ViewState
    canvas: HTMLCanvasElement
    x: number
    y: number
    w: number
    h: number
  }[] = []

  /** A free part of the shared canvas (top-left, image coordinates). */
  const slot = (w: number, h: number) => {
    if (w > glCanvas.width || h > glCanvas.height) {
      flush()
      glCanvas.width = Math.min(MAX_ATLAS, Math.max(glCanvas.width, w))
      glCanvas.height = Math.min(MAX_ATLAS, Math.max(glCanvas.height, h))
    }
    if (atlasX + w > glCanvas.width) {
      atlasX = 0
      atlasY += rowHeight
      rowHeight = 0
    }
    if (atlasY + h > glCanvas.height) flush()
    const at = { x: atlasX, y: atlasY }
    atlasX += w
    rowHeight = Math.max(rowHeight, h)
    return at
  }

  let pixels = new Uint8Array(0)
  /**
   * Glass its owner turns into an image (text fields): all of it is read from the GPU at once, as
   * every read waits for the GPU to finish, and put onto the canvases from memory.
   */
  const readBack = (read: typeof copies) => {
    const began = performance.now()
    const left = Math.min(...read.map(({ x }) => x))
    const top = Math.min(...read.map(({ y }) => y))
    const width = Math.max(...read.map(({ x, w }) => x + w)) - left
    const height = Math.max(...read.map(({ y, h }) => y + h)) - top
    if (pixels.length < width * height * 4) pixels = new Uint8Array(width * height * 4)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.readPixels(left, glCanvas.height - top - height, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
    for (const { view, canvas, x, y, w, h } of read) {
      const ctx = canvas.getContext("2d", { willReadFrequently: true })
      if (!ctx) continue
      const image = ctx.createImageData(w, h)
      const { data } = image
      for (let row = 0; row < h; row++) {
        // (The GPU's rows start at the bottom)
        const from = ((top + height - 1 - (y + row)) * width + x - left) * 4
        data.set(pixels.subarray(from, from + w * 4), row * w * 4)
      }
      for (let i = 3; i < data.length; i += 4) {
        const alpha = data[i]
        if (alpha === 255 || alpha === 0) continue
        for (let c = i - 3; c < i; c++) data[c] = (data[c] * 255) / alpha
      }
      ctx.putImageData(image, 0, 0)
      view.onFrame?.(canvas)
    }
    const cost = (performance.now() - began) / read.length
    for (const { view } of read) view.backing.readCost = cost
  }

  /** Copies everything drawn since the last flush onto its own canvas. */
  function flush() {
    const read = copies.filter(({ view }) => view.onFrame)
    if (read.length) readBack(read)
    for (const { view, canvas, x, y, w, h } of copies) {
      const ctx = view.onFrame ? null : canvas.getContext("2d")
      if (!ctx) continue
      ctx.clearRect(0, 0, w, h)
      ctx.drawImage(glCanvas, x, y, w, h, 0, 0, w, h)
    }
    for (const { view } of copies) {
      if (view.ready) continue
      view.ready = true
      // (In this same frame, for what is painted above the canvas)
      view.canvas.dataset.ready = ""
      view.onReady?.()
    }
    copies.length = 0
    atlasX = atlasY = rowHeight = 0
  }

  /* --------------------------- Frame scheduling --------------------------- */

  let frame = 0
  function schedule() {
    if (frame || lost) return
    frame = requestAnimationFrame(tick)
  }
  /** `started`: when the frame began, for a tick that comes with one. */
  function tick(started?: number) {
    frame = 0
    forget()
    const now = performance.now()
    let moving = findMoving(now)
    const follows = followed
    let hasDirty = false
    for (const view of views) {
      if (view.backing.dirty) hasDirty = true
      if (view.movingUntil > now) {
        view.pending = true
        moving = true
      }
    }
    const ordered =
      hasDirty && views.size > 1
        ? [...views].sort((a, b) => {
            if (a.host === b.host) return 0
            const pos = a.host.compareDocumentPosition(b.host)
            if (pos & Node.DOCUMENT_POSITION_DISCONNECTED) return 0
            if (pos & Node.DOCUMENT_POSITION_FOLLOWING) return -1
            if (pos & Node.DOCUMENT_POSITION_PRECEDING) return 1
            return 0
          })
        : views
    // The faster the scroll, the further ahead glass has to be ready for the next frames
    const room = FOLLOW_ROOM + Math.min(window.innerHeight / 2, scrollSpeed * 2)
    const soon = Math.max(room, window.innerHeight * AHEAD)
    const ahead: [far: number, view: ViewState][] = []
    const step = (view: ViewState) => {
      // Glass its owner moves frame by frame is drawn by the owner (`render()`),
      // once ahead of time so the first press does not pay for warming up
      if (view.manual ? view.ready || view.live : !(view.backing.dirty || view.pending || view.live)) return
      const reach = view.ready ? room : soon
      const { away } = view
      if (away && away.far - (travelled - away.at) > reach) return
      const far = distanceOf(view)
      view.away = far > reach ? { far, at: travelled } : null
      if (far <= room && !view.manual) draw(view)
      else {
        // Off screen: drawn once it comes back, the first time ahead of that
        view.follows = false
        if (!view.ready) ahead.push([far, view])
      }
    }
    // Glass that is read back goes first, while the GPU has nothing else to finish before it
    for (const view of ordered) if (view.onFrame) step(view)
    if (copies.length) flush()
    for (const view of ordered) if (!view.onFrame) step(view)
    if (ahead.length) {
      const until = Math.max(now + AHEAD_BUDGET, performance.now() + 2)
      ahead.sort((a, b) => a[0] - b[0])
      for (const [far, view] of ahead) {
        if (far > soon) break
        if (performance.now() > until) {
          schedule()
          break
        }
        draw(view)
      }
    }
    flush()
    if (follows) {
      spent = performance.now() - now
      credit -= spent
    }
    dropUnused()
    trimPool()
    keepPace(now, started)
    for (const view of views) {
      if (!view.leads) continue
      view.leads = false
      view.pending = moving = true
    }
    if (moving) schedule()
    else {
      for (const view of views) {
        if (view.live && !view.manual) {
          schedule()
          break
        }
      }
    }
  }

  /**
   * A browser scrolls the page by itself and shows it before any script has drawn the glass for the
   * new offset: for that frame, a wallpaper that stands still would move along inside the glass, and
   * jump back in the next. A background attached to the viewport tells it that the page looks
   * different at every offset, so it shows a scroll together with what was drawn for it (Chromium,
   * Safari on the Mac). This box has no size and paints nothing; it takes two layers, as a single
   * one is left to the compositor. It is only there while such glass is on screen, and not where
   * the page is too busy to keep up: smooth scrolling comes first then.
   */
  let pacer: HTMLElement | null = null
  let late = 0
  let lateCount = 0
  let freeUntil = 0
  let lastFollowed = 0
  const keepPace = (now: number, started: number | undefined) => {
    if (pacer && started !== undefined && now - lastScroll < 50) {
      late += performance.now() - started
      if (++lateCount === 16) {
        if (late / lateCount > PACE_LIMIT) freeUntil = now + PACE_RETRY
        late = lateCount = 0
      }
    }
    let follows = false
    for (const view of views) follows ||= view.follows
    if (follows) lastFollowed = now
    if (now < freeUntil || (!follows && now - lastFollowed > 1000)) {
      pacer?.remove()
      pacer = null
    } else if (follows && !pacer) {
      pacer = document.createElement("span")
      pacer.setAttribute("data-liquid-gl", "")
      pacer.setAttribute("aria-hidden", "true")
      const none = "linear-gradient(transparent,transparent)"
      pacer.style.cssText = `position:fixed;top:0;left:0;width:0;height:0;visibility:hidden;pointer-events:none;background:${none} fixed,${none}`
      document.body.append(pacer)
      late = lateCount = 0
    }
  }

  /** Lets go of pinned boxes no glass lies over any more. */
  const dropUnused = () => {
    if (!pinned.size) return
    const used = new Set<Picture>()
    const collect = (backing: Backing) => {
      for (const layer of backing.layers) used.add(layer.picture)
    }
    for (const view of views) collect(view.backing)
    scrollers.forEach(collect)
    for (const [key, pin] of pinned) {
      if (used.has(pin.picture)) continue
      dropPicture(pin.picture)
      pinned.delete(key)
    }
  }

  /** Is there a new picture of something moving in this frame? */
  let followed = false
  let credit = 0
  let credited = 0
  /** What the last frame with new pictures of something moving took this thread, ms (0: there were none in it). */
  let spent = 0
  /**
   * What moves is followed as fast as the page can afford, all glass together: the pictures that
   * are the oldest come first, for as long as the time lasts that has been earned since. A frame
   * that comes late was held up by the last ones as well, if not here, then on the GPU.
   */
  const takeTurns = (waiting: Set<Backing>, now: number) => {
    const gap = now - credited
    const held = spent && Math.max(0, gap - LATE_FRAME - spent)
    credit = Math.max(-ALIVE_DEBT, Math.min(ALIVE_CREDIT, credit + gap * ALIVE_SHARE - held))
    credited = now
    spent = 0
    let left = credit
    for (const backing of [...waiting].sort((a, b) => a.takenAt - b.takenAt)) {
      if (left <= 0) break
      if (now - backing.takenAt < (backing.readCost ? ALIVE_READ_PACE : ALIVE_PACE)) continue
      backing.turn = true
      left -= backing.cost + backing.readCost
    }
    return left < credit
  }

  /**
   * Finds what is moving right now: animations keep the glass behind or in front of which they run
   * up to date, frame by frame, for as long as they run. Tells whether anything does.
   */
  const findMoving = (now: number) => {
    const backings = new Set<Backing>(scrollers.values())
    for (const view of views) backings.add(view.backing)
    let any = false
    for (const backing of backings) {
      backing.alive = backing.videos.some((video) => !video.paused && !video.ended)
      backing.turn = false
    }
    for (const pin of pinned.values()) pin.alive = false
    const targets = new Set<Element>()
    for (const { playState, timeline, effect } of document.getAnimations?.() ?? []) {
      // (One that a scroll drives only moves with it)
      if (playState !== "running" || (timeline !== document.timeline && now - lastScroll > 100)) continue
      const target = effect instanceof KeyframeEffect && !effect.pseudoElement ? effect.target : null
      if (target && !isOwn(target)) targets.add(target)
    }
    for (const target of targets) {
      for (const backing of backings) backing.alive ||= backing.taken && shows(backing, target)
      for (const pin of pinned.values()) pin.alive ||= pin.frame.element.contains(target)
    }
    const waiting = new Set<Backing>()
    for (const view of views) {
      if (view.manual || (view.away && view.ready)) continue
      const seen = chainOf(view.backing)
      const follows =
        seen.some(({ alive }) => alive) ||
        seen.some(({ layers }) =>
          layers.some(({ frame: { element, kind } }) => kind !== "content" && element && pinnedOf(element, kind).alive)
        ) ||
        [...targets].some((target) => target.contains(view.host))
      if (!follows) continue
      view.pending = any = true
      for (const backing of seen) if (backing.alive) waiting.add(backing)
    }
    followed = takeTurns(waiting, now)
    return any
  }

  /**
   * An animation or transition on the glass or around it (an overlay sliding or
   * scaling in, a drawer following the finger) moves the glass without telling
   * anyone: it is drawn every frame for a while, and once more when it ends.
   */
  const onMotion = (event: Event) => {
    const moved = event.target
    if (!(moved instanceof Element) || isOwn(moved)) return
    const ending = event.type.endsWith("end") || event.type.endsWith("cancel")
    const now = performance.now()
    // (One that starts is followed from the next frame on, see `findMoving`)
    let any = !ending
    forget()
    for (const view of views) {
      const { backing } = view
      if (moved.contains(view.host)) {
        view.movingUntil = ending ? Math.max(view.movingUntil, now + 50) : now + ANIMATION_WINDOW
        view.pending = true
        view.away = null
        // Its own background is part of the picture
        if (ending && moved === backing.target) backing.dirty = true
        any = true
      } else if (ending && backing.taken && !backing.dirty && !backing.target.contains(moved)) {
        // Something behind the glass looks different now (a row lit up under the pointer)
        if (!shows(backing, moved)) continue
        backing.dirty = view.pending = true
        any = true
      }
    }
    if (any) schedule()
  }
  /** A video behind the glass starts, or shows another frame. */
  const onVideo = ({ target }: Event) => {
    if (!(target instanceof HTMLVideoElement)) return
    forget()
    const check = (backing: Backing) => {
      if (backing.taken && shows(backing, target)) backing.dirty = true
    }
    scrollers.forEach(check)
    for (const view of views) {
      check(view.backing)
      view.pending = true
    }
    schedule()
  }
  const VIDEO_EVENTS = ["play", "seeked", "loadeddata"]
  const MOTION_EVENTS = [
    "transitionrun",
    "transitionend",
    "transitioncancel",
    "animationstart",
    "animationend",
    "animationcancel",
  ]

  /* ------------------------------ Invalidation ---------------------------- */

  /**
   * Draws right away. Sizes are reported after layout and before the frame is painted: new glass
   * (an opening menu) already has its lens in the first frame, and resized glass keeps up.
   */
  const drawNow = () => {
    cancelAnimationFrame(frame)
    tick()
  }
  const resize = new ResizeObserver((entries) => {
    for (const entry of entries) {
      for (const view of views) {
        if (view.host !== entry.target) continue
        view.pending = true
        view.away = null
      }
    }
    drawNow()
  })

  let lastLayout = -Infinity
  /** Sizes of the boxes the glass is in, and how many pieces of glass are in each. */
  const around = new Map<Element, { users: number; size: string }>()
  const layout = new ResizeObserver((entries) => {
    let any = false
    for (const { target: box, contentRect } of entries) {
      const entry = around.get(box)
      if (!entry) continue
      const size = `${Math.round(contentRect.width)}x${Math.round(contentRect.height)}`
      const before = entry.size
      entry.size = size
      if (!before || before === size) continue
      // Laid out anew: what is behind the glass in there may have moved under it
      for (const view of views) {
        if (!box.contains(view.host)) continue
        if (!view.host.contains(box)) view.backing.dirty = true
        view.pending = any = true
      }
      for (const [scroller, outer] of scrollers) {
        if (box.contains(scroller)) outer.dirty = any = true
      }
    }
    if (!any) return
    lastLayout = performance.now()
    for (const view of views) view.away = null
    drawNow()
  })
  const watch = (host: Element) => {
    const boxes: Element[] = []
    for (let el = host.parentElement; el; el = el.parentElement) {
      boxes.push(el)
      const entry = around.get(el)
      if (entry) entry.users++
      else {
        around.set(el, { users: 1, size: "" })
        layout.observe(el)
      }
    }
    return boxes
  }
  const unwatch = (el: Element) => {
    const entry = around.get(el)
    if (!entry || --entry.users > 0) return
    around.delete(el)
    layout.unobserve(el)
  }

  let lastScroll = -Infinity
  /** CSS px between the last two scroll events, and all of them together. */
  let scrollSpeed = 0
  let travelled = 0
  const scrolled = new WeakMap<Element | Document, [x: number, y: number]>()
  let settleTimer = 0
  /** Draws once more when the page has come to rest, for pictures that were kept. */
  function settleLater() {
    if (settleTimer) return
    const now = performance.now()
    const rest = Math.max(lastScroll + SCROLL_SETTLE, lastLayout + LAYOUT_SETTLE) - now
    settleTimer = window.setTimeout(() => {
      settleTimer = 0
      const now = performance.now()
      if (now - lastScroll < SCROLL_SETTLE) {
        settleLater()
        return
      }
      scrollSpeed = 0
      for (const view of views) {
        view.pending = true
        view.away = null
      }
      schedule()
    }, Math.max(16, rest + 1))
  }
  const onScroll = (event: Event) => {
    const from = event.target instanceof Element ? event.target : document
    const scroller =
      from === document || from === document.documentElement || from === document.body
        ? null
        : (from as Element)
    lastScroll = performance.now()
    const at: [number, number] = scroller
      ? [scroller.scrollLeft, scroller.scrollTop]
      : [window.scrollX, window.scrollY]
    const before = scrolled.get(scroller ?? document)
    scrolled.set(scroller ?? document, at)
    scrollSpeed = before ? Math.max(Math.abs(at[0] - before[0]), Math.abs(at[1] - before[1])) : 0
    // (The first scroll of a box: from anywhere)
    if (before) travelled += scrollSpeed
    else for (const view of views) view.away = null
    // A picture of things that now moved against each other is no good any more
    const part = (backing: Backing) => {
      if (backing.mixed.has(scroller)) backing.dirty = backing.urgent = true
    }
    for (const view of views) {
      part(view.backing)
      // The rest ride along; glass that moved is put together and drawn again
      view.pending = true
    }
    scrollers.forEach(part)
    for (const pin of pinned.values()) {
      if (pin.mixed.has(scroller)) pin.dirty = true
    }
    settleLater()
    // Scroll events come before the animation callbacks of the same frame: the glass is
    // drawn for the very offset that frame shows
    schedule()
  }
  const invalidateAll = () => {
    for (const view of views) {
      view.backing.dirty = true
      view.away = null
    }
    for (const outer of scrollers.values()) outer.dirty = true
    for (const pin of pinned.values()) pin.dirty = true
    schedule()
  }

  const isOwn = (node: Node) =>
    node instanceof Element && node.closest("[data-liquid-gl]") !== null

  /** `node` comes after `el` in the document and does not hold it: painted over it. */
  const follows = (el: Element, node: Node) =>
    (el.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0 &&
    !node.contains(el)

  const meets = (r: DOMRect, areas: Backing["areas"]) =>
    areas.some((area) => {
      const [x, y] = offsetOf(area.frame)
      return (
        r.right + x > area.left &&
        r.left + x < area.left + area.width &&
        r.bottom + y > area.top &&
        r.top + y < area.top + area.height
      )
    })

  /** Is `node` something behind `backing.target`, as far as its box and its place in the page tell? */
  const shows = ({ target, pin, scroller, areas }: Backing, node: Element) =>
    areas.length > 0 &&
    !target.contains(node) &&
    !node.contains(target) &&
    (pin !== null || !follows(target, node)) &&
    (!scroller || scroller.contains(node)) &&
    meets(boxOf(node), areas)

  /** Added without moving anything on the page: overlays and their empty containers. */
  const overlays = new WeakSet<Node>()
  const takesNoRoom = (node: Node) => {
    if (!(node instanceof Element)) return node.nodeType === Node.COMMENT_NODE
    if (!node.isConnected) return false
    const { display, position } = getComputedStyle(node)
    if (display === "none" || position === "fixed" || position === "absolute") return true
    const rect = node.getBoundingClientRect()
    return display !== "contents" && rect.width * rect.height === 0
  }

  /** Set on whole parts of the page while an overlay is open; nothing looks different for it. */
  const UNSEEN = /^(inert|aria-hidden|data-base-ui-|data-floating-ui-)/

  const mutations = new MutationObserver((records) => {
    // Each changed element, and whether only its inline style changed
    const changed = new Map<Element, boolean>()
    const note = (node: Node, styleOnly: boolean) => {
      const element = node instanceof Element ? node : node.parentElement
      if (!element || isOwn(element)) return
      changed.set(element, (changed.get(element) ?? true) && styleOnly)
    }
    /** Boxes an overlay was taken out of, and what stood before it. */
    const emptied: { parent: Element; before: Node | null }[] = []
    for (const record of records) {
      if (record.type === "childList") {
        const parent = record.target as Element
        for (const node of record.addedNodes) {
          if (isOwn(node)) continue
          // An overlay added to <body> lies over the glass and moves nothing: only it is looked at
          if (takesNoRoom(node)) overlays.add(node)
          else note(parent, false)
          note(node, false)
        }
        for (const node of record.removedNodes) {
          if (isOwn(node) || isOwn(parent)) continue
          if (overlays.has(node)) emptied.push({ parent, before: record.previousSibling })
          else note(parent, false)
        }
      } else if (record.attributeName === null || !UNSEEN.test(record.attributeName)) {
        note(record.target, record.attributeName === "style")
      }
    }
    if (!changed.size && !emptied.length) return
    forget()

    /** Has something changed that is in the pictures behind `backing.target`? */
    const check = (backing: Backing) => {
      const { target: el, pin, scroller, taken } = backing
      if (backing.dirty || !taken) return
      for (const [node, styleOnly] of changed) {
        if (!node.isConnected || (node !== el && el.contains(node))) continue
        if (!pin && follows(el, node)) continue
        if (node.contains(el)) {
          // (A script that only moves the glass, or an overlay around it, changes no picture)
          if (styleOnly) continue
          backing.dirty = true
          return
        }
        if (scroller && !scroller.contains(node)) continue
        if (meets(boxOf(node), backing.areas)) {
          backing.dirty = true
          return
        }
      }
      for (const { parent, before } of emptied) {
        if (el.contains(parent) || (scroller && !scroller.contains(parent))) continue
        if (!pin) {
          // It stood after the glass: over it
          if (before ? before.contains(el) || follows(el, before) : follows(el, parent)) continue
        }
        if (parent.contains(el) || !parent.isConnected || meets(boxOf(parent), backing.areas)) {
          backing.dirty = true
          return
        }
      }
    }
    scrollers.forEach(check)
    for (const view of views) {
      if (!view.live) check(view.backing)
      // Whatever changed may have moved the glass: it is drawn again if it did
      view.pending = true
      view.away = null
    }
    for (const { frame, dirty } of pinned.values()) {
      if (dirty) continue
      const { element, kind } = frame
      const touches = (node: Element) =>
        node.contains(element) || (kind === "pinned" && element.contains(node))
      if ([...changed.keys()].some(touches) || emptied.some(({ parent }) => element.contains(parent))) {
        pinnedOf(element, kind as "pinned" | "attached").dirty = true
      }
    }
    schedule()
  })

  let listening = false
  const listen = (on: boolean) => {
    if (on === listening) return
    listening = on
    if (on) {
      addEventListener("scroll", onScroll, { capture: true, passive: true })
      for (const type of MOTION_EVENTS) document.addEventListener(type, onMotion, true)
      for (const type of VIDEO_EVENTS) document.addEventListener(type, onVideo, true)
      addEventListener("resize", invalidateAll)
      document.fonts?.addEventListener?.("loadingdone", invalidateAll)
      mutations.observe(document.documentElement, {
        subtree: true,
        childList: true,
        attributes: true,
        characterData: true,
      })
    } else {
      removeEventListener("scroll", onScroll, { capture: true })
      for (const type of MOTION_EVENTS) document.removeEventListener(type, onMotion, true)
      for (const type of VIDEO_EVENTS) document.removeEventListener(type, onVideo, true)
      removeEventListener("resize", invalidateAll)
      document.fonts?.removeEventListener?.("loadingdone", invalidateAll)
      mutations.disconnect()
    }
  }

  glCanvas.addEventListener("webglcontextlost", (event) => {
    event.preventDefault()
    lost = true
  })
  glCanvas.addEventListener("webglcontextrestored", () => {
    const prepared = prepare()
    if (!prepared) return
    gpu = prepared
    lost = false
    // Textures are gone: every picture is taken again on the next frame
    const reset = (backing: Backing) => {
      for (const picture of backing.pictures) picture.tex = null
      backing.taken = false
      backing.dirty = true
    }
    for (const view of views) {
      reset(view.backing)
      for (const strip of view.strips.values()) strip.key = ""
      if (view.still) view.still.key = ""
      view.pending = true
    }
    pool.length = 0
    scrollers.forEach(reset)
    for (const pin of pinned.values()) {
      pin.picture.tex = null
      pin.taken = false
    }
    schedule()
  })

  return {
    register({
      canvas,
      host,
      surface,
      optics,
      maxDpr = MAX_DPR,
      live = false,
      manual = false,
      onReady,
      onFrame,
    }) {
      const view: ViewState = {
        canvas,
        host,
        panel: !!surface,
        optics,
        maxDpr,
        live,
        manual,
        onReady,
        onFrame,
        ready: false,
        movingUntil: 0,
        lastSpot: null,
        driftUntil: 0,
        pending: true,
        away: null,
        backing: surface ? newBacking(surface, "background") : newBacking(host, undefined),
        strips: new Map(),
        still: null,
        follows: false,
        leads: false,
        version: 0,
      }
      views.add(view)
      resize.observe(host)
      const watched = watch(host)
      listen(true)
      schedule()
      return {
        setOptics(next) {
          view.optics = next
          view.version++
          view.pending = true
          schedule()
        },
        invalidate() {
          view.backing.dirty = true
          schedule()
        },
        render() {
          forget()
          draw(view)
          flush()
        },
        setLive(next) {
          if (view.live === next) return
          view.live = next
          if (next) schedule()
        },
        dispose() {
          views.delete(view)
          if (!views.size) {
            pacer?.remove()
            pacer = null
          }
          resize.unobserve(host)
          watched.forEach(unwatch)
          free(view)
          delete canvas.dataset.ready
          if (!views.size) listen(false)
        },
      }
    },
  }
}

/** The one WebGL2 context all glass of the page is drawn with (`null`: there is none to be had). */
function getEngine() {
  if (engine === undefined) {
    try {
      engine = createEngine()
    } catch {
      engine = null
    }
  }
  return engine
}

/* -------------------------------------------------------------------------- */
/* React                                                                      */
/* -------------------------------------------------------------------------- */

export interface UseLiquidGlOptions {
  /** Draw with WebGL2 at all. */
  enabled: boolean
  /**
   * The element whose backdrop the glass shows, with its own background in it, when that is not
   * `host` itself (a glass layer inside a card shows what is behind the card).
   */
  surface?: Element | null
  /** Most px its canvas has per CSS px. @default 2 */
  maxDpr?: number
  /** The owner calls `render()` itself (glass it moves frame by frame). */
  manual?: boolean
  /** Called with the canvas after each frame (glass drawn into a detached canvas). */
  onFrame?: (canvas: HTMLCanvasElement) => void
}

/**
 * Mounts a WebGL2 glass view on `canvas`, covering `host` (the canvas's
 * positioned container). Returns the view (for `render()` / `setLive()`) and
 * whether its first frame has been drawn.
 */
export function useLiquidGl(
  canvas: HTMLCanvasElement | null,
  host: HTMLElement | null,
  optics: LiquidGlOptics | null,
  { enabled, surface = null, maxDpr, manual = false, onFrame }: UseLiquidGlOptions
) {
  const viewRef = React.useRef<LiquidGlView | null>(null)
  const [ready, setReady] = React.useState(false)
  const opticsRef = React.useRef(optics)
  opticsRef.current = optics
  const hasOptics = optics !== null
  const onFrameRef = React.useRef(onFrame)
  onFrameRef.current = onFrame
  const isRead = onFrame !== undefined

  React.useLayoutEffect(() => {
    const initial = opticsRef.current
    if (!enabled || !canvas || !host || !initial) return
    const engine = getEngine()
    if (!engine) return
    const view = engine.register({
      canvas,
      host,
      surface,
      optics: initial,
      maxDpr,
      manual,
      onReady: () => setReady(true),
      // (Only where it is asked for: such glass is read back from the GPU)
      onFrame: isRead ? (drawn) => onFrameRef.current?.(drawn) : undefined,
    })
    viewRef.current = view
    return () => {
      view.dispose()
      viewRef.current = null
      setReady(false)
    }
  }, [canvas, enabled, hasOptics, host, isRead, manual, maxDpr, surface])

  React.useEffect(() => {
    if (optics) viewRef.current?.setOptics(optics)
  }, [optics])

  return { view: viewRef, ready }
}

/**
 * A lens its owner moves frame by frame (the Switch / Slider thumb, the Tabs
 * droplet): put `ref` on the lens element (positioned, rounded) and render
 * `layer` inside it, then call `paint(peak, live)` from the owner's own frame
 * loop — `live` while the lens moves over a page that changes under it.
 * `active` is `false` where the lens is drawn by the SVG renderer instead.
 */
export function useLiquidGlLens(
  enabled: boolean,
  optics: LiquidGlOptics | null
) {
  const renderer = useLiquidRenderer()
  const active = enabled && renderer === "webgl" && optics !== null
  const [host, setHost] = React.useState<HTMLElement | null>(null)
  const [canvas, setCanvas] = React.useState<HTMLCanvasElement | null>(null)
  const { view } = useLiquidGl(canvas, host, active ? optics : null, {
    enabled: active,
    manual: true,
  })
  const opticsRef = React.useRef(optics)
  opticsRef.current = optics

  const paint = React.useCallback(
    (peak: number, live = true) => {
      const current = view.current
      const base = opticsRef.current
      if (!current || !base) return
      current.setLive(live)
      current.setOptics({ ...base, peak })
      current.render()
    },
    [view]
  )

  return {
    /** WebGL2 draws this lens (else the SVG lens or nothing). */
    active,
    renderer,
    ref: setHost,
    paint,
    /** The bent page, then the lens's own fill and rim repainted above it. */
    layer: active ? (
      <>
        <canvas
          ref={setCanvas}
          data-liquid-gl=""
          className="pointer-events-none absolute inset-0 size-full rounded-[inherit]"
        />
        <span
          data-liquid-gl=""
          className="pointer-events-none absolute inset-0 rounded-[inherit] [background:inherit] [box-shadow:inherit]"
        />
      </>
    ) : null,
  }
}
