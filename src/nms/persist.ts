// NMS — the small store behind the metro-line cache: the browser's localStorage under `ns:` keys (the same pattern as the program's own storage in
// state/storage.ts), with a handful of rules of its own: entries have an age, the store never holds more than a few of them, and a full or unavailable
// storage is never an error (the cache simply does less).

export interface KV {
  get(key: string): string | null;
  /** True when the value was stored. */
  set(key: string, value: string): boolean;
  remove(key: string): void;
  keys(prefix: string): string[];
}

/** localStorage as a KV, or null when the browser has none (private mode, file:// restrictions, tests without a DOM). */
export function browserKV(): KV | null {
  let ls: Storage;
  try {
    ls = globalThis.localStorage;
    if (!ls) return null;
    ls.setItem('__ns_probe', '1');
    ls.removeItem('__ns_probe');
  } catch { return null; }
  return {
    get: (k) => { try { return ls.getItem(k); } catch { return null; } },
    set: (k, v) => { try { ls.setItem(k, v); return true; } catch { return false; } },
    remove: (k) => { try { ls.removeItem(k); } catch { /* ignore */ } },
    keys: (p) => { try { const out: string[] = []; for (let i = 0; i < ls.length; i++) { const k = ls.key(i); if (k && k.startsWith(p)) out.push(k); } return out; } catch { return []; } },
  };
}

/** A KV in memory (tests, and the fallback where there is no storage). */
export function memoryKV(): KV {
  const m = new Map<string, string>();
  return {
    get: (k) => m.get(k) ?? null,
    set: (k, v) => { m.set(k, v); return true; },
    remove: (k) => { m.delete(k); },
    keys: (p) => [...m.keys()].filter((k) => k.startsWith(p)),
  };
}
