/* The site about Rostrum, made with Rostrum
   The text lives in index.html so it can be read without the engine, this code lays it out and fills the numbers in */
import {createRostrum} from '../index.js';
import {CAMERA_F} from '../camera/camera.js';
import {Facet} from '../controls/facet.js';
import {Lookup} from '../controls/lookup.js';
import {PeriodPicker} from '../controls/calendar.js';

// every file of the engine with its size, counted from the repository
const MODULES = [
  ['index.js', 1113, 47.2, 'engine', 'createRostrum, the engine object and its options'],
  ['scene/scene.js', 961, 46.2, 'engine', 'the WebGL table, its lighting and adaptive resolution'],
  ['lib/diagnose.js', 829, 40.2, 'optional', 'built-in profiler for diagnosing slow machines'],
  ['controls/calendar.js', 789, 35.3, 'optional', 'date range picker with typed digits and a calendar'],
  ['rostrum.css', 683, 78.7, 'style', 'engine styles: design tokens, frame UI and controls'],
  ['controls/controls.js', 545, 24.8, 'engine', 'restyled native inputs: sliders, switches, selects, segmented controls'],
  ['charts/charts.js', 508, 23.1, 'optional', 'chart helpers, glass bars and animated transitions'],
  ['draw/fx.js', 427, 20.1, 'engine', 'entrance animations and change detection for updates'],
  ['controls/unfold.js', 394, 18.6, 'optional', 'table rows that expand into detail cards'],
  ['table/object.js', 363, 15.2, 'engine', 'a single object: its position, size and scale'],
  ['camera/camera.js', 351, 11.1, 'engine', 'spring-based camera'],
  ['pictures/gallery.js', 348, 16.9, 'optional', 'image gallery with pagination and multi-select'],
  ['camera/input.js', 337, 14.8, 'engine', 'wheel, keyboard and drag input'],
  ['controls/clock.js', 321, 13.1, 'optional', 'time-of-day sliders for the date range picker'],
  ['table/carry.js', 312, 11.4, 'engine', 'moving and resizing objects'],
  ['table/tray.js', 308, 13.5, 'engine', 'object menu'],
  ['frame/popups.js', 304, 15.2, 'engine', 'popups and chart point tooltips'],
  ['frame/maps.js', 303, 13.8, 'engine', 'map of the table and minimap of the current tab'],
  ['controls/selection.js', 275, 11.3, 'optional', 'text filter bar with saved presets'],
  ['table/workbench.js', 209, 7.8, 'engine', 'workbench tab for copies of objects'],
  ['frame/stops.js', 186, 7.0, 'optional', 'jump bar for the objects of the current tab'],
  ['frame/focus.js', 184, 8.4, 'engine', 'focus-pull blur around popups'],
  ['elements.js', 181, 7.5, 'optional', 'custom elements for an HTML-only setup'],
  ['controls/pager.js', 179, 8.1, 'optional', 'pagination control'],
  ['controls/lookup.js', 176, 7.4, 'optional', 'autocomplete field for exact values'],
  ['draw/writing.js', 154, 5.9, 'engine', 'typed-out text effect'],
  ['table/neighbours.js', 147, 6.3, 'engine', 'showing and preparing neighbouring tabs'],
  ['draw/lazy.js', 136, 4.2, 'engine', 'frame-budgeted rendering while the camera moves'],
  ['frame/settings.js', 132, 7.7, 'engine', 'settings menu: snapshots, flight, maps'],
  ['controls/popup.js', 116, 6.6, 'engine', 'shared dropdown list for selects, pagers and menus'],
  ['lib/blackbox.js', 113, 4.0, 'engine', 'crash recorder that keeps recent events across sessions'],
  ['scene/pace.js', 106, 4.7, 'engine', 'adaptive resolution logic'],
  ['lib/util.js', 92, 3.9, 'engine', 'shared helpers'],
  ['draw/updates.js', 87, 3.5, 'engine', 'loading indicator for objects being refreshed'],
  ['draw/digits.js', 78, 2.9, 'engine', 'animated number transitions'],
  ['table/arrangement.js', 77, 2.6, 'engine', 'saved layouts and snapshots'],
  ['table/layout.js', 76, 2.6, 'engine', 'default layout in two-column lanes'],
  ['pictures/enlarge.js', 66, 2.9, 'optional', 'lightbox for a single image'],
  ['controls/facet.js', 64, 2.7, 'optional', 'toggle filter with a count'],
  ['table/surfaces.js', 59, 3.1, 'engine', 'object discovery and stable keys'],
  ['table/table.js', 57, 2.7, 'engine', 'grid of tabs on the table'],
  ['controls/menu.js', 54, 2.3, 'optional', 'dropdown menu for buttons'],
  ['camera/flight.js', 53, 2.2, 'engine', 'fly-to animation between tabs'],
  ['scene/emitters.js', 51, 2.4, 'engine', 'light sources: objects and accents'],
  ['frame/ground.js', 40, 1.7, 'optional', 'edge gradient behind the tab bar or title'],
  ['elements.css', 26, 2.0, 'style', 'styles for the title and tab bar of the custom elements'],
  ['charts/shares.js', 24, 1.8, 'optional', 'proportion bars'],
].map(([file, lines, kb, kind, role]) => ({file, lines, kb, kind, role}));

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
$('factLines').textContent = grouped(MODULES.reduce((sum, m) => sum + m.lines, 0));

/* ---------- live numbers, written into text nodes so the engine does not take them for new content ---------- */
const liveCells = new Map([...document.querySelectorAll('[data-live]')].map(el => {
  if (!el.firstChild) el.append('');
  return [el, el.dataset.live];
}));
const frames = [];
let lastFrame = 0, liveOn = true;
const tickFrames = now => {
  if (lastFrame) frames.push(now - lastFrame);
  if (frames.length > FRAMES_KEPT) frames.shift();
  lastFrame = now;
  requestAnimationFrame(tickFrames);
};
requestAnimationFrame(tickFrames);

const readouts = () => {
  const {camera, scene} = rostrum, k = camera.scale, recent = frames.slice(-30), mean = recent.length ? recent.reduce((a, b) => a + b, 0) / recent.length : 0;
  return {
    x: grouped(camera.x),
    y: grouped(camera.y),
    h: (camera.h / CAMERA_F).toFixed(2),
    tab: rostrum.tab,
    fps: mean ? grouped(1000 / mean) : '0',
    ratio: scene ? scene.ratio.toFixed(2) : 'no WebGL',
    ratio2: scene ? scene.ratio.toFixed(2) : 'no WebGL',
    speed: grouped(Math.hypot(camera.vx || 0, camera.vy || 0) / k * 1000),
    left: grouped(Math.hypot(camera.goalX - camera.x, camera.goalY - camera.y) / k),
    emitters: scene ? String(scene.emitterCount) : '0',
    canvas: scene && scene.canvas ? `${scene.canvas.width} × ${scene.canvas.height}` : 'none',
    period: scene && scene.pace.period ? scene.pace.period.toFixed(1) : 'measuring',
    lite: scene && scene.lite ? 'on' : 'off',
  };
};

setInterval(() => {
  if (!liveOn || document.hidden) return;
  const now = readouts();
  for (const [el, key] of liveCells) {
    const tab = el.closest('section').id.slice(2);
    if (!rostrum.isLive(tab) || !(key in now)) continue;
    if (el.firstChild.data !== now[key]) el.firstChild.data = now[key];
  }
  drawFrames();
  followHeight();
}, LIVE_MS);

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
drawSizes();

/* ---------- frames of this page ---------- */
const framesLine = document.querySelector('#framesPlot polyline'), rhythm = document.querySelector('#framesPlot .rhythm');
function drawFrames() {
  if (!rostrum.isLive('charts') || frames.length < 2) return;
  const period = (rostrum.scene && rostrum.scene.pace.period) || 1000 / 60, top = Math.max(period * 3, Math.max(...frames) * 1.15);
  const at = v => (160 - Math.min(v, top) / top * 150).toFixed(1);
  framesLine.setAttribute('points', frames.map((gap, i) => `${(i * 600 / (FRAMES_KEPT - 1)).toFixed(1)},${at(gap)}`).join(' '));
  rhythm.setAttribute('y1', at(period));
  rhythm.setAttribute('y2', at(period));
  const sorted = [...frames].sort((a, b) => a - b), note = document.querySelector('[data-live="framesNote"]');
  const text = `median ${sorted[sorted.length >> 1].toFixed(1)} ms · longest ${sorted[sorted.length - 1].toFixed(1)} ms · display ${period.toFixed(1)} ms`;
  if (note.firstChild.data !== text) note.firstChild.data = text;
}

/* ---------- the table of the modules ---------- */
const facetState = Object.fromEntries(KINDS.map(kind => [kind.id, 'off']));
const facets = KINDS.map(kind => {
  const host = document.createElement('span');
  $('kindFilters').append(host);
  const facet = new Facet(host, {label: kind.label, mark: kind.mark, not: 'not', format: n => String(n), change: state => {
    facetState[kind.id] = state;
    facet.setState(state);
    drawModules();
  }});
  facet.show({with: MODULES.filter(m => m.kind === kind.id).length, without: MODULES.filter(m => m.kind !== kind.id).length});
  return facet;
});
// a press on a heading sorts by it, a second turns the order, a third gives the order of the source back
let sort = null;
const shownModules = () => {
  const wanted = KINDS.filter(kind => facetState[kind.id] === 'include').map(kind => kind.id);
  const rows = MODULES.filter(m => facetState[m.kind] !== 'exclude' && (!wanted.length || wanted.includes(m.kind)));
  if (!sort) return rows;
  const sign = sort.dir === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => sign * (typeof a[sort.key] === 'number' ? a[sort.key] - b[sort.key] : String(a[sort.key]).localeCompare(String(b[sort.key]))));
};
for (const th of document.querySelectorAll('#moduleTable th[data-sort]')) {
  th.tabIndex = 0;
  const press = () => {
    const key = th.dataset.sort, numeric = typeof MODULES[0][key] === 'number', first = numeric ? 'desc' : 'asc';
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
  $('moduleRows').innerHTML = rows.map(m => `<tr data-file="${m.file}"><td>${m.file}</td><td>${m.role}</td><td class="n">${grouped(m.lines)}</td><td class="n">${m.kb.toFixed(1)}</td><td>${m.kind}</td></tr>`).join('');
  countShown(rows);
}
function countShown(rows = shownModules()) {
  $('shownFiles').textContent = String(rows.length);
  $('shownLines').textContent = grouped(rows.reduce((sum, m) => sum + m.lines, 0));
  $('shownKb').textContent = grouped(rows.reduce((sum, m) => sum + m.kb, 0));
}
drawModules();
void facets;

const pointAtModule = file => {
  const row = document.querySelector(`#moduleRows tr[data-file="${CSS.escape(file)}"]`);
  if (!row) return;
  row.scrollIntoView({block: 'center'});
  rostrum.whenCalm().then(() => rostrum.pointAt(row));
};
new Lookup($('moduleFind'), {
  length: 16,
  clean: text => text.trim().toLowerCase(),
  suggest: text => (text ? MODULES.filter(m => m.file.includes(text)).slice(0, 6).map(m => ({value: m.file, note: `${m.lines} lines`})) : []),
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
switchOf('namesSwitch', on => { liveOn = on; });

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
