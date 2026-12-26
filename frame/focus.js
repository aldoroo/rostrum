/* Focus pull for menus and tips, what is near the words goes out of focus
   The field is a few layers of backdrop blur with soft edges, each wider and weaker than the one inside */
import {coarse, reducedMotion} from '../lib/util.js';
import {writtenItems} from '../draw/writing.js';

const PAD = 10;
const QUICK_EDGE = 12;
const OPEN_MS = 180;
const CLOSE_MS = 100;
const IDLE_FRAMES = 30;
// shade is how much a layer darkens what lies under it on a machine without a GPU, where nothing is blurred, see rostrum.css
const FIELD = [
  {reach: 190, blur: 1, dim: 0.99, shade: 0.05},
  {reach: 130, blur: 3, dim: 0.95, shade: 0.2},
  {reach: 80, blur: 6, dim: 0.86, shade: 0.45},
  {reach: 36, blur: 12, dim: 0.68, shade: 0.72},
];
// a dropdown is read in a glance, its rows keep the strong blur right under them and the page around it stays almost as it was
const MENU_FIELD = [
  {reach: 56, blur: 1.5, dim: 0.97, shade: 0.08},
  {reach: 26, blur: 4, dim: 0.9, shade: 0.32},
  {reach: 10, blur: 10, dim: 0.7, shade: 0.72},
];
// a phone has a small GPU, so it skips the outer layers, and a finger hides most of the field anyway
const LITE_LAYERS = 2;
// a tip is a line or two, so its field stays close above and below it and rises gently toward the point it is about
const TIP_SHAPE = {across: 0.55, down: 0.3, quick: 24, over: true};
const WHOLE_SHAPE = {across: 1, down: 1, quick: QUICK_EDGE};
// The field of a dropdown is the field of its frame: it lies where the frame of the dropdown is in this frame of the screen,
// grows as the frame opens out and folds back with it into the button, and never passes the edge the dropdown unfolds from,
// so the gap to its button stays sharp; inside that edge it rises almost at once, so the page under the nearest row stays blurred
const OUTLINE_EDGE = 4;
// the field reaches this far past the outline toward the button, so the outline and its corner marks lie on the full field
const PAST_OUTLINE = 6;
const MENU_SHAPE = {across: 1, down: 1, quick: OUTLINE_EDGE, field: MENU_FIELD, frame: true};
// a dropdown folds back in this time, its field goes with it
const FOLD_MS = 240;

/* the box the frame of a dropdown takes up now: its corners while they open out or close in, else the parts of it that still show */
function frameBox(overlay) {
  const corners = [...overlay.querySelectorAll(':scope > .rostrum-corner')];
  const parts = corners.length ? corners : [...overlay.children].filter(el => +getComputedStyle(el).opacity > 0.05);
  const box = {left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity};
  for (const el of parts) {
    const r = el.getBoundingClientRect();
    if (r.width <= 0 && r.height <= 0) continue;
    box.left = Math.min(box.left, r.left);
    box.top = Math.min(box.top, r.top);
    box.right = Math.max(box.right, r.right);
    box.bottom = Math.max(box.bottom, r.bottom);
  }
  return box.left === Infinity ? null : box;
}

/* the box of the words of an overlay, up to the point writing has reached */
function wordsBox(root, head) {
  const range = document.createRange(), box = {left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity};
  const take = r => {
    if (r.width <= 0 || r.height <= 0) return;
    box.left = Math.min(box.left, r.left);
    box.top = Math.min(box.top, r.top);
    box.right = Math.max(box.right, r.right);
    box.bottom = Math.max(box.bottom, r.bottom);
  };
  for (const {node, mark} of writtenItems(root)) {
    if (mark) take(mark.getBoundingClientRect());
    else {
      range.selectNodeContents(node);
      for (const r of range.getClientRects()) take(r);
    }
    if (head && (node || mark) === head) return box.left === Infinity ? null : box;
  }
  for (const el of root.querySelectorAll('input')) take(el.getBoundingClientRect());
  return box.left === Infinity ? null : box;
}

/* One layer of the field in the coordinates of its parent, scale is the scale the parent is shown at, null when nothing of it is left
   sharp is the box the words are about, the field stops at its edge on the side of the words
   stop names the edge itself, {side, at}: the box and the field end there whatever lies beyond it, sharp is not asked then */
export function layerStyle(box, reach, origin = {left: 0, top: 0}, scale = 1, sharp = null, shape = WHOLE_SHAPE, stop = null) {
  const fix = n => Math.round(n * 10) / 10, wide = reach * shape.across, tall = reach * shape.down;
  if (stop) {
    const {side, at} = stop;
    box = {left: side === 'left' ? Math.max(box.left, at) : box.left, right: side === 'right' ? Math.min(box.right, at) : box.right,
      top: side === 'top' ? Math.max(box.top, at) : box.top, bottom: side === 'bottom' ? Math.min(box.bottom, at) : box.bottom};
    if (box.left >= box.right || box.top >= box.bottom) return null;
  }
  let x0 = box.left - PAD - wide, x1 = box.right + PAD + wide, y0 = box.top - PAD - tall, y1 = box.bottom + PAD + tall;
  const cut = {left: false, right: false, top: false, bottom: false};
  if (stop) {
    cut[stop.side] = true;
    if (stop.side === 'left') x0 = stop.at;
    else if (stop.side === 'right') x1 = stop.at;
    else if (stop.side === 'top') y0 = stop.at;
    else y1 = stop.at;
  } else if (sharp) {
    if (box.left >= sharp.right) {
      cut.left = x0 < sharp.right;
      x0 = Math.max(x0, sharp.right);
    } else if (box.right <= sharp.left) {
      cut.right = x1 > sharp.left;
      x1 = Math.min(x1, sharp.left);
    } else if (box.top >= sharp.bottom) {
      cut.top = y0 < sharp.bottom;
      y0 = Math.max(y0, sharp.bottom);
    } else if (box.bottom <= sharp.top) {
      cut.bottom = y1 > sharp.top;
      y1 = Math.min(y1, sharp.top);
    }
  }
  // the mask is eased because a straight ramp shows where it starts and ends
  // toward the sharp box it rises quickly, so text right beside it does not read with the words
  const fullAcross = fix((wide + PAD) / scale), fullDown = fix((tall + PAD) / scale), quick = fix(shape.quick / scale);
  const ramp = (near, far) => {
    const at = (feather, share, from) => (from === 'start' ? `${fix(feather * share)}px` : `calc(100% - ${fix(feather * share)}px)`);
    return `transparent,rgba(0,0,0,.08) ${at(near, 0.25, 'start')},rgba(0,0,0,.5) ${at(near, 0.6, 'start')},#000 ${near}px,#000 calc(100% - ${far}px),rgba(0,0,0,.5) ${at(far, 0.6, 'end')},rgba(0,0,0,.08) ${at(far, 0.25, 'end')},transparent`;
  };
  const across = ramp(cut.left ? Math.min(fullAcross, quick) : fullAcross, cut.right ? Math.min(fullAcross, quick) : fullAcross);
  const down = ramp(cut.top ? Math.min(fullDown, quick) : fullDown, cut.bottom ? Math.min(fullDown, quick) : fullDown);
  return {
    left: `${fix((x0 - origin.left) / scale)}px`,
    top: `${fix((y0 - origin.top) / scale)}px`,
    width: `${fix((x1 - x0) / scale)}px`,
    height: `${fix((y1 - y0) / scale)}px`,
    maskImage: `linear-gradient(to right,${across}),linear-gradient(to bottom,${down})`,
  };
}

/* The edge the field of a dropdown stops at: a little past the edge of its outline that faces its button, so the outline itself lies on the field,
   and never past the button; a list laid over its button, or opened from code, unfolds from its top, or from its bottom when it opened upward */
export function edgeOf(sharp, outline, upward = false) {
  if (sharp && outline.left >= sharp.right) return {side: 'left', at: Math.max(sharp.right, outline.left - PAST_OUTLINE)};
  if (sharp && outline.right <= sharp.left) return {side: 'right', at: Math.min(sharp.left, outline.right + PAST_OUTLINE)};
  if (sharp && outline.top >= sharp.bottom) return {side: 'top', at: Math.max(sharp.bottom, outline.top - PAST_OUTLINE)};
  if (sharp && outline.bottom <= sharp.top) return {side: 'bottom', at: Math.min(sharp.top, outline.bottom + PAST_OUTLINE)};
  return upward ? {side: 'bottom', at: outline.bottom + PAST_OUTLINE} : {side: 'top', at: outline.top - PAST_OUTLINE};
}

export {MENU_SHAPE, TIP_SHAPE};

export class Focus {
  /** @param {import('../index.js').Rostrum} rostrum */
  constructor(rostrum) {
    this.rostrum = rostrum;
    this.fields = new Map();
    this.frame = 0;
    this.idle = 0;
    this.lite = coarse();
    this.warmUp();
  }

  /* The GPU builds a program for every blur and its mask when it is first drawn, and the first menu would stand while it does
     So the layers of both fields are drawn once during page load, all but invisible */
  warmUp() {
    const box = {left: 400, top: 300, right: 480, bottom: 330};
    const layers = [FIELD, MENU_FIELD].flatMap(steps => (this.lite ? steps.slice(-LITE_LAYERS) : steps)).map(step => {
      const el = this.layer(step);
      Object.assign(el.style, layerStyle(box, step.reach), {opacity: '.01'});
      document.body.append(el);
      return el;
    });
    requestAnimationFrame(() => requestAnimationFrame(() => layers.forEach(el => el.remove())));
  }

  /* an element of one layer of a field */
  layer({blur, dim, shade}) {
    const el = document.createElement('div'), sight = `blur(${blur}px) brightness(${dim})`;
    el.className = 'rostrum-focus';
    el.setAttribute('aria-hidden', 'true');
    el.style.backdropFilter = sight;
    el.style.setProperty('-webkit-backdrop-filter', sight);
    el.style.setProperty('--rostrum-focus-shade', `${shade * 100}%`);
    return el;
  }

  /* starts the field around an overlay, it fades in over the time the words take to appear
     a dropdown opened again while it folds back keeps its field, which stops fading */
  open(overlay, span = OPEN_MS, sharpBox = null, shape = WHOLE_SHAPE) {
    let field = this.fields.get(overlay);
    if (field) {
      Object.assign(field, {sharpBox, shape});
      if (field.folding) {
        field.folding = false;
        for (const {el} of field.layers) for (const move of el.getAnimations()) move.cancel();
      }
    }
    if (!field) {
      const inside = this.rostrum.frame.contains(overlay), steps = shape.field || FIELD;
      const layers = (this.lite ? steps.slice(-LITE_LAYERS) : steps).map(step => {
        const el = this.layer(step);
        if (inside) el.classList.add('rostrum-focus-inside');
        if (inside && overlay.matches('[data-rostrum-popup]')) el.classList.add('rostrum-focus-menu');
        // the field of a tip lies over open lists, under the tip
        if (!inside && shape.over) el.classList.add('rostrum-focus-tip');
        if (inside) overlay.before(el);
        else document.body.append(el);
        if (!reducedMotion()) el.animate([{opacity: 0}, {opacity: 1}], {duration: span, easing: 'linear', fill: 'backwards'});
        return {el, reach: step.reach};
      });
      field = {layers, inside, sharpBox, shape, signature: '', folding: false};
      this.fields.set(overlay, field);
    }
    this.run();
  }

  /* ends the field of an overlay; the field of a dropdown that folds back stays on its frame while the frame closes into the button
     and fades with it, any other field fades where it is */
  close(overlay, folds = false) {
    const field = this.fields.get(overlay);
    if (!field) return;
    if (folds && field.shape.frame && !reducedMotion()) {
      if (field.folding) return;
      field.folding = true;
      for (const {el} of field.layers) el.animate([{opacity: 1}, {opacity: 0}], {duration: FOLD_MS, easing: 'cubic-bezier(.4,0,.8,1)', fill: 'forwards'});
      setTimeout(() => {
        if (field.folding) this.drop(overlay, field, false);
      }, FOLD_MS);
      this.run();
      return;
    }
    this.drop(overlay, field, !reducedMotion() && !field.folding);
  }

  drop(overlay, field, fade) {
    if (this.fields.get(overlay) === field) this.fields.delete(overlay);
    for (const {el} of field.layers) {
      if (!fade) el.remove();
      else el.animate([{opacity: 1}, {opacity: 0}], {duration: CLOSE_MS, easing: 'ease-in', fill: 'forwards'}).finished.then(() => el.remove());
    }
  }

  run() {
    this.idle = 0;
    if (!this.frame && this.fields.size) this.frame = requestAnimationFrame(() => this.tick());
  }

  stop() {
    for (const overlay of [...this.fields.keys()]) this.close(overlay);
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  tick() {
    this.frame = 0;
    if ([...this.fields.keys()].some(overlay => this.rostrum.writing.headOf(overlay))) this.idle = 0;
    for (const [overlay, field] of [...this.fields]) {
      if (!overlay.isConnected || !overlay.offsetWidth) {
        this.close(overlay);
        continue;
      }
      const box = field.shape.frame ? frameBox(overlay) : wordsBox(overlay, this.rostrum.writing.headOf(overlay));
      if (box) this.write(overlay, field, box);
      // a dropdown with nothing of its frame left in sight, the last rows gone as it folds back, leaves no field
      else if (field.shape.frame && field.signature !== 'none') {
        field.signature = 'none';
        for (const {el} of field.layers) el.style.width = '0px';
      }
    }
    // after a while with no change stop asking for frames until run() is called again
    if (this.fields.size && ++this.idle < IDLE_FRAMES) this.frame = requestAnimationFrame(() => this.tick());
  }

  write(overlay, field, box) {
    let origin = {left: 0, top: 0}, scale = 1;
    if (field.inside) {
      // a layer stands in the box it is placed in, the nearest positioned one round it, which need not be the parent of the overlay:
      // a popup in a plain block of an object would get its field shifted by where that block lies in the object
      const parent = /** @type {HTMLElement} */ (field.layers[0].el.offsetParent || overlay.parentElement), r = parent.getBoundingClientRect();
      scale = r.width / parent.offsetWidth || 1;
      origin = {left: r.left + (parent.clientLeft - parent.scrollLeft) * scale, top: r.top + (parent.clientTop - parent.scrollTop) * scale};
    }
    const near = field.sharpBox ? field.sharpBox() : null;
    // a dropdown names its edge, the field of anything else stops at what its words are about
    const stop = field.shape.frame ? edgeOf(near, overlay.getBoundingClientRect(), overlay.hasAttribute('data-above')) : null, sharp = stop ? null : near;
    const signature = `${box.left | 0},${box.top | 0},${box.right | 0},${box.bottom | 0},${origin.left | 0},${origin.top | 0},${scale.toFixed(3)},`
      + `${sharp ? `${sharp.left | 0},${sharp.top | 0},${sharp.right | 0},${sharp.bottom | 0}` : ''},${stop ? `${stop.side}${stop.at | 0}` : ''}`;
    if (signature === field.signature) return;
    this.idle = 0;
    field.signature = signature;
    for (const {el, reach} of field.layers) {
      // a frame that has folded past its edge leaves no field
      const style = layerStyle(box, reach, origin, scale, sharp, field.shape, stop);
      if (style) Object.assign(el.style, style);
      else el.style.width = '0px';
    }
  }
}
