// TEMPORARY test harness (deleted before the build): mounts the Map and Globe views directly.
import { createRoot } from 'react-dom/client';
import './ui/tokens.css';
import './index.css';
import './ui/shell.css';
import './ui/views.css';
import './ui/typography.css';
import { MapView, GlobeView } from './ui/PlaceViews';
import type { Place } from './core/geo';

const q = new URLSearchParams(location.search);
const lat = Number(q.get('lat') ?? 25.0375), lon = Number(q.get('lon') ?? 121.5637), z = Number(q.get('z') ?? 12);
let place: Place = { query: 'x', name: q.get('name') ?? 'Taipei', label: 'Taipei, Taiwan', lat, lon, bbox: [lat - 0.05, lon - 0.05, lat + 0.05, lon + 0.05], kind: 'point', source: 'coordinates' };
const kind = q.get('kind') ?? 'map';
const mode = q.get('mode') ?? 'street';
const many = Number(q.get('many') ?? 0);
function App() {
  if (many) return <div style={{ display: 'grid', gridTemplateColumns: 'repeat(10,150px)', gap: 4 }}>{Array.from({ length: many }, (_, i) => <div key={i} style={{ width: 150, height: 190 }}>{i % 2 ? <GlobeView place={place} mode={mode} /> : <MapView place={{ ...place, lon: lon + i * 0.01 }} fit={false} zoom={z} mode={mode} />}</div>)}</div>;
  return <div style={{ width: Number(q.get('w') ?? 900), height: Number(q.get('h') ?? 600), margin: 8, display: 'flex', flexDirection: 'column' }}>
    {kind === 'globe' ? <GlobeView place={place} interactive mode={mode} /> : <MapView place={place} fit={false} zoom={z} interactive mode={mode} />}
  </div>;
}
async function start() {
  const gq = q.get('q');
  if (gq) {
    const { networkIo } = await import('./nms/io');
    const { geocode } = await import('./nms/geocoder');
    const p = await geocode(gq, 'en', networkIo());
    if (p) {
      place = p;
      const ring = p.outline?.[0] ?? p.lines?.[0];
      if (q.get('edge') && ring) { const pt = ring[Math.floor(ring.length * Number(q.get('edge')))]; place = { ...p, lon: pt[0], lat: pt[1], bbox: [pt[1] - 0.0005, pt[0] - 0.0005, pt[1] + 0.0005, pt[0] + 0.0005] }; }
      (window as unknown as { __place: Place }).__place = place;
    }
  }
  createRoot(document.getElementById('root')!).render(<App />);
}
if (kind === 'map' || kind === 'globe') void start();

// ---- graph checks: ?kind=graph (window-like layout), ?kind=nodes (node faces in boxes of different shapes) ----
import { PlotView } from './ui/PlotView';
import { Surface3D } from './ui/Surface3D';
import { EquationPlot } from './ui/EquationPlot';
import { GraphToolsSlot } from './ui/useGraphGestures';
import { useState } from 'react';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const plot: any = { xMin: -10, xMax: 10, yMin: -33.6, yMax: 33.6, curves: [{ expr: '3x', ys: Array.from({ length: 200 }, (_, i) => 3 * (-10 + (i * 20) / 199)) }], t: 0, usesT: false };
const nz = 40;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const surf: any = { xMin: -5, xMax: 5, yMin: -5, yMax: 5, zMin: -1, zMax: 1, nx: nz, ny: nz, invalid: 0, surfaces: [{ expr: 'sin(x)*cos(y)', z: Array.from({ length: nz * nz }, (_, k) => Math.sin(-5 + ((k % nz) * 10) / (nz - 1)) * Math.cos(-5 + (Math.floor(k / nz) * 10) / (nz - 1))) }] };
function GraphWin() {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const three = q.get('d') === '3';
  return <div style={{ width: Number(q.get('w') ?? 880), height: Number(q.get('h') ?? 520), margin: 8, border: '1px dashed #555', display: 'flex', flexDirection: 'column', padding: 8, boxSizing: 'border-box' }}>
    <div className="pw-col" style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
      <GraphToolsSlot.Provider value={slot}>
        <div className="graph-full" style={{ flex: '1 1 auto', minHeight: 0 }}>{three ? <Surface3D surf={surf} detail /> : <PlotView plot={plot} />}</div>
      </GraphToolsSlot.Provider>
      <div className="gv-slot" ref={setSlot} />
      <ul className="graph-legend"><li>legend row</li></ul>
    </div>
  </div>;
}
function Nodes() {
  const boxes: [number, number][] = [[240, 120], [120, 240], [200, 200]];
  return <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', margin: 8 }}>{boxes.map(([w, h]) => [<div key={`a${w}`} style={{ width: w, height: h, border: '1px solid #444' }}><Surface3D surf={surf} /></div>, <div key={`b${w}`} style={{ width: w, height: h, border: '1px solid #444' }}><EquationPlot plot={plot} /></div>])}</div>;
}
if (kind === 'graph') createRoot(document.getElementById('root')!).render(<GraphWin />);
if (kind === 'nodes') createRoot(document.getElementById('root')!).render(<Nodes />);
