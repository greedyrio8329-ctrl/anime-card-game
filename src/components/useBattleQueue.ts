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

function eventTier(event: BattleEvent, state: GameState): Tier | null {
  if (
    event.type === "FIGHTER_SUMMONED" ||
    event.type === "TECHNIQUE_CAST" ||
    event.type === "DOMAIN_PLAYED" ||
    event.type === "DOMAIN_EXPIRED"
  ) {
    return getCardById(event.cardId)?.tier ?? null;
  }
  if (event.type === "DAMAGE_DEALT" && event.target.kind === "FIGHTER") {
    return state.players[event.target.side].board[event.target.slot]?.tier ?? null;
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

/** Timing is presentation-only; all outcomes come from the engine events. */
export function getEventTiming(event: BattleEvent, state: GameState): EventTiming {
  const tier = eventTier(event, state);
  const heavy = tier !== null && tier >= 3;
  switch (event.type) {
    case "ATTACK_DECLARED":
      return { duration: 420, hitStop: 0, tier };
    case "DAMAGE_DEALT": {
      const isHeavy = heavy || event.amount >= 800;
      return { duration: isHeavy ? 300 : 220, hitStop: isHeavy ? 85 : 55, tier };
    }
    case "FIGHTER_SUMMONED":
      return { duration: heavy ? 480 : 280, hitStop: 0, tier };
    case "FIGHTER_DEFEATED":
      return { duration: 330, hitStop: 0, tier };
    case "SHIELD_BROKEN":
      return { duration: 420, hitStop: 0, tier };
    case "SIGNATURE_ABILITY_TRIGGERED": {
      const card = getCardById(event.sourceId);
      const domain = card?.type === "DOMAIN";
      return { duration: domain || (tier !== null && tier >= 3) ? 650 : 140, hitStop: 0, tier };
    }
    case "LEADER_ABILITY_USED":
      return { duration: 650, hitStop: 0, tier };
    case "TECHNIQUE_CAST":
      return { duration: tier !== null && tier >= 2 ? 650 : 220, hitStop: 0, tier };
    case "DOMAIN_PLAYED":
      return { duration: 650, hitStop: 0, tier };
    case "DOMAIN_EXPIRED":
      return { duration: 250, hitStop: 0, tier };
    case "GAME_OVER":
      return { duration: 650, hitStop: 0, tier };
    case "TURN_STARTED":
    case "TURN_ENDED":
      return { duration: 190, hitStop: 0, tier };
    case "CARD_DRAWN":
      return { duration: 85, hitStop: 0, tier };
    default:
      return { duration: 125, hitStop: 0, tier };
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
