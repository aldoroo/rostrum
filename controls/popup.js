/* Список біля елемента керування, вибір select, лічильники пейджера, меню
   Відкритим буває лише один, він стоїть під елементом або поверх нього, догори, коли знизу мало місця
   Натиск поза списком, Escape чи Tab його закривають, стрілки ходять рядками */
import {reducedMotion, targetOf} from '../lib/util.js';

// відступ від краю вікна і найменша висота, до якої список стискається, коли місця мало
const EDGE = 8;
const LEAST_HEIGHT = 80;
// рядки виходять з елемента за цей час, кожен трохи пізніше
const UNFOLD_MS = 150;
const UNFOLD_STEP_MS = 14;
const UNFOLD_ROWS = 12;
const ROWS = 'button:not([disabled]):not([hidden])';

/** @typedef {{anchor: HTMLElement, box: HTMLElement, open: boolean, close: (how?: string) => void, place: () => void}} Popup */

/** @type {Popup | null} */
let current = null;

export function closePopup() {
  if (current) current.close('other');
}

/** @param {Element} anchor */
export const popupOpenAt = anchor => !!current && current.anchor === anchor;

function unfoldRows(box, rows) {
  if (reducedMotion() || document.documentElement.hasAttribute('data-rostrum-calm')) return;
  const away = box.hasAttribute('data-above') ? 5 : -5;
  rows.slice(0, UNFOLD_ROWS).forEach((row, i) => row.animate([{opacity: 0, translate: `0 ${away}px`}, {opacity: 1, translate: '0 0'}],
    {duration: UNFOLD_MS, delay: i * UNFOLD_STEP_MS, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards'}));
}

/**
 * @param {HTMLElement} anchor елемент, біля якого стоїть список
 * @param {HTMLElement} box список, його вигляд і вміст дає модуль
 * @param {{at?: 'below' | 'over', gap?: number, follow?: boolean, onScroll?: 'place' | 'close', wrap?: boolean,
 *   unfold?: () => Element[], keys?: (e: KeyboardEvent) => boolean, placed?: () => void, refocus?: () => void, closed?: (how: string) => void}} [options]
 *   at: 'over' кладе список на місце елемента, follow: false лишає йому власний масштаб і ширину,
 *   onScroll: 'close' закриває його, коли рухається камера, keys бере клавіші першим і каже, чи взяв
 * @returns {Popup}
 */
export function openPopup(anchor, box, options = {}) {
  const {at = 'below', gap = 2, follow = true, onScroll = 'place', wrap = false} = options, over = at === 'over';
  if (current) current.close('other');
  if (!box.isConnected) document.body.append(box);
  box.hidden = false;
  anchor.setAttribute('aria-expanded', 'true');
  const stop = new AbortController(), {signal} = stop;

  const place = () => {
    if (options.placed) options.placed();
    const near = anchor.getBoundingClientRect(), scale = follow && anchor.offsetWidth ? near.width / anchor.offsetWidth || 1 : 1;
    box.style.transform = Math.abs(scale - 1) > 0.001 ? `scale(${scale.toFixed(4)})` : '';
    if (follow) box.style.minWidth = `${anchor.offsetWidth}px`;
    box.style.maxHeight = '';
    const from = over ? near.top : near.bottom + gap, until = over ? near.bottom : near.top - gap;
    const below = innerHeight - from - EDGE, above = until - EDGE, down = below >= box.offsetHeight * scale || below >= above;
    box.toggleAttribute('data-above', !down);
    box.style.maxHeight = `${Math.max(LEAST_HEIGHT, (down ? below : above) / scale)}px`;
    // список, ширший за елемент, росте в той бік, де є місце
    const wide = box.offsetWidth * scale, right = document.documentElement.clientWidth - EDGE;
    const left = near.left + wide <= right ? near.left : near.right - wide;
    box.style.left = `${Math.round(Math.max(EDGE, Math.min(left, right - wide)))}px`;
    box.style.top = `${Math.round(down ? from : until - box.offsetHeight * scale)}px`;
  };

  /** @type {Popup} */
  const popup = {anchor, box, open: true, place, close: (how = 'closed') => {
    if (!popup.open) return;
    popup.open = false;
    if (current === popup) current = null;
    stop.abort();
    const inside = box.contains(document.activeElement);
    box.hidden = true;
    anchor.setAttribute('aria-expanded', 'false');
    // модуль спершу вертає свій елемент таким, яким він був, прихований елемент фокуса не бере
    if (options.closed) options.closed(how);
    // фокус, що лишився в закритому списку, вертається елементу, натиск поза списком віддає його туди, куди натиснули
    if (inside && how !== 'outside') {
      if (options.refocus) options.refocus();
      else anchor.focus({preventScroll: true});
    }
  }};
  current = popup;

  const rows = () => /** @type {HTMLElement[]} */ ([...box.querySelectorAll(ROWS)]).filter(row => row.offsetParent !== null);
  document.addEventListener('pointerdown', e => {
    const target = /** @type {Node} */ (e.composedPath ? e.composedPath()[0] : targetOf(e));
    if (!box.contains(target) && !anchor.contains(target)) popup.close('outside');
  }, {capture: true, signal});
  document.addEventListener('keydown', e => {
    if (!box.contains(document.activeElement)) return;
    if (options.keys && options.keys(e)) return;
    const list = rows(), now = list.indexOf(/** @type {HTMLElement} */ (document.activeElement)), last = list.length - 1;
    const to = {ArrowDown: now < last ? now + 1 : wrap ? 0 : last, ArrowUp: now > 0 ? now - 1 : wrap ? last : 0, Home: 0, End: last}[e.key];
    if (e.key === 'Escape' || e.key === 'Tab') {
      if (e.key === 'Escape') e.preventDefault();
      popup.close(e.key === 'Escape' ? 'escape' : 'tab');
    } else if (to !== undefined && list.length) {
      e.preventDefault();
      list[to].focus({preventScroll: true});
    } else return;
    e.stopPropagation();
  }, {capture: true, signal});
  // рух камери приходить подією scroll документа, прокрутка поля під списком приходить подією самого поля
  window.addEventListener('scroll', e => {
    if (onScroll === 'place') place();
    else if (e.target === document || e.target === window) popup.close('scroll');
  }, {capture: true, passive: true, signal});
  window.addEventListener('resize', place, {signal});

  place();
  if (options.unfold) unfoldRows(box, options.unfold());
  return popup;
}
