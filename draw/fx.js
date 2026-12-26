/* How things appear, an object lights its outline, then its forms come from largest to smallest, then its words
   A later change runs only what differs, everything is compared with what was last shown */
import {Digits} from './digits.js';
import {reducedMotion} from '../lib/util.js';
import {writtenItems} from './writing.js';

const RAMP_MS = 560;
const LOOK_FLASH = 'color-mix(in oklch,var(--rostrum-glow) 24%,transparent)';
const CELL_FLASH = 'color-mix(in oklch,var(--rostrum-glow) 22%,transparent)';
const NO_FLASH = 'color-mix(in oklch,var(--rostrum-glow) 0%,transparent)';
// a page open for days must not remember every row it ever showed
const SEEN_MOST = 50000;
// places, headings, readings and charts are few, they are kept apart from the rows and cells of tables
const PLACES_MOST = 20000;
// the shapes of a chart weigh far more than a line of text
const PICTURES_MOST = 1000;
// when a whole table is rewritten only this many cells run their digits, more would force a layout on every frame
const DECODE_MOST = 40;
// timings of the parts of an object, counted from the moment its outline lights up
const FORMS_AT = 70;
const FORMS_SPAN = 280;
const FORM_MS = 260;
const WORDS_AT = 220;
const WORDS_STEP = 110;
const WORDS_LEAST_MS = 200;
const WORDS_MOST_MS = 520;
// a form with at least this area is wiped in from its edge, a smaller one fades in
const DRAWN_AREA = 40000;
// limits on what one object may do in one frame
const LOOK_AT_MOST = 700;
const FORMS_MOST = 140;
const WORDS_MOST = 900;
// with more siblings than this the position among them is left out of the key
const SLOTS_MOST = 200;
const LONE_MOST = 2;
// an object first seen while the camera moves fades in whole, writing it letter by letter would cost camera frames
const PASSING_MS = 260;
// a chart with new data morphs into the new picture
const MORPH_MS = 520;
const MORPH_EASE = 'cubic-bezier(.2,.8,.2,1)';
const SHAPES_MOST = 600;
// a chart that changes again this soon just shows the new picture, two pulses in a row read as a blink
const AGAIN_MS = 1500;

function inFrame(el) {
  const r = el.getBoundingClientRect();
  return r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth && r.width > 0;
}

/* tells what of an object a person can see now: what lies in the frame and in the open part of every box that scrolls or cuts
   A log or a long table holds hundreds of rows, writing the ones nobody sees cost more than all the rest
   On a flight places in the frame mean nothing yet, only the boxes count */
function sightOf(root, flying) {
  const whole = flying ? {left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity} : {left: 0, top: 0, right: innerWidth, bottom: innerHeight};
  const windows = new Map([[root.parentElement, whole]]);
  const windowOf = el => {
    if (!windows.has(el)) {
      const around = windowOf(el.parentElement);
      const r = getComputedStyle(el).overflow === 'visible' ? null : el.getBoundingClientRect();
      windows.set(el, r ? {left: Math.max(around.left, r.left), top: Math.max(around.top, r.top), right: Math.min(around.right, r.right), bottom: Math.min(around.bottom, r.bottom)} : around);
    }
    return windows.get(el);
  };
  return el => {
    const at = windowOf(el.parentElement), r = el.getBoundingClientRect();
    return r.bottom > at.top && r.top < at.bottom && r.right > at.left && r.left < at.right;
  };
}

function write(el, delay, duration = 460) {
  if (reducedMotion() || !el.animate) return;
  // no filter in this animation, clip-path and filter animated together crash the tab on its first 3D camera frame on Intel Iris Xe
  el.animate([
    {clipPath: 'inset(-6px 100% -6px -6px)'},
    {clipPath: 'inset(-6px 0% -6px -6px)', offset: 0.8},
    {clipPath: 'inset(-6px -6px -6px -6px)'}],
  {duration, delay, easing: 'cubic-bezier(.3,.6,.25,1)', fill: 'backwards'});
}

/* reads everything first and writes after, alternating would lay the chart out once per shape */
function draw(svg, delay) {
  if (reducedMotion()) return;
  const box = svg.getBoundingClientRect(), span = box.width || 1;
  const shapes = [...svg.querySelectorAll('path,polyline,line,rect,circle,text')].slice(0, 500).map(shape => {
    const style = getComputedStyle(shape), tag = shape.tagName.toLowerCase(), along = (shape.getBoundingClientRect().left - box.left) / span;
    const stroke = (tag === 'path' || tag === 'polyline') && style.fill === 'none' && style.stroke !== 'none' && style.strokeDasharray === 'none' && shape.getTotalLength ? shape.getTotalLength() : 0;
    const bar = tag === 'rect' && style.fill !== 'none' ? shape.getBBox() : null;
    return {shape, tag, along, stroke, opacity: style.opacity, bar: !!bar && bar.height > 2 && bar.width > 1.5};
  });
  for (const {shape, tag, along, stroke, opacity, bar} of shapes) {
    if (stroke > 12) {
      shape.animate([{strokeDasharray: `${stroke} ${stroke}`, strokeDashoffset: stroke}, {strokeDasharray: `${stroke} ${stroke}`, strokeDashoffset: 0}], {duration: 760, delay, easing: 'cubic-bezier(.45,.05,.2,1)', fill: 'backwards'});
    } else if (bar) {
      shape.style.transformBox = 'fill-box';
      shape.style.transformOrigin = '50% 100%';
      shape.animate([{transform: 'scaleY(0)'}, {transform: 'scaleY(1)'}], {duration: 520, delay: delay + along * 300, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards'});
    } else {
      shape.animate([{opacity: 0}, {opacity}], {duration: 320, delay: delay + (tag === 'circle' ? 520 : 80 + along * 240), fill: 'backwards'});
    }
  }
}

/* keys the shapes of a chart by colour and position within that colour, so a segment can be matched in the new picture */
function shapesOf(svg) {
  const turns = new Map(), out = new Map();
  for (const shape of [...svg.querySelectorAll('rect,path,circle')].slice(0, SHAPES_MOST)) {
    const tag = shape.tagName.toLowerCase(), paint = shape.getAttribute('fill') || shape.getAttribute('stroke') || shape.getAttribute('style') || '', kind = `${tag}|${paint}`, turn = turns.get(kind) || 0;
    turns.set(kind, turn + 1);
    const read = name => parseFloat(shape.getAttribute(name)) || 0;
    const form = tag === 'rect' ? {x: read('x'), y: read('y'), width: read('width'), height: read('height')} : tag === 'circle' ? {cx: read('cx'), cy: read('cy')} : {d: shape.getAttribute('d') || ''};
    out.set(`${kind}#${turn}`, {shape, form});
  }
  return {shapes: out, words: [...svg.querySelectorAll('text')].map(label => label.textContent)};
}

const samePath = (a, b) => a.replace(/[^A-Za-z]/g, '') === b.replace(/[^A-Za-z]/g, '');

const keyframe = form => (form.d !== undefined ? {d: `path("${form.d}")`} : Object.fromEntries(Object.entries(form).map(([name, value]) => [name, `${value}px`])));

/* returns false when the two pictures have too little in common to morph, only what changed moves */
function morph(svg, before, after) {
  const common = [...after.shapes.keys()].filter(key => before.shapes.has(key));
  if (common.length < Math.max(before.shapes.size, after.shapes.size) * 0.6) return false;
  for (const [key, {shape, form}] of after.shapes) {
    const was = before.shapes.get(key);
    if (!was) shape.animate([{opacity: 0}, {opacity: 1}], {duration: MORPH_MS});
    else if (JSON.stringify(was.form) !== JSON.stringify(form) && (form.d === undefined || samePath(was.form.d, form.d))) shape.animate([keyframe(was.form), keyframe(form)], {duration: MORPH_MS, easing: MORPH_EASE});
  }
  svg.querySelectorAll('text').forEach((label, i) => {
    if (label.textContent !== before.words[i]) label.animate([{opacity: 0.25}, {opacity: 1}], {duration: MORPH_MS});
  });
  return true;
}

/* What the effects remember, up to a limit. A key that is asked for or written becomes the youngest,
   so what the page still shows is forgotten last */
export class Recall {
  /** @param {number} most */
  constructor(most) {
    this.most = most;
    /** @type {Map<string, any>} */
    this.map = new Map();
  }

  get size() {
    return this.map.size;
  }

  /* asking for a known key counts as using it */
  has(key) {
    if (!this.map.has(key)) return false;
    this.set(key, this.map.get(key));
    return true;
  }

  get(key) {
    if (!this.map.has(key)) return undefined;
    const value = this.map.get(key);
    this.set(key, value);
    return value;
  }

  set(key, value) {
    this.map.delete(key);
    this.map.set(key, value);
    if (this.map.size <= this.most) return;
    let over = this.map.size - Math.floor(this.most * 0.8);
    for (const old of this.map.keys()) {
      if (over-- <= 0) break;
      this.map.delete(old);
    }
  }
}

/* true when the element paints something of its own, a surface, a frame or a line */
function isForm(el) {
  if (el.matches('tr,hr,button,input,select,textarea')) return true;
  if (el.matches('td,th,tbody,thead,table,svg,canvas')) return false;
  const style = getComputedStyle(el);
  return style.backgroundColor !== 'rgba(0, 0, 0, 0)' || style.backgroundImage !== 'none' || style.boxShadow !== 'none' ||
    style.borderTopWidth !== '0px' || style.borderBottomWidth !== '0px' || style.borderLeftWidth !== '0px' || style.borderRightWidth !== '0px';
}

/* the words of the title of an object show while its data are coming: the title itself, or the element in it that holds them */
export function titleOf(el) {
  const title = el.querySelector(':scope > :is(h1, h2, h3, summary)');
  if (!title || [...title.childNodes].some(node => node.nodeType === Node.TEXT_NODE && node.data.trim())) return title;
  return [...title.children].find(child => child.textContent.trim()) || title;
}

export class Fx {
  /** @param {import('../index.js').Rostrum} rostrum @param {import('./writing.js').Writing} writing */
  constructor(rostrum, writing) {
    this.rostrum = rostrum;
    this.writing = writing;
    this.selectors = rostrum.options.fx;
    this.seen = new Recall(PLACES_MOST);
    // the rows and cells of tables, thousands of them over a long session
    this.cells = new Recall(SEEN_MOST);
    this.born = new WeakMap();
    this.digits = new Digits();
    this.queue = new Set();
    this.queued = 0;
    // elements that held something when drawn, what comes into them later is a repaint
    this.drawn = new WeakSet();
    this.pictures = new Recall(PICTURES_MOST);
    this.animatedAt = new Recall(PICTURES_MOST);
    /** @type {Map<Element, Map<string, Map<Element, number>>> | null} the places nth() found, kept for one flush of changes */
    this.places = null;
    this.watch();
  }

  hasLit(el) {
    return el.classList.contains('rostrum-lit');
  }

  /* How far the light of an object has come on, from 0 to 1, rising to its level without overshoot */
  rampOf(owner, clock) {
    const born = owner && this.born.get(owner);
    if (born === undefined || born === null) return owner && !reducedMotion() ? 0 : 1;
    const t = (clock - born) / RAMP_MS;
    if (t >= 1) return 1;
    if (t <= 0) return 0.0001;
    return 1 - (1 - t) ** 3;
  }

  /* during a flight the light waits until the camera is about to settle */
  untilLanding() {
    const {flight} = this.rostrum;
    return flight ? Math.max(0, flight.endsAt - performance.now() - 420) : 0;
  }

  struck(el) {
    return this.born.has(el);
  }

  /* lights the outline only, the contents come with ignite */
  strike(el) {
    if (!this.born.has(el)) this.born.set(el, performance.now() + this.untilLanding());
    this.rostrum.scene.request();
  }

  /* an object that went away and comes back is drawn as the first time */
  forget(el) {
    el.classList.remove('rostrum-lit');
    this.born.delete(el);
  }

  /* shows an object for the first time, one that waits for its data only letThrough can show, lag puts its contents off by this many ms */
  ignite(el, letThrough = false, lag = 0) {
    if (this.hasLit(el)) return;
    if (!letThrough && this.rostrum.holds.keeps(el)) return;
    el.classList.add('rostrum-lit');
    this.strike(el);
    if (this.rostrum.camera.moving && !this.rostrum.flight) {
      this.show(el, 0, false, true);
      if (el.animate && !reducedMotion()) el.animate([{opacity: 0}, {opacity: 1}], {duration: PASSING_MS, easing: 'ease-out'});
      return;
    }
    this.show(el, this.untilLanding() + lag, true);
  }

  readingKey(cell) {
    const label = cell.querySelector(this.selectors.reading.label);
    return `r|${this.scope(cell)}|${label ? label.textContent : ''}`;
  }

  /* lone means only a few figures changed, then a light under each shows where */
  reading(cell, delay, quiet, index, lone) {
    const v = cell.querySelector(this.selectors.reading.value);
    if (!v) return;
    this.digits.settle(v);
    const key = this.readingKey(cell), before = this.seen.get(key), now = v.textContent;
    this.seen.set(key, now);
    if (quiet || before === now) return;
    if (before === undefined) {
      this.digits.run(v, delay + index * 34, 620);
      return;
    }
    this.digits.run(v, 0, 520, before);
    if (v.animate) v.animate([{filter: 'brightness(2)'}, {filter: 'brightness(1)'}], {duration: 760, easing: 'ease-out'});
    if (lone) this.rostrum.pointAt(cell);
  }

  /* a key for what is shown, so objects of a site without ids do not share remembered values */
  scope(el) {
    const owner = el.closest('.rostrum-on-table');
    return `${owner ? this.rostrum.keyOf(owner) : ''}|${(el.closest('[id]') || {}).id || ''}`;
  }

  /* the place of el among its like in the object, a flush of many rows looks for them once */
  nth(el, selector) {
    const owner = el.closest('.rostrum-on-table');
    if (!owner) return 0;
    const known = this.places && this.places.get(owner) || new Map();
    if (this.places) this.places.set(owner, known);
    if (!known.has(selector)) known.set(selector, new Map([...owner.querySelectorAll(selector)].map((one, i) => [one, i])));
    return known.get(selector).get(el) ?? -1;
  }

  table(table, delay, quiet) {
    const key = this.tableKey(table), first = !this.seen.has(key);
    // rows that begin alike are told apart by their number
    const alike = new Map();
    let changed = 0;
    this.seen.set(key, 1);
    [...table.querySelectorAll('tbody tr')].slice(0, 120).forEach((row, r) => {
      const cells = [...row.children], begins = cells[0] ? cells[0].textContent.trim().slice(0, 48) : String(r), n = alike.get(begins) || 0;
      alike.set(begins, n + 1);
      const rowKey = `${key}|${begins}#${n}`, known = this.cells.has(rowKey);
      this.cells.set(rowKey, 1);
      if (!quiet && row.animate && !known) {
        if (first) {
          if (r < 18) row.animate([{opacity: 0}, {opacity: 1}], {duration: 280, delay: delay + r * 24, fill: 'backwards'});
        } else row.animate([{backgroundColor: LOOK_FLASH}, {backgroundColor: NO_FLASH}], {duration: 1100, easing: 'ease-out'});
      }
      cells.forEach((cell, c) => {
        this.digits.settle(cell);
        const cellKey = `${rowKey}|${c}`, before = this.cells.get(cellKey), now = cell.textContent;
        this.cells.set(cellKey, now);
        if (quiet || before === undefined || before === now || !/\d/.test(now)) return;
        if (++changed <= DECODE_MOST) this.digits.run(cell, 0, 420, before);
        if (cell.animate) cell.animate([{backgroundColor: CELL_FLASH}, {backgroundColor: NO_FLASH}], {duration: 900, easing: 'ease-out'});
      });
    });
  }

  writeIn(el) {
    write(el, 0, 320);
  }

  /* True for a place in an object that has never held anything, what comes there is drawn
     What a repaint puts in a known place is only compared */
  isNewPlace(root) {
    const table = root.closest('table');
    if (table && this.seen.has(this.tableKey(table))) return false;
    if (root.parentElement && this.drawn.has(root.parentElement)) return false;
    const parent = root.parentElement, at = parent && parent.childElementCount <= SLOTS_MOST ? [...parent.children].indexOf(root) : 0;
    const key = `s|${this.scope(root)}|${root.tagName}|${at}`, known = this.seen.has(key);
    this.seen.set(key, 1);
    return !known;
  }

  tableKey(table) {
    return `t|${this.scope(table)}|${this.nth(table, 'table')}`;
  }

  /* the forms of something new from the largest, then its words, on one timeline */
  draft(root, delay, first = false) {
    if (reducedMotion()) return;
    const all = [], walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
    while (all.length < LOOK_AT_MOST && walker.nextNode()) all.push(/** @type {any} */ (walker.currentNode));
    const titled = root.matches('.rostrum-waiting') ? titleOf(root) : null;
    // a skeleton may hold a placeholder when its object lights up, so the data replacing it still get drawn
    if (!first || this.rostrum.holds.isFilled(root)) for (const el of [root, ...all]) if (el.childNodes.length) this.drawn.add(el);
    const inSight = sightOf(root, !!this.rostrum.flight), sights = new Map();
    const canSee = el => {
      if (!sights.has(el)) sights.set(el, el === root || inSight(el));
      return sights.get(el);
    };
    const inside = all.filter(el => el !== titled && !el.ownerSVGElement && el.offsetWidth && canSee(el) && isForm(el));
    if (!root.matches('.rostrum-on-table') && isForm(root)) inside.unshift(root);
    const forms = inside.map(el => ({el, area: el.offsetWidth * el.offsetHeight})).sort((a, b) => b.area - a.area).slice(0, FORMS_MOST);
    forms.forEach(({el, area}, rank) => {
      const at = delay + FORMS_AT + FORMS_SPAN * rank / forms.length;
      if (area >= DRAWN_AREA) write(el, at, FORM_MS + 160);
      else el.animate([{opacity: 0}, {opacity: 1}], {duration: FORM_MS, delay: at, easing: 'ease-out', fill: 'backwards'});
    });
    if (!this.writing.available) return;
    const bySize = new Map(), sizes = new Map();
    let words = 0;
    for (const item of writtenItems(root)) {
      if (words === WORDS_MOST) break;
      const parent = (item.node || item.mark).parentElement;
      if (parent === titled || !canSee(parent) || parent.closest('svg,style,script,textarea')) continue;
      if (!sizes.has(parent)) sizes.set(parent, Math.round(parseFloat(getComputedStyle(parent).fontSize) * this.rostrum.objectOf(parent.closest('.rostrum-on-table')).zoom));
      const size = sizes.get(parent);
      if (!bySize.has(size)) bySize.set(size, []);
      bySize.get(size).push(item);
      words++;
    }
    const now = performance.now();
    this.writing.schedule([...bySize.keys()].sort((a, b) => b - a).map((size, rank) => {
      const nodes = bySize.get(size), total = nodes.reduce((sum, item) => sum + item.size, 0);
      return {root, nodes, total, span: Math.max(WORDS_LEAST_MS, Math.min(WORDS_MOST_MS, total * 1.2)), start: now + delay + WORDS_AT + rank * WORDS_STEP};
    }));
  }

  show(root, delay, first = false, passing = false) {
    const {reading} = this.selectors;
    root = root.closest(reading.cell) || root;
    const owner = root.closest('.rostrum-on-table');
    if (!owner || !this.hasLit(owner)) return;
    const seen = !passing && (first || inFrame(root)), fresh = this.isNewPlace(root) || first, quiet = !seen || fresh;
    const cells = root.matches(reading.cell) ? [root] : [...root.querySelectorAll(reading.cell)];
    this.compareHeads(root, delay, quiet);
    const changed = cells.filter(cell => {
      const v = cell.querySelector(reading.value), before = this.seen.get(this.readingKey(cell));
      return v && before !== undefined && before !== v.textContent;
    }).length;
    cells.forEach((cell, i) => this.reading(cell, delay, quiet, i, changed <= LONE_MOST));
    (root.matches('table') ? [root] : [...root.querySelectorAll('table')].slice(0, 8)).forEach(table => this.table(table, delay, quiet));
    this.comparePictures(root, delay, seen, quiet);
    if (seen && fresh) {
      this.draft(root, delay, first);
      cells.slice(0, DECODE_MOST).forEach((cell, i) => {
        const v = cell.querySelector(reading.value);
        if (v) this.digits.run(v, delay + WORDS_AT + i * 20, 620);
      });
    }
  }

  compareHeads(root, delay, quiet) {
    const {heads, reading} = this.selectors;
    const found = !heads ? [] : root.matches(heads) ? [root] : [...root.querySelectorAll(heads)].slice(0, 60);
    found.forEach((head, i) => {
      if (head.closest(reading.cell)) return;
      const key = `h|${this.scope(head)}|${head.textContent.trim().slice(0, 60)}`;
      if (this.seen.has(key)) return;
      this.seen.set(key, 1);
      if (!quiet) write(head, delay + i * 22);
    });
  }

  comparePictures(root, delay, seen, quiet) {
    const pictures = root.matches('svg,canvas') ? [root] : [...root.querySelectorAll('svg,canvas')];
    pictures.forEach((picture, i) => {
      if (picture.closest(this.selectors.chartSkip)) return;
      const box = picture.getBoundingClientRect();
      if (box.width < 80 || box.height < 30) return;
      const key = `c|${this.scope(picture)}|${this.nth(picture, 'svg,canvas')}|${i}`, drawn = picture.tagName === 'svg' ? picture.innerHTML : null, signature = drawn === null ? 'canvas' : drawn.length + drawn.slice(-160), before = this.seen.get(key);
      this.seen.set(key, signature);
      if (before === signature) return;
      const was = this.pictures.get(key), now = picture.tagName === 'svg' ? shapesOf(picture) : null;
      if (now) this.pictures.set(key, now);
      if (!seen) return;
      if (before === undefined) {
        this.animatedAt.set(key, performance.now() + delay);
        if (picture.tagName === 'svg') draw(picture, delay + FORMS_AT);
        else if (picture.animate && !reducedMotion()) picture.animate([{opacity: 0}, {opacity: 1}], {duration: 760, delay: delay + FORMS_AT, easing: 'ease-out', fill: 'backwards'});
        return;
      }
      if (quiet || !picture.animate || reducedMotion() || performance.now() - (this.animatedAt.get(key) ?? -Infinity) < AGAIN_MS) return;
      this.animatedAt.set(key, performance.now());
      if (!(was && now && morph(picture, was, now))) picture.animate([{opacity: 0.45}, {opacity: 1}], {duration: 420, easing: 'ease-out'});
    });
  }

  stop() {
    this.watcher.disconnect();
    cancelAnimationFrame(this.queued);
    this.digits.stop();
  }

  watch() {
    this.watcher = new MutationObserver(records => {
      for (const record of records) {
        if (record.addedNodes.length) for (const node of record.addedNodes) this.queue.add(node.nodeType === 1 ? node : record.target);
      }
      if (this.queue.size && !this.queued) {
        this.queued = requestAnimationFrame(() => {
          this.queued = 0;
          // a card of unfold.js and a popup (a calendar, a menu) appear their own way, what is drawn in them is not drawn again here
          const roots = new Set([...this.queue].filter(el => el.isConnected && !el.closest('.rostrum-tip-source,.rostrum-unfold,[data-rostrum-popup]')));
          this.queue = new Set();
          // keeps only the topmost changed elements, walking up the parents stays linear on a table of 20000 new rows
          const topmost = el => {
            for (let n = el.parentElement; n; n = n.parentElement) if (roots.has(n)) return false;
            return true;
          };
          this.places = new Map();
          try {
            [...roots].filter(topmost).forEach(el => this.show(el, 0, false, !!this.rostrum.flight));
          } finally {
            this.places = null;
          }
        });
      }
    });
    this.watcher.observe(this.rostrum.plane, {childList: true, subtree: true});
  }
}
