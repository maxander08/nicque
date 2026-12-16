import { Fragment, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactElement } from 'react';
import type { CompoundDef, Edge, ModuleDef, NodeInst, ParamDef } from '../core/types';
import { SETTING_PREFIX, getDef, isThirdParty, nodeTitle, paramDefsOf, portList } from '../core/registry';
import { packageById } from '../core/packages';
import { checkConnection } from '../core/graph';
import { REF_KEY, acceptsRefs, keepOf, mentionsVar, refsOf, replaceRefs } from '../core/globals';
import { describe, fmtNum } from '../core/util';
import { fromNumber, packDec, toPlain, type Dec } from '../core/decimal';
import { add, cmp, fromInt, mul, toDec } from '../core/decmath';
import { cityLabel, findCity, fmtOffset, readClock } from '../core/worldclock';
import { formatBase, formatDuration, fromBaseUnit, parseDuration, round6, toBaseUnit, unitWord, type TimeBase } from '../core/duration';
import { engine, getDiagnostics, useDiagVersion, useNodeVer } from '../runtime/session';
import { getSensorState, sensorVersion, subscribeSensors } from '../runtime/sensors';
import { audio, notificationState, requestNotifications, vibrationSupported } from '../runtime/outputs';
import { bridge, useStore } from '../state/store';
import { Icon } from './icons';
import { FAMILY_VAR } from './NodeView';
import { FileInspector } from './FilePanel';
import { ThirdPartyPanel } from './ThirdParty';
import { PROVIDER_BY_TYPE, isThirdPartyType } from '../core/thirdparty';
import { Checkbox, Combo, FilePick, RadioGroup, Select, Slider, Stepper } from './controls';
import { ExactValuePanel, FileConverterPanel, ProjectorPanel, UnitConverterPanel } from './ActorPanel';
import { CalculusPanel } from './EnginePanel';
import { NesParam } from './NesParam';
import { LinAlgPanel, LinAlgResult } from './LinAlgPanel';
import { NesKeyboard, TIME_TAB } from '../nes/NesUI';
import { FILE_KIND_BY_TYPE } from '../core/files';
import { getLang, tr, trFace } from '../i18n';
import { catTag } from '../core/lexicon';

type VarAttrs = Record<string, string>;

function NumberField({ id, p, value, onChange, refs = [], vattr }: { id?: string; p: Extract<ParamDef, { kind: 'number' }>; value: unknown; onChange: (v: number | string) => void; /** the variables referenced in this setting */ refs?: readonly string[]; vattr?: VarAttrs }) {
  const shown = (v: unknown) => (typeof v === 'string' ? v : String(v));
  const [text, setText] = useState(shown(value));
  // What is being typed (0.10, 1e3) stays while it still means the value; only a change from outside replaces it.
  useEffect(() => setText((cur) => { const x = toDec(cur), y = toDec(value); return x && y && cmp(x, y) === 0 ? cur : shown(value); }), [value]);
  const num = Number(value);
  // The slider covers the setting's own span (a setting without an upper limit can still be typed beyond it).
  const span = sliderSpan(p);
  // A setting that is “exact” keeps every digit typed into it: a number a double holds stays a number, a longer one is kept as its digits.
  const pack = (d: Dec): number | string => { const k = packDec(d); return typeof k === 'number' ? k : toPlain(k); };
  const clampDec = (d: Dec): Dec => { const lo = Number.isFinite(p.min) ? fromNumber(p.min) : null, hi = Number.isFinite(p.max) ? fromNumber(p.max) : null; return lo && cmp(d, lo) < 0 ? lo : hi && cmp(d, hi) > 0 ? hi : d; };
  const commit = (t: string) => {
    setText(t);
    if (t.trim() === '') return;
    // A referenced variable (or an expression of them) is kept as typed and filled in while the program runs.
    if (mentionsVar(t, refs, keepOf(p))) { onChange(t); return; }
    if (p.exact) { const d = toDec(t); if (d) onChange(pack(clampDec(d))); return; }
    const n = Number(t);
    if (Number.isFinite(n)) onChange(Math.min(p.max, Math.max(p.min, n)));
  };
  const nudge = (dir: number, big: boolean) => {
    if (p.exact) {
      const cur = toDec(value) ?? fromNumber(0);
      onChange(pack(clampDec(add(cur, mul(fromNumber(p.step), fromInt(dir * (big ? 10 : 1)))))));
    } else onChange(Math.min(p.max, Math.max(p.min, Math.round((num + dir * p.step * (big ? 10 : 1)) / p.step) * p.step)));
  };
  return (
    <div className="num-field">
      {span && <Slider min={span[0]} max={span[1]} step={p.step} value={Number.isFinite(num) ? num : p.default} label={p.label} onChange={onChange} />}
      <div className="num-box">
        <input id={id} type="text" inputMode="decimal" value={text} {...vattr} aria-label={tr('{label} value', { label: p.label })} onChange={(e) => commit(e.target.value)} onBlur={() => setText(shown(value))}
          onKeyDown={(e) => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); nudge(e.key === 'ArrowUp' ? 1 : -1, e.shiftKey); } }} />
        {p.unit && <span className="unit">{p.unit}</span>}
        <Stepper label={p.label} onStep={nudge} canDec={!(num <= p.min)} canInc={!(num >= p.max)} />
      </div>
    </div>
  );
}

type NumberDef = Extract<ParamDef, { kind: 'number' }>;

/** The stretch a slider covers: the setting's own span when it has no limit of its own, else its range, and none when that is too wide to slide over. */
function sliderSpan(p: NumberDef): [number, number] | null {
  const [lo, hi] = p.span ?? [p.min, p.max];
  return Number.isFinite(lo) && Number.isFinite(hi) && hi > lo && hi - lo <= 100000 ? [lo, hi] : null;
}

/** One end of a setting's range as the inspector writes it: ∞ and −∞ for an end that has no limit. */
const bound = (n: number, time?: TimeBase): string => (Number.isFinite(n) ? (time ? formatBase(n, time) : fmtNum(n)) : n < 0 ? '−∞' : '∞');

/** Quick adjustments offered under a time field, in the setting's own unit. */
const NUDGES: Record<TimeBase, number[]> = {
  s: [1, 10, 60, 600, 3600],
  ms: [10, 100, 1000, 10000, 60000],
};

/**
 * A time setting. It is typed the way people say it (2 h 40 min, 1h30m, 90 s, 1:30:00, 2.5 hours) and held as a plain
 * number in the setting's own unit, so everything that reads the setting keeps working.
 */
function DurationField({ id, p, base, value, onChange, refs = [], vattr }: { id?: string; p: NumberDef; base: TimeBase; value: unknown; onChange: (v: number) => void; refs?: readonly string[]; vattr?: VarAttrs }) {
  const lang = useStore((s) => s.settings.language);
  const prevLang = useRef(lang);
  const num = Number.isFinite(Number(value)) ? Number(value) : p.default;
  const varText = typeof value === 'string' && mentionsVar(value, refs, keepOf(p)) ? value : null;
  const show = (v: number) => formatBase(v, base);
  const [text, setText] = useState(() => show(num));
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  // What is being typed stays while it still means the value; a change from outside or a language switch reformats it.
  useEffect(() => {
    const langChanged = prevLang.current !== lang;
    prevLang.current = lang;
    if (varText !== null) { setText(varText); setError(''); setNote(''); return; }
    setText((cur) => {
      const r = parseDuration(cur, base);
      if (!langChanged && r.ok && Math.abs(toBaseUnit(r.seconds, base) - num) < 1e-9) return cur;
      if (langChanged && !r.ok) {
        setError(cur.trim() ? tr(r.error) : tr('Type a time, for example 2 h 40 min.'));
        setNote('');
        return cur;
      }
      if (langChanged) { setError(''); setNote(''); }
      return show(num);
    });
  }, [num, base, lang, varText]); // eslint-disable-line react-hooks/exhaustive-deps
  const clamp = (v: number) => Math.min(p.max, Math.max(p.min, v));
  const commit = (t: string) => {
    setText(t);
    if (t.trim() === '') { setError(tr('Type a time, for example 2 h 40 min.')); setNote(''); return; }
    if (mentionsVar(t, refs, keepOf(p))) { setError(''); setNote(''); onChange(t as unknown as number); return; }
    const r = parseDuration(t, base);
    if (!r.ok) { setError(tr(r.error)); setNote(''); return; }
    const raw = toBaseUnit(r.seconds, base);
    const v = clamp(raw);
    setError('');
    setNote(v !== raw ? tr('Held to the allowed {side}: {value}.', { side: raw < p.min ? tr('minimum') : tr('maximum'), value: show(v) }) : '');
    onChange(v);
  };
  const setExact = (v: number) => { const c = clamp(v); setError(''); setNote(''); setText(show(c)); onChange(c); };
  const step = (by: number) => setExact(round6(num + by));
  const span = sliderSpan(p);
  const nudges = NUDGES[base].filter((by) => by <= p.max);
  const seconds = fromBaseUnit(num, base);
  return (
    <div className="num-field dur-field">
      {span && <Slider min={span[0]} max={span[1]} step={p.step} value={num} label={p.label} valueText={formatBase(num, base)} onChange={setExact} />}
      <div className={`num-box ${error ? 'bad' : ''}`}>
        <input id={id} type="text" value={text} {...vattr} spellCheck={false} autoComplete="off" aria-invalid={!!error} aria-label={tr('{label} value', { label: p.label })}
          placeholder={tr('2 h 40 min, 90 s, 1:30:00')}
          onChange={(e) => commit(e.target.value)} onBlur={() => { setText(varText ?? show(num)); setError(''); setNote(''); }}
          onKeyDown={(e) => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); step((e.key === 'ArrowUp' ? 1 : -1) * p.step * (e.shiftKey ? 10 : 1)); } if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
      </div>
      {error
        ? <p className="dur-msg bad" role="alert">{error}</p>
        : <p className="dur-msg">{varText !== null ? tr('Uses a variable: its value is used while the program runs.') : note || <>= <b>{formatDuration(seconds)}</b> · {fmtNum(num)} {unitWord(base)}</>}</p>}
      <div className="dur-chips" role="group" aria-label={tr('Adjust {label}', { label: p.label })}>
        {nudges.map((by) => <button key={by} type="button" className="btn sm" disabled={num >= p.max} onMouseDown={(e) => e.preventDefault()} onClick={() => step(by)}>+{formatBase(by, base)}</button>)}
        <button type="button" className="btn sm" disabled={num <= p.min} onMouseDown={(e) => e.preventDefault()} onClick={() => setExact(Number.isFinite(p.min) ? p.min : 0)} title={tr('Set to zero (or the smallest allowed time)')}>{tr('Clear')}</button>
      </div>
    </div>
  );
}

function ParamRow({ p, value, onChange, onAction, onDisconnect, driven, companion, unbounded, nodeId, refs = [] }: { p: ParamDef; /** the module the setting belongs to (settings of a module can reference variables) */ nodeId?: string; /** the variables the user referenced in this setting */ refs?: readonly string[]; value: unknown; onChange: (v: unknown) => void; onAction?: (c: string) => void; onDisconnect?: () => void; driven?: boolean; companion?: unknown; /** The label of the infinity switch that is on for this limit: the number is not used while it is. */ unbounded?: string }) {
  const id = `f-${p.key}`;
  // A field that takes variables says which setting of which module it is, so the suggestions can attach a reference to it.
  const vattr: VarAttrs | undefined = nodeId && !driven && acceptsRefs(p) ? { 'data-var-key': p.key, 'data-var-node': nodeId } : undefined;
  let control: ReactElement;
  switch (p.kind) {
    case 'number': control = p.time ? <DurationField id={id} p={p} base={p.time} value={value} onChange={onChange} refs={refs} vattr={vattr} /> : <NumberField id={id} p={p} value={value} onChange={onChange} refs={refs} vattr={vattr} />; break;
    case 'select': control = p.options.length <= 3 && p.options.every((o) => [...o.label].length <= 14) ? (
      <RadioGroup id={id} name={`r-${p.key}`} label={p.label} value={String(value)} options={p.options} onChange={onChange} />
    ) : (
      <Select id={id} label={p.label} value={String(value)} options={p.options} onChange={onChange} />
    ); break;
    case 'bool': control = (
      <button id={id} role="switch" aria-checked={!!value} className={`toggle ${value ? 'on' : ''}`} onClick={() => onChange(!value)}><i /><span className="sr">{p.label}</span></button>
    ); break;
    case 'text': control = p.nesKey ? <NesParam p={p} value={value} companion={companion} onChange={onChange} check={p.nesMulti} vars={!!nodeId && !driven && acceptsRefs(p)} refs={refs} /> : p.multiline ? (
      <textarea id={id} rows={3} value={String(value ?? '')} {...vattr} maxLength={p.maxLength} placeholder={p.placeholder} spellCheck={false} data-var-skip={p.noSuggest ? '' : undefined} onChange={(e) => onChange(e.target.value)} />
    ) : (
      p.suggest
        ? <Combo id={id} value={String(value ?? '')} maxLength={p.maxLength} placeholder={p.placeholder} suggest={p.suggest} onChange={onChange} />
        : <input id={id} type="text" value={String(value ?? '')} {...vattr} maxLength={p.maxLength} placeholder={p.placeholder} spellCheck={false} autoComplete="off" data-var-skip={p.noSuggest ? '' : undefined} onChange={(e) => onChange(e.target.value)} />
    ); break;
    case 'action': control = <button className="btn" onClick={() => onAction?.(p.command)}>{p.label}</button>; break;
  }
  const meta = p.hideRange ? undefined : p.kind === 'number' && p.time ? tr('Range {min} to {max} · default {def}', { min: bound(p.min, p.time), max: bound(p.max, p.time), def: formatBase(p.default, p.time) }) : p.kind === 'number' ? tr('Range {min} to {max} · default {def}{unit}', { min: bound(p.min), max: bound(p.max), def: fmtNum(p.default), unit: p.unit ? ' ' + p.unit : '' }) : p.kind === 'select' ? tr('Default: {value}', { value: String(p.options.find((o) => o.value === p.default)?.label) }) : p.kind === 'bool' ? tr('Default: {value}', { value: p.default ? tr('on') : tr('off') }) : undefined;
  return (
    <div className={`field ${p.kind === 'bool' ? 'inline' : ''}`}>
      <label htmlFor={id}>{p.kind === 'action' ? tr("Action") : p.label}</label>
      {driven ? <fieldset className="driven" disabled>{control}</fieldset> : unbounded ? <fieldset className="driven is-unbounded" disabled>{control}</fieldset> : control}
      {unbounded && !driven && <div className="doc unbounded-note">{p.kind === 'number' && /min/i.test(p.key) ? '−∞' : '+∞'} · {tr('Not used while “{label}” is on.', { label: unbounded })}</div>}
      {driven && <div className="doc driven-note">
        <div>{tr("This setting is driven by the “{label}” pin, so the connected signal is in control. Disconnect the pin to edit it here.", { label: p.label })}</div>
        {onDisconnect && <button type="button" className="btn sm" aria-label={`${tr('Disconnect')} ${p.label}`} onClick={onDisconnect}>{tr("Disconnect")}</button>}
      </div>}
      <p className="doc">{p.doc}{meta && <span className="meta"> {meta}</span>}</p>
    </div>
  );
}

function ClockInfo({ city }: { city: string }) {
  const c = findCity(city);
  if (!c) return <p className="callout warn"><Icon name="alert" size={14} />{tr("“{city}” isn’t a known city yet. Start typing and pick one of the suggestions.", { city: city.trim() || '…' })}</p>;
  let off = '';
  try { off = fmtOffset(readClock(c.tz, Date.now(), false, false).offset); } catch { /* unknown zone */ }
  return <p className="doc"><b>{cityLabel(c, getLang())}</b> · {c.tz}{off ? tr(' · {off} now', { off }) : ''} · {tr("population")} {c.pop.toLocaleString('en-US')}</p>;
}

function Section({ title, children, open = true, right }: { title: string; children: React.ReactNode; open?: boolean; right?: React.ReactNode }) {
  const [o, setO] = useState(open);
  return (
    <section className="isec">
      <div className="isec-head"><button className="sec-toggle" aria-expanded={o} onClick={() => setO(!o)}><Icon name="chevron" size={12} /><span>{title}</span></button>{right}</div>
      {o && <div className="isec-body">{children}</div>}
    </section>
  );
}

function PortTable({ node, def }: { node: NodeInst; def: ModuleDef }) {
  const graph = useStore((s) => s.project.graph);
  const compounds = useStore((s) => s.project.compounds);
  const lang = useStore((s) => s.settings.language); // port labels come from language-specific definitions
  const rt = engine.nodes.get(node.id);
  const options = useMemo(() => {
    const o: { id: string; node: string; port: string; label: string; type: string }[] = [];
    for (const n of Object.values(graph.nodes)) {
      if (n.id === node.id) continue;
      const d = getDef(n.type, compounds, n.params);
      d?.outputs.forEach((p) => o.push({ id: `${n.id}|${p.id}`, node: n.id, port: p.id, type: p.type, label: `${nodeTitle(d, n.params)} (${n.id}) → ${p.label}` }));
    }
    return o;
  }, [graph.nodes, compounds, node.id, lang]);
  const st = useStore.getState();
  // Any value on any pin can be opened in the Display's full-size window.
  const viewBtn = (label: string, value: unknown) => (
    <button type="button" className="icon-btn sm view-btn" aria-label={tr('View “{label}” in the Display', { label })} title={tr('View in the Display')}
      onClick={() => st.openDialog('projector', { value, title: `${def.name} · ${label}` })}><Icon name="expand" size={12} /></button>
  );
  return (
    <div className="ports">
      {def.inputs.length === 0 && def.outputs.length === 0 && <p className="muted">{tr("This module has no ports.")}</p>}
      {def.inputs.map((p) => {
        const edge = Object.values(graph.edges).find((e) => e.to === node.id && e.toPort === p.id);
        const sig = rt?.inputs[p.id];
        const sel = edge ? `${edge.from}|${edge.fromPort}` : '';
        return (
          <div className="port-row" key={`i${p.id}`}>
            <div className="ph"><span className="pdir">{tr("IN")}</span><b>{p.label}</b><span className="ptype">{trFace(p.type)}{p.optional ? ' · ' + tr('optional') : ''}</span></div>
            <div className="pval">{sig ? <>{describe(sig.v)}<i> {tr("strength")} {sig.s.toFixed(2)}</i>{viewBtn(p.label, sig.v)}</> : <span className="muted">{edge ? tr('no signal yet') : p.optional ? tr("not connected (optional)") : tr("not connected (required)")}</span>}</div>
            <Select label={tr('Source for input {label}', { label: p.label })} value={sel}
              options={[{ value: '', label: tr("— not connected —") }, ...options.map((o) => { const chk = checkConnection(graph, o.node, o.port, node.id, p.id, compounds); return { value: o.id, label: o.label + (chk.ok ? '' : tr(' — incompatible ({from} → {to})', { from: trFace(o.type), to: trFace(p.type) })), disabled: !chk.ok }; })]}
              onChange={(v) => {
                if (!v) { if (edge) st.removeEdge(edge.id); return; }
                const [fn, fp] = v.split('|');
                st.edit((s) => {
                  const chk = checkConnection(s.graph, fn, fp, node.id, p.id, s.compounds);
                  if (!chk.ok) { st.toast(chk.reason ?? tr("Incompatible"), 'error'); return null; }
                  return null;
                });
                st.connectPorts(fn, fp, node.id, p.id);
              }} />
            <p className="doc">{p.doc}</p>
          </div>
        );
      })}
      {def.outputs.map((p) => {
        const sig = rt?.outputs[p.id];
        return (
          <div className="port-row" key={`o${p.id}`}>
            <div className="ph"><span className="pdir out">{tr("OUT")}</span><b>{p.label}</b><span className="ptype">{trFace(p.type)}</span></div>
            <div className="pval">{sig ? <>{describe(sig.v)}<i> {tr("strength")} {sig.s.toFixed(2)}</i>{viewBtn(p.label, sig.v)}</> : <span className="muted">{tr("no signal")}</span>}</div>
            <p className="doc">{p.doc}</p>
          </div>
        );
      })}
    </div>
  );
}

function useSensor(id: string) {
  useSyncExternalStore(subscribeSensors, sensorVersion);
  return getSensorState(id);
}

function OutputStatus({ def }: { def: ModuleDef }) {
  const [, force] = useState(0);
  if (def.type === 'audio') return <p className={`status-line ${audio.state === 'running' ? 'ok' : 'warn'}`}>{tr("Speaker:")} {audio.state === 'running' ? tr('unlocked and ready') : audio.state === 'locked' ? tr("locked until you press Run or Step (that’s a browser rule)") : tr("Web Audio isn’t available")}.</p>;
  if (def.type === 'haptic') return <p className={`status-line ${vibrationSupported() ? 'ok' : 'warn'}`}>{tr("Vibration:")} {vibrationSupported() ? tr('supported on this device') : tr('not supported on this device or browser')}.</p>;
  if (def.type === 'notify') {
    const s = notificationState();
    return (
      <div>
        <p className={`status-line ${s === 'granted' ? 'ok' : 'warn'}`}>{tr("Notifications:")} {s === 'granted' ? tr('permission granted') : s === 'denied' ? tr('blocked in browser settings') : s === 'unsupported' ? tr('not supported here') : tr('permission not yet requested')}.</p>
        {s === 'default' && <button className="btn" onClick={async () => { await requestNotifications(); force((x) => x + 1); }}>{tr("Request permission")}</button>}
      </div>
    );
  }
  return null;
}

function SensorStatus({ node, def }: { node: NodeInst; def: ModuleDef }) {
  const s = useSensor(node.id);
  const src = String(node.params.source ?? '');
  if (!['vision', 'hearing', 'motion', 'keys', 'device', 'touch'].includes(def.type)) return null;
  const sim = src === 'sim';
  const running = useStore((x) => x.run) !== 'stopped';
  let text: string, kind: string;
  if (def.type === 'touch') { text = tr("Manual input: press the pad inside the node."); kind = 'ok'; }
  else if (sim) { text = tr("Simulated source: always behaves the same way, and needs no hardware."); kind = 'ok'; }
  else if (!running) { text = tr("Not connected. Press Run to ask for access to the real device."); kind = 'warn'; }
  else if (s) { text = tr(s.message || s.state); kind = s.state === 'live' ? 'ok' : s.state === 'requesting' ? 'info' : 'err'; }
  else { text = tr("Starting…"); kind = 'info'; }
  return <p className={`status-line ${kind}`}><b>{tr("Input:")}</b> {tr(text)}</p>;
}

function VisionFile({ node }: { node: NodeInst }) {
  const st = useStore.getState();
  return (
    <div className="field">
      <label htmlFor="vfile">{tr("Image file")}</label>
      <FilePick id="vfile" accept="image/*" onFile={(f) => {
        const r = new FileReader();
        r.onload = () => {
          const im = new Image();
          im.onload = () => {
            const k = Math.min(1, 160 / Math.max(im.width, im.height));
            const cv = document.createElement('canvas');
            cv.width = Math.max(1, Math.round(im.width * k)); cv.height = Math.max(1, Math.round(im.height * k));
            cv.getContext('2d')!.drawImage(im, 0, 0, cv.width, cv.height);
            st.setNodeParams(node.id, { source: 'file', fileData: cv.toDataURL('image/jpeg', 0.8) });
            st.toast(tr("Image stored in the program (downscaled to 160 px)."), 'ok');
          };
          im.onerror = () => st.toast(tr("That file isn’t a readable image."), 'error');
          im.src = String(r.result);
        };
        r.readAsDataURL(f);
      }} />
      <p className="doc">{node.params.fileData ? tr("An image is stored in this program. Choose another to replace it.") : tr("Pick an image. It’s shrunk and kept inside the program, so it works offline.")}</p>
    </div>
  );
}

function DocBlock({ def, node }: { def: ModuleDef; node?: NodeInst }) {
  const pkg = node && (def.type === 'knowledge' || def.type === 'imagination') ? packageById(String(node.params.package)) : undefined;
  return (
    <div className="docs">
      <p>{def.doc.summary}</p>
      <h4>{tr("Runtime behavior")}</h4>
      <p>{def.doc.runtime}</p>
      {pkg && (
        <>
          <h4>{tr("Package:")} {pkg.name}</h4>
          <dl>
            <dt>{tr("Technique")}</dt><dd>{pkg.technique}</dd>
            <dt>{tr("Status")}</dt><dd>{pkg.status === 'available' ? tr("Available offline") : tr("Unavailable in this build")}</dd>
            <dt>{tr("Requirements")}</dt><dd>{pkg.requirements}</dd>
            <dt>{tr("Limitations")}</dt><dd>{pkg.limitations}</dd>
            <dt>{tr("Inputs")}</dt><dd>{pkg.inputs}</dd>
            <dt>{tr("Outputs")}</dt><dd>{pkg.outputs}</dd>
          </dl>
        </>
      )}
      {def.doc.errors && <><h4>{tr("Error conditions")}</h4><ul>{def.doc.errors.map((e) => <li key={e}>{e}</li>)}</ul></>}
      {def.doc.examples && <><h4>{tr("Examples")}</h4><ul>{def.doc.examples.map((e) => <li key={e}>{e}</li>)}</ul></>}
    </div>
  );
}

function CompoundPanel({ node, cdef }: { node: NodeInst; cdef: CompoundDef }) {
  const st = useStore.getState();
  const inLib = useStore((s) => !!s.userCompounds[cdef.id]);
  return (
    <Section title={tr("Compound")}>
      <div className="field"><label htmlFor="cname">{tr("Name")}</label><input id="cname" type="text" value={cdef.name} maxLength={60} onChange={(e) => st.updateCompound(cdef.id, (c) => ({ ...c, name: e.target.value }))} /></div>
      <div className="field"><label htmlFor="cdesc">{tr("Description")}</label><textarea id="cdesc" rows={2} value={cdef.description} maxLength={300} onChange={(e) => st.updateCompound(cdef.id, (c) => ({ ...c, description: e.target.value }))} /></div>
      <div className="btn-row">
        <button className="btn" onClick={() => st.openDialog('compound', { defId: cdef.id, nodeId: node.id })}><Icon name="open" size={14} />{tr("Open inner graph")}</button>
        <button className="btn" onClick={() => st.saveCompoundToLibrary(cdef.id)}><Icon name="save" size={14} />{inLib ? tr("Update library") : tr("Save to library")}</button>
      </div>
      <h4 className="mini">{tr("External ports")}</h4>
      {[...cdef.inputs.map((p) => ({ ...p, dir: 'in' as const })), ...cdef.outputs.map((p) => ({ ...p, dir: 'out' as const }))].map((p) => (
        <div className="field inline-edit" key={p.dir + p.id}>
          <span className={`pdir ${p.dir === 'out' ? 'out' : ''}`}>{p.dir === 'in' ? 'IN' : 'OUT'}</span>
          <input type="text" aria-label={tr(p.dir === 'in' ? 'Label of input {id}' : 'Label of output {id}', { id: p.id })} value={p.label} maxLength={40}
            onChange={(e) => st.updateCompound(cdef.id, (c) => ({ ...c, [p.dir === 'in' ? 'inputs' : 'outputs']: (p.dir === 'in' ? c.inputs : c.outputs).map((q) => (q.id === p.id ? { ...q, label: e.target.value } : q)) }))} />
          <span className="ptype">{trFace(p.type)}</span>
        </div>
      ))}
      <h4 className="mini">{tr("Exposed settings")}</h4>
      <p className="doc">{tr("Tick the inner settings you want to be adjustable on every copy of this compound.")}</p>
      {Object.values(cdef.graph.nodes).map((n) => {
        const d = getDef(n.type, undefined, n.params);
        if (!d) return null;
        const pds = paramDefsOf(d, n.params).filter((p) => p.kind !== 'action' && !p.hidden);
        if (!pds.length) return null;
        return (
          <details key={n.id} className="expose">
            <summary>{d.name} <span className="muted">({n.id})</span></summary>
            {pds.map((p) => {
              const ex = cdef.exposed.find((e) => e.nodeId === n.id && e.param === p.key);
              return (
                <Checkbox key={p.key} className="chk" checked={!!ex} onChange={(on) => st.updateCompound(cdef.id, (c) => ({ ...c, exposed: on ? [...c.exposed, { key: `${n.id}_${p.key}`, label: `${d.name} ${p.label}`, nodeId: n.id, param: p.key }] : c.exposed.filter((x) => !(x.nodeId === n.id && x.param === p.key)) }))}>{p.label}</Checkbox>
              );
            })}
          </details>
        );
      })}
    </Section>
  );
}

function NodePanel({ id }: { id: string }) {
  const node = useStore((s) => s.project.graph.nodes[id]);
  const compounds = useStore((s) => s.project.compounds);
  const graph = useStore((s) => s.project.graph);
  const parked = useStore((s) => s.settings.thirdParty === false && !!s.project.graph.nodes[id] && isThirdParty(s.project.graph.nodes[id].type));
  useNodeVer(id);
  useDiagVersion();
  const st = useStore.getState();
  if (!node) return null;
  const def = getDef(node.type, compounds, node.params);
  if (!def) return <p className="muted pad12">{tr("Unknown module type “{type}”.", { type: node.type })}</p>;
  const rt = engine.nodes.get(id);
  const defs = paramDefsOf(def, node.params).filter((p) => !p.hidden);
  const diag = getDiagnostics().filter((d) => d.nodeId === id);
  const cdef = node.type === 'compound' ? compounds[String(node.params.def)] : undefined;
  const missing = engine.missingInputs(id);
  const live = useStore.getState().run !== 'stopped';
  const settingEdges = Object.values(graph.edges).filter((e) => e.to === id && e.toPort.startsWith(SETTING_PREFIX));
  const settingEdge = (key: string) => settingEdges.find((e) => e.toPort === SETTING_PREFIX + key);
  return (
    <>
      <header className="ihead">
        <div className="ititle"><span className={`swatch f-${def.family}`} style={{ ['--c' as string]: FAMILY_VAR[def.family] }} /><h2 title={def.name}>{nodeTitle(def, node.params)}</h2></div>
        <div className="imeta"><span className="tag">{catTag(def.category)}</span><code title={tr("Module id")}>{node.id}</code></div>
        <div className="btn-row">
          <button className="btn sm" onClick={() => bridge.focus?.([id])}><Icon name="focus" size={13} />{tr("Focus")}</button>
          <button className="btn sm" onClick={() => st.duplicateSelection()}><Icon name="copy" size={13} />{tr("Duplicate")}</button>
          <button className="btn sm" onClick={() => st.toggleDisabled([id])} aria-pressed={!!node.disabled}><Icon name="power" size={13} />{node.disabled ? tr("Enable") : tr("Disable")}</button>
          <button className="btn sm danger" onClick={() => st.removeSelection()}><Icon name="trash" size={13} />{tr("Delete")}</button>
        </div>
      </header>
      {diag.length > 0 && <div className="callouts">{diag.map((d, i) => <p key={i} className={`callout ${d.level}`}><Icon name="alert" size={14} />{tr(d.message)}</p>)}</div>}
      {live && missing.length > 0 && !node.disabled && <p className="callout info"><Icon name="alert" size={14} />{tr(missing.length > 1 ? "Waiting for required inputs: {list}. The module stays idle until they get a signal." : "Waiting for a required input: {list}. The module stays idle until it gets a signal.", { list: missing.join(', ') })}</p>}
      {node.disabled && <p className="callout info"><Icon name="alert" size={14} />{tr("Disabled: this module doesn’t run and sends nothing.")}</p>}
      {parked && !node.disabled && <p className="callout info"><Icon name="alert" size={14} />{tr("Connected services are turned off in Settings, so this module doesn’t run and sends nothing.")}</p>}
      <SensorStatus node={node} def={def} />
      <OutputStatus def={def} />
      {rt && rt.evals > 0 && <p className="runline">{tr("Evaluated")} {rt.evals}×{rt.lastFire >= 0 ? tr(" · last output at ") + fmtNum(rt.lastFire / 1000, 2) + ' s simulated' : tr(" · no output signal")}</p>}
      {cdef && <CompoundPanel node={node} cdef={cdef} />}
      {node.type === 'projector' && <Section title={tr("Display")}><ProjectorPanel id={id} /></Section>}
      {node.type === 'actor-fileconv' && <Section title={tr("Conversion")}><FileConverterPanel node={node} /></Section>}
      {node.type === 'actor-unitconv' && <Section title={tr("Result")}><UnitConverterPanel node={node} /></Section>}
      {node.type === 'actor-numfmt' && <Section title={tr("Result")}><ExactValuePanel node={node} field="text" hint={tr('The full result, every digit. The node face only shows as much as fits.')} /></Section>}
      {node.type === 'engine-calculus' && <Section title={tr("Analysis")}><CalculusPanel node={node} /></Section>}
      {node.type === 'engine-linalg' && <Section title={tr("Matrices and vectors")}><LinAlgPanel node={node} /></Section>}
      {node.type === 'engine-linalg' && <Section title={tr("Result")}><LinAlgResult node={node} /></Section>}
      {node.type === 'decimal' && <Section title={tr("Exact value")}><ExactValuePanel node={node} field="chip" hint={tr('Every digit of the number, never rounded. Use a Number Formatter to round it.')} /></Section>}
      {isThirdPartyType(node.type) && <Section title={tr(PROVIDER_BY_TYPE.get(node.type)?.medium === 'video' ? "Video" : "Music")}><ThirdPartyPanel node={node} /></Section>}
      {FILE_KIND_BY_TYPE.has(node.type) && <Section title={tr("File")}><FileInspector node={node} kind={FILE_KIND_BY_TYPE.get(node.type)!} /></Section>}
      {defs.length > 0 && (
        <Section title={tr("Settings")}>
          {def.type === 'vision' && node.params.source === 'file' && <VisionFile node={node} />}
          {def.type === 'clock' && <ClockInfo city={String((rt?.driven ? rt.live.city : undefined) ?? node.params.city ?? '')} />}
          {defs.map((p, di) => {
            const inputEdge = p.kind !== 'action' ? settingEdge(p.key) : undefined;
            const driven = !!inputEdge;
            const v = (driven && rt?.driven ? rt.live[p.key] : undefined) ?? node.params[p.key] ?? (p as any).default;
            const nesKey = p.kind === 'text' ? p.nesKey : undefined;
            // a limit with an infinity switch: while the switch is on (in the inspector or by its setting pin) the number is not used
            const offKey = p.kind === 'number' ? p.unboundedBy : undefined;
            const offOn = !!offKey && !!((settingEdge(offKey) && rt?.driven ? rt.live[offKey] : undefined) ?? node.params[offKey] ?? false);
            const row = <ParamRow key={p.key} p={p} value={v} driven={driven} nodeId={id} refs={refsOf(node.params, p.key)} unbounded={offOn ? defs.find((q) => q.key === offKey)?.label : undefined} companion={nesKey ? ((driven && rt?.driven ? rt.live[nesKey] : undefined) ?? node.params[nesKey]) : undefined} onDisconnect={inputEdge ? () => st.removeEdge(inputEdge.id) : undefined} onChange={(val) => (nesKey && val && typeof val === 'object' ? st.setNodeParams(id, { [p.key]: (val as { text: string }).text, [nesKey]: (val as { json: string }).json, ...((val as { refs?: string[] }).refs ? { [REF_KEY]: replaceRefs(node.params, p.key, (val as { refs: string[] }).refs) } : {}) }, p.key) : st.setNodeParams(id, { [p.key]: val }, p.key))} onAction={(c) => { engine.command(id, c); st.toast(tr("Done."), 'ok'); }} />;
            // the mathematical keyboard sits right under the first equation editor and types into whichever one has the focus
            const el = nesKey && !driven && defs.find((q) => q.kind === 'text' && q.nesKey) === p ? <Fragment key={p.key}>{row}<NesKeyboard key={p.kind === 'text' && p.duration ? 'time' : 'math'} lead={p.kind === 'text' && p.duration ? [TIME_TAB] : undefined} /></Fragment> : row;
            // the settings generated from the module's contents (the value of each variable) sit under a heading of their own
            const head = p.group && !p.hidden && defs.findIndex((q) => q.group === p.group && !q.hidden) === di ? <div className="param-group" role="heading" aria-level={4}>{tr('Variable values')}</div> : null;
            return head ? <Fragment key={p.key}>{head}{el}</Fragment> : el;
          })}
        </Section>
      )}
      <Section title={tr("Connections and signals")}><PortTable node={node} def={def} /></Section>
      <Section title={tr("Documentation")} open={false}><DocBlock def={def} node={node} /></Section>
    </>
  );
}

function EdgePanel({ id }: { id: string }) {
  const edge: Edge | undefined = useStore((s) => s.project.graph.edges[id]);
  const graph = useStore((s) => s.project.graph);
  const compounds = useStore((s) => s.project.compounds);
  useNodeVer(edge?.from ?? '');
  const st = useStore.getState();
  if (!edge) return null;
  const a = graph.nodes[edge.from], b = graph.nodes[edge.to];
  const da = a && getDef(a.type, compounds, a.params), db = b && getDef(b.type, compounds, b.params);
  const po = da && portList(da, 'out').find((p) => p.id === edge.fromPort), pi = db && portList(db, 'in').find((p) => p.id === edge.toPort);
  const sig = engine.nodes.get(edge.from)?.outputs[edge.fromPort];
  return (
    <>
      <header className="ihead">
        <div className="ititle"><span className="swatch wire" /><h2>{tr("Connection")}</h2></div>
        <p className="route"><b>{da?.name}</b> {po?.label} <span>→</span> <b>{db?.name}</b> {pi?.label}</p>
        <p className="muted">{po && trFace(po.type)} → {pi && trFace(pi.type)}{po && pi && po.type !== pi.type && po.type !== 'any' && pi.type !== 'any' ? tr(" (values are converted)") : ''}</p>
        <div className="btn-row"><button className="btn sm danger" onClick={() => st.removeEdge(id)}><Icon name="trash" size={13} />{tr("Disconnect")}</button></div>
      </header>
      <Section title={tr("Signal processing")}>
        <ParamRow p={{ key: 'weight', label: tr("Strength weight"), kind: 'number', min: 0, max: Infinity, span: [0, 4], step: 0.05, default: 1, doc: tr("Multiplies the strength of every signal on this connection. 0 silences it. Attention, Signal Selector and Reward pay attention to strength.") }} value={edge.weight} onChange={(v) => st.setEdge(id, { weight: Number(v) }, 'w')} />
        <ParamRow p={{ key: 'delay', label: tr("Propagation delay"), kind: 'number', min: 0, max: Infinity, step: 10, default: 0, unit: 'ms', time: 'ms', doc: tr("How many simulation milliseconds each signal waits on this connection. A delayed connection also makes a feedback loop allowed.") }} value={edge.delay} onChange={(v) => st.setEdge(id, { delay: Number(v) }, 'd')} />
        <ParamRow p={{ key: 'enabled', label: tr("Enabled"), kind: 'bool', default: true, doc: tr("Disabled connections carry nothing and are drawn dashed.") }} value={edge.enabled} onChange={(v) => st.setEdge(id, { enabled: !!v })} />
      </Section>
      <Section title={tr("Live signal")}>
        <p className="pval">{sig ? <>{describe(sig.v)}<i> {tr("strength")} {sig.s.toFixed(2)}</i></> : <span className="muted">{tr("No signal at the source output.")}</span>}</p>
      </Section>
    </>
  );
}

function ProgramPanel() {
  const project = useStore((s) => s.project);
  const run = useStore((s) => s.run);
  const st = useStore.getState();
  useDiagVersion();
  const diag = getDiagnostics().filter((d) => d.level !== 'info' || true);
  return (
    <>
      <header className="ihead">
        <div className="ititle"><span className="swatch prog" /><h2>{tr("Program")}</h2></div>
        <p className="muted">{tr("{n} modules · {m} connections · {run}", { n: Object.keys(project.graph.nodes).length, m: Object.keys(project.graph.edges).length, run: tr(run) })}</p>
      </header>
      <Section title={tr("Details")}>
        <div className="field"><label htmlFor="pn">{tr("Name")}</label><input id="pn" type="text" value={project.name} maxLength={80} onChange={(e) => st.rename(e.target.value)} /></div>
        <div className="field"><label htmlFor="pa">{tr("Author")}</label><input id="pa" type="text" value={project.author} maxLength={60} placeholder={tr("optional")} onChange={(e) => st.setMeta({ author: e.target.value })} /><p className="doc">{tr("Just a label. It doesn’t prove who made the program.")}</p></div>
        <div className="field"><label htmlFor="pd">{tr("Description")}</label><textarea id="pd" rows={4} value={project.description} maxLength={600} placeholder={tr("What does this program do?")} onChange={(e) => st.setMeta({ description: e.target.value })} /></div>
      </Section>
      <Section title={tr('Diagnostics ({n})', { n: diag.length })}>
        {diag.length === 0 ? <p className="muted">{tr("No errors or warnings.")}</p> : (
          <ul className="diag-list">{diag.map((d, i) => (
            <li key={i} className={d.level}><button onClick={() => { if (d.nodeId) { const top = d.nodeId.split('/')[0]; if (project.graph.nodes[top]) { st.select([top]); bridge.focus?.([top]); } } }}><Icon name="alert" size={13} /><span>{tr(d.message)}</span></button></li>
          ))}</ul>
        )}
      </Section>
      <Section title={tr("Quick start")} open={!Object.keys(project.graph.nodes).length}>
        <ol className="tips">
          <li>{tr("Drag a module from the library onto the workspace.")}</li>
          <li>{tr("To connect two modules, drag from a small tab on one module’s edge to a tab on another. Compatible ports light up.")}</li>
          <li>{tr("Select a module to edit it here. Press Run to execute.")}</li>
          <li>{tr("Share a program as a short code from the Share button.")}</li>
        </ol>
      </Section>
    </>
  );
}

function MultiPanel({ ids }: { ids: string[] }) {
  const st = useStore.getState();
  return (
    <>
      <header className="ihead">
        <div className="ititle"><span className="swatch prog" /><h2>{tr("{n} modules selected", { n: ids.length })}</h2></div>
        <div className="btn-row">
          <button className="btn" onClick={() => st.openDialog('group')}><Icon name="group" size={14} />{tr("Group as compound")}</button>
          <button className="btn" onClick={() => st.duplicateSelection()}><Icon name="copy" size={14} />{tr("Duplicate")}</button>
          <button className="btn" onClick={() => st.toggleDisabled(ids)}><Icon name="power" size={14} />{tr("Toggle enabled")}</button>
          <button className="btn" onClick={() => bridge.focus?.(ids)}><Icon name="focus" size={14} />{tr("Focus")}</button>
          <button className="btn danger" onClick={() => st.removeSelection()}><Icon name="trash" size={14} />{tr("Delete")}</button>
        </div>
      </header>
      <p className="doc pad12">{tr("Grouping wraps your selection into one reusable compound. Connections that cross its edge become its inputs and outputs.")}</p>
    </>
  );
}

export function Inspector() {
  const selection = useStore((s) => s.selection);
  const selEdge = useStore((s) => s.selEdge);
  const kind = selEdge ? 'edge' : selection.length === 1 ? 'node' : selection.length > 1 ? 'multi' : 'program';
  return (
    <aside className="panel insp" aria-label={tr("Inspector")}>
      <div className="panel-scroll" key={kind + (kind === 'node' ? selection[0] : kind === 'edge' ? selEdge : '')}>
        {kind === 'edge' ? <EdgePanel id={selEdge!} /> : kind === 'node' ? <NodePanel id={selection[0]} /> : kind === 'multi' ? <MultiPanel ids={selection} /> : <ProgramPanel />}
      </div>
    </aside>
  );
}

export { DocBlock };
