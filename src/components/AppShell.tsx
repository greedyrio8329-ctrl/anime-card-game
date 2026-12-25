"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Coins,
  Home,
  Layers3,
  PackageOpen,
  Play,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useApp } from "./AppProvider";
import CardInspectModal from "./CardInspectModal";

const navigation = [
  { href: "/", label: "Home", icon: Home },
  { href: "/battle", label: "Battle", icon: Play },
  { href: "/packs", label: "Packs", icon: PackageOpen },
  { href: "/decks", label: "Decks", icon: Layers3 },
] as const;

export default function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const {
    hydrated,
    collection,
    settings,
    setSettings,
    audio,
    inspectRequest,
    closeInspect,
  } = useApp();
  const [menuOpen, setMenuOpen] = useState(false);
  const battle = pathname.startsWith("/battle");
  const title = pathname === "/";
  const immersive = battle || title;

  useEffect(() => {
    const unlock = () => void audio.unlock();
    window.addEventListener("pointerdown", unlock, { once: true });
    window.addEventListener("keydown", unlock, { once: true });
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, [audio]);

  useEffect(() => setMenuOpen(false), [pathname]);

  return (
    <div className={`app-shell ${battle ? "battle-shell" : ""} ${title ? "title-shell" : ""}`}>
      {!immersive && (
        <header className="site-header">
          <div className="header-main">
            <Link href="/" className="brand" aria-label="Inkbound home">
              <span className="brand-mark" aria-hidden="true">墨</span>
              <span><strong>INKBOUND</strong><small>ANIME TCG / TABLETOP ENGINE</small></span>
            </Link>
            <div className="header-actions">
              <span className="coin-pill" title="Coin balance"><Coins size={15} /><strong>{hydrated ? collection.coins.toLocaleString("en-US") : "—"}</strong><span>COINS</span></span>
              <button
                type="button"
                className="icon-button header-audio-button"
                aria-label={settings.muted ? "Unmute sound" : "Mute sound"}
                onClick={() => {
                  const muted = !settings.muted;
                  // Apply the new mute state before unlocking so the first
                  // gesture cannot produce a brief BGM blip while muting.
                  audio.setMuted(muted);
                  if (!muted) void audio.unlock();
                  setSettings((current) => ({ ...current, muted }));
                }}
              >
                {settings.muted ? <VolumeX size={17} /> : <Volume2 size={17} />}
              </button>
              <label className="header-volume" title="Audio volume">
                <span className="sr-only">Audio volume</span>
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.05"
                  value={settings.volume}
                  aria-label="Audio volume"
                  onChange={(event) => setSettings((current) => ({ ...current, volume: Number(event.target.value) }))}
                  onPointerDown={() => void audio.unlock()}
                />
              </label>
              <button type="button" className="mobile-menu-button" onClick={() => setMenuOpen((open) => !open)} aria-expanded={menuOpen} aria-label="Toggle navigation">
                <span /><span /><span />
              </button>
            </div>
          </div>
          <nav className={`main-nav ${menuOpen ? "is-open" : ""}`} aria-label="Main navigation">
            {navigation.map((item) => {
              const Icon = item.icon;
              const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
              return (
                <Link key={item.href} href={item.href} className={`nav-link ${active ? "is-active" : ""}`} aria-current={active ? "page" : undefined}>
                  <Icon size={15} /><span>{item.label}</span>
                </Link>
              );
            })}
            <span className="nav-mode-label">{collection.allCardsUnlocked ? "TEST MODE / ALL CARDS" : "COLLECTION MODE"}</span>
          </nav>
        </header>
      )}
      <main className={immersive ? "app-main immersive-main" : "app-main"}>{children}</main>
      {!immersive && <footer className="site-footer"><span>INKBOUND / CORE BATTLE</span><span>Deterministic engine · local collection · app BGM + layered Web Audio foley</span></footer>}
      <CardInspectModal request={inspectRequest} onClose={closeInspect} />
    </div>
  );
}
