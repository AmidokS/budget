// Формы в шторках: операция, цель, пополнение цели, категория, лимит, регулярный платёж.

import * as store from './store.js';
import { openSheet, closeSheet, confirmDialog, toast, haptic, icon } from './ui.js';
import { celebrate } from './fx.js';
import { esc, money, today, addDays, parseAmount, currencySign, getCurrency, toBase, inputValue, monthGen, weekdayName, shortDate } from './utils.js';

const currencySymbol = currencySign;

const EMOJIS = ['🛒', '🍽️', '☕', '🍔', '🚗', '⛽', '🚕', '🚌', '🏠', '💡', '💧', '📱', '🌐', '📺', '💊', '🏥', '🦷', '👕', '👟', '💄',
  '💇', '🎬', '🎮', '🎵', '📚', '🎓', '🏋️', '⚽', '✈️', '🏖️', '🎁', '🎉', '🐶', '🐱', '👶', '🧸', '🧹', '🛋️', '🔧', '🚿',
  '💼', '💻', '💰', '💳', '🏦', '📈', '🪙', '💵', '🎯', '❤️', '🚬', '🍷', '🍕', '🥦', '🧾', '📦', '🛠️', '🌳', '🚲', '💍'];

/** Быстрые суммы для копилки — круглые числа в выбранной валюте. */
const quickSteps = () => ({ UAH: [500, 1000, 2000, 5000], USD: [10, 25, 50, 100], EUR: [10, 25, 50, 100] }[getCurrency()] || [50, 100, 200, 500]);

/** Сумма из поля (в выбранной валюте) → злотые. Если поле не трогали — оставляем прежнюю сумму без округлений. */
function readAmount(input, originalPln) {
  if (originalPln && input.value === input.defaultValue) return originalPln;
  const v = parseAmount(input.value);
  return v > 0 ? toBase(v) : v;
}

/** Поле суммы растягивается по содержимому, чтобы символ валюты стоял рядом с числом. */
function autosize(input) {
  const fit = () => { input.style.width = `${Math.max(1, input.value.length || input.placeholder.length) + 0.6}ch`; };
  input.addEventListener('input', fit);
  fit();
}

function personChips(name, selected) {
  const people = [...store.shared().people, { id: store.COMMON, name: 'Общее' }];
  return `<div class="chips" role="radiogroup">${people.map((p) => `
    <label class="chip"><input type="radio" name="${name}" value="${esc(p.id)}" ${p.id === selected ? 'checked' : ''}>
      <span>${p.id !== store.COMMON ? `<i class="dot" style="background:${p.color || '#94a3b8'}"></i>` : ''}${esc(p.name)}</span></label>`).join('')}</div>`;
}

function usageOrder(type) {
  const since = addDays(today(), -120);
  const counts = {};
  for (const t of store.list('transactions')) if (t.type === type && t.date >= since) counts[t.categoryId] = (counts[t.categoryId] || 0) + 1;
  return store.categories(type).sort((a, b) => (counts[b.id] || 0) - (counts[a.id] || 0) || (a.order ?? 999) - (b.order ?? 999));
}

function categoryGrid(type, selected) {
  const cats = usageOrder(type);
  return cats.map((c) => `
    <label class="cat-pick" style="--c:${c.color}">
      <input type="radio" name="categoryId" value="${c.id}" ${c.id === selected ? 'checked' : ''}>
      <span class="cat-ico">${esc(c.icon)}</span><span class="cat-name">${esc(c.name)}</span>
    </label>`).join('') + `
    <button type="button" class="cat-pick add" data-new-cat="${type}"><span class="cat-ico">${icon('plus', 18)}</span><span class="cat-name">Новая</span></button>`;
}

// ---------- Операция ----------

export function transactionSheet(tx = null, preset = {}) {
  const editing = !!tx;
  let type = tx?.type || preset.type || store.getLocal('lastType') || 'expense';
  if (type === 'goal') return goalTransferSheet(store.get('goals', tx.goalId), tx);
  const person = tx?.person || preset.person || store.getLocal('lastPerson') || store.shared().people[0]?.id || store.COMMON;
  const date = tx?.date || preset.date || today();
  const isToday = date === today(), isYesterday = date === addDays(today(), -1);

  openSheet({
    title: editing ? 'Редактировать операцию' : 'Новая операция',
    body: `
    <form class="tx-form" autocomplete="off" novalidate>
      <div class="segmented" role="tablist">
        <button type="button" data-type="expense" class="${type === 'expense' ? 'on' : ''}">Расход</button>
        <button type="button" data-type="income" class="${type === 'income' ? 'on' : ''}">Доход</button>
      </div>
      <label class="amount-field ${type}">
        <span class="sr-only">Сумма</span>
        <input name="amount" inputmode="decimal" placeholder="0" value="${tx ? inputValue(tx.amount) : preset.amount || ''}" enterkeyhint="done" required>
        <span class="cur">${esc(currencySymbol())}</span>
      </label>
      <div class="field">
        <div class="label">Категория</div>
        <div class="cat-grid" id="catGrid">${categoryGrid(type, tx?.categoryId || preset.categoryId)}</div>
      </div>
      <div class="field">
        <div class="label">Кто</div>
        ${personChips('person', person)}
      </div>
      <div class="field">
        <div class="label">Дата</div>
        <div class="chips">
          <label class="chip"><input type="radio" name="dateQuick" value="${today()}" ${isToday ? 'checked' : ''}><span>Сегодня</span></label>
          <label class="chip"><input type="radio" name="dateQuick" value="${addDays(today(), -1)}" ${isYesterday ? 'checked' : ''}><span>Вчера</span></label>
          <label class="chip date-chip ${!isToday && !isYesterday ? 'on' : ''}">${icon('calendar', 16)}<input type="date" name="date" value="${date}" max="2100-12-31"></label>
        </div>
      </div>
      <label class="field">
        <span class="label">Комментарий</span>
        <input class="input" name="note" maxlength="120" placeholder="Например: Lidl, подарок маме…" value="${esc(tx?.note || '')}">
      </label>
      <div class="form-actions">
        ${editing ? `<button type="button" class="btn danger-ghost" id="txDelete">${icon('trash', 18)}</button>` : ''}
        <button class="btn primary grow" type="submit">${editing ? 'Сохранить' : 'Добавить'}</button>
      </div>
    </form>`,
    onMount(body) {
      const form = body.querySelector('form');
      const amount = form.amount;
      autosize(amount);
      if (!editing) setTimeout(() => amount.focus(), 250);

      body.querySelectorAll('.segmented button').forEach((b) => b.addEventListener('click', () => {
        type = b.dataset.type;
        body.querySelectorAll('.segmented button').forEach((x) => x.classList.toggle('on', x === b));
        form.querySelector('.amount-field').className = `amount-field ${type}`;
        body.querySelector('#catGrid').innerHTML = categoryGrid(type);
      }));

      body.querySelector('#catGrid').addEventListener('click', (e) => {
        const add = e.target.closest('[data-new-cat]');
        if (!add) return;
        const keep = { type, amount: amount.value, person: form.person.value, date: form.date.value, note: form.note.value };
        categorySheet(null, add.dataset.newCat, (cat) => transactionSheet(tx, { ...keep, categoryId: cat.id }));
      });
      if (preset.note) form.note.value = preset.note;

      // дата: быстрые чипы <-> поле
      const dateInput = form.date;
      form.querySelectorAll('input[name=dateQuick]').forEach((r) => r.addEventListener('change', () => {
        dateInput.value = r.value;
        dateInput.closest('.date-chip').classList.remove('on');
      }));
      dateInput.addEventListener('change', () => {
        form.querySelectorAll('input[name=dateQuick]').forEach((r) => { r.checked = r.value === dateInput.value; });
        dateInput.closest('.date-chip').classList.toggle('on', ![today(), addDays(today(), -1)].includes(dateInput.value));
      });

      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const value = readAmount(amount, tx?.amount);
        if (!(value > 0)) { amount.focus(); amount.closest('.amount-field').classList.add('shake'); setTimeout(() => amount.closest('.amount-field').classList.remove('shake'), 400); return; }
        const categoryId = form.querySelector('input[name=categoryId]:checked')?.value;
        if (!categoryId) { toast('Выберите категорию', { type: 'error' }); return; }
        const cur = getCurrency();
        const orig = amount.value === amount.defaultValue && tx ? tx.orig
          : cur !== 'PLN' ? { amount: parseAmount(amount.value), currency: cur } : null;
        const rec = store.put('transactions', {
          ...(tx || {}), type, amount: value, orig, categoryId, person: form.person.value,
          date: dateInput.value || today(), note: form.note.value.trim(),
          createdAt: tx?.createdAt || Date.now(),
        });
        store.setLocal('lastPerson', form.person.value);
        store.setLocal('lastType', type);
        closeSheet();
        if (!editing) celebrate(); else haptic();
        toast(editing ? 'Сохранено' : `${type === 'income' ? 'Доход' : 'Расход'} ${money(value)} добавлен`, { type: 'success' });
        checkBudget(rec);
      });

      body.querySelector('#txDelete')?.addEventListener('click', async () => {
        closeSheet(true);
        deleteTransaction(tx);
      });
    },
  });
}

export function deleteTransaction(tx) {
  store.remove('transactions', tx.id);
  toast('Операция удалена', { action: 'Вернуть', onAction: () => store.put('transactions', { ...tx }), timeout: 5000 });
}

function checkBudget(tx) {
  if (tx.type !== 'expense') return;
  const b = store.budgets().find((x) => x.categoryId === tx.categoryId);
  if (!b) return;
  const month = tx.date.slice(0, 7);
  const spent = store.inMonth(store.list('transactions'), month)
    .filter((t) => t.type === 'expense' && t.categoryId === tx.categoryId).reduce((s, t) => s + t.amount, 0);
  const cat = store.categoryOf(tx);
  if (spent > b.limit) setTimeout(() => toast(`Лимит «${cat.name}» превышен на ${money(spent - b.limit)}`, { type: 'error', timeout: 5000 }), 600);
  else if (spent >= b.limit * 0.8) setTimeout(() => toast(`«${cat.name}»: осталось ${money(b.limit - spent)} из лимита`, { type: 'warn', timeout: 4500 }), 600);
}

// ---------- Категория ----------

export function categorySheet(cat = null, type = 'expense', after) {
  type = cat?.type || type;
  let chosen = cat?.icon || EMOJIS[0];
  openSheet({
    title: cat ? 'Категория' : type === 'income' ? 'Новая категория дохода' : 'Новая категория расхода',
    body: `
    <form autocomplete="off">
      <label class="field"><span class="label">Название</span>
        <input class="input" name="name" required maxlength="40" value="${esc(cat?.name || '')}" placeholder="Например: Кофе"></label>
      <div class="field"><div class="label">Иконка</div>
        <div class="emoji-grid">${EMOJIS.map((e) => `<button type="button" class="emoji ${e === chosen ? 'on' : ''}" data-e="${e}">${e}</button>`).join('')}</div>
      </div>
      <div class="form-actions">
        ${cat ? `<button type="button" class="btn danger-ghost" id="catDelete">${icon('trash', 18)}</button>` : ''}
        <button class="btn primary grow">${cat ? 'Сохранить' : 'Создать'}</button>
      </div>
    </form>`,
    onMount(body) {
      const form = body.querySelector('form');
      if (!cat) setTimeout(() => form.name.focus(), 250);
      body.querySelector('.emoji-grid').addEventListener('click', (e) => {
        const b = e.target.closest('.emoji'); if (!b) return;
        chosen = b.dataset.e;
        body.querySelectorAll('.emoji').forEach((x) => x.classList.toggle('on', x === b));
      });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const name = form.name.value.trim();
        if (!name) return;
        const dup = store.categories(type).find((c) => c.name.toLowerCase() === name.toLowerCase() && c.id !== cat?.id);
        if (dup) { toast('Такая категория уже есть', { type: 'error' }); return; }
        const rec = store.put('categories', {
          ...(cat || {}), id: cat?.id || store.categoryId(type, name), type, name, icon: chosen,
          color: cat?.color || store.colorFor(name), order: cat?.order ?? 500,
        });
        closeSheet(true);
        if (after) after(rec); else toast('Категория сохранена', { type: 'success' });
      });
      body.querySelector('#catDelete')?.addEventListener('click', async () => {
        const used = store.list('transactions').filter((t) => t.categoryId === cat.id).length;
        const ok = await confirmDialog(used
          ? `В категории ${used} операций. Они останутся, но будут показаны как «Без категории».`
          : `Удалить категорию «${cat.name}»?`);
        if (ok) { store.remove('categories', cat.id); toast('Категория удалена'); }
      });
    },
  });
}

// ---------- Цель ----------

export function goalSheet(goal = null) {
  let chosen = goal?.icon || '🎯';
  const GOAL_EMOJI = ['🎯', '🏖️', '✈️', '🏠', '🚗', '💍', '👶', '🎓', '💻', '📱', '🛋️', '🎁', '🩺', '🛟', '🐶', '🎄'];
  openSheet({
    title: goal ? 'Цель' : 'Новая цель',
    body: `
    <form autocomplete="off">
      <label class="field"><span class="label">Название</span>
        <input class="input" name="name" required maxlength="40" value="${esc(goal?.name || '')}" placeholder="Отпуск, подушка безопасности…"></label>
      <div class="row gap">
        <label class="field grow"><span class="label">Нужно собрать</span>
          <input class="input" name="target" inputmode="decimal" required value="${goal?.target ? inputValue(goal.target) : ''}" placeholder="0"></label>
        <label class="field grow"><span class="label">Срок (необяз.)</span>
          <input class="input" type="date" name="deadline" value="${goal?.deadline || ''}"></label>
      </div>
      ${goal ? '' : `<label class="field"><span class="label">Уже отложено (не спишется с баланса)</span>
        <input class="input" name="initial" inputmode="decimal" placeholder="0"></label>`}
      <div class="field"><div class="label">Иконка</div>
        <div class="emoji-grid">${GOAL_EMOJI.map((e) => `<button type="button" class="emoji ${e === chosen ? 'on' : ''}" data-e="${e}">${e}</button>`).join('')}</div>
      </div>
      <div class="form-actions">
        ${goal ? `<button type="button" class="btn danger-ghost" id="goalDelete">${icon('trash', 18)}</button>` : ''}
        <button class="btn primary grow">${goal ? 'Сохранить' : 'Создать цель'}</button>
      </div>
    </form>`,
    onMount(body) {
      const form = body.querySelector('form');
      body.querySelector('.emoji-grid').addEventListener('click', (e) => {
        const b = e.target.closest('.emoji'); if (!b) return;
        chosen = b.dataset.e;
        body.querySelectorAll('.emoji').forEach((x) => x.classList.toggle('on', x === b));
      });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const target = readAmount(form.target, goal?.target);
        if (!form.name.value.trim() || !(target > 0)) { toast('Укажите название и сумму', { type: 'error' }); return; }
        store.put('goals', {
          ...(goal || {}), name: form.name.value.trim(), target, deadline: form.deadline.value, icon: chosen,
          initial: goal ? goal.initial || 0 : readAmount(form.initial) || 0,
          createdAt: goal?.createdAt || Date.now(),
        });
        closeSheet();
        toast(goal ? 'Цель сохранена' : 'Цель создана', { type: 'success' });
      });
      body.querySelector('#goalDelete')?.addEventListener('click', async () => {
        const saved = store.goalSaved(goal);
        const ok = await confirmDialog(saved > 0
          ? `В цели ${money(saved)}. Отложенные переводами деньги вернутся на баланс.`
          : `Удалить цель «${goal.name}»?`);
        if (!ok) return;
        for (const t of store.list('transactions')) if (t.type === 'goal' && t.goalId === goal.id) store.remove('transactions', t.id);
        store.remove('goals', goal.id);
        toast('Цель удалена');
      });
    },
  });
}

export function goalTransferSheet(goal, tx = null, direction = 'in') {
  if (!goal && !tx) return;
  const editing = !!tx;
  let dir = tx ? (tx.amount >= 0 ? 'in' : 'out') : direction;
  const saved = goal ? store.goalSaved(goal) : 0;
  openSheet({
    title: goal ? `${goal.icon || '🎯'} ${goal.name}` : 'Перевод в копилку',
    body: `
    <form autocomplete="off">
      ${goal ? `<p class="muted center">Накоплено ${money(saved)} из ${money(goal.target)} · на балансе ${money(store.balance())}</p>` : ''}
      <div class="segmented">
        <button type="button" data-dir="in" class="${dir === 'in' ? 'on' : ''}">Отложить</button>
        <button type="button" data-dir="out" class="${dir === 'out' ? 'on' : ''}">Снять</button>
      </div>
      <label class="amount-field goal">
        <input name="amount" inputmode="decimal" placeholder="0" value="${tx ? inputValue(Math.abs(tx.amount)) : ''}">
        <span class="cur">${esc(currencySymbol())}</span>
      </label>
      ${goal && !editing ? `<div class="chips center mt-s" id="quick">
        ${quickSteps().map((v) => `<button type="button" class="chip-btn" data-v="${v}">${v} ${esc(currencySymbol())}</button>`).join('')}
        ${goal.target - saved > 0 ? `<button type="button" class="chip-btn" data-v="${inputValue(goal.target - saved).replace(',', '.')}">Всё до цели</button>` : ''}
      </div>` : ''}
      <div class="field"><div class="label">Кто</div>${personChips('person', tx?.person || store.getLocal('lastPerson') || store.COMMON)}</div>
      <div class="form-actions">
        ${editing ? `<button type="button" class="btn danger-ghost" id="gtDelete">${icon('trash', 18)}</button>` : ''}
        <button class="btn primary grow">${editing ? 'Сохранить' : 'Готово'}</button>
      </div>
    </form>`,
    onMount(body) {
      const form = body.querySelector('form');
      autosize(form.amount);
      if (!editing) setTimeout(() => form.amount.focus(), 250);
      body.querySelectorAll('[data-dir]').forEach((b) => b.addEventListener('click', () => {
        dir = b.dataset.dir;
        body.querySelectorAll('[data-dir]').forEach((x) => x.classList.toggle('on', x === b));
      }));
      body.querySelector('#quick')?.addEventListener('click', (e) => {
        const b = e.target.closest('[data-v]');
        if (b) { form.amount.value = String(b.dataset.v).replace('.', ','); form.amount.dispatchEvent(new Event('input')); }
      });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const v = readAmount(form.amount, tx ? Math.abs(tx.amount) : 0);
        if (!(v > 0)) { form.amount.focus(); return; }
        const current = tx ? saved - tx.amount : saved;
        if (goal && dir === 'out' && v > current + 0.001) { toast(`В цели только ${money(current)}`, { type: 'error' }); return; }
        store.put('transactions', {
          ...(tx || {}), type: 'goal', goalId: goal?.id || tx?.goalId || null, amount: dir === 'in' ? v : -v,
          person: form.person.value, date: tx?.date || today(), createdAt: tx?.createdAt || Date.now(),
          note: tx?.note || '',
        });
        haptic();
        closeSheet();
        const after = goal ? store.goalSaved(goal) : 0;
        if (goal && dir === 'in' && after >= goal.target && saved < goal.target) { celebrate(true); toast(`🎉 Цель «${goal.name}» достигнута!`, { type: 'success', timeout: 6000 }); }
        else toast(dir === 'in' ? `Отложено ${money(v)}` : `Снято ${money(v)}`, { type: 'success' });
      });
      body.querySelector('#gtDelete')?.addEventListener('click', () => { closeSheet(true); deleteTransaction(tx); });
    },
  });
}

// ---------- Лимит ----------

export function budgetSheet(budget = null) {
  const used = new Set(store.budgets().map((b) => b.categoryId));
  const cats = store.categories('expense').filter((c) => !used.has(c.id) || c.id === budget?.categoryId);
  const isTotal = budget?.id === 'total';
  openSheet({
    title: budget ? 'Лимит' : 'Новый лимит на месяц',
    body: `
    <form autocomplete="off">
      ${isTotal ? '<p class="muted">Общий лимит расходов на месяц по всем категориям.</p>' : `
      <label class="field"><span class="label">Категория</span>
        <select class="input" name="categoryId" ${budget ? 'disabled' : ''}>
          ${cats.map((c) => `<option value="${c.id}" ${c.id === budget?.categoryId ? 'selected' : ''}>${esc(c.icon)} ${esc(c.name)}</option>`).join('')}
        </select></label>`}
      <label class="field"><span class="label">Сумма в месяц</span>
        <input class="input" name="limit" inputmode="decimal" required value="${budget?.limit ? inputValue(budget.limit) : ''}" placeholder="0"></label>
      <div class="form-actions">
        ${budget ? `<button type="button" class="btn danger-ghost" id="bDelete">${icon('trash', 18)}</button>` : ''}
        <button class="btn primary grow">Сохранить</button>
      </div>
    </form>`,
    onMount(body) {
      const form = body.querySelector('form');
      setTimeout(() => form.limit.focus(), 250);
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const limit = readAmount(form.limit, budget?.limit);
        if (!(limit > 0)) return;
        if (isTotal) store.setShared({ totalLimit: limit });
        else {
          const categoryId = budget?.categoryId || form.categoryId.value;
          if (!categoryId) return;
          store.put('budgets', { id: budget?.id || 'b_' + categoryId, categoryId, limit });
        }
        closeSheet();
        toast('Лимит сохранён', { type: 'success' });
      });
      body.querySelector('#bDelete')?.addEventListener('click', () => {
        if (isTotal) store.setShared({ totalLimit: 0 }); else store.remove('budgets', budget.id);
        closeSheet();
      });
    },
  });
}

// ---------- Регулярный платёж ----------

export function recurringSheet(r = null) {
  let type = r?.type || 'expense';
  const d = new Date();
  openSheet({
    title: r ? 'Регулярная операция' : 'Новая регулярная операция',
    body: `
    <form autocomplete="off">
      <div class="segmented">
        <button type="button" data-type="expense" class="${type === 'expense' ? 'on' : ''}">Расход</button>
        <button type="button" data-type="income" class="${type === 'income' ? 'on' : ''}">Доход</button>
      </div>
      <label class="field"><span class="label">Название</span>
        <input class="input" name="name" required maxlength="40" value="${esc(r?.name || '')}" placeholder="Аренда, Netflix, зарплата…"></label>
      <label class="field"><span class="label">Сумма</span>
        <input class="input" name="amount" inputmode="decimal" required value="${r ? inputValue(r.amount) : ''}" placeholder="0"></label>
      <label class="field"><span class="label">Категория</span>
        <select class="input" name="categoryId" id="recCat"></select></label>
      <div class="row gap">
        <label class="field grow"><span class="label">Повтор</span>
          <select class="input" name="freq">
            <option value="monthly" ${r?.freq === 'monthly' || !r ? 'selected' : ''}>Каждый месяц</option>
            <option value="weekly" ${r?.freq === 'weekly' ? 'selected' : ''}>Каждую неделю</option>
            <option value="yearly" ${r?.freq === 'yearly' ? 'selected' : ''}>Каждый год</option>
          </select></label>
        <label class="field grow" data-for="monthly yearly"><span class="label">Число</span>
          <select class="input" name="day">${Array.from({ length: 31 }, (_, i) => `<option ${(r?.day || d.getDate()) === i + 1 ? 'selected' : ''}>${i + 1}</option>`).join('')}</select></label>
        <label class="field grow" data-for="yearly"><span class="label">Месяц</span>
          <select class="input" name="month">${Array.from({ length: 12 }, (_, i) => `<option value="${i}" ${(r?.month ?? d.getMonth()) === i ? 'selected' : ''}>${monthGen(i)}</option>`).join('')}</select></label>
        <label class="field grow" data-for="weekly"><span class="label">День недели</span>
          <select class="input" name="weekday">${[1, 2, 3, 4, 5, 6, 0].map((i) => `<option value="${i}" ${(r?.weekday ?? 1) === i ? 'selected' : ''}>${weekdayName(i)}</option>`).join('')}</select></label>
      </div>
      <div class="field"><div class="label">Кто</div>${personChips('person', r?.person || store.COMMON)}</div>
      <p class="muted small" id="recNext"></p>
      <div class="form-actions">
        ${r ? `<button type="button" class="btn danger-ghost" id="rDelete">${icon('trash', 18)}</button>` : ''}
        <button class="btn primary grow">Сохранить</button>
      </div>
    </form>`,
    onMount(body) {
      const form = body.querySelector('form');
      const fillCats = () => {
        form.categoryId.innerHTML = store.categories(type).map((c) => `<option value="${c.id}" ${c.id === r?.categoryId ? 'selected' : ''}>${esc(c.icon)} ${esc(c.name)}</option>`).join('');
      };
      const calcNext = () => store.nextOccurrence({ freq: form.freq.value, day: form.day.value, weekday: form.weekday.value, month: form.month.value }, addDays(today(), -1));
      const sync = () => {
        body.querySelectorAll('[data-for]').forEach((el) => { el.hidden = !el.dataset.for.split(' ').includes(form.freq.value); });
        body.querySelector('#recNext').textContent = `Ближайшая операция: ${shortDate(calcNext())}. Она добавится автоматически, когда откроете приложение.`;
      };
      fillCats(); sync();
      body.querySelectorAll('[data-type]').forEach((b) => b.addEventListener('click', () => {
        type = b.dataset.type;
        body.querySelectorAll('[data-type]').forEach((x) => x.classList.toggle('on', x === b));
        fillCats();
      }));
      form.addEventListener('change', sync);
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const amount = readAmount(form.amount, r?.amount);
        if (!form.name.value.trim() || !(amount > 0)) { toast('Укажите название и сумму', { type: 'error' }); return; }
        const rec = {
          ...(r || {}), name: form.name.value.trim(), type, amount, categoryId: form.categoryId.value,
          person: form.person.value, freq: form.freq.value, day: Number(form.day.value),
          weekday: Number(form.weekday.value), month: Number(form.month.value), active: r?.active ?? true,
        };
        const scheduleChanged = !r || ['freq', 'day', 'weekday', 'month'].some((k) => r[k] !== rec[k]);
        if (scheduleChanged) rec.nextDate = calcNext();
        store.put('recurring', rec);
        store.runRecurring();
        closeSheet();
        toast('Сохранено', { type: 'success' });
      });
      body.querySelector('#rDelete')?.addEventListener('click', async () => {
        if (await confirmDialog(`Удалить «${r.name}»? Уже созданные операции останутся.`)) store.remove('recurring', r.id);
      });
    },
  });
}
