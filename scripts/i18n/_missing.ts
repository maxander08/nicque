import { MODULES, getDef } from '../../src/core/registry';
import { zhHans } from '../../src/i18n/zh-Hans';
import { GUIDE } from '../../src/ui/docs/nodeGuide';
import { setActiveLang } from '../../src/i18n';
setActiveLang('en');
const need = new Set<string>();
const add = (s?: string) => { if (s) need.add(s); };
const types = MODULES.filter((m) => m.type.startsWith('logic-') || m.type === 'engine-calculus').map((m) => m.type);
const variants = [{}];
for (const t of types) {
  const base = MODULES.find((m) => m.type === t)!;
  add(base.name); add(base.caption); add(base.doc.summary); add(base.doc.runtime); base.doc.errors?.forEach(add); base.doc.examples?.forEach(add);
  base.steppers?.forEach((s) => { add(s.label); add(s.less); add(s.more); });
  for (const v of variants) {
    const d = getDef(t, undefined, v)!;
    [...d.inputs, ...d.outputs].forEach((p) => { if (p.id.startsWith('p:')) return; add(p.label); add(p.doc); });
    (base.dynamicParams ?? (() => base.params))(v).forEach((p: any) => { add(p.label); add(p.doc); add(p.placeholder); p.options?.forEach((o: any) => add(o.label)); });
  }
  const g = GUIDE[t];
  if (g) { add(g.when); g.steps.forEach(add); g.tips?.forEach(add); g.pitfalls?.forEach(add); Object.values(g.settings ?? {}).forEach(add); Object.values(g.options ?? {}).forEach((o) => Object.values(o).forEach(add)); }
}
for (const s of ['Logic', 'Else', 'If', 'If {n}', 'Else if {n}', 'Condition {n}', 'Loop {n}', '+{n} more', 'Set {name}', '{name} · left', '{name} · right', 'Matched', 'Branch number']) add(s);
const missing = [...need].filter((s) => !(s in zhHans));
// Template-able dynamic ones are covered by a {n} template: report anyway so I can decide.
console.log(missing.map((s) => JSON.stringify(s)).join('\n'));
console.log('MISSING', missing.length, 'of', need.size);
