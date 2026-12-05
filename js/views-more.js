// Дополнительные экраны: прогноз денег, календарь, «год в цифрах», желания, подписки.

import * as store from './store.js';
import { ui, icon } from './ui.js';
import { card, bar, txRow } from './view-kit.js';
import { lineChart } from './charts.js';
import * as x from './extras.js';
import { hasYearRecap } from './recap.js';
import { esc, money, currencySign, monthTitle, shortDate, plural, monthGen, inputValue } from './utils.js';

const back = (to, title) => `<div class="row gap"><button class="icon-btn" data-action="back" data-to="${to}" aria-label="Назад">${icon('left')}</button><h2 style="font-size:20px;font-weight:720">${title}</h2></div>`;
const monthName = (iso) => `${monthTitle(iso.slice(0, 7)).toLowerCase()}${monthTitle(iso.slice(0, 7)).includes(' ') ? '' : ' ' + iso.slice(0, 4)}`;

// ---------- Прогноз ----------

/** Маленькая карточка прогноза для экрана «Деньги». */
export function forecastCard() {
  const f = x.forecast({ days: 60 });
  const in30 = f.points[30];
  const warn = f.min.value < 0;
  return card('Прогноз', `<button class="link" data-action="go" data-to="money/forecast">Подробнее</button>`, `
    <button class="plain" data-action="go" data-to="money/forecast" style="text-align:left">
      ${lineChart(f.points, { height: 90, marks: warn ? [{ date: f.min.date, color: 'var(--expense)' }] : [] })}
    </button>
    <div class="row between small"><span class="muted">Через 30 дней</span><b class="num ${in30.value < 0 ? 'neg' : ''}">≈ ${money(in30.value, { compact: true })}</b></div>
    ${warn ? `<p class="small neg">⚠️ ${shortDate(f.min.date)} может уйти в минус: ${money(f.min.value, { compact: true })}</p>`
      : `<p class="small dim">Самое «тонкое» место — ${shortDate(f.min.date)}: ${money(f.min.value, { compact: true })}</p>`}`);
}

export function forecastView() {
  const fc = ui.fc || (ui.fc = { save: 0, cut: 0, days: 90 });
  const f = x.forecast(fc);
  const base = fc.save || fc.cut ? x.forecast({ days: fc.days }) : null;
  const goals = store.goals().filter((g) => store.goalSaved(g) < g.target);
  const evs = f.events.slice(0, 12);
  const num = (k, v, suffix) => `<input class="mini-input num" inputmode="decimal" data-fc="${k}" value="${v || ''}" placeholder="0" aria-label="${suffix}">`;
  return `<div class="view">
    ${back('money', 'Прогноз денег')}
    <div class="hero">
      <div class="hero-lbl">Через ${fc.days} дней будет примерно</div>
      <div class="hero-num ${f.end.value < 0 ? 'neg' : ''}">${money(f.end.value, { compact: true }).replace(` ${currencySign()}`, '')}<span class="cur"> ${currencySign()}</span></div>
      <div class="hero-sub">сейчас ${money(f.start, { compact: true })}${base ? ` · без изменений было бы ${money(base.end.value, { compact: true })}` : ''}</div>
    </div>
    <div class="seg full">${[30, 90, 180].map((d) => `<button data-action="fcDays" data-v="${d}" class="${fc.days === d ? 'on' : ''}">${d === 30 ? 'Месяц' : d === 90 ? '3 месяца' : 'Полгода'}</button>`).join('')}</div>
    ${card('', '', `${lineChart(f.points, { height: 170, marks: [{ date: f.min.date, color: f.min.value < 0 ? 'var(--expense)' : 'var(--warn)' }] })}
      <p class="small ${f.min.value < 0 ? 'neg' : 'muted'}">${f.min.value < 0 ? '⚠️ ' : ''}Самое «тонкое» место — ${shortDate(f.min.date)}: ${money(f.min.value, { compact: true })}</p>
      <p class="small dim">Считается от денег во всех кошельках: ожидаемые зарплаты (по средней прошлых), регулярные платежи и кредиты, плюс обычные траты ≈ ${money(f.burn, { compact: true })} в день.</p>`)}
    ${card('А что если…', '', `
      <div class="set-row"><span>Откладывать в месяц, ${currencySign()}</span>${num('save', fc.save ? inputValue(fc.save) : '', 'откладывать')}</div>
      <div class="set-row"><span>Тратить меньше, %</span>${num('cut', fc.cut, 'сократить траты')}</div>
      ${goals.length && fc.save > 0 ? goals.map((g) => {
        const eta = x.goalEta(g, fc.save);
        return `<div class="row between small"><span>${esc(g.icon || '🎯')} ${esc(g.name)}</span><b>${eta ? (eta.months ? `через ${eta.months} мес. · ${monthName(eta.date)}` : 'уже накоплено') : '—'}</b></div>`;
      }).join('') : `<p class="small dim">${goals.length ? 'Введите сумму — покажу, когда накопится на каждую цель.' : 'Добавьте цель в «Деньгах» — покажу, когда на неё накопится.'}</p>`}`)}
    ${evs.length ? card('Что впереди', '', evs.map((e) => `<div class="item" style="padding:9px 18px"><span class="em sm">${e.kind === 'salary' ? '💼' : e.kind === 'loan' ? '🏦' : '🔁'}</span>
      <span class="t"><b>${esc(e.label)}</b><small>${shortDate(e.date)}${e.estimate ? ' · примерно' : ''}</small></span>
      <span class="v num ${e.amount > 0 ? 'pos' : ''}">${money(e.amount, { sign: true, compact: true })}</span></div>`).join(''), { tight: true }) : ''}
  </div>`;
}

// ---------- Подписки ----------

export function subscriptionsCard() {
  // жильё, коммуналка и т. п. — не подписка: отменять нечего. Уже записанные в регулярные — и так в списке выше,
  // а не записанные — предлагаем добавить в обязательные, чтобы бюджет учитывал их заранее
  const all = x.findSubscriptions();
  const fixedLike = all.filter((v) => v.must && !v.rec);
  const subs = all.filter((v) => !v.must);
  if (!subs.length && !fixedLike.length) return '';
  const yearly = subs.reduce((s, v) => s + v.yearly, 0);
  const row = (v) => `<div class="item" style="padding:9px 18px"><span class="em sm">${esc(v.icon)}</span>
      <span class="t"><b>${esc(v.name)}</b><small>последний раз ${shortDate(v.last)}</small></span>
      <span class="v num">${money(v.monthly, { compact: true })}<small>${money(v.yearly, { compact: true })} в год</small></span></div>`;
  return (subs.length ? card('Подписки и регулярное', `<span class="small dim">${money(yearly, { compact: true })} в год</span>`, subs.slice(0, 6).map(row).join('')
    + `<p class="small dim" style="padding:4px 18px 10px">Нашёл по операциям, которые повторяются каждый месяц на одну и ту же сумму. Есть что отменить?</p>`, { tight: true }) : '')
    + (fixedLike.length ? card('Похоже на обязательные', '', fixedLike.slice(0, 4).map(row).join('')
    + `<p class="small dim" style="padding:4px 18px 6px">Платится каждый месяц, но не записано в регулярные. Добавьте — и бюджет и «до зарплаты» будут учитывать это заранее.</p>
      <div style="padding:0 18px 14px"><button class="btn sm primary" data-action="newRec">+ В обязательные</button></div>`, { tight: true }) : '');
}

// ---------- Календарь ----------

export function calendarView() {
  const mk = ui.month;
  const c = x.calendarMonth(mk);
  const t = new Date();
  const todayIso = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
  const cells = Array(c.firstDow).fill('<span></span>').concat(c.days.map((d) => {
    const k = d.expense / c.max;
    const bg = d.expense ? `background:rgba(199,232,90,${(0.12 + k * 0.6).toFixed(2)});${k > 0.55 ? 'color:#111;' : ''}` : '';
    const ev = d.events.length ? `<i class="cal-ev ${d.events.some((e) => e.amount > 0) ? 'in' : 'out'}"></i>` : '';
    return `<button class="cal-cell ${d.date === todayIso ? 'today' : ''}" style="${bg}" data-action="calDay" data-date="${d.date}">
      <b>${d.day}</b>${d.expense ? `<small>${money(d.expense, { compact: true }).replace(` ${currencySign()}`, '')}</small>` : ''}${ev}</button>`;
  }));
  const sel = ui.calDay && ui.calDay.startsWith(mk) ? c.days[Number(ui.calDay.slice(8)) - 1] : null;
  const dayTx = sel ? store.transactions().filter((t) => t.date === sel.date) : [];
  const top = [...c.days].sort((a, b) => b.expense - a.expense)[0];
  const quiet = c.days.filter((d) => d.date <= todayIso && !d.expense).length;
  return `
    <div class="card" style="padding:12px">
      <div class="cal-head">${['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map((d) => `<span>${d}</span>`).join('')}</div>
      <div class="cal-grid">${cells.join('')}</div>
      <div class="row gap small muted" style="justify-content:center;flex-wrap:wrap"><span class="legend-dot"><i class="dot" style="background:var(--accent)"></i>чем ярче — тем больше трат</span><span class="legend-dot"><i class="cal-ev in" style="position:static"></i>доход</span><span class="legend-dot"><i class="cal-ev out" style="position:static"></i>платёж</span></div>
    </div>
    <div class="tiles">
      <div class="tile"><span class="l">Самый дорогой день</span><span class="v">${top?.expense ? `${top.day} ${monthGen(Number(mk.slice(5)) - 1)}` : '—'}</span><span class="s">${top?.expense ? money(top.expense, { compact: true }) : ''}</span></div>
      <div class="tile"><span class="l">Дней без трат</span><span class="v">${quiet}</span><span class="s">${quiet >= 5 ? 'отлично!' : ''}</span></div>
    </div>
    ${sel ? card(`${sel.day} ${monthGen(Number(mk.slice(5)) - 1)}`, `<span class="small dim">${sel.expense ? money(sel.expense, { compact: true }) : ''}</span>`,
      (dayTx.length ? dayTx.map((t) => txRow(t)).join('') : '')
      + (sel.events.length ? sel.events.map((e) => `<div class="item" style="padding:9px 18px"><span class="em sm">${e.kind === 'salary' ? '💼' : e.kind === 'loan' ? '🏦' : '🔁'}</span><span class="t"><b>${esc(e.label)}</b><small>запланировано${e.estimate ? ', примерно' : ''}</small></span><span class="v num ${e.amount > 0 ? 'pos' : ''}">${money(e.amount, { sign: true, compact: true })}</span></div>`).join('') : '')
      + (!dayTx.length && !sel.events.length ? '<p class="lead" style="padding:4px 18px 12px">В этот день ничего нет</p>' : ''), { tight: true }) : ''}`;
}

// ---------- Год в цифрах ----------

export function yearView() {
  const years = x.yearsWithData();
  const year = ui.year || years[0] || String(new Date().getFullYear());
  const s = x.yearStats(year);
  if (!s.count) return `<div class="empty"><span class="em">📅</span><h3>Пока нечего показать</h3><p>Когда наберётся история операций, здесь появится итог года.</p></div>`;
  const big = (emoji, label, value, sub = '') => `<div class="wrap-card"><span class="wrap-emoji">${emoji}</span><span class="small muted">${label}</span><b class="wrap-num">${value}</b>${sub ? `<span class="small dim">${sub}</span>` : ''}</div>`;
  return `
    ${years.length > 1 ? `<div class="chips">${years.map((y) => `<button class="chip ${y === year ? 'on' : ''}" data-action="setYear" data-v="${y}">${y}</button>`).join('')}</div>` : ''}
    <div class="hero">
      <div class="hero-lbl">Ваш ${year} год</div>
      <div class="hero-num ${s.net < 0 ? 'neg' : ''}">${money(s.net, { compact: true, sign: true }).replace(` ${currencySign()}`, '')}<span class="cur"> ${currencySign()}</span></div>
      <div class="hero-sub">${s.net >= 0 ? 'осталось' : 'потрачено больше'} · доходы ${money(s.income, { compact: true })}, расходы ${money(s.expense, { compact: true })}</div>
    </div>
    ${hasYearRecap(year) ? `<button class="recap-card year" data-action="openYearRecap" data-y="${year}">
      <span class="rc-ring"><span>🎆</span></span>
      <span class="t"><b>Итоги ${year} историей</b><small>${s.isCurrent ? `пока за ${s.months.length} ${plural(s.months.length, 'месяц', 'месяца', 'месяцев')}` : 'весь год за минуту'}</small></span>
      <span class="rc-go">›</span></button>` : ''}
    <div class="wrap-grid">
      ${big('🧾', 'Операций за год', s.count, `трат было в ${s.daysWithSpend} ${plural(s.daysWithSpend, 'день', 'дня', 'дней')}`)}
      ${s.topCats[0] ? big(s.topCats[0].cat.icon, 'Главная статья', esc(s.topCats[0].cat.name), money(s.topCats[0].total, { compact: true })) : ''}
      ${s.bestMonth ? big('🏆', 'Самый экономный месяц', monthTitle(s.bestMonth.k), money(s.bestMonth.expense, { compact: true })) : ''}
      ${s.worstMonth ? big('🔥', 'Самый дорогой месяц', monthTitle(s.worstMonth.k), money(s.worstMonth.expense, { compact: true })) : ''}
      ${s.topPlaces[0] ? big('📍', 'Чаще всего', esc(s.topPlaces[0][0]), `${s.topPlaces[0][1]} ${plural(s.topPlaces[0][1], 'раз', 'раза', 'раз')}`) : ''}
      ${big('📆', 'Самый «тратный» день недели', s.priciestDow)}
      ${s.biggest ? big('💎', 'Самая крупная покупка', money(s.biggest.amount, { compact: true }), esc(s.biggest.note || store.categoryOf(s.biggest).name)) : ''}
      ${s.goalIn > 0 ? big('🎯', 'Отложено в цели', money(s.goalIn, { compact: true })) : ''}
      ${s.smokeDays ? big('🚭', 'Дней без сигарет', s.smokeDays, `сэкономлено ${money(s.smokeSaved, { compact: true })}`) : ''}
    </div>
    ${card('Кто сколько', '', s.byPerson.map(({ p, expense, personal }) => `<div class="row between"><span>${esc(p.name)}</span><span class="small muted">всего ${money(expense, { compact: true })} · личное ${money(personal, { compact: true })}</span></div>`).join(''))}
    ${s.topCats.length > 1 ? card('Топ категорий', '', s.topCats.map((c, i) => `<div><div class="row between small" style="margin-bottom:6px"><span>${['🥇', '🥈', '🥉'][i]} ${esc(c.cat.icon)} ${esc(c.cat.name)}</span><b class="num">${money(c.total, { compact: true })}</b></div>${bar(c.total, s.topCats[0].total, { warnAt: 2, thin: true })}</div>`).join('')) : ''}`;
}
