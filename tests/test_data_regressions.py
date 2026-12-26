import pytest

from test_browser import _api_page, chromium, demo_url

pytestmark = pytest.mark.heavy


def test_gallery_ignores_outdated_selections(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    result = page.evaluate("""async () => {
      const {Gallery} = await import('../pictures/gallery.js');
      const host = document.body.appendChild(document.createElement('div')), replies = [], chosen = [];
      const g = new Gallery(host, {
        picture: key => ({key, src:'data:,'}), load() {},
        everything: () => new Promise(resolve => replies.push(resolve)),
        pickBar: {actions:[{id:'go',label:'go'}], choose:(id, keys) => chosen.push(keys)}
      });
      g.show({items:['a','b'], total:3, offset:0});
      g.pickAll();
      const action = g.plate.querySelector('[data-action]'), first = g.pickEverything();
      action.click();
      document.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape'}));
      replies.shift()(['a','b','c']);
      await first;
      const escaped = g.selected.size;
      const second = g.pickEverything();
      g.pictures.get('b').dispatchEvent(new PointerEvent('pointerdown', {bubbles:true}));
      replies.shift()(['a','b','c']);
      await second;
      action.click();
      const third = g.pickEverything();
      g.show({items:['d'], total:1, offset:0});
      replies.shift()(['a','b','c']);
      await third;
      const changed = g.selected.size, old = g.pickEverything(), fresh = g.pickEverything();
      replies.pop()(['d']);
      await fresh;
      replies.shift()(['a','b','c']);
      await old;
      action.click();
      const stopped = g.pickEverything();
      g.stop();
      replies.shift()(['c']);
      await stopped;
      return {escaped, changed, chosen, pending:g.picking, selected:[...g.selected]};
    }""")
    assert result == {"escaped": 0, "changed": 0, "chosen": [["b"], ["d"]], "pending": False, "selected": ["d"]}
    assert page.errors == []


def test_gallery_pages_and_indexed_updates(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    result = page.evaluate("""async () => {
      const {Gallery} = await import('../pictures/gallery.js');
      const host = document.body.appendChild(document.createElement('div')), reply = [];
      const keys = Array.from({length:500}, (_, i) => 'p' + i);
      let builds = 0;
      const g = new Gallery(host, {
        picture: key => { builds++; return {key, src:'data:,'}; },
        everything: () => keys,
        load: offset => new Promise(resolve => reply.push(() => {
          g.show({items:keys.slice(offset,offset+50), offset, total:500});
          resolve();
        }))
      });
      g.show({items:keys.slice(), total:500, offset:0});
      await g.pickEverything();
      for (const key of keys) g.update(key);
      g.open(keys[498]);
      g.neighbour(1);
      g.bars(g.pictures.get(keys[499]));
      const cost = [builds, g.opened, host.querySelectorAll('.rostrum-picked').length];
      g.turn(50);
      g.turn(100);
      reply[1]();
      await Promise.resolve();
      reply[0]();
      await Promise.resolve();
      const turn = [g.offset, g.items[0], g.selected.size, g.whole, g.opened];
      g.step(-1);
      reply[2]();
      await Promise.resolve();
      let duplicate;
      try { g.show({items:['x','x'], total:2, offset:0}); }
      catch (error) { duplicate = error.message; }
      g.stop();
      return {cost, turn, offset:g.offset, duplicate};
    }""")
    assert result["cost"] == [1000, "p499", 500]
    assert result["turn"] == [100, "p100", 500, True, None]
    assert result["offset"] == 50 and "duplicate gallery key" in result["duplicate"]
    assert page.errors == []


def test_gallery_reuses_images_during_label_updates_and_refreshes_changed_bars(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    state = page.evaluate("""async () => {
      const {Gallery} = await import('../pictures/gallery.js');
      const host = document.body.appendChild(document.createElement('div'));
      const g = new Gallery(host, {picture: item => item, load() {}});
      const p = {key:'a', src:'data:,', mark:'red', label:'old', shares:[{share:.5, name:'a', color:'red'}]};
      g.show({items:[p],total:1,offset:0});
      const img = host.querySelector('img');
      g.pickAll();
      g.update({...p, label:'<new>', value:0, stamp:'now', mark:'blue', faded:true});
      const card = g.pictures.get('a');
      const changed = [card.querySelector('img')===img,card.matches('.rostrum-picked.rostrum-faded'),
        card.querySelector('figcaption').textContent,card.querySelector('.rostrum-picture-stamp').textContent,
        card.style.getPropertyValue('--rostrum-picture-mark')];
      g.update(p);
      const reset = [host.querySelector('img')===img,!host.querySelector('.rostrum-picture-stamp,.rostrum-faded')];
      g.bars(card);
      g.update({...p,shares:[{share:.8,name:'b',color:'blue'}]});
      const bar = host.querySelector('.rostrum-picture-bars b').textContent;
      g.stop();
      return [changed,reset,bar];
    }""")
    assert state == [[True, True, "<new>0", "now", "blue"], [True, True], "80"]
    assert page.errors == []


def test_chart_wave_finishes_and_keeps_target_opacity(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    result = page.evaluate("""async () => {
      await import('../charts/charts.js');
      const {swap, stepTicks, evenTicks} = ChartCore;
      const invalid = [() => stepTicks({lo:0,hi:1,step:0}), () => stepTicks({lo:1e18,hi:1e19,step:1}),
        () => stepTicks({lo:0,hi:1,step:1e-10}), () => stepTicks({lo:0,hi:Infinity,step:1}), () => evenTicks(0,1,0)];
      const refused = invalid.filter(call => {try { call(); return false; } catch (e) { return e instanceof RangeError; }}).length;
      const plot = document.body.appendChild(document.createElement('div'));
      const markup = y => '<svg>' + Array.from({length:300}, (_, i) =>
        `<circle data-m="${i}" cx="${i}" cy="${y}"/>`).join('') +
        (y === 20 ? '' : '<circle data-m="x" opacity=".3"/><circle data-m="z" opacity="0"/>') + '</svg>';
      const at = () => plot.querySelector('[data-m="299"]').getAttribute('cy');
      const moving = [];
      const frame = window.requestAnimationFrame, cancel = window.cancelAnimationFrame;
      let step;
      window.requestAnimationFrame = fn => { step = fn; return 42; };
      window.cancelAnimationFrame = () => {};
      try {
        swap(plot, markup(20));
        moving.push(swap(plot, markup(70)));
        const start = performance.now();
        step(start + 200);
        const intermediate = at();
        step(start + 1000);
        const end = [at(), ...[...plot.querySelectorAll('[opacity]')].map(e => e.getAttribute('opacity'))];
        moving.push(swap(plot, markup(50)));
        const frequent = at(), other = document.body.appendChild(document.createElement('div'));
        swap(other, markup(20));
        swap(other, markup(70));
        other.querySelector('svg').dispatchEvent(new MouseEvent('mousemove', {bubbles:true}));
        return {refused, moving, intermediate, end, frequent, hover:other.querySelector('circle').getAttribute('cy')};
      } finally {
        window.requestAnimationFrame = frame;
        window.cancelAnimationFrame = cancel;
      }
    }""")
    assert result["refused"] == 5 and result["moving"] == [True, False]
    assert float(result["intermediate"]) > 20
    assert result["end"] == ["70", ".3", "0"] and result["frequent"] == "50" and result["hover"] == "70"
    assert page.errors == []


def test_diagnostic_recovers_after_errors_and_redacts_trace(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    result = page.evaluate("""async () => {
      const {diagnose} = await import('../lib/diagnose.js');
      const before = [fetch, console.warn, rostrum.camera.apply], close = rostrum.tray.closeAll;
      const restored = () => before[0] === fetch && before[1] === console.warn && before[2] === rostrum.camera.apply;
      const original = new Error('test progress'), url = '/filters?note=secret&n=123456';
      let first, stops = 0;
      window.Profiler = class {
        async stop() {
          stops++;
          return {resources:[url], frames:[{name:'read', resourceId:0, extra:'secret'}], stacks:[], samples:[]};
        }
      };
      try {
        await diagnose(rostrum, {free:5, onProgress() {
          rostrum.tray.closeAll = () => { throw new Error('test cleanup'); };
          throw original;
        }});
      } catch (error) {
        first = error === original && restored();
      } finally {
        rostrum.tray.closeAll = close;
      }
      const report = await diagnose(rostrum, {free:5, onProgress() { console.warn(url, new Error(url)); }});
      return {first, second:restored(), stops, message:report.messages[0].text, path:report.trace.resources[0],
        exposed:JSON.stringify(report).includes('secret')};
    }""")
    assert result["first"] and result["second"] and result["stops"] == 2
    assert result["path"] == "/filters?note&n" and "/filters" in result["message"] and not result["exposed"]
    assert page.errors == []


def test_site_stops_frame_meter_and_rejects_partial_totals(chromium, demo_url):
    page = chromium.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.add_init_script("""
      const originalFrame = window.requestAnimationFrame;
      window.meter = 0;
      window.requestAnimationFrame = fn => {
        if (fn.name === 'tickFrames') window.meter++;
        return originalFrame(fn);
      };
    """)
    page.route("**/lib/diagnose.js", lambda route: route.fulfill(status=503, body="offline"))
    page.goto(demo_url.replace("demo/index.html", "index.html"))
    page.wait_for_function("document.getElementById('factLines').textContent==='—' && window.meter>1")
    assert page.evaluate("['shownLines','shownKb'].map(id=>document.getElementById(id).textContent)") == ["—", "—"]
    assert "lib/diagnose.js" in page.locator("#sizesPlot").inner_text()
    before = page.evaluate("document.getElementById('namesSwitch').click(); window.meter")
    page.evaluate("new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))")
    assert page.evaluate("window.meter") == before
    page.evaluate("document.getElementById('namesSwitch').click()")
    page.wait_for_function("n => window.meter > n", arg=before)
    assert errors == []
