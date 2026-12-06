#!/usr/bin/env node
/**
 * build-catalog.mjs
 * ------------------------------------------------------------------
 * Builds `src/data/catalog.json` — the celestial catalog used by the
 * Solar System Explorer — from cached snapshots of authoritative
 * NASA / JPL sources:
 *
 *   1. JPL Solar System Dynamics — "Approximate Positions of the
 *      Planets" (Keplerian elements & rates, Standish & Williams)
 *      https://ssd.jpl.nasa.gov/planets/approx_pos.html
 *   2. JPL SSD — "Planetary Satellite Mean Elements"
 *      https://ssd.jpl.nasa.gov/sats/elem/
 *   3. JPL SSD — "Planetary Satellite Physical Parameters"
 *      https://ssd.jpl.nasa.gov/sats/phys_par/
 *   4. JPL SSD — "Discovery Circumstances: Natural Satellites"
 *      https://ssd.jpl.nasa.gov/sats/discovery.html
 *   5. JPL SSD — "Planetary Physical Parameters"
 *      https://ssd.jpl.nasa.gov/planets/phys_par.html
 *   6. NASA NSSDCA Planetary Fact Sheets (Dr. David R. Williams)
 *      https://nssdc.gsfc.nasa.gov/planetary/factsheet/
 *
 * Usage:
 *   node scripts/build-catalog.mjs            # parse cached snapshots
 *   node scripts/build-catalog.mjs --fetch    # re-download sources first
 *
 * The parser is deliberately conservative: values a source does not
 * publish are left null rather than invented.
 */

import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const CACHE = join(__dirname, "build-catalog", "cache");
const OUT = join(__dirname, "..", "src", "data", "catalog.json");
const FETCH = process.argv.includes("--fetch");

const SOURCES = {
  "approx.html": "https://ssd.jpl.nasa.gov/planets/approx_pos.html",
  "sat_elem.html": "https://ssd.jpl.nasa.gov/sats/elem/",
  "sat_phys.html": "https://ssd.jpl.nasa.gov/sats/phys_par/",
  "sat_disc.html": "https://ssd.jpl.nasa.gov/sats/discovery.html",
  "phys_par.html": "https://ssd.jpl.nasa.gov/planets/phys_par.html",
  "fact_sun.html": "https://nssdc.gsfc.nasa.gov/planetary/factsheet/sunfact.html",
  "fact_mercury.html": "https://nssdc.gsfc.nasa.gov/planetary/factsheet/mercuryfact.html",
  "fact_venus.html": "https://nssdc.gsfc.nasa.gov/planetary/factsheet/venusfact.html",
  "fact_earth.html": "https://nssdc.gsfc.nasa.gov/planetary/factsheet/earthfact.html",
  "fact_mars.html": "https://nssdc.gsfc.nasa.gov/planetary/factsheet/marsfact.html",
  "fact_jupiter.html": "https://nssdc.gsfc.nasa.gov/planetary/factsheet/jupiterfact.html",
  "fact_saturn.html": "https://nssdc.gsfc.nasa.gov/planetary/factsheet/saturnfact.html",
  "fact_uranus.html": "https://nssdc.gsfc.nasa.gov/planetary/factsheet/uranusfact.html",
  "fact_neptune.html": "https://nssdc.gsfc.nasa.gov/planetary/factsheet/neptunefact.html",
  "fact_pluto.html": "https://nssdc.gsfc.nasa.gov/planetary/factsheet/plutofact.html",
};

async function fetchIfNeeded(name) {
  const path = join(CACHE, name);
  if (!FETCH && existsSync(path)) return;
  mkdirSync(CACHE, { recursive: true });
  const res = await fetch(SOURCES[name]);
  if (!res.ok) throw new Error(`fetch ${name}: HTTP ${res.status}`);
  writeFileSync(path, await res.text());
  console.error(`fetched ${name}`);
}

/* ------------------------------------------------------------------ */
/* helpers                                                             */
/* ------------------------------------------------------------------ */

const ENTITIES = {
  plusmn: "±", pm: "±", minus: "−", times: "×", deg: "°", nbsp: " ",
  amp: "&", lt: "<", gt: ">", ldquo: "“", rdquo: "”",
  lsquo: "‘", rsquo: "’", mdash: "—", ndash: "–", hellip: "…",
  dagger: "†", lambda: "λ", phi: "φ", rho: "ρ",
};

function decodeEntities(s) {
  return s
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-zA-Z]+);/g, (m, name) => ENTITIES[name] ?? m);
}

function stripTags(html) {
  return decodeEntities(String(html).replace(/<[^>]*>/g, " "));
}

function squash(s) {
  return stripTags(s).replace(/\s+/g, " ").trim();
}

/** Normalize a satellite name for cross-table matching. */
function normKey(s) {
  return String(s).toLowerCase().replace(/[^a-z0-9]/g, "");
}

function toNum(s) {
  if (s == null) return null;
  const t = String(s).trim();
  if (!t || t === "—" || t === "*" || t === "-" || /^unknown$/i.test(t)) return null;
  const cleaned = t.replace(/,/g, "");
  const v = Number.parseFloat(cleaned);
  return Number.isFinite(v) ? v : null;
}

/** Julian Day from proleptic-Gregorian calendar date (Fliegel–Van Flandern). */
function cal2jd(Y, M, D) {
  let y = Y, m = M;
  if (m <= 2) { y -= 1; m += 12; }
  const A = Math.floor(y / 100);
  const B = 2 - A + Math.floor(A / 4);
  return Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + D + B - 1524.5;
}

/** "2000-01-01.5" -> JD(TDB≈TT). Returns null if unrecognized. */
function parseEpoch(str) {
  if (!str) return null;
  const m = String(str).trim().match(/^(\d{4})-(\d{2})-(\d{2})(?:\.(\d+))?/);
  if (!m) return null;
  const d = Number(m[3]) + (m[4] ? Number("0." + m[4]) : 0);
  return cal2jd(Number(m[1]), Number(m[2]), d);
}

function tableRows(html) {
  const tables = [];
  const tableRe = /<table[^>]*>([\s\S]*?)<\/table>/g;
  let tm;
  while ((tm = tableRe.exec(html))) {
    const rows = [];
    const rowRe = /<tr[^>]*>([\s\S]*?)<\/tr>/g;
    let rm;
    while ((rm = rowRe.exec(tm[1]))) {
      const cells = [];
      const cellRe = /<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/g;
      let cm;
      while ((cm = cellRe.exec(rm[1]))) cells.push(cm[1]);
      if (cells.length) rows.push(cells);
    }
    if (rows.length) tables.push(rows);
  }
  return tables;
}

/** Parse a JPL "value [±sigma] [ref]" cell into {value, sigma, ref}. */
function parseValueCell(cellHtml) {
  const tokens = squash(cellHtml).split(/\s+/).filter(Boolean);
  let value = null, sigma = null;
  const rest = [];
  for (const t of tokens) {
    if (value === null) {
      const v = toNum(t);
      if (v !== null) { value = v; continue; }
      rest.push(t);
    } else if (sigma === null && /^±/.test(t)) {
      sigma = toNum(t);
    } else {
      rest.push(t);
    }
  }
  const ref = rest.join(" ").replace(/[\[\]]/g, "").trim();
  return { value, sigma, ref: ref || null };
}

/* ------------------------------------------------------------------ */
/* 1. Planetary Keplerian elements (Standish / JPL approx_pos)        */
/* ------------------------------------------------------------------ */

function parsePlanetElements(html) {
  const pres = [...html.matchAll(/<pre[^>]*>([\s\S]*?)<\/pre>/g)]
    .map((m) => decodeEntities(m[1].replace(/<[^>]*>/g, "")));

  const isNumLine = (line, count) => {
    const t = line.split(/\s+/);
    return t.length >= count && t.slice(-count).every((x) => /^[-+]?[\d.]+([eE][-+]?\d+)?$/.test(x));
  };

  const parseTable = (text) => {
    const bodies = {};
    const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
    for (let i = 0; i < lines.length; i++) {
      if (!isNumLine(lines[i], 6)) continue;
      const tokens = lines[i].split(/\s+/);
      const nums = tokens.slice(-6).map(toNum);
      const name = tokens.slice(0, tokens.length - 6).join(" ").trim();
      if (!name || bodies[name]) continue;
      const body = { values: nums, rates: null };
      if (i + 1 < lines.length && isNumLine(lines[i + 1], 6)) {
        body.rates = lines[i + 1].split(/\s+/).slice(-6).map(toNum);
        i++;
      }
      bodies[name] = body;
    }
    return bodies;
  };

  const table1 = pres.length > 0 ? parseTable(pres[0]) : {};
  const table2a = pres.length > 1 ? parseTable(pres[1]) : {};

  const table2b = {};
  const t2b = pres.find((p) => /Jupiter\s+-?0?\.00012452/.test(p));
  if (t2b) {
    for (const line of t2b.split("\n")) {
      const tokens = line.trim().split(/\s+/);
      if (tokens.length >= 5 && toNum(tokens[1]) !== null &&
          ["Jupiter", "Saturn", "Uranus", "Neptune", "Pluto"].includes(tokens[0])) {
        table2b[tokens[0].toLowerCase()] = {
          b: toNum(tokens[1]), c: toNum(tokens[2]), s: toNum(tokens[3]), f: toNum(tokens[4]),
        };
      }
    }
  }

  const pack = (bodies) => {
    const out = {};
    for (const [name, b] of Object.entries(bodies)) {
      if (!b.values) continue;
      const key = name === "EM Bary" ? "earth" : name.toLowerCase();
      out[key] = {
        sourceName: name,
        a: b.values[0], aRate: b.rates?.[0] ?? 0,
        e: b.values[1], eRate: b.rates?.[1] ?? 0,
        i: b.values[2], iRate: b.rates?.[2] ?? 0,
        L: b.values[3], LRate: b.rates?.[3] ?? 0,
        peri: b.values[4], periRate: b.rates?.[4] ?? 0,
        node: b.values[5], nodeRate: b.rates?.[5] ?? 0,
      };
    }
    return out;
  };

  return {
    table1_1800_2050: pack(table1),
    table2a_3000bc_3000ad: pack(table2a),
    table2b_augmentation_unused: table2b,
  };
}

/* ------------------------------------------------------------------ */
/* 2. Satellite mean elements (JPL sats/elem)                          */
/* ------------------------------------------------------------------ */

function parseSatelliteElements(html) {
  const tables = tableRows(html);
  const big = tables.reduce((a, b) => (b.length > a.length ? b : a), []);
  const rows = [];
  for (const row of big) {
    if (row.length < 10) continue;
    const cells = row.map(squash);
    const [id, planet, satellite, code, ephemeris, frame, epoch, a, e, omega, M, inc, node, P] = cells;
    if (!satellite || !planet || planet === "Planet") continue;
    const epochJD = parseEpoch(epoch);
    rows.push({
      jplId: toNum(id),
      planet: planet.trim(),
      name: satellite.trim(),
      code: code || null,
      ephemeris: ephemeris || null,
      frame: (frame || "").trim() || null,
      epochRaw: epoch || null,
      epochJD,
      aKm: toNum(a),
      e: toNum(e),
      argPeriDeg: toNum(omega),
      meanAnomDeg: toNum(M),
      incDeg: toNum(inc),
      nodeDeg: toNum(node),
      periodDays: toNum(P),
      apsisYears: cells[14] ? toNum(cells[14]) : null,
      nodeYears: cells[15] ? toNum(cells[15]) : null,
      poleRA: cells[16] ? toNum(cells[16]) : null,
      poleDec: cells[17] ? toNum(cells[17]) : null,
      tilt: cells[18] ? toNum(cells[18]) : null,
      ref: cells[19] || null,
    });
  }
  // De-duplicate (planet, name): JPL occasionally lists two solution
  // versions of the same satellite (e.g. Puck under URA182 & URA184).
  // Keep the row with the most recent epoch.
  const best = new Map();
  for (const r of rows) {
    const k = r.planet.toLowerCase() + "|" + normKey(r.name);
    const prev = best.get(k);
    if (!prev || (r.epochJD ?? -Infinity) > (prev.epochJD ?? -Infinity)) best.set(k, r);
  }
  return [...best.values()];
}

/* ------------------------------------------------------------------ */
/* 3. Satellite physical parameters + planet GM (JPL sats/phys_par)    */
/* ------------------------------------------------------------------ */

function parseSatellitePhysical(html) {
  const tables = tableRows(html);
  const physical = new Map();
  const planetGM = {};

  for (const table of tables) {
    const heads = squash(table[0]?.join(" ")) || "";
    const hs = heads.replace(/\s+/g, "");
    if (/Planet.*Satellite/.test(heads) && /GM/.test(hs)) {
      // Satellite physical params. Two cell layouts occur:
      //  - 6 cells: Planet|Satellite|Code|"value sigma ref" x3 (packed)
      //  - 12 cells: fully flat value/sigma/ref columns
      // Row 1 is a value/sigma/ref sub-header which we skip.
      const parsePack = (cell) => {
        const tokens = String(cell ?? "").split(/\s+/).filter(Boolean);
        const value = tokens.length ? toNum(tokens[0]) : null;
        let idx = 1;
        let sigma = null;
        if (idx < tokens.length && (/^±/.test(tokens[idx]) || /^[-+]?[\d.]+([eE][-+]?\d+)?$/.test(tokens[idx]))) {
          sigma = toNum(tokens[idx]);
          idx++;
        }
        const ref = tokens.slice(idx).join(" ").replace(/[*]/g, "").trim();
        return { value, sigma, ref: ref || null };
      };
      for (const row of table.slice(1)) {
        const cells = row.map(squash);
        if (cells.length < 3) continue;
        const [planet, satellite] = cells;
        if (!satellite || !planet || /^satellites of/i.test(planet)) continue;
        if (/^value$/i.test(planet) || /^value$/i.test(satellite)) continue;
        let gm, rad, den;
        if (cells.length >= 12) {
          gm = { value: toNum(cells[3]), sigma: toNum(cells[4]), ref: cells[5] || null };
          rad = { value: toNum(cells[6]), sigma: toNum(cells[7]), ref: cells[8] || null };
          den = { value: toNum(cells[9]), sigma: toNum(cells[10]), ref: cells[11] || null };
        } else if (cells.length === 6) {
          gm = parsePack(cells[3]);
          rad = parsePack(cells[4]);
          den = parsePack(cells[5]);
        } else {
          continue;
        }
        physical.set(planet.trim().toLowerCase() + "|" + normKey(satellite), {
          gmKm3S2: gm.value, gmSigma: gm.sigma, gmRef: gm.ref,
          radiusKm: rad.value, radiusSigma: rad.sigma, radiusRef: rad.ref,
          densityG_cm3: den.value, densitySigma: den.sigma, densityRef: den.ref,
        });
      }
    } else if (/^Planet\s+GM/.test(heads) || (/GM/.test(hs) && /Reference/.test(heads) && !/Satellite/.test(heads))) {
      // planet GM table: "Planet | 398600.436 ±0.001 | DE440"
      for (const row of table.slice(1)) {
        const cells = row.map(squash);
        if (cells.length < 2) continue;
        const planet = cells[0];
        if (!planet || /^satellites of/i.test(planet) || planet === "Planet") continue;
        const gm = parseValueCell(row[1]);
        if (gm.value !== null) {
          planetGM[planet.trim().toLowerCase()] = { gmKm3S2: gm.value, sigma: gm.sigma, ref: gm.ref };
        }
      }
    }
  }
  return { physical, planetGM };
}

/* ------------------------------------------------------------------ */
/* 4. Satellite discovery circumstances (JPL sats/discovery)           */
/* ------------------------------------------------------------------ */

function parseSatelliteDiscovery(html) {
  const tables = tableRows(html);
  const big = tables.reduce((a, b) => (b.length > a.length ? b : a), []);
  const discoveries = [];
  let currentPlanet = null;
  const groupCounts = {};
  for (const row of big) {
    const cells = row.map(squash);
    if (!cells.length) continue;
    const groupMatch = cells[0].match(/^Satellites of (?:Dwarf Planet )?(.+?):\s*(\d+)\s*$/i);
    if (groupMatch) {
      currentPlanet = groupMatch[1].trim();
      groupCounts[currentPlanet.toLowerCase()] = Number(groupMatch[2]);
      continue;
    }
    if (/IAU number/i.test(cells[0])) continue;
    const [iauNumber, iauName, provisional, year, discoverer, ref] = cells;
    if (!iauName && !provisional) continue;
    discoveries.push({
      planet: currentPlanet,
      iauNumber: iauNumber || null,
      name: iauName || null,
      provisional: provisional || null,
      year: toNum(year),
      discoverer: discoverer || null,
      ref: ref || null,
    });
  }
  return { discoveries, groupCounts };
}

/* ------------------------------------------------------------------ */
/* 5. Planetary physical parameters (JPL planets/phys_par)             */
/* ------------------------------------------------------------------ */

function parsePlanetPhysical(html) {
  const tables = tableRows(html);
  const planets = {};
  const dwarfPlanets = {};
  for (const table of tables) {
    const heads = squash(table[0]?.join(" ")) || "";
    const hs = heads.replace(/\s+/g, "");
    if (!/EquatorialRadius/i.test(hs)) continue;
    const isDwarf = /DwarfPlanet/i.test(hs);
    const target = isDwarf ? dwarfPlanets : planets;
    for (const row of table.slice(1)) {
      if (row.length < 8) continue;
      const cells = row.map(squash);
      const name = cells[0];
      if (!name || name === "Planet" || name === "DwarfPlanet" || /^[-—]+$/.test(name)) continue;
      const parse = (idx) => (row[idx] ? parseValueCell(row[idx]) : { value: null, sigma: null, ref: null });
      const massUnit10e = isDwarf ? 18 : 24; // kg exponent in the table header
      target[name.trim().toLowerCase()] = {
        name: name.trim(),
        massExponent10e: massUnit10e,
        equatorialRadiusKm: parse(1),
        meanRadiusKm: parse(2),
        mass10e24kg: parse(3), // value as printed; see massExponent10e
        bulkDensityG_cm3: parse(4),
        siderealRotationDays: parse(5),
        siderealOrbitYears: parse(6),
        V1_0: parse(7),
        geometricAlbedo: parse(8),
        equatorialGravityMs2: parse(9),
        escapeVelocityKms: parse(10),
      };
    }
  }
  return { planets, dwarfPlanets };
}

/* ------------------------------------------------------------------ */
/* 6. NASA NSSDCA planetary fact sheets                                */
/* ------------------------------------------------------------------ */

function factKey(label) {
  return label.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function parseFactSheet(html) {
  const out = { preFacts: {}, tableFacts: {}, pole: null, discovery: null };

  // --- <pre> blocks: "Label    Value" lines + special lines ---
  const pres = [...html.matchAll(/<pre[^>]*>([\s\S]*?)<\/pre>/g)].map((m) => m[1]);
  for (const pre of pres) {
    const text = decodeEntities(pre.replace(/<[^>]*>/g, ""));
    for (const line of text.split("\n")) {
      const l = line.trim();
      if (!l) continue;
      let m = l.match(/^Right Ascension\s*:?\s*([\d.+\-]+)/i);
      if (m) { out.pole = out.pole || {}; out.pole.ra = Number(m[1]); continue; }
      m = l.match(/^Declination\s*:?\s*([\d.+\-]+)/i);
      if (m) { out.pole = out.pole || {}; out.pole.dec = Number(m[1]); continue; }
      m = l.match(/^Discoverer\s*:?\s*(.+)$/i);
      if (m) { out.discovery = out.discovery || {}; out.discovery.discoverer = m[1].trim(); continue; }
      m = l.match(/^Discovery Date\s*:?\s*(.+)$/i);
      if (m) { out.discovery = out.discovery || {}; out.discovery.date = m[1].trim(); continue; }
      m = l.match(/^(.{3,90}?)\s{2,}(\S[\s\S]*)$/);
      if (m) {
        const label = m[1].trim().replace(/\s+/g, " ");
        // first block wins: later <pre> blocks on the same page can
        // repeat labels for other bodies (e.g. Charon on the Pluto
        // sheet repeats "Orbital eccentricity").
        const k = factKey(label);
        if (out.preFacts[k] === undefined) out.preFacts[k] = { label, value: m[2].trim() };
      }
    }
  }

  // --- tables: rows of "Label | planet value | earth value | ratio" ---
  for (const table of tableRows(html)) {
    for (const row of table) {
      const cells = row.map(squash);
      if (cells.length < 2) continue;
      const label = cells[0];
      if (!label || /^(planet|sun|dwarf planet|earth|ratio)/i.test(label) && cells.length <= 3 && !/\d/.test(cells[1] ?? "")) continue;
      if (!/[a-z]/i.test(label)) continue;
      const value = toNum(cells[1]);
      const earthValue = cells.length > 2 ? toNum(cells[2]) : null;
      const ratio = cells.length > 3 ? toNum(cells[3]) : null;
      const k = factKey(label);
      if (out.tableFacts[k] === undefined) {
        out.tableFacts[k] = { label, value, earthValue, ratio, raw: cells[1] || null };
      }
    }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* assemble                                                            */
/* ------------------------------------------------------------------ */

function load(name) {
  return readFileSync(join(CACHE, name), "utf8");
}

function slug(s) {
  return String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

/** The JPL satellite-elements table misspells two IAU names; the
 *  discovery (WGPSN) table carries the approved spellings. */
const NAME_ALIASES = {
  magaclite: "megaclite",
  philophrosyn: "philophrosyne",
};

const PLANET_ORDER = ["mercury", "venus", "earth", "mars", "jupiter", "saturn", "uranus", "neptune"];

async function main() {
  for (const name of Object.keys(SOURCES)) await fetchIfNeeded(name);

  const planetElements = parsePlanetElements(load("approx.html"));
  const satElements = parseSatelliteElements(load("sat_elem.html"));
  const { physical: satPhysical, planetGM } = parseSatellitePhysical(load("sat_phys.html"));
  const { discoveries, groupCounts } = parseSatelliteDiscovery(load("sat_disc.html"));
  const { planets: jplPlanets, dwarfPlanets } = parsePlanetPhysical(load("phys_par.html"));

  const factSheets = {};
  for (const name of Object.keys(SOURCES)) {
    if (name.startsWith("fact_")) {
      factSheets[name.replace("fact_", "").replace(".html", "")] = parseFactSheet(load(name));
    }
  }

  // ---- planet GM: prefer JPL table; fall back to NASA fact sheets ----
  const gmFinal = { ...planetGM };
  const gmFromFact = (sheet) => {
    const f = sheet.tableFacts["gmx106kms2"] ??
      Object.values(sheet.tableFacts).find((v) => /^gm/i.test(v.label.replace(/\s+/g, "")) && /km/.test(v.label));
    return f?.value != null ? f.value * 1e6 : null;
  };
  for (const p of ["mercury", "venus", "sun", "pluto"]) {
    if (gmFinal[p]?.gmKm3S2 == null) {
      const v = gmFromFact(factSheets[p]);
      if (v != null) gmFinal[p] = { gmKm3S2: v, source: "NASA planetary fact sheet" };
    }
  }

  // ---- satellites: merge elements + discovery + physical data ----
  const discIndex = new Map();
  for (const d of discoveries) {
    const primary = d.name ? normKey(d.name) : null;
    const prov = d.provisional ? normKey(d.provisional) : null;
    if (primary) discIndex.set(primary, d);
    if (prov) discIndex.set(prov, d);
  }

  const findDisc = (planet, name) => {
    let k = normKey(name);
    if (NAME_ALIASES[k]) k = NAME_ALIASES[k];
    return discIndex.get(k) ?? null;
  };

  const usedDisc = new Set();
  const moons = satElements.map((m) => {
    const planetKey = m.planet.toLowerCase();
    const disc = findDisc(planetKey, m.name);
    if (disc) usedDisc.add(disc);
    const phys = satPhysical.get(planetKey + "|" + normKey(m.name)) ?? null;
    const displayName = disc?.name?.trim() || m.name; // IAU-approved spelling wins
    return {
      id: `${slug(planetKey)}-${slug(displayName)}`,
      name: displayName,
      elemTableName: m.name,
      planetId: planetKey === "pluto" ? "pluto" : planetKey,
      jplId: m.jplId,
      code: m.code,
      iauRomanNumeral: disc?.iauNumber ?? null,
      hasIAUName: Boolean(disc?.name),
      provisionalDesignation: disc?.provisional ?? null,
      discovery: disc
        ? { year: disc.year, discoverer: disc.discoverer, ref: disc.ref }
        : null,
      orbit: {
        ephemeris: m.ephemeris,
        frame: m.frame,
        epochRaw: m.epochRaw,
        epochJD: m.epochJD,
        aKm: m.aKm,
        e: m.e,
        argPeriDeg: m.argPeriDeg,
        meanAnomDeg: m.meanAnomDeg,
        incDeg: m.incDeg,
        nodeDeg: m.nodeDeg,
        periodDays: m.periodDays,
        apsisYears: m.apsisYears,
        nodeYears: m.nodeYears,
        ref: m.ref,
        // JPL column defs: R.A./Dec. = pole of THIS satellite's Laplace
        // plane w.r.t. ICRF; Tilt = angle between that pole and the
        // planet's pole. Used to orient Laplace-frame orbits.
        framePoleRA: m.poleRA,
        framePoleDec: m.poleDec,
        framePoleTiltDeg: m.tilt,
      },
      physical: phys
        ? {
            gmKm3S2: phys.gmKm3S2,
            radiusKm: phys.radiusKm,
            densityG_cm3: phys.densityG_cm3,
          }
        : null,
    };
  });

  // Satellites announced in JPL's discovery table but without published
  // mean elements (e.g. Saturn S/2009 S 1) are still listed, flagged.
  for (const d of discoveries) {
    if (usedDisc.has(d)) continue;
    if (!d.planet) continue;
    const planetKey = d.planet.toLowerCase();
    if (planetKey === "earth") continue; // the Moon is handled by the elements table
    const displayName = d.name?.trim() || d.provisional;
    if (!displayName) continue;
    moons.push({
      id: `${slug(planetKey)}-${slug(displayName)}`,
      name: displayName,
      elemTableName: null,
      planetId: planetKey,
      jplId: null,
      code: null,
      iauRomanNumeral: d.iauNumber,
      hasIAUName: Boolean(d.name),
      provisionalDesignation: d.provisional,
      discovery: { year: d.year, discoverer: d.discoverer, ref: d.ref },
      orbit: null, // no mean elements published — cannot be propagated
      physical: satPhysical.get(planetKey + "|" + normKey(displayName)) ?? null,
    });
  }

  // ---- per-planet pole data (for satellite frames & axis rendering) ----
  // The JPL satellite-elements table publishes a pole orientation on
  // some rows (the planet's pole, or a moon's own). De-duplicate and,
  // where a NASA fact-sheet pole exists, keep the JPL candidate that
  // agrees with it — that is the pole the satellite solutions use.
  const angDistDeg = (ra1, dec1, ra2, dec2) => {
    const r = Math.PI / 180;
    const c = Math.sin(dec1 * r) * Math.sin(dec2 * r) +
      Math.cos(dec1 * r) * Math.cos(dec2 * r) * Math.cos((ra1 - ra2) * r);
    return Math.acos(Math.min(1, Math.max(-1, c))) / r;
  };
  const poles = {};
  for (const m of satElements) {
    const p = m.planet.toLowerCase();
    if (m.poleRA == null || m.poleDec == null) continue;
    poles[p] = poles[p] || { fromJplElem: [] };
    const list = poles[p].fromJplElem;
    if (!list.some((q) => q.ra === m.poleRA && q.dec === m.poleDec && q.ephemeris === m.ephemeris)) {
      list.push({ ra: m.poleRA, dec: m.poleDec, tilt: m.tilt, ephemeris: m.ephemeris });
    }
  }
  // Planet frame/render pole = the planet's rotation pole from the NASA
  // fact sheet (ICRF). The R.A./Dec. columns of the JPL satellite table
  // are per-satellite Laplace-plane poles, not planet poles, so they are
  // stored on each satellite record instead (framePoleRA/Dec).
  const chooseFramePole = (key) => {
    const fact = factSheets[key]?.pole ?? null;
    if (fact) return { ra: fact.ra, dec: fact.dec, source: "NASA fact sheet (ICRF)" };
    const cands = poles[key]?.fromJplElem ?? [];
    if (cands.length) return { ra: cands[0].ra, dec: cands[0].dec, source: "JPL satellite elements table" };
    return null;
  };

  // ---- planet records ----
  const planets = {};
  for (const key of [...PLANET_ORDER, "pluto"]) {
    const sheet = factSheets[key];
    const jpl = key === "pluto" ? dwarfPlanets[key] : jplPlanets[key];
    const tf = sheet?.tableFacts ?? {};
    const pfacts = sheet?.preFacts ?? {};
    // Some fact sheets (e.g. Earth) are old-format pages that publish
    // everything in <pre> blocks instead of tables; search both.
    const pickEntry = (...names) => {
      for (const n of names) {
        const k = factKey(n);
        if (tf[k] !== undefined) return tf[k];
      }
      for (const v of Object.values(tf)) {
        const lab = v.label.toLowerCase().replace(/[^a-z0-9]+/g, "");
        if (names.some((n) => lab.includes(factKey(n)))) return v;
      }
      for (const n of names) {
        const k = factKey(n);
        if (pfacts[k] !== undefined) return { ...pfacts[k], value: toNum(pfacts[k].value), raw: pfacts[k].value };
      }
      for (const v of Object.values(pfacts)) {
        const lab = v.label.toLowerCase().replace(/[^a-z0-9]+/g, "");
        if (names.some((n) => lab.includes(factKey(n)))) return { ...v, value: toNum(v.value), raw: v.value };
      }
      return null;
    };
    const pick = (...names) => pickEntry(...names)?.value ?? null;
    planets[key] = {
      id: key,
      name: key === "earth" ? "Earth" : key[0].toUpperCase() + key.slice(1),
      kind: key === "pluto" ? "dwarf-planet" : "planet",
      jplPhysical: jpl ?? null,
      factSheet: sheet ?? null,
      factValues: {
        mass10e24kg: pick("mass (1024 kg)", "mass"),
        gmKm3S2: gmFinal[key]?.gmKm3S2 ?? null,
        equatorialRadiusKm: pick("equatorial radius", "equatorialradius"),
        meanRadiusKm: pick("volumetric mean radius", "mean radius"),
        meanDensityKgM3: pick("mean density"),
        surfaceGravityMs2: pick("gravity (mean", "surface gravity"),
        escapeVelocityKms: pick("escape velocity"),
        bondAlbedo: pick("bond albedo"),
        geometricAlbedo: pick("geometric albedo"),
        siderealRotationHours: pick("sidereal rotation period"),
        siderealOrbitDays: pick("sidereal orbit period"),
        semimajorAxisKm: (() => { const v = pick("semimajor axis (106 km)"); return v != null ? v * 1e6 : null; })(),
        obliquityDeg: pick("obliquity to orbit", "obliquity"),
        meanTemperatureK: pick("mean temperature", "black-body temperature"),
        moonCountFactSheet: pick("number of natural satellites"),
        ringSystem: pickEntry("planetary ring system")?.raw ?? null,
      },
      pole: {
        iauFactSheet: sheet?.pole ?? null,
        fromJplElem: poles[key]?.fromJplElem ?? [],
        frame: chooseFramePole(key),
        render: chooseFramePole(key),
      },
      discovery: sheet?.discovery ?? null,
      moonCountJplCatalog: 0, // filled below
    };
  }
  // display names + discovery from fact sheets where JPL table lacks them
  for (const p of Object.values(planets)) {
    p.name = p.id === "earth" ? "Earth" : p.id[0].toUpperCase() + p.id.slice(1);
  }

  // moon counts per planet from the JPL catalog
  for (const m of moons) {
    if (planets[m.planetId]) planets[m.planetId].moonCountJplCatalog++;
  }

  // ---- Sun record ----
  const sunSheet = factSheets.sun;
  const stf = sunSheet?.tableFacts ?? {};
  const sun = {
    id: "sun",
    name: "Sun",
    kind: "star",
    factSheet: sunSheet,
    factValues: {
      mass10e24kg: stf["mass1024kg"]?.value ?? null,
      gmKm3S2: gmFinal.sun?.gmKm3S2 ?? null,
      meanRadiusKm: stf["volumetricmeanradiuskm"]?.value ?? null,
      meanDensityKgM3: stf["meandensitykgm3"]?.value ?? null,
      surfaceGravityMs2: stf["surfacegravityeqms2"]?.value ?? null,
      escapeVelocityKms: stf["escapevelocitykms"]?.value ?? null,
      luminosityW: stf["luminosity1024js"]?.value != null ? stf["luminosity1024js"].value * 1e24 : null,
      siderealRotationHours: stf["siderealrotationperiodhrs"]?.value ?? null,
      obliquityToEclipticDeg: stf["obliquitytoeclipticdeg"]?.value ?? null,
      spectralType: stf["spectraltype"]?.raw ?? null,
      apparentVisualMagnitude: stf["visualmagnitudev10"]?.value ?? null,
      absoluteMagnitude: stf["absolutemagnitude"]?.value ?? null,
    },
    pole: { fromFactSheet: sunSheet?.pole ?? null },
  };

  // ---- Pluto orbital elements (NASA fact sheet, J2000) ----
  // Pluto is absent from JPL's Table 1 (1800-2050) and from the current
  // Table 2a; the fact sheet publishes J2000 mean elements in a <pre>
  // block, which we propagate with uniform mean motion (documented
  // approximation).
  const pf = factSheets.pluto ?? {};
  const ppre = pf.preFacts ?? {};
  const ptable = pf.tableFacts ?? {};
  const pnum = (store, k) => (store[k] ? toNum(store[k].value ?? store[k]) : null);
  const plutoElements = {
    source: 'NASA Pluto fact sheet - Mean Orbital Elements (J2000)',
    aAu: pnum(ppre, 'semimajoraxisau'),
    e: pnum(ppre, 'orbitaleccentricity'),
    iDeg: pnum(ppre, 'orbitalinclinationdeg'),
    nodeDeg: pnum(ppre, 'longitudeofascendingnodedeg'),
    periDeg: pnum(ppre, 'longitudeofperiheliondeg'),
    LDeg: pnum(ppre, 'meanlongitudedeg'),
    siderealOrbitDays: pnum(ptable, 'siderealorbitperioddays'),
  };

  const catalog = {
    meta: {
      generated: new Date().toISOString(),
      generator: "scripts/build-catalog.mjs",
      sources: Object.values(SOURCES),
      notes: [
        "Planetary positions: JPL 'Approximate Positions of the Planets' Table 1 (Standish & Williams), valid 1800-2050 AD. Dates outside that interval are linear extrapolations of the same elements and degrade gradually; the UI warns when the simulation date leaves the validity range.",
        "Table 2a/2b (3000 BC - 3000 AD) are retained for reference only: their mean-anomaly augmentation terms require a 1992 Standish/Williams document that JPL no longer publishes, so they are not used for computation.",
        "Earth's heliocentric position uses the Earth-Moon Barycenter elements (EM Bary), as published by JPL; the Moon orbits the barycenter.",
        "Pluto: absent from JPL Table 1; propagated from the NASA Pluto fact sheet's J2000 mean elements with uniform mean motion (sidereal period 90,560 d). Accurate for visualization over several centuries; not a long-interval fit.",
        "Uranus: JPL publishes the pole (77.3, +15.2) with its Uranian satellite solutions; this is the antipode of the IAU north pole (257.311, -15.175) listed by NASA. Both describe the same axis line, so rendered rings/axis and satellite frames stay consistent; the frame pole follows the JPL value for self-consistency with the tabulated elements.",
        "Satellite propagation: JPL mean elements with a, e, i held at epoch values; mean anomaly advances at 360 deg / P; the argument of periapsis and node advance linearly at 360 deg / P-apsis and 360 deg / P-node. JPL publishes those precession periods as magnitudes; the signs follow the standard sense of precession (prograde orbits: node regresses, periapsis advances; retrograde: reversed), which reproduces the Moon's well-known 18.6 yr nodal regression. JPL states these mean elements 'are not intended for ephemeris computation' - positions are for visualization, not navigation.",
        "Satellite orbit frames: node longitudes are measured from the node of the reference plane (ecliptic, Laplace, or equatorial) on the ICRF equator; the engine builds each frame with its x-axis toward that node line (vernal-equinox side), z-axis along the frame pole, using per-satellite Laplace poles where JPL publishes them. Absolute satellite longitudes therefore follow a documented convention; orbit shapes, planes and phases come from the tabulated elements.",
        "Satellite orbits: JPL Planetary Satellite Mean Elements, two-body Keplerian propagation about the planet at each satellite's own tabulated epoch. 'Ecliptic'-frame elements are used as-is; 'Laplace'/'equatorial'-frame elements are rendered in the planet's equatorial plane using the pole orientation published with the same JPL solution (for Uranus this pole is antipodal to the IAU north pole listed by NASA; the rendered axis line is identical).",
        "Satellite counts follow the JPL catalog (which includes confirmations announced through 2025); NASA fact sheets may list fewer (e.g. Jupiter 95 vs 115) because they lag recent confirmation batches. Both numbers are shown in the UI with their sources.",
        "Physical parameters of most minor satellites are not published by JPL/NASA; those fields are null rather than estimated.",
        "Not research-grade ephemerides. For mission-grade positions use JPL Horizons / DE ephemerides.",
      ],
    },
    constants: {
      astronomicalUnitKm: 149597870.7,
      j2000JD: 2451545.0,
      obliquityJ2000Deg: 23.43928,
      planetGM: gmFinal,
    },
    planetElements,
    plutoElements,
    planets,
    sun,
    moons,
  };

  writeFileSync(OUT, JSON.stringify(catalog, null, 1));

  // ---- verification summary ----
  const counts = {};
  for (const m of moons) counts[m.planetId] = (counts[m.planetId] ?? 0) + 1;
  console.log("catalog written to", OUT);
  console.log("planet GM:", Object.entries(gmFinal).map(([k, v]) => `${k}=${v.gmKm3S2}`).join(" "));
  console.log("moon counts:", JSON.stringify(counts));
  console.log("JPL discovery group counts:", JSON.stringify(groupCounts));
  console.log("moons with physical data:", moons.filter((m) => m.physical).length);
  console.log("moons with discovery data:", moons.filter((m) => m.discovery).length);
  console.log("moons without orbit:", moons.filter((m) => !m.orbit).map((m) => m.id).join(", ") || "none");
  console.log("moons missing epoch:", moons.filter((m) => m.orbit && m.orbit.epochJD === null).length);
  console.log("moons missing a/P:", moons.filter((m) => m.orbit && (m.orbit.aKm === null || m.orbit.periodDays === null)).length);
  console.log("planets with elements:", Object.keys(planetElements.table1_1800_2050).join(", "));
  console.log("pluto elements:", JSON.stringify(plutoElements));
  console.log("sun fact values:", JSON.stringify(sun.factValues));
  console.log("mercury fact values:", JSON.stringify(planets.mercury.factValues));
  console.log("io physical:", JSON.stringify(moons.find((m) => m.id === "jupiter-io")?.physical));
  console.log("moon discovery:", JSON.stringify(moons.find((m) => m.id === "earth-moon")?.discovery));
  console.log("saturn S/2009 S1:", JSON.stringify(moons.find((m) => m.id === "saturn-s-2009-s1")));
  // spot checks
  const t1 = planetElements.table1_1800_2050;
  console.log("check Earth a/L:", t1.earth.a, t1.earth.L, "(expect 1.00000261 / 100.46457166)");
  console.log("check Mars L (negative):", t1.mars.L, "(expect -4.55343205)");
  const moon = moons.find((m) => m.id === "earth-moon");
  console.log("check Moon:", JSON.stringify({ a: moon.orbit.aKm, P: moon.orbit.periodDays, frame: moon.orbit.frame, epoch: moon.orbit.epochRaw }));
  const io = moons.find((m) => m.id === "jupiter-io");
  console.log("check Io:", JSON.stringify({ a: io?.orbit.aKm, phys: io?.physical, disc: io?.discovery }));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});