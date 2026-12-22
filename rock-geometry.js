// Procedural rock geometry: a signed distance field built from faceted parts, sliced into chunks
// along rough fracture planes and meshed with surface nets.
//
// No dependencies, so the same file runs on the main thread (import { buildRock }) and as a
// module worker (new Worker(url, { type: 'module' }), post the options, get the pieces back).

export function mulberry32(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Seeded 3D Perlin noise, roughly in [-1, 1].
function makeNoise(rand) {
  const perm = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [perm[i], perm[j]] = [perm[j], perm[i]];
  }
  const p = new Uint8Array(512);
  for (let i = 0; i < 512; i++) p[i] = perm[i & 255];
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  const lerp = (a, b, t) => a + t * (b - a);
  const grad = (h, x, y, z) => {
    h &= 15;
    const u = h < 8 ? x : y;
    const v = h < 4 ? y : h === 12 || h === 14 ? x : z;
    return ((h & 1) ? -u : u) + ((h & 2) ? -v : v);
  };
  return (x, y, z) => {
    const fx = Math.floor(x), fy = Math.floor(y), fz = Math.floor(z);
    const X = fx & 255, Y = fy & 255, Z = fz & 255;
    x -= fx; y -= fy; z -= fz;
    const u = fade(x), v = fade(y), w = fade(z);
    const A = p[X] + Y, AA = p[A] + Z, AB = p[A + 1] + Z;
    const B = p[X + 1] + Y, BA = p[B] + Z, BB = p[B + 1] + Z;
    return lerp(
      lerp(lerp(grad(p[AA], x, y, z), grad(p[BA], x - 1, y, z), u),
           lerp(grad(p[AB], x, y - 1, z), grad(p[BB], x - 1, y - 1, z), u), v),
      lerp(lerp(grad(p[AA + 1], x, y, z - 1), grad(p[BA + 1], x - 1, y, z - 1), u),
           lerp(grad(p[AB + 1], x, y - 1, z - 1), grad(p[BB + 1], x - 1, y - 1, z - 1), u), v),
      w);
  };
}

// Polynomial smooth max / min: k = 0 gives a sharp edge, larger k a rounder one.
const smax = (a, b, k) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.max(a, b) + h * h * k * 0.25;
};
const smin = (a, b, k) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};

/* ------------------------------------------------------------------ */
/*  Parts: faceted bodies the forms are assembled from                 */
/* ------------------------------------------------------------------ */

// Rotation from a part's local frame to the object: lean[0] around z, then lean[1] around x.
function leanMatrix([a, b]) {
  const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
  return [[ca, -sa * cb, sa * sb], [sa, ca * cb, -ca * sb], [0, sb, cb]];
}

// Half-extent of a part along each object axis (ignores taper, which only shrinks it).
function partExtent({ kind, r, lean }) {
  const M = leanMatrix(lean);
  return M.map((row) => kind === 'box'
    ? row.reduce((s, m, j) => s + Math.abs(m) * r[j], 0)
    : Math.hypot(row[0] * r[0], row[1] * r[1], row[2] * r[2]));
}

// A faceted body: random half-spaces chipped into an ellipsoid ('poly') or a rounded box ('box'),
// tapered towards its top and bottom. `jag` sets how deep the facets cut, `melt` rounds edges.
function makePart(rand, { kind = 'poly', c, r, top, bottom, lean, faces }, jag, melt) {
  const box = kind === 'box';
  const planes = [];
  for (let i = 0; i < faces; i++) {
    const ny = Math.max(-1, Math.min(1, 1 - (2 * (i + 0.5)) / faces + (rand() - 0.5) * 0.3));
    const a = i * 2.39996 + rand() * 0.8;
    const s = Math.sqrt(1 - ny * ny);
    const nx = s * Math.cos(a), nz = s * Math.sin(a);
    const support = box
      ? r[0] * Math.abs(nx) + r[1] * Math.abs(ny) + r[2] * Math.abs(nz)
      : Math.hypot(r[0] * nx, r[1] * ny, r[2] * nz);
    planes.push(nx, ny, nz, support * (box ? 1 - 0.6 * jag * rand() : 1 - jag + jag * rand()));
  }
  const ca = Math.cos(lean[0]), sa = Math.sin(lean[0]);
  const cb = Math.cos(lean[1]), sb = Math.sin(lean[1]);
  const minR = Math.min(...r);
  const reach = (box ? Math.hypot(...r) : Math.max(...r)) + 0.4;
  const edge = melt * 0.3 * Math.min(1, minR);                // facet edge rounding
  const round = box ? minR * Math.min(0.9, 0.03 + 0.45 * melt) : 0;  // box edge radius
  return (x, y, z) => {
    x -= c[0]; y -= c[1]; z -= c[2];
    const d2 = x * x + y * y + z * z;
    if (d2 > reach * reach) return Math.sqrt(d2) - reach + 0.4;
    let lx = ca * x + sa * y, ly = -sa * x + ca * y, lz = z;
    const ty = cb * ly + sb * lz; lz = -sb * ly + cb * lz; ly = ty;
    const t = Math.min(1, Math.max(0, (ly / r[1] + 1) * 0.5));
    const k = Math.max(0.02, 1 - top * Math.pow(t, 1.15) - bottom * Math.pow(1 - t, 1.6));
    lx /= k; lz /= k;
    let m;
    if (box) {
      const qx = Math.abs(lx) - r[0] + round, qy = Math.abs(ly) - r[1] + round, qz = Math.abs(lz) - r[2] + round;
      m = Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - round;
    } else {
      m = (Math.hypot(lx / r[0], ly / r[1], lz / r[2]) - 1) * minR;
    }
    for (let i = 0; i < planes.length; i += 4) {
      const v = planes[i] * lx + planes[i + 1] * ly + planes[i + 2] * lz - planes[i + 3];
      m = edge > 0 ? smax(m, v, edge) : v > m ? v : m;
    }
    return m * k;
  };
}

/* ------------------------------------------------------------------ */
/*  Forms: how parts are arranged. Sizes are before width/height/depth. */
/* ------------------------------------------------------------------ */

export const FORM_NAMES = ['spire', 'boulder', 'shard', 'slab', 'block'];

const FORM_PARTS = {
  // tall peak(s) over a keel, like an iceberg
  spire(add, R, { peaks, taper: T, keel: K }) {
    add({ c: [0.1, 0.35, 0], r: [1.0, 2.0, 0.9], top: T, bottom: 0, lean: [R(-0.1, -0.03), R(-0.08, 0.08)], faces: 18 });
    if (peaks >= 2) {
      add({ c: [-0.72, -0.15, 0.25], r: [0.62, 1.4, 0.55], top: T * 0.968, bottom: 0,
            lean: [R(0.16, 0.24), R(-0.12, 0.12)], faces: 14 });
    }
    add({ c: [0.8, -0.4, -0.15], r: [0.55, 0.95, 0.55], top: T * 0.806, bottom: 0.2,
          lean: [R(-0.35, -0.22), R(-0.1, 0.1)], faces: 12 });
    add({ c: [0.05, -1.2, 0], r: [1.35, 1.0, 1.15], top: 0.15, bottom: K,
          lean: [R(-0.06, 0.06), R(-0.06, 0.06)], faces: 16 });
    if (peaks >= 3) {
      add({ c: [0.55, 0.05, -0.5], r: [0.5, 1.3, 0.45], top: T * 0.96, bottom: 0,
            lean: [R(-0.3, -0.18), R(0.05, 0.15)], faces: 12 });
    }
  },

  // a chunky mass, with extra knobs for more peaks
  boulder(add, R, { peaks, taper: T, keel: K }) {
    add({ c: [0, 0, 0], r: [1.25, 1.0, 1.1], top: T, bottom: K, lean: [R(-0.15, 0.15), R(-0.15, 0.15)], faces: 20 });
    for (let i = 1; i < peaks; i++) {
      const a = i * 2.4 + R(0, 0.6);
      add({ c: [0.72 * Math.cos(a), R(0.1, 0.4), 0.62 * Math.sin(a)], r: [0.62, 0.55, 0.58], top: T, bottom: K * 0.5,
            lean: [R(-0.3, 0.3), R(-0.3, 0.3)], faces: 14 });
    }
  },

  // a long crystal, pointed at both ends; more peaks make a splayed cluster
  shard(add, R, { peaks, taper: T, keel: K }) {
    add({ c: [0, 0, 0], r: [0.75, 1.9, 0.62], top: T, bottom: K, lean: [R(-0.2, 0.2), R(-0.15, 0.15)], faces: 12 });
    for (let i = 1; i < peaks; i++) {
      const a = i * 2.3 + R(0, 0.8), ca = Math.cos(a), sa = Math.sin(a);
      add({ c: [0.4 * ca, R(-0.55, -0.15), 0.34 * sa], r: [0.5, R(1.0, 1.4), 0.44], top: T, bottom: K,
            lean: [-Math.sign(ca) * R(0.3, 0.5), Math.sign(sa) * R(0.15, 0.35)], faces: 10 });
    }
  },

  // a flat tablet with a tapered underside; more peaks add small spires on top
  slab(add, R, { peaks, taper: T, keel: K }) {
    add({ c: [0, 0, 0], r: [1.55, 0.5, 1.25], top: T, bottom: K, lean: [R(-0.06, 0.06), R(-0.06, 0.06)], faces: 20 });
    for (let i = 1; i < peaks; i++) {
      add({ c: [R(-0.8, 0.8), 0.55, R(-0.55, 0.55)], r: [0.3, 0.7, 0.3], top: 0.9, bottom: 0,
            lean: [R(-0.2, 0.2), R(-0.2, 0.2)], faces: 10 });
    }
  },

  // a rounded cube with chipped corners; more peaks stack smaller cubes on it
  block(add, R, { peaks, taper: T, keel: K }) {
    add({ kind: 'box', c: [0, 0, 0], r: [0.95, 0.95, 0.95], top: T, bottom: K,
          lean: [R(-0.05, 0.05), R(-0.05, 0.05)], faces: 14 });
    for (let i = 1; i < peaks; i++) {
      const s = R(0.35, 0.5);
      add({ kind: 'box', c: [R(-0.55, 0.55), 0.7, R(-0.5, 0.5)], r: [s, s, s], top: T, bottom: 0,
            lean: [R(-0.6, 0.6), R(-0.6, 0.6)], faces: 10 });
    }
  },
};

/* ------------------------------------------------------------------ */
/*  buildRock                                                          */
/* ------------------------------------------------------------------ */

/**
 * Build one object. Options (all required):
 *   form, width, height, depth, peaks, taper, keel   – shape
 *   seed, jagged, grooves, lumps, grit, melt         – surface
 *   chunks, tilt, crack                              – how it splits
 *   cell                                             – grid resolution (world units at size 1)
 * Returns { pieces: [{ chunk, center, positions, normals, cut, indices }], axis: [x, y, z] }.
 * `cut` is one byte per vertex: 0 on the rock's outer surface, 255 on fracture faces.
 */
export function buildRock(o) {
  const { seed, form, width, height, depth, peaks, taper, keel, jagged, grooves, lumps, grit, melt, tilt } = o;
  const chunks = Math.max(1, Math.round(o.chunks)), crackAmt = o.crack;
  const rand = mulberry32(Math.round(seed));
  const R = (a, b) => a + (b - a) * rand();
  const noise = makeNoise(rand);

  // Assemble the form's parts, stretched by width / height / depth.
  const dims = [width, height, depth], specs = [], parts = [];
  const add = (spec) => {
    spec.c = spec.c.map((v, i) => v * dims[i]);
    spec.r = spec.r.map((v, i) => v * dims[i]);
    specs.push(spec);
    parts.push(makePart(rand, spec, jagged, melt));
  };
  (FORM_PARTS[form] ?? FORM_PARTS.spire)(add, R, { peaks: Math.round(peaks), taper, keel });

  const blend = melt * 0.4;
  const detailReach = 0.06 + lumps + grooves + grit;  // detail can't move the surface further than this
  const rock = (x, y, z) => {
    let d = Infinity;
    for (const part of parts) { const v = part(x, y, z); d = blend > 0 ? smin(d, v, blend) : v < d ? v : d; }
    if (d > detailReach || d < -detailReach) return d;
    d += lumps * noise(x * 1.4 + 11.3, y * 1.4, z * 1.4 - 4.1);             // undulation
    const g = 1 - Math.abs(noise(x * 3.8 - 7.2, y * 0.45 + 7.7, z * 3.8));  // vertical grooves
    d += grooves * g * g * g * g;
    d += grit * noise(x * 10, y * 10 - 3.3, z * 10 + 1.7);                   // grit
    return d;
  };

  // Bounds of the parts, and a grid around them. Bigger objects get coarser cells, so the
  // cost (and the look) stays about the same at any size.
  const bmin = [Infinity, Infinity, Infinity], bmax = [-Infinity, -Infinity, -Infinity];
  for (const s of specs) {
    const e = partExtent(s);
    for (let i = 0; i < 3; i++) { bmin[i] = Math.min(bmin[i], s.c[i] - e[i]); bmax[i] = Math.max(bmax[i], s.c[i] + e[i]); }
  }
  const cell = o.cell * Math.cbrt(width * height * depth);
  const pad = 0.08 + lumps + grit + melt * 0.1 + 2 * cell;
  const X0 = bmin[0] - pad, Y0 = bmin[1] - pad, Z0 = bmin[2] - pad;
  const NX = Math.ceil((bmax[0] - bmin[0] + 2 * pad) / cell) + 1;
  const NY = Math.ceil((bmax[1] - bmin[1] + 2 * pad) / cell) + 1;
  const NZ = Math.ceil((bmax[2] - bmin[2] + 2 * pad) / cell) + 1;
  const maxX = Math.max(-X0, X0 + NX * cell), maxZ = Math.max(-Z0, Z0 + NZ * cell);

  // Rough fracture planes between chunks. They share one tilted normal, so every piece can
  // spin around that axis without its faces swinging into its neighbours.
  rand();  // keeps seed → shape stable
  const a = tilt * (rand() < 0.5 ? -1 : 1);
  let ax = Math.sin(a), ay = Math.cos(a), az = 0.35 * Math.sin(a);
  const al = Math.hypot(ax, ay, az); ax /= al; ay /= al; az /= al;
  const cuts = [];
  const yLo = bmin[1] + 0.05, yHi = bmax[1] - 0.05;
  for (let j = 1; j < chunks; j++) {
    const yc = yLo + (yHi - yLo) * (j + R(-0.2, 0.2)) / chunks;
    let nx = ax + R(-0.025, 0.025), ny = ay, nz = az + R(-0.025, 0.025);
    const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    cuts.push({ nx, ny, nz, c: ny * yc });
  }
  const crack = (x, y, z) =>
    crackAmt * (0.025 * noise(x * 2.6 + 31, y * 2.6, z * 2.6) + 0.008 * noise(x * 8, y * 8 - 9, z * 8 + 17));
  const crackBand = 0.05 + 0.035 * crackAmt;

  // Sample the field.
  const N = NX * NY * NZ;
  const field = new Float32Array(N), crk = new Float32Array(N);
  for (let k = 0, n = 0; k < NZ; k++) {
    const z = Z0 + k * cell;
    for (let j = 0; j < NY; j++) {
      const y = Y0 + j * cell;
      for (let i = 0; i < NX; i++, n++) {
        const x = X0 + i * cell;
        let d = rock(x, y, z);
        if (i === 0 || j === 0 || k === 0 || i === NX - 1 || j === NY - 1 || k === NZ - 1) d = Math.max(d, cell);
        field[n] = d;
        if (d < 0.1) {
          for (const p of cuts) {
            if (Math.abs(p.nx * x + p.ny * y + p.nz * z - p.c) < crackBand) { crk[n] = crack(x, y, z); break; }
          }
        }
      }
    }
  }

  // Mesh each chunk, then split it into connected pieces.
  const SY = NX, SZ = NX * NY, STRIDE = [1, SY, SZ];
  const CORNER = [0, 1, SY, 1 + SY, SZ, 1 + SZ, SY + SZ, 1 + SY + SZ];
  const EDGES = [];
  for (let a = 0; a < 8; a++) for (let b = 0; b < 3; b++) { const c = a ^ (1 << b); if (a < c) EDGES.push(a, c); }
  const vals = new Float32Array(N), cellVert = new Int32Array(N), g = new Float64Array(8);
  const span = (p) => (Math.abs(p.nx) * maxX + Math.abs(p.nz) * maxZ) / p.ny + crackBand + 0.02;
  const pieces = [];

  for (let ch = 0; ch < chunks; ch++) {
    const lo = cuts[ch - 1], hi = cuts[ch];
    const ja = lo ? Math.max(0, Math.floor((lo.c / lo.ny - span(lo) - Y0) / cell) - 2) : 0;
    const jb = hi ? Math.min(NY - 1, Math.ceil((hi.c / hi.ny + span(hi) - Y0) / cell) + 2) : NY - 1;
    if (jb - ja < 2) continue;

    for (let k = 0; k < NZ; k++) {
      const z = Z0 + k * cell;
      for (let j = ja; j <= jb; j++) {
        const y = Y0 + j * cell;
        for (let i = 0, n = NX * (j + NY * k); i < NX; i++, n++) {
          const x = X0 + i * cell;
          let v = field[n];
          if (v < 0.1) {
            if (lo) v = Math.max(v, -(lo.nx * x + lo.ny * y + lo.nz * z - lo.c + crk[n]));
            if (hi) v = Math.max(v, hi.nx * x + hi.ny * y + hi.nz * z - hi.c + crk[n]);
          }
          if (j === ja || j === jb) v = Math.max(v, cell);
          vals[n] = v;
          cellVert[n] = -1;
        }
      }
    }

    const pos = [], tri = [], cutDepth = [];
    for (let k = 0; k < NZ - 1; k++) {
      for (let j = ja; j < jb; j++) {
        for (let i = 0, n = NX * (j + NY * k); i < NX - 1; i++, n++) {
          let mask = 0;
          for (let q = 0; q < 8; q++) { const v = vals[n + CORNER[q]]; g[q] = v; if (v < 0) mask |= 1 << q; }
          if (mask === 0 || mask === 255) continue;

          let vx = 0, vy = 0, vz = 0, cnt = 0;
          for (let e = 0; e < 24; e += 2) {
            const a = EDGES[e], b = EDGES[e + 1];
            if (!(((mask >> a) ^ (mask >> b)) & 1)) continue;
            const t = g[a] / (g[a] - g[b]);
            vx += (a & 1) + t * ((b & 1) - (a & 1));
            vy += ((a >> 1) & 1) + t * (((b >> 1) & 1) - ((a >> 1) & 1));
            vz += ((a >> 2) & 1) + t * (((b >> 2) & 1) - ((a >> 2) & 1));
            cnt++;
          }
          const vi = pos.length / 3, fx = vx / cnt, fy = vy / cnt, fz = vz / cnt;
          cellVert[n] = vi;
          pos.push(X0 + (i + fx) * cell, Y0 + (j + fy) * cell, Z0 + (k + fz) * cell);

          // How far the cut, rather than the rock's own surface, shapes this spot: about 0 on the
          // outside, growing on fracture faces with distance from the rim.
          let cd = 0;
          for (let q = 0; q < 8; q++) {
            cd += (q & 1 ? fx : 1 - fx) * (q & 2 ? fy : 1 - fy) * (q & 4 ? fz : 1 - fz) * (g[q] - field[n + CORNER[q]]);
          }
          cutDepth.push(cd);

          const coord = [i, j, k];
          for (let ax = 0; ax < 3; ax++) {
            if (!((mask ^ (mask >> (1 << ax))) & 1)) continue;
            const u = (ax + 1) % 3, w = (ax + 2) % 3;
            if (coord[u] === 0 || coord[w] === 0) continue;
            const du = STRIDE[u], dw = STRIDE[w];
            const b = cellVert[n - du], c = cellVert[n - du - dw], d = cellVert[n - dw];
            if (b < 0 || c < 0 || d < 0) continue;
            if (mask & 1) tri.push(vi, b, c, vi, c, d);
            else tri.push(vi, d, c, vi, c, b);
          }
        }
      }
    }

    // connected components
    const V = pos.length / 3;
    const parent = new Int32Array(V);
    for (let v = 0; v < V; v++) parent[v] = v;
    const find = (v) => { while (parent[v] !== v) { parent[v] = parent[parent[v]]; v = parent[v]; } return v; };
    for (let t = 0; t < tri.length; t += 3) {
      const ra = find(tri[t]);
      for (let q = 1; q < 3; q++) { const rb = find(tri[t + q]); if (rb !== ra) parent[rb] = ra; }
    }
    const groups = new Map(), local = new Int32Array(V);
    for (let v = 0; v < V; v++) {
      const r = find(v);
      let gr = groups.get(r);
      if (!gr) groups.set(r, (gr = { verts: [], tris: [] }));
      local[v] = gr.verts.length;
      gr.verts.push(v);
    }
    for (let t = 0; t < tri.length; t += 3) {
      groups.get(find(tri[t])).tris.push(local[tri[t]], local[tri[t + 1]], local[tri[t + 2]]);
    }
    for (const gr of groups.values()) {
      if (gr.verts.length < 120) continue; // drop crumbs
      const m = gr.verts.length, positions = new Float32Array(m * 3), cut = new Uint8Array(m);
      let cx = 0, cy = 0, cz = 0;
      for (let q = 0; q < m; q++) {
        const v = gr.verts[q] * 3;
        cx += pos[v]; cy += pos[v + 1]; cz += pos[v + 2];
      }
      cx /= m; cy /= m; cz /= m;
      for (let q = 0; q < m; q++) {
        const v = gr.verts[q] * 3;
        positions[q * 3] = pos[v] - cx;
        positions[q * 3 + 1] = pos[v + 1] - cy;
        positions[q * 3 + 2] = pos[v + 2] - cz;
        cut[q] = Math.round(255 * Math.min(1, Math.max(0, cutDepth[gr.verts[q]] / (1.5 * cell))));
      }
      const indices = Uint32Array.from(gr.tris);
      pieces.push({ chunk: ch, center: [cx, cy, cz], positions, normals: vertexNormals(positions, indices), cut, indices });
    }
  }
  return { pieces, axis: [ax, ay, az] };
}

// Area-weighted vertex normals (same result as three.js computeVertexNormals).
function vertexNormals(p, idx) {
  const n = new Float32Array(p.length);
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const e1x = p[b] - p[a], e1y = p[b + 1] - p[a + 1], e1z = p[b + 2] - p[a + 2];
    const e2x = p[c] - p[a], e2y = p[c + 1] - p[a + 1], e2z = p[c + 2] - p[a + 2];
    const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
    n[a] += nx; n[a + 1] += ny; n[a + 2] += nz;
    n[b] += nx; n[b + 1] += ny; n[b + 2] += nz;
    n[c] += nx; n[c + 1] += ny; n[c + 2] += nz;
  }
  for (let i = 0; i < n.length; i += 3) {
    const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1;
    n[i] /= l; n[i + 1] /= l; n[i + 2] /= l;
  }
  return n;
}

// Worker entry: post build options in, get { pieces, axis } (or { error }) back.
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  self.onmessage = ({ data }) => {
    try {
      const t = performance.now();
      const out = buildRock(data);
      out.ms = performance.now() - t;
      const transfer = out.pieces.flatMap((p) => [p.positions.buffer, p.normals.buffer, p.cut.buffer, p.indices.buffer]);
      self.postMessage(out, transfer);
    } catch (err) {
      self.postMessage({ error: String(err?.stack ?? err) });
    }
  };
}
