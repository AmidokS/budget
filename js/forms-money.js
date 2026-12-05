// Формы денег: кошелёк, порядок кошельков, цель и откладывание в неё. Долги — в forms-debts.js.

import * as store from './store.js';
import { openSheet, closeSheet, confirmDialog, toast, haptic } from './ui.js';
import { celebrate } from './fx.js';
import { esc, money, today, parseAmount, currencySign, inputValue, toBase, plural } from './utils.js';
import { WALLET_EMOJIS, GOAL_EMOJIS, readAmount, autosize, amountField, picks, peopleOptions, walletOptions, seg, bindSeg, radioValue, actions, shake, quickSteps } from './form-kit.js';
import { deleteTransaction } from './forms.js';
import { GOAL_KINDS, goalKind, cushionGoal, cushionState, monthsUntil } from './plan.js';

// ---------- Кошелёк ----------

/** Порядок кошельков: стрелками вверх/вниз, сохраняется для обоих. */
export function walletOrderSheet() {
  let ids = store.wallets().map((w) => w.id);
  const row = (id, i) => {
    const w = store.get('wallets', id);
    return `<div class="order-row" data-id="${id}"><span class="em sm">${esc(w.icon)}</span><b class="grow">${esc(w.name)}</b>
      <button type="button" class="icon-btn" data-mv="-1" ${i === 0 ? 'disabled' : ''} aria-label="Выше">↑</button>
      <button type="button" class="icon-btn" data-mv="1" ${i === ids.length - 1 ? 'disabled' : ''} aria-label="Ниже">↓</button></div>`;
  };
  openSheet({
    title: 'Порядок кошельков',
    body: `<div class="order-list" id="orderList"></div>
      <div class="form-actions"><button type="button" class="btn primary grow" id="orderSave">Готово</button></div>`,
    onMount(body) {
      const list = body.querySelector('#orderList');
      const draw = () => { list.innerHTML = ids.map(row).join(''); };
      draw();
      list.addEventListener('click', (e) => {
        const b = e.target.closest('[data-mv]'); if (!b) return;
        const i = ids.indexOf(b.closest('.order-row').dataset.id), j = i + Number(b.dataset.mv);
        if (j < 0 || j >= ids.length) return;
        [ids[i], ids[j]] = [ids[j], ids[i]];
        haptic(); draw();
      });
      body.querySelector('#orderSave').addEventListener('click', () => {
        ids.forEach((id, i) => { const w = store.get('wallets', id); if (w && w.order !== i) store.put('wallets', { ...w, order: i }); });
        closeSheet(); toast('Порядок сохранён', { type: 'success' });
      });
    },
  });
}

export function walletSheet(w = null) {
  let chosen = w?.icon || '💳';
  const isPot = w?.id === store.POT;
  openSheet({
    title: w ? 'Кошелёк' : 'Новый кошелёк',
    body: `<form autocomplete="off">
      <label class="field"><span class="label">${w ? 'Сколько на самом деле' : 'Сколько сейчас'}, ${esc(currencySign())}</span>
        <input class="input num" name="balance" inputmode="decimal" value="${w ? inputValue(store.walletBalance(w.id)) || '0' : ''}" placeholder="0"></label>
      <p class="hint">${w ? 'Поменяйте, если в приложении не та сумма, что на карте. Разница запишется как «⚖️ Корректировка» — это не доход и не расход.' : 'Текущий остаток — с него начнётся учёт.'}</p>
      <label class="field"><span class="label">Название</span><input class="input" name="name" required maxlength="40" value="${esc(w?.name || '')}" placeholder="Карта, наличные…"></label>
      ${isPot ? '' : `<div class="field"><div class="label">Чей</div>${picks('owner', [...peopleOptions(), { v: 'common', label: 'Общий' }], w?.owner || store.me())}</div>
      <div class="field"><div class="label">Тип</div>${picks('kind', [{ v: 'card', label: 'Карта' }, { v: 'cash', label: 'Наличные' }, { v: 'restricted', label: 'Только покупки' }], w?.kind || 'card')}</div>`}
      <div class="field"><div class="label">Значок</div><div class="emoji-grid">${WALLET_EMOJIS.map((e) => `<button type="button" class="emoji ${e === chosen ? 'on' : ''}" data-e="${e}">${e}</button>`).join('')}</div></div>
      ${actions(w && !isPot, 'Сохранить', 'wDelete')}
    </form>`,
    onMount(body) {
      const form = body.querySelector('form');
      body.querySelector('.emoji-grid').addEventListener('click', (e) => {
        const b = e.target.closest('.emoji'); if (!b) return;
        chosen = b.dataset.e; body.querySelectorAll('.emoji').forEach((x) => x.classList.toggle('on', x === b));
      });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const name = form.name.value.trim();
        if (!name) return;
        const rec = store.put('wallets', { ...(w || {}), name, icon: chosen, owner: isPot ? 'common' : radioValue(form, 'owner'), kind: isPot ? 'pot' : radioValue(form, 'kind'), order: w?.order ?? 50 });
        // новая сумма баланса → корректировка на разницу
        const raw = form.balance.value.trim().replace(/^−/, '-');
        const neg = raw.startsWith('-');
        const target = raw ? (neg ? -1 : 1) * Math.abs(readAmount({ value: raw.replace(/^-/, ''), defaultValue: '' })) : null;
        const cur = w ? store.walletBalance(w.id) : 0;
        const untouched = w && form.balance.value === form.balance.defaultValue;
        const diff = !untouched && target != null && Number.isFinite(target) ? Math.round((target - cur) * 100) / 100 : 0;
        if (Math.abs(diff) >= 0.01) {
          // поправили остаток ещё раз в тот же день (опечатка) — одна корректировка за день, а не цепочка «+1 100 / −1 100»
          const same = store.list('transactions').find((t) => t.type === 'adjust' && t.wallet === rec.id && t.date === today());
          if (same) {
            const amount = Math.round((same.amount + diff) * 100) / 100;
            if (Math.abs(amount) < 0.01) store.remove('transactions', same.id);
            else store.put('transactions', { ...same, amount });
          } else {
            store.put('transactions', { type: 'adjust', wallet: rec.id, amount: diff, person: rec.owner === 'common' ? store.me() : rec.owner, date: today(), note: w ? 'Корректировка баланса' : 'Начальный остаток', createdAt: Date.now() });
          }
        }
        closeSheet(); toast(Math.abs(diff) >= 0.01 ? `Баланс: ${money(target)}` : 'Кошелёк сохранён', { type: 'success' });
      });
      body.querySelector('#wDelete')?.addEventListener('click', async () => {
        // остаток не должен молча пропасть из «На всех счетах»: сначала перевести или поставить баланс 0
        const left = store.walletBalance(w.id);
        if (Math.abs(left) >= 0.01) { toast(`На кошельке ${money(left)}. Переведите остаток или поставьте баланс 0 — тогда кошелёк можно удалить.`, { type: 'error', timeout: 6000 }); return; }
        const used = store.list('transactions').some((t) => t.wallet === w.id || t.from === w.id || t.to === w.id);
        if (await confirmDialog(used ? 'По кошельку есть операции — они останутся, но кошелёк пропадёт из списка.' : `Удалить «${w.name}»?`)) store.remove('wallets', w.id);
      });
    },
  });
}

// ---------- Цель ----------

const KIND_HELP = {
  goal: 'Копите на что-то конкретное: отпуск, ноутбук, первый взнос. Со сроком приложение посчитает, сколько откладывать в месяц.',
  cushion: 'Запас на непредвиденное: болезнь, потеря работы, поломка. Обычно советуют 3–6 месяцев обязательных трат. Тратить только в крайнем случае.',
  sinking: 'Трата раз в год или реже: страховка, техосмотр, подарки на праздники. Делим сумму на месяцы до срока — и откладываем понемногу.',
};

export function goalSheet(goal = null, { kind: presetKind } = {}) {
  let kind = goal ? goalKind(goal) : presetKind || 'goal';
  const kindInfo = (k) => GOAL_KINDS.find((x) => x.v === k);
  let chosen = goal?.icon || kindInfo(kind).icon;
  const cs = cushionState();
  const otherCushion = cushionGoal();
  const cats = store.categories('expense');
  const defCat = goal?.categoryId || cats.find((c) => /страх|авто|транспорт/i.test(c.name))?.id || cats[0]?.id;
  const titleFor = (k) => (goal ? { goal: 'Цель', cushion: 'Подушка безопасности', sinking: 'Трата раз в год' }[k] : { goal: 'Новая цель', cushion: 'Подушка безопасности', sinking: 'Новая трата раз в год' }[k]);
  openSheet({
    title: titleFor(kind),
    body: `<form autocomplete="off">
      ${seg('kind', GOAL_KINDS.map((k) => ({ v: k.v, label: k.label })), kind)}
      <p class="hint" id="kindHint"></p>
      <label class="field"><span class="label">Название</span><input class="input" name="name" required maxlength="40" value="${esc(goal?.name || (kind === 'cushion' ? 'Подушка безопасности' : ''))}" placeholder="Отпуск, ноутбук…"></label>
      <div class="row gap" style="align-items:flex-end">
        <label class="field grow"><span class="label" id="targetLabel">Нужно, ${esc(currencySign())}</span><input class="input num" name="target" inputmode="decimal" value="${goal?.target ? inputValue(goal.target) : ''}" placeholder="0"></label>
        <label class="field grow" data-k="goal"><span class="label">Срок</span><input class="input" type="date" name="deadline" value="${goal?.deadline || ''}" style="color-scheme:dark"></label>
        <label class="field grow" data-k="sinking"><span class="label">Когда платить</span><input class="input" type="date" name="due" value="${goal?.due || ''}" style="color-scheme:dark"></label>
      </div>
      <div class="chips mt-s" data-k="cushion">${cs.essentials > 0
        ? `<button type="button" class="chip" data-target="${inputValue(cs.target3)}">3 месяца · ${money(cs.target3, { compact: true })}</button><button type="button" class="chip" data-target="${inputValue(cs.target6)}">6 месяцев · ${money(cs.target6, { compact: true })}</button>`
        : ''}</div>
      <label class="switch-row" data-k="sinking"><input type="checkbox" name="yearly" ${!goal || goal.repeat === 'yearly' ? 'checked' : ''}> Повторяется каждый год</label>
      <label class="field" data-k="sinking"><span class="label">Когда заплатите — записать как трату</span><select class="input" name="categoryId">${cats.map((c) => `<option value="${c.id}" ${c.id === defCat ? 'selected' : ''}>${esc(c.icon)} ${esc(c.name)}</option>`).join('')}</select></label>
      <p class="hint" id="planHint"></p>
      ${goal ? '' : `<label class="field"><span class="label">Уже отложено</span><input class="input num" name="initial" inputmode="decimal" placeholder="0"></label>`}
      <div class="field"><div class="label">Значок</div><div class="emoji-grid">${GOAL_EMOJIS.map((e) => `<button type="button" class="emoji ${e === chosen ? 'on' : ''}" data-e="${e}">${e}</button>`).join('')}</div></div>
      ${goal ? `<div class="row gap" style="margin-top:18px"><button type="button" class="btn ghost grow" id="gIn">Отложить</button><button type="button" class="btn ghost grow" id="gOut">Снять</button>${goalKind(goal) === 'sinking' ? '<button type="button" class="btn ghost grow" id="gPay">Оплатить</button>' : ''}</div>` : ''}
      ${actions(!!goal, goal ? 'Сохранить' : kind === 'sinking' ? 'Создать' : 'Создать цель', 'goalDelete')}
    </form>`,
    onMount(body, dlg) {
      const form = body.querySelector('form');
      const setIcon = (e) => { chosen = e; body.querySelectorAll('.emoji').forEach((x) => x.classList.toggle('on', x.dataset.e === e)); };
      const show = () => {
        body.querySelectorAll('[data-k]').forEach((el) => { el.hidden = el.dataset.k !== kind; });
        body.querySelector('#kindHint').textContent = KIND_HELP[kind];
        body.querySelector('#targetLabel').textContent = `${kind === 'sinking' ? 'Сумма' : 'Нужно'}, ${currencySign()}`;
        form.name.placeholder = kind === 'sinking' ? 'Страховка авто, техосмотр…' : kind === 'cushion' ? 'Подушка безопасности' : 'Отпуск, ноутбук…';
        const h = dlg?.querySelector('.sheet-head h2');
        if (h) h.textContent = titleFor(kind);
        hint();
      };
      const hint = () => {
        const target = parseAmount(form.target.value);
        const due = kind === 'sinking' ? form.due.value : kind === 'goal' ? form.deadline.value : '';
        const saved = goal ? store.goalSaved(goal) : readAmount(form.initial || { value: '' }) || 0;
        const el = body.querySelector('#planHint');
        if (!(target > 0) || !due) {
          el.textContent = kind === 'cushion' && cs.essentials > 0 ? `Обязательные траты ≈ ${money(cs.essentials, { compact: true })} в месяц${cs.estimate ? ' (оценка)' : ''}.` : '';
          return;
        }
        const left = Math.max(0, toBase(target) - saved);
        const m = monthsUntil(due);
        el.textContent = left > 0 ? `Чтобы успеть к ${due.split('-').reverse().join('.')}, откладывайте по ${money(left / m, { compact: true })} в месяц (${m} ${plural(m, 'месяц', 'месяца', 'месяцев')}).` : 'Уже накоплено 👍';
      };
      bindSeg(body, 'kind', (v) => {
        kind = v;
        if (kind === 'cushion' && !form.name.value.trim()) form.name.value = 'Подушка безопасности';
        if (!goal || chosen === kindInfo(goalKind(goal)).icon) setIcon(kindInfo(kind).icon);
        show();
      });
      form.addEventListener('input', hint);
      body.querySelectorAll('[data-target]').forEach((b) => b.addEventListener('click', () => { form.target.value = b.dataset.target; hint(); }));
      body.querySelector('.emoji-grid').addEventListener('click', (e) => {
        const b = e.target.closest('.emoji'); if (!b) return;
        setIcon(b.dataset.e);
      });
      show();
      body.querySelector('#gIn')?.addEventListener('click', () => goalTransferSheet(goal, null, 'in'));
      body.querySelector('#gOut')?.addEventListener('click', () => goalTransferSheet(goal, null, 'out'));
      body.querySelector('#gPay')?.addEventListener('click', () => { closeSheet(true); import('./plan-views.js').then((p) => p.envelopePaySheet(goal)); });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const target = readAmount(form.target, goal?.target);
        if (!form.name.value.trim() || !(target > 0)) { toast('Укажите название и сумму', { type: 'error' }); return; }
        if (kind === 'sinking' && !form.due.value) { toast('Укажите, когда платить', { type: 'error' }); form.due.focus(); return; }
        if (kind === 'cushion' && otherCushion && otherCushion.id !== goal?.id) { toast('Подушка уже есть — откладывайте в неё', { type: 'error' }); return; }
        store.put('goals', {
          ...(goal || {}), kind, name: form.name.value.trim(), target, icon: chosen,
          deadline: kind === 'goal' ? form.deadline.value : '',
          due: kind === 'sinking' ? form.due.value : '',
          repeat: kind === 'sinking' && form.yearly.checked ? 'yearly' : '',
          categoryId: kind === 'sinking' ? form.categoryId.value : '',
          done: kind === 'sinking' && goal?.done && form.due.value >= today() ? false : goal?.done || false,
          initial: goal ? goal.initial || 0 : readAmount(form.initial) || 0, createdAt: goal?.createdAt || Date.now(),
        });
        closeSheet(); toast(goal ? 'Сохранено' : kind === 'sinking' ? 'Копилка создана — приложение предложит откладывать с зарплаты' : 'Цель создана', { type: 'success' });
      });
      body.querySelector('#goalDelete')?.addEventListener('click', async () => {
        const saved = store.goalSaved(goal);
        if (!await confirmDialog(saved > 0 ? `В цели ${money(saved)}. Отложенное вернётся в кошельки.` : `Удалить «${goal.name}»?`)) return;
        // историю не стираем (иначе задним числом поменялись бы прошлые месяцы): отложенное возвращается
        // сегодняшним снятием — в те кошельки, с которых откладывали
        const byWallet = new Map();
        for (const t of store.list('transactions')) {
          if (t.type !== 'goal' || t.goalId !== goal.id) continue;
          const k = `${t.wallet || ''}|${t.person || ''}`;
          byWallet.set(k, (byWallet.get(k) || 0) + t.amount);
        }
        // возвращаем столько, сколько в цели сейчас (без «уже было отложено» — его в кошельках не было),
        // начиная с кошелька, с которого откладывали больше всего
        let rest = Math.round([...byWallet.values()].reduce((s, v) => s + v, 0) * 100) / 100;
        let n = 0;
        for (const [k, v] of [...byWallet].sort((a, b) => b[1] - a[1])) {
          const amount = Math.round(Math.min(v, rest) * 100) / 100;
          if (!(amount > 0.005)) break;
          rest -= amount;
          const [wallet, person] = k.split('|');
          store.put('transactions', { type: 'goal', goalId: goal.id, amount: -amount, wallet: wallet || store.defaultWallet(person || store.me()), person: person || store.me(), date: today(), note: `Цель «${goal.name}» удалена`, createdAt: Date.now() + n++ });
        }
        store.remove('goals', goal.id);
      });
    },
  });
}

export function goalTransferSheet(goal, tx = null, direction = 'in') {
  if (!goal && !tx) return;
  const editing = !!tx;
  let dir = tx ? (tx.amount >= 0 ? 'in' : 'out') : direction;
  const saved = goal ? store.goalSaved(goal) : 0;
  openSheet({
    title: goal ? `${goal.icon || '🎯'} ${goal.name}` : 'Копилка',
    body: `<form autocomplete="off" novalidate>
      ${goal ? `<p class="lead center">Накоплено ${money(saved)} из ${money(goal.target)}</p>` : ''}
      ${seg('dir', [{ v: 'in', label: 'Отложить' }, { v: 'out', label: 'Снять' }], dir)}
      ${amountField(tx ? inputValue(Math.abs(tx.amount)) : '')}
      ${goal && !editing ? `<div class="chips" style="justify-content:center" id="quick">
        ${quickSteps().map((v) => `<button type="button" class="chip" data-v="${v}">${v} ${esc(currencySign())}</button>`).join('')}
        ${goal.target - saved > 0 ? `<button type="button" class="chip" data-v="${inputValue(goal.target - saved).replace(',', '.')}">Всё до цели</button>` : ''}
      </div>` : ''}
      <div class="field"><div class="label">Кошелёк</div>${picks('wallet', walletOptions((w) => w.kind !== 'restricted'), tx?.wallet || store.defaultWallet(store.me()))}</div>
      <div class="field"><div class="label">Кто</div>${picks('person', peopleOptions(), tx?.person || store.me())}</div>
      ${actions(editing, editing ? 'Сохранить' : 'Готово', 'gtDelete')}
    </form>`,
    onMount(body) {
      const form = body.querySelector('form');
      autosize(form.amount);
      if (!editing) setTimeout(() => form.amount.focus(), 280);
      bindSeg(body, 'dir', (v) => { dir = v; });
      body.querySelector('#quick')?.addEventListener('click', (e) => {
        const b = e.target.closest('[data-v]');
        if (b) { form.amount.value = String(b.dataset.v).replace('.', ','); form.amount.dispatchEvent(new Event('input')); }
      });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const v = readAmount(form.amount, tx ? Math.abs(tx.amount) : 0);
        if (!(v > 0)) { form.amount.focus(); shake(form.amount.closest('.amount-field')); return; }
        const current = tx ? saved - tx.amount : saved;
        if (goal && dir === 'out' && v > current + 0.001) { toast(`В цели только ${money(current)}`, { type: 'error' }); return; }
        store.put('transactions', {
          ...(tx || {}), type: 'goal', goalId: goal?.id || tx?.goalId || null, amount: dir === 'in' ? v : -v,
          wallet: radioValue(form, 'wallet'), person: radioValue(form, 'person'), date: tx?.date || today(), createdAt: tx?.createdAt || Date.now(), note: tx?.note || '',
        });
        closeSheet();
        const after = goal ? store.goalSaved(goal) : 0;
        if (goal && dir === 'in' && after >= goal.target && saved < goal.target) { celebrate(true); toast(`🎉 Цель «${goal.name}» достигнута!`, { type: 'success', timeout: 6000 }); }
        else if (!editing) celebrate(); else haptic();
      });
      body.querySelector('#gtDelete')?.addEventListener('click', () => { closeSheet(true); deleteTransaction(tx); });
    },
  });
}
