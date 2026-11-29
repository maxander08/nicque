// Third-Party Nuclei: nodes that stand for another company's app: music (Apple Music, Spotify, TIDAL, YouTube Music, Deezer, SoundCloud) and
// video (YouTube, Vimeo, X, Instagram, TikTok). Pure data and helpers, no DOM, no network.
// The browser side (asking the services, MusicKit sign-in, covers) lives in runtime/thirdparty.ts and registers itself as the runner here.
//
// run() cannot wait for the network, so a node calls requestMusic(): the first call starts the job and answers “pending”; when the job
// ends the answer is kept here, subscribers are told, and the node runs again (the same way the Map node waits for a place).
import type { ImageSig } from './types';

export type MusicProviderId = 'applemusic' | 'spotify' | 'tidal' | 'youtubemusic' | 'deezer' | 'soundcloud';
export type VideoProviderId = 'youtube' | 'vimeo' | 'x' | 'instagram' | 'tiktok';
export type ProviderId = MusicProviderId | VideoProviderId;
export type MusicKind = 'song' | 'album';

export interface Provider {
  id: ProviderId;
  /** Songs and albums (played in a Projector's music stage) or videos (played in its video stage). */
  medium: 'music' | 'video';
  /** Module type in the registry. */
  type: string;
  name: string;
  /** The brand's own colour, as used for the logo and the node's outline. */
  color: string;
  /** Example of a link the node accepts, for the placeholder. */
  example: string;
}

export const PROVIDERS: Record<ProviderId, Provider> = {
  applemusic: { id: 'applemusic', medium: 'music', type: 'tp-applemusic', name: 'Apple Music', color: '#ff4d5e', example: 'https://music.apple.com/us/album/…' },
  spotify: { id: 'spotify', medium: 'music', type: 'tp-spotify', name: 'Spotify', color: '#1ed760', example: 'https://open.spotify.com/track/…' },
  tidal: { id: 'tidal', medium: 'music', type: 'tp-tidal', name: 'TIDAL', color: '#ffffff', example: 'https://tidal.com/browse/track/…' },
  youtubemusic: { id: 'youtubemusic', medium: 'music', type: 'tp-youtubemusic', name: 'YouTube Music', color: '#ff0033', example: 'https://music.youtube.com/watch?v=…' },
  deezer: { id: 'deezer', medium: 'music', type: 'tp-deezer', name: 'Deezer', color: '#a238ff', example: 'https://www.deezer.com/track/…' },
  soundcloud: { id: 'soundcloud', medium: 'music', type: 'tp-soundcloud', name: 'SoundCloud', color: '#ff5500', example: 'https://soundcloud.com/artist/track' },
  youtube: { id: 'youtube', medium: 'video', type: 'tp-youtube', name: 'YouTube', color: '#ff0033', example: 'https://www.youtube.com/watch?v=…' },
  vimeo: { id: 'vimeo', medium: 'video', type: 'tp-vimeo', name: 'Vimeo', color: '#1ab7ea', example: 'https://vimeo.com/…' },
  x: { id: 'x', medium: 'video', type: 'tp-x', name: 'X', color: '#ffffff', example: 'https://x.com/user/status/…' },
  instagram: { id: 'instagram', medium: 'video', type: 'tp-instagram', name: 'Instagram', color: '#e1306c', example: 'https://www.instagram.com/reel/…' },
  tiktok: { id: 'tiktok', medium: 'video', type: 'tp-tiktok', name: 'TikTok', color: '#ffffff', example: 'https://www.tiktok.com/@user/video/…' },
};
export const PROVIDER_LIST = Object.values(PROVIDERS);
export const PROVIDER_BY_TYPE = new Map(PROVIDER_LIST.map((p) => [p.type, p]));
export const isThirdPartyType = (type: string) => PROVIDER_BY_TYPE.has(type);
export const isVideoProvider = (id: ProviderId): id is VideoProviderId => PROVIDERS[id].medium === 'video';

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
  provider: MusicProviderId;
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
  /** The player the service itself offers for a link (the embeds of Spotify, TIDAL, YouTube Music, Deezer and SoundCloud). */
  embedUrl?: string;
  /** How it was found: by the link given, or by searching the typed title. */
  found: 'link' | 'title';
  /** Details came from the public Apple catalogue rather than from the service itself (searches by title for services that can’t search from here). */
  catalogue?: boolean;
  storefront?: string;
  copyright?: string;
}

export const isMusicItem = (v: unknown): v is MusicItem =>
  !!v && typeof v === 'object' && (v as MusicItem).kind === 'music' && typeof (v as MusicItem).provider === 'string';

// ---- reading what was typed -------------------------------------------------------------------------------------------------------

export type Want = 'auto' | 'song' | 'album';
export type Ref =
  | { mode: 'link'; provider: MusicProviderId; type: MusicKind; id: string; trackId?: string; storefront?: string; slug?: string; url: string }
  | { mode: 'query'; provider: MusicProviderId; type: MusicKind; q: string };
export type RefError = { error: string };

const URLISH = /^(https?:\/\/|spotify:|[a-z0-9.-]+\.(com|app|link)\/)/i;
/** Share links that only redirect: their real address can’t be read without following them, which a page can’t do. */
const SHORT_HOST = /^(link\.deezer\.com|deezer\.page\.link|on\.soundcloud\.com|vm\.tiktok\.com|vt\.tiktok\.com|t\.co)$/i;
const SHORT_MSG = 'That is a short share link, which can’t be followed from here. Open it in your browser and paste the full address from the address bar.';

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
export function parseRef(provider: MusicProviderId, raw: string, want: Want): Ref | RefError | null {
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
  if (provider === 'youtubemusic' || provider === 'deezer' || provider === 'soundcloud') {
    const u = asUrl(text);
    if (!u) return wrong();
    if (SHORT_HOST.test(u.hostname)) return { error: SHORT_MSG };
    const no = (kind: string): RefError => ({ error: `A ${kind} link can’t be used here. Use a song or an album.` });
    if (provider === 'youtubemusic') {
      if (!/(^|\.)music\.youtube\.com$/i.test(u.hostname)) return wrong();
      const v = u.searchParams.get('v');
      const list = u.searchParams.get('list');
      if (u.pathname.startsWith('/browse/')) return { error: 'That album link can’t be read here. In YouTube Music press Share and paste that link instead: it contains “list=OLAK5uy…”.' };
      if (u.pathname.startsWith('/watch') && v && /^[\w-]{11}$/.test(v)) return { mode: 'link', provider, type: 'song', id: v, url: `https://music.youtube.com/watch?v=${v}` };
      if (u.pathname.startsWith('/playlist') && list && /^[\w-]{10,}$/.test(list)) {
        if (!/^OLAK5uy_/.test(list)) return no('playlist');
        return { mode: 'link', provider, type: 'album', id: list, url: `https://music.youtube.com/playlist?list=${list}` };
      }
      if (u.pathname.startsWith('/channel/')) return no('artist');
      return wrong();
    }
    if (provider === 'deezer') {
      if (!/(^|\.)deezer\.com$/i.test(u.hostname)) return wrong();
      const m = /\/(track|album|playlist|artist|show|episode|podcast|radio|mix)\/(\d+)/.exec(u.pathname);
      if (!m) return wrong();
      if (m[1] !== 'track' && m[1] !== 'album') return no(m[1]);
      return { mode: 'link', provider, type: m[1] === 'track' ? 'song' : 'album', id: m[2], url: `https://www.deezer.com/${m[1]}/${m[2]}` };
    }
    if (!/^(www\.|m\.)?soundcloud\.com$/i.test(u.hostname)) return wrong();
    const seg = u.pathname.split('/').filter(Boolean);
    const PAGES = new Set(['discover', 'search', 'stream', 'you', 'upload', 'charts', 'pages', 'feed', 'settings', 'messages', 'notifications']);
    if (!seg.length || PAGES.has(seg[0].toLowerCase())) return wrong();
    if (seg.length === 1) return no('artist');
    if (seg[1] === 'sets') {
      if (!seg[2]) return no('playlist');
      const keep = seg[3] && /^s-/.test(seg[3]) ? 4 : 3;
      const id = seg.slice(0, keep).join('/');
      return { mode: 'link', provider, type: 'album', id, url: `https://soundcloud.com/${id}` };
    }
    if (['tracks', 'albums', 'reposts', 'likes', 'following', 'followers', 'popular-tracks', 'playlists', 'spotlight', 'comments', 'insights'].includes(seg[1])) return no('artist');
    const keep = seg[2] && /^s-/.test(seg[2]) ? 3 : 2;
    const id = seg.slice(0, keep).join('/');
    return { mode: 'link', provider, type: 'song', id, url: `https://soundcloud.com/${id}` };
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

export const isRefError = (r: unknown): r is RefError => !!r && typeof r === 'object' && 'error' in r;

/** The service's own search page, for when a typed title cannot be played from here. */
export function searchUrl(provider: MusicProviderId, q: string): string {
  const e = encodeURIComponent(q);
  switch (provider) {
    case 'spotify': return `https://open.spotify.com/search/${e}`;
    case 'tidal': return `https://tidal.com/search?q=${e}`;
    case 'youtubemusic': return `https://music.youtube.com/search?q=${e}`;
    case 'deezer': return `https://www.deezer.com/search/${e}`;
    case 'soundcloud': return `https://soundcloud.com/search?q=${e}`;
    default: return `https://music.apple.com/search?term=${e}`;
  }
}

/** The player a service offers for embedding, for a link it could play. */
export function embedFor(provider: MusicProviderId, type: MusicKind, id: string): string | undefined {
  if (provider === 'spotify') return `https://open.spotify.com/embed/${type === 'song' ? 'track' : 'album'}/${id}?utm_source=nicque`;
  if (provider === 'tidal') return `https://embed.tidal.com/${type === 'song' ? 'tracks' : 'albums'}/${id}`;
  if (provider === 'youtubemusic') return type === 'song' ? `https://www.youtube.com/embed/${id}?rel=0&playsinline=1` : `https://www.youtube.com/embed/videoseries?list=${id}&rel=0&playsinline=1`;
  if (provider === 'deezer') return `https://widget.deezer.com/widget/dark/${type === 'song' ? 'track' : 'album'}/${id}`;
  if (provider === 'soundcloud') return `https://w.soundcloud.com/player/?url=${encodeURIComponent(`https://soundcloud.com/${id}`)}&color=%23ff5500&auto_play=false&hide_related=true&show_comments=false&show_teaser=false&visual=false`;
  return undefined;
}

/** How tall a service's embedded player is, or its proportions when it is a video picture that scales with its width. */
export function embedSize(provider: MusicProviderId, type: MusicKind): { height?: number; ratio?: string } {
  switch (provider) {
    case 'spotify': return { height: type === 'album' ? 380 : 152 };
    case 'deezer': return { height: type === 'album' ? 300 : 150 };
    case 'soundcloud': return { height: type === 'album' ? 450 : 166 };
    case 'youtubemusic': return { ratio: '16 / 9' };
    default: return { height: type === 'album' ? 400 : 120 };
  }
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
  for (const [k, v] of videoResults) if (v.status === 'error') videoResults.delete(k);
  notify();
}

const MAX_KEPT = 200;

/** The state of a lookup, starting it when nobody has asked for it yet. Never throws. */
export function requestMusic(provider: MusicProviderId, text: string, want: Want, lang = 'en'): MusicResult | null {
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

// ---- video ----------------------------------------------------------------------------------------------------------------------------

/** What travels on a video node's Item pin: everything known about one video or post, and nothing that needs the network again. */
export interface VideoItem {
  kind: 'video';
  provider: VideoProviderId;
  id: string;
  title: string;
  /** The channel, account or creator. */
  author: string;
  year: number | null;
  /** Seconds; 0 when the service doesn’t say. */
  duration: number;
  /** Picture size in pixels; 0 when the service doesn’t say. */
  width: number;
  height: number;
  /** The service’s own page for it. */
  url: string;
  /** A picture of the video, as a web address; empty when the service shares none. */
  thumbnail: string;
  /** The player the service offers for it. */
  embedUrl: string;
  /** The shape of that player: a wide picture, a tall phone-shaped one, or a post card. */
  frame: 'wide' | 'tall' | 'post';
}

export const isVideoItem = (v: unknown): v is VideoItem =>
  !!v && typeof v === 'object' && (v as VideoItem).kind === 'video' && typeof (v as VideoItem).provider === 'string' && typeof (v as VideoItem).embedUrl === 'string';

export interface VideoRef { provider: VideoProviderId; id: string; url: string; hash?: string; start?: number; user?: string; shape?: string }

const VIDEO_URLISH = /^(https?:\/\/|[a-z0-9-]+(\.[a-z0-9-]+)+\/)/i;
export const VIDEO_FRAME: Record<VideoProviderId, VideoItem['frame']> = { youtube: 'wide', vimeo: 'wide', x: 'post', instagram: 'tall', tiktok: 'tall' };

/** “90”, “90s”, “1m30s”, “1h2m3s” → seconds. */
function seconds(t: string | null): number | undefined {
  if (!t) return undefined;
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/i.exec(t.trim());
  if (!m || !(m[1] || m[2] || m[3])) return undefined;
  const n = Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
  return n > 0 ? n : undefined;
}

/** Reads the link to one video or post. A video can’t be found by its title from here, so only links are taken. */
export function parseVideoRef(provider: VideoProviderId, raw: string): VideoRef | RefError | null {
  const text = raw.trim();
  if (!text) return null;
  const P = PROVIDERS[provider];
  const wrong = (): RefError => ({ error: `That doesn’t look like a ${P.name} video link. Paste the link to one video from ${P.name}.` });
  const no = (kind: string): RefError => ({ error: `A ${kind} link can’t be used here. Use a link to one video.` });
  if (!VIDEO_URLISH.test(text)) return { error: `Paste the link to a video from ${P.name}. A video can’t be found by its title.` };
  const u = asUrl(text);
  if (!u) return wrong();
  const host = u.hostname.toLowerCase();
  if (SHORT_HOST.test(host)) return { error: SHORT_MSG };
  const seg = u.pathname.split('/').filter(Boolean);
  const isHost = (re: RegExp) => re.test(host);

  if (provider === 'youtube') {
    if (!isHost(/(^|\.)(youtube|youtube-nocookie)\.com$|^youtu\.be$/)) return wrong();
    let id: string | null | undefined;
    if (host === 'youtu.be') id = seg[0];
    else if (seg[0] === 'watch') id = u.searchParams.get('v');
    else if (['shorts', 'embed', 'live', 'v'].includes(seg[0])) id = seg[1];
    else if (seg[0] === 'playlist') return no('playlist');
    else if (seg[0]?.startsWith('@') || ['channel', 'c', 'user'].includes(seg[0])) return no('channel');
    if (!id || !/^[\w-]{11}$/.test(id)) return wrong();
    const start = seconds(u.searchParams.get('t') ?? u.searchParams.get('start'));
    return { provider, id, start, url: `https://www.youtube.com/watch?v=${id}${start ? `&t=${start}s` : ''}` };
  }
  if (provider === 'vimeo') {
    if (!isHost(/(^|\.)vimeo\.com$/)) return wrong();
    if (['channels', 'groups', 'album', 'showcase'].includes(seg[0]) && !seg.some((x, i) => i > 0 && /^\d+$/.test(x))) return no(seg[0] === 'channels' ? 'channel' : seg[0] === 'groups' ? 'group' : 'showcase');
    const at = seg.findIndex((x) => /^\d+$/.test(x));
    if (at < 0) return wrong();
    const id = seg[at];
    const next = seg[at + 1];
    const hash = next && /^[0-9a-f]{8,}$/i.test(next) ? next : u.searchParams.get('h') && /^[0-9a-f]{8,}$/i.test(u.searchParams.get('h')!) ? u.searchParams.get('h')! : undefined;
    return { provider, id, hash, url: `https://vimeo.com/${id}${hash ? `/${hash}` : ''}` };
  }
  if (provider === 'x') {
    if (!isHost(/(^|\.)(x|twitter)\.com$/)) return wrong();
    const at = seg.findIndex((x) => x === 'status' || x === 'statuses');
    const id = at >= 0 ? seg[at + 1] : undefined;
    if (!id || !/^\d+$/.test(id)) return seg.length === 1 ? no('profile') : wrong();
    const user = at > 0 && !['i', 'web'].includes(seg[0]) ? seg[0] : undefined;
    return { provider, id, user, url: `https://x.com/${user ?? 'i'}/status/${id}` };
  }
  if (provider === 'instagram') {
    if (!isHost(/(^|\.)instagram\.com$/)) return wrong();
    const at = seg.findIndex((x) => ['p', 'reel', 'reels', 'tv'].includes(x));
    const id = at >= 0 ? seg[at + 1] : undefined;
    if (!id || !/^[\w-]{5,}$/.test(id)) return seg[0] === 'stories' ? no('story') : seg.length === 1 ? no('profile') : wrong();
    const shape = seg[at] === 'reels' ? 'reel' : seg[at];
    return { provider, id, shape, url: `https://www.instagram.com/${shape}/${id}/` };
  }
  // TikTok
  if (!isHost(/(^|\.)tiktok\.com$/)) return wrong();
  if (seg[0] === 't') return { error: SHORT_MSG };
  const user = seg[0]?.startsWith('@') ? seg[0].slice(1) : undefined;
  const at = seg.findIndex((x) => x === 'video' || x === 'photo');
  let id: string | undefined = at >= 0 ? seg[at + 1] : undefined;
  if (seg[0] === 'embed' || seg[0] === 'player') id = seg[seg.length - 1];
  if (at >= 0 && seg[at] === 'photo') return no('photo');
  if (!id || !/^\d{8,}$/.test(id)) return user && seg.length === 1 ? no('profile') : wrong();
  return { provider, id, user, url: `https://www.tiktok.com/@${user ?? '_'}/video/${id}` };
}

/** The player a service offers for embedding one video. */
export function videoEmbedFor(ref: VideoRef, lang = 'en'): string {
  switch (ref.provider) {
    case 'youtube': return `https://www.youtube.com/embed/${ref.id}?rel=0&playsinline=1${ref.start ? `&start=${ref.start}` : ''}`;
    case 'vimeo': return `https://player.vimeo.com/video/${ref.id}?dnt=1${ref.hash ? `&h=${ref.hash}` : ''}`;
    case 'x': return `https://platform.twitter.com/embed/Tweet.html?id=${ref.id}&theme=dark&dnt=true&lang=${lang === 'zh-Hans' ? 'zh-cn' : lang === 'zh-Hant' ? 'zh-tw' : 'en'}`;
    case 'instagram': return `https://www.instagram.com/${ref.shape ?? 'p'}/${ref.id}/embed`;
    default: return `https://www.tiktok.com/player/v1/${ref.id}?music_info=1&description=1`;
  }
}

export type VideoResult = { status: 'pending' } | { status: 'ready'; item: VideoItem } | { status: 'error'; message: string };
export type VideoRunner = (ref: VideoRef, lang: string) => Promise<VideoItem>;

const videoResults = new Map<string, VideoResult>();
let videoRunner: VideoRunner | null = null;
export const setVideoRunner = (r: VideoRunner) => { videoRunner = r; };

/** The state of a video look-up, starting it when nobody has asked for it yet. Never throws. */
export function requestVideo(provider: VideoProviderId, text: string, lang = 'en'): VideoResult | null {
  const ref = parseVideoRef(provider, text);
  if (!ref) return null;
  if (isRefError(ref)) return { status: 'error', message: ref.error };
  const key = `${provider}|${ref.id}|${ref.hash ?? ''}|${ref.start ?? ''}|${provider === 'x' ? lang : ''}`;
  const hit = videoResults.get(key);
  if (hit) return hit;
  if (!videoRunner) return { status: 'error', message: 'Videos can only be looked up in a browser.' };
  videoResults.set(key, { status: 'pending' });
  if (videoResults.size > MAX_KEPT) videoResults.delete(videoResults.keys().next().value as string);
  let job: Promise<VideoItem>;
  try { job = videoRunner(ref, lang); } catch (e) { job = Promise.reject(e); }
  job.then(
    (item) => { videoResults.set(key, { status: 'ready', item }); notify(); },
    (e) => { videoResults.set(key, { status: 'error', message: e instanceof Error ? e.message : 'Couldn’t reach the video service.' }); notify(); },
  );
  return videoResults.get(key)!;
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
