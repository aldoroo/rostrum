/* A ground at an edge of the frame, a band dark at the edge and clear towards the table, so a rail or a title reads over the table
   addGround(options, host) returns the element, set(options) changes it later, remove() takes it away
   It goes into the body, or into host when the head of the page lives in a layer of its own */

const DEFAULTS = {
  // the edge of the frame the band lies along, 'bottom' or 'top'
  edge: 'bottom',
  // how far the band reaches into the frame, px
  size: 84,
  // how dark it is at the edge, 0 to 1
  strength: 0.94,
  // the share of the band that stays at full strength before it starts to clear, 0 to 1
  reach: 0.42,
  // the colour of the dark
  color: 'oklch(6% 0.01 240)',
  // it lies under the rail and the title of the frame and over the table
  z: 5,
};

/** @param {Partial<typeof DEFAULTS>} [options] @param {HTMLElement} [host] */
export function addGround(options = {}, host = document.body) {
  /** @type {any} */
  const el = document.createElement('div');
  el.className = 'rostrum-ground';
  el.setAttribute('aria-hidden', 'true');
  let now = {...DEFAULTS};
  el.set = (/** @type {Partial<typeof DEFAULTS>} */ next = {}) => {
    now = {...now, ...next};
    el.dataset.edge = now.edge === 'top' ? 'top' : 'bottom';
    el.style.setProperty('--rostrum-ground-size', `${now.size}px`);
    el.style.setProperty('--rostrum-ground-strength', `${Math.max(0, Math.min(1, now.strength)) * 100}%`);
    el.style.setProperty('--rostrum-ground-reach', `${Math.max(0, Math.min(1, now.reach)) * 100}%`);
    el.style.setProperty('--rostrum-ground-color', now.color);
    el.style.zIndex = String(now.z);
    return el;
  };
  el.set(options);
  host.append(el);
  return el;
}
