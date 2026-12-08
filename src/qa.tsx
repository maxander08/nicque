import { createRoot } from 'react-dom/client';
import './ui/tokens.css'; import './index.css'; import './ui/shell.css'; import './ui/gui.css'; import './ui/system.css'; import './ui/nodes.css'; import './ui/views.css'; import './ui/typography.css';
import { NesView, NesKeyboard, NesField } from './nes/NesUI';
import { fromPlain, fromLatex } from './nes/convert';
import { big, frac, group, id, num, op, pow, root, sub, fn, matrix, cst, deriv, lim } from './nes/model';
import { Surface3D } from './ui/Surface3D';
import { buildSurfaces } from './core/multivar';
import { Markdown, MarkdownLogo } from './ui/Markdown';
import { runLinAlg } from './core/linalgop';
import { useState } from 'react';
const rows = [
  [pow([group([fn('sin'), group([id('x')])])], [num('2')])],
  [sub([id('x')], [num('1')]), op('+'), sub([id('x')], [num('2')])],
  [frac([num('1')], [frac([num('1')], [num('2'), op('+'), frac([num('1')], [num('3')])])])],
  [root([frac([id('a')], [num('2')]), op('+'), root([num('2')])]), op('+'), root([id('x')], [num('3')])],
  [big('sum', [frac([num('1')], [pow([id('k')], [num('2')])])], [id('k'), op('='), num('1')], [cst('∞')]), op('='), frac([pow([cst('π')], [num('2')])], [num('6')])],
  [big('prod', [id('k')], [id('k'), op('='), num('1')], [id('n')]), op('≤'), op('≠'), op('≈'), id('θ'), op('+'), id('Σ'), cst('∞')],
  [big('int', [pow([id('x')], [num('2')])], [num('0')], [num('1')]), op('='), frac([num('1')], [num('3')])],
  [deriv('d', [pow([id('x')], [num('3')])], [id('x')]), op('='), num('3'), pow([id('x')], [num('2')]), lim([id('x')], [num('0')], [frac([fn('sin'), group([id('x')])], [id('x')])])],
  [matrix(3, 3, '123456789'.split('').map((d) => [num(d)])), op('·'), matrix(3, 1, [[id('x')], [id('y')], [id('z')]], '(')],
  fromLatex('\\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}').row,
  fromPlain('y = exp(-x^2/16) * cos(3x)').row,
];
const la = runLinAlg({ op: 'eigen', items: [{ name: 'A', rows: 2, cols: 2, cells: ['4', '1', '2', '3'].map((s) => fromPlain(s).row) }], a: 'A', b: 'A', scalar: '2', rowops: '', exact: true });
const surf = buildSurfaces([{ src: 'sin(x)*cos(y)' }, { src: '0.3*x*y' }], [], { xMin: -3, xMax: 3, yMin: -3, yMax: 3 }, 32);
function App() {
  const [r, setR] = useState([fromPlain('x^2 + 1').row]);
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '520px 360px', gap: 16, padding: 16, width: 940 }}>
      <div id="static" style={{ display: 'flex', flexDirection: 'column', gap: 10, color: '#fff' }}>{rows.map((x, i) => <div key={i}><NesView row={x} size={22} /></div>)}
        <div id="la" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>{la.lines.slice(0, 8).map((l, i) => l.row && <NesView key={i} row={l.row} size={16} />)}</div>
        <div style={{ width: 360, height: 250 }}><Surface3D surf={surf} detail /></div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div id="panel" style={{ width: 320 }}><NesField rows={r} onChange={setR} multi label="Equation" /><NesKeyboard /></div>
        <div className="text-body md-box" style={{ width: 200, height: 170, border: '1px solid #444', padding: 6 }}><div className="text-body"><Markdown source={'# Title\n**bold** and *italic* with `code`\n- one\n- two\n\n$x_1^2$'} /></div><div className="md-logo"><MarkdownLogo /></div></div>
      </div>
    </div>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
