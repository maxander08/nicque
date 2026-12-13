// @vitest-environment jsdom
import './test-env';
// The variable suggestion in the inspector's fields: accepting a suggestion references the variable, dismissing keeps the name as plain text.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Inspector } from './Inspector';
import { VariableAssist } from './VariableAssist';
import { useStore } from '../state/store';
import { parseProjectJSON, serializeProject } from '../core/project';
import { refsOf } from '../core/globals';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const realRect = Element.prototype.getBoundingClientRect;
let host: HTMLDivElement, root: Root, constant = '', mul = '';
const params = (id: string) => useStore.getState().project.graph.nodes[id].params;
const menu = () => document.querySelector<HTMLElement>('[data-var-menu]');
const options = () => [...document.querySelectorAll<HTMLElement>('[data-var-menu] [role="option"]')];
const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!;

async function mount(select: string) {
  await act(async () => { useStore.getState().select([select]); });
  await act(async () => { root.render(<><Inspector /><VariableAssist /></>); });
}
async function type(input: HTMLInputElement, text: string) {
  await act(async () => {
    input.focus();
    setter.call(input, text);
    input.setSelectionRange(text.length, text.length);
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
}
const press = (el: Element, key: string) => act(async () => { el.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); });

beforeEach(async () => {
  // jsdom has no layout: give every box a size so the list has something to attach to
  Element.prototype.getBoundingClientRect = function () { return { left: 20, top: 100, right: 320, bottom: 134, width: 300, height: 34, x: 20, y: 100, toJSON() { return this; } } as DOMRect; };
  useStore.getState().newBlank();
  await act(async () => {
    useStore.getState().addNodeAt('logic-variables', 0, 0, { vn1: 'number', vv1: '100' });
    constant = useStore.getState().addNodeAt('constant', 300, 0, { kind: 'text', value: '' }) ?? '';
    mul = useStore.getState().addNodeAt('mul', 600, 0) ?? '';
  });
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => {
  Element.prototype.getBoundingClientRect = realRect;
  await act(async () => { root.unmount(); });
  host.remove();
});

describe('variable suggestion in a text setting', () => {
  it('offers the variable when its name is typed, and nothing is substituted by the typing alone', async () => {
    await mount(constant);
    const input = host.querySelector<HTMLInputElement>('input[data-var-key="value"]')!;
    expect(input).not.toBeNull();
    await type(input, 'Score: number');
    expect(menu()).not.toBeNull();
    expect(options().map((o) => o.querySelector('.va-name')?.textContent)).toEqual(['number', 'Keep “number” as text']);
    expect(params(constant).value).toBe('Score: number');
    expect(refsOf(params(constant), 'value')).toEqual([]);
  });
  it('Enter accepts: the name becomes a reference, stored with the text in one change', async () => {
    await mount(constant);
    const input = host.querySelector<HTMLInputElement>('input[data-var-key="value"]')!;
    await type(input, 'Score: num');
    expect(options()[0].textContent).toContain('number');
    await press(input, 'Enter');
    expect(menu()).toBeNull();
    expect(params(constant).value).toBe('Score: number');
    expect(refsOf(params(constant), 'value')).toEqual(['number']);
    expect(document.activeElement).toBe(input);
  });
  it('Escape dismisses: the name stays ordinary text and is not a reference, across a save and a load', async () => {
    await mount(constant);
    const input = host.querySelector<HTMLInputElement>('input[data-var-key="value"]')!;
    await type(input, 'number');
    await press(input, 'Escape');
    expect(menu()).toBeNull();
    expect(params(constant).value).toBe('number');
    expect(refsOf(params(constant), 'value')).toEqual([]);
    const back = parseProjectJSON(serializeProject(useStore.getState().project)).project!;
    expect(refsOf(back.graph.nodes[constant].params, 'value')).toEqual([]);
    expect(back.graph.nodes[constant].params.value).toBe('number');
  });
  it('the “keep as text” row (reached with the arrow keys, or tapped) dismisses too', async () => {
    await mount(constant);
    const input = host.querySelector<HTMLInputElement>('input[data-var-key="value"]')!;
    await type(input, 'number');
    await press(input, 'ArrowDown');
    expect(options()[1].getAttribute('aria-selected')).toBe('true');
    await press(input, 'Enter');
    expect(menu()).toBeNull();
    expect(refsOf(params(constant), 'value')).toEqual([]);
    await type(input, 'numbe');
    expect(menu()).not.toBeNull();
    await act(async () => { options()[0].click(); });
    expect(refsOf(params(constant), 'value')).toEqual(['number']);
  });
  it('does not offer number for number2 or mynumber, and drops the reference when the name is edited into another', async () => {
    await mount(constant);
    const input = host.querySelector<HTMLInputElement>('input[data-var-key="value"]')!;
    await type(input, 'number2');
    expect(menu()).toBeNull();
    await type(input, 'mynumber');
    expect(menu()).toBeNull();
    await type(input, 'number');
    await press(input, 'Enter');
    expect(refsOf(params(constant), 'value')).toEqual(['number']);
    await type(input, 'number2');
    expect(refsOf(params(constant), 'value')).toEqual([]);
    expect(params(constant).value).toBe('number2');
  });
  it('is announced as a combobox with an active option while open', async () => {
    await mount(constant);
    const input = host.querySelector<HTMLInputElement>('input[data-var-key="value"]')!;
    await type(input, 'number');
    expect(input.getAttribute('role')).toBe('combobox');
    expect(input.getAttribute('aria-expanded')).toBe('true');
    expect(document.getElementById(input.getAttribute('aria-activedescendant')!)).not.toBeNull();
    await press(input, 'Escape');
    expect(input.hasAttribute('aria-expanded')).toBe(false);
  });
});

describe('variable suggestion in a number setting', () => {
  it('references the variable from a number field, and the value is kept as the name', async () => {
    await mount(mul);
    const input = host.querySelector<HTMLInputElement>('input[data-var-key="factor"]')!;
    expect(input).not.toBeNull();
    await type(input, 'num');
    await press(input, 'Enter');
    expect(params(mul).factor).toBe('number');
    expect(refsOf(params(mul), 'factor')).toEqual(['number']);
    expect(input.value).toBe('number');
  });
  it('a name that is not accepted is not stored as the number', async () => {
    await mount(mul);
    const input = host.querySelector<HTMLInputElement>('input[data-var-key="factor"]')!;
    await type(input, 'number');
    await press(input, 'Escape');
    expect(params(mul).factor).not.toBe('number');
    expect(refsOf(params(mul), 'factor')).toEqual([]);
  });
  it('anchors to the number box that holds the input and its stepper, not to the bare input', async () => {
    await mount(mul);
    const input = host.querySelector<HTMLInputElement>('input[data-var-key="factor"]')!;
    await type(input, 'num');
    expect(input.closest('.num-box')).not.toBeNull();
    expect(menu()).not.toBeNull();
  });
});

describe('fields that name things do not take part', () => {
  it('a variable’s own name field has no suggestion', async () => {
    const v = Object.values(useStore.getState().project.graph.nodes).find((n) => n.type === 'logic-variables')!.id;
    await mount(v);
    const name = host.querySelector<HTMLInputElement>('input[data-var-key]');
    expect(name === null || !name.matches('[id="f-vn1"]')).toBe(true);
    const own = host.querySelector<HTMLInputElement>('#f-vn1');
    if (own) { await type(own, 'number'); expect(menu()).toBeNull(); }
  });
});
