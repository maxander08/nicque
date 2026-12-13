// @vitest-environment jsdom
import '../ui/test-env';
// QA regression: damaged localStorage must never break start-up or the Open dialog.
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, sanitizeSettings } from './store';
import { projects } from './storage';

describe('sanitizeSettings', () => {
  it('keeps valid stored settings', () => {
    const s = { ...DEFAULT_SETTINGS, tickMs: 100, speed: 2, snap: false, glass: false, reduceMotion: true, minimap: false };
    expect(sanitizeSettings(s)).toEqual(s);
  });
  it('rejects ticks and speeds that would freeze or reverse the clock', () => {
    for (const bad of ['abc', 0, -5, NaN, null, 7, 1e9]) expect(sanitizeSettings({ tickMs: bad }).tickMs).toBe(DEFAULT_SETTINGS.tickMs);
    for (const bad of ['fast', 0, -1, NaN, 1e9, 3]) expect(sanitizeSettings({ speed: bad }).speed).toBe(DEFAULT_SETTINGS.speed);
  });
  it('falls back for wrong types, unknown enum values and non-objects', () => {
    expect(sanitizeSettings({ minimap: 'yes', motion: 'zzz', snap: 1 })).toMatchObject({ minimap: DEFAULT_SETTINGS.minimap, reduceMotion: false, snap: DEFAULT_SETTINGS.snap });
    for (const junk of ['hello', [1, 2, 3], null, 5, undefined]) expect(sanitizeSettings(junk)).toEqual(DEFAULT_SETTINGS);
  });
  it('drops unknown keys and normalises the language', () => {
    expect(Object.keys(sanitizeSettings({ evil: 1, __proto__: { x: 1 }, language: 'zh-TW' })).sort()).toEqual(Object.keys(DEFAULT_SETTINGS).sort());
    expect(sanitizeSettings({ language: 'zh-TW' }).language).toBe('zh-Hant');
    expect(sanitizeSettings({ language: 'klingon' }).language).toBe(DEFAULT_SETTINGS.language);
  });
});

describe('saved-programs index', () => {
  it('survives null, non-object and id-less rows', () => {
    localStorage.setItem('ns:index', '[null, 5, "x", {"name":"no id"}, {"id":"b","name":"B","modified":"x","nodes":1}, {"id":"c","name":"C","modified":9,"nodes":2}]');
    const list = projects.list();
    expect(list.map((x) => x.id)).toEqual(['c', 'b']);
    expect(list[1]).toMatchObject({ name: 'B', modified: 0, nodes: 1 });
  });
  it('treats a non-array index as empty', () => {
    localStorage.setItem('ns:index', '{"a":1}');
    expect(projects.list()).toEqual([]);
    localStorage.setItem('ns:index', 'not json');
    expect(projects.list()).toEqual([]);
  });
});
