import pytest

from test_browser import _api_page, _period_picker, chromium, demo_url

pytestmark = pytest.mark.heavy


def test_period_dates_skip_time_and_validate_long_ranges(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    _period_picker(page)
    result = page.evaluate("""async () => {
      const {parseRange} = await import('../controls/calendar.js');
      const host = document.getElementById('first').appendChild(document.createElement('div'));
      const p = new __PeriodPicker(host, {...__options, dates:true});
      await p.refresh();
      p.show(null, null);
      const put = (side, part, value) => {
        const el = p.partOf(side, part);
        el.focus();
        el.value = value;
        el.dispatchEvent(new Event('input'));
      };
      put('from', 'day', '08');
      put('from', 'month', '03');
      put('from', 'year', '2026');
      const next = document.activeElement === p.partOf('to', 'day');
      put('to', 'day', '09');
      put('to', 'month', '03');
      put('to', 'year', '2026');
      document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {key:'Enter'}));
      const picked = __picks.length === 1 && __picks[0].from === Date.UTC(2026, 2, 8)/1000 && __picks[0].to === Date.UTC(2026, 2, 10)/1000;
      const valid = !host.querySelector('[aria-invalid]');
      const words = {...__options.words, months: __options.words.months.map(m => m.toUpperCase())};
      const read = text => parseRange(text, __options.now(), words);
      const month = read('March'), days = read('3.03-9.03');
      const leap = parseRange('29.02', Date.UTC(2024, 0, 9)/1000, words);
      const long = read('01.01.2026-31.12.2626');
      p.choose(long.from, long.to);
      const drawn = p.lineCanvas.width > 0;
      let rejected = false;
      try {p.show(0, Infinity);} catch (error) {rejected = error instanceof RangeError;}
      const intact = p.window.to === long.to;
      p.stop();
      return {next,picked,valid,month:(month.to-month.from)/86400,days:(days.to-days.from)/86400,leap,
        invalid:read('-9007199254740991y'),drawn,rejected,intact};
    }""")
    assert result == dict(next=True, picked=True, valid=True, month=31, days=7, leap=None,
                          invalid=None, drawn=True, rejected=True, intact=True)
    assert page.errors == []


def test_calendar_waits_for_day_data_before_reporting_zero(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    _period_picker(page)
    result = page.evaluate("""async () => {
      const {PeriodPicker} = await import('../controls/calendar.js');
      const host = document.getElementById('first').appendChild(document.createElement('div'));
      const day = __options.now(), calls = [], replies = [];
      const p = new PeriodPicker(host, {...__options, dates:true,
        load:() => new Promise((resolve,reject) => replies.push({resolve,reject})),
        summary:(totals,exact) => {calls.push([totals.n || 0,exact]);return 'n='+(totals.n || 0);}});
      p.show(day-86400,day+86400);
      p.toggle(true);
      const interval = p.readoutEl.textContent;
      p.hovered = day;
      p.paint();
      const before = p.readoutEl.textContent;
      const waiting = p.refresh();
      const pending = p.readoutEl.textContent;
      const fault = new Error('days unavailable');
      replies.shift().reject(fault);
      let propagated = false;
      try {await waiting;} catch(error) {propagated = error === fault;}
      const failed = p.readoutEl.textContent;
      p.hovered = null;
      p.paint();
      const failedRange = p.readoutEl.textContent;
      const retry = p.refresh(), attempts = calls.length;
      replies.shift().resolve({buckets:[{t:day-86400,values:{n:7}}]});
      await retry;
      p.hovered = day;
      p.paint();
      const ready = p.readoutEl.textContent;
      p.stop();
      return {interval,before,pending,propagated,failed,failedRange,attempts,ready,calls};
    }""")
    assert "n=" not in result["interval"] and "n=" not in result["before"]
    assert result["pending"].endswith("…") and result["attempts"] == 0
    assert result["propagated"] and "days unavailable" in result["failed"] and "days unavailable" in result["failedRange"]
    assert result["ready"].endswith("n=0") and result["calls"] == [[7, True], [0, True]]
    assert page.errors == []


def test_calendar_hour_status_and_delayed_change_after_close(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    _period_picker(page)
    result = page.evaluate("""async () => {
      const p = __picker, day = __options.now(), replies = [], errors = [];
      const clock = p.clock;
      clock.options.loadHours = () => new Promise((resolve,reject) => replies.push({resolve,reject}));
      p.options.failed = e => errors.push(e.message);
      p.show(day,day+86400);
      p.toggle(true);
      p.hoveredHour = day;
      p.paint();
      const pending = p.readoutEl.textContent;
      await Promise.resolve();
      replies.shift().reject(new Error('hours unavailable'));
      await new Promise(resolve => setTimeout(resolve,0));
      const failed = p.readoutEl.textContent;
      p.toggle(false);
      p.toggle(true);
      p.hoveredHour = day;
      await Promise.resolve();
      replies.shift().resolve({buckets:[]});
      await new Promise(resolve => setTimeout(resolve,0));
      const ready = p.readoutEl.textContent;
      clock.moveFine('from',1);
      p.toggle(false);
      p.show(day-86400,day);
      await new Promise(resolve => setTimeout(resolve,550));
      const fresh = p.window.from === day-86400 && p.window.to === day;
      p.options.load = async () => ({buckets:[]});
      await p.refresh();
      return {pending,failed,ready,errors,fresh,picks:__picks.length,history:p.history};
    }""")
    assert result["pending"].endswith("…") and "n=" not in result["pending"]
    assert "hours unavailable" in result["failed"] and "n=" not in result["failed"]
    assert result["ready"].endswith("n=0")
    assert result["errors"] == ["hours unavailable"] and result["fresh"] and result["picks"] == 1
    assert result["history"] is None
    assert page.errors == []


def test_form_reset_and_disabled_precise_slider(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    result = page.evaluate("""async () => {
      const {dressControls} = await import('../controls/controls.js');
      const form = document.body.appendChild(document.createElement('form'));
      form.innerHTML = '<fieldset><input type="range" min="0" max="1" step="1e-4" value="0.1234" data-rostrum-input></fieldset>' +
        '<select data-rostrum-select><option>A</option><option>B</option></select><input type="checkbox" role="switch">' +
        '<article data-rostrum-span="2"><input type="range" min="0.05" max="1" step="0.1" value="0.25"><input type="range"></article>';
      dressControls(form);
      const range = form.querySelector('input[type=range]'), field = form.querySelector('.rostrum-scrubber-field'),
        select = form.querySelector('select'), check = form.querySelector('input[type=checkbox]'), group = form.querySelector('fieldset');
      let changes = 0;
      form.addEventListener('change', () => changes++);
      const enter = value => {
        field.value = value;
        field.dispatchEvent(new KeyboardEvent('keydown', {key:'Enter'}));
      };
      const start = field.value;
      range.disabled = true;
      await Promise.resolve();
      const disabled = field.matches(':disabled');
      enter('0.875');
      range.disabled = false;
      group.disabled = true;
      await Promise.resolve();
      enter('0.975');
      const blocked = range.value;
      group.disabled = false;
      enter('0,2387');
      select.value = 'B';
      check.checked = true;
      const state = () => [range.value,field.value,form.querySelector('.rostrum-select-value > span').textContent,form.querySelector('.rostrum-switch').dataset.on,changes];
      form.addEventListener('reset', e => e.preventDefault(), {once:true});
      form.reset();
      await Promise.resolve();
      const kept = state();
      form.reset();
      await Promise.resolve();
      const reset = state();
      window.resetState = state;
      form.insertAdjacentHTML('beforeend', '<button type="reset" style="position:fixed;top:20px;left:300px;z-index:2000">Reset</button>');
      select.value = 'B';
      check.checked = true;
      enter('0.5678');
      return {start,disabled,blocked,kept,reset,joint:!!form.querySelector('article.rostrum-span'),
        base:form.querySelector('article .rostrum-scrubber-value').textContent};
    }""")
    assert result == dict(start="0.1234", disabled=True, blocked="0.1234", kept=["0.2387", "0.2387", "B", "true", 1],
                          reset=["0.1234", "0.1234", "A", "false", 1], joint=False, base="0.25")
    page.click('button[type="reset"]')
    page.wait_for_function("resetState()[1] === '0.1234'", timeout=3000)
    assert page.evaluate("resetState()") == ["0.1234", "0.1234", "A", "false", 2]
    assert page.errors == []


def test_span_chooses_movable_bound_and_ignores_disabled_input(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    page.evaluate("""async () => {
      const {dressControls} = await import('../controls/controls.js');
      const host = document.body.appendChild(document.createElement('div'));
      host.style.cssText = 'position:fixed;inset:30px auto auto 50px;width:400px;z-index:2000';
      host.innerHTML = '<div id="pair" data-rostrum-span data-rostrum-look="strip"><input type="range" value="0"><input type="range" value="0"></div>';
      dressControls(host);
      window.pair = host.firstChild;
      window.changes = [];
      pair.addEventListener('change', e => changes.push(e.target.value));
      window.bounds = [...pair.querySelectorAll('input')];
    }""")
    rect = page.locator("#pair").bounding_box()
    x, y = rect["x"] + rect["width"] / 2, rect["y"] + rect["height"] / 2
    page.mouse.click(x, y)
    page.mouse.click(x, y)
    assert page.evaluate("[bounds[0].value,bounds[1].value,changes]") == ["0", "50", ["50"]]
    page.evaluate("bounds.forEach(b => b.value = '100'); bounds[0].disabled = true")
    page.mouse.click(x, y)
    assert page.evaluate("bounds[0].value") == "100"
    page.evaluate("bounds[0].disabled = false")
    page.mouse.click(x, y)
    assert page.evaluate("[bounds[0].value,bounds[1].value,changes.length]") == ["50", "100", 2]
    assert page.errors == []


def test_select_filters_and_reuses_sizers_on_pick(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    result = page.evaluate("""async () => {
      const {dressSelect} = await import('../controls/controls.js');
      const host = document.body.appendChild(document.createElement('div'));
      host.innerHTML = '<select><option disabled selected>Choose</option><option hidden>Hidden</option>' +
        '<optgroup disabled><option>Disabled</option></optgroup><optgroup hidden><option>Group</option></optgroup><option>X</option></select>';
      const only = host.firstChild, one = dressSelect(only);
      one.open();
      const offered = [...one.list.querySelectorAll('button[data-at]')].map(b => b.textContent);
      one.list.querySelector('button[data-at]').click();
      const select = host.appendChild(document.createElement('select'));
      select.innerHTML = Array.from({length:500}, (_, i) => '<option>U'+i+'</option>').join('');
      let calls = 0;
      const events = [], {plate,list,open} = dressSelect(select, {option:value => {calls++;return value;}});
      const size = plate.querySelector('.rostrum-select-sizer');
      select.addEventListener('input', () => events.push('input'));
      select.addEventListener('change', () => {events.push('change');select.options[2].selected = true;});
      open();
      calls = 0;
      list.querySelector('[data-at="1"]').click();
      const stable = size === plate.querySelector('.rostrum-select-sizer');
      const final = [select.value,plate.querySelector('.rostrum-select-value > span').textContent];
      const used = calls;
      select.options[2].textContent = 'replacement';
      await Promise.resolve();
      return {offered,choice:only.value,events,stable,final,used,after:plate.querySelector('.rostrum-select-value > span').textContent};
    }""")
    assert result["offered"] == ["X"] and result["choice"] == "X"
    assert result["events"] == ["input", "change"] and result["stable"] and result["used"] <= 3
    assert result["final"] == ["U2", "U2"] and result["after"] == "replacement"
    assert page.errors == []


def test_zoomed_popup_tracks_anchor_and_keyboard_focus(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    result = page.evaluate("""async () => {
      const {dressSelect} = await import('../controls/controls.js');
      const {closePopupIn} = await import('../controls/popup.js');
      const offsets = [], host = document.body.appendChild(document.createElement('div'));
      host.style.cssText = 'position:fixed;left:300px;z-index:2000;transform-origin:0 0';
      document.documentElement.setAttribute('data-rostrum-calm','');
      const select = host.appendChild(document.createElement('select'));
      select.multiple = true;
      select.dataset.rostrumJoin = 'or';
      select.innerHTML = Array.from({length:60}, (_, i) => '<option>U'+i+'</option>').join('');
      const {plate,list,open} = dressSelect(select, {bulk:[{label:'Custom',values:()=>['U1']}]});
      for (const top of [24,800]) for (const scale of [0.75,1,1.25]) {
        host.style.top = top+'px';
        host.style.transform = 'scale('+scale+')';
        open();
        const edge = top === 24 ? 'top' : 'bottom';
        offsets.push(Math.abs(plate.getBoundingClientRect()[edge]-list.getBoundingClientRect()[edge]));
        closePopupIn(host);
      }
      open();
      const press = key => document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
      const buttons = [];
      for(let i=0;i<6;i++) {
        press('Tab');
        buttons.push(document.activeElement.dataset.bulk || document.activeElement.dataset.join);
      }
      press('ArrowDown');
      press('End');
      const hit = document.activeElement, r = hit.getBoundingClientRect(), box = hit.parentElement.getBoundingClientRect();
      const {scrollHeight, clientHeight, scrollTop} = hit.parentElement;
      let told = 0;
      select.addEventListener('change', () => told++);
      hit.click();
      host.remove();
      closePopupIn(document.body);
      return {offsets,buttons,at:hit.dataset.at,vertical:[r.top,r.bottom,box.top,box.bottom],remaining:scrollHeight-clientHeight-scrollTop,
        told,visible:!plate.style.visibility,removed:!list.isConnected};
    }""")
    assert max(result["offsets"]) <= 1
    assert result["buttons"] == ["all", "none", "invert", "more:0", "or", "and"]
    top, bottom, low, high = result["vertical"]
    assert result["at"] == "59" and result["told"] == 1
    assert abs(result["remaining"]) <= 1
    assert low - 1.25 <= top < bottom <= high + 1.25
    assert result["visible"] and result["removed"]
    assert page.errors == []


def test_scrollbars_follow_reparented_boxes_and_release_removed_ones(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    result = page.evaluate("""async () => {
      const {dressScroll} = await import('../controls/scrollbars.js');
      const root = document.body.appendChild(document.createElement('div'));
      root.innerHTML = '<div></div><div></div>';
      const a = root.firstChild, b = root.lastChild;
      const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
      const box = document.createElement('div');
      box.style.cssText = 'height:80px;width:200px;overflow:auto';
      box.innerHTML = '<div style="height:600px"></div>';
      a.append(box);
      dressScroll(box);
      await frame();
      const count = el => el.querySelectorAll('.rostrum-scrollbar').length;
      const before = count(a);
      b.append(box);
      await frame();
      await frame();
      const moved = [count(a),count(b)];
      for (let i=0; i<3; i++) {
        box.remove();
        await frame();
        a.append(box);
        dressScroll(box);
        await frame();
      }
      const again = count(root);
      box.remove();
      await frame();
      return {before,moved,again,after:count(root)};
    }""")
    assert result == dict(before=2, moved=[0, 2], again=2, after=0)
    assert page.errors == []


def test_pager_retains_safe_integer_counts_and_rejects_bad_storage(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    result = page.evaluate("""async () => {
      const {Pager} = await import('../controls/pager.js'), {readQuery} = await import('../controls/selection.js');
      const host = document.body.appendChild(document.createElement('div')), warnings = [];
      localStorage.setItem('page.bad', '-2');
      const p = new Pager(host, {load(){},storage:'page.bad',perPage:100,report:(what,error) => warnings.push([what,error.name])});
      p.show({total:3000000000,offset:2500000000});
      let rejected = false;
      try {p.show({total:Infinity,offset:0});} catch(error) {rejected = error instanceof RangeError;}
      const v = {filters:[],negatives:[],fillers:[],subject:/^[0-9]{3}$/};
      return {warnings,rejected,perPage:p.perPage,count:p.pageCount(),page:p.field.value,
        duplicated:readQuery('111 111',v).subject,ambiguous:readQuery('111 222',v).unknown};
    }""")
    assert result == dict(warnings=[["pager.read:page.bad", "RangeError"]], rejected=True, perPage=100,
                          count=30000000, page="25000001", duplicated="111", ambiguous=["222"])
    assert page.errors == []
