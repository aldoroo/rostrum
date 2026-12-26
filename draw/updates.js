/* Objects whose data are on their way
   A point of light runs around the rim, then one pass of light goes down with the data. An object drawn before steps back while its old data are on it,
   one drawn for the first time shows its title, see holds.js. Background refreshes should not call this */
import {reducedMotion} from '../lib/util.js';

// an answer faster than this shows no waiting state
export const WAIT_MS = 140;
// the point of light goes round the rim slowly enough to follow by eye, the pass and the way back of the light are as calm
const ROUND_MS = 3600;
const PASS_MS = 1000;
const BACK_MS = 480;
// work that takes minutes is marked quiet: its mark breathes and no light goes round its object, which would draw the table all that time
const BUSY = '[data-rostrum-busy]:not([data-rostrum-busy="quiet"])';

export class Updates {
  /** @param {import('../index.js').Rostrum} rostrum */
  constructor(rostrum) {
    this.rostrum = rostrum;
    this.started = 0;
    /** @type {Map<HTMLElement, {round: object, at: number, shift: number, started: number}>} */
    this.waiting = new Map();
    this.passes = new Map();
    this.timers = new Set();
    /** @type {Map<Element, {el: HTMLElement, at: number, shift: number, gone?: boolean}>} */
    this.busy = new Map();
    // a mark of the site says that something in its object is being worked out, its own animation tells when it comes on the page
    rostrum.listen(rostrum.plane, 'animationstart', event => {
      if (event.animationName === 'rostrum-breathe' && event.target.matches(BUSY)) this.noteBusy(event.target);
    });
    // a mark that got hidden says nothing any more
    rostrum.listen(rostrum.plane, 'animationcancel', event => {
      const wait = this.busy.get(event.target);
      if (!wait) return;
      wait.gone = true;
      rostrum.scene.request();
    });
  }

  stop() {
    for (const timer of this.timers) clearTimeout(timer);
    for (const el of this.waiting.keys()) this.unmark(el);
    this.waiting.clear();
    this.clearEffects();
  }

  clearEffects() {
    this.passes.clear();
    this.busy.clear();
  }

  unmark(el) {
    el.classList.remove('rostrum-updating', 'rostrum-waiting');
    el.querySelector('.rostrum-waiting-title')?.classList.remove('rostrum-waiting-title');
  }

  noteBusy(mark) {
    const el = mark.closest('.rostrum-on-table');
    if (!el || this.busy.has(mark) || !this.rostrum.scene.active || this.rostrum.scene.software || reducedMotion()) return;
    // the site may write its object anew while the light goes round it, the light goes on from where it is
    const before = [...this.busy.values()].find(wait => wait.el === el);
    this.busy.set(mark, {el, at: before ? before.at : performance.now(), shift: before ? before.shift : Math.random()});
    this.rostrum.scene.request();
  }

  objectsOf(target) {
    const {rostrum} = this, tab = typeof target === 'string';
    if (tab && !rostrum.sectionOf(target)) {
      rostrum.warnOnce(`updating:${target}`, 'updating', new Error(`no tab is called "${target}", nothing shows that its data are on their way`));
      return [];
    }
    // an object of the tab that needs no data has nothing to wait for
    const found = tab ? rostrum.options.surfaces(rostrum.sectionOf(target)).filter(el => !el.hasAttribute('data-rostrum-ready')) : [...target].map(el => el.closest('.rostrum-on-table')).filter(Boolean);
    return [...new Set(found)].filter(el => rostrum.fx.hasLit(el) && !rostrum.isDock(el));
  }

  begin(target, loaded) {
    if (reducedMotion()) {
      Promise.resolve(loaded).catch(error => this.rostrum.report('updating', error));
      return;
    }
    const round = {}, objects = this.objectsOf(target);
    this.wait(objects, round, WAIT_MS);
    Promise.resolve(loaded).then(() => true, error => {
      this.rostrum.report('updating', error);
      return false;
    }).then(landed => this.finish(objects, round, landed));
  }

  /* these objects wait from now on and say so after this long */
  wait(objects, round, after = 0) {
    const {rostrum} = this, now = performance.now(), started = ++this.started;
    for (const el of objects) this.waiting.set(el, {round, at: now + after, shift: Math.random(), started});
    const say = () => {
      for (const el of objects) if (this.waiting.get(el)?.round === round) el.classList.add(rostrum.fx.hasLit(el) ? 'rostrum-updating' : 'rostrum-waiting');
      rostrum.scene.request();
    };
    if (!after) {
      say();
      return;
    }
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      say();
    }, after);
    this.timers.add(timer);
  }

  /* the data of these objects came, or landed is false when they did not
     Without a round it ends whatever they waited for, the pass goes down after the lag */
  finish(objects, round, landed, lag = 0) {
    const now = performance.now(), waited = this.waiting.size;
    for (const el of objects) {
      const wait = this.waiting.get(el);
      if (!wait || (round && wait.round !== round)) continue;
      this.waiting.delete(el);
      if (el.classList.contains('rostrum-updating') && el.animate) el.animate([{opacity: getComputedStyle(el).getPropertyValue('--rostrum-stale') || 0.62}, {opacity: 1}], {duration: BACK_MS, easing: 'ease-out'});
      this.unmark(el);
      if (landed && el.isConnected && this.rostrum.scene.active && !reducedMotion()) this.passes.set(el, now + lag);
    }
    if (this.waiting.size < waited) this.rostrum.scene.request();
  }

  /* what the table draws right now, a head from 0 to 1 is a point on the rim, a head from -1 to 0 is how far a pass has gone down
     Without a GPU every step of the light would draw the whole table, the marks and titles breathe there instead */
  scans(clock) {
    const {rostrum} = this, out = [];
    // the plate the scene lights already, reading the size of an element here would lay the page out in every frame of a move
    const light = (el, head) => {
      const plate = rostrum.scene.emittersOf(rostrum.tabOf(el)).find(lit => lit.kind === 'plate' && lit.owner === el);
      if (plate) out.push({x: plate.x, y: plate.y, w: plate.w, h: plate.h, head});
    };
    const still = rostrum.scene.software || reducedMotion();
    const round = (el, wait) => {
      if (clock >= wait.at && el.isConnected && !still) light(el, ((clock - wait.at) / ROUND_MS + wait.shift) % 1);
    };
    for (const [el, wait] of this.waiting) round(el, wait);
    const told = new Set(this.waiting.keys());
    for (const [mark, wait] of this.busy) {
      if (wait.gone || !mark.isConnected || !mark.matches(BUSY)) {
        this.busy.delete(mark);
        if ([...this.busy.values()].some(other => other.el === wait.el)) continue;
        // a mark written anew may not have told of itself yet
        const next = [...wait.el.querySelectorAll(BUSY)].find(el => /** @type {HTMLElement} */ (el).offsetWidth);
        if (next) this.busy.set(next, {...wait, gone: false});
        else this.passes.set(wait.el, clock);
      } else if (!told.has(wait.el)) {
        told.add(wait.el);
        round(wait.el, wait);
      }
    }
    for (const [el, at] of this.passes) {
      const gone = (clock - at) / PASS_MS;
      if (gone >= 1 || !el.isConnected) this.passes.delete(el);
      else light(el, -Math.max(gone, 0.0001));
    }
    return out;
  }
}
