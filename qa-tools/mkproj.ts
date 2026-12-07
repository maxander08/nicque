// Generates a demo project for visual QA (not shipped in the app): `npx vite-node qa-tools/mkproj.ts > /tmp/proj.json`
import fs from 'fs';
import { addNode, emptyGraph } from '../src/core/graph';
import { serializeProject } from '../src/core/project';
import type { Graph, Params } from '../src/core/types';
let g: Graph = emptyGraph();
const add = (id: string, type: string, x: number, y: number, p: Params = {}) => { g = addNode(g, type, x, y, p, undefined, id).graph; };
const spec = JSON.parse(process.env.SPEC ?? '[]') as [string, string, number, number, Params][];
for (const s of spec) add(...s);
const t = Date.now();
fs.writeFileSync(process.env.OUT ?? '/tmp/proj.json', serializeProject({ format: 'nicque', version: 1, id: 'demo', name: 'QA', description: '', author: '', created: t, modified: t, graph: g, compounds: {}, view: { x: 40, y: 40, k: 1 } } as any));
