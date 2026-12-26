/* The engine as HTML elements, for a site with no code of its own
   <rostrum-table> holds <rostrum-tab> elements, each <rostrum-object> has its own remembered place, size, scale and menu
   rail="top" puts the rail of the tabs beside the title, stops adds a bar of the objects of the open tab */
import {addGround} from './frame/ground.js';
import {createRostrum} from './index.js';
import {Stops} from './frame/stops.js';
import {esc, wallClock} from './lib/util.js';

/* roles are set through ElementInternals, so the attributes stay free for the site */
class RostrumObjectElement extends HTMLElement {
  constructor() {
    super();
    this.internals = this.attachInternals();
    this.internals.role = 'group';
  }

  // an object is named by its heading when it has one
  connectedCallback() {
    const head = this.querySelector('h1,h2,h3,h4,h5,h6');
    if (!head) return;
    /** @type {any} */
    const internals = this.internals;
    if ('ariaLabelledByElements' in internals) internals.ariaLabelledByElements = [head];
    else internals.ariaLabel = head.textContent.trim();
  }
}

class RostrumTabElement extends HTMLElement {
  constructor() {
    super();
    this.internals = this.attachInternals();
    this.internals.role = 'region';
  }

  connectedCallback() {
    // the table takes the title off the tab before it moves it, and the move brings the tab here again
    this.internals.ariaLabel = this.getAttribute('title') || this.dataset.rostrumTitle || this.getAttribute('name') || '';
  }
}

class RostrumTableElement extends HTMLElement {
  constructor() {
    super();
    this.internals = this.attachInternals();
    this.internals.role = 'main';
  }

  disconnectedCallback() {
    // moved within the page it is connected again by the time this runs
    queueMicrotask(() => {
      if (this.isConnected || !this.rostrum) return;
      this.rostrum.destroy();
      this.rostrum = null;
      this.head.remove();
      this.rail.remove();
      if (this.top) this.top.remove();
      if (this.ground) this.ground.remove();
      if (this.stops) {
        this.stops.destroy();
        this.stops.bar.remove();
        this.stops = null;
        document.documentElement.removeAttribute('data-rostrum-stops');
      }
      for (const tab of /** @type {NodeListOf<HTMLElement>} */ (this.plane.querySelectorAll(':scope>rostrum-tab[data-rostrum-title]'))) {
        tab.setAttribute('title', tab.dataset.rostrumTitle);
        delete tab.dataset.rostrumTitle;
      }
      this.append(...this.plane.children);
      this.plane.remove();
    });
  }

  connectedCallback() {
    if (this.rostrum) return;
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => this.start(), {once: true});
    else this.start();
  }

  start() {
    const tabs = /** @type {HTMLElement[]} */ ([...this.querySelectorAll(':scope>rostrum-tab')]), names = tabs.map(tab => tab.getAttribute('name'));
    const place = Object.fromEntries(tabs.filter(tab => tab.hasAttribute('place')).map(tab => [tab.getAttribute('name'), tab.getAttribute('place').split(',').map(Number)]));
    const titles = Object.fromEntries(tabs.map(tab => [tab.getAttribute('name'), tab.getAttribute('title') || tab.getAttribute('name')]));
    const workbench = this.getAttribute('workbench');
    if (workbench) titles[workbench] = this.getAttribute('workbench-title') || workbench;
    const plane = document.createElement('div');
    for (const tab of tabs) {
      tab.id = `t-${tab.getAttribute('name')}`;
      // the name of a tab is said by the head and the rail, left as a title it would be a tip over everything on the tab
      if (tab.hasAttribute('title')) {
        tab.dataset.rostrumTitle = tab.getAttribute('title');
        tab.removeAttribute('title');
      }
      plane.append(tab);
    }
    this.prepend(plane);
    this.plane = plane;
    const head = document.createElement('h2');
    head.className = 'rostrum-title';
    const rail = document.createElement('nav');
    rail.className = 'rostrum-rail';
    rail.innerHTML = names.map(name => `<button type="button" data-tab="${esc(name)}">${esc(titles[name])}</button>`).join('');
    // the title and the rail stand before the table, so Tab and a screen reader reach them first
    const railTop = this.getAttribute('rail') === 'top';
    if (railTop) {
      this.top = document.createElement('div');
      this.top.className = 'rostrum-top';
      this.top.append(head, rail);
      this.before(this.top);
    } else this.before(head, rail);
    this.head = head;
    this.rail = rail;
    // the workbench is not where a site starts unless it says so
    const asked = this.getAttribute('start'), known = asked === workbench || names.includes(asked);
    if (asked && !known) console.error(`${wallClock()} rostrum-table: start="${asked}" names no tab, the first one opens`);
    const {ground, strings, ...extra} = this.extraOptions();
    this.rostrum = createRostrum({
      frame: this,
      plane,
      tabs: workbench ? [workbench, ...names] : names,
      place,
      start: known ? asked : names[0],
      // by default two sites on one origin keep separate storage
      storage: this.getAttribute('storage') || `rostrum.${location.pathname}.`,
      sectionTag: 'rostrum-tab',
      rail,
      head,
      left: 78,
      top: 96,
      bottom: 60,
      dockTop: 70,
      compactTop: 76,
      workbench,
      titleOf: tab => titles[tab],
      strings: {...(workbench ? {workbench: titles[workbench]} : {}), ...strings},
      plan: (tab, items) => items.map(el => ({el, lane: Number(el.getAttribute('lane')) || 0, span: Number(el.getAttribute('cols')) || 2,
        level: el.getAttribute('level') || ''})),
      ownKey: el => (el.localName === 'rostrum-object' && el.getAttribute('name')) || '',
      ...extra,
    });
    // the rail may stand on a ground of the frame (ground.js)
    if (ground) this.ground = addGround({edge: railTop ? 'top' : 'bottom', ...(ground === true ? {} : ground)});
    head.textContent = titles[this.rostrum.tab];
    if (this.hasAttribute('stops')) this.startStops();
    this.rostrum.listen(this, 'rostrum:tab', (/** @type {CustomEvent} */ e) => {
      head.textContent = titles[e.detail.tab];
      if (this.stops) this.fillStops(e.detail.tab);
    });
    this.dispatchEvent(new CustomEvent('rostrum-ready', {detail: this.rostrum}));
  }

  /* the stops of the open tab, one for every object with a title, its stop attribute or its first heading */
  startStops() {
    const bar = document.createElement('nav');
    bar.setAttribute('aria-label', this.getAttribute('stops') || 'Stops');
    document.body.append(bar);
    document.documentElement.setAttribute('data-rostrum-stops', '');
    this.stops = new Stops(bar, {rostrum: this.rostrum});
    this.fillStops(this.rostrum.tab);
  }

  fillStops(tab) {
    const stops = [...this.plane.querySelectorAll(`#t-${CSS.escape(tab)} rostrum-object[name]`)]
      .map(el => ({title: (el.getAttribute('stop') || el.querySelector('h1,h2,h3,h4,h5,h6')?.textContent || '').trim(), targets: [el]}))
      .filter(stop => stop.title);
    this.stops.show(stops.length < 2 ? [] : stops);
  }

  extraOptions() {
    const raw = this.getAttribute('options');
    if (!raw) return {};
    try {
      return JSON.parse(raw);
    } catch (error) {
      console.error(`${wallClock()} rostrum-table: the attribute options is not JSON: ${raw}`, error);
      return {};
    }
  }
}

customElements.define('rostrum-object', RostrumObjectElement);
customElements.define('rostrum-tab', RostrumTabElement);
customElements.define('rostrum-table', RostrumTableElement);
