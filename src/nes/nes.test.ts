import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
// @ts-expect-error the audit script is plain JavaScript
import { auditFont } from '../../scripts/mathfont-audit.mjs';
import { MONO_RANGES } from './fontcoverage.generated';
import { astToNes, fromLatex, fromMathJSON, fromPlain, nesToAst, NesUnsupported, toLatex, toMathJSON, toMathML, toPlain } from './convert';
import { NesEditor, backspace, initialState, insertScript, move, runToken, typeChar } from './editor';
import { big, cases, frac, group, id, matrix, num, op, pow, readDoc, root, sub, validate, writeDoc, walk, type Row } from './model';
import { covered, glyphChars, typeset, ADV, AXIS, ASC, DESC } from './typeset';
import { compile } from '../core/calcexpr';
import { decodeRows, encodeRows, liveRows } from './store';

const ev = (row: Row, env: Record<string, number> = { x: 0, t: 0 }) => compile(nesToAst(row))(env);
const type = (s: string) => { const e = new NesEditor(); for (const ch of s) e.key({ key: ch }); return e; };

describe('NES · Mono font audit (reads the real woff2 files)', () => {
  it('the generated inventory matches the font files', () => {
    const { cps } = auditFont();
    const fromRanges: number[] = [];
    for (const [a, b] of MONO_RANGES) for (let c = a; c <= b; c++) fromRanges.push(c);
    expect(fromRanges).toEqual(cps);
  });
  it('holds the Latin letters, digits, Greek letters and the basic operators, and lacks the symbols that are drawn geometrically', () => {
    for (const ch of 'abcxyzXYZ0123456789+−×÷=<>()[]{}|!,.%παβγθλμσφωΣΠΔΩ') expect(covered(ch.codePointAt(0)!), ch).toBe(true);
    for (const ch of '∑∏∫√∞≤≥≠∂∇→∈∪∩') expect(covered(ch.codePointAt(0)!), ch).toBe(false);
  });
  it('is monospaced at the advance the typesetter assumes', () => { expect(auditFont().meta.advance / auditFont().meta.unitsPerEm).toBeCloseTo(ADV, 5); });
  it('the font is bundled by the stylesheet and no other family is named for NES glyphs', () => {
    const css = fs.readFileSync('src/nes/nes.css', 'utf8');
    expect(css).toMatch(/@font-face \{ font-family: "Nicque Math Mono"[^}]*jetbrains-mono-latin-400/);
    expect(css).toMatch(/@font-face \{ font-family: "Nicque Math Mono"[^}]*jetbrains-mono-greek-400/);
    const rule = /svg\.nes text\.nes-t[^{]*\{([^}]*)\}/.exec(css)![1];
    expect(rule).toMatch(/font-family: "Nicque Math Mono" !important;/);
    expect(rule).not.toMatch(/sans|serif|monospace|Computer Modern|KaTeX|STIX/i);
    expect(css).not.toMatch(/https?:\/\//);
  });
});

describe('NES · typesetting hands the Mono font only characters it holds', () => {
  const samples: Row[] = [
    [pow([group([{ t: 'fn', v: 'sin' }, group([id('x')])])], [num('2')])],
    [sub([id('x')], [num('1')]), op('+'), sub([id('x')], [num('2')])],
    [frac([frac([num('1')], [num('2')])], [root([id('x'), op('+'), num('1')])])],
    [big('sum', [id('k')], [id('k'), op('='), num('1')], [id('n')]), big('prod', [id('k')], [], []), big('int', [id('x')], [num('0')], [{ t: 'const', v: '∞' }]), big('oint', [id('z')])],
    [{ t: 'id', v: 'θ' }, op('≤'), op('≠'), op('≈'), { t: 'const', v: 'π' }, { t: 'const', v: '∞' }, op('∈'), op('→'), op('∂')],
    [matrix(3, 3), cases(2), { t: 'deriv', v: '∂', s: { k: [num('2')], f: [id('f')], x: [id('x')] } }, { t: 'lim', s: { v: [id('x')], to: [num('0')], x: [id('f')] } }],
  ];
  it('every drawn character is covered by the font; nothing is missing', () => {
    for (const row of samples) {
      const ts = typeset(row, 16);
      expect(ts.missing).toEqual([]);
      for (const ch of glyphChars(ts.box)) expect(covered(ch.codePointAt(0)!), ch).toBe(true);
    }
  });
  it('a character without a glyph or a construction is reported, never handed to the browser', () => {
    const ts = typeset([id('字'), id('€')], 16);
    expect(ts.missing).toContain('字');
    expect(glyphChars(ts.box)).not.toContain('字');
  });
  it('(sin(x))² puts the exponent up and to the right; x₁ + x₂ lowers the subscripts', () => {
    const p = typeset([pow([group([{ t: 'fn', v: 'sin' }, group([id('x')])])], [num('2')])], 20).box;
    const two = p.items.find((i) => i.k === 't' && i.s === '2')!;
    const closing = p.items.filter((i) => i.k === 't' && i.s === ')')[0]!;
    expect(two.k === 't' && closing.k === 't' && two.x).toBeGreaterThan(closing.k === 't' ? closing.x : 0);
    expect(two.k === 't' && two.y).toBeLessThan(-0.3 * 20); // above the baseline
    expect(two.k === 't' && two.z).toBeLessThan(20);
    const s = typeset([sub([id('x')], [num('1')]), op('+'), sub([id('x')], [num('2')])], 20).box;
    const subs = s.items.filter((i) => i.k === 't' && /[12]/.test(i.s));
    expect(subs.length).toBe(2);
    for (const i of subs) expect(i.k === 't' && i.y).toBeGreaterThan(0);
  });
  it('fractions have a bar between numerator and denominator; radicals have an overbar as wide as the radicand; delimiters stretch', () => {
    const f = typeset([frac([num('1')], [num('2')])], 20).box;
    const bar = f.items.find((i) => i.k === 'p')!;
    const one = f.items.find((i) => i.k === 't' && i.s === '1')!, two = f.items.find((i) => i.k === 't' && i.s === '2')!;
    expect(bar.k === 'p' && /^M/.test(bar.d)).toBe(true);
    expect(one.k === 't' && one.y).toBeLessThan(0); expect(two.k === 't' && two.y).toBeGreaterThan(0);
    const r = typeset([root([frac([num('1')], [num('3')])])], 20).box, flat = typeset([root([num('1')])], 20).box;
    expect(r.a + r.d).toBeGreaterThan(flat.a + flat.d);
    const tall = typeset([group([frac([num('1')], [frac([num('1')], [num('2')])])])], 20).box;
    expect(tall.items.filter((i) => i.k === 'p').length).toBeGreaterThanOrEqual(3); // drawn parentheses, not glyphs
  });
  it('centres matrix entries on the maths axis and leaves air between nested matrix delimiters', () => {
    const size = 20;
    const m = matrix(1, 1, [[id('x')]]);
    const bare = typeset([m], size).box;
    const x = bare.items.find((item) => item.k === 't' && item.s === 'x');
    if (x?.k !== 't') throw new Error('matrix entry was not typeset');
    // The midpoint of the Mono line box sits on the same horizontal axis as a fraction bar.
    expect(x.y + (DESC - ASC) * size / 2).toBeCloseTo(-AXIS * size, 3);
    const wrapped = typeset([group([m])], size).box;
    // Two outer round brackets plus two deliberate 0.14em clearances around the matrix's own square brackets.
    expect(wrapped.w - bare.w).toBeCloseTo((2 * 0.34 + 2 * 0.14) * size, 2);
  });
  it('keeps an empty edit caret within the dashed placeholder height', () => {
    const { box } = typeset([], 20, { edit: true });
    expect(box.stops).toHaveLength(1);
    const stop = box.stops[0];
    expect(stop.y0).toBeLessThan(0);
    expect(stop.y1).toBeGreaterThan(0);
    expect(stop.y1 - stop.y0).toBeLessThan(19);
  });
  it('large expressions lay out quickly', () => {
    let row: Row = [num('1')];
    for (let i = 0; i < 2000; i++) row = [...row, op('+'), frac([id('x')], [num(String(i))])];
    const t0 = performance.now(); const ts = typeset(row, 14); const ms = performance.now() - t0;
    expect(ts.missing).toEqual([]); expect(ms).toBeLessThan(3000);
  });
});

describe('NES · plain text, LaTeX, MathML, MathJSON', () => {
  it('reads typed text into structure and writes it back', () => {
    const { row } = fromPlain('y = exp(-x^2/16) * cos(3x)');
    expect(row.some((n) => n.t === 'fn')).toBe(true);
    expect(toPlain(fromPlain('(sin(x))^2').row)).toBe('(sin(x))^2');
    const r = fromPlain('a/b + sqrt(x)').row;
    expect(r[0].t).toBe('frac'); expect(r.some((n) => n.t === 'root')).toBe(true);
    expect(fromPlain('x_1 + x_2').row.filter((n) => n.t === 'sub').length).toBe(2);
    expect(fromPlain('2 +* 3 )').error).toBeTruthy();
  });
  it('evaluates through the semantic layer (not by string tricks)', () => {
    expect(ev(fromPlain('(sin(x))^2').row, { x: Math.PI / 2, t: 0 })).toBeCloseTo(1, 12);
    expect(ev(fromPlain('3x^2 - 2x + 1').row, { x: 2, t: 0 })).toBe(9);
    expect(ev([frac([num('1')], [num('4')]), op('+'), root([num('9')])])).toBeCloseTo(3.25, 12);
    expect(ev([root([num('27')], [num('3')])])).toBeCloseTo(3, 12);
    expect(ev(fromPlain('2^3!').row)).toBe(64);
    expect(ev(fromPlain('pi').row)).toBeCloseTo(Math.PI, 12);
    expect(ev(fromPlain('x/2x').row, { x: 4, t: 0 })).toBe(8); // legacy precedence: (x/2)*x
  });
  it('derivatives written with the derivative template are differentiated symbolically', () => {
    const d = { t: 'deriv', v: 'd', s: { k: [], f: fromPlain('x^3').row, x: [id('x')] } };
    expect(ev([d], { x: 2, t: 0 })).toBeCloseTo(12, 9);
    const d2 = { t: 'deriv', v: 'd', s: { k: [num('2')], f: fromPlain('x^3').row, x: [id('x')] } };
    expect(ev([d2], { x: 2, t: 0 })).toBeCloseTo(12, 9);
  });
  it('reports what it cannot compute instead of guessing', () => {
    expect(() => nesToAst([big('sum', [id('k')], [id('k')], [id('n')])])).toThrow(NesUnsupported);
    expect(() => nesToAst(fromPlain('x = 2').row)).toThrow(NesUnsupported);
    expect(() => nesToAst([])).toThrow(/empty/);
    expect(nesToAst(fromPlain('y = x + 1').row)).toEqual(nesToAst(fromPlain('x + 1').row));
  });
  it('exports LaTeX with structure, never a caret fallback', () => {
    expect(toLatex([pow([group([{ t: 'fn', v: 'sin' }, group([id('x')])])], [num('2')])])).toBe('{\\left( \\sin \\left( x \\right) \\right)}^{2}');
    expect(toLatex([frac([num('1')], [root([id('x')])])])).toBe('\\frac{1}{\\sqrt{x}}');
    expect(toLatex([big('sum', [id('k')], [id('k'), op('='), num('1')], [id('n')])])).toBe('\\sum_{k = 1}^{n} k');
    expect(toLatex([matrix(2, 2, [[num('1')], [num('0')], [num('0')], [num('1')]])])).toBe('\\begin{bmatrix} 1 & 0 \\\\ 0 & 1 \\end{bmatrix}');
  });
  it('imports LaTeX structure and keeps what it does not know', () => {
    const { row, warnings } = fromLatex('\\frac{a}{b} + x^{2} + \\sqrt[3]{y} + \\sum_{k=1}^{n} k^2 + \\int_0^1 x\\,dx + \\foo');
    expect(row[0].t).toBe('frac');
    expect(row.some((n) => n.t === 'pow')).toBe(true);
    expect(row.some((n) => n.t === 'root' && !!n.s?.n)).toBe(true);
    const b = row.filter((n) => n.t === 'big');
    expect(b.map((n) => n.v)).toEqual(['sum', 'int']);
    expect(b[1].s!.v).toEqual([id('x')]);
    expect(row.some((n) => n.t === 'unknown')).toBe(true);
    expect(warnings.join()).toMatch(/foo/);
    const m = fromLatex('\\begin{pmatrix} 1 & 2 \\\\ 3 & 4 \\end{pmatrix}').row[0];
    expect(m).toMatchObject({ t: 'matrix', a: { r: 2, c: 2, d: '(' } });
    expect(toLatex(fromLatex('\\frac{1}{2} + \\sqrt{x}').row)).toBe('\\frac{1}{2} + \\sqrt{x}');
  });
  it('MathML and MathJSON carry the same structure', () => {
    expect(toMathML([pow([id('x')], [num('2')])])).toContain('<msup><mi>x</mi><mn>2</mn></msup>');
    expect(toMathML([frac([num('1')], [num('2')])])).toContain('<mfrac>');
    const j = toMathJSON(fromPlain('(sin(x))^2 + 1/pi').row);
    expect(j).toEqual({ ok: true, json: ['Add', ['Power', ['Sin', 'x'], 2], ['Divide', 1, 'Pi']] });
    expect(toMathJSON([big('sum', [id('k')])])).toMatchObject({ ok: false });
    expect(toPlain(fromMathJSON(['Divide', ['Add', 'x', 1], 2]))).toBe('(x+1)/2');
    expect(toPlain(astToNes(nesToAst(fromPlain('x^2*3 - 4').row)))).toContain('x^2');
  });
});

describe('NES · structured editing', () => {
  it('typing "sin" makes a function with an argument slot; "/" makes a fraction of the preceding term; "^" a power of the preceding atom', () => {
    const e = type('sin(x)');
    expect(e.state.root.map((n) => n.t)).toEqual(['fn', 'group']);
    const f = type('1+2/3');
    expect(f.state.root.map((n) => n.t)).toEqual(['num', 'op', 'frac']);
    expect(toPlain(f.state.root)).toBe('1+2/3'.replace('2/3', '(2)/(3)').replace(/[()]/g, ''));
    const g = type('(sin(x))^2');
    expect(g.state.root.map((n) => n.t)).toEqual(['pow']);
    expect(toPlain(g.state.root)).toBe('(sin(x))^2');
    const sx = type('x_1'); sx.key({ key: 'ArrowRight' }); for (const ch of '+x_2') sx.key({ key: ch }); sx.key({ key: 'ArrowRight' });
    expect(toPlain(sx.state.root)).toBe('x_1+x_2');
    expect(type('a<=b').state.root.map((n) => n.v ?? n.t)).toEqual(['a', '≤', 'b']);
  });
  it('the caret follows the structure: into a fraction, between its slots, out of it', () => {
    let s = runToken(initialState(), 'frac');
    expect(s.caret.path).toEqual([{ i: 0, slot: 'n' }]);
    s = typeChar(s, '1'); s = move(s, 'down'); expect(s.caret.path).toEqual([{ i: 0, slot: 'd' }]);
    s = typeChar(s, '2'); s = move(s, 'up'); expect(s.caret.path[0].slot).toBe('n');
    s = move(s, 'right'); s = move(s, 'right'); expect(s.caret.path[0].slot).toBe('d');
    s = move(s, 'right'); s = move(s, 'right'); expect(s.caret).toEqual({ path: [], index: 1 });
    s = move(s, 'left'); expect(s.caret.path).toEqual([{ i: 0, slot: 'd' }]);
  });
  it('a selection is wrapped by a template; backspace empties a structure before removing it', () => {
    let s = initialState([id('a'), op('+'), id('b')]);
    s = move(s, 'left', true);
    s = runToken(s, 'paren');
    expect(toPlain(s.root)).toBe('a+(b)');
    let t = initialState([frac([num('1')], [num('2')])]);
    t = backspace(t); expect(t.root[0].t).toBe('frac'); // moved into the fraction
    t = backspace(t); t = backspace(t); expect(t.root[0].s!.d).toEqual([]);
    t = backspace(move(t, 'up')); t = backspace(t);
    expect(t.root.length).toBe(0); // the empty fraction is removed
    expect(insertScript(initialState([id('x')]), 'pow').caret.path).toEqual([{ i: 0, slot: 'e' }]);
  });
  it('undo and redo restore the expression', () => {
    const e = type('12');
    expect(toPlain(e.state.root)).toBe('12');
    e.undo(); expect(toPlain(e.state.root)).toBe('1'); e.undo(); expect(e.state.root).toEqual([]);
    e.redo(); e.redo(); expect(toPlain(e.state.root)).toBe('12');
    e.token('frac'); e.undo(); expect(toPlain(e.state.root)).toBe('12');
  });
  it('matrices can be resized in place', () => {
    const e = new NesEditor(); e.token('matrix2'); e.token('addRow'); e.token('addCol');
    expect(e.state.root[0].a).toMatchObject({ r: 3, c: 3 });
    expect(Object.keys(e.state.root[0].s!).length).toBe(9);
    e.token('delCol'); expect(e.state.root[0].a).toMatchObject({ r: 3, c: 2 });
  });
  it('arbitrary nesting survives editing', () => {
    const e = new NesEditor();
    for (let i = 0; i < 60; i++) e.token('frac');
    let depth = 0; walk(e.state.root, (_n, d) => { depth = Math.max(depth, d); });
    expect(depth).toBeGreaterThanOrEqual(59);
  });
});

describe('NES · storage, validation, legacy compatibility', () => {
  it('round-trips through the versioned document and rejects the malformed or the future', () => {
    const row: Row = [frac([num('1')], [id('x')]), { t: 'mystery', v: 'q', s: { a: [num('1')] }, a: { z: 3 } }];
    expect(readDoc(writeDoc(row))).toEqual(row);
    expect(readDoc('{"nes":99,"row":[]}')).toBeNull();
    expect(readDoc('{"nes":1,"row":[{"nope":1}]}')).toBeNull();
    expect(readDoc('not json')).toBeNull();
    expect(readDoc(undefined)).toBeNull();
  });
  it('unknown constructs are preserved and reported, never dropped', () => {
    const row: Row = [{ t: 'mystery', s: { a: [num('1')] } }];
    expect(validate(row)[0].message).toMatch(/unknown construct/);
    expect(typeset(row, 14).box.items.length).toBeGreaterThan(0);
    expect(readDoc(writeDoc(row))).toEqual(row);
  });
  it('validation finds empty required slots and a matrix of the wrong size', () => {
    expect(validate([frac([num('1')], [])]).map((i) => i.message)).toContain('empty');
    expect(validate([{ t: 'matrix', a: { r: 2, c: 2 }, s: { '0,0': [] } }]).some((i) => /matrix size/.test(i.message))).toBe(true);
  });
  it('old text-only settings keep their meaning; the structure is only trusted while it agrees with the text', () => {
    const legacy = decodeRows('sin(x)\ncos(x)');
    expect(legacy.length).toBe(2); expect(toPlain(legacy[1])).toBe('cos(x)');
    const enc = encodeRows(legacy);
    expect(decodeRows(enc.text, enc.json)).toEqual(legacy);
    expect(toPlain(decodeRows('x^2', enc.json)[0])).toBe('x^2'); // text changed by a pin: re-read
    expect(liveRows('sin(x)\n\ncos(x)').plain).toEqual(['sin(x)', 'cos(x)']);
    expect(decodeRows('').length).toBe(1);
  });
});
