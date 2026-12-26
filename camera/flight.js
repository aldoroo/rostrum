/* A flight is the camera rising over the one table and coming down at another tab
   Both tabs stay on the table on the way, tabs in between show only the light of their objects */
import {reducedMotion} from '../lib/util.js';

const PEAK_TILT = 11 * Math.PI / 180;
const STALLED_MS = 650;

const smooth = t => t * t * t * (t * (6 * t - 15) + 10);

/* sine squared starts and ends every quantity at zero speed */
export function flightPath(start, goal) {
  const way = Math.hypot(goal.x - start.x, goal.y - start.y), lift = Math.min(4.2, 1.5 + way / 5200), tilted = start.tilt || 0;
  const path = t => {
    const e = smooth(t), arc = Math.sin(Math.PI * t) ** 2;
    return {x: start.x + (goal.x - start.x) * e, y: start.y + (goal.y - start.y) * e, h: (start.h + (goal.h - start.h) * e) * (1 + (lift - 1) * arc), tilt: PEAK_TILT * arc + tilted * (1 - e)};
  };
  return {path, duration: Math.min(2300, 1300 + way * 0.04)};
}

/* show() brings the tab in front
   A tab drawn before shows its contents only at the landing, drawing them in the air costs frames */
export function fly(rostrum, from, to, show) {
  const {camera} = rostrum, start = {x: camera.x, y: camera.y, h: camera.h, tilt: camera.tilt};
  camera.remember(from);
  if (!rostrum.flightOn || reducedMotion()) {
    show();
    camera.placeAt(to);
    camera.apply();
    rostrum.collect();
    return;
  }
  rostrum.trace('flight.start', `${from}>${to}`);
  const goal = camera.of(to), {path, duration} = flightPath(start, goal);
  const there = rostrum.sectionOf(to), known = !!there && there.classList.contains('rostrum-loaded');
  const flight = {from, to, endsAt: performance.now() + duration, waits: known};
  rostrum.flight = flight;
  // no hover during a flight, hit tests and tips would cost frames
  rostrum.plane.style.pointerEvents = 'none';
  show();
  rostrum.neighbours.refresh();
  rostrum.collect();
  // what waits at the goal is drawn as the camera lands
  rostrum.igniteAt(goal);
  if (known) for (const el of rostrum.seenFrom(goal, to)) rostrum.fx.strike(el);
  let timer = 0;
  const watch = frame => {
    timer = setTimeout(() => {
      if (rostrum.flight !== flight) return;
      if (camera.travelling !== frame) watch(camera.travelling);
      else {
        rostrum.trace('flight.noFrames', to);
        camera.land();
      }
    }, STALLED_MS);
  };
  camera.travel(path, duration, () => {
    clearTimeout(timer);
    rostrum.flight = null;
    rostrum.plane.style.pointerEvents = '';
    if (rostrum.abort.signal.aborted) return;
    rostrum.lastMoved = 0;
    rostrum.landed();
    rostrum.lazy.wake();
    rostrum.trace('flight.end', to);
    rostrum.neighbours.refresh();
    rostrum.collect();
  });
  watch(camera.travelling);
}
