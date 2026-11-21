/* Controls the table draws over what the page already has, the page keeps its own code for them
   A scrubber is a range input shown as a strip of lit glass, the input lies over it unseen, so drag, keys and events stay the browser's
   A switch is anything that says on or off through aria-checked, aria-pressed or checked, its knob stretches toward where it goes and lands with a bounce */
import {openPopup} from './popup.js';
import {clamp, esc, reducedMotion, targetOf, wallClock} from '../lib/util.js';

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

/* a value written from code raises no event, so writes of the named properties are followed and after() runs after each */
function followWrites(el, proto, names, after) {
  for (const name of names) {
    const native = Object.getOwnPropertyDescriptor(proto, name);
    Object.defineProperty(el, name, {
      configurable: true,
      get() {
        return native.get.call(this);
      },
      set(next) {
        native.set.call(this, next);
        after();
      },
    });
  }
}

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
  followWrites(input, HTMLInputElement.prototype, ['value'], show);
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

/* A span is two range inputs in one host, one strip lit between its bounds
   A press takes the nearer bound, the bounds never cross */
export function dressSpan(host) {
  /** @type {any[]} */
  const inputs = [...host.querySelectorAll('input[type="range"]')];
  if (dressed.has(host) || inputs.length !== 2) return;
  dressed.add(host);
  inputs.forEach(input => dressed.add(input));
  const [from, to] = inputs;
  host.classList.add('rostrum-scrubber', 'rostrum-span');
  host.dataset.rostrumHandsOff = '';
  const part = name => {
    const el = document.createElement('span');
    el.className = `rostrum-scrubber-${name}`;
    el.setAttribute('aria-hidden', 'true');
    host.prepend(el);
    return el;
  };
  const upper = part('value'), lower = part('value rostrum-span-from'), label = part('label');
  part('bar rostrum-span-to');
  part('bar rostrum-span-from');
  part('fill');
  label.textContent = host.dataset.rostrumLabel || '';
  const low = () => Number(from.min || 0), span = () => Number(from.max || 100) - low();
  const digits = digitsOf(from.step || 1);
  const show = () => {
    const at = input => (span() > 0 ? clamp((Number(input.value) - low()) / span(), 0, 1) : 0);
    host.style.setProperty('--from', String(at(from)));
    host.style.setProperty('--to', String(at(to)));
    lower.textContent = Number(from.value).toFixed(digits);
    upper.textContent = Number(to.value).toFixed(digits);
  };
  // a bound the span moves itself is written past the follow, show runs once after it
  const native = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  for (const input of inputs) {
    followWrites(input, HTMLInputElement.prototype, ['value'], show);
    // the keys move one bound, it stops at the other
    input.addEventListener('input', () => {
      if (Number(from.value) > Number(to.value)) native.set.call(input, input === from ? to.value : from.value);
      show();
    });
  }
  let held = null;
  const carry = e => {
    const box = host.getBoundingClientRect(), step = Number(from.step) || 1;
    const raw = low() + clamp((e.clientX - box.left) / box.width, 0, 1) * span();
    let next = low() + Math.round((raw - low()) / step) * step;
    if (!held) held = Math.abs(next - Number(from.value)) <= Math.abs(next - Number(to.value)) ? from : to;
    next = held === from ? Math.min(next, Number(to.value)) : Math.max(next, Number(from.value));
    if (Number(held.value) === next) return;
    native.set.call(held, String(next));
    show();
    held.dispatchEvent(new Event('input', {bubbles: true}));
  };
  host.addEventListener('pointerdown', e => {
    if (e.button) return;
    host.setPointerCapture(e.pointerId);
    host.setAttribute('data-held', '');
    held = null;
    carry(e);
    e.preventDefault();
  });
  host.addEventListener('pointermove', e => {
    if (host.hasAttribute('data-held')) carry(e);
  });
  const letGo = () => {
    if (!host.hasAttribute('data-held')) return;
    host.removeAttribute('data-held');
    if (held) held.dispatchEvent(new Event('change', {bubbles: true}));
    held = null;
  };
  host.addEventListener('pointerup', letGo);
  host.addEventListener('pointercancel', letGo);
  show();
}

/* A select shown as a plate in corner brackets that says the chosen value, its menu opens in place of the plate
   The select stays in the page unseen and keeps the value, so code of the page works with it as before
   The options are described in the README */
let selectCount = 0;
const SELECT_WORDS = {all: 'all', search: 'Search…', pickAll: 'All', pickNone: 'None', invert: 'Invert', of: 'of', nothing: 'nothing found'};
const SEARCH_FROM = 9;
const contains = (query, label) => label.toLowerCase().includes(query.toLowerCase());

export function dressSelect(select, {option = null, words = {}, match = contains, searchFrom = SEARCH_FROM, live = false, bulk = [], says = null} = {}) {
  if (dressed.has(select)) return null;
  dressed.add(select);
  const many = select.multiple, w = {...SELECT_WORDS, ...words};
  const plate = document.createElement('button'), list = document.createElement('div');
  plate.type = 'button';
  plate.className = 'rostrum-select';
  plate.id = `rostrumSelect${++selectCount}`;
  plate.setAttribute('aria-haspopup', 'listbox');
  plate.setAttribute('aria-expanded', 'false');
  list.className = 'rostrum-select-list';
  list.setAttribute('role', 'listbox');
  if (many) list.setAttribute('aria-multiselectable', 'true');
  list.hidden = true;
  // the menu stands on the focus of the table and unfolds its rows itself
  list.dataset.rostrumPopup = '';
  list.dataset.rostrumAppear = 'own';
  if (select.dataset.rostrumSelect) plate.dataset.rostrumSelect = list.dataset.rostrumSelect = select.dataset.rostrumSelect;
  // the look of the select goes to its plate and menu
  if (select.dataset.rostrumLook) plate.dataset.rostrumLook = list.dataset.rostrumLook = select.dataset.rostrumLook;
  select.after(plate);
  select.classList.add('rostrum-select-box');
  select.tabIndex = -1;
  select.setAttribute('aria-hidden', 'true');
  const said = o => (option ? option(o.value, o.textContent, o) : esc(o.textContent));
  const named = select.getAttribute('aria-label') || (select.labels && select.labels[0] ? select.labels[0].textContent.trim() : '');
  // the page reads and writes the choice through the select, the plate itself through the native index, which raises nothing
  const index = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'selectedIndex');
  const usable = () => [...select.options].filter(o => !o.disabled);
  const allWord = () => select.dataset.rostrumAll || w.all;
  const noneWord = () => select.dataset.rostrumNone || allWord();
  /* what the plate says, the choice, how many are picked, all or none */
  const sayNow = () => {
    if (!many) {
      const now = select.options[index.get.call(select)];
      return {html: now ? said(now) : '', text: now ? now.textContent.trim() : ''};
    }
    const options = usable(), picked = options.filter(o => o.selected), own = says ? says(picked.map(o => o.value), options.map(o => o.value)) : null;
    if (own != null) return {html: esc(own), text: String(own)};
    if (!picked.length) return {html: esc(noneWord()), text: noneWord()};
    if (picked.length === options.length) return {html: esc(allWord()), text: allWord()};
    if (picked.length === 1) return {html: said(picked[0]), text: picked[0].textContent.trim()};
    const text = `${picked.length} ${w.of} ${options.length}`;
    return {html: esc(text), text};
  };
  const plateHtml = () => {
    const now = sayNow(), options = [...select.options], sizes = options.map(said);
    if (many) sizes.push(esc(allWord()), esc(noneWord()), esc(`${options.length} ${w.of} ${options.length}`), now.html);
    // every choice lies in the plate and only the chosen one shows, so the longest sets the width
    return `<span class="rostrum-select-value"><span>${now.html}</span>` + sizes.map(html => `<span class="rostrum-select-sizer" aria-hidden="true">${html}</span>`).join('') +
      '</span><i class="rostrum-select-mark" aria-hidden="true"></i>';
  };
  const show = () => {
    plate.innerHTML = plateHtml();
    const now = sayNow();
    if (named) plate.setAttribute('aria-label', now.text ? `${named}: ${now.text}` : named);
    plate.disabled = select.disabled;
    if (!list.hidden) {
      head.innerHTML = plate.innerHTML;
      rows();
    }
  };
  const head = document.createElement('div'), tools = document.createElement('div'), body = document.createElement('div');
  head.className = 'rostrum-select-head';
  head.setAttribute('aria-hidden', 'true');
  body.className = 'rostrum-select-rows';
  tools.className = 'rostrum-select-tools';
  tools.innerHTML = `<input type="search" class="rostrum-select-search" autocomplete="off" spellcheck="false" placeholder="${esc(w.search)}" aria-label="${esc(w.search)}">` +
    `<div class="rostrum-select-bulk"><button type="button" data-bulk="all">${esc(w.pickAll)}</button><button type="button" data-bulk="none">${esc(w.pickNone)}</button>` +
    `<button type="button" data-bulk="invert">${esc(w.invert)}</button>` +
    bulk.map((more, i) => `<button type="button" data-bulk="more:${i}"${more.title ? ` title="${esc(more.title)}"` : ''}>${esc(more.label)}</button>`).join('') + '<span></span></div>';
  /** @type {HTMLInputElement} */
  const search = tools.querySelector('input');
  /** @type {HTMLElement} */ (tools.querySelector('.rostrum-select-bulk')).hidden = !many;
  list.append(head, body);
  // the search stands in a menu of many and in a long menu of one, it is decided when the menu opens
  const searching = () => tools.parentElement === list;
  let changed = false;
  const rows = () => {
    const query = searching() ? search.value.trim() : '', now = index.get.call(select);
    const shown = [...select.options].map((o, i) => [o, i]).filter(([o, i]) => !o.disabled && (many || i !== now) && (!query || match(query, o.textContent)));
    body.innerHTML = shown.map(([o, i]) => `<button type="button" role="option" data-at="${i}" aria-selected="${o.selected}">` +
      (many ? '<i class="rostrum-select-check" aria-hidden="true"></i>' : '') + `<span class="rostrum-select-label">${said(o)}</span>` +
      (o.dataset.note ? `<span class="rostrum-select-note">${esc(o.dataset.note)}</span>` : '') + '</button>').join('') ||
      (searching() ? `<div class="rostrum-select-nothing">${esc(w.nothing)}</div>` : '');
    if (many) tools.querySelector('.rostrum-select-bulk span').textContent = `${usable().filter(o => o.selected).length} ${w.of} ${usable().length}`;
  };
  // the first row of the menu copies the plate, so its word and mark stay where they stood
  const copyPlate = () => {
    const style = getComputedStyle(plate);
    Object.assign(head.style, {height: `${plate.offsetHeight}px`, padding: style.padding, columnGap: style.columnGap, font: style.font, letterSpacing: style.letterSpacing});
  };
  const tell = () => {
    select.dispatchEvent(new Event('input', {bubbles: true}));
    select.dispatchEvent(new Event('change', {bubbles: true}));
  };
  /** @type {import('./popup.js').Popup | null} */
  let popup = null;
  const close = () => {
    if (popup) popup.close();
  };
  const closed = () => {
    popup = null;
    plate.style.visibility = '';
    if (!select.isConnected) list.remove();
    if (changed) {
      changed = false;
      tell();
    }
  };
  const open = () => {
    if (popup || plate.disabled) return;
    if (!many && usable().length < 2) return;
    head.innerHTML = plate.innerHTML;
    if (many || usable().length >= searchFrom) body.before(tools);
    else tools.remove();
    search.value = '';
    rows();
    // the plate stays where it stands and the rows under it come out of it one after another
    popup = openPopup(plate, list, {at: 'over', placed: copyPlate, keys, closed, unfold: () => [...(searching() ? [tools] : []), ...body.children]});
    // the plate is the first row of the menu while it is open
    plate.style.visibility = 'hidden';
    /** @type {HTMLElement | null} */
    const first = searching() ? search : body.querySelector('button');
    if (first) first.focus({preventScroll: true});
  };
  // a change of many is told at once with live, else once when the menu closes
  const touched = () => {
    show();
    if (live) tell();
    else changed = true;
  };
  const pick = at => {
    if (many) {
      const o = select.options[at];
      o.selected = !o.selected;
      touched();
      return;
    }
    close();
    if (index.get.call(select) === at) return;
    index.set.call(select, at);
    show();
    tell();
  };
  plate.addEventListener('click', () => (list.hidden ? open() : close()));
  plate.addEventListener('keydown', e => {
    if (!['ArrowDown', 'ArrowUp'].includes(e.key)) return;
    e.preventDefault();
    open();
  });
  head.addEventListener('click', () => close());
  list.addEventListener('click', e => {
    const t = targetOf(e), row = t.closest('button[data-at]'), pressed = t.closest('button[data-bulk]');
    if (row) {
      pick(Number(row.dataset.at));
      if (many) /** @type {HTMLElement | null} */ (body.querySelector(`button[data-at="${row.dataset.at}"]`))?.focus({preventScroll: true});
    } else if (pressed) {
      const mode = pressed.dataset.bulk, more = mode.startsWith('more:') ? bulk[Number(mode.slice(5))] : null;
      if (more) {
        const wanted = new Set(more.values().map(String));
        for (const o of usable()) if (more.replace || wanted.has(o.value)) o.selected = wanted.has(o.value);
      } else {
        // what the search shows is what the buttons act on
        const shown = [...body.querySelectorAll('button[data-at]')].map(row => select.options[Number(/** @type {HTMLElement} */ (row).dataset.at)]);
        for (const o of shown) o.selected = mode === 'all' ? true : mode === 'none' ? false : !o.selected;
      }
      touched();
    }
  });
  search.addEventListener('input', rows);
  /* keys of the open menu, the rest go to the popup */
  const keys = e => {
    /** @type {HTMLElement[]} */
    const items = [...body.querySelectorAll('button')], at = items.indexOf(/** @type {any} */ (document.activeElement)), inSearch = document.activeElement === search;
    const go = to => {
      e.preventDefault();
      if (items.length) items[(to + items.length) % items.length].focus({preventScroll: true});
      return true;
    };
    if (e.key === 'Escape' && inSearch && search.value) {
      e.preventDefault();
      search.value = '';
      rows();
      return true;
    }
    if (e.key === 'ArrowDown') return go(inSearch ? 0 : at + 1);
    if (e.key === 'ArrowUp') {
      if (!searching() || at > 0) return go(at - 1);
      e.preventDefault();
      search.focus({preventScroll: true});
      return true;
    }
    if ((e.key === 'Home' || e.key === 'End') && !inSearch) return go(e.key === 'Home' ? 0 : items.length - 1);
    if (inSearch && e.key === 'Enter' && items.length) {
      e.preventDefault();
      pick(Number(items[0].dataset.at));
      return true;
    }
    if (searching() && !inSearch && e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      search.focus({preventScroll: true});
      return true;
    }
    if (!searching() && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      // a letter goes to the next choice that starts with it
      const letter = e.key.toLowerCase(), later = [...items.slice(at + 1), ...items.slice(0, at + 1)].find(row => row.textContent.trim().toLowerCase().startsWith(letter));
      if (later) later.focus({preventScroll: true});
      return true;
    }
    return false;
  };
  followWrites(select, HTMLSelectElement.prototype, ['value', 'selectedIndex'], show);
  select.addEventListener('change', show);
  select.addEventListener('input', show);
  const watch = new MutationObserver(show);
  watch.observe(select, {childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['disabled', 'selected', 'label', 'data-note', 'data-rostrum-all', 'data-rostrum-none']});
  show();
  return {plate, list, open, close, remove: () => {
    close();
    watch.disconnect();
    list.remove();
    plate.remove();
  }};
}

/* A choice of one as a row of words, the buttons of host with data-value are the choices and work as a radio group
   With store and key the choice is remembered, a remembered value that is no longer offered is reported
   change(value) comes after a pick, set(value) picks without it, refresh() marks buttons the site drew again
   @param {HTMLElement} host
   @param {{value?: string, change?: (value: string) => void, store?: {get: (key: string, fallback: any) => any, set: (key: string, value: any) => void} | null,
     key?: string, label?: string, report?: (what: string, error: any) => void}} [options] */
export function dressSegments(host, {value = '', change = (/** @type {string} */ _value) => {}, store = null, key = '', label = '',
  report = (what, error) => console.error(`${wallClock()} rostrum: ${what}`, error)} = {}) {
  const buttons = () => /** @type {HTMLButtonElement[]} */ ([...host.querySelectorAll(':scope>button[data-value]')]);
  let chosen = String(value);
  if (store && key) {
    const kept = String(store.get(key, chosen)), values = buttons().map(b => b.dataset.value);
    if (!values.length || values.includes(kept)) chosen = kept;
    else report(`segments.forgotten:${key}`, new Error(`the remembered choice "${kept}" is not among ${values.join(', ')}, "${chosen}" stands`));
  }
  host.classList.add('rostrum-segments');
  host.setAttribute('role', 'radiogroup');
  if (label && !host.hasAttribute('aria-label')) host.setAttribute('aria-label', label);
  const mark = () => {
    const all = buttons(), lit = all.find(b => b.dataset.value === chosen) || all.find(b => !b.disabled);
    for (const b of all) {
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(b.dataset.value === chosen));
      b.tabIndex = b === lit ? 0 : -1;
    }
  };
  const set = next => {
    chosen = String(next);
    mark();
    if (store && key) store.set(key, chosen);
  };
  const pick = next => {
    if (String(next) === chosen) return;
    set(next);
    change(chosen);
  };
  const abort = new AbortController(), {signal} = abort;
  host.addEventListener('click', e => {
    const b = targetOf(e).closest('button[data-value]');
    if (b && b.parentElement === host && !b.disabled) pick(b.dataset.value);
  }, {signal});
  host.addEventListener('keydown', e => {
    /** @type {Record<string, number>} */
    const steps = {ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1};
    if (!(e.key in steps) && e.key !== 'Home' && e.key !== 'End') return;
    const open = buttons().filter(b => !b.disabled);
    if (!open.length) return;
    e.preventDefault();
    const at = open.findIndex(b => b.dataset.value === chosen);
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? open.length - 1 : clamp((at < 0 ? 0 : at) + steps[e.key], 0, open.length - 1);
    pick(open[next].dataset.value);
    open[next].focus();
  }, {signal});
  mark();
  return {
    get value() {
      return chosen;
    },
    set,
    refresh: mark,
    remove() {
      abort.abort();
      host.classList.remove('rostrum-segments');
      host.removeAttribute('role');
      for (const b of buttons()) {
        b.removeAttribute('role');
        b.removeAttribute('aria-checked');
        b.removeAttribute('tabindex');
      }
    },
  };
}

/* dresses every span, scrubber, switch and select under root that is not dressed yet, a selector left empty dresses none of that kind */
export function dressControls(root, {scrubbers = 'input[type="range"]', switches = '[role="switch"]', spans = '[data-rostrum-span]', selects = 'select[data-rostrum-select]'} = {}) {
  if (selects) for (const select of root.querySelectorAll(selects)) if (!select.closest('[data-rostrum-plain]')) dressSelect(select);
  if (spans) for (const host of root.querySelectorAll(spans)) if (!host.closest('[data-rostrum-plain]')) dressSpan(host);
  if (scrubbers) for (const input of root.querySelectorAll(scrubbers)) if (!input.closest('[data-rostrum-plain]')) dressScrubber(input);
  if (switches) for (const el of root.querySelectorAll(switches)) if (!el.closest('[data-rostrum-plain]')) dressSwitch(el);
}
