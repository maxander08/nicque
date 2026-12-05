import ts from 'typescript';
import fs from 'fs';
import { zhHans } from '../src/i18n/zh-Hans';
import { MODULES, getDef } from '../src/core/registry';
import { VEC_GROUPS } from '../src/core/vecops';
const need = new Set<string>();
const add = (s?: string) => { if (s && /[A-Za-z]/.test(s)) need.add(s); };
const files = ['src/core/vecops.ts', 'src/core/matops.ts', 'src/core/modules/engines.ts', 'src/core/linalgop.ts', 'src/core/linalgshow.ts'];
for (const f of files) {
  const sf = ts.createSourceFile(f, fs.readFileSync(f, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const v = (n: ts.Node) => {
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) {
      const t = n.text;
      if (/^[a-z][a-zA-Z0-9]*$/.test(t) && !/ /.test(t)) { /* an id */ } else if (!/^[\W\d_]*$/.test(t) && !/^(\.|\/)/.test(t) && !/^[A-Za-z0-9_|!^*+\-/=<>().,;:[\]{} ]*$/.test(t.replace(/[A-Za-z ]/g, '')) === false) add(t); else if (t.length > 0 && /[A-Za-z]{3}/.test(t)) add(t);
    }
    ts.forEachChild(n, v);
  };
  v(sf);
}
for (const f of ['src/ui/NodeView.tsx', 'src/ui/LaFace.tsx', 'src/ui/useGraphGestures.tsx', 'src/ui/VectorPlot.tsx', 'src/ui/PlotView.tsx', 'src/ui/Surface3D.tsx', 'src/ui/ViewWindows.tsx', 'src/ui/EngineSteps.tsx', 'src/ui/LinAlgPanel.tsx']) {
  const sf = ts.createSourceFile(f, fs.readFileSync(f, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const v = (n: ts.Node) => { if (ts.isCallExpression(n) && n.expression.getText(sf) === 'tr' && n.arguments[0] && (ts.isStringLiteral(n.arguments[0]) || ts.isNoSubstitutionTemplateLiteral(n.arguments[0]))) add((n.arguments[0] as ts.StringLiteral).text); ts.forEachChild(n, v); };
  v(sf);
}
for (const t of ['engine-linalg', 'engine-calculus']) {
  const base = MODULES.find((m) => m.type === t)!;
  add(base.name); add(base.caption); add(base.doc.summary); add(base.doc.runtime); base.doc.errors?.forEach(add); base.doc.examples?.forEach(add);
  for (const v of [{}, { cat: 'vector' }, { view: 'graph' }]) {
    const d = getDef(t, undefined, v)!;
    [...d.inputs, ...d.outputs].forEach((p) => { if (p.id.startsWith('p:')) return; add(p.label); add(p.doc); });
    (base.dynamicParams ?? (() => base.params))(v).forEach((p: any) => { add(p.label); add(p.doc); add(p.placeholder); p.options?.forEach((o: any) => add(o.label)); });
  }
}
for (const g of VEC_GROUPS) { add(g.label); g.ops.forEach((o) => add(o.label)); }
const missing = [...need].filter((s) => !(s in zhHans)).sort();
fs.writeFileSync('/tmp/missing.json', JSON.stringify(missing, null, 1));
console.log(missing.length, 'missing of', need.size);
