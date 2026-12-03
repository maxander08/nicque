// Lists the English strings the NES / Calculus / Linear Algebra additions show that have no Simplified Chinese yet. Run: npx vite-node scripts/i18n/_nes_missing.ts
import fs from 'node:fs';
import { MODULES, getDef } from '../../src/core/registry';
import { zhHans } from '../../src/i18n/zh-Hans';
import { setActiveLang } from '../../src/i18n';
import { KEY_TABS } from '../../src/nes/NesUI';
setActiveLang('en');
const need = new Set<string>();
const add = (s?: string) => { if (s && /[A-Za-z]/.test(s)) need.add(s); };
for (const t of ['engine-calculus', 'engine-linalg', 'equation']) {
  const base = MODULES.find((m) => m.type === t)!;
  add(base.name); add(base.caption); add(base.doc.summary); add(base.doc.runtime); base.doc.errors?.forEach(add); base.doc.examples?.forEach(add);
  for (const v of [{}, { mode: 'multivar' }, { dim: '3d' }, { op: 'solve' }, { op: 'scalar' }, { op: 'rowop' }, { mode: 'multivar', mv: 'directional' }, { mode: 'multivar', mv: 'partial' }]) {
    const d = getDef(t, undefined, v)!;
    [...d.inputs, ...d.outputs].forEach((p) => { if (p.id.startsWith('p:')) return; add(p.label); add(p.doc); });
    (base.dynamicParams ?? (() => base.params))(v).forEach((p: any) => { add(p.label); add(p.doc); add(p.placeholder); p.options?.forEach((o: any) => add(o.label)); });
  }
}
KEY_TABS.forEach((t) => add(t.label));
const files = ['src/nes/NesUI.tsx', 'src/ui/LinAlgPanel.tsx', 'src/ui/NodeView.tsx', 'src/ui/ViewWindows.tsx', 'src/ui/Surface3D.tsx', 'src/ui/NesParam.tsx'];
for (const f of files) for (const m of fs.readFileSync(f, 'utf8').matchAll(/tr\(\s*(["'`])((?:\\.|(?!\1).)*)\1/g)) add(m[2].replace(/\\'/g, "'"));
for (const f of ['src/nes/NesUI.tsx']) for (const m of fs.readFileSync(f, 'utf8').matchAll(/^\s+(?:\w+): '([A-Z][^']+)',?$/gm)) add(m[1]);
const KN = fs.readFileSync('src/nes/NesUI.tsx', 'utf8').match(/const KEY_NAMES[^}]*\}/s)?.[0] ?? '';
for (const m of KN.matchAll(/'([A-Z][^']*)'/g)) add(m[1]);
const NAVS = fs.readFileSync('src/nes/NesUI.tsx', 'utf8');
for (const m of NAVS.matchAll(/label: '([^']+)'/g)) add(m[1]);
for (const f of ['src/core/linalgop.ts', 'src/core/multivar.ts']) { const s = fs.readFileSync(f, 'utf8'); for (const m of s.matchAll(/(?:\bk|\btext|\bv): (?:`([^`$]*)`|'((?:\\.|[^'\\])*)')/g)) add((m[1] ?? m[2])?.replace(/\\'/g, "'")); for (const m of s.matchAll(/LaError\(\s*'((?:\\.|[^'\\])*)'/g)) add(m[1].replace(/\\'/g, "'")); for (const m of s.matchAll(/Error\(\s*'((?:\\.|[^'\\])*)'/g)) add(m[1].replace(/\\'/g, "'")); for (const m of s.matchAll(/\['(\w+)', '([^']+)'\]/g)) add(m[2]); }
for (const m of fs.readFileSync('src/core/modules/engines.ts', 'utf8').matchAll(/\['(\w+)', '([^']+)'\]/g)) add(m[2]);
const missing = [...need].filter((s) => !(s in zhHans)).sort();
fs.writeFileSync('/tmp/nes-missing.json', JSON.stringify(missing, null, 1));
console.log('MISSING', missing.length, 'of', need.size);
