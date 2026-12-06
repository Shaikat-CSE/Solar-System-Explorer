"use client";

import { useEffect, useMemo, useRef, type RefObject } from "react";
import * as THREE from "three";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { PLANET_ORDER, catalog, moonRecord, type Vec3 } from "../lib/catalog";
import {
  eclToThree,
  frameBasisFromPole,
  moonFrameBasis,
  moonOrbitPathKm,
  moonState,
  planetOrbitPathKm,
  planetPositionKm,
  planetSpinPoleEcliptic,
  planetSpinRad,
  planetState,
  vAdd,
  type FrameBasis,
} from "../lib/ephemeris";
import { simClock } from "../lib/clock";
import { useStore } from "../store";
import { liveData } from "../lib/liveData";
import { BODIES, MOONS_BY_PLANET, TREE_ROOTS, orbitingMoons } from "./registry";
import {
  ATMOSPHERES,
  JUPITER_BANDS,
  JUPITER_RINGS,
  SATURN_BANDS,
  SATURN_RINGS,
  makeAtmosphereMaterial,
  makeBandTexture,
  makeCoronaTexture,
  makeDotTexture,
  makeGlowTexture,
  makePlanetTexture,
  makeRingGeometry,
  makeRingTexture,
  type PlanetTextureSpec,
} from "./visuals";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const Z_AXIS = new THREE.Vector3(0, 0, 1);
const ACCENT = new THREE.Color("#e8a33d");
const LINE_BASE = new THREE.Color("#77808f");

const MOON_CAPACITY = 300;
const ORBIT_SAMPLES = 360;
const MOON_ORBIT_SAMPLES = 180;
const TRANSITION_MS = 1400;
/** Recompute orbit paths when the clock moves further than this. */
const PATH_REFRESH_JD = 5;
/** Moons beyond this semi-major axis are ignored for shadow coverage. */
const SHADOW_MOON_A_CAP = 4_000_000;
const SUN_RADIUS_KM =
  catalog.sun.factValues.meanRadiusKm ??
  catalog.sun.factValues.equatorialRadiusKm ??
  695_700;
/** Camera framing distance when focused on the Sun. */
const SUN_FIT_DIST = 3.2e9;
/** Radius of the camera-following star shell (scene units = km). */
const STAR_RADIUS = 8e9;
const TWO_PI = Math.PI * 2;

// Module-level handles written by the scene each frame and read by the
// pointer handler outside the Canvas (there is exactly one canvas).
export const sceneHandles: {
  camera: THREE.Camera | null;
  count: number;
  rendered: { id: string; pos: THREE.Vector3 }[];
} = { camera: null, count: 0, rendered: [] };

// Shared temporaries (single-threaded render loop).
const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const tmpC = new THREE.Vector3();
const tmpD = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();
const tmpQS = new THREE.Quaternion();
const tmpM = new THREE.Matrix4();
const tmpS = new THREE.Vector3();
const projTmp = new THREE.Vector3();

function quatFromBasis(b: FrameBasis): THREE.Quaternion {
  const ex = eclToThree(b.x);
  const ey = eclToThree(b.y);
  const ez = eclToThree(b.z);
  const m = new THREE.Matrix4();
  m.makeBasis(
    new THREE.Vector3(ex[0], ex[1], ex[2]),
    new THREE.Vector3(ey[0], ey[1], ey[2]),
    new THREE.Vector3(ez[0], ez[1], ez[2]),
  );
  return new THREE.Quaternion().setFromRotationMatrix(m);
}

/** Deterministic PRNG (mulberry32) for the starfield. */
function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * One star layer: points on a camera-centred shell, rendered in the opaque
 * pass (alphaTest, no depth test/write) at a negative render order so every
 * other object paints over them. Fixed pixel size → distant-star look.
 */
function buildStarLayer(
  count: number,
  size: number,
  seed: number,
  tex: THREE.Texture,
): THREE.Points {
  const rng = makeRng(seed);
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const z = rng() * 2 - 1;
    const phi = rng() * TWO_PI;
    const rxy = Math.sqrt(Math.max(0, 1 - z * z));
    pos[i * 3] = Math.cos(phi) * rxy * STAR_RADIUS;
    pos[i * 3 + 1] = z * STAR_RADIUS;
    pos[i * 3 + 2] = Math.sin(phi) * rxy * STAR_RADIUS;
    const tint = rng();
    if (tint < 0.7) c.setRGB(1, 1, 1);
    else if (tint < 0.85) c.set("#ffe3ba");
    else c.set("#c9d9ff");
    const b = 0.4 + rng() * 0.6;
    col[i * 3] = c.r * b;
    col[i * 3 + 1] = c.g * b;
    col[i * 3 + 2] = c.b * b;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  const mat = new THREE.PointsMaterial({
    size,
    sizeAttenuation: false,
    map: tex,
    vertexColors: true,
    alphaTest: 0.3,
    depthWrite: false,
    depthTest: false,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  pts.renderOrder = -2;
  return pts;
}

function fitDistance(id: string, radiusScale: number): number {
  const info = BODIES[id];
  if (!info) return SUN_FIT_DIST;
  if (info.kind === "sun") return SUN_FIT_DIST;
  const rUnits = (info.radiusKm ?? 100) * radiusScale;
  if (info.kind === "moon") return Math.max(rUnits * 8, 3000);
  // Planet system: frame the planet plus its inner moons; the distant
  // irregular satellites remain reachable by zooming out.
  return Math.max(rUnits * 12, 1.5e4);
}

/** Focus point in world (heliocentric ecliptic) km. */
function computeFocusPos(
  focusId: string,
  jd: number,
  planetPos: Record<string, Vec3>,
): Vec3 {
  const info = BODIES[focusId];
  if (!info || info.kind === "sun") return [0, 0, 0];
  if (info.kind === "planet" || info.kind === "dwarf") {
    return planetPos[focusId] ?? [0, 0, 0];
  }
  const parentId = info.parentId ?? "sun";
  const parent = planetPos[parentId] ?? [0, 0, 0];
  const m = moonRecord(focusId);
  if (!m || !m.orbit) return parent;
  const ms = moonState(m, jd);
  return ms ? vAdd(parent, ms.posRelKm) : parent;
}

// ---------------------------------------------------------------------------
// Scene contents
// ---------------------------------------------------------------------------

function SceneContents({
  labelDom,
}: {
  labelDom: RefObject<Record<string, HTMLDivElement | null>>;
}) {
  const { camera, size } = useThree();
  const controlsRef = useRef<OrbitControlsImpl | null>(null);

  const focusId = useStore((s) => s.focusId);
  const selectedId = useStore((s) => s.selectedId);
  const radiusScale = useStore((s) => s.radiusScale);

  // Focus system: planet/dwarf themselves, or the parent of a focused moon.
  const focusInfo = BODIES[focusId];
  const systemId =
    focusInfo && (focusInfo.kind === "planet" || focusInfo.kind === "dwarf")
      ? focusId
      : focusInfo && focusInfo.kind === "moon"
        ? focusInfo.parentId
        : null;

  const moonSet = useMemo(
    () => (systemId ? orbitingMoons(systemId) : []),
    [systemId],
  );
  const moonQuats = useMemo(
    () => moonSet.map((m) => quatFromBasis(moonFrameBasis(m))),
    [moonSet],
  );

  // --- static assets -------------------------------------------------------
  const sphereGeo = useMemo(() => new THREE.SphereGeometry(1, 48, 32), []);
  const sphereGeoZ = useMemo(() => {
    const g = new THREE.SphereGeometry(1, 48, 32);
    g.rotateX(Math.PI / 2); // spin axis becomes local +Z (pole direction)
    return g;
  }, []);
  const moonGeo = useMemo(() => new THREE.SphereGeometry(1, 20, 14), []);
  const moonMat = useMemo(() => {
    // Shared grey mottling so moons are not flat white discs when close up.
    const tex = makePlanetTexture({
      seed: 5,
      base: "#a9a9a9",
      variation: 0.2,
      freq: 9,
    });
    return new THREE.MeshStandardMaterial({
      color: "#ffffff",
      roughness: 0.95,
      metalness: 0,
      map: tex,
    });
  }, []);
  const rodGeo = useMemo(() => {
    const g = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true);
    g.rotateX(Math.PI / 2);
    return g;
  }, []);
  const rodMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: "#8d97a8",
        transparent: true,
        opacity: 0.3,
        depthWrite: false,
      }),
    [],
  );
  const dotTex = useMemo(() => makeDotTexture(), []);
  const glowTex = useMemo(() => makeGlowTexture(), []);
  const coronaTex = useMemo(() => makeCoronaTexture(), []);
  const starLayers = useMemo(
    () => ({
      dim: buildStarLayer(2400, 1.7, 20261206, dotTex),
      bright: buildStarLayer(240, 3.4, 77777, dotTex),
    }),
    [dotTex],
  );

  const ringAssets = useMemo(() => {
    const build = (sys: typeof SATURN_RINGS) => {
      const geo = makeRingGeometry(sys.innerKm, sys.outerKm);
      const tex = makeRingTexture(sys);
      const mat = new THREE.MeshStandardMaterial({
        map: tex,
        transparent: true,
        side: THREE.DoubleSide,
        depthWrite: false,
        alphaTest: 0.02,
        roughness: 0.9,
        metalness: 0,
      });
      return { geo, mat };
    };
    return { saturn: build(SATURN_RINGS), jupiter: build(JUPITER_RINGS) };
  }, []);

  const bandTextures = useMemo(
    () => ({
      jupiter: makeBandTexture("#c9a87c", JUPITER_BANDS),
      saturn: makeBandTexture("#d2bc8e", SATURN_BANDS),
    }),
    [],
  );

  // Procedural albedo maps for the non-banded worlds (illustrative mottling;
  // Earth gets a stylised ocean/land split). Not mapped imagery.
  const planetTextures = useMemo(() => {
    const base = (pid: string): PlanetTextureSpec => ({
      seed: 1,
      base: BODIES[pid].color,
    });
    return {
      mercury: makePlanetTexture({ ...base("mercury"), variation: 0.3, freq: 7, seed: 11 }),
      venus: makePlanetTexture({ ...base("venus"), variation: 0.09, freq: 4, seed: 23 }),
      earth: makePlanetTexture({
        ...base("earth"),
        ocean: true,
        polarCap: 0.43,
        capColor: "#eef2f5",
        freq: 5,
        seed: 47,
      }),
      mars: makePlanetTexture({
        ...base("mars"),
        variation: 0.26,
        freq: 6,
        seed: 59,
        polarCap: 0.46,
        capColor: "#e8e2d8",
      }),
      uranus: makePlanetTexture({ ...base("uranus"), variation: 0.05, freq: 4, seed: 71 }),
      neptune: makePlanetTexture({ ...base("neptune"), variation: 0.09, freq: 5, seed: 83 }),
      pluto: makePlanetTexture({ ...base("pluto"), variation: 0.24, freq: 5, seed: 97 }),
    } as Partial<Record<string, THREE.CanvasTexture>>;
  }, []);

  const sunTex = useMemo(
    () =>
      makePlanetTexture({
        seed: 3,
        base: "#fff3da",
        variation: 0.09,
        freq: 14,
      }),
    [],
  );

  const atmoMats = useMemo(() => {
    const m: Record<string, THREE.ShaderMaterial> = {};
    for (const [pid, cfg] of Object.entries(ATMOSPHERES)) {
      m[pid] = makeAtmosphereMaterial(cfg.color, cfg.strength);
    }
    return m;
  }, []);

  // Static pole orientations (ecliptic → three via eclToThree columns).
  const planetQuats = useMemo(() => {
    const q: Record<string, THREE.Quaternion> = {};
    for (const pid of PLANET_ORDER) {
      const pole = planetSpinPoleEcliptic(pid);
      q[pid] = pole
        ? quatFromBasis(frameBasisFromPole(pole))
        : new THREE.Quaternion();
    }
    return q;
  }, []);

  const dotColorMap = useMemo(() => {
    const m: Record<string, THREE.Color> = {};
    for (const [id, b] of Object.entries(BODIES)) m[id] = new THREE.Color(b.color);
    return m;
  }, []);

  const dotGeo = useMemo(() => {
    const geo = new THREE.BufferGeometry();
    const cap = 1 + PLANET_ORDER.length + MOON_CAPACITY;
    const pos = new THREE.BufferAttribute(new Float32Array(cap * 3), 3);
    const col = new THREE.BufferAttribute(new Float32Array(cap * 3), 3);
    pos.setUsage(THREE.DynamicDrawUsage);
    col.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute("position", pos);
    geo.setAttribute("color", col);
    geo.setDrawRange(0, 0);
    return geo;
  }, []);

  const planetOrbitLines = useMemo(() => {
    const rec: Record<string, THREE.Line> = {};
    for (const pid of PLANET_ORDER) {
      const geo = new THREE.BufferGeometry();
      const attr = new THREE.BufferAttribute(
        new Float32Array((ORBIT_SAMPLES + 1) * 3),
        3,
      );
      attr.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute("position", attr);
      // Per-vertex brightness: a comet-like trail that is brightest at the
      // planet and fades behind it (grayscale; hue comes from the material).
      const col = new THREE.BufferAttribute(
        new Float32Array((ORBIT_SAMPLES + 1) * 3),
        3,
      );
      col.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute("color", col);
      const mat = new THREE.LineBasicMaterial({
        color: LINE_BASE.clone(),
        vertexColors: true,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const line = new THREE.Line(geo, mat);
      line.frustumCulled = false;
      rec[pid] = line;
    }
    return rec;
  }, []);

  const moonOrbitLine = useMemo(() => {
    const geo = new THREE.BufferGeometry();
    const attr = new THREE.BufferAttribute(
      new Float32Array((MOON_ORBIT_SAMPLES + 1) * 3),
      3,
    );
    attr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute("position", attr);
    const col = new THREE.BufferAttribute(
      new Float32Array((MOON_ORBIT_SAMPLES + 1) * 3),
      3,
    );
    col.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute("color", col);
    const mat = new THREE.LineBasicMaterial({
      color: ACCENT.clone(),
      vertexColors: true,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const line = new THREE.Line(geo, mat);
    line.frustumCulled = false;
    line.visible = false;
    return line;
  }, []);

  // --- refs ----------------------------------------------------------------
  const sunGroupRef = useRef<THREE.Group>(null);
  const sunMeshRef = useRef<THREE.Mesh>(null);
  const glowRef = useRef<THREE.Sprite>(null);
  const coronaRef = useRef<THREE.Sprite>(null);
  const starGroupRef = useRef<THREE.Group>(null);
  const pointLightRef = useRef<THREE.PointLight>(null);
  const dirLightRef = useRef<THREE.DirectionalLight>(null);
  const dirTargetRef = useRef<THREE.Group>(null);
  const planetGroups = useRef<Record<string, THREE.Group | null>>({});
  const spinMeshes = useRef<Record<string, THREE.Mesh | null>>({});
  const moonMeshRef = useRef<THREE.InstancedMesh>(null);
  const dotsRef = useRef<THREE.Points>(null);
  const labelAnchorRefs = useRef<Record<string, THREE.Group | null>>({});
  const moonLabelRef = useRef<THREE.Group>(null);

  const sim = useRef({
    origin: [0, 0, 0] as Vec3,
    transition: null as null | {
      t0: number;
      fromOrigin: Vec3;
      fromTarget: THREE.Vector3;
      dir: THREE.Vector3;
      fromDist: number;
      toDist: number;
    },
    lastPathJD: -1e12,
    pathCache: {} as Record<string, Vec3[]>,
    moonPathKey: "",
    moonPath: null as Vec3[] | null,
  });

  // --- effects ---------------------------------------------------------------
  useEffect(() => {
    sceneHandles.camera = camera;
    if (sceneHandles.rendered.length === 0) {
      const cap = 1 + PLANET_ORDER.length + MOON_CAPACITY;
      for (let i = 0; i < cap; i++) {
        sceneHandles.rendered.push({ id: "", pos: new THREE.Vector3() });
      }
    }
    return () => {
      sceneHandles.camera = null;
    };
  }, [camera]);

  useEffect(() => {
    if (dirLightRef.current && dirTargetRef.current) {
      dirLightRef.current.target = dirTargetRef.current;
    }
    if (moonMeshRef.current) moonMeshRef.current.count = 0;
  }, []);

  // Camera transition whenever the focus changes.
  useEffect(() => {
    const ctrl = controlsRef.current;
    if (!ctrl) return;
    const st = useStore.getState();
    const planetPos: Record<string, Vec3> = {};
    for (const pid of PLANET_ORDER) {
      planetPos[pid] = planetPositionKm(pid, simClock.jd) ?? [0, 0, 0];
    }
    const focusNow = computeFocusPos(focusId, simClock.jd, planetPos);
    const toDist = fitDistance(focusId, st.radiusScale);
    const s = sim.current;
    const originMoved =
      Math.abs(focusNow[0] - s.origin[0]) > 1 ||
      Math.abs(focusNow[1] - s.origin[1]) > 1 ||
      Math.abs(focusNow[2] - s.origin[2]) > 1;
    const fromTarget = ctrl.target.clone();
    const dir = camera.position.clone().sub(fromTarget);
    const fromDist = dir.length();
    const distMoved = Math.abs(fromDist - toDist) > toDist * 0.02;
    if (!originMoved && !distMoved) {
      s.transition = null;
      return;
    }
    if (fromDist < 1e-6) dir.set(0.55, 0.42, 0.72);
    dir.normalize();
    s.transition = {
      t0: performance.now(),
      fromOrigin: [s.origin[0], s.origin[1], s.origin[2]],
      fromTarget,
      dir,
      fromDist: Math.max(fromDist, 1),
      toDist,
    };
    ctrl.enabled = false;
  }, [focusId, camera]);

  // --- per-frame ------------------------------------------------------------
  useFrame((state, delta) => {
    const st = useStore.getState();
    const dt = Math.min(delta, 0.05);
    if (st.playing) simClock.jd += st.direction * st.speedDps * dt;
    const jd = simClock.jd;
    liveData.jd = jd;

    const cam = state.camera;
    const ctrl = controlsRef.current;
    const s = sim.current;

    // 1) Planet states (heliocentric ecliptic km + vis-viva speed).
    const planetPos: Record<string, Vec3> = {};
    const planetE: Record<string, number> = {};
    for (const pid of PLANET_ORDER) {
      const pst = planetState(pid, jd);
      planetPos[pid] = pst ? pst.posKm : [0, 0, 0];
      if (pst) {
        liveData.planetRkm[pid] = pst.rKm;
        liveData.planetVks[pid] = pst.speedKmS;
        planetE[pid] = pst.E;
      }
    }

    // 2) Focus point; camera transition or follow.
    const focusVec = computeFocusPos(focusId, jd, planetPos);
    const ox = focusVec[0];
    const oy = focusVec[1];
    const oz = focusVec[2];
    const tr = s.transition;
    if (tr) {
      const t = Math.min(1, (performance.now() - tr.t0) / TRANSITION_MS);
      const e = t * t * (3 - 2 * t);
      s.origin[0] = tr.fromOrigin[0] + (ox - tr.fromOrigin[0]) * e;
      s.origin[1] = tr.fromOrigin[1] + (oy - tr.fromOrigin[1]) * e;
      s.origin[2] = tr.fromOrigin[2] + (oz - tr.fromOrigin[2]) * e;
      const dist = tr.fromDist + (tr.toDist - tr.fromDist) * e;
      tmpA.set(s.origin[0], s.origin[2], -s.origin[1]); // origin → three
      // Focus body position relative to the (lerping) origin, in three coords.
      tmpB.set(
        ox - s.origin[0],
        oz - s.origin[2],
        -(oy - s.origin[1]),
      );
      tmpC.lerpVectors(tr.fromTarget, tmpB, e);
      tmpD.copy(tr.dir).multiplyScalar(dist);
      cam.position.copy(tmpC).add(tmpD);
      cam.lookAt(tmpC);
      if (ctrl) ctrl.target.copy(tmpC);
      if (t >= 1) {
        s.transition = null;
        if (ctrl) {
          ctrl.enabled = true;
          ctrl.update();
        }
      }
    } else {
      // Idle: the focus body is pinned at the origin of the relative frame,
      // so no camera correction is needed as time advances.
      s.origin[0] = ox;
      s.origin[1] = oy;
      s.origin[2] = oz;
    }

    const gx = s.origin[0];
    const gy = s.origin[1];
    const gz = s.origin[2];
    let ri = 0;
    const push = (id: string, x: number, y: number, z: number) => {
      const slot = sceneHandles.rendered[ri];
      if (slot) {
        slot.id = id;
        slot.pos.set(x, y, z);
      }
      ri++;
    };

    // 3) Sun (fixed at heliocentric origin) + camera-following starfield.
    if (starGroupRef.current) starGroupRef.current.position.copy(cam.position);
    tmpA.set(-gx, -gz, gy);
    if (sunGroupRef.current) sunGroupRef.current.position.copy(tmpA);
    const sunRUnits = Math.min(st.radiusScale, 40) * SUN_RADIUS_KM;
    const tSec = state.clock.elapsedTime;
    if (sunMeshRef.current) sunMeshRef.current.scale.setScalar(sunRUnits);
    if (glowRef.current) {
      const gs = sunRUnits * 5.5 * (1 + Math.sin(tSec * 1.1) * 0.02);
      glowRef.current.scale.set(gs, gs, 1);
    }
    if (coronaRef.current) {
      const pulse =
        1 + Math.sin(tSec * 0.7) * 0.025 + Math.sin(tSec * 1.9 + 1.3) * 0.012;
      const cs = sunRUnits * 10 * pulse;
      coronaRef.current.scale.set(cs, cs, 1);
    }
    push("sun", tmpA.x, tmpA.y, tmpA.z);

    // Sun label anchor (was never updated → label stuck at the frame origin).
    const sunAnchor = labelAnchorRefs.current["sun"];
    if (sunAnchor) {
      const camDist = cam.position.distanceTo(tmpA);
      sunAnchor.position.set(
        tmpA.x,
        tmpA.y + sunRUnits * 1.3 + camDist * 0.02,
        tmpA.z,
      );
    }

    // 4) Planets: position, spin, label anchors.
    for (const pid of PLANET_ORDER) {
      const p = planetPos[pid];
      tmpA.set(p[0] - gx, p[2] - gz, -(p[1] - gy));
      const g = planetGroups.current[pid];
      if (g) g.position.copy(tmpA);
      const spin = spinMeshes.current[pid];
      if (spin) spin.rotation.z = planetSpinRad(pid, jd);
      push(pid, tmpA.x, tmpA.y, tmpA.z);

      const anchor = labelAnchorRefs.current[pid];
      if (anchor) {
        const camDist = cam.position.distanceTo(tmpA);
        const rU = (BODIES[pid].radiusKm ?? 3000) * st.radiusScale;
        anchor.position.set(
          tmpA.x,
          tmpA.y + rU * 1.3 + camDist * 0.02,
          tmpA.z,
        );
      }
    }

    // 5) Moons of the focused system (single instanced mesh).
    const mesh = moonMeshRef.current;
    if (mesh) {
      const n = Math.min(moonSet.length, MOON_CAPACITY);
      for (let i = 0; i < n; i++) {
        const m = moonSet[i];
        const ms = moonState(m, jd);
        if (!ms) continue;
        const pp = planetPos[m.planetId];
        tmpA.set(
          pp[0] + ms.posRelKm[0] - gx,
          pp[2] + ms.posRelKm[2] - gz,
          -(pp[1] + ms.posRelKm[1] - gy),
        );
        tmpQ.copy(moonQuats[i]);
        tmpQS.setFromAxisAngle(
          Z_AXIS,
          Math.atan2(ms.posRefKm[1], ms.posRefKm[0]),
        );
        tmpQ.multiply(tmpQS);
        const rU = Math.max((m.physical?.radiusKm ?? 1) * st.radiusScale, 0.5);
        tmpM.compose(tmpA, tmpQ, tmpS.setScalar(rU));
        mesh.setMatrixAt(i, tmpM);
        liveData.moonRkm[m.id] = ms.rKm;
        liveData.moonVks[m.id] = ms.speedKmS;
        push(m.id, tmpA.x, tmpA.y, tmpA.z);
      }
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
    }

    // 6) Minimum-size dot markers (one Points cloud).
    const dots = dotsRef.current;
    if (dots) {
      const posAttr = dots.geometry.getAttribute(
        "position",
      ) as THREE.BufferAttribute;
      const colAttr = dots.geometry.getAttribute(
        "color",
      ) as THREE.BufferAttribute;
      for (let i = 0; i < ri; i++) {
        const slot = sceneHandles.rendered[i];
        posAttr.setXYZ(i, slot.pos.x, slot.pos.y, slot.pos.z);
        const c = dotColorMap[slot.id];
        if (c) colAttr.setXYZ(i, c.r, c.g, c.b);
      }
      posAttr.needsUpdate = true;
      colAttr.needsUpdate = true;
      dots.geometry.setDrawRange(0, ri);
    }
    sceneHandles.count = ri;

    // 7) Orbit lines.
    const refreshPaths =
      s.lastPathJD < -1e11 || Math.abs(jd - s.lastPathJD) > PATH_REFRESH_JD;
    if (refreshPaths) s.lastPathJD = jd;
    for (const pid of PLANET_ORDER) {
      const line = planetOrbitLines[pid];
      line.visible = st.showOrbits;
      if (!st.showOrbits) continue;
      if (refreshPaths) {
        s.pathCache[pid] = planetOrbitPathKm(pid, jd, ORBIT_SAMPLES);
      }
      const path = s.pathCache[pid];
      if (!path || path.length === 0) continue;
      const attr = line.geometry.getAttribute(
        "position",
      ) as THREE.BufferAttribute;
      const colAttr = line.geometry.getAttribute(
        "color",
      ) as THREE.BufferAttribute;
      // Path vertices are uniform in eccentric anomaly; fade brightness by
      // how far *behind* the planet each vertex lies (motion is +E).
      const Ep = planetE[pid] ?? 0;
      const active = pid === st.focusId || pid === st.selectedId;
      const boost = active ? 1.7 : 1;
      for (let k = 0; k <= ORBIT_SAMPLES; k++) {
        const p = path[k % path.length];
        attr.setXYZ(k, p[0] - gx, p[2] - gz, -(p[1] - gy));
        const Ek = ((k % ORBIT_SAMPLES) / ORBIT_SAMPLES) * TWO_PI;
        let behind = Ep - Ek;
        if (behind < 0) behind += TWO_PI;
        const b = Math.min(1.7, (0.2 + 0.8 * Math.exp(-behind / 1.2)) * boost);
        colAttr.setXYZ(k, b, b, b);
      }
      attr.needsUpdate = true;
      colAttr.needsUpdate = true;
      const mat = line.material as THREE.LineBasicMaterial;
      mat.color.copy(active ? ACCENT : LINE_BASE);
    }

    // Selected moon's orbit about its parent.
    const selInfo = selectedId ? BODIES[selectedId] : null;
    const selMoon =
      selectedId && selInfo && selInfo.kind === "moon"
        ? moonRecord(selectedId)
        : null;
    const showMoonOrbit = !!(
      st.showOrbits &&
      selMoon &&
      selMoon.orbit &&
      systemId &&
      selMoon.planetId === systemId
    );
    moonOrbitLine.visible = showMoonOrbit;
    if (showMoonOrbit && selMoon) {
      const key = `${selMoon.id}:${Math.floor(jd / 2)}`;
      if (s.moonPathKey !== key) {
        s.moonPathKey = key;
        s.moonPath = moonOrbitPathKm(selMoon, jd, MOON_ORBIT_SAMPLES);
      }
      const path = s.moonPath;
      if (path && path.length > 0) {
        const pp = planetPos[selMoon.planetId];
        const attr = moonOrbitLine.geometry.getAttribute(
          "position",
        ) as THREE.BufferAttribute;
        const colAttr = moonOrbitLine.geometry.getAttribute(
          "color",
        ) as THREE.BufferAttribute;
        const msSel = moonState(selMoon, jd);
        const Ep = msSel ? msSel.E : 0;
        for (let k = 0; k <= MOON_ORBIT_SAMPLES; k++) {
          const p = path[k % path.length];
          attr.setXYZ(
            k,
            pp[0] + p[0] - gx,
            pp[2] + p[2] - gz,
            -(pp[1] + p[1] - gy),
          );
          const Ek = ((k % MOON_ORBIT_SAMPLES) / MOON_ORBIT_SAMPLES) * TWO_PI;
          let behind = Ep - Ek;
          if (behind < 0) behind += TWO_PI;
          const b = 0.3 + 0.7 * Math.exp(-behind / 1.5);
          colAttr.setXYZ(k, b, b, b);
        }
        attr.needsUpdate = true;
        colAttr.needsUpdate = true;
      }
    }

    // 8) Lighting: overview = sun point light; system view = sun-directional
    //    light with shadows (eclipses, ring shadows).
    const inSystem = systemId != null;
    const pl = pointLightRef.current;
    const dl = dirLightRef.current;
    const dtg = dirTargetRef.current;
    if (pl) pl.intensity = inSystem ? 0 : 2.6;
    if (dl && dtg) {
      dl.visible = inSystem;
      dl.intensity = inSystem ? 3.0 : 0;
      dl.castShadow = inSystem && st.shadowsEnabled;
      if (inSystem && systemId) {
        const pp = planetPos[systemId];
        const rx = pp[0] - gx;
        const rz = pp[2] - gz;
        const ry = pp[1] - gy;
        tmpA.set(rx, rz, -ry); // body position in three coords
        tmpB.set(-pp[0], -pp[2], pp[1]).normalize(); // body → Sun, three coords
        let maxA = 0;
        for (const m of MOONS_BY_PLANET[systemId] ?? []) {
          if (
            m.orbit &&
            m.orbit.aKm <= SHADOW_MOON_A_CAP &&
            m.orbit.aKm > maxA
          ) {
            maxA = m.orbit.aKm;
          }
        }
        const rU = (BODIES[systemId].radiusKm ?? 3000) * st.radiusScale;
        const coverage = Math.max(maxA, rU * 2.4) * 1.25;
        dl.position.copy(tmpA).addScaledVector(tmpB, coverage * 3);
        dtg.position.copy(tmpA);
        const sc = dl.shadow.camera;
        sc.left = -coverage;
        sc.right = coverage;
        sc.top = coverage;
        sc.bottom = -coverage;
        sc.near = coverage * 1.5;
        sc.far = coverage * 5;
        sc.updateProjectionMatrix();
        dl.shadow.normalBias = coverage * 0.004;
      }
    }

    // 9) Selected-moon label anchor.
    const mLabel = moonLabelRef.current;
    if (
      mLabel &&
      selInfo &&
      selInfo.kind === "moon" &&
      systemId === selInfo.parentId
    ) {
      for (let i = 0; i < ri; i++) {
        const slot = sceneHandles.rendered[i];
        if (slot.id === selectedId) {
          const camDist = cam.position.distanceTo(slot.pos);
          const off = Math.max(
            (selInfo.radiusKm ?? 1) * st.radiusScale * 1.8,
            camDist * 0.03,
          );
          mLabel.position.set(slot.pos.x, slot.pos.y + off, slot.pos.z);
          break;
        }
      }
    }

    // 10) Project label anchors into the DOM overlay (no drei Html: its
    // per-label React root triggers React 19 unmount-during-render errors).
    const placeLabel = (
      key: string,
      anchor: THREE.Object3D | null | undefined,
    ) => {
      const div = labelDom.current[key];
      if (!div) return;
      if (!anchor) {
        div.style.visibility = "hidden";
        return;
      }
      projTmp.copy(anchor.position).project(camera);
      if (projTmp.z <= -1 || projTmp.z >= 1) {
        div.style.visibility = "hidden";
        return;
      }
      const sx = ((projTmp.x + 1) / 2) * size.width;
      const sy = ((1 - projTmp.y) / 2) * size.height;
      div.style.visibility = "visible";
      div.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(
        1,
      )}px, 0) translate(-50%, -50%)`;
    };
    for (const pid of TREE_ROOTS) {
      placeLabel(pid, labelAnchorRefs.current[pid]);
    }
    placeLabel("__moon__", mLabel);
  });

  // --- JSX -------------------------------------------------------------------
  return (
    <>
      <color attach="background" args={["#06080c"]} />
      <ambientLight intensity={0.05} color="#c8d0e0" />
      <OrbitControls
        ref={controlsRef}
        makeDefault
        enableDamping
        dampingFactor={0.08}
        rotateSpeed={0.55}
        zoomSpeed={0.9}
        panSpeed={0.8}
        minDistance={0.5}
        maxDistance={1.2e10}
      />
      <directionalLight
        ref={dirLightRef}
        color="#fff4e0"
        intensity={0}
        castShadow
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
      />
      <group ref={dirTargetRef} />

      {/* Starfield: two point shells that follow the camera (infinite look). */}
      <group ref={starGroupRef}>
        <primitive object={starLayers.dim} />
        <primitive object={starLayers.bright} />
      </group>

      {/* Sun */}
      <group ref={sunGroupRef}>
        <mesh ref={sunMeshRef} geometry={sphereGeo}>
          <meshBasicMaterial map={sunTex} toneMapped={false} />
        </mesh>
        <sprite ref={coronaRef}>
          <spriteMaterial
            map={coronaTex}
            color="#ffcf96"
            transparent
            opacity={0.4}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
          />
        </sprite>
        <sprite ref={glowRef}>
          <spriteMaterial
            map={glowTex}
            color="#ffe0a8"
            transparent
            opacity={0.5}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
          />
        </sprite>
        <pointLight ref={pointLightRef} color="#fff5e6" intensity={2.6} decay={0} />
      </group>

      {/* Planets */}
      {PLANET_ORDER.map((pid) => {
        const info = BODIES[pid];
        const rU = (info.radiusKm ?? 3000) * radiusScale;
        const atmo = ATMOSPHERES[pid];
        const rings =
          pid === "saturn"
            ? ringAssets.saturn
            : pid === "jupiter"
              ? ringAssets.jupiter
              : null;
        const bandTex =
          pid === "jupiter"
            ? bandTextures.jupiter
            : pid === "saturn"
              ? bandTextures.saturn
              : null;
        const surfaceTex = planetTextures[pid] ?? null;
        return (
          <group
            key={pid}
            ref={(el) => {
              planetGroups.current[pid] = el;
            }}
          >
            <group quaternion={planetQuats[pid]}>
              <mesh
                ref={(el) => {
                  spinMeshes.current[pid] = el;
                }}
                geometry={sphereGeoZ}
                scale={rU}
                castShadow
                receiveShadow
              >
                <meshStandardMaterial
                  color={bandTex || surfaceTex ? "#ffffff" : info.color}
                  map={bandTex ?? surfaceTex ?? undefined}
                  roughness={0.93}
                  metalness={0}
                />
              </mesh>
              {atmo && (
                <mesh
                  geometry={sphereGeo}
                  scale={rU * atmo.scale}
                  material={atmoMats[pid]}
                  renderOrder={2}
                />
              )}
              {rings && (
                <mesh
                  geometry={rings.geo}
                  scale={[radiusScale, radiusScale, 1]}
                  castShadow
                  receiveShadow
                  renderOrder={1}
                >
                  <primitive object={rings.mat} attach="material" />
                </mesh>
              )}
              <mesh
                geometry={rodGeo}
                scale={[
                  Math.max(rU * 0.012, 0.4),
                  Math.max(rU * 0.012, 0.4),
                  rU * 2.7,
                ]}
                material={rodMat}
              />
            </group>
          </group>
        );
      })}

      {/* Moons of the focused system */}
      <instancedMesh
        ref={moonMeshRef}
        args={[moonGeo, moonMat, MOON_CAPACITY]}
        castShadow
        receiveShadow
        frustumCulled={false}
      />

      {/* Minimum-size markers */}
      <points ref={dotsRef} geometry={dotGeo} frustumCulled={false}>
        <pointsMaterial
          size={6}
          sizeAttenuation={false}
          map={dotTex}
          vertexColors
          transparent
          opacity={0.95}
          depthWrite={false}
        />
      </points>

      {/* Orbit lines */}
      {PLANET_ORDER.map((pid) => (
        <primitive key={pid} object={planetOrbitLines[pid]} />
      ))}
      <primitive object={moonOrbitLine} />

      {/* Label anchors: positions only; the text lives in the DOM overlay
          (see SolarSystemView) and is placed from the frame loop above. */}
      {TREE_ROOTS.map((id) => (
        <group
          key={id}
          ref={(el) => {
            labelAnchorRefs.current[id] = el;
          }}
        />
      ))}
      <group ref={moonLabelRef} />
    </>
  );
}

// ---------------------------------------------------------------------------
// Canvas wrapper + picking
// ---------------------------------------------------------------------------

export default function SolarSystemView() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const downRef = useRef<{ x: number; y: number } | null>(null);
  const labelDom = useRef<Record<string, HTMLDivElement | null>>({});

  const showLabels = useStore((s) => s.showLabels);
  const selectedId = useStore((s) => s.selectedId);
  const focusId = useStore((s) => s.focusId);

  // Mirror of the scene's focus-system rule, so the overlay knows whether a
  // selected moon belongs to the focused system and should be labeled.
  const focusInfo = BODIES[focusId];
  const systemId =
    focusInfo && (focusInfo.kind === "planet" || focusInfo.kind === "dwarf")
      ? focusId
      : focusInfo && focusInfo.kind === "moon"
        ? focusInfo.parentId
        : null;
  const selInfo = selectedId ? BODIES[selectedId] : null;
  const moonLabelName =
    selInfo && selInfo.kind === "moon" && systemId === selInfo.parentId
      ? selInfo.name
      : null;

  const pickBody = (clientX: number, clientY: number): string | null => {
    const el = wrapRef.current;
    const cam = sceneHandles.camera;
    if (!el || !cam) return null;
    const rect = el.getBoundingClientRect();
    let best: string | null = null;
    let bestD = 24;
    for (let i = 0; i < sceneHandles.count; i++) {
      const slot = sceneHandles.rendered[i];
      projTmp.copy(slot.pos).project(cam);
      if (projTmp.z > 1 || projTmp.z < -1) continue;
      const sx = rect.left + ((projTmp.x + 1) / 2) * rect.width;
      const sy = rect.top + ((1 - projTmp.y) / 2) * rect.height;
      const d = Math.hypot(sx - clientX, sy - clientY);
      if (d < bestD) {
        bestD = d;
        best = slot.id;
      }
    }
    return best;
  };

  return (
    <div
      ref={wrapRef}
      className="scene-wrap"
      onPointerDown={(e) => {
        downRef.current = { x: e.clientX, y: e.clientY };
      }}
      onPointerUp={(e) => {
        const down = downRef.current;
        downRef.current = null;
        if (!down) return;
        if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) return;
        const id = pickBody(e.clientX, e.clientY);
        if (id) useStore.getState().select(id);
      }}
      onDoubleClick={(e) => {
        const id = pickBody(e.clientX, e.clientY);
        if (id) useStore.getState().selectAndFocus(id);
      }}
    >
      <Canvas
        shadows
        dpr={[1, 2]}
        gl={{
          antialias: true,
          logarithmicDepthBuffer: true,
          powerPreference: "high-performance",
        }}
        camera={{
          fov: 45,
          near: 1,
          far: 2e10,
          position: [2.1e9, 1.45e9, 1.9e9],
        }}
      >
        <SceneContents labelDom={labelDom} />
      </Canvas>
      <div className="scene-vignette" aria-hidden="true" />
      <div className="label-layer" aria-hidden="true">
        {showLabels &&
          TREE_ROOTS.map((id) => (
            <div
              key={id}
              ref={(el) => {
                labelDom.current[id] = el;
              }}
              className="body-label"
              style={{ visibility: "hidden" }}
            >
              {BODIES[id].name}
            </div>
          ))}
        {showLabels && moonLabelName && (
          <div
            ref={(el) => {
              labelDom.current["__moon__"] = el;
            }}
            className="body-label body-label-moon"
            style={{ visibility: "hidden" }}
          >
            {moonLabelName}
          </div>
        )}
      </div>
    </div>
  );
}