"use client";

import type { KeyboardEvent, ReactNode } from "react";
import { Layers3, Plus, Shield, Trash2, Zap } from "lucide-react";
import { getCardById } from "../data/cards";
import { getEffectiveAtk, getEffectiveMaxHp } from "../engine/rules";
import type {
  Card,
  DomainInstance,
  FighterInstance,
  PlayerState,
} from "../engine/types";
import { formatStat } from "../lib/cardModel";
import TcgCard from "./TcgCard";

export type Highlight = "valid" | "invalid" | "selected" | "guard" | null;

export function fighterVfxKey(side: 0 | 1, slot: number): string {
  return `${side}:fighter:${slot}`;
}

export function leaderVfxKey(side: 0 | 1): string {
  return `${side}:leader`;
}

function activateWithKeyboard(event: KeyboardEvent<HTMLElement>, callback?: () => void) {
  if (!callback) return;
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    callback();
  }
}

function endHover(
  event: { currentTarget: HTMLElement; relatedTarget: EventTarget | null },
  onHover?: (hovered: boolean) => void,
) {
  const next = event.relatedTarget;
  // Touch pointers can report a non-Node relatedTarget during cleanup.
  if (!(next instanceof Node) || !event.currentTarget.contains(next)) onHover?.(false);
}

export function EnergyPips({ energy, maxEnergy }: { energy: number; maxEnergy: number }) {
  return (
    <div className="energy-wrap" data-testid="energy-pips" aria-label={`${energy} of ${maxEnergy} Energy available`}>
      <div className="energy-pips" aria-hidden="true">
        {Array.from({ length: 10 }, (_, index) => (
          <span
            key={index}
            className={`energy-pip ${index < energy ? "is-filled" : ""} ${index < maxEnergy ? "is-unlocked" : ""}`}
          />
        ))}
      </div>
      <span className="energy-number">{energy}<small>/{maxEnergy}</small></span>
    </div>
  );
}

export function LeaderStrip({
  player,
  side,
  active,
  onClick,
  onInspect,
  onHover,
  highlight = null,
  children,
}: {
  player: PlayerState;
  side: 0 | 1;
  active: boolean;
  onClick?: () => void;
  onInspect: () => void;
  onHover?: (hovered: boolean) => void;
  highlight?: Highlight;
  children?: ReactNode;
}) {
  const hpPercent = Math.max(0, Math.min(100, (player.leaderHp / player.leader.hp) * 100));
  return (
    <section
      className={`leader-strip ${active ? "is-active" : ""} ${highlight ? `target-${highlight}` : ""}`}
      data-vfx-key={leaderVfxKey(side)}
      data-leader-side={side}
      data-testid={`leader-${side}`}
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      onClick={onClick}
      onKeyDown={(event) => activateWithKeyboard(event, onClick)}
      onPointerEnter={() => onHover?.(true)}
      onPointerMove={() => onHover?.(true)}
      onPointerLeave={(event) => endHover(event, onHover)}
      onPointerCancel={() => onHover?.(false)}
      onFocus={() => onHover?.(true)}
      onBlur={(event) => endHover(event, onHover)}
      aria-label={`${side === 0 ? "Your" : "AI"} Leader ${player.leader.name}, ${player.leaderHp} of ${player.leader.hp} HP`}
    >
      <div className="leader-portrait">
        <TcgCard card={player.leader} leaderHp={player.leaderHp} size="xs" showAbility={false} onInspect={onInspect} battleMode />
      </div>
      <div className="leader-copy">
        <span className="leader-kicker">{side === 0 ? "PLAYER 01" : "LOCAL AI"} · {player.leader.verse}</span>
        <h2>{player.leader.name}</h2>
        <span className="leader-form">{player.leader.formLabel}</span>
      </div>
      <div className="leader-vitals">
        <div className="leader-hp-line"><span>HP</span><strong>{formatStat(player.leaderHp)}<small> / {formatStat(player.leader.hp)}</small></strong></div>
        <div className="hp-track" aria-hidden="true"><span style={{ width: `${hpPercent}%` }} /></div>
        <EnergyPips energy={player.energy} maxEnergy={player.maxEnergy} />
      </div>
      {active && <span className="active-turn-tab">ACTIVE</span>}
      {children}
    </section>
  );
}

export function ResourceRail({
  player,
  side,
  onDomainClick,
  onDiscardClick,
}: {
  player: PlayerState;
  side: 0 | 1;
  onDomainClick: () => void;
  onDiscardClick: () => void;
}) {
  const domainCard = player.domain ? getCardById(player.domain.cardId) : undefined;
  const topDiscard = player.discard.at(-1);
  return (
    <aside className="resource-rail" aria-label={`${side === 0 ? "Your" : "AI"} resources`}>
      <div
        className={`domain-slot ${player.domain ? "is-occupied" : "is-empty"}`}
        data-vfx-key={`${side}:domain`}
        data-testid={`domain-${side}`}
      >
        <span className="resource-label">DOMAIN · 1 SLOT</span>
        {player.domain && domainCard ? (
          <button type="button" className="domain-card-button" onClick={onDomainClick} aria-label={`Inspect ${player.domain.name}, ${player.domain.turnsRemaining} turns remaining`}>
            <TcgCard card={domainCard} size="xs" showAbility={false} battleMode />
            <span className="domain-turn-pip">{player.domain.turnsRemaining}T</span>
          </button>
        ) : (
          <button type="button" className="domain-empty" onClick={onDomainClick} aria-label="Empty Domain slot">
            <Plus size={13} /><span>OPEN</span>
          </button>
        )}
      </div>
      <div className="stack-pair">
        <div className="physical-stack deck-stack" data-testid={`deck-${side}`} aria-label={`Deck: ${player.deck.length} cards`}>
          <span className="stack-cards" aria-hidden="true"><i /><i /><i /></span>
          <Layers3 size={13} />
          <span>DECK</span>
          <strong data-testid={`deck-count-${side}`}>{player.deck.length}</strong>
        </div>
        <button type="button" className="physical-stack discard-stack" onClick={onDiscardClick} data-vfx-key={`${side}:discard`} data-testid={`discard-${side}`} aria-label={`Discard: ${player.discard.length} cards${topDiscard ? `, top card ${topDiscard.replaceAll("_", " ")}` : ""}`}>
          <span className="stack-cards" aria-hidden="true"><i /><i /><i /></span>
          <Trash2 size={13} />
          <span>DISCARD</span>
          <strong data-testid={`discard-count-${side}`}>{player.discard.length}</strong>
        </button>
      </div>
      <span className="opponent-hand-count">{side === 1 ? `HAND · ${player.hand.length}` : `HAND · ${player.hand.length}`}</span>
    </aside>
  );
}

export function FighterSlot({
  fighter,
  ghostCard,
  side,
  slot,
  highlight = null,
  onClick,
  onInspect,
  onHover,
  shieldPulseId,
  children,
  className = "",
}: {
  fighter: FighterInstance | null;
  ghostCard?: Card;
  side: 0 | 1;
  slot: number;
  highlight?: Highlight;
  onClick?: () => void;
  onInspect?: () => void;
  onHover?: (hovered: boolean) => void;
  shieldPulseId?: number;
  children?: ReactNode;
  className?: string;
}) {
  const card = fighter ? getCardById(fighter.cardId) : ghostCard;
  const maxHp = fighter ? getEffectiveMaxHp(fighter) : 0;
  const hpPercent = fighter && maxHp > 0 ? Math.max(0, Math.min(100, (fighter.hp / maxHp) * 100)) : 0;
  const guard = fighter?.keywords.includes("GUARD") ?? false;
  const status = fighter
    ? fighter.stunTurns > 0
      ? `STUN ${fighter.stunTurns}`
      : fighter.summoningSickness
        ? "SUMMON"
        : fighter.attacksRemaining > 0
          ? "READY"
          : "SPENT"
    : ghostCard
      ? "INCOMING"
      : null;
  return (
    <div
      className={`fighter-slot ${fighter || ghostCard ? "is-occupied" : "is-empty"} ${highlight ? `target-${highlight}` : ""} ${guard ? "has-guard" : ""} ${className}`}
      data-vfx-key={fighterVfxKey(side, slot)}
      data-side={side}
      data-slot={slot}
      data-shield-pulse={shieldPulseId}
      data-testid={`fighter-${side}-${slot}`}
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      onClick={onClick}
      onKeyDown={(event) => activateWithKeyboard(event, onClick)}
      onPointerEnter={() => onHover?.(true)}
      onPointerMove={() => onHover?.(true)}
      onPointerLeave={(event) => endHover(event, onHover)}
      onPointerCancel={() => onHover?.(false)}
      onFocus={() => onHover?.(true)}
      onBlur={(event) => endHover(event, onHover)}
      aria-label={fighter
        ? `${fighter.name}, ${getEffectiveAtk(fighter)} ATK, ${fighter.hp} HP, ${fighter.shield} Shield${fighter.stunTurns > 0 ? `, stunned ${fighter.stunTurns} turn` : ""}, slot ${slot + 1}`
        : `Empty Fighter slot ${slot + 1}`}
    >
      <span className="slot-brackets" aria-hidden="true"><i /><i /><i /><i /></span>
      <span className="slot-index">{String(slot + 1).padStart(2, "0")}</span>
      {card ? (
        <div className="fighter-card-wrap">
          <TcgCard
            card={card}
            fighter={fighter ?? undefined}
            size="sm"
            showAbility={false}
            battleMode
            onInspect={onInspect}
            selected={highlight === "selected"}
            disabled={!onClick}
            statusLabel={status ?? undefined}
          />
        </div>
      ) : (
        <div className="empty-slot-content"><Plus size={15} strokeWidth={1.4} /><span>FIGHTER</span><small>SLOT {slot + 1}</small></div>
      )}
      {guard && <span className="guard-indicator" title="GUARD protects the Leader"><Shield size={11} /> GUARD</span>}
      {fighter && fighter.stunTurns > 0 && <span className="stun-indicator"><Zap size={11} /> STUN {fighter.stunTurns}</span>}
      {fighter && <div className="fighter-hp-track" aria-hidden="true"><span style={{ width: `${hpPercent}%` }} /></div>}
      {children}
    </div>
  );
}

export function DomainCard({ domain, onInspect }: { domain: DomainInstance; onInspect: () => void }) {
  const card = getCardById(domain.cardId);
  if (!card) return null;
  return (
    <div className="domain-card-wrap">
      <TcgCard card={card} size="xs" showAbility={false} onInspect={onInspect} battleMode />
      <span className="domain-turn-pip">{domain.turnsRemaining}T</span>
    </div>
  );
}
