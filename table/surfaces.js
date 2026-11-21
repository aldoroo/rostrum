/* What lies on a tab as objects, the name an object is remembered under, and the figures that fit their cells */

/* The objects of a tab named by a selector, what matches is an object, a container that holds some is opened up, a visible child that holds none is an object of its own */
export function objectsOf(section, objects) {
  /** @type {HTMLElement[]} */
  const found = [];
  const walk = el => {
    for (const child of /** @type {HTMLElement[]} */ ([...el.children])) {
      if (getComputedStyle(child).display === 'none') continue;
      const seen = child.offsetWidth && child.offsetHeight;
      if (child.matches(objects)) {
        if (seen) found.push(child);
      } else if (child.querySelector(objects)) walk(child);
      else if (seen) found.push(child);
    }
  };
  walk(section);
  return found;
}

// the heading of an object is one of its own children, the words before its first element are its name
const OWN_HEAD = ':scope>:is(h1,h2,h3,summary)';

/* The stable name of an object, data-rostrum-name, else its id, else the words of its own heading
   Without any of them the object is not remembered */
export function ownKeyOf(el) {
  if (el.dataset.rostrumName) return el.dataset.rostrumName;
  if (el.id) return el.id;
  const head = el.querySelector(OWN_HEAD);
  const words = head && [...head.childNodes].find(n => n.nodeType === Node.TEXT_NODE && n.textContent.trim());
  return words ? words.textContent.trim() : '';
}

// a figure never shrinks below this share of its own size
const READING_LEAST = 0.62;
// how far a figure may step over the rim of its cell when fx.reading says nothing
export const READING_ROOM = 10;

/* A big figure may step over the rim of its cell by room pixels, beyond that its size gives way
   All measures come before all writes, a write between them would lay the page out for each cell */
export function fitReadings(section, rostrum) {
  const {reading} = rostrum.options.fx, room = reading.room ?? READING_ROOM;
  if (room === false) return;
  const range = document.createRange(), k = rostrum.camera.scale, fits = [];
  for (const cell of /** @type {HTMLElement[]} */ ([...section.querySelectorAll(reading.cell)])) {
    const v = /** @type {HTMLElement | null} */ (cell.querySelector(reading.value));
    if (!v || !v.textContent) continue;
    range.selectNodeContents(v);
    const size = parseFloat(getComputedStyle(v).fontSize), keep = !v.dataset.rostrumSize && !v.style.fontSize;
    const owner = /** @type {HTMLElement | null} */ (cell.closest('.rostrum-on-table')), zoom = owner ? rostrum.objectOf(owner).zoom : 1;
    const base = parseFloat(v.dataset.rostrumSize) || size, natural = range.getBoundingClientRect().width * k * base / size / zoom;
    const width = cell.clientWidth - parseFloat(getComputedStyle(cell).paddingLeft) + room;
    fits.push({v, size, base, keep, want: natural > width ? Math.max(READING_LEAST, width / natural) * base : base});
  }
  for (const {v, size, base, keep, want} of fits) {
    if (keep) v.dataset.rostrumSize = String(size);
    if (Math.abs(want - size) > 0.25) v.style.fontSize = want === base ? '' : `${want}px`;
  }
}
