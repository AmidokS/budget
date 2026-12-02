// Проверки импорта выписок, угадывания категорий и голосового ввода.
import './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseStatement, parseAmountStr, parseDateStr, decodeBytes, findDuplicate, cleanDesc } from '../js/importer.js';
import { guessCategory, ruleCategory, learnFrom, merchantKeys } from '../js/categorize.js';
import { parseVoice } from '../js/voice.js';

const MBANK = `mBank S.A. Bankowość Detaliczna;
Skrytka Pocztowa 2108;
;
#Klient;
JAN KOWALSKI;
;
#Data operacji;#Opis operacji;#Rachunek;#Kategoria;#Kwota;#Saldo po operacji;
2026-11-28;"ZABKA Z1234 K.1 WARSZAWA  PL";"eKonto 1111 ... 1234";"Żywność i chemia domowa";-12,49 PLN;1 234,56 PLN;
2026-11-27;"WYNAGRODZENIE ZA 11/2026 FIRMA SP. Z O.O.";"eKonto 1111 ... 1234";"Wpływy";5 000,00 PLN;1 247,05 PLN;
2026-11-26;"ORLEN STACJA NR 123 KRAKOW";"eKonto 1111 ... 1234";"Paliwo";-250,00 PLN;-3 752,95 PLN;
`;

const PKO = `"Data operacji","Data waluty","Typ transakcji","Kwota","Waluta","Saldo po transakcji","Opis transakcji","","",""
"2026-11-28","2026-11-28","Płatność kartą","-45.20","PLN","+1234.56","Tytuł: 000498849 74230786332","Lokalizacja: Adres: LIDL WARSZAWSKA Miasto: KRAKOW Kraj: POLSKA","Data wykonania operacji: 2026-11-27","Oryginalna kwota operacji: 45.20 PLN"
"2026-11-27","2026-11-27","Przelew na konto","+100.00","PLN","+1279.76","Rachunek nadawcy: 11 2222 3333","Nazwa nadawcy: ANNA NOWAK","Tytuł: zwrot za kino",""
`;

const ING = `"Lista transakcji"
"Dokument nr 0123456"
"Data transakcji";"Data księgowania";"Dane kontrahenta";"Tytuł";"Nr rachunku";"Nazwa banku";"Szczegóły";"Nr transakcji";"Kwota transakcji (waluta rachunku)";"Waluta";"Kwota blokady/zwolnienie blokady";"Waluta";"Kwota płatności w walucie";"Waluta";"Konto";"Saldo po transakcji";"Waluta";;;
2026-11-28;2026-11-29;" NETFLIX.COM  AMSTERDAM NLD";"Płatność kartą 27.11.2026 Nr karty 4246xx1234";;;"";"202611280001";-43,00;PLN;;;;;"Konto Direct";"2 000,00";PLN;;;
2026-11-27;;" BIEDRONKA 1234 KRAKOW";"Płatność kartą 27.11.2026 Nr karty 4246xx1234";;;"";"202611270002";;;-87,31;PLN;;;"Konto Direct";;;;;
`;

const REVOLUT = `Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance
CARD_PAYMENT,Current,2026-11-28 14:22:10,2026-11-29 09:00:00,Bolt,-23.50,0.00,EUR,COMPLETED,100.00
CARD_PAYMENT,Current,2026-11-28 10:00:00,,Spotify,-19.99,0.00,EUR,REVERTED,
TOPUP,Current,2026-11-27 09:00:00,2026-11-27 09:00:01,Payment from Arthur,200.00,0.00,EUR,COMPLETED,123.50
`;

test('суммы и даты в форматах польских банков', () => {
  assert.equal(parseAmountStr('-1 234,56 PLN'), -1234.56);
  assert.equal(parseAmountStr('1,234.56'), 1234.56);
  assert.equal(parseAmountStr('+45,00'), 45);
  assert.equal(parseAmountStr('(12.50)'), -12.5);
  assert.ok(Number.isNaN(parseAmountStr('Lidl')));
  assert.equal(parseDateStr('28.11.2026'), '2026-11-28');
  assert.equal(parseDateStr('2026-11-28 14:22:10'), '2026-11-28');
  assert.equal(parseDateStr('nie data'), null);
});

test('mBank: заголовок после шапки, суммы «-12,49 PLN», кодировка Windows-1250', () => {
  const bytes = new Uint8Array([...MBANK].map((c) => ({ 'ż': 0xbf, 'Ż': 0xaf, 'ł': 0xb3, 'ś': 0x9c, 'ć': 0xe6, 'ą': 0xb9, 'ę': 0xea, 'ó': 0xf3 }[c] ?? c.charCodeAt(0))));
  const text = decodeBytes(bytes);
  assert.ok(text.includes('Żywność'), 'Windows-1250 распознана');
  const s = parseStatement(text);
  assert.equal(s.rows.length, 3);
  assert.deepEqual(s.rows.map((r) => r.amount), [-12.49, 5000, -250]);
  assert.equal(s.rows[0].date, '2026-11-28');
  assert.match(s.rows[0].desc, /^Zabka/);
});

test('PKO: описание в колонках без заголовка — берём магазин из «Adres»', () => {
  const s = parseStatement(PKO);
  assert.equal(s.rows.length, 2);
  assert.equal(s.rows[0].amount, -45.2);
  assert.match(s.rows[0].desc, /Lidl Warszawska/i);
  assert.equal(s.rows[1].amount, 100);
});

test('ING: сумма в «Kwota transakcji» или в блокировке (расход/приход раздельно не нужен)', () => {
  const s = parseStatement(ING);
  assert.equal(s.rows[0].amount, -43);
  assert.match(s.rows[0].desc, /Netflix/i);
  assert.equal(s.rows[0].currency, 'PLN');
});

test('Revolut: валюта, отменённые операции пропускаются', () => {
  const s = parseStatement(REVOLUT);
  assert.equal(s.rows.length, 2);
  assert.equal(s.rows[0].currency, 'EUR');
  assert.equal(s.rows[0].desc, 'Bolt');
  assert.equal(s.rows[1].amount, 200);
});

test('описание: без номеров карт, дат и юридических форм', () => {
  assert.equal(cleanDesc('LIDL SP. Z O.O. SP. K. WARSZAWA · Płatność kartą 27.11.2026 Nr karty 4246xx1234'), 'Lidl Warszawa');
});

test('дубли: та же сумма ±2 дня', () => {
  const existing = [{ type: 'expense', amount: 45.2, date: '2026-11-27' }];
  assert.ok(findDuplicate({ date: '2026-11-28', amount: -45.2 }, existing));
  assert.equal(findDuplicate({ date: '2026-12-05', amount: -45.2 }, existing), null);
  assert.equal(findDuplicate({ date: '2026-11-28', amount: 45.2 }, existing), null, 'доход — не дубль расхода');
});

test('категории: словарь магазинов и учёба на своих операциях', () => {
  assert.equal(ruleCategory('ZABKA Z1234 K.1 WARSZAWA'), 'Продукты');
  assert.equal(ruleCategory('Uber Eats Poland'), 'Кафе и рестораны');
  assert.equal(ruleCategory('UBER *TRIP'), 'Транспорт');
  assert.equal(ruleCategory('PlayStation Store'), 'Развлечения');
  assert.equal(ruleCategory('Play abonament'), 'Связь и интернет');
  assert.equal(ruleCategory('аптека на углу'), 'Здоровье');
  assert.equal(ruleCategory('WYNAGRODZENIE ZA 11/2026', 'income'), 'Зарплата');
  const cats = [{ id: 'food', name: 'Продукты', type: 'expense' }, { id: 'home', name: 'Дом и быт', type: 'expense' }];
  assert.deepEqual(guessCategory('BIEDRONKA 123', 'expense', cats), { id: 'food', how: 'rule' });
  // однажды записали Rossmann как «Продукты» — дальше так и предлагаем
  const learned = learnFrom([{ type: 'expense', note: 'Rossmann', categoryId: 'food', date: '2026-11-01' }]);
  assert.deepEqual(guessCategory('ROSSMANN 123 KRAKOW', 'expense', cats, learned), { id: 'food', how: 'learned' });
  assert.deepEqual(merchantKeys('Płatność kartą ZABKA Z1234'), ['zabka', 'zabka']);
});

test('голос: сумма словами и цифрами, копейки, доход', () => {
  assert.deepEqual(parseVoice('Лидл восемьдесят шесть сорок'), { amount: 86.4, type: 'expense', note: 'Лидл' });
  assert.deepEqual(parseVoice('кофе 15 злотых'), { amount: 15, type: 'expense', note: 'Кофе' });
  assert.deepEqual(parseVoice('заправка 250zł'), { amount: 250, type: 'expense', note: 'Заправка' });
  assert.equal(parseVoice('тысяча двести на ремонт машины').amount, 1200);
  assert.equal(parseVoice('тысяча двести на ремонт машины').note, 'Ремонт машины');
  assert.equal(parseVoice('две тысячи пятьсот').amount, 2500);
  assert.equal(parseVoice('двенадцать пятьдесят булочки').amount, 12.5);
  assert.equal(parseVoice('86 40 Biedronka').amount, 86.4);
  assert.equal(parseVoice('сорок пять злотых тридцать грошей такси').amount, 45.3);
  assert.equal(parseVoice('полторы тысячи за курсы').amount, 1500);
  assert.deepEqual(parseVoice('зарплата 4 820'), { amount: 4820, type: 'income', note: 'Зарплата' });
  assert.equal(parseVoice('просто слова').amount, null);
});
