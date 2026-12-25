import { getCardById } from "../data/cards";
import type {
  AbilityEffect,
  AbilityTarget,
  Action,
  AttackTarget,
  Card,
  FighterInstance,
  GameState,
  Keyword,
  PlayerId,
  TechniqueTarget,
  ValidationResult,
} from "./types";

export const BOARD_SLOTS = 6;
export const MAX_ENERGY = 10;
export const LEADER_STARTING_HP = 7500;
export const FATIGUE_DAMAGE = 200;

export function getEffectiveAtk(fighter: FighterInstance): number {
  return Math.max(
    0,
    Math.floor(
      fighter.baseAtk + fighter.buffAtk + fighter.tempAtk + (fighter.auraAtk ?? 0),
    ),
  );
}

export function getEffectiveMaxHp(fighter: FighterInstance): number {
  return Math.max(0, Math.floor(fighter.baseHp + fighter.buffHp + fighter.tempHp));
}

export function hasKeyword(fighter: FighterInstance, keyword: Keyword): boolean {
  return fighter.keywords.includes(keyword) || (keyword === "RUSH" && fighter.tempRush);
}

export function hasGuard(state: GameState, player: PlayerId): boolean {
  return state.players[player].board.some(
    (fighter) =>
      fighter !== null && fighter !== undefined && fighter.hp > 0 && hasKeyword(fighter, "GUARD"),
  );
}

/** GUARD restricts normal Leader attacks, never explicit ability damage. */
export function canTargetLeader(state: GameState, defender: PlayerId): boolean {
  return !hasGuard(state, defender);
}

export function getFatigueDamage(fatigueCount: number): number {
  return Math.max(0, Math.floor(fatigueCount)) * FATIGUE_DAMAGE;
}

export function calculateDamage(amount: number): number {
  return Math.max(0, Math.floor(amount));
}

export function checkGameOver(state: GameState): PlayerId | "DRAW" | null {
  const player0Dead = state.players[0].leaderHp <= 0;
  const player1Dead = state.players[1].leaderHp <= 0;
  if (player0Dead && player1Dead) return "DRAW";
  if (player0Dead) return 1;
  if (player1Dead) return 0;
  return null;
}

export function isLeaderAbilityEligible(state: GameState, player: PlayerId): boolean {
  if (state.phase !== "PLAYING" || state.activePlayer !== player) return false;
  const playerState = state.players[player];
  return (
    playerState.leaderHp > 0 &&
    !playerState.leaderAbilityUsedThisTurn &&
    playerState.leader.abilityTrigger.kind === "ACTIVE_ONCE_PER_TURN"
  );
}

export function canAttack(state: GameState, player: PlayerId, slot: number): boolean {
  if (state.phase !== "PLAYING" || state.activePlayer !== player) return false;
  if (!Number.isInteger(slot) || slot < 0 || slot >= BOARD_SLOTS) return false;
  const fighter = state.players[player].board[slot];
  if (fighter === null || fighter === undefined || fighter.hp <= 0) return false;
  return (
    fighter.stunTurns <= 0 &&
    !fighter.summoningSickness &&
    fighter.attacksRemaining > 0
  );
}

export function getValidAttackTargets(
  state: GameState,
  player: PlayerId,
  attackerSlot: number,
): AttackTarget[] {
  if (!canAttack(state, player, attackerSlot)) return [];
  const defender: PlayerId = player === 0 ? 1 : 0;
  const targets: AttackTarget[] = [];
  if (canTargetLeader(state, defender)) targets.push({ kind: "LEADER" });
  const board = state.players[defender].board;
  for (let slot = 0; slot < BOARD_SLOTS; slot++) {
    const fighter = board[slot];
    if (fighter !== null && fighter !== undefined && fighter.hp > 0) {
      targets.push({ kind: "FIGHTER", slot });
    }
  }
  return targets;
}

/** Flatten ordered sequences and select a zero-based CHOOSE_ONE branch. */
export function flattenEffect(effect: AbilityEffect, choice = 0): AbilityEffect[] {
  if (effect.kind === "SEQUENCE") {
    return effect.effects.flatMap((child) => flattenEffect(child, choice));
  }
  if (effect.kind === "CHOOSE_ONE") {
    const selected = effect.options[choice];
    return selected ? flattenEffect(selected, choice) : [];
  }
  return [effect];
}

function effectTarget(effect: AbilityEffect): AbilityTarget | null {
  switch (effect.kind) {
    case "DEAL_DAMAGE":
    case "HEAL":
    case "BUFF_ATK":
    case "BUFF_HP":
    case "GRANT_SHIELD":
    case "GRANT_RUSH":
    case "STUN":
      return effect.target;
    default:
      return null;
  }
}

function isAutomaticTarget(effect: AbilityEffect): boolean {
  return effect.kind === "GRANT_SHIELD" && effect.automaticTarget === true;
}

function isSingleTargetEffect(effect: AbilityEffect): boolean {
  const target = effectTarget(effect);
  return (
    target === "ENEMY_LEADER" ||
    target === "ALLY_LEADER" ||
    target === "ENEMY_FIGHTER" ||
    target === "ALLY_FIGHTER"
  );
}

function targetMatchesEffect(
  state: GameState,
  controller: PlayerId,
  effect: AbilityEffect,
  target: TechniqueTarget,
): boolean {
  const expectedTarget = effectTarget(effect);
  const defender: PlayerId = controller === 0 ? 1 : 0;
  switch (expectedTarget) {
    case "ENEMY_LEADER":
      return target.kind === "LEADER" && target.side === defender;
    case "ALLY_LEADER":
      return target.kind === "LEADER" && target.side === controller;
    case "ENEMY_FIGHTER":
    case "ALLY_FIGHTER": {
      if (target.kind !== "FIGHTER") return false;
      const expectedSide = expectedTarget === "ENEMY_FIGHTER" ? defender : controller;
      if (target.side !== expectedSide) return false;
      if (!Number.isInteger(target.slot) || target.slot < 0 || target.slot >= BOARD_SLOTS) {
        return false;
      }
      const fighter = state.players[target.side].board[target.slot];
      return fighter !== null && fighter !== undefined && fighter.hp > 0;
    }
    default:
      return target.kind === "NONE";
  }
}

function allTargetCandidates(state: GameState): TechniqueTarget[] {
  const candidates: TechniqueTarget[] = [{ kind: "NONE" }];
  for (const side of [0, 1] as const) {
    candidates.push({ kind: "LEADER", side });
    for (let slot = 0; slot < BOARD_SLOTS; slot++) {
      const fighter = state.players[side].board[slot];
      if (fighter !== null && fighter !== undefined && fighter.hp > 0) {
        candidates.push({ kind: "FIGHTER", side, slot });
      }
    }
  }
  return candidates;
}

function targetsForEffects(
  state: GameState,
  controller: PlayerId,
  effects: AbilityEffect[],
  includeLeaders: boolean,
): TechniqueTarget[] {
  const requirements = effects.filter(isSingleTargetEffect);
  const candidates = allTargetCandidates(state).filter(
    (candidate) => includeLeaders || candidate.kind !== "LEADER",
  );
  if (requirements.length === 0) return [{ kind: "NONE" }];
  return candidates.filter((candidate) =>
    requirements.every((effect) => targetMatchesEffect(state, controller, effect, candidate)),
  );
}

export function getValidTechniqueTargets(
  state: GameState,
  player: PlayerId,
  cardId: string,
): TechniqueTarget[] {
  const card = getCardById(cardId);
  if (card === undefined || card.type !== "TECHNIQUE") return [];
  const effects = (card.effects ?? []).flatMap((effect) => flattenEffect(effect));
  return targetsForEffects(state, player, effects, true);
}

/** Valid optional targets for a Fighter's ON_SUMMON ability. */
export function getValidSummonAbilityTargets(
  state: GameState,
  player: PlayerId,
  cardId: string,
): TechniqueTarget[] {
  const card = getCardById(cardId);
  if (!card || card.type !== "FIGHTER" || !card.abilityEffect) return [];
  const triggers = card.abilityTriggers ?? (card.abilityTrigger ? [card.abilityTrigger] : []);
  if (!triggers.some((trigger) => trigger.kind === "ON_SUMMON")) return [];
  return targetsForEffects(state, player, flattenEffect(card.abilityEffect), true).filter(
    (target) => target.kind !== "NONE",
  );
}

/**
 * Leader Fighter targets are explicit unless marked automatic. Leader HEAL and
 * other self effects need no click and therefore return a single NONE target.
 */
export function getValidLeaderAbilityTargets(
  state: GameState,
  player: PlayerId,
  choice = 0,
): TechniqueTarget[] {
  if (!isLeaderAbilityEligible(state, player)) return [];
  const effect = state.players[player].leader.abilityEffect;
  const effects = flattenEffect(effect, choice);
  const fighterRequirements = effects.filter((candidate) => {
    const target = effectTarget(candidate);
    return target === "ENEMY_FIGHTER" || target === "ALLY_FIGHTER";
  });
  if (fighterRequirements.length === 0) return [{ kind: "NONE" }];

  const explicit = fighterRequirements.filter((candidate) => !isAutomaticTarget(candidate));
  if (explicit.length > 0) {
    return targetsForEffects(state, player, explicit, false).filter(
      (target) => target.kind === "FIGHTER",
    );
  }

  // Automatic effects still need at least one legal recipient, but do not
  // ask the player to choose which one (the reducer picks lowest current HP).
  const automaticTargets = targetsForEffects(state, player, fighterRequirements, false);
  return automaticTargets.some((target) => target.kind === "FIGHTER")
    ? [{ kind: "NONE" }]
    : [];
}

function techniqueTargetEqual(a: TechniqueTarget, b: TechniqueTarget): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === "NONE" && b.kind === "NONE") return true;
  if (a.kind === "LEADER" && b.kind === "LEADER") return a.side === b.side;
  if (a.kind === "FIGHTER" && b.kind === "FIGHTER") {
    return a.side === b.side && a.slot === b.slot;
  }
  return false;
}

function validChoice(effect: AbilityEffect, choice: number): boolean {
  if (effect.kind !== "CHOOSE_ONE") return choice === 0;
  return Number.isInteger(choice) && choice >= 0 && choice < effect.options.length;
}

export function isLegalAction(state: GameState, action: Action): ValidationResult {
  if (state.phase !== "PLAYING") return { legal: false, reason: "GAME_OVER" };
  if (action.player !== 0 && action.player !== 1) {
    return { legal: false, reason: "INVALID_PLAYER" };
  }
  if (action.player !== state.activePlayer) {
    return { legal: false, reason: "NOT_ACTIVE_PLAYER" };
  }
  const playerState = state.players[action.player];
  const defender: PlayerId = action.player === 0 ? 1 : 0;

  switch (action.type) {
    case "SUMMON_FIGHTER": {
      const card = getCardById(action.cardId);
      if (card === undefined) return { legal: false, reason: "UNKNOWN_CARD" };
      if (card.type !== "FIGHTER") return { legal: false, reason: "NOT_A_FIGHTER" };
      if (!playerState.hand.includes(action.cardId)) {
        return { legal: false, reason: "NOT_IN_HAND" };
      }
      if (!Number.isInteger(action.slot) || action.slot < 0 || action.slot >= BOARD_SLOTS) {
        return { legal: false, reason: "BAD_SLOT" };
      }
      if (playerState.board[action.slot] !== null) {
        return { legal: false, reason: "SLOT_OCCUPIED" };
      }
      if (playerState.energy < card.cost) {
        return { legal: false, reason: "INSUFFICIENT_ENERGY" };
      }
      if (action.abilityTarget !== undefined) {
        const validTargets = getValidSummonAbilityTargets(state, action.player, card.id);
        if (!validTargets.some((target) => techniqueTargetEqual(target, action.abilityTarget ?? { kind: "NONE" }))) {
          return { legal: false, reason: "INVALID_ABILITY_TARGET" };
        }
      }
      return { legal: true };
    }
    case "ATTACK": {
      if (!canAttack(state, action.player, action.attackerSlot)) {
        return { legal: false, reason: "CANNOT_ATTACK" };
      }
      if (action.target.kind === "LEADER") {
        return canTargetLeader(state, defender)
          ? { legal: true }
          : { legal: false, reason: "GUARD_BLOCKS_LEADER" };
      }
      if (action.target.kind !== "FIGHTER") {
        return { legal: false, reason: "INVALID_TARGET" };
      }
      const slot = action.target.slot;
      if (!Number.isInteger(slot) || slot < 0 || slot >= BOARD_SLOTS) {
        return { legal: false, reason: "BAD_TARGET_SLOT" };
      }
      const target = state.players[defender].board[slot];
      if (target === null || target === undefined || target.hp <= 0) {
        return { legal: false, reason: "NO_TARGET" };
      }
      return { legal: true };
    }
    case "CAST_TECHNIQUE": {
      const card = getCardById(action.cardId);
      if (card === undefined) return { legal: false, reason: "UNKNOWN_CARD" };
      if (card.type !== "TECHNIQUE") return { legal: false, reason: "NOT_A_TECHNIQUE" };
      if (!playerState.hand.includes(action.cardId)) {
        return { legal: false, reason: "NOT_IN_HAND" };
      }
      if (playerState.energy < card.cost) {
        return { legal: false, reason: "INSUFFICIENT_ENERGY" };
      }
      const validTargets = getValidTechniqueTargets(state, action.player, action.cardId);
      if (!validTargets.some((target) => techniqueTargetEqual(target, action.target))) {
        return { legal: false, reason: "INVALID_TARGET" };
      }
      return { legal: true };
    }
    case "PLAY_DOMAIN": {
      const card = getCardById(action.cardId);
      if (card === undefined) return { legal: false, reason: "UNKNOWN_CARD" };
      if (card.type !== "DOMAIN") return { legal: false, reason: "NOT_A_DOMAIN" };
      if (!playerState.hand.includes(action.cardId)) {
        return { legal: false, reason: "NOT_IN_HAND" };
      }
      if (playerState.energy < card.cost) {
        return { legal: false, reason: "INSUFFICIENT_ENERGY" };
      }
      return { legal: true };
    }
    case "USE_LEADER_ABILITY": {
      if (!isLeaderAbilityEligible(state, action.player)) {
        return { legal: false, reason: "LEADER_ABILITY_NOT_ELIGIBLE" };
      }
      const choice = action.choice ?? 0;
      if (!validChoice(playerState.leader.abilityEffect, choice)) {
        return { legal: false, reason: "INVALID_ABILITY_CHOICE" };
      }
      const target = action.target ?? { kind: "NONE" };
      const validTargets = getValidLeaderAbilityTargets(state, action.player, choice);
      return validTargets.some((candidate) => techniqueTargetEqual(candidate, target))
        ? { legal: true }
        : { legal: false, reason: "INVALID_ABILITY_TARGET" };
    }
    case "END_TURN":
      return { legal: true };
  }
}

export function validateDeckComposition(deck: readonly string[]): ValidationResult {
  if (deck.length !== 20) {
    return {
      legal: false,
      reason: `DECK_MUST_CONTAIN_20_CARDS (received ${deck.length})`,
    };
  }
  const counts: Record<string, number> = {};
  for (const cardId of deck) {
    if (getCardById(cardId) === undefined) {
      return { legal: false, reason: `UNKNOWN_CARD: ${cardId}` };
    }
    counts[cardId] = (counts[cardId] ?? 0) + 1;
    if (counts[cardId] > 2) {
      return { legal: false, reason: `MAX_TWO_COPIES: ${cardId}` };
    }
  }
  return { legal: true };
}

export function getEmptySlots(state: GameState, player: PlayerId): number[] {
  const slots: number[] = [];
  for (let slot = 0; slot < BOARD_SLOTS; slot++) {
    if (state.players[player].board[slot] === null) slots.push(slot);
  }
  return slots;
}

export function areTechniqueTargetsEqual(a: TechniqueTarget, b: TechniqueTarget): boolean {
  return techniqueTargetEqual(a, b);
}

export function getRuleCard(cardId: string): Card | undefined {
  return getCardById(cardId);
}
