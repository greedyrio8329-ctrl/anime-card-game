/** Strict discriminated unions for the deterministic anime TCG engine. */

export type Verse =
  | "Dragon Ball"
  | "One Piece"
  | "Naruto"
  | "Jujutsu Kaisen"
  | "Bleach"
  | "Demon Slayer"
  | "Overlord"
  | "The Eminence in Shadow";

export type Tier = 1 | 2 | 3 | 4;
export type Rarity = "COMMON" | "RARE" | "LEGENDARY" | "GOD";
export type Keyword = "GUARD" | "RUSH" | "FIRST_STRIKE";
export type CardType = "FIGHTER" | "TECHNIQUE" | "DOMAIN";
export type PlayerId = 0 | 1;

export type AbilityTrigger =
  | { kind: "ON_SUMMON" }
  | { kind: "ON_ATTACK" }
  | { kind: "ON_DEATH" }
  | { kind: "ON_DAMAGED" }
  | { kind: "ON_TURN_START" }
  | { kind: "ON_PLAY" }
  | { kind: "PASSIVE" }
  | { kind: "ACTIVE_ONCE_PER_TURN" };

export type AbilityTarget =
  | "SELF"
  | "ENEMY_LEADER"
  | "ALLY_LEADER"
  | "ENEMY_FIGHTER"
  | "ALLY_FIGHTER"
  | "ALL_ENEMY_FIGHTERS"
  | "ALL_ALLY_FIGHTERS"
  | "ALL_FIGHTERS"
  | "RANDOM_ENEMY_FIGHTER";

export type EffectDuration = "PERMANENT" | "THIS_TURN";

export type AbilityEffect =
  | { kind: "SEQUENCE"; effects: AbilityEffect[] }
  | { kind: "CHOOSE_ONE"; options: AbilityEffect[] }
  | {
      kind: "DEAL_DAMAGE";
      amount: number;
      target: AbilityTarget;
      /** Bypass the current Shield pool without removing it. */
      piercing?: boolean;
      /** Additional unavoidable Leader damage after the primary effect. */
      leaderSplash?: number;
      /** Instantly defeat a Fighter at or below this current-HP threshold. */
      executeBelowHp?: number;
      /** Automatic single-target damage uses this fallback when no Fighter exists. */
      fallbackTarget?: "ENEMY_LEADER";
    }
  | { kind: "HEAL"; amount: number; target: AbilityTarget }
  | {
      kind: "BUFF_ATK";
      amount: number;
      target: AbilityTarget;
      duration: EffectDuration;
    }
  | {
      kind: "BUFF_HP";
      amount: number;
      target: AbilityTarget;
      duration: EffectDuration;
    }
  | {
      kind: "GRANT_SHIELD";
      amount: number;
      target: AbilityTarget;
      /** Cap the resulting total Shield pool, not merely this restoration. */
      maxAmount?: number;
      /** Resolve against the deterministic weakest ally without a chosen target. */
      automaticTarget?: boolean;
    }
  | { kind: "GRANT_RUSH"; target: AbilityTarget; duration: EffectDuration }
  | { kind: "STUN"; turns: number; target: AbilityTarget }
  | { kind: "DRAW_CARDS"; amount: number }
  | { kind: "GAIN_ENERGY"; amount: number };

export interface Card {
  id: string;
  name: string;
  verse: Verse;
  /** Exact canon form or story arc shown on the physical card. */
  formLabel: string;
  tier: Tier;
  rarity: Rarity;
  type: CardType;
  cost: number;
  atk: number;
  hp: number;
  keywords: Keyword[];
  shield?: number;
  /** Existing local 3:4 artwork mapping; do not rename these paths. */
  imagePath: string;
  abilityName?: string;
  abilityText?: string;
  abilityTrigger?: AbilityTrigger;
  /** Additional triggers share the same ordered ability effect. */
  abilityTriggers?: AbilityTrigger[];
  abilityEffect?: AbilityEffect;
  /** When true, any one of the card's triggers may fire once per controller turn. */
  abilityOncePerTurn?: boolean;
  effects?: AbilityEffect[];
  domainDuration?: number;
  /** Signed ATK aura applied to every opposing Fighter while active. */
  enemyAtkAura?: number;
  effectTrigger?: AbilityTrigger;
  effect?: AbilityEffect;
  flavorText?: string;
}

export interface LeaderCard {
  id: string;
  name: string;
  verse: Verse;
  formLabel: string;
  hp: number;
  imagePath: string;
  abilityName: string;
  abilityText: string;
  abilityTrigger: AbilityTrigger;
  abilityEffect: AbilityEffect;
}

export interface FighterInstance {
  instanceId: string;
  cardId: string;
  name: string;
  verse: Verse;
  formLabel: string;
  tier: Tier;
  baseAtk: number;
  baseHp: number;
  hp: number;
  shield: number;
  keywords: Keyword[];
  summoningSickness: boolean;
  attacksRemaining: number;
  buffAtk: number;
  buffHp: number;
  tempAtk: number;
  tempHp: number;
  /** Signed ATK modification supplied by the opposing Domain aura. */
  auraAtk: number;
  /** Rush granted by an effect rather than printed on the card. */
  tempRush: boolean;
  /** Upcoming controller turns skipped by STUN effects. */
  stunTurns: number;
  abilityName?: string;
  abilityTrigger?: AbilityTrigger;
  abilityTriggers?: AbilityTrigger[];
  abilityEffect?: AbilityEffect;
  abilityOncePerTurn?: boolean;
  abilityUsedThisTurn: boolean;
}

export interface DomainInstance {
  cardId: string;
  name: string;
  verse: Verse;
  formLabel: string;
  tier: Tier;
  turnsRemaining: number;
  effectTrigger?: AbilityTrigger;
  effect?: AbilityEffect;
  /** Signed ATK aura applied to every opposing Fighter while active. */
  enemyAtkAura: number;
}

export interface PlayerState {
  playerId: PlayerId;
  leader: LeaderCard;
  leaderHp: number;
  deck: string[];
  hand: string[];
  discard: string[];
  board: (FighterInstance | null)[];
  domain: DomainInstance | null;
  energy: number;
  maxEnergy: number;
  fatigueCount: number;
  leaderAbilityUsedThisTurn: boolean;
}

export type GamePhase = "PLAYING" | "GAME_OVER";

export interface GameState {
  seed: number;
  rngState: number;
  /** One turn is one player's turn; activePlayer alternates on END_TURN. */
  turn: number;
  activePlayer: PlayerId;
  phase: GamePhase;
  winner: PlayerId | "DRAW" | null;
  players: [PlayerState, PlayerState];
  nextInstanceId: number;
  matchStarted?: boolean;
}

export type AttackTarget = { kind: "LEADER" } | { kind: "FIGHTER"; slot: number };

export type TechniqueTarget =
  | { kind: "NONE" }
  | { kind: "LEADER"; side: PlayerId }
  | { kind: "FIGHTER"; side: PlayerId; slot: number };

export type Action =
  | {
      type: "SUMMON_FIGHTER";
      player: PlayerId;
      cardId: string;
      slot: number;
      /** Optional chosen target for a targeted ON_SUMMON ability. */
      abilityTarget?: TechniqueTarget;
    }
  | { type: "ATTACK"; player: PlayerId; attackerSlot: number; target: AttackTarget }
  | {
      type: "CAST_TECHNIQUE";
      player: PlayerId;
      cardId: string;
      target: TechniqueTarget;
    }
  | { type: "PLAY_DOMAIN"; player: PlayerId; cardId: string }
  | {
      type: "USE_LEADER_ABILITY";
      player: PlayerId;
      target?: TechniqueTarget;
      /** Zero-based option for a CHOOSE_ONE effect. */
      choice?: number;
    }
  | { type: "END_TURN"; player: PlayerId };

export type DamageTarget =
  | { kind: "LEADER"; side: PlayerId }
  | { kind: "FIGHTER"; side: PlayerId; slot: number; name: string };

export type BattleEvent =
  | { type: "MATCH_STARTED"; seed: number; firstPlayer: PlayerId }
  | { type: "TURN_STARTED"; player: PlayerId; turn: number; maxEnergy: number }
  | { type: "CARD_DRAWN"; player: PlayerId; cardId: string; handSize: number }
  | {
      type: "FATIGUE_DAMAGE";
      player: PlayerId;
      fatigueCount: number;
      damage: number;
      leaderHp: number;
    }
  | {
      type: "FIGHTER_SUMMONED";
      player: PlayerId;
      cardId: string;
      name: string;
      slot: number;
      instanceId: string;
    }
  | {
      type: "TECHNIQUE_CAST";
      player: PlayerId;
      cardId: string;
      name: string;
      target: TechniqueTarget;
    }
  | {
      type: "DOMAIN_PLAYED";
      player: PlayerId;
      cardId: string;
      name: string;
      turnsRemaining: number;
    }
  | { type: "DOMAIN_EXPIRED"; player: PlayerId; cardId: string; name: string }
  | {
      type: "LEADER_ABILITY_USED";
      player: PlayerId;
      leaderId: string;
      abilityName: string;
    }
  | {
      type: "SIGNATURE_ABILITY_TRIGGERED";
      player: PlayerId;
      sourceId: string;
      sourceName: string;
      abilityName: string;
      trigger: AbilityTrigger["kind"];
    }
  | {
      type: "ATTACK_DECLARED";
      player: PlayerId;
      attackerSlot: number;
      attackerName: string;
      target: AttackTarget;
    }
  | {
      type: "DAMAGE_DEALT";
      target: DamageTarget;
      amount: number;
      source?: string;
      piercing?: boolean;
      shieldAbsorbed?: number;
    }
  | { type: "SHIELD_BROKEN"; side: PlayerId; slot: number; name: string }
  | {
      type: "FIGHTER_HEALED";
      target: DamageTarget;
      amount: number;
      newHp: number;
    }
  | {
      type: "FIGHTER_BUFFED";
      target: Extract<DamageTarget, { kind: "FIGHTER" }>;
      buffType: "ATK" | "HP" | "SHIELD";
      amount: number;
      duration?: EffectDuration;
    }
  | {
      type: "RUSH_GRANTED";
      side: PlayerId;
      slot: number;
      name: string;
      duration: EffectDuration;
    }
  | {
      type: "FIGHTER_STUNNED";
      side: PlayerId;
      slot: number;
      name: string;
      stunTurns: number;
    }
  | {
      type: "FIGHTER_DEFEATED";
      side: PlayerId;
      slot: number;
      cardId: string;
      name: string;
    }
  | { type: "TURN_ENDED"; player: PlayerId; turn: number }
  | { type: "GAME_OVER"; winner: PlayerId | "DRAW"; reason: string };

export interface CollectionState {
  coins: number;
  ownedCards: Record<string, number>;
  allCardsUnlocked: boolean;
  unlockedAll?: boolean;
  totalPacksOpened: number;
  wins: number;
  losses: number;
  draws: number;
}

export interface MatchConfig {
  seed: number;
  decks: [string[], string[]];
  leaders: [LeaderCard, LeaderCard];
  firstPlayer?: PlayerId;
}

export interface ValidationResult {
  legal: boolean;
  reason?: string;
}
