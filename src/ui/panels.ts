// One rule set for the two side panels (Library, Inspector). Every resize path (grabber drag, keyboard, window resize) goes through clampPanel().
// MIN is the narrowest width at which the panel's content still lays out without overlap or clipping (two library columns, three inspector tabs).
// Below MIN − HIDE_SLACK a drag hides the panel instead of leaving a broken in-between state.
export const PANEL = {
  libMin: 272,
  inspMin: 288,
  max: 520,
  /** The workspace between the panels never gets narrower than this. */
  stageMin: 360,
  /** Dragging this far past the minimum width hides the panel on release. */
  hideSlack: 96,
  /** Keyboard step; Shift multiplies it. */
  step: 16,
} as const;

export type PanelSide = 'left' | 'right';

export const panelMin = (side: PanelSide) => (side === 'left' ? PANEL.libMin : PANEL.inspMin);

/** Largest width this panel may take: the cap, and whatever leaves the workspace its minimum next to the other open panel. */
export function panelMax(side: PanelSide, viewport: number, otherOpenWidth: number): number {
  return Math.max(panelMin(side), Math.min(PANEL.max, viewport - otherOpenWidth - PANEL.stageMin));
}

export function clampPanel(side: PanelSide, w: number, viewport: number, otherOpenWidth: number): number {
  return Math.round(Math.max(panelMin(side), Math.min(panelMax(side, viewport, otherOpenWidth), w)));
}
