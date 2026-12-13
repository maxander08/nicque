import { tr } from './i18n';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { bridge, useStore } from './state/store';
import { autosave, projects } from './state/storage';
import { saveToBrowser } from './state/actions';
import { pause, play, stepOnce, stop } from './runtime/session';
import { applyMotionPreference } from './ui/motion';
import { Canvas } from './ui/Canvas';
import { Library } from './ui/Library';
import { Inspector } from './ui/Inspector';
import { Minimap, StatusBar, Toolbar } from './ui/Chrome';
import { Dialogs, Toasts } from './ui/Dialogs';
import { TitleTips } from './ui/TitleTips';
import { VariableAssist } from './ui/VariableAssist';
import { syncDeclared } from './core/globals';
import { Gosling } from './gosling/Gosling';
import { useGosling } from './gosling/store';
import { Welcome } from './ui/welcome/Welcome';
import { enterWorkspace, goHome, isHome, useHome } from './ui/welcome/home';
import { Grabber } from './ui/Grabber';
import { clampPanel } from './ui/panels';
import { useIsMobile } from '@/hooks/use-mobile';

/** Both docked panels use the same Grabber and the same limits (ui/panels.ts). */
function PanelGrabber({ side }: { side: 'left' | 'right' }) {
  const setUi = useStore((s) => s.setUi);
  const ui = useStore((s) => s.ui);
  const mobile = useIsMobile();
  const open = side === 'left' ? ui.lib : ui.insp;
  const width = side === 'left' ? ui.libW : ui.inspW;
  const other = side === 'left' ? (ui.insp ? ui.inspW : 0) : (ui.lib ? ui.libW : 0);
  const wKey = side === 'left' ? 'libW' : 'inspW';
  const oKey = side === 'left' ? 'lib' : 'insp';
  // One persistent element per panel: it rides the panel's inner edge while open and sits on the window edge while hidden,
  // so a drag that shows the panel carries on uninterrupted (a remount would drop the pointer capture).
  return (
    <div className="grabber-rail" data-side={side} style={{ ['--w' as string]: `${width}px`, ...(open ? {} : { ['--w' as string]: '0px' }) }}>
    <Grabber
      side={side} open={open} width={width} otherWidth={mobile ? 0 : other} resizable={!mobile}
      label={tr(side === 'left' ? 'Resize library' : 'Resize inspector')}
      onWidth={(w) => setUi({ [wKey]: w } as any)}
      onOpen={(v) => setUi({ [oKey]: v } as any)}
    />
    </div>
  );
}

export default function App() {
  const project = useStore((s) => s.project);
  const ui = useStore((s) => s.ui);
  const settings = useStore((s) => s.settings);
  const home = useHome();
  // Opening, importing or creating a program from the welcome page (or an example) enters the workspace.
  const pid = useRef(project.id);
  useEffect(() => { if (pid.current !== project.id) { pid.current = project.id; enterWorkspace(); } }, [project.id]);
  // Variables are global: the names defined in the program are known before any setting below is drawn.
  useMemo(() => syncDeclared(project.graph), [project.graph]);

  // motion preference
  useEffect(() => {
    applyMotionPreference(settings.motion);
    const mq = matchMedia('(prefers-reduced-motion: reduce)');
    const h = () => applyMotionPreference(useStore.getState().settings.motion);
    mq.addEventListener?.('change', h);
    return () => mq.removeEventListener?.('change', h);
  }, [settings.motion]);

  // autosave (debounced)
  const timer = useRef(0);
  useEffect(() => {
    useStore.setState({ saveState: useStore.getState().saveState === 'unavailable' ? 'unavailable' : 'unsaved' });
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      const ok = autosave.write(useStore.getState().project);
      useStore.setState({ saveState: ok ? 'saved' : 'unavailable' });
    }, 600);
    return () => window.clearTimeout(timer.current);
  }, [project.graph, project.compounds, project.name, project.description, project.author]);

  const onKey = useCallback((e: KeyboardEvent) => {
    const t = e.target as HTMLElement;
    const typing = !!t.closest('input,textarea,select,[contenteditable="true"]');
    const st = useStore.getState();
    if (st.ui.dialog || isHome()) return;
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 'z') { if (typing) return; e.preventDefault(); e.shiftKey ? st.redo() : st.undo(); return; }
    if (mod && e.key.toLowerCase() === 'y') { if (typing) return; e.preventDefault(); st.redo(); return; }
    if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); saveToBrowser(); return; }
    if (mod && e.key.toLowerCase() === 'j') { e.preventDefault(); useGosling.getState().toggle(); return; }
    if (typing) return;
    if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); st.duplicateSelection(); return; }
    if (mod && e.key.toLowerCase() === 'a') { e.preventDefault(); st.select(Object.keys(st.project.graph.nodes)); return; }
    if (mod && e.key.toLowerCase() === 'g') { e.preventDefault(); if (st.selection.length) st.openDialog('group'); return; }
    if (mod) return;
    if (e.key === ' ' && t.tagName !== 'BUTTON') { e.preventDefault(); st.run === 'running' ? pause() : play(); }
    else if (e.key === '.') stepOnce();
    else if (e.key === 'Escape') { if (st.selection.length || st.selEdge) st.select([]); else if (st.run !== 'stopped') stop(); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { if (st.selection.length || st.selEdge) { e.preventDefault(); st.removeSelection(); } }
    else if (e.key === 'F') bridge.focus?.(st.selection);
    else if (e.key === 'f') bridge.fit?.();
  }, []);
  useEffect(() => {
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onKey]);

  // Panels keep their limits when the window is resized: the workspace between them never drops below its minimum width.
  useEffect(() => {
    const fit = () => {
      if (window.innerWidth < 768) return; // overlay sheets on phones keep their own width
      const { ui: u, setUi } = useStore.getState();
      const l = clampPanel('left', u.libW, window.innerWidth, u.insp ? u.inspW : 0);
      const r = clampPanel('right', u.inspW, window.innerWidth, u.lib ? l : 0);
      if (l !== u.libW || r !== u.inspW) setUi({ libW: l, inspW: r });
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);

  // expose for automated browser tests
  useEffect(() => { (window as any).__ns = { useStore, enterWorkspace, goHome, projects }; }, []);

  return (
    <div className="app">
      {home ? <Welcome /> : (
        <>
          <Toolbar />
          <div className="main">
            {ui.lib && (
              <div className="side left" style={{ width: ui.libW }}>
                <Library />
              </div>
            )}
            <main className="stage">
              <Canvas main graph={project.graph} compounds={project.compounds} />
              {settings.minimap && <Minimap graph={project.graph} compounds={project.compounds} />}
            </main>
            {ui.insp && (
              <div className="side right" style={{ width: ui.inspW }}>
                <Inspector />
              </div>
            )}
            <PanelGrabber side="left" />
            <PanelGrabber side="right" />
          </div>
          <StatusBar />
          <Gosling />
        </>
      )}
      <Dialogs />
      <Toasts />
      <TitleTips />
      <VariableAssist />
    </div>
  );
}
