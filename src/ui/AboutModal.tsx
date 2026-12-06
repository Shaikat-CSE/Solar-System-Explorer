"use client";

import { catalog } from "../lib/catalog";
import { useStore } from "../store";

export default function AboutModal() {
  const aboutOpen = useStore((s) => s.aboutOpen);
  const setAboutOpen = useStore((s) => s.setAboutOpen);
  if (!aboutOpen) return null;

  return (
    <div className="modal-backdrop" onClick={() => setAboutOpen(false)}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label="About this explorer"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-head">
          <span className="panel-title">About this explorer</span>
          <button
            type="button"
            className="btn tiny"
            onClick={() => setAboutOpen(false)}
          >
            Close
          </button>
        </div>
        <div className="modal-body">
          <p>
            A 3D orrery of the Sun, eight planets, Pluto and all 461 moons in
            the JPL catalog. Every number shown comes from the cited NASA/JPL
            sources compiled into the bundled catalog; nothing is invented.
            Distances are always true to scale — only body <em>radii</em> can
            be exaggerated (see conventions).
          </p>

          <h3>Positions &amp; motion</h3>
          <ul>
            <li>
              Planet positions use JPL &ldquo;Approximate Positions of the
              Planets&rdquo; Table 1 Keplerian elements (Standish &amp;
              Williams), fitted for 1800–2050 AD. Dates outside that window
              are linear extrapolations of the same elements and degrade
              gradually; the time bar warns when that happens.
            </li>
            <li>
              Earth is propagated as the Earth–Moon Barycenter (EM Bary), as
              published by JPL; the Moon orbits the barycenter.
            </li>
            <li>
              Moon orbits are two-body Keplerian elements from JPL&apos;s
              satellite ephemeris pages, each with its own epoch, inclination
              and node measured in that moon&apos;s orbit frame (defined by
              the satellite&apos;s pole), plus apsidal and nodal
              precession rates where published.
            </li>
            <li>
              Rotation axes and obliquities are real (IAU pole directions);
              spin <em>phase</em> is arbitrary (J2000 prime meridian), and
              tidal-lock orientation of moons is correspondingly arbitrary.
            </li>
          </ul>

          <h3>Rendering conventions</h3>
          <ul>
            <li>
              In Exploration mode every body radius is multiplied by one
              uniform factor (distances are never scaled). The Sun is capped
              at ×40 so it does not swallow the inner system.
            </li>
            <li>
              Bodies too small to see are drawn as fixed-size dots; click or
              double-click them like any other body.
            </li>
            <li>
              Planet colors are illustrative approximations: the giants carry
              schematic latitude bands and the rocky/icy worlds a
              procedurally generated (seeded noise) mottling — Earth&apos;s
              oceans, landmasses and polar caps as well as the starfield are
              stylized, not mapped imagery.
            </li>
            <li>
              Orbit lines fade comet-tail style behind each body; the
              brightest point marks where the body is on its orbit right now.
            </li>
            <li>
              Saturn&apos;s rings (D–A with the Cassini Division) and
              Jupiter&apos;s main ring are rendered from published radii;
              Uranus&apos; and Neptune&apos;s rings are noted in the
              info panel but not rendered because their dimensions are not in
              the catalog.
            </li>
            <li>
              Shadows and eclipses are computed when the camera is focused on
              a planet system (sun-aligned directional light); in the
              wide-angle overview the Sun&apos;s point light is used
              instead.
            </li>
          </ul>

          <h3>Keyboard</h3>
          <ul>
            <li><span className="mono">Space</span> — play / pause</li>
            <li><span className="mono">N</span> — jump to now</li>
            <li><span className="mono">R</span> — reverse / forward</li>
            <li><span className="mono">Esc</span> — close this dialog</li>
          </ul>

          <h3>Method notes (from the catalog build)</h3>
          <ul>
            {catalog.meta.notes.map((n, i) => (
              <li key={i}>{n}</li>
            ))}
          </ul>

          <h3>Sources</h3>
          <ul className="sources-list">
            {catalog.meta.sources.map((u) => (
              <li key={u}>
                <a href={u} target="_blank" rel="noreferrer">
                  {u}
                </a>
              </li>
            ))}
          </ul>
          <p className="modal-foot mono">
            Catalog generated {catalog.meta.generated} by {catalog.meta.generator}.
          </p>
        </div>
      </div>
    </div>
  );
}