// NMS — a small, dependency-free decoder of Mapbox Vector Tiles (the protobuf format that OpenStreetMap-derived vector tiles are served in).
// A tile is a list of named layers; a layer holds features with a geometry in tile units (0 … extent) and a set of key/value properties.
// This reads just what NMS draws: points, lines and polygons (every ring of a polygon feature is kept; the renderer fills with the even-odd rule).

export type MvtValue = string | number | boolean;
export interface MvtFeature {
  /** 1 point, 2 line, 3 polygon */
  type: 1 | 2 | 3;
  props: Record<string, MvtValue>;
  /** one flat [x, y, x, y, …] array per point, line or ring, in tile units */
  geom: number[][];
}
export interface MvtLayer { name: string; extent: number; features: MvtFeature[] }

class Reader {
  pos = 0;
  constructor(readonly buf: Uint8Array, readonly end = buf.length) {}
  varint(): number {
    // values here fit in 53 bits: the low 28 bits are read with bit maths and the rest by multiplication
    let lo = 0, hi = 0, shift = 0, b: number;
    do {
      b = this.buf[this.pos++];
      if (shift < 28) lo |= (b & 0x7f) << shift; else hi += (b & 0x7f) * 2 ** shift;
      shift += 7;
    } while (b & 0x80 && this.pos < this.end);
    return (lo >>> 0) + hi;
  }
  string(len: number): string { const s = new TextDecoder().decode(this.buf.subarray(this.pos, this.pos + len)); this.pos += len; return s; }
  skip(wire: number) {
    if (wire === 0) this.varint();
    else if (wire === 1) this.pos += 8;
    else if (wire === 2) this.pos += this.varint();
    else if (wire === 5) this.pos += 4;
    else throw new Error(`bad wire type ${wire}`);
  }
}

const zig = (n: number) => (n % 2 ? -(n + 1) / 2 : n / 2);

function readValue(r: Reader, len: number): MvtValue {
  const end = r.pos + len;
  let out: MvtValue = '';
  while (r.pos < end) {
    const tag = r.varint(), f = tag >> 3, w = tag & 7;
    if (f === 1 && w === 2) out = r.string(r.varint());
    else if (f === 2 && w === 5) { out = new DataView(r.buf.buffer, r.buf.byteOffset + r.pos, 4).getFloat32(0, true); r.pos += 4; }
    else if (f === 3 && w === 1) { out = new DataView(r.buf.buffer, r.buf.byteOffset + r.pos, 8).getFloat64(0, true); r.pos += 8; }
    else if ((f === 4 || f === 5) && w === 0) out = r.varint();
    else if (f === 6 && w === 0) out = zig(r.varint());
    else if (f === 7 && w === 0) out = r.varint() !== 0;
    else r.skip(w);
  }
  return out;
}

function readGeometry(codes: number[], type: 1 | 2 | 3): number[][] {
  const out: number[][] = [];
  let cur: number[] = [], x = 0, y = 0;
  for (let i = 0; i < codes.length;) {
    const head = codes[i++], cmd = head & 7, count = head >> 3;
    if (cmd === 7) { if (type === 3 && cur.length) { cur.push(cur[0], cur[1]); out.push(cur); cur = []; } continue; }
    for (let k = 0; k < count; k++) {
      x += zig(codes[i++]); y += zig(codes[i++]);
      if (type === 1) { out.push([x, y]); continue; }
      if (cmd === 1) { if (cur.length) out.push(cur); cur = [x, y]; } else cur.push(x, y);
    }
  }
  if (type !== 1 && cur.length) out.push(cur);
  return out;
}

function readFeature(r: Reader, len: number, keys: string[], vals: MvtValue[]): MvtFeature | null {
  const end = r.pos + len;
  let type = 0, tags: number[] = [], geo: number[] = [];
  while (r.pos < end) {
    const tag = r.varint(), f = tag >> 3, w = tag & 7;
    if (f === 3 && w === 0) type = r.varint();
    else if ((f === 2 || f === 4) && w === 2) {
      const n = r.varint(), stop = r.pos + n, arr: number[] = [];
      while (r.pos < stop) arr.push(r.varint());
      if (f === 2) tags = arr; else geo = arr;
    } else r.skip(w);
  }
  if (type < 1 || type > 3) return null;
  const props: Record<string, MvtValue> = {};
  for (let i = 0; i + 1 < tags.length; i += 2) props[keys[tags[i]]] = vals[tags[i + 1]];
  return { type: type as 1 | 2 | 3, props, geom: readGeometry(geo, type as 1 | 2 | 3) };
}

/** Decodes a whole tile into its layers (only those `want` accepts, when given: the others are skipped without being read). */
export function decodeMvt(buf: Uint8Array, want?: (layer: string) => boolean): Record<string, MvtLayer> {
  const out: Record<string, MvtLayer> = {};
  const r = new Reader(buf);
  while (r.pos < r.end) {
    const tag = r.varint(), f = tag >> 3, w = tag & 7;
    if (f !== 3 || w !== 2) { r.skip(w); continue; }
    const len = r.varint(), end = r.pos + len;
    if (want) { // peek at the layer name (field 1 is written first) and skip the layer when it is not wanted
      const at = r.pos, t0 = r.varint();
      let nm = '';
      if ((t0 >> 3) === 1 && (t0 & 7) === 2) nm = r.string(r.varint());
      r.pos = at;
      if (nm && !want(nm)) { r.pos = end; continue; }
    }
    const keys: string[] = [], vals: MvtValue[] = [];
    const raw: [number, number][] = []; // feature byte ranges: read once the keys and values are known
    let name = '', extent = 4096;
    while (r.pos < end) {
      const t = r.varint(), lf = t >> 3, lw = t & 7;
      if (lf === 1 && lw === 2) name = r.string(r.varint());
      else if (lf === 2 && lw === 2) { const n = r.varint(); raw.push([r.pos, n]); r.pos += n; }
      else if (lf === 3 && lw === 2) keys.push(r.string(r.varint()));
      else if (lf === 4 && lw === 2) { const n = r.varint(); vals.push(readValue(r, n)); }
      else if (lf === 5 && lw === 0) extent = r.varint();
      else r.skip(lw);
    }
    const features: MvtFeature[] = [];
    for (const [pos, n] of raw) { r.pos = pos; const ft = readFeature(r, n, keys, vals); if (ft) features.push(ft); }
    r.pos = end;
    out[name] = { name, extent, features };
  }
  return out;
}
