// NMS — decodes a vector tile off the main thread: the protobuf is read and sorted into the NMS form (tiles.ts `buildTile`) here, and the plain data comes back. A tile of a
// dense city costs ten milliseconds or more to decode, which on the page itself is a dropped frame for every tile that arrives while the map is being dragged.
import { decodeMvt } from './mvt';
import { buildTile, WANTED_LAYERS } from './tileBuild';

interface Job { id: number; key: string; z: number; x: number; y: number; buf: ArrayBuffer | null }
const ctx = self as unknown as { onmessage: ((e: MessageEvent<Job>) => void) | null; postMessage: (m: unknown) => void };
ctx.onmessage = (e) => {
  const { id, key, z, x, y, buf } = e.data;
  try {
    const tile = buildTile(key, z, x, y, buf ? decodeMvt(new Uint8Array(buf), (n) => WANTED_LAYERS.has(n)) : {});
    ctx.postMessage({ id, tile });
  } catch (err) { ctx.postMessage({ id, error: String(err) }); }
};
