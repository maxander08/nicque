// Third-Party Nuclei: nodes that stand for another company's app (Apple Music, Spotify, TIDAL). Pure data and helpers, no DOM, no network.
// The browser side (asking the services, MusicKit sign-in, covers) lives in runtime/thirdparty.ts and registers itself as the runner here.
//
// run() cannot wait for the network, so a node calls requestMusic(): the first call starts the job and answers “pending”; when the job
// ends the answer is kept here, subscribers are told, and the node runs again (the same way the Map node waits for a place).
import type { ImageSig } from './types';

export type ProviderId = 'applemusic' | 'spotify' | 'tidal';
export type MusicKind = 'song' | 'album';

export interface Provider {
  id: ProviderId;
  /** Module type in the registry. */
  type: string;
  name: string;
  /** The brand's own colour, as used for the logo and the node's outline. */
  color: string;
  /** Example of a link the node accepts, for the placeholder. */
  example: string;
}

export const PROVIDERS: Record<ProviderId, Provider> = {
  applemusic: { id: 'applemusic', type: 'tp-applemusic', name: 'Apple Music', color: '#ff4d5e', example: 'https://music.apple.com/us/album/…' },
  spotify: { id: 'spotify', type: 'tp-spotify', name: 'Spotify', color: '#1ed760', example: 'https://open.spotify.com/track/…' },
  tidal: { id: 'tidal', type: 'tp-tidal', name: 'TIDAL', color: '#ffffff', example: 'https://tidal.com/browse/track/…' },
};
export const PROVIDER_LIST = Object.values(PROVIDERS);
export const PROVIDER_BY_TYPE = new Map(PROVIDER_LIST.map((p) => [p.type, p]));
export const isThirdPartyType = (type: string) => PROVIDER_BY_TYPE.has(type);

export interface MusicTrack {
  n: number;
  id: string;
  title: string;
  artist?: string;
  /** Seconds. */
  duration?: number;
  explicit?: boolean;
  previewUrl?: string;
}

/** What travels on a third-party node's Item output: everything known about one song or album, and nothing that needs the network again. */
export interface MusicItem {
  kind: 'music';
  provider: ProviderId;
  type: MusicKind;
  id: string;
  title: string;
  artist: string;
  album: string;
  year: number | null;
  genre: string;
  trackCount: number;
  /** Seconds: of the song, or of all the tracks of an album that are known. */
  duration: number;
  explicit: boolean;
  /** The service's own page for it. */
  url: string;
  /** A square picture, as a web address. */
  artwork: string;
  /** A 30-second sample, when the service offers one openly. */
  previewUrl?: string;
  tracks: MusicTrack[];
  /** The player the service itself offers for a link (Spotify and TIDAL embeds). */
  embedUrl?: string;
  /** How it was found: by the link given, or by searching the typed title. */
  found: 'link' | 'title';
  /** Details came from the public Apple catalogue rather than from the service itself (Spotify and TIDAL searches by title). */
  catalogue?: boolean;
  storefront?: string;
  copyright?: string;
}

export const isMusicItem = (v: unknown): v is MusicItem =>
  !!v && typeof v === 'object' && (v as MusicItem).kind === 'music' && typeof (v as MusicItem).provider === 'string';

// ---- reading what was typed -------------------------------------------------------------------------------------------------------

export type Want = 'auto' | 'song' | 'album';
export type Ref =
  | { mode: 'link'; provider: ProviderId; type: MusicKind; id: string; trackId?: string; storefront?: string; slug?: string; url: string }
  | { mode: 'query'; provider: ProviderId; type: MusicKind; q: string };
export type RefError = { error: string };

const URLISH = /^(https?:\/\/|spotify:|[a-z0-9.-]+\.(com|app|link)\/)/i;

const unslug = (s: string) => {
  let t = s;
  try { t = decodeURIComponent(s); } catch { /* keep as is */ }
  return t.replace(/[-_]+/g, ' ').replace(/\b\p{L}/gu, (m) => m.toUpperCase()).trim();
};
export { unslug };

function asUrl(text: string): URL | null {
  try { return new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`); } catch { return null; }
}

/** Reads a link or a title for a service. A link says what it is (song or album); a typed title is searched for as the chosen kind. */
export function parseRef(provider: ProviderId, raw: string, want: Want): Ref | RefError | null {
  const text = raw.trim();
  if (!text) return null;
  const P = PROVIDERS[provider];
  if (!URLISH.test(text)) return { mode: 'query', provider, type: want === 'album' ? 'album' : 'song', q: text };

  const wrong = (): RefError => ({ error: `That doesn’t look like a ${P.name} link. Paste a song or album link from ${P.name}, or type a title instead.` });
  if (provider === 'spotify') {
    const uri = /^spotify:(track|album):([A-Za-z0-9]+)$/i.exec(text);
    if (uri) return { mode: 'link', provider, type: uri[1].toLowerCase() === 'track' ? 'song' : 'album', id: uri[2], url: `https://open.spotify.com/${uri[1].toLowerCase()}/${uri[2]}` };
    const u = asUrl(text);
    if (!u || !/(^|\.)spotify\.com$/i.test(u.hostname)) return wrong();
    const m = /\/(track|album|playlist|artist|episode|show)\/([A-Za-z0-9]+)/.exec(u.pathname);
    if (!m) return wrong();
    if (m[1] !== 'track' && m[1] !== 'album') return { error: `A ${m[1]} link can’t be used here. Use a song or an album.` };
    return { mode: 'link', provider, type: m[1] === 'track' ? 'song' : 'album', id: m[2], url: `https://open.spotify.com/${m[1]}/${m[2]}` };
  }
  if (provider === 'tidal') {
    const u = asUrl(text);
    if (!u || !/(^|\.)tidal\.com$/i.test(u.hostname)) return wrong();
    const m = /\/(track|album|playlist|artist|video|mix)\/(\d+)/.exec(u.pathname);
    if (!m) return wrong();
    if (m[1] !== 'track' && m[1] !== 'album') return { error: `A ${m[1]} link can’t be used here. Use a song or an album.` };
    return { mode: 'link', provider, type: m[1] === 'track' ? 'song' : 'album', id: m[2], url: `https://tidal.com/browse/${m[1]}/${m[2]}` };
  }
  const u = asUrl(text);
  if (!u || !/(^|\.)(music|embed\.music|itunes)\.apple\.com$/i.test(u.hostname)) return wrong();
  const seg = u.pathname.split('/').filter(Boolean);
  const storefront = /^[a-z]{2}$/i.test(seg[0] ?? '') ? seg[0].toLowerCase() : 'us';
  const at = seg.findIndex((s) => s === 'album' || s === 'song' || s === 'playlist' || s === 'artist' || s === 'music-video');
  if (at < 0) return wrong();
  const kind = seg[at];
  if (kind !== 'album' && kind !== 'song') return { error: `A ${kind.replace('-', ' ')} link can’t be used here. Use a song or an album.` };
  const id = [...seg].reverse().find((s) => /^\d{5,}$/.test(s));
  if (!id) return wrong();
  const slug = seg[at + 1] && !/^\d+$/.test(seg[at + 1]) ? unslug(seg[at + 1]) : undefined;
  const trackId = u.searchParams.get('i') ?? undefined;
  const type: MusicKind = kind === 'song' || trackId ? 'song' : 'album';
  return { mode: 'link', provider, type, id: type === 'song' && trackId ? trackId : id, trackId, storefront, slug, url: `https://music.apple.com/${storefront}/${kind}/${seg[at + 1] && !/^\d+$/.test(seg[at + 1]) ? seg[at + 1] : '-'}/${id}${trackId ? `?i=${trackId}` : ''}` };
}

export const isRefError = (r: Ref | RefError | null): r is RefError => !!r && 'error' in r;

/** The service's own search page, for when a typed title cannot be played from here. */
export function searchUrl(provider: ProviderId, q: string): string {
  const e = encodeURIComponent(q);
  return provider === 'spotify' ? `https://open.spotify.com/search/${e}` : provider === 'tidal' ? `https://tidal.com/search?q=${e}` : `https://music.apple.com/search?term=${e}`;
}

/** The player a service offers for embedding, for a link it could play. */
export function embedFor(provider: ProviderId, type: MusicKind, id: string): string | undefined {
  if (provider === 'spotify') return `https://open.spotify.com/embed/${type === 'song' ? 'track' : 'album'}/${id}?utm_source=nicque`;
  if (provider === 'tidal') return `https://embed.tidal.com/${type === 'song' ? 'tracks' : 'albums'}/${id}`;
  return undefined;
}

// ---- the answers --------------------------------------------------------------------------------------------------------------------

export type MusicResult = { status: 'pending' } | { status: 'ready'; item: MusicItem } | { status: 'error'; message: string };
export type MusicRunner = (ref: Ref, lang: string) => Promise<MusicItem>;

const results = new Map<string, MusicResult>();
const subs = new Set<() => void>();
let runner: MusicRunner | null = null;
let version = 0;
const notify = () => { version++; subs.forEach((f) => f()); };
export const setMusicRunner = (r: MusicRunner) => { runner = r; };
export const subscribeMusic = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const musicVersion = () => version;
/** Forget the answers that failed, so a lookup that failed for lack of a connection can be tried again. */
export function retryMusic() {
  for (const [k, v] of results) if (v.status === 'error') results.delete(k);
  notify();
}

const MAX_KEPT = 200;

/** The state of a lookup, starting it when nobody has asked for it yet. Never throws. */
export function requestMusic(provider: ProviderId, text: string, want: Want, lang = 'en'): MusicResult | null {
  const ref = parseRef(provider, text, want);
  if (!ref) return null;
  if (isRefError(ref)) return { status: 'error', message: ref.error };
  const key = `${provider}|${ref.mode === 'link' ? `${ref.type}:${ref.id}:${ref.storefront ?? ''}` : `q:${ref.type}:${ref.q.toLowerCase()}`}`;
  const hit = results.get(key);
  if (hit) return hit;
  if (!runner) return { status: 'error', message: 'Songs and albums can only be looked up in a browser.' };
  results.set(key, { status: 'pending' });
  if (results.size > MAX_KEPT) results.delete(results.keys().next().value as string);
  let job: Promise<MusicItem>;
  try { job = runner(ref, lang); } catch (e) { job = Promise.reject(e); }
  job.then(
    (item) => { results.set(key, { status: 'ready', item }); notify(); },
    (e) => { results.set(key, { status: 'error', message: e instanceof Error ? e.message : 'Couldn’t reach the music service.' }); notify(); },
  );
  return results.get(key)!;
}

// ---- covers ----------------------------------------------------------------------------------------------------------------------------

const covers = new Map<string, ImageSig | null>();
let coverRunner: ((url: string) => Promise<ImageSig | null>) | null = null;
export const setCoverRunner = (r: (url: string) => Promise<ImageSig | null>) => { coverRunner = r; };
/** The cover as pixels (for the Cover pin), or undefined while it is loading or when it can’t be had. */
export function coverOf(url: string): ImageSig | undefined {
  if (!url) return undefined;
  const hit = covers.get(url);
  if (hit !== undefined) return hit ?? undefined;
  if (!coverRunner) return undefined;
  covers.set(url, null);
  void coverRunner(url).then((img) => { if (img) { covers.set(url, img); notify(); } }).catch(() => undefined);
  return undefined;
}

// ---- the person's subscription ------------------------------------------------------------------------------------------------------

export type SubState = 'unknown' | 'needs-token' | 'signed-out' | 'checking' | 'active' | 'inactive' | 'unsupported' | 'error';
export interface SubStatus { state: SubState; message?: string }

const subStatus = new Map<ProviderId, SubStatus>();
export const getSub = (p: ProviderId): SubStatus => subStatus.get(p) ?? { state: p === 'applemusic' ? 'unknown' : 'unsupported' };
export function setSub(p: ProviderId, s: SubStatus) { subStatus.set(p, s); notify(); }
