// Shared structure of the faces of the two Engines (Calculus and Linear Algebra), so that they cannot drift apart again:
//
//   EngineFace    the face: a graph pane, one divider and an expression pane, with the stepper row below and the button column on the right
//   EngineDivider the single hairline between the graph and the expressions (drawn only when both are on the face)
//   EngineButtons the column of small buttons up the right-hand edge, in the same slots on both Engines
//
// The geometry lives in nes.css under “Engine faces” (one set of tokens: --eng-gap, --eng-ctl, --eng-gutter, --eng-rule).
// What stays specific to an Engine is what goes *into* the panes: the Calculus expressions, or the Linear Algebra operation.
import type { ReactNode } from 'react';
import { Pressable } from './glass/kit';

/** Distance between neighbouring buttons of the column: the 18 px button and a 3 px gap. */
export const ENGINE_BTN_PITCH = 21;

/** The hairline between the graph and the expressions. Horizontal: the graph is above, the expressions are below. */
export function EngineDivider() {
  return <div className="eng-divider" role="separator" aria-orientation="horizontal" />;
}

const has = (x: ReactNode) => x !== undefined && x !== null && x !== false;

export function EngineFace({ className, graph, expr, graphClassName, exprClassName, ctl, children }: {
  className?: string;
  /** The graph pane's content, or undefined when the graph is not shown. */
  graph?: ReactNode;
  /** The expression pane's content, or undefined when the expressions are not shown. */
  expr?: ReactNode;
  graphClassName?: string;
  exprClassName?: string;
  /** True when the stepper row and the button column are drawn (not in read-only previews): the face keeps the row free. */
  ctl: boolean;
  /** The steppers and the buttons (absolutely positioned over the face). */
  children?: ReactNode;
}) {
  const g = has(graph), e = has(expr);
  return (
    <div className={`meter-wrap eng-face${ctl ? ' ctl' : ''}${g && e ? ' split' : g ? ' graph-only' : ' expr-only'}${className ? ` ${className}` : ''}`}>
      <div className="eng-split">
        {g && <div className={`eng-pane eng-graph${graphClassName ? ` ${graphClassName}` : ''}`}>{graph}</div>}
        {g && e && <EngineDivider />}
        {e && <div className={`eng-pane eng-expr${exprClassName ? ` ${exprClassName}` : ''}`}>{expr}</div>}
      </div>
      {children}
    </div>
  );
}

export type EngineButton = {
  id: string;
  /** Extra class names (“shape”, “dim”, “view”, …). */
  cls?: string;
  /** aria-pressed state, for the toggles; leave undefined for plain buttons. */
  pressed?: boolean;
  label: string;
  onClick: () => void;
  children: ReactNode;
};

/** The button column. `items` are listed from the top of the column to the bottom; the last one sits on the face's bottom edge, the next
 *  one 21 px above it, and so on. A button that is not offered leaves no gap. The order is the same on both Engines:
 *  view / operation type · 2D-3D · shape · full size. */
export function EngineButtons({ items }: { items: (EngineButton | false | null | undefined)[] }) {
  const shown = items.filter(Boolean) as EngineButton[];
  return (
    <>
      {shown.map((b, i) => (
        <Pressable
          key={b.id}
          type="button"
          className={`expand${b.cls ? ` ${b.cls}` : ''}${b.pressed ? ' on' : ''}`}
          style={{ bottom: (shown.length - 1 - i) * ENGINE_BTN_PITCH }}
          data-interactive
          aria-pressed={b.pressed}
          aria-label={b.label}
          title={b.label}
          onClick={b.onClick}
        >
          {b.children}
        </Pressable>
      ))}
    </>
  );
}
