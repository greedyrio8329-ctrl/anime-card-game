import type {
  BattleEvent,
  Card,
  CollectionState,
  FighterInstance,
  LeaderCard,
} from "../engine/types";

export interface DeckSelection {
  id: string;
  name: string;
  leaderId: string;
  cards: string[];
}

export interface AudioSettings {
  muted: boolean;
  volume: number;
  fastAnimations: boolean;
}

export interface InspectRequest {
  card: Card | LeaderCard;
  fighter?: FighterInstance;
  leaderHp?: number;
}

export interface PersistedAppState {
  collection: CollectionState;
  settings: AudioSettings;
  activeDeck: DeckSelection;
}

export interface BattleLogEntry {
  id: string;
  turn: number;
  event: BattleEvent;
  description: string;
}
