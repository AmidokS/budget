// Лёгкие SVG-графики без внешних библиотек.
// Все графики «живые»: коснитесь (или наведите мышь) — покажется сумма в этом месте.

import { esc, money, shortDate, monthGen } from './utils.js';

const data = (x) => esc(JSON.stringify(x));

/** Кольцевая диаграмма. segments: [{ value, color, label }] */
export function donut(segments, { size = 180, stroke = 22, center = '' } = {}) {
  const total = segments.reduce((s, x) => s + x.value, 0);
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const gap = segments.length > 1 ? 2.5 : 0;
  let offset = 0;
  const arcs = total > 0 ? segments.map((s, i) => {
    const len = (s.value / total) * c;
    const dash = Math.max(0, len - gap);
    const el = `<circle class="arc" data-i="${i}" r="${r}" cx="${size / 2}" cy="${size / 2}" fill="none" stroke="${s.color}" stroke-width="${stroke}"
      stroke-dasharray="${dash} ${c - dash}" stroke-dashoffset="${-offset}" stroke-linecap="butt"><title>${esc(s.label)}: ${money(s.value)}</title></circle>`;
    offset += len;
    return el;
  }).join('') : '';
  const segs = segments.map((s) => ({ l: s.label, v: s.value, p: total > 0 ? Math.round((s.value / total) * 100) : 0 }));
  return `<div class="donut chart-i" data-kind="donut" data-segs="${data(segs)}" style="width:${size}px;height:${size}px">
    <svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" style="transform:rotate(-90deg)">
      <circle r="${r}" cx="${size / 2}" cy="${size / 2}" fill="none" stroke="var(--track)" stroke-width="${stroke}"/>
      ${arcs}
    </svg>
    <div class="donut-center">${center}</div>
  </div>`;
}

/** Сгруппированные столбики: data [{ label, values: [n, n] }], series [{ color, name }] */
export function bars(data_, series, { height = 160, active = -1 } = {}) {
  const max = Math.max(1, ...data_.flatMap((d) => d.values));
  const W = 100 / data_.length;
  const n = series.length;
  const bw = Math.min(14, (W * 0.7) / n);
  const cols = data_.map((d, i) => {
    const x0 = i * W + (W - bw * n - (n - 1) * 1.2) / 2;
    const rects = d.values.map((v, j) => {
      const h = Math.max(v > 0 ? 1.5 : 0, (v / max) * (height - 26));
      return `<rect class="bv" data-c="${i}" style="--i:${i * n + j}" x="${x0 + j * (bw + 1.2)}%" y="${height - 20 - h}" width="${bw}%" height="${h}" rx="4" fill="${series[j].color}" opacity="${active === -1 || active === i ? 1 : 0.45}"><title>${esc(d.label)} · ${esc(series[j].name)}: ${money(v)}</title></rect>`;
    }).join('');
    return `${rects}<text x="${i * W + W / 2}%" y="${height - 4}" text-anchor="middle" class="axis${active === i ? ' on' : ''}">${esc(d.label)}</text>`;
  }).join('');
  const tips = data_.map((d) => `${d.label}: ${d.values.map((v, j) => `${series[j].name.toLowerCase()} ${money(v, { compact: true })}`).join(' · ')}`);
  return `<svg class="bars chart-i" data-kind="cols" data-tips="${data(tips)}" data-no-swipe width="100%" height="${height}" role="img">${cols}</svg>`;
}

/** Столбики по дням месяца. mk — месяц («2026-12»), чтобы подписать день при касании. */
export function dayBars(values, { height = 110, color = 'var(--expense)', todayIndex = -1, mk = '' } = {}) {
  const max = Math.max(1, ...values);
  const W = 100 / values.length;
  const rects = values.map((v, i) => {
    const h = Math.max(v > 0 ? 2 : 0, (v / max) * (height - 22));
    return `<rect class="bv" data-c="${i}" style="--i:${i}" x="${i * W + W * 0.15}%" y="${height - 18 - h}" width="${W * 0.7}%" height="${h}" rx="2" fill="${color}" opacity="${i === todayIndex ? 1 : 0.75}"><title>${i + 1}: ${money(v)}</title></rect>`;
  }).join('');
  const labels = [1, 10, 20, values.length].map((d) => `<text x="${(d - 0.5) * W}%" y="${height - 3}" text-anchor="middle" class="axis">${d}</text>`).join('');
  const month = mk ? ` ${monthGen(Number(mk.slice(5, 7)) - 1)}` : '-е';
  const tips = values.map((v, i) => `${i + 1}${month}: ${v ? money(v, { compact: true }) : 'без трат'}`);
  return `<svg class="bars chart-i" data-kind="cols" data-tips="${data(tips)}" data-no-swipe width="100%" height="${height}">${rects}${labels}</svg>`;
}

export function progress(value, max, { color = '', warnAt = 0.8 } = {}) {
  const p = max > 0 ? value / max : 0;
  const cls = p >= 1 ? 'over' : p >= warnAt ? 'warn' : '';
  return `<div class="progress ${cls}"><span style="width:${Math.min(100, p * 100)}%;${cls || !color ? '' : `background:${color}`}"></span></div>`;
}

/** Линия с заливкой (прогноз денег). points: [{ date, value }]. Ниже нуля — красным. */
let chartN = 0;
/** label(point) — подпись под осью (по умолчанию «д.мм»), tip(point) — подпись при касании (по умолчанию «5 декабря»). */
export function lineChart(points, { height = 150, marks = [], label = null, tip = null, color = 'var(--accent)' } = {}) {
  if (!points.length) return '';
  const id = `lc${++chartN}`; // у каждого графика свои id, иначе два графика на экране путают заливку и обрезку
  const W = 320, H = height, pad = 6;
  const vals = points.map((p) => p.value);
  const max = Math.max(0, ...vals), min = Math.min(0, ...vals);
  const span = max - min || 1;
  const x = (i) => pad + (i / Math.max(1, points.length - 1)) * (W - pad * 2);
  const y = (v) => pad + (1 - (v - min) / span) * (H - pad * 2 - 14);
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join('');
  const area = `${line}L${x(points.length - 1).toFixed(1)},${y(min).toFixed(1)}L${x(0).toFixed(1)},${y(min).toFixed(1)}Z`;
  const zero = min < 0 ? `<line x1="${pad}" x2="${W - pad}" y1="${y(0)}" y2="${y(0)}" stroke="var(--expense)" stroke-dasharray="4 4" stroke-width="1" opacity=".7"/>` : '';
  const neg = min < 0 ? `<clipPath id="${id}Neg"><rect x="0" y="${y(0)}" width="${W}" height="${H}"/></clipPath><path d="${line}" fill="none" stroke="var(--expense)" stroke-width="2.5" clip-path="url(#${id}Neg)"/>` : '';
  const ms = marks.map((m) => {
    const i = points.findIndex((p) => p.date === m.date);
    if (i < 0) return '';
    return `<circle cx="${x(i)}" cy="${y(points[i].value)}" r="4" fill="${m.color || 'var(--warn)'}" stroke="var(--card)" stroke-width="2"/>`;
  }).join('');
  const labels = [0, Math.round((points.length - 1) / 2), points.length - 1].map((i) => {
    const d = points[i].date;
    const text = label ? label(points[i]) : `${Number(d.slice(8))}.${d.slice(5, 7)}`;
    return `<text x="${x(i)}" y="${H - 1}" text-anchor="${i === 0 ? 'start' : i === points.length - 1 ? 'end' : 'middle'}" class="axis">${esc(text)}</text>`;
  }).join('');
  const tips = points.map((p) => `${tip ? tip(p) : shortDate(p.date)}: ${money(p.value, { compact: true })}`);
  const ys = points.map((p) => +y(p.value).toFixed(1));
  return `<svg class="line-chart chart-i" data-kind="line" data-tips="${data(tips)}" data-ys="${data(ys)}" data-w="${W}" data-h="${H}" data-pad="${pad}" data-no-swipe viewBox="0 0 ${W} ${H}" width="100%" role="img">
    <defs><linearGradient id="${id}Fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".35"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>
    <path d="${area}" fill="url(#${id}Fill)"/>${zero}
    <path d="${line}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linejoin="round"/>${neg}${ms}${labels}
    <line class="lc-cur" x1="0" x2="0" y1="${pad}" y2="${H - 14}" visibility="hidden"/><circle class="lc-dot" r="4.5" cx="0" cy="0" visibility="hidden"/>
  </svg>`;
}

// ---------- Касание графика: подсказка с суммой ----------

let tipEl = null, hideTimer = null, active = null, tipScrollY = 0;
const parse = (el, key) => { try { return JSON.parse(el.dataset[key] || '[]'); } catch { return []; } };

function showTip(text, cx, cy) {
  if (!tipEl) { tipEl = document.createElement('div'); tipEl.className = 'chart-tip'; document.body.append(tipEl); }
  clearTimeout(hideTimer);
  tipEl.textContent = text;
  const half = Math.min(140, tipEl.offsetWidth / 2 + 8);
  tipEl.style.left = `${Math.max(half, Math.min(innerWidth - half, cx))}px`;
  tipEl.style.top = `${Math.max(48, cy)}px`;
  tipEl.classList.add('on');
  tipScrollY = scrollY;
}

function clearCharts() {
  tipEl?.classList.remove('on');
  document.querySelectorAll('.chart-i.inspect').forEach((el) => {
    el.classList.remove('inspect');
    el.querySelectorAll('.hl').forEach((x) => x.classList.remove('hl'));
    el.querySelectorAll('.lc-cur, .lc-dot').forEach((x) => x.setAttribute('visibility', 'hidden'));
    if (el.dataset.kind === 'donut' && el._center != null) el.querySelector('.donut-center').innerHTML = el._center;
  });
}

/** Показать значение под пальцем. Для столбиков и линии — по ближайшему столбцу/точке, не нужно попадать в тонкий столбик. */
function inspect(el, e) {
  const kind = el.dataset.kind;
  if (kind === 'donut') {
    const arc = e.target.closest?.('circle.arc');
    if (!arc) { clearCharts(); return; }
    const s = parse(el, 'segs')[Number(arc.dataset.i)];
    if (!s) return;
    if (el._center == null) el._center = el.querySelector('.donut-center').innerHTML;
    el.classList.add('inspect');
    el.querySelectorAll('circle.arc').forEach((c) => c.classList.toggle('hl', c === arc));
    el.querySelector('.donut-center').innerHTML = `<span class="small muted">${esc(s.l)}</span><b>${money(s.v, { compact: true })}</b><span class="small muted">${s.p}% всего</span>`;
    return;
  }
  const tips = parse(el, 'tips');
  const n = tips.length;
  if (!n) return;
  const r = el.getBoundingClientRect();
  const ratio = Math.max(0, Math.min(0.9999, (e.clientX - r.left) / r.width));
  el.classList.add('inspect');
  if (kind === 'line') {
    const W = Number(el.dataset.w), H = Number(el.dataset.h), pad = Number(el.dataset.pad);
    const i = Math.max(0, Math.min(n - 1, Math.round(((ratio * W - pad) / (W - pad * 2)) * (n - 1))));
    const vx = pad + (i / Math.max(1, n - 1)) * (W - pad * 2);
    const vy = parse(el, 'ys')[i];
    const cur = el.querySelector('.lc-cur'), dot = el.querySelector('.lc-dot');
    cur.setAttribute('x1', vx); cur.setAttribute('x2', vx); cur.setAttribute('visibility', 'visible');
    dot.setAttribute('cx', vx); dot.setAttribute('cy', vy); dot.setAttribute('visibility', 'visible');
    showTip(tips[i], r.left + (vx / W) * r.width, r.top + (vy / H) * r.height - 10);
    return;
  }
  const i = Math.floor(ratio * n);
  el.querySelectorAll('.bv').forEach((b) => b.classList.toggle('hl', Number(b.dataset.c) === i));
  showTip(tips[i], r.left + ((i + 0.5) / n) * r.width, r.top - 2);
}

if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', (e) => {
    const el = e.target.closest?.('.chart-i');
    if (!el) { clearCharts(); return; }
    if (active !== el) clearCharts();
    active = el;
    inspect(el, e);
  });
  document.addEventListener('pointermove', (e) => {
    if (active && e.pointerType !== 'mouse') { inspect(active, e); return; }
    // мышь: подсказка при наведении
    if (e.pointerType === 'mouse') {
      const el = e.target.closest?.('.chart-i');
      if (el) { if (active !== el) clearCharts(); active = el; inspect(el, e); } else if (active) { active = null; clearCharts(); }
    }
  }, { passive: true });
  const release = (e) => {
    if (!active || e.pointerType === 'mouse') return;
    // палец убрали — подсказка ещё немного видна, потом гаснет
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => { active = null; clearCharts(); }, 2500);
  };
  document.addEventListener('pointerup', release);
  document.addEventListener('pointercancel', release);
  // прокрутили страницу заметно — подсказка уже не над своим столбиком, убираем (мелкое дрожание пальца не считается)
  addEventListener('scroll', (e) => {
    if (!tipEl?.classList.contains('on')) return;
    if (e.target === document && Math.abs(scrollY - tipScrollY) < 24) return;
    active = null; clearCharts();
  }, { passive: true, capture: true });
}
