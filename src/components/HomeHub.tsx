"use client";

import Link from "next/link";
import { ArrowUpRight, Layers3, PackageOpen, Play } from "lucide-react";

export default function HomeHub() {
  return (
    <div className="title-screen" data-testid="title-screen">
      <div className="title-grid" aria-hidden="true" />
      <header className="title-brand"><span>INKBOUND</span><small>ANIME TCG / CORE BATTLE</small></header>
      <main className="title-center">
        <span className="title-kicker">16 CARDS · 2 LEADERS · ONE TABLE</span>
        <h1>INKBOUND</h1>
        <p>Read the field. Break the Guard. Make the hit land.</p>
        <Link href="/battle" className="play-now" data-testid="play-now">
          <Play size={28} fill="currentColor" />
          <span>PLAY NOW</span>
          <ArrowUpRight size={30} />
        </Link>
      </main>
      <nav className="title-links" aria-label="Game links">
        <Link href="/decks"><Layers3 size={15} /><span>DECKS</span><ArrowUpRight size={13} /></Link>
        <Link href="/packs"><PackageOpen size={15} /><span>PACKS — WIP</span><ArrowUpRight size={13} /></Link>
      </nav>
      <footer className="title-footer"><span>7,500 HP LEADERS</span><span>DETERMINISTIC ENGINE</span><span>LOCAL AI</span></footer>
    </div>
  );
}
