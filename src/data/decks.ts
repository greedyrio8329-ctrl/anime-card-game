import type { LeaderCard } from "../engine/types";
import { LEADER_AINZ, LEADER_LUFFY } from "./leaders";

export interface StarterDeck {
  id: string;
  name: string;
  leader: LeaderCard;
  cards: string[];
}

function expand(pairs: [string, number][]): string[] {
  const cards: string[] = [];
  for (const [cardId, count] of pairs) {
    for (let copy = 0; copy < count; copy++) cards.push(cardId);
  }
  return cards;
}

/** Fast Rush curve with eight Cost 1–3 cards and four late finishers. */
export const DECK_A_CARDS: string[] = expand([
  ["rock_lee", 2],
  ["tanjiro_kamado", 2],
  ["rasengan", 2],
  ["yuji_itadori", 2],
  ["luffy_fighter", 2],
  ["getsuga_tensho", 2],
  ["goku", 2],
  ["gojo_satoru", 2],
  ["ichigo_kurosaki", 2],
  ["naruto_uzumaki", 2],
]);

/** Control curve trading some direct pressure for Domains and removal. */
export const DECK_B_CARDS: string[] = expand([
  ["rock_lee", 2],
  ["tanjiro_kamado", 2],
  ["rasengan", 2],
  ["yuji_itadori", 2],
  ["luffy_fighter", 2],
  ["getsuga_tensho", 2],
  ["goku", 2],
  ["gojo_satoru", 2],
  ["shadow_garden", 1],
  ["ichigo_kurosaki", 1],
  ["ainz_ooal_gown", 1],
  ["infinite_void", 1],
]);

export const STARTER_DECK_A: StarterDeck = {
  id: "deck_a",
  name: "Straw Hat Rush",
  leader: LEADER_LUFFY,
  cards: DECK_A_CARDS,
};

export const STARTER_DECK_B: StarterDeck = {
  id: "deck_b",
  name: "Nazarick Control",
  leader: LEADER_AINZ,
  cards: DECK_B_CARDS,
};

export const STARTER_DECKS: StarterDeck[] = [STARTER_DECK_A, STARTER_DECK_B];
