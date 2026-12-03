// Вкладка «Желания»: свои, второго человека и общие желания пары.
// У желания может быть фото, ссылка, размер/цвет/магазин, повод с датой и копилка из карманных.

import * as store from './store.js';
import * as sync from './sync.js';
import { ui, openSheet, closeSheet, toast, haptic, confirmDialog } from './ui.js';
import { celebrate } from './fx.js';
import { card, bar, moneyTabs } from './view-kit.js';
import { transactionSheet, formKit } from './forms.js';
import { esc, money, inputValue, currencySign, today, parseDate, shortDate, monthKey, plural, toISODate } from './utils.js';
import { workTime } from './plan.js';

const { seg, bindSeg, picks, radioValue, amountField, autosize, readAmount, actions, shake, walletOptions } = formKit;

export const PRIORITIES = [{ v: '0', label: '🔥 Очень хочу' }, { v: '1', label: '🙂 Хочу' }, { v: '2', label: '💭 Когда-нибудь' }];
export const OCCASIONS = [
  { v: '', label: 'Без повода' }, { v: 'birthday', label: '🎂 День рождения' }, { v: 'newyear', label: '🎄 Новый год' },
  { v: 'anniversary', label: '💍 Годовщина' }, { v: 'other', label: '🎉 Другое' },
];
const OCC_ICON = { birthday: '🎂', newyear: '🎄', anniversary: '💍', other: '🎉' };

// ---------- Копилка желания ----------

/** Сколько отложено на желание (всего и по людям). Откладывания — операции type 'goal' с wishId. */
export function wishSaved(w) {
  const by = {};
  let total = 0;
  for (const t of store.list('transactions')) {
    if (t.type !== 'goal' || t.wishId !== w.id) continue;
    by[t.person] = (by[t.person] || 0) + t.amount;
    total += t.amount;
  }
  return { total: Math.round(total * 100) / 100, by };
}

/** Через сколько дней повод (null — нет даты). Ежегодные поводы переносятся на следующий год. */
export function daysToOccasion(w) {
  if (!w.occasionDate) return null;
  const now = parseDate(today());
  let d = parseDate(w.occasionDate);
  if (w.occasion && w.occasion !== 'other') {
    d.setFullYear(now.getFullYear());
    if (d < now) d.setFullYear(now.getFullYear() + 1);
  }
  return Math.round((d - now) / 864e5);
}
/** Таймер «подумать»: сколько осталось (или что время вышло). */
export function coolState(w) {
  if (!w?.coolUntil || w.done) return null;
  const left = w.coolUntil - Date.now();
  if (left <= 0) return { over: true, text: '💭 Всё ещё хочется?' };
  const h = Math.ceil(left / 3600e3);
  return { over: false, hours: h, text: h >= 48 ? `⏳ ${Math.round(h / 24)} ${plural(Math.round(h / 24), 'день', 'дня', 'дней')}` : `⏳ ещё ${h} ч` };
}

const occasionText = (w) => {
  const n = daysToOccasion(w);
  if (n == null) return w.occasion ? OCCASIONS.find((o) => o.v === w.occasion)?.label || '' : '';
  const when = n === 0 ? 'сегодня' : n === 1 ? 'завтра' : n < 0 ? 'прошло' : `через ${n} ${plural(n, 'день', 'дня', 'дней')}`;
  return `${OCC_ICON[w.occasion] || '📅'} ${shortDate(w.occasionDate).replace(/\s\d{4}$/, '')} · ${when}`;
};

// ---------- Фото ----------

/** Сжать фото до ~720px JPEG, чтобы влезло в базу (обычно 40–90 КБ). */
async function decodeImage(file) {
  if (window.createImageBitmap) {
    try { const b = await createImageBitmap(file, { imageOrientation: 'from-image' }); return { img: b, w: b.width, h: b.height }; } catch { /* ниже — запасной способ */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    if (img.decode) await img.decode().catch(() => {});
    return { img, w: img.naturalWidth, h: img.naturalHeight };
  } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}

async function compressImage(file, max = 1280, q = 0.78) {
  {
    const { img, w, h } = await decodeImage(file);
    if (!w || !h) throw new Error('empty image');
    const k = Math.min(1, max / Math.max(w, h));
    const c = document.createElement('canvas');
    c.width = Math.round(w * k); c.height = Math.round(h * k);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    img.close?.();
    return c.toDataURL('image/jpeg', q);
  }
}

const PHOTO_EMPTY = '<span class="wish-photo ph big">🖼<small>Нажмите, чтобы выбрать фото</small></span>';
const photoTag = (w, cls = '') => w.photoAt
  ? `<img class="wish-photo ${cls}" data-photo="${w.id}" data-at="${w.photoAt}" alt="">`
  : `<span class="wish-photo ph ${cls}">${w.person === store.COMMON ? '💞' : '🎁'}</span>`;

/** Фото на весь экран (поверх окна). Закрыть — нажать в любом месте. Можно увеличивать пальцами. */
export function showPhoto(src) {
  const dlg = document.createElement('dialog');
  dlg.className = 'photo-full';
  dlg.innerHTML = `<img src="${src}" alt=""><button type="button" class="photo-close" aria-label="Закрыть">✕</button>`;
  document.body.appendChild(dlg);
  const close = () => { dlg.classList.add('out'); setTimeout(() => dlg.remove(), 180); };
  dlg.addEventListener('click', close);
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  dlg.showModal();
}

/** Подставить фото в <img data-photo> (из кэша телефона или из базы). */
export function hydratePhotos(root) {
  root.querySelectorAll('img[data-photo]:not([src])').forEach((img) => {
    sync.loadPhoto(img.dataset.photo, Number(img.dataset.at)).then((d) => {
      if (d) img.src = d; else img.replaceWith(Object.assign(document.createElement('span'), { className: `${img.className} ph`, textContent: '🎁' }));
    });
  });
}

// ---------- Экран ----------

export function wishesView() {
  const meId = store.me(), pid = store.partner();
  const tab = ui.wishTab || 'mine';
  const owner = tab === 'mine' ? meId : tab === 'partner' ? pid : store.COMMON;
  const all = store.wishes(owner);
  const active = all.filter((w) => !w.done);
  const done = all.filter((w) => w.done);
  const left = store.pocketAvailable(meId, monthKey()) - store.pocketSpent(meId, monthKey());
  const savedAll = active.reduce((s, w) => s + wishSaved(w).total, 0);

  const segHtml = `<div class="seg full" role="tablist">
    ${[['mine', 'Мои'], ['partner', esc(store.personName(pid))], ['common', '💞 Вместе']].map(([v, l]) => `<button data-action="wishTab" data-v="${v}" class="${tab === v ? 'on' : ''}">${l}</button>`).join('')}
  </div>`;

  const hero = tab === 'partner'
    ? `<div class="hero"><div class="hero-lbl">Хочет ${esc(store.personName(pid))}</div><div class="hero-num">${active.length}<span class="cur"> ${plural(active.length, 'желание', 'желания', 'желаний')}</span></div>
        <div class="hero-sub">Подсказки для подарков. «🤫 Дарю я» видите только вы.</div></div>`
    : `<div class="hero"><div class="hero-lbl">${tab === 'mine' ? 'Отложено на желания' : 'Копим вместе'}</div><div class="hero-num">${money(savedAll, { compact: savedAll >= 1000 })}</div>
        <div class="hero-sub">${tab === 'mine' ? `свободно карманных ${money(Math.max(0, left), { compact: true })}` : 'каждый откладывает из своих карманных'}</div></div>`;

  const cardHtml = (w) => {
    const s = wishSaved(w).total;
    const reserved = tab === 'partner' && w.reservedBy === meId;
    const occ = occasionText(w);
    const soon = daysToOccasion(w);
    const cool = tab !== 'partner' ? coolState(w) : null;
    const wt = tab === 'mine' && w.price ? workTime(w.price, meId) : null;
    return `<button class="wish-card" data-action="editWish" data-id="${w.id}">
      ${photoTag(w)}
      ${cool ? `<span class="wish-badge ${cool.over ? 'ask' : ''}">${cool.text}</span>` : reserved ? '<span class="wish-badge">🤫 дарю я</span>' : w.priority === 0 ? '<span class="wish-badge">🔥</span>' : ''}
      <span class="wish-body">
        <b>${esc(w.name)}</b>
        <span class="num">${w.price ? money(w.price, { compact: true }) : '<span class="dim">цена ?</span>'}${wt ? ` <small class="dim">· ${esc(wt.text)} работы</small>` : ''}</span>
        ${tab !== 'partner' && w.price ? `${bar(s, w.price, { thin: true, warnAt: 2 })}<small class="dim">${s >= w.price ? '✅ накоплено' : s > 0 ? `отложено ${money(s, { compact: true })}` : tab === 'mine' && left >= w.price ? '✅ хватает карманных' : 'ещё не копили'}</small>` : ''}
        ${occ ? `<small class="${soon != null && soon >= 0 && soon <= 14 ? 'warn-t' : 'dim'}">${occ}</small>` : ''}
      </span></button>`;
  };

  const empty = {
    mine: 'Ваш список «хочу». Добавьте фото и ссылку — приложение подскажет, когда хватит карманных.',
    partner: `${esc(store.personName(pid))} пока ничего не добавил(а).`,
    common: 'Общие желания пары: отпуск, телевизор, кофемашина. Копите вместе — каждый со своих карманных.',
  }[tab];

  return `<div class="view">
    ${moneyTabs('wishes')}
    ${segHtml}
    ${hero}
    ${tab !== 'partner' ? `<button class="btn primary full" data-action="newWish">+ ${tab === 'common' ? 'Общее желание' : 'Желание'}</button>` : ''}
    ${active.length ? `<div class="wish-grid">${active.map(cardHtml).join('')}</div>` : `<p class="lead center" style="padding:18px 8px">${empty}</p>`}
    ${done.length ? card(`Исполнилось · ${done.length}`, '', done.slice(0, 20).map((w) => `
      <button class="item" data-action="editWish" data-id="${w.id}"><span class="em sm">✅</span>
        <span class="t"><b>${esc(w.name)}</b><small>${w.doneAt ? shortDate(new Date(w.doneAt).toISOString().slice(0, 10)) : ''}</small></span>
        <span class="v num">${w.price ? money(w.price, { compact: true }) : ''}</span></button>`).join(''), { tight: true }) : ''}
  </div>`;
}

// ---------- Окно желания ----------

export function wishSheet(w = null, { common = false } = {}) {
  const meId = store.me();
  if (w && w.person !== meId && w.person !== store.COMMON) return partnerWishSheet(w);
  const isCommon = w ? w.person === store.COMMON : common || ui.wishTab === 'common';
  let photo = null;          // новое фото (dataURL) или '' — удалить
  const saved = w ? wishSaved(w) : { total: 0, by: {} };
  const occ = w?.occasion || '';

  openSheet({
    title: w ? (isCommon ? 'Общее желание' : 'Желание') : isCommon ? 'Новое общее желание' : 'Новое желание',
    body: `<form autocomplete="off" novalidate>
      <div class="photo-pick" id="photoPick">
        <div class="photo-view">${w?.photoAt ? photoTag(w, 'big') : PHOTO_EMPTY}</div>
        <div class="photo-btns">
          <button type="button" class="btn ghost sm grow" data-pick="gallery">🖼 Из галереи</button>
          ${window.AndroidApp ? '' : '<button type="button" class="btn ghost sm grow" data-pick="camera">📷 Камера</button>'}
          <button type="button" class="btn ghost sm" id="photoDel" aria-label="Убрать фото" ${w?.photoAt ? '' : 'hidden'}>✕</button>
        </div>
        <input type="file" name="photo" accept="image/*" class="vh" tabindex="-1">
        <input type="file" name="photoCam" accept="image/*" capture="environment" class="vh" tabindex="-1">
      </div>
      ${w && coolState(w) ? coolBlock(w) : ''}
      <label class="field"><span class="label">Что хочется</span><input class="input" name="name" required maxlength="60" value="${esc(w?.name || '')}" placeholder="${isCommon ? 'Отпуск, кофемашина…' : 'Кроссовки, наушники…'}"></label>
      <div class="row gap">
        <label class="field grow"><span class="label">Цена, ${esc(currencySign())}</span><input class="input num" name="price" inputmode="decimal" value="${w?.price ? inputValue(w.price) : ''}" placeholder="0"></label>
        <label class="field grow"><span class="label">Магазин</span><input class="input" name="shop" maxlength="40" value="${esc(w?.shop || '')}" placeholder="Zalando…"></label>
      </div>
      <label class="field"><span class="label">Ссылка</span><input class="input" name="link" type="url" inputmode="url" value="${esc(w?.link || '')}" placeholder="https://…"></label>
      ${!isCommon ? `<div class="row gap">
        <label class="field grow"><span class="label">Размер</span><input class="input" name="size" maxlength="20" value="${esc(w?.size || '')}" placeholder="M, 42…"></label>
        <label class="field grow"><span class="label">Цвет</span><input class="input" name="color" maxlength="30" value="${esc(w?.color || '')}" placeholder="чёрный"></label>
      </div>` : ''}
      <label class="field"><span class="label">Заметка</span><input class="input" name="note" maxlength="140" value="${esc(w?.note || '')}" placeholder="модель, вкус, что важно"></label>
      <div class="field"><div class="label">Насколько хочется</div>${picks('priority', PRIORITIES, String(w?.priority ?? 1))}</div>
      <div class="field"><div class="label">Повод</div>${picks('occasion', OCCASIONS, occ)}
        <input class="input mt-s" type="date" name="occasionDate" value="${esc(w?.occasionDate || '')}" ${occ ? '' : 'hidden'}></div>
      ${w && !w.done ? `<div class="field piggy">
        <div class="row between"><span class="label">Копилка</span><b class="num">${money(saved.total)}${w.price ? ` <span class="dim">из ${money(w.price, { compact: true })}</span>` : ''}</b></div>
        ${w.price ? bar(saved.total, w.price, { warnAt: 2 }) : ''}
        ${isCommon && Object.keys(saved.by).length ? `<small class="dim">${Object.entries(saved.by).filter(([, v]) => v).map(([p, v]) => `${esc(store.personName(p))}: ${money(v, { compact: true })}`).join(' · ')}</small>` : ''}
        <div class="row gap"><button type="button" class="btn ghost grow sm" id="wSave">🐷 Отложить</button>${saved.total > 0 ? '<button type="button" class="btn ghost sm" id="wTake">Снять</button>' : ''}</div>
        <small class="dim">Откладывается из ваших карманных и копится до покупки.</small>
      </div>
      ${w.price ? '<button type="button" class="btn ghost full mt-s" id="wCanBuy">🤔 Можно ли купить сейчас?</button>' : ''}
      <button type="button" class="btn ghost full mt-s" id="wBought">🛍️ ${isCommon ? 'Купили' : 'Купил(а)'} — записать трату</button>` : ''}
      ${!isCommon && !w ? `<p class="hint">${esc(store.personName(store.partner()))} увидит ваш список — пусть будет подсказкой для подарков.</p>` : ''}
      ${actions(!!w, w ? 'Сохранить' : 'Добавить', 'wDel')}
    </form>`,
    onMount(body) {
      const form = body.querySelector('form');
      hydratePhotos(body);
      if (!w) setTimeout(() => form.name.focus(), 280);

      const view = body.querySelector('#photoPick .photo-view');
      const delBtn = body.querySelector('#photoDel');
      body.querySelector('#photoPick').addEventListener('click', (e) => {
        const k = e.target.closest('[data-pick]')?.dataset.pick;
        if (k) { (k === 'camera' ? form.photoCam : form.photo).click(); return; }
        if (!e.target.closest('.photo-view')) return;
        const img = view.querySelector('img');
        if (img?.src) showPhoto(img.src); else form.photo.click();   // нет фото — открыть галерею
      });
      const onFile = async (input) => {
        const f = input.files?.[0];
        if (!f) return;
        view.innerHTML = '<span class="wish-photo ph big">⏳<small>Обрабатываю…</small></span>';
        try {
          photo = await compressImage(f);
          view.innerHTML = `<img class="wish-photo big" src="${photo}" alt="">`;
          delBtn.hidden = false;
        } catch {
          view.innerHTML = w?.photoAt && photo === null ? photoTag(w, 'big') : PHOTO_EMPTY;
          hydratePhotos(view);
          toast('Не получилось открыть это фото — попробуйте другое', { type: 'error' });
        }
        input.value = '';   // чтобы можно было выбрать то же фото ещё раз
      };
      form.photo.addEventListener('change', () => onFile(form.photo));
      form.photoCam.addEventListener('change', () => onFile(form.photoCam));
      delBtn.addEventListener('click', () => { photo = ''; view.innerHTML = PHOTO_EMPTY; delBtn.hidden = true; });
      form.addEventListener('change', (e) => {
        if (e.target.name === 'occasion') {
          form.occasionDate.hidden = !e.target.value;
          if (e.target.value === 'newyear' && !form.occasionDate.value) form.occasionDate.value = `${today().slice(0, 4)}-12-31`;
        }
      });

      const collect = () => {
        const price = readAmount(form.price, w?.price);
        const occasion = radioValue(form, 'occasion') || '';
        return {
          ...(w || {}), person: isCommon ? store.COMMON : meId, name: form.name.value.trim(), price: price > 0 ? price : 0,
          link: form.link.value.trim(), shop: form.shop.value.trim(), size: form.size?.value.trim() || '', color: form.color?.value.trim() || '',
          note: form.note.value.trim(), priority: Number(radioValue(form, 'priority') ?? 1),
          occasion, occasionDate: occasion ? form.occasionDate.value || '' : '', createdAt: w?.createdAt || Date.now(),
        };
      };
      const persist = () => {
        const data = collect();
        if (!data.name) { shake(form.name); form.name.focus(); return null; }
        if (photo) data.photoAt = Date.now();
        if (photo === '') data.photoAt = null;
        const rec = store.put('wishes', data);
        if (photo !== null) sync.savePhoto(rec.id, rec.photoAt || 0, photo || null);
        return rec;
      };

      form.addEventListener('submit', (e) => {
        e.preventDefault();
        if (!persist()) return;
        closeSheet(); toast('Сохранено', { type: 'success' });
      });
      body.querySelector('#wSave')?.addEventListener('click', () => { const rec = persist(); if (rec) { closeSheet(true); piggySheet(rec, 'in'); } });
      body.querySelector('#wTake')?.addEventListener('click', () => { const rec = persist(); if (rec) { closeSheet(true); piggySheet(rec, 'out'); } });
      body.querySelector('#wBought')?.addEventListener('click', () => { const rec = persist(); if (rec) { closeSheet(true); markBought({ ...rec, coolUntil: null }); } });
      body.querySelector('#wCanBuy')?.addEventListener('click', () => {
        const rec = persist(); if (!rec) return;
        closeSheet(true);
        import('./plan-views.js').then((p) => p.canBuySheet({ amount: inputValue(rec.price), name: rec.name, scope: isCommon ? 'shared' : 'personal' }));
      });
      // таймер «подумать»
      body.querySelector('#coolBuy')?.addEventListener('click', () => { const rec = persist(); if (rec) { closeSheet(true); markBought({ ...rec, coolUntil: null }); } });
      body.querySelector('#coolKeep')?.addEventListener('click', () => { const rec = persist(); if (rec) { store.put('wishes', { ...rec, coolUntil: null }); closeSheet(); toast('Таймер снят — желание осталось в списке', { type: 'success' }); } });
      body.querySelector('#coolDrop')?.addEventListener('click', () => {
        if (wishSaved(w).total > 0) { body.querySelector('#wDel')?.click(); return; }
        if (w.photoAt) sync.savePhoto(w.id, 0, null);
        store.remove('wishes', w.id); closeSheet();
        toast('Сэкономили ' + (w.price ? money(w.price) : 'деньги') + ' 👏', { type: 'success' });
      });
      body.querySelector('#wDel')?.addEventListener('click', async () => {
        const s = wishSaved(w).total;
        if (s > 0 && !(await confirmDialog(`В копилке ${money(s)} — они вернутся в карманные. Удалить «${w.name}»?`))) return;
        for (const t of store.list('transactions')) if (t.type === 'goal' && t.wishId === w.id) store.remove('transactions', t.id);
        if (w.photoAt) sync.savePhoto(w.id, 0, null);
        store.remove('wishes', w.id); closeSheet();
      });
    },
  });
}

function coolBlock(w) {
  const c = coolState(w);
  const until = new Date(w.coolUntil);
  const when = `${shortDate(toISODate(until))} в ${String(until.getHours()).padStart(2, '0')}:${String(until.getMinutes()).padStart(2, '0')}`;
  if (!c.over) {
    return `<div class="pay-block cool-block"><b>⏳ Подумать до ${when}</b>
      <span class="small muted">Правило 48 часов: крупную покупку откладываем на пару дней. Если желание не пройдёт — покупаем без сожалений.</span>
      <div class="row gap"><button type="button" class="btn ghost sm grow" id="coolKeep">Снять таймер</button><button type="button" class="btn ghost sm grow" id="coolDrop">Передумал(а)</button></div></div>`;
  }
  return `<div class="pay-block cool-block over"><b>💭 Время подумать вышло. Всё ещё хочется?</b>
    <span class="small muted">${w.price ? `${money(w.price)}${workTime(w.price, store.me()) ? ` — это ≈ ${esc(workTime(w.price, store.me()).text)} работы` : ''}. ` : ''}Если да — покупайте спокойно.</span>
    <div class="row gap"><button type="button" class="btn primary sm grow" id="coolBuy">Да, покупаю</button><button type="button" class="btn ghost sm grow" id="coolDrop">Уже нет</button></div>
    <button type="button" class="link small" id="coolKeep" style="align-self:flex-start">Оставить в желаниях</button></div>`;
}

/** Отложить в копилку желания / снять обратно в карманные. */
function piggySheet(w, dir = 'in') {
  const meId = store.me();
  const s = wishSaved(w);
  const mineSaved = s.by[meId] || 0;
  const left = store.pocketAvailable(meId, monthKey()) - store.pocketSpent(meId, monthKey());
  const need = w.price ? Math.max(0, w.price - s.total) : 0;
  openSheet({
    title: `🐷 ${w.name}`,
    body: `<form autocomplete="off" novalidate>
      <p class="lead center">${dir === 'in' ? `Свободно карманных: ${money(Math.max(0, left))}` : `Вы отложили ${money(mineSaved)}`}</p>
      ${seg('dir', [{ v: 'in', label: 'Отложить' }, { v: 'out', label: 'Снять' }], dir)}
      ${amountField('')}
      <div class="chips" style="justify-content:center" id="quick">
        ${need > 0 ? `<button type="button" class="chip" data-v="${inputValue(need)}">Всё до цели · ${money(need, { compact: true })}</button>` : ''}
        ${w.price && w.price > 0 ? `<button type="button" class="chip" data-v="${inputValue(w.price / 4)}">¼ цены</button>` : ''}
        ${mineSaved > 0 ? `<button type="button" class="chip" data-v="${inputValue(mineSaved)}" data-out="1">Снять всё моё</button>` : ''}
      </div>
      <div class="field"><div class="label">Откуда</div>${picks('wallet', walletOptions((x) => x.kind !== 'restricted' && x.id !== store.POT), store.defaultWallet(meId))}</div>
      ${actions(false, 'Готово')}
    </form>`,
    onMount(body) {
      const form = body.querySelector('form');
      let d = dir;
      autosize(form.amount);
      setTimeout(() => form.amount.focus(), 280);
      bindSeg(body, 'dir', (v) => { d = v; });
      body.querySelector('#quick').addEventListener('click', (e) => {
        const b = e.target.closest('[data-v]'); if (!b) return;
        form.amount.value = b.dataset.v; form.amount.dispatchEvent(new Event('input'));
        if (b.dataset.out) { d = 'out'; body.querySelectorAll('[data-seg="dir"] button').forEach((x) => x.classList.toggle('on', x.dataset.v === 'out')); }
      });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const v = readAmount(form.amount);
        if (!(v > 0)) { shake(form.amount.closest('.amount-field')); return; }
        if (d === 'out' && v > mineSaved + 0.001) { toast(`Вы отложили только ${money(mineSaved)}`, { type: 'error' }); return; }
        store.put('transactions', {
          type: 'goal', goalId: null, wishId: w.id, amount: d === 'in' ? v : -v, person: meId,
          wallet: radioValue(form, 'wallet'), date: today(), note: `🐷 ${w.name}`, createdAt: Date.now(),
        });
        closeSheet();
        const after = wishSaved(w).total;
        if (d === 'in' && w.price && after >= w.price && s.total < w.price) { celebrate(true); toast(`🎉 На «${w.name}» накоплено!`, { type: 'success', timeout: 5000 }); }
        else { haptic(); toast(d === 'in' ? `Отложено ${money(v)}` : `Вернули ${money(v)} в карманные`, { type: 'success' }); }
      });
    },
  });
}

/** «Купил»: деньги из копилки превращаются в трату (из карманных тех, кто откладывал), остаток — новой операцией. */
function markBought(w) {
  const s = wishSaved(w);
  const cat = store.categoryId('expense', 'Подарки');
  const catId = store.get('categories', cat) ? cat : store.categoryId('expense', 'Другое');
  for (const [person, amount] of Object.entries(s.by)) {
    if (!(amount > 0.001)) continue;
    const wallet = store.list('transactions').find((t) => t.type === 'goal' && t.wishId === w.id && t.person === person)?.wallet || store.defaultWallet(person);
    store.put('transactions', { type: 'goal', goalId: null, wishId: w.id, amount: -amount, person, wallet, date: today(), note: `🐷 ${w.name}`, createdAt: Date.now() });
    store.put('transactions', { type: 'expense', amount, categoryId: catId, person, wallet, scope: 'personal', date: today(), note: w.name, createdAt: Date.now() + 1 });
  }
  store.put('wishes', { ...w, done: true, doneAt: Date.now() });
  celebrate(true);
  const rest = Math.round(((w.price || 0) - s.total) * 100) / 100;
  if (rest > 0.009 || !s.total) {
    toast(s.total ? `Из копилки — ${money(s.total)}. Допишите остаток` : 'Запишите, сколько потратили', { type: 'success' });
    transactionSheet(null, { type: 'expense', amount: rest > 0 ? inputValue(rest) : '', note: w.name, scope: w.person === store.COMMON ? 'shared' : 'personal', categoryId: catId });
  } else toast(`🎉 «${w.name}» — исполнено!`, { type: 'success' });
}

/** Желание второго человека: подробности, фото и тайная отметка «Дарю я». */
function partnerWishSheet(w) {
  const meId = store.me();
  const mine = w.reservedBy === meId;
  const details = [['Размер', w.size], ['Цвет', w.color], ['Магазин', w.shop], ['Заметка', w.note]].filter(([, v]) => v);
  const occ = occasionText(w);
  openSheet({
    title: `Хочет ${store.personName(w.person)}`,
    body: `<div class="col gap">
      ${w.photoAt ? photoTag(w, 'big') : ''}
      <p class="big-num" style="font-size:24px">${esc(w.name)}</p>
      <p class="lead">${PRIORITIES[w.priority ?? 1].label}${w.price ? ` · ≈ ${money(w.price)}` : ''}</p>
      ${occ ? `<p class="small">${occ}</p>` : ''}
      ${details.length ? `<div class="pay-block">${details.map(([k, v]) => `<div class="row between small"><span class="muted">${k}</span><span>${esc(v)}</span></div>`).join('')}</div>` : ''}
      ${w.link && /^https?:\/\//.test(w.link) ? `<a class="btn ghost full" href="${esc(w.link)}" target="_blank" rel="noopener">🔗 Открыть ссылку</a>` : ''}
      <p class="hint">Отметка «Дарю я» видна только вам — для ${esc(store.personName(w.person))} это останется сюрпризом.</p>
      <div class="form-actions"><button type="button" class="btn ${mine ? 'ghost' : 'primary'} grow" id="reserve">${mine ? 'Передумал(а) дарить' : '🤫 Дарю я'}</button></div>
    </div>`,
    onMount(body) {
      hydratePhotos(body);
      body.querySelector('img.wish-photo')?.addEventListener('click', (e) => { if (e.target.src) showPhoto(e.target.src); });
      body.querySelector('#reserve').addEventListener('click', () => {
        store.put('wishes', { ...w, reservedBy: mine ? null : meId });
        closeSheet(); toast(mine ? 'Отметка снята' : 'Отмечено — это секрет 🤫', { type: 'success' });
      });
    },
  });
}

/** Ссылка из окна своего желания — открыть (для своих и общих показываем в карточке редактирования как поле). */
export const openLink = (w) => { if (w?.link && /^https?:\/\//.test(w.link)) window.open(w.link, '_blank', 'noopener'); };
