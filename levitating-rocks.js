import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildRock, mulberry32 } from './rock-geometry.js';

// The shadow-DOM stylesheet sits next to this file. It is loaded before the elements are
// defined, so the component never paints unstyled.
const sheet = new CSSStyleSheet();
sheet.replaceSync(await (await fetch(new URL('./levitating-rocks.css', import.meta.url))).text());

/* ------------------------------------------------------------------ */
/*  Parameters                                                         */
/* ------------------------------------------------------------------ */

// Per-form defaults for the shape parameters. Picking a form loads these.
export const FORMS = {
  spire:   { width: 1, height: 1, depth: 1, peaks: 2, taper: 0.93, keel: 0.85, jagged: 0.28, grooves: 0.065, lumps: 0.025, grit: 0.01,  melt: 0,    chunks: 5 },
  boulder: { width: 1, height: 1, depth: 1, peaks: 1, taper: 0.35, keel: 0.45, jagged: 0.3,  grooves: 0.035, lumps: 0.05,  grit: 0.012, melt: 0.15, chunks: 3 },
  shard:   { width: 1, height: 1, depth: 1, peaks: 1, taper: 0.9,  keel: 0.82, jagged: 0.4,  grooves: 0.02,  lumps: 0.01,  grit: 0.006, melt: 0,    chunks: 1 },
  slab:    { width: 1, height: 1, depth: 1, peaks: 1, taper: 0.2,  keel: 0.6,  jagged: 0.3,  grooves: 0.04,  lumps: 0.03,  grit: 0.01,  melt: 0.05, chunks: 2 },
  block:   { width: 1, height: 1, depth: 1, peaks: 1, taper: 0,    keel: 0,    jagged: 0.15, grooves: 0,     lumps: 0.008, grit: 0.004, melt: 0.25, chunks: 1 },
};

// Per-material defaults. Picking a material loads these.
//   reflect                  – multiplies the scene's reflections for this object
//   cutColor / cutRoughness  – the faces the fractures made (the outside keeps color / roughness)
//   frost                    – haze, milky patches and thin white veins
//   transmission, ior, thickness, tint, tintDistance – see-through materials (tint: the colour
//                              light takes on after travelling tintDistance through it)
//   glow                     – cursor light scattered inside the material, in the tint colour
//   shadow                   – whether the object casts shadows
const SOLID = { metalness: 0, roughness: 0.5, clearcoat: 0, reflect: 1, grain: 1, grainScale: 1, frost: 0,
                transmission: 0, ior: 1.5, thickness: 1, tint: '#ffffff', tintDistance: 2, glow: 0, shadow: true };
const CLEAR = { ...SOLID, grain: 0.15, reflect: 3, transmission: 1, shadow: false };
export const MATERIALS = {
  // stone
  graphite: { ...SOLID, color: '#3c3c42', metalness: 0.65, roughness: 0.34, cutColor: '#424249', cutRoughness: 0.24 },
  basalt:   { ...SOLID, color: '#2f2d2b', metalness: 0.05, roughness: 0.82, grain: 1.6, grainScale: 1.7,
              cutColor: '#3d3a37', cutRoughness: 0.55 },
  obsidian: { ...SOLID, color: '#0d0d11', metalness: 0.1, roughness: 0.07, clearcoat: 1, reflect: 3, grain: 0.3,
              cutColor: '#111117', cutRoughness: 0.02 },
  marble:   { ...SOLID, color: '#a9a59f', roughness: 0.42, reflect: 1.5, grain: 0.5, grainScale: 0.8,
              cutColor: '#c4c0b9', cutRoughness: 0.16 },
  // metal
  copper:   { ...SOLID, color: '#c27a52', metalness: 1, roughness: 0.38, reflect: 2.5, grain: 0.9,
              cutColor: '#e8a37c', cutRoughness: 0.14 },
  gold:     { ...SOLID, color: '#dba845', metalness: 1, roughness: 0.3, reflect: 2.5, grain: 0.7,
              cutColor: '#f3c768', cutRoughness: 0.1 },
  chrome:   { ...SOLID, color: '#c6c8ce', metalness: 1, roughness: 0.12, reflect: 3, grain: 0.3,
              cutColor: '#d6d8dd', cutRoughness: 0.04 },
  // see-through
  glass:    { ...CLEAR, color: '#ffffff', roughness: 0.02, grain: 0, cutColor: '#ffffff', cutRoughness: 0,
              ior: 1.5, thickness: 1.5, tint: '#d8eee6', tintDistance: 4, glow: 0.1 },
  ice:      { ...CLEAR, color: '#eef8fd', roughness: 0.1, clearcoat: 0.6, frost: 0.4, cutColor: '#eef8fd', cutRoughness: 0.03,
              ior: 1.31, thickness: 1.2, tint: '#86c6e6', tintDistance: 2.5, glow: 0.5 },
  amber:    { ...CLEAR, color: '#ffd08a', roughness: 0.12, clearcoat: 0.5, frost: 0.1, cutColor: '#ffd08a', cutRoughness: 0.03,
              ior: 1.54, thickness: 1, tint: '#f0a238', tintDistance: 1.4, glow: 1 },
};

// One object. Each <levitating-rock> carries a copy; attributes are these names in kebab-case.
export const OBJECT_DEFAULTS = {
  // placement (yaw and lean in degrees)
  x: 0, y: 0, z: 0, scale: 1, yaw: 0, lean: 0,
  // form and surface
  form: 'spire', ...FORMS.spire, seed: 7,
  // split
  tilt: 0.15, crack: 1, gap: 0.32,
  // motion (interactive: dragging it with the mouse turns it)
  spin: 1, counterRotate: true, float: 0.04, floatSpeed: 1, wobble: 0.02, drift: 0, interactive: true,
  // material
  material: 'graphite', ...MATERIALS.graphite,
};

// Quality presets. Each sets these scene params at once:
//   detail      – mesh resolution ('low' | 'medium' | 'high'); changing it rebuilds the objects
//   pixelRatio  – at most this many canvas pixels per CSS pixel (never more than the screen has)
//   maxFps      – frame-rate cap; 0 = the display's own rate
//   antialias   – smooth edges; changing it recreates the WebGL renderer
//   shadows     – shadow map size per cube face; 0 = no shadows. The light's six faces share one
//                 texture of 4 × 2 faces, so 2048 means an 8192 × 4096 map: possible, but heavy.
export const QUALITY = {
  low:    { detail: 'low',    pixelRatio: 1,   maxFps: 30, antialias: false, shadows: 0 },
  medium: { detail: 'medium', pixelRatio: 1.5, maxFps: 60, antialias: true,  shadows: 1024 },
  high:   { detail: 'high',   pixelRatio: 2,   maxFps: 0,  antialias: true,  shadows: 1024 },
};

// The whole scene: <levitating-rocks>.params
export const SCENE_DEFAULTS = {
  quality: 'medium', ...QUALITY.medium,  // quality: the preset last loaded (or 'custom')
  reducedMotion: 'system',  // hold the objects still: 'system' (when the OS asks) | 'always' | 'never'
  drag: 'object',     // 'object' (the one under the cursor, else the scene) | 'scene' | 'off'
  zoom: 1,
  insetRight: 0,      // px on the right to keep clear when framing (e.g. for a control panel)
  lightIntensity: 70, lightColor: '#fff2e8', lightDepth: 0.45, follow: 12,
  ambient: 0.08, reflections: 0.18, exposure: 1,
  bgInner: '#2a2a2e', bgOuter: '#0b0b0c',
};

const SHAPE_KEYS = ['form', 'width', 'height', 'depth', 'peaks', 'taper', 'keel', 'seed',
                    'jagged', 'grooves', 'lumps', 'grit', 'melt', 'chunks', 'tilt', 'crack'];
const DETAIL = { low: 0.04, medium: 0.028, high: 0.021 };  // grid cell size at size 1

const toKebab = (s) => s.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());
const toCamel = (s) => s.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
function parseValue(key, value) {
  const def = OBJECT_DEFAULTS[key];
  if (typeof def === 'number') { const n = parseFloat(value); return Number.isFinite(n) ? n : def; }
  if (typeof def === 'boolean') return value !== 'false' && value !== '0';
  return value;
}
const deg = THREE.MathUtils.degToRad;

/* ------------------------------------------------------------------ */
/*  Building happens in a small pool of module workers                 */
/* ------------------------------------------------------------------ */

let pool;
const poolInfo = { workers: 0, mainThread: false };
function build(opts) {
  pool ??= makePool();
  return pool(opts);
}

function makePool() {
  const size = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));
  const url = new URL('./rock-geometry.js', import.meta.url);
  const idle = [], queue = [], busy = new Map();
  let broken = false;  // workers unavailable: build on the main thread instead

  const pump = () => {
    while (queue.length && (broken || idle.length)) {
      const job = queue.shift();
      if (broken) {
        poolInfo.mainThread = true;
        try {
          const t = performance.now(), out = buildRock(job.opts);
          job.resolve(Object.assign(out, { ms: performance.now() - t }));
        } catch (err) { job.reject(err); }
        continue;
      }
      const w = idle.pop();
      busy.set(w, job);
      w.postMessage(job.opts);
    }
  };
  for (let i = 0; i < size; i++) {
    let w;
    try { w = new Worker(url, { type: 'module' }); } catch { broken = true; break; }
    w.onmessage = ({ data }) => {
      const job = busy.get(w);
      busy.delete(w);
      idle.push(w);
      if (data.error) job.reject(new Error(data.error)); else job.resolve(data);
      pump();
    };
    w.onerror = (e) => {
      e.preventDefault();
      broken = true;
      const job = busy.get(w);
      busy.delete(w);
      if (job) queue.unshift(job);
      pump();
    };
    idle.push(w);
  }
  poolInfo.workers = idle.length;
  return (opts) => new Promise((resolve, reject) => { queue.push({ opts, resolve, reject }); pump(); });
}

/* ------------------------------------------------------------------ */
/*  Rock material: physical PBR plus grain, frost and separate cut     */
/*  faces (the geometry's `cut` attribute is 1 on fracture faces).     */
/* ------------------------------------------------------------------ */

// Frost scatters light instead of letting it through, so frosted parts turn milky.
const TRANSMISSION_CHUNK = THREE.ShaderChunk.transmission_fragment
  .replace('material.transmission = transmission;', 'material.transmission = transmission * (1.0 - frostAmt);');

// `light` holds uniforms shared by every material of one scene: the cursor light's world position
// and colour × intensity, for the glow (light scattered inside see-through materials).
function rockMaterial(light) {
  const mat = new THREE.MeshPhysicalMaterial({ clearcoatRoughness: 0.08 });
  const uniforms = {
    uGrain: { value: 1 }, uGrainScale: { value: 1 }, uFrost: { value: 0 },
    uCutColor: { value: new THREE.Color() }, uCutRoughness: { value: 0.3 },
    uGlow: { value: 0 }, uGlowColor: { value: new THREE.Color() },
    ...light,
  };
  mat.userData.uniforms = uniforms;
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float cut;\nvarying vec3 vObj, vWPos;\nvarying float vCut;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObj = position;\nvCut = cut;\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', /* glsl */`#include <common>
        varying vec3 vObj, vWPos;
        varying float vCut;
        uniform float uGrain, uGrainScale, uFrost, uCutRoughness, uGlow;
        uniform vec3 uCutColor, uGlowColor, uLightPos, uLightColor;
        float hash3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        float vnoise(vec3 x) {
          vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(hash3(i), hash3(i + vec3(1,0,0)), f.x),
                         mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
                     mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x),
                         mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z);
        }
        float grain(vec3 p) { return vnoise(p * vec3(16.0, 2.4, 16.0)) * 0.7 + vnoise(p * 55.0) * 0.3; }
        // Frost: a haze in drifts. x = how much light it scatters, y = added roughness.
        // (The finer octave is sampled on a turned grid so value noise's lattice doesn't show.)
        vec2 frost(vec3 p) {
          vec3 q = mat3(0.8, 0.36, -0.48, -0.6, 0.48, -0.64, 0.0, 0.8, 0.6) * p;
          float haze = smoothstep(0.35, 0.85, vnoise(p * 1.7 + 3.1) * 0.65 + vnoise(q * 6.1) * 0.35);
          return vec2(0.04 + 0.3 * haze, 0.15 + 0.6 * haze);
        }`)
      .replace('#include <roughnessmap_fragment>', /* glsl */`#include <roughnessmap_fragment>
        // cut faces have their own colour and finish, and less grain; frost is mostly outside
        float gr = grain(vObj * uGrainScale);
        float gk = min(uGrain, 1.0) * (1.0 - 0.7 * vCut);
        vec2 fr = uFrost > 0.0 ? frost(vObj * uGrainScale) * uFrost : vec2(0.0);
        float frostAmt = min(fr.x * (1.0 - 0.6 * vCut), 1.0);
        roughnessFactor = mix(roughnessFactor, uCutRoughness, vCut);
        roughnessFactor = clamp(roughnessFactor + (gr - 0.5) * 0.35 * gk + fr.y * (1.0 - vCut), 0.02, 1.0);
        diffuseColor.rgb = mix(diffuseColor.rgb, uCutColor, vCut) * (1.0 + (gr - 0.5) * 0.4 * gk);`)
      .replace('#include <transmission_fragment>', TRANSMISSION_CHUNK)
      // glow: light from the cursor scattered inside the material, in the tint colour. It wraps
      // softly round, fades towards the silhouette (less material to scatter in) and its density
      // varies, so it reads as a volume rather than a painted surface.
      .replace('vec3 outgoingLight = totalDiffuse + totalSpecular + totalEmissiveRadiance;', /* glsl */`
        vec3 outgoingLight = totalDiffuse + totalSpecular + totalEmissiveRadiance;
        if (uGlow > 0.0) {
          vec3 toL = uLightPos - vWPos;
          float wrap = 0.55 + 0.45 * dot(normal, normalize((viewMatrix * vec4(toL, 0.0)).xyz));
          float body = saturate(dot(normal, normalize(vViewPosition)));
          body *= body * (0.4 + 1.2 * vnoise(vObj * 1.4 * uGrainScale + 11.0));
          outgoingLight += uGlow * 0.03 * uGlowColor * uLightColor * wrap * body / max(dot(toL, toL), 0.1);
        }`)
      .replace('#include <normal_fragment_maps>', /* glsl */`#include <normal_fragment_maps>
        {
          float hgt = gr * 0.006 * uGrain * (1.0 - 0.7 * vCut) / uGrainScale;
          vec3 sp = -vViewPosition, sx = dFdx(sp), sy = dFdy(sp);
          vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
          float det = dot(sx, r1) * faceDirection;
          vec3 grd = sign(det) * (dFdx(hgt) * r1 + dFdy(hgt) * r2);
          normal = normalize(abs(det) * normal - grd);
        }`);
  };
  return mat;
}

/* ------------------------------------------------------------------ */
/*  Backdrop: the host's CSS gradient, drawn again inside the scene so */
/*  see-through materials have something to show through them.       */
/* ------------------------------------------------------------------ */

// The gradient is stored as the scene colour that ACES tone mapping turns back into the exact CSS
// colour. On screen it then matches the CSS; seen through ice (which is tone mapped) it keeps
// its brightness instead of sinking into ACES's dark toe.
function backdropMesh() {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uInner: { value: new THREE.Vector3() }, uMid: { value: new THREE.Vector3() }, uOuter: { value: new THREE.Vector3() },
      uExposure: { value: 1 },
    },
    vertexShader: /* glsl */`
      varying vec2 vUv;
      void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: /* glsl */`
      uniform vec3 uInner, uMid, uOuter;  // sRGB
      uniform float uExposure;
      varying vec2 vUv;

      // inverse of three.js's ACESFilmicToneMapping
      vec3 inverseACES(vec3 y) {
        const mat3 IN = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
        const mat3 OUT = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
        y = clamp(inverse(OUT) * y, 0.0, 0.98);
        vec3 a = 1.0 - 0.983729 * y, b = 0.0245786 - 0.432951 * y, c = 0.000090537 + 0.238081 * y;
        vec3 v = (sqrt(b * b + 4.0 * a * c) - b) / (2.0 * a);
        return max(inverse(IN) * v, 0.0) * 0.6 / uExposure;
      }

      void main() {
        // radial-gradient(110% 85% at 50% 45%, inner 0%, mid 48%, outer 100%), like the CSS
        float t = length(vec2((vUv.x - 0.5) / 1.1, (0.55 - vUv.y) / 0.85));
        vec3 c = t < 0.48 ? mix(uInner, uMid, t / 0.48) : mix(uMid, uOuter, min(1.0, (t - 0.48) / 0.52));
        c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;  // dither
        gl_FragColor = vec4(inverseACES(sRGBTransferEOTF(vec4(c, 1.0)).rgb), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    depthTest: false, depthWrite: false,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  return mesh;
}

// Any CSS colour → [r, g, b] in 0..255 (sRGB)
const rgb255 = (css) => { const n = new THREE.Color(css).getHex(); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const hex = (c) => '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');

/* ------------------------------------------------------------------ */
/*  <levitating-rock>: one object, configured by attributes            */
/*                                                                     */
/*    <levitating-rock form="block" seed="3" x="2" chunks="1">         */
/*                                                                     */
/*  .params holds the live values; change them, then call update() on  */
/*  the parent <levitating-rocks>.                                     */
/* ------------------------------------------------------------------ */

class LevitatingRock extends HTMLElement {
  static observedAttributes = Object.keys(OBJECT_DEFAULTS).map(toKebab);

  constructor() {
    super();
    this.params = { ...OBJECT_DEFAULTS };
  }

  /** Switch to a form and load its shape defaults. */
  setForm(form) {
    if (!FORMS[form]) form = 'spire';
    Object.assign(this.params, FORMS[form], { form });
  }

  /** Switch to a material and load its defaults. */
  setMaterial(material) {
    if (!MATERIALS[material]) material = 'graphite';
    Object.assign(this.params, MATERIALS[material], { material });
  }

  attributeChangedCallback(name, _old, value) {
    const key = toCamel(name), p = this.params;
    if (key === 'form' || key === 'material') {
      // the preset first, then every explicit attribute on top, whatever their order
      if (key === 'form') this.setForm(value); else this.setMaterial(value);
      for (const a of this.attributes) {
        const k = toCamel(a.name);
        if (k !== 'form' && k !== 'material' && k in OBJECT_DEFAULTS) p[k] = parseValue(k, a.value);
      }
    } else {
      p[key] = value !== null ? parseValue(key, value)
        : FORMS[p.form]?.[key] ?? MATERIALS[p.material]?.[key] ?? OBJECT_DEFAULTS[key];
    }
    this.dispatchEvent(new Event('rock-change', { bubbles: true }));
  }
}

/* ------------------------------------------------------------------ */
/*  <levitating-rocks>: the scene                                      */
/*                                                                     */
/*  Renders its <levitating-rock> children (or one default spire when  */
/*  it has none). Scene settings live in .params; call update() after  */
/*  changing them or any object's params.                              */
/* ------------------------------------------------------------------ */

const newView = () => ({ yaw: 0, pitch: 0, toYaw: 0, toPitch: 0, vel: 0 });

class LevitatingRocks extends HTMLElement {
  static FORMS = FORMS;
  static MATERIALS = MATERIALS;
  static QUALITY = QUALITY;
  static OBJECT_DEFAULTS = OBJECT_DEFAULTS;
  static SCENE_DEFAULTS = SCENE_DEFAULTS;
  static observedAttributes = ['quality'];  // <levitating-rocks quality="low">

  constructor() {
    super();
    this.params = { ...SCENE_DEFAULTS };
    this._fallback = { ...OBJECT_DEFAULTS };
    this._states = new Map();  // object params → render state
  }

  attributeChangedCallback(name, _old, value) {
    if (name === 'quality') this.setQuality(value ?? 'medium');
  }

  /** Load a quality preset ('low' | 'medium' | 'high') into params and apply it. */
  setQuality(name) {
    if (!QUALITY[name]) return;
    Object.assign(this.params, QUALITY[name], { quality: name });
    this.update();
  }

  /** The params of every object in the scene, in document order. */
  get objects() {
    const rocks = this._rocks();
    return rocks.length ? rocks.map((r) => r.params) : [this._fallback];
  }

  /** Add an object (a <levitating-rock> child) and return its element. */
  addObject(params = {}) {
    const rock = document.createElement('levitating-rock');
    rock.setForm(params.form ?? 'spire');
    rock.setMaterial(params.material ?? 'graphite');
    Object.assign(rock.params, params);
    this.append(rock);
    this.update();
    return rock;
  }

  /** Remove an object, given its element or its params. */
  removeObject(target) {
    this._rocks().find((r) => r === target || r.params === target)?.remove();
    this.update();
  }

  /** Ease every drag rotation back to the front view. */
  resetView() {
    for (const v of [this._view, ...[...this._states.values()].map((s) => s.view)]) {
      if (!v) continue;
      v.yaw = THREE.MathUtils.euclideanModulo(v.yaw + Math.PI, Math.PI * 2) - Math.PI;
      v.toYaw = v.toPitch = v.vel = 0;
    }
  }

  _rocks() {
    return [...this.children].filter((c) => c instanceof LevitatingRock);
  }

  connectedCallback() {
    if (this._renderer) return;
    const root = this.shadowRoot || this.attachShadow({ mode: 'open' });
    root.adoptedStyleSheets = [sheet];

    const scene = (this._scene = new THREE.Scene());
    this._camera = new THREE.PerspectiveCamera(28, 1, 0.1, 200);

    const light = (this._light = new THREE.PointLight(0xffffff, 1, 0, 2));
    light.shadow.camera.near = 0.1;
    light.shadow.camera.far = 80;
    light.shadow.bias = -0.0004;
    light.shadow.normalBias = 0.02;
    scene.add(light);
    this._lightUniforms = { uLightPos: { value: new THREE.Vector3() }, uLightColor: { value: new THREE.Color() } };
    scene.add((this._hemi = new THREE.HemisphereLight(0x9aa0b0, 0x050506, 0)));
    scene.add((this._backdrop = backdropMesh()));

    // scene → pivot (scene drag) → stage (centres everything) → one root per object
    this._pivot = new THREE.Group();
    this._stage = new THREE.Group();
    this._pivot.add(this._stage);
    scene.add(this._pivot);
    this._view = newView();

    this._running = true;
    this._tick = this._makeTick();
    this._makeRenderer();
    this._setupPointer();

    this._resize = () => {
      this._renderer.setSize(this.clientWidth || 1, this.clientHeight || 1, false);
      this._project();
    };
    this._ro = new ResizeObserver(this._resize);
    this._ro.observe(this);
    this._resize();

    // objects come and go as children; their attributes change through rock-change events
    this._mo = new MutationObserver(() => this.update());
    this._mo.observe(this, { childList: true });
    this._onRockChange = () => this.update();
    this.addEventListener('rock-change', this._onRockChange);

    // nothing to draw while scrolled out of view
    this._io = new IntersectionObserver(([e]) => this._setRunning(e.isIntersecting));
    this._io.observe(this);
    this._reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

    this.update();
  }

  // (Re)create the WebGL renderer. Antialiasing can only be chosen when a renderer is made, so
  // changing it builds a new one; geometry, materials and textures upload to it by themselves.
  _makeRenderer() {
    const old = this._renderer;
    const renderer = new THREE.WebGLRenderer({ antialias: this.params.antialias, alpha: true });
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = this.params.exposure;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.info.autoReset = false;  // reset per frame ourselves, so the counts include shadow passes
    this._antialias = this.params.antialias;
    if (old) {
      old.setAnimationLoop(null);
      this._light.shadow.map?.dispose();
      this._light.shadow.map = null;
      this._env.dispose();
      old.dispose();
      old.forceContextLoss();
      renderer.domElement.className = old.domElement.className;
      old.domElement.replaceWith(renderer.domElement);
    } else {
      this.shadowRoot.appendChild(renderer.domElement);
    }
    this._renderer = renderer;

    const pmrem = new THREE.PMREMGenerator(renderer);
    this._env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    this._scene.environment = this._env;

    this._pixelRatio = 0;  // size it on the next update
    if (this._running) renderer.setAnimationLoop(this._tick);
  }

  _setRunning(on) {
    this._running = on;
    this._renderer?.setAnimationLoop(on ? this._tick : null);
  }

  // Canvas pixels per CSS pixel: the screen's, capped by the pixelRatio param.
  _applyPixelRatio() {
    this._dpr = window.devicePixelRatio;
    const pr = Math.min(this._dpr, Math.max(0.25, this.params.pixelRatio));
    if (pr === this._pixelRatio) return;
    this._pixelRatio = pr;
    this._renderer.setPixelRatio(pr);
    this._resize();
  }

  _makeTick() {
    const ray = new THREE.Vector3(), q = new THREE.Quaternion(), wobble = new THREE.Euler();
    const clock = new THREE.Clock();
    let last = 0, motionT = 0;
    this._perf = { fps: 0, cpuMs: 0 };

    return () => {
      const p = this.params, start = performance.now();
      if (p.maxFps > 0 && start - last < 900 / p.maxFps) return;  // frame-rate cap
      last = start;
      if (window.devicePixelRatio !== this._dpr) this._applyPixelRatio();  // moved to another screen

      const renderer = this._renderer, scene = this._scene, camera = this._camera, light = this._light;
      const rawDt = clock.getDelta(), dt = Math.min(rawDt, 0.05);
      if (rawDt > 0 && rawDt < 0.5) this._perf.fps += (1 / rawDt - this._perf.fps) * 0.05;

      // with reduced motion the objects hold still; dragging and the light still respond
      const still = p.reducedMotion === 'always' || (p.reducedMotion === 'system' && this._reduceMotion.matches);
      const mdt = still ? 0 : dt;
      const t = (motionT += mdt);

      this._frame(dt);

      // the light rides on a plane in front of the scene, under the cursor
      this._ndc.lerp(this._pointer, 1 - Math.exp(-dt * p.follow));
      ray.set(this._ndc.x, this._ndc.y, 0.5).unproject(camera).sub(camera.position).normalize();
      const front = (this._fit?.half.z ?? 1.3) + p.lightDepth;
      const planeZ = Math.min(front, camera.position.z - 0.5);
      light.position.copy(camera.position).addScaledVector(ray, (planeZ - camera.position.z) / ray.z);
      this._lightUniforms.uLightPos.value.copy(light.position);

      this._easeView(this._view, dt);
      this._pivot.rotation.set(this._view.pitch, this._view.yaw, 0);

      for (const st of this._states.values()) {
        if (!st.builtSig) continue;
        const o = st.params;
        st.floatT += mdt * o.floatSpeed;
        st.appear = still ? 1 : Math.min(1, st.appear + dt / 0.9);
        st.root.scale.setScalar(Math.max(1e-4, o.scale * (1 - (1 - st.appear) ** 3)));
        const d = o.drift, ph = st.driftPhase;
        st.root.position.set(o.x + d * Math.sin(t * 0.13 + ph[0]),
                             o.y + d * 0.6 * Math.sin(t * 0.17 + ph[1]),
                             o.z + d * 0.8 * Math.sin(t * 0.11 + ph[2]));
        this._easeView(st.view, dt);
        st.turn.rotation.set(st.view.pitch, st.view.yaw, 0);

        for (const s of st.slices) {
          s.angle += mdt * o.spin * s.spinRate * (o.counterRotate && s.ch % 2 ? -1 : 1);
          wobble.set(Math.sin(st.floatT * s.tiltF + s.phase) * o.wobble, 0,
                     Math.sin(st.floatT * s.tiltF * 0.83 + s.phase * 1.7) * o.wobble);
          s.holder.quaternion.setFromAxisAngle(st.axis, s.angle).premultiply(q.setFromEuler(wobble));
          s.holder.position.copy(s.base).addScaledVector(st.axis, Math.sin(st.floatT * s.bobF + s.phase) * o.float);
        }
      }
      renderer.info.reset();
      renderer.render(scene, camera);
      this._perf.cpuMs += (performance.now() - start - this._perf.cpuMs) * 0.05;
    };
  }

  /** A snapshot of rendering and build numbers, for display. */
  get stats() {
    const r = this._renderer;
    if (!r) return null;
    let pieces = 0, triangles = 0, geometryBytes = 0;
    const builds = [];
    for (const st of this._states.values()) {
      for (const m of st.meshes) {
        const g = m.geometry;
        pieces++;
        triangles += g.index.count / 3;
        geometryBytes += g.index.array.byteLength;
        for (const a of Object.values(g.attributes)) geometryBytes += a.array.byteLength;
      }
      builds.push({ form: st.params.form, ms: st.buildMs, pending: st.busy || st.builtSig !== st.wantSig });
    }
    return {
      fps: this._perf.fps, cpuMs: this._perf.cpuMs,
      drawCalls: r.info.render.calls, trianglesDrawn: r.info.render.triangles,
      objects: this._states.size, pieces, triangles, geometryBytes,
      programs: r.info.programs?.length ?? 0, textures: r.info.memory.textures,
      canvas: [r.domElement.width, r.domElement.height], pixelRatio: r.getPixelRatio(),
      shadowMap: this._light.castShadow && this._light.shadow.map ? [this._light.shadow.map.width, this._light.shadow.map.height] : null,
      running: this._running,
      workers: poolInfo.workers, mainThreadBuilds: poolInfo.mainThread, builds,
    };
  }

  disconnectedCallback() {
    if (!this._renderer) return;
    this._renderer.setAnimationLoop(null);
    this._ro.disconnect();
    this._mo.disconnect();
    this._io.disconnect();
    this.removeEventListener('rock-change', this._onRockChange);
    this.removeEventListener('pointerdown', this._onDown);
    window.removeEventListener('pointermove', this._onPointer);
    window.removeEventListener('pointerdown', this._onPointer);
    window.removeEventListener('pointerup', this._onUp);
    window.removeEventListener('pointercancel', this._onUp);
    for (const st of [...this._states.values()]) this._dropObject(st);
    this._backdrop.geometry.dispose();
    this._backdrop.material.dispose();
    this._light.shadow.map?.dispose();
    this._env.dispose();
    this._renderer.dispose();
    this._renderer.domElement.remove();
    this._renderer = null;
    this._fit = this._camDist = undefined;
    this._ready = false;
  }

  /** Apply scene params and sync the object list. Shape changes rebuild shortly after. */
  update() {
    if (!this._renderer) return;
    const p = this.params;

    // quality (first: a new renderer brings a new environment map for the objects)
    if (p.antialias !== this._antialias) this._makeRenderer();
    this._applyPixelRatio();
    const shadow = this._light.shadow, size = Math.max(0, Math.round(p.shadows));
    this._light.castShadow = size > 0;
    if (size > 0 && shadow.mapSize.x !== size) {
      shadow.mapSize.set(size, size);
      shadow.map?.dispose();
      shadow.map = null;
    }

    const list = this.objects, live = new Set(list);
    for (const st of [...this._states.values()]) if (!live.has(st.params)) this._dropObject(st);
    for (const o of list) this._syncObject(this._states.get(o) ?? this._createObject(o));
    this._fitDirty = true;

    this._light.intensity = p.lightIntensity;
    this._light.color.set(p.lightColor);
    this._lightUniforms.uLightColor.value.copy(this._light.color).multiplyScalar(p.lightIntensity);
    this._hemi.intensity = p.ambient;
    this._scene.environmentIntensity = p.reflections;
    this._renderer.toneMappingExposure = p.exposure;
    this._project();

    // the same gradient in CSS (shown while loading) and in the scene; hex stops keep the CSS
    // gradient in plain sRGB, which is what the shader blends in
    const inner = rgb255(p.bgInner), outer = rgb255(p.bgOuter);
    const mid = inner.map((v, i) => Math.round(v * 0.4 + outer[i] * 0.6));
    const u = this._backdrop.material.uniforms;
    u.uExposure.value = p.exposure;
    for (const [name, c] of [['inner', inner], ['mid', mid], ['outer', outer]]) {
      u['u' + name[0].toUpperCase() + name.slice(1)].value.fromArray(c).divideScalar(255);
      this.style.setProperty(`--bg-${name}`, hex(c));
    }
    if (!this._drag) this._renderer.domElement.style.cursor = p.drag === 'off' ? 'default' : '';
  }

  /* ---------------- objects ---------------- */

  _createObject(o) {
    const st = {
      params: o,
      root: new THREE.Group(),    // position (+ drift), scale
      turn: new THREE.Group(),    // drag rotation of this object
      place: new THREE.Group(),   // yaw / lean
      center: new THREE.Group(),  // centres the slices on the object's origin
      material: rockMaterial(this._lightUniforms),
      slices: [], meshes: [], axis: new THREE.Vector3(0, 1, 0), chunks: 1,
      view: newView(), appear: 0, floatT: 0, driftPhase: [0, 0, 0],
      wantSig: null, builtSig: null, timer: 0, busy: false, again: false, extent: null,
    };
    st.root.add(st.turn);
    st.turn.add(st.place);
    st.place.add(st.center);
    st.root.visible = false;
    this._stage.add(st.root);
    this._states.set(o, st);
    return st;
  }

  _syncObject(st) {
    const o = st.params;
    const sig = SHAPE_KEYS.map((k) => o[k]).join('|') + '|' + this.params.detail;
    if (sig !== st.wantSig) {
      st.wantSig = sig;
      clearTimeout(st.timer);
      st.timer = setTimeout(() => this._requestBuild(st), st.builtSig ? 200 : 0);
    }
    if (st.extent && o.gap !== st.laidGap) this._layoutObject(st);
    st.place.rotation.set(0, deg(o.yaw), deg(o.lean), 'YZX');

    const m = st.material, u = m.userData.uniforms;
    m.color.set(o.color);
    m.metalness = o.metalness;
    m.roughness = o.roughness;
    m.clearcoat = o.clearcoat;
    m.transmission = o.transmission;
    m.ior = o.ior;
    m.thickness = o.thickness;
    m.attenuationColor.set(o.tint);
    m.attenuationDistance = o.tintDistance > 0 ? o.tintDistance : Infinity;
    m.envMap = this._env;  // its own, so the strength can differ per object
    m.envMapIntensity = this.params.reflections * o.reflect;
    u.uGlow.value = o.glow;
    u.uGlowColor.value.set(o.tint);
    u.uGrain.value = o.grain;
    u.uGrainScale.value = o.grainScale;
    u.uFrost.value = o.frost;
    u.uCutColor.value.set(o.cutColor);
    u.uCutRoughness.value = o.cutRoughness;
    for (const mesh of st.meshes) mesh.castShadow = o.shadow;
  }

  _requestBuild(st) {
    if (st.dead) return;
    if (st.busy) { st.again = true; return; }  // build the latest values once this one lands
    st.busy = true;
    const o = st.params, sig = st.wantSig;
    const opts = Object.fromEntries(SHAPE_KEYS.map((k) => [k, o[k]]));
    opts.cell = DETAIL[this.params.detail] ?? DETAIL.medium;
    build(opts)
      .then((res) => { if (!st.dead && this._renderer) this._applyBuild(st, res, sig, opts); })
      .catch((err) => console.error('levitating-rocks: build failed', err))
      .finally(() => {
        st.busy = false;
        if (st.again) { st.again = false; this._requestBuild(st); }
      });
  }

  _applyBuild(st, { pieces, axis, ms }, sig, opts) {
    st.buildMs = ms;
    const prevAngles = new Map(st.slices.map((s) => [s.ch, s.angle]));
    for (const m of st.meshes) m.geometry.dispose();
    st.center.clear();
    st.axis.set(...axis);
    st.chunks = Math.max(1, Math.round(opts.chunks));

    // One holder per slice: everything cut from the same slice turns together around the
    // slice's centre, so sibling pieces never pass through each other.
    const rand = mulberry32(Math.round(opts.seed) + 101);
    const slices = new Map();
    for (const p of pieces) {
      let s = slices.get(p.chunk);
      if (!s) slices.set(p.chunk, (s = { ch: p.chunk, sum: new THREE.Vector3(), w: 0 }));
      const w = p.positions.length;
      s.sum.x += p.center[0] * w; s.sum.y += p.center[1] * w; s.sum.z += p.center[2] * w; s.w += w;
    }
    for (const s of slices.values()) {
      s.center = s.sum.divideScalar(s.w);
      s.base = new THREE.Vector3();
      s.holder = new THREE.Group();
      st.center.add(s.holder);
      s.angle = prevAngles.get(s.ch) ?? 0;
      s.spinRate = 0.06 + rand() * 0.09;  // rad/s around the axis
      s.bobF = 0.45 + rand() * 0.35;
      s.tiltF = 0.25 + rand() * 0.2;
      s.phase = rand() * Math.PI * 2;
    }
    st.slices = [...slices.values()];
    st.driftPhase = [rand() * 6.28, rand() * 6.28, rand() * 6.28];

    st.meshes = pieces.map((p) => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(p.positions, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(p.normals, 3));
      geo.setAttribute('cut', new THREE.BufferAttribute(p.cut, 1, true));
      geo.setIndex(new THREE.BufferAttribute(p.indices, 1));
      geo.computeBoundingBox();
      geo.computeBoundingSphere();

      const mesh = new THREE.Mesh(geo, st.material);
      mesh.castShadow = st.params.shadow;
      mesh.receiveShadow = true;
      mesh.userData.state = st;

      // pieces sharing a slice drift slightly apart
      const s = slices.get(p.chunk);
      const off = new THREE.Vector3(...p.center).sub(s.center);
      const l = Math.hypot(off.x, off.z);
      if (l > 0.05) { off.x += (off.x / l) * 0.14; off.z += (off.z / l) * 0.14; }
      mesh.position.copy(off);
      s.holder.add(mesh);
      return mesh;
    });

    st.builtSig = sig;
    st.root.visible = true;
    this._layoutObject(st);
    if (!this._ready) {
      this._ready = true;
      requestAnimationFrame(() => this._renderer?.domElement.classList.add('ready'));
    }
  }

  // Spread the slices along the axis, centre the object on its origin and measure it.
  _layoutObject(st) {
    const gap = st.params.gap;
    const lo = new THREE.Vector3(Infinity, Infinity, Infinity), hi = lo.clone().negate(), v = new THREE.Vector3();
    for (const s of st.slices) {
      s.base.copy(s.center).addScaledVector(st.axis, (s.ch - (st.chunks - 1) / 2) * gap);
      for (const m of s.holder.children) {
        const bb = m.geometry.boundingBox;
        lo.min(v.copy(s.base).add(m.position).add(bb.min));
        hi.max(v.copy(s.base).add(m.position).add(bb.max));
      }
    }
    if (!isFinite(lo.x)) { st.extent = null; return; }
    const c = lo.clone().add(hi).multiplyScalar(0.5);
    st.center.position.copy(c).negate();
    let halfW = 0;
    for (const s of st.slices) {
      for (const m of s.holder.children) {
        halfW = Math.max(halfW, Math.hypot(s.base.x + m.position.x - c.x, s.base.z + m.position.z - c.z) +
                                m.geometry.boundingSphere.radius * 0.8);
      }
    }
    st.extent = { halfH: (hi.y - lo.y) / 2 + 0.1, halfW };
    st.laidGap = gap;
    this._fitDirty = true;
  }

  _dropObject(st) {
    st.dead = true;
    clearTimeout(st.timer);
    for (const m of st.meshes) m.geometry.dispose();
    st.material.dispose();
    this._stage.remove(st.root);
    this._states.delete(st.params);
    if (this._drag?.view === st.view) this._drag = null;
    this._fitDirty = true;
  }

  /* ---------------- framing ---------------- */

  // Render a window of a wider virtual view, so the scene centres in the area left of insetRight.
  _project() {
    const camera = this._camera, w = this.clientWidth || 1, h = this.clientHeight || 1;
    const inset = Math.min(Math.max(0, this.params.insetRight), w * 0.6);
    camera.aspect = (w + inset) / h;
    if (inset > 0) camera.setViewOffset(w + inset, h, inset, 0, w, h);
    else camera.clearViewOffset();
    camera.updateProjectionMatrix();
    this._freeAspect = (w - inset) / h;
  }

  // Box around every built object at rest (placement, scale, lean and drift range).
  _measure() {
    const lo = new THREE.Vector3(Infinity, Infinity, Infinity), hi = lo.clone().negate(), v = new THREE.Vector3();
    for (const st of this._states.values()) {
      if (!st.extent) continue;
      const o = st.params, s = o.scale, c = Math.abs(Math.cos(deg(o.lean))), sn = Math.abs(Math.sin(deg(o.lean)));
      const { halfH: h, halfW: w } = st.extent;
      v.set((c * w + sn * h) * s + o.drift, (sn * w + c * h) * s + o.drift * 0.6, w * s + o.drift * 0.8);
      lo.min(v.clone().negate().add({ x: o.x, y: o.y, z: o.z }));
      hi.max(v.add({ x: o.x, y: o.y, z: o.z }));
    }
    if (!isFinite(lo.x)) return null;
    return { center: lo.clone().add(hi).multiplyScalar(0.5), half: hi.clone().sub(lo).multiplyScalar(0.5) };
  }

  // Ease the camera and stage towards framing everything.
  _frame(dt) {
    if (this._fitDirty) { this._fit = this._measure() ?? this._fit; this._fitDirty = false; }
    if (!this._fit) return;
    const camera = this._camera, { center, half } = this._fit;
    const t = Math.tan(deg(camera.fov / 2));
    const dist = (Math.max(half.y / (t * 0.88), half.x / (t * this._freeAspect * 0.8)) + half.z * 0.5) / this.params.zoom;
    const k = this._camDist === undefined ? 1 : 1 - Math.exp(-dt * 4);
    this._camDist = this._camDist === undefined ? dist : this._camDist + (dist - this._camDist) * k;
    this._stage.position.lerp(center.clone().negate(), k);
    camera.position.set(0, 0, this._camDist);
    camera.lookAt(0, 0, 0);
  }

  /* ---------------- pointer: light + drag to rotate ---------------- */

  _setupPointer() {
    this._pointer = new THREE.Vector2(0.55, 0.45);
    this._ndc = this._pointer.clone();
    const raycaster = new THREE.Raycaster(), hitNdc = new THREE.Vector2();
    const toNdc = (e, out) => {
      const r = this.getBoundingClientRect();
      return out.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    };

    this._onPointer = (e) => {
      toNdc(e, this._pointer);
      const d = this._drag;
      if (d && e.pointerId === d.id) {
        const now = performance.now();
        const dYaw = (e.clientX - d.x) * 0.006, v = d.view;
        v.toYaw += dYaw;
        v.toPitch = THREE.MathUtils.clamp(v.toPitch + (e.clientY - d.y) * 0.005, -0.5, 0.5);
        v.vel = THREE.MathUtils.clamp(0.6 * v.vel + 0.4 * (dYaw / Math.max((now - d.t) / 1000, 1 / 240)), -5, 5);
        Object.assign(d, { x: e.clientX, y: e.clientY, t: now });
      }
    };
    this._onDown = (e) => {
      const mode = this.params.drag;
      if (e.button !== 0 || mode === 'off') return;
      let view = this._view;
      if (mode === 'object') {
        raycaster.setFromCamera(toNdc(e, hitNdc), this._camera);
        const meshes = [...this._states.values()].flatMap((s) => s.meshes);
        // the nearest object under the cursor, if it can be turned; otherwise the whole scene
        const st = raycaster.intersectObjects(meshes, false)[0]?.object.userData.state;
        if (st?.params.interactive) view = st.view;
      }
      this._drag = { view, id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now() };
      view.vel = 0;
      this._renderer.domElement.style.cursor = 'grabbing';
      e.preventDefault();
    };
    this._onUp = (e) => {
      const d = this._drag;
      if (!d || e.pointerId !== d.id) return;
      if (performance.now() - d.t > 80) d.view.vel = 0;  // held still before release: no fling
      this._drag = null;
      this._renderer.domElement.style.cursor = this.params.drag === 'off' ? 'default' : '';
    };
    window.addEventListener('pointermove', this._onPointer, { passive: true });
    window.addEventListener('pointerdown', this._onPointer, { passive: true });
    window.addEventListener('pointerup', this._onUp);
    window.addEventListener('pointercancel', this._onUp);
    this.addEventListener('pointerdown', this._onDown);
  }

  _easeView(v, dt) {
    if (this._drag?.view !== v) { v.toYaw += v.vel * dt; v.vel *= Math.exp(-dt * 2.5); }
    const k = 1 - Math.exp(-dt * 10);
    v.yaw += (v.toYaw - v.yaw) * k;
    v.pitch += (v.toPitch - v.pitch) * k;
  }
}

// The child first, so the scene sees parsed objects when it connects.
customElements.define('levitating-rock', LevitatingRock);
customElements.define('levitating-rocks', LevitatingRocks);
export { LevitatingRock, LevitatingRocks };
