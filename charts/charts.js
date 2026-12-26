/* Helpers for charts a page draws itself, scales, ticks, grid rows, legends, canvas axes, hit tests and tips
   A plain script with no imports, the page passes text already escaped */
(root => {
  // a page sets its own names here before it draws
  const names = {grid: '--rostrum-hair', cross: 'rostrum-chart-cross', legend: 'rostrum-chart-legend', tip: 'rostrum-tip', prism: 'rostrum-chart-prism', column: 'rostrum-chart-column', columnEdge: 'rostrum-chart-column-edge', sight: 'rostrum-chart-sight', font: '10px sans-serif'};
  const colours = new Map(), reported = new Set();
  const NO_COLOUR = '#888';
  // a copy of wallClock from util.js, this script has no imports
  const wallClock = (date = new Date()) => {
    const pad = n => String(n).padStart(2, '0'), offset = -date.getTimezoneOffset(), abs = Math.abs(offset);
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}${offset >= 0 ? '+' : '-'}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
  };

  /* canvas cannot read var(--name), so it is resolved here, an unknown token is reported once and drawn grey */
  const token = value => {
    const text = String(value || ''), asked = /^var\(\s*(--[\w-]+)\s*(?:,\s*(.+?)\s*)?\)$/.exec(text);
    if (!asked) return text;
    if (!colours.has(text)) {
      const found = getComputedStyle(document.documentElement).getPropertyValue(asked[1]).trim();
      if (!found && !asked[2] && !reported.has(text)) {
        reported.add(text);
        console.error(`${wallClock()} ChartCore: the colour token ${asked[1]} is not defined, it is drawn grey`);
      }
      colours.set(text, found || asked[2] || NO_COLOUR);
    }
    return colours.get(text);
  };

  /* width to draw at, a hidden chart gets a usual width and is drawn again when shown */
  const widthOf = (el, least = 360, usual = 900) => Math.max(least, Math.floor(el.clientWidth || el.parentElement.clientWidth || usual));

  const MAX_TICKS = 100000;
  const evenTicks = (lo, hi, parts) => {
    if (![lo, hi, hi - lo].every(Number.isFinite) || !Number.isInteger(parts) || parts <= 0 || parts >= MAX_TICKS) {
      throw new RangeError(`Invalid chart range ${lo} to ${hi} with ${parts} divisions (limit ${MAX_TICKS} ticks)`);
    }
    const span = (hi - lo) || 1;
    return Array.from({length: parts + 1}, (_, g) => lo + span * (g / parts));
  };

  const stepTicks = ({lo, hi, step}) => {
    const count = Math.floor((hi - lo) / step + 1e-6) + 1;
    if (![lo, hi, step].every(Number.isFinite) || step <= 0 || !Number.isFinite(count) || count > MAX_TICKS || lo + step === lo) {
      throw new RangeError(`Invalid chart range ${lo} to ${hi} with step ${step} (limit ${MAX_TICKS} ticks)`);
    }
    const ticks = [];
    for (let i = 0; i < count; i++) {
      const v = lo + step * i;
      if (!Number.isFinite(v) || (i && v <= ticks[i - 1])) throw new RangeError(`Chart step ${step} cannot advance at ${ticks[i - 1]}`);
      ticks.push(v);
    }
    return ticks;
  };

  /* a chart of W by H with margins, gives scales, columns and the SVG parts every chart has */
  const frame = (W, H, {left: L, right: R, top: T, bottom: B}) => ({
    W, H, L, R, T, B,
    x(lo, hi) {
      const span = (hi - lo) || 1;
      return v => L + (W - L - R) * ((v - lo) / span);
    },
    y(lo, hi) {
      const span = (hi - lo) || 1;
      return v => T + (H - T - B) * (1 - (v - lo) / span);
    },
    band(n) {
      const w = (W - L - R) / n;
      return {w, n, at: i => L + w * i, mid: i => L + w * (i + 0.5)};
    },
    svg: () => `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" preserveAspectRatio="none">`,
    gridRow: (y, label, labelStyle = '') => `<line x1="${L}" y1="${y}" x2="${W - R}" y2="${y}" style="stroke:var(${names.grid})"/><text x="${L - 6}" y="${y + 3}" text-anchor="end"${labelStyle ? ` style="${labelStyle}"` : ''}>${label}</text>`,
    /* a dashed line from the top of the plot to its base */
    upright: (x, color, width, dash) => `<line x1="${x}" y1="${T}" x2="${x}" y2="${H - B}" stroke="${color}" stroke-width="${width}" stroke-dasharray="${dash}"/>`,
    /* the line that follows the hovered column, moved by bandHover */
    // always the class of the engine, the styles of the page do not touch it
    crossing: attrs => `<line class="${names.cross === 'rostrum-chart-cross' ? names.cross : `${names.cross} rostrum-chart-cross`}" x1="0" x2="0" y1="${T}" y2="${H - B}" ${attrs}/>`,
    /* labels of the columns, every n-th when place.every is set, otherwise as many as fit */
    /** @param {any} [place] {every, y} */
    columnLabels(band, labels, place = {}) {
      const step = place.every || Math.max(1, Math.ceil(band.n / Math.max(1, Math.floor((W - L - R) / 64))));
      const at = place.y === undefined ? H - 8 : place.y;
      let s = '';
      labels.forEach((label, i) => {
        if (i % step === 0) s += `<text x="${band.mid(i)}" y="${at}" text-anchor="middle">${label}</text>`;
      });
      return s;
    },
  });

  /* each item is {color, label, attrs}, label is ready markup */
  const legend = items => `<div class="${names.legend}">${items.map(item => `<span${item.attrs ? ` ${item.attrs}` : ''}><span style="background:${item.color}"></span>${item.label}</span>`).join('')}</div>`;

  /* sizes a canvas to a frame, clears it and returns a context that draws in frame units */
  const canvasOf = (canvas, W, H) => {
    colours.clear();
    const ratio = Math.min(2, root.devicePixelRatio || 1);
    canvas.width = Math.round(W * ratio);
    canvas.height = Math.round(H * ratio);
    const c = canvas.getContext('2d');
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    c.clearRect(0, 0, W, H);
    return c;
  };

  /* draws the rows and labels of a canvas chart, ticks are {x, label, last} under the plot */
  const paintAxes = (c, f, {lo, hi, parts = 5, yFormat, ticks, grid, ink}) => {
    const y = f.y(lo, hi);
    c.font = names.font;
    c.strokeStyle = token(grid);
    c.fillStyle = token(ink);
    c.textAlign = 'right';
    c.textBaseline = 'middle';
    for (const v of evenTicks(lo, hi, parts)) {
      c.beginPath();
      c.moveTo(f.L, y(v));
      c.lineTo(f.W - f.R, y(v));
      c.stroke();
      c.fillText(yFormat ? yFormat(v) : v.toFixed(1), f.L - 6, y(v));
    }
    c.textBaseline = 'alphabetic';
    for (const tick of ticks) {
      c.textAlign = tick.last ? 'right' : 'center';
      c.fillText(tick.label, tick.x, f.H - 12);
    }
  };

  /* dashed lines {y, color, label} across a canvas chart, labelled at the right end */
  const paintLevels = (c, f, lines, lo, hi) => {
    const y = f.y(lo, hi);
    for (const line of lines || []) {
      if (line.y == null || line.y < lo || line.y > hi) continue;
      const color = token(line.color);
      c.strokeStyle = color;
      c.setLineDash([5, 4]);
      c.lineWidth = 1.6;
      c.beginPath();
      c.moveTo(f.L, y(line.y));
      c.lineTo(f.W - f.R, y(line.y));
      c.stroke();
      c.setLineDash([]);
      c.lineWidth = 1;
      c.fillStyle = color;
      c.textAlign = 'right';
      c.fillText(line.label, f.W - f.R, y(line.y) - 4);
    }
  };

  /* a sight over a mark of the canvas: four diagonal strokes and a thin ring between them, the middle is free,
     so the colour and the shape of the mark stay in view. r is the radius of the mark, the sight stands outside it */
  // strokes from the centre along the diagonals and a ring between their ends, all in terms of the radius of the mark
  const sightOf = r => {
    const k = Math.SQRT1_2, inner = (r + 1.5) * k, outer = (r + 6.5) * k;
    return {ring: r + 3.5, reach: r + 6.5, ticks: [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([dx, dy]) => [dx * inner, dy * inner, dx * outer, dy * outer])};
  };
  // the ring is thinner and dimmer than the strokes, so it does not read as a coloured outline
  const SIGHT_RING_ALPHA = 0.6, SIGHT_RING_WIDTH = 0.75;
  /** @param {*} c @param {number} x @param {number} y @param {number} r @param {{color?: string, width?: number, ring?: boolean}} [look] */
  const paintSight = (c, x, y, r, {color, width = 1.3, ring = true} = {}) => {
    const sight = sightOf(r);
    c.save();
    c.strokeStyle = token(color);
    c.lineWidth = width;
    c.lineCap = 'round';
    c.beginPath();
    for (const [x1, y1, x2, y2] of sight.ticks) {
      c.moveTo(x + x1, y + y1);
      c.lineTo(x + x2, y + y2);
    }
    c.stroke();
    if (ring) {
      c.globalAlpha *= SIGHT_RING_ALPHA;
      c.lineWidth = width * SIGHT_RING_WIDTH;
      c.beginPath();
      c.arc(x, y, sight.ring, 0, Math.PI * 2);
      c.stroke();
    }
    c.restore();
  };
  /* the same sight as svg markup for a legend, size is the side of the icon in pixels, the lines keep their thickness */
  /** @param {{size?: number, color?: string, width?: number, ring?: boolean, r?: number}} [look] */
  const sightMarkup = ({size = 14, color, width = 1.3, ring = true, r = 3} = {}) => {
    const sight = sightOf(r), half = sight.reach + width, n = v => (+v).toFixed(2), keep = 'vector-effect="non-scaling-stroke"';
    const ticks = sight.ticks.map(([x1, y1, x2, y2]) => `<line x1="${n(x1)}" y1="${n(y1)}" x2="${n(x2)}" y2="${n(y2)}" ${keep}/>`).join('');
    const round = ring ? `<circle r="${n(sight.ring)}" stroke-width="${n(width * SIGHT_RING_WIDTH)}" stroke-opacity="${SIGHT_RING_ALPHA}" ${keep}/>` : '';
    return `<svg class="${names.sight}" width="${size}" height="${size}" viewBox="${n(-half)} ${n(-half)} ${n(2 * half)} ${n(2 * half)}" fill="none" ` +
      `stroke="${color}" stroke-width="${width}" stroke-linecap="round" aria-hidden="true">${ticks}${round}</svg>`;
  };

  /* nearest mark to a point, the earlier mark wins a tie */
  class HitGrid {
    constructor(hits, padding) {
      this.hits = hits;
      this.padding = padding;
      this.cells = new Map();
      this.radius = 0;
      this.size = 16;
      hits.forEach((h, i) => {
        if (!Number.isFinite(h.x) || !Number.isFinite(h.y)) return;
        this.radius = Math.max(this.radius, h.r + padding);
        const key = `${Math.floor(h.x / this.size)},${Math.floor(h.y / this.size)}`;
        let cell = this.cells.get(key);
        if (!cell) {
          cell = [];
          this.cells.set(key, cell);
        }
        cell.push(i);
      });
    }

    near(x, y) {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
      let best = null, bd = 1e9, bi = Infinity;
      const s = this.size, r = this.radius;
      for (let gx = Math.floor((x - r) / s); gx <= Math.floor((x + r) / s); gx++) {
        for (let gy = Math.floor((y - r) / s); gy <= Math.floor((y + r) / s); gy++) {
          const cell = this.cells.get(`${gx},${gy}`);
          if (!cell) continue;
          for (const i of cell) {
            const h = this.hits[i], d = (h.x - x) ** 2 + (h.y - y) ** 2;
            if ((d < bd || (best !== null && d === bd && i < bi)) && d <= (h.r + this.padding) ** 2) {
              bd = d;
              bi = i;
              best = h;
            }
          }
        }
      }
      return best;
    }
  }

  /* pointer position in chart units, the camera may be showing the chart scaled */
  const unitsOf = (event, el, W, H) => {
    const box = el.getBoundingClientRect();
    return {x: (event.clientX - box.left) / (box.width / W), y: (event.clientY - box.top) / (box.height / H)};
  };

  /* only write when the text changes, a rewrite restarts the popup writing animation */
  const tipText = (tip, text) => {
    if (tip.textContent !== text) tip.textContent = text;
  };

  /* the tip of the column under the pointer, data-rostrum-about tells the engine which column it is about */
  const bandHover = (svg, tip, {W, L, band, html, onColumn}) => {
    const holder = tip.parentElement, cross = svg.querySelector(`.${names.cross}`), {w, n} = band;
    const pick = event => {
      const i = Math.floor((unitsOf(event, svg, W, 1).x - L) / w);
      return i >= 0 && i < n ? i : null;
    };
    const hide = () => {
      tip.style.display = 'none';
      if (cross) cross.setAttribute('visibility', 'hidden');
    };
    // a tip the page keeps over redraws still holds the text of the old data
    hide();
    delete tip.dataset.at;
    svg.onmousemove = event => {
      const i = pick(event);
      if (onColumn) onColumn(i);
      if (i == null) {
        hide();
        return;
      }
      if (cross) {
        const x = band.mid(i);
        cross.setAttribute('x1', x);
        cross.setAttribute('x2', x);
        cross.setAttribute('visibility', 'visible');
      }
      if (tip.dataset.at !== String(i)) {
        tip.dataset.at = i;
        tip.innerHTML = html(i);
        tip.dataset.rostrumAbout = `${band.at(i) / W} 0 ${w / W} 1`;
      }
      tip.style.display = 'block';
      const left = band.mid(i) * svg.getBoundingClientRect().width / W;
      tip.style.left = `${Math.max(0, Math.min(left + 14, holder.clientWidth - tip.offsetWidth - 4))}px`;
      tip.style.top = '6px';
    };
    svg.onmouseleave = () => {
      if (onColumn) onColumn(null);
      hide();
    };
  };

  /* Shows the tip of the mark under the pointer on a canvas
     near(event) finds the mark, text(mark) gives its words, press(mark) handles a click, place(mark, event) says where the tip stands */
  const markHover = (canvas, tip, {near, size, text, press, place}) => {
    canvas.onmousemove = event => {
      const mark = near(event);
      canvas.style.cursor = mark ? 'pointer' : 'default';
      if (!mark) {
        tip.style.display = 'none';
        return;
      }
      const {W, H} = size();
      tipText(tip, text(mark));
      tip.dataset.rostrumAbout = `${(mark.x - 6) / W} ${(mark.y - 6) / H} ${12 / W} ${12 / H}`;
      tip.style.display = 'block';
      const at = place(mark, event);
      tip.style.left = `${Math.max(0, Math.min(at.x + 12, canvas.clientWidth - tip.offsetWidth - 4))}px`;
      tip.style.top = `${Math.max(0, at.y - 30)}px`;
    };
    canvas.onmouseleave = () => {
      tip.style.display = 'none';
    };
    canvas.onclick = event => {
      const mark = near(event);
      if (mark) press(mark);
    };
  };

  /* Opens one series of a stacked chart into its parts, each leaves the gate as thick as its share and lands on its row
     gate is {x, w, top, height}, rows is {x, top, height, viewport}, in units of the holder */
  const prism = (holder, {W, H, gate, rows, duration = 130, enter = 320}) => {
    const NS = 'http://www.w3.org/2000/svg', still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', names.prism);
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.setAttribute('width', W);
    svg.setAttribute('height', H);
    const add = cls => {
      const path = document.createElementNS(NS, 'path');
      path.setAttribute('class', cls);
      svg.append(path);
      return path;
    };
    const beam = add('beam'), mark = add('mark'), lens = add('lens');
    lens.setAttribute('d', `M${gate.x} ${gate.top}h${gate.w}v${gate.height}h${-gate.w}Z`);
    holder.append(svg);
    const from = gate.x + gate.w, to = rows.x - 2, mid = (from + to) / 2;
    const ribbon = ([a, b, c, d]) => `M${from} ${a.toFixed(2)}C${mid} ${a.toFixed(2)} ${mid} ${c.toFixed(2)} ${to} ${c.toFixed(2)}` +
      `L${to} ${d.toFixed(2)}C${mid} ${d.toFixed(2)} ${mid} ${b.toFixed(2)} ${from} ${b.toFixed(2)}Z`;
    const ribbons = new Map();
    let ray = null, frameId = 0, entered = false, lit = null;
    const place = ({path, now}) => path.setAttribute('d', ribbon(now));
    const placeRay = () => {
      if (!ray) return;
      const [x, a, b] = ray.now;
      beam.setAttribute('d', `M${x} ${a.toFixed(2)}L${gate.x} ${gate.top}V${gate.top + gate.height}L${x} ${b.toFixed(2)}Z`);
    };
    const tween = ms => {
      cancelAnimationFrame(frameId);
      const moving = [...ribbons.values(), ...(ray ? [ray] : [])], started = performance.now();
      moving.forEach(item => { item.was = item.now.slice(); });
      const step = at => {
        if (!svg.isConnected) return;
        const t = Math.min(1, (at - started) / ms), eased = 1 - (1 - t) ** 3;
        moving.forEach(item => { item.now = item.was.map((v, i) => v + (item.to[i] - v) * eased); });
        ribbons.forEach(place);
        placeRay();
        if (t < 1) frameId = requestAnimationFrame(step);
      };
      frameId = requestAnimationFrame(step);
    };
    /* parts are {key, value, row, hot} in row order, segment is {x, w, y, h} or null, scroll is the scroll offset of the rows */
    const draw = ({parts, segment, scroll = 0, animate = true}) => {
      const total = parts.reduce((sum, part) => sum + part.value, 0) || 1;
      const first = Math.ceil(scroll / rows.height), last = Math.floor((scroll + rows.viewport) / rows.height) - 1;
      const stack = [];
      const outside = (key, value) => {
        const open = stack.find(item => item.key === key);
        if (open) open.value += value;
        else stack.push({key, value, edge: key === '^' ? rows.top : rows.top + rows.viewport});
      };
      parts.forEach(part => {
        if (part.row < first) outside('^', part.value);
        else if (part.row > last) outside('v', part.value);
        else stack.push({...part, centre: rows.top + (part.row + 0.5) * rows.height - scroll});
      });
      const largest = Math.max(1e-9, ...stack.filter(item => item.centre != null).map(item => item.value));
      let y = gate.top;
      const seen = new Set();
      stack.forEach(item => {
        const span = gate.height * item.value / total, reach = item.centre == null
          ? Math.min(3, span) : item.value > 0 ? Math.max(1, (rows.height - 4) * item.value / largest) : 0;
        const edge = item.centre == null ? item.edge : item.centre;
        const target = [y, y + (item.value > 0 ? Math.max(0.6, span) : 0), edge - reach / 2, edge + reach / 2];
        y += span;
        seen.add(item.key);
        let held = ribbons.get(item.key);
        if (!held) {
          const path = add('part');
          held = {path, now: entered ? target.slice() : [gate.top + gate.height / 2, gate.top + gate.height / 2, edge, edge], to: target};
          ribbons.set(item.key, held);
        }
        held.to = target;
        held.path.setAttribute('class', `part${item.hot ? ' hot' : ''}${item.key === lit ? ' lit' : ''}`);
        if (!animate || still) {
          held.now = target.slice();
          place(held);
        }
      });
      ribbons.forEach((held, key) => {
        if (!seen.has(key)) {
          held.path.remove();
          ribbons.delete(key);
        }
      });
      if (segment && segment.h > 0) {
        const target = [segment.x + segment.w, segment.y, segment.y + segment.h];
        ray = ray ? {...ray, to: target} : {now: target.slice(), to: target};
        if (!animate || still) ray.now = target.slice();
        mark.setAttribute('d', `M${segment.x} ${segment.y}h${segment.w}v${segment.h}h${-segment.w}Z`);
        beam.style.visibility = mark.style.visibility = '';
        placeRay();
      } else {
        ray = null;
        beam.style.visibility = mark.style.visibility = 'hidden';
      }
      if (still || !animate) cancelAnimationFrame(frameId);
      else tween(entered ? duration : enter);
      entered = true;
    };
    const light = key => {
      if (lit != null && ribbons.has(lit)) ribbons.get(lit).path.classList.remove('lit');
      lit = key;
      if (key != null && ribbons.has(key)) ribbons.get(key).path.classList.add('lit');
    };
    return {draw, light};
  };

  /* A column as lit glass, a faint body under a bright upper edge
     key names the column across redraws, so swap can move it */
  const column = ({x, y, w, h, color, strength = 1, body = 0.24, key, attrs = ''}) => {
    const n = v => (+v).toFixed(2), tall = Math.max(0, h), named = key == null ? '' : ` data-m="${key}"`, edge = key == null ? '' : ` data-m="${key}~"`;
    return `<rect class="${names.column}" x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(tall)}" fill="${color}" fill-opacity="${n(body * strength)}"${named}${attrs ? ` ${attrs}` : ''}/>` +
      (tall > 0 ? `<rect class="${names.columnEdge}" x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(Math.min(1.6, tall))}" fill="${color}" fill-opacity="${n(strength)}"${edge} pointer-events="none"/>` : '');
  };

  /* A box of a distribution as lit glass, a whisker from lo to hi, a body from q1 to q3 and a bright line at mid
     All are y coordinates, key works as for column */
  const box = ({x, w, lo, q1, mid, q3, hi, color, strength = 1, body = 0.24, key, attrs = ''}) => {
    const n = v => (+v).toFixed(2), c = x + w / 2, cap = Math.max(2, w * 0.25), named = part => (key == null ? '' : ` data-m="${key}${part}"`);
    const whisker = `stroke="${color}" stroke-opacity="${n(0.6 * strength)}" stroke-width="1" pointer-events="none"`;
    return `<line x1="${n(c)}" y1="${n(hi)}" x2="${n(c)}" y2="${n(q3)}" ${whisker}${named('^')}/>` +
      `<line x1="${n(c)}" y1="${n(q1)}" x2="${n(c)}" y2="${n(lo)}" ${whisker}${named('v')}/>` +
      `<line x1="${n(c - cap)}" y1="${n(hi)}" x2="${n(c + cap)}" y2="${n(hi)}" ${whisker}${named('-')}/>` +
      `<line x1="${n(c - cap)}" y1="${n(lo)}" x2="${n(c + cap)}" y2="${n(lo)}" ${whisker}${named('_')}/>` +
      `<rect class="${names.column}" x="${n(x)}" y="${n(q3)}" width="${n(w)}" height="${n(Math.max(0, q1 - q3))}" fill="${color}" fill-opacity="${n(body * strength)}" ` +
      `stroke="${color}" stroke-opacity="${n(0.5 * strength)}" stroke-width="1"${named('')}${attrs ? ` ${attrs}` : ''}/>` +
      `<line class="${names.columnEdge}" x1="${n(x)}" y1="${n(mid)}" x2="${n(x + w)}" y2="${n(mid)}" stroke="${color}" stroke-opacity="${n(strength)}" stroke-width="1.6" pointer-events="none"${named('=')}/>`;
  };

  const SWAP_SPRING = {stiffness: 200, damping: 17};
  // every next place along the chart starts this much later, so a change runs across it
  const SWAP_STAGGER_MS = 30, SWAP_WAVE_MS = 160, SWAP_LIMIT_MS = 950, SWAP_INTERVAL_MS = 1200;
  // past this many marks a change is shown at once, a frame of that many writes would take too long
  const SWAP_MOST = 1200;
  const MOVED = {rect: ['x', 'y', 'width', 'height'], circle: ['cx', 'cy'], line: ['x1', 'y1', 'x2', 'y2'], polyline: ['points'], path: ['d']};
  const NUMBER = /-?\d*\.?\d+(?:e[-+]?\d+)?/gi;
  const swaps = new WeakMap(), changedAt = new WeakMap();
  const shapeOf = mark => {
    const read = {};
    for (const name of MOVED[mark.localName] || []) read[name] = mark.getAttribute(name) || '';
    return read;
  };
  const marksOf = el => {
    const found = new Map();
    for (const mark of el.querySelectorAll('[data-m]')) if (MOVED[mark.localName]) found.set(`${mark.localName}|${mark.dataset.m}`, mark);
    return found;
  };
  const leftOf = shape => {
    const first = shape.x ?? shape.cx ?? shape.x1 ?? (shape.points || shape.d || '').match(NUMBER)?.[0];
    return Number(first) || 0;
  };

  /* Puts new markup into a chart, marks with the same data-m spring to their new place one after another
     A new mark grows from its foot or fades in, returns true when anything moves */
  const swap = (el, html, {stagger = SWAP_STAGGER_MS, spring = SWAP_SPRING} = {}) => {
    const running = swaps.get(el), started = performance.now(), changed = changedAt.get(el);
    if (running) running.stop();
    if (running || (changed !== undefined && started - changed < SWAP_INTERVAL_MS) || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      changedAt.set(el, started);
      el.innerHTML = html;
      return false;
    }
    const before = new Map([...marksOf(el)].map(([key, mark]) => [key, shapeOf(mark)]));
    el.innerHTML = html;
    if (!before.size) return false;
    const after = marksOf(el);
    if (after.size > SWAP_MOST) return false;
    const moving = [];
    for (const [key, mark] of after) {
      const to = shapeOf(mark), was = before.get(key), parts = [];
      let from = was;
      if (!was) {
        // the upper edge of a new column comes with the light, its body grows from the foot
        if (mark.localName === 'rect' && !mark.dataset.m.endsWith('~')) from = {...to, y: String(Number(to.y) + Number(to.height)), height: '0'};
        else {
          const opacity = mark.getAttribute('opacity'), target = opacity?.endsWith('%') ? Number(opacity.slice(0, -1)) / 100 : Number(opacity ?? 1);
          if (Number.isFinite(target)) moving.push({mark, parts: [], fade: true, opacity, target, left: leftOf(to)});
          continue;
        }
      }
      for (const name of MOVED[mark.localName]) {
        if (from[name] === to[name]) continue;
        const a = from[name].match(NUMBER) || [], b = to[name].match(NUMBER) || [];
        // a line with another count of points has no point to come from
        if (a.length !== b.length) continue;
        parts.push({name, a: a.map(Number), b: b.map(Number), text: to[name], least: name === 'width' || name === 'height' ? 0 : -Infinity});
      }
      if (parts.length) moving.push({mark, parts, fade: false, left: leftOf(to)});
    }
    if (!moving.length) return false;
    changedAt.set(el, started);
    const places = [...new Set(moving.map(item => Math.round(item.left)))].sort((p, q) => p - q), order = new Map(places.map((place, i) => [place, i]));
    const delay = Math.min(stagger, SWAP_WAVE_MS / Math.max(1, places.length - 1));
    for (const item of moving) {
      Object.assign(item, {at: 0, speed: 0, wait: order.get(Math.round(item.left)) * delay, done: false});
      write(item, 0);
    }
    const abort = new AbortController();
    const state = {frame: 0, stop() {
      cancelAnimationFrame(state.frame);
      abort.abort();
      swaps.delete(el);
    }};
    const finish = () => {
      state.stop();
      for (const item of moving) if (!item.done) write(item, 1);
    };
    for (const name of ['pointerover', 'mousemove', 'focusin']) el.addEventListener(name, finish, {capture: true, signal: abort.signal});
    let last = started;
    const step = now => {
      if (swaps.get(el) !== state) return;
      if (!el.isConnected || now - started >= SWAP_LIMIT_MS) return finish();
      const dt = Math.max(0, Math.min((now - last) / 1000, 1 / 30));
      last = now;
      let left = 0;
      for (const item of moving) {
        if (item.done) continue;
        if (now - started < item.wait) {
          left++;
          continue;
        }
        for (let k = 0; k < 4; k++) {
          item.speed += (-spring.stiffness * (item.at - 1) - spring.damping * item.speed) * dt / 4;
          item.at += item.speed * dt / 4;
        }
        item.done = Math.abs(item.at - 1) < 0.002 && Math.abs(item.speed) < 0.02;
        write(item, item.done ? 1 : item.at);
        if (!item.done) left++;
      }
      if (left) state.frame = requestAnimationFrame(step);
      else state.stop();
    };
    swaps.set(el, state);
    state.frame = requestAnimationFrame(step);
    return true;
  };

  function write(item, at) {
    if (item.fade) {
      if (at < 1) item.mark.setAttribute('opacity', (item.target * Math.max(0, at)).toFixed(3));
      else if (item.opacity === null) item.mark.removeAttribute('opacity');
      else item.mark.setAttribute('opacity', item.opacity);
      return;
    }
    for (const part of item.parts) {
      if (at === 1) {
        item.mark.setAttribute(part.name, part.text);
        continue;
      }
      let i = 0;
      item.mark.setAttribute(part.name, part.text.replace(NUMBER, () => {
        const value = part.a[i] + (part.b[i] - part.a[i]) * at;
        i++;
        return Math.max(part.least, value).toFixed(2);
      }));
    }
  }

  const newTip = () => {
    const tip = document.createElement('div');
    tip.className = names.tip;
    tip.style.display = 'none';
    return tip;
  };

  root.ChartCore = {names, token, widthOf, evenTicks, stepTicks, frame, legend, canvasOf, paintAxes, paintLevels, paintSight, sightMarkup, HitGrid, unitsOf, tipText, bandHover, markHover, prism, newTip, column, box, swap};
})(globalThis);
