// Visual QA: one project holding every module, grouped by category. `OUT=/tmp/all.json npx vite-node qa-tools/allnodes.ts`
import fs from 'fs';
import { addNode, emptyGraph } from '../src/core/graph';
import { serializeProject } from '../src/core/project';
import { MODULES, nodeSize } from '../src/core/registry';
import type { Graph } from '../src/core/types';
let g: Graph = emptyGraph();
const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
let x = 24, y = 24, rowH = 0, n = 0, lastCat = '';
const W = Number(process.env.W ?? 1560);
const manifest: string[] = [];
for (const m of MODULES) {
  if (only && !only.includes(m.type)) continue;
  const s = nodeSize(m);
  if (m.category !== lastCat && !only) { x = 24; y += rowH + 36; rowH = 0; lastCat = m.category; }
  if (x + s.w > W) { x = 24; y += rowH + 36; rowH = 0; }
  g = addNode(g, m.type, x, y, {}, undefined, 'n' + n).graph;
  manifest.push(`n${n}|${m.type}|${m.category}|${s.w}x${s.h}|${x},${y}`);
  x += s.w + 36; rowH = Math.max(rowH, s.h); n++;
}
const t = Date.now();
fs.writeFileSync(process.env.OUT ?? '/tmp/all.json', serializeProject({ format: 'nicque', version: 1, id: 'demo', name: 'All', description: '', author: '', created: t, modified: t, graph: g, compounds: {}, view: { x: 0, y: 0, k: 1 } } as any));
fs.writeFileSync('/tmp/all.manifest.txt', manifest.join('\n') + '\n');
console.log(n, 'nodes; canvas height', y + rowH + 24);
