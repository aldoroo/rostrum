/* Tabs whose data are on their way, each object of such a tab waits on its own
   At first it shows its outline and its title with a light running round it, what it holds is drawn once it is ready
   An object keeps the height it had the last time, so what comes later does not push the others around */
import {reducedMotion} from '../lib/util.js';
import {titleOf} from './fx.js';
import {WAIT_MS} from './updates.js';

// a tab whose data take longer than this after the camera rests is drawn without them
const HOLD_MOST_MS = 6000;
// outlines get this long before the frame that lays out the contents of the objects
const OUTLINES_MS = 90;
// objects that get ready this close to each other are laid out together
const TOGETHER_MS = 32;
// objects drawn together begin one after another in reading order
const STEP_MS = 45;
const STEPS_MOST = 6;
// the heights of a tab are written down this long after its last layout
const LEARN_MS = 900;

export class Holds {
  /** @param {import('../index.js').Rostrum} rostrum */
  constructor(rostrum) {
    this.rostrum = rostrum;
    /** @type {Map<string, {tab: string, section: HTMLElement, objects: HTMLElement[], came: Set<Element>, showing: boolean, late: boolean}>} */
    this.tabs = new Map();
    this.rounds = new Map();
    // ready objects not drawn yet, and tabs whose data have all come
    this.due = new Map();
    this.over = new Map();
    this.together = 0;
    this.landing = false;
    this.timers = new Set();
    /** @type {Map<string, {unit: number, h: Record<string, number>}>} */
    this.heights = new Map();
    this.learning = new Map();
  }

  stop() {
    clearTimeout(this.together);
    for (const timer of [...this.timers, ...this.learning.values()]) clearTimeout(timer);
    this.timers.clear();
    this.learning.clear();
    for (const hold of this.rounds.values()) clearTimeout(hold.timer);
    this.rounds.clear();
    this.tabs.clear();
    this.due.clear();
    this.over.clear();
  }

  has(tab) {
    return this.tabs.has(tab);
  }

  get size() {
    return this.tabs.size;
  }

  /* something waits for its data or is about to be drawn */
  get busy() {
    return this.tabs.size > 0 || this.timers.size > 0 || this.over.size > 0;
  }

  after(ms, run) {
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      run();
    }, ms);
    this.timers.add(timer);
  }

  holdOf(el) {
    for (const hold of this.tabs.values()) if (hold.section.contains(el)) return hold;
    return null;
  }

  /* True while the data of this object are still coming, nothing but ready() or the end of the wait of its tab draws it */
  waits(el) {
    if (!this.tabs.size) return false;
    const hold = this.holdOf(el);
    return !!hold && !hold.came.has(el);
  }

  /* the drawing of this object is not for whoever sees it first: it waits, or it is drawn with others after the landing
     An object that came out of view is free, it lights up when the camera gets to it */
  keeps(el) {
    return !el.classList.contains('rostrum-came') && !!el.closest('.rostrum-held');
  }

  /* what the object holds now is its data and no placeholder */
  isFilled(el) {
    return !!el.closest('.rostrum-loaded') || !!this.holdOf(el)?.came.has(el);
  }

  hold(tab, loaded) {
    const {rostrum} = this, section = rostrum.groundOf(tab);
    if (!section) return;
    const previous = this.rounds.get(tab);
    if (previous) {
      clearTimeout(previous.timer);
      rostrum.updates.finish(rostrum.updates.waiting.keys(), previous, false);
      for (const [el, round] of this.due) if (round === previous) this.due.delete(el);
      for (const el of previous.section.querySelectorAll('.rostrum-came')) el.classList.remove('rostrum-came');
    }
    const hold = {tab, section, objects: [], came: new Set(), showing: false, late: false, failed: false, timer: 0};
    const current = () => this.tabs.get(tab) === hold;
    this.rounds.set(tab, hold);
    this.tabs.set(tab, hold);
    this.over.delete(tab);
    section.classList.remove('rostrum-loaded');
    section.classList.add('rostrum-held');
    const {lazy, updates} = rostrum;
    rostrum.whenCalm().then(() => {
      if (current()) hold.timer = setTimeout(() => this.release(hold, false), HOLD_MOST_MS);
    });
    Promise.resolve(loaded).then(() => lazy.drained()).then(() => true, error => {
      rostrum.report(`holdDrawing:${tab}`, error);
      return false;
    }).then(success => {
      if (this.rounds.get(tab) !== hold) return;
      clearTimeout(hold.timer);
      hold.failed = !success;
      if (success) section.classList.add('rostrum-loaded');
      if (current()) this.release(hold, true);
      else {
        hold.late = false;
        updates.finish(updates.waiting.keys(), hold, success);
        if (!section.classList.contains('rostrum-held')) this.rounds.delete(tab);
        if (success) this.learnSoon(tab);
      }
    });
    // whoever holds a tab lays it out in the same task, its objects have their places after that
    Promise.resolve().then(() => {
      if (current()) this.begin(hold);
    });
  }

  /* on a move that is no flight here the look of waiting comes after the camera rests, a site often asks for the data only then */
  begin(hold) {
    const {rostrum} = this, {flight} = rostrum, current = () => this.tabs.get(hold.tab) === hold;
    if (!rostrum.isCalm && !(flight && flight.to === hold.tab)) {
      rostrum.whenCalm().then(() => {
        if (current()) this.begin(hold);
      });
      return;
    }
    const objects = hold.objects = rostrum.options.surfaces(hold.section);
    // an outline whose size is known goes up at once, the others wait a little for a quick answer to give them their size
    for (const el of this.seen(hold.tab, objects)) if (this.heightOf(rostrum.objectOf(el))) rostrum.fx.strike(el);
    const still = objects.filter(el => el.hasAttribute('data-rostrum-ready'));
    if (still.length) this.came(still);
    this.after(WAIT_MS, () => {
      if (!current()) return;
      hold.showing = true;
      this.show(hold, hold.objects.filter(el => el.isConnected));
    });
  }

  /* what still waits says so, an object the site adds later joins at its first layout */
  show(hold, objects) {
    const {rostrum} = this, {fx, updates} = rostrum, waiting = objects.filter(el => !hold.came.has(el) && !fx.hasLit(el) && !updates.waiting.has(el));
    if (!waiting.length) return;
    const seen = this.seen(hold.tab, waiting);
    for (const el of seen) fx.strike(el);
    updates.wait(waiting, hold);
    for (const el of waiting) titleOf(el)?.classList.add('rostrum-waiting-title');
    for (const el of seen) {
      const title = titleOf(el);
      if (title) fx.writeIn(title);
    }
  }

  /* the camera came to an object that still waits */
  comesIntoView(el) {
    if (this.waits(el) && this.holdOf(el).showing) this.rostrum.fx.strike(el);
  }

  seen(tab, objects) {
    const {rostrum} = this, {flight, camera} = rostrum;
    return rostrum.seenFrom(flight && flight.to === tab ? camera.of(tab) : camera, tab, objects);
  }

  /* an object, something inside one or a box with several */
  objectsOf(target) {
    const {rostrum} = this, found = new Set();
    for (const el of target) {
      const own = el.closest('.rostrum-on-table');
      if (own) found.add(own);
      else {
        const section = rostrum.sectionOf(rostrum.tabOf(el));
        if (section) for (const object of rostrum.options.surfaces(section)) if (object.contains(el) || el.contains(object)) found.add(object);
      }
    }
    return [...found];
  }

  /* the data of these objects lie in them, pieces of drawing asked for before this run first */
  ready(target) {
    if (!this.tabs.size && !this.rostrum.updates.waiting.size) return;
    if (this.rostrum.lazy.free) {
      this.came(this.objectsOf(target));
      return;
    }
    const elements = [...target], rounds = new Map(this.rounds), {updates} = this.rostrum;
    const started = updates.started;
    this.rostrum.lazy.later({}, () => {
      if (this.rostrum.holds !== this || this.rostrum.abort.signal.aborted) return;
      this.came(this.objectsOf(elements).filter(el => {
        const tab = this.rostrum.tabOf(el), hold = rounds.get(tab);
        if (hold !== this.rounds.get(tab)) return false;
        const wait = updates.waiting.get(el);
        return el.isConnected && (!wait || wait.round === hold || wait.started <= started);
      }));
    });
  }

  came(objects) {
    const ready = [];
    for (const el of objects) {
      const hold = this.holdOf(el);
      if (hold) hold.came.add(el);
      if (hold && !this.rostrum.fx.hasLit(el)) this.due.set(el, hold);
      else ready.push(el);
    }
    this.rostrum.updates.finish(ready, null, true);
    if (!this.due.size) return;
    if (!this.together) this.together = setTimeout(() => this.draw(), TOGETHER_MS);
  }

  /* the wait of the tab is over, what was not ready before is drawn with what it holds */
  release(hold, complete) {
    if (this.tabs.get(hold.tab) !== hold) return;
    this.tabs.delete(hold.tab);
    this.over.set(hold.tab, hold);
    hold.late = !complete;
    this.draw();
  }

  /* outlines light first, then the contents of what is ready appear in one frame, so the layout of one object does not cut into the drawing of another
     During a flight only the outlines are lit, showing contents under a tilted camera would cost frames */
  draw() {
    clearTimeout(this.together);
    this.together = 0;
    const {rostrum} = this, {fx, flight} = rostrum;
    for (const el of this.due.keys()) if (!el.isConnected) this.due.delete(el);
    const over = [...this.over.values()], owners = new Map(this.due);
    for (const hold of over) {
      for (const el of rostrum.options.surfaces(hold.section)) if (!fx.hasLit(el)) owners.set(el, hold);
    }
    const all = [...owners.keys()];
    if (!flight) for (const el of all) rostrum.objectOf(el).letHeightGo();
    // a layout costs more than all the rest here, data as tall as the last time need none
    if (all.some(el => (flight ? !fx.struck(el) : rostrum.outgrew(el)))) rostrum.collect();
    const tabs = new Set(all.map(el => rostrum.tabOf(el))), coming = [...tabs].flatMap(tab => this.seen(tab, all.filter(el => rostrum.tabOf(el) === tab)));
    const allUp = coming.every(el => fx.struck(el));
    for (const el of coming) fx.strike(el);
    rostrum.scene.request();
    if (flight) {
      if (!this.landing) rostrum.afterLanding.push(() => {
        this.landing = false;
        this.draw();
      });
      this.landing = true;
      return;
    }
    this.due.clear();
    this.over.clear();
    this.after(reducedMotion() || allUp ? 0 : OUTLINES_MS, () => this.fill(owners, coming, over));
  }

  fill(owners, coming, over) {
    const {rostrum} = this, {fx, updates} = rostrum, place = el => rostrum.objectOf(el).world;
    const current = hold => this.rounds.get(hold.tab) === hold;
    const lit = coming.filter(el => el.isConnected && !fx.hasLit(el) && current(owners.get(el))).sort((a, b) => place(a).y - place(b).y || place(a).x - place(b).x);
    lit.forEach((el, i) => {
      const lag = reducedMotion() ? 0 : Math.min(i, STEPS_MOST) * STEP_MS;
      fx.ignite(el, true, lag);
      const hold = owners.get(el);
      if (hold.late && !hold.came.has(el)) updates.unmark(el);
      else updates.finish([el], hold, !hold.failed, lag);
    });
    for (const hold of over) {
      if (!current(hold)) continue;
      const {tab, section} = hold;
      section.classList.remove('rostrum-held');
      for (const el of section.querySelectorAll('.rostrum-came')) el.classList.remove('rostrum-came');
      if (!hold.late) {
        updates.finish(updates.waiting.keys(), hold, false);
        if (!hold.failed) this.learnSoon(tab);
      }
    }
    // what lies out of view lights up when the camera comes to it
    for (const [el, hold] of owners) {
      if (fx.hasLit(el) || !current(hold)) continue;
      updates.finish([el], hold, false);
      if (!el.isConnected) continue;
      if (this.tabs.has(rostrum.tabOf(el))) el.classList.add('rostrum-came');
      rostrum.sees.unobserve(el);
      rostrum.sees.observe(el);
    }
    for (const hold of over) if (current(hold) && !hold.late) this.rounds.delete(hold.tab);
  }

  /* the height an object has to keep while its data are coming, 0 when it is not known or the object is drawn already */
  heightOf(object) {
    if (!this.tabs.size || !object.key || this.rostrum.fx.hasLit(object.el) || !this.waits(object.el)) return 0;
    const known = this.heightsOf(this.rostrum.tabOf(object.el));
    return known.unit === this.rostrum.unit ? known.h[object.key] || 0 : 0;
  }

  heightsOf(tab) {
    const {surface} = this.rostrum.arrangement(tab);
    if (!this.heights.has(surface)) this.heights.set(surface, {unit: 0, h: {}, ...this.rostrum.store.get(`rostrumHeights.${surface}`, {})});
    return this.heights.get(surface);
  }

  /* a layout is done: new objects of a tab that waits begin to wait too, a tab with its data tells the heights to keep next time */
  laidOut(tab, objects) {
    const hold = this.tabs.get(tab);
    if (!hold) {
      this.learnSoon(tab);
      return;
    }
    hold.objects = objects;
    if (hold.showing) this.show(hold, objects);
  }

  learnSoon(tab) {
    clearTimeout(this.learning.get(tab));
    this.learning.set(tab, setTimeout(() => {
      this.learning.delete(tab);
      this.learn(tab);
    }, LEARN_MS));
  }

  learn(tab) {
    const {rostrum} = this;
    if (tab !== rostrum.tab || !rostrum.section.matches('.rostrum-loaded:not(.rostrum-held)')) return;
    /** @type {Record<string, number>} */
    const h = {};
    for (const el of rostrum.items) {
      const object = rostrum.objectOf(el);
      if (object.key && el.isConnected && object.placedAt && !(object.size && object.size.h)) h[object.key] = Math.round(object.placedAt.h);
    }
    const known = this.heightsOf(tab), next = {unit: rostrum.unit, h};
    if (JSON.stringify(known) === JSON.stringify(next)) return;
    const {surface} = rostrum.arrangement(tab);
    this.heights.set(surface, next);
    rostrum.store.set(`rostrumHeights.${surface}`, next);
  }
}
