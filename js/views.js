// Экраны приложения. Каждый возвращает HTML-строку; события — через data-action.

import * as store from './store.js';
import * as sync from './sync.js';
import { ui, icon } from './ui.js';
import { PALETTES, paletteIndex, swatch } from './theme.js';
import { rate, ratesInfo } from './rates.js';
import { donut, bars, dayBars, progress } from './charts.js';
import {
  esc, money, moneyIn, CURRENCIES, getCurrency, monthTitle, monthKey, shiftMonth, daysInMonth, dayTitle, shortDate, pct, plural, monthShort, parseDate, monthGen,
} from './utils.js';

// ---------- Общие куски ----------

/** Карточка с круглым значком и заголовком (как в «Учёте работы»). */
export function card(ic, title, trailing, body, { flush = false, cls = '' } = {}) {
  const head = title
    ? `<div class="card-head">${ic ? `<span class="badge">${icon(ic, 18)}</span>` : ''}<h3>${title}</h3>${trailing || ''}</div>`
    : '';
  return `<section class="card ${flush ? 'flush' : ''} ${cls}">${head}${body}</section>`;
}

const tile = (label, value, sub = '', attrs = '', cls = '') =>
  `<button class="tile ${cls}" ${attrs}><span class="l">${label}</span><span class="v">${value}</span>${sub ? `<span class="s">${sub}</span>` : ''}</button>`;

export function monthSwitcher(sub) {
  const isCurrent = ui.month === monthKey();
  const now = new Date();
  const t2 = isCurrent
    ? `<div class="t2">${sub || `Сегодня ${now.getDate()} ${monthGen(now.getMonth())}`}</div>`
    : `<div class="t2 link">К текущему месяцу</div>`;
  return `<div class="navhead">
    <button class="round" data-action="month" data-d="-1" aria-label="Предыдущий месяц">${icon('left')}</button>
    <button class="nav-label" data-action="monthNow" ${isCurrent ? 'disabled style="opacity:1;cursor:default"' : ''}><div class="t1">${monthTitle(ui.month)}</div>${t2}</button>
    <button class="round" data-action="month" data-d="1" aria-label="Следующий месяц" ${isCurrent ? 'disabled' : ''}>${icon('right')}</button>
  </div>`;
}

export function txRow(t) {
  const cat = store.categoryOf(t);
  const sign = t.type === 'income' ? 1 : -1;
  const amountCls = t.type === 'income' ? 'pos' : t.type === 'goal' ? 'goal' : '';
  const shown = t.type === 'goal' ? -t.amount : sign * t.amount;
  const who = store.shared().people.find((p) => p.id === t.person);
  const orig = t.orig && t.orig.currency !== getCurrency() ? moneyIn(t.orig.amount, t.orig.currency) : '';
  const sub = [t.note, orig, t.type === 'goal' ? (t.amount >= 0 ? 'в копилку' : 'из копилки') : ''].filter(Boolean).join(' · ');
  return `<button class="tx" data-action="editTx" data-id="${esc(t.id)}">
    <span class="cat-ico" style="--c:${cat.color}">${esc(cat.icon)}</span>
    <span class="tx-main">
      <span class="tx-title">${esc(cat.name)}${t.recurringId ? ` <span class="tag">${icon('repeat', 13)}</span>` : ''}</span>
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

function txList(txs) {
  return groupByDay(txs).map(([date, items]) => {
    const net = items.reduce((s, t) => s + (t.type === 'income' ? t.amount : t.type === 'expense' ? -t.amount : 0), 0);
    return `<section class="day">
      <header class="day-head"><span>${dayTitle(date)}</span><span class="${net > 0 ? 'pos' : ''}">${net ? money(net, { sign: true }) : ''}</span></header>
      <div class="card flush">${items.map(txRow).join('')}</div>
    </section>`;
  }).join('');
}

const empty = (emoji, title, text, btn = '') => `<div class="empty">
  <div class="empty-ico">${emoji}</div><h3>${title}</h3><p class="muted">${text}</p>${btn}</div>`;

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
      <div class="hero" style="text-align:center;align-items:center;gap:12px;padding:32px 22px">
        <div style="font-size:52px">👋</div>
        <div class="big" style="font-size:28px">Добро пожаловать!</div>
        <p class="sub" style="justify-content:center;max-width:340px">Здесь вы вдвоём ведёте общий бюджет: доходы, траты, лимиты и цели. Всё синхронизируется между телефонами.</p>
      </div>
      <button class="btn primary big" data-action="addTx">${icon('plus')} Добавить первую операцию</button>
      <button class="btn tonal big" data-action="go" data-to="settings/family">${icon('users')} Подключить второй телефон</button>
    </div>`;
  }

  // Лимит месяца — внутри главной плашки
  let limitBlock = '';
  if (totalLimit > 0) {
    const left = totalLimit - t.expense;
    const daysLeft = isCurrent ? daysInMonth(ui.month) - new Date().getDate() + 1 : 0;
    limitBlock = `<hr>
      <div class="row between small"><span>Лимит ${money(t.expense, { compact: true })} из ${money(totalLimit, { compact: true })}</span>
        <span>${left >= 0 ? (isCurrent ? `≈ ${money(left / daysLeft, { compact: true })} в день` : `осталось ${money(left, { compact: true })}`) : `перерасход ${money(-left, { compact: true })}`}</span></div>
      ${progress(t.expense, totalLimit)}`;
  }

  // Лимиты по категориям
  const budgets = store.budgets().map((b) => {
    const cat = store.get('categories', b.categoryId);
    if (!cat) return null;
    const spent = month.filter((x) => x.type === 'expense' && x.categoryId === b.categoryId).reduce((s, x) => s + x.amount, 0);
    return { b, cat, spent, p: spent / b.limit };
  }).filter(Boolean).sort((a, b) => b.p - a.p);

  const budgetBlock = budgets.length ? card('wallet', 'Лимиты', `<button class="link" data-action="go" data-to="settings/budgets">Настроить</button>`,
    budgets.slice(0, 5).map(({ b, cat, spent, p }) => `
      <button class="list-row" data-action="filterCat" data-id="${cat.id}">
        <span class="cat-ico sm" style="--c:${cat.color}">${esc(cat.icon)}</span>
        <span class="grow">
          <span class="row between"><span>${esc(cat.name)}</span><span class="small ${p >= 1 ? 'neg' : 'muted'}">${money(spent, { compact: true })} / ${money(b.limit, { compact: true })}</span></span>
          ${progress(spent, b.limit)}
        </span>
      </button>`).join(''), { flush: true }) : '';

  // Топ категорий
  const top = store.byCategory(month, 'expense');
  const topMax = top[0]?.total || 1;
  const topBlock = top.length ? card('chart', 'Куда уходят деньги', `<button class="link" data-action="go" data-to="analytics">Все</button>`,
    top.slice(0, 5).map((c) => `
      <button class="list-row" data-action="filterCat" data-id="${esc(c.id)}">
        <span class="cat-ico sm" style="--c:${c.cat.color}">${esc(c.cat.icon)}</span>
        <span class="grow">
          <span class="row between"><span>${esc(c.cat.name)}</span><b class="num">${money(c.total, { compact: true })}</b></span>
          <span class="progress"><span style="width:${(c.total / topMax) * 100}%;background:${c.cat.color}"></span></span>
        </span>
      </button>`).join(''), { flush: true }) : '';

  // Кто сколько
  const byPerson = people.map((p) => ({
    p, exp: month.filter((x) => x.type === 'expense' && x.person === p.id).reduce((s, x) => s + x.amount, 0),
    inc: month.filter((x) => x.type === 'income' && x.person === p.id).reduce((s, x) => s + x.amount, 0),
  }));

  const recent = month.slice(0, 5);

  return `<div class="view">
    ${monthSwitcher()}
    <div class="hero">
      <span class="lbl">Баланс</span>
      <span class="big ${bal < 0 ? 'neg' : ''}" data-count="${bal}">${money(bal)}</span>
      ${inGoals > 0 ? `<span class="sub">${icon('piggy', 16)} ещё ${money(inGoals)} в копилках</span>` : ''}
      ${limitBlock}
    </div>
    <div class="tiles">
      ${tile(`${icon('arrowDown', 16)} Доходы`, `<span class="pos">${money(t.income, { compact: true })}</span>`, `за ${monthTitle(ui.month).toLowerCase()}`, 'data-action="filterType" data-type="income"')}
      ${tile(`${icon('arrowUp', 16)} Расходы`, money(t.expense, { compact: true }), t.income ? `${pct(t.expense, t.income)}% от доходов` : `за ${monthTitle(ui.month).toLowerCase()}`, 'data-action="filterType" data-type="expense"')}
      ${byPerson.some((x) => x.exp || x.inc) ? byPerson.map(({ p, exp, inc }) => tile(
        `<span class="avatar" style="--c:${p.color}">${esc(p.name[0] || '?')}</span> ${esc(p.name)}`,
        `−${money(exp, { compact: true })}`, `доход +${money(inc, { compact: true })}`,
        `data-action="filterPerson" data-id="${esc(p.id)}"`,
      )).join('') : ''}
    </div>
    ${budgetBlock}
    ${topBlock}
    ${card('list', 'Последние операции', `<button class="link" data-action="go" data-to="ops">Все</button>`,
      recent.length ? recent.map(txRow).join('') : `<p class="muted center" style="padding:8px 16px 14px">В этом месяце операций пока нет</p>`, { flush: true })}
    ${goals.length ? card('target', 'Цели', `<button class="link" data-action="go" data-to="goals">Все</button>`,
      `<div class="goal-strip">${goals.filter((g) => store.goalSaved(g) < g.target).slice(0, 4).map((g) => {
        const s = store.goalSaved(g);
        return `<button class="goal-mini" data-action="goalIn" data-id="${g.id}">
          <span class="goal-mini-top"><span>${esc(g.icon || '🎯')}</span><b>${pct(s, g.target)}%</b></span>
          <span class="small ellipsis">${esc(g.name)}</span>
          ${progress(s, g.target, { warnAt: 99 })}
        </button>`;
      }).join('') || '<p class="muted small">Все цели достигнуты 🎉</p>'}</div>`) : ''}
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

  const chip = (group, value, label) => `<button class="chip-btn ${f[group] === value ? 'on' : ''}" data-action="setFilter" data-group="${group}" data-value="${esc(value)}">${f[group] === value ? icon('check', 16) : ''}${label}</button>`;

  return `<div class="view">
    <label class="search">
      ${icon('search', 20)}
      <input type="search" id="searchInput" placeholder="Поиск: комментарий, категория, сумма" value="${esc(f.q)}" enterkeyhint="search">
    </label>
    <div class="chips scroll">
      ${chip('type', 'all', 'Все')}${chip('type', 'expense', 'Расходы')}${chip('type', 'income', 'Доходы')}${chip('type', 'goal', 'Копилки')}
      <span class="sep"></span>
      ${chip('person', 'all', 'Все люди')}${people.map((p) => chip('person', p.id, esc(p.name))).join('')}
    </div>
    ${cat ? `<div class="chips"><button class="chip-btn on" data-action="clearCat">${esc(cat.icon)} ${esc(cat.name)} ${icon('x', 16)}</button></div>` : ''}
    ${q ? `<p class="lead">Поиск по всем месяцам · найдено ${txs.length}</p>` : monthSwitcher()}
    <div class="tiles">
      ${tile('Доходы', `<span class="pos">${money(tt.income, { compact: true })}</span>`)}
      ${tile('Расходы', money(tt.expense, { compact: true }), `итог ${money(tt.net, { sign: true, compact: true })}`)}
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
  const bad = (d) => (type === 'expense' ? d > 0 : d < 0);

  const months = Array.from({ length: 6 }, (_, i) => shiftMonth(ui.month, i - 5));
  const series = months.map((k) => ({ k, ...store.totals(store.inMonth(all, k)) }));
  const avgExp = series.filter((s) => s.expense).reduce((a, s, _, arr) => a + s.expense / arr.length, 0);
  const avgInc = series.filter((s) => s.income).reduce((a, s, _, arr) => a + s.income / arr.length, 0);

  const dim = daysInMonth(ui.month);
  const days = Array(dim).fill(0);
  for (const t of month) if (t.type === type) days[parseDate(t.date).getDate() - 1] += t.amount;
  const daysPassed = isCurrent ? new Date().getDate() : dim;
  const perDay = total / Math.max(1, daysPassed);
  const forecast = isCurrent && type === 'expense' ? perDay * dim : 0;
  const biggest = month.filter((t) => t.type === type).sort((a, b) => b.amount - a.amount)[0];

  const people = [...store.shared().people, { id: store.COMMON, name: 'Общее', color: '#94a3b8' }];
  const byPerson = people.map((p) => ({ p, v: month.filter((t) => t.type === type && (t.person || store.COMMON) === p.id).reduce((s, t) => s + t.amount, 0) })).filter((x) => x.v > 0);

  const center = `<span class="muted small">${type === 'expense' ? 'Расходы' : 'Доходы'}</span><b data-count="${total}" data-compact="1">${money(total, { compact: true })}</b>${diff !== null ? `<span class="small ${bad(diff) ? 'neg' : 'pos'}">${diff > 0 ? '+' : ''}${diff}% к ${monthShort(prevKey)}</span>` : ''}`;

  return `<div class="view">
    ${monthSwitcher('Итоги месяца')}
    <div class="segmented">
      <button data-action="analyticsType" data-type="expense" class="${type === 'expense' ? 'on' : ''}">Расходы</button>
      <button data-action="analyticsType" data-type="income" class="${type === 'income' ? 'on' : ''}">Доходы</button>
    </div>
    ${cats.length ? `
    ${card('', '', '', `
      <div class="donut-wrap">${donut(cats.map((c) => ({ value: c.total, color: c.cat.color, label: c.cat.name })), { center, size: 200 })}</div>
      <div class="legend">${cats.map((c) => {
        const pv = prevCats.get(c.id);
        const ch = pv ? Math.round(((c.total - pv) / pv) * 100) : null;
        return `<button class="legend-row" data-action="filterCat" data-id="${esc(c.id)}" data-type="${type}">
          <span class="cat-ico sm" style="--c:${c.cat.color}">${esc(c.cat.icon)}</span>
          <span class="grow ellipsis">${esc(c.cat.name)}</span>
          ${ch !== null && Math.abs(ch) >= 5 ? `<span class="small ${bad(ch) ? 'neg' : 'pos'}">${ch > 0 ? '↑' : '↓'}${Math.abs(ch)}%</span>` : ''}
          <span class="muted small w-pct">${pct(c.total, total)}%</span>
          <b>${money(c.total, { compact: true })}</b>
        </button>`;
      }).join('')}</div>`)}
    <div class="tiles">
      ${tile('В среднем в день', money(perDay, { compact: true }), isCurrent ? `за ${daysPassed} ${plural(daysPassed, 'день', 'дня', 'дней')}` : '')}
      ${forecast ? tile('Прогноз на месяц', money(forecast, { compact: true }), avgExp ? `обычно ${money(avgExp, { compact: true })}` : '') : ''}
      ${biggest ? tile('Самая крупная', money(biggest.amount, { compact: true }), `${esc(store.categoryOf(biggest).name)}, ${shortDate(biggest.date)}`, `data-action="editTx" data-id="${esc(biggest.id)}"`, forecast ? 'wide' : '') : ''}
    </div>
    ${card('calendar', 'По дням', '', dayBars(days, { color: type === 'expense' ? 'var(--expense)' : 'var(--income)', todayIndex: isCurrent ? new Date().getDate() - 1 : -1 }))}
    ${byPerson.length > 1 ? card('users', `Кто ${type === 'expense' ? 'тратил' : 'заработал'}`, '', `
      <div class="split-bar">${byPerson.map(({ p, v }) => `<span style="flex:${v};background:${p.color}"></span>`).join('')}</div>
      <div class="split-legend">${byPerson.map(({ p, v }) => `<button data-action="filterPerson" data-id="${esc(p.id)}"><i class="dot" style="background:${p.color}"></i>${esc(p.name)} <b class="num">${money(v, { compact: true })}</b> <span class="muted">${pct(v, total)}%</span></button>`).join('')}</div>`) : ''}
    ` : empty('📊', 'Нет данных', `За ${monthTitle(ui.month).toLowerCase()} ${type === 'expense' ? 'расходов' : 'доходов'} нет`)}
    ${card('chart', 'Полгода', '', `
      ${bars(series.map((s) => ({ label: monthShort(s.k), values: [s.income, s.expense] })), [{ color: 'var(--income)', name: 'Доходы' }, { color: 'var(--expense)', name: 'Расходы' }], { active: 5 })}
      <div class="chart-legend">
        <span><i class="dot" style="background:var(--income)"></i> Доходы · ~${money(avgInc, { compact: true })}</span>
        <span><i class="dot" style="background:var(--expense)"></i> Расходы · ~${money(avgExp, { compact: true })}</span>
      </div>
      <div class="table">${series.slice().reverse().filter((s) => s.income || s.expense).map((s) => `
        <button class="table-row" data-action="setMonth" data-k="${s.k}"><span>${monthTitle(s.k)}</span><span class="pos">+${money(s.income, { compact: true })}</span><span>−${money(s.expense, { compact: true })}</span><b class="num ${s.net < 0 ? 'neg' : 'pos'}">${money(s.net, { sign: true, compact: true })}</b></button>`).join('')}
      </div>`)}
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
    <div class="hero">
      <span class="lbl">Накоплено во всех целях</span>
      <span class="big" data-count="${saved}">${money(saved)}</span>
      <span class="sub">из ${money(target)} · свободно на балансе ${money(store.balance())}</span>
      <hr>${progress(saved, target, { warnAt: 99 })}
    </div>
    ${goals.map((g) => {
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
        ${progress(s, g.target, { warnAt: 99 })}
        <div class="goal-nums"><span><b>${money(s)}</b> <span class="muted">из ${money(g.target)}</span></span>${hint ? `<span class="muted">${hint}</span>` : ''}</div>
        <div class="row gap">
          <button class="btn primary grow" data-action="goalIn" data-id="${g.id}">${icon('plus', 18)} Отложить</button>
          <button class="btn tonal grow" data-action="goalOut" data-id="${g.id}" ${s <= 0 ? 'disabled' : ''}>Снять</button>
        </div>
      </article>`;
    }).join('')}
    <button class="btn tonal big" data-action="newGoal">${icon('plus')} Новая цель</button>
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

function ratesLine() {
  const { date, approx } = ratesInfo();
  const d = date ? date.split('-').reverse().slice(0, 2).join('.') : '';
  const num = (v) => v.toFixed(2).replace('.', ',');
  const fx = [`1 € = ${num(rate('EUR'))} zł`, `1 $ = ${num(rate('USD'))} zł`, `100 ₴ = ${num(rate('UAH') * 100)} zł`];
  return `Всё хранится в злотых и пересчитывается по ${approx ? 'примерному курсу (нет связи с НБП)' : `курсу НБП на ${d}`}: ${fx.join(' · ')}. Валюта выбирается на каждом телефоне отдельно.`;
}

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
  const pi = paletteIndex();
  const cur = getCurrency();
  const n = store.list('transactions').length;
  return `<div class="view">
    ${card('', '', '', navRow('settings/family', 'users', 'Семья и синхронизация', `<span class="status-dot ${st.cls}"></span>${esc(st.text)}`), { flush: true })}
    ${card('', '', '', `
      ${navRow('settings/categories', 'tag', 'Категории', `${store.categories().length} шт.`)}
      ${navRow('settings/budgets', 'wallet', 'Лимиты на месяц', store.budgets().length || s.totalLimit ? `${store.budgets().length + (s.totalLimit ? 1 : 0)} шт.` : 'не заданы')}
      ${navRow('settings/recurring', 'repeat', 'Регулярные операции', `${store.recurring().length} шт.`)}`, { flush: true })}
    ${card('palette', 'Оформление', '', `
      <div class="muted small">Цвет: ${PALETTES[pi].name}</div>
      <div class="swatches">${PALETTES.map((p, i) => `<button class="swatch ${i === pi ? 'on' : ''}" style="background:${swatch(p)}" data-action="palette" data-i="${i}" aria-label="${p.name}">${i === pi ? icon('check', 22) : ''}</button>`).join('')}</div>
      <div class="muted small">Тема</div>
      <div class="segmented">${[['auto', 'Как в системе'], ['light', 'Светлая'], ['dark', 'Тёмная']].map(([v, l]) => `<button data-action="theme" data-v="${v}" class="${theme === v ? 'on' : ''}">${l}</button>`).join('')}</div>
      <p class="muted small">Цвет и тема — у каждого на своём телефоне.</p>`)}
    ${card('users', 'Участники', '', s.people.map((p, i) => `<div class="person-edit">
        <input type="color" value="${p.color}" data-person-color="${i}" aria-label="Цвет">
        <input class="input grow" value="${esc(p.name)}" data-person-name="${i}" maxlength="20" aria-label="Имя">
      </div>`).join(''))}
    ${card('coins', 'Валюта', '', `<div class="segmented">${CURRENCIES.map((c) => `<button data-action="currency" data-c="${c.code}" class="${c.code === cur ? 'on' : ''}" title="${c.name}">${c.sign} <span class="muted">${c.code}</span></button>`).join('')}</div>
      <p class="muted small">${ratesLine()}</p>`)}
    ${card('', '', '', `
      <button class="nav-row" data-action="exportJson"><span class="nav-ico">${icon('download', 18)}</span><span class="grow"><span>Резервная копия</span><span class="small muted">Скачать все данные (JSON)</span></span></button>
      <label class="nav-row"><span class="nav-ico">${icon('upload', 18)}</span><span class="grow"><span>Восстановить из файла</span><span class="small muted">Из резервной копии</span></span>
        <input type="file" accept=".json,application/json" id="importFile" hidden></label>`, { flush: true })}
    <div class="footer"><div class="c1">Наш бюджет 2.3 · ${n} ${plural(n, 'операция', 'операции', 'операций')}</div></div>
  </div>`;
}

const backBar = (title) => `<div class="back-bar"><button class="round" data-action="go" data-to="settings" aria-label="Назад">${icon('left')}</button><h1>${title}</h1></div>`;

const joinForm = () => `<form id="joinForm" class="row gap">
    <input class="input grow" name="code" placeholder="Код семьи" autocapitalize="off" autocomplete="off" spellcheck="false" required>
    <button class="btn primary">Подключиться</button>
  </form>`;

function familyView(syncState) {
  const fid = sync.familyId();
  const st = syncStatusText(syncState);
  const last = syncState.lastSync ? new Date(syncState.lastSync).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';
  return `<div class="view">
    ${backBar('Семья и синхронизация')}
    <div class="hero">
      <span class="lbl row gap"><span class="status-dot big ${st.cls}"></span>${esc(st.text)}</span>
      <span class="sub">Последняя синхронизация: ${last}</span>
    </div>
    ${fid ? card('link', 'Код семьи', '', `
      <p class="muted small">Введите этот код на втором телефоне — и данные станут общими. Не показывайте его посторонним: по коду открывается доступ к вашему бюджету.</p>
      <div class="code-box"><code>${esc(fid)}</code></div>
      <div class="row gap">
        <button class="btn tonal grow" data-action="copyFamily">${icon('copy', 18)} Скопировать</button>
        <button class="btn primary grow" data-action="shareFamily">${icon('share', 18)} Пригласить</button>
      </div>`) : card('users', 'Как это работает', '', `
      <p class="muted small">На одном телефоне создайте семью, на втором — введите её код или откройте ссылку-приглашение. После этого все операции, цели и лимиты будут общими и обновляются мгновенно. Без интернета приложение тоже работает, изменения отправятся позже.</p>
      <button class="btn primary big" data-action="createFamily">Создать семью</button>`)}
    ${fid ? `<details class="card more">
      <summary>Другой код семьи или отключить синхронизацию</summary>
      ${joinForm()}
      <button class="btn danger-ghost full" data-action="leaveFamily">Отключить синхронизацию на этом телефоне</button>
    </details>` : card('', 'Уже есть код?', '', joinForm())}
  </div>`;
}

function categoriesView() {
  const block = (type, title) => card(type === 'expense' ? 'arrowUp' : 'arrowDown', title, `<button class="link" data-action="newCat" data-type="${type}">+ Добавить</button>`,
    store.categories(type).map((c) => `
      <button class="nav-row" data-action="editCat" data-id="${c.id}"><span class="cat-ico sm" style="--c:${c.color}">${esc(c.icon)}</span><span class="grow">${esc(c.name)}</span>${icon('edit', 16)}</button>`).join('') || '<p class="muted" style="padding:0 16px 12px">Пусто</p>', { flush: true });
  return `<div class="view">${backBar('Категории')}${block('expense', 'Расходы')}${block('income', 'Доходы')}</div>`;
}

function budgetsView() {
  const month = store.inMonth(store.list('transactions'), monthKey());
  const { totalLimit } = store.shared();
  const totalSpent = store.totals(month).expense;
  return `<div class="view">${backBar('Лимиты на месяц')}
    <p class="lead">Лимиты помогают не выходить за рамки. Когда расходы подходят к лимиту, приложение предупредит.</p>
    ${card('', '', '', `<button class="nav-row" data-action="editTotalLimit"><span class="nav-ico">${icon('wallet', 18)}</span>
        <span class="grow"><span>Общий лимит</span><span class="small muted">${totalLimit ? `${money(totalSpent, { compact: true })} из ${money(totalLimit, { compact: true })} в этом месяце` : 'не задан'}</span>
        ${totalLimit ? progress(totalSpent, totalLimit) : ''}</span></button>`, { flush: true })}
    ${card('tag', 'По категориям', `<button class="link" data-action="newBudget">+ Добавить</button>`, store.budgets().map((b) => {
      const cat = store.get('categories', b.categoryId);
      if (!cat) return '';
      const spent = month.filter((t) => t.type === 'expense' && t.categoryId === b.categoryId).reduce((s, t) => s + t.amount, 0);
      return `<button class="nav-row" data-action="editBudget" data-id="${b.id}"><span class="cat-ico sm" style="--c:${cat.color}">${esc(cat.icon)}</span>
        <span class="grow"><span class="row between"><span>${esc(cat.name)}</span><span class="small muted">${money(spent, { compact: true })} / ${money(b.limit, { compact: true })}</span></span>${progress(spent, b.limit)}</span></button>`;
    }).join('') || '<p class="muted small" style="padding:0 16px 12px">Пока нет лимитов по категориям</p>', { flush: true })}
  </div>`;
}

function recurringView() {
  const freqText = (r) => r.freq === 'weekly' ? 'каждую неделю' : r.freq === 'yearly' ? 'каждый год' : `${r.day} числа каждого месяца`;
  const items = store.recurring();
  return `<div class="view">${backBar('Регулярные операции')}
    <p class="lead">Аренда, подписки, зарплата — добавятся сами в нужный день.</p>
    ${items.length ? card('', '', '', items.map((r) => {
      const cat = store.get('categories', r.categoryId) || { icon: '🔁', color: '#94a3b8' };
      return `<div class="nav-row ${r.active ? '' : 'inactive'}">
        <button class="grow row gap plain" data-action="editRec" data-id="${r.id}">
          <span class="cat-ico sm" style="--c:${cat.color}">${esc(cat.icon)}</span>
          <span class="grow left"><span>${esc(r.name)} · <b class="num ${r.type === 'income' ? 'pos' : ''}">${money(r.type === 'income' ? r.amount : -r.amount, { sign: true })}</b></span>
          <span class="small muted">${freqText(r)}${r.active ? ` · следующая ${shortDate(r.nextDate)}` : ' · на паузе'}</span></span>
        </button>
        <label class="switch" title="Включить/выключить"><input type="checkbox" data-rec-toggle="${r.id}" ${r.active ? 'checked' : ''}><span></span></label>
      </div>`;
    }).join(''), { flush: true }) : empty('🔁', 'Пока ничего нет', 'Добавьте то, что повторяется каждый месяц или неделю.')}
    <button class="btn tonal big" data-action="newRec">${icon('plus')} Добавить</button>
  </div>`;
}
