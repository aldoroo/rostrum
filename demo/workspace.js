import {createRostrum} from '../index.js';
import {addGround} from '../frame/ground.js';
import {Stops} from '../frame/stops.js';
import {PeriodPicker} from '../controls/calendar.js';
import {dressMenu} from '../controls/menu.js';
import {dressSegments, dressSelect} from '../controls/controls.js';

const $ = id => document.getElementById(id);
const frame = document.querySelector('main');
const table = $('table');
dressSelect(table);
const titles = {overview: 'Overview', days: 'Daily log', bench: 'Workbench'};
const tables = Object.fromEntries([...table.options].map(option => [option.value, {
  tabs: ['bench', 'overview', 'days'], start: 'overview',
  place: {bench: [0, 0], overview: [1, 0], days: [2, 0]},
}]));

const ground = addGround({edge: 'top', size: 96}, frame);
let showStops = true;
frame.addEventListener('rostrum:rail', e => ground.set({size: 96 + e.detail.rise}));
const desk = createRostrum({
  frame, plane: $('plane'), tables, table: table.value, storage: 'visitor-demo.',
  head: frame.querySelector('header'), rail: $('tabs'), workbench: 'bench',
  titleOf: tab => titles[tab], top: 88, left: 44, bottom: 40,
  dock: '#filters', dockTop: 68,
  switches: [{id: 'stops', label: 'Jump bar', get: () => showStops,
    set: on => { showStops = on; stops.toggle(on); }}],
  wheelIgnore: '#tabs, .rostrum-period-panel, .rostrum-period-stamp',
  handIgnore: 'header, button, a, input, select, textarea, summary, label, option, [role="button"], .rostrum-period',
});

const stops = new Stops($('stops'), {rostrum: desk, home: 'Top of tab'});
function updateStops() {
  const section = $('t-' + desk.tab);
  const items = [...section.querySelectorAll(':scope > article')].filter(el => el.offsetHeight);
  stops.show(items.length < 4 ? [] : items.map(el => ({
    title: el.querySelector('h2').textContent, targets: [el],
  })));
}
frame.addEventListener('rostrum:tab', updateStops);
frame.addEventListener('rostrum:arranged', updateStops);
table.addEventListener('change', () => desk.openTable(table.value));
dressMenu($('jump'), () => ({
  look: 'brackets',
  items: [{id: 'first', label: 'First day'}, {id: 'last', label: 'Last day'}],
  choose: id => {
    const box = $('log').querySelector('.scroll');
    box.scrollTop = id === 'first' ? 0 : box.scrollHeight;
  },
}));
$('openLog').onclick = () => desk.open('days');
$('edit').onclick = () => desk.open('overview');

const DAY = 86400;
const date = new Date();
const today = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 1000;
const stamp = t => new Date(t * 1000).toISOString().slice(0, 10);
const months = 'January February March April May June July August September October November December'.split(' ');
const last = days => ({from: today + DAY - days * DAY, to: today + DAY});
let range = last(30), buckets = [], rows = [];
const gate = $('gate');
const order = dressSegments($('order'), {label: 'Rank days', value: 'high', change: rank});
const tip = ChartCore.newTip();
$('plot').parentElement.append(tip);

function sampleDay(i) {
  const t = today - (89 - i) * DAY;
  const phase = i * .72 + (desk.table === 'north' ? 0 : 2);
  const front = Math.round(140 + 70 * Math.sin(phase));
  const side = Math.round(60 + 28 * Math.cos(phase / 3));
  const visits = {all: front + side, front, side}[gate.value];
  return {t, values: {visits}};
}

function setRange(next) {
  range = next;
  picker.show(range.from, range.to);
  render();
}
const picker = new PeriodPicker($('period'), {
  dates: true, now: () => today, bar: 'visits', marks: [],
  load: async () => ({buckets}),
  pick: next => { range = next; render(); },
  rangeText: (from, to) => `${stamp(from)} to ${stamp(to - DAY)}`,
  lengthText: (from, to) => `${(to - from) / DAY} d`,
  summary: (totals, exact) => `${exact ? '' : '≈ '}${totals.visits || 0} visits`,
  presets: [7, 30, 90].map(days => ({label: `Last ${days} days`, run: () => setRange(last(days))})),
  wholeText: 'All dates', placeholder: '3.03-9.03', notUnderstood: 'Enter a date',
  endBeforeStart: 'The end precedes the start',
  words: {
    from: 'From', to: 'To', calendar: 'Calendar', today: 'today', yesterday: 'yesterday',
    parts: {day: 'Day', month: 'Month', year: 'Year', hour: 'Hour', minute: 'Minute'},
    months, monthsShort: months.map(m => m.slice(0, 3)), weekdays: ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'],
    units: {day: ['d', 'days'], week: ['w', 'weeks'], month: ['mo', 'months'], year: ['y', 'years']},
  },
});

function fill(body, entries) {
  body.replaceChildren();
  for (const {t, values} of entries) {
    const row = body.insertRow();
    row.insertCell().textContent = stamp(t);
    row.insertCell().textContent = String(values.visits);
  }
  if (!entries.length) {
    const cell = body.insertRow().insertCell();
    cell.colSpan = 2;
    cell.textContent = 'No recorded days';
  }
}
function rank() {
  const sign = order.value === 'high' ? -1 : 1;
  fill($('top'), [...rows].sort((a, b) => sign * (a.values.visits - b.values.visits)).slice(0, 5));
}
function drawChart() {
  const plot = $('plot');
  if (!plot.clientWidth) return;
  tip.style.display = 'none';
  if (!rows.length) {
    plot.textContent = 'No recorded days';
    return;
  }
  const f = ChartCore.frame(plot.clientWidth, 212, {left: 36, right: 10, top: 10, bottom: 24});
  const band = f.band(rows.length), y = f.y(0, 300);
  let svg = f.svg();
  for (const tick of [0, 100, 200, 300]) svg += f.gridRow(y(tick), String(tick));
  rows.forEach(({t, values}, i) => {
    const w = Math.min(42, band.w * .78);
    svg += ChartCore.column({x: band.mid(i) - w / 2, w, y: y(values.visits),
      h: y(0) - y(values.visits), color: 'var(--rostrum-winter)', key: t});
    if (i % Math.ceil(62 / band.w) === 0) {
      svg += `<text x="${band.mid(i)}" y="207" text-anchor="middle">${stamp(t).slice(5)}</text>`;
    }
  });
  ChartCore.swap(plot, svg + f.crossing('visibility="hidden"') + '</svg>');
  ChartCore.bandHover(plot.firstElementChild, tip, {
    W: f.W, L: f.L, band, html: i => `${stamp(rows[i].t)} · ${rows[i].values.visits} visits`,
  });
}
function render() {
  rows = buckets.filter(b => b.t >= range.from && b.t < range.to);
  const total = rows.reduce((sum, b) => sum + b.values.visits, 0);
  $('total').textContent = rows.length ? total.toLocaleString('en') : '—';
  $('count').textContent = String(rows.length);
  $('average').textContent = rows.length ? String(Math.round(total / rows.length)) : '—';
  $('scope').textContent = `${gate.selectedOptions[0].text} · ${stamp(range.from)} to ${stamp(range.to - DAY)}`;
  fill($('days'), rows);
  rank();
  drawChart();
  desk.settleSoon();
}
async function refresh() {
  table.value = desk.table;
  buckets = Array.from({length: 90}, (_, i) => sampleDay(i));
  $('error').hidden = true;
  render();
  updateStops();
  try {
    await picker.refresh();
  } catch (error) {
    $('error').textContent = `Loading the calendar for ${table.selectedOptions[0].text} failed. ${error}`;
    $('error').hidden = false;
    throw error;
  }
}
gate.addEventListener('change', refresh);
$('reset').onclick = () => {
  range = last(30);
  picker.show(range.from, range.to);
  gate.value = 'all';
  gate.dispatchEvent(new Event('change', {bubbles: true}));
};
frame.addEventListener('rostrum:table', refresh);
new ResizeObserver(drawChart).observe($('plot'));
picker.show(range.from, range.to);
refresh();
