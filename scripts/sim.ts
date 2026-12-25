import assert from "node:assert/strict";
import { ALL_CARDS, getCardById } from "../src/data/cards";
import { STARTER_DECK_A, STARTER_DECK_B } from "../src/data/decks";
import { LEADERS } from "../src/data/leaders";
import { chooseBotAction } from "../src/engine/bot";
import {
  createCollectionState,
  openPack,
  purchasePack,
  validateDeck,
} from "../src/engine/economy";
import { applyAction, createMatch } from "../src/engine/reducer";
import {
  canAttack,
  getEffectiveAtk,
  isLegalAction,
} from "../src/engine/rules";
import type {
  Action,
  FighterInstance,
  GameState,
  Keyword,
  MatchConfig,
  PlayerId,
  TechniqueTarget,
} from "../src/engine/types";

const GAME_COUNT = 100;
const MAX_TURNS = 160;
const MAX_ACTIONS_PER_GAME = 3_000;

interface GameReport {
  completed: boolean;
  turns: number;
  winner: PlayerId | "DRAW" | null;
  firstPlayer: PlayerId;
}

function makeConfig(seed: number, firstPlayer: PlayerId): MatchConfig {
  return {
    seed,
    decks: [[...STARTER_DECK_A.cards], [...STARTER_DECK_B.cards]],
    leaders: [STARTER_DECK_A.leader, STARTER_DECK_B.leader],
    firstPlayer,
  };
}

function freshState(seed = 12_345, firstPlayer: PlayerId = 0): GameState {
  return createMatch(makeConfig(seed, firstPlayer)).state;
}

function addCard(counts: Map<string, number>, cardId: string | undefined): void {
  if (cardId === undefined) return;
  counts.set(cardId, (counts.get(cardId) ?? 0) + 1);
}

function cardCounts(deck: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const cardId of deck) addCard(counts, cardId);
  return counts;
}

function assertFiniteNumbers(value: unknown, path = "state"): void {
  if (typeof value === "number") {
    assert.ok(Number.isFinite(value), `${path} contains NaN/Infinity: ${value}`);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((entry, index) => assertFiniteNumbers(entry, `${path}[${index}]`));
    return;
  }
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    for (const key of Object.keys(record)) assertFiniteNumbers(record[key], `${path}.${key}`);
  }
}

function assertConservation(state: GameState, initialDecks: [string[], string[]]): void {
  for (const side of [0, 1] as const) {
    const player = state.players[side];
    const actual = new Map<string, number>();
    player.deck.forEach((cardId) => addCard(actual, cardId));
    player.hand.forEach((cardId) => addCard(actual, cardId));
    player.discard.forEach((cardId) => addCard(actual, cardId));
    player.board.forEach((fighter) => addCard(actual, fighter?.cardId));
    addCard(actual, player.domain?.cardId);
    const expected = cardCounts(initialDecks[side]);
    const actualTotal = [...actual.values()].reduce((sum, count) => sum + count, 0);
    assert.equal(actualTotal, 20, `Player ${side} card conservation total`);
    for (const [cardId, count] of expected) {
      assert.equal(actual.get(cardId) ?? 0, count, `Player ${side} lost/duplicated ${cardId}`);
    }
    for (const cardId of actual.keys()) {
      assert.ok(expected.has(cardId), `Player ${side} created unknown card ${cardId}`);
    }
  }
}

function validateState(state: GameState, initialDecks: [string[], string[]]): void {
  assertFiniteNumbers(state);
  assert.ok(Number.isInteger(state.turn) && state.turn >= 1);
  assert.ok(state.turn <= MAX_TURNS, `match stalled past ${MAX_TURNS} turns`);
  for (const side of [0, 1] as const) {
    const player = state.players[side];
    assert.ok(player.energy >= 0 && player.energy <= player.maxEnergy);
    assert.ok(player.maxEnergy >= 0 && player.maxEnergy <= 10);
    assert.ok(Number.isInteger(player.energy) && Number.isInteger(player.maxEnergy));
    assert.equal(player.board.length, 6);
    for (const fighter of player.board) {
      if (!fighter) continue;
      assert.ok(fighter.hp > 0, "living Fighter must have positive HP");
      assert.ok(fighter.shield >= 0, "Shield cannot be negative");
      assert.ok(fighter.attacksRemaining >= 0);
      assert.ok(Number.isInteger(fighter.stunTurns) && fighter.stunTurns >= 0);
    }
  }
  assertConservation(state, initialDecks);
}

function runGame(gameIndex: number): GameReport {
  const firstPlayer: PlayerId = gameIndex % 2 === 0 ? 0 : 1;
  const config = makeConfig(0x9e3779b9 + gameIndex * 7_919, firstPlayer);
  const initialDecks: [string[], string[]] = [[...config.decks[0]], [...config.decks[1]]];
  const opening = createMatch(config);
  let state = opening.state;
  assert.ok(opening.events.some((event) => event.type === "MATCH_STARTED"));
  assert.equal(opening.events.filter((event) => event.type === "CARD_DRAWN").length, 8);
  validateState(state, initialDecks);

  let actions = 0;
  while (state.phase === "PLAYING") {
    assert.ok(actions < MAX_ACTIONS_PER_GAME, "match exceeded action safety limit");
    const before = structuredClone(state);
    const action = chooseBotAction(state, state.activePlayer);
    assert.ok(
      isLegalAction(state, action).legal,
      `bot returned illegal ${action.type} on turn ${state.turn}`,
    );
    const result = applyAction(state, action);
    assert.deepEqual(state, before, "reducer mutated its input state");
    state = result.state;
    actions += 1;
    validateState(state, initialDecks);
  }
  assert.ok(state.winner !== null);
  return { completed: true, turns: state.turn, winner: state.winner, firstPlayer };
}

function testFighter(cardId: string, instanceId: string): FighterInstance {
  const card = getCardById(cardId);
  if (!card || card.type !== "FIGHTER") throw new Error(`Unknown Fighter ${cardId}`);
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
    summoningSickness: false,
    attacksRemaining: 1,
    buffAtk: 0,
    buffHp: 0,
    tempAtk: 0,
    tempHp: 0,
    auraAtk: 0,
    tempRush: false,
    stunTurns: 0,
    abilityName: card.abilityName,
    abilityTrigger: card.abilityTrigger ? { ...card.abilityTrigger } : undefined,
    abilityTriggers: card.abilityTriggers?.map((trigger) => ({ ...trigger })),
    abilityEffect: card.abilityEffect ? structuredClone(card.abilityEffect) : undefined,
    abilityOncePerTurn: card.abilityOncePerTurn,
    abilityUsedThisTurn: false,
  };
}

function prepare(state: GameState, side: PlayerId, hand: string[], energy = 10): GameState {
  const next = structuredClone(state);
  next.activePlayer = side;
  next.players[side].hand = [...hand];
  next.players[side].energy = energy;
  next.players[side].maxEnergy = Math.max(10, energy);
  return next;
}

function dispatch(state: GameState, action: Action) {
  const before = structuredClone(state);
  const result = applyAction(state, action);
  assert.deepEqual(state, before, `${action.type} mutated its input`);
  assert.ok(result.events.length > 0, `${action.type} was unexpectedly illegal`);
  return result;
}

function summon(
  state: GameState,
  side: PlayerId,
  cardId: string,
  slot = 0,
  abilityTarget?: TechniqueTarget,
) {
  const prepared = prepare(state, side, [cardId]);
  return dispatch(prepared, { type: "SUMMON_FIGHTER", player: side, cardId, slot, abilityTarget });
}

function cycleTurn(state: GameState, side: PlayerId): GameState {
  const first = dispatch(state, { type: "END_TURN", player: side });
  const other: PlayerId = side === 0 ? 1 : 0;
  const second = dispatch(first.state, { type: "END_TURN", player: other });
  return second.state;
}

const EXPECTED_CARDS = [
  { id: "rock_lee", form: "Chunin Exams — Weighted", tier: 1, cost: 1, hp: 450, atk: 220, keywords: ["RUSH"], ability: "Eight Gates: Opening Gate" },
  { id: "tanjiro_kamado", form: "Water Breathing — Mt. Natagumo", tier: 1, cost: 2, hp: 650, atk: 250, keywords: ["GUARD"], ability: "Water Wheel" },
  { id: "rasengan", form: "Part I", tier: 1, cost: 2, hp: 0, atk: 0, keywords: [], ability: "Spiraling Chakra Sphere" },
  { id: "yuji_itadori", form: "Shibuya Incident", tier: 2, cost: 3, hp: 1150, atk: 480, keywords: [], ability: "Black Flash" },
  { id: "luffy_fighter", form: "Gear 2 — Enies Lobby", tier: 2, cost: 4, hp: 1500, atk: 650, keywords: ["RUSH"], ability: "Jet Pistol" },
  { id: "goku", form: "Base — Saiyan Saga", tier: 2, cost: 5, hp: 2000, atk: 900, keywords: ["RUSH"], ability: "Kaioken x3" },
  { id: "gojo_satoru", form: "Limitless — Shinjuku", tier: 2, cost: 5, hp: 1650, atk: 780, keywords: ["GUARD"], ability: "Infinity" },
  { id: "kamehameha", form: "Z Era", tier: 2, cost: 4, hp: 0, atk: 0, keywords: [], ability: "Super Kamehameha" },
  { id: "getsuga_tensho", form: "Black Slash", tier: 2, cost: 4, hp: 0, atk: 0, keywords: [], ability: "Black Slash" },
  { id: "shadow_garden", form: "Shadows of Midgar", tier: 2, cost: 4, hp: 0, atk: 0, keywords: [], ability: "Shadow Garden Oath" },
  { id: "ainz_ooal_gown", form: "World-Class Caster", tier: 3, cost: 6, hp: 1900, atk: 750, keywords: [], ability: "Grasp Heart" },
  { id: "ichigo_kurosaki", form: "True Bankai / Dangai", tier: 3, cost: 7, hp: 3100, atk: 1450, keywords: ["RUSH", "FIRST_STRIKE"], ability: "Gran Rey Getsuga" },
  { id: "naruto_uzumaki", form: "Six Paths Sage Mode", tier: 3, cost: 7, hp: 3300, atk: 1350, keywords: [], ability: "Tailed Beast Rasenshuriken" },
  { id: "hollow_purple", form: "Imaginary Technique", tier: 3, cost: 5, hp: 0, atk: 0, keywords: [], ability: "Hollow Purple" },
  { id: "infinite_void", form: "Domain Expansion", tier: 3, cost: 6, hp: 0, atk: 0, keywords: [], ability: "Infinite Void" },
  { id: "goku_god", form: "Mastered Ultra Instinct", tier: 4, cost: 10, hp: 5600, atk: 2800, keywords: ["RUSH", "FIRST_STRIKE"], ability: "Autonomous Ultra Instinct" },
] as const;

function validateContent(): void {
  assert.equal(ALL_CARDS.length, 16);
  assert.equal(ALL_CARDS.filter((card) => card.type === "FIGHTER").length, 10);
  assert.equal(ALL_CARDS.filter((card) => card.type === "TECHNIQUE").length, 4);
  assert.equal(ALL_CARDS.filter((card) => card.type === "DOMAIN").length, 2);
  assert.equal(LEADERS.length, 2);
  assert.deepEqual(ALL_CARDS.map((card) => card.id).sort(), EXPECTED_CARDS.map((card) => card.id).sort());
  const rarityByTier = { 1: "COMMON", 2: "RARE", 3: "LEGENDARY", 4: "GOD" } as const;
  for (const expected of EXPECTED_CARDS) {
    const card = getCardById(expected.id);
    assert.ok(card, expected.id);
    assert.equal(card.formLabel, expected.form, `${expected.id} form`);
    assert.equal(card.tier, expected.tier, `${expected.id} tier`);
    assert.equal(card.rarity, rarityByTier[expected.tier], `${expected.id} rarity`);
    assert.equal(card.cost, expected.cost, `${expected.id} cost`);
    assert.equal(card.hp, expected.hp, `${expected.id} HP`);
    assert.equal(card.atk, expected.atk, `${expected.id} ATK`);
    assert.deepEqual(card.keywords, expected.keywords, `${expected.id} keywords`);
    assert.equal(card.abilityName, expected.ability, `${expected.id} ability`);
    assert.equal(card.imagePath, `/cards/${expected.id}.png`, `${expected.id} image mapping`);
  }
  assert.equal(getCardById("tanjiro_kamado")?.shield, 150);
  assert.equal(getCardById("gojo_satoru")?.shield, 700);
  assert.equal(getCardById("ainz_ooal_gown")?.shield, 400);
  assert.equal(getCardById("naruto_uzumaki")?.shield, 400);
  assert.equal(getCardById("goku_god")?.shield, 800);
  assert.equal(getCardById("shadow_garden")?.domainDuration, 3);
  assert.equal(getCardById("infinite_void")?.domainDuration, 2);
  assert.deepEqual(LEADERS.map((leader) => [leader.id, leader.hp, leader.formLabel]), [
    ["luffy", 7500, "Gear 5 — Wano"],
    ["ainz", 7500, "Overlord of Nazarick"],
  ]);
  for (const deck of [STARTER_DECK_A, STARTER_DECK_B]) {
    assert.equal(deck.cards.length, 20);
    assert.equal(deck.leader.hp, 7500);
    assert.equal(validateDeck(deck.cards, {}, true).legal, true);
    for (const count of cardCounts(deck.cards).values()) assert.ok(count <= 2);
    assert.ok(deck.cards.filter((cardId) => (getCardById(cardId)?.cost ?? 99) <= 3).length >= 8);
  }
}

function validateMechanics(): void {
  const config = makeConfig(12_345, 0);
  assert.deepEqual(createMatch(config), createMatch(config), "seeded matches must reproduce");
  const seededConfig: MatchConfig = { ...config, firstPlayer: undefined };
  assert.deepEqual(createMatch(seededConfig), createMatch(seededConfig));
  const opening = freshState();
  assert.equal(opening.players[0].leaderHp, 7500);
  assert.equal(opening.players[1].leaderHp, 7500);
  assert.equal(opening.players[0].hand.length, 4);
  assert.equal(opening.players[1].hand.length, 4);
  assert.equal(opening.players[0].maxEnergy, 1);
  assert.equal(opening.players[1].maxEnergy, 0);

  const rock = summon(opening, 0, "rock_lee").state;
  const rockInstance = rock.players[0].board[0];
  assert.ok(rockInstance);
  assert.equal(rock.players[0].energy, 9);
  assert.equal(rockInstance.tempAtk, 100);
  assert.equal(getEffectiveAtk(rockInstance), 320);
  assert.equal(rockInstance.summoningSickness, false);
  const rockAttack = dispatch(rock, {
    type: "ATTACK", player: 0, attackerSlot: 0, target: { kind: "LEADER" },
  }).state;
  assert.equal(rockAttack.players[1].leaderHp, 7180);
  const rockNextTurn = cycleTurn(rockAttack, 0);
  assert.equal(rockNextTurn.players[0].board[0]?.tempAtk, 0, "temporary ATK expires");

  const guard = summon(opening, 0, "tanjiro_kamado").state;
  assert.equal(guard.players[0].board[0]?.shield, 150);
  const guardAttacker = summon(guard, 1, "rock_lee").state;
  const blockedLeaderAttack: Action = {
    type: "ATTACK", player: 1, attackerSlot: 0, target: { kind: "LEADER" },
  };
  assert.deepEqual(isLegalAction(guardAttacker, blockedLeaderAttack), {
    legal: false,
    reason: "GUARD_BLOCKS_LEADER",
  });
  const blockedLeaderResult = applyAction(guardAttacker, blockedLeaderAttack);
  assert.equal(blockedLeaderResult.events.length, 0);
  assert.strictEqual(blockedLeaderResult.state, guardAttacker);
  assert.equal(guardAttacker.players[0].leaderHp, 7500, "blocked Leader attack deals no damage");

  const wallState = prepare(guard, 1, ["rasengan", "rasengan"]);
  const wallOne = dispatch(wallState, {
    type: "CAST_TECHNIQUE", player: 1, cardId: "rasengan", target: { kind: "FIGHTER", side: 0, slot: 0 },
  }).state;
  assert.equal(wallOne.players[0].board[0]?.hp, 300);
  assert.equal(wallOne.players[0].board[0]?.shield, 150, "Water Wheel restores its first-hit wall");
  const wallTwo = dispatch(wallOne, {
    type: "CAST_TECHNIQUE", player: 1, cardId: "rasengan", target: { kind: "FIGHTER", side: 0, slot: 0 },
  }).state;
  assert.equal(wallTwo.players[0].board[0], null, "Water Wheel is once per turn");

  const techniqueState = freshState(224);
  techniqueState.players[1].board[0] = testFighter("yuji_itadori", "rasengan-target");
  const techniquePrepared = prepare(techniqueState, 0, ["rasengan"]);
  const technique = dispatch(techniquePrepared, {
    type: "CAST_TECHNIQUE", player: 0, cardId: "rasengan", target: { kind: "FIGHTER", side: 1, slot: 0 },
  }).state;
  assert.equal(technique.players[1].board[0]?.hp, 650, "Rasengan deals exactly 500");
  assert.ok(technique.players[0].discard.includes("rasengan"));

  const shieldState = freshState(1_224);
  const shieldTarget = testFighter("yuji_itadori", "shield-break-target");
  shieldTarget.shield = 100;
  shieldState.players[1].board[0] = shieldTarget;
  const shieldResult = dispatch(prepare(shieldState, 0, ["rasengan"]), {
    type: "CAST_TECHNIQUE", player: 0, cardId: "rasengan", target: { kind: "FIGHTER", side: 1, slot: 0 },
  });
  const shieldDamage = shieldResult.events.find((event) => event.type === "DAMAGE_DEALT");
  assert.ok(shieldDamage?.type === "DAMAGE_DEALT");
  assert.equal(shieldDamage.shieldAbsorbed, 100);
  assert.equal(shieldResult.events.filter((event) => event.type === "SHIELD_BROKEN").length, 1);
  assert.equal(shieldResult.state.players[1].board[0]?.shield, 0);
  assert.equal(shieldResult.state.players[1].board[0]?.hp, 750, "only unabsorbed damage reaches HP");

  const yujiState = freshState(225);
  yujiState.players[0].board[0] = testFighter("yuji_itadori", "black-flash");
  const yujiAttack = dispatch(yujiState, {
    type: "ATTACK", player: 0, attackerSlot: 0, target: { kind: "LEADER" },
  }).state;
  assert.equal(yujiAttack.players[0].board[0]?.buffAtk, 150);
  assert.equal(yujiAttack.players[1].leaderHp, 6870, "On Attack Black Flash buffs before impact");
  const yujiDamaged = dispatch(prepare(yujiAttack, 1, ["rasengan"]), {
    type: "CAST_TECHNIQUE", player: 1, cardId: "rasengan", target: { kind: "FIGHTER", side: 0, slot: 0 },
  }).state;
  assert.equal(yujiDamaged.players[0].board[0]?.buffAtk, 300, "On Damaged shares the same effect");
  assert.equal(yujiDamaged.players[0].board[0]?.hp, 650);

  const jetState = freshState(226);
  jetState.players[1].board[0] = testFighter("rock_lee", "jet-rock");
  jetState.players[1].board[1] = testFighter("yuji_itadori", "jet-yuji");
  const jet = summon(jetState, 0, "luffy_fighter", 0, { kind: "FIGHTER", side: 1, slot: 1 }).state;
  assert.equal(jet.players[1].board[0]?.hp, 450);
  assert.equal(jet.players[1].board[1]?.hp, 950, "Jet Pistol uses its chosen target");
  assert.equal(jet.players[0].board[0]?.keywords.includes("RUSH"), true);
  const jetFallback = summon(freshState(227), 0, "luffy_fighter").state;
  assert.equal(jetFallback.players[1].leaderHp, 7300, "Jet Pistol falls back to the Leader");

  const gokuState = prepare(freshState(228), 0, ["goku"]);
  gokuState.players[0].deck = ["rock_lee"];
  const gokuResult = dispatch(gokuState, { type: "SUMMON_FIGHTER", player: 0, cardId: "goku", slot: 0 });
  const drawIndex = gokuResult.events.findIndex((event) => event.type === "CARD_DRAWN");
  const buffIndex = gokuResult.events.findIndex((event) => event.type === "FIGHTER_BUFFED");
  assert.ok(drawIndex >= 0 && buffIndex > drawIndex, "Kaioken sequences draw before buff");
  assert.equal(gokuResult.state.players[0].board[0]?.tempAtk, 200);
  assert.ok(gokuResult.state.players[0].hand.includes("rock_lee"));

  const gojoState = summon(freshState(229), 0, "gojo_satoru").state;
  const gojoCapped = gojoState.players[0].board[0];
  assert.ok(gojoCapped);
  gojoCapped.shield = 600;
  const gojoRestored = cycleTurn(gojoState, 0);
  assert.equal(gojoRestored.players[0].board[0]?.shield, 700, "Infinity restoration caps at 700");

  const kameState = freshState(230);
  kameState.players[1].board[0] = testFighter("yuji_itadori", "kame-target");
  const kame = dispatch(prepare(kameState, 0, ["kamehameha"]), {
    type: "CAST_TECHNIQUE", player: 0, cardId: "kamehameha", target: { kind: "FIGHTER", side: 1, slot: 0 },
  }).state;
  assert.equal(kame.players[1].board[0]?.hp, 100, "Super Kamehameha deals 1,050");

  const getsugaState = freshState(231);
  getsugaState.players[1].board[0] = testFighter("yuji_itadori", "getsuga-target");
  getsugaState.players[1].board[1] = testFighter("tanjiro_kamado", "getsuga-guard");
  const getsugaResult = dispatch(prepare(getsugaState, 0, ["getsuga_tensho"]), {
    type: "CAST_TECHNIQUE", player: 0, cardId: "getsuga_tensho", target: { kind: "FIGHTER", side: 1, slot: 0 },
  });
  assert.equal(getsugaResult.state.players[1].board[0]?.hp, 300);
  assert.equal(getsugaResult.state.players[1].leaderHp, 7150, "Getsuga splashes 350 through GUARD");
  const fighterDamageIndex = getsugaResult.events.findIndex((event) =>
    event.type === "DAMAGE_DEALT" && event.target.kind === "FIGHTER");
  const leaderDamageIndex = getsugaResult.events.findIndex((event) =>
    event.type === "DAMAGE_DEALT" && event.target.kind === "LEADER");
  assert.ok(fighterDamageIndex >= 0 && leaderDamageIndex > fighterDamageIndex);

  const shadowState = freshState(232);
  shadowState.players[0].board[0] = testFighter("yuji_itadori", "garden-ally");
  const shadowPlayed = dispatch(prepare(shadowState, 0, ["shadow_garden"]), {
    type: "PLAY_DOMAIN", player: 0, cardId: "shadow_garden",
  }).state;
  const gardenOne = cycleTurn(shadowPlayed, 0);
  assert.equal(gardenOne.players[0].board[0]?.buffAtk, 150);
  assert.equal(gardenOne.players[0].board[0]?.shield, 100);
  assert.equal(gardenOne.players[0].domain?.turnsRemaining, 2);
  const gardenTwo = cycleTurn(gardenOne, 0);
  assert.equal(gardenTwo.players[0].board[0]?.buffAtk, 300);
  assert.equal(gardenTwo.players[0].board[0]?.shield, 200);
  const gardenThree = cycleTurn(gardenTwo, 0);
  assert.equal(gardenThree.players[0].board[0]?.buffAtk, 450, "Garden buffs are permanent");
  assert.equal(gardenThree.players[0].board[0]?.shield, 300);
  assert.equal(gardenThree.players[0].domain, null, "Shadow Garden lasts three turn starts");

  const executeState = freshState(233);
  const executeTarget = testFighter("luffy_fighter", "execute-target");
  executeTarget.hp = 1500;
  executeTarget.shield = 999;
  executeState.players[1].board[0] = executeTarget;
  const executed = summon(executeState, 0, "ainz_ooal_gown", 0, { kind: "FIGHTER", side: 1, slot: 0 }).state;
  assert.equal(executed.players[1].board[0], null, "Grasp Heart executes at exactly 1,500 HP");
  assert.ok(executed.players[1].discard.includes("luffy_fighter"));

  const pierceState = freshState(234);
  const pierceTarget = testFighter("goku", "grasp-pierce");
  pierceTarget.hp = 1501;
  pierceTarget.shield = 400;
  pierceState.players[1].board[0] = pierceTarget;
  const graspPierce = summon(pierceState, 0, "ainz_ooal_gown", 0, { kind: "FIGHTER", side: 1, slot: 0 }).state;
  assert.equal(graspPierce.players[1].board[0]?.hp, 651);
  assert.equal(graspPierce.players[1].board[0]?.shield, 400, "Piercing bypasses without removing Shield");

  const ichigoState = freshState(235);
  ichigoState.players[0].board[0] = testFighter("ichigo_kurosaki", "gran-rey");
  ichigoState.players[1].board[0] = testFighter("rock_lee", "first-strike-target");
  const ichigo = dispatch(ichigoState, {
    type: "ATTACK", player: 0, attackerSlot: 0, target: { kind: "FIGHTER", slot: 0 },
  }).state;
  assert.equal(ichigo.players[1].board[0], null);
  assert.equal(ichigo.players[0].board[0]?.hp, 3100, "lethal FIRST_STRIKE prevents counter");
  assert.equal(ichigo.players[1].leaderHp, 7150, "Gran Rey Getsuga deals 350 Leader damage");

  const narutoState = freshState(236);
  narutoState.players[1].board[0] = testFighter("rock_lee", "aoe-rock");
  narutoState.players[1].board[1] = testFighter("yuji_itadori", "aoe-yuji");
  const naruto = summon(narutoState, 0, "naruto_uzumaki").state;
  assert.equal(naruto.players[1].board[0]?.hp, 50);
  assert.equal(naruto.players[1].board[1]?.hp, 750, "Tailed Beast Rasenshuriken hits all enemies");

  const hollowState = freshState(237);
  hollowState.players[1].board[0] = testFighter("gojo_satoru", "hollow-target");
  const hollow = dispatch(prepare(hollowState, 0, ["hollow_purple"]), {
    type: "CAST_TECHNIQUE", player: 0, cardId: "hollow_purple", target: { kind: "FIGHTER", side: 1, slot: 0 },
  }).state;
  assert.equal(hollow.players[1].board[0]?.hp, 250, "Hollow Purple erases 1,400 HP");
  assert.equal(hollow.players[1].board[0]?.shield, 700, "Hollow Purple ignores Shield");

  const voidState = freshState(238);
  voidState.players[1].board[0] = testFighter("rock_lee", "void-rock");
  voidState.players[1].board[1] = testFighter("yuji_itadori", "void-yuji");
  const voidPlayed = dispatch(prepare(voidState, 0, ["infinite_void"]), {
    type: "PLAY_DOMAIN", player: 0, cardId: "infinite_void",
  }).state;
  const stunnedSlots = voidPlayed.players[1].board.flatMap((fighter, slot) =>
    fighter?.stunTurns === 1 ? [slot] : []);
  assert.equal(stunnedSlots.length, 1, "Infinite Void stuns exactly one Fighter");
  assert.equal(voidPlayed.players[1].board[0]?.auraAtk, -150);
  assert.equal(voidPlayed.players[1].board[1]?.auraAtk, -150);
  assert.equal(getEffectiveAtk(voidPlayed.players[1].board[0] as FighterInstance), 70);
  const voidEnemyTurn = dispatch(voidPlayed, { type: "END_TURN", player: 0 }).state;
  const stunnedSlot = stunnedSlots[0];
  assert.ok(stunnedSlot !== undefined);
  assert.equal(canAttack(voidEnemyTurn, 1, stunnedSlot), false, "stunTurns is enforced");
  const nonStunnedSlot = stunnedSlot === 0 ? 1 : 0;
  assert.equal(canAttack(voidEnemyTurn, 1, nonStunnedSlot), true);
  const voidOwnerTurn = dispatch(voidEnemyTurn, { type: "END_TURN", player: 1 }).state;
  const voidRecovered = dispatch(voidOwnerTurn, { type: "END_TURN", player: 0 }).state;
  assert.equal(voidRecovered.players[1].board[stunnedSlot]?.stunTurns, 0);
  assert.equal(canAttack(voidRecovered, 1, stunnedSlot), true, "stun lasts one controller turn");

  const auraState = dispatch(prepare(voidPlayed, 1, ["rock_lee"]), {
    type: "SUMMON_FIGHTER", player: 1, cardId: "rock_lee", slot: 2,
  }).state;
  assert.equal(auraState.players[1].board[2]?.auraAtk, -150, "Domain aura affects later summons");
  const replaced = dispatch(prepare(auraState, 0, ["shadow_garden"]), {
    type: "PLAY_DOMAIN", player: 0, cardId: "shadow_garden",
  }).state;
  assert.ok(replaced.players[0].discard.includes("infinite_void"));
  assert.ok(replaced.players[1].board.every((fighter) => !fighter || fighter.auraAtk === 0), "replacement removes aura");

  const leaderState = freshState(239);
  const leaderAlly = testFighter("yuji_itadori", "leader-rush");
  leaderAlly.summoningSickness = true;
  leaderState.players[0].board[0] = leaderAlly;
  const leaderAction: Action = {
    type: "USE_LEADER_ABILITY", player: 0, choice: 0, target: { kind: "FIGHTER", side: 0, slot: 0 },
  };
  const leaderBuff = dispatch(leaderState, leaderAction);
  assert.equal(leaderBuff.state.players[0].board[0]?.tempAtk, 200);
  assert.equal(leaderBuff.state.players[0].board[0]?.tempRush, true);
  assert.equal(canAttack(leaderBuff.state, 0, 0), true, "Drums grants immediate RUSH");
  const leaderAgain = applyAction(leaderBuff.state, leaderAction);
  assert.equal(leaderAgain.events.length, 0, "Leader ability is once per turn");
  assert.strictEqual(leaderAgain.state, leaderBuff.state);
  const leaderAttack = dispatch(leaderBuff.state, {
    type: "ATTACK", player: 0, attackerSlot: 0, target: { kind: "LEADER" },
  }).state;
  assert.equal(leaderAttack.players[1].leaderHp, 6670, "Leader +200 and Black Flash +150 both apply");
  const leaderNext = cycleTurn(leaderAttack, 0);
  assert.equal(leaderNext.players[0].board[0]?.tempRush, false, "granted RUSH expires");
  assert.equal(leaderNext.players[0].board[0]?.tempAtk, 0);

  const ainzHealState = freshState(240);
  ainzHealState.players[1].leaderHp = 7000;
  const ainzHeal = dispatch(prepare(ainzHealState, 1, []), {
    type: "USE_LEADER_ABILITY", player: 1, choice: 0, target: { kind: "NONE" },
  }).state;
  assert.equal(ainzHeal.players[1].leaderHp, 7250, "Dark Wisdom heals 250");

  const ainzShieldState = freshState(241);
  const weakest = testFighter("rock_lee", "weakest-ally");
  weakest.hp = 400;
  weakest.shield = 50;
  const strongest = testFighter("yuji_itadori", "stronger-ally");
  strongest.hp = 900;
  ainzShieldState.players[1].board[0] = weakest;
  ainzShieldState.players[1].board[1] = strongest;
  const ainzShield = dispatch(prepare(ainzShieldState, 1, []), {
    type: "USE_LEADER_ABILITY", player: 1, choice: 1, target: { kind: "NONE" },
  }).state;
  assert.equal(ainzShield.players[1].board[0]?.shield, 250, "Magic Shield targets weakest ally");
  assert.equal(ainzShield.players[1].board[1]?.shield, 0);
  const noAllyChoice = applyAction(prepare(freshState(242), 1, []), {
    type: "USE_LEADER_ABILITY", player: 1, choice: 1, target: { kind: "NONE" },
  });
  assert.equal(noAllyChoice.events.length, 0, "Magic Shield needs an allied Fighter");

  const simultaneousState = freshState(243);
  simultaneousState.players[0].board[0] = testFighter("luffy_fighter", "simultaneous");
  simultaneousState.players[1].board[0] = testFighter("rock_lee", "simultaneous-target");
  const simultaneous = dispatch(simultaneousState, {
    type: "ATTACK", player: 0, attackerSlot: 0, target: { kind: "FIGHTER", slot: 0 },
  }).state;
  assert.equal(simultaneous.players[1].board[0], null);
  assert.equal(simultaneous.players[0].board[0]?.hp, 1280, "normal lethal combat still counters");

  const fatigueState = freshState(244);
  fatigueState.players[0].deck = [];
  fatigueState.activePlayer = 1;
  fatigueState.turn = 2;
  const fatigueOne = dispatch(fatigueState, { type: "END_TURN", player: 1 }).state;
  assert.equal(fatigueOne.players[0].leaderHp, 7300);
  const fatigueEnd = dispatch(fatigueOne, { type: "END_TURN", player: 0 }).state;
  const fatigueTwo = dispatch(fatigueEnd, { type: "END_TURN", player: 1 }).state;
  assert.equal(fatigueTwo.players[0].leaderHp, 6900, "fatigue scales by 200");

  const capState = freshState(245);
  capState.players[0].maxEnergy = 10;
  capState.activePlayer = 1;
  const capped = dispatch(capState, { type: "END_TURN", player: 1 }).state;
  assert.equal(capped.players[0].maxEnergy, 10);
  assert.equal(capped.players[0].energy, 10);
}

function validateEconomy(): void {
  const godPool = ALL_CARDS.filter((card) => card.rarity === "GOD");
  assert.deepEqual(godPool.map((card) => card.id), ["goku_god"]);
  let foundGod = false;
  for (let seed = 0; seed < 500; seed++) {
    const first = openPack(seed);
    const second = openPack(seed);
    assert.equal(first.length, 5);
    assert.deepEqual(first.map((pull) => pull.cardId), second.map((pull) => pull.cardId));
    for (const pull of first) {
      assert.ok(getCardById(pull.cardId));
      if (pull.rarity === "GOD") {
        foundGod = true;
        assert.equal(pull.cardId, "goku_god");
      }
    }
  }
  assert.equal(foundGod, true, "GOD seeds exercise the one-card pool");
  const collection = { ...createCollectionState(true), coins: 1_000 };
  const purchased = purchasePack(collection, 9_876);
  assert.equal(purchased.purchased, true);
  assert.equal(purchased.pulls.length, 5);
  assert.equal(collection.coins, 1_000, "purchase does not mutate its input");
}

validateContent();
validateMechanics();
validateEconomy();
console.log("Exact canon content assertions: passed");
console.log("Mechanics assertions: passed");
console.log("One-card GOD pool economy assertions: passed");

const winsByDeck: Record<string, number> = {
  [STARTER_DECK_A.name]: 0,
  [STARTER_DECK_B.name]: 0,
};
const firstPlayerCounts: Record<number, number> = { 0: 0, 1: 0 };
const errorCounts: Record<string, number> = {};
let completedGames = 0;
let draws = 0;
let totalTurns = 0;

for (let gameIndex = 0; gameIndex < GAME_COUNT; gameIndex++) {
  const firstPlayer: PlayerId = gameIndex % 2 === 0 ? 0 : 1;
  firstPlayerCounts[firstPlayer] = (firstPlayerCounts[firstPlayer] ?? 0) + 1;
  try {
    const report = runGame(gameIndex);
    if (!report.completed) continue;
    completedGames += 1;
    totalTurns += report.turns;
    if (report.winner === "DRAW") draws += 1;
    else if (report.winner === 0 || report.winner === 1) {
      const deck = report.winner === 0 ? STARTER_DECK_A : STARTER_DECK_B;
      winsByDeck[deck.name] = (winsByDeck[deck.name] ?? 0) + 1;
    }
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    const key = message.split(":")[0] || "UNKNOWN_ERROR";
    errorCounts[key] = (errorCounts[key] ?? 0) + 1;
    console.error(`Game ${gameIndex + 1} error: ${message}`);
  }
}

const totalErrors = Object.values(errorCounts).reduce((sum, count) => sum + count, 0);
const averageTurns = completedGames === 0 ? 0 : totalTurns / completedGames;
const deckAName = STARTER_DECK_A.name;
const deckBName = STARTER_DECK_B.name;
const winsA = winsByDeck[deckAName] ?? 0;
const winsB = winsByDeck[deckBName] ?? 0;
console.log("\n=== Anime TCG headless simulation ===");
console.log(`Completed games: ${completedGames}/${GAME_COUNT}`);
console.log(`Wins by deck: ${JSON.stringify(winsByDeck)}`);
console.log(`Win rates: ${deckAName} ${(winsA / GAME_COUNT * 100).toFixed(1)}% / ${deckBName} ${(winsB / GAME_COUNT * 100).toFixed(1)}%`);
console.log(`Draws: ${draws}`);
console.log(`Average turns: ${averageTurns.toFixed(2)}`);
console.log(`First-player distribution: ${JSON.stringify(firstPlayerCounts)}`);
console.log(`Error counts: ${JSON.stringify(errorCounts)}`);

assert.deepEqual(firstPlayerCounts, { 0: 50, 1: 50 });
assert.equal(totalErrors, 0, "simulation completed with invariant errors");
assert.equal(completedGames, GAME_COUNT, "all matches must complete within the turn limit");
assert.ok(winsA >= 40 && winsA <= 60, `Deck A win rate outside 40–60%: ${winsA}`);
assert.ok(winsB >= 40 && winsB <= 60, `Deck B win rate outside 40–60%: ${winsB}`);
console.log("Balance window: passed (40–60% each)");
