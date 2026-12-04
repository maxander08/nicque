// The vectors wired into the Linear Algebra Engine, drawn as arrows from the origin: on a plane (2D) or in space (3D, the same orthographic
// view as the Calculus Engine's surfaces). Plain SVG with the NES Mono class for its labels, like every other graph.
import { memo, useMemo } from 'react';
import { CURVE_COLORS } from './EquationPlot';
import { fmtNum } from '../core/util';
import { tr } from '../i18n';
import '../nes/nes.css';

export interface PlotVector { name: string; comps: number[] }
const W = 200, H = 132;
const niceMax = (m: number) => { const e = Math.pow(10, Math.floor(Math.log10(m))), f = m / e; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * e; };

export const VectorPlot = memo(function VectorPlot({ vectors, dim }: { vectors: PlotVector[]; dim: '2d' | '3d' }) {
  const three = dim === '3d';
  const g = useMemo(() => {
    const pts = vectors.map((v) => ({ name: v.name, p: [v.comps[0] ?? 0, v.comps[1] ?? 0, three ? (v.comps[2] ?? 0) : 0] as [number, number, number] }));
    const R = niceMax(Math.max(1e-9, ...pts.flatMap((v) => v.p.map(Math.abs))) * 1.08);
    const az = -0.62, el = 0.5, ca = Math.cos(az), sa = Math.sin(az), ce = Math.cos(el), se = Math.sin(el);
    const sc = three ? 46 / R : Math.min(W / 2 - 22, H / 2 - 14) / R;
    const P = (x: number, y: number, z: number): [number, number] => {
      if (!three) return [W / 2 + x * sc, H / 2 - y * sc];
      const x1 = x * ca - y * sa, y1 = x * sa + y * ca;
      return [W / 2 + x1 * sc, H / 2 + 6 - (y1 * se + z * ce) * sc];
    };
    return { pts, R, P };
  }, [vectors, three]);
  const { pts, R, P } = g;
  const o = P(0, 0, 0);
  const axes: { n: string; a: [number, number]; b: [number, number] }[] = [
    { n: 'x', a: P(-R, 0, 0), b: P(R, 0, 0) }, { n: 'y', a: P(0, -R, 0), b: P(0, R, 0) },
    ...(three ? [{ n: 'z', a: P(0, 0, -R), b: P(0, 0, R) }] : []),
  ];
  const title = vectors.map((v) => `${v.name} = (${v.comps.map((c) => fmtNum(c, 3)).join(', ')})`).join('; ');
  return (
    <svg className="art la-vplot nes-graph" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={tr('{n}D graph of {title}', { n: three ? 3 : 2, title })}>
      <title>{title}</title>
      {axes.map((a) => (
        <g key={a.n}>
          <line x1={a.a[0]} y1={a.a[1]} x2={a.b[0]} y2={a.b[1]} stroke="#8a8a8a" strokeOpacity={0.55} strokeWidth={1} />
          <text className="nes-t" x={a.b[0] + 3} y={a.b[1] - 3} fontSize={8} fill="#a8a8a8">{a.n}</text>
        </g>
      ))}
      <text className="nes-t" x={P(R, 0, 0)[0]} y={P(R, 0, 0)[1] + 10} fontSize={6.5} fill="#8a8a8a" textAnchor="middle">{fmtNum(R, 2)}</text>
      {pts.map((v, i) => {
        const c = CURVE_COLORS[i % CURVE_COLORS.length], t = P(v.p[0], v.p[1], v.p[2]);
        const dx = t[0] - o[0], dy = t[1] - o[1], len = Math.hypot(dx, dy) || 1, ux = dx / len, uy = dy / len, hl = Math.min(8, len * 0.5);
        const hx = (s: number) => t[0] - hl * (ux * Math.cos(s) - uy * Math.sin(s)), hy = (s: number) => t[1] - hl * (uy * Math.cos(s) + ux * Math.sin(s));
        const foot = three ? P(v.p[0], v.p[1], 0) : null;
        return (
          <g key={i} stroke={c} fill="none" strokeWidth={1.6} strokeLinejoin="miter">
            {foot && <path d={`M ${t[0]} ${t[1]} L ${foot[0]} ${foot[1]} L ${o[0]} ${o[1]}`} strokeWidth={0.8} strokeDasharray="2 2" strokeOpacity={0.6} />}
            <line x1={o[0]} y1={o[1]} x2={t[0]} y2={t[1]} />
            <path d={`M ${hx(0.42)} ${hy(0.42)} L ${t[0]} ${t[1]} L ${hx(-0.42)} ${hy(-0.42)}`} />
            <text className="nes-t" x={t[0] + (ux >= 0 ? 4 : -4)} y={t[1] + (uy > 0 ? 9 : -4)} fontSize={9} fill={c} stroke="none" textAnchor={ux >= 0 ? 'start' : 'end'}>{v.name}</text>
          </g>
        );
      })}
    </svg>
  );
});
