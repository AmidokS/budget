// «Итоги месяца» и «Итоги года» для двоих: короткая история в стиле сторис.
// Листается касанием (справа — дальше, слева — назад), сама идёт дальше через несколько секунд,
// удержание пальца — пауза, свайп вниз — закрыть.

import * as store from './store.js';
import { haptic } from './ui.js';
import { calendarMonth, yearStats } from './extras.js';
import { esc, money, monthTitle, monthGen, monthKey, shiftMonth, daysInMonth, plural, today } from './utils.js';

const SLIDE_MS = 6500;
const mGen = (mk) => monthGen(Number(mk.slice(5)) - 1);          // «ноября»
const mName = (mk) => monthTitle(mk).replace(/\s\d{4}$/, '');   // «Ноябрь»
const PREP = ['январе', 'феврале', 'марте', 'апреле', 'мае', 'июне', 'июле', 'августе', 'сентябре', 'октябре', 'ноябре', 'декабре'];
const mPrep = (mk) => PREP[Number(mk.slice(5)) - 1];          // «в ноябре»
const m = (n) => money(n, { compact: Math.abs(n) >= 10000 });

/** Все цифры месяца, из которых собирается история. */
export function monthRecap(mk) {
  const all = store.list('transactions');
  const txs = store.inMonth(all, mk);
  const prevK = shiftMonth(mk, -1);
  const t = store.totals(txs);
  const prev = store.totals(store.inMonth(all, prevK));
  const cats = store.byCategory(txs).slice(0, 3);
  const people = store.shared().people;
  const pot = store.potContributions(mk);
  const isCurrent = mk === monthKey();
  const lastDay = isCurrent ? Number(today().slice(8)) : daysInMonth(mk);

  const pocket = people.map((p) => {
    const allowance = store.pocketAvailable(p.id, mk);
    const spent = store.pocketSpent(p.id, mk);
    return { p, allowance, spent, left: Math.round((allowance - spent) * 100) / 100 };
  }).filter((x) => x.allowance > 0 || x.spent > 0);

  const cal = calendarMonth(mk);
  const daysUpTo = cal.days.slice(0, lastDay);
  const noSpend = daysUpTo.filter((d) => !d.expense).length;
  const topDay = [...daysUpTo].sort((a, b) => b.expense - a.expense)[0];
  const exp = txs.filter((x) => x.type === 'expense');
  const biggest = [...exp].sort((a, b) => b.amount - a.amount)[0] || null;

  // без сигарет — сколько дней этого месяца
  const sm = store.shared().smoke;
  let smokeDays = 0;
  if (sm.since) {
    const from = sm.since > `${mk}-01` ? Number(sm.since.slice(8)) : 1;
    if (sm.since.slice(0, 7) <= mk) smokeDays = Math.max(0, lastDay - from + 1);
  }

  const wishSaved = txs.filter((x) => x.type === 'goal' && x.wishId).reduce((s, x) => s + x.amount, 0);
  const wishesDone = store.wishes().filter((w) => w.done && w.doneAt && monthKey(new Date(w.doneAt)) === mk);
  const goalSaved = txs.filter((x) => x.type === 'goal' && !x.wishId).reduce((s, x) => s + x.amount, 0);

  return {
    mk, isCurrent, people, t, prev, cats, pocket, pot, noSpend, lastDay, topDay, biggest, count: txs.length,
    smoke: smokeDays ? { days: smokeDays, saved: Math.round(smokeDays * (sm.perDay || 0)) } : null,
    wishSaved: Math.round(wishSaved * 100) / 100, wishesDone, goalSaved: Math.round(goalSaved * 100) / 100,
    change: prev.expense > 0 ? Math.round(((t.expense - prev.expense) / prev.expense) * 100) : null,
  };
}

/** Есть ли что показать (хотя бы несколько операций). */
export const hasRecap = (mk) => store.inMonth(store.list('transactions'), mk).length >= 3;

// ---------- Слайды ----------

function slides(r) {
  const names = r.people.map((p) => esc(p.name)).join(' & ');
  const out = [];
  const big = (v, cls = '') => `<div class="st-big ${cls}">${v}</div>`;

  out.push({ bg: 'g1', html: `
    <div class="st-emoji">✨</div>
    <div class="st-kicker">${r.isCurrent ? 'пока что' : 'итоги месяца'}</div>
    ${big(mName(r.mk))}
    <p class="st-text">${names}</p>
    <p class="st-dim">${r.count} ${plural(r.count, 'операция', 'операции', 'операций')} за месяц. Посмотрим, как прошло 👀</p>` });

  const saved = r.t.income - r.t.expense;
  out.push({ bg: 'g2', html: `
    <div class="st-kicker">вместе потратили</div>
    ${big(m(r.t.expense))}
    ${r.change != null ? `<p class="st-text">${r.change <= 0 ? `на ${Math.abs(r.change)}% меньше, чем в ${mPrep(shiftMonth(r.mk, -1))} 👏` : `на ${r.change}% больше, чем в ${mPrep(shiftMonth(r.mk, -1))}`}</p>` : ''}
    ${r.t.income ? `<div class="st-row"><span>Пришло</span><b>${m(r.t.income)}</b></div>
    <div class="st-row"><span>${saved >= 0 ? 'Осталось в плюсе' : 'Ушли в минус'}</span><b class="${saved >= 0 ? 'pos' : 'neg'}">${m(Math.abs(saved))}</b></div>` : ''}` });

  if (r.cats.length) {
    const [c1, ...rest] = r.cats;
    out.push({ bg: 'g3', html: `
      <div class="st-kicker">больше всего ушло на</div>
      <div class="st-emoji xl">${esc(c1.cat.icon)}</div>
      ${big(esc(c1.cat.name), 'md')}
      <p class="st-text">${m(c1.total)} · ${Math.round((c1.total / Math.max(1, r.t.expense)) * 100)}% всех трат</p>
      ${rest.map((c, i) => `<div class="st-row"><span>${i + 2}. ${esc(c.cat.icon)} ${esc(c.cat.name)}</span><b>${m(c.total)}</b></div>`).join('')}` });
  }

  if (r.pocket.length) {
    out.push({ bg: 'g4', html: `
      <div class="st-kicker">карманные</div>
      ${r.pocket.map((x) => {
        const p = x.allowance > 0 ? Math.min(100, (x.spent / x.allowance) * 100) : 100;
        return `<div class="st-person">
          <div class="st-row"><span>${esc(x.p.name)}</span><b>${m(x.spent)}${x.allowance ? ` <small>из ${m(x.allowance)}</small>` : ''}</b></div>
          <div class="st-bar"><i style="width:${p}%"></i></div>
          <p class="st-dim">${x.left >= 0 ? `${r.isCurrent ? 'пока осталось' : 'переходит дальше'} +${m(x.left)} 🎈` : `перерасход ${m(-x.left)}`}</p>
        </div>`;
      }).join('')}` });
  }

  const potList = r.people.filter((p) => (r.pot[p.id] || 0) > 0);
  if (potList.length) {
    const total = potList.reduce((s, p) => s + r.pot[p.id], 0);
    out.push({ bg: 'g5', html: `
      <div class="st-emoji">🫙</div>
      <div class="st-kicker">потрачено на общее</div>
      ${big(m(total))}
      ${potList.map((p) => `<div class="st-row"><span>${esc(p.name)}</span><b>${m(r.pot[p.id])} · ${Math.round((r.pot[p.id] / total) * 100)}%</b></div>`).join('')}
      <p class="st-dim">квартира, продукты и всё общее</p>` });
  }

  if (r.smoke) {
    out.push({ bg: 'g6', html: `
      <div class="st-emoji xl">🚭</div>
      ${big(`${r.smoke.days} ${plural(r.smoke.days, 'день', 'дня', 'дней')}`)}
      <p class="st-text">без сигарет в ${mPrep(r.mk)}</p>
      ${r.smoke.saved ? `<div class="st-row"><span>Это в карманных</span><b class="pos">+${m(r.smoke.saved)}</b></div>` : ''}
      <p class="st-dim">Так держать 💪</p>` });
  }

  if (r.wishSaved > 0 || r.wishesDone.length || r.goalSaved > 0) {
    out.push({ bg: 'g7', html: `
      <div class="st-emoji">🎁</div>
      <div class="st-kicker">мечты и цели</div>
      ${r.wishSaved > 0 ? `<div class="st-row"><span>🐷 Отложили на желания</span><b>${m(r.wishSaved)}</b></div>` : ''}
      ${r.goalSaved > 0 ? `<div class="st-row"><span>🎯 Отложили на цели</span><b>${m(r.goalSaved)}</b></div>` : ''}
      ${r.wishesDone.length ? `<p class="st-text">Исполнилось:</p>${r.wishesDone.slice(0, 4).map((w) => `<div class="st-row"><span>✅ ${esc(w.name)}</span><b>${w.price ? m(w.price) : ''}</b></div>`).join('')}` : ''}` });
  }

  out.push({ bg: 'g8', html: `
    <div class="st-kicker">по дням</div>
    ${big(`${r.noSpend}`)}
    <p class="st-text">${plural(r.noSpend, 'день', 'дня', 'дней')} без трат${r.noSpend >= 7 ? ' — отлично!' : ''}</p>
    ${r.topDay?.expense ? `<div class="st-row"><span>Самый дорогой день</span><b>${r.topDay.day} ${mGen(r.mk)} · ${m(r.topDay.expense)}</b></div>` : ''}
    ${r.biggest ? `<div class="st-row"><span>Самая крупная трата</span><b>${esc(r.biggest.note || store.categoryOf(r.biggest).name)} · ${m(r.biggest.amount)}</b></div>` : ''}` });

  out.push({ bg: 'g1', html: `
    <div class="st-emoji xl">💛</div>
    ${big(r.isCurrent ? 'Месяц ещё идёт' : 'Вот такой месяц', 'md')}
    <p class="st-text">${r.isCurrent ? 'Загляните 1-го числа — будут полные итоги.' : 'Спасибо, что ведёте бюджет вместе.'}</p>
    <button class="st-btn" data-st-close>Закрыть</button>` });
  return out;
}

// ---------- Итоги года ----------

/** Есть ли что показать за год (хотя бы месяц-другой записей). */
const DOW_ON = { воскресенье: 'в воскресенье', понедельник: 'в понедельник', вторник: 'во вторник', среда: 'в среду', четверг: 'в четверг', пятница: 'в пятницу', суббота: 'в субботу' };

export const hasYearRecap = (year) => store.list('transactions').filter((t) => t.date?.startsWith(String(year))).length >= 30;

function yearSlides(s) {
  const people = store.shared().people;
  const names = people.map((p) => esc(p.name)).join(' & ');
  const big = (v, cls = '') => `<div class="st-big ${cls}">${v}</div>`;
  const row = (l, v, cls = '') => `<div class="st-row"><span>${l}</span><b class="${cls}">${v}</b></div>`;
  const mTitle = (k) => mName(k);
  const mw = (n) => money(n, { compact: true }); // за год копейки не важны
  const out = [];

  out.push({ bg: 'g1', html: `
    <div class="st-emoji xl">🎆</div>
    <div class="st-kicker">${s.isCurrent ? 'год ещё идёт, но уже можно' : 'итоги года'}</div>
    ${big(s.year)}
    <p class="st-text">${names}</p>
    <p class="st-dim">${s.count} ${plural(s.count, 'операция', 'операции', 'операций')} за ${s.daysTotal} ${plural(s.daysTotal, 'день', 'дня', 'дней')}. Вспомним, как это было 👀</p>` });

  const rate = s.income > 0 ? Math.round((s.net / s.income) * 100) : null;
  out.push({ bg: 'g2', html: `
    <div class="st-kicker">вместе заработали</div>
    ${big(mw(s.income))}
    ${s.incomeByPerson.filter((x) => x.income > 0).map((x) => row(esc(x.p.name), mw(x.income))).join('')}
    ${row('Потратили', mw(s.expense))}
    ${row(s.net >= 0 ? 'Осталось в плюсе' : 'Ушли в минус', mw(Math.abs(s.net)), s.net >= 0 ? 'pos' : 'neg')}
    ${rate != null && rate > 0 ? `<p class="st-text">Это ${rate}% от всех доходов${rate >= 20 ? ' — отличный результат 👏' : ''}</p>` : ''}` });

  if (s.months.length >= 2) {
    const max = Math.max(...s.months.map((x) => x.expense), 1);
    const byK = new Map(s.months.map((x) => [x.k, x]));
    const ks = Array.from({ length: 12 }, (_, i) => `${s.year}-${String(i + 1).padStart(2, '0')}`);
    out.push({ bg: 'g8', html: `
      <div class="st-kicker">год по месяцам · траты</div>
      <div class="st-months">${ks.map((k) => {
        const x = byK.get(k);
        const cls = x && s.worstMonth?.k === k ? 'hi' : x && s.bestMonth?.k === k ? 'lo' : '';
        return `<i class="${cls}" style="height:${x ? Math.max(3, (x.expense / max) * 100) : 0}%"></i>`;
      }).join('')}</div>
      <div class="st-mlabels">${ks.map((k) => `<span>${mTitle(k).slice(0, 1)}</span>`).join('')}</div>
      ${s.bestMonth ? row('🏆 Экономнее всего', `${mTitle(s.bestMonth.k)} · ${mw(s.bestMonth.expense)}`) : ''}
      ${s.worstMonth ? row('🔥 Дороже всего', `${mTitle(s.worstMonth.k)} · ${mw(s.worstMonth.expense)}`) : ''}` });
  }

  if (s.cats.length) {
    const [c1, ...rest] = s.cats;
    out.push({ bg: 'g3', html: `
      <div class="st-kicker">больше всего ушло на</div>
      <div class="st-emoji xl">${esc(c1.cat.icon)}</div>
      ${big(esc(c1.cat.name), 'md')}
      <p class="st-text">${mw(c1.total)} · ${Math.round((c1.total / Math.max(1, s.expense)) * 100)}% всех трат</p>
      ${rest.map((c, i) => row(`${i + 2}. ${esc(c.cat.icon)} ${esc(c.cat.name)}`, mw(c.total))).join('')}` });
  }

  if (s.topPlaces.length || s.biggest) {
    const [p1, ...pRest] = s.topPlaces;
    out.push({ bg: 'g5', html: `
      <div class="st-kicker">любимое место</div>
      ${p1 ? `${big(esc(p1[0]), 'md')}
      <p class="st-text">${p1[1]} ${plural(p1[1], 'раз', 'раза', 'раз')} за год · ${mw(p1[2])}</p>
      ${pRest.map((p) => row(esc(p[0]), `${p[1]} ${plural(p[1], 'раз', 'раза', 'раз')}`)).join('')}` : ''}
      ${s.biggest ? row('💎 Самая крупная покупка', `${esc(s.biggest.note || store.categoryOf(s.biggest).name)} · ${mw(s.biggest.amount)}`) : ''}
      ${row('📆 Больше всего тратите', DOW_ON[s.priciestDow] || s.priciestDow)}` });
  }

  const pp = s.byPerson.filter((x) => x.expense > 0);
  if (pp.length) {
    out.push({ bg: 'g4', html: `
      <div class="st-kicker">кто сколько</div>
      ${pp.map((x) => `<div class="st-person">
        <div class="st-row"><span>${esc(x.p.name)}</span><b>${mw(x.expense)}</b></div>
        <p class="st-dim">на общее ${mw(x.expense - x.personal)} · на себя ${mw(x.personal)}</p>
      </div>`).join('')}
      <p class="st-dim">общее — квартира, продукты и всё, что из котла</p>` });
  }

  if (s.goalIn > 0 || s.wishesDone.length) {
    out.push({ bg: 'g7', html: `
      <div class="st-emoji">🎯</div>
      <div class="st-kicker">мечты и цели</div>
      ${s.goalIn > 0 ? `${big(mw(s.goalIn), 'md')}<p class="st-text">отложили в цели и желания</p>` : ''}
      ${s.wishesDone.length ? `<p class="st-text">Исполнилось ${s.wishesDone.length} ${plural(s.wishesDone.length, 'желание', 'желания', 'желаний')}:</p>
        ${s.wishesDone.slice(0, 4).map((w) => row(`✅ ${esc(w.name)}`, w.price ? mw(w.price) : '')).join('')}` : ''}` });
  }

  if (s.smokeDays) {
    out.push({ bg: 'g6', html: `
      <div class="st-emoji xl">🚭</div>
      ${big(`${s.smokeDays} ${plural(s.smokeDays, 'день', 'дня', 'дней')}`)}
      <p class="st-text">без сигарет в ${s.year} году</p>
      ${s.smokeSaved ? row('Сэкономили', `+${mw(s.smokeSaved)}`, 'pos') : ''}
      <p class="st-dim">Это очень круто 💪</p>` });
  }

  if (s.noSpendDays >= 3) out.push({ bg: 'g8', html: `
    <div class="st-kicker">по дням</div>
    ${big(`${s.noSpendDays}`)}
    <p class="st-text">${plural(s.noSpendDays, 'день', 'дня', 'дней')} совсем без трат из ${s.daysTotal}</p>
    <p class="st-dim">${s.noSpendDays >= s.daysTotal * 0.25 ? 'Каждый четвёртый день — без покупок. Здорово!' : 'Иногда день без покупок — лучший подарок бюджету'}</p>` });

  const top = s.cats.find((c) => c.cat.scope !== 'shared') || s.cats[0];
  out.push({ bg: 'g1', html: `
    <div class="st-emoji xl">💛</div>
    ${big(s.isCurrent ? 'Год ещё идёт' : `Вот такой ${s.year}`, 'md')}
    <p class="st-text">${s.isCurrent ? 'После 31 декабря здесь будут полные итоги.' : 'Спасибо, что ведёте бюджет вместе.'}</p>
    ${top ? `<p class="st-dim">Идея на ${Number(s.year) + 1}: тратить на ${esc(top.cat.name.toLowerCase())} на 10% меньше — это примерно +${mw((top.total / Math.max(1, s.months.length)) * 12 * 0.1)} за год</p>` : ''}
    <button class="st-btn" data-st-close>Закрыть</button>` });
  return out;
}

export function openYearRecap(year) {
  store.setLocal(`yearSeen_${year}`, true);
  openStory(yearSlides(yearStats(year)));
}

/** Карточка на главной: с 20 декабря и весь январь — итоги года. */
export function yearRecapCard() {
  const d = new Date();
  const year = d.getMonth() === 11 && d.getDate() >= 20 ? d.getFullYear() : d.getMonth() === 0 ? d.getFullYear() - 1 : null;
  if (!year || !hasYearRecap(year)) return '';
  const seen = store.getLocal(`yearSeen_${year}`);
  return `<button class="recap-card year ${seen ? 'seen' : ''}" data-action="openYearRecap" data-y="${year}">
    <span class="rc-ring"><span>🎆</span></span>
    <span class="t"><b>Итоги ${year} года</b><small>${seen ? 'посмотреть ещё раз' : 'заработали, потратили, отложили — весь год за минуту'}</small></span>
    <span class="rc-go">›</span></button>`;
}

// ---------- Просмотр ----------

export function openRecap(mk = shiftMonth(monthKey(), -1)) {
  store.setLocal(`recapSeen_${mk}`, true);
  openStory(slides(monthRecap(mk)));
}

function openStory(list) {
  const dlg = document.createElement('dialog');
  dlg.className = 'story';
  dlg.innerHTML = `
    <div class="st-progress">${list.map(() => '<span><i></i></span>').join('')}</div>
    <button class="st-x" data-st-close aria-label="Закрыть">✕</button>
    <div class="st-stage"></div>`;
  document.body.appendChild(dlg);
  const stage = dlg.querySelector('.st-stage');
  const bars = [...dlg.querySelectorAll('.st-progress i')];
  let i = 0, start = 0, elapsed = 0, paused = false, raf = 0;

  const show = (n) => {
    i = Math.max(0, Math.min(list.length - 1, n));
    dlg.dataset.bg = list[i].bg;
    stage.innerHTML = `<div class="st-slide">${list[i].html}</div>`;
    bars.forEach((b, k) => { b.style.width = k < i ? '100%' : '0%'; });
    elapsed = 0; start = performance.now();
  };
  const tick = (now) => {
    if (!paused) {
      const p = Math.min(1, (elapsed + now - start) / SLIDE_MS);
      bars[i].style.width = `${p * 100}%`;
      if (p >= 1) { if (i < list.length - 1) show(i + 1); else { paused = true; } }
    }
    raf = requestAnimationFrame(tick);
  };
  const close = () => { cancelAnimationFrame(raf); dlg.classList.add('out'); setTimeout(() => dlg.remove(), 200); document.dispatchEvent(new Event('recap-closed')); };
  const pause = () => { if (!paused) { elapsed += performance.now() - start; paused = true; } };
  const resume = () => { if (paused && !(i === list.length - 1 && elapsed >= SLIDE_MS)) { start = performance.now(); paused = false; } };

  // касания: короткое — листать, удержание — пауза, свайп вниз — закрыть
  let down = null;
  dlg.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, t: Date.now() }; pause(); });
  dlg.addEventListener('pointerup', (e) => {
    if (!down) return;
    const dy = e.clientY - down.y, dx = e.clientX - down.x, held = Date.now() - down.t;
    down = null;
    if (e.target.closest('[data-st-close]')) { close(); return; }
    if (dy > 90 && Math.abs(dx) < 80) { close(); return; }
    if (held < 300 && Math.abs(dx) < 30 && Math.abs(dy) < 30) {
      haptic(5);
      if (e.clientX < window.innerWidth * 0.33) show(i - 1);
      else if (i < list.length - 1) show(i + 1);
      paused = false; start = performance.now();
      return;
    }
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy)) { show(i + (dx < 0 ? 1 : -1)); paused = false; start = performance.now(); return; }
    resume();
  });
  dlg.addEventListener('pointercancel', () => { down = null; resume(); });
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  dlg.addEventListener('keydown', (e) => { if (e.key === 'ArrowRight') show(i + 1); if (e.key === 'ArrowLeft') show(i - 1); });

  dlg.showModal();
  show(0);
  raf = requestAnimationFrame(tick);
}

/** Карточка на главной: первые 10 дней месяца — итоги прошлого. */
export function recapCard() {
  const d = new Date();
  if (d.getDate() > 10) return '';
  const mk = shiftMonth(monthKey(), -1);
  if (!hasRecap(mk)) return '';
  const seen = store.getLocal(`recapSeen_${mk}`);
  return `<button class="recap-card ${seen ? 'seen' : ''}" data-action="openRecap" data-mk="${mk}">
    <span class="rc-ring"><span>✨</span></span>
    <span class="t"><b>Итоги ${mGen(mk)}</b><small>${seen ? 'посмотреть ещё раз' : 'сколько потратили, сэкономили и отложили'}</small></span>
    <span class="rc-go">›</span></button>`;
}
