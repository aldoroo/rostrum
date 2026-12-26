/* Controls the table draws over what the page already has, the page keeps its own code for them
   A scrubber is a range input drawn as a lens, the shape of its data, a scale, a meter or a strip of glass, the input lies over it unseen, so drag, keys and events stay the browser's
   A switch is anything that says on or off through aria-checked, aria-pressed or checked, data-rostrum-look picks track, lamp or check */
import {focusPopupRow, openPopup} from './popup.js';
import {dressScroll, dressScrollers} from './scrollbars.js';
import {FACE_LOOKS, SliderFace, sliderDigits} from './faces.js';
import {clamp, esc, targetOf, wallClock} from '../lib/util.js';

const TICKS = 9;
const SCRUBBER_LOOKS = ['lens', 'shape', 'scale', 'meter', 'strip'];
const SWITCH_LOOKS = ['track', 'lamp', 'check', 'bars', 'rail', 'dial', 'readout', 'beacon', 'core'];

const dressed = new WeakSet();
const resets = new WeakMap(), resetRoots = new WeakSet();

function onReset(el, sync) {
  resets.set(el, sync);
  const root = el.ownerDocument;
  if (resetRoots.has(root)) return;
  resetRoots.add(root);
  root.addEventListener('reset', e => {
    if (!(e.target instanceof HTMLFormElement)) return;
    const form = e.target;
    const reset = () => {
      if (e.defaultPrevented) return;
      const callbacks = new Set();
      for (const control of form.elements) if (resets.has(control)) callbacks.add(resets.get(control));
      for (const update of callbacks) update();
    };
    queueMicrotask(() => {
      if (e.eventPhase === Event.NONE) reset();
      else setTimeout(reset, 0);
    });
  }, true);
}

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

// a number typed into the field of a slider that is not a number shows the field wrong this long, the value stays
const WRONG_MS = 1200;

/* The field of a slider for a number typed in. Enter or leaving the field takes the number to the slider, within its ends and on its step,
   Escape gives the field back the value, the arrows step it, Shift by ten steps; the page hears input and change as from the slider */
function numberField(strip, range) {
  const field = document.createElement('input');
  field.type = 'text';
  field.className = 'rostrum-scrubber-field';
  field.inputMode = 'decimal';
  field.autocomplete = 'off';
  field.spellcheck = false;
  field.setAttribute('aria-label', range.dataset.rostrumLabel || range.getAttribute('aria-label') || '');
  strip.dataset.rostrumField = '';
  strip.append(field);
  const ends = () => ({low: Number(range.min || 0), high: Number(range.max || 100)});
  const shown = value => {
    const {low, high} = ends();
    return Number(value).toFixed(sliderDigits(range, high - low));
  };
  const put = next => {
    const before = range.value;
    if (!range.matches(':disabled')) range.value = String(next);
    field.value = shown(range.value);
    if (range.value === before) return;
    range.dispatchEvent(new Event('input', {bubbles: true}));
    range.dispatchEvent(new Event('change', {bubbles: true}));
  };
  let wrong = 0;
  const take = () => {
    if (range.matches(':disabled')) {
      field.value = shown(range.value);
      return;
    }
    // a field left as it stands changes nothing, with step any the slider holds more digits than it shows
    if (field.value === shown(range.value)) return;
    const typed = Number(field.value.replace(/\s/g, '').replace(',', '.'));
    if (field.value.trim() && Number.isFinite(typed)) {
      field.removeAttribute('aria-invalid');
      put(typed);
      return;
    }
    field.setAttribute('aria-invalid', 'true');
    field.value = shown(range.value);
    clearTimeout(wrong);
    wrong = setTimeout(() => field.removeAttribute('aria-invalid'), WRONG_MS);
  };
  field.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      take();
      field.select();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      field.value = shown(range.value);
      field.blur();
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      put(Number(range.value) + (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 10 : 1) * (Number(range.step) || 1));
      field.select();
    }
  });
  field.addEventListener('blur', take);
  field.addEventListener('focus', () => field.select());
  return field;
}

/* the look of a scrubber or a span from data-rostrum-look, lens when none is named */
function scrubberLook(el) {
  const look = el.dataset.rostrumLook;
  if (!look) return 'lens';
  if (SCRUBBER_LOOKS.includes(look)) return look;
  console.warn(`${wallClock()} rostrum: slider look "${look}" is not known, the lens look is drawn; known looks: ${SCRUBBER_LOOKS.join(', ')}`);
  return 'lens';
}

export function dressScrubber(input) {
  if (dressed.has(input)) return;
  dressed.add(input);
  const strip = document.createElement('span');
  strip.className = `rostrum-scrubber ${input.className}`.trim();
  strip.dataset.rostrumLook = scrubberLook(input);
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
  strip.toggleAttribute('data-rostrum-numbers', input.hasAttribute('data-rostrum-numbers'));
  // lens, shape and scale with data-rostrum-input get a field for the number beside the ruler
  const field = FACE_LOOKS.includes(strip.dataset.rostrumLook) && input.hasAttribute('data-rostrum-input') ? numberField(strip, input) : null;
  const face = FACE_LOOKS.includes(strip.dataset.rostrumLook) ? new SliderFace(strip, [input], strip.dataset.rostrumLook) : null;
  const show = () => {
    const low = Number(input.min || 0), high = Number(input.max || 100), now = Number(input.value), span = high - low, digits = sliderDigits(input, span);
    strip.style.setProperty('--at', String(span > 0 ? clamp((now - low) / span, 0, 1) : 0));
    value.textContent = Number.isFinite(now) ? now.toFixed(digits) : '';
    // the field is as wide as the longest number of the slider, a score with six digits fits as a percent does
    if (field) strip.style.setProperty('--rostrum-field-chars', String(Math.max(3, low.toFixed(digits).length, high.toFixed(digits).length)));
    if (field) {
      field.disabled = input.disabled;
      if (document.activeElement !== field || field.matches(':disabled')) field.value = value.textContent;
    }
    if (face) face.update();
  };
  // the count a page vouches for in data-rostrum-kept belongs to the value it was set with, any new value drops it
  const moved = () => {
    delete input.dataset.rostrumKept;
    show();
  };
  followWrites(input, HTMLInputElement.prototype, ['value'], moved);
  input.addEventListener('input', moved);
  input.addEventListener('change', show);
  new MutationObserver(show).observe(input, {attributes: true, attributeFilter: ['min', 'max', 'step', 'value', 'disabled']});
  onReset(input, () => {
    moved();
    if (field) {
      field.removeAttribute('aria-invalid');
      field.value = value.textContent;
    }
  });
  const letGo = () => strip.removeAttribute('data-held');
  input.addEventListener('pointerdown', () => strip.setAttribute('data-held', ''));
  for (const name of ['pointerup', 'pointercancel', 'blur']) input.addEventListener(name, letGo);
  show();
}

/* the drawn part only says the state, the page flips it the way it did before and CSS moves the knob */
export function dressSwitch(el) {
  if (dressed.has(el)) return;
  dressed.add(el);
  const slot = document.createElement('span');
  slot.className = 'rostrum-switch';
  slot.setAttribute('aria-hidden', 'true');
  slot.append(document.createElement('i'));
  const look = el.dataset.rostrumLook;
  if (look && SWITCH_LOOKS.includes(look)) slot.dataset.rostrumLook = look;
  // a checkbox cannot hold a child, its slot stands beside it and the box lies unseen over the slot
  const box = el instanceof HTMLInputElement;
  if (box) {
    el.after(slot);
    el.classList.add('rostrum-switch-box');
  } else el.prepend(slot);
  const isOn = () => (box ? el.checked : el.getAttribute('aria-checked') === 'true' || el.getAttribute('aria-pressed') === 'true');
  // data-flip names only a change, so a look that plays something when switched stays still when the page loads
  const follow = () => {
    const now = String(isOn());
    if (slot.dataset.on && slot.dataset.on !== now) slot.dataset.flip = now;
    slot.dataset.on = now;
  };
  follow();
  if (box) {
    el.addEventListener('change', follow);
    followWrites(el, HTMLInputElement.prototype, ['checked'], follow);
    onReset(el, follow);
  }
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
  host.dataset.rostrumLook = scrubberLook(host);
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
  const face = FACE_LOOKS.includes(host.dataset.rostrumLook) ? new SliderFace(host, inputs, host.dataset.rostrumLook) : null;
  const low = () => Number(from.min || 0), span = () => Number(from.max || 100) - low();
  const show = () => {
    const at = input => (span() > 0 ? clamp((Number(input.value) - low()) / span(), 0, 1) : 0);
    host.style.setProperty('--from', String(at(from)));
    host.style.setProperty('--to', String(at(to)));
    lower.textContent = Number(from.value).toFixed(sliderDigits(from, span()));
    upper.textContent = Number(to.value).toFixed(sliderDigits(to, span()));
    if (face) face.update();
  };
  // a bound the span moves itself is written past the follow, show runs once after it
  const native = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  const watch = new MutationObserver(show);
  for (const input of inputs) {
    watch.observe(input, {attributes: true, attributeFilter: ['min', 'max', 'step', 'value']});
    onReset(input, show);
    followWrites(input, HTMLInputElement.prototype, ['value'], show);
    // the keys move one bound, it stops at the other
    input.addEventListener('input', () => {
      if (Number(from.value) > Number(to.value)) native.set.call(input, input === from ? to.value : from.value);
      show();
    });
  }
  let held = null, start = '', pointer = null;
  const carry = e => {
    const box = host.getBoundingClientRect();
    // a drawn face leaves room at the ends of its ruler, the value is read on the ruler the face draws
    const raw = face ? face.valueAt(e.clientX) : low() + clamp((e.clientX - box.left) / box.width, 0, 1) * span();
    const a = Number(from.value), b = Number(to.value);
    if (!held) {
      if (a === b && raw === a) return;
      held = a === b ? (raw < a ? from : to) : Math.abs(raw - a) <= Math.abs(raw - b) ? from : to;
      start = held.value;
    }
    if (held.matches(':disabled')) return;
    const next = held === from ? Math.min(raw, b) : Math.max(raw, a), before = held.value;
    native.set.call(held, String(next));
    if (held.value === before) return;
    held.dispatchEvent(new Event('input', {bubbles: true}));
  };
  host.addEventListener('pointerdown', e => {
    if (e.button || pointer !== null || inputs.every(input => input.matches(':disabled'))) return;
    pointer = e.pointerId;
    host.setPointerCapture(e.pointerId);
    host.setAttribute('data-held', '');
    held = null;
    carry(e);
    e.preventDefault();
  });
  host.addEventListener('pointermove', e => {
    if (pointer === e.pointerId) carry(e);
  });
  const letGo = e => {
    if (pointer !== e.pointerId) return;
    pointer = null;
    host.removeAttribute('data-held');
    const end = held;
    held = null;
    if (!end || end.value === start || end.matches(':disabled')) return;
    if (e.type === 'pointerup') end.dispatchEvent(new Event('change', {bubbles: true}));
    else {
      native.set.call(end, start);
      end.dispatchEvent(new Event('input', {bubbles: true}));
    }
  };
  host.addEventListener('pointerup', letGo);
  host.addEventListener('pointercancel', letGo);
  host.addEventListener('lostpointercapture', letGo);
  show();
}

/* A select shown as a plate in corner brackets that says the chosen value, its menu opens in place of the plate
   The select stays in the page unseen and keeps the value, so code of the page works with it as before
   The options are described in the README */
let selectCount = 0;
const SELECT_WORDS = {all: 'all', search: 'Search…', pickAll: 'All', pickNone: 'None', invert: 'Invert', of: 'of', nothing: 'nothing found', join: 'Match', or: 'any', and: 'every'};
const JOINS = ['or', 'and'];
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
  // the look of the select goes to its plate and menu, a menu in brackets opens out of the plate and closes back into it
  if (select.dataset.rostrumLook) plate.dataset.rostrumLook = list.dataset.rostrumLook = select.dataset.rostrumLook;
  // a list of the line look hangs on a hairline that grows out of the plate, any other stands in corners that open out of it
  if (select.dataset.rostrumLook === 'line') list.dataset.rostrumRail = '';
  else list.dataset.rostrumCorners = '';
  select.after(plate);
  select.classList.add('rostrum-select-box');
  select.tabIndex = -1;
  select.setAttribute('aria-hidden', 'true');
  const said = o => (option ? option(o.value, o.textContent, o) : esc(o.textContent));
  const named = select.getAttribute('aria-label') || (select.labels && select.labels[0] ? select.labels[0].textContent.trim() : '');
  // the page reads and writes the choice through the select, the plate itself through the native index, which raises nothing
  const index = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'selectedIndex');
  const allowed = o => !!o && !o.matches(':disabled, [hidden]') && !o.closest('optgroup[disabled], optgroup[hidden]');
  const usable = () => [...select.options].filter(allowed);
  const allWord = () => select.dataset.rostrumAll || w.all;
  const noneWord = () => select.dataset.rostrumNone || allWord();
  // how several picked choices combine, kept on the select for the page to read
  const joined = () => (many && JOINS.includes(select.dataset.rostrumJoin) ? select.dataset.rostrumJoin : null);
  /* what the plate says, the choice, how many are picked, all or none */
  const sayNow = () => {
    if (!many) {
      const now = select.options[index.get.call(select)];
      return {html: now ? said(now) : '', text: now ? now.textContent.trim() : ''};
    }
    const options = usable(), picked = options.filter(o => o.selected), own = says ? says(picked.map(o => o.value), options.map(o => o.value)) : null;
    if (own != null) return {html: esc(own), text: String(own)};
    if (!picked.length) return {html: esc(noneWord()), text: noneWord()};
    if (picked.length === 1) return {html: said(picked[0]), text: picked[0].textContent.trim()};
    // several picked say how they combine
    const mode = joined(), text = (picked.length === options.length ? allWord() : `${picked.length} ${w.of} ${options.length}`) + (mode ? ` · ${w[mode]}` : '');
    return {html: esc(text), text};
  };
  const plateHtml = now => {
    const options = [...select.options], sizes = options.map(said);
    if (many) {
      const whole = [allWord(), `${options.length} ${w.of} ${options.length}`];
      sizes.push(esc(noneWord()), now.html, ...whole.flatMap(text => (joined() ? JOINS.map(mode => esc(`${text} · ${w[mode]}`)) : [esc(text)])));
    }
    // every choice lies in the plate and only the chosen one shows, so the longest sets the width
    return `<span class="rostrum-select-value"><span>${now.html}</span>` + sizes.map(html => `<span class="rostrum-select-sizer" aria-hidden="true">${html}</span>`).join('') +
      '</span><i class="rostrum-select-mark" aria-hidden="true"></i>';
  };
  let word, sized = false;
  const show = () => {
    const now = sayNow();
    if (!sized) plate.innerHTML = plateHtml(now);
    else if (word !== now.html) plate.firstElementChild.firstElementChild.innerHTML = now.html;
    if (named) plate.setAttribute('aria-label', now.text ? `${named}: ${now.text}` : named);
    plate.disabled = select.disabled;
    // only an open list takes the new rows: a list that folds back after a choice keeps the rows it folds,
    // new rows written into it would stand there whole until it hides, the next open writes the list anew
    if (popup) {
      if (!sized) head.innerHTML = plate.innerHTML;
      else if (word !== now.html) head.firstElementChild.firstElementChild.innerHTML = now.html;
      if (select.matches(':disabled')) close();
      else if (!sized || !many) rows();
      else marks();
    }
    word = now.html;
    sized = true;
  };
  const head = document.createElement('div'), tools = document.createElement('div'), body = document.createElement('div');
  head.className = 'rostrum-select-head';
  head.setAttribute('aria-hidden', 'true');
  body.className = 'rostrum-select-rows';
  tools.className = 'rostrum-select-tools';
  tools.innerHTML = `<input type="search" class="rostrum-select-search" autocomplete="off" spellcheck="false" placeholder="${esc(w.search)}" aria-label="${esc(w.search)}">` +
    `<div class="rostrum-select-bulk"><button type="button" data-bulk="all">${esc(w.pickAll)}</button><button type="button" data-bulk="none">${esc(w.pickNone)}</button>` +
    `<button type="button" data-bulk="invert">${esc(w.invert)}</button>` +
    bulk.map((more, i) => `<button type="button" data-bulk="more:${i}"${more.title ? ` title="${esc(more.title)}"` : ''}>${esc(more.label)}</button>`).join('') + '<span></span></div>' +
    `<div class="rostrum-select-join" role="radiogroup" aria-label="${esc(w.join)}"><span aria-hidden="true">${esc(w.join)}</span>` +
    JOINS.map(mode => `<button type="button" role="radio" data-join="${mode}">${esc(w[mode])}</button>`).join('') + '</div>';
  /** @type {HTMLInputElement} */
  const search = tools.querySelector('input');
  /** @type {HTMLElement} */ (tools.querySelector('.rostrum-select-bulk')).hidden = !many;
  /** @type {HTMLElement} */
  const joins = tools.querySelector('.rostrum-select-join');
  joins.hidden = !joined();
  list.append(head, body);
  // the search stands in a menu of many and in a long menu of one, it is decided when the menu opens
  const searching = () => tools.parentElement === list;
  let changed = false;
  const rows = () => {
    const query = searching() ? search.value.trim() : '', now = index.get.call(select);
    const shown = [...select.options].map((o, i) => [o, i]).filter(([o, i]) => allowed(o) && (many || i !== now) && (!query || match(query, o.textContent)));
    body.innerHTML = shown.map(([o, i]) => `<button type="button" role="option" data-at="${i}" aria-selected="${o.selected}">` +
      (many ? '<i class="rostrum-select-check" aria-hidden="true"></i>' : '') + `<span class="rostrum-select-label">${said(o)}</span>` +
      (o.dataset.note ? `<span class="rostrum-select-note">${esc(o.dataset.note)}</span>` : '') + '</button>').join('') ||
      (searching() ? `<div class="rostrum-select-nothing">${esc(w.nothing)}</div>` : '');
    if (many) marks();
  };
  const marks = () => {
    const options = usable();
    for (const button of body.querySelectorAll('button')) {
      const selected = String(!!select.options[Number(button.dataset.at)]?.selected);
      if (button.getAttribute('aria-selected') !== selected) button.setAttribute('aria-selected', selected);
    }
    const count = tools.querySelector('.rostrum-select-bulk span');
    const text = `${options.filter(o => o.selected).length} ${w.of} ${options.length}`;
    if (count.textContent !== text) count.textContent = text;
    const mode = joined();
    joins.hidden = !mode;
    for (const button of joins.querySelectorAll('button')) button.setAttribute('aria-checked', String(button.dataset.join === mode));
  };
  // the first row of the menu copies the plate, so its word and mark stay where they stood
  const copyPlate = () => {
    const style = getComputedStyle(plate);
    Object.assign(head.style, {height: `${plate.offsetHeight}px`, padding: style.padding, columnGap: style.columnGap, font: style.font, letterSpacing: style.letterSpacing});
  };
  const ownEvents = new WeakSet();
  const tell = () => {
    for (const type of ['input', 'change']) {
      const event = new Event(type, {bubbles: true});
      ownEvents.add(event);
      select.dispatchEvent(event);
    }
    show();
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
    if (popup || select.matches(':disabled')) return;
    const options = usable();
    if (!many && !options.some(o => !o.selected)) return;
    head.innerHTML = plate.innerHTML;
    if (many || options.length >= searchFrom) body.before(tools);
    else tools.remove();
    search.value = '';
    rows();
    // the plate stays where it stands and the rows under it come out of it one after another
    popup = openPopup(plate, list, {at: 'over', placed: copyPlate, keys, closed, gone: () => list.remove(), unfold: () => [...(searching() ? [tools] : []), ...body.children]});
    // the plate is the first row of the menu while it is open
    plate.style.visibility = 'hidden';
    /** @type {HTMLElement | null} */
    const first = searching() ? search : body.querySelector('button');
    if (first) focusPopupRow(first);
  };
  // a change of many is told at once with live, else once when the menu closes
  const touched = () => {
    show();
    if (live) tell();
    else changed = true;
  };
  const pick = at => {
    if (select.matches(':disabled') || !allowed(select.options[at])) return;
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
  plate.addEventListener('click', () => (popup ? close() : open()));
  plate.addEventListener('keydown', e => {
    if (!['ArrowDown', 'ArrowUp'].includes(e.key)) return;
    e.preventDefault();
    open();
  });
  head.addEventListener('click', () => close());
  list.addEventListener('click', e => {
    if (!popup || select.matches(':disabled')) return;
    const t = targetOf(e), row = t.closest('button[data-at]'), pressed = t.closest('button[data-bulk]'), turned = t.closest('button[data-join]');
    if (turned) {
      if (joined() === turned.dataset.join) return;
      select.dataset.rostrumJoin = turned.dataset.join;
      touched();
    } else if (row) {
      pick(Number(row.dataset.at));
      if (many && row.isConnected) focusPopupRow(row);
    } else if (pressed) {
      const mode = pressed.dataset.bulk, more = mode.startsWith('more:') ? bulk[Number(mode.slice(5))] : null;
      if (more) {
        const wanted = new Set(more.values().map(String));
        for (const o of usable()) if (more.replace || wanted.has(o.value)) o.selected = wanted.has(o.value);
      } else {
        // what the search shows is what the buttons act on
        const shown = [...body.querySelectorAll('button[data-at]')].map(row => select.options[Number(/** @type {HTMLElement} */ (row).dataset.at)]);
        for (const o of shown) if (allowed(o)) o.selected = mode === 'all' ? true : mode === 'none' ? false : !o.selected;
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
      if (items.length) focusPopupRow(items[(to + items.length) % items.length]);
      return true;
    };
    if (inSearch && (e.key === 'Home' || e.key === 'End')) return true;
    if (many && e.key === 'Tab') {
      const toolsAndRow = [search, ...[...tools.querySelectorAll('button')].filter(b => !b.closest('[hidden]')), items[Math.max(0, at)]];
      const next = toolsAndRow[toolsAndRow.indexOf(/** @type {any} */ (document.activeElement)) + (e.shiftKey ? -1 : 1)];
      if (!next) return false;
      e.preventDefault();
      focusPopupRow(next);
      return true;
    }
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
      if (later) focusPopupRow(later);
      return true;
    }
    return false;
  };
  followWrites(select, HTMLSelectElement.prototype, ['value', 'selectedIndex'], show);
  const sync = e => {
    if (!ownEvents.has(e)) show();
  };
  select.addEventListener('change', sync);
  select.addEventListener('input', sync);
  onReset(select, () => {
    changed = false;
    show();
  });
  const watch = new MutationObserver(records => {
    if (records.some(r => r.attributeName !== 'selected' && (r.attributeName !== 'data-rostrum-join' || !JOINS.includes(r.oldValue) || !joined()))) sized = false;
    show();
  });
  watch.observe(select, {childList: true, subtree: true, characterData: true, attributes: true, attributeOldValue: true, attributeFilter: ['disabled', 'hidden', 'selected', 'label', 'value', 'data-note', 'data-rostrum-all', 'data-rostrum-none', 'data-rostrum-join']});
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
  // one mark slides under the chosen word, the marks of the corners go to its two ends
  const shown = ['mark', 'edge', 'edge'].map((kind, i) => {
    const el = document.createElement('i');
    el.className = `rostrum-segments-${kind}`;
    el.setAttribute('aria-hidden', 'true');
    if (kind === 'edge') el.dataset.side = i === 1 ? 'from' : 'to';
    host.append(el);
    return el;
  });
  const place = () => {
    const lit = buttons().find(b => b.dataset.value === chosen);
    host.style.setProperty('--k', lit ? String(lit.offsetWidth / 100) : '0');
    if (!lit) return;
    host.style.setProperty('--x', `${lit.offsetLeft}px`);
    host.style.setProperty('--x2', `${lit.offsetLeft + lit.offsetWidth}px`);
  };
  const sizes = new ResizeObserver(place);
  sizes.observe(host);
  // the first place is taken without motion, only a later choice slides there
  requestAnimationFrame(() => requestAnimationFrame(() => host.setAttribute('data-ready', '')));
  const mark = () => {
    const all = buttons(), lit = all.find(b => b.dataset.value === chosen && !b.disabled) || all.find(b => !b.disabled);
    for (const b of all) {
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(b.dataset.value === chosen));
      b.tabIndex = b === lit ? 0 : -1;
    }
    place();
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
      sizes.disconnect();
      for (const el of shown) el.remove();
      host.classList.remove('rostrum-segments');
      host.removeAttribute('data-ready');
      host.removeAttribute('role');
      for (const b of buttons()) {
        b.removeAttribute('role');
        b.removeAttribute('aria-checked');
        b.removeAttribute('tabindex');
      }
    },
  };
}

/* the elements under root that match the selector, root itself among them when it matches: the table dresses one changed object at a time */
function within(root, selector) {
  const found = [...root.querySelectorAll(selector)];
  return root instanceof Element && root.matches(selector) ? [root, ...found] : found;
}

/* dresses every span, scrubber, switch, select and drawn scrollbar under root that is not dressed yet, a selector left empty dresses none of that kind */
export function dressControls(root, {scrubbers = 'input[type="range"]', switches = '[role="switch"]', spans = '[data-rostrum-span=""]', selects = 'select[data-rostrum-select]',
  scrolls = '[data-rostrum-scroll]', scrollers = true} = {}) {
  if (scrolls) for (const box of within(root, scrolls)) dressScroll(/** @type {HTMLElement} */ (box));
  // every other box that scrolls on the table gets the bar of the engine too, fill, the way data-rostrum-scroll with no look does
  if (scrollers) dressScrollers(root);
  if (selects) for (const select of within(root, selects)) if (!select.closest('[data-rostrum-plain]')) dressSelect(/** @type {HTMLSelectElement} */ (select));
  if (spans) for (const host of within(root, spans)) if (!host.closest('[data-rostrum-plain]')) dressSpan(/** @type {HTMLElement} */ (host));
  if (scrubbers) for (const input of within(root, scrubbers)) if (!input.closest('[data-rostrum-plain]')) dressScrubber(/** @type {HTMLInputElement} */ (input));
  if (switches) for (const el of within(root, switches)) if (!el.closest('[data-rostrum-plain]')) dressSwitch(/** @type {HTMLElement} */ (el));
}
