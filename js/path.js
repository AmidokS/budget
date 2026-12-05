// «4 шага»: шаги от жизни в долг к запасу и целям, бюджет месяца и ответ на вопрос «хватит ли до зарплаты».
// Только расчёты (их проверяют тесты), экраны — в path-views.js.

import * as store from './store.js';
import * as plan from './plan.js';
import { debtPlan, debtTotals, debtIcon, isQuickWin, debtFrees, debtStops, perMonth, activeDebts, payFromOf } from './debts.js';
import { upcomingEvents, nextWindow } from './extras.js';
import { incomeFor, incomeStats, firstFullMonth, incomeAuto } from './income.js';
import { today, addDays, parseDate, monthKey, shiftMonth, daysInMonth, money, plural } from './utils.js';

const round = (n) => Math.round(n * 100) / 100;
const sum = (xs, f = (x) => x) => xs.reduce((s, x) => s + f(x), 0);
const roundUp10 = (n) => Math.ceil(n / 10) * 10;
const short = (n) => money(n, { compact: true });
const daysTo = (a, b) => Math.round((parseDate(b) - parseDate(a)) / 864e5);

export const STEPS = {
  buffer: { icon: '🛟', title: 'Подушка: первый шаг', why: 'Первые деньги в подушку на поломку или лекарства — чтобы неожиданная трата не превращалась в новый долг.' },
  debts: { icon: '⛓️', title: 'Выбраться из долгов', why: 'Каждый закрытый долг освобождает деньги, и следующий закрывается быстрее.' },
  cushion: { icon: '🛟', title: 'Подушка на 3 месяца', why: 'Деньги, которые шли на долги, теперь копятся. 3 месяца обязательных трат — и болезнь или потеря работы уже не загонят в долги.' },
  goals: { icon: '🎯', title: 'Цели и мечты', why: 'Отпуск, ремонт, машина — копите заранее, а не берёте в кредит.' },
};

/** Средний доход семьи в месяц (последние 3 месяца с доходом). */
export const incomePerMonth = () => store.cached('incomePM:' + today(), () => {
  const cur = monthKey(), vals = [];
  for (let i = 1; i <= 6 && vals.length < 3; i++) {
    const v = sum(store.txInMonth(shiftMonth(cur, -i)).filter((t) => t.type === 'income'), (t) => t.amount);
    if (v > 0) vals.push(v);
  }
  return vals.length ? round(sum(vals) / vals.length) : 0;
});

/** Общая «гибкая» трата: из котла, не регулярная и не по долгу (продукты, дом, кафе вместе…). */
const sharedFlex = (t) => t.type === 'expense' && !t.recurringId && !t.loanId && store.scopeOf(t) === 'shared';

/** С какого дня ведётся учёт (первая операция). */
export const trackedSince = () => store.cached('trackedSince', () => store.list('transactions').reduce((m, t) => (t.date && t.date < m ? t.date : m), today()));

/** Обычные общие траты в месяц — среднее за последние 3 полных месяца учёта.
 *  Месяц, в котором учёт только начался, неполный — по нему выйдет слишком мало; пока полных нет — темп в день × дни месяца. */
export const sharedPerMonth = () => store.cached('sharedPM:' + today(), () => {
  const cur = monthKey(), since = trackedSince(), vals = [];
  for (let i = 1; i <= 6 && vals.length < 3; i++) {
    const mk = shiftMonth(cur, -i);
    if (`${mk}-01` < since) break;
    const v = sum(store.txInMonth(mk).filter(sharedFlex), (t) => t.amount);
    if (v > 0) vals.push(v);
  }
  return vals.length ? round(sum(vals) / vals.length) : round(sharedPerDay() * daysInMonth(cur));
});

/** Обычные общие траты в день — за последние 60 дней (не меньше 14 дней истории). */
export const sharedPerDay = () => store.cached('sharedPD:' + today(), () => {
  const t = today(), from = addDays(t, -60);
  const xs = store.list('transactions').filter((x) => sharedFlex(x) && x.date >= from && x.date <= t);
  if (!xs.length) return 0;
  const first = xs.reduce((m, x) => (x.date < m ? x.date : m), t);
  return round(sum(xs, (x) => x.amount) / Math.min(60, Math.max(14, daysTo(first, t) + 1)));
});

// ---------- Шаги пути ----------

export function pathState() {
  return store.cached('path:' + today(), () => {
    const s = store.shared();
    const cs = plan.cushionState();
    const dt = debtTotals();
    const dp = debtPlan();
    const buffer = s.starterBuffer;
    const goals = store.goals().filter((g) => !g.done && plan.goalKind(g) === 'goal');
    const steps = [
      { key: 'buffer', have: Math.min(cs.saved, buffer), target: buffer, done: buffer <= 0 || cs.saved >= buffer },
      { key: 'debts', have: dt.paid, target: dt.total, left: dt.left, done: dt.open === 0 },
      { key: 'cushion', have: Math.min(cs.saved, cs.target3), target: cs.target3, done: cs.target3 > 0 && cs.saved >= cs.target3 },
      { key: 'goals', have: sum(goals, (g) => store.goalSaved(g)), target: sum(goals, (g) => g.target || 0), done: false },
    ].map((x, i) => ({ ...x, ...STEPS[x.key], n: i + 1 }));
    // Долг, который окупается быстрее чем за 2 месяца (ремонт машины вместо аренды), закрываем даже раньше запаса
    const first = dp.debts.find((d) => d.id === dp.targets[0]);
    const quickFirst = dt.open > 0 && first?.quick ? first : null;
    const current = quickFirst ? 'debts' : steps.find((x) => !x.done)?.key || 'goals';
    return { steps, current, step: steps.find((x) => x.key === current), cushion: cs, plan: dp, buffer, quickFirst, debts: dt, goals };
  });
}

/** Сколько по плану ещё отдать вручную в этом месяце: [{ loan, amount }] по очереди.
 *  Обязательный платёж не считаем, если его добавляет автоплатёж. */
export function debtDue(st = pathState()) {
  return st.plan.thisMonth.map((x) => {
    const loan = store.get('loans', x.id);
    const auto = store.get('recurring', 'rl_' + x.id)?.active;
    return { loan, amount: round(x.extra + (auto ? 0 : x.min)) };
  }).filter((x) => x.loan && x.amount > 0.005);
}

/** Через сколько недель окупится закрытие долга, который держит лишнюю трату (ремонт → нет аренды). */
export function paybackWeeks(loan) {
  const leakPM = debtFrees(loan) - (loan.monthly || 0);
  const left = store.loanState(loan).left;
  return leakPM > 0 && isQuickWin(left, leakPM) ? Math.max(1, Math.round((left / leakPM) * 4.35)) : null;
}

const MONTH_NOM = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
const MONTH_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const MONTH_PREP = ['январе', 'феврале', 'марте', 'апреле', 'мае', 'июне', 'июле', 'августе', 'сентябре', 'октябре', 'ноябре', 'декабре'];
const MONTH_DAT = ['январю', 'февралю', 'марту', 'апрелю', 'маю', 'июню', 'июлю', 'августу', 'сентябрю', 'октябрю', 'ноябрю', 'декабрю'];
const mi = (mk) => Number(mk.slice(5, 7)) - 1;
/** «апрель 2027», «в апреле 2027», «до апреля 2027», «к апрелю 2027». */
/** «декабрь». */
export const monthName = (mk) => MONTH_NOM[mi(mk)].toLowerCase();
/** «января». */
export const monthGen = (mk) => MONTH_GEN[mi(mk)];
export const monthWhen = (mk) => `${MONTH_NOM[mi(mk)].toLowerCase()} ${mk.slice(0, 4)}`;
export const monthIn = (mk) => `в ${MONTH_PREP[mi(mk)]} ${mk.slice(0, 4)}`;
export const monthUntil = (mk) => `до ${MONTH_GEN[mi(mk)]} ${mk.slice(0, 4)}`;
/** «с января», «с марта 2028» (год — если не текущий). */
export const monthFrom = (mk) => `с ${MONTH_GEN[mi(mk)]}${mk.slice(0, 4) === monthKey().slice(0, 4) || mk <= shiftMonth(monthKey(), 3) ? '' : ` ${mk.slice(0, 4)}`}`;
export const monthBy = (mk) => `к ${MONTH_DAT[mi(mk)]}${mk.slice(0, 4) === monthKey().slice(0, 4) ? '' : ` ${mk.slice(0, 4)}`}`;

/** Что сделать сейчас на текущем шаге: { text, sub, action, id, btn }. */
export function pathNow(st = pathState()) {
  const s = store.shared();
  const mon = MONTH_NOM[new Date().getMonth()];
  switch (st.current) {
    case 'buffer': {
      const need = round(Math.max(0, st.buffer - st.cushion.saved));
      return st.cushion.goal
        ? { text: `Отложите ещё ${short(need)} в «${st.cushion.goal.name}»`, sub: `Цель шага — ${short(st.buffer)} на непредвиденное`, action: 'goalIn', id: st.cushion.goal.id, btn: 'Отложить' }
        : { text: `Заведите подушку и положите туда первые ${short(st.buffer)}`, sub: 'Это первый шаг подушки — потом она вырастет до 3 месяцев', action: 'newCushion', btn: 'Начать' };
    }
    case 'debts': {
      const due = debtDue(st);
      if (!due.length) {
        // все долги начнём отдавать позже — в этом месяце по ним ничего
        const waiting = activeDebts().filter((l) => payFromOf(l));
        if (waiting.length && waiting.length === st.debts.open) {
          const w = waiting.slice().sort((a, b) => a.payFrom.localeCompare(b.payFrom))[0];
          return { text: `${mon}: по долгам пока платить нечего`, sub: `«${w.name}» — отдавать ${monthFrom(w.payFrom)}`, action: 'go', to: 'money/debts', btn: 'План', done: true };
        }
        if (!s.debtExtra) return { text: 'Решите, сколько в месяц отдавать на долги', sub: 'Тогда приложение составит план и скажет, когда вы будете свободны', action: 'debtExtra', btn: 'Указать' };
        return { text: `${mon}: по плану всё уже отдали 👍`, sub: st.plan.end ? `Без долгов — ${monthWhen(st.plan.end)}` : '', action: 'go', to: 'money/debts', btn: 'План', done: true };
      }
      const d0 = due[0];
      const wk = paybackWeeks(d0.loan);
      return {
        text: `${mon}: отдать ${short(d0.amount)} — «${d0.loan.name}»`,
        sub: wk ? `⚡ Окупится за ${wk} нед.: потом не нужно платить ${short(debtFrees(d0.loan) - (d0.loan.monthly || 0))} в месяц` : st.plan.end ? `Без долгов — ${monthWhen(st.plan.end)}` : '',
        action: 'debtPay', id: d0.loan.id, btn: 'Отдать', more: due.slice(1),
      };
    }
    case 'cushion': {
      const need = round(Math.max(0, st.cushion.target3 - st.cushion.saved));
      const pm = s.debtExtra || roundUp10(incomePerMonth() * 0.1);
      const months = pm > 0 ? Math.ceil(need / pm) : null;
      const goal = st.cushion.goal;
      return {
        text: st.cushion.target3 > 0 ? `Откладывайте ${short(pm)} в месяц — ещё ${short(need)} до 3 месяцев запаса` : 'Записывайте траты — посчитаю, сколько нужно на 3 месяца',
        sub: months ? `Будет ${monthBy(shiftMonth(monthKey(), months))}` : '',
        action: goal ? 'goalIn' : 'newCushion', id: goal?.id, btn: goal ? 'Отложить' : 'Начать',
      };
    }
    default: {
      const g = st.goals.map((x) => ({ g: x, p: plan.goalPlan(x) })).find((x) => x.p.needNow > 0) || (st.goals[0] && { g: st.goals[0], p: plan.goalPlan(st.goals[0]) });
      return g
        ? { text: `«${g.g.name}»: ${g.p.needNow > 0 ? `в этом месяце ${short(g.p.needNow)}` : `накоплено ${short(g.p.saved)} из ${short(g.p.target)}`}`, sub: 'Копите заранее — и ничего не придётся брать в долг', action: 'goalIn', id: g.g.id, btn: 'Отложить' }
        : { text: 'Поставьте цель: на что копим?', sub: 'Отпуск, ремонт, машина — со сроком приложение посчитает взнос в месяц', action: 'newGoal', btn: 'Цель' };
    }
  }
}

// ---------- Распределение зарплаты с учётом шага ----------

/** План распределения зарплаты, подстроенный под текущий шаг:
 *  шаг 1 — сначала стартовый запас; долги — подушку не пополняем, лишнее на долг по плану. */
export function salaryPlanFor(person, amount) {
  const p = plan.salaryPlan(person, amount);
  const st = pathState();
  const cs = st.cushion;
  const idx = cs.goal ? p.lines.findIndex((l) => l.goalId === cs.goal.id) : -1;
  const after = Math.max(0, p.lines.findIndex((l) => l.kind === 'pocket') + 1);
  if (st.current === 'buffer' && cs.goal) {
    const need = round(Math.max(0, st.buffer - cs.saved));
    const want = Math.min(need, Math.max(roundUp10(amount * 0.25), p.lines[idx]?.amount || 0));
    const line = { key: 'g:' + cs.goal.id, kind: 'goal', goalId: cs.goal.id, icon: cs.goal.icon || '🛟', label: cs.goal.name, amount: want, note: `шаг 1 · стартовый запас: ещё ${short(need)} до ${short(st.buffer)}` };
    if (idx >= 0) p.lines[idx] = line; else if (want > 0) p.lines.splice(after, 0, line);
  }
  if (st.current === 'debts') {
    // пока гасим долги, подушку сверх стартового запаса не пополняем — всё свободное на долг
    if (idx >= 0) p.lines.splice(idx, 1);
    let room = Math.max(0, amount - sum(p.lines, (l) => l.amount));
    let due = debtDue(st).map((x) => ({ ...x, note: `по плану на ${MONTH_NOM[new Date().getMonth()].toLowerCase()}` }));
    if (!due.length && !store.shared().debtExtra) {
      const loan = st.plan.targets.map((id) => store.get('loans', id)).find((l) => l && !payFromOf(l));
      if (loan) due = [{ loan, amount: Math.min(store.loanState(loan).left, roundUp10(amount * 0.2)), note: '20% зарплаты · свою сумму задайте в «Долгах»' }];
    }
    const lines = [];
    for (const x of due.slice(0, 2)) {
      // целыми злотыми, но не больше остатка долга
      const a = round(Math.min(Math.ceil(Math.min(x.amount, room)), store.loanState(x.loan).left));
      if (a <= 0) break;
      room -= a;
      const wk = paybackWeeks(x.loan);
      lines.push({ key: 'd:' + x.loan.id, kind: 'debt', loanId: x.loan.id, icon: debtIcon(x.loan), label: `Отдать: ${x.loan.name}`, amount: a, note: wk ? `${x.note} · окупится за ${wk} нед.` : x.note });
    }
    p.lines.splice(after, 0, ...lines);
  }
  p.free = round(amount - sum(p.lines, (l) => l.amount));
  p.step = st.current;
  return p;
}

// ---------- Хватит ли до зарплаты ----------

const evScope = (e) => (e.kind === 'loan' ? 'fixed' : e.scope || store.get('categories', e.categoryId)?.scope || 'personal');

/** Платежи по кредитам без автоплатежа (в «Регулярных» их нет): ближайший платёж каждого — до даты until включительно.
 *  В бюджете месяца они идут строкой «долги», а для «до зарплаты» и «Ближайшего» их надо учесть отдельно. */
export function manualLoanBills(until) {
  const t = today();
  return activeDebts().filter((l) => l.monthly > 0 && !store.get('recurring', 'rl_' + l.id)?.active).map((l) => {
    const st = store.loanState(l);
    return st.next && st.next >= t && st.next <= until && !st.done
      ? { date: st.next, amount: -round(Math.min(l.monthly, st.left)), kind: 'loan', label: l.name, loanId: l.id } : null;
  }).filter(Boolean);
}

/** До ближайшей зарплаты: сколько денег свободно после обязательных платежей и карманных, и сколько это в день. */
export function untilPayday() {
  return store.cached('untilPayday:' + today(), () => {
    const t = today();
    const ev = upcomingEvents(62);
    const next = ev.find((e) => e.kind === 'salary');
    if (!next) return null;
    const days = Math.max(1, daysTo(t, next.date));
    const billsList = [...ev.filter((e) => e.kind !== 'salary' && e.amount < 0 && e.date <= next.date && evScope(e) !== 'personal'), ...manualLoanBills(next.date)]
      .sort((a, b) => a.date.localeCompare(b.date));
    const bills = round(-sum(billsList, (e) => e.amount));
    const cash = store.potBalance();
    const mk = monthKey();
    // карманные: сколько каждый ещё потратит в этом месяце (до лимита), они тоже из этих денег
    const pockets = round(sum(store.shared().people, (p) => {
      const ps = store.pocketState(p.id, mk);
      return Math.max(0, ps.limit > 0 ? ps.limit - ps.spent : ps.canSpend);
    }));
    const free = round(cash - bills - pockets);
    const perDay = round(free / days);
    const usual = sharedPerDay();
    const lasts = usual > 0 ? Math.floor(Math.max(0, free) / usual) : Infinity;
    return {
      next, days, cash, bills, billsList, pockets, free, perDay, usual,
      ok: free >= 0 && perDay >= usual, runsOut: free < 0 ? t : lasts < days ? addDays(t, lasts) : null,
    };
  });
}

/** Денег до зарплаты намного больше обычного (втрое и больше) — «в день» тогда бессмысленно большое, показываем сумму и запас. */
export const plenty = (u) => u && u.usual > 0 && u.free > 0 && u.perDay > u.usual * 3;

// ---------- Бюджет месяца ----------

/** Первая зарплата месяца по расписанию (выходной — пятница перед числом): кто и когда. */
export function firstPayday(mk) {
  const y = Number(mk.slice(0, 4)), mo = Number(mk.slice(5, 7)) - 1;
  return store.shared().paydays.map((w) => ({ date: store.payWindow(w, y, mo).date, person: w.person }))
    .filter((x) => x.date.startsWith(mk)).sort((a, b) => a.date.localeCompare(b.date))[0] || null;
}

/** Платёж не из карманных и не досрочный по долгу: обязательный или общий. */
const commonSpend = (x) => x.type === 'expense' && store.scopeOf(x) !== 'personal' && !(x.loanId && !x.recurringId);
/** Будущий обязательный или общий платёж (не зарплата и не из карманных). */
export const isCommonBill = (e) => e.kind !== 'salary' && e.amount < 0 && evScope(e) !== 'personal';
const commonBill = isCommonBill;

/** Бюджет текущего месяца: доход (пришло и ещё придёт) и куда он должен уйти — план, факт, остаток по строкам.
 *  «Не распределено» стремится к нулю: каждому злотому — своя работа. */
export function monthBudget() {
  return store.cached('monthBudget:' + today(), () => {
    const mk = monthKey();
    const s = store.shared();
    const st = pathState();
    const endM = `${mk}-${String(daysInMonth(mk)).padStart(2, '0')}`;
    const ev = upcomingEvents(40).filter((e) => e.date <= endM);
    const fact = { income: 0, fixed: 0, debts: 0, shared: 0, pocket: 0, save: 0 };
    for (const x of store.txInMonth(mk)) {
      if (x.type === 'income') continue; // доход — ниже: по месяцу, на который эти деньги
      if (x.type === 'goal') { if (x.wishId) fact.pocket += x.amount; else fact.save += x.amount; continue; }
      if (x.type !== 'expense') continue;
      const sc = store.scopeOf(x);
      if (x.loanId) fact[x.recurringId ? 'fixed' : 'debts'] += x.amount;
      else if (sc === 'fixed' || (x.recurringId && sc !== 'personal')) fact.fixed += x.amount;
      else if (sc === 'personal') fact.pocket += x.amount;
      else fact.shared += x.amount;
    }
    // Доход — деньги на этот месяц: зарплата за 30-е прошлого месяца (даже пришедшая 1-го) — сюда,
    // а зарплата 30-го этого месяца — уже на следующий, она в его бюджете.
    const auto = Object.fromEntries(s.people.map((p) => [p.id, incomeAuto(p.id)]));
    const got = incomeFor(mk);
    fact.income = sum(got, (x) => x.amount);
    for (const k of Object.keys(fact)) fact[k] = round(fact[k]);
    const received = s.people.map((p) => { const xs = got.filter((x) => x.person === p.id); return { person: p.id, amount: round(sum(xs, (x) => x.amount)), count: xs.length }; }).filter((r) => r.amount > 0);
    const evSal = upcomingEvents(45).filter((e) => e.kind === 'salary' && !auto[e.person]);
    const salaries = evSal.filter((e) => (e.forMonth || e.date.slice(0, 7)) === mk);
    // у кого доход из нескольких источников — сколько обычно приходит в месяц (по истории) минус уже пришедшее
    const byHistory = s.people.filter((p) => auto[p.id]).map((p) => { const h = incomeStats(p.id); return { person: p.id, plan: h.plan, got: h.got, left: h.left, n: h.n, rough: h.rough }; });
    const incomeAhead = round(sum(salaries, (e) => e.amount) + sum(byHistory, (h) => h.left));
    // деньги на следующий месяц: зарплата 30-го (уже пришла или ещё придёт в этом месяце)
    const forNext = [
      ...store.txInMonth(mk).filter((x) => x.type === 'income' && store.incomeMonth(x) > mk).map((x) => ({ person: x.person, date: x.date, amount: x.amount, got: true })),
      ...evSal.filter((e) => e.forMonth > mk && e.payday <= endM).map((e) => ({ person: e.person, date: e.payday, amount: e.amount, got: false })),
    ];
    const fixedAhead = round(-sum(ev.filter((e) => e.kind !== 'salary' && e.amount < 0 && evScope(e) !== 'personal'), (e) => e.amount));
    const debtsLeft = st.debts.open ? sum(debtDue(st), (x) => x.amount) : 0;

    // Запас и цели: конверты и цели со сроком — по их плану, подушка — по шагу пути
    const cs = st.cushion;
    const cushionIn = cs.goal ? plan.depositedIn(cs.goal.id, mk) : 0;
    const cushionPlan = st.current === 'buffer' ? cushionIn + Math.max(0, st.buffer - cs.saved)
      : st.current === 'cushion' ? Math.max(cushionIn, s.debtExtra || roundUp10(incomePerMonth() * 0.1)) : cushionIn;
    const goalsPlan = sum(store.goals().filter((g) => !g.done && plan.goalKind(g) !== 'cushion'), (g) => { const gp = plan.goalPlan(g); return gp.due ? (gp.thisMonth || 0) + gp.needNow : 0; });

    const lines = [
      { key: 'fixed', icon: '📌', label: 'Обязательные платежи', hint: 'аренда, связь, кредиты', plan: round(fact.fixed + fixedAhead), fact: fact.fixed, action: 'go', to: 'money/fixed' },
      ...(st.debts.open || fact.debts ? [{ key: 'debts', icon: '⛓️', label: 'Долги сверх платежей', hint: s.debtExtra ? 'по плану погашения' : 'сумма не задана', plan: round(fact.debts + debtsLeft), fact: fact.debts, action: 'go', to: 'money/debts' }] : []),
      { key: 'shared', icon: '🫙', label: 'Общие траты', hint: s.sharedLimit ? 'лимит на месяц' : 'как обычно, по прошлым месяцам', plan: s.sharedLimit || sharedPerMonth(), fact: fact.shared, estimate: !s.sharedLimit, action: 'sharedLimit' },
      { key: 'pocket', icon: '🎈', label: 'Карманные', hint: 'лимиты обоих', plan: round(sum(s.people, (p) => store.pocketLimit(p.id))), fact: fact.pocket, action: 'go', to: 'settings/money' },
      { key: 'save', icon: '🛟', label: 'Запас и цели', hint: 'подушка, копилки, цели', plan: round(cushionPlan + goalsPlan), fact: fact.save, action: 'go', to: 'money/path' },
    ].map((l) => ({ ...l, left: round(l.plan - l.fact) }));
    // Дни от 1-го числа до первой зарплаты месяц живёт на деньги прошлого месяца, а зарплаты в конце месяца —
    // это деньги и на начало следующего. Поэтому: в доход — «с прошлого месяца» на свои первые дни,
    // в расходы — «начало следующего месяца» до его первой зарплаты.
    const t = today();
    const sharedDaily = (s.sharedLimit || sharedPerMonth()) / daysInMonth(mk);
    let carried = null, reserve = null;
    const fp = firstPayday(mk), start = `${mk}-01`;
    // Зарплата в конце месяца уже кормит следующий месяц — тогда ни «с прошлого месяца», ни запаса на начало следующего не нужно
    const feedsNext = (m) => s.paydays.some((w) => store.payWindow(w, Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1).forMonth > m);
    if (fp && fp.date > start && !feedsNext(shiftMonth(mk, -1))) {
      let amount = sum(store.txInMonth(mk).filter((x) => commonSpend(x) && x.date < fp.date && x.date <= t), (x) => x.amount);
      if (t < fp.date) amount += -sum(ev.filter((e) => commonBill(e) && e.date < fp.date), (e) => e.amount) + sharedDaily * daysTo(t, fp.date);
      carried = { amount: round(amount), from: start, to: addDays(fp.date, -1), person: fp.person };
    }
    const nextMk = shiftMonth(mk, 1), fpNext = firstPayday(nextMk), nextStart = `${nextMk}-01`;
    if (fpNext && fpNext.date > nextStart && !feedsNext(mk)) {
      const days = daysTo(nextStart, fpNext.date);
      const bills = -sum(upcomingEvents(75).filter((e) => commonBill(e) && e.date >= nextStart && e.date < fpNext.date), (e) => e.amount);
      reserve = { amount: round(bills + sharedDaily * days), bills: round(bills), days, from: nextStart, to: addDays(fpNext.date, -1), payday: fpNext.date, person: fpNext.person };
    }
    if (reserve) lines.push({ key: 'next', icon: '🗓️', label: `Начало ${MONTH_GEN[mi(nextMk)]}`, hint: `${reserve.days} ${plural(reserve.days, 'день', 'дня', 'дней')} до первой зарплаты, ${Number(reserve.payday.slice(8))}-го`, plan: reserve.amount, fact: 0, left: reserve.amount, keep: true, action: 'go', to: 'settings/money' });
    const income = { fact: fact.income, ahead: incomeAhead, carried, reserve, plan: round(fact.income + incomeAhead + (carried?.amount || 0)), salaries, unknown: salaries.filter((e) => e.unknown), received, byHistory, forNext };
    const planned = round(sum(lines, (l) => Math.max(l.plan, l.fact)));
    return { mk, income, lines, planned, unassigned: round(income.plan - planned), noRecurring: !store.recurring().some((r) => r.active && r.type === 'expense' && !r.loanId) };
  });
}

/** Для экрана долгов: сколько в месяц уходит из-за долга (аренда, пока не сделан ремонт). */
export const debtLeak = (l) => { const r = debtStops(l); return r ? perMonth(r) : Number(l.frees) || 0; };

// ---------- Сегодня на общее ----------

/** Сколько можно потратить на общее сегодня: свободные до зарплаты деньги (после платежей и карманных) поровну на каждый день.
 *  Потратили меньше — завтрашний лимит вырастет, больше — уменьшится. */
export function todayAllowance() {
  const u = untilPayday();
  if (!u) return null;
  const t = today();
  const spent = round(sum(store.txInMonth(monthKey()).filter((x) => sharedFlex(x) && x.date === t), (x) => x.amount));
  const pool = u.free + spent; // утром, до сегодняшних трат
  const limit = round(Math.max(0, pool / u.days));
  return { limit, spent, left: round(limit - spent), days: u.days, next: u.next, short: pool < 0 ? round(-pool) : 0 };
}

// ---------- Закрытие месяца ----------

/** Куда отнести трату в бюджете месяца: обязательные, долги, общие, карманные, запас. */
function spendKind(x) {
  if (x.type === 'goal') return x.wishId ? 'pocket' : 'save';
  if (x.type !== 'expense') return null;
  const sc = store.scopeOf(x);
  if (x.loanId) return x.recurringId ? 'fixed' : 'debts';
  if (sc === 'fixed' || (x.recurringId && sc !== 'personal')) return 'fixed';
  return sc === 'personal' ? 'pocket' : 'shared';
}

/** Итоги месяца: сколько было на него, куда ушло и сколько осталось — и сколько из остатка можно направить сейчас,
 *  не задев платежи и общие траты до зарплаты. */
export function monthClose(mk = shiftMonth(monthKey(), -1)) {
  const income = round(sum(incomeFor(mk), (x) => x.amount));
  const spent = { fixed: 0, debts: 0, shared: 0, pocket: 0, save: 0 };
  for (const x of store.txInMonth(mk)) { const k = spendKind(x); if (k) spent[k] += x.amount; }
  for (const k of Object.keys(spent)) spent[k] = round(spent[k]);
  const out = round(spent.fixed + spent.debts + spent.shared + spent.pocket + spent.save);
  const left = round(income - out);
  const u = untilPayday();
  const safe = u ? Math.max(0, Math.floor((u.free - sharedPerDay() * u.days) / 10) * 10) : 0;
  const move = Math.max(0, Math.min(Math.floor(left / 10) * 10, safe));
  // месяц, в котором учёт только начался: траты записаны не все — «остаток» был бы выдуманным
  const partial = mk < firstFullMonth();
  return { mk, income, spent, out, left, safe, move, partial, closed: store.get('shared', 'close_' + mk) };
}

// ---------- Что если ----------

/** Сейчас: сколько на долги сверх платежей, на общее, карманные, доход и обязательные в месяц. */
export function whatIfBase() {
  const s = store.shared();
  const usual = sharedPerMonth();
  // доход каждого: по истории, а у кого её ещё нет — суммы зарплат из настроек
  const plans = s.people.map((p) => { const h = incomeStats(p.id); return h.n ? h.plan : sum(s.paydays.filter((w) => w.person === p.id), (w) => nextWindow(w)?.amount || 0); });
  const income = plans.some((x) => x > 0) ? round(sum(plans)) : incomePerMonth();
  const fixed = round(sum(store.recurring().filter((r) => r.active && r.type === 'expense'), (r) => {
    const scope = r.loanId ? 'fixed' : r.scope || store.get('categories', r.categoryId)?.scope || 'personal';
    return scope === 'personal' ? 0 : perMonth(r);
  }));
  return {
    extra: s.debtExtra || 0, shared: s.sharedLimit || Math.round(usual / 50) * 50, usual,
    pockets: Object.fromEntries(s.people.map((p) => [p.id, store.pocketLimit(p.id)])), income, fixed, hasDebts: activeDebts().length > 0,
  };
}

/** Что будет, если отдавать на долги, тратить на общее и на карманные столько: когда без долгов, сколько свободно в месяц, когда подушка. */
export function whatIf(v) {
  const b = whatIfBase();
  const dp = debtPlan({ extra: v.extra });
  const cur = debtPlan();
  const pockets = sum(Object.values(v.pockets || {}));
  const free = round(b.income - b.fixed - (b.hasDebts ? v.extra : 0) - v.shared - pockets);
  const cs = plan.cushionState();
  const need = round(Math.max(0, cs.target3 - cs.saved));
  return {
    ...b, pockets, free,
    debtEnd: dp.end, debtMonths: dp.months, interest: dp.interest, curEnd: cur.end, curMonths: cur.months, curInterest: cur.interest,
    cushionNeed: need, cushionMonths: need > 0 && free > 0 ? Math.ceil(need / free) : need > 0 ? null : 0,
  };
}
