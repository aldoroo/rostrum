/* The list beside a control, for a select, the counts of a pager or a menu
   Only one is open at a time, it stands under its element or over it, and upwards when there is little room below
   A press outside, Escape or Tab closes it, the arrows walk its rows
   The wheel over an open list scrolls its rows and nothing else
   A list with data-rostrum-corners stands in four corners that spread from the element to the edges of the list
   and close back into it, so a list wider than its element narrows down to it smoothly */
import {reducedMotion, targetOf, wheelPixels} from '../lib/util.js';

// the gap to the edge of the window and the least height a list shrinks to when there is little room
const EDGE = 8;
const LEAST_HEIGHT = 80;
// the rows of a list without a frame come out of the element in this time, each a little later than the one before
const UNFOLD_MS = 150;
const UNFOLD_STEP_MS = 14;
const UNFOLD_ROWS = 12;
// a framed list opens the way it closes, only backwards: the corners spread first,
// then inside the almost open frame the rows appear from the first one, at the pace they fade at
const FRAME_MS = 190;
const CLOSE_MS = 190;
const OPEN_LEAD_MS = 100;
const FRAMED_UNFOLD_MS = 90;
// all rows are gone in FOLD_MS + FOLD_SPREAD_MS, before the blur around the list, which takes 100 ms
const FOLD_MS = 70;
const FOLD_STEP_MS = 9;
const FOLD_SPREAD_MS = 25;
// the corners set off once the rows have begun to fade, so the frame closes around text that is almost gone
const CLOSE_DELAY_MS = 45;
// a list that closes because another one opened folds twice as fast and lies under the new one, so they do not overlap
const GIVE_WAY = 0.5;
const ROWS = 'button:not([disabled]):not([hidden])';
const CORNERS = ['tl', 'tr', 'bl', 'br'];

/** @typedef {{anchor: HTMLElement, box: HTMLElement, open: boolean, close: (how?: string) => void, place: () => void}} Popup */

/** @type {Popup | null} */
let current = null;
/** @type {WeakMap<HTMLElement, () => void>} closings still playing, opening the list again cuts them short */
const closing = new WeakMap();
/** @type {Map<HTMLElement, () => void>} closings still playing that a list about to open asks to hurry,
 *  because a press on another element closes the open list before it opens its own */
const hurrying = new Map();

export function closePopup() {
  if (current) current.close('other');
}

export function closePopupIn(root) {
  if (current && (!current.anchor.isConnected || root.contains(current.anchor))) current.close('destroy');
}

export function focusPopupRow(row) {
  row.focus({preventScroll: true});
  const rows = row.closest('.rostrum-select-rows, .rostrum-menu');
  if (!rows || rows.scrollHeight <= rows.clientHeight) return;
  const top = row.offsetTop - (row.offsetParent === rows ? 0 : rows.offsetTop);
  if (top < rows.scrollTop) rows.scrollTop = Math.max(0, top - 1);
  else if (top + row.offsetHeight > rows.scrollTop + rows.clientHeight) rows.scrollTop = top + row.offsetHeight - rows.clientHeight + 1;
}

/** @param {Element} anchor */
export const popupOpenAt = anchor => !!current && current.anchor === anchor;

const still = () => reducedMotion() || document.documentElement.hasAttribute('data-rostrum-calm');

/* the rows come out from the first one; in a frame they take the same step and curve they fade with, backwards in time */
function unfoldRows(box, rows, framed = false) {
  if (still()) return;
  const away = box.hasAttribute('data-above') ? 5 : -5;
  const [lead, duration, step, easing] = framed ? [OPEN_LEAD_MS, FRAMED_UNFOLD_MS, FOLD_STEP_MS, 'cubic-bezier(.4,0,.7,1)'] : [0, UNFOLD_MS, UNFOLD_STEP_MS, 'cubic-bezier(.2,.8,.2,1)'];
  rows.slice(0, UNFOLD_ROWS).forEach((row, i) => row.animate([{opacity: 0, translate: `0 ${away}px`}, {opacity: 1, translate: '0 0'}],
    {duration, delay: lead + i * step, easing, fill: 'backwards'}));
}

/** @param {HTMLElement} box */
function cornersOf(box) {
  if (!box.hasAttribute('data-rostrum-corners')) return [];
  return CORNERS.map(at => {
    let el = /** @type {HTMLElement | null} */ (box.querySelector(`:scope > .rostrum-corner[data-at="${at}"]`));
    if (!el) {
      el = document.createElement('i');
      el.className = 'rostrum-corner';
      el.dataset.at = at;
      el.setAttribute('aria-hidden', 'true');
      box.append(el);
    }
    return el;
  });
}

/* the line the rows of a list with data-rostrum-rail hang on, null for a list without one */
function railOf(box) {
  if (!box.hasAttribute('data-rostrum-rail')) return null;
  let rail = /** @type {HTMLElement | null} */ (box.querySelector(':scope > .rostrum-list-rail'));
  if (!rail) {
    rail = document.createElement('i');
    rail.className = 'rostrum-list-rail';
    rail.setAttribute('aria-hidden', 'true');
    box.append(rail);
  }
  return rail;
}

/* where each corner of the list would stand on the edges of the element, in pixels of the list itself, which the camera may have scaled */
function cornerShifts(box, anchor) {
  const near = anchor.getBoundingClientRect(), own = box.getBoundingClientRect(), scale = box.offsetWidth ? own.width / box.offsetWidth || 1 : 1;
  const shift = (x, y) => `${(x / scale).toFixed(1)}px ${(y / scale).toFixed(1)}px`;
  return {
    tl: shift(near.left - own.left, near.top - own.top), tr: shift(near.right - own.right, near.top - own.top),
    bl: shift(near.left - own.left, near.bottom - own.bottom), br: shift(near.right - own.right, near.bottom - own.bottom),
  };
}

/* the corners spread from the edges of the element to those of the list, the line of a list grows from the edge its element is on */
function openFrame(box, anchor) {
  const corners = cornersOf(box), rail = railOf(box);
  if (still()) return;
  if (rail) rail.animate([{height: '0%'}, {height: '100%'}], {duration: FRAME_MS, easing: 'cubic-bezier(.4,0,.2,1)'});
  if (!corners.length) return;
  const from = cornerShifts(box, anchor);
  for (const el of corners) el.animate([{translate: from[el.dataset.at]}, {translate: '0 0'}], {duration: FRAME_MS, easing: 'cubic-bezier(.4,0,.2,1)'});
}

/* the rows fade from the last one, the corners close to the edges of the element, then the list is hidden and done() is called
   quick: the list gives way to another one that is opening and folds twice as fast */
function closeFrame(box, anchor, rows, done, quick = false) {
  const k = quick ? GIVE_WAY : 1;
  const corners = cornersOf(box), rail = railOf(box), last = rows.slice(0, UNFOLD_ROWS).reverse();
  // a list closed right after it opened is still unfolding: the closing takes the corners and rows from where they are and stops the unfolding
  const now = new Map([...corners, ...last].map(el => {
    const style = getComputedStyle(el);
    return [el, {opacity: style.opacity, translate: style.translate === 'none' ? '0 0' : style.translate}];
  }));
  const railNow = rail ? `${rail.offsetHeight}px` : '';
  for (const el of [...corners, ...rows, ...(rail ? [rail] : [])]) for (const move of el.getAnimations()) move.cancel();
  if (still() || !box.offsetWidth) {
    done();
    return;
  }
  box.setAttribute('data-rostrum-closing', '');
  const toward = box.hasAttribute('data-above') ? '0 5px' : '0 -5px';
  const step = last.length > 1 ? Math.min(FOLD_STEP_MS, FOLD_SPREAD_MS / (last.length - 1)) * k : 0;
  const moves = last.map((row, i) => row.animate([now.get(row), {opacity: 0, translate: toward}],
    {duration: FOLD_MS * k, delay: i * step, easing: 'cubic-bezier(.3,0,.6,1)', fill: 'forwards'}));
  for (const el of box.querySelectorAll(':scope > :not(.rostrum-corner):not(.rostrum-list-rail):not(.rostrum-select-rows):not(button), .rostrum-select-rows > :not(button)')) {
    moves.push(el.animate([{opacity: 1}, {opacity: 0}], {duration: FOLD_MS * k, easing: 'ease-in', fill: 'forwards'}));
  }
  // the line draws back into the element once the rows have begun to fade, as the corners do
  if (rail) moves.push(rail.animate([{height: railNow}, {height: '0px'}], {duration: CLOSE_MS * k, delay: CLOSE_DELAY_MS * k, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'both'}));
  const to = corners.length ? cornerShifts(box, anchor) : null;
  for (const el of corners) {
    moves.push(el.animate([{translate: now.get(el).translate}, {translate: to[el.dataset.at]}],
      {duration: CLOSE_MS * k, delay: CLOSE_DELAY_MS * k, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'both'}));
  }
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    closing.delete(box);
    hurrying.delete(box);
    for (const move of moves) move.cancel();
    box.removeAttribute('data-rostrum-closing');
    done();
  };
  closing.set(box, () => {
    finished = true;
    hurrying.delete(box);
    for (const move of moves) move.cancel();
    box.removeAttribute('data-rostrum-closing');
  });
  const lasts = Math.max(corners.length || rail ? CLOSE_DELAY_MS + CLOSE_MS : 0, FOLD_MS + FOLD_SPREAD_MS) * k + 20, began = performance.now();
  let timer = setTimeout(finish, lasts);
  // another list has opened: this closing goes on twice as fast from where it is
  if (!quick) hurrying.set(box, () => {
    hurrying.delete(box);
    for (const move of moves) move.updatePlaybackRate(1 / GIVE_WAY);
    clearTimeout(timer);
    timer = setTimeout(finish, Math.max(0, lasts - (performance.now() - began)) * GIVE_WAY);
  });
}

const scrolls = el => /(auto|scroll)/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight + 1;

/* what the wheel moves in a list: the block under the pointer, or the first one that scrolls when the pointer is over the head or the search */
function wheelBox(box, target) {
  for (let n = target; n instanceof HTMLElement && box.contains(n); n = n.parentElement) if (scrolls(n)) return {rows: n, under: true};
  for (const part of box.children) if (part instanceof HTMLElement && scrolls(part)) return {rows: part, under: false};
  return null;
}

/**
 * @param {HTMLElement} anchor the element the list stands beside
 * @param {HTMLElement} box the list, its look and content come from the caller
 * @param {{at?: 'below' | 'over', gap?: number, follow?: boolean, onScroll?: 'place' | 'close', wrap?: boolean,
 *   unfold?: () => Element[], keys?: (e: KeyboardEvent) => boolean, placed?: () => void, refocus?: () => void, closed?: (how: string) => void, gone?: () => void}} [options]
 *   at: 'over' lays the list over the element, follow: false keeps its own scale and width,
 *   onScroll: 'close' closes it when the camera moves, keys gets the keys first and says whether it took them,
 *   gone() is called once the list has folded and is hidden
 * @returns {Popup}
 */
export function openPopup(anchor, box, options = {}) {
  const {at = 'below', gap = 2, follow = true, onScroll = 'place', wrap = false} = options, over = at === 'over';
  if (current) current.close('other');
  // lists still folding give way to this one, each under it and twice as fast
  for (const [other, hurry] of [...hurrying]) if (other !== box) hurry();
  const unfinished = closing.get(box);
  if (unfinished) {
    closing.delete(box);
    unfinished();
  }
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
    // the button of an open list is lit on the edge the list came out of
    anchor.dataset.rostrumOpen = over ? 'over' : down ? 'below' : 'above';
    box.style.maxHeight = `${Math.max(LEAST_HEIGHT, (down ? below : above) / scale)}px`;
    // a list wider than its element grows to the side that has room
    const wide = box.offsetWidth * scale, right = document.documentElement.clientWidth - EDGE;
    const left = near.left + wide <= right ? near.left : near.right - wide;
    box.style.left = `${Math.round(Math.max(EDGE, Math.min(left, right - wide)))}px`;
    box.style.top = `${Math.round(down ? from : until - box.offsetHeight)}px`;
  };

  const rows = () => /** @type {HTMLElement[]} */ ([...box.querySelectorAll(ROWS)]).filter(row => row.offsetParent !== null);
  /** @type {Popup} */
  const popup = {anchor, box, open: true, place, close: (how = 'closed') => {
    if (!popup.open) return;
    popup.open = false;
    if (current === popup) current = null;
    stop.abort();
    const inside = box.contains(document.activeElement), immediate = how === 'destroy';
    const leaving = immediate ? [] : options.unfold ? options.unfold() : rows();
    anchor.setAttribute('aria-expanded', 'false');
    anchor.removeAttribute('data-rostrum-open');
    // the list is still folding but takes neither presses nor focus
    if (inside) /** @type {HTMLElement} */ (document.activeElement).blur();
    // the caller first puts its element back the way it was, a hidden element takes no focus
    if (options.closed) options.closed(immediate ? 'other' : how);
    const gone = () => {
      box.hidden = true;
      if (options.gone) options.gone();
    };
    if (immediate) {
      for (const move of box.getAnimations({subtree: true})) move.cancel();
      gone();
      return;
    }
    // focus left in the closed list goes back to the element, after a press outside it stays where the press was
    if (inside && how !== 'outside') {
      if (options.refocus) options.refocus();
      else anchor.focus({preventScroll: true});
    }
    closeFrame(box, anchor, leaving, gone, how === 'other');
  }};
  current = popup;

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
      focusPopupRow(list[to]);
    } else return;
    e.stopPropagation();
  }, {capture: true, signal});
  // a move of the camera comes as a scroll of the document, a scroll of the field under the list as an event of that field
  window.addEventListener('scroll', e => {
    // scrolling the rows of the list does not place it again: place() takes the height off for a moment and the rows would jump to the top
    if (box.contains(/** @type {Node} */ (e.target))) return;
    if (onScroll === 'place') place();
    else if (e.target === document || e.target === window) popup.close('scroll');
  }, {capture: true, passive: true, signal});
  window.addEventListener('resize', place, {signal});
  // over an open list the wheel belongs to the list: its rows scroll while they can, then nothing moves, neither the camera nor the page
  box.addEventListener('wheel', e => {
    // Ctrl with the wheel is the zoom of the camera
    if (e.ctrlKey) return;
    const by = e.shiftKey ? 0 : wheelPixels(e), found = by ? wheelBox(box, targetOf(e)) : null;
    e.stopPropagation();
    if (found) {
      const {rows} = found, room = by > 0 ? rows.scrollHeight - rows.clientHeight - rows.scrollTop : rows.scrollTop;
      // the browser scrolls the rows under the pointer itself
      if (found.under && room > 1) return;
      if (room > 1) rows.scrollTop += by;
    }
    e.preventDefault();
  }, {passive: false, signal});

  place();
  openFrame(box, anchor);
  // in a frame of corners the rows wait a little, so they come out inside the spreading frame
  if (options.unfold) unfoldRows(box, options.unfold(), box.hasAttribute('data-rostrum-corners') || box.hasAttribute('data-rostrum-rail'));
  return popup;
}
