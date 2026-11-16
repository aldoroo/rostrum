/* Two controls of the table, drawn over what the page already has, so the page keeps its own code for them
   A scrubber is a range input shown as a strip of lit glass, filled up to the value with the value at its right end,
   and a bright bar marks the place of the hand only while the pointer is over the strip or holds it
   The input itself lies over the strip unseen, so the drag, the keys and the events are the ones of the browser
   A switch is anything that says on or off through aria-checked, aria-pressed or checked, its knob grows long toward where it goes,
   lands with a small bounce and rounds up again, and the slot takes the colour of "on" as the knob arrives */
import {reducedMotion} from './util.js';

const TICKS = 9;
// position and stretch of a knob, stiffness and damping of each spring
const TRAVEL = [320, 18];
const STRETCH = [300, 20];
// the speed the stretch is kicked with at a flip, and what the knob has grown by at a stretch of one
const KICK = 60;
const GROWS = 9;
const KNOB = 18;
const SLOT = 46;
const INSET = 3;
const LONGEST_STEP_S = 1 / 30;
const SUBSTEPS = 4;

const dressed = new WeakSet();
const clamp = (v, low, high) => Math.max(low, Math.min(high, v));

/* the digits a step needs after the point */
function digitsOf(step) {
  const text = String(step), dot = text.indexOf('.');
  return !Number.isFinite(Number(text)) || dot < 0 ? 0 : text.length - dot - 1;
}

export function dressScrubber(input) {
  if (dressed.has(input)) return;
  dressed.add(input);
  const strip = document.createElement('span');
  strip.className = `rostrum-scrubber ${input.className}`.trim();
  const part = name => {
    const el = document.createElement('span');
    el.className = `rostrum-scrubber-${name}`;
    el.setAttribute('aria-hidden', 'true');
    strip.append(el);
    return el;
  };
  part('fill');
  const ticks = part('ticks'), count = input.dataset.rostrumTicks === undefined ? TICKS : Number(input.dataset.rostrumTicks);
  if (count > 0) ticks.style.setProperty('--gap', `${100 / (count + 1)}%`);
  else ticks.hidden = true;
  part('bar');
  const label = part('label'), value = part('value');
  label.textContent = input.dataset.rostrumLabel || '';
  input.before(strip);
  strip.append(input);
  const show = () => {
    const low = Number(input.min || 0), high = Number(input.max || 100), now = Number(input.value), span = high - low;
    strip.style.setProperty('--at', String(span > 0 ? clamp((now - low) / span, 0, 1) : 0));
    value.textContent = Number.isFinite(now) ? now.toFixed(digitsOf(input.step || 1)) : '';
  };
  // a value the page writes from its code raises no event, so the write itself is followed
  const native = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  Object.defineProperty(input, 'value', {
    configurable: true,
    get() {
      return native.get.call(this);
    },
    set(next) {
      native.set.call(this, next);
      show();
    },
  });
  input.addEventListener('input', show);
  input.addEventListener('change', show);
  new MutationObserver(show).observe(input, {attributes: true, attributeFilter: ['min', 'max', 'step', 'value']});
  const letGo = () => strip.removeAttribute('data-held');
  input.addEventListener('pointerdown', () => strip.setAttribute('data-held', ''));
  for (const name of ['pointerup', 'pointercancel', 'blur']) input.addEventListener(name, letGo);
  show();
}

const live = new Set();
let frame = 0, last = 0;

function stepSpring(spring, tuning, dt) {
  const [stiffness, damping] = tuning;
  spring.v += (-stiffness * (spring.x - spring.t) - damping * spring.v) * dt;
  spring.x += spring.v * dt;
}

function draw(knob) {
  const {slot, place, stretch} = knob, grow = clamp(stretch.x, 0, 1) * GROWS, shown = clamp(place.x, 0, 1), x = place.x * (SLOT - 2 * INSET - KNOB);
  // on the way to "on" the knob grows backwards, so the edge in front always leads
  knob.el.style.width = `${(KNOB + grow).toFixed(2)}px`;
  knob.el.style.transform = `translateX(${(knob.on ? x - grow * shown : x).toFixed(2)}px)`;
  slot.style.setProperty('--on', shown.toFixed(3));
}

function tick(now) {
  frame = 0;
  const dt = Math.min((now - last) / 1000, LONGEST_STEP_S) / SUBSTEPS;
  last = now;
  for (const knob of [...live]) {
    for (let i = 0; i < SUBSTEPS; i++) {
      stepSpring(knob.place, TRAVEL, dt);
      stepSpring(knob.stretch, STRETCH, dt);
    }
    const still = spring => Math.abs(spring.x - spring.t) < 0.001 && Math.abs(spring.v) < 0.01;
    if (still(knob.place) && still(knob.stretch)) {
      knob.place.x = knob.place.t;
      knob.stretch.x = 0;
      live.delete(knob);
    }
    draw(knob);
  }
  if (live.size) frame = requestAnimationFrame(tick);
}

export function dressSwitch(el) {
  if (dressed.has(el)) return;
  dressed.add(el);
  const slot = document.createElement('span'), body = document.createElement('i');
  slot.className = 'rostrum-switch';
  slot.setAttribute('aria-hidden', 'true');
  slot.append(body);
  // a checkbox cannot hold a child, its slot stands beside it and the box lies unseen over the slot
  const box = el instanceof HTMLInputElement;
  if (box) {
    el.after(slot);
    el.classList.add('rostrum-switch-box');
  } else el.prepend(slot);
  const isOn = () => (box ? el.checked : el.getAttribute('aria-checked') === 'true' || el.getAttribute('aria-pressed') === 'true');
  const knob = {el: body, slot, on: isOn(), place: {x: 0, v: 0, t: 0}, stretch: {x: 0, v: 0, t: 0}};
  knob.place.x = knob.place.t = knob.on ? 1 : 0;
  draw(knob);
  const follow = () => {
    const on = isOn();
    if (on === knob.on) return;
    knob.on = on;
    knob.place.t = on ? 1 : 0;
    if (reducedMotion()) {
      knob.place.x = knob.place.t;
      knob.place.v = 0;
      draw(knob);
      return;
    }
    knob.stretch.v = KICK;
    live.add(knob);
    if (!frame) {
      last = performance.now();
      frame = requestAnimationFrame(tick);
    }
  };
  if (box) el.addEventListener('change', follow);
  new MutationObserver(follow).observe(el, {attributes: true, attributeFilter: ['aria-checked', 'aria-pressed', 'checked']});
}

/* dresses every scrubber and switch under root that is not dressed yet, a selector left empty dresses none of that kind */
export function dressControls(root, {scrubbers = 'input[type="range"]', switches = '[role="switch"]'} = {}) {
  if (scrubbers) for (const input of root.querySelectorAll(scrubbers)) if (!input.closest('[data-rostrum-plain]')) dressScrubber(input);
  if (switches) for (const el of root.querySelectorAll(switches)) if (!el.closest('[data-rostrum-plain]')) dressSwitch(el);
}
