import { STARTER_DECK_A, STARTER_DECK_B, type StarterDeck } from "../data/decks";
import { getLeaderById, LEADER_AINZ, LEADER_LUFFY } from "../data/leaders";
import type { LeaderCard } from "../engine/types";
import type { DeckSelection } from "./appTypes";

export function toDeckSelection(deck: StarterDeck, id = deck.id): DeckSelection {
  return {
    id,
    name: deck.name,
    leaderId: deck.leader.id,
    cards: [...deck.cards],
  };
}

export const DEFAULT_DECK = toDeckSelection(STARTER_DECK_A);

export function getDeckLeader(deck: DeckSelection): LeaderCard {
  return getLeaderById(deck.leaderId) ?? LEADER_LUFFY;
}

export function getOpponentDeck(playerDeck: DeckSelection): {
  deck: DeckSelection;
  leader: LeaderCard;
} {
  const playerLeader = getDeckLeader(playerDeck);
  if (playerLeader.id === LEADER_AINZ.id) {
    return { deck: toDeckSelection(STARTER_DECK_A), leader: LEADER_LUFFY };
  }
  return { deck: toDeckSelection(STARTER_DECK_B), leader: LEADER_AINZ };
}

export function isStarterDeck(deck: DeckSelection): boolean {
  return deck.id === STARTER_DECK_A.id || deck.id === STARTER_DECK_B.id;
}
