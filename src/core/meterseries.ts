// What a Meter can plot from a file. Pure data, no DOM. The runtime (runtime/files.ts) measures the things that need the file's bytes
// (an audio waveform, a spreadsheet column, the sizes inside an archive, a byte histogram) and keeps them on the file's info; the
// things that can be worked out from what is already known (the lines of a text, the brightness of a picture) are worked out here.
import type { FileInfo, FileKindId } from './files';
import { parseDelimited } from './formats';

export interface FileSeries {
  /** wave: a mirrored waveform (values are peaks, 0..1). line: a curve through the values. bars: a histogram. */
  shape: 'wave' | 'line' | 'bars';
  values: number[];
  /** What is plotted, in English: “Waveform”, “Line length”… */
  label: string;
  /** Unit of the values for line and bars, when it has one: “characters”, “bytes”. */
  unit?: string;
  /** Wave: the seconds the waveform spans. */
  span?: number;
  /** A short text for the title row of the node: the length of a recording, the number of lines. */
  note?: string;
}

/** Resample to at most n values, keeping the biggest value of each slice so peaks are never lost. */
export function peaksOf(values: ArrayLike<number>, n: number): number[] {
  const len = values.length;
  if (len <= n) return Array.from(values);
  const out: number[] = new Array(n);
  for (let i = 0; i < n; i++) {
    const a = Math.floor((i * len) / n), b = Math.max(a + 1, Math.floor(((i + 1) * len) / n));
    let m = 0;
    for (let j = a; j < b; j++) m = Math.max(m, values[j]);
    out[i] = m;
  }
  return out;
}

const isNum = (s: string) => s.trim() !== '' && Number.isFinite(Number(s.replace(/[, ]/g, '')));

/** The first column of a table that is mostly numbers: [header, values]. */
export function firstNumericColumn(rows: string[][]): { header: string; values: number[] } | null {
  if (rows.length < 3) return null;
  const width = Math.min(60, Math.max(...rows.map((r) => r.length)));
  const head = rows[0];
  const body = rows.slice(1, 5001);
  for (let c = 0; c < width; c++) {
    const cells = body.map((r) => r[c] ?? '').filter((s) => s.trim() !== '');
    if (cells.length < 2 || cells.filter(isNum).length / cells.length < 0.8) continue;
    const values = cells.filter(isNum).map((s) => Number(s.replace(/[, ]/g, '')));
    return { header: (head[c] ?? '').trim() || `${c + 1}`, values };
  }
  return null;
}

const LINE_KINDS = new Set<FileKindId>(['text', 'document', 'web', 'presentation', 'spreadsheet']);

/** A histogram of picture brightness, 0 (black) to 255 (white), in 64 bins. */
function brightness(img: NonNullable<FileInfo['image']>): number[] {
  const bins = new Array<number>(64).fill(0);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 8) continue;
    bins[Math.min(63, ((0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 4) | 0)]++;
  }
  return bins;
}

/** The series a Meter plots for a file of this kind, or undefined when there is nothing to plot. */
export function meterSeriesOf(kind: FileKindId, info: FileInfo): FileSeries | undefined {
  if (info.series) return info.series;
  if (kind === 'image' && info.image) return { shape: 'bars', values: brightness(info.image), label: 'Brightness' };
  if (info.text !== undefined && LINE_KINDS.has(kind)) {
    if (kind === 'spreadsheet' && info.ext === 'csv') {
      const col = firstNumericColumn(parseDelimited(info.text));
      if (col) return { shape: 'line', values: peaksOf(col.values, 400), label: col.header, note: `${col.values.length} values` };
    }
    const lens = info.text.split(/\r\n|\r|\n/).map((l) => l.length);
    if (lens.length < 2) return undefined;
    return { shape: 'line', values: peaksOf(lens, 240), label: 'Line length', unit: 'characters', note: `${lens.length} lines` };
  }
  return undefined;
}
