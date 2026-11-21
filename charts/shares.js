/* Shares of one whole as marks whose size and colour both say the share
   shareColumns() is the small form for a table row, shareRows() the full form with names, figures and bars
   Marks of both forms carry the same data-rostrum-part, so unfold.js turns a column into its bar
   shares is [{name, share, key}], a share runs from 0 to 1 */
import {esc} from '../lib/util.js';

const shareOf = s => Math.max(0, Math.min(1, Number(s.share) || 0));
const keyOf = (s, i) => String(s.key ?? s.name ?? i);
const mark = (s, i) => `<i data-rostrum-part="share:${esc(keyOf(s, i))}" style="--share:${shareOf(s).toFixed(4)}"></i>`;

/** @param {any[]} shares @param {{digits?: number, tip?: boolean}} [options] digits of a figure in the tip, tip: false leaves the tip out */
export function shareColumns(shares, {digits = 3, tip = true} = {}) {
  const said = tip ? ` title="${esc(shares.map(s => `${s.name} ${shareOf(s).toFixed(digits)}`).join('\n'))}"` : '';
  return `<span class="rostrum-shares rostrum-share-columns" role="img"${said}>${shares.map(mark).join('')}</span>`;
}

/** @param {any[]} shares @param {{digits?: number}} [options] digits of a figure */
export function shareRows(shares, {digits = 4} = {}) {
  const lead = shares.reduce((best, s, i) => (best < 0 || shareOf(s) > shareOf(shares[best]) ? i : best), -1);
  return `<div class="rostrum-shares rostrum-share-rows">${shares.map((s, i) =>
    `<span class="rostrum-share-name" data-rostrum-part="share-name:${esc(keyOf(s, i))}"${i === lead ? ' data-lead' : ''}>${esc(s.name)}</span>` +
    `<span class="rostrum-share-figure" data-rostrum-part="share-figure:${esc(keyOf(s, i))}"${i === lead ? ' data-lead' : ''}>${shareOf(s).toFixed(digits)}</span>` +
    `<span class="rostrum-share-bar">${mark(s, i)}</span>`).join('')}</div>`;
}
