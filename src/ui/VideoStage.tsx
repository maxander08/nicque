// The Projector's view of a video from a third-party node (YouTube, Vimeo, X, Instagram, TikTok). It is laid out exactly like the music stage:
// the picture and the service's logo in a narrow column on the left; on the right the kind, the title, the creator, the facts and then the
// service's own player, with the note and the link under it. Sign-in, ads and the account are all inside the service's player.
import { useEffect, useRef, useState } from 'react';
import { PROVIDERS, type VideoItem } from '../core/thirdparty';
import { fmtDuration } from '../core/files';
import { tr } from '../i18n';
import { BrandLogo } from './brandlogos';
import { Cover, videoTitle } from './ThirdParty';
import './thirdparty.css';

/** X and Instagram draw a card as tall as the post is, and tell the page that height; following it keeps the note right under the card. */
const SELF_SIZED = new Set(['x', 'instagram']);
function useEmbedHeight(ref: React.RefObject<HTMLIFrameElement | null>, item: VideoItem) {
  const [h, setH] = useState<number | undefined>();
  const on = SELF_SIZED.has(item.provider);
  useEffect(() => {
    setH(undefined);
    if (!on) return;
    const onMsg = (e: MessageEvent) => {
      if (!ref.current || e.source !== ref.current.contentWindow) return;
      let d: any = e.data;
      if (typeof d === 'string') { try { d = JSON.parse(d); } catch { return; } }
      let n = NaN;
      if (d?.['twttr.embed']?.method === 'twttr.private.resize') n = Number(d['twttr.embed'].params?.[0]?.height);
      else if (d?.type === 'MEASURE') n = Number(d.details?.height);
      if (Number.isFinite(n) && n > 80) setH(Math.min(Math.ceil(n), 900));
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [item.provider, item.id, on, ref]);
  return h;
}

export function VideoStage({ item }: { item: VideoItem }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const h = useEmbedHeight(frame, item);
  const P = PROVIDERS[item.provider];
  const name = videoTitle(item);
  const facts: { k: string; v: string }[] = [];
  if (item.year) facts.push({ k: 'year', v: String(item.year) });
  if (item.duration) facts.push({ k: 'len', v: fmtDuration(item.duration) });
  if (item.width && item.height) facts.push({ k: 'size', v: `${item.width} × ${item.height}` });
  // A service that shares no picture (Instagram, X) has nothing to put beside the details, so its stage is a single column.
  const cover = !!item.thumbnail;
  return (
    <div className={`ms vd ${item.frame} vd-${item.provider}${cover ? '' : ' nocover'}`}>
      <div className="ms-art">
        {cover && <Cover src={item.thumbnail} video />}
        <div className="ms-brand" style={{ color: P.color }}><BrandLogo id={item.provider} /></div>
      </div>
      <div className="ms-main">
        <div>
          <div className="ms-kind">{tr('Video')}</div>
          <h3 className={`ms-title${name.length > 70 ? ' long' : ''}`} title={name}>{name}</h3>
          {item.author && <div className="ms-artist">{item.author}</div>}
        </div>
        {facts.length > 0 && <ul className="ms-facts">{facts.map((f) => <li key={f.k}>{f.v}</li>)}</ul>}
        <div className="ms-player">
          <div className={`vs-frame ${item.frame} vs-${item.provider}`} style={h ? { height: h } : undefined}>
            <iframe ref={frame} className="vs-embed" title={`${P.name}: ${name}`} src={item.embedUrl} loading="lazy" allowFullScreen referrerPolicy="strict-origin-when-cross-origin"
              allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture; web-share"
              sandbox="allow-same-origin allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-presentation" />
          </div>
          <p className="ms-note">{tr('Playing in {name}’s own player. Sign in there to use your account.', { name: P.name })}</p>
          {item.url && <a className="ms-link" href={item.url} target="_blank" rel="noopener noreferrer">{tr('Open in {name}', { name: P.name })}</a>}
        </div>
      </div>
    </div>
  );
}
