// The Projector's view of a song or album from a third-party node: the cover, the details, and a player.
//   · Apple Music, signed in with an active subscription → the whole song or album through MusicKit, with the app's own controls.
//   · Apple Music otherwise (and typed titles for any service) → the 30-second sample, in the same media player the Projector uses for audio files.
//   · Spotify, TIDAL, YouTube Music, Deezer and SoundCloud links (and Deezer titles, which Deezer finds itself) → the service's own embedded player,
//     which handles sign-in and Premium itself.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { PROVIDERS, embedSize, getSub, musicVersion, subscribeMusic, type MusicItem } from '../core/thirdparty';
import { fmtDuration } from '../core/files';
import { appleKit } from '../runtime/thirdparty';
import { tr } from '../i18n';
import { Icon } from './icons';
import { BrandLogo } from './brandlogos';
import { MediaPlayer } from './MediaPlayer';
import { Cover, kindName } from './ThirdParty';
import './thirdparty.css';

const clock = (s: number) => fmtDuration(s);

const Skip = ({ dir }: { dir: 1 | -1 }) => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">{dir > 0 ? <path d="M6 5.5v13l9-6.5zM17 5.5h2v13h-2z" /> : <path d="M18 5.5v13L9 12zM5 5.5h2v13H5z" />}</svg>
);

/** Full playback through MusicKit, with controls drawn like the audio player's. */
function AppleFull({ item, index, onIndex, onFail }: { item: MusicItem; index: number; onIndex: (i: number) => void; onFail: () => void }) {
  const music = useRef<any>(null);
  const [st, setSt] = useState({ playing: false, time: 0, total: 0, vol: 1, ready: false });
  const sync = () => {
    const m = music.current;
    if (!m) return;
    setSt({ playing: !!m.isPlaying, time: m.currentPlaybackTime || 0, total: m.currentPlaybackDuration || 0, vol: typeof m.volume === 'number' ? m.volume : 1, ready: true });
    if (item.type === 'album' && typeof m.nowPlayingItemIndex === 'number' && m.nowPlayingItemIndex >= 0) onIndex(m.nowPlayingItemIndex);
  };
  useEffect(() => {
    let alive = true;
    const events = ['playbackStateDidChange', 'playbackTimeDidChange', 'mediaItemDidChange', 'playbackDurationDidChange'];
    (async () => {
      const m = await appleKit();
      if (!m || !alive) { if (!m) onFail(); return; }
      try {
        await m.setQueue(item.type === 'album' ? { album: item.id, startPlaying: false } : { song: item.id, startPlaying: false });
      } catch { if (alive) onFail(); return; }
      if (!alive) return;
      music.current = m;
      events.forEach((e) => m.addEventListener(e, sync));
      sync();
    })();
    return () => {
      alive = false;
      const m = music.current;
      if (m) { try { m.pause(); } catch { /* already stopped */ } events.forEach((e) => { try { m.removeEventListener(e, sync); } catch { /* gone */ } }); }
      music.current = null;
    };
  }, [item.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // Choosing a track in the list.
  const last = useRef(index);
  useEffect(() => {
    const m = music.current;
    if (!m || last.current === index || m.nowPlayingItemIndex === index) { last.current = index; return; }
    last.current = index;
    void Promise.resolve(m.changeToMediaAtIndex(index)).then(() => m.play()).catch(onFail);
  }, [index]); // eslint-disable-line react-hooks/exhaustive-deps
  const run = (f: (m: any) => unknown) => { const m = music.current; if (!m) return; void Promise.resolve().then(() => f(m)).then(sync).catch(onFail); };
  return (
    <div className="mp audio" role="group" aria-label={tr('Media player')}>
      <div className="mp-bar">
        {item.type === 'album' && <button type="button" className="mp-btn" aria-label={tr('Previous song')} title={tr('Previous song')} disabled={!st.ready} onClick={() => run((m) => m.skipToPreviousItem())}><Skip dir={-1} /></button>}
        <button type="button" className="mp-play" aria-label={st.playing ? tr('Pause') : tr('Play')} title={st.playing ? tr('Pause') : tr('Play')} disabled={!st.ready} onClick={() => run((m) => (m.isPlaying ? m.pause() : m.play()))}>
          <Icon name={st.playing ? 'pause' : 'play'} size={16} />
        </button>
        {item.type === 'album' && <button type="button" className="mp-btn" aria-label={tr('Next song')} title={tr('Next song')} disabled={!st.ready} onClick={() => run((m) => m.skipToNextItem())}><Skip dir={1} /></button>}
        <span className="mp-time mono" aria-hidden="true">{clock(st.time)} / {clock(st.total)}</span>
        <input type="range" className="mp-range mp-seek" aria-label={tr('Seek')} min={0} max={st.total || 1} step="any" value={Math.min(st.time, st.total || 1)} disabled={!st.total}
          style={{ '--p': `${st.total ? Math.min(100, (st.time / st.total) * 100) : 0}%` } as React.CSSProperties} onChange={(e) => run((m) => m.seekToTime(Number(e.target.value)))} />
        <div className="mp-vol">
          <input type="range" className="mp-range mp-volume" aria-label={tr('Volume')} min={0} max={1} step={0.05} value={st.vol}
            style={{ '--p': `${st.vol * 100}%` } as React.CSSProperties} onChange={(e) => run((m) => { m.volume = Number(e.target.value); })} />
        </div>
      </div>
    </div>
  );
}

export function MusicStage({ item }: { item: MusicItem }) {
  useSyncExternalStore(subscribeMusic, musicVersion);
  const P = PROVIDERS[item.provider];
  const [idx, setIdx] = useState(0);
  const [fullFailed, setFullFailed] = useState(false);
  const [sampleFailed, setSampleFailed] = useState(false);
  useEffect(() => { setIdx(0); setFullFailed(false); setSampleFailed(false); }, [item.id, item.provider]);
  const sub = getSub('applemusic');
  const full = item.provider === 'applemusic' && sub.state === 'active' && !fullFailed;
  const embed = !!item.embedUrl && !item.catalogue;
  const size = embedSize(item.provider, item.type);
  const tracks = item.tracks;
  const cur = tracks[Math.min(idx, Math.max(0, tracks.length - 1))];
  const sample = cur?.previewUrl ?? (item.type === 'song' ? item.previewUrl : undefined);
  const facts: { k: string; v: string; e?: boolean }[] = [];
  if (item.year) facts.push({ k: 'year', v: String(item.year) });
  if (item.genre) facts.push({ k: 'genre', v: item.genre });
  if (item.type === 'album' && item.trackCount) facts.push({ k: 'n', v: tr('{n} songs', { n: item.trackCount }) });
  if (item.duration) facts.push({ k: 'len', v: fmtDuration(item.duration) });
  if (item.explicit) facts.push({ k: 'e', v: tr('Explicit'), e: true });

  let note: string | null = null;
  if (embed) note = tr('Playing in {name}’s own player. Sign in there to hear the whole {kind}; without an account {name} plays a preview.', { name: P.name, kind: item.type === 'song' ? tr('song') : tr('album') });
  else if (item.catalogue) note = tr('{name} can’t play a typed title from here, so this is a 30-second sample. Paste a {name} link to play it in {name}’s own player.', { name: P.name });
  else if (item.provider === 'applemusic' && !full) {
    note = fullFailed ? tr('Apple Music couldn’t start the whole song, so this is the 30-second sample.')
      : sub.state === 'inactive' ? tr('Your Apple Music subscription isn’t active, so this plays Apple’s 30-second sample.')
      : tr('This plays Apple’s 30-second sample. To hear the whole song, sign in to Apple Music in this node’s inspector.');
  }

  return (
    <div className="ms">
      <div className="ms-art">
        <Cover src={item.artwork} />
        <div className="ms-brand" style={{ color: P.color }}><BrandLogo id={item.provider} /></div>
      </div>
      <div className="ms-main">
        <div>
          <div className="ms-kind">{kindName(item.type)}</div>
          <h3 className="ms-title">{item.title}</h3>
          {item.artist && <div className="ms-artist">{item.artist}</div>}
        </div>
        {facts.length > 0 && <ul className="ms-facts">{facts.map((f) => <li key={f.k} className={f.e ? 'e' : ''}>{f.v}</li>)}</ul>}
        <div className="ms-player">
          {embed ? (
            <iframe className="ms-embed" title={`${P.name}: ${item.title}`} src={item.embedUrl} loading="lazy" allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
              sandbox="allow-same-origin allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox" style={size.ratio ? { aspectRatio: size.ratio, height: 'auto' } : { height: size.height }} referrerPolicy="strict-origin-when-cross-origin" />
          ) : full ? (
            <AppleFull item={item} index={idx} onIndex={setIdx} onFail={() => setFullFailed(true)} />
          ) : sample && !sampleFailed ? (
            <MediaPlayer key={sample} kind="audio" src={sample} name={cur?.title ?? item.title} duration={30} onError={() => setSampleFailed(true)} />
          ) : (
            <p className="ms-note">{tr('No sample is offered for this one.')}</p>
          )}
          {note && <p className="ms-note">{note}</p>}
          {item.url && !embed && <a className="ms-link" href={item.url} target="_blank" rel="noopener noreferrer">{tr('Open in {name}', { name: P.name })}</a>}
        </div>
        {item.type === 'album' && tracks.length > 0 && (
          <ol className="ms-tracks" aria-label={tr('Songs')}>
            {tracks.map((t, i) => (
              <li key={t.id}>
                <button type="button" className={`ms-track ${i === idx ? 'on' : ''}`} aria-current={i === idx} disabled={!full && !t.previewUrl} onClick={() => { setIdx(i); setSampleFailed(false); }}>
                  <span className="n">{t.n}</span>
                  <span className="t">{t.title}{t.explicit && <span className="ms-explicit" aria-label={tr('Explicit')}>E</span>}{t.artist && t.artist !== item.artist && <small>{t.artist}</small>}</span>
                  <span className="d">{t.duration ? clock(t.duration) : ''}</span>
                </button>
              </li>
            ))}
          </ol>
        )}
        {item.copyright && <p className="ms-note">{item.copyright}</p>}
      </div>
    </div>
  );
}
