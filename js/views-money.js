// Деньги: «Счета» (капитал, кошельки, карманные, долги, подписки) и «Планы» (путь, бюджет, прогноз, подушка, конверты, цели).

import * as store from './store.js';
import { ui } from './ui.js';
import { heroNum, bar, card } from './view-kit.js';
import { lineChart } from './charts.js';
import { cushionCard, envelopesCard, goalHint } from './plan-views.js';
import { goalKind, netWorthSeries } from './plan.js';
import { esc, money, monthTitle, monthKey, pct, monthShort } from './utils.js';
import { forecastCard, subscriptionsCard } from './views-more.js';
import { debtRow } from './path-views.js';

// ---------- Деньги: кошельки, кредиты, цели ----------

export function moneyView() {
  const tab = ui.moneyTab || 'accounts';
  const seg = `<div class="seg full" role="tablist">
    <button data-action="moneyTab" data-v="accounts" class="${tab === 'accounts' ? 'on' : ''}">Счета</button>
    <button data-action="moneyTab" data-v="plans" class="${tab === 'plans' ? 'on' : ''}">Планы</button></div>`;
  return `<div class="view">${seg}${tab === 'plans' ? moneyPlans() : moneyAccounts()}</div>`;
}

/** «Счета»: капитал, кошельки, карманные, кредиты, подписки. */
function moneyAccounts() {
  const ws = store.wallets();
  const total = ws.reduce((s, w) => s + store.walletBalance(w.id), 0);
  const loans = store.loans();
  // Капитал — не то же, что «котёл» на главной: плюс отложенное в цели, минус долги
  const nw = netWorthSeries(12);
  const last = nw[nw.length - 1];
  const capital = last ? last.value : total;
  const debt = last ? last.debt : 0;
  const saved = Math.max(0, Math.round((capital - total + debt) * 100) / 100);
  const parts = [`в кошельках ${money(total, { compact: true })}`, saved ? `в целях ${money(saved, { compact: true })}` : '', debt ? `долг −${money(debt, { compact: true })}` : ''].filter(Boolean);
  const d = nw.length >= 2 ? capital - nw[nw.length - 2].value : null;
  return `
    <div class="hero">
      <div class="hero-lbl">Капитал · всё, что у вас есть</div>
      ${heroNum(capital, capital < 0 ? 'neg' : '')}
      <div class="hero-sub">${parts.join(' · ')}${d != null && Math.abs(d) >= 1 ? ` · <span class="${d >= 0 ? 'pos' : 'neg'}">${d >= 0 ? '+' : '−'}${money(Math.abs(d), { compact: true })} за месяц</span>` : ''}</div>
      ${nw.length >= 3 ? `<div class="hero-chart">${lineChart(nw.map((x) => ({ date: x.mk + '-01', value: x.value })), { height: 70, label: (pt) => monthShort(pt.date.slice(0, 7)), tip: (pt) => monthTitle(pt.date.slice(0, 7)) })}</div>` : ''}
    </div>
    <div class="chips scroll">
      <button class="chip" data-action="transfer">↔️ Перевод</button>
      <button class="chip" data-action="pocketTopup">🎈 На карманные</button>
    </div>
    ${card('Кошельки', `<span class="row gap"><button class="link" data-action="walletOrder">Порядок</button><button class="link" data-action="newWallet">+ Добавить</button></span>`, ws.map((w) => `
      <button class="item" data-action="editWallet" data-id="${w.id}"><span class="em sm">${esc(w.icon)}</span>
        <span class="t"><b>${esc(w.name)}</b><small>${w.owner === 'common' ? 'общий' : esc(store.personName(w.owner))}${w.kind === 'restricted' ? ' · только покупки' : ''}</small></span>
        <span class="v num ${store.walletBalance(w.id) < 0 ? 'neg' : ''}">${money(store.walletBalance(w.id))}</span></button>`).join(''), { tight: true })}
    ${card('🎈 Карманные', '<button class="link" data-action="pocketTopup">Пополнить</button>', store.shared().people.map((p) => {
      const ps = store.pocketState(p.id, monthKey());
      return `<button class="item" data-action="pocketTopup" data-person="${p.id}"><span class="em sm">🎈</span>
        <span class="t"><b>${esc(p.name)}</b><small>потрачено ${money(ps.spent, { compact: true })}${ps.limit ? ` из ${money(ps.limit, { compact: true })}` : ''}</small></span>
        <span class="v num ${ps.balance < 0 ? 'neg' : ''}">${money(ps.balance)}</span></button>`;
    }).join(''), { tight: true })}
    ${debtsCard(loans)}
    ${subscriptionsCard()}`;
}

/** «Планы»: прогноз, подушка, редкие траты, цели — то, что про будущее. */
function moneyPlans() {
  const goals = store.goals().filter((g) => goalKind(g) === 'goal');
  return `
    <div class="chips scroll">
      <button class="chip" data-action="go" data-to="money/path">🧭 Наш путь</button>
      <button class="chip" data-action="go" data-to="money/budget">📋 Бюджет месяца</button>
      <button class="chip" data-action="go" data-to="money/debts">⛓️ Долги</button>
      <button class="chip" data-action="go" data-to="money/fixed">📌 Обязательные</button>
      <button class="chip" data-action="go" data-to="money/income">💰 Доходы</button>
      <button class="chip" data-action="go" data-to="money/whatif">🔮 Что если</button>
      <button class="chip" data-action="go" data-to="money/week">☕ Денежное свидание</button>
      <button class="chip" data-action="canBuy">🤔 Можно ли купить?</button>
    </div>
    ${forecastCard()}
    ${cushionCard()}
    ${envelopesCard()}
    ${card('🎯 Цели', `<button class="link" data-action="newGoal">+ Добавить</button>`, goals.length ? goals.map(goalRow).join('') : `<p class="lead" style="padding:4px 18px 12px">Отпуск, ноутбук, ремонт — укажите срок, и приложение посчитает, сколько откладывать в месяц.</p>`, { tight: true })}`;
}

// ---------- Долги и цели (строки — и для главной «Общее») ----------

/** Карточка «Долги» на «Счетах»: открытые долги, закрытые — только счётчиком. */
function debtsCard(loans) {
  const open = loans.filter((l) => !store.loanState(l).done);
  const closed = loans.length - open.length;
  const left = open.reduce((s, l) => s + store.loanState(l).left, 0);
  const head = `<span class="row gap">${loans.length ? '<button class="link" data-action="go" data-to="money/debts">План</button>' : ''}<button class="link" data-action="newLoan">+ Добавить</button></span>`;
  if (!loans.length) return card('Долги', head, `<p class="lead" style="padding:4px 18px 12px">Запишите все долги — банк, карту, деньги родным, неоплаченный ремонт. Приложение составит план и покажет дату, когда вы будете свободны.</p>`, { tight: true });
  return card(`Долги${open.length ? ` · ${money(left, { compact: true })}` : ''}`, head, open.map((l) => debtRow(l)).join('')
    + (closed ? `<button class="item" data-action="go" data-to="money/debts"><span class="em sm">🎉</span><span class="t"><b>Закрыто: ${closed}</b><small>смотреть план и историю</small></span></button>` : ''), { tight: true });
}

export function goalRow(g) {
  const s = store.goalSaved(g);
  const hint = goalHint(g);
  return `<button class="item" data-action="goalIn" data-id="${g.id}"><span class="em sm">${esc(g.icon || '🎯')}</span>
    <span class="t"><b>${esc(g.name)}</b>${bar(s, g.target, { warnAt: 2, thin: true })}${hint ? `<small>${esc(hint)}</small>` : ''}</span>
    <span class="v num">${pct(s, g.target)}%<small>${money(s, { compact: true })}</small></span></button>`;
}
