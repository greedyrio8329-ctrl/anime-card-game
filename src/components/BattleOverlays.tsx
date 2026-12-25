"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  ArrowRight,
  Coins,
  PackageOpen,
  RotateCcw,
  ScrollText,
  Swords,
  X,
} from "lucide-react";
import type { BattleEvent, PlayerId } from "../engine/types";
import type { BattleLogEntry } from "../lib/appTypes";
import { battleEventLabel } from "../lib/battleText";

export function DamagePop({ amount, eventKey, healing = false }: { amount: number; eventKey: string; healing?: boolean }) {
  const reduceMotion = useReducedMotion();
  return (
    <motion.span
      key={eventKey}
      className={`damage-pop ${healing ? "is-healing" : ""}`}
      initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.75 }}
      animate={reduceMotion ? { opacity: 1 } : { opacity: [0, 1, 1, 0], y: [12, -4, -22, -42], scale: [0.75, 1.12, 1, 0.94] }}
      exit={{ opacity: 0 }}
      transition={{ duration: reduceMotion ? 0.2 : 0.72, times: [0, 0.18, 0.65, 1] }}
    >
      {healing ? "+" : "−"}{amount.toLocaleString("en-US")}
    </motion.span>
  );
}

export function CutInBanner({
  eventKey,
  sourceName,
  abilityName,
  player,
}: {
  eventKey: string;
  sourceName: string;
  abilityName: string;
  player: PlayerId;
}) {
  const reduceMotion = useReducedMotion();
  return (
    <motion.div
      key={eventKey}
      className={`ability-cutin ${player === 0 ? "is-player" : "is-opponent"}`}
      initial={reduceMotion ? { opacity: 0 } : { opacity: 0, x: player === 0 ? -90 : 90 }}
      animate={{ opacity: [0, 1, 1, 0], x: 0 }}
      exit={{ opacity: 0 }}
      transition={{ duration: reduceMotion ? 0.2 : 0.55, times: [0, 0.12, 0.78, 1] }}
      role="status"
    >
      <div className="cutin-speed-lines" aria-hidden="true">{Array.from({ length: 9 }, (_, index) => <span key={index} />)}</div>
      <span className="cutin-kicker">{player === 0 ? "PLAYER SIGNATURE" : "AI SIGNATURE"}</span>
      <strong>{sourceName}</strong>
      <span className="cutin-ability">{abilityName}</span>
    </motion.div>
  );
}

export function BattleLogDrawer({
  open,
  onClose,
  entries,
}: {
  open: boolean;
  onClose: () => void;
  entries: BattleLogEntry[];
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (open && scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [entries, open]);
  return (
    <AnimatePresence>
      {open && (
        <div className="log-layer" role="presentation">
          <motion.button type="button" className="log-backdrop" aria-label="Close battle log" onClick={onClose} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />
          <motion.aside
            className="battle-log-drawer"
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", stiffness: 380, damping: 34 }}
            aria-label="Battle log"
          >
            <div className="log-header"><div><ScrollText size={18} /><span><strong>Battle log</strong><small>EXACT EVENT HISTORY</small></span></div><button type="button" className="icon-button" onClick={onClose} aria-label="Close battle log"><X size={18} /></button></div>
            <div className="log-list" ref={scrollRef}>
              {entries.length === 0 ? <p className="log-empty">The first event will appear here.</p> : entries.map((entry) => (
                <div className="log-entry" key={entry.id}>
                  <span className="log-turn">T{entry.turn}</span>
                  <div><span className="log-event-type">{battleEventLabel(entry.event)}</span><p>{entry.description}</p></div>
                </div>
              ))}
            </div>
            <div className="log-footer">{entries.length} EVENTS RECORDED</div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}

export function GameOverOverlay({
  winner,
  turns,
  eventCount,
  reward,
  onRematch,
}: {
  winner: PlayerId | "DRAW";
  turns: number;
  eventCount: number;
  reward: number;
  onRematch: () => void;
}) {
  const reduceMotion = useReducedMotion();
  const won = winner === 0;
  const title = winner === "DRAW" ? "DRAW" : won ? "VICTORY" : "DEFEAT";
  const outcome = winner === "DRAW" ? "DRAW" : won ? "WIN" : "LOSS";
  return (
    <motion.div className="game-over-layer" initial={{ opacity: 0 }} animate={{ opacity: 1 }} role="dialog" aria-modal="true" aria-label={title}>
      <motion.div className="game-over-panel" initial={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.88, rotate: -3 }} animate={{ opacity: 1, scale: 1, rotate: 0 }} transition={{ type: "spring", stiffness: 240, damping: 20 }}>
        <div className="game-over-ink" aria-hidden="true" />
        <span className="eyebrow">MATCH COMPLETE / TABLE RECORD</span>
        <div className={`result-stamp result-${outcome.toLowerCase()}`}>{title}</div>
        <h2>{winner === "DRAW" ? "Both leaders fall." : won ? "The table is yours." : "The ink runs red."}</h2>
        <p>{winner === "DRAW" ? "Neither leader leaves the field standing." : won ? "Your line held. Your hit landed. The local AI yields the table." : "The local AI takes this round. Rebuild your curve and answer back."}</p>
        <div className="reward-breakdown"><Coins size={20} /><span>COIN REWARD</span><strong>+{reward}</strong><small>{outcome} BONUS · SAVED LOCALLY</small></div>
        <div className="match-stats"><div><span>TURNS</span><strong>{turns}</strong></div><div><span>EVENTS</span><strong>{eventCount}</strong></div><div><span>RESULT</span><strong>{outcome}</strong></div></div>
        <div className="game-over-actions">
          <button type="button" className="button button-primary" onClick={onRematch}><RotateCcw size={16} /> Rematch</button>
          <Link href="/packs" className="button button-secondary"><PackageOpen size={16} /> Open Packs</Link>
          <Link href="/decks" className="button button-ghost">Deck Builder <ArrowRight size={15} /></Link>
        </div>
        <span className="game-over-footnote"><Swords size={13} /> Reward is applied once per completed match</span>
      </motion.div>
    </motion.div>
  );
}

export type { BattleEvent };
