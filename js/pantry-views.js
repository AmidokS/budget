// Экран «Запасы» (#/shop/pantry): что есть дома и сколько, что заканчивается, что скоро испортится.
// Расчёты — в pantry.js, отделы и количество — в groceries.js.

import * as store from './store.js';
import { openSheet, closeSheet, toast, haptic, confirmDialog, icon } from './ui.js';
import { card, empty, houseTabs } from './view-kit.js';
import { picks, radioValue, shake, actions } from './form-kit.js';
import { CATS, catOf, catOrder, guessCat, parseQty, splitItems, UNITS, unitOf, norm } from './groceries.js';
import * as P from './pantry.js';
import { esc, shortDate } from './utils.js';

let filter = 'all'; // all / must / need / exp
let query = '';     // поиск по названию

export const setPantryFilter = (v) => { filter = v; };

const expText = (x) => {
  const { days } = P.pantryState(x);
  if (days == null) return '';
  return days < 0 ? `срок вышел ${shortDate(x.expires)}` : days === 0 ? 'годен до сегодня' : days === 1 ? 'годен до завтра' : `годен до ${shortDate(x.expires)}`;
};

function row(x) {
  const st = P.pantryState(x);
  const inList = P.inShopList(x.name);
  const meta = [x.must ? 'всегда дома' : '', expText(x), x.where ? `📍 ${esc(x.where)}` : '', inList ? '🛒 в списке' : ''].filter(Boolean).join(' · ');
  const cls = st.expired ? 'bad' : st.low || st.out ? 'low' : st.expSoon ? 'soon' : '';
  return `<div class="pan-row ${cls}">
    <button class="shop-name" data-action="pantryEdit" data-id="${x.id}"><b>${esc(x.name)}</b>${meta ? `<small>${meta}</small>` : ''}</button>
    ${x.qty == null
      ? `<button class="chip pan-ask" data-action="pantryQty" data-id="${x.id}">сколько?</button>`
      : `<div class="pan-qty">
        <button data-action="pantryStep" data-id="${x.id}" data-d="-1" aria-label="Меньше: ${esc(x.name)}" ${x.qty <= 0 ? 'disabled' : ''}>−</button>
        <b>${esc(P.qtyText(x))}</b>
        <button data-action="pantryStep" data-id="${x.id}" data-d="1" aria-label="Больше: ${esc(x.name)}">+</button></div>`}
    ${(st.out || st.low) && !inList ? `<button class="pan-cart" data-action="pantryToShop" data-id="${x.id}" aria-label="В список покупок: ${esc(x.name)}">🛒</button>` : ''}
  </div>`;
}

export function pantryView() {
  const all = P.pantry();
  const head = `${houseTabs('pantry')}
    <form class="shop-add" id="panAdd" autocomplete="off">
      <input class="input" name="item" id="panInput" placeholder="Что есть дома? сахар 2 пачки" enterkeyhint="done" maxlength="200">
      <button class="btn primary" type="submit" aria-label="Добавить">+</button>
    </form>`;
  if (!all.length) {
    return `<div class="view">${head}
      ${empty('🏠', 'Запасы дома', 'Записывайте, что есть дома и сколько: «сахар 1 пачка», «лимоны 2». Отметьте, что должно быть всегда, — когда заканчивается, оно само попадёт в список покупок. А купили по списку — запас прибавится сам.',
        '<div class="row gap" style="justify-content:center;flex-wrap:wrap"><button class="btn primary" data-action="pantryStarter">Базовые запасы</button><button class="btn ghost" data-action="pantryEdit">Своё</button></div>')}</div>`;
  }
  const need = all.filter((x) => { const s = P.pantryState(x); return s.low || (s.out && x.must); });
  const exp = P.expiring(3);
  const must = all.filter((x) => x.must);
  const unknown = all.filter((x) => x.qty == null).length;
  const chip = (v, label, n) => (n || v === 'all' ? `<button class="chip ${filter === v ? 'on' : ''}" data-action="pantryFilter" data-v="${v}">${label}${n != null ? ` · ${n}` : ''}</button>` : '');
  if ((filter === 'need' && !need.length) || (filter === 'exp' && !exp.length) || (filter === 'must' && !must.length)) filter = 'all';
  const q = norm(query);
  // поиск — по всем запасам, без учёта фильтра
  const list = q ? all.filter((x) => norm(x.name).includes(q) || norm(x.where || '').includes(q))
    : filter === 'need' ? need : filter === 'exp' ? exp : filter === 'must' ? must : all;
  const groups = new Map();
  for (const x of list) { const k = x.cat || guessCat(x.name); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(x); }
  const body = [...groups.entries()].sort((a, b) => catOrder(a[0]) - catOrder(b[0]))
    .map(([k, xs]) => `${groups.size > 1 ? `<div class="shop-sec">${catOf(k).icon} ${catOf(k).name}</div>` : ''}${xs.map(row).join('')}`).join('');
  const needOut = need.filter((x) => !P.inShopList(x.name));
  const search = all.length > 6 ? `<label class="search">${icon('search', 20)}<input type="search" id="panSearch" placeholder="Найти в запасах" value="${esc(query)}" enterkeyhint="search" autocomplete="off"></label>` : '';
  if (q) {
    return `<div class="view">${head}${search}
      ${list.length ? card(`Нашлось · ${list.length}`, '', list.map(row).join(''), { tight: true })
        : `<div class="empty"><span class="em">🔍</span><h3>Не нашлось «${esc(query)}»</h3><p>Такого в запасах нет.</p><button class="btn primary" data-action="pantryEdit" data-name="${esc(query)}">+ Добавить «${esc(query)}»</button></div>`}
    </div>`;
  }
  return `<div class="view">${head}${search}
    <div class="chips scroll">${chip('all', 'Всё', all.length)}${chip('need', '⚠️ Заканчивается', need.length)}${chip('exp', '⏳ Срок', exp.length)}${must.length < all.length ? chip('must', 'Всегда дома', must.length) : ''}</div>
    ${filter === 'all' && need.length ? `<div class="insight warn pan-need"><span class="spark">⚠️</span><p>Заканчивается: ${need.slice(0, 4).map((x) => esc(x.name.toLowerCase())).join(', ')}${need.length > 4 ? ` и ещё ${need.length - 4}` : ''}
      <small>${needOut.length ? `${needOut.length === need.length ? 'Ещё не в списке покупок' : `В списке уже ${need.length - needOut.length}, остальные — добавьте`}` : 'Всё уже в списке покупок 👍'}</small>
      ${needOut.length ? `<button class="btn sm primary" data-action="pantryAllToShop" style="margin-top:10px">🛒 Добавить в список${needOut.length > 1 ? ` (${needOut.length})` : ''}</button>` : ''}</p></div>` : ''}
    ${filter === 'all' && exp.length ? `<div class="insight info"><span class="spark">⏳</span><p>${exp.some((x) => P.pantryState(x).expired) ? 'Срок вышел или скоро выйдет' : 'Скоро выйдет срок'}: ${exp.slice(0, 3).map((x) => `${esc(x.name.toLowerCase())} (${P.pantryState(x).days < 0 ? 'уже' : P.pantryState(x).days === 0 ? 'сегодня' : P.pantryState(x).days === 1 ? 'завтра' : shortDate(x.expires)})`).join(', ')}<small>Используйте в первую очередь</small></p></div>` : ''}
    ${card(filter === 'all' ? `Дома · ${all.length}` : `${{ need: 'Заканчивается', exp: 'Срок годности', must: 'Всегда дома' }[filter]} · ${list.length}`, '<button class="link" data-action="pantryEdit">+ Добавить</button>', body, { tight: true })}
    ${unknown ? `<p class="hint">Нажмите «сколько?», чтобы указать количество${unknown > 1 ? ` (не указано у ${unknown})` : ''}.</p>` : ''}
    <p class="hint">💡 «−» — использовали, «+» — докупили. Купили по списку — запас прибавится сам. Отметьте «всегда дома» у того, что должно быть всегда: закончится — само попадёт в список покупок.</p>
  </div>`;
}

export function bindPantry(view, rerender) {
  const s = view.querySelector('#panSearch');
  let t = 0;
  s?.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { query = s.value; rerender?.(); }, 150); });
  const form = view.querySelector('#panAdd');
  if (!form) return;
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = form.item.value.trim();
    if (!text) return;
    let added = 0, updated = 0, last = null;
    for (const raw of splitItems(text)) {
      const p = parseQty(raw);
      const cur = P.findPantry(p.name);
      if (cur) { if (p.qty != null) { P.setQty(cur.id, p.qty); updated++; } last = cur; continue; }
      last = P.savePantry({ name: p.name, qty: p.qty, unit: p.unit || 'шт', must: false });
      added++;
    }
    form.item.value = '';
    haptic();
    if (added === 1 && !updated && last.qty == null) { pantrySheet(last.id); return; }
    toast(added ? `Добавлено: ${added}${updated ? `, обновлено: ${updated}` : ''}` : updated ? 'Количество обновлено' : 'Уже есть в запасах',
      { type: 'success', action: added === 1 ? 'Настроить' : undefined, onAction: () => pantrySheet(last.id) });
    setTimeout(() => view.querySelector('#panInput')?.focus(), 50);
  });
}

/** − / + : «всегда дома» стало мало — само в список покупок. */
export function pantryStep(id, d) {
  const r = P.stepPantry(id, Number(d));
  if (!r) return;
  haptic();
  if (r.shopId) toast(`${r.item.name} заканчивается — добавил в список покупок`, { type: 'success', action: 'Не надо', onAction: () => store.remove('shared', r.shopId), timeout: 4500 });
}

/** Новый запас или изменить: сколько, всегда ли дома, с какого количества «заканчивается», срок годности. */
export function pantrySheet(id, preset = {}) {
  const x = id ? store.get('shared', id) : null;
  const v = { name: '', qty: null, unit: 'шт', must: false, low: null, expires: '', where: '', note: '', cat: '', ...preset, ...(x || {}) };
  const lowVal = v.low ?? unitOf(v.unit).low;
  openSheet({
    title: x ? esc(x.name) : 'Добавить в запасы',
    body: `<form autocomplete="off" novalidate>
      <label class="field"><span class="label">Что</span><input class="input" name="name" maxlength="50" value="${esc(v.name)}" placeholder="Например, сахар"></label>
      <div class="row gap">
        <label class="field" style="width:110px"><span class="label">Сколько есть</span><input class="input num" name="qty" inputmode="decimal" value="${v.qty == null ? '' : String(v.qty).replace('.', ',')}" placeholder="?"></label>
        <div class="field grow"><div class="label">&nbsp;</div>${picks('unit', UNITS.map((u) => ({ v: u.v, label: u.v })), v.unit).replace('class="chips"', 'class="chips scroll"')}</div>
      </div>
      <label class="switch-row"><input type="checkbox" name="must" ${v.must ? 'checked' : ''}><span>Всегда должно быть дома<small class="dim" style="display:block;font-weight:500">заканчивается — само попадёт в список покупок</small></span></label>
      <label class="field" id="pLowF" style="margin-top:12px" ${v.must ? '' : 'hidden'}><span class="label">«Заканчивается», когда осталось</span><input class="input num" name="low" inputmode="decimal" value="${String(lowVal).replace('.', ',')}"></label>
      <div class="row gap" style="margin-top:12px">
        <label class="field grow"><span class="label">Годен до (если важно)</span><input class="input" type="date" name="expires" value="${esc(v.expires || '')}" style="color-scheme:dark"></label>
        <label class="field grow"><span class="label">Где покупаем</span><input class="input" name="where" maxlength="30" value="${esc(v.where || '')}" placeholder="Biedronka"></label>
      </div>
      <label class="field"><span class="label">Отдел</span><select class="input" name="cat">${CATS.map((c) => `<option value="${c.k}" ${c.k === (v.cat || guessCat(v.name)) ? 'selected' : ''}>${c.icon} ${c.name}</option>`).join('')}</select></label>
      <label class="field"><span class="label">Заметка</span><input class="input" name="note" maxlength="200" value="${esc(v.note || '')}" placeholder="какой бренд, где лежит"></label>
      ${actions(!!x, x ? 'Сохранить' : 'Добавить', 'pDel')}
    </form>`,
    onMount(body) {
      const form = body.querySelector('form');
      let catTouched = !!v.cat;
      form.cat.addEventListener('change', () => { catTouched = true; });
      form.name.addEventListener('input', () => { if (!catTouched) form.cat.value = guessCat(form.name.value); });
      const sync = () => { body.querySelector('#pLowF').hidden = !form.must.checked; };
      form.must.addEventListener('change', sync);
      // другая единица — и порог «заканчивается» по умолчанию для неё
      form.addEventListener('change', (e) => { if (e.target.name === 'unit' && !x) form.low.value = String(unitOf(e.target.value).low).replace('.', ','); });
      if (!x && !v.name) setTimeout(() => form.name.focus(), 280);
      else if (v.qty == null) setTimeout(() => form.qty.focus(), 280);
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const name = form.name.value.trim();
        if (!name) { form.name.focus(); shake(form.name); return; }
        const dup = P.findPantry(name);
        if (dup && dup.id !== x?.id) { toast(`«${dup.name}» уже есть в запасах`); form.name.focus(); shake(form.name); return; }
        const num = (s) => (String(s).trim() === '' ? null : Number(String(s).replace(',', '.')));
        const qty = num(form.qty.value);
        if (qty != null && !(qty >= 0)) { form.qty.focus(); shake(form.qty); return; }
        const before = x && P.pantryState(x);
        const saved = P.savePantry({ id: x?.id, name, qty, unit: radioValue(form, 'unit') || 'шт', must: form.must.checked, low: form.must.checked ? num(form.low.value) : null,
          expires: form.expires.value, where: form.where.value, note: form.note.value, cat: form.cat.value });
        closeSheet();
        // стало «заканчивается» — в список покупок, как и кнопкой «−»
        const shopId = !(before?.low) && P.pantryState(saved).low ? P.addToShop(saved) : null;
        toast(shopId ? `${saved.name} заканчивается — добавил в список покупок` : x ? 'Сохранено' : 'Добавлено в запасы', { type: 'success' });
      });
      body.querySelector('#pDel')?.addEventListener('click', async () => {
        if (!await confirmDialog(`Удалить «${x.name}» из запасов?`)) return;
        store.remove('shared', x.id); closeSheet(true);
        toast('Удалено', { action: 'Вернуть', onAction: () => store.put('shared', { ...x }), timeout: 5000 });
      });
    },
  });
}

/** Запасы в том порядке, как они на экране: по отделам, внутри — по названию. */
const inOrder = () => P.pantry().slice().sort((a, b) => catOrder(a.cat || guessCat(a.name)) - catOrder(b.cat || guessCat(b.name)) || a.name.localeCompare(b.name, 'ru'));

/** «Сколько?» — быстро: − [число] + и единица. «Дальше» — следующий запас без количества, чтобы пройти все подряд. */
export function pantryQtySheet(id) {
  const x = store.get('shared', id);
  if (!x) return;
  const next = () => inOrder().find((y) => y.qty == null && y.id !== id);
  const left = P.pantry().filter((y) => y.qty == null && y.id !== id).length;
  const fmt = (n) => String(n).replace('.', ',');
  openSheet({
    title: `${esc(x.name)} — сколько дома?`,
    body: `<form autocomplete="off" novalidate>
      <div class="qty-pick">
        <button type="button" class="icon-btn" data-q="-1" aria-label="Меньше">−</button>
        <input class="input num" name="qty" inputmode="decimal" value="${x.qty == null ? 1 : fmt(x.qty)}" aria-label="Сколько есть">
        <button type="button" class="icon-btn" data-q="1" aria-label="Больше">+</button>
      </div>
      ${picks('unit', UNITS.map((u) => ({ v: u.v, label: u.v })), x.unit || 'шт').replace('class="chips"', 'class="chips scroll"')}
      <div class="row gap" style="margin-top:12px"><button type="button" class="btn ghost sm grow" data-zero>Нет дома</button><button type="button" class="btn ghost sm grow" data-more>Подробнее…</button></div>
      <div class="form-actions"><button class="btn primary grow" type="submit">${left ? `Дальше → · ещё ${left}` : 'Готово'}</button></div>
    </form>`,
    onMount(body) {
      const form = body.querySelector('form');
      const num = () => Number(String(form.qty.value).replace(',', '.')) || 0;
      const step = () => unitOf(radioValue(form, 'unit') || 'шт').step;
      body.querySelectorAll('[data-q]').forEach((b) => b.addEventListener('click', () => {
        form.qty.value = fmt(Math.max(0, Math.round((num() + step() * Number(b.dataset.q)) * 100) / 100)); haptic();
      }));
      const save = (qty) => {
        const before = P.pantryState(x);
        const saved = P.savePantry({ ...x, qty, unit: radioValue(form, 'unit') || x.unit || 'шт' });
        if (!before.low && P.pantryState(saved).low) { P.addToShop(saved); toast(`${saved.name} заканчивается — добавил в список покупок`, { type: 'success' }); }
        const n = next();
        if (n) { closeSheet(true); pantryQtySheet(n.id); } else closeSheet();
      };
      body.querySelector('[data-zero]').addEventListener('click', () => save(0));
      body.querySelector('[data-more]').addEventListener('click', () => { closeSheet(true); pantrySheet(id); });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const q = Number(String(form.qty.value).replace(',', '.'));
        if (!(q >= 0) || form.qty.value.trim() === '') { form.qty.focus(); shake(form.qty); return; }
        save(q);
      });
    },
  });
}

/** Базовые запасы: выбрать, что держим дома всегда. */
export function starterSheet() {
  openSheet({
    title: '🏠 Базовые запасы',
    body: `<form autocomplete="off">
      <p class="hint" style="margin-top:0">Снимите галочки с того, что вам не нужно. Всё выбранное — «всегда дома»: закончится — попадёт в список покупок. Сколько есть сейчас — укажете потом.</p>
      <div class="menu-prods">${P.STARTER_PANTRY.map((x, i) => `<label class="switch-row"><input type="checkbox" name="s${i}" ${P.findPantry(x.name) ? 'disabled' : 'checked'}><span>${esc(x.name)}${P.findPantry(x.name) ? '<small class="dim"> · уже есть</small>' : ''}</span></label>`).join('')}</div>
      <div class="form-actions"><button class="btn primary grow" type="submit">Добавить</button></div>
    </form>`,
    onMount(body) {
      const form = body.querySelector('form');
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const n = P.addStarterPantry(P.STARTER_PANTRY.filter((_, i) => form[`s${i}`].checked && !form[`s${i}`].disabled).map((x) => x.name));
        closeSheet();
        toast(n ? `Добавлено: ${n}. Теперь отметьте, сколько чего есть — «сколько?»` : 'Ничего не добавлено', { type: 'success', timeout: 5000 });
      });
    },
  });
}

/** Для главной: что заканчивается (и ещё не в списке) и что скоро испортится. */
export function pantryLines() {
  const need = P.needItems().filter((x) => !P.inShopList(x.name));
  const exp = P.expiring(1);
  return [
    need.length ? `🏠 Заканчивается: ${need.slice(0, 3).map((x) => esc(x.name.toLowerCase())).join(', ')}${need.length > 3 ? ` и ещё ${need.length - 3}` : ''}` : '',
    exp.length ? `⏳ Срок: ${exp.slice(0, 2).map((x) => `${esc(x.name.toLowerCase())} — ${P.pantryState(x).days < 0 ? 'вышел' : P.pantryState(x).days === 0 ? 'сегодня' : 'завтра'}`).join(', ')}` : '',
  ].filter(Boolean);
}

