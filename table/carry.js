/* Moving and resizing an object, both started from its menu
   The object follows the pointer with no button held, the next press puts it down, Esc or the right button cancels
   One started from the keyboard is carried by the arrows, Enter puts the object down, Esc takes it back
   The camera drifts along when the pointer reaches the edge of the frame */
import {LEAST_SCALE, MOST_SCALE} from './object.js';
import {FINGER_CLICK_MS, FRAME_MS, swallowNextClick, targetOf, wheelPixels} from '../lib/util.js';

const EDGE = 70;
// pixels in a frame of a 60 Hz display, a frame that came late counts as two at most
const DRIFT_SPEED = 18;
const LATE_FRAMES_MOST = 2;
// a width or height the pointer has not moved this far along stays free to follow the content
const SIZE_TOUCHED = 8;
const SCALE_SAVE_MS = 500;
// an arrow carries the object this many pixels of the frame, with Shift four times as far
const KEY_STEP = 16;
const KEY_ARROWS = {ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1]};

const middleOf = el => {
  const r = el.getBoundingClientRect();
  return {x: r.left + r.width / 2, y: r.top + r.height / 2};
};

export class Carry {
  /** @param {import('../index.js').Rostrum} rostrum */
  constructor(rostrum) {
    this.rostrum = rostrum;
    this.moving = null;
    this.sizing = null;
    this.justEnded = false;
    this.scaleTimers = null;
    this.eatMenu = false;
    this.aim = {object: null, z: 1};
    this.listen();
  }

  stop() {
    for (const [arrangement, timer] of this.scaleTimers || []) {
      clearTimeout(timer);
      arrangement.save();
    }
    this.scaleTimers?.clear();
    this.cancel();
    this.readout(null);
  }

  get active() {
    return !!(this.moving || this.sizing);
  }

  listen() {
    this.rostrum.listen(window, 'pointerdown', e => {
      if (!this.active) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      // a finger cannot hover, so the object waits for it, follows the drag and stays where the finger lifts
      if (e.pointerType === 'touch') {
        this.takeWithFinger(e);
        return;
      }
      // the right button cancels, and the browser menu that comes with that press is suppressed
      if (e.button === 2) this.eatMenu = true;
      this.finish(e.button !== 0);
      this.justEnded = true;
    }, true);
    this.rostrum.listen(window, 'pointerup', e => {
      const carried = this.moving || this.sizing;
      if (carried && carried.finger === e.pointerId) {
        this.finish(false);
        this.justEnded = true;
      }
      if (!this.justEnded) return;
      this.justEnded = false;
      swallowNextClick(e.pointerType === 'touch' ? FINGER_CLICK_MS : 0);
    });
    this.rostrum.listen(window, 'contextmenu', e => {
      if (this.active || this.justEnded || this.eatMenu) e.preventDefault();
      this.eatMenu = false;
    });
    this.rostrum.listen(window, 'pointermove', e => {
      const carried = this.moving || this.sizing;
      if (carried) {
        carried.kx = e.clientX;
        carried.ky = e.clientY;
      }
      if (this.sizing) this.followSize(e);
      else if (this.moving) {
        this.moving.last = e;
        this.followMove(e);
      }
    });
    // while an object is carried its keys come first, the page under it does not get them
    this.rostrum.listen(window, 'keydown', e => {
      const carried = this.moving || this.sizing;
      if (!carried) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        this.finish(true);
        swallowNextClick();
        return;
      }
      if (!carried.keys) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        e.stopImmediatePropagation();
        this.finish(false);
        return;
      }
      const arrow = KEY_ARROWS[e.key];
      if (!arrow) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const step = KEY_STEP * (e.shiftKey ? 4 : 1);
      this.stepBy(arrow[0] * step, arrow[1] * step);
    }, true);
    // Alt and the wheel over an object scale it, the object keeps its place on the table
    this.rostrum.listen(window, 'wheel', e => {
      if (!e.altKey || e.defaultPrevented) return;
      const target = targetOf(e), {wheelIgnore} = this.rostrum.options;
      if (!target.closest || target.closest('[data-rostrum-hands-off]') || (wheelIgnore && target.closest(wheelIgnore))) return;
      const el = target.closest('.rostrum-on-table');
      if (!el || !this.rostrum.keyOf(el)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      this.rostrum.adopt(this.rostrum.tabOf(el));
      const object = this.rostrum.objectOf(el);
      // a fine wheel sends small steps, their sum is kept apart from the rounded scale
      if (this.aim.object !== object) this.aim = {object, z: object.zoom};
      this.aim.z = Math.max(LEAST_SCALE, Math.min(MOST_SCALE, this.aim.z * Math.exp(-wheelPixels(e) * 0.0012)));
      this.scale(object, this.aim.z);
      this.readout(object);
    }, {passive: false, capture: true});
  }

  takeWithFinger(e) {
    const {camera} = this.rostrum, at = {x: e.clientX, y: e.clientY};
    if (this.moving) {
      const m = this.moving, spot = m.object.spot, pin = m.object.pin;
      Object.assign(m, at, {finger: e.pointerId, camX: camera.x, camY: camera.y, left: spot ? spot.x : 0, top: spot ? spot.y : 0, pinX: pin ? pin.x : 0, pinY: pin ? pin.y : 0});
    } else {
      const s = this.sizing, world = s.object.world;
      Object.assign(s, at, {finger: e.pointerId, w: world.w, h: world.h});
    }
  }

  scale(object, wanted) {
    const {rostrum} = this, tab = rostrum.tab, arrangement = rostrum.arrangement(tab);
    object.writeScale(wanted);
    rostrum.collect();
    rostrum.tray.refresh(object);
    this.scaleTimers ??= new Map();
    clearTimeout(this.scaleTimers.get(arrangement));
    this.scaleTimers.set(arrangement, setTimeout(() => {
      this.scaleTimers.delete(arrangement);
      arrangement.save();
      if (!this.scaleTimers.size) {
        this.readout(null);
        this.aim = {object: null, z: 1};
      }
      rostrum.redraw(tab);
    }, SCALE_SAVE_MS));
  }

  startMove(object, x, y, keys = false) {
    if (keys) ({x, y} = middleOf(object.el));
    const {rostrum} = this, memory = object.memory(), onLens = !!object.pin;
    let left = 0, top = 0;
    if (!onLens) {
      // it starts from where it is seen, because a docked object is shown away from its place on the table
      const spot = object.liftToWhereSeen();
      left = spot.x;
      top = spot.y;
      object.pickUp();
    }
    const {camera} = rostrum, pin = object.pin;
    this.moving = {object, tab: rostrum.tab, onLens, x, y, kx: x, ky: y, keys, left, top, camX: camera.x, camY: camera.y, last: null, pinX: pin ? pin.x : 0, pinY: pin ? pin.y : 0, memory, frame: 0, drift: 0, driftAt: performance.now()};
    object.setLifted(true);
    rostrum.collect();
    document.documentElement.classList.add('rostrum-carrying');
    getSelection().removeAllRanges();
    camera.stop();
    this.moving.drift = requestAnimationFrame(now => this.drift(now));
  }

  drift(now) {
    const m = this.moving;
    if (!m) return;
    const step = DRIFT_SPEED * Math.max(0, Math.min(LATE_FRAMES_MOST, (now - m.driftAt) / FRAME_MS));
    m.driftAt = now;
    m.drift = requestAnimationFrame(at => this.drift(at));
    if (m.onLens || !m.last) return;
    const pull = (v, size) => (v < EDGE ? -(EDGE - v) / EDGE : v > size - EDGE ? (v - size + EDGE) / EDGE : 0);
    const vx = pull(m.last.clientX, innerWidth), vy = pull(m.last.clientY, innerHeight);
    if (!vx && !vy) return;
    const {camera} = this.rostrum;
    camera.jump(camera.x + vx * step, camera.y + vy * step);
    camera.apply();
    this.followMove(m.last);
  }

  followMove(e) {
    const m = this.moving, {rostrum} = this, {camera} = rostrum;
    if (m.onLens) {
      m.object.setPin(m.pinX + e.clientX - m.x, m.pinY + e.clientY - m.y);
      rostrum.holdFrame();
      return;
    }
    m.object.standAt(m.left + (e.clientX - m.x) * camera.scale + (camera.x - m.camX), m.top + (e.clientY - m.y) * camera.scale + (camera.y - m.camY));
    if (!m.frame) {
      m.frame = requestAnimationFrame(() => {
        m.frame = 0;
        rostrum.emitters.moved(m.object);
      });
    }
  }

  /* one press of an arrow moves the point the object is carried by, by (dx, dy) of the frame, at the edge the camera follows and the object keeps its place in the frame */
  stepBy(dx, dy) {
    const s = this.sizing, m = this.moving;
    if (s) {
      s.kx += dx;
      s.ky += dy;
      this.followSize({clientX: s.kx, clientY: s.ky});
      return;
    }
    const x = m.kx + dx, y = m.ky + dy;
    const keepX = Math.max(EDGE, Math.min(innerWidth - EDGE, x)), keepY = Math.max(EDGE, Math.min(innerHeight - EDGE, y));
    if (!m.onLens && (keepX !== x || keepY !== y)) {
      const {camera} = this.rostrum;
      camera.jump(camera.x + (x - keepX) * camera.scale, camera.y + (y - keepY) * camera.scale);
      camera.apply();
    }
    m.kx = keepX;
    m.ky = keepY;
    this.followMove({clientX: m.kx, clientY: m.ky});
  }

  endMove(cancelled) {
    const m = this.moving, {rostrum} = this;
    cancelAnimationFrame(m.drift);
    cancelAnimationFrame(m.frame);
    this.moving = null;
    m.object.setLifted(false);
    document.documentElement.classList.remove('rostrum-carrying');
    if (cancelled) m.object.restore(m.memory);
    rostrum.arrangement(m.tab).save();
    rostrum.collect();
    rostrum.camera.apply();
    if (!cancelled) rostrum.emit('arranged', {tab: m.tab, object: m.object.key});
  }

  finish(cancelled) {
    if (this.moving) this.endMove(cancelled);
    else this.endSize(cancelled);
  }

  /* the tab is changing, so whatever is being carried goes back */
  cancel() {
    if (this.active) this.finish(true);
  }

  startSize(object, x, y, keys = false) {
    if (keys) ({x, y} = middleOf(object.el));
    const {rostrum} = this, memory = object.memory();
    object.raise();
    const at = object.world;
    // what is held to the lens stands in the frame at the scale of the frame, so one pointer pixel is one object pixel
    this.sizing = {object, tab: rostrum.tab, x, y, kx: x, ky: y, keys, w: at.w, h: at.h, k: object.pin ? 1 : rostrum.camera.scale, memory, frame: 0};
    document.documentElement.classList.add('rostrum-sizing');
    getSelection().removeAllRanges();
    this.readout(object);
  }

  followSize(e) {
    const s = this.sizing, size = s.object.size || {}, dx = e.clientX - s.x, dy = e.clientY - s.y;
    s.object.writeSize(
      size.w || Math.abs(dx) > SIZE_TOUCHED ? s.w + dx * s.k : undefined,
      size.h || Math.abs(dy) > SIZE_TOUCHED ? s.h + dy * s.k : undefined,
    );
    if (!s.frame) {
      s.frame = requestAnimationFrame(() => {
        s.frame = 0;
        this.rostrum.collect();
        this.readout(s.object);
      });
    }
  }

  endSize(cancelled) {
    const s = this.sizing, {rostrum} = this;
    this.sizing = null;
    cancelAnimationFrame(s.frame);
    document.documentElement.classList.remove('rostrum-sizing');
    if (cancelled) s.object.restore(s.memory);
    rostrum.arrangement(s.tab).save();
    this.readout(null);
    rostrum.collect();
    if (!cancelled) rostrum.emit('arranged', {tab: s.tab, object: s.object.key});
    // a chart draws to the width it finds, so it has to draw again at the new width
    rostrum.redraw(s.tab);
  }

  readout(object) {
    let box = document.getElementById('rostrumReadout');
    if (!object) {
      if (box) {
        this.rostrum.focus.close(box);
        box.remove();
      }
      return;
    }
    if (!box) {
      box = document.createElement('div');
      box.id = 'rostrumReadout';
      box.setAttribute('aria-hidden', 'true');
      document.body.append(box);
      this.rostrum.focus.open(box);
    }
    const r = object.el.getBoundingClientRect(), at = object.world;
    box.textContent = `${Math.round(at.w)} × ${Math.round(at.h)}  ${Math.round(object.zoom * 100)}%`;
    box.style.left = `${Math.max(8, Math.min(innerWidth - 170, r.right - 150))}px`;
    box.style.top = `${Math.max(8, Math.min(innerHeight - 30, r.bottom + 8))}px`;
    this.rostrum.focus.run();
  }
}
