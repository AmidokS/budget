// Экраны раздела «Дом»: меню на неделю (#/shop/menu) и дела со сроками (#/shop/tasks), карточка на главной.
// Расчёты — в house.js, список покупок — в shop.js.

import * as store from './store.js';
import { openSheet, closeSheet, toast, haptic, confirmDialog, icon } from './ui.js';
import { card, empty, houseTabs } from './view-kit.js';
import { picks, radioValue, shake, actions } from './form-kit.js';
import { addProducts } from './shop.js';
import { pantryLines } from './pantry-views.js';
import { findPantry, pantryState, qtyText } from './pantry.js';
import * as house from './house.js';
import { esc, plural, shortDate, today, addDays, parseDate } from './utils.js';

const WD = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
const WD_NOM = ['Воскресенье', 'Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота'];
const WD_ACC = ['воскресенье', 'понедельник', 'вторник', 'среду', 'четверг', 'пятницу', 'субботу'];
const MON_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const daysTo = (a, b) => Math.round((parseDate(b) - parseDate(a)) / 864e5);
const dayNum = (iso) => `${parseDate(iso).getDate()} ${MON_GEN[parseDate(iso).getMonth()]}`;
/** «на сегодня», «на завтра», «на пятницу». */
const onDay = (iso) => (iso === today() ? 'на сегодня' : iso === addDays(today(), 1) ? 'на завтра' : `на ${WD_ACC[parseDate(iso).getDay()]}`);
/** «через 3 дня», «завтра», «2 марта». */
const when = (iso) => { const n = daysTo(today(), iso); return n === 0 ? 'сегодня' : n === 1 ? 'завтра' : n < 0 ? shortDate(iso) : n <= 14 ? `через ${n} ${plural(n, 'день', 'дня', 'дней')}` : shortDate(iso); };

/** «сегодня», «вчера» или дата. */
const dayWord = (iso) => (iso === today() ? 'сегодня' : iso === addDays(today(), -1) ? 'вчера' : shortDate(iso));

/** Значки одной прокручиваемой строкой. */
const iconPicks = (list, sel) => picks('icon', (list.includes(sel) ? list : [sel, ...list]).map((e) => ({ v: e, label: e })), sel).replace('class="chips"', 'class="chips scroll"');
const FOOD = ['🍽️', '🍲', '🍛', '🍝', '🍗', '🥩', '🍖', '🐟', '🥗', '🥞', '🍳', '🥣', '🍕', '🍔', '🌯', '🥟', '🍜', '🍚', '🥘', '🧁'];
const TASK_ICONS = ['✅', '🧹', '🧽', '🛏️', '🪴', '🧊', '🫧', '💧', '🗑️', '🍽️', '🧺', '👕', '🛁', '🚽', '🪟', '🐈', '🐾', '🛒', '🍳', '💳', '🔧', '🚗', '🛡️', '🛢️', '🛞', '🪪', '🛂', '🚘', '💊', '🦷', '🐶', '📄'];

// ---------- Меню на неделю ----------

let weekOff = 0; // 0 — 7 дней с сегодня, 1 — следующие 7, -1 — прошлые 7

export function menuWeek(d) { weekOff = Math.max(-4, Math.min(8, weekOff + Number(d))); }

function weekTitle(start) {
  const end = addDays(start, 6);
  const range = parseDate(start).getMonth() === parseDate(end).getMonth()
    ? `${parseDate(start).getDate()}–${dayNum(end)}` : `${dayNum(start)} – ${dayNum(end)}`;
  return { title: weekOff === 0 ? 'Ближайшие 7 дней' : weekOff === 1 ? 'Следующие 7 дней' : weekOff === -1 ? 'Прошлые 7 дней' : range, range };
}

export function menuView() {
  house.pruneMeals();
  const list = house.dishes();
  if (!list.length) {
    return `<div class="view">${houseTabs('menu')}
      ${empty('🍲', 'Меню на неделю', 'Запишите блюда, которые вы обычно готовите, и что для них нужно. Потом расставьте их по дням — и все продукты одним нажатием попадут в список покупок.',
        `<div class="row gap" style="justify-content:center;flex-wrap:wrap"><button class="btn primary" data-action="dishStarter">Привычные блюда</button><button class="btn ghost" data-action="dishEdit">Своё блюдо</button></div>`)}
    </div>`;
  }
  const t = today();
  // 7 дней с сегодняшнего: в субботу видно и следующую неделю, а не только выходные
  const start = addDays(t, 7 * weekOff);
  const wt = weekTitle(start);
  const days = house.weekDays(start).map((d) => {
    const meals = house.mealsOn(d);
    return `<div class="menu-day ${d === t ? 'today' : ''} ${d < t ? 'past' : ''}">
      <div class="md-head"><b>${d === t ? 'Сег.' : WD[parseDate(d).getDay()]}</b><small>${parseDate(d).getDate()}</small></div>
      <div class="md-dishes">${meals.map((m) => `<button class="chip" data-action="mealOpen" data-date="${d}" data-id="${m.id}">${esc(m.icon)} ${esc(m.name)}</button>`).join('')}
        <button class="chip md-add" data-action="mealAdd" data-date="${d}" aria-label="Добавить блюдо ${onDay(d)}">${meals.length ? '+' : '+ блюдо'}</button></div>
    </div>`;
  }).join('');
  const from = weekOff === 0 ? t : start;
  const prods = weekOff < 0 ? [] : house.weekProducts(start, from);
  const need = prods.filter((p) => !p.inList);
  const nDishes = new Set(house.weekDays(start).filter((d) => d >= from).flatMap((d) => house.mealsOn(d).map((m) => m.id))).size;
  const noItems = house.weekDays(start).filter((d) => d >= from).flatMap((d) => house.mealsOn(d)).filter((m) => !m.items?.length);
  return `<div class="view">
    ${houseTabs('menu')}
    <div class="row between week-nav">
      <button class="icon-btn" data-action="menuWeek" data-d="-1" aria-label="Неделя назад" ${weekOff <= -4 ? 'disabled' : ''}>${icon('left')}</button>
      <div class="center"><b>${wt.title}</b>${weekOff >= -1 && weekOff <= 1 ? `<small class="dim" style="display:block">${wt.range}</small>` : ''}</div>
      <button class="icon-btn" data-action="menuWeek" data-d="1" aria-label="Неделя вперёд" style="transform:scaleX(-1)">${icon('left')}</button>
    </div>
    <section class="card tight menu-week">${days}</section>
    ${weekOff < 0 ? '' : card(weekOff === 0 ? 'Продукты на эти 7 дней' : 'Продукты на следующие 7 дней', '', `
      <p class="small muted" style="margin:0 0 ${need.length ? 12 : 2}px">${need.length
        ? `${need.length} ${plural(need.length, 'продукт', 'продукта', 'продуктов')} для ${nDishes} ${plural(nDishes, 'блюда', 'блюд', 'блюд')}${prods.length > need.length ? ` · ещё ${prods.length - need.length} уже в списке покупок` : ''}`
        : prods.length ? 'Всё нужное уже в списке покупок 👍' : 'Расставьте блюда по дням — здесь соберутся продукты.'}</p>
      ${noItems.length ? `<p class="small warn-text" style="margin:0 0 10px">У ${noItems.length > 1 ? 'блюд' : 'блюда'} ${noItems.slice(0, 3).map((m) => `«${esc(m.name)}»`).join(', ')} не записаны продукты — нажмите на него, чтобы добавить.</p>` : ''}
      ${need.length ? `<button class="btn primary full" data-action="menuToShop" data-start="${start}" data-from="${from}">🛒 В список покупок</button>` : ''}`)}
    ${card(`Наши блюда · ${list.length}`, '<button class="link" data-action="dishEdit">+ Блюдо</button>', list.map((d) => {
      const last = house.lastCooked(d.id);
      const items = d.items || [];
      return `<button class="item" data-action="dishEdit" data-id="${d.id}"><span class="em sm">${esc(d.icon)}</span>
        <span class="t"><b>${esc(d.name)}</b><small>${items.length ? esc(items.slice(0, 4).join(', ')) + (items.length > 4 ? ` и ещё ${items.length - 4}` : '') : 'продукты не записаны'}${last ? ` · готовили ${shortDate(last)}` : ''}</small></span></button>`;
    }).join(''), { tight: true })}
  </div>`;
}

/** Добавить блюдо на день: сначала то, что давно не готовили, потом все, или новое. */
export function mealAddSheet(date) {
  // окно вокруг дня: не предлагать то, что уже стоит рядом
  const start = addDays(date, -3);
  const on = new Set(house.mealsOn(date).map((d) => d.id));
  const sug = house.suggestDishes(start, 3).filter((d) => !on.has(d.id));
  const cooked = house.dishes().some((d) => house.lastCooked(d.id));
  const rest = house.dishes().filter((d) => !on.has(d.id) && !sug.some((s) => s.id === d.id));
  const btn = (d) => `<button type="button" class="chip" data-dish="${d.id}">${esc(d.icon)} ${esc(d.name)}</button>`;
  openSheet({
    title: `🍲 ${date === today() ? 'Сегодня' : date === addDays(today(), 1) ? 'Завтра' : WD_NOM[parseDate(date).getDay()]}, ${dayNum(date)}`,
    body: `<form autocomplete="off">
      ${sug.length ? `<div class="label">${cooked ? 'Давно не готовили' : 'Предлагаем'}</div><div class="chips">${sug.map(btn).join('')}</div>` : ''}
      ${rest.length ? `<div class="label" style="margin-top:14px">Все блюда</div><div class="chips">${rest.map(btn).join('')}</div>` : ''}
      <div class="label" style="margin-top:14px">Новое блюдо</div>
      <div class="shop-add"><input class="input" name="name" maxlength="50" placeholder="Например, голубцы" enterkeyhint="done"><button class="btn primary" type="submit" aria-label="Добавить">+</button></div>
    </form>`,
    onMount(body) {
      const form = body.querySelector('form');
      body.addEventListener('click', (e) => {
        const id = e.target.closest('[data-dish]')?.dataset.dish;
        if (!id) return;
        house.addMeal(date, id); haptic(); closeSheet();
        toast(`${house.dish(id)?.name} — ${onDay(date)}`, { type: 'success' });
      });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const name = form.name.value.trim();
        if (!name) { form.name.focus(); shake(form.name); return; }
        const same = house.dishes().find((d) => d.name.toLowerCase() === name.toLowerCase());
        const d = same || house.saveDish({ name, items: [] });
        house.addMeal(date, d.id);
        closeSheet(true);
        if (same) toast(`${same.name} — ${onDay(date)}`, { type: 'success' });
        else dishSheet(d.id, { fresh: true });
      });
    },
  });
}

/** Блюдо в меню: что нужно, как готовить; убрать с этого дня. */
export function mealSheet(date, id) {
  const d = house.dish(id);
  if (!d) return;
  openSheet({
    title: `${esc(d.icon)} ${esc(d.name)}`,
    body: `<p class="small muted" style="margin:0 0 10px">${onDay(date)[0].toUpperCase()}${onDay(date).slice(1)}, ${dayNum(date)}</p>
      ${d.items?.length ? `<div class="label">Что нужно</div><p style="margin:4px 0 12px;line-height:1.5">${esc(d.items.join(', '))}</p>` : '<p class="small warn-text">Продукты не записаны — нажмите «Изменить блюдо».</p>'}
      ${d.note ? `<div class="label">Как готовить</div><p class="small" style="white-space:pre-line;margin:4px 0 12px">${esc(d.note)}</p>` : ''}
      <div class="form-actions"><button class="btn ghost grow" id="mRemove">Убрать ${onDay(date)}</button><button class="btn primary grow" id="mEdit">Изменить блюдо</button></div>`,
    onMount(body) {
      body.querySelector('#mRemove').addEventListener('click', () => {
        house.removeMeal(date, id); closeSheet();
        toast('Убрано', { action: 'Вернуть', onAction: () => house.addMeal(date, id), timeout: 5000 });
      });
      body.querySelector('#mEdit').addEventListener('click', () => { closeSheet(true); dishSheet(id); });
    },
  });
}

/** Новое блюдо или изменить: название, значок, продукты (по строке), как готовить. */
export function dishSheet(id, { fresh = false } = {}) {
  const d = id ? house.dish(id) : null;
  openSheet({
    title: fresh ? `Что нужно для «${esc(d.name)}»?` : d ? 'Блюдо' : 'Новое блюдо',
    body: `<form autocomplete="off" novalidate>
      <label class="field"><span class="label">Название</span><input class="input" name="name" maxlength="50" value="${esc(d?.name || '')}" placeholder="Например, плов"></label>
      <div class="field"><div class="label">Значок</div>${iconPicks(FOOD, d?.icon || '🍽️')}</div>
      <label class="field"><span class="label">Продукты — каждый с новой строки или через запятую</span><textarea class="input" name="items" rows="5" placeholder="Курица&#10;Рис&#10;Морковь">${esc((d?.items || []).join('\n'))}</textarea></label>
      <p class="hint">Пишите так, как пишете в список покупок: «Фарш», «Сметана». Одинаковые продукты разных блюд сольются в одну строку.</p>
      <label class="field"><span class="label">Как готовить (по желанию)</span><textarea class="input" name="note" rows="3" placeholder="Рецепт, ссылка, секрет бабушки">${esc(d?.note || '')}</textarea></label>
      ${actions(!!d && !fresh, 'Сохранить', 'dDel')}
    </form>`,
    onMount(body) {
      const form = body.querySelector('form');
      if (fresh) setTimeout(() => form.items.focus(), 280);
      else if (!d) setTimeout(() => form.name.focus(), 280);
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        if (!form.name.value.trim()) { form.name.focus(); shake(form.name); return; }
        house.saveDish({ id: d?.id, name: form.name.value, icon: radioValue(form, 'icon'), items: form.items.value, note: form.note.value });
        closeSheet(); toast(d ? 'Блюдо сохранено' : 'Блюдо добавлено', { type: 'success' });
      });
      body.querySelector('#dDel')?.addEventListener('click', async () => {
        if (!await confirmDialog(`Удалить «${d.name}»? Из меню оно тоже пропадёт.`)) return;
        store.remove('shared', d.id); closeSheet(true);
        toast('Блюдо удалено', { action: 'Вернуть', onAction: () => store.put('shared', { ...d }), timeout: 5000 });
      });
    },
  });
}

/** Привычные блюда: снять галочки с того, что не готовим. */
export function addStarter() {
  const have = new Set(house.dishes().map((d) => d.name.toLowerCase()));
  openSheet({
    title: '🍲 Привычные блюда',
    body: `<form autocomplete="off">
      <p class="hint" style="margin-top:0">Снимите галочки с того, что вы не готовите. Продукты потом можно поправить — нажмите на блюдо.</p>
      <div class="menu-prods">${house.STARTER_DISHES.map((d, i) => { const got = have.has(d.name.toLowerCase());
        return `<label class="switch-row"><input type="checkbox" name="d${i}" ${got ? 'disabled' : 'checked'}><span>${esc(d.icon)} ${esc(d.name)}<small class="dim"> · ${got ? 'уже есть' : esc(d.items.join(', ').toLowerCase())}</small></span></label>`; }).join('')}</div>
      <div class="form-actions"><button class="btn primary grow" type="submit">Добавить</button></div>
    </form>`,
    onMount(body) {
      const form = body.querySelector('form');
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const n = house.addStarterDishes(house.STARTER_DISHES.filter((_, i) => form[`d${i}`].checked && !form[`d${i}`].disabled).map((d) => d.name));
        closeSheet();
        toast(n ? `Добавлено блюд: ${n}` : 'Ничего не добавлено', { type: 'success' });
      });
    },
  });
}

/** Продукты недели → в список покупок: снимите галочки с того, что уже есть дома. */
export function menuToShopSheet(start, from) {
  const need = house.weekProducts(start, from).filter((p) => !p.inList);
  if (!need.length) { toast('Всё уже в списке'); return; }
  openSheet({
    title: '🛒 В список покупок',
    body: `<form autocomplete="off">
      <p class="hint" style="margin-top:0">Снимите галочки с того, что уже есть дома.</p>
      <div class="menu-prods">${need.map((p, i) => { const h = findPantry(p.name); const home = h && h.qty > 0 && !pantryState(h).low;
        return `<label class="switch-row"><input type="checkbox" name="p${i}" ${home ? '' : 'checked'}><span>${esc(p.name)}<small class="dim"> · ${home ? `дома: ${esc(qtyText(h))}` : esc(p.dishes.join(', '))}</small></span></label>`; }).join('')}</div>
      <div class="form-actions"><button class="btn primary grow" type="submit">Добавить</button></div>
    </form>`,
    onMount(body) {
      const form = body.querySelector('form');
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const pick = need.filter((_, i) => form[`p${i}`].checked).map((p) => ({ name: p.name, note: `для: ${p.dishes.join(', ').toLowerCase()}` }));
        const n = addProducts(pick);
        closeSheet();
        toast(n ? `В списке покупок +${n}` : 'Ничего не добавлено', { type: 'success', action: n ? 'Открыть' : undefined, onAction: () => { location.hash = '#/shop'; } });
      });
    },
  });
}

// ---------- Дела и сроки ----------

const unitWord = (n, u) => { const x = house.UNITS.find((y) => y.v === u); return x ? plural(n, x.one, x.few, x.many) : ''; };
const EVERY_ONE = { day: 'Каждый', week: 'Каждую', month: 'Каждый', year: 'Каждый' };

/** Поля «как часто»: «Каждую [1] неделю», «Каждые [2] недели» — слова меняются вместе с числом. */
function repeatFields(v, repeat) {
  const n = Math.max(1, Number(v.every) || 1), unit = v.unit || 'week';
  return `<div class="field"><div class="label">Как часто</div>${picks('rep', [{ v: 'once', label: 'Один раз' }, { v: 'repeat', label: 'Повторять' }], repeat ? 'repeat' : 'once')}</div>
      <div class="row gap" id="tRepeat" ${repeat ? '' : 'hidden'}>
        <label class="field" style="width:110px"><span class="label" id="tEveryL">${n === 1 ? EVERY_ONE[unit] : 'Каждые'}</span><input class="input num" name="every" inputmode="numeric" value="${n}"></label>
        <div class="field grow"><div class="label">&nbsp;</div>${picks('unit', house.UNITS.map((u) => ({ v: u.v, label: unitWord(n, u.v) })), unit)}</div>
      </div>`;
}
function bindRepeat(form, body) {
  const upd = () => {
    const n = Math.max(1, Math.round(Number(form.every.value) || 1));
    const unit = radioValue(form, 'unit') || 'week';
    body.querySelector('#tEveryL').textContent = n === 1 ? EVERY_ONE[unit] : 'Каждые';
    form.querySelectorAll('input[name=unit]').forEach((r) => { const lab = r.closest('label')?.querySelector('span') || r.nextElementSibling; if (lab) lab.textContent = unitWord(n, r.value); });
  };
  form.every.addEventListener('input', upd);
  form.addEventListener('change', (e) => { if (e.target.name === 'unit') upd(); });
}
/** «каждую неделю», «каждые 2 недели», «раз в год». */
function every(x) {
  if (!x.unit) return x.warn > 0 ? `действует до ${shortDate(x.due)}` : 'один раз';
  if (x.every === 1) return { day: 'каждый день', week: 'каждую неделю', month: 'каждый месяц', year: 'раз в год' }[x.unit];
  return `каждые ${x.every} ${unitWord(x.every, x.unit)}`;
}
const dueText = (x) => {
  const { days, state } = house.taskState(x);
  if (state === 'overdue') return -days === 1 ? 'вчера' : `${-days} ${plural(-days, 'день', 'дня', 'дней')} назад`;
  // срок документа — дата уже в описании, справа — сколько осталось
  if (x.warn > 0 && days > 14 && days <= Math.max(x.warn, 60)) return `через ${days} ${plural(days, 'день', 'дня', 'дней')}`;
  return when(x.due);
};

function taskRow(x) {
  const { state } = house.taskState(x);
  const who = house.taskWho(x);
  const meta = [every(x), x.who === 'turns' ? `очередь: ${esc(store.personName(who))}` : who ? esc(store.personName(who)) : '',
    x.lastDone ? `в прошлый раз ${esc(store.personName(x.lastBy))}, ${dayWord(x.lastDone)}` : '', x.note ? esc(x.note) : ''].filter(Boolean).join(' · ');
  return `<div class="shop-row task-row">
    <button class="shop-check" data-action="taskDone" data-id="${x.id}" aria-label="Сделано: ${esc(x.name)}"></button>
    <button class="shop-name" data-action="taskEdit" data-id="${x.id}"><b><span class="nw">${esc(x.icon)}&nbsp;</span>${esc(x.name)}</b><small>${meta}</small></button>
    <span class="task-due ${state}">${dueText(x)}</span>
  </div>`;
}

export function tasksView() {
  const open = house.openTasks();
  const done = house.doneTasks().slice(0, 10);
  const buttons = '<div class="row gap"><button class="btn primary grow" data-action="taskTemplates">📋 Готовые</button><button class="btn ghost grow" data-action="taskEdit">+ Своё дело</button></div>';
  const head = `${houseTabs('tasks')}${buttons}`;
  if (!open.length && !done.length) {
    return `<div class="view">${houseTabs('tasks')}
      ${empty('✅', 'Дела и сроки', 'Уборка по очереди, постельное бельё, фильтр для воды, цветы — приложение напомнит, когда пора, и покажет, чья очередь. Можно добавить и своё дело со сроком.', buttons)}</div>`;
  }
  const by = { overdue: [], today: [], soon: [], later: [] };
  for (const x of open) by[house.taskState(x).state].push(x);
  const group = (k, title) => (by[k].length ? card(`${title} · ${by[k].length}`, '', by[k].map(taskRow).join(''), { tight: true }) : '');
  return `<div class="view">${head}
    ${group('overdue', '⏰ Просрочено')}${group('today', 'Сегодня')}${group('soon', 'Скоро')}${group('later', 'Позже')}
    ${done.length ? card('Сделано', '', done.map((x) => `<div class="shop-row done"><button class="shop-check" data-action="taskUndo" data-id="${x.id}" aria-label="Вернуть: ${esc(x.name)}">✓</button>
      <span class="shop-name"><b>${esc(x.icon)} ${esc(x.name)}</b><small>${esc(store.personName(x.lastBy))}, ${dayWord(x.doneAt)}</small></span></div>`).join(''), { tight: true }) : ''}
    <p class="hint">💡 Нажмите на название — изменить или удалить (🗑 внизу). Нажмите на кружок — дело сделано, следующий срок посчитается сам${store.shared().people.length > 1 ? ', а очередь перейдёт ко второму' : ''}. Напоминания на телефоне — в Настройках → Уведомления.</p>
  </div>`;
}

/** Сделано: повторяющееся — на следующий срок, документ — спросить новую дату. */
export function taskDone(id) {
  const x = store.get('shared', id);
  if (!x) return;
  if (!x.unit && x.warn > 0) { docRenewSheet(x); return; }
  haptic();
  const after = house.completeTask(id);
  const next = after.unit ? ` Следующий раз — ${when(after.due)}${after.who === 'turns' ? `, очередь: ${store.personName(after.turn)}` : ''}.` : '';
  toast(`Сделано 👍${next}`, { type: 'success', action: 'Вернуть', onAction: () => house.undoTask(id), timeout: 5000 });
}

function docRenewSheet(x) {
  openSheet({
    title: `${esc(x.icon)} ${esc(x.name)}`,
    body: `<form autocomplete="off" novalidate>
      <p class="lead" style="margin-top:0">Продлили? Укажите, до какого числа теперь действует, — напомню заранее и в следующий раз.</p>
      <label class="field"><span class="label">Действует до</span><input class="input" type="date" name="due" value="" min="${today()}" style="color-scheme:dark"></label>
      <div class="form-actions"><button type="button" class="btn ghost grow" id="docDone">Больше не нужно</button><button class="btn primary grow" type="submit">Сохранить</button></div>
    </form>`,
    onMount(body) {
      const form = body.querySelector('form');
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        if (!form.due.value) { form.due.focus(); shake(form.due); return; }
        house.saveTask({ ...x, due: form.due.value });
        closeSheet(); toast(`Сохранено: до ${shortDate(form.due.value)}`, { type: 'success' });
      });
      body.querySelector('#docDone').addEventListener('click', () => {
        house.completeTask(x.id); closeSheet();
        toast('Убрано в «Сделано»', { action: 'Вернуть', onAction: () => house.undoTask(x.id), timeout: 5000 });
      });
    },
  });
}

export function taskUndo(id) { house.undoTask(id); haptic(); }

/** Готовые дела: нажал — сразу в списке дел; свои пишутся вверху; «✏️ Изменить список» — поправить или убрать. */
export function templatesSheet(editing = false) {
  openSheet({
    title: '📋 Готовые дела',
    body: '<div id="tplBox"></div>',
    onMount(body) {
      const box = body.querySelector('#tplBox');
      let list = [];
      const render = () => {
        list = house.taskTemplates();
        const have = new Set(house.openTasks().map((x) => x.name.toLowerCase()));
        const hid = house.hiddenTemplates();
        const chip = (x, i) => {
          if (editing) return `<button type="button" class="chip tpl-x" data-tedit="${i}">${esc(x.icon)} ${esc(x.name)} <b class="tpl-del" data-del="${i}" role="button" aria-label="Убрать: ${esc(x.name)}">✕</b></button>`;
          const got = have.has(x.name.toLowerCase());
          return `<button type="button" class="chip" data-tpl="${i}" ${got ? 'disabled' : ''}>${esc(x.icon)} ${esc(x.name)}${got ? ' ✓' : ''}</button>`;
        };
        box.innerHTML = `${editing ? '' : `<form class="row gap" id="tplAdd" autocomplete="off" novalidate style="margin-bottom:12px">
            <input class="input grow" name="t" maxlength="300" placeholder="Свои: вынести мусор, помыть посуду…" enterkeyhint="done">
            <button class="btn primary" type="submit">Добавить</button></form>`}
          <div class="chips">${list.map(chip).join('')}</div>
          ${!list.length ? '<p class="hint">Пока пусто — напишите свои дела выше.</p>' : ''}
          <p class="hint">${editing ? 'Нажмите на дело — поменять название, как часто и кто делает. ✕ — убрать из готовых. Уже добавленные дела это не трогает.'
            : `Нажмите на дело — оно сразу появится в делах: уборка и всё, что раз в неделю и реже, — на ближайшую субботу${store.shared().people.length > 1 ? ', по очереди' : ''}. Несколько своих — через запятую.`}</p>
          <div class="row gap" style="margin-top:6px"><button type="button" class="btn ghost grow" data-edit>${editing ? 'Готово' : '✏️ Изменить список'}</button>
            ${editing && hid ? `<button type="button" class="btn ghost grow" data-restore>↺ Вернуть убранные · ${hid}</button>` : ''}</div>`;
        box.querySelector('#tplAdd')?.addEventListener('submit', (e) => {
          e.preventDefault();
          const inp = e.target.t;
          if (!inp.value.trim()) { inp.focus(); shake(inp); return; }
          const n = house.addTemplates(inp.value);
          if (!n) { shake(inp); toast('Такие уже есть в готовых'); return; }
          haptic(); render();
          toast(n > 1 ? `В готовых: +${n}` : 'Добавлено в готовые — нажмите, чтобы появилось в делах', { type: 'success' });
        });
      };
      render();
      box.addEventListener('click', (e) => {
        const del = e.target.closest('[data-del]');
        if (del) {
          const t = list[Number(del.dataset.del)];
          const undo = house.removeTemplate(t);
          haptic(); render();
          toast(`Убрано из готовых: ${t.name}`, { action: 'Вернуть', onAction: () => { undo(); render(); }, timeout: 5000 });
          return;
        }
        const b = e.target.closest('button');
        if (!b) return;
        if (b.hasAttribute('data-edit')) { editing = !editing; render(); return; }
        if (b.hasAttribute('data-restore')) { house.restoreTemplates(); render(); toast('Готовые дела вернулись', { type: 'success' }); return; }
        if (b.dataset.tedit != null) { closeSheet(true); templateSheet(list[Number(b.dataset.tedit)]); return; }
        if (b.dataset.tpl != null) {
          const t = list[Number(b.dataset.tpl)];
          if (t.askDate) { closeSheet(true); const { id, kind, createdAt, ...tpl } = t; taskSheet(null, { ...tpl, due: '', fromTpl: true }); return; }
          const x = house.taskFromTemplate(t);
          haptic(); render();
          toast(`Добавлено в дела: ${t.name}`, { type: 'success', action: 'Отменить', onAction: () => { store.remove('shared', x.id); render(); }, timeout: 5000 });
        }
      });
    },
  });
}

/** Готовое дело: название, значок, как часто, кто делает. Сохраняется только в «Готовые» — в делах ничего не меняется. */
function templateSheet(t) {
  const repeat = !!t.unit;
  const people = store.shared().people;
  openSheet({
    title: `${esc(t.icon)} ${esc(t.name)}`,
    body: `<form autocomplete="off" novalidate>
      <label class="field"><span class="label">Что сделать</span><input class="input" name="name" maxlength="60" value="${esc(t.name)}"></label>
      <div class="field"><div class="label">Значок</div>${iconPicks(TASK_ICONS, t.icon)}</div>
      ${repeatFields(t, repeat)}
      ${people.length > 1 ? `<div class="field"><div class="label">Кто делает</div>${picks('who', [{ v: '', label: 'Кто угодно' }, ...people.map((p) => ({ v: p.id, label: esc(p.name) })), { v: 'turns', label: '🔄 По очереди' }], t.who || '')}</div>` : ''}
      <p class="hint">Это настройки готового дела: когда нажмёте на него, оно появится в делах вот так.</p>
      ${actions(true, 'Сохранить', 'tplDel')}
    </form>`,
    onMount(body) {
      const form = body.querySelector('form');
      bindRepeat(form, body);
      form.addEventListener('change', () => { body.querySelector('#tRepeat').hidden = radioValue(form, 'rep') !== 'repeat'; });
      const back = () => { closeSheet(true); templatesSheet(true); };
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        if (!form.name.value.trim()) { form.name.focus(); shake(form.name); return; }
        const r = radioValue(form, 'rep') === 'repeat';
        const saved = house.saveTemplate({ ...t, name: form.name.value, icon: radioValue(form, 'icon'), every: r ? form.every.value : 0, unit: r ? radioValue(form, 'unit') : '',
          who: people.length > 1 ? radioValue(form, 'who') || '' : t.who || '' }, t);
        if (!saved) { form.name.focus(); shake(form.name); toast('Такое название уже есть в готовых'); return; }
        back(); toast('Сохранено', { type: 'success' });
      });
      body.querySelector('#tplDel').addEventListener('click', () => {
        const undo = house.removeTemplate(t);
        back(); toast(`Убрано из готовых: ${t.name}`, { action: 'Вернуть', onAction: undo, timeout: 5000 });
      });
    },
  });
}

/** Новое дело или изменить: что, как часто, когда, кто, напомнить заранее. */
export function taskSheet(id, preset = {}) {
  const x = id ? store.get('shared', id) : null;
  const v = { name: '', icon: '✅', every: 1, unit: 'week', due: today(), who: '', warn: 0, fromDue: false, note: '', ...preset, ...(x || {}) };
  const repeat = !!v.unit;
  const people = store.shared().people;
  openSheet({
    title: x ? `${esc(x.icon)} ${esc(x.name)}` : 'Новое дело',
    body: `<form autocomplete="off" novalidate>
      <label class="field"><span class="label">Что сделать</span><input class="input" name="name" maxlength="60" value="${esc(v.name)}" placeholder="Например, полить цветы"></label>
      <div class="field"><div class="label">Значок</div>${iconPicks(TASK_ICONS, v.icon)}</div>
      ${repeatFields(v, repeat)}
      <label class="field"><span class="label" id="tDueL">${repeat ? 'Следующий раз' : v.warn > 0 ? 'Срок (действует до)' : 'Когда'}</span><input class="input" type="date" name="due" value="${esc(v.due || '')}" style="color-scheme:dark"></label>
      ${people.length > 1 ? `<div class="field"><div class="label">Кто делает</div>${picks('who', [{ v: '', label: 'Кто угодно' }, ...people.map((p) => ({ v: p.id, label: esc(p.name) })), { v: 'turns', label: '🔄 По очереди' }], v.who || '')}</div>` : ''}
      <details class="more-fields" ${v.warn > 0 || v.fromDue || v.note ? 'open' : ''}><summary>Ещё: напомнить заранее, заметка${!x && !v.fromTpl ? ', в «Готовые»' : ''}</summary>
      <label class="field"><span class="label">Напомнить заранее, за сколько дней</span><input class="input num" name="warn" inputmode="numeric" value="${v.warn || ''}" placeholder="не нужно — в сам день"></label>
      <label class="switch-row" id="tFromDue" ${repeat ? '' : 'hidden'}><input type="checkbox" name="fromDue" ${v.fromDue ? 'checked' : ''}><span>Считать от срока, а не от дня, когда сделали<small class="dim" style="display:block;font-weight:500">для страховки, техосмотра — у них своя дата каждый год</small></span></label>
      <label class="field" style="margin-top:14px"><span class="label">Заметка</span><input class="input" name="note" maxlength="300" value="${esc(v.note || '')}" placeholder="номер полиса, где купить фильтр…"></label>
      ${!x && !v.fromTpl ? `<label class="switch-row"><input type="checkbox" name="toTpl"><span>Добавить в «Готовые»<small class="dim" style="display:block;font-weight:500">чтобы потом выбрать в одно касание</small></span></label>` : ''}
      </details>
      ${actions(!!x, x ? 'Сохранить' : 'Добавить', 'tDel')}
    </form>`,
    onMount(body) {
      const form = body.querySelector('form');
      const sync = () => {
        const r = radioValue(form, 'rep') === 'repeat';
        body.querySelector('#tRepeat').hidden = !r;
        body.querySelector('#tFromDue').hidden = !r;
        body.querySelector('#tDueL').textContent = r ? 'Следующий раз' : Number(form.warn.value) > 0 ? 'Срок (действует до)' : 'Когда';
      };
      bindRepeat(form, body);
      form.addEventListener('change', sync);
      form.addEventListener('input', sync);
      if (!x && !v.name) setTimeout(() => form.name.focus(), 280);
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        if (!form.name.value.trim()) { form.name.focus(); shake(form.name); return; }
        if (!form.due.value) { form.due.focus(); shake(form.due); return; }
        const r = radioValue(form, 'rep') === 'repeat';
        const saved = house.saveTask({
          id: x?.id, name: form.name.value, icon: radioValue(form, 'icon'), every: r ? form.every.value : 0, unit: r ? radioValue(form, 'unit') : '',
          due: form.due.value, who: people.length > 1 ? radioValue(form, 'who') || '' : '', warn: form.warn.value, fromDue: r && form.fromDue.checked, note: form.note.value,
        });
        if (form.toTpl?.checked) house.saveTemplate(saved);
        closeSheet();
        toast(x ? 'Сохранено' : `Добавлено: ${when(saved.due)}`, { type: 'success' });
      });
      body.querySelector('#tDel')?.addEventListener('click', async () => {
        if (!await confirmDialog(`Удалить «${x.name}»?`)) return;
        store.remove('shared', x.id); closeSheet(true);
        toast('Удалено', { action: 'Вернуть', onAction: () => store.put('shared', { ...x }), timeout: 5000 });
      });
    },
  });
}

// ---------- Главная ----------

/** Карточка на главной: что готовим сегодня и какие дела пора сделать (мои, по моей очереди или чьи угодно). */
export function houseCard() {
  const meals = house.mealsOn(today());
  const due = house.tasksDueFor(store.me());
  const pan = pantryLines();
  if (!meals.length && !due.length && !pan.length) return '';
  const late = due.filter((x) => house.taskState(x).days < 0).length;
  // первая строка — жирная: дела, иначе что готовим, иначе запасы
  const lines = [
    due.length ? `Дела · ${due.length}${late ? ` <span class="badge warn">${late} просрочено</span>` : ''}` : '',
    meals.length ? `${due.length ? '🍲 ' : ''}Сегодня готовим: ${meals.map((m) => esc(m.name)).join(', ')}` : '', ...pan,
  ].filter(Boolean);
  const to = due.length ? 'shop/tasks' : pan.length && !meals.length ? 'shop/pantry' : meals.length ? 'shop/menu' : 'shop/pantry';
  // дела — кружками прямо здесь: сделал — отметил, не заходя в «Дом»
  const chips = due.slice(0, 3).map((x) => `<button class="hc-task" data-action="taskDone" data-id="${x.id}" aria-label="Сделано: ${esc(x.name)}"><span class="hc-c"></span>${esc(x.icon)} ${esc(x.name)}</button>`).join('')
    + (due.length > 3 ? `<button class="hc-more" data-action="go" data-to="shop/tasks">ещё ${due.length - 3}</button>` : '');
  return `<div class="shop-card house-card">
    <button class="hc-head" data-action="go" data-to="${to}">
      <span class="em">${due.length ? '✅' : meals.length ? '🍲' : '🏠'}</span>
      <span class="t"><b>${lines[0]}</b>${lines.slice(1).map((l) => `<small>${l}</small>`).join('')}</span>
      <span class="rc-go">›</span></button>
    ${chips ? `<div class="hc-tasks">${chips}</div>` : ''}</div>`;
}
