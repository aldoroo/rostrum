/* The pages of a long list on one line, the count of rows on a page, the arrows, the page in a field and the count of pages
   load(offset, perPage) is asked whenever a person turns the page, types a number or picks a count, the count is remembered under storage
   count: false leaves the field of the count out, show({total, offset, perPage}) then says the count the site chose */
import {openPopup} from './popup.js';
import {createStore, esc, wallClock} from '../lib/util.js';

const WORDS = {perPage: 'on a page', page: 'page', of: 'of', previous: 'Previous page', next: 'Next page'};
const ARROW = points => `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="${points}"/></svg>`;
let pagers = 0;

export class Pager {
  /** @param {HTMLElement} host @param {{load: (offset: number, perPage: number) => void, counts?: number[], perPage?: number, most?: number, storage?: string, words?: Record<string, string>, count?: boolean, report?: (what: string, error: any) => void}} options */
  constructor(host, {load, counts = [50, 100, 200, 500], perPage = 0, most = 1000, storage = '', words = {}, count = true,
    report = (what, error) => console.error(`${wallClock()} rostrum pager: ${what}`, error)}) {
    this.host = host;
    this.load = load;
    this.counts = counts;
    this.most = most;
    this.storage = storage;
    this.report = report;
    this.store = createStore('', report);
    const w = {...WORDS, ...words}, kept = this.remembered(), id = `rostrumPagerCounts${++pagers}`;
    if (!Number.isSafeInteger(most) || most < 1) throw new RangeError(`Invalid pager maximum: ${most}`);
    const initial = kept || perPage || counts[0];
    if (!Number.isSafeInteger(initial) || initial < 1) throw new RangeError(`Invalid pager page size: ${initial}`);
    this.perPage = this.clamp(initial);
    this.total = 0;
    this.offset = 0;
    host.classList.add('rostrum-pager');
    host.innerHTML = (count ? `<label class="rostrum-pager-counts" id="${id}Field">${esc(w.perPage)}<input class="rostrum-pager-count" type="text" inputmode="numeric" autocomplete="off" size="4" ` +
      `role="combobox" aria-expanded="false" aria-controls="${id}" aria-label="${esc(w.perPage)}"></label>` : '') +
      `<span class="rostrum-pager-turn"><button type="button" data-step="-1" aria-label="${esc(w.previous)}">${ARROW('M10 3 5 8l5 5')}</button>` +
      `<label>${esc(w.page)}<input class="rostrum-pager-page" type="text" inputmode="numeric" autocomplete="off" size="4" aria-label="${esc(w.page)}"></label>` +
      `<i></i><button type="button" data-step="1" aria-label="${esc(w.next)}">${ARROW('M6 3l5 5-5 5')}</button></span>`;
    this.words = w;
    /** @type {HTMLInputElement} */
    this.field = host.querySelector('.rostrum-pager-page');
    /** @type {HTMLInputElement} */
    this.countField = host.querySelector('.rostrum-pager-count');
    // the counts offered drop under the field as a menu of the engine
    this.presets = document.createElement('div');
    this.presets.id = id;
    this.presets.className = 'rostrum-select-list rostrum-pager-presets';
    this.presets.setAttribute('role', 'listbox');
    this.presets.dataset.rostrumPopup = '';
    this.presets.dataset.rostrumAppear = 'own';
    this.presets.dataset.rostrumCorners = '';
    // the field where the count is typed stays sharp while the menu under it is open
    this.presets.dataset.rostrumSharp = `#${id}Field`;
    this.presets.hidden = true;
    this.presets.innerHTML = `<div class="rostrum-select-rows">${counts.map(n => `<button type="button" role="option" data-count="${n}">${n}</button>`).join('')}</div>`;
    host.addEventListener('click', e => {
      const button = /** @type {HTMLElement} */ (e.target).closest('button');
      if (button && !(/** @type {HTMLButtonElement} */ (button).disabled) && button.dataset.step) this.step(Number(button.dataset.step));
    });
    // a typed page is taken with Enter or when the field is left, a number past the last page goes to the last one
    this.field.addEventListener('change', () => this.typed());
    this.field.addEventListener('keydown', e => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      this.typed();
    });
    if (count) this.watchCount();
    this.dress();
  }

  /* a count that is no number leaves the one in use */
  clamp(count) {
    const n = Math.round(Number(count));
    return Number.isSafeInteger(n) && n >= 1 ? Math.min(this.most, n) : this.perPage;
  }

  watchCount() {
    const {countField: field, presets: list} = this;
    // the focus a pick gives back to the field opens nothing
    const back = () => {
      this.returning = true;
      field.focus({preventScroll: true});
      this.returning = false;
    };
    this.back = back;
    field.addEventListener('focus', () => {
      if (!this.returning) this.openPresets();
    });
    field.addEventListener('click', () => this.openPresets());
    field.addEventListener('blur', e => {
      if (!list.contains(/** @type {Node} */ (e.relatedTarget))) this.closePresets();
    });
    field.addEventListener('change', () => this.setPerPage(this.clamp(field.value)));
    field.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        this.closePresets();
        this.setPerPage(this.clamp(field.value));
      } else if (e.key === 'Escape') {
        if (!this.popup) return;
        e.preventDefault();
        this.closePresets();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        this.openPresets();
        /** @type {HTMLElement | null} */ (list.querySelector('button'))?.focus({preventScroll: true});
      }
    });
    list.addEventListener('click', e => {
      const button = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('button[data-count]'));
      if (!button) return;
      this.closePresets();
      back();
      this.setPerPage(Number(button.dataset.count));
    });
  }

  /* the counts come out from under the field like the rows of a select, the arrow up from the first goes back to the field */
  openPresets() {
    const {presets: list, countField: field} = this;
    if (this.popup) return;
    for (const button of /** @type {NodeListOf<HTMLElement>} */ (list.querySelectorAll('[data-count]'))) button.setAttribute('aria-selected', String(Number(button.dataset.count) === this.perPage));
    this.popup = openPopup(field, list, {
      unfold: () => [...list.querySelectorAll('button')],
      refocus: this.back,
      closed: () => { this.popup = null; },
      gone: () => list.remove(),
      keys: e => {
        if (e.key !== 'ArrowUp' || list.querySelector('button') !== document.activeElement) return false;
        e.preventDefault();
        this.back();
        return true;
      },
    });
  }

  closePresets() {
    if (this.popup) this.popup.close();
  }

  remembered() {
    if (!this.storage) return 0;
    const kept = this.store.get(this.storage, undefined);
    if (kept === undefined) return 0;
    if (Number.isSafeInteger(kept) && kept > 0) return kept;
    this.report(`pager.read:${this.storage}`, new RangeError(`Invalid stored page size ${JSON.stringify(kept)}, using the configured count`));
    return 0;
  }

  pageCount() {
    return Math.max(1, Math.ceil(this.total / this.perPage));
  }

  show({total, offset, perPage = this.perPage}) {
    if (!Number.isSafeInteger(total) || total < 0) throw new RangeError(`Invalid pager total: ${total}`);
    if (!Number.isSafeInteger(offset) || offset < 0) throw new RangeError(`Invalid pager offset: ${offset}`);
    if (!Number.isSafeInteger(perPage) || perPage < 1) throw new RangeError(`Invalid pager page size: ${perPage}`);
    this.perPage = this.clamp(perPage);
    this.total = total;
    this.offset = offset;
    this.dress();
  }

  dress() {
    const page = Math.floor(this.offset / this.perPage) + 1, count = this.pageCount();
    if (document.activeElement !== this.field) this.field.value = String(page);
    if (this.countField && document.activeElement !== this.countField) this.countField.value = String(this.perPage);
    this.host.querySelector('i').textContent = `${this.words.of} ${count} · ${this.total}`;
    const [back, on] = /** @type {NodeListOf<HTMLButtonElement>} */ (this.host.querySelectorAll('[data-step]'));
    back.disabled = page <= 1;
    on.disabled = page >= count;
  }

  typed() {
    const page = Math.max(1, Math.min(this.pageCount(), Math.round(Number(this.field.value)) || 1)), offset = (page - 1) * this.perPage;
    this.field.value = String(page);
    if (offset !== this.offset) this.load(offset, this.perPage);
  }

  step(direction) {
    const offset = Math.max(0, this.offset + direction * this.perPage);
    if (offset !== this.offset && offset < Math.max(this.total, 1)) this.load(offset, this.perPage);
  }

  setPerPage(count) {
    count = this.clamp(count);
    if (this.countField) this.countField.value = String(count);
    if (count === this.perPage) return;
    this.perPage = count;
    if (this.storage) this.store.set(this.storage, count);
    this.dress();
    // the first row of the page shown stays on the page that opens
    this.load(Math.floor(this.offset / count) * count, count);
  }

  destroy() {
    this.closePresets();
    this.presets.remove();
  }
}
