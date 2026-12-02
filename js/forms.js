// Формы в шторках: операция, перевод, кошелёк, кредит, цель, категория, лимит, регулярная операция.
// Все суммы вводятся в выбранной валюте и сохраняются в злотых.

import * as store from './store.js';
import { openSheet, closeSheet, confirmDialog, toast, haptic, icon } from './ui.js';
import { celebrate } from './fx.js';
import { payoffOptions, payoffAdvice } from './extras.js';
import { esc, money, today, addDays, parseAmount, currencySign, getCurrency, toBase, inputValue, monthGen, monthTitle, weekdayName, shortDate, plural } from './utils.js';

const EMOJIS = ['🛒', '🍽️', '☕', '🍔', '🚗', '⛽', '🚕', '🚌', '🏠', '💡', '💧', '📱', '🌐', '📺', '💊', '🏥', '🦷', '👕', '👟', '💄',
  '💇', '🎬', '🎮', '🎵', '📚', '🎓', '🏋️', '⚽', '✈️', '🏖️', '🎁', '🎉', '🐶', '🐱', '👶', '🧸', '🧹', '🛋️', '🔧', '🚿',
  '💼', '💻', '💰', '💳', '🏦', '📈', '🪙', '💵', '🎯', '❤️', '🍷', '🍕', '🥦', '🧾', '📦', '🛠️', '🌳', '🚲', '💍', '🌍'];
const WALLET_EMOJIS = ['💳', '💵', '🫙', '🌍', '🏦', '🪙', '💰', '👛', '🐷', '🧧', '📱', '💶'];
const GOAL_EMOJIS = ['🎯', '🏖️', '✈️', '🏠', '🚗', '💍', '👶', '🎓', '💻', '📱', '🛋️', '🎁', '🩺', '🛟', '🐶', '🎄'];

// ---------- Общие куски ----------

/** Сумма из поля (в выбранной валюте) → злотые. Если поле не трогали — прежняя сумма без округлений. */
function readAmount(input, originalPln) {
  if (originalPln && input.value === input.defaultValue) return originalPln;
  const v = parseAmount(input.value);
  return v > 0 ? toBase(v) : v;
}

/** Большое поле суммы растягивается по содержимому. */
function autosize(input) {
  const fit = () => { input.style.width = `${Math.max(1, input.value.length || input.placeholder.length) + 0.6}ch`; };
  input.addEventListener('input', fit);
  fit();
}

const amountField = (value, cls = '') => `<label class="amount-field ${cls}">
  <input name="amount" inputmode="decimal" placeholder="0" value="${value || ''}" enterkeyhint="done" aria-label="Сумма">
  <span class="cur">${esc(currencySign())}</span></label>`;

/** Ряд «таблеток» с выбором одного варианта. */
const picks = (name, options, selected) => `<div class="chips" role="radiogroup">${options.map((o) => `
  <label class="pick"><input type="radio" name="${name}" value="${esc(o.v)}" ${o.v === selected ? 'checked' : ''} ${o.disabled ? 'disabled' : ''}><span>${o.label}</span></label>`).join('')}</div>`;

const peopleOptions = () => store.shared().people.map((p) => ({ v: p.id, label: esc(p.name) }));
const walletOptions = (filter = () => true) => store.wallets().filter(filter).map((w) => ({ v: w.id, label: `${esc(w.icon)} ${esc(w.name)}` }));

const seg = (name, options, selected) => `<div class="seg full" data-seg="${name}">${options.map((o) => `<button type="button" data-v="${o.v}" class="${o.v === selected ? 'on' : ''}">${o.label}</button>`).join('')}</div>`;
function bindSeg(body, name, onChange) {
  body.querySelectorAll(`[data-seg="${name}"] button`).forEach((b) => b.addEventListener('click', () => {
    body.querySelectorAll(`[data-seg="${name}"] button`).forEach((x) => x.classList.toggle('on', x === b));
    onChange(b.dataset.v);
  }));
}
/** Чья трата: общая (котёл), личная (из карманных), обязательная (моя, но не из карманных: аренда авто и т.п.). */
const SCOPES = [{ v: 'shared', label: '🫙 Общая' }, { v: 'personal', label: '🎈 Личная' }, { v: 'fixed', label: '📌 Обязат.' }];
const segValue = (body, name) => body.querySelector(`[data-seg="${name}"] button.on`)?.dataset.v;
const radioValue = (form, name) => form.querySelector(`input[name="${name}"]:checked`)?.value;

function datePicks(date) {
  const isToday = date === today(), isYesterday = date === addDays(today(), -1);
  return `<div class="chips">
    <label class="pick"><input type="radio" name="dateQuick" value="${today()}" ${isToday ? 'checked' : ''}><span>Сегодня</span></label>
    <label class="pick"><input type="radio" name="dateQuick" value="${addDays(today(), -1)}" ${isYesterday ? 'checked' : ''}><span>Вчера</span></label>
    <label class="date-pick ${!isToday && !isYesterday ? 'on' : ''}">${icon('calendar', 16)}<input type="date" name="date" value="${date}" max="2100-12-31"></label>
  </div>`;
}
function bindDate(form) {
  const dateInput = form.date;
  form.querySelectorAll('input[name=dateQuick]').forEach((r) => r.addEventListener('change', () => {
    dateInput.value = r.value; dateInput.closest('.date-pick').classList.remove('on');
  }));
  dateInput.addEventListener('change', () => {
    form.querySelectorAll('input[name=dateQuick]').forEach((r) => { r.checked = r.value === dateInput.value; });
    dateInput.closest('.date-pick').classList.toggle('on', ![today(), addDays(today(), -1)].includes(dateInput.value));
  });
}

const actions = (editing, label, delId) => `<div class="form-actions">
  ${editing ? `<button type="button" class="btn danger" id="${delId}" aria-label="Удалить">${icon('trash', 20)}</button>` : ''}
  <button class="btn primary grow" type="submit">${label}</button></div>`;

function shake(field) { field.classList.add('shake'); setTimeout(() => field.classList.remove('shake'), 400); }

function usageOrder(type) {
  const since = addDays(today(), -120);
  const counts = {};
  for (const t of store.list('transactions')) if (t.type === type && t.date >= since) counts[t.categoryId] = (counts[t.categoryId] || 0) + 1;
  return store.categories(type).sort((a, b) => (counts[b.id] || 0) - (counts[a.id] || 0) || (a.order ?? 999) - (b.order ?? 999));
}

const categoryGrid = (type, selected) => usageOrder(type).map((c) => `
  <label class="cat-pick"><input type="radio" name="categoryId" value="${c.id}" ${c.id === selected ? 'checked' : ''}>
    <span class="em">${esc(c.icon)}</span><span class="nm">${esc(c.name)}</span></label>`).join('')
  + `<button type="button" class="cat-pick add" data-new-cat="${type}"><span class="em">${icon('plus', 20)}</span><span class="nm">Новая</span></button>`;

// ---------- Операция: расход / доход ----------

/** Сумма из выражения «86,40+12-5» (калькулятор в поле суммы). Только числа и + − × ÷ ( ). */
export function calcExpr(str) {
  const src = String(str || '').replace(/\s/g, '').replace(/,/g, '.').replace(/[×x*]/g, '*').replace(/[÷:/]/g, '/').replace(/[−–]/g, '-');
  if (!src || /[^0-9.+\-*/()]/.test(src)) return NaN;
  let i = 0;
  const num = () => { const m = /^\d*\.?\d+|^\d+\.?/.exec(src.slice(i)); if (!m) return NaN; i += m[0].length; return parseFloat(m[0]); };
  const factor = () => {
    if (src[i] === '-') { i++; return -factor(); }
    if (src[i] === '(') { i++; const v = expr(); if (src[i] === ')') i++; return v; }
    return num();
  };
  const term = () => { let v = factor(); while (src[i] === '*' || src[i] === '/') { const op = src[i++]; const r = factor(); v = op === '*' ? v * r : v / r; } return v; };
  const expr = () => { let v = term(); while (src[i] === '+' || src[i] === '-') { const op = src[i++]; const r = term(); v = op === '+' ? v + r : v - r; } return v; };
  const v = expr();
  return i === src.length && Number.isFinite(v) ? Math.round(v * 100) / 100 : NaN;
}
const isExpr = (str) => /[+\-*/×÷:−–]/.test(String(str || '').replace(/^\s*-/, ''));

/** Недавние разные операции этого типа — чтобы повторить одним касанием. */
function recentOps(type) {
  const seen = new Set(), out = [];
  for (const t of store.transactions()) {
    if (t.type !== type || t.recurringId) continue;
    const key = (t.note || '').toLowerCase() + '|' + t.categoryId;
    if (seen.has(key)) continue;
    seen.add(key); out.push(t);
    if (out.length >= 6) break;
  }
  return out;
}

/** Прошлые комментарии (для подсказок) и последняя операция с таким комментарием. */
function notesIndex(type) {
  const map = new Map();
  for (const t of store.transactions()) if (t.type === type && t.note && !map.has(t.note.toLowerCase())) map.set(t.note.toLowerCase(), t);
  return map;
}

export function transactionSheet(tx = null, preset = {}) {
  if (tx?.type === 'transfer') return tx.pocket ? pocketTopupSheet(tx.person, tx) : transferSheet(tx);
  if (tx?.type === 'adjust') return walletSheet(store.get('wallets', tx.wallet));
  if (tx?.type === 'goal') return goalTransferSheet(store.get('goals', tx.goalId), tx);
  const editing = !!tx;
  let type = tx?.type || preset.type || store.getLocal('lastType') || 'expense';
  const meId = store.me();
  const person = tx?.person && tx.person !== store.COMMON ? tx.person : preset.person || meId;
  const catId = tx?.categoryId || preset.categoryId;
  let scope = tx ? store.scopeOf(tx) : preset.scope || (catId && store.get('categories', catId)?.scope) || 'personal';
  let scopeTouched = !!tx?.scope;
  let catTouched = !!catId;
  const wallet = tx?.wallet || preset.wallet || store.defaultWallet(person);
  const date = tx?.date || preset.date || today();

  const recentsHtml = (t) => editing ? '' : recentOps(t).map((r) => `<button type="button" class="chip recent" data-recent="${r.id}">${esc(store.categoryOf(r).icon)} ${esc(r.note || store.categoryOf(r).name)} · ${money(r.amount, { compact: true }).replace(` ${currencySign()}`, '')}</button>`).join('');
  const grid = (t, sel) => {
    const all = usageOrder(t);
    const showAll = sel && !all.slice(0, 8).some((c) => c.id === sel);
    return all.map((c, i) => `
      <label class="cat-pick ${i >= 8 && !showAll ? 'extra' : ''}"><input type="radio" name="categoryId" value="${c.id}" ${c.id === sel ? 'checked' : ''}>
        <span class="em">${esc(c.icon)}</span><span class="nm">${esc(c.name)}</span></label>`).join('')
      + (all.length > 8 && !showAll ? `<button type="button" class="cat-pick more" data-more-cats><span class="em">⋯</span><span class="nm">Ещё ${all.length - 8}</span></button>` : '')
      + `<button type="button" class="cat-pick add ${all.length > 8 && !showAll ? 'extra' : ''}" data-new-cat="${t}"><span class="em">${icon('plus', 20)}</span><span class="nm">Новая</span></button>`;
  };
  const notes = [...notesIndex(type).values()].slice(0, 40);

  openSheet({
    title: editing ? 'Операция' : 'Новая операция',
    body: `<form autocomplete="off" novalidate>
      ${seg('type', [{ v: 'expense', label: 'Расход' }, { v: 'income', label: 'Доход' }, ...(editing ? [] : [{ v: 'transfer', label: 'Перевод' }])], type)}
      ${amountField(tx ? inputValue(tx.amount) : preset.amount, type)}
      <div class="calc-row"><span class="calc-hint" id="calcHint"></span></div>
      ${!editing ? `<div class="chips scroll recents" id="recents">${recentsHtml(type)}</div>` : ''}
      <div class="field"><div class="label">Категория</div><div class="cat-grid" id="catGrid">${grid(type, catId)}</div></div>
      <div class="field" id="scopeField" ${type === 'expense' ? '' : 'hidden'}>
        ${seg('scope', SCOPES, scope)}
        <p class="hint" id="scopeHint"></p></div>
      <label class="field"><span class="label">Комментарий</span><input class="input" name="note" list="noteList" maxlength="120" placeholder="Lidl, подарок маме…" value="${esc(tx?.note || preset.note || '')}">
        <datalist id="noteList">${notes.map((t) => `<option value="${esc(t.note)}">`).join('')}</datalist></label>
      <button type="button" class="details-toggle" id="detailsToggle"><span id="detailsSummary"></span><span class="chev">${icon('right', 18)}</span></button>
      <div id="details" hidden>
        <div class="field"><div class="label">Кошелёк</div>${picks('wallet', walletOptions(), wallet)}</div>
        <div class="field"><div class="label">Кто</div>${picks('person', peopleOptions(), person)}</div>
        <div class="field"><div class="label">Дата</div>${datePicks(date)}</div>
      </div>
      ${editing ? reactionsBlock(tx) : ''}
      ${actions(editing, editing ? 'Сохранить' : 'Добавить', 'txDelete')}
    </form>`,
    onMount(body) {
      const form = body.querySelector('form');
      const amount = form.amount;
      amount.setAttribute('inputmode', 'decimal');
      autosize(amount);
      if (!editing) setTimeout(() => amount.focus(), 280);

      // --- калькулятор
      const hint = body.querySelector('#calcHint');
      const showCalc = () => {
        const v = calcExpr(amount.value);
        hint.textContent = isExpr(amount.value) ? (Number.isFinite(v) ? `= ${money(toBase(v))}` : 'не получается посчитать') : '';
      };
      amount.addEventListener('input', showCalc);
      amount.addEventListener('blur', () => {
        if (!isExpr(amount.value)) return;
        const v = calcExpr(amount.value);
        if (Number.isFinite(v) && v > 0) { amount.value = String(v).replace('.', ','); amount.dispatchEvent(new Event('input')); }
      });

      // --- «Общая / Личная»
      const scopeHint = () => {
        const who = store.personName(radioValue(form, 'person'));
        body.querySelector('#scopeHint').textContent = scope === 'shared'
          ? `Общая трата — из общего котла (платит ${who})`
          : scope === 'fixed' ? `Обязательная трата: ${who} платит из своих денег, карманные не трогаются`
          : `Из карманных: ${who}`;
      };
      const setScope = (v) => { scope = v; body.querySelectorAll('[data-seg="scope"] button').forEach((x) => x.classList.toggle('on', x.dataset.v === v)); scopeHint(); };
      bindSeg(body, 'scope', (v) => { scope = v; scopeTouched = true; scopeHint(); });

      // --- кошелёк · кто · дата (свёрнуто в одну строку)
      const summary = () => {
        const w = store.get('wallets', radioValue(form, 'wallet'));
        const d = form.date.value;
        const dl = d === today() ? 'Сегодня' : d === addDays(today(), -1) ? 'Вчера' : shortDate(d);
        body.querySelector('#detailsSummary').textContent = `${w ? `${w.icon} ${w.name}` : 'Кошелёк'} · ${store.personName(radioValue(form, 'person'))} · ${dl}`;
      };
      body.querySelector('#detailsToggle').addEventListener('click', () => {
        const d = body.querySelector('#details');
        d.hidden = !d.hidden;
        body.querySelector('#detailsToggle').classList.toggle('open', !d.hidden);
      });

      // --- тип операции
      bindSeg(body, 'type', (v) => {
        if (v === 'transfer') { closeSheet(true); transferSheet(null, { amount: amount.value }); return; }
        type = v;
        amount.closest('.amount-field').className = `amount-field ${type}`;
        body.querySelector('#catGrid').innerHTML = grid(type);
        const rc = body.querySelector('#recents'); if (rc) rc.innerHTML = recentsHtml(type);
        body.querySelector('#scopeField').hidden = type !== 'expense';
        catTouched = false;
      });

      // --- категории
      const pickCategory = (id) => {
        const r = form.querySelector(`input[name=categoryId][value="${id}"]`);
        if (!r) return;
        if (r.closest('.cat-pick').classList.contains('extra')) body.querySelector('[data-more-cats]')?.click();
        r.checked = true;
        const c = store.get('categories', id);
        if (c && type === 'expense' && !scopeTouched && c.scope) setScope(c.scope);
      };
      const catGrid = body.querySelector('#catGrid');
      catGrid.addEventListener('change', (e) => {
        catTouched = true;
        // выбрали категорию сами — её «Обычно это» главнее (Личная → из карманных); поменять можно переключателем ниже
        const c = store.get('categories', e.target.value);
        if (c && type === 'expense' && c.scope) { setScope(c.scope); scopeTouched = false; }
      });
      catGrid.addEventListener('click', (e) => {
        if (e.target.closest('[data-more-cats]')) {
          catGrid.querySelectorAll('.extra').forEach((el) => el.classList.remove('extra'));
          e.target.closest('[data-more-cats]').remove();
          return;
        }
        const add = e.target.closest('[data-new-cat]');
        if (!add) return;
        const keep = { type, amount: amount.value, person: radioValue(form, 'person'), wallet: radioValue(form, 'wallet'), date: form.date.value, note: form.note.value };
        categorySheet(null, add.dataset.newCat, (cat) => transactionSheet(tx, { ...keep, categoryId: cat.id }));
      });

      // --- недавние: одним касанием заполнить всё
      body.querySelector('#recents')?.addEventListener('click', (e) => {
        const b = e.target.closest('[data-recent]');
        if (!b) return;
        const r = store.get('transactions', b.dataset.recent);
        if (!r) return;
        amount.value = inputValue(r.amount); amount.dispatchEvent(new Event('input'));
        form.note.value = r.note || '';
        pickCategory(r.categoryId); catTouched = true;
        if (r.type === 'expense') { scopeTouched = true; setScope(store.scopeOf(r)); }
        if (r.wallet) form.querySelectorAll('input[name=wallet]').forEach((x) => { x.checked = x.value === r.wallet; });
        summary(); haptic();
      });

      // --- комментарий: знакомый — подставим категорию
      const byNote = notesIndex(type);
      form.note.addEventListener('change', () => {
        const prev = byNote.get(form.note.value.trim().toLowerCase());
        if (prev && !catTouched) { pickCategory(prev.categoryId); if (prev.type === 'expense' && !scopeTouched) setScope(store.scopeOf(prev)); }
      });

      form.addEventListener('change', (e) => {
        if (e.target.name === 'person' && !editing) {
          const w = store.defaultWallet(e.target.value);
          form.querySelectorAll('input[name=wallet]').forEach((r) => { r.checked = r.value === w; });
        }
        scopeHint(); summary();
      });
      bindDate(form);
      form.date.addEventListener('change', summary);
      form.querySelectorAll('input[name=dateQuick]').forEach((r) => r.addEventListener('change', summary));
      scopeHint(); summary();

      form.addEventListener('submit', (e) => {
        e.preventDefault();
        if (isExpr(amount.value)) { const v = calcExpr(amount.value); if (Number.isFinite(v)) amount.value = String(v).replace('.', ','); }
        const value = readAmount(amount, tx?.amount);
        if (!(value > 0)) { amount.focus(); shake(amount.closest('.amount-field')); return; }
        const categoryId = radioValue(form, 'categoryId');
        if (!categoryId) { toast('Выберите категорию', { type: 'error' }); return; }
        const cur = getCurrency();
        const orig = amount.value === amount.defaultValue && tx ? tx.orig || null
          : cur !== 'PLN' ? { amount: parseAmount(amount.value), currency: cur } : null;
        const rec = store.put('transactions', {
          ...(tx || {}), type, amount: value, orig, categoryId, person: radioValue(form, 'person'), wallet: radioValue(form, 'wallet'),
          scope: type === 'expense' ? scope : null, date: form.date.value || today(), note: form.note.value.trim(),
          createdAt: tx?.createdAt || Date.now(),
        });
        store.setLocal('lastType', type);
        closeSheet();
        if (!editing) celebrate(); else haptic();
        checkBudget(rec);
      });
      body.querySelector('#txDelete')?.addEventListener('click', () => { closeSheet(true); deleteTransaction(tx); });
      if (editing) bindReactions(body, tx);
    },
  });
}

// ---------- Карманные: пополнение из котла и лимит ----------

export function pocketTopupSheet(person = store.me(), tx = null) {
  const mk = today().slice(0, 7);
  const editing = !!tx;
  person = tx?.person || person;
  const potBal = store.potBalance();
  const info = (p) => {
    const ps = store.pocketState(p, mk);
    const needToLimit = ps.limit ? Math.max(0, Math.round((ps.limit - ps.spent - ps.balance) * 100) / 100) : 0;
    return { ps, needToLimit };
  };
  const steps = quickSteps();
  openSheet({
    title: editing ? '🎈 Пополнение карманных' : '🎈 На карманные',
    body: `<form autocomplete="off" novalidate>
      <div class="field"><div class="label">Кому</div>${picks('person', peopleOptions(), person)}</div>
      <div class="pocket-info" id="pocketInfo"></div>
      ${amountField(tx ? inputValue(tx.amount) : '')}
      <div class="chips" style="justify-content:center" id="quick"></div>
      <p class="hint center" id="potHint">В общем котле (все кошельки): ${money(potBal)}. Деньги остаются на картах — это сколько можно потратить на себя.</p>
      <label class="field"><span class="label">Лимит трат в месяц, ${esc(currencySign())}</span>
        <input class="input num" name="limit" inputmode="decimal" placeholder="без лимита"></label>
      <p class="hint">Больше лимита за месяц из карманных не потратить — приложение предупредит. Пусто или 0 — без лимита.</p>
      ${actions(editing, editing ? 'Сохранить' : 'Пополнить', 'ptDelete')}
    </form>`,
    onMount(body) {
      const form = body.querySelector('form');
      autosize(form.amount);
      const fill = () => {
        const p = radioValue(form, 'person');
        const { ps, needToLimit } = info(p);
        body.querySelector('#pocketInfo').innerHTML = `
          <div class="row between"><span class="muted">На карманных сейчас</span><b class="num ${ps.balance < 0 ? 'neg' : ''}">${money(ps.balance)}</b></div>
          <div class="row between"><span class="muted">Потрачено в этом месяце</span><b class="num">${money(ps.spent)}${ps.limit ? ` <span class="dim">из ${money(ps.limit, { compact: true })}</span>` : ''}</b></div>`;
        form.limit.value = ps.limit ? inputValue(ps.limit) : '';
        body.querySelector('#quick').innerHTML = (needToLimit > 0 ? `<button type="button" class="chip" data-v="${inputValue(needToLimit)}">До лимита · ${money(needToLimit, { compact: true })}</button>` : '')
          + steps.map((v) => `<button type="button" class="chip" data-v="${v}">${v} ${esc(currencySign())}</button>`).join('');
      };
      fill();
      if (!editing) setTimeout(() => form.amount.focus(), 280);
      form.addEventListener('change', (e) => { if (e.target.name === 'person') fill(); });
      body.querySelector('#quick').addEventListener('click', (e) => {
        const b = e.target.closest('[data-v]'); if (!b) return;
        form.amount.value = String(b.dataset.v); form.amount.dispatchEvent(new Event('input'));
      });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const p = radioValue(form, 'person');
        // лимит сохраняем всегда (даже если сумму не вводили — можно просто поменять лимит)
        const lim = form.limit.value.trim() ? readAmount(form.limit) : 0;
        const s = store.shared();
        if (Number.isFinite(lim) && lim >= 0 && Math.round(lim * 100) !== Math.round((s.pocket[p] || 0) * 100)) store.setShared({ pocket: { ...s.pocket, [p]: lim } });
        const v = form.amount.value.trim() ? readAmount(form.amount, tx?.amount) : 0;
        if (!(v > 0)) {
          if (editing) { shake(form.amount.closest('.amount-field')); return; }
          closeSheet(); toast('Лимит сохранён', { type: 'success' }); return;
        }
        store.put('transactions', {
          ...(tx || {}), type: 'transfer', pocket: true, amount: v, from: store.POT, to: store.defaultWallet(p), person: p,
          date: tx?.date || today(), note: '🎈 На карманные', createdAt: tx?.createdAt || Date.now(),
        });
        closeSheet(); celebrate();
        toast(`${store.personName(p)}: +${money(v)} на карманные`, { type: 'success' });
      });
      body.querySelector('#ptDelete')?.addEventListener('click', () => { closeSheet(true); deleteTransaction(tx); });
    },
  });
}

export function deleteTransaction(tx) {
  store.remove('transactions', tx.id);
  toast('Операция удалена', { action: 'Вернуть', onAction: () => store.put('transactions', { ...tx }), timeout: 5000 });
}

function checkBudget(tx) {
  if (tx.type !== 'expense') return;
  const month = tx.date.slice(0, 7);
  if (store.scopeOf(tx) === 'personal' && month === today().slice(0, 7)) {
    const ps = store.pocketState(tx.person, month);
    if (ps.limit && ps.spent > ps.limit) setTimeout(() => toast(`Лимит карманных превышен на ${money(ps.spent - ps.limit)}`, { type: 'error', timeout: 5000 }), 900);
    else if (ps.balance < 0) setTimeout(() => toast(`На карманных минус ${money(-ps.balance)} — пополните из котла`, { type: 'error', timeout: 5000, action: 'Пополнить', onAction: () => pocketTopupSheet(tx.person) }), 900);
    else if (ps.limit && ps.spent >= ps.limit * 0.85) setTimeout(() => toast(`До лимита карманных ${money(ps.limit - ps.spent)}`, { type: 'warn', timeout: 4500 }), 900);
  }
  const b = store.budgets().find((x) => x.categoryId === tx.categoryId);
  if (!b) return;
  const spent = store.inMonth(store.list('transactions'), month).filter((t) => t.type === 'expense' && t.categoryId === tx.categoryId).reduce((s, t) => s + t.amount, 0);
  const cat = store.categoryOf(tx);
  if (spent > b.limit) setTimeout(() => toast(`Лимит «${cat.name}» превышен на ${money(spent - b.limit)}`, { type: 'error', timeout: 5000 }), 1400);
  else if (spent >= b.limit * 0.8) setTimeout(() => toast(`«${cat.name}»: до лимита ${money(b.limit - spent)}`, { type: 'warn', timeout: 4500 }), 1400);
}

// ---------- Перевод между кошельками / взнос в котёл ----------

export function transferSheet(tx = null, preset = {}) {
  const editing = !!tx;
  const meId = store.me();
  const from = tx?.from || preset.from || store.defaultWallet(meId);
  const to = tx?.to || preset.to || store.wallets().find((w) => w.id !== from && w.id !== store.POT)?.id;
  const canSend = (w) => w.kind !== 'restricted';
  openSheet({
    title: 'Перевод',
    body: `<form autocomplete="off" novalidate>
      ${amountField(tx ? inputValue(tx.amount) : preset.amount)}
      <div class="field"><div class="label">Откуда</div>${picks('from', walletOptions(canSend), from)}</div>
      <div class="field"><div class="label">Куда</div>${picks('to', [...walletOptions(), ...(editing ? [] : store.shared().people.map((p) => ({ v: `pocket:${p.id}`, label: `🎈 Карманные · ${esc(p.name)}` })))], to)}</div>
      <p class="hint" id="pocketHint" hidden>🎈 Карманные пополняются из общего котла — деньги остаются на картах.</p>
      <div class="field"><div class="label">Кто переводит</div>${picks('person', peopleOptions(), tx?.person || meId)}</div>
      <div class="field"><div class="label">Дата</div>${datePicks(tx?.date || today())}</div>
      <label class="field"><span class="label">Комментарий</span><input class="input" name="note" maxlength="120" value="${esc(tx?.note || '')}"></label>
      <p class="hint">С иностранной карты перевести нельзя — ею можно только платить за покупки.</p>
      ${actions(editing, editing ? 'Сохранить' : 'Перевести', 'trDelete')}
    </form>`,
    onMount(body) {
      const form = body.querySelector('form');
      autosize(form.amount);
      if (!editing) setTimeout(() => form.amount.focus(), 280);
      bindDate(form);
      form.addEventListener('change', (e) => {
        if (e.target.name === 'to') {
          const isPocket = e.target.value.startsWith('pocket:');
          body.querySelector('#pocketHint').hidden = !isPocket;
          if (isPocket) {
            const pid = e.target.value.slice(7);
            form.querySelectorAll('input[name=person]').forEach((r) => { r.checked = r.value === pid; });
          }
        }
        if (e.target.name === 'from') {
          const w = store.get('wallets', e.target.value);
          if (w && w.owner !== 'common') form.querySelectorAll('input[name=person]').forEach((r) => { r.checked = r.value === w.owner; });
        }
      });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const value = readAmount(form.amount, tx?.amount);
        if (!(value > 0)) { form.amount.focus(); shake(form.amount.closest('.amount-field')); return; }
        const f = radioValue(form, 'from'), t = radioValue(form, 'to');
        if (t?.startsWith('pocket:')) {
          // перевод на карманные — всегда из общего котла на карту человека
          const pid = t.slice(7);
          store.put('transactions', {
            type: 'transfer', pocket: true, amount: value, from: store.POT, to: store.defaultWallet(pid), person: pid,
            date: form.date.value || today(), note: form.note.value.trim() || '🎈 На карманные', createdAt: Date.now(),
          });
          closeSheet(); celebrate();
          toast(`${store.personName(pid)}: +${money(value)} на карманные`, { type: 'success' });
          return;
        }
        if (!f || !t || f === t) { toast('Выберите разные кошельки', { type: 'error' }); return; }
        store.put('transactions', {
          ...(tx || {}), type: 'transfer', amount: value, from: f, to: t, person: radioValue(form, 'person'),
          date: form.date.value || today(), note: form.note.value.trim(), createdAt: tx?.createdAt || Date.now(),
        });
        closeSheet();
        if (!editing) celebrate(); else haptic();
      });
      body.querySelector('#trDelete')?.addEventListener('click', () => { closeSheet(true); deleteTransaction(tx); });
    },
  });
}

// ---------- Кошелёк ----------

/** Порядок кошельков: стрелками вверх/вниз, сохраняется для обоих. */
export function walletOrderSheet() {
  let ids = store.wallets().map((w) => w.id);
  const row = (id, i) => {
    const w = store.get('wallets', id);
    return `<div class="order-row" data-id="${id}"><span class="em sm">${esc(w.icon)}</span><b class="grow">${esc(w.name)}</b>
      <button type="button" class="icon-btn" data-mv="-1" ${i === 0 ? 'disabled' : ''} aria-label="Выше">↑</button>
      <button type="button" class="icon-btn" data-mv="1" ${i === ids.length - 1 ? 'disabled' : ''} aria-label="Ниже">↓</button></div>`;
  };
  openSheet({
    title: 'Порядок кошельков',
    body: `<div class="order-list" id="orderList"></div>
      <div class="form-actions"><button type="button" class="btn primary grow" id="orderSave">Готово</button></div>`,
    onMount(body) {
      const list = body.querySelector('#orderList');
      const draw = () => { list.innerHTML = ids.map(row).join(''); };
      draw();
      list.addEventListener('click', (e) => {
        const b = e.target.closest('[data-mv]'); if (!b) return;
        const i = ids.indexOf(b.closest('.order-row').dataset.id), j = i + Number(b.dataset.mv);
        if (j < 0 || j >= ids.length) return;
        [ids[i], ids[j]] = [ids[j], ids[i]];
        haptic(); draw();
      });
      body.querySelector('#orderSave').addEventListener('click', () => {
        ids.forEach((id, i) => { const w = store.get('wallets', id); if (w && w.order !== i) store.put('wallets', { ...w, order: i }); });
        closeSheet(); toast('Порядок сохранён', { type: 'success' });
      });
    },
  });
}

export function walletSheet(w = null) {
  let chosen = w?.icon || '💳';
  const isPot = w?.id === store.POT;
  openSheet({
    title: w ? 'Кошелёк' : 'Новый кошелёк',
    body: `<form autocomplete="off">
      <label class="field"><span class="label">${w ? 'Сколько на самом деле' : 'Сколько сейчас'}, ${esc(currencySign())}</span>
        <input class="input num" name="balance" inputmode="decimal" value="${w ? inputValue(store.walletBalance(w.id)) || '0' : ''}" placeholder="0"></label>
      <p class="hint">${w ? 'Поменяйте, если в приложении не та сумма, что на карте. Разница запишется как «⚖️ Корректировка» — это не доход и не расход.' : 'Текущий остаток — с него начнётся учёт.'}</p>
      <label class="field"><span class="label">Название</span><input class="input" name="name" required maxlength="40" value="${esc(w?.name || '')}" placeholder="Карта, наличные…"></label>
      ${isPot ? '' : `<div class="field"><div class="label">Чей</div>${picks('owner', [...peopleOptions(), { v: 'common', label: 'Общий' }], w?.owner || store.me())}</div>
      <div class="field"><div class="label">Тип</div>${picks('kind', [{ v: 'card', label: 'Карта' }, { v: 'cash', label: 'Наличные' }, { v: 'restricted', label: 'Только покупки' }], w?.kind || 'card')}</div>`}
      <div class="field"><div class="label">Значок</div><div class="emoji-grid">${WALLET_EMOJIS.map((e) => `<button type="button" class="emoji ${e === chosen ? 'on' : ''}" data-e="${e}">${e}</button>`).join('')}</div></div>
      ${actions(w && !isPot, 'Сохранить', 'wDelete')}
    </form>`,
    onMount(body) {
      const form = body.querySelector('form');
      body.querySelector('.emoji-grid').addEventListener('click', (e) => {
        const b = e.target.closest('.emoji'); if (!b) return;
        chosen = b.dataset.e; body.querySelectorAll('.emoji').forEach((x) => x.classList.toggle('on', x === b));
      });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const name = form.name.value.trim();
        if (!name) return;
        const rec = store.put('wallets', { ...(w || {}), name, icon: chosen, owner: isPot ? 'common' : radioValue(form, 'owner'), kind: isPot ? 'pot' : radioValue(form, 'kind'), order: w?.order ?? 50 });
        // новая сумма баланса → корректировка на разницу
        const raw = form.balance.value.trim().replace(/^−/, '-');
        const neg = raw.startsWith('-');
        const target = raw ? (neg ? -1 : 1) * Math.abs(readAmount({ value: raw.replace(/^-/, ''), defaultValue: '' })) : null;
        const cur = w ? store.walletBalance(w.id) : 0;
        const untouched = w && form.balance.value === form.balance.defaultValue;
        const diff = !untouched && target != null && Number.isFinite(target) ? Math.round((target - cur) * 100) / 100 : 0;
        if (Math.abs(diff) >= 0.01) {
          store.put('transactions', { type: 'adjust', wallet: rec.id, amount: diff, person: rec.owner === 'common' ? store.me() : rec.owner, date: today(), note: w ? 'Корректировка баланса' : 'Начальный остаток', createdAt: Date.now() });
        }
        closeSheet(); toast(Math.abs(diff) >= 0.01 ? `Баланс: ${money(target)}` : 'Кошелёк сохранён', { type: 'success' });
      });
      body.querySelector('#wDelete')?.addEventListener('click', async () => {
        const used = store.list('transactions').some((t) => t.wallet === w.id || t.from === w.id || t.to === w.id);
        if (await confirmDialog(used ? 'По кошельку есть операции — они останутся, но кошелёк пропадёт из списка.' : `Удалить «${w.name}»?`)) store.remove('wallets', w.id);
      });
    },
  });
}

// ---------- Кредит ----------

/** Таблица «если доплачивать»: на сколько раньше закроется кредит и сколько процентов сэкономится. */
function payoffTable(loan) {
  const opts = payoffOptions(loan);
  const adv = payoffAdvice();
  const row = (o) => `<div class="row between small" style="padding:7px 0;border-top:1px solid var(--line);gap:8px">
    <span style="width:34%">${o.extra ? `+${money(o.extra, { compact: true })}/мес` : 'Как сейчас'}</span>
    <span style="width:30%">${monthTitle(o.end.slice(0, 7)).toLowerCase().replace(/ \d{4}$/, '')} ${o.end.slice(0, 4)}</span>
    <b class="${o.extra ? 'pos' : ''}" style="text-align:right">${o.extra ? `−${o.savedMonths} мес${loan.rate ? ` · −${money(o.savedInterest, { compact: true })}` : ''}` : `${o.months} мес`}</b></div>`;
  return `<div class="field"><div class="label">Если доплачивать</div>
    <div class="card" style="padding:4px 14px;gap:0;background:var(--card-hi)">${opts.map(row).join('')}</div>
    <p class="hint">${loan.rate ? 'Справа — на сколько раньше закроется кредит и сколько процентов не придётся платить.' : 'Укажите ставку — покажу ещё и экономию на процентах.'}</p>
    ${adv ? `<p class="hint">💡 Доплачивать выгоднее всего «${esc(adv.loan.name)}»: ${esc(adv.reason)}.</p>` : ''}</div>`;
}

export function loanSheet(loan = null) {
  const st = loan ? store.loanState(loan) : null;
  const rec = loan && store.get('recurring', 'rl_' + loan.id);
  openSheet({
    title: loan ? 'Кредит' : 'Новый кредит',
    body: `<form autocomplete="off">
      <label class="field"><span class="label">Название</span><input class="input" name="name" required maxlength="40" value="${esc(loan?.name || '')}" placeholder="Машина, телефон…"></label>
      <label class="field"><span class="label">Остаток долга, ${esc(currencySign())}</span><input class="input num" name="left" inputmode="decimal" required value="${st ? inputValue(st.left) : ''}" placeholder="0"></label>
      <div class="row gap">
        <label class="field grow"><span class="label">Платёж в месяц</span><input class="input num" name="monthly" inputmode="decimal" required value="${loan ? inputValue(loan.monthly) : ''}" placeholder="0"></label>
        <label class="field" style="width:110px"><span class="label">Число</span><input class="input num" name="day" inputmode="numeric" value="${loan?.day || 15}"></label>
      </div>
      <label class="field"><span class="label">Процентная ставка, % годовых (если знаете)</span><input class="input num" name="rate" inputmode="decimal" value="${loan?.rate ? String(loan.rate).replace('.', ',') : ''}" placeholder="например 9,9"></label>
      ${loan && !st.done ? payoffTable(loan) : ''}
      <div class="field"><div class="label">Чей кредит</div>${seg('scope', [{ v: 'shared', label: '🫙 Общий' }, { v: 'personal', label: '🎈 Личный' }], loan?.scope || 'shared')}</div>
      <div class="field"><div class="label">Кто платит</div>${picks('person', peopleOptions(), loan?.person || store.me())}</div>
      <div class="field"><div class="label">С какого кошелька</div>${picks('wallet', walletOptions((w) => w.kind !== 'restricted'), loan?.wallet || store.defaultWallet(store.me()))}</div>
      <div class="field"><div class="set-row"><span>Добавлять платёж автоматически</span><label class="switch"><input type="checkbox" name="auto" ${!loan || rec?.active ? 'checked' : ''}><span></span></label></div></div>
      ${st ? `<p class="hint">Осталось ${st.payments} платежей · последний примерно: ${monthTitle(st.endMonth).toLowerCase().replace(/ \d{4}$/, '')} ${st.endMonth.slice(0, 4)}</p>` : ''}
      ${actions(!!loan, 'Сохранить', 'lDelete')}
    </form>`,
    onMount(body) {
      const form = body.querySelector('form');
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const left = readAmount(form.left, st?.left);
        const monthly = readAmount(form.monthly, loan?.monthly);
        const day = Math.min(31, Math.max(1, Math.round(Number(form.day.value) || 1)));
        if (!form.name.value.trim() || !(left >= 0) || !(monthly > 0)) { toast('Заполните название, остаток и платёж', { type: 'error' }); return; }
        const data = {
          ...(loan || {}), name: form.name.value.trim(), monthly, day, scope: segValue(body, 'scope'),
          person: radioValue(form, 'person'), wallet: radioValue(form, 'wallet'), rate: parseAmount(form.rate.value) || 0,
          total: Math.round((left + (loan ? store.loanPaid(loan) : 0)) * 100) / 100, paidBefore: 0,
        };
        const saved = store.put('loans', data);
        const r = {
          id: 'rl_' + saved.id, name: saved.name, type: 'expense', amount: monthly, categoryId: store.categoryId('expense', 'Кредиты'),
          person: data.person, scope: data.scope, wallet: data.wallet, freq: 'monthly', day, loanId: saved.id,
          active: form.auto.checked, nextDate: store.nextOccurrence({ freq: 'monthly', day }, addDays(today(), -1)),
        };
        if (form.auto.checked || rec) store.put('recurring', { ...(rec || {}), ...r, nextDate: rec && rec.day === day ? rec.nextDate : r.nextDate });
        closeSheet(); toast('Кредит сохранён', { type: 'success' });
      });
      body.querySelector('#lDelete')?.addEventListener('click', async () => {
        if (!await confirmDialog(`Удалить кредит «${loan.name}»? Уже внесённые платежи останутся в истории.`)) return;
        store.remove('loans', loan.id);
        if (rec) store.remove('recurring', rec.id);
      });
    },
  });
}

// ---------- Категория ----------

export function categorySheet(cat = null, type = 'expense', after) {
  type = cat?.type || type;
  let chosen = cat?.icon || EMOJIS[0];
  openSheet({
    title: cat ? 'Категория' : type === 'income' ? 'Новая категория дохода' : 'Новая категория расхода',
    body: `<form autocomplete="off">
      <label class="field"><span class="label">Название</span><input class="input" name="name" required maxlength="40" value="${esc(cat?.name || '')}" placeholder="Например: Кофе"></label>
      ${type === 'expense' ? `<div class="field"><div class="label">Обычно это</div>${seg('scope', SCOPES, cat?.scope || 'personal')}<p class="hint" id="catScopeHint"></p></div>` : ''}
      <div class="field"><div class="label">Значок</div><div class="emoji-grid">${EMOJIS.map((e) => `<button type="button" class="emoji ${e === chosen ? 'on' : ''}" data-e="${e}">${e}</button>`).join('')}</div></div>
      ${actions(!!cat, cat ? 'Сохранить' : 'Создать', 'catDelete')}
    </form>`,
    onMount(body) {
      const form = body.querySelector('form');
      if (!cat) setTimeout(() => form.name.focus(), 280);
      const scopeHelp = { shared: 'Общая трата (квартира, продукты) — из общего котла, то есть из наших кошельков', personal: 'Тратится из карманных того, кто платит', fixed: 'Своя обязательная трата (аренда авто, телефон) — из своих денег, не из карманных' };
      const setHelp = (v) => { const h = body.querySelector('#catScopeHint'); if (h) h.textContent = scopeHelp[v] || ''; };
      setHelp(segValue(body, 'scope'));
      bindSeg(body, 'scope', setHelp);
      body.querySelector('.emoji-grid').addEventListener('click', (e) => {
        const b = e.target.closest('.emoji'); if (!b) return;
        chosen = b.dataset.e; body.querySelectorAll('.emoji').forEach((x) => x.classList.toggle('on', x === b));
      });
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const name = form.name.value.trim();
        if (!name) return;
        if (store.categories(type).some((c) => c.name.toLowerCase() === name.toLowerCase() && c.id !== cat?.id)) { toast('Такая категория уже есть', { type: 'error' }); return; }
        // поменяли «Обычно это» — предложим переписать уже внесённые траты этой категории
        const newScope = type === 'expense' ? segValue(body, 'scope') : null;
        const oldScope = cat?.scope || 'personal';
        if (cat && newScope && newScope !== oldScope) {
          const old = store.list('transactions').filter((t) => t.type === 'expense' && t.categoryId === cat.id && store.scopeOf(t) !== newScope);
          const one = old.length % 10 === 1 && old.length % 100 !== 11;
          const label = { shared: one ? '🫙 общей' : '🫙 общими', personal: `${one ? '🎈 личной' : '🎈 личными'} — из карманных`, fixed: one ? '📌 обязательной' : '📌 обязательными' }[newScope];
          if (old.length && await confirmDialog(`В «${cat.name}» уже ${plural(old.length, 'есть', 'есть', 'есть')} ${old.length} ${plural(old.length, 'трата', 'траты', 'трат')}. Сделать ${plural(old.length, 'её', 'их', 'их')} тоже ${label}?`,
            { ok: 'Да, переделать', danger: false, title: 'Старые траты' })) {
            old.forEach((t) => store.put('transactions', { ...t, scope: newScope }));
          } else {
            // «Нет»: у старых трат без своей отметки вид брался из категории — закрепим прежний,
            // иначе они всё равно сменились бы вместе с категорией и пересчитались бы прошлые месяцы
            old.filter((t) => !t.scope).forEach((t) => store.put('transactions', { ...t, scope: oldScope }));
          }
        }
        const rec = store.put('categories', {
          ...(cat || {}), id: cat?.id || store.categoryId(type, name), type, name, icon: chosen,
          color: cat?.color || store.colorFor(name), order: cat?.order ?? 500, ...(type === 'expense' ? { scope: segValue(body, 'scope') } : {}),
        });
        closeSheet(true);
        if (after) after(rec); else toast('Категория сохранена', { type: 'success' });
      });
      body.querySelector('#catDelete')?.addEventListener('click', async () => {
        const used = store.list('transactions').filter((t) => t.categoryId === cat.id).length;
        if (await confirmDialog(used ? `В категории ${used} операций. Они останутся как «Без категории».` : `Удалить «${cat.name}»?`)) store.remove('categories', cat.id);
      });
    },
  });
}

// ---------- Цель ----------

export function goalSheet(goal = null) {
  let chosen = goal?.icon || '🎯';
  openSheet({
    title: goal ? 'Цель' : 'Новая цель',
    body: `<form autocomplete="off">
      <label class="field"><span class="label">Название</span><input class="input" name="name" required maxlength="40" value="${esc(goal?.name || '')}" placeholder="Отпуск, подушка безопасности…"></label>
      <div class="row gap">
        <label class="field grow"><span class="label">Нужно, ${esc(currencySign())}</span><input class="input num" name="target" inputmode="decimal" required value="${goal?.target ? inputValue(goal.target) : ''}" placeholder="0"></label>
        <label class="field grow"><span class="label">Срок</span><input class="input" type="date" name="deadline" value="${goal?.deadline || ''}" style="color-scheme:dark"></label>
      </div>
      ${goal ? '' : `<label class="field"><span class="label">Уже отложено</span><input class="input num" name="initial" inputmode="decimal" placeholder="0"></label>`}
      <div class="field"><div class="label">Значок</div><div class="emoji-grid">${GOAL_EMOJIS.map((e) => `<button type="button" class="emoji ${e === chosen ? 'on' : ''}" data-e="${e}">${e}</button>`).join('')}</div></div>
      ${goal ? `<div class="row gap" style="margin-top:18px"><button type="button" class="btn ghost grow" id="gIn">Отложить</button><button type="button" class="btn ghost grow" id="gOut">Снять</button></div>` : ''}
      ${actions(!!goal, goal ? 'Сохранить' : 'Создать цель', 'goalDelete')}
    </form>`,
    onMount(body) {
      const form = body.querySelector('form');
      body.querySelector('.emoji-grid').addEventListener('click', (e) => {
        const b = e.target.closest('.emoji'); if (!b) return;
        chosen = b.dataset.e; body.querySelectorAll('.emoji').forEach((x) => x.classList.toggle('on', x === b));
      });
      body.querySelector('#gIn')?.addEventListener('click', () => goalTransferSheet(goal, null, 'in'));
      body.querySelector('#gOut')?.addEventListener('click', () => goalTransferSheet(goal, null, 'out'));
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const target = readAmount(form.target, goal?.target);
        if (!form.name.value.trim() || !(target > 0)) { toast('Укажите название и сумму', { type: 'error' }); return; }
        store.put('goals', {
          ...(goal || {}), name: form.name.value.trim(), target, deadline: form.deadline.value, icon: chosen,
          initial: goal ? goal.initial || 0 : readAmount(form.initial) || 0, createdAt: goal?.createdAt || Date.now(),
        });
        closeSheet(); toast(goal ? 'Цель сохранена' : 'Цель создана', { type: 'success' });
      });
      body.querySelector('#goalDelete')?.addEventListener('click', async () => {
        const saved = store.goalSaved(goal);
        if (!await confirmDialog(saved > 0 ? `В цели ${money(saved)}. Отложенное вернётся в кошельки.` : `Удалить цель «${goal.name}»?`)) return;
        for (const t of store.list('transactions')) if (t.type === 'goal' && t.goalId === goal.id) store.remove('transactions', t.id);
        store.remove('goals', goal.id);
      });
    },
  });
}

/** Быстрые суммы для цели — круглые числа в выбранной валюте. */
const quickSteps = () => ({ UAH: [500, 1000, 2000, 5000], USD: [10, 25, 50, 100], EUR: [10, 25, 50, 100] }[getCurrency()] || [50, 100, 200, 500]);

export function goalTransferSheet(goal, tx = null, direction = 'in') {
  if (!goal && !tx) return;
  const editing = !!tx;
  let dir = tx ? (tx.amount >= 0 ? 'in' : 'out') : direction;
  const saved = goal ? store.goalSaved(goal) : 0;
  openSheet({
    title: goal ? `${goal.icon || '🎯'} ${goal.name}` : 'Копилка',
    body: `<form autocomplete="off" novalidate>
      ${goal ? `<p class="lead center">Накоплено ${money(saved)} из ${money(goal.target)}</p>` : ''}
      ${seg('dir', [{ v: 'in', label: 'Отложить' }, { v: 'out', label: 'Снять' }], dir)}
      ${amountField(tx ? inputValue(Math.abs(tx.amount)) : '')}
      ${goal && !editing ? `<div class="chips" style="justify-content:center" id="quick">
        ${quickSteps().map((v) => `<button type="button" class="chip" data-v="${v}">${v} ${esc(currencySign())}</button>`).join('')}
        ${goal.target - saved > 0 ? `<button type="button" class="chip" data-v="${inputValue(goal.target - saved).replace(',', '.')}">Всё до цели</button>` : ''}
      </div>` : ''}
      <div class="field"><div class="label">Кошелёк</div>${picks('wallet', walletOptions((w) => w.kind !== 'restricted'), tx?.wallet || store.defaultWallet(store.me()))}</div>
      <div class="field"><div class="label">Кто</div>${picks('person', peopleOptions(), tx?.person || store.me())}</div>
      ${actions(editing, editing ? 'Сохранить' : 'Готово', 'gtDelete')}
    </form>`,
    onMount(body) {
      const form = body.querySelector('form');
      autosize(form.amount);
      if (!editing) setTimeout(() => form.amount.focus(), 280);
      bindSeg(body, 'dir', (v) => { dir = v; });
      body.querySelector('#quick')?.addEventListener('click', (e) => {
        const b = e.target.closest('[data-v]');
        if (b) { form.amount.value = String(b.dataset.v).replace('.', ','); form.amount.dispatchEvent(new Event('input')); }
      });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const v = readAmount(form.amount, tx ? Math.abs(tx.amount) : 0);
        if (!(v > 0)) { form.amount.focus(); shake(form.amount.closest('.amount-field')); return; }
        const current = tx ? saved - tx.amount : saved;
        if (goal && dir === 'out' && v > current + 0.001) { toast(`В цели только ${money(current)}`, { type: 'error' }); return; }
        store.put('transactions', {
          ...(tx || {}), type: 'goal', goalId: goal?.id || tx?.goalId || null, amount: dir === 'in' ? v : -v,
          wallet: radioValue(form, 'wallet'), person: radioValue(form, 'person'), date: tx?.date || today(), createdAt: tx?.createdAt || Date.now(), note: tx?.note || '',
        });
        closeSheet();
        const after = goal ? store.goalSaved(goal) : 0;
        if (goal && dir === 'in' && after >= goal.target && saved < goal.target) { celebrate(true); toast(`🎉 Цель «${goal.name}» достигнута!`, { type: 'success', timeout: 6000 }); }
        else if (!editing) celebrate(); else haptic();
      });
      body.querySelector('#gtDelete')?.addEventListener('click', () => { closeSheet(true); deleteTransaction(tx); });
    },
  });
}

// ---------- Лимит ----------

export function budgetSheet(budget = null) {
  const used = new Set(store.budgets().map((b) => b.categoryId));
  const cats = store.categories('expense').filter((c) => !used.has(c.id) || c.id === budget?.categoryId);
  openSheet({
    title: budget ? 'Лимит' : 'Новый лимит на месяц',
    body: `<form autocomplete="off">
      <label class="field"><span class="label">Категория</span><select class="input" name="categoryId" ${budget ? 'disabled' : ''}>
        ${cats.map((c) => `<option value="${c.id}" ${c.id === budget?.categoryId ? 'selected' : ''}>${esc(c.icon)} ${esc(c.name)}</option>`).join('')}</select></label>
      <label class="field"><span class="label">Сумма в месяц, ${esc(currencySign())}</span><input class="input num" name="limit" inputmode="decimal" required value="${budget?.limit ? inputValue(budget.limit) : ''}" placeholder="0"></label>
      ${actions(!!budget, 'Сохранить', 'bDelete')}
    </form>`,
    onMount(body) {
      const form = body.querySelector('form');
      setTimeout(() => form.limit.focus(), 280);
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const limit = readAmount(form.limit, budget?.limit);
        if (!(limit > 0)) return;
        const categoryId = budget?.categoryId || form.categoryId.value;
        if (!categoryId) return;
        store.put('budgets', { id: budget?.id || 'b_' + categoryId, categoryId, limit });
        closeSheet(); toast('Лимит сохранён', { type: 'success' });
      });
      body.querySelector('#bDelete')?.addEventListener('click', () => { store.remove('budgets', budget.id); closeSheet(); });
    },
  });
}

// ---------- Регулярная операция ----------

export function recurringSheet(r = null) {
  let type = r?.type || 'expense';
  const d = new Date();
  openSheet({
    title: r ? 'Регулярная операция' : 'Новая регулярная операция',
    body: `<form autocomplete="off">
      ${seg('type', [{ v: 'expense', label: 'Расход' }, { v: 'income', label: 'Доход' }], type)}
      <label class="field"><span class="label">Название</span><input class="input" name="name" required maxlength="40" value="${esc(r?.name || '')}" placeholder="Аренда, Netflix…"></label>
      <label class="field"><span class="label">Сумма, ${esc(currencySign())}</span><input class="input num" name="amount" inputmode="decimal" required value="${r ? inputValue(r.amount) : ''}" placeholder="0"></label>
      <label class="field"><span class="label">Категория</span><select class="input" name="categoryId"></select></label>
      <div class="row gap">
        <label class="field grow"><span class="label">Повтор</span><select class="input" name="freq">
          <option value="monthly" ${!r || r.freq === 'monthly' ? 'selected' : ''}>Каждый месяц</option>
          <option value="weekly" ${r?.freq === 'weekly' ? 'selected' : ''}>Каждую неделю</option>
          <option value="biweekly" ${r?.freq === 'biweekly' ? 'selected' : ''}>Каждые 2 недели</option>
          <option value="yearly" ${r?.freq === 'yearly' ? 'selected' : ''}>Каждый год</option></select></label>
        <label class="field" style="width:100px" data-for="monthly yearly"><span class="label">Число</span>
          <select class="input" name="day">${Array.from({ length: 31 }, (_, i) => `<option ${(r?.day || d.getDate()) === i + 1 ? 'selected' : ''}>${i + 1}</option>`).join('')}</select></label>
      </div>
      <div class="row gap">
        <label class="field grow" data-for="yearly"><span class="label">Месяц</span>
          <select class="input" name="month">${Array.from({ length: 12 }, (_, i) => `<option value="${i}" ${(r?.month ?? d.getMonth()) === i ? 'selected' : ''}>${monthGen(i)}</option>`).join('')}</select></label>
        <label class="field grow" data-for="biweekly"><span class="label">Ближайшая оплата</span>
          <input class="input" type="date" name="start" value="${r?.start || today()}"></label>
        <label class="field grow" data-for="weekly"><span class="label">День недели</span>
          <select class="input" name="weekday">${[1, 2, 3, 4, 5, 6, 0].map((i) => `<option value="${i}" ${(r?.weekday ?? 1) === i ? 'selected' : ''}>${weekdayName(i)}</option>`).join('')}</select></label>
      </div>
      <div class="field" id="recScope" ${type === 'expense' ? '' : 'hidden'}><div class="label">Чья трата</div>${seg('scope', SCOPES, r?.scope || 'shared')}</div>
      <div class="field"><div class="label">Кто</div>${picks('person', peopleOptions(), r?.person && r.person !== store.COMMON ? r.person : store.me())}</div>
      <div class="field"><div class="label">Кошелёк</div>${picks('wallet', walletOptions(), r?.wallet || store.defaultWallet(store.me()))}</div>
      <p class="hint" id="recNext"></p>
      ${actions(!!r, 'Сохранить', 'rDelete')}
    </form>`,
    onMount(body) {
      const form = body.querySelector('form');
      const fillCats = () => { form.categoryId.innerHTML = store.categories(type).map((c) => `<option value="${c.id}" ${c.id === r?.categoryId ? 'selected' : ''}>${esc(c.icon)} ${esc(c.name)}</option>`).join(''); };
      const calcNext = () => store.nextOccurrence({ freq: form.freq.value, day: form.day.value, weekday: form.weekday.value, month: form.month.value, start: form.start.value }, addDays(today(), -1));
      const sync = () => {
        body.querySelectorAll('[data-for]').forEach((el) => { el.hidden = !el.dataset.for.split(' ').includes(form.freq.value); });
        body.querySelector('#recNext').textContent = `Ближайшая: ${shortDate(calcNext())}. Добавится сама, когда откроете приложение.`;
      };
      fillCats(); sync();
      bindSeg(body, 'type', (v) => { type = v; fillCats(); body.querySelector('#recScope').hidden = type !== 'expense'; });
      form.addEventListener('change', sync);
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const amount = readAmount(form.amount, r?.amount);
        if (!form.name.value.trim() || !(amount > 0)) { toast('Укажите название и сумму', { type: 'error' }); return; }
        const rec = {
          ...(r || {}), name: form.name.value.trim(), type, amount, categoryId: form.categoryId.value,
          person: radioValue(form, 'person'), wallet: radioValue(form, 'wallet'), scope: type === 'expense' ? segValue(body, 'scope') : null,
          freq: form.freq.value, day: Number(form.day.value), weekday: Number(form.weekday.value), month: Number(form.month.value), active: r?.active ?? true,
          start: form.freq.value === 'biweekly' ? form.start.value || today() : null,
        };
        if (!r || ['freq', 'day', 'weekday', 'month', 'start'].some((k) => (r[k] ?? null) !== rec[k])) rec.nextDate = calcNext();
        store.put('recurring', rec);
        store.runRecurring();
        closeSheet(); toast('Сохранено', { type: 'success' });
      });
      body.querySelector('#rDelete')?.addEventListener('click', async () => {
        if (await confirmDialog(`Удалить «${r.name}»? Уже созданные операции останутся.`)) store.remove('recurring', r.id);
      });
    },
  });
}


// ---------- Реакции и комментарии к операции ----------

const REACTIONS = ['❤️', '👍', '😂', '😮', '🙈', '💸'];

/** Блок реакций для окна операции: свои эмодзи и комментарий, плюс что ответил второй. */
export function reactionsBlock(tx) {
  const meId = store.me();
  const mine = store.get('reactions', store.reactionId(tx.id, meId)) || {};
  const others = store.reactionsFor(tx.id).filter((r) => r.person !== meId);
  return `<div class="field" id="reactBox"><div class="label">Реакция</div>
    ${others.map((r) => `<p class="small">${esc(store.personName(r.person))}: ${r.emoji ? esc(r.emoji) : ''} ${r.text ? `«${esc(r.text)}»` : ''}</p>`).join('')}
    <div class="chips">${REACTIONS.map((e) => `<button type="button" class="chip react ${mine.emoji === e ? 'on' : ''}" data-react="${e}">${e}</button>`).join('')}</div>
    <div class="row gap"><input class="input grow" id="reactText" maxlength="140" enterkeyhint="done" placeholder="Комментарий…" value="${esc(mine.text || '')}"><button type="button" class="btn ghost sm" id="reactSend">ОК</button></div>
  </div>`;
}

export function bindReactions(body, tx) {
  const meId = store.me();
  const id = store.reactionId(tx.id, meId);
  const save = (patch) => {
    const cur = store.get('reactions', id) || { id, txId: tx.id, person: meId };
    store.put('reactions', { ...cur, ...patch, at: Date.now() });
  };
  body.querySelectorAll('[data-react]').forEach((b) => b.addEventListener('click', () => {
    const on = b.classList.contains('on');
    body.querySelectorAll('[data-react]').forEach((el) => el.classList.remove('on'));
    if (!on) b.classList.add('on');
    save({ emoji: on ? '' : b.dataset.react });
    haptic();
  }));
  const text = body.querySelector('#reactText');
  const send = () => { save({ text: text.value.trim() }); toast('Комментарий сохранён', { type: 'success' }); };
  body.querySelector('#reactSend')?.addEventListener('click', send);
  text?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); send(); } });
}

/** Помощники форм — для окон из других модулей (желания). */
export const formKit = { seg, bindSeg, segValue, picks, radioValue, amountField, autosize, readAmount, actions, shake, peopleOptions, walletOptions };
