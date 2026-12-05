// Автоматические резервные копии: раз в неделю весь бюджет сохраняется в памяти телефона (IndexedDB),
// хранятся последние 8 копий. Любую можно вернуть (ошиблись, что-то удалили) или скачать файлом.

import * as store from './store.js';
import { idbGet, idbPut, idbDelete } from './db.js';
import { download, today, toISODate } from './utils.js';

const KEEP = 8;
const WEEK = 7 * 864e5;
let cache = null; // список копий для экрана (читается из IndexedDB асинхронно)

const rerender = () => typeof window !== 'undefined' && window.dispatchEvent(new Event('budget:rerender'));

async function readIndex() {
  const index = (await idbGet('backups', 'index')) || [];
  return index.sort((a, b) => b.at - a.at);
}

/** Сделать копию сейчас. reason: auto — по расписанию, manual — вручную, before-restore — перед восстановлением. */
export async function makeBackup(reason = 'manual') {
  const data = store.snapshotData();
  const count = Object.values(data.transactions || {}).filter((t) => t && !t.deleted).length;
  const at = Date.now();
  const id = 'b_' + at;
  // без IndexedDB копия не сохранится — не делаем вид, что она есть
  await idbPut('backups', id, { at, data }, { required: true });
  let index = [{ id, at, count, reason }, ...(await readIndex())];
  const drop = index.slice(KEEP);
  index = index.slice(0, KEEP);
  for (const d of drop) await idbDelete('backups', d.id).catch(() => {});
  await idbPut('backups', 'index', index);
  store.setLocalQuiet('backupAt', at);
  cache = index;
  return { id, at, count };
}

/** Раз в неделю — тихо, при запуске приложения. */
export async function autoBackup() {
  if (Date.now() - (Number(store.getLocal('backupAt')) || 0) < WEEK) return null;
  if (!store.list('transactions').length) return null;
  try { return await makeBackup('auto'); } catch (e) { console.warn('Резервная копия не сохранилась', e); return null; }
}

/** Список копий для экрана: если ещё не прочитан — прочитать и перерисовать. */
export function backupsList() {
  if (cache === null) {
    cache = 'loading';
    readIndex().then((x) => { cache = x; rerender(); }).catch(() => { cache = []; rerender(); });
  }
  return Array.isArray(cache) ? cache : null;
}

/** Вернуть данные к копии. Перед этим текущее состояние тоже сохраняется — можно передумать. */
export async function restoreBackup(id) {
  const b = await idbGet('backups', id);
  if (!b?.data) throw new Error('Копия не найдена');
  await makeBackup('before-restore');
  return store.restoreSnapshot(b.data);
}

export async function downloadBackup(id) {
  const b = await idbGet('backups', id);
  if (!b?.data) throw new Error('Копия не найдена');
  download(`budget-backup-${toISODate(new Date(b.at)) || today()}.json`,
    JSON.stringify({ app: 'nash-budget', version: 2, exportedAt: new Date(b.at).toISOString(), data: b.data }, null, 2));
}

export const REASONS = { auto: 'еженедельная', manual: 'вручную', 'before-restore': 'перед восстановлением' };
