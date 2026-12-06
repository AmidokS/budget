// Экраны «4 шага» (#/money/path), «Долги» (#/money/debts), «Бюджет месяца» (#/money/budget)
// и их карточки на главной. Расчёты — в debts.js и path.js, здесь только отображение.

import * as store from './store.js';
import { ui, icon } from './ui.js';
import { card, bar, heroNum, empty, moneyTabs } from './view-kit.js';
import { lineChart } from './charts.js';
import { debts, debtPlan, debtTotals, compareStrategies, debtIcon, debtFrees, payFromOf } from './debts.js';
import { fixedReview, freqText } from './flow.js';
import { subscriptionsCard } from './views-more.js';
import { pathState, pathNow, paybackWeeks, monthWhen, monthIn, monthUntil, monthFrom, monthName, monthGen, untilPayday, monthBudget, debtLeak, plenty } from './path.js';
import { esc, money, plural, shortDate, monthShort, shiftMonth } from './utils.js';

const short = (n) => money(n, { compact: true });
/** «1–9 декабря» или «30 декабря – 2 января». */
const dayRange = (a, b) => (a === b ? shortDate(a) : a.slice(0, 7) === b.slice(0, 7) ? `${Number(a.slice(8))}–${shortDate(b)}` : `${shortDate(a)} – ${shortDate(b)}`);
const actionAttrs = (a) => `data-action="${a.action}"${a.id ? ` data-id="${esc(a.id)}"` : ''}${a.to ? ` data-to="${esc(a.to)}"` : ''}`;
const nowBlock = (now) => `<div class="path-now"><div class="t"><b>${esc(now.text)}</b>${now.sub ? `<small>${esc(now.sub)}</small>` : ''}</div>
  ${now.btn ? `<button class="btn ${now.done ? 'ghost' : 'primary'} sm" ${actionAttrs(now)}>${esc(now.btn)}</button>` : ''}</div>`;

// ---------- Долги ----------

/** Строка долга (для «Денег» и главной). */
export function debtRow(l, { n = 0, end = null, arrows = null } = {}) {
  const st = store.loanState(l);
  const wk = !st.done && paybackWeeks(l);
  const leakPM = debtLeak(l);
  const parts = st.done ? [`закрыт${l.closedAt ? ` ${shortDate(l.closedAt)}` : ''} 🎉`] : [
    payFromOf(l) ? `⏳ отдавать ${monthFrom(l.payFrom)}` : '',
    wk ? `⚡ окупится за ${wk} нед.` : '',
    l.monthly > 0 ? `${short(l.monthly)}/мес${st.next ? ` · ${shortDate(st.next)}` : ''}` : '',
    leakPM > 0 && !wk ? `освободит ${short(debtFrees(l))}/мес` : '',
    l.rate > 0 ? `${String(l.rate).replace('.', ',')}%` : '',
    end ? monthUntil(end) : '',
  ].filter(Boolean);
  const main = `<span class="em sm">${debtIcon(l)}</span>
    <span class="t"><b>${n ? `${n}. ` : ''}${esc(l.name)}</b><small>${esc(parts.join(' · ') || 'без обязательного платежа')}</small></span>
    <span class="v num">${short(st.left)}<small>${st.done ? 'отдали' : 'осталось'}</small></span>`;
  if (!arrows) return `<button class="item" data-action="editLoan" data-id="${l.id}">${main}</button>`;
  return `<div class="item debt-row"><button class="plain row gap grow" data-action="editLoan" data-id="${l.id}">${main}</button>
    <span class="debt-arrows"><button class="icon-btn" data-action="debtMove" data-id="${l.id}" data-d="-1" ${arrows.first ? 'disabled' : ''} aria-label="Раньше">↑</button>
    <button class="icon-btn" data-action="debtMove" data-id="${l.id}" data-d="1" ${arrows.last ? 'disabled' : ''} aria-label="Позже">↓</button></span></div>`;
}

export function debtsView() {
  const s = store.shared();
  const all = debts();
  const open = all.filter((l) => !store.loanState(l).done);
  const closed = all.filter((l) => store.loanState(l).done);
  const dt = debtTotals();
  const dp = debtPlan();
  const manual = s.debtStrategy === 'manual';
  const ends = new Map(dp.debts.map((d) => [d.id, d.end]));
  const queue = dp.targets.map((id) => open.find((l) => l.id === id)).filter(Boolean);
  const strategies = open.length ? compareStrategies() : [];
  const best = strategies.filter((x) => x.plan.end).sort((a, b) => a.plan.months - b.plan.months || a.plan.interest - b.plan.interest)[0];
  const cur = strategies.find((x) => x.v === s.debtStrategy);
  // способ выбирают один раз — сравнение всех трёх раскрывается по «Сравнить»
  const showStrats = ui.debtStrats || !cur;

  if (!all.length) {
    return `<div class="view">${moneyTabs('money/debts')}
      <div class="pay-block"><b>Запишите все долги — даже неудобные</b>
        <span class="small dim">Банк, карта, рассрочка, деньги родным, неоплаченный ремонт. Когда всё перед глазами, появляется план и дата, когда вы будете свободны.</span>
        <button class="btn primary" data-action="newLoan">+ Добавить долг</button></div></div>`;
  }
  return `<div class="view">
    ${moneyTabs('money/debts')}
    <div class="hero">
      <div class="hero-lbl">${open.length ? 'Осталось отдать' : 'Все долги закрыты 🎉'}</div>
      ${heroNum(dt.left)}
      <div class="hero-sub">отдали ${short(dt.paid)} из ${short(dt.total)}${open.length ? ` · ${open.length} ${plural(open.length, 'долг', 'долга', 'долгов')}` : ''}</div>
      ${dt.total > 0 ? bar(dt.paid, dt.total, { warnAt: 2 }) : ''}
      ${open.length ? `<div class="debt-free ${dp.end ? '' : 'warn-t'}">${dp.end ? `🏁 Без долгов — <b>${monthWhen(dp.end)}</b>` : s.debtExtra ? 'С такой суммой в месяц из долгов не выбраться' : 'Укажите сумму в месяц — покажу дату свободы'}</div>` : ''}
    </div>
    ${open.length ? card('В месяц на долги', '', `<button class="plain row between full" data-action="debtExtra" style="padding:2px 0 6px">
        <span class="small muted" style="text-align:left">сверх обязательных платежей</span>
        <b class="mid-num ${s.debtExtra ? '' : 'warn-t'}">${s.debtExtra ? short(s.debtExtra) : 'указать'}</b></button>`) : ''}
    ${open.length > 1 ? card('Как гасить', `<button class="link" data-action="debtStrats">${showStrats ? 'Свернуть' : 'Сравнить'}</button>`, `<div class="strats">${(showStrats ? strategies : strategies.filter((x) => x.v === cur.v)).map((x) => `
      <button class="strat ${x.v === s.debtStrategy ? 'on' : ''}" data-action="debtStrategy" data-v="${x.v}">
        <span class="em sm">${x.icon}</span>
        <span class="t"><b>${x.label}</b><small>${esc(x.help)}</small></span>
        <span class="v num">${x.plan.end ? `${monthShort(x.plan.end)} ${x.plan.end.slice(0, 4)}` : '—'}<small>${x.plan.end ? `${x.plan.months} мес.` : ''}${x.plan.interest > 1 ? ` · +${short(x.plan.interest)}` : ''}</small></span>
      </button>`).join('')}</div>
      ${best && cur && best.v !== cur.v && (!cur.plan.end || best.plan.months < cur.plan.months) ? `<p class="hint">💡 «${best.label}» — ${cur.plan.end ? `на ${cur.plan.months - best.plan.months} мес. быстрее` : 'единственный способ успеть с этой суммой'}.</p>` : ''}
      ${showStrats && strategies.some((x) => x.plan.interest > 1) ? '<p class="hint">Справа — когда будете свободны и сколько уйдёт на проценты.</p>' : ''}`) : ''}
    ${open.length ? card(`Очередь${manual ? ' · свой порядок' : ''}`, '<button class="link" data-action="newLoan">+ Добавить</button>',
      queue.map((l, i) => debtRow(l, { n: i + 1, end: ends.get(l.id), arrows: manual ? { first: i === 0, last: i === queue.length - 1 } : null })).join(''), { tight: true }) : ''}
    ${dp.end && dp.series.length > 2 ? card('Как будет таять долг', '', `<div class="hero-chart">${lineChart(dp.series.slice(1).map((v, i) => ({ date: `${shiftKey(i)}-01`, value: v })), { height: 90, label: (pt) => monthShort(pt.date.slice(0, 7)), tip: (pt) => `конец месяца, ${monthWhen(pt.date.slice(0, 7))}: ${pt.value > 0 ? `осталось ${short(pt.value)}` : 'долгов нет 🎉'}` })}</div>`) : ''}
    ${closed.length ? card('Закрыты 🎉', open.length ? '' : '<button class="link" data-action="newLoan">+ Добавить</button>', closed.map((l) => debtRow(l)).join(''), { tight: true }) : ''}
    ${open.length ? '<p class="hint center">Каждый закрытый долг освобождает свой платёж — план сразу направляет эти деньги на следующий.</p>' : ''}
  </div>`;
}

/** Месяц i-й точки графика: 0 — текущий месяц, дальше — по месяцу. */
function shiftKey(i) {
  const d = new Date();
  const x = new Date(d.getFullYear(), d.getMonth() + i, 1);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`;
}

// ---------- 4 шага ----------

function stepProgress(x, st) {
  switch (x.key) {
    case 'buffer': return x.done ? `есть ${short(st.cushion.saved)} ✓` : `${short(x.have)} из ${short(x.target)}`;
    case 'debts': return st.debts.all ? (x.done ? 'все долги закрыты ✓' : `отдали ${short(x.have)} из ${short(x.target)} · осталось ${short(x.left)}${st.plan.end ? ` · свободны ${monthIn(st.plan.end)}` : ''}`) : 'долгов нет — или их ещё не записали';
    case 'cushion': return x.target > 0 ? `${short(st.cushion.saved)} из ${short(x.target)}${x.done ? ' ✓' : ''}` : 'посчитаю по обязательным тратам';
    default: return st.goals.length ? `${st.goals.length} ${plural(st.goals.length, 'цель', 'цели', 'целей')} · ${short(x.have)} из ${short(x.target)}` : 'целей пока нет';
  }
}

const STEP_LINKS = {
  buffer: (st) => `<button class="link small" data-action="starterBuffer">Первый шаг подушки: ${short(st.buffer)}</button>`,
  debts: () => '<button class="link small" data-action="go" data-to="money/debts">Все долги и план</button>',
  cushion: () => '',
  goals: () => '<button class="link small" data-action="newGoal">+ Цель</button>',
};

export function pathView() {
  const st = pathState();
  const now = pathNow(st);
  const idx = st.steps.findIndex((x) => x.key === st.current);
  return `<div class="view">
    ${moneyTabs('money/path')}
    <p class="lead">Четыре шага от жизни в долг к спокойствию. Идите по порядку — на каждом шаге приложение подскажет, сколько и куда.</p>
    ${st.steps.map((x, i) => {
      const cls = x.key === st.current ? 'cur' : x.done ? 'done' : i > idx ? 'later' : '';
      return `<section class="card path-step ${cls}">
        <div class="row gap"><span class="path-num">${x.done && x.key !== st.current ? '✓' : x.n}</span>
          <div class="grow" style="min-width:0"><b>${x.icon} ${x.title}</b><small>${esc(stepProgress(x, st))}</small></div></div>
        ${x.target > 0 && x.key !== 'goals' ? bar(x.have, x.target, { warnAt: 2, thin: true }) : ''}
        ${x.key === st.current ? `<p class="small muted">${esc(x.why)}</p>
          ${x.key === 'debts' && st.quickFirst && !st.steps[0].done ? `<p class="small warn-t">⚡ «${esc(st.quickFirst.name)}» выгоднее закрыть даже раньше запаса: окупится за ${paybackWeeks(store.get('loans', st.quickFirst.id)) || '?'} нед.</p>` : ''}
          ${nowBlock(now)}` : ''}
        ${STEP_LINKS[x.key](st) ? `<div class="row gap">${STEP_LINKS[x.key](st)}</div>` : ''}
      </section>`;
    }).join('')}
    ${store.loans().some((l) => !store.loanState(l).done) ? '<p class="hint center">Пока гасите долги, подушку сверх первого шага не пополняем: проценты и аренда съедают больше, чем принесла бы копилка.</p>' : ''}
  </div>`;
}

/** Компактная карточка на главной: какой сейчас шаг и что сделать. */
export function pathCard() {
  const st = pathState();
  const x = st.step;
  const now = pathNow(st);
  return `<section class="card path-mini">
    <div class="card-head"><h4>🧭 4 шага · сейчас шаг ${x.n}</h4><button class="link" data-action="go" data-to="money/path">Все шаги</button></div>
    <div class="small muted">${x.icon} ${x.title}${x.target > 0 && x.key !== 'goals' ? ` · ${esc(stepProgress(x, st))}` : ''}</div>
    ${x.target > 0 && x.key !== 'goals' ? bar(x.have, x.target, { warnAt: 2, thin: true }) : ''}
    ${nowBlock(now)}
  </section>`;
}

// ---------- До зарплаты и бюджет месяца ----------

/** Хватит ли до зарплаты — одной строкой (бюджет месяца и главная «Общее»). */
export function paydayVerdict(u) {
  if (u.free < 0) return `<span class="neg">Не хватает ${short(-u.free)} даже на обязательное — отложите необязательное до зарплаты</span>`;
  if (u.usual <= 0) return '<span class="dim">Посчитаю, сколько обычно уходит, когда будет больше записей</span>';
  if (u.ok) return `<span class="pos">✅ Хватит: на общее обычно уходит ≈ ${short(u.usual)} в день</span>`;
  return `<span class="warn-t">⚠️ На общее обычно уходит ≈ ${short(u.usual)} в день — так деньги кончатся ${u.runsOut ? shortDate(u.runsOut) : 'раньше'}. Держитесь ${short(Math.max(0, u.perDay))} в день</span>`;
}

/** Обязательные платежи: сколько в месяц и в год, доля от дохода, что освободится после долгов, подписки. */
export function fixedView() {
  const f = fixedReview();
  const pctOf = (x) => Math.round(x * 100);
  const row = (i) => `<button class="item" data-action="editRec" data-id="${esc(i.r.id)}">
      <span class="em sm">${esc(i.icon)}</span>
      <span class="t"><b>${esc(store.recName(i.r))}</b><small>${freqText(i.r)} · по ${short(i.r.amount)}</small><small><b>${short(i.py)} в год</b></small>
        ${f.total && !i.personal ? bar(i.pm, f.total, { thin: true }) : ''}</span>
      <span class="v num">${short(i.pm)}<small>в месяц</small></span></button>`;
  if (!f.items.length) {
    return `<div class="view">${moneyTabs('money/fixed')}
      ${empty('📌', 'Пока нет регулярных платежей', 'Добавьте аренду (в том числе машины — раз в 2 недели), связь, интернет, подписки и платежи по кредитам — и здесь будет видно, сколько они съедают в месяц и в год.')}
      ${subscriptionsCard()}
      <button class="btn primary full" data-action="newRec">${icon('plus')} Добавить платёж</button>
      ${store.recurring().length ? '<button class="btn ghost full" data-action="go" data-to="settings/recurring">Все регулярные, и доходы</button>' : ''}</div>`;
  }
  const over = f.share != null && f.share > 0.5;
  return `<div class="view">
    ${moneyTabs('money/fixed')}
    <div class="hero">
      <div class="hero-lbl">Обязательные в среднем в месяц</div>
      ${heroNum(f.total)}
      <div class="hero-sub">${short(f.perYear)} в год${f.share != null ? ` · <b>${pctOf(f.share)}%</b> дохода (≈ ${short(f.income)})` : ''}</div>
      ${f.share != null ? `${bar(f.total, f.income)}<div class="small ${over ? 'warn-text' : 'pos'}" style="margin-top:8px">${over
        ? '⚠️ Больше половины дохода: на жизнь остаётся мало — отсюда «не хватает до зарплаты».'
        : '✅ В пределах нормы: ориентир — не больше половины дохода.'}</div>` : ''}
    </div>
    ${f.ending.length ? card('Освободится', `<span class="small dim">+${short(f.frees)} в месяц</span>`, `
      ${f.ending.map((i) => `<div class="item"><span class="em sm">${esc(i.icon)}</span>
        <span class="t"><b>${esc(store.recName(i.r))}</b><small>${i.ends.month ? monthFrom(i.ends.month) : 'когда закроете долг'} · ${esc(i.ends.why)}</small></span>
        <span class="v num pos">+${short(i.pm)}<small>в месяц</small></span></div>`).join('')}
      <p class="small dim" style="padding:4px 0 6px">Без них обязательные — <b>${short(f.after)}</b> в месяц${f.afterShare != null ? ` (${pctOf(f.afterShare)}% дохода)` : ''}. Освободившееся — на следующий долг, потом в подушку.</p>`) : ''}
    ${card('Все обязательные', `<span class="small dim">по размеру</span>`, f.common.map(row).join(''), { tight: true })}
    ${f.top ? `<p class="hint">💡 Самая тяжёлая статья — <b>${esc(store.recName(f.top.r))}</b>: ${short(f.top.py)} в год. Если её получится уменьшить хотя бы на 10% — это ${short(f.top.py * 0.1)} в год. Тарифы связи и интернета, страховки и подписки стоит пересматривать раз в год.</p>` : ''}
    ${f.personal.length ? card('Личные — из карманных', `<span class="small dim">${short(f.personalTotal)} в месяц</span>`, f.personal.map(row).join(''), { tight: true }) : ''}
    ${subscriptionsCard()}
    <div class="row gap"><button class="btn ghost grow" data-action="newRec">${icon('plus')} Платёж</button><button class="btn ghost grow" data-action="go" data-to="settings/recurring">Все регулярные, и доходы</button></div>
  </div>`;
}

export function budgetView() {
  const b = monthBudget();
  const u = untilPayday();
  const s = store.shared();
  return `<div class="view">
    ${moneyTabs('money/budget')}
    ${u ? `<div class="hero">
      <div class="hero-lbl">До зарплаты ${u.days} ${plural(u.days, 'день', 'дня', 'дней')} · ${esc(u.next.label.replace(/^Зарплата · /, ''))}, ${shortDate(u.next.date)}</div>
      ${plenty(u) ? `${heroNum(u.free)}
      <div class="hero-sub">свободно до зарплаты — с большим запасом (на общее обычно уходит ≈ ${short(u.usual)} в день)</div>`
      : `${heroNum(Math.max(0, u.perDay), u.free < 0 ? 'neg' : '')}
      <div class="hero-sub">в день на общие траты · свободно до зарплаты ${short(u.free)}</div>`}
      ${plenty(u) ? '' : `<div class="small" style="margin-top:6px">${paydayVerdict(u)}</div>`}
      <div class="bud-calc small dim">${short(u.cash)} на счетах − ${short(u.bills)} платежи до зарплаты − ${short(u.pockets)} карманные = <b>${short(u.free)}</b></div>
    </div>` : `<div class="pay-block"><b>Когда зарплата?</b><span class="small dim">Дни зарплат не заданы — «до зарплаты» пока не считается.</span></div>`}
    ${card(`Доход на ${monthName(b.mk)}`, '<button class="link small" data-action="go" data-to="money/income">Разбор доходов</button>', `<div class="row between"><span class="small muted">пришло ${short(b.income.fact)}${b.income.ahead ? ` · ещё ожидается ≈ ${short(b.income.ahead)}` : ''}</span><b class="mid-num">${short(b.income.plan)}</b></div>
      ${b.income.received.map((r) => `<div class="row between small bud-inc"><span class="muted">${esc(store.personName(r.person))} — пришло${r.count > 1 ? ` (${r.count} ${plural(r.count, 'поступление', 'поступления', 'поступлений')})` : ''}</span><span class="pos">✓ ${short(r.amount)}</span></div>`).join('')}
      ${b.income.carried ? `<div class="row between small bud-inc"><span class="muted">С прошлого месяца — на ${dayRange(b.income.carried.from, b.income.carried.to)}, до первой зарплаты</span><span>≈ ${short(b.income.carried.amount)}</span></div>` : ''}
      ${b.income.byHistory.map((h) => `<div class="row between small bud-inc"><span class="muted">${esc(store.personName(h.person))} — ${h.got ? 'ещё ожидается' : 'по истории доходов'} (обычно ≈ ${short(h.plan)} в месяц)</span>${h.n ? `<span>≈ ${short(h.left)}</span>` : '<button class="link small" data-action="go" data-to="money/income">мало данных</button>'}</div>`).join('')}
      ${b.income.salaries.map((e) => `<div class="row between small bud-inc"><span class="muted">${esc(e.label.replace(/^Зарплата · /, ''))}, ${shortDate(e.date)}</span>${e.unknown
        ? '<span class="dim">сумма неизвестна</span>'
        : `<span>${e.estimate ? '≈ ' : ''}${short(e.amount)}</span>`}</div>`).join('')}
      ${b.income.forNext.length ? (() => {
        const f = b.income.forNext, nx = shiftMonth(b.mk, 1);
        const one = f.length === 1;
        const what = one ? `Зарплата ${shortDate(f[0].date)} (${esc(store.personName(f[0].person))}, ${f[0].got ? '' : '≈ '}${short(f[0].amount)})`
          : `Зарплаты в конце месяца (${f.map((x) => `${esc(store.personName(x.person))}, ${shortDate(x.date)} ${x.got ? '' : '≈ '}${short(x.amount)}`).join('; ')})`;
        return `<p class="small dim" style="margin-top:8px">🗓️ ${what} — это деньги на ${monthName(nx)}, ${one ? 'она посчитана' : 'они посчитаны'} в бюджете ${monthGen(nx)}.</p>`;
      })() : ''}
      ${b.income.unknown.length ? `<p class="small warn-text">${[...new Set(b.income.unknown.map((e) => store.personName(e.person)))].map(esc).join(', ')}: сумма зарплаты неизвестна, поэтому в доход она не попала. Укажите в настройках, сколько обычно приходит, — и бюджет посчитается честно.</p>` : ''}`)}
    ${card('Куда должен уйти', '', b.lines.map((l) => `
      <button class="item bud-line" ${actionAttrs(l)}>
        <span class="em sm">${l.icon}</span>
        <span class="t"><b>${l.label}</b>${l.keep ? '' : bar(l.fact, l.plan || 1, { thin: true })}<small>${esc(l.hint)}${l.keep ? '' : ` · ${short(l.fact)} из ${l.estimate ? '≈' : ''}${short(l.plan)}`}</small></span>
        <span class="v num ${l.left < 0 ? 'neg' : ''}">${l.left >= 0 ? short(l.left) : `−${short(-l.left)}`}<small>${l.keep ? 'оставить' : l.left >= 0 ? 'осталось' : 'сверх плана'}</small></span>
      </button>`).join(''), { tight: true })}
    ${b.unassigned > 1 ? `<div class="pay-block"><b>Не распределено из дохода ${monthGen(b.mk)}: ${short(b.unassigned)}</b>
        <span class="small dim">Это доход месяца минус план выше (а не деньги на счетах). Дайте этим злотым работу — на долги или в запас, иначе они «растворятся».</span>
        <div class="row gap">${debts().some((l) => !store.loanState(l).done) ? '<button class="btn primary sm grow" data-action="debtExtra">На долги</button>' : ''}</div></div>`
      : b.unassigned < -1 ? `<div class="pay-block warn"><b>План больше дохода на ${short(-b.unassigned)}</b>
        <span class="small dim">Так появляются новые долги. Урежьте общие траты или карманные — или отложите что-то до следующей зарплаты.</span>
        <div class="row gap"><button class="btn ghost sm grow" data-action="sharedLimit">Общие траты</button><button class="btn ghost sm grow" data-action="go" data-to="settings/money">Карманные</button></div></div>`
      : '<p class="hint center">✅ Каждый злотый распределён</p>'}
    ${b.noRecurring ? '<p class="hint">💡 Добавьте регулярные платежи — аренду (в том числе машины, раз в 2 недели), связь, подписки. Тогда бюджет и «до зарплаты» учтут их заранее. <button class="link small" data-action="go" data-to="money/fixed">Платежи</button></p>' : ''}
    ${s.sharedLimit ? '' : '<p class="hint">Общие траты пока считаются «как обычно» по прошлым месяцам. <button class="link small" data-action="sharedLimit">Задать свою сумму</button></p>'}
    ${card('', '', `<button class="item" data-action="go" data-to="settings/budgets"><span class="em sm">📏</span><span class="t"><b>Лимиты по категориям</b><small>${store.budgets().length ? `${store.budgets().length} шт.` : 'необязательно: предупредит, когда траты на категорию подходят к лимиту'}</small></span><span class="rc-go">›</span></button>`, { tight: true })}
  </div>`;
}
