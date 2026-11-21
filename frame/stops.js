/* The stops of the open tab, a bar of what lies on it
   A press brings the camera to a stop, while the camera moves the stop of what fills most of the frame is lit
   new Stops(bar, {rostrum, home, band, bottom}), then show([{title, targets, lands}]), toggle(on), sync(), destroy()
   home is the words of a first button to the top of the tab, band: 0 keeps the bar shown, bottom is what the bar covers */
import {reducedMotion} from '../lib/util.js';

export class Stops {
  constructor(bar, {rostrum = null, home = '', band = 84, bottom = 60} = {}) {
    this.bar = bar;
    this.rostrum = rostrum;
    this.home = home;
    this.bottom = bottom;
    /** @type {{title: string, targets: Element[], lands?: Element | null}[]} */
    this.list = [];
    /** @type {Map<HTMLElement, {title: string, targets: Element[], lands?: Element | null}>} */
    this.buttons = new Map();
    this.lit = null;
    this.held = null;
    this.on = true;
    bar.classList.add('rostrum-stops');
    bar.hidden = true;
    this.abort = new AbortController();
    const {signal} = this.abort;
    this.unwatch = band ? watchBand(bar, {band}) : () => {};
    if (!band) bar.classList.add('rostrum-near');
    bar.addEventListener('click', e => this.press(e), {signal});
    // the camera moves the page through scroll events, in a flight the stops wait for the landing
    this.frame = 0;
    const later = () => {
      if (this.frame) return;
      this.frame = requestAnimationFrame(() => {
        this.frame = 0;
        if (this.rostrum && this.rostrum.flight) later();
        else this.sync();
      });
    };
    window.addEventListener('scroll', later, {passive: true, signal});
    window.addEventListener('resize', later, {signal});
  }

  show(stops) {
    if (!sameStops(stops, this.list)) {
      this.list = stops;
      this.buttons.clear();
      this.lit = null;
      this.held = null;
      const parts = [];
      if (this.home && stops.length) {
        const home = document.createElement('button');
        home.type = 'button';
        home.className = 'rostrum-stops-home';
        home.title = this.home;
        home.textContent = '↑';
        const between = document.createElement('span');
        between.className = 'rostrum-stops-sep';
        parts.push(home, between);
      }
      for (const stop of stops) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = stop.title;
        this.buttons.set(button, stop);
        parts.push(button);
      }
      this.bar.replaceChildren(...parts);
    }
    this.bar.hidden = !this.on || !this.list.length;
    this.sync();
  }

  toggle(on) {
    this.on = on;
    this.bar.hidden = !on || !this.list.length;
    this.sync();
  }

  press(e) {
    const button = /** @type {HTMLElement} */ (e.target).closest('button');
    if (!button || !this.bar.contains(button)) return;
    const motion = reducedMotion() ? 'auto' : 'smooth';
    if (button.classList.contains('rostrum-stops-home')) {
      this.held = null;
      window.scrollTo({top: 0, behavior: motion});
      return;
    }
    const stop = this.buttons.get(button);
    if (!stop) return;
    const goal = stop.lands || stop.targets[0];
    for (let fold = goal.closest('details:not([open])'); fold; fold = fold.parentElement && fold.parentElement.closest('details:not([open])')) {
      /** @type {HTMLDetailsElement} */ (fold).open = true;
    }
    goal.scrollIntoView({block: 'start', behavior: motion});
    const camera = this.rostrum && this.rostrum.camera;
    this.held = camera ? {button, x: camera.goalX, y: camera.goalY} : null;
    this.light(button);
  }

  sync() {
    if (this.bar.hidden || !this.buttons.size) return;
    const {rostrum} = this, camera = rostrum && rostrum.camera;
    const held = this.held;
    if (held) {
      if (held.button.isConnected && Math.abs(camera.goalX - held.x) < 2 && Math.abs(camera.goalY - held.y) < 2) {
        this.light(held.button);
        return;
      }
      this.held = null;
    }
    const top = rostrum ? rostrum.headroom() : 0, left = camera ? camera.left : 0, bottom = innerHeight - this.bottom;
    let best = null, most = 0;
    for (const [button, stop] of this.buttons) {
      for (const el of stop.targets) {
        if (!el.isConnected || !el.getClientRects().length) continue;
        const r = el.getBoundingClientRect();
        const seen = Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, left)) * Math.max(0, Math.min(r.bottom, bottom) - Math.max(r.top, top));
        if (seen > most) {
          most = seen;
          best = button;
        }
      }
    }
    if (best) this.light(best);
  }

  light(button) {
    if (button === this.lit) return;
    this.lit = button;
    for (const other of this.buttons.keys()) {
      other.classList.toggle('on', other === button);
      if (other === button) other.setAttribute('aria-current', 'true');
      else other.removeAttribute('aria-current');
    }
    // a bar longer than the frame brings the lit stop into sight
    const r = button.getBoundingClientRect(), bar = this.bar.getBoundingClientRect();
    if (r.left < bar.left || r.right > bar.right) this.bar.scrollTo({left: Math.max(0, button.offsetLeft - 40), behavior: reducedMotion() ? 'auto' : 'smooth'});
  }

  destroy() {
    this.abort.abort();
    cancelAnimationFrame(this.frame);
    this.unwatch();
    this.buttons.clear();
    this.bar.replaceChildren();
    this.bar.hidden = true;
  }
}

function sameStops(a, b) {
  return a.length === b.length && a.every((stop, i) => stop.title === b[i].title && (stop.lands || null) === (b[i].lands || null)
    && stop.targets.length === b[i].targets.length && stop.targets.every((el, j) => el === b[i].targets[j]));
}

/* The band of the stops, the bar shows while the pointer is in its band, the table under it stays pressable otherwise
   A press that begins on the bar keeps it shown until the press ends, so a trembling hand never presses the table
   Returns a function that stops watching */
export function watchBand(bar, {band = 84, edge = 'bottom', className = 'rostrum-near', root = document.documentElement} = {}) {
  let near = false, held = false;
  const set = now => {
    if (now === near) return;
    near = now;
    bar.classList.toggle(className, now);
  };
  const inBand = e => (edge === 'top' ? e.clientY <= band : e.clientY >= innerHeight - band);
  const stop = new AbortController(), {signal} = stop;
  window.addEventListener('pointerdown', e => {
    held = near && bar.contains(/** @type {Node} */ (e.target));
  }, {capture: true, signal});
  window.addEventListener('pointermove', e => {
    if (!held) set(!e.buttons && inBand(e));
  }, {capture: true, passive: true, signal});
  const release = e => {
    if (!held) return;
    held = false;
    set(inBand(e));
  };
  window.addEventListener('pointerup', release, {capture: true, signal});
  window.addEventListener('pointercancel', release, {capture: true, signal});
  root.addEventListener('pointerleave', () => {
    if (!held) set(false);
  }, {signal});
  root.style.setProperty('--rostrum-stops-band', `${band}px`);
  return () => {
    stop.abort();
    set(false);
  };
}
