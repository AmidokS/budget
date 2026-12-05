// Проверки раздела «Дом»: меню на неделю → продукты в список покупок, дела по очереди и со сроками.
import './setup.mjs';
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import * as store from '../js/store.js';
import * as house from '../js/house.js';
import { buildReminders } from '../js/notify.js';
import { today, addDays } from '../js/utils.js';

store.load();

beforeEach(() => {
  for (const x of store.list('shared')) if (['dish', 'meal', 'task', 'shop', 'tasktpl'].includes(x.kind)) store.remove('shared', x.id);
  store.remove('shared', 'main');
});

test('неделя начинается с понедельника', () => {
  assert.equal(house.weekStart('2026-12-03'), '2026-11-30'); // четверг → понедельник
  assert.equal(house.weekStart('2026-12-06'), '2026-11-30'); // воскресенье — та же неделя
  assert.equal(house.weekStart('2026-12-07'), '2026-12-07');
  assert.deepEqual(house.weekDays('2026-11-30').slice(-1), ['2026-12-06']);
});

test('продукты недели: одинаковые продукты разных блюд — одной строкой; что уже в списке — отмечено', () => {
  const plov = house.saveDish({ name: 'плов', items: 'Рис, курица\nморковь, Лук' });
  const borsch = house.saveDish({ name: 'Борщ', items: ['Свёкла', 'Морковь', 'Лук'] });
  assert.equal(plov.name, 'Плов');
  assert.deepEqual(plov.items, ['Рис', 'Курица', 'Морковь', 'Лук']);
  const mon = '2026-11-30';
  house.addMeal(mon, plov.id);
  house.addMeal(addDays(mon, 2), borsch.id);
  house.addMeal(addDays(mon, 2), borsch.id); // дважды в один день — один раз
  assert.equal(house.mealsOn(addDays(mon, 2)).length, 1);
  store.put('shared', { id: 'shop_x', kind: 'shop', name: 'Лук', done: false });
  const p = house.weekProducts(mon);
  assert.equal(p.length, 5);
  const carrot = p.find((x) => x.name === 'Морковь');
  assert.deepEqual(carrot.dishes, ['Плов', 'Борщ']);
  assert.equal(p.find((x) => x.name === 'Лук').inList, true);
  // с середины недели — только оставшиеся дни
  assert.deepEqual(house.weekProducts(mon, addDays(mon, 1)).map((x) => x.name), ['Свёкла', 'Морковь', 'Лук']);
  // удалённое блюдо пропадает из меню
  store.remove('shared', borsch.id);
  assert.equal(house.mealsOn(addDays(mon, 2)).length, 0);
});

test('что приготовить: сначала то, что давно не готовили, без блюд этой недели', () => {
  const t = today();
  const a = house.saveDish({ name: 'Аа', items: [] });
  const b = house.saveDish({ name: 'Бб', items: [] });
  const c = house.saveDish({ name: 'Вв', items: [] });
  house.addMeal(addDays(t, -30), a.id);
  house.addMeal(addDays(t, -10), b.id);
  house.addMeal(addDays(house.weekStart(t), 7), c.id); // на следующей неделе — для этой недели подходит
  assert.equal(house.lastCooked(a.id), addDays(t, -30));
  assert.deepEqual(house.suggestDishes(house.weekStart(t), 3).map((d) => d.name), ['Вв', 'Аа', 'Бб']); // «Вв» ещё ни разу не готовили
  house.addMeal(house.weekStart(t), a.id);
  assert.ok(!house.suggestDishes(house.weekStart(t), 3).some((d) => d.id === a.id));
});

test('готовые блюда добавляются один раз', () => {
  assert.equal(house.addStarterDishes(), house.STARTER_DISHES.length);
  assert.equal(house.addStarterDishes(), 0);
});

test('сроки: +месяц с 31-го — последний день месяца, +год, недели', () => {
  assert.equal(house.addPeriod('2027-01-31', 1, 'month'), '2027-02-28');
  assert.equal(house.addPeriod('2027-03-15', 2, 'month'), '2027-05-15');
  assert.equal(house.addPeriod('2027-12-10', 1, 'month'), '2028-01-10');
  assert.equal(house.addPeriod('2028-02-29', 1, 'year'), '2029-02-28');
  assert.equal(house.addPeriod('2027-01-01', 2, 'week'), '2027-01-15');
});

test('уборка по очереди: сделал один — следующий срок от сегодня, очередь у второго; «вернуть» отменяет', () => {
  const t = today();
  const x = house.saveTask({ name: 'пропылесосить', every: 1, unit: 'week', due: addDays(t, -2), who: 'turns' });
  assert.equal(x.name, 'Пропылесосить');
  assert.equal(house.taskState(x).state, 'overdue');
  assert.equal(house.taskWho(x), store.me());
  const after = house.completeTask(x.id, 'arthur');
  assert.equal(after.due, addDays(t, 7));
  assert.equal(after.turn, 'lera');
  assert.equal(after.lastBy, 'arthur');
  house.undoTask(x.id);
  const back = store.get('shared', x.id);
  assert.equal(back.due, addDays(t, -2));
  assert.equal(back.turn, x.turn);
});

test('страховка от прежнего срока: продлили позже — следующий срок через год от старого', () => {
  const x = house.saveTask({ name: 'Страховка', every: 1, unit: 'year', due: '2026-11-20', fromDue: true, warn: 21 });
  assert.equal(house.nextDue(x, '2026-11-25'), '2027-11-20');
  // сильно опоздали — срок всё равно в будущем
  assert.equal(house.nextDue(x, '2028-01-05'), '2028-11-20');
});

test('разовое дело и документ: сделано — уходит в «Сделано»; документ виден заранее в окне предупреждения', () => {
  const t = today();
  const once = house.saveTask({ name: 'Позвонить в ЖЭК', unit: '', due: t });
  house.completeTask(once.id, 'lera');
  assert.equal(house.openTasks().length, 0);
  assert.equal(house.doneTasks()[0].id, once.id);
  const doc = house.saveTask({ name: 'Паспорт', unit: '', due: addDays(t, 60), warn: 90 });
  assert.equal(house.taskState(doc).state, 'soon');
  assert.ok(house.tasksDueFor('arthur').some((x) => x.id === doc.id));
  const later = house.saveTask({ name: 'Фильтр', every: 2, unit: 'month', due: addDays(t, 20) });
  assert.ok(!house.tasksDueFor('arthur').some((x) => x.id === later.id));
  // чужое дело не показываем
  const lera = house.saveTask({ name: 'Цветы', every: 4, unit: 'day', due: t, who: 'lera' });
  assert.ok(!house.tasksDueFor('arthur').some((x) => x.id === lera.id));
  assert.ok(house.tasksDueFor('lera').some((x) => x.id === lera.id));
});

test('напоминания: в день дела утром и заранее для документов, только свои и общие', () => {
  const t = today();
  house.saveTask({ name: 'Фильтр', every: 2, unit: 'month', due: addDays(t, 5) });
  house.saveTask({ name: 'Цветы', every: 4, unit: 'day', due: addDays(t, 3), who: 'lera' });
  house.saveTask({ name: 'Паспорт', unit: '', due: addDays(t, 40), warn: 30 }); // сам срок дальше месяца — только «заранее»
  house.saveTask({ name: 'Права', unit: '', due: addDays(t, 20), warn: 10 });
  const r = buildReminders({ person: 'arthur', types: { tasks: true } }).filter((x) => x.id.startsWith('tasks:'));
  assert.ok(r.some((x) => x.title.includes('Фильтр')));
  assert.ok(!r.some((x) => x.title.includes('Цветы')));
  assert.equal(r.filter((x) => x.title.includes('Паспорт')).length, 1);
  assert.equal(r.filter((x) => x.title.includes('Права')).length, 2);
});

test('готовые дела: своё добавляется один раз, ненужное убирается и возвращается', () => {
  const n0 = house.taskTemplates().length;
  assert.equal(n0, house.TASK_TEMPLATES.length);
  const own = house.saveTemplate({ name: 'Вынести мусор', icon: '🗑️', every: 2, unit: 'day', who: 'turns' });
  assert.ok(own.id.startsWith('tpl_'));
  assert.equal(house.saveTemplate({ name: 'вынести мусор ' }), null, 'второй раз не добавляется');
  assert.equal(house.taskTemplates().length, n0 + 1);
  assert.equal(house.taskTemplates().at(-1).who, 'turns');
  // встроенное убрали — пропало из списка; «Вернуть» — снова есть
  const undo = house.removeTemplate(house.TASK_TEMPLATES[0]);
  assert.ok(!house.taskTemplates().some((t) => t.name === house.TASK_TEMPLATES[0].name));
  assert.equal(house.hiddenTemplates(), 1);
  undo();
  assert.equal(house.hiddenTemplates(), 0);
  house.removeTemplate(house.TASK_TEMPLATES[1]);
  house.removeTemplate(own);
  assert.equal(house.taskTemplates().length, n0 - 1);
  house.restoreTemplates();
  assert.equal(house.taskTemplates().length, n0);
  // убранное встроенное, добавленное заново как своё, — снова в списке
  house.removeTemplate(house.TASK_TEMPLATES[2]);
  house.saveTemplate({ name: house.TASK_TEMPLATES[2].name });
  assert.equal(house.taskTemplates().length, n0);
});

test('свои готовые: несколько через запятую, значок по названию; нажал — дело на сегодня; поменяли встроенное — заменилось своим', () => {
  const n0 = house.taskTemplates().length;
  assert.equal(house.addTemplates('вынести мусор, Помыть посуду; вынести мусор'), 2);
  const trash = house.taskTemplates().find((t) => t.name === 'Вынести мусор');
  assert.equal(trash.icon, '🗑️');
  assert.equal(trash.unit, '');
  const x = house.taskFromTemplate(trash);
  assert.equal(x.due, today());
  assert.equal(x.kind, 'task');
  assert.equal(house.openTasks().length, 1);
  // изменили встроенное «Полить цветы»: раз в 3 дня — в списке одно, уже своё
  const flowers = house.TASK_TEMPLATES.find((t) => t.name === 'Полить цветы');
  const own = house.saveTemplate({ ...flowers, every: 3, unit: 'day' }, flowers);
  assert.ok(own.id);
  assert.equal(house.taskTemplates().filter((t) => t.name === 'Полить цветы').length, 1);
  assert.equal(house.taskTemplates().find((t) => t.name === 'Полить цветы').every, 3);
  assert.equal(house.taskTemplates().length, n0 + 2);
  // переименовали встроенное — старое название ушло
  const vac = house.TASK_TEMPLATES[0];
  house.saveTemplate({ ...vac, name: 'Пропылесосить ковёр' }, vac);
  assert.ok(!house.taskTemplates().some((t) => t.name === vac.name));
  assert.equal(house.taskTemplates().length, n0 + 2);
  // нельзя назвать своё так же, как другое готовое
  assert.equal(house.saveTemplate({ name: 'помыть посуду' }, trash), null);
});

test('готовые дела: раз в неделю и реже — на ближайшую субботу, уборка — по очереди; цветы — на сегодня', () => {
  assert.equal(house.nextSaturday('2026-12-05'), '2026-12-05', 'суббота — сегодня');
  assert.equal(house.nextSaturday('2026-12-07'), '2026-12-12', 'понедельник → суббота');
  assert.equal(house.nextSaturday('2026-12-06'), '2026-12-12', 'воскресенье → следующая суббота');
  const vac = house.taskFromTemplate(house.TASK_TEMPLATES.find((t) => t.name === 'Пропылесосить'));
  assert.equal(vac.due, house.nextSaturday());
  assert.equal(vac.who, 'turns');
  const flowers = house.taskFromTemplate(house.TASK_TEMPLATES.find((t) => t.name === 'Полить цветы'));
  assert.equal(flowers.due, today());
  assert.equal(flowers.who, '');
});

test('привычные блюда: можно выбрать, какие добавить', () => {
  assert.equal(house.addStarterDishes(['Плов', 'Борщ']), 2);
  assert.deepEqual(house.dishes().map((d) => d.name).sort(), ['Борщ', 'Плов']);
  assert.equal(house.addStarterDishes(['Плов']), 0, 'уже есть');
});

test('дело «от срока» с 31-го: после короткого месяца снова 31-е, а не 28-е навсегда', () => {
  const x = house.saveTask({ name: 'Оплатить квартиру', every: 1, unit: 'month', due: '2027-01-31', fromDue: true });
  assert.equal(house.nextDue(x, '2027-01-31'), '2027-02-28');
  assert.equal(house.nextDue({ ...x, due: '2027-02-28' }, '2027-02-28'), '2027-03-31');
  // поменяли срок — запоминается новое число
  const y = house.saveTask({ id: x.id, name: x.name, every: 1, unit: 'month', due: '2027-04-15', fromDue: true });
  assert.equal(house.nextDue(y, '2027-04-15'), '2027-05-15');
});
