/**
 * Runtime verification of the ephemeris engine against known astronomical
 * values. Run: npx tsx scripts/test-ephemeris.ts
 */
import {
  planetState,
  planetElementsAt,
  planetOrbitPathKm,
  planetSpinRad,
  moonState,
  moonElementsAt,
  moonOrbitPathKm,
  moonPositionAbsKm,
  moonFrameBasis,
  icrfToEcliptic,
  solveKepler,
  orbitPointFromE,
  vNorm,
  vSub,
  vDot,
  table1Status,
  TABLE1_VALID,
  jdFromDate,
  formatJDUTC,
  normDeg,
} from "../src/lib/ephemeris";
import { catalog, moonsOf, moonRecord, planetRecord } from "../src/lib/catalog";

let pass = 0;
let fail = 0;
function check(name: string, cond: boolean, detail = "") {
  if (cond) {
    pass++;
    console.log(`  ok   ${name}${detail ? "  [" + detail + "]" : ""}`);
  } else {
    fail++;
    console.error(`  FAIL ${name}${detail ? "  [" + detail + "]" : ""}`);
  }
}
function approx(name: string, got: number, want: number, tol: number) {
  check(name, Math.abs(got - want) <= tol, `got ${got.toFixed(4)} want ${want} ±${tol}`);
}

const J2000 = 2451545.0;
const AU = 149597870.7;

console.log("== Kepler solver ==");
for (const e of [0, 0.0167, 0.0934, 0.206, 0.2488]) {
  let worst = 0;
  for (let k = 0; k < 20; k++) {
    const M = (k / 20) * 2 * Math.PI - Math.PI;
    const E = solveKepler(M, e);
    worst = Math.max(worst, Math.abs(E - e * Math.sin(E) - M));
  }
  check(`residual e=${e}`, worst < 1e-12, `worst ${worst.toExponential(2)}`);
}

console.log("== Earth (EM Bary, Table 1) ==");
{
  const st = planetState("earth", J2000)!;
  approx("r at J2000 (AU)", st.rKm / AU, 0.9833, 0.0004);
  approx("speed at J2000 (km/s)", st.speedKmS, 30.28, 0.06);
  const el = planetElementsAt("earth", J2000)!;
  approx("sidereal period (d)", el.periodDays, 365.2563, 0.001);
  approx("M at J2000 (deg)", normDeg(el.LDeg - el.periDeg), 357.527, 0.002);
  // one-year continuity
  const p1 = planetState("earth", J2000)!.posKm;
  const p2 = planetState("earth", J2000 + 365.25636)!.posKm;
  check("1-yr continuity < 0.002 AU", vNorm(vSub(p1, p2)) / AU < 0.002);
  // mean speed over the year ~29.78
  const p3 = planetState("earth", J2000 + 182.628)!.posKm; // ~July, near aphelion
  const vAph = planetState("earth", J2000 + 182.628)!.speedKmS;
  check("aphelion speed < 29.4 km/s", vAph < 29.4, `${vAph.toFixed(3)}`);
  check("aphelion r > 1.016 AU", vNorm(p3) / AU > 1.016);
  void p1;
}

console.log("== other planets at J2000 ==");
{
  const ranges: Record<string, [number, number]> = {
    mercury: [0.307, 0.467],
    venus: [0.718, 0.728],
    mars: [1.381, 1.666],
    jupiter: [4.951, 5.457],
    saturn: [9.04, 10.12],
    uranus: [18.28, 20.1],
    neptune: [29.8, 30.4],
  };
  for (const [id, [lo, hi]] of Object.entries(ranges)) {
    const st = planetState(id, J2000)!;
    const r = st.rKm / AU;
    check(`${id} r in [${lo}, ${hi}] AU`, r >= lo && r <= hi, `${r.toFixed(4)}`);
  }
  const pl = planetState("pluto", J2000)!;
  check("pluto r in [29.7, 49.3] AU", pl.rKm / AU >= 29.7 && pl.rKm / AU <= 49.3, `${(pl.rKm / AU).toFixed(3)}`);
  console.log(`       (pluto r at J2000 = ${(pl.rKm / AU).toFixed(3)} AU)`);
}

console.log("== Moon ==");
{
  const moon = moonRecord("earth-moon")!;
  check("moon found", !!moon);
  // distance range over 50 random dates
  let minR = Infinity, maxR = -Infinity, sumR = 0;
  let maxBeta = 0;
  let seed = 42;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let k = 0; k < 400; k++) {
    const jd = J2000 + rnd() * 365.25 * 3;
    const st = moonState(moon, jd)!;
    minR = Math.min(minR, st.rKm);
    maxR = Math.max(maxR, st.rKm);
    sumR += st.rKm;
    const beta = Math.asin(st.posRelKm[2] / st.rKm) * (180 / Math.PI);
    maxBeta = Math.max(maxBeta, Math.abs(beta));
  }
  check("moon r within [356000, 407500] km", minR >= 356000 && maxR <= 407500, `${minR.toFixed(0)}..${maxR.toFixed(0)}`);
  approx("mean r = a(1+e²/2) ≈ 384978 km", sumR / 400, 384978, 1500);
  check("max |ecliptic latitude| ≤ 5.35°", maxBeta <= 5.35, `${maxBeta.toFixed(3)}°`);
  check("max |ecliptic latitude| ≥ 4.9° (orbit inclined)", maxBeta >= 4.9, `${maxBeta.toFixed(3)}°`);
  // prograde direction: angle increases ~+13.2 deg/day
  let angSum = 0;
  let prevA = Math.atan2(moonState(moon, J2000)!.posRelKm[1], moonState(moon, J2000)!.posRelKm[0]);
  for (let k = 1; k <= 273; k++) {
    const a = Math.atan2(moonState(moon, J2000 + k * 0.1)!.posRelKm[1], moonState(moon, J2000 + k * 0.1)!.posRelKm[0]);
    let d = a - prevA;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    angSum += d;
    prevA = a;
  }
  const degPerDay = (angSum * 180 / Math.PI) / 27.3;
  check("moon prograde ~13 deg/day", degPerDay > 12.5 && degPerDay < 13.9, `${degPerDay.toFixed(3)}`);
  // Mean longitude L = M + argPeri + node must advance at exactly 360/P
  // (sidereal rate) — this is the propagation convention fix.
  {
    let lSum = 0;
    let prevL = normDeg(moonElementsAt(moon, J2000)!.meanAnomDeg + moonElementsAt(moon, J2000)!.argPeriDeg + moonElementsAt(moon, J2000)!.nodeDeg);
    for (let k = 1; k <= 100; k++) {
      const e = moonElementsAt(moon, J2000 + k * 10)!;
      const l = normDeg(e.meanAnomDeg + e.argPeriDeg + e.nodeDeg);
      let d = l - prevL;
      if (d > 180) d -= 360;
      if (d < -180) d += 360;
      lSum += d;
      prevL = l;
    }
    approx("mean longitude 13.17627 deg/day", lSum / 1000, 13.17627, 0.0005);
    // Independent check: published lunar mean longitude at J2000 = 218.316 deg
    const eJ = moonElementsAt(moon, J2000)!;
    approx("L(J2000) vs published 218.316", normDeg(eJ.meanAnomDeg + eJ.argPeriDeg + eJ.nodeDeg - 218.316), 0, 0.35);
  }
  // anomalistic month: M advances at 360/P - varpi_rate = 13.0646 deg/day
  {
    const m0 = moonElementsAt(moon, J2000)!;
    const m10 = moonElementsAt(moon, J2000 + 10)!;
    const dM = normDeg(m10.meanAnomDeg - m0.meanAnomDeg);
    approx("mean anomaly 13.0646 deg/day (anomalistic month)", dM / 10, 13.0646, 0.005);
  }
  // Synodic validation anchored on a real event: the total solar eclipse of
  // 1999 Aug 11 (a new-moon day). That date is 242 d BEFORE J2000, where a
  // wrong mean-anomaly propagation convention shifts the new moon by >2 d.
  {
    const jdEcl = jdFromDate(new Date(Date.UTC(1999, 7, 11, 12, 0)));
    const elong = (jd: number) => {
      const ms = moonState(moon, jd)!;
      const lamMoon = Math.atan2(ms.posRelKm[1], ms.posRelKm[0]) * (180 / Math.PI);
      const lamSun = normDeg(planetElementsAt("earth", jd)!.LDeg + 180);
      return normDeg(lamMoon - lamSun);
    };
    let best = Infinity;
    let bestJd = jdEcl;
    for (let jd = jdEcl - 3; jd <= jdEcl + 3; jd += 0.02) {
      const el = elong(jd);
      const d = Math.min(el, 360 - el); // distance of elongation to 0 (new moon)
      if (d < best) { best = d; bestJd = jd; }
    }
    check("new moon within 0.8 d of 1999 Aug 11 eclipse", Math.abs(bestJd - jdEcl) < 0.8,
      `Δ=${(bestJd - jdEcl).toFixed(2)} d`);
  }
  // node regression: 125.08 - 19.3548*100 mod 360 = 349.60
  const e0 = moonElementsAt(moon, J2000)!;
  const e100 = moonElementsAt(moon, J2000 + 100 * 365.25)!;
  approx("node after 100 yr = 349.60 deg", e100.nodeDeg, 349.6, 0.15);
  // periapsis longitude advance ≈ 40.67 deg/yr (observed lunar perigee)
  const varpi0 = normDeg(e0.nodeDeg + e0.argPeriDeg);
  const varpi100 = normDeg(e100.nodeDeg + e100.argPeriDeg);
  const dVarpi = normDeg(varpi100 - varpi0);
  approx("perigee advance 40.67 deg/yr (100 yr)", dVarpi, normDeg(4067), 0.6);
  console.log(`       (node0=${e0.nodeDeg.toFixed(2)} peri0=${e0.argPeriDeg.toFixed(2)} M0=${e0.meanAnomDeg.toFixed(2)} a=${e0.aKm.toFixed(0)} km)`);
}

console.log("== major moons: distances & frames ==");
{
  const cases: [string, number, number][] = [
    // id, expected a (km), tolerance
    ["jupiter-io", 421800, 1200],
    ["jupiter-europa", 671100, 1500],
    ["jupiter-ganymede", 1070400, 2000],
    ["jupiter-callisto", 1883800, 3000],
    ["saturn-titan", 1221870, 3000],
    ["saturn-enceladus", 238040, 1500],
    ["saturn-iapetus", 3560820, 8000],
    ["saturn-phoebe", 12952000, 60000],
    ["neptune-triton", 354759, 900],
    ["uranus-titania", 436300, 2000],
    ["pluto-charon", 19596, 120],
  ];
  for (const [id, aWant, tol] of cases) {
    const m = moonRecord(id)!;
    if (!m || !m.orbit) { check(`${id} exists`, false); continue; }
    approx(`${id} a (km)`, m.orbit.aKm, aWant, tol);
    const st = moonState(m, J2000 + 1234)!;
    check(`${id} r sane`, st && st.rKm > m.orbit.aKm * 0.75 && st.rKm < m.orbit.aKm * 1.3,
      st ? `${st.rKm.toFixed(0)}` : "null");
  }
  // frame poles
  const zOf = (id: string) => {
    const m = moonRecord(id)!;
    return moonFrameBasis(m).z;
  };
  const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  // Io: Laplace pole 268.1/64.5 (JPL row)
  approx("Io frame z · laplace pole", dot(zOf("jupiter-io"), icrfToEcliptic(268.1, 64.5)), 1, 1e-6);
  // Iapetus: own Laplace pole 288.7/78.9 (NOT Saturn's pole)
  approx("Iapetus frame z · own laplace pole", dot(zOf("saturn-iapetus"), icrfToEcliptic(288.7, 78.9)), 1, 1e-6);
  // Triton: Neptune spin pole (prograde rotator → fact-sheet pole as-is)
  approx("Triton frame z · Neptune pole", dot(zOf("neptune-triton"), icrfToEcliptic(299.36, 43.46)), 1, 1e-6);
  // Ariel: Uranus spin pole = FLIPPED fact-sheet pole (retrograde rotator)
  approx("Ariel frame z · Uranus spin pole", dot(zOf("uranus-ariel"), icrfToEcliptic(77.311, 15.175)), 1, 1e-6);
  // Charon: Pluto spin pole = flipped fact-sheet pole
  approx("Charon frame z · Pluto spin pole", dot(zOf("pluto-charon"), icrfToEcliptic(312.99, 6.16)), 1, 1e-6);
  // Moon: ecliptic frame → z = ecliptic north
  approx("Moon frame z = ecliptic north", dot(zOf("earth-moon"), [0, 0, 1]), 1, 1e-9);
}

console.log("== orbital directions (prograde/retrograde sanity) ==");
{
  const dayAngle = (id: string) => {
    const m = moonRecord(id)!;
    const s0 = moonState(m, J2000)!;
    const s1 = moonState(m, J2000 + 0.5)!;
    const a0 = Math.atan2(s0.posRelKm[1], s0.posRelKm[0]);
    const a1 = Math.atan2(s1.posRelKm[1], s1.posRelKm[0]);
    let d = ((a1 - a0) * 180) / Math.PI;
    if (d > 180) d -= 360;
    if (d < -180) d += 360;
    return d * 2; // per day
  };
  check("Io prograde ~+203 deg/day", dayAngle("jupiter-io") > 195, `${dayAngle("jupiter-io").toFixed(1)}`);
  check("Triton RETROGRADE ~-61 deg/day", dayAngle("neptune-triton") < -55, `${dayAngle("neptune-triton").toFixed(1)}`);
  check("Phoebe RETROGRADE (i=175)", dayAngle("saturn-phoebe") < 0, `${dayAngle("saturn-phoebe").toFixed(2)}`);
}

console.log("== paths, rotation, time, validity ==");
{
  const path = planetOrbitPathKm("earth", J2000, 360);
  check("earth path closed", vNorm(vSub(path[0], path[360])) < 1);
  let rMin = Infinity, rMax = -Infinity;
  for (const p of path) { rMin = Math.min(rMin, vNorm(p)); rMax = Math.max(rMax, vNorm(p)); }
  approx("path r_min ≈ perihelion", rMin / AU, 0.9833, 0.0005);
  approx("path r_max ≈ aphelion", rMax / AU, 1.0167, 0.0005);

  const mpath = moonOrbitPathKm(moonRecord("earth-moon")!, J2000, 180);
  check("moon path closed", vNorm(vSub(mpath[0], mpath[180])) < 50);
  let mMin = Infinity, mMax = -Infinity;
  for (const p of mpath) { mMin = Math.min(mMin, vNorm(p)); mMax = Math.max(mMax, vNorm(p)); }
  check("moon path r range", mMin > 355000 && mMax < 408000, `${mMin.toFixed(0)}..${mMax.toFixed(0)}`);

  // Venus retrograde spin
  const spinV0 = planetSpinRad("venus", J2000);
  const spinV1 = planetSpinRad("venus", J2000 + 10);
  check("Venus spin retrograde", spinV1 < spinV0, `${((spinV1 - spinV0) * 180 / Math.PI).toFixed(1)} deg over 10 d`);
  // Earth spins ~360.98 deg/day
  const dSpin = ((planetSpinRad("earth", J2000 + 1) - planetSpinRad("earth", J2000)) * 180) / Math.PI;
  approx("Earth spin 360.985 deg/day", dSpin, 360.985, 0.01);

  check("jd roundtrip", Math.abs(jdFromDate(new Date(Date.UTC(2026, 11, 6, 3, 16))) - 2461380.636111) < 1e-6);
  console.log("       formatJDUTC:", formatJDUTC(2461380.636111));
  check("table1 status ok at J2000", table1Status(J2000) === "ok");
  check("table1 status before", table1Status(TABLE1_VALID.minJD - 10) === "before");
  check("table1 status after", table1Status(TABLE1_VALID.maxJD + 10) === "after");
}

console.log("== coverage ==");
{
  check("9 planets in catalog", Object.keys(catalog.planets).length === 9);
  check("461 moons", catalog.moons.length === 461);
  let noOrbit = 0;
  for (const m of catalog.moons) if (!m.orbit) noOrbit++;
  check("exactly 1 moon without elements (S/2009 S 1)", noOrbit === 1);
  // every moon with orbit produces a state at a few dates
  let bad = 0;
  for (const m of catalog.moons) {
    if (!m.orbit) continue;
    for (const jd of [J2000, J2000 + 5000, J2000 + 18000]) {
      const st = moonState(m, jd);
      if (!st || !isFinite(st.rKm) || st.rKm <= 0) { bad++; console.error("  bad moon state:", m.id, jd); }
    }
  }
  check("all 460 moons propagate cleanly", bad === 0, `${bad} bad`);
  // planet GMs present for every planet with moons
  for (const pid of ["mercury","venus","earth","mars","jupiter","saturn","uranus","neptune","pluto"]) {
    if (!catalog.constants.planetGM[pid]) { check(`GM for ${pid}`, false); }
  }
  check("GM present for all planets", true);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);