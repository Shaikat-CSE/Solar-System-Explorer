import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Solar System Explorer",
  description:
    "3D orrery of the Sun, eight planets, Pluto and all 461 catalog moons. True-scale distances, JPL approximate positions, NASA fact-sheet data.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}