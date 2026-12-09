// The Projector's full-size window. It shows the content of anything: a long text in full (scrolling, selectable), a number at poster
// size, a picture at full size, an equation's graph, a list as JSON, and any file by its content — text read out, a picture drawn, a PDF
// paged, sound and video played, a web page as source or sandboxed preview, a CSV as a table, a ZIP as a list of names.
//
// It opens from the expand button on a Projector node (the argument is the node's runtime id) or from the “view” button next to any
// signal in the inspector (the argument is { value, title }).
import { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { FILE_KIND_BY_ID, fmtBytes, fmtDuration, type FileDescriptor, type FileInfo } from '../core/files';
import { MIME_BY_EXT, parseDelimited } from '../core/formats';
import { projectView } from '../core/modules/behavior';
import type { Plot } from '../core/equation';
import type { ImageSig } from '../core/types';
import { engine, useNodeVer } from '../runtime/session';
import { getBlob } from '../runtime/files';
import { useStore } from '../state/store';
import { tr } from '../i18n';
import { EquationPlot } from './EquationPlot';
import { NesView } from '../nes/NesUI';
import type { Row } from '../nes/model';
import { ImageCanvas } from './NodeView';
import { Icon } from './icons';
import { Modal } from './Modal';
import { FontStage } from './FontStage';
import { MediaPlayer } from './MediaPlayer';
import { MusicStage } from './MusicStage';
import { VideoStage } from './VideoStage';
import { ReaderStage, SheetStage, SlidesStage, StringsStage } from './FileStages';
import type { MusicItem, VideoItem } from '../core/thirdparty';
import { EntriesStage, HexStage, LISTABLE_ARCHIVES, useArchiveListing, useSheetRows, useSniffedText } from './FileViews';
import { saveBlob } from './saveBlob';
import { contentMismatch, langOfExt } from '../core/viewer';
import ImageViewer from './viewer/ImageViewer';
import CodeViewer from './viewer/CodeViewer';
import { NoticeBtn, ViewerNotice } from './viewer/parts';
import { useAudioTags } from './viewer/useAudioTags';
import { useSniff } from './viewer/useSniff';

// The PDF engine is the one heavy dependency of the viewers: it is only requested when a PDF is actually opened.
const PdfViewer = lazy(() => import('./viewer/PdfViewer'));

type View = Record<string, any>;

export interface ProjectorArg { value: unknown; title?: string }

/** The bytes of a file by id, as an object URL that is released when the window closes or the file changes. */
function useBlob(file: FileDescriptor) {
  const [st, setSt] = useState<{ id: string; blob?: Blob; url?: string; done: boolean }>({ id: '', done: false });
  useEffect(() => {
    let alive = true;
    let url: string | undefined;
    void getBlob(file.id).then((b) => {
      if (!alive) return;
      if (!b) { setSt({ id: file.id, done: true }); return; }
      const type = b.type || file.mime || MIME_BY_EXT[file.ext] || '';
      const typed = b.type === type ? b : new Blob([b], { type });
      url = URL.createObjectURL(typed);
      setSt({ id: file.id, blob: typed, url, done: true });
    });
    return () => { alive = false; if (url) URL.revokeObjectURL(url); };
  }, [file.id, file.mime, file.ext]);
  return st.id === file.id ? st : { id: file.id, blob: undefined, url: undefined, done: false };
}

const toast = (m: string, k: 'ok' | 'info' | 'error' = 'ok') => useStore.getState().toast(m, k);
async function copy(text: string) {
  try { await navigator.clipboard.writeText(text); toast(tr('Copied.')); } catch { toast(tr('Clipboard is blocked here. Select the text and press Ctrl/⌘+C.'), 'info'); }
}

// ---- text ----------------------------------------------------------------------------------------------------------------------

function TextStage({ text, cut, name, label, fontSize }: { text: string; cut?: boolean; name: string; label?: string; fontSize?: number }) {
  const [wrap, setWrap] = useState(true);
  const lines = useMemo(() => (text === '' ? 0 : text.split('\n').length), [text]);
  return (
    <div className="pw-col">
      <div className="pw-bar">
        <span className="pw-meta">{label ? label + ' · ' : ''}{tr('{n} characters · {l} lines', { n: text.length.toLocaleString('en-US'), l: lines.toLocaleString('en-US') })}</span>
        <span className="pw-spacer" />
        <button type="button" className="btn sm" aria-pressed={wrap} onClick={() => setWrap(!wrap)}>{tr('Wrap lines')}</button>
        <button type="button" className="btn sm" onClick={() => copy(text)}><Icon name="copy" size={13} />{tr('Copy')}</button>
        <button type="button" className="btn sm" onClick={() => saveBlob(new Blob([text], { type: 'text/plain;charset=utf-8' }), `${name || 'projector'}.txt`)}><Icon name="save" size={13} />{tr('Download')}</button>
      </div>
      {cut && <p className="callout warn"><Icon name="alert" size={14} />{tr('This text is longer than the Projector can hold, so only the first part is shown.')}</p>}
      <pre className={`pw-pre ${wrap ? 'wrap' : ''}`} style={fontSize && fontSize > 0 ? { fontSize } : undefined} tabIndex={0} aria-label={tr('Text')}>{text === '' ? tr('(empty)') : text}</pre>
    </div>
  );
}

function CsvSheet({ text }: { text: string }) {
  const rows = useMemo(() => parseDelimited(text), [text]);
  return <SheetStage rows={rows} />;
}

// ---- files ---------------------------------------------------------------------------------------------------------------------

function facts(file: FileDescriptor, info: FileInfo | undefined): [string, string][] {
  const rows: [string, string][] = [[tr('Name'), file.name], [tr('Category'), tr(FILE_KIND_BY_ID.get(file.type)?.name ?? file.type)], [tr('Extension'), file.ext ? '.' + file.ext.toUpperCase() : '—'], [tr('Size'), fmtBytes(file.size)]];
  if (file.mime) rows.push([tr('Type'), file.mime]);
  if (file.modified > 0) rows.push([tr('Modified'), new Date(file.modified).toLocaleString()]);
  if (info?.width && info.height) rows.push([tr('Dimensions'), `${info.width} × ${info.height} px`]);
  if (info?.duration !== undefined) rows.push([tr('Duration'), fmtDuration(info.duration)]);
  if (info?.lines !== undefined) rows.push([tr('Lines'), String(info.lines)]);
  if (info?.slides !== undefined) rows.push([tr('Slides'), String(info.slides)]);
  if (info?.entries !== undefined) rows.push([tr('Entries'), String(info.entries)]);
  if (info?.family) rows.push([tr('Family'), info.family]);
  if (info?.style) rows.push([tr('Style'), info.style]);
  if (info?.glyphs !== undefined) rows.push([tr('Glyphs'), info.glyphs.toLocaleString('en-US')]);
  if (info?.fontFormat) rows.push([tr('Format'), tr(info.fontFormat)]);
  if (info?.fontVersion) rows.push([tr('Version'), info.fontVersion]);
  return rows;
}

function FileCard({ file, info, note }: { file: FileDescriptor; info?: FileInfo; note?: string }) {
  return (
    <div className="pw-card">
      <span className="pw-badge">{file.ext ? '.' + file.ext.toUpperCase() : '—'}</span>
      <dl className="file-facts">{facts(file, info).map(([k, v]) => <div key={k}><dt>{k}</dt><dd title={v}>{v}</dd></div>)}</dl>
      {info?.warn && <p className="callout warn"><Icon name="alert" size={14} />{tr(info.warn)}</p>}
      {(note || info?.note) && <p className="doc">{tr(note ?? info!.note!)}</p>}
    </div>
  );
}

type Mode = 'view' | 'slides' | 'reader' | 'text' | 'source' | 'preview' | 'table' | 'entries' | 'strings' | 'hex' | 'details';
const MODE_LABEL: Record<Mode, string> = { view: 'View', slides: 'Slideshow', reader: 'Reader', text: 'Text', source: 'Source code', preview: 'Preview', table: 'Table', entries: 'Contents', strings: 'Strings', hex: 'Hex', details: 'Details' };
/** A Markdown file has two views of the same bytes: the page it renders to, and the source it is written in. Say so. */
const modeLabel = (m: Mode, file: FileDescriptor) => (file.ext === 'md' ? (m === 'reader' ? 'Rendered' : m === 'text' ? 'Markdown source' : MODE_LABEL[m]) : MODE_LABEL[m]);

/** Kinds with a dedicated Nicque viewer that works from the stored bytes (the browser only decodes: it never supplies the interface). */
const NATIVE_VIEW = new Set(['image', 'pdf', 'audio', 'video']);

function FileStage({ v }: { v: View }) {
  const file = v.file as FileDescriptor;
  const info = v.info as FileInfo | undefined;
  const present = !!v.present;
  const blob = useBlob(file);
  const bytes = present ? blob.blob : undefined;

  // Anything the node did not read as text may still be text (a .JSON in Miscellaneous, a .SH in Executable, an .SVG).
  const readsAsText = v.text !== undefined;
  const sniffOn = present && blob.done && !readsAsText && file.type !== 'font' && file.type !== 'audio' && file.type !== 'video' && file.type !== 'pdf';
  const sniffed = useSniffedText(bytes, sniffOn);
  const text: string | undefined = readsAsText ? (v.text as string) : sniffed ? sniffed.text : undefined;
  const textCut = readsAsText ? (!!v.cut || !!v.textCut) : !!sniffed?.cut;

  const isXlsx = file.type === 'spreadsheet' && file.ext === 'xlsx';
  const sheet = useSheetRows(bytes, isXlsx);
  const listable = (file.type === 'compressed' || file.type === 'misc') && LISTABLE_ARCHIVES.has(file.ext);
  const listing = useArchiveListing(bytes, file.ext, file.name, listable);
  const [playFailed, setPlayFailed] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => { setPlayFailed(null); setAttempt(0); }, [file.id]);
  const sniff = useSniff(present && NATIVE_VIEW.has(file.type) ? bytes : undefined);
  const mismatch = contentMismatch(file.type, sniff);
  const audio = useAudioTags(bytes, present && file.type === 'audio' && file.ext === 'mp3');

  const modes: Mode[] = [];
  if (present) {
    if (NATIVE_VIEW.has(file.type) || file.type === 'font') modes.push('view');
    if (file.type === 'presentation' && text !== undefined) modes.push('slides');
    if (text !== undefined && (file.type === 'document' || (file.type === 'text' && file.ext !== 'rtf'))) modes.push('reader');
    if (text !== undefined) modes.push(file.type === 'web' || file.type === 'executable' ? 'source' : 'text');
    if (file.type === 'web' && file.ext === 'html' && text !== undefined) modes.push('preview');
    if ((file.type === 'spreadsheet' && file.ext === 'csv' && text !== undefined) || (isXlsx && sheet)) modes.push('table');
    if (listable && listing !== null && (listing === undefined || listing.lines.length || listing.note || file.ext === 'zip' || file.ext === 'tar')) modes.push('entries');
    if (bytes && (file.type === 'executable' || file.type === 'misc' || ['doc', 'xls', 'accdb'].includes(file.ext))) modes.push('strings');
    if (bytes) modes.push('hex');
  }
  modes.push('details');
  const [picked, setMode] = useState<Mode | null>(null);
  useEffect(() => setMode(null), [file.id]);
  const mode = picked && modes.includes(picked) ? picked : modes[0];
  const meta = [file.ext ? file.ext.toUpperCase() : '', fmtBytes(file.size), info?.width && info.height ? `${info.width} × ${info.height}` : '', info?.duration !== undefined ? fmtDuration(info.duration) : ''].filter(Boolean).join(' · ');

  // What every viewer offers when it cannot continue: only actions that exist for this file.
  const actions = (
    <>
      {blob.blob && <NoticeBtn label={tr('Download')} icon="save" onClick={() => saveBlob(blob.blob!, file.name)} />}
      {modes.includes('hex') && <NoticeBtn label={tr('Show hex')} onClick={() => setMode('hex')} />}
    </>
  );
  const cantPlay = playFailed ? (
    <div className="pw-col">
      <div className="vw">
        <ViewerNotice
          tone="error" title={file.type === 'audio' ? tr('This audio can’t be played') : file.type === 'video' ? tr('This video can’t be played') : tr('This file can’t be shown')}
          actions={<><NoticeBtn label={tr('Try again')} icon="redo" onClick={() => { setPlayFailed(null); setAttempt((a) => a + 1); }} />{actions}</>}
        >{playFailed}</ViewerNotice>
      </div>
      <FileCard file={file} info={info} />
    </div>
  ) : <FileCard file={file} info={info} note="The file’s bytes aren’t available, so it can’t be shown here." />;
  // While the bytes are still being looked at, the best tab is not known yet; wait rather than flash a different one.
  const pending = present && (!blob.done || (sniffOn && !!bytes && sniffed === undefined) || (isXlsx && !!bytes && sheet === undefined) || (listable && !!bytes && listing === undefined));
  let body;
  switch (pending && !picked ? 'pending' : mode) {
    case 'pending': body = <p className="muted pad12">{tr('Reading…')}</p>; break;
    case 'view':
      if (!blob.done) body = <p className="muted pad12">{tr('Reading…')}</p>;
      else if (!blob.url || !blob.blob) body = file.type === 'image' && v.image ? <div className="pw-img"><ImageCanvas img={v.image as ImageSig} /></div> : cantPlay;
      else if (playFailed) body = cantPlay;
      else if (file.type === 'font') body = <FontStage file={file} info={info} blob={blob.blob} />;
      else if (file.type === 'image') body = <ImageViewer key={attempt} src={blob.url} name={file.name} width={info?.width} height={info?.height} actions={actions} />;
      else if (file.type === 'pdf') body = <Suspense fallback={<div className="vw"><ViewerNotice tone="loading" title={tr('Opening PDF…')}>{file.name}</ViewerNotice></div>}><PdfViewer blob={blob.blob} name={file.name} actions={actions} /></Suspense>;
      else if (file.type === 'audio') {
        const t = audio.tags;
        body = (
          <div className="pw-media">
            {audio.coverUrl ? <img className="vw-cover" src={audio.coverUrl} alt={tr('Cover art')} /> : <span className="pw-badge">{'.' + file.ext.toUpperCase()}</span>}
            {t && (t.title || t.artist || t.album) && (
              <div className="vw-tags">
                {t.title && <strong>{t.title}</strong>}
                {t.artist && <span>{t.artist}</span>}
                {(t.album || t.year) && <span>{[t.album, t.year].filter(Boolean).join(' · ')}</span>}
              </div>
            )}
            <MediaPlayer key={attempt} kind="audio" src={blob.url} name={file.name} duration={info?.duration} onError={setPlayFailed} />
          </div>
        );
      }
      else body = <MediaPlayer key={attempt} kind="video" src={blob.url} name={file.name} duration={info?.duration} onError={setPlayFailed} />;
      break;
    case 'text': case 'source':
      // Languages the viewer can colour (and every “Source code” tab) get line numbers; other text keeps the plain, wrapping view.
      body = mode === 'source' || (langOfExt(file.ext) && file.ext !== 'svg')
        ? <CodeViewer text={text ?? ''} name={file.name} ext={file.ext} cut={textCut} onCopy={copy} />
        : <TextStage text={text ?? ''} cut={textCut} name={file.name} />;
      break;
    case 'preview': body = <iframe className="pw-frame light" sandbox="" srcDoc={text} title={file.name} />; break;
    case 'slides': body = <SlidesStage text={text ?? ''} />; break;
    case 'reader': body = <ReaderStage text={text ?? ''} format={file.type === 'document' ? 'paper' : file.ext === 'md' ? 'markdown' : 'plain'} />; break;
    case 'strings': body = bytes ? <StringsStage blob={bytes} /> : null; break;
    case 'table': body = isXlsx && sheet ? <SheetStage rows={sheet} note="Only the first sheet of the workbook is shown." /> : <CsvSheet text={text ?? ''} />; break;
    case 'entries': body = <EntriesStage listing={listing} expected={file.ext === 'zip' ? info?.entries : undefined} />; break;
    case 'hex': body = bytes ? <HexStage blob={bytes} /> : null; break;
    default: body = <FileCard file={file} info={info} note={present ? undefined : 'This file isn’t in this browser any more. Programs that were shared or imported don’t carry their files, so drop it on its Files node again.'} />;
  }

  return (
    <div className="pw-file">
      <div className="pw-bar">
        <span className="pw-name" title={file.name}>{file.name}</span>
        <span className="pw-meta">{meta}</span>
        <span className="pw-spacer" />
        {modes.length > 1 && (
          <div className="tabs pw-tabs" role="tablist" aria-label={tr('How to show the file')}>
            {modes.map((m) => <button key={m} type="button" role="tab" aria-selected={m === mode} className={m === mode ? 'on' : ''} onClick={() => setMode(m)}>{tr(modeLabel(m, file))}</button>)}
          </div>
        )}
        {blob.blob && <button type="button" className="btn sm" onClick={() => saveBlob(blob.blob!, file.name)}><Icon name="save" size={13} />{tr('Download')}</button>}
      </div>
      {mismatch && mode === 'view' && file.type !== 'pdf' && (
        <p className="callout warn"><Icon name="alert" size={14} />{tr('The extension says {a}, but the content is {b}.', { a: '.' + file.ext.toUpperCase(), b: mismatch })}</p>
      )}
      <div className="pw-stage">{body}</div>
    </div>
  );
}

// ---- the window ----------------------------------------------------------------------------------------------------------------

function NumberStage({ text, fontSize }: { text: string; fontSize?: number }) {
  const fs = fontSize && fontSize > 0 ? { fontSize } : undefined; // the Font size setting
  if (text.length <= 20) return <div className="pw-number" style={fs} aria-live="polite">{text}</div>;
  const digits = text.replace(/[^0-9]/g, '').length;
  const cls = text.length > 120 ? 'pw-number huge' : 'pw-number long';
  return (
    <div className="pw-col">
      <div className="pw-bar">
        <span className="pw-meta">{tr('{n} digits', { n: digits.toLocaleString('en-US') })}</span>
        <span className="pw-spacer" />
        <button type="button" className="btn sm" onClick={() => copy(text)}><Icon name="copy" size={13} />{tr('Copy')}</button>
        <button type="button" className="btn sm" onClick={() => saveBlob(new Blob([text], { type: 'text/plain;charset=utf-8' }), 'number.txt')}><Icon name="save" size={13} />{tr('Download')}</button>
      </div>
      <div className={cls} style={fs} tabIndex={0} aria-live="polite">{text}</div>
    </div>
  );
}

function Stage({ v, running }: { v: View | undefined; running: boolean }) {
  if (!v || !v.kind || v.kind === 'empty') {
    return <div className="pw-empty"><p>{running ? tr('Nothing has arrived at this Projector yet.') : tr('Press Run to see what this Projector receives.')}</p></div>;
  }
  switch (v.kind) {
    case 'number': return <NumberStage text={String(v.text)} fontSize={Number(v.fontSize)} />;
    case 'text': return <TextStage text={String(v.text ?? '')} cut={!!v.cut} name="projector" fontSize={Number(v.fontSize)} />;
    case 'data': return <TextStage text={String(v.text ?? '')} cut={!!v.cut} name="projector" label="JSON" fontSize={Number(v.fontSize)} />;
    case 'image': return <div className="pw-img"><ImageCanvas img={v.image} /></div>;
    case 'plot': return <div className="pw-plot"><EquationPlot plot={v.plot as Plot} detail /></div>;
    case 'nes': return <div className="pw-nes" data-i18n-exempt="math">{(v.rows as Row[]).map((r, i) => <NesView key={i} row={r} size={Number(v.fontSize) > 0 ? Number(v.fontSize) : 28} />)}</div>;
    case 'music': return <MusicStage item={v.item as MusicItem} />;
    case 'video': return <VideoStage item={v.item as VideoItem} />;
    case 'file': return <FileStage v={v} />;
  }
  return null;
}

export function ProjectorWindow({ onClose }: { onClose: () => void }) {
  const arg = useStore((s) => s.ui.arg) as string | ProjectorArg | undefined;
  const rid = typeof arg === 'string' ? arg : '';
  useNodeVer(rid);
  const running = useStore((s) => s.run) !== 'stopped';
  const given = useMemo(() => (arg && typeof arg === 'object' ? projectView(arg.value) : undefined), [arg]);
  const v = typeof arg === 'string' ? (engine.nodes.get(arg)?.viewData as View | undefined) : given;
  const title = typeof arg === 'object' && arg?.title ? arg.title : tr('Projector');
  const fullscreen = () => {
    const el = document.querySelector<HTMLElement>('.modal.full');
    if (document.fullscreenElement) void document.exitFullscreen();
    else void el?.requestFullscreen?.().catch(() => toast(tr('This browser wouldn’t go full screen.'), 'info'));
  };
  return (
    <Modal title={title} onClose={onClose} full label={tr('Projector, full size')}
      actions={<button type="button" className="icon-btn" aria-label={tr('Toggle full screen')} title={tr('Toggle full screen')} onClick={fullscreen}><Icon name="fit" size={16} /></button>}>
      <Stage v={v} running={running} />
    </Modal>
  );
}
