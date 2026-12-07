// The inspector control for an equation setting: the NES structured editor instead of a plain text box.
// It reads the stored structure (or, for an old project, parses the stored text) and writes both the text and the structure back.
import { useMemo } from 'react';
import { NesField } from '../nes/NesUI';
import { decodeRows, encodeRows } from '../nes/store';
import { refsInRows } from '../nes/model';
import { analyseRow } from '../core/equation';
import { readSpan } from '../core/qtyamount';
import { tr } from '../i18n';
import type { ParamDef } from '../core/types';

export function NesParam({ p, value, companion, onChange, check, vars = false }: { p: Extract<ParamDef, { kind: 'text' }>; value: unknown; companion?: unknown; onChange: (v: unknown) => void; check?: boolean; /** The setting takes variables: offer them while a name is typed, and report the references the expressions hold. */ vars?: boolean; refs?: readonly string[] }) {
  const text = String(value ?? '');
  const rows = useMemo(() => decodeRows(text, companion), [text, companion]);
  // The same decision the node makes (analyseRow): data to show and constructs that are only drawn are not mistakes.
  const errors = useMemo(() => (p.duration ? rows.map((r) => (r.length ? (() => { const a = readSpan(text, companion); return a.ok ? undefined : tr(a.error); })() : undefined)) : check || p.scalar ? rows.map((r) => { const info = analyseRow(r, { vars: !p.scalar }); return info.kind === 'error' ? tr(info.error) : undefined; }) : undefined), [rows, check, p.scalar, p.duration, text, companion]);
  return (
    <NesField rows={rows} multi={!!p.nesMulti} label={p.label} errors={errors} time={!!p.duration}
      vars={vars} onChange={(next) => {
        const keep = p.nesMulti ? next : next.slice(0, 1);
        const enc = encodeRows(keep);
        onChange({ text: enc.text, json: enc.json, ...(vars ? { refs: refsInRows(keep) } : {}) });
      }} />
  );
}
