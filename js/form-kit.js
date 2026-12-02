// Общие куски форм: поле суммы, «таблетки», переключатели, дата, калькулятор в поле суммы.
// Все суммы вводятся в выбранной валюте и сохраняются в злотых.

import * as store from './store.js';
import { icon, haptic, onSheetMount } from './ui.js';
import { esc, today, addDays, parseAmount, currencySign, getCurrency, toBase } from './utils.js';

export const EMOJIS = ['🛒', '🍽️', '☕', '🍔', '🚗', '⛽', '🚕', '🚌', '🏠', '💡', '💧', '📱', '🌐', '📺', '💊', '🏥', '🦷', '👕', '👟', '💄',
  '💇', '🎬', '🎮', '🎵', '📚', '🎓', '🏋️', '⚽', '✈️', '🏖️', '🎁', '🎉', '🐶', '🐱', '👶', '🧸', '🧹', '🛋️', '🔧', '🚿',
  '💼', '💻', '💰', '💳', '🏦', '📈', '🪙', '💵', '🎯', '❤️', '🍷', '🍕', '🥦', '🧾', '📦', '🛠️', '🌳', '🚲', '💍', '🌍'];
export const WALLET_EMOJIS = ['💳', '💵', '🫙', '🌍', '🏦', '🪙', '💰', '👛', '🐷', '🧧', '📱', '💶'];
export const GOAL_EMOJIS = ['🎯', '🏖️', '✈️', '🏠', '🚗', '💍', '👶', '🎓', '💻', '📱', '🛋️', '🎁', '🩺', '🛟', '🐶', '🎄'];

/** Сумма из поля (в выбранной валюте) → злотые. Если поле не трогали — прежняя сумма без округлений. */
export function readAmount(input, originalPln) {
  if (originalPln && input.value === input.defaultValue) return originalPln;
  // «86,40+12» с клавиатуры приложения — посчитать
  const v = isExpr(input.value) ? Math.round(calcExpr(input.value) * 100) / 100 : parseAmount(input.value);
  return v > 0 ? toBase(v) : v;
}

/** Большое поле суммы растягивается по содержимому. */
export function autosize(input) {
  const fit = () => { input.style.width = `${Math.max(1, input.value.length || input.placeholder.length) + 0.6}ch`; };
  input.addEventListener('input', fit);
  fit();
}

export const amountField = (value, cls = '') => `<label class="amount-field ${cls}">
  <input name="amount" inputmode="decimal" placeholder="0" value="${value || ''}" enterkeyhint="done" aria-label="Сумма">
  <span class="cur">${esc(currencySign())}</span></label>`;

/** Ряд «таблеток» с выбором одного варианта. */
export const picks = (name, options, selected) => `<div class="chips" role="radiogroup">${options.map((o) => `
  <label class="pick"><input type="radio" name="${name}" value="${esc(o.v)}" ${o.v === selected ? 'checked' : ''} ${o.disabled ? 'disabled' : ''}><span>${o.label}</span></label>`).join('')}</div>`;

export const peopleOptions = () => store.shared().people.map((p) => ({ v: p.id, label: esc(p.name) }));
export const walletOptions = (filter = () => true) => store.wallets().filter(filter).map((w) => ({ v: w.id, label: `${esc(w.icon)} ${esc(w.name)}` }));

export const seg = (name, options, selected) => `<div class="seg full" data-seg="${name}">${options.map((o) => `<button type="button" data-v="${o.v}" class="${o.v === selected ? 'on' : ''}">${o.label}</button>`).join('')}</div>`;
export function bindSeg(body, name, onChange) {
  body.querySelectorAll(`[data-seg="${name}"] button`).forEach((b) => b.addEventListener('click', () => {
    body.querySelectorAll(`[data-seg="${name}"] button`).forEach((x) => x.classList.toggle('on', x === b));
    onChange(b.dataset.v);
  }));
}
/** Чья трата: общая (котёл), личная (из карманных), обязательная (моя, но не из карманных: аренда авто и т.п.). */
export const SCOPES = [{ v: 'shared', label: '🫙 Общая' }, { v: 'personal', label: '🎈 Личная' }, { v: 'fixed', label: '📌 Обязат.' }];
export const segValue = (body, name) => body.querySelector(`[data-seg="${name}"] button.on`)?.dataset.v;
export const radioValue = (form, name) => form.querySelector(`input[name="${name}"]:checked`)?.value;

export function datePicks(date) {
  const isToday = date === today(), isYesterday = date === addDays(today(), -1);
  return `<div class="chips">
    <label class="pick"><input type="radio" name="dateQuick" value="${today()}" ${isToday ? 'checked' : ''}><span>Сегодня</span></label>
    <label class="pick"><input type="radio" name="dateQuick" value="${addDays(today(), -1)}" ${isYesterday ? 'checked' : ''}><span>Вчера</span></label>
    <label class="date-pick ${!isToday && !isYesterday ? 'on' : ''}">${icon('calendar', 16)}<input type="date" name="date" value="${date}" max="2100-12-31"></label>
  </div>`;
}
export function bindDate(form) {
  const dateInput = form.date;
  form.querySelectorAll('input[name=dateQuick]').forEach((r) => r.addEventListener('change', () => {
    dateInput.value = r.value; dateInput.closest('.date-pick').classList.remove('on');
  }));
  dateInput.addEventListener('change', () => {
    form.querySelectorAll('input[name=dateQuick]').forEach((r) => { r.checked = r.value === dateInput.value; });
    dateInput.closest('.date-pick').classList.toggle('on', ![today(), addDays(today(), -1)].includes(dateInput.value));
  });
}

export const actions = (editing, label, delId) => `<div class="form-actions">
  ${editing ? `<button type="button" class="btn danger" id="${delId}" aria-label="Удалить">${icon('trash', 20)}</button>` : ''}
  <button class="btn primary grow" type="submit">${label}</button></div>`;

export function shake(field) { field.classList.add('shake'); setTimeout(() => field.classList.remove('shake'), 400); }

export function usageOrder(type) {
  const since = addDays(today(), -120);
  const counts = {};
  for (const t of store.list('transactions')) if (t.type === type && t.date >= since) counts[t.categoryId] = (counts[t.categoryId] || 0) + 1;
  return store.categories(type).sort((a, b) => (counts[b.id] || 0) - (counts[a.id] || 0) || (a.order ?? 999) - (b.order ?? 999));
}


/** Сумма из выражения «86,40+12-5» (калькулятор в поле суммы). Только числа и + − × ÷ ( ). */
export function calcExpr(str) {
  const src = String(str || '').replace(/\s/g, '').replace(/,/g, '.').replace(/[×x*]/g, '*').replace(/[÷:/]/g, '/').replace(/[−–]/g, '-');
  if (!src || /[^0-9.+\-*/()]/.test(src)) return NaN;
  let i = 0;
  const num = () => { const m = /^\d*\.?\d+|^\d+\.?/.exec(src.slice(i)); if (!m) return NaN; i += m[0].length; return parseFloat(m[0]); };
  const factor = () => {
    if (src[i] === '-') { i++; return -factor(); }
    if (src[i] === '(') { i++; const v = expr(); if (src[i] === ')') i++; return v; }
    return num();
  };
  const term = () => { let v = factor(); while (src[i] === '*' || src[i] === '/') { const op = src[i++]; const r = factor(); v = op === '*' ? v * r : v / r; } return v; };
  const expr = () => { let v = term(); while (src[i] === '+' || src[i] === '-') { const op = src[i++]; const r = term(); v = op === '+' ? v + r : v - r; } return v; };
  const v = expr();
  return i === src.length && Number.isFinite(v) ? Math.round(v * 100) / 100 : NaN;
}
export const isExpr = (str) => /[+\-*/×÷:−–]/.test(String(str || '').replace(/^\s*-/, ''));

/** Быстрые суммы — круглые числа в выбранной валюте. */
export const quickSteps = () => ({ UAH: [500, 1000, 2000, 5000], USD: [10, 25, 50, 100], EUR: [10, 25, 50, 100] }[getCurrency()] || [50, 100, 200, 500]);

/** Помощники форм — для окон из других модулей (желания). */
export const formKit = { seg, bindSeg, segValue, picks, radioValue, amountField, autosize, readAmount, actions, shake, peopleOptions, walletOptions };

// ---------- Своя цифровая клавиатура для суммы ----------
// На телефоне системная клавиатура закрывает пол-экрана вместе с категориями. В шторках с большим полем суммы
// вместо неё внизу показываем компактные кнопки: цифры, запятая, «+» и «−» (калькулятор), стереть и «готово».

const KEYS = [
  ['1'], ['2'], ['3'], ['back', 'fn', 'Стереть'],
  ['4'], ['5'], ['6'], ['+', 'op', 'Плюс'],
  ['7'], ['8'], ['9'], ['-', 'op', 'Минус'],
  [',', '', 'Запятая'], ['0'], ['hide', 'fn', 'Спрятать клавиатуру'], ['ok', 'ok', 'Готово'],
];
const OPS = /[+\-]/;
const touchScreen = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

/** Ввод одной клавиши: value и позиция курсора → новое значение и позиция (или null — клавишу игнорируем). */
export function keypadInput(value, a, b, key) {
  const v = String(value || '');
  const before = v.slice(0, a), after = v.slice(b);
  const seg = before.split(OPS).pop();          // число, в котором курсор
  if (key === 'back') {
    if (a !== b) return { value: before + after, pos: a };
    if (!a) return null;
    return { value: v.slice(0, a - 1) + after, pos: a - 1 };
  }
  if (key === 'clear') return { value: '', pos: 0 };
  if (key === '+' || key === '-') {
    if (!before) return null;                     // с оператора не начинаем
    if (OPS.test(before.slice(-1)) || before.endsWith(',')) return { value: before.slice(0, -1) + key + after, pos: a };
    return { value: before + key + after, pos: a + 1 };
  }
  if (key === ',') {
    if (seg.includes(',') || seg.includes('.')) return null;
    const ins = seg ? ',' : '0,';
    return { value: before + ins + after, pos: a + ins.length };
  }
  if (/^\d$/.test(key)) {
    if (!after && /[,.]\d{2}$/.test(seg)) return null; // копейки — не больше двух знаков
    if (seg.replace(/[,.].*/, '').length >= 9) return null;
    if (seg === '0') return { value: before.slice(0, -1) + key + after, pos: a }; // «0» → «5», а не «05»
    return { value: before + key + after, pos: a + 1 };
  }
  return null;
}

/** Подключить клавиатуру к полю суммы в шторке (вызывается для каждой открытой шторки). */
export function bindKeypad(root) {
  const input = root?.querySelector('.amount-field input[name=amount]');
  const form = input?.form;
  if (!input || !form || input.dataset.kp || !touchScreen()) return;
  input.dataset.kp = '1';
  input.setAttribute('inputmode', 'none'); // поле с курсором, но без системной клавиатуры
  let dock = form.querySelector('.form-actions');
  if (!dock) { dock = document.createElement('div'); dock.className = 'form-actions kp-only'; form.append(dock); }
  const submit = dock.querySelector('[type=submit]');
  const kp = document.createElement('div');
  kp.className = 'keypad';
  kp.dataset.noSwipe = '';
  kp.innerHTML = KEYS.map(([k, cls = '', label = '']) => {
    const face = k === 'back' ? icon('backspace', 24) : k === 'hide' ? icon('down', 24) : k === 'ok' ? icon('check', 26)
      : k === '-' ? '−' : esc(k);
    return `<button type="button" class="${cls}" data-k="${esc(k)}"${label ? ` aria-label="${label}"` : ''}>${face}</button>`;
  }).join('');
  dock.prepend(kp);

  const open = (on) => { dock.classList.toggle('kp-on', on); };
  input.addEventListener('focus', () => open(true));
  // в другом поле (комментарий) — обычная клавиатура, наша прячется
  form.addEventListener('focusin', (e) => {
    const t = e.target;
    if (t !== input && t.matches('input:not([type=radio]):not([type=checkbox]), textarea, select')) open(false);
  });

  const finish = () => {
    if (!isExpr(input.value)) return;
    const v = calcExpr(input.value);
    if (Number.isFinite(v) && v > 0) { input.value = String(Math.round(v * 100) / 100).replace('.', ','); input.dispatchEvent(new Event('input', { bubbles: true })); }
  };
  const press = (key) => {
    if (key === 'hide') { finish(); open(false); input.blur(); return; }
    if (key === 'ok') {
      finish();
      if (submit) form.requestSubmit(submit); else { open(false); input.blur(); }
      return;
    }
    const focused = document.activeElement === input;
    const len = input.value.length;
    const a = focused ? input.selectionStart ?? len : len;
    const b = focused ? input.selectionEnd ?? len : len;
    const r = keypadInput(input.value, a, b, key);
    if (!r) { haptic(20); return; }
    input.value = r.value;
    if (!focused) input.focus({ preventScroll: true });
    try { input.setSelectionRange(r.pos, r.pos); } catch { /* не текстовое поле */ }
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };

  // pointerdown + preventDefault: поле суммы не теряет фокус и курсор
  let holdTimer = null, held = false;
  kp.addEventListener('pointerdown', (e) => {
    const b = e.target.closest('[data-k]');
    if (!b) return;
    e.preventDefault();
    haptic(6);
    held = false;
    if (b.dataset.k === 'back') holdTimer = setTimeout(() => { held = true; press('clear'); haptic(30); }, 500); // долго держать — стереть всё
  });
  const release = () => { clearTimeout(holdTimer); holdTimer = null; };
  kp.addEventListener('pointerup', release);
  kp.addEventListener('pointercancel', release);
  kp.addEventListener('pointerleave', release);
  kp.addEventListener('click', (e) => {
    const b = e.target.closest('[data-k]');
    if (!b) return;
    if (held) { held = false; return; }
    press(b.dataset.k);
  });
  // новая сумма — клавиатура сразу открыта (как и было с системной); у заполненной — по касанию поля
  if (!input.value || document.activeElement === input) open(true);
}

onSheetMount((body) => bindKeypad(body));

