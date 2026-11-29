// Синхронизация через Firebase Realtime Database.
// Данные семьи хранятся в families/{familyId}/v2/{collection}/{id}.
// Старые данные (families/{familyId}/transactions и т.п.) один раз импортируются и не изменяются.

import * as store from './store.js';
import { uid, debounce } from './utils.js';

const FIREBASE_VERSION = '10.12.2';
const firebaseConfig = {
  apiKey: 'AIzaSyGdsK93LaWhRGo6PoesvlNAg3jPmntXsQAu',
  authDomain: 'budget-ami.firebaseapp.com',
  databaseURL: 'https://budget-ami-default-rtdb.europe-west1.firebasedatabase.app',
  projectId: 'budget-ami',
  storageBucket: 'budget-ami.firebasestorage.app',
  messagingSenderId: '976854941281',
  appId: '1:976854941281:web:f40e81033cf52d236af420',
};

let fb = null;          // { db, ref, onValue, update, get, off }
let unsubs = [];
let connected = false;
let flushing = false;
let retryTimer = null;

/** status: off | connecting | online | offline | error */
const state = { status: 'off', error: '', lastSync: Number(localStorage.getItem('budget.v2.lastSync')) || 0 };
const listeners = new Set();
const emit = () => listeners.forEach((fn) => fn({ ...state, pending: store.dirtyCount() }));
export const onStatus = (fn) => { listeners.add(fn); fn({ ...state, pending: store.dirtyCount() }); return () => listeners.delete(fn); };
const setStatus = (status, error = '') => { state.status = status; state.error = error; emit(); };

export const familyId = () => store.getLocal('familyId') || '';
export const newFamilyId = () => 'fam_' + uid() + uid();

async function loadSdk() {
  if (fb) return fb;
  const base = `https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}`;
  const [{ initializeApp }, db] = await Promise.all([
    import(`${base}/firebase-app.js`),
    import(`${base}/firebase-database.js`),
  ]);
  const app = initializeApp(firebaseConfig);
  fb = { ...db, db: db.getDatabase(app) };
  return fb;
}

export async function start() {
  stop();
  const fid = familyId();
  if (!fid) { setStatus('off'); return; }
  if (!navigator.onLine) setStatus('offline'); else setStatus('connecting');
  try {
    await loadSdk();
  } catch (e) {
    console.warn('Firebase SDK не загрузился', e);
    setStatus('offline', 'Нет связи с сервером');
    window.addEventListener('online', start, { once: true });
    return;
  }
  const { db, ref, onValue } = fb;
  const root = ref(db, `families/${fid}/v2`);

  unsubs.push(onValue(ref(db, '.info/connected'), (snap) => {
    connected = !!snap.val();
    if (connected) { setStatus('online'); flush(); } else if (state.status !== 'error') setStatus(navigator.onLine ? 'connecting' : 'offline');
  }));

  let first = true;
  unsubs.push(onValue(root, async (snap) => {
    const remote = snap.val() || {};
    if (first) {
      first = false;
      await importLegacyRemote(fid, remote);
    }
    store.applyRemote(remote);
    state.lastSync = Date.now();
    localStorage.setItem('budget.v2.lastSync', String(state.lastSync));
    emit();
    flush();
  }, (err) => {
    console.error('Ошибка чтения Firebase', err);
    setStatus('error', humanError(err));
    // повторим попытку позже (например, после исправления правил доступа)
    clearTimeout(retryTimer);
    retryTimer = setTimeout(() => { if (familyId() && document.visibilityState === 'visible') start(); }, 60000);
  }));
}

export function stop() {
  unsubs.forEach((u) => u());
  unsubs = [];
  connected = false;
}

async function importLegacyRemote(fid, remoteV2) {
  const flag = `legacyImported:${fid}`;
  if (store.getLocal(flag)) return;
  try {
    const { db, ref, get } = fb;
    const [tx, goals, cats, del] = await Promise.all(
      ['transactions', 'goals', 'categories', 'deletedTransactions'].map((k) => get(ref(db, `families/${fid}/${k}`)).then((s) => s.val()).catch(() => null)),
    );
    if (tx || goals || cats) {
      const n = store.importLegacy({ transactions: tx, goals, categories: cats, deletedMap: del || {} });
      if (n) console.info(`Импортировано из старой версии: ${n}`);
    }
    store.setLocal(flag, Date.now());
  } catch (e) {
    console.warn('Импорт старых данных не удался', e);
  }
}

/** Отправить накопленные локальные изменения. */
export async function flush() {
  if (!fb || !connected || flushing || !familyId()) { emit(); return; }
  const entries = store.getDirty();
  if (!entries.length) { emit(); return; }
  flushing = true;
  try {
    const { db, ref, update } = fb;
    // порциями, чтобы не упереться в лимиты размера запроса
    for (let i = 0; i < entries.length; i += 400) {
      const chunk = entries.slice(i, i + 400);
      const patch = {};
      for (const e of chunk) patch[`${e.col}/${e.id}`] = clean(e.item);
      await update(ref(db, `families/${familyId()}/v2`), patch);
      store.markClean(chunk);
    }
    state.lastSync = Date.now();
    localStorage.setItem('budget.v2.lastSync', String(state.lastSync));
    if (state.status !== 'online') setStatus('online'); else emit();
  } catch (e) {
    console.error('Ошибка отправки', e);
    setStatus('error', humanError(e));
  } finally {
    flushing = false;
  }
  if (store.dirtyCount() && state.status === 'online') schedule();
}

// Firebase не принимает undefined
const clean = (o) => JSON.parse(JSON.stringify(o));

function humanError(e) {
  const msg = String(e?.code || e?.message || e);
  if (/permission/i.test(msg)) return 'Сервер отклонил доступ. Проверьте правила базы Firebase (см. README).';
  return msg;
}

export const schedule = debounce(flush, 400);

export async function setFamily(fid) {
  store.setLocal('familyId', fid);
  store.markAllDirty();
  await start();
}

export function leaveFamily() {
  stop();
  store.setLocal('familyId', '');
  setStatus('off');
}

store.subscribe(() => { if (store.dirtyCount()) schedule(); else emit(); });
window.addEventListener('online', () => { if (familyId() && !unsubs.length) start(); else flush(); });
window.addEventListener('offline', () => setStatus('offline'));
document.addEventListener('visibilitychange', () => { if (!document.hidden) flush(); });
