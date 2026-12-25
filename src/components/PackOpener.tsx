"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type CSSProperties,
} from "react";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  ArrowRight,
  Check,
  Coins,
  Info,
  Layers3,
  LockKeyhole,
  PackageOpen,
  Plus,
  RotateCcw,
  Sparkles,
  Unlock,
  Zap,
} from "lucide-react";
import {
  openPack,
  PACK_COST,
  purchasePack,
  type PackPull,
} from "../engine/economy";
import type { Card } from "../engine/types";
import { useApp } from "./AppProvider";
import TcgCard from "./TcgCard";

type PackPhase = "sealed" | "ripping" | "stack" | "reveal" | "summary";

interface PointerStart {
  x: number;
  y: number;
}

const phaseLabels = ["Seal", "Rip", "Stack", "Reveal", "Collection"];

function PackCardBack({ index, small = false }: { index: number; small?: boolean }) {
  return (
    <div className={`pack-card-back ${small ? "is-small" : ""}`} data-card-index={index} aria-label="Face-down card">
      <div className="pack-back-frame"><span className="pack-back-kanji">墨</span><strong>INKBOUND</strong><small>ANIME TCG</small><i /></div>
    </div>
  );
}

function paperBurst() {
  return Array.from({ length: 12 }, (_, index) => <span key={index} style={{ "--burst-index": index } as CSSProperties} />);
}

export default function PackOpener() {
  const {
    hydrated,
    collection,
    updateCollection,
    settings,
    audio,
    openInspect,
    resetProgress,
  } = useApp();
  const reduceMotion = useReducedMotion();
  const [phase, setPhase] = useState<PackPhase>("sealed");
  const [pulls, setPulls] = useState<PackPull[]>([]);
  const [newFlags, setNewFlags] = useState<Record<number, boolean>>({});
  const [revealedCount, setRevealedCount] = useState(0);
  const [spotlight, setSpotlight] = useState<PackPull | null>(null);
  const [revealNonce, setRevealNonce] = useState(0);
  const [anticipating, setAnticipating] = useState(false);
  const [impactFrame, setImpactFrame] = useState(false);
  const [shaking, setShaking] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [ripProgress, setRipProgress] = useState(0);
  const seedRef = useRef(0x9e3779b9);
  const pointerRef = useRef<PointerStart | null>(null);
  const suppressPackClickRef = useRef(false);
  const timersRef = useRef<number[]>([]);
  const startingRef = useRef(false);
  const revealLockRef = useRef(false);
  const speed = settings.fastAnimations ? 1.5 : 1;

  // A numeric seed is advanced locally; the engine remains the only source of
  // pack randomness and the same seed always produces the same five pulls.

  const later = useCallback((callback: () => void, milliseconds: number) => {
    const timer = window.setTimeout(() => {
      timersRef.current = timersRef.current.filter((item) => item !== timer);
      callback();
    }, milliseconds / speed);
    timersRef.current.push(timer);
  }, [speed]);

  const clearTimers = useCallback(() => {
    for (const timer of timersRef.current) window.clearTimeout(timer);
    timersRef.current = [];
    revealLockRef.current = false;
    setAnticipating(false);
  }, []);

  useEffect(() => clearTimers, [clearTimers]);

  const nextSeed = useCallback(() => {
    seedRef.current = (seedRef.current + 0x6d2b79f5) >>> 0;
    return seedRef.current;
  }, []);

  const preparePulls = useCallback((nextPulls: PackPull[], ownedBefore: Record<string, number>) => {
    const ordered = [...nextPulls].sort((a, b) => a.tier - b.tier || a.pullIndex - b.pullIndex);
    const seen = new Set<string>();
    const flags: Record<number, boolean> = {};
    for (const pull of ordered) {
      flags[pull.pullIndex] = !seen.has(pull.cardId) && (ownedBefore[pull.cardId] ?? 0) === 0;
      seen.add(pull.cardId);
    }
    setPulls(ordered);
    setNewFlags(flags);
    setRevealedCount(0);
    setSpotlight(null);
    setRevealNonce(0);
    setImpactFrame(false);
    setMessage(null);
    setPhase("ripping");
    void audio.play("pack_rip");
    later(() => {
      setPhase("stack");
      void audio.play("card_slide");
      later(() => setPhase("reveal"), 650);
    }, 480);
  }, [audio, later]);

  const beginPack = useCallback((free: boolean) => {
    if (startingRef.current || (phase !== "sealed" && phase !== "summary")) return;
    startingRef.current = true;
    clearTimers();
    const seed = nextSeed();
    if (free) {
      const nextPulls = openPack(seed);
      const ownedBefore = { ...collection.ownedCards };
      updateCollection((current) => {
        const ownedCards = { ...current.ownedCards };
        for (const pull of nextPulls) ownedCards[pull.cardId] = (ownedCards[pull.cardId] ?? 0) + 1;
        return { ...current, ownedCards, totalPacksOpened: current.totalPacksOpened + 1 };
      });
      preparePulls(nextPulls, ownedBefore);
    } else {
      const purchase = purchasePack(collection, seed);
      if (!purchase.purchased) {
        setMessage(`Not enough coins. A pack costs ${PACK_COST}; win a battle or use Test Mode.`);
        startingRef.current = false;
        return;
      }
      updateCollection(() => purchase.collection);
      preparePulls(purchase.pulls, collection.ownedCards);
    }
    startingRef.current = false;
  }, [phase, clearTimers, nextSeed, collection, updateCollection, preparePulls]);

  const playRevealSound = useCallback((pull: PackPull) => {
    if (pull.tier === 2) void audio.play("reveal_rare");
    else if (pull.tier === 3) void audio.play("reveal_legendary");
    else if (pull.tier === 4) void audio.play("reveal_god");
    else void audio.play("card_slide");
  }, [audio]);

  const completeReveal = useCallback((index: number) => {
    const pull = pulls[index];
    if (!pull) return;
    setAnticipating(false);
    setSpotlight(pull);
    setRevealedCount(index + 1);
    setRevealNonce((current) => current + 1);
    playRevealSound(pull);
    if (pull.tier >= 3) {
      setImpactFrame(true);
      setShaking(true);
      later(() => { setImpactFrame(false); setShaking(false); }, pull.tier === 4 ? 850 : 520);
    }
    later(() => { revealLockRef.current = false; }, pull.tier === 4 ? 1100 : pull.tier === 3 ? 650 : pull.tier === 2 ? 380 : 180);
    if (index === pulls.length - 1) later(() => setPhase("summary"), pull.tier === 4 ? 1100 : 750);
  }, [pulls, playRevealSound, later]);

  const revealNext = useCallback(() => {
    if (phase !== "reveal" || revealLockRef.current || revealedCount >= pulls.length) return;
    const index = revealedCount;
    const pull = pulls[index];
    if (!pull) return;
    revealLockRef.current = true;
    if (pull.tier === 4) {
      // God Grade has a real anticipation beat and no sound during the silence.
      setAnticipating(true);
      later(() => completeReveal(index), 400);
    } else {
      completeReveal(index);
    }
  }, [phase, revealedCount, pulls, later, completeReveal]);

  const revealAll = useCallback(() => {
    if (phase !== "reveal" || pulls.length === 0) return;
    clearTimers();
    const last = pulls[pulls.length - 1];
    if (!last) return;
    setRevealedCount(pulls.length);
    setSpotlight(last);
    setRevealNonce((current) => current + 1);
    setImpactFrame(last.tier >= 3);
    playRevealSound(last);
    later(() => { setPhase("summary"); setImpactFrame(false); }, last.tier === 4 ? 900 : 500);
  }, [phase, pulls, clearTimers, playRevealSound, later]);

  const resetPack = useCallback(() => {
    clearTimers();
    setPhase("sealed");
    setPulls([]);
    setNewFlags({});
    setRevealedCount(0);
    setSpotlight(null);
    setImpactFrame(false);
    setShaking(false);
    setRipProgress(0);
    setMessage(null);
    startingRef.current = false;
    suppressPackClickRef.current = false;
  }, [clearTimers]);

  const handleRipPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (phase !== "sealed") return;
    suppressPackClickRef.current = false;
    pointerRef.current = { x: event.clientX, y: event.clientY };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handleRipPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = pointerRef.current;
    if (!start || phase !== "sealed") return;
    const distance = Math.max(0, event.clientX - start.x) + Math.max(0, start.y - event.clientY) * 0.35;
    setRipProgress(Math.min(1, distance / 150));
  };

  const handleRipPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = pointerRef.current;
    pointerRef.current = null;
    if (!start || phase !== "sealed") return;
    const distance = Math.max(0, event.clientX - start.x) + Math.max(0, start.y - event.clientY) * 0.35;
    const dragged = Math.abs(event.clientX - start.x) + Math.abs(event.clientY - start.y) > 5;
    const shouldOpen = distance >= 55 || ripProgress >= 0.35;
    // A successful swipe opens on pointer-up; suppress its trailing click.
    // A short drag is also prevented from becoming an accidental purchase.
    suppressPackClickRef.current = dragged || shouldOpen;
    if (shouldOpen) beginPack(false);
    else setRipProgress(0);
  };

  const toggleTestMode = () => {
    updateCollection((current) => ({
      ...current,
      allCardsUnlocked: !current.allCardsUnlocked,
      unlockedAll: !current.allCardsUnlocked,
    }));
  };

  const currentPull = pulls[revealedCount];
  const highestTier = pulls.reduce((highest, pull) => Math.max(highest, pull.tier), 0);
  const summaryNewCount = pulls.filter((pull) => newFlags[pull.pullIndex]).length;

  if (!hydrated) {
    return <div className="pack-loading playmat"><PackageOpen className="spin" size={28} /><span>Opening the collection vault…</span></div>;
  }

  return (
    <div className="packs-page">
      <div className="page-heading pack-heading"><div><span className="eyebrow">COLLECTION VAULT / BOOSTER PIPELINE</span><h1>Rip. Reveal. <em>Remember.</em></h1><p>Five physical cards, ordered for the highest-tier finish. Every pull is saved to this browser.</p></div><div className="pack-balance"><Coins size={18} /><span>AVAILABLE BALANCE</span><strong>{collection.coins.toLocaleString("en-US")}</strong><small>{PACK_COST} COINS / PACK</small></div></div>

      <div className="pack-mode-bar">
        <div className="test-mode-copy"><span className={`mode-icon ${collection.allCardsUnlocked ? "is-unlocked" : ""}`}>{collection.allCardsUnlocked ? <Unlock size={16} /> : <LockKeyhole size={16} />}</span><div><strong>All Cards Unlocked <span>(Test Mode)</span></strong><small>{collection.allCardsUnlocked ? "Deck ownership checks are bypassed. Free test packs are enabled." : "Deck building checks your owned card counts."}</small></div></div>
        <button type="button" className={`mode-toggle ${collection.allCardsUnlocked ? "is-on" : ""}`} role="switch" aria-checked={collection.allCardsUnlocked} onClick={toggleTestMode}><span>{collection.allCardsUnlocked ? "ON" : "OFF"}</span><i><b /></i></button>
        <button type="button" className="button button-small button-ghost" onClick={() => { resetProgress(); resetPack(); setMessage("Local progress reset. Starter coins and Test Mode restored."); }}><RotateCcw size={14} /> Reset progress</button>
      </div>

      <div className="pack-stage playmat">
        <div className="pack-stage-top"><div className="stage-steps">{phaseLabels.map((label, index) => { const activeIndex = phase === "sealed" ? 0 : phase === "ripping" ? 1 : phase === "stack" ? 2 : phase === "reveal" ? 3 : 4; return <span key={label} className={`${index === activeIndex ? "is-active" : ""} ${index < activeIndex ? "is-done" : ""}`}><i>{index < activeIndex ? <Check size={11} /> : index + 1}</i>{label}</span>; })}</div><span className="pack-seed-label">DETERMINISTIC PULL / LOCAL RNG</span></div>

        <div className={`pack-stage-body ${shaking ? "is-shaking" : ""}`}>
          <AnimatePresence mode="wait">
            {(phase === "sealed" || phase === "ripping") && (
              <motion.div key="sealed-pack" className={`sealed-pack-wrap ${phase === "ripping" ? "is-ripping" : ""}`} initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -18 }}>
                <div className="pack-instruction"><span className="eyebrow">{phase === "ripping" ? "02 / RIP SEAL" : "01 / SEALED BOOSTER"}</span><h2>{phase === "ripping" ? "Tear along the perforation." : "Break the seal."}</h2><p>{phase === "ripping" ? "The wrapper is peeling away. Five cards are inside." : "Click the pack or swipe across the top seam to rip it open."}</p></div>
                <div
                  className="booster-pack"
                  style={{ "--rip-progress": ripProgress } as CSSProperties}
                  onPointerDown={handleRipPointerDown}
                  onPointerMove={handleRipPointerMove}
                  onPointerUp={handleRipPointerUp}
                  onPointerCancel={() => { pointerRef.current = null; suppressPackClickRef.current = false; setRipProgress(0); }}
                  onClick={() => {
                    if (suppressPackClickRef.current) {
                      suppressPackClickRef.current = false;
                      return;
                    }
                    beginPack(false);
                  }}
                  role="button"
                  tabIndex={0}
                  aria-label="Rip open booster pack"
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      beginPack(false);
                    }
                  }}
                >
                  <div className="booster-foil" />
                  <div className="booster-top-seam"><span /><i /><span /></div>
                  <div className="booster-brand"><span>墨</span><strong>INKBOUND</strong><small>SIGNATURE BOOSTER</small></div>
                  <div className="booster-art-lines" aria-hidden="true"><i /><i /><i /><i /></div>
                  <div className="booster-bottom"><span>5 CARDS</span><strong>01</strong><span>SERIES / PASS 2</span></div>
                  <div className="torn-strip" aria-hidden="true" />
                  {phase === "ripping" && <div className="paper-burst" aria-hidden="true">{paperBurst()}</div>}
                </div>
                <button type="button" className="button button-primary pack-rip-button" onClick={() => beginPack(false)} disabled={phase === "ripping"}><PackageOpen size={17} /> Rip pack · {PACK_COST} coins</button>
                {collection.allCardsUnlocked && <button type="button" className="button button-secondary" onClick={() => beginPack(true)} disabled={phase === "ripping"}><Zap size={16} /> Free Test Pack <span>DEV / TEST</span></button>}
              </motion.div>
            )}

            {phase === "stack" && (
              <motion.div key="card-stack" className="stack-stage" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                <div className="stack-copy"><span className="eyebrow">03 / FIVE CARD STACK</span><h2>The stack is live.</h2><p>Highest tier is placed last. Tap each card or reveal the whole stack.</p></div>
                <div className="card-stack-visual">{pulls.map((pull, index) => <motion.div key={pull.pullIndex} className="stack-card" initial={reduceMotion ? false : { x: 0, y: 35, rotate: 0, opacity: 0 }} animate={{ x: (index - 2) * 18, y: Math.abs(index - 2) * 5, rotate: (index - 2) * 4, opacity: 1 }} transition={{ delay: index * 0.09, type: "spring", stiffness: 260, damping: 23 }}><PackCardBack index={index} /></motion.div>)}</div>
                <div className="stack-loading-line"><span /></div>
              </motion.div>
            )}

            {(phase === "reveal" || phase === "summary") && (
              <motion.div key="reveal-stage" className="reveal-stage" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                {phase === "reveal" ? (
                  <>
                    <div className="reveal-heading"><div><span className="eyebrow">04 / TIER REVEAL</span><h2>{anticipating ? "Hold your breath." : spotlight ? spotlight.name : "Turn the first card."}</h2><p>{anticipating ? "God Grade anticipation · 0.4s silence" : `${revealedCount} of ${pulls.length} revealed · highest tier last`}</p></div><button type="button" className="button button-small button-secondary" onClick={revealAll} disabled={anticipating}>Reveal All <Sparkles size={14} /></button></div>
                    <div className="reveal-main">
                      <div className={`reveal-spotlight tier-${spotlight?.tier ?? currentPull?.tier ?? 1} ${impactFrame ? "has-impact-frame" : ""} ${anticipating ? "is-anticipating" : ""}`}>
                        {impactFrame && <div className="manga-impact-frame" aria-hidden="true"><span>Impact</span></div>}
                        {anticipating && <span className="hairline-cracks is-anticipation-cracks" aria-hidden="true"><i /><i /><i /></span>}
                        {impactFrame && spotlight?.tier === 4 && <span className="shatter-burst" aria-hidden="true">{Array.from({ length: 14 }, (_, index) => <i key={index} />)}</span>}
                        {spotlight && spotlight.tier === 4 && <div className="god-speed-lines" aria-hidden="true">{Array.from({ length: 20 }, (_, index) => <i key={index} />)}</div>}
                        {spotlight && spotlight.tier === 4 && <div className="god-embers" aria-hidden="true">{Array.from({ length: 10 }, (_, index) => <i key={index} />)}</div>}
                        <AnimatePresence mode="wait">
                          {spotlight ? (
                            <motion.div key={`${spotlight.pullIndex}-${revealNonce}`} className="reveal-card-motion" initial={reduceMotion ? { opacity: 0 } : { opacity: 0, rotateY: -95, scale: 0.82, y: 20 }} animate={{ opacity: 1, rotateY: 0, scale: 1, y: 0 }} exit={{ opacity: 0, rotateY: 35 }} transition={{ type: "spring", stiffness: spotlight.tier >= 3 ? 180 : 360, damping: spotlight.tier >= 3 ? 19 : 25 }}>
                              <TcgCard card={spotlight.card} size="xl" eagerImage onInspect={() => openInspect({ card: spotlight.card })} />
                              {spotlight.tier >= 2 && <span className="foil-sweep" aria-hidden="true" />}
                              {spotlight.tier === 4 && <span className="hairline-cracks" aria-hidden="true"><i /><i /><i /></span>}
                            </motion.div>
                          ) : (
                            <motion.button key="face-down" type="button" className="face-down-reveal" onClick={revealNext} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} aria-label="Reveal next card"><PackCardBack index={revealedCount} /><span><Plus size={18} /> TAP TO REVEAL</span></motion.button>
                          )}
                        </AnimatePresence>
                      </div>
                      <div className="reveal-side-panel">
                        <span className="eyebrow">PULL SEQUENCE</span>
                        <div className="reveal-sequence">{pulls.map((pull, index) => <button type="button" key={pull.pullIndex} className={`${index < revealedCount ? "is-revealed" : ""} ${spotlight?.pullIndex === pull.pullIndex ? "is-current" : ""}`} onClick={() => { if (index < revealedCount) setSpotlight(pull); }} disabled={index >= revealedCount}><span>{String(index + 1).padStart(2, "0")}</span><div><strong>{index < revealedCount ? pull.name : "Face down"}</strong><small>{index < revealedCount ? `${pull.rarity} / T${pull.tier}` : "Awaiting reveal"}</small></div>{index < revealedCount && <Check size={14} />}</button>)}</div>
                        {spotlight && revealedCount < pulls.length && <button type="button" className="button button-primary reveal-next-button" onClick={revealNext} disabled={anticipating}>{anticipating ? "Anticipation…" : "Reveal next card"}<ArrowRight size={16} /></button>}
                        {spotlight && revealedCount === pulls.length && <button type="button" className="button button-primary reveal-next-button" onClick={() => setPhase("summary")}>View collection <ArrowRight size={16} /></button>}
                        {!spotlight && <button type="button" className="button button-primary reveal-next-button" onClick={revealNext} disabled={anticipating}>Reveal first card <ArrowRight size={16} /></button>}
                      </div>
                    </div>
                    <div className="revealed-mini-tray">{pulls.slice(0, revealedCount).map((pull) => <button type="button" key={pull.pullIndex} onClick={() => setSpotlight(pull)} className={spotlight?.pullIndex === pull.pullIndex ? "is-current" : ""}><TcgCard card={pull.card} size="xs" showAbility={false} /><span className={newFlags[pull.pullIndex] ? "new-badge" : "duplicate-badge"}>{newFlags[pull.pullIndex] ? "NEW" : "DUP"}</span></button>)}</div>
                  </>
                ) : (
                  <div className="pack-summary">
                    <div className="summary-heading"><div><span className="eyebrow">05 / COLLECTION TRAY</span><h2>Five cards. One new story.</h2><p>{summaryNewCount} new {summaryNewCount === 1 ? "card" : "cards"} · {pulls.length - summaryNewCount} duplicates · highest tier T{highestTier}</p></div><span className="summary-stamp">PULL<br />COMPLETE</span></div>
                    <div className="summary-grid">{pulls.map((pull) => <div className="summary-card" key={pull.pullIndex}><TcgCard card={pull.card} size="md" onInspect={() => openInspect({ card: pull.card })} /><span className={newFlags[pull.pullIndex] ? "new-badge" : "duplicate-badge"}>{newFlags[pull.pullIndex] ? "NEW" : "DUPLICATE"}</span><div><strong>{pull.name}</strong><small>{pull.rarity} · T{pull.tier} · {pull.card.type}</small></div></div>)}</div>
                    <div className="summary-actions"><button type="button" className="button button-primary" onClick={resetPack}><RotateCcw size={16} /> Rip Another Pack</button><Link href="/decks" className="button button-secondary"><Layers3 size={16} /> Jump to Deck Builder <ArrowRight size={15} /></Link><Link href="/battle" className="button button-ghost">Battle <ArrowRight size={15} /></Link></div>
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
        <div className="pack-stage-footer"><span><Info size={13} /> Artwork uses local paths with manga-ink fallbacks until Pass 3.</span><span>{collection.totalPacksOpened} PACKS OPENED · {Object.keys(collection.ownedCards).length} UNIQUE CARDS</span></div>
      </div>
      <AnimatePresence>{message && <motion.div className="pack-message" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} role="status">{message}<button type="button" onClick={() => setMessage(null)} aria-label="Dismiss message">×</button></motion.div>}</AnimatePresence>
    </div>
  );
}

// Keep the card type import visible to asset-batching tools without introducing
// a second card registry into the UI layer.
export type { Card };
