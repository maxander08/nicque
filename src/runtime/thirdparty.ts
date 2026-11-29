// Browser side of the Third-Party Nuclei. Registers itself when imported (see main.tsx).
//
// Music

//   Apple Music  details come from Apple’s public iTunes Search API (no account, no key); a 30-second sample plays from it.
//                Full songs play through MusicKit JS, once the person has signed in with their own Apple ID and Apple says the
//                subscription is active. MusicKit needs a developer token, which the person pastes into the inspector. It stays
//                in this browser (localStorage) and never goes into the program file.
//   Spotify      a link is read with Spotify’s public oEmbed endpoint; the song plays in Spotify’s own embedded player, which
//                handles sign-in and Premium itself. A typed title is matched in the public Apple catalogue.
//   TIDAL        the same: the link plays in TIDAL’s own embedded player, a typed title is matched in the Apple catalogue.
//   YouTube Music, SoundCloud
//                the same: a link is read with the service’s public oEmbed endpoint and plays in its own embedded player.
//   Deezer       Deezer’s public API (no account, no key) gives the details of a link and finds a typed title; the song plays in
//                Deezer’s own embedded player.
// Video (the same idea, and the Projector plays it the way it plays a video file)
//   YouTube, Vimeo, TikTok, X   a link is read with the service’s public oEmbed endpoint (title, creator, picture); it plays in the
//                service’s own embedded player.
//   Instagram    a link plays in Instagram’s own embedded player (Instagram shares no details without an account).
import {
  PROVIDERS, VIDEO_FRAME, embedFor, searchUrl, setCoverRunner, setMusicRunner, setSub, setVideoRunner, subscribeMusic, getSub, videoEmbedFor,
  type MusicItem, type MusicProviderId, type MusicTrack, type Ref, type SubStatus, type VideoItem, type VideoRef,
} from '../core/thirdparty';
import { isThirdPartyType } from '../core/thirdparty';
import type { ImageSig } from '../core/types';
import { engine } from './session';
import { useStore } from '../state/store';

const TIMEOUT = 12000;

let jsonpSeq = 0;
/** iTunes and Deezer answer JSONP for any page, even one opened from a file (whose origin CORS refuses), so its calls go through a script tag. */
function jsonp<T>(url: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const name = `__nicqueJsonp${Date.now().toString(36)}${jsonpSeq++}`;
    const w = window as any;
    const s = document.createElement('script');
    const done = () => { clearTimeout(timer); delete w[name]; s.remove(); };
    const timer = setTimeout(() => { done(); reject(new Error('timeout')); }, TIMEOUT);
    w[name] = (data: T) => { done(); resolve(data); };
    s.onerror = () => { done(); reject(new Error('network')); };
    s.src = `${url}${url.includes('?') ? '&' : '?'}callback=${name}`;
    document.head.appendChild(s);
  });
}

async function getJson<T>(url: string): Promise<T> {
  if (url.startsWith('https://itunes.apple.com/') || url.startsWith('https://api.deezer.com/')) return jsonp<T>(url);
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    if (!r.ok) throw new Error(`The service answered ${r.status}.`);
    return (await r.json()) as T;
  } finally { clearTimeout(timer); }
}

const NO_NET = 'Couldn’t reach the music service. Check your connection and try again.';
const itunesLang = (lang: string) => (lang === 'zh-Hans' ? '&lang=zh_cn' : lang === 'zh-Hant' ? '&lang=zh_tw' : '');
const art = (u: string | undefined) => (u ?? '').replace(/\/\d+x\d+(bb|sr)?\.(jpg|png)$/i, '/600x600bb.jpg');
const yearOf = (d: unknown) => { const y = new Date(String(d ?? '')).getUTCFullYear(); return Number.isFinite(y) && y > 1000 ? y : null; };

interface IT {
  wrapperType?: string; kind?: string; collectionType?: string;
  trackId?: number; collectionId?: number; trackName?: string; collectionName?: string; artistName?: string;
  trackViewUrl?: string; collectionViewUrl?: string; previewUrl?: string; artworkUrl100?: string;
  trackTimeMillis?: number; trackNumber?: number; discNumber?: number; trackCount?: number; releaseDate?: string;
  primaryGenreName?: string; trackExplicitness?: string; collectionExplicitness?: string; copyright?: string; country?: string;
}

const trackOf = (t: IT, i: number): MusicTrack => ({
  n: t.trackNumber ?? i + 1, id: String(t.trackId ?? i), title: t.trackName ?? '', artist: t.artistName,
  duration: t.trackTimeMillis ? Math.round(t.trackTimeMillis / 1000) : undefined, explicit: t.trackExplicitness === 'explicit', previewUrl: t.previewUrl,
});

function songItem(provider: MusicProviderId, t: IT, found: MusicItem['found'], sf: string, extra: Partial<MusicItem> = {}): MusicItem {
  const tr = trackOf(t, 0);
  return {
    kind: 'music', provider, type: 'song', id: String(t.trackId ?? ''), title: t.trackName ?? '', artist: t.artistName ?? '', album: t.collectionName ?? '',
    year: yearOf(t.releaseDate), genre: t.primaryGenreName ?? '', trackCount: 1, duration: tr.duration ?? 0, explicit: tr.explicit ?? false,
    url: t.trackViewUrl ?? '', artwork: art(t.artworkUrl100), previewUrl: t.previewUrl, tracks: [tr], found, storefront: sf, ...extra,
  };
}

function albumItem(provider: MusicProviderId, rows: IT[], found: MusicItem['found'], sf: string, extra: Partial<MusicItem> = {}): MusicItem {
  const head = rows.find((r) => r.wrapperType === 'collection') ?? rows[0];
  const tracks = rows.filter((r) => r.wrapperType === 'track')
    .sort((a, b) => (a.discNumber ?? 1) - (b.discNumber ?? 1) || (a.trackNumber ?? 0) - (b.trackNumber ?? 0)).map(trackOf);
  return {
    kind: 'music', provider, type: 'album', id: String(head.collectionId ?? ''), title: head.collectionName ?? '', artist: head.artistName ?? '', album: head.collectionName ?? '',
    year: yearOf(head.releaseDate), genre: head.primaryGenreName ?? '', trackCount: head.trackCount ?? tracks.length,
    duration: tracks.reduce((a, t) => a + (t.duration ?? 0), 0), explicit: head.collectionExplicitness === 'explicit' || tracks.some((t) => t.explicit),
    url: head.collectionViewUrl ?? '', artwork: art(head.artworkUrl100), tracks, found, storefront: sf, copyright: head.copyright, ...extra,
  };
}

const ITUNES = 'https://itunes.apple.com';

async function appleLink(ref: Extract<Ref, { mode: 'link' }>, lang: string): Promise<MusicItem> {
  const sf = ref.storefront ?? 'us';
  try {
    const j = await getJson<{ results: IT[] }>(`${ITUNES}/lookup?id=${ref.id}&country=${sf}${ref.type === 'album' ? '&entity=song' : ''}${itunesLang(lang)}`);
    if (!j.results.length) throw new Error('NOTFOUND');
    const item = ref.type === 'song' ? songItem('applemusic', j.results[0], 'link', sf) : albumItem('applemusic', j.results, 'link', sf);
    return { ...item, url: item.url || ref.url };
  } catch (e) {
    if (e instanceof Error && e.message === 'NOTFOUND') throw new Error(`Apple Music has no ${ref.type} with that link in the “${sf.toUpperCase()}” store. It may be removed or only sold in another country.`);
    // Offline: the link itself still says a lot.
    if (ref.slug) {
      return { kind: 'music', provider: 'applemusic', type: ref.type, id: ref.id, title: ref.slug, artist: '', album: ref.type === 'album' ? ref.slug : '', year: null, genre: '', trackCount: ref.type === 'song' ? 1 : 0, duration: 0, explicit: false, url: ref.url, artwork: '', tracks: [], found: 'link', storefront: sf };
    }
    throw new Error(NO_NET);
  }
}

async function catalogue(provider: MusicProviderId, ref: Extract<Ref, { mode: 'query' }>, lang: string): Promise<MusicItem> {
  let j: { results: IT[] };
  try { j = await getJson(`${ITUNES}/search?term=${encodeURIComponent(ref.q)}&entity=${ref.type === 'album' ? 'album' : 'song'}&limit=1${itunesLang(lang)}`); } catch { throw new Error(NO_NET); }
  const hit = j.results[0];
  if (!hit) throw new Error(`Couldn’t find a ${ref.type} called “${ref.q.slice(0, 60)}”. Check the spelling, add the artist’s name, or paste a link.`);
  const spoof = provider !== 'applemusic';
  const extra: Partial<MusicItem> = spoof ? { catalogue: true } : {};
  let item: MusicItem;
  if (ref.type === 'song') item = songItem(provider, hit, 'title', 'us', extra);
  else {
    const full = await getJson<{ results: IT[] }>(`${ITUNES}/lookup?id=${hit.collectionId}&entity=song${itunesLang(lang)}`).catch(() => ({ results: [hit] }));
    item = albumItem(provider, full.results.length ? full.results : [hit], 'title', 'us', extra);
  }
  // Another service cannot play an Apple link: send the person to that service’s own search for it.
  if (spoof) item = { ...item, url: searchUrl(provider, `${item.title} ${item.artist}`.trim()) };
  return item;
}

async function otherLink(ref: Extract<Ref, { mode: 'link' }>): Promise<MusicItem> {
  const P = PROVIDERS[ref.provider];
  const embedUrl = embedFor(ref.provider, ref.type, ref.id);
  const base: MusicItem = {
    kind: 'music', provider: ref.provider, type: ref.type, id: ref.id, title: ref.type === 'song' ? `${P.name} song` : `${P.name} album`, artist: '', album: '', year: null, genre: '',
    trackCount: ref.type === 'song' ? 1 : 0, duration: 0, explicit: false, url: ref.url, artwork: '', tracks: [], embedUrl, found: 'link',
  };
  try {
    if (ref.provider === 'spotify') {
      const o = await getJson<{ title?: string; thumbnail_url?: string; iframe_url?: string }>(`https://open.spotify.com/oembed?url=${encodeURIComponent(ref.url)}`);
      return { ...base, title: o.title || base.title, album: ref.type === 'album' ? (o.title ?? '') : '', artwork: o.thumbnail_url ?? '', embedUrl: (o.iframe_url ?? embedUrl) };
    }
    if (ref.provider === 'youtubemusic') {
      const page = ref.type === 'song' ? `https://www.youtube.com/watch?v=${ref.id}` : `https://www.youtube.com/playlist?list=${ref.id}`;
      const o = await getJson<{ title?: string; author_name?: string; thumbnail_url?: string }>(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(page)}`);
      const title = o.title || base.title;
      return { ...base, title, artist: (o.author_name ?? '').replace(/\s+-\s+Topic$/i, ''), album: ref.type === 'album' ? title : '', artwork: ref.type === 'song' ? `https://i.ytimg.com/vi/${ref.id}/mqdefault.jpg` : (o.thumbnail_url ?? '') };
    }
    if (ref.provider === 'soundcloud') {
      const o = await getJson<{ title?: string; author_name?: string; thumbnail_url?: string }>(`https://soundcloud.com/oembed?format=json&url=${encodeURIComponent(ref.url)}`);
      const by = o.author_name ?? '';
      const raw = o.title ?? '';
      const title = (by && raw.endsWith(` by ${by}`) ? raw.slice(0, -(` by ${by}`).length) : raw) || base.title;
      return { ...base, title, artist: by, album: ref.type === 'album' ? title : '', artwork: o.thumbnail_url ?? '' };
    }
    await getJson(`https://oembed.tidal.com/?url=${encodeURIComponent(ref.url)}`); // checks the link is one TIDAL knows
    return base;
  } catch (e) {
    if (e instanceof Error && /answered (400|401|403|404)/.test(e.message)) throw new Error(`${P.name} doesn’t know that ${ref.type === 'song' ? 'song' : 'album'}. Check the link.`);
    return base; // offline: the link is still good and the player can try by itself
  }
}

// ---- Deezer: its public API answers for links and for typed titles alike ---------------------------------------------------------

interface DZ {
  id?: number; title?: string; duration?: number; explicit_lyrics?: boolean; preview?: string; link?: string; release_date?: string; track_position?: number;
  nb_tracks?: number; cover_xl?: string; cover_big?: string; artist?: { name?: string }; album?: { id?: number; title?: string; cover_xl?: string; cover_big?: string };
  genres?: { data?: { name?: string }[] }; tracks?: { data?: DZ[] }; data?: DZ[]; error?: { code?: number; type?: string };
}

async function dz(path: string): Promise<DZ> {
  const j = await getJson<DZ>(`https://api.deezer.com/${path}${path.includes('?') ? '&' : '?'}output=jsonp`);
  if (j.error) throw new Error(j.error.type === 'DataException' || j.error.code === 800 ? 'NOTFOUND' : NO_NET);
  return j;
}

const dzTrack = (t: DZ, i: number): MusicTrack => ({
  n: t.track_position ?? i + 1, id: String(t.id ?? i), title: t.title ?? '', artist: t.artist?.name, duration: t.duration || undefined, explicit: !!t.explicit_lyrics, previewUrl: t.preview || undefined,
});

async function deezerItem(type: 'song' | 'album', id: string, found: MusicItem['found']): Promise<MusicItem> {
  const P = PROVIDERS.deezer;
  const url = `https://www.deezer.com/${type === 'song' ? 'track' : 'album'}/${id}`;
  const embedUrl = embedFor('deezer', type, id);
  try {
    if (type === 'song') {
      const t = await dz(`track/${id}`);
      let genre = '';
      if (t.album?.id) { try { genre = (await dz(`album/${t.album.id}`)).genres?.data?.[0]?.name ?? ''; } catch { /* the genre is a nicety */ } }
      const tr1 = dzTrack(t, 0);
      return {
        kind: 'music', provider: 'deezer', type: 'song', id, title: t.title ?? '', artist: t.artist?.name ?? '', album: t.album?.title ?? '', year: yearOf(t.release_date), genre,
        trackCount: 1, duration: t.duration ?? 0, explicit: !!t.explicit_lyrics, url: t.link ?? url, artwork: t.album?.cover_xl ?? t.album?.cover_big ?? '', previewUrl: t.preview || undefined,
        tracks: [tr1], embedUrl, found,
      };
    }
    const a = await dz(`album/${id}`);
    const tracks = (a.tracks?.data ?? []).map(dzTrack);
    return {
      kind: 'music', provider: 'deezer', type: 'album', id, title: a.title ?? '', artist: a.artist?.name ?? '', album: a.title ?? '', year: yearOf(a.release_date), genre: a.genres?.data?.[0]?.name ?? '',
      trackCount: a.nb_tracks ?? tracks.length, duration: a.duration ?? tracks.reduce((n, t) => n + (t.duration ?? 0), 0), explicit: !!a.explicit_lyrics || tracks.some((t) => t.explicit),
      url: a.link ?? url, artwork: a.cover_xl ?? a.cover_big ?? '', tracks, embedUrl, found,
    };
  } catch (e) {
    if (e instanceof Error && e.message === 'NOTFOUND') throw new Error(`${P.name} doesn’t know that ${type === 'song' ? 'song' : 'album'}. Check the link.`);
    if (found === 'title') throw new Error(NO_NET);
    return { // offline: the link is still good and the player can try by itself
      kind: 'music', provider: 'deezer', type, id, title: type === 'song' ? `${P.name} song` : `${P.name} album`, artist: '', album: '', year: null, genre: '', trackCount: type === 'song' ? 1 : 0,
      duration: 0, explicit: false, url, artwork: '', tracks: [], embedUrl, found,
    };
  }
}

async function deezerQuery(ref: Extract<Ref, { mode: 'query' }>): Promise<MusicItem> {
  let j: DZ;
  try { j = await getJson<DZ>(`https://api.deezer.com/search/${ref.type === 'album' ? 'album' : 'track'}?q=${encodeURIComponent(ref.q)}&limit=1&output=jsonp`); } catch { throw new Error(NO_NET); }
  const hit = j.data?.[0];
  if (!hit?.id) throw new Error(`Couldn’t find ${ref.type === 'album' ? 'an album' : 'a song'} called “${ref.q.slice(0, 60)}”. Check the spelling, add the artist’s name, or paste a link.`);
  return deezerItem(ref.type, String(hit.id), 'title');
}

setMusicRunner(async (ref, lang) => {
  if (ref.provider === 'deezer') return ref.mode === 'query' ? deezerQuery(ref) : deezerItem(ref.type, ref.id, 'link');
  if (ref.mode === 'query') return catalogue(ref.provider, ref, lang);
  return ref.provider === 'applemusic' ? appleLink(ref, lang) : otherLink(ref);
});

// ---- video ---------------------------------------------------------------------------------------------------------------------------

const textOf = (html: string | undefined): { text: string; year: number | null } => {
  if (!html) return { text: '', year: null };
  try {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const text = (doc.querySelector('blockquote p')?.textContent ?? '').replace(/\s+/g, ' ').trim();
    const when = doc.querySelector('blockquote > a:last-of-type')?.textContent ?? '';
    return { text, year: yearOf(when) };
  } catch { return { text: '', year: null }; }
};

async function videoLink(ref: VideoRef, lang: string): Promise<VideoItem> {
  const P = PROVIDERS[ref.provider];
  const base: VideoItem = {
    kind: 'video', provider: ref.provider, id: ref.id, title: '', author: ref.user ?? '', year: null, duration: 0, width: 0, height: 0, url: ref.url,
    thumbnail: ref.provider === 'youtube' ? `https://i.ytimg.com/vi/${ref.id}/mqdefault.jpg` : '', embedUrl: videoEmbedFor(ref, lang), frame: VIDEO_FRAME[ref.provider],
  };
  const enc = encodeURIComponent(ref.url);
  try {
    switch (ref.provider) {
      case 'youtube': {
        const o = await getJson<{ title?: string; author_name?: string }>(`https://www.youtube.com/oembed?format=json&url=${enc}`);
        return { ...base, title: o.title ?? '', author: o.author_name ?? '' };
      }
      case 'vimeo': {
        const o = await getJson<{ title?: string; author_name?: string; duration?: number; thumbnail_url?: string; width?: number; height?: number; upload_date?: string }>(`https://vimeo.com/api/oembed.json?width=640&url=${enc}`);
        return { ...base, title: o.title ?? '', author: o.author_name ?? '', duration: Number(o.duration) || 0, width: Number(o.width) || 0, height: Number(o.height) || 0, year: yearOf(o.upload_date), thumbnail: o.thumbnail_url ?? '' };
      }
      case 'tiktok': {
        const o = await getJson<{ title?: string; author_name?: string; thumbnail_url?: string; thumbnail_width?: number; thumbnail_height?: number }>(`https://www.tiktok.com/oembed?url=${enc}`);
        return { ...base, title: (o.title ?? '').replace(/\s+/g, ' ').trim().slice(0, 200), author: o.author_name ?? base.author, width: Number(o.thumbnail_width) || 0, height: Number(o.thumbnail_height) || 0, thumbnail: o.thumbnail_url ?? '' };
      }
      case 'x': {
        const o = await getJson<{ author_name?: string; html?: string }>(`https://publish.twitter.com/oembed?omit_script=1&url=${enc}`);
        const t = textOf(o.html);
        return { ...base, title: t.text.slice(0, 200), author: o.author_name ?? base.author, year: t.year };
      }
      default:
        return base; // Instagram shares nothing about a link without an account; its own player shows the post.
    }
  } catch (e) {
    if (e instanceof Error && /answered (400|401|403|404)/.test(e.message)) throw new Error(`${P.name} doesn’t know that video. It may be private or removed. Check the link.`);
    return base; // offline: the link is still good and the player can try by itself
  }
}

setVideoRunner(videoLink);

setCoverRunner(async (url): Promise<ImageSig | null> => {
  try {
    const r = await fetch(url, { mode: 'cors' });
    if (!r.ok) return null;
    const bmp = await createImageBitmap(await r.blob());
    const k = Math.min(1, 256 / Math.max(bmp.width, bmp.height));
    const cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(bmp.width * k)); cv.height = Math.max(1, Math.round(bmp.height * k));
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(bmp, 0, 0, cv.width, cv.height);
    const d = ctx.getImageData(0, 0, cv.width, cv.height);
    return { w: d.width, h: d.height, data: d.data };
  } catch { return null; }
});

// ---- Apple Music sign-in (MusicKit JS) -----------------------------------------------------------------------------------------------

const TOKEN_KEY = 'nicque-musickit-token';
export const getDeveloperToken = (): string => { try { return localStorage.getItem(TOKEN_KEY) ?? ''; } catch { return ''; } };
export function setDeveloperToken(t: string) {
  try { if (t.trim()) localStorage.setItem(TOKEN_KEY, t.trim()); else localStorage.removeItem(TOKEN_KEY); } catch { /* storage is blocked */ }
  kitp = null;
  setSub('applemusic', { state: t.trim() ? 'signed-out' : 'needs-token' });
}

let kitp: Promise<any> | null = null;
function loadScript(): Promise<void> {
  return new Promise((resolve, reject) => {
    const w = window as any;
    if (w.MusicKit) return resolve();
    const done = () => resolve();
    document.addEventListener('musickitloaded', done, { once: true });
    const s = document.createElement('script');
    s.src = 'https://js-cdn.music.apple.com/musickit/v3/musickit.js';
    s.async = true;
    s.onerror = () => reject(new Error('Couldn’t load Apple’s MusicKit. Check your connection.'));
    document.head.appendChild(s);
    setTimeout(() => (w.MusicKit ? resolve() : reject(new Error('Apple’s MusicKit took too long to load.'))), 15000);
  });
}

/** The configured MusicKit instance, or throws a readable error. */
function kit(): Promise<any> {
  return (kitp ??= (async () => {
    const token = getDeveloperToken();
    if (!token) throw new Error('NOTOKEN');
    await loadScript();
    const MK = (window as any).MusicKit;
    return MK.configure({ developerToken: token, app: { name: 'Nicque', build: '1.0' } });
  })().catch((e) => { kitp = null; throw e; }));
}

export async function appleKit(): Promise<any | null> { try { return await kit(); } catch { return null; } }

async function readSubscription(music: any): Promise<SubStatus> {
  try {
    const r = await music.api.music('/v1/me/account', { meta: 'subscription' });
    const active = r?.data?.meta?.subscription?.active ?? r?.meta?.subscription?.active;
    if (typeof active === 'boolean') return { state: active ? 'active' : 'inactive' };
  } catch { /* fall through */ }
  return { state: 'unknown', message: 'Signed in, but Apple didn’t say whether the subscription is active.' };
}

/** Called when a program opens or the token changes: does the person already have a session? Never asks them anything. */
export async function refreshAppleMusic(): Promise<void> {
  if (!getDeveloperToken()) { setSub('applemusic', { state: 'needs-token' }); return; }
  try {
    const music = await kit();
    if (!music.isAuthorized) { setSub('applemusic', { state: 'signed-out' }); return; }
    setSub('applemusic', { state: 'checking' });
    setSub('applemusic', await readSubscription(music));
  } catch (e) {
    setSub('applemusic', { state: 'error', message: e instanceof Error && e.message !== 'NOTOKEN' ? e.message : 'Apple’s sign-in isn’t available right now.' });
  }
}

/** The person pressed “Sign in”: Apple asks for the Apple ID, then the subscription is read. */
export async function signInAppleMusic(): Promise<void> {
  if (!getDeveloperToken()) { setSub('applemusic', { state: 'needs-token' }); return; }
  setSub('applemusic', { state: 'checking' });
  try {
    const music = await kit();
    await music.authorize();
    setSub('applemusic', await readSubscription(music));
  } catch (e) {
    const m = e instanceof Error ? e.message : '';
    setSub('applemusic', m && m !== 'NOTOKEN' && !/user.?cancel|denied|dismiss/i.test(m)
      ? { state: 'error', message: 'Apple’s sign-in didn’t finish. Check that the developer token is valid.' }
      : { state: 'signed-out' });
  }
}

export async function signOutAppleMusic(): Promise<void> {
  try { const music = await kit(); await music.unauthorize(); } catch { /* nothing to sign out of */ }
  setSub('applemusic', { state: getDeveloperToken() ? 'signed-out' : 'needs-token' });
}

// ---- keeping the nodes up to date -----------------------------------------------------------------------------------------------------

const rerun = () => { for (const n of engine.nodes.values()) if (isThirdPartyType(n.type)) engine.inject(n.id, {}); };
subscribeMusic(rerun);
useStore.subscribe((s, p) => { if (s.settings.language !== p.settings.language) queueMicrotask(rerun); });
if (getSub('applemusic').state === 'unknown') void refreshAppleMusic();
