/**
 * Ephemeris engine — visualization-grade orbital mechanics.
 *
 * Method (documented in the UI "Method & sources" panel):
 *
 *  Planets (Mercury..Neptune): JPL "Approximate Positions of the Planets"
 *  (Standish/Williams, Table 1 — valid 1800 AD .. 2050 AD). Keplerian
 *  elements with linear rates per Julian century, T = (JD − 2451545)/36525.
 *  The Earth entry is the Earth–Moon barycenter ("EM Bary").
 *
 *  Pluto: J2000 osculating elements from the NASA Pluto fact sheet,
 *  propagated with uniform mean motion n = 360°/90560 d.
 *
 *  Moons: JPL "Planetary Satellite Mean Elements". Two-body propagation:
 *  a, e, i held at epoch values; mean anomaly advances at 360°/P; the
 *  argument of periapsis and the node advance linearly at 360°/P-apsis
 *  and 360°/P-node (JPL publishes those precession periods as magnitudes;
 *  signs follow the standard sense — prograde orbits: node regresses and
 *  periapsis advances relative to the node; retrograde: reversed. This
 *  reproduces the Moon's observed 40.67°/yr perigee advance and 18.6 yr
 *  nodal regression).
 *
 *  JPL states these mean elements "are not intended for ephemeris
 *  computation": positions here are suitable for visualization, not for
 *  navigation.
 *
 *  Coordinate frames: all positions are returned in J2000 ecliptic
 *  coordinates (km), x̂ toward the vernal equinox, ẑ toward ecliptic north.
 *  Satellite reference planes (ecliptic / Laplace / equatorial) are built
 *  with ẑ along the frame pole and x̂ along the node line of that plane on
 *  the ICRF equator, pointing to the vernal-equinox side — the convention
 *  stated by JPL for their node column. For equatorial frames the pole is
 *  the planet's spin-angular-momentum pole: the IAU fact-sheet pole,
 *  flipped for retrograde rotators (Venus-class cases: Uranus, Pluto),
 *  which makes regular satellites prograde (i < 90°) in their own frames
 *  and reproduces Triton's retrograde i = 157.3°.
 *
 *  three.js mapping: scene y-up → eclToThree([x,y,z]) = [x, z, −y].
 */
import {
  AU_KM,
  JD_J2000,
  OBLIQUITY_DEG,
  catalog,
  planetRecord,
  type MoonRecord,
  type Vec3,
} from "./catalog";

const DEG = Math.PI / 180;
const DAYS_PER_JULIAN_CENTURY = 36525;
const DAYS_PER_JULIAN_YEAR = 365.25;
const TWO_PI = Math.PI * 2;

// ICRF north pole expressed in J2000 ecliptic coordinates.
const EPS = OBLIQUITY_DEG * DEG;
const EQUATOR_POLE_ECL: Vec3 = [0, -Math.sin(EPS), Math.cos(EPS)];

// ---------------------------------------------------------------------------
// small vector helpers (ecliptic J2000, km unless stated)
// ---------------------------------------------------------------------------

export function vSub(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
export function vAdd(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}
export function vScale(a: Vec3, s: number): Vec3 {
  return [a[0] * s, a[1] * s, a[2] * s];
}
export function vDot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
export function vCross(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}
export function vNorm(a: Vec3): number {
  return Math.hypot(a[0], a[1], a[2]);
}
export function vNormalize(a: Vec3): Vec3 {
  const n = vNorm(a);
  return n > 0 ? [a[0] / n, a[1] / n, a[2] / n] : [0, 0, 0];
}

/** Ecliptic (x, y, z) → three.js scene (x, y-up, z). */
export function eclToThree(v: Vec3): Vec3 {
  return [v[0], v[2], -v[1]];
}

export function normDeg(deg: number): number {
  const d = deg % 360;
  return d < 0 ? d + 360 : d;
}

/** Wrap radians into [0, 2π). */
export function normRad(rad: number): number {
  const t = rad % TWO_PI;
  return t < 0 ? t + TWO_PI : t;
}

// ---------------------------------------------------------------------------
// Kepler solver
// ---------------------------------------------------------------------------

/**
 * Solve Kepler's equation M = E − e·sin E for the eccentric anomaly E.
 * Newton–Raphson from the JPL starting value E₀ = M + e·sin M; converges
 * to < 1e-13 rad in a handful of iterations for e ≤ 0.25.
 */
export function solveKepler(M: number, e: number): number {
  let E = M + e * Math.sin(M);
  for (let k = 0; k < 30; k++) {
    const f = E - e * Math.sin(E) - M;
    const fp = 1 - e * Math.cos(E);
    const dE = f / fp;
    E -= dE;
    if (Math.abs(dE) < 1e-13) break;
  }
  return E;
}

/**
 * Point on a Keplerian orbit, in the orbit's reference-plane frame
 * (z = frame normal), for eccentric anomaly E (rad).
 * a: semi-major axis (km); i, O (node), w (arg peri) in rad.
 */
export function orbitPointFromE(
  aKm: number,
  e: number,
  iRad: number,
  Orad: number,
  wRad: number,
  E: number,
): Vec3 {
  const xp = aKm * (Math.cos(E) - e);
  const yp = aKm * Math.sqrt(1 - e * e) * Math.sin(E);
  const cw = Math.cos(wRad);
  const sw = Math.sin(wRad);
  const cO = Math.cos(Orad);
  const sO = Math.sin(Orad);
  const ci = Math.cos(iRad);
  const si = Math.sin(iRad);
  const x = (cO * cw - sO * sw * ci) * xp + (-cO * sw - sO * cw * ci) * yp;
  const y = (sO * cw + cO * sw * ci) * xp + (-sO * sw + cO * cw * ci) * yp;
  const z = sw * si * xp + cw * si * yp;
  return [x, y, z];
}

// ---------------------------------------------------------------------------
// time
// ---------------------------------------------------------------------------

export function jdFromDate(d: Date): number {
  return d.getTime() / 86_400_000 + 2440587.5;
}

export function dateFromJD(jd: number): Date {
  return new Date((jd - 2440587.5) * 86_400_000);
}

/** Validity window of JPL Table 1: 1800-01-01 .. 2050-01-01 (UTC). */
export const TABLE1_VALID = {
  minJD: jdFromDate(new Date(Date.UTC(1800, 0, 1))),
  maxJD: jdFromDate(new Date(Date.UTC(2050, 0, 1))),
};

export function table1Status(jd: number): "ok" | "before" | "after" {
  if (jd < TABLE1_VALID.minJD) return "before";
  if (jd > TABLE1_VALID.maxJD) return "after";
  return "ok";
}

// ---------------------------------------------------------------------------
// planets
// ---------------------------------------------------------------------------

export interface PlanetState {
  /** Heliocentric position, J2000 ecliptic, km. */
  posKm: Vec3;
  /** Distance from the Sun, km. */
  rKm: number;
  /** Current semi-major axis, km. */
  aKm: number;
  /** Orbital speed (vis-viva), km/s. */
  speedKmS: number;
  /** Current eccentric anomaly, rad (0..2π) — matches the orbit-path sampling. */
  E: number;
}

const GM_SUN = catalog.constants.planetGM.sun.gmKm3S2; // km^3/s^2

/** Current Table 1 elements for a planet (rates per Julian century). */
export function planetElementsAt(
  planetId: string,
  jd: number,
): { aAu: number; e: number; iDeg: number; LDeg: number; periDeg: number; nodeDeg: number; periodDays: number } | null {
  if (planetId === "pluto") {
    const pe = catalog.plutoElements;
    const n = 360 / pe.siderealOrbitDays;
    return {
      aAu: pe.aAu,
      e: pe.e,
      iDeg: pe.iDeg,
      LDeg: normDeg(pe.LDeg + n * (jd - JD_J2000)),
      periDeg: pe.periDeg,
      nodeDeg: pe.nodeDeg,
      periodDays: pe.siderealOrbitDays,
    };
  }
  const el = catalog.planetElements.table1_1800_2050[planetId];
  if (!el) return null;
  const T = (jd - JD_J2000) / DAYS_PER_JULIAN_CENTURY;
  return {
    aAu: el.a + el.aRate * T,
    e: el.e + el.eRate * T,
    iDeg: el.i + el.iRate * T,
    LDeg: el.L + el.LRate * T,
    periDeg: el.peri + el.periRate * T,
    nodeDeg: el.node + el.nodeRate * T,
    periodDays: el.LRate !== 0 ? (360 / el.LRate) * DAYS_PER_JULIAN_CENTURY : 0,
  };
}

export function planetState(planetId: string, jd: number): PlanetState | null {
  if (planetId === "pluto") {
    const pe = catalog.plutoElements;
    const n = 360 / pe.siderealOrbitDays;
    const L = pe.LDeg + n * (jd - JD_J2000);
    const M = (L - pe.periDeg) * DEG;
    const aKm = pe.aAu * AU_KM;
    const E = solveKepler(M, pe.e);
    const posKm = orbitPointFromE(
      aKm,
      pe.e,
      pe.iDeg * DEG,
      pe.nodeDeg * DEG,
      (pe.periDeg - pe.nodeDeg) * DEG,
      E,
    );
    const rKm = vNorm(posKm);
    return {
      posKm,
      rKm,
      aKm,
      speedKmS: Math.sqrt(GM_SUN * (2 / rKm - 1 / aKm)),
      E: normRad(E),
    };
  }
  const el = catalog.planetElements.table1_1800_2050[planetId];
  if (!el) return null;
  const T = (jd - JD_J2000) / DAYS_PER_JULIAN_CENTURY;
  const aKm = (el.a + el.aRate * T) * AU_KM;
  const e = el.e + el.eRate * T;
  const i = (el.i + el.iRate * T) * DEG;
  const L = el.L + el.LRate * T;
  const peri = el.peri + el.periRate * T;
  const node = el.node + el.nodeRate * T;
  const M = (L - peri) * DEG;
  const E = solveKepler(M, e);
  const posKm = orbitPointFromE(aKm, e, i, node * DEG, (peri - node) * DEG, E);
  const rKm = vNorm(posKm);
  return {
    posKm,
    rKm,
    aKm,
    speedKmS: Math.sqrt(GM_SUN * (2 / rKm - 1 / aKm)),
    E: normRad(E),
  };
}

/** Heliocentric position helper (Sun = origin). */
export function planetPositionKm(planetId: string, jd: number): Vec3 | null {
  return planetState(planetId, jd)?.posKm ?? null;
}

/**
 * Sampled planet orbit path (osculating ellipse at time jd), heliocentric
 * ecliptic km. Sampled uniformly in eccentric anomaly — exact ellipse.
 */
export function planetOrbitPathKm(planetId: string, jd: number, samples = 360): Vec3[] {
  const el = planetElementsAt(planetId, jd);
  if (!el) return [];
  const aKm = el.aAu * AU_KM;
  const i = el.iDeg * DEG;
  const O = el.nodeDeg * DEG;
  const w = (el.periDeg - el.nodeDeg) * DEG;
  const pts: Vec3[] = [];
  for (let k = 0; k <= samples; k++) {
    pts.push(orbitPointFromE(aKm, el.e, i, O, w, (k / samples) * TWO_PI));
  }
  return pts;
}

/** Planet spin angle about its rendered (IAU) pole, rad. Negative periods
 *  (Venus, Uranus, Pluto) come out naturally as retrograde. Phase zero is
 *  arbitrary (J2000 prime meridian) — documented in the UI. */
export function planetSpinRad(planetId: string, jd: number): number {
  const hrs = planetRecord(planetId)?.factValues.siderealRotationHours;
  if (!hrs) return 0;
  return (TWO_PI * (jd - JD_J2000) * 24) / hrs;
}

// ---------------------------------------------------------------------------
// satellite frames
// ---------------------------------------------------------------------------

export interface FrameBasis {
  x: Vec3;
  y: Vec3;
  z: Vec3;
}

/** ICRF (right ascension, declination) unit vector → J2000 ecliptic. */
export function icrfToEcliptic(raDeg: number, decDeg: number): Vec3 {
  const ra = raDeg * DEG;
  const dec = decDeg * DEG;
  const xEq = Math.cos(dec) * Math.cos(ra);
  const yEq = Math.cos(dec) * Math.sin(ra);
  const zEq = Math.sin(dec);
  return [
    xEq,
    Math.cos(EPS) * yEq + Math.sin(EPS) * zEq,
    -Math.sin(EPS) * yEq + Math.cos(EPS) * zEq,
  ];
}

/**
 * Build an orthonormal frame from a reference-plane pole (ecliptic coords):
 * ẑ = pole; x̂ = node line of the plane on the ICRF equator, vernal-equinox
 * side (JPL's stated convention for their node column); ŷ = ẑ × x̂.
 */
export function frameBasisFromPole(poleEcl: Vec3): FrameBasis {
  const z = vNormalize(poleEcl);
  let x = vCross(z, EQUATOR_POLE_ECL);
  if (vNorm(x) < 1e-9) {
    // Pole parallel to the ICRF pole: project the vernal-equinox direction.
    x = [1, 0, 0];
    const d = vDot(x, z);
    x = vNormalize(vSub(x, vScale(z, d)));
  } else {
    x = vNormalize(x);
  }
  if (x[0] < 0) x = [-x[0], -x[1], -x[2]];
  const y = vCross(z, x);
  return { x, y, z };
}

/**
 * Spin-angular-momentum pole of a planet (ecliptic coords): the IAU
 * fact-sheet pole, flipped when the planet's sidereal rotation is
 * retrograde. Regular satellites are prograde about this pole.
 */
export function planetSpinPoleEcliptic(planetId: string): Vec3 | null {
  const p = planetRecord(planetId);
  const pole = p?.pole.frame;
  if (!pole) return null;
  const v = icrfToEcliptic(pole.ra, pole.dec);
  const rotHrs = p.factValues.siderealRotationHours;
  if (rotHrs != null && rotHrs < 0) return [-v[0], -v[1], -v[2]];
  return v;
}

/** Reference-plane basis for a moon's published frame. */
export function moonFrameBasis(moon: MoonRecord): FrameBasis {
  const o = moon.orbit;
  if (!o) return frameBasisFromPole([0, 0, 1]);
  if (o.frame === "ecliptic") return frameBasisFromPole([0, 0, 1]);
  if (o.frame === "Laplace" && o.framePoleRA != null && o.framePoleDec != null) {
    return frameBasisFromPole(icrfToEcliptic(o.framePoleRA, o.framePoleDec));
  }
  // equatorial (and any fallback): planet spin pole
  const spinPole = planetSpinPoleEcliptic(moon.planetId);
  if (spinPole) return frameBasisFromPole(spinPole);
  return frameBasisFromPole([0, 0, 1]);
}

function basisToEcliptic(p: Vec3, b: FrameBasis): Vec3 {
  return [
    p[0] * b.x[0] + p[1] * b.y[0] + p[2] * b.z[0],
    p[0] * b.x[1] + p[1] * b.y[1] + p[2] * b.z[1],
    p[0] * b.x[2] + p[1] * b.y[2] + p[2] * b.z[2],
  ];
}

// ---------------------------------------------------------------------------
// moons
// ---------------------------------------------------------------------------

export interface MoonElements {
  aKm: number;
  e: number;
  incDeg: number;
  argPeriDeg: number;
  nodeDeg: number;
  meanAnomDeg: number;
  periodDays: number;
  epochJD: number;
}

/** Osculating elements at time jd, including linear apsidal/nodal
 *  precession from JPL's P-apsis / P-node columns.
 *
 *  Propagation convention (verified against the four lunar months): the
 *  tabulated period P is the period of the moon's MEAN LONGITUDE relative
 *  to the fixed stars (sidereal period). The tabulated mean anomaly M is
 *  measured from the periapsis, which itself precesses, so
 *  M(t) = M₀ + (360°/P − ϖ̇)·Δt with ϖ̇ = ω̇ + Ω̇ the periapsis-longitude
 *  rate. For the Moon this yields the sidereal (27.3217 d), synodic
 *  (29.5306 d), anomalistic (27.5545 d) and draconic (27.2122 d) months
 *  simultaneously; propagating M at 360°/P instead would make the synodic
 *  month 1.2% short. */
export function moonElementsAt(moon: MoonRecord, jd: number): MoonElements | null {
  const o = moon.orbit;
  if (!o || o.aKm == null || !(o.periodDays > 0)) return null;
  const dtDays = jd - o.epochJD;
  const retro = o.incDeg >= 90;
  // Precession rates, deg/day. Signs: prograde orbits (i < 90°) have a
  // regressing node and a periapsis that advances relative to the node;
  // retrograde orbits reverse both senses.
  const nodeRate =
    o.nodeYears != null && o.nodeYears > 0
      ? (retro ? 1 : -1) * (360 / (o.nodeYears * DAYS_PER_JULIAN_YEAR))
      : 0;
  const apsRate =
    o.apsisYears != null && o.apsisYears > 0
      ? (retro ? -1 : 1) * (360 / (o.apsisYears * DAYS_PER_JULIAN_YEAR))
      : 0;
  const varpiRate = apsRate + nodeRate; // d(longitude of periapsis)/dt
  const nodeDeg = o.nodeDeg + nodeRate * dtDays;
  const argPeriDeg = o.argPeriDeg + apsRate * dtDays;
  const meanAnomDeg = o.meanAnomDeg + (360 / o.periodDays - varpiRate) * dtDays;
  return {
    aKm: o.aKm,
    e: o.e,
    incDeg: o.incDeg,
    argPeriDeg: normDeg(argPeriDeg),
    nodeDeg: normDeg(nodeDeg),
    meanAnomDeg: normDeg(meanAnomDeg),
    periodDays: o.periodDays,
    epochJD: o.epochJD,
  };
}

export interface MoonState {
  /** Planetocentric position, J2000 ecliptic, km. */
  posRelKm: Vec3;
  /** Position in the orbit's reference-plane frame (z = normal), km. */
  posRefKm: Vec3;
  /** Distance from the planet, km. */
  rKm: number;
  /** True anomaly, rad. */
  trueAnomRad: number;
  /** Current eccentric anomaly, rad (0..2π) — matches the orbit-path sampling. */
  E: number;
  /** Orbital speed about the planet (vis-viva), km/s. */
  speedKmS: number;
  elements: MoonElements;
  basis: FrameBasis;
}

export function moonState(moon: MoonRecord, jd: number): MoonState | null {
  const el = moonElementsAt(moon, jd);
  if (!el) return null;
  const basis = moonFrameBasis(moon);
  const i = el.incDeg * DEG;
  const O = el.nodeDeg * DEG;
  // Catalog argPeriDeg is already the argument of periapsis measured from
  // the node (JPL Table 2 convention), so it feeds orbitPointFromE directly.
  const w = el.argPeriDeg * DEG;
  const M = el.meanAnomDeg * DEG;
  const E = solveKepler(M, el.e);
  const posRefKm = orbitPointFromE(el.aKm, el.e, i, O, w, E);
  const rKm = vNorm(posRefKm);
  const gm = catalog.constants.planetGM[moon.planetId]?.gmKm3S2;
  const speedKmS = gm ? Math.sqrt(gm * Math.max(0, 2 / rKm - 1 / el.aKm)) : 0;
  // true anomaly from E
  const nu = Math.atan2(
    Math.sqrt(1 - el.e * el.e) * Math.sin(E),
    Math.cos(E) - el.e,
  );
  return {
    posRelKm: basisToEcliptic(posRefKm, basis),
    posRefKm,
    rKm,
    trueAnomRad: normDeg(nu / DEG) * DEG,
    E: normRad(E),
    speedKmS,
    elements: el,
    basis,
  };
}

/** Moon position relative to its planet, ecliptic km (convenience). */
export function moonPositionRelKm(moon: MoonRecord, jd: number): Vec3 | null {
  return moonState(moon, jd)?.posRelKm ?? null;
}

/**
 * Sampled moon orbit path (osculating ellipse at time jd) in ecliptic km,
 * planetocentric. Sampled uniformly in eccentric anomaly.
 */
export function moonOrbitPathKm(moon: MoonRecord, jd: number, samples = 180): Vec3[] {
  const el = moonElementsAt(moon, jd);
  if (!el) return [];
  const basis = moonFrameBasis(moon);
  const i = el.incDeg * DEG;
  const O = el.nodeDeg * DEG;
  // Catalog argPeriDeg is already the argument of periapsis measured from
  // the node (JPL Table 2 convention), so it feeds orbitPointFromE directly.
  const w = el.argPeriDeg * DEG;
  const pts: Vec3[] = [];
  for (let k = 0; k <= samples; k++) {
    const p = orbitPointFromE(el.aKm, el.e, i, O, w, (k / samples) * TWO_PI);
    pts.push(basisToEcliptic(p, basis));
  }
  return pts;
}

/** Absolute moon position (heliocentric-ish: planet position + offset), km. */
export function moonPositionAbsKm(moon: MoonRecord, jd: number): Vec3 | null {
  const planetPos = planetPositionKm(moon.planetId, jd);
  const rel = moonPositionRelKm(moon, jd);
  if (!planetPos || !rel) return null;
  return vAdd(planetPos, rel);
}

// ---------------------------------------------------------------------------
// formatting
// ---------------------------------------------------------------------------

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026 Dec 06 03:16 UTC" style, instrument-like. */
export function formatJDUTC(jd: number): string {
  const d = dateFromJD(jd);
  const y = d.getUTCFullYear();
  const mo = MONTHS[d.getUTCMonth()];
  const da = String(d.getUTCDate()).padStart(2, "0");
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${y} ${mo} ${da} ${hh}:${mm} UTC`;
}

export function formatJD(jd: number): string {
  return jd.toFixed(5);
}