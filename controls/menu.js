/* A menu at a button, rows of words under a small head on the focus of the table, with no ground of its own
   For a choice that does not become the words of the button, a button that says its value is a select
   class rostrum-button with data-rostrum-look "notch" or "plate" picks the look of the button
   openMenu(anchor, {head, items, choose}) opens one from code, dressMenu(button, give) on every press of the button */
import {openPopup} from './popup.js';
import {esc} from '../lib/util.js';

/** @type {import('./popup.js').Popup | null} */
let open = null;

export function closeMenu() {
  if (open) open.close();
}

/** @param {HTMLElement} anchor @param {{head?: string, items: {id: string, label: string, mark?: string}[], choose: (id: string) => void}} menu */
export function openMenu(anchor, {head = '', items, choose}) {
  closeMenu();
  const box = document.createElement('div');
  box.className = 'rostrum-menu';
  box.setAttribute('role', 'menu');
  // the camera pulls focus to its words and leaves the press inside it to the menu
  box.dataset.rostrumPopup = '';
  box.dataset.rostrumHandsOff = '';
  box.innerHTML = (head ? `<div class="rostrum-menu-head">${esc(head)}</div>` : '') +
    // a row may carry its own colour (mark), its word is written in it
    items.map(row => `<button type="button" role="menuitem" data-id="${esc(row.id)}"${row.mark ? ` style="--rostrum-menu-mark:${esc(row.mark)};color:${esc(row.mark)}"` : ''}>${esc(row.label)}</button>`).join('');
  box.addEventListener('click', (/** @type {any} */ e) => {
    const row = e.target.closest('button');
    if (!row) return;
    closeMenu();
    choose(row.dataset.id);
  });
  const popup = openPopup(anchor, box, {gap: 6, follow: false, onScroll: 'close', wrap: true, closed: () => {
    box.remove();
    if (open === popup) open = null;
  }});
  open = popup;
  /** @type {any} */
  const first = box.querySelector('button');
  if (first) first.focus({preventScroll: true});
}

export function dressMenu(button, give) {
  button.setAttribute('aria-haspopup', 'menu');
  button.setAttribute('aria-expanded', 'false');
  button.addEventListener('click', () => {
    if (menuOpenAt(button)) closeMenu();
    else openMenu(button, give());
  });
}

export function menuOpenAt(anchor) {
  return !!open && open.anchor === anchor;
}
