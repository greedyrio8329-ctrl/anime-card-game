import { getCardById } from "../data/cards";
import { rngNext, rngShuffle } from "./rng";
import {
  BOARD_SLOTS,
  LEADER_STARTING_HP,
  MAX_ENERGY,
  calculateDamage,
  checkGameOver,
  getEffectiveAtk,
  getEffectiveMaxHp,
  getFatigueDamage,
  hasKeyword,
  isLegalAction,
  validateDeckComposition,
} from "./rules";
import type {
  AbilityEffect,
  AbilityTarget,
  AbilityTrigger,
  Action,
  BattleEvent,
  Card,
  FighterInstance,
  GameState,
  LeaderCard,
  MatchConfig,
  PlayerId,
  PlayerState,
  TechniqueTarget,
} from "./types";

export interface ActionResult {
  state: GameState;
  events: BattleEvent[];
}

interface SourceRef {
  side: PlayerId;
  slot?: number;
  instanceId: string;
  name: string;
}

interface DamageOptions {
  piercing?: boolean;
  executeBelowHp?: number;
}

function otherPlayer(player: PlayerId): PlayerId {
  return player === 0 ? 1 : 0;
}

function cloneTrigger(trigger: AbilityTrigger): AbilityTrigger {
  return { ...trigger };
}

function cloneEffect(effect: AbilityEffect): AbilityEffect {
  if (effect.kind === "SEQUENCE") {
    return { ...effect, effects: effect.effects.map(cloneEffect) };
  }
  if (effect.kind === "CHOOSE_ONE") {
    return { ...effect, options: effect.options.map(cloneEffect) };
  }
  return { ...effect };
}

function cloneLeader(leader: LeaderCard): LeaderCard {
  return {
    ...leader,
    abilityTrigger: cloneTrigger(leader.abilityTrigger),
    abilityEffect: cloneEffect(leader.abilityEffect),
  };
}

function cloneFighter(fighter: FighterInstance): FighterInstance {
  return {
    ...fighter,
    keywords: [...fighter.keywords],
    abilityTrigger: fighter.abilityTrigger ? cloneTrigger(fighter.abilityTrigger) : undefined,
    abilityTriggers: fighter.abilityTriggers?.map(cloneTrigger),
    abilityEffect: fighter.abilityEffect ? cloneEffect(fighter.abilityEffect) : undefined,
  };
}

function clonePlayer(player: PlayerState): PlayerState {
  return {
    ...player,
    leader: cloneLeader(player.leader),
    deck: [...player.deck],
    hand: [...player.hand],
    discard: [...player.discard],
    board: player.board.map((fighter) => fighter ? cloneFighter(fighter) : null),
    domain: player.domain === null ? null : {
      ...player.domain,
      effectTrigger: player.domain.effectTrigger
        ? cloneTrigger(player.domain.effectTrigger)
        : undefined,
      effect: player.domain.effect ? cloneEffect(player.domain.effect) : undefined,
    },
  };
}

function cloneState(state: GameState): GameState {
  return {
    ...state,
    players: [clonePlayer(state.players[0]), clonePlayer(state.players[1])],
  };
}

export function createInitialState(config: MatchConfig): GameState {
  for (const deck of config.decks) {
    const validation = validateDeckComposition(deck);
    if (!validation.legal) {
      throw new Error(`Invalid match deck: ${validation.reason ?? "UNKNOWN_REASON"}`);
    }
  }
  for (const leader of config.leaders) {
    if (leader.hp !== LEADER_STARTING_HP) {
      throw new Error(`Invalid Leader ${leader.id}: Leaders must start at 7500 HP`);
    }
  }

  let rngState = config.seed >>> 0;
  const shuffled0 = rngShuffle(config.decks[0], rngState);
  rngState = shuffled0.state;
  const shuffled1 = rngShuffle(config.decks[1], rngState);
  rngState = shuffled1.state;

  let firstPlayer: PlayerId;
  if (config.firstPlayer !== undefined) {
    firstPlayer = config.firstPlayer;
  } else {
    const roll = rngNext(rngState);
    rngState = roll.state;
    firstPlayer = roll.value < 0.5 ? 0 : 1;
  }

  const makePlayer = (
    playerId: PlayerId,
    shuffledDeck: string[],
    leader: LeaderCard,
  ): PlayerState => {
    const isFirst = firstPlayer === playerId;
    return {
      playerId,
      leader: cloneLeader(leader),
      leaderHp: leader.hp,
      deck: shuffledDeck.slice(4),
      hand: shuffledDeck.slice(0, 4),
      discard: [],
      board: Array.from({ length: BOARD_SLOTS }, () => null),
      domain: null,
      energy: isFirst ? 1 : 0,
      maxEnergy: isFirst ? 1 : 0,
      fatigueCount: 0,
      leaderAbilityUsedThisTurn: false,
    };
  };

  return {
    seed: config.seed >>> 0,
    rngState,
    turn: 1,
    activePlayer: firstPlayer,
    phase: "PLAYING",
    winner: null,
    players: [
      makePlayer(0, shuffled0.shuffled, config.leaders[0]),
      makePlayer(1, shuffled1.shuffled, config.leaders[1]),
    ],
    nextInstanceId: 1,
    matchStarted: false,
  };
}

function emitSignature(
  events: BattleEvent[],
  player: PlayerId,
  sourceId: string,
  sourceName: string,
  abilityName: string,
  trigger: AbilityTrigger["kind"],
): void {
  events.push({
    type: "SIGNATURE_ABILITY_TRIGGERED",
    player,
    sourceId,
    sourceName,
    abilityName,
    trigger,
  });
}

function finishIfGameOver(state: GameState, events: BattleEvent[]): void {
  if (state.phase !== "PLAYING") return;
  const winner = checkGameOver(state);
  if (winner === null) return;
  state.phase = "GAME_OVER";
  state.winner = winner;
  events.push({
    type: "GAME_OVER",
    winner,
    reason: winner === "DRAW"
      ? "Both Leaders reached 0 HP simultaneously"
      : `Player ${winner}'s Leader is the last one standing`,
  });
}

function removeOneFromHand(player: PlayerState, cardId: string): void {
  const index = player.hand.indexOf(cardId);
  if (index >= 0) player.hand.splice(index, 1);
}

function makeFighter(card: Card, instanceId: string): FighterInstance {
  return {
    instanceId,
    cardId: card.id,
    name: card.name,
    verse: card.verse,
    formLabel: card.formLabel,
    tier: card.tier,
    baseAtk: card.atk,
    baseHp: card.hp,
    hp: card.hp,
    shield: card.shield ?? 0,
    keywords: [...card.keywords],
    summoningSickness: !card.keywords.includes("RUSH"),
    attacksRemaining: 1,
    buffAtk: 0,
    buffHp: 0,
    tempAtk: 0,
    tempHp: 0,
    auraAtk: 0,
    tempRush: false,
    stunTurns: 0,
    abilityName: card.abilityName,
    abilityTrigger: card.abilityTrigger ? cloneTrigger(card.abilityTrigger) : undefined,
    abilityTriggers: card.abilityTriggers?.map(cloneTrigger),
    abilityEffect: card.abilityEffect ? cloneEffect(card.abilityEffect) : undefined,
    abilityOncePerTurn: card.abilityOncePerTurn,
    abilityUsedThisTurn: false,
  };
}

function fighterHasTrigger(fighter: FighterInstance, trigger: AbilityTrigger["kind"]): boolean {
  const triggers = fighter.abilityTriggers ?? (fighter.abilityTrigger ? [fighter.abilityTrigger] : []);
  return triggers.some((candidate) => candidate.kind === trigger);
}

function damageLeader(
  state: GameState,
  side: PlayerId,
  amount: number,
  events: BattleEvent[],
  source?: string,
  piercing = false,
): void {
  if (state.phase !== "PLAYING") return;
  const damage = calculateDamage(amount);
  if (damage <= 0) return;
  const player = state.players[side];
  player.leaderHp = Math.max(0, player.leaderHp - damage);
  events.push({
    type: "DAMAGE_DEALT",
    target: { kind: "LEADER", side },
    amount: damage,
    source,
    piercing,
    shieldAbsorbed: 0,
  });
  finishIfGameOver(state, events);
}

function healLeader(
  state: GameState,
  side: PlayerId,
  amount: number,
  events: BattleEvent[],
): void {
  if (state.phase !== "PLAYING") return;
  const player = state.players[side];
  if (player.leaderHp <= 0) return;
  const before = player.leaderHp;
  player.leaderHp = Math.min(player.leader.hp, player.leaderHp + Math.max(0, Math.floor(amount)));
  const healed = player.leaderHp - before;
  if (healed > 0) {
    events.push({
      type: "FIGHTER_HEALED",
      target: { kind: "LEADER", side },
      amount: healed,
      newHp: player.leaderHp,
    });
  }
}

function healFighter(
  state: GameState,
  side: PlayerId,
  slot: number,
  amount: number,
  events: BattleEvent[],
): void {
  if (state.phase !== "PLAYING") return;
  const fighter = state.players[side].board[slot];
  if (!fighter || fighter.hp <= 0) return;
  const before = fighter.hp;
  fighter.hp = Math.min(getEffectiveMaxHp(fighter), fighter.hp + Math.max(0, Math.floor(amount)));
  const healed = fighter.hp - before;
  if (healed > 0) {
    events.push({
      type: "FIGHTER_HEALED",
      target: { kind: "FIGHTER", side, slot, name: fighter.name },
      amount: healed,
      newHp: fighter.hp,
    });
  }
}

function defeatFighter(
  state: GameState,
  side: PlayerId,
  slot: number,
  events: BattleEvent[],
): void {
  const player = state.players[side];
  const defeated = player.board[slot];
  if (!defeated || defeated.hp > 0) return;
  player.board[slot] = null;
  player.discard.push(defeated.cardId);
  events.push({
    type: "FIGHTER_DEFEATED",
    side,
    slot,
    cardId: defeated.cardId,
    name: defeated.name,
  });
  if (
    fighterHasTrigger(defeated, "ON_DEATH") &&
    defeated.abilityEffect &&
    !(defeated.abilityOncePerTurn && defeated.abilityUsedThisTurn)
  ) {
    if (defeated.abilityOncePerTurn) defeated.abilityUsedThisTurn = true;
    emitSignature(
      events,
      side,
      defeated.instanceId,
      defeated.name,
      defeated.abilityName ?? defeated.name,
      "ON_DEATH",
    );
    resolveEffect(state, side, defeated.abilityEffect, events, {
      side,
      slot,
      instanceId: defeated.instanceId,
      name: defeated.name,
    });
  }
}

/** Damage through Shield unless piercing; execute checks current HP first. */
function damageFighter(
  state: GameState,
  side: PlayerId,
  slot: number,
  amount: number,
  events: BattleEvent[],
  source?: string,
  options: DamageOptions = {},
): boolean {
  if (state.phase !== "PLAYING") return false;
  const damage = calculateDamage(amount);
  if (damage <= 0) return false;
  const player = state.players[side];
  const fighter = player.board[slot];
  if (!fighter || fighter.hp <= 0) return false;

  if (options.executeBelowHp !== undefined && fighter.hp <= options.executeBelowHp) {
    const executedHp = fighter.hp;
    fighter.shield = 0;
    fighter.hp = 0;
    events.push({
      type: "DAMAGE_DEALT",
      target: { kind: "FIGHTER", side, slot, name: fighter.name },
      amount: executedHp,
      source,
      piercing: true,
      shieldAbsorbed: 0,
    });
    defeatFighter(state, side, slot, events);
    return true;
  }

  const absorbed = options.piercing ? 0 : Math.min(fighter.shield, damage);
  if (!options.piercing) fighter.shield -= absorbed;
  fighter.hp -= damage - absorbed;
  events.push({
    type: "DAMAGE_DEALT",
    target: { kind: "FIGHTER", side, slot, name: fighter.name },
    amount: damage,
    source,
    piercing: options.piercing === true,
    shieldAbsorbed: absorbed,
  });
  if (absorbed > 0 && fighter.shield === 0) {
    events.push({ type: "SHIELD_BROKEN", side, slot, name: fighter.name });
  }

  if (fighter.hp <= 0) {
    defeatFighter(state, side, slot, events);
    return true;
  }

  if (
    fighterHasTrigger(fighter, "ON_DAMAGED") &&
    fighter.abilityEffect &&
    !(fighter.abilityOncePerTurn && fighter.abilityUsedThisTurn)
  ) {
    if (fighter.abilityOncePerTurn) fighter.abilityUsedThisTurn = true;
    emitSignature(
      events,
      side,
      fighter.instanceId,
      fighter.name,
      fighter.abilityName ?? fighter.name,
      "ON_DAMAGED",
    );
    resolveEffect(state, side, fighter.abilityEffect, events, {
      side,
      slot,
      instanceId: fighter.instanceId,
      name: fighter.name,
    });
  }
  return false;
}

function drawCards(
  state: GameState,
  playerId: PlayerId,
  count: number,
  events: BattleEvent[],
): void {
  const player = state.players[playerId];
  for (let index = 0; index < count && state.phase === "PLAYING"; index++) {
    const cardId = player.deck[0];
    if (cardId === undefined) {
      player.fatigueCount += 1;
      const damage = getFatigueDamage(player.fatigueCount);
      player.leaderHp = Math.max(0, player.leaderHp - damage);
      events.push({
        type: "FATIGUE_DAMAGE",
        player: playerId,
        fatigueCount: player.fatigueCount,
        damage,
        leaderHp: player.leaderHp,
      });
      events.push({
        type: "DAMAGE_DEALT",
        target: { kind: "LEADER", side: playerId },
        amount: damage,
        source: "Fatigue",
        shieldAbsorbed: 0,
      });
      finishIfGameOver(state, events);
      continue;
    }
    player.deck.shift();
    player.hand.push(cardId);
    events.push({ type: "CARD_DRAWN", player: playerId, cardId, handSize: player.hand.length });
  }
}

function livingFighterSlots(state: GameState, side: PlayerId): number[] {
  const slots: number[] = [];
  for (let slot = 0; slot < BOARD_SLOTS; slot++) {
    const fighter = state.players[side].board[slot];
    if (fighter && fighter.hp > 0) slots.push(slot);
  }
  return slots;
}

function lowestHpSlot(state: GameState, side: PlayerId): number | null {
  let result: number | null = null;
  let lowestHp = Number.POSITIVE_INFINITY;
  for (const slot of livingFighterSlots(state, side)) {
    const fighter = state.players[side].board[slot];
    if (fighter && fighter.hp < lowestHp) {
      lowestHp = fighter.hp;
      result = slot;
    }
  }
  return result;
}

function explicitFighterSlot(
  state: GameState,
  side: PlayerId,
  explicitTarget: TechniqueTarget | undefined,
): number | null {
  if (explicitTarget?.kind !== "FIGHTER" || explicitTarget.side !== side) return null;
  const fighter = state.players[side].board[explicitTarget.slot];
  return fighter && fighter.hp > 0 ? explicitTarget.slot : null;
}

function forEachFighterTarget(
  state: GameState,
  controller: PlayerId,
  target: AbilityTarget,
  explicitTarget: TechniqueTarget | undefined,
  source: SourceRef | undefined,
  callback: (side: PlayerId, slot: number, fighter: FighterInstance) => void,
): void {
  const defender = otherPlayer(controller);
  const visit = (side: PlayerId, slot: number | null): void => {
    if (slot === null || state.phase !== "PLAYING") return;
    const fighter = state.players[side].board[slot];
    if (!fighter || fighter.hp <= 0) return;
    callback(side, slot, fighter);
  };

  switch (target) {
    case "SELF":
      if (source?.slot !== undefined) visit(source.side, source.slot);
      break;
    case "ENEMY_FIGHTER":
      visit(
        defender,
        explicitFighterSlot(state, defender, explicitTarget) ??
          (explicitTarget === undefined || explicitTarget.kind === "NONE"
            ? lowestHpSlot(state, defender)
            : null),
      );
      break;
    case "ALLY_FIGHTER":
      visit(
        controller,
        explicitFighterSlot(state, controller, explicitTarget) ??
          (explicitTarget === undefined || explicitTarget.kind === "NONE"
            ? lowestHpSlot(state, controller)
            : null),
      );
      break;
    case "ALL_ENEMY_FIGHTERS":
      for (const slot of livingFighterSlots(state, defender)) visit(defender, slot);
      break;
    case "ALL_ALLY_FIGHTERS":
      for (const slot of livingFighterSlots(state, controller)) visit(controller, slot);
      break;
    case "ALL_FIGHTERS":
      for (const slot of livingFighterSlots(state, controller)) visit(controller, slot);
      for (const slot of livingFighterSlots(state, defender)) visit(defender, slot);
      break;
    case "RANDOM_ENEMY_FIGHTER": {
      const candidates = livingFighterSlots(state, defender);
      if (candidates.length === 0) break;
      const roll = rngNext(state.rngState);
      state.rngState = roll.state;
      const index = Math.min(candidates.length - 1, Math.floor(roll.value * candidates.length));
      visit(defender, candidates[index] ?? null);
      break;
    }
    case "ENEMY_LEADER":
    case "ALLY_LEADER":
      break;
  }
}

function refreshDomainAuras(state: GameState): void {
  for (const side of [0, 1] as const) {
    const aura = state.players[otherPlayer(side)].domain?.enemyAtkAura ?? 0;
    for (const fighter of state.players[side].board) {
      if (fighter) fighter.auraAtk = aura;
    }
  }
}

function buffFighters(
  state: GameState,
  controller: PlayerId,
  effect: AbilityEffect,
  events: BattleEvent[],
  source: SourceRef | undefined,
  explicitTarget: TechniqueTarget | undefined,
  buffType: "ATK" | "HP" | "SHIELD",
): void {
  if (effect.kind !== "BUFF_ATK" && effect.kind !== "BUFF_HP" && effect.kind !== "GRANT_SHIELD") {
    return;
  }
  const rawAmount = Math.floor(effect.amount);
  if (rawAmount === 0) return;
  forEachFighterTarget(
    state,
    controller,
    effect.target,
    explicitTarget,
    source,
    (side, slot, fighter) => {
      let eventAmount = rawAmount;
      if (buffType === "ATK" && effect.kind === "BUFF_ATK") {
        if (effect.duration === "PERMANENT") fighter.buffAtk += rawAmount;
        else fighter.tempAtk += rawAmount;
      } else if (buffType === "HP" && effect.kind === "BUFF_HP") {
        const amount = Math.max(0, rawAmount);
        eventAmount = amount;
        if (effect.duration === "PERMANENT") {
          fighter.buffHp += amount;
          fighter.hp += amount;
        } else {
          fighter.tempHp += amount;
          fighter.hp += amount;
        }
      } else if (buffType === "SHIELD" && effect.kind === "GRANT_SHIELD") {
        const before = fighter.shield;
        const requested = before + Math.max(0, rawAmount);
        fighter.shield = Math.max(
          0,
          effect.maxAmount === undefined ? requested : Math.min(effect.maxAmount, requested),
        );
        eventAmount = fighter.shield - before;
      } else {
        return;
      }
      if (eventAmount === 0) return;
      const event: BattleEvent = {
        type: "FIGHTER_BUFFED",
        target: { kind: "FIGHTER", side, slot, name: fighter.name },
        buffType,
        amount: eventAmount,
      };
      if (effect.kind === "BUFF_ATK" || effect.kind === "BUFF_HP") {
        events.push({ ...event, duration: effect.duration });
      } else {
        events.push(event);
      }
    },
  );
}

/** Resolve composable effects in declaration order against cloned state. */
function resolveEffect(
  state: GameState,
  controller: PlayerId,
  effect: AbilityEffect,
  events: BattleEvent[],
  source?: SourceRef,
  explicitTarget?: TechniqueTarget,
  choice = 0,
): void {
  if (state.phase !== "PLAYING") return;
  const defender = otherPlayer(controller);

  switch (effect.kind) {
    case "SEQUENCE":
      for (const child of effect.effects) {
        resolveEffect(state, controller, child, events, source, explicitTarget, choice);
        if (state.phase !== "PLAYING") break;
      }
      break;
    case "CHOOSE_ONE": {
      const selected = effect.options[choice];
      if (selected) resolveEffect(state, controller, selected, events, source, explicitTarget, choice);
      break;
    }
    case "DEAL_DAMAGE": {
      const amount = calculateDamage(effect.amount);
      if (effect.target === "ENEMY_LEADER") {
        damageLeader(state, defender, amount, events, source?.name, effect.piercing);
      } else if (effect.target === "ALLY_LEADER") {
        damageLeader(state, controller, amount, events, source?.name, effect.piercing);
      } else if (
        effect.target === "ENEMY_FIGHTER" &&
        effect.fallbackTarget === "ENEMY_LEADER" &&
        livingFighterSlots(state, defender).length === 0
      ) {
        damageLeader(state, defender, amount, events, source?.name, effect.piercing);
      } else {
        forEachFighterTarget(
          state,
          controller,
          effect.target,
          explicitTarget,
          source,
          (side, slot) => {
            damageFighter(state, side, slot, amount, events, source?.name, {
              piercing: effect.piercing,
              executeBelowHp: effect.executeBelowHp,
            });
          },
        );
      }
      if (effect.leaderSplash !== undefined && state.phase === "PLAYING") {
        damageLeader(state, defender, effect.leaderSplash, events, source?.name, true);
      }
      break;
    }
    case "HEAL": {
      const amount = Math.max(0, Math.floor(effect.amount));
      if (effect.target === "ENEMY_LEADER") {
        healLeader(state, defender, amount, events);
      } else if (effect.target === "ALLY_LEADER") {
        healLeader(state, controller, amount, events);
      } else {
        forEachFighterTarget(
          state,
          controller,
          effect.target,
          explicitTarget,
          source,
          (side, slot) => healFighter(state, side, slot, amount, events),
        );
      }
      break;
    }
    case "BUFF_ATK":
      buffFighters(state, controller, effect, events, source, explicitTarget, "ATK");
      break;
    case "BUFF_HP":
      buffFighters(state, controller, effect, events, source, explicitTarget, "HP");
      break;
    case "GRANT_SHIELD":
      buffFighters(state, controller, effect, events, source, explicitTarget, "SHIELD");
      break;
    case "GRANT_RUSH":
      forEachFighterTarget(
        state,
        controller,
        effect.target,
        explicitTarget,
        source,
        (side, slot, fighter) => {
          if (effect.duration === "THIS_TURN") fighter.tempRush = true;
          else if (!fighter.keywords.includes("RUSH")) fighter.keywords.push("RUSH");
          fighter.summoningSickness = false;
          if (side === state.activePlayer) {
            fighter.attacksRemaining = Math.max(1, fighter.attacksRemaining);
          }
          events.push({
            type: "RUSH_GRANTED",
            side,
            slot,
            name: fighter.name,
            duration: effect.duration,
          });
        },
      );
      break;
    case "STUN": {
      const turns = Math.max(0, Math.floor(effect.turns));
      if (turns <= 0) break;
      forEachFighterTarget(
        state,
        controller,
        effect.target,
        explicitTarget,
        source,
        (side, slot, fighter) => {
          fighter.stunTurns = Math.max(fighter.stunTurns, turns);
          if (side === state.activePlayer) {
            fighter.attacksRemaining = 0;
            fighter.summoningSickness = true;
          }
          events.push({
            type: "FIGHTER_STUNNED",
            side,
            slot,
            name: fighter.name,
            stunTurns: fighter.stunTurns,
          });
        },
      );
      break;
    }
    case "DRAW_CARDS":
      drawCards(state, controller, Math.max(0, Math.floor(effect.amount)), events);
      break;
    case "GAIN_ENERGY": {
      const player = state.players[controller];
      player.energy = Math.min(
        player.maxEnergy,
        player.energy + Math.max(0, Math.floor(effect.amount)),
      );
      break;
    }
  }
  finishIfGameOver(state, events);
}

function triggerFighterAbility(
  state: GameState,
  side: PlayerId,
  slot: number,
  trigger: "ON_SUMMON" | "ON_ATTACK" | "ON_TURN_START",
  events: BattleEvent[],
  explicitTarget?: TechniqueTarget,
): void {
  if (state.phase !== "PLAYING") return;
  const fighter = state.players[side].board[slot];
  if (
    !fighter ||
    fighter.hp <= 0 ||
    !fighterHasTrigger(fighter, trigger) ||
    !fighter.abilityEffect ||
    (fighter.abilityOncePerTurn && fighter.abilityUsedThisTurn)
  ) {
    return;
  }
  if (fighter.abilityOncePerTurn) fighter.abilityUsedThisTurn = true;
  emitSignature(
    events,
    side,
    fighter.instanceId,
    fighter.name,
    fighter.abilityName ?? fighter.name,
    trigger,
  );
  resolveEffect(
    state,
    side,
    fighter.abilityEffect,
    events,
    { side, slot, instanceId: fighter.instanceId, name: fighter.name },
    explicitTarget,
  );
}

function expireDomain(state: GameState, playerId: PlayerId, events: BattleEvent[]): void {
  const player = state.players[playerId];
  const domain = player.domain;
  if (domain === null) return;
  player.domain = null;
  player.discard.push(domain.cardId);
  refreshDomainAuras(state);
  events.push({
    type: "DOMAIN_EXPIRED",
    player: playerId,
    cardId: domain.cardId,
    name: domain.name,
  });
}

function startTurn(
  state: GameState,
  playerId: PlayerId,
  events: BattleEvent[],
  initial: boolean,
): void {
  if (state.phase !== "PLAYING") return;
  const player = state.players[playerId];
  if (!initial) player.maxEnergy = Math.min(MAX_ENERGY, player.maxEnergy + 1);
  player.energy = player.maxEnergy;
  player.leaderAbilityUsedThisTurn = false;
  events.push({
    type: "TURN_STARTED",
    player: playerId,
    turn: state.turn,
    maxEnergy: player.maxEnergy,
  });

  for (let slot = 0; slot < BOARD_SLOTS; slot++) {
    const fighter = player.board[slot];
    if (!fighter) continue;
    fighter.tempAtk = 0;
    fighter.tempHp = 0;
    fighter.tempRush = false;
    fighter.abilityUsedThisTurn = false;
    fighter.hp = Math.min(fighter.hp, getEffectiveMaxHp(fighter));
    if (fighter.hp <= 0) {
      defeatFighter(state, playerId, slot, events);
      continue;
    }
    if (fighter.stunTurns > 0) {
      fighter.attacksRemaining = 0;
      fighter.summoningSickness = true;
      events.push({
        type: "FIGHTER_STUNNED",
        side: playerId,
        slot,
        name: fighter.name,
        stunTurns: fighter.stunTurns,
      });
    } else {
      fighter.attacksRemaining = 1;
      fighter.summoningSickness = false;
    }
  }

  const activeDomain = player.domain;
  const domainEffect = activeDomain?.effect;
  if (activeDomain && activeDomain.effectTrigger?.kind === "ON_TURN_START" && domainEffect) {
    emitSignature(
      events,
      playerId,
      activeDomain.cardId,
      activeDomain.name,
      activeDomain.name,
      "ON_TURN_START",
    );
    resolveEffect(state, playerId, domainEffect, events);
  }
  if (!initial && player.domain && state.phase === "PLAYING") {
    player.domain.turnsRemaining -= 1;
    if (player.domain.turnsRemaining <= 0) expireDomain(state, playerId, events);
  }

  if (state.phase === "PLAYING" && player.leader.abilityTrigger.kind === "PASSIVE") {
    emitSignature(
      events,
      playerId,
      player.leader.id,
      player.leader.name,
      player.leader.abilityName,
      "PASSIVE",
    );
    resolveEffect(state, playerId, player.leader.abilityEffect, events);
  }

  if (state.phase === "PLAYING") {
    for (let slot = 0; slot < BOARD_SLOTS; slot++) {
      triggerFighterAbility(state, playerId, slot, "ON_TURN_START", events);
      if (state.phase !== "PLAYING") break;
    }
  }

  if (!initial && state.phase === "PLAYING") drawCards(state, playerId, 1, events);
  finishIfGameOver(state, events);
}

function emitMatchStart(state: GameState, events: BattleEvent[]): void {
  if (state.matchStarted !== false || state.phase !== "PLAYING") return;
  state.matchStarted = true;
  events.push({ type: "MATCH_STARTED", seed: state.seed, firstPlayer: state.activePlayer });
  for (const side of [0, 1] as const) {
    const hand = state.players[side].hand;
    for (let index = 0; index < hand.length; index++) {
      const cardId = hand[index];
      if (cardId !== undefined) {
        events.push({ type: "CARD_DRAWN", player: side, cardId, handSize: index + 1 });
      }
    }
  }
  startTurn(state, state.activePlayer, events, true);
}

export function createMatch(config: MatchConfig): ActionResult {
  const state = createInitialState(config);
  const events: BattleEvent[] = [];
  emitMatchStart(state, events);
  return { state, events };
}

/** Pure deterministic finite-state-machine transition. */
export function applyAction(state: GameState, action: Action): ActionResult {
  if (state.phase !== "PLAYING") return { state, events: [] };
  const validation = isLegalAction(state, action);
  if (!validation.legal) return { state, events: [] };

  const next = cloneState(state);
  const events: BattleEvent[] = [];
  emitMatchStart(next, events);
  if (next.phase !== "PLAYING") return { state: next, events };

  switch (action.type) {
    case "SUMMON_FIGHTER": {
      const player = next.players[action.player];
      const card = getCardById(action.cardId);
      if (!card) break;
      player.energy -= card.cost;
      removeOneFromHand(player, card.id);
      const instanceId = `f_${next.nextInstanceId}`;
      next.nextInstanceId += 1;
      player.board[action.slot] = makeFighter(card, instanceId);
      events.push({
        type: "FIGHTER_SUMMONED",
        player: action.player,
        cardId: card.id,
        name: card.name,
        slot: action.slot,
        instanceId,
      });
      refreshDomainAuras(next);
      triggerFighterAbility(next, action.player, action.slot, "ON_SUMMON", events, action.abilityTarget);
      break;
    }
    case "ATTACK": {
      const attackerSide = action.player;
      const defenderSide = otherPlayer(attackerSide);
      const attacker = next.players[attackerSide].board[action.attackerSlot];
      if (!attacker) break;
      attacker.attacksRemaining -= 1;
      events.push({
        type: "ATTACK_DECLARED",
        player: attackerSide,
        attackerSlot: action.attackerSlot,
        attackerName: attacker.name,
        target: action.target,
      });

      triggerFighterAbility(next, attackerSide, action.attackerSlot, "ON_ATTACK", events);
      if (next.phase !== "PLAYING") break;
      const currentAttacker = next.players[attackerSide].board[action.attackerSlot];
      if (!currentAttacker || currentAttacker.hp <= 0) break;

      if (action.target.kind === "LEADER") {
        damageLeader(
          next,
          defenderSide,
          getEffectiveAtk(currentAttacker),
          events,
          currentAttacker.name,
        );
        break;
      }

      const targetSlot = action.target.slot;
      const defenderBefore = next.players[defenderSide].board[targetSlot];
      if (!defenderBefore || defenderBefore.hp <= 0) break;
      const defenderName = defenderBefore.name;
      const defenderCounterAtk = getEffectiveAtk(defenderBefore);
      const defenderWasStunned = defenderBefore.stunTurns > 0;
      const attackerHasFirstStrike = hasKeyword(currentAttacker, "FIRST_STRIKE");
      damageFighter(
        next,
        defenderSide,
        targetSlot,
        getEffectiveAtk(currentAttacker),
        events,
        currentAttacker.name,
      );
      if (next.phase !== "PLAYING") break;

      const defenderAfter = next.players[defenderSide].board[targetSlot];
      const defenderSurvived = defenderAfter !== null && defenderAfter !== undefined;
      const defenderCanCounter = defenderSurvived
        ? defenderAfter.stunTurns <= 0
        : !defenderWasStunned;
      if (defenderCanCounter && (defenderSurvived || !attackerHasFirstStrike)) {
        const counterAttack = defenderSurvived
          ? getEffectiveAtk(defenderAfter)
          : defenderCounterAtk;
        const attackerAfter = next.players[attackerSide].board[action.attackerSlot];
        if (attackerAfter && attackerAfter.hp > 0) {
          damageFighter(
            next,
            attackerSide,
            action.attackerSlot,
            counterAttack,
            events,
            defenderName,
          );
        }
      }
      break;
    }
    case "CAST_TECHNIQUE": {
      const player = next.players[action.player];
      const card = getCardById(action.cardId);
      if (!card) break;
      player.energy -= card.cost;
      removeOneFromHand(player, card.id);
      events.push({
        type: "TECHNIQUE_CAST",
        player: action.player,
        cardId: card.id,
        name: card.name,
        target: action.target,
      });
      for (const effect of card.effects ?? []) {
        resolveEffect(next, action.player, effect, events, undefined, action.target);
        if (next.phase !== "PLAYING") break;
      }
      player.discard.push(card.id);
      break;
    }
    case "PLAY_DOMAIN": {
      const player = next.players[action.player];
      const card = getCardById(action.cardId);
      if (!card) break;
      player.energy -= card.cost;
      removeOneFromHand(player, card.id);
      if (player.domain !== null) expireDomain(next, action.player, events);
      const turnsRemaining = card.domainDuration ?? 3;
      player.domain = {
        cardId: card.id,
        name: card.name,
        verse: card.verse,
        formLabel: card.formLabel,
        tier: card.tier,
        turnsRemaining,
        enemyAtkAura: card.enemyAtkAura ?? 0,
        effectTrigger: card.effectTrigger ? cloneTrigger(card.effectTrigger) : undefined,
        effect: card.effect ? cloneEffect(card.effect) : undefined,
      };
      events.push({
        type: "DOMAIN_PLAYED",
        player: action.player,
        cardId: card.id,
        name: card.name,
        turnsRemaining,
      });
      refreshDomainAuras(next);
      if (card.effectTrigger?.kind === "ON_PLAY" && card.effect) {
        emitSignature(
          events,
          action.player,
          card.id,
          card.name,
          card.abilityName ?? card.name,
          "ON_PLAY",
        );
        resolveEffect(next, action.player, card.effect, events);
      }
      break;
    }
    case "USE_LEADER_ABILITY": {
      const player = next.players[action.player];
      player.leaderAbilityUsedThisTurn = true;
      events.push({
        type: "LEADER_ABILITY_USED",
        player: action.player,
        leaderId: player.leader.id,
        abilityName: player.leader.abilityName,
      });
      resolveEffect(
        next,
        action.player,
        player.leader.abilityEffect,
        events,
        {
          side: action.player,
          instanceId: player.leader.id,
          name: player.leader.name,
        },
        action.target,
        action.choice ?? 0,
      );
      break;
    }
    case "END_TURN": {
      events.push({ type: "TURN_ENDED", player: action.player, turn: next.turn });
      for (const fighter of next.players[action.player].board) {
        if (fighter && fighter.stunTurns > 0) fighter.stunTurns -= 1;
      }
      const newActive = otherPlayer(action.player);
      next.activePlayer = newActive;
      next.turn += 1;
      startTurn(next, newActive, events, false);
      break;
    }
  }

  finishIfGameOver(next, events);
  return { state: next, events };
}
