/**
 * Mutable channel written by the render loop every frame and polled by React
 * components at a few Hz. Keeps per-frame astronomical values out of React
 * state (no re-render storms, no stale closures).
 */
export const liveData = {
  /** Current simulation Julian date. */
  jd: 0,
  /** Heliocentric distance, km — by planet id. */
  planetRkm: {} as Record<string, number>,
  /** Heliocentric speed (vis-viva), km/s — by planet id. */
  planetVks: {} as Record<string, number>,
  /** Distance from parent planet, km — by moon id. */
  moonRkm: {} as Record<string, number>,
  /** Orbital speed about the parent planet, km/s — by moon id. */
  moonVks: {} as Record<string, number>,
};