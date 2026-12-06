// Проверка в настоящем браузере перед выкладкой: приложение открывается как на телефоне с тестовыми данными,
// проходим все экраны и главные окна, вносим трату через свою клавиатуру суммы.
// Любая ошибка JavaScript или пустой экран — провал, и сайт не обновится.
//
// Запуск: node tests/smoke.mjs  — нужен пакет playwright-core и установленный Chrome или Edge
// (в GitHub Actions Chrome уже есть). Путь к пакету можно передать в PW_PATH.
// Интернет не нужен: все запросы не к локальному серверу отклоняются (Firebase, курсы валют, ИИ).

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const { chromium } = await import(process.env.PW_PATH ? pathToFileURL(process.env.PW_PATH).href : 'playwright-core');
const ROOT = fileURLToPath(new URL('..', import.meta.url));

// ---------- Свой маленький сервер для файлов приложения ----------

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^[\\/]+/, '') || 'index.html';
  const file = join(ROOT, path);
  if (!file.startsWith(ROOT) || path.split(sep).includes('..')) { res.writeHead(403).end(); return; }
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }).end(body);
  } catch { res.writeHead(404).end(); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}/`;

// ---------- Браузер «как телефон» ----------

async function launch() {
  const channels = process.env.SMOKE_BROWSER ? [process.env.SMOKE_BROWSER] : ['chrome', 'msedge'];
  for (const channel of channels) {
    try { return await chromium.launch({ channel }); } catch { /* попробуем следующий */ }
  }
  throw new Error(`Не нашёлся браузер: ${channels.join(', ')}`);
}
const browser = await launch();
const context = await browser.newContext({
  viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true,
  locale: 'ru-RU', timezoneId: 'Europe/Warsaw', serviceWorkers: 'block',
});
await context.route('**/*', (r) => (new URL(r.request().url()).host === new URL(BASE).host ? r.continue() : r.abort()));
const page = await context.newPage();

const errors = [];
let step = 'загрузка';
page.on('pageerror', (e) => errors.push(`[${step}] ${e.message}`));
page.on('console', (m) => {
  // отклонённые нами внешние запросы и запреты браузера на вибрацию без касания — не ошибки приложения
  if (m.type() === 'error' && !/Failed to load resource|net::ERR_|navigator\.vibrate/.test(m.text())) errors.push(`[${step}] ${m.text()}`);
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const checks = [];
const ok = (name, cond, extra = '') => { checks.push({ name, ok: !!cond, extra }); };

// ---------- Тестовые данные: 4 месяца жизни семьи ----------

await page.goto(BASE);
await page.waitForSelector('#view');
await page.evaluate(async () => {
  const store = await import('/js/store.js');
  const { today, addDays } = await import('/js/utils.js');
  const cat = (type, name) => store.categoryId(type, name);
  const t0 = today();
  const day = (n) => addDays(t0, -n);
  let k = 0;
  const tx = (t) => store.put('transactions', { id: `s_${k++}`, note: '', createdAt: Date.now() - k * 1000, ...t });
  const spend = [['Продукты', 'shared', 'w_pot', 86.4, 'Lidl'], ['Кафе и рестораны', 'personal', 'w_arthur', 45, 'KFC'],
    ['Транспорт', 'personal', 'w_lera', 120, 'Orlen'], ['Развлечения', 'personal', 'w_arthur', 60, 'Kino'], ['Дом и быт', 'shared', 'w_pot', 35, 'Rossmann']];
  for (let n = 0; n < 120; n += 2) {
    const [c, scope, wallet, amount, note] = spend[(n / 2) % spend.length];
    tx({ type: 'expense', categoryId: cat('expense', c), scope, wallet, person: wallet === 'w_lera' ? 'lera' : 'arthur', amount: amount + (n % 7), date: day(n), note });
  }
  for (let m = 0; m < 4; m++) {
    tx({ type: 'income', categoryId: cat('income', 'Зарплата'), person: 'arthur', wallet: 'w_arthur', amount: 7200, date: day(m * 30 + 5) });
    tx({ type: 'income', categoryId: cat('income', 'Зарплата'), person: 'lera', wallet: 'w_lera', amount: 5400, date: day(m * 30 + 12) });
    tx({ type: 'expense', categoryId: cat('expense', 'Жильё и коммуналка'), scope: 'shared', person: 'arthur', wallet: 'w_pot', amount: 2800, date: day(m * 30 + 3), note: 'Аренда' });
    tx({ type: 'transfer', from: 'w_arthur', to: 'w_pot', person: 'arthur', amount: 3000, date: day(m * 30 + 4), note: 'В котёл' });
  }
  tx({ type: 'transfer', from: 'w_pot', to: 'w_arthur', person: 'arthur', pocket: true, amount: 600, date: day(1), note: '🎈 На карманные' });
  store.put('goals', { id: 'g_trip', kind: 'goal', name: 'Отпуск', target: 6000, icon: '🏖️', deadline: addDays(t0, 200), initial: 800, createdAt: Date.now() });
  store.put('goals', { id: 'g_cush', kind: 'cushion', name: 'Подушка', target: 15000, icon: '🛟', initial: 4000, createdAt: Date.now() });
  store.put('goals', { id: 'g_car', kind: 'sinking', name: 'Страховка авто', target: 1800, icon: '🚗', due: addDays(t0, 60), repeat: 'yearly', categoryId: cat('expense', 'Транспорт'), initial: 300, createdAt: Date.now() });
  tx({ type: 'goal', goalId: 'g_trip', amount: 400, wallet: 'w_pot', person: 'arthur', date: day(10) });
  store.put('loans', { id: 'l_car', name: 'Авто', monthly: 900, day: 10, scope: 'shared', person: 'arthur', wallet: 'w_pot', rate: 7, total: 30000, paidBefore: 0, order: 2 });
  // долги без обязательного платежа: родным и неоплаченный ремонт (пока он не сделан — аренда раз в 2 недели)
  store.put('recurring', { id: 'r_rent', name: 'Аренда машины', type: 'expense', amount: 1000, categoryId: cat('expense', 'Транспорт'), person: 'arthur', scope: 'fixed',
    wallet: 'w_pot', freq: 'biweekly', start: addDays(t0, 5), active: true, nextDate: addDays(t0, 5) });
  store.put('loans', { id: 'l_fix', kind: 'bill', name: 'Ремонт машины', monthly: 0, scope: 'shared', person: 'arthur', wallet: 'w_pot', total: 3000, paidBefore: 0, stops: 'r_rent', order: 0 });
  store.put('loans', { id: 'l_dad', kind: 'person', name: 'Папе', monthly: 0, scope: 'shared', person: 'lera', wallet: 'w_pot', total: 4500, paidBefore: 0, order: 1 });
  tx({ type: 'expense', categoryId: cat('expense', 'Кредиты'), loanId: 'l_dad', scope: 'shared', person: 'lera', wallet: 'w_pot', amount: 500, date: day(20), note: '🤝 Папе' });
  store.put('recurring', { id: 'r_nf', name: 'Netflix', type: 'expense', amount: 43, categoryId: cat('expense', 'Подписки'), person: 'arthur', scope: 'shared',
    wallet: 'w_pot', freq: 'monthly', day: 20, active: true, nextDate: store.nextOccurrence({ freq: 'monthly', day: 20 }, addDays(t0, -1)) });
  store.put('budgets', { id: 'b_cafe', categoryId: cat('expense', 'Кафе и рестораны'), limit: 400 });
  store.put('wishes', { id: 'wi_1', person: 'lera', name: 'Наушники', price: 600, priority: 2, link: '', shop: '', size: '', color: '', note: '',
    occasion: 'birthday', occasionDate: '1995-12-20', createdAt: Date.now() });
  store.setShared({ pocket: { arthur: 600, lera: 600 }, debtExtra: 1500 });
  // зарплата уже распределена, но разложена по местам не до конца — карточка «Разложите зарплату» на главной
  tx({ id: 's_moved', type: 'income', categoryId: cat('income', 'Зарплата'), person: 'arthur', wallet: 'w_arthur', amount: 6000, date: day(0), planned: true,
    moves: [{ k: 'pocket', icon: '🎈', title: 'Карманные — оставить на карте', sub: 'Карта Артура', amount: 600, done: true },
      { k: 'save', icon: '🛟', title: 'Перевести на сбережения', sub: 'Подушка 1 000 zł', amount: 1000, place: true, done: false }] });
  store.setLocal('me', 'arthur');
});
await page.reload();
await page.waitForSelector('#view .view, #view > *');

// ---------- Все экраны ----------

const textLen = () => page.evaluate(() => document.getElementById('view').innerText.trim().length);
async function visit(hash, name, before) {
  step = name;
  await page.evaluate((h) => { document.querySelectorAll('dialog[open]').forEach((d) => d.close()); location.hash = h; }, hash);
  await sleep(250);
  if (before) { await before(); await sleep(250); }
  ok(`экран: ${name}`, (await textLen()) > 40);
  // SMOKE_SHOTS=папка — снять каждый экран целиком (для просмотра глазами)
  if (process.env.SMOKE_SHOTS) await page.screenshot({ path: join(process.env.SMOKE_SHOTS, `${String(++shotN).padStart(2, '0')}-${name.replace(/[^\wа-яё]+/gi, '_')}.png`), fullPage: true });
}
let shotN = 0;
const click = (sel) => page.evaluate((s) => { const el = document.querySelector(s); el?.click(); return !!el; }, sel);

await visit('#/home', 'Главная · Я');
await visit('#/home', 'Главная · Общее', () => click('[data-action="homeScope"][data-v="common"], [data-action="homeScope"]:not(.on)'));
await visit('#/money', 'Деньги · Счета');
await visit('#/money/plans', 'Деньги · Планы');
await visit('#/money/week', 'Итоги недели (старая ссылка → Анализ · Неделя)');
ok('Итоги недели — в «Анализе»: старая ссылка открывает «Анализ → Неделя»', await page.evaluate(async () => {
  await new Promise((r) => setTimeout(r, 300));
  const ok = location.hash === '#/analytics' && !!document.querySelector('[data-action="analyticsMode"][data-v="week"].on') && /повседневные траты за неделю/i.test(document.getElementById('view').innerText);
  document.querySelector('[data-action="analyticsMode"][data-v="month"]')?.click();
  return ok;
}));
await visit('#/money/forecast', 'Прогноз');
await visit('#/money/path', '4 шага');
await visit('#/money/debts', 'Долги');
for (const v of ['avalanche', 'manual', 'snowball']) await visit('#/money/debts', `Долги · стратегия ${v}`, async () => {
  const sel = `[data-action="debtStrategy"][data-v="${v}"]`;
  // сравнение способов свёрнуто — раскрываем «Сравнить»
  if (!(await page.evaluate((s) => !!document.querySelector(s), sel))) { await click('[data-action="debtStrats"]'); await page.waitForTimeout(150); }
  await click(sel);
});
await visit('#/money/budget', 'Бюджет месяца');
await visit('#/money/fixed', 'Обязательные платежи');
await visit('#/money/income', 'Доходы');
await visit('#/money/whatif', 'Что если');
step = 'что если';
ok('Что если: ползунок сразу меняет результат, настройки не трогает', await page.evaluate(async () => {
  location.hash = '#/money/whatif'; await new Promise((r) => setTimeout(r, 300));
  const store = await import('/js/store.js');
  const before = JSON.stringify(store.shared().pocket);
  const res = () => document.getElementById('wiResult')?.innerText || '';
  const r0 = res();
  const inp = document.querySelector('[data-wi^="p:"]');
  if (!inp) return false;
  inp.value = String(Number(inp.max)); inp.dispatchEvent(new Event('input', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 100));
  return res() !== r0 && !document.getElementById('wiSave').disabled && JSON.stringify(store.shared().pocket) === before;
}));
ok('Главная: «Сегодня на общее можно»', await page.evaluate(async () => {
  location.hash = '#/home'; await new Promise((r) => setTimeout(r, 300));
  // карточка «Сегодня на общее» — на «Я» (на «Общем» то же самое уже сказано крупно сверху)
  document.querySelector('[data-action="homeScope"][data-v="me"]')?.click(); await new Promise((r) => setTimeout(r, 300));
  return /сегодня на общее/i.test(document.getElementById('view').innerText);
}));
step = 'доходы: по истории';
ok('Доходы: разбор по людям и источникам, без «Учёта работы» доход в бюджете — по истории', await page.evaluate(async () => {
  const wait = () => new Promise((r) => setTimeout(r, 300));
  location.hash = '#/money/income'; await wait();
  const v = document.getElementById('view').innerText;
  if (!/откуда/i.test(v) || document.querySelector('[data-income-auto]')) return false;
  location.hash = '#/money/budget'; await wait();
  const b = document.getElementById('view').innerText;
  return /доход на /i.test(b) && /по истории доходов|ещё ожидается \(обычно/.test(b);
}));
step = 'кнопка «Назад»';
ok('«Назад» возвращает туда, откуда пришли: бюджет → карманные → назад = бюджет', await page.evaluate(async () => {
  const wait = () => new Promise((r) => setTimeout(r, 300));
  location.hash = '#/money/budget'; await wait();
  document.querySelector('#view [data-action="go"][data-to="settings/money"]')?.click(); await wait();
  const there = location.hash;
  document.querySelector('#view [data-action="back"]')?.click(); await wait();
  return there === '#/settings/money' && location.hash === '#/money/budget';
}));
step = 'долг: когда начать отдавать';
ok('долг: можно выбрать, с какого месяца начать отдавать', await page.evaluate(async () => {
  location.hash = '#/money/debts'; await new Promise((r) => setTimeout(r, 300));
  document.querySelector('#view [data-action="newLoan"]')?.click(); await new Promise((r) => setTimeout(r, 400));
  const n = document.querySelectorAll('dialog[open] input[name="payFrom"]').length;
  document.querySelectorAll('dialog[open]').forEach((d) => d.close());
  return n === 4;
}));
ok('Анализ: «Куда утекло» с частыми местами (прошлый месяц)', await page.evaluate(async () => { location.hash = '#/analytics'; await new Promise((r) => setTimeout(r, 300));
  document.querySelector('[data-action="analyticsType"][data-type="expense"]')?.click(); await new Promise((r) => setTimeout(r, 300));
  document.querySelector('[data-action="month"][data-d="-1"]')?.click(); await new Promise((r) => setTimeout(r, 300));
  const okCard = /куда утекло/i.test(document.getElementById('view').innerText) && !!document.querySelector('[data-action="searchNote"]');
  document.querySelector('[data-action="monthNow"]')?.click();
  return okCard; }));
await visit('#/ops', 'История');
await visit('#/analytics', 'Анализ · месяц');
await visit('#/analytics', 'Анализ · доходы', () => click('[data-action="analyticsType"][data-type="income"]'));
await visit('#/analytics', 'Анализ · календарь', () => click('[data-action="analyticsMode"][data-v="calendar"]'));
await visit('#/analytics', 'Анализ · год', () => page.evaluate(() => { document.querySelector('[data-action="analyticsMode"][data-v="month"]')?.click(); document.querySelector('[data-action="analyticsMode"][data-v="year"]')?.click(); }));
await page.evaluate(() => document.querySelector('[data-action="analyticsMode"][data-v="month"]')?.click());
await visit('#/wishes', 'Желания');
await visit('#/shop', 'Дом · Покупки');
await visit('#/shop/menu', 'Дом · Меню (пусто)');
await visit('#/shop/tasks', 'Дом · Дела (пусто)');
await visit('#/shop/pantry', 'Дом · Запасы (пусто)');
step = 'дом: запасы';
const panRes = await page.evaluate(async () => {
  const wait = (ms = 300) => new Promise((r) => setTimeout(r, ms));
  const P = await import('/js/pantry.js');
  const store = await import('/js/store.js');
  location.hash = '#/shop/pantry'; await wait();
  const inp = document.getElementById('panInput');
  inp.value = 'Сахар 2 пачки'; document.getElementById('panAdd').requestSubmit(); await wait();
  const sugar = P.findPantry('сахар');
  if (!sugar || sugar.qty !== 2 || sugar.unit !== 'пачка') return 'add';
  P.savePantry({ ...sugar, must: true }); await wait();
  document.querySelector(`[data-action="pantryStep"][data-id="${sugar.id}"][data-d="-1"]`)?.click(); await wait();
  const item = store.list('shared').find((x) => x.kind === 'shop' && !x.done && x.name === 'Сахар');
  if (!item || P.findPantry('сахар').qty !== 1) return 'auto';
  location.hash = '#/shop'; await wait();
  const grouped = !!document.querySelector(`#view [data-action="shopToggle"][data-id="${item.id}"]`);
  document.querySelector(`[data-action="shopToggle"][data-id="${item.id}"]`)?.click(); await wait();
  // строка сначала зачёркивается на месте, вниз уходит через 2,5 с
  const pend = !!document.querySelector(`#view .shop-row.pending [data-id="${item.id}"]`) && P.findPantry('сахар').qty === 1;
  await wait(2700);
  const after = pend ? P.findPantry('сахар').qty : -1;
  document.querySelector(`[data-action="shopToggle"][data-id="${item.id}"]`)?.click(); await wait();
  return grouped && after === 2 && P.findPantry('сахар').qty === 1 || `grouped=${grouped} after=${after} back=${P.findPantry('сахар').qty}`;
});
ok('Запасы: «−» у «всегда дома» добавляет в список покупок; купили — запас прибавился; сняли отметку — вернулся', panRes === true, String(panRes));
ok('Покупки: «молоко 2 л, хлеб» — два пункта, количество отдельно', await page.evaluate(async () => {
  const wait = (ms = 300) => new Promise((r) => setTimeout(r, ms));
  location.hash = '#/shop'; await wait();
  const inp = document.getElementById('shopInput');
  inp.value = 'молоко 2 л, хлеб'; document.getElementById('shopAdd').requestSubmit(); await wait();
  const store = await import('/js/store.js');
  const xs = store.list('shared').filter((x) => x.kind === 'shop' && !x.done);
  return xs.some((x) => x.name === 'Молоко' && x.qty === '2 л') && xs.some((x) => x.name === 'Хлеб' && !x.qty);
}));
step = 'дом: меню → покупки';
ok('Меню: привычные блюда, блюдо на сегодня, продукты — в список покупок с заметкой «для: …»', await page.evaluate(async () => {
  const wait = (ms = 300) => new Promise((r) => setTimeout(r, ms));
  const house = await import('/js/house.js');
  const { today } = await import('/js/utils.js');
  location.hash = '#/shop/menu'; await wait();
  document.querySelector('#view [data-action="dishStarter"]')?.click(); await wait(400);
  document.querySelector('dialog[open] button[type=submit]')?.click(); await wait();
  const plov = house.dishes().find((d) => d.name === 'Плов');
  if (!plov) return false;
  house.addMeal(today(), plov.id); await wait();
  document.querySelector('#view [data-action="menuToShop"]')?.click(); await wait(400);
  const d = document.querySelector('dialog[open]');
  if (!d || d.querySelectorAll('input[type=checkbox]').length !== plov.items.length) return false;
  d.querySelector('input[type=checkbox]').checked = false; // «рис уже есть дома»
  d.querySelector('button[type=submit]').click(); await wait();
  const store = await import('/js/store.js');
  const shop = store.list('shared').filter((x) => x.kind === 'shop' && /для: плов/.test(x.note || ''));
  return shop.length === plov.items.length - 1 && !shop.some((x) => x.name === plov.items[0]);
}));
ok('Запасы: поиск по названию (ё = е), ничего не нашлось — предлагает добавить', await page.evaluate(async () => {
  const wait = (ms = 300) => new Promise((r) => setTimeout(r, ms));
  const P = await import('/js/pantry.js');
  const store = await import('/js/store.js');
  const ids = ['Мёд', 'Соль', 'Сахар', 'Гречка', 'Рис', 'Мука', 'Чай', 'Кофе'].map((name) => P.savePantry({ name, qty: 1, unit: 'шт' }).id);
  location.hash = '#/shop/pantry'; await wait();
  const s = document.getElementById('panSearch');
  s.focus(); s.value = 'мед'; s.dispatchEvent(new Event('input')); await wait(400);
  const found = /Мёд/.test(document.getElementById('view').innerText) && !/Гречка/.test(document.getElementById('view').innerText);
  const focus = document.activeElement?.id === 'panSearch';
  const s2 = document.getElementById('panSearch'); s2.value = 'ананас'; s2.dispatchEvent(new Event('input')); await wait(400);
  const none = !!document.querySelector('#view [data-action="pantryEdit"][data-name="ананас"]');
  const s3 = document.getElementById('panSearch'); s3.value = ''; s3.dispatchEvent(new Event('input')); await wait(400);
  for (const id of ids) store.remove('shared', id);
  return found && focus && none;
}));
step = 'дом: дела';
ok('Дела: по очереди — «сделано» переносит срок и передаёт очередь; на главной — карточка дел', await page.evaluate(async () => {
  const wait = (ms = 300) => new Promise((r) => setTimeout(r, ms));
  const house = await import('/js/house.js');
  const store = await import('/js/store.js');
  const { today, addDays } = await import('/js/utils.js');
  const x = house.saveTask({ name: 'Пропылесосить', icon: '🧹', every: 1, unit: 'week', due: addDays(today(), -1), who: 'turns' });
  location.hash = '#/home'; await wait();
  const onHome = /дела · 1/i.test(document.getElementById('view').innerText);
  location.hash = '#/shop/tasks'; await wait();
  const late = /просрочено/i.test(document.getElementById('view').innerText);
  document.querySelector(`#view [data-action="taskDone"][data-id="${x.id}"]`)?.click(); await wait();
  const after = store.get('shared', x.id);
  return onHome && late && after.due === addDays(today(), 7) && after.turn === 'lera';
}));
ok('Готовые дела: свои пишутся в поле; нажал — сразу в делах; «Изменить список» → ✕ убирает, «Вернуть убранные» возвращает', await page.evaluate(async () => {
  const wait = (ms = 300) => new Promise((r) => setTimeout(r, ms));
  const house = await import('/js/house.js');
  const store = await import('/js/store.js');
  const n0 = house.taskTemplates().length;
  document.querySelector('#view [data-action="taskTemplates"]')?.click(); await wait();
  const inp = document.querySelector('#tplAdd input');
  inp.value = 'Вынести мусор, помыть посуду';
  document.querySelector('#tplAdd button').click(); await wait(100);
  const added = house.taskTemplates().length === n0 + 2;
  const i = house.taskTemplates().findIndex((t) => t.name === 'Вынести мусор');
  document.querySelector(`[data-tpl="${i}"]`)?.click(); await wait(100);
  const task = house.openTasks().find((x) => x.name === 'Вынести мусор');
  const inTasks = !!task && task.icon === '🗑️' && !!document.querySelector(`[data-tpl="${i}"][disabled]`);
  document.querySelector('[data-edit]')?.click(); await wait(100);
  document.querySelector('[data-del="0"]')?.click(); await wait(100);
  const removed = house.taskTemplates().length === n0 + 1;
  document.querySelector('[data-restore]')?.click(); await wait(100);
  const back = house.taskTemplates().length === n0 + 2;
  (await import('/js/ui.js')).closeSheet(true); await wait();
  store.remove('shared', task.id);
  for (const t of house.taskTemplates()) if (t.id) store.remove('shared', t.id);
  return added && inTasks && removed && back;
}));
ok('Дом: переключатель «Покупки / Меню / Дела» не копит историю — «Назад» ведёт туда, откуда пришли', await page.evaluate(async () => {
  const wait = (ms = 300) => new Promise((r) => setTimeout(r, ms));
  location.hash = '#/money'; await wait();
  location.hash = '#/shop'; await wait();
  document.querySelector('#view [data-action="houseTab"][data-v="menu"]')?.click(); await wait();
  document.querySelector('#view [data-action="houseTab"][data-v="tasks"]')?.click(); await wait();
  const there = location.hash;
  history.back(); await wait();
  return there === '#/shop/tasks' && location.hash === '#/money';
}));
ok('UX 3.24: «+» — Biedronka одним касанием; подсказка 💡 закрывается; «Что есть что» и «Без сигарет» открываются', await page.evaluate(async () => {
  const wait = (ms = 350) => new Promise((r) => setTimeout(r, ms));
  document.querySelector('[data-action="addTx"]')?.click(); await wait(500);
  const chip = document.querySelector('dialog[open] [data-shop]');
  chip?.click(); await wait();
  const f = document.querySelector('dialog[open] form');
  const shopOk = !!chip && /biedronka|lidl|żabka|kaufland/i.test(f.note.value) && !document.getElementById('scopeField').hidden;
  document.querySelectorAll('dialog[open]').forEach((d) => d.close()); await wait();
  location.hash = '#/money/income'; await wait();
  const tip = document.querySelector('#view .tip-x');
  const before = document.querySelectorAll('#view .tip').length;
  tip?.click(); await wait(100);
  const tipOk = !!tip && document.querySelectorAll('#view .tip').length === before - 1;
  location.hash = '#/settings/glossary'; await wait();
  const gl = /Карманные/.test(document.getElementById('view').innerText);
  location.hash = '#/settings/smoke'; await wait();
  const sm = !!document.querySelector('#view [data-smoke="since"]');
  location.hash = '#/home'; await wait();
  return shopOk && tipOk && gl && sm;
}));
ok('Навигация: внизу Главная · Деньги · Дом · История; в «Деньгах» все экраны — вкладками сверху, «Назад» — туда, откуда пришли', await page.evaluate(async () => {
  const wait = (ms = 300) => new Promise((r) => setTimeout(r, ms));
  const shown = [...document.querySelectorAll('.tabbar [data-tab]')].filter((b) => b.offsetParent).map((b) => b.dataset.tab).join(',');
  location.hash = '#/home'; await wait();
  location.hash = '#/money'; await wait();
  const { MONEY_TABS } = await import('/js/view-kit.js');
  let all = true;
  for (const [to] of MONEY_TABS) {
    document.querySelector(`#view [data-action="subTab"][data-to="${to}"]`)?.click(); await wait(250);
    all &&= location.hash === '#/' + to && !!document.querySelector(`#view [data-action="subTab"][data-to="${to}"].on`)
      && document.querySelectorAll('#view .subnav > button').length === 4
      && document.querySelector('.tabbar [data-tab="money"]').classList.contains('on');
  }
  history.back(); await wait();
  return shown === 'home,money,shop,ops' && all && location.hash === '#/home';
}));
for (const sub of ['', 'family', 'money', 'categories', 'budgets', 'recurring', 'import', 'backups', 'general']) {
  await visit(`#/settings${sub ? '/' + sub : ''}`, `Настройки${sub ? ' · ' + sub : ''}`);
}

// ---------- Трата через свою клавиатуру суммы ----------

step = 'новая трата';
await visit('#/home', 'Главная перед тратой');
const before = await page.evaluate(async () => (await import('/js/store.js')).list('transactions').length);
await click('.tabbar [data-action="addTx"]');
await page.waitForSelector('dialog[open] .keypad', { timeout: 3000 }).catch(() => {});
ok('клавиатура суммы открылась', await page.evaluate(() => !!document.querySelector('dialog[open] .form-actions.kp-on')));
for (const k of ['4', '5', '+', '5']) await page.tap(`dialog[open] .keypad [data-k="${k}"]`);
ok('сумма набрана', (await page.inputValue('dialog[open] input[name=amount]')) === '45+5');
await page.evaluate(() => {
  const d = document.querySelector('dialog[open]');
  d.querySelector('[data-seg="type"] button[data-v="expense"]')?.click();
  d.querySelector('input[name=categoryId]').click();
});
await page.tap('dialog[open] .keypad [data-k="ok"]');
await sleep(500);
const added = await page.evaluate(async (n) => {
  const list = (await import('/js/store.js')).transactions();
  return { count: list.length - n, amount: list[0]?.amount, open: !!document.querySelector('dialog[open]') };
}, before);
ok('трата сохранилась (45+5 = 50)', added.count === 1 && added.amount === 50 && !added.open, JSON.stringify(added));

// ---------- Доход «Зарплата»: видно, чья ----------

step = 'доход зарплата';
await click('.tabbar [data-action="addTx"]');
await sleep(400);
const salary = await page.evaluate(async () => {
  const store = await import('/js/store.js');
  const d = document.querySelector('dialog[open]');
  d.querySelector('[data-seg="type"] button[data-v="income"]').click();
  const r = d.querySelector(`input[name=categoryId][value="${store.categoryId('income', 'Зарплата')}"]`);
  r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true }));
  return !d.querySelector('#salaryWho').hidden;
});
ok('у зарплаты видно «Чья зарплата»', salary);

// ---------- Окна с главной, «Денег» и желаний ----------

async function sheets(hash, name, before) {
  await visit(hash, name, before);
  const actions = await page.evaluate(() => [...new Set([...document.querySelectorAll('#view [data-action]')].map((b) => b.dataset.action))]);
  // открывают окна, ничего не меняя в данных
  const SHEETS = ['pocketTopup', 'transfer', 'canBuy', 'addSalary', 'salaryPlan', 'newGoal', 'editGoal', 'goalIn', 'envelopePay', 'newEnvelope',
    'salaryMoves', 'monthClose', 'mealAdd', 'mealOpen', 'dishEdit', 'menuToShop', 'taskEdit', 'taskTemplates', 'pantryEdit', 'pantryStarter', 'shopEdit', 'editWallet', 'editLoan', 'newLoan', 'debtPay', 'debtExtra', 'starterBuffer', 'sharedLimit', 'newWish', 'editWish', 'editRecurring', 'newRecurring', 'editCategory', 'newCategory', 'editBudget', 'newBudget', 'editTx'];
  for (const a of actions.filter((x) => SHEETS.includes(x))) {
    step = `${name} → ${a}`;
    await click(`#view [data-action="${a}"]`);
    await sleep(350);
    ok(`окно: ${name} → ${a}`, await page.evaluate(() => document.querySelector('dialog[open] .sheet-body')?.innerText.trim().length > 10));
    await page.evaluate(() => document.querySelectorAll('dialog[open]').forEach((d) => d.close()));
    await sleep(150);
  }
}
await sheets('#/home', 'Главная');
await sheets('#/money', 'Деньги · Счета');
await sheets('#/money/plans', 'Деньги · Планы');
await sheets('#/money/path', '4 шага');
await sheets('#/money/debts', 'Долги');
await sheets('#/money/budget', 'Бюджет месяца');
await sheets('#/money/fixed', 'Обязательные платежи');
await sheets('#/money/income', 'Доходы');
await sheets('#/wishes', 'Желания');
await sheets('#/ops', 'История');
await sheets('#/settings/recurring', 'Регулярные');
await sheets('#/settings/categories', 'Категории');
await sheets('#/shop/menu', 'Дом · Меню');
await sheets('#/shop/tasks', 'Дом · Дела');
await sheets('#/shop/pantry', 'Дом · Запасы');
await sheets('#/shop', 'Дом · Покупки');

// ---------- Касание графика ----------

step = 'график';
await visit('#/analytics', 'Анализ для графика');
const tip = await page.evaluate(() => {
  const el = document.querySelector('svg.chart-i[data-kind="cols"]');
  if (!el) return null;
  const r = el.getBoundingClientRect();
  el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: r.left + r.width * 0.9, clientY: r.top + r.height / 2, pointerType: 'touch' }));
  const t = document.querySelector('.chart-tip');
  return t?.classList.contains('on') ? t.textContent : null;
});
ok('касание графика показывает сумму', tip && /\d/.test(tip), tip || '');

// ---------- Итоги года и месяца: истории листаются до конца ----------

async function story(name, open) {
  step = name;
  await open();
  await sleep(300);
  const n = await page.evaluate(() => document.querySelectorAll('dialog.story .st-progress span').length);
  for (let i = 0; i < n; i++) {
    await page.evaluate(() => document.querySelector('dialog.story')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' })));
    await sleep(60);
  }
  const last = await page.evaluate(() => document.querySelector('dialog.story .st-slide')?.innerText || '');
  ok(`${name}: ${n} слайдов до конца`, n >= 4 && /Закрыть/.test(last), `${n}`);
  await page.evaluate(() => document.querySelector('dialog.story [data-st-close]')?.click());
  await page.evaluate(() => document.querySelectorAll('dialog.story').forEach((d) => d.remove()));
}
await visit('#/analytics', 'Анализ · год для итогов', () => click('[data-action="analyticsMode"][data-v="year"]'));
await story('Итоги года', () => click('#view [data-action="openYearRecap"]'));
await page.evaluate(() => document.querySelector('[data-action="analyticsMode"][data-v="month"]')?.click());
await story('Итоги месяца', () => page.evaluate(async () => (await import('/js/recap.js')).openRecap()));

// ---------- Компьютер: боковое меню, страницы не растягиваются, ничего не вылезает вбок ----------

await page.setViewportSize({ width: 1440, height: 900 });
for (const [hash, name] of [['#/home', 'Главная'], ['#/money', 'Деньги'], ['#/money/debts', 'Долги'], ['#/money/budget', 'Бюджет месяца'], ['#/ops', 'История'], ['#/analytics', 'Анализ'], ['#/shop/menu', 'Меню'], ['#/settings', 'Настройки']]) {
  await visit(hash, `ПК · ${name}`);
  const d = await page.evaluate(() => {
    const tb = document.querySelector('.tabbar').getBoundingClientRect();
    const v = document.querySelector('#view > .view').getBoundingClientRect();
    return { side: tb.left === 0 && tb.width <= 260 && tb.height > 800, left: v.left, width: v.width, overflow: document.documentElement.scrollWidth - innerWidth };
  });
  ok(`ПК · ${name}: меню слева, страница справа от него, не шире 1100`, d.side && d.left >= 240 && d.width <= 1100 && d.overflow <= 0, JSON.stringify(d));
}
step = 'ПК · окно';
await page.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', bubbles: true })));
await sleep(400);
ok('ПК · клавиша N открывает новую операцию', await page.evaluate(() => !!document.querySelector('dialog[open]')));
await page.evaluate(() => document.querySelectorAll('dialog[open]').forEach((d) => d.close()));

// ---------- Итог ----------

await browser.close();
server.close();
const failed = checks.filter((c) => !c.ok);
if (process.env.SMOKE_VERBOSE) for (const c of checks) console.log(`  ${c.ok ? "✓" : "✗"} ${c.name}`);
console.log(`Проверок: ${checks.length}, не прошло: ${failed.length}, ошибок JavaScript: ${errors.length}`);
for (const c of failed) console.log(`  ✗ ${c.name}${c.extra ? ` — ${c.extra}` : ''}`);
for (const e of errors) console.log(`  ! ${e}`);
if (failed.length || errors.length) process.exit(1);
console.log('Всё открывается, ошибок нет');
