// Формы денег: кошелёк, порядок кошельков, кредит, цель и откладывание в неё.

import * as store from './store.js';
import { openSheet, closeSheet, confirmDialog, toast, haptic, icon } from './ui.js';
import { celebrate } from './fx.js';
import { payoffOptions, payoffAdvice } from './extras.js';
import { esc, money, today, addDays, parseAmount, currencySign, inputValue, monthTitle, toBase, plural } from './utils.js';
import { WALLET_EMOJIS, GOAL_EMOJIS, readAmount, autosize, amountField, picks, peopleOptions, walletOptions, seg, bindSeg, segValue, radioValue, actions, shake, quickSteps } from './form-kit.js';
import { deleteTransaction } from './forms.js';
import { GOAL_KINDS, goalKind, cushionGoal, cushionState, monthsUntil } from './plan.js';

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

// ---------- Цель ----------

const KIND_HELP = {
  goal: 'Копите на что-то конкретное: отпуск, ноутбук, первый взнос. Со сроком приложение посчитает, сколько откладывать в месяц.',
  cushion: 'Запас на непредвиденное: болезнь, потеря работы, поломка. Обычно советуют 3–6 месяцев обязательных трат. Тратить только в крайнем случае.',
  sinking: 'Трата раз в год или реже: страховка, техосмотр, подарки на праздники. Делим сумму на месяцы до срока — и откладываем понемногу.',
};

export function goalSheet(goal = null, { kind: presetKind } = {}) {
  let kind = goal ? goalKind(goal) : presetKind || 'goal';
  const kindInfo = (k) => GOAL_KINDS.find((x) => x.v === k);
  let chosen = goal?.icon || kindInfo(kind).icon;
  const cs = cushionState();
  const otherCushion = cushionGoal();
  const cats = store.categories('expense');
  const defCat = goal?.categoryId || cats.find((c) => /страх|авто|транспорт/i.test(c.name))?.id || cats[0]?.id;
  const titleFor = (k) => (goal ? { goal: 'Цель', cushion: 'Подушка безопасности', sinking: 'Редкая трата' }[k] : { goal: 'Новая цель', cushion: 'Подушка безопасности', sinking: 'Новая редкая трата' }[k]);
  openSheet({
    title: titleFor(kind),
    body: `<form autocomplete="off">
      ${seg('kind', GOAL_KINDS.map((k) => ({ v: k.v, label: k.label })), kind)}
      <p class="hint" id="kindHint"></p>
      <label class="field"><span class="label">Название</span><input class="input" name="name" required maxlength="40" value="${esc(goal?.name || (kind === 'cushion' ? 'Подушка безопасности' : ''))}" placeholder="Отпуск, ноутбук…"></label>
      <div class="row gap" style="align-items:flex-end">
        <label class="field grow"><span class="label" id="targetLabel">Нужно, ${esc(currencySign())}</span><input class="input num" name="target" inputmode="decimal" value="${goal?.target ? inputValue(goal.target) : ''}" placeholder="0"></label>
        <label class="field grow" data-k="goal"><span class="label">Срок</span><input class="input" type="date" name="deadline" value="${goal?.deadline || ''}" style="color-scheme:dark"></label>
        <label class="field grow" data-k="sinking"><span class="label">Когда платить</span><input class="input" type="date" name="due" value="${goal?.due || ''}" style="color-scheme:dark"></label>
      </div>
      <div class="chips mt-s" data-k="cushion">${cs.essentials > 0
        ? `<button type="button" class="chip" data-target="${inputValue(cs.target3)}">3 месяца · ${money(cs.target3, { compact: true })}</button><button type="button" class="chip" data-target="${inputValue(cs.target6)}">6 месяцев · ${money(cs.target6, { compact: true })}</button>`
        : ''}</div>
      <label class="switch-row" data-k="sinking"><input type="checkbox" name="yearly" ${!goal || goal.repeat === 'yearly' ? 'checked' : ''}> Повторяется каждый год</label>
      <label class="field" data-k="sinking"><span class="label">Когда заплатите — записать как трату</span><select class="input" name="categoryId">${cats.map((c) => `<option value="${c.id}" ${c.id === defCat ? 'selected' : ''}>${esc(c.icon)} ${esc(c.name)}</option>`).join('')}</select></label>
      <p class="hint" id="planHint"></p>
      ${goal ? '' : `<label class="field"><span class="label">Уже отложено</span><input class="input num" name="initial" inputmode="decimal" placeholder="0"></label>`}
      <div class="field"><div class="label">Значок</div><div class="emoji-grid">${GOAL_EMOJIS.map((e) => `<button type="button" class="emoji ${e === chosen ? 'on' : ''}" data-e="${e}">${e}</button>`).join('')}</div></div>
      ${goal ? `<div class="row gap" style="margin-top:18px"><button type="button" class="btn ghost grow" id="gIn">Отложить</button><button type="button" class="btn ghost grow" id="gOut">Снять</button>${goalKind(goal) === 'sinking' ? '<button type="button" class="btn ghost grow" id="gPay">Оплатить</button>' : ''}</div>` : ''}
      ${actions(!!goal, goal ? 'Сохранить' : kind === 'sinking' ? 'Создать' : 'Создать цель', 'goalDelete')}
    </form>`,
    onMount(body, dlg) {
      const form = body.querySelector('form');
      const setIcon = (e) => { chosen = e; body.querySelectorAll('.emoji').forEach((x) => x.classList.toggle('on', x.dataset.e === e)); };
      const show = () => {
        body.querySelectorAll('[data-k]').forEach((el) => { el.hidden = el.dataset.k !== kind; });
        body.querySelector('#kindHint').textContent = KIND_HELP[kind];
        body.querySelector('#targetLabel').textContent = `${kind === 'sinking' ? 'Сумма' : 'Нужно'}, ${currencySign()}`;
        form.name.placeholder = kind === 'sinking' ? 'Страховка авто, техосмотр…' : kind === 'cushion' ? 'Подушка безопасности' : 'Отпуск, ноутбук…';
        const h = dlg?.querySelector('.sheet-head h2');
        if (h) h.textContent = titleFor(kind);
        hint();
      };
      const hint = () => {
        const target = parseAmount(form.target.value);
        const due = kind === 'sinking' ? form.due.value : kind === 'goal' ? form.deadline.value : '';
        const saved = goal ? store.goalSaved(goal) : readAmount(form.initial || { value: '' }) || 0;
        const el = body.querySelector('#planHint');
        if (!(target > 0) || !due) {
          el.textContent = kind === 'cushion' && cs.essentials > 0 ? `Обязательные траты ≈ ${money(cs.essentials, { compact: true })} в месяц${cs.estimate ? ' (оценка)' : ''}.` : '';
          return;
        }
        const left = Math.max(0, toBase(target) - saved);
        const m = monthsUntil(due);
        el.textContent = left > 0 ? `Чтобы успеть к ${due.split('-').reverse().join('.')}, откладывайте по ${money(left / m, { compact: true })} в месяц (${m} ${plural(m, 'месяц', 'месяца', 'месяцев')}).` : 'Уже накоплено 👍';
      };
      bindSeg(body, 'kind', (v) => {
        kind = v;
        if (kind === 'cushion' && !form.name.value.trim()) form.name.value = 'Подушка безопасности';
        if (!goal || chosen === kindInfo(goalKind(goal)).icon) setIcon(kindInfo(kind).icon);
        show();
      });
      form.addEventListener('input', hint);
      body.querySelectorAll('[data-target]').forEach((b) => b.addEventListener('click', () => { form.target.value = b.dataset.target; hint(); }));
      body.querySelector('.emoji-grid').addEventListener('click', (e) => {
        const b = e.target.closest('.emoji'); if (!b) return;
        setIcon(b.dataset.e);
      });
      show();
      body.querySelector('#gIn')?.addEventListener('click', () => goalTransferSheet(goal, null, 'in'));
      body.querySelector('#gOut')?.addEventListener('click', () => goalTransferSheet(goal, null, 'out'));
      body.querySelector('#gPay')?.addEventListener('click', () => { closeSheet(true); import('./plan-views.js').then((p) => p.envelopePaySheet(goal)); });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const target = readAmount(form.target, goal?.target);
        if (!form.name.value.trim() || !(target > 0)) { toast('Укажите название и сумму', { type: 'error' }); return; }
        if (kind === 'sinking' && !form.due.value) { toast('Укажите, когда платить', { type: 'error' }); form.due.focus(); return; }
        if (kind === 'cushion' && otherCushion && otherCushion.id !== goal?.id) { toast('Подушка уже есть — откладывайте в неё', { type: 'error' }); return; }
        store.put('goals', {
          ...(goal || {}), kind, name: form.name.value.trim(), target, icon: chosen,
          deadline: kind === 'goal' ? form.deadline.value : '',
          due: kind === 'sinking' ? form.due.value : '',
          repeat: kind === 'sinking' && form.yearly.checked ? 'yearly' : '',
          categoryId: kind === 'sinking' ? form.categoryId.value : '',
          done: kind === 'sinking' && goal?.done && form.due.value >= today() ? false : goal?.done || false,
          initial: goal ? goal.initial || 0 : readAmount(form.initial) || 0, createdAt: goal?.createdAt || Date.now(),
        });
        closeSheet(); toast(goal ? 'Сохранено' : kind === 'sinking' ? 'Конверт создан — приложение предложит откладывать с зарплаты' : 'Цель создана', { type: 'success' });
      });
      body.querySelector('#goalDelete')?.addEventListener('click', async () => {
        const saved = store.goalSaved(goal);
        if (!await confirmDialog(saved > 0 ? `В цели ${money(saved)}. Отложенное вернётся в кошельки.` : `Удалить «${goal.name}»?`)) return;
        for (const t of store.list('transactions')) if (t.type === 'goal' && t.goalId === goal.id) store.remove('transactions', t.id);
        store.remove('goals', goal.id);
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
