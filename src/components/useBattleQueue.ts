"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getCardById } from "../data/cards";
import type { ActionResult } from "../engine/reducer";
import type { BattleEvent, GameState, Tier } from "../engine/types";

export interface BattleQueueItem {
  id: number;
  beforeState: GameState;
  finalState: GameState;
  events: BattleEvent[];
}

export interface ActiveBattleEvent {
  key: string;
  event: BattleEvent;
  item: BattleQueueItem;
  index: number;
}

interface BattleQueueOptions {
  speed: number;
  onEvent: (event: BattleEvent, item: BattleQueueItem, index: number) => void;
  onComplete: (item: BattleQueueItem) => void;
}

export interface EventTiming {
  duration: number;
  hitStop: number;
  tier: Tier | null;
}

export interface ImpactProfile {
  tier: Tier;
  intensity: number;
  hitStop: number;
  heavy: boolean;
  finisher: boolean;
}

function eventTier(event: BattleEvent, state: GameState): Tier | null {
  if (
    event.type === "FIGHTER_SUMMONED" ||
    event.type === "TECHNIQUE_CAST" ||
    event.type === "DOMAIN_PLAYED" ||
    event.type === "DOMAIN_EXPIRED"
  ) {
    return getCardById(event.cardId)?.tier ?? null;
  }
  if (event.type === "DAMAGE_DEALT") {
    // Damage events carry the source name, not a rules mutation. Use it only
    // to choose the presentation Tier, with the target as a safe fallback.
    if (event.source) {
      for (const player of state.players) {
        const fighter = player.board.find((candidate) => candidate && (
          candidate.instanceId === event.source ||
          candidate.name === event.source ||
          candidate.cardId === event.source
        ));
        if (fighter) return fighter.tier;
      }
      const direct = getCardById(event.source);
      if (direct) return direct.tier;
    }
    if (event.target.kind === "FIGHTER") {
      return state.players[event.target.side].board[event.target.slot]?.tier ?? null;
    }
  }
  if (event.type === "FIGHTER_DEFEATED") {
    return state.players[event.side].board[event.slot]?.tier ?? null;
  }
  if (event.type === "SIGNATURE_ABILITY_TRIGGERED") {
    const direct = getCardById(event.sourceId);
    if (direct) return direct.tier;
    const fighter = state.players[event.player].board.find(
      (candidate) => candidate?.instanceId === event.sourceId,
    );
    return fighter ? getCardById(fighter.cardId)?.tier ?? null : null;
  }
  return null;
}

/** Presentation-only impact metadata; never participates in damage rules. */
export function getImpactProfile(event: BattleEvent, state: GameState): ImpactProfile {
  const tier = eventTier(event, state) ?? 1;
  const amount = event.type === "DAMAGE_DEALT" ? event.amount : 0;
  const target = event.type === "DAMAGE_DEALT" ? event.target : null;
  const targetHp = target?.kind === "LEADER"
    ? state.players[target.side].leaderHp
    : target?.kind === "FIGHTER"
      ? state.players[target.side].board[target.slot]?.hp ?? 0
      : 0;
  const absorbed = event.type === "DAMAGE_DEALT" ? event.shieldAbsorbed ?? 0 : 0;
  const lethal = target !== null && amount - absorbed >= targetHp && targetHp > 0;
  const finisher = tier >= 3 || lethal;
  const heavy = finisher || amount >= 1000;
  const hitStop = finisher ? 95 : heavy ? 75 : 45;
  const intensity = Math.min(2, Math.max(0.35, 0.35 + amount / 1400 + (tier - 1) * 0.22));
  return { tier, intensity, hitStop, heavy, finisher };
}

/** Timing is presentation-only; all outcomes come from the engine events. */
export function getEventTiming(event: BattleEvent, state: GameState): EventTiming {
  const tier = eventTier(event, state);
  const heavy = tier !== null && tier >= 3;
  switch (event.type) {
    case "ATTACK_DECLARED":
      // 80ms coil, then a short snap. Damage follows in the existing queue.
      return { duration: 280, hitStop: 0, tier };
    case "DAMAGE_DEALT": {
      const profile = getImpactProfile(event, state);
      return {
        duration: profile.finisher ? 250 : profile.heavy ? 210 : 145,
        hitStop: profile.hitStop,
        tier,
      };
    }
    case "FIGHTER_SUMMONED":
      return { duration: heavy ? 360 : 220, hitStop: 0, tier };
    case "FIGHTER_DEFEATED":
      return { duration: 240, hitStop: 0, tier };
    case "SHIELD_BROKEN":
      return { duration: 300, hitStop: 0, tier };
    case "SIGNATURE_ABILITY_TRIGGERED": {
      const card = getCardById(event.sourceId);
      const domain = card?.type === "DOMAIN";
      return { duration: domain || (tier !== null && tier >= 3) ? 550 : 110, hitStop: 0, tier };
    }
    case "LEADER_ABILITY_USED":
      return { duration: 550, hitStop: 0, tier };
    case "TECHNIQUE_CAST":
      return { duration: tier !== null && tier >= 2 ? 550 : 180, hitStop: 0, tier };
    case "DOMAIN_PLAYED":
      return { duration: 550, hitStop: 0, tier };
    case "DOMAIN_EXPIRED":
      return { duration: 190, hitStop: 0, tier };
    case "GAME_OVER":
      return { duration: 550, hitStop: 0, tier };
    case "TURN_STARTED":
    case "TURN_ENDED":
      return { duration: 140, hitStop: 0, tier };
    case "CARD_DRAWN":
      return { duration: 65, hitStop: 0, tier };
    default:
      return { duration: 90, hitStop: 0, tier };
  }
}

/**
 * Sequential event player. The parent keeps the last committed GameState while
 * this hook walks the next result's BattleEvent[]; onComplete commits the
 * authoritative final state only after the last event has had its time slice.
 */
export function useBattleQueue({ speed, onEvent, onComplete }: BattleQueueOptions) {
  const [queue, setQueue] = useState<BattleQueueItem[]>([]);
  const [eventIndex, setEventIndex] = useState(0);
  const nextId = useRef(1);
  const lastEventKey = useRef<string | null>(null);
  const callbacks = useRef({ onEvent, onComplete });
  callbacks.current = { onEvent, onComplete };

  const currentItem = queue[0] ?? null;
  const currentEvent = currentItem?.events[eventIndex] ?? null;
  const activeEvent: ActiveBattleEvent | null = useMemo(
    () => currentItem && currentEvent
      ? {
          key: `${currentItem.id}:${eventIndex}`,
          event: currentEvent,
          item: currentItem,
          index: eventIndex,
        }
      : null,
    [currentItem, currentEvent, eventIndex],
  );

  const enqueue = useCallback((beforeState: GameState, result: ActionResult): boolean => {
    if (result.events.length === 0) return false;
    const item: BattleQueueItem = {
      id: nextId.current++,
      beforeState,
      finalState: result.state,
      events: result.events,
    };
    setQueue((current) => [...current, item]);
    return true;
  }, []);

  const clear = useCallback(() => {
    setQueue([]);
    setEventIndex(0);
    lastEventKey.current = null;
  }, []);

  useEffect(() => {
    if (!currentItem || !currentEvent) return;
    const key = `${currentItem.id}:${eventIndex}`;
    if (lastEventKey.current !== key) {
      lastEventKey.current = key;
      callbacks.current.onEvent(currentEvent, currentItem, eventIndex);
    }
    const timing = getEventTiming(currentEvent, currentItem.beforeState);
    const safeSpeed = Math.max(0.5, speed);
    const timer = window.setTimeout(() => {
      if (eventIndex < currentItem.events.length - 1) {
        setEventIndex((current) => current + 1);
        return;
      }
      setQueue((current) => {
        if (current[0]?.id !== currentItem.id) return current;
        return current.slice(1);
      });
      setEventIndex(0);
      lastEventKey.current = null;
      callbacks.current.onComplete(currentItem);
    }, (timing.duration + timing.hitStop) / safeSpeed);
    return () => window.clearTimeout(timer);
  }, [currentItem, currentEvent, eventIndex, speed]);

  return {
    enqueue,
    clear,
    busy: queue.length > 0,
    queueLength: queue.length,
    activeEvent,
    currentItem,
  };
}
