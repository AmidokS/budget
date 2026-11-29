// Небольшие анимации-«награды», как в «Учёте работы»: сумма считает от нуля, столбики растут,
// галочка при добавлении, конфетти при достижении цели. Если в телефоне выключены анимации — всё без движения.

import { icon } from './ui.js';
import { money, toDisplay, currencySign } from './utils.js';

export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export const buzz = (pattern) => { try { if (window.AndroidApp?.vibrate) window.AndroidApp.vibrate(Array.isArray(pattern) ? pattern[0] : pattern); else navigator.vibrate?.(pattern); } catch { /* нет вибро */ } };

let shownKey = null;

/** Вызывается после каждой отрисовки экрана. Анимирует только при открытии экрана или смене месяца,
 *  а не при каждом обновлении данных (например, когда пришла синхронизация). */
export function afterRender(view, key) {
  const fresh = key !== shownKey;
  shownKey = key;
  view.firstElementChild?.classList.toggle('enter', fresh);
  if (!fresh || calm()) {
    view.querySelectorAll('.bar > i, .donut circle.arc').forEach((el) => { el.style.animation = 'none'; });
    return;
  }
  view.querySelectorAll('svg.bars').forEach((s) => s.classList.add('grow'));
  view.querySelectorAll('[data-count]').forEach(countUp);
}

function countUp(el) {
  const target = Number(el.dataset.count) || 0;
  const compact = !!el.dataset.compact;
  const dur = 800, t0 = performance.now();
  const step = (t) => {
    if (!el.isConnected) return;
    const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
    const v = k < 1 ? Math.round(target * e) : target;
    if (el.dataset.hero) {
      // «420 zł»: число крупно, знак валюты помельче
      const s = money(v, { compact: Math.abs(toDisplay(target)) >= 1000 });
      const sign = currencySign();
      el.innerHTML = `${s.replace(` ${sign}`, '')}<span class="cur"> ${sign}</span>`;
    } else el.textContent = money(v, { compact });
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
  setTimeout(() => { if (el.isConnected) step(t0 + dur); }, dur + 100); // если вкладка в фоне
}

/** Галочка по центру; all=true — ещё и конфетти. */
export function celebrate(all = false) {
  buzz(all ? [20, 60, 30, 60, 40] : 18);
  if (calm()) return;
  const fx = document.createElement('div');
  fx.className = 'fx';
  fx.innerHTML = `<div class="fx-check">${icon('check', 46)}</div>`;
  if (all) {
    const colors = ['var(--primary)', '#f5c542', '#ef6f6c', '#5aa9e6', '#9b7fe6', '#4cc38a'];
    for (let i = 0; i < 40; i++) {
      const c = document.createElement('i');
      c.className = 'fx-bit';
      c.style.setProperty('--x', `${Math.round((Math.random() - 0.5) * 520)}px`);
      c.style.setProperty('--y', `${Math.round(-140 - Math.random() * 300)}px`);
      c.style.setProperty('--r', `${Math.round(Math.random() * 720 - 360)}deg`);
      c.style.background = colors[i % colors.length];
      c.style.animationDelay = `${Math.round(Math.random() * 120)}ms`;
      fx.appendChild(c);
    }
  }
  document.body.appendChild(fx); // окно к этому моменту закрывается, поэтому — поверх страницы
  setTimeout(() => fx.remove(), all ? 1700 : 1000);
}

/** Иконка вкладки подпрыгивает при переходе. */
export function bounceTab(btn) {
  const ib = btn?.querySelector('.ib');
  if (!ib || calm()) return;
  ib.classList.remove('bounce'); void ib.offsetWidth; ib.classList.add('bounce');
}
