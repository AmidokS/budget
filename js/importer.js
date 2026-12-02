// Импорт выписки из банка (CSV): mBank, PKO, ING, Santander, Pekao, Revolut и другие.
// Сам находит строку заголовков, колонки с датой, суммой и описанием; кодировку (UTF-8 или Windows-1250)
// и разделитель. Без обращений к хранилищу — проверяется тестами; окно импорта — в import-view.js.

/** Байты файла → текст. Польские банки часто отдают Windows-1250. */
export function decodeBytes(buf) {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { text = new TextDecoder('windows-1250').decode(bytes); }
  return text.replace(/^﻿/, '');
}

/** Разделитель: тот, что встречается одинаково часто в большинстве строк. */
export function detectDelimiter(text) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim()).slice(0, 40);
  let best = ',', bestScore = -1;
  for (const d of [';', ',', '\t', '|']) {
    const counts = lines.map((l) => splitLine(l, d).length).filter((n) => n > 2);
    if (!counts.length) continue;
    const freq = new Map();
    for (const n of counts) freq.set(n, (freq.get(n) || 0) + 1);
    const [n, times] = [...freq.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0];
    const score = times * 10 + n;
    if (score > bestScore) { best = d; bestScore = score; }
  }
  return best;
}

function splitLine(line, d) { return parseCSV(line, d)[0] || []; }

/** CSV → строки (кавычки, "" внутри кавычек, переносы строк в кавычках). */
export function parseCSV(text, d = ',') {
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c;
    } else if (c === '"' && cell.trim() === '') { q = true; cell = ''; }
    else if (c === d) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.map((r) => r.map((x) => x.trim())).filter((r) => r.some((x) => x));
}

/** «12.03.2026», «2026-03-12 14:22», «12/03/2026» → «2026-03-12». */
export function parseDateStr(s) {
  const v = String(s || '').trim();
  let m = /^(\d{4})[-./](\d{1,2})[-./](\d{1,2})/.exec(v);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})[-./](\d{1,2})[-./](\d{4})/.exec(v);
  if (m) return iso(+m[3], +m[2], +m[1]);
  return null;
}
function iso(y, mo, d) {
  if (!(y > 1990 && y < 2100 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31)) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** «-1 234,56 PLN», «1,234.56», «(12.50)», «+45,00» → число (NaN, если это не сумма). */
export function parseAmountStr(s) {
  let v = String(s || '').replace(/[\s  ']/g, '').replace(/[A-Za-zł€$₴zł]+$/i, '').replace(/^[A-Za-zł€$₴]+/i, '');
  let neg = false;
  if (/^\(.*\)$/.test(v)) { neg = true; v = v.slice(1, -1); }
  v = v.replace(/^[−–]/, '-');
  if (!/^[+-]?[\d.,]+$/.test(v) || !/\d/.test(v)) return NaN;
  const lastComma = v.lastIndexOf(','), lastDot = v.lastIndexOf('.');
  if (lastComma > lastDot) v = v.replace(/\./g, '').replace(',', '.');      // 1.234,56
  else if (lastDot > lastComma && lastComma >= 0) v = v.replace(/,/g, '');  // 1,234.56
  const n = parseFloat(v);
  return Number.isFinite(n) ? Math.round((neg ? -n : n) * 100) / 100 : NaN;
}

const H = {
  date: /^#?(data( operacji| transakcji| ksi[eę]gowania| waluty)?|date|started date|completed date|transaction date|дата( операции)?)$/i,
  datePrefer: /operacji|transakcji|started|transaction|операции/i,
  amount: /^#?(kwota( transakcji| operacji| w walucie rachunku)?|kwota transakcji \(waluta rachunku\)|amount|сумма|warto[sś][cć]|kwota \(pln\))$/i,
  debit: /obci[aą][zż]eni|wydatk|debit|списан|расход|wyp[lł]ywy/i,
  credit: /uznani|wp[lł]yw|credit|зачислен|приход/i,
  desc: /opis|tytu[lł]|description|nazwa|kontrahent|odbiorc|nadawc|dane|merchant|payee|details|szczeg|назначен|описан|получател|отправител|lokalizacja|miejsce/i,
  currency: /^#?(waluta|currency|валюта)$/i,
  state: /^(state|status|stan)$/i,
  type: /^(type|typ( transakcji| operacji)?)$/i,
  notDesc: /rachun|konto|account|iban|numer|saldo|balance|kategori|category/i,
};

const isDateCell = (s) => !!parseDateStr(s);
const isNumCell = (s) => Number.isFinite(parseAmountStr(s)) && /\d/.test(s);

/** Найти строку заголовков: первая строка, где есть слова «дата» и «сумма», а ниже — даты и числа. */
export function findHeader(rows) {
  for (let i = 0; i < Math.min(rows.length, 40); i++) {
    const r = rows[i];
    if (r.length < 3) continue;
    const hasDate = r.some((c) => H.date.test(c));
    const hasAmount = r.some((c) => H.amount.test(c) || H.debit.test(c) || H.credit.test(c));
    const next = rows.slice(i + 1, i + 4);
    if (hasDate && hasAmount && next.some((n) => n.some(isDateCell))) return i;
  }
  // Без заголовков: первая строка, где есть дата и число
  const first = rows.findIndex((r) => r.length >= 3 && r.some(isDateCell) && r.some((c) => isNumCell(c) && !isDateCell(c)));
  return first > 0 ? first - 1 : -1;
}

/** Колонки: дата, сумма (или «расход/приход» отдельно), описание (может быть несколько), валюта, статус. */
export function detectColumns(header, sample) {
  const idx = (re) => header.map((h, i) => (re.test(h) ? i : -1)).filter((i) => i >= 0);
  const valuesOk = (i, test) => sample.filter((r) => r[i] != null && r[i] !== '').length > 0 && sample.filter((r) => r[i]).every((r) => test(r[i]));
  const dates = idx(H.date).filter((i) => valuesOk(i, isDateCell));
  const date = dates.find((i) => H.datePrefer.test(header[i])) ?? dates[0] ?? sample[0]?.findIndex(isDateCell) ?? -1;
  const amounts = idx(H.amount).filter((i) => valuesOk(i, isNumCell));
  let amount = amounts[0] ?? -1;
  const debit = amount < 0 ? idx(H.debit).find((i) => sample.some((r) => isNumCell(r[i] || ''))) ?? -1 : -1;
  const credit = amount < 0 ? idx(H.credit).find((i) => sample.some((r) => isNumCell(r[i] || ''))) ?? -1 : -1;
  if (amount < 0 && debit < 0 && credit < 0 && sample[0]) {
    // нет понятного заголовка: первая колонка с числами со знаком
    amount = sample[0].findIndex((c, i) => i !== date && isNumCell(c) && !isDateCell(c) && /[-,.]/.test(c));
  }
  const hasText = (i) => sample.some((r) => (r[i] || '').trim() && !isNumCell(r[i]) && !isDateCell(r[i]));
  let desc = idx(H.desc).filter((i) => i !== date && i !== amount && !H.notDesc.test(header[i]) && hasText(i));
  // У PKO описание продолжается в колонках без заголовка — берём их тоже
  for (const i of [...desc]) for (let j = i + 1; j < header.length && !String(header[j] || '').trim() && hasText(j); j++) if (!desc.includes(j)) desc.push(j);
  desc.sort((a, b) => a - b);
  if (!desc.length && sample[0]) {
    // самая «текстовая» колонка
    const scores = sample[0].map((_, i) => sample.reduce((s, r) => s + (r[i] && !isNumCell(r[i]) && !isDateCell(r[i]) ? r[i].length : 0), 0));
    const best = scores.indexOf(Math.max(...scores));
    if (best >= 0 && scores[best] > 0) desc = [best];
  }
  const currency = idx(H.currency).find((i) => i > amount) ?? idx(H.currency)[0] ?? -1;
  return { date, amount, debit, credit, desc, currency, state: idx(H.state)[0] ?? -1, type: idx(H.type)[0] ?? -1 };
}

/** Один кусок описания: без номеров карт, дат, сумм, служебных слов банка и юридических форм. */
function cleanSeg(seg) {
  let v = String(seg || '').trim();
  const adr = /adres\s*:\s*(.+?)(\s+miasto\s*:|\s+kraj\s*:|$)/i.exec(v);
  if (adr) v = adr[1];
  if (/^(data|oryginalna kwota|kwota|numer|nr\b|kurs|saldo|rachunek|referenc|operacja|id\b)/i.test(v)) return '';
  v = v
    .replace(/(p[lł]atno[sś][cć]\s+kart[aąę]|zakup\s+przy\s+u[zż]yciu\s+karty|transakcja\s+kart[aąę]|p[lł]atno[sś][cć]\s+blik|p[lł]atno[sś][cć]\s+web|card\s+payment|payment\s+from|transfer\s+to|przelew\s+(na\s+telefon\s+)?(przychodz[aą]cy|wychodz[aą]cy|zewn[eę]trzny|wewn[eę]trzny)?)/gi, ' ')
    .replace(/\b\d{4,6}[*x]{2,}\d{0,4}\b/gi, ' ')
    .replace(/\b\d{2}[.\-/]\d{2}[.\-/]\d{2,4}\b/g, ' ')
    .replace(/\b\d{4}-\d{2}-\d{2}\b/g, ' ')
    .replace(/[-+]?\d+[.,]\d{2}\s*(pln|eur|usd|uah|gbp)\b/gi, ' ')
    .replace(/\b(nr\s+karty|numer\s+karty|kurs|data\s+transakcji|data\s+wykonania(\s+operacji)?|tytu[lł]|lokalizacja|miasto|kraj)\s*:?/gi, ' ')
    .replace(/\bsp\.?\s*z\s*o\.?\s*o\.?|\bsp\.?\s*k\.?(?=\s|$)|\bs\.\s?a\.(?=\s|$)|\bsp[oó][lł]ka\b/gi, ' ')
    .replace(/\b\d{6,}\b/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s,.:/-]+|[\s,.:/-]+$/g, '');
  return /\p{L}{2}/u.test(v) ? v : '';
}

/** Убрать из описания номера карт, даты, суммы и служебные слова банка — останется магазин и суть. */
export function cleanDesc(s) {
  const segs = String(s || '').split(/\s*·\s*/).map(cleanSeg).filter(Boolean);
  let v = [...new Set(segs)].join(' · ');
  if (v.length > 60) v = v.slice(0, 60).replace(/\s\S*$/, '');
  // «ZABKA Z1234 K.1» → «Zabka Z1234 K.1»
  if (v && v === v.toUpperCase() && /\p{Lu}{3}/u.test(v)) v = v.toLowerCase().replace(/(^|[\s·])(\p{L})/gu, (_, a, b) => a + b.toUpperCase());
  return v;
}

/** Разобрать выписку: строки с датой, суммой (минус — расход) и описанием. columns — свои колонки вместо найденных. */
export function parseStatement(text, columns = null) {
  const delim = detectDelimiter(text);
  const rows = parseCSV(text, delim);
  const h = findHeader(rows);
  const header = h >= 0 ? rows[h] : (rows[0] || []).map((_, i) => `Колонка ${i + 1}`);
  const body = rows.slice(h + 1).filter((r) => r.length >= 2);
  const cols = columns || detectColumns(header, body.slice(0, 15));
  const out = [];
  for (const r of body) {
    const date = parseDateStr(r[cols.date]);
    if (!date) continue;
    let amount = cols.amount >= 0 ? parseAmountStr(r[cols.amount]) : NaN;
    if (!Number.isFinite(amount)) {
      const out1 = cols.debit >= 0 ? parseAmountStr(r[cols.debit]) : NaN;
      const in1 = cols.credit >= 0 ? parseAmountStr(r[cols.credit]) : NaN;
      if (Number.isFinite(out1) && out1 !== 0) amount = -Math.abs(out1);
      else if (Number.isFinite(in1) && in1 !== 0) amount = Math.abs(in1);
    }
    if (!Number.isFinite(amount) || amount === 0) continue;
    const state = cols.state >= 0 ? String(r[cols.state] || '').toUpperCase() : '';
    if (/REVERTED|DECLINED|FAILED|ODRZUC|ANULOW|CANCEL/.test(state)) continue;
    const raw = cols.desc.map((i) => r[i]).filter(Boolean).join(' · ');
    const kind = cols.type >= 0 ? r[cols.type] || '' : '';
    out.push({
      date, amount, raw, desc: cleanDesc(raw) || cleanDesc(kind) || 'Операция по карте', kind,
      currency: cols.currency >= 0 ? String(r[cols.currency] || '').toUpperCase().slice(0, 3) : '',
    });
  }
  return { delim, header, headerRow: h, columns: cols, rows: out, total: body.length };
}

/** Похоже на уже внесённую операцию: та же сумма и тип, дата ±2 дня. */
export function findDuplicate(row, existing) {
  const type = row.amount < 0 ? 'expense' : 'income';
  const amt = Math.abs(row.amount);
  const t0 = Date.parse(row.date);
  return existing.find((t) => t.type === type && Math.abs(t.amount - amt) < 0.01 && t.date && Math.abs(Date.parse(t.date) - t0) <= 2 * 864e5) || null;
}
