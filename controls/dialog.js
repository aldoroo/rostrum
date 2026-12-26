/* A question or a message in the middle of the frame, a modal dialog above everything on the table
   askDialog({title, text, yes, no, tone}) resolves to true when the answer that acts is pressed
   tellDialog({title, text, close, tone}) resolves when the message is closed
   Escape and a press on the table around the dialog leave it without the act, the focus opens on the button that leaves
   The wheel over an open dialog moves its long text and nothing under it
   class rostrum-dialog gives the same look to a dialog of the page */
import {closePopup} from './popup.js';
import {esc, reducedMotion, targetOf} from '../lib/util.js';

const RISE_MS = 160;
let made = 0;

const still = () => reducedMotion() || document.documentElement.hasAttribute('data-rostrum-calm');

/** @param {MouseEvent} e @param {HTMLElement} box */
const beyond = (e, box) => {
  const r = box.getBoundingClientRect();
  return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
};

/** @param {{title?: string, text: string, tone?: string, buttons: {id: string, label: string, look: 'key' | 'marks', tone?: string}[], first: string}} dialog
 *  @returns {Promise<string>} the id of the pressed button, an empty string for Escape or a press around the dialog */
function stand({title = '', text, tone = '', buttons, first}) {
  const box = document.createElement('dialog'), name = `rostrum-dialog-${++made}`;
  box.className = 'rostrum-dialog';
  box.setAttribute('role', 'alertdialog');
  if (tone) box.dataset.rostrumTone = tone;
  if (title) box.setAttribute('aria-labelledby', `${name}-head`);
  box.setAttribute('aria-describedby', `${name}-text`);
  box.innerHTML = (title ? `<h2 class="rostrum-dialog-head" id="${name}-head">${esc(title)}</h2>` : '') +
    `<p class="rostrum-dialog-text" id="${name}-text">${esc(text)}</p>` +
    `<div class="rostrum-dialog-acts">${buttons.map(b => `<button type="button" class="rostrum-button" data-rostrum-look="${b.look}" data-id="${esc(b.id)}"${b.tone ? ` data-rostrum-tone="${esc(b.tone)}"` : ''}>${esc(b.label)}</button>`).join('')}</div>`;
  const words = /** @type {HTMLElement} */ (box.querySelector('.rostrum-dialog-text'));
  return new Promise(resolve => {
    // a press that begins and ends on the dimmed table closes the dialog, one that ends a selection of its words does not
    let around = false;
    box.addEventListener('pointerdown', e => {
      around = targetOf(e) === box && beyond(e, box);
    });
    box.addEventListener('click', e => {
      const button = /** @type {HTMLElement | null} */ (/** @type {Element} */ (targetOf(e)).closest('button[data-id]'));
      if (button) box.close(button.dataset.id);
      else if (around && targetOf(e) === box && beyond(e, box)) box.close('');
    });
    // the keys of the page and of the table stay asleep under the dialog, Escape is closed by the browser itself
    box.addEventListener('keydown', e => e.stopPropagation());
    box.addEventListener('wheel', e => {
      e.stopPropagation();
      const room = e.deltaY > 0 ? words.scrollHeight - words.clientHeight - words.scrollTop : words.scrollTop;
      // long words under the cursor are scrolled by the browser, everything else stays where it is, the zoom of the camera too
      if (!e.ctrlKey && words.contains(/** @type {Node} */ (targetOf(e))) && room > 1) return;
      e.preventDefault();
    }, {passive: false});
    box.addEventListener('close', () => {
      box.remove();
      resolve(box.returnValue);
    }, {once: true});
    // a list open on the table closes, the dialog stands above everything
    closePopup();
    document.body.append(box);
    box.showModal();
    /** @type {HTMLElement} */ (box.querySelector(`button[data-id="${first}"]`)).focus({preventScroll: true});
    if (!still()) box.animate([{opacity: 0, translate: '0 10px'}, {opacity: 1, translate: '0 0'}], {duration: RISE_MS, easing: 'cubic-bezier(.2,.8,.2,1)'});
  });
}

/** A question before an act: the button that acts and the one that leaves
 *  @param {{title?: string, text: string, yes: string, no: string, tone?: 'danger'}} question tone: danger turns the button that acts red
 *  @returns {Promise<boolean>} true for the button that acts; false for the other one, Escape or a press around the dialog */
export function askDialog({title, text, yes, no, tone}) {
  return stand({title, text, tone, buttons: [{id: 'no', label: no, look: 'marks'}, {id: 'yes', label: yes, look: 'key', tone}], first: 'no'}).then(id => id === 'yes');
}

/** A message with one button that closes it
 *  @param {{title?: string, text: string, close: string, tone?: 'danger'}} message tone: danger turns the title red
 *  @returns {Promise<void>} */
export function tellDialog({title, text, close, tone}) {
  return stand({title, text, tone, buttons: [{id: 'close', label: close, look: 'key'}], first: 'close'}).then(() => undefined);
}
