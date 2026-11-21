# Rostrum

Rostrum turns a web page into a pannable, zoomable workspace. Each block of the page becomes an object on a softly lit table, viewed through a camera. Visitors drag to pan, zoom out for an overview and fly between tabs. They can move, resize and pin objects, and the browser remembers their layout.

It's plain JavaScript with no dependencies and no build step. The page is still regular HTML, so text selection, forms and screen readers work as usual.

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

### Form controls

Rostrum restyles your native inputs and leaves them in the DOM, so their values, events and accessibility keep working.

- Range inputs become glass sliders, including a dual-handle range.
- Toggle switches with a spring-animated knob.
- Dropdowns with built-in search for long lists. Multi-selects get Select all, Clear and Invert.
- A segmented control that can remember the last choice.
- A dropdown menu for buttons.
- A date range picker with a calendar and time-of-day sliders.

### Charts

- Helpers for hand-drawn SVG and canvas charts: scales, ticks, legends, axes, hit testing and tooltips.
- Glass-style bars and box plots.
- Animated transitions when the data changes.
- SVG `<title>` elements become point labels.

### Popups and tooltips

- Menus and tooltips have no background panel. Rostrum blurs the content around their text instead.
- Popups open with a short animation and their text is typed out. Both can be turned off in the settings.
- Native `title` attributes are shown as styled tooltips.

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

Then open `http://localhost:8090/demo/`.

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
  <rostrum-table storage="my-site." workbench="bench" workbench-title="Workbench">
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

Include `rostrum.css` on the page. Styling the title and the tab bar is up to you.

### API

| Method | Description |
| --- | --- |
| `open(tab)` | Switch to a tab with a fly-to animation |
| `goHome()` | Return to the top of the current tab |
| `collect()` | Call after adding or removing objects |
| `settleSoon()` | Call after an object changes size so the layout can reflow |
| `isLive(tab)` | Whether a tab is currently visible. Use it to pause live updates for hidden tabs |
| `whenCalm()`, `turn()`, `later(key, work)` | Schedule heavy rendering so it doesn't drop frames while the camera is moving |
| `holdDrawing(tab, loaded)` | Keep a tab hidden until its data has loaded, so it appears fully rendered |
| `updating(target, loaded)` | Show a loading indicator on objects until the promise settles |
| `writeIn(el)`, `drawAgain(el)`, `drawContent(el)` | Replay the entrance animation after you change content |
| `pointAt(el)` | Briefly highlight an element |
| `roomLight([r, g, b])` | Dim or tint the scene lighting, for example to signal an app-wide state |
| `openTable(name, start)` | Switch to another table on a multi-table page. `table` holds the current one |
| `objectOf(el)` | Get the object for an element. It has `moveTo`, `setSize`, `setScale`, `togglePin` and `reset` |
| `camera.moveTo(x, y, height)` | Move the camera |
| `listen(target, type, handler)` | Add an event listener that `destroy()` removes automatically |
| `destroy()` | Shut the engine down and restore the page |

The frame element fires `rostrum:tab` when the active tab changes, `rostrum:table` when the active table changes, `rostrum:arranged` when a layout changes and `rostrum:away` when a neighbouring tab leaves the view. Anything not documented here may change between versions.

### Options

Only `frame`, `plane` and `tabs` are required. See `RostrumOptions` in `index.js` for the full typed list. These are the most common ones.

| Option | Description |
| --- | --- |
| `frame` | Element that becomes the camera viewport |
| `plane` | Element that contains one child per tab, each with the id `t-NAME` |
| `tabs`, `start` | Tab names (including the workbench) and the tab to open first |
| `place` | Tab positions on the table, as `{name: [column, row]}` |
| `tables` | Several tables on one page, each as `{tabs, place, start, storage}` |
| `storage` | Key prefix for saved layouts in browser storage |
| `rail` | Element that contains the tab buttons, each with a `data-tab` attribute |
| `workbench` | Name of the workbench tab. Omit it to disable the workbench |
| `objects` | CSS selector for objects. By default every visible child of a tab is an object |
| `surfaces(section)` | Function that returns the objects of a tab, for full control over what counts as one |
| `ownKey(el)` | Returns the stable key an object's layout is saved under. Defaults to `data-rostrum-name`, then the element id, then the heading text |
| `redraw(tab)` | Called when a tab needs to re-render, for example after a resize or when it first comes into view |
| `tint(el)`, `accents` | Glow colour of an object, and a selector for elements inside objects that glow on their own |
| `strings` | Text of the built-in menus. See `STRINGS` in `index.js` for the keys |
| `scene` | Set to `false` to disable the WebGL background and provide your own |
| `controls` | Selectors for the inputs Rostrum restyles. Set to `false` to leave all inputs alone |
| `chrome` | Toggles for built-in UI: `{viewfinder, lens, maps, settings}` |
| `report(name, error)` | Error handler. Defaults to `console.error` |

### Data attributes

| Attribute | Description |
| --- | --- |
| `data-rostrum-hands-off` | Rostrum ignores pointer and keyboard input inside this element. Use it for maps, canvases and custom sliders |
| `data-rostrum-popup` | Marks a custom popup so it gets the blur and typing effects |
| `data-rostrum-sharp` | On a popup: selector for content that should stay sharp while the popup is open |
| `data-rostrum-about="x y w h"` | On a tooltip: the region of its parent it refers to, as fractions. The tooltip is placed next to it |
| `data-rostrum-appear` | On a popup: `rise` for a short slide-in, or `own` if the popup animates itself |
| `data-rostrum-fill` | Marks the scrollable area that grows when a visitor makes the object taller |
| `data-rostrum-plain` | Rostrum doesn't restyle inputs inside this element |

### What Rostrum changes on your page

Rostrum takes over scrolling while it's running. `scrollIntoView`, `window.scrollTo` and `window.scrollY` are routed through the camera, and `scroll` events still fire when the camera moves, so existing code keeps working. `destroy()` restores everything. All of the engine's classes, ids and attributes are prefixed with `rostrum`.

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
| Autocomplete field | `controls/lookup.js` | `new Lookup(input, options)` |
| Text filter bar | `controls/selection.js` | `new SelectionLine(host, options)` |
| Restyled inputs | `controls/controls.js` | `dressControls(root)`, `dressSelect(select)`, `dressSegments(host)` |
| Dropdown menu | `controls/menu.js` | `openMenu(anchor, {items, choose})` or `dressMenu(button, give)` |
| Date range picker | `controls/calendar.js` | `new PeriodPicker(host, options)` |
| Chart helpers | `charts/charts.js` | `ChartCore.frame`, `ChartCore.column`, `ChartCore.box`, `ChartCore.swap` |
| Jump bar | `frame/stops.js` | `new Stops(bar, {rostrum})`, then `show([{title, targets}])` |
| Edge gradient | `frame/ground.js` | `addGround({edge, size})` |
| Profiler | `lib/diagnose.js` | `diagnose(rostrum)` returns a JSON report. `runDiagnostic(rostrum)` also shows progress and downloads it |

`charts/charts.js` is a classic script, so load it with a `<script src>` tag before your own code. Rostrum restyles inputs inside the tabs automatically. Call `dressControls` for anything you add outside them.

## How it works

**Camera.** Camera motion is a critically damped spring, so wheel, drag and release inputs blend smoothly at any refresh rate. At the default zoom level the page is positioned on whole pixels with no 3D transform, which keeps text crisp.

**Background.** The table is a single WebGL fragment shader: a slab under each tab, a few soft lights and the glow of each object. A full render takes most of a frame on an integrated GPU, so Rostrum doesn't render on every frame. Between renders the browser transforms the last image to follow the camera. The table is flat, so this reprojection is accurate, and page content keeps moving at the full refresh rate.

**Slow devices.** When rendering falls behind, the resolution of the background drops, and it recovers when there is headroom. Phones and machines without a GPU get a lite mode with fewer lights and less frequent renders. Without a GPU, blur effects are turned off.

**Painting.** Panning shouldn't trigger repaints. The page layer holds a paused animation, which makes Chromium rasterize it once and only composite it afterwards. For the same reason, avoid selectors that match on the `style` attribute and then descend, such as `[style*="overflow"] th`. The engine updates that attribute on every frame.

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
