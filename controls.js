// Demo control panel for <levitating-rocks>: edits el.params and each object's params, then
// calls el.update(). Not needed to use the component.
import GUI from 'lil-gui';

await customElements.whenDefined('levitating-rocks');
const el = document.querySelector('levitating-rocks');
const { FORMS, MATERIALS, QUALITY, SCENE_DEFAULTS } = customElements.get('levitating-rocks');
const SEE_THROUGH = Object.keys(MATERIALS).filter((m) => MATERIALS[m].transmission > 0);
const s = el.params;
const initialObjects = el.innerHTML;

/* ------------------------------------------------------------------ */
/*  Random helpers                                                     */
/* ------------------------------------------------------------------ */

const rnd = (a, b, digits = 2) => +(a + Math.random() * (b - a)).toFixed(digits);
const rint = (a, b) => Math.floor(a + Math.random() * (b - a + 1));
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const chance = (p) => Math.random() < p;
const randomSeed = () => rint(1, 999);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// hsl (h in degrees, s and l in 0..1) → #rrggbb
function hsl(h, s, l) {
  const f = (n) => {
    const k = (n + h / 30) % 12;
    return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return '#' + [f(0), f(8), f(4)].map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
}

// Each randomizer changes one section of an object's params, within ranges that look good.
const randomize = {
  form(o) {
    const form = pick(Object.keys(FORMS));
    Object.assign(o, FORMS[form], { form });
    o.width = rnd(0.75, 1.3); o.height = rnd(0.75, 1.35); o.depth = rnd(0.75, 1.3);
    o.peaks = rint(1, 3);
    o.taper = clamp(rnd(o.taper - 0.15, o.taper + 0.15), 0, 0.97);
    o.keel = clamp(rnd(o.keel - 0.15, o.keel + 0.15), 0, 0.97);
  },
  surface(o) {
    o.seed = randomSeed();
    o.jagged = rnd(0.1, 0.5); o.grooves = rnd(0, 0.1, 3); o.lumps = rnd(0, 0.06, 3); o.grit = rnd(0, 0.02, 3);
    o.melt = chance(0.6) ? rnd(0, 0.1) : rnd(0.1, 0.5);
  },
  split(o) {
    o.chunks = chance(0.3) ? 1 : rint(2, 7);
    o.tilt = rnd(0, 0.3); o.crack = rnd(0.3, 2); o.gap = rnd(0.15, 0.6);
  },
  motion(o) {
    o.spin = rnd(0.3, 2); o.counterRotate = chance(0.6);
    o.float = rnd(0.01, 0.08, 3); o.floatSpeed = rnd(0.5, 1.6); o.wobble = rnd(0, 0.05, 3);
    o.drift = chance(0.5) ? 0 : rnd(0.05, 0.4);
  },
  // a preset (random unless given), with its finish varied a little
  material(o, name = pick(Object.keys(MATERIALS))) {
    Object.assign(o, MATERIALS[name], { material: name });
    const vary = (v, k = 0.3) => +clamp(v * rnd(1 - k, 1 + k), 0, 1).toFixed(3);
    o.roughness = vary(o.roughness); o.cutRoughness = vary(o.cutRoughness);
    o.grain = +(o.grain * rnd(0.6, 1.4)).toFixed(2); o.grainScale = rnd(0.7, 1.6);
    if (o.frost > 0) o.frost = vary(o.frost, 0.5);
    if (o.glow > 0) o.glow = vary(o.glow, 0.3);
  },
  transparency(o) {
    o.transmission = rnd(0.75, 1); o.ior = rnd(1.3, 1.6); o.thickness = rnd(0.6, 2.2);
    o.tint = hsl(rnd(0, 360, 0), rnd(0.2, 0.7), rnd(0.6, 0.88)); o.tintDistance = rnd(0.8, 4);
    o.glow = rnd(0, 0.9); o.shadow = false;
  },
  look(o, material) {  // everything but placement
    for (const k of ['form', 'surface', 'split', 'motion']) randomize[k](o);
    randomize.material(o, material);
    if (SEE_THROUGH.includes(o.material) && chance(0.75)) {  // glassy things: smoother, cleaner breaks
      Object.assign(o, { grooves: rnd(0, 0.02, 3), grit: 0, lumps: rnd(0, 0.02, 3), melt: rnd(0.1, 0.45), crack: rnd(0.1, 0.6) });
    }
  },
  light() {
    const warm = chance(0.5);
    Object.assign(s, {
      lightIntensity: rnd(40, 150, 0), lightColor: hsl(warm ? rnd(25, 45, 0) : rnd(190, 220, 0), rnd(0.1, 0.6), rnd(0.86, 0.95)),
      lightDepth: rnd(0.1, 1.5), follow: rnd(6, 20, 1),
      ambient: rnd(0.02, 0.2), reflections: rnd(0.05, 0.4), exposure: rnd(0.85, 1.3),
    });
  },
  backdrop() {
    const hue = rnd(0, 360, 0);
    s.bgInner = hsl(hue, rnd(0.05, 0.3), rnd(0.1, 0.2));
    s.bgOuter = hsl(hue, rnd(0.05, 0.25), rnd(0.02, 0.06));
  },
};

// Rough on-screen radius of an object at rest, for keeping objects apart.
const SIZE = { spire: [2.5, 1.5], boulder: [1.1, 1.3], shard: [1.9, 0.9], slab: [0.7, 1.6], block: [1.0, 1.0] };
function radius(o) {
  const [h, w] = SIZE[o.form] ?? [1.5, 1.2];
  const halfH = h * o.height + (Math.max(1, o.chunks) - 1) * o.gap / 2;
  return Math.max(halfH, w * Math.max(o.width, o.depth)) * o.scale * 0.85 + o.drift;
}

// Put o somewhere random that doesn't overlap `others` (widening the search if it's crowded).
function placeFree(o, others, spreadX = 4.5, spreadY = 2.2) {
  for (let i = 0; i < 400; i++) {
    const grow = 1 + i / 80;
    const x = rnd(-spreadX, spreadX) * grow, y = rnd(-spreadY, spreadY) * grow;
    if (others.every((p) => Math.hypot(p.x - x, p.y - y) > radius(p) + radius(o))) {
      Object.assign(o, { x: +x.toFixed(2), y: +y.toFixed(2), z: rnd(-2, 1) });
      return;
    }
  }
}

function randomizePlacement(o) {
  Object.assign(o, { scale: rnd(0.4, 1), yaw: rint(-180, 180), lean: rint(-25, 25) });
  placeFree(o, el.objects.filter((p) => p !== o));
}

// New looks for every object (from a palette of one to three materials, so the scene hangs
// together), then a fresh non-overlapping layout around one large "hero".
function randomizeAllObjects() {
  const list = el.objects;
  const palette = Object.keys(MATERIALS).sort(() => Math.random() - 0.5).slice(0, rint(1, 3));
  list.forEach((o) => randomize.look(o, pick(palette)));
  const [hero, ...rest] = list;
  Object.assign(hero, { x: rnd(-0.5, 0.5), y: rnd(-0.3, 0.3), z: 0, scale: rnd(0.9, 1.1), yaw: rint(-30, 30), lean: rint(-8, 8) });
  rest.forEach((o) => Object.assign(o, { scale: rnd(0.35, 0.7), yaw: rint(-180, 180), lean: rint(-25, 25) }));
  const placed = [hero];
  for (const o of [...rest].sort((a, b) => radius(b) - radius(a))) {
    placeFree(o, placed, 2.5 + list.length * 0.4);
    placed.push(o);
  }
}

/* ------------------------------------------------------------------ */
/*  Panel                                                              */
/* ------------------------------------------------------------------ */

const refresh = (folder) => folder.controllersRecursive().forEach((c) => c.updateDisplay());
const dice = (folder, label, fn) => folder.add({ [label]: fn }, label).name(`🎲 ${label}`);

const gui = new GUI({ title: 'Levitating rocks', width: 300 });
gui.onChange(() => el.update());

const scene = gui.addFolder('Scene');
scene.add(s, 'drag', { 'object, else scene': 'object', 'whole scene': 'scene', off: 'off' }).name('drag rotates');
scene.add(s, 'zoom', 0.4, 2.5, 0.01);
scene.add(s, 'reducedMotion', { 'when the system asks': 'system', always: 'always', never: 'never' }).name('hold still');
scene.add(el, 'resetView').name('reset view');

// A preset sets everything below it; changing any of those makes it 'custom'.
const quality = gui.addFolder('Quality');
const preset = quality.add(s, 'quality', [...Object.keys(QUALITY), 'custom']).name('preset').onChange((v) => {
  if (QUALITY[v]) { el.setQuality(v); refresh(quality); }
});
const custom = () => { s.quality = 'custom'; preset.updateDisplay(); };
quality.add(s, 'pixelRatio', 0.5, 3, 0.25).name('max pixel ratio').onChange(custom);
quality.add(s, 'maxFps', { 'display rate': 0, 120: 120, 60: 60, 30: 30 }).name('frame-rate cap').onChange(custom);
quality.add(s, 'antialias').name('smooth edges').onChange(custom);
quality.add(s, 'shadows', { off: 0, '512': 512, '1024': 1024, '2048': 2048 }).name('shadow map').onChange(custom);
quality.add(s, 'detail', ['low', 'medium', 'high']).name('mesh detail').onChange(custom);

const light = gui.addFolder('Light (follows mouse)');
dice(light, 'randomize', () => { randomize.light(); refresh(light); });
light.add(s, 'lightIntensity', 0, 400, 1).name('intensity');
light.addColor(s, 'lightColor').name('color');
light.add(s, 'lightDepth', 0, 4, 0.05).name('distance');
light.add(s, 'follow', 1, 40, 0.5).name('follow speed');
light.add(s, 'ambient', 0, 1, 0.01);
light.add(s, 'reflections', 0, 1, 0.01);
light.add(s, 'exposure', 0.2, 3, 0.01);
light.close();

const backdrop = gui.addFolder('Backdrop');
dice(backdrop, 'randomize', () => { randomize.backdrop(); refresh(backdrop); });
backdrop.addColor(s, 'bgInner').name('centre');
backdrop.addColor(s, 'bgOuter').name('edge');
backdrop.close();

// One folder per object, rebuilt whenever objects are added or removed.
const objects = gui.addFolder('Objects');
dice(objects, 'randomize all', () => { randomizeAllObjects(); refreshObjects(); });
const adder = {
  form: 'boulder',
  material: 'graphite',
  add() {
    const rock = el.addObject({ form: adder.form, material: adder.material, seed: randomSeed(), scale: 0.6 });
    placeFree(rock.params, el.objects.filter((p) => p !== rock.params));
    renderObjects(rock.params);
  },
};
objects.add(adder, 'form', Object.keys(FORMS)).name('new object');
objects.add(adder, 'material', Object.keys(MATERIALS)).name('made of');
objects.add(adder, 'add').name('add object');

let objectUIs = [];  // { folder, title }
function renderObjects(open) {
  objectUIs.forEach((u) => u.folder.destroy());
  objectUIs = el.objects.map((o, i) => objectFolder(o, i, o === open));
}
function refreshObjects() {
  for (const u of objectUIs) { refresh(u.folder); u.folder.title(u.title()); }
}

function objectFolder(o, i, open) {
  const title = () => `${i + 1} · ${o.material} ${o.form}`;
  const f = objects.addFolder(title());
  const sync = () => { refresh(f); f.title(title()); };
  dice(f, 'randomize', () => { randomize.look(o); sync(); });

  const place = f.addFolder('Placement');
  dice(place, 'randomize', () => { randomizePlacement(o); sync(); });
  place.add(o, 'x', -8, 8, 0.05);
  place.add(o, 'y', -5, 5, 0.05);
  place.add(o, 'z', -6, 6, 0.05);
  place.add(o, 'scale', 0.2, 2.5, 0.01);
  place.add(o, 'yaw', -180, 180, 1).name('yaw °');
  place.add(o, 'lean', -90, 90, 1).name('lean °');

  const form = f.addFolder('Form');
  dice(form, 'randomize', () => { randomize.form(o); sync(); });
  form.add(o, 'form', Object.keys(FORMS)).onChange((v) => {
    Object.assign(o, FORMS[v]);  // load the form's shape defaults
    sync();
    el.update();
  });
  form.add(o, 'width', 0.3, 2.5, 0.01);
  form.add(o, 'height', 0.3, 2.5, 0.01);
  form.add(o, 'depth', 0.3, 2.5, 0.01);
  form.add(o, 'peaks', 1, 3, 1);
  form.add(o, 'taper', 0, 0.98, 0.01).name('top taper');
  form.add(o, 'keel', 0, 0.98, 0.01).name('bottom taper');

  const surface = f.addFolder('Surface');
  dice(surface, 'randomize', () => { randomize.surface(o); sync(); });
  surface.add(o, 'seed', 1, 999, 1);
  surface.add(o, 'jagged', 0, 0.6, 0.01).name('facets');
  surface.add(o, 'grooves', 0, 0.15, 0.005);
  surface.add(o, 'lumps', 0, 0.1, 0.005);
  surface.add(o, 'grit', 0, 0.03, 0.001);
  surface.add(o, 'melt', 0, 1, 0.01);

  const split = f.addFolder('Split');
  dice(split, 'randomize', () => { randomize.split(o); sync(); });
  split.add(o, 'chunks', 1, 10, 1);
  split.add(o, 'tilt', 0, 0.4, 0.01).name('fracture tilt');
  split.add(o, 'crack', 0, 3, 0.05).name('fracture roughness');
  split.add(o, 'gap', 0, 1.2, 0.01).name('spread');

  const motion = f.addFolder('Motion');
  dice(motion, 'randomize', () => { randomize.motion(o); sync(); });
  motion.add(o, 'spin', 0, 4, 0.05).name('spin speed');
  motion.add(o, 'counterRotate').name('counter-rotate');
  motion.add(o, 'float', 0, 0.2, 0.005).name('float height');
  motion.add(o, 'floatSpeed', 0, 3, 0.05).name('float speed');
  motion.add(o, 'wobble', 0, 0.15, 0.005);
  motion.add(o, 'drift', 0, 1.5, 0.01);
  motion.add(o, 'interactive').name('mouse can turn it');

  const material = f.addFolder('Material');
  dice(material, 'randomize', () => { randomize.material(o); sync(); });
  material.add(o, 'material', Object.keys(MATERIALS)).name('preset').onChange((v) => {
    Object.assign(o, MATERIALS[v]);  // load the preset's values
    sync();
    el.update();
  });
  material.addColor(o, 'color');
  material.add(o, 'metalness', 0, 1, 0.01);
  material.add(o, 'roughness', 0, 1, 0.01);
  material.add(o, 'clearcoat', 0, 1, 0.01);
  material.add(o, 'reflect', 0, 6, 0.05).name('reflections ×');
  material.add(o, 'grain', 0, 3, 0.05);
  material.add(o, 'grainScale', 0.3, 3, 0.05).name('grain scale');
  material.add(o, 'frost', 0, 1, 0.01);
  material.addColor(o, 'cutColor').name('cut face color');
  material.add(o, 'cutRoughness', 0, 1, 0.01).name('cut face roughness');
  material.add(o, 'shadow').name('casts shadow');

  const clear = f.addFolder('Transparency');
  dice(clear, 'randomize', () => { randomize.transparency(o); sync(); });
  clear.add(o, 'transmission', 0, 1, 0.01).name('see-through');
  clear.add(o, 'ior', 1, 2.33, 0.01).name('refraction (IOR)');
  clear.add(o, 'thickness', 0, 4, 0.05);
  clear.addColor(o, 'tint');
  clear.add(o, 'tintDistance', 0.1, 8, 0.05).name('tint distance');
  clear.add(o, 'glow', 0, 2, 0.01);

  f.add({ duplicate() {
    const rock = el.addObject({ ...o, seed: o.seed + 1 });
    placeFree(rock.params, el.objects.filter((p) => p !== rock.params));
    renderObjects(rock.params);
  } }, 'duplicate').name('duplicate');
  f.add({ remove() { el.removeObject(o); renderObjects(); } }, 'remove').name('remove');

  [surface, split, motion, material, clear].forEach((sub) => sub.close());
  if (!open) f.close();
  return { folder: f, title };
}
renderObjects();

/* ------------------------------------------------------------------ */
/*  Info: live performance numbers and what the page downloads         */
/* ------------------------------------------------------------------ */

const info = gui.addFolder('Info');
const perf = info.addFolder('Performance');
const bundle = info.addFolder('Bundle size');
const perfBox = Object.assign(document.createElement('div'), { className: 'lr-info' });
const bundleBox = Object.assign(document.createElement('div'), { className: 'lr-info', textContent: 'measuring…' });
perf.$children.append(perfBox);
bundle.$children.append(bundleBox);
info.close();

const esc = (v) => String(v).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
const row = (k, v) => `<div class="row"><span>${esc(k)}</span><b>${esc(v)}</b></div>`;
const head = (t) => `<div class="head">${esc(t)}</div>`;
const num = (n) => Math.round(n).toLocaleString('en-US');
const size = (b) => (b >= 1048576 ? `${(b / 1048576).toFixed(2)} MB` : `${(b / 1024).toFixed(1)} KB`);

function showPerf() {
  const st = el.stats;
  if (!st) return;
  const heap = performance.memory?.usedJSHeapSize;
  perfBox.innerHTML = [
    head('rendering'),
    row('frame rate', `${st.fps.toFixed(0)} fps`),
    row('CPU per frame', `${st.cpuMs.toFixed(2)} ms`),
    row('draw calls', `${num(st.drawCalls)} (all passes)`),
    row('triangles drawn', num(st.trianglesDrawn)),
    row('canvas', `${st.canvas[0]}×${st.canvas[1]} @ ${st.pixelRatio}x`),
    row('shadow map', st.shadowMap ? `${st.shadowMap[0]}×${st.shadowMap[1]}` : 'off'),
    row('shader programs', st.programs),
    head('scene'),
    row('objects / pieces', `${st.objects} / ${st.pieces}`),
    row('mesh triangles', num(st.triangles)),
    row('geometry memory', size(st.geometryBytes)),
    ...(heap ? [row('JS heap', size(heap))] : []),
    head(`building (${st.mainThreadBuilds ? 'main thread' : `${st.workers} workers`})`),
    ...st.builds.map((b, i) => row(`${i + 1} · ${b.form}`, b.pending ? 'building…' : `${num(b.ms ?? 0)} ms`)),
  ].join('');
}
setInterval(() => { if (!info._closed && !perf._closed) showPerf(); }, 500);

// Every script and stylesheet the page loaded, plus the page itself: raw bytes as served and
// gzip size measured in the browser (re-read from the HTTP cache).
let bundleMeasured = false;
async function measureBundle() {
  bundleMeasured = true;
  const urls = new Set([location.href.split('#')[0]]);
  for (const e of performance.getEntriesByType('resource')) if (/\.(m?js|css)(\?|$)/.test(e.name)) urls.add(e.name);
  const files = await Promise.all([...urls].map(async (url) => {
    const raw = await (await fetch(url)).arrayBuffer();
    const gz = await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
    const name = decodeURIComponent(new URL(url).pathname.split('/').pop() || 'index.html');
    const group = /\/npm\/three@/.test(url) ? 'three.js' : /lil-gui|style\.css|controls\.js|\.html$|\/$/.test(url) ? 'demo page' : 'component';
    return { name, group, raw: raw.byteLength, gzip: gz.byteLength };
  }));
  const groups = ['component', 'three.js', 'demo page'];
  const total = (list) => list.reduce((t, f) => ({ raw: t.raw + f.raw, gzip: t.gzip + f.gzip }), { raw: 0, gzip: 0 });
  const line = (name, f, cls = '') => `<div class="row3 ${cls}"><span>${esc(name)}</span><b>${size(f.raw)}</b><b>${size(f.gzip)}</b></div>`;
  const runtime = total(files.filter((f) => f.group !== 'demo page'));
  bundleBox.innerHTML = [
    `<div class="row3 cols"><span></span><span>raw</span><span>gzip</span></div>`,
    ...groups.flatMap((g) => {
      const list = files.filter((f) => f.group === g).sort((a, b) => b.raw - a.raw);
      return list.length ? [head(g), ...list.map((f) => line(f.name, f)), line('subtotal', total(list), 'total')] : [];
    }),
    head('totals'),
    line('component + three.js', runtime, 'total'),
    line('whole page', total(files), 'total'),
    `<div class="note">Raw is as served (unminified). Gzip is measured here, so it's what a server would send compressed.</div>`,
  ].join('');
}

info.onOpenClose(() => {
  if (info._closed) return;
  if (!perf._closed) showPerf();
  if (!bundleMeasured && !bundle._closed) measureBundle().catch((err) => { bundleBox.textContent = `couldn't measure: ${err.message}`; });
});

/* ------------------------------------------------------------------ */

dice(gui, 'randomize everything', () => {
  randomizeAllObjects();
  randomize.light();
  randomize.backdrop();
  refresh(gui);
  refreshObjects();
});
gui.add({ reset() {
  Object.assign(s, SCENE_DEFAULTS);
  el.innerHTML = initialObjects;
  refresh(gui);
  renderObjects();
  syncInset();
} }, 'reset').name('reset all');

if (innerWidth < 700) gui.close();

// Keep the scene framed beside the panel while it's open on a wide screen.
function syncInset() {
  const open = !gui._closed;  // (the 'closed' class is only set a frame later)
  s.insetRight = open && innerWidth >= 900 ? gui.domElement.offsetWidth + 24 : 0;
  el.update();
}
gui.onOpenClose(syncInset);
addEventListener('resize', syncInset);
syncInset();
