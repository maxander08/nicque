// The pin buttons of the Calculus Engine. Hover or select the module and two small steppers appear over its graph:
//   ƒ  − n +   adds or removes an expression (and with it a setting pin ƒₙ)
//   p  − n +   adds or removes a parameter (and with it a name pin and a value pin)
//
// The Linear Algebra Engine has the same pair, in the same place:
//   M  − n +   adds or removes a matrix
//   v  − n +   adds or removes a vector
// The same two numbers are settings in the inspector (Expressions, Parameters), so they can be typed there too.
import type { NodeInst } from '../core/types';
import { calcExprCount, calcParamCount, laItems } from '../core/modules/engines';
import { useStore } from '../state/store';
import { tr } from '../i18n';
import { commitItems, lastOfKind, withNewItem } from './laItems';
import { Button } from './glass/kit';

export function Stepper({ glyph, n, min, max, label, less, more, onChange }: { glyph: string; n: number; min: number; max: number; label: string; less: string; more: string; onChange: (n: number) => void }) {
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  return (
    <span className="eng-step" role="group" aria-label={label} onKeyDown={stop}>
      <i className="eng-g" aria-hidden="true">{glyph}</i>
      <Button type="button" size="sm" className="eng-b" disabled={n <= min} aria-label={less} title={less} onClick={() => onChange(n - 1)}>−</Button>
      <output className="eng-n" aria-live="polite">{n}</output>
      <Button type="button" size="sm" className="eng-b" disabled={n >= max} aria-label={more} title={more} onClick={() => onChange(n + 1)}>+</Button>
    </span>
  );
}

export function EngineSteps({ node }: { node: NodeInst }) {
  const nf = calcExprCount(node.params), np = calcParamCount(node.params);
  const set = (patch: Record<string, unknown>, key: string) => useStore.getState().setNodeParams(node.id, patch, key);
  return (
    <div className="eng-steps" data-interactive>
      <Stepper glyph="ƒ" n={nf} min={1} max={Infinity} label={tr('Expressions')} less={tr('Remove the last expression and its pin')} more={tr('Add an expression with a pin of its own')} onChange={(n) => set({ fn: n }, 'fn')} />
      <Stepper glyph="p" n={np} min={0} max={Infinity} label={tr('Parameters')} less={tr('Remove the last parameter and its pins')} more={tr('Add a parameter with a name pin and a value pin')} onChange={(n) => set({ pn: n }, 'pn')} />
    </div>
  );
}

/** The Linear Algebra Engine's counterpart of EngineSteps: same buttons, same place, same look. */
export function LinAlgSteps({ node }: { node: NodeInst }) {
  const items = laItems(node.params);
  const nv = items.filter((i) => i.vec).length, nm = items.length - nv;
  // The module always keeps at least one matrix or vector.
  const lockM = items.length <= 1 && nm === 1, lockV = items.length <= 1 && nv === 1;
  const change = (vec: boolean, n: number) => {
    const have = vec ? nv : nm;
    if (n > have) commitItems(node.id, withNewItem(items, vec));
    else { const k = lastOfKind(items, vec); if (k >= 0) commitItems(node.id, items.filter((_, i) => i !== k)); }
  };
  return (
    <div className="eng-steps" data-interactive>
      <Stepper glyph="M" n={nm} min={lockM ? nm : 0} max={Infinity} label={tr('Matrices')} less={tr('Remove the last matrix')} more={tr('Add a matrix')} onChange={(n) => change(false, n)} />
      <Stepper glyph="v" n={nv} min={lockV ? nv : 0} max={Infinity} label={tr('Vectors')} less={tr('Remove the last vector')} more={tr('Add a vector')} onChange={(n) => change(true, n)} />
    </div>
  );
}
