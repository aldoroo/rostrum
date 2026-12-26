"""The engine on its own: its logic under node, its names and types under the TypeScript compiler, and with a real mouse on its demo page"""
from __future__ import annotations

import functools
import http.server
import re
import shutil
import subprocess
import threading
from pathlib import Path

import pytest

ROSTRUM = Path(__file__).resolve().parents[1]
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
BOX = "(sel)=>{const r=document.querySelector(sel).getBoundingClientRect();return [r.left,r.top,r.width,r.height].map(Math.round)}"
NOW = 'rostrum-object[name="now"]'
NO_BLUR = "document.querySelectorAll('.rostrum-focus').length"


def test_logic_under_node():
    node = shutil.which("node")
    if node is None:
        pytest.skip("node is not installed")
    answer = subprocess.run([node, "--test", "tests/engine.test.mjs"], cwd=ROSTRUM, capture_output=True, text=True, encoding="utf-8", timeout=120)
    assert answer.returncode == 0, answer.stdout[-3000:] + answer.stderr[-800:]


@pytest.mark.heavy
def test_names_and_types_under_the_compiler():
    npx = shutil.which("npx")
    if npx is None:
        pytest.skip("npx is not installed")
    answer = subprocess.run([npx, "-y", "-p", "typescript@5.9", "tsc", "-p", "tsconfig.json"], cwd=ROSTRUM, capture_output=True, text=True, encoding="utf-8", timeout=300)
    if "ENOTFOUND" in answer.stderr or "ECONNREFUSED" in answer.stderr:
        pytest.skip(f"npm registry is not reachable: {answer.stderr[-200:]}")
    assert answer.returncode == 0, answer.stdout[-3000:]


class _Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format, *args):  # noqa: A002
        return


class _Server(http.server.ThreadingHTTPServer):
    # a page asks for all its modules at once, the default queue of 5 refuses some of them on a busy machine
    request_queue_size = 128


@pytest.fixture
def demo_url():
    server = _Server(("127.0.0.1", 0), functools.partial(_Quiet, directory=str(ROSTRUM)))
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    yield f"http://127.0.0.1:{server.server_address[1]}/demo/index.html"
    server.shutdown()
    server.server_close()
    thread.join(timeout=10)


def _open_menu(page, selector):
    x, y, w, h = page.evaluate(BOX, selector)
    page.mouse.move(x + w / 2, y + h / 2)
    page.mouse.move(min(x + w, 1426) - 6, max(y + 10, min(96, y + h - 54)) + 20, steps=4)
    page.wait_for_function("document.getElementById('rostrumNotch').classList.contains('rostrum-shown')", timeout=5000)
    assert page.evaluate("document.getElementById('rostrumTray').hidden"), "the drawer opens only on a click"
    # the button slides out to its place, it is pressed there
    page.wait_for_timeout(1000)
    nx, ny, nw, nh = page.evaluate(BOX, "#rostrumNotch")
    page.mouse.move(nx + nw / 2, ny + nh / 2, steps=2)
    page.mouse.click(nx + nw / 2, ny + nh / 2)
    page.wait_for_function("!document.getElementById('rostrumTray').hidden", timeout=5000)
    page.wait_for_timeout(300)


def _act(page, name):
    x, y, w, h = page.evaluate(BOX, f'#rostrumTray [data-act="{name}"]')
    page.mouse.move(x + 20, y + h / 2, steps=2)
    page.mouse.click(x + 20, y + h / 2)


@pytest.mark.heavy
def test_a_site_built_only_of_html_gets_the_whole_rostrum(demo_url):
    playwright = pytest.importorskip("playwright.sync_api")
    with playwright.sync_playwright() as play:
        try:
            browser = play.chromium.launch(channel="msedge", headless=True, args=ARGS)
        except playwright.Error as error:
            pytest.skip(f"Microsoft Edge is not available: {error}")
        page = browser.new_context(viewport={"width": 1440, "height": 900}).new_page()
        errors = []
        page.on("pageerror", lambda exc: errors.append(str(exc)))
        page.goto(demo_url, wait_until="load")
        page.wait_for_selector(f"{NOW}.rostrum-on-table", timeout=30000)
        page.wait_for_timeout(1500)
        table = "document.querySelector('rostrum-table').rostrum"

        # the objects stand side by side as their attributes say
        now = page.evaluate(BOX, NOW)
        numbers = page.evaluate(BOX, 'rostrum-object[name="numbers"]')
        assert now[1] == numbers[1] and now[0] < numbers[0]

        # moved by its menu, it keeps its size, a neighbour stays, and it is remembered
        _open_menu(page, NOW)
        _act(page, "move")
        page.mouse.move(700, 620, steps=8)
        page.mouse.click(700, 620)
        page.wait_for_timeout(400)
        moved = page.evaluate(BOX, NOW)
        assert moved[2:] == now[2:] and moved[:2] != now[:2]
        assert page.evaluate(BOX, 'rostrum-object[name="numbers"]') == numbers
        assert page.evaluate(NO_BLUR) == 0, "nothing of the menu stays after the move"

        # a copy on the workbench with its own place, the original stays in its tab
        _open_menu(page, 'rostrum-object[name="numbers"]')
        _act(page, "bench")
        page.wait_for_function(f"{table}.workbench.list.length===1", timeout=5000)
        page.mouse.move(700, 450)
        page.wait_for_timeout(300)
        assert page.evaluate("document.querySelector('#t-work rostrum-object[name=numbers]')!==null")
        page.click('.rostrum-rail button[data-tab="about"]', no_wait_after=True)
        page.wait_for_function(f"{table}.tab==='about'&&!{table}.flight", timeout=20000)
        assert page.evaluate("document.querySelector('.rostrum-title').textContent") == "About"
        page.click('.rostrum-rail button[data-tab="bench"]', no_wait_after=True)
        page.wait_for_function(f"{table}.tab==='bench'&&!{table}.flight", timeout=20000)
        page.wait_for_timeout(500)
        assert page.evaluate("document.querySelector('#t-bench rostrum-object[name=numbers]')!==null")
        page.click('.rostrum-rail button[data-tab="work"]', no_wait_after=True)
        page.wait_for_function(f"{table}.tab==='work'&&!{table}.flight", timeout=20000)
        page.wait_for_timeout(500)
        assert page.evaluate("document.querySelector('#t-work rostrum-object[name=numbers]')!==null")

        page.reload(wait_until="load")
        page.wait_for_selector(f"{NOW}.rostrum-on-table", timeout=30000)
        page.wait_for_timeout(1500)
        assert page.evaluate(BOX, NOW)[:2] == moved[:2]
        assert page.evaluate(f"{table}.workbench.list.length") == 1

        # the settings live in the corner, the standard arrangement is always there
        page.mouse.move(1439, 899, steps=4)
        page.mouse.click(1439, 899)
        page.wait_for_timeout(400)
        page.click('#rostrumSettings [data-set="standard"]', no_wait_after=True)
        page.wait_for_timeout(600)
        assert page.evaluate(BOX, NOW)[:2] == now[:2]

        assert errors == []
        browser.close()


@pytest.fixture
def chromium():
    playwright = pytest.importorskip("playwright.sync_api")
    with playwright.sync_playwright() as play:
        try:
            browser = play.chromium.launch(channel="msedge", headless=True, args=ARGS)
        except playwright.Error as error:
            pytest.skip(f"Microsoft Edge is not available: {error}")
        yield browser
        browser.close()


@pytest.mark.heavy
def test_workspace_filters_jump_bar_and_table_memory(chromium, demo_url):
    page = chromium.new_page(viewport={"width": 1440, "height": 900}, reduced_motion="reduce")
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.set_default_timeout(6000)
    page.goto(demo_url.replace("index.html", "workspace.html"), timeout=20000)

    def choose(host, label):
        page.locator(f"{host} .rostrum-select").click()
        page.locator(".rostrum-select-rows button:visible").filter(has_text=label).click()
        assert label in page.locator(f"{host} .rostrum-select").inner_text()

    page.wait_for_selector("#trend svg")
    assert page.locator("#stops button").count() == 5
    assert page.locator("#stops").evaluate("el => getComputedStyle(el).pointerEvents") == "none"
    page.get_by_role("button", name="Calendar", exact=True).click()
    page.get_by_role("button", name="Last 7 days").click()
    choose("#filters", "Side door")
    assert page.locator("#days tr").count() == 7
    assert page.locator("#trend rect[data-m]:not([data-m$='~'])").count() == 7
    assert "Side door" in page.locator("#scope").text_content()
    north = page.locator("#days").text_content()
    page.mouse.move(440, 895)
    page.locator("#stops button").filter(has_text="Top days").click()
    page.wait_for_function("document.getElementById('ranking').getBoundingClientRect().bottom < innerHeight")
    page.mouse.move(440, 450)
    page.wait_for_function("getComputedStyle(document.getElementById('stops')).pointerEvents === 'none'")
    page.locator("#openLog").click()
    page.wait_for_selector("#t-days.rostrum-open")
    assert page.locator("#stops").is_hidden()
    choose("#tables", "South hall")
    page.wait_for_selector("#t-overview.rostrum-open")
    assert page.locator("#days").text_content() != north
    assert page.locator("#days tr").count() == 7
    choose("#tables", "North hall")
    page.wait_for_selector("#t-days.rostrum-open")
    assert page.locator("#days").text_content() == north
    page.locator("#edit").click()
    page.wait_for_selector("#t-overview.rostrum-open")
    page.locator("#reset").click()
    assert page.locator("#days tr").count() == 30
    assert page.locator("#gate").input_value() == "all"
    page.locator("#tabs [data-tab=days]").click()
    page.wait_for_selector("#t-days.rostrum-open #log .rostrum-scrollbar[data-axis=y]:not([hidden])")
    page.locator("#jump").click()
    page.get_by_role("menuitem", name="Last day").click()
    assert page.locator("#log .scroll").evaluate("el => el.scrollTop > 0")
    assert not errors
    page.close()


def _api_page(browser, demo_url, init=None):
    context = browser.new_context(viewport={"width": 1440, "height": 900})
    if init:
        context.add_init_script(init)
    page = context.new_page()
    page.errors = []
    page.on("pageerror", lambda exc: page.errors.append(str(exc)))
    page.goto(demo_url.replace("demo/index.html", "tests/api.html"), wait_until="load")
    page.wait_for_function("window.rostrum&&document.querySelector('#first.rostrum-on-table')", timeout=30000)
    page.wait_for_timeout(800)
    return page


@pytest.mark.heavy
def test_the_example_of_the_readme_starts_and_its_rail_works(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    assert page.evaluate(BOX, "#first")[2] > 0
    page.click('nav button[data-tab="details"]', no_wait_after=True)
    page.wait_for_function("rostrum.tab==='details'&&!rostrum.flight", timeout=20000)
    page.wait_for_timeout(300)
    assert page.evaluate(BOX, "#third")[2] > 0
    assert page.errors == []


@pytest.mark.heavy
def test_a_figure_changed_twice_during_its_run_ends_on_the_true_value(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    final = page.evaluate("""async()=>{
      const v=document.getElementById('total'),cell=v.parentElement;
      for(const value of ['7654321','7654322','7654323']){
        v.textContent=value;
        rostrum.fx.reading(cell,0,false,0);
        await new Promise(r=>setTimeout(r,60));
        rostrum.fx.reading(cell,0,false,0);
        await new Promise(r=>setTimeout(r,40));
      }
      await new Promise(r=>setTimeout(r,1200));
      return v.textContent;}""")
    assert final == "7654323"
    assert page.errors == []


@pytest.mark.heavy
def test_changing_one_part_of_a_reading_settles_its_other_digits(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    actual = page.evaluate("""async()=>{
      const {Digits}=await import('../draw/digits.js'), d=new Digits(), el=document.createElement('div');
      el.innerHTML='<span>123456</span><small>kHz</small>';
      el.setAttribute('aria-busy','false');
      const random=Math.random;
      try {
        Math.random=()=>0.7;
        d.run(el,0,5000);
        const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
        for(let i=0;i<10&&el.textContent==='123456kHz';i++) await frame();
        const during=el.textContent;
        el.lastChild.firstChild.data='MHz';
        await frame();
        return [during,el.textContent,d.running.size,el.getAttribute('aria-busy')];
      } finally { Math.random=random; d.stop(); }
    }""")
    assert actual == ["777777kHz", "123456MHz", 0, "false"]
    assert page.errors == []


@pytest.mark.heavy
def test_a_hidden_object_stops_waiting_and_an_old_answer_cannot_release_a_new_hold(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate("""()=>{const r=rostrum;
      window.said=[];
      r.options.report=(name,error)=>said.push([name,error.message]);
      r.options.surfaces=s=>[...s.querySelectorAll('.card:not([hidden])')];
      r.section.insertAdjacentHTML('beforeend','<div class="card" id="held"><h2>Title</h2><p>Data</p></div>');
      r.holdDrawing(r.tab,new Promise(resolve=>window.old=resolve));r.collect();}""")
    page.wait_for_selector("#held.rostrum-waiting", state="attached", timeout=5000)
    assert page.evaluate("getComputedStyle(document.querySelector('#held h2')).position") != "fixed"
    page.evaluate("""()=>{const r=rostrum;
      r.holdDrawing(r.tab,new Promise(resolve=>window.latest=resolve));r.collect();old();}""")
    page.wait_for_selector("#held.rostrum-waiting", state="attached", timeout=5000)
    assert page.evaluate("rostrum.holds.has(rostrum.tab)&&!rostrum.section.matches('.rostrum-loaded')")
    page.evaluate("()=>{held.hidden=true; latest()}")
    page.wait_for_function("!rostrum.holds.busy&&!rostrum.section.matches('.rostrum-held')", timeout=5000)
    page.evaluate("()=>{held.hidden=false;rostrum.collect()}")
    page.wait_for_selector("#held.rostrum-lit", state="attached", timeout=5000)
    assert page.evaluate("[rostrum.updates.waiting.has(held),getComputedStyle(held).pointerEvents]") == [False, "auto"]
    page.evaluate("()=>rostrum.holdDrawing(rostrum.tab,Promise.reject(new Error('request failed')))")
    page.wait_for_function("said.length&&!rostrum.holds.busy", timeout=5000)
    assert page.evaluate("[said,rostrum.section.matches('.rostrum-loaded,.rostrum-held')]") == [
        [["holdDrawing:overview", "request failed"]], False,
    ]
    assert page.errors == []


@pytest.mark.heavy
def test_a_return_flight_releases_its_queue_even_if_no_frames_arrive(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    state = page.evaluate("""async()=>{
      const r=rostrum, ran=[];
      r.sectionOf('details').classList.add('rostrum-loaded');
      window.requestAnimationFrame=()=>9999;
      r.open('details');
      const waits=r.flight.waits;
      r.later('row',()=>ran.push(!!r.flight));
      const result=await Promise.race([
        Promise.all([r.turn(),r.lazy.drained(),r.whenCalm()]).then(()=>true),
        new Promise(resolve=>setTimeout(()=>resolve(false),4000))
      ]);
      return [waits,result,ran,!!r.flight,r.plane.style.pointerEvents,r.camera.inMotion,r.lazy.queue.length];
    }""")
    assert state == [True, True, [False], False, "", False, 0]
    assert page.errors == []


@pytest.mark.heavy
def test_resize_keeps_home_and_the_other_tab_reachable(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate("()=>{rostrum.flightOn=false;rostrum.open('details');rostrum.open('overview')}")
    page.set_viewport_size({"width": 390, "height": 850})
    page.wait_for_function("rostrum.compact")
    assert page.evaluate(BOX, "#first")[:3:2] == [12, 366]
    page.evaluate("rostrum.open('details')")
    assert page.evaluate(BOX, "#third")[0] == 12
    page.set_viewport_size({"width": 1440, "height": 900})
    page.wait_for_function("!rostrum.compact")
    assert page.evaluate(BOX, "#third")[0] == 24
    page.evaluate("rostrum.open('overview')")
    assert page.evaluate(BOX, "#first")[0] == 24
    assert page.errors == []


@pytest.mark.heavy
def test_workbench_follows_replaced_objects_in_both_directions(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    state = page.evaluate("""()=>{
      const r=rostrum, source=r.section, old=source.querySelector('#first');
      r.flightOn=false;
      r.workbench.send(r.objectOf(old));
      const fresh=old.cloneNode(false);
      fresh.textContent='new';
      old.replaceWith(fresh);r.collect();r.open('bench');
      const current=r.section.querySelector('#first')===fresh;
      const latest=fresh.cloneNode(false);
      latest.textContent='latest';
      source.prepend(latest);r.open('overview');
      const only=[...r.plane.querySelectorAll('#first')].map(e=>e.textContent);
      r.open('bench');
      return [current,only,r.section.querySelector('#first')===latest];
    }""")
    assert state == [True, ["latest"], True]
    assert page.errors == []


@pytest.mark.heavy
def test_destroy_cancels_ground_motion_and_detaches_the_open_list(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    state = page.evaluate("""async()=>{
      const {dressSelect}=await import('../controls/controls.js'), r=rostrum, section=r.section;
      const select=section.querySelector('#first').appendChild(document.createElement('select'));
      select.innerHTML='<option>A</option><option>B</option>';
      const {plate,list,open}=dressSelect(select);
      open();
      r.slideGrounds([{tab:r.tab,section,dx:50,dy:80}]);
      const started=[list.isConnected,!!section.style.transform];
      r.destroy();
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      return [started,list.isConnected,plate.style.visibility,section.style.transform];
    }""")
    assert state == [[True, True], False, "", ""]
    assert page.errors == []


@pytest.mark.heavy
def test_the_map_raster_is_small_and_a_failed_snapshot_keeps_its_original_error(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    state = page.evaluate("""()=>{
      const r=rostrum, canvas=document.createElement('canvas'), failures=[];
      canvas.width=2048;canvas.height=1024;
      canvas.style.cssText='width:400px;height:200px';
      const ctx=canvas.getContext('2d');
      ctx.fillStyle='red';ctx.fillRect(0,0,2048,1024);
      document.getElementById('first').append(canvas);
      r.collect();r.maps.build();
      const copy=r.maps.host.querySelector('canvas'), pixel=copy.getContext('2d').getImageData(1,1,1,1).data[0];
      r.options.report=(name,error)=>failures.push([name,error.name]);
      const write=Storage.prototype.setItem;
      try {
        Storage.prototype.setItem=()=>{throw new DOMException('full','QuotaExceededError')};
        r.settings.toggle(true);
        r.settings.panel.querySelector('[data-set="take"]').click();
      } finally {Storage.prototype.setItem=write}
      return [copy.width<400,copy.style.width,pixel,failures,r.settings.panel.querySelectorAll('.rostrum-shot').length];
    }""")
    assert state == [True, "400px", 255, [["store.write:api-test.rostrumShots.overview", "QuotaExceededError"]], 0]
    assert page.errors == []


@pytest.mark.heavy
def test_two_readings_with_one_label_in_two_objects_are_two_readings(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    keys = page.evaluate("""()=>[rostrum.fx.scope(document.getElementById('total')),rostrum.fx.scope(document.getElementById('total2'))]""")
    assert keys[0] != keys[1]


@pytest.mark.heavy
def test_a_tab_can_be_left_with_an_object_held_to_the_lens(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate("()=>{rostrum.flightOn=false;const o=rostrum.objectOf(document.getElementById('first'));o.togglePin();rostrum.collect();rostrum.open('details');}")
    page.wait_for_timeout(300)
    page.evaluate("rostrum.camera.moveTo(rostrum.camera.x+50,rostrum.camera.y+50)")
    page.wait_for_timeout(500)
    assert page.errors == []
    page.evaluate("rostrum.open('overview')")
    page.wait_for_timeout(300)
    assert page.evaluate("document.getElementById('first').classList.contains('rostrum-pinned')")
    assert page.errors == []


@pytest.mark.heavy
def test_the_table_is_drawn_once_in_a_frame_while_the_camera_moves(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    if not page.evaluate("!!rostrum.scene.gl"):
        pytest.skip("no WebGL scene in this browser")
    most = page.evaluate("""async()=>{
      const scene=rostrum.scene,draw=scene.draw.bind(scene),drawn={};
      let frame=0,on=true;
      scene.draw=now=>{drawn[frame]=(drawn[frame]||0)+1;draw(now)};
      const tick=()=>{frame+=1;if(on)requestAnimationFrame(tick)};
      requestAnimationFrame(tick);
      for(let i=0;i<8;i++){
        rostrum.camera.moveTo(rostrum.camera.goalX+60,rostrum.camera.goalY+20);
        await new Promise(r=>setTimeout(r,70));
      }
      await new Promise(r=>setTimeout(r,1200));
      on=false;
      const counts=Object.values(drawn);
      return [counts.length,counts.filter(n=>n>1).length];}""")
    # the frame in which a movement starts may hold a draw the table asked for before it
    assert most[0] > 8 and most[1] <= 2, most
    assert page.errors == []


def _width_painted_of(page, selector):
    """How wide the browser paints an object of the table when a word on it changes colour, from the clip of its Paint event in a trace"""
    cdp = page.context.new_cdp_session(page)
    events, done = [], []
    cdp.on("Tracing.dataCollected", lambda data: events.extend(data["value"]))
    cdp.on("Tracing.tracingComplete", lambda _: done.append(1))
    cdp.send("Tracing.start", {"transferMode": "ReportEvents", "traceConfig": {"includedCategories": ["devtools.timeline"]}})
    page.evaluate("""async(selector)=>{
      const word=document.querySelector(selector).querySelector('h3');
      word.style.color=word.style.color?'':'rgb(200,120,100)';
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));}""", selector)
    page.wait_for_timeout(200)
    cdp.send("Tracing.end")
    for _ in range(200):
        if done:
            break
        page.wait_for_timeout(50)
    cdp.detach()
    name = f"id='{selector[1:]}'"
    clips = [e["args"]["data"]["clip"] for e in events if e.get("name") == "Paint" and e.get("ph") == "X" and name in str(e["args"].get("data", {}).get("nodeName"))]
    assert clips, [e["args"].get("data", {}).get("nodeName") for e in events if e.get("name") == "Paint"]
    return max(abs(clip[2] - clip[0]) for clip in clips)


@pytest.mark.heavy
def test_what_lies_under_the_plane_is_painted_whole_so_a_camera_move_paints_nothing_again(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.wait_for_function("rostrum.isCalm", timeout=10000)
    held = page.evaluate("[rostrum.planeHeld.playState,rostrum.planeHeld.currentTime,getComputedStyle(rostrum.plane).rotate,rostrum.plane.getAnimations().length]")
    assert held == ["paused", 0, "0deg", 1], held
    # the browser paints an object with no window around the frame, so a move of the plane leaves nothing to paint
    assert _width_painted_of(page, "#first") > 10_000_000
    # the camera writes the transform of the plane itself, so the move reaches the screen
    page.evaluate("rostrum.camera.jump(rostrum.camera.x+40)")
    page.evaluate("rostrum.camera.apply()")
    assert page.evaluate("rostrum.plane.style.transform").startswith("translate(")
    # without the held animation the same object is painted inside a window that follows the frame, which is what a move pays for
    page.evaluate("()=>{const held=rostrum.planeHeld;held.oncancel=null;held.cancel();}")
    page.wait_for_timeout(300)
    assert 1440 < _width_painted_of(page, "#first") < 100_000
    assert page.errors == []


@pytest.mark.heavy
def test_the_animation_held_on_the_plane_comes_back_after_a_page_ends_all_animations(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    state = "[rostrum.planeHeld.playState,rostrum.planeHeld.currentTime,rostrum.plane.getAnimations().length]"
    page.evaluate("document.getAnimations().forEach(a=>a.finish())")
    page.wait_for_timeout(200)
    assert page.evaluate(state) == ["paused", 0, 1]
    page.evaluate("document.getAnimations().forEach(a=>a.cancel())")
    page.wait_for_timeout(200)
    assert page.evaluate(state) == ["paused", 0, 1]
    # a table taken off the page leaves nothing on its plane
    page.evaluate("rostrum.destroy()")
    assert page.evaluate("[document.querySelector('main .content').getAnimations().length,rostrum.planeHeld]") == [0, None]
    assert page.errors == []


@pytest.mark.heavy
def test_the_light_of_the_room_asked_for_again_starts_no_turn_and_asks_the_table_for_no_draw(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    if not page.evaluate("!!rostrum.scene.gl"):
        pytest.skip("no WebGL scene in this browser")
    told = page.evaluate("""async()=>{
      const scene=rostrum.scene,wait=ms=>new Promise(r=>setTimeout(r,ms));
      let asked=0;const request=scene.request.bind(scene);scene.request=()=>{asked++;return request();};
      rostrum.roomLight([.8,.86,.96]);
      const turned={asked,at:scene.room.at,to:scene.room.to.join()};
      await wait(60);
      asked=0;
      // a site says its state on a timer, the same colour again and again
      rostrum.roomLight([.8,.86,.96]);
      const again={asked,at:scene.room.at};
      rostrum.roomLight([1,1,1]);
      const back={asked,later:scene.room.at>turned.at,to:scene.room.to.join()};
      return {turned,again,back};}""")
    # a new colour turns the room, the same colour leaves the turn where it was and asks for nothing, the next new colour turns again
    assert told["turned"]["asked"] >= 1 and told["turned"]["to"] == "0.8,0.86,0.96", told
    assert told["again"] == {"asked": 0, "at": told["turned"]["at"]}, told
    assert told["back"]["asked"] >= 1 and told["back"]["later"] and told["back"]["to"] == "1,1,1", told
    assert page.errors == []


@pytest.mark.heavy
def test_a_scene_stopped_and_started_again_reports_no_lost_context(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    if not page.evaluate("!!rostrum.scene.gl"):
        pytest.skip("no WebGL scene in this browser")
    told = page.evaluate("""async()=>{
      const scene=rostrum.scene,told=[];
      scene.report=(name,error)=>told.push(`${name}: ${error.message}`);
      scene.stop();
      scene.start();
      // the old context is lost a moment after stop, by then the new scene is running
      await new Promise(r=>setTimeout(r,600));
      return [told,!!scene.gl,document.querySelectorAll('#rostrumCanvas').length];}""")
    assert told == [[], True, 1], told
    assert page.errors == []


@pytest.mark.heavy
def test_the_scratches_are_painted_once_for_a_page_and_on_a_small_tile_without_a_gpu(chromium, demo_url):
    seen = """window.tiles=[];const upload=WebGL2RenderingContext.prototype.texImage2D;
      WebGL2RenderingContext.prototype.texImage2D=function(...a){const from=a[a.length-1];
        // the names of the grounds go to the other unit
        if(from instanceof HTMLCanvasElement&&this.getParameter(this.ACTIVE_TEXTURE)===this.TEXTURE0)window.tiles.push(from);
        return upload.apply(this,a);};"""
    page = _api_page(chromium, demo_url, init=seen)
    if not page.evaluate("!!rostrum.scene.gl&&rostrum.scene.software"):
        pytest.skip("this browser has a GPU or no WebGL scene")
    assert page.evaluate("window.tiles.map(tile=>tile.width)") == [1024]
    # a table laid in place of another starts a new scene, which takes the tile painted before
    page.evaluate("()=>{rostrum.scene.stop();rostrum.scene.start();}")
    assert page.evaluate("[window.tiles.length,window.tiles[1]===window.tiles[0]]") == [2, True]
    # a GPU that was reset leaves canvases empty, so what comes back after a loss is painted again
    page.evaluate("""async()=>{const s=rostrum.scene,lose=s.gl.getExtension('WEBGL_lose_context');s.report=()=>{};
      const back=new Promise(r=>s.canvas.addEventListener('webglcontextrestored',r));
      s.canvas.addEventListener('webglcontextlost',()=>setTimeout(()=>lose.restoreContext(),50));lose.loseContext();await back;}""")
    assert page.evaluate("[window.tiles.length,window.tiles[2]===window.tiles[0],window.tiles[2].width]") == [3, False, 1024]
    assert page.errors == []


@pytest.mark.heavy
def test_a_button_of_the_mouse_lost_outside_the_page_does_not_keep_the_camera(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.mouse.move(1200, 700)
    page.mouse.down()
    page.mouse.move(1100, 600, steps=3)
    page.evaluate("window.dispatchEvent(new Event('blur'))")
    page.mouse.up()
    at = page.evaluate("[rostrum.camera.goalX,rostrum.camera.goalY]")
    page.mouse.move(800, 300, steps=3)
    page.wait_for_timeout(200)
    assert page.evaluate("[rostrum.camera.goalX,rostrum.camera.goalY]") == at


@pytest.mark.heavy
def test_broken_storage_does_not_stop_the_start(chromium, demo_url):
    page = _api_page(chromium, demo_url, init="localStorage.setItem('api-test.rostrumSpots.overview','{not json')")
    assert page.evaluate(BOX, "#first")[2] > 0
    assert page.errors == []


@pytest.mark.heavy
def test_a_dialog_beside_the_tabs_opens_and_closes(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate("""()=>{const d=document.createElement('dialog');d.id='note';d.textContent='a note';rostrum.plane.append(d);}""")
    shown = "getComputedStyle(document.getElementById('note')).display"
    assert page.evaluate(shown) == "none"
    page.evaluate("document.getElementById('note').showModal()")
    assert page.evaluate(shown) == "block"
    assert page.evaluate("document.getElementById('note').offsetHeight") > 0
    page.keyboard.press("Escape")
    assert page.evaluate(shown) == "none"
    assert page.errors == []


@pytest.mark.heavy
def test_an_object_hidden_and_shown_again_is_drawn_again(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    lit = "document.getElementById('first').classList.contains('rostrum-lit')"
    assert page.evaluate(lit)
    page.evaluate("()=>{const el=document.getElementById('first');el.hidden=true;rostrum.collect();rostrum.drawAgain(el);}")
    assert not page.evaluate(lit)
    page.evaluate("()=>{document.getElementById('first').hidden=false;rostrum.collect();}")
    page.wait_for_function(lit, timeout=5000)
    assert page.errors == []


@pytest.mark.heavy
def test_new_contents_are_drawn_under_an_outline_that_stays(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    born = page.evaluate("rostrum.fx.born.get(document.getElementById('first'))")
    assert born is not None
    page.evaluate("()=>{const el=document.getElementById('first');el.insertAdjacentHTML('beforeend','<p>new words</p>');rostrum.drawContent(el);}")
    assert page.evaluate("document.getElementById('first').classList.contains('rostrum-lit')")
    assert page.evaluate("rostrum.fx.born.get(document.getElementById('first'))") == born
    assert page.errors == []


@pytest.mark.heavy
def test_an_object_named_constructor_has_no_place_yet(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    assert page.evaluate("(()=>{const e=document.getElementById('first');e.id='constructor';const o=rostrum.objectOf(e);return o.spot===undefined&&o.pin===undefined})()")


@pytest.mark.heavy
def test_destroy_leaves_nothing_behind(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    native = page.evaluate("()=>{const t=document.createElement('div');return t.scrollIntoView.toString().includes('native code')}")
    assert native is False
    page.evaluate("rostrum.destroy()")
    state = page.evaluate("""()=>[document.createElement('div').scrollIntoView.toString().includes('native code'),
      ['rostrumCanvas','rostrumTray','rostrumNotch','rostrumCorner','rostrumSettings','rostrumViewfinder','rostrumLens','rostrumTabMap'].filter(id=>document.getElementById(id)),
      'rostrum' in document.documentElement.dataset]""")
    assert state == [True, [], False]
    at = page.evaluate("rostrum.camera.y")
    page.mouse.move(700, 400)
    page.mouse.wheel(0, 300)
    page.wait_for_timeout(300)
    assert page.evaluate("rostrum.camera.y") == at
    assert page.errors == []


@pytest.mark.heavy
def test_a_title_cannot_inject_markup_and_a_bad_start_opens_the_first_tab(chromium, demo_url):
    page = chromium.new_context().new_page()
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.goto(demo_url, wait_until="load")
    page.wait_for_selector('rostrum-object[name="now"].rostrum-on-table', timeout=30000)
    page.evaluate("""()=>{document.querySelector('rostrum-table').remove();
      document.body.insertAdjacentHTML('beforeend','<rostrum-table storage="x." start="nope"><rostrum-tab name="a" title="&lt;img id=injected src=x&gt;"><rostrum-object name="o">x</rostrum-object></rostrum-tab></rostrum-table>');}""")
    page.wait_for_selector('rostrum-object[name="o"].rostrum-on-table', timeout=10000)
    assert page.evaluate("document.getElementById('injected')") is None
    assert errors == []


@pytest.mark.heavy
def test_the_stops_of_a_table_of_elements_name_its_objects_and_leave_with_it(chromium, demo_url):
    page = chromium.new_context(viewport={"width": 1440, "height": 900}).new_page()
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.goto(demo_url, wait_until="load")
    page.wait_for_selector('rostrum-object[name="now"].rostrum-on-table', timeout=30000)
    page.evaluate("""()=>{document.querySelector('rostrum-table').remove();
      document.body.insertAdjacentHTML('beforeend','<rostrum-table storage="s." stops="Places"><rostrum-tab name="a" title="A">'
        +'<rostrum-object name="o1"><h3>One</h3>x</rostrum-object><rostrum-object name="o2" stop="Two">y</rostrum-object>'
        +'<rostrum-object name="o3">no title</rostrum-object></rostrum-tab></rostrum-table>');}""")
    page.wait_for_selector('rostrum-object[name="o2"].rostrum-on-table', timeout=10000)
    page.wait_for_timeout(400)
    bar = """(()=>{const bar=document.querySelector('nav.rostrum-stops');return bar&&{label:bar.getAttribute('aria-label'),hidden:bar.hidden,
      words:[...bar.querySelectorAll('button')].map(b=>b.textContent),lit:bar.querySelectorAll('button.on').length,
      marked:document.documentElement.hasAttribute('data-rostrum-stops')}})()"""
    assert page.evaluate(bar) == {"label": "Places", "hidden": False, "words": ["One", "Two"], "lit": 1, "marked": True}
    page.evaluate("document.querySelector('rostrum-table').remove()")
    page.wait_for_timeout(100)
    assert page.evaluate(bar) is None and page.evaluate("document.documentElement.hasAttribute('data-rostrum-stops')") is False
    assert errors == []


def _demo(browser, demo_url):
    page = browser.new_context(viewport={"width": 1440, "height": 900}).new_page()
    page.errors = []
    page.on("pageerror", lambda exc: page.errors.append(str(exc)))
    page.goto(demo_url, wait_until="load")
    page.wait_for_selector(f"{NOW}.rostrum-on-table", timeout=30000)
    page.wait_for_timeout(1500)
    return page


@pytest.mark.heavy
def test_the_page_load_draws_every_layer_of_both_focus_fields_once_so_the_first_menu_waits_for_no_programs(chromium, demo_url):
    seen = """window.warmed=[];new MutationObserver(records=>{for(const r of records)for(const n of r.addedNodes)
      if(n.classList&&n.classList.contains('rostrum-focus'))window.warmed.push([n.style.backdropFilter,!!n.style.maskImage,n.style.opacity]);
    }).observe(document,{childList:true,subtree:true});"""
    page = _api_page(chromium, demo_url, init=seen)
    warmed = page.evaluate("window.warmed")
    # each blur of the field of an object and of a dropdown with its mask, all but invisible, and none of them stays
    assert [blur for blur, _, _ in warmed] == [
        "blur(1px) brightness(0.99)", "blur(3px) brightness(0.95)", "blur(6px) brightness(0.86)", "blur(12px) brightness(0.68)",
        "blur(1.5px) brightness(0.97)", "blur(4px) brightness(0.9)", "blur(10px) brightness(0.7)"], warmed
    assert all(mask and opacity == "0.01" for _, mask, opacity in warmed), warmed
    assert page.evaluate("document.querySelectorAll('.rostrum-focus').length") == 0
    assert page.errors == []


@pytest.mark.heavy
def test_a_menu_pulls_focus_and_gives_it_back(chromium, demo_url):
    page = _demo(chromium, demo_url)
    _open_menu(page, NOW)
    assert page.evaluate(NO_BLUR) > 0
    # nothing is drawn behind the words of a row
    plain = page.evaluate("""()=>{const s=getComputedStyle(document.querySelector('#rostrumTray [data-act="move"]'));return [s.backgroundColor,s.backgroundImage,s.boxShadow,s.textDecorationLine]}""")
    assert plain == ["rgba(0, 0, 0, 0)", "none", "none", "none"]
    page.keyboard.press("Escape")
    page.mouse.move(300, 860)
    page.wait_for_timeout(1500)
    assert page.evaluate(NO_BLUR) == 0
    assert page.errors == []


@pytest.mark.heavy
def test_the_blur_of_a_page_popup_in_a_plain_block_stands_round_the_popup(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    # the block holding the popup is not positioned and lies low in its object: the layers stand in the object, not in the block
    page.evaluate("""()=>{document.getElementById('first').insertAdjacentHTML('beforeend','<div id="low" style="margin-top:160px"><button id="lowOpen" type="button">open</button>'+
      '<div id="lowPopup" data-rostrum-popup hidden style="position:relative;z-index:6"><p>first line of the popup</p><p>second line</p></div></div>');rostrum.dress();
      document.getElementById('lowPopup').hidden=false;}""")
    page.wait_for_function("[...document.querySelectorAll('.rostrum-focus')].some(l=>l.getBoundingClientRect().width>0)", timeout=5000)
    page.wait_for_timeout(400)
    edges = page.evaluate("""(()=>{const p=document.getElementById('lowPopup'),r=p.getBoundingClientRect(),k=r.width/p.offsetWidth;
      return [...document.querySelectorAll('.rostrum-focus')].filter(l=>l.getBoundingClientRect().width>0).map(l=>{const b=l.getBoundingClientRect();
        return [Math.round((r.left-b.left)/k),Math.round((b.bottom-r.bottom)/k),Math.round((b.top-r.top)/k)]})})()""")
    assert edges, "the popup has a field"
    for left, below, top in edges:
        # each layer reaches past the popup by its own reach, and stops at the button above it
        assert 0 <= left <= 80 and left == below and -10 <= top <= 2, edges
    assert page.errors == []


@pytest.mark.heavy
def test_the_blur_and_the_words_of_a_menu_come_up_on_one_clock(chromium, demo_url):
    page = _demo(chromium, demo_url)
    clock = page.evaluate(
        f"""()=>new Promise(done=>{{const d=document.querySelector('rostrum-table').rostrum;d.tray.show(d.objectOf(document.querySelector('{NOW}')));
          const look=()=>{{const task=[...d.writing.tasks][0],layer=document.querySelector('.rostrum-focus');
            if(!task||!layer||!layer.getAnimations().length){{requestAnimationFrame(look);return;}}
            const a=layer.getAnimations()[0];done([a.effect.getTiming().duration,task.span,performance.now()-task.start,Number(a.currentTime)]);}};look();}})"""
    )
    assert clock[0] == clock[1], "the blur takes as long as the words"
    assert abs(clock[2] - clock[3]) < 40, "and starts with them"
    assert page.errors == []


@pytest.mark.heavy
def test_the_light_on_a_figure_is_counted_from_the_page_and_does_not_care_where_the_camera_is(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    place = """(()=>{rostrum.options.accents='#total';rostrum.collect();const r=rostrum.scene.emittersOf('overview').find(p=>p.kind==='accent');return [r.x,r.y,r.w,r.h]})()"""
    screen = """(()=>{const r=document.getElementById('total').getBoundingClientRect(),k=rostrum.camera.scale;return [rostrum.camera.x+(r.left-innerWidth/2)*k,rostrum.camera.y+(r.top-innerHeight/2)*k,r.width*k,r.height*k]})()"""
    counted, seen = page.evaluate(place), page.evaluate(screen)
    assert all(abs(a - b) < 1.5 for a, b in zip(counted, seen)), (counted, seen)
    page.evaluate("rostrum.camera.tilt=0.15;rostrum.camera.h=5000;rostrum.camera.x+=400;rostrum.camera.apply();")
    assert page.evaluate(place) == counted
    assert page.errors == []


@pytest.mark.heavy
def test_a_figure_in_a_closed_details_gives_no_light_until_it_is_opened(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    lit = page.evaluate(
        """()=>{document.getElementById('first').insertAdjacentHTML('beforeend','<details id="fold"><summary>More</summary><div id="hidden" style="height:40px">9</div></details>');
          rostrum.options.accents='#hidden';const count=()=>{rostrum.collect();return rostrum.scene.emittersOf('overview').filter(r=>r.kind==='accent').length;};
          const shut=count(),el=document.getElementById('hidden'),size=el.offsetWidth*el.offsetHeight;
          document.getElementById('fold').open=true;return [shut,size,count()];}"""
    )
    # a number of a closed details has a size but gives no light until it is opened
    assert lit[1] > 0 and lit[0] == 0 and lit[2] == 1, lit
    assert page.errors == []


LIGHTS_NOW = """(()=>{const c=rostrum.camera,out=rostrum.scene.lights({x:c.x,y:c.y,h:c.h}),list=rostrum.scene.emittersOf('overview'),
  plate=list.find(r=>r.kind==='plate'&&r.owner.id==='first'),accent=list.find(r=>r.kind==='accent');
  const power=r=>{for(let i=0;i<out.used;i++)if(Math.abs(out.rects[i*4]-r.x)<0.5&&Math.abs(out.rects[i*4+2]-r.w)<0.5&&Math.abs(out.rects[i*4+3]-r.h)<0.5)return Math.abs(out.tints[i*4+3]);return 0;};
  return [power(plate),power(accent)];})()"""


@pytest.mark.heavy
def test_the_glow_of_a_figure_comes_after_the_outline_of_its_object(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    # the figure was found on the page long before its object was drawn, as in a tab held for its data
    page.evaluate("()=>{rostrum.options.accents='#total';rostrum.collect();for(const k of rostrum.emitters.since.keys())rostrum.emitters.since.set(k,performance.now()-5000);rostrum.collect();}")
    born = "(ago)=>{rostrum.fx.born.set(document.getElementById('first'),performance.now()-ago);}"
    # the light of the object came on 300 ms ago: its outline is coming up, the glow of its figure waits
    page.evaluate(born, 300)
    plate, glow = page.evaluate(LIGHTS_NOW)
    assert plate > 0.1 and glow < plate * 0.01, (plate, glow)
    # the outline is drawn, the glow rises after it
    page.evaluate(born, 2000)
    plate, glow = page.evaluate(LIGHTS_NOW)
    assert plate > 0.1 and glow > 0.1, (plate, glow)
    assert page.errors == []


@pytest.mark.heavy
def test_an_object_is_drawn_forms_first_then_words_from_the_largest_type(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    plan = page.evaluate(
        """()=>{const el=document.getElementById('second');
          el.insertAdjacentHTML('beforeend','<div style="border:1px solid red;height:300px"><div style="height:30px;background:rgb(1,2,3)"></div><p style="font-size:30px">Large</p><p style="font-size:12px">small</p></div>');
          rostrum.writing.tasks.clear();
          const before=performance.now();rostrum.fx.draft(el,0);
          const forms=[...el.querySelectorAll('div')].flatMap(e=>e.getAnimations().map(a=>[e.offsetWidth*e.offsetHeight,a.effect.getTiming().delay]));
          const words=[...rostrum.writing.tasks].map(t=>[Math.round(parseFloat(getComputedStyle(t.nodes[0].node.parentElement).fontSize)),t.start-before]);
          const hidden=CSS.highlights.get('rostrum-hidden').size;
          return {forms,words,hidden};}"""
    )
    forms = sorted(plan["forms"], key=lambda f: -f[0])
    assert [f[1] for f in forms] == sorted(f[1] for f in forms), "the larger the form, the earlier"
    words = sorted(plan["words"], key=lambda w: w[1])
    assert [w[0] for w in words] == sorted((w[0] for w in words), reverse=True), "the larger the type, the earlier"
    assert words[0][1] > forms[-1][1] * 0.8, "words come after the forms"
    assert plan["hidden"] > 0
    assert page.errors == []


@pytest.mark.heavy
def test_a_repaint_of_a_known_place_does_not_draw_again_and_a_grown_object_slides(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate("document.getElementById('first').insertAdjacentHTML('beforeend','<div id=\"slot\"><p>one</p></div>')")
    page.wait_for_timeout(600)
    page.wait_for_function("rostrum.writing.tasks.size===0", timeout=10000)
    page.evaluate("document.getElementById('slot').innerHTML='<p>one</p>'")
    page.wait_for_timeout(100)
    assert page.evaluate("rostrum.writing.tasks.size") == 0
    slid = page.evaluate(
        """async()=>{const a=document.getElementById('first'),o=rostrum.objectOf(a);o.placedAt={...o.placedAt,y:o.placedAt.y-40};
          rostrum.collect();return [!!o.slide,o.slide&&o.slide.dy,a.getAnimations().some(x=>String(x.effect.getKeyframes()[0].transform).includes('translateY'))]}"""
    )
    assert slid == [True, -40, True]
    assert page.errors == []


@pytest.mark.heavy
def test_an_object_of_a_held_tab_is_not_seen_until_the_data_lie_in_it(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    held = page.evaluate(
        """async()=>{let done;const loaded=new Promise(r=>{done=r;});window.__done=done;
          rostrum.holdDrawing(rostrum.tab,loaded);
          rostrum.section.insertAdjacentHTML('beforeend','<div id="late" class="card" style="height:120px"><p>late words</p></div>');
          await new Promise(r=>queueMicrotask(()=>queueMicrotask(r)));
          rostrum.collect();
          const late=document.getElementById('late');
          return {table:late.matches('.rostrum-on-table'),lit:late.matches('.rostrum-lit'),seen:getComputedStyle(late).visibility,outline:rostrum.fx.struck(late)};}"""
    )
    # its size is not known yet, an outline up now would jump when the data come
    assert held == {"table": True, "lit": False, "seen": "hidden", "outline": False}
    # added before the look of waiting came up, it waits along with the others
    page.wait_for_function("(el=>el.matches('.rostrum-waiting')&&rostrum.fx.struck(el))(document.getElementById('late'))", timeout=5000)
    page.evaluate("window.__done()")
    page.wait_for_function("document.getElementById('late').matches('.rostrum-lit')", timeout=5000)
    assert page.evaluate("[getComputedStyle(document.getElementById('late')).visibility,document.querySelectorAll('.rostrum-held').length]") == ["visible", 0]
    assert page.errors == []


@pytest.mark.heavy
def test_data_that_take_too_long_do_not_keep_the_table_empty(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate(
        """()=>{rostrum.holdDrawing(rostrum.tab,new Promise(()=>{}));
          rostrum.section.insertAdjacentHTML('beforeend','<div id="late" class="card" style="height:120px"><p>late</p></div>');}"""
    )
    page.wait_for_function("document.getElementById('late').matches('.rostrum-lit')", timeout=12000)
    assert page.evaluate("document.querySelectorAll('.rostrum-held,.rostrum-loaded').length") == 0
    assert page.errors == []


WAITING = """el=>({lit:el.matches('.rostrum-lit'),waits:el.matches('.rostrum-waiting'),outline:rostrum.fx.struck(el),
  title:getComputedStyle(el.querySelector('h2')).visibility,words:getComputedStyle(el.querySelector('p')).visibility})"""
# a tab with two objects of its own, held until window.__done()
HELD_PAIR = """()=>{const card=(id,rest='')=>`<div id="${id}" class="card"${rest}><h2>Title ${id}</h2><p>words of ${id}</p></div>`;
  rostrum.section.insertAdjacentHTML('beforeend',card('quick')+card('slow'));
  for(const el of rostrum.options.surfaces(rostrum.section))el.classList.remove('rostrum-lit');
  rostrum.holdDrawing(rostrum.tab,new Promise(r=>{window.__done=r;}));rostrum.collect();}"""


@pytest.mark.heavy
def test_an_object_whose_data_came_is_drawn_while_the_others_wait_with_their_titles(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate(WITH_GPU)
    page.evaluate(HELD_PAIR)
    page.wait_for_function("document.getElementById('slow').matches('.rostrum-waiting')", timeout=5000)
    slow = page.evaluate_handle("document.getElementById('slow')")
    assert slow.evaluate(WAITING) == {"lit": False, "waits": True, "outline": True, "title": "visible", "words": "hidden"}
    assert all(0 <= scan["head"] < 1 for scan in page.evaluate("rostrum.updates.scans(performance.now())")), "a light goes round what waits"
    page.evaluate("rostrum.ready([document.querySelector('#quick p')])")
    page.wait_for_function("document.getElementById('quick').matches('.rostrum-lit')", timeout=5000)
    quick = page.evaluate_handle("document.getElementById('quick')")
    assert quick.evaluate(WAITING) == {"lit": True, "waits": False, "outline": True, "title": "visible", "words": "visible"}
    assert slow.evaluate(WAITING)["waits"] and page.evaluate("rostrum.holds.has(rostrum.tab)"), "the rest of the tab goes on waiting"
    page.evaluate("window.__done()")
    page.wait_for_function("document.getElementById('slow').matches('.rostrum-lit')&&!document.querySelector('.rostrum-held,.rostrum-waiting,.rostrum-waiting-title')", timeout=5000)
    assert slow.evaluate(WAITING)["words"] == "visible"
    assert page.errors == []


@pytest.mark.heavy
def test_an_object_that_needs_no_data_does_not_wait_and_a_title_is_written_once(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate(
        """()=>{window.__written=[];const write=rostrum.writing.write;rostrum.writing.write=function(el,...rest){window.__written.push(el);return write.call(this,el,...rest);};
          rostrum.section.insertAdjacentHTML('beforeend','<div id="still" class="card" data-rostrum-ready><h2>Filters</h2><p>a filter</p></div><div id="named" class="card"><h2><span id="its">Named inside</span><small>12 rows</small></h2><p>rows</p></div>');
          rostrum.holdDrawing(rostrum.tab,new Promise(r=>{window.__done=r;}));rostrum.collect();}"""
    )
    page.wait_for_function("document.getElementById('still').matches('.rostrum-lit')&&document.getElementById('named').matches('.rostrum-waiting')", timeout=5000)
    assert page.evaluate("document.getElementById('still').matches('.rostrum-waiting')") is False
    # the words of the title may lie in an element of it, what stands beside them comes with the data
    assert page.evaluate("['its','named'].map(id=>getComputedStyle(document.querySelector(id==='its'?'#its':'#named small')).visibility)") == ["visible", "hidden"]
    page.evaluate("window.__done()")
    page.wait_for_function("document.getElementById('named').matches('.rostrum-lit')", timeout=5000)
    page.wait_for_timeout(1200)
    assert page.evaluate("getComputedStyle(document.querySelector('#named small')).visibility") == "visible"
    assert page.evaluate("window.__written.filter(el=>el.id==='its').length") <= 1
    assert page.errors == []


@pytest.mark.heavy
def test_a_waiting_object_keeps_the_height_it_had_the_last_time(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate(HELD_PAIR)
    page.evaluate("()=>{document.querySelector('#slow p').innerHTML='<div style=\"height:420px\">rows</div>';window.__done();}")
    page.wait_for_function("document.getElementById('slow').matches('.rostrum-lit')", timeout=5000)
    page.wait_for_function("Object.values(rostrum.holds.heightsOf(rostrum.tab).h).some(h=>h>420)", timeout=8000)
    kept = page.evaluate(
        """async()=>{const el=document.getElementById('slow'),was=rostrum.objectOf(el).world.h;
          rostrum.holds.heights.clear();
          el.classList.remove('rostrum-lit');document.querySelector('#slow p').textContent='no rows yet';
          rostrum.holdDrawing(rostrum.tab,new Promise(r=>{window.__again=r;}));rostrum.collect();
          await new Promise(r=>setTimeout(r,400));
          const waiting=rostrum.objectOf(el).world.h;
          window.__again();await new Promise(r=>setTimeout(r,900));rostrum.collect();
          return {was,waiting,after:rostrum.objectOf(el).world.h};}"""
    )
    assert abs(kept["waiting"] - kept["was"]) <= 2, kept
    assert kept["after"] < kept["was"] - 200, "with its data the object is as tall as they are"
    assert page.errors == []


@pytest.mark.heavy
def test_a_mark_of_something_being_worked_out_sends_the_light_round_its_object_until_it_goes(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate(WITH_GPU)
    mark = "()=>{document.querySelector('#first').insertAdjacentHTML('beforeend','<p id=\"sum\"><span data-rostrum-busy>calculating</span></p>');}"
    heads = "rostrum.updates.scans(performance.now()).map(scan=>scan.head)"
    page.evaluate(mark)
    page.wait_for_function("rostrum.updates.busy.size===1", timeout=5000)
    assert [head >= 0 for head in page.evaluate(heads)] == [True]
    # the site writes the same mark again, the light goes on from where it was
    shift = page.evaluate("[...rostrum.updates.busy.values()][0].shift")
    page.evaluate("()=>{const sum=document.getElementById('sum');sum.innerHTML=sum.innerHTML;}")
    page.wait_for_timeout(300)
    assert page.evaluate("[...rostrum.updates.busy.values()].map(wait=>wait.shift)") == [shift]
    page.evaluate("()=>{document.getElementById('sum').textContent='42';}")
    page.wait_for_function("rostrum.updates.busy.size===0", timeout=5000)
    page.wait_for_function("rostrum.updates.passes.size===0", timeout=5000)
    page.evaluate("()=>{document.getElementById('sum').innerHTML='<span data-rostrum-busy=\"quiet\">a long one</span>';}")
    page.wait_for_timeout(300)
    assert page.evaluate("[rostrum.updates.busy.size,...document.querySelector('#sum span').getAnimations().map(a=>a.effect.getKeyframes().map(k=>k.opacity))]") == [0, ["1", "0.42", "1"]]
    assert page.errors == []


def test_every_animation_of_the_styles_has_a_name_of_its_own():
    names = re.findall(r"@keyframes\s+([\w-]+)", (ROSTRUM / "rostrum.css").read_text(encoding="utf-8"))
    assert sorted(names) == sorted(set(names))


@pytest.mark.heavy
def test_without_a_gpu_no_light_goes_round_and_the_titles_breathe(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate(WITH_GPU.replace("s.software=false", "s.software=true"))
    page.evaluate("document.documentElement.toggleAttribute('data-rostrum-software',true)")
    page.evaluate(HELD_PAIR)
    page.wait_for_function("document.getElementById('slow').matches('.rostrum-waiting')", timeout=5000)
    assert page.evaluate("rostrum.updates.scans(performance.now())") == []
    assert page.evaluate("getComputedStyle(document.querySelector('#slow h2')).animationName") == "rostrum-breathe"
    page.evaluate("window.__done()")
    page.wait_for_function("document.getElementById('slow').matches('.rostrum-lit')", timeout=5000)
    assert page.errors == []


@pytest.mark.heavy
def test_a_press_that_opens_another_tab_stays_on_that_tab(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate(
        """()=>{const b=document.createElement('button');b.id='go';b.textContent='go';b.onclick=()=>rostrum.open('details');document.getElementById('first').prepend(b);}"""
    )
    page.wait_for_timeout(300)
    box = page.evaluate(BOX, "#go")
    page.mouse.click(box[0] + box[2] / 2, box[1] + box[3] / 2)
    page.wait_for_function("!rostrum.flight&&rostrum.isCalm", timeout=8000)
    assert page.evaluate("[rostrum.tab,document.querySelector('[data-rostrum-plane]>.rostrum-open').id]")[0] == "details"
    assert page.errors == []


@pytest.mark.heavy
def test_two_tabs_let_go_at_once_are_both_drawn(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate("()=>{for(const tab of ['overview','details'])rostrum.holdDrawing(tab,Promise.resolve());}")
    page.wait_for_function("document.querySelectorAll('.rostrum-held').length===0", timeout=5000)
    assert page.errors == []


@pytest.mark.heavy
def test_an_object_that_grew_pushes_the_others_away_before_the_frame_is_painted(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    over = page.evaluate(
        """async()=>{document.getElementById('first').insertAdjacentHTML('beforeend','<div style="height:700px"><p>tall</p></div>');
          await Promise.resolve();
          return new Promise(resolve=>requestAnimationFrame(()=>{const r=rostrum.options.surfaces(rostrum.section).map(e=>{const w=rostrum.objectOf(e).world;return {left:w.x,top:w.y,right:w.x+w.w,bottom:w.y+w.h};});let n=0;
            for(let a=0;a<r.length;a++)for(let b=a+1;b<r.length;b++)if(r[a].left<r[b].right-1&&r[b].left<r[a].right-1&&r[a].top+1<r[b].bottom&&r[b].top+1<r[a].bottom)n++;
            resolve(n);}));}"""
    )
    assert over == 0
    assert page.errors == []


@pytest.mark.heavy
def test_a_tip_stands_beside_what_it_speaks_about_and_does_not_widen_its_object(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate(
        """()=>{const o=document.getElementById('second');o.style.minHeight='300px';
          o.insertAdjacentHTML('beforeend','<div id="siteTip" class="rostrum-tip" data-rostrum-about="0.2 0 0.1 1" style="display:none;position:absolute;left:0;top:0">what it says</div>');
          rostrum.collect();window.__width=o.offsetWidth;const r=o.getBoundingClientRect();
          document.getElementById('siteTip').style.display='block';}"""
    )
    page.wait_for_function("document.getElementById('rostrumPointTip').style.display==='block'", timeout=5000)
    page.wait_for_timeout(300)
    shown = page.evaluate(
        """()=>{const o=document.getElementById('second'),t=document.getElementById('rostrumPointTip'),b=t.getBoundingClientRect();
          const a=rostrum.popups.tipAbout();
          rostrum.collect();
          return {text:t.textContent,overAbout:!(b.left>=a.right||b.right<=a.left||b.top>=a.bottom||b.bottom<=a.top),near:Math.min(Math.abs(b.left-a.right),Math.abs(a.left-b.right))<20,
            source:getComputedStyle(document.getElementById('siteTip')).visibility,grown:o.offsetWidth!==window.__width,wide:rostrum.objectOf(o).widenedAt,blur:document.querySelectorAll('.rostrum-focus').length>0};}"""
    )
    assert shown == {"text": "what it says", "overAbout": False, "near": True, "source": "hidden", "grown": False, "wide": 0, "blur": True}
    page.evaluate("document.getElementById('siteTip').style.display='none'")
    page.wait_for_function("document.getElementById('rostrumPointTip').style.display==='none'", timeout=5000)
    page.wait_for_function(NO_BLUR + "===0", timeout=5000)
    page.evaluate("document.getElementById('siteTip').style.display='block'")
    page.wait_for_function("document.getElementById('rostrumPointTip').style.display==='block'", timeout=5000)
    page.evaluate("document.getElementById('siteTip').remove()")
    page.wait_for_function("document.getElementById('rostrumPointTip').style.display==='none'", timeout=5000)
    page.wait_for_function(NO_BLUR + "===0", timeout=5000)
    assert page.errors == []


@pytest.mark.heavy
def test_the_icons_and_the_blur_of_a_tip_come_up_along_with_its_lines(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    frames = page.evaluate(
        """async()=>{const o=document.getElementById('second');
          const row='<div><span style="display:inline-block;width:10px;height:10px;background:red"></span> a row of words</div>';
          o.insertAdjacentHTML('beforeend','<div id="siteTip" class="rostrum-tip" style="display:none;position:absolute">'+row.repeat(8)+'</div>');
          await new Promise(r=>setTimeout(r,200));
          document.getElementById('siteTip').style.display='block';
          const seen=[];const t0=performance.now();
          while(performance.now()-t0<900){await new Promise(r=>requestAnimationFrame(r));
            const tip=document.getElementById('rostrumPointTip'),layer=[...document.querySelectorAll('.rostrum-focus')].pop();
            if(tip.style.display==='block'&&tip.querySelectorAll('span').length)seen.push([tip.querySelectorAll('.rostrum-unwritten-mark').length,layer?parseFloat(layer.style.height)||0:0]);}
          return seen;}"""
    )
    assert frames[0][0] >= 7, "the first painted frame shows no icon yet"
    marks = [f[0] for f in frames]
    assert marks == sorted(marks, reverse=True) and marks[-1] == 0, "icons come one by one"
    heights = [f[1] for f in frames if f[1]]
    assert heights == sorted(heights) and heights[-1] > heights[0] * 1.3, "the field grows with the lines"
    assert page.errors == []


@pytest.mark.heavy
def test_an_object_says_that_its_data_are_on_their_way_and_a_quick_answer_says_nothing(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate(WITH_GPU)
    page.wait_for_function("document.getElementById('first').matches('.rostrum-lit')", timeout=5000)
    page.evaluate("()=>{rostrum.updating(rostrum.tab,new Promise(r=>{window.__land=r;}));}")
    assert page.evaluate("document.querySelectorAll('.rostrum-updating').length") == 0, "not at once, a quick answer needs no telling"
    page.wait_for_function("document.querySelectorAll('.rostrum-updating').length>0", timeout=3000)
    waiting = page.evaluate("rostrum.updates.scans(performance.now())")
    assert waiting and all(0 <= scan["head"] < 1 for scan in waiting)
    page.evaluate("window.__land()")
    page.wait_for_function("document.querySelectorAll('.rostrum-updating').length===0", timeout=3000)
    assert all(scan["head"] < 0 for scan in page.evaluate("rostrum.updates.scans(performance.now())")), "the data landed, a pass goes down"
    page.evaluate("()=>{rostrum.updating(rostrum.tab,Promise.reject(new Error('it failed')));}")
    page.wait_for_timeout(300)
    assert page.evaluate("document.querySelectorAll('.rostrum-updating').length") == 0
    assert page.errors == []


@pytest.mark.heavy
def test_a_chart_with_new_data_goes_from_what_it_showed(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    moved = page.evaluate(
        """async()=>{const o=document.getElementById('first');
          o.insertAdjacentHTML('beforeend','<div id="plot"><svg viewBox="0 0 200 100" width="200" height="100"><rect x="10" y="50" width="20" height="50" fill="red"/><rect x="40" y="20" width="20" height="80" fill="red"/></svg></div>');
          await new Promise(r=>setTimeout(r,1800));
          document.getElementById('plot').innerHTML='<svg viewBox="0 0 200 100" width="200" height="100"><rect x="10" y="10" width="20" height="90" fill="red"/><rect x="40" y="60" width="20" height="40" fill="red"/></svg>';
          await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
          const first=document.querySelector('#plot rect'),a=first.getAnimations()[0];
          return a?a.effect.getKeyframes()[0].y:null;}"""
    )
    assert moved == "50px"
    assert page.errors == []


@pytest.mark.heavy
def test_a_chart_that_changes_twice_in_a_row_moves_once_and_a_new_word_moves_only_itself(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    moved = page.evaluate(
        """async()=>{const o=document.getElementById('first'),frames=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
          const svg=(y,word)=>`<svg viewBox="0 0 200 100" width="200" height="100"><rect x="10" y="${y}" width="20" height="50" fill="red"/><rect x="40" y="20" width="20" height="80" fill="red"/><text x="0" y="9">a</text><text x="0" y="99">${word}</text></svg>`;
          o.insertAdjacentHTML('beforeend',`<div id="plot">${svg(50,'b')}</div>`);
          await new Promise(r=>setTimeout(r,1800));
          const plot=document.getElementById('plot');
          plot.innerHTML=svg(10,'b');
          await frames();
          const first=plot.querySelector('svg').getAnimations({subtree:true}).length;
          plot.innerHTML=svg(30,'b');
          await frames();
          const second=plot.querySelector('svg').getAnimations({subtree:true}).length;
          await new Promise(r=>setTimeout(r,1800));
          plot.innerHTML=svg(30,'c');
          await frames();
          const words=[...plot.querySelectorAll('svg *')].filter(n=>n.getAnimations().length).map(n=>n.textContent);
          return {first,second,words};}"""
    )
    assert moved["first"] > 0, "the first change moves"
    assert moved["second"] == 0, "the change right after it does not move again"
    assert moved["words"] == ["c"], "only what changed moves"
    assert page.errors == []


def _rest(page):
    page.wait_for_function("!rostrum.camera.moving&&!rostrum.flight&&rostrum.isCalm", timeout=8000)


@pytest.mark.heavy
def test_the_map_of_the_tab_comes_at_once_at_the_left_margin_and_blocks_nothing_until_then(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    assert page.evaluate("document.elementFromPoint(30,100).id") != "rostrumTabMap", "nothing waits unseen over the table"
    # the outlines give way to the whole map in a moment, so what it shows is written down as it comes
    page.evaluate("""()=>{const map=document.getElementById('rostrumTabMap');
      new MutationObserver((_,watch)=>{if(!map.classList.contains('rostrum-shown'))return;window.__cameAsOutlines=rostrum.maps.outlinesOnly;watch.disconnect();})
        .observe(map,{attributes:true,attributeFilter:['class']});}""")
    page.mouse.move(700, 300)
    page.mouse.move(6, 500, steps=2)
    assert page.evaluate("document.getElementById('rostrumTabMap').classList.contains('rostrum-shown')"), "the first move at the edge brings it"
    assert page.evaluate("window.__cameAsOutlines"), "at first it shows outlines"
    assert page.evaluate("document.querySelectorAll('#rostrumTabMap .rostrum-tab-copy .rostrum-on-table').length") >= 2
    page.wait_for_function("!rostrum.maps.outlinesOnly", timeout=3000)
    x, y, w, h = page.evaluate(BOX, "#rostrumTabMap")
    page.mouse.move(x + w - 3, y + h / 2, steps=3)
    assert page.evaluate("document.getElementById('rostrumTabMap').classList.contains('rostrum-shown')"), "it stays while the pointer goes over it"
    page.mouse.move(800, 400, steps=2)
    page.wait_for_function("!document.getElementById('rostrumTabMap').classList.contains('rostrum-shown')", timeout=2000)
    page.keyboard.press("m")
    assert page.evaluate("document.getElementById('rostrumTabMap').classList.contains('rostrum-shown')"), "the key keeps it up"
    page.mouse.move(820, 420, steps=2)
    assert page.evaluate("document.getElementById('rostrumTabMap').classList.contains('rostrum-shown')")
    page.keyboard.press("Escape")
    assert not page.evaluate("document.getElementById('rostrumTabMap').classList.contains('rostrum-shown')")
    assert page.errors == []


@pytest.mark.heavy
def test_the_button_of_an_object_comes_under_an_unseen_map_and_below_the_plate(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    shown = "document.getElementById('rostrumNotch').classList.contains('rostrum-shown')"
    page.evaluate(
        """()=>{const m=document.querySelector('.rostrum-table-map').getBoundingClientRect(),o=rostrum.objectOf(document.getElementById('first')),k=rostrum.camera.scale;
          const at=rostrum.camera.worldAt(m.left+40-o.el.offsetWidth,m.top+10-40);o.moveTo(at.x,at.y);}"""
    )
    page.wait_for_timeout(200)
    place = page.evaluate("rostrum.tray.placeOf(document.getElementById('first'))")
    assert page.evaluate("([x,y])=>!!document.elementFromPoint(x,y).closest('.rostrum-table-map')", [place["left"] - 6, place["top"] + 20]), "the rim lies under the unseen map"
    page.mouse.move(place["left"] - 60, place["top"] + 20)
    page.mouse.move(place["left"] - 6, place["top"] + 20, steps=3)
    page.wait_for_function(shown, timeout=2000)
    assert page.evaluate("rostrum.tray.under.el.id") == "first"
    page.mouse.move(700, 4)
    page.wait_for_function("!" + shown, timeout=3000)
    page.evaluate(
        """()=>{document.getElementById('second').insertAdjacentHTML('beforeend','<div style="height:1600px"></div>');rostrum.options.dock='#first';rostrum.objectOf(document.getElementById('first')).reset();
          rostrum.collect();rostrum.camera.moveTo(undefined,rostrum.camera.goalY+700);}"""
    )
    _rest(page)
    plate = page.evaluate(BOX, "#first")
    place = page.evaluate("rostrum.tray.placeOf(document.getElementById('second'))")
    assert place["top"] >= plate[1] + plate[3], "the button of what went up under the plate stands below the plate"
    own = page.evaluate("rostrum.tray.placeOf(document.getElementById('first'))")
    assert plate[3] > 64 and own["top"] <= plate[1] + 12, "the plate is not under itself, its button stands at its top"
    page.mouse.move(place["left"] - 60, place["top"] + 20)
    page.mouse.move(place["left"] - 6, place["top"] + 20, steps=3)
    page.wait_for_function(shown, timeout=2000)
    assert page.evaluate("rostrum.tray.under.el.id") == "second"
    assert page.errors == []


@pytest.mark.heavy
def test_a_plate_that_goes_along_is_held_on_the_move_with_no_size_read(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate("""()=>{document.getElementById('second').insertAdjacentHTML('beforeend','<div style="height:1600px"></div>');rostrum.options.dock='#first';
      rostrum.collect();}""")
    _rest(page)
    told = page.evaluate("""async()=>{
      // a size read after the camera wrote its move lays the page out once more in every frame
      const reads=[],was={};
      for(const name of ['offsetWidth','offsetHeight']){
        was[name]=Object.getOwnPropertyDescriptor(HTMLElement.prototype,name);
        Object.defineProperty(HTMLElement.prototype,name,{configurable:true,get(){if(window.__holding)reads.push(name);return was[name].get.call(this);}});
      }
      let held=0;const hold=rostrum.holdFrame.bind(rostrum);
      rostrum.holdFrame=()=>{held++;window.__holding=true;hold();window.__holding=false;};
      rostrum.camera.moveTo(undefined,rostrum.camera.goalY+700);
      await new Promise(r=>setTimeout(r,1500));
      rostrum.holdFrame=hold;
      for(const name of Object.keys(was))Object.defineProperty(HTMLElement.prototype,name,was[name]);
      return {held,reads:reads.length,top:Math.round(document.getElementById('first').getBoundingClientRect().top),dock:rostrum.dockTop};}""")
    assert told["held"] > 5 and told["reads"] == 0, told
    # the plate stopped at the top of the frame while the camera went down the tab
    assert abs(told["top"] - told["dock"]) <= 1, told
    assert page.errors == []


def _press(page, selector):
    page.evaluate("s=>document.querySelector(s).click()", selector)


def _settings(page):
    if page.evaluate("document.getElementById('rostrumSettings').hidden"):
        _press(page, "#rostrumCorner")
    page.wait_for_selector("#rostrumSettings [data-set=take]", state="attached")


@pytest.mark.heavy
def test_a_snapshot_does_not_depend_on_the_camera_with_one_tab_or_two_in_the_frame(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate("()=>{rostrum.objectOf(document.getElementById('first')).moveTo(120,340);rostrum.objectOf(document.getElementById('third')).moveTo(60,260);}")
    _settings(page)
    _press(page, "#rostrumSettings [data-set=take]")
    page.evaluate("()=>{const z=rostrum.zoneOf('overview');rostrum.camera.moveTo(z.right-400,z.y+400,rostrum.camera.goalH*2.4);}")
    _rest(page)
    page.wait_for_function("rostrum.neighbours.inView.has('details')", timeout=5000)
    assert page.evaluate("rostrum.tab") == "overview", "the camera far up still stands over the open tab"
    _settings(page)
    _press(page, "#rostrumSettings [data-set=take]")
    far, home = page.evaluate("rostrum.arrangement('overview').shots")
    same = lambda shot: {k: v for k, v in shot.items() if k not in ("id", "name")}
    assert same(far) == same(home), "a snapshot taken far up with two tabs in the frame is the one taken at home"
    assert set(same(far)) == {"spots", "sizes", "pins", "loose"}, "it holds no camera and no other tab"
    assert page.evaluate("rostrum.arrangement('details').shots.length") == 0

    page.evaluate("()=>{rostrum.objectOf(document.getElementById('first')).moveTo(500,700);rostrum.objectOf(document.getElementById('third')).moveTo(400,600);}")
    page.evaluate("()=>rostrum.camera.moveTo(rostrum.camera.goalX-300,rostrum.camera.goalY+250,rostrum.camera.goalH*0.9)")
    _rest(page)
    assert page.evaluate("rostrum.tab") == "overview"
    camera = page.evaluate("[rostrum.camera.x,rostrum.camera.y,rostrum.camera.h]")
    _settings(page)
    _press(page, "#rostrumSettings [data-set=back]")
    _rest(page)
    assert page.evaluate("[rostrum.camera.x,rostrum.camera.y,rostrum.camera.h]") == camera, "going back does not move the camera"
    assert page.evaluate("[rostrum.arrangement('overview').spots.first.x,parseFloat(document.getElementById('first').style.left)]") == [120, 120]
    assert page.evaluate("rostrum.arrangement('details').spots.third.x") == 400, "the other tab in the frame keeps its own arrangement"
    assert page.errors == []


@pytest.mark.heavy
def test_each_map_goes_away_in_the_settings_and_a_map_is_not_there_until_the_pointer_comes(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    assert page.evaluate("getComputedStyle(document.querySelector('.rostrum-table-map')).opacity") == "0"
    page.evaluate("document.getElementById('rostrumCorner').click()")
    page.wait_for_selector("#rostrumSettings [data-set=tableMap]", state="attached")
    page.evaluate("document.querySelector('#rostrumSettings [data-set=tableMap]').click()")
    assert page.evaluate("getComputedStyle(document.querySelector('.rostrum-table-map')).display") == "none"
    assert page.evaluate("getComputedStyle(document.getElementById('rostrumTabMap')).display") != "none"
    page.evaluate("document.querySelector('#rostrumSettings [data-set=tabMap]').click()")
    assert page.evaluate("getComputedStyle(document.getElementById('rostrumTabMap')).display") == "none"
    page.reload(wait_until="load")
    page.wait_for_function("window.rostrum", timeout=10000)
    assert page.evaluate("[document.documentElement.hasAttribute('data-rostrum-no-table-map'),document.documentElement.hasAttribute('data-rostrum-no-tab-map')]") == [True, True], "they stay off"
    page.evaluate("()=>{rostrum.maps.tableShown=true;rostrum.maps.tabShown=true;}")
    assert page.errors == []


def _period_picker(page):
    page.evaluate(
        """async()=>{const {PeriodPicker}=await import(new URL('../controls/calendar.js',location.href).href);
          const host=document.createElement('div');document.getElementById('first').prepend(host);window.__picks=[];
          const day=(m,d)=>Date.UTC(2026,m,d)/1000;
          window.__options={load:async()=>({buckets:[{t:day(8,10),values:{n:5,f:1}},{t:day(8,11),values:{n:7}}]}),bar:'n',marks:[{name:'f',color:'red'}],
            loadHours:async d=>({buckets:[{t:d+14*3600,values:{n:3,f:1}},{t:d+15*3600,values:{n:4}}]}),failed:e=>{throw e;},
            pick:p=>window.__picks.push(p),rangeText:(a,b)=>`${a}-${b}`,summary:t=>`n=${t.n||0}`,lengthText:(a,b)=>`${(b-a)/86400}d`,now:()=>day(9,31),placeholder:'type',
            words:{from:'from',to:'to',calendar:'calendar',parts:{day:'day',month:'month',year:'year',hour:'hour',minute:'minute'},today:'today',yesterday:'yesterday',months:['january','february','march','april','may','june','july','august','september','october','november','december'],monthsShort:['1','2','3','4','5','6','7','8','9','10','11','12'],weekdays:['m','t','w','t','f','s','s'],units:{minute:['m'],hour:['h'],day:['d'],week:['w'],month:['mo'],year:['y']}},
            notUnderstood:'bad',endBeforeStart:'end first',presets:[{label:'A',run:()=>{window.__picks.push('preset');}}]};
          window.__PeriodPicker=PeriodPicker;
          window.__picker=new PeriodPicker(host,window.__options);
          window.__picker.show(day(8,10),day(8,12));await window.__picker.refresh();}"""
    )


_PERIOD_DIGITS = "[...document.querySelectorAll('.rostrum-period-stamp input')].map(e=>e.value).join(' ')"


@pytest.mark.heavy
def test_a_number_past_a_level_turns_yellow_then_red_in_each_look(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    seen = page.evaluate(
        """()=>{const host=document.getElementById('first'),out={};
          const probe=token=>{const s=document.createElement('span');s.style.color=`var(${token})`;host.append(s);return getComputedStyle(s).color;};
          out.tokens={raised:probe('--rostrum-raised'),high:probe('--rostrum-high'),text:getComputedStyle(host).color};
          for(const look of ['','glow','mark'])for(const level of ['','raised','high']){
            const s=document.createElement('span');s.className='rostrum-level';s.textContent='0.9731';
            if(look)s.dataset.rostrumLook=look;if(level)s.dataset.rostrumLevel=level;host.append(s);
            const c=getComputedStyle(s),before=getComputedStyle(s,'::before');
            out[`${look||'ink'}/${level||'none'}`]={color:c.color,shadow:c.textShadow,mark:before.content,markColor:before.backgroundColor};}
          return out;}"""
    )
    tokens = seen["tokens"]
    assert tokens["raised"] != tokens["high"]
    for look in ("ink", "glow", "mark"):
        assert seen[f"{look}/none"]["color"] == tokens["text"], "a number without a level keeps the colour of the text"
        assert seen[f"{look}/raised"]["color"] == tokens["raised"]
        assert seen[f"{look}/high"]["color"] == tokens["high"]
    assert seen["ink/high"]["shadow"] == "none" and seen["glow/none"]["shadow"] == "none"
    assert seen["glow/raised"]["shadow"] != "none" and seen["glow/high"]["shadow"] != "none"
    assert seen["ink/high"]["mark"] == "none" and seen["mark/none"]["mark"] == "none"
    assert seen["mark/high"]["mark"] != "none" and seen["mark/high"]["markColor"] == tokens["high"]


@pytest.mark.heavy
def test_a_marked_row_has_a_line_and_a_glow_of_its_level(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    seen = page.evaluate(
        """()=>{const host=document.getElementById('first'),out={};
          const probe=token=>{const s=document.createElement('span');s.style.color=`var(${token})`;host.append(s);return getComputedStyle(s).color;};
          out.tokens={raised:probe('--rostrum-raised'),high:probe('--rostrum-high')};
          const table=document.createElement('table');host.append(table);
          for(const mark of ['','raised','high']){const tr=table.insertRow();if(mark)tr.dataset.rostrumMark=mark;
            for(let i=0;i<3;i++)tr.insertCell().textContent='cell';
            const c=getComputedStyle(tr),cells=[...tr.cells].map(td=>getComputedStyle(td).backgroundImage);
            const ink=document.createElement('span');ink.style.color='var(--rostrum-mark-ink)';tr.cells[0].append(ink);
            out[mark||'none']={outline:c.outlineStyle,width:c.outlineWidth,ink:getComputedStyle(ink).color,cells,
              box:tr.getBoundingClientRect().height};}
          return out;}"""
    )
    tokens = seen["tokens"]
    assert seen["none"]["outline"] == "none" and all(image == "none" for image in seen["none"]["cells"])
    for mark in ("raised", "high"):
        assert seen[mark]["outline"] == "solid" and seen[mark]["width"] == "1px"
        assert seen[mark]["ink"] == tokens[mark]
        first, middle, last = seen[mark]["cells"]
        assert middle.count("linear-gradient") == 1 and first.count("linear-gradient") == 2 and last.count("linear-gradient") == 2
        assert first != last, "the side glow sits on the outer edge of each end cell"
        assert seen[mark]["box"] == seen["none"]["box"], "the mark does not change the height of the row"


@pytest.mark.heavy
def test_a_facet_is_a_word_a_press_shows_these_rows_and_a_small_word_the_opposite(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate(
        """async()=>{const {Facet}=await import(new URL('../controls/facet.js',location.href).href);
          const host=document.createElement('div');host.style.marginLeft='120px';document.getElementById('first').prepend(host);window.__changes=[];
          window.__facet=new Facet(host,{label:'reds',mark:'red',not:'except',format:n=>`#${n}`,
            change:state=>{window.__changes.push(state);window.__facet.setState(state);}});
          window.__facet.show({with:17,without:575});}"""
    )
    box = lambda selector: page.evaluate(BOX, selector)
    press = lambda selector: page.mouse.click(box(selector)[0] + box(selector)[2] / 2, box(selector)[1] + box(selector)[3] / 2)
    number = lambda: page.evaluate("document.querySelector('.rostrum-facet-main b').textContent")
    state = lambda: page.evaluate("document.querySelector('.rostrum-facet').dataset.state")
    seen = "getComputedStyle(document.querySelector('.rostrum-facet-not')).visibility"
    assert number() == "#17"
    assert page.evaluate(seen) == "hidden", "the opposite is there only for a filter that is on"
    size = box(".rostrum-facet")[2:]
    press(".rostrum-facet-name")
    assert state() == "include" and page.evaluate(seen) == "visible"
    assert box(".rostrum-facet")[2:] == size, "the small word takes no place from its neighbours"
    press(".rostrum-facet-not")
    assert state() == "exclude" and number() == "#575"
    press(".rostrum-facet-not")
    assert state() == "include" and number() == "#17"
    press(".rostrum-facet-name")
    assert state() == "off"
    assert page.evaluate("window.__changes") == ["include", "exclude", "include", "off"]
    page.evaluate("window.__facet.show(null)")
    assert number() == ""
    assert page.errors == []


def _selection_line(page):
    page.evaluate(
        """async()=>{const {SelectionLine,readQuery}=await import(new URL('../controls/selection.js',location.href).href);
          const host=document.createElement('div');host.style.margin='0 0 0 120px';document.getElementById('first').prepend(host);
          const vocabulary={filters:[{id:'a',word:'red',without:'no red',names:['red']},{id:'f',word:'blue',without:'no blue',names:['blue']}],negatives:['no'],fillers:[],tags:[]};
          window.__on=[];window.__kept=[{name:'one',text:'blue'}];window.__took=[];
          const draw=()=>window.__line.sync();
          window.__line=new SelectionLine(host,{placeholder:'type',labels:{presets:'kept',save:'+ save',name:'name',remove:'remove'},
            words:()=>window.__on.map(text=>({text,drop:()=>{window.__on=window.__on.filter(x=>x!==text);draw();}})),
            items:()=>window.__kept.map(item=>({...item,count:'3'})),active:()=>window.__on.join()==='blue'?'one':null,
            savable:()=>window.__on.length&&window.__on.join()!=='blue'?window.__on.join(' '):null,
            say:text=>readQuery(text,vocabulary).unknown?null:'seen',
            add:text=>{if(readQuery(text,vocabulary).unknown)return false;window.__on.push(text);draw();return true;},
            take:text=>{window.__took.push(text);window.__on=[text];draw();return true;},
            save:(name,text)=>window.__kept.push({name,text}),remove:name=>{window.__kept=window.__kept.filter(x=>x.name!==name);}});}"""
    )


@pytest.mark.heavy
def test_one_line_holds_what_is_on_and_takes_more_with_the_saved_ones_under_it(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    _selection_line(page)
    box = lambda selector: page.evaluate(BOX, selector)
    press = lambda selector: page.mouse.click(box(selector)[0] + box(selector)[2] / 2, box(selector)[1] + box(selector)[3] / 2)
    words = lambda: page.evaluate("[...document.querySelectorAll('.rostrum-selection-words button')].map(b=>b.textContent)")
    shown = lambda: not page.evaluate("document.querySelector('.rostrum-selection-panel').hidden")
    press(".rostrum-selection-query")
    assert shown(), "the saved ones open with the line"
    page.keyboard.type("red")
    assert page.evaluate("document.querySelector('.rostrum-selection-said').textContent") == "seen"
    page.keyboard.press("Enter")
    assert words() == ["red"] and page.evaluate("document.querySelector('.rostrum-selection-query').value") == ""
    # what it does not know stays in the field and nothing changes
    page.keyboard.type("nope")
    page.keyboard.press("Enter")
    assert words() == ["red"]
    assert page.evaluate("document.querySelector('.rostrum-selection-query').classList.contains('rostrum-selection-bad')")
    page.keyboard.press("Control+a")
    page.keyboard.type("blue")
    page.keyboard.press("Enter")
    assert words() == ["red", "blue"]
    # a press on a word and a backspace in the empty field take a word off
    page.mouse.click(box(".rostrum-selection-words button")[0] + 5, box(".rostrum-selection-words button")[1] + 5)
    assert words() == ["blue"]
    assert page.evaluate("document.querySelector('.rostrum-selection-open').textContent") == "one", "the name of what is on"
    press(".rostrum-selection-query")
    page.keyboard.press("Backspace")
    assert words() == []
    assert page.evaluate("document.querySelector('.rostrum-selection-open').textContent") == "kept"
    # a saved one takes the place of what is on and closes the list. The tips of the table take the title under the pointer
    # for themselves, so the preset takes its query from elsewhere
    press(".rostrum-selection-query")
    page.evaluate("document.querySelector('.rostrum-selection-take').removeAttribute('title')")
    press(".rostrum-selection-take")
    assert page.evaluate("window.__took") == ["blue"] and not shown() and words() == ["blue"]
    # what is not saved yet can be saved, what is can be removed
    page.evaluate("()=>{window.__on=['red'];window.__line.sync();}")
    press(".rostrum-selection-open")
    press(".rostrum-selection-save")
    page.keyboard.type("two")
    page.keyboard.press("Enter")
    assert page.evaluate("window.__kept.map(x=>x.name)") == ["one", "two"]
    assert page.evaluate("[...document.querySelectorAll('.rostrum-selection-take')].map(b=>b.textContent)") == ["one", "two"]
    page.evaluate("document.querySelector('.rostrum-selection-item[data-name=\"one\"] .rostrum-selection-drop').click()")
    assert page.evaluate("[...document.querySelectorAll('.rostrum-selection-take')].map(b=>b.textContent)") == ["two"]
    page.keyboard.press("Escape")
    assert not shown()
    assert page.errors == []


@pytest.mark.heavy
def test_a_menu_open_inside_an_object_gives_it_no_scrollbars_and_no_growth(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    _selection_line(page)
    box = lambda selector: page.evaluate(BOX, selector)
    # an object the hand gave a size scrolls its own content
    page.evaluate("()=>{const st=document.createElement('style');st.textContent='#first{height:120px!important;overflow-y:auto}';document.head.append(st);}")
    before = page.evaluate("(()=>{const r=document.getElementById('first').getBoundingClientRect();return [r.width,r.height]})()")
    x, y, w, h = box(".rostrum-selection-query")
    page.mouse.click(x + w / 2, y + h / 2)
    page.keyboard.type("red")
    state = "(()=>{const c=document.getElementById('first'),s=getComputedStyle(c),r=c.getBoundingClientRect();return {over:[s.overflowX,s.overflowY],size:[r.width,r.height],bars:c.offsetWidth-c.clientWidth+c.offsetHeight-c.clientHeight}})()"
    opened = page.evaluate(state)
    assert opened["over"] == ["visible", "visible"], opened
    assert opened["size"] == before, "it does not grow"
    # the list is not cut by the object
    panel = box(".rostrum-selection-panel")
    under = page.evaluate("([x,y])=>{const e=document.elementFromPoint(x,y);return !!e.closest('.rostrum-selection-panel')}", [panel[0] + panel[2] / 2, panel[1] + panel[3] - 4])
    assert under
    # over the other objects too, whatever they hold
    assert page.evaluate("getComputedStyle(document.getElementById('first')).zIndex") == "100002"
    # leaving the menu gives no scrollbars for the time its blur fades
    page.wait_for_function("!!document.querySelector('#first .rostrum-focus-inside')", timeout=5000)
    page.evaluate("""()=>{window.__seen=[];window.__faded=false;const c=document.getElementById('first');
      const look=()=>{if(!c.querySelector('.rostrum-focus-inside')){window.__faded=true;return;}
        const s=getComputedStyle(c);window.__seen.push([s.overflowX,s.overflowY,c.offsetWidth-c.clientWidth,c.offsetHeight-c.clientHeight]);requestAnimationFrame(look);};look();}""")
    page.keyboard.press("Escape")
    page.wait_for_function("window.__faded", timeout=5000)
    seen = page.evaluate("window.__seen")
    assert seen and all(row == ["visible", "visible", 0, 0] for row in seen), seen
    assert page.evaluate(state)["over"] != ["visible", "visible"], "its own scrolling comes back"
    assert page.errors == []


@pytest.mark.heavy
def test_a_menu_closed_before_its_first_frame_leaves_no_blur_and_scrolls_again(chromium, demo_url):
    late_frames = "const raf=window.requestAnimationFrame.bind(window);window.requestAnimationFrame=cb=>raf(()=>setTimeout(()=>raf(cb),90));"
    page = _api_page(chromium, demo_url, init=late_frames)
    _selection_line(page)
    page.evaluate("()=>{const st=document.createElement('style');st.textContent='#first{height:120px!important;overflow-y:auto}';document.head.append(st);}")
    x, y, w, h = page.evaluate(BOX, ".rostrum-selection-query")
    page.mouse.click(x + w / 2, y + h / 2)
    page.keyboard.type("red")
    page.keyboard.press("Escape")
    page.evaluate("new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))")
    page.wait_for_function("!document.querySelector('#first .rostrum-focus-inside')", timeout=5000)
    assert page.evaluate("rostrum.focus.fields.size") == 0
    assert page.evaluate("getComputedStyle(document.getElementById('first')).overflowY") == "auto"
    assert page.errors == []


@pytest.mark.heavy
def test_lookup_requires_the_exact_length_only_when_requested(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate("""async()=>{
      const {Lookup}=await import('../controls/lookup.js');
      const input=document.getElementById('first').appendChild(document.createElement('input'));
      input.id='lookupId';
      window.pickedIds=[];
      window.ids=new Lookup(input,{length:10,exact:true,clean:text=>text,labels:{clear:'Clear',over:n=>String(n)},
        suggest:()=>[{value:'123'},{value:'1234567890'}], choose:id=>pickedIds.push(id),facts:()=>'',action:{label:'Show',run:()=>{}}});
    }""")
    field = page.locator("#lookupId")
    field.fill("123")
    field.press("Enter")
    assert field.get_attribute("aria-invalid") == "true"
    assert page.evaluate("[pickedIds,ids.rows.map(r=>r.value)]") == [[], ["1234567890"]]
    field.press("ArrowDown")
    field.press("Enter")
    assert page.evaluate("pickedIds") == ["1234567890"]
    assert field.get_attribute("aria-invalid") is None
    page.evaluate("ids.options.exact=false")
    field.fill("123")
    field.press("Enter")
    assert page.evaluate("pickedIds") == ["1234567890", "123"]
    assert page.errors == []


@pytest.mark.heavy
def test_a_lookup_cleans_takes_a_whole_value_and_offers_what_is_known(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate(
        """async()=>{const {Lookup}=await import(new URL('../controls/lookup.js',location.href).href);
          const host=document.createElement('div');host.style.margin='0 0 0 120px';const input=document.createElement('input');input.id='who';host.append(input);document.getElementById('first').prepend(host);
          window.__taken=[];window.__acted=[];
          window.__lookup=new Lookup(input,{length:4,clean:text=>text.replace(/\\D/g,''),labels:{clear:'clear'},
            suggest:text=>['1111','1222','3333'].filter(v=>v.includes(text)).map(value=>({value,note:'n'+value})),
            choose:value=>window.__taken.push(value),facts:value=>`facts ${value}`,action:{label:'open',run:value=>window.__acted.push(value)}});}"""
    )
    box = lambda selector: page.evaluate(BOX, selector)
    press = lambda selector: page.mouse.click(box(selector)[0] + box(selector)[2] / 2, box(selector)[1] + box(selector)[3] / 2)
    value = lambda: page.evaluate("document.querySelector('#who').value")
    offered = lambda: page.evaluate("[...document.querySelectorAll('.rostrum-lookup-panel button span')].map(b=>b.textContent)")
    press("#who")
    assert offered() == ["1111", "1222", "3333"]
    page.keyboard.type("1x")
    assert value() == "1", "only digits stay"
    assert offered() == ["1111", "1222"]
    assert page.evaluate("window.__taken") == [], "a part of a value is not taken"
    assert page.evaluate("document.querySelector('.rostrum-lookup-action').hidden")
    # the arrows go over what is offered, enter takes it
    page.keyboard.press("ArrowDown")
    page.keyboard.press("ArrowDown")
    page.keyboard.press("Enter")
    assert page.evaluate("window.__taken") == ["1222"] and value() == "1222"
    assert page.evaluate("document.querySelector('.rostrum-lookup-panel').hidden")
    assert page.evaluate("document.querySelector('.rostrum-lookup-facts').textContent") == "facts 1222"
    press(".rostrum-lookup-action")
    assert page.evaluate("window.__acted") == ["1222"]
    # a whole value pasted with its dirt is taken by itself
    press("#who")
    page.keyboard.insert_text("33 3-3")
    assert page.evaluate("window.__taken.at(-1)") == "3333" and value() == "3333"
    press(".rostrum-lookup-clear")
    assert page.evaluate("window.__taken.at(-1)") == "" and value() == ""
    assert page.evaluate("document.querySelector('.rostrum-lookup-clear').hidden")
    # a press on a row takes it, though the focus leaves the field for it
    press("#who")
    page.keyboard.type("1")
    press(".rostrum-lookup-panel button:nth-child(2)")
    assert page.evaluate("window.__taken.at(-1)") == "1222" and value() == "1222"
    # Tab leaves the field: the list closes and the taken value comes back
    press("#who")
    page.keyboard.type("33")
    assert offered() == ["3333"]
    page.keyboard.press("Tab")
    assert page.evaluate("[document.querySelector('.rostrum-lookup-panel').hidden,document.querySelector('#who').getAttribute('aria-expanded')]") == [True, "false"]
    assert value() == "1222" and page.evaluate("window.__taken.at(-1)") == "1222"
    # a value set by the site is shown without being taken again
    taken = page.evaluate("window.__taken.length")
    page.evaluate("window.__lookup.show('1111')")
    assert value() == "1111" and page.evaluate("window.__taken.length") == taken
    assert page.errors == []


@pytest.mark.heavy
def test_a_site_adds_its_switches_to_the_menu_of_the_frame(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate("()=>{window.__on=true;rostrum.options.switches=[{id:'own',label:'Own switch',get:()=>window.__on,set:on=>{window.__on=on;}}];}")
    page.evaluate("document.querySelector('#rostrumCorner').click()")
    pressed = "document.querySelector('#rostrumSettings [data-id=\"own\"]').getAttribute('aria-pressed')"
    assert page.evaluate(pressed) == "true"
    page.evaluate("document.querySelector('#rostrumSettings [data-id=\"own\"]').click()")
    assert page.evaluate("window.__on") is False and page.evaluate(pressed) == "false"
    assert page.errors == []


@pytest.mark.heavy
def test_the_table_gets_its_pixels_back_when_the_camera_rests(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    feed = """([gap,count])=>{const s=rostrum.scene;for(let i=0;i<count;i++){s.lastBusy=-Infinity;s.keepUp(s.lastDraw+gap);}s.lastDraw=performance.now();}"""
    took = """([ms,count])=>{const s=rostrum.scene;for(let i=0;i<count;i++){s.lastBusy=-Infinity;s.drawnWhole=true;s.drawTook=ms;s.looks=ms>100?6:0;s.weigh();}}"""
    ratio = "rostrum.scene.ratio"
    # software rendering stays at its lowest scale whatever the gaps between its draws say
    lowest = page.evaluate(ratio)
    page.evaluate(feed, [8, 300])
    page.wait_for_timeout(700)
    assert page.evaluate(ratio) == lowest
    # the same page as on a machine with a GPU, which SwiftShader is not: such a table is weighed by the time its draws take
    page.evaluate("()=>{const s=rostrum.scene;s.software=false;s.liteByDevice=false;s.lite=false;s.share=1;s.resize();s.weigh=Object.getPrototypeOf(s).weigh;}")
    top = page.evaluate(ratio)
    page.evaluate(took, [150, 5])
    fallen = page.evaluate(ratio)
    assert fallen == pytest.approx(top * 0.8)
    page.evaluate(took, [20, 50])
    page.wait_for_timeout(700)
    assert page.evaluate(ratio) == fallen, "fifty quick draws are not enough"
    # in one call, on a busy machine the rest would be over before the next one
    held = page.evaluate(f"(given)=>{{rostrum.scene.lastKept=performance.now();({took})(given);return {ratio};}}", [20, 12])
    assert held == fallen, "it does not rise while the table is drawing"
    page.wait_for_function(f"{ratio}>{fallen}", timeout=5000)
    assert page.evaluate(ratio) == pytest.approx(min(top, fallen / 0.8))
    assert page.errors == []


@pytest.mark.heavy
def test_the_site_of_the_engine_lays_out_every_tab_and_fills_its_numbers(chromium, demo_url):
    context = chromium.new_context(viewport={"width": 1440, "height": 900})
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.goto(demo_url.replace("demo/index.html", "index.html"), wait_until="load")
    page.wait_for_function("window.rostrum&&document.querySelector('#hero.rostrum-on-table')", timeout=30000)
    # the text of the site is in the HTML itself, so a search engine reads it without the engine
    assert "a page as a table under a camera" in page.evaluate("document.querySelector('#hero h2').textContent").lower()
    for tab in ("camera", "scene", "charts", "data", "controls", "popups"):
        page.click(f'nav button[data-tab="{tab}"]', no_wait_after=True)
        page.wait_for_function(f"rostrum.tab==='{tab}'&&!rostrum.flight", timeout=20000)
        assert page.evaluate(f"document.querySelectorAll('#t-{tab} > .card.rostrum-on-table').length") >= 2, tab
    assert page.evaluate("document.querySelectorAll('#sizesPlot rect[data-m]').length") >= 16
    page.wait_for_function("document.querySelectorAll('#moduleRows tr').length>0", timeout=10000)
    # the numbers of the site are those of the files
    files = [path for path in ROSTRUM.rglob("*") if path.suffix in (".js", ".css") and path.relative_to(ROSTRUM).parts[0] not in ("demo", "site", "tests", "node_modules")]
    lines = {path.relative_to(ROSTRUM).as_posix(): path.read_bytes().count(b"\n") for path in files}
    shown = page.evaluate("Object.fromEntries([...document.querySelectorAll('#moduleRows tr')].map(r=>[r.dataset.file,Number(r.cells[2].textContent.replace(/\\s/g,''))]))")
    assert shown == lines
    assert page.evaluate("[document.getElementById('factModules'),document.getElementById('factLines')].map(e=>Number(e.textContent.replace(/\\s/g,'')))") == [len(lines), sum(lines.values())]
    assert page.evaluate("document.getElementById('countRange').max") == str(len(lines))
    assert page.evaluate("document.querySelectorAll('.rostrum-scrubber').length") == 3
    assert page.evaluate("document.querySelectorAll('.rostrum-switch').length") == 3
    # a heading sorts by itself, a second press turns the order, a third gives the first order back
    first = "(()=>{document.querySelector('#moduleTable th[data-sort=lines]').click();return document.querySelector('#moduleRows tr').dataset.file})()"
    assert [page.evaluate(first) for _ in range(3)] == [max(lines, key=lines.get), min(lines, key=lines.get), max(lines, key=lines.get)]
    assert page.evaluate("document.querySelector('#moduleTable th[data-sort=lines]').hasAttribute('aria-sort')") is False
    assert page.evaluate("document.querySelectorAll('#periodHost.rostrum-period input[data-part]').length") == 10
    assert " to " in page.evaluate("document.getElementById('periodSaid').textContent")
    page.click('nav button[data-tab="start"]', no_wait_after=True)
    page.wait_for_function("rostrum.tab==='start'&&!rostrum.flight", timeout=20000)
    page.wait_for_function("document.querySelector('[data-live=\"tab\"]').textContent==='start'", timeout=5000)
    assert errors == []
    context.close()


@pytest.mark.heavy
def test_the_showcase_draws_every_part_on_every_tab(chromium, demo_url):
    context = chromium.new_context(viewport={"width": 1920, "height": 1000})
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.on("console", lambda message: errors.append(message.text) if message.type == "error" else None)
    page.goto(demo_url.replace("index.html", "showcase.html"), wait_until="load")
    page.wait_for_function("window.rostrum&&document.querySelector('#about.rostrum-on-table')", timeout=30000)
    drawn = {
        "#selects .rostrum-select": 11, "#sliders .rostrum-scrubber": 12, "#ranges .rostrum-span": 4, "#switches .rostrum-switch": 20,
        ".rostrum-segments": 7, "#pagers .rostrum-pager": 2, ".rostrum-facet": 6, ".rostrum-lookup": 1, ".rostrum-selection": 1,
        "#buttons .rostrum-button[data-rostrum-look]": 22, "#scrollbars .scroll.small": 11,
        ".rostrum-period": 2, "#rowsBody tr[data-row]": 5, "#gallery .rostrum-picture": 12, "#columnsPlot rect[data-m]": 24,
        ".rostrum-ground": 1, ".swatch": 18,
    }
    for selector, count in drawn.items():
        assert page.evaluate(f"document.querySelectorAll({selector!r}).length") == count, selector
    # a pressed button and its busy light move nothing by transform: a part on a layer of its own shakes turned shapes nearby by a subpixel
    centre = """(()=>{const b=document.querySelector('#buttons .rostrum-button[data-rostrum-look=marks]'),r=b.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
      b.id='held';return document.elementFromPoint(x,y)===b?[x,y]:null})()"""
    # the card is written out after the page loads, the button takes a press when its words are there
    page.wait_for_function(centre, timeout=10000)
    held = page.evaluate(centre)
    page.mouse.move(held[0], held[1])
    page.mouse.down()
    assert page.evaluate("(()=>{const b=document.getElementById('held'),s=getComputedStyle(b);return [b.matches(':active'),s.translate,s.transform,s.paddingTop]})()") == [True, "none", "none", "2px"]
    page.mouse.up()
    busy = "document.getAnimations().filter(a=>a.animationName==='rostrum-busy').map(a=>a.effect.getKeyframes().some(k=>'translate' in k||'transform' in k))"
    assert page.evaluate(busy) and not any(page.evaluate(busy))
    for tab in ("filters", "data", "pictures", "charts", "popups", "objects", "tokens", "controls"):
        page.click(f'nav button[data-tab="{tab}"]', no_wait_after=True)
        page.wait_for_function(f"rostrum.tab==='{tab}'&&!rostrum.flight", timeout=20000)
        assert page.evaluate(f"document.querySelectorAll('#t-{tab} > .card.rostrum-on-table').length") >= 2, tab
        # every card but the introduction names its part in the code or is a table of names
        assert page.evaluate(f"[...document.querySelectorAll('#t-{tab} > .card')].every(c=>c.id==='about'||c.querySelector('.api,table,.note'))"), tab
    # the jump bar lists the cards of the open tab
    assert page.evaluate("document.querySelectorAll('.rostrum-stops button:not(.rostrum-stops-home)').length") == page.evaluate("document.querySelectorAll('#t-controls > .card').length")
    assert errors == []
    context.close()


@pytest.mark.heavy
def test_a_drawn_scrollbar_lies_over_the_unseen_bar_of_the_browser_and_follows_the_box(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate("""()=>{window.__warned=[];const warn=console.warn;console.warn=(...said)=>{window.__warned.push(said.join(' '));warn(...said);};
      const host=document.getElementById('first');
      host.insertAdjacentHTML('beforeend','<div id="list" data-rostrum-scroll="gauge" style="height:120px;overflow:auto">'+'<p style="margin:0;height:30px">row</p>'.repeat(40)+'</div>'+
        '<div id="short" data-rostrum-scroll="beam" style="height:120px;overflow:auto"><p>one row</p></div>'+
        '<input id="cells" type="range" value="30" data-rostrum-look="meter"><input id="odd" type="range" value="30" data-rostrum-look="bogus">');
      rostrum.dress();}""")
    page.wait_for_function("!!document.querySelector('#list ~ .rostrum-scrollbar[data-axis=y]:not([hidden])')", timeout=5000)
    # the drawn bar stands where the bar of the browser is: the right edge of the box, its inner height, its gutter of 12px
    bar = """(()=>{const box=document.getElementById('list'),bar=document.querySelector('#list ~ .rostrum-scrollbar[data-axis=y]'),b=bar.getBoundingClientRect(),r=box.getBoundingClientRect();
      const k=r.width/box.offsetWidth,s=getComputedStyle(bar);
      return [Math.round((r.right-b.right)/k),Math.round((b.top-r.top)/k),Math.round(b.height/k)-box.clientHeight,Math.round(b.width/k),s.getPropertyValue('--thumb').trim(),s.getPropertyValue('--from').trim()]})()"""
    assert page.evaluate(bar) == [0, 0, 0, 12, "28.00px", "0.00px"]
    page.evaluate("document.getElementById('list').scrollTop=540")
    page.wait_for_function("document.querySelector('#list ~ .rostrum-scrollbar[data-axis=y]').style.getPropertyValue('--from')==='46.00px'", timeout=2000)
    # the place is drawn, no number repeats it
    assert page.evaluate("document.querySelector('#list ~ .rostrum-scrollbar[data-axis=y]').textContent") == ""
    # a box that does not scroll shows no bar, the box that scrolls only down has none across
    assert page.evaluate("[document.querySelector('#short + .rostrum-scrollbar'),document.querySelector('#short + .rostrum-scrollbar + .rostrum-scrollbar')].every(b=>b&&b.hidden)") is True
    assert page.evaluate("document.querySelector('#list ~ .rostrum-scrollbar[data-axis=x]').hidden") is True
    # fill: a press on the vessel takes the box to that share, the light pours there and settles, the wheel over the vessel scrolls the box and not the table
    page.evaluate("""()=>{document.getElementById('first').insertAdjacentHTML('beforeend','<div id="tank" data-rostrum-scroll="fill" style="height:120px;overflow:auto">'+'<p style="margin:0;height:30px">row</p>'.repeat(40)+'</div>');rostrum.dress();}""")
    page.wait_for_function("!!document.querySelector('#tank + .rostrum-scrollbar + .rostrum-scrollbar[data-axis=y]:not([hidden])')", timeout=5000)
    vessel = page.evaluate("(()=>{const v=document.querySelector('#tank + .rostrum-scrollbar + .rostrum-scrollbar .rostrum-scrollbar-vessel'),r=v.getBoundingClientRect();return [r.left+r.width/2,r.top,r.height]})()")
    page.mouse.click(vessel[0], vessel[1] + vessel[2] * 0.5)
    room = page.evaluate("(()=>{const b=document.getElementById('tank');return b.scrollHeight-b.clientHeight})()")
    assert abs(page.evaluate("document.getElementById('tank').scrollTop") - room / 2) <= room * 0.03
    page.wait_for_function("Math.abs(parseFloat(document.querySelector('#tank + .rostrum-scrollbar + .rostrum-scrollbar').style.getPropertyValue('--level'))-document.getElementById('tank').scrollTop/" + str(room) + ")<0.002", timeout=3000)
    camera = page.evaluate("[rostrum.camera.goalX,rostrum.camera.goalY]")
    page.mouse.move(vessel[0], vessel[1] + 5)
    page.mouse.wheel(0, 2000)
    page.wait_for_function(f"document.getElementById('tank').scrollTop>={room}-1", timeout=3000)
    assert page.evaluate("[rostrum.camera.goalX,rostrum.camera.goalY]") == camera
    # at the end the light fills the vessel and nothing flashes
    page.wait_for_function("document.querySelector('#tank + .rostrum-scrollbar + .rostrum-scrollbar').style.getPropertyValue('--level')==='1.0000'", timeout=3000)
    assert page.evaluate("[...document.querySelectorAll('.rostrum-scrollbar')].some(b=>b.getAnimations({subtree:true}).some(a=>a instanceof CSSAnimation))") is False
    # any box that scrolls on the table gets fill without asking, quiet on a look hides the bar until the pointer comes
    page.evaluate("""()=>{document.getElementById('first').insertAdjacentHTML('beforeend','<div id="plainBox" style="height:90px;overflow:auto">'+'<p style="margin:0;height:30px">row</p>'.repeat(20)+'</div>'+
      '<div id="hush" data-rostrum-scroll="gauge quiet" style="height:90px;overflow:auto">'+'<p style="margin:0;height:30px">row</p>'.repeat(20)+'</div>');rostrum.dress();}""")
    page.wait_for_function("document.getElementById('plainBox').dataset.rostrumScroll==='fill'&&!!document.querySelector('#hush + .rostrum-scrollbar + .rostrum-scrollbar[data-axis=y]:not([hidden])')", timeout=5000)
    quiet = "+getComputedStyle(document.querySelector('#hush + .rostrum-scrollbar + .rostrum-scrollbar')).opacity"
    page.wait_for_function(quiet + "===0", timeout=3000)
    hush = page.evaluate("(()=>{const r=document.getElementById('hush').getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()")
    page.mouse.move(hush[0], hush[1])
    page.wait_for_function(quiet + "===1", timeout=3000)
    # a slider takes its look from data-rostrum-look, a look it does not know is said aloud and drawn as the lens
    assert page.evaluate("[document.getElementById('cells').parentElement.dataset.rostrumLook,document.getElementById('odd').parentElement.dataset.rostrumLook]") == ["meter", "lens"]
    assert any('slider look "bogus" is not known' in said for said in page.evaluate("window.__warned"))
    assert page.errors == []


@pytest.mark.heavy
def test_a_shape_takes_a_field_no_page_style_reaches_and_a_count_the_page_vouches_for(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    # the page styles every text input
    page.evaluate("""()=>{const style=document.createElement('style');
      style.textContent='html input:not([type=checkbox]):not([type=radio]):not([type=range]){border:0;border-bottom:1px solid red;background:none;height:40px;box-shadow:0 0 4px red}';
      document.head.append(style);
      const counts=Array.from({length:1000},(_,i)=>i<500?7:1).join(' ');
      document.getElementById('first').insertAdjacentHTML('beforeend','<input id="cut" type="range" min="0" max="1" step="0.001" value="0.7" data-rostrum-look="shape" data-rostrum-log data-rostrum-input data-rostrum-shape="'+counts+'">');
      rostrum.dress();}""")
    look = """(()=>{const f=document.querySelector('#cut ~ .rostrum-scrubber-field'),s=getComputedStyle(f);
      return [f.parentElement.dataset.rostrumLook,s.borderBottomWidth,s.backgroundImage.startsWith('linear-gradient'),s.height,s.boxShadow,f.parentElement.style.getPropertyValue('--rostrum-field-chars'),f.value]})()"""
    assert page.evaluate(look) == ["shape", "0px", True, "24px", "none", "5", "0.700"]
    # a count the page vouches for stays with the value it was set with, any new value drops it, a move by the person too
    kept = "document.getElementById('cut').dataset.rostrumKept??null"
    page.evaluate("(()=>{const c=document.getElementById('cut');c.value='0.7354';c.dataset.rostrumKept='42';})()")
    assert page.evaluate(kept) == "42"
    page.evaluate("document.getElementById('cut').value='0.8'")
    assert page.evaluate(kept) is None
    page.evaluate("(()=>{const c=document.getElementById('cut');c.dataset.rostrumKept='9';c.dispatchEvent(new Event('input',{bubbles:true}));})()")
    assert page.evaluate(kept) is None
    # a box the page names gets its bar when it comes into an object, before it scrolls, and shows it once its rows come, with no pointer over it
    page.evaluate("document.getElementById('first').insertAdjacentHTML('beforeend','<div id=\"later\" data-rostrum-scroll style=\"height:80px;overflow:auto\"></div>')")
    page.wait_for_function("!!document.querySelector('#later ~ .rostrum-scrollbar[data-axis=y]')", timeout=3000)
    assert page.evaluate("[document.getElementById('later').dataset.rostrumScroll,document.querySelector('#later ~ .rostrum-scrollbar[data-axis=y]').hidden]") == ["fill", True]
    page.evaluate("document.getElementById('later').innerHTML='<p style=\"margin:0;height:30px\">row</p>'.repeat(20)")
    page.wait_for_function("!document.querySelector('#later ~ .rostrum-scrollbar[data-axis=y]').hidden", timeout=3000)
    assert page.errors == []


@pytest.mark.heavy
def test_a_range_input_becomes_a_scrubber_and_a_switch_gets_a_knob_that_follows_it(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate("""()=>{const host=document.getElementById('first');
      host.insertAdjacentHTML('beforeend','<input id="lvl" type="range" min="0" max="2" step="0.05" value="0.5" data-rostrum-label="level">'+
        '<div id="sw" role="switch" aria-checked="false" tabindex="0">power</div><input id="plain" type="range" data-rostrum-plain>');
      window.__heard=[];document.getElementById('lvl').addEventListener('input',e=>window.__heard.push(e.target.value));
      rostrum.dress();rostrum.dress();}""")
    state = "(()=>{const i=document.getElementById('lvl'),s=i.parentElement;return [s.className,getComputedStyle(s).getPropertyValue('--at').trim(),s.querySelector('.rostrum-scrubber-value').textContent,s.querySelector('.rostrum-scrubber-label').textContent,document.querySelectorAll('#first .rostrum-scrubber').length]})()"
    assert page.evaluate(state) == ["rostrum-scrubber", "0.25", "0.50", "level", 1]
    assert page.evaluate("document.getElementById('plain').parentElement.id") == "first", "a range marked plain is left to the page"
    # a value written by the code of the page is shown by the strip without an event
    page.evaluate("document.getElementById('lvl').value='1.5'")
    assert page.evaluate(state)[1:3] == ["0.75", "1.50"]
    # a press on the strip is a press on the input itself, the page gets the value under the pointer and an input event
    # the ruler of the lens leaves 12px at its edges, so a quarter of the scale stands at a quarter of the ruler
    box = page.evaluate("(()=>{const s=document.getElementById('lvl').parentElement,r=s.getBoundingClientRect(),k=r.width/s.offsetWidth;return [r.left+12*k,r.top,r.width-24*k,r.height,s.dataset.rostrumLook,!!s.querySelector('canvas.rostrum-scrubber-face')]})()")
    assert box[4:] == ["lens", True]
    page.mouse.click(box[0] + box[2] * 0.25, box[1] + box[3] / 2)
    assert page.evaluate("window.__heard.at(-1)") == "0.5"
    assert page.evaluate(state)[1:3] == ["0.25", "0.50"]
    page.keyboard.press("ArrowRight")
    assert page.evaluate(state)[2] == "0.55"
    # a field for the number: a typed number goes to the slider on its step within its ends, a word is refused and the value stays
    page.evaluate("""()=>{document.getElementById('first').insertAdjacentHTML('beforeend','<input id="typed" type="range" min="0" max="500" step="5" value="120" data-rostrum-input>');
      window.__typed=[];document.getElementById('typed').addEventListener('change',e=>window.__typed.push(e.target.value));rostrum.dress();}""")
    page.wait_for_selector("#typed + .rostrum-scrubber-field, .rostrum-scrubber-field", timeout=3000)
    field = "document.getElementById('typed').parentElement.querySelector('.rostrum-scrubber-field')"
    assert page.evaluate(f"{field}.value") == "120"
    page.evaluate(f"{field}.focus()")
    page.keyboard.type("333")
    page.keyboard.press("Enter")
    assert page.evaluate(f"[document.getElementById('typed').value,{field}.value,window.__typed]") == ["335", "335", ["335"]]
    page.evaluate(f"{field}.select()")
    page.keyboard.type("lots")
    page.keyboard.press("Enter")
    assert page.evaluate(f"[document.getElementById('typed').value,{field}.value,{field}.getAttribute('aria-invalid')]") == ["335", "335", "true"]
    page.keyboard.press("ArrowUp")
    assert page.evaluate("document.getElementById('typed').value") == "340"
    # the switch only says the state, CSS moves the knob, it is not stretched and lands with the same width
    knob = "(()=>{const s=document.querySelector('#sw>.rostrum-switch'),k=s.firstElementChild;return [s.dataset.on,new DOMMatrixReadOnly(getComputedStyle(k).transform).m41,k.getBoundingClientRect().width,document.querySelectorAll('#sw>.rostrum-switch').length]})()"
    assert page.evaluate(knob) == ["false", 0, 12, 1]
    page.evaluate("document.getElementById('sw').setAttribute('aria-checked','true')")
    page.wait_for_function("document.querySelector('#sw>.rostrum-switch').dataset.on==='true'", timeout=2000)
    page.wait_for_timeout(120)
    assert page.evaluate(knob)[2] == 12, "the knob keeps its width on its way"
    page.wait_for_function("new DOMMatrixReadOnly(getComputedStyle(document.querySelector('#sw>.rostrum-switch>i')).transform).m41===18", timeout=5000)
    # a checkbox and a look of its own: the look goes to the drawn part, a value written from code is shown
    page.evaluate("""async()=>{const {dressSwitch}=await import(new URL('../controls/controls.js',location.href).href);
      document.getElementById('first').insertAdjacentHTML('beforeend','<label><input id="box" type="checkbox" data-rostrum-look="check">box</label>');
      dressSwitch(document.getElementById('box'));document.getElementById('box').checked=true;}""")
    assert page.evaluate("(()=>{const s=document.querySelector('#box+.rostrum-switch');return [s.dataset.rostrumLook,s.dataset.on]})()") == ["check", "true"]
    assert page.errors == []


@pytest.mark.heavy
def test_a_list_folds_back_into_its_control_before_it_hides(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate("""async()=>{const {openMenu}=await import(new URL('../controls/menu.js',location.href).href);window.__openMenu=openMenu;
      document.getElementById('first').insertAdjacentHTML('beforeend','<button id="anchor" type="button" class="rostrum-button" data-rostrum-look="marks">Go</button>');
      rostrum.settleSoon();}""")
    # a menu closes when the camera moves, so it opens on a camera at rest
    page.wait_for_timeout(300)
    page.evaluate("rostrum.whenCalm()")
    page.evaluate("""__openMenu(document.getElementById('anchor'),{look:'brackets',items:[{id:'a',label:'a long row that is much wider than the button'},{id:'b',label:'b'}],choose:id=>{window.__chosen=id}})""")
    page.wait_for_function("(()=>{const c=[...document.querySelectorAll('.rostrum-menu > .rostrum-corner')];return c.length===4&&c.every(el=>!el.getAnimations().length)})()", timeout=3000)
    assert page.evaluate("document.querySelector('.rostrum-menu').hasAttribute('data-rostrum-closing')") is False
    corners = "[...document.querySelectorAll('.rostrum-menu > .rostrum-corner')].map(c=>{const r=c.getBoundingClientRect();return [c.dataset.at,Math.round(r.left),Math.round(r.right)]})"
    wide = page.evaluate(corners)
    menu = page.evaluate("(()=>{const r=document.querySelector('.rostrum-menu').getBoundingClientRect();return [Math.round(r.left),Math.round(r.right)]})()")
    assert [c[0] for c in wide] == ["tl", "tr", "bl", "br"] and wide[1][2] == menu[1], "the corners stand at the edges of the open menu"
    # Escape folds it: for a moment it is still there and takes no press, then it is gone with its corners on the button
    page.keyboard.press("Escape")
    # the fold lasts a fifth of a second, so the menu is caught in one step: still there, its corners held at the end of their way
    fold = page.evaluate(
        "(()=>{const menu=document.querySelector('.rostrum-menu[data-rostrum-closing]');if(!menu)return null;"
        "document.getAnimations().filter(a=>a.effect&&a.effect.target&&a.effect.target.classList&&a.effect.target.classList.contains('rostrum-corner'))"
        ".forEach(a=>{a.pause();a.currentTime=a.effect.getComputedTiming().endTime-1});"
        "const r=document.getElementById('anchor').getBoundingClientRect();"
        "return {events:getComputedStyle(menu).pointerEvents,button:[Math.round(r.left),Math.round(r.right)],corners:" + corners + "}})()")
    assert fold is not None and fold["events"] == "none", fold
    button = fold["button"]
    folded = {at: (left, right) for at, left, right in fold["corners"]}
    assert abs(folded["tr"][1] - button[1]) <= 1 and abs(folded["tl"][0] - button[0]) <= 1, "the corners close onto the edges of the button"
    page.wait_for_function("!document.querySelector('.rostrum-menu')", timeout=3000)
    assert page.evaluate("document.activeElement.id") == "anchor"
    # a list opened again while it still folds stands open at once
    page.evaluate("""__openMenu(document.getElementById('anchor'),{items:[{id:'a',label:'a'}],choose:()=>{}})""")
    page.keyboard.press("Escape")
    page.evaluate("""__openMenu(document.getElementById('anchor'),{items:[{id:'c',label:'c'}],choose:()=>{}})""")
    page.wait_for_timeout(500)
    assert page.evaluate("[...document.querySelectorAll('.rostrum-menu')].map(m=>[m.textContent,m.hasAttribute('data-rostrum-closing')])") == [["c", False]]
    assert page.errors == []


@pytest.mark.heavy
def test_a_choice_of_one_slides_its_mark_to_the_chosen_word(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate("""async()=>{const {dressSegments}=await import(new URL('../controls/controls.js',location.href).href);
      document.getElementById('first').insertAdjacentHTML('beforeend','<div id="seg" data-rostrum-look="plate"><button data-value="a">Scatter</button><button data-value="b">List of all</button></div>');
      window.__seg=dressSegments(document.getElementById('seg'),{value:'a'});rostrum.settleSoon();}""")
    page.wait_for_function("document.getElementById('seg').hasAttribute('data-ready')", timeout=3000)
    # the mark stands under the chosen word: its left edge and width are those of the word
    under = """(()=>{const host=document.getElementById('seg'),mark=host.querySelector('.rostrum-segments-mark'),k=host.getBoundingClientRect().width/host.offsetWidth;
      const on=host.querySelector('[aria-checked="true"]').getBoundingClientRect(),m=mark.getBoundingClientRect();
      return [Math.round((m.left-on.left)/k),Math.round((m.width-on.width)/k),getComputedStyle(mark).transitionProperty]})()"""
    assert page.evaluate(under)[:2] == [0, 0]
    assert page.evaluate(under)[2] == "transform", "only transform moves, nothing is laid out again on the way"
    page.click("#seg button[data-value='b']")
    page.wait_for_timeout(400)
    assert page.evaluate(under)[:2] == [0, 0]
    assert page.evaluate("[...document.querySelectorAll('#seg > i')].length") == 3
    page.evaluate("window.__seg.remove()")
    assert page.evaluate("[document.querySelectorAll('#seg > i').length,document.getElementById('seg').className]") == [0, ""]
    assert page.errors == []


@pytest.mark.heavy
def test_a_slow_table_is_carried_with_the_camera_between_two_draws(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    if not page.evaluate("!!rostrum.scene.gl"):
        pytest.skip("no WebGL scene in this browser")
    box = "(()=>{const r=rostrum.scene.canvas.getBoundingClientRect();return [r.left,r.top,r.width,r.height]})()"
    page.evaluate("()=>{const s=rostrum.scene;s.lite=true;s.resize();}")
    page.wait_for_function("rostrum.scene.drawn&&!rostrum.scene.waiting&&!rostrum.camera.moving", timeout=10000)
    page.wait_for_timeout(300)
    rest = page.evaluate(box)
    # the table is drawn past the edge of the frame, so the camera has something to show between two draws
    assert rest[0] < 0 and rest[1] < 0 and rest[2] > 1440 and rest[3] > 900
    # the margin is whole pixels of the canvas, in pixels of the page it has a fraction and the browser rounds the size of the canvas to 1/64
    assert rest[0] * 2 + rest[2] == pytest.approx(1440, abs=0.05) and rest[1] * 2 + rest[3] == pytest.approx(900, abs=0.05)
    # while drawing is held, the browser carries the picture from the place it was drawn for
    page.evaluate("()=>{const s=rostrum.scene;s.held=s.mayDraw;s.mayDraw=()=>false;rostrum.camera.moveTo(rostrum.camera.goalX+90,rostrum.camera.goalY-40);}")
    page.wait_for_function("!rostrum.camera.moving", timeout=10000)
    moved = page.evaluate(box)
    assert moved[0] == pytest.approx(rest[0] - 90, abs=0.5) and moved[1] == pytest.approx(rest[1] + 40, abs=0.5)
    assert moved[2:] == pytest.approx(rest[2:], abs=0.5)
    page.evaluate("rostrum.camera.moveTo(undefined,undefined,rostrum.camera.goalH*2)")
    page.wait_for_function("!rostrum.camera.moving", timeout=10000)
    high = page.evaluate(box)
    assert high[2] == pytest.approx(rest[2] / 2, abs=1) and high[3] == pytest.approx(rest[3] / 2, abs=1)
    # an object and its light stay at one point of the frame, the centre of the drawn place stands where that place is for the camera
    centre = page.evaluate("""()=>{const s=rostrum.scene,c=rostrum.camera,r=s.canvas.getBoundingClientRect(),k=c.h/2400;
      return [r.left+r.width/2,r.top+r.height/2,720+(s.drawn.x-c.x)/k,450+(s.drawn.y-c.y)/k]}""")
    assert centre[0] == pytest.approx(centre[2], abs=1) and centre[1] == pytest.approx(centre[3], abs=1)
    # a draw let go lays the table exactly for the new place
    page.evaluate("()=>{const s=rostrum.scene;s.mayDraw=s.held;s.request();}")
    page.wait_for_function("(()=>{const s=rostrum.scene,c=rostrum.camera;return s.drawn&&s.drawn.x===c.x&&s.drawn.h===c.h})()", timeout=10000)
    assert page.evaluate(box) == pytest.approx(rest, abs=0.5)
    # a table that left the slow mode is still carried between its draws with its own margin
    page.evaluate("()=>{const s=rostrum.scene;s.lite=false;s.resize();}")
    out = page.evaluate(box)
    assert out[0] < 0 and out[1] < 0 and out[0] * 2 + out[2] == pytest.approx(1440, abs=0.05) and out[1] * 2 + out[3] == pytest.approx(900, abs=0.05)
    assert page.errors == []


# the test browser has no GPU and the table would go to lite, these tests are about the table of a machine with one
WITH_GPU = "()=>{const s=rostrum.scene;s.lite=false;s.liteByDevice=false;s.software=false;s.share=1;s.keepUp=()=>{};s.weigh=()=>{};s.resize();}"
CANVAS_BOX = "(()=>{const r=rostrum.scene.canvas.getBoundingClientRect();return [r.left,r.top,r.width,r.height]})()"
DRAWS_IN_A_MOVE = """async()=>{
  const s=rostrum.scene,gl=s.gl,draw=gl.drawArrays.bind(gl),cam=rostrum.camera,x0=cam.goalX;
  let draws=0,frames=0,whole=0,off=0;
  gl.drawArrays=(...a)=>{draws+=1;draw(...a)};
  await new Promise(done=>{const tick=()=>{frames+=1;
    if(s.drawnWhole)whole+=1;
    // the middle of the drawn place stands where the camera sees that place, whatever the camera did since the draw
    if(s.drawn&&s.drawnWhole){const r=s.canvas.getBoundingClientRect(),k=cam.h/2400;off=Math.max(off,Math.abs(r.left+r.width/2-(720+(s.drawn.x-cam.x)/k)));}
    if(frames>45){done(null);return;}
    cam.follow(x0+6*frames,cam.goalY);requestAnimationFrame(tick);};requestAnimationFrame(tick);});
  delete gl.drawArrays;
  return [draws,frames,whole,off];}"""


@pytest.mark.heavy
def test_a_table_with_a_gpu_is_carried_between_draws_on_the_move_and_drawn_in_the_frame_at_rest(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    if not page.evaluate("!!rostrum.scene.gl"):
        pytest.skip("no WebGL scene in this browser")
    page.evaluate(WITH_GPU)
    page.wait_for_function("rostrum.scene.drawn&&!rostrum.scene.waiting&&!rostrum.camera.moving", timeout=10000)
    page.wait_for_timeout(300)
    rest = page.evaluate(CANVAS_BOX)
    # the canvas reaches past the frame on every side by the same margin, a standing table is drawn in the frame alone and not carried
    assert rest[0] < -50 and rest[1] < -30 and rest[0] * 2 + rest[2] == pytest.approx(1440, abs=0.01) and rest[1] * 2 + rest[3] == pytest.approx(900, abs=0.01)
    assert page.evaluate("rostrum.scene.drawnWhole") is False
    draws, frames, whole, off = page.evaluate(DRAWS_IN_A_MOVE)
    # on the move the table is drawn with its margin and less often than the frames come, in between the browser carries the picture
    assert frames > 40 and 0 < draws < frames - 5 and whole > frames / 2, (draws, frames, whole)
    assert off < 1, off
    # the table that came to rest is drawn where the camera stands and the canvas is back in its place
    page.wait_for_function("(()=>{const s=rostrum.scene,c=rostrum.camera;return !c.moving&&!s.waiting&&s.drawn&&s.drawn.x===c.x&&!s.drawnWhole})()", timeout=10000)
    assert page.evaluate(CANVAS_BOX) == pytest.approx(rest, abs=0.01)
    assert page.errors == []


@pytest.mark.heavy
def test_without_a_gpu_nothing_is_blurred_a_menu_darkens_its_field_and_a_moving_table_is_drawn_seldom(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    if not page.evaluate("!!rostrum.scene.gl&&rostrum.scene.software"):
        pytest.skip("this browser has a GPU or no WebGL scene")
    assert page.evaluate("document.documentElement.hasAttribute('data-rostrum-software')")
    alpha = r"(c=>Number((c.match(/\/\s*([\d.]+)/)||[0,1])[1]))"
    page.evaluate("rostrum.tray.show(rostrum.objectOf(document.querySelector('#first')))")
    page.wait_for_function("document.querySelectorAll('.rostrum-focus').length>=2", timeout=10000)
    page.wait_for_timeout(400)
    layers = page.evaluate(f"[...document.querySelectorAll('.rostrum-focus')].map(el=>{{const c=getComputedStyle(el);return [c.backdropFilter,{alpha}(c.backgroundColor)];}})")
    # the layers of the field are there, none blurs what lies behind it and each darkens it, the innermost the most
    assert all(blur == "none" for blur, _ in layers), layers
    shades = [shade for _, shade in layers]
    assert shades == sorted(shades) and shades[0] > 0 and shades[-1] > 0.6, layers
    page.evaluate("rostrum.tray.closeAll()")
    # glass has no blur either and a dense body in its place
    glass = page.evaluate(f"(()=>{{const el=document.querySelector('#first');el.classList.add('rostrum-lifted');const c=getComputedStyle(el);const out=[c.backdropFilter,{alpha}(c.backgroundColor)];el.classList.remove('rostrum-lifted');return out;}})()")
    assert glass[0] == "none" and glass[1] >= 0.85, glass
    may = page.evaluate("""()=>{
      const s=rostrum.scene,cam=rostrum.camera,at=(ago,took,moving)=>{s.waiting=null;s.drawTook=took;s.drawBegan=performance.now()-ago;cam.inMotion=moving;const may=s.mayDraw();cam.inMotion=false;return may;};
      return {lite:s.lite,over:s.over,movingSoon:at(200,20,true),movingLate:at(450,20,true),movingAfterALongDraw:at(450,100,true),standing:at(200,20,false)};}""")
    # a table that moves waits 400 ms and six times the time of its last draw, one that stands keeps the rhythm of lite
    assert may == {"lite": True, "over": 0.16, "movingSoon": False, "movingLate": True, "movingAfterALongDraw": False, "standing": True}, may
    # the table off the page takes the mark with it
    page.evaluate("rostrum.destroy()")
    assert not page.evaluate("document.documentElement.hasAttribute('data-rostrum-software')")
    assert page.errors == []


@pytest.mark.heavy
def test_without_a_gpu_the_table_is_drawn_in_bands_over_frames_and_shown_whole_where_the_camera_came_to_rest(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    if not page.evaluate("!!rostrum.scene.gl&&rostrum.scene.software"):
        pytest.skip("this browser has a GPU or no WebGL scene")
    page.wait_for_function("rostrum.scene.drawn&&!rostrum.scene.pass&&!rostrum.camera.moving", timeout=20000)
    seen = page.evaluate("""async()=>{
      const s=rostrum.scene,gl=s.gl,cam=rostrum.camera,draw=gl.drawArrays.bind(gl),scissor=gl.scissor.bind(gl),orig=s.done.bind(s),bands=[],pictures=[];
      let box=null,frame=0;
      gl.scissor=(...a)=>{box=a;scissor(...a)};
      gl.drawArrays=(...a)=>{bands.push({frame,picture:pictures.length,offscreen:!!gl.getParameter(gl.FRAMEBUFFER_BINDING),rows:gl.isEnabled(gl.SCISSOR_TEST)?[box[1],box[3]]:null});draw(...a)};
      s.done=p=>{pictures.push({frame,x:p.cam.x,shownBefore:s.drawn&&s.drawn.x});orig(p)};
      const count=()=>{frame+=1;requestAnimationFrame(count)};requestAnimationFrame(count);
      cam.moveTo(cam.goalX+300,cam.goalY);
      for(let i=0;i<600&&(cam.moving||s.pass||s.frame);i++)await new Promise(r=>setTimeout(r,25));
      await new Promise(r=>setTimeout(r,800));
      delete gl.drawArrays;delete gl.scissor;s.done=orig;
      return {bands,pictures,tall:s.canvas.height,rest:cam.x,drawn:s.drawn.x,error:gl.getError()};}""")
    bands, pictures, tall = seen["bands"], seen["pictures"], seen["tall"]
    assert pictures and seen["error"] == 0, seen
    first = [band for band in bands if band["picture"] == 0]
    # a picture is drawn into a texture band after band, one band in a frame, the bands cover the canvas once from the bottom up
    assert len(first) > 3 and all(band["offscreen"] and band["rows"] for band in first), first
    assert len({band["frame"] for band in first}) == len(first), first
    assert first[0]["rows"][0] == 0 and all(a["rows"][0] + a["rows"][1] == b["rows"][0] for a, b in zip(first, first[1:]))
    assert first[-1]["rows"][0] + first[-1]["rows"][1] >= tall
    # the canvas keeps the last picture until the last band of the next is drawn
    assert pictures[0]["frame"] == first[-1]["frame"], (pictures[0], first[-1])
    # what asked for the table while a picture was drawn gets the next one, so the table comes to rest where the camera did
    assert seen["drawn"] == seen["rest"], seen
    assert page.errors == []


@pytest.mark.heavy
def test_a_moving_table_with_a_gpu_is_drawn_again_once_the_camera_went_a_step_or_time_ran_out(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    if not page.evaluate("!!rostrum.scene.gl"):
        pytest.skip("no WebGL scene in this browser")
    page.evaluate(WITH_GPU)
    page.wait_for_function("rostrum.scene.drawn&&!rostrum.scene.waiting&&!rostrum.camera.moving", timeout=10000)
    may = page.evaluate("""()=>{
      const s=rostrum.scene,cam=rostrum.camera,at=(dx,ago,h=cam.h)=>{
        // the last draw of a move was made ago milliseconds back with the camera dx pixels to the left and at height h, the GPU is done with it
        s.waiting=null;s.drawnWhole=true;s.drawTook=1;s.drawBegan=performance.now()-ago;s.stood={x:cam.x-dx,y:cam.y,h};
        cam.inMotion=true;const may=s.mayDraw();cam.inMotion=false;return may;};
      const out={near:at(5,8),far:at(25,8),late:at(5,30),higher:at(0,8,cam.h*0.95),sameHeight:at(0,8,cam.h*0.999)};
      s.step=0;out.everyChance=at(5,8);
      s.step=20;s.lite=true;out.lite=at(25,8);s.lite=false;
      cam.inMotion=false;s.drawnWhole=false;out.standing=s.mayDraw();
      return out;}""")
    assert may == {"near": False, "far": True, "late": True, "higher": True, "sameHeight": False, "everyChance": True, "lite": False, "standing": True}, may
    assert page.errors == []


@pytest.mark.heavy
def test_a_table_that_stands_and_one_that_moves_show_the_same_picture_in_the_frame(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    if not page.evaluate("!!rostrum.scene.gl"):
        pytest.skip("no WebGL scene in this browser")
    page.evaluate(WITH_GPU)
    page.evaluate("rostrum.camera.jump(rostrum.camera.x+217,rostrum.camera.y+133)")
    page.evaluate("rostrum.camera.apply()")
    # the lights of objects still come on for a while after the page opened
    page.wait_for_timeout(2500)
    worst, size, inset, margins = page.evaluate("""async()=>{
      const s=rostrum.scene,gl=s.gl,cam=rostrum.camera,x=s.inset.x,y=s.inset.y,W=gl.drawingBufferWidth-2*x,H=gl.drawingBufferHeight-2*y;
      const idle=async()=>{for(let i=0;i<100&&(s.waiting||s.frame);i++)await new Promise(r=>setTimeout(r,30));};
      const read=()=>{const pixels=new Uint8Array(W*H*4);gl.readPixels(x,y,W,H,gl.RGBA,gl.UNSIGNED_BYTE,pixels);return pixels;};
      const corner=()=>{const pixel=new Uint8Array(4);gl.readPixels(2,2,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);return pixel[0]+pixel[1]+pixel[2];};
      // lights that come on and grains that flare after a move change with the clock between the two draws
      s.rampOf=()=>1;s.scans=()=>[];s.flashes=[];
      const still=()=>{s.movedAt=-Infinity;s.lastView='';};
      await idle();still();
      s.draw(performance.now());
      const standing=read(),empty=corner();
      // the same place drawn the way of a moving table: with its margin and through the eye
      await idle();still();
      cam.inMotion=true;
      s.draw(performance.now());
      const moving=read(),filled=corner();
      cam.inMotion=false;
      let worst=0;
      for(let i=0;i<standing.length;i++){const d=Math.abs(standing[i]-moving[i]);if(d>worst)worst=d;}
      return [worst,W*H,[x,y],[empty,filled]];}""")
    assert size == 1440 * 900 and inset[0] > 50 and inset[1] > 30
    assert worst <= 1, worst
    # a standing table leaves its margin undrawn, a moving one fills it
    assert margins[0] == 0 and margins[1] > 0, margins
    assert page.errors == []


@pytest.mark.heavy
def test_a_carried_picture_shows_the_lens_and_the_lamps_where_the_eye_stands_not_where_it_was_drawn_for(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    if not page.evaluate("!!rostrum.scene.gl"):
        pytest.skip("no WebGL scene in this browser")
    page.evaluate(WITH_GPU)
    page.wait_for_timeout(2500)
    worst, far, size = page.evaluate("""async()=>{
      const s=rostrum.scene,gl=s.gl,cam=rostrum.camera,W=gl.drawingBufferWidth-2*s.inset.x,H=gl.drawingBufferHeight-2*s.inset.y;
      const idle=async()=>{for(let i=0;i<100&&(s.waiting||s.frame);i++)await new Promise(r=>setTimeout(r,30));};
      const read=(x,y)=>{const pixels=new Uint8Array(W*H*4);gl.readPixels(x,y,W,H,gl.RGBA,gl.UNSIGNED_BYTE,pixels);return pixels;};
      const here={x:cam.x,y:cam.y,h:cam.h},there={x:cam.x+40,y:cam.y+24,h:cam.h};
      // lights that come on, scans and flashes change with the clock between the two draws, and so do the grains that flare for a while after a move
      s.rampOf=()=>1;s.scans=()=>[];s.flashes=[];
      const still=()=>{s.movedAt=-Infinity;s.lastView='';};
      // the table as it is drawn for a camera that stands 40 to the right and 24 down
      cam.jump(there.x,there.y);
      await idle();
      still();
      s.draw(performance.now());
      const exact=read(s.inset.x,s.inset.y);
      // the picture a moving table draws for the first place, with the eye at the second
      cam.jump(here.x,here.y);
      await idle();
      cam.inMotion=true;
      s.ahead=()=>({...here,tilt:0});
      s.eyeAhead=()=>there;
      still();
      s.draw(performance.now());
      const carried=read(s.inset.x+40,s.inset.y-24);
      delete s.ahead;delete s.eyeAhead;cam.inMotion=false;
      let worst=0,far=0;
      for(let i=0;i<exact.length;i++){const d=Math.abs(exact[i]-carried[i]);if(d>worst)worst=d;if(d>1)far+=1;}
      return [worst,far,W*H];}""")
    # the same points of the table seen from the same eye, the picture only lies elsewhere on its canvas and the dither with it
    assert size == 1440 * 900 and worst <= 2 and far < size * 0.001, (worst, far, size)
    assert page.errors == []


@pytest.mark.heavy
def test_a_carried_table_with_a_gpu_loses_pixels_for_its_own_slow_draws_and_not_for_slow_frames_of_the_page(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    if not page.evaluate("!!rostrum.scene.gl"):
        pytest.skip("no WebGL scene in this browser")
    out = page.evaluate("""async()=>{
      const s=rostrum.scene,weigh=s.weigh.bind(s);
      s.lite=false;s.liteByDevice=false;s.software=false;s.share=1;s.weigh=()=>{};s.resize();
      // frames of a move that come 60 ms apart: a table drawn in every frame would be lowered for them
      let asked=0;
      const keepUp=s.keepUp.bind(s);
      s.keepUp=now=>{asked+=1;keepUp(now)};
      for(let i=0;i<30;i++){rostrum.camera.moveTo(rostrum.camera.goalX+20,rostrum.camera.goalY);await new Promise(r=>setTimeout(r,60));}
      await new Promise(r=>setTimeout(r,600));
      const afterFrames=[asked,s.ratio,s.lite];
      // draws of a move that each took 150 ms
      s.lastBusy=-Infinity;s.drawnWhole=true;
      const ratios=[];
      for(let i=0;i<12;i++){s.drawTook=150;s.looks=6;s.drawnWhole=true;weigh();ratios.push(+s.ratio.toFixed(3));}
      // quick draws in between start the count over
      s.share=1;s.lite=false;s.slowDraws=0;s.resize();
      for(let i=0;i<12;i++){s.drawTook=i%4===3?20:150;s.looks=i%4===3?0:6;s.drawnWhole=true;weigh();}
      const mixed=[s.ratio,s.lite];
      // a draw noticed late by a page whose own frames are long was not slow: one look found it done
      s.slowDraws=0;
      for(let i=0;i<12;i++){s.drawTook=900;s.looks=1;s.drawnWhole=true;weigh();}
      return {afterFrames,ratios,mixed,late:[s.ratio,s.lite]};}""")
    assert out["afterFrames"] == [0, 1, False], out
    assert out["ratios"][3] == 1 and out["ratios"][4] == 0.8 and out["ratios"][9] == pytest.approx(0.64), out
    assert out["mixed"] == [1, False], out
    assert out["late"] == [1, False], out
    assert page.errors == []


@pytest.mark.heavy
def test_a_display_slower_than_60_frames_does_not_blur_the_table(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    # the rhythm of the display is measured by itself while the table stands
    page.wait_for_function("rostrum.scene.pace.period>0", timeout=10000)
    feed = """([gap,count])=>{const s=rostrum.scene;for(let i=0;i<count;i++){s.lastBusy=-Infinity;s.keepUp(s.lastDraw+gap);}s.lastDraw=performance.now();}"""
    ratio = "rostrum.scene.ratio"
    # the slow mode of a device with a GPU, a phone for example: its sharpness follows the gaps between its draws
    page.evaluate("""()=>{const s=rostrum.scene;clearTimeout(s.probeTimer);s.probeDisplay=()=>{};
      s.pace=new s.pace.constructor();s.software=false;s.liteByDevice=true;s.lite=true;s.share=1;s.resize();}""")
    top = page.evaluate(ratio)
    # before the measuring the limits are for 60 frames a second, and draws every 60 ms lower the sharpness
    page.evaluate(feed, [60, 12])
    assert page.evaluate(ratio) < top
    page.evaluate("rostrum.scene.measured(Array(24).fill(31.25))")
    assert page.evaluate(ratio) == pytest.approx(top), "a lowering made under the limits of a faster display is taken back"
    assert page.evaluate("rostrum.scene.pace.scale") == pytest.approx(1.875)
    page.evaluate(feed, [60, 120])
    assert page.evaluate(ratio) == pytest.approx(top), "draws in the rhythm of a slow display are not slow"
    page.evaluate(feed, [120, 12])
    assert page.evaluate(ratio) < top, "a draw that misses even that display still lowers the scale"
    assert page.errors == []


@pytest.mark.heavy
def test_charts_have_a_plain_look_from_the_engine(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.add_script_tag(url=demo_url.replace("demo/index.html", "charts/charts.js"))
    look = page.evaluate(
        """()=>{const host=document.createElement('div');host.style.cssText='position:relative;width:400px;height:200px';document.getElementById('first').append(host);
          host.innerHTML=ChartCore.legend([{color:'red',label:'one'}])+`<svg width="10" height="10"><line class="${ChartCore.names.cross}"/></svg>`;
          const prism=ChartCore.prism(host,{W:400,H:200,gate:{x:10,w:20,top:10,height:100},rows:{x:200,top:10,height:30,viewport:180}});
          prism.draw({parts:[{key:'a',value:3,row:0,hot:true},{key:'b',value:1,row:1}],segment:null,animate:false});
          const style=sel=>getComputedStyle(host.querySelector(sel));
          return {legend:style(`.${ChartCore.names.legend}`).display,swatch:style(`.${ChartCore.names.legend} span span`).display,cross:style(`.${ChartCore.names.cross}`).strokeWidth,
            prism:style(`.${ChartCore.names.prism}`).position,lens:style('.lens').fill,part:style('.part:not(.hot)').fill,hot:style('.part.hot').fill};}"""
    )
    assert look["legend"] == "flex" and look["swatch"] == "inline-block" and look["cross"] == "1px" and look["prism"] == "absolute", look
    assert look["lens"] != "rgb(0, 0, 0)" and look["part"] != "rgb(0, 0, 0)" and look["hot"] != look["part"], look
    assert page.errors == []


@pytest.mark.heavy
def test_a_turn_of_the_wheel_that_ends_a_list_does_not_move_the_camera(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate("""()=>{const box=document.createElement('div');box.id='lane';box.style.cssText='height:120px;width:300px;margin-left:120px;overflow-y:auto';
      box.innerHTML='<div style="height:400px">rows</div>';document.getElementById('first').prepend(box);}""")
    x, y, w, h = page.evaluate(BOX, "#lane")
    goal = "[rostrum.camera.goalX,rostrum.camera.goalY]"
    resting = page.evaluate(goal)
    page.mouse.move(x + w / 2, y + h / 2)
    # the wheel goes on and on past the end of the list, as the inertia of a touchpad does
    page.evaluate("""()=>{const el=document.getElementById('lane');window.__wheel=setInterval(()=>el.dispatchEvent(new WheelEvent('wheel',{deltaY:120,bubbles:true,cancelable:true})),60);}""")
    page.mouse.wheel(0, 600)
    page.wait_for_timeout(700)
    page.evaluate("clearInterval(window.__wheel)")
    assert page.evaluate("(l=>l.scrollTop+l.clientHeight>=l.scrollHeight-1)(document.getElementById('lane'))")
    assert page.evaluate(goal) == resting, "the same turn stays with the list"
    # the next turn, after a pause, moves the camera
    page.wait_for_timeout(350)
    page.mouse.wheel(0, 120)
    page.wait_for_function(f"(g=>g[1]!=={resting[1]})({goal})", timeout=2000)
    assert page.errors == []


@pytest.mark.heavy
def test_a_lookup_marks_softly_a_value_longer_than_a_whole_one(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate(
        """async()=>{const {Lookup}=await import(new URL('../controls/lookup.js',location.href).href);
          const host=document.createElement('div');host.style.margin='0 0 0 120px';const input=document.createElement('input');input.id='who';host.append(input);document.getElementById('first').prepend(host);
          window.__taken=[];new Lookup(input,{length:4,clean:text=>text.replace(/\\D/g,''),labels:{clear:'clear',over:n=>`${n} digits`},suggest:()=>[],
            choose:value=>window.__taken.push(value),facts:value=>`facts ${value}`,action:{label:'open',run:()=>{}}});}"""
    )
    x, y, w, h = page.evaluate(BOX, "#who")
    page.mouse.click(x + w / 2, y + h / 2)
    over = "document.querySelector('.rostrum-lookup').classList.contains('rostrum-lookup-over')"
    page.keyboard.insert_text("123")
    assert not page.evaluate(over)
    page.keyboard.insert_text("45")
    assert page.evaluate(over), "the digits stay, they are only marked"
    assert page.evaluate("document.querySelector('#who').value") == "12345"
    assert page.evaluate("document.querySelector('.rostrum-lookup-facts').textContent") == "5 digits"
    assert page.evaluate("window.__taken") == [], "a value too long is not taken"
    page.keyboard.press("Enter")
    assert page.evaluate("window.__taken") == [], "Enter does not take it either"
    page.keyboard.press("Backspace")
    assert not page.evaluate(over)
    assert page.evaluate("window.__taken") == ["1234"]
    page.keyboard.press("Backspace")
    page.evaluate("document.querySelector('#who').blur()")
    assert page.evaluate("document.querySelector('#who').value") == "1234", "half a value does not stay when the field is left"
    assert page.errors == []


def _digits_become(page, text):
    # moves of the pointer reach the page with the next frame
    page.wait_for_function(f"{_PERIOD_DIGITS}==='{text}'", timeout=3000)


def _hour_becomes(page, selector, text):
    page.wait_for_function(f"document.querySelector('{selector}').value==='{text}'", timeout=3000)


@pytest.mark.heavy
def test_a_first_date_is_taken_back_on_a_free_place_and_kept_while_switching_months(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    _period_picker(page)
    box = lambda selector: page.evaluate(BOX, selector)
    press = lambda selector, fx=0.5, fy=0.5: page.mouse.click(box(selector)[0] + box(selector)[2] * fx, box(selector)[1] + box(selector)[3] * fy)
    pending = lambda: page.evaluate("window.__picker.pending")
    day = page.evaluate("Date.UTC(2026,8,14)/1000")
    press(".rostrum-period-line")
    page.wait_for_selector(".rostrum-period-panel:not([hidden])")
    press(f'[data-day="{day}"]')
    assert pending() == day
    # switching what is shown keeps it, by a year, a month, the gap between two months or the wheel
    press('[data-year="-1"]')
    press('[data-year="1"]')
    press('[data-jump="2"]')
    first, second = box('[data-jump="3"]'), box('[data-jump="4"]')
    page.mouse.click((first[0] + first[2] + second[0]) / 2, first[1] + first[3] / 2)
    assert pending() == day, "the row of months has no free places"
    page.mouse.move(*box(".rostrum-period-readout")[:2])
    page.mouse.wheel(0, 240)
    assert pending() == day
    press('[data-jump="8"]')
    # the row of the days of the week is a free place, and what was chosen stays
    before = page.evaluate(_PERIOD_DIGITS)
    picks = page.evaluate("window.__picks.length")
    press(".rostrum-period-month th")
    assert pending() is None
    assert page.evaluate(_PERIOD_DIGITS) == before and page.evaluate("window.__picks.length") == picks
    # and a day still starts a new range
    press(f'[data-day="{day}"]')
    assert pending() == day
    assert page.errors == []


@pytest.mark.heavy
def test_what_the_readout_says_and_the_month_shown_do_not_move_the_calendar(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    _period_picker(page)
    box = lambda selector: page.evaluate(BOX, selector)
    x, y, w, h = box(".rostrum-period-line")
    page.mouse.click(x + w / 2, y + h / 2)
    page.wait_for_selector(".rostrum-period-panel:not([hidden])")
    # the panel comes out of its line, the size it rests at is the one after that
    page.wait_for_function("document.getAnimations().every(a=>a.playState!=='running')", timeout=5000)
    size = lambda: [box(".rostrum-period-panel")[2:], box(".rostrum-period-dial")[1:3]]
    resting = size()
    page.evaluate("()=>{const p=window.__picker;p.options.summary=()=>'a long long long long long long long long long long long long long long long long long long long summary';p.paint();}")
    assert size() == resting, "the text of the readout wraps inside the width of the days"
    # august 2026 takes six weeks, february 2027 four
    for year, month in ((2026, 7), (2027, 1), (2026, 8)):
        page.evaluate(f"()=>{{const p=window.__picker;p.left={{year:{year},month:{month}}};p.render();}}")
        assert size() == resting, month
    assert page.errors == []


@pytest.mark.heavy
def test_the_wheel_steps_a_digit_of_a_period_by_notches_in_pixels_or_lines(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    _period_picker(page)
    day = "document.querySelector('.rostrum-period-fields [data-part=\"day\"]').value"
    start = int(page.evaluate(day))
    wheel = """(deltas)=>{const el=document.querySelector('.rostrum-period-fields [data-part="day"]');
      for(const [deltaY,deltaMode] of deltas)el.dispatchEvent(new WheelEvent('wheel',{deltaY,deltaMode,bubbles:true,cancelable:true}));}"""
    # a touchpad sends small steps, three of them make one notch up
    page.evaluate(wheel, [[-20, 0], [-20, 0]])
    assert int(page.evaluate(day)) == start
    page.evaluate(wheel, [[-20, 0]])
    assert int(page.evaluate(day)) == start + 1
    # a wheel that counts in lines steps at once
    page.evaluate(wheel, [[3, 1]])
    assert int(page.evaluate(day)) == start
    assert page.errors == []


@pytest.mark.heavy
def test_a_length_typed_back_from_now_becomes_the_period(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    _period_picker(page)
    box = lambda selector: page.evaluate(BOX, selector)
    x, y, w, h = box(".rostrum-period-line")
    page.mouse.click(x + w / 2, y + h / 2)
    page.wait_for_selector(".rostrum-period-panel:not([hidden])")
    x, y, w, h = box(".rostrum-period-typed")
    page.mouse.click(x + w / 2, y + h / 2)
    page.keyboard.type("-90 m")
    page.keyboard.press("Enter")
    now = page.evaluate("Date.UTC(2026,9,31)/1000")
    assert page.evaluate("window.__picks.at(-1)") == {"from": now - 90 * 60, "to": now + 60}
    assert page.evaluate("document.querySelector('.rostrum-period-panel').hidden")
    assert page.errors == []


@pytest.mark.heavy
def test_the_hours_of_a_period_are_set_on_its_rulers(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    _period_picker(page)
    box = lambda selector: page.evaluate(BOX, selector)
    day = page.evaluate("Date.UTC(2026,8,14)/1000")
    camera = "[rostrum.camera.x,rostrum.camera.y]"
    x, y, w, h = box(".rostrum-period-line")
    page.mouse.click(x + w / 2, y + h / 2)
    page.wait_for_selector(".rostrum-period-panel:not([hidden])")
    resting = page.evaluate(camera)
    for _ in range(2):
        x, y, w, h = box(f'[data-day="{day}"]')
        page.mouse.click(x + w / 2, y + h / 2)
    assert page.evaluate("document.querySelectorAll('.rostrum-period-ruler:not([hidden])').length") == 1, "one day is one ruler"
    _digits_become(page, "14 09 2026 00 00 14 09 2026 23 59")
    x, y, w, h = box(".rostrum-period-ruler:not([hidden]) .rostrum-period-dial")
    at = lambda hour: x + w * hour / 24
    middle = y + h / 2
    # a pull over the hours draws them anew, the digits follow and the period is taken when it is let go
    page.mouse.move(at(6), middle)
    page.mouse.down()
    page.mouse.move(at(9), middle, steps=3)
    page.mouse.move(at(12), middle, steps=3)
    _digits_become(page, "14 09 2026 06 00 14 09 2026 12 00")
    page.mouse.up()
    assert page.evaluate("window.__picker.window") == {"from": day + 6 * 3600, "to": day + 12 * 3600 + 60}
    # the end of a period is pulled by itself
    page.mouse.move(at(12), middle)
    page.mouse.down()
    page.mouse.move(at(18), middle, steps=4)
    page.mouse.up()
    _digits_become(page, "14 09 2026 06 00 14 09 2026 18 00")
    # and it does not pass the other end
    page.mouse.move(at(18), middle)
    page.mouse.down()
    page.mouse.move(at(2), middle, steps=4)
    page.mouse.up()
    _digits_become(page, "14 09 2026 06 00 14 09 2026 06 00")
    # of two ends on one place, the one that can go where it is pulled
    page.mouse.move(at(6), middle)
    page.mouse.down()
    page.mouse.move(at(4), middle, steps=4)
    page.mouse.up()
    _digits_become(page, "14 09 2026 04 00 14 09 2026 06 00")
    page.mouse.move(at(6), middle)
    page.mouse.down()
    page.mouse.move(at(20), middle, steps=4)
    page.mouse.up()
    _digits_become(page, "14 09 2026 04 00 14 09 2026 20 00")
    # a press without a pull brings the nearer end
    page.mouse.click(at(3), middle)
    _digits_become(page, "14 09 2026 03 00 14 09 2026 20 00")
    # the wheel moves an end finer than the pointer
    picks = page.evaluate("window.__picks.length")
    page.mouse.move(at(20), middle)
    page.mouse.wheel(0, -120)
    _digits_become(page, "14 09 2026 03 00 14 09 2026 20 05")
    # an hour under the pointer says what happened in it
    page.mouse.move(at(14.5), middle)
    page.wait_for_function("document.querySelector('.rostrum-period-readout').textContent.endsWith('n=3')", timeout=3000)
    # two days are two rulers, each with its end
    other = day + 2 * 86400
    for d in (day, other):
        cx, cy, cw, ch = box(f'[data-day="{d}"]')
        page.mouse.click(cx + cw / 2, cy + ch / 2)
    assert page.evaluate("document.querySelectorAll('.rostrum-period-ruler:not([hidden])').length") == 2
    dials = page.evaluate("[...document.querySelectorAll('.rostrum-period-ruler:not([hidden]) .rostrum-period-dial')].map(e=>{const r=e.getBoundingClientRect();return [r.left,r.top,r.width,r.height]})")
    page.mouse.click(dials[0][0] + dials[0][2] / 2, dials[0][1] + dials[0][3] / 2)
    page.mouse.click(dials[1][0] + dials[1][2] / 4, dials[1][1] + dials[1][3] / 2)
    _digits_become(page, "14 09 2026 12 00 16 09 2026 06 00")
    assert page.evaluate(camera) == resting, "the rulers do not move the camera"
    # nothing of it reaches the site until the calendar is left, and then once
    assert page.evaluate("window.__picks.length") == picks
    page.mouse.click(5, 5)
    assert page.evaluate("window.__picks.length") == picks + 1
    assert page.evaluate("window.__picks.at(-1)") == {"from": day + 12 * 3600, "to": other + 6 * 3600 + 60}
    page.wait_for_timeout(700)
    assert page.evaluate("window.__picks.length") == picks + 1, "a finer step that was waiting adds nothing"
    assert page.errors == []


@pytest.mark.heavy
def test_a_period_is_told_when_the_calendar_is_left_and_taken_back_by_escape(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    _period_picker(page)
    box = lambda selector: page.evaluate(BOX, selector)
    day = lambda d: page.evaluate(f"Date.UTC(2026,8,{d})/1000")
    picks = lambda: page.evaluate("window.__picks.length")
    def open_calendar():
        x, y, w, h = box(".rostrum-period-line")
        page.mouse.click(x + w / 2, y + h / 2)
        page.wait_for_selector(".rostrum-period-panel:not([hidden])")
    def choose(a, b):
        for d in (a, b):
            x, y, w, h = box(f'[data-day="{day(d)}"]')
            page.mouse.click(x + w / 2, y + h / 2)
    start = page.evaluate(_PERIOD_DIGITS)
    told = picks()
    # escape takes it back
    open_calendar()
    choose(14, 16)
    _digits_become(page, "14 09 2026 00 00 16 09 2026 23 59")
    assert picks() == told
    page.keyboard.press("Escape")
    assert page.evaluate("document.querySelector('.rostrum-period-panel').hidden")
    _digits_become(page, start)
    assert picks() == told
    # a period the site sets meanwhile does not push away what is being chosen
    open_calendar()
    choose(14, 16)
    page.evaluate("window.__picker.show(Date.UTC(2026,8,1)/1000,Date.UTC(2026,8,2)/1000)")
    _digits_become(page, "14 09 2026 00 00 16 09 2026 23 59")
    # the line closes the calendar too, and leaving says the period
    x, y, w, h = box(".rostrum-period-line")
    page.mouse.click(x + w / 2, y + h / 2)
    assert picks() == told + 1
    assert page.evaluate("window.__picks.at(-1)") == {"from": day(14), "to": day(17)}
    # left without a change nothing is said
    open_calendar()
    page.mouse.click(5, 5)
    assert picks() == told + 1
    # digits typed with the calendar open wait for it too
    open_calendar()
    x, y, w, h = box('.rostrum-period-end[data-side=from] [data-part=hour]')
    page.mouse.click(x + w / 2, y + h / 2)
    page.keyboard.type("10")
    page.keyboard.press("Enter")
    assert picks() == told + 1
    page.mouse.click(5, 5)
    assert picks() == told + 2
    assert page.evaluate("window.__picks.at(-1).from") == day(14) + 10 * 3600
    # a preset is the whole of the answer, what was being chosen is dropped
    open_calendar()
    choose(20, 21)
    page.evaluate("document.querySelector('[data-preset=\"0\"]').click()")
    assert page.evaluate("window.__picks.at(-1)") == "preset"
    assert picks() == told + 3
    # with the calendar closed the digits are said at once
    x, y, w, h = box('.rostrum-period-end[data-side=from] [data-part=hour]')
    page.mouse.click(x + w / 2, y + h / 2)
    page.keyboard.type("11")
    page.keyboard.press("Enter")
    assert picks() == told + 4
    assert page.errors == []


@pytest.mark.heavy
def test_the_animation_of_wiping_a_selection_exists_and_destroy_reports_no_lost_table(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    frames = page.evaluate("""()=>[...document.styleSheets].flatMap(s=>[...s.cssRules]).filter(r=>r.type===CSSRule.KEYFRAMES_RULE).map(r=>r.name)""")
    assert "rostrum-selection-wipe" in frames, "a keyframes rule inside a nested block is dropped by the browser"
    said = page.evaluate("""()=>new Promise(resolve=>{const said=[];rostrum.options.report=name=>said.push(name);rostrum.destroy();setTimeout(()=>resolve(said),300);})""")
    assert said == []


@pytest.mark.heavy
def test_work_of_a_tab_takes_its_turns_between_the_frames_of_a_flight(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    at_rest = page.evaluate("""()=>{let ran=0;rostrum.later('a',()=>{ran++;});return {ran,busy:rostrum.lazy.busy};}""")
    assert at_rest == {"ran": 1, "busy": False}, "at rest a piece runs at once"
    done = page.evaluate("""()=>new Promise(resolve=>{
        window.__ran=[];rostrum.open('details');
        const air=!!rostrum.flight,hover=rostrum.plane.style.pointerEvents;
        rostrum.later('chart',()=>window.__ran.push('old'));
        rostrum.later('table',()=>window.__ran.push('table'));
        rostrum.later('chart',()=>window.__ran.push('new'));
        const sync=window.__ran.length;
        rostrum.turn().then(()=>window.__ran.push('turn'));
        rostrum.lazy.drained().then(()=>resolve({air,hover,sync,ran:window.__ran,flying:!!rostrum.flight}));
    })""")
    assert done["air"] and done["hover"] == "none", "what passes under the pointer is not hovered"
    assert done["sync"] == 0, "nothing runs in the task that asked for it"
    assert done["ran"] == ["new", "table", "turn"], "a key keeps its place and runs its newest work, the turns go in order"
    assert done["flying"], "a short queue is done before the landing"
    page.wait_for_function("!rostrum.flight", timeout=20000)
    assert page.evaluate("rostrum.plane.style.pointerEvents") == ""
    assert page.errors == []


@pytest.mark.heavy
def test_a_turn_lands_without_a_frame_when_the_window_gets_none(chromium, demo_url):
    """A covered window or one shown nowhere gets no frames while the page still counts as visible: what waits
    for a turn (an answer of the server on a site) must land without them"""
    page = _api_page(chromium, demo_url)
    done = page.evaluate("""()=>new Promise(resolve=>{
        window.requestAnimationFrame=()=>1;window.cancelAnimationFrame=()=>{};
        rostrum.open('details');
        const began=performance.now(),flying=!!rostrum.flight;
        rostrum.turn().then(()=>resolve({ms:performance.now()-began,flying,hidden:document.hidden}));
        setTimeout(()=>resolve({ms:null,flying}),5000);
    })""")
    assert done["flying"] and not done.get("hidden"), "the turn was asked for on the move of a visible page"
    assert done["ms"] is not None and 200 <= done["ms"] < 2000, done
    assert page.errors == []


@pytest.mark.heavy
def test_work_of_a_tab_that_was_drawn_before_waits_for_the_landing_and_its_outlines_light_at_take_off(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    # the tab is drawn once, then the camera leaves it
    page.evaluate("rostrum.open('details',()=>rostrum.holdDrawing('details',Promise.resolve()))")
    page.wait_for_function("!rostrum.flight&&!rostrum.holds.size&&rostrum.sectionOf('details').matches('.rostrum-loaded')", timeout=20000)
    page.evaluate("rostrum.open('overview')")
    page.wait_for_function("!rostrum.flight&&rostrum.isCalm", timeout=20000)
    air = page.evaluate("""()=>new Promise(resolve=>{
        window.__ran=[];
        rostrum.open('details',()=>rostrum.holdDrawing('details',Promise.resolve().then(()=>{rostrum.later('rows',()=>window.__ran.push(!!rostrum.flight));})));
        const els=rostrum.seenFrom(rostrum.camera.of('details'),'details');
        const struck=els.filter(e=>rostrum.fx.struck(e)).length;
        setTimeout(()=>resolve({flying:!!rostrum.flight,waits:rostrum.flight&&rostrum.flight.waits,seen:els.length,struck,ran:window.__ran.slice(),busy:rostrum.lazy.busy,held:rostrum.sectionOf('details').matches('.rostrum-held')}),400);})""")
    # in the air the outlines of what the camera will see are up from what lies there, the piece of the site has not run and the tab is still held
    assert air["flying"] and air["waits"] and air["seen"] and air["struck"] == air["seen"], air
    assert air["ran"] == [] and air["busy"] and air["held"], air
    page.wait_for_function("!rostrum.flight&&!rostrum.holds.size&&document.querySelectorAll('.rostrum-held').length===0", timeout=20000)
    # the piece ran after the landing and the tab was drawn
    assert page.evaluate("window.__ran") == [False]
    assert page.evaluate("rostrum.options.surfaces(rostrum.sectionOf('details')).some(e=>e.matches('.rostrum-lit'))")
    assert page.errors == []


@pytest.mark.heavy
def test_a_tab_is_held_until_its_pieces_have_run(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate("""()=>rostrum.open('details',()=>rostrum.holdDrawing('details',Promise.resolve().then(()=>{
        rostrum.later('slow',()=>{window.__heldAtPiece=rostrum.holds.has('details');});})))""")
    page.wait_for_function("window.__heldAtPiece!==undefined", timeout=20000)
    assert page.evaluate("window.__heldAtPiece") is True
    page.wait_for_function("!rostrum.flight&&!rostrum.holds.size", timeout=20000)
    assert page.errors == []


@pytest.mark.heavy
def test_a_press_that_leaves_its_digits_does_not_stay_on_the_pointer(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    _period_picker(page)
    hour = '.rostrum-period-end[data-side=from] [data-part=hour]'
    x, y, w, h = page.evaluate(BOX, hour)
    digits = f"document.querySelector('{hour}').value"
    was = page.evaluate(digits)
    page.mouse.move(x + w / 2, y + h / 2)
    page.mouse.down()
    page.mouse.move(x + w / 2, y + h + 120)
    page.mouse.up()
    assert page.evaluate("window.__picker.pull") is None
    page.mouse.move(x + w / 2, y + h / 2)
    page.mouse.move(x + w / 2, y + h / 2 - 40, steps=4)
    assert page.evaluate(digits) == was, "a pointer with no button turns nothing"
    assert page.errors == []


@pytest.mark.heavy
def test_escape_during_a_pull_of_the_hours_tells_the_site_nothing(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    _period_picker(page)
    x, y, w, h = page.evaluate(BOX, ".rostrum-period-line")
    page.mouse.click(x + w / 2, y + h / 2)
    page.wait_for_selector(".rostrum-period-panel:not([hidden])")
    x, y, w, h = page.evaluate(BOX, ".rostrum-period-ruler:not([hidden]) .rostrum-period-dial")
    picks = page.evaluate("window.__picks.length")
    page.mouse.move(x + w * 0.25, y + h / 2)
    page.mouse.down()
    page.mouse.move(x + w * 0.5, y + h / 2, steps=3)
    page.keyboard.press("Escape")
    assert page.evaluate("window.__picker.clock.held") is None
    page.mouse.up()
    page.wait_for_timeout(100)
    assert page.evaluate("window.__picks.length") == picks
    assert page.errors == []


@pytest.mark.heavy
def test_a_group_of_digits_is_pulled_up_and_down_and_taken_when_let_go(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    _period_picker(page)
    box = lambda selector: page.evaluate(BOX, selector)
    hour = '.rostrum-period-end[data-side=from] [data-part=hour]'
    camera = "[rostrum.camera.x,rostrum.camera.y]"
    resting = page.evaluate(camera)
    x, y, w, h = box(hour)
    picks = page.evaluate("window.__picks.length")
    page.mouse.move(x + w / 2, y + h / 2)
    page.mouse.down()
    page.mouse.move(x + w / 2, y + h / 2 - 4)
    page.mouse.move(x + w / 2, y + h / 2 - 16)
    _hour_becomes(page, hour, "02")
    page.mouse.move(x + w / 2, y + h / 2 + 2)
    _hour_becomes(page, hour, "23")
    page.wait_for_timeout(700)
    assert page.evaluate("window.__picks.length") == picks, "nothing is taken while it is held"
    page.mouse.up()
    assert page.evaluate("window.__picks.length") == picks + 1
    assert page.evaluate("window.__picks.at(-1).from") == page.evaluate("Date.UTC(2026,8,10,23)/1000")
    assert page.evaluate(camera) == resting
    # a press without a pull changes nothing and leaves the group to type in
    picks = page.evaluate("window.__picks.length")
    page.mouse.click(x + w / 2, y + h / 2)
    _hour_becomes(page, hour, "23")
    assert page.evaluate("document.activeElement.dataset.part") == "hour"
    assert page.evaluate("window.__picks.length") == picks
    assert page.errors == []


@pytest.mark.heavy
def test_the_line_of_a_period_made_on_a_hidden_tab_is_drawn_when_the_tab_is_shown(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    _period_picker(page)
    drawn = page.evaluate(
        """async()=>{const shell=document.createElement('div');shell.style.display='none';const host=document.createElement('div');shell.append(host);document.getElementById('first').prepend(shell);
          const options={...window.__options,load:async()=>({buckets:[]})},picker=new window.__PeriodPicker(host,options),day=Date.UTC(2026,8,10)/1000;
          picker.show(day,day+86400);await picker.refresh();
          shell.style.display='';await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
          const canvas=host.querySelector('.rostrum-period-line canvas');
          return canvas.width>0&&canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data.some(v=>v>0);}"""
    )
    assert drawn, "a period without events still shows the line to press"
    assert page.errors == []


@pytest.mark.heavy
def test_a_period_is_chosen_on_the_calendar_and_typed_exactly_in_its_digits(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    _period_picker(page)
    digits = _PERIOD_DIGITS
    assert page.evaluate(digits) == "10 09 2026 00 00 11 09 2026 23 59"
    assert page.evaluate("document.querySelector('.rostrum-period-length').textContent") == "2d"
    box = lambda selector: page.evaluate(BOX, selector)
    # the line between the ends opens the calendar
    x, y, w, h = box(".rostrum-period-line")
    page.mouse.click(x + w / 2, y + h / 2)
    page.wait_for_selector(".rostrum-period-panel:not([hidden])")
    seasons = page.evaluate("[...document.querySelectorAll('.rostrum-period-years [data-jump]')].map(e=>e.dataset.season)")
    assert seasons == ["winter"] * 2 + ["spring"] * 3 + ["summer"] * 3 + ["autumn"] * 3 + ["winter"]
    colors = page.evaluate("Object.fromEntries([0,3,6,9].map(m=>{const b=document.querySelector(`[data-jump=\"${m}\"]`);return [b.dataset.season,getComputedStyle(b).getPropertyValue('--rostrum-season').trim()];}))")
    assert len(set(colors.values())) == 4 and all(colors.values()), colors
    cell = lambda d: f'[data-day="{d}"]'
    day = lambda d: page.evaluate(f"Date.UTC(2026,8,{d})/1000")
    assert page.evaluate(f"document.querySelector('{cell(day(10))}').querySelector('i')!==null"), "a day says what happened in it"
    assert page.evaluate(f"document.querySelector('{cell(day(11))}').classList.contains('rostrum-day-in')")
    # two presses make a range and the digits follow
    for d in (14, 16):
        x, y, w, h = box(cell(day(d)))
        page.mouse.move(x + w / 2, y + h / 2)
        page.mouse.down()
        page.mouse.up()
    assert page.evaluate(digits) == "14 09 2026 00 00 16 09 2026 23 59"
    assert not page.evaluate("document.querySelector('.rostrum-period-panel').hidden"), "the hours are the next thing to set"
    page.mouse.click(5, 5)
    assert page.evaluate("document.querySelector('.rostrum-period-panel').hidden")
    # digits are typed group after group, and leaving them says them
    picks = page.evaluate("window.__picks.length")
    x, y, w, h = box('.rostrum-period-end[data-side=from] [data-part=hour]')
    page.mouse.click(x + w / 2, y + h / 2)
    page.keyboard.type("1230")
    assert page.evaluate("document.activeElement.dataset.part") == "day", "after the last group of an end comes the first of the other"
    page.keyboard.press("Enter")
    assert page.evaluate("window.__picks.length") == picks + 1
    assert page.evaluate("window.__picks.at(-1).from") == day(14) + 12.5 * 3600
    # the wheel turns a group, the steps are taken together
    x, y, w, h = box('.rostrum-period-end[data-side=to] [data-part=day]')
    page.mouse.move(x + w / 2, y + h / 2)
    page.mouse.wheel(0, -120)
    page.mouse.wheel(0, -120)
    assert page.evaluate("document.querySelector('.rostrum-period-end[data-side=to] [data-part=day]').value") == "18"
    page.wait_for_function(f"window.__picks.length==={picks + 2}", timeout=3000)
    assert page.evaluate("window.__picks.at(-1).to") == day(19)
    # what is not a time is said to be wrong and nothing is picked
    page.evaluate("()=>{const t=document.querySelector('.rostrum-period-end[data-side=from] [data-part=hour]');t.focus();t.value='99';t.dispatchEvent(new Event('input'));t.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter'}));}")
    assert page.evaluate("window.__picks.length") == picks + 2
    assert page.evaluate("document.querySelector('.rostrum-period-said').textContent") == "bad"
    assert page.evaluate("document.querySelector('.rostrum-period-end[data-side=from] [data-part=hour]').classList.contains('rostrum-period-bad')")
    assert page.errors == []


@pytest.mark.heavy
def test_the_light_of_an_object_rises_to_its_level_and_never_above(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    samples = page.evaluate(
        """()=>{const el=document.createElement('div'),at=1000;rostrum.fx.born.set(el,at);
          return Array.from({length:60},(_,i)=>rostrum.fx.rampOf(el,at+i*20));}"""
    )
    assert samples == sorted(samples) and max(samples) <= 1
    assert page.errors == []


@pytest.mark.heavy
def test_a_flight_carries_only_the_light_of_outlines_and_a_tab_is_drawn_as_it_lands(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    state = page.evaluate(
        """()=>new Promise(resolve=>{rostrum.open('details',()=>rostrum.holdDrawing('details',Promise.resolve()));
          setTimeout(()=>{const els=rostrum.options.surfaces(rostrum.sectionOf('details'));
            resolve({flying:!!rostrum.flight,seen:els.length,struck:els.filter(e=>rostrum.fx.struck(e)).length,drawn:els.filter(e=>e.matches('.rostrum-lit')).length,held:rostrum.sectionOf('details').matches('.rostrum-held')});},250);})"""
    )
    assert state["flying"] and state["seen"] and state["struck"] and state["drawn"] == 0 and state["held"], state
    page.wait_for_function("!rostrum.flight", timeout=20000)
    page.wait_for_function("document.querySelectorAll('.rostrum-held').length===0", timeout=5000)
    assert page.evaluate("rostrum.options.surfaces(rostrum.sectionOf('details')).some(e=>e.matches('.rostrum-lit'))")
    assert page.errors == []


@pytest.mark.heavy
def test_what_the_site_adds_to_a_held_tab_in_flight_is_not_seen_before_it_is_drawn(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    state = page.evaluate(
        """()=>new Promise(resolve=>{let done;window.__done=()=>done();
          rostrum.open('details',()=>rostrum.holdDrawing('details',new Promise(r=>{done=r;})));
          rostrum.sectionOf('details').insertAdjacentHTML('beforeend','<div id="late" class="card" style="height:120px"><p>late words</p></div>');
          setTimeout(()=>{const late=document.getElementById('late');
            resolve({flying:!!rostrum.flight,table:late.matches('.rostrum-on-table'),seen:getComputedStyle(late).visibility});},250);})"""
    )
    # the camera is still in the air, the new object is not collected yet and must not show where it lies in the page
    assert state == {"flying": True, "table": False, "seen": "hidden"}, state
    page.evaluate("window.__done()")
    page.wait_for_function("!rostrum.flight&&document.querySelectorAll('.rostrum-held').length===0", timeout=20000)
    page.wait_for_function("document.getElementById('late').matches('.rostrum-lit')", timeout=5000)
    assert page.evaluate("getComputedStyle(document.getElementById('late')).visibility") == "visible"
    assert page.errors == []


@pytest.mark.heavy
def test_words_not_written_yet_leave_no_shadow_and_their_glow_comes_back(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    during = page.evaluate(
        """()=>{const el=document.getElementById('first');el.insertAdjacentHTML('beforeend','<p id="glowing" style="text-shadow:0 0 9px red">words</p>');
          const p=document.getElementById('glowing');rostrum.writing.write(p,300);return getComputedStyle(p).textShadow;}"""
    )
    assert during == "none"
    page.wait_for_function("!document.getElementById('glowing').matches('.rostrum-unwritten')", timeout=5000)
    page.wait_for_timeout(450)
    assert page.evaluate("getComputedStyle(document.getElementById('glowing')).textShadow") != "none"
    assert page.errors == []


@pytest.mark.heavy
def test_a_hand_holds_its_own_layer_and_leaves_no_selection(chromium, demo_url):
    page = _demo(chromium, demo_url)
    page.mouse.move(1000, 700)
    page.mouse.down()
    page.mouse.move(900, 650, steps=4)
    assert page.evaluate("[getComputedStyle(document.getElementById('rostrumGrab')).display,getComputedStyle(document.getElementById('rostrumGrab')).cursor,document.documentElement.classList.contains('rostrum-carrying')]") == ["block", "grabbing", False]
    page.mouse.up()
    assert page.evaluate("[getComputedStyle(document.getElementById('rostrumGrab')).display,getSelection().isCollapsed]") == ["none", True]
    assert page.errors == []


@pytest.mark.heavy
def test_the_tabs_around_the_open_one_get_ready_while_the_camera_rests(chromium, demo_url):
    page = _demo(chromium, demo_url)
    table = "document.querySelector('rostrum-table').rostrum"
    page.wait_for_function(f"{table}.neighbours.ready.has('about')&&{table}.neighbours.ready.has('contact')", timeout=15000)
    # ready, out of view, costing a frame nothing, and it is not fed or counted as shown
    assert page.evaluate(f"[getComputedStyle(document.getElementById('t-about')).contentVisibility,{table}.neighbours.inView.has('about'),{table}.neighbours.drawnOnce.has('about')]") == ["hidden", False, False]
    assert page.errors == []


def test_no_animation_moves_a_clip_and_a_filter_together():
    # after one such animation the first 3D frame of the camera over that tab kills it, STATUS_BREAKPOINT on Intel Iris Xe, software GL does not show it
    for path in ROSTRUM.rglob("*.js"):
        for animate in re.findall(r"\.animate\(\[.*?\]\s*,", path.read_text(encoding="utf-8"), re.S):
            assert not ("clipPath" in animate and "filter" in animate), f"{path.name}: {animate[:120]}"


@pytest.mark.heavy
def test_a_flight_goes_over_the_table_with_both_tabs_on_it_and_lands_flat(chromium, demo_url):
    page = _demo(chromium, demo_url)
    table = "document.querySelector('rostrum-table').rostrum"

    page.click('.rostrum-rail button[data-tab="about"]', no_wait_after=True)
    # both ends lie on the table on the way
    assert page.evaluate(f"[!!{table}.flight,{table}.tab,[...{table}.neighbours.inView]]") == [True, "about", ["work"]]
    page.wait_for_function(f"{table}.camera.h>2640", timeout=20000)
    assert "rotateX" in page.evaluate(f"{table}.plane.style.transform")
    page.wait_for_function(f"!{table}.flight", timeout=20000)
    state = page.evaluate(f"[!!{table}.flight,{table}.camera.tilt,{table}.camera.h,{table}.plane.style.transform]")
    assert state[:3] == [False, 0, 2400] and state[3].startswith("translate(") and "perspective" not in state[3]
    home = page.evaluate(f"(()=>{{const h={table}.camera.home('about');return [h.x,h.y]}})()")
    assert page.evaluate(f"[{table}.camera.x,{table}.camera.y]") == home

    # the next tab asked for on the way turns the camera in the air, it lands there
    page.click('.rostrum-rail button[data-tab="contact"]', no_wait_after=True)
    page.wait_for_function(f"{table}.camera.h>2880", timeout=20000)
    page.click('.rostrum-rail button[data-tab="work"]', no_wait_after=True)
    page.wait_for_function(f"{table}.tab==='work'&&!{table}.flight", timeout=20000)
    assert page.evaluate(f"[!!{table}.flight,{table}.tab,{table}.camera.tilt,{table}.camera.h]") == [False, "work", 0, 2400]
    home = page.evaluate(f"(()=>{{const h={table}.camera.home('work');return [h.x,h.y]}})()")
    assert page.evaluate(f"[{table}.camera.x,{table}.camera.y]") == home
    assert page.errors == []


@pytest.mark.heavy
def test_the_camera_walks_over_to_the_next_tab_in_every_direction(chromium, demo_url):
    page = _demo(chromium, demo_url)
    table = "document.querySelector('rostrum-table').rostrum"
    place = f"Object.fromEntries([...{table}.zones].map(([t,z])=>[t,[z.x,z.y]]))"
    assert page.evaluate(place) == {"bench": [0, 0], "work": [3000, 0], "about": [6000, 0], "contact": [3000, 3000]}
    page.mouse.move(700, 450)

    # to the right the tab shows long before it opens, and opening it does not move the camera
    page.mouse.wheel(1800, 0)
    page.wait_for_function(f"{table}.neighbours.inView.has('about')", timeout=10000)
    assert page.evaluate(f"{table}.tab") == "work"
    assert page.evaluate("getComputedStyle(document.getElementById('t-about')).display") == "block"
    # it rests here for a moment, so this is the place of the tab from now on
    page.wait_for_function(f"Math.abs({table}.camera.x-{table}.camera.goalX)<1", timeout=10000)
    page.wait_for_timeout(500)
    for _ in range(4):
        page.mouse.wheel(600, 0)
        page.wait_for_timeout(120)
    page.wait_for_function(f"{table}.tab==='about'", timeout=10000)
    assert page.evaluate(f"[{table}.tab,!!{table}.flight]") == ["about", False]
    assert page.evaluate("document.querySelector('.rostrum-title').textContent") == "About"
    home = page.evaluate(f"{table}.camera.home('work').x")
    assert page.evaluate(f"{table}.camera.goalX") == home + 1800 + 4 * 600, "the camera stays where the hand took it"

    # a press on the rail comes back to where the camera rested on that tab, one more press goes home, and down there is the tab below
    page.click('.rostrum-rail button[data-tab="work"]', no_wait_after=True)
    page.wait_for_function(f"{table}.tab==='work'&&!{table}.flight", timeout=20000)
    assert page.evaluate(f"{table}.camera.goalX") >= home + 1800, "the place on a tab is kept"
    page.click('.rostrum-rail button[data-tab="work"]', no_wait_after=True)
    page.wait_for_function(f"Math.abs({table}.camera.x-{table}.camera.home('work').x)<2", timeout=10000)
    page.mouse.move(700, 450)
    for _ in range(8):
        page.mouse.wheel(0, 500)
        page.wait_for_timeout(120)
    page.wait_for_function(f"{table}.tab==='contact'", timeout=10000)
    # the objects of a tab know their own arrangement whichever tab is open
    assert page.evaluate(f"{table}.objectOf(document.querySelector('{NOW}')).arrangement")
    assert page.errors == []


@pytest.mark.heavy
@pytest.mark.parametrize("act", ["move", "size"])
def test_nothing_of_the_menu_stays_after_a_hand_that_rested(chromium, demo_url, act):
    page = _demo(chromium, demo_url)
    _open_menu(page, NOW)
    _act(page, act)
    page.mouse.move(760, 520, steps=6)
    # long enough for the watch over the field to go to sleep
    page.wait_for_timeout(3000)
    page.mouse.click(760, 520)
    page.mouse.move(300, 860)
    page.wait_for_timeout(1500)
    assert page.evaluate(NO_BLUR) == 0
    assert page.evaluate("document.getElementById('rostrumReadout')") is None
    assert page.errors == []


@pytest.mark.heavy
def test_the_verbs_of_an_object_are_whole_acts(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    state = page.evaluate(
        """()=>{const el=document.getElementById('second'),o=rostrum.objectOf(el);
          o.moveTo(1200,700);
          const moved=[el.style.left,el.style.top,JSON.parse(localStorage.getItem('api-test.rostrumSpots.overview')).second.x];
          o.setSize(500,300);
          const sized=[el.style.width,el.style.height,JSON.parse(localStorage.getItem('api-test.rostrumSizes.overview')).second.w];
          o.setScale(1.5);
          return {moved,sized,zoom:el.style.zoom};}"""
    )
    assert state == {"moved": ["1200px", "700px", 1200], "sized": ["500px", "300px", 500], "zoom": "1.5"}
    assert page.errors == []


WHERE = "()=>['first','second'].map(id=>{const w=rostrum.objectOf(document.getElementById(id)).world;return [w.x,w.y]})"


@pytest.mark.heavy
def test_an_object_put_over_another_moves_nobody_and_a_reload_keeps_every_place(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    before = page.evaluate(WHERE)
    # the first lies down on the second, and the second, which nobody touched, lies where it lay
    page.evaluate("""()=>{const o=rostrum.objectOf(document.getElementById('first')),s=rostrum.objectOf(document.getElementById('second')).world;
      o.raise();o.moveTo(s.x,s.y+30);}""")
    page.wait_for_timeout(300)
    after = page.evaluate(WHERE)
    assert after == [[before[1][0], before[1][1] + 30], before[1]]
    page.reload(wait_until="load")
    page.wait_for_function("window.rostrum&&document.querySelector('#second.rostrum-on-table')", timeout=30000)
    page.wait_for_timeout(800)
    assert page.evaluate(WHERE) == after
    assert page.errors == []


@pytest.mark.heavy
def test_an_object_whose_rim_a_neighbour_covers_keeps_its_menu(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate("""()=>{const first=rostrum.objectOf(document.getElementById('first')),second=rostrum.objectOf(document.getElementById('second'));
      first.setSize(600);first.moveTo(0,0);second.raise();second.moveTo(480,0);}""")
    page.wait_for_timeout(300)
    # the menu place of the first lies under the second, the button still comes and opens the menu of the first
    place = page.evaluate("rostrum.tray.placeOf(document.getElementById('first'))")
    assert page.evaluate(f"document.elementFromPoint({place['left'] - 20},{place['top'] + 20}).closest('.card').id") == "second"
    page.mouse.move(place["left"] - 200, place["top"] + 60)
    page.mouse.move(place["left"] - 6, place["top"] + 20, steps=4)
    page.wait_for_function("document.getElementById('rostrumNotch').classList.contains('rostrum-shown')", timeout=5000)
    page.wait_for_timeout(1000)
    nx, ny, nw, nh = page.evaluate(BOX, "#rostrumNotch")
    page.mouse.click(nx + nw / 2, ny + nh / 2)
    page.wait_for_function("!document.getElementById('rostrumTray').hidden", timeout=5000)
    assert page.evaluate("rostrum.tray.open.el.id") == "first"
    assert page.errors == []


@pytest.mark.heavy
def test_destroy_takes_everything_off_the_elements(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    left = page.evaluate(
        """()=>{const {frame,plane}=rostrum;rostrum.destroy();return {
          classes:document.querySelectorAll('.rostrum-on-table,.rostrum-open,.rostrum-ready,.rostrum-in-view,.rostrum-over').length,
          attributes:[frame.dataset.rostrumFrame,plane.dataset.rostrumPlane,document.documentElement.dataset.rostrumCompact].filter(v=>v!==undefined).length+document.querySelectorAll('nav [aria-current]').length,
          style:document.getElementById('first').getAttribute('style')};}"""
    )
    assert left == {"classes": 0, "attributes": 0, "style": "padding: 20px;"}
    assert page.errors == []


@pytest.mark.heavy
def test_without_the_table_everything_else_works(chromium, demo_url):
    page = chromium.new_context(viewport={"width": 1440, "height": 900}).new_page()
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.goto(demo_url, wait_until="load")
    page.wait_for_selector(f"{NOW}.rostrum-on-table", timeout=30000)
    # the old table goes first, its destroy takes the marks off the root
    page.evaluate("document.querySelector('rostrum-table').remove()")
    page.evaluate("""()=>{
      document.body.insertAdjacentHTML('beforeend',`<rostrum-table storage="noscene." options='{"scene":false}'><rostrum-tab name="a" title="A"><rostrum-object name="o">x</rostrum-object></rostrum-tab><rostrum-tab name="b" title="B"><rostrum-object name="p">y</rostrum-object></rostrum-tab></rostrum-table>`);}""")
    page.wait_for_selector('rostrum-object[name="o"].rostrum-on-table', timeout=10000)
    table = "document.querySelector('rostrum-table').rostrum"
    assert page.evaluate(f"[{table}.scene.gl,{table}.maps.items.length]") == [None, 1]
    page.click('.rostrum-rail button[data-tab="b"]', no_wait_after=True)
    assert page.evaluate(f"!!{table}.flight")
    page.wait_for_function(f"{table}.tab==='b'&&!{table}.flight", timeout=20000)
    page.wait_for_function(f"{table}.neighbours.ready.has('a')", timeout=15000)
    assert errors == []


@pytest.mark.heavy
def test_the_compact_look_follows_compact_width_and_not_a_fixed_number(chromium, demo_url):
    page = chromium.new_context(viewport={"width": 900, "height": 700}).new_page()
    page.goto(demo_url, wait_until="load")
    page.wait_for_selector(f"{NOW}.rostrum-on-table", timeout=30000)
    assert page.evaluate("document.documentElement.hasAttribute('data-rostrum-compact')") is False
    # the old table goes first, its destroy takes the marks off the root
    page.evaluate("document.querySelector('rostrum-table').remove()")
    page.evaluate("""()=>{
      document.body.insertAdjacentHTML('beforeend',`<rostrum-table storage="wide." options='{"compactWidth":1000}'><rostrum-tab name="a" title="A"><rostrum-object name="o">x</rostrum-object></rostrum-tab></rostrum-table>`);}""")
    page.wait_for_selector('rostrum-object[name="o"].rostrum-on-table', timeout=10000)
    assert page.evaluate("[document.documentElement.hasAttribute('data-rostrum-compact'),getComputedStyle(document.querySelector('.rostrum-table-map')).display]") == [True, "none"]


@pytest.mark.heavy
def test_the_speed_diagnostic_runs_its_whole_plan_and_leaves_the_table_as_it_was(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    before = page.evaluate("[rostrum.tab,!!rostrum.scene.gl,document.querySelectorAll('style').length]")
    report = page.evaluate("""async()=>{
      const {diagnose}=await import('../lib/diagnose.js');
      const report=await diagnose(rostrum,{scale:0.08});
      delete report.trace;
      return report;}""")
    names = [(s["name"], s["variant"]) for s in report["steps"]]
    assert names[:2] == [("census", ""), ("idle", "")]
    for variant in ("base", "no-scene", "no-backdrop", "no-glow", "flat"):
        for name in ("enter", "pan", "zoom", "menu-pan", "restore"):
            assert (name, variant) in names, (name, variant)
    assert ("flight", "details") in names and ("flight", "overview") in names
    assert [v["name"] for v in report["variants"]] == ["pan", "zoom", "menu-pan"]
    assert all(len(v["rows"]) == 5 for v in report["variants"])
    # with the scene drawn by SwiftShader one frame may outlast a squeezed step, so frames are counted over all motion
    motion = [s for s in report["steps"] if s["name"] in ("pan", "zoom", "menu-pan")]
    assert all(s["error"] is None and s["ms"] > 0 for s in motion)
    assert sum(s["frames"]["frames"] for s in motion) > len(motion)
    flight = next(s for s in report["steps"] if s["name"] == "flight" and s["variant"] == "details")
    assert flight["notes"]["landMs"] > 0 and flight["error"] is None
    # a test page has no scrolling box and no chart, every other step must pass
    assert sorted(e["step"] for e in report["errors"]) == ["hover", "scroll"]
    assert report["profiler"]["available"] is False and "Document-Policy" in report["profiler"]["reason"]
    assert any(m["fn"].startswith("camera.") for m in report["methods"])
    assert report["census"]["elements"] > 0 and report["environment"]["cores"] > 0
    assert report["kind"] == "rostrum-diagnostic" and report["durationMs"] > 0
    page.wait_for_function("rostrum.tab==='overview'&&!rostrum.flight", timeout=20000)
    after = page.evaluate("[rostrum.tab,!!rostrum.scene.gl,document.querySelectorAll('style').length]")
    assert after == before
    assert page.evaluate("document.getElementById('rostrumDiagnoseVariant')") is None
    assert page.evaluate("rostrum.tray.open") is None
    assert page.errors == []


@pytest.mark.heavy
def test_the_speed_check_shows_its_line_stores_the_report_and_says_where(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    run = """async(fails)=>{const {runDiagnostic}=await import('../lib/diagnose.js');window.reported=[];
      const result=await runDiagnostic(rostrum,{free:150,rest:0,name:'probe',words:{stored:'kept at {path}. '},
        report:(what,error)=>reported.push(what+': '+error.message),
        store:async text=>{if(fails)throw new Error('disk full');window.sent=JSON.parse(text).kind;return 'logs/probe.json';}});
      const line=document.querySelector('.rostrum-diag'),link=line.querySelector('a');
      return {kind:result&&result.kind,text:line.firstChild.textContent,role:line.getAttribute('role'),file:link.download,link:link.textContent,
        close:line.querySelector('button').textContent,sent:window.sent||null,reported};}"""
    stored = page.evaluate(run, False)
    assert stored["kind"] == "rostrum-diagnostic" and stored["sent"] == "rostrum-diagnostic" and stored["reported"] == []
    assert stored["text"] == "kept at logs/probe.json. " and stored["role"] == "status" and stored["close"] == "Close"
    assert stored["file"].startswith("probe_") and stored["file"].endswith(".json") and stored["link"] == f"Download {stored['file']}"
    page.click(".rostrum-diag button")
    assert page.evaluate("document.querySelector('.rostrum-diag')") is None
    # a report the server did not take is said and handed over as a file all the same
    failed = page.evaluate(run, True)
    assert failed["text"] == "Speed check done, not stored on the server: disk full. " and failed["reported"] == ["diagnostic.store: disk full"]
    assert failed["file"].startswith("probe_")
    # without a table there is nothing to measure
    assert page.evaluate("""async()=>{const {runDiagnostic}=await import('../lib/diagnose.js');document.querySelector('.rostrum-diag').remove();
      const result=await runDiagnostic(null);return [result,document.querySelector('.rostrum-diag').textContent]}""") == [
        None, "Speed check: the table did not start, there is nothing to measure"]
    assert page.errors == []


@pytest.mark.heavy
def test_objects_nested_in_containers_are_found_and_named_by_their_headings(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    found = page.evaluate("""async()=>{const {objectsOf,ownKeyOf}=await import('../table/surfaces.js');
      document.body.insertAdjacentHTML('beforeend','<section id="probe" style="position:absolute;left:-5000px;top:0;width:800px">'
        +'<div class="panel" id="a" style="height:20px">a</div>'
        +'<div class="row"><div class="panel" style="height:20px"><h3>Words <span>tag</span></h3></div><div class="panel" style="display:none"><h3>Hidden</h3></div></div>'
        +'<div class="note" style="height:10px">loose</div><div style="height:0"></div>'
        +'<details class="panel" open><summary>Fold</summary>x</details>'
        +'<div class="panel" id="b" data-rostrum-name="kept" style="height:20px"><h3>Other</h3></div>'
        +'<div class="panel" style="height:20px"><div><h3>Deep</h3></div></div></section>');
      return objectsOf(document.getElementById('probe'),'.panel').map(el=>[el.className,ownKeyOf(el)]);}""")
    assert found == [["panel", "a"], ["panel", "Words"], ["note", ""], ["panel", "Fold"], ["panel", "kept"], ["panel", ""]]
    assert page.errors == []


@pytest.mark.heavy
def test_a_figure_wider_than_its_reading_gives_way_and_comes_back(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    size = "(()=>{const v=document.getElementById('total');return [v.style.fontSize,v.dataset.rostrumSize||'']})()"
    assert page.evaluate(size)[0] == ""
    page.evaluate("document.getElementById('total').parentElement.style.width='200px';document.getElementById('total').textContent='9'.repeat(90)")
    page.wait_for_timeout(1500)
    page.evaluate("rostrum.layout()")
    shrunk = page.evaluate(size)
    assert shrunk[0].endswith("px") and float(shrunk[0][:-2]) < float(shrunk[1]), shrunk
    page.evaluate("document.getElementById('total').textContent='12'")
    page.wait_for_timeout(1500)
    page.evaluate("rostrum.layout()")
    assert page.evaluate(size)[0] == ""
    assert page.errors == []


TWO_TABLES = """async()=>{rostrum.destroy();const {createRostrum}=await import('../index.js');
  window.said=[];window.opened=[];
  document.querySelector('main').addEventListener('rostrum:table',e=>window.opened.push(e.detail.table+':'+e.detail.tab));
  window.rostrum=createRostrum({frame:document.querySelector('main'),plane:document.querySelector('main .content'),workbench:'bench',storage:'tables-test.',
    rail:document.querySelector('nav'),surfaces:section=>[...section.querySelectorAll('.card')],ownKey:card=>card.id,report:name=>window.said.push(name),
    tables:{first:{tabs:['bench','overview'],start:'overview'},second:{tabs:['bench','details'],start:'details',storage:'own.'}}});}"""
RAIL_SHOWN = "[...document.querySelectorAll('nav button[data-tab]')].filter(b=>getComputedStyle(b).display!=='none').map(b=>b.dataset.tab)"


@pytest.mark.heavy
def test_another_table_of_the_page_opens_in_place_of_the_open_one(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate(TWO_TABLES)
    page.wait_for_selector("#first.rostrum-on-table", timeout=10000)
    assert page.evaluate("[rostrum.table,rostrum.tab,rostrum.options.storage]") == ["first", "overview", "tables-test.first."]
    # the rail shows the tabs of the open table only, whatever display the page gave its buttons
    assert page.evaluate(RAIL_SHOWN) == ["bench", "overview"]
    page.evaluate("rostrum.openTable('second')")
    page.wait_for_selector("#third.rostrum-on-table", timeout=10000)
    assert page.evaluate("[rostrum.table,rostrum.tab,rostrum.options.storage,window.opened]") == ["second", "details", "own.", ["second:details"]]
    assert page.evaluate(RAIL_SHOWN) == ["bench", "details"]
    assert page.evaluate(
        "[document.querySelectorAll('#t-overview .rostrum-on-table').length,document.querySelectorAll('#t-bench').length,document.querySelector('nav button.active').dataset.tab]"
    ) == [0, 1, "details"]
    # the rail of the new table works, a table nobody named leaves the open one alone and is reported
    page.click('nav button[data-tab="bench"]', no_wait_after=True)
    page.wait_for_function("rostrum.tab==='bench'&&!rostrum.flight", timeout=20000)
    page.evaluate("rostrum.openTable('nowhere')")
    assert page.evaluate("[rostrum.table,window.said]") == ["second", ["openTable"]]
    # back, with a tab named in place of the first one of the table
    page.evaluate("rostrum.openTable('first','bench')")
    page.wait_for_function("rostrum.table==='first'&&rostrum.tab==='bench'", timeout=10000)
    assert page.evaluate(RAIL_SHOWN) == ["bench", "overview"]
    page.click('nav button[data-tab="overview"]', no_wait_after=True)
    page.wait_for_function("rostrum.tab==='overview'&&!rostrum.flight", timeout=20000)
    page.wait_for_selector("#first.rostrum-on-table", timeout=10000)
    # destroy gives the buttons back the way the page had them
    page.evaluate("rostrum.destroy()")
    assert page.evaluate("[...document.querySelectorAll('nav button[data-tab]')].map(b=>b.hidden)") == [False, False]
    assert page.errors == []


@pytest.mark.heavy
def test_a_table_opened_again_comes_back_where_the_person_left_it(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate(TWO_TABLES)
    page.wait_for_selector("#first.rostrum-on-table", timeout=10000)
    page.evaluate("rostrum.whenCalm()")
    pose = "[rostrum.table,rostrum.tab,Math.round(rostrum.camera.goalX),Math.round(rostrum.camera.goalY),Math.round(rostrum.camera.goalH)]"
    # the person moved the camera over the first table, then opened the second one and went to its bench
    page.evaluate("rostrum.camera.jump(rostrum.camera.goalX+260,rostrum.camera.goalY+340);rostrum.camera.apply()")
    left_first = page.evaluate(pose)
    page.evaluate("rostrum.openTable('second')")
    page.wait_for_selector("#third.rostrum-on-table", timeout=10000)
    page.click('nav button[data-tab="bench"]', no_wait_after=True)
    page.wait_for_function("rostrum.tab==='bench'&&!rostrum.flight", timeout=20000)
    left_second = page.evaluate(pose)
    # each table comes back on the same tab with the camera where it stood
    page.evaluate("rostrum.openTable('first')")
    page.wait_for_function("rostrum.table==='first'", timeout=10000)
    assert page.evaluate(pose) == left_first
    assert page.evaluate("[window.opened.at(-1),document.querySelector('nav button.active').dataset.tab]") == ["first:overview", "overview"]
    page.evaluate("rostrum.openTable('second')")
    page.wait_for_function("rostrum.table==='second'", timeout=10000)
    assert page.evaluate(pose) == left_second
    # a tab named by the page wins over the remembered one
    page.evaluate("rostrum.openTable('first','bench')")
    page.wait_for_function("rostrum.table==='first'&&rostrum.tab==='bench'", timeout=10000)
    assert page.errors == []


TIP_NOW = "(()=>{const t=document.getElementById('rostrumPointTip');return t.style.display==='none'?null:t.textContent})()"


@pytest.mark.heavy
def test_a_title_that_says_only_the_words_it_stands_on_shows_no_tip(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate("""document.querySelector('#first').insertAdjacentHTML('beforeend','<p><button id="same" title="Saved views">Saved views <b>3</b></button></p>'+
      '<p><button id="more" title="Saved views: north, south">north, south</button></p>'+
      '<p><span id="cut" title="a long name cut at the edge" style="display:inline-block;width:60px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">a long name cut at the edge</span></p>');rostrum.settleSoon()""")
    page.wait_for_timeout(600)
    said = {}
    for name in ("same", "more", "cut", "same"):
        x, y, w, h = page.evaluate(BOX, f"#{name}")
        page.mouse.move(x + w / 2, y + h / 2, steps=3)
        page.wait_for_timeout(150)
        said[name] = page.evaluate(TIP_NOW)
        page.mouse.move(5, 5, steps=2)
    assert said == {"same": None, "more": "Saved views: north, south", "cut": "a long name cut at the edge"}
    # what the title said stays with the element for a screen reader
    assert page.evaluate("document.getElementById('same').getAttribute('aria-description')") == "Saved views"
    assert page.errors == []


@pytest.mark.heavy
def test_a_menu_of_the_site_keeps_sharp_what_opened_it_wherever_the_pointer_goes(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate("""async()=>{rostrum.destroy();const {createRostrum}=await import('../index.js');
      document.querySelector('#first').insertAdjacentHTML('beforeend','<button id="opener" type="button">Kind of record</button>');
      document.body.insertAdjacentHTML('beforeend','<div id="siteMenu" class="site-menu" hidden style="position:fixed;left:200px;top:420px;width:260px;padding:12px">one<br>two<br>three</div>');
      document.getElementById('opener').onclick=()=>{document.getElementById('siteMenu').hidden=false;};
      window.rostrum=createRostrum({frame:document.querySelector('main'),plane:document.querySelector('main .content'),tabs:['bench','overview','details'],start:'overview',
        workbench:'bench',storage:'opener-test.',rail:document.querySelector('nav'),surfaces:section=>[...section.querySelectorAll('.card')],ownKey:card=>card.id,
        fx:{popups:'.site-menu',focusPopups:'.site-menu'}});}""")
    page.wait_for_selector("#first.rostrum-on-table", timeout=10000)
    page.wait_for_timeout(800)
    x, y, w, h = page.evaluate(BOX, "#opener")
    page.mouse.click(x + w / 2, y + h / 2)
    page.wait_for_timeout(300)
    page.mouse.move(x + w + 500, y + h + 300, steps=6)
    page.wait_for_timeout(300)
    sharp = page.evaluate("(()=>{const f=rostrum.focus.fields.get(document.getElementById('siteMenu'));const r=f&&f.sharpBox&&f.sharpBox();return r?[r.left,r.top,r.width,r.height].map(Math.round):null})()")
    assert sharp == [x, y, w, h], (sharp, [x, y, w, h])
    assert page.errors == []


@pytest.mark.heavy
def test_the_rail_ends_before_what_the_head_holds_beside_it(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate("""async()=>{rostrum.destroy();const {createRostrum}=await import('../index.js');
      const nav=document.querySelector('nav');
      nav.style.cssText='position:fixed;left:100px;top:0;bottom:auto;display:flex;gap:0;padding:0;white-space:nowrap;z-index:9';
      nav.querySelectorAll('button').forEach(b=>b.style.cssText='flex:none;height:30px');
      for(let i=0;i<14;i++)nav.insertAdjacentHTML('beforeend',`<button type="button" data-tab="overview" style="flex:none;width:90px;height:30px">More ${i}</button>`);
      document.body.insertAdjacentHTML('beforeend','<header id="head" style="position:fixed;left:0;right:0;top:0;height:40px;pointer-events:none">'+
        '<span id="back" style="position:absolute;left:10px;top:0;width:60px;height:40px">back</span><span id="low" style="position:absolute;right:0;top:300px;width:900px;height:20px">low</span>'+
        '<span id="plate" style="position:absolute;right:20px;top:0;width:300px;height:40px">plate</span></header>');
      window.rises=[];document.querySelector('main').addEventListener('rostrum:rail',e=>window.rises.push(e.detail.rise));
      window.rostrum=createRostrum({frame:document.querySelector('main'),plane:document.querySelector('main .content'),tabs:['overview','details'],storage:'rail-test.',
        rail:nav,head:document.getElementById('head'),surfaces:section=>[...section.querySelectorAll('.card')],ownKey:card=>card.id});}""")
    page.wait_for_function("document.querySelector('nav').style.maxWidth!==''", timeout=10000)
    state = """(()=>{const nav=document.querySelector('nav'),r=nav.getBoundingClientRect(),right=Math.max(...[...nav.querySelectorAll('button')].map(b=>b.getBoundingClientRect().right));
      return [nav.style.maxWidth,nav.style.flexWrap,Math.round(r.right),right<=r.right,rostrum.railRise,rostrum.camera.top-rostrum.options.top,rostrum.dockTop-rostrum.options.dockTop]})()"""
    # 1440 wide: the plate starts at 1120, the rail at 100, 24 stay between them; what is left of the rail and what lies below its band take no room
    # the buttons that do not fit go on in a second row, the table and the plate that goes along come down by that row
    assert page.evaluate(state) == ["996px", "wrap", 1096, True, 30, 30, 30]
    page.click('nav button[data-tab="details"]', no_wait_after=True)
    page.wait_for_function("rostrum.tab==='details'&&!rostrum.flight", timeout=20000)
    # a wider plate takes more of the rail at once and the rail grows a row, a narrow one gives the room back and the rows go
    page.evaluate("document.getElementById('plate').style.width='700px'")
    page.wait_for_function("document.querySelector('nav').style.maxWidth==='596px'&&rostrum.railRise===60", timeout=5000)
    page.evaluate("document.querySelectorAll('nav button').forEach((b,i)=>{if(i>3)b.remove()});document.getElementById('plate').style.width='200px'")
    page.wait_for_function("document.querySelector('nav').style.maxWidth==='1096px'&&document.querySelector('nav').style.flexWrap===''&&rostrum.railRise===0", timeout=5000)
    assert page.evaluate("[rostrum.camera.top-rostrum.options.top,window.rises]") == [0, [30, 60, 0]]
    page.evaluate("rostrum.destroy()")
    assert page.evaluate("[document.querySelector('nav').style.maxWidth,document.querySelector('nav').style.flexWrap]") == ["", ""]
    assert page.errors == []


@pytest.mark.heavy
def test_the_plate_that_goes_along_stays_at_its_place_until_it_reaches_the_top_of_the_frame(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate(
        """()=>{document.getElementById('second').insertAdjacentHTML('beforeend','<div style="height:1600px"></div>');rostrum.options.dock='#second';
          rostrum.objectOf(document.getElementById('second')).reset();rostrum.collect();}"""
    )
    _rest(page)
    plate = "(()=>{const el=document.getElementById('second');return [Math.round(el.getBoundingClientRect().top),el.classList.contains('rostrum-docked')]})()"
    at, docked = page.evaluate(plate)
    gap = at - page.evaluate("rostrum.dockTop")
    assert page.evaluate("rostrum.objectOf(document.getElementById('second')).world.y") > 0 and gap > 100, "the plate lies below the top of its tab"
    down = "d=>{rostrum.camera.jump(rostrum.camera.x,rostrum.camera.goalY+d*rostrum.camera.scale);rostrum.camera.apply();rostrum.holdFrame();}"
    # the camera goes down less than the plate lies under the top: the plate goes up with the table
    page.evaluate(down, gap - 40)
    assert page.evaluate(plate) == [at - gap + 40, False]
    # further down it stops at the top of the frame and goes along
    page.evaluate(down, 140)
    assert page.evaluate(plate) == [page.evaluate("rostrum.dockTop"), True]
    page.evaluate(down, 600)
    assert page.evaluate(plate) == [page.evaluate("rostrum.dockTop"), True]
    assert page.errors == []


@pytest.mark.heavy
def test_a_title_of_the_page_is_said_by_the_tip_of_the_table(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate("document.querySelector('#first h3').title='first line\\nsecond line';document.getElementById('total').parentElement.title=''")
    x, y, w, h = page.evaluate(BOX, "#first h3")
    page.mouse.move(x + 20, y + h / 2 - 30)
    page.mouse.move(x + 20, y + h / 2, steps=3)
    page.wait_for_function("document.getElementById('rostrumPointTip').style.display==='block'", timeout=5000)
    state = page.evaluate("""()=>{const h=document.querySelector('#first h3'),t=document.getElementById('rostrumPointTip');
      return [t.textContent,t.style.whiteSpace,h.hasAttribute('title'),h.dataset.tip,h.getAttribute('aria-description'),h.getAttribute('aria-label')];}""")
    assert state == ["first line\nsecond line", "pre-line", False, "first line\nsecond line", "first line\nsecond line", None]
    # an empty title says nothing and leaves the pointer without a tip
    x2, y2, w2, h2 = page.evaluate(BOX, "#total")
    page.mouse.move(x2 + w2 / 2, y2 + h2 / 2, steps=3)
    page.wait_for_function("document.getElementById('rostrumPointTip').style.display==='none'", timeout=5000)
    # a title the page sets again later is taken again
    page.evaluate("document.querySelector('#first h3').title='changed'")
    page.mouse.move(x + 20, y + h / 2, steps=3)
    page.wait_for_function("document.getElementById('rostrumPointTip').textContent==='changed'", timeout=5000)
    said = "(()=>{const h=document.querySelector('#first h3');return [h.getAttribute('title'),h.dataset.tip??null,h.getAttribute('aria-description')]})()"
    assert page.evaluate(said) == [None, "changed", "changed"], "a screen reader hears the new title too"
    # an emptied title takes its tip and its words for a screen reader away
    page.evaluate("document.querySelector('#first h3').title=''")
    page.mouse.move(x + 24, y + h / 2, steps=3)
    page.wait_for_function("document.getElementById('rostrumPointTip').style.display==='none'", timeout=5000)
    assert page.evaluate(said) == [None, None, None]
    # words the page gave itself are left alone
    page.evaluate("(()=>{const h=document.querySelector('#first h3');h.setAttribute('aria-description','own');h.title='last'})()")
    page.mouse.move(x + 20, y + h / 2, steps=3)
    page.wait_for_function("document.getElementById('rostrumPointTip').textContent==='last'", timeout=5000)
    assert page.evaluate(said) == [None, "last", "own"]
    page.evaluate("document.getElementById('second').querySelector('h3').title='plain'")
    x2, y2, w2, h2 = page.evaluate(BOX, "#second h3")
    page.mouse.move(x2 + 20, y2 + h2 / 2, steps=3)
    page.wait_for_function("document.getElementById('rostrumPointTip').textContent==='plain'", timeout=5000)
    page.evaluate("rostrum.destroy()")
    assert page.evaluate(said) == ["last", None, "own"]
    assert page.evaluate("[document.querySelector('#second h3').title,document.querySelector('#second h3').hasAttribute('aria-description')]") == ["plain", False]
    assert page.errors == []


MODULE = "(name)=>new URL('../'+name,location.href).href"
SELECT_PAGE = """async()=>{const {dressSelect}=await import(new URL('../controls/controls.js',location.href).href);
  document.querySelector('#first').insertAdjacentHTML('beforeend','<p style="text-transform:uppercase"><select id="pick" aria-label="Kind"><option value="">all kinds</option><option value="a">alpha</option><option value="b">a much longer beta</option></select></p>');
  const select=document.getElementById('pick');window.changes=[];select.addEventListener('change',()=>window.changes.push(select.value));dressSelect(select);
  rostrum.settleSoon();}"""
PLATE = "#pick + .rostrum-select"
LIST = ".rostrum-select-list:not([hidden])"
SELECT_STATE = """()=>{const plate=document.querySelector('#pick + .rostrum-select'),list=document.querySelector('.rostrum-select-list:not([hidden])'),p=plate.getBoundingClientRect(),l=list&&list.getBoundingClientRect();
  return {says:plate.querySelector('.rostrum-select-value > span').textContent,name:plate.getAttribute('aria-label'),open:plate.getAttribute('aria-expanded'),wide:Math.round(p.width),
    upper:getComputedStyle(plate).textTransform,rows:list?[...list.querySelectorAll('.rostrum-select-rows button')].map(b=>b.textContent):null,
    hangs:l?[Math.round(l.left-p.left),Math.round(l.top-p.top),Math.round(l.width-p.width)]:null,value:document.getElementById('pick').value,
    head:l?(()=>{const h=list.querySelector('.rostrum-select-head'),r=h.getBoundingClientRect(),w=h.querySelector('.rostrum-select-value > span').getBoundingClientRect(),
      pw=plate.querySelector('.rostrum-select-value > span').getBoundingClientRect();return [h.querySelector('.rostrum-select-value > span').textContent,Math.round(r.height-p.height),Math.round(w.left-pw.left),Math.round(w.top-pw.top),getComputedStyle(plate).visibility];})():null};}"""


@pytest.mark.heavy
def test_a_select_is_a_plate_and_its_other_choices_hang_on_it(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate(SELECT_PAGE)
    page.wait_for_timeout(600)
    closed = page.evaluate(SELECT_STATE)
    # the plate says the value in the words of the choice, whatever case its place writes in
    assert (closed["says"], closed["name"], closed["open"], closed["upper"], closed["rows"]) == ("all kinds", "Kind: all kinds", "false", "none", None)
    x, y, w, h = page.evaluate(BOX, PLATE)
    page.mouse.move(x + w / 2, y + h / 2, steps=3)
    page.mouse.click(x + w / 2, y + h / 2)
    page.wait_for_selector(LIST, timeout=5000)
    opened = page.evaluate(SELECT_STATE)
    # the menu lies in the place of the plate: its first row is the plate with the word where it stood, the other choices hang under it
    assert (opened["open"], opened["rows"], opened["hangs"]) == ("true", ["alpha", "a much longer beta"], [0, 0, 0])
    assert opened["head"][0] == "all kinds" and opened["head"][4] == "hidden" and all(abs(v) < 1 for v in opened["head"][1:4]), opened["head"]
    rx, ry, rw, rh = page.evaluate(BOX, LIST + " button")
    page.mouse.move(rx + 20, ry + rh / 2, steps=3)
    # the list folds back with the rows it showed: rows written after the choice would stand in it whole until it hides
    page.evaluate("""addEventListener('click',()=>setTimeout(()=>{const l=document.querySelector('.rostrum-select-list');
      window.folding=[l.hasAttribute('data-rostrum-closing'),[...l.querySelectorAll('.rostrum-select-rows button')].map(b=>b.textContent)];}),{capture:true,once:true})""")
    page.mouse.click(rx + 20, ry + rh / 2)
    page.wait_for_function("window.folding", timeout=5000)
    assert page.evaluate("window.folding") == [True, ["alpha", "a much longer beta"]]
    page.wait_for_function("!document.querySelector('.rostrum-select-list')", timeout=5000)
    picked = page.evaluate(SELECT_STATE)
    # the select itself got the value and said so once, the plate did not change its width
    assert (picked["says"], picked["value"], picked["name"], picked["wide"]) == ("alpha", "a", "Kind: alpha", closed["wide"])
    assert page.evaluate("window.changes") == ["a"]
    # a value written from code shows on the plate and raises nothing
    page.evaluate("document.getElementById('pick').value='b'")
    written = page.evaluate(SELECT_STATE)
    assert (written["says"], written["wide"], page.evaluate("window.changes")) == ("a much longer beta", closed["wide"], ["a"])
    # the keys: an arrow opens the list on its first choice, a letter goes to a choice, Escape closes and the plate has the focus again
    page.focus(PLATE)
    page.keyboard.press("ArrowDown")
    page.wait_for_selector(LIST, timeout=5000)
    assert page.evaluate("document.activeElement.textContent") == "all kinds"
    page.keyboard.press("a")
    assert page.evaluate("document.activeElement.textContent") == "alpha"
    page.keyboard.press("Escape")
    # the focus is back on the plate at once, the menu folds back into it and then hides
    assert page.evaluate("[document.activeElement.className,getComputedStyle(document.querySelector('#pick + .rostrum-select')).visibility]") == ["rostrum-select", "visible"]
    page.wait_for_function("!document.querySelector('.rostrum-select-list')", timeout=3000)
    # options the page writes later are the choices of the plate
    page.evaluate("document.getElementById('pick').innerHTML='<option value=\"z\">only one</option>'")
    page.wait_for_function("document.querySelector('#pick + .rostrum-select .rostrum-select-value > span').textContent==='only one'", timeout=5000)
    # one choice has nothing to offer, the list stays closed
    page.mouse.click(x + 10, y + h / 2)
    page.wait_for_timeout(300)
    assert page.evaluate("document.querySelector('.rostrum-select-list')") is None
    assert page.errors == []


LONG_PAGE = """async()=>{const {dressSelect}=await import(new URL('../controls/controls.js',location.href).href);
  const names=['oak','ash','elm','yew','fir','box','bay','fig','lime','pine'];
  document.querySelector('#first').insertAdjacentHTML('beforeend','<p><select id="long" aria-label="Tree">'+names.map(n=>`<option value="${n}">${n}</option>`).join('')+'</select>'+
    '<select id="short" aria-label="Few"><option>one</option><option>two</option></select></p>');
  const select=document.getElementById('long');window.changes=[];select.addEventListener('change',()=>window.changes.push(select.value));
  // a page may find words its own way: here a query finds a name that ends with it
  dressSelect(select,{match:(query,label)=>label.endsWith(query)});dressSelect(document.getElementById('short'));rostrum.settleSoon();}"""
LONG_ROWS = "[...document.querySelectorAll('.rostrum-select-list:not([hidden]) .rostrum-select-rows button')].map(b=>b.textContent)"


@pytest.mark.heavy
def test_a_long_select_of_one_has_a_search_that_finds_words_the_way_the_page_says(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate(LONG_PAGE)
    page.wait_for_timeout(500)
    # a click by the locator waits for the plate to stand still, the table may still be laying the object out
    page.click("#long + .rostrum-select")
    page.wait_for_selector(LIST, timeout=5000)
    # the search has the focus, every choice but the chosen one hangs under the plate
    assert page.evaluate("[document.activeElement.className,document.querySelector('.rostrum-select-list:not([hidden]) .rostrum-select-bulk').offsetParent]") == ["rostrum-select-search", None]
    assert len(page.evaluate(LONG_ROWS)) == 9
    page.keyboard.type("e")
    assert page.evaluate(LONG_ROWS) == ["lime", "pine"]
    page.keyboard.press("Enter")
    page.wait_for_function("!document.querySelector('.rostrum-select-list')", timeout=5000)
    assert page.evaluate("[window.changes,document.getElementById('long').value,document.activeElement.className]") == [["lime"], "lime", "rostrum-select"]
    # a short select keeps no search and a letter goes to the choice that starts with it
    page.click("#short + .rostrum-select")
    page.wait_for_selector(LIST, timeout=5000)
    assert page.evaluate("[document.activeElement.textContent,document.querySelector('.rostrum-select-list:not([hidden]) .rostrum-select-tools')]") == ["two", None]
    assert page.errors == []


@pytest.mark.heavy
def test_a_select_taller_than_the_window_scrolls_its_rows_by_the_wheel(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate("""async()=>{const {dressSelect}=await import(new URL('../controls/controls.js',location.href).href);
      document.querySelector('#first').insertAdjacentHTML('beforeend','<p><select id="folders" multiple aria-label="Folders">'+
        Array.from({length:80},(_,i)=>`<option value="r${i}" data-note="${1000-i}">folder ${i}</option>`).join('')+'</select></p>');
      dressSelect(document.getElementById('folders'));rostrum.settleSoon();}""")
    page.wait_for_timeout(500)
    page.click("#folders + .rostrum-select")
    page.wait_for_selector(LIST, timeout=5000)
    page.wait_for_timeout(600)
    rows = ".rostrum-select-list:not([hidden]) .rostrum-select-rows"
    box = page.evaluate(f"(()=>{{const b=document.querySelector('{rows}'),r=b.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2,b.scrollHeight-b.clientHeight]}})()")
    assert box[2] > 300, box
    camera = page.evaluate("[rostrum.camera.goalX,rostrum.camera.goalY]")
    page.mouse.move(box[0], box[1])
    page.mouse.wheel(0, 300)
    page.wait_for_timeout(700)
    # the rows go with the wheel and do not jump to the top, and the camera stands
    assert page.evaluate(f"document.querySelector('{rows}').scrollTop") > 100
    assert page.evaluate("[rostrum.camera.goalX,rostrum.camera.goalY]") == camera
    page.mouse.wheel(0, 5000)
    page.wait_for_timeout(900)
    assert page.evaluate(f"(()=>{{const b=document.querySelector('{rows}');return b.scrollHeight-b.clientHeight-b.scrollTop}})()") < 2
    assert page.errors == []


@pytest.mark.heavy
def test_the_wheel_over_an_open_list_moves_nothing_but_its_rows(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate("""async()=>{const {dressSelect}=await import(new URL('../controls/controls.js',location.href).href);
      document.querySelector('#first').insertAdjacentHTML('beforeend','<p><select id="folders" multiple aria-label="Folders">'+
        Array.from({length:80},(_,i)=>`<option value="r${i}">folder ${i}</option>`).join('')+'</select> <select id="few" multiple aria-label="Few">'+
        '<option value="a">alpha</option><option value="b">beta</option><option value="c">gamma</option></select></p>');
      dressSelect(document.getElementById('folders'));dressSelect(document.getElementById('few'));rostrum.settleSoon();}""")
    page.wait_for_timeout(500)
    rows = ".rostrum-select-list:not([hidden]) .rostrum-select-rows"
    goal = "[rostrum.camera.goalX,rostrum.camera.goalY]"
    left = f"(()=>{{const b=document.querySelector('{rows}');return b.scrollHeight-b.clientHeight-b.scrollTop}})()"
    page.click("#folders + .rostrum-select")
    page.wait_for_selector(LIST, timeout=5000)
    page.wait_for_timeout(600)
    camera = page.evaluate(goal)
    # over the search of the list the wheel moves its rows
    x, y, w, h = page.evaluate(BOX, ".rostrum-select-list:not([hidden]) .rostrum-select-search")
    page.mouse.move(x + w / 2, y + h / 2)
    page.mouse.wheel(0, 200)
    page.wait_for_timeout(400)
    assert page.evaluate(f"document.querySelector('{rows}').scrollTop") > 100
    # the rows came to their end, the next turn of the wheel after a pause does not move the camera
    x, y, w, h = page.evaluate(BOX, rows)
    page.mouse.move(x + w / 2, y + h / 2)
    page.mouse.wheel(0, 9000)
    page.wait_for_timeout(900)
    assert page.evaluate(left) < 2
    for _ in range(3):
        page.mouse.wheel(0, 240)
        page.wait_for_timeout(450)
    assert page.evaluate(goal) == camera, "the page under an open list stays where it is"
    assert page.evaluate(left) < 2
    page.keyboard.press("Escape")
    page.wait_for_timeout(500)
    # a list with nowhere to go does not give the wheel to the camera either
    page.click("#few + .rostrum-select")
    page.wait_for_selector(LIST, timeout=5000)
    page.wait_for_timeout(600)
    camera = page.evaluate(goal)
    x, y, w, h = page.evaluate(BOX, rows)
    page.mouse.move(x + w / 2, y + h / 2)
    for delta in (240, -240):
        page.mouse.wheel(0, delta)
        page.wait_for_timeout(450)
    assert page.evaluate(goal) == camera
    # outside the list the wheel moves the camera as before
    page.keyboard.press("Escape")
    page.wait_for_timeout(500)
    page.mouse.move(700, 700)
    page.mouse.wheel(0, 240)
    page.wait_for_function(f"(g=>g[1]!=={camera[1]})({goal})", timeout=2000)
    assert page.errors == []


POPUPS_PAGE ="""async()=>{const at=name=>new URL('../'+name,location.href).href;
  const {dressSelect}=await import(at('controls/controls.js'));window.menu=await import(at('controls/menu.js'));
  document.querySelector('#first').insertAdjacentHTML('beforeend','<p><select id="pick" aria-label="Kind"><option value="">all kinds</option><option value="a">alpha</option></select>'+
    '<button type="button" id="opener">more</button></p>');
  document.body.insertAdjacentHTML('beforeend','<button type="button" id="low" style="position:fixed;left:300px;bottom:6px">low</button>');
  dressSelect(document.getElementById('pick'));
  window.openAt=id=>menu.openMenu(document.getElementById(id),{head:'Do',items:[{id:'one',label:'one'},{id:'two',label:'two'},{id:'three',label:'three'}],choose:id=>{window.chosen=id;}});
  rostrum.settleSoon();}"""
MENU_STATE = """()=>{const box=document.querySelector('.rostrum-menu:not([data-rostrum-closing])');return box?{rows:box.querySelectorAll('button').length,focus:document.activeElement.textContent,
  above:box.getBoundingClientRect().bottom<=document.getElementById('low').getBoundingClientRect().top+0.5,expanded:document.querySelectorAll('[aria-expanded="true"]').length}:null}"""


@pytest.mark.heavy
def test_one_list_of_the_engine_is_open_at_a_time_and_each_closes_its_own_way(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate(POPUPS_PAGE)
    page.wait_for_timeout(500)
    page.evaluate("openAt('opener')")
    opened = page.evaluate(MENU_STATE)
    assert (opened["rows"], opened["focus"], opened["expanded"]) == (3, "one", 1), opened
    # the arrows walk the rows of a menu round, Escape closes it and gives the focus back to its button
    page.keyboard.press("ArrowUp")
    assert page.evaluate("document.activeElement.textContent") == "three"
    page.keyboard.press("Escape")
    # a closed menu still folds its rows but takes no press and no focus, then it leaves the page
    assert page.evaluate(MENU_STATE) is None
    assert page.evaluate("[document.activeElement.id,document.getElementById('opener').getAttribute('aria-expanded'),document.getElementById('opener').hasAttribute('data-rostrum-open')]") == ["opener", "false", False]
    page.wait_for_function("!document.querySelector('.rostrum-menu')", timeout=2000)
    # a menu at the bottom of the frame opens upwards
    page.evaluate("openAt('low')")
    assert page.evaluate(MENU_STATE)["above"] is True
    assert page.evaluate("document.getElementById('low').dataset.rostrumOpen") == "above"
    # a select opened from its plate takes the place of the open menu, only one list is open
    x, y, w, h = page.evaluate(BOX, PLATE)
    page.mouse.click(x + w / 2, y + h / 2)
    page.wait_for_selector(LIST, timeout=5000)
    assert page.evaluate(MENU_STATE) is None
    assert page.evaluate("document.querySelectorAll('[aria-expanded=\"true\"]').length") == 1
    # a move of the camera leaves the select open at its plate and closes a menu
    page.evaluate("document.dispatchEvent(new Event('scroll',{bubbles:true}))")
    assert page.evaluate("!!document.querySelector('.rostrum-select-list:not([hidden])')") is True
    page.keyboard.press("Escape")
    page.evaluate("openAt('opener')")
    page.evaluate("document.dispatchEvent(new Event('scroll',{bubbles:true}))")
    assert page.evaluate(MENU_STATE) is None
    # a choice closes the menu and is told once
    page.evaluate("openAt('opener')")
    page.click(".rostrum-menu button[data-id='two']")
    assert page.evaluate("[window.chosen,!!document.querySelector('.rostrum-menu:not([data-rostrum-closing])')]") == ["two", False]
    assert page.errors == []


UNFOLD_PAGE = """async()=>{const at=name=>new URL('../'+name,location.href).href;
  const {shareColumns,shareRows}=await import(at('charts/shares.js')),{unfold,unfolded}=await import(at('controls/unfold.js'));
  const shares=[{name:'a',share:.7},{name:'b',share:.2},{name:'c',share:.1}];
  document.querySelector('#first').insertAdjacentHTML('beforeend','<table id="rows" style="width:100%"><tbody><tr id="r1" tabindex="0"><td><span data-rostrum-part="id">17</span></td><td>'+shareColumns(shares)+'</td></tr><tr id="r2"><td>x</td><td>y</td></tr></tbody></table>');
  window.unfolded=unfolded;
  window.openCard=()=>{const card=document.createElement('div');card.id='card';
    card.innerHTML='<b data-rostrum-part="id" style="display:block;font-size:2rem">17</b>'+shareRows(shares)+'<p id="more">more</p>';
    window.handle=unfold(document.getElementById('r1'),card,{onClose:()=>{window.closedCalls=(window.closedCalls||0)+1;}});
    return window.handle===unfold(document.getElementById('r1'),card);};
  rostrum.settleSoon();}"""
PART_BOX = "(sel)=>{const r=document.querySelector(sel).getBoundingClientRect();return [r.left,r.top,r.width,r.height]}"
HOLD_AT = "(t)=>document.getAnimations().filter(a=>a.effect&&a.effect.target&&a.effect.target.closest('#rows')).map(a=>{a.pause();a.currentTime=t;}).length"


DIALOG_STATE = """()=>{const box=document.querySelector('dialog.rostrum-dialog');if(!box)return null;const r=box.getBoundingClientRect(),buttons=[...box.querySelectorAll('button')];
  return {modal:box.matches(':modal'),centre:[Math.round(r.left+r.width/2-innerWidth/2),Math.round(r.top+r.height/2-innerHeight/2)],wide:Math.round(r.width),
    head:(box.querySelector('.rostrum-dialog-head')||{}).textContent,text:box.querySelector('.rostrum-dialog-text').textContent,
    buttons:buttons.map(b=>[b.textContent,b.dataset.rostrumLook,b.dataset.rostrumTone||'']),focus:document.activeElement.textContent,
    named:box.getAttribute('aria-describedby')===box.querySelector('.rostrum-dialog-text').id,tone:box.dataset.rostrumTone||''}}"""


@pytest.mark.heavy
def test_a_question_stands_in_the_middle_of_the_frame_and_resolves_to_the_answer(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate(POPUPS_PAGE)
    page.wait_for_timeout(500)
    page.evaluate("""async()=>{window.dialogs=await import(new URL('../controls/dialog.js',location.href).href);window.answers=[];
      window.ask=()=>{dialogs.askDialog({tone:'danger',yes:'Remove',no:'Keep',text:'Remove the report of the last quarter together with every file built for it?'}).then(a=>answers.push(a));};}""")
    gone = "!document.querySelector('dialog.rostrum-dialog')"
    goal = "[rostrum.camera.goalX,rostrum.camera.goalY]"
    # a menu open on the table closes when the question stands up
    page.evaluate("openAt('opener')")
    page.evaluate("document.getElementById('opener').focus();ask()")
    # the dialog rises into its place
    page.wait_for_function("document.querySelector('dialog.rostrum-dialog').getAnimations().length===0", timeout=2000)
    state = page.evaluate(DIALOG_STATE)
    assert state["modal"] and state["named"] and state["head"] is None and state["tone"] == "danger", state
    assert abs(state["centre"][0]) <= 1 and abs(state["centre"][1]) <= 1 and state["wide"] == 540, state
    # the button that leaves has the focus, so a stray Enter never acts; the one that acts is the red key
    assert state["buttons"] == [["Keep", "marks", ""], ["Remove", "key", "danger"]] and state["focus"] == "Keep", state
    assert page.evaluate(MENU_STATE) is None
    assert page.evaluate("answers") == []
    # the wheel over the dialog and over the dimmed table moves nothing under it
    camera = page.evaluate(goal)
    for x, y in ((720, 450), (80, 80)):
        page.mouse.move(x, y)
        page.mouse.wheel(0, 360)
        page.wait_for_timeout(350)
    assert page.evaluate(goal) == camera
    x, y, w, h = page.evaluate(BOX, "dialog.rostrum-dialog button[data-id='yes']")
    page.mouse.click(x + w / 2, y + h / 2)
    page.wait_for_function("answers.length===1", timeout=2000)
    assert page.evaluate(gone)
    page.evaluate("ask()")
    x, y, w, h = page.evaluate(BOX, "dialog.rostrum-dialog button[data-id='no']")
    page.mouse.click(x + w / 2, y + h / 2)
    page.wait_for_function("answers.length===2", timeout=2000)
    # Escape and a press on the table around the dialog leave the question without the act
    page.evaluate("ask()")
    page.keyboard.press("Escape")
    page.wait_for_function("answers.length===3", timeout=2000)
    page.evaluate("ask()")
    page.mouse.click(60, 60)
    page.wait_for_function("answers.length===4", timeout=2000)
    # Enter goes to the button that has the focus, the one that leaves
    page.evaluate("ask()")
    page.keyboard.press("Enter")
    page.wait_for_function("answers.length===5", timeout=2000)
    # a press inside the dialog beside its words keeps it open
    page.evaluate("ask()")
    page.wait_for_function("document.querySelector('dialog.rostrum-dialog').getAnimations().length===0", timeout=2000)
    x, y, w, h = page.evaluate(BOX, "dialog.rostrum-dialog")
    page.mouse.click(x + 8, y + 8)
    page.wait_for_timeout(200)
    assert page.evaluate(DIALOG_STATE) is not None and page.evaluate("answers.length") == 5
    page.keyboard.press("Escape")
    page.wait_for_function("answers.length===6", timeout=2000)
    assert page.evaluate("answers") == [True, False, False, False, False, False]
    assert page.evaluate(gone)
    # a message has a title in the tone and one button, it resolves when closed and returns the focus
    page.evaluate("""()=>{window.told=0;document.getElementById('opener').focus();
      dialogs.tellDialog({title:'Error',tone:'danger',close:'Close',text:'the report was not removed\\nits folder is in use'}).then(()=>{told+=1;});}""")
    state = page.evaluate(DIALOG_STATE)
    assert state["head"] == "Error" and state["buttons"] == [["Close", "key", ""]] and state["focus"] == "Close", state
    assert state["text"] == "the report was not removed\nits folder is in use"
    assert page.evaluate("(()=>{const probe=document.createElement('i');probe.style.color='var(--rostrum-wrong)';document.querySelector('dialog.rostrum-dialog').append(probe);"
                         "const wrong=getComputedStyle(probe).color;probe.remove();return getComputedStyle(document.querySelector('.rostrum-dialog-head')).color===wrong})()")
    page.keyboard.press("Enter")
    page.wait_for_function("told===1", timeout=2000)
    assert page.evaluate("document.activeElement.id") == "opener"
    assert page.errors == []


@pytest.mark.heavy
def test_a_row_gives_place_to_its_card_and_what_both_hold_flies_between_them(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate(UNFOLD_PAGE)
    page.wait_for_timeout(600)
    # the small form: a column per share, taller and bluer with the share, the figures in its title
    columns = page.evaluate("""()=>{const box=document.querySelector('#r1 .rostrum-share-columns');
      return {title:box.getAttribute('title'),tall:[...box.children].map(i=>Math.round(i.getBoundingClientRect().height)),colours:new Set([...box.children].map(i=>getComputedStyle(i).backgroundColor)).size};}""")
    assert columns["title"] == "a 0.700\nb 0.200\nc 0.100"
    assert columns["tall"][0] > columns["tall"][1] > columns["tall"][2] >= 1 and columns["colours"] == 3
    word, column = page.evaluate(PART_BOX, '#r1 [data-rostrum-part="id"]'), page.evaluate(PART_BOX, '#r1 [data-rostrum-part="share:a"]')
    row, under = page.evaluate(PART_BOX, "#r1"), page.evaluate(PART_BOX, "#r2")
    assert page.evaluate("openCard()") is True, "the same handle while the card is open"
    assert page.evaluate("[document.getElementById('r1').hidden,document.querySelector('#rows .rostrum-unfold').previousElementSibling.id,document.querySelector('#rows .rostrum-unfold td').colSpan,unfolded(document.getElementById('r1'))===handle]") == [True, "r1", 2, True]
    # at the first frame everything stands where the row had it: the room ends where the row ended, the row below has not moved,
    # the word and the mark lie in their old places. Nothing is laid out on the way: only transforms and opacity move
    assert page.evaluate(HOLD_AT, 0) >= 4
    page.wait_for_timeout(100)
    room, below = page.evaluate(PART_BOX, ".rostrum-unfold-room"), page.evaluate(PART_BOX, "#r2")
    assert abs(room[1] + room[3] - row[1] - row[3]) < 1.5 and abs(below[1] - under[1]) < 1.5, (room, row, below, under)
    assert page.evaluate("""[...new Set(document.getAnimations().filter(a=>a.effect.target.closest('#rows')).flatMap(a=>a.effect.getKeyframes().flatMap(k=>Object.keys(k))))]
      .filter(k=>!['offset','easing','composite','computedOffset','transform','transformOrigin','translate','opacity'].includes(k))""") == []
    flown_word, flown_mark = page.evaluate(PART_BOX, '#card [data-rostrum-part="id"]'), page.evaluate(PART_BOX, '#card [data-rostrum-part="share:a"]')
    assert abs(flown_word[0] - word[0]) < 1.5 and abs(flown_word[1] + flown_word[3] / 2 - word[1] - word[3] / 2) < 1.5, (flown_word, word)
    assert all(abs(a - b) < 1.5 for a, b in zip(flown_mark, column)), (flown_mark, column)
    assert float(page.evaluate("getComputedStyle(document.getElementById('more')).opacity")) == 0
    # let go, the card stands whole: the mark is a bar now, the largest share is marked, nothing is cut or moving
    page.evaluate("document.getAnimations().forEach(a=>a.finish())")
    page.wait_for_function("!document.querySelector('.rostrum-unfolding')", timeout=5000)
    bar, opened = page.evaluate(PART_BOX, '#card [data-rostrum-part="share:a"]'), page.evaluate(PART_BOX, ".rostrum-unfold-room")
    assert bar[2] > bar[3] * 3 and opened[3] > row[3] * 2, (bar, opened, row)
    assert page.evaluate("[document.querySelector('#card [data-lead]').textContent,document.activeElement.id,getComputedStyle(document.getElementById('more')).opacity]") == ["a", "card", "1"]
    # Escape inside the card takes it all back and the row has the focus again
    page.keyboard.press("Escape")
    assert page.evaluate(HOLD_AT, 299) >= 4
    page.wait_for_timeout(100)
    back = page.evaluate(PART_BOX, '#card [data-rostrum-part="share:a"]')
    assert all(abs(a - b) < 2 for a, b in zip(back, column)), (back, column)
    page.evaluate("document.getAnimations().forEach(a=>a.finish())")
    page.wait_for_function("!document.querySelector('.rostrum-unfold')", timeout=5000)
    assert page.evaluate("[document.getElementById('r1').hidden,window.closedCalls,document.activeElement.id,unfolded(document.getElementById('r1'))===undefined]") == [False, 1, "r1", True]
    assert page.errors == []


@pytest.mark.heavy
def test_the_camera_goes_the_least_way_to_what_asks_for_the_nearest_view(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate("document.querySelector('#first').insertAdjacentHTML('beforeend','<div style=\"height:1400px\"></div><div id=\"low\" style=\"height:40px\">low</div>');rostrum.settleSoon()")
    page.wait_for_timeout(800)
    before = page.evaluate(PART_BOX, "#low")
    limit = page.evaluate("innerHeight-rostrum.options.bottom")
    assert before[1] + before[3] > limit, "the mark lies below the frame"
    page.evaluate("document.getElementById('low').scrollIntoView({block:'nearest'})")
    page.wait_for_function("Math.abs(document.getElementById('low').getBoundingClientRect().bottom-(innerHeight-rostrum.options.bottom))<2", timeout=10000)
    page.wait_for_timeout(500)
    after = page.evaluate(PART_BOX, "#low")
    # it ends at the lower edge of the frame and has not moved sideways
    assert abs(after[1] + after[3] - limit) < 2 and abs(after[0] - before[0]) < 1.5, (before, after, limit)
    # what is in the frame already moves nothing
    page.evaluate("document.getElementById('low').scrollIntoView({block:'nearest'})")
    page.wait_for_timeout(600)
    assert all(abs(a - b) < 1.5 for a, b in zip(page.evaluate(PART_BOX, "#low"), after))
    assert page.errors == []


@pytest.mark.heavy
def test_a_tip_leaves_with_what_it_stood_on(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate("document.querySelector('#first h3').title='about the first'")
    x, y, w, h = page.evaluate(BOX, "#first h3")
    page.mouse.move(x + 20, y + h / 2 - 30)
    page.mouse.move(x + 20, y + h / 2, steps=3)
    page.wait_for_function("document.getElementById('rostrumPointTip').style.display==='block'", timeout=5000)
    # the pointer does not move, what it stands on is hidden by the page
    page.evaluate("document.querySelector('#first h3').hidden=true")
    page.wait_for_function("document.getElementById('rostrumPointTip').style.display==='none'", timeout=5000)
    assert page.errors == []


@pytest.mark.heavy
def test_the_original_of_a_picture_stands_over_the_table_and_a_ground_lies_where_the_page_says(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate("""async()=>{const at=name=>new URL('../'+name,location.href).href;
      const {PictureView,enlargeButton}=await import(at('pictures/enlarge.js')),{addGround}=await import(at('frame/ground.js'));
      const dot='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="80"><rect width="40" height="80" fill="teal"/></svg>');
      window.steps=[];window.closedCalls=0;
      window.viewer=new PictureView({step:d=>window.steps.push(d),closed:()=>{window.closedCalls++;}});
      window.showIt=()=>viewer.show({src:dot,name:'one.jpg',note:'<b>first</b> second'});
      document.querySelector('#first').insertAdjacentHTML('beforeend','<figure class="rostrum-picture" id="pic" style="width:60px"><img src="'+dot+'" alt="">'+enlargeButton('Show the original')+'</figure>');
      window.ground=addGround({edge:'top',size:60},document.querySelector('main'));window.plain=addGround();}""")
    assert page.evaluate("[viewer.open,viewer.el.hidden,document.querySelector('#pic .rostrum-picture-enlarge').getAttribute('aria-label')]") == [False, True, "Show the original"]
    page.evaluate("showIt()")
    page.wait_for_function("document.querySelector('.rostrum-gallery-view img').naturalWidth>0&&document.querySelector('.rostrum-gallery-view img').style.width!==''", timeout=5000)
    shown = page.evaluate("""()=>{const v=viewer.el,i=v.querySelector('img').getBoundingClientRect();
      return [viewer.open,v.hidden,v.querySelector('.rostrum-gallery-name').textContent,v.querySelector('.rostrum-gallery-note').innerHTML,i.height>innerHeight/2,i.bottom<=innerHeight];}""")
    assert shown == [True, False, "one.jpg", "<b>first</b> second", True, True], shown
    # the arrows ask for the neighbour and move nothing else, Escape closes and says so once
    page.keyboard.press("ArrowRight")
    page.keyboard.press("ArrowLeft")
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    assert page.evaluate("[window.steps,viewer.open,viewer.el.hidden,window.closedCalls]") == [[1, -1], False, True, 1]
    # a ground lies in the layer the page names, the default one in the body, each with its own parameters
    assert page.evaluate("""[ground.parentElement.tagName,ground.dataset.edge,Math.round(ground.getBoundingClientRect().height),Math.round(ground.getBoundingClientRect().top),
      plain.parentElement.tagName,plain.dataset.edge,Math.round(innerHeight-plain.getBoundingClientRect().bottom)]""") == ["MAIN", "top", 60, 0, "BODY", "bottom", 0]
    page.evaluate("viewer.stop()")
    assert page.evaluate("document.querySelectorAll('.rostrum-gallery-view').length") == 0
    assert page.errors == []


MANY_PAGE = """async()=>{const {dressSelect}=await import(new URL('../controls/controls.js',location.href).href);
  document.querySelector('#first').insertAdjacentHTML('beforeend','<p><select id="many" multiple data-rostrum-all="every kind" aria-label="Kinds">'+
    '<option value="a" data-note="61%" selected>alpha</option><option value="b" data-note="30%" selected>beta</option><option value="c" data-note="9%" selected>gamma</option></select></p>');
  const select=document.getElementById('many');window.changes=[];select.addEventListener('change',()=>window.changes.push([...select.selectedOptions].map(o=>o.value).join()));
  dressSelect(select,{words:{of:'out of',pickNone:'none'}});rostrum.settleSoon();}"""
MANY = "#many + .rostrum-select"
MANY_STATE = """()=>{const list=document.querySelector('.rostrum-select-list:not([hidden])');
  return {says:document.querySelector('#many + .rostrum-select .rostrum-select-value > span').textContent,
    rows:list?[...list.querySelectorAll('.rostrum-select-rows button')].map(b=>[b.querySelector('.rostrum-select-label').textContent,b.querySelector('.rostrum-select-note').textContent,b.getAttribute('aria-selected')]):null,
    count:list?list.querySelector('.rostrum-select-bulk span').textContent:null,changes:window.changes};}"""


@pytest.mark.heavy
def test_a_select_of_many_picks_with_marks_a_search_and_the_buttons_and_says_it_once_on_closing(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate(MANY_PAGE)
    page.wait_for_timeout(600)
    # all picked is every kind, as none picked is
    assert page.evaluate(MANY_STATE)["says"] == "every kind"
    x, y, w, h = page.evaluate(BOX, MANY)
    page.mouse.click(x + w / 2, y + h / 2)
    page.wait_for_selector(LIST, timeout=5000)
    opened = page.evaluate(MANY_STATE)
    # every choice is in the menu with its mark and its note, the count says how many are picked
    assert opened["rows"] == [["alpha", "61%", "true"], ["beta", "30%", "true"], ["gamma", "9%", "true"]] and opened["count"] == "3 out of 3"
    assert page.evaluate("document.activeElement.className") == "rostrum-select-search"
    page.click(".rostrum-select-list:not([hidden]) button[data-bulk='none']")
    page.click(".rostrum-select-list:not([hidden]) .rostrum-select-rows button[data-at='1']")
    picked = page.evaluate(MANY_STATE)
    # nothing is told while the menu is open, the plate says the one picked
    assert (picked["says"], picked["count"], picked["changes"]) == ("beta", "1 out of 3", [])
    page.keyboard.type("gam")
    assert [row[0] for row in page.evaluate(MANY_STATE)["rows"]] == ["gamma"]
    page.keyboard.press("Enter")
    page.keyboard.press("Escape")
    assert [row[0] for row in page.evaluate(MANY_STATE)["rows"]] == ["alpha", "beta", "gamma"], "Escape in the search clears it first"
    page.click(".rostrum-select-list:not([hidden]) button[data-bulk='invert']")
    assert page.evaluate(MANY_STATE)["says"] == "alpha"
    # a press outside closes the menu and the page hears the choice once
    page.mouse.click(5, 5)
    page.wait_for_function("!document.querySelector('.rostrum-select-list')", timeout=5000)
    assert page.evaluate(MANY_STATE)["changes"] == ["a"]
    # the page changes the choice from its code and says so with input
    page.evaluate("[...document.getElementById('many').options].forEach(o=>{o.selected=o.value!=='a'});document.getElementById('many').dispatchEvent(new Event('input'))")
    assert page.evaluate(MANY_STATE)["says"] == "2 out of 3"
    assert page.errors == []


JOIN_PAGE = """async()=>{const {dressSelect}=await import(new URL('../controls/controls.js',location.href).href);
  document.querySelector('#first').insertAdjacentHTML('beforeend','<p><select id="tags" multiple aria-label="Tags" data-rostrum-join="or" data-rostrum-all="every tag">'+
    ['red','green','blue'].map(n=>`<option value="${n}"${n==='blue'?'':' selected'}>${n}</option>`).join('')+'</select> <select id="plain" multiple aria-label="Plain">'+
    '<option selected>one</option><option selected>two</option><option>three</option></select></p>');
  const select=document.getElementById('tags');window.changes=[];
  select.addEventListener('change',()=>window.changes.push(select.dataset.rostrumJoin+':'+[...select.selectedOptions].map(o=>o.value).join()));
  dressSelect(select,{live:true,words:{join:'match',or:'any',and:'every'}});dressSelect(document.getElementById('plain'));rostrum.settleSoon();}"""
TAGS = "#tags + .rostrum-select"
TAGS_STATE = """()=>{const list=document.querySelector('.rostrum-select-list:not([hidden])'),join=list&&list.querySelector('.rostrum-select-join');
  return {says:document.querySelector('#tags + .rostrum-select .rostrum-select-value > span').textContent,mode:document.getElementById('tags').dataset.rostrumJoin,
    shown:join?!join.hidden:null,on:join?[...join.querySelectorAll('button')].filter(b=>b.getAttribute('aria-checked')==='true').map(b=>b.textContent):null,changes:window.changes};}"""


@pytest.mark.heavy
def test_a_select_of_many_with_a_join_switches_between_any_and_every_and_tells_the_page(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate(JOIN_PAGE)
    page.wait_for_timeout(600)
    # several picked say how they combine, a select without the attribute says only the count
    assert page.evaluate(TAGS_STATE)["says"] == "2 of 3 · any"
    assert page.evaluate("document.querySelector('#plain + .rostrum-select .rostrum-select-value > span').textContent") == "2 of 3"
    x, y, w, h = page.evaluate(BOX, TAGS)
    page.mouse.click(x + w / 2, y + h / 2)
    page.wait_for_selector(LIST, timeout=5000)
    opened = page.evaluate(TAGS_STATE)
    assert (opened["shown"], opened["on"], opened["changes"]) == (True, ["any"], [])
    page.click(".rostrum-select-list:not([hidden]) button[data-join='and']")
    turned = page.evaluate(TAGS_STATE)
    # the select keeps the mode and the page hears it at once
    assert (turned["mode"], turned["on"], turned["says"], turned["changes"]) == ("and", ["every"], "2 of 3 · every", ["and:red,green"])
    # the mode in force pressed again tells nothing
    page.click(".rostrum-select-list:not([hidden]) button[data-join='and']")
    assert page.evaluate(TAGS_STATE)["changes"] == ["and:red,green"]
    page.click(".rostrum-select-list:not([hidden]) .rostrum-select-rows button[data-at='2']")
    assert page.evaluate(TAGS_STATE)["says"] == "every tag · every"
    page.click(".rostrum-select-list:not([hidden]) button[data-bulk='none']")
    page.click(".rostrum-select-list:not([hidden]) .rostrum-select-rows button[data-at='0']")
    # one picked has nothing to combine with
    assert page.evaluate(TAGS_STATE)["says"] == "red"
    page.keyboard.press("Escape")
    page.wait_for_function("!document.querySelector('.rostrum-select-list:not([hidden])')", timeout=5000)
    # the page turns the mode from its code and the plate follows
    page.evaluate("document.getElementById('tags').options[1].selected=true;document.getElementById('tags').dataset.rostrumJoin='or'")
    page.wait_for_function("document.querySelector('#tags + .rostrum-select .rostrum-select-value > span').textContent==='2 of 3 · any'", timeout=5000)
    # the menu of a select without the attribute has no switch
    x, y, w, h = page.evaluate(BOX, "#plain + .rostrum-select")
    page.mouse.click(x + w / 2, y + h / 2)
    page.wait_for_selector(LIST, timeout=5000)
    assert page.evaluate("document.querySelector('.rostrum-select-list:not([hidden]) .rostrum-select-join').hidden") is True
    assert page.errors == []


LIVE_PAGE = """async()=>{const {dressSelect}=await import(new URL('../controls/controls.js',location.href).href);
  document.querySelector('#first').insertAdjacentHTML('beforeend','<p><select id="kinds" multiple aria-label="Kinds" data-rostrum-all="every kind" data-rostrum-none="no kind">'+
    ['oak','ash','elm','yew'].map(n=>`<option value="${n}" selected>${n}</option>`).join('')+'</select></p>');
  const select=document.getElementById('kinds');window.changes=[];select.addEventListener('change',()=>window.changes.push([...select.selectedOptions].map(o=>o.value).join()));
  window.handle=dressSelect(select,{live:true,bulk:[{label:'trees with e',title:'only those',replace:true,values:()=>['elm','yew']}],
    says:picked=>picked.length===2&&picked.includes('oak')?'oak and one more':null});rostrum.settleSoon();}"""
KINDS = "#kinds + .rostrum-select"
KINDS_SAY = "document.querySelector('#kinds + .rostrum-select .rostrum-select-value > span').textContent"


@pytest.mark.heavy
def test_a_select_of_many_tells_each_pick_when_live_and_its_buttons_act_on_what_the_search_shows(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate(LIVE_PAGE)
    page.wait_for_timeout(500)
    assert page.evaluate(KINDS_SAY) == "every kind"
    page.click(KINDS)
    page.wait_for_selector(LIST, timeout=5000)
    # under a search the buttons touch only the choices it shows, and live tells the page at once
    page.keyboard.type("e")
    page.click(".rostrum-select-list:not([hidden]) button[data-bulk='none']")
    assert page.evaluate("window.changes") == ["oak,ash"]
    assert page.evaluate(KINDS_SAY) == "oak and one more", "the page says what the plate says"
    # Escape in the search clears it, the buttons then act on every choice
    page.focus(".rostrum-select-list:not([hidden]) .rostrum-select-search")
    page.keyboard.press("Escape")
    page.click(".rostrum-select-list:not([hidden]) button[data-bulk='none']")
    # with nothing picked the plate says the word for none
    assert (page.evaluate("window.changes.at(-1)"), page.evaluate(KINDS_SAY)) == ("", "no kind")
    # a button of the page makes its values the whole choice
    page.click(".rostrum-select-list:not([hidden]) button[data-bulk='more:0']")
    assert (page.evaluate("window.changes.at(-1)"), page.evaluate(KINDS_SAY)) == ("elm,yew", "2 of 4")
    # its title is said by the tip of the table, which takes it into data-tip once the pointer has been there
    assert page.evaluate("(b=>b.title||b.dataset.tip)(document.querySelector('.rostrum-select-list:not([hidden]) button[data-bulk=\"more:0\"]'))") == "only those"
    # the handle opens, closes and takes the plate and the menu away with the select
    page.evaluate("handle.close()")
    page.wait_for_function("!document.querySelector('.rostrum-select-list:not([hidden])')", timeout=3000)
    page.evaluate("handle.open()")
    assert page.evaluate("!!document.querySelector('.rostrum-select-list:not([hidden])')") is True
    page.evaluate("handle.remove();document.getElementById('kinds').remove()")
    assert page.evaluate("[document.querySelectorAll('.rostrum-select-list').length,!!document.querySelector('#first .rostrum-select')]") == [0, False]
    assert page.errors == []


SWITCH_UNFOLD = """async()=>{const at=name=>new URL('../'+name,location.href).href;
  const {unfold}=await import(at('controls/unfold.js'));
  document.querySelector('#first').insertAdjacentHTML('beforeend','<table id="rows" style="width:100%"><tbody>'+[1,2,3,4,5,6].map(n=>`<tr id="r${n}"><td>row ${n}</td></tr>`).join('')+'</tbody></table>');
  window.cards={};
  window.openRow=n=>{const card=document.createElement('div');card.innerHTML=`<p style="margin:0;height:${100+n*20}px">card ${n}</p>`;window.cards[n]=unfold(document.getElementById('r'+n),card);};
  // how far above its place a row stands and by what animations
  window.liftOf=(n,card)=>{const row=document.getElementById('r'+n),el=card?row.nextElementSibling:row,moved=getComputedStyle(el).translate;
    return {up:-parseFloat(moved.split(' ')[1]||0),animations:el.getAnimations().filter(a=>'translate' in a.effect.getKeyframes()[0]).map(a=>[a.effect.composite,a.effect.getKeyframes().length])};};
  window.adding=()=>document.getAnimations().filter(a=>a.effect.target&&a.effect.target.closest('#rows')&&a.effect.composite!=='replace').length;
  // the share of the way the curve of a card has made, read from the browser and not from the module
  window.easedAt=(t,ms)=>{const probe=document.body.animate([{opacity:1},{opacity:1}],{duration:ms,easing:'cubic-bezier(.2,.8,.2,1)'});
    probe.pause();probe.currentTime=Math.min(t,ms-0.001);const share=probe.effect.getComputedTiming().progress;probe.cancel();return share;};
  // the motion is begun and held at its first frame in one call: between two calls a busy machine lets a card finish
  window.heldFrom=async begin=>{begin();await null;
    return document.getAnimations().filter(a=>a.effect&&a.effect.target&&a.effect.target.closest('#rows')).map(a=>{a.pause();a.currentTime=0;}).length;};
  rostrum.settleSoon();}"""


@pytest.mark.heavy
def test_rows_under_a_card_and_under_two_cards_at_once_move_by_one_animation_each_that_holds_the_sum(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate(SWITCH_UNFOLD)
    page.wait_for_timeout(500)
    tall = page.evaluate("[1,3].map(n=>document.getElementById('r'+n).offsetHeight)")
    assert page.evaluate("heldFrom(()=>openRow(1))") >= 7
    # a row under one card: a single animation that replaces, the compositor takes no animation that adds to another
    assert page.evaluate("[2,3,4,5,6].map(n=>liftOf(n).animations)") == [[["replace", 2]]] * 5 and page.evaluate("adding()") == 0
    way_a = page.evaluate("document.querySelector('#rows .rostrum-unfold').offsetHeight") - tall[0]
    assert way_a > 80
    assert abs(page.evaluate("liftOf(4).up") - way_a) < 1.5
    page.evaluate("document.getAnimations().forEach(a=>a.finish())")
    page.wait_for_function("!document.querySelector('.rostrum-unfolding')", timeout=5000)
    assert page.evaluate("[2,3,4,5,6].map(n=>[liftOf(n).up,liftOf(n).animations.length])") == [[0, 0]] * 5
    # the first card closes and the third row opens in the same press: the rows under both have two moves of different lengths
    page.evaluate("heldFrom(()=>{void cards[1].close();openRow(3);})")
    way_b = page.evaluate("document.getElementById('r3').nextElementSibling.offsetHeight") - tall[1]
    assert way_b > 120
    lifts = page.evaluate("[2,4,5,6].map(n=>liftOf(n).animations)")
    assert lifts[0] == [["replace", 2]] and page.evaluate("adding()") == 0, lifts
    assert all(len(row) == 1 and row[0][0] == "replace" and row[0][1] > 20 for row in lifts[1:]), lifts
    for t in (0, 60, 150, 299, 380, 459):
        page.evaluate(HOLD_AT, t)
        closing, opening = page.evaluate("([t])=>[easedAt(t,300),easedAt(t,460)]", [t])
        closed = way_a * (closing if t < 300 else 1)
        # under the closing card alone the row goes up by what the card has closed, under both it also comes down as the other opens
        assert abs(page.evaluate("liftOf(2).up") - closed) < 1.5, (t, closed)
        # the card that opens stands in the place of a row the closing card moves: it rises with the rows around it, its hidden row moves nowhere
        assert abs(page.evaluate("liftOf(3,true).up") - closed) < 1.5, (t, closed)
        assert page.evaluate("liftOf(3).animations") == []
        for n in (4, 5, 6):
            assert abs(page.evaluate("liftOf(%d).up" % n) - (closed + way_b * (1 - opening))) < 1.5, (t, n, closed, way_b, opening)
    page.evaluate("document.getAnimations().forEach(a=>a.finish())")
    page.wait_for_function("!document.querySelector('.rostrum-unfolding')&&document.querySelectorAll('#rows .rostrum-unfold').length===1", timeout=5000)
    # the closed card is gone with its moves, nothing is left on the rows
    assert page.evaluate("[2,4,5,6].map(n=>[liftOf(n).up,liftOf(n).animations.length])") == [[0, 0]] * 4
    assert page.evaluate("[document.getElementById('r1').hidden,document.getElementById('r3').hidden]") == [False, True]
    assert page.evaluate("[liftOf(3,true).up,liftOf(3,true).animations.length]") == [0, 0]
    assert page.errors == []


@pytest.mark.heavy
def test_a_row_that_comes_back_while_a_card_above_it_closes_goes_on_from_where_its_card_was(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate(SWITCH_UNFOLD)
    page.wait_for_timeout(500)
    tall = page.evaluate("document.getElementById('r1').offsetHeight")
    for n in (1, 3):
        page.evaluate("heldFrom(()=>openRow(%d))" % n)
        page.evaluate("document.getAnimations().forEach(a=>a.finish())")
        page.wait_for_function("!document.querySelector('.rostrum-unfolding')", timeout=5000)
    way_a = page.evaluate("document.getElementById('r1').nextElementSibling.offsetHeight") - tall
    # both cards close in one press and the lower one is gone first: its row is back in the page under a card that still closes
    page.evaluate("heldFrom(()=>{void cards[3].close();void cards[1].close();})")
    assert abs(page.evaluate("liftOf(3,true).up")) < 1.5
    page.evaluate("(()=>{const card=document.getElementById('r3').nextElementSibling;document.getAnimations().filter(a=>a.effect&&card.contains(a.effect.target)).forEach(a=>a.finish());})()")
    page.wait_for_function("!document.getElementById('r3').hidden&&document.querySelectorAll('#rows .rostrum-unfold').length===1", timeout=5000)
    for t in (60, 150, 299):
        page.evaluate(HOLD_AT, t)
        closed = way_a * page.evaluate("([t])=>easedAt(t,300)", [t])
        # the row has the move of the card above it, one animation that replaces, and stands with the rows around it
        assert page.evaluate("liftOf(3).animations") == [["replace", 2]], t
        for n in (2, 3, 4):
            assert abs(page.evaluate("liftOf(%d).up" % n) - closed) < 1.5, (t, n, closed)
    page.evaluate("document.getAnimations().forEach(a=>a.finish())")
    page.wait_for_function("!document.querySelector('#rows .rostrum-unfold')", timeout=5000)
    assert page.evaluate("[2,3,4].map(n=>[liftOf(n).up,liftOf(n).animations.length])") == [[0, 0]] * 3 and page.evaluate("adding()") == 0
    assert page.errors == []


@pytest.mark.heavy
def test_a_row_opens_on_a_plain_press_and_not_when_its_words_are_selected(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate("""async()=>{const {onPress}=await import(new URL('../controls/unfold.js',location.href).href);
      document.querySelector('#first').insertAdjacentHTML('beforeend','<p id="row" style="font-size:20px">report the name of a file</p>');
      window.presses=0;onPress(document.getElementById('row'),()=>{window.presses++;});rostrum.settleSoon();}""")
    page.wait_for_timeout(600)
    x, y, w, h = page.evaluate(BOX, "#row")
    words = page.evaluate("(()=>{const r=document.createRange();r.selectNodeContents(document.getElementById('row'));const b=r.getBoundingClientRect();return [b.left,b.right,b.top+b.height/2];})()")
    # words selected by a drag
    page.mouse.move(words[0] + 2, words[2])
    page.mouse.down()
    page.mouse.move(words[1] - 2, words[2], steps=8)
    page.mouse.up()
    assert page.evaluate("[window.presses,getSelection().toString().length>5]") == [0, True]
    # a press held long
    page.mouse.click(words[1] + 40, words[2])
    page.mouse.move(words[1] + 30, words[2])
    page.mouse.down()
    page.wait_for_timeout(700)
    page.mouse.up()
    assert page.evaluate("window.presses") == 1, "the plain click after the selection counts, the held press does not"
    # a double click selects a word, its second press opens nothing
    page.mouse.dblclick(words[0] + 20, words[2])
    assert page.evaluate("window.presses") == 2
    assert page.errors == []


@pytest.mark.heavy
def test_a_row_of_words_picks_one_remembers_it_and_walks_with_the_arrows(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate("""async()=>{const {dressSegments}=await import('../controls/controls.js'),{createStore}=await import('../lib/util.js');
      localStorage.removeItem('rows.view');window.said=[];window.picked=[];
      window.rowStore=createStore('rows.',(what,error)=>said.push(what));
      document.querySelector('#first').insertAdjacentHTML('beforeend','<div id="row"><button data-value="a">Aa</button><button data-value="b">Bb</button>'
        +'<button data-value="c" disabled>Cc</button><button data-value="d">Dd</button></div>');
      window.dressRow=value=>dressSegments(document.getElementById('row'),{value,store:rowStore,key:'view',label:'View',change:v=>picked.push(v),
        report:(what,error)=>said.push(what+': '+error.message)});
      window.row=dressRow('b');}""")
    state = """(()=>{const host=document.getElementById('row');return {value:row.value,role:host.getAttribute('role'),label:host.getAttribute('aria-label'),
      checked:[...host.querySelectorAll(':scope>button')].map(b=>b.getAttribute('aria-checked')),tabs:[...host.querySelectorAll(':scope>button')].map(b=>b.tabIndex),picked,
      stored:localStorage.getItem('rows.view'),focus:document.activeElement.dataset.value||null}})()"""
    first = page.evaluate(state)
    assert first["value"] == "b" and first["role"] == "radiogroup" and first["label"] == "View"
    assert first["checked"] == ["false", "true", "false", "false"] and first["tabs"] == [-1, 0, -1, -1] and first["picked"] == []
    page.click("#row [data-value='a']")
    picked = page.evaluate(state)
    assert picked["value"] == "a" and picked["picked"] == ["a"] and picked["stored"] == '"a"'
    # the arrows skip what is disabled and take the focus along, the same choice again changes nothing
    page.keyboard.press("ArrowRight")
    page.keyboard.press("ArrowRight")
    walked = page.evaluate(state)
    assert walked["value"] == "d" and walked["focus"] == "d" and walked["picked"] == ["a", "b", "d"]
    page.keyboard.press("Home")
    page.click("#row [data-value='a']")
    assert page.evaluate(state)["picked"] == ["a", "b", "d", "a"]
    # set picks without change, the choice comes back from the store, one no longer among the choices is said and the given one stands
    page.evaluate("row.set('b')")
    assert page.evaluate(state)["picked"] == ["a", "b", "d", "a"] and page.evaluate(state)["stored"] == '"b"'
    page.evaluate("row.remove();window.row=dressRow('a')")
    assert page.evaluate("row.value") == "b"
    page.evaluate("row.remove();localStorage.setItem('rows.view','\"gone\"');window.row=dressRow('d')")
    assert page.evaluate("[row.value,said]") == ["d", ['segments.forgotten:view: the remembered choice "gone" is not among a, b, c, d, "d" stands']]
    look = page.evaluate("""(()=>{const lit=document.querySelector('#row [aria-checked=true]'),other=document.querySelector('#row [data-value=a]');
      return [getComputedStyle(lit).fontSize,getComputedStyle(lit).fontWeight,getComputedStyle(other).fontWeight,
        getComputedStyle(document.querySelector('#row .rostrum-segments-mark')).backgroundColor!=='rgba(0, 0, 0, 0)',
        getComputedStyle(document.getElementById('row')).display]})()""")
    assert look == ["13px", "400", "300", True, "inline-flex"], look
    page.evaluate("row.remove()")
    assert page.evaluate("[document.getElementById('row').getAttribute('role'),document.querySelector('#row [aria-checked]')]") == [None, None]
    assert page.errors == []


@pytest.mark.heavy
def test_a_gallery_turns_its_pages_with_the_pager_of_the_engine_above_and_under_its_pictures(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate("""async()=>{const {Gallery}=await import('../pictures/gallery.js');window.asked=[];
      document.querySelector('#first').insertAdjacentHTML('beforeend','<div id="pictures" style="width:640px"></div>');
      const src='data:image/gif;base64,R0lGODlhAQABAAAAACw=',page=(offset,perPage)=>Array.from({length:Math.min(perPage,230-offset)},(_,i)=>'p'+(offset+i));
      window.gallery=new Gallery(document.getElementById('pictures'),{picture:item=>({key:item,src,name:item}),columns:5,pages:[50,100],
        load:(offset,perPage)=>{asked.push([offset,perPage]);gallery.show({items:page(offset,perPage),total:230,offset});}});
      gallery.show({items:page(0,50),total:230,offset:0});}""")
    state = """[...document.querySelectorAll('#pictures .rostrum-gallery-pager')].map(p=>[p.classList.contains('rostrum-pager'),!!p.querySelector('.rostrum-pager-count'),
      p.querySelector('.rostrum-pager-page').value,p.querySelector('i').textContent,[...p.querySelectorAll('[data-step]')].map(b=>b.disabled)])"""
    assert page.evaluate(state) == [[True, False, "1", "of 5 · 230", [True, False]]] * 2
    # the button of a picture blurs what is under it only while it is seen, an unseen blur costs a layer in every frame of a move
    blurred = "[...document.querySelectorAll('#pictures .rostrum-picture-enlarge')].map(b=>getComputedStyle(b).backdropFilter).filter(f=>f!=='none').join()"
    page.evaluate("document.documentElement.removeAttribute('data-rostrum-software')")
    assert page.evaluate(blurred) == ""
    page.hover("#pictures .rostrum-picture img")
    page.wait_for_function(f"{blurred}==='blur(6px)'", timeout=5000)
    page.mouse.move(2, 2)
    page.wait_for_function(f"{blurred}===''", timeout=5000)
    # a page is turned under the pictures, typed above them, the count of a page is the gallery's own buttons
    page.evaluate("document.querySelector('#pictures .rostrum-gallery-foot [data-step=\"1\"]').click()")
    assert page.evaluate("asked") == [[50, 50]] and page.evaluate(state)[0][2] == "2"
    page.evaluate("""(()=>{const field=document.querySelector('#pictures .rostrum-gallery-bar .rostrum-pager-page');field.value='9';
      field.dispatchEvent(new Event('change'));})()""")
    assert page.evaluate("asked") == [[50, 50], [200, 50]] and page.evaluate(state) == [[True, False, "5", "of 5 · 230", [False, True]]] * 2
    page.evaluate("document.querySelector('#pictures [data-count=\"100\"]').click()")
    assert page.evaluate("asked")[-1] == [0, 100] and page.evaluate(state)[1][2:4] == ["1", "of 3 · 230"]
    sizes = page.evaluate("[...document.querySelectorAll('#pictures .rostrum-gallery-pager [data-step]')].map(b=>[b.offsetWidth,b.offsetHeight])")
    assert all(size == [44, 34] for size in sizes), sizes
    page.evaluate("gallery.stop()")
    assert page.evaluate("document.querySelectorAll('.rostrum-pager-presets').length") == 0
    assert page.errors == []


@pytest.mark.heavy
def test_a_pager_and_a_gallery_without_storage_say_so_and_keep_working(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    found = page.evaluate("""async()=>{const {Pager}=await import('../controls/pager.js'),{Gallery}=await import('../pictures/gallery.js');
      const off=()=>{throw new DOMException('storage is off','SecurityError');},get=Storage.prototype.getItem,set=Storage.prototype.setItem;
      const said=[],report=(what,error)=>said.push(what+': '+error.message);
      document.querySelector('#first').insertAdjacentHTML('beforeend','<div id="pages"></div><div id="pictures"></div>');
      Storage.prototype.getItem=off;Storage.prototype.setItem=off;
      try{
        const pager=new Pager(document.getElementById('pages'),{load:()=>{},counts:[50,100],perPage:100,storage:'pager-off',report});
        pager.setPerPage(50);
        const gallery=new Gallery(document.getElementById('pictures'),{picture:item=>({key:item,src:'',name:item}),load:()=>{},storage:'gallery-off',report,columns:5});
        gallery.setColumns(6);
        return {said,perPage:pager.perPage,columns:gallery.columns};
      }finally{Storage.prototype.getItem=get;Storage.prototype.setItem=set;}}""")
    assert found["perPage"] == 50 and found["columns"] == 6
    assert found["said"] == ["store.read:pager-off: storage is off", "store.write:pager-off: storage is off",
                             "store.read:gallery-off: storage is off", "store.write:gallery-off: storage is off"], found
    assert page.errors == []


@pytest.mark.heavy
def test_a_pager_turns_pages_takes_a_typed_page_and_keeps_its_count_on_one_line(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate("""async()=>{const {Pager}=await import(new URL('../controls/pager.js',location.href).href);localStorage.removeItem('pager-test');
      document.querySelector('#first').insertAdjacentHTML('beforeend','<div id="pages"></div>');window.asked=[];
      window.pager=new Pager(document.getElementById('pages'),{load:(offset,perPage)=>{window.asked.push([offset,perPage]);pager.show({total:430,offset});},
        counts:[50,100],perPage:100,storage:'pager-test'});pager.show({total:430,offset:0});rostrum.settleSoon();}""")
    page.wait_for_timeout(500)
    state = "[pager.field.value,document.querySelector('#pages i').textContent,[...document.querySelectorAll('#pages [data-step]')].map(b=>b.disabled)]"
    assert page.evaluate(state) == ["1", "of 5 · 430", [True, False]]
    # the arrows, the field, the words and the counts stand on one middle line
    mids = page.evaluate("[...document.querySelectorAll('#pages button,#pages input,#pages i,#pages label')].map(e=>{const r=e.getBoundingClientRect();return Math.round(r.top+r.height/2)})")
    assert max(mids) - min(mids) <= 1, mids
    page.click("#pages [data-step='1']")
    page.fill("#pages .rostrum-pager-page", "4")
    page.press("#pages .rostrum-pager-page", "Enter")
    page.fill("#pages .rostrum-pager-page", "40")
    page.press("#pages .rostrum-pager-page", "Enter")
    assert page.evaluate("window.asked") == [[100, 100], [300, 100], [400, 100]]
    assert page.evaluate(state) == ["5", "of 5 · 430", [False, True]]
    # the count is one field, the usual counts drop under it while it has the focus and it stays readable
    page.click("#pages .rostrum-pager-count")
    assert page.evaluate("(()=>{const l=pager.presets;return [l.hidden,[...l.querySelectorAll('button')].map(b=>b.textContent+(b.getAttribute('aria-selected')==='true'?'*':'')),l.dataset.rostrumSharp]})()") == \
        [False, ["50", "100*"], "#" + page.evaluate("document.querySelector('#pages .rostrum-pager-counts').id")]
    # another count keeps the first row of the page in view and is remembered, the menu closes and does not come back with the focus
    page.click(".rostrum-pager-presets [data-count='50']")
    page.wait_for_function("pager.presets.hidden", timeout=3000)
    assert page.evaluate("[window.asked.at(-1),localStorage.getItem('pager-test'),pager.field.value,pager.countField.value,pager.presets.hidden,document.activeElement===pager.countField]") == \
        [[400, 50], "50", "9", "50", True, True]
    # any typed count is taken, past the most it is the most
    page.fill("#pages .rostrum-pager-count", "75")
    page.press("#pages .rostrum-pager-count", "Enter")
    # an emptied field leaves the count in use
    page.fill("#pages .rostrum-pager-count", "")
    page.press("#pages .rostrum-pager-count", "Enter")
    assert page.evaluate("[pager.countField.value,window.asked.at(-1)]") == ["75", [375, 75]]
    page.fill("#pages .rostrum-pager-count", "99999")
    page.press("#pages .rostrum-pager-count", "Enter")
    assert page.evaluate("window.asked.slice(-2)") == [[375, 75], [0, 1000]]
    assert page.evaluate("[pager.countField.value,localStorage.getItem('pager-test')]") == ["1000", "1000"]
    page.evaluate("pager.destroy()")
    assert page.evaluate("document.querySelectorAll('.rostrum-pager-presets').length") == 0
    assert page.errors == []


SCROLL_UNFOLD = """async()=>{const {unfold}=await import(new URL('../controls/unfold.js',location.href).href);
  const head='<thead><tr><th>n</th><th>a name of a column in a few words</th></tr></thead>';
  const rows=[...Array(30)].map((_,i)=>`<tr id="s${i}" tabindex="0"><td style="height:40px;padding:0">row ${i}</td><td>${i===28?'the widest words of the table are in this row':'x'}</td></tr>`).join('');
  document.querySelector('#first').insertAdjacentHTML('beforeend','<div id="box" style="height:300px;overflow:auto"><table style="width:100%;border-spacing:0">'+head+'<tbody>'+rows+'</tbody></table></div>');
  window.openLow=()=>{const card=document.createElement('div');card.innerHTML='<div style="height:260px;min-width:900px">a card wider than the table</div>';window.low=unfold(document.getElementById('s28'),card);};
  rostrum.settleSoon();}"""
HOLD_BOX = "(t)=>document.getAnimations().filter(a=>a.effect&&a.effect.target&&a.effect.target.closest&&a.effect.target.closest('#box')).map(a=>{a.pause();a.currentTime=t;}).length"
ABOVE = "(()=>{const b=document.getElementById('box').getBoundingClientRect();return Math.round((document.getElementById('s27').getBoundingClientRect().top-b.top)*10)/10})()"
HEADS = "[...document.querySelectorAll('#box th')].map(t=>{const r=t.getBoundingClientRect();return [Math.round(r.left),Math.round(r.width),Math.round(r.height)]})"


@pytest.mark.heavy
def test_a_card_at_the_end_of_a_scrolled_box_opens_and_closes_without_a_jump_of_the_rows(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate(SCROLL_UNFOLD)
    page.wait_for_timeout(500)
    page.evaluate("(()=>{const b=document.getElementById('box');b.scrollTop=b.scrollHeight})()")
    before, heads = page.evaluate(ABOVE), page.evaluate(HEADS)
    # the box scrolls at once to show the card and the rows are moved back as much: the first frame is the page as it was
    page.evaluate("openLow()")
    # a card wider than the table and a hidden row that held the widest words leave the columns as they were
    assert page.evaluate(HEADS) == heads
    assert page.evaluate(HOLD_BOX, 0) >= 3
    assert abs(page.evaluate(ABOVE) - before) < 1.5
    page.evaluate(HOLD_BOX, 459.9)
    last_frame = page.evaluate(ABOVE)
    page.evaluate("document.getAnimations().forEach(a=>a.finish())")
    page.wait_for_function("!document.querySelector('.rostrum-unfolding')", timeout=5000)
    opened = page.evaluate(ABOVE)
    assert opened < before - 100 and abs(last_frame - opened) < 1.5, (before, last_frame, opened)
    assert page.evaluate(HEADS) == heads
    # closing: the box comes back by what the card leaves along with the card, the last frame is where the rows stay
    page.evaluate("void low.close()")
    page.evaluate(HOLD_BOX, 0)
    assert abs(page.evaluate(ABOVE) - opened) < 1.5
    frames = []
    for t in (60, 120, 180, 240, 299.9):
        page.evaluate(HOLD_BOX, t)
        frames.append(page.evaluate(ABOVE))
    page.evaluate("document.getAnimations().forEach(a=>a.finish())")
    page.wait_for_function("!document.querySelector('.rostrum-unfold')", timeout=5000)
    closed = page.evaluate(ABOVE)
    assert all(b >= a - 0.5 for a, b in zip([opened, *frames], frames)), frames
    assert abs(frames[-1] - closed) < 1.5 and abs(closed - before) < 1.5, (frames, closed, before)
    assert page.errors == []


@pytest.mark.heavy
def test_an_object_made_taller_or_lower_gives_its_height_to_the_box_in_it_that_scrolls(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate("document.querySelector('#first').insertAdjacentHTML('beforeend','<div id=\"list\" style=\"max-height:200px;overflow:auto\"><div style=\"height:2000px\"></div></div>');rostrum.settleSoon()")
    page.wait_for_timeout(500)
    state = "(()=>{const o=document.getElementById('first'),l=document.getElementById('list');return [o.offsetHeight,l.clientHeight,o.classList.contains('rostrum-sized'),l.classList.contains('rostrum-fill'),getComputedStyle(o).overflowY]})()"
    page.evaluate("rostrum.objectOf(document.getElementById('first')).setSize(undefined,1000)")
    page.wait_for_timeout(400)
    tall, box, sized, fill, scrolls = page.evaluate(state)
    assert tall == 1000 and box > 700 and sized and fill and scrolls == "visible", (tall, box, sized, fill, scrolls)
    page.evaluate("rostrum.objectOf(document.getElementById('first')).setSize(undefined,300)")
    page.wait_for_timeout(400)
    low = page.evaluate(state)
    assert low[0] == 300 and 0 < low[1] < 300, low
    # an object given its own height again follows its content, the box keeps the height the site gave it
    page.evaluate("(()=>{const o=rostrum.objectOf(document.getElementById('first'));delete o.arrangement.sizes[o.key];o.settled();})()")
    page.wait_for_timeout(400)
    assert page.evaluate(state)[1:] == [200, False, False, "visible"]
    assert page.errors == []


@pytest.mark.heavy
def test_a_height_given_by_a_person_grows_with_what_the_object_holds(chromium, demo_url):
    """Content that has grown since a person gave the height (a new heading, one more row of readings) makes the object taller
    by the same; without a scrolling box of its own, a height saved before this rule grows to the content; rows in a scrolling
    box do not make the object taller"""
    page = _api_page(chromium, demo_url)
    look = "(()=>{const o=document.getElementById('first');return [o.offsetHeight,o.scrollHeight<=o.clientHeight+1]})()"
    natural = page.evaluate(look)[0]
    page.evaluate(f"rostrum.objectOf(document.getElementById('first')).setSize(undefined,{natural})")
    page.wait_for_timeout(400)
    assert page.evaluate(look) == [natural, True]
    page.evaluate("document.getElementById('first').insertAdjacentHTML('afterbegin','<div id=\"head\" style=\"height:120px\"></div>');rostrum.settleSoon()")
    page.wait_for_timeout(600)
    assert page.evaluate(look) == [natural + 120, True]
    page.evaluate("document.getElementById('head').remove();rostrum.settleSoon()")
    page.wait_for_timeout(600)
    assert page.evaluate(look) == [natural, True]
    # a height saved before the engine remembered the content, and smaller than content without a scrolling box, grows to the content
    page.evaluate("(()=>{const o=rostrum.objectOf(document.getElementById('first'));const s=o.arrangement.sizes[o.key];"
                  "delete s.c;s.h=80;o.settled();})()")
    page.wait_for_timeout(600)
    assert page.evaluate(look) == [natural, True]
    # with a scrolling box the growth is counted outside it: the rows in it scroll, a new block over it makes the object taller
    page.evaluate("document.getElementById('first').insertAdjacentHTML('beforeend','<div id=\"list\" style=\"max-height:200px;overflow:auto\"><div id=\"rows\" style=\"height:2000px\"></div></div>');rostrum.settleSoon()")
    page.wait_for_timeout(500)
    page.evaluate("rostrum.objectOf(document.getElementById('first')).setSize(undefined,500)")
    page.wait_for_timeout(400)
    box = "(()=>[document.getElementById('first').offsetHeight,document.getElementById('list').clientHeight])()"
    sized, list = page.evaluate(box)
    assert sized == 500, sized
    page.evaluate("document.getElementById('rows').style.height='4000px';rostrum.settleSoon()")
    page.wait_for_timeout(500)
    assert page.evaluate(box) == [500, list]
    page.evaluate("document.getElementById('first').insertAdjacentHTML('afterbegin','<div style=\"height:60px\"></div>');rostrum.settleSoon()")
    page.wait_for_timeout(600)
    assert page.evaluate(box) == [560, list]
    assert page.errors == []


FIRST_LOOK = """(()=>{const el=document.getElementById('first'),r=el.getBoundingClientRect();
  return {w:Math.round(r.width),h:Math.round(r.height),css:[el.style.width,el.style.height],order:el.style.getPropertyValue('--rostrum-order')}})()"""


@pytest.mark.heavy
def test_a_scaled_object_grows_as_a_whole_and_lies_over_the_others(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    before = page.evaluate(FIRST_LOOK)
    page.evaluate("rostrum.objectOf(document.getElementById('first')).setScale(1.5)")
    page.wait_for_timeout(400)
    grown = page.evaluate(FIRST_LOOK)
    # the width inside stays, so what the object holds is laid out as before and only larger
    assert grown["css"] == before["css"], (before, grown)
    assert abs(grown["w"] - before["w"] * 1.5) <= 1 and abs(grown["h"] - before["h"] * 1.5) <= 2, (before, grown)
    assert before["order"] == "" and int(grown["order"]) > 0, (before, grown)
    page.evaluate("rostrum.objectOf(document.getElementById('first')).setScale(1)")
    page.wait_for_timeout(400)
    back = page.evaluate(FIRST_LOOK)
    assert (back["w"], back["h"], back["css"]) == (before["w"], before["h"], before["css"]), (before, back)
    # a size the person gave follows the scale too
    page.evaluate("(()=>{const o=rostrum.objectOf(document.getElementById('first'));o.setSize(500,300);o.setScale(2);})()")
    page.wait_for_timeout(400)
    doubled = page.evaluate(FIRST_LOOK)
    assert (doubled["w"], doubled["h"], doubled["css"]) == (1000, 600, ["500px", "300px"]), doubled
    assert page.errors == []


@pytest.mark.heavy
def test_a_size_given_by_a_person_is_not_cut_by_the_limits_of_the_site(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate("document.head.insertAdjacentHTML('beforeend','<style>#first{max-height:90px;min-width:1500px}</style>');rostrum.settleSoon()")
    page.wait_for_timeout(500)
    size = "(()=>{const el=document.getElementById('first');return [el.offsetWidth,el.offsetHeight,el.style.minWidth,el.style.maxHeight]})()"
    assert page.evaluate(size)[:2] == [1500, 90]
    page.evaluate("rostrum.objectOf(document.getElementById('first')).setSize(400,500)")
    page.wait_for_timeout(400)
    assert page.evaluate(size) == [400, 500, "0px", "none"]
    # without the size of the person the limits of the site hold again
    page.evaluate("(()=>{const o=rostrum.objectOf(document.getElementById('first'));delete o.arrangement.sizes[o.key];o.settled();})()")
    page.wait_for_timeout(400)
    assert page.evaluate(size) == [1500, 90, "", ""]
    assert page.errors == []


@pytest.mark.heavy
def test_an_object_resized_from_its_menu_lies_over_the_others_and_escape_takes_that_back(chromium, demo_url):
    page = _demo(chromium, demo_url)
    order = f"document.querySelector('{NOW}').style.getPropertyValue('--rostrum-order')"
    assert page.evaluate(order) == ""
    _open_menu(page, NOW)
    _act(page, "size")
    page.mouse.move(900, 600, steps=6)
    assert int(page.evaluate(order)) > 0
    page.keyboard.press("Escape")
    page.wait_for_timeout(300)
    assert page.evaluate(order) == ""
    _open_menu(page, NOW)
    _act(page, "size")
    page.mouse.move(900, 600, steps=6)
    page.mouse.click(900, 600)
    page.wait_for_timeout(300)
    assert int(page.evaluate(order)) > 0
    assert page.errors == []


@pytest.mark.heavy
def test_the_band_of_the_stops_holds_them_while_a_press_on_them_lasts(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate("""async()=>{const {watchBand}=await import(new URL('../frame/stops.js',location.href).href);
      document.body.insertAdjacentHTML('beforeend','<div id="bar" style="position:fixed;left:0;right:0;bottom:0;height:60px;z-index:50"><button id="stop" style="margin:20px">stop</button></div>');
      window.pressed=0;document.getElementById('stop').onclick=()=>window.pressed++;window.stopBand=watchBand(document.getElementById('bar'),{band:60});}""")
    near = "document.getElementById('bar').classList.contains('rostrum-near')"
    page.mouse.move(300, 400)
    assert page.evaluate(near) is False
    x, y, w, h = page.evaluate(BOX, "#stop")
    page.mouse.move(x + w / 2, y + h / 2, steps=3)
    assert page.evaluate(near) is True
    # a hand that trembles during the press leaves the bar where it is, the press lands on the stop
    page.mouse.down()
    page.mouse.move(x + w / 2 + 3, y + h / 2 - 4, steps=3)
    assert page.evaluate(near) is True
    page.mouse.up()
    assert page.evaluate(f"[{near},window.pressed]") == [True, 1]
    # a press that began elsewhere shows nothing when it comes into the band
    page.mouse.move(300, 400)
    page.mouse.down()
    page.mouse.move(x + w / 2, y + h / 2, steps=4)
    assert page.evaluate(near) is False
    page.mouse.up()
    page.evaluate("stopBand()")
    assert page.evaluate(near) is False and page.errors == []


@pytest.mark.heavy
def test_the_stops_bring_the_camera_to_a_place_and_light_it(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate("""async()=>{const {Stops}=await import(new URL('../frame/stops.js',location.href).href);
      document.getElementById('second').insertAdjacentHTML('beforeend','<details id="fold"><summary>More</summary><p>inside</p></details>');
      document.body.insertAdjacentHTML('beforeend','<nav id="stops"></nav>');
      const first=document.getElementById('first'),second=document.getElementById('second');
      window.places=()=>[{title:'First',targets:[first]},{title:'Second',targets:[second],lands:document.getElementById('fold')}];
      window.stops=new Stops(document.getElementById('stops'),{rostrum,home:'Top',band:0});stops.show(places());}""")
    page.wait_for_timeout(300)
    bar = """(()=>{const bar=document.getElementById('stops');
      return {hidden:bar.hidden,words:[...bar.querySelectorAll('button')].map(b=>b.textContent),
        lit:[...bar.querySelectorAll('button.on')].map(b=>b.textContent),
        current:[...bar.querySelectorAll('[aria-current]')].map(b=>b.textContent),home:bar.querySelector('.rostrum-stops-home')?.title}})()"""
    shown = page.evaluate(bar)
    assert (shown["hidden"], shown["words"], shown["home"]) == (False, ["↑", "First", "Second"], "Top"), shown
    assert len(shown["lit"]) == 1 and shown["lit"] == shown["current"], shown
    # the same places keep the buttons, a press goes where the stop lands and opens what is folded there
    kept = page.evaluate("(()=>{const b=document.querySelectorAll('#stops button')[2];stops.show(places());return b.isConnected})()")
    assert kept is True
    page.click("#stops button:nth-of-type(3)")
    page.wait_for_function("!rostrum.camera.moving", timeout=10000)
    page.wait_for_timeout(300)
    pressed = page.evaluate(bar)
    assert pressed["lit"] == ["Second"] and pressed["current"] == ["Second"], pressed
    assert page.evaluate("document.getElementById('fold').open") is True
    assert page.evaluate("stops.held&&stops.held.button.textContent") == "Second"
    # the camera sent elsewhere lets the frame choose the stop again
    page.evaluate("rostrum.goHome()")
    page.wait_for_function("!rostrum.camera.moving", timeout=10000)
    page.wait_for_timeout(300)
    assert page.evaluate("stops.held") is None and len(page.evaluate(bar)["lit"]) == 1
    # no places or a person who switched the bar off hide it, the bar comes back with the places it holds
    page.evaluate("stops.show([])")
    assert page.evaluate(bar)["hidden"] is True
    page.evaluate("stops.show(places());stops.toggle(false)")
    assert page.evaluate(bar)["hidden"] is True
    page.evaluate("stops.toggle(true)")
    assert page.evaluate(bar)["hidden"] is False
    page.evaluate("stops.destroy()")
    assert page.evaluate("[document.getElementById('stops').hidden,document.getElementById('stops').children.length]") == [True, 0]
    assert page.errors == []


@pytest.mark.heavy
def test_appearing_is_turned_off_in_the_settings_and_popups_then_stand_at_once(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate(SELECT_PAGE)
    page.wait_for_timeout(600)
    unfolding = "document.getAnimations().filter(a=>a.effect&&a.effect.target&&a.effect.target.closest&&a.effect.target.closest('.rostrum-select-list')).length"
    x, y, w, h = page.evaluate(BOX, PLATE)
    opened = f"(()=>{{document.querySelector('{PLATE}').click();return {unfolding};}})()"
    assert page.evaluate(opened) >= 2, "the rows of a menu come out of its plate"
    page.keyboard.press("Escape")
    page.wait_for_timeout(400)
    assert page.evaluate("[rostrum.appearOn,document.documentElement.hasAttribute('data-rostrum-calm')]") == [True, False]
    page.evaluate("rostrum.appearOn=false")
    assert page.evaluate("[rostrum.appearOn,document.documentElement.hasAttribute('data-rostrum-calm'),localStorage.getItem('api-test.rostrumAppear')]") == [False, True, "false"]
    assert page.evaluate(opened) == 0
    page.wait_for_selector(LIST, timeout=5000)
    page.wait_for_timeout(50)
    assert page.evaluate("document.querySelectorAll('.rostrum-select-list .rostrum-unwritten').length") == 0, "no words are written out"
    page.keyboard.press("Escape")
    page.evaluate("rostrum.destroy()")
    assert page.evaluate("document.documentElement.hasAttribute('data-rostrum-calm')") is False
    assert page.errors == []


@pytest.mark.heavy
def test_the_line_over_a_hovered_column_is_drawn_whatever_the_page_calls_it(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    line = page.evaluate("""async()=>{await import(new URL('../charts/charts.js',location.href).href);const was=ChartCore.names.cross;ChartCore.names.cross='own-cross';
      const f=ChartCore.frame(400,120,{left:30,right:10,top:10,bottom:20}),html=f.svg()+f.crossing('visibility="hidden"')+'</svg>';ChartCore.names.cross=was;
      document.querySelector('#first').insertAdjacentHTML('beforeend','<div id="chart">'+html+'</div>');const l=document.querySelector('#chart line');
      return [l.getAttribute('class'),getComputedStyle(l).strokeWidth];}""")
    assert line == ["own-cross rostrum-chart-cross", "1px"]
    assert page.errors == []


@pytest.mark.heavy
def test_what_waits_for_its_turn_is_not_lost_when_another_table_opens(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate(TWO_TABLES)
    page.wait_for_selector("#first.rostrum-on-table", timeout=10000)
    page.evaluate("rostrum.whenCalm()")
    wait = """(leave)=>{window.done=[];rostrum.camera.moveTo(rostrum.camera.goalX,rostrum.camera.goalY+300);
      rostrum.later('piece',()=>done.push('piece'));rostrum.turn().then(()=>done.push('turn'));rostrum.whenCalm().then(()=>done.push('calm'));
      const before=[...done];leave==='open'?rostrum.openTable('second'):rostrum.destroy();return before;}"""
    assert page.evaluate(wait, "open") == [], "the camera moves, so everything waits"
    page.wait_for_function("done.length===3", timeout=5000)
    page.wait_for_selector("#third.rostrum-on-table", timeout=10000)
    assert page.evaluate("[done[0],[...done].sort(),rostrum.table]") == ["piece", ["calm", "piece", "turn"], "second"]
    # the same when the engine is shut down
    page.evaluate("rostrum.whenCalm()")
    assert page.evaluate(wait, "destroy") == []
    page.wait_for_function("done.length===3", timeout=5000)
    assert page.evaluate("window.said") == [] and page.errors == []


@pytest.mark.heavy
def test_a_card_filled_after_it_opened_closes_by_the_height_it_has_now(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate(SWITCH_UNFOLD)
    page.wait_for_timeout(500)
    top = lambda: page.evaluate("document.getElementById('r4').getBoundingClientRect().top")
    page.evaluate("openRow(1)")
    page.wait_for_function("!document.querySelector('.rostrum-unfolding')", timeout=5000)
    page.evaluate("document.querySelector('#rows .rostrum-unfold p').style.height='420px'")
    page.wait_for_timeout(300)
    # nothing jumps at the first frame of the closing, and at the last one the row stands where it stays
    opened = top()
    page.evaluate("heldFrom(()=>void cards[1].close())")
    assert abs(top() - opened) < 1.5
    page.evaluate("document.getAnimations().filter(a=>a.effect.target.closest('#rows')).forEach(a=>{a.currentTime=a.effect.getComputedTiming().endTime-0.01})")
    ending = top()
    page.evaluate("document.getAnimations().forEach(a=>a.finish())")
    page.wait_for_function("!document.querySelector('.rostrum-unfold')", timeout=5000)
    assert abs(top() - ending) < 1.5 and opened - ending > 380, (opened, ending, top())
    assert page.errors == []


@pytest.mark.heavy
def test_a_choice_over_all_pages_outlives_two_quick_turns_and_a_failed_page_is_reported(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate("""async()=>{const {Gallery}=await import('../pictures/gallery.js');window.said=[];window.answers=[];
      document.querySelector('#first').insertAdjacentHTML('beforeend','<div id="pictures" style="width:640px"></div>');
      const src='data:image/gif;base64,R0lGODlhAQABAAAAACw=',all=Array.from({length:230},(_,i)=>'p'+i);
      window.gallery=new Gallery(document.getElementById('pictures'),{picture:item=>({key:item,src,name:item}),columns:5,pages:[50],everything:async()=>all,
        report:(what,error)=>said.push(what+': '+error.message),
        load:(offset,perPage)=>new Promise((resolve,reject)=>answers.push(fail=>{if(fail){reject(new Error(fail));return;}
          gallery.show({items:all.slice(offset,offset+perPage),total:230,offset});resolve();}))});
      gallery.show({items:all.slice(0,50),total:230,offset:0});await gallery.pickEverything();}""")
    state = "[gallery.selected.size,document.querySelectorAll('#pictures .rostrum-picked').length,gallery.offset]"
    assert page.evaluate(state) == [230, 50, 0]
    page.evaluate("gallery.turn(50);gallery.turn(100);")
    for at, offset in enumerate((50, 100)):
        page.evaluate("async(at)=>{answers[at]();await new Promise(r=>setTimeout(r,20));}", at)
        assert page.evaluate(state) == [230, 50, offset]
    page.evaluate("async()=>{gallery.turn(150);answers.at(-1)('the server is away');await new Promise(r=>setTimeout(r,20));}")
    assert page.evaluate("said") == ["load:150: the server is away"]
    # pictures the page shows by itself start with nothing picked
    page.evaluate("gallery.show({items:['p0'],total:1,offset:0})")
    assert page.evaluate(state) == [0, 0, 0] and page.errors == []


@pytest.mark.heavy
def test_a_period_put_right_is_not_called_wrong_and_the_picker_takes_its_marks_away(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    _period_picker(page)
    wrong = "document.querySelectorAll('.rostrum-period-stamp [aria-invalid],.rostrum-period-bad').length"
    page.evaluate("""()=>{const p=window.__picker;p.partOf('from','month').value='77';p.typing='from';p.commit();}""")
    assert page.evaluate(wrong) > 0
    page.evaluate("()=>{const p=window.__picker,{from,to}=p.window;p.choose(from,to);}")
    assert page.evaluate(wrong) == 0
    left = page.evaluate("()=>{const p=window.__picker;p.host.classList.add('rostrum-period-dates');p.stop();return [...p.host.classList].filter(name=>name.startsWith('rostrum-period'));}")
    assert left == [] and page.errors == []


@pytest.mark.heavy
def test_a_select_leaves_no_list_behind_when_its_menu_is_closed(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    lists = "document.querySelectorAll('.rostrum-select-list').length"
    for _ in range(3):
        page.evaluate("document.getElementById('pick')?.parentElement.remove()")
        page.evaluate(SELECT_PAGE)
        page.wait_for_timeout(300)
        x, y, w, h = page.evaluate(BOX, PLATE)
        page.mouse.click(x + w / 2, y + h / 2)
        page.wait_for_selector(LIST)
        page.keyboard.press("Escape")
        page.wait_for_function(f"{lists}===0", timeout=3000)
    # and it opens again, also while it is still folding
    page.mouse.click(x + w / 2, y + h / 2)
    page.wait_for_selector(LIST)
    page.evaluate("(()=>{const plate=document.querySelector('#pick + .rostrum-select');plate.click();plate.click()})()")
    page.wait_for_timeout(600)
    assert page.evaluate(f"[{lists},document.querySelector('{LIST}')!==null]") == [1, True]
    row = page.evaluate(BOX, f"{LIST} .rostrum-select-rows button")
    page.mouse.click(row[0] + row[2] / 2, row[1] + row[3] / 2)
    page.wait_for_function(f"{lists}===0", timeout=3000)
    assert page.evaluate("window.changes") == ["a"] and page.errors == []


@pytest.mark.heavy
def test_a_slider_of_any_step_takes_the_number_typed_and_a_span_tells_only_of_a_change(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate("""async()=>{const {dressControls}=await import(new URL('../controls/controls.js',location.href).href);
      document.querySelector('#first').insertAdjacentHTML('beforeend','<div style="width:420px"><input id="any" type="range" min="0" max="1" step="any" value="0.5" data-rostrum-look="lens" data-rostrum-input data-rostrum-label="cut">'+
        '<div id="span" data-rostrum-span data-rostrum-look="lens"><input type="range" min="0" max="1" step="0.01" value="0.1"><input type="range" min="0" max="1" step="0.01" value="0.9"></div></div>');
      dressControls(document.getElementById('first'));window.told=[];
      for(const input of document.querySelectorAll('#any,#span input'))input.addEventListener('input',()=>told.push(input.value));rostrum.settleSoon();}""")
    page.wait_for_timeout(500)
    field = ".rostrum-scrubber-field"
    page.click(field)
    page.keyboard.type("0.35127")
    page.keyboard.press("Enter")
    assert page.evaluate("[document.getElementById('any').value,told]") == ["0.35127", ["0.35127"]]
    # leaving the field takes nothing away from what the slider holds
    page.keyboard.press("Tab")
    assert page.evaluate("[document.getElementById('any').value,told.length]") == ["0.35127", 1]
    page.evaluate("told.length=0")
    x, y, w, h = page.evaluate(BOX, "#span")
    page.mouse.move(x + w * 0.37, y + h / 2)
    page.mouse.down()
    for i in range(8):
        page.mouse.move(x + w * 0.37 + i * 0.25, y + h / 2)
    told = page.evaluate("[...told]")
    page.mouse.up()
    assert 1 <= len(told) <= 2 and len(set(told)) == len(told), told
    assert page.errors == []


@pytest.mark.heavy
def test_a_tab_that_comes_into_view_on_the_move_is_drawn_once_the_camera_rests(chromium, demo_url):
    page = _demo(chromium, demo_url)
    table = "document.querySelector('rostrum-table').rostrum"
    seen = page.evaluate(f"""async()=>{{
      const t={table},cam=t.camera,calls=[],redraw=t.redraw.bind(t),frame=()=>new Promise(r=>requestAnimationFrame(r));
      t.redraw=tab=>{{calls.push([tab,!t.isCalm]);return redraw(tab);}};
      // the camera goes towards the tab on the right until it lies in the frame, the middle of the frame stays on the open tab
      const x0=cam.goalX,from=performance.now();
      for(;;){{const k=Math.min(1,(performance.now()-from)/1500);cam.follow(x0+1700*k,cam.goalY);if(k>=1)break;await frame();}}
      const during=calls.length,inView=[...t.neighbours.inView];
      for(let i=0;i<200&&!t.isCalm;i++)await new Promise(r=>setTimeout(r,25));
      await new Promise(r=>setTimeout(r,500));
      t.redraw=redraw;
      return {{during,inView,calls}};}}""")
    # a site draws the data of a whole tab in one long task, so a tab that came into view is not drawn while the camera moves
    assert seen["inView"] and seen["during"] == 0, seen
    # it is drawn once the camera rests, each tab once
    assert sorted(tab for tab, moving in seen["calls"]) == sorted(seen["inView"]) and not any(moving for _, moving in seen["calls"]), seen
    assert page.errors == []


@pytest.mark.heavy
def test_a_tab_is_named_by_its_title_and_the_words_of_the_options_join_the_title_of_the_workbench(chromium, demo_url):
    page = chromium.new_context(viewport={"width": 1440, "height": 900}).new_page()
    page.goto(demo_url, wait_until="load")
    page.wait_for_selector(f"{NOW}.rostrum-on-table", timeout=30000)
    page.evaluate("document.querySelector('rostrum-table').remove()")
    page.evaluate("""()=>{
      document.body.insertAdjacentHTML('beforeend',`<rostrum-table storage="named." workbench="desk" workbench-title="My desk" options='{"strings":{"objectMenu":"Actions"}}'><rostrum-tab name="work" title="Work in progress"><rostrum-object name="o">x</rostrum-object></rostrum-tab><rostrum-tab name="plain"><rostrum-object name="p">y</rostrum-object></rostrum-tab></rostrum-table>`);}""")
    page.wait_for_selector('rostrum-object[name="o"].rostrum-on-table', timeout=10000)
    names = page.evaluate("[...document.querySelectorAll('rostrum-tab')].filter(t=>t.hasAttribute('name')).map(t=>t.internals.ariaLabel)")
    assert names == ["Work in progress", "plain"]
    assert page.evaluate("(()=>{const {strings}=document.querySelector('rostrum-table').rostrum;return [strings.workbench,strings.objectMenu]})()") == ["My desk", "Actions"]
