import { createCollectionState } from "../engine/economy";
import type { CollectionState } from "../engine/types";
import type { AudioSettings, DeckSelection } from "./appTypes";

export const STORAGE_KEYS = {
  collection: "inkbound.collection.v1",
  settings: "inkbound.settings.v1",
  activeDeck: "inkbound.active-deck.v1",
} as const;

export const STARTER_COINS = 300;

export function freshCollection(): CollectionState {
  // The UI starts in clearly labeled Test Mode so every card can be inspected
  // and deck-building can be tried before the first pack is opened.
  return { ...createCollectionState(true), coins: STARTER_COINS };
}

export function freshSettings(): AudioSettings {
  return { muted: false, volume: 0.55, fastAnimations: false };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function finiteNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function nonNegativeInteger(value: unknown, fallback = 0): number {
  const number = finiteNumber(value, fallback);
  return Math.max(0, Math.floor(number));
}

export function parseCollection(value: unknown): CollectionState | null {
  if (!isRecord(value) || !isRecord(value.ownedCards)) return null;
  const ownedCards: Record<string, number> = {};
  for (const [cardId, count] of Object.entries(value.ownedCards)) {
    if (typeof count === "number" && Number.isFinite(count) && count >= 0) {
      ownedCards[cardId] = Math.floor(count);
    }
  }
  const fallback = freshCollection();
  const unlocked = value.allCardsUnlocked === true || value.unlockedAll === true;
  return {
    coins: nonNegativeInteger(value.coins, fallback.coins),
    ownedCards,
    allCardsUnlocked: unlocked,
    unlockedAll: unlocked,
    totalPacksOpened: nonNegativeInteger(value.totalPacksOpened),
    wins: nonNegativeInteger(value.wins),
    losses: nonNegativeInteger(value.losses),
    draws: nonNegativeInteger(value.draws),
  };
}

export function parseSettings(value: unknown): AudioSettings {
  const fallback = freshSettings();
  if (!isRecord(value)) return fallback;
  const volume = finiteNumber(value.volume, fallback.volume);
  return {
    muted: value.muted === true,
    volume: Math.min(1, Math.max(0, volume)),
    fastAnimations: value.fastAnimations === true,
  };
}

export function parseDeck(value: unknown): DeckSelection | null {
  if (!isRecord(value)) return null;
  if (
    typeof value.id !== "string" ||
    typeof value.name !== "string" ||
    typeof value.leaderId !== "string" ||
    !Array.isArray(value.cards) ||
    !value.cards.every((cardId) => typeof cardId === "string")
  ) {
    return null;
  }
  return {
    id: value.id,
    name: value.name,
    leaderId: value.leaderId,
    cards: [...value.cards] as string[],
  };
}

export function readStorage(key: string): unknown {
  try {
    const raw = window.localStorage.getItem(key);
    return raw === null ? null : (JSON.parse(raw) as unknown);
  } catch {
    return null;
  }
}

export function writeStorage(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Private browsing / storage quotas must never break a match or a pack.
  }
}

export function removeStorage(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Storage can be unavailable in hardened browser contexts.
  }
}
