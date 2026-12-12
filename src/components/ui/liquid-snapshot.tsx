type Box = { x: number; y: number; w: number; h: number }
type Drawable = HTMLImageElement | HTMLCanvasElement | HTMLVideoElement

const isVisibleColor = (color: string) =>
  !!color && color !== 'transparent' && !/rgba\(.*,\s*0\)$/.test(color) && !/\/\s*0\)$/.test(color)

/** Splits on a separator that is not inside parentheses: "a(1, 2), b" → ["a(1, 2)", "b"]. */
function splitTop(text: string, separator: string) {
  const parts: string[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (ch === '(') depth++
    else if (ch === ')') depth--
    else if (ch === separator && depth === 0) {
      parts.push(text.slice(start, i))
      start = i + 1
    }
  }
  parts.push(text.slice(start))
  return parts.map((part) => part.trim()).filter(Boolean)
}

/** "40%", "12px" or "calc(100% - 8px)" of a span. */
function lengthOf(token: string, span: number) {
  const calc = /^calc\(([-\d.]+)% ([+-]) ([\d.]+)px\)$/.exec(token)
  if (calc) return (span * Number(calc[1])) / 100 + (calc[2] === '-' ? -1 : 1) * Number(calc[3])
  return token.endsWith('%') ? (span * parseFloat(token)) / 100 : parseFloat(token) || 0
}

/** One axis of a CSS position ("25%", "12px", "right", "calc(100% - 8px)") inside `free` px of room. */
function along(token: string | undefined, free: number) {
  if (!token) return free / 2
  if (/^(calc\(|-?[\d.])/.test(token)) return lengthOf(token, free)
  return token === 'left' || token === 'top' ? 0 : token === 'right' || token === 'bottom' ? free : free / 2
}

/** `background-position`, `object-position` and a gradient's `at …` as an offset into the free room. */
function placeOf(position: string, freeX: number, freeY: number): [number, number] {
  let [a, b, c, d] = splitTop(position, ' ')
  // "right 10px bottom 20px": offsets measured from the named edges.
  if (d) return [a === 'right' ? freeX - along(b, freeX) : along(b, freeX), c === 'bottom' ? freeY - along(d, freeY) : along(d, freeY)]
  if (a === 'top' || a === 'bottom' || b === 'left' || b === 'right') [a, b] = [b, a]
  return [along(a, freeX), along(b, freeY)]
}

// ── Sources: loading, and keeping the canvas readable ────────────────────────

const verdicts = new WeakMap<Drawable, { key: string; ok: boolean }>()

/**
 * Is this source safe to draw? One image without CORS (or an SVG, in some browsers)
 * taints the whole canvas and WebGL can then no longer read it, so each source is
 * tried once on a 1×1 canvas first. `key` is whatever makes it a different picture.
 */
function isClean(source: Drawable, key = '') {
  const known = verdicts.get(source)
  if (known && known.key === key) return known.ok
  let ok = false
  try {
    const probe = document.createElement('canvas')
    probe.width = probe.height = 1
    const ctx = probe.getContext('2d', { willReadFrequently: true })
    if (ctx) {
      ctx.drawImage(source, 0, 0, 1, 1)
      ctx.getImageData(0, 0, 1, 1)
      ok = true
    }
  } catch {
    // SecurityError: another origin without CORS. InvalidStateError: a broken image.
  }
  verdicts.set(source, { key, ok })
  return ok
}

const waiting = new WeakMap<HTMLImageElement, Set<() => void>>()

/** True once the image can be drawn. Until then `onStale` is called when it arrives. */
function isLoaded(image: HTMLImageElement, onStale?: () => void) {
  if (image.complete) return image.naturalWidth > 0
  if (!onStale) return false
  let callbacks = waiting.get(image)
  if (!callbacks) {
    const pending = (callbacks = new Set())
    waiting.set(image, pending)
    image.addEventListener(
      'load',
      () => {
        waiting.delete(image)
        pending.forEach((notify) => notify())
      },
      { once: true },
    )
  }
  callbacks.add(onStale)
  return false
}

const isSameOrigin = (src: string) => {
  try {
    const url = new URL(src, location.href)
    return url.protocol === 'data:' || url.protocol === 'blob:' || url.origin === location.origin
  } catch {
    return false
  }
}

const copies = new Map<string, HTMLImageElement>()

/** Our own copy of an image by URL: a CSS background, or an <img> the page loaded without CORS. */
function imageCopy(src: string) {
  let image = copies.get(src)
  if (!image) {
    if (copies.size > 200) copies.clear()
    image = new Image()
    if (!isSameOrigin(src)) image.crossOrigin = 'anonymous'
    image.decoding = 'async'
    image.src = src
    copies.set(src, image)
  }
  return image
}

/** Draws an image or a video frame into its box the way `object-fit` and `object-position` place it. */
function drawFitted(ctx: CanvasRenderingContext2D, source: Drawable, sw: number, sh: number, box: Box, radius: number, style: CSSStyleDeclaration) {
  const fit = style.objectFit
  let w = box.w
  let h = box.h
  if (fit !== 'fill') {
    const contain = Math.min(box.w / sw, box.h / sh)
    const k = fit === 'cover' ? Math.max(box.w / sw, box.h / sh) : fit === 'none' ? 1 : fit === 'scale-down' ? Math.min(1, contain) : contain
    w = sw * k
    h = sh * k
  }
  const [ox, oy] = placeOf(style.objectPosition, box.w - w, box.h - h)
  const clips = radius > 0 || w > box.w + 0.5 || h > box.h + 0.5
  if (clips) {
    ctx.save()
    ctx.beginPath()
    ctx.roundRect(box.x, box.y, box.w, box.h, radius)
    ctx.clip()
  }
  ctx.drawImage(source, box.x + ox, box.y + oy, w, h)
  if (clips) ctx.restore()
}

// ── Inline SVG ───────────────────────────────────────────────────────────────

/** One shape of an icon, ready to paint. */
interface Shape {
  path: Path2D
  /** From its own coordinates to the px of the <svg>. */
  at: DOMMatrix
  fill: string | null
  fillAlpha: number
  rule: CanvasFillRule
  stroke: string | null
  strokeAlpha: number
  width: number
  cap: CanvasLineCap
  join: CanvasLineJoin
  miter: number
  dash: number[]
  dashOffset: number
}

/** More shapes than this are an illustration: painted as an image, once. */
const MANY_SHAPES = 60

/** The outline of an SVG shape in its own coordinates; null for any other element. */
function outlineOf(shape: Element): Path2D | null {
  switch (shape.localName) {
    case 'path':
      return new Path2D(shape.getAttribute('d') ?? '')
    case 'polyline':
    case 'polygon': {
      // (A list of points reads as a path that starts at the first one)
      const points = shape.getAttribute('points')?.trim()
      return new Path2D(points ? `M${points}${shape.localName === 'polygon' ? 'Z' : ''}` : '')
    }
    case 'line': {
      const { x1, y1, x2, y2 } = shape as SVGLineElement
      return new Path2D(`M${x1.baseVal.value} ${y1.baseVal.value}L${x2.baseVal.value} ${y2.baseVal.value}`)
    }
    case 'circle':
    case 'ellipse': {
      const { cx, cy } = shape as SVGCircleElement | SVGEllipseElement
      const round = shape.localName === 'circle' ? (shape as SVGCircleElement).r : null
      const path = new Path2D()
      path.ellipse(
        cx.baseVal.value,
        cy.baseVal.value,
        (round ?? (shape as SVGEllipseElement).rx).baseVal.value,
        (round ?? (shape as SVGEllipseElement).ry).baseVal.value,
        0,
        0,
        Math.PI * 2,
      )
      path.closePath()
      return path
    }
    case 'rect': {
      const { x, y, width, height, rx, ry } = shape as SVGRectElement
      const w = width.baseVal.value
      const h = height.baseVal.value
      // (One of the two radii stands for both)
      const r = (shape.hasAttribute('rx') ? rx : ry).baseVal.value
      const path = new Path2D()
      path.roundRect(x.baseVal.value, y.baseVal.value, w, h, {
        x: Math.min(r, w / 2),
        y: Math.min(shape.hasAttribute('ry') ? ry.baseVal.value : r, h / 2),
      })
      return path
    }
  }
  return null
}

/**
 * The shapes an inline SVG is made of, if plain shapes in plain colours are all there is to it
 * (nearly every icon). They can be painted there and then, where an image has to load first.
 */
function shapesOf(svg: SVGSVGElement): Shape[] | null {
  const shapes: Shape[] = []
  const plain = (value: string | undefined) => !value || value === 'none'
  const read = (parent: Element, opacity: number): boolean => {
    for (const child of parent.children) {
      if (/^(title|desc|metadata)$/.test(child.localName)) continue
      const style = getComputedStyle(child)
      if (style.display === 'none') continue
      if (!plain(style.filter) || !plain(style.clipPath) || !plain(style.maskImage)) return false
      const alpha = opacity * Number(style.opacity)
      if (child.localName === 'g') {
        if (!read(child, alpha)) return false
        continue
      }
      const path = outlineOf(child)
      const at = path && (child as SVGGraphicsElement).getCTM()
      if (!path || !at || shapes.length >= MANY_SHAPES) return false
      if (style.visibility !== 'visible') continue
      // Gradients, markers and the like are left to the browser
      const { fill, stroke } = style
      if (/url\(|context-/.test(fill + stroke)) return false
      if (!plain(style.markerStart) || !plain(style.markerMid) || !plain(style.markerEnd)) return false
      if (style.vectorEffect === 'non-scaling-stroke' || /^stroke/.test(style.paintOrder)) return false
      const dashed = !plain(style.strokeDasharray)
      if (dashed && child.hasAttribute('pathLength')) return false
      const ink = (color: string) => (color === 'none' ? null : /^currentcolor$/i.test(color) ? style.color : color)
      shapes.push({
        path,
        at,
        fill: ink(fill),
        fillAlpha: alpha * Number(style.fillOpacity),
        rule: style.fillRule === 'evenodd' ? 'evenodd' : 'nonzero',
        stroke: ink(stroke),
        strokeAlpha: alpha * Number(style.strokeOpacity),
        width: parseFloat(style.strokeWidth) || 0,
        cap: style.strokeLinecap as CanvasLineCap,
        join: style.strokeLinejoin as CanvasLineJoin,
        miter: Number(style.strokeMiterlimit) || 4,
        dash: dashed ? style.strokeDasharray.split(/[\s,]+/).map(parseFloat) : [],
        dashOffset: parseFloat(style.strokeDashoffset) || 0,
      })
    }
    return true
  }
  try {
    return read(svg, 1) ? shapes : null
  } catch {
    // (A length this browser cannot work out)
    return null
  }
}

/** Paints the shapes of an SVG that is `w` by `h` px large into its box. */
function drawShapes(ctx: CanvasRenderingContext2D, shapes: Shape[], w: number, h: number, box: Box, clips: boolean) {
  const opacity = ctx.globalAlpha
  ctx.save()
  if (clips) {
    ctx.beginPath()
    ctx.rect(box.x, box.y, box.w, box.h)
    ctx.clip()
  }
  ctx.translate(box.x, box.y)
  ctx.scale(box.w / w, box.h / h)
  for (const shape of shapes) {
    const { a, b, c, d, e, f } = shape.at
    ctx.save()
    ctx.transform(a, b, c, d, e, f)
    if (shape.fill) {
      ctx.globalAlpha = opacity * shape.fillAlpha
      ctx.fillStyle = shape.fill
      ctx.fill(shape.path, shape.rule)
    }
    if (shape.stroke && shape.width > 0) {
      ctx.globalAlpha = opacity * shape.strokeAlpha
      ctx.strokeStyle = shape.stroke
      ctx.lineWidth = shape.width
      ctx.lineCap = shape.cap
      ctx.lineJoin = shape.join
      ctx.miterLimit = shape.miter
      ctx.setLineDash(shape.dash)
      ctx.lineDashOffset = shape.dashOffset
      ctx.stroke(shape.path)
    }
    ctx.restore()
  }
  ctx.restore()
}

interface Icon {
  key: string
  /** Null: not only plain shapes, painted as an image. */
  shapes: Shape[] | null
  /** Its size in the px of its shapes. */
  w: number
  h: number
  clips: boolean
  image?: HTMLImageElement
  /** The one before, shown until `image` has loaded. */
  last?: HTMLImageElement
}
const icons = new WeakMap<Element, Icon>()
/** Set when this browser treats an SVG image as unreadable: such icons are then left out. */
let svgTaints = false

/** An inline SVG as an image. Colours that come from classes are inlined first. */
function imageOf(svg: SVGSVGElement, color: string, box: Box) {
  const clone = svg.cloneNode(true) as SVGSVGElement
  const originals = [svg, ...svg.querySelectorAll('*')]
  const clones = [clone, ...clone.querySelectorAll('*')]
  originals.forEach((original, i) => {
    const style = getComputedStyle(original)
    const target = clones[i] as SVGElement
    target.removeAttribute('class')
    target.style.fill = style.fill
    target.style.stroke = style.stroke
    target.style.animation = 'none'
  })
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  clone.setAttribute('width', String(box.w))
  clone.setAttribute('height', String(box.h))
  clone.style.color = color
  const image = new Image()
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(clone))}`
  return image
}

/**
 * Draws an inline SVG: its shapes one by one, or, where there is more to it, as an image.
 * Read once per element and again when the colour, the cache key or the size changes, so an
 * animated SVG keeps its first frame instead of being read every call.
 */
function drawSvg(ctx: CanvasRenderingContext2D, svg: SVGSVGElement, style: CSSStyleDeclaration, box: Box, onStale: (() => void) | undefined, cacheKey: string) {
  const { color } = style
  const key = `${color}|${cacheKey}|${Math.round(box.w)}x${Math.round(box.h)}`
  let icon = icons.get(svg)
  // A colour in transition is another one in every frame: one image at a time, and the last one
  // that loaded shows until then
  if (!icon || (icon.key !== key && (!icon.image || icon.image.complete))) {
    const shapes = shapesOf(svg)
    icon = {
      key,
      shapes,
      w: parseFloat(style.width) || box.w,
      h: parseFloat(style.height) || box.h,
      clips: style.overflow !== 'visible',
      image: shapes || svgTaints ? undefined : imageOf(svg, color, box),
      last: icon?.image?.naturalWidth ? icon.image : icon?.last,
    }
    icons.set(svg, icon)
  }
  const { shapes, image, last } = icon
  if (shapes) {
    drawShapes(ctx, shapes, icon.w, icon.h, box, icon.clips)
    return
  }
  if (svgTaints || !image) return
  const ready = isLoaded(image, onStale) ? image : last
  if (!ready) return
  if (isClean(ready)) ctx.drawImage(ready, box.x, box.y, box.w, box.h)
  else svgTaints = true
}

// ── Backgrounds: gradients and images ────────────────────────────────────────

type Stop = { color: string; at: number | null; px: boolean }
/** `blend`: how its colours are mixed ("in oklab", what Tailwind writes), where that is not in sRGB. */
type Gradient =
  | { kind: 'linear'; repeating: boolean; blend: string; stops: Stop[]; angle: number; corner: string }
  | { kind: 'radial'; repeating: boolean; blend: string; stops: Stop[]; circle: boolean; extent: string; size: string[]; at: string }
type BackgroundImage = { kind: 'url'; src: string } | Gradient

function parseStops(args: string[], currentColor: string): Stop[] | null {
  const stops: Stop[] = []
  for (const arg of args) {
    const tokens = splitTop(arg, ' ')
    const positions: string[] = []
    while (tokens.length && /^-?[\d.]+(%|px)$/.test(tokens[tokens.length - 1])) positions.unshift(tokens.pop() as string)
    if (!tokens.length) continue // a colour hint (a position alone) is skipped
    const color = tokens.join(' ').replace(/currentcolor/gi, currentColor)
    if (!positions.length) stops.push({ color, at: null, px: false })
    for (const position of positions) stops.push({ color, at: parseFloat(position), px: position.endsWith('px') })
  }
  return stops.length > 1 ? stops : null
}

/** One layer of a computed `background-image`; null for what is not supported (conic gradients, image-set…). */
function parseImage(text: string, currentColor: string): BackgroundImage | null {
  const url = /^url\((['"]?)(.*)\1\)$/.exec(text)
  if (url) return { kind: 'url', src: url[2] }
  const gradient = /^(repeating-)?(linear|radial)-gradient\(([\s\S]*)\)$/.exec(text)
  if (!gradient) return null
  const repeating = !!gradient[1]
  const args = splitTop(gradient[3], ',')
  // The first argument is the direction or the shape, unless it is already a colour. It may also
  // name the space colours are mixed in ("in oklab"): canvas only knows sRGB (see `blended`).
  const first = args[0] ?? ''
  const method = /\bin\s+[\w-]+(\s+\w+\s+hue)?/i
  const head = first.replace(method, '').trim()
  const named = method.exec(first)?.[0].toLowerCase() ?? ''
  const blend = named === 'in srgb' ? '' : named
  const spaceOnly = head === '' && first !== ''
  if (gradient[2] === 'linear') {
    let angle = Math.PI
    let corner = ''
    let isDirection = spaceOnly
    if (/^to\s/.test(head)) {
      const v = /top/.test(head) ? 't' : /bottom/.test(head) ? 'b' : ''
      const hz = /left/.test(head) ? 'l' : /right/.test(head) ? 'r' : ''
      if (v && hz) corner = v + hz
      else angle = ({ t: 0, r: Math.PI / 2, b: Math.PI, l: Math.PI * 1.5 } as Record<string, number>)[v || hz] ?? Math.PI
      isDirection = true
    } else if (/^-?[\d.]+(deg|grad|rad|turn)$/.test(head)) {
      const n = parseFloat(head)
      angle = head.endsWith('turn') ? n * Math.PI * 2 : head.endsWith('grad') ? (n * Math.PI) / 200 : head.endsWith('rad') ? n : (n * Math.PI) / 180
      isDirection = true
    }
    const stops = parseStops(isDirection ? args.slice(1) : args, currentColor)
    return stops && { kind: 'linear', repeating, blend, stops, angle, corner }
  }
  const isShape = spaceOnly || /^(circle|ellipse|closest-|farthest-|at\s|-?[\d.]+(px|%))/.test(head)
  const [shape = '', at = 'center'] = isShape ? head.split(/\s*\bat\s+/) : []
  const size = shape.match(/-?[\d.]+(px|%)/g) ?? []
  const stops = parseStops(isShape ? args.slice(1) : args, currentColor)
  return (
    stops && {
      kind: 'radial',
      repeating,
      blend,
      stops,
      circle: /circle/.test(shape) || size.length === 1,
      extent: /(closest|farthest)-(side|corner)/.exec(shape)?.[0] ?? 'farthest-corner',
      size,
      at,
    }
  )
}

const parsed = new Map<string, (BackgroundImage | null)[]>()

function imagesOf(style: CSSStyleDeclaration) {
  const value = style.backgroundImage
  const key = /currentcolor/i.test(value) ? `${value}|${style.color}` : value
  let images = parsed.get(key)
  if (!images) {
    if (parsed.size > 300) parsed.clear()
    images = splitTop(value, ',').map((image) => parseImage(image, style.color))
    parsed.set(key, images)
  }
  return images
}

/** A stop's colour at zero alpha. CSS fades in premultiplied colour, canvas does not, so "transparent" has to keep the hue next to it. */
function clearOf(color: string) {
  const legacy = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/.exec(color)
  if (legacy) return `rgba(${legacy[1]}, ${legacy[2]}, ${legacy[3]}, 0)`
  const modern = /^([a-z-]+\([^/)]+?)\s*(\/[^)]*)?\)$/.exec(color)
  return modern ? `${modern[1]} / 0)` : color
}

let canvasMixes: boolean | undefined
/** Does canvas take `color-mix()` for a colour? */
function canMix() {
  if (canvasMixes === undefined) {
    try {
      document.createElement('canvas').getContext('2d')?.createLinearGradient(0, 0, 1, 0).addColorStop(0, 'color-mix(in oklab, red 50%, blue)')
      canvasMixes = true
    } catch {
      canvasMixes = false
    }
  }
  return canvasMixes
}

/** The steps between two stops this is drawn in where colours are not mixed in sRGB. */
const BLEND_STEPS = 6
/** Stops in between that follow the gradient's own colour space. */
function blended(stops: [number, string][], blend: string) {
  if (!blend || !canMix()) return stops
  return stops.flatMap(([at, color], i): [number, string][] => {
    const next = stops[i + 1]
    if (!next || next[0] - at < 1e-4 || next[1] === color) return [[at, color]]
    return Array.from({ length: BLEND_STEPS }, (_, k): [number, string] =>
      k === 0 ? [at, color] : [at + ((next[0] - at) * k) / BLEND_STEPS, `color-mix(${blend}, ${next[1]} ${(100 * k) / BLEND_STEPS}%, ${color})`],
    )
  })
}

/**
 * Resolves stop positions along a gradient line `length` px long. Returns the part of
 * the line the stops span (`from`..`to`, as fractions of it) and each stop inside that
 * part (0..1). `reach`: how far along the line the box extends (repeats cover it).
 */
function rampOf({ stops, repeating, blend }: Gradient, length: number, reach = 1) {
  const at = stops.map((stop) => (stop.at === null ? null : stop.px ? stop.at / Math.max(length, 1e-6) : stop.at / 100))
  if (at[0] === null) at[0] = 0
  if (at[at.length - 1] === null) at[at.length - 1] = 1
  for (let i = 1; i < at.length; i++) {
    if (at[i] === null) {
      // Stops without a position are spread evenly between their neighbours.
      let j = i
      while (at[j] === null) j++
      const a = at[i - 1] as number
      const b = Math.max(at[j] as number, a)
      for (let k = i; k < j; k++) at[k] = a + ((b - a) * (k - i + 1)) / (j - i + 1)
    }
    at[i] = Math.max(at[i] as number, at[i - 1] as number)
  }
  let list: [number, string][] = []
  stops.forEach((stop, i) => {
    const p = at[i] as number
    const before = stops[i - 1]
    const after = stops[i + 1]
    // A transparent stop becomes its neighbours' colours at zero alpha (see clearOf).
    const fades = !isVisibleColor(stop.color)
    const fromBefore = fades && !!before && isVisibleColor(before.color)
    const toAfter = fades && !!after && isVisibleColor(after.color)
    if (fromBefore) list.push([p, clearOf(before.color)])
    if (toAfter) list.push([p, clearOf(after.color)])
    if (!fromBefore && !toAfter) list.push([p, stop.color])
  })
  let from = list[0][0]
  let to = list[list.length - 1][0]
  const period = to - from
  if (repeating && period > 1e-4) {
    const first = Math.floor(-from / period)
    const count = Math.ceil((reach - from) / period) - first
    if (count > 200) return null
    const one = list
    list = []
    for (let k = first; k < first + count; k++) for (const [p, color] of one) list.push([p + k * period, color])
    from += first * period
    to = from + count * period
  }
  // Stops that all share one position are a hard edge: keep the line a hair long, or canvas paints nothing.
  const span = Math.max(to - from, 0.02 / Math.max(length, 1e-6))
  return { from, to: from + span, stops: blended(list.map(([p, color]) => [Math.min(1, Math.max(0, (p - from) / span)), color]), blend) }
}

/** Fills (0, 0, w, h) with a CSS gradient. */
function fillGradient(ctx: CanvasRenderingContext2D, gradient: Gradient, w: number, h: number) {
  if (gradient.kind === 'linear') {
    let angle = gradient.angle
    if (gradient.corner) {
      // "to top right": the line that puts the two neighbouring corners on the 50 % mark.
      const base = Math.atan2(h, w)
      angle = ({ tr: base, br: Math.PI - base, bl: Math.PI + base, tl: -base } as Record<string, number>)[gradient.corner] ?? base
    }
    const sin = Math.sin(angle)
    const cos = Math.cos(angle)
    const length = Math.abs(w * sin) + Math.abs(h * cos)
    const ramp = rampOf(gradient, length)
    if (!ramp) return
    // The gradient line runs through the centre of the box.
    const x = (t: number) => w / 2 + sin * length * (t - 0.5)
    const y = (t: number) => h / 2 - cos * length * (t - 0.5)
    const fill = ctx.createLinearGradient(x(ramp.from), y(ramp.from), x(ramp.to), y(ramp.to))
    for (const [p, color] of ramp.stops) fill.addColorStop(p, color)
    ctx.fillStyle = fill
    ctx.fillRect(0, 0, w, h)
    return
  }
  const [cx, cy] = placeOf(gradient.at, w, h)
  const dx = [Math.abs(cx), Math.abs(w - cx)]
  const dy = [Math.abs(cy), Math.abs(h - cy)]
  const pick = gradient.extent.startsWith('closest') ? Math.min : Math.max
  let rx = pick(...dx)
  let ry = pick(...dy)
  if (gradient.size.length) {
    rx = lengthOf(gradient.size[0], w)
    ry = gradient.size[1] ? lengthOf(gradient.size[1], h) : rx
  } else if (gradient.circle) rx = ry = gradient.extent.endsWith('corner') ? Math.hypot(rx, ry) : pick(rx, ry)
  else if (gradient.extent.endsWith('corner')) {
    rx *= Math.SQRT2
    ry *= Math.SQRT2
  }
  if (rx < 0.01 || ry < 0.01) return
  const ramp = rampOf(gradient, rx, Math.hypot(Math.max(...dx) / rx, Math.max(...dy) / ry))
  if (!ramp) return
  const inner = Math.max(0, rx * ramp.from)
  const fill = ctx.createRadialGradient(0, 0, inner, 0, 0, Math.max(rx * ramp.to, inner + 1e-3))
  for (const [p, color] of ramp.stops) fill.addColorStop(p, color)
  // An ellipse is a circle squeezed along y.
  ctx.save()
  ctx.translate(cx, cy)
  ctx.scale(1, ry / rx)
  ctx.fillStyle = fill
  ctx.fillRect(-cx, (-cy * rx) / ry, w, (h * rx) / ry)
  ctx.restore()
}

/** More tiles than this are painted by repeating one of them. */
const MANY_TILES = 40
/** The last such tile of each background, ready to fill with. */
const patterns = new WeakMap<BackgroundImage, { key: string; pattern: CanvasPattern }>()

/** One tile of `image` as a pattern that repeats from the context's origin, as fine as the context paints. */
function patternOf(ctx: CanvasRenderingContext2D, image: BackgroundImage, tw: number, th: number, paint: (c: CanvasRenderingContext2D) => void) {
  const { a, b, c, d } = ctx.getTransform()
  const w = Math.max(1, Math.round(tw * Math.hypot(a, b)))
  const h = Math.max(1, Math.round(th * Math.hypot(c, d)))
  const key = `${tw}x${th}|${w}x${h}`
  const known = patterns.get(image)
  if (known?.key === key) return known.pattern
  const tile = document.createElement('canvas')
  tile.width = w
  tile.height = h
  const on = tile.getContext('2d')
  if (!on) return null
  on.scale(w / tw, h / th)
  paint(on)
  const pattern = ctx.createPattern(tile, 'repeat')
  if (!pattern) return null
  // (A tile need not be a whole number of px wide)
  pattern.setTransform(new DOMMatrix([tw / w, 0, 0, th / h, 0, 0]))
  patterns.set(image, { key, pattern })
  return pattern
}

/**
 * Paints an element's `background-image` layers. `area` is the box they are sized and
 * positioned in, `bounds` the part of it worth painting. The caller has clipped to the box.
 */
function paintBackgrounds(ctx: CanvasRenderingContext2D, style: CSSStyleDeclaration, area: Box, bounds: Box, onStale?: () => void) {
  const images = imagesOf(style)
  const sizes = splitTop(style.backgroundSize, ',')
  const positions = splitTop(style.backgroundPosition, ',')
  const repeats = splitTop(style.backgroundRepeat, ',')
  // The first layer is the top one: paint from the last.
  for (let n = images.length - 1; n >= 0; n--) {
    const image = images[n]
    if (!image) continue
    let source: HTMLImageElement | null = null
    let tw = area.w
    let th = area.h
    if (image.kind === 'url') {
      source = imageCopy(image.src)
      if (!isLoaded(source, onStale) || !isClean(source)) continue
      tw = source.naturalWidth
      th = source.naturalHeight
    }
    // Tile size: gradients have no size of their own and fill the area.
    const size = sizes[n % sizes.length] ?? 'auto'
    if (size === 'cover' || size === 'contain') {
      const k = (size === 'cover' ? Math.max : Math.min)(area.w / tw, area.h / th)
      tw *= k
      th *= k
    } else {
      const [sw = 'auto', sh = 'auto'] = splitTop(size, ' ')
      const ratio = tw / th
      if (sw !== 'auto') tw = lengthOf(sw, area.w)
      if (sh !== 'auto') th = lengthOf(sh, area.h)
      if (source && sw !== 'auto' && sh === 'auto') th = tw / ratio
      if (source && sw === 'auto' && sh !== 'auto') tw = th * ratio
    }
    if (!(tw >= 0.5 && th >= 0.5)) continue
    const [ox, oy] = placeOf(positions[n % positions.length] ?? '0% 0%', area.w - tw, area.h - th)
    const repeat = repeats[n % repeats.length] ?? 'repeat'
    const [repeatX, repeatY = repeatX] = repeat.split(' ')
    const tilesX = repeat !== 'repeat-y' && repeatX !== 'no-repeat'
    const tilesY = repeat !== 'repeat-x' && repeatY !== 'no-repeat'
    // Only the tiles that reach the visible part.
    const x0 = area.x + ox
    const y0 = area.y + oy
    const i0 = tilesX ? Math.floor((bounds.x - x0) / tw) : 0
    const i1 = tilesX ? Math.floor((bounds.x + bounds.w - x0 - 0.01) / tw) : 0
    const j0 = tilesY ? Math.floor((bounds.y - y0) / th) : 0
    const j1 = tilesY ? Math.floor((bounds.y + bounds.h - y0 - 0.01) / th) : 0
    const [columns, rows] = [i1 - i0 + 1, j1 - j0 + 1]
    const paintTile = (c: CanvasRenderingContext2D) => {
      if (source) c.drawImage(source, 0, 0, tw, th)
      else fillGradient(c, image as Gradient, tw, th)
    }
    try {
      if (columns * rows > MANY_TILES) {
        ctx.save()
        ctx.translate(x0, y0)
        const pattern = patternOf(ctx, image, tw, th, paintTile)
        if (pattern) {
          ctx.fillStyle = pattern
          ctx.fillRect(i0 * tw, j0 * th, columns * tw, rows * th)
        }
        ctx.restore()
        continue
      }
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          ctx.save()
          ctx.translate(x0 + i * tw, y0 + j * th)
          paintTile(ctx)
          ctx.restore()
        }
      }
    } catch {
      // A colour this browser's canvas cannot parse: the layer is left out
      // (the gradient is built before anything else is saved, so one restore is owed).
      ctx.restore()
    }
  }
}

// ── Text and backdrop blur ───────────────────────────────────────────────────

/** Draws one text node line by line, where the page laid it out and in its own font. */
function drawText(
  on: () => CanvasRenderingContext2D,
  node: Text,
  style: CSSStyleDeclaration,
  opacity: number,
  lang: string | undefined,
  isVisible: (rect: DOMRect) => boolean,
  range: Range,
  fill?: string,
) {
  const raw = node.textContent ?? ''
  let text = raw.replace(/\s+/g, ' ').trim()
  if (!text) return
  range.selectNodeContents(node)
  const lines = [...range.getClientRects()].filter((rect) => rect.width > 0.5)
  // No line of it shows: its font is not set up and nothing is measured.
  if (!lines.some(isVisible)) return
  const ctx = on()
  ctx.globalAlpha = opacity
  // The page shows the transformed text. Upper and lower case follow the page's
  // language (Turkish i → İ); browsers capitalise without it.
  const transform = style.textTransform
  if (transform === 'uppercase') text = text.toLocaleUpperCase(lang)
  else if (transform === 'lowercase') text = text.toLocaleLowerCase(lang)
  else if (transform === 'capitalize') text = text.replace(/(^|\s)(\S)/g, (_, gap: string, letter: string) => gap + letter.toUpperCase())
  const rtl = style.direction === 'rtl'
  ctx.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
  if ('letterSpacing' in ctx) ctx.letterSpacing = style.letterSpacing === 'normal' ? '0px' : style.letterSpacing
  ctx.direction = rtl ? 'rtl' : 'ltr'
  ctx.textAlign = 'left'
  ctx.fillStyle = fill ?? style.color
  ctx.textBaseline = 'alphabetic'
  const metrics = ctx.measureText('Hgİş')
  const ascent = metrics.fontBoundingBoxAscent
  const descent = metrics.fontBoundingBoxDescent
  const space = ctx.measureText(' ').width
  // Fill each line with as many words as fit (a single line takes them all).
  const words = text.split(' ')
  let next = 0
  lines.forEach((rect, i) => {
    let line = ''
    if (i === lines.length - 1) line = words.slice(next).join(' ')
    else {
      while (next < words.length) {
        const candidate = line ? `${line} ${words[next]}` : words[next]
        if (line && ctx.measureText(candidate).width > rect.width + 1) break
        line = candidate
        next++
      }
    }
    if (!line || !isVisible(rect)) return
    // A leading space takes room only after an inline neighbour (not at the start of a
    // block): then the line box is wider than its words, and the text starts further in.
    const lead = i === 0 && !rtl && /^\s/.test(raw) && rect.width - ctx.measureText(line).width > space * 0.5 ? space : 0
    const baseline = rect.top + (rect.height - (ascent + descent)) / 2 + ascent
    ctx.fillText(line, rect.left + lead, baseline)
  })
}

let canvasFilter: boolean | undefined
/** `CanvasRenderingContext2D.filter` (missing in older WebKit). */
function hasCanvasFilter() {
  if (canvasFilter === undefined) {
    const probe = document.createElement('canvas').getContext('2d')
    canvasFilter = !!probe && 'filter' in probe && ((probe.filter = 'blur(1px)'), probe.filter === 'blur(1px)')
  }
  return canvasFilter
}

/** Deviation of every blur, in px of the picture it is worked out on. */
const BLUR = 2
/**
 * How many times coarser than it shows a picture can be painted that is then blurred by `sigma`
 * device px: nothing finer is left of it, and the blur costs that much less, squared.
 */
const coarseFor = (sigma: number) => Math.max(1, sigma / BLUR)

const spares: HTMLCanvasElement[] = []
/**
 * A canvas of at least this size, empty, kept for the next time (a new one costs more than a
 * blur): `0` and `1` for `drawBlurred`, `2` for `blurBackdrop`, from `3` on one for each layer
 * painted on the way.
 */
function spare(i: number, w: number, h: number) {
  const canvas = (spares[i] ??= document.createElement('canvas'))
  const c = canvas.getContext('2d')
  // (Scaled, its edge is mixed with what lies past it: that is empty too)
  const [width, height] = [w + 2, h + 2]
  if (canvas.width < width || canvas.height < height) {
    canvas.width = Math.max(canvas.width, width)
    canvas.height = Math.max(canvas.height, height)
  } else if (c) {
    c.setTransform(1, 0, 0, 1, 0, 0)
    c.globalAlpha = 1
    c.clearRect(0, 0, width, height)
  }
  if (c) c.imageSmoothingQuality = 'high'
  return { canvas, c }
}

/**
 * Draws the top left `w` x `h` px of `source` at (`x`, `y`) device px, each of them `scale` px wide,
 * blurred by a gaussian of `sigma` device px.
 */
function drawBlurred(ctx: CanvasRenderingContext2D, source: HTMLCanvasElement, w: number, h: number, x: number, y: number, sigma: number, scale = 1) {
  const coarse = coarseFor(sigma / scale)
  const cw = w / coarse
  const ch = h / coarse
  const deviation = sigma / scale / coarse
  if (deviation < 0.3) {
    ctx.drawImage(source, 0, 0, w, h, x, y, w * scale, h * scale)
    return
  }
  const one = spare(0, Math.ceil(cw), Math.ceil(ch))
  let last = one.canvas
  if (hasCanvasFilter() && one.c) {
    one.c.filter = `blur(${deviation}px)`
    one.c.drawImage(source, 0, 0, w, h, 0, 0, cw, ch)
    one.c.filter = 'none'
  } else if (one.c) {
    // No canvas filters (Safari): the picture is laid over itself at small steps, each as strong as
    // the gaussian is there, sideways and then up and down
    const weight = (i: number) => Math.exp((-0.5 * i * i) / (deviation * deviation))
    const reach = Math.ceil(deviation * 3)
    let total = 1
    for (let i = 1; i <= reach; i++) total += 2 * weight(i)
    const smear = (c: CanvasRenderingContext2D, from: HTMLCanvasElement, fw: number, fh: number, dx: number, dy: number) => {
      const lay = (at: number, share: number) => {
        c.globalAlpha = share / total
        c.drawImage(from, 0, 0, fw, fh, at * dx, at * dy, cw, ch)
      }
      c.globalCompositeOperation = 'lighter'
      lay(0, 1)
      // (Between two px it takes the mean of both: two steps in one)
      for (let i = 1; i <= reach; i += 2) {
        const share = weight(i) + weight(i + 1)
        const at = i + weight(i + 1) / share
        lay(at, share)
        lay(-at, share)
      }
      c.globalAlpha = 1
      c.globalCompositeOperation = 'source-over'
    }
    const two = spare(1, Math.ceil(cw), Math.ceil(ch))
    smear(one.c, source, w, h, 1, 0)
    if (two.c) smear(two.c, one.canvas, cw, ch, 0, 1)
    last = two.canvas
  }
  ctx.drawImage(last, 0, 0, cw, ch, x, y, w * scale, h * scale)
}

/**
 * Blurs a box of the canvas in place (the counterpart of `backdrop-filter: blur()`).
 * Like CSS, only what is inside the box is blurred and its edge pixels repeat outwards,
 * so content next to a frosted bar does not bleed into it.
 */
function blurBackdrop(ctx: CanvasRenderingContext2D, box: Box, radius: number, blurPx: number) {
  const matrix = ctx.getTransform()
  const scale = matrix.a
  // (A context may be scaled a hair differently each way: the engine fits a small picture to its canvas.)
  const scaleY = matrix.d
  const left = Math.max(0, Math.floor(box.x * scale + matrix.e))
  const top = Math.max(0, Math.floor(box.y * scaleY + matrix.f))
  const w = Math.min(ctx.canvas.width, Math.ceil((box.x + box.w) * scale + matrix.e)) - left
  const h = Math.min(ctx.canvas.height, Math.ceil((box.y + box.h) * scaleY + matrix.f)) - top
  if (w < 1 || h < 1) return
  const pad = Math.ceil(blurPx * scale * 3)
  const { canvas: scratch, c: copy } = spare(2, w + 2 * pad, h + 2 * pad)
  if (!copy) return
  copy.imageSmoothingEnabled = false
  copy.drawImage(ctx.canvas, left, top, w, h, pad, pad, w, h)
  copy.drawImage(scratch, pad, pad, 1, h, 0, pad, pad, h)
  copy.drawImage(scratch, pad + w - 1, pad, 1, h, pad + w, pad, pad, h)
  copy.drawImage(scratch, 0, pad, w + 2 * pad, 1, 0, 0, w + 2 * pad, pad)
  copy.drawImage(scratch, 0, pad + h - 1, w + 2 * pad, 1, 0, pad + h, w + 2 * pad, pad)
  copy.imageSmoothingEnabled = true
  ctx.save()
  ctx.beginPath()
  ctx.roundRect(box.x, box.y, box.w, box.h, radius)
  ctx.clip()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.globalAlpha = 1
  ctx.clearRect(left, top, w, h)
  drawBlurred(ctx, scratch, w + 2 * pad, h + 2 * pad, left - pad, top - pad, blurPx * scale)
  ctx.restore()
}

// ── The walk ─────────────────────────────────────────────────────────────────

/** `background-clip`, read through WebKit's prefixed name where the plain one is not set. */
const backgroundClipOf = (style: CSSStyleDeclaration) =>
  style.backgroundClip || (style as CSSStyleDeclaration & { webkitBackgroundClip?: string }).webkitBackgroundClip || ''

/**
 * Where a child paints among its siblings (CSS 2.1 appendix E, per parent):
 * 0 negative z-index, 1 content in the flow, 2 positioned and stacking boxes, 3 positive z-index.
 */
function layerOf(style: CSSStyleDeclaration, inFlexOrGrid: boolean): [layer: number, z: number] {
  const positioned = style.position !== 'static'
  const z = (positioned || inFlexOrGrid) && style.zIndex !== 'auto' ? parseInt(style.zIndex, 10) || 0 : 0
  if (z) return [z < 0 ? 0 : 3, z]
  const stacks =
    positioned ||
    style.opacity !== '1' ||
    style.transform !== 'none' ||
    style.filter !== 'none' ||
    style.isolation === 'isolate' ||
    (style.backdropFilter || 'none') !== 'none'
  return [stacks ? 2 : 1, 0]
}

/**
 * The paint layer of what a box without size or stacking context of its own holds: the highest of
 * its children's, looking through boxes like it. Positioned boxes inside such a box paint with the
 * stacking context around it, not in its place among its siblings.
 */
function hoistedLayer(element: Element, depth = 0): [layer: number, z: number] {
  let best: [number, number] = [1, 0]
  const inFlexOrGrid = /flex|grid/.test(getComputedStyle(element).display)
  for (const child of element.children) {
    const style = getComputedStyle(child)
    if (style.display === 'none') continue
    let found = layerOf(style, inFlexOrGrid)
    if (found[0] === 1 && depth < 3 && style.overflow === 'visible' && isEmpty(child.getBoundingClientRect())) found = hoistedLayer(child, depth + 1)
    if (found[0] > best[0] || (found[0] === best[0] && found[1] > best[1])) best = found
  }
  return best
}

/** Does this box start a stacking context (its content paints as one, with a z of its own)? */
function isStacking(style: CSSStyleDeclaration, inFlexOrGrid: boolean) {
  if ((style.position !== 'static' || inFlexOrGrid) && style.zIndex !== 'auto') return true
  return (
    style.position === 'fixed' ||
    style.position === 'sticky' ||
    style.opacity !== '1' ||
    style.transform !== 'none' ||
    style.filter !== 'none' ||
    style.isolation === 'isolate' ||
    (style.backdropFilter || 'none') !== 'none'
  )
}

const isFlexOrGrid = (element: Element | null) => !!element && /flex|grid/.test(getComputedStyle(element).display)

/**
 * Where `element` paints in the stacking context around `holder`, a box it is in: the z and the
 * layer of the outermost stacking context on the way down to it.
 */
function paintKey(element: Element, holder: Element): [z: number, layer: number] {
  const way: Element[] = []
  for (let el: Element | null = element; el && el !== holder; el = el.parentElement) way.push(el)
  let positioned = false
  for (let i = way.length - 1; i >= 0; i--) {
    const style = getComputedStyle(way[i])
    const inFlexOrGrid = isFlexOrGrid(way[i].parentElement)
    if (isStacking(style, inFlexOrGrid)) return [layerOf(style, inFlexOrGrid)[1], 2]
    if (style.position !== 'static') positioned = true
  }
  return [0, positioned ? 2 : 1]
}

/** Is `box` painted before (under) `glass`, which is a positioned box? Neither holds the other. */
function paintsBefore(box: Element, glass: Element) {
  let holder: Element | null = box.parentElement
  while (holder && !holder.contains(glass)) holder = holder.parentElement
  if (!holder) return true
  const [z, layer] = paintKey(box, holder)
  const [glassZ] = paintKey(glass, holder)
  if (z !== glassZ) return z < glassZ
  return layer < 2 || (box.compareDocumentPosition(glass) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
}

/**
 * Something that moves by itself when the page scrolls: the `content` of a scroller, a box `pinned`
 * to the viewport or its scroller (fixed, sticky), or a background `attached` to the viewport.
 */
export type SnapshotPart = { element: Element; kind: 'content' | 'pinned' | 'attached' }

/** A rectangle of the viewport, CSS px. */
export type SnapshotRegion = { left: number; top: number; right: number; bottom: number }

export type DomSnapshotOptions = {
  /** What is painted lies behind this element: the walk ends where it would be painted. */
  target?: Element
  /** Paint the target's own box too (or only its background), but nothing inside it. */
  paintTarget?: 'box' | 'background'
  /** Paint the root's own box (background, border). Default true. */
  paintRoot?: boolean
  /** Visit only elements whose box meets this rectangle. */
  region: SnapshotRegion
  /**
   * The canvas the next things go on, scaled and moved so that one unit is one CSS px of the
   * viewport. Called when the first of them is painted: for the root's content (`null`), or for
   * a part that `split` gave a canvas of its own, and again for what is painted above that part.
   */
  open: (part: SnapshotPart | null) => CanvasRenderingContext2D
  /**
   * Asked before a part is painted. Returns the rectangle to paint of it on a canvas of its own,
   * `apart` when the caller has a picture of it, `skip` to leave it out, or `null` (also without
   * `split`) to paint it along with what is around it. `holdsTarget`: the target is inside.
   */
  split?: (part: SnapshotPart, holdsTarget: boolean) => SnapshotRegion | 'apart' | 'skip' | null
  /** Takes the plain colour of the page itself, which then is not painted: it is under everything. */
  ground?: (color: string) => void
  /** A frosted box covers all of the canvas opened last: what lies under that canvas is blurred by this many CSS px. */
  veil?: (blurPx: number) => void
  /** Called when an image or an SVG that was not ready has loaded: draw again. */
  onStale?: () => void
  /** Called for every video painted: it goes on changing while it plays. */
  onVideo?: (video: HTMLVideoElement) => void
  /** Called with every canvas of other glass before it is painted. */
  onGlass?: (canvas: HTMLCanvasElement) => void
  /** Any string that changes when icon colours may have changed, such as the theme name. */
  cacheKey?: string
}

/** A computed `clip-path` of the `inset()` or `path()` kind as a canvas path; anything else is not clipped. */
function clipShape(value: string, box: Box): Path2D | null {
  if (!value || value === 'none') return null
  const path = /^path\((?:[a-z-]+\s*,\s*)?["'](.*)["']\)$/s.exec(value)
  if (path) {
    const shape = new Path2D()
    shape.addPath(new Path2D(path[1]), new DOMMatrix().translate(box.x, box.y))
    return shape
  }
  const inset = /^inset\((.*)\)$/s.exec(value)
  if (!inset) return null
  const [sides, round = ''] = inset[1].split(/\s+round\s+/)
  const length = (token: string, of: number) => (token.endsWith('%') ? (parseFloat(token) / 100) * of : parseFloat(token) || 0)
  const t = sides.trim().split(/\s+/)
  const top = length(t[0], box.h)
  const right = length(t[1] ?? t[0], box.w)
  const bottom = length(t[2] ?? t[0], box.h)
  const left = length(t[3] ?? t[1] ?? t[0], box.w)
  const w = Math.max(0, box.w - left - right)
  const h = Math.max(0, box.h - top - bottom)
  const shape = new Path2D()
  shape.roundRect(box.x + left, box.y + top, w, h, Math.min(round ? length(round.trim().split(/\s+/)[0], Math.min(w, h)) : 0, w / 2, h / 2))
  return shape
}

/** Screen-reader-only text (a 1 px square) and empty boxes: never painted. */
const isEmpty = (rect: DOMRect) => rect.width <= 0 || rect.height <= 0 || (rect.width <= 1 && rect.height <= 1)

let locale: { of: string; is: string | undefined } | undefined
/** The page's language as a locale, worked out once for each value of `lang`. */
function localeOf(lang: string) {
  if (locale?.of === lang) return locale.is
  let is: string | undefined
  try {
    is = Intl.getCanonicalLocales(lang)[0]
  } catch {
    // Not a language tag: the default locale's rules apply.
  }
  locale = { of: lang, is }
  return is
}

/** The `blur()` of a computed `filter`, in CSS px (0 = none). */
function filterBlurOf(style: CSSStyleDeclaration) {
  const filter = style.filter
  if (!filter || filter === 'none') return 0
  const blur = /blur\(([\d.]+)px\)/.exec(filter)
  return blur ? Number(blur[1]) : 0
}

/** `backdrop-filter`, prefixed in older WebKit. */
const backdropFilterOf = (style: CSSStyleDeclaration) =>
  style.backdropFilter || (style as CSSStyleDeclaration & { webkitBackdropFilter?: string }).webkitBackdropFilter || ''

/** Does an element with this style scroll what is inside it? */
export const isScroller = (style: CSSStyleDeclaration) => /auto|scroll|overlay/.test(style.overflowX + style.overflowY)

/** Is the box held in place by the viewport or its scroller while other things scroll? */
export const isPinned = (style: CSSStyleDeclaration) => style.position === 'fixed' || style.position === 'sticky'

/**
 * The linear part of a box's `rotate`, `scale` and `transform` when it turns the box (a
 * rotation or a skew); null when it only moves or scales it, which its bounding box shows.
 */
function turnOf(style: CSSStyleDeclaration): DOMMatrix | null {
  const rotate = style.rotate
  const scale = style.scale
  const transform = style.transform
  const rotates = !!rotate && rotate !== 'none'
  if (!rotates && (!transform || transform === 'none')) return null
  let m = new DOMMatrix()
  if (rotates) {
    // `rotate: 12deg` (an axis before the angle only in 3D: left alone)
    const angle = /^(-?[\d.]+)(deg|rad|turn|grad)$/.exec(rotate.trim())
    if (angle) {
      const n = Number(angle[1])
      const deg = angle[2] === 'rad' ? (n * 180) / Math.PI : angle[2] === 'turn' ? n * 360 : angle[2] === 'grad' ? n * 0.9 : n
      m = m.rotate(deg)
    }
  }
  if (scale && scale !== 'none') {
    const [sx, sy = sx] = scale.split(/\s+/).map(Number)
    if (Number.isFinite(sx) && Number.isFinite(sy)) m = m.scale(sx, sy)
  }
  if (transform && transform !== 'none') {
    try {
      m = m.multiply(new DOMMatrix(transform))
    } catch {
      return null
    }
  }
  return Math.abs(m.b) > 1e-4 || Math.abs(m.c) > 1e-4 ? m : null
}

/**
 * Paints `root` and what is inside it, up to the target, in CSS paint order. Boxes that clip their
 * overflow clip their children.
 */
export function drawDom(root: Element, options: DomSnapshotOptions) {
  const { target, paintTarget, paintRoot = true, open, split, ground, veil, onStale, onVideo, onGlass, cacheKey = document.documentElement.className } = options
  const lang = localeOf(document.documentElement.lang)
  const range = document.createRange()
  /** The boxes the target is in: visited whatever their size, as it may stick out of them. */
  const way = new Set<Element>()
  for (let el = target?.parentElement; el && el !== root; el = el.parentElement) way.add(el)

  /** A canvas being painted on, and how many of the open clips it has been given. */
  type Sheet = { ctx: CanvasRenderingContext2D; clips: number }
  type Clip = (ctx: CanvasRenderingContext2D) => void
  let sheet: Sheet | null = null
  let part: SnapshotPart | null = null
  let region = options.region
  let clips: Clip[] = []
  let opened = 0
  let grounded = false
  // Canvases of their own being painted on the way (a blurred box, a text mask)
  let depth = 0
  // Set while the letters of a `background-clip: text` box are drawn as its mask: an opaque fill
  // whatever their own colour (usually transparent there).
  let textFill: string | undefined
  let done = false

  /** The canvas to paint on now, with every open clip. */
  const on = () => {
    if (!sheet) {
      sheet = { ctx: open(part), clips: 0 }
      opened++
    }
    while (sheet.clips < clips.length) {
      sheet.ctx.save()
      clips[sheet.clips++](sheet.ctx)
    }
    return sheet.ctx
  }
  const clipped = (clip: Clip, paint: () => void) => {
    clips.push(clip)
    try {
      paint()
    } finally {
      clips.pop()
      if (sheet && sheet.clips > clips.length) {
        sheet.ctx.restore()
        sheet.clips--
      }
    }
  }
  /** Paints a part on a canvas of its own; what comes after it goes on yet another, above it. */
  const within = (next: SnapshotPart, area: SnapshotRegion, paint: () => void) => {
    const outer = { part, region, clips, sheet }
    const before = opened
    part = next
    region = area
    clips = []
    sheet = null
    try {
      paint()
    } finally {
      ;({ part, region, clips } = outer)
      sheet = opened === before ? outer.sheet : null
    }
  }
  /** Paints on a canvas of its own that then goes onto the current one. */
  const aside = (ctx: CanvasRenderingContext2D, paint: () => void) => {
    const outer = { clips, sheet }
    clips = []
    sheet = { ctx, clips: 0 }
    depth++
    try {
      paint()
    } finally {
      depth--
      ;({ clips, sheet } = outer)
    }
  }

  const meets = (rect: DOMRect) => rect.right > region.left && rect.left < region.right && rect.bottom > region.top && rect.top < region.bottom
  const spread = (rect: DOMRect, by: number) => (by ? new DOMRect(rect.x - by, rect.y - by, rect.width + 2 * by, rect.height + 2 * by) : rect)

  const walk = (element: Element, parentOpacity: number, style = getComputedStyle(element), measured?: DOMRect, apart = false, blurred = false) => {
    if (done) return
    const isTarget = element === target
    const hidden = style.display === 'none' || style.visibility === 'hidden'
    if (isTarget && (!paintTarget || hidden)) done = true
    if (hidden || done) return
    const opacity = parentOpacity * Number(style.opacity)
    if (opacity < 0.01 && !isTarget) return
    const holdsTarget = way.has(element)
    if (element !== root && !apart && isPinned(style)) {
      // Painted after the glass: in front of it
      if (!holdsTarget && !isTarget && target && !paintsBefore(element, target)) return
      const next: SnapshotPart = { element, kind: 'pinned' }
      const own = depth === 0 && split ? split(next, holdsTarget || isTarget) : null
      if (own === 'skip') return
      if (own === 'apart') {
        sheet = null
        opened++
        return
      }
      if (own) {
        within(next, own, () => walk(element, parentOpacity, style, measured, true))
        return
      }
    }
    const drawChildren = () => {
      const inFlexOrGrid = /flex|grid/.test(style.display)
      const children: { node: ChildNode; childStyle: CSSStyleDeclaration | null; layer: number; z: number; rect?: DOMRect }[] = []
      for (const node of element.childNodes) {
        if (!(node instanceof Element)) {
          children.push({ node, childStyle: null, layer: 1, z: 0 })
          continue
        }
        const childStyle = getComputedStyle(node)
        const onTheWay = way.has(node) || node === target
        // Most siblings on the way down to the region lie outside it, and nothing of such a box is
        // painted (see `walk`): it is left out here, before its place among its siblings is worked
        // out, which takes most of what is read of an element. Kept whatever its box: what holds the
        // target, a pinned element (`split` decides) and one without a box of its own (`display: contents`).
        let rect: DOMRect | undefined
        if (childStyle.position !== 'fixed' && childStyle.position !== 'sticky' && childStyle.display !== 'contents') {
          rect = node.getBoundingClientRect()
          // A blurred box reaches three deviations past its edge. A box with no size is kept: it
          // paints nothing itself, but what is inside may be positioned anywhere (a portal's
          // container holding a fixed popup).
          if (!onTheWay && !isEmpty(rect) && !meets(spread(rect, filterBlurOf(childStyle) * 3))) continue
        }
        let [layer, z] = layerOf(childStyle, inFlexOrGrid)
        if (onTheWay && target) {
          // What holds the glass is painted where the glass is: a bar that stays in place paints
          // over the page, whatever plain boxes it sits in.
          z = paintKey(target, element)[0]
          layer = z < 0 ? 0 : z > 0 ? 3 : 2
        } else if (layer === 1 && rect && isEmpty(rect) && childStyle.overflow === 'visible') {
          // A box with no size that starts no stacking context of its own (a portal's container)
          // paints nothing in flow: what is inside it belongs to this stacking context, and the
          // positioned boxes inside paint with their own layer. Sorted with them, it no longer comes
          // before a positioned sibling (the app's root) that it should be painted above.
          ;[layer, z] = hoistedLayer(node)
        }
        children.push({ node, childStyle, layer, z, rect })
      }
      // The sort is stable: within a layer, document order.
      children.sort((a, b) => a.layer - b.layer || a.z - b.z)
      for (const { node, childStyle, rect } of children) {
        if (done) return
        if (childStyle) walk(node as Element, opacity, childStyle, rect)
        else if (node.nodeType === Node.TEXT_NODE) drawText(on, node as Text, style, opacity, lang, meets, range, textFill)
      }
    }
    if (style.display === 'contents') {
      drawChildren()
      return
    }
    // (Nothing on the page moves during a walk: a box measured among its siblings is still right.)
    const rect = measured ?? element.getBoundingClientRect()
    // Screen-reader-only text (a 1 px square) and empty boxes are not painted, a hairline is;
    // nothing outside the region is visited.
    const blurPx = filterBlurOf(style)
    const shows = !isEmpty(rect) && meets(spread(rect, blurPx * 3))
    if (!shows && !isTarget) {
      // Nothing of its own to paint; what overflows it still shows (not a clipped
      // screen-reader-only box)
      if (holdsTarget || (isEmpty(rect) && style.overflow === 'visible' && element !== root)) drawChildren()
      return
    }
    if (isTarget) {
      if (shows) paintBox(element, style, rect, opacity, () => {}, true, paintTarget === 'box')
      done = true
      return
    }
    // `filter: blur()`: the box and everything in it on a layer of its own, then blurred onto the picture.
    if (blurPx > 0 && !blurred && depth < 4) {
      const outer = on()
      const at = outer.getTransform()
      // A layer the size of the box, with room for the blur on every side (what lies past the
      // picture's edge still blurs into it), as coarse as the blur makes it anyway
      const sigma = blurPx * at.a
      const scale = coarseFor(sigma)
      const pad = Math.ceil(sigma * 3)
      const x0 = Math.max(-pad, Math.floor(rect.left * at.a + at.e) - pad)
      const y0 = Math.max(-pad, Math.floor(rect.top * at.d + at.f) - pad)
      const x1 = Math.min(outer.canvas.width + pad, Math.ceil(rect.right * at.a + at.e) + pad)
      const y1 = Math.min(outer.canvas.height + pad, Math.ceil(rect.bottom * at.d + at.f) + pad)
      if (x1 <= x0 || y1 <= y0) return
      const w = Math.ceil((x1 - x0) / scale)
      const h = Math.ceil((y1 - y0) / scale)
      const { canvas: layer, c: inner } = spare(3 + depth, w, h)
      if (!inner) return
      inner.setTransform(at.a / scale, at.b / scale, at.c / scale, at.d / scale, (at.e - x0) / scale, (at.f - y0) / scale)
      aside(inner, () => walk(element, parentOpacity, style, rect, true, true))
      outer.save()
      outer.setTransform(1, 0, 0, 1, 0, 0)
      outer.globalAlpha = 1
      drawBlurred(outer, layer, w, h, x0, y0, sigma, scale)
      outer.restore()
      return
    }
    // A rotated box: painted turned about its centre, without what is inside it.
    const turn = element instanceof HTMLElement ? turnOf(style) : null
    if (turn && !holdsTarget) {
      const el = element as HTMLElement
      const w = el.offsetWidth
      const h = el.offsetHeight
      if (!(w > 0 && h > 0)) return
      const ctx = on()
      ctx.save()
      ctx.translate(rect.left + rect.width / 2, rect.top + rect.height / 2)
      ctx.transform(turn.a, turn.b, turn.c, turn.d, 0, 0)
      try {
        paintBox(element, style, new DOMRect(-w / 2, -h / 2, w, h), opacity, () => {}, false)
      } finally {
        ctx.restore()
      }
      return
    }
    // A `clip-path` (inset or path) cuts the box and everything inside it, as on screen.
    const shape = clipShape(style.clipPath, { x: rect.left, y: rect.top, w: rect.width, h: rect.height })
    if (shape) clipped((ctx) => ctx.clip(shape), () => paintBox(element, style, rect, opacity, drawChildren))
    else paintBox(element, style, rect, opacity, drawChildren)
  }

  const paintBox = (element: Element, style: CSSStyleDeclaration, rect: DOMRect, opacity: number, drawChildren: () => void, cull = true, frame = true) => {
    const box: Box = { x: rect.left, y: rect.top, w: rect.width, h: rect.height }
    const radius = Math.min(parseFloat(style.borderTopLeftRadius) || 0, rect.width / 2, rect.height / 2)
    const isPage = element === document.documentElement || element === document.body
    // The root's own box is left out when asked (a scroller's background stays behind its content)
    const own = paintRoot || element !== root
    // Frosted veil (backdrop-filter: blur): blur what is already painted beneath it first,
    // otherwise text behind a translucent veil shows up sharp in the glass.
    const backdropBlur = cull && own && frame ? /blur\(([\d.]+)px\)/.exec(backdropFilterOf(style)) : null
    if (backdropBlur) {
      const covers = rect.left <= region.left && rect.top <= region.top && rect.right >= region.right && rect.bottom >= region.bottom
      if (veil && depth === 0 && covers) {
        // Whatever lies under it, on this canvas or on others, is blurred where they are put together
        sheet = null
        on()
        veil(Number(backdropBlur[1]))
      } else if (sheet) blurBackdrop(on(), box, radius, Number(backdropBlur[1]))
    }
    // `background-clip: text` paints the background inside the letters only: no box.
    const hasBox = own && backgroundClipOf(style) !== 'text'
    const hasImage = hasBox && style.backgroundImage !== 'none'
    const attached = hasImage && style.backgroundAttachment.includes('fixed')
    if (hasBox && isVisibleColor(style.backgroundColor)) {
      if (isPage && ground && !grounded && !opened && opacity === 1) {
        // (The page takes the colour of <html>, else that of <body>)
        grounded = true
        ground(style.backgroundColor)
      } else {
        const ctx = on()
        ctx.globalAlpha = opacity
        ctx.beginPath()
        ctx.roundRect(box.x, box.y, box.w, box.h, radius)
        ctx.fillStyle = style.backgroundColor
        ctx.fill()
      }
    }
    if (hasImage) {
      if (attached && depth === 0 && split?.({ element, kind: 'attached' }, way.has(element)) === 'apart') {
        sheet = null
        opened++
      } else {
        // The part of the box inside the region: only the tiles that reach it are painted.
        const bounds = { ...box }
        if (cull) {
          bounds.x = Math.max(box.x, region.left)
          bounds.y = Math.max(box.y, region.top)
          bounds.w = Math.min(box.x + box.w, region.right) - bounds.x
          bounds.h = Math.min(box.y + box.h, region.bottom) - bounds.y
        }
        // A fixed background is laid out in the viewport, whatever the element's box.
        const area: Box = attached ? { x: 0, y: 0, w: innerWidth, h: innerHeight } : box
        const ctx = on()
        ctx.globalAlpha = opacity
        ctx.save()
        ctx.beginPath()
        ctx.roundRect(box.x, box.y, box.w, box.h, radius)
        ctx.clip()
        paintBackgrounds(ctx, style, area, bounds, onStale)
        ctx.restore()
      }
    }
    const borderWidth = parseFloat(style.borderTopWidth) || 0
    if (own && frame && borderWidth > 0 && style.borderTopStyle !== 'none' && isVisibleColor(style.borderTopColor)) {
      const ctx = on()
      ctx.globalAlpha = opacity
      ctx.beginPath()
      ctx.roundRect(box.x + borderWidth / 2, box.y + borderWidth / 2, box.w - borderWidth, box.h - borderWidth, Math.max(0, radius - borderWidth / 2))
      ctx.lineWidth = borderWidth
      ctx.strokeStyle = style.borderTopColor
      ctx.setLineDash(style.borderTopStyle === 'dashed' ? [4, 3] : [])
      ctx.stroke()
      ctx.setLineDash([])
    }
    if (element instanceof SVGSVGElement) {
      const ctx = on()
      ctx.globalAlpha = opacity
      drawSvg(ctx, element, style, box, onStale, cacheKey)
      return
    }
    if (element instanceof HTMLCanvasElement) {
      // Glass canvases (`data-liquid-gl`) only ever hold the page's own pixels: no probe needed
      const isGlass = element.hasAttribute('data-liquid-gl')
      if (isGlass) onGlass?.(element)
      if (element.width && element.height && (isGlass || isClean(element))) {
        const ctx = on()
        ctx.globalAlpha = opacity
        ctx.drawImage(element, box.x, box.y, box.w, box.h)
      }
      return
    }
    if (element instanceof HTMLImageElement) {
      const src = element.currentSrc || element.src
      if (!src) return
      // The element itself when the canvas stays readable, otherwise our own CORS copy.
      const image = element.complete && element.naturalWidth && isClean(element, src) ? element : imageCopy(src)
      if (isLoaded(image, onStale) && isClean(image, src)) {
        const ctx = on()
        ctx.globalAlpha = opacity
        drawFitted(ctx, image, image.naturalWidth, image.naturalHeight, box, radius, style)
      }
      return
    }
    if (element instanceof HTMLVideoElement) {
      onVideo?.(element)
      if (element.readyState >= 2 && element.videoWidth && isClean(element, element.currentSrc)) {
        const ctx = on()
        ctx.globalAlpha = opacity
        drawFitted(ctx, element, element.videoWidth, element.videoHeight, box, radius, style)
      }
      return
    }
    if (own && backgroundClipOf(style) === 'text' && depth < 4 && (style.backgroundImage !== 'none' || isVisibleColor(style.backgroundColor))) {
      paintTextFill(style, box, drawChildren)
      return
    }
    // (Nothing inside the target is painted: what it holds is no part of the picture)
    if (element === target) return
    if (element === root || isPage || style.overflow === 'visible') {
      drawChildren()
      return
    }
    // What a scroller holds moves by itself, cut by the scroller's box where it is put back
    if (split && depth === 0 && cull && isScroller(style) && (element.scrollHeight > element.clientHeight + 1 || element.scrollWidth > element.clientWidth + 1)) {
      const next: SnapshotPart = { element, kind: 'content' }
      const area = split(next, way.has(element))
      if (area === 'skip' || area === 'apart') return
      if (area) {
        within(next, area, drawChildren)
        return
      }
    }
    clipped((ctx) => {
      ctx.beginPath()
      ctx.roundRect(box.x, box.y, box.w, box.h, radius)
      ctx.clip()
    }, drawChildren)
  }

  // `background-clip: text` (gradient lettering): the letters drawn on a layer of their own as a
  // mask, the background painted into it, and the layer onto the picture. The background shows
  // only within the box, as on screen.
  const paintTextFill = (style: CSSStyleDeclaration, box: Box, drawChildren: () => void) => {
    const outer = on()
    const at = outer.getTransform()
    const x0 = Math.max(0, Math.floor(box.x * at.a + at.e))
    const y0 = Math.max(0, Math.floor(box.y * at.d + at.f))
    const x1 = Math.min(outer.canvas.width, Math.ceil((box.x + box.w) * at.a + at.e))
    const y1 = Math.min(outer.canvas.height, Math.ceil((box.y + box.h) * at.d + at.f))
    if (x1 <= x0 || y1 <= y0) return
    const { canvas: layer, c: inner } = spare(3 + depth, x1 - x0, y1 - y0)
    if (!inner) return
    inner.setTransform(at.a, at.b, at.c, at.d, at.e - x0, at.f - y0)
    const fill = textFill
    textFill = '#000'
    try {
      aside(inner, drawChildren)
    } finally {
      textFill = fill
    }
    // The letters keep the opacity they were drawn with; the background takes it from them.
    inner.save()
    inner.globalCompositeOperation = 'source-in'
    inner.globalAlpha = 1
    if (isVisibleColor(style.backgroundColor)) {
      inner.fillStyle = style.backgroundColor
      inner.fillRect(box.x, box.y, box.w, box.h)
    }
    if (style.backgroundImage !== 'none') paintBackgrounds(inner, style, box, box, onStale)
    inner.restore()
    outer.save()
    outer.setTransform(1, 0, 0, 1, 0, 0)
    outer.globalAlpha = 1
    outer.drawImage(layer, 0, 0, x1 - x0, y1 - y0, x0, y0, x1 - x0, y1 - y0)
    outer.restore()
  }

  walk(root, 1)
}

/** Paints only the background of `element` that is attached to the viewport, wherever its box reaches. */
export function drawAttached(ctx: CanvasRenderingContext2D, element: Element, onStale?: () => void) {
  const area: Box = { x: 0, y: 0, w: innerWidth, h: innerHeight }
  const style = getComputedStyle(element)
  ctx.globalAlpha = 1
  paintBackgrounds(ctx, style, area, area, onStale)
}
