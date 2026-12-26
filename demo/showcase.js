/* The showcase: every part the engine draws, in its variants, each named as it is in the code */
import {createRostrum} from '../index.js';
import {dressSegments, dressSelect, dressSwitch} from '../controls/controls.js';
import {dressMenu} from '../controls/menu.js';
import {Pager} from '../controls/pager.js';
import {Facet} from '../controls/facet.js';
import {Lookup} from '../controls/lookup.js';
import {SelectionLine, readQuery} from '../controls/selection.js';
import {PeriodPicker} from '../controls/calendar.js';
import {onPress, unfold} from '../controls/unfold.js';
import {shareColumns, shareRows} from '../charts/shares.js';
import {Gallery} from '../pictures/gallery.js';
import {Stops} from '../frame/stops.js';
import {addGround} from '../frame/ground.js';
import {createStore, esc} from '../lib/util.js';

const $ = id => document.getElementById(id);
const ChartCore = globalThis.ChartCore;
const TABS = ['controls', 'filters', 'data', 'pictures', 'charts', 'popups', 'objects', 'tokens'];
const TINTS = {cold: [0.52, 0.8, 1], green: [0.5, 1, 0.7], amber: [1, 0.78, 0.4], red: [1, 0.45, 0.4]};
const CITIES = ['Amsterdam', 'Athens', 'Berlin', 'Brussels', 'Copenhagen', 'Dublin', 'Helsinki', 'Lisbon', 'Madrid', 'Oslo', 'Prague', 'Rome', 'Stockholm', 'Vienna', 'Warsaw'];
const report = (what, error) => console.error(`showcase: ${what}`, error);

// the long dropdown is filled before the engine draws it
$('selCity').innerHTML = CITIES.map(city => `<option>${city}</option>`).join('');

const rostrum = createRostrum({
  frame: document.querySelector('main'),
  plane: document.querySelector('main .plane'),
  tabs: ['bench', ...TABS],
  start: 'controls',
  workbench: 'bench',
  storage: 'rostrum-showcase.',
  place: {bench: [0, 0], controls: [1, 0], filters: [2, 0], data: [3, 0], pictures: [4, 0], charts: [1, 1], popups: [2, 1], objects: [3, 1], tokens: [4, 1]},
  rail: document.querySelector('nav'),
  left: 34,
  top: 84,
  bottom: 40,
  // four columns fit a 1920 px screen, so both lanes of a tab are in view at once
  unit: {min: 380, max: 430},
  titleOf: tab => (tab === 'bench' ? 'Workbench' : document.querySelector(`nav [data-tab="${tab}"]`).textContent),
  surfaces: section => [...section.querySelectorAll(':scope > .card')].filter(el => el.offsetWidth && el.offsetHeight),
  plan: (tab, items) => items.map(el => ({el, lane: Number(el.dataset.rostrumLane) || 0, span: Number(el.dataset.rostrumSpan) || 1})),
  tint: el => {
    const host = el.closest('[data-tint]');
    return host ? {color: TINTS[host.dataset.tint], strength: 0.9, edge: host.dataset.edge === 'true'} : {color: [0.52, 0.8, 1], strength: 0.62};
  },
  accents: '.accent',
  redraw: tab => {
    if (tab === 'charts') drawCharts();
  },
  wheelIgnore: '.rostrum-period-panel, .rostrum-period-stamp',
  handIgnore: 'header,button,a,input,select,textarea,summary,label,option,[role="button"],[role="switch"],.rostrum-picture,.rostrum-period,tr[data-row],.detail',
});
window.rostrum = rostrum;

/* ---------- frame: the edge gradient behind the tab bar and the jump bar at the bottom ---------- */
addGround({edge: 'top', size: 96});
const stopsBar = document.createElement('nav');
stopsBar.setAttribute('aria-label', 'Jump to');
document.body.append(stopsBar);
const stops = new Stops(stopsBar, {rostrum, home: 'Top of the tab', bottom: 40});
const fillStops = tab => stops.show([...document.querySelectorAll(`#t-${CSS.escape(tab)} > .card`)]
  .map(el => ({title: el.querySelector('h2').textContent.trim(), targets: [el]})));
fillStops(rostrum.tab);
document.querySelector('main').addEventListener('rostrum:tab', (/** @type {any} */ e) => fillStops(e.detail.tab));

/* ---------- switches: the engine draws the knob, the page flips the state ---------- */
const flipOn = (el, attribute) => {
  const flip = () => el.setAttribute(attribute, String(el.getAttribute(attribute) !== 'true'));
  el.addEventListener('click', flip);
  if (el.localName !== 'button') el.addEventListener('keydown', e => {
    if (e.key !== ' ' && e.key !== 'Enter') return;
    e.preventDefault();
    flip();
  });
};
for (const el of document.querySelectorAll('#switches [role="switch"]')) flipOn(el, 'aria-checked');
flipOn($('swPressed'), 'aria-pressed');
dressSwitch($('swPressed'));
dressSwitch($('swBox'));

/* ---------- buttons that latch and buttons that work for a while ---------- */
for (const button of document.querySelectorAll('.latch')) button.addEventListener('click', () => button.setAttribute('aria-pressed', String(button.getAttribute('aria-pressed') !== 'true')));
for (const id of ['busyDemo', 'busyKey']) $(id).addEventListener('click', () => {
  $(id).setAttribute('aria-busy', 'true');
  setTimeout(() => $(id).removeAttribute('aria-busy'), 1000);
});

/* ---------- segmented controls ---------- */
dressSegments($('segPlain'), {value: 'week', label: 'Period'});
dressSegments($('segPlate'), {value: 'scatter', label: 'View'});
dressSegments($('segMarks'), {value: 'day', label: 'Step'});
dressSegments($('segDisabled'), {value: 'draft', label: 'State'});
dressSegments($('segKept'), {value: 'list', label: 'View', store: createStore('rostrum-showcase.', report), key: 'view', report});

/* ---------- dropdowns that need options of their own ---------- */
const STATUS = {ok: 'oklch(85% 0.12 150)', warn: 'oklch(88% 0.1 95)', down: 'oklch(78% 0.16 27)'};
dressSelect($('selMarkup'), {option: (value, label) => `<i class="dot" style="display:inline-block;width:8px;height:8px;margin-right:8px;border-radius:50%;background:${STATUS[value]}"></i>${esc(label)}`});
const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri'], WEEKEND = ['sat', 'sun'];
dressSelect($('selBulk'), {
  live: true,
  bulk: [{label: 'Weekdays', title: 'Monday to Friday', values: () => WEEKDAYS, replace: true}, {label: 'Weekend', title: 'Saturday and Sunday', values: () => WEEKEND, replace: true}],
  says: picked => (picked.length === 5 && WEEKDAYS.every(day => picked.includes(day)) ? 'weekdays' : picked.length === 2 && WEEKEND.every(day => picked.includes(day)) ? 'weekend' : null),
});

/* ---------- dropdown menus ---------- */
const chose = id => { $('menuSaid').textContent = `chosen: ${id}`; };
dressMenu($('menuNotch'), () => ({head: 'Actions', items: [{id: 'rename', label: 'Rename'}, {id: 'duplicate', label: 'Duplicate'}, {id: 'move', label: 'Move to another folder'}], choose: chose}));
dressMenu($('menuPlate'), () => ({head: 'Set status', items: [{id: 'approve', label: 'Approve', mark: STATUS.ok}, {id: 'hold', label: 'Hold', mark: STATUS.warn}, {id: 'reject', label: 'Reject', mark: STATUS.down}], choose: chose}));
dressMenu($('menuBrackets'), () => ({look: 'brackets', head: 'Export', items: [{id: 'csv', label: 'CSV, one row per record'}, {id: 'json', label: 'JSON'}, {id: 'png', label: 'Picture of the chart, PNG'}], choose: chose}));
dressMenu($('menuText'), () => ({look: 'rule', items: [{id: 'first', label: 'First choice'}, {id: 'second', label: 'Second choice'}, {id: 'third', label: 'Third choice'}], choose: chose}));

/* ---------- pagination ---------- */
const ROWS_TOTAL = 1240;
const pagerFull = new Pager($('pagerFull'), {counts: [25, 50, 100], perPage: 25, report, load: (offset, perPage) => {
  pagerFull.show({total: ROWS_TOTAL, offset, perPage});
  $('pagerSaid').textContent = `rows ${offset + 1} to ${Math.min(ROWS_TOTAL, offset + perPage)} of ${ROWS_TOTAL}`;
}});
pagerFull.show({total: ROWS_TOTAL, offset: 0});
const pagerBare = new Pager($('pagerBare'), {perPage: 40, count: false, report, load: (offset, perPage) => pagerBare.show({total: 480, offset, perPage})});
pagerBare.show({total: 480, offset: 0, perPage: 40});

/* ---------- toggle filters ---------- */
const KINDS = [{label: 'Open', mark: 'oklch(84% 0.08 215)', counts: {with: 128, without: 412}}, {label: 'Starred', mark: 'oklch(88% 0.1 95)', counts: {with: 17, without: 523}},
  {label: 'Archived', mark: 'oklch(82% 0.09 55)', counts: {with: 395, without: 145}}];
const facetIn = (row, kind, state) => {
  const host = document.createElement('span');
  row.append(host);
  const facet = new Facet(host, {label: kind.label, mark: kind.mark, not: 'not', format: n => String(n), change: next => facet.setState(next)});
  facet.show(kind.counts);
  facet.setState(state);
};
KINDS.forEach(kind => facetIn($('facetRow'), kind, 'off'));
['off', 'include', 'exclude'].forEach((state, i) => facetIn($('facetStates'), {...KINDS[i], label: state}, state));

/* ---------- autocomplete field ---------- */
new Lookup($('cityFind'), {
  length: 12,
  clean: text => text.trim().replace(/^./, first => first.toUpperCase()),
  suggest: text => (text ? CITIES.filter(city => city.toLowerCase().startsWith(text.toLowerCase())).slice(0, 6).map(city => ({value: city, note: `${city.length} letters`})) : []),
  choose: city => { $('lookupSaid').textContent = `picked: ${city}`; },
  facts: city => (CITIES.includes(city) ? 'a known city' : 'not on the list'),
  action: {label: 'Pick it', run: city => { $('lookupSaid').textContent = `picked: ${city}`; }},
  labels: {clear: 'Clear', over: n => `${n} characters, longer than any city here`},
});

/* ---------- text filter bar ---------- */
const vocabulary = {
  filters: [{id: 'open', word: 'open', without: 'not open', names: ['open']}, {id: 'starred', word: 'starred', without: 'not starred', names: ['starred']},
    {id: 'large', word: 'large', without: 'not large', names: ['large', 'big']}],
  negatives: ['not', 'no'], fillers: ['and', 'only'], tags: [],
};
let active = ['open'], saved = [{name: 'Inbox', text: 'open'}, {name: 'Big and starred', text: 'large starred'}];
const line = new SelectionLine($('selectionHost'), {
  placeholder: 'open, starred, large',
  labels: {presets: 'Saved filters', save: '+ Save', name: 'name', remove: 'Remove'},
  words: () => active.map(text => ({text, drop: () => {
    active = active.filter(word => word !== text);
    line.sync();
  }})),
  items: () => saved.map(item => ({...item, count: ''})),
  active: () => (saved.find(item => item.text === active.join(' ')) || {name: null}).name,
  savable: () => (active.length && !saved.some(item => item.text === active.join(' ')) ? active.join(' ') : null),
  say: text => (readQuery(text, vocabulary).unknown ? null : 'press Enter to add'),
  add: text => {
    if (readQuery(text, vocabulary).unknown) return false;
    active.push(text.trim());
    line.sync();
    return true;
  },
  take: text => {
    active = [text];
    line.sync();
    return true;
  },
  save: (name, text) => { saved.push({name, text}); },
  remove: name => { saved = saved.filter(item => item.name !== name); },
});

/* ---------- date range pickers on sample data, a day is its start in wall clock seconds counted as UTC ---------- */
const DAY = 86400, MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const grouped = n => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
const wallNow = () => {
  const d = new Date();
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()) / 1000;
};
const today = Math.floor(wallNow() / DAY) * DAY;
const sampleOf = (seed, most) => Math.round(most * (0.5 + 0.5 * Math.abs(Math.sin(seed * 12.9898) * 43758.5453 % 1)));
const sampleDays = Array.from({length: 150}, (_, i) => {
  const t = today - (149 - i) * DAY, weekday = new Date(t * 1000).getUTCDay(), events = sampleOf(i, weekday === 0 || weekday === 6 ? 40 : 120);
  return {t, values: {events, peaks: events > 110 ? 1 : 0}};
});
const stamp = t => new Date(t * 1000).toISOString().slice(0, 16).replace('T', ' ');
const periodPicker = (host, dates) => {
  const picker = new PeriodPicker(host, {
    dates,
    load: async () => ({buckets: sampleDays}),
    loadHours: async day => ({buckets: Array.from({length: 24}, (_, h) => ({t: day + h * 3600, values: {events: sampleOf(day / DAY + h, h < 7 ? 2 : 9), peaks: 0}}))}),
    failed: error => report('period', error),
    bar: 'events',
    marks: [{name: 'peaks', color: 'oklch(80% 0.12 60)'}],
    pick: ({from, to}) => { $('periodSaid').textContent = `${stamp(from)} to ${stamp(to - 60)}`; },
    rangeText: (from, to) => `${stamp(from)} to ${stamp(to - 60)}`,
    lengthText: (from, to) => {
      const minutes = Math.round((to - from) / 60), days = Math.floor(minutes / 1440);
      return days ? `${days} d` : `${Math.floor(minutes / 60)} h ${minutes % 60 ? `${minutes % 60} min` : ''}`.trim();
    },
    summary: (totals, exact) => `${exact ? '' : '≈ '}${grouped(totals.events || 0)} events · ${totals.peaks || 0} peak day${totals.peaks === 1 ? '' : 's'}`,
    presets: () => [['Last 24 hours', 1], ['Week', 7], ['Month', 30]].map(([label, days]) => ({label, run: () => picker.show(wallNow() - days * DAY, wallNow() + 60)})),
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
};
periodPicker($('periodFull'), false);
periodPicker($('periodDates'), true);

/* ---------- animated numbers ---------- */
$('readChange').addEventListener('click', () => {
  $('readA').textContent = grouped(12000 + Math.random() * 900);
  $('readB').textContent = String(Math.round(300 + Math.random() * 40));
  $('readC').textContent = `${(2 + Math.random()).toFixed(2)}%`;
  $('readD').textContent = (99.9 + Math.random() * 0.09).toFixed(2);
});

/* ---------- proportion bars and expandable rows ---------- */
const split = (a, b, c) => [{name: 'Desktop', share: a}, {name: 'Mobile', share: b}, {name: 'Tablet', share: c}];
$('sharesCompact').innerHTML = shareColumns(split(0.62, 0.3, 0.08));
$('sharesFull').innerHTML = shareRows(split(0.62, 0.3, 0.08), {digits: 2});
const SITES = [{name: 'Landing page', total: 8420, shares: split(0.48, 0.44, 0.08)}, {name: 'Pricing', total: 2310, shares: split(0.71, 0.24, 0.05)},
  {name: 'Documentation', total: 5176, shares: split(0.86, 0.1, 0.04)}, {name: 'Blog', total: 3904, shares: split(0.35, 0.55, 0.1)}, {name: 'Sign-up form', total: 1288, shares: split(0.52, 0.41, 0.07)}];
$('rowsBody').innerHTML = SITES.map((site, i) => `<tr tabindex="0" data-row="${i}"><td><span data-rostrum-part="name">${esc(site.name)}</span></td>` +
  `<td>${shareColumns(site.shares, {digits: 2})}</td><td class="n">${grouped(site.total)}</td></tr>`).join('');
for (const row of /** @type {NodeListOf<HTMLElement>} */ ($('rowsBody').querySelectorAll('tr[data-row]'))) {
  const site = SITES[Number(row.dataset.row)];
  const open = () => {
    const card = document.createElement('div');
    card.className = 'detail';
    card.innerHTML = `<b data-rostrum-part="name">${esc(site.name)}</b>${shareRows(site.shares, {digits: 2})}` +
      `<p>${grouped(site.total)} visits in the last 30 days. Everything in this card is the page's own content.</p><button type="button" class="rostrum-button" data-rostrum-look="marks" data-rostrum-size="small">Close</button>`;
    const handle = unfold(row, card);
    card.querySelector('button').addEventListener('click', () => handle.close());
  };
  onPress(row, open);
  row.addEventListener('keydown', e => {
    if (e.key === 'Enter') open();
  });
}
const fileRows = Array.from({length: 40}, (_, i) => `<tr><td>${i + 1}</td><td>report-${String(i + 1).padStart(3, '0')}.csv</td><td class="n">${grouped(sampleOf(i, 9000))} KB</td></tr>`).join('');
for (const body of document.querySelectorAll('.scrollRows')) body.innerHTML = fileRows;
const fileItems = Array.from({length: 30}, (_, i) => `<li><span>report-${String(i + 1).padStart(3, '0')}.csv</span><b>${grouped(sampleOf(i, 9000))} KB</b></li>`).join('');
for (const list of document.querySelectorAll('.fileList')) list.innerHTML = fileItems;

/* ---------- image gallery on generated pictures ---------- */
const pictureOf = (i, width = 480, height = 360) => {
  const hue = (i * 37) % 360;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 480 360"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">` +
    `<stop offset="0" stop-color="hsl(${hue} 45% 34%)"/><stop offset="1" stop-color="hsl(${(hue + 70) % 360} 50% 13%)"/></linearGradient></defs>` +
    `<rect width="480" height="360" fill="url(#g)"/><circle cx="${120 + (i * 53) % 240}" cy="${100 + (i * 31) % 160}" r="${40 + (i * 17) % 60}" fill="hsl(${(hue + 180) % 360} 60% 62% / .35)"/>` +
    `<text x="24" y="330" font-family="monospace" font-size="40" fill="rgba(255,255,255,.7)">${String(i + 1).padStart(3, '0')}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
};
const LABELS = [{label: 'Landscape', mark: 'oklch(84% 0.08 215)'}, {label: 'Portrait', mark: 'oklch(85% 0.09 150)'}, {label: 'Abstract', mark: 'oklch(88% 0.1 95)'}];
const PICTURES = Array.from({length: 96}, (_, i) => {
  const a = 0.2 + sampleOf(i, 100) / 200, b = (1 - a) * (0.3 + sampleOf(i + 7, 100) / 300);
  return {id: `img-${i + 1}`, n: i, kind: LABELS[i % 3], shares: [a, b, 1 - a - b], stamp: i % 11 === 3 ? 'edited' : ''};
});
const gallery = new Gallery($('gallery'), {
  picture: item => ({
    key: item.id, src: pictureOf(item.n), full: pictureOf(item.n, 1200, 900), name: `picture-${String(item.n + 1).padStart(3, '0')}.png`,
    mark: item.kind.mark, label: item.kind.label, value: `${Math.round(item.shares[0] * 100)}%`, stamp: item.stamp,
    shares: item.shares.map((share, k) => ({share, color: LABELS[k].mark, name: LABELS[k].label})),
    note: `<span>${esc(item.kind.label)}</span> · 480 × 360`,
  }),
  load: (offset, perPage) => gallery.show({items: PICTURES.slice(offset, offset + perPage), total: PICTURES.length, offset}),
  settle: () => rostrum.settleSoon(),
  pages: [12, 24, 48],
  perPage: 12,
  columns: 6,
  minColumns: 3,
  maxColumns: 10,
  everything: async () => PICTURES.map(item => item.id),
  menu: {label: 'Label', look: 'plate', items: LABELS.map(kind => ({id: kind.label, label: kind.label, mark: kind.mark})), choose: (id, keys) => {
    $('gallerySaid').textContent = `menu: ${id} for ${keys.length} picture${keys.length === 1 ? '' : 's'}`;
  }},
  pickBar: {actions: [{id: 'approve', label: 'Approve', mark: STATUS.ok}, {id: 'remove', label: 'Remove', mark: STATUS.down}], choose: (id, keys) => {
    $('gallerySaid').textContent = `bulk action: ${id} for ${keys.length} picture${keys.length === 1 ? '' : 's'}`;
  }},
  report,
});
gallery.show({items: PICTURES.slice(0, gallery.perPage), total: PICTURES.length, offset: 0});

/* ---------- charts ---------- */
const COLUMN = '#8fd3ff', SHORT = MONTHS.map(m => m.slice(0, 3));
const SETS = {a: [34, 48, 41, 62, 70, 58, 77, 84, 66, 52, 45, 38], b: [72, 64, 58, 40, 33, 46, 51, 39, 60, 74, 81, 90], c: [20, 26, 35, 47, 58, 69, 78, 71, 59, 44, 31, 24]};
let chartSet = 'a';
const columnsTip = ChartCore.newTip();
$('columnsPlot').parentElement.append(columnsTip);
function drawColumns() {
  const plot = $('columnsPlot'), rows = SETS[chartSet];
  const f = ChartCore.frame(ChartCore.widthOf(plot, 360, 1100), 220, {left: 36, right: 8, top: 10, bottom: 26}), band = f.band(rows.length), y = f.y(0, 100);
  let svg = f.svg();
  for (const tick of ChartCore.stepTicks({lo: 0, hi: 100, step: 25})) svg += f.gridRow(y(tick), String(tick));
  rows.forEach((value, i) => {
    svg += ChartCore.column({x: band.at(i) + 4, y: y(value), w: Math.max(2, band.w - 8), h: y(0) - y(value), color: COLUMN, key: SHORT[i]});
  });
  svg += f.columnLabels(band, SHORT);
  svg += `${f.crossing('visibility="hidden"')}</svg>`;
  ChartCore.swap(plot, svg);
  ChartCore.bandHover(plot.querySelector('svg'), columnsTip, {W: f.W, L: f.L, band, html: i => `${MONTHS[i]} · ${rows[i]}`});
}
const BOXES = [{name: 'Team A', lo: 12, q1: 30, mid: 44, q3: 61, hi: 83, color: 'oklch(84% 0.08 215)'}, {name: 'Team B', lo: 25, q1: 41, mid: 52, q3: 66, hi: 92, color: 'oklch(85% 0.09 150)'},
  {name: 'Team C', lo: 8, q1: 19, mid: 27, q3: 38, hi: 57, color: 'oklch(88% 0.1 95)'}, {name: 'Team D', lo: 33, q1: 52, mid: 68, q3: 79, hi: 96, color: 'oklch(82% 0.09 55)'}];
function drawBoxes() {
  const plot = $('boxesPlot');
  const f = ChartCore.frame(ChartCore.widthOf(plot, 360, 1100), 220, {left: 36, right: 8, top: 10, bottom: 26}), band = f.band(BOXES.length), y = f.y(0, 100);
  let svg = f.svg();
  for (const tick of ChartCore.stepTicks({lo: 0, hi: 100, step: 25})) svg += f.gridRow(y(tick), String(tick));
  BOXES.forEach((box, i) => {
    svg += ChartCore.box({x: band.at(i) + band.w * 0.3, w: band.w * 0.4, lo: y(box.lo), q1: y(box.q1), mid: y(box.mid), q3: y(box.q3), hi: y(box.hi), color: box.color, key: box.name});
  });
  svg += `${f.columnLabels(band, BOXES.map(box => box.name))}</svg>`;
  ChartCore.swap(plot, svg);
}
function drawCharts() {
  drawColumns();
  drawBoxes();
}
$('boxesLegend').innerHTML = ChartCore.legend(BOXES.map(box => ({color: box.color, label: esc(box.name)})));
dressSegments($('chartSet'), {value: 'a', label: 'Dataset', change: value => {
  chartSet = value;
  drawColumns();
}});
drawCharts();

/* ---------- popups and the dialog ---------- */
const showPopup = (button, open) => {
  $(button.dataset.popup).hidden = !open;
  button.setAttribute('aria-expanded', String(open));
};
const popupButtons = /** @type {HTMLElement[]} */ ([...document.querySelectorAll('[data-popup]')]);
for (const button of popupButtons) button.addEventListener('click', () => showPopup(button, $(button.dataset.popup).hidden));
window.addEventListener('keydown', e => {
  if (e.key === 'Escape') for (const button of popupButtons) showPopup(button, false);
});
window.addEventListener('pointerdown', (/** @type {any} */ e) => {
  for (const button of popupButtons) if (!$(button.dataset.popup).hidden && !$(button.dataset.popup).contains(e.target) && e.target !== button) showPopup(button, false);
});
$('dialogButton').addEventListener('click', () => /** @type {any} */ ($('dialog')).showModal());

/* ---------- object states and effects ---------- */
const states = () => rostrum.objectOf($('states'));
$('statePin').addEventListener('click', () => states().togglePin());
for (const button of /** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll('[data-scale]'))) button.addEventListener('click', () => states().setScale(Number(button.dataset.scale)));
$('stateSize').addEventListener('click', () => states().setSize(520, 620));
$('stateReset').addEventListener('click', () => states().reset());

$('fxUpdating').addEventListener('click', () => rostrum.updating([$('loading')], new Promise(resolve => setTimeout(resolve, 2000))));
$('fxBusy').addEventListener('click', () => {
  $('fxBusyText').innerHTML = '<span data-rostrum-busy>Calculating</span>';
  setTimeout(() => {
    $('fxBusyText').textContent = 'The result is here.';
  }, 4000);
});
$('fxPoint').addEventListener('click', () => rostrum.pointAt($('fxTarget')));
let written = 0;
$('fxWrite').addEventListener('click', () => {
  $('fxWritten').textContent = ['Fresh text, typed out letter by letter.', 'Another line replaces it the same way.', 'Text that was changed in place is typed out again.'][written++ % 3];
  rostrum.writeIn($('fxWritten'));
});
let replaced = 0;
$('fxContent').addEventListener('click', () => {
  const card = $('tintGreen');
  card.innerHTML = `<h2>Glow: green</h2><p class="note">color [0.5, 1, 0.7], strength 0.9</p><p>Content replaced ${++replaced} time${replaced === 1 ? '' : 's'}. The outline stays, the content appears again.</p>`;
  rostrum.drawContent(card);
});
$('fxAgain').addEventListener('click', () => {
  const card = $('roomCard');
  card.style.display = 'none';
  rostrum.collect();
  setTimeout(() => {
    rostrum.drawAgain(card);
    card.style.display = '';
    rostrum.collect();
  }, 900);
});
dressSegments($('roomSeg'), {value: '1,1,1', label: 'Scene lighting', change: value => rostrum.roomLight(value.split(',').map(Number))});

/* ---------- tokens, read from the page so the values are the ones in use ---------- */
const COLOURS = ['deep', 'body', 'ink', 'mut', 'dim', 'glow', 'hair', 'hair-strong', 'edge', 'winter', 'spring', 'summer', 'autumn', 'wrong', 'wrong-line', 'share-low', 'share-high', 'switch-on'];
const tokens = getComputedStyle(document.documentElement);
$('swatches').innerHTML = COLOURS.map(name => `<div class="swatch"><i style="background:var(--rostrum-${name})"></i><code>--rostrum-${name}</code>` +
  `<span>${esc(tokens.getPropertyValue(`--rostrum-${name}`).trim() || 'not set')}</span></div>`).join('');
$('fontSans').textContent = tokens.getPropertyValue('--rostrum-font').trim();
$('fontMono').textContent = tokens.getPropertyValue('--rostrum-mono').trim();
