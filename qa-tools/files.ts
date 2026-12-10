// Visual QA: the File nodes, Displays wired to a few of them, and a row of other node categories. `npx vite-node qa-tools/files.ts` → /tmp/files.json
import fs from 'fs';
import { addNode, connect, emptyGraph } from '../src/core/graph';
import { serializeProject } from '../src/core/project';
import { MODULES, nodeSize } from '../src/core/registry';
import type { Graph } from '../src/core/types';
let g: Graph = emptyGraph();
const files = MODULES.filter((m) => m.category === 'Files');
const man: string[] = [];
files.forEach((m, i) => { const x = 24 + (i % 4) * 180, y = 24 + Math.floor(i / 4) * 240; g = addNode(g, m.type, x, y, {}, undefined, 'f' + i).graph; man.push(`f${i}|${m.type}`); });
['file-audio', 'file-image', 'file-video', 'file-pdf'].forEach((t, k) => {
  const i = files.findIndex((m) => m.type === t);
  const x = 24 + (i % 4) * 180, y = 24 + Math.floor(i / 4) * 240 + 150;
  g = addNode(g, 'projector', 760 + k * 180, 24, {}, undefined, 'd' + k).graph;
  const out = files[i].outputs[0].id;
  const r = connect(g, 'f' + i, out, 'd' + k, 'in'); if (r.error) console.log('wire', t, r.error); else g = r.graph;
});
['switch', 'color', 'haptic', 'notify', 'light', 'timer', 'clock', 'logic-variables', 'comment', 'alarm', 'stopwatch', 'qty-time'].forEach((t, k) => {
  g = addNode(g, t, 24 + (k % 6) * 200, 1000 + Math.floor(k / 6) * 230, {}, undefined, 'x' + k).graph;
});
const t = Date.now();
fs.writeFileSync('/tmp/files.json', serializeProject({ format: 'nicque', version: 1, id: 'demo', name: 'Files', description: '', author: '', created: t, modified: t, graph: g, compounds: {}, view: { x: 0, y: 0, k: 1 } } as any));
fs.writeFileSync('/tmp/files.manifest.txt', man.join('\n') + '\n');
