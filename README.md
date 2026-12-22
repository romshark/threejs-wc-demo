# levitating-rocks

A web component that renders procedurally generated rocks floating in 3D (three.js).

**Demo:** https://romshark.github.io/threejs-wc-demo/

```html
<script type="importmap">
  { "imports": {
      "three": "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.min.js",
      "three/addons/": "https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/" } }
</script>
<script type="module" src="levitating-rocks.js"></script>

<levitating-rocks quality="medium">
  <levitating-rock form="spire" material="graphite"></levitating-rock>
  <levitating-rock form="block" material="ice" x="3" scale="0.5"></levitating-rock>
</levitating-rocks>
```

- Object settings are attributes (`OBJECT_DEFAULTS`); scene settings are `el.params` + `el.update()` (`SCENE_DEFAULTS`).
- Geometry: signed distance field → surface nets, built in Web Workers (`rock-geometry.js`).
- `controls.js` is the optional demo panel (lil-gui).
- Run locally over HTTP: `python3 -m http.server`. `scripts/build.sh` minifies everything (JS, CSS, GLSL, HTML) into `_site/` for Pages.

## Cost

Approximate, for the 5-object demo in Chrome:

- **Download:** ~14 KB gzip for the component (minified; ~22 KB as source), plus three.js (~171 KB gzip, `three.module.min.js`).
- **Generation:** 0.1–1 s per object, once, in Web Workers (the main thread stays free).
- **Per frame:** ~1 ms CPU. GPU load scales with pixels and shadows; `quality="low"` renders at 1× pixel ratio, 30 fps, without shadows. Nothing renders while it's off-screen.
- **Memory:** 3–11 MB of geometry, depending on detail, plus ~64 MB of GPU memory for the shadow map (none on `low`).
