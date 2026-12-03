// The inspector control for an equation setting: the NES structured editor instead of a plain text box.
// It reads the stored structure (or, for an old project, parses the stored text) and writes both the text and the structure back.
import { useMemo } from 'react';
import { NesField } from '../nes/NesUI';
import { decodeRows, encodeRows } from '../nes/store';
import { toPlain } from '../nes/convert';
import { compileExpr } from '../core/equation';
import { tr } from '../i18n';
import type { ParamDef } from '../core/types';

export function NesParam({ p, value, companion, onChange, check }: { p: Extract<ParamDef, { kind: 'text' }>; value: unknown; companion?: unknown; onChange: (v: unknown) => void; check?: boolean }) {
  const text = String(value ?? '');
  const rows = useMemo(() => decodeRows(text, companion), [text, companion]);
  const errors = useMemo(() => (check ? rows.map((r) => { if (!r.length) return undefined; const c = compileExpr(toPlain(r)); return c.ok ? undefined : tr(c.error); }) : undefined), [rows, check]);
  return (
    <NesField rows={rows} multi={!!p.nesMulti} label={p.label} errors={errors}
      onChange={(next) => {
        const keep = p.nesMulti ? next : next.slice(0, 1);
        const enc = encodeRows(keep);
        onChange({ text: enc.text, json: enc.json });
      }} />
  );
}
