import { describe, expect, it } from 'vitest';
import { Engine } from './engine';
import { addNode, connect, emptyGraph, flatten } from './graph';
import { defaultParams, getDef, paramDefsOf, resolveParams } from './registry';
import type { Graph, Params } from './types';
import { toNumber, isDec } from './decimal';

// The Unit Converter writes and reads time the way you say it (2h 40min), as the Time quantity does.

function build(spec: { nodes: [string, string, Params?][]; wires?: [string, string, string, string][] }) {
  let g: Graph = emptyGraph();
  spec.nodes.forEach(([id, type, p], i) => (g = addNode(g, type, i * 300, 0, p ?? {}, undefined, id).graph));
  for (const [a, ap, b, bp] of spec.wires ?? []) {
    const r = connect(g, a, ap, b, bp);
    expect(r.error, `${a}.${ap} → ${b}.${bp}`).toBeUndefined();
    g = r.graph;
  }
  const e = new Engine(50);
  e.load(flatten(g));
  return { e, g };
}
const conv = (params: Params, more: [string, string, Params?][] = [], wires: [string, string, string, string][] = []) =>
  build({ nodes: [...more, ['u', 'actor-unitconv', params]], wires });
const num = (v: unknown) => (isDec(v) ? toNumber(v) : (v as number));
const quantityOf = (params: Params, more: [string, string, Params?][] = [], wires: [string, string, string, string][] = []) => {
  const { e } = conv(params, more, wires);
  e.runFor(200);
  return e.out('u', 'quantity');
};

describe('Unit Converter: time as you say it', () => {
  it('offers “h · min · s (as you say it)” as a From and a To unit of Time only, first in the list, like the Time module', () => {
    const d = getDef('actor-unitconv')!;
    const opts = (p: Params, key: string) => (paramDefsOf(d, p).find((x) => x.key === key) as any).options.map((o: any) => o.value);
    expect(opts({ group: 'time' }, 'from')[0]).toBe('hms');
    expect(opts({ group: 'time' }, 'to')[0]).toBe('hms');
    expect((paramDefsOf(d, { group: 'time' }).find((x) => x.key === 'from') as any).options[0].label).toBe('h · min · s (as you say it)');
    for (const g of ['length', 'mass', 'temperature', 'combined']) expect(paramDefsOf(d, { group: g }).some((x: any) => x.options?.some((o: any) => o.value === 'hms'))).toBe(false);
    // leaving Time drops the choice
    expect(resolveParams(d, { ...defaultParams(d), group: 'length', from: 'hms', to: 'hms' }).from).toBe('m');
  });

  it('writes a result the way you say it: To h · min · s gives 2h 40min, ready for a Time module', () => {
    const { e } = conv({ group: 'time', amount: 9600, from: 's', to: 'hms' });
    e.runFor(100);
    expect(e.out('u', 'quantity')).toBe('2h 40min');
    expect(num(e.out('u', 'amount'))).toBe(9600);
    expect(e.out('u', 'unit')).toBe('s');
    expect(num(e.out('u', 'base'))).toBe(9600);
    const chain = build({
      nodes: [['u', 'actor-unitconv', { group: 'time', amount: 3725, from: 's', to: 'hms' }], ['t', 'qty-time', { unit: 'h' }]],
      wires: [['u', 'quantity', 't', 'in']],
    });
    chain.e.runFor(200);
    expect(chain.e.nodes.get('t')!.status.level).not.toBe('error');
    expect(num(chain.e.out('t', 'hour'))).toBe(1);
    expect(num(chain.e.out('t', 'minute'))).toBe(2);
    expect(num(chain.e.out('t', 'second'))).toBe(5);
  });

  it('converts any unit of time into the spoken form, and a prefixed one too', () => {
    expect(quantityOf({ group: 'time', amount: 2.5, from: 'h', to: 'hms' })).toBe('2h 30min');
    expect(quantityOf({ group: 'time', amount: 1500, from: 's', fromPrefix: 'm', to: 'hms' })).toBe('1s 500ms');
    expect(quantityOf({ group: 'time', amount: 1, from: 'd', to: 'hms' })).toBe('1d');
    expect(quantityOf({ group: 'time', amount: 0, from: 's', to: 'hms' })).toBe('0s');
  });

  it('reads the amount the way you say it: From h · min · s takes a Duration', () => {
    const d = getDef('actor-unitconv')!;
    const keys = (p: Params) => paramDefsOf(d, p).filter((x) => !x.hidden).map((x) => x.key);
    expect(keys({ group: 'time', from: 'hms' })).toEqual(['group', 'span', 'from', 'fromPrefix', 'to', 'toPrefix', 'digits', 'unlimited', 'details']);
    expect(keys({ group: 'time', from: 's' })).toEqual(['group', 'amount', 'from', 'fromPrefix', 'to', 'toPrefix', 'digits', 'unlimited', 'details']);
    const span = paramDefsOf(d, { group: 'time', from: 'hms' })[1] as any;
    expect(span).toMatchObject({ label: 'Duration', kind: 'text', duration: true, pinType: 'nes' });
    // the setting pin of the Duration is named and typed like the Time module's
    const pin = getDef('actor-unitconv', undefined, { group: 'time', from: 'hms' })!.paramPins!.find((p) => p.param === 'span')!;
    expect(pin).toMatchObject({ id: 'p:span', label: 'Duration', type: 'nes' });
    expect(quantityOf({ group: 'time', from: 'hms', span: '2 h 40 min', to: 'min' })).toBe('160min');
    expect(quantityOf({ group: 'time', from: 'hms', span: '1h30m', to: 'h' })).toBe('1.5h');
    expect(quantityOf({ group: 'time', from: 'hms', span: '1:30:00', to: 'hms' })).toBe('1h 30min');
  });

  it('keeps every setting of the Time group a setting pin', () => {
    for (const p of [{ group: 'time', from: 'hms', to: 'hms' }, { group: 'time' }, { group: 'time', from: 'min', to: 'hms' }]) {
      const d = getDef('actor-unitconv', undefined, p)!;
      expect(d.paramPins!.map((q) => q.param)).toEqual(paramDefsOf(d, p).filter((q) => !q.hidden).map((q) => q.key));
    }
  });

  it('takes a Time module’s quantity written as you say it, and a plain number as seconds', () => {
    expect(quantityOf({ group: 'time', from: 'hms', to: 'min' }, [['t', 'qty-time', { span: '2h 40min' }]], [['t', 'quantity', 'u', 'in']])).toBe('160min');
    expect(quantityOf({ group: 'time', from: 'hms', to: 'hms' }, [['c', 'constant', { value: '5400' }]], [['c', 'out', 'u', 'in']])).toBe('1h 30min');
    expect(quantityOf({ group: 'time', from: 's', to: 'hms' }, [['t', 'qty-time', { span: '2h 40min' }]], [['t', 'quantity', 'u', 'in']])).toBe('2h 40min');
    expect(quantityOf({ group: 'time', from: 'hms', to: 'hms' }, [['t', 'qty-time', { span: '250ms' }]], [['t', 'quantity', 'u', 'in']])).toBe('250ms');
  });

  it('round-trips through Time modules both ways', () => {
    const { e } = build({
      nodes: [['t1', 'qty-time', { span: '1d 4h 20min 5s' }], ['u', 'actor-unitconv', { group: 'time', from: 'hms', to: 'hms' }], ['t2', 'qty-time', { unit: 's' }]],
      wires: [['t1', 'quantity', 'u', 'in'], ['u', 'quantity', 't2', 'in']],
    });
    e.runFor(300);
    expect(e.out('u', 'quantity')).toBe('1d 4h 20min 5s');
    expect(num(e.out('t2', 'amount'))).toBe(102005);
    expect(e.nodes.get('t2')!.status.level).not.toBe('error');
  });

  it('is driven by its setting pins: Duration, From unit and To unit', () => {
    const a = conv({ group: 'time', from: 'hms', to: 'min' }, [['c', 'constant', { kind: 'text', value: '2h 40min' }]], [['c', 'out', 'u', 'p:span']]);
    a.e.runFor(100);
    expect(a.e.nodes.get('u')!.driven).toBe(true);
    expect(a.e.out('u', 'quantity')).toBe('160min');
    expect(quantityOf({ group: 'time', amount: 9600, from: 's', to: 'min' }, [['c', 'constant', { kind: 'text', value: 'hms' }]], [['c', 'out', 'u', 'p:to']])).toBe('2h 40min');
    // a Time quantity written as you say it, on the To unit pin, asks for the same
    expect(quantityOf({ group: 'time', amount: 9600, from: 's', to: 'min' }, [['t', 'qty-time', { span: '1h 5min' }]], [['t', 'quantity', 'u', 'p:to']])).toBe('2h 40min');
    // an amount on a converter that a pin turned to h · min · s counts seconds
    expect(quantityOf({ group: 'time', amount: 90, from: 's', to: 'hms' }, [['c', 'constant', { kind: 'text', value: 'hms' }]], [['c', 'out', 'u', 'p:from']])).toBe('1min 30s');
  });

  it('says what is wrong: a negative time, or a time that can’t be read', () => {
    const neg = conv({ group: 'time', amount: -5, from: 's', to: 'hms' });
    neg.e.runFor(100);
    expect(neg.e.nodes.get('u')!.status.level).toBe('error');
    expect(neg.e.nodes.get('u')!.status.message).toMatch(/negative/);
    const bad = conv({ group: 'time', from: 'hms', span: 'banana', to: 'min' });
    bad.e.runFor(100);
    expect(bad.e.nodes.get('u')!.status.level).toBe('error');
  });

  it('leaves every other conversion as it was', () => {
    expect(quantityOf({ group: 'time', amount: 90, from: 'min', to: 'h' })).toBe('1.5h');
    expect(quantityOf({ group: 'length', amount: 5280, from: 'ft', to: 'm', toPrefix: 'k' })).toBe('1.609344km');
  });
});
