"use client";

import { useEffect, useRef, useState } from "react";
import { resetClockToNow, setClockToCivilDate, simClock } from "../lib/clock";
import { formatJD, table1Status } from "../lib/ephemeris";
import { useStore } from "../store";

const SPEEDS: { label: string; dps: number }[] = [
  { label: "Real time", dps: 1 / 86_400 },
  { label: "1 min / s", dps: 1 / 1440 },
  { label: "1 hour / s", dps: 1 / 24 },
  { label: "1 day / s", dps: 1 },
  { label: "1 week / s", dps: 7 },
  { label: "1 month / s", dps: 30.4375 },
  { label: "1 year / s", dps: 365.25 },
];

const JD_EPOCH_MS = 2_440_587.5;

function jdToDate(jd: number): Date {
  return new Date((jd - JD_EPOCH_MS) * 86_400_000);
}

function dateInputValue(jd: number): string {
  const d = jdToDate(jd);
  if (Number.isNaN(d.getTime())) return "";
  return d.toISOString().slice(0, 10);
}

export default function TimeBar() {
  const playing = useStore((s) => s.playing);
  const direction = useStore((s) => s.direction);
  const speedDps = useStore((s) => s.speedDps);
  const togglePlaying = useStore((s) => s.togglePlaying);
  const toggleDirection = useStore((s) => s.toggleDirection);
  const setSpeed = useStore((s) => s.setSpeed);

  const [jd, setJd] = useState(0);
  const [dateVal, setDateVal] = useState("");
  const dateFocused = useRef(false);

  // First paint matches the server prerender (placeholders); the real clock
  // arrives one tick later, after hydration.
  useEffect(() => {
    setJd(simClock.jd);
    setDateVal(dateInputValue(simClock.jd));
  }, []);

  useEffect(() => {
    const id = setInterval(() => setJd(simClock.jd), 250);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!dateFocused.current && jd > 0) setDateVal(dateInputValue(jd));
  }, [jd]);

  const status = table1Status(jd);
  const speedLabel =
    SPEEDS.find((sp) => Math.abs(sp.dps - speedDps) / speedDps < 1e-9)?.label ??
    `${speedDps.toPrecision(3)} day/s`;

  return (
    <footer className="timebar">
      <div className="timebar-group">
        <button
          type="button"
          className="btn"
          onClick={togglePlaying}
          title="Space"
        >
          {playing ? "Pause" : "Play"}
        </button>
        <button
          type="button"
          className={direction === -1 ? "btn on" : "btn"}
          onClick={toggleDirection}
          title="Reverse time (R)"
        >
          {direction === 1 ? "Forward" : "Reverse"}
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => {
            resetClockToNow();
            setJd(simClock.jd);
            setDateVal(dateInputValue(simClock.jd));
          }}
          title="Jump to the current date (N)"
        >
          Now
        </button>
      </div>

      <div className="timebar-group">
        <label className="field">
          <span className="field-label">Date (UTC)</span>
          <input
            type="date"
            className="date-input"
            value={dateVal}
            onFocus={() => {
              dateFocused.current = true;
            }}
            onBlur={() => {
              dateFocused.current = false;
            }}
            onChange={(e) => {
              const v = e.target.value;
              setDateVal(v);
              const parts = v.split("-").map(Number);
              if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) {
                setClockToCivilDate(parts[0], parts[1], parts[2]);
                setJd(simClock.jd);
              }
            }}
          />
        </label>
        <label className="field">
          <span className="field-label">Speed</span>
          <select
            className="speed-select"
            value={String(speedDps)}
            onChange={(e) => setSpeed(Number(e.target.value))}
            title={speedLabel}
          >
            {SPEEDS.map((sp) => (
              <option key={sp.label} value={String(sp.dps)}>
                {sp.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="timebar-group timebar-readout">
        {jd > 0 && status !== "ok" && (
          <span className="warn-chip" title="Table 1 elements are fitted for 1800–2050; positions outside it are linear extrapolations.">
            extrapolated beyond 1800–2050 fit
          </span>
        )}
        <span className="mono jd-readout">
          JD {jd > 0 ? formatJD(jd) : "—"}
        </span>
      </div>
    </footer>
  );
}