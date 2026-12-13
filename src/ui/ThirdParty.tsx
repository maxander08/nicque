// The Connected Services in the interface: the face drawn inside the node (cover, title, artist) and the inspector's Music or Video panel
// (what was found, the service’s link, and the Apple Music sign-in with its subscription status).
import { useState, useSyncExternalStore } from 'react';
import type { NodeInst } from '../core/types';
import { PROVIDERS, PROVIDER_BY_TYPE, getSub, musicVersion, retryMusic, subscribeMusic, type MusicItem, type SubState, type VideoItem } from '../core/thirdparty';
import { fmtDuration } from '../core/files';
import { engine, useNodeVer } from '../runtime/session';
import { getDeveloperToken, setDeveloperToken, signInAppleMusic, signOutAppleMusic } from '../runtime/thirdparty';
import { tr } from '../i18n';
import { Icon } from './icons';
import './thirdparty.css';
import { TextField, Button } from './glass/kit';

const useMusic = () => useSyncExternalStore(subscribeMusic, musicVersion);

const Note = () => (
  <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <path d="M9 18V6l10-2v12" /><circle cx="6.5" cy="18" r="2.5" /><circle cx="16.5" cy="16" r="2.5" />
  </svg>
);

const Clip = () => (
  <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <rect x="3" y="5" width="18" height="14" rx="2.5" /><path d="M10 9.5v5l4.2-2.5z" />
  </svg>
);

/** A cover picture that falls back to a quiet placeholder when there is none (or it fails to load). A video's placeholder is a clip, not a note. */
export function Cover({ src, className = '', video = false }: { src?: string; className?: string; video?: boolean }) {
  const [bad, setBad] = useState('');
  const shown = !!src && bad !== src;
  return (
    <span className={`tp-cover ${className}${video ? ' vid' : ''}${shown ? ' has-img' : ''}`}>
      {src && bad !== src ? <img src={src} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" draggable={false} onError={() => setBad(src)} /> : video ? <Clip /> : <Note />}
    </span>
  );
}

/** A video's title; when the service shares none, “YouTube video”, “Instagram video”… in the interface language. */
export const videoTitle = (it: VideoItem) => it.title || tr('{name} video', { name: PROVIDERS[it.provider].name });

export const kindName = (t: MusicItem['type']) => (t === 'song' ? tr('Song') : tr('Album'));

/** What a third-party node shows on its face. */
export function ThirdPartyFace({ view, video = false }: { view: Record<string, any>; video?: boolean }) {
  const it = view.item as MusicItem | VideoItem | undefined;
  const hint = video ? tr('Add a link') : tr('Add a link or a title');
  if (!it && (view.state === undefined || view.state === 'empty')) {
    // Nothing to show yet: just the quiet cover, centred (the hint lives in the inspector and the accessible name).
    return <div className="tp-face empty" role="img" aria-label={hint}><Cover video={video} /></div>;
  }
  if (!it) {
    const msg = view.state === 'loading' ? tr('Looking it up…') : view.state === 'error' ? tr('Not found') : hint;
    return <div className={`tp-face ${view.state ?? 'empty'}`}><Cover video={video} /><div className="tp-name clamp2" title={view.state === 'error' ? tr(String(view.message ?? '')) : undefined}>{msg}</div></div>;
  }
  if (it.kind === 'video') {
    const name = videoTitle(it);
    const sub = [it.author, it.year ?? ''].filter(Boolean).join(' · ') || tr('Video');
    return (
      <div className="tp-face ready">
        <Cover src={it.thumbnail} video />
        <div className="tp-name clamp1" title={name}>{name}</div>
        <div className="tp-sub clamp1" title={sub}>{sub}</div>
      </div>
    );
  }
  const sub = [it.artist, it.year ?? ''].filter(Boolean).join(' · ') || kindName(it.type);
  return (
    <div className="tp-face ready">
      <Cover src={it.artwork} />
      <div className="tp-name clamp1" title={it.title}>{it.title}</div>
      <div className="tp-sub clamp1" title={sub}>{sub}</div>
    </div>
  );
}

/** A tiny sample for the library tile. */
export function ThirdPartyPreview({ video = false }: { video?: boolean }) {
  return <div className="tp-face empty" aria-hidden="true"><Cover video={video} /></div>;
}

const STATE_TEXT: Record<SubState, string> = {
  unknown: 'Not checked yet',
  'needs-token': 'Add a developer token to check your subscription',
  'signed-out': 'Not signed in',
  checking: 'Checking…',
  active: 'Active Apple Music subscription',
  inactive: 'No active subscription',
  unsupported: '',
  error: 'Couldn’t check',
};

export function AppleAccount() {
  useMusic();
  const sub = getSub('applemusic');
  const [token, setToken] = useState(() => getDeveloperToken());
  const saved = getDeveloperToken();
  const signedIn = sub.state === 'active' || sub.state === 'inactive' || sub.state === 'unknown' && !!saved && sub.message !== undefined;
  const ok = sub.state === 'active';
  return (
    <div className="tp-acct">
      <div className={`tp-status ${ok ? 'ok' : sub.state === 'inactive' || sub.state === 'error' ? 'warn' : ''}`} role="status">
        <i aria-hidden="true">{ok ? <Icon name="check" size={12} /> : null}</i>
        <b>{tr('Subscription')}</b>
        <span>{tr(STATE_TEXT[sub.state])}</span>
      </div>
      {sub.message && <p className="doc">{tr(sub.message)}</p>}
      <div className="field">
        <label htmlFor="mk-token">{tr('MusicKit developer token')}</label>
        <TextField id="mk-token" type="password" value={token} autoComplete="off" spellCheck={false} placeholder={tr('Paste your token')} onChange={(e) => setToken(e.target.value)} />
        <p className="doc">{tr('Apple only lets an app play full songs once it has a developer token (made in your Apple Developer account). It stays in this browser and is never saved in the program.')}</p>
      </div>
      <div className="btn-row">
        <Button type="button"  disabled={token.trim() === saved} onClick={() => setDeveloperToken(token)}>{token.trim() ? tr('Save token') : tr('Remove token')}</Button>
        {!signedIn
          ? <Button type="button" variant="default" disabled={!saved || sub.state === 'checking'} onClick={() => void signInAppleMusic()}>{tr('Sign in with Apple Music')}</Button>
          : <Button type="button"  onClick={() => void signOutAppleMusic()}>{tr('Sign out')}</Button>}
      </div>
    </div>
  );
}

export function ThirdPartyPanel({ node }: { node: NodeInst }) {
  useMusic();
  const rid = node.id;
  useNodeVer(rid);
  const P = PROVIDER_BY_TYPE.get(node.type)!;
  const video = P.medium === 'video';
  const view = (engine.nodes.get(rid)?.viewData ?? {}) as Record<string, any>;
  const it = view.item as MusicItem | VideoItem | undefined;
  return (
    <div className="tp-panel">
      {it && it.kind === 'video' && (
        <div className="tp-card">
          <Cover src={it.thumbnail} video />
          <div className="tp-card-text">
            <b className="tp-card-title">{videoTitle(it)}</b>
            <span>{[it.author, tr('Video')].filter(Boolean).join(' · ')}</span>
            <span className="muted">{[it.year, it.duration ? fmtDuration(it.duration) : '', it.width && it.height ? `${it.width} × ${it.height}` : ''].filter(Boolean).join(' · ')}</span>
            {it.url && <a className="tp-open" href={it.url} target="_blank" rel="noopener noreferrer">{tr('Open in {name}', { name: P.name })}</a>}
          </div>
        </div>
      )}
      {it && it.kind === 'music' && (
        <div className="tp-card">
          <Cover src={it.artwork} />
          <div className="tp-card-text">
            <b className="tp-card-title">{it.title}</b>
            <span>{[it.artist, kindName(it.type)].filter(Boolean).join(' · ')}</span>
            <span className="muted">{[it.year, it.genre, it.type === 'album' && it.trackCount ? tr('{n} songs', { n: it.trackCount }) : ''].filter(Boolean).join(' · ')}</span>
            {it.url && <a className="tp-open" href={it.url} target="_blank" rel="noopener noreferrer">{tr('Open in {name}', { name: P.name })}</a>}
          </div>
        </div>
      )}
      {view.state === 'error' && (
        <p className="callout warn"><Icon name="alert" size={14} />{tr(String(view.message ?? ''))} <Button type="button" size="sm" onClick={() => retryMusic()}>{tr('Try again')}</Button></p>
      )}
      {view.state === 'loading' && <p className="doc">{tr('Looking it up…')}</p>}
      {!it && view.state === 'empty' && <p className="doc">{video ? tr('Paste a video link in “Link” above.') : tr('Paste a song or album link, or type a title, in “Link or title” above.')}</p>}
      {it?.kind === 'music' && it.catalogue && <p className="callout info"><Icon name="alert" size={14} />{tr('Found by title in a public music catalogue. {name} can’t play a typed title from here, so the Display plays a 30-second sample. Paste a {name} link to play it in {name}’s own player.', { name: P.name })}</p>}
      {P.id === 'applemusic' ? <AppleAccount /> : video ? (
        <p className="doc">{tr('Sign-in is handled inside {name}’s own player in the Display, so nothing about your account is shared with this program.', { name: P.name })}</p>
      ) : (
        <p className="doc">{tr('Sign-in and subscription are handled inside {name}’s own player in the Display, so nothing about your account is shared with this program.', { name: P.name })}</p>
      )}
    </div>
  );
}
