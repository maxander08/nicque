import { describe, expect, it } from 'vitest';
import { addNode, emptyGraph, graphBounds } from './graph';
import { getDef, isSquare, nodeDims, nodeSize, portPosition, squareSize } from './registry';
import { decodeShare, encodeShare, newProject, parseProjectJSON, serializeProject } from './project';
import { useStore } from '../state/store';

const calc = (extra: Record<string, unknown> = {}) => {
  const g = addNode(emptyGraph(), 'engine-calculus', 120, 60, { f1: 'x^2' }, undefined, 'c').graph;
  return { ...g, nodes: { ...g.nodes, c: { ...g.nodes.c, ...extra } } };
};

describe('Calculus Engine: square shape', () => {
  it('is the only module that offers the shape', () => {
    const def = getDef('engine-calculus', undefined, {})!;
    expect(def.squarable).toBe(true);
    expect(getDef('meter', undefined, {})!.squarable).toBeUndefined();
  });

  it('keeps the default size, and grows to a square on the longer side', () => {
    const g = calc();
    const def = getDef('engine-calculus', undefined, g.nodes.c.params)!;
    const s = nodeSize(def);
    expect(nodeDims(g.nodes.c, def)).toEqual(s);
    const sq = { ...g.nodes.c, sq: true };
    expect(isSquare(sq, def)).toBe(true);
    expect(nodeDims(sq, def)).toEqual(squareSize(def));
    expect(squareSize(def).w).toBe(squareSize(def).h);
    expect(squareSize(def).w).toBe(Math.max(s.w, s.h));
  });

  it('ignores the flag on a module that is not squarable', () => {
    const g = addNode(emptyGraph(), 'meter', 0, 0, {}, undefined, 'm').graph;
    const def = getDef('meter', undefined, {})!;
    expect(nodeDims({ ...g.nodes.m, sq: true }, def)).toEqual(nodeSize(def));
  });

  it('places pins along the edges of the square shape', () => {
    const g = calc();
    const def = getDef('engine-calculus', undefined, g.nodes.c.params)!;
    const sq = { ...g.nodes.c, sq: true };
    const side = squareSize(def).w;
    const top = portPosition(sq, def, 'eq', 'in')!;
    expect(top.x).toBeCloseTo(sq.x + side / 2);
    expect(top.y).toBe(sq.y);
    const right = portPosition(sq, def, 'value', 'out')!;
    expect(right.x).toBe(sq.x + side);
    const bottom = portPosition(sq, def, 'eq', 'out')!;
    expect(bottom.y).toBe(sq.y + side);
    // while it is moving, the pins follow the size it has reached
    expect(portPosition(sq, def, 'value', 'out', { w: 200, h: side })!.x).toBe(sq.x + 200);
  });

  it('counts in the bounds of the program', () => {
    const def = getDef('engine-calculus', undefined, {})!;
    expect(graphBounds(calc())!.w).toBe(nodeSize(def).w);
    expect(graphBounds(calc({ sq: true }))!.w).toBe(squareSize(def).w);
  });

  it('is saved in the program file and the share link', () => {
    const p = { ...newProject('t'), graph: calc({ sq: true }) };
    expect(parseProjectJSON(serializeProject(p)).project!.graph.nodes.c.sq).toBe(true);
    expect(decodeShare(encodeShare(p)).project!.graph.nodes.c.sq).toBe(true);
    const plain = { ...newProject('t'), graph: calc() };
    expect(parseProjectJSON(serializeProject(plain)).project!.graph.nodes.c.sq).toBeUndefined();
    expect(decodeShare(encodeShare(plain)).project!.graph.nodes.c.sq).toBeUndefined();
    const off = { ...newProject('t'), graph: calc({ disabled: true }) };
    const back = decodeShare(encodeShare(off)).project!.graph.nodes.c;
    expect(back.disabled).toBe(true);
    expect(back.sq).toBeUndefined();
  });

  it('toggles from the store, with undo and redo', () => {
    const st = useStore.getState();
    st.newBlank();
    const id = useStore.getState().addNodeAt('engine-calculus', 0, 0)!;
    const sq = () => !!useStore.getState().project.graph.nodes[id].sq;
    expect(sq()).toBe(false);
    useStore.getState().toggleSquare(id);
    expect(sq()).toBe(true);
    useStore.getState().toggleSquare(id);
    expect(sq()).toBe(false);
    useStore.getState().undo();
    expect(sq()).toBe(true);
    useStore.getState().undo();
    expect(sq()).toBe(false);
    useStore.getState().redo();
    expect(sq()).toBe(true);
    const other = useStore.getState().addNodeAt('meter', 300, 0)!;
    useStore.getState().toggleSquare(other); // not squarable: nothing happens
    expect(useStore.getState().project.graph.nodes[other].sq).toBeUndefined();
  });
});
