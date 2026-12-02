// Импорт выписки из банка (CSV: mBank, PKO, ING, Santander, Pekao, Millennium, Revolut…).
// Файл разбирается на телефоне, никуда не отправляется. Категории угадываются по магазину,
// уже внесённые вручную операции (та же сумма ±2 дня) помечаются дублями и не добавляются.

import * as store from './store.js';
import { toast, icon, haptic } from './ui.js';
import { card } from './view-kit.js';
import { celebrate } from './fx.js';
import { decodeBytes, parseStatement, findDuplicate } from './importer.js';
import { guessCategory, merchantKeys } from './categorize.js';
import { learnedCategories } from './forms.js';
import { rate } from './rates.js';
import { esc, money, hash, shortDate, plural, CURRENCIES } from './utils.js';

let st = null; // { name, text, parsed, rows, person, wallet, filter }
const rerender = () => window.dispatchEvent(new Event('budget:rerender'));
const KNOWN = new Set(CURRENCIES.map((c) => c.code));

const back = `<div class="row gap"><button class="icon-btn" data-action="back" data-to="settings" aria-label="Назад">${icon('left')}</button><h2 style="font-size:20px;font-weight:720">Импорт выписки</h2></div>`;

/** Строки выписки → черновики операций: сумма в злотых, категория, дубль ли. */
function prepare(parsed, person) {
  const all = store.list('transactions');
  const used = new Set();
  const seen = new Map();
  const learned = learnedCategories();
  const cats = { expense: store.categories('expense'), income: store.categories('income') };
  return parsed.rows.map((r, i) => {
    const type = r.amount < 0 ? 'expense' : 'income';
    const cur = r.currency && r.currency !== 'PLN' ? r.currency : '';
    const pln = Math.round(Math.abs(r.amount) * (cur && KNOWN.has(cur) ? rate(cur) : 1) * 100) / 100;
    // одинаковые строки в файле (два кофе в один день) различаем по номеру
    const base = `${r.date}|${r.amount}|${r.raw}`;
    const n = (seen.get(base) || 0) + 1; seen.set(base, n);
    const id = 'imp_' + hash(base + '|' + n) + hash(person + base);
    const again = store.get('transactions', id);
    const dup = again || findDuplicate({ date: r.date, amount: type === 'expense' ? -pln : pln }, all.filter((t) => !used.has(t.id)));
    if (dup) used.add(dup.id);
    const g = guessCategory(r.desc, type, cats[type], learned) || guessCategory(r.raw, type, cats[type], learned);
    const fallback = store.categoryId(type, 'Другое');
    return {
      i, id, date: r.date, type, pln, orig: cur ? { amount: Math.abs(r.amount), currency: cur } : null, unknownCur: cur && !KNOWN.has(cur) ? cur : '',
      desc: r.desc, raw: r.raw, guess: g?.id || null, categoryId: g?.id || (store.get('categories', fallback) ? fallback : cats[type][0]?.id),
      dup: dup ? { again: !!again, text: again ? 'уже импортирована' : `похоже на «${dup.note || store.categoryOf(dup).name}» ${shortDate(dup.date)}` } : null,
      include: !dup,
    };
  });
}

async function readFile(file) {
  const buf = new Uint8Array(await file.arrayBuffer());
  const text = decodeBytes(buf);
  const parsed = parseStatement(text);
  if (!parsed.rows.length) throw new Error('Не нашли операций. Это точно выписка в CSV? Попробуйте выбрать колонки вручную.');
  const person = store.me();
  st = { name: file.name, text, parsed, person, wallet: store.defaultWallet(person), filter: 'all', rows: prepare(parsed, person) };
}

function reparse(columns) {
  st.parsed = parseStatement(st.text, columns);
  st.rows = prepare(st.parsed, st.person);
}

// ---------- Экран ----------

export function importView() {
  if (!st) {
    return `<div class="view">${back}
      ${card('', '', `
        <p class="lead">Скачайте в интернет-банке историю операций в формате <b>CSV</b> и выберите файл. Приложение найдёт даты и суммы, угадает категории по магазинам и пропустит то, что вы уже внесли вручную.</p>
        <label class="btn primary full" style="cursor:pointer">${icon('upload', 20)} Выбрать файл выписки<input type="file" id="impFile" accept=".csv,text/csv,text/plain,.txt" hidden></label>
        <p class="small dim">Подходят mBank, PKO BP, ING, Santander, Pekao, Millennium, Alior, Revolut и другие. Файл не отправляется в интернет — всё разбирается на телефоне.</p>`)}
      ${card('Где взять CSV', '', `
        <p class="small muted"><b>mBank</b>: Historia → Pobierz → CSV. <b>PKO</b>: Historia → Eksportuj → CSV. <b>ING</b>: Historia → Pobierz → CSV. <b>Revolut</b>: Счёт → Выписка → Excel/CSV.</p>
        <p class="small dim">Лучше брать период с последней даты, которую вы уже вносили, — так меньше дублей.</p>`)}
    </div>`;
  }
  const rows = st.rows;
  const inc = rows.filter((r) => r.include);
  const exp = inc.filter((r) => r.type === 'expense'), incm = inc.filter((r) => r.type === 'income');
  const dups = rows.filter((r) => r.dup).length;
  const shown = st.filter === 'new' ? rows.filter((r) => !r.dup) : st.filter === 'dup' ? rows.filter((r) => r.dup) : rows;
  const foreign = [...new Set(rows.filter((r) => r.orig).map((r) => r.orig.currency))];
  const unknown = [...new Set(rows.filter((r) => r.unknownCur).map((r) => r.unknownCur))];
  const people = store.shared().people;
  const wallets = store.wallets().filter((w) => w.owner === st.person || w.owner === 'common');
  const h = st.parsed.header;
  const colSel = (k, label, allowNone = false) => `<label class="field grow"><span class="label">${label}</span><select class="input" data-imp-col="${k}">
    ${allowNone ? `<option value="-1" ${st.parsed.columns[k] < 0 ? 'selected' : ''}>—</option>` : ''}
    ${h.map((name, i) => `<option value="${i}" ${(k === 'desc' ? st.parsed.columns.desc[0] === i : st.parsed.columns[k] === i) ? 'selected' : ''}>${esc(String(name || `Колонка ${i + 1}`).slice(0, 30))}</option>`).join('')}</select></label>`;
  const catOpts = (type, sel) => store.categories(type).map((c) => `<option value="${c.id}" ${c.id === sel ? 'selected' : ''}>${esc(c.icon)} ${esc(c.name)}</option>`).join('');

  return `<div class="view">${back}
    <div class="hero">
      <div class="hero-lbl">${esc(st.name)}</div>
      <div class="hero-num" style="font-size:48px">${inc.length}<span class="cur"> ${plural(inc.length, 'операция', 'операции', 'операций')}</span></div>
      <div class="hero-sub">расходы ${money(exp.reduce((s, r) => s + r.pln, 0), { compact: true })} · доходы ${money(incm.reduce((s, r) => s + r.pln, 0), { compact: true })}${dups ? ` · ${dups} ${plural(dups, 'дубль', 'дубля', 'дублей')} пропущено` : ''}</div>
    </div>
    ${card('Чьи это операции', '', `
      <div class="seg full">${people.map((p) => `<button data-imp-person="${p.id}" class="${p.id === st.person ? 'on' : ''}">${esc(p.name)}</button>`).join('')}</div>
      <label class="field"><span class="label">Кошелёк</span><select class="input" data-imp-wallet>${wallets.map((w) => `<option value="${w.id}" ${w.id === st.wallet ? 'selected' : ''}>${esc(w.icon)} ${esc(w.name)}</option>`).join('')}</select></label>
      ${foreign.length ? `<p class="small dim">Суммы в ${foreign.join(', ')} пересчитаны в злотые по текущему курсу${unknown.length ? `; ${unknown.join(', ')} — курса нет, сумма взята как есть` : ''}.</p>` : ''}`)}
    <details class="card more"><summary>Колонки файла (если что-то распозналось не так)</summary>
      <div class="row gap">${colSel('date', 'Дата')}${colSel('amount', 'Сумма', true)}</div>
      <div class="row gap">${colSel('debit', 'Расход', true)}${colSel('credit', 'Приход', true)}</div>
      <div class="row gap">${colSel('desc', 'Описание')}</div>
    </details>
    <div class="chips">
      ${[['all', `Все · ${rows.length}`], ['new', `Новые · ${rows.length - dups}`], ['dup', `Дубли · ${dups}`]].map(([v, l]) => `<button class="chip ${st.filter === v ? 'on' : ''}" data-imp-filter="${v}">${l}</button>`).join('')}
    </div>
    <section class="card tight imp-list">${shown.slice(0, 400).map((r) => `
      <div class="imp-row ${r.include ? '' : 'off'}" data-row="${r.i}">
        <label class="imp-check"><input type="checkbox" data-imp-inc="${r.i}" ${r.include ? 'checked' : ''}><span></span></label>
        <div class="t">
          <div class="row between gap"><b class="ellipsis">${esc(r.desc)}</b><span class="num ${r.type === 'income' ? 'pos' : ''}">${r.type === 'income' ? '+' : '−'}${money(r.pln)}</span></div>
          <div class="row between gap small"><span class="dim">${shortDate(r.date)}${r.orig ? ` · ${r.orig.amount} ${esc(r.orig.currency)}` : ''}${r.dup ? ` · <span class="warn-t">${esc(r.dup.text)}</span>` : ''}</span></div>
          <select class="input sm" data-imp-cat="${r.i}">${catOpts(r.type, r.categoryId)}</select>
        </div>
      </div>`).join('')}
      ${shown.length > 400 ? `<p class="small dim" style="padding:10px 18px">Показаны первые 400 из ${shown.length} — добавятся все отмеченные.</p>` : ''}
    </section>
    <div class="imp-actions">
      <button class="btn ghost" data-imp-cancel>Отмена</button>
      <button class="btn primary grow" data-imp-go ${inc.length ? '' : 'disabled'}>Добавить ${inc.length}</button>
    </div>
  </div>`;
}

/** Обработчики экрана импорта (вызывается после каждой отрисовки). */
export function bindImport(view) {
  if (view.dataset.page !== 'settings') return;
  view.querySelector('#impFile')?.addEventListener('change', async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try { await readFile(f); rerender(); } catch (err) { toast(err.message, { type: 'error', timeout: 6000 }); }
    e.target.value = '';
  });
  if (!st) return;
  view.querySelectorAll('[data-imp-person]').forEach((b) => b.addEventListener('click', () => {
    st.person = b.dataset.impPerson; st.wallet = store.defaultWallet(st.person);
    st.rows = prepare(st.parsed, st.person); rerender();
  }));
  view.querySelector('[data-imp-wallet]')?.addEventListener('change', (e) => { st.wallet = e.target.value; });
  view.querySelectorAll('[data-imp-filter]').forEach((b) => b.addEventListener('click', () => { st.filter = b.dataset.impFilter; rerender(); }));
  view.querySelectorAll('[data-imp-col]').forEach((sel) => sel.addEventListener('change', () => {
    const cols = { ...st.parsed.columns };
    const k = sel.dataset.impCol, v = Number(sel.value);
    if (k === 'desc') cols.desc = [v]; else cols[k] = v;
    if (k === 'amount' && v >= 0) { cols.debit = -1; cols.credit = -1; }
    try { reparse(cols); } catch (err) { toast(err.message, { type: 'error' }); }
    rerender();
  }));
  view.querySelector('.imp-list')?.addEventListener('change', (e) => {
    const inc = e.target.dataset.impInc, cat = e.target.dataset.impCat;
    if (inc != null) {
      const r = st.rows[Number(inc)]; r.include = e.target.checked;
      e.target.closest('.imp-row').classList.toggle('off', !r.include);
      const n = st.rows.filter((x) => x.include).length;
      const go = view.querySelector('[data-imp-go]'); go.textContent = `Добавить ${n}`; go.disabled = !n;
    }
    if (cat != null) st.rows[Number(cat)].categoryId = e.target.value;
  });
  view.querySelector('[data-imp-cancel]')?.addEventListener('click', () => { st = null; rerender(); });
  view.querySelector('[data-imp-go]')?.addEventListener('click', commit);
}

function commit() {
  const rows = st.rows.filter((r) => r.include);
  if (!rows.length) return;
  // исправили угаданную категорию — запомним для этого магазина (в следующий раз угадаем сами)
  const corrections = { ...(store.get('shared', 'merchants')?.map || {}) };
  let fixed = 0;
  for (const r of rows) {
    if (r.categoryId === r.guess) continue;
    const key = merchantKeys(r.desc)[0];
    if (key) { delete corrections[`${r.type}:${key}`]; corrections[`${r.type}:${key}`] = r.categoryId; fixed++; }
  }
  if (fixed) store.put('shared', { id: 'merchants', kind: 'merchants', map: Object.fromEntries(Object.entries(corrections).slice(-500)) }, { silent: true });
  const t0 = Date.now();
  store.putMany('transactions', rows.map((r, k) => ({
    id: r.id, type: r.type, amount: r.pln, orig: r.orig, categoryId: r.categoryId, person: st.person, wallet: st.wallet,
    scope: r.type === 'expense' ? store.get('categories', r.categoryId)?.scope || 'personal' : null,
    date: r.date, note: r.desc, imported: true, createdAt: t0 + k,
  })));
  const n = rows.length;
  st = null;
  celebrate(); haptic();
  toast(`Добавлено ${n} ${plural(n, 'операция', 'операции', 'операций')}`, { type: 'success' });
  location.hash = '#/ops';
  rerender();
}
