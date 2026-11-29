// Экраны приложения. Каждый возвращает HTML-строку; события — через data-action.

import * as store from './store.js';
import * as sync from './sync.js';
import { ui, icon } from './ui.js';
import { donut, bars, dayBars, progress } from './charts.js';
import {
  esc, money, monthTitle, monthKey, shiftMonth, daysInMonth, dayTitle, shortDate, pct, plural, monthShort, parseDate,
} from './utils.js';

// ---------- Общие куски ----------

export function monthSwitcher() {
  const isCurrent = ui.month === monthKey();
  return `<div class="month-switch">
    <button class="icon-btn" data-action="month" data-d="-1" aria-label="Предыдущий месяц">${icon('left')}</button>
    <button class="month-title" data-action="monthNow" ${isCurrent ? 'disabled' : ''}>${monthTitle(ui.month)}${isCurrent ? '' : `<small>вернуться к текущему</small>`}</button>
    <button class="icon-btn" data-action="month" data-d="1" aria-label="Следующий месяц" ${isCurrent ? 'disabled' : ''}>${icon('right')}</button>
  </div>`;
}

export function txRow(t) {
  const cat = store.categoryOf(t);
  const sign = t.type === 'income' ? 1 : -1;
  const amountCls = t.type === 'income' ? 'pos' : t.type === 'goal' ? 'goal' : '';
  const shown = t.type === 'goal' ? -t.amount : sign * t.amount;
  const who = store.shared().people.find((p) => p.id === t.person);
  const sub = [t.note, t.type === 'goal' ? (t.amount >= 0 ? 'в копилку' : 'из копилки') : ''].filter(Boolean).join(' · ');
  return `<button class="tx" data-action="editTx" data-id="${esc(t.id)}">
    <span class="tx-ico" style="--c:${cat.color}">${esc(cat.icon)}</span>
    <span class="tx-main">
      <span class="tx-title">${esc(cat.name)}${t.recurringId ? ` <span class="tag">${icon('repeat', 12)}</span>` : ''}</span>
      ${sub ? `<span class="tx-sub">${esc(sub)}</span>` : ''}
    </span>
    <span class="tx-right">
      <span class="tx-amount ${amountCls}">${money(shown, { sign: true })}</span>
      ${who ? `<span class="who" style="--c:${who.color}">${esc(who.name)}</span>` : '<span class="who common">Общее</span>'}
    </span>
  </button>`;
}

function groupByDay(txs) {
  const m = new Map();
  for (const t of txs) { if (!m.has(t.date)) m.set(t.date, []); m.get(t.date).push(t); }
  return [...m.entries()];
}

function txList(txs, { limit } = {}) {
  const shown = limit ? txs.slice(0, limit) : txs;
  return groupByDay(shown).map(([date, items]) => {
    const net = items.reduce((s, t) => s + (t.type === 'income' ? t.amount : t.type === 'expense' ? -t.amount : 0), 0);
    return `<section class="day">
      <header class="day-head"><span>${dayTitle(date)}</span><span class="${net > 0 ? 'pos' : ''}">${net ? money(net, { sign: true }) : ''}</span></header>
      <div class="card list">${items.map(txRow).join('')}</div>
    </section>`;
  }).join('');
}

const empty = (emoji, title, text, btn = '') => `<div class="empty">
  <div class="empty-emoji">${emoji}</div><h3>${title}</h3><p class="muted">${text}</p>${btn}</div>`;

// ---------- Главная ----------

export function homeView() {
  const all = store.transactions();
  const month = store.inMonth(all, ui.month);
  const t = store.totals(month);
  const bal = store.balance();
  const goals = store.goals();
  const inGoals = goals.reduce((s, g) => s + store.goalSaved(g), 0);
  const { totalLimit, people } = store.shared();
  const isCurrent = ui.month === monthKey();

  if (!all.length) {
    return `<div class="view">
      <div class="hero welcome">
        <div class="hero-emoji">👋</div>
        <h1>Добро пожаловать!</h1>
        <p>Здесь вы вдвоём ведёте общий бюджет: доходы, траты, лимиты и цели. Всё синхронизируется между телефонами.</p>
        <button class="btn primary big" data-action="addTx">${icon('plus')} Добавить первую операцию</button>
        <button class="btn ghost big" data-action="go" data-to="settings/family">${icon('users')} Подключить второй телефон</button>
      </div>
    </div>`;
  }

  // Лимит месяца
  let limitBlock = '';
  if (totalLimit > 0) {
    const left = totalLimit - t.expense;
    const dim = daysInMonth(ui.month);
    const daysLeft = isCurrent ? dim - new Date().getDate() + 1 : 0;
    limitBlock = `<div class="card pad" data-action="editTotalLimit" role="button">
      <div class="row between"><span class="muted">Лимит на месяц</span><span class="${left < 0 ? 'neg' : ''}"><b>${money(t.expense, { compact: true })}</b> <span class="muted">из ${money(totalLimit, { compact: true })}</span></span></div>
      ${progress(t.expense, totalLimit)}
      <div class="row between small muted mt-s">
        <span>${left >= 0 ? `Осталось ${money(left)}` : `Перерасход ${money(-left)}`}</span>
        ${isCurrent && left > 0 ? `<span>≈ ${money(left / daysLeft, { compact: true })} в день</span>` : ''}
      </div>
    </div>`;
  }

  // Лимиты по категориям
  const budgets = store.budgets().map((b) => {
    const cat = store.get('categories', b.categoryId);
    if (!cat) return null;
    const spent = month.filter((x) => x.type === 'expense' && x.categoryId === b.categoryId).reduce((s, x) => s + x.amount, 0);
    return { b, cat, spent, p: spent / b.limit };
  }).filter(Boolean).sort((a, b) => b.p - a.p);

  const budgetBlock = budgets.length ? `<section>
    <div class="section-head"><h2>Лимиты</h2><button class="link" data-action="go" data-to="settings/budgets">Настроить</button></div>
    <div class="card list">${budgets.slice(0, 5).map(({ b, cat, spent, p }) => `
      <button class="budget-row" data-action="filterCat" data-id="${cat.id}">
        <span class="tx-ico sm" style="--c:${cat.color}">${esc(cat.icon)}</span>
        <span class="grow">
          <span class="row between"><span>${esc(cat.name)}</span><span class="small ${p >= 1 ? 'neg' : 'muted'}">${money(spent, { compact: true })} / ${money(b.limit, { compact: true })}</span></span>
          ${progress(spent, b.limit, { color: cat.color })}
        </span>
      </button>`).join('')}</div>
  </section>` : '';

  // Топ категорий
  const top = store.byCategory(month, 'expense');
  const topMax = top[0]?.total || 1;
  const topBlock = top.length ? `<section>
    <div class="section-head"><h2>Куда уходят деньги</h2><button class="link" data-action="go" data-to="analytics">Подробнее</button></div>
    <div class="card pad">${top.slice(0, 5).map((c) => `
      <button class="bar-row" data-action="filterCat" data-id="${esc(c.id)}">
        <span class="bar-label"><span>${esc(c.cat.icon)} ${esc(c.cat.name)}</span><b>${money(c.total, { compact: true })}</b></span>
        <span class="bar-track"><span style="width:${(c.total / topMax) * 100}%;background:${c.cat.color}"></span></span>
      </button>`).join('')}</div>
  </section>` : '';

  // Кто сколько
  const byPerson = people.map((p) => ({
    p, exp: month.filter((x) => x.type === 'expense' && x.person === p.id).reduce((s, x) => s + x.amount, 0),
    inc: month.filter((x) => x.type === 'income' && x.person === p.id).reduce((s, x) => s + x.amount, 0),
  }));

  return `<div class="view">
    ${monthSwitcher()}
    <div class="hero">
      <div class="hero-label">Баланс</div>
      <div class="hero-value ${bal < 0 ? 'neg' : ''}">${money(bal)}</div>
      ${inGoals > 0 ? `<div class="hero-sub">${icon('piggy', 16)} ещё ${money(inGoals)} в копилках</div>` : ''}
      <div class="hero-stats">
        <button class="stat" data-action="filterType" data-type="income">
          <span class="stat-ico pos">${icon('arrowDown', 16)}</span>
          <span><span class="stat-label">Доходы</span><span class="stat-value">${money(t.income, { compact: true })}</span></span>
        </button>
        <button class="stat" data-action="filterType" data-type="expense">
          <span class="stat-ico neg">${icon('arrowUp', 16)}</span>
          <span><span class="stat-label">Расходы</span><span class="stat-value">${money(t.expense, { compact: true })}</span></span>
        </button>
      </div>
    </div>
    ${limitBlock}
    ${byPerson.some((x) => x.exp || x.inc) ? `<div class="people-row">${byPerson.map(({ p, exp, inc }) => `
      <button class="person-card" data-action="filterPerson" data-id="${esc(p.id)}" style="--c:${p.color}">
        <span class="avatar">${esc(p.name[0] || '?')}</span>
        <span class="grow"><span class="small muted">${esc(p.name)}</span>
          <span class="person-nums"><span class="pos">+${money(inc, { compact: true })}</span><span>−${money(exp, { compact: true })}</span></span></span>
      </button>`).join('')}</div>` : ''}
    ${budgetBlock}
    ${topBlock}
    <section>
      <div class="section-head"><h2>Последние операции</h2><button class="link" data-action="go" data-to="ops">Все</button></div>
      ${month.length ? txList(month, { limit: 6 }) : `<div class="card pad muted center">В этом месяце операций пока нет</div>`}
    </section>
    ${goals.length ? `<section>
      <div class="section-head"><h2>Цели</h2><button class="link" data-action="go" data-to="goals">Все</button></div>
      <div class="goal-strip">${goals.filter((g) => !g.done).slice(0, 4).map((g) => {
        const s = store.goalSaved(g);
        return `<button class="goal-mini" data-action="goalIn" data-id="${g.id}">
          <span class="goal-mini-ico">${esc(g.icon || '🎯')}</span>
          <span class="small ellipsis">${esc(g.name)}</span>
          <b>${pct(s, g.target)}%</b>${progress(s, g.target, { warnAt: 99 })}
        </button>`;
      }).join('')}</div>
    </section>` : ''}
  </div>`;
}

// ---------- Операции ----------

export function opsView() {
  const f = ui.filters;
  const q = f.q.trim().toLowerCase();
  let txs = store.transactions();
  if (!q) txs = store.inMonth(txs, ui.month);
  if (f.type !== 'all') txs = txs.filter((t) => t.type === f.type);
  if (f.person !== 'all') txs = txs.filter((t) => (t.person || store.COMMON) === f.person);
  if (f.categoryId) txs = txs.filter((t) => t.categoryId === f.categoryId);
  if (q) {
    txs = txs.filter((t) => {
      const cat = store.categoryOf(t);
      return (t.note || '').toLowerCase().includes(q) || cat.name.toLowerCase().includes(q) || String(t.amount).includes(q);
    });
  }
  const tt = store.totals(txs);
  const people = [...store.shared().people, { id: store.COMMON, name: 'Общее' }];
  const cat = f.categoryId && (store.get('categories', f.categoryId) || { name: 'Категория', icon: '' });

  const chip = (group, value, label) => `<button class="chip-btn ${f[group] === value ? 'on' : ''}" data-action="setFilter" data-group="${group}" data-value="${esc(value)}">${label}</button>`;

  return `<div class="view">
    <div class="search">
      ${icon('search', 18)}
      <input type="search" id="searchInput" placeholder="Поиск по комментарию, категории, сумме" value="${esc(f.q)}" enterkeyhint="search">
    </div>
    <div class="chips scroll">
      ${chip('type', 'all', 'Все')}${chip('type', 'expense', 'Расходы')}${chip('type', 'income', 'Доходы')}${chip('type', 'goal', 'Копилки')}
      <span class="sep"></span>
      ${chip('person', 'all', 'Все люди')}${people.map((p) => chip('person', p.id, esc(p.name))).join('')}
    </div>
    ${cat ? `<div class="chips"><button class="chip-btn on" data-action="clearCat">${esc(cat.icon)} ${esc(cat.name)} ${icon('x', 14)}</button></div>` : ''}
    ${q ? `<p class="muted small">Поиск по всем месяцам · найдено ${txs.length}</p>` : monthSwitcher()}
    <div class="summary-row">
      <div><span class="muted small">Доходы</span><b class="pos">${money(tt.income)}</b></div>
      <div><span class="muted small">Расходы</span><b>${money(tt.expense)}</b></div>
      <div><span class="muted small">Итог</span><b class="${tt.net < 0 ? 'neg' : 'pos'}">${money(tt.net, { sign: true })}</b></div>
    </div>
    ${txs.length ? txList(txs) : empty('🔍', 'Ничего не найдено', q || f.type !== 'all' || f.person !== 'all' || f.categoryId ? 'Попробуйте изменить фильтры' : 'В этом месяце операций нет', `<button class="btn primary" data-action="addTx">${icon('plus')} Добавить</button>`)}
  </div>`;
}

// ---------- Аналитика ----------

export function analyticsView() {
  const type = ui.analyticsType || 'expense';
  const all = store.transactions();
  const month = store.inMonth(all, ui.month);
  const prevKey = shiftMonth(ui.month, -1);
  const prev = store.inMonth(all, prevKey);
  const cats = store.byCategory(month, type);
  const prevCats = new Map(store.byCategory(prev, type).map((c) => [c.id, c.total]));
  const total = cats.reduce((s, c) => s + c.total, 0);
  const prevTotal = [...prevCats.values()].reduce((s, v) => s + v, 0);
  const diff = prevTotal ? Math.round(((total - prevTotal) / prevTotal) * 100) : null;
  const isCurrent = ui.month === monthKey();

  // 6 месяцев
  const months = Array.from({ length: 6 }, (_, i) => shiftMonth(ui.month, i - 5));
  const series = months.map((k) => ({ k, ...store.totals(store.inMonth(all, k)) }));
  const avgExp = series.filter((s) => s.expense).reduce((a, s, _, arr) => a + s.expense / arr.length, 0);
  const avgInc = series.filter((s) => s.income).reduce((a, s, _, arr) => a + s.income / arr.length, 0);

  // По дням
  const dim = daysInMonth(ui.month);
  const days = Array(dim).fill(0);
  for (const t of month) if (t.type === type) days[parseDate(t.date).getDate() - 1] += t.amount;
  const daysPassed = isCurrent ? new Date().getDate() : dim;
  const perDay = total / Math.max(1, daysPassed);
  const forecast = isCurrent && type === 'expense' ? perDay * dim : 0;
  const biggest = month.filter((t) => t.type === type).sort((a, b) => b.amount - a.amount)[0];

  // По людям
  const people = [...store.shared().people, { id: store.COMMON, name: 'Общее', color: '#94a3b8' }];
  const byPerson = people.map((p) => ({ p, v: month.filter((t) => t.type === type && (t.person || store.COMMON) === p.id).reduce((s, t) => s + t.amount, 0) })).filter((x) => x.v > 0);

  const center = `<span class="muted small">${type === 'expense' ? 'Расходы' : 'Доходы'}</span><b>${money(total, { compact: true })}</b>${diff !== null ? `<span class="small ${(type === 'expense' ? diff > 0 : diff < 0) ? 'neg' : 'pos'}">${diff > 0 ? '+' : ''}${diff}% к ${monthShort(prevKey)}</span>` : ''}`;

  return `<div class="view">
    ${monthSwitcher()}
    <div class="segmented wide">
      <button data-action="analyticsType" data-type="expense" class="${type === 'expense' ? 'on' : ''}">Расходы</button>
      <button data-action="analyticsType" data-type="income" class="${type === 'income' ? 'on' : ''}">Доходы</button>
    </div>
    ${cats.length ? `
    <div class="card pad donut-card">
      ${donut(cats.map((c) => ({ value: c.total, color: c.cat.color, label: c.cat.name })), { center })}
      <div class="legend">${cats.map((c) => {
        const pv = prevCats.get(c.id);
        const ch = pv ? Math.round(((c.total - pv) / pv) * 100) : null;
        return `<button class="legend-row" data-action="filterCat" data-id="${esc(c.id)}" data-type="${type}">
          <i class="dot" style="background:${c.cat.color}"></i>
          <span class="grow ellipsis">${esc(c.cat.icon)} ${esc(c.cat.name)}</span>
          ${ch !== null && Math.abs(ch) >= 5 ? `<span class="small ${(type === 'expense' ? ch > 0 : ch < 0) ? 'neg' : 'pos'}">${ch > 0 ? '↑' : '↓'}${Math.abs(ch)}%</span>` : ''}
          <span class="muted small w-pct">${pct(c.total, total)}%</span>
          <b>${money(c.total, { compact: true })}</b>
        </button>`;
      }).join('')}</div>
    </div>
    <div class="insights">
      <div class="insight"><span class="muted small">В среднем в день</span><b>${money(perDay, { compact: true })}</b></div>
      ${forecast ? `<div class="insight"><span class="muted small">Прогноз на месяц</span><b>${money(forecast, { compact: true })}</b></div>` : ''}
      ${biggest ? `<button class="insight wide" data-action="editTx" data-id="${esc(biggest.id)}"><span class="muted small">Самая крупная</span><b>${money(biggest.amount, { compact: true })}</b><span class="small muted ellipsis">${esc(store.categoryOf(biggest).name)}, ${shortDate(biggest.date)}</span></button>` : ''}
    </div>
    <section>
      <div class="section-head"><h2>По дням</h2></div>
      <div class="card pad">${dayBars(days, { color: type === 'expense' ? 'var(--expense)' : 'var(--income)', todayIndex: isCurrent ? new Date().getDate() - 1 : -1 })}</div>
    </section>
    ${byPerson.length > 1 ? `<section>
      <div class="section-head"><h2>Кто ${type === 'expense' ? 'тратил' : 'заработал'}</h2></div>
      <div class="card pad">
        <div class="split-bar">${byPerson.map(({ p, v }) => `<span style="flex:${v};background:${p.color}"></span>`).join('')}</div>
        <div class="split-legend">${byPerson.map(({ p, v }) => `<button data-action="filterPerson" data-id="${esc(p.id)}"><i class="dot" style="background:${p.color}"></i>${esc(p.name)} <b>${money(v, { compact: true })}</b> <span class="muted">${pct(v, total)}%</span></button>`).join('')}</div>
      </div>
    </section>` : ''}
    ` : empty('📊', 'Нет данных', `За ${monthTitle(ui.month).toLowerCase()} ${type === 'expense' ? 'расходов' : 'доходов'} нет`)}
    <section>
      <div class="section-head"><h2>Полгода</h2></div>
      <div class="card pad">
        ${bars(series.map((s) => ({ label: monthShort(s.k), values: [s.income, s.expense] })), [{ color: 'var(--income)', name: 'Доходы' }, { color: 'var(--expense)', name: 'Расходы' }], { active: 5 })}
        <div class="chart-legend">
          <span><i class="dot" style="background:var(--income)"></i> Доходы</span>
          <span><i class="dot" style="background:var(--expense)"></i> Расходы</span>
        </div>
        <p class="small muted mt-s">В среднем за месяц: доходы <b class="pos">${money(avgInc, { compact: true })}</b>, расходы <b>${money(avgExp, { compact: true })}</b></p>
        <div class="table mt">${series.slice().reverse().filter((s) => s.income || s.expense).map((s) => `
          <button class="table-row" data-action="setMonth" data-k="${s.k}"><span>${monthTitle(s.k)}</span><span class="pos">+${money(s.income, { compact: true })}</span><span>−${money(s.expense, { compact: true })}</span><b class="${s.net < 0 ? 'neg' : 'pos'}">${money(s.net, { sign: true, compact: true })}</b></button>`).join('')}
        </div>
      </div>
    </section>
  </div>`;
}

// ---------- Цели ----------

export function goalsView() {
  const goals = store.goals();
  const saved = goals.reduce((s, g) => s + store.goalSaved(g), 0);
  const target = goals.reduce((s, g) => s + (g.target || 0), 0);
  if (!goals.length) {
    return `<div class="view">${empty('🎯', 'Копите на мечту', 'Создайте цель — отпуск, подушку безопасности или новую машину. Откладывайте понемногу и следите за прогрессом.', `<button class="btn primary" data-action="newGoal">${icon('plus')} Новая цель</button>`)}</div>`;
  }
  return `<div class="view">
    <div class="hero compact">
      <div class="hero-label">Накоплено во всех целях</div>
      <div class="hero-value">${money(saved)}</div>
      <div class="hero-sub">из ${money(target)} · на балансе ${money(store.balance())}</div>
    </div>
    <div class="goals">${goals.map((g) => {
      const s = store.goalSaved(g);
      const left = Math.max(0, g.target - s);
      const done = s >= g.target;
      let hint = '';
      if (!done && g.deadline) {
        const dl = parseDate(g.deadline), now = new Date();
        const months = (dl.getFullYear() - now.getFullYear()) * 12 + dl.getMonth() - now.getMonth();
        hint = months > 0 ? `≈ ${money(left / months, { compact: true })} в месяц до ${shortDate(g.deadline)}` : `Срок: ${shortDate(g.deadline)}`;
      }
      return `<article class="card goal ${done ? 'done' : ''}">
        <button class="goal-head" data-action="editGoal" data-id="${g.id}">
          <span class="goal-ico">${esc(g.icon || '🎯')}</span>
          <span class="grow"><span class="goal-name">${esc(g.name)}</span>
            <span class="small muted">${done ? '🎉 Цель достигнута!' : `Осталось ${money(left)}`}</span></span>
          <span class="goal-pct">${pct(s, g.target)}%</span>
        </button>
        ${progress(s, g.target, { warnAt: 99, color: done ? 'var(--income)' : 'var(--accent)' })}
        <div class="small mt-s"><b>${money(s)}</b> <span class="muted">из ${money(g.target)}</span></div>
        ${hint ? `<div class="small muted">${hint}</div>` : ''}
        <div class="row gap mt-s">
          <button class="btn soft grow" data-action="goalIn" data-id="${g.id}">${icon('plus', 16)} Отложить</button>
          <button class="btn ghost grow" data-action="goalOut" data-id="${g.id}" ${s <= 0 ? 'disabled' : ''}>Снять</button>
        </div>
      </article>`;
    }).join('')}</div>
    <button class="btn ghost big mt" data-action="newGoal">${icon('plus')} Новая цель</button>
  </div>`;
}

// ---------- Настройки ----------

function syncStatusText(s) {
  const fid = sync.familyId();
  if (!fid) return { cls: 'off', text: 'Синхронизация выключена' };
  switch (s.status) {
    case 'online': return { cls: 'ok', text: s.pending ? `Отправка изменений (${s.pending})…` : 'Синхронизировано' };
    case 'connecting': return { cls: 'wait', text: 'Подключение…' };
    case 'offline': return { cls: 'wait', text: `Нет сети${s.pending ? ` · ${s.pending} ${plural(s.pending, 'изменение ждёт', 'изменения ждут', 'изменений ждут')} отправки` : ''}` };
    case 'error': return { cls: 'err', text: s.error || 'Ошибка синхронизации' };
    default: return { cls: 'off', text: 'Выключено' };
  }
}
export { syncStatusText };

const navRow = (to, ic, title, sub = '') => `<button class="nav-row" data-action="go" data-to="${to}">
  <span class="nav-ico">${icon(ic, 18)}</span><span class="grow"><span>${title}</span>${sub ? `<span class="small muted">${sub}</span>` : ''}</span>${icon('right', 18)}</button>`;

export function settingsView(sub, syncState) {
  if (sub === 'categories') return categoriesView();
  if (sub === 'budgets') return budgetsView();
  if (sub === 'recurring') return recurringView();
  if (sub === 'family') return familyView(syncState);

  const s = store.shared();
  const st = syncStatusText(syncState);
  const theme = store.getLocal('theme') || 'auto';
  return `<div class="view">
    <h1 class="page-title">Настройки</h1>
    <div class="card list">
      ${navRow('settings/family', 'users', 'Семья и синхронизация', `<span class="status-dot ${st.cls}"></span>${esc(st.text)}`)}
    </div>
    <div class="card list">
      ${navRow('settings/categories', 'tag', 'Категории', `${store.categories().length} шт.`)}
      ${navRow('settings/budgets', 'wallet', 'Лимиты на месяц', store.budgets().length || s.totalLimit ? `${store.budgets().length + (s.totalLimit ? 1 : 0)} шт.` : 'не заданы')}
      ${navRow('settings/recurring', 'repeat', 'Регулярные операции', `${store.recurring().length} шт.`)}
    </div>
    <h3 class="group-title">Участники</h3>
    <div class="card pad">
      ${s.people.map((p, i) => `<div class="row gap person-edit">
        <input type="color" value="${p.color}" data-person-color="${i}" aria-label="Цвет">
        <input class="input grow" value="${esc(p.name)}" data-person-name="${i}" maxlength="20" aria-label="Имя">
      </div>`).join('')}
    </div>
    <h3 class="group-title">Вид</h3>
    <div class="card pad">
      <div class="row between"><span>Тема</span>
        <div class="segmented small">${[['auto', 'Авто'], ['dark', 'Тёмная'], ['light', 'Светлая']].map(([v, l]) => `<button data-action="theme" data-v="${v}" class="${theme === v ? 'on' : ''}">${l}</button>`).join('')}</div>
      </div>
      <div class="row between mt"><span>Валюта</span>
        <select class="input auto" id="currencySelect">${['PLN', 'EUR', 'USD', 'UAH', 'RUB', 'BYN', 'KZT', 'GBP', 'CZK', 'GEL', 'TRY'].map((c) => `<option ${c === s.currency ? 'selected' : ''}>${c}</option>`).join('')}</select>
      </div>
    </div>
    <h3 class="group-title">Данные</h3>
    <div class="card list">
      <button class="nav-row" data-action="exportJson"><span class="nav-ico">${icon('download', 18)}</span><span class="grow"><span>Резервная копия</span><span class="small muted">Скачать все данные (JSON)</span></span></button>
      <button class="nav-row" data-action="exportCsv"><span class="nav-ico">${icon('download', 18)}</span><span class="grow"><span>Экспорт в Excel</span><span class="small muted">Операции в CSV</span></span></button>
      <label class="nav-row"><span class="nav-ico">${icon('upload', 18)}</span><span class="grow"><span>Восстановить из файла</span><span class="small muted">Подходит и бэкап старой версии</span></span>
        <input type="file" accept=".json,application/json" id="importFile" hidden></label>
    </div>
    <p class="muted small center mt">Наш Бюджет 2.0 · ${store.list('transactions').length} ${plural(store.list('transactions').length, 'операция', 'операции', 'операций')}</p>
  </div>`;
}

const backBar = (title) => `<div class="back-bar"><button class="icon-btn" data-action="go" data-to="settings" aria-label="Назад">${icon('left')}</button><h1>${title}</h1></div>`;

function familyView(syncState) {
  const fid = sync.familyId();
  const st = syncStatusText(syncState);
  const last = syncState.lastSync ? new Date(syncState.lastSync).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';
  return `<div class="view">
    ${backBar('Семья и синхронизация')}
    <div class="card pad">
      <div class="row gap"><span class="status-dot big ${st.cls}"></span><div class="grow"><b>${esc(st.text)}</b><div class="small muted">Последняя синхронизация: ${last}</div></div></div>
    </div>
    ${fid ? `
    <h3 class="group-title">Код семьи</h3>
    <div class="card pad">
      <p class="small muted">Введите этот код на втором телефоне — и данные станут общими. Не показывайте его посторонним: по коду открывается доступ к вашему бюджету.</p>
      <div class="code-box"><code>${esc(fid)}</code></div>
      <div class="row gap mt-s">
        <button class="btn soft grow" data-action="copyFamily">${icon('copy', 16)} Скопировать</button>
        <button class="btn soft grow" data-action="shareFamily">${icon('link', 16)} Ссылка-приглашение</button>
      </div>
    </div>` : `
    <div class="card pad">
      <h3>Как это работает</h3>
      <p class="small muted">На одном телефоне создайте семью, на втором — введите её код. После этого все операции, цели и лимиты будут общими и обновляются мгновенно. Без интернета приложение тоже работает, изменения отправятся позже.</p>
      <button class="btn primary big mt-s" data-action="createFamily">Создать семью</button>
    </div>`}
    <h3 class="group-title">${fid ? 'Сменить семью' : 'Уже есть код?'}</h3>
    <div class="card pad">
      <form id="joinForm" class="row gap">
        <input class="input grow" name="code" placeholder="Код семьи" autocapitalize="off" autocomplete="off" spellcheck="false" required>
        <button class="btn primary">Подключиться</button>
      </form>
      ${fid ? `<button class="btn danger-ghost mt full" data-action="leaveFamily">Отключить синхронизацию на этом телефоне</button>` : ''}
    </div>
  </div>`;
}

function categoriesView() {
  const block = (type, title) => `<h3 class="group-title row between"><span>${title}</span><button class="link" data-action="newCat" data-type="${type}">+ Добавить</button></h3>
    <div class="card list">${store.categories(type).map((c) => `
      <button class="nav-row" data-action="editCat" data-id="${c.id}"><span class="tx-ico sm" style="--c:${c.color}">${esc(c.icon)}</span><span class="grow">${esc(c.name)}</span>${icon('edit', 16)}</button>`).join('') || '<p class="pad muted">Пусто</p>'}</div>`;
  return `<div class="view">${backBar('Категории')}${block('expense', 'Расходы')}${block('income', 'Доходы')}</div>`;
}

function budgetsView() {
  const month = store.inMonth(store.list('transactions'), monthKey());
  const { totalLimit } = store.shared();
  const totalSpent = store.totals(month).expense;
  return `<div class="view">${backBar('Лимиты на месяц')}
    <p class="muted small">Лимиты помогают не выходить за рамки. Когда расходы подходят к лимиту, приложение предупредит.</p>
    <div class="card list">
      <button class="nav-row" data-action="editTotalLimit"><span class="nav-ico">${icon('wallet', 18)}</span>
        <span class="grow"><span>Общий лимит</span><span class="small muted">${totalLimit ? `${money(totalSpent, { compact: true })} из ${money(totalLimit, { compact: true })} в этом месяце` : 'не задан'}</span>
        ${totalLimit ? progress(totalSpent, totalLimit) : ''}</span></button>
    </div>
    <h3 class="group-title row between"><span>По категориям</span><button class="link" data-action="newBudget">+ Добавить</button></h3>
    <div class="card list">${store.budgets().map((b) => {
      const cat = store.get('categories', b.categoryId);
      if (!cat) return '';
      const spent = month.filter((t) => t.type === 'expense' && t.categoryId === b.categoryId).reduce((s, t) => s + t.amount, 0);
      return `<button class="nav-row" data-action="editBudget" data-id="${b.id}"><span class="tx-ico sm" style="--c:${cat.color}">${esc(cat.icon)}</span>
        <span class="grow"><span class="row between"><span>${esc(cat.name)}</span><span class="small muted">${money(spent, { compact: true })} / ${money(b.limit, { compact: true })}</span></span>${progress(spent, b.limit, { color: cat.color })}</span></button>`;
    }).join('') || '<p class="pad muted small">Пока нет лимитов по категориям</p>'}</div>
  </div>`;
}

function recurringView() {
  const freqText = (r) => r.freq === 'weekly' ? 'каждую неделю' : r.freq === 'yearly' ? 'каждый год' : `${r.day} числа каждого месяца`;
  const items = store.recurring();
  return `<div class="view">${backBar('Регулярные операции')}
    <p class="muted small">Аренда, подписки, зарплата — добавятся сами в нужный день.</p>
    <div class="card list">${items.map((r) => {
      const cat = store.get('categories', r.categoryId) || { icon: '🔁', color: '#94a3b8' };
      return `<div class="nav-row ${r.active ? '' : 'inactive'}">
        <button class="grow row gap plain" data-action="editRec" data-id="${r.id}">
          <span class="tx-ico sm" style="--c:${cat.color}">${esc(cat.icon)}</span>
          <span class="grow left"><span>${esc(r.name)} · <b class="${r.type === 'income' ? 'pos' : ''}">${money(r.type === 'income' ? r.amount : -r.amount, { sign: true })}</b></span>
          <span class="small muted">${freqText(r)}${r.active ? ` · следующая ${shortDate(r.nextDate)}` : ' · на паузе'}</span></span>
        </button>
        <label class="switch" title="Включить/выключить"><input type="checkbox" data-rec-toggle="${r.id}" ${r.active ? 'checked' : ''}><span></span></label>
      </div>`;
    }).join('') || '<p class="pad muted small">Пока ничего нет</p>'}</div>
    <button class="btn ghost big mt" data-action="newRec">${icon('plus')} Добавить</button>
  </div>`;
}

