/* What shows where the camera is, the map of the whole table, the projection of the open tab and the carriage on the rail */
import {loosen} from '../table/object.js';
import {ZONE_GAP} from '../table/table.js';
import {esc, isTyping, targetOf} from '../lib/util.js';

const TAB_MAP_WIDTH = 300;
const MAP_SCALE = 10;
// outlines of the tab come at once, the real copy comes when the pointer stays this long
const HOVER_MS = 120;
const CLEAR_MS = 220;
const LEAVE_MS = 260;
// the left edge of the frame brings the map of the tab whatever lies there
const EDGE = 16;
// past this many elements a real copy of the tab costs a visible pause, the projection shows outlines
const COPY_MOST = 4000;

export class Maps {
  /** @param {import('../index.js').Rostrum} rostrum */
  constructor(rostrum) {
    this.rostrum = rostrum;
    this.cells = '';
    this.scale = 1;
    this.origin = {x: 0, y: 0};
    this.items = [];
    this.built = 0;
    this.host = document.createElement('div');
    this.host.id = 'rostrumTabMap';
    this.host.setAttribute('aria-hidden', 'true');
    document.body.append(this.host);
    this.ownTable = !rostrum.options.tableMap;
    this.table = rostrum.options.tableMap || document.body.appendChild(document.createElement('div'));
    this.table.classList.add('rostrum-table-map');
    if (rostrum.options.rail) {
      this.mark = document.createElement('i');
      this.mark.id = 'rostrumRailMark';
      this.mark.setAttribute('aria-hidden', 'true');
      rostrum.options.rail.append(this.mark);
    }
    this.listen();
    this.applyShown();
    rostrum.listen(this.table, 'pointerenter', () => {
      this.tableSeen = true;
      this.renderReadout(rostrum.scene.view());
    });
    rostrum.listen(this.table, 'pointerleave', () => {
      this.tableSeen = false;
    });
  }

  get tableShown() {
    return this.rostrum.store.get('rostrumTableMap', true);
  }

  set tableShown(on) {
    this.rostrum.store.set('rostrumTableMap', on);
    this.applyShown();
  }

  get tabShown() {
    return this.rostrum.store.get('rostrumTabMap', true);
  }

  set tabShown(on) {
    this.rostrum.store.set('rostrumTabMap', on);
    this.applyShown();
  }

  applyShown() {
    const root = document.documentElement;
    root.toggleAttribute('data-rostrum-no-table-map', !this.tableShown);
    root.toggleAttribute('data-rostrum-no-tab-map', !this.tabShown);
  }

  stop() {
    clearTimeout(this.coming);
    clearTimeout(this.clearing);
    clearTimeout(this.leaving);
    delete document.documentElement.dataset.rostrumNoTableMap;
    delete document.documentElement.dataset.rostrumNoTabMap;
    this.host.remove();
    if (this.mark) this.mark.remove();
    this.table.classList.remove('rostrum-table-map');
    if (this.ownTable) this.table.remove();
    else this.table.replaceChildren();
  }

  /* the map of the table is its real geometry at a tenth of the scale, with every ground, every known object and what the camera sees */
  renderTable() {
    const {rostrum} = this, {options, scene} = rostrum;
    let svg = this.table.querySelector('svg');
    if (!svg) {
      this.table.innerHTML = `<svg preserveAspectRatio="xMidYMid meet"><g id="rostrumMapCells"></g><rect id="rostrumMapView"></rect></svg>` +
        '<div class="rostrum-cam-read"><span>X <b id="rostrumCamX"></b></span><span>Y <b id="rostrumCamY"></b></span><span>H <b id="rostrumCamH"></b></span></div>';
      svg = this.table.querySelector('svg');
      // listens to the press, a click would be lost when the map repaints between press and release
      this.table.querySelector('#rostrumMapCells').addEventListener('pointerdown', e => {
        const tab = e.button === 0 && e.target.closest('[data-tab]');
        if (tab) {
          rostrum.trace('map', tab.dataset.tab);
          rostrum.navigate(tab.dataset.tab);
        }
      });
    }
    // cells grow with what lies on them, so the view box is worked out on every render
    const zones = [...rostrum.zones.values()], wide = Math.max(...zones.map(z => z.right)) + ZONE_GAP, tall = Math.max(...zones.map(z => z.bottom)) + ZONE_GAP, box = `-20 -20 ${wide / MAP_SCALE} ${tall / MAP_SCALE}`;
    if (svg.getAttribute('viewBox') !== box) svg.setAttribute('viewBox', box);
    const cells = options.tabs.map(tab => {
      const zone = rostrum.zoneOf(tab);
      const known = scene.emittersOf(tab).map(r => `<rect x="${r.x / MAP_SCALE}" y="${r.y / MAP_SCALE}" width="${r.w / MAP_SCALE}" height="${r.h / MAP_SCALE}"></rect>`).join('');
      return `<g data-tab="${esc(tab)}" class="rostrum-map-cell${tab === rostrum.tab ? ' rostrum-map-here' : ''}"><rect class="rostrum-map-strip" x="${zone.left / MAP_SCALE}" y="${zone.top / MAP_SCALE}" width="${(zone.right - zone.left - ZONE_GAP * 2) / MAP_SCALE}" height="${(zone.bottom - zone.top - ZONE_GAP * 2) / MAP_SCALE}"><title>${esc(options.titleOf(tab))}</title></rect>${known}</g>`;
    }).join('');
    if (this.cells !== cells) {
      this.cells = cells;
      this.table.querySelector('#rostrumMapCells').innerHTML = cells;
    }
  }

  renderReadout(cam) {
    this.renderCarriage();
    // a map nobody sees writes nothing, its figures and frame would be laid out and painted on every camera frame
    if (!this.tableSeen && !this.host.classList.contains('rostrum-shown')) return;
    const {rostrum} = this, $ = id => document.getElementById(id);
    const x = $('rostrumCamX');
    if (x) {
      x.textContent = String(Math.round(cam.x)).padStart(5, '0');
      $('rostrumCamY').textContent = String(Math.round(cam.y)).padStart(5, '0');
      $('rostrumCamH').textContent = String(Math.round(cam.h)).padStart(5, '0');
    }
    const {halfW, halfH} = rostrum.camera.viewBox(cam.h), width = halfW * 2, height = halfH * 2, view = $('rostrumMapView');
    if (view) {
      view.setAttribute('x', String((cam.x - width / 2) / MAP_SCALE));
      view.setAttribute('y', String((cam.y - height / 2) / MAP_SCALE));
      view.setAttribute('width', String(width / MAP_SCALE));
      view.setAttribute('height', String(height / MAP_SCALE));
    }
    const seen = $('rostrumTabView');
    if (seen) {
      const zone = rostrum.zoneOf(rostrum.tab);
      seen.style.cssText = `left:${(cam.x - zone.x - width / 2 - this.origin.x) * this.scale}px;top:${(cam.y - zone.y - height / 2 - this.origin.y) * this.scale}px;width:${width * this.scale}px;height:${height * this.scale}px`;
    }
  }

  /* the carriage on the rail travels with a flight and stands at the open tab otherwise, wherever the camera wandered */
  renderCarriage() {
    const {rostrum, mark} = this, {flight, tab} = rostrum;
    if (!mark) return;
    const rest = `${tab}|${innerWidth}|${rostrum.railRise}`;
    // standing at its tab the carriage does not move, and reading where it should stand would lay the page out
    if (!flight && this.railRest === rest) return;
    this.railRest = flight ? '' : rest;
    const a = rostrum.tabButton(flight ? flight.from : tab), b = rostrum.tabButton(flight ? flight.to : tab), f = flight ? rostrum.camera.share : 0;
    if (!a || !b) return;
    // on a rail of several rows the carriage stands under the row of its tab, the bottom of the rail is under the last row
    const low = rostrum.railRise ? Math.max(...[...rostrum.options.rail.querySelectorAll('button[data-tab]')].map(el => el.offsetTop)) : 0;
    const lift = el => (rostrum.railRise ? el.offsetTop - low : 0);
    const left = a.offsetLeft + (b.offsetLeft - a.offsetLeft) * f, top = lift(a) + (lift(b) - lift(a)) * f, w = a.offsetWidth + (b.offsetWidth - a.offsetWidth) * f;
    mark.style.transform = `translate(${left}px,${top}px) scaleX(${w / 100})`;
  }

  /* The projection of the open tab is a small copy of it, built only while shown
     It comes up at the free margin left of the frame or with M, a press there takes the camera to that place */
  refresh(items) {
    this.items = items;
    if (this.host.classList.contains('rostrum-shown') && !this.host.classList.contains('rostrum-held') && !this.rostrum.flight && performance.now() - this.built > 1000) this.build();
  }

  /* no element waits in the margin, so whatever lies there stays pressable */
  inMargin(e) {
    const {rostrum, host} = this, {options, camera, popups} = rostrum, t = targetOf(e);
    if (e.clientX > Math.max(EDGE, camera.left - 8) || !t.closest || e.clientY < host.getBoundingClientRect().top) return false;
    if (t.closest(`${options.handIgnore},${popups.selector},dialog`) || (options.rail && options.rail.contains(t))) return false;
    return e.clientX <= EDGE || !t.closest('.rostrum-on-table');
  }

  trackPointer(e) {
    const {rostrum, host} = this;
    if (e.pointerType === 'touch' || e.buttons || rostrum.carry.active || rostrum.input.handBusy) return;
    const shown = host.classList.contains('rostrum-shown'), r = shown ? host.getBoundingClientRect() : null;
    if (this.inMargin(e) || (r && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom)) this.showTabMap();
    // a pointer crossing over to the map on a straight line leaves the margin for a moment
    else if (shown && !this.held && !this.leaving) this.leaving = setTimeout(() => this.hideTabMap(), LEAVE_MS);
  }

  showTabMap() {
    const {host} = this;
    clearTimeout(this.clearing);
    clearTimeout(this.leaving);
    this.leaving = 0;
    if (host.classList.contains('rostrum-shown') || getComputedStyle(host).display === 'none') return;
    if (!host.firstChild) this.build(true);
    host.classList.add('rostrum-shown');
    clearTimeout(this.coming);
    // a pointer on its way somewhere else does not pay for a copy of the tab
    if (this.outlinesOnly) this.coming = setTimeout(() => this.build(), HOVER_MS);
  }

  hideTabMap() {
    const {host} = this;
    clearTimeout(this.leaving);
    this.leaving = 0;
    clearTimeout(this.coming);
    host.classList.remove('rostrum-shown');
    clearTimeout(this.clearing);
    this.clearing = setTimeout(() => {
      host.replaceChildren();
      host.style.width = '';
      host.style.height = '';
    }, CLEAR_MS);
  }

  build(outlines = false) {
    const {rostrum} = this, section = rostrum.section;
    if (!section || !rostrum.reach) return;
    this.built = performance.now();
    this.outlinesOnly = outlines;
    const {reach} = rostrum, width = reach.x1 - reach.x0, height = Math.max(reach.y1 - reach.y0, section.offsetHeight, 400);
    const scale = Math.min(TAB_MAP_WIDTH / width, Math.max(1, innerHeight - 170) / height);
    this.scale = scale;
    this.origin = {x: reach.x0, y: reach.y0};
    const copy = document.createElement('div');
    copy.className = 'rostrum-tab-copy';
    copy.inert = true;
    copy.style.cssText = `width:${width}px;height:${height}px;transform:translate(${-reach.x0 * scale}px,${-reach.y0 * scale}px) scale(${scale})`;
    if (outlines || section.getElementsByTagName('*').length > COPY_MOST) {
      for (const item of this.items) {
        const at = rostrum.objectOf(item).world, box = document.createElement('div');
        box.className = 'rostrum-on-table';
        box.style.cssText = `left:${at.x}px;top:${at.y}px;width:${at.w}px;height:${at.h}px`;
        copy.append(box);
      }
    } else for (const child of section.children) copy.append(child.cloneNode(true));
    // a copy must not act as the original, so it loses ids, names (radio groups) and docked state
    copy.querySelectorAll('[id]').forEach(el => el.removeAttribute('id'));
    copy.querySelectorAll('[name]').forEach(el => el.removeAttribute('name'));
    copy.querySelectorAll('.rostrum-docked,.rostrum-pinned,.rostrum-lifted,.rostrum-menu-open').forEach(loosen);
    const to = copy.querySelectorAll('canvas');
    if (to.length) {
      const from = section.querySelectorAll('canvas'), ratio = scale * devicePixelRatio;
      to.forEach((canvas, i) => {
        const source = from[i];
        if (!source || !source.width || !source.height) return;
        const style = getComputedStyle(source);
        canvas.style.width = style.width;
        canvas.style.height = style.height;
        canvas.width = Math.min(source.width, Math.max(1, Math.ceil(source.clientWidth * ratio)));
        canvas.height = Math.min(source.height, Math.max(1, Math.ceil(source.clientHeight * ratio)));
        canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
      });
    }
    const view = document.createElement('div');
    view.id = 'rostrumTabView';
    this.host.replaceChildren(copy, view);
    this.host.style.width = `${Math.round(width * scale)}px`;
    this.host.style.height = `${Math.round(height * scale)}px`;
    this.renderReadout(rostrum.scene.view());
  }

  listen() {
    const {host, rostrum} = this;
    let press = null;
    const toWorld = e => {
      const r = host.getBoundingClientRect();
      return {x: (e.clientX - r.left) / this.scale + this.origin.x, y: (e.clientY - r.top) / this.scale + this.origin.y};
    };
    const go = e => {
      const p = toWorld(e);
      const zone = rostrum.zoneOf(rostrum.tab);
      rostrum.camera.moveTo(zone.x + p.x, zone.y + p.y);
    };
    rostrum.listen(window, 'pointermove', e => {
      if (!press) this.trackPointer(e);
    });
    rostrum.listen(document.documentElement, 'pointerleave', () => {
      if (!press && !this.held && host.classList.contains('rostrum-shown')) this.hideTabMap();
    });
    rostrum.listen(window, 'keydown', e => {
      const t = targetOf(e), asked = e.code === 'KeyM' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && !isTyping(t) && !(t.closest && t.closest('[data-rostrum-hands-off]'));
      if (!asked && !(e.key === 'Escape' && this.held)) return;
      this.held = asked && !this.held;
      if (this.held) this.showTabMap();
      else this.hideTabMap();
    });
    host.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      press = {x: e.clientX, y: e.clientY, moved: false};
      host.setPointerCapture(e.pointerId);
      host.classList.add('rostrum-held');
      e.preventDefault();
    });
    host.addEventListener('pointermove', e => {
      if (!press) return;
      if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > 3) press.moved = true;
      if (press.moved) go(e);
    });
    const finish = e => {
      if (!press) return;
      const {moved} = press;
      press = null;
      host.classList.remove('rostrum-held');
      const r = host.getBoundingClientRect(), inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
      if (!inside) {
        if (!this.held) this.hideTabMap();
        return;
      }
      if (moved) return;
      const p = toWorld(e), el = this.items.find(item => {
        const at = rostrum.objectOf(item).world;
        return p.x >= at.x && p.x <= at.x + at.w && p.y >= at.y && p.y <= at.y + at.h;
      });
      if (el) el.scrollIntoView({block: 'start'});
      else go(e);
    };
    host.addEventListener('pointerup', finish);
    host.addEventListener('pointercancel', finish);
  }
}
