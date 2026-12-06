import { AU_KM } from "./catalog";

const SUPERSCRIPT: Record<string, string> = {
  "-": "⁻",
  "0": "⁰",
  "1": "¹",
  "2": "²",
  "3": "³",
  "4": "⁴",
  "5": "⁵",
  "6": "⁶",
  "7": "⁷",
  "8": "⁸",
  "9": "⁹",
};

export function superscript(n: number): string {
  return String(n)
    .split("")
    .map((c) => SUPERSCRIPT[c] ?? c)
    .join("");
}

const GROUPED = new Intl.NumberFormat("en-US");

/** Significant-figure formatting: plain decimals in a sane range, else sci. */
export function fmtSig(x: number, sig = 4): string {
  if (!Number.isFinite(x)) return "—";
  if (x === 0) return "0";
  const ax = Math.abs(x);
  if (ax >= 1e-3 && ax < 1e7) {
    const decimals = Math.max(0, sig - 1 - Math.floor(Math.log10(ax)));
    return x.toFixed(Math.min(decimals, 20));
  }
  return fmtSci(x, sig);
}

/** `1.303 × 10²²` style scientific notation with superscript exponent. */
export function fmtSci(x: number, sig = 4): string {
  if (!Number.isFinite(x) || x === 0) return "—";
  const exp = Math.floor(Math.log10(Math.abs(x)));
  const mantissa = x / Math.pow(10, exp);
  let e = exp;
  const d = Math.max(0, sig - 1);
  let m = mantissa.toFixed(d);
  if (parseFloat(m) >= 10) {
    m = (mantissa / 10).toFixed(d);
    e = exp + 1;
  }
  return `${m} × 10${superscript(e)}`;
}

/** Mass stored as multiples of 10²⁴ kg (NASA fact-sheet convention). */
export function fmtMass(mass10e24Kg: number): string {
  if (!Number.isFinite(mass10e24Kg)) return "—";
  const totalKg = mass10e24Kg * 1e24;
  if (totalKg === 0) return "0 kg";
  return `${fmtSci(totalKg, 4)} kg`;
}

export function fmtInt(km: number): string {
  if (!Number.isFinite(km)) return "—";
  return GROUPED.format(Math.round(km));
}

export function fmtKm(km: number): string {
  return `${fmtInt(km)} km`;
}

export function fmtAu(km: number, digits = 4): string {
  if (!Number.isFinite(km)) return "—";
  return `${(km / AU_KM).toFixed(digits)} AU`;
}

/** Sidereal rotation: hours for fast rotators, days for slow ones. */
export function fmtRotationHours(h: number): string {
  if (!Number.isFinite(h)) return "—";
  const retrograde = h < 0;
  const a = Math.abs(h);
  const s = a < 100 ? `${a.toFixed(2)} h` : `${(a / 24).toFixed(2)} d`;
  return retrograde ? `${s} (retrograde)` : s;
}

export function fmtDays(d: number): string {
  if (!Number.isFinite(d)) return "—";
  if (d < 1) return `${(d * 24).toFixed(2)} h`;
  if (d < 400) return `${d.toFixed(d < 10 ? 3 : 1)} d`;
  return `${(d / 365.25).toFixed(2)} yr`;
}

export function fmtDeg(x: number, digits = 2): string {
  if (!Number.isFinite(x)) return "—";
  return `${x.toFixed(digits)}°`;
}

export function fmtSpeed(kms: number): string {
  if (!Number.isFinite(kms)) return "—";
  return `${kms.toFixed(kms < 10 ? 3 : 2)} km/s`;
}

/** Light travel time over a distance, humanized. */
export function fmtLightTime(km: number): string {
  if (!Number.isFinite(km) || km <= 0) return "—";
  const minutes = km / 299_792.458 / 60;
  if (minutes < 90) return `${minutes.toFixed(1)} min`;
  return `${(minutes / 60).toFixed(2)} h`;
}

/** Distance with an AU companion, e.g. "149.6M km · 1.000 AU". */
export function fmtDistancePair(km: number): string {
  if (!Number.isFinite(km)) return "—";
  const au = km / AU_KM;
  return `${(km / 1e6).toFixed(2)} × 10⁶ km · ${au.toFixed(4)} AU`;
}