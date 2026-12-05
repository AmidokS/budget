// Формы долгов: любой долг (банк, карта, человеку, счёт или ремонт), «Отдать часть» с праздником при закрытии,
// и суммы для «4 шагов»: сколько в месяц на долги, стартовый запас, лимит общих трат.

import * as store from './store.js';
import { openSheet, closeSheet, confirmDialog, toast, haptic } from './ui.js';
import { celebrate } from './fx.js';
import { payoffOptions } from './extras.js';
import { DEBT_KINDS, debtIcon, debtFrees, debtStops, perMonth, payDebt, debtPlan, activeDebts, payFromOf } from './debts.js';
import { debtDue, monthWhen, monthIn, monthFrom, incomePerMonth, monthBudget, sharedPerMonth } from './path.js';
import { esc, money, today, addDays, parseAmount, currencySign, inputValue, monthTitle, monthKey, shiftMonth } from './utils.js';
import { readAmount, autosize, amountField, picks, peopleOptions, walletOptions, seg, segValue, radioValue, actions, shake } from './form-kit.js';
import { deleteTransaction } from './forms.js';

const short = (n) => money(n, { compact: true });
const NAME_HINT = { bank: 'Банк PKO, кредитка…', card: 'Рассрочка за телефон…', person: 'Папе, другу…', bill: 'Ремонт машины, штраф…' };

/** Таблица «если доплачивать»: на сколько раньше закроется кредит и сколько процентов сэкономится. */
function payoffTable(loan) {
  const row = (o) => `<div class="row between small" style="padding:7px 0;border-top:1px solid var(--line);gap:8px">
    <span style="width:34%">${o.extra ? `+${short(o.extra)}/мес` : 'Как сейчас'}</span>
    ${o.end ? `<span style="width:30%">${monthTitle(o.end.slice(0, 7)).toLowerCase().replace(/ \d{4}$/, '')} ${o.end.slice(0, 4)}</span>
    <b class="${o.extra ? 'pos' : ''}" style="text-align:right">${o.extra && o.savedMonths != null ? `−${o.savedMonths} мес${loan.rate ? ` · −${short(o.savedInterest)}` : ''}` : `${o.months} мес`}</b>`
    : '<span class="neg" style="text-align:right">не покрывает проценты — долг не уменьшится</span>'}</div>`;
  return `<div class="field"><div class="label">Если доплачивать</div>
    <div class="card" style="padding:4px 14px;gap:0;background:var(--card-hi)">${payoffOptions(loan).map(row).join('')}</div>
    <p class="hint">${loan.rate ? 'Справа — на сколько раньше закроется кредит и сколько процентов не придётся платить.' : 'Укажите ставку — покажу ещё и экономию на процентах.'}</p></div>`;
}

/** Регулярные траты, которые могут прекратиться после закрытия долга (аренда машины после ремонта). */
const stopOptions = () => store.recurring().filter((r) => r.type === 'expense' && !r.loanId && r.active);

// ---------- Долг ----------

export function debtSheet(loan = null, { kind: presetKind } = {}) {
  const st = loan ? store.loanState(loan) : null;
  const rec = loan && store.get('recurring', 'rl_' + loan.id);
  let kind = loan?.kind || presetKind || 'bank';
  const paid = loan ? store.loanPaid(loan) : 0;
  const stops = stopOptions();
  const stopSel = loan?.stops && stops.some((r) => r.id === loan.stops) ? loan.stops : loan?.frees > 0 ? '_own' : '';
  // Когда начать отдавать: сейчас или с одного из ближайших месяцев (заняли в этом месяце — отдаём со следующего)
  const pf = payFromOf(loan);
  const fromOpts = [{ v: '', label: 'Уже сейчас' }, ...[1, 2, 3].map((k) => shiftMonth(monthKey(), k)), ...(pf && pf > shiftMonth(monthKey(), 3) ? [pf] : [])]
    .map((x) => (typeof x === 'string' ? { v: x, label: monthFrom(x)[0].toUpperCase() + monthFrom(x).slice(1) } : x));
  openSheet({
    title: loan ? `${debtIcon(loan)} ${loan.name}` : 'Новый долг',
    body: `<form autocomplete="off" novalidate>
      ${loan && !st.done ? `<button type="button" class="btn primary full" id="dPay">💸 Отдать часть</button>` : ''}
      ${loan && paid > 0 ? `<p class="hint center">Уже отдали ${money(paid)}${st.done ? ' — долг закрыт 🎉' : ''}</p>` : ''}
      <div class="field"><div class="label">Кому должны</div>${picks('kind', DEBT_KINDS.map((k) => ({ v: k.v, label: `${k.icon} ${k.label}` })), kind)}</div>
      <label class="field"><span class="label">Название</span><input class="input" name="name" required maxlength="40" value="${esc(loan?.name || '')}" placeholder="${esc(NAME_HINT[kind])}"></label>
      <label class="field"><span class="label">Сколько осталось отдать, ${esc(currencySign())}</span><input class="input num" name="left" inputmode="decimal" required value="${st ? inputValue(st.left) : ''}" placeholder="0"></label>
      <div class="row gap">
        <label class="field grow"><span class="label">Обязательный платёж в месяц</span><input class="input num" name="monthly" inputmode="decimal" value="${loan?.monthly ? inputValue(loan.monthly) : ''}" placeholder="нет"></label>
        <label class="field" style="width:96px" id="dDayF"><span class="label">Число</span><input class="input num" name="day" inputmode="numeric" value="${loan?.day || 15}"></label>
      </div>
      <p class="hint">Если платить нужно когда сможете (родным, неоплаченный ремонт) — оставьте пустым. Сумму в месяц на все долги вы зададите в плане.</p>
      ${loan && store.loanState(loan).done ? '' : `<div class="field"><div class="label">Когда начать отдавать</div>${picks('payFrom', fromOpts, pf)}
        <p class="hint">Например, заняли в этом месяце, а отдавать начнёте со следующего: до тех пор план погашения и бюджет этот долг не трогают, деньги идут на другие долги.</p></div>`}
      <label class="field" id="dRateF"><span class="label">Процентная ставка, % годовых (если знаете)</span><small class="dim" style="display:block;margin:-4px 0 6px">Тогда «осталось отдать» — остаток основного долга, как в банке; проценты приложение начислит само</small><input class="input num" name="rate" inputmode="decimal" value="${loan?.rate ? String(loan.rate).replace('.', ',') : ''}" placeholder="например 9,9"></label>
      ${loan && !st.done && loan.monthly > 0 ? payoffTable(loan) : ''}
      <div class="field"><div class="label">Что освободится, когда закроете</div>
        ${picks('stops', [{ v: '', label: 'Только сам платёж' }, ...stops.map((r) => ({ v: r.id, label: `🔁 ${esc(r.name || r.note || store.get('categories', r.categoryId)?.name || 'Платёж')} · ≈${short(perMonth(r))}/мес` })), { v: '_own', label: 'Своя сумма' }], stopSel)}
        <input class="input num" name="frees" inputmode="decimal" value="${loan?.frees ? inputValue(loan.frees) : ''}" placeholder="Сколько в месяц, ${esc(currencySign())}" style="margin-top:8px" ${stopSel === '_own' ? '' : 'hidden'}>
        <p class="hint">Например, после ремонта машины не нужно платить аренду — план сразу направит эти деньги на следующий долг.${stops.length ? '' : ' Аренду удобно сначала добавить в «Регулярные платежи» — тогда она появится здесь.'}</p></div>
      <div class="field"><div class="label">Чей долг</div>${seg('scope', [{ v: 'shared', label: '🫙 Общий' }, { v: 'personal', label: '👤 Личный' }], loan?.scope || 'shared')}</div>
      <div class="field"><div class="label">Кто отдаёт</div>${picks('person', peopleOptions(), loan?.person || store.me())}</div>
      <div class="field"><div class="label">С какого кошелька</div>${picks('wallet', walletOptions((w) => w.kind !== 'restricted'), loan?.wallet || store.defaultWallet(store.me()))}</div>
      <div class="field" id="dAutoF"><div class="set-row"><span>Добавлять обязательный платёж автоматически</span><label class="switch"><input type="checkbox" name="auto" ${!loan || rec?.active ? 'checked' : ''}><span></span></label></div></div>
      ${st && st.payments ? `<p class="hint">Обязательными платежами — ещё ${st.payments}, последний примерно: ${monthTitle(st.endMonth).toLowerCase()}</p>` : ''}
      ${actions(!!loan, 'Сохранить', 'lDelete')}
    </form>`,
    onMount(body) {
      const form = body.querySelector('form');
      const sync = () => {
        const m = parseAmount(form.monthly.value) > 0;
        body.querySelector('#dDayF').hidden = !m;
        body.querySelector('#dAutoF').hidden = !m;
        body.querySelector('#dRateF').hidden = kind === 'person' || kind === 'bill';
        form.frees.hidden = radioValue(form, 'stops') !== '_own';
      };
      form.querySelectorAll('input[name="kind"]').forEach((r) => r.addEventListener('change', () => {
        kind = radioValue(form, 'kind');
        form.name.placeholder = NAME_HINT[kind];
      }));
      body.querySelectorAll('[data-seg="scope"] button').forEach((b) => b.addEventListener('click', () => body.querySelectorAll('[data-seg="scope"] button').forEach((x) => x.classList.toggle('on', x === b))));
      form.addEventListener('input', sync);
      form.addEventListener('change', sync);
      sync();
      if (!loan) setTimeout(() => form.name.focus(), 280);
      body.querySelector('#dPay')?.addEventListener('click', () => { closeSheet(true); debtPaySheet(store.get('loans', loan.id)); });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const left = readAmount(form.left, st?.left);
        const monthly = parseAmount(form.monthly.value) > 0 ? readAmount(form.monthly, loan?.monthly) : 0;
        const day = Math.min(31, Math.max(1, Math.round(Number(form.day.value) || 1)));
        if (!form.name.value.trim()) { form.name.focus(); shake(form.name); return; }
        if (!(left >= 0) || form.left.value.trim() === '') { form.left.focus(); shake(form.left); return; }
        const stop = radioValue(form, 'stops') || '';
        const payFrom = radioValue(form, 'payFrom') || '';
        const scope = segValue(body, 'scope');
        const orders = store.loans().map((l) => l.order ?? -1);
        const data = {
          ...(loan || {}), kind, name: form.name.value.trim(), monthly, day, scope, payFrom,
          person: radioValue(form, 'person'), wallet: radioValue(form, 'wallet'),
          rate: kind === 'person' || kind === 'bill' ? 0 : parseAmount(form.rate.value) || 0,
          stops: stop && stop !== '_own' ? stop : '', frees: stop === '_own' ? readAmount(form.frees, loan?.frees) || 0 : 0,
          total: Math.round((left + paid) * 100) / 100, paidBefore: 0,
          // точка отсчёта для процентов: остаток на сегодня, платежи — те, что внесут после этого
          base: left, baseAt: today(), baseTs: Date.now(),
          order: loan?.order ?? (orders.length ? Math.max(...orders) + 1 : 0), createdAt: loan?.createdAt || Date.now(),
          closedAt: left > 0 ? null : loan?.closedAt || today(),
        };
        const saved = store.put('loans', data);
        // обязательный платёж — регулярная операция (её добавляет приложение), без платежа — выключаем
        if (monthly > 0) {
          const r = {
            id: 'rl_' + saved.id, name: saved.name, type: 'expense', amount: monthly, categoryId: store.categoryId('expense', 'Кредиты'),
            person: data.person, scope: scope === 'personal' ? 'fixed' : 'shared', wallet: data.wallet, freq: 'monthly', day, loanId: saved.id,
            active: form.auto.checked, nextDate: store.nextOccurrence({ freq: 'monthly', day }, addDays(payFrom ? `${payFrom}-01` : today(), -1)),
          };
          // прежнюю дату оставляем, только если не меняли ни число, ни месяц начала
          const keep = rec && rec.day === day && (payFromOf(loan) || '') === payFrom;
          if (form.auto.checked || rec) store.put('recurring', { ...(rec || {}), ...r, nextDate: keep ? rec.nextDate : r.nextDate });
        } else if (rec?.active) store.put('recurring', { ...rec, active: false });
        closeSheet(); toast(loan ? 'Долг сохранён' : 'Долг добавлен — он уже в плане', { type: 'success' });
      });
      body.querySelector('#lDelete')?.addEventListener('click', async () => {
        if (!await confirmDialog(`Удалить «${loan.name}»? Уже отданное останется в истории.`)) return;
        store.remove('loans', loan.id);
        if (rec) store.remove('recurring', rec.id);
      });
    },
  });
}

// ---------- Отдать часть долга ----------

/** Праздник, когда долг закрыт, и предложение выключить то, что больше не нужно платить. */
export async function debtClosedFx(loan) {
  celebrate(true);
  const frees = debtFrees(loan);
  toast(`🎉 «${loan.name}» — больше не должны!${frees > 0 ? ` Освободилось ${short(frees)} в месяц` : ''}`, { type: 'success', timeout: 7000 });
  const r = debtStops(loan);
  if (r?.active && await confirmDialog(`Больше не нужно платить ${short(perMonth(r))} в месяц. Выключить регулярный платёж «${r.name}»?`, { ok: 'Выключить', danger: false, title: `Выключить «${r.name}»?` })) {
    store.put('recurring', { ...store.get('recurring', r.id), active: false });
    toast(`«${r.name}» выключен`, { type: 'success' });
  }
  // «снежный ком»: освободившиеся деньги — на следующий долг, иначе они просто растворятся
  const next = activeDebts()[0];
  const extra = store.shared().debtExtra || 0;
  if (next && frees > 0) {
    const sum = Math.round(extra + frees);
    const p = debtPlan({ extra: sum });
    if (await confirmDialog(`Освободилось ${short(frees)} в месяц. Направим их на долги: вместо ${short(extra)} будет ${short(sum)} в месяц${p.end ? ` — и без долгов ${monthIn(p.end)}` : ''}.`, { ok: 'Направить', danger: false, title: '⛄ Ком катится дальше' })) {
      store.setShared({ debtExtra: sum });
      toast(`На долги — ${short(sum)} в месяц`, { type: 'success' });
    }
  }
}

export function debtPaySheet(loan, tx = null) {
  if (!loan) return;
  const st = store.loanState(loan);
  const due = debtDue().find((x) => x.loan.id === loan.id);
  const chips = [
    ...(due ? [{ v: due.amount, label: `По плану · ${short(due.amount)}` }] : []),
    ...(loan.monthly > 0 && loan.monthly < st.left && (!due || Math.abs(due.amount - loan.monthly) > 1) ? [{ v: loan.monthly, label: `Платёж · ${short(loan.monthly)}` }] : []),
    ...(st.left > 0 ? [{ v: st.left, label: `Всё · ${short(st.left)}` }] : []),
  ];
  openSheet({
    title: `${debtIcon(loan)} ${loan.name}`,
    body: `<form autocomplete="off" novalidate>
      <p class="lead center">Осталось отдать <b class="num">${money(st.left)}</b></p>
      ${amountField(tx ? inputValue(tx.amount) : '')}
      ${chips.length ? `<div class="chips" style="justify-content:center" id="quick">${chips.map((c) => `<button type="button" class="chip" data-v="${c.v}">${c.label}</button>`).join('')}</div>` : ''}
      <div class="field"><div class="label">С какого кошелька</div>${picks('wallet', walletOptions((w) => w.kind !== 'restricted'), tx?.wallet || loan.wallet || store.defaultWallet(store.me()))}</div>
      <div class="field"><div class="label">Кто отдал</div>${picks('person', peopleOptions(), tx?.person || store.me())}</div>
      ${actions(!!tx, tx ? 'Сохранить' : 'Отдал(а)', 'dpDelete')}
    </form>`,
    onMount(body) {
      const form = body.querySelector('form');
      autosize(form.amount);
      if (!tx) setTimeout(() => form.amount.focus(), 280);
      body.querySelector('#quick')?.addEventListener('click', (e) => {
        const b = e.target.closest('[data-v]');
        if (b) { form.amount.value = inputValue(Number(b.dataset.v)); form.amount.dispatchEvent(new Event('input')); }
      });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const v = readAmount(form.amount, tx?.amount);
        if (!(v > 0)) { form.amount.focus(); shake(form.amount.closest('.amount-field')); return; }
        if (tx) {
          store.put('transactions', { ...tx, amount: v, wallet: radioValue(form, 'wallet'), person: radioValue(form, 'person') });
          closeSheet(); haptic(); return;
        }
        // больше остатка не записываем: долг просто закрывается
        const a = st.left > 0 ? Math.min(v, st.left) : v;
        const closed = payDebt(loan, a, { wallet: radioValue(form, 'wallet'), person: radioValue(form, 'person') });
        closeSheet();
        if (closed) debtClosedFx(store.get('loans', loan.id) || loan);
        else { celebrate(); toast(`Отдали ${short(a)} · осталось ${short(store.loanState(store.get('loans', loan.id)).left)}`, { type: 'success' }); }
      });
      body.querySelector('#dpDelete')?.addEventListener('click', () => { closeSheet(true); deleteTransaction(tx); });
    },
  });
}

// ---------- Суммы для пути ----------

/** Окно одной суммы в настройках семьи. preview(v) — строка-подсказка, пересчитывается при вводе. */
function amountSettingSheet({ title, lead, key, value, chips = [], preview, zeroOk = true, after }) {
  openSheet({
    title,
    body: `<form autocomplete="off" novalidate>
      <p class="lead">${lead}</p>
      ${amountField(value ? inputValue(value) : '')}
      ${chips.length ? `<div class="chips" style="justify-content:center" id="quick">${chips.map((c) => `<button type="button" class="chip" data-v="${c.v}">${esc(c.label)}</button>`).join('')}</div>` : ''}
      <p class="hint center" id="amtPreview"></p>
      <div class="form-actions"><button class="btn primary grow" type="submit">Сохранить</button></div>
    </form>`,
    onMount(body) {
      const form = body.querySelector('form');
      autosize(form.amount);
      setTimeout(() => form.amount.focus(), 280);
      const pv = body.querySelector('#amtPreview');
      const update = () => { if (preview) pv.innerHTML = preview(readAmount(form.amount) || 0); };
      form.amount.addEventListener('input', update);
      update();
      body.querySelector('#quick')?.addEventListener('click', (e) => {
        const b = e.target.closest('[data-v]');
        if (b) { form.amount.value = inputValue(Number(b.dataset.v)); form.amount.dispatchEvent(new Event('input')); }
      });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const raw = form.amount.value.trim();
        const v = raw ? readAmount(form.amount) : 0;
        if (!(v >= 0) || (!zeroOk && !(v > 0))) { shake(form.amount.closest('.amount-field')); return; }
        store.setShared({ [key]: Math.round(v * 100) / 100 });
        closeSheet(); toast('Сохранено', { type: 'success' });
        after?.(v);
      });
    },
  });
}

/** Сколько в месяц отдавать на долги — и сразу видно, когда будете свободны. */
export function debtExtraSheet() {
  const s = store.shared();
  const b = monthBudget();
  const inc = incomePerMonth();
  const chips = [];
  if (b.unassigned > 50) chips.push({ v: Math.floor(b.unassigned / 10) * 10, label: `Нераспределённое · ${short(Math.floor(b.unassigned / 10) * 10)}` });
  if (inc > 0) chips.push({ v: Math.ceil((inc * 0.2) / 10) * 10, label: `20% дохода · ${short(Math.ceil((inc * 0.2) / 10) * 10)}` });
  for (const v of [500, 1000, 1500, 2000]) if (!chips.some((c) => Math.abs(c.v - v) < 1)) chips.push({ v, label: short(v) });
  amountSettingSheet({
    title: '⛓️ Сколько в месяц на долги',
    lead: 'Сверх обязательных платежей. Лучше немного меньше, но каждый месяц — закрытые долги сами добавят денег в план.',
    key: 'debtExtra', value: s.debtExtra, chips: chips.slice(0, 5),
    preview: (v) => {
      const p = debtPlan({ extra: v });
      if (!p.debts.length) return 'Долгов пока нет — добавьте их, и план покажет дату.';
      return p.end ? `С такой суммой без долгов — <b>${monthWhen(p.end)}</b>${p.months > 1 ? ` (${p.months} мес.)` : ''}` : 'С такой суммой из долгов не выбраться — увеличьте';
    },
  });
}

export function starterBufferSheet() {
  amountSettingSheet({
    title: '🛟 Подушка: первый шаг',
    lead: 'Шаг 1 из 4: небольшой запас на поломку, лекарства, штраф — чтобы неожиданная трата не превращалась в новый долг. Обычно 1000–2000 zł. Он копится в подушке.',
    key: 'starterBuffer', value: store.shared().starterBuffer, chips: [500, 1000, 1500, 2000].map((v) => ({ v, label: short(v) })),
  });
}

export function sharedLimitSheet() {
  const usual = sharedPerMonth();
  amountSettingSheet({
    title: '🫙 Общие траты в месяц',
    lead: 'Сколько в месяц на общее: продукты, дом, бытовое. Без обязательных платежей (аренда, связь) — они считаются отдельно. Пусто — считать по прошлым месяцам.',
    key: 'sharedLimit', value: store.shared().sharedLimit,
    chips: usual > 0 ? [0.9, 1].map((k) => ({ v: Math.round((usual * k) / 50) * 50, label: k === 1 ? `Как обычно · ${short(Math.round(usual / 50) * 50)}` : `На 10% меньше · ${short(Math.round((usual * k) / 50) * 50)}` })) : [],
    preview: (v) => (usual > 0 && v > 0 ? `Обычно уходит ≈ ${short(usual)} в месяц${v < usual ? ` — это на ${short(usual - v)} меньше` : ''}` : ''),
  });
}
