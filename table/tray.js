/* The menu of an object
   Its button shows at the top of the right rim when the pointer gets there, the drawer opens on a click and stays until closed
   Both live in the body, so a zoomed object does not scale them and a loader that rewrites the object does not remove them */
import {esc, reducedMotion, targetOf} from '../lib/util.js';

const CONTROLS = 'button,a,input,select,textarea,label,summary';

const LINGER_MS = 320;
const IDLE_FRAMES = 30;

export class Tray {
  /** @param {import('../index.js').Rostrum} rostrum */
  constructor(rostrum) {
    this.rostrum = rostrum;
    this.notch = document.createElement('button');
    this.notch.id = 'rostrumNotch';
    this.notch.type = 'button';
    this.notch.setAttribute('aria-label', rostrum.strings.objectMenu);
    this.drawer = document.createElement('div');
    this.drawer.id = 'rostrumTray';
    this.drawer.dataset.rostrumPopup = '';
    this.drawer.hidden = true;
    this.drawer.innerHTML = '<div class="rostrum-tray-body"></div>';
    document.body.append(this.notch, this.drawer);
    this.open = null;
    this.under = null;
    // what had focus when the menu was opened from the keyboard gets it back when the menu closes
    this.opener = null;
    this.frame = 0;
    this.idle = 0;
    this.leaveTimer = 0;
    this.listen();
  }

  stop() {
    clearTimeout(this.leaveTimer);
    if (this.frame) cancelAnimationFrame(this.frame);
    this.notch.remove();
    this.drawer.remove();
  }

  listen() {
    this.notch.addEventListener('click', e => {
      if (!this.under) return;
      if (this.open === this.under) this.close();
      else {
        this.show(this.under);
        if (e.detail === 0) this.enter(this.notch);
      }
    });
    this.drawer.addEventListener('click', e => this.act(e));
    // the arrows walk the rows of the menu, the camera stands
    this.drawer.addEventListener('keydown', e => {
      const items = [...this.drawer.querySelectorAll('button')], at = items.indexOf(/** @type {HTMLButtonElement} */ (document.activeElement));
      const next = {ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: items.length - 1}[e.key];
      if (next === undefined || !items.length) return;
      e.preventDefault();
      items[(next + items.length) % items.length].focus();
    });
    this.rostrum.listen(window, 'pointermove', e => {
      if (!this.rostrum.carry.active && !this.rostrum.input.handBusy && !e.buttons) this.track(e);
    });
    this.rostrum.listen(window, 'pointerdown', e => {
      if (this.open && !(targetOf(e).closest && targetOf(e).closest('#rostrumTray,#rostrumNotch'))) this.closeAll();
    }, true);
    // a finger cannot hover over the place of the button, so a tap on an object brings its button
    this.rostrum.listen(window, 'click', e => {
      if (/** @type {PointerEvent} */ (e).pointerType !== 'touch' || this.open) return;
      const t = targetOf(e);
      if (!t.closest || t.closest(`#rostrumNotch,#rostrumTray,${CONTROLS}`)) return;
      const el = t.closest('.rostrum-on-table');
      if (el && this.rostrum.frame.contains(el) && this.rostrum.keyOf(el)) {
        this.under = this.rostrum.objectOf(el);
        this.notch.classList.add('rostrum-shown');
        this.run();
      } else this.forget();
    });
    this.rostrum.listen(window, 'keydown', e => {
      if (e.key === 'Escape' && this.open) this.closeAll();
      // the keyboard asks for the menu of the object the focus is in
      if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
        const inside = document.activeElement && document.activeElement.closest('.rostrum-on-table');
        if (inside && this.rostrum.frame.contains(inside) && this.rostrum.keyOf(inside)) {
          e.preventDefault();
          const opener = document.activeElement;
          this.show(this.rostrum.objectOf(inside));
          this.enter(opener);
        }
      }
    });
  }

  placeOf(el) {
    const r = el.getBoundingClientRect();
    // an object that went up under the plate of the tab has its button below the plate
    return {left: Math.round(Math.min(r.right, innerWidth - this.notch.offsetWidth)), top: Math.round(Math.max(r.top + 10, Math.min(this.rostrum.headroom(el), r.bottom - 54)))};
  }

  tick() {
    this.frame = 0;
    if (this.open && (!this.open.el.isConnected || !this.open.el.offsetWidth)) this.close();
    if (this.under && (!this.under.el.isConnected || !this.under.el.offsetWidth)) {
      this.forget();
    }
    if (this.under) {
      const {left, top} = this.placeOf(this.under.el), place = `${left}px ${top}px`;
      if (this.notch.dataset.place !== place) {
        this.idle = 0;
        this.notch.dataset.place = place;
        this.notch.style.left = `${left}px`;
        this.notch.style.top = `${top}px`;
        this.rostrum.focus.run();
      }
    }
    if (this.open) {
      const r = this.open.el.getBoundingClientRect(), w = this.drawer.offsetWidth, h = this.drawer.offsetHeight, out = r.right + 14 + w <= innerWidth - 8;
      const left = Math.round(out ? r.right + 14 : Math.max(8, r.right - w - 14)), top = Math.round(Math.max(8, Math.min(innerHeight - h - 8, r.top))), place = `${left}px ${top}px`;
      if (this.drawer.dataset.place !== place) {
        this.idle = 0;
        this.drawer.dataset.place = place;
        this.drawer.style.left = `${left}px`;
        this.drawer.style.top = `${top}px`;
        this.rostrum.focus.run();
      }
    }
    // after a while with no change stop asking for frames until run() is called again
    if ((this.under || this.open) && ++this.idle < IDLE_FRAMES) this.frame = requestAnimationFrame(() => this.tick());
  }

  run() {
    this.idle = 0;
    if (!this.frame && (this.under || this.open)) this.frame = requestAnimationFrame(() => this.tick());
  }

  /* the place of the menu lies across the top of the right rim, a little inside the object and a little outside it
     a neighbour lying over this edge does not hide the menu: the button stands over it, where the menu of the object below belongs */
  placeUnder(e) {
    if (targetOf(e).closest(`${CONTROLS},#rostrumTabMap`)) return null;
    for (const el of this.objectsAt(e.clientX - 14, e.clientY)) {
      if (!this.rostrum.frame.contains(el) || !this.rostrum.keyOf(el)) continue;
      const {left, top} = this.placeOf(el);
      if (e.clientX >= left - 14 && e.clientX <= left + 14 && e.clientY >= top - 6 && e.clientY <= top + 50) return el;
    }
    return null;
  }

  /* the objects at a point from the top one down, a map or a band waiting unseen over the table does not hide them and what came up over the table does */
  objectsAt(x, y) {
    const over = `dialog,${this.rostrum.popups.selector}`, found = [];
    for (const hit of document.elementsFromPoint(x, y)) {
      if (hit.closest(over)) break;
      const el = hit.closest('.rostrum-on-table');
      if (el && !found.includes(el)) found.push(el);
    }
    return found;
  }

  track(e) {
    const t = targetOf(e);
    if (!t.closest) return;
    const onMenu = t.closest('#rostrumNotch,#rostrumTray'), el = onMenu ? null : this.placeUnder(e);
    if (onMenu || el) {
      clearTimeout(this.leaveTimer);
      this.leaveTimer = 0;
      if (el && (!this.under || el !== this.under.el)) {
        this.under = this.rostrum.objectOf(el);
        this.notch.classList.add('rostrum-shown');
        this.run();
      }
      return;
    }
    // an open drawer was asked for and stays, the button stays with it
    if (this.under && this.under !== this.open && !this.leaveTimer) {
      this.leaveTimer = setTimeout(() => {
        this.leaveTimer = 0;
        if (this.open) this.under = this.open;
        else this.forget();
      }, LINGER_MS);
    }
  }

  render() {
    const object = this.open, {rostrum} = this, {strings} = rostrum, key = object.key, pinned = !!object.pin, at = object.world, z = object.zoom;
    const size = `${Math.round(at.w)} × ${Math.round(at.h)}`, body = this.drawer.firstElementChild, reading = /** @type {HTMLElement | null} */ (body.querySelector('.rostrum-tray-size'));
    const resettable = !!(object.size || object.spot || pinned || object.arrangement.loose[key]);
    // giving a scale or a size here makes the object resettable, so the rows are rebuilt to add the reset row
    if (reading && reading.dataset.key === key && !!body.querySelector('[data-act="reset"]') === resettable) {
      if (reading.textContent !== size) reading.textContent = size;
      this.run();
      const reset = body.querySelector('[data-act="scale-reset"]');
      reset.textContent = `${Math.round(z * 100)}%`;
      reset.setAttribute('aria-label', `${Math.round(z * 100)}% · ${strings.scaleReset}`);
      return;
    }
    const row = (act, label, pressed) => `<button type="button" data-act="${act}"${pressed === undefined ? '' : ` aria-pressed="${pressed}"`}>${esc(label)}</button>`;
    const {workbench} = rostrum, title = object.title, focused = this.focusedAct();
    body.innerHTML = `<div class="rostrum-tray-head">${title ? `<b>${esc(title)}</b>` : ''}<span class="rostrum-tray-size" data-key="${esc(key)}">${size}</span></div>` +
      row('move', strings.move) + row('size', strings.resize) +
      row('pin', pinned ? strings.unpin : strings.pin, pinned) +
      (rostrum.isDock(object.el) && !pinned && !object.spot ? row('along', object.goesAlong ? strings.dockOff : strings.dockOn, object.goesAlong) : '') +
      `<div class="rostrum-tray-scale"><span>${esc(strings.scale)}</span><button type="button" data-act="smaller" aria-label="${esc(strings.smaller)}">−</button><button type="button" data-act="scale-reset" aria-label="${Math.round(z * 100)}% · ${esc(strings.scaleReset)}">${Math.round(z * 100)}%</button><button type="button" data-act="larger" aria-label="${esc(strings.larger)}">+</button></div>` +
      (workbench ? row('bench', workbench.holds(object) ? strings.fromBench : strings.toBench) : '') +
      rostrum.options.objectActions.filter(item => !item.when || item.when(object)).map(item => row(`custom:${item.id}`, item.label)).join('') +
      (resettable ? row('reset', strings.resetObject) : '');
    this.refocus(focused);
  }

  /* the action of the menu row that has focus, so focus can return to it after the rows are built again */
  focusedAct() {
    const el = /** @type {HTMLElement | null} */ (document.activeElement);
    return el && this.drawer.contains(el) ? el.dataset.act || null : null;
  }

  refocus(act) {
    if (!act) return;
    const again = /** @type {HTMLElement | null} */ (this.drawer.querySelector(`[data-act="${CSS.escape(act)}"]`));
    (again || /** @type {HTMLElement | null} */ (this.drawer.querySelector('button')))?.focus({preventScroll: true});
  }

  /* rows whose words changed are built again, focus stays on the same row */
  rebuild() {
    const act = this.focusedAct();
    this.drawer.firstElementChild.innerHTML = '';
    this.render();
    this.refocus(act);
  }

  /* a menu opened from the keyboard puts focus on its first row and returns it to where the menu was opened from */
  enter(opener) {
    this.opener = opener;
    /** @type {HTMLElement | null} */ (this.drawer.querySelector('button'))?.focus({preventScroll: true});
  }

  refresh(object) {
    if (this.open === object) this.render();
  }

  show(object) {
    this.rostrum.adopt(this.rostrum.tabOf(object.el));
    if (this.open) this.open.setMenuOpen(false);
    this.open = object;
    this.under = object;
    object.setMenuOpen(true);
    this.notch.classList.add('rostrum-shown');
    this.notch.setAttribute('aria-expanded', 'true');
    this.drawer.firstElementChild.innerHTML = '';
    this.drawer.dataset.place = '';
    this.drawer.hidden = false;
    this.render();
    this.rostrum.trace('tray', object.key);
    this.run();
  }

  close() {
    if (!this.open) return;
    const inside = this.drawer.contains(document.activeElement), opener = this.opener;
    this.opener = null;
    this.open.setMenuOpen(false);
    this.open = null;
    this.notch.setAttribute('aria-expanded', 'false');
    this.rostrum.focus.close(this.drawer);
    this.drawer.hidden = true;
    if (inside && opener && opener.isConnected) opener.focus({preventScroll: true});
  }

  forget() {
    clearTimeout(this.leaveTimer);
    this.leaveTimer = 0;
    this.under = null;
    this.notch.classList.remove('rostrum-shown');
  }

  closeAll() {
    this.close();
    this.forget();
  }

  act(e) {
    const button = targetOf(e).closest('button');
    if (!button || !this.open) return;
    const object = this.open, act = button.dataset.act, {rostrum} = this;
    if (act === 'smaller' || act === 'larger') {
      rostrum.carry.scale(object, object.zoom + (act === 'larger' ? 0.1 : -0.1));
      return;
    }
    if (act === 'scale-reset') {
      rostrum.carry.scale(object, 1);
      return;
    }
    if (act === 'pin') {
      object.togglePin();
      if (!reducedMotion()) object.el.animate([{filter: 'brightness(1.9)'}, {filter: 'brightness(1)'}], {duration: 520, easing: 'ease-out'});
      // the words of the row change under the same object, so the rows are built again
      this.rebuild();
      return;
    }
    if (act === 'along') {
      object.toggleAlong();
      this.rebuild();
      return;
    }
    this.closeAll();
    // a row pressed from the keyboard carries the object with the arrows
    const keys = e.detail === 0;
    if (act === 'move') rostrum.carry.startMove(object, e.clientX, e.clientY, keys);
    else if (act === 'size') rostrum.carry.startSize(object, e.clientX, e.clientY, keys);
    else if (act === 'bench') rostrum.workbench.toggle(object);
    else if (act === 'reset') object.reset();
    else if (act.startsWith('custom:')) {
      rostrum.options.objectActions.find(item => `custom:${item.id}` === act).run(object);
    }
  }
}
