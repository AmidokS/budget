// Дом: меню на неделю (блюда → продукты в список покупок) и дела со сроками (уборка, фильтр, техосмотр, документы).
// Только расчёты и запись (их проверяют тесты), экраны — в house-views.js.
// Всё хранится в коллекции shared (как список покупок): dish_… — блюда, meal_<дата> — что готовим в этот день,
// task_… — дела. Правила базы менять не нужно, синхронизируется само.

import * as store from './store.js';
import { uid, today, addDays, parseDate, toISODate, daysInMonth } from './utils.js';

const daysTo = (a, b) => Math.round((parseDate(b) - parseDate(a)) / 864e5);
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// ---------- Меню на неделю ----------

/** Понедельник недели, в которой этот день. */
export function weekStart(iso = today()) {
  const d = parseDate(iso);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return toISODate(d);
}
export const weekDays = (start) => Array.from({ length: 7 }, (_, i) => addDays(start, i));

export const dishes = () => store.list('shared').filter((x) => x.kind === 'dish').sort((a, b) => a.name.localeCompare(b.name, 'ru'));
export const dish = (id) => { const x = store.get('shared', id); return x?.kind === 'dish' ? x : null; };

/** Продукты блюда из текста: по строке или через запятую. */
export const parseItems = (text) => String(text || '').split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean).map(cap).slice(0, 40);

export function saveDish({ id, name, icon, items, note }) {
  const cur = id ? dish(id) : null;
  return store.put('shared', {
    ...(cur || {}), id: cur?.id || 'dish_' + uid(), kind: 'dish', name: cap(String(name).trim()).slice(0, 50), icon: icon || cur?.icon || '🍽️',
    items: Array.isArray(items) ? items : parseItems(items), note: String(note || '').trim().slice(0, 1000), createdAt: cur?.createdAt || Date.now(),
  });
}

/** Блюда на этот день (без удалённых). */
export function mealsOn(date) {
  const m = store.get('shared', 'meal_' + date);
  return (m?.dishes || []).map(dish).filter(Boolean);
}
export function setMeals(date, ids) {
  const list = [...new Set(ids)].slice(0, 4);
  if (!list.length) { if (store.get('shared', 'meal_' + date)) store.remove('shared', 'meal_' + date); return; }
  store.put('shared', { id: 'meal_' + date, kind: 'meal', date, dishes: list });
}
export const addMeal = (date, id) => setMeals(date, [...mealsOn(date).map((d) => d.id), id]);
export const removeMeal = (date, id) => setMeals(date, mealsOn(date).map((d) => d.id).filter((x) => x !== id));

/** Когда это блюдо готовили последний раз (по меню, не позже сегодня). */
export function lastCooked(id, t = today()) {
  return store.list('shared').filter((x) => x.kind === 'meal' && x.date <= t && x.dishes?.includes(id))
    .reduce((m, x) => (x.date > m ? x.date : m), '');
}

/** Что приготовить: блюда, которых нет на этой неделе, — сначала те, что давно не готовили (или ни разу). */
export function suggestDishes(start = weekStart(), n = 3) {
  const week = new Set(weekDays(start).flatMap((d) => mealsOn(d).map((x) => x.id)));
  return dishes().filter((d) => !week.has(d.id))
    .map((d) => ({ d, last: lastCooked(d.id) }))
    .sort((a, b) => a.last.localeCompare(b.last) || a.d.name.localeCompare(b.d.name, 'ru'))
    .slice(0, n).map((x) => x.d);
}

/** Продукты на дни недели (с from — только оставшиеся): одинаковые продукты разных блюд — одной строкой.
 *  inList — уже есть в списке покупок. */
export function weekProducts(start = weekStart(), from = start) {
  const shop = new Set(store.list('shared').filter((x) => x.kind === 'shop' && !x.done).map((x) => x.name.toLowerCase()));
  const map = new Map();
  for (const day of weekDays(start).filter((d) => d >= from)) {
    for (const d of mealsOn(day)) {
      for (const item of d.items || []) {
        const k = item.toLowerCase();
        const cur = map.get(k) || { name: item, dishes: [], inList: shop.has(k) };
        if (!cur.dishes.includes(d.name)) cur.dishes.push(d.name);
        map.set(k, cur);
      }
    }
  }
  return [...map.values()];
}

/** Убрать меню старше 4 месяцев — чтобы база не росла (для «давно не готовили» хватает). */
export function pruneMeals(t = today()) {
  const old = addDays(t, -120);
  for (const x of store.list('shared').filter((m) => m.kind === 'meal' && m.date < old)) store.remove('shared', x.id);
}

/** Готовые блюда для начала — список можно поправить под себя. */
export const STARTER_DISHES = [
  { name: 'Плов', icon: '🍛', items: ['Рис', 'Курица', 'Морковь', 'Лук', 'Чеснок'] },
  { name: 'Борщ', icon: '🍲', items: ['Свёкла', 'Капуста', 'Картошка', 'Морковь', 'Лук', 'Мясо на кости', 'Сметана'] },
  { name: 'Макароны по-флотски', icon: '🍝', items: ['Макароны', 'Фарш', 'Лук'] },
  { name: 'Курица с картошкой в духовке', icon: '🍗', items: ['Куриные бёдра', 'Картошка', 'Чеснок', 'Сметана'] },
  { name: 'Гречка с котлетами', icon: '🥩', items: ['Гречка', 'Фарш', 'Лук', 'Яйца', 'Хлеб'] },
  { name: 'Блины', icon: '🥞', items: ['Мука', 'Молоко', 'Яйца', 'Сахар'] },
  { name: 'Суп с фрикадельками', icon: '🥣', items: ['Фарш', 'Картошка', 'Морковь', 'Лук', 'Вермишель'] },
  { name: 'Омлет с овощами', icon: '🍳', items: ['Яйца', 'Молоко', 'Помидоры', 'Перец'] },
];
/** Добавить привычные блюда (names — какие выбрали; без него — все). */
export function addStarterDishes(names = null) {
  const have = new Set(dishes().map((d) => d.name.toLowerCase()));
  let n = 0;
  for (const d of STARTER_DISHES) if (!have.has(d.name.toLowerCase()) && (!names || names.includes(d.name))) { saveDish(d); n++; }
  return n;
}

// ---------- Дела и сроки ----------

export const UNITS = [
  { v: 'day', one: 'день', few: 'дня', many: 'дней' },
  { v: 'week', one: 'неделю', few: 'недели', many: 'недель' },
  { v: 'month', one: 'месяц', few: 'месяца', many: 'месяцев' },
  { v: 'year', one: 'год', few: 'года', many: 'лет' },
];

/** Дата + n дней/недель/месяцев/лет (31-е в коротком месяце — последний день).
 *  day — число, к которому возвращаться: после 28 февраля снова 31-е, а не 28-е навсегда. */
export function addPeriod(iso, n, unit, day = 0) {
  if (unit === 'day') return addDays(iso, n);
  if (unit === 'week') return addDays(iso, 7 * n);
  const d = parseDate(iso);
  const months = unit === 'year' ? 12 * n : n;
  const y = d.getFullYear(), m = d.getMonth() + months;
  const key = toISODate(new Date(y, m, 1)).slice(0, 7);
  return `${key}-${String(Math.min(day || d.getDate(), daysInMonth(key))).padStart(2, '0')}`;
}

export const tasks = () => store.list('shared').filter((x) => x.kind === 'task');
export const openTasks = () => tasks().filter((x) => !x.done).sort((a, b) => a.due.localeCompare(b.due) || a.name.localeCompare(b.name, 'ru'));
export const doneTasks = () => tasks().filter((x) => x.done).sort((a, b) => (b.doneAt || '').localeCompare(a.doneAt || ''));

/** Чья очередь: человек, «по очереди» — тот, чья сейчас очередь, или '' — кто угодно. */
export const taskWho = (x) => (x.who === 'turns' ? x.turn || store.shared().people[0]?.id || '' : x.who || '');

/** Состояние дела на сегодня: overdue / today / soon (в ближайшие дни или в окне предупреждения) / later. */
export function taskState(x, t = today()) {
  const d = daysTo(t, x.due);
  return { days: d, state: d < 0 ? 'overdue' : d === 0 ? 'today' : d <= Math.max(2, x.warn || 0) ? 'soon' : 'later' };
}

export function saveTask(data) {
  const cur = data.id ? store.get('shared', data.id) : null;
  const who = data.who ?? cur?.who ?? '';
  return store.put('shared', {
    ...(cur || {}), id: cur?.id || 'task_' + uid(), kind: 'task',
    name: cap(String(data.name).trim()).slice(0, 60), icon: data.icon || cur?.icon || '✅',
    every: data.unit ? Math.max(1, Math.round(Number(data.every) || 1)) : 0, unit: data.unit || '',
    due: data.due || cur?.due || today(), who,
    // число срока: «от срока» возвращается к нему (в коротком месяце — последний день); меняется, только если поменяли срок
    day: data.due && data.due !== cur?.due ? Number(data.due.slice(8, 10)) : cur?.day || Number((data.due || cur?.due || today()).slice(8, 10)), turn: who === 'turns' ? cur?.turn || data.turn || store.me() : '',
    warn: Math.max(0, Math.round(Number(data.warn) || 0)), fromDue: !!data.fromDue, note: String(data.note || '').trim().slice(0, 300),
    done: false, doneAt: null, createdAt: cur?.createdAt || Date.now(),
  });
}

/** Следующий срок после выполнения: от дня выполнения (уборка) или от прежнего срока (страховка, техосмотр). */
export function nextDue(x, doneOn = today()) {
  if (!x.unit) return null;
  if (!x.fromDue) return addPeriod(doneOn, x.every, x.unit);
  // от прежнего срока — к тому же числу, что в первом сроке (31-е, а в коротком месяце — последний день)
  const day = x.day || Number(x.due.slice(8, 10));
  let d = addPeriod(x.due, x.every, x.unit, day);
  for (let i = 0; d <= doneOn && i < 500; i++) d = addPeriod(d, x.every, x.unit, day);
  return d;
}

/** Сделано: повторяющееся — переносится на следующий срок (очередь переходит ко второму), разовое — в «сделано». */
export function completeTask(id, by = store.me(), on = today()) {
  const x = store.get('shared', id);
  if (!x) return null;
  const base = { ...x, lastDone: on, lastBy: by, prev: { due: x.due, turn: x.turn || '', lastDone: x.lastDone || '', lastBy: x.lastBy || '' } };
  if (!x.unit) return store.put('shared', { ...base, done: true, doneAt: on });
  const people = store.shared().people.map((p) => p.id);
  const turn = x.who === 'turns' ? people.find((p) => p !== by) || by : '';
  return store.put('shared', { ...base, due: nextDue(x, on), turn });
}

/** Отменить последнее «сделано» (по ошибке нажали). */
export function undoTask(id) {
  const x = store.get('shared', id);
  if (!x?.prev) return;
  const { prev, ...rest } = x;
  store.put('shared', { ...rest, due: prev.due, turn: prev.turn, lastDone: prev.lastDone, lastBy: prev.lastBy, done: false, doneAt: null });
}

/** Что сделать сегодня этому человеку: просроченное и на сегодня (его, по очереди его, или кого угодно)
 *  и сроки документов, которые уже в окне предупреждения. */
export function tasksDueFor(person = store.me(), t = today()) {
  return openTasks().filter((x) => {
    const who = taskWho(x);
    if (who && who !== person) return false;
    const { days } = taskState(x, t);
    return days <= 0 || (x.warn > 0 && days <= x.warn);
  });
}

/** Готовые дела по дому (следующий срок — от дня выполнения). */
export const TASK_TEMPLATES = [
  { group: 'home', name: 'Пропылесосить', icon: '🧹', every: 1, unit: 'week', who: 'turns' },
  { group: 'home', name: 'Помыть полы', icon: '🧽', every: 1, unit: 'week', who: 'turns' },
  { group: 'home', name: 'Поменять постельное бельё', icon: '🛏️', every: 2, unit: 'week', who: 'turns' },
  { group: 'home', name: 'Полить цветы', icon: '🪴', every: 4, unit: 'day' },
  { group: 'home', name: 'Почистить холодильник', icon: '🧊', every: 1, unit: 'month', who: 'turns' },
  { group: 'home', name: 'Почистить стиральную машину', icon: '🫧', every: 1, unit: 'month' },
  { group: 'home', name: 'Поменять фильтр для воды', icon: '💧', every: 2, unit: 'month' },
];

// Свои готовые дела и убранные из списка — в shared с id tpl_… (kind 'tasktpl'): у обоих одинаково.
const tplItems = () => store.list('shared').filter((x) => x.kind === 'tasktpl');
const low = (s) => String(s || '').trim().toLowerCase();

/** Список «Готовых дел»: встроенные (кроме убранных и тех, что заменены своими) и свои. */
export function taskTemplates() {
  const items = tplItems();
  const skip = new Set(items.map((x) => low(x.name)));
  const own = items.filter((x) => !x.hidden).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  return [...TASK_TEMPLATES.filter((t) => !skip.has(low(t.name))), ...own];
}
/** Сколько встроенных убрано (чтобы предложить вернуть). */
export const hiddenTemplates = () => tplItems().filter((x) => x.hidden && TASK_TEMPLATES.some((t) => low(t.name) === low(x.name))).length;

/** Значок по названию своего дела («вынести мусор» → 🗑️). */
const ICON_WORDS = [['мусор', '🗑️'], ['посуд', '🍽️'], ['стир', '🧺'], ['бель', '🧺'], ['глад', '👕'], ['пыл', '🧹'], ['подмест', '🧹'], ['пол', '🧽'], ['ванн', '🛁'], ['туалет', '🚽'],
  ['унитаз', '🚽'], ['окн', '🪟'], ['цвет', '🪴'], ['кот', '🐈'], ['лоток', '🐈'], ['собак', '🐶'], ['выгул', '🐶'], ['корм', '🐾'], ['готов', '🍳'], ['продукт', '🛒'], ['магазин', '🛒'],
  ['оплат', '💳'], ['счёт', '💳'], ['счет', '💳'], ['таблет', '💊'], ['лекарств', '💊'], ['холодильн', '🧊'], ['машин', '🚗'], ['пылесос', '🧹']];
export const guessTaskIcon = (name) => { const n = low(name); return ICON_WORDS.find(([w]) => n.includes(w))?.[1] || '✅'; };

/** Сохранить в «Готовые»: новое своё или изменить (cur — то, что меняем, своё или встроенное). Null — такое название уже есть. */
export function saveTemplate(d, cur = null) {
  const name = cap(String(d.name || '').trim()).slice(0, 60);
  if (!name) return null;
  if (taskTemplates().some((t) => low(t.name) === low(name) && !(cur && low(cur.name) === low(t.name)))) return null;
  // встроенное с таким же названием, убранное раньше, — заменяется своим
  for (const x of tplItems()) if (x.hidden && low(x.name) === low(name)) store.remove('shared', x.id);
  // встроенное переименовали — прежнее название убрать из списка
  if (cur && !cur.id && low(cur.name) !== low(name)) store.put('shared', { id: 'tpl_' + uid(), kind: 'tasktpl', hidden: true, name: cur.name, createdAt: Date.now() });
  const unit = d.unit ?? '';
  return store.put('shared', {
    ...(cur?.id ? cur : {}), id: cur?.id || 'tpl_' + uid(), kind: 'tasktpl', name, icon: d.icon || guessTaskIcon(name),
    every: unit ? Math.max(1, Math.round(Number(d.every) || 1)) : 0, unit,
    who: d.who || '', warn: Math.max(0, Math.round(Number(d.warn) || 0)), fromDue: !!d.fromDue, note: String(d.note || '').trim().slice(0, 300),
    createdAt: cur?.createdAt || Date.now(),
  });
}

/** Несколько своих сразу: «вынести мусор, помыть посуду» — сколько добавилось. */
export function addTemplates(text) {
  let n = 0;
  for (const name of String(text || '').split(/[,;\n]+/).map((x) => x.trim()).filter(Boolean).slice(0, 20)) if (saveTemplate({ name })) n++;
  return n;
}

/** Ближайшая суббота (сегодня, если сегодня суббота). */
export const nextSaturday = (t = today()) => addDays(t, (6 - parseDate(t).getDay() + 7) % 7);

/** Нажали на готовое — сразу в список дел. Что повторяется раз в неделю и реже (уборка, бельё) — на ближайшую субботу,
 *  чтобы несколько дел не свалились на сегодня; ежедневное и раз в несколько дней — на сегодня.
 *  «По очереди» — только если в семье двое. */
export function taskFromTemplate(t) {
  const due = t.unit && t.unit !== 'day' ? nextSaturday() : today();
  const who = t.who === 'turns' && store.shared().people.length < 2 ? '' : t.who || '';
  return saveTask({ name: t.name, icon: t.icon, every: t.every, unit: t.unit || '', due, who, warn: t.warn, fromDue: t.fromDue, note: t.note });
}

/** Убрать из «Готовых»: своё — удалить, встроенное — запомнить, что убрано. Возвращает, как вернуть. */
export function removeTemplate(t) {
  if (t.id) { store.remove('shared', t.id); return () => store.put('shared', { ...t }); }
  const id = 'tpl_' + uid();
  store.put('shared', { id, kind: 'tasktpl', hidden: true, name: t.name, createdAt: Date.now() });
  return () => store.remove('shared', id);
}
/** Вернуть все убранные встроенные. */
export function restoreTemplates() { for (const x of tplItems()) if (x.hidden) store.remove('shared', x.id); }
