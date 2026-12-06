// «Сегодня на общее» (карточка на главной), закрытие месяца (итоги и куда направить остаток)
// и «Что если» (#/money/whatif): ползунки — когда без долгов и сколько свободно в месяц. Расчёты — в path.js.

import * as store from './store.js';
import { openSheet, closeSheet, toast, haptic } from './ui.js';
import { celebrate } from './fx.js';
import { bar, moneyTabs } from './view-kit.js';
import { todayAllowance, untilPayday, plenty, monthClose, whatIf, whatIfBase, monthName, monthGen, monthWhen } from './path.js';
import { debtPlan, payFromOf, payDebt, debtIcon } from './debts.js';
import { cushionGoal } from './plan.js';
import { debtClosedFx } from './forms-debts.js';
import { picks, radioValue, walletOptions, readAmount, shake } from './form-kit.js';
import { esc, money, today, addDays, inputValue, plural } from './utils.js';

const short = (n) => money(n, { compact: true });
const signed = (n) => (n < 0 ? `−${short(-n)}` : short(n));

// ---------- Сегодня на общее ----------

/** Лимит дня запоминаем на этом телефоне, чтобы завтра сказать «на столько больше / меньше, чем вчера». */
function rememberLimit(limit) {
  const t = today();
  const m = store.getLocal('dayLimits') || {};
  if (m[t] != null) return m;
  const keep = Object.fromEntries(Object.entries(m).filter(([d]) => d >= addDays(t, -3)));
  store.setLocalQuiet('dayLimits', { ...keep, [t]: limit });
  return { ...keep, [t]: limit };
}

export function todayCard() {
  const a = todayAllowance();
  if (!a) return '';
  if (a.short) {
    return `<button class="card today-card warn" data-action="go" data-to="money/budget">
      <span class="hero-lbl">Сегодня на общее</span><b class="mid-num">0 zł</b>
      <small>До зарплаты не хватает ${short(a.short)} даже на платежи и карманные — только самое нужное.</small></button>`;
  }
  // денег с большим запасом: «можно 7 000 в день» никого не убедит — показываем обычный день и куда деть лишнее
  const u = untilPayday();
  if (plenty(u)) {
    return `<button class="card today-card" data-action="go" data-to="money/budget">
      <span class="hero-lbl">Сегодня на общее</span>
      <span class="row between" style="align-items:baseline;gap:10px"><b class="pos" style="font-size:20px;white-space:nowrap">✓ С запасом</b>
        <span class="small muted" style="text-align:right">${a.spent ? `потрачено ${short(a.spent)} · ` : ''}обычно на общее ≈ ${short(u.usual)} в день</span></span>
      <small class="dim">До зарплаты хватит с большим запасом. Лишнее лучше направить на долг или в запас — «Бюджет месяца» ›</small></button>`;
  }
  const y = rememberLimit(a.limit)[addDays(today(), -1)];
  const diff = y != null ? Math.round(a.limit - y) : 0;
  const note = a.left < 0 ? `Сверх дня на ${short(-a.left)} — завтра можно будет меньше`
    : diff >= 1 ? `На ${short(diff)} больше, чем вчера: вчера потратили меньше 👍`
    : diff <= -1 ? `На ${short(-diff)} меньше, чем вчера: вчера потратили больше`
    : 'Не потратите сегодня — завтра можно будет больше';
  return `<button class="card today-card" data-action="go" data-to="money/budget">
    <span class="hero-lbl">Сегодня на общее можно</span>
    <span class="row between" style="align-items:baseline;gap:10px"><b class="mid-num ${a.left < 0 ? 'neg' : ''}">${a.left < 0 ? '0 zł' : short(a.left)}</b>
      <span class="small muted" style="text-align:right">${a.spent ? `потрачено ${short(a.spent)} из ${short(a.limit)}` : 'на продукты, дом, общее'} · до зарплаты ${a.days} ${plural(a.days, 'день', 'дня', 'дней')}</span></span>
    ${bar(a.spent, a.limit || 1, { thin: true })}
    <small class="${a.left < 0 ? 'warn-text' : 'dim'}">${note}</small></button>`;
}

// ---------- Закрытие месяца ----------

/** Какой месяц пора закрыть: первые 10 дней месяца, пока прошлый не закрыт (иначе null). */
export function monthClosePending() {
  if (new Date().getDate() > 10) return null;
  const c = monthClose();
  return c.closed || c.partial || c.income <= 0 ? null : c;
}

/** Первые 10 дней месяца, пока прошлый не закрыт. */
export function monthCloseCard() {
  const c = monthClosePending();
  if (!c) return '';
  return `<button class="insight info plan-cta" data-action="monthClose" data-mk="${c.mk}">
    <span class="spark">📕</span>
    <p>Закрыть ${monthName(c.mk)}: ${c.left > 0 ? `осталось ≈ ${short(c.left)}` : c.left < 0 ? `потратили больше на ${short(-c.left)}` : 'всё сошлось'}<small>${c.left > 0 ? 'Направьте остаток на долг или в запас, пока он не растворился' : 'Посмотрите, куда ушли деньги, и закройте месяц'}</small></p>
  </button>`;
}

export function monthCloseSheet(mk) {
  const c = monthClose(mk);
  const me = store.me();
  const row = (label, v, cls = '') => (v ? `<div class="row between small bud-inc"><span class="muted">${label}</span><span class="${cls}">${v > 0 && cls === 'pos' ? '+' : '−'}${short(Math.abs(v))}</span></div>` : '');
  // куда направить: следующий долг по плану (не отложенный), подушка, или оставить в котле
  const dp = debtPlan();
  const loans = dp.targets.map((id) => store.get('loans', id)).filter((l) => l && !payFromOf(l) && !store.loanState(l).done).slice(0, 2);
  const cushion = cushionGoal();
  const opts = [
    ...loans.map((l) => ({ v: 'd:' + l.id, label: `${debtIcon(l)} На долг: ${esc(l.name)}` })),
    ...(cushion ? [{ v: 'g:' + cushion.id, label: `${esc(cushion.icon || '🛟')} В запас: ${esc(cushion.name)}` }] : []),
    { v: 'keep', label: 'Оставить на счетах' },
  ];
  const can = c.left > 0;
  openSheet({
    title: `📕 Итоги ${monthGen(mk)}`,
    body: `<form autocomplete="off" novalidate>
      <div class="card" style="background:var(--card-hi);gap:2px;padding:12px 16px">
        ${row(`Было на ${monthName(mk)}`, c.income, 'pos')}
        ${row('Обязательные платежи', c.spent.fixed)}${row('Долги сверх платежей', c.spent.debts)}${row('Общие траты', c.spent.shared)}${row('Карманные', c.spent.pocket)}${row('Отложили', c.spent.save)}
        <div class="row between" style="margin-top:6px"><b>${c.left >= 0 ? 'Осталось' : 'Не хватило'}</b><b class="mid-num ${c.left < 0 ? 'neg' : 'pos'}">${short(Math.abs(c.left))}</b></div>
      </div>
      ${can ? `<p class="lead">Остаток, у которого нет работы, обычно незаметно уходит на мелочи. Дайте ему работу сейчас.</p>
        ${c.move < Math.floor(c.left / 10) * 10 ? `<p class="hint">Без ущерба можно направить ${short(c.move)}: остальное уже потрачено в этом месяце или понадобится на платежи и общие траты до зарплаты.</p>` : ''}
        <div class="field"><div class="label">Куда</div>${picks('to', opts, opts[0].v)}</div>
        <div class="row gap" id="mcAmountRow">
          <label class="field grow"><span class="label">Сколько, zł</span><input class="input num" name="amount" inputmode="decimal" value="${c.move ? inputValue(c.move) : ''}" placeholder="0"></label>
        </div>
        <div class="field" id="mcWalletF"><div class="label">С какого кошелька</div>${picks('wallet', walletOptions((w) => w.kind !== 'restricted'), store.defaultWallet(me))}</div>`
      : c.left < 0 ? `<p class="lead">В ${monthName(mk)} потратили больше, чем было на него. Разницу взяли из того, что было на счетах, — или в долг. Посмотрите «Куда утекло» в Анализе: где можно урезать в этом месяце.</p>`
      : '<p class="lead">Месяц сошёлся в ноль — каждый злотый нашёл работу.</p>'}
      <div class="form-actions"><button class="btn primary grow" type="submit">Закрыть месяц</button></div>
    </form>`,
    onMount(body) {
      const form = body.querySelector('form');
      const sync = () => {
        const keep = radioValue(form, 'to') === 'keep';
        body.querySelector('#mcAmountRow')?.toggleAttribute('hidden', keep);
        body.querySelector('#mcWalletF')?.toggleAttribute('hidden', keep);
      };
      form.addEventListener('change', sync);
      sync();
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const to = can ? radioValue(form, 'to') : 'keep';
        const amount = to === 'keep' ? 0 : readAmount(form.amount);
        if (to !== 'keep' && !(amount > 0)) { form.amount.focus(); shake(form.amount); return; }
        const wallet = to === 'keep' ? null : radioValue(form, 'wallet');
        let closedLoan = null;
        if (to.startsWith('d:')) {
          const loan = store.get('loans', to.slice(2));
          if (loan && payDebt(loan, Math.min(amount, store.loanState(loan).left), { wallet, person: me, note: `📕 Остаток ${monthGen(mk)}` })) closedLoan = loan;
        } else if (to.startsWith('g:')) {
          store.put('transactions', { type: 'goal', goalId: to.slice(2), amount: Math.round(amount * 100) / 100, wallet, person: me, date: today(), note: `📕 Остаток ${monthGen(mk)}`, createdAt: Date.now() });
        }
        store.put('shared', { id: 'close_' + mk, at: Date.now(), by: me, to, amount });
        closeSheet();
        if (closedLoan) debtClosedFx(store.get('loans', closedLoan.id));
        else if (amount > 0) { celebrate(); toast(`${monthName(mk)[0].toUpperCase() + monthName(mk).slice(1)} закрыт: ${short(amount)} получили работу 👍`, { type: 'success' }); }
        else { haptic(); toast(`${monthName(mk)[0].toUpperCase() + monthName(mk).slice(1)} закрыт`, { type: 'success' }); }
      });
    },
  });
}

// ---------- Что если ----------

let wi = null; // значения ползунков, пока открыт экран

const round50 = (n) => Math.round(n / 50) * 50;
function sliders(b) {
  const people = store.shared().people;
  const top = (cur, min) => Math.max(min, round50(cur * 2));
  return [
    ...(b.hasDebts ? [{ k: 'extra', label: 'На долги сверх платежей', min: 0, max: top(b.extra, 3000), now: b.extra }] : []),
    { k: 'shared', label: 'Общие траты в месяц', min: round50(Math.max(b.usual, b.shared) * 0.5), max: round50(Math.max(b.usual, b.shared) * 1.3) || 3000, now: b.shared },
    ...people.map((p) => ({ k: 'p:' + p.id, label: `Карманные · ${esc(p.name)}`, min: 0, max: top(b.pockets[p.id] || 0, 1500), now: b.pockets[p.id] || 0 })),
  ];
}
const getV = (k) => (k.startsWith('p:') ? wi.pockets[k.slice(2)] : wi[k]);
const setV = (k, v) => { if (k.startsWith('p:')) wi.pockets[k.slice(2)] = v; else wi[k] = v; };

function result() {
  const r = whatIf(wi);
  const monthsDiff = Number.isFinite(r.curMonths) && Number.isFinite(r.debtMonths) ? r.curMonths - r.debtMonths : null;
  const debt = !r.hasDebts ? '' : `<div class="wi-res"><span>🏁</span><div><b>${r.debtEnd ? `Без долгов — ${monthWhen(r.debtEnd)}` : 'Из долгов так не выбраться'}</b>
    <small>${!r.debtEnd ? 'Денег на долги нет или они не покрывают проценты — добавьте хоть немного сверх платежей.'
      : monthsDiff > 0 ? `<span class="pos">на ${monthsDiff} ${plural(monthsDiff, 'месяц', 'месяца', 'месяцев')} раньше</span>, чем сейчас`
      : monthsDiff < 0 ? `<span class="neg">на ${-monthsDiff} ${plural(-monthsDiff, 'месяц', 'месяца', 'месяцев')} позже</span>, чем сейчас`
      : r.curEnd ? 'как сейчас' : `<span class="pos">а сейчас план не сходится</span>`}${r.curInterest - r.interest >= 1 ? ` · процентов меньше на ${short(r.curInterest - r.interest)}` : ''}</small></div></div>`;
  const free = `<div class="wi-res"><span>${r.free >= 0 ? '💸' : '⚠️'}</span><div><b class="${r.free < 0 ? 'neg' : ''}">${r.free >= 0 ? `Свободно в месяц ≈ ${short(r.free)}` : `Не хватает ≈ ${short(-r.free)} в месяц`}</b>
    <small>доход ≈ ${short(r.income)} − обязательные ${short(r.fixed)}${r.hasDebts ? ` − долги ${short(wi.extra)}` : ''} − общие ${short(wi.shared)} − карманные ${short(r.pockets)}</small></div></div>`;
  const cushion = `<div class="wi-res"><span>🛟</span><div><b>${r.cushionMonths === 0 ? 'Подушка на 3 месяца уже есть' : r.cushionMonths ? `Подушка на 3 месяца — через ${r.cushionMonths} ${plural(r.cushionMonths, 'месяц', 'месяца', 'месяцев')}` : 'Подушка так не копится'}</b>
    <small>${r.cushionMonths === 0 ? 'Свободное — на цели' : r.cushionMonths ? `если откладывать всё свободное; нужно ещё ${short(r.cushionNeed)}` : `нужно ${short(r.cushionNeed)}, а свободных денег нет`}</small></div></div>`;
  return debt + free + cushion;
}

export function whatIfView() {
  const b = whatIfBase();
  if (!wi) wi = { extra: b.extra, shared: b.shared, pockets: { ...b.pockets } };
  const changed = sliders(b).some((x) => getV(x.k) !== x.now);
  return `<div class="view">
    ${moneyTabs('money/whatif')}
    <p class="small muted">Подвигайте ползунки — сразу видно, когда закроете долги и сколько остаётся в месяц. Настройки не меняются, пока не нажмёте «Сделать планом».</p>
    <div class="card wi-card">${sliders(b).map((x) => `<label class="wi-row">
      <span class="row between"><span>${x.label}</span><b class="num" data-wi-val="${x.k}">${short(getV(x.k))}</b></span>
      <input type="range" data-wi="${x.k}" min="${x.min}" max="${Math.max(x.max, getV(x.k))}" step="50" value="${getV(x.k)}">
      <small class="dim">сейчас: ${short(x.now)}</small></label>`).join('')}</div>
    <div class="card" id="wiResult">${result()}</div>
    <div class="row gap"><button class="btn primary grow" data-action="whatIfSave" ${changed ? '' : 'disabled'} id="wiSave">Сделать планом</button><button class="btn ghost grow" data-action="whatIfReset">Как сейчас</button></div>
  </div>`;
}

/** Ползунок двигается: обновить подпись и результат, не перерисовывая экран. */
export function whatIfInput(view, inp) {
  if (!wi) return;
  const v = Number(inp.value);
  setV(inp.dataset.wi, v);
  view.querySelector(`[data-wi-val="${inp.dataset.wi}"]`).textContent = short(v);
  view.querySelector('#wiResult').innerHTML = result();
  const b = whatIfBase();
  view.querySelector('#wiSave').disabled = !sliders(b).some((x) => getV(x.k) !== x.now);
}

export function whatIfReset() { wi = null; }

export function whatIfSave() {
  if (!wi) return;
  const s = store.shared();
  const b = whatIfBase();
  const patch = { debtExtra: wi.extra, pocket: { ...s.pocket, ...wi.pockets } };
  if (wi.shared !== b.shared) patch.sharedLimit = wi.shared;
  store.setShared(patch);
  wi = null;
  toast('Готово: план обновлён — бюджет месяца и план долгов считают по-новому', { type: 'success' });
}

/** Сбросить ползунки, когда уходим с экрана. */
export function whatIfLeave() { wi = null; }
