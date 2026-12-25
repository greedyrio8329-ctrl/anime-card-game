import { ALL_CARDS } from "../data/cards";
import { rngNext, rngNextInt } from "./rng";
import { validateDeckComposition } from "./rules";
import type {
  Card,
  CollectionState,
  PlayerId,
  Rarity,
  Tier,
  ValidationResult,
} from "./types";

export const PACK_COST = 100;
export const WIN_REWARD = 120;
export const LOSS_REWARD = 30;
export const DRAW_REWARD = 50;
export const COIN_REWARDS = {
  WIN: WIN_REWARD,
  LOSS: LOSS_REWARD,
  DRAW: DRAW_REWARD,
} as const;

/** Default test-mode setting; pass true to validators to unlock ownership. */
export const allCardsUnlocked = false;

/** Rarity weights are intentionally explicit for Pass 2 reveal tuning. */
export const RARITY_WEIGHTS: Record<Rarity, number> = {
  COMMON: 60,
  RARE: 25,
  LEGENDARY: 12,
  GOD: 3,
};
export const RARITY_DROP_WEIGHTS = RARITY_WEIGHTS;

export const RARITY_TIERS: Record<Rarity, Tier> = {
  COMMON: 1,
  RARE: 2,
  LEGENDARY: 3,
  GOD: 4,
};

const RARITY_ORDER: Rarity[] = ["COMMON", "RARE", "LEGENDARY", "GOD"];

export type MatchOutcome = "WIN" | "LOSS" | "DRAW";

export interface PackPull {
  /** Full card definition for the future card-reveal component. */
  card: Card;
  cardId: string;
  name: string;
  imagePath: string;
  rarity: Rarity;
  tier: Tier;
  rarityWeight: number;
  /** Zero-based position in this five-card pack. */
  pullIndex: number;
}

export interface PackPurchase {
  collection: CollectionState;
  pulls: PackPull[];
  purchased: boolean;
  reason?: string;
}

export function createCollectionState(unlocked: boolean = allCardsUnlocked): CollectionState {
  return {
    coins: 0,
    ownedCards: {},
    allCardsUnlocked: unlocked,
    unlockedAll: unlocked,
    totalPacksOpened: 0,
    wins: 0,
    losses: 0,
    draws: 0,
  };
}

export function getCoinReward(outcome: MatchOutcome): number {
  return COIN_REWARDS[outcome];
}

/** Return a new collection with the result and its coin reward recorded. */
export function applyMatchResult(
  collection: CollectionState,
  outcome: MatchOutcome,
): CollectionState {
  const next: CollectionState = {
    ...collection,
    ownedCards: { ...collection.ownedCards },
    coins: collection.coins + getCoinReward(outcome),
  };
  if (outcome === "WIN") next.wins += 1;
  else if (outcome === "LOSS") next.losses += 1;
  else next.draws += 1;
  return next;
}

/** Convenience helper for a winner-oriented match result. */
export function recordMatchResult(
  collection: CollectionState,
  winner: PlayerId | "DRAW" | null,
  player: PlayerId,
): CollectionState {
  if (winner === null) return { ...collection, ownedCards: { ...collection.ownedCards } };
  const outcome: MatchOutcome =
    winner === "DRAW" ? "DRAW" : winner === player ? "WIN" : "LOSS";
  return applyMatchResult(collection, outcome);
}

function isCollectionState(
  value: CollectionState | Record<string, number>,
): value is CollectionState {
  return "ownedCards" in value;
}

/**
 * Validate exactly 20 known cards, at most two copies, and ownership unless
 * the collection/test-mode flag unlocks all cards.
 *
 * The second argument may be a CollectionState or a plain owned-card count
 * map; the optional third argument is the test-mode flag for the latter.
 */
export function validateDeck(
  deck: readonly string[],
  collectionOrOwned: CollectionState | Record<string, number>,
  testMode: boolean = allCardsUnlocked,
): ValidationResult {
  const composition = validateDeckComposition(deck);
  if (!composition.legal) return composition;
  let owned: Record<string, number>;
  let unlocked: boolean;
  if (isCollectionState(collectionOrOwned)) {
    owned = collectionOrOwned.ownedCards;
    unlocked =
      testMode || collectionOrOwned.allCardsUnlocked || collectionOrOwned.unlockedAll === true;
  } else {
    owned = collectionOrOwned;
    unlocked = testMode;
  }
  const counts: Record<string, number> = {};

  for (const cardId of deck) {
    counts[cardId] = (counts[cardId] ?? 0) + 1;
  }
  for (const [cardId, count] of Object.entries(counts)) {
    if (!unlocked && (owned[cardId] ?? 0) < count) {
      return { legal: false, reason: `CARD_NOT_OWNED: ${cardId}` };
    }
  }
  return { legal: true };
}

export function isDeckLegal(
  deck: readonly string[],
  collectionOrOwned: CollectionState | Record<string, number>,
  testMode: boolean = allCardsUnlocked,
): boolean {
  return validateDeck(deck, collectionOrOwned, testMode).legal;
}

export const validateDeckLegality = validateDeck;

function pickRarity(state: number): { rarity: Rarity; state: number } {
  const total = RARITY_ORDER.reduce((sum, rarity) => sum + RARITY_WEIGHTS[rarity], 0);
  const roll = rngNext(state);
  let cursor = roll.value * total;
  for (const rarity of RARITY_ORDER) {
    cursor -= RARITY_WEIGHTS[rarity];
    if (cursor < 0) return { rarity, state: roll.state };
  }
  // Floating-point roundoff can only land here at the upper boundary.
  return { rarity: "GOD", state: roll.state };
}

/**
 * Open a deterministic five-card pack. No collection state is mutated; use
 * purchasePack when coins, ownership, and pack counts should change.
 */
export function openPack(seed: number): PackPull[] {
  let state = seed >>> 0;
  const pulls: PackPull[] = [];
  for (let pullIndex = 0; pullIndex < 5; pullIndex++) {
    const rarityRoll = pickRarity(state);
    state = rarityRoll.state;
    const pool = ALL_CARDS.filter((card) => card.rarity === rarityRoll.rarity);
    if (pool.length === 0) {
      throw new Error(`No cards registered for rarity ${rarityRoll.rarity}`);
    }
    const cardRoll = rngNextInt(state, 0, pool.length - 1);
    state = cardRoll.state;
    const card = pool[cardRoll.value];
    if (card === undefined) throw new Error("Deterministic pack pick was out of range");
    pulls.push({
      card,
      cardId: card.id,
      name: card.name,
      imagePath: card.imagePath,
      rarity: card.rarity,
      tier: card.tier,
      rarityWeight: RARITY_WEIGHTS[card.rarity],
      pullIndex,
    });
  }
  return pulls;
}

/** Buy a pack without mutating the input collection. */
export function purchasePack(collection: CollectionState, seed: number): PackPurchase {
  if (collection.coins < PACK_COST) {
    return {
      collection: { ...collection, ownedCards: { ...collection.ownedCards } },
      pulls: [],
      purchased: false,
      reason: "INSUFFICIENT_COINS",
    };
  }
  const pulls = openPack(seed);
  const ownedCards = { ...collection.ownedCards };
  for (const pull of pulls) {
    ownedCards[pull.cardId] = (ownedCards[pull.cardId] ?? 0) + 1;
  }
  return {
    collection: {
      ...collection,
      coins: collection.coins - PACK_COST,
      ownedCards,
      totalPacksOpened: collection.totalPacksOpened + 1,
    },
    pulls,
    purchased: true,
  };
}

/** Expose the tier mapping for UI badges and economy tests. */
export function getTierForRarity(rarity: Rarity): Tier {
  return RARITY_TIERS[rarity];
}
