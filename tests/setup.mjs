// Окружение браузера для тестов в Node: localStorage (с лимитом места), window, navigator.
class MemoryStorage {
  constructor() { this.m = new Map(); this.quota = Infinity; }
  get length() { return this.m.size; }
  key(i) { return [...this.m.keys()][i] ?? null; }
  getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k, v) {
    v = String(v);
    let size = k.length + v.length;
    for (const [a, b] of this.m) if (a !== k) size += a.length + b.length;
    if (size > this.quota) { const e = new Error('QuotaExceededError'); e.name = 'QuotaExceededError'; throw e; }
    this.m.set(k, v);
  }
  removeItem(k) { this.m.delete(k); }
  clear() { this.m.clear(); }
}

const mem = new MemoryStorage();
// Как в браузере: Object.keys(localStorage) отдаёт сохранённые ключи
globalThis.localStorage = new Proxy(mem, {
  ownKeys: (t) => [...t.m.keys()],
  getOwnPropertyDescriptor: (t, k) => (t.m.has(k) ? { enumerable: true, configurable: true, value: t.m.get(k) } : undefined),
  get: (t, k) => (typeof t[k] === 'function' ? t[k].bind(t) : t[k]),
  set: (t, k, v) => { t[k] = v; return true; },
});
globalThis.window = new EventTarget();
Object.defineProperty(globalThis, 'navigator', { value: { onLine: false, userAgent: 'node' }, configurable: true });
