/**
 * Typed access to the generated scientific catalog (src/data/catalog.json).
 *
 * The catalog is built by scripts/build-catalog.mjs exclusively from
 * cached JPL Solar System Dynamics and NASA NSSDCA fact-sheet snapshots.
 * Nothing in it is invented; every number traces to one of those sources.
 */
import catalogJson from "../data/catalog.json";

export type Vec3 = [number, number, number];

export interface Raw {
  value: number | null;
  sigma: number | null;
  ref: string | null;
}

export interface FactValues {
  mass10e24kg?: number | null;
  gmKm3S2?: number | null;
  equatorialRadiusKm?: number | null;
  meanRadiusKm?: number | null;
  meanDensityKgM3?: number | null;
  surfaceGravityMs2?: number | null;
  escapeVelocityKms?: number | null;
  bondAlbedo?: number | null;
  geometricAlbedo?: number | null;
  siderealRotationHours?: number | null;
  siderealOrbitDays?: number | null;
  semimajorAxisKm?: number | null;
  obliquityDeg?: number | null;
  meanTemperatureK?: number | null;
  moonCountFactSheet?: number | null;
  ringSystem?: string | null;
  luminosityW?: number | null;
  obliquityToEclipticDeg?: number | null;
  spectralType?: string | null;
  apparentVisualMagnitude?: number | null;
  absoluteMagnitude?: number | null;
}

export interface PoleInfo {
  ra: number;
  dec: number;
  source: string;
}

export interface PlanetPole {
  iauFactSheet: { ra: number; dec: number } | null;
  fromJplElem: { ra: number; dec: number; tilt: number | null; ephemeris: string }[];
  frame: PoleInfo | null;
  render: PoleInfo | null;
}

export interface PlanetDiscovery {
  discoverer?: string;
  date?: string;
}

export interface PlanetRecord {
  id: string;
  name: string;
  kind: string;
  jplPhysical?: {
    name?: string;
    massExponent10e?: number;
    mass10e24kg?: Raw;
    equatorialRadiusKm?: Raw;
    meanRadiusKm?: Raw;
    bulkDensityG_cm3?: Raw;
    siderealRotationDays?: Raw;
    siderealOrbitYears?: Raw;
    [k: string]: unknown;
  };
  factSheet?: Record<string, Raw | string | undefined>;
  factValues: FactValues;
  pole: PlanetPole;
  discovery?: PlanetDiscovery | null;
  moonCountJplCatalog?: number;
}

export interface SunRecord {
  id: string;
  name: string;
  kind: string;
  factSheet?: Record<string, Raw | string | undefined>;
  factValues: FactValues;
  pole: PlanetPole | null;
}

export interface MoonOrbitRecord {
  ephemeris: string;
  frame: string;
  epochRaw: string;
  epochJD: number;
  aKm: number;
  e: number;
  argPeriDeg: number;
  meanAnomDeg: number;
  incDeg: number;
  nodeDeg: number;
  periodDays: number;
  apsisYears: number | null;
  nodeYears: number | null;
  ref: string | null;
  framePoleRA: number | null;
  framePoleDec: number | null;
  framePoleTiltDeg: number | null;
}

export interface MoonPhysical {
  gmKm3S2: number | null;
  radiusKm: number | null;
  densityG_cm3: number | null;
}

export interface MoonDiscovery {
  year: number | null;
  discoverer: string | null;
  ref: string | null;
}

export interface MoonRecord {
  id: string;
  name: string;
  elemTableName: string | null;
  planetId: string;
  jplId: number | null;
  code: string | null;
  iauRomanNumeral: string | null;
  hasIAUName: boolean;
  provisionalDesignation: string | null;
  discovery: MoonDiscovery | null;
  orbit: MoonOrbitRecord | null;
  physical: MoonPhysical | null;
}

export interface Table1Elements {
  a: number;
  aRate: number;
  e: number;
  eRate: number;
  i: number;
  iRate: number;
  L: number;
  LRate: number;
  peri: number;
  periRate: number;
  node: number;
  nodeRate: number;
}

export interface PlutoElements {
  source: string;
  aAu: number;
  e: number;
  iDeg: number;
  nodeDeg: number;
  periDeg: number;
  LDeg: number;
  siderealOrbitDays: number;
}

export interface CatalogData {
  meta: {
    generated: string;
    generator: string;
    sources: string[];
    notes: string[];
  };
  constants: {
    astronomicalUnitKm: number;
    j2000JD: number;
    obliquityJ2000Deg: number;
    planetGM: Record<string, { gmKm3S2: number; source?: string }>;
  };
  planetElements: {
    table1_1800_2050: Record<string, Table1Elements>;
    table2a_3000bc_3000ad?: unknown;
    table2b_augmentation_unused?: unknown;
  };
  plutoElements: PlutoElements;
  planets: Record<string, PlanetRecord>;
  sun: SunRecord;
  moons: MoonRecord[];
}

export const catalog = catalogJson as unknown as CatalogData;

export const AU_KM = catalog.constants.astronomicalUnitKm;
export const JD_J2000 = catalog.constants.j2000JD;
export const OBLIQUITY_DEG = catalog.constants.obliquityJ2000Deg;

/** Display order for the explorer and scene. Pluto is a dwarf planet. */
export const PLANET_ORDER = [
  "mercury",
  "venus",
  "earth",
  "mars",
  "jupiter",
  "saturn",
  "uranus",
  "neptune",
  "pluto",
] as const;

export type PlanetId = (typeof PLANET_ORDER)[number];

export function planetRecord(id: string): PlanetRecord | null {
  return catalog.planets[id] ?? null;
}

export function planetName(id: string): string {
  return catalog.planets[id]?.name ?? id;
}

const moonsByPlanet = new Map<string, MoonRecord[]>();
for (const m of catalog.moons) {
  const list = moonsByPlanet.get(m.planetId);
  if (list) list.push(m);
  else moonsByPlanet.set(m.planetId, [m]);
}

/** All moons of a planet, ordered as in the JPL elements table. */
export function moonsOf(planetId: string): MoonRecord[] {
  return moonsByPlanet.get(planetId) ?? [];
}

export function moonCount(planetId: string): number {
  return moonsOf(planetId).length;
}

const moonById = new Map<string, MoonRecord>();
for (const m of catalog.moons) moonById.set(m.id, m);

export function moonRecord(id: string): MoonRecord | null {
  return moonById.get(id) ?? null;
}

/** Every selectable body id: "sun", planet ids, moon ids. */
export function bodyKind(id: string): "sun" | "planet" | "moon" | null {
  if (id === "sun") return "sun";
  if (catalog.planets[id]) return "planet";
  if (moonById.has(id)) return "moon";
  return null;
}

/** Parent body id for a moon; null for sun/planets. */
export function parentOf(id: string): string | null {
  const m = moonById.get(id);
  return m ? m.planetId : null;
}