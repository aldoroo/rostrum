# Rostrum

Rostrum turns a web page into a pannable, zoomable workspace. Each block of the page becomes an object on a softly lit table, viewed through a camera. Visitors drag to pan, zoom out for an overview and fly between tabs. They can move, resize and pin objects, and the browser remembers their layout.

It's plain JavaScript with no dependencies and no build step. The page is still regular HTML, so text selection, forms and screen readers work as usual.

**Building an app?** Start with the [standard workspace](#standard-workspace). It connects the top tab rail, table switcher, calendar filters, chart, scrollable log and bottom jump bar in one [working example](demo/workspace.html).

**Live demo:** [aldoroo.github.io/rostrum](https://aldoroo.github.io/rostrum/) (the site itself is built with Rostrum)

![The demo page with its objects on the table](demo/rostrum.png)

The name comes from the rostrum camera, a film camera mounted above a table to shoot flat artwork.

## Features

### Camera and navigation

- Pan by dragging, with the mouse wheel or with the arrow keys. Zoom with Ctrl + wheel. Camera motion is spring-based, so it always feels smooth.
- All tabs live on one surface. Click a tab to fly to it, or just pan over.
- A minimap of the current tab appears at the left edge of the screen, or when you press M.
- A page can have several tables. Each one remembers the tab and camera position you left it at.
- The tab bar sits at the bottom, or at the top next to the title.
- An optional jump bar lists the objects on the current tab and takes you to any of them.

### Objects

- Every object has a menu: move, resize, scale, pin to the viewport, copy to the workbench, reset.
- An object moved by hand stays where it was put, and the table never moves other objects out of its way: an object nobody moved keeps its place, even when one is put down over it. An object partly covered keeps its menu, the menu button comes up over the neighbour at the covered rim.
- A height set by a visitor grows with the object's content. If the content outside its scrollable area gets taller later, for example a new heading or another row of readings, the object gets taller by the same amount, so nothing ends up hidden behind a scrollbar. Rows added inside the scrollable area still scroll.
- Layouts are saved in the browser, and visitors can save and restore named snapshots. Narrow screens get a layout of their own.
- The workbench is a scratch tab for collecting copies of objects from other tabs. The copies stay live.

### Images

- A gallery with grid and list views, pagination and a thumbnail size slider.
- Multi-select by click, drag or Shift-click, or select everything across all pages. A bulk action bar shows your own actions for the selection.
- Per-image menus, status badges and breakdown bars on hover.
- A lightbox with captions and arrow-key navigation.

### Tables and lists

- Pagination with a page-size picker and a jump-to-page field.
- Expandable rows: a table row opens into a detail card in place, and shared elements animate between the two.
- Proportion bars, in a compact form for table cells and a full form with labels.
- Toggle filters with counts, an autocomplete field for exact values, and a text filter bar with saved presets.

### Buttons and form controls

Rostrum restyles your native inputs and leaves them in the DOM, so their values, events and accessibility keep working.

- Buttons in three looks: `key` for the main action (lit glass), `marks` for secondary actions (corner brackets that close into a frame on hover) and `line` for quiet text actions (a word with a short hairline before it that rises and lights on hover; a latched one also casts light under the word). Each has a danger tone, a small size, a latched state (`aria-pressed`) and a busy state (`aria-busy`), whose light takes `--rostrum-busy-period` (2.2s by default) to cross the button.
- Toggle switches in nine looks: a sliding `track`, an indicator `lamp`, a `check` box, a five-bar `bars` cell, a cursor on a `rail`, a `dial` with a needle, an ON/OFF `readout`, a `beacon` in a sight and a `core` of light between brackets.
- Range inputs become sliders. The default look, `lens`, is a ruler with a lens that rides on the value and spreads the marks and numbers under it, so you can read the values next to it. `shape` lays the slider over the distribution of the data it filters: give it counts of equal bins in `data-rostrum-shape`, and it lights and counts what the cut keeps (above it, or below with `data-rostrum-keep="below"`) and previews another cut under the pointer. Its bars grow as the square root of the count, or as its logarithm with `data-rostrum-log`, for histograms where the smallest bars are thousands of times shorter than the tallest. Give one bin for every step of the slider and the count is exact at every place it stops; bins finer than the pixels are joined into bars for drawing. `scale` is a plain ruler with the value right over its needle; `data-rostrum-numbers` writes the numbers of the scale under it and `data-rostrum-ticks` sets how many marks stand between the ends. `lens`, `shape` and `scale` with `data-rostrum-input` get a field where you type the number, as wide as the longest number of the slider. `meter` and `strip` are simpler looks. A dual-handle range takes the same looks; its lens sits on the handle you are moving or pointing at, and its shape counts what lies between the handles.
- Dropdowns with built-in search for long lists. Multi-selects get Select all, Clear and Invert, and with `data-rostrum-join` a switch that says whether any picked choice is enough or every one must hold. Lists open out of their button and fold back into it when they close. While a list is open, the wheel over it scrolls only its rows: the page behind stays put, even when the rows have reached their end or the pointer rests on the search field.
- A segmented control with a sliding indicator, as an underline, a glass plate or corner marks. It can remember the last choice.
- A dropdown menu for buttons, as plain rows, in brackets or on a hairline. While it is open, its button stays lit and glows on the side the menu opened from. Bracketed lists open their frame first and then their rows, the way they close in reverse; lists on a hairline grow the hairline out of their button. A list that is still folding when another opens folds twice as fast under it.
- Scrollbars that Rostrum draws over the browser's own scrollbar, which stays invisible and still handles dragging and clicks. Every box that scrolls on the table gets `fill` by default: a glass vessel the length of the box that fills with light as you scroll down; the light pours after the scroll and settles, and you can press, drag or turn the wheel on it to scroll. `capsule` is a vessel the size of a thumb that runs down the track and fills on its way. `gauge` marks each screen of content on the track, `beam` is a thin line of light that leaves a trail when you scroll fast, `rail` is a hairline track with a glass thumb and `ticks` a scale with a lit needle. Add `quiet` to any look (`data-rostrum-scroll="gauge quiet"`) to show the bar only under the pointer and while the box scrolls. `hair` keeps the browser's thin bar and `none` hides it. The browser's scrollbar keeps one width, so pointing at a box never shifts its content. Under a drawn bar Rostrum holds `scrollbar-width` and `scrollbar-color` of the box whatever the page set, since either makes Chromium draw its own bar under the drawn one. The table looks for such boxes only where something changed: an object laid out for the first time or changed in size, an element added or shown. A box that comes to scroll without either gets its bar when the pointer first comes over it. Boxes that fill with data later, such as a table loaded after the page opens, are best named in the `scrolls` selector of `controls`: they get their bar as soon as they or their object change, before the data come.
- A date range picker with a calendar and time-of-day sliders.

### Charts

- Helpers for hand-drawn SVG and canvas charts: scales, ticks, legends, axes, hit testing and tooltips.
- Glass-style bars and box plots.
- A sight that stands over a mark of a canvas chart, four diagonal ticks and a faint ring around a free centre, so the mark keeps its own shape and colour.
- Animated transitions when the data changes.
- SVG `<title>` elements become point labels.

### Popups and tooltips

- Menus and tooltips have no background panel. Rostrum blurs the content around their text instead.
- Popups open with a short animation and their text is typed out. Both can be turned off in the settings.
- Native `title` attributes are shown as styled tooltips.
- Questions and messages open as a modal dialog in the middle of the frame. Escape or a click outside it cancels, and the table stays still while it is open.

### Loading

- Content appears in stages: first the outline, then shapes, then text. Numbers animate into place.
- A tab starts loading its data as you approach it and is shown once the data is ready.
- Objects show a loading indicator while a refresh the visitor asked for is in progress.

### Performance

- Panning doesn't repaint page content.
- The WebGL background renders less often than the display refreshes and is reprojected in between.
- Resolution drops automatically on slow machines. Phones and machines without a GPU get a lite mode.
- A built-in profiler produces a JSON report of what is slow on a given machine.

### Accessibility

- Object menus are available from the keyboard (Shift+F10), and so are moving and resizing.
- Rostrum respects `prefers-reduced-motion` and Windows high contrast mode.
- With the custom elements, tabs and objects are exposed to screen readers as named regions and groups.

## Try it locally

Browsers don't load ES modules from `file://`, so start any static server in this folder:

```bash
python -m http.server 8090
```

Then open `http://localhost:8090/demo/`. For a tour of every part in all its variants and states, each labelled with its name in the code, open `http://localhost:8090/demo/showcase.html`.

## Standard workspace

Use the [workspace template](demo/workspace.html) for a new desktop app. Run the server above and open [the local workspace](http://localhost:8090/demo/workspace.html). Copy [the HTML](demo/workspace.html), [page styles](demo/workspace.css) and [initialization](demo/workspace.js) together. Keep the relative paths to Rostrum or adjust the imports and both script URLs. The example runs on generated visitor counts and needs no backend.

Try it first. On **Overview**, click the graph between the dates and choose **Last 7 days**. Pick **Side door**. Move the pointer to the bottom edge and choose **Top days**. Open **Daily log**, then switch halls at the upper right. Switch back to return to the log. **Edit filters** takes you back to the calendar.

### Where things go

These are the conventions of the template. The host page supplies the header, navigation choices, filters and data. Rostrum handles the camera, objects, control rendering and saved layouts.

| Position | Purpose | How to wire it |
| --- | --- | --- |
| Top left | Move between tabs | Put a `button[data-tab]` in the header rail for each app tab and a matching `section#t-NAME` on the plane. Pass the elements as `rail` and `head`. The rail wraps around the other header controls. Resize the top gradient from `rostrum:rail` and `event.detail.rise`. |
| Top right | Change tables | Show the current table on a large select. Call `dressSelect` explicitly here because the header is outside the objects. On change call `desk.openTable(id)`. Omit the selector on a single table. |
| First object on a tab | Filter or run commands | Keep the period picker, value filters and reset action together. Use `dock` for the object and `dockTop` for the space under the header. Scrolling brings it to that edge. |
| On the plane | Read, compare and rearrange | Give each object a stable id or `data-rostrum-name` and a short heading. Keep manually placed objects where the visitor left them, including overlaps. Use the object menu to pin, resize or send an object to the workbench. |
| Bottom edge | Jump between objects on the current tab | Use `Stops` with titles and actual target elements. The template shows this bar on tabs with at least four objects. The threshold is a page choice. |

For a multi-table app, define `tables[id]` with `tabs`, `start` and `place`. List the workbench id in each applicable tab set and pass `workbench: 'bench'`. Rostrum creates that section and its rail button. The rail hides tabs unavailable on the active table. The HTML-only entry point also supports a [top rail and stops](#quick-start-with-html-only).

```html
<div id="tables">
  <select id="table" data-rostrum-select="table" data-rostrum-look="large" aria-label="Table">
    <option value="north">North hall</option>
    <option value="south">South hall</option>
  </select>
</div>
```

```js
import {dressSelect} from '../controls/controls.js';

const table = document.getElementById('table');
dressSelect(table);
table.addEventListener('change', () => desk.openTable(table.value));
frame.addEventListener('rostrum:table', () => {
  table.value = desk.table;
  refresh();
});
```

Use a unique `storage` prefix per app. Rostrum appends the table id unless the table has its own `storage`. Each table keeps its layout in browser storage. Switching back restores its tab and camera during the session. Pass a second argument to `openTable` only to request a particular tab. The example deliberately shares the date and entrance filters. Keep a separate state per table when those choices differ.

Register persistent page listeners on the frame with `addEventListener`. Switching tables tears down the current table, including handlers registered through `desk.listen`. Stop old subscriptions and check the table id before applying late responses.

### Jumping within a tab

```js
import {Stops} from '../frame/stops.js';

const stops = new Stops(document.getElementById('stops'), {rostrum: desk, home: 'Top of tab'});
function updateStops() {
  const section = document.getElementById('t-' + desk.tab);
  const items = [...section.querySelectorAll(':scope > article')].filter(el => el.offsetHeight);
  stops.show(items.length < 4 ? [] : items.map(el => ({
    title: el.querySelector('h2').textContent, targets: [el],
  })));
}
frame.addEventListener('rostrum:tab', updateStops);
frame.addEventListener('rostrum:table', updateStops);
frame.addEventListener('rostrum:arranged', updateStops);
updateStops();
```

On a desktop the bar stays hidden until the pointer enters the bottom **84 px** or a button receives keyboard focus. Moving away hides it. It stays visible on devices without hover. Set `band: 0` for an always-visible bar. Use `stops.toggle(on)` for a settings switch. The up arrow goes to the top of the tab.

Keep the bar outside the moving plane. Rebuild the list after showing, adding or removing cards. Group related objects in one `targets` array and set `lands` to the element that should come into view. Skip nested content and objects without a destination. Call `stops.destroy()` when removing the page.

### Filtering with a calendar

Mount one `PeriodPicker` in an empty host on the filter object. The line between the two editable dates opens the calendar. The [workspace code](demo/workspace.js) includes the words, presets, summaries and data binding for whole days. The [showcase](demo/showcase.js) also shows the time-of-day sliders and hourly data.

1. Choose `dates: true` for whole days. For time of day, omit it and provide `loadHours(day)` and `failed(error)`. Keep pointer and wheel gestures inside the picker with the `handIgnore` and `wheelIgnore` selectors in the template.
2. Use wall-clock **seconds** throughout. The interval is `[from, to)`. For three whole days starting May 1, use midnight May 1 through midnight May 4. The last displayed day is May 3. Use the same calendar convention for `now()`, buckets, labels and queries.
3. Return `{buckets: [{t, values: {visits: 42}}]}` from `load()`, in ascending order, one bucket per recorded day. Set `bar: 'visits'` for the graph between the fields. Optional `marks` identify additional series by name and colour. Use the `exact` flag in `summary(totals, exact)` to label estimates.
4. Initialize with `picker.show(from, to)` and load the calendar with `await picker.refresh()`. Refresh the buckets when their table or filters change. Report rejected loads with their cause. Use `show(null, null)` to display the whole history.
5. In `pick({from, to})`, update the page state and render every affected view. Programmatic `show` updates the fields without calling `pick`. Presets and reset actions must also update the state and results. The example uses the same rows for the readings, chart, ranking and daily log.

### Choosing buttons and dropdowns

| Intent | Rostrum control | Example |
| --- | --- | --- |
| Main action, secondary action, quiet link-like action | `class="rostrum-button"` with `data-rostrum-look="key"`, `marks` or `line` | Open daily log, Edit filters, Reset |
| Compact icon action | `notch` or `plate` on a Rostrum button | Give it an accessible name with `aria-label` |
| Pick a persistent value | `<select data-rostrum-select>` with the default corners, `large` for a prominent choice or `line` for a filter | Table and entrance. Listen to the select's `change` event. Long lists include search. |
| Pick several values | `<select multiple data-rostrum-select>` | Read `selectedOptions`. Add `data-rostrum-join="or"` or `"and"` if users can change how choices combine. Apply that logic in the page. |
| Run one of several commands | `dressMenu(button, give)` or `openMenu(anchor, options)` | Jump to first or last day. Menu looks are `words`, `brackets` and `rule` (a hairline). |
| Keep a few alternatives in view | `dressSegments` with `button[data-value]` children | Busiest or Quietest. Looks are `line`, `plate` and `marks`. |
| Toggle a setting | `role="switch"` and `aria-checked` | Update the state in the page. Use `aria-pressed` for a latching action button. |

Use `data-rostrum-size="small"` for dense rows, `data-rostrum-tone="danger"` for destructive actions and `aria-busy="true"` while a button is working. For richer filters see [Facet, Lookup and SelectionLine](#optional-modules). The [showcase markup](demo/showcase.html) and [handlers](demo/showcase.js) demonstrate the variants side by side.

### Before shipping a view

- Check the top rail at a width that wraps, switch tables twice and revisit a tab after moving an object. Test the bottom bar with the pointer and keyboard.
- Check empty results, a single row and a long list. Mark the scrolling element with `data-rostrum-scroll="fill"` before it receives data. Keep scrollbars in place by replacing the rows inside it. Use [explicit initialization outside objects](#choosing-controls-for-a-new-view) for dialogs and toolbars.
- Use `data-rostrum-reading` with `data-label` and `data-value` for live numbers. Load `charts/charts.js` before the page module. Size charts from their host, redraw on resize and use the same filtered rows for the tooltip and the table.
- Call `desk.collect()` after adding or removing objects and `desk.settleSoon()` after size changes. For remote data, see [the API](#api) for `holdDrawing`, `ready`, `updating` and `isLive`. Check that input works during transitions and with reduced motion enabled.

## Quick start with HTML only

Copy the engine into a `rostrum` folder next to your page and describe the layout with three custom elements.

```html
<!doctype html>
<html lang="en" data-rostrum>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>My site</title>
  <link rel="stylesheet" href="rostrum/rostrum.css">
  <link rel="stylesheet" href="rostrum/elements.css">
</head>
<body>
  <rostrum-table storage="my-site." rail="top" stops workbench="bench" workbench-title="Workbench">
    <rostrum-tab name="work" title="Work">
      <rostrum-object name="about" cols="1"><h3>About</h3><p>Anything goes inside.</p></rostrum-object>
      <rostrum-object name="numbers" cols="1">
        <div data-rostrum-reading><div data-label>Projects</div><div data-value>12</div></div>
      </rostrum-object>
      <rostrum-object name="projects" lane="1"><h3>Projects</h3></rostrum-object>
    </rostrum-tab>
    <rostrum-tab name="contact" title="Contact">
      <rostrum-object name="reach"><h3>Contact</h3></rostrum-object>
    </rostrum-tab>
  </rostrum-table>
  <script type="module" src="rostrum/elements.js"></script>
</body>
</html>
```

The content of each object is up to you, and you style it with your own CSS. `elements.css` only styles the title and the tab bar. See `demo/index.html` for a complete example.

| Attribute | Element | Description |
| --- | --- | --- |
| `storage` | `<rostrum-table>` | Key prefix for saved layouts. Defaults to one derived from the page path |
| `workbench`, `workbench-title` | `<rostrum-table>` | Enables the workbench tab and sets its name and title |
| `start` | `<rostrum-table>` | Tab to open first |
| `rail="top"` | `<rostrum-table>` | Moves the tab bar to the top, next to the title |
| `stops` | `<rostrum-table>` | Adds the jump bar at the bottom of the screen |
| `options` | `<rostrum-table>` | Any [engine option](#options) as JSON, for example `options='{"strings":{"move":"Move it"}}'` |
| `name`, `title` | `<rostrum-tab>` | Tab name and its label in the tab bar |
| `place` | `<rostrum-tab>` | Position on the table, as `column,row` |
| `name` | `<rostrum-object>` | Stable name that the object's layout is saved under |
| `cols` | `<rostrum-object>` | Width in the default layout: 1 or 2 columns (2 by default) |
| `lane` | `<rostrum-object>` | Lane in the default layout, starting from 0. Each lane is two columns wide |
| `level` | `<rostrum-object>` | Name of an earlier object to align with. This object starts no higher than that one |

For a large animated number, add an element with `data-rostrum-reading` that contains `data-label` and `data-value` children.

`<rostrum-table>` exposes the running engine as its `rostrum` property and fires a `rostrum-ready` event when `elements.js` loads, so attach your listener before that script.

## Quick start with JavaScript

If you already have a page, `createRostrum` can take it over. Tell it where the tabs are and which elements are objects. It doesn't care what's inside them.

```js
import {createRostrum} from './rostrum/index.js';

const rostrum = createRostrum({
  frame: document.querySelector('main'),
  plane: document.querySelector('main .content'),   // one <section id="t-NAME"> per tab
  tabs: ['bench', 'overview', 'details'],
  start: 'overview',
  workbench: 'bench',
  storage: 'my-site.',
  rail: document.querySelector('nav'),              // buttons with data-tab
  surfaces: section => [...section.querySelectorAll('.card')],
  redraw: tab => drawCharts(tab),
});
```

Include `rostrum.css` on the page. For the header, bottom jump bar and filter object, use the [standard workspace](#standard-workspace) and its [page styles](demo/workspace.css).

### Choosing controls for a new view

Start with the [showcase](demo/showcase.html) and its [event handlers](demo/showcase.js). Match both the markup and the initialization. The [module list](#optional-modules) links each task to the control that handles it.

| Where the control lives | What to use |
|---|---|
| An object on the table | Rostrum discovers range inputs, switches, marked selects and scrollable descendants as the object changes. Mark lists that fill later with `data-rostrum-scroll="fill"`. |
| A toolbar or a custom dialog | Use `rostrum-button` on buttons and `rostrum-dialog` on the dialog. Mark the inner scrolling box and call `dressControls` on the container after mounting it. |
| A list that opens from a control | Use a select, `Lookup` for suggestions or `openMenu` for actions. Use `dressSegments` for a short row of choices. |

For example, here is a list in a modal. The dialog holds the title still while the list scrolls. Its drawn bars are siblings of the list, so replace the children of the list when filtering.

```html
<dialog id="items" class="rostrum-dialog" aria-labelledby="items-title" data-rostrum-hands-off>
  <h2 id="items-title" class="rostrum-dialog-head">Items</h2>
  <div class="rostrum-dialog-text" data-rostrum-scroll="fill"></div>
  <form method="dialog" class="rostrum-dialog-acts">
    <button class="rostrum-button" data-rostrum-look="marks">Close</button>
  </form>
</dialog>
```

```js
import {dressControls} from './rostrum/controls/controls.js';

function showItems(rows) {
  const dialog = document.getElementById('items');
  dialog.querySelector('.rostrum-dialog-text').replaceChildren(...rows);
  dialog.showModal();
  dressControls(dialog, {scrollers: false});
}
```

`scrollers: false` skips the automatic search inside table objects. Explicitly marked boxes still get their bars. For a single box you can call `dressScroll(box)` from `controls/scrollbars.js` directly. Avoid applying a drawn look with CSS alone, as it makes the native thumb transparent. Check a long list, a single result and a reopened dialog. Wheel and keyboard input should move the list while the camera stays still.

### API

| Method | Description |
| --- | --- |
| `open(tab)` | Switch to a tab with a fly-to animation |
| `goHome()` | Return to the top of the current tab |
| `collect()` | Call after adding or removing objects |
| `settleSoon()` | Call after an object changes size so the layout can reflow |
| `isLive(tab)` | Whether a tab is currently visible. Use it to pause live updates for hidden tabs |
| `whenCalm()`, `turn()`, `later(key, work)` | Schedule heavy rendering around camera motion. Work waiting for a suitable frame can proceed after 300 ms. A flight that stops receiving frames lands at its destination and releases the queue |
| `holdDrawing(tab, loaded)` | The data of a tab is on its way. Its objects show their outlines and titles with a light running round them, and each is drawn once, with its data. Outlines keep the height the objects had last time, so nothing jumps |
| `ready(elements)` | Draw these objects now while the rest wait for `loaded`. A new hold supersedes the earlier one. A rejected request releases its objects, reports the error and leaves the tab eligible for another load |
| `updating(target, loaded)` | New data is on its way to objects that are already drawn: their old content steps back and a light runs round them until the promise settles or `ready` names them |
| `writeIn(el)`, `drawAgain(el)`, `drawContent(el)` | Replay the entrance animation after you change content |
| `pointAt(el)` | Briefly highlight an element |
| `roomLight([r, g, b])` | Dim or tint the scene lighting, for example to signal an app-wide state |
| `openTable(name, start)` | Switch to another table on a multi-table page. `table` holds the current one |
| `objectOf(el)` | Get the object for an element. It has `moveTo`, `setSize`, `setScale`, `togglePin` and `reset` |
| `camera.moveTo(x, y, height)` | Move the camera |
| `listen(target, type, handler)` | Add an event listener that `destroy()` removes automatically |
| `destroy()` | Shut the engine down and give the page back its own scrolling and layout |

The frame element fires `rostrum:tab` when the active tab changes, `rostrum:table` when the active table changes, `rostrum:arranged` when a layout changes, `rostrum:away` when a neighbouring tab leaves the view and `rostrum:rail` with `{rise}` when the rail gains or loses a row, so a page can resize what lies under it. Anything not documented here may change between versions.

### Options

Pass `frame` and `plane` with either `tabs` for one table or `tables` for several. See `RostrumOptions` in `index.js` for the full typed list. These are the most common ones.

| Option | Description |
| --- | --- |
| `frame` | Element that becomes the camera viewport |
| `plane` | Element that contains one child per tab, each with the id `t-NAME` |
| `tabs`, `start` | Tab names (including the workbench) and the tab to open first |
| `place` | Tab positions on the table, as `{name: [column, row]}` |
| `tables` | Several tables on one page, each as `{tabs, place, start, storage}` |
| `storage` | Key prefix for saved layouts in browser storage |
| `rail` | Element that contains the tab buttons, each with a `data-tab` attribute |
| `head` | Element that holds the page's own controls beside the rail. The rail ends before them, and tab buttons that don't fit move to a second row; the table and the plate move down by that row |
| `dock`, `dockTop` | Selector for a tab's plate (its filters or commands) and where it stops at the top of the frame. The plate stays in place while it's in view and sticks at `dockTop` once scrolling brings it there |
| `workbench` | Name of the workbench tab. Omit it to disable the workbench |
| `objects` | CSS selector for objects. By default every visible child of a tab is an object |
| `surfaces(section)` | Function that returns the objects of a tab, for full control over what counts as one |
| `ownKey(el)` | Returns the stable key an object's layout is saved under. Defaults to `data-rostrum-name`, then the element id, then the heading text |
| `redraw(tab)` | Called when a tab needs to re-render, for example after a resize or when it first comes into view |
| `tint(el)`, `accents` | Glow colour of an object, and a selector for elements inside objects that glow on their own. An accent inside a closed `<details>`, outside its summary, gives no light |
| `strings` | Text of the built-in menus. See `STRINGS` in `index.js` for the keys |
| `scene` | Set to `false` to disable the WebGL background and provide your own |
| `controls` | Selectors for the inputs Rostrum restyles: `scrubbers`, `switches`, `spans`, `selects`, and `scrolls` for the boxes that get a drawn scrollbar whether or not they scroll yet (`'[data-rostrum-scroll]'` by default); `scrollers: false` stops the search for other boxes that scroll. Data that come into an object dress what these selectors name at once; the search for boxes that scroll reads the style and size of every element it looks at, so the table runs it only over the objects that changed, never over the whole plane, where every opened tab stays. Set to `false` to leave all inputs alone |
| `chrome` | Toggles for built-in UI: `{viewfinder, lens, maps, settings}` |
| `report(name, error)` | Error handler. Defaults to `console.error` |

### Data attributes

| Attribute | Description |
| --- | --- |
| `data-rostrum-hands-off` | Rostrum ignores pointer and keyboard input inside this element. Use it for maps, canvases and custom sliders |
| `data-rostrum-popup` | Marks a custom popup so it gets the blur and typing effects |
| `data-rostrum-sharp` | On a popup: selector for content that should stay sharp while the popup is open |
| `data-rostrum-about="x y w h"` | On a tooltip: the region of its parent it refers to, as fractions. The tooltip is placed next to it |
| `data-rostrum-ready` | On an object of a held tab that needs no data, a filter bar for example: it is drawn at once |
| `data-rostrum-busy` | On a short text such as "calculating": it breathes, and a light runs round its object until the attribute or the element goes away. `quiet` leaves out the light, use it for work that takes minutes |
| `data-rostrum-appear` | On a popup: `rise` for a short slide-in, or `own` if the popup animates itself |
| `data-rostrum-fill` | Marks the scrollable area that grows when a visitor makes the object taller |
| `data-rostrum-plain` | Rostrum doesn't restyle inputs inside this element |
| `class="rostrum-button"` with `data-rostrum-look` | A button: `key`, `marks`, `line`, or `notch` and `plate` for icons. Add `data-rostrum-tone="danger"` or `data-rostrum-size="small"` |
| `data-rostrum-look` on a switch or a segmented control | Switches: `track` (default), `lamp`, `check`, `bars`, `rail`, `dial`, `readout`, `beacon`, `core`. Segmented controls: `line` (default), `plate`, `marks` |
| `data-rostrum-look` on a `<select>` | `large` for a prominent dropdown, `line` for one that sits on a line like a form field |
| `data-rostrum-join` on a `<select multiple>` | `or` or `and`: how several picked choices combine. The menu gets a switch between the two and the plate names the mode after the count. A press writes the attribute and raises `input` and `change` like a pick does; the words come from `words.join`, `words.or` and `words.and` of `dressSelect` |
| `data-rostrum-scroll` | Scrollbar of a scrollable box: `fill` (the default for any box that scrolls), `capsule`, `gauge`, `beam`, `rail`, `ticks`, `hair` or `none`; add `quiet` to show it only under the pointer |
| `data-rostrum-look` on a range input or a `data-rostrum-span` host | `lens` (default), `shape`, `scale`, `meter` or `strip` |
| `data-rostrum-span` | Leave the value empty on a wrapper for a pair of range inputs. A number on a table object sets its column span |
| `data-rostrum-shape` | For the `shape` look: counts of equal bins from `min` to `max`, separated by spaces or commas |
| `data-rostrum-log` | For the `shape` look: bars grow as the logarithm of the count instead of its square root |
| `data-rostrum-kept` | For the `shape` look on one slider: the exact count the cut keeps, when the page set a value that lies between two steps. It is shown once the slider has come to that value; any new value of the slider drops it, so set it after the value |
| `data-rostrum-keep="below"` | For a `shape` slider: count what lies below the cut instead of above |
| `data-rostrum-input` | On a `lens`, `shape` or `scale` slider: a field for typing the number |
| `data-rostrum-numbers` | On a `scale` slider: the numbers of the scale under it |
| `data-rostrum-open` | Set by Rostrum on the button of an open list: `below`, `above` or `over`. Buttons use it to light the edge the list came out of |

### What Rostrum changes on your page

Rostrum takes over scrolling while it's running. `scrollIntoView`, `window.scrollTo` and `window.scrollY` are routed through the camera, and `scroll` events still fire when the camera moves, so existing code keeps working. `destroy()` gives scrolling back, puts the tabs and objects where they were and removes the elements, styles and listeners of the engine. Inputs it has restyled keep their look and go on working.

Classes, ids and attributes of the engine are prefixed with `rostrum`. A few state marks have short names: `active` on the button of the open tab, `on` on the current button of the jump bar, `data-tip` in place of a `title` the engine shows as a tip, and `data-above`, `data-held`, `data-place`, `data-act`, `data-side` and `data-m` on elements the engine draws or restyles.

### Theming

The look is defined by CSS custom properties at the top of `rostrum.css`. They are declared with zero specificity, so `:root { --rostrum-ink: ... }` in your own CSS overrides them. The default fonts are Windows system fonts, so set your own for other platforms.

## Optional modules

None of these are loaded by default. Import the ones you need. Each module documents its options in a comment above the exported function or class.

| Module | File | Usage |
| --- | --- | --- |
| Image gallery | `pictures/gallery.js` | `new Gallery(host, {picture, load})`, then call `show({items, total, offset})` with each page |
| Lightbox | `pictures/enlarge.js` | `new PictureView({step, closed})`, then `show({src, name, note})` |
| Pagination | `controls/pager.js` | `new Pager(host, {load, counts, perPage})`, then `show({total, offset})` |
| Expandable rows | `controls/unfold.js` | `unfold(row, card)`. Elements with matching `data-rostrum-part` values animate between the row and the card |
| Proportion bars | `charts/shares.js` | `shareColumns(shares)` and `shareRows(shares)`, where `shares` is `[{name, share, key}]` |
| Toggle filter | `controls/facet.js` | `new Facet(host, options)` |
| Note | `rostrum.css` | `<p class="rostrum-note">text</p>`: small blue text with an exclamation mark in a ring, colour from `--rostrum-note` |
| Value level | `rostrum.css` | `<span class="rostrum-level" data-rostrum-level="raised">0.97</span>`: a number past a level your page decides on. `raised` turns it yellow and `high` red, colours from `--rostrum-raised` and `--rostrum-high`. `data-rostrum-look` is `ink` (the default, only the number), `glow` (the number glows) or `mark` (a short lit bar before it) |
| Row mark | `rostrum.css` | `<tr data-rostrum-mark="raised">`: a table row outlined with a soft inner glow, for rows the visitor changed or should look at. `raised` is yellow and `high` red, colours from `--rostrum-raised` and `--rostrum-high` |
| Autocomplete field | `controls/lookup.js` | `new Lookup(input, options)`. Set `exact: true` to require `length` characters when choosing a value. The field can still be cleared |
| Text filter bar | `controls/selection.js` | `new SelectionLine(host, options)` |
| Restyled inputs | `controls/controls.js` | `dressControls(root)`, `dressSelect(select)`, `dressSegments(host)` |
| Dropdown menu | `controls/menu.js` | `openMenu(anchor, {items, choose, look})` or `dressMenu(button, give)`, look is `words`, `brackets` or `rule` (a vertical hairline) |
| Question and message dialogs | `controls/dialog.js` | `askDialog({title, text, yes, no, tone})` opens a modal question in the middle of the frame and resolves to `true` or `false`. `tellDialog({title, text, close, tone})` shows a message and resolves when it is closed. Use them instead of `confirm()` and `alert()`. The class `rostrum-dialog` gives your own `<dialog>` the same look |
| Date range picker | `controls/calendar.js` | `new PeriodPicker(host, options)` |
| Chart helpers | `charts/charts.js` | `ChartCore.frame`, `ChartCore.column`, `ChartCore.box`, `ChartCore.swap`, `ChartCore.paintSight(c, x, y, r, {color, ring})` draws a sight over a canvas mark, `ChartCore.sightMarkup({size, color})` is the same sight as SVG for a legend |
| Jump bar | `frame/stops.js` | `new Stops(bar, {rostrum})`, then `show([{title, targets}])` |
| Edge gradient | `frame/ground.js` | `addGround({edge, size})` |
| Profiler | `lib/diagnose.js` | `diagnose(rostrum)` returns a JSON report. `runDiagnostic(rostrum)` also shows progress and downloads it |

`charts/charts.js` is a classic script, so load it with a `<script src>` tag before your own code. Rostrum restyles inputs inside the tabs automatically. Call `dressControls` for anything you add outside them.

### Gallery updates

Give each photo a unique, stable string key. The gallery calls `picture(item)` once per item on a page and again when you pass a changed item to `gallery.update(item)`. The description supplies the thumbnail, hover details and enlarged view. Call `update` after changing those details.

For asynchronous paging, use the third argument of `load` to deliver the requested page. It identifies the request even when two pages have the same offset.

```js
const gallery = new Gallery(host, {
  picture,
  async load(offset, perPage, show) {
    const page = await fetchPage(offset, perPage)
    show(page)
  }
})
gallery.show(initialPage)
```

Calling `gallery.show(page)` inside a loader still works when offsets identify the outstanding requests. Use `gallery.show(page, null)` for a new filter. Clear the selection with `gallery.pickNone()` as soon as the filter changes. The page should discard stale responses before updating its own counts or data.

`gallery.step(-1)` and `gallery.step(1)` use the same bounds as the page buttons. A selection made with `pickEverything()` survives paging. Check `gallery.picking` before using a shortcut for a bulk action. Clearing the selection, picking manually, starting another selection or stopping the gallery invalidates the pending answer.

## How it works

**Camera.** Camera motion is a critically damped spring, so wheel, drag and release inputs blend smoothly at any refresh rate. At the default zoom level the page is positioned on whole pixels with no 3D transform, which keeps text crisp.

**Background.** The table is a single WebGL fragment shader: a slab under each tab, a few soft lights and the glow of each object. A full render takes most of a frame on an integrated GPU, so Rostrum doesn't render on every frame. Between renders the browser transforms the last image to follow the camera. The table is flat, so this reprojection is accurate, and page content keeps moving at the full refresh rate.

**Slow devices.** When rendering falls behind, the resolution of the background drops, and it recovers when there is headroom. Phones and machines without a GPU get a lite mode with fewer lights and less frequent renders. Without a GPU, blur effects are turned off and a render is drawn in strips over several frames, so the page keeps responding.

**Painting.** Panning shouldn't trigger repaints. The page layer holds a paused animation, which makes Chromium rasterize it once and only composite it afterwards. Every object on the table also gets its own compositor layer: when a large page was a single layer, Chromium still repainted it on every frame of a pan. A layer makes each object a stacking context, so an object with an open popup is raised above the others. To keep panning free of repaints, also avoid selectors that match on the `style` attribute and then descend, such as `[style*="overflow"] th`. The engine updates that attribute on every frame.

**Known issue.** Don't animate `clip-path` and `filter` on the same element under the camera. On Intel Iris Xe this crashes the tab.

Rostrum makes no network requests. If you set `deliverBlackBox`, it keeps a short log of recent events in browser storage and passes it to your callback on the next load after a crash.

## Browser support

Rostrum is developed and tested in Chromium-based browsers. It requires WebGL2 (unless `scene` is `false`), `backdrop-filter`, CSS nesting and CSS `zoom`. Where the CSS Custom Highlight API isn't available, text simply appears without the typing effect.

## Development

```bash
npm test
npm run check
npm run test:browser
```

`npm test` runs the unit tests in Node. `npm run check` runs the type check and downloads TypeScript through `npx` the first time. `npm run test:browser` drives the demo with real mouse input and takes about ten minutes. It needs Python with `pytest` and `playwright`, and Microsoft Edge.

The source is plain ES modules with JSDoc types, checked by the TypeScript compiler. There is no build step.

## License

MIT. See [LICENSE](LICENSE).
