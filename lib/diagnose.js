/* Measures how fast the table runs in one pass
   The script moves the camera, flies between tabs, opens menus and scrolls, while frames, long tasks, engine calls, requests and errors are recorded
   The moves are repeated without the scene, without blur, without glow and without all of them, which shows what takes the frames
   The report holds no text of the page, no values of address parameters and no long numbers */
import {CAMERA_F} from '../camera/camera.js';
import {framePeriod, wallClock} from './util.js';

export {wallClock};

const VERSION = 2;
// how long the steps take in milliseconds, scale shortens them for tests
const MS = {idle: 4000, pan: 2500, zoom: 3000, menuPan: 2200, open: 900, scroll: 2500, hover: 2500, quiet: 500, flightMost: 20000, settleMost: 8000};
const FRAME_MS = 1000 / 60;
const PROFILE_SAMPLE_MS = 10;
const PROFILE_BUFFER = 300000;
const TOP = 40;
const LOAF_KEEP = 300;
const MESSAGES_KEEP = 200;
const CENSUS_MOST = 80000;
// a long frame in which the page did nothing for this many milliseconds counts as one the browser did not give
const STALL_MS = 500;
// the profile row that holds the time of the diagnostics itself
const OVERHEAD = -1;
const RECALL = 'rostrumDiagnoseVariant';
const NO_BACKDROP = '.rostrum-focus{display:none!important}*,*::before,*::after{backdrop-filter:none!important;-webkit-backdrop-filter:none!important}';
const NO_GLOW = '*,*::before,*::after{text-shadow:none!important;box-shadow:none!important;filter:none!important}';
const VARIANTS = [
  {name: 'base', scene: true, css: ''},
  {name: 'no-scene', scene: false, css: ''},
  {name: 'no-backdrop', scene: true, css: NO_BACKDROP},
  {name: 'no-glow', scene: true, css: NO_GLOW},
  {name: 'flat', scene: false, css: `${NO_BACKDROP}${NO_GLOW}*,*::before,*::after{mask-image:none!important;-webkit-mask-image:none!important}`},
];
const MOTION = ['pan', 'zoom', 'menu-pan'];
// the parts of the engine whose methods are measured by name, along with the engine and the objects of the table
const PARTS = ['camera', 'scene', 'focus', 'fx', 'writing', 'popups', 'tray', 'neighbours', 'maps', 'lazy', 'updates', 'emitters', 'input', 'carry', 'settings', 'workbench'];

const round = (n, digits = 1) => (n == null || !Number.isFinite(n) ? null : Math.round(n * 10 ** digits) / 10 ** digits);
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
// a hidden page gets no frames, so waiting for one has a limit and the pass does not hang while the person is in another tab
const FRAME_WAIT_MOST = 500;
const nextFrame = () => new Promise(resolve => {
  const finish = () => {
    cancelAnimationFrame(frame);
    clearTimeout(timer);
    resolve(null);
  };
  const frame = requestAnimationFrame(finish), timer = setTimeout(finish, FRAME_WAIT_MOST);
});

/* a message without long numbers, they may be identifiers */
export function sanitize(text, most = 400) {
  return String(text ?? '').replace(/\?[^?\s=]*=[^\r\n]*/g, '?<params>').replace(/\d{6,}/g, '<n>').slice(0, most);
}

/* an address without the values of its parameters and without segments that look like identifiers */
export function cleanUrl(url, base = 'http://page/') {
  if (!url) return '';
  let parsed;
  try {
    parsed = new URL(url, base);
  } catch (error) {
    return `<unparsed url: ${error.name}: ${sanitize(error.message, 80)}>`;
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) return parsed.protocol;
  const path = parsed.pathname.split('/').map(part => (/\d{6,}/.test(part) || part.length > 40 ? '<id>' : part)).join('/');
  const keys = [...new Set(parsed.searchParams.keys())].map(key => /^[\w.-]{1,60}$/.test(key) ? sanitize(key) : '<key>');
  return keys.length ? `${path}?${keys.join('&')}` : path;
}

function cleanTrace(trace) {
  if (!trace) return null;
  return {
    resources: trace.resources.map(url => cleanUrl(url)),
    frames: trace.frames.map(({name, resourceId, line, column}) => ({name: sanitize(name), resourceId, line, column})),
    stacks: trace.stacks.map(({frameId, parentId}) => ({frameId, parentId})),
    samples: trace.samples.map(({timestamp, stackId}) => ({timestamp, stackId})),
  };
}

function restore(failures, what, run) {
  try {
    run();
  } catch (error) {
    failures.push(new Error(`${what}: ${error}`, {cause: error}));
  }
}

export function percentile(sorted, share) {
  if (!sorted.length) return null;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(share * sorted.length) - 1))];
}

/* the frame rate within [from, to], how the gaps between frames spread and the time lost to missed frames
   period is the rhythm of the display, a gap longer than one and a half of it counts as a stutter */
export function frameStats(times, from, to, period = FRAME_MS) {
  const inside = times.filter(t => t >= from && t <= to), gaps = [];
  for (let i = 1; i < inside.length; i++) gaps.push(inside[i] - inside[i - 1]);
  const sorted = [...gaps].sort((a, b) => a - b), seconds = Math.max(0.001, (to - from) / 1000);
  const over = limit => gaps.filter(gap => gap > limit).length;
  return {
    frames: inside.length,
    fps: round(inside.length / seconds),
    meanMs: round(gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : null),
    p50Ms: round(percentile(sorted, 0.5)),
    p90Ms: round(percentile(sorted, 0.9)),
    p95Ms: round(percentile(sorted, 0.95)),
    p99Ms: round(percentile(sorted, 0.99)),
    maxMs: round(sorted.length ? sorted[sorted.length - 1] : null),
    over25: over(25),
    over50: over(50),
    over100: over(100),
    over250: over(250),
    // the time over one frame in gaps longer than one and a half
    jankMs: round(gaps.filter(gap => gap > period * 1.5).reduce((sum, gap) => sum + gap - period, 0)),
  };
}

/* the part of a long frame without scripts, styles and rendering
   this is how a frame the browser did not give looks (a covered or minimised window, a remote desktop, a busy GPU process) */
export function waitOf(entry) {
  return Math.max(0, entry.ms - entry.render - entry.scripts.reduce((sum, s) => sum + s.ms, 0));
}

/* the long frames of the window with their time, the share of styles, layout and rendering, and their scripts */
export function loafSummary(entries, from, to, top = 25) {
  const inside = entries.filter(e => e.start >= from && e.start <= to), scripts = new Map();
  for (const entry of inside) {
    for (const s of entry.scripts) {
      const key = `${s.type} ${s.invoker} ${s.fn || ''} ${s.url}:${s.at}`;
      const sum = scripts.get(key) || {script: key, count: 0, ms: 0, layoutMs: 0};
      sum.count += 1;
      sum.ms += s.ms;
      sum.layoutMs += s.layout;
      scripts.set(key, sum);
    }
  }
  const total = field => round(inside.reduce((sum, e) => sum + e[field], 0));
  const waits = inside.map(waitOf);
  return {
    count: inside.length,
    totalMs: total('ms'),
    blockingMs: total('blocking'),
    styleLayoutMs: total('styleLayout'),
    renderMs: total('render'),
    scriptMs: round(inside.reduce((sum, e) => sum + e.scripts.reduce((a, s) => a + s.ms, 0), 0)),
    waitMs: round(waits.reduce((a, b) => a + b, 0)),
    stalls: waits.filter(wait => wait >= STALL_MS).length,
    scripts: [...scripts.values()].sort((a, b) => b.ms - a.ms).slice(0, top).map(s => ({...s, ms: round(s.ms), layoutMs: round(s.layoutMs)})),
  };
}

/* a sampled profile of the window, the own and total time of functions in samples and milliseconds */
export function profileSummary(trace, from, to, interval = PROFILE_SAMPLE_MS, top = TOP) {
  if (!trace || !trace.samples) return null;
  const {frames, stacks, samples, resources} = trace, own = new Map(), whole = new Map();
  // the wrappers and counters of the diagnostics must not hide the functions of the table in the total time, their own time goes in one row
  const mine = frames.map(frame => frame.resourceId != null && /\/diagnose\.js(\?|$)/.test(resources[frame.resourceId]));
  let all = 0, busy = 0;
  for (const sample of samples) {
    if (sample.timestamp < from || sample.timestamp > to) continue;
    all += 1;
    if (sample.stackId == null) continue;
    busy += 1;
    const seen = new Set();
    let id = sample.stackId;
    const top = stacks[id].frameId, key = mine[top] ? OVERHEAD : top;
    own.set(key, (own.get(key) || 0) + 1);
    while (id != null) {
      const frame = stacks[id].frameId;
      if (!seen.has(frame) && !mine[frame]) {
        seen.add(frame);
        whole.set(frame, (whole.get(frame) || 0) + 1);
      }
      id = stacks[id].parentId;
    }
  }
  const label = index => {
    if (index === OVERHEAD) return '(the diagnostic itself)';
    const frame = frames[index], where = frame.resourceId == null ? '' : cleanUrl(resources[frame.resourceId]).split('?')[0];
    return `${frame.name || '(anonymous)'}${where ? ` ${where}:${frame.line ?? '?'}:${frame.column ?? '?'}` : ''}`;
  };
  const ranked = counts => [...counts].sort((a, b) => b[1] - a[1]).slice(0, top).map(([index, n]) => ({fn: label(index), samples: n, ms: round(n * interval)}));
  return {samples: all, busySamples: busy, busyShare: all ? round(busy / all, 3) : null, self: ranked(own), total: ranked(whole)};
}

/* what is costly to paint on the page, from the number of nodes to blur, shadows, masks, 3D and animations */
export function census(root = document) {
  const started = performance.now(), all = root.querySelectorAll('*'), step = Math.max(1, Math.ceil(all.length / CENSUS_MOST));
  const counts = {elements: all.length, sampledEvery: step, backdrop: 0, filter: 0, textShadow: 0, boxShadow: 0, mask: 0, willChange: 0, transform3d: 0, fixed: 0, canvas: 0, svg: 0, svgShapes: 0};
  const heavy = new Map();
  const signature = el => `${el.tagName.toLowerCase()}${el.id ? `#${sanitize(el.id, 40)}` : ''}${el.classList.length ? `.${[...el.classList].slice(0, 3).map(c => sanitize(c, 40)).join('.')}` : ''}`;
  const note = (kind, el) => {
    const key = `${kind} ${signature(el)}`;
    heavy.set(key, (heavy.get(key) || 0) + step);
  };
  for (let i = 0; i < all.length; i += step) {
    const el = all[i], s = getComputedStyle(el);
    const backdrop = s.backdropFilter || /** @type {any} */ (s).webkitBackdropFilter;
    if (backdrop && backdrop !== 'none') {
      counts.backdrop += step;
      note('backdrop', el);
    }
    if (s.filter && s.filter !== 'none') {
      counts.filter += step;
      note('filter', el);
    }
    if (s.textShadow && s.textShadow !== 'none') counts.textShadow += step;
    if (s.boxShadow && s.boxShadow !== 'none') counts.boxShadow += step;
    if (s.maskImage && s.maskImage !== 'none') {
      counts.mask += step;
      note('mask', el);
    }
    if (s.willChange && s.willChange !== 'auto') {
      counts.willChange += step;
      note('will-change', el);
    }
    if (/matrix3d|perspective/.test(s.transform) || s.perspective !== 'none') counts.transform3d += step;
    if (s.position === 'fixed') counts.fixed += step;
  }
  counts.canvas = root.querySelectorAll('canvas').length;
  counts.svg = root.querySelectorAll('svg').length;
  counts.svgShapes = root.querySelectorAll('svg circle,svg rect,svg path,svg line,svg polyline,svg polygon,svg text').length;
  const canvases = [...root.querySelectorAll('canvas')].map(c => ({id: sanitize(c.id, 40), width: c.width, height: c.height})).sort((a, b) => b.width * b.height - a.width * a.height).slice(0, 10);
  return {
    ...counts,
    animations: document.getAnimations ? document.getAnimations().length : null,
    canvases,
    heavy: [...heavy].sort((a, b) => b[1] - a[1]).slice(0, 30).map(([what, n]) => ({what, n})),
    ms: round(performance.now() - started),
  };
}

async function environment(rostrum) {
  const nav = /** @type {any} */ (navigator), scene = rostrum.scene, gl = scene && scene.gl;
  let browser = null;
  if (nav.userAgentData) {
    try {
      browser = await nav.userAgentData.getHighEntropyValues(['platformVersion', 'architecture', 'bitness', 'model', 'fullVersionList']);
    } catch (error) {
      browser = {error: `${error.name}: ${sanitize(error.message)}`};
    }
  }
  let webgpu = null;
  if (nav.gpu) {
    try {
      const adapter = await nav.gpu.requestAdapter();
      const info = adapter && adapter.info;
      webgpu = adapter ? {fallback: !!adapter.isFallbackAdapter, vendor: info && info.vendor, architecture: info && info.architecture, device: info && info.device, description: info && info.description} : {adapter: null};
    } catch (error) {
      webgpu = {error: `${error.name}: ${sanitize(error.message)}`};
    }
  }
  const memory = /** @type {any} */ (performance).memory, navigation = /** @type {any} */ (performance.getEntriesByType('navigation')[0]);
  const media = query => matchMedia(query).matches;
  return {
    userAgent: navigator.userAgent,
    browser,
    platform: nav.userAgentData ? nav.userAgentData.platform : navigator.platform,
    cores: navigator.hardwareConcurrency,
    deviceMemoryGb: nav.deviceMemory ?? null,
    screen: [screen.width, screen.height],
    viewport: [innerWidth, innerHeight],
    pixelRatio: devicePixelRatio,
    colorDepth: screen.colorDepth,
    reducedMotion: media('(prefers-reduced-motion: reduce)'),
    forcedColors: media('(forced-colors: active)'),
    connection: nav.connection ? {type: nav.connection.effectiveType, rttMs: nav.connection.rtt, downlinkMbps: nav.connection.downlink} : null,
    webgl: gl ? {renderer: scene.gpuName, version: gl.getParameter(gl.VERSION), maxTexture: gl.getParameter(gl.MAX_TEXTURE_SIZE), canvas: [scene.canvas.width, scene.canvas.height]} : null,
    webgpu,
    memoryMb: memory ? {used: round(memory.usedJSHeapSize / 1048576), total: round(memory.totalJSHeapSize / 1048576), limit: round(memory.jsHeapSizeLimit / 1048576)} : null,
    page: navigation ? {domContentLoadedMs: round(navigation.domContentLoadedEventEnd), loadMs: round(navigation.loadEventEnd), transferKb: round(navigation.transferSize / 1024), bodyKb: round(navigation.decodedBodySize / 1024)} : null,
    largestResources: performance.getEntriesByType('resource').map(e => /** @type {any} */ (e)).sort((a, b) => b.decodedBodySize - a.decodedBodySize).slice(0, 10)
      .map(e => ({path: cleanUrl(e.name), type: e.initiatorType, ms: round(e.duration), kb: round(e.decodedBodySize / 1024)})),
  };
}

function engineState(rostrum) {
  const {camera, scene, options} = rostrum, objects = {};
  for (const tab of options.tabs) {
    const section = rostrum.sectionOf(tab);
    if (section) objects[tab] = {objects: options.surfaces(section).length, nodes: section.querySelectorAll('*').length};
  }
  return {
    tab: rostrum.tab,
    compact: rostrum.compact,
    flightOn: rostrum.flightOn,
    camera: {x: round(camera.x), y: round(camera.y), h: round(camera.h), tilt: round(camera.tilt, 3)},
    scene: scene ? {gl: !!scene.gl, gpu: scene.gpuName, software: scene.software, lite: scene.lite, ratio: round(scene.ratio, 3), share: round(scene.share, 3), emitters: scene.emitterCount,
      displayMs: scene.pace ? round(scene.pace.period) : null, paceScale: scene.pace ? round(scene.pace.scale, 3) : null} : null,
    inView: [...rostrum.neighbours.inView],
    focusFields: rostrum.focus.fields.size,
    seen: rostrum.fx.seen.size,
    bench: rostrum.workbench ? rostrum.workbench.list.length : null,
    objects,
  };
}

/* everything recorded during a pass, the steps divide the record into windows */
class Recorder {
  constructor() {
    this.frames = [];
    this.loafs = [];
    this.longTasks = [];
    this.events = [];
    this.resources = [];
    this.messages = [];
    this.steps = [];
    this.current = null;
    this.outside = {name: 'outside', methods: new Map(), mutations: {childList: 0, attributes: 0, characterData: 0}};
    this.depth = [];
    this.restore = [];
    this.observers = [];
    this.inflight = 0;
    this.running = false;
    this.loafSupported = false;
    // a hidden page gets no frames, gaps from that time say nothing about speed
    this.hidden = [];
    /** @type {any} */
    this.profiler = null;
    /** @type {any} */
    this.profilerState = {available: false, reason: ''};
    /** @type {any} */
    this.mutations = null;
  }

  observe(type, take, extra = {}) {
    if (!PerformanceObserver.supportedEntryTypes.includes(type)) return false;
    const observer = new PerformanceObserver(list => {
      for (const entry of list.getEntries()) take(/** @type {any} */ (entry));
    });
    observer.observe({type, ...extra});
    this.observers.push({observer, take});
    return true;
  }

  start(rostrum) {
    this.running = true;
    const tick = now => {
      if (!this.running) return;
      this.frames.push(now);
      this.frame = requestAnimationFrame(tick);
    };
    this.frame = requestAnimationFrame(tick);
    this.loafSupported = this.observe('long-animation-frame', e => this.loafs.push({
      start: e.startTime,
      ms: e.duration,
      blocking: e.blockingDuration || 0,
      render: e.renderStart > 0 ? e.startTime + e.duration - e.renderStart : 0,
      styleLayout: e.styleAndLayoutStart > 0 ? e.startTime + e.duration - e.styleAndLayoutStart : 0,
      scripts: (e.scripts || []).map(s => ({type: s.invokerType, invoker: sanitize(s.invoker, 120), fn: sanitize(s.sourceFunctionName), url: cleanUrl(s.sourceURL).split('?')[0], at: s.sourceCharPosition, ms: s.duration, layout: s.forcedStyleAndLayoutDuration || 0, pause: s.pauseDuration || 0})),
    }));
    this.observe('longtask', e => this.longTasks.push({start: e.startTime, ms: e.duration}));
    this.observe('event', e => this.events.push({start: e.startTime, name: e.name, ms: e.duration, delay: e.processingStart - e.startTime, processing: e.processingEnd - e.processingStart, target: e.target ? `${e.target.tagName.toLowerCase()}${e.target.id ? `#${sanitize(e.target.id, 40)}` : ''}` : ''}), {durationThreshold: 16});
    this.observe('resource', e => {
      if (e.initiatorType === 'fetch' || e.initiatorType === 'xmlhttprequest') {
        this.resources.push({start: e.startTime, path: cleanUrl(e.name), ms: e.duration, waitMs: e.responseStart > 0 ? e.responseStart - e.requestStart : null, kb: round(e.decodedBodySize / 1024), server: (e.serverTiming || []).map(t => `${t.name}=${round(t.duration)}`).join(' ')});
      }
    });
    this.mutations = new MutationObserver(records => {
      const into = this.current || this.outside;
      for (const record of records) into.mutations[record.type] += 1;
    });
    this.mutations.observe(document.documentElement, {subtree: true, childList: true, attributes: true, characterData: true});
    if (document.hidden) this.hidden.push({from: performance.now(), to: null});
    this.onVisibility = () => {
      if (document.hidden) this.hidden.push({from: performance.now(), to: null});
      else if (this.hidden.length && this.hidden[this.hidden.length - 1].to == null) this.hidden[this.hidden.length - 1].to = performance.now();
    };
    document.addEventListener('visibilitychange', this.onVisibility);
    this.restore.push(() => document.removeEventListener('visibilitychange', this.onVisibility));
    this.watchFetch();
    this.watchConsole();
    this.startProfiler();
    this.wrapEngine(rostrum);
  }

  startProfiler() {
    const Profiler = /** @type {any} */ (window).Profiler;
    if (!Profiler) {
      this.profilerState = {available: false, reason: 'this browser has no JS Self-Profiling API'};
      return;
    }
    try {
      this.profiler = new Profiler({sampleInterval: PROFILE_SAMPLE_MS, maxBufferSize: PROFILE_BUFFER});
      this.profilerState = {available: true, reason: '', sampleInterval: this.profiler.sampleInterval};
    } catch (error) {
      this.profilerState = {available: false, reason: `${error.name}: ${sanitize(error.message)} (the page needs the response header Document-Policy: js-profiling)`};
    }
  }

  watchFetch() {
    const original = window.fetch, recorder = this;
    window.fetch = function (input, init) {
      recorder.inflight += 1;
      return original.call(window, input, init).finally(() => {
        recorder.inflight -= 1;
      });
    };
    this.restore.push(() => {
      window.fetch = original;
    });
  }

  watchConsole() {
    for (const level of ['error', 'warn']) {
      const original = console[level];
      console[level] = (...args) => {
        if (this.messages.length < MESSAGES_KEEP) {
          const text = args.map(a => a instanceof Error ? a.stack || a.name : typeof a === 'string' ? a : typeof a).join(' ');
          this.messages.push({at: round(performance.now()), level, step: this.current ? this.current.name : null, text: sanitize(text, 600)});
        }
        original.apply(console, args);
      };
      this.restore.push(() => {
        console[level] = original;
      });
    }
  }

  /* each method of the engine parts and of the objects measures its calls, their total and own time and the longest one */
  wrapEngine(rostrum) {
    const targets = [['rostrum', rostrum], ...PARTS.map(name => [name, rostrum[name]])];
    const first = rostrum.section && rostrum.options.surfaces(rostrum.section)[0];
    if (first) targets.push(['object', rostrum.objectOf(first)]);
    const charts = /** @type {any} */ (window).ChartCore;
    for (const [name, owner] of targets) {
      const proto = owner && Object.getPrototypeOf(owner);
      if (!proto || proto === Object.prototype) continue;
      this.wrapAll(name, proto, Object.getOwnPropertyNames(proto).filter(key => key !== 'constructor'));
    }
    if (charts) this.wrapAll('charts', charts, Object.keys(charts));
  }

  wrapAll(name, holder, keys) {
    for (const key of keys) {
      const described = Object.getOwnPropertyDescriptor(holder, key);
      if (!described || typeof described.value !== 'function' || !described.writable) continue;
      const original = described.value, label = `${name}.${key}`, recorder = this;
      // a class is called with new, a plain wrapper would break it
      if (/^class\b/.test(Function.prototype.toString.call(original))) continue;
      holder[key] = function (...args) {
        const started = performance.now();
        recorder.depth.push(0);
        try {
          return original.apply(this, args);
        } finally {
          const spent = performance.now() - started, inner = recorder.depth.pop();
          if (recorder.depth.length) recorder.depth[recorder.depth.length - 1] += spent;
          recorder.count(label, spent, spent - inner);
        }
      };
      this.restore.push(() => {
        holder[key] = original;
      });
    }
  }

  count(label, spent, own) {
    const into = (this.current || this.outside).methods;
    const sum = into.get(label) || {calls: 0, ms: 0, selfMs: 0, maxMs: 0};
    sum.calls += 1;
    sum.ms += spent;
    sum.selfMs += own;
    if (spent > sum.maxMs) sum.maxMs = spent;
    into.set(label, sum);
  }

  begin(name, variant = '') {
    this.current = {name, variant, start: performance.now(), end: 0, methods: new Map(), mutations: {childList: 0, attributes: 0, characterData: 0}, notes: {}, error: null, focus: [document.hasFocus()]};
    this.steps.push(this.current);
    return this.current;
  }

  end() {
    if (this.current) {
      this.current.end = performance.now();
      this.current.focus.push(document.hasFocus());
    }
    this.current = null;
  }

  hiddenMs(from, to) {
    return round(this.hidden.reduce((sum, h) => sum + Math.max(0, Math.min(to, h.to ?? to) - Math.max(from, h.from)), 0));
  }

  async stop(failures) {
    this.running = false;
    restore(failures, 'cancel the recording frame', () => cancelAnimationFrame(this.frame));
    for (const {observer, take} of this.observers) {
      restore(failures, 'drain the performance observer', () => {
        for (const entry of observer.takeRecords()) take(entry);
      });
      restore(failures, 'disconnect the performance observer', () => observer.disconnect());
    }
    restore(failures, 'disconnect the mutation observer', () => this.mutations?.disconnect());
    for (const undo of this.restore.reverse()) restore(failures, 'remove diagnostic instrumentation', undo);
    if (!this.profiler) return null;
    try {
      return await this.profiler.stop();
    } catch (error) {
      console.error(`${wallClock()} rostrum: the profiler did not stop`, error);
      this.profilerState = {...this.profilerState, available: false, reason: `the profiler did not stop: ${error.name}: ${sanitize(error.message)}`};
      return null;
    }
  }
}

const methodTable = (methods, top = TOP) => [...methods].sort((a, b) => b[1].selfMs - a[1].selfMs).slice(0, top)
  .map(([fn, s]) => ({fn, calls: s.calls, ms: round(s.ms), selfMs: round(s.selfMs), maxMs: round(s.maxMs)}));

/* Runs the script on this table and returns the report
   scale shortens the steps, flightTabs picks the tabs, free records the person's own work in place of the script */
let recording = false;
export async function diagnose(rostrum, options = {}) {
  if (recording) throw new Error('A Rostrum diagnostic is already running');
  recording = true;
  try {
    return await measure(rostrum, options);
  } finally {
    recording = false;
  }
}

async function measure(rostrum, options) {
  const scale = options.scale ?? 1, ms = name => Math.max(50, MS[name] * scale), recorder = new Recorder(), {camera} = rostrum;
  const startedAt = wallClock(), started = performance.now(), startTab = rostrum.tab, pose = {x: camera.goalX, y: camera.goalY, h: camera.goalH};
  const steps = [], errors = [];
  const report = {kind: 'rostrum-diagnostic', version: VERSION, at: startedAt, page: cleanUrl(location.href), environment: null, engineBefore: engineState(rostrum)};
  report.environment = await environment(rostrum);
  const site = options.site?.();
  report.site = site == null ? null : JSON.parse(JSON.stringify(site, (_, value) => typeof value === 'string' ? sanitize(value) : value));

  // scale does not shorten how long the engine is waited for, a flight and its settling take their own time
  const quiet = async (most = MS.settleMost) => {
    const until = performance.now() + most;
    let calmSince = 0;
    while (performance.now() < until) {
      const calm = !rostrum.flight && rostrum.isCalm && recorder.inflight === 0;
      if (calm && !calmSince) calmSince = performance.now();
      if (!calm) calmSince = 0;
      if (calmSince && performance.now() - calmSince >= ms('quiet')) return true;
      await wait(50);
    }
    return false;
  };
  const during = async (span, each) => {
    const from = performance.now();
    for (;;) {
      const t = Math.min(1, (performance.now() - from) / span);
      each(t);
      if (t >= 1) return;
      await nextFrame();
    }
  };
  const visibleObject = () => {
    const section = rostrum.section;
    return section ? rostrum.options.surfaces(section).find(el => {
      const r = el.getBoundingClientRect();
      return r.width > 40 && r.height > 40 && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight;
    }) : null;
  };
  const pan = async span => {
    const x0 = camera.goalX, y0 = camera.goalY;
    await during(span, t => camera.follow(x0 + 900 * Math.sin(2 * Math.PI * t), y0 + 600 * (1 - Math.cos(2 * Math.PI * t)) / 2));
    camera.moveTo(x0, y0);
  };
  const variantStyle = css => {
    let style = document.getElementById(RECALL);
    if (!css) {
      if (style) style.remove();
      return;
    }
    if (!style) {
      style = document.createElement('style');
      style.id = RECALL;
      document.head.append(style);
    }
    style.textContent = css;
  };
  const sceneOn = on => {
    const scene = rostrum.scene;
    if (!rostrum.options.scene || !scene) return;
    if (!on && scene.gl) scene.stop();
    if (on && !scene.gl) scene.start();
  };

  const plan = [];
  const add = (name, variant, run) => plan.push({name, variant, run});
  if (options.free) add('free', '', () => wait(options.free));
  else {
    add('census', '', async () => {
      report.census = census();
    });
    add('idle', '', () => wait(ms('idle')));
    for (const variant of VARIANTS) {
      if (!variant.scene && !rostrum.options.scene) continue;
      // turning a variant on and off has its own steps, so the style recalculation and the start of the scene do not fall into the move
      add('enter', variant.name, async () => {
        variantStyle(variant.css);
        sceneOn(variant.scene);
        await nextFrame();
        await wait(ms('quiet'));
      });
      add('pan', variant.name, async () => {
        await pan(ms('pan'));
        await quiet(ms('open'));
      });
      add('zoom', variant.name, async () => {
        const cx = innerWidth / 2, cy = innerHeight / 2;
        await during(ms('zoom'), t => camera.zoomAt(cx, cy, CAMERA_F * (1 + 1.6 * Math.sin(Math.PI * t))));
        camera.zoomAt(cx, cy, CAMERA_F);
        await quiet(ms('open'));
      });
      add('menu-pan', variant.name, async () => {
        const el = visibleObject();
        if (!el) throw new Error('no object of the open tab lies in the frame, the menu was not opened');
        rostrum.tray.show(rostrum.objectOf(el));
        await wait(ms('open'));
        await pan(ms('menuPan'));
        rostrum.tray.closeAll();
        await quiet(ms('open'));
      });
      add('restore', variant.name, async () => {
        variantStyle('');
        sceneOn(true);
        await nextFrame();
        await wait(ms('quiet'));
      });
    }
    const flights = (options.flightTabs || rostrum.options.tabs).filter(tab => tab !== startTab && tab !== rostrum.options.workbench && rostrum.sectionOf(tab)).slice(0, 3);
    for (const tab of [...flights, startTab]) {
      add('flight', tab, async () => {
        const step = recorder.current, from = performance.now();
        rostrum.navigate(tab);
        while (rostrum.tab !== tab || rostrum.flight) {
          if (performance.now() - from > MS.flightMost) throw new Error(`the flight to ${tab} did not land in ${MS.flightMost} ms`);
          await wait(20);
        }
        step.notes.landMs = round(performance.now() - from);
        step.notes.settled = await quiet();
        step.notes.settleMs = round(performance.now() - from);
      });
    }
    add('redraw', startTab, async () => {
      const step = recorder.current, from = performance.now();
      await rostrum.redraw(rostrum.tab);
      step.notes.loaderMs = round(performance.now() - from);
      step.notes.settled = await quiet();
    });
    add('relayout', startTab, async () => {
      const times = [];
      for (let i = 0; i < 5; i++) {
        const from = performance.now();
        rostrum.collect();
        times.push(round(performance.now() - from));
        await nextFrame();
      }
      recorder.current.notes.collectMs = times;
    });
    add('scroll', startTab, async () => {
      const section = rostrum.section, scroller = section && [...section.querySelectorAll('*')].filter(el => {
        const s = getComputedStyle(el);
        return /(auto|scroll)/.test(s.overflowY) && el.scrollHeight > el.clientHeight + 50;
      }).sort((a, b) => b.scrollHeight - a.scrollHeight)[0];
      if (!scroller) throw new Error('no scrollable box in the open tab');
      const most = scroller.scrollHeight - scroller.clientHeight, at = scroller.scrollTop;
      recorder.current.notes.scrollPx = most;
      await during(ms('scroll'), t => {
        scroller.scrollTop = most * Math.sin(Math.PI * t);
      });
      scroller.scrollTop = at;
    });
    add('hover', startTab, async () => {
      const section = rostrum.section, chart = section && [...section.querySelectorAll('svg,canvas')].filter(el => {
        const r = el.getBoundingClientRect();
        return r.width * r.height > 20000 && r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth;
      }).sort((a, b) => b.getBoundingClientRect().width * b.getBoundingClientRect().height - a.getBoundingClientRect().width * a.getBoundingClientRect().height)[0];
      if (!chart) throw new Error('no chart lies fully in the frame of the open tab');
      const r = chart.getBoundingClientRect();
      recorder.current.notes.chart = chart.tagName.toLowerCase();
      await during(ms('hover'), t => {
        const x = r.left + 4 + (r.width - 8) * t, y = r.top + r.height * (0.5 + 0.3 * Math.sin(6 * Math.PI * t)), under = document.elementFromPoint(x, y) || chart;
        under.dispatchEvent(new MouseEvent('mousemove', {clientX: x, clientY: y, bubbles: true}));
      });
      chart.dispatchEvent(new MouseEvent('mouseleave', {clientX: 0, clientY: 0}));
      window.dispatchEvent(new MouseEvent('mousemove', {clientX: 1, clientY: 1}));
    });
    if (rostrum.settings) {
      add('settings', startTab, async () => {
        rostrum.settings.toggle(true);
        await wait(ms('open'));
        rostrum.settings.toggle(false);
        await quiet(ms('open'));
      });
    }
  }

  let trace, failed = false;
  const sceneStarted = !!rostrum.scene?.gl;
  try {
    recorder.start(rostrum);
    report.longAnimationFrames = recorder.loafSupported;
    for (const [index, item] of plan.entries()) {
      if (options.onProgress) options.onProgress({index, total: plan.length, name: item.variant ? `${item.name} · ${item.variant}` : item.name});
      const step = recorder.begin(item.name, item.variant);
      try {
        await item.run();
      } catch (error) {
        step.error = `${error.name}: ${sanitize(error.message)}`;
        errors.push({step: item.name, variant: item.variant, error: step.error, stack: sanitize(error.stack, 1500)});
      }
      recorder.end();
      steps.push(step);
    }
  } catch (error) {
    failed = true;
    throw error;
  } finally {
    const failures = [];
    restore(failures, 'remove the diagnostic style', () => variantStyle(''));
    restore(failures, 'restore the scene', () => sceneOn(sceneStarted));
    restore(failures, 'close the object menu', () => rostrum.tray.closeAll());
    restore(failures, 'restore the active tab', () => {
      if (rostrum.tab !== startTab) rostrum.navigate(startTab);
    });
    trace = await recorder.stop(failures);
    if (failures.length) {
      const cleanup = new AggregateError(failures, failures.map(error => error.message).join('\n'), {cause: failures[0]});
      if (!failed) throw cleanup;
      console.error(`${wallClock()} rostrum: diagnostic cleanup failed`, cleanup);
    }
  }
  report.profiler = recorder.profilerState;
  trace = cleanTrace(trace);
  if (!options.free) {
    await quiet();
    camera.moveTo(pose.x, pose.y, pose.h);
  }

  const interval = recorder.profilerState.sampleInterval || PROFILE_SAMPLE_MS;
  // the rhythm of the display comes from the idle frames, a free record has none and takes all frames of the pass
  const gapsOf = (from, to) => {
    const inside = recorder.frames.filter(t => t >= from && t <= to);
    return inside.slice(1).map((t, i) => t - inside[i]);
  };
  const idle = steps.find(step => step.name === 'idle');
  report.displayMs = round(framePeriod(idle ? gapsOf(idle.start, idle.end) : gapsOf(started, performance.now()))) || null;
  const period = report.displayMs || FRAME_MS;
  report.steps = steps.map(step => ({
    name: step.name,
    variant: step.variant,
    startMs: round(step.start - started),
    ms: round(step.end - step.start),
    error: step.error,
    notes: step.notes,
    hiddenMs: recorder.hiddenMs(step.start, step.end),
    focus: step.focus,
    frames: frameStats(recorder.frames, step.start, step.end, period),
    loaf: loafSummary(recorder.loafs, step.start, step.end),
    longTasks: {count: recorder.longTasks.filter(t => t.start >= step.start && t.start <= step.end).length, ms: round(recorder.longTasks.filter(t => t.start >= step.start && t.start <= step.end).reduce((s, t) => s + t.ms, 0))},
    mutations: step.mutations,
    methods: methodTable(step.methods, 25),
    requests: recorder.resources.filter(r => r.start >= step.start && r.start <= step.end).map(r => ({...r, start: round(r.start - started), ms: round(r.ms), waitMs: round(r.waitMs)})),
    profile: profileSummary(trace, step.start, step.end, interval, 25),
  }));
  report.variants = MOTION.map(name => {
    const rows = report.steps.filter(s => s.name === name), base = rows.find(s => s.variant === 'base');
    return {name, rows: rows.map(s => ({variant: s.variant, fps: s.frames.fps, p50Ms: s.frames.p50Ms, p95Ms: s.frames.p95Ms, maxMs: s.frames.maxMs, jankMs: s.frames.jankMs, loafMs: s.loaf.totalMs, stalls: s.loaf.stalls,
      p95VsBase: base && base.frames.p95Ms && s.frames.p95Ms ? round(s.frames.p95Ms / base.frames.p95Ms, 2) : null}))};
  });
  const all = {start: started, end: performance.now()};
  report.overall = {frames: frameStats(recorder.frames, all.start, all.end, period), loaf: loafSummary(recorder.loafs, all.start, all.end, 40), profile: profileSummary(trace, all.start, all.end, interval, 60)};
  const methods = new Map();
  for (const step of [...steps, recorder.outside]) {
    for (const [fn, s] of step.methods) {
      const sum = methods.get(fn) || {calls: 0, ms: 0, selfMs: 0, maxMs: 0};
      sum.calls += s.calls;
      sum.ms += s.ms;
      sum.selfMs += s.selfMs;
      sum.maxMs = Math.max(sum.maxMs, s.maxMs);
      methods.set(fn, sum);
    }
  }
  report.methods = methodTable(methods, 80);
  report.longestFrames = [...recorder.loafs].sort((a, b) => b.ms - a.ms).slice(0, LOAF_KEEP).map(e => ({...e, start: round(e.start - started), ms: round(e.ms), blocking: round(e.blocking), render: round(e.render), styleLayout: round(e.styleLayout), wait: round(waitOf(e)),
    scripts: e.scripts.map(s => ({...s, ms: round(s.ms), layout: round(s.layout), pause: round(s.pause)}))}));
  report.interactions = recorder.events.map(e => ({...e, start: round(e.start - started), ms: round(e.ms), delay: round(e.delay), processing: round(e.processing)}));
  report.requests = recorder.resources.map(r => ({...r, start: round(r.start - started), ms: round(r.ms), waitMs: round(r.waitMs)}));
  report.messages = recorder.messages;
  report.errors = errors;
  report.hiddenMs = recorder.hiddenMs(started, performance.now());
  report.engineAfter = engineState(rostrum);
  report.durationMs = round(performance.now() - started);
  report.trace = trace;
  return report;
}

// the words of the status line, a site gives its own through words
const RUN_WORDS = {
  noTable: 'Speed check: the table did not start, there is nothing to measure',
  waiting: 'Speed check: waiting for the table to calm down…',
  step: 'Speed check: step {step} of {total} · {name} · {hint}',
  still: 'do not touch the page',
  free: 'work as usual',
  saving: 'Speed check: saving the report…',
  done: 'Speed check done. ',
  stored: 'Speed check done, stored on the server: {path}. ',
  notStored: 'Speed check done, not stored on the server: {error}. ',
  download: 'Download {file}',
  close: 'Close',
  failed: 'Speed check failed: {error}',
};
// the table settles first and then stands this long, so the record does not begin with the tail of a loading
const RUN_REST_MS = 3000;

/* Runs the diagnostics in front of the person, a line over the frame names the current step
   The report goes to store(text) and is downloaded as a file, the return value is the report or null when the pass failed */
/**
 * @param {any} rostrum
 * @param {{free?: number, flightTabs?: string[], site?: () => any, store?: (text: string) => Promise<string>, name?: string,
 *   words?: Record<string, string>, rest?: number, report?: (what: string, error: any) => void}} [options]
 */
export async function runDiagnostic(rostrum, {free = 0, flightTabs, site, store, name = 'rostrum_diag', words = {}, rest = RUN_REST_MS,
  report = (what, error) => console.error(`${wallClock()} rostrum: ${what}`, error)} = {}) {
  const say = {...RUN_WORDS, ...words}, fill = (text, values) => text.replace(/\{(\w+)\}/g, (_, key) => String(values[key] ?? ''));
  const status = document.createElement('div');
  status.className = 'rostrum-diag';
  status.setAttribute('role', 'status');
  document.body.append(status);
  const show = text => {
    status.textContent = text;
  };
  if (!rostrum) {
    show(say.noTable);
    return null;
  }
  try {
    show(say.waiting);
    await rostrum.whenCalm();
    await wait(rest);
    const result = await diagnose(rostrum, {free, flightTabs, site,
      onProgress: ({index, total, name: step}) => show(fill(say.step, {step: index + 1, total, name: step, hint: free ? say.free : say.still}))});
    show(say.saving);
    const text = JSON.stringify(result), file = `${name}_${result.at.slice(0, 19).replace(/[-:]/g, '').replace('T', '_')}.json`;
    if (/\?[^?\s"\\]*=/.test(text)) throw new Error('The diagnostic report still contains address parameter values');
    let done = say.done;
    if (store) {
      try {
        done = fill(say.stored, {path: await store(text)});
      } catch (error) {
        report('diagnostic.store', error);
        done = fill(say.notStored, {error: error && error.message ? error.message : String(error)});
      }
    }
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([text], {type: 'application/json'}));
    link.download = file;
    link.textContent = fill(say.download, {file});
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'rostrum-button';
    close.dataset.rostrumLook = 'plate';
    close.textContent = say.close;
    close.addEventListener('click', () => {
      status.remove();
      URL.revokeObjectURL(link.href);
    });
    show(done);
    status.append(link, ' ', close);
    link.click();
    return result;
  } catch (error) {
    report('diagnostic', error);
    show(fill(say.failed, {error: `${error && error.name ? error.name : 'Error'}: ${error && error.message ? error.message : String(error)}`}));
    return null;
  }
}
