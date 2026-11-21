/* The original of a picture over the table with its name and a line of notes under it
   A press or Escape closes it, the arrows ask for the neighbour
   enlargeButton(label) is the markup of the button at the corner of a .rostrum-picture */
import {esc} from '../lib/util.js';

const ENLARGE = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true">' +
  '<path d="M9.5 2.5h4v4M13.5 2.5 9 7M6.5 13.5h-4v-4M2.5 13.5 7 9"/></svg>';

export const enlargeButton = (label = 'Enlarge') => `<button type="button" class="rostrum-picture-enlarge" aria-label="${esc(label)}">${ENLARGE}</button>`;

export class PictureView {
  /** @param {{step?: null | ((direction: number) => void), closed?: null | (() => void)}} [options] step(1 or -1) is asked for the neighbour by the arrows, closed() is called when the picture leaves */
  constructor({step = null, closed = null} = {}) {
    this.step = step;
    this.closed = closed;
    this.open = false;
    this.el = document.createElement('div');
    this.el.className = 'rostrum-gallery-view';
    this.el.hidden = true;
    this.el.dataset.rostrumHandsOff = '';
    this.el.innerHTML = '<img alt=""><div class="rostrum-gallery-name"></div><div class="rostrum-gallery-note"></div>';
    document.body.append(this.el);
    this.abort = new AbortController();
    const {signal} = this.abort;
    this.el.addEventListener('click', () => this.close(), {signal});
    document.addEventListener('keydown', e => {
      if (!this.open) return;
      if (e.key === 'Escape') this.close();
      else if (e.key === 'ArrowRight' && this.step) this.step(1);
      else if (e.key === 'ArrowLeft' && this.step) this.step(-1);
      else return;
      e.preventDefault();
      e.stopPropagation();
    }, {capture: true, signal});
  }

  /** @param {{src: string, name?: string, note?: string}} picture note is markup of a line under the name */
  show({src, name = '', note = ''}) {
    /** @type {any} */
    const image = this.el.querySelector('img');
    // the original fills the room over the table whatever its own size, the name stays right under it
    image.onload = () => {
      const room = this.el.getBoundingClientRect(), scale = Math.min((room.width - 68) / image.naturalWidth, (room.height - 150) / image.naturalHeight);
      image.style.width = `${Math.round(image.naturalWidth * scale)}px`;
      image.style.height = `${Math.round(image.naturalHeight * scale)}px`;
    };
    image.style.width = image.style.height = '';
    image.src = src;
    this.el.querySelector('.rostrum-gallery-name').textContent = name;
    this.el.querySelector('.rostrum-gallery-note').innerHTML = note;
    this.el.hidden = false;
    this.open = true;
  }

  close() {
    if (!this.open) return;
    this.open = false;
    this.el.hidden = true;
    if (this.closed) this.closed();
  }

  stop() {
    this.abort.abort();
    this.el.remove();
  }
}
