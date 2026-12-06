// Экраны планирования: распределение зарплаты, «Можно ли купить?», подушка безопасности, конверты на редкие траты,
// 50/30/20, капитал, честные доли в общих тратах и еженедельное «денежное свидание».
// Расчёты — в plan.js, здесь только отображение.

import * as store from './store.js';
import { ui, openSheet, closeSheet, toast, haptic, icon } from './ui.js';
import { celebrate } from './fx.js';
import { card, bar, heroNum, moneyTabs } from './view-kit.js';
import * as plan from './plan.js';
import { salaryPlanFor } from './path.js';
import { salaryMoves, pendingMoves } from './flow.js';
import { debtClosedFx } from './forms-debts.js';
import { upcomingEvents } from './extras.js';
import { savedWeekReview } from './ai.js';
import { amountField, seg, bindSeg, autosize, readAmount, shake, picks, radioValue, peopleOptions } from './form-kit.js';
import { esc, money, inputValue, parseAmount, toBase, today, addDays, parseDate, shortDate, plural, monthKey, monthTitle, toISODate } from './utils.js';

const short = (n) => money(n, { compact: true });
const num1 = (x) => String(x).replace('.', ',');

// ---------- Отложить «подумать» (правило 48 часов) ----------

/** Сохранить покупку в желания с таймером: напомним, когда время выйдет. */
export function thinkLater({ name, price = 0, until = Date.now() + 48 * 3600e3 } = {}) {
  store.put('wishes', {
    person: store.me(), name: (name || 'Покупка').slice(0, 60), price: price > 0 ? price : 0, priority: 1,
    link: '', shop: '', size: '', color: '', note: '', occasion: '', occasionDate: '',
    coolUntil: until, createdAt: Date.now(),
  });
  const d = new Date(until);
  toast(`Добавлено в желания. Напомню ${shortDate(toISODate(d))} — если всё ещё будет хотеться, покупайте спокойно`, { type: 'success', timeout: 6000 });
}

// ---------- Распределение зарплаты ----------
// Один путь после зарплаты: распределить → разложить по местам → закрыть прошлый месяц (если пора).

/** Следующий шаг после зарплаты: прошлый месяц ещё не закрыт — сразу предложить закрыть. */
function afterSalary() {
  import('./tools-views.js').then((t) => { const c = t.monthClosePending(); if (c) setTimeout(() => t.monthCloseSheet(c.mk), 380); });
}

/** Карточка на главной — одна на весь путь после зарплаты: что сделать следующим. */
export function salaryFlowCard(meId, closeCard = () => '') {
  return salaryPlanCard(meId) || salaryMovesCard() || closeCard();
}

export function salaryPlanSheet(txOrId) {
  const tx = typeof txOrId === 'string' ? store.get('transactions', txOrId) : txOrId;
  if (!tx) return;
  const p = salaryPlanFor(tx.person, tx.amount);
  const lines = p.lines;
  const name = store.personName(tx.person);
  openSheet({
    title: '💼 Распределить зарплату',
    body: `<form autocomplete="off" novalidate>
      <p class="lead">${esc(name)}: пришло <b class="num">${money(tx.amount)}</b>. ${p.step === 'debts' ? 'Сначала — долг по плану и карманные: так деньги не «растворятся» за месяц.' : 'Сначала отложим на важное — так деньги не «растворятся» за месяц.'} Остальное останется на счетах на общие и обязательные траты.</p>
      ${lines.length ? `<div class="plan-lines">${lines.map((l, i) => `
        <label class="plan-line">
          <input type="checkbox" name="on" value="${i}" ${l.amount > 0 ? 'checked' : ''}>
          <span class="em sm">${esc(l.icon)}</span>
          <span class="t"><b>${esc(l.label)}</b><small>${esc(l.note)}</small></span>
          <input class="mini-input num" inputmode="decimal" data-line="${i}" value="${inputValue(l.amount)}" aria-label="Сумма">
        </label>`).join('')}</div>`
        : `<div class="pay-block"><b>Пока откладывать некуда</b><span class="small dim">Создайте подушку безопасности или копилку на трату раз в год (страховка, техосмотр, подарки) — и приложение будет предлагать, сколько отложить с каждой зарплаты.</span>
          <div class="row gap"><button type="button" class="btn ghost sm grow" data-new-goal="cushion">🛟 Подушка</button><button type="button" class="btn ghost sm grow" data-new-goal="sinking">📅 Раз в год</button></div></div>`}
      <div class="plan-free"><span>Останется на общее</span><b class="num" id="planFree"></b></div>
      <p class="hint" id="planRule"></p>
      <div class="form-actions">
        <button type="button" class="btn ghost" id="planLater">Потом</button>
        <button class="btn primary grow" type="submit">${lines.length ? 'Распределить' : 'Готово'}</button>
      </div>
      <button type="button" class="link small center" id="planSkip" style="display:block;margin:12px auto 0">Не распределять эту зарплату</button>
    </form>`,
    onMount(body) {
      const form = body.querySelector('form');
      const read = () => lines.map((l, i) => {
        const on = form.querySelector(`input[name=on][value="${i}"]`).checked;
        const v = parseAmount(form.querySelector(`[data-line="${i}"]`).value);
        return { ...l, amount: on && v > 0 ? toBase(v) : 0 };
      });
      const update = () => {
        const cur = read();
        const planned = cur.reduce((s, l) => s + l.amount, 0);
        const saved = cur.filter((l) => l.kind === 'goal' || l.kind === 'debt').reduce((s, l) => s + l.amount, 0);
        const free = tx.amount - planned;
        const f = body.querySelector('#planFree');
        f.textContent = money(free);
        f.classList.toggle('neg', free < 0);
        const share = Math.round((saved / tx.amount) * 100);
        body.querySelector('#planRule').innerHTML = `Правило 50/30/20: ≈ ${short(p.rule.needs)} на необходимое, ${short(p.rule.wants)} на желания, <b>${short(p.rule.savings)}</b> отложить. `
          + (saved ? `Сейчас ${cur.some((l) => l.kind === 'debt' && l.amount > 0) ? 'на долги и в запас' : 'откладываете'} ${short(saved)} — ${share}%${share >= 20 ? ' 👍' : ''}.` : 'Сейчас ничего не откладывается.');
      };
      form.addEventListener('input', update);
      form.addEventListener('change', update);
      update();
      body.querySelectorAll('[data-new-goal]').forEach((b) => b.addEventListener('click', () => {
        closeSheet(true);
        import('./forms.js').then((f) => f.goalSheet(null, { kind: b.dataset.newGoal }));
      }));
      body.querySelector('#planLater').addEventListener('click', () => { closeSheet(); toast('Напомню на главной, пока зарплата не распределена'); });
      body.querySelector('#planSkip').addEventListener('click', () => {
        const cur = store.get('transactions', tx.id);
        if (cur) store.put('transactions', { ...cur, planned: true });
        closeSheet();
      });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const cur = store.get('transactions', tx.id) || tx;
        const chosen = read().filter((l) => l.amount > 0);
        const closed = [];
        const n = plan.applySalaryPlan(tx.person, chosen, { salaryTx: cur, wallet: cur.wallet || store.defaultWallet(tx.person), closed });
        // что сделать с деньгами по-настоящему: разложить по «конвертам» — карманные, сбережения, долг, платежи, общее
        const moves = salaryMoves(cur, chosen);
        if (moves.length) store.put('transactions', { ...store.get('transactions', tx.id), moves });
        closeSheet();
        if (closed.length) closed.forEach((id) => debtClosedFx(store.get('loans', id)));
        else {
          if (n) toast(`Распределено: ${chosen.map((l) => `${l.icon} ${short(l.amount)}`).join(' · ')}`, { type: 'success', timeout: 4000 }); else haptic();
          if (moves.length) setTimeout(() => salaryMovesSheet(tx.id), 380);
          else afterSalary();
        }
      });
    },
  });
}

/** Разложить зарплату по местам: список переводов с галочками (хранится в самой зарплате, видно на обоих телефонах). */
export function salaryMovesSheet(id) {
  const tx = store.get('transactions', id);
  if (!tx?.moves?.length) return;
  const s = store.shared();
  const place = () => store.shared().saveAccount || 'отдельный счёт';
  openSheet({
    title: '📤 Разложить зарплату',
    body: `<form autocomplete="off" novalidate>
      <p class="lead">Чтобы деньги не «растворились», разложите их по местам сразу. Отмечайте, что сделали.</p>
      <div class="plan-lines">${tx.moves.map((m, i) => `
        <label class="plan-line move ${m.done ? 'done' : ''}">
          <input type="checkbox" data-move="${i}" ${m.done ? 'checked' : ''}>
          <span class="em sm">${esc(m.icon)}</span>
          <span class="t"><b>${esc(m.title)}</b><small>${esc(m.sub)}${m.place ? ` → <span data-place>${esc(place())}</span>` : ''}</small>${m.warn ? `<small class="neg">${esc(m.warn)}</small>` : ''}</span>
          <b class="num move-sum">${short(m.amount)}</b>
        </label>`).join('')}</div>
      ${tx.moves.some((m) => m.place) ? `<div class="field"><div class="label">Где лежат сбережения</div>
        <input class="input" id="saveAccount" maxlength="40" placeholder="Например: копилка в банке" value="${esc(s.saveAccount || '')}"></div>
        <p class="hint">Отдельный счёт или копилка в приложении банка: деньги, которых не видно на карте, не тратятся случайно.</p>` : ''}
      <div class="form-actions"><button class="btn primary grow" type="submit">Готово</button></div>
    </form>`,
    onMount(body) {
      const form = body.querySelector('form');
      body.querySelectorAll('[data-move]').forEach((c) => c.addEventListener('change', () => {
        const cur = store.get('transactions', id);
        if (!cur?.moves) return;
        const moves = cur.moves.map((m, i) => (i === Number(c.dataset.move) ? { ...m, done: c.checked } : m));
        store.put('transactions', { ...cur, moves });
        c.closest('.plan-line').classList.toggle('done', c.checked);
        haptic();
      }));
      body.querySelector('#saveAccount')?.addEventListener('change', (e) => {
        store.setShared({ saveAccount: e.target.value.trim() });
        body.querySelectorAll('[data-place]').forEach((x) => { x.textContent = place(); });
      });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const cur = store.get('transactions', id);
        closeSheet();
        if (cur?.moves?.every((m) => m.done)) { celebrate(); toast('Всё разложено по местам 👍', { type: 'success' }); afterSalary(); }
      });
    },
  });
}

/** Карточка на главной: после распределения ещё не всё разложено по местам. */
export function salaryMovesCard() {
  const tx = pendingMoves();
  if (!tx) return '';
  const left = tx.moves.filter((m) => !m.done);
  return `<button class="insight info plan-cta" data-action="salaryMoves" data-id="${esc(tx.id)}">
    <span class="spark">📤</span>
    <p>Разложите зарплату: осталось ${left.length} из ${tx.moves.length}<small>${left.slice(0, 2).map((m) => `${m.icon} ${esc(m.title.replace(/ —.*$/, '').replace(/^Не трогать: /, ''))} ${short(m.amount)}`).join(' · ')}</small></p>
  </button>`;
}

/** Карточка на главной: зарплата пришла, но ещё не распределена. */
export function salaryPlanCard(meId) {
  const tx = plan.unplannedSalary(meId);
  if (!tx) return '';
  return `<button class="insight info plan-cta" data-action="salaryPlan" data-id="${esc(tx.id)}">
    <span class="spark">💼</span>
    <p>Пришла зарплата ${short(tx.amount)} — распределим?<small>Карманные, долги по плану, запас и копилки — за минуту</small></p>
  </button>`;
}

// ---------- «Можно ли купить?» ----------

const VERDICTS = {
  ok: { icon: '✅', title: 'Можно спокойно' },
  tight: { icon: '⚠️', title: 'Можно, но впритык' },
  no: { icon: '✋', title: 'Лучше подождать' },
};

export function canBuySheet({ amount = '', scope = 'personal', name = '', person = store.me() } = {}) {
  let sc = scope;
  openSheet({
    title: '🤔 Можно ли купить?',
    body: `<form autocomplete="off" novalidate>
      ${amountField(amount)}
      ${seg('cbScope', [{ v: 'personal', label: '🎈 Из карманных' }, { v: 'shared', label: '🫙 Из общих денег' }], sc)}
      <label class="field"><span class="label">Что хочется</span><input class="input" name="name" maxlength="60" value="${esc(name)}" placeholder="Наушники, куртка, новый пылесос…"></label>
      <div id="cbVerdict"></div>
      <div class="col gap" id="cbActions" style="margin-top:14px"></div>
    </form>`,
    onMount(body) {
      const form = body.querySelector('form');
      autosize(form.amount);
      if (!amount) setTimeout(() => form.amount.focus(), 280);
      const render = () => {
        const v = toBase(parseAmount(form.amount.value));
        const box = body.querySelector('#cbVerdict');
        const acts = body.querySelector('#cbActions');
        if (!(v > 0)) { box.innerHTML = '<p class="hint center">Введите цену — приложение посмотрит карманные или общие деньги, ближайшие платежи и зарплату.</p>'; acts.innerHTML = ''; return; }
        const r = plan.canBuy({ amount: v, scope: sc, person });
        const V = VERDICTS[r.verdict];
        box.innerHTML = `<div class="verdict ${r.verdict}">
          <b>${V.icon} ${V.title}</b>
          ${r.lines.map((l) => `<p>${esc(l)}</p>`).join('')}
          ${r.hours ? `<p>⏱ Это ≈ ${esc(r.hours.text)} работы.</p>` : ''}
          ${r.coolOff && r.verdict !== 'no' ? '<p>💭 Покупка крупная: многие сначала откладывают её на 48 часов — если желание не прошло, покупают без сожалений.</p>' : ''}
        </div>`;
        acts.innerHTML = `
          ${r.verdict !== 'no' ? `<button type="button" class="btn primary full" data-cb="buy">🛍️ Покупаю — записать трату</button>` : ''}
          ${r.waitDate ? `<button type="button" class="btn ${r.verdict === 'no' ? 'primary' : 'ghost'} full" data-cb="wait">⏳ Напомнить ${shortDate(r.waitDate)}</button>` : ''}
          <button type="button" class="btn ghost full" data-cb="think">⏳ Подумать 48 часов</button>`;
      };
      form.addEventListener('input', render);
      bindSeg(body, 'cbScope', (v) => { sc = v; render(); });
      render();
      body.querySelector('#cbActions').addEventListener('click', (e) => {
        const k = e.target.closest('[data-cb]')?.dataset.cb;
        if (!k) return;
        const v = toBase(parseAmount(form.amount.value));
        const nm = form.name.value.trim();
        closeSheet(true);
        if (k === 'buy') import('./forms.js').then((f) => f.transactionSheet(null, { type: 'expense', amount: form.amount.value, note: nm, scope: sc, person }));
        if (k === 'think') thinkLater({ name: nm || 'Покупка', price: v });
        if (k === 'wait') {
          const r = plan.canBuy({ amount: v, scope: sc, person });
          const d = parseDate(r.waitDate); d.setHours(10, 0, 0, 0);
          thinkLater({ name: nm || 'Покупка', price: v, until: d.getTime() });
        }
      });
    },
  });
}

// ---------- 50/30/20 ----------

export function splitCard(mk) {
  const s = plan.moneySplit(mk);
  if (!(s.income > 0) && !(s.needs + s.wants > 0)) return '';
  const row = (label, color, value, p, goal, good) => `<div class="split-row">
    <span class="dot" style="background:${color}"></span><span class="grow">${label}</span>
    <span class="num">${short(value)}</span><b class="num ${p == null ? '' : good ? 'pos' : 'warn-t'}">${p == null ? '—' : `${p}%`}</b><span class="dim small">${goal}</span></div>`;
  const total = Math.max(1, s.needs + s.wants + Math.max(0, s.savings));
  const tips = [];
  // месяц ещё идёт (до 25-го): «осталось» — это пока не результат, хвалить и ругать рано
  const early = mk === monthKey() && new Date().getDate() < 25;
  if (s.income > 0) {
    // в начале месяца аренда уже заплачена, а пришла только часть зарплат — «необходимое 69%» пугает зря
    if (!early && s.pct.needs > 50) tips.push(`Необходимое забирает ${s.pct.needs}% дохода — посмотрите, что можно пересмотреть: связь, подписки, страховки.`);
    if (!early && s.pct.wants > 30) tips.push(`На желания ушло ${s.pct.wants}% — больше обычного ориентира в 30%.`);
    if (early) tips.push(`Месяц ещё идёт: пока не потрачено ${Math.max(0, s.pct.savings)}% дохода. Итог будет виден в конце месяца.`);
    else if (s.pct.savings >= 20) tips.push(`Осталось ${s.pct.savings}% дохода — отличный результат, отложите это в цели.`);
    else if (s.pct.savings < 0) tips.push('Расходы больше доходов — месяц ушёл в минус.');
  }
  return card('50 / 30 / 20', '<button class="link" data-action="splitInfo">Что это</button>', `
    <div class="split-bar">
      <span style="flex:${s.needs / total};background:var(--c-needs)"></span>
      <span style="flex:${s.wants / total};background:var(--c-wants)"></span>
      ${s.savings > 0 ? `<span style="flex:${s.savings / total};background:var(--c-save)"></span>` : ''}
    </div>
    <div class="split-rows">
      ${row('Необходимое', 'var(--c-needs)', s.needs, s.pct.needs, 'до 50%', s.pct.needs != null && s.pct.needs <= 50)}
      ${row('Желания', 'var(--c-wants)', s.wants, s.pct.wants, 'до 30%', s.pct.wants != null && s.pct.wants <= 30)}
      ${s.income > 0 ? row('Осталось', 'var(--c-save)', s.savings, s.pct.savings, 'от 20%', s.pct.savings >= 20) : ''}
    </div>
    ${s.income > 0 ? '' : '<p class="small dim">Доходов на этот месяц пока нет — проценты считаются от дохода. Зарплата в последние дни прошлого месяца считается за этот, как в бюджете.</p>'}
    ${tips.length ? `<p class="small muted">${esc(tips[0])}</p>` : ''}`);
}

export function splitInfoSheet() {
  openSheet({
    title: 'Правило 50 / 30 / 20',
    body: `<div class="col gap">
      <p class="lead">Простой ориентир, как делить доход:</p>
      <div class="pay-block"><b>🏠 50% — необходимое</b><span class="small muted">Жильё, коммуналка, продукты, транспорт, связь, кредиты, здоровье — то, без чего не обойтись.</span></div>
      <div class="pay-block"><b>🎈 30% — желания</b><span class="small muted">Кафе, развлечения, одежда сверх нужного, подписки, путешествия, подарки.</span></div>
      <div class="pay-block"><b>🐷 20% — отложить</b><span class="small muted">Подушка безопасности, цели, досрочное погашение кредитов.</span></div>
      <p class="small dim">Это не закон: если необходимое съедает больше половины — значит, стоит пересмотреть крупные статьи или искать рост дохода. Что считать необходимым, а что желанием, можно поменять в настройках каждой категории.</p>
      <button class="btn ghost full" data-action="go" data-to="settings/categories">🏷️ Категории</button>
    </div>`,
  });
}

// ---------- Подушка безопасности ----------

export function cushionCard() {
  const c = plan.cushionState();
  const ess = c.essentials;
  if (!c.goal) {
    // подушки ещё нет — о ней говорит карточка «4 шага» сверху «Целей» (шаг 1), здесь не повторяем
    return '';
  }
  const months = c.months ?? 0;
  const lvl = { great: ['pos', 'Отличный запас'], ok: ['pos', 'Хороший запас'], low: ['warn-t', 'Пока маловато'], none: ['warn-t', 'Только начали'], unknown: ['dim', ''] }[c.level];
  return card('🛟 Подушка безопасности', `<button class="link" data-action="editGoal" data-id="${c.goal.id}">Изменить</button>`, `
    <button class="plain cushion" data-action="goalIn" data-id="${c.goal.id}">
      <div class="row between"><span class="mid-num">${short(c.saved)}</span>${c.months != null ? `<span class="${lvl[0]}"><b>${num1(c.months)}</b> ${c.months % 1 ? 'месяца' : plural(c.months, 'месяц', 'месяца', 'месяцев')}</span>` : ''}</div>
      ${ess > 0 ? `<div class="cushion-scale">${bar(Math.min(months, 6), 6, { warnAt: 2 })}<div class="row between small dim"><span>0</span><span>3 мес</span><span>6 мес</span></div></div>` : bar(c.saved, c.goal.target || 1, { warnAt: 2 })}
      <span class="small muted">${ess > 0
        ? `${lvl[1] ? `${lvl[1]}. ` : ''}Обязательные траты ≈ ${short(ess)} в месяц${c.estimate ? ' (оценка по этому месяцу)' : ''}. ${months < 3 ? `До 3 месяцев не хватает ${short(Math.max(0, c.target3 - c.saved))}.` : months < 6 ? `До 6 месяцев — ещё ${short(Math.max(0, c.target6 - c.saved))}.` : 'Можно копить на другие цели.'}`
        : 'Когда появятся траты на необходимое, приложение посчитает, на сколько месяцев хватит.'}</span>
    </button>`);
}

// ---------- Конверты на редкие траты ----------

const dueText = (p) => {
  if (!p.due) return '';
  if (p.overdue) return `<span class="neg">срок прошёл ${shortDate(p.due)}</span>`;
  const n = p.daysLeft;
  return n <= 0 ? 'сегодня' : n <= 45 ? `через ${n} ${plural(n, 'день', 'дня', 'дней')}` : shortDate(p.due);
};

export function envelopesCard() {
  const list = plan.envelopes();
  const body = list.length ? list.map((g) => {
    const p = plan.goalPlan(g);
    return `<div class="item env-row">
      <button class="plain row gap grow" style="text-align:left;min-width:0" data-action="goalIn" data-id="${g.id}">
        <span class="em sm">${esc(g.icon || '📅')}</span>
        <span class="t"><b>${esc(g.name)}${g.repeat === 'yearly' ? ` <span class="dim">${icon('repeat', 12)}</span>` : ''}</b>${bar(p.saved, p.target || 1, { warnAt: 2, thin: true })}
          <small>${short(p.saved)} из ${short(p.target)} · ${dueText(p)}${p.needNow > 0 ? ` · в этом месяце ещё ${short(p.needNow)}` : p.ready ? ' · собрано ✓' : ''}</small></span>
      </button>
      <button class="btn ghost sm" data-action="envelopePay" data-id="${g.id}">Оплатить</button>
    </div>`;
  }).join('') : '<p class="lead" style="padding:4px 18px 12px">Страховка, техосмотр, подарки на Новый год, отпуск — траты раз в год. Разделите их на 12 частей и откладывайте понемногу — и они не ударят по бюджету.</p>';
  const perMonth = list.reduce((s, g) => s + (plan.goalPlan(g).perMonth || 0), 0);
  return card('📅 Траты раз в год', `<button class="link" data-action="newEnvelope">+ Добавить</button>`,
    body + (list.length && perMonth ? `<p class="small dim" style="padding:2px 18px 12px">Всего в месяц: ${short(perMonth)} — приложение предложит отложить это с зарплаты.</p>` : ''), { tight: true });
}

export function envelopePaySheet(g) {
  if (!g) return;
  const p = plan.goalPlan(g);
  openSheet({
    title: `${g.icon || '📅'} ${g.name}`,
    body: `<form autocomplete="off" novalidate>
      <p class="lead center">В копилке ${money(p.saved)}${p.target ? ` из ${money(p.target)}` : ''}</p>
      ${amountField(inputValue(g.target || p.saved))}
      <div class="field"><div class="label">Кто платит</div>${picks('person', peopleOptions(), store.me())}</div>
      <p class="hint">Деньги из копилки станут тратой${g.categoryId && store.get('categories', g.categoryId) ? ` в категории «${esc(store.get('categories', g.categoryId).name)}»` : ''}. Если в конверте меньше — остальное спишется как обычная трата.
        ${g.repeat === 'yearly' ? 'Копилка останется и начнёт копиться на следующий год.' : 'Копилка закроется.'}</p>
      <div class="form-actions"><button class="btn primary grow" type="submit">Оплатить</button></div>
    </form>`,
    onMount(body) {
      const form = body.querySelector('form');
      autosize(form.amount);
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const v = readAmount(form.amount, g.target);
        if (!(v > 0)) { shake(form.amount.closest('.amount-field')); return; }
        plan.spendFromEnvelope(g, v, { person: radioValue(form, 'person') });
        closeSheet(); celebrate();
        toast(g.repeat === 'yearly' ? `Оплачено. Следующий раз — ${shortDate(plan.addYears(g.due, 1))}` : 'Оплачено, копилка закрыта', { type: 'success' });
      });
    },
  });
}

/** Подсказка к цели со сроком: «по 350 zł в месяц». */
export function goalHint(g) {
  const p = plan.goalPlan(g);
  if (p.ready) return 'накоплено ✓';
  if (!p.due) return '';
  if (p.overdue) return `срок прошёл · не хватает ${short(p.left)}`;
  return `по ${short(p.perMonth)} в месяц до ${shortDate(p.due)}`;
}

// ---------- Кто сколько вносит в общее ----------

export function fairShareCard(mk = monthKey()) {
  const f = plan.fairShares(mk);
  if (!(f.spent > 0)) return '';
  const max = Math.max(1, ...f.people.map((p) => Math.max(p.paid, p.fair)));
  const modeText = f.mode === 'income' ? 'по доходу за 3 месяца' : 'поровну';
  const big = f.people.filter((p) => Math.abs(p.diff) >= Math.max(20, f.spent * 0.05));
  const over = big.find((p) => p.diff > 0), under = big.find((p) => p.diff < 0);
  return card(`Кто платил за общее · ${monthTitle(mk).toLowerCase()}`, `<button class="link" data-action="potModeInfo">${f.mode === 'income' ? 'по доходу' : 'поровну'}</button>`, `
    <div class="people">${f.people.map((p) => `
      <div class="person"><b>${esc(p.name)}</b>${bar(p.paid, max, { warnAt: 2, thin: true })}
        <span class="num">${short(p.paid)}</span><span class="small dim">доля ${short(p.fair)}${f.mode === 'income' ? ` · ${Math.round(p.share * 100)}%` : ''}</span></div>`).join('')}</div>
    <p class="small dim">Общих трат ${short(f.spent)}, делим ${modeText}.${over && under ? ` ${esc(over.name)}: взнос больше доли на ${short(over.diff)}.` : ' Пока всё примерно честно 👍'}</p>`);
}

export function potModeSheet() {
  const s = store.shared();
  openSheet({
    title: 'Как делить общие траты',
    body: `<div class="col gap">
      <p class="lead">Общие траты — квартира, продукты, кредиты. Как считать честную долю каждого?</p>
      ${seg('potMode', [{ v: 'equal', label: 'Поровну' }, { v: 'income', label: 'По доходу' }], s.potMode)}
      <p class="small dim">«По доходу»: кто зарабатывает больше, тот и вносит больше — например, при доходах 6 000 и 4 000 доли будут 60% и 40%. Считается по доходам за последние 3 месяца. Это только подсказка на главной — деньги никуда не переводятся.</p>
    </div>`,
    onMount(body) { bindSeg(body, 'potMode', (v) => { store.setShared({ potMode: v }); haptic(); }); },
  });
}

// ---------- Денежное свидание (раз в неделю) ----------

/** Какую неделю обсуждать: в пятницу–воскресенье — текущую, в начале недели — прошедшую. */
export function dateWeek() {
  const dow = parseDate(today()).getDay();
  const cur = plan.weekStart();
  return dow === 0 || dow >= 5 ? cur : addDays(cur, -7);
}

export function moneyDateCard() {
  const dow = parseDate(today()).getDay();
  if (!(dow === 0 || dow === 6 || dow === 1)) return '';
  const w = dateWeek();
  if (plan.weekDone(w)) return '';
  const streak = plan.weekStreak(addDays(w, -7));
  return `<button class="insight info" data-action="go" data-to="money/week">
    <span class="spark">☕</span>
    <p>Итоги недели — 10 минут вдвоём<small>Как прошла неделя, что впереди и на что копим${streak ? ` · ${streak} ${plural(streak, 'неделя', 'недели', 'недель')} подряд 🔥` : ''}</small></p>
  </button>`;
}

const QUESTIONS = [
  'Была ли трата, о которой жалеем? Почему так вышло?',
  'Что крупное впереди — хватает ли на это, нужно ли копить?',
  'Хватает ли карманных? Может, поменять лимиты?',
  'Есть подписки или платежи, которыми не пользуемся?',
  'Что на этой неделе получилось хорошо?',
];

/** Итоги недели — вкладка «Анализа» (head — переключатели над ней). */
export function weekView(head = '') {
  const start = ui.week || dateWeek();
  const end = addDays(start, 6);
  const s = plan.weekSummary(start);
  const done = plan.weekDone(start);
  const streak = plan.weekStreak(start);
  const isCurrent = start === plan.weekStart();
  const t = today();
  // сравниваем гибкие траты (без регулярных платежей); рост больше чем вдвое — «в N раза», а не тысячи процентов
  const diff = s.prevFlex >= 20 ? Math.round(((s.flex - s.prevFlex) / s.prevFlex) * 100) : null;
  const diffText = diff == null ? '' : diff > 100 ? ((k) => `↑ в ${String(k).replace('.', ',')} ${Number.isInteger(k) ? plural(k, 'раз', 'раза', 'раз') : 'раза'}`)(Math.round((s.flex / s.prevFlex) * 10) / 10) : `${diff > 0 ? '↑' : '↓'} ${Math.abs(diff)}%`;
  const mk = monthKey();
  const people = store.shared().people;
  const r = savedWeekReview(start);

  // что впереди: платежи на 7 дней от сегодня
  const ahead = upcomingEvents(7).filter((e) => e.kind !== 'salary' && e.amount < 0);
  const envs = plan.envelopes().filter((g) => g.due && g.due <= addDays(t, 45));
  const goals = store.goals().filter((g) => !g.done && plan.goalKind(g) === 'goal' && plan.goalPlan(g).needNow > 0);
  const cs = plan.cushionState();
  const shopN = store.list('shared').filter((x) => x.kind === 'shop' && !x.done).length;
  const range = start.slice(0, 7) === end.slice(0, 7) ? `${Number(start.slice(8))}–${shortDate(end)}` : `${shortDate(start)} – ${shortDate(end)}`;

  return `<div class="view">
    ${head}
    <div class="navhead">
      <button class="icon-btn" data-action="weekShift" data-d="-7" aria-label="Прошлая неделя">${icon('left')}</button>
      <div class="label"><b>${esc(range)}</b><small>${isCurrent ? 'эта неделя' : start === addDays(plan.weekStart(), -7) ? 'прошлая неделя' : 'неделя'}</small></div>
      <button class="icon-btn" data-action="weekShift" data-d="7" aria-label="Следующая неделя" ${isCurrent ? 'disabled' : ''}>${icon('right')}</button>
    </div>
    <div class="hero">
      <div class="hero-lbl">Повседневные траты за неделю</div>
      ${heroNum(s.flex)}
      <div class="hero-sub">${diff == null ? `${s.count} ${plural(s.count, 'трата', 'траты', 'трат')}` : `${diffText} к ${s.partial ? 'тем же дням прошлой недели' : 'прошлой неделе'} (${short(s.prevFlex)})`}${s.expense - s.flex >= 1 ? ` · и платежи ${short(s.expense - s.flex)}` : ''}${s.income ? ` · доходы ${short(s.income)}` : ''}</div>
      ${done ? `<div class="small pos" style="margin-top:6px">✓ Провели ${new Date(done.at).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })}${streak > 1 ? ` · ${streak} ${plural(streak, 'неделя', 'недели', 'недель')} подряд 🔥` : ''}</div>` : streak ? `<div class="small dim" style="margin-top:6px">🔥 ${streak} ${plural(streak, 'неделя', 'недели', 'недель')} подряд — не прерывайте серию</div>` : ''}
    </div>

    ${card('Как прошла неделя', '', `
      <div class="row between small"><span class="muted">🫙 Общее</span><b class="num">${short(s.shared)}</b></div>
      ${s.personal.map((p) => `<div class="row between small"><span class="muted">🎈 ${esc(p.name)}</span><b class="num">${short(p.amount)}</b></div>`).join('')}
      ${s.biggest ? `<div class="row between small"><span class="muted">Самая крупная</span><span class="num">${esc(s.biggest.note || store.categoryOf(s.biggest).name)} · ${short(s.biggest.amount)}</span></div>` : ''}
      ${s.byCategory.length ? `<div class="week-cats">${s.byCategory.map((c) => `<span class="chip sm">${esc(c.cat.icon)} ${esc(c.cat.name)} · ${short(c.total)}</span>`).join('')}</div>` : '<p class="small dim">Трат не было.</p>'}`)}

    ${card('🎈 Карманные', '', people.map((p) => {
      const ps = store.pocketState(p.id, mk);
      const can = Math.max(0, ps.canSpend);
      // карманные пустые или в минусе — тратить не из чего: показываем это вместо «можно 0»
      const tail = ps.balance < 0 ? `на карманных <b class="neg">−${short(-ps.balance)}</b>` : ps.balance === 0 ? 'карманные пусты' : `можно <b>${short(can)}</b>`;
      return `<div class="row between small"><span>${esc(p.name)}</span><span class="num">${ps.limit ? `${short(ps.spent)} из ${short(ps.limit)} · ` : ''}${tail}${ps.balance <= 0 ? ` <button class="link small" data-action="pocketTopup" data-person="${p.id}">пополнить</button>` : ''}</span></div>`;
    }).join(''))}

    ${card('Что впереди', '', `
      ${ahead.length ? ahead.map((e) => `<div class="row between small"><span>${shortDate(e.date)} · ${esc(e.label)}</span><b class="num">${short(-e.amount)}</b></div>`).join('') : '<p class="small dim">На неделю вперёд обязательных платежей нет.</p>'}
      ${envs.map((g) => { const p = plan.goalPlan(g); return `<div class="row between small"><span>📅 ${esc(g.name)} · ${dueText(p)}</span><span class="num ${p.left > 0 ? 'warn-t' : 'pos'}">${p.left > 0 ? `не хватает ${short(p.left)}` : 'собрано'}</span></div>`; }).join('')}
      ${goals.map((g) => `<div class="row between small"><span>🎯 ${esc(g.name)}</span><span class="num">в этом месяце ещё ${short(plan.goalPlan(g).needNow)}</span></div>`).join('')}
      ${cs.goal && cs.months != null ? `<div class="row between small"><span>🛟 Подушка</span><span class="num">${num1(cs.months)} мес.</span></div>` : ''}
      ${shopN ? `<button class="link small" data-action="go" data-to="shop">🛒 В списке покупок: ${shopN}</button>` : ''}`)}

    ${card('✦ Итоги недели от ИИ', r ? `<span class="small dim">${new Date(r.at).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>` : '', `
      ${r ? `<div class="ai-text">${esc(r.text).split(/\r?\n/).filter((l) => l.trim()).map((l) => `<p>${l}</p>`).join('')}</div>` : '<p class="lead">ИИ посмотрит на неделю, сравнит с прошлой и подскажет, на что обратить внимание.</p>'}
      ${ui.aiLoading ? '<button class="btn ghost full" disabled>✦ ИИ думает…</button>' : `<button class="btn ${r ? 'ghost' : 'primary'} full" data-action="aiWeek" data-k="${start}">✦ ${r ? 'Обновить' : 'Спросить ИИ'}</button>`}`)}

    ${card('Обсудите', '', `<div class="col gap">${QUESTIONS.map((q, i) => `<label class="check-row"><input type="checkbox" data-q="${i}"><span>${esc(q)}</span></label>`).join('')}</div>`)}

    ${done ? '' : `<button class="btn primary full" data-action="weekDone" data-k="${start}">✓ Подвели итоги</button>`}
  </div>`;
}
