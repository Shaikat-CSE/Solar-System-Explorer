"use client";

import { useEffect, useState } from "react";
import { catalog, moonRecord, planetRecord } from "../lib/catalog";
import { liveData } from "../lib/liveData";
import { useStore } from "../store";
import { BODIES, isProvisional } from "../scene/registry";
import {
  fmtAu,
  fmtDays,
  fmtDeg,
  fmtDistancePair,
  fmtKm,
  fmtLightTime,
  fmtMass,
  fmtRotationHours,
  fmtSci,
  fmtSig,
  fmtSpeed,
} from "../lib/format";

function Row({ k, v, small }: { k: string; v: string; small?: boolean }) {
  return (
    <div className="fact-row">
      <span className="fact-k">{k}</span>
      <span className={small ? "fact-v mono small" : "fact-v mono"}>{v}</span>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="fact-section">
      <div className="fact-section-title">{title}</div>
      {children}
    </div>
  );
}

function ringNote(id: string): string | null {
  switch (id) {
    case "saturn":
      return "Yes — D through A rings with Cassini Division rendered (radii per Gazetteer of Planetary Nomenclature / NASA)";
    case "jupiter":
      return "Yes — main ring rendered (≈122,500–129,000 km, per Wikipedia “Rings of Jupiter”)";
    case "uranus":
    case "neptune":
      return "Yes — not rendered (ring dimensions are not in the catalog)";
    default:
      return null;
  }
}

export default function InfoPanel() {
  const selectedId = useStore((s) => s.selectedId);
  const selectAndFocus = useStore((s) => s.selectAndFocus);
  const [, setTick] = useState(0);

  // Poll the mutable live-data channel written by the render loop.
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 250);
    return () => clearInterval(id);
  }, []);

  if (!selectedId) {
    return (
      <aside className="panel info-panel">
        <div className="panel-hint">
          Click a body in the scene or the explorer tree to inspect it.
          Double-click to fly the camera to it.
        </div>
      </aside>
    );
  }

  const info = BODIES[selectedId];
  if (!info) return null;

  const prov = isProvisional(selectedId);
  const planet = planetRecord(selectedId);
  const moon = moonRecord(selectedId);
  const isSun = info.kind === "sun";
  const fv = isSun ? catalog.sun.factValues : planet?.factValues;

  return (
    <aside className="panel info-panel">
      <div className="panel-head">
        <span className="dot" style={{ background: info.color, width: 10, height: 10 }} />
        <span className="panel-title">{info.name}</span>
        {prov && <span className="chip">prov.</span>}
        <button
          type="button"
          className="btn tiny"
          onClick={() => selectAndFocus(selectedId)}
          title="Center the camera on this body"
        >
          Focus
        </button>
      </div>
      <div className="info-kind">
        {info.kindLabel}
        {info.planetIndex != null && ` · planet ${info.planetIndex} of 8`}
        {info.kind === "moon" && info.parentId && BODIES[info.parentId]
          ? ` · moon of ${BODIES[info.parentId].name}`
          : ""}
      </div>

      {/* Live values */}
      {!isSun && info.kind !== "moon" && (
        <Section title="Live (simulated)">
          <Row
            k="Distance from Sun"
            v={fmtDistancePair(liveData.planetRkm[selectedId] ?? NaN)}
          />
          <Row
            k="Speed (heliocentric)"
            v={fmtSpeed(liveData.planetVks[selectedId] ?? NaN)}
          />
          <Row
            k="Light time to Sun"
            v={fmtLightTime(liveData.planetRkm[selectedId] ?? NaN)}
          />
        </Section>
      )}
      {info.kind === "moon" && (
        <Section title="Live (simulated)">
          <Row
            k={`Distance from ${info.parentId ? BODIES[info.parentId]?.name ?? "parent" : "parent"}`}
            v={fmtKm(liveData.moonRkm[selectedId] ?? NaN)}
          />
          <Row
            k="Speed (about parent)"
            v={fmtSpeed(liveData.moonVks[selectedId] ?? NaN)}
          />
        </Section>
      )}

      {/* Physical facts */}
      {fv && (
        <Section title="Physical facts">
          {fv.mass10e24kg != null && <Row k="Mass" v={fmtMass(fv.mass10e24kg)} />}
          {isSun || fv.meanRadiusKm != null ? (
            <Row
              k="Radius"
              v={fmtKm((isSun ? fv.meanRadiusKm : fv.equatorialRadiusKm) ?? NaN)}
            />
          ) : null}
          {fv.meanDensityKgM3 != null && (
            <Row k="Mean density" v={`${fmtSig(fv.meanDensityKgM3 / 1000, 4)} g/cm³`} />
          )}
          {fv.surfaceGravityMs2 != null && (
            <Row k="Surface gravity" v={`${fmtSig(fv.surfaceGravityMs2, 3)} m/s²`} />
          )}
          {fv.escapeVelocityKms != null && (
            <Row k="Escape velocity" v={`${fmtSig(fv.escapeVelocityKms, 4)} km/s`} />
          )}
          {fv.gmKm3S2 != null && (
            <Row k="GM" v={`${fmtSci(fv.gmKm3S2, 5)} km³/s²`} />
          )}
          {fv.bondAlbedo != null && (
            <Row k="Bond albedo" v={fmtSig(fv.bondAlbedo, 3)} />
          )}
          {fv.geometricAlbedo != null && (
            <Row k="Geometric albedo" v={fmtSig(fv.geometricAlbedo, 3)} />
          )}
          {fv.siderealRotationHours != null && (
            <Row k="Rotation (sidereal)" v={fmtRotationHours(fv.siderealRotationHours)} />
          )}
          {fv.meanTemperatureK != null && (
            <Row
              k="Black-body temperature"
              v={`${fmtSig(fv.meanTemperatureK, 3)} K`}
            />
          )}
          {isSun && fv.spectralType && <Row k="Spectral type" v={fv.spectralType} />}
          {isSun && fv.luminosityW != null && (
            <Row k="Luminosity" v={`${fmtSci(fv.luminosityW, 4)} W`} />
          )}
          {isSun && fv.apparentVisualMagnitude != null && (
            <Row k="Apparent magnitude" v={fmtSig(fv.apparentVisualMagnitude, 4)} />
          )}
          {isSun && fv.absoluteMagnitude != null && (
            <Row k="Absolute magnitude" v={fmtSig(fv.absoluteMagnitude, 3)} />
          )}
          {isSun && fv.obliquityToEclipticDeg != null && (
            <Row k="Obliquity to ecliptic" v={fmtDeg(fv.obliquityToEclipticDeg)} />
          )}
        </Section>
      )}

      {/* Orbital facts (planets, Sun-less) */}
      {planet && !isSun && (
        <Section title="Orbit">
          {fv?.semimajorAxisKm != null && (
            <Row
              k="Semi-major axis"
              v={`${fmtKm(fv.semimajorAxisKm)} · ${fmtAu(fv.semimajorAxisKm, 3)}`}
            />
          )}
          {fv?.siderealOrbitDays != null && (
            <Row k="Orbital period" v={fmtDays(fv.siderealOrbitDays)} />
          )}
          {fv?.obliquityDeg != null && (
            <Row k="Axial tilt" v={fmtDeg(fv.obliquityDeg)} />
          )}
          {planet.discovery && (
            <Row
              k="Discovered"
              v={[planet.discovery.discoverer, planet.discovery.date]
                .filter(Boolean)
                .join(", ")}
            />
          )}
        </Section>
      )}

      {/* Moons & rings */}
      {planet && (
        <Section title="Satellites & rings">
          {(() => {
            const fact = fv?.moonCountFactSheet;
            const cat = planet.moonCountJplCatalog;
            if (fact != null && cat != null && fact !== cat) {
              return (
                <Row
                  k="Moons"
                  v={`${fact} (NASA fact sheet) · ${cat} in JPL catalog`}
                />
              );
            }
            if (cat != null) return <Row k="Moons" v={`${cat} (JPL catalog)`} />;
            return null;
          })()}
          {fv?.ringSystem && ringNote(selectedId) && (
            <Row k="Ring system" v={ringNote(selectedId)!} small />
          )}
        </Section>
      )}

      {/* Moon details */}
      {moon && (
        <>
          {moon.physical && (
            <Section title="Physical facts">
              {moon.physical.radiusKm != null && (
                <Row k="Radius" v={fmtKm(moon.physical.radiusKm)} />
              )}
              {moon.physical.densityG_cm3 != null && (
                <Row
                  k="Density"
                  v={`${fmtSig(moon.physical.densityG_cm3, 4)} g/cm³`}
                />
              )}
              {moon.physical.gmKm3S2 != null && (
                <Row
                  k="GM"
                  v={`${fmtSci(moon.physical.gmKm3S2, 4)} km³/s²`}
                />
              )}
            </Section>
          )}
          {moon.orbit && (
            <Section title="Orbit (Keplerian elements)">
              <Row
                k="Semi-major axis"
                v={
                  fmtKm(moon.orbit.aKm) +
                  (info.radiusKm && BODIES[info.parentId ?? ""]?.radiusKm
                    ? ` · ${(moon.orbit.aKm / (BODIES[info.parentId ?? ""]!.radiusKm ?? 1)).toFixed(1)} parent radii`
                    : "")
                }
              />
              <Row k="Eccentricity" v={moon.orbit.e.toFixed(4)} />
              <Row k="Inclination" v={fmtDeg(moon.orbit.incDeg)} />
              <Row k="Period" v={fmtDays(moon.orbit.periodDays)} />
              <Row k="Element epoch" v={moon.orbit.epochRaw} small />
              {moon.orbit.apsisYears != null && (
                <Row
                  k="Periapsis precession"
                  v={`${fmtSig(moon.orbit.apsisYears, 3)} yr`}
                />
              )}
              {moon.orbit.nodeYears != null && (
                <Row
                  k="Node precession"
                  v={`${fmtSig(moon.orbit.nodeYears, 3)} yr`}
                />
              )}
              <Row k="Orbit frame" v={moon.orbit.frame} small />
              {moon.orbit.ref && <Row k="Source" v={moon.orbit.ref} small />}
            </Section>
          )}
          {(moon.iauRomanNumeral || moon.code) && (
            <Section title="Designations">
              {moon.iauRomanNumeral && (
                <Row k="IAU numeral" v={moon.iauRomanNumeral} />
              )}
              {moon.code && <Row k="JPL catalog code" v={moon.code} />}
              {moon.provisionalDesignation && (
                <Row k="Provisional designation" v={moon.provisionalDesignation} />
              )}
            </Section>
          )}
          {moon.discovery && (
            <Section title="Discovery">
              <Row
                k="Discovered"
                v={`${moon.discovery.year}${moon.discovery.discoverer ? ` — ${moon.discovery.discoverer}` : ""}`}
              />
              {moon.discovery.ref && (
                <Row k="Source" v={moon.discovery.ref} small />
              )}
            </Section>
          )}
          {moon.orbit == null && (
            <div className="panel-hint">
              No published orbit for this body in the catalog — it is listed
              but not positioned in the scene.
            </div>
          )}
        </>
      )}

      <details className="sources">
        <summary>Sources</summary>
        <ul>
          {catalog.meta.sources.map((u) => (
            <li key={u}>
              <a href={u} target="_blank" rel="noreferrer">
                {u}
              </a>
            </li>
          ))}
        </ul>
      </details>
    </aside>
  );
}