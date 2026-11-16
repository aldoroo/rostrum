/* Decides when the table should get more or fewer pixels, from the gaps between the draws of one movement
   Slow frames are weighed against the others, so a movement where every second frame is late lowers the table as surely as a run of late ones
   The step down is taken from how late the frames were, one step should be enough
   Frames must be clearly fast for a long run before anything rises, frames between the two limits change nothing
   A rise that fails soon makes the next one wait twice as long, so the picture does not keep changing */
import {framePeriod} from './util.js';

const SLOW_MS = 30;
const SLOW_MS_LITE = 50;
// a slow frame adds one to the weight and any other frame takes this much away, at this weight the table goes down
const SLOW_RUN = 12;
const NOT_SLOW_BACK = 0.5;
// one step down keeps between this share and LOWER_STEP of the render scale
const LOWEST_STEP = 0.5;
// a frame of a movement that took this many rhythms of the display missed one, it adds one to a weight of its own and a frame on time takes ON_TIME_BACK away
// at MISSED_RUN the table is asked to move with fewer pixels, so about one frame in ten missed for a second of movement is enough
const MISSED_PERIODS = 1.5;
const MISSED_RUN = 12;
const ON_TIME_BACK = 0.1;
export const LOWER_STEP = 0.8;
const FAST_MS = 20;
const FAST_MS_LITE = 38;
// about five seconds of movement at 60 frames a second
const FAST_RUN = 300;
const FAST_RUN_MOST = 4800;
// a drop within this many frames of a rise means that rise was wrong
const TRIAL_FRAMES = 240;
// longer than this is a pause between two movements
const PAUSE_MS = 500;
// межі вище писані під екран на 60 кадрів за секунду
const BASE_PERIOD_MS = 1000 / 60;
// на частішому екрані межі стискаються лише до цієї частки, повільним там є кадр довший за 20 мс
const LEAST_SCALE = 2 / 3;
// рідше за 15 кадрів за секунду це вже не ритм екрана, далі межі не ростуть
const MOST_SCALE = 4;
// новий ритм екрана, що відрізняється менше, межі не міняє і в лог не йде
const SCALE_CHANGE = 0.1;

export class Pace {
  constructor() {
    this.slow = 0;
    // how many slow frames went into the weight and how long they were together
    this.late = 0;
    this.lateMs = 0;
    // the share of the render scale the last 'lower' asks to keep
    this.step = LOWER_STEP;
    // the weight of frames that missed the rhythm of the display while the camera moved, it lives through the pauses between movements
    this.missed = 0;
    this.fast = 0;
    this.needed = FAST_RUN;
    this.trial = 0;
    // ритм екрана в мілісекундах, 0 поки не виміряний, і в скільки разів він довший за 60 кадрів за секунду
    this.period = 0;
    this.scale = 1;
  }

  /* the scene calls this when a rise has really been made, the trial counts from there */
  rose() {
    this.trial = TRIAL_FRAMES;
    this.fast = 0;
  }

  /* Ритм екрана з проміжків між порожніми кадрами, коли стіл не малював
     Екран чи віддалений робочий стіл, що дає менше 60 кадрів за секунду, розтягує межі повільного й швидкого кадру разом із собою,
     інакше кожен його кадр рахувався б повільним і стіл сам собі знижував би чіткість
     Частіший екран межі стискає, але не далі LEAST_SCALE
     Повертає true, коли межі змінились */
  display(gaps) {
    const period = framePeriod(gaps);
    if (!period) return false;
    this.period = period;
    const scale = Math.min(MOST_SCALE, Math.max(LEAST_SCALE, period / BASE_PERIOD_MS));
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

  /* takes the gap before a draw and where the table stands, returns 'lower', 'lite', 'ease', 'raise', 'full' or null
     busy means a long task ran just now, atFloor and atTop are the ends of the render scale, mayLeaveLite is false when lite comes from the device
     moved means the draw before this gap was one of a moving camera, atEase that the table already moves with as few pixels as it may
     'ease' asks for fewer pixels on the move only, when frames miss the rhythm of the display without being slow */
  frame(gap, {busy = false, lite = false, atFloor = false, atTop = false, mayLeaveLite = false, moved = false, atEase = true} = {}) {
    if (gap <= 0) return null;
    if (gap >= PAUSE_MS || busy) {
      this.calm();
      return null;
    }
    if (this.trial > 0 && --this.trial === 0) this.needed = Math.max(FAST_RUN, this.needed / 2);
    const slowMs = (lite ? SLOW_MS_LITE : SLOW_MS) * this.scale, fastMs = (lite ? FAST_MS_LITE : FAST_MS) * this.scale;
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
      return !atFloor ? 'lower' : lite ? null : 'lite';
    }
    this.slow = Math.max(0, this.slow - NOT_SLOW_BACK);
    if (this.slow === 0) this.calm();
    const onTime = this.period ? Math.min(fastMs, this.period * MISSED_PERIODS) : fastMs;
    if (this.period && moved && gap > this.period * MISSED_PERIODS) {
      this.missed = Math.min(MISSED_RUN, this.missed + 1);
      if (this.missed >= MISSED_RUN && !atEase && !lite) {
        this.missed = 0;
        this.fast = 0;
        if (this.trial > 0) this.needed = Math.min(FAST_RUN_MOST, this.needed * 2);
        this.trial = 0;
        return 'ease';
      }
    } else if (moved) this.missed = Math.max(0, this.missed - ON_TIME_BACK);
    this.fast = gap <= onTime ? this.fast + 1 : 0;
    if (this.fast < this.needed) return null;
    this.fast = 0;
    if (lite && mayLeaveLite) return 'full';
    return atTop ? null : 'raise';
  }
}
