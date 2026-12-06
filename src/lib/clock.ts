import { jdFromDate } from "./ephemeris";

/**
 * Mutable simulation clock (Julian date).
 *
 * Deliberately lives outside React/zustand: the render loop advances it at
 * display rate, while UI components poll it a few times per second. Keeping
 * it out of React state avoids a re-render per animation frame.
 */
export const simClock = {
  jd: jdFromDate(new Date()),
};

export function resetClockToNow(): void {
  simClock.jd = jdFromDate(new Date());
}

/** Set the clock to 12:00 UTC of a civil date (backing the date input). */
export function setClockToCivilDate(
  year: number,
  month: number,
  day: number,
): void {
  simClock.jd = jdFromDate(new Date(Date.UTC(year, month - 1, day, 12, 0, 0)));
}