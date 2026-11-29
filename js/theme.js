// Оформление: все цвета считаются из одного оттенка (--h) и насыщенности (--k), как в Material 3.

import * as store from './store.js';

export const PALETTES = [
  { name: 'Фиолетовый', h: 265, k: 1 },
  { name: 'Синий', h: 214, k: 1 },
  { name: 'Бирюзовый', h: 178, k: 1 },
  { name: 'Зелёный', h: 151, k: 1 },
  { name: 'Розовый', h: 330, k: 1 },
  { name: 'Красный', h: 356, k: 1 },
  { name: 'Оранжевый', h: 24, k: 1 },
  { name: 'Графит', h: 220, k: 0.12 },
];

export const paletteIndex = () => {
  const i = Number(store.getLocal('palette'));
  return Number.isInteger(i) && PALETTES[i] ? i : 0;
};

/** Цвет кружка в выборе оформления. */
export const swatch = (p) => `hsl(${p.h} ${Math.round(62 * p.k)}% 42%)`;

function hslHex(h, s, l) {
  s /= 100; l /= 100;
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const to = (x) => Math.round(x * 255).toString(16).padStart(2, '0');
  return `#${to(f(0))}${to(f(8))}${to(f(4))}`;
}

const darkMq = matchMedia('(prefers-color-scheme: dark)');

export function applyTheme() {
  const p = PALETTES[paletteIndex()];
  const t = store.getLocal('theme') || 'auto';
  const dark = t === 'dark' || (t === 'auto' && darkMq.matches);
  const root = document.documentElement;
  root.style.setProperty('--h', p.h);
  root.style.setProperty('--k', p.k);
  root.dataset.theme = dark ? 'dark' : 'light';
  const bg = dark ? hslHex(p.h, 12 * p.k, 7) : hslHex(p.h, 25 * p.k, 97.5);
  document.querySelector('meta[name=theme-color]').content = bg;
}

darkMq.addEventListener('change', applyTheme);
