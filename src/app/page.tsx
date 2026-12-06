"use client";

import dynamic from "next/dynamic";
import { useEffect } from "react";
import TopBar from "../ui/TopBar";
import TimeBar from "../ui/TimeBar";
import ExplorerPanel from "../ui/ExplorerPanel";
import InfoPanel from "../ui/InfoPanel";
import AboutModal from "../ui/AboutModal";
import { useStore } from "../store";
import { resetClockToNow } from "../lib/clock";

const SolarSystemView = dynamic(() => import("../scene/SolarSystemView"), {
  ssr: false,
  loading: () => <div className="scene-loading mono">Loading scene…</div>,
});

export default function Home() {
  const togglePlaying = useStore((s) => s.togglePlaying);
  const toggleDirection = useStore((s) => s.toggleDirection);
  const setAboutOpen = useStore((s) => s.setAboutOpen);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (
        t &&
        (t.tagName === "INPUT" ||
          t.tagName === "SELECT" ||
          t.tagName === "TEXTAREA" ||
          t.isContentEditable)
      ) {
        return;
      }
      if (e.code === "Space") {
        e.preventDefault();
        togglePlaying();
      } else if (e.key === "n" || e.key === "N") {
        resetClockToNow();
      } else if (e.key === "r" || e.key === "R") {
        toggleDirection();
      } else if (e.key === "Escape") {
        setAboutOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [togglePlaying, toggleDirection, setAboutOpen]);

  return (
    <div className="app">
      <TopBar />
      <div className="scene-area">
        <SolarSystemView />
        <ExplorerPanel />
        <InfoPanel />
      </div>
      <TimeBar />
      <AboutModal />
    </div>
  );
}