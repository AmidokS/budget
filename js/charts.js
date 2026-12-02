// Лёгкие SVG-графики без внешних библиотек.

import { esc, money } from './utils.js';

/** Кольцевая диаграмма. segments: [{ value, color, label }] */
export function donut(segments, { size = 180, stroke = 22, center = '' } = {}) {
  const total = segments.reduce((s, x) => s + x.value, 0);
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const gap = segments.length > 1 ? 2.5 : 0;
  let offset = 0;
  const arcs = total > 0 ? segments.map((s) => {
    const len = (s.value / total) * c;
    const dash = Math.max(0, len - gap);
    const el = `<circle class="arc" r="${r}" cx="${size / 2}" cy="${size / 2}" fill="none" stroke="${s.color}" stroke-width="${stroke}"
      stroke-dasharray="${dash} ${c - dash}" stroke-dashoffset="${-offset}" stroke-linecap="butt"><title>${esc(s.label)}: ${money(s.value)}</title></circle>`;
    offset += len;
    return el;
  }).join('') : '';
  return `<div class="donut" style="width:${size}px;height:${size}px">
    <svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" style="transform:rotate(-90deg)">
      <circle r="${r}" cx="${size / 2}" cy="${size / 2}" fill="none" stroke="var(--track)" stroke-width="${stroke}"/>
      ${arcs}
    </svg>
    <div class="donut-center">${center}</div>
  </div>`;
}

/** Сгруппированные столбики: data [{ label, values: [n, n] }], series [{ color, name }] */
export function bars(data, series, { height = 160, active = -1 } = {}) {
  const max = Math.max(1, ...data.flatMap((d) => d.values));
  const W = 100 / data.length;
  const n = series.length;
  const bw = Math.min(14, (W * 0.7) / n);
  const cols = data.map((d, i) => {
    const x0 = i * W + (W - bw * n - (n - 1) * 1.2) / 2;
    const rects = d.values.map((v, j) => {
      const h = Math.max(v > 0 ? 1.5 : 0, (v / max) * (height - 26));
      return `<rect class="bv" style="--i:${i * n + j}" x="${x0 + j * (bw + 1.2)}%" y="${height - 20 - h}" width="${bw}%" height="${h}" rx="4" fill="${series[j].color}" opacity="${active === -1 || active === i ? 1 : 0.45}"><title>${esc(d.label)} · ${esc(series[j].name)}: ${money(v)}</title></rect>`;
    }).join('');
    return `${rects}<text x="${i * W + W / 2}%" y="${height - 4}" text-anchor="middle" class="axis${active === i ? ' on' : ''}">${esc(d.label)}</text>`;
  }).join('');
  return `<svg class="bars" width="100%" height="${height}" role="img">${cols}</svg>`;
}

/** Столбики по дням месяца */
export function dayBars(values, { height = 110, color = 'var(--expense)', todayIndex = -1 } = {}) {
  const max = Math.max(1, ...values);
  const W = 100 / values.length;
  const rects = values.map((v, i) => {
    const h = Math.max(v > 0 ? 2 : 0, (v / max) * (height - 22));
    return `<rect class="bv" style="--i:${i}" x="${i * W + W * 0.15}%" y="${height - 18 - h}" width="${W * 0.7}%" height="${h}" rx="2" fill="${color}" opacity="${i === todayIndex ? 1 : 0.75}"><title>${i + 1}: ${money(v)}</title></rect>`;
  }).join('');
  const labels = [1, 10, 20, values.length].map((d) => `<text x="${(d - 0.5) * W}%" y="${height - 3}" text-anchor="middle" class="axis">${d}</text>`).join('');
  return `<svg class="bars" width="100%" height="${height}">${rects}${labels}</svg>`;
}

export function progress(value, max, { color = '', warnAt = 0.8 } = {}) {
  const p = max > 0 ? value / max : 0;
  const cls = p >= 1 ? 'over' : p >= warnAt ? 'warn' : '';
  return `<div class="progress ${cls}"><span style="width:${Math.min(100, p * 100)}%;${cls || !color ? '' : `background:${color}`}"></span></div>`;
}

/** Линия с заливкой (прогноз денег). points: [{ date, value }]. Ниже нуля — красным. */
let chartN = 0;
/** label(point) — подпись под осью (по умолчанию «д.мм» из point.date). */
export function lineChart(points, { height = 150, marks = [], label = null, color = 'var(--accent)' } = {}) {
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
  return `<svg class="line-chart" viewBox="0 0 ${W} ${H}" width="100%" role="img">
    <defs><linearGradient id="${id}Fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".35"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>
    <path d="${area}" fill="url(#${id}Fill)"/>${zero}
    <path d="${line}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linejoin="round"/>${neg}${ms}${labels}
  </svg>`;
}
