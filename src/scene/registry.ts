import {
  catalog,
  PLANET_ORDER,
  moonRecord,
  moonsOf,
  planetRecord,
  type MoonRecord,
  type PlanetId,
} from "../lib/catalog";

export type BodyKind = "sun" | "planet" | "dwarf" | "moon";

export interface BodyInfo {
  id: string;
  /** Display name: IAU name when named, else the provisional designation. */
  name: string;
  kind: BodyKind;
  kindLabel: string;
  parentId: string | null;
  radiusKm: number | null;
  color: string;
  /** Ordinal among the eight planets (1–8); null for Sun/Pluto/moons. */
  planetIndex: number | null;
  moonCountJpl: number | null;
  moonCountFactSheet: number | null;
  /** True when no published orbit exists (cannot be positioned/focused). */
  noOrbit: boolean;
}

export const PLANET_COLORS: Record<PlanetId, string> = {
  mercury: "#9c968e",
  venus: "#e0c188",
  earth: "#5b8db8",
  mars: "#c1683f",
  jupiter: "#cfa77a",
  saturn: "#dcc491",
  uranus: "#a3ccd4",
  neptune: "#6b83c6",
  pluto: "#b8a48e",
};

const MOON_COLOR = "#a8a49c";
const SUN_COLOR = "#f2d9a6";

export const BODIES: Record<string, BodyInfo> = {};

function registerAll(): void {
  const sun = catalog.sun;
  BODIES.sun = {
    id: "sun",
    name: "Sun",
    kind: "sun",
    kindLabel: "Star",
    parentId: null,
    radiusKm: sun.factValues.meanRadiusKm ?? sun.factValues.equatorialRadiusKm ?? 695_700,
    color: SUN_COLOR,
    planetIndex: null,
    moonCountJpl: null,
    moonCountFactSheet: null,
    noOrbit: false,
  };

  PLANET_ORDER.forEach((pid, idx) => {
    const rec = planetRecord(pid);
    if (!rec) return;
    const isDwarf = pid === "pluto";
    BODIES[pid] = {
      id: pid,
      name: rec.name,
      kind: isDwarf ? "dwarf" : "planet",
      kindLabel: isDwarf ? "Dwarf planet" : "Planet",
      parentId: "sun",
      radiusKm:
        rec.factValues.equatorialRadiusKm ?? rec.factValues.meanRadiusKm ?? null,
      color: PLANET_COLORS[pid],
      planetIndex: isDwarf ? null : idx + 1,
      moonCountJpl: rec.moonCountJplCatalog ?? moonsOf(pid).length,
      moonCountFactSheet: rec.factValues.moonCountFactSheet ?? null,
      noOrbit: false,
    };
  });

  for (const m of catalog.moons) {
    BODIES[m.id] = {
      id: m.id,
      name: m.hasIAUName
        ? m.name
        : (m.provisionalDesignation ?? m.name),
      kind: "moon",
      kindLabel: "Moon",
      parentId: m.planetId,
      radiusKm: m.physical?.radiusKm ?? null,
      color: MOON_COLOR,
      planetIndex: null,
      moonCountJpl: null,
      moonCountFactSheet: null,
      noOrbit: m.orbit == null,
    };
  }
}
registerAll();

export const MOONS_BY_PLANET: Record<string, MoonRecord[]> = {};
for (const pid of PLANET_ORDER) MOONS_BY_PLANET[pid] = moonsOf(pid);

/** Sun first, then planets in order — the explorer tree roots. */
export const TREE_ROOTS: string[] = ["sun", ...PLANET_ORDER];

/** True for moons known only by provisional designation (no IAU name yet). */
export function isProvisional(id: string): boolean {
  const m = moonRecord(id);
  return !!m && !m.hasIAUName && m.provisionalDesignation != null;
}

/** Bodies with a usable orbit, for the instanced moon pass. */
export function orbitingMoons(planetId: string): MoonRecord[] {
  return (MOONS_BY_PLANET[planetId] ?? []).filter((m) => m.orbit != null);
}