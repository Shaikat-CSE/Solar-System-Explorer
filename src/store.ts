import { create } from "zustand";

/**
 * UI-level state only. The render loop reads these values through
 * `useStore.getState()` inside `useFrame` — nothing here changes per frame,
 * so no React component re-renders because of the passage of time.
 */
export interface ExplorerState {
  /** Body the camera is centered on / following. */
  focusId: string;
  /** Body selected in the info panel. */
  selectedId: string | null;
  playing: boolean;
  /** +1 forward, −1 reverse. */
  direction: 1 | -1;
  /** Simulation speed in days of ephemeris time per real second. */
  speedDps: number;
  /** Uniform radius exaggeration applied to every body (distances stay true). */
  radiusScale: number;
  /** Remembered exploration scale so "True scale" ↔ "Exploration" can toggle. */
  lastExploreScale: number;
  showOrbits: boolean;
  showLabels: boolean;
  shadowsEnabled: boolean;
  aboutOpen: boolean;
  explorerOpen: boolean;

  setFocus: (id: string) => void;
  select: (id: string | null) => void;
  selectAndFocus: (id: string) => void;
  setPlaying: (p: boolean) => void;
  togglePlaying: () => void;
  setDirection: (d: 1 | -1) => void;
  toggleDirection: () => void;
  setSpeed: (dps: number) => void;
  setRadiusScale: (s: number) => void;
  setMode: (mode: "true" | "explore") => void;
  toggleOrbits: () => void;
  toggleLabels: () => void;
  toggleShadows: () => void;
  setAboutOpen: (o: boolean) => void;
  toggleExplorer: () => void;
}

export const useStore = create<ExplorerState>((set) => ({
  focusId: "sun",
  selectedId: "earth",
  playing: true,
  direction: 1,
  speedDps: 1,
  radiusScale: 20,
  lastExploreScale: 20,
  showOrbits: true,
  showLabels: true,
  shadowsEnabled: true,
  aboutOpen: false,
  explorerOpen: true,

  setFocus: (id) => set({ focusId: id }),
  select: (id) => set({ selectedId: id }),
  selectAndFocus: (id) => set({ selectedId: id, focusId: id }),
  setPlaying: (p) => set({ playing: p }),
  togglePlaying: () => set((s) => ({ playing: !s.playing })),
  setDirection: (d) => set({ direction: d }),
  toggleDirection: () =>
    set((s) => ({ direction: s.direction === 1 ? -1 : 1 })),
  setSpeed: (dps) => set({ speedDps: dps }),
  setRadiusScale: (scale) =>
    set({
      radiusScale: scale,
      ...(scale > 1 ? { lastExploreScale: scale } : {}),
    }),
  setMode: (mode) =>
    set((s) =>
      mode === "true"
        ? { radiusScale: 1 }
        : { radiusScale: s.lastExploreScale },
    ),
  toggleOrbits: () => set((s) => ({ showOrbits: !s.showOrbits })),
  toggleLabels: () => set((s) => ({ showLabels: !s.showLabels })),
  toggleShadows: () => set((s) => ({ shadowsEnabled: !s.shadowsEnabled })),
  setAboutOpen: (o) => set({ aboutOpen: o }),
  toggleExplorer: () => set((s) => ({ explorerOpen: !s.explorerOpen })),
}));