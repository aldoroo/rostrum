import pytest

from test_browser import _api_page, chromium, demo_url


@pytest.mark.heavy
def test_scene_restart_repaints_names_and_restores_the_canvas(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    if not page.evaluate("rostrum.scene.active"):
        pytest.skip("WebGL is unavailable")
    state = page.evaluate("""async()=>{
      const s=rostrum.scene, box=()=>{const r=s.canvas.getBoundingClientRect();return [r.left,r.top,r.width,r.height]};
      const before=box(),old=s.canvas,names=s.names.map(n=>n.text).join('\\n');
      const {updates}=rostrum,el=document.querySelector('#first');
      updates.passes.set(el,performance.now());
      s.flash({x:1,y:1,w:10,h:10},[1,1,1]);
      s.stop();
      s.flash({x:1,y:1,w:10,h:10},[1,1,1]);
      const stopped=[s.active,s.frame,s.flashes.length,updates.passes.size,old.isConnected];
      s.start();
      const result={before,after:box(),stopped,names,painted:s.namesPainted,texture:s.gl.isTexture(s.nameTexture),pass:s.pass};
      const lost=new Promise(resolve=>s.canvas.addEventListener('webglcontextlost',resolve,{once:true}));
      s.report=name=>{result.warning=name};
      updates.passes.set(el,performance.now());
      s.flash({x:1,y:1,w:10,h:10},[1,1,1]);
      s.gl.getExtension('WEBGL_lose_context').loseContext();
      await lost;
      result.lost=[s.active,s.frame,s.flashes.length,updates.passes.size];
      return result;
    }""")
    assert state["before"][2] > 1440 and state["after"] == pytest.approx(state["before"])
    assert state["stopped"] == [False, 0, 0, 0, False] and state["pass"] is None
    assert state["lost"] == [False, 0, 0, 0] and state["warning"] == "scene.gl"
    assert state["names"] and state["names"] == state["painted"] and state["texture"]
    assert page.errors == []


@pytest.mark.heavy
def test_frame_pauses_and_failed_fences_are_not_draw_times(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    if not page.evaluate("rostrum.scene.active"):
        pytest.skip("WebGL is unavailable")
    state = page.evaluate("""()=>{
      const s=rostrum.scene,gl=s.gl,cam=s.camera,errors=[];
      cam.travel(t=>({x:t*500,y:0,h:2400,tilt:0}),300,()=>{});
      cam.land();
      const landed=[cam.x,cam.travelling,cam.inMotion];
      s.lite=true;s.software=true;
      gl.clientWaitSync=()=>gl.ALREADY_SIGNALED;
      s.fence(performance.now()-30000);
      s.bandRows=30;
      const resumed=[s.mayDraw(),s.drawTook,s.bandRows];
      s.fence(performance.now());
      s.pass={row:5};s.bandRows=5;
      document.dispatchEvent(new Event('visibilitychange'));
      const visible=[s.mayDraw(),s.pass,s.bandRows,!!s.frame];
      s.report=(name,error)=>errors.push([name,error.message]);
      s.fence(performance.now());
      gl.clientWaitSync=()=>gl.WAIT_FAILED;
      const failed=[s.finished(),s.active,s.waiting,s.frame,s.watchFrame];
      return {landed,resumed,visible,failed,errors};
    }""")
    assert state["landed"] == [500, 0, False]
    assert state["resumed"] == [True, 0, 0] and state["visible"] == [True, None, 0, True]
    assert state["failed"] == [False, False, None, 0, 0]
    assert len(state["errors"]) == 1 and "WAIT_FAILED" in state["errors"][0][1]
    assert page.errors == []


@pytest.mark.heavy
def test_orders_and_pins_skip_repeated_measurements(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    state = page.evaluate("""async()=>{
      const {lyingOver}=await import('../table/layout.js');
      let orders=0,reads=0;
      const items=Array.from({length:500},()=>({get o(){orders++;return 0},x:0,y:0,w:5,h:5}));
      const same=lyingOver(items).length,total=orders,raised={x:1,y:1,w:5,h:5,o:2};
      const overlap=lyingOver([raised,...items]);
      const el=document.querySelector('#first'),a=rostrum.objectOf(el);
      a.setScale(1.2);a.togglePin();
      for(const field of ['offsetWidth','offsetHeight']){
        const get=Object.getOwnPropertyDescriptor(HTMLElement.prototype,field).get;
        Object.defineProperty(el,field,{configurable:true,get(){reads++;return get.call(el)}});
      }
      const cam=rostrum.camera;
      cam.jump(cam.x+123,cam.y+350,3000);
      cam.apply();
      reads=0;
      rostrum.holdFrame();
      const r=el.getBoundingClientRect();
      return {same,total,overlap:overlap.length===1&&overlap[0]===raised,reads,dx:r.left-a.pin.x,dy:r.top-a.pin.y};
    }""")
    assert state["same"] == 0 and state["total"] <= 1000 and state["overlap"]
    assert state["reads"] == 0 and abs(state["dx"]) < 1 and abs(state["dy"]) < 1, state
    assert page.errors == []


@pytest.mark.heavy
def test_two_scales_and_tabs_named_like_object_properties_keep_their_places(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    state = page.evaluate("""async()=>{
      const {zonesOf}=await import('../table/table.js');
      const names=['constructor','__proto__','toString'],zones=zonesOf(names);
      const cam=rostrum.camera;
      for (const [tab,zone] of zones) rostrum.zones.set(tab,zone);
      const places=names.map(name=>{
        const z=zones.get(name),at=cam.of(name);
        return [z.x,z.y,at.x,at.y,rostrum.scene.emittersOf(name).length];
      });
      rostrum.flightOn=false;
      rostrum.carry.scale(rostrum.objectOf(document.querySelector('#first')),1.2);
      rostrum.open('details');
      rostrum.carry.scale(rostrum.objectOf(document.querySelector('#third')),1.3);
      await new Promise(resolve=>setTimeout(resolve,650));
      const stored=(tab,id)=>JSON.parse(localStorage.getItem('api-test.rostrumSizes.'+tab))?.[id]?.z;
      return {places,scales:[stored('overview','first'),stored('details','third')]};
    }""")
    assert all(None not in p and p[0] == i * 3000 and p[1] == p[4] == 0 for i, p in enumerate(state["places"]))
    assert state["scales"] == [1.2, 1.3]
    assert page.errors == []


@pytest.mark.heavy
def test_camera_respects_hands_off_touch_text_and_wheel_units(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    state = page.evaluate("""()=>{
      const el=document.querySelector('#first'),label=el.querySelector('h3'),cam=rostrum.camera,input=rostrum.input;
      const range=document.createRange();range.selectNodeContents(label);const box=range.getBoundingClientRect();
      document.caretRangeFromPoint=undefined;
      const pointer=(target,pointerId,pointerType,type='pointerdown')=>target.dispatchEvent(new PointerEvent(type,{
        clientX:box.left+3,clientY:box.top+box.height/2,bubbles:true,pointerType,pointerId,button:0}));
      pointer(label,1,'mouse');
      const grabbed=input.handBusy;
      pointer(label,1,'mouse','pointerup');
      label.dataset.rostrumHandsOff='';
      pointer(el,2,'touch');pointer(label,3,'touch');
      const touch=[input.fingers.size,!!input.pinch];
      pointer(label,3,'touch','pointerup');pointer(el,2,'touch','pointerup');
      const wheel=(target,options)=>target.dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,deltaY:120,...options}));
      const before=[cam.goalX,cam.goalY,cam.goalH];
      const owned=[wheel(label,{}),wheel(label,{ctrlKey:true}),wheel(label,{altKey:true})];
      const after=[cam.goalX,cam.goalY,cam.goalH],zooms=[];
      rostrum.carry.scale=(object,z)=>zooms.push(z);
      for(const [deltaY,deltaMode] of [[36,0],[1,1],[36/innerHeight,2]]){
        rostrum.carry.aim.object=null;
        wheel(el,{deltaY,deltaMode,altKey:true});
      }
      return {grabbed,touch,before,after,owned,zooms};
    }""")
    assert not state["grabbed"] and state["touch"] == [1, False]
    assert state["owned"] == [True, True, True] and state["before"] == state["after"]
    assert len(state["zooms"]) == 3 and state["zooms"][0] < 1
    assert state["zooms"] == pytest.approx([state["zooms"][0]] * 3)
    assert page.errors == []


@pytest.mark.heavy
def test_lazy_uses_the_display_period_and_idle_work_can_be_disabled(chromium, demo_url):
    page = _api_page(chromium, demo_url)
    state = page.evaluate("""async()=>{
      const {Lazy}=await import('../draw/lazy.js'),{Neighbours}=await import('../table/neighbours.js');
      const told=[],n=new Neighbours(rostrum);
      rostrum.options.report=(name,error)=>told.push([name,error.message]);
      window.requestIdleCallback=undefined;
      n.readyAround();n.readyAround();n.stop();
      const lazy=new Lazy({listen(){},isCalm:false,scene:{pace:{period:1000/30}}});
      let next=null;
      const native=window.requestAnimationFrame;
      window.requestAnimationFrame=cb=>{next=cb;return 42};
      try{
        lazy.frameStart=100;
        const ready=lazy.turn();
        next(100+1000/30);
        window.requestAnimationFrame=native;
        const immediate=!lazy.frame;
        await ready;
        await lazy.drained();
        return {immediate,told};
      }finally{lazy.stop();window.requestAnimationFrame=native}
    }""")
    assert state["immediate"] and len(state["told"]) == 1
    assert "requestIdleCallback" in state["told"][0][1]
    assert page.errors == []
