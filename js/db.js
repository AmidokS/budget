// IndexedDB телефона: кэш фото желаний и автоматические резервные копии.
// Там места намного больше, чем в localStorage (5–10 МБ), где живут сами данные бюджета.

const NAME = 'budget';
const VERSION = 2; // 1 — только фото, 2 — ещё и резервные копии
export const STORES = ['photos', 'backups'];

let dbPromise = null;

/** Открыть базу (или null, если IndexedDB недоступна — например, в приватном режиме). */
export function openDb() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve) => {
      if (typeof indexedDB === 'undefined') { resolve(null); return; }
      const req = indexedDB.open(NAME, VERSION);
      req.onupgradeneeded = () => {
        for (const s of STORES) if (!req.result.objectStoreNames.contains(s)) req.result.createObjectStore(s);
      };
      req.onsuccess = () => {
        const db = req.result;
        // другая вкладка открыла новую версию — закроемся, чтобы не мешать
        db.onversionchange = () => { db.close(); dbPromise = null; };
        resolve(db);
      };
      req.onerror = () => { console.warn('IndexedDB недоступна', req.error); resolve(null); };
      req.onblocked = () => console.warn('IndexedDB: открыта старая версия в другой вкладке');
    });
  }
  return dbPromise;
}

/** Одна операция в хранилище: fn(objectStore) возвращает запрос, результат — его result. */
export async function idbDo(store, mode, fn, { required = false } = {}) {
  const db = await openDb();
  if (!db) { if (required) throw new Error('Память телефона для копий недоступна (приватный режим?)'); return null; }
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const req = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

export const idbGet = (store, key) => idbDo(store, 'readonly', (os) => os.get(key));
export const idbPut = (store, key, value, opts) => idbDo(store, 'readwrite', (os) => os.put(value, key), opts);
export const idbDelete = (store, key) => idbDo(store, 'readwrite', (os) => os.delete(key));
