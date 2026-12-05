// Настройки: короткий список и страницы (семья, деньги, категории, лимиты, импорт, копии, напоминания).

import * as store from './store.js';
import * as sync from './sync.js';
import { icon } from './ui.js';
import { bar, card, empty } from './view-kit.js';
import { backupsList, REASONS } from './backup.js';
import { importView } from './import-view.js';
import { NOTIFY_TYPES, notifyAvailable, notifySettings, nextReminderText, notificationsAllowed } from './notify.js';
import { hourlyRate, categoryKind } from './plan.js';
import { rate, ratesInfo } from './rates.js';
import { esc, money, CURRENCIES, getCurrency, currencySign, toDisplay, monthTitle, monthKey, shortDate, plural, monthGen, weekdayName, APP_VERSION } from './utils.js';
import { workCode, workData } from './work.js';
import { avgSalary, nextWindow, windowHistory } from './extras.js';

// ---------- Настройки ----------

export function syncStatusText(s) {
  const fid = sync.familyId();
  if (!fid) return { cls: '', text: 'Синхронизация выключена' };
  switch (s.status) {
    case 'online': return { cls: 'ok', text: s.pending ? `Отправка изменений (${s.pending})…` : 'Синхронизировано' };
    case 'connecting': return { cls: 'wait', text: 'Подключение…' };
    case 'offline': return { cls: 'wait', text: `Нет сети${s.pending ? ` · ${s.pending} ${plural(s.pending, 'изменение ждёт', 'изменения ждут', 'изменений ждут')} отправки` : ''}` };
    case 'error': return { cls: 'err', text: s.error || 'Ошибка синхронизации' };
    default: return { cls: '', text: 'Выключено' };
  }
}

const navRow = (to, em, title, sub = '') => `<button class="item" data-action="go" data-to="${to}"><span class="em sm">${em}</span><span class="t"><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}</span><span class="chev">${icon('right', 18)}</span></button>`;

function ratesLine() {
  const { date, approx } = ratesInfo();
  const d = date ? date.split('-').reverse().slice(0, 2).join('.') : '';
  const num = (v) => v.toFixed(2).replace('.', ',');
  return `Всё хранится в злотых и пересчитывается по ${approx ? 'примерному курсу' : `курсу НБП на ${d}`}: 1 € = ${num(rate('EUR'))} zł · 1 $ = ${num(rate('USD'))} zł · 100 ₴ = ${num(rate('UAH') * 100)} zł.`;
}

export function settingsView(sub, syncState) {
  if (sub === 'categories') return categoriesView();
  if (sub === 'budgets') return budgetsView();
  if (sub === 'recurring') return recurringView();
  if (sub === 'family') return familyView(syncState);
  if (sub === 'import') return importView();
  if (sub === 'backups') return backupsView();
  if (sub === 'notify') return notifyView();
  if (sub === 'money') return moneySettingsView();
  if (sub === 'general') return generalSettingsView();
  if (sub === 'smoke') return smokeSettingsView();
  if (sub === 'glossary') return glossaryView();

  // Главная страница настроек — короткий список, подробности на своих страницах
  const s = store.shared();
  const st = syncStatusText(syncState);
  const meId = store.me();
  const n = store.list('transactions').length;
  const limits = s.people.map((p) => `${esc(p.name)} ${s.pocket[p.id] ? money(s.pocket[p.id], { compact: true }) : 'без лимита'}`).join(' · ');
  return `<div class="view">
    ${card('Этот телефон', '', `<div class="seg full">${s.people.map((p) => `<button data-action="setMe" data-id="${p.id}" class="${p.id === meId ? 'on' : ''}">${esc(p.name)}</button>`).join('')}</div>
      <p class="small dim">Чьи карманные на главной и чьи траты по умолчанию.</p>`)}
    ${card('', '', `
      ${navRow('settings/family', '🔗', 'Семья и синхронизация', esc(st.text))}
      ${notifyAvailable() ? navRow('settings/notify', '🔔', 'Напоминания', notifySettings().on ? 'включены' : 'выключены') : ''}`, { tight: true })}
    ${card('', '', `
      ${navRow('settings/money', '💰', 'Деньги и зарплата', `карманные: ${limits}`)}
      ${navRow('settings/categories', '🏷️', 'Категории', `${store.categories().length} шт.`)}
      ${navRow('settings/budgets', '📏', 'Лимиты по категориям', store.budgets().length ? `${store.budgets().length} шт.` : 'не заданы')}
      ${navRow('settings/recurring', '🔁', 'Регулярные операции', `${store.recurring().length} шт.`)}`, { tight: true })}
    ${card('', '', `
      ${navRow('settings/import', '📥', 'Импорт выписки из банка', 'CSV из mBank, PKO, ING, Revolut…')}
      ${navRow('settings/backups', '🗂️', 'Резервные копии и файлы', backupSub())}
      ${navRow('settings/general', '🌐', 'Валюта, участники, подсказки', `${esc(currencySign())} · ${s.people.map((p) => esc(p.name)).join(' и ')}`)}
      ${navRow('settings/smoke', '🚭', 'Без сигарет', s.smoke.since ? `с ${shortDate(s.smoke.since)}` : 'счётчик сэкономленного')}
      ${navRow('settings/glossary', '📖', 'Что есть что', 'карманные, общие, платежи, подушка — коротко')}`, { tight: true })}
    ${window.AndroidApp && !window.AndroidApp.version ? card('', '', `<a class="item" href="${APK_URL}"><span class="em sm">🤖</span><span class="t"><b>Обновите приложение для Android</b><small>Появятся напоминания и ввод голосом</small></span><span class="chev">${icon('download', 18)}</span></a>`, { tight: true }) : ''}
    ${/Android/i.test(navigator.userAgent) && !window.AndroidApp ? card('', '', `<a class="item" href="nash-budget.apk?v=4" download="nash-budget.apk"><span class="em sm">🤖</span><span class="t"><b>Приложение для Android</b><small>Скачать APK — откроется во весь экран</small></span></a>`, { tight: true }) : ''}
    <div class="footer">Наш бюджет ${APP_VERSION} · ${n} ${plural(n, 'операция', 'операции', 'операций')}</div>
  </div>`;
}

/** Сумма зарплаты в настройках: «обычно приходит ≈» или ставка × часы по будням, и по чему сейчас считается. */
function payAmountRows(w, i, avg) {
  const nx = nextWindow(w);
  const hist = !!windowHistory(w);
  const s = store.shared();
  // ставка — для тех, у кого одна зарплата в месяц (почасовая работа); у кого две — только если уже вписана
  const showRate = w.rate > 0 || s.paydays.filter((p) => p.person === w.person).length <= 1;
  const auto = s.incomeAuto?.[w.person] && !(w.rate > 0) && !(w.amount > 0);
  const val = (v) => (v ? Math.round(toDisplay(v) * 100) / 100 : '');
  const mon = (iso) => new Date(iso).toLocaleDateString('ru-RU', { month: 'long' });
  const status = nx?.source === 'work' ? `По «Учёту работы»: ≈ ${money(nx.amount)}${nx.estimate ? ' (период ещё идёт)' : ''} — сумма выше сейчас не используется`
    : auto ? 'Сейчас — по истории всех доходов (экран «Доходы»). Впишите сумму или ставку — будет по ним'
    : !nx ? ''
    : nx.source === 'history' ? `✓ Считается по истории: ≈ ${money(nx.amount)} (${nx.n === 1 ? 'по первой зарплате' : `среднее за ${nx.n} ${plural(nx.n, 'выплату', 'выплаты', 'выплат')}`})`
    : nx.source === 'rate' ? `По ставке: ≈ ${money(nx.amount)} за ${mon(nx.period.from)}${nx.period.to.slice(8) === '15' ? ' (1–15)' : nx.period.from.slice(8) === '16' ? ' (16–конец)' : ''} — ${nx.days} ${plural(nx.days, 'рабочий день', 'рабочих дня', 'рабочих дней')}.${hist ? ' Очистите ставку и сумму — будет по истории' : ''}`
    : nx.source === 'manual' ? `Считается по этой сумме.${hist ? ' Очистите поле — будет по истории' : ''}`
    : nx.source === 'avg' ? `По среднему из внесённых зарплат: ≈ ${money(nx.amount)}`
    : '';
  return `<div class="set-row pay-amount"><span class="small muted">обычно приходит ≈</span><input class="mini-input num" inputmode="decimal" data-payday="${i}" data-k="amount" value="${val(w.amount)}" placeholder="${avg ? Math.round(toDisplay(avg)) : 'сумма'}" aria-label="Обычная сумма зарплаты"></div>
        ${showRate ? `<div class="set-row pay-amount"><span class="small muted">или ставка</span><div class="row gap small muted"><input class="mini-input day num" inputmode="decimal" data-payday="${i}" data-k="rate" value="${val(w.rate)}" placeholder="25" aria-label="Ставка в час"> ${currencySign()}/ч × <input class="mini-input day num" inputmode="decimal" data-payday="${i}" data-k="hours" value="${w.hours || ''}" placeholder="8" aria-label="Часов в день"> ч</div></div>` : ''}
        ${status ? `<p class="small ${nx.source === 'history' ? 'pos' : 'dim'} pay-status">${status}</p>` : ''}`;
}

/** Карманные, окна зарплат, планирование, «Учёт работы». */
function moneySettingsView() {
  const s = store.shared();
  const numIn = (key, pid, val) => `<input class="mini-input num" inputmode="decimal" data-setting="${key}" data-person="${pid}" value="${Math.round(toDisplay(val) * 100) / 100}">`;
  return `<div class="view">${backBar('Деньги и зарплата')}
    ${card(`Лимит карманных в месяц, ${currencySign()}`, '', `
      ${s.people.map((p) => `<div class="set-row"><span>${esc(p.name)}</span>${numIn('pocket', p.id, s.pocket[p.id] || 0)}</div>`).join('')}
      <p class="small dim">Сколько можно потратить из карманных за месяц, 0 — без лимита. Карманные пополняются из общих денег («Пополнить» в карточке карманных на главной), остаток переходит на следующий месяц.</p>`)}
    ${card('Зарплаты', `<button class="link" data-action="addPayday">+ Зарплата</button>`, `
      ${s.paydays.map((w, i) => {
        const avg = avgSalary(w.person);
        return `<div class="set-row"><span>${esc(store.personName(w.person))}</span><div class="row gap small muted">число <input class="mini-input day num" inputmode="numeric" data-payday="${i}" data-k="day" value="${w.day || w.to}" aria-label="Число зарплаты"> <button class="icon-btn" style="width:40px;height:40px" data-action="delPayday" data-i="${i}" aria-label="Удалить">${icon('x', 16)}</button></div></div>
        ${payAmountRows(w, i, avg)}`;
      }).join('')}
      <p class="small dim">Число, когда приходит зарплата: если это суббота или воскресенье — ждём в пятницу перед ним. Зарплата в последнюю неделю месяца (30-го, 28-го…) — это деньги на следующий месяц, в бюджете она считается за него. Сумма или ставка — для бюджета месяца, прогноза и напоминаний, пока зарплат ещё не было. Оставьте оба поля пустыми — тогда считается по истории внесённых зарплат: среднее за последние 3 выплаты${s.paydays.some((w) => !w.amount && !w.rate && !avgSalary(w.person)) ? '. Без суммы, ставки и истории такая зарплата в бюджете не учитывается' : ''}.</p>`)}
    ${planCard(s)}
    ${workCard()}
  </div>`;
}

/** Валюта, участники (имя и цвет), скрытые подсказки. */
const PERSON_COLORS = ['#60a5fa', '#f472b6', '#c7e85a', '#f5a524', '#22c3a6', '#a78bfa'];
function generalSettingsView() {
  const s = store.shared();
  const cur = getCurrency();
  const hidden = Object.keys(store.getLocal('tipsSeen') || {}).length;
  return `<div class="view">${backBar('Валюта, участники, подсказки')}
    ${card('Валюта', '', `<div class="seg full">${CURRENCIES.map((c) => `<button data-action="currency" data-c="${c.code}" class="${c.code === cur ? 'on' : ''}">${c.sign}</button>`).join('')}</div><p class="small dim">${ratesLine()}</p>`)}
    ${card('Участники', '', s.people.map((p, i) => `<div class="person-set">
      <input class="input" value="${esc(p.name)}" data-person-name="${i}" maxlength="20" aria-label="Имя">
      <div class="swatches" role="radiogroup" aria-label="Цвет">${PERSON_COLORS.map((c) => `<button class="swatch ${p.color === c ? 'on' : ''}" style="background:${c}" data-action="personColor" data-i="${i}" data-c="${c}" aria-label="Цвет"></button>`).join('')}</div></div>`).join('')
      + '<p class="small dim">Цвет — на значках операций, в графиках доходов и у «кто платил».</p>')}
    ${card('Подсказки', '', `<p class="small dim" style="margin-top:0">Подсказки 💡 закрываются крестиком и больше не показываются.</p>
      <button class="btn ghost sm" data-action="tipsReset" ${hidden ? '' : 'disabled'}>${hidden ? `Показать скрытые снова · ${hidden}` : 'Скрытых подсказок нет'}</button>`)}
  </div>`;
}

/** «Без сигарет»: с какого дня и сколько уходило — считает сэкономленное (карточка в «Анализе»). */
function smokeSettingsView() {
  const s = store.shared();
  return `<div class="view">${backBar('Без сигарет')}
    ${card('🚭 Без сигарет', '', `
      <div class="set-row"><span>Бросили</span><input class="mini-input" type="date" style="width:160px;color-scheme:dark" data-smoke="since" value="${s.smoke.since || ''}"></div>
      <div class="set-row"><span>Уходило в день, ${currencySign()}</span><input class="mini-input num" inputmode="decimal" data-smoke="perDay" value="${s.smoke.perDay ? Math.round(toDisplay(s.smoke.perDay) * 100) / 100 : ''}" placeholder="0"></div>
      <p class="small dim">Сколько дней без сигарет и сколько денег это сберегло — в «Истории → Анализ».</p>`)}
  </div>`;
}

/** Словарь: одним экраном вместо пояснений повсюду. */
const GLOSSARY = [
  ['🫙', 'Общие траты', 'Квартира, продукты, дом, кафе вдвоём. Платит любой из вас со своей карты, а приложение считает, кто сколько внёс («Кто платил»).'],
  ['🎈', 'Карманные', 'Личные деньги каждого на месяц: кофе, одежда, хобби. Лимит — в «Деньгах и зарплате», пополняются из общих денег, остаток переходит на следующий месяц.'],
  ['📌', 'Платёж (обязательный)', 'То, что надо платить в любом случае: аренда, связь, кредит, аренда машины. Записываются в «Регулярные» — тогда бюджет и «до зарплаты» учитывают их заранее.'],
  ['💼', 'Зарплата в конце месяца', 'Пришла 28–31 числа — это деньги на следующий месяц. Поэтому доход месяца в бюджете и в Истории может отличаться.'],
  ['📋', 'Бюджет месяца', 'Доход месяца, разложенный на платежи, долги, общие траты, карманные и запас. «Без дела» — злотые, которым ещё не дали работу.'],
  ['⏳', 'До зарплаты', 'Деньги на всех счетах минус платежи до ближайшей зарплаты и то, что ещё могут потратить с карманных. Делим на дни — получается «сегодня можно».'],
  ['🛟', 'Подушка', 'Запас на непредвиденное. Первый из «4 шагов» — 1 000 zł, потом — 3 месяца обязательных трат.'],
  ['📅', 'Траты раз в год', 'Платежи раз в год или полгода (страховка, техосмотр): копим понемногу каждый месяц, чтобы не брать в долг.'],
  ['🧭', '4 шага', 'Четыре шага от долгов к спокойствию: стартовая подушка → долги → подушка на 3 месяца → цели.'],
  ['💞', 'Итоги недели', 'Раз в неделю 10 минут вдвоём: как прошла неделя, что впереди, что поменять.'],
];
function glossaryView() {
  return `<div class="view">${backBar('Что есть что')}
    ${card('', '', GLOSSARY.map(([em, t, d]) => `<div class="item" style="align-items:flex-start"><span class="em sm">${em}</span><span class="t"><b>${t}</b><span class="small muted" style="white-space:normal">${d}</span></span></div>`).join(''), { tight: true })}
  </div>`;
}

const APK_URL = 'https://github.com/AmidokS/budget/releases/latest/download/nash-budget.apk';

function planCard(s) {
  const num = (v) => (v ? Math.round(toDisplay(v) * 100) / 100 : '');
  return card('Планирование', '', `
    <div class="set-row"><span>Общие траты делим</span><div class="seg">${[['equal', 'Поровну'], ['income', 'По доходу']].map(([v, l]) => `<button data-action="potMode" data-v="${v}" class="${s.potMode === v ? 'on' : ''}">${l}</button>`).join('')}</div></div>
    <div class="set-row"><span>Предлагать «подумать 48 часов» для покупок от, ${esc(currencySign())}</span><input class="mini-input num" inputmode="decimal" data-plan="coolOff" value="${num(s.coolOff) || 0}"></div>
    <div class="set-row"><span>В подушку с зарплаты, %</span><input class="mini-input num" inputmode="numeric" data-plan="cushionPct" value="${s.cushionPct}"></div>
    ${s.people.map((p) => {
      const auto = hourlyRate(p.id);
      return `<div class="set-row"><span>Сколько стоит час работы · ${esc(p.name)}, ${esc(currencySign())}</span><input class="mini-input num" inputmode="decimal" data-hourly="${p.id}" value="${num(s.hourly[p.id])}" placeholder="${auto?.auto ? `≈ ${num(auto.rate)}` : 'авто'}"></div>`;
    }).join('')}
    <p class="small dim">«По доходу» — каждый вносит в общие траты долю по своему заработку. «Подумать 48 часов»: дорогую покупку можно отложить на 2 дня и вернуться к ней (0 — не предлагать). Час работы — чтобы при вводе траты видеть «≈ 3 часа работы»; пусто — посчитается по доходам.</p>`);
}

function backupSub() {
  const at = Number(store.getLocal('backupAt')) || 0;
  return at ? `последняя ${new Date(at).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })} · каждую неделю` : 'каждую неделю, автоматически';
}

function backupsView() {
  const list = backupsList();
  const fmt = (at) => new Date(at).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  return `<div class="view">${backBar('Резервные копии')}
    <p class="lead">Раз в неделю приложение само сохраняет копию всех данных в памяти телефона и хранит последние 8. Если что-то случайно удалили или испортили — верните копию. Перед возвратом текущие данные тоже сохраняются.</p>
    ${list === null ? '<div class="skel" style="height:120px;border-radius:26px"></div>'
      : list.length ? card('', '', list.map((b) => `<div class="item">
        <span class="em sm">🗂️</span>
        <span class="t"><b>${fmt(b.at)}</b><small>${b.count} ${plural(b.count, 'операция', 'операции', 'операций')} · ${REASONS[b.reason] || ''}</small></span>
        <button class="btn ghost sm" data-action="backupRestore" data-id="${b.id}">Вернуть</button>
        <button class="icon-btn" data-action="backupDownload" data-id="${b.id}" aria-label="Скачать">${icon('download', 18)}</button>
      </div>`).join(''), { tight: true })
      : '<p class="lead center" style="padding:18px">Копий пока нет — первая появится автоматически.</p>'}
    <button class="btn primary full" data-action="backupNow">Сделать копию сейчас</button>
    <p class="small dim">Копии хранятся только на этом телефоне. Чтобы сохранить данные вне телефона — скачайте файл.</p>
    ${card('Файлом', '', `
      <button class="item" data-action="exportJson"><span class="em sm">💾</span><span class="t"><b>Скачать все данные</b><small>Файл .json — можно хранить где угодно</small></span></button>
      <label class="item" style="cursor:pointer"><span class="em sm">📂</span><span class="t"><b>Восстановить из файла</b><small>Из скачанного раньше .json</small></span><input type="file" accept=".json,application/json" id="importFile" hidden></label>`, { tight: true })}
  </div>`;
}

function notifyView() {
  const s = notifySettings();
  const allowed = notificationsAllowed();
  return `<div class="view">${backBar('Напоминания')}
    ${card('', '', `<div class="set-row"><span>Напоминания на этом телефоне</span><label class="switch"><input type="checkbox" data-notify-on ${s.on ? 'checked' : ''}><span></span></label></div>
      ${s.on && !allowed ? '<p class="small warn-t">Android запретил уведомления для приложения — разрешите их в настройках телефона.</p>' : ''}
      ${s.on ? `<p class="small dim">${esc(nextReminderText())}</p>` : '<p class="small dim">Приложение напомнит о платежах, зарплате, тратах раз в год и поводах для подарков — даже когда оно закрыто.</p>'}`)}
    ${s.on ? card('О чём напоминать', '', NOTIFY_TYPES.map((t) => `<div class="set-row"><span>${t.label}<small class="dim" style="display:block;font-weight:500">${t.sub}</small></span><label class="switch"><input type="checkbox" data-notify-type="${t.k}" ${s.types[t.k] ? 'checked' : ''}><span></span></label></div>`).join('')) : ''}
    ${s.on ? '<button class="btn ghost full" data-action="notifyTest">Проверить — прислать через 5 секунд</button>' : ''}
  </div>`;
}

function workCard() {
  const d = workData();
  const when = d ? new Date(d.at).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
  if (!workCode()) {
    return card('💼 Учёт работы', '', `
      <p class="small dim">Если ведёте часы и смены в приложении «Учёт работы» — введите его код (он есть в его настройках). Тогда бюджет будет знать, сколько вам заплатят за период 1–15 и 16–конец месяца, и подставит это в прогноз и зарплату. Код остаётся только на этом телефоне.</p>
      <form id="workForm" class="row gap"><input class="input grow num" name="code" inputmode="numeric" autocomplete="off" placeholder="Ваш код" maxlength="16" required><button class="btn primary sm">Подключить</button></form>`);
  }
  // Как в «Учёте работы»: выплата называется по датам, когда приходят деньги, ниже — за какую работу и из чего сумма
  const ps = (d?.periods || []).slice(0, 3);
  const mGen = (iso) => monthGen(Number(iso.slice(5, 7)) - 1);
  const nextMonth = (iso) => { const [y, m] = iso.split('-').map(Number); return `${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, '0')}-01`; };
  const lastDay = (iso) => { const [y, m] = iso.split('-').map(Number); return new Date(y, m, 0).getDate(); };
  const payTitle = (p) => p.second
    ? `Выплата 1–15 ${mGen(nextMonth(p.from))}`
    : `Выплата 16–${lastDay(p.from)} ${mGen(p.from)}`;
  const workRange = (p) => `${Number(p.from.slice(8))}–${Number(p.to.slice(8))} ${mGen(p.from)}`;
  const line = (label, value) => `<div class="row between small"><span class="muted">${label}</span><span class="num">${value}</span></div>`;
  const block = (p) => {
    const diff = p.received != null ? Math.round((p.received - p.amount) * 100) / 100 : null;
    return `<div class="pay-block">
      <div class="row between"><b>${payTitle(p)}</b>${p.finished ? '' : '<span class="tag">считается</span>'}</div>
      <span class="small dim">за работу ${workRange(p)}</span>
      ${line(`Точки · ${p.points}`, money(p.pointsMoney ?? p.amount))}
      ${p.second ? line(`Жабки за весь ${monthTitle(p.from.slice(0, 7)).toLowerCase()} · ${p.machines}`, money(p.machinesMoney || 0)) : ''}
      <div class="row between"><span>${p.finished ? 'Итого' : 'Итого на сейчас'}</span><b class="num pos">${money(p.amount)}</b></div>
      ${p.received != null ? `<div class="row between small"><span class="muted">Пришло на счёт</span><span class="num">${money(p.received)}${diff ? ` · <span class="${diff < 0 ? 'neg' : 'pos'}">${diff < 0 ? 'не хватает' : 'больше на'} ${money(Math.abs(diff))}</span>` : ' ✓'}</span></div>` : ''}
    </div>`;
  };
  return card('💼 Учёт работы', `<span class="small dim">${when}</span>`, `
    ${ps.map(block).join('') || '<p class="small dim">Пока нет данных</p>'}
    <p class="small dim">Как в «Учёте работы»: за 1–15 число платят 16-го–конца месяца (только точки), за 16–конец — 1–15 следующего месяца (точки + Жабки за весь месяц).</p>
    <div class="row gap"><button class="btn ghost grow sm" data-action="workRefresh">Обновить</button><button class="btn danger sm" data-action="workDisconnect">Отключить</button></div>`);
}

const backBar = (title) => `<div class="row gap"><button class="icon-btn" data-action="back" data-to="settings" aria-label="Назад">${icon('left')}</button><h2 style="font-size:20px;font-weight:720">${title}</h2></div>`;

const joinForm = () => `<form id="joinForm" class="row gap"><input class="input grow" name="code" placeholder="Код семьи" autocapitalize="off" autocomplete="off" spellcheck="false" required><button class="btn primary sm">Подключить</button></form>`;

function familyView(syncState) {
  const fid = sync.familyId();
  const st = syncStatusText(syncState);
  const last = syncState.lastSync ? new Date(syncState.lastSync).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';
  return `<div class="view">
    ${backBar('Семья и синхронизация')}
    ${card('', '', `<div class="row gap"><span class="dot" style="width:12px;height:12px;background:${st.cls === 'ok' ? 'var(--accent)' : st.cls === 'err' ? 'var(--error)' : 'var(--warn)'}"></span><b>${esc(st.text)}</b></div><p class="small muted">Последняя синхронизация: ${last}</p>`)}
    ${fid ? card('Код семьи', '', `
      <p class="small muted">Введите его на втором телефоне — и данные станут общими. Никому больше не показывайте.</p>
      <div class="code-box">${esc(fid)}</div>
      <div class="row gap"><button class="btn ghost grow" data-action="copyFamily">${icon('copy', 18)} Скопировать</button><button class="btn primary grow" data-action="shareFamily">${icon('share', 18)} Пригласить</button></div>`)
      : card('Как это работает', '', `<p class="small muted">На одном телефоне создайте семью, на втором — введите код или откройте ссылку-приглашение. Без интернета всё работает, изменения отправятся позже.</p><button class="btn primary full" data-action="createFamily">Создать семью</button>`)}
    ${fid ? devicesCard() : ''}
    ${fid ? card('Безопасность', '', `<p class="small muted">Код семьи — это ключ к вашим данным. Если телефон потеряли или код попал к чужим, смените его: данные переедут под новый код, а старый перестанет работать. Второй телефон нужно будет подключить заново.</p>
      <button class="btn ghost full" data-action="rotateFamily">🔑 Сменить код семьи</button>`) : ''}
    ${fid ? `<details class="card more"><summary>Другой код семьи или отключить</summary>${joinForm()}<button class="btn danger full" data-action="leaveFamily">Отключить синхронизацию</button></details>` : card('Уже есть код?', '', joinForm())}
  </div>`;
}

function devicesCard() {
  const list = sync.devices();
  if (!list.length) return '';
  const mine = sync.deviceKey();
  const ago = (ms) => {
    const m = Math.round((Date.now() - ms) / 60000);
    if (m < 60 * 6) return 'недавно';
    const d = Math.round(m / 1440);
    return d < 1 ? 'сегодня' : d === 1 ? 'вчера' : `${d} ${plural(d, 'день', 'дня', 'дней')} назад`;
  };
  const app = { android: 'приложение Android', pwa: 'на экране «Домой»', browser: 'браузер' };
  return card('Устройства', '', list.map((d) => `<div class="item">
      <span class="em sm">${d.app === 'android' ? '🤖' : /iPhone|iPad|Mac/.test(d.name) ? '🍏' : /Windows|Linux/.test(d.name) ? '💻' : '📱'}</span>
      <span class="t"><b>${esc(d.name)}${d.id === mine ? ' · этот' : ''}</b><small>${esc(store.personName(d.person))} · ${app[d.app] || ''} · ${ago(d.seen || 0)}</small></span>
      ${d.id === mine ? '' : `<button class="icon-btn" data-action="forgetDevice" data-id="${esc(d.id)}" aria-label="Убрать из списка">${icon('x', 16)}</button>`}
    </div>`).join('') + '<p class="small dim" style="padding:2px 18px 12px">Чужое устройство в списке — смените код семьи ниже.</p>', { tight: true });
}

function categoriesView() {
  const block = (type, title) => card(title, `<button class="link" data-action="newCat" data-type="${type}">+ Добавить</button>`,
    store.categories(type).map((c) => `<button class="item" data-action="editCat" data-id="${c.id}"><span class="em sm">${esc(c.icon)}</span><span class="t"><b>${esc(c.name)}</b>${type === 'expense' ? `<small>${c.scope === 'shared' ? 'обычно общее' : c.scope === 'fixed' ? 'обязательное' : 'обычно личное'} · ${categoryKind(c) === 'need' ? 'необходимое' : 'желание'}</small>` : ''}</span><span class="chev">${icon('edit', 16)}</span></button>`).join(''), { tight: true });
  return `<div class="view">${backBar('Категории')}${block('expense', 'Расходы')}${block('income', 'Доходы')}</div>`;
}

function budgetsView() {
  const month = store.inMonth(store.list('transactions'), monthKey());
  return `<div class="view">${backBar('Лимиты на месяц')}
    <p class="lead">Лимит на категорию: когда траты подходят к нему, приложение предупредит.</p>
    ${card('По категориям', `<button class="link" data-action="newBudget">+ Добавить</button>`, store.budgets().map((b) => {
      const cat = store.get('categories', b.categoryId);
      if (!cat) return '';
      const spent = month.filter((t) => t.type === 'expense' && t.categoryId === b.categoryId).reduce((s, t) => s + t.amount, 0);
      return `<button class="item" data-action="editBudget" data-id="${b.id}"><span class="em sm">${esc(cat.icon)}</span><span class="t"><b>${esc(cat.name)}</b>${bar(spent, b.limit, { thin: true })}</span><span class="v num">${money(spent, { compact: true })}<small>из ${money(b.limit, { compact: true })}</small></span></button>`;
    }).join('') || '<p class="lead" style="padding:4px 18px 12px">Пока нет лимитов</p>', { tight: true })}
  </div>`;
}

function recurringView() {
  const freqText = (r) => r.freq === 'biweekly' ? 'каждые 2 недели' : r.freq === 'weekly' ? `каждый ${weekdayName(r.weekday)}` : r.freq === 'yearly' ? 'каждый год' : `${r.day} числа`;
  const items = store.recurring();
  return `<div class="view">${backBar('Регулярные операции')}
    <p class="lead">Аренда, подписки, платежи по кредитам — добавятся сами в нужный день.</p>
    ${items.length ? card('', '', items.map((r) => {
      const cat = store.get('categories', r.categoryId) || { icon: '🔁' };
      return `<div class="item" style="${r.active ? '' : 'opacity:.5'}"><span class="em sm">${esc(cat.icon)}</span>
        <button class="t plain" style="text-align:left" data-action="editRec" data-id="${r.id}"><b>${esc(store.recName(r))} · <span class="num ${r.type === 'income' ? 'pos' : ''}">${money(r.amount, { compact: true })}</span></b><small>${freqText(r)}${r.active ? ` · следующая ${shortDate(r.nextDate)}` : ' · на паузе'}</small></button>
        <label class="switch"><input type="checkbox" data-rec-toggle="${r.id}" ${r.active ? 'checked' : ''}><span></span></label></div>`;
    }).join(''), { tight: true }) : empty('🔁', 'Пока ничего нет', 'Добавьте то, что повторяется каждый месяц или неделю.')}
    <button class="btn ghost full" data-action="newRec">${icon('plus')} Добавить</button>
  </div>`;
}
