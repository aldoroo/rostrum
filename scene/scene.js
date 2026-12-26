/* The table as a WebGL scene in table units, z up towards the camera, the top of the table at z=0
   Lamps are fixed in the room, objects of the page are lights in the surface
   It draws only when something moved, between two draws the browser carries its picture along with the camera */
import {CAMERA_F, projection} from '../camera/camera.js';
import {GROW_SHARE, SLIDE_EASE, SLIDE_MS} from '../table/object.js';
import {LOWER_STEP, Pace} from './pace.js';
import {ZONE_COLUMN, ZONE_ROW} from '../table/table.js';
import {coarse, wallClock} from '../lib/util.js';

const SCENE_MAX_EMITTERS = 32;
const SCENE_MAX_SCANS = 14;
const SCENE_MAX_SEAMS = 24;
const SCENE_MAX_NAMES = 16;
// the names of the grounds are painted into rows of one texture
const NAME_ROW = 64;
const NAME_WIDE = 1024;
// a name is this tall on the table and stands this far above the ground of its tab
const NAME_HEIGHT = 132;
const NAME_ABOVE = 168;
// grains of the coat flare while the camera moves and this long after it stopped
const MOTION_MS = 650;
// the light of the room comes to a new colour over this time
const ROOM_MS = 1600;
const SCENE_TILE = 1600;
const SCRATCH_TEXELS = 2048;
const SCRATCH_TEXELS_LITE = 1024;
// frames this soon after a long task say nothing about the GPU
const BUSY_MS = 250;
const POLL_GAP_MS = 500;
// a rise of the render scale waits for the camera to rest this long, a canvas of a new size can cost a frame
const REST_MS = 400;
// a new accent light rises over this time, along with the figure it lights
const ACCENT_MS = 900;
// an accent waits this long after the light of its object came on, its glow comes after the outline is drawn
const ACCENT_AFTER_MS = 480;
const MOST_PIXELS = 3500000;
const LOWEST_RATIO = 0.6;
// the light of an object reaches this far past its rim
const LIGHT_REACH = 500;
const FLASH_MS = 720;
const LITE_FRAME_MS = 30;
const LITE_EMITTERS = 10;
// a carried table is drawn this share of the frame past each edge, so a camera that moved on has something to show
const OVER = 0.08;
// a moving table is drawn again once the last draw took no more than 1/REST of the time since it began, with a GPU that is as soon as it is done
const REST = 1;
// lite gives the table no more than half of the machine
const LITE_REST = 2;
// without a GPU a moving table is drawn seldom, no sooner than this after the last draw began and this many times its length, and reaches farther past the frame
const SOFT_MOVING_MS = 400;
const SOFT_REST = 6;
const SOFT_OVER = 0.16;
// a carried table is drawn from above a rising camera, lite from as high as twice
const LITE_RISE = 2;
const RISE = 1 + 2 * OVER;
// with a GPU the table gets fewer pixels when this many draws of a move in a row took this long
// and gets them back when this many took half of it
const SLOW_DRAW_MS = 100;
const SLOW_DRAWS = 5;
const QUICK_DRAWS = 60;
// without a GPU a picture is drawn in bands, one in a frame, a band takes about this long and a picture no more than this many frames
const BAND_MS = 8;
const BAND_MOST_FRAMES = 24;
// a draw is slow only if this many looks found it unfinished, one late look says nothing
const SLOW_LOOKS = 2;
// a moving table with a GPU is drawn again once the eye would step this many pixels, or after this long at the latest
// a slow camera is drawn seldom, a draw shown before the browser took back the buffer of the one before costs frames
const STEP_PX = 20;
const STEP_MOST_MS = 29;
// the picture leads the camera by at most this share of the margin, the rest of the margin lies behind the camera for a turn back
const LEAD = 0.8;
// the time between two draws of a moving table is taken as no longer than this when the place of the eye is counted ahead
const EYE_AHEAD_MOST_MS = 80;
// the rhythm of the display is taken from this many empty frames while the table rests, a lite table counts against it and takes it again every minute, because the window may have moved to another display
const PROBE_FRAMES = 24;
const PROBE_EVERY_MS = 60000;

const SCENE_VERTEX = `#version 300 es
in vec2 corner;void main(){gl_Position=vec4(corner,0.,1.);}`;

const vec3 = values => `vec3(${values.map(v => v.toFixed(3)).join(',')})`;

/* One pass over the joints of an axis, x is the point minus its nearest joint and y the number of its slab from the first joint
   Past the last joint the table goes on in cells of the usual size */
const jointFunction = (name, lines, count, cell) => `vec2 ${name}(float v){
  if(${count}==0)return vec2(1e6,floor(v/${cell}.));
  float d=1e6,n=0.;
  for(int i=0;i<${count};i++){float o=v-${lines}[i];if(abs(o)<abs(d))d=o;n+=step(0.,o);}
  float first=${lines}[0],last=${lines}[${count}-1];
  if(v<first){float b=first-v,m=mod(b,${cell}.),o=m<${cell}.-m?-m:${cell}.-m;n-=ceil(b/${cell}.);if(abs(o)<abs(d))d=o;}
  else if(v>last){float b=v-last,m=mod(b,${cell}.),o=m<${cell}.-m?m:m-${cell}.;n+=floor(b/${cell}.);if(abs(o)<abs(d))d=o;}
  return vec2(d,n);
}`;

/* to brighten the room raise the lamp and leave the table as is */
function fragmentSource({lamp = [0.86, 0.97, 1.08], albedo = [0.205, 0.225, 0.24]} = {}) {
  const SCENE_FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 res,frame,inset;uniform float pixel;uniform vec3 target;uniform float camH,camF,tilt;
uniform int emitters;uniform vec4 rect[${SCENE_MAX_EMITTERS}];uniform vec4 tint[${SCENE_MAX_EMITTERS}];
uniform int scans;uniform vec4 scanRect[${SCENE_MAX_SCANS}];uniform float scanHead[${SCENE_MAX_SCANS}];
uniform sampler2D scratches;
uniform int seamsX,seamsY;uniform float seamX[${SCENE_MAX_SEAMS}];uniform float seamY[${SCENE_MAX_SEAMS}];
uniform float motion;uniform vec3 room;
uniform vec3 eye;uniform float seen;
uniform int names;uniform vec4 nameRect[${SCENE_MAX_NAMES}];uniform sampler2D nameRows;
out vec4 color;
// a few wide soft panels hang over the table, turned against its joints, so a reflection is one broad slope of light
const float LAMP_Z=1750.;const vec2 LAMP_CELL=vec2(4300.,3500.);const vec2 LAMP_HALF=vec2(1000.,400.);
const vec2 LAMP_TURN=vec2(.8961,.4439);const vec2 LAMP_SHIFT=vec2(2350.,1500.);
const vec3 LAMP0=${vec3(lamp)};const vec3 ALBEDO=${vec3(albedo)};
const float TILE=${SCENE_TILE}.;
const float COVER_GLOSS=.86;const float COVER_DIM=.16;
// smoothstep with falling edges is undefined in GLSL, every GPU answers its own way
float fall(float high,float low,float x){return 1.-smoothstep(low,high,x);}
float box(vec2 p,vec2 h){vec2 d=abs(p)-h;return length(max(d,0.))+min(max(d.x,d.y),0.);}
vec3 ground(vec2 p){return texture(scratches,p/TILE).rgb;}
vec2 lampCell(vec2 q){vec2 t=vec2(q.x*LAMP_TURN.x+q.y*LAMP_TURN.y,q.y*LAMP_TURN.x-q.x*LAMP_TURN.y)+LAMP_SHIFT;return mod(t,LAMP_CELL)-LAMP_CELL*.5;}
${jointFunction('jointAcross', 'seamX', 'seamsX', ZONE_COLUMN)}
${jointFunction('jointDown', 'seamY', 'seamsY', ZONE_ROW)}
// a groove around the ground of every tab, the joints between the slabs of the table, by the distance to a joint
float groove(float d){return fall(1.6,.4,abs(d));}
// what the lamps give to a ray leaving the table, the strips reflect in it blurred by the roughness of the surface
float lampsInRay(vec3 p,vec3 r,float rough){
  if(r.z<.02)return 0.;
  float t=(LAMP_Z-p.z)/r.z;vec2 q=p.xy+r.xy*t;
  vec2 c=lampCell(q);
  float blur=max(170.,rough*rough*t*.9);
  float d=box(c,LAMP_HALF);
  return fall(blur,-blur,d)*min(1.,420./blur)*.36;
}
// the light that reaches the table, a pool under each strip with the falloff of distance and angle
float lampsOnTable(vec2 p){
  vec2 c=lampCell(p);
  float d=max(box(c,LAMP_HALF),0.);
  float cosine=LAMP_Z/sqrt(LAMP_Z*LAMP_Z+d*d);
  return cosine*cosine*cosine*cosine;
}
void main(){
  vec2 s=vec2(gl_FragCoord.x,res.y-gl_FragCoord.y)/pixel-res/pixel*.5;
  float ca=cos(tilt),sa=sin(tilt);
  vec3 dv=normalize(vec3(s,-camF));
  vec3 rd=vec3(dv.x,dv.y*ca+dv.z*sa,-dv.y*sa+dv.z*ca);
  vec3 ro=target+vec3(0.,camH*sa,camH*ca);
  float t=-ro.z/rd.z;vec3 p=ro+rd*t;
  // a carried picture is seen from other places, so what depends on the eye is counted from where the eye will be
  float eyeH=camH;
  if(seen>0.){s=(p.xy-eye.xy)*camF/eye.z;rd=normalize(vec3(s,-camF));eyeH=eye.z;}
  vec3 v=-rd;
  vec3 g=ground(p.xy);
  vec3 LAMP=LAMP0*room;
  // from high above a joint is thinner than a pixel, there it is drawn a pixel wide
  float span=eyeH/camF;
  vec2 across=jointAcross(p.x),down=jointDown(p.y);
  float joint=fall(max(1.6,span*1.2),.4,min(abs(across.x),abs(down.x)));
  // every slab was poured on its own, a little lighter or darker and a little more or less polished
  vec2 slab=vec2(across.y,down.y);
  float pour=fract(sin(dot(slab,vec2(41.3,289.1)))*43758.5453),polish=fract(pour*57.31);
  float e=1.8;
  // the slope of the surface from four points around
  float hx=(ground(p.xy-vec2(e,0.)).r-ground(p.xy+vec2(e,0.)).r)*.05+(groove(across.x-e)-groove(across.x+e))*3.;
  float hy=(ground(p.xy-vec2(0.,e)).r-ground(p.xy+vec2(0.,e)).r)*.05+(groove(down.x-e)-groove(down.x+e))*3.;
  vec3 n=normalize(vec3(-hx,-hy,2.*e/.9));
  float rough=clamp(.5+g.g*.2+g.b*.2+(polish-.5)*.09,.05,1.);
  float coat=clamp(.16+g.r*.4+g.g*.14+g.b*.25,.05,1.);
  vec3 albedo=ALBEDO*(1.-.14*g.b)*(.93+.14*pour)*(1.-.45*joint);
  const float f0=.04;
  vec3 r=reflect(rd,n);
  float fresnel=f0+(1.-f0)*pow(1.-max(dot(n,v),0.),5.);
  float pool=lampsOnTable(p.xy);
  float level=.05+.085*pool;
  vec3 lit=albedo*level*LAMP;
  vec3 gloss=LAMP*fresnel*(lampsInRay(p,r,rough)*1.15+lampsInRay(p,r,coat)*.13);
  float near=1.-smoothstep(camF*1.15,camF*1.8,eyeH);
  // the steep wall of a scuff catches a lamp the flat top misses, a short soft glint that slides as the camera moves
  vec3 wall=normalize(vec3(-hx*7.,-hy*7.,2.*e/.9));
  gloss+=LAMP*lampsInRay(p,reflect(rd,wall),.1)*smoothstep(.05,.24,g.r)*.05*near;
  // a few grains in the coat, each tilted its own way, a grain flares only while its mirror direction passes over a lamp
  vec2 grain=floor(p.xy/13.);
  float seedG=fract(sin(dot(grain,vec2(127.1,311.7)))*43758.5453);
  if(seedG>.991&&near*motion>0.){
    vec2 at=grain*13.+vec2(fract(seedG*91.7),fract(seedG*37.3))*10.+1.5;
    vec3 tiltG=normalize(vec3(fract(seedG*13.1)-.5,fract(seedG*29.7)-.5,1.5));
    float flare=lampsInRay(p,reflect(rd,tiltG),.05);
    float dist=length(p.xy-at);
    gloss+=LAMP*flare*(fall(1.3,.2,dist)*1.6+.08*exp(-dist/2.2))*near*motion;
  }
  // the name of a ground is ground into the slab above it, the frosted cut scatters the light of the room and reads from high above
  float high=smoothstep(camF*1.15,camF*1.8,eyeH);
  if(high>0.)for(int i=0;i<names;i++){
    vec4 q=nameRect[i];vec2 u=(p.xy-q.xy)/q.zw;
    if(u.x<0.||u.x>1.||u.y<0.||u.y>1.)continue;
    float cut=textureLod(nameRows,vec2(u.x,(float(i)+u.y)/${SCENE_MAX_NAMES}.),clamp(log2(span*${NAME_ROW}./q.w),0.,2.)).r;
    lit+=LAMP*cut*high*(.05+.2*pool);
  }
  // objects are emitters in the surface, their light scatters in its top layer around them
  float cover=0.;
  for(int i=0;i<emitters;i++){
    vec2 c=rect[i].xy+rect[i].zw*.5;
    float d=box(p.xy-c,rect[i].zw*.5);
    // every pixel walks every object, so a term is counted only as far as the screen can show it
    if(d>700.)continue;
    vec3 light=tint[i].rgb*abs(tint[i].a);
    if(tint[i].a<0.){
      if(d>90.)continue;
      float inside=fall(.7,-.7,d);
      float fromLeft=p.x-rect[i].x;
      lit+=light*inside*(.0022+.052*exp(-max(fromLeft,0.)/64.));
      lit+=light*inside*fall(2.6,1.4,fromLeft)*.62;
      lit+=light*.016*exp(-max(d,0.)/12.)*fall(26.,0.,abs(p.x-rect[i].x));
      continue;
    }
    float out_=max(d,0.);
    float spill=.0016*exp(-out_/230.);
    if(out_<330.)spill+=.009*exp(-out_/54.);
    if(out_<70.)spill+=.022*exp(-out_/10.);
    lit+=light*spill*(1.+.3*g.r+.4*g.g);
    if(d>1.4)continue;
    float inside=fall(.7,-.7,d);
    float rim=fall(1.4,.2,abs(d));
    cover=max(cover,inside*min(1.,tint[i].a*4.));
    float fromTop=1.-smoothstep(rect[i].y,rect[i].y+rect[i].w,p.y);
    float edgeLit=.72+.56*fromTop;
    lit+=light*inside*(.003+.017*exp(min(d,0.)/20.)*edgeLit);
    lit+=light*rim*.15*edgeLit;
  }
  // an object waiting for data has a point of light on its rim with a tail behind it, when the data land one pass of light goes down it
  for(int i=0;i<scans;i++){
    vec4 q=scanRect[i];
    float d=box(p.xy-q.xy-q.zw*.5,q.zw*.5);
    if(d>70.)continue;
    vec3 scanLight=LAMP0*vec3(.62,.88,1.);
    float head=scanHead[i];
    if(head<0.){
      float y=q.y+q.w*(-head)*1.12-q.w*.06;
      float strength=sin(3.1416*(-head));
      lit+=scanLight*fall(.7,-.7,d)*strength*(.11*exp(-abs(p.y-y)/9.)+.03*exp(-max(y-p.y,0.)/110.)*step(p.y,y));
      continue;
    }
    vec2 l=p.xy-q.xy;
    float per=2.*(q.z+q.w),top=abs(l.y),right=abs(l.x-q.z),bottom=abs(l.y-q.w),leftSide=abs(l.x),least=min(min(top,right),min(bottom,leftSide));
    float along=least==top?l.x:least==right?q.z+l.y:least==bottom?q.z+q.w+q.z-l.x:per-l.y;
    float behind=mod(head*per-along+per,per);
    // the light fades ahead of its point too, a glow cut off there would show as a straight edge
    float tail=max(exp(-behind/190.),exp(-(per-behind)/16.));
    lit+=scanLight*tail*(fall(2.4,.8,abs(d))*.62+.05*exp(-abs(d)/14.));
  }
  // objects dim the lamp reflections, so text on an object never stands on a bright lamp
  lit=lit*(1.-COVER_DIM*cover)+gloss*(1.-COVER_GLOSS*cover);
  // lens falloff, the cosine of the angle off the axis to the fourth power, with a tighter vignette on top
  float off=length(s)/camF;float cosine=1./sqrt(1.+off*off);
  lit*=pow(cosine,4.)*(1.-.5*smoothstep(.22,.62,length(s/frame)));
  // a filmic curve and a grade, the shadows lean to teal and the highlights stay neutral
  lit*=1.15;
  vec3 m=(lit*(2.51*lit+.03))/(lit*(2.43*lit+.59)+.14);
  m=mix(m*vec3(.9,1.,1.07),m,smoothstep(0.,.5,dot(m,vec3(.33))));
  m=pow(clamp(m,0.,1.),vec3(1./2.2));
  // dither against banding in dark gradients, counted from the corner of the frame so a margin past its edges does not shift it
  float dither=fract(52.9829189*fract(dot(gl_FragCoord.xy-inset,vec2(.06711056,.00583715))))-.5;
  color=vec4(m+dither/255.,1.);
}`;
  return SCENE_FRAGMENT;
}

/* a seeded generator, the scuffs of the table are the same on every load */
function seeded(seed) {
  let h = 2166136261;
  for (const ch of seed) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return () => {
    h = (h + 0x6D2B79F5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* paints the tile, red holds the depth of scratches, green the duller areas left by wiping, blue the rings left by glassware */
function paintScratches(texels) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = texels;
  const ctx = canvas.getContext('2d'), rnd = seeded('table'), size = SCENE_TILE, k = texels / size, wipe = -0.32;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, texels, texels);
  ctx.scale(k, k);
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  const marks = [];
  for (let i = 0; i < 60; i++) marks.push({x: rnd() * size, y: rnd() * size, len: size * (0.2 + rnd() * 0.5), turn: wipe + (rnd() - 0.5) * 0.1, bend: (rnd() - 0.5) * 60, style: `rgba(0,255,0,${0.03 + rnd() * 0.05})`, width: 30 + rnd() * 110});
  for (let i = 0; i < 900; i++) marks.push({x: rnd() * size, y: rnd() * size, len: 14 + rnd() ** 2.4 * 170, turn: rnd() < 0.8 ? wipe + (rnd() - 0.5) * 0.34 : rnd() * Math.PI, bend: (rnd() - 0.5) * 5, style: `rgba(255,0,0,${0.04 + rnd() * 0.13})`, width: 0.5 + rnd() * 0.9});
  for (let i = 0; i < 34; i++) marks.push({x: rnd() * size, y: rnd() * size, len: size * (0.22 + rnd() * 0.5), turn: wipe + (rnd() - 0.5) * 0.2, bend: (rnd() - 0.5) * 90, style: `rgba(255,0,0,${0.06 + rnd() * 0.13})`, width: 0.7 + rnd() * 0.9});
  const rings = Array.from({length: 8}, () => ({x: rnd() * size, y: rnd() * size, r: 26 + rnd() * 48, from: rnd() * Math.PI * 2, arc: Math.PI * (0.8 + rnd() * 1.2), width: 1 + rnd() * 2}));
  for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) {
    for (const m of marks) {
      // the tile repeats, a neighbour paints here only what reaches over the edge
      const x = m.x + dx, y = m.y + dy, reach = m.len + m.width + Math.abs(m.bend);
      if (x + reach < 0 || x - reach > size || y + reach < 0 || y - reach > size) continue;
      ctx.strokeStyle = m.style;
      ctx.lineWidth = m.width;
      const cos = Math.cos(m.turn), sin = Math.sin(m.turn);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + cos * m.len * 0.5 - sin * m.bend, y + sin * m.len * 0.5 + cos * m.bend, x + cos * m.len, y + sin * m.len);
      ctx.stroke();
    }
    for (const r of rings) {
      ctx.strokeStyle = 'rgba(0,0,255,.26)';
      ctx.lineWidth = r.width;
      ctx.beginPath();
      ctx.arc(r.x + dx, r.y + dy, r.r, r.from, r.from + r.arc);
      ctx.stroke();
    }
  }
  const worn = document.createElement('canvas');
  worn.width = worn.height = texels;
  const soft = worn.getContext('2d');
  soft.filter = 'blur(1.5px)';
  for (const dx of [-texels, 0, texels]) for (const dy of [-texels, 0, texels]) soft.drawImage(canvas, dx, dy);
  return worn;
}

/** @type {HTMLCanvasElement | null} */
let tile = null;

/* The tile is the same for every scene of a page and slow to paint without a GPU, so the next table takes the one painted for the last */
function scratchTile(texels) {
  if (tile && tile.width === texels) return tile;
  const painted = paintScratches(texels);
  // a GPU that was reset leaves a canvas empty
  painted.addEventListener('contextlost', () => {
    if (tile === painted) tile = null;
  });
  tile = painted;
  return painted;
}

function compileProgram(gl, material) {
  const compile = (type, source, name) => {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(`scene: ${name} shader failed to compile: ${gl.getShaderInfoLog(shader)}`);
    return shader;
  };
  const program = gl.createProgram();
  gl.attachShader(program, compile(gl.VERTEX_SHADER, SCENE_VERTEX, 'vertex'));
  gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fragmentSource(material), 'fragment'));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(`scene: the program failed to link: ${gl.getProgramInfoLog(program)}`);
  gl.useProgram(program);
  return program;
}

export {NAME_ABOVE};

export class Scene {
  /* isLaid(tab) says whether a tab lies on the table right now, rampOf(owner, clock) how far the light of an object has come on, onDrawn(view) runs after each draw */
  constructor({camera, isLaid, rampOf, material, onDrawn, onPause = () => {}, scans = (/** @type {number} */ _clock) => [], trace, report}) {
    this.camera = camera;
    this.isLaid = isLaid;
    this.rampOf = rampOf;
    this.material = material;
    this.onDrawn = onDrawn;
    this.onPause = onPause;
    this.trace = trace;
    this.report = report;
    /** @type {WebGL2RenderingContext | null} */
    this.gl = null;
    this.lost = false;
    /** @type {any} */
    this.canvas = null;
    this.scans = scans;
    /** @type {Record<string, any>} */
    this.uniforms = {};
    // the picture being drawn in bands, the texture its bands go to and how long a row of a band takes, see band
    /** @type {{picture: any, row: number, asked: boolean} | null} */
    this.pass = null;
    /** @type {{frame: WebGLFramebuffer, texture: WebGLTexture, wide: number, tall: number} | null} */
    this.sheet = null;
    this.bandRows = 0;
    this.rowMs = Infinity;
    this.frame = 0;
    this.watchFrame = 0;
    /** @type {Record<string, any[]>} */
    this.emitters_ = Object.create(null);
    this.offsets = Object.create(null);
    this.seams = {x: new Float32Array(0), y: new Float32Array(0)};
    /** @type {{text: string, x: number, y: number}[]} */
    this.names = [];
    this.namesPainted = '';
    this.movedAt = -Infinity;
    this.lastView = '';
    this.room = {from: [1, 1, 1], to: [1, 1, 1], at: -Infinity};
    /** @type {any[]} */
    this.flashes = [];
    this.lastDraw = 0;
    this.lastBusy = -Infinity;
    this.ratio = 0;
    // the part of the highest render scale in use, so a window made large and small again gets its pixels back
    this.share = 1;
    this.pace = new Pace();
    this.rising = null;
    this.riseTimer = 0;
    this.probeTimer = 0;
    this.probeFrame = 0;
    this.lastKept = 0;
    this.gpuName = '';
    this.lite = coarse();
    this.liteByDevice = this.lite;
    this.software = false;
    // the camera of the last draw and whether it filled the margin too, its GPU work still under way, when it began and how long the last finished one took
    this.drawn = null;
    this.drawnWhole = false;
    this.waiting = null;
    this.drawBegan = -Infinity;
    this.polledAt = -Infinity;
    this.drawTook = 0;
    // when the picture on the canvas was begun
    this.pictureAt = -Infinity;
    // the margin past the frame in pixels of the page and in pixels of the canvas
    this.margin = {x: 0, y: 0};
    this.inset = {x: 0, y: 0};
    this.over = OVER;
    this.carriedBy = '';
    // the time between the last two draws of a moving table
    this.drawEvery = 30;
    this.slowDraws = 0;
    this.quickDraws = 0;
    // how many times the end of the draw under way was looked for and not found
    this.looks = 0;
    // the camera at the last draw and how far in frame pixels it may go before a moving table is drawn again
    this.stood = null;
    this.step = STEP_PX;
    this.visibility = () => {
      this.forgetTiming();
      this.pass = null;
      if (!document.hidden) this.request();
    };
  }

  get active() {
    return !!this.gl && !this.lost;
  }

  start() {
    const canvas = document.createElement('canvas');
    canvas.id = 'rostrumCanvas';
    canvas.setAttribute('aria-hidden', 'true');
    const gl = canvas.getContext('webgl2', {antialias: false, alpha: false});
    if (!gl) throw new Error('scene: this browser gives no WebGL2 context, the table cannot be rendered');
    this.canvas = canvas;
    const names = gl.getExtension('WEBGL_debug_renderer_info');
    this.gpuName = names ? String(gl.getParameter(names.UNMASKED_RENDERER_WEBGL)) : '';
    // with software rendering the table starts at its lowest scale, its long tasks would hide the slowness from keepUp
    if (/swiftshader|basic render|llvmpipe|software/i.test(this.gpuName)) {
      this.lite = true;
      this.liteByDevice = true;
      this.software = true;
      this.share = 0;
      console.warn(`${wallClock()} scene: no GPU, ${this.gpuName}, the table is drawn at the lowest scale with fewer lights, less often than the frames come, and the browser carries its picture in between`);
    }
    this.gl = gl;
    try {
      this.setup(gl);
    } catch (error) {
      this.stop();
      throw error;
    }
    if (PerformanceObserver.supportedEntryTypes.includes('longtask')) {
      this.busy = new PerformanceObserver(() => {
        this.lastBusy = performance.now();
      });
      this.busy.observe({entryTypes: ['longtask']});
    }
    document.addEventListener('visibilitychange', this.visibility);
    document.body.prepend(canvas);
    // a scene that was stopped and started again has a new canvas, what happens to the old one is not about the table any more
    canvas.addEventListener('webglcontextlost', (/** @type {Event} */ e) => {
      if (!this.gl || this.canvas !== canvas) return;
      e.preventDefault();
      this.lost = true;
      this.pause();
      this.trace('gl.lost');
      tile = null;
      this.report('scene.gl', new Error('the WebGL context of the table was lost'));
    });
    // a phone takes the GPU away from a background page, so everything is rebuilt when the context comes back
    canvas.addEventListener('webglcontextrestored', () => {
      if (this.canvas !== canvas || this.gl !== gl) return;
      this.trace('gl.restored');
      try {
        this.setup(gl);
      } catch (error) {
        this.stop();
        this.report('scene.restore', error);
        return;
      }
      this.resize();
      this.probeDisplay();
    });
    this.resize();
    this.probeDisplay();
  }

  forgetTiming() {
    this.drawBegan = -Infinity;
    this.drawTook = 0;
    this.bandRows = 0;
    this.lastDraw = 0;
  }

  pause() {
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    if (this.watchFrame) cancelAnimationFrame(this.watchFrame);
    this.watchFrame = 0;
    clearTimeout(this.riseTimer);
    this.rising = null;
    clearTimeout(this.probeTimer);
    if (this.probeFrame) cancelAnimationFrame(this.probeFrame);
    this.probeFrame = 0;
    if (this.active && this.waiting) this.gl.deleteSync(this.waiting);
    this.waiting = null;
    this.pass = null;
    this.sheet = null;
    this.flashes.length = 0;
    this.onPause();
  }

  stop() {
    document.removeEventListener('visibilitychange', this.visibility);
    if (this.busy) this.busy.disconnect();
    if (!this.gl) return;
    this.pause();
    const lose = this.gl.getExtension('WEBGL_lose_context');
    this.gl = null;
    if (lose) lose.loseContext();
    this.canvas.remove();
    this.canvas = null;
  }

  setup(gl) {
    // a context that came back knows nothing of the draw that was under way
    this.lost = false;
    this.forgetTiming();
    this.carriedBy = '';
    this.waiting = null;
    this.drawn = null;
    this.drawnWhole = false;
    this.pass = null;
    this.sheet = null;
    const program = compileProgram(gl, this.material);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const corner = gl.getAttribLocation(program, 'corner');
    gl.enableVertexAttribArray(corner);
    gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, scratchTile(this.lite ? SCRATCH_TEXELS_LITE : SCRATCH_TEXELS));
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    const anisotropy = gl.getExtension('EXT_texture_filter_anisotropic');
    if (anisotropy) gl.texParameterf(gl.TEXTURE_2D, anisotropy.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    for (const name of ['res', 'frame', 'inset', 'eye', 'seen', 'pixel', 'target', 'camH', 'camF', 'tilt', 'emitters', 'rect', 'tint', 'scans', 'scanRect', 'scanHead', 'scratches', 'seamsX', 'seamsY', 'seamX', 'seamY', 'motion', 'room', 'names', 'nameRect', 'nameRows']) this.uniforms[name] = gl.getUniformLocation(program, name);
    gl.uniform1i(this.uniforms.scratches, 0);
    gl.uniform1i(this.uniforms.nameRows, 1);
    this.nameTexture = gl.createTexture();
    this.namesPainted = '';
    this.paintNames();
  }

  highestRatio() {
    // a phone has many pixels and a small GPU, the table is soft enough to do with fewer
    const most = this.lite ? 0.75 : 1.5;
    return Math.min(most, window.devicePixelRatio || 1, Math.sqrt(MOST_PIXELS / (innerWidth * innerHeight)));
  }

  resize() {
    const {gl, canvas} = this;
    if (!this.active) return;
    const highest = this.highestRatio(), ratio = Math.min(highest, Math.max(LOWEST_RATIO, highest * this.share));
    // the margin is whole pixels of the canvas around the pixels a canvas without it would have, so the part in the frame is drawn in the same points
    const inner = {x: Math.round(innerWidth * ratio), y: Math.round(innerHeight * ratio)};
    const over = this.software ? SOFT_OVER : OVER;
    const inset = {x: Math.round(innerWidth * over * ratio), y: Math.round(innerHeight * over * ratio)};
    const margin = {x: innerWidth * inset.x / inner.x, y: innerHeight * inset.y / inner.y};
    const width = inner.x + 2 * inset.x, height = inner.y + 2 * inset.y;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      gl.viewport(0, 0, width, height);
      this.drawn = null;
      // the bands of a picture of the old size would not fill the new canvas
      this.pass = null;
    }
    canvas.style.width = `${innerWidth + 2 * margin.x}px`;
    canvas.style.height = `${innerHeight + 2 * margin.y}px`;
    if (margin.x !== this.margin.x || margin.y !== this.margin.y) this.drawn = null;
    this.margin = margin;
    this.inset = inset;
    this.over = over;
    this.ratio = ratio;
    this.request();
  }

  /* The table is drawn less often than the frames come, a draw takes most of a frame
     Between two draws the browser carries the drawn picture with the camera, the table is flat, so a moved, scaled and tilted picture is right
     A draw of a standing table leaves the margin empty, so only a draw that filled it is carried */
  carry() {
    const {canvas} = this;
    if (!canvas) return;
    const {x, y} = this.margin, d = this.drawnWhole ? this.drawn : null, c = this.view();
    const transform = !d || (d.x === c.x && d.y === c.y && d.h === c.h && !c.tilt)
      ? `translate(${-x}px,${-y}px)`
      : `${projection(innerWidth / 2, innerHeight / 2, c.h, c.tilt)} translate(${d.x - c.x}px,${d.y - c.y}px) scale(${d.h / CAMERA_F}) translate(${-innerWidth / 2 - x}px,${-innerHeight / 2 - y}px)`;
    if (transform === this.carriedBy) return;
    canvas.style.transform = transform;
    this.carriedBy = transform;
  }

  /* The camera a draw is made for, ahead of the camera as far as the margin allows and from the height it is rising to
     A flight is drawn where it is, a standing camera exactly where it stands */
  ahead() {
    const c = this.view(), {goalX, goalY, goalH, travelling} = this.camera;
    if (travelling) return {...c, tilt: 0};
    const h = Math.max(c.h, Math.min(goalH, c.h * (this.lite ? LITE_RISE : RISE))), k = h / CAMERA_F, reach = (goal, at, most) => at + Math.max(-most, Math.min(most, goal - at));
    return {x: reach(goalX, c.x, this.margin.x * k * LEAD), y: reach(goalY, c.y, this.margin.y * k * LEAD), h, tilt: 0};
  }

  /* Where the eye will be halfway to the next draw
     The lens falloff and the lamp reflections belong to the eye, so they are counted for the middle of the time a picture is carried */
  eyeAhead() {
    const c = this.view(), cam = this.camera, half = Math.min(this.drawEvery, EYE_AHEAD_MOST_MS) / 2;
    if (cam.travelling) return c;
    const toward = (at, speed, goal) => (speed >= 0 ? Math.min(at + speed * half, Math.max(at, goal)) : Math.max(at + speed * half, Math.min(at, goal)));
    return {x: toward(c.x, cam.vx, cam.goalX), y: toward(c.y, cam.vy, cam.goalY), h: toward(c.h, cam.vh, cam.goalH)};
  }

  /* The next draw waits for the GPU to finish the last one
     Lite waits as long again, without a GPU a moving table waits much longer, a standing table is drawn as soon as the GPU is free */
  mayDraw() {
    if (!this.finished()) return false;
    const moving = this.camera.inMotion, since = performance.now() - this.drawBegan;
    if (this.lite) {
      if (this.software && moving) return since >= Math.max(SOFT_MOVING_MS, this.drawTook * SOFT_REST);
      return since >= Math.max(LITE_FRAME_MS * this.pace.scale, this.drawTook * LITE_REST);
    }
    if (!moving) return true;
    if (this.drawnWhole && since < STEP_MOST_MS && this.stepped() < this.step) return false;
    return since >= this.drawTook * REST;
  }

  /* how many pixels the eye would step in the frame if the table were drawn now */
  stepped() {
    const c = this.view(), was = this.stood;
    if (!was) return Infinity;
    return Math.hypot(c.x - was.x, c.y - was.y) * CAMERA_F / c.h + Math.abs(c.h / was.h - 1) * Math.hypot(innerWidth, innerHeight) / 2;
  }

  /* whether the GPU is done with the last draw, how long it took is noted the first time it is */
  finished() {
    const {gl} = this;
    if (!this.waiting) return true;
    if (!this.active) return false;
    const status = gl.clientWaitSync(this.waiting, 0, 0), now = performance.now();
    if (status === gl.WAIT_FAILED) {
      if (!gl.isContextLost()) {
        const code = gl.getError();
        this.stop();
        this.report('scene.fence', new Error(`clientWaitSync returned WAIT_FAILED (WebGL error ${code}), scene stopped`));
      }
      return false;
    }
    if (now - this.polledAt > POLL_GAP_MS) this.forgetTiming();
    this.polledAt = now;
    if (status === gl.TIMEOUT_EXPIRED) {
      this.looks += 1;
      return false;
    }
    gl.deleteSync(this.waiting);
    this.waiting = null;
    if (!Number.isFinite(this.drawBegan)) return true;
    this.drawTook = now - this.drawBegan;
    this.weigh();
    return true;
  }

  /* With a GPU the table follows only the time of its own draws, a slow frame of a heavy page says nothing about it */
  weigh() {
    if (this.lite || !this.drawnWhole || performance.now() - this.lastBusy < BUSY_MS) return;
    const slow = this.drawTook > SLOW_DRAW_MS && this.looks >= SLOW_LOOKS;
    this.slowDraws = slow ? this.slowDraws + 1 : 0;
    this.quickDraws = this.drawTook <= SLOW_DRAW_MS / 2 || this.looks < SLOW_LOOKS ? this.quickDraws + 1 : 0;
    if (this.quickDraws >= QUICK_DRAWS && this.share < 1 && !this.rising) {
      this.quickDraws = 0;
      this.rising = 'raise';
      this.riseAtRest();
    }
    if (this.slowDraws < SLOW_DRAWS) return;
    this.slowDraws = 0;
    this.quickDraws = 0;
    this.rising = null;
    if (this.ratio > LOWEST_RATIO) {
      this.share = Math.max(LOWEST_RATIO, this.ratio * LOWER_STEP) / this.highestRatio();
      this.resize();
      console.warn(`${wallClock()} scene: draws of the moving table take over ${SLOW_DRAW_MS} ms, render scale lowered to ${this.ratio.toFixed(2)}`);
    } else {
      this.lite = true;
      this.resize();
      this.probeDisplay();
      console.warn(`${wallClock()} scene: draws of the moving table still take over ${SLOW_DRAW_MS} ms at the lowest render scale, the table is drawn with fewer lights and at a slower rhythm`);
    }
  }

  /* the end of a draw is looked for on every frame, a table at rest would note the time only with the next movement */
  watch() {
    if (this.watchFrame) return;
    this.watchFrame = requestAnimationFrame(() => {
      this.watchFrame = 0;
      if (this.active && !this.finished() && this.waiting) this.watch();
    });
  }

  request() {
    if (!this.active) return;
    this.carry();
    // what asks for the table while a picture is drawn in bands gets the next picture, see band
    if (this.pass) this.pass.asked = true;
    this.later();
  }

  later() {
    if (this.active && !this.frame) this.frame = requestAnimationFrame(now => this.own(now));
  }

  /* A frame the table asked for itself, to fade a light or let the grains die out
     While the camera moves it waits, the camera draws the table through flush */
  own(now) {
    if (this.camera.moving || this.camera.travelling) {
      this.frame = requestAnimationFrame(next => this.own(next));
      return;
    }
    this.draw(now);
  }

  /* the camera moved in this frame, so the table draws in it too and does not lag a frame behind what lies on it */
  flush(now) {
    if (!this.frame) return;
    cancelAnimationFrame(this.frame);
    this.draw(now);
  }

  view() {
    const {x, y, h, tilt} = this.camera;
    return {x, y, h, tilt};
  }

  setEmitters(tab, list) {
    this.emitters_[tab] = list;
  }

  shiftEmitters(tab, dx, dy) {
    for (const r of this.emitters_[tab] || []) {
      r.x += dx;
      r.y += dy;
    }
  }

  setOffset(tab, dx, dy) {
    if (dx || dy) this.offsets[tab] = {x: dx, y: dy};
    else delete this.offsets[tab];
    this.request();
  }

  setSeams({x, y}) {
    if (x.length > SCENE_MAX_SEAMS || y.length > SCENE_MAX_SEAMS) this.report('scene.seams', new Error(`${x.length} and ${y.length} joints of the table, the shader takes ${SCENE_MAX_SEAMS} on an axis, the rest are not drawn`));
    this.seams = {x: Float32Array.from(x.slice(0, SCENE_MAX_SEAMS).map(v => v + 1)), y: Float32Array.from(y.slice(0, SCENE_MAX_SEAMS).map(v => v + 1))};
    this.request();
  }

  /* the names of the grounds, each {text, x, y} with the top left corner of the name in world units */
  setNames(names) {
    if (names.length > SCENE_MAX_NAMES) this.report('scene.names', new Error(`${names.length} names of grounds, the shader takes ${SCENE_MAX_NAMES}, the rest are not drawn`));
    this.names = names.slice(0, SCENE_MAX_NAMES);
    this.paintNames();
    this.request();
  }

  /* the words go into rows of one texture, drawn again only when a word changed */
  paintNames() {
    const {gl} = this, words = this.names.map(name => name.text).join('\n');
    if (!this.active || !this.nameTexture || words === this.namesPainted) return;
    this.namesPainted = words;
    const canvas = document.createElement('canvas');
    canvas.width = NAME_WIDE;
    canvas.height = NAME_ROW * SCENE_MAX_NAMES;
    const ctx = canvas.getContext('2d'), family = getComputedStyle(document.documentElement).getPropertyValue('--rostrum-font').trim() || 'sans-serif';
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#fff';
    ctx.font = `300 ${NAME_ROW * 0.62}px ${family}`;
    ctx.textBaseline = 'middle';
    if ('letterSpacing' in ctx) ctx.letterSpacing = `${NAME_ROW * 0.12}px`;
    this.names.forEach((name, i) => ctx.fillText(name.text.toUpperCase(), 2, NAME_ROW * (i + 0.5), NAME_WIDE - 4));
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.nameTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.activeTexture(gl.TEXTURE0);
  }

  /* the colour of the light of the room as a share of the lamps, [1, 1, 1] is the room as built, it comes to the new colour slowly */
  setRoom(colour) {
    const now = performance.now(), to = colour.slice(0, 3);
    // the same light starts nothing, so a site may set it on a timer
    if (to.every((share, i) => share === this.room.to[i])) return;
    this.room = {from: this.roomAt(now), to, at: now};
    this.request();
  }

  roomAt(now) {
    const {from, to, at} = this.room, t = Math.min(1, (now - at) / ROOM_MS), eased = t * t * (3 - 2 * t);
    return from.map((v, i) => v + (to[i] - v) * eased);
  }

  emittersOf(tab) {
    return this.emitters_[tab] || [];
  }

  get emitterCount() {
    return Object.values(this.emitters_).flat().length;
  }

  flash(rect, tint) {
    if (!this.active) return;
    this.flashes.push({at: performance.now(), ...rect, tint});
    this.request();
  }

  draw(now) {
    this.frame = 0;
    if (!this.active) return;
    if (this.pass) {
      this.band();
      return;
    }
    const moving = this.camera.inMotion;
    if (!this.mayDraw()) {
      this.request();
      return;
    }
    this.lastKept = performance.now();
    // lite is weighed by the gaps between its own slow draws, a table with a GPU by the time its draws take, see weigh
    if (this.lite) this.keepUp(now);
    const wide = this.canvas.width, tall = this.canvas.height;
    // with a GPU the margin is filled only on the move, a standing table costs what one without a margin would
    const whole = this.lite || moving;
    // the picture that is carried between two draws is the one from straight above, the tilt of a flight is given to it by the browser
    const {gl, uniforms} = this, cam = this.ahead(), {rects, tints, used, warming, scanRects, scanHeads, scanning} = this.lights(cam, whole ? 1 + 2 * this.over : 1);
    // a table that stands is seen from where it is drawn, the shader then counts everything the way it would without a margin
    const eye = moving ? this.eyeAhead() : null;
    gl.uniform1f(uniforms.seen, eye ? 1 : 0);
    if (eye) gl.uniform3f(uniforms.eye, eye.x, eye.y, eye.h);
    gl.uniform2f(uniforms.res, wide, tall);
    gl.uniform2f(uniforms.inset, this.inset.x, this.inset.y);
    gl.uniform2f(uniforms.frame, innerWidth, innerHeight);
    gl.uniform1f(uniforms.pixel, this.ratio);
    gl.uniform3f(uniforms.target, cam.x, cam.y, 0);
    gl.uniform1f(uniforms.camH, cam.h);
    gl.uniform1f(uniforms.camF, CAMERA_F);
    gl.uniform1f(uniforms.tilt, cam.tilt);
    gl.uniform1i(uniforms.emitters, used);
    gl.uniform4fv(uniforms.rect, rects);
    gl.uniform4fv(uniforms.tint, tints);
    gl.uniform1i(uniforms.scans, scanning);
    gl.uniform4fv(uniforms.scanRect, scanRects);
    gl.uniform1fv(uniforms.scanHead, scanHeads);
    // grains flare only on the move, on a still frame a lone bright point reads as a dead pixel
    const seen = `${cam.x},${cam.y},${cam.h},${cam.tilt}`, clock = performance.now();
    if (seen !== this.lastView) {
      if (this.lastView) this.movedAt = clock;
      this.lastView = seen;
    }
    // lite has no frames to spare for grains that die out and a light of the room that turns slowly
    const rest = (clock - this.movedAt) / MOTION_MS, motion = this.lite || rest >= 1 ? 0 : 1 - rest * rest * (3 - 2 * rest);
    const turning = !this.lite && clock - this.room.at < ROOM_MS;
    gl.uniform1f(uniforms.motion, motion);
    gl.uniform3fv(uniforms.room, turning ? this.roomAt(clock) : this.room.to);
    const nameRects = new Float32Array(SCENE_MAX_NAMES * 4);
    this.names.forEach((name, i) => nameRects.set([name.x, name.y, NAME_HEIGHT * NAME_WIDE / NAME_ROW, NAME_HEIGHT], i * 4));
    gl.uniform1i(uniforms.names, this.names.length);
    gl.uniform4fv(uniforms.nameRect, nameRects);
    gl.uniform1i(uniforms.seamsX, this.seams.x.length);
    gl.uniform1i(uniforms.seamsY, this.seams.y.length);
    if (this.seams.x.length) gl.uniform1fv(uniforms.seamX, this.seams.x);
    if (this.seams.y.length) gl.uniform1fv(uniforms.seamY, this.seams.y);
    const picture = {cam, view: this.view(), whole, clock, moving, again: warming || motion > 0 || turning};
    // without a GPU the picture is drawn band by band over the next frames, see band
    if (this.software) {
      this.pass = {picture, row: 0, asked: false};
      this.band();
      return;
    }
    if (!whole) {
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(this.inset.x, this.inset.y, wide - 2 * this.inset.x, tall - 2 * this.inset.y);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (!whole) gl.disable(gl.SCISSOR_TEST);
    this.fence(clock);
    this.done(picture);
  }

  /* Without a GPU the processor draws the table and the page gets no frame until it is done, a whole draw takes a fifth of a second and more
     So the picture is drawn into a texture a band in a frame while the browser carries the last one, and goes to the canvas in one copy
     A band takes about BAND_MS, its rows follow the time the bands before it took */
  band() {
    const {gl, pass} = this;
    if (!gl || !pass) return;
    if (!this.finished()) {
      this.later();
      return;
    }
    this.timeBand();
    const {width: wide, height: tall} = this.canvas, sheet = this.sheetOf(wide, tall);
    const rows = Math.min(tall - pass.row, Math.max(Math.ceil(tall / BAND_MOST_FRAMES), Math.floor(BAND_MS / this.rowMs)));
    gl.bindFramebuffer(gl.FRAMEBUFFER, sheet.frame);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(0, pass.row, wide, rows);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.SCISSOR_TEST);
    this.bandRows = rows;
    pass.row += rows;
    const last = pass.row >= tall;
    if (last) {
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
      gl.blitFramebuffer(0, 0, wide, tall, 0, 0, wide, tall, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.fence(performance.now());
    if (!last) {
      this.later();
      return;
    }
    this.pass = null;
    this.done(pass.picture);
    if (pass.asked) this.request();
  }

  /* the texture the bands of a picture gather in, as large as the canvas */
  sheetOf(wide, tall) {
    const {gl, sheet} = this;
    if (sheet && sheet.wide === wide && sheet.tall === tall) return sheet;
    if (sheet) {
      gl.deleteFramebuffer(sheet.frame);
      gl.deleteTexture(sheet.texture);
    }
    const texture = gl.createTexture(), frame = gl.createFramebuffer();
    // a unit the shader does not read, units 0 and 1 hold the scratches and the names
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, wide, tall);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    this.sheet = {frame, texture, wide, tall};
    return this.sheet;
  }

  /* the time of a row of a band, the end of a band is looked for once a frame, so on a fast machine it comes out longer than it was */
  timeBand() {
    if (!this.bandRows || !(this.drawTook > 0)) return;
    const row = this.drawTook / this.bandRows;
    this.rowMs = this.rowMs === Infinity ? row : this.rowMs * 0.7 + row * 0.3;
    this.bandRows = 0;
  }

  /* the end of a draw or of a band is looked for from now on, see finished */
  fence(began) {
    const {gl} = this;
    this.drawBegan = began;
    this.polledAt = began;
    this.looks = 0;
    if (this.waiting) gl.deleteSync(this.waiting);
    this.waiting = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    this.watch();
  }

  /* a picture is on the canvas, from now on the browser carries it along with the camera */
  done({cam, view, whole, clock, moving, again}) {
    if (moving && this.drawnWhole) this.drawEvery = clock - this.pictureAt;
    this.pictureAt = clock;
    this.drawn = cam;
    this.stood = view;
    this.drawnWhole = whole;
    this.carry();
    this.onDrawn(this.view());
    if (again) this.request();
  }

  /* Lite on a machine that cannot keep up gets fewer pixels and gets them back when it can, see pace.js
     It is measured from the gap between two draws of one movement */
  keepUp(now) {
    const gap = now - this.lastDraw, highest = this.highestRatio();
    this.lastDraw = now;
    this.lastKept = performance.now();
    const asked = this.pace.frame(gap, {
      busy: this.lastKept - this.lastBusy < BUSY_MS,
      atFloor: this.ratio <= LOWEST_RATIO,
      atTop: this.software || this.ratio >= highest,
      mayLeaveLite: !this.liteByDevice,
    });
    if (asked === 'lower') {
      this.rising = null;
      this.share = Math.max(LOWEST_RATIO, this.ratio * this.pace.step) / highest;
      this.resize();
      console.warn(`${wallClock()} scene: frames take too long, render scale lowered to ${this.ratio.toFixed(2)}`);
    } else if (asked && !this.rising) {
      this.rising = asked;
      this.riseAtRest();
    }
  }

  /* The rhythm of the display is measured by empty frames while nothing is drawn and no long task runs, a frame with a draw is longer on a slow machine
     A draw, a long task or a hidden page breaks the measuring off, it starts over at the next rest */
  probeDisplay(wait = REST_MS) {
    clearTimeout(this.probeTimer);
    this.probeTimer = setTimeout(() => {
      if (!this.gl) return;
      const started = performance.now();
      if (this.frame || document.hidden || started - this.lastKept < REST_MS || started - this.lastBusy < BUSY_MS) {
        this.probeDisplay();
        return;
      }
      const drawn = this.lastKept, times = [];
      const tick = (/** @type {number} */ at) => {
        this.probeFrame = 0;
        if (!this.gl) return;
        if (this.lastKept !== drawn || this.lastBusy >= started || document.hidden) {
          this.probeDisplay();
          return;
        }
        times.push(at);
        if (times.length <= PROBE_FRAMES) {
          this.probeFrame = requestAnimationFrame(tick);
          return;
        }
        this.measured(times.slice(1).map((t, i) => t - times[i]));
        if (this.lite) this.probeDisplay(PROBE_EVERY_MS);
      };
      this.probeFrame = requestAnimationFrame(tick);
    }, wait);
  }

  measured(gaps) {
    const before = this.pace.scale;
    if (!this.pace.display(gaps)) return;
    console.info(`${wallClock()} scene: the display gives a frame every ${this.pace.period.toFixed(1)} ms, slow and fast frames are counted against it`);
    // a sharpness lowered by the limits of a faster display comes back at once, a slow machine lowers it again by the new ones
    if (!this.lite || this.pace.scale <= before || this.software || (this.share >= 1 && this.liteByDevice)) return;
    this.rising = null;
    this.share = 1;
    if (!this.liteByDevice) this.lite = false;
    this.resize();
    console.info(`${wallClock()} scene: the earlier lowering came from limits of a faster display, the table is drawn at render scale ${this.ratio.toFixed(2)} again`);
  }

  /* a rise is made once the camera has rested, a sudden change of sharpness on the move would be seen */
  riseAtRest() {
    clearTimeout(this.riseTimer);
    this.riseTimer = setTimeout(() => {
      if (!this.rising || !this.gl) return;
      if (performance.now() - this.lastKept < REST_MS) {
        this.riseAtRest();
        return;
      }
      const asked = this.rising;
      this.rising = null;
      this.pace.rose();
      if (asked === 'full') {
        this.lite = false;
        this.resize();
        console.info(`${wallClock()} scene: draws keep up, the table is drawn with all its lights and as often as the GPU allows`);
      } else {
        const highest = this.highestRatio();
        this.share = Math.min(highest, this.ratio / LOWER_STEP) / highest;
        this.resize();
        console.info(`${wallClock()} scene: draws keep up, render scale raised to ${this.ratio.toFixed(2)}`);
      }
      this.request();
    }, REST_MS);
  }

  /* The lights nearest to where the camera looks, as many as the shader takes
     A negative strength means light from the left edge */
  lights(cam, over = 1) {
    const far = Math.max(0, Math.min(1, (cam.h / CAMERA_F - 1.1) / 0.5)), clock = performance.now(), box = this.camera.viewBox(cam.h), halfW = box.halfW * over + LIGHT_REACH, halfH = box.halfH * over + LIGHT_REACH;
    // an emitter out of the frame costs every pixel the same as one in it, so it is skipped, and what has not lit up yet takes no slot
    const inView = r => (r.x < cam.x + halfW && r.x + r.w > cam.x - halfW && r.y < cam.y + halfH && r.y + r.h > cam.y - halfH);
    const all = Object.values(this.emitters_).flat().filter(r => (far > 0 || this.isLaid(r.tab)) && inView(r) && this.rampOf(r.owner, clock) > 0);
    const distance = r => Math.abs(r.x + r.w / 2 - cam.x) + Math.abs(r.y + r.h / 2 - cam.y) * 0.6;
    const most = this.lite ? LITE_EMITTERS : SCENE_MAX_EMITTERS;
    const near = all.length > most ? all.map(r => [distance(r), r]).sort((a, b) => a[0] - b[0]).slice(0, most).map(p => p[1]) : all;
    const rects = new Float32Array(SCENE_MAX_EMITTERS * 4), tints = new Float32Array(SCENE_MAX_EMITTERS * 4);
    let warming = false, used = 0;
    for (const r of near) {
      const ramp = this.rampOf(r.owner, r.kind === 'accent' ? clock - ACCENT_AFTER_MS : clock), rising = r.since ? Math.min(1, (clock - r.since) / ACCENT_MS) : 1;
      const power = (this.isLaid(r.tab) ? ramp : ramp * far) * rising * rising * (3 - 2 * rising);
      if (rising < 1) warming = true;
      // keeps drawing while a light ramps up, an object not seen yet stays at 0 and asks for no frames
      if (ramp < 1 && ramp > 0) warming = true;
      if (power <= 0) continue;
      // the outline goes first and its contents follow, both by the same curve
      const going = r.slide ? 1 - Math.min(1, (clock - r.slide.at) / SLIDE_MS) : 0, left = 1 - SLIDE_EASE(1 - going);
      // an outline that grows hurries after the words that are already there
      const grown = going > 0 && r.slide.dh < 0 ? 1 - SLIDE_EASE(Math.min(1, (1 - going) / GROW_SHARE)) : left;
      if (going > 0) warming = true;
      const off = this.offsets[r.tab];
      rects.set([r.x + (off ? off.x : 0), r.y + (off ? off.y : 0) + (going > 0 ? r.slide.dy * left : 0), r.w, r.h + (going > 0 ? r.slide.dh * grown : 0)], used * 4);
      tints.set([...r.tint.color, (r.tint.edge ? -1 : 1) * r.tint.strength * power], used * 4);
      used++;
    }
    this.flashes = this.flashes.filter(f => clock - f.at < FLASH_MS);
    for (const f of this.flashes) {
      if (used >= SCENE_MAX_EMITTERS) break;
      const t = (clock - f.at) / FLASH_MS;
      rects.set([f.x, f.y, f.w, f.h], used * 4);
      tints.set([f.tint[0], f.tint[1], f.tint[2], -1.5 * (1 - t) * (1 - t)], used * 4);
      used++;
      warming = true;
    }
    const seen = this.scans(clock).filter(inView).slice(0, SCENE_MAX_SCANS), scanRects = new Float32Array(SCENE_MAX_SCANS * 4), scanHeads = new Float32Array(SCENE_MAX_SCANS);
    seen.forEach((scan, i) => {
      scanRects.set([scan.x, scan.y, scan.w, scan.h], i * 4);
      scanHeads[i] = scan.head;
    });
    return {rects, tints, used, warming: warming || seen.length > 0, scanRects, scanHeads, scanning: seen.length};
  }
}
