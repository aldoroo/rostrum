/* What comes up over the table, the menus of the engine, popups named in the options and tips
   Their words get written out and focus is pulled to them
   A tip stands beside what it is about (data-rostrum-about), by default what lies under the pointer */
import {MENU_SHAPE, TIP_SHAPE} from './focus.js';
import {clamp, reducedMotion, targetOf} from '../lib/util.js';

const BESIDE_GAP = 14;
// a popup that appears its own way (data-rostrum-appear) comes up in this time, its field of focus with it
const APPEAR_MS = 170;
const FRAME_MARGIN = 8;
// what lies under the pointer when nothing more is known
const POINTER_REACH = 10;
// a popup that comes up this soon after a press was opened by it
const OPENED_BY_PRESS_MS = 800;
// what a press stands for: the control it fell on, its words may be written anew while the menu is open
const PRESSABLE = 'button,[role="button"],a,label,summary,select,input,[tabindex]';

/* a tip that says no more than the words the element shows is no tip, unless those words are cut at its edge */
function saysOnlyItsWords(tip, el) {
  const words = text => String(text || '').replace(/\s+/g, ' ').trim().toLowerCase();
  const said = words(tip), shown = words(el.innerText);
  if (!said || !shown.includes(said)) return false;
  for (const part of [el, ...el.querySelectorAll('*')]) if (part.scrollWidth > part.clientWidth + 1 && getComputedStyle(part).textOverflow === 'ellipsis') return false;
  return true;
}

/* Picks where a tip stands, the side in use stays while it fits, then right, left, below and above are tried
   When none fits the tip goes to the edge of the frame further from the pointer */
export function besideBox(about, tip, pointer, frame, lastSide = '') {
  const x = clamp(pointer.x - tip.w / 2, frame.left, frame.right - tip.w), y = clamp(pointer.y - tip.h / 2, frame.top, frame.bottom - tip.h);
  // a tip above or below its element is moved into the frame, so a row over the frame (a page header) has it right under itself
  const places = {
    right: {left: about.right + BESIDE_GAP, top: y},
    left: {left: about.left - BESIDE_GAP - tip.w, top: y},
    below: {left: x, top: Math.max(about.bottom + BESIDE_GAP, frame.top)},
    above: {left: x, top: Math.min(about.top - BESIDE_GAP - tip.h, frame.bottom - tip.h)},
  };
  const fits = ({left, top}) => left >= frame.left && left + tip.w <= frame.right && top >= frame.top && top + tip.h <= frame.bottom;
  for (const side of [lastSide, 'right', 'left', 'below', 'above']) if (side && fits(places[side])) return {side, ...places[side]};
  return {side: '', left: pointer.x > (frame.left + frame.right) / 2 ? frame.left : frame.right - tip.w, top: y};
}

export class Popups {
  /** @param {import('../index.js').Rostrum} rostrum @param {import('../draw/writing.js').Writing} writing */
  constructor(rostrum, writing) {
    this.rostrum = rostrum;
    this.writing = writing;
    this.selectors = rostrum.options.fx;
    this.seen = new WeakMap();
    this.pointer = {x: 0, y: 0, target: null};
    this.tipFrom = null;
    /** @type {Element | null} what the tip of a title stands on */
    this.tipOf = null;
    this.tipSays = null;
    this.tipAbout = null;
    this.side = '';
    /** @type {WeakMap<Element, Element | null>} what opened a popup of a site, kept while it is open */
    this.openers = new WeakMap();
    /** @type {WeakMap<Element, {role: string, said: string}>} the words of a title the engine left on an element for a screen reader */
    this.named = new WeakMap();
    /** @type {{el: Element, at: number} | null} */
    this.pressed = null;
    /** @type {{el: Element, text: string, only: boolean} | null} */
    this.plain = null;
    const press = el => {
      if (el && el.closest) this.pressed = {el: el.closest(PRESSABLE) || el, at: performance.now()};
    };
    rostrum.listen(window, 'pointerdown', e => press(targetOf(e)), true);
    rostrum.listen(window, 'keydown', e => {
      if (['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(e.key)) press(document.activeElement);
    }, true);
    const {popups, tipClass} = this.selectors;
    // the blur around an overlay stands with it
    this.selector = `.rostrum-focus-inside,[data-rostrum-popup],.${tipClass}${popups ? `,${popups}` : ''}`;
    this.watch();
    this.pointTips();
  }

  stop() {
    this.watcher.disconnect();
    cancelAnimationFrame(this.frame);
    this.tip.remove();
    this.rostrum.frame.querySelectorAll('svg [data-tip]').forEach(shape => {
      const title = document.createElementNS('http://www.w3.org/2000/svg', 'title');
      title.textContent = shape.dataset.tip;
      shape.prepend(title);
      delete shape.dataset.tip;
      this.unname(shape);
    });
    // the titles the table took off elements of the page go back
    document.querySelectorAll('[data-tip]').forEach(el => {
      if (!(el instanceof HTMLElement)) return;
      el.setAttribute('title', el.dataset.tip);
      delete el.dataset.tip;
      this.unname(el);
    });
    this.rostrum.plane.querySelectorAll('.rostrum-tip-source').forEach(source => source.classList.remove('rostrum-tip-source'));
  }

  /* what a title said stays with the element for a screen reader, words the page gave it itself are left alone */
  name(el, role, said) {
    if (el.hasAttribute(role)) return;
    el.setAttribute(role, said);
    this.named.set(el, {role, said});
  }

  unname(el) {
    const ours = this.named.get(el);
    this.named.delete(el);
    if (ours && el.getAttribute(ours.role) === ours.said) el.removeAttribute(ours.role);
  }

  /* the title goes from the element to the tip, an empty one takes the tip away */
  takeTitle(el) {
    const said = el.getAttribute('title');
    el.removeAttribute('title');
    this.unname(el);
    if (!said) {
      delete el.dataset.tip;
      return;
    }
    el.dataset.tip = said;
    // its name when it has no words, a description otherwise
    this.name(el, el.textContent.trim() ? 'aria-description' : 'aria-label', said);
  }

  /* the control of the last press when it was just now, a popup that comes up then was opened by it */
  pressedNow() {
    return this.pressed && performance.now() - this.pressed.at < OPENED_BY_PRESS_MS ? this.pressed.el : null;
  }

  underPointer() {
    const {x, y} = this.pointer;
    return {left: x - POINTER_REACH, right: x + POINTER_REACH, top: y - POINTER_REACH, bottom: y + POINTER_REACH};
  }

  /* the box a site's tip is about, read every time because the camera moves it */
  aboutOf(host) {
    const said = host.dataset.rostrumAbout, parts = (said || '').split(' ').map(Number);
    if (!said || !host.parentElement) return this.underPointer();
    if (parts.length !== 4 || parts.some(Number.isNaN)) {
      this.rostrum.warnOnce(`about:${said}`, 'popups', new Error(`data-rostrum-about="${said}" is not four numbers, the tip stands by the pointer`));
      return this.underPointer();
    }
    const box = host.parentElement.getBoundingClientRect(), left = box.left + box.width * parts[0], top = box.top + box.height * parts[1];
    return {left, top, right: left + box.width * parts[2], bottom: top + box.height * parts[3]};
  }

  place() {
    const {tip, tipAbout} = this, {options, camera, dockTop} = this.rostrum;
    const frame = {left: FRAME_MARGIN, right: innerWidth - FRAME_MARGIN, top: Math.min(camera.top, dockTop), bottom: innerHeight - options.bottom};
    const at = besideBox(tipAbout(), {w: tip.offsetWidth, h: tip.offsetHeight}, this.pointer, frame, this.side), left = `${Math.round(at.left)}px`, top = `${Math.round(at.top)}px`;
    this.side = at.side;
    if (tip.style.left !== left) tip.style.left = left;
    if (tip.style.top !== top) tip.style.top = top;
  }

  follow() {
    if (this.tip.style.display !== 'none') this.place();
  }

  hideTip() {
    this.tipFrom = null;
    this.tipOf = null;
    this.tipSays = null;
    if (this.tip.style.display !== 'none') this.tip.style.display = 'none';
  }

  mirror(host) {
    host.classList.add('rostrum-tip-source');
    if (!host.offsetWidth) {
      if (this.tipFrom === host) this.hideTip();
      return;
    }
    const {tip} = this;
    if (this.tipFrom !== host) this.side = '';
    this.tipFrom = host;
    this.tipAbout = () => this.aboutOf(host);
    // compares with the markup taken from the site, because a tip being written carries marks of its own
    const says = host.innerHTML;
    if (this.tipSays !== says) {
      this.tipSays = says;
      // the nodes of the site are copied as they are, with no HTML parsed again, and the copy does not repeat their ids
      tip.replaceChildren(...[...host.childNodes].map(node => node.cloneNode(true)));
      tip.querySelectorAll('[id]').forEach(node => node.removeAttribute('id'));
    }
    tip.style.display = 'block';
    this.place();
    // runs in this frame, waiting for the watcher would paint the tip once with all its words
    this.show(tip);
  }

  show(host) {
    const {listPopups, longPopups, focusPopups, tipClass} = this.selectors, ours = host.matches('[data-rostrum-popup]');
    const isTip = host.matches(`.${tipClass}`);
    if (isTip && host !== this.tip) {
      this.mirror(host);
      return;
    }
    const focuses = ours || isTip || (!!focusPopups && host.matches(focusPopups));
    // a popup that folds back is gone for the focus already, the field of a dropdown folds back with its frame
    if (!(host.offsetWidth > 0 && host.offsetHeight > 0) || host.hasAttribute('data-rostrum-closing')) {
      this.seen.delete(host);
      this.openers.delete(host);
      if (focuses) this.rostrum.focus.close(host, host.hasAttribute('data-rostrum-closing'));
      return;
    }
    const now = host.textContent, before = this.seen.get(host), long = !!longPopups && host.matches(longPopups), appear = host.dataset.rostrumAppear || '';
    // with appearing turned off in the settings a popup stands there at once, with no motion and no words written out
    const calm = !this.rostrum.appearOn || reducedMotion();
    const span = calm ? 0 : appear ? APPEAR_MS : Math.max(140, Math.min(long ? 760 : 420, now.length * (long ? 0.6 : 3.4)));
    // what a tip is about stays sharp, a note a site shows on its own is about what the pointer stands on
    // a menu names what must stay readable while it is open with data-rostrum-sharp
    // a menu that came up right after a press keeps sharp what was pressed, wherever the pointer goes then,
    // so the button of a dropdown under it stays readable and lit, a list laid over its button covers it anyway
    const kept = host.dataset.rostrumSharp && host.parentElement && host.parentElement.querySelector(host.dataset.rostrumSharp);
    if (!this.openers.has(host)) this.openers.set(host, this.pressedNow());
    const opener = focuses ? this.openers.get(host) : null;
    const sharp = kept ? () => kept.getBoundingClientRect() : isTip ? () => this.tipAbout() : opener ? () => opener.getBoundingClientRect()
      : !ours && focuses && this.pointer.target ? () => this.pointer.target.getBoundingClientRect() : null;
    // the blur and the words share one duration
    if (focuses) this.rostrum.focus.open(host, span, sharp, isTip ? TIP_SHAPE : ours ? MENU_SHAPE : undefined);
    this.rostrum.focus.run();
    if (before === now) return;
    this.seen.set(host, now);
    /* rise: the popup comes up a few pixels and out of the clear at once, its words are not written one by one (a calendar has many)
       own: the popup draws its own appearing (a select unfolds its rows) */
    if (calm || appear) {
      if (!calm && appear === 'rise' && before === undefined && host.animate) {
        host.animate([{opacity: 0, translate: '0 -6px'}, {opacity: 1, translate: '0 0'}], {duration: APPEAR_MS, easing: 'cubic-bezier(.2,.8,.2,1)'});
      }
      return;
    }
    // a list of options is written when it opens, typing in its search box must not rewrite it every time
    const list = ours || (!!listPopups && host.matches(listPopups));
    if (before !== undefined && list) return;
    this.writing.write(host, span);
    if (before === undefined && host.animate && !reducedMotion() && !focuses) {
      host.animate([{clipPath: 'inset(0 0 100% 0)'}, {clipPath: 'inset(0 0 0 0)'}], {duration: long ? 260 : 130, easing: 'cubic-bezier(.2,.8,.2,1)'});
    }
  }

  watch() {
    const selector = this.selector.replace('.rostrum-focus-inside,', '');
    let queue = new Set();
    this.frame = 0;
    this.watcher = new MutationObserver(records => {
      // what a title tip stood on left the page or was hidden under a pointer that did not move
      if (this.tipOf && (!this.tipOf.isConnected || !this.tipOf.getClientRects().length)) this.hideTip();
      for (const record of records) {
        /** @type {any} */
        const el = record.target.nodeType === 1 ? record.target : record.target.parentElement;
        const host = el && el.closest(selector);
        if (host) queue.add(host);
        // the opener of a popup is known when the page shows it, the frame that draws it may come late
        if (host && !this.openers.has(host) && !host.hidden) this.openers.set(host, this.pressedNow());
        // a tip can leave together with what it stood on
        if (record.removedNodes.length) {
          if (this.tipFrom && !this.tipFrom.isConnected) this.hideTip();
          this.rostrum.focus.run();
        }
        for (const added of record.addedNodes) {
          /** @type {any} */
          const node = added;
          if (node.nodeType !== 1) continue;
          if (node.matches(selector)) queue.add(node);
          else node.querySelectorAll(selector).forEach(found => queue.add(found));
        }
      }
      if (queue.size && !this.frame) {
        this.frame = requestAnimationFrame(() => {
          this.frame = 0;
          const hosts = [...queue];
          queue = new Set();
          hosts.forEach(host => this.show(host));
        });
      }
    });
    this.watcher.observe(document.body, {childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'open', 'style', 'data-rostrum-closing']});
  }

  /* the title of an SVG chart point shows as a tip of the engine, moving it to data-tip keeps the native tooltip away */
  pointTips() {
    const tip = document.createElement('div');
    this.tip = tip;
    tip.id = 'rostrumPointTip';
    tip.className = this.selectors.tipClass;
    tip.style.display = 'none';
    document.body.append(tip);
    this.rostrum.listen(window, 'mousemove', e => {
      const t = targetOf(e), shape = t.ownerSVGElement && (this.rostrum.frame.contains(t) || this.rostrum.maps.table.contains(t)) ? t : null;
      // a title of any element of the page is said the way of the table too, the browser would show it in a box of its own
      const named = !shape && t.closest && !tip.contains(t) ? t.closest('[title],[data-tip]') : null, about = shape || named;
      this.pointer = {x: e.clientX, y: e.clientY, target: t.getBoundingClientRect ? t : null};
      // the handler of the site has already positioned its tip, the mirror follows
      if (this.tipFrom) {
        this.place();
        return;
      }
      const title = shape && shape.querySelector(':scope>title');
      if (title) {
        shape.dataset.tip = title.textContent;
        this.unname(shape);
        this.name(shape, 'aria-label', title.textContent);
        title.remove();
      }
      if (named && named.hasAttribute('title')) this.takeTitle(named);
      const text = about && !e.buttons ? about.dataset.tip : '';
      // the words under a resting pointer are read once
      if (text && !shape && (!this.plain || this.plain.el !== about || this.plain.text !== text)) this.plain = {el: about, text, only: saysOnlyItsWords(text, about)};
      if (!text || (!shape && this.plain.only)) {
        this.hideTip();
        return;
      }
      // written only when the text changes, the same text on every mouse move would restart the writing and it would never finish
      if (tip.textContent !== text) tip.textContent = text;
      // a title of several lines keeps its lines
      tip.style.whiteSpace = text.includes('\n') ? 'pre-line' : '';
      tip.style.display = 'block';
      this.tipOf = about;
      this.tipAbout = () => about.getBoundingClientRect();
      this.place();
    });
    // Escape hides the tip of a point, as it does any tip of the browser
    this.rostrum.listen(window, 'keydown', e => {
      if (e.key === 'Escape' && !this.tipFrom && tip.style.display !== 'none') this.hideTip();
    });
  }
}
