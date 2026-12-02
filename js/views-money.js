// Деньги: «Счета» (капитал, кошельки, карманные, кредиты, подписки) и «Планы» (прогноз, подушка, конверты, цели).

import * as store from './store.js';
import { ui } from './ui.js';
import { heroNum, bar, card } from './view-kit.js';
import { lineChart } from './charts.js';
import { cushionCard, envelopesCard, goalHint } from './plan-views.js';
import { goalKind, netWorthSeries } from './plan.js';
import { esc, money, monthTitle, monthKey, shortDate, pct, plural, monthShort } from './utils.js';
import { forecastCard, subscriptionsCard } from './views-more.js';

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
    ${card('Кредиты', `<button class="link" data-action="newLoan">+ Добавить</button>`, loans.length ? loans.map(loanRow).join('') : `<p class="lead" style="padding:4px 18px 12px">Добавьте кредит — приложение будет помнить о платежах и покажет, когда он закончится.</p>`, { tight: true })}
    ${subscriptionsCard()}`;
}

/** «Планы»: прогноз, подушка, редкие траты, цели — то, что про будущее. */
function moneyPlans() {
  const goals = store.goals().filter((g) => goalKind(g) === 'goal');
  return `
    <div class="chips scroll">
      <button class="chip" data-action="go" data-to="money/week">☕ Денежное свидание</button>
      <button class="chip" data-action="canBuy">🤔 Можно ли купить?</button>
    </div>
    ${forecastCard()}
    ${cushionCard()}
    ${envelopesCard()}
    ${card('🎯 Цели', `<button class="link" data-action="newGoal">+ Добавить</button>`, goals.length ? goals.map(goalRow).join('') : `<p class="lead" style="padding:4px 18px 12px">Отпуск, ноутбук, ремонт — укажите срок, и приложение посчитает, сколько откладывать в месяц.</p>`, { tight: true })}`;
}

// ---------- Строки кредитов и целей (и для главной «Общее») ----------

export function loanRow(l) {
  const st = store.loanState(l);
  return `<button class="item" data-action="editLoan" data-id="${l.id}"><span class="em sm">🏦</span>
    <span class="t"><b>${esc(l.name)}</b><small>${st.done ? 'выплачен 🎉' : `${money(l.monthly, { compact: true })} · ${shortDate(st.next)} · ещё ${st.payments} ${plural(st.payments, 'платёж', 'платежа', 'платежей')}`}</small></span>
    <span class="v num">${money(st.left, { compact: true })}<small>осталось</small></span></button>`;
}

export function goalRow(g) {
  const s = store.goalSaved(g);
  const hint = goalHint(g);
  return `<button class="item" data-action="goalIn" data-id="${g.id}"><span class="em sm">${esc(g.icon || '🎯')}</span>
    <span class="t"><b>${esc(g.name)}</b>${bar(s, g.target, { warnAt: 2, thin: true })}${hint ? `<small>${esc(hint)}</small>` : ''}</span>
    <span class="v num">${pct(s, g.target)}%<small>${money(s, { compact: true })}</small></span></button>`;
}
