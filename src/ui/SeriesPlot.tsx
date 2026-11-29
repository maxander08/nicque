// The Meter's drawing of a file: a mirrored waveform for sound, a curve for a column of numbers or line lengths, columns for a histogram.
// `detail` is the full-size window (axes, labels); without it the drawing fits inside a node and carries no text.
import { fmtNum } from '../core/util';
import { fmtBytes, fmtDuration } from '../core/files';
import type { FileSeries } from '../core/meterseries';
import { tr } from '../i18n';

const W = 800, H = 380, L = 64, R = 14, T = 12, B = 30;

/** Shorten a number for an axis: 1 200 000 → 1.2 M. */
function short(v: number): string {
  const a = Math.abs(v);
  if (a >= 1e9) return `${fmtNum(v / 1e9, 3)} G`;
  if (a >= 1e6) return `${fmtNum(v / 1e6, 3)} M`;
  if (a >= 1e4) return `${fmtNum(v / 1e3, 3)} k`;
  return fmtNum(v, 3);
}

function waveBars(values: number[], x0: number, x1: number, y0: number, y1: number, maxBars: number): string {
  const n = Math.min(values.length, maxBars);
  const step = values.length / n;
  const mid = (y0 + y1) / 2, half = (y1 - y0) / 2;
  let d = '';
  for (let i = 0; i < n; i++) {
    let m = 0;
    for (let j = Math.floor(i * step); j < Math.max(Math.floor(i * step) + 1, Math.floor((i + 1) * step)); j++) m = Math.max(m, values[j] ?? 0);
    const x = x0 + ((i + 0.5) / n) * (x1 - x0);
    const h = Math.max(0.8, m * half);
    d += `M${x.toFixed(2)} ${(mid - h).toFixed(2)}V${(mid + h).toFixed(2)}`;
  }
  return d;
}

export function SeriesPlot({ series, detail = false }: { series: FileSeries; detail?: boolean }) {
  const { shape, values } = series;
  if (!values.length) return <svg className="art" viewBox="0 0 100 40" aria-hidden="true"><line x1="0" y1="20" x2="100" y2="20" stroke="currentColor" opacity=".25" /></svg>;
  const hi = Math.max(...values, 1e-9), lo = shape === 'line' ? Math.min(...values) : 0;

  if (!detail) {
    // Node face: 100 × 40, drawn to fill whatever size the node gives it.
    if (shape === 'wave') {
      return (
        <svg className="art meter" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true">
          <path d={waveBars(values, 1, 99, 3, 37, 56)} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        </svg>
      );
    }
    if (shape === 'bars') {
      const n = values.length;
      return (
        <svg className="art meter" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true">
          {values.map((v, i) => <rect key={i} x={(i / n) * 100 + 0.25} width={100 / n - 0.5} y={37 - (v / hi) * 33} height={(v / hi) * 33 + 0.4} fill="currentColor" opacity=".9" />)}
        </svg>
      );
    }
    const span = hi - lo || 1;
    const pts = values.map((v, i) => `${values.length < 2 ? 0 : (i / (values.length - 1)) * 100},${37 - ((v - lo) / span) * 33}`).join(' ');
    return <svg className="art meter" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true"><polyline points={pts} fill="none" stroke="currentColor" strokeWidth="1.4" vectorEffect="non-scaling-stroke" strokeLinejoin="round" /></svg>;
  }

  const px0 = L, px1 = W - R, py0 = T, py1 = H - B;
  const grid = [0, 0.25, 0.5, 0.75, 1];
  const label = tr(series.label);
  let body;
  let yTicks: { y: number; text: string }[];
  let xLeft = '', xRight = '';
  if (shape === 'wave') {
    body = <path d={waveBars(values, px0, px1, py0, py1, 160)} fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" />;
    yTicks = [{ y: py0, text: '+1' }, { y: (py0 + py1) / 2, text: '0' }, { y: py1, text: '−1' }];
    xLeft = '0:00'; xRight = series.span ? fmtDuration(series.span) : tr('end');
  } else if (shape === 'bars') {
    const n = values.length, bw = (px1 - px0) / n;
    const bytes = series.unit === 'bytes' && series.label === 'Entry size';
    body = <>{values.map((v, i) => <rect key={i} x={px0 + i * bw + 1} width={Math.max(1, bw - 2)} y={py1 - (v / hi) * (py1 - py0)} height={(v / hi) * (py1 - py0)} fill="#fff" opacity=".9" />)}</>;
    yTicks = grid.map((f) => ({ y: py1 - f * (py1 - py0), text: short(hi * f) }));
    if (series.label === 'Brightness') { xLeft = tr('dark'); xRight = tr('light'); }
    else if (series.label === 'Byte values') { xLeft = '00'; xRight = 'FF'; }
    else if (bytes) { xLeft = tr('first'); xRight = tr('last'); }
  } else {
    const span = hi - lo || 1;
    const flat = hi === lo;
    const y = (v: number) => (flat ? (py0 + py1) / 2 : py1 - ((v - lo) / span) * (py1 - py0));
    const pts = values.map((v, i) => `${px0 + (values.length < 2 ? 0 : (i / (values.length - 1)) * (px1 - px0))},${y(v)}`).join(' ');
    body = <polyline points={pts} fill="none" stroke="#fff" strokeWidth="1.8" strokeLinejoin="round" />;
    yTicks = grid.map((f) => ({ y: py1 - f * (py1 - py0), text: short(lo + span * f) }));
    xLeft = tr('start'); xRight = tr('end');
  }
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} className="meter-hist">
      {yTicks.map((t, i) => <g key={i}><line x1={px0} x2={px1} y1={t.y} y2={t.y} stroke="#fff" strokeOpacity={i === 0 || i === yTicks.length - 1 ? 0.28 : 0.12} /><text x={px0 - 8} y={t.y + 4} textAnchor="end" fontSize="12" fill="#fff" fillOpacity="0.7">{t.text}</text></g>)}
      {body}
      <text x={px0} y={H - 8} fontSize="12" fill="#fff" fillOpacity="0.55">{xLeft}</text>
      <text x={px1} y={H - 8} fontSize="12" textAnchor="end" fill="#fff" fillOpacity="0.55">{xRight}</text>
    </svg>
  );
}

/** The figures under the full-size drawing. */
export function seriesFacts(series: FileSeries, fileName: string): [string, string][] {
  const v = series.values;
  const rows: [string, string][] = [[tr('File'), fileName], [tr('Showing'), tr(series.label)]];
  if (series.shape === 'wave') {
    if (series.span) rows.push([tr('Length'), fmtDuration(series.span)]);
    const loud = v.reduce((a, b) => a + b, 0) / Math.max(1, v.length);
    rows.push([tr('Average loudness'), `${Math.round(loud * 100)}%`]);
    rows.push([tr('Peak'), `${Math.round(Math.max(...v) * 100)}%`]);
  } else if (series.shape === 'line') {
    rows.push([tr('Lowest'), fmtNum(Math.min(...v), 6)], [tr('Highest'), fmtNum(Math.max(...v), 6)]);
    if (series.note) rows.push([tr('Count'), tr(series.note.replace(/^\d+\s/, '') === 'lines' ? '{n} lines' : '{n} values', { n: series.note.split(' ')[0] })]);
  } else {
    const total = v.reduce((a, b) => a + b, 0);
    rows.push([tr('Total'), series.unit === 'bytes' && series.label === 'Entry size' ? fmtBytes(total) : fmtNum(total, 6)]);
  }
  return rows;
}
