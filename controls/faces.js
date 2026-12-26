/* Faces of the sliders drawn on a canvas, the range inputs under them still take the pointer, the keys and the events
   lens: a ruler with a lens that rides on the value and spreads the marks and the numbers under it, so the values near it read one by one;
   a span keeps its lens on the bound in hand, under the pointer, or the one that moved last
   shape: the slider lies on the spread of the data it cuts, given as counts of equal bins from min to max in data-rostrum-shape;
   what it keeps is lit and counted (above the value, or below with data-rostrum-keep="below", between the bounds of a span),
   and the pointer shows what another cut would keep before the press; the bars grow as the root of the count, as its log with data-rostrum-log */
import {clamp, digitsOf, FRAME_MS, reducedMotion, wallClock} from '../lib/util.js';

export const sliderDigits = (input, span) => Math.max(digitsOf(input.step || 1, span), digitsOf(input.min || input.getAttribute('value') || 0));

export const FACE_LOOKS = ['lens', 'shape', 'scale'];
// room at both ends of the ruler for half a number, the input under the face leaves it out too, so the value under the pointer is the one drawn there
const FACE_EDGE = 12;
// the lens spreads the marks over this many pixels each way (one sigma of a bell), this share of the width within these bounds,
// its middle as much as this many times plus one, before the rest of its side closes up to make room
const LENS_SHARE = 0.045;
const LENS_LEAST = 10;
const LENS_MOST = 26;
const LENS_POWER = 3;
// the glass of the lens covers this many sigmas each way
const GLASS_SIGMAS = 1.8;
const SQRT_HALF_PI = Math.sqrt(Math.PI / 2);
// a value that jumps (a click, a key) is reached by this share of what is left in every frame of a 60 Hz display
const GLIDE = 0.3;
// a numbered mark at least every this many pixels
const MAJOR_PX = 64;
// fine marks stand at least this far apart on a ruler with no lens
const CLOSEST_PX = 5;
// a bar of a shape is at least this wide, finer bins are joined for drawing
const BAR_PX = 8;

/* The bars a shape draws: bins finer than the pixels, such as one bin for every step of the slider so that what a cut keeps is counted
   exactly, are joined into bars of about BAR_PX each. A bar stands for what a bar of the common width would hold, its count scaled
   by its width, so a bar that joins one bin more than its neighbour stands no higher and a thin tail reads as it would in wide bins;
   what a cut keeps is still counted from the bins themselves */
export function barsOf(counts, columns) {
  if (counts.length <= columns) return counts.map((n, i) => ({from: i, to: i + 1, level: n}));
  const width = counts.length / Math.max(1, columns);
  return Array.from({length: Math.max(1, columns)}, (_, g) => {
    const from = Math.floor((g * counts.length) / columns), to = Math.floor(((g + 1) * counts.length) / columns);
    let sum = 0;
    for (let i = from; i < to; i++) sum += counts[i];
    return {from, to, level: (sum * width) / Math.max(1, to - from)};
  });
}

/* the error function, Abramowitz and Stegun 7.1.26, closer than 1.5e-7 */
function erf(x) {
  const t = 1 / (1 + 0.3275911 * Math.abs(x));
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return x < 0 ? -y : y;
}

/* Where each place of a ruler stands under a lens on the focus, all as shares of the ruler from 0 to 1
   the ruler is stretched by a bell around the focus and each side is then closed up evenly to its own length,
   so the focus and both ends stay put and nothing bunches up; a side too short to spread is left almost as it is
   at(u) is the place under the lens, grow(u) how much wider the marks there stand than without it */
export function lensWarp(focus, sigma, power = LENS_POWER) {
  const G = u => sigma * SQRT_HALF_PI * erf((u - focus) / (sigma * Math.SQRT2));
  const left = focus - power * G(0), right = 1 - focus + power * G(1);
  const bell = u => 1 + power * Math.exp(-((u - focus) ** 2) / (2 * sigma * sigma));
  return {
    at: u => (u <= focus ? (left > 0 ? (focus * (u + power * (G(u) - G(0)))) / left : 0) : focus + ((1 - focus) * (u - focus + power * G(u))) / right),
    grow: u => bell(u) * (u <= focus ? (left > 0 ? focus / left : 1) : (1 - focus) / right),
  };
}

/* a step of 1, 2 or 5 times a power of ten near the rough one */
export function niceStep(rough) {
  const power = 10 ** Math.floor(Math.log10(rough)), f = rough / power;
  return Number(((f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * power).toPrecision(12));
}


/* the count kept between two values, the bins are equal and cover min..max, a bin cut in part counts its share */
export function keptCount(counts, min, max, a, b) {
  const width = (max - min) / counts.length;
  let kept = 0;
  counts.forEach((n, i) => {
    const lo = min + i * width;
    kept += n * clamp((Math.min(lo + width, b) - Math.max(lo, a)) / width, 0, 1);
  });
  return kept;
}

/* the counts of data-rostrum-shape, parted by spaces or commas, null when there are none */
export function readShape(text) {
  if (!text || !text.trim()) return null;
  const counts = text.trim().split(/[\s,]+/).map(Number);
  if (counts.some(n => !Number.isFinite(n) || n < 0)) throw new Error(`data-rostrum-shape is not a list of counts: "${text.slice(0, 80)}"`);
  return counts;
}

const corners = (c, x, y, w, h, arm) => {
  for (const [cx, cy, dx, dy] of [[x, y, 1, 1], [x + w, y, -1, 1], [x, y + h, 1, -1], [x + w, y + h, -1, -1]]) {
    c.fillRect(dx > 0 ? cx : cx - arm, dy > 0 ? cy : cy - 1, arm, 1);
    c.fillRect(dx > 0 ? cx : cx - 1, dy > 0 ? cy : cy - arm, 1, arm);
  }
};

export class SliderFace {
  /** @param {HTMLElement} host the strip of a scrubber or the host of a span @param {HTMLInputElement[]} inputs @param {string} look */
  constructor(host, inputs, look) {
    this.host = host;
    this.inputs = inputs;
    this.look = look;
    // the data of a scrubber is on its input, of a span on its host
    this.source = inputs.length > 1 ? host : inputs[0];
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'rostrum-scrubber-face';
    this.canvas.setAttribute('aria-hidden', 'true');
    host.prepend(this.canvas);
    this.shown = this.values();
    this.active = 0;
    /** @type {number | null} */
    this.pointer = null;
    this.frame = 0;
    this.glide = 0;
    this.glideAt = 0;
    this.shapeText = null;
    /** @type {number[] | null} */
    this.counts = null;
    new ResizeObserver(() => this.draw()).observe(this.canvas);
    new MutationObserver(() => this.draw()).observe(this.source, {attributes: true, attributeFilter: ['data-rostrum-shape', 'data-rostrum-label', 'data-rostrum-keep', 'data-rostrum-kept', 'data-rostrum-log', 'data-rostrum-numbers', 'data-rostrum-ticks']});
    host.addEventListener('pointermove', e => {
      this.pointer = e.clientX;
      if (inputs.length > 1 && !host.hasAttribute('data-held')) this.active = this.nearest(e.clientX);
      this.draw();
    });
    host.addEventListener('pointerleave', () => {
      this.pointer = null;
      this.draw();
    });
    inputs.forEach((input, i) => {
      input.addEventListener('input', () => { this.active = i; });
      input.addEventListener('focus', () => {
        this.active = i;
        this.draw();
      });
      input.addEventListener('blur', () => this.draw());
    });
  }

  values() {
    return this.inputs.map(input => Number(input.value));
  }

  range() {
    const first = this.inputs[0], min = Number(first.min || 0), most = Number(first.max || 100), max = most > min ? most : min + 1;
    return {min, max, digits: sliderDigits(first, max - min)};
  }

  /* the value under a point of the screen, on the ruler the face draws */
  valueAt(clientX) {
    const box = this.canvas.getBoundingClientRect(), scale = box.width / (this.canvas.clientWidth || 1), {min, max} = this.range();
    const share = clamp((clientX - box.left - FACE_EDGE * scale) / (box.width - 2 * FACE_EDGE * scale), 0, 1);
    return min + share * (max - min);
  }

  nearest(clientX) {
    const at = this.valueAt(clientX), values = this.values();
    return Math.abs(at - values[0]) <= Math.abs(at - values[1]) ? 0 : 1;
  }

  /* a value set from the page or a key glides there, a value in the hand is drawn where it is */
  update() {
    const values = this.values(), {min, max} = this.range();
    cancelAnimationFrame(this.glide);
    if (this.host.hasAttribute('data-held') || reducedMotion() || !this.canvas.width) {
      this.glide = 0;
      this.shown = values;
      this.draw();
      return;
    }
    // a new value under way goes on in the time of the glide, the first step is that of one frame
    if (!this.glide) this.glideAt = 0;
    const step = now => {
      const share = 1 - (1 - GLIDE) ** ((this.glideAt ? now - this.glideAt : FRAME_MS) / FRAME_MS);
      this.glideAt = now;
      let moving = false;
      this.shown = this.shown.map((was, i) => {
        const left = values[i] - was;
        if (Math.abs(left) < (max - min) * 1e-4) return values[i];
        moving = true;
        return was + left * share;
      });
      this.paint();
      this.glide = moving ? requestAnimationFrame(step) : 0;
    };
    this.glide = requestAnimationFrame(step);
  }

  draw() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.paint();
    });
  }

  tokens() {
    const style = getComputedStyle(this.host), token = name => style.getPropertyValue(name).trim();
    return {ink: token('--rostrum-ink'), mut: token('--rostrum-mut'), glow: token('--rostrum-glow'), hair: token('--rostrum-hair'), strong: token('--rostrum-hair-strong'),
      mono: token('--rostrum-mono'), near: this.host.matches(':hover, :focus-within, [data-held]')};
  }

  /* the data of a shape, read again only when its text changes, a text that is no data is said once and the lens is drawn */
  shape() {
    if (this.look !== 'shape') return null;
    const text = this.source.dataset.rostrumShape || '';
    if (text === this.shapeText) return this.counts;
    this.shapeText = text;
    try {
      this.counts = readShape(text);
      if (!this.counts) console.warn(`${wallClock()} rostrum: a slider with the look shape has no data-rostrum-shape, the lens is drawn until it gets one`);
    } catch (error) {
      console.warn(`${wallClock()} rostrum: ${error.message}, the lens is drawn`);
      this.counts = null;
    }
    return this.counts;
  }

  paint() {
    const canvas = this.canvas, w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    const ratio = Math.min(2, devicePixelRatio || 1), width = Math.round(w * ratio), height = Math.round(h * ratio);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const c = canvas.getContext('2d');
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    c.clearRect(0, 0, w, h);
    const t = this.tokens(), counts = this.shape();
    if (counts) this.paintShape(c, w, h, t, counts);
    else if (this.look === 'scale') this.paintScale(c, w, h, t);
    else this.paintLens(c, w, h, t);
  }

  /* the numbered marks of the ruler and the fine ones between, by the width there is */
  marks(w, min, max) {
    const span = max - min, perUnit = (w - 2 * FACE_EDGE) / span;
    const major = niceStep(span / Math.max(2, Math.floor((w - 2 * FACE_EDGE) / MAJOR_PX)));
    let minor = major / 10;
    for (const part of [5, 2, 1]) if (minor * perUnit < CLOSEST_PX) minor = major / part;
    return {major, minor};
  }

  label(c, t, text, taken, y) {
    if (!text) return;
    c.font = `400 9px ${t.mono}`;
    const width = c.measureText(text.toUpperCase()).width;
    const left = FACE_EDGE - 4, right = this.canvas.clientWidth - FACE_EDGE + 4 - width;
    const free = x => taken.every(([a, b]) => x + width + 6 < a || x - 6 > b);
    const x = free(left) ? left : free(right) ? right : null;
    if (x === null) return;
    c.textAlign = 'left';
    c.fillStyle = t.mut;
    c.fillText(text.toUpperCase(), x, y);
  }

  paintLens(c, w, h, t) {
    const {min, max, digits} = this.range(), span = max - min, length = w - 2 * FACE_EDGE, share = v => clamp((v - min) / span, 0, 1);
    const focus = share(this.shown[clamp(this.active, 0, this.shown.length - 1)]);
    const sigma = clamp(w * LENS_SHARE, LENS_LEAST, LENS_MOST) / length, lens = lensWarp(focus, sigma);
    const place = v => FACE_EDGE + lens.at(share(v)) * length, peak = Math.max(1.001, lens.grow(focus)), field = this.host.hasAttribute('data-rostrum-field');
    const base = Math.round(h * 0.5), top = 1;
    // the glass of the lens lies under the marks and ends at the ends of the ruler, a lens at an end has glass on one side only
    const from = clamp(FACE_EDGE + lens.at(clamp(focus - GLASS_SIGMAS * sigma, 0, 1)) * length, 1, w - 1);
    const to = clamp(FACE_EDGE + lens.at(clamp(focus + GLASS_SIGMAS * sigma, 0, 1)) * length, 1, w - 1);
    c.globalAlpha = t.near ? 0.09 : 0.05;
    c.fillStyle = t.glow;
    c.fillRect(from, top, to - from, h - 2 * top);
    c.globalAlpha = 1;
    c.fillStyle = t.near ? t.ink : t.strong;
    corners(c, Math.round(from), top, Math.round(to - from), h - 2 * top - 1, 5);
    // the rail and its lit stretch, from the start to the value, or between the bounds of a span
    const [a, b] = this.shown.length > 1 ? this.shown : [min, this.shown[0]];
    c.fillStyle = t.hair;
    c.fillRect(FACE_EDGE, base, length, 1);
    c.save();
    c.shadowColor = t.glow;
    c.shadowBlur = 6;
    c.fillStyle = t.glow;
    c.fillRect(place(a), base - 0.5, Math.max(0, place(b) - place(a)), 2);
    c.restore();
    // the marks, longer, brighter and numbered more often under the lens; a number under a needle would repeat its value, it is left out
    const {major, minor} = this.marks(w, min, max), under = this.shown.map(place);
    c.textAlign = 'center';
    let lastRight = -Infinity;
    for (let k = Math.ceil(min / minor - 1e-9); k * minor <= max + minor * 1e-6; k++) {
      const v = Number((k * minor).toPrecision(12)), x = place(v), near = clamp((lens.grow(share(v)) - 1) / (peak - 1), 0, 1);
      const whole = Math.abs(v / major - Math.round(v / major)) < 1e-6, half = Math.abs((2 * v) / major - Math.round((2 * v) / major)) < 1e-6;
      const lit = v >= a - 1e-9 && v <= b + 1e-9;
      c.fillStyle = lit ? t.glow : t.mut;
      c.globalAlpha = lit ? 0.55 + near * 0.45 : 0.3 + near * 0.55;
      c.fillRect(Math.round(x * 2) / 2 - 0.5, base + 2, 1, (whole ? 7 : half ? 5 : 3) * (1 + near * 0.5));
      if (whole || near > 0.45) {
        const text = v.toFixed(whole ? digitsOf(major) : digitsOf(minor)).replace(/^-0(\.0+)?$/, '0');
        c.font = `${whole ? 500 : 400} ${Math.round(9 + near * 3)}px ${t.mono}`;
        const halfWidth = c.measureText(text).width / 2;
        if (x - halfWidth > lastRight + 4 && (field || under.every(at => Math.abs(at - x) > halfWidth + 1))) {
          c.fillStyle = t.ink;
          c.globalAlpha = 0.45 + near * 0.55;
          c.fillText(text, x, base + 15 + near * 3);
          lastRight = x + halfWidth;
        }
      }
    }
    c.globalAlpha = 1;
    // the needles and their values above them, two values that would touch move apart
    c.font = `500 11px ${t.mono}`;
    const needles = this.shown.map(v => {
      const text = v.toFixed(digits);
      return {x: place(v), text, width: c.measureText(text).width};
    });
    const textX = this.spread(needles.map(n => n.x), needles, w);
    c.save();
    c.shadowColor = t.glow;
    c.shadowBlur = 7;
    c.fillStyle = t.ink;
    needles.forEach((needle, i) => {
      c.fillRect(needle.x - 0.75, 12, 1.5, base + 8 - 12);
      // a field of the slider says the value, it is not written twice
      if (!field) c.fillText(needle.text, textX[i], 10);
    });
    c.restore();
    this.label(c, t, this.source.dataset.rostrumLabel, field ? [] : needles.map((n, i) => [textX[i] - n.width / 2, textX[i] + n.width / 2]), 9);
  }

  /* scale: a rail with a measured scale under it, the marks up to the value lit, a needle with a head and the value right over it;
     data-rostrum-ticks sets how many marks stand between the ends, data-rostrum-numbers writes the numbers of the scale under it,
     under the pointer a reticle of four corners closes round the needle */
  paintScale(c, w, h, t) {
    const {min, max, digits} = this.range(), span = max - min, length = w - 2 * FACE_EDGE, place = v => FACE_EDGE + clamp((v - min) / span, 0, 1) * length;
    const base = 22, numbers = this.source.hasAttribute('data-rostrum-numbers'), field = this.host.hasAttribute('data-rostrum-field');
    const [a, b] = this.shown.length > 1 ? this.shown : [min, this.shown[0]];
    c.fillStyle = t.near ? t.strong : t.hair;
    c.fillRect(FACE_EDGE, base, length, 1);
    c.save();
    c.shadowColor = t.glow;
    c.shadowBlur = 6;
    c.fillStyle = t.glow;
    c.fillRect(place(a), base - 0.5, Math.max(0, place(b) - place(a)), 2);
    c.restore();
    // the marks: so many between the ends when the page asks, else every round step there is room for
    const asked = this.source.dataset.rostrumTicks, count = asked === undefined ? null : Math.max(0, Number(asked) || 0);
    const {major, minor} = this.marks(w, min, max);
    const marks = [];
    if (count !== null) for (let i = 0; i <= count + 1; i++) marks.push({v: min + (span * i) / (count + 1), whole: true});
    else for (let k = Math.ceil(min / minor - 1e-9); k * minor <= max + minor * 1e-6; k++) {
      const v = Number((k * minor).toPrecision(12));
      marks.push({v, whole: Math.abs(v / major - Math.round(v / major)) < 1e-6});
    }
    const under = this.shown.map(place);
    c.textAlign = 'center';
    c.font = `400 9px ${t.mono}`;
    let lastRight = -Infinity;
    for (const {v, whole} of marks) {
      const x = place(v), lit = v >= a - 1e-9 && v <= b + 1e-9;
      c.fillStyle = lit ? t.glow : t.mut;
      c.globalAlpha = lit ? 0.85 : 0.45;
      c.fillRect(Math.round(x * 2) / 2 - 0.5, base + 2, 1, whole ? 6 : 3);
      if (numbers && whole) {
        const text = (count !== null ? v.toFixed(digits) : v.toFixed(digitsOf(major))).replace(/^-0(\.0+)?$/, '0');
        const halfWidth = c.measureText(text).width / 2;
        if (x - halfWidth > lastRight + 4 && (field || under.every(at => Math.abs(at - x) > halfWidth + 1))) {
          c.fillStyle = t.ink;
          c.globalAlpha = lit ? 0.8 : 0.5;
          c.fillText(text, x, base + 19);
          lastRight = x + halfWidth;
        }
      }
    }
    c.globalAlpha = 1;
    // the needles with their heads, and the value right over each, unless a field of the slider says it
    c.font = `500 11px ${t.mono}`;
    const texts = this.shown.map(v => {
      const text = v.toFixed(digits);
      return {text, width: c.measureText(text).width};
    });
    const textX = this.spread(under, texts, w);
    c.save();
    c.shadowColor = t.glow;
    c.shadowBlur = 6;
    c.fillStyle = t.ink;
    under.forEach((x, i) => {
      c.beginPath();
      c.moveTo(x - 3.5, 12);
      c.lineTo(x + 3.5, 12);
      c.lineTo(x, 16);
      c.closePath();
      c.fill();
      c.fillRect(x - 0.5, 16, 1, base + 8 - 16);
      if (!field) c.fillText(texts[i].text, textX[i], 10);
    });
    c.restore();
    if (t.near) {
      c.fillStyle = t.ink;
      const x = under[clamp(this.active, 0, under.length - 1)];
      corners(c, Math.round(x - 7), 11, 14, base + 12 - 11, 3);
    }
    this.label(c, t, this.source.dataset.rostrumLabel, field ? [] : texts.map((n, i) => [textX[i] - n.width / 2, textX[i] + n.width / 2]), 9);
  }

  /* where the values over the needles stand: over each needle, inside the face, two that would touch move apart */
  spread(xs, texts, w) {
    const lowest = texts.map(n => n.width / 2 + 1), highest = texts.map(n => w - n.width / 2 - 1);
    const at = xs.map((x, i) => clamp(x, lowest[i], highest[i]));
    if (at.length > 1) {
      const room = (texts[0].width + texts[1].width) / 2 + 8, gap = at[1] - at[0] - room;
      if (gap < 0) {
        at[1] = Math.min(highest[1], at[1] - gap / 2);
        at[0] = Math.max(lowest[0], at[1] - room);
        at[1] = Math.max(at[1], at[0] + room);
      }
    }
    return at;
  }

  paintShape(c, w, h, t, counts) {
    const {min, max, digits} = this.range(), span = max - min, plain = v => FACE_EDGE + ((v - min) / span) * (w - 2 * FACE_EDGE);
    // the height grows as the root of the count, with data-rostrum-log as its logarithm, for data whose tail is thousands of times thinner than its peak
    const grow = this.source.hasAttribute('data-rostrum-log') ? Math.log1p : Math.sqrt;
    const bars = barsOf(counts, Math.floor((w - 2 * FACE_EDGE) / BAR_PX)), bin = span / counts.length;
    const top = 20, base = h - 16, room = base - top - 2, peak = grow(Math.max(...bars.map(bar => bar.level))) || 1;
    const total = counts.reduce((sum, n) => sum + n, 0) || 1;
    const below = this.inputs.length === 1 && this.source.dataset.rostrumKeep === 'below';
    const keptOf = values => (values.length > 1 ? [values[0], values[1]] : below ? [min, values[0]] : [values[0], max]);
    const [a, b] = keptOf(this.shown);
    // the bars, the part of each that is kept is lit
    bars.forEach(({from: i, to: j, level}) => {
      const x0 = plain(min + i * bin), x1 = plain(min + j * bin), bh = Math.max(1, (grow(level) / peak) * room), left = x0 + 0.5, right = Math.max(left + 1, x1 - 1);
      c.fillStyle = t.strong;
      c.fillRect(left, base - bh, right - left, bh);
      const from = Math.max(left, plain(a)), to = Math.min(right, plain(b));
      if (to > from) {
        c.fillStyle = t.glow;
        c.globalAlpha = 0.82;
        c.fillRect(from, base - bh, to - from, bh);
        c.globalAlpha = 1;
      }
    });
    // the axis under the bins
    const {major} = this.marks(w, min, max);
    c.fillStyle = t.strong;
    c.fillRect(FACE_EDGE, base + 1, w - 2 * FACE_EDGE, 1);
    c.font = `400 9px ${t.mono}`;
    c.textAlign = 'center';
    for (let k = Math.ceil(min / major - 1e-9); k * major <= max + major * 1e-6; k++) {
      const v = Number((k * major).toPrecision(12)), x = plain(v);
      c.fillStyle = t.strong;
      c.fillRect(x - 0.5, base + 2, 1, 4);
      c.fillStyle = t.mut;
      c.fillText(v.toFixed(digitsOf(major)), x, h - 2);
    }
    const count = n => Math.round(n).toLocaleString(document.documentElement.lang || undefined);
    // a share under a percent keeps two digits that are not zero, so a cut deep in a tail does not read as nothing
    const share = kept => {
      const percent = (kept / total) * 100;
      return percent >= 1 || percent === 0 ? percent.toFixed(1) : percent.toPrecision(2);
    };
    const said = (lo, hi, sure = null) => {
      const kept = sure ?? keptCount(counts, min, max, lo, hi);
      return `${count(kept)} · ${share(kept)}%`;
    };
    const cut = (x, strong) => {
      c.save();
      if (strong) {
        c.shadowColor = t.glow;
        c.shadowBlur = 8;
      }
      c.fillStyle = t.ink;
      c.globalAlpha = strong ? 1 : 0.45;
      c.fillRect(x - (strong ? 0.75 : 0.5), top - 4, strong ? 1.5 : 1, base - top + 4);
      c.restore();
    };
    const write = (text, x, y, font, colour) => {
      c.font = font;
      const width = c.measureText(text).width, left = clamp(x - width / 2, 1, w - width - 1);
      c.textAlign = 'left';
      c.fillStyle = colour;
      c.fillText(text, left, y);
      return [left, left + width];
    };
    // what another cut would keep, under the pointer before the press
    const values = this.values();
    if (this.pointer !== null && !this.host.hasAttribute('data-held')) {
      const at = this.valueAt(this.pointer), x = plain(at), which = this.inputs.length > 1 ? this.nearest(this.pointer) : 0;
      if (Math.abs(x - plain(values[which])) > 3) {
        const [lo, hi] = keptOf(values.map((v, i) => (i === which ? at : v)).sort((p, q) => p - q));
        cut(x, false);
        write(`${at.toFixed(digits)} → ${said(lo, hi)}`, x, top + 9, `400 9px ${t.mono}`, t.mut);
      }
    }
    for (const v of this.shown) cut(plain(v), true);
    const middle = this.shown.length > 1 ? (plain(a) + plain(b)) / 2 : plain(this.shown[0]);
    // a page that set a cut between two steps (a budget, a count of operations) says in data-rostrum-kept what that cut keeps,
    // the bins would count the step the slider stands on; it is taken once the face has come to the value, controls.js drops it on any new value
    const vouched = this.source.dataset.rostrumKept, settled = this.shown.every((v, i) => v === values[i]);
    const sure = this.inputs.length === 1 && vouched !== undefined && vouched !== '' && settled && Number.isFinite(Number(vouched)) ? Number(vouched) : null;
    // with a field the value stands in it, over the cut only what it keeps
    const head = this.host.hasAttribute('data-rostrum-field') ? said(a, b, sure) : `${this.shown.map(v => v.toFixed(digits)).join(' – ')} · ${said(a, b, sure)}`;
    const taken = write(head, middle, 11, `500 11px ${t.mono}`, t.ink);
    this.label(c, t, this.source.dataset.rostrumLabel, [taken], 11);
  }
}
