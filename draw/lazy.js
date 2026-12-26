/* Work a site spreads over frames while the camera moves
   On the move one piece runs after a frame on time and the next waits in proportion to its cost, at rest several share a frame */

// on the move the next piece waits this many times as long as the last piece took
const MOVING_PACE = 2;
// a frame later than this was late, what follows waits for one on time
const LATE_FRAME_MS = 22;
// at rest pieces run until this much of the frame is used, nothing moves then and held content is not visible yet
const REST_SLICE_MS = 24;
// a frame that has not come this long after it was asked for is not coming: the window is covered or shown nowhere while
// the page still counts as visible, and the answers that wait for a turn must still land
const NO_FRAME_MS = 300;

export class Lazy {
  /** @param {import('../index.js').Rostrum} rostrum */
  constructor(rostrum) {
    this.rostrum = rostrum;
    /** @type {{key: any, run: Function}[]} */
    this.queue = [];
    /** @type {Function[]} */
    this.waiting = [];
    this.frame = 0;
    this.noFrame = 0;
    this.nextAt = 0;
    this.started = 0;
    this.frameStart = 0;
    this.running = false;
    this.stopped = false;
    this.pieces = new MessageChannel();
    this.pieces.port1.onmessage = ({data}) => {
      if (data === 'measure') this.measured();
      else this.piece();
    };
    // a page that gets hidden gets no more frames, what waits for one goes on without it
    rostrum.listen(document, 'visibilitychange', () => {
      if (!document.hidden || !this.frame) return;
      cancelAnimationFrame(this.frame);
      clearTimeout(this.noFrame);
      this.frame = 0;
      this.wake();
    });
  }

  /* the table closes: what still waits runs now in its order, whoever was promised a turn gets it, and nothing waits after that */
  stop() {
    cancelAnimationFrame(this.frame);
    clearTimeout(this.noFrame);
    this.pieces.port1.close();
    this.stopped = true;
    for (const {run} of this.queue.splice(0)) this.run(run);
    for (const done of this.waiting.splice(0)) done();
  }

  get busy() {
    return this.running || this.queue.length > 0;
  }

  /* nothing has to wait: the camera rests and the queue is empty, or the table is closed */
  get free() {
    return this.stopped || (this.rostrum.isCalm && !this.busy);
  }

  run(work) {
    try {
      work();
    } catch (error) {
      this.rostrum.report('lazy', error);
    }
  }

  /* a promise for a turn, the code after the await runs as a piece and is measured the same way */
  turn() {
    if (this.free) return Promise.resolve();
    return new Promise(resolve => this.add(null, resolve));
  }

  /* queues a piece of drawing, new work for a waiting key keeps its place in the queue and replaces the old work */
  later(key, work) {
    if (this.free) {
      work();
      return;
    }
    const known = this.queue.find(item => item.key === key);
    if (known) known.run = work;
    else this.add(key, work);
  }

  drained() {
    if (this.stopped || !this.busy) return Promise.resolve();
    return new Promise(resolve => this.waiting.push(resolve));
  }

  add(key, run) {
    this.queue.push({key: key === null ? {} : key, run});
    if (!this.running) this.wake();
  }

  get grounded() {
    const {flight} = this.rostrum;
    return !!flight && !!flight.waits;
  }

  /* a hidden page gets no frames and its answers must still land */
  wake() {
    if (this.frame || this.grounded || this.running || !this.queue.length || this.stopped) return;
    if (document.hidden) {
      this.pieces.port2.postMessage('piece');
      return;
    }
    const tick = now => {
      const before = this.frameStart, limit = Math.max(LATE_FRAME_MS, (this.rostrum.scene?.pace?.period || 0) * 1.25);
      this.frameStart = now;
      if (before && now - before > limit && !this.rostrum.isCalm) {
        this.frame = requestAnimationFrame(tick);
        return;
      }
      clearTimeout(this.noFrame);
      this.frame = 0;
      this.pieces.port2.postMessage('piece');
    };
    this.frame = requestAnimationFrame(tick);
    this.noFrame = setTimeout(() => {
      if (!this.frame) return;
      cancelAnimationFrame(this.frame);
      this.frame = 0;
      this.frameStart = performance.now();
      this.pieces.port2.postMessage('piece');
    }, NO_FRAME_MS);
  }

  piece() {
    if (!this.queue.length || this.grounded || this.running) return;
    if (!document.hidden && !this.rostrum.isCalm && performance.now() < this.nextAt) {
      this.wake();
      return;
    }
    const {run} = this.queue.shift();
    this.running = true;
    this.started = performance.now();
    this.run(run);
    // the code after an awaited turn runs before this message comes
    this.pieces.port2.postMessage('measure');
  }

  measured() {
    this.running = false;
    const now = performance.now(), calm = this.rostrum.isCalm;
    this.nextAt = now + (now - this.started) * MOVING_PACE;
    if (this.queue.length) {
      if (calm && now - this.frameStart < REST_SLICE_MS) this.pieces.port2.postMessage('piece');
      else this.wake();
      return;
    }
    for (const done of this.waiting.splice(0)) done();
  }
}
