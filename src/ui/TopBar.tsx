"use client";

import { useStore } from "../store";

const SCALE_STEPS = [1, 2, 5, 10, 20, 35, 50];

export default function TopBar() {
  const radiusScale = useStore((s) => s.radiusScale);
  const showOrbits = useStore((s) => s.showOrbits);
  const showLabels = useStore((s) => s.showLabels);
  const shadowsEnabled = useStore((s) => s.shadowsEnabled);
  const explorerOpen = useStore((s) => s.explorerOpen);
  const setMode = useStore((s) => s.setMode);
  const setRadiusScale = useStore((s) => s.setRadiusScale);
  const toggleOrbits = useStore((s) => s.toggleOrbits);
  const toggleLabels = useStore((s) => s.toggleLabels);
  const toggleShadows = useStore((s) => s.toggleShadows);
  const setAboutOpen = useStore((s) => s.setAboutOpen);
  const toggleExplorer = useStore((s) => s.toggleExplorer);

  const trueMode = radiusScale <= 1;
  let stepIdx = SCALE_STEPS.indexOf(radiusScale);
  if (stepIdx < 0) {
    stepIdx = SCALE_STEPS.reduce(
      (best, v, i) =>
        Math.abs(v - radiusScale) < Math.abs(SCALE_STEPS[best] - radiusScale)
          ? i
          : best,
      0,
    );
  }

  return (
    <header className="topbar">
      <div className="brand">
        <span className="brand-title">Solar System Explorer</span>
        <span className="brand-sub">JPL approximate positions · NASA fact-sheet data</span>
      </div>

      <div className="topbar-group">
        <div className="seg" role="group" aria-label="Scale mode">
          <button
            type="button"
            className={trueMode ? "seg-btn on" : "seg-btn"}
            onClick={() => setMode("true")}
            title="Bodies at true relative scale (radius ×1)"
          >
            True scale
          </button>
          <button
            type="button"
            className={!trueMode ? "seg-btn on" : "seg-btn"}
            onClick={() => setMode("explore")}
            title="Exaggerate body radii for visibility; distances stay to scale"
          >
            Exploration
          </button>
        </div>
        <label className="slider-label">
          <span className="slider-value mono">radius ×{radiusScale}</span>
          <input
            type="range"
            min={0}
            max={SCALE_STEPS.length - 1}
            step={1}
            value={stepIdx}
            onChange={(e) =>
              setRadiusScale(SCALE_STEPS[Number(e.target.value)])
            }
            aria-label="Body radius exaggeration"
          />
        </label>
      </div>

      <div className="topbar-group">
        <button
          type="button"
          className={showOrbits ? "tgl on" : "tgl"}
          onClick={toggleOrbits}
        >
          Orbits
        </button>
        <button
          type="button"
          className={showLabels ? "tgl on" : "tgl"}
          onClick={toggleLabels}
        >
          Labels
        </button>
        <button
          type="button"
          className={shadowsEnabled ? "tgl on" : "tgl"}
          onClick={toggleShadows}
          title="Shadows and eclipses are rendered when focused on a planet system"
        >
          Shadows
        </button>
        <button type="button" className="tgl" onClick={toggleExplorer}>
          {explorerOpen ? "Hide tree" : "Show tree"}
        </button>
        <button
          type="button"
          className="tgl"
          onClick={() => setAboutOpen(true)}
        >
          About
        </button>
      </div>
    </header>
  );
}