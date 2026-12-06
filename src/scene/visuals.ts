import * as THREE from "three";

// ---------------------------------------------------------------------------
// Ring systems — dimensions from published sources (cited in the About
// panel): Saturn bands via the Gazetteer of Planetary Nomenclature / NASA
// ring factsheets (as summarized in Wikipedia, "Rings of Saturn", Overall
// structure); Jupiter's main ring via Wikipedia, "Rings of Jupiter".
// Uranus and Neptune rings are NOT rendered: their dimensions are not in
// the catalog and are not invented here.
// ---------------------------------------------------------------------------

export interface RingBand {
  fromKm: number;
  toKm: number;
  alpha: number;
}

export interface RingSystem {
  innerKm: number;
  outerKm: number;
  tint: string;
  bands: RingBand[];
}

export const SATURN_RINGS: RingSystem = {
  innerKm: 66_900,
  outerKm: 136_775,
  tint: "#d8c9a8",
  bands: [
    { fromKm: 66_900, toKm: 74_658, alpha: 0.05 }, // D ring
    { fromKm: 74_658, toKm: 92_000, alpha: 0.22 }, // C ring
    { fromKm: 92_000, toKm: 117_580, alpha: 0.8 }, // B ring
    { fromKm: 117_580, toKm: 122_170, alpha: 0.04 }, // Cassini Division
    { fromKm: 122_170, toKm: 136_775, alpha: 0.5 }, // A ring
  ],
};

export const JUPITER_RINGS: RingSystem = {
  innerKm: 122_500,
  outerKm: 129_000,
  tint: "#b0a898",
  bands: [{ fromKm: 122_500, toKm: 129_000, alpha: 0.1 }],
};

/** RingGeometry with UVs remapped so u = normalized radius (radial striping). */
export function makeRingGeometry(
  innerKm: number,
  outerKm: number,
  segments = 256,
): THREE.RingGeometry {
  const geo = new THREE.RingGeometry(innerKm, outerKm, segments, 1);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    uv.setXY(i, (v.length() - innerKm) / (outerKm - innerKm), 0.5);
  }
  uv.needsUpdate = true;
  return geo;
}

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** 1-pixel-tall radial texture: one horizontal strip per ring band. */
export function makeRingTexture(sys: RingSystem): THREE.CanvasTexture {
  const W = 512;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = 1;
  const ctx = c.getContext("2d")!;
  ctx.clearRect(0, 0, W, 1);
  const [r, g, b] = hexToRgb(sys.tint);
  const span = sys.outerKm - sys.innerKm;
  for (const band of sys.bands) {
    const x0 = ((band.fromKm - sys.innerKm) / span) * W;
    const x1 = ((band.toKm - sys.innerKm) / span) * W;
    ctx.fillStyle = `rgba(${r},${g},${b},${band.alpha})`;
    ctx.fillRect(Math.floor(x0), 0, Math.ceil(x1 - x0) + 1, 1);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  return tex;
}

// ---------------------------------------------------------------------------
// Planet banding — subtle illustrative latitude bands for the giants.
// Not mapped imagery; documented as illustrative in the About panel.
// ---------------------------------------------------------------------------

export interface Band {
  v: number; // 0 (south pole) .. 1 (north pole)
  w: number; // half-width in v units
  color: string;
  alpha: number;
}

export function makeBandTexture(base: string, bands: Band[]): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 2;
  c.height = 512;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 2, 512);
  for (const band of bands) {
    const [r, g, b] = hexToRgb(band.color);
    const y0 = (band.v - band.w) * 512;
    const y1 = (band.v + band.w) * 512;
    const grad = ctx.createLinearGradient(0, y0, 0, y1);
    grad.addColorStop(0, `rgba(${r},${g},${b},0)`);
    grad.addColorStop(0.5, `rgba(${r},${g},${b},${band.alpha})`);
    grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, y0, 2, y1 - y0);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export const JUPITER_BANDS: Band[] = [
  { v: 0.72, w: 0.05, color: "#b8946a", alpha: 0.35 },
  { v: 0.6, w: 0.045, color: "#a98a60", alpha: 0.4 },
  { v: 0.5, w: 0.05, color: "#b3906a", alpha: 0.35 },
  { v: 0.4, w: 0.045, color: "#a5825c", alpha: 0.4 },
  { v: 0.28, w: 0.05, color: "#b8946a", alpha: 0.3 },
];

export const SATURN_BANDS: Band[] = [
  { v: 0.62, w: 0.09, color: "#c9b283", alpha: 0.3 },
  { v: 0.45, w: 0.08, color: "#bda678", alpha: 0.3 },
  { v: 0.3, w: 0.07, color: "#c9b283", alpha: 0.22 },
];

// ---------------------------------------------------------------------------
// Markers, glow, atmosphere
// ---------------------------------------------------------------------------

/** Soft-edged white disc for the minimum-size point markers. */
export function makeDotTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 32;
  c.height = 32;
  const ctx = c.getContext("2d")!;
  const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.72, "rgba(255,255,255,1)");
g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Radial falloff sprite for the Sun's restrained glow. */
export function makeGlowTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext("2d")!;
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, "rgba(255,240,214,0.85)");
  g.addColorStop(0.25, "rgba(255,228,180,0.38)");
  g.addColorStop(0.6, "rgba(255,214,150,0.1)");
  g.addColorStop(1, "rgba(255,214,150,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ---------------------------------------------------------------------------
// Procedural surface textures — illustrative albedo variation for the rocky
// and icy worlds. Deterministic (seeded) value-noise fBm, seamless in
// longitude; NOT mapped imagery (documented in the About panel). Earth's
// ocean/land split and the polar caps are stylized, not geographic.
// ---------------------------------------------------------------------------

/** Integer lattice hash → [0,1). Deterministic for a given (ix, iy, seed). */
function hash2(ix: number, iy: number, seed: number): number {
  let h =
    Math.imul(ix, 0x27d4eb2d) ^
    Math.imul(iy, 0x165667b1) ^
    Math.imul(seed, 0x9e3779b9);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/**
 * 2D value noise on an integer lattice. The x axis wraps every `periodX`
 * cells so textures sampled with u ∈ [0,1) are seamless around the sphere.
 */
function valueNoise(x: number, y: number, periodX: number, seed: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const wx0 = ((x0 % periodX) + periodX) % periodX;
  const wx1 = (wx0 + 1) % periodX;
  const n00 = hash2(wx0, y0, seed);
  const n10 = hash2(wx1, y0, seed);
  const n01 = hash2(wx0, y0 + 1, seed);
  const n11 = hash2(wx1, y0 + 1, seed);
  const a = n00 + (n10 - n00) * sx;
  const b = n01 + (n11 - n01) * sx;
  return a + (b - a) * sy;
}

/** Fractal sum of value noise; x wraps at `fx` lattice cells per octave. */
function fbm2(
  x: number,
  y: number,
  fx: number,
  fy: number,
  octaves: number,
  seed: number,
): number {
  let amp = 0.5;
  let sum = 0;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += amp * valueNoise(x * fx, y * fy, fx, seed + o * 101);
    norm += amp;
    amp *= 0.5;
    fx *= 2;
    fy *= 2;
  }
  return sum / norm;
}

export interface PlanetTextureSpec {
  seed: number;
  /** Base albedo (the planet's catalog colour). */
  base: string;
  /** Mottling strength, 0..1 (default 0.16). */
  variation?: number;
  /** Longitude noise frequency in whole lattice cells (default 6). */
  freq?: number;
  /** Earth-style: stylized oceans + landmasses instead of plain mottling. */
  ocean?: boolean;
  /** |v − 0.5| at which polar caps begin (omit for none). */
  polarCap?: number;
  capColor?: string;
}

const EARTH_OCEAN_DEEP = hexToRgb("#123c66");
const EARTH_OCEAN_SHALLOW = hexToRgb("#2f6ea8");
const EARTH_LAND_GREEN = hexToRgb("#41703a");
const EARTH_LAND_ARID = hexToRgb("#8f7a4d");

/** Equirectangular procedural albedo map (512×256) for one planet. */
export function makePlanetTexture(spec: PlanetTextureSpec): THREE.CanvasTexture {
  const W = 512;
  const H = 256;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d")!;
  const img = ctx.createImageData(W, H);
  const data = img.data;
  const [br, bg, bb] = hexToRgb(spec.base);
  const variation = spec.variation ?? 0.16;
  const freq = Math.max(2, Math.round(spec.freq ?? 6));
  const capColor = spec.capColor ? hexToRgb(spec.capColor) : null;

  for (let py = 0; py < H; py++) {
    const v = (py + 0.5) / H;
    for (let px = 0; px < W; px++) {
      const u = (px + 0.5) / W;
      let r: number;
      let g: number;
      let b: number;

      if (spec.ocean) {
        // Stylized continents: thresholded fBm; shallows near the coast.
        const land = fbm2(u, v, freq, Math.max(2, freq >> 1), 5, spec.seed);
        if (land > 0.54) {
          const aridity = fbm2(u, v, freq * 2, freq, 3, spec.seed + 31);
          const elev = smoothstep(0.54, 0.72, land);
          const lr = EARTH_LAND_GREEN[0] + (EARTH_LAND_ARID[0] - EARTH_LAND_GREEN[0]) * aridity;
          const lg = EARTH_LAND_GREEN[1] + (EARTH_LAND_ARID[1] - EARTH_LAND_GREEN[1]) * aridity;
          const lb = EARTH_LAND_GREEN[2] + (EARTH_LAND_ARID[2] - EARTH_LAND_GREEN[2]) * aridity;
          const k = 0.85 + 0.3 * elev;
          r = lr * k;
          g = lg * k;
          b = lb * k;
        } else {
          const depth = smoothstep(0.3, 0.54, land); // 0 deep … 1 coastal
          r = EARTH_OCEAN_DEEP[0] + (EARTH_OCEAN_SHALLOW[0] - EARTH_OCEAN_DEEP[0]) * depth;
          g = EARTH_OCEAN_DEEP[1] + (EARTH_OCEAN_SHALLOW[1] - EARTH_OCEAN_DEEP[1]) * depth;
          b = EARTH_OCEAN_DEEP[2] + (EARTH_OCEAN_SHALLOW[2] - EARTH_OCEAN_DEEP[2]) * depth;
        }
      } else {
        const n = fbm2(u, v, freq, Math.max(2, freq >> 1), 4, spec.seed);
        const d = 1 + (n - 0.5) * 2 * variation;
        r = br * d;
        g = bg * d;
        b = bb * d;
      }

      if (spec.polarCap !== undefined && capColor) {
        const cap = smoothstep(spec.polarCap, spec.polarCap + 0.04, Math.abs(v - 0.5));
        if (cap > 0) {
          r += (capColor[0] - r) * cap;
          g += (capColor[1] - g) * cap;
          b += (capColor[2] - b) * cap;
        }
      }

      const i = (py * W + px) * 4;
      data[i] = Math.min(255, Math.max(0, r));
      data[i + 1] = Math.min(255, Math.max(0, g));
      data[i + 2] = Math.min(255, Math.max(0, b));
      data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 4;
  return tex;
}

/** Wide, soft halo for the Sun's corona layer (rendered behind the glow). */
export function makeCoronaTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext("2d")!;
  const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  g.addColorStop(0, "rgba(255,238,204,0.55)");
  g.addColorStop(0.2, "rgba(255,222,164,0.26)");
  g.addColorStop(0.5, "rgba(255,204,138,0.08)");
  g.addColorStop(1, "rgba(255,204,138,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export interface AtmosphereConfig {
  color: string;
  strength: number;
  scale: number;
}

export const ATMOSPHERES: Record<string, AtmosphereConfig> = {
  venus: { color: "#e8d9a8", strength: 0.5, scale: 1.05 },
  earth: { color: "#7fb2e5", strength: 0.55, scale: 1.05 },
  mars: { color: "#d99a6a", strength: 0.16, scale: 1.03 },
  jupiter: { color: "#d8bc94", strength: 0.22, scale: 1.035 },
  saturn: { color: "#d6c294", strength: 0.18, scale: 1.035 },
  uranus: { color: "#9fc9d1", strength: 0.25, scale: 1.04 },
  neptune: { color: "#6b83c6", strength: 0.3, scale: 1.04 },
};

/**
 * Back-side fresnel rim shell. Includes the logdepthbuf shader chunks
 * because the Canvas renders with logarithmicDepthBuffer enabled.
 */
export function makeAtmosphereMaterial(
  color: string,
  strength: number,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uStrength: { value: strength },
    },
    vertexShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      varying vec3 vNormal;
      varying vec3 vView;
      void main() {
        vNormal = normalize(normalMatrix * normal);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vView = -mv.xyz;
        gl_Position = projectionMatrix * mv;
        #include <logdepthbuf_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      uniform vec3 uColor;
      uniform float uStrength;
      varying vec3 vNormal;
      varying vec3 vView;
      void main() {
        float rim = pow(1.0 - abs(dot(normalize(vNormal), normalize(vView))), 3.2);
        gl_FragColor = vec4(uColor, rim * uStrength);
        #include <logdepthbuf_fragment>
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.BackSide,
  });
}