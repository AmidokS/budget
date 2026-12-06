// Деньги: «Счета» (капитал, кошельки, карманные, долги, подписки) и «Планы» (путь, бюджет, прогноз, подушка, конверты, цели).

import * as store from './store.js';
import { heroNum, bar, card, moneyTabs } from './view-kit.js';
import { lineChart } from './charts.js';
import { cushionCard, envelopesCard, goalHint } from './plan-views.js';
import { goalKind, netWorthSeries } from './plan.js';
import { esc, money, monthTitle, monthKey, pct, monthShort } from './utils.js';
import { pathCard } from './path-views.js';

// ---------- Деньги: кошельки, кредиты, цели ----------

export function moneyView(sub = '') {
  const plans = sub === 'plans';
  return `<div class="view">${moneyTabs(plans ? 'money/plans' : 'money')}${plans ? moneyPlans() : moneyAccounts()}</div>`;
}

/** «Счета»: капитал, кошельки, карманные, кредиты, подписки. */
function moneyAccounts() {
  const ws = store.wallets();
  const total = ws.reduce((s, w) => s + store.walletBalance(w.id), 0);
  // Капитал — не то же, что «котёл» на главной: плюс отложенное в цели, минус долги
  const nw = netWorthSeries(12);
  const last = nw[nw.length - 1];
  const capital = last ? last.value : total;
  const debt = last ? last.debt : 0;
  const saved = Math.max(0, Math.round((capital - total + debt) * 100) / 100);
  const parts = [`на счетах ${money(total, { compact: true })}`, saved ? `в целях ${money(saved, { compact: true })}` : '', debt ? `долг −${money(debt, { compact: true })}` : ''].filter(Boolean);
  const d = nw.length >= 2 ? capital - nw[nw.length - 2].value : null;
  return `
    <div class="hero">
      <div class="hero-lbl">Капитал: на счетах + в целях − долги</div>
      ${heroNum(capital, capital < 0 ? 'neg' : '')}
      <div class="hero-sub">${parts.join(' · ')}${d != null && Math.abs(d) >= 1 ? ` · <span class="${d >= 0 ? 'pos' : 'neg'}">${d >= 0 ? '+' : '−'}${money(Math.abs(d), { compact: true })} за месяц</span>` : ''}</div>
      ${nw.length >= 3 ? `<div class="hero-chart">${lineChart(nw.map((x) => ({ date: x.mk + '-01', value: x.value })), { height: 70, label: (pt) => monthShort(pt.date.slice(0, 7)), tip: (pt) => monthTitle(pt.date.slice(0, 7)) })}</div>` : ''}
    </div>
    <div class="chips">
      <button class="chip" data-action="transfer">↔️ Перевод</button>
      <button class="chip" data-action="pocketTopup">🎈 На карманные</button>
      <button class="chip" data-action="canBuy">🤔 Можно купить?</button>
    </div>
    ${card('Счета', `<span class="row gap"><button class="link" data-action="walletOrder">Порядок</button><button class="link" data-action="newWallet">+ Добавить</button></span>`, ws.map((w) => `
      <button class="item" data-action="editWallet" data-id="${w.id}"><span class="em sm">${esc(w.icon)}</span>
        <span class="t"><b>${esc(w.name)}</b><small>${w.id === store.POT ? 'остаток прежнего учёта — переведите на карту или поправьте баланс' : w.owner === 'common' ? 'общий' : esc(store.personName(w.owner))}${w.kind === 'restricted' ? ' · только покупки' : ''}</small></span>
        <span class="v num ${store.walletBalance(w.id) < 0 ? 'neg' : ''}">${money(Math.round(store.walletBalance(w.id)))}</span></button>`).join(''), { tight: true })}
    ${card('🎈 Карманные', '<button class="link" data-action="pocketTopup">Пополнить</button>', store.shared().people.map((p) => {
      const ps = store.pocketState(p.id, monthKey());
      return `<button class="item" data-action="pocketTopup" data-person="${p.id}"><span class="em sm">🎈</span>
        <span class="t"><b>${esc(p.name)}</b><small>потрачено ${money(ps.spent, { compact: true })}${ps.limit ? ` из ${money(ps.limit, { compact: true })}` : ''}</small></span>
        <span class="v num ${ps.balance < 0 ? 'neg' : ''}">${money(ps.balance, { compact: true })}${ps.balance <= 0 ? '<small class="link">пополнить ›</small>' : ''}</span></button>`;
    }).join(''), { tight: true })}
`;
}

/** «Планы»: где вы в «4 шагах», подушка, траты раз в год, цели — то, что про будущее (прогноз — в «Бюджете»). */
function moneyPlans() {
  const goals = store.goals().filter((g) => goalKind(g) === 'goal');
  return `
    ${pathCard()}
    ${cushionCard()}
    ${envelopesCard()}
    ${card('🎯 Цели', `<button class="link" data-action="newGoal">+ Добавить</button>`, goals.length ? goals.map(goalRow).join('') : `<p class="lead" style="padding:4px 18px 12px">Отпуск, ноутбук, ремонт — укажите срок, и приложение посчитает, сколько откладывать в месяц.</p>`, { tight: true })}`;
}

// ---------- Долги и цели (строки — и для главной «Общее») ----------

export function goalRow(g) {
  const s = store.goalSaved(g);
  const hint = goalHint(g);
  return `<button class="item" data-action="goalIn" data-id="${g.id}"><span class="em sm">${esc(g.icon || '🎯')}</span>
    <span class="t"><b>${esc(g.name)}</b>${bar(s, g.target, { warnAt: 2, thin: true })}${hint ? `<small>${esc(hint)}</small>` : ''}</span>
    <span class="v num">${pct(s, g.target)}%<small>${money(s, { compact: true })}</small></span></button>`;
}
