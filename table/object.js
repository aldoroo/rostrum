/* One object on the table, its name, place, size, scale and whether it is held to the lens
   The scale is CSS zoom, which scales even left and top, so written values are divided by the zoom and read values multiplied */
import {reducedMotion} from '../lib/util.js';

const MIN_WIDTH = 240;
const MIN_HEIGHT = 70;
// a figure may step over the rim of its object by this much before the object scrolls
const FIGURE_OVER_RIM = 20;
export const LEAST_SCALE = 0.5;
export const MOST_SCALE = 2;
export const SLIDE_MS = 340;
// outline and contents slide by one curve, fast at first and slow at the end
// the contents start this much later, so the outline leads
export const SLIDE_EASE = t => 1 - (1 - t) ** 3;
const SLIDE_CURVE = 'cubic-bezier(.33,1,.68,1)';
const CONTENTS_AFTER_MS = 70;
// the new part of an object that grew shows at once and its outline comes down after it in this share of the time
export const GROW_SHARE = 0.35;
// the limits a site puts on an object that a size set by a person takes off, and the side that takes off each
const LIMITS = [['min-width', 'w', '0px'], ['min-height', 'h', '0px'], ['max-height', 'h', 'none']];

/* clears the temporary state of an element when it goes to a workbench, into a copy or back to its place */
export function loosen(el) {
  el.style.transform = '';
  el.classList.remove('rostrum-docked', 'rostrum-pinned', 'rostrum-lifted', 'rostrum-menu-open');
}

/* removes everything the engine wrote to an element, used when the engine is destroyed */
export function release(el) {
  loosen(el);
  el.classList.remove('rostrum-on-table', 'rostrum-over', 'rostrum-lit', 'rostrum-sized', 'rostrum-came');
  for (const fill of el.querySelectorAll(':scope > .rostrum-fill')) fill.classList.remove('rostrum-fill');
  for (const name of ['left', 'top', 'width', 'height', 'zoom', 'overflow-x', 'overflow-y', 'touch-action', '--rostrum-order', ...LIMITS.map(([limit]) => limit)]) el.style.removeProperty(name);
}

export class RostrumObject {
  /** @param {import('../index.js').Rostrum} rostrum @param {HTMLElement} el */
  constructor(rostrum, el) {
    this.rostrum = rostrum;
    this.el = el;
    this.slot = null;
    // how much the content has outgrown what it was when the person set the height: the object is taller by the same
    this.grown = 0;
    this.widenedAt = 0;
    this.placedAt = null;
    this.slide = null;
  }

  get key() {
    return this.rostrum.keyOf(this.el);
  }

  get arrangement() {
    return this.rostrum.arrangement(this.rostrum.tabOf(this.el));
  }

  get zoom() {
    return parseFloat(this.el.style.zoom) || 1;
  }

  /* place and size in table units */
  get world() {
    const z = this.zoom, {style, offsetWidth, offsetHeight} = this.el;
    return {x: parseFloat(style.left) * z, y: parseFloat(style.top) * z, w: offsetWidth * z, h: offsetHeight * z};
  }

  /* how far down the tab it stands, read without its size: after the camera wrote its move a size lays the page out again */
  get top() {
    return parseFloat(this.el.style.top) * this.zoom;
  }

  get spot() {
    return this.arrangement.spots[this.key];
  }

  get size() {
    return this.arrangement.sizes[this.key];
  }

  get pin() {
    return this.arrangement.pins[this.key];
  }

  /* the instrument of a tab goes along with the camera until the user says otherwise or puts it somewhere */
  get goesAlong() {
    return this.rostrum.isDock(this.el) && !this.spot && !this.pin && !this.arrangement.loose[this.key];
  }

  toggleAlong() {
    const {loose} = this.arrangement, key = this.key;
    if (loose[key]) delete loose[key];
    else loose[key] = true;
    this.arrangement.save();
    this.rostrum.holdFrame();
    this.rostrum.collect();
  }

  get title() {
    const head = this.el.querySelector(':scope>h1,:scope>h2,:scope>h3,:scope>summary');
    const first = head && [...head.childNodes].find(n => n.nodeType === 3 && n.textContent.trim());
    return first ? first.textContent.trim() : '';
  }

  /* from the first move or resize the object stands at its own spot at the width it has, and goes on holding its slot in the lanes */
  claimSpot() {
    const spots = this.arrangement.spots, key = this.key;
    if (!spots[key]) {
      const at = this.world, slot = this.slot || {columns: 2, height: at.h};
      spots[key] = {x: Math.round(at.x), y: Math.round(at.y), w: Math.round(at.w), n: slot.columns, h: slot.height};
    }
    return spots[key];
  }

  /* an object being carried, resized or scaled lies over the others, so its new part and menu button are not hidden under a neighbour */
  raise() {
    const spot = this.claimSpot(), top = this.arrangement.topOrder();
    if ((spot.o || 0) < top - 1) spot.o = top;
    return spot;
  }

  /* wherever it is seen right now becomes its place, and it lies on top */
  liftToWhereSeen() {
    const r = this.el.getBoundingClientRect(), at = this.rostrum.camera.worldAt(r.left, r.top), spot = this.raise();
    spot.x = Math.round(at.x);
    spot.y = Math.round(at.y);
    return spot;
  }

  /* for a site, moves the object, saves it and lays everything out */
  moveTo(x, y) {
    this.claimSpot();
    this.standAt(x, y);
    this.settled();
  }

  setSize(width, height) {
    this.writeSize(width, height);
    this.settled();
  }

  setScale(wanted) {
    this.writeScale(wanted);
    this.settled();
  }

  settled() {
    const {rostrum} = this;
    this.arrangement.save();
    rostrum.collect();
    rostrum.redraw(rostrum.tabOf(this.el));
  }

  /* runs on every frame of a move and writes only the place, the rest happens on release */
  standAt(x, y) {
    const spot = this.spot, z = this.zoom;
    spot.x = Math.round(x);
    spot.y = Math.round(y);
    this.el.style.left = `${spot.x / z}px`;
    this.el.style.top = `${spot.y / z}px`;
  }

  setPin(x, y) {
    const pin = this.pin;
    pin.x = Math.round(x);
    pin.y = Math.round(y);
  }

  togglePin() {
    const arrangement = this.arrangement, r = this.el.getBoundingClientRect(), key = this.key, pin = this.pin;
    if (pin) {
      if (pin.from) arrangement.spots[key] = pin.from;
      else if (pin.from === null) delete arrangement.spots[key];
      delete arrangement.pins[key];
      this.el.style.transform = '';
      this.el.classList.remove('rostrum-pinned');
    } else {
      this.el.classList.remove('rostrum-docked');
      arrangement.pins[key] = {x: Math.round(r.left), y: Math.round(r.top), from: this.spot ? {...this.spot} : null};
    }
    arrangement.save();
    this.rostrum.collect();
    if (pin) this.flyFrom(r);
  }

  /* animates from where it was held to its place, only transform moves */
  flyFrom(was) {
    const {el} = this, now = el.getBoundingClientRect();
    if (!el.animate || reducedMotion() || !now.width) return;
    const k = this.rostrum.camera.scale / this.zoom, moved = `translate(${(was.left - now.left) * k}px,${(was.top - now.top) * k}px) scale(${was.width / now.width})`;
    el.animate([{transform: moved, transformOrigin: '0 0'}, {transform: 'none', transformOrigin: '0 0'}], {duration: SLIDE_MS, easing: 'cubic-bezier(.2,.8,.2,1)'});
  }

  /* a height set by a person also remembers the content of that moment (c): content that grows later makes the object taller by the same */
  writeSize(width, height) {
    const sizes = this.arrangement.sizes, key = this.key, size = sizes[key] = sizes[key] || {}, z = size.z || 1;
    if (width !== undefined) size.w = Math.round(Math.max(MIN_WIDTH * z, width));
    if (height !== undefined) {
      size.h = Math.round(Math.max(MIN_HEIGHT * z, height));
      size.c = Math.round(this.heldHeight());
      this.grown = 0;
    }
  }

  /* the height of what the object holds outside the box that takes the height set by a person, or of all its content without such a box;
     in units of the table. Only reads: sizes of the layout, without the transforms of the camera */
  heldHeight() {
    const {el} = this, z = this.zoom, fill = /** @type {HTMLElement | null} */ (el.querySelector(':scope > .rostrum-fill')) || this.fillOf();
    let bottom = 0;
    for (const child of /** @type {HTMLElement[]} */ ([...el.children])) {
      if (child.offsetParent !== el || /^(absolute|fixed)$/.test(getComputedStyle(child).position)) continue;
      bottom = Math.max(bottom, child.offsetTop + child.offsetHeight);
    }
    const css = getComputedStyle(el);
    // a scrolling box takes what is left to it, its height is not content
    return (bottom + parseFloat(css.paddingBottom) + parseFloat(css.borderBottomWidth) - (fill ? fill.offsetHeight : 0)) * z;
  }

  /* the scale makes the whole object larger or smaller: the width and the height set by a person go with it, so its content keeps its layout */
  writeScale(wanted) {
    const sizes = this.arrangement.sizes, key = this.key, z = Math.max(LEAST_SCALE, Math.min(MOST_SCALE, wanted));
    const spot = this.raise(), size = sizes[key] = sizes[key] || {}, next = Math.abs(z - 1) < 0.015 ? 1 : Math.round(z * 100) / 100, k = next / (size.z || 1);
    if (size.w) size.w *= k;
    else spot.w *= k;
    if (size.h) size.h *= k;
    if (size.c) size.c *= k;
    this.grown *= k;
    size.z = next;
  }

  reset() {
    const {sizes, pins, spots, loose} = this.arrangement, key = this.key;
    delete sizes[key];
    delete pins[key];
    delete spots[key];
    delete loose[key];
    this.grown = 0;
    this.el.style.transform = '';
    this.el.classList.remove('rostrum-pinned');
    this.settled();
    this.rostrum.camera.apply();
  }

  dockBy(dy) {
    this.el.classList.toggle('rostrum-docked', dy > 0);
    const moved = dy > 0 ? `translate(0px,${dy}px)` : '';
    if (this.el.style.transform !== moved) this.el.style.transform = moved;
  }

  /* while carried it stands where it is seen and lies over everything */
  pickUp() {
    this.el.style.transform = '';
    this.el.classList.remove('rostrum-docked');
  }

  setLifted(on) {
    this.el.classList.toggle('rostrum-lifted', on);
  }

  setMenuOpen(on) {
    this.el.classList.toggle('rostrum-menu-open', on);
  }

  /* what the object remembers before an act that can be taken back */
  memory() {
    const {spot, size, pin} = this;
    return {spot: spot ? {...spot} : null, size: size ? {...size} : null, pin: pin ? {...pin} : null};
  }

  restore(memory) {
    const {spots, sizes, pins} = this.arrangement, key = this.key;
    for (const [part, value] of [[spots, memory.spot], [sizes, memory.size], [pins, memory.pin]]) {
      if (value) part[key] = value;
      else delete part[key];
    }
  }

  /* A tab lays its objects out in passes, each pass only writes or only reads, so the browser lays the page out once per pass
     This first pass writes what depends on no measurement */
  write({lane, span, row, level}, lanes) {
    const {el} = this, key = this.key, spot = key && this.spot, size = key && this.size, pin = key && this.pin;
    el.classList.add('rostrum-on-table');
    el.classList.toggle('rostrum-pinned', !!pin);
    const order = spot && spot.o ? String(spot.o) : '';
    if (el.style.getPropertyValue('--rostrum-order') !== order) el.style.setProperty('--rostrum-order', order);
    const z = (size && size.z) || 1, zoom = z === 1 ? '' : String(z);
    if (el.style.zoom !== zoom) el.style.zoom = zoom;
    let columns = spot ? spot.n : Math.max(1, Math.min(2, span || 2)), width = spot ? spot.w : lanes.width(columns);
    if (size && size.w) {
      // the least width is counted in pixels of the object itself, so an object made smaller by its scale is not laid out differently
      width = Math.max(MIN_WIDTH * z, size.w);
      if (!spot) columns = width > lanes.width(1) + 1 ? 2 : 1;
    }
    // content that overflowed one column at this width keeps two, otherwise the width would flip on every layout
    const free = !spot && !(size && size.w);
    if (free && columns === 1 && this.widenedAt === lanes.unit) {
      columns = 2;
      width = lanes.width(2);
    }
    const css = `${width / z}px`;
    if (el.style.width !== css) el.style.width = css;
    // a size set by a person is the size: the minimum and maximum of the site do not cut it
    const kept = this.rostrum.holds.heightOf(this);
    for (const [limit, side, value] of LIMITS) {
      const wanted = size && size[side] ? value : limit === 'min-height' && kept ? `${kept / z}px` : '';
      if (el.style.getPropertyValue(limit) === wanted) continue;
      if (wanted) el.style.setProperty(limit, wanted, 'important');
      else el.style.removeProperty(limit);
    }
    const height = size && size.h ? `${(size.h + this.grown) / z}px` : '';
    if (el.style.height !== height) {
      // an object made taller or lower gives its height to the box in it that scrolls, otherwise it scrolls itself
      const fill = height ? this.fillOf() : null;
      el.style.height = height;
      el.style.overflowY = height && !fill ? 'auto' : '';
      el.classList.toggle('rostrum-sized', !!fill);
      for (const old of el.querySelectorAll(':scope > .rostrum-fill')) if (old !== fill) old.classList.remove('rostrum-fill');
      if (fill) fill.classList.add('rostrum-fill');
    }
    return {lane, row, level: level || '', from: 0, columns, z, spot, free};
  }

  /* the box that takes the height a person gives the object, data-rostrum-fill or else the last child that scrolls */
  fillOf() {
    const {el} = this, named = el.querySelector(':scope > [data-rostrum-fill]');
    if (named) return /** @type {HTMLElement} */ (named);
    const scrolls = [...el.children].filter(child => /(auto|scroll)/.test(getComputedStyle(child).overflowY));
    return /** @type {HTMLElement | null} */ (scrolls.at(-1) || null);
  }

  /* true when a popup or its blur stands over the object, those reach past its edge without being its content */
  overlaid() {
    return [...this.el.querySelectorAll(this.rostrum.popups.selector)].some((/** @type {HTMLElement} */ overlay) => overlay.offsetWidth > 0);
  }

  /* second pass, a read, content wider than one column asks for two */
  wantsWider(state) {
    const {el} = this;
    return state.free && state.columns === 1 && el.scrollWidth > el.clientWidth + 4 && !this.overlaid();
  }

  widen(state, lanes) {
    state.columns = 2;
    this.widenedAt = lanes.unit;
    this.el.style.width = `${lanes.width(2) / state.z}px`;
  }

  /* third pass, a read of the final size */
  measure(state) {
    const {el} = this;
    state.wide = el.scrollWidth > el.clientWidth + FIGURE_OVER_RIM && (el.style.overflowX === 'auto' || !this.overlaid());
    state.w = el.offsetWidth * state.z;
    state.h = el.offsetHeight * state.z;
    const size = this.key && this.size;
    if (!size || !size.h) {
      this.grown = 0;
      return;
    }
    const held = this.heldHeight();
    if (size.c === undefined) {
      // a height saved before the engine remembered the content: content without a scrolling box of its own that does not fit in it
      // has grown since the person set the height
      size.c = Math.round(el.querySelector(':scope > .rostrum-fill') ? held : Math.min(held, size.h));
      this.arrangement.save();
    }
    const grown = Math.max(0, Math.round(held - size.c));
    if (grown !== this.grown) {
      this.grown = grown;
      state.regrown = true;
    }
    state.h = size.h + grown;
  }

  /* last pass, the object takes its slot in the lanes and is written to its place */
  place(state, lanes) {
    const {el} = this, {spot, z, columns, h} = state;
    // content that is still too wide scrolls inside the object, a smaller overflow may step over the rim
    if (el.style.overflowX !== (state.wide ? 'auto' : '')) {
      el.style.overflowX = state.wide ? 'auto' : '';
      // sideways a finger scrolls what is wider than the object, down it still moves the camera
      el.style.touchAction = state.wide ? 'pan-x' : '';
    }
    if (state.regrown) {
      const height = `${(this.size.h + this.grown) / z}px`;
      if (el.style.height !== height) el.style.height = height;
    }
    const slotH = spot ? spot.h : h, slot = lanes.take(state.lane, columns, slotH, state.row, state.from);
    const x = spot ? spot.x : slot.x, y = spot ? spot.y : slot.y, left = `${x / z}px`, top = `${y / z}px`;
    if (el.style.left !== left) el.style.left = left;
    if (el.style.top !== top) el.style.top = top;
    if (!spot) this.slot = {columns, height: slotH};
    this.slideFrom(x, y, h, !!spot);
    return {object: this, x, y, w: state.w, h, o: (spot && spot.o) || 0};
  }

  /* the height kept while the data were coming is let go, the data say how tall it is, see draw/holds.js */
  letHeightGo() {
    if (!(this.size && this.size.h)) this.el.style.removeProperty('min-height');
  }

  /* content above pushed it down or it grew, so it slides there, what the hand placed stays put */
  slideFrom(x, y, h, placedByHand) {
    const was = this.placedAt, {el} = this;
    this.placedAt = {x, y, h};
    if (!was || placedByHand || was.x !== x || (was.y === y && was.h === h) || el.matches('.rostrum-docked,.rostrum-pinned,.rostrum-lifted') || !this.rostrum.fx.struck(el)) return;
    const dy = was.y - y, dh = was.h - h;
    this.slide = {dy, dh, at: performance.now()};
    if (!el.animate || reducedMotion()) return;
    const timing = {duration: SLIDE_MS, easing: SLIDE_CURVE, delay: CONTENTS_AFTER_MS, fill: /** @type {FillMode} */ ('backwards')};
    if (dy) el.animate([{transform: `translateY(${dy / this.zoom}px)`}, {transform: 'translateY(0)'}], timing);
  }

  /* held to the lens it stands at its place in the frame at any height of the camera */
  holdToLens() {
    const pin = this.pin;
    if (!pin) return;
    const {x, y} = this.rostrum.camera.screenOrigin(), k = this.rostrum.camera.scale, {style} = this.el, z = this.zoom;
    const dx = (pin.x - x) * k / z - parseFloat(style.left), dy = (pin.y - y) * k / z - parseFloat(style.top), moved = `translate(${dx}px,${dy}px) scale(${k})`;
    if (this.el.style.transform !== moved) this.el.style.transform = moved;
  }
}
