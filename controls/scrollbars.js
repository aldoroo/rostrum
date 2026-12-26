/* Scrollbars the engine draws itself, for every box that scrolls on the table and for a box with data-rostrum-scroll
   The bar of the browser stays where it is, unseen, and still takes the drag, the clicks and the wheel, the drawn bar lies over it,
   so a bar changes under the pointer by its own drawing and the box never changes its width for it
   data-rostrum-scroll names the look, fill when it names none, and with the word quiet the bar shows only under the pointer and while
   the box moves ("gauge quiet"); hair keeps the thin bar of the browser and none no bar at all
   fill: a vessel the length of the box stands for the whole content and fills with light as the box scrolls down,
   the light pours after the scroll and settles; a press or a drag on the vessel takes the box there, the wheel over it scrolls the box
   capsule: a vessel the size of a thumb runs down the track with the scroll and fills with light on its way
   gauge: a thumb in brackets on a track marked at every screen of the content
   beam: a thin line of light that leaves a trail behind it, longer the faster the box scrolls
   rail: a hairline track with a thumb of glass; ticks: a scale of marks with a lit needle */
import {clamp, reducedMotion, wallClock, wheelPixels} from '../lib/util.js';

const SCROLL_LOOKS = ['fill', 'capsule', 'gauge', 'beam', 'rail', 'ticks'];
// boxes that keep the bar of the browser
const NATIVE = ['hair', 'none'];
// a quiet bar stays up this long after the box stops
const QUIET_AFTER_MS = 700;
const VESSELS = ['fill', 'capsule'];
// the light of a vessel follows the scroll on a spring that does not overshoot, this many radians a second, and is still once this close
const POUR = 15;
const SETTLED = 0.0004;
// the same least length the unseen thumb of the browser gets in rostrum.css, so the drawn thumb lies where the hand finds the real one
const LEAST_THUMB = 28;
// a trail of a beam is this many times the way the thumb went in one frame, up to the longest, and fades this soon after the box stops
const TRAIL_PER_PX = 6;
const LONGEST_TRAIL = 80;
const TRAIL_FADE_MS = 120;
// the marks of the screens go away when they would stand closer than this
const CLOSEST_MARKS = 5;

/** @type {WeakSet<HTMLElement>} */
const dressed = new WeakSet();

function makeBar(look, axis) {
  const bar = document.createElement('span');
  bar.className = 'rostrum-scrollbar';
  bar.dataset.rostrumLook = look;
  bar.dataset.axis = axis;
  bar.setAttribute('aria-hidden', 'true');
  bar.innerHTML = VESSELS.includes(look) ? '<i class="rostrum-scrollbar-vessel"><i class="rostrum-scrollbar-level"></i></i>'
    : '<i class="rostrum-scrollbar-marks"></i><i class="rostrum-scrollbar-thumb"></i>';
  bar.toggleAttribute('data-empty', VESSELS.includes(look));
  // the table leaves a press and a drag on the vessel of fill to it
  if (look === 'fill') bar.dataset.rostrumHandsOff = '';
  bar.hidden = true;
  return bar;
}

/* the light of a vessel pours toward the share the box is scrolled to and settles there, a critically damped spring */
function pour(bar, state) {
  if (state.frame) return;
  let last = performance.now();
  const step = now => {
    const dt = Math.min(0.05, (now - last) / 1000), pull = state.target - state.level;
    last = now;
    state.speed += (POUR * POUR * pull - 2 * POUR * state.speed) * dt;
    state.level += state.speed * dt;
    const still = reducedMotion() || (Math.abs(pull) < SETTLED && Math.abs(state.speed) < SETTLED * 10);
    if (still) {
      state.level = state.target;
      state.speed = 0;
    }
    bar.style.setProperty('--level', state.level.toFixed(4));
    bar.style.setProperty('--heat', Math.min(1, Math.abs(state.speed) / 2.5).toFixed(3));
    // an empty vessel shows no edge of light
    bar.toggleAttribute('data-empty', state.level < 0.002);
    state.frame = still ? 0 : requestAnimationFrame(step);
  };
  state.frame = requestAnimationFrame(step);
}

// a browser that draws its bar over the content, or hides it, leaves no room for it, the drawn bar then lies inside the edge of the box this wide
const OVERLAY = 12;

/* whether the box scrolls along the axis: the page lets it, and its content is longer than the box */
function scrollsAlong(box, axis, style = getComputedStyle(box)) {
  const y = axis === 'y';
  return /auto|scroll/.test(y ? style.overflowY : style.overflowX) && (y ? box.scrollHeight > box.clientHeight + 1 : box.scrollWidth > box.clientWidth + 1);
}

/* where the bar of the browser stands, in the coordinates of the box the drawn bar is placed in, null when the box does not scroll that way */
function gutterOf(box, axis, holder) {
  const style = getComputedStyle(box), y = axis === 'y';
  if (!scrollsAlong(box, axis, style) || !holder || !box.offsetWidth) return null;
  const room = y ? box.offsetWidth - box.clientWidth - box.clientLeft - parseFloat(style.borderRightWidth)
    : box.offsetHeight - box.clientHeight - box.clientTop - parseFloat(style.borderBottomWidth);
  const width = room >= 1 ? room : OVERLAY, inside = room >= 1 ? 0 : OVERLAY;
  const own = box.getBoundingClientRect(), base = holder.getBoundingClientRect(), scale = own.width / box.offsetWidth || 1;
  const left = (own.left - base.left) / scale - holder.clientLeft + holder.scrollLeft + box.clientLeft;
  const top = (own.top - base.top) / scale - holder.clientTop + holder.scrollTop + box.clientTop;
  return y ? {left: left + box.clientWidth - inside, top, width, height: box.clientHeight}
    : {left, top: top + box.clientHeight - inside, width: box.clientWidth, height: width};
}

/* the look of the bar of a box and whether it is quiet, null for a box that keeps the bar of the browser
   a word that names no look is said aloud and fill is drawn */
function scrollLookOf(box) {
  const said = box.dataset.rostrumScroll || '', words = said.trim().split(/\s+/).filter(Boolean);
  if (words.some(word => NATIVE.includes(word))) return null;
  const unknown = words.filter(word => word !== 'quiet' && !SCROLL_LOOKS.includes(word));
  if (unknown.length) console.warn(`${wallClock()} rostrum: data-rostrum-scroll="${said}" names ${unknown.join(', ')}, which is no scrollbar look, fill is drawn; the looks are ${[...SCROLL_LOOKS, ...NATIVE].join(', ')}, each may add quiet`);
  return {look: words.find(word => SCROLL_LOOKS.includes(word)) || 'fill', quiet: words.includes('quiet')};
}

const placed = new Set();
let watchingScroll;
function followScrollsAround() {
  if (watchingScroll) return;
  const observer = new MutationObserver(records => {
    if (!records.some(r => Array.prototype.some.call(r.removedNodes, node => node.nodeType === 1))) return;
    for (const one of placed) one.check();
  });
  observer.observe(document, {childList: true, subtree: true});
  const around = e => {
    const moved = e.target;
    if (!(moved instanceof Element)) return;
    for (const one of placed) if (moved !== one.box && moved.contains(one.box)) one.schedule(true);
  };
  addEventListener('scroll', around, {capture: true, passive: true});
  watchingScroll = () => {
    removeEventListener('scroll', around, true);
    observer.disconnect();
    watchingScroll = null;
  };
}

/** @param {HTMLElement} box */
export function dressScroll(box) {
  if (dressed.has(box)) return;
  const kind = scrollLookOf(box);
  if (!kind) return;
  dressed.add(box);
  const events = new AbortController(), {signal} = events;
  const {look, quiet} = kind;
  // a box found to scroll takes the word of its look, so the bar of the browser under the drawn one turns unseen
  if (!box.dataset.rostrumScroll) box.dataset.rostrumScroll = look;
  const bars = {y: makeBar(look, 'y'), x: makeBar(look, 'x')};
  for (const bar of Object.values(bars)) bar.toggleAttribute('data-quiet', quiet);
  const last = {y: box.scrollTop, x: box.scrollLeft};
  const light = {y: {level: 0, speed: 0, target: 0, frame: 0}, x: {level: 0, speed: 0, target: 0, frame: 0}};
  let frame = 0, placeToo = true, trailTimer = 0, quietTimer = 0;

  const place = () => {
    if (bars.y.parentElement !== box.parentElement || bars.x.parentElement !== box.parentElement) box.after(bars.x, bars.y);
    for (const axis of /** @type {('y' | 'x')[]} */ (['y', 'x'])) {
      const bar = bars[axis];
      // a hidden bar has no box it is placed in, so it is shown for the measure, and only when the box scrolls along its axis:
      // hidden written back and forth on every placing woke the table, which then looked over the whole plane again
      if (bar.hidden && bar.isConnected && scrollsAlong(box, axis)) bar.hidden = false;
      const at = bar.isConnected && !bar.hidden ? gutterOf(box, axis, bar.offsetParent) : null;
      if (bar.hidden !== !at) bar.hidden = !at;
      if (!at) continue;
      for (const [name, value] of /** @type {const} */ ([['left', at.left], ['top', at.top], ['width', at.width], ['height', at.height]])) {
        // the way the browser writes the length back, so an unchanged place is not written again
        const length = `${+value.toFixed(2)}px`;
        if (bar.style[name] !== length) bar.style[name] = length;
      }
    }
  };

  const follow = () => {
    for (const axis of /** @type {('y' | 'x')[]} */ (['y', 'x'])) {
      const bar = bars[axis];
      if (bar.hidden) continue;
      const y = axis === 'y', track = y ? box.clientHeight : box.clientWidth, whole = y ? box.scrollHeight : box.scrollWidth, at = y ? box.scrollTop : box.scrollLeft;
      const room = whole - track, thumb = Math.min(track, Math.max(LEAST_THUMB, (track * track) / whole)), share = room > 0 ? clamp(at / room, 0, 1) : 0;
      const step = (track * track) / whole;
      bar.style.setProperty('--thumb', `${thumb.toFixed(2)}px`);
      bar.style.setProperty('--from', `${((track - thumb) * share).toFixed(2)}px`);
      bar.style.setProperty('--step', `${step.toFixed(2)}px`);
      bar.toggleAttribute('data-crowded', step < CLOSEST_MARKS);
      if (VESSELS.includes(look)) {
        light[axis].target = share;
        pour(bar, light[axis]);
      }
      const went = at - last[axis];
      last[axis] = at;
      if (!went) continue;
      bar.dataset.dir = went > 0 ? 'on' : 'back';
      if (look === 'beam' && !reducedMotion() && room > 0) bar.style.setProperty('--trail', `${Math.min(LONGEST_TRAIL, (Math.abs(went) * (track - thumb) * TRAIL_PER_PX) / room).toFixed(1)}px`);
    }
  };

  const schedule = (andPlace = false) => {
    placeToo = placeToo || andPlace;
    if (frame || signal.aborted) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (!box.isConnected) {
        stop();
        return;
      }
      if (placeToo) place();
      placeToo = false;
      follow();
    });
  };

  box.addEventListener('scroll', () => {
    schedule();
    clearTimeout(trailTimer);
    trailTimer = setTimeout(() => { for (const bar of Object.values(bars)) bar.style.setProperty('--trail', '0px'); }, TRAIL_FADE_MS);
    if (!quiet) return;
    for (const bar of Object.values(bars)) bar.setAttribute('data-moving', '');
    clearTimeout(quietTimer);
    quietTimer = setTimeout(() => { for (const bar of Object.values(bars)) bar.removeAttribute('data-moving'); }, QUIET_AFTER_MS);
  }, {passive: true, signal});
  box.addEventListener('pointerenter', () => {
    for (const bar of Object.values(bars)) bar.setAttribute('data-near', '');
    schedule(true);
  }, {signal});
  box.addEventListener('pointerleave', () => { for (const bar of Object.values(bars)) bar.removeAttribute('data-near'); }, {signal});
  // a press on the unseen bar of the browser holds the drawn one until the button is let go anywhere
  box.addEventListener('pointerdown', e => {
    const under = bar => {
      const r = bar.getBoundingClientRect();
      return !bar.hidden && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
    };
    const held = under(bars.y) ? bars.y : under(bars.x) ? bars.x : null;
    if (!held) return;
    held.setAttribute('data-held', '');
    const release = () => {
      held.removeAttribute('data-held');
      removeEventListener('pointerup', release);
      removeEventListener('pointercancel', release);
    };
    addEventListener('pointerup', release, {signal});
    addEventListener('pointercancel', release, {signal});
  }, {signal});
  // a press on the vessel takes the box to that share of its content, a drag goes on from there, the wheel over the vessel scrolls the box
  if (look === 'fill') {
    for (const axis of /** @type {('y' | 'x')[]} */ (['y', 'x'])) {
      const bar = bars[axis], vessel = /** @type {HTMLElement} */ (bar.firstElementChild), y = axis === 'y';
      const scrub = e => {
        const r = vessel.getBoundingClientRect(), share = clamp(y ? (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width, 0, 1);
        if (y) box.scrollTop = share * (box.scrollHeight - box.clientHeight);
        else box.scrollLeft = share * (box.scrollWidth - box.clientWidth);
      };
      vessel.addEventListener('pointerdown', e => {
        if (e.button !== 0) return;
        e.preventDefault();
        vessel.setPointerCapture(e.pointerId);
        bar.setAttribute('data-held', '');
        scrub(e);
      }, {signal});
      vessel.addEventListener('pointermove', e => {
        if (vessel.hasPointerCapture(e.pointerId)) scrub(e);
      }, {signal});
      for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) vessel.addEventListener(name, () => bar.removeAttribute('data-held'), {signal});
      vessel.addEventListener('wheel', e => {
        e.preventDefault();
        e.stopPropagation();
        if (y) box.scrollTop += wheelPixels(e);
        else box.scrollLeft += e.deltaX || wheelPixels(e);
      }, {passive: false, signal});
    }
  }
  const sizes = new ResizeObserver(() => schedule(true));
  sizes.observe(box);
  let owner = box.parentElement;
  if (owner) sizes.observe(owner);
  // new rows change how far the box scrolls without changing its size
  const content = new MutationObserver(() => schedule(true));
  content.observe(box, {childList: true, subtree: true, characterData: true});
  const stop = () => {
    events.abort();
    sizes.disconnect();
    content.disconnect();
    clearTimeout(trailTimer);
    clearTimeout(quietTimer);
    cancelAnimationFrame(frame);
    cancelAnimationFrame(light.x.frame);
    cancelAnimationFrame(light.y.frame);
    for (const bar of Object.values(bars)) bar.remove();
    dressed.delete(box);
    placed.delete(one);
    if (!placed.size && watchingScroll) watchingScroll();
  };
  const one = {box, schedule, check() {
    if (!box.isConnected) {
      stop();
      return;
    }
    if (box.parentElement === owner) return;
    if (owner) sizes.unobserve(owner);
    owner = box.parentElement;
    if (owner) sizes.observe(owner);
    schedule(true);
  }};
  placed.add(one);
  followScrollsAround();
  schedule(true);
}

/* a box on the table that scrolls and has no bar of the engine yet; a box whose bar the page hid, a field and a popup keep theirs */
function scrollsHere(el) {
  if (dressed.has(el) || !(el instanceof HTMLElement) || el.matches('textarea, select, input')) return false;
  if (el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1) return false;
  const style = getComputedStyle(el);
  if (!/auto|scroll/.test(`${style.overflowY} ${style.overflowX}`) || style.scrollbarWidth === 'none') return false;
  return !el.closest('[data-rostrum-plain], [data-rostrum-popup]');
}

/* every box on the table under root that scrolls gets the bar of its look, fill when it names none */
export function dressScrollers(root) {
  for (const el of root.querySelectorAll('.rostrum-on-table *')) if (scrollsHere(el)) dressScroll(/** @type {HTMLElement} */ (el));
  watchScrollers();
}

let watchingPointer = false;
/* a box that comes to scroll after the table was dressed gets its bar when the pointer first comes over it */
function watchScrollers() {
  if (watchingPointer) return;
  watchingPointer = true;
  addEventListener('pointerover', e => {
    for (let el = /** @type {any} */ (e.target); el instanceof HTMLElement && !el.classList.contains('rostrum-on-table'); el = el.parentElement) {
      if (scrollsHere(el) && el.closest('.rostrum-on-table')) {
        dressScroll(el);
        return;
      }
    }
  }, {capture: true, passive: true});
}
