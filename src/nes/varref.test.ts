import { describe, expect, it } from 'vitest';
import { typeChar, referenceVariable, wordBeforeCaret, type EState } from './editor';
import { fromPlain, toPlain } from './convert';
import { decodeRows, encodeRows } from './store';
import { id, isRefNode, num, refId, refsInRows, type Row } from './model';
import { suggestionsFor, type VarEntry } from '../ui/VarMenu';

const start = (): EState => ({ root: [], caret: { path: [], index: 0 }, anchor: null });
const typed = (text: string) => Array.from(text).reduce(typeChar, start());
const entries: VarEntry[] = [{ name: 'number', hint: '100' }, { name: 'number2', hint: '5' }, { name: 'mynumber', hint: '1' }, { name: 'x', hint: '0' }];

describe('NES: an explicit variable reference is not an ordinary identifier', () => {
  it('finds the name being typed before the caret, with digits only after a letter', () => {
    expect(wordBeforeCaret(typed('number'))?.word).toBe('number');
    expect(wordBeforeCaret(typed('2number'))?.word).toBe('number');
    expect(wordBeforeCaret(typed('a+num'))?.word).toBe('num');
    expect(wordBeforeCaret(typed('number2'))?.word).toBe('number2');
    expect(wordBeforeCaret(typed('12'))).toBeNull();
    expect(wordBeforeCaret(typed('a+'))).toBeNull();
  });
  it('does not complete inside a longer name', () => {
    const st = typed('number');
    expect(wordBeforeCaret({ ...st, caret: { ...st.caret, index: 3 } })).toBeNull(); // the caret is between "num" and "ber"
  });
  it('offers number for number, but never lists number for number2 or mynumber', () => {
    const names = (w: string) => suggestionsFor(w, entries).filter((r) => r.kind === 'var').map((r) => r.name);
    expect(names('number')).toEqual(['number', 'number2']);
    expect(names('number2')).toEqual(['number2']);
    expect(names('mynumber')).toEqual(['mynumber']);
    expect(names('mynum')).toEqual(['mynumber']);
    expect(names('umber')).toEqual([]);
    // an exact match also offers to keep the name as text; a partial one does not
    expect(suggestionsFor('number', entries).some((r) => r.kind === 'keep')).toBe(true);
    expect(suggestionsFor('numb', entries).some((r) => r.kind === 'keep')).toBe(false);
  });
  it('accepting turns the typed letters into one reference node, leaving the rest of the expression alone', () => {
    const st = typed('2+number');
    const w = wordBeforeCaret(st)!;
    const next = referenceVariable(st, w.start, w.end, 'number');
    expect(next.root.map((n) => n.v)).toEqual(['2', '+', 'number']);
    expect(isRefNode(next.root[2])).toBe(true);
    expect(next.caret.index).toBe(3);
    expect(wordBeforeCaret(next)).toBeNull(); // a reference is not offered again
  });
  it('dismissing leaves the letters as ordinary symbols: they never become a reference by themselves', () => {
    const st = typed('number');
    expect(st.root.every((n) => n.t === 'id' && !isRefNode(n))).toBe(true);
    expect(refsInRows([st.root])).toEqual([]);
  });
  it('reads as its name in text, apart from whatever touches it, and a plain run of letters does not', () => {
    const ref: Row = [num('2'), refId('number'), id('x')];
    expect(toPlain(ref)).toBe('2 * number * x');
    expect(toPlain([refId('number'), num('2')])).toBe('number * 2');
    expect(toPlain([refId('number')])).toBe('number');
    expect(toPlain([id('n'), id('u')])).toBe('nu'); // letters that touch are one name
  });
  it('is kept by the stored structure, and found inside fractions and powers', () => {
    const row: Row = [{ t: 'frac', s: { n: [refId('number')], d: [num('4')] } }, id('y')];
    const enc = encodeRows([row]);
    const back = decodeRows(enc.text, enc.json);
    expect(back[0]).toEqual(row);
    expect(refsInRows(back)).toEqual(['number']);
    // a plain name keeps no reference after a round trip, whatever variables exist
    const plain = encodeRows([[id('n'), id('u')]]);
    expect(refsInRows(decodeRows(plain.text, plain.json))).toEqual([]);
    // text alone (an old project, a hand edit) never creates references
    expect(refsInRows([fromPlain('number + 1').row])).toEqual([]);
  });
});
