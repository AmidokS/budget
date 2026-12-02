// Экран «Доходы» (#/money/income): сколько каждый получает в месяц, из каких источников и в какие дни.
// Для дохода из нескольких источников можно включить «считать бюджет по истории». Расчёты — в income.js.

import * as store from './store.js';
import { icon } from './ui.js';
import { card, bar, heroNum, empty } from './view-kit.js';
import { incomeStats, incomeAuto } from './income.js';
import { monthName } from './path.js';
import { esc, money, plural, monthKey } from './utils.js';

const short = (n) => money(n, { compact: true });
const back = (to, title) => `<div class="row gap"><button class="icon-btn" data-action="back" data-to="${to}" aria-label="Назад">${icon('left')}</button><h2 style="font-size:20px;font-weight:720">${title}</h2></div>`;
const pct = (x) => Math.round(x * 100);
/** «15 и 30 числа», «13–15 и 28–30 числа», «в разные дни». */
const days = (g) => (!g ? 'в разные дни' : `${g.map((x) => (x.from === x.to ? x.from : `${x.from}–${x.to}`)).join(g.length === 2 ? ' и ' : ', ')} числа`);

function personCard(p) {
  const h = incomeStats(p.id);
  const auto = incomeAuto(p.id);
  const name = esc(p.name);
  if (!h.n) {
    return card(name, '', `<p class="small dim" style="padding:2px 0 8px">Пока нет доходов за прошлые месяцы. Вносите всё, что приходит — зарплату, подработку, переводы, — и через месяц здесь будет видно, сколько обычно выходит.</p>`);
  }
  const spread = h.max - h.min;
  const steady = h.avg > 0 && spread <= h.avg * 0.15;
  const maxM = Math.max(...h.months.map((m) => m.total), 1);
  return card(name, `<span class="small dim">≈ ${short(h.avg)} в месяц</span>`, `
    <div class="inc-months">${h.months.map((m) => `<div class="inc-m"><span>${monthName(m.mk)}</span>${bar(m.total, maxM, { thin: true, warnAt: 2 })}<b class="num">${short(m.total)}</b></div>`).join('')}</div>
    <p class="small ${steady ? 'pos' : 'muted'}" style="margin:6px 0 2px">${h.n === 1 ? 'Пока только один месяц — это примерно.'
      : steady ? (h.min === h.max ? `Стабильно: ${short(h.min)} каждый месяц.` : `Стабильно: от ${short(h.min)} до ${short(h.max)}.`) : `Скачет: от ${short(h.min)} до ${short(h.max)} в месяц — поэтому планировать лучше от меньшего.`}${h.rough ? ' Первый месяц учёта неполный.' : ''}</p>
    <div class="leak-sub">Откуда</div>
    ${h.sources.map((x) => `<div class="item inc-src"><span class="em sm">${esc(x.icon)}</span>
      <span class="t"><b>${esc(x.name)}</b><small>${[days(x.days), `${x.count} ${plural(x.count, 'раз', 'раза', 'раз')} за ${h.n} ${plural(h.n, 'месяц', 'месяца', 'месяцев')}`, x.notes.length ? esc(x.notes.join(', ')) : ''].filter(Boolean).join(' · ')}</small></span>
      <span class="v num">${short(x.perMonth)}<small>${h.sources.length > 1 ? `${pct(x.share)}% · ` : ''}в месяц</small></span></div>`).join('')}
    <div class="inc-plan">
      <div><b>Надёжно закладывать: ≈ ${short(h.plan)} в месяц</b>
        <small>${auto ? `Так и считает бюджет месяца: ${h.got ? `уже пришло ${short(h.got)}, ` : ''}ещё ожидается ≈ ${short(h.left)}.` : 'Не больше среднего — чтобы не планировать деньги, которых может не быть.'}</small></div>
      <div class="set-row"><span>Считать доход в бюджете по истории<small class="dim" style="display:block;font-weight:500">${auto ? 'Включено: сумма в настройках зарплаты не нужна' : 'Удобно, когда источников несколько и сумма каждый раз разная'}</small></span>
        <label class="switch"><input type="checkbox" data-income-auto="${p.id}" ${auto ? 'checked' : ''}><span></span></label></div>
    </div>`);
}

export function incomeView() {
  const people = store.shared().people;
  const all = people.map((p) => incomeStats(p.id));
  if (!all.some((h) => h.n)) {
    return `<div class="view">${back('money/budget', '💰 Доходы')}
      ${empty('💰', 'Пока мало данных', 'Здесь будет видно, сколько каждый получает в месяц, из каких источников и в какие дни. Вносите все доходы — и через месяц появится разбор.')}</div>`;
  }
  const total = all.reduce((s, h) => s + h.avg, 0);
  const plan = all.reduce((s, h) => s + h.plan, 0);
  const got = all.reduce((s, h) => s + h.got, 0);
  const n = Math.max(...all.map((h) => h.n));
  return `<div class="view">
    ${back('money/budget', '💰 Доходы')}
    <div class="hero">
      <div class="hero-lbl">Семья в среднем в месяц</div>
      ${heroNum(total)}
      <div class="hero-sub">по ${n} ${plural(n, 'месяцу', 'месяцам', 'месяцам')} · надёжно закладывать ≈ ${short(plan)}${got ? ` · на ${monthName(monthKey())} уже пришло ${short(got)}` : ''}</div>
      ${people.length > 1 && total > 0 ? `<div class="inc-split">${people.map((p, i) => `<span style="flex:${Math.max(all[i].avg, 0.0001)};background:${esc(p.color || 'var(--accent)')}"></span>`).join('')}</div>
        <div class="small dim">${people.map((p, i) => `${esc(p.name)} — ${pct(all[i].avg / total)}%`).join(' · ')}</div>` : ''}
    </div>
    ${people.map(personCard).join('')}
    <p class="hint">💡 Зарплата в последнюю неделю месяца (30-го, 28-го…) — это деньги на следующий месяц: здесь и в бюджете она считается за него. Считает само приложение по вашим операциям — точно, без догадок.</p>
  </div>`;
}
