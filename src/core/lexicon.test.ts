// Contract tests for the visible vocabulary (src/core/lexicon.ts): visible names changed, internal identifiers and saved
// data did not, legacy names still find their module, and retired words stay out of the visible interface.
import { afterEach, describe, expect, it } from 'vitest';
import { addNode, connect, emptyGraph } from './graph';
import { CATEGORY_LABEL, LEGACY_ALIASES, RENAMED, RETIRED_TERMS, catLabel, catTag } from './lexicon';
import { newProject, decodeShare, encodeShare, parseProjectJSON, serializeProject } from './project';
import { CATEGORIES, MODULES, getDef } from './registry';
import { findCategory, findModules } from '../gosling/knowledge';
import { setActiveLang, trIn } from '../i18n';
import { zhHans } from '../i18n/zh-Hans';
import { zhHant } from '../i18n/zh-Hant';

afterEach(() => setActiveLang('en'));

const byType = (t: string) => MODULES.find((m) => m.type === t)!;

describe('lexicon: internal identifiers are stable', () => {
  it('keeps every internal category value (they are what saved data and code branch on)', () => {
    expect([...CATEGORIES].slice(0, 4)).toEqual(['Sensor', 'Nucleus', 'Third-Party Nucleus', 'Behavior']);
  });
  it('keeps the module id of every renamed module', () => {
    for (const id of Object.keys(RENAMED)) expect(byType(id), id).toBeDefined();
  });
  it('each visible rename matches the module definition', () => {
    for (const [id, r] of Object.entries(RENAMED)) {
      if (id === 'by') { expect(byType(id).caption).toBe('Credit'); continue; }
      expect(byType(id).name, id).toBe(r.name);
      expect(r.basis.length, `${id} needs a stated basis`).toBeGreaterThan(20);
    }
  });
  it('Display does not collide with another module name', () => {
    expect(MODULES.filter((m) => m.name === 'Display').map((m) => m.type)).toEqual(['projector']);
  });
});

describe('lexicon: visible category names', () => {
  it('maps the four renamed sections', () => {
    expect(catLabel('Sensor')).toBe('Inputs');
    expect(catLabel('Nucleus')).toBe('Models');
    expect(catLabel('Third-Party Nucleus')).toBe('Connected services');
    expect(catLabel('Behavior')).toBe('Outputs');
    expect(catTag('Sensor')).toBe('Input');
    expect(catLabel('Quantities')).toBe('Quantities');
  });
  it('is translated in zh-Hans and zh-Hant for every label', () => {
    for (const { plural, singular } of Object.values(CATEGORY_LABEL).filter(Boolean) as { plural: string; singular: string }[]) {
      for (const k of [plural, singular]) {
        expect(zhHans[k], `zh-Hans ${k}`).toBeTruthy();
        expect(zhHant[k], `zh-Hant ${k}`).toBeTruthy();
      }
    }
    setActiveLang('zh-Hans');
    expect(catLabel('Nucleus')).toBe('模型');
    setActiveLang('zh-Hant');
    expect(catLabel('Behavior')).toBe('輸出');
  });
});

describe('lexicon: legacy names stay searchable', () => {
  it('library search keywords contain every legacy alias', () => {
    for (const id of Object.keys(RENAMED)) {
      const hay = ` ${byType(id).keywords ?? ''} `.toLowerCase();
      for (const a of LEGACY_ALIASES[id]) expect(hay, `${id}: ${a}`).toContain(` ${a} `);
    }
  });
  it('Gosling still resolves old names to the same module', () => {
    const type = (s: string) => findModules(s).map((m) => m.def.type);
    expect(type('add a projector')).toContain('projector');
    expect(type('add a display')).toContain('projector');
    expect(type('use a plastic nerve')).toContain('plastic');
    expect(type('firing rate control')).toContain('firing');
    expect(type('add a range map')).toContain('plastic');
  });
  it('Gosling understands the new and the old section words', () => {
    expect(findCategory('list the inputs')).toBe('Sensor');
    expect(findCategory('list the sensors')).toBe('Sensor');
    expect(findCategory('which models are there')).toBe('Nucleus');
    expect(findCategory('the outputs')).toBe('Behavior');
  });
});

describe('lexicon: saved programs and share codes written under the old names still load', () => {
  const renamedIds = ['projector', 'plastic', 'hyponerve', 'hypernerve', 'firing', 'nap', 'vital', 'by'];
  it('round-trips a project that uses every renamed module through JSON and an NS1. share code', () => {
    let g = emptyGraph();
    const ids: string[] = [];
    renamedIds.forEach((t, i) => { const r = addNode(g, t, 40 + i * 200, 40); g = r.graph; ids.push(r.id); });
    const p = { ...newProject('legacy names'), graph: g };
    const viaJson = parseProjectJSON(serializeProject(p));
    expect(viaJson.error).toBeUndefined();
    expect(Object.values(viaJson.project!.graph.nodes).map((n) => n.type)).toEqual(renamedIds);
    const code = encodeShare(p);
    expect(code.startsWith('NS1.')).toBe(true);
    const d = decodeShare(code);
    expect(d.error).toBeUndefined();
    expect(Object.values(d.project!.graph.nodes).map((n) => n.type)).toEqual(renamedIds);
    for (const t of renamedIds) expect(getDef(t, {}, {}), t).toBeDefined();
  });
  it('keeps wiring between renamed modules valid (Range Map → Display)', () => {
    let g = emptyGraph();
    const a = addNode(g, 'plastic', 0, 0); g = a.graph;
    const b = addNode(g, 'projector', 300, 0); g = b.graph;
    const r = connect(g, a.id, 'out', b.id, 'in');
    expect(r.error).toBeUndefined();
  });
});

describe('lexicon: retired words are not visible', () => {
  const visible = (): string[] => MODULES.flatMap((m) => [m.name, m.caption, m.doc.summary, m.doc.runtime ?? '', ...(m.doc.examples ?? []), ...m.params.flatMap((p) => [p.label, p.doc])]);
  it('no module name, caption, summary, example or setting text uses a retired term', () => {
    for (const text of visible()) for (const term of RETIRED_TERMS) expect(text, `“${term}” in: ${text.slice(0, 80)}`).not.toContain(term);
  });
  it('the Chinese dictionaries no longer call modules by the retired names', () => {
    for (const dict of [zhHans, zhHant]) {
      for (const bad of ['投影器', '投影仪', '投影儀', '可塑神经', '可塑神經', '低神经', '超神经', '核团', '核團', '署名标记']) {
        const hit = Object.entries(dict).find(([, v]) => v.includes(bad));
        expect(hit, `${bad} in ${hit?.[0]}`).toBeUndefined();
      }
    }
  });
  it('every renamed module is translated under its new name in both Chinese languages', () => {
    for (const r of Object.values(RENAMED)) {
      if (r.name === 'By') continue;
      expect(trIn('zh-Hans', r.name), r.name).not.toBe(r.name);
      expect(trIn('zh-Hant', r.name), r.name).not.toBe(r.name);
    }
  });
});
