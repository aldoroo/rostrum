/* Pictures lying on the table, as a grid or as rows
   The bar above sets the layout, the size of a picture, the count of a page and the page
   A press on a picture picks it, a press carried over others picks them too, Shift picks a run
   The site gives the pictures of a page and decides what picked pictures are for */
import {dressScrubber} from '../controls/controls.js';
import {enlargeButton, PictureView} from './enlarge.js';
import {closeMenu, menuOpenAt, openMenu} from '../controls/menu.js';
import {Pager} from '../controls/pager.js';
import {createStore, esc, wallClock} from '../lib/util.js';

const WORDS = {columns: 'columns', perPage: 'on a page', enlarge: 'Enlarge', previous: 'Previous page', next: 'Next page', of: 'of',
  page: 'page', grid: 'grid', rows: 'rows', pickAll: 'pick the page', pickEverything: 'pick all pages', pickNone: 'pick none', picked: 'picked'};
const MORE = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M3.5 6 8 10.5 12.5 6"/></svg>';
const TICK ='<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 8.5 6.5 12 13 4.5"/></svg>';

export class Gallery {
  /**
   * @param {HTMLElement} host
   * @param {any} options picture(item) says what a picture is, load(offset, perPage) asks the site for a page,
   *   the site answers with show(), the other options are in the README
   */
  constructor(host, options) {
    this.host = host;
    this.options = options;
    this.store = createStore('', options.report || ((what, error) => console.error(`${wallClock()} rostrum gallery: ${what}`, error)));
    this.words = {...WORDS, ...(options.strings || {})};
    /** @type {any[]} */
    this.items = [];
    /** @type {Map<string, any>} */
    this.pictures = new Map();
    /** @type {Set<string>} */
    this.selected = new Set();
    /** @type {string | null} */
    this.hovered = null;
    /** @type {string | null} */
    this.opened = null;
    this.last = null;
    /** @type {any} */
    this.barsBox = null;
    /** @type {any} */
    this.barsOn = null;
    this.total = 0;
    this.offset = 0;
    // all pictures of all pages are picked, the choice outlives a turn of the page
    this.whole = false;
    this.turning = false;
    const kept = this.remembered();
    const low = options.minColumns || 3, high = options.maxColumns || 16;
    this.columns = Math.max(low, Math.min(high, kept.columns || options.columns || 9));
    this.pages = options.pages || [50, 100, 200, 500];
    this.perPage = this.pages.includes(kept.perPage) ? kept.perPage : options.perPage || this.pages[0];
    this.layout = ['grid', 'rows'].includes(kept.layout) ? kept.layout : options.layout || 'grid';
    const w = this.words;
    host.classList.add('rostrum-gallery');
    host.innerHTML = `<div class="rostrum-gallery-bar">` +
      `<span class="rostrum-gallery-words rostrum-gallery-layout"><button type="button" data-layout="grid">${esc(w.grid)}</button><button type="button" data-layout="rows">${esc(w.rows)}</button></span>` +
      `<input type="range" min="${low}" max="${high}" step="1" value="${this.columns}" data-rostrum-label="${esc(w.columns)}" data-rostrum-ticks="0">` +
      `<span class="rostrum-gallery-words rostrum-gallery-pages"><span>${esc(w.perPage)}</span>${this.pages.map(n => `<button type="button" data-count="${n}">${n}</button>`).join('')}</span>` +
      `<span class="rostrum-gallery-words rostrum-gallery-picks"><span><b>0</b> ${esc(w.picked)}</span><button type="button" data-pick="all">${esc(w.pickAll)}</button>${options.everything ? `<button type="button" data-pick="everything">${esc(w.pickEverything)}</button>` : ''}<button type="button" data-pick="none">${esc(w.pickNone)}</button></span>` +
      `<span class="rostrum-gallery-pager"></span></div><div class="rostrum-gallery-grid"></div><div class="rostrum-gallery-foot"><span class="rostrum-gallery-pager"></span></div>`;
    /** @type {any} */
    this.grid = host.querySelector('.rostrum-gallery-grid');
    /** @type {any} */
    this.range = host.querySelector('input[type="range"]');
    // a pager above the pictures and one under them, the counts of a page stay on the bar
    this.pagers = [...host.querySelectorAll('.rostrum-gallery-pager')].map(at => new Pager(/** @type {HTMLElement} */ (at), {load: offset => this.turn(offset),
      counts: this.pages, perPage: this.perPage, most: Math.max(...this.pages), count: false, words: {page: w.page, of: w.of, previous: w.previous, next: w.next}}));
    // the original of a picture stands over the table in the view of enlarge.js, the arrows walk to the neighbours
    this.viewer = new PictureView({step: direction => this.neighbour(direction), closed: () => { this.opened = null; }});
    this.view = this.viewer.el;
    dressScrubber(this.range);
    this.abort = new AbortController();
    const {signal} = this.abort;
    this.range.addEventListener('input', () => this.setColumns(Number(this.range.value)), {signal});
    this.range.addEventListener('change', () => this.range.blur(), {signal});
    host.addEventListener('click', (/** @type {any} */ e) => {
      const button = e.target.closest('.rostrum-gallery-bar button, .rostrum-gallery-foot button');
      if (!button || button.disabled) return;
      if (button.dataset.count) this.setPerPage(Number(button.dataset.count));
      else if (button.dataset.layout) this.setLayout(button.dataset.layout);
      else if (button.dataset.pick === 'everything') this.pickEverything();
      else if (button.dataset.pick) (button.dataset.pick === 'all' ? this.pickAll() : this.pickNone());
    }, {signal});
    /* a press turns a picture, the same press carried over others gives them the same state, Shift picks a run */
    let paint = null;
    this.grid.addEventListener('pointerdown', (/** @type {any} */ e) => {
      const picture = e.target.closest('.rostrum-picture');
      if (!picture || e.button || e.target.closest('.rostrum-picture-enlarge, .rostrum-picture-more')) return;
      e.preventDefault();
      const key = picture.dataset.key;
      if (e.shiftKey && this.last) {
        const keys = [...this.pictures.keys()];
        const [a, b] = [keys.indexOf(this.last), keys.indexOf(key)].sort((p, q) => p - q);
        for (const k of keys.slice(a, b + 1)) this.mark(k, true);
      } else {
        paint = !this.selected.has(key);
        this.mark(key, paint);
      }
      this.last = key;
      this.picked();
    }, {signal});
    this.grid.addEventListener('pointerover', (/** @type {any} */ e) => {
      const picture = e.target.closest('.rostrum-picture');
      this.hovered = picture ? picture.dataset.key : null;
      this.bars(picture);
      if (paint === null || !picture || !(e.buttons & 1)) return;
      if (this.selected.has(picture.dataset.key) !== paint) {
        this.mark(picture.dataset.key, paint);
        this.last = picture.dataset.key;
        this.picked();
      }
    }, {signal});
    window.addEventListener('pointerup', () => { paint = null; }, {signal});
    this.grid.addEventListener('pointerleave', () => {
      this.hovered = null;
      this.bars(null);
    }, {signal});
    this.grid.addEventListener('click', (/** @type {any} */ e) => {
      const picture = e.target.closest('.rostrum-picture');
      if (picture && e.target.closest('.rostrum-picture-enlarge')) this.open(picture.dataset.key);
      else if (picture && e.target.closest('.rostrum-picture-more')) this.openMenu(picture.dataset.key, e.target.closest('.rostrum-picture-more'));
    }, {signal});
    /** @type {any} */
    this.plate = options.pickBar ? this.pickPlate(signal) : null;
    this.dress();
  }

  pickPlate(signal) {
    const w = this.words, {menu, pickBar} = this.options;
    const plate = document.createElement('div');
    plate.className = 'rostrum-pickbar';
    plate.setAttribute('role', 'toolbar');
    plate.setAttribute('aria-label', w.picked);
    plate.setAttribute('aria-hidden', 'true');
    // the camera leaves a press on the plate to the plate
    plate.dataset.rostrumHandsOff = '';
    plate.innerHTML = `<span class="rostrum-pickbar-count"><b>0</b> ${esc(w.picked)}</span>` +
      (menu ? `<button type="button" data-plate="menu" aria-haspopup="menu" aria-expanded="false">${esc(menu.label || '')}${MORE}</button>` : '') +
      (pickBar.actions || []).map(action => `<button type="button" data-action="${esc(action.id)}"` +
        `${action.mark ? ` style="--rostrum-pickbar-mark:${esc(action.mark)}"` : ''}>${esc(action.label)}</button>`).join('') +
      `<button type="button" data-plate="none">${esc(w.pickNone)}</button>`;
    document.body.append(plate);
    plate.addEventListener('click', (/** @type {any} */ e) => {
      const button = e.target.closest('button');
      if (!button) return;
      const keys = [...this.selected];
      if (button.dataset.plate === 'none') this.pickNone();
      else if (button.dataset.plate === 'menu') {
        if (menuOpenAt(button)) closeMenu();
        else openMenu(button, {head: `${menu.label || ''} · ${keys.length}`, items: menu.items, choose: id => menu.choose(id, keys)});
      } else if (button.dataset.action) pickBar.choose(button.dataset.action, keys);
    }, {signal});
    return plate;
  }

  stop() {
    this.abort.abort();
    if (this.plate) this.plate.remove();
    this.viewer.stop();
    for (const pager of this.pagers) pager.destroy();
    this.host.classList.remove('rostrum-gallery', 'rostrum-gallery-rows');
    this.host.replaceChildren();
  }

  remembered() {
    return this.options.storage ? this.store.get(this.options.storage, {}) : {};
  }

  remember() {
    if (this.options.storage) this.store.set(this.options.storage, {columns: this.columns, perPage: this.perPage, layout: this.layout});
  }

  dress() {
    const rows = this.layout === 'rows';
    this.host.classList.toggle('rostrum-gallery-rows', rows);
    this.grid.style.setProperty('--rostrum-gallery-columns', String(this.columns));
    // the number of columns says nothing about rows
    const strip = this.range.closest('.rostrum-scrubber') || this.range;
    strip.style.display = rows ? 'none' : '';
    for (const button of /** @type {NodeListOf<HTMLElement>} */ (this.host.querySelectorAll('.rostrum-gallery-pages button'))) button.setAttribute('aria-pressed', String(Number(button.dataset.count) === this.perPage));
    for (const button of /** @type {NodeListOf<HTMLElement>} */ (this.host.querySelectorAll('.rostrum-gallery-layout button'))) button.setAttribute('aria-pressed', String(button.dataset.layout === this.layout));
    for (const pager of this.pagers) pager.show({total: this.total, offset: this.offset, perPage: this.perPage});
  }

  changed() {
    this.remember();
    this.dress();
    if (this.options.settle) this.options.settle();
  }

  setColumns(count) {
    this.columns = count;
    this.changed();
  }

  setLayout(layout) {
    this.layout = layout;
    this.changed();
  }

  setPerPage(count) {
    this.perPage = count;
    this.remember();
    this.dress();
    this.turn(0);
  }

  /* another page is asked for, a choice over all pages stays */
  turn(offset) {
    this.turning = this.whole;
    const done = () => { this.turning = false; };
    Promise.resolve(this.options.load(offset, this.perPage)).then(done, done);
  }

  html(item) {
    const p = this.options.picture(item);
    const shares = (p.shares || []).map(s => `<i style="width:${(s.share * 100).toFixed(1)}%;background:${s.color}"></i>`).join('');
    return `<figure class="rostrum-picture${this.selected.has(p.key) ? ' rostrum-picked' : ''}${p.faded ? ' rostrum-faded' : ''}" data-key="${esc(p.key)}"` +
      `${p.mark ? ` style="--rostrum-picture-mark:${p.mark}"` : ''}${p.title ? ` title="${esc(p.title)}"` : ''}>` +
      `<img src="${esc(p.src)}" alt="${esc(p.name || '')}" draggable="false">` +
      `<span class="rostrum-picture-pick" aria-hidden="true">${TICK}</span>` +
      enlargeButton(this.words.enlarge) +
      `${this.options.menu ? `<button type="button" class="rostrum-picture-more rostrum-button" data-rostrum-look="${esc(this.options.menu.look || 'notch')}" ` +
        `aria-haspopup="menu" aria-expanded="false" aria-label="${esc(this.options.menu.label || '')}">${this.options.menu.look === 'plate' ? MORE : ''}</button>` : ''}` +
      `${p.stamp ? `<span class="rostrum-picture-stamp">${esc(p.stamp)}</span>` : ''}` +
      `<span class="rostrum-picture-name">${esc(p.name || '')}</span>` +
      `<div class="rostrum-picture-shares">${shares}</div>` +
      `<figcaption><b>${esc(p.label || '')}</b><span>${esc(p.value ?? '')}</span></figcaption></figure>`;
  }

  show({items, total, offset}) {
    this.items = items;
    this.total = total;
    this.offset = offset;
    if (!this.turning) {
      this.selected.clear();
      this.whole = false;
    }
    this.hovered = this.last = null;
    this.grid.innerHTML = items.map(item => this.html(item)).join('');
    this.pictures = new Map([...this.grid.children].map(el => [el.dataset.key, el]));
    this.dress();
    this.picked();
  }

  update(item) {
    const key = this.options.picture(item).key, old = this.pictures.get(key), at = this.items.findIndex(it => this.options.picture(it).key === key);
    if (!old || at < 0) return;
    this.items[at] = item;
    old.insertAdjacentHTML('afterend', this.html(item));
    const fresh = old.nextElementSibling;
    old.remove();
    if (this.barsOn === old) this.barsOn = this.barsBox = null;
    this.pictures.set(key, fresh);
    if (this.opened === key) this.open(key);
  }

  mark(key, on) {
    if (on) this.selected.add(key);
    else this.selected.delete(key);
    const picture = this.pictures.get(key);
    if (picture) picture.classList.toggle('rostrum-picked', on);
  }

  picked() {
    this.host.querySelector('.rostrum-gallery-picks b').textContent = String(this.selected.size);
    // with options.dim the rest steps back while something is picked
    this.host.classList.toggle('rostrum-gallery-picking', !!this.options.dim && this.selected.size > 0);
    if (this.plate) {
      const on = this.selected.size > 0;
      this.plate.querySelector('b').textContent = String(this.selected.size);
      this.plate.classList.toggle('rostrum-pickbar-on', on);
      this.plate.setAttribute('aria-hidden', String(!on));
      if (!on && this.plate.contains(document.activeElement)) /** @type {any} */ (document.activeElement).blur();
    }
    if (this.options.select) this.options.select([...this.selected]);
  }

  pickAll() {
    for (const key of this.pictures.keys()) this.mark(key, true);
    this.picked();
  }

  async pickEverything() {
    const keys = await this.options.everything();
    if (!keys) return;
    this.selected = new Set(keys);
    this.whole = true;
    for (const [key, picture] of this.pictures) picture.classList.toggle('rostrum-picked', this.selected.has(key));
    this.picked();
  }

  pickNone() {
    for (const key of [...this.selected]) this.mark(key, false);
    this.whole = false;
    this.picked();
  }

  /* under the pointer the shares of a picture stand up as columns over its lower part, each with its value and its name */
  bars(picture) {
    if (this.barsOn === picture) return;
    if (this.barsBox) this.barsBox.remove();
    this.barsOn = picture;
    this.barsBox = null;
    if (!picture || this.layout !== 'grid') return;
    const item = this.items.find(it => this.options.picture(it).key === picture.dataset.key);
    const shares = item ? this.options.picture(item).shares || [] : [];
    if (!shares.some(share => share.name)) return;
    const box = document.createElement('div');
    box.className = 'rostrum-picture-bars';
    box.setAttribute('aria-hidden', 'true');
    // rows suit long names, columns a few short ones
    box.dataset.mode = this.options.bars === 'columns' ? 'columns' : 'rows';
    box.innerHTML = shares.map((share, n) => `<span style="--share:${share.share.toFixed(3)};--color:${share.color};--n:${n}">` +
      `<i></i><em>${esc(share.name || '')}</em><b>${Math.round(share.share * 100)}</b></span>`).join('');
    picture.append(box);
    this.barsBox = box;
  }

  /* the menu of a picture acts on the picture, or on everything picked when it is one of them */
  openMenu(key, anchor) {
    if (menuOpenAt(anchor)) {
      closeMenu();
      return;
    }
    const {menu} = this.options, keys = this.selected.has(key) && this.selected.size > 1 ? [...this.selected] : [key];
    openMenu(anchor, {head: `${menu.label || ''}${keys.length > 1 ? ` · ${keys.length}` : ''}`, items: menu.items, choose: id => menu.choose(id, keys)});
  }

  open(key) {
    const item = this.items.find(it => this.options.picture(it).key === key);
    if (!item) return;
    const p = this.options.picture(item);
    this.opened = key;
    this.viewer.show({src: p.full || p.src, name: this.options.names === false ? '' : p.name || '', note: p.note || ''});
  }

  close() {
    this.opened = null;
    this.viewer.close();
  }

  neighbour(direction) {
    const at = this.items.findIndex(it => this.options.picture(it).key === this.opened) + direction;
    if (at >= 0 && at < this.items.length) this.open(this.options.picture(this.items[at]).key);
    else this.close();
  }
}
