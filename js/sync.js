// Синхронизация через Firebase Realtime Database.
// Данные семьи хранятся в families/{familyId}/v2/{collection}/{id}.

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

  unsubs.push(onValue(ref(db, '.info/serverTimeOffset'), (snap) => store.setClockOffset(Number(snap.val()) || 0)));
  unsubs.push(onValue(ref(db, '.info/connected'), (snap) => {
    connected = !!snap.val();
    if (connected) { setStatus('online'); flush(); } else if (state.status !== 'error') setStatus(navigator.onLine ? 'connecting' : 'offline');
  }));

  unsubs.push(onValue(root, (snap) => {
    const remote = snap.val() || {};
    store.applyRemote(remote);
    uploadPendingPhotos();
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

// ---------- Фото желаний ----------
// Лежат отдельно от данных (families/{fid}/photos/{id}), грузятся только когда нужны и кэшируются на телефоне.

const PHOTO_KEY = (id) => `budget.photo.${id}`;
const PENDING_KEY = 'budget.photo.pending';
const photoMem = new Map();
const pendingPhotos = () => { try { return JSON.parse(localStorage.getItem(PENDING_KEY) || '[]'); } catch { return []; } };
const setPending = (ids) => localStorage.setItem(PENDING_KEY, JSON.stringify([...new Set(ids)]));

function cachePhoto(id, at, d) {
  photoMem.set(id, { at, d });
  try {
    if (d) localStorage.setItem(PHOTO_KEY(id), JSON.stringify({ at, d })); else localStorage.removeItem(PHOTO_KEY(id));
  } catch { /* память телефона заполнена — останется только в базе */ }
}
function cachedPhoto(id) {
  if (photoMem.has(id)) return photoMem.get(id);
  try { const x = JSON.parse(localStorage.getItem(PHOTO_KEY(id)) || 'null'); if (x) photoMem.set(id, x); return x; } catch { return null; }
}

/** Сохранить (d — dataURL) или удалить (d = null) фото желания. Без сети — отправится позже. */
export async function savePhoto(id, at, d) {
  cachePhoto(id, at, d);
  if (!familyId()) return;
  setPending([...pendingPhotos(), id]);
  await uploadPendingPhotos();
}
async function uploadPendingPhotos() {
  const ids = pendingPhotos();
  if (!ids.length || !familyId()) return;
  try {
    await loadSdk();
    const { db, ref, set } = fb;
    for (const id of ids) {
      const c = cachedPhoto(id);
      await set(ref(db, `families/${familyId()}/photos/${id}`), c?.d ? { d: c.d, at: c.at } : null);
      setPending(pendingPhotos().filter((x) => x !== id));
    }
  } catch (e) { console.warn('Фото не отправилось, попробуем позже', e); }
}

/** Фото желания: из кэша, если версия та же, иначе из базы. */
export async function loadPhoto(id, at) {
  const c = cachedPhoto(id);
  if (c?.d && (!at || c.at === at)) return c.d;
  if (!familyId() || !navigator.onLine) return c?.d || null;
  try {
    await loadSdk();
    const { db, ref, get } = fb;
    const snap = await get(ref(db, `families/${familyId()}/photos/${id}`));
    const v = snap.val();
    if (v?.d) { cachePhoto(id, v.at, v.d); return v.d; }
  } catch (e) { console.warn('Фото не загрузилось', e); }
  return c?.d || null;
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
