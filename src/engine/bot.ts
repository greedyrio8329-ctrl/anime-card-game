import { getCardById } from "../data/cards";
import {
  flattenEffect,
  getEffectiveAtk,
  getEmptySlots,
  getValidAttackTargets,
  getValidLeaderAbilityTargets,
  getValidSummonAbilityTargets,
  getValidTechniqueTargets,
  isLeaderAbilityEligible,
  isLegalAction,
} from "./rules";
import type {
  AbilityEffect,
  Action,
  AttackTarget,
  Card,
  FighterInstance,
  GameState,
  PlayerId,
  TechniqueTarget,
} from "./types";

function otherPlayer(player: PlayerId): PlayerId {
  return player === 0 ? 1 : 0;
}

function legal(state: GameState, action: Action): Action | null {
  return isLegalAction(state, action).legal ? action : null;
}

function effectsOf(effect: AbilityEffect | undefined, choice = 0): AbilityEffect[] {
  return effect ? flattenEffect(effect, choice) : [];
}

function hasTrigger(fighter: FighterInstance, trigger: "ON_ATTACK" | "ON_SUMMON"): boolean {
  const triggers = fighter.abilityTriggers ?? (fighter.abilityTrigger ? [fighter.abilityTrigger] : []);
  return triggers.some((candidate) => candidate.kind === trigger);
}

function directLeaderDamage(effect: AbilityEffect | undefined): number {
  return effectsOf(effect).reduce((total, candidate) => {
    if (candidate.kind !== "DEAL_DAMAGE") return total;
    const primary = candidate.target === "ENEMY_LEADER" ? candidate.amount : 0;
    return total + Math.max(0, primary) + Math.max(0, candidate.leaderSplash ?? 0);
  }, 0);
}

function fighterOnAttackDamage(fighter: FighterInstance): number {
  return hasTrigger(fighter, "ON_ATTACK") ? directLeaderDamage(fighter.abilityEffect) : 0;
}

function fighterAttackPower(fighter: FighterInstance): number {
  let power = getEffectiveAtk(fighter);
  if (hasTrigger(fighter, "ON_ATTACK")) {
    for (const effect of effectsOf(fighter.abilityEffect)) {
      if (effect.kind === "BUFF_ATK" && effect.target === "SELF") power += effect.amount;
    }
  }
  return Math.max(0, Math.floor(power));
}

function livingFighters(state: GameState, side: PlayerId): FighterInstance[] {
  return state.players[side].board.filter(
    (fighter): fighter is FighterInstance => fighter !== null && fighter.hp > 0,
  );
}

function techniqueTargetScore(
  state: GameState,
  controller: PlayerId,
  card: Card,
  target: TechniqueTarget,
): number {
  const defender = otherPlayer(controller);
  let score = 0;
  for (const effect of (card.effects ?? []).flatMap((candidate) => effectsOf(candidate))) {
    switch (effect.kind) {
      case "DRAW_CARDS":
        score += effect.amount * 45;
        break;
      case "GAIN_ENERGY":
        score += effect.amount * 30;
        break;
      case "DEAL_DAMAGE": {
        const amount = Math.max(0, effect.amount);
        if (effect.target === "ENEMY_LEADER" && target.kind === "LEADER" && target.side === defender) {
          score += amount * 2;
        } else if (effect.target === "ENEMY_FIGHTER" && target.kind === "FIGHTER" && target.side === defender) {
          const fighter = state.players[defender].board[target.slot];
          if (fighter) {
            if (effect.executeBelowHp !== undefined && fighter.hp <= effect.executeBelowHp) {
              score += 4_000 + fighter.baseAtk;
            } else {
              const effectiveHp = fighter.hp + (effect.piercing ? 0 : fighter.shield);
              score += Math.min(amount, effectiveHp) * 1.2;
              if (amount >= effectiveHp) score += 700 + fighter.baseAtk * 0.25;
              if (effect.piercing) score += 100;
            }
          }
        } else if (effect.target === "ALL_ENEMY_FIGHTERS") {
          const targets = livingFighters(state, defender);
          score += amount * targets.length * 0.8;
          score += targets.filter((fighter) => fighter.hp + fighter.shield <= amount).length * 500;
        } else if (effect.target === "RANDOM_ENEMY_FIGHTER") {
          score += amount * livingFighters(state, defender).length * 0.45;
        }
        if (effect.leaderSplash !== undefined) score += effect.leaderSplash * 2;
        break;
      }
      case "HEAL":
        if (effect.target === "ALLY_LEADER" && target.kind === "LEADER" && target.side === controller) {
          score += Math.min(effect.amount, state.players[controller].leader.hp - state.players[controller].leaderHp);
        }
        break;
      case "BUFF_ATK": {
        const count = effect.target === "ALL_ALLY_FIGHTERS"
          ? livingFighters(state, controller).length
          : effect.target === "ALL_ENEMY_FIGHTERS"
            ? livingFighters(state, defender).length
            : 1;
        const sign = effect.target.startsWith("ALL_ENEMY") ? -1 : 1;
        score += effect.amount * count * sign * (effect.duration === "PERMANENT" ? 0.8 : 0.45);
        break;
      }
      case "BUFF_HP":
        score += effect.amount * 0.35;
        break;
      case "GRANT_SHIELD":
        score += effect.amount * 0.45;
        break;
      case "GRANT_RUSH":
        score += 180;
        break;
      case "STUN":
        score += 260 * effect.turns * Math.max(1, livingFighters(state, defender).length);
        break;
      case "SEQUENCE":
      case "CHOOSE_ONE":
        break;
    }
  }
  return score;
}

function bestTechniqueAction(
  state: GameState,
  player: PlayerId,
  card: Card,
): { action: Action; score: number } | null {
  if (card.type !== "TECHNIQUE" || state.players[player].energy < card.cost) return null;
  const targets = getValidTechniqueTargets(state, player, card.id);
  let best: { action: Action; score: number } | null = null;
  for (const target of targets) {
    const action: Action = { type: "CAST_TECHNIQUE", player, cardId: card.id, target };
    if (!isLegalAction(state, action).legal) continue;
    const score = techniqueTargetScore(state, player, card, target) + card.cost * 12;
    if (best === null || score > best.score) best = { action, score };
  }
  return best;
}

function leaderAbilityCandidates(state: GameState, player: PlayerId): { action: Action; score: number }[] {
  if (!isLeaderAbilityEligible(state, player)) return [];
  const playerState = state.players[player];
  const root = playerState.leader.abilityEffect;
  const choices = root.kind === "CHOOSE_ONE" ? root.options.map((_, index) => index) : [0];
  const candidates: { action: Action; score: number }[] = [];

  for (const choice of choices) {
    const targets = getValidLeaderAbilityTargets(state, player, choice);
    for (const target of targets) {
      const action: Action = { type: "USE_LEADER_ABILITY", player, choice, target };
      if (!isLegalAction(state, action).legal) continue;
      let score = 0;
      for (const effect of effectsOf(root, choice)) {
        switch (effect.kind) {
          case "HEAL":
            if (effect.target === "ALLY_LEADER") {
              const missing = playerState.leader.hp - playerState.leaderHp;
              score += Math.min(effect.amount, missing) * 1.15 + (missing > 0 ? 60 : 0);
            }
            break;
          case "GRANT_SHIELD":
            score += 100 + effect.amount * 0.3;
            break;
          case "BUFF_ATK":
            score += Math.max(0, effect.amount) * 0.55 + (effect.duration === "PERMANENT" ? 80 : 30);
            break;
          case "GRANT_RUSH": {
            const fighter = target.kind === "FIGHTER" ? state.players[target.side].board[target.slot] : null;
            score += fighter?.summoningSickness ? 240 : 70;
            break;
          }
          case "DEAL_DAMAGE":
            if (effect.target === "ENEMY_LEADER") score += effect.amount * 2;
            break;
          default:
            score += 25;
            break;
        }
      }
      if (score > 0) candidates.push({ action, score });
    }
  }
  return candidates;
}

function bestLeaderAbility(state: GameState, player: PlayerId): Action | null {
  let best: { action: Action; score: number } | null = null;
  for (const candidate of leaderAbilityCandidates(state, player)) {
    if (best === null || candidate.score > best.score) best = candidate;
  }
  return best?.action ?? null;
}

function lethalAction(state: GameState, player: PlayerId): Action | null {
  const defender = otherPlayer(player);
  const enemyHp = state.players[defender].leaderHp;
  if (enemyHp <= 0) return null;

  for (const candidate of leaderAbilityCandidates(state, player)) {
    if (candidate.action.type !== "USE_LEADER_ABILITY") continue;
    const choice = candidate.action.choice ?? 0;
    if (directLeaderDamage(state.players[player].leader.abilityEffect) >= enemyHp) {
      // CHOOSE_ONE branches are checked by actually scoring their flattened effects.
      const root = state.players[player].leader.abilityEffect;
      const branchDamage = root.kind === "CHOOSE_ONE"
        ? directLeaderDamage(root.options[choice])
        : directLeaderDamage(root);
      if (branchDamage >= enemyHp) return candidate.action;
    }
  }

  for (const cardId of new Set(state.players[player].hand)) {
    const card = getCardById(cardId);
    if (!card || card.type !== "TECHNIQUE") continue;
    const direct = (card.effects ?? []).reduce((sum, effect) => sum + directLeaderDamage(effect), 0);
    if (direct < enemyHp) continue;
    const candidate = bestTechniqueAction(state, player, card);
    if (candidate && legal(state, candidate.action)) return candidate.action;
  }

  for (let attackerSlot = 0; attackerSlot < 6; attackerSlot++) {
    const attacker = state.players[player].board[attackerSlot];
    if (!attacker) continue;
    for (const target of getValidAttackTargets(state, player, attackerSlot)) {
      const damage = fighterAttackPower(attacker) + fighterOnAttackDamage(attacker);
      if (target.kind === "LEADER" && damage >= enemyHp) {
        const action = legal(state, { type: "ATTACK", player, attackerSlot, target });
        if (action) return action;
      }
    }
  }
  return null;
}

function attackScore(
  state: GameState,
  player: PlayerId,
  attackerSlot: number,
  target: AttackTarget,
): number {
  const defender = otherPlayer(player);
  const attacker = state.players[player].board[attackerSlot];
  if (!attacker) return Number.NEGATIVE_INFINITY;
  const power = fighterAttackPower(attacker);
  const abilityDamage = fighterOnAttackDamage(attacker);
  if (target.kind === "LEADER") return 1_000 + power + abilityDamage * 2;

  const defenderFighter = state.players[defender].board[target.slot];
  if (!defenderFighter) return Number.NEGATIVE_INFINITY;
  const defenderEffectiveHp = defenderFighter.hp + defenderFighter.shield;
  const killsDefender = power >= defenderEffectiveHp;
  const firstStrike = attacker.keywords.includes("FIRST_STRIKE");
  const counterPower = defenderFighter.stunTurns > 0 || (killsDefender && firstStrike)
    ? 0
    : getEffectiveAtk(defenderFighter);
  const attackerEffectiveHp = attacker.hp + attacker.shield;
  const attackerDies = counterPower >= attackerEffectiveHp;

  let score = power * 0.15 + abilityDamage * 2;
  if (killsDefender) score += 450 + defenderFighter.baseAtk * 0.35;
  if (attackerDies) score -= 500 + attacker.baseAtk * 0.35;
  if (counterPower > 0 && !killsDefender) score -= counterPower * 0.2;
  if (defenderFighter.keywords.includes("GUARD")) score += 100;
  return score;
}

function bestAttack(state: GameState, player: PlayerId): Action | null {
  let best: { action: Action; score: number } | null = null;
  for (let attackerSlot = 0; attackerSlot < 6; attackerSlot++) {
    for (const target of getValidAttackTargets(state, player, attackerSlot)) {
      const action: Action = { type: "ATTACK", player, attackerSlot, target };
      if (!isLegalAction(state, action).legal) continue;
      const score = attackScore(state, player, attackerSlot, target);
      if (best === null || score > best.score) best = { action, score };
    }
  }
  return best && best.score > 0 ? best.action : null;
}

function summonScore(state: GameState, player: PlayerId, card: Card): number {
  const keywordBonus =
    (card.keywords.includes("RUSH") ? 100 : 0) +
    (card.keywords.includes("GUARD") ? 80 : 0) +
    (card.keywords.includes("FIRST_STRIKE") ? 90 : 0);
  const exactCurveBonus = state.players[player].energy === card.cost ? 60 : 0;
  let abilityBonus = card.abilityEffect ? 80 : 0;
  for (const effect of effectsOf(card.abilityEffect)) {
    if (effect.kind === "DEAL_DAMAGE") {
      if (effect.executeBelowHp !== undefined) abilityBonus += 400;
      if (effect.target === "ALL_ENEMY_FIGHTERS") {
        abilityBonus += effect.amount * livingFighters(state, otherPlayer(player)).length * 0.3;
      }
      abilityBonus += directLeaderDamage(effect) * 0.3;
    } else if (effect.kind === "DRAW_CARDS") {
      abilityBonus += effect.amount * 80;
    }
  }
  return (
    card.cost * 100 +
    card.atk * 0.2 +
    card.hp * 0.08 +
    (card.shield ?? 0) * 0.08 +
    keywordBonus +
    exactCurveBonus +
    abilityBonus
  );
}

function bestSummonTarget(state: GameState, player: PlayerId, card: Card): TechniqueTarget | undefined {
  const targets = getValidSummonAbilityTargets(state, player, card.id).filter(
    (target): target is Extract<TechniqueTarget, { kind: "FIGHTER" }> => target.kind === "FIGHTER",
  );
  targets.sort((a, b) => {
    const fighterA = state.players[a.side].board[a.slot];
    const fighterB = state.players[b.side].board[b.slot];
    return (fighterA?.hp ?? 0) - (fighterB?.hp ?? 0) || a.slot - b.slot;
  });
  return targets[0];
}

function bestCardPlay(state: GameState, player: PlayerId): Action | null {
  const playerState = state.players[player];
  const emptySlots = getEmptySlots(state, player);
  const candidates: { action: Action; score: number }[] = [];
  const consider = (action: Action, score: number): void => {
    if (isLegalAction(state, action).legal) candidates.push({ action, score });
  };

  for (const cardId of new Set(playerState.hand)) {
    const card = getCardById(cardId);
    if (!card || playerState.energy < card.cost) continue;
    if (card.type === "FIGHTER" && emptySlots.length > 0) {
      const slot = emptySlots[0];
      if (slot !== undefined) {
        consider(
          {
            type: "SUMMON_FIGHTER",
            player,
            cardId,
            slot,
            abilityTarget: bestSummonTarget(state, player, card),
          },
          summonScore(state, player, card),
        );
      }
    } else if (card.type === "TECHNIQUE") {
      const candidate = bestTechniqueAction(state, player, card);
      if (candidate && candidate.score > 0) consider(candidate.action, candidate.score);
    } else if (card.type === "DOMAIN") {
      if (playerState.domain?.cardId === card.id) continue;
      const allies = livingFighters(state, player).length;
      const enemies = livingFighters(state, otherPlayer(player)).length;
      const impact = card.id === "infinite_void"
        ? 350 + enemies * 100
        : 220 + allies * 100;
      const replacementPenalty = playerState.domain ? 100 : 0;
      consider(
        { type: "PLAY_DOMAIN", player, cardId },
        card.cost * 35 + impact - replacementPenalty,
      );
    }
  }
  let best: { action: Action; score: number } | null = null;
  for (const candidate of candidates) {
    if (best === null || candidate.score > best.score) best = candidate;
  }
  return best?.action ?? null;
}

/** Choose one legal deterministic heuristic action for the active player. */
export function chooseBotAction(
  state: GameState,
  player: PlayerId = state.activePlayer,
): Action {
  if (state.phase === "PLAYING" && state.activePlayer === player) {
    const lethal = lethalAction(state, player);
    if (lethal) return lethal;
    const ability = bestLeaderAbility(state, player);
    if (ability) return ability;
    const attack = bestAttack(state, player);
    if (attack) return attack;
    const cardPlay = bestCardPlay(state, player);
    if (cardPlay) return cardPlay;
  }
  return { type: "END_TURN", player };
}

export const getBotAction = chooseBotAction;
export const selectBotAction = chooseBotAction;
