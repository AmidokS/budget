// Главная: «Я» (карманные, наш путь, ближайшее, подсказки) и «Общее» (котёл, до зарплаты, долги, цели).

import * as store from './store.js';
import { ui } from './ui.js';
import { heroNum, bar, WEEKDAYS_SHORT, card, insightCard } from './view-kit.js';
import { upcomingEvents } from './extras.js';
import { insights } from './insights.js';
import { salaryPlanCard, salaryMovesCard, moneyDateCard, fairShareCard } from './plan-views.js';
import { recapCard, yearRecapCard } from './recap.js';
import { shopCard } from './shop.js';
import { houseCard } from './house-views.js';
import { esc, money, monthKey, shiftMonth, daysInMonth, shortDate, plural, parseDate, monthGen, today, addDays } from './utils.js';
import { goalRow } from './views-money.js';
import { pathCard, paydayVerdict, debtRow } from './path-views.js';
import { untilPayday } from './path.js';
import { todayCard, monthCloseCard } from './tools-views.js';
import { expectedForWindow } from './work.js';

// ---------- Главная ----------

export function homeView() {
  const meId = store.me();
  const scope = ui.homeScope || 'me';
  const seg = `<div class="seg" role="tablist" style="align-self:flex-start">
    <button data-action="homeScope" data-v="me" class="${scope === 'me' ? 'on' : ''}">Я</button>
    <button data-action="homeScope" data-v="common" class="${scope === 'common' ? 'on' : ''}">Общее</button>
  </div>`;
  return `<div class="view">${seg}${scope === 'me' ? homeMe(meId) : homeCommon()}</div>`;
}

function homeMe(meId) {
  const mk = monthKey();
  const ps = store.pocketState(meId, mk);
  const d = new Date();
  const daysLeft = daysInMonth(mk) - d.getDate() + 1;
  const pd = store.payday(meId);
  const pdSum = pd ? expectedForWindow(meId, pd.from) : null;
  const sm = store.smokeStats();
  // повод уже виден в ленте «Ближайшее» — подсказку о нём здесь не повторяем
  const ins = insights(meId).find((x) => !['🫙', '🏦', '🎁'].includes(x.icon)) || null;
  const myWallets = store.wallets().filter((w) => w.owner === meId);

  return `
    <div class="hero">
      <div class="hero-lbl">Мои карманные</div>
      ${heroNum(ps.balance, ps.balance < 0 ? 'neg' : '')}
      <div class="hero-sub">${ps.limit
        ? `потрачено ${money(ps.spent, { compact: true })} из лимита ${money(ps.limit, { compact: true })}${ps.canSpend > 0 ? ` · можно ещё ${money(ps.canSpend, { compact: true })} (≈ ${money(ps.canSpend / daysLeft, { compact: true })} в день)` : ''}`
        : `потрачено за месяц ${money(ps.spent, { compact: true })} · лимит не задан`}</div>
      ${ps.limit && ps.spent > ps.limit ? `<div class="small neg" style="margin-top:4px">лимит превышен на ${money(ps.spent - ps.limit, { compact: true })}</div>`
        : ps.balance <= 0 ? `<div class="small warn-t" style="margin-top:4px">${ps.balance < 0 ? `на карманных минус ${money(-ps.balance, { compact: true })} — ` : 'карманные пустые — '}пополните из котла</div>`
        : ps.limit && ps.blockedBy === 'balance' && ps.limitLeft > ps.balance ? `<div class="small dim" style="margin-top:4px">до лимита не хватает ${money(ps.limitLeft - ps.balance, { compact: true })} на карманных</div>` : ''}
      ${ps.limit ? bar(ps.spent, ps.limit) : ''}
    </div>
    <div class="chips scroll">
      <button class="chip ${ps.balance <= 0 ? 'warn' : ''}" data-action="pocketTopup"><span class="dot"></span>🎈 Пополнить из котла</button>
      ${shopCard() ? '' : '<button class="chip" data-action="go" data-to="shop">🏠 Покупки, меню, дела</button>'}
      ${pd?.now ? `<button class="chip warn" data-action="addSalary" data-amount="${pdSum ? pdSum.amount : ''}"><span class="dot"></span>Зарплата ожидается${pdSum ? ` · ≈ ${money(pdSum.amount, { compact: true })}` : ''} — пришла?</button>` : ''}
      <button class="chip" data-action="canBuy">🤔 Можно ли купить?</button>
      ${sm ? `<span class="chip">🚭 Без сигарет ${sm.days} ${plural(sm.days, 'день', 'дня', 'дней')} · +${money(sm.saved, { compact: true })}</span>` : `<button class="chip" data-action="go" data-to="settings">🚭 Счётчик «без сигарет»</button>`}
    </div>
    ${todayCard()}
    ${salaryPlanCard(meId)}
    ${salaryMovesCard()}
    ${monthCloseCard()}
    ${pathCard()}
    ${moneyDateCard()}
    ${yearRecapCard()}
    ${recapCard()}
    ${shopCard()}
    ${houseCard()}
    ${upcomingCard(meId)}
    ${insightCard(ins)}
    ${myWallets.length ? card('Мои деньги', `<button class="link" data-action="tab" data-tab="money">Все</button>`, myWallets.map((w) => `
      <button class="item" data-action="editWallet" data-id="${w.id}"><span class="em sm">${esc(w.icon)}</span><span class="t"><b>${esc(w.name)}</b>${w.kind === 'restricted' ? '<small>только покупки</small>' : ''}</span><span class="v num">${money(store.walletBalance(w.id))}</span></button>`).join(''), { tight: true }) : ''}`;
}

/** Лента «Ближайшее»: зарплаты, регулярные платежи, кредиты и поводы второго человека на 3 недели вперёд. */
function upcomingCard(meId) {
  const t = today();
  const end = addDays(t, 21);
  const ev = upcomingEvents(21).filter((e) => e.kind !== 'salary' || e.person === meId)
    .map((e) => ({ ...e, icon: e.kind === 'salary' ? '💼' : e.kind === 'loan' ? '🏦' : e.scope === 'shared' ? '🫙' : e.scope === 'fixed' ? '📌' : '🔁' }));
  // поводы из списка желаний второго человека (ежегодные — на этот/следующий год)
  for (const w of store.wishes(store.partner())) {
    if (w.done || !w.occasionDate) continue;
    let d = w.occasionDate;
    if (w.occasion && w.occasion !== 'other') { d = `${t.slice(0, 4)}${d.slice(4)}`; if (d < t) d = `${Number(t.slice(0, 4)) + 1}${d.slice(4)}`; }
    if (d >= t && d <= end) ev.push({ date: d, icon: '🎁', label: `${store.personName(w.person)} · ${w.name}`, amount: null, gift: true });
  }
  ev.sort((a, b) => a.date.localeCompare(b.date));
  if (!ev.length) return '';
  const when = (d) => {
    const n = Math.round((parseDate(d) - parseDate(t)) / 864e5);
    return n === 0 ? 'сегодня' : n === 1 ? 'завтра' : `через ${n} ${plural(n, 'день', 'дня', 'дней')}`;
  };
  return card('Ближайшее', '<button class="link" data-action="analyticsModeGo" data-v="calendar">Календарь</button>', ev.slice(0, 4).map((e) => {
    const dt = parseDate(e.date);
    // ожидаемая зарплата — по касанию «пришла?»: внести или отметить уже внесённую
    const tag = e.kind === 'salary' ? `button data-action="addSalary" data-amount="${e.amount || ''}"` : 'div';
    return `<${tag} class="item up-row${e.gift ? ' gift' : ''}">
      <span class="up-date"><b>${dt.getDate()}</b><small>${WEEKDAYS_SHORT[dt.getDay()]}</small></span>
      <span class="t"><b>${e.icon} ${esc(e.label)}</b><small>${e.gift ? 'повод · ' : ''}${when(e.date)}${e.estimate ? ' · примерно' : ''}</small></span>
      ${e.amount ? `<span class="v num ${e.amount > 0 ? 'pos' : ''}">${money(e.amount, { sign: e.amount > 0, compact: true })}</span>` : ''}
    </${tag.split(' ')[0]}>`;
  }).join(''), { tight: true });
}

const MONTH_PREP = ['январе', 'феврале', 'марте', 'апреле', 'мае', 'июне', 'июле', 'августе', 'сентябре', 'октябре', 'ноябре', 'декабре'];

function homeCommon() {
  const mk = monthKey();
  const potBal = store.potBalance();
  const spentShared = store.sharedSpent(mk);
  // к этому же дню прошлого месяца — честное сравнение, пока месяц не закончился
  const prevK = shiftMonth(mk, -1);
  const upTo = Math.min(Number(today().slice(8, 10)), daysInMonth(prevK));
  const prevShared = store.inMonth(store.transactions(), prevK)
    .filter((t) => t.type === 'expense' && store.scopeOf(t) === 'shared' && Number(t.date.slice(8, 10)) <= upTo).reduce((x, t) => x + t.amount, 0);
  // Подсказку «в котле минус» не дублируем — это и так видно крупно сверху
  const ins = insights(store.me()).find((x) => ['🫙', '🏦', '📅'].includes(x.icon) && !x.text.startsWith('В общем котле минус')) || null;
  const loans = store.loans().filter((l) => !store.loanState(l).done);
  const nextLoan = loans.map((l) => ({ l, st: store.loanState(l) })).filter((x) => x.st.next).sort((a, b) => a.st.next.localeCompare(b.st.next))[0];
  const sharedTx = store.inMonth(store.list('transactions'), mk).filter((t) => t.type === 'expense' && store.scopeOf(t) === 'shared');
  const top = store.byCategory(sharedTx, 'expense').slice(0, 4);
  const topMax = top[0]?.total || 1;
  const goals = store.goals().filter((g) => !g.done && store.goalSaved(g) < g.target);
  const perDay = spentShared / Math.max(1, new Date().getDate());
  const potDays = potBal > 0 && perDay > 0 ? Math.round(potBal / perDay) : null;
  const u = untilPayday();

  return `
    <div class="hero">
      <div class="hero-lbl">${potBal >= 0 ? 'В общем котле сейчас' : 'Общий котёл в минусе'}</div>
      ${heroNum(Math.abs(potBal), potBal < 0 ? 'warn' : '')}
      <div class="hero-sub">${potBal < 0
        ? 'на всех кошельках вместе меньше нуля'
        : u ? `до зарплаты ${u.days} ${plural(u.days, 'день', 'дня', 'дней')} · ${u.free > 0 ? `≈ ${money(u.perDay, { compact: true })} в день на общее` : 'свободных денег нет'}`
        : potDays != null ? `при таком темпе хватит примерно на ${potDays} ${plural(potDays, 'день', 'дня', 'дней')}` : 'общих трат в этом месяце пока нет'}</div>
      ${u && potBal >= 0 ? `<button class="plain small payday-line" data-action="go" data-to="money/budget">${paydayVerdict(u)} ›</button>` : ''}
      <div class="hero-sub small">потрачено на общее в ${MONTH_PREP[new Date().getMonth()]}: ${money(spentShared, { compact: true })}${prevShared ? ` · к ${upTo} ${monthGen(new Date().getMonth() ? new Date().getMonth() - 1 : 11)} было ${money(prevShared, { compact: true })}` : ''}</div>
    </div>
    <div class="chips">
      <button class="chip" data-action="pocketTopup">🎈 На карманные</button>
      <button class="chip" data-action="go" data-to="money/budget">📋 Бюджет месяца</button>
      ${nextLoan ? `<span class="chip">🏦 ${esc(nextLoan.l.name)} · ${shortDate(nextLoan.st.next)}</span>` : ''}
      ${shopCard() ? '' : '<button class="chip" data-action="go" data-to="shop">🏠 Покупки, меню, дела</button>'}
    </div>
    ${todayCard()}
    ${salaryMovesCard()}
    ${monthCloseCard()}
    ${shopCard()}
    ${houseCard()}
    ${insightCard(ins)}
    ${sharedTx.length ? fairShareCard(mk) : ''}
    ${top.length ? card('Общие траты', `<button class="link" data-action="tab" data-tab="analytics">Анализ</button>`, top.map((c) => `
      <div><div class="row between small" style="margin-bottom:6px"><span>${esc(c.cat.icon)} ${esc(c.cat.name)}</span><b class="num">${money(c.total, { compact: true })}</b></div>${bar(c.total, topMax, { warnAt: 2, thin: true })}</div>`).join('')) : ''}
    ${loans.length ? card('Долги', `<button class="link" data-action="go" data-to="money/debts">План</button>`, loans.map((l) => debtRow(l)).join(''), { tight: true }) : ''}
    ${goals.length ? card('Цели', `<button class="link" data-action="tab" data-tab="money">Все</button>`, goals.slice(0, 3).map(goalRow).join(''), { tight: true }) : ''}`;
}
