/* A page as a camera moving over a table of objects, each with its own place, size, scale and menu
   Everything specific to a site comes in through the options of createRostrum */
import {Arrangement} from './table/arrangement.js';
import {BlackBox} from './lib/blackbox.js';
import {Camera, CAMERA_F} from './camera/camera.js';
import {Carry} from './table/carry.js';
import {dressControls} from './controls/controls.js';
import {Emitters} from './scene/emitters.js';
import {fly} from './camera/flight.js';
import {Focus} from './frame/focus.js';
import {Fx} from './draw/fx.js';
import {Holds} from './draw/holds.js';
import {Input} from './camera/input.js';
import {Lanes, lyingOver, measureUnit, reachOf} from './table/layout.js';
import {Lazy} from './draw/lazy.js';
import {Maps} from './frame/maps.js';
import {Neighbours} from './table/neighbours.js';
import {RostrumObject, release, SLIDE_MS} from './table/object.js';
import {closePopup, closePopupIn} from './controls/popup.js';
import {Popups} from './frame/popups.js';
import {NAME_ABOVE, Scene} from './scene/scene.js';
import {Settings} from './frame/settings.js';
import {fitReadings, objectsOf, ownKeyOf} from './table/surfaces.js';
import {linesOf, zonesOf} from './table/table.js';
import {Tray} from './table/tray.js';
import {Updates} from './draw/updates.js';
import {coarse, createStore, reducedMotion, targetOf, wallClock} from './lib/util.js';
import {Workbench} from './table/workbench.js';
import {Writing} from './draw/writing.js';

const COMPACT_SIDE = 12;
const COMPACT_GAP = 16;
const COMPACT_FOOT = 72;
const CALM_MS = 180;
// objects this many half frames away across and down are drawn ahead once the camera has stood this long
const AHEAD_ACROSS = 1.6;
const AHEAD_DOWN = 3;
const AHEAD_REST_MS = 500;
// the rail of the tabs stops this far before what the head holds beside it
const RAIL_GAP = 24;
// the animation that is held on the plane lasts this long and never plays
const HELD_MS = 1e9;

const STRINGS = {
  objectMenu: 'Object menu', move: 'Move', resize: 'Change size', pin: 'Hold in frame', unpin: 'Release from frame', dockOff: 'Stop going along', dockOn: 'Go along',
  scale: 'Scale', smaller: 'Smaller', larger: 'Larger', scaleReset: 'Scale 100%', toBench: 'To workbench',
  fromBench: 'Remove from workbench', resetObject: 'Reset object', settings: 'Settings',
  standard: 'Standard arrangement', previous: 'Previous arrangement', takeShot: 'Take a snapshot', shotName: 'Snapshot name',
  back: 'Go back', dropShot: 'Delete snapshot', flight: 'Flight', appear: 'Menus and tips appear', look: 'Look', workbench: 'Workbench', tableMap: 'Map of the table', tabMap: 'Map of the tab',
  benchEmpty: 'Empty. Objects come here from their menu',
};

/** @type {any} */
const DEFAULTS = {
  storage: 'rostrum.',
  sectionTag: 'section',
  left: 24,
  top: 24,
  bottom: 0,
  dockTop: 12,
  compactTop: 12,
  compactWidth: 768,
  unit: {},
  scene: true,
  groundNames: true,
  chrome: {},
  limit: null,
  gap: 44,
  rail: null,
  head: null,
  tableMap: null,
  dock: '',
  accents: '',
  wheelIgnore: '',
  controls: {},
  handIgnore: 'header,button,a,input,select,textarea,summary,label,option,[role="button"]',
  looks: [],
  switches: [],
  objectActions: [],
  material: {},
  workbench: null,
  currentLook: () => '',
  chooseLook: () => {},
  titleOf: tab => tab,
  navigate: null,
  redraw: () => {},
  afterLayout: () => {},
  objects: '',
  surfaces: section => [...section.children].filter(el => el.offsetWidth && el.offsetHeight),
  plan: (tab, items) => items.map(el => ({el, lane: Number(el.dataset.rostrumLane) || 0, span: Number(el.dataset.rostrumSpan) || 2,
    level: el.dataset.rostrumLevel || ''})),
  ownKey: ownKeyOf,
  tint: () => ({color: [0.52, 0.8, 1], strength: 0.62}),
  report: (name, error) => console.error(`${wallClock()} rostrum: ${name}`, error),
  deliverBlackBox: null,
};

const FX_DEFAULTS = {
  heads: 'h1,h2,h3,summary,th',
  reading: {cell: '[data-rostrum-reading]', value: ':scope>[data-value]', label: ':scope>[data-label]'},
  chartSkip: 'button',
  popups: '',
  focusPopups: '',
  listPopups: '',
  longPopups: '',
  tipClass: 'rostrum-tip',
};

/**
 * @typedef {object} FxOptions
 * @property {string} [heads] What is a heading, written out and remembered by its words
 * @property {{cell: string, value: string, label: string, room?: number | false}} [reading] A figure, its cell, value and label, room is how far a big figure may step over its cell, 10 px by default
 * @property {string} [chartSkip] Pictures that are not charts and are not drawn
 * @property {string} [popups] What comes up over the table, its words are written out
 * @property {string} [focusPopups] Of those, what pulls focus to its words
 * @property {string} [listPopups] Of those, what is written only when it opens
 * @property {string} [longPopups] Of those, what takes longer to write
 * @property {string} [tipClass] The class of the tips on points of SVG charts
 */

/**
 * @typedef {object} TableOptions
 * @property {string[]} tabs Names of the tabs of this table, the workbench included
 * @property {Record<string, number[]>} [place] Where its tabs lie
 * @property {string} [start] The tab to open first
 * @property {string} [storage] Prefix in browser storage, by default the prefix of the page with the name of the table
 */

/**
 * @typedef {object} RostrumOptions
 * @property {HTMLElement} frame The element that is the frame of the camera, it stops being a part of the page flow
 * @property {HTMLElement} plane The element that lies on the table and holds one child per tab, id t-NAME, a dialog may lie there too
 * @property {string[]} [tabs] Names of the tabs, the workbench included, a page of several tables names them per table
 * @property {Record<string, TableOptions>} [tables] Several tables on one page: one lies open, openTable lays another in its place
 * @property {string} [table] The table to open first, by default the first of tables
 * @property {string} [start] The tab to open first
 * @property {Record<string, number[]>} [place] Where a tab lies on the table as [column, row], a tab left out takes the next free place of the first row
 * @property {string} [storage] Prefix in browser storage
 * @property {HTMLElement|null} [rail] Where the buttons of the tabs live, each with data-tab, the engine takes their clicks and marks the open one with the class active
 * @property {HTMLElement|null} [head] The head of the page that stays over a narrow screen, objects start under it
 * @property {HTMLElement|null} [tableMap] Where the map of the table goes, by default it is added to the page
 * @property {string|null} [workbench] The name of the workbench tab, without it there is no workbench
 * @property {string} [objects] A selector for the objects of a tab, without it every visible child of the tab is an object
 * @property {(section: HTMLElement) => HTMLElement[]} [surfaces] What counts as an object in a tab, in place of objects
 * @property {(tab: string, items: HTMLElement[]) => {el: HTMLElement, lane: number, span: number, row?: boolean, level?: string}[]} [plan] The standard place of objects, level names an object before it to stand level with
 * @property {(el: HTMLElement) => string} [ownKey] The stable name an object is remembered under, by default data-rostrum-name, the id or its own heading
 * @property {(el: Element) => {color: number[], strength: number, edge?: boolean}} [tint] The colour and strength of the light of an element, edge lights it from the left edge
 * @property {string} [accents] What inside objects is lit on its own
 * @property {string} [dock] The instrument of a tab that goes along when the camera moves down the tab
 * @property {(section: HTMLElement, rostrum: Rostrum) => void} [afterLayout] Called after objects took their places
 * @property {(tab: string) => void} [redraw] A size changed or a tab came into view, what is drawn should be drawn again
 * @property {(tab: string, how?: {walked?: boolean}) => void} [navigate] A map or a button asks for a tab, walked means the camera is already there, hand how on to open
 * @property {(tab: string) => string} [titleOf] The name of a tab in the map
 * @property {(name: string, error: any) => any} [report] Where errors go
 * @property {(last: any) => any} [deliverBlackBox] What to do with the report of a session that ended without closing
 * @property {{id: string, label: string}[]} [looks] Looks offered in the settings
 * @property {() => string} [currentLook] The id of the look in use
 * @property {(id: string) => void} [chooseLook] Called when a look is picked
 * @property {{id: string, label: string, when?: Function, run: Function}[]} [objectActions] More rows of the menu of an object
 * @property {{lamp?: number[], albedo?: number[]}} [material] Colour of the lamps and of the table
 * @property {Record<string, string>} [strings] The words of the menus
 * @property {FxOptions} [fx] What is a heading, a reading and a popup on this site
 * @property {string} [wheelIgnore] Where the wheel is left to the page
 * @property {false | {scrubbers?: string, switches?: string, spans?: string, selects?: string, scrolls?: string, scrollers?: boolean}} [controls] Which range inputs, switches, spans, selects and boxes with a drawn scrollbar the table draws its own way, see controls.js; scrollers: false leaves the bar of the browser to boxes with no data-rostrum-scroll; false leaves them all to the page
 * @property {number} [compactWidth] Below this width the page is one column, 768 by default
 * @property {{min?: number, max?: number, margin?: number}} [unit] Limits of the width of a column
 * @property {boolean} [scene] false leaves the background to the site with no WebGL table
 * @property {boolean} [groundNames] false leaves the names of the tabs off the table, they are cut into it above each ground and read from high above
 * @property {{viewfinder?: boolean, lens?: boolean, maps?: boolean, settings?: boolean}} [chrome] false takes a part of the frame away
 * @property {{id: string, label: string, get: () => boolean, set: (on: boolean) => void}[]} [switches] More switches of the site in the menu of the frame
 * @property {(x: number, y: number, rostrum: Rostrum) => {x: number, y: number}} [limit] Where the camera may go
 * @property {string} [handIgnore] Where a press is left to the page and a drag does not move the camera
 * @property {string} [sectionTag] The element a tab is made of
 * @property {number} [left] Where objects start in the frame, from its left
 * @property {number} [top] Where objects start in the frame, from its top
 * @property {number} [bottom] What the page keeps at the bottom of the frame, an object above it counts as in view
 * @property {number} [dockTop] Where the instrument of a tab stands when it goes along
 * @property {number} [compactTop] Where objects start on a narrow screen when there is no head
 * @property {number} [gap] The space between objects
 */

export class Rostrum {
  /** @param {RostrumOptions} options */
  constructor(options) {
    this.given = options;
    const names = Object.keys(options.tables || {});
    /** where a person left each table of the page */
    this.places = new Map();
    /** the open table of a page that has several, null on a page of one table */
    this.table = names.length ? (names.includes(options.table) ? options.table : names[0]) : null;
    this.init();
    if (options.table && this.table !== options.table) this.report('table', new Error(`no table is called "${options.table}", "${this.table}" opens`));
  }

  /* everything the engine holds for the open table, first replaces the tab the options name, back is where a person left this table */
  init(first, back = null) {
    const options = this.given, own = this.table ? options.tables[this.table] : {};
    this.options = {...DEFAULTS, ...options, ...own, fx: {...FX_DEFAULTS, ...options.fx}};
    // each table remembers its own arrangement
    if (this.table && !own.storage) this.options.storage = `${options.storage || DEFAULTS.storage}${this.table}.`;
    if (!options.surfaces && this.options.objects) this.options.surfaces = section => objectsOf(section, this.options.objects);
    if (first) this.options.start = first;
    this.strings = {...STRINGS, ...options.strings};
    this.frame = this.options.frame;
    this.plane = this.options.plane;
    this.frame.dataset.rostrumFrame = '';
    this.plane.dataset.rostrumPlane = '';
    this.holdPlane();
    document.documentElement.dataset.rostrum = '';
    this.abort = new AbortController();
    this.store = createStore(this.options.storage, (...args) => this.report(...args));
    this.markCalm();
    const {start, tabs} = this.options;
    if (start && !tabs.includes(start)) this.report('start', new Error(`the tab "${start}" is not among the tabs, the first one opens`));
    this.tab = start && tabs.includes(start) ? start : tabs[0];
    this.arrangements = new Map();
    this.warned = new Set();
    this.objects = new WeakMap();
    this.held = [];
    this.reaches = Object.create(null);
    this.items = [];
    this.lastMoved = 0;
    this.flight = null;
    // how much taller the rail is than one row of its buttons
    this.railRise = 0;
    this.zones = zonesOf(this.options.tabs, this.options.place);
    this.watched = new WeakSet();
    this.holds = new Holds(this);
    this.shapes = Object.create(null);
    // the size each object had when it was last laid out, and the objects whose content changed since
    this.seenShapes = new WeakMap();
    this.grown = new Set();
    this.wholeLook = false;
    this.settling = 0;
    this.gridDue = false;
    this.afterLanding = [];
    this.resized = false;
    this.chrome = [];
    this.focus = new Focus(this);
    this.emitters = new Emitters(this);
    this.neighbours = new Neighbours(this);
    this.camera = new Camera({
      zoneOf: tab => this.zoneOf(tab),
      tabNow: () => this.tab,
      viewport: () => ({width: innerWidth, height: innerHeight}),
      left: this.options.left,
      top: this.options.top,
      plane: this.plane,
      limit: (x, y) => this.limitCamera(x, y),
      onMoved: () => this.cameraMoved(),
      onFrame: now => this.scene.flush(now),
    });
    this.scene = new Scene({
      camera: this.camera,
      isLaid: tab => tab === this.tab || this.neighbours.inView.has(tab),
      rampOf: (owner, clock) => this.fx.rampOf(owner, clock),
      material: this.options.material,
      onDrawn: cam => this.maps.renderReadout(cam),
      onPause: () => this.updates.clearEffects(),
      scans: clock => this.updates.scans(clock),
      trace: (...args) => this.trace(...args),
      report: (...args) => this.report(...args),
    });
    this.updates = new Updates(this);
    this.lazy = new Lazy(this);
    this.box = this.options.deliverBlackBox ? new BlackBox({
      prefix: this.options.storage,
      context: () => ({gpu: this.scene.gpuName || '', tab: this.tab, size: [innerWidth, innerHeight]}),
      deliver: this.options.deliverBlackBox,
      report: (...args) => this.report(...args),
      listen: (...args) => this.listen(...args),
    }) : null;
    this.start(back);
  }

  /* back is where a person left this table, see openTable */
  start(back = null) {
    const {options} = this, chrome = {viewfinder: true, lens: true, maps: true, settings: true, ...options.chrome};
    for (const [id, name] of [['rostrumViewfinder', 'viewfinder'], ['rostrumLens', 'lens']]) {
      if (!chrome[name]) continue;
      const el = document.createElement('div');
      el.id = id;
      el.setAttribute('aria-hidden', 'true');
      document.body.append(el);
      this.chrome.push(el);
    }
    if (!chrome.maps) document.documentElement.dataset.rostrumNoMaps = '';
    if (this.box) this.box.start(() => `${this.scene.emitterCount} emitters, ${this.fx.seen.size} seen`);
    this.measure();
    this.workbench = options.workbench ? new Workbench(this, options.workbench) : null;
    this.maps = new Maps(this);
    this.settings = chrome.settings ? new Settings(this) : null;
    if (options.rail) {
      this.listen(options.rail, 'click', e => {
        const button = targetOf(e).closest('button[data-tab]');
        if (button) this.navigate(button.dataset.tab);
      });
    }
    if (options.rail) {
      // the rail shows the buttons of the tabs of this table and no other, how the page had them comes back with destroy
      this.railWas = new Map();
      options.rail.querySelectorAll('button[data-tab]').forEach((/** @type {HTMLElement} */ button) => {
        this.railWas.set(button, button.hidden);
        button.hidden = !options.tabs.includes(button.dataset.tab);
      });
    }
    if (options.rail && options.head) {
      // whatever the head holds beside the rail may change its width at any time
      this.headSizes = new ResizeObserver(() => this.clearRail());
      this.headSizes.observe(options.head);
      for (const el of options.head.children) this.headSizes.observe(el);
    }
    this.maps.renderTable();
    // the parts of the plane where a box may have come to scroll or a control waits to be drawn, dressChanged looks under them
    this.unsearched = new Set();
    this.sizes = new ResizeObserver(entries => {
      this.resized = true;
      for (const entry of entries) this.unsearched.add(entry.target);
      this.settleSoon();
    });
    // data came into an object, or an object was unhidden
    this.changes = new MutationObserver(records => this.wake(this.noteChanges(records)));
    this.changes.observe(this.plane, {childList: true, subtree: true, attributes: true, attributeFilter: ['hidden']});
    this.sees = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        // the object is drawn when its data lie in it, and never on a flight
        if (this.holds.keeps(entry.target)) {
          this.holds.comesIntoView(entry.target);
          continue;
        }
        this.fx.ignite(entry.target);
        this.sees.unobserve(entry.target);
      }
    // the margin fires a little before an object enters the frame, so its words are hidden before any of it shows
    }, {threshold: 0.01, rootMargin: '140px'});
    this.writing = new Writing();
    this.fx = new Fx(this, this.writing);
    this.popups = new Popups(this, this.writing);
    // Carry listens before Input and Tray, the press that puts an object down must reach it first and stops there
    this.carry = new Carry(this);
    this.input = new Input(this);
    this.tray = new Tray(this);
    this.listen(window, 'resize', () => {
      clearTimeout(this.resizeTimer);
      this.resizeTimer = setTimeout(() => this.resize(), 60);
    });
    if (options.scene) {
      try {
        this.scene.start();
        // without a GPU the processor composes the page, so the stylesheets drop the blur there
        document.documentElement.toggleAttribute('data-rostrum-software', this.scene.software);
      } catch (error) {
        this.report('scene.start', error);
      }
    }
    // a remembered arrangement may already need more room than a cell
    this.regrid();
    this.layGrid();
    const first = this.groundOf(this.tab);
    if (first) first.classList.add('rostrum-open');
    this.markRail();
    this.listen(document, 'visibilitychange', () => {
      if (document.hidden) this.camera.land();
    });
    // a press on a tab lying next to the open one opens it, after whatever the press itself did
    // when the press itself already switched tabs, that tab stays open
    let tabBeforePress = this.tab;
    this.listen(this.frame, 'click', () => {
      tabBeforePress = this.tab;
    }, true);
    this.listen(this.frame, 'click', e => {
      const t = targetOf(e), lying = t.closest && t.closest('[data-rostrum-plane]>.rostrum-ready');
      if (lying && this.tab === tabBeforePress && !this.flight) this.adopt(this.tabOf(lying));
    });
    if (back && back.tab === this.tab) this.placeBack(back);
    this.camera.placeAt(this.tab);
    this.camera.apply();
    this.collect();
    this.prepareNeighbours();
  }

  /* listeners on things the engine does not own go through here, abort removes them all */
  listen(target, type, handler, options) {
    target.addEventListener(type, handler, {...(typeof options === 'boolean' ? {capture: options} : options), signal: this.abort.signal});
  }

  emit(name, detail) {
    this.frame.dispatchEvent(new CustomEvent(`rostrum:${name}`, {detail, bubbles: true}));
  }

  /* Lays another table of the page in place of the open one
     start is the tab to open there, without it a table opened before comes back where the person left it */
  openTable(name, start) {
    const {tables} = this.given;
    if (!tables || !Object.hasOwn(tables, name) || !tables[name]) {
      this.report('openTable', new Error(`no table is called "${name}", the open one stays`));
      return;
    }
    if (name === this.table) return;
    if (this.table) this.places.set(this.table, this.placeNow());
    this.destroy();
    this.table = name;
    const back = start ? null : this.places.get(name) || null;
    this.init(start || (back ? back.tab : undefined), back);
    this.emit('table', {table: name, tab: this.tab});
  }

  /* where the person is on the open table, its tab and the camera over every tab */
  placeNow() {
    const {camera} = this, from = (tab, at) => {
      const zone = this.zoneOf(tab);
      return {x: at.x - zone.x, y: at.y - zone.y, h: at.h};
    };
    return {tab: this.tab, origin: this.origin, pose: from(this.tab, {x: camera.goalX, y: camera.goalY, h: camera.goalH}),
      byTab: Object.fromEntries(Object.entries(camera.byTab).filter(([tab]) => this.options.tabs.includes(tab)).map(([tab, at]) => [tab, from(tab, at)]))};
  }

  /* the camera of each tab where a place left by placeNow says, on the grounds as they lie now */
  placeBack(back) {
    const on = (tab, at) => {
      const zone = this.zoneOf(tab);
      const {x, y} = this.adjustView(tab, {x: zone.x + at.x, y: zone.y + at.y, h: at.h}, back.origin);
      return {x, y, h: at.h};
    };
    const byTab = Object.entries({...back.byTab, [back.tab]: back.pose}).filter(([tab]) => this.options.tabs.includes(tab));
    for (const [tab, at] of byTab) this.camera.byTab[tab] = on(tab, at);
  }

  clearRail() {
    const {rail, head} = this.options;
    if (!rail || !head) return;
    const band = rail.getBoundingClientRect();
    let end = Infinity;
    for (const el of head.children) {
      const box = el.getBoundingClientRect();
      // only what stands in the band of the rail and starts to the right of its start takes room from it
      if (box.width > 1 && box.height > 1 && box.bottom > band.top && box.top < band.bottom && box.left > band.left) end = Math.min(end, box.left);
    }
    const room = end === Infinity || !band.height ? '' : `${Math.max(0, Math.floor(end - band.left - RAIL_GAP))}px`;
    if (rail.style.maxWidth !== room) rail.style.maxWidth = room;
    this.wrapRail();
  }

  /* the buttons that do not fit in one row go on in the next rows, they never run under the head
     the frame gives the rail the room of those rows: the table, the plate that goes along and the ground of the page come down */
  wrapRail() {
    const rail = this.options.rail;
    rail.style.removeProperty('flex-wrap');
    const one = rail.offsetHeight, short = !!rail.style.maxWidth && rail.scrollWidth > rail.clientWidth + 1;
    if (short) rail.style.setProperty('flex-wrap', 'wrap');
    const rise = short ? Math.max(0, rail.offsetHeight - one) : 0, step = rise - this.railRise;
    if (!step) return;
    this.railRise = rise;
    this.camera.top = this.topMargin();
    // what the frame showed under its top edge stays under it
    const dy = this.origin.top - this.camera.top;
    this.origin = {...this.origin, y: this.origin.y + dy, top: this.camera.top};
    this.camera.shift(0, dy * this.camera.scale);
    for (const tab of Object.keys(this.camera.byTab)) this.camera.shiftMemory(tab, 0, dy * this.camera.byTab[tab].h / CAMERA_F);
    this.camera.apply();
    this.holdFrame();
    this.emit('rail', {rise});
  }

  /* where the plate that goes along stands, under every row of the rail */
  get dockTop() {
    return this.options.dockTop + (this.compact ? 0 : this.railRise);
  }

  showOnRail(tab) {
    const button = this.tabButton(tab);
    if (button) button.scrollIntoView({inline: 'center', block: 'nearest'});
  }

  destroy() {
    closePopupIn(this.frame);
    this.abort.abort();
    document.documentElement.removeAttribute('data-rostrum-calm');
    if (this.headSizes) this.headSizes.disconnect();
    if (this.options.rail) for (const name of ['max-width', 'flex-wrap']) this.options.rail.style.removeProperty(name);
    this.railRise = 0;
    for (const [button, hidden] of this.railWas || []) button.hidden = hidden;
    this.carry.stop();
    this.camera.stop();
    this.neighbours.stop();
    this.holds.stop();
    clearTimeout(this.restTimer);
    clearTimeout(this.aheadTimer);
    clearTimeout(this.resizeTimer);
    this.stopGrounds();
    this.lazy.stop();
    this.updates.stop();
    cancelAnimationFrame(this.settling);
    this.sizes.disconnect();
    this.changes.disconnect();
    this.sees.disconnect();
    this.fx.stop();
    this.popups.stop();
    this.writing.stop();
    this.input.stop();
    this.scene.stop();
    if (this.box) this.box.stop();
    if (this.workbench) this.workbench.stop();
    this.maps.stop();
    this.tray.stop();
    if (this.settings) this.settings.stop();
    for (const el of this.chrome) el.remove();
    this.focus.stop();
    this.plane.querySelectorAll('.rostrum-on-table').forEach(release);
    for (const section of this.plane.children) {
      section.classList.remove('rostrum-open', 'rostrum-ready', 'rostrum-in-view', 'rostrum-held', 'rostrum-loaded');
      for (const name of ['left', 'top', 'width', 'height', 'transform']) /** @type {HTMLElement} */ (section).style.removeProperty(name);
    }
    if (this.options.rail) this.options.rail.querySelectorAll('button[data-tab]').forEach(button => {
      button.classList.remove('active');
      button.removeAttribute('aria-current');
    });
    this.plane.style.transform = '';
    if (this.planeHeld) {
      this.planeHeld.oncancel = null;
      this.planeHeld.cancel();
      this.planeHeld = null;
    }
    delete this.frame.dataset.rostrumFrame;
    delete this.plane.dataset.rostrumPlane;
    const root = document.documentElement;
    delete root.dataset.rostrum;
    delete root.dataset.rostrumNoMaps;
    delete root.dataset.rostrumSoftware;
    delete root.dataset.rostrumCompact;
  }

  report(name, error) {
    this.options.report(name, error);
  }

  warnOnce(key, name, error) {
    if (this.warned.has(key)) return;
    this.warned.add(key);
    this.report(name, error);
  }

  trace(event, detail) {
    if (this.box) this.box.trace(event, detail);
  }

  redraw(tab) {
    return this.options.redraw(tab);
  }

  /* a flight is a lot of work for a phone, so it defaults to off with a coarse pointer */
  get flightOn() {
    return this.store.get('rostrumFlight', !coarse());
  }

  set flightOn(on) {
    this.store.set('rostrumFlight', on);
  }

  /* whether popups come up with motion and written words, off they stand there at once */
  get appearOn() {
    return this.store.get('rostrumAppear', true);
  }

  set appearOn(on) {
    this.store.set('rostrumAppear', on);
    this.markCalm();
  }

  /* the root says it when appearing is off, the parts of the engine that draw a popup of their own read it there */
  markCalm() {
    document.documentElement.toggleAttribute('data-rostrum-calm', !this.appearOn);
  }

  zoneOf(tab) {
    const zone = this.zones.get(tab);
    if (zone) return zone;
    this.warnOnce(`zone:${tab}`, 'zone', new Error(`the tab "${tab}" is not among the tabs, it lies on the ground of the first one`));
    return this.zones.get(this.options.tabs[0]);
  }

  /* how far a tab reaches, from what was laid out and, for a tab not laid out yet, from what its arrangement remembers */
  reachOfTab(tab) {
    const seen = this.reaches[tab], reach = seen ? {...seen} : {x0: 0, y0: 0, x1: 0, y1: 0};
    for (const spot of Object.values(this.arrangement(tab).spots)) {
      reach.x0 = Math.min(reach.x0, spot.x);
      reach.y0 = Math.min(reach.y0, spot.y);
      reach.x1 = Math.max(reach.x1, spot.x + (spot.w || 0));
      reach.y1 = Math.max(reach.y1, spot.y + (spot.h || 0));
    }
    return reach;
  }

  /* A tab that reaches past its cell moves the next cells away, once the camera rests and nothing is carried */
  regrid() {
    const {options, camera} = this;
    if (this.compact || this.carry.active) return;
    if (this.flight || !this.isCalm) {
      if (!this.gridDue) {
        this.gridDue = true;
        const {signal} = this.abort;
        this.whenCalm().then(() => {
          if (signal.aborted) return;
          this.gridDue = false;
          this.regrid();
        });
      }
      return;
    }
    const next = zonesOf(options.tabs, options.place, Object.fromEntries(options.tabs.map(tab => [tab, this.reachOfTab(tab)])));
    const signature = zones => JSON.stringify([...zones.values()]);
    if (signature(next) === signature(this.zones)) return;
    const was = this.zones, moved = tab => ({x: next.get(tab).x - was.get(tab).x, y: next.get(tab).y - was.get(tab).y}), open = moved(this.tab);
    this.zones = next;
    const going = [];
    for (const tab of options.tabs) {
      const {x, y} = moved(tab), section = this.groundOf(tab);
      camera.shiftMemory(tab, x, y);
      this.scene.shiftEmitters(tab, x, y);
      const dx = x - open.x, dy = y - open.y;
      if (section && (dx || dy) && this.neighbours.inView.has(tab)) going.push({tab, section, dx, dy});
    }
    camera.shift(open.x, open.y);
    this.input.shift(open.x, open.y);
    camera.apply();
    this.layGrid();
    this.maps.renderTable();
    this.slideGrounds(going);
  }

  layGrid() {
    const {options, scene} = this;
    scene.setSeams(linesOf(this.zones));
    scene.setNames(options.groundNames ? options.tabs.map(tab => ({text: String(options.titleOf(tab) || ''), x: this.zones.get(tab).x, y: this.zones.get(tab).y - NAME_ABOVE})) : []);
  }

  /* The light of the room as a share of the lamps, [1, 1, 1] is the room as built
     A site dims or colours it to say something about its own state, the change comes slowly */
  roomLight(colour) {
    this.scene.setRoom(colour);
  }

  /* only transform animates, and the light moves in the same frame */
  stopGrounds() {
    cancelAnimationFrame(this.groundsFrame);
    for (const {tab, section} of this.sliding || []) {
      section.style.transform = '';
      this.scene.setOffset(tab, 0, 0);
    }
    this.sliding = null;
  }

  slideGrounds(going) {
    this.stopGrounds();
    if (!going.length || reducedMotion()) return;
    this.sliding = going;
    const started = performance.now();
    const step = now => {
      const t = Math.min(1, (now - started) / SLIDE_MS), left = (1 - t) ** 3;
      for (const {tab, section, dx, dy} of going) {
        const x = -dx * left, y = -dy * left;
        section.style.transform = t < 1 ? `translate(${x}px,${y}px)` : '';
        this.scene.setOffset(tab, t < 1 ? x : 0, t < 1 ? y : 0);
      }
      if (t < 1) this.groundsFrame = requestAnimationFrame(step);
      else this.sliding = null;
    };
    step(started);
  }

  sectionOf(tab) {
    return this.plane.querySelector(`:scope>#t-${CSS.escape(tab)}`);
  }

  groundOf(tab) {
    const section = this.sectionOf(tab);
    if (section) {
      const {x, y} = this.zoneOf(tab), left = `${x}px`, top = `${y}px`;
      if (section.style.left !== left) section.style.left = left;
      if (section.style.top !== top) section.style.top = top;
    }
    return section;
  }

  tabOf(el) {
    for (let n = el; n; n = n.parentElement) {
      if (n.parentElement === this.plane) return n.id.slice(2);
    }
    return this.tab;
  }

  get reach() {
    return this.reaches[this.tab] || null;
  }

  get section() {
    return this.sectionOf(this.tab);
  }

  tabButton(tab) {
    return this.options.rail ? this.options.rail.querySelector(`button[data-tab="${CSS.escape(tab)}"]`) : null;
  }

  markRail() {
    if (!this.options.rail) return;
    this.options.rail.querySelectorAll('button[data-tab]').forEach((/** @type {HTMLElement} */ button) => {
      const open = button.dataset.tab === this.tab;
      button.classList.toggle('active', open);
      // the open tab is announced to a screen reader too
      if (open) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    });
  }

  /* a narrow screen has its own arrangement, what was placed on a wide table could stand out of reach of one column */
  arrangement(tab) {
    const surface = this.compact ? `${tab}~narrow` : tab;
    if (!this.arrangements.has(surface)) this.arrangements.set(surface, new Arrangement(this.store, surface));
    return this.arrangements.get(surface);
  }

  objectOf(el) {
    let object = this.objects.get(el);
    if (!object) {
      object = new RostrumObject(this, el);
      this.objects.set(el, object);
    }
    return object;
  }

  ownKey(el) {
    return this.options.ownKey(el);
  }

  /* on the workbench the key of an object is made of its tab and its own name */
  keyOf(el) {
    const onBench = el.closest('[data-rostrum-key]');
    if (!onBench) return this.ownKey(el);
    const own = onBench === el ? '' : this.ownKey(el);
    return onBench.dataset.rostrumKey + (own ? `/${own}` : '');
  }

  isDock(el) {
    return !!this.options.dock && el.matches(this.options.dock);
  }

  /* True when the tab is open, lying in the frame or lending objects to the workbench
     A site keeps live data only for such tabs */
  isLive(tab) {
    return tab === this.tab || this.neighbours.inView.has(tab) || (!!this.workbench && this.workbench.shows(tab));
  }

  writeIn(el) {
    this.fx.writeIn(el);
  }

  /* the data of a tab or of some elements were requested again, their objects show that until the promise settles */
  updating(target, loaded) {
    this.updates.begin(target, loaded);
  }

  /* the site hid an object and shows it again, it is drawn again when the camera sees it */
  drawAgain(el) {
    this.fx.forget(el);
    this.sees.unobserve(el);
    this.sees.observe(el);
  }

  /* all contents of a lit object changed, they are drawn as new under the outline, which stays */
  drawContent(el) {
    this.fx.show(el, 0, true);
  }

  pointAt(el) {
    const r = el.getBoundingClientRect(), {camera, scene, options} = this, k = camera.scale, at = camera.worldOf(r.left, r.top);
    scene.flash({x: at.x, y: at.y, w: r.width * k, h: r.height * k}, options.tint(el).color);
  }

  /* the data of the tab are on their way: its objects show their outlines and titles, and each is drawn once, when it is ready or when loaded settles */
  holdDrawing(tab, loaded) {
    this.holds.hold(tab, loaded);
  }

  /* what these objects show is in place, they are drawn now while the rest of their tab goes on waiting, and their light stops */
  ready(target) {
    this.holds.ready(target);
  }

  /* a map or a button asks for a tab, what happens is up to the site */
  navigate(tab, how) {
    if (this.options.navigate) this.options.navigate(tab, how);
    else if (tab === this.tab) this.goHome();
    else this.open(tab, undefined, how);
  }

  /* Opens a tab with a flight
     apply is what the site does when the tab comes in front
     walked means the camera is already there and nothing moves */
  open(tab, apply = () => {}, {walked = false} = {}) {
    const from = this.tab, show = () => this.camera.quietly(() => {
      this.present(tab);
      apply();
    });
    if (walked) {
      if (from === tab) return;
      show();
      this.collect();
      return;
    }
    this.carry.cancel();
    this.camera.stop();
    if (from === tab) {
      // stop left the camera between two poses, it still has to arrive
      this.camera.go();
      this.camera.quietly(apply);
    } else fly(this, from, tab, show);
  }

  /* brings the tab in front at once, workbench objects step over and the menus of the old tab close */
  present(tab) {
    this.tab = tab;
    if (this.workbench) this.workbench.present(tab);
    for (const name of this.options.tabs) {
      const section = name === tab ? this.groundOf(name) : this.sectionOf(name);
      if (section) section.classList.toggle('rostrum-open', name === tab);
    }
    this.markRail();
    this.neighbours.refresh();
    // what was held to the lens stays with the tab it was held on
    this.held = [];
    if (this.compact) this.showOnRail(tab);
    this.tray.closeAll();
    closePopup();
    if (this.settings) this.settings.toggle(false);
    this.emit('tab', {tab});
    this.prepareNeighbours();
  }

  prepareNeighbours() {
    const {neighbours} = this;
    this.whenCalm().then(() => neighbours.readyAround());
  }

  /* the tab becomes the open one, the camera stays where it is */
  adopt(tab) {
    if (tab !== this.tab) this.navigate(tab, {walked: true});
  }

  goHome() {
    this.camera.goHome(this.tab);
  }

  get isCalm() {
    return !this.flight && !this.camera.moving && performance.now() - this.lastMoved >= CALM_MS;
  }

  /* resolves when the camera has come to rest, rendering a tab takes long tasks that would show as jerks on the move */
  whenCalm() {
    return this.when(() => this.isCalm);
  }

  landed() {
    const waiting = this.afterLanding;
    this.afterLanding = [];
    for (const go of waiting) go();
  }

  /* resolves when rendering into a tab may run, at once at rest and between camera frames on the move, see lazy.js */
  turn() {
    return this.lazy.turn();
  }

  /* one piece of drawing in its turn, the newest work of a key replaces one still waiting */
  later(key, work) {
    this.lazy.later(key, work);
  }

  /* a closed table keeps nobody waiting */
  when(ready) {
    const {signal} = this.abort;
    return new Promise(resolve => {
      const look = () => {
        if (signal.aborted || ready()) resolve();
        else setTimeout(look, CALM_MS / 2);
      };
      look();
    });
  }

  /* objects just outside the frame are drawn while the camera stands, so a move does not pay for their first drawing */
  lightAhead() {
    clearTimeout(this.aheadTimer);
    this.aheadTimer = setTimeout(() => {
      if (!this.section) return;
      if (this.flight || this.camera.moving || this.camera.travelling || this.lazy.busy) {
        this.lightAhead();
        return;
      }
      const {camera} = this, {halfW, halfH} = camera.viewBox(), zone = this.zoneOf(this.tab);
      for (const el of this.options.surfaces(this.section)) {
        if (this.fx.hasLit(el) || this.holds.keeps(el)) continue;
        const at = this.objectOf(el).world, x = zone.x + at.x, y = zone.y + at.y;
        if (x > camera.x + halfW * AHEAD_ACROSS || x + at.w < camera.x - halfW * AHEAD_ACROSS || y > camera.y + halfH * AHEAD_DOWN || y + at.h < camera.y - halfH * AHEAD_DOWN) continue;
        this.lazy.later(el, () => {
          if (this.abort.signal.aborted || !el.isConnected || this.camera.moving || this.flight) return;
          this.fx.ignite(el);
          this.sees.unobserve(el);
        });
      }
    }, AHEAD_REST_MS);
  }

  /* Chromium repaints everything under a will-change layer on every frame of a move, the cost grows with the page
     Under an animated transform it paints once, so the plane holds an animation of rotate that never plays */
  holdPlane() {
    if (!this.plane.animate) return;
    const held = this.plane.animate([{rotate: '0deg'}], {duration: HELD_MS, fill: 'both'});
    held.pause();
    // a page may finish or cancel every animation of the document, this one goes back to its start
    held.onfinish = () => {
      held.currentTime = 0;
      held.pause();
    };
    held.oncancel = () => this.holdPlane();
    this.planeHeld = held;
  }

  cameraMoved() {
    this.lastMoved = performance.now();
    this.lightAhead();
    this.keepPlace();
    this.holdFrame();
    this.scene.request();
    this.tray.run();
    this.popups.follow();
    this.focus.run();
    this.neighbours.refresh();
    this.neighbours.watchWalk();
    if (!this.scene.gl) this.maps.renderReadout(this.scene.view());
    this.input.cameraMoved();
  }

  /* where the camera last rested on a tab is where it comes back to, even after it walked off over the edge */
  keepPlace() {
    clearTimeout(this.restTimer);
    if (this.flight) return;
    this.restTimer = setTimeout(() => {
      if (!this.flight && this.neighbours.groundUnderCamera() === this.tab) this.camera.remember(this.tab);
    }, CALM_MS);
  }

  /* a narrow screen is one column of the width of the screen, the camera lands with a small margin */
  measure() {
    const {options, camera} = this;
    this.compact = innerWidth < options.compactWidth;
    this.gap = this.compact ? COMPACT_GAP : options.gap;
    this.unit = this.compact ? innerWidth - COMPACT_SIDE * 2 : measureUnit(innerWidth, options.left, options.gap, options.unit);
    camera.left = this.compact ? COMPACT_SIDE : options.left;
    document.documentElement.toggleAttribute('data-rostrum-compact', this.compact);
    camera.top = this.topMargin();
    this.origin = {x: innerWidth / 2 - camera.left, y: innerHeight / 2 - camera.top, top: camera.top};
  }

  topMargin() {
    const {options} = this;
    return !this.compact ? options.top + this.railRise : options.head ? options.head.getBoundingClientRect().bottom + 8 : options.compactTop;
  }

  adjustView(tab, at, before) {
    const k = at.h / CAMERA_F;
    const x = this.compact && k === 1 ? this.camera.home(tab).x : at.x + (this.origin.x - before.x) * k;
    return {x, y: at.y + (this.origin.y - before.y) * k};
  }

  resize() {
    const {camera, origin, compact} = this;
    camera.land();
    const zone = this.zoneOf(this.tab), k = camera.goalScale;
    const left = camera.goalX - zone.x - origin.x * k, top = camera.goalY - zone.y - origin.y * k;
    let anchor = null, distance = Infinity;
    if (Math.abs(left) > 1 || Math.abs(top) > 1) for (const el of this.items) {
      const object = this.objectOf(el), pos = object.placedAt;
      if (!pos || el.matches('.rostrum-pinned,.rostrum-docked')) continue;
      const d = Math.hypot(pos.x - left, pos.y - top);
      if (d < distance) {
        anchor = {object, pos};
        distance = d;
      }
    }
    this.measure();
    for (const [tab, at] of Object.entries(camera.byTab)) Object.assign(at, this.adjustView(tab, at, origin));
    const at = this.adjustView(this.tab, {x: camera.goalX, y: camera.goalY, h: camera.goalH}, origin);
    camera.shift(at.x - camera.goalX, at.y - camera.goalY);
    this.scene.resize();
    this.collect();
    if (anchor && this.items.includes(anchor.object.el)) {
      const next = anchor.object.placedAt;
      const dx = compact !== this.compact ? next.x - left : next.x - anchor.pos.x;
      camera.shift(dx, next.y - anchor.pos.y);
    }
    if (this.compact && camera.goalH === CAMERA_F) {
      const goal = this.limitCamera(camera.goalX, camera.goalY);
      camera.shift(goal.x - camera.goalX, goal.y - camera.goalY);
    }
    camera.apply();
    this.clearRail();
  }

  /* On a narrow screen at working height the camera stays on the one column and between its ends, like a page
     Two fingers take it higher, and from there it moves freely */
  limitCamera(x, y) {
    const {camera} = this;
    if (this.options.limit) return this.options.limit(x, y, this);
    if (!this.compact || camera.goalH !== CAMERA_F) return {x, y};
    const home = camera.home(this.tab), bottom = this.reach ? this.reach.y1 : 0;
    return {x: home.x, y: Math.max(home.y, Math.min(Math.max(home.y, home.y + bottom + camera.top + COMPACT_FOOT - innerHeight), y))};
  }

  layout(tab = this.tab) {
    const section = this.groundOf(tab), {options} = this;
    if (!section) return [];
    const lanes = new Lanes(this.unit, this.gap, this.compact), items = options.surfaces(section), names = new Set();
    const steps = options.plan(tab, items).map(item => {
      const object = this.objectOf(item.el), state = object.write(item, lanes), {key} = object;
      if (!this.watched.has(item.el)) {
        this.watched.add(item.el);
        this.unsearched.add(item.el);
        this.sizes.observe(item.el);
        this.sees.observe(item.el);
      }
      if (key && names.has(key)) this.warnOnce(key, 'layout', new Error(`two objects on the tab ${tab} are called "${key}", they share one place`));
      names.add(key);
      return {object, state};
    });
    steps.filter(({object, state}) => object.wantsWider(state)).forEach(({object, state}) => object.widen(state, lanes));
    for (const {object, state} of steps) object.measure(state);
    const shapes = items.map(el => this.shapeOf([el]));
    items.forEach((el, i) => this.seenShapes.set(el, shapes[i]));
    this.shapes[tab] = shapes.join();
    // an object with a level stands no higher than the object it names, which lies before it on the tab
    const tops = new Map();
    const placed = steps.map(({object, state}) => {
      if (state.level) {
        if (tops.has(state.level)) state.from = tops.get(state.level);
        else this.warnOnce(`${tab}:${state.level}`, 'layout', new Error(`an object on the tab ${tab} stands level with "${state.level}", no object of that name lies before it`));
      }
      const spot = object.place(state, lanes);
      if (object.key) tops.set(object.key, spot.y);
      return spot;
    });
    const over = new Set(lyingOver(placed));
    for (const p of placed) p.object.el.classList.toggle('rostrum-over', over.has(p));
    const height = `${lanes.height}px`, width = `${lanes.width(lanes.columns)}px`;
    if (section.style.height !== height) section.style.height = height;
    if (section.style.width !== width) section.style.width = width;
    this.reaches[tab] = reachOf(placed, lanes.width(lanes.columns));
    if (tab === this.tab) {
      this.items = items;
      this.held = placed.filter(p => p.object.key && p.object.pin).map(p => p.object);
      this.holdFrame();
    }
    fitReadings(section, this);
    options.afterLayout(section, this);
    return items;
  }

  /* Keeps what is held to the lens in place in the frame
     The instrument of a tab stays at its place until the camera brings it to the top of the frame, there it stops and goes along, until the person places it */
  holdFrame() {
    const section = this.section;
    if (!section) return;
    for (const object of this.held) object.holdToLens();
    if (!this.options.dock) return;
    /** @type {HTMLElement | null} */
    const plate = section.querySelector(`${this.options.dock}.rostrum-on-table`);
    if (!plate || plate.classList.contains('rostrum-pinned')) return;
    plate.classList.add('rostrum-dock');
    const {camera} = this, object = this.objectOf(plate), k = camera.scale;
    object.dockBy(!this.compact && k <= 1.25 && object.goesAlong ? Math.max(0, (this.dockTop - camera.screenOrigin().y) * k - object.top) / object.zoom : 0);
  }

  /* what the plate of the tab takes from the top of the frame, an object beside the plate has the frame to itself */
  headroom(beside) {
    /** @type {any} */
    const plate = !this.compact && this.options.dock && this.section && this.section.querySelector(`${this.options.dock}.rostrum-on-table`);
    if (!plate || !this.objectOf(plate).goesAlong) return this.camera.top;
    if (beside) {
      // the plate is not under itself, a tall plate kept its button down at its bottom
      if (plate.contains(beside)) return this.camera.top;
      const a = beside.getBoundingClientRect(), b = plate.getBoundingClientRect();
      if (a.right <= b.left || a.left >= b.right) return this.camera.top;
    }
    return Math.max(this.camera.top, this.dockTop + plate.offsetHeight + 16);
  }

  shapeOf(items) {
    return items.map(el => {
      const box = `${el.offsetWidth}x${el.offsetHeight}`;
      // a height set by a person holds the box while its content grows, so the shape of such an object counts what it holds too
      return el.style.height && el.classList.contains('rostrum-on-table') ? `${box}:${Math.round(this.objectOf(el).heldHeight())}` : box;
    }).join();
  }

  /* its size is not the one it was laid out with, an object never laid out counts too */
  outgrew(el) {
    return this.shapeOf([el]) !== this.seenShapes.get(el);
  }

  /* an object that grew pushes others away before paint, so nothing overlaps for a frame
     whole false: only the content of the objects in grown changed, so only their sizes are looked at
     A flight lays everything out when it lands */
  settleSoon(whole = true) {
    if (whole) this.wholeLook = true;
    if (!this.flight && !this.settling) this.settling = requestAnimationFrame(now => this.settle(now));
  }

  settle(now) {
    this.settling = 0;
    const {resized, wholeLook} = this, grown = [...this.grown], shown = [this.tab, ...this.neighbours.inView];
    this.resized = false;
    this.wholeLook = false;
    this.grown.clear();
    // finding the objects of a tab reads the style and the layout of its elements, so a change inside objects looks only at them
    const moved = resized || (wholeLook ? shown.some(tab => {
      const section = this.sectionOf(tab);
      return section && this.shapeOf(this.options.surfaces(section)) !== this.shapes[tab];
    }) : grown.some(el => el.isConnected && shown.includes(this.tabOf(el)) && this.outgrew(el)));
    if (!moved) {
      // data that came into an object without changing its shape may bring controls or a box that will scroll
      this.dressChanged();
      return;
    }
    this.collect();
    this.scene.flush(now);
  }

  /* reads the objects of the open tab and of tabs lying in view from the page into world coordinates */
  collect() {
    if (!this.section) return;
    this.collectTab(this.tab);
    for (const tab of this.neighbours.inView) this.collectTab(tab);
    this.regrid();
    this.tray.run();
    this.focus.run();
    this.maps.renderTable();
    this.maps.refresh(this.items);
    this.scene.request();
    this.lightAhead();
    this.dressChanged();
  }

  /* draws the scrubbers and switches under root the way of the table, the ones already drawn are left alone
     search false leaves out the search for boxes that scroll among all the elements, which reads the layout of each */
  dress(root = this.plane, search = true) {
    if (this.options.controls) dressControls(root, search ? this.options.controls : {...this.options.controls, scrollers: false});
  }

  /* draws the controls and the bars of boxes that scroll under the parts of the plane that changed since the last time:
     an object laid out for the first time or changed in size, an element that came or was shown
     Every opened tab stays on the plane, and the search for boxes that scroll reads the style and layout of each element,
     so a search over the whole plane on every collect cost 30-70 ms and ran tens of times a second on the move
     A box that comes to scroll with no new element and no change of the size of its object gets its bar when the pointer comes */
  dressChanged() {
    this.wake(this.noteChanges(this.changes.takeRecords()));
    if (!this.options.controls || !this.unsearched.size) {
      this.unsearched.clear();
      return;
    }
    const parts = new Set(this.unsearched);
    this.unsearched.clear();
    for (const part of parts) {
      if (!part.isConnected || !this.plane.contains(part)) continue;
      let parent = part.parentElement;
      while (parent && !parts.has(parent) && parent !== this.plane) parent = parent.parentElement;
      if (parts.has(parent)) continue;
      dressControls(part, this.options.controls);
    }
  }

  /* notes where the changes of the plane may have brought a box that scrolls or a control: the object around an element that came or
     was shown, else that element. Says what the table has to look at: 'whole' when objects may have come, gone or been shown, which only
     a change outside every object or of an object itself can do, since an object never holds another; 'grown' for a change inside
     objects, noted in grown, of which only their own sizes can change; '' when the change is only its own drawn scrollbars */
  noteChanges(records) {
    let look = '';
    for (const record of records) {
      const target = /** @type {Element} */ (record.target);
      const object = target.closest('.rostrum-on-table');
      if (record.type === 'attributes') {
        if (target.classList.contains('rostrum-scrollbar')) continue;
        this.unsearched.add(object || target);
      } else {
        const nodes = [...record.addedNodes, ...record.removedNodes];
        if (nodes.length && nodes.every(node => node instanceof Element && node.classList.contains('rostrum-scrollbar'))) continue;
        // words alone bring no box and no control, a box that grows with them changes the size of its object
        if ([...record.addedNodes].some(node => node.nodeType === 1)) this.unsearched.add(object || target);
      }
      if (!object || (record.type === 'attributes' && object === target)) look = 'whole';
      else {
        this.grown.add(object);
        look = look || 'grown';
      }
    }
    return look;
  }

  /* the changes of the plane ask for a look at the shapes of all the objects or of the grown ones */
  wake(look) {
    if (look) this.settleSoon(look === 'whole');
  }

  collectTab(tab) {
    if (!this.sectionOf(tab)) return;
    const objects = this.layout(tab);
    this.emitters.collect(tab, objects);
    this.holds.laidOut(tab, objects);
  }

  /* the objects of the tab a camera at this pose has in its frame, or those of the given ones */
  seenFrom(pose, tab = this.tab, objects = null) {
    const zone = this.zoneOf(tab), {halfW, halfH} = this.camera.viewBox(pose.h), section = this.sectionOf(tab);
    return (objects || (section ? this.options.surfaces(section) : [])).filter(el => {
      const at = this.objectOf(el).world, x = zone.x + at.x, y = zone.y + at.y;
      return x < pose.x + halfW && x + at.w > pose.x - halfW && y < pose.y + halfH && y + at.h > pose.y - halfH;
    });
  }

  igniteAt(pose) {
    for (const el of this.seenFrom(pose)) this.fx.ignite(el);
  }
}

/** @param {RostrumOptions} options */
export function createRostrum(options) {
  return new Rostrum(options);
}
