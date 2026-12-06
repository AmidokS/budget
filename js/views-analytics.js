// История операций и Анализ (месяц, календарь, год).

import * as store from './store.js';
import { ui, icon } from './ui.js';
import { monthNav, txRow, card, groupByDay, empty, insightCard } from './view-kit.js';
import { savedReview } from './ai.js';
import { donut, bars, dayBars } from './charts.js';
import { insights } from './insights.js';
import { splitCard, weekView } from './plan-views.js';
import { hasRecap, recapCard, yearRecapCard } from './recap.js';
import { esc, money, monthTitle, monthKey, shiftMonth, daysInMonth, dayTitle, pct, monthShort, parseDate, today, plural } from './utils.js';
import { calendarView, yearView } from './views-more.js';
import { leaks, SMALL } from './flow.js';
import { incomeFor } from './income.js';

// ---------- История ----------

/** «История» = операции + анализ (одна вкладка внизу, переключатель сверху). */
const pageSeg = (cur) => `<div class="seg full">
  <button data-action="subTab" data-to="ops" class="${cur === 'ops' ? 'on' : ''}">Операции</button>
  <button data-action="subTab" data-to="analytics" class="${cur === 'analytics' ? 'on' : ''}">Анализ</button></div>`;

/** Сторис (итоги года, прошлого месяца, «месяц пока что») — одной строкой сверху: две — рядом, компактно. */
function storiesRow(list) {
  const xs = list.filter(Boolean);
  if (xs.length < 2) return xs.join('');
  return `<div class="recap-row">${xs.join('')}</div>`;
}

export function opsView() {
  const f = ui.filters;
  const meId = store.me();
  const q = f.q.trim().toLowerCase();
  let txs = store.transactions();
  if (!q) txs = store.inMonth(txs, ui.month);
  if (f.type === 'mine') txs = txs.filter((t) => t.person === meId && !(t.type === 'expense' && store.scopeOf(t) === 'shared'));
  else if (f.type === 'shared') txs = txs.filter((t) => (t.type === 'expense' && store.scopeOf(t) === 'shared') || (t.type === 'transfer' && (t.to === store.POT || t.from === store.POT)));
  else if (f.type === 'partner') txs = txs.filter((t) => t.person === store.partner());
  else if (f.type !== 'all') txs = txs.filter((t) => t.type === f.type);
  if (f.categoryId) txs = txs.filter((t) => t.categoryId === f.categoryId);
  if (q) txs = txs.filter((t) => (t.note || '').toLowerCase().includes(q) || store.categoryOf(t).name.toLowerCase().includes(q));
  const t = store.totals(txs);
  const cat = f.categoryId && store.get('categories', f.categoryId);
  // зарплата в конце месяца — деньги на следующий: в бюджете доход месяца другой, объясняем разницу
  const budgetIncome = !q && !f.categoryId && (f.type === 'all' || f.type === 'income') ? Math.round(incomeFor(ui.month).reduce((s, x) => s + x.amount, 0)) : null;
  const incomeNote = budgetIncome != null && Math.abs(budgetIncome - t.income) >= 1
    ? `<p class="hint">💡 В бюджете месяца доход — <b>${money(budgetIncome, { compact: true })}</b>: зарплата в последнюю неделю месяца — это деньги на следующий месяц.</p>` : '';
  const chip = (v, label) => `<button class="chip ${f.type === v ? 'on' : ''}" data-action="setFilter" data-group="type" data-value="${v}">${label}</button>`;

  return `<div class="view">
    ${pageSeg('ops')}
    <label class="search">${icon('search', 20)}<input type="search" id="searchInput" placeholder="Поиск" value="${esc(f.q)}" enterkeyhint="search"></label>
    <div class="chips scroll">
      ${chip('all', 'Все')}${chip('mine', 'Мои')}${chip('shared', 'Общие')}${chip('partner', esc(store.personName(store.partner())))}${chip('income', 'Доходы')}${chip('expense', 'Расходы')}${chip('transfer', 'Переводы')}
    </div>
    ${cat ? `<div class="chips"><button class="chip on" data-action="clearCat">${esc(cat.icon)} ${esc(cat.name)} ${icon('x', 16)}</button></div>` : ''}
    ${q ? `<p class="lead">Найдено по всем месяцам: ${txs.length}</p>` : monthNav()}
    ${txs.length ? `<div class="tiles">
      <div class="tile"><span class="l">Доходы</span><span class="v pos">${money(t.income, { compact: true })}</span></div>
      <div class="tile"><span class="l">Расходы</span><span class="v">${money(t.expense, { compact: true })}</span></div>
    </div>${incomeNote}` : ''}
    ${txs.length ? groupByDay(txs).map(([date, items]) => `<div class="day-head"><span>${dayTitle(date)}</span></div>${card('', '', items.map(txRow).join(''), { tight: true })}`).join('')
      : empty('🔍', 'Ничего нет', q || f.type !== 'all' || f.categoryId ? 'Попробуйте другой фильтр' : 'В этом месяце операций нет')}
  </div>`;
}

// ---------- Анализ ----------

export function analyticsView() {
  const mode = ui.analyticsMode || 'month';
  // Вид — маленькими «таблетками» в одном ряду с фильтрами, а не отдельным большим переключателем
  // Неделя (итоги недели вдвоём) / Месяц / Календарь / Год — всегда на виду, одним рядом (как экраны внутри разделов «Денег»)
  const modes = `<div class="subseg" role="tablist">${[['week', 'Неделя'], ['month', 'Месяц'], ['calendar', 'Календарь'], ['year', 'Год']].map(([v, l]) =>
    `<button data-action="analyticsMode" data-v="${v}" class="${mode === v ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  if (mode === 'calendar') return `<div class="view">${pageSeg('analytics')}${modes}${monthNav('календарь трат')}${calendarView()}</div>`;
  if (mode === 'week') return weekView(`${pageSeg('analytics')}${modes}`);
  if (mode === 'year') return `<div class="view">${pageSeg('analytics')}${modes}${yearView()}</div>`;
  return analyticsMonth(modes);
}

function analyticsMonth(modes) {
  const type = ui.analyticsType || 'expense';
  const scopeF = ui.analyticsScope || 'all';
  const meId = store.me();
  const all = store.transactions();
  const filt = (txs) => txs.filter((t) => t.type === type && (scopeF === 'all'
    || (scopeF === 'shared' ? store.scopeOf(t) === 'shared' : t.person === meId && (type === 'income' || store.scopeOf(t) !== 'shared'))));
  const month = filt(store.inMonth(all, ui.month));
  const prevKey = shiftMonth(ui.month, -1);
  const isCurrent = ui.month === monthKey();
  // Текущий месяц ещё не закончился — сравниваем с теми же днями прошлого, иначе 2 декабря «−70% к ноябрю»
  const upTo = isCurrent ? Math.min(Number(today().slice(8, 10)), daysInMonth(prevKey)) : 31;
  const prevMonth = store.inMonth(all, prevKey).filter((t) => Number(t.date.slice(8, 10)) <= upTo);
  const prevLabel = isCurrent ? `${upTo === 1 ? '1' : `1–${upTo}`} ${monthShort(prevKey)}` : monthShort(prevKey);
  const cats = store.byCategory(month, type);
  const prevCats = new Map(store.byCategory(filt(prevMonth), type).map((c) => [c.id, c.total]));
  const total = cats.reduce((s, c) => s + c.total, 0);
  const prevTotal = [...prevCats.values()].reduce((s, v) => s + v, 0);
  const diff = prevTotal ? Math.round(((total - prevTotal) / prevTotal) * 100) : null;
  const bad = (x) => (type === 'expense' ? x > 0 : x < 0);
  const series = Array.from({ length: 6 }, (_, i) => shiftMonth(ui.month, i - 5)).map((k) => ({ k, ...store.totals(store.inMonth(all, k)) }));
  const dim = daysInMonth(ui.month);
  const days = Array(dim).fill(0);
  for (const t of month) days[parseDate(t.date).getDate() - 1] += t.amount;
  const ins = isCurrent ? insights(meId) : [];
  const chip = (v, label) => `<button class="chip ${scopeF === v ? 'on' : ''}" data-action="analyticsScope" data-v="${v}">${label}</button>`;
  const center = `<span class="small muted">${type === 'expense' ? 'расходы' : 'доходы'}</span><b data-count="${total}" data-compact="1">${money(total, { compact: true })}</b>${diff !== null ? `<span class="small ${bad(diff) ? 'neg' : 'pos'}">${diff > 0 ? '+' : ''}${diff}% к ${prevLabel}</span>` : ''}`;

  const recapBtn = hasRecap(ui.month) ? `<button class="recap-card" data-action="openRecap" data-mk="${ui.month}"><span class="rc-ring"><span>✨</span></span><span class="t"><b>${isCurrent ? 'Месяц пока что' : `Итоги: ${monthTitle(ui.month).toLowerCase()}`}</b><small>в стиле сторис — для двоих</small></span><span class="rc-go">›</span></button>` : '';
  const typeChip = (v, l) => `<button class="chip ${type === v ? 'on' : ''}" data-action="analyticsType" data-type="${v}">${l}</button>`;

  return `<div class="view">
    ${pageSeg('analytics')}
    ${modes}
    ${monthNav('итоги месяца')}
    <div class="chips scroll">${typeChip('expense', 'Расходы')}${typeChip('income', 'Доходы')}<span class="chip-sep"></span>${chip('all', 'Всё')}${chip('shared', 'Общее')}${chip('mine', 'Моё')}</div>
    ${storiesRow([...(isCurrent ? [yearRecapCard(), recapCard()] : []), recapBtn])}
    ${cats.length ? card('', '', `
      <div class="donut-wrap">${donut(cats.map((c) => ({ value: c.total, color: c.cat.color, label: c.cat.name })), { center, size: 210, stroke: 20 })}</div>
      <div>${cats.map((c) => {
        const pv = prevCats.get(c.id);
        const ch = pv ? Math.round(((c.total - pv) / pv) * 100) : null;
        return `<button class="item" style="padding:9px 0" data-action="filterCat" data-id="${esc(c.id)}">
          <span class="em sm">${esc(c.cat.icon)}</span>
          <span class="t"><b>${esc(c.cat.name)}</b><small>${pct(c.total, total)}%${ch !== null && Math.abs(ch) >= 5 ? ` · <span class="${bad(ch) ? 'neg' : 'pos'}">${ch > 0 ? '↑' : '↓'}${Math.abs(ch)}%</span>` : ''}</small></span>
          <span class="v num">${money(c.total, { compact: true })}</span></button>`;
      }).join('')}</div>`) : empty('📊', 'Нет данных', `За ${monthTitle(ui.month).toLowerCase()} ничего нет`)}
    ${type === 'expense' ? leaksCard(month, filt(prevMonth), isCurrent ? Math.min(Number(today().slice(8, 10)), dim) : dim, prevLabel) : ''}
    ${type === 'expense' && scopeF === 'all' ? splitCard(ui.month) : ''}
    ${aiCard()}
    ${ins.length ? `<div class="section-title"><span>Подсказки</span></div><div class="insight-list">${ins.slice(0, 5).map((x) => insightCard(x, 'noop')).join('')}</div>` : ''}
    ${cats.length ? card('По дням', '', dayBars(days, { color: type === 'expense' ? 'var(--expense)' : 'var(--income)', todayIndex: isCurrent ? new Date().getDate() - 1 : -1, mk: ui.month })) : ''}
    ${card('Полгода', '', `
      ${bars(series.map((s) => ({ label: monthShort(s.k), values: [s.income, s.expense] })), [{ color: 'var(--income)', name: 'Доходы' }, { color: 'var(--accent)', name: 'Расходы' }], { active: 5 })}
      <div class="row gap" style="justify-content:center"><span class="legend-dot"><i class="dot" style="background:var(--income)"></i>доходы</span><span class="legend-dot"><i class="dot" style="background:var(--accent)"></i>расходы</span></div>`)}
  </div>`;
}

/** «Без сигарет»: сколько дней и сколько денег не ушло на сигареты (настраивается в Настройках, видно на главной). */
export function smokeCard() {
  const sm = store.smokeStats();
  if (!sm) return '';
  return card('', '', `<button class="item" data-action="go" data-to="settings/smoke">
    <span class="em">🚭</span><span class="t"><b>Без сигарет ${sm.days} ${plural(sm.days, 'день', 'дня', 'дней')}</b><small>столько не ушло на сигареты</small></span>
    <span class="v num pos">+${money(sm.saved, { compact: true })}</span></button>`, { tight: true });
}

/** «Куда утекло»: мелочи до 30 zł и сколько это в год, где тратим чаще всего, самый дорогой день недели. */
function leaksCard(month, prev, days, prevLabel) {
  const l = leaks(month, { prev, mk: ui.month, days });
  if (!l.total) return '';
  const s = l.small;
  const cmp = s.prev ? Math.round(((s.total - s.prev) / s.prev) * 100) : null;
  return card('🕳️ Куда утекло', '', `
    ${s.count ? `<div class="leak-head"><b class="num">${money(s.total, { compact: true })}</b><span>на мелочи до ${SMALL} zł · ${s.count} ${plural(s.count, 'покупка', 'покупки', 'покупок')}</span></div>
    <p class="small muted">${Math.round(s.share * 100)}% всех трат${cmp !== null && Math.abs(cmp) >= 5 ? ` · <span class="${cmp > 0 ? 'neg' : 'pos'}">${cmp > 0 ? '+' : ''}${cmp}% к ${prevLabel}</span>` : ''}.${s.perYear != null ? ` Если так и дальше — <b>≈ ${money(s.perYear, { compact: true })} в год</b>.` : ''}</p>` : ''}
    ${l.places.length ? `<div class="leak-sub">Где тратите больше всего</div>${l.places.map((p) => `
      <button class="item" style="padding:8px 0" data-action="searchNote" data-q="${esc(p.name)}">
        <span class="em sm">${esc(p.cat.icon)}</span>
        <span class="t"><b>${esc(p.name)}</b><small>${p.count} ${plural(p.count, 'раз', 'раза', 'раз')}${p.perYear != null ? ` · ≈ ${money(p.perYear, { compact: true })} в год` : ''}</small></span>
        <span class="v num">${money(p.total, { compact: true })}</span></button>`).join('')}`
      : `<p class="small dim">💡 Пишите в заметке название магазина (Biedronka, Żabka, KFC) — и здесь будет видно, где тратите чаще всего.</p>`}
    ${l.weekday ? `<p class="small leak-dow">📅 ${l.weekday.name[0].toUpperCase() + l.weekday.name.slice(1)} тратите больше всего: в среднем <b>${money(l.weekday.avg, { compact: true })}</b> за день, обычный день — ${money(l.weekday.usual, { compact: true })}.</p>` : ''}
    <p class="small dim">Траты были в ${l.daysWith} ${plural(l.daysWith, 'день', 'дня', 'дней')} из ${l.days}. Регулярные платежи и долги сюда не входят.</p>`);
}

function aiCard() {
  const r = savedReview(ui.month);
  const when = r ? new Date(r.at).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
  // разбора ещё нет — одна строка-кнопка, а не целая карточка с объяснением
  if (!r) return `<button class="item ai-row" data-action="aiReview" data-k="${ui.month}" ${ui.aiLoading ? 'disabled' : ''}><span class="em sm">✦</span><span class="t"><b>${ui.aiLoading ? 'ИИ думает…' : 'Разбор месяца от ИИ'}</b><small>что получается хорошо и что поправить</small></span><span class="rc-go">›</span></button>`;
  const btn = ui.aiLoading
    ? `<button class="btn ghost full" disabled>✦ ИИ думает…</button>`
    : `<button class="btn ghost full" data-action="aiReview" data-k="${ui.month}">✦ Обновить разбор</button>`;
  return card('✦ Разбор от ИИ', `<span class="small dim">${when}</span>`, `
    <div class="ai-text">${esc(r.text).split(/\r?\n/).filter((l) => l.trim()).map((l) => `<p>${l}</p>`).join('')}</div>
    ${btn}`);
}
