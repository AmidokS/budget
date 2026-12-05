// Формы настроек: категория, лимит на месяц, регулярная операция.

import * as store from './store.js';
import { openSheet, closeSheet, confirmDialog, toast, icon } from './ui.js';
import { esc, today, addDays, currencySign, inputValue, monthGen, weekdayName, shortDate, plural } from './utils.js';
import { categoryKind } from './plan.js';
import { EMOJIS, readAmount, picks, peopleOptions, walletOptions, seg, bindSeg, segValue, radioValue, actions, SCOPES } from './form-kit.js';

// ---------- Категория ----------

export function categorySheet(cat = null, type = 'expense', after) {
  type = cat?.type || type;
  let chosen = cat?.icon || EMOJIS[0];
  openSheet({
    title: cat ? 'Категория' : type === 'income' ? 'Новая категория дохода' : 'Новая категория расхода',
    body: `<form autocomplete="off">
      <label class="field"><span class="label">Название</span><input class="input" name="name" required maxlength="40" value="${esc(cat?.name || '')}" placeholder="Например: Кофе"></label>
      ${type === 'expense' ? `<div class="field"><div class="label">Обычно это</div>${seg('scope', SCOPES, cat?.scope || 'personal')}<p class="hint" id="catScopeHint"></p></div>
      <div class="field"><div class="label">Для правила 50/30/20</div>${seg('kind', [{ v: 'need', label: '🏠 Необходимое' }, { v: 'want', label: '🎈 Желание' }], categoryKind(cat || { name: '', scope: 'personal' }))}
        <p class="hint">Необходимое — без чего не обойтись (жильё, продукты, транспорт). Желание — то, без чего можно прожить.</p></div>` : ''}
      <div class="field"><div class="label">Значок</div><div class="emoji-grid">${EMOJIS.map((e) => `<button type="button" class="emoji ${e === chosen ? 'on' : ''}" data-e="${e}">${e}</button>`).join('')}</div></div>
      ${actions(!!cat, cat ? 'Сохранить' : 'Создать', 'catDelete')}
    </form>`,
    onMount(body) {
      const form = body.querySelector('form');
      if (!cat) setTimeout(() => form.name.focus(), 280);
      const scopeHelp = { shared: 'Общая трата (квартира, продукты) — из общих денег, делим на двоих', personal: 'Тратится из карманных того, кто платит', fixed: 'Своя обязательная трата (аренда авто, телефон) — из своих денег, не из карманных' };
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
          color: cat?.color || store.colorFor(name), order: cat?.order ?? 500, ...(type === 'expense' ? { scope: segValue(body, 'scope'), kind: segValue(body, 'kind') } : {}),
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

/** r — что меняем; from — операция-образец для нового платежа (из «Похоже на обязательные»). */
export function recurringSheet(r = null, from = null) {
  const f = r ? null : from && {
    name: from.note || store.categoryOf(from).name, amount: from.amount, categoryId: from.categoryId,
    day: Number(from.date.slice(8, 10)), scope: from.scope === 'personal' ? 'personal' : 'fixed', person: from.person, wallet: from.wallet,
  };
  let type = r?.type || 'expense';
  const d = new Date();
  openSheet({
    title: r ? 'Регулярная операция' : 'Новая регулярная операция',
    body: `<form autocomplete="off">
      ${seg('type', [{ v: 'expense', label: 'Расход' }, { v: 'income', label: 'Доход' }], type)}
      <label class="field"><span class="label">Название</span><input class="input" name="name" required maxlength="40" value="${esc(r?.name || f?.name || '')}" placeholder="Аренда, Netflix…"></label>
      <label class="field"><span class="label">Сумма, ${esc(currencySign())}</span><input class="input num" name="amount" inputmode="decimal" required value="${r ? inputValue(r.amount) : f ? inputValue(f.amount) : ''}" placeholder="0"></label>
      <label class="field"><span class="label">Категория</span><select class="input" name="categoryId"></select></label>
      <div class="row gap">
        <label class="field grow"><span class="label">Повтор</span><select class="input" name="freq">
          <option value="monthly" ${!r || r.freq === 'monthly' ? 'selected' : ''}>Каждый месяц</option>
          <option value="weekly" ${r?.freq === 'weekly' ? 'selected' : ''}>Каждую неделю</option>
          <option value="biweekly" ${r?.freq === 'biweekly' ? 'selected' : ''}>Каждые 2 недели</option>
          <option value="yearly" ${r?.freq === 'yearly' ? 'selected' : ''}>Каждый год</option></select></label>
        <label class="field" style="width:100px" data-for="monthly yearly"><span class="label">Число</span>
          <select class="input" name="day">${Array.from({ length: 31 }, (_, i) => `<option ${(r?.day || f?.day || d.getDate()) === i + 1 ? 'selected' : ''}>${i + 1}</option>`).join('')}</select></label>
      </div>
      <div class="row gap">
        <label class="field grow" data-for="yearly"><span class="label">Месяц</span>
          <select class="input" name="month">${Array.from({ length: 12 }, (_, i) => `<option value="${i}" ${(r?.month ?? d.getMonth()) === i ? 'selected' : ''}>${monthGen(i)}</option>`).join('')}</select></label>
        <label class="field grow" data-for="biweekly"><span class="label">Ближайшая оплата</span>
          <input class="input" type="date" name="start" value="${r?.start || today()}"></label>
        <label class="field grow" data-for="weekly"><span class="label">День недели</span>
          <select class="input" name="weekday">${[1, 2, 3, 4, 5, 6, 0].map((i) => `<option value="${i}" ${(r?.weekday ?? 1) === i ? 'selected' : ''}>${weekdayName(i)}</option>`).join('')}</select></label>
      </div>
      <div class="field" id="recScope" ${type === 'expense' ? '' : 'hidden'}><div class="label">Чья трата</div>${seg('scope', SCOPES, r?.scope || f?.scope || 'shared')}</div>
      <div class="field"><div class="label">Кто</div>${picks('person', peopleOptions(), r?.person && r.person !== store.COMMON ? r.person : f?.person || store.me())}</div>
      <div class="field"><div class="label">Кошелёк</div>${picks('wallet', walletOptions(), r?.wallet || f?.wallet || store.defaultWallet(store.me()))}</div>
      <p class="hint" id="recNext"></p>
      ${actions(!!r, 'Сохранить', 'rDelete')}
    </form>`,
    onMount(body) {
      const form = body.querySelector('form');
      const fillCats = () => { form.categoryId.innerHTML = store.categories(type).map((c) => `<option value="${c.id}" ${c.id === (r || f)?.categoryId ? 'selected' : ''}>${esc(c.icon)} ${esc(c.name)}</option>`).join(''); };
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
