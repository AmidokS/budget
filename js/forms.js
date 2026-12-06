// Формы в шторках: операция, пополнение карманных, перевод, реакции.
// Кошелёк, кредит и цели — в forms-money.js, категории, лимиты и регулярные операции — в forms-settings.js.

import * as store from './store.js';
import { openSheet, closeSheet, toast, haptic, icon } from './ui.js';
import { celebrate } from './fx.js';
import { esc, money, today, addDays, parseAmount, currencySign, getCurrency, toBase, inputValue, shortDate } from './utils.js';
import { readAmount, autosize, amountField, picks, peopleOptions, walletOptions, seg, bindSeg, SCOPES, radioValue, datePicks, bindDate, actions, shake, usageOrder, calcExpr, isExpr, quickSteps } from './form-kit.js';
import { walletSheet, goalTransferSheet } from './forms-money.js';
import { categorySheet } from './forms-settings.js';
import { guessCategory, learnFrom } from './categorize.js';
import { voiceAvailable, listen, parseVoice } from './voice.js';
import { workTime } from './plan.js';
import { usualShop } from './extras.js';
import { thinkLater, salaryPlanSheet } from './plan-views.js';

export { calcExpr, formKit } from './form-kit.js';
export * from './forms-money.js';
export * from './forms-debts.js';
export * from './forms-settings.js';

// ---------- Операция: расход / доход ----------

/** Чему приложение научилось: магазин → категория (по своим операциям и исправлениям при импорте выписок). */
export const learnedCategories = () => store.cached('learnedCats', () => learnFrom(store.list('transactions'), store.get('shared', 'merchants')?.map || {}));


/** Недавние разные операции этого типа — чтобы повторить одним касанием. */
function recentOps(type) {
  const seen = new Set(), out = [];
  for (const t of store.transactions()) {
    if (t.type !== type || t.recurringId) continue;
    const key = (t.note || '').toLowerCase() + '|' + t.categoryId;
    if (seen.has(key)) continue;
    seen.add(key); out.push(t);
    if (out.length >= 6) break;
  }
  return out;
}

/** Прошлые комментарии (для подсказок) и последняя операция с таким комментарием. */
function notesIndex(type) {
  const map = new Map();
  for (const t of store.transactions()) if (t.type === type && t.note && !map.has(t.note.toLowerCase())) map.set(t.note.toLowerCase(), t);
  return map;
}

export function transactionSheet(tx = null, preset = {}) {
  if (tx?.type === 'transfer') return tx.pocket ? pocketTopupSheet(tx.person, tx) : transferSheet(tx);
  if (tx?.type === 'adjust') return walletSheet(store.get('wallets', tx.wallet));
  if (tx?.type === 'goal') return goalTransferSheet(store.get('goals', tx.goalId), tx);
  const editing = !!tx;
  let type = tx?.type || preset.type || store.getLocal('lastType') || 'expense';
  const meId = store.me();
  const person = tx?.person && tx.person !== store.COMMON ? tx.person : preset.person || meId;
  const catId = tx?.categoryId || preset.categoryId;
  let scope = tx ? store.scopeOf(tx) : preset.scope || (catId && store.get('categories', catId)?.scope) || 'personal';
  let scopeTouched = !!tx?.scope;
  let catTouched = !!catId;
  const wallet = tx?.wallet || preset.wallet || store.defaultWallet(person);
  const date = tx?.date || preset.date || today();

  // «как в прошлый раз»: частые траты одним касанием; обычный магазин (Biedronka) — первым, если его ещё нет в недавних
  const shop = usualShop();
  const recentsHtml = (t) => {
    if (editing) return '';
    const rs = recentOps(t);
    const hasShop = rs.some((r) => (r.note || '').toLowerCase().startsWith(shop.toLowerCase()));
    return (t === 'expense' && !hasShop ? `<button type="button" class="chip recent" data-shop="${esc(shop)}">🛒 ${esc(shop)}</button>` : '')
      + rs.map((r) => `<button type="button" class="chip recent" data-recent="${r.id}">${esc(store.categoryOf(r).icon)} ${esc(r.note || store.categoryOf(r).name)} · ${money(r.amount, { compact: true }).replace(` ${currencySign()}`, '')}</button>`).join('');
  };
  const grid = (t, sel) => {
    const all = usageOrder(t);
    const showAll = sel && !all.slice(0, 8).some((c) => c.id === sel);
    return all.map((c, i) => `
      <label class="cat-pick ${i >= 8 && !showAll ? 'extra' : ''}"><input type="radio" name="categoryId" value="${c.id}" ${c.id === sel ? 'checked' : ''}>
        <span class="em">${esc(c.icon)}</span><span class="nm">${esc(c.name)}</span></label>`).join('')
      + (all.length > 8 && !showAll ? `<button type="button" class="cat-pick more" data-more-cats><span class="em">⋯</span><span class="nm">Ещё ${all.length - 8}</span></button>` : '')
      + `<button type="button" class="cat-pick add ${all.length > 8 && !showAll ? 'extra' : ''}" data-new-cat="${t}"><span class="em">${icon('plus', 20)}</span><span class="nm">Новая</span></button>`;
  };
  const notes = [...notesIndex(type).values()].slice(0, 40);

  openSheet({
    title: editing ? 'Операция' : 'Новая операция',
    body: `<form autocomplete="off" novalidate>
      ${seg('type', [{ v: 'expense', label: 'Расход' }, { v: 'income', label: 'Доход' }, ...(editing ? [] : [{ v: 'transfer', label: 'Перевод' }])], type)}
      <div class="amount-row">${amountField(tx ? inputValue(tx.amount) : preset.amount, type)}
        ${!editing && voiceAvailable() ? `<button type="button" class="icon-btn mic" id="txMic" aria-label="Сказать голосом">${icon('mic', 22)}</button>` : ''}</div>
      <div class="calc-row"><span class="calc-hint" id="calcHint"></span></div>
      <div class="tx-hints" id="txHints"><span class="work-hint" id="workHint"></span>${!editing ? '<button type="button" class="chip sm" id="thinkChip" hidden>⏳ Подумать 48 часов</button>' : ''}</div>
      ${!editing ? `<div class="chips scroll recents" id="recents">${recentsHtml(type)}</div>` : ''}
      <label class="field note-field"><input class="input" name="note" list="noteList" maxlength="120" placeholder="Где или что: Biedronka, подарок маме…" aria-label="Комментарий" value="${esc(tx?.note || preset.note || '')}">
        <datalist id="noteList">${notes.map((t) => `<option value="${esc(t.note)}">`).join('')}</datalist></label>
      <!-- общая/личная, карта, кто, дата — одной строкой над категориями (внизу её закрывала цифровая клавиатура) -->
      <button type="button" class="details-toggle" id="detailsToggle"><span id="detailsSummary"></span><span class="chev">${icon('right', 18)}</span></button>
      <div id="details" hidden>
        <div class="field" id="scopeField" ${type === 'expense' ? '' : 'hidden'}>
          ${seg('scope', SCOPES, scope)}
          <p class="hint" id="scopeHint"></p></div>
        <div class="field"><div class="label">Кошелёк</div>${picks('wallet', walletOptions(), wallet)}</div>
        <div class="field"><div class="label">Кто</div>${picks('person', peopleOptions(), person)}</div>
        <div class="field"><div class="label">Дата</div>${datePicks(date)}</div>
      </div>
      <div class="field"><div class="label">Категория</div><div class="cat-grid" id="catGrid">${grid(type, catId)}</div></div>
      <div class="field" id="salaryWho" hidden><div class="label">Чья зарплата</div>${seg('salaryWho', peopleOptions(), person)}</div>
      ${editing ? reactionsBlock(tx) : ''}
      ${actions(editing, editing ? 'Сохранить' : 'Добавить', 'txDelete')}
    </form>`,
    onMount(body) {
      const form = body.querySelector('form');
      const amount = form.amount;
      amount.setAttribute('inputmode', 'decimal');
      autosize(amount);
      if (!editing) setTimeout(() => amount.focus(), 280);

      // --- калькулятор
      const hint = body.querySelector('#calcHint');
      const showCalc = () => {
        const v = calcExpr(amount.value);
        hint.textContent = isExpr(amount.value) ? (Number.isFinite(v) ? `= ${money(toBase(v))}` : 'не получается посчитать') : '';
      };
      amount.addEventListener('input', showCalc);
      amount.addEventListener('blur', () => {
        if (!isExpr(amount.value)) return;
        const v = calcExpr(amount.value);
        if (Number.isFinite(v) && v > 0) { amount.value = String(v).replace('.', ','); amount.dispatchEvent(new Event('input')); }
      });

      // --- «Общая / Личная»
      let refreshSummary = () => {};
      const scopeHint = () => {
        refreshSummary();
        const who = store.personName(radioValue(form, 'person'));
        body.querySelector('#scopeHint').textContent = scope === 'shared'
          ? `Общая трата — делим на двоих (платит ${who})`
          : scope === 'fixed' ? `Обязательная трата: ${who} платит из своих денег, карманные не трогаются`
          : `Из карманных: ${who}`;
      };
      const setScope = (v) => { scope = v; body.querySelectorAll('[data-seg="scope"] button').forEach((x) => x.classList.toggle('on', x.dataset.v === v)); scopeHint(); };
      bindSeg(body, 'scope', (v) => { scope = v; scopeTouched = true; scopeHint(); });

      // --- кошелёк · кто · дата (свёрнуто в одну строку)
      const summary = () => {
        const w = store.get('wallets', radioValue(form, 'wallet'));
        const d = form.date.value;
        const dl = d === today() ? 'Сегодня' : d === addDays(today(), -1) ? 'Вчера' : shortDate(d);
        const sc = type === 'expense' ? `${SCOPES.find((x) => x.v === scope)?.label || ''} · ` : '';
        body.querySelector('#detailsSummary').textContent = `${sc}${w ? `${w.icon} ${w.name}` : 'Кошелёк'} · ${store.personName(radioValue(form, 'person'))} · ${dl}`;
      };
      refreshSummary = summary;
      body.querySelector('#detailsToggle').addEventListener('click', () => {
        const d = body.querySelector('#details');
        d.hidden = !d.hidden;
        body.querySelector('#detailsToggle').classList.toggle('open', !d.hidden);
      });

      // --- зарплата: чья — видно сразу (иначе со второго телефона она запишется на его владельца)
      const salCat = store.categoryId('income', 'Зарплата');
      let personTouched = editing || !!preset.person;
      const setPerson = (v) => {
        form.querySelectorAll('input[name=person]').forEach((r) => { r.checked = r.value === v; });
        if (!editing) { const w = store.defaultWallet(v); form.querySelectorAll('input[name=wallet]').forEach((r) => { r.checked = r.value === w; }); }
        body.querySelectorAll('[data-seg="salaryWho"] button').forEach((x) => x.classList.toggle('on', x.dataset.v === v));
        scopeHint(); summary();
      };
      const salaryUi = () => {
        const isSalary = type === 'income' && radioValue(form, 'categoryId') === salCat;
        body.querySelector('#salaryWho').hidden = !isSalary;
        if (!isSalary || personTouched) return;
        // зарплату ждёт сейчас только второй человек — значит, вносят его зарплату
        const waiting = store.salaryExpected();
        if (waiting.length === 1 && waiting[0] !== radioValue(form, 'person')) setPerson(waiting[0]);
      };
      bindSeg(body, 'salaryWho', (v) => { personTouched = true; setPerson(v); });

      // --- тип операции
      bindSeg(body, 'type', (v) => {
        if (v === 'transfer') { closeSheet(true); transferSheet(null, { amount: amount.value }); return; }
        type = v;
        amount.closest('.amount-field').className = `amount-field ${type}`;
        body.querySelector('#catGrid').innerHTML = grid(type);
        const rc = body.querySelector('#recents'); if (rc) rc.innerHTML = recentsHtml(type);
        body.querySelector('#scopeField').hidden = type !== 'expense';
        catTouched = false;
        salaryUi(); refreshSummary();
      });

      // --- категории
      const pickCategory = (id) => {
        const r = form.querySelector(`input[name=categoryId][value="${id}"]`);
        if (!r) return;
        if (r.closest('.cat-pick').classList.contains('extra')) body.querySelector('[data-more-cats]')?.click();
        r.checked = true;
        const c = store.get('categories', id);
        if (c && type === 'expense' && !scopeTouched && c.scope) setScope(c.scope);
        body.querySelector('#scopeField').hidden = type !== 'expense';
        salaryUi();
      };
      const catGrid = body.querySelector('#catGrid');
      catGrid.addEventListener('change', (e) => {
        catTouched = true;
        // выбрали категорию сами — её «Обычно это» главнее (Личная → из карманных); поменять можно переключателем ниже
        const c = store.get('categories', e.target.value);
        if (c && type === 'expense' && c.scope) { setScope(c.scope); scopeTouched = false; }
        body.querySelector('#scopeField').hidden = type !== 'expense';
      });
      catGrid.addEventListener('click', (e) => {
        if (e.target.closest('[data-more-cats]')) {
          catGrid.querySelectorAll('.extra').forEach((el) => el.classList.remove('extra'));
          e.target.closest('[data-more-cats]').remove();
          return;
        }
        const add = e.target.closest('[data-new-cat]');
        if (!add) return;
        const keep = { type, amount: amount.value, person: radioValue(form, 'person'), wallet: radioValue(form, 'wallet'), date: form.date.value, note: form.note.value };
        categorySheet(null, add.dataset.newCat, (cat) => transactionSheet(tx, { ...keep, categoryId: cat.id }));
      });

      // --- недавние: одним касанием заполнить всё
      body.querySelector('#recents')?.addEventListener('click', (e) => {
        const sh = e.target.closest('[data-shop]');
        if (sh) {
          form.note.value = sh.dataset.shop;
          pickCategory(store.categoryId('expense', 'Продукты')); catTouched = true;
          scopeTouched = true; setScope('shared'); body.querySelector('#scopeField').hidden = false;
          summary(); haptic(); amount.focus();
          return;
        }
        const b = e.target.closest('[data-recent]');
        if (!b) return;
        const r = store.get('transactions', b.dataset.recent);
        if (!r) return;
        // сумму уже набрали — её не трогаем, подставляем только «где и что»
        if (!amount.value || amount.value === '0') { amount.value = inputValue(r.amount); amount.dispatchEvent(new Event('input')); }
        form.note.value = r.note || '';
        pickCategory(r.categoryId); catTouched = true;
        if (r.type === 'expense') { scopeTouched = true; setScope(store.scopeOf(r)); body.querySelector('#scopeField').hidden = false; }
        if (r.wallet) form.querySelectorAll('input[name=wallet]').forEach((x) => { x.checked = x.value === r.wallet; });
        summary(); haptic();
      });

      // --- комментарий: знакомый — подставим категорию; незнакомый магазин — угадаем по названию
      const byNote = notesIndex(type);
      const guessFromNote = () => {
        if (catTouched) return;
        const note = form.note.value.trim();
        const prev = byNote.get(note.toLowerCase());
        if (prev) { pickCategory(prev.categoryId); if (prev.type === 'expense' && !scopeTouched) setScope(store.scopeOf(prev)); return; }
        const g = note && guessCategory(note, type, store.categories(type), learnedCategories());
        if (g) pickCategory(g.id);
      };
      form.note.addEventListener('change', guessFromNote);

      // --- цена в часах работы и «подумать 48 часов» (крупная личная покупка)
      const workHint = body.querySelector('#workHint');
      const thinkChip = body.querySelector('#thinkChip');
      const amountPln = () => { const v = isExpr(amount.value) ? calcExpr(amount.value) : parseAmount(amount.value); return v > 0 ? toBase(v) : 0; };
      const hints = () => {
        const v = amountPln();
        const wt = type === 'expense' && v >= 20 ? workTime(v, radioValue(form, 'person')) : null;
        workHint.textContent = wt ? `≈ ${wt.text} работы` : '';
        const cool = store.shared().coolOff;
        if (thinkChip) thinkChip.hidden = !(type === 'expense' && scope === 'personal' && cool > 0 && v >= cool);
      };
      amount.addEventListener('input', hints);
      form.addEventListener('change', hints);
      body.querySelectorAll('[data-seg] button').forEach((b) => b.addEventListener('click', () => setTimeout(hints)));
      thinkChip?.addEventListener('click', () => {
        const cat = store.get('categories', radioValue(form, 'categoryId'));
        closeSheet(true);
        thinkLater({ name: form.note.value.trim() || cat?.name || 'Покупка', price: amountPln() });
      });
      hints();

      // --- голосом: «Лидл восемьдесят шесть сорок»
      const listenVoice = async () => {
        const mic = body.querySelector('#txMic');
        mic?.classList.add('on');
        try {
          const text = await listen();
          if (!text) return;
          const v = parseVoice(text);
          if (v.type && v.type !== type) body.querySelector(`[data-seg="type"] button[data-v="${v.type}"]`)?.click();
          if (v.amount) { amount.value = String(v.amount).replace('.', ','); amount.dispatchEvent(new Event('input')); }
          if (v.note) { form.note.value = v.note; guessFromNote(); }
          toast(`«${text}»`, { timeout: 2500 });
          if (!v.amount) { shake(amount.closest('.amount-field')); amount.focus(); }
        } catch (err) {
          toast(err.message || 'Не получилось распознать', { type: 'error' });
        } finally { mic?.classList.remove('on'); }
      };
      body.querySelector('#txMic')?.addEventListener('click', listenVoice);
      if (preset.voice) setTimeout(listenVoice, 350);

      form.addEventListener('change', (e) => {
        if (e.target.name === 'person') {
          personTouched = true;
          body.querySelectorAll('[data-seg="salaryWho"] button').forEach((x) => x.classList.toggle('on', x.dataset.v === e.target.value));
          if (!editing) {
            const w = store.defaultWallet(e.target.value);
            form.querySelectorAll('input[name=wallet]').forEach((r) => { r.checked = r.value === w; });
          }
        }
        if (e.target.name === 'categoryId') salaryUi();
        scopeHint(); summary();
      });
      bindDate(form);
      form.date.addEventListener('change', summary);
      form.querySelectorAll('input[name=dateQuick]').forEach((r) => r.addEventListener('change', summary));
      scopeHint(); summary(); salaryUi();

      form.addEventListener('submit', (e) => {
        e.preventDefault();
        if (isExpr(amount.value)) { const v = calcExpr(amount.value); if (Number.isFinite(v)) amount.value = String(v).replace('.', ','); }
        const value = readAmount(amount, tx?.amount);
        if (!(value > 0)) { amount.focus(); shake(amount.closest('.amount-field')); return; }
        const categoryId = radioValue(form, 'categoryId');
        if (!categoryId) { toast('Выберите категорию', { type: 'error' }); return; }
        const cur = getCurrency();
        const orig = amount.value === amount.defaultValue && tx ? tx.orig || null
          : cur !== 'PLN' ? { amount: parseAmount(amount.value), currency: cur } : null;
        const rec = store.put('transactions', {
          ...(tx || {}), type, amount: value, orig, categoryId, person: radioValue(form, 'person'), wallet: radioValue(form, 'wallet'),
          scope: type === 'expense' ? scope : null, date: form.date.value || today(), note: form.note.value.trim(),
          createdAt: tx?.createdAt || Date.now(),
        });
        store.setLocal('lastType', type);
        // пришла зарплата — сразу предложим распределить («сначала заплати себе»)
        if (!editing && type === 'income' && categoryId === store.categoryId('income', 'Зарплата') && rec.date >= addDays(today(), -10)) {
          closeSheet(true); celebrate(); salaryPlanSheet(rec); return;
        }
        closeSheet();
        if (!editing) celebrate(); else haptic();
        checkBudget(rec);
        if (!editing) preset.onSaved?.(rec);
      });
      body.querySelector('#txDelete')?.addEventListener('click', () => { closeSheet(true); deleteTransaction(tx); });
      if (editing) bindReactions(body, tx);
    },
  });
}

// ---------- Зарплата пришла: может, её уже внесли? ----------

/** Кнопка «Зарплата ожидается»: сначала недавние доходы — вдруг её уже внесли со второго телефона на другое имя или в другую категорию. */
export function salaryArrivedSheet(amount = '') {
  const me = store.me();
  const salCat = store.categoryId('income', 'Зарплата');
  const newOne = () => transactionSheet(null, { type: 'income', categoryId: salCat, person: me, amount });
  const from = addDays(today(), -14);
  const cands = store.transactions().filter((t) => t.type === 'income' && t.date >= from && !(t.person === me && t.categoryId === salCat)).slice(0, 6);
  if (!cands.length) { newOne(); return; }
  openSheet({
    title: '💼 Зарплата пришла?',
    body: `<p class="small dim">Если её уже внесли (например, со второго телефона на другое имя или в другую категорию), нажмите «Это моя». Переписывать не нужно.</p>
      <div class="card tight">${cands.map((t) => { const c = store.categoryOf(t); return `<div class="item">
        <span class="em sm">${esc(c.icon)}</span>
        <span class="t"><b>${money(t.amount)}</b><small>${esc(store.personName(t.person))} · ${shortDate(t.date)} · ${esc(c.name)}${t.note ? ` · ${esc(t.note)}` : ''}</small></span>
        <button type="button" class="btn ghost sm" data-mine="${esc(t.id)}">Это моя</button></div>`; }).join('')}</div>
      <div class="form-actions"><button type="button" class="btn primary grow" id="salaryNew">Нет, внести новую</button></div>`,
    onMount(body) {
      body.querySelector('#salaryNew').addEventListener('click', () => { closeSheet(true); newOne(); });
      body.addEventListener('click', (e) => {
        const b = e.target.closest('[data-mine]');
        const t = b && store.get('transactions', b.dataset.mine);
        if (!t) return;
        // своя зарплата — на свою карту, если записали на карту второго человека
        const w = store.get('wallets', t.wallet);
        const wallet = w && w.owner && w.owner !== 'common' && w.owner !== me ? store.defaultWallet(me) : t.wallet;
        const rec = store.put('transactions', { ...t, person: me, categoryId: salCat, wallet });
        closeSheet(true); haptic();
        toast(`Записано: зарплата · ${store.personName(me)}${rec.planned ? '. Её уже распределили' : ''}`, { type: 'success' });
        if (!rec.planned) salaryPlanSheet(rec);
      });
    },
  });
}

// ---------- Карманные: пополнение из котла и лимит ----------

export function pocketTopupSheet(person = store.me(), tx = null, amount = '', { focusLimit = false } = {}) {
  const mk = today().slice(0, 7);
  const editing = !!tx;
  person = tx?.person || person;
  const potBal = store.potBalance();
  const info = (p) => {
    const ps = store.pocketState(p, mk);
    const needToLimit = ps.limit ? Math.max(0, Math.round((ps.limit - ps.spent - ps.balance) * 100) / 100) : 0;
    return { ps, needToLimit };
  };
  const steps = quickSteps();
  openSheet({
    title: editing ? '🎈 Пополнение карманных' : '🎈 На карманные',
    body: `<form autocomplete="off" novalidate>
      <div class="field"><div class="label">Кому</div>${picks('person', peopleOptions(), person)}</div>
      <div class="pocket-info" id="pocketInfo"></div>
      ${amountField(tx ? inputValue(tx.amount) : amount)}
      <div class="chips" style="justify-content:center" id="quick"></div>
      <p class="hint center" id="potHint">На всех счетах вместе: ${money(potBal)}. Деньги остаются на картах — это сколько можно потратить на себя.</p>
      <label class="field"><span class="label">Лимит трат в месяц, ${esc(currencySign())}</span>
        <input class="input num" name="limit" inputmode="decimal" placeholder="без лимита"></label>
      <p class="hint">Больше лимита за месяц из карманных не потратить — приложение предупредит. Пусто или 0 — без лимита.</p>
      ${actions(editing, editing ? 'Сохранить' : 'Пополнить', 'ptDelete')}
    </form>`,
    onMount(body) {
      const form = body.querySelector('form');
      autosize(form.amount);
      const fill = () => {
        const p = radioValue(form, 'person');
        const { ps, needToLimit } = info(p);
        body.querySelector('#pocketInfo').innerHTML = `
          <div class="row between"><span class="muted">На карманных сейчас</span><b class="num ${ps.balance < 0 ? 'neg' : ''}">${money(ps.balance)}</b></div>
          <div class="row between"><span class="muted">Потрачено в этом месяце</span><b class="num">${money(ps.spent)}${ps.limit ? ` <span class="dim">из ${money(ps.limit, { compact: true })}</span>` : ''}</b></div>`;
        form.limit.value = ps.limit ? inputValue(ps.limit) : '';
        body.querySelector('#quick').innerHTML = (needToLimit > 0 ? `<button type="button" class="chip" data-v="${inputValue(needToLimit)}">До лимита · ${money(needToLimit, { compact: true })}</button>` : '')
          + steps.map((v) => `<button type="button" class="chip" data-v="${v}">${v} ${esc(currencySign())}</button>`).join('');
      };
      fill();
      if (focusLimit) setTimeout(() => { form.limit.focus(); form.limit.select?.(); }, 280);
      else if (!editing) setTimeout(() => form.amount.focus(), 280);
      form.addEventListener('change', (e) => { if (e.target.name === 'person') fill(); });
      body.querySelector('#quick').addEventListener('click', (e) => {
        const b = e.target.closest('[data-v]'); if (!b) return;
        form.amount.value = String(b.dataset.v); form.amount.dispatchEvent(new Event('input'));
      });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const p = radioValue(form, 'person');
        // лимит сохраняем всегда (даже если сумму не вводили — можно просто поменять лимит)
        const lim = form.limit.value.trim() ? readAmount(form.limit) : 0;
        const s = store.shared();
        if (Number.isFinite(lim) && lim >= 0 && Math.round(lim * 100) !== Math.round((s.pocket[p] || 0) * 100)) store.setShared({ pocket: { ...s.pocket, [p]: lim } });
        const v = form.amount.value.trim() ? readAmount(form.amount, tx?.amount) : 0;
        if (!(v > 0)) {
          if (editing) { shake(form.amount.closest('.amount-field')); return; }
          closeSheet(); toast('Лимит сохранён', { type: 'success' }); return;
        }
        store.put('transactions', {
          ...(tx || {}), type: 'transfer', pocket: true, amount: v, from: store.POT, to: store.defaultWallet(p), person: p,
          date: tx?.date || today(), note: '🎈 На карманные', createdAt: tx?.createdAt || Date.now(),
        });
        closeSheet(); celebrate();
        toast(`${store.personName(p)}: +${money(v)} на карманные`, { type: 'success' });
      });
      body.querySelector('#ptDelete')?.addEventListener('click', () => { closeSheet(true); deleteTransaction(tx); });
    },
  });
}

export function deleteTransaction(tx) {
  store.remove('transactions', tx.id);
  toast('Операция удалена', { action: 'Вернуть', onAction: () => store.put('transactions', { ...tx }), timeout: 5000 });
}

function checkBudget(tx) {
  if (tx.type !== 'expense') return;
  const month = tx.date.slice(0, 7);
  if (store.scopeOf(tx) === 'personal' && month === today().slice(0, 7)) {
    const ps = store.pocketState(tx.person, month);
    if (ps.limit && ps.spent > ps.limit) setTimeout(() => toast(`Лимит карманных превышен на ${money(ps.spent - ps.limit)}`, { type: 'error', timeout: 5000 }), 900);
    else if (ps.balance < 0) setTimeout(() => toast(`На карманных минус ${money(-ps.balance)} — пополните их`, { type: 'error', timeout: 5000, action: 'Пополнить', onAction: () => pocketTopupSheet(tx.person) }), 900);
    else if (ps.limit && ps.spent >= ps.limit * 0.85) setTimeout(() => toast(`До лимита карманных ${money(ps.limit - ps.spent)}`, { type: 'warn', timeout: 4500 }), 900);
  }
  const b = store.budgets().find((x) => x.categoryId === tx.categoryId);
  if (!b) return;
  const spent = store.inMonth(store.list('transactions'), month).filter((t) => t.type === 'expense' && t.categoryId === tx.categoryId).reduce((s, t) => s + t.amount, 0);
  const cat = store.categoryOf(tx);
  if (spent > b.limit) setTimeout(() => toast(`Лимит «${cat.name}» превышен на ${money(spent - b.limit)}`, { type: 'error', timeout: 5000 }), 1400);
  else if (spent >= b.limit * 0.8) setTimeout(() => toast(`«${cat.name}»: до лимита ${money(b.limit - spent)}`, { type: 'warn', timeout: 4500 }), 1400);
}

// ---------- Перевод между кошельками / взнос в котёл ----------

export function transferSheet(tx = null, preset = {}) {
  const editing = !!tx;
  const meId = store.me();
  const from = tx?.from || preset.from || store.defaultWallet(meId);
  const to = tx?.to || preset.to || store.wallets().find((w) => w.id !== from && w.id !== store.POT)?.id;
  const canSend = (w) => w.kind !== 'restricted';
  openSheet({
    title: 'Перевод',
    body: `<form autocomplete="off" novalidate>
      ${amountField(tx ? inputValue(tx.amount) : preset.amount)}
      <div class="field"><div class="label">Откуда</div>${picks('from', walletOptions(canSend), from)}</div>
      <div class="field"><div class="label">Куда</div>${picks('to', [...walletOptions(), ...(editing ? [] : store.shared().people.map((p) => ({ v: `pocket:${p.id}`, label: `🎈 Карманные · ${esc(p.name)}` })))], to)}</div>
      <p class="hint" id="pocketHint" hidden>🎈 Карманные пополняются из общих денег — деньги остаются на картах.</p>
      <div class="field"><div class="label">Кто переводит</div>${picks('person', peopleOptions(), tx?.person || meId)}</div>
      <div class="field"><div class="label">Дата</div>${datePicks(tx?.date || today())}</div>
      <label class="field"><span class="label">Комментарий</span><input class="input" name="note" maxlength="120" value="${esc(tx?.note || '')}"></label>
      <p class="hint">С иностранной карты перевести нельзя — ею можно только платить за покупки.</p>
      ${actions(editing, editing ? 'Сохранить' : 'Перевести', 'trDelete')}
    </form>`,
    onMount(body) {
      const form = body.querySelector('form');
      autosize(form.amount);
      if (!editing) setTimeout(() => form.amount.focus(), 280);
      bindDate(form);
      form.addEventListener('change', (e) => {
        if (e.target.name === 'to') {
          const isPocket = e.target.value.startsWith('pocket:');
          body.querySelector('#pocketHint').hidden = !isPocket;
          if (isPocket) {
            const pid = e.target.value.slice(7);
            form.querySelectorAll('input[name=person]').forEach((r) => { r.checked = r.value === pid; });
          }
        }
        if (e.target.name === 'from') {
          const w = store.get('wallets', e.target.value);
          if (w && w.owner !== 'common') form.querySelectorAll('input[name=person]').forEach((r) => { r.checked = r.value === w.owner; });
        }
      });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const value = readAmount(form.amount, tx?.amount);
        if (!(value > 0)) { form.amount.focus(); shake(form.amount.closest('.amount-field')); return; }
        const f = radioValue(form, 'from'), t = radioValue(form, 'to');
        if (t?.startsWith('pocket:')) {
          // перевод на карманные — всегда из общего котла на карту человека
          const pid = t.slice(7);
          store.put('transactions', {
            type: 'transfer', pocket: true, amount: value, from: store.POT, to: store.defaultWallet(pid), person: pid,
            date: form.date.value || today(), note: form.note.value.trim() || '🎈 На карманные', createdAt: Date.now(),
          });
          closeSheet(); celebrate();
          toast(`${store.personName(pid)}: +${money(value)} на карманные`, { type: 'success' });
          return;
        }
        if (!f || !t || f === t) { toast('Выберите разные кошельки', { type: 'error' }); return; }
        store.put('transactions', {
          ...(tx || {}), type: 'transfer', amount: value, from: f, to: t, person: radioValue(form, 'person'),
          date: form.date.value || today(), note: form.note.value.trim(), createdAt: tx?.createdAt || Date.now(),
        });
        closeSheet();
        if (!editing) celebrate(); else haptic();
      });
      body.querySelector('#trDelete')?.addEventListener('click', () => { closeSheet(true); deleteTransaction(tx); });
    },
  });
}


// ---------- Реакции и комментарии к операции ----------

const REACTIONS = ['❤️', '👍', '😂', '😮', '🙈', '💸'];

/** Блок реакций для окна операции: свои эмодзи и комментарий, плюс что ответил второй. */
export function reactionsBlock(tx) {
  const meId = store.me();
  const mine = store.get('reactions', store.reactionId(tx.id, meId)) || {};
  const others = store.reactionsFor(tx.id).filter((r) => r.person !== meId);
  return `<div class="field" id="reactBox"><div class="label">Реакция</div>
    ${others.map((r) => `<p class="small">${esc(store.personName(r.person))}: ${r.emoji ? esc(r.emoji) : ''} ${r.text ? `«${esc(r.text)}»` : ''}</p>`).join('')}
    <div class="chips">${REACTIONS.map((e) => `<button type="button" class="chip react ${mine.emoji === e ? 'on' : ''}" data-react="${e}">${e}</button>`).join('')}</div>
    <div class="row gap"><input class="input grow" id="reactText" maxlength="140" enterkeyhint="done" placeholder="Комментарий…" value="${esc(mine.text || '')}"><button type="button" class="btn ghost sm" id="reactSend">ОК</button></div>
  </div>`;
}

export function bindReactions(body, tx) {
  const meId = store.me();
  const id = store.reactionId(tx.id, meId);
  const save = (patch) => {
    const cur = store.get('reactions', id) || { id, txId: tx.id, person: meId };
    store.put('reactions', { ...cur, ...patch, at: Date.now() });
  };
  body.querySelectorAll('[data-react]').forEach((b) => b.addEventListener('click', () => {
    const on = b.classList.contains('on');
    body.querySelectorAll('[data-react]').forEach((el) => el.classList.remove('on'));
    if (!on) b.classList.add('on');
    save({ emoji: on ? '' : b.dataset.react });
    haptic();
  }));
  const text = body.querySelector('#reactText');
  const send = () => { save({ text: text.value.trim() }); toast('Комментарий сохранён', { type: 'success' }); };
  body.querySelector('#reactSend')?.addEventListener('click', send);
  text?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); send(); } });
}
