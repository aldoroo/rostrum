/* Decides when the lite table gets more or fewer pixels, from the gaps between the draws of one movement
   Slow frames are weighed against the others, the step down comes from how late they were
   A rise needs a long run of clearly fast frames, a rise that fails soon makes the next one wait twice as long */
import {FRAME_MS, framePeriod} from '../lib/util.js';

const SLOW_MS = 50;
// a slow frame adds one to the weight and any other frame takes this much away, at this weight the table goes down
const SLOW_RUN = 12;
const NOT_SLOW_BACK = 0.5;
// one step down keeps between this share and LOWER_STEP of the render scale
const LOWEST_STEP = 0.5;
export const LOWER_STEP = 0.8;
const FAST_MS = 38;
// about five seconds of movement at 60 frames a second
const FAST_RUN = 300;
const FAST_RUN_MOST = 4800;
// a drop within this many frames of a rise means that rise was wrong
const TRIAL_FRAMES = 240;
// longer than this is a pause between two movements
const PAUSE_MS = 500;
// the limits above are for a display of 60 frames a second, a faster one shrinks them no further than this share
const LEAST_SCALE = 2 / 3;
// under 15 frames a second it is not the display that is slow, the limits grow no further
const MOST_SCALE = 4;
// a display that differs by less than this leaves the limits alone and is not logged
const SCALE_CHANGE = 0.1;

export class Pace {
  constructor() {
    this.slow = 0;
    // how many slow frames went into the weight and how long they were together
    this.late = 0;
    this.lateMs = 0;
    // the share of the render scale the last 'lower' asks to keep
    this.step = LOWER_STEP;
    this.fast = 0;
    this.needed = FAST_RUN;
    this.trial = 0;
    // the time between two frames of the display in milliseconds, 0 until measured, and how many times longer it is than at 60 frames a second
    this.period = 0;
    this.scale = 1;
  }

  /* the scene calls this when a rise has really been made, the trial counts from there */
  rose() {
    this.trial = TRIAL_FRAMES;
    this.fast = 0;
  }

  /* The rhythm of the display from the gaps between empty frames
     A display slower than 60 frames a second stretches the limits with it, a faster one shrinks them down to LEAST_SCALE
     Returns true when the limits changed */
  display(gaps) {
    const period = framePeriod(gaps);
    if (!period) return false;
    this.period = period;
    const scale = Math.min(MOST_SCALE, Math.max(LEAST_SCALE, period / FRAME_MS));
    if (Math.abs(scale - this.scale) / this.scale <= SCALE_CHANGE) return false;
    this.scale = scale;
    this.calm();
    this.fast = 0;
    return true;
  }

  calm() {
    this.slow = 0;
    this.late = 0;
    this.lateMs = 0;
  }

  /* takes the gap before a draw and where the table stands, returns 'lower', 'raise', 'full' or null
     busy means a long task ran just now, atFloor and atTop are the ends of the render scale, mayLeaveLite is false when lite comes from the device */
  frame(gap, {busy = false, atFloor = false, atTop = false, mayLeaveLite = false} = {}) {
    if (gap <= 0) return null;
    if (gap >= PAUSE_MS || busy) {
      this.calm();
      return null;
    }
    if (this.trial > 0 && --this.trial === 0) this.needed = Math.max(FAST_RUN, this.needed / 2);
    const slowMs = SLOW_MS * this.scale, fastMs = FAST_MS * this.scale;
    if (gap > slowMs) {
      this.fast = 0;
      this.slow += 1;
      this.late += 1;
      this.lateMs += gap;
      if (this.slow < SLOW_RUN) return null;
      // the time of a draw goes with the number of pixels, so the scale that brings the late frames to a fast one is the root of the two times
      this.step = Math.min(LOWER_STEP, Math.max(LOWEST_STEP, Math.sqrt(fastMs / (this.lateMs / this.late))));
      this.calm();
      if (this.trial > 0) this.needed = Math.min(FAST_RUN_MOST, this.needed * 2);
      this.trial = 0;
      return atFloor ? null : 'lower';
    }
    this.slow = Math.max(0, this.slow - NOT_SLOW_BACK);
    if (this.slow === 0) this.calm();
    this.fast = gap <= fastMs ? this.fast + 1 : 0;
    if (this.fast < this.needed) return null;
    this.fast = 0;
    if (mayLeaveLite) return 'full';
    return atTop ? null : 'raise';
  }
}
