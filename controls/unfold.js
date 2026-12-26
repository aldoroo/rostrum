/* A row gives place to a card that says the same at full size
   Parts both hold under the same data-rostrum-part fly from the row to the card and grow on the way, the rest of the card comes up after them
   The card takes its whole room at once and is only cut to what has opened, so nothing is laid out again on the way
   onPress(el, act) is a plain press, never the end of a selection, a drag, a held press or a double click, so words stay selectable */
import {reducedMotion} from '../lib/util.js';

const OPEN_MS = 460;
const CLOSE_MS = 300;
// the curve of every motion of a card, moves of different lengths on one element are summed by it
const CURVE = [0.2, 0.8, 0.2, 1];
const EASE = `cubic-bezier(${CURVE.join(',')})`;
// such a sum is one animation of straight pieces, each this long
const PIECE_MS = 8;
// the rest of the card waits for the flight to get going, in shares of its time
const REST_AT = 0.3;
const VIEW_GAP = 10;
// a press that moved this far or was held this long selects words, it opens nothing
const PRESS_MOVE = 5;
const PRESS_HOLD_MS = 450;
// no more than this many of the rows below move with the edge of the card, the rest lies out of view
const BELOW_MOST = 120;

/** @type {WeakMap<HTMLElement, any>} */
const handles = new WeakMap();

function partsOf(root) {
  /** @type {Map<string, HTMLElement>} */
  const parts = new Map();
  for (const el of root.querySelectorAll('[data-rostrum-part]')) if (!parts.has(el.dataset.rostrumPart)) parts.set(el.dataset.rostrumPart, el);
  return parts;
}

/* motion is counted in the element's own pixels, the camera and the scale of an object change their size */
const scaleOf = el => (el.offsetWidth ? el.getBoundingClientRect().width / el.offsetWidth : 1) || 1;

/* the box of every part counted from the corner of root */
function placesIn(root) {
  const frame = root.getBoundingClientRect(), scale = scaleOf(root), places = new Map();
  for (const [name, el] of partsOf(root)) {
    const box = el.getBoundingClientRect();
    if (!box.width || !box.height) continue;
    places.set(name, {el, left: (box.left - frame.left) / scale, top: (box.top - frame.top) / scale, width: box.width / scale, height: box.height / scale,
      // a word grows as a whole by the size of its type, a picture or a mark is a box that turns into another box
      font: el.textContent.trim() ? parseFloat(getComputedStyle(el).fontSize) : 0});
  }
  return {places, height: frame.height / scale};
}

/* everything in the card that does not fly and holds nothing that flies, a part the row does not have is among it */
function restOf(root, flown, around = null, out = []) {
  if (!around) {
    around = new Set();
    for (const el of flown) for (let up = el.parentElement; up && up !== root; up = up.parentElement) around.add(up);
  }
  for (const child of root.children) {
    if (flown.has(child)) continue;
    if (around.has(child)) restOf(child, flown, around, out);
    else out.push(child);
  }
  return out;
}

function flight(from, to) {
  const words = from.font && to.font ? from.font / to.font : 0, wide = words || from.width / to.width, tall = words || from.height / to.height;
  // the lines of the two words may differ in height, their middles meet
  const down = words ? from.top + from.height / 2 - to.top - to.height * words / 2 : from.top - to.top;
  return [{transformOrigin: '0 0', transform: `translate(${(from.left - to.left).toFixed(2)}px, ${down.toFixed(2)}px) scale(${wide.toFixed(4)}, ${tall.toFixed(4)})`},
    {transformOrigin: '0 0', transform: 'none'}];
}

function scrollerOf(el) {
  for (let box = el.parentElement; box; box = box.parentElement) {
    if (/(auto|scroll)/.test(getComputedStyle(box).overflowY) && box.scrollHeight > box.clientHeight) return box;
  }
  return null;
}

/* how far the box has to scroll for the card to end inside it, never so far that the card starts above it */
function wayIntoView(holder, box) {
  const frame = box.getBoundingClientRect(), at = holder.getBoundingClientRect(), table = holder.closest('table');
  // a head that sticks to the top of the box covers what scrolls under it
  const head = table && table.tHead && getComputedStyle(table.tHead.rows[0] ? table.tHead.rows[0].cells[0] : table.tHead).position === 'sticky' ? table.tHead.getBoundingClientRect().height : 0;
  return Math.max(0, Math.min(at.bottom + VIEW_GAP - frame.bottom, at.top - frame.top - head - VIEW_GAP)) / scaleOf(box);
}

/* what lies below the card and can be seen, it moves with the lower edge of the card */
function belowOf(holder, shift, reach) {
  const box = scrollerOf(holder), scale = scaleOf(holder), end = Math.min(innerHeight, box ? box.getBoundingClientRect().bottom : Infinity) + reach * scale, below = [];
  for (let el = holder.nextElementSibling; el && below.length < BELOW_MOST; el = el.nextElementSibling) {
    if (!(el instanceof HTMLElement) || el.hidden) continue;
    if (el.getBoundingClientRect().top - shift * scale > end) break;
    below.push(el);
  }
  return below;
}

const up = by => `translateY(${(-by).toFixed(2)}px)`;

const along = (a, b, t) => ((1 + 3 * a - 3 * b) * t * t + (3 * b - 6 * a) * t + 3 * a) * t;

function eased(share) {
  if (share <= 0) return 0;
  if (share >= 1) return 1;
  let low = 0, high = 1;
  for (let i = 0; i < 22; i++) {
    const mid = (low + high) / 2;
    if (along(CURVE[0], CURVE[2], mid) < share) low = mid;
    else high = mid;
  }
  return along(CURVE[1], CURVE[3], (low + high) / 2);
}

/* Several motions of one element, a row below two cards or a row the scroll of its box moves too
   Each element gets one animation of translate that holds the sum of its moves, a second one would keep it off the compositor in Chromium */
/** @typedef {{from: number, to: number, duration: number, held: boolean, on: Map<Element, Lifts>}} Move */
/** @typedef {{moves: Set<Move>, animation: Animation | null, queued: boolean, begun: boolean, held: boolean, origin: number | null}} Lifts */
/** @type {WeakMap<Element, Lifts>} */
const lifts = new WeakMap();

const lifted = by => ({translate: `0 ${(-by).toFixed(2)}px`});

/** @param {Move[]} moves @param {number} time */
function liftAt(moves, time) {
  let sum = 0;
  for (const move of moves) sum += time > move.duration ? (move.held ? move.to : 0) : move.from + (move.to - move.from) * eased(time / move.duration);
  return sum;
}

/** @param {Element} el @param {Lifts} entry */
function liftNow(el, entry) {
  entry.queued = false;
  if (lifts.get(el) !== entry) return;
  // moves that are left after one of them was taken away go on from where they are
  const old = entry.animation, origin = entry.begun && old ? old.startTime : entry.origin, moves = [...entry.moves];
  entry.animation = null;
  entry.origin = null;
  if (old) old.cancel();
  if (!moves.length) {
    lifts.delete(el);
    return;
  }
  const span = Math.max(...moves.map(move => move.duration)), held = moves.some(move => move.held);
  // moves of one length are one move along the curve, the rest is the sum in straight pieces
  const alike = moves.every(move => move.duration === span && move.held === held), pieces = alike ? 1 : Math.ceil(span / PIECE_MS);
  const frames = alike ? [lifted(moves.reduce((sum, move) => sum + move.from, 0)), lifted(moves.reduce((sum, move) => sum + move.to, 0))]
    : Array.from({length: pieces + 1}, (_, i) => lifted(liftAt(moves, span * i / pieces)));
  const animation = el.animate(frames, {duration: span, easing: alike ? EASE : 'linear', fill: held ? 'forwards' : 'none'});
  if (origin !== null) animation.startTime = origin;
  entry.animation = animation;
  entry.begun = true;
  entry.held = held;
  animation.onfinish = () => {
    if (!held && lifts.get(el) === entry && entry.animation === animation) lifts.delete(el);
  };
}

/** @param {Element} el @param {Lifts} entry */
function liftSoon(el, entry) {
  if (entry.queued) return;
  entry.queued = true;
  // every move of this task is in before the animation is made, so it starts in the same frame as the card
  queueMicrotask(() => liftNow(el, entry));
}

/**
 * el goes from `from` above its place to `to` above it with the motion of a card
 * @param {Element} el @param {number} from @param {number} to @param {number} duration @param {boolean} held it stays at `to` until cancel
 * @returns {{cancel: () => void}}
 */
function lift(el, from, to, duration, held) {
  let entry = lifts.get(el);
  if (entry && entry.animation && !entry.held && entry.animation.playState === 'finished') {
    lifts.delete(el);
    entry = undefined;
  }
  if (entry && (entry.begun || entry.origin !== null) && entry.moves.size) return el.animate([lifted(from), lifted(to)], {duration, easing: EASE, fill: held ? 'forwards' : 'none', composite: 'add'});
  if (!entry) lifts.set(el, entry = {moves: new Set(), animation: null, queued: false, begun: false, held: false, origin: null});
  if (!entry.moves.size) entry.begun = false;
  /** @type {Move} */
  const move = {from, to, duration, held, on: new Map([[el, entry]])};
  entry.moves.add(move);
  liftSoon(el, entry);
  return {cancel: () => {
    for (const [at, its] of move.on) if (its.moves.delete(move)) liftSoon(at, its);
    move.on.clear();
  }};
}

/* What stands in place of another takes over its moves, so a card that opens under a closing one rises with the rows around it */
/** @param {Element} from @param {Element} to */
function handOver(from, to) {
  const source = lifts.get(from);
  if (!source || !source.moves.size) return;
  let entry = lifts.get(to);
  if (!entry) lifts.set(to, entry = {moves: new Set(), animation: null, queued: false, begun: false, held: false, origin: null});
  if (!entry.moves.size) {
    entry.begun = false;
    // moves that are under way go on from their own start
    entry.origin = source.begun && source.animation ? /** @type {number | null} */ (source.animation.startTime) : null;
  }
  for (const move of source.moves) {
    move.on.delete(from);
    move.on.set(to, entry);
    entry.moves.add(move);
  }
  source.moves.clear();
  liftSoon(from, source);
  liftSoon(to, entry);
}

/* The box scrolls by `by` at once and what lies in it moves back by as much, then comes to its place with the card
   Returns how far the box scrolled */
function glide(holder, box, by, move) {
  if (!box || !by) return 0;
  const frame = box.getBoundingClientRect(), scale = scaleOf(box), reach = Math.abs(by) * scale, near = [];
  for (const el of holder.parentElement.children) {
    if (!(el instanceof HTMLElement) || el.hidden) continue;
    const at = el.getBoundingClientRect();
    if (at.bottom >= frame.top - reach && at.top <= frame.bottom + reach) near.push(el);
  }
  const was = box.scrollTop;
  box.scrollTop = was + by;
  const moved = box.scrollTop - was;
  for (const el of moved ? near : []) move(el, -moved, 0);
  return moved;
}

/**
 * @param {HTMLElement} row what gives place, it stays in the page hidden
 * @param {HTMLElement} card what takes the place
 * @param {{onClose?: (() => void) | null}} [options] onClose is called when the row is back
 * @returns {{row: HTMLElement, card: HTMLElement, close: () => Promise<void>, closed: Promise<void>}} the same handle while the card is open
 */
export function unfold(row, card, {onClose = null} = {}) {
  if (handles.has(row)) return handles.get(row);
  const before = placesIn(row), room = document.createElement('div');
  room.className = 'rostrum-unfold-room';
  room.append(card);
  /** @type {HTMLElement} */
  let holder = room;
  if (row instanceof HTMLTableRowElement) {
    holder = document.createElement('tr');
    const cell = document.createElement('td');
    cell.colSpan = [...row.cells].reduce((sum, c) => sum + c.colSpan, 0);
    // the room starts at the corner of the row, a padding of the cell would move it
    cell.style.padding = '0';
    cell.append(room);
    holder.append(cell);
    row.classList.add('rostrum-unfold-row');
  }
  holder.classList.add('rostrum-unfold');
  row.after(holder);
  row.hidden = true;
  handOver(row, holder);
  if (!card.hasAttribute('tabindex')) card.tabIndex = -1;
  // an inline box takes no transform
  for (const el of partsOf(card).values()) if (getComputedStyle(el).display === 'inline') el.style.display = 'inline-block';
  // how much of the room is closed while the card is as tall as the row was
  const shift = Math.max(0, holder.getBoundingClientRect().height / scaleOf(holder) - before.height);
  /** @type {Animation[]} */
  let running = [];
  /** @type {{cancel: () => void}[]} the moves of what lies around the card, see lift */
  let moves = [];
  /** @type {Set<Element>} what flies between the row and the card */
  const flown = new Set();
  const stop = () => {
    for (const animation of running) animation.cancel();
    for (const move of moves) move.cancel();
    running = [];
    moves = [];
    room.classList.remove('rostrum-unfolding');
  };
  const play = (el, frames, timing) => {
    const animation = el.animate(frames, timing);
    running.push(animation);
    return animation;
  };
  /* the room goes up and the card in it down by the same, so the card stands still and is cut at the lower edge of the room */
  const cut = (from, to, timing, reach = 0) => {
    room.classList.add('rostrum-unfolding');
    const grows = play(room, [{transform: up(from)}, {transform: up(to)}], timing);
    play(card, [{transform: up(-from)}, {transform: up(-to)}], timing);
    for (const el of belowOf(holder, Math.max(from, to), reach)) moves.push(lift(el, from, to, timing.duration, timing.fill === 'forwards'));
    return grows;
  };
  // the box that scrolls the card may itself end outside the window or the frame of the camera
  const intoFrame = () => holder.scrollIntoView({block: 'nearest', inline: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth'});
  /** @type {() => void} */
  let settled;
  const handle = {row, card, closing: false, closed: new Promise(resolve => (settled = () => resolve(undefined))), close: () => close()};
  handles.set(row, handle);

  /** @type {() => number} the scroll of the box that the motion has not shown yet */
  let unseen = () => 0;
  if (!reducedMotion()) {
    const after = placesIn(holder), box = scrollerOf(holder), way = box ? wayIntoView(holder, box) : 0, timing = {duration: OPEN_MS, easing: EASE};
    const grows = cut(shift, 0, timing, way);
    for (const [name, to] of after.places) {
      if (!before.places.has(name)) continue;
      flown.add(to.el);
      play(to.el, flight(before.places.get(name), to), timing);
    }
    for (const el of restOf(card, flown)) play(el, [{opacity: 0}, {opacity: 1}], {duration: OPEN_MS * (1 - REST_AT), delay: OPEN_MS * REST_AT, easing: 'ease-out', fill: 'backwards'});
    // the box scrolls in step with the room that opens, what of the scroll is not seen yet is what the room has not opened yet
    const scrolled = glide(holder, box, way, (el, from, to) => moves.push(lift(el, from, to, OPEN_MS, false)));
    unseen = () => (grows.playState === 'running' ? scrolled * (1 - (/** @type {any} */ (grows.effect).getComputedTiming().progress || 0)) : 0);
    grows.finished.then(() => {
      unseen = () => 0;
      if (handle.closing) return;
      stop();
      intoFrame();
    }, () => {});
  } else {
    const box = scrollerOf(holder);
    if (box) box.scrollTop += wayIntoView(holder, box);
    intoFrame();
  }
  card.focus({preventScroll: true});

  /** @type {Set<Element>} what of the row flew from the card back into it, the rest of the row comes up after the card is gone */
  let returned = null;
  const back = () => {
    const held = holder.contains(document.activeElement);
    handOver(holder, row);
    stop();
    holder.remove();
    row.hidden = false;
    row.classList.remove('rostrum-unfold-row');
    handles.delete(row);
    if (returned) for (const el of restOf(row, returned)) el.animate([{opacity: 0}, {opacity: 1}], {duration: CLOSE_MS, easing: 'ease-out'});
    if (held && row.tabIndex >= 0) row.focus({preventScroll: true});
    if (onClose) onClose();
    settled();
  };
  const close = () => {
    if (handle.closing) return handle.closed;
    handle.closing = true;
    if (reducedMotion() || !holder.isConnected) {
      back();
      return handle.closed;
    }
    // a card closed while it opens goes back from where it has got to
    const closedNow = -new DOMMatrixReadOnly(getComputedStyle(room).transform).m42, flying = new Map(running.map(animation => [/** @type {any} */ (animation.effect).target, animation]));
    const now = placesIn(holder), keep = {duration: CLOSE_MS, easing: EASE, fill: /** @type {FillMode} */ ('forwards')};
    const moved = new Map([...now.places].map(([name, to]) => [name, getComputedStyle(to.el).transform]));
    // the scroll of an opening that is not seen yet goes back in the same frame as its motion, so nothing moves
    const box = scrollerOf(holder), lag = unseen();
    stop();
    if (box && lag) box.scrollTop -= lag;
    // the card may have been filled after it opened, so the room it leaves is measured now
    const still = placesIn(holder), left = Math.max(0, still.height - before.height);
    // a box scrolled to its end has to come back by what the card leaves, with the card and not in one jump when it is gone
    const over = box ? Math.max(0, box.scrollTop - (box.scrollHeight - left - box.clientHeight)) : 0;
    const shrinks = cut(closedNow, left, keep);
    glide(holder, box, -over, (el, from, to) => moves.push(lift(el, from, to, CLOSE_MS, true)));
    returned = new Set();
    for (const [name, to] of still.places) {
      if (!before.places.has(name)) continue;
      returned.add(before.places.get(name).el);
      const frames = flight(before.places.get(name), to).reverse();
      if (flying.has(to.el) && moved.get(name) !== 'none') frames[0] = {transformOrigin: '0 0', transform: moved.get(name)};
      play(to.el, frames, keep);
    }
    for (const el of restOf(card, flown)) play(el, [{opacity: getComputedStyle(el).opacity}, {opacity: 0}], {duration: CLOSE_MS * 0.3, easing: 'ease-in', fill: 'forwards'});
    shrinks.finished.then(back, back);
    return handle.closed;
  };
  card.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    e.preventDefault();
    e.stopPropagation();
    close();
  });
  return handle;
}

export const unfolded = row => handles.get(row);

/** @param {HTMLElement} el @param {(event: MouseEvent) => void} act */
export function onPress(el, act) {
  let down = null;
  el.addEventListener('pointerdown', e => {
    down = {x: e.clientX, y: e.clientY, at: e.timeStamp, words: String(getSelection() || '')};
  });
  el.addEventListener('click', e => {
    const was = down;
    down = null;
    if (e.detail > 1) return;
    if (was && (Math.hypot(e.clientX - was.x, e.clientY - was.y) > PRESS_MOVE || e.timeStamp - was.at > PRESS_HOLD_MS)) return;
    // words this press selected stay selected, a selection made before it does not stop it
    const words = getSelection();
    if (words && !words.isCollapsed && words.containsNode(el, true) && (!was || String(words) !== was.words)) return;
    act(e);
  });
}
