/* The site about Rostrum, made with Rostrum
   The text lives in index.html so it can be read without the engine, this code lays it out and fills the numbers in */
import {createRostrum} from '../index.js';
import {CAMERA_F} from '../camera/camera.js';
import {Facet} from '../controls/facet.js';
import {Lookup} from '../controls/lookup.js';
import {PeriodPicker} from '../controls/calendar.js';
import {wallClock} from '../lib/util.js';

// every file of the engine, its size is counted from the file itself, see countModules
const MODULES = [
  ['index.js', 'engine', 'createRostrum, the engine object and its options'],
  ['scene/scene.js', 'engine', 'the WebGL table, its lighting and adaptive resolution'],
  ['lib/diagnose.js', 'optional', 'built-in profiler for diagnosing slow machines'],
  ['controls/calendar.js', 'optional', 'date range picker with typed digits and a calendar'],
  ['rostrum.css', 'style', 'engine styles: design tokens, frame UI and controls'],
  ['controls/faces.js', 'engine', 'the drawn looks of sliders: lens, shape and scale'],
  ['controls/scrollbars.js', 'engine', 'drawn scrollbars'],
  ['controls/dialog.js', 'optional', 'modal questions and messages'],
  ['controls/controls.js', 'engine', 'restyled native inputs: sliders, switches, selects, segmented controls'],
  ['charts/charts.js', 'optional', 'chart helpers, glass bars and animated transitions'],
  ['draw/fx.js', 'engine', 'entrance animations and change detection for updates'],
  ['controls/unfold.js', 'optional', 'table rows that expand into detail cards'],
  ['table/object.js', 'engine', 'a single object: its position, size and scale'],
  ['camera/camera.js', 'engine', 'spring-based camera'],
  ['pictures/gallery.js', 'optional', 'image gallery with pagination and multi-select'],
  ['camera/input.js', 'engine', 'wheel, keyboard and drag input'],
  ['controls/clock.js', 'optional', 'time-of-day sliders for the date range picker'],
  ['table/carry.js', 'engine', 'moving and resizing objects'],
  ['table/tray.js', 'engine', 'object menu'],
  ['frame/popups.js', 'engine', 'popups and chart point tooltips'],
  ['frame/maps.js', 'engine', 'map of the table and minimap of the current tab'],
  ['controls/selection.js', 'optional', 'text filter bar with saved presets'],
  ['table/workbench.js', 'engine', 'workbench tab for copies of objects'],
  ['frame/stops.js', 'optional', 'jump bar for the objects of the current tab'],
  ['frame/focus.js', 'engine', 'focus-pull blur around popups'],
  ['elements.js', 'optional', 'custom elements for an HTML-only setup'],
  ['controls/pager.js', 'optional', 'pagination control'],
  ['controls/lookup.js', 'optional', 'autocomplete field for exact values'],
  ['draw/writing.js', 'engine', 'typed-out text effect'],
  ['table/neighbours.js', 'engine', 'showing and preparing neighbouring tabs'],
  ['draw/lazy.js', 'engine', 'frame-budgeted rendering while the camera moves'],
  ['frame/settings.js', 'engine', 'settings menu: snapshots, flight, maps'],
  ['controls/popup.js', 'engine', 'shared dropdown list for selects, pagers and menus'],
  ['lib/blackbox.js', 'engine', 'crash recorder that keeps recent events across sessions'],
  ['scene/pace.js', 'engine', 'adaptive resolution logic'],
  ['lib/util.js', 'engine', 'shared helpers'],
  ['draw/updates.js', 'engine', 'the light on objects whose data are on their way'],
  ['draw/holds.js', 'engine', 'opening a tab whose data arrive piece by piece'],
  ['draw/digits.js', 'engine', 'animated number transitions'],
  ['table/arrangement.js', 'engine', 'saved layouts and snapshots'],
  ['table/layout.js', 'engine', 'default layout in two-column lanes'],
  ['pictures/enlarge.js', 'optional', 'lightbox for a single image'],
  ['controls/facet.js', 'optional', 'toggle filter with a count'],
  ['table/surfaces.js', 'engine', 'object discovery and stable keys'],
  ['table/table.js', 'engine', 'grid of tabs on the table'],
  ['controls/menu.js', 'optional', 'dropdown menu for buttons'],
  ['camera/flight.js', 'engine', 'fly-to animation between tabs'],
  ['scene/emitters.js', 'engine', 'light sources: objects and accents'],
  ['frame/ground.js', 'optional', 'edge gradient behind the tab bar or title'],
  ['elements.css', 'style', 'styles for the title and tab bar of the custom elements'],
  ['charts/shares.js', 'optional', 'proportion bars'],
].map(([file, kind, role]) => ({file, lines: null, kb: null, kind, role}));

const KINDS = [{id: 'engine', label: 'Engine', mark: 'oklch(84% 0.08 215)'}, {id: 'optional', label: 'Optional', mark: 'oklch(85% 0.09 150)'}, {id: 'style', label: 'Styles', mark: 'oklch(86% 0.09 85)'}];
const COLUMN = '#8fd3ff';
const LIVE_MS = 150;
const FRAMES_KEPT = 120;
const $ = id => document.getElementById(id);
const grouped = n => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

const rostrum = createRostrum({
  frame: document.querySelector('main'),
  plane: document.querySelector('main .plane'),
  tabs: ['bench', 'start', 'camera', 'scene', 'charts', 'data', 'controls', 'popups'],
  start: 'start',
  workbench: 'bench',
  storage: 'rostrum-site.',
  place: {bench: [0, 0], start: [1, 0], camera: [2, 0], scene: [3, 0], popups: [4, 0], charts: [1, 1], data: [2, 1], controls: [3, 1]},
  rail: document.querySelector('nav'),
  head: document.querySelector('.site-head'),
  left: 34,
  top: 70,
  bottom: 56,
  titleOf: tab => (tab === 'bench' ? 'Workbench' : document.querySelector(`nav [data-tab="${tab}"]`).textContent),
  surfaces: section => [...section.querySelectorAll(':scope > .card')],
  plan: (tab, items) => items.map(el => ({el, lane: Number(el.dataset.rostrumLane) || 0, span: Number(el.dataset.rostrumSpan) || 1})),
  redraw: tab => {
    if (tab === 'charts') drawSizes();
  },
  wheelIgnore: '.rostrum-period-panel, .rostrum-period-stamp',
  handIgnore: 'header,button,a,input,select,textarea,summary,label,option,[role="button"],th[data-sort],.rostrum-period',
});
window.rostrum = rostrum;

/* ---------- facts of the first tab ---------- */
$('factModules').textContent = String(MODULES.length);
$('countRange').max = String(MODULES.length);

/* ---------- live numbers, written into text nodes so the engine does not take them for new content ---------- */
const liveCells = new Map([...document.querySelectorAll('[data-live]')].map(el => {
  if (!el.firstChild) el.append('');
  return [el, el.dataset.live];
}));
const frames = [];
let lastFrame = 0, liveOn = true, liveFrame = 0, liveTimer = 0;
const tickFrames = now => {
  if (lastFrame) frames.push(now - lastFrame);
  if (frames.length > FRAMES_KEPT) frames.shift();
  lastFrame = now;
  liveFrame = requestAnimationFrame(tickFrames);
};

const readouts = () => {
  const {camera} = rostrum, scene = rostrum.scene?.gl && rostrum.scene, k = camera.scale, recent = frames.slice(-30), mean = recent.length ? recent.reduce((a, b) => a + b, 0) / recent.length : 0;
  return {
    x: grouped(camera.x),
    y: grouped(camera.y),
    h: (camera.h / CAMERA_F).toFixed(2),
    tab: rostrum.tab,
    fps: mean ? grouped(1000 / mean) : 'measuring',
    ratio: scene ? scene.ratio.toFixed(2) : 'no WebGL',
    ratio2: scene ? scene.ratio.toFixed(2) : 'no WebGL',
    speed: grouped(Math.hypot(camera.vx || 0, camera.vy || 0) / k * 1000),
    left: grouped(Math.hypot(camera.goalX - camera.x, camera.goalY - camera.y) / k),
    emitters: scene ? String(scene.emitterCount) : 'no WebGL',
    canvas: scene && scene.canvas ? `${scene.canvas.width} × ${scene.canvas.height}` : 'none',
    period: !scene ? 'no WebGL' : scene.pace.period ? scene.pace.period.toFixed(1) : 'measuring',
    lite: !scene ? 'no WebGL' : scene.lite ? 'on' : 'off',
  };
};

function refreshLive() {
  const now = readouts();
  for (const [el, key] of liveCells) {
    const tab = el.closest('section').id.slice(2);
    if (!rostrum.isLive(tab) || !(key in now)) continue;
    if (el.firstChild.data !== now[key]) el.firstChild.data = now[key];
  }
  drawFrames();
  followHeight();
}

function measureLive() {
  cancelAnimationFrame(liveFrame);
  clearInterval(liveTimer);
  lastFrame = 0;
  frames.length = 0;
  if (!liveOn || document.hidden || rostrum.abort.signal.aborted) return;
  liveFrame = requestAnimationFrame(tickFrames);
  liveTimer = setInterval(refreshLive, LIVE_MS);
}
rostrum.listen(document, 'visibilitychange', measureLive);
rostrum.abort.signal.addEventListener('abort', measureLive, {once: true});
measureLive();

/* ---------- camera height on a scrubber ---------- */
const heightRange = $('heightRange');
let heightHeld = false;
heightRange.addEventListener('pointerdown', () => { heightHeld = true; });
heightRange.addEventListener('pointerup', () => { heightHeld = false; });
heightRange.addEventListener('input', () => rostrum.camera.moveTo(undefined, undefined, Number(heightRange.value) * CAMERA_F));
function followHeight() {
  if (heightHeld || document.activeElement === heightRange || !rostrum.isLive('camera')) return;
  const h = (rostrum.camera.goalH / CAMERA_F).toFixed(2);
  if (heightRange.value !== h) heightRange.value = h;
}

for (const button of document.querySelectorAll('[data-fly]')) {
  button.addEventListener('click', () => document.querySelector(`nav [data-tab="${button.dataset.fly}"]`).click());
}

/* ---------- light of the room ---------- */
let roomBase = [1, 1, 1], lamps = 1;
const lightRoom = () => rostrum.roomLight(roomBase.map(v => v * lamps));
for (const button of document.querySelectorAll('[data-room]')) {
  button.addEventListener('click', () => {
    roomBase = button.dataset.room.split(',').map(Number);
    for (const other of button.parentElement.children) other.classList.toggle('on', other === button);
    lightRoom();
  });
}
$('lampRange').addEventListener('input', e => {
  lamps = Number(e.target.value);
  lightRoom();
});

/* ---------- the chart of the modules ---------- */
let measure = 'lines', shownColumns = 16;
const sizesHolder = document.querySelector('#sizes .chart'), sizesTip = globalThis.ChartCore.newTip();
sizesHolder.append(sizesTip);
function drawSizes() {
  const ChartCore = globalThis.ChartCore, plot = $('sizesPlot');
  if (MODULES.some(m => m.lines == null)) return;
  const rows = [...MODULES].sort((a, b) => b.lines - a.lines).slice(0, shownColumns);
  const value = m => (measure === 'lines' ? m.lines : m.kb), most = Math.max(...rows.map(value));
  const power = 10 ** Math.floor(Math.log10(most / 5)), step = power * [1, 2, 5, 10].find(k => k * power >= most / 5), top = Math.ceil(most / step) * step;
  // the chart is drawn at its real width, so its words are not stretched
  const f = ChartCore.frame(ChartCore.widthOf(plot, 360, 1100), 220, {left: 44, right: 8, top: 10, bottom: 26}), band = f.band(rows.length), y = f.y(0, top);
  let svg = f.svg();
  for (const tick of ChartCore.stepTicks({lo: 0, hi: top, step})) svg += f.gridRow(y(tick), grouped(tick));
  rows.forEach((m, i) => {
    svg += ChartCore.column({x: band.at(i) + 3, y: y(value(m)), w: Math.max(2, band.w - 6), h: y(0) - y(value(m)), color: COLUMN, key: m.file});
  });
  svg += f.columnLabels(band, rows.map(m => m.file.replace(/\.(js|css)$/, '')));
  svg += f.crossing('stroke="var(--rostrum-hair-strong)" visibility="hidden"') + '</svg>';
  globalThis.ChartCore.swap(plot, svg);
  ChartCore.bandHover(plot.querySelector('svg'), sizesTip, {W: f.W, L: f.L, band, html: i => `${rows[i].file} · ${grouped(rows[i].lines)} lines · ${rows[i].kb.toFixed(1)} KB`});
}
for (const button of document.querySelectorAll('[data-measure]')) {
  button.addEventListener('click', () => {
    measure = button.dataset.measure;
    for (const other of button.parentElement.children) other.classList.toggle('on', other === button);
    drawSizes();
  });
}
$('countRange').addEventListener('input', e => {
  shownColumns = Number(e.target.value);
  drawSizes();
});

/* ---------- frames of this page ---------- */
const framesLine = document.querySelector('#framesPlot polyline'), rhythm = document.querySelector('#framesPlot .rhythm');
function drawFrames() {
  if (!rostrum.isLive('charts') || frames.length < 2) return;
  const period = rostrum.scene?.gl && rostrum.scene.pace.period, top = Math.max(period * 3, Math.max(...frames) * 1.15);
  const at = v => (160 - Math.min(v, top) / top * 150).toFixed(1);
  framesLine.setAttribute('points', frames.map((gap, i) => `${(i * 600 / (FRAMES_KEPT - 1)).toFixed(1)},${at(gap)}`).join(' '));
  rhythm.style.display = period ? '' : 'none';
  if (period) {
    rhythm.setAttribute('y1', at(period));
    rhythm.setAttribute('y2', at(period));
  }
  const sorted = [...frames].sort((a, b) => a - b), note = document.querySelector('[data-live="framesNote"]');
  const mid = sorted.length >> 1, median = (sorted[mid] + sorted[(sorted.length - 1) >> 1]) / 2;
  const text = `median ${median.toFixed(1)} ms · longest ${sorted[sorted.length - 1].toFixed(1)} ms · display ${period ? period.toFixed(1) + ' ms' : '—'}`;
  if (note.firstChild.data !== text) note.firstChild.data = text;
}

/* ---------- the table of the modules ---------- */
const facetState = Object.fromEntries(KINDS.map(kind => [kind.id, 'off']));
for (const kind of KINDS) {
  const host = document.createElement('span');
  $('kindFilters').append(host);
  const facet = new Facet(host, {label: kind.label, mark: kind.mark, not: 'not', format: n => String(n), change: state => {
    facetState[kind.id] = state;
    facet.setState(state);
    drawModules();
  }});
  facet.show({with: MODULES.filter(m => m.kind === kind.id).length, without: MODULES.filter(m => m.kind !== kind.id).length});
}
// a press on a heading sorts by it, a second turns the order, a third gives the order of the source back
let sort = null;
const shownModules = () => {
  const wanted = KINDS.filter(kind => facetState[kind.id] === 'include').map(kind => kind.id);
  const rows = MODULES.filter(m => facetState[m.kind] !== 'exclude' && (!wanted.length || wanted.includes(m.kind)));
  if (!sort) return rows;
  const sign = sort.dir === 'asc' ? 1 : -1;
  return rows.sort((a, b) => {
    const av = a[sort.key], bv = b[sort.key];
    if (av == null || bv == null) return Number(av == null) - Number(bv == null);
    return sign * (typeof av === 'number' ? av - bv : av.localeCompare(bv));
  });
};
for (const th of document.querySelectorAll('#moduleTable th[data-sort]')) {
  th.tabIndex = 0;
  const press = () => {
    const key = th.dataset.sort, numeric = key === 'lines' || key === 'kb', first = numeric ? 'desc' : 'asc';
    if (!sort || sort.key !== key) sort = {key, dir: first};
    else if (sort.dir === first) sort = {key, dir: first === 'asc' ? 'desc' : 'asc'};
    else sort = null;
    for (const other of th.parentElement.children) {
      const dir = sort && other === th ? sort.dir : null;
      other.classList.toggle('sort-asc', dir === 'asc');
      other.classList.toggle('sort-desc', dir === 'desc');
      if (dir) other.setAttribute('aria-sort', dir === 'asc' ? 'ascending' : 'descending');
      else other.removeAttribute('aria-sort');
    }
    drawModules();
  };
  th.addEventListener('click', press);
  th.addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    press();
  });
}
function drawModules() {
  const rows = shownModules();
  $('moduleRows').innerHTML = rows.map(m => `<tr data-file="${m.file}"><td>${m.file}</td><td>${m.role}</td><td class="n">${m.lines == null ? unavailable : grouped(m.lines)}</td><td class="n">${m.kb == null ? unavailable : m.kb.toFixed(1)}</td><td>${m.kind}</td></tr>`).join('');
  countShown(rows);
}
function countShown(rows = shownModules()) {
  $('shownFiles').textContent = String(rows.length);
  const missing = rows.some(m => m.lines == null);
  $('shownLines').textContent = missing ? unavailable : grouped(rows.reduce((sum, m) => sum + m.lines, 0));
  $('shownKb').textContent = missing ? unavailable : grouped(rows.reduce((sum, m) => sum + m.kb, 0));
}

/* reads every file of the engine and counts its lines and bytes, the largest one stands first */
let unavailable = '…';
countShown();
async function countModules() {
  const sizes = await Promise.allSettled(MODULES.map(async m => {
    const answer = await fetch(new URL(`../${m.file}`, import.meta.url), {priority: 'low'});
    if (!answer.ok) throw new Error(`HTTP ${answer.status} ${answer.statusText}`);
    const bytes = new Uint8Array(await answer.arrayBuffer());
    let lines = 0;
    for (const byte of bytes) if (byte === 10) lines++;
    return {lines, kb: bytes.length / 1024};
  }));
  unavailable = '—';
  const failed = [];
  sizes.forEach((result, index) => {
    const m = MODULES[index];
    if (result.status === 'fulfilled') Object.assign(m, result.value);
    else {
      failed.push(m.file);
      console.error(`${wallClock()} rostrum site: could not count ${m.file}`, result.reason);
    }
  });
  MODULES.sort((a, b) => b.lines - a.lines);
  $('factLines').textContent = failed.length ? unavailable : grouped(MODULES.reduce((sum, m) => sum + m.lines, 0));
  if (failed.length) $('sizesPlot').textContent = $('factLines').title = `Could not count ${failed.join(', ')}`;
  drawModules();
  drawSizes();
}
if (document.readyState === 'complete') countModules();
else window.addEventListener('load', countModules, {once: true});

const pointAtModule = file => {
  const row = document.querySelector(`#moduleRows tr[data-file="${CSS.escape(file)}"]`);
  if (!row) return;
  row.scrollIntoView({block: 'center'});
  rostrum.whenCalm().then(() => rostrum.pointAt(row));
};
new Lookup($('moduleFind'), {
  length: Math.max(...MODULES.map(m => m.file.length)),
  clean: text => text.trim().toLowerCase(),
  suggest: text => (text ? MODULES.filter(m => m.file.includes(text)).slice(0, 6).map(m => ({value: m.file, note: m.lines == null ? unavailable : `${m.lines} lines`})) : []),
  choose: pointAtModule,
  facts: file => {
    const m = MODULES.find(item => item.file === file);
    return m ? m.role : 'no such file';
  },
  action: {label: 'Point at it', run: pointAtModule},
  labels: {clear: 'Clear', over: n => `${n} characters, longer than any file name`},
});

$('recount').addEventListener('click', () => {
  const answer = new Promise(resolve => setTimeout(resolve, 900)).then(() => countShown());
  rostrum.updating([$('shown')], answer);
});

/* ---------- a period on sample data, a day is its start in wall clock seconds counted as UTC ---------- */
const DAY = 86400;
const wallNow = () => {
  const d = new Date();
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()) / 1000;
};
const today = Math.floor(wallNow() / DAY) * DAY;
// the same numbers on every load, a busy weekday rhythm with a few peaks
const sampleOf = (seed, most) => Math.round(most * (0.5 + 0.5 * Math.abs(Math.sin(seed * 12.9898) * 43758.5453 % 1)));
const sampleDays = Array.from({length: 150}, (_, i) => {
  const t = today - (149 - i) * DAY, weekday = new Date(t * 1000).getUTCDay(), events = sampleOf(i, weekday === 0 || weekday === 6 ? 40 : 120);
  return {t, values: {events, peaks: events > 110 ? 1 : 0}};
});
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const stamp = t => new Date(t * 1000).toISOString().slice(0, 16).replace('T', ' ');
const picker = new PeriodPicker($('periodHost'), {
  load: async () => ({buckets: sampleDays}),
  loadHours: async day => ({buckets: Array.from({length: 24}, (_, h) => ({t: day + h * 3600, values: {events: h < 7 ? sampleOf(day / DAY + h, 2) : sampleOf(day / DAY + h, 9), peaks: 0}}))}),
  failed: error => console.error('period', error),
  bar: 'events',
  marks: [{name: 'peaks', color: 'oklch(80% 0.12 60)'}],
  pick: ({from, to}) => { $('periodSaid').textContent = `${stamp(from)} to ${stamp(to - 60)}`; },
  rangeText: (from, to) => `${stamp(from)} to ${stamp(to - 60)}`,
  lengthText: (from, to) => {
    const minutes = Math.round((to - from) / 60), days = Math.floor(minutes / 1440);
    return days ? `${days} d` : `${Math.floor(minutes / 60)} h ${minutes % 60 ? `${minutes % 60} min` : ''}`.trim();
  },
  summary: (totals, exact) => `${exact ? '' : '≈ '}${grouped(totals.events || 0)} events · ${totals.peaks || 0} peak day${totals.peaks === 1 ? '' : 's'}`,
  presets: () => [['Last 24 hours', 1], ['Week', 7], ['Month', 30]].map(([label, days]) => ({label, run: () => {
    const now = wallNow();
    picker.show(now - days * DAY, now + 60);
    $('periodSaid').textContent = `${stamp(now - days * DAY)} to ${stamp(now)}`;
  }})),
  now: wallNow,
  wholeText: 'all of it',
  placeholder: '-2 h, 3.03-9.03',
  notUnderstood: 'not a date or a time',
  endBeforeStart: 'the end is before the start',
  words: {
    from: 'from', to: 'to', calendar: 'Calendar', today: 'today', yesterday: 'yesterday',
    parts: {day: 'day', month: 'month', year: 'year', hour: 'hours', minute: 'minutes'},
    months: MONTHS, monthsShort: MONTHS.map(m => m.slice(0, 3).toLowerCase()), weekdays: ['mo', 'tu', 'we', 'th', 'fr', 'sa', 'su'],
    units: {minute: ['min', 'm', 'minute', 'minutes'], hour: ['h', 'hour', 'hours'], day: ['d', 'day', 'days'], week: ['w', 'week', 'weeks'], month: ['mo', 'month', 'months'], year: ['y', 'year', 'years']},
  },
});
picker.show(today - 6 * DAY, today + DAY);
picker.refresh();
$('periodSaid').textContent = `${stamp(today - 6 * DAY)} to ${stamp(today + DAY - 60)}`;

/* ---------- switches ---------- */
const switchOf = (id, set) => {
  const el = $(id), flip = () => {
    const on = el.getAttribute('aria-checked') !== 'true';
    el.setAttribute('aria-checked', String(on));
    set(on);
  };
  el.addEventListener('click', flip);
  el.addEventListener('keydown', e => {
    if (e.key !== ' ' && e.key !== 'Enter') return;
    e.preventDefault();
    flip();
  });
  return el;
};
$('flightSwitch').setAttribute('aria-checked', String(rostrum.flightOn));
switchOf('flightSwitch', on => { rostrum.flightOn = on; });
const deviceLite = rostrum.scene ? rostrum.scene.liteByDevice : false;
$('liteSwitch').setAttribute('aria-checked', String(!!(rostrum.scene && rostrum.scene.lite)));
switchOf('liteSwitch', on => {
  const {scene} = rostrum;
  if (!scene) return;
  scene.lite = on || deviceLite;
  scene.liteByDevice = on || deviceLite;
  scene.resize();
});
switchOf('namesSwitch', on => { liveOn = on; measureLive(); });

/* ---------- popups ---------- */
const popup = $('popup'), popupButton = $('popupButton');
const showPopup = open => {
  popup.hidden = !open;
  popupButton.setAttribute('aria-expanded', String(open));
};
popupButton.addEventListener('click', () => showPopup(popup.hidden));
window.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !popup.hidden) showPopup(false);
});
window.addEventListener('pointerdown', e => {
  if (!popup.hidden && !popup.contains(e.target) && e.target !== popupButton) showPopup(false);
});
$('dialogButton').addEventListener('click', () => $('dialog').showModal());
