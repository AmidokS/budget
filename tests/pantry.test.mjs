// Проверки запасов и списка покупок: количество из текста, отделы магазина, «заканчивается» → в список,
// купили по списку → запас прибавился, отметку сняли → вернулся.
import './setup.mjs';
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import * as store from '../js/store.js';
import * as g from '../js/groceries.js';
import * as P from '../js/pantry.js';
import { buildReminders } from '../js/notify.js';
import { today, addDays } from '../js/utils.js';

store.load();

beforeEach(() => {
  for (const x of store.list('shared')) if (['pantry', 'shop', 'task'].includes(x.kind)) store.remove('shared', x.id);
  store.remove('shared', 'main');
});

const shopList = () => store.list('shared').filter((x) => x.kind === 'shop' && !x.done);

test('количество из текста: после названия — с единицей и без; число впереди — как написано', () => {
  assert.deepEqual(g.parseQty('молоко 2 л'), { name: 'Молоко', qty: 2, unit: 'л', text: '2 л' });
  assert.deepEqual(g.parseQty('яйца 10'), { name: 'Яйца', qty: 10, unit: null, text: '10' });
  assert.deepEqual(g.parseQty('Сахар 3 пачки'), { name: 'Сахар', qty: 3, unit: 'пачка', text: '3 пачки' });
  assert.equal(g.parseQty('вода 1,5 л').qty, 1.5);
  assert.equal(g.parseQty('Туалетная бумага 4 рулона').unit, 'рулон');
  assert.deepEqual(g.parseQty('2 лимона'), { name: '2 лимона', qty: null, unit: null, text: '' });
  assert.deepEqual(g.parseQty('молоко 3,2%'), { name: 'Молоко 3,2%', qty: null, unit: null, text: '' });
  assert.deepEqual(g.qtyFromText('2 пачки'), { qty: 2, unit: 'пачка' });
  assert.equal(g.qtyFromText('пару штук'), null);
});

test('окончания единиц: 1 пачка, 2 пачки, 5 пачек, 11 пачек, 21 пачка, 1,5 кг', () => {
  assert.deepEqual([1, 2, 5, 11, 21].map((n) => g.fmtQty(n, 'пачка')), ['1 пачка', '2 пачки', '5 пачек', '11 пачек', '21 пачка']);
  assert.equal(g.fmtQty(1.5, 'кг'), '1,5 кг');
  assert.equal(g.fmtQty(3, 'рулон'), '3 рулона');
});

test('отдел магазина по названию: самое точное совпадение побеждает', () => {
  const cases = { 'Молоко': 'dairy', 'Масло сливочное': 'dairy', 'Подсолнечное масло': 'grocery', 'Зубная паста': 'care', 'Макароны': 'grocery',
    'Курица': 'meat', 'Бананы': 'veg', 'Хлеб': 'bread', 'Средство для посуды': 'home', 'Туалетная бумага': 'home', 'Корм для кота': 'other', 'Перец болгарский': 'veg' };
  for (const [name, k] of Object.entries(cases)) assert.equal(g.guessCat(name), k, name);
});

test('список покупок: «1,5 л» не разрывается запятой, а «хлеб, молоко» — два пункта', () => {
  assert.deepEqual(g.splitItems('вода 1,5 л, хлеб,молоко;яйца 10'), ['вода 1,5 л', 'хлеб', 'молоко', 'яйца 10']);
});

test('«всегда дома»: «−» до порога — само в список покупок, один раз', () => {
  const sugar = P.savePantry({ name: 'сахар', qty: 2, unit: 'пачка', must: true });
  assert.equal(sugar.name, 'Сахар');
  assert.equal(sugar.cat, 'grocery');
  assert.equal(sugar.low, 1, 'по умолчанию для пачек — последняя пачка');
  assert.equal(P.pantryState(sugar).low, false);
  const r = P.stepPantry(sugar.id, -1);
  assert.equal(r.item.qty, 1);
  assert.ok(r.shopId);
  assert.equal(shopList().length, 1);
  assert.equal(shopList()[0].note, 'заканчивается дома');
  // дальше вниз — второй раз не добавляет
  assert.equal(P.stepPantry(sugar.id, -1).shopId, null);
  assert.equal(P.stepPantry(sugar.id, -1).item.qty, 0, 'меньше нуля не бывает');
  assert.equal(shopList().length, 1);
  assert.deepEqual(P.needItems().map((x) => x.id), [sugar.id]);
});

test('не «всегда дома» — в список сам не попадает; шаг для кг — 0,5', () => {
  const lemon = P.savePantry({ name: 'Лимон', qty: 1, unit: 'шт', must: false });
  assert.equal(P.stepPantry(lemon.id, -1).shopId, null);
  assert.equal(P.pantryState(store.get('shared', lemon.id)).out, true);
  const rice = P.savePantry({ name: 'Рис', qty: 1, unit: 'кг' });
  assert.equal(P.stepPantry(rice.id, -1).item.qty, 0.5);
  // неизвестное количество: «+» — один шаг
  const salt = P.savePantry({ name: 'Соль', qty: null, unit: 'пачка', must: true });
  assert.equal(P.pantryState(salt).low, false, 'сколько — не указано, не тревожим');
  assert.equal(P.stepPantry(salt.id, 1).item.qty, 1);
});

test('купили по списку — запас прибавился (по «Сколько» или как обычно), сняли отметку — вернулся', () => {
  const milk = P.savePantry({ name: 'Молоко', qty: 0.5, unit: 'л', must: true, expires: addDays(today(), -1) });
  const was = P.restock({ name: 'молоко', qty: '2 л' });
  let m = store.get('shared', milk.id);
  assert.equal(m.qty, 2.5);
  assert.equal(m.expires, '', 'старый срок к новой покупке не относится');
  assert.equal(m.pack, 2);
  P.unrestock(was);
  m = store.get('shared', milk.id);
  assert.equal(m.qty, 0.5);
  assert.equal(m.expires, addDays(today(), -1));
  // без количества — сколько покупали в прошлый раз
  P.restock({ name: 'Молоко', qty: '' });
  assert.equal(store.get('shared', milk.id).qty, 2.5);
  // другая единица — не складываем «3 пачки» с литрами, берём обычную покупку
  const tp = P.savePantry({ name: 'Туалетная бумага', qty: 1, unit: 'рулон' });
  P.restock({ name: 'Туалетная бумага', qty: '1 упаковка' });
  assert.equal(store.get('shared', tp.id).qty, 5);
  assert.equal(P.restock({ name: 'Что-то новое', qty: '1' }), null);
});

test('срок годности: скоро и вышел; напоминание накануне', () => {
  const t = today();
  const a = P.savePantry({ name: 'Йогурт', qty: 2, unit: 'шт', expires: addDays(t, 2) });
  const b = P.savePantry({ name: 'Сметана', qty: 1, unit: 'шт', expires: addDays(t, -1) });
  P.savePantry({ name: 'Сыр', qty: 1, unit: 'шт', expires: addDays(t, 20) });
  P.savePantry({ name: 'Кефир', qty: 0, unit: 'шт', expires: addDays(t, 1) }); // закончился — не напоминаем
  assert.deepEqual(P.expiring(3).map((x) => x.id), [b.id, a.id]);
  assert.equal(P.pantryState(b).expired, true);
  assert.equal(P.pantryState(a).expSoon, true);
  const r = buildReminders({ person: 'arthur', types: { tasks: true } }).filter((x) => x.id.startsWith('tasks:pan:'));
  assert.deepEqual(r.map((x) => x.title), ['⏳ Завтра выходит срок: Йогурт', '⏳ Завтра выходит срок: Сыр']);
});

test('базовые запасы: только выбранные и только один раз', () => {
  assert.equal(P.addStarterPantry(['Соль', 'Сахар', 'Нет такого']), 2);
  assert.equal(P.addStarterPantry(['Соль', 'Сахар']), 0);
  assert.equal(P.findPantry('соль').must, true);
  assert.equal(P.findPantry('соль').qty, null);
});
