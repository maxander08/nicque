// Welcome page + program manager. Every control here calls a real existing operation (store / storage / actions):
// new, open, continue, rename, export, delete (with confirmation), import, examples, language. Nothing is mocked.
import { useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, FolderOpen, LayoutGrid, Pencil, Plus, Search, Trash2, ArrowRight, Upload } from 'lucide-react';
import { GButton, GIconButton as _unused, Tip } from '../glass/kit';
import { Input } from '@/components/ui/input';
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { LANGS, tr, type Lang } from '../../i18n';
import { useStore } from '../../state/store';
import { projects, storageAvailable, type SavedInfo } from '../../state/storage';
import { backupCurrent, download, fileSlug, importFile, openWithBackup } from '../../state/actions';
import { serializeProject } from '../../core/project';
import { getDef, nodeDims } from '../../core/registry';
import { FAMILY_VAR } from '../NodeView';
import { enterWorkspace } from './home';
import './welcome.css';

void _unused;
const PAGE = 4;

const Google = () => <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="currentColor"><path d="M12.48 10.92v3.28h7.84c-.24 1.84-.853 3.187-1.787 4.133-1.147 1.147-2.933 2.4-6.053 2.4-4.827 0-8.6-3.893-8.6-8.72s3.773-8.72 8.6-8.72c2.6 0 4.507 1.027 5.907 2.347l2.307-2.307C18.747 1.44 16.133 0 12.48 0 5.867 0 .307 5.387.307 12s5.56 12 12.173 12c3.573 0 6.267-1.173 8.373-3.36 2.16-2.16 2.84-5.213 2.84-7.667 0-.76-.053-1.467-.173-2.053H12.48z" /></svg>;
const GitHub = () => <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="currentColor"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8z" /></svg>;

export function Logo({ size = 28 }: { size?: number }) {
  // The Nicque logo, unchanged.
  return <svg className="logo" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="3.5" width="19" height="17" rx="5" fill="none" stroke="#2fd9cf" strokeWidth="1.5" /><circle cx="8.5" cy="12" r="1.7" fill="#ff2a2a" /><path d="M11 12h4.5M15.5 12v4" stroke="#fff" strokeWidth="1.4" fill="none" /></svg>;
}

/** Thumbnail of a program: its modules as outlined boxes in their own family colours (same drawing rule as the overview map). */
function Preview({ graph }: { graph: { nodes: Record<string, any> } }) {
  const rects = useMemo(() => {
    const r: { x: number; y: number; w: number; h: number; c: string }[] = [];
    for (const n of Object.values(graph.nodes)) {
      const d = n.type === 'compound' ? undefined : getDef(n.type, undefined, n.params);
      if (!d) continue;
      const s = nodeDims(n, d);
      r.push({ x: n.x, y: n.y, w: s.w, h: s.h, c: FAMILY_VAR[d.family] });
    }
    return r;
  }, [graph]);
  if (!rects.length) return <div className="wl-preview wl-preview-empty" aria-hidden="true" />;
  const x0 = Math.min(...rects.map((r) => r.x)), y0 = Math.min(...rects.map((r) => r.y));
  const x1 = Math.max(...rects.map((r) => r.x + r.w)), y1 = Math.max(...rects.map((r) => r.y + r.h));
  const pad = 24;
  return (
    <div className="wl-preview" aria-hidden="true">
      <svg viewBox={`${x0 - pad} ${y0 - pad} ${x1 - x0 + 2 * pad} ${y1 - y0 + 2 * pad}`} preserveAspectRatio="xMidYMid meet">
        {rects.map((r, i) => <rect key={i} x={r.x} y={r.y} width={r.w} height={r.h} rx={10} fill="none" stroke={r.c} strokeWidth={2.5} opacity={0.9} />)}
      </svg>
    </div>
  );
}

function LangTabs() {
  const lang = useStore((s) => s.settings.language);
  const setLanguage = useStore((s) => s.setLanguage);
  return (
    <Tabs value={lang} onValueChange={(v) => setLanguage(v as Lang)}>
      <TabsList aria-label={tr('Language')} className="wl-langs">
        {LANGS.map((l) => <TabsTrigger key={l.code} value={l.code} lang={l.tag} aria-label={l.native} title={l.native}>{l.mark}</TabsTrigger>)}
      </TabsList>
    </Tabs>
  );
}

function AccountDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent showMaximizeButton={false}>
        <DialogHeader><DialogTitle>{tr('Sign in')}</DialogTitle></DialogHeader>
        <DialogBody>
          <div className="wl-account">
            <Button variant="secondary" disabled aria-describedby="wl-acct-note"><Google />{tr('Continue with Google')}</Button>
            <Button variant="secondary" disabled aria-describedby="wl-acct-note"><GitHub />{tr('Continue with GitHub')}</Button>
            <p id="wl-acct-note" className="wl-note">{tr('Accounts aren’t available in this build. Your programs are stored in this browser, and you can export them as files at any time.')}</p>
          </div>
        </DialogBody>
        <DialogFooter><GButton variant="default" onClick={onClose}>{tr('Close')}</GButton></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RenameDialog({ item, onClose, onDone }: { item: SavedInfo | null; onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState(item?.name ?? '');
  const ok = name.trim().length > 0 && name.trim().length <= 80;
  const save = () => {
    if (!item || !ok) return;
    const p = projects.load(item.id);
    if (!p) { useStore.getState().toast(tr('That saved program is damaged, so it couldn’t be opened.'), 'error'); onClose(); return; }
    const done = projects.save({ ...p, name: name.trim() });
    useStore.getState().toast(done ? tr('Renamed to “{name}”.', { name: name.trim() }) : tr('Browser storage is unavailable or full. Use Export to download the program instead.'), done ? 'ok' : 'error');
    onDone(); onClose();
  };
  return (
    <Dialog open={!!item} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent showMaximizeButton={false}>
        <DialogHeader><DialogTitle>{tr('Rename program')}</DialogTitle></DialogHeader>
        <DialogBody>
          <label className="wl-label" htmlFor="wl-rename">{tr('Name')}</label>
          <Input id="wl-rename" autoFocus value={name} maxLength={80} aria-invalid={!ok} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') save(); }} />
          {!ok && <p className="wl-error" role="alert">{tr('Give the program a name.')}</p>}
        </DialogBody>
        <DialogFooter>
          <GButton variant="secondary" onClick={onClose}>{tr('Cancel')}</GButton>
          <GButton variant="default" disabled={!ok} onClick={save}>{tr('Rename')}</GButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function Welcome() {
  useStore((s) => s.settings.language);
  const st = useStore.getState();
  const project = useStore((s) => s.project);
  const saveState = useStore((s) => s.saveState);
  const [list, setList] = useState<SavedInfo[]>(() => projects.list());
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<'recent' | 'name'>('recent');
  const [page, setPage] = useState(0);
  const [rename, setRename] = useState<SavedInfo | null>(null);
  const [account, setAccount] = useState(false);
  const [importing, setImporting] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const refresh = () => setList(projects.list());

  const shown = useMemo(() => {
    const f = list.filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase()));
    return sort === 'name' ? [...f].sort((a, b) => a.name.localeCompare(b.name)) : f;
  }, [list, q, sort]);
  const pages = Math.max(1, Math.ceil(shown.length / PAGE));
  const cur = Math.min(page, pages - 1);
  const rows = shown.slice(cur * PAGE, cur * PAGE + PAGE);
  const nodes = Object.keys(project.graph.nodes).length, links = Object.keys(project.graph.edges).length;
  const fmt = (t: number) => (t ? new Date(t).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '—');

  const startNew = () => { backupCurrent(); st.newBlank(); enterWorkspace(); };
  const openSaved = (p: SavedInfo) => {
    const pr = projects.load(p.id);
    if (!pr) { st.toast(tr('That saved program is damaged, so it couldn’t be opened.'), 'error'); return; }
    openWithBackup(pr, tr('Opened “{name}”.', { name: pr.name }));
    enterWorkspace();
  };
  const exportSaved = (p: SavedInfo) => {
    const pr = projects.load(p.id);
    if (!pr) { st.toast(tr('That saved program is damaged, so it couldn’t be opened.'), 'error'); return; }
    download(`${fileSlug(pr.name)}.json`, serializeProject(pr));
  };
  const del = (p: SavedInfo) => st.confirm({
    title: tr('Delete “{name}”?', { name: p.name }), body: tr('This removes the saved copy from this browser. It can’t be undone.'), confirm: tr('Delete'), danger: true,
    onConfirm: () => { projects.remove(p.id); refresh(); st.toast(tr('Deleted “{name}”.', { name: p.name }), 'ok'); },
  });
  const onImport = async (f?: File) => {
    if (!f || importing) return; // a second pick while one is being read is ignored
    setImporting(true);
    try { if (await importFile(f)) enterWorkspace(); } finally { setImporting(false); refresh(); }
  };

  return (
    <div className="wl" data-screen="welcome">
      <header className="wl-bar">
        <div className="wl-brand"><Logo /><span className="wordmark" aria-label="Nicque">Nic<i>que</i></span></div>
        <div className="wl-bar-end">
          <LangTabs />
          <GButton variant="secondary" size="sm" onClick={() => setAccount(true)}>{tr('Sign in')}</GButton>
        </div>
      </header>

      <main className="wl-main">
        <section className="wl-hero" aria-labelledby="wl-h1">
          <div className="wl-copy">
            <p className="wl-eyebrow">{tr('Visual programming environment')}</p>
            <h1 id="wl-h1">{tr('Wire ideas into living programs.')}</h1>
            <p className="wl-lead">{tr('Connect sensors, nuclei and behaviors on a canvas, press Run, and watch the signals travel. Every number keeps its exact digits.')}</p>
            <div className="wl-cta">
              <GButton variant="default" size="lg" onClick={startNew}><Plus />{tr('New program')}</GButton>
              <GButton variant="secondary" size="lg" onClick={() => st.openDialog('templates')}><LayoutGrid />{tr('Example programs')}</GButton>
            </div>
            <p className="wl-privacy">{tr('Everything stays on this device. No account, no upload.')}</p>
          </div>

          <aside className="wl-continue" aria-label={tr('Continue where you left off')}>
            <p className="wl-eyebrow">{tr('Continue where you left off')}</p>
            <Preview graph={project.graph} />
            <div className="wl-continue-foot">
              <div className="wl-continue-meta">
                <h2 title={project.name}>{project.name}</h2>
                <p>{tr('{n} modules · {m} links', { n: nodes, m: links })} · {saveState === 'saved' ? tr('Autosaved') : saveState === 'unsaved' ? tr('Saving…') : tr('Storage isn’t available. Export to keep your work.')}</p>
              </div>
              <GButton variant="default" onClick={enterWorkspace}>{tr('Open')}<ArrowRight /></GButton>
            </div>
          </aside>
        </section>

        <section className="wl-saved" aria-labelledby="wl-h2">
          <div className="wl-saved-head">
            <h2 id="wl-h2">{tr('Saved programs')}</h2>
            <div className="wl-tools">
              <label className="wl-search">
                <Search aria-hidden="true" />
                <input type="search" value={q} placeholder={tr('Search saved programs')} aria-label={tr('Search saved programs')} onChange={(e) => { setQ(e.target.value); setPage(0); }} />
              </label>
              <Tabs value={sort} onValueChange={(v) => { setSort(v as 'recent' | 'name'); setPage(0); }}>
                <TabsList aria-label={tr('Sort')}>
                  <TabsTrigger value="recent">{tr('Recent')}</TabsTrigger>
                  <TabsTrigger value="name">{tr('Name')}</TabsTrigger>
                </TabsList>
              </Tabs>
              <GButton variant="secondary" disabled={importing} aria-busy={importing} onClick={() => file.current?.click()}><Upload />{importing ? tr('Importing…') : tr('Import')}</GButton>
              <input ref={file} type="file" accept=".json,.txt,application/json,text/plain" hidden onChange={(e) => { void onImport(e.target.files?.[0]); e.target.value = ''; }} />
            </div>
          </div>

          {!storageAvailable() && <p className="wl-warn" role="status">{tr('Browser storage isn’t available here (you may be in private mode, or file access is restricted). Use Export and Import files instead.')}</p>}

          {list.length === 0 ? (
            <div className="wl-empty"><FolderOpen aria-hidden="true" /><p>{tr('Nothing saved yet. Press Ctrl/⌘+S inside a workspace to keep a copy here.')}</p></div>
          ) : rows.length === 0 ? (
            <div className="wl-empty"><Search aria-hidden="true" /><p>{tr('No saved program matches “{q}”.', { q })}</p></div>
          ) : (
            <ol className="wl-list" start={cur * PAGE + 1}>
              {rows.map((p, i) => (
                <li key={p.id} className="wl-row">
                  <span className="wl-num" aria-hidden="true">{String(cur * PAGE + i + 1).padStart(2, '0')}</span>
                  <button type="button" className="wl-open" onClick={() => openSaved(p)}>
                    <b>{p.name}</b>
                    <span>{tr('{n} modules · {date}', { n: p.nodes, date: fmt(p.modified) })}</span>
                  </button>
                  <div className="wl-actions">
                    <Tip label={tr('Rename')}><GButton variant="ghost" size="icon" aria-label={tr('Rename {name}', { name: p.name })} onClick={() => setRename(p)}><Pencil /></GButton></Tip>
                    <Tip label={tr('Export program file')}><GButton variant="ghost" size="icon" aria-label={tr('Export {name}', { name: p.name })} onClick={() => exportSaved(p)}><Download /></GButton></Tip>
                    <span className="wl-gap" aria-hidden="true" />
                    <Tip label={tr('Delete')}><GButton variant="destructive" size="icon" aria-label={tr('Delete saved program {name}', { name: p.name })} onClick={() => del(p)}><Trash2 /></GButton></Tip>
                  </div>
                </li>
              ))}
            </ol>
          )}

          {pages > 1 && (
            <nav className="wl-pager" aria-label={tr('Pagination')}>
              <GButton variant="secondary" size="icon" aria-label={tr('Previous page')} disabled={cur === 0} onClick={() => setPage(cur - 1)}><ChevronLeft /></GButton>
              <span className="wl-pagenum" aria-live="polite">{tr('Page {n} of {m}', { n: cur + 1, m: pages })}</span>
              <GButton variant="secondary" size="icon" aria-label={tr('Next page')} disabled={cur >= pages - 1} onClick={() => setPage(cur + 1)}><ChevronRight /></GButton>
            </nav>
          )}
        </section>
      </main>

      <AccountDialog open={account} onClose={() => setAccount(false)} />
      <RenameDialog key={rename?.id ?? 'none'} item={rename} onClose={() => setRename(null)} onDone={refresh} />
    </div>
  );
}
