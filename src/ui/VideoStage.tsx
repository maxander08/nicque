// The Projector's view of a video from a third-party node (YouTube, Vimeo, X, Instagram, TikTok): the service's own player, shown the way the
// Projector shows a Video file, with the details under or beside it. Sign-in, ads and the account are all inside the service's player.
import { PROVIDERS, type VideoItem } from '../core/thirdparty';
import { fmtDuration } from '../core/files';
import { tr } from '../i18n';
import { BrandLogo } from './brandlogos';
import { videoTitle } from './ThirdParty';
import './thirdparty.css';

export function VideoStage({ item }: { item: VideoItem }) {
  const P = PROVIDERS[item.provider];
  const name = videoTitle(item);
  const facts: { k: string; v: string }[] = [];
  if (item.year) facts.push({ k: 'year', v: String(item.year) });
  if (item.duration) facts.push({ k: 'len', v: fmtDuration(item.duration) });
  if (item.width && item.height) facts.push({ k: 'size', v: `${item.width} × ${item.height}` });
  return (
    <div className={`vs ${item.frame}`}>
      <div className={`vs-frame ${item.frame} vs-${item.provider}`}>
        <iframe className="vs-embed" title={`${P.name}: ${name}`} src={item.embedUrl} loading="lazy" allowFullScreen referrerPolicy="strict-origin-when-cross-origin"
          allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture; web-share"
          sandbox="allow-same-origin allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-presentation" />
      </div>
      <div className="vs-info">
        <div className="vs-brand" style={{ color: P.color }}><BrandLogo id={item.provider} /></div>
        <h3 className="vs-title" title={name}>{name}</h3>
        {item.author && <div className="vs-author">{item.author}</div>}
        {facts.length > 0 && <ul className="ms-facts">{facts.map((f) => <li key={f.k}>{f.v}</li>)}</ul>}
        <p className="ms-note">{tr('Playing in {name}’s own player. Sign in there to use your account.', { name: P.name })}</p>
        {item.url && <a className="ms-link" href={item.url} target="_blank" rel="noopener noreferrer">{tr('Open in {name}', { name: P.name })}</a>}
      </div>
    </div>
  );
}
