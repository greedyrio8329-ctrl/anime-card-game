"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import {
  ArrowLeft,
  ChevronRight,
  FastForward,
  Info,
  LoaderCircle,
  ScrollText,
  Volume2,
  VolumeX,
  X,
  Zap,
} from "lucide-react";
import { getCardById } from "../data/cards";
import { chooseBotAction } from "../engine/bot";
import { applyMatchResult, getCoinReward, type MatchOutcome } from "../engine/economy";
import { applyAction, createMatch } from "../engine/reducer";
import {
  canAttack,
  getEmptySlots,
  getValidAttackTargets,
  getValidLeaderAbilityTargets,
  getValidSummonAbilityTargets,
  getValidTechniqueTargets,
  isLeaderAbilityEligible,
  isLegalAction,
  validateDeckComposition,
} from "../engine/rules";
import type {
  AbilityEffect,
  Action,
  AttackTarget,
  BattleEvent,
  Card,
  GameState,
  PlayerId,
  TechniqueTarget,
} from "../engine/types";
import type { AudioDiagnostics, SoundName } from "../lib/audio";
import type { BattleLogEntry, DeckSelection } from "../lib/appTypes";
import { describeBattleEvent } from "../lib/battleText";
import { getDeckLeader, getOpponentDeck, DEFAULT_DECK } from "../lib/deckUtils";
import { useApp } from "./AppProvider";
import {
  FighterSlot,
  LeaderStrip,
  ResourceRail,
  fighterVfxKey,
  leaderVfxKey,
  type Highlight,
} from "./BattlePieces";
import { BattleLogDrawer, GameOverOverlay } from "./BattleOverlays";
import BattleVfxCanvas from "./BattleVfxCanvas";
import TargetingArrow, { type HoverTarget } from "./TargetingArrow";
import TcgCard from "./TcgCard";
import {
  useBattleQueue,
  getEventTiming,
  getImpactProfile,
  type BattleQueueItem,
} from "./useBattleQueue";

interface LungeItem {
  key: string;
  token: string;
  phase: "coil" | "strike";
  x: number;
  y: number;
}

interface RecoilItem {
  key: string;
  token: string;
  x: number;
  y: number;
  magnitude: number;
}

const playerSide: PlayerId = 0;
const aiSide: PlayerId = 1;

function otherSide(side: PlayerId): PlayerId {
  return side === 0 ? 1 : 0;
}

function targetKey(event: BattleEvent): string | null {
  if (event.type === "DAMAGE_DEALT" || event.type === "FIGHTER_HEALED") {
    return event.target.kind === "LEADER"
      ? leaderVfxKey(event.target.side)
      : fighterVfxKey(event.target.side, event.target.slot);
  }
  if (event.type === "SHIELD_BROKEN" || event.type === "FIGHTER_DEFEATED") {
    return fighterVfxKey(event.side, event.slot);
  }
  return null;
}

function sameTarget(a: TechniqueTarget, b: TechniqueTarget): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === "NONE" && b.kind === "NONE") return true;
  if (a.kind === "LEADER" && b.kind === "LEADER") return a.side === b.side;
  if (a.kind === "FIGHTER" && b.kind === "FIGHTER") {
    return a.side === b.side && a.slot === b.slot;
  }
  return false;
}

function attackTargetMatches(target: AttackTarget, slot: number): boolean {
  return target.kind === "FIGHTER" && target.slot === slot;
}

function centerOf(key: string): { x: number; y: number } | null {
  const element = document.querySelector<HTMLElement>(`[data-vfx-key="${key}"]`);
  if (!element) return null;
  const rect = element.getBoundingClientRect();
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function effectOptionLabel(effect: AbilityEffect): string {
  switch (effect.kind) {
    case "HEAL": return `+${effect.amount} HP`;
    case "GRANT_SHIELD": return `+${effect.amount} SHIELD`;
    case "DEAL_DAMAGE": return `${effect.amount} DAMAGE`;
    case "BUFF_ATK": return `${effect.amount >= 0 ? "+" : ""}${effect.amount} ATK`;
    case "BUFF_HP": return `${effect.amount >= 0 ? "+" : ""}${effect.amount} HP`;
    case "GRANT_RUSH": return "GRANT RUSH";
    case "STUN": return `STUN ${effect.turns}T`;
    case "DRAW_CARDS": return `DRAW ${effect.amount}`;
    case "GAIN_ENERGY": return `+${effect.amount} ENERGY`;
    case "SEQUENCE": return `${effect.effects.length} ORDERED EFFECTS`;
    case "CHOOSE_ONE": return `${effect.options.length} CHOICES`;
  }
}

export default function BattleArena({ deckOverride }: { deckOverride?: DeckSelection }) {
  const {
    hydrated,
    activeDeck,
    settings,
    setSettings,
    updateCollection,
    audio,
    openInspect,
  } = useApp();
  const [game, setGame] = useState<GameState | null>(null);
  const [log, setLog] = useState<BattleLogEntry[]>([]);
  const [selectedHand, setSelectedHand] = useState<number | null>(null);
  const [selectedAttacker, setSelectedAttacker] = useState<number | null>(null);
  const [leaderTargeting, setLeaderTargeting] = useState(false);
  const [leaderChoice, setLeaderChoice] = useState(0);
  const [summonTarget, setSummonTarget] = useState<TechniqueTarget | undefined>(undefined);
  const [hoverTarget, setHoverTarget] = useState<HoverTarget | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [logOpen, setLogOpen] = useState(false);
  const [reward, setReward] = useState<number | null>(null);
  const [ghosts, setGhosts] = useState<Record<string, Card>>({});
  const [defeated, setDefeated] = useState<Set<string>>(new Set());
  const [shieldPulses, setShieldPulses] = useState<Record<string, number>>({});
  const [lunge, setLunge] = useState<LungeItem | null>(null);
  const [recoil, setRecoil] = useState<RecoilItem | null>(null);
  const [shaking, setShaking] = useState(false);
  const [hitStop, setHitStop] = useState(false);
  const [audioDiag, setAudioDiag] = useState<AudioDiagnostics>(() => audio.getDiagnostics());
  const [sfxTested, setSfxTested] = useState(false);

  const gameRef = useRef<GameState | null>(null);
  const busyRef = useRef(false);
  const actionPendingRef = useRef(false);
  const startedRef = useRef(false);
  const seedRef = useRef(0x51f15e);
  const rewardRef = useRef<number | null>(null);
  const timersRef = useRef<number[]>([]);
  const hitStopNonceRef = useRef(0);
  const shieldPulseTimersRef = useRef<Map<string, number>>(new Map());
  const shieldPulseNonceRef = useRef(0);
  const botTimerRef = useRef<number | null>(null);
  const lastHoverRef = useRef(0);
  const speed = settings.fastAnimations ? 1.5 : 1;

  gameRef.current = game;

  const later = useCallback((callback: () => void, milliseconds: number): number => {
    const timer = window.setTimeout(() => {
      timersRef.current = timersRef.current.filter((item) => item !== timer);
      callback();
    }, Math.max(0, milliseconds / speed));
    timersRef.current.push(timer);
    return timer;
  }, [speed]);

  const clearTimers = useCallback(() => {
    for (const timer of timersRef.current) window.clearTimeout(timer);
    timersRef.current = [];
    shieldPulseTimersRef.current.clear();
    if (botTimerRef.current !== null) {
      window.clearTimeout(botTimerRef.current);
      botTimerRef.current = null;
    }
  }, []);

  const pulseShield = useCallback((key: string, duration: number) => {
    const previous = shieldPulseTimersRef.current.get(key);
    if (previous !== undefined) {
      window.clearTimeout(previous);
      timersRef.current = timersRef.current.filter((timer) => timer !== previous);
    }
    const nonce = ++shieldPulseNonceRef.current;
    setShieldPulses((current) => ({ ...current, [key]: nonce }));
    const timer = later(() => {
      // A stale callback must never shorten a newer pulse on the same Fighter.
      if (shieldPulseTimersRef.current.get(key) !== timer) return;
      shieldPulseTimersRef.current.delete(key);
      setShieldPulses((current) => {
        const next = { ...current };
        delete next[key];
        return next;
      });
    }, duration);
    shieldPulseTimersRef.current.set(key, timer);
  }, [later]);

  useEffect(() => clearTimers, [clearTimers]);

  useEffect(() => {
    const unlock = () => void audio.unlock().then(() => setAudioDiag(audio.getDiagnostics()));
    window.addEventListener("pointerdown", unlock, { once: true });
    window.addEventListener("keydown", unlock, { once: true });
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, [audio]);

  const playSound = useCallback((name: SoundName) => {
    void audio.play(name).then(() => setAudioDiag(audio.getDiagnostics()));
  }, [audio]);

  const showNotice = useCallback((message: string) => {
    setNotice(message);
    later(() => setNotice(null), 2600);
  }, [later]);

  const clearSelection = useCallback(() => {
    setSelectedHand(null);
    setSelectedAttacker(null);
    setLeaderTargeting(false);
    setSummonTarget(undefined);
    setHoverTarget(null);
  }, []);

  const handleQueueEvent = useCallback((event: BattleEvent, item: BattleQueueItem, index: number) => {
    const key = `${item.id}:${index}`;
    setLog((current) => [...current, {
      id: key,
      turn: item.beforeState.turn,
      event,
      description: describeBattleEvent(event),
    }]);

    switch (event.type) {
      case "FIGHTER_SUMMONED": {
        const card = getCardById(event.cardId);
        if (card) setGhosts((current) => ({ ...current, [fighterVfxKey(event.player, event.slot)]: card }));
        playSound((card?.tier ?? 1) >= 3 ? "card_slam_heavy" : "card_slam_light");
        if ((card?.tier ?? 1) >= 3) {
          setShaking(true);
          later(() => setShaking(false), 180);
        }
        break;
      }
      case "ATTACK_DECLARED": {
        playSound("card_slide");
        const attackerKey = fighterVfxKey(event.player, event.attackerSlot);
        const defender = otherSide(event.player);
        const destinationKey = event.target.kind === "LEADER"
          ? leaderVfxKey(defender)
          : fighterVfxKey(defender, event.target.slot);
        const from = centerOf(attackerKey);
        const to = centerOf(destinationKey);
        if (from && to) {
          const dx = to.x - from.x;
          const dy = to.y - from.y;
          const distance = Math.max(1, Math.hypot(dx, dy));
          const ux = dx / distance;
          const uy = dy / distance;
          const token = key;
          // The physical card coils away from the target for 80ms before
          // snapping forward. This is transform-only presentation motion.
          setLunge({ key: attackerKey, token, phase: "coil", x: -ux * 12, y: -uy * 12 });
          later(() => {
            setLunge((current) => current?.token === token
              ? { ...current, phase: "strike", x: ux * clamp(distance * 0.08, 8, 22), y: uy * clamp(distance * 0.08, 8, 22) }
              : current);
          }, 80);
          later(() => setLunge((current) => current?.token === token ? null : current), 280);
        }
        break;
      }
      case "DAMAGE_DEALT": {
        const keyForTarget = targetKey(event);
        const profile = getImpactProfile(event, item.beforeState);
        const timing = getEventTiming(event, item.beforeState);
        const heavy = profile.heavy;
        const magnitude = profile.finisher ? 16 : heavy ? 11 : event.amount >= 400 ? 7 : 3;
        const hitStopNonce = ++hitStopNonceRef.current;
        setHitStop(true);
        later(() => {
          if (hitStopNonceRef.current === hitStopNonce) setHitStop(false);
        }, timing.hitStop);
        if (keyForTarget) {
          const side = event.target.side;
          const token = key;
          // Keep the target frozen for the impact band, then recoil once.
          later(() => {
            if (hitStopNonceRef.current !== hitStopNonce) return;
            setRecoil({ key: keyForTarget, token, x: side === 0 ? -magnitude : magnitude, y: heavy ? -2 : 0, magnitude });
            later(() => setRecoil((current) => current?.token === token ? null : current), 150);
          }, timing.hitStop);
        }
        if (event.target.kind === "FIGHTER" && (event.shieldAbsorbed ?? 0) > 0) {
          pulseShield(fighterVfxKey(event.target.side, event.target.slot), 420);
        }
        if (heavy) {
          setShaking(true);
          later(() => setShaking(false), profile.finisher ? 220 : 160);
        }
        playSound(heavy ? "impact_heavy" : (event.shieldAbsorbed ?? 0) > 0 ? "guard_block" : "impact_hit");
        break;
      }
      case "SHIELD_BROKEN": {
        pulseShield(fighterVfxKey(event.side, event.slot), 560);
        playSound("shield_break");
        break;
      }
      case "FIGHTER_DEFEATED":
        setDefeated((current) => new Set(current).add(fighterVfxKey(event.side, event.slot)));
        break;
      case "DOMAIN_PLAYED":
      case "LEADER_ABILITY_USED":
        playSound("ability_cutin");
        break;
      case "DOMAIN_EXPIRED":
        playSound("card_slide");
        break;
      case "SIGNATURE_ABILITY_TRIGGERED": {
        const direct = getCardById(event.sourceId);
        const fighter = item.beforeState.players[event.player].board.find(
          (candidate) => candidate?.instanceId === event.sourceId,
        );
        const card = direct ?? (fighter ? getCardById(fighter.cardId) : undefined);
        if (card && (card.type === "DOMAIN" || card.tier >= 3)) playSound("ability_cutin");
        break;
      }
      case "TECHNIQUE_CAST":
        playSound((getCardById(event.cardId)?.tier ?? 1) >= 2 ? "ability_cutin" : "card_slide");
        break;
      case "CARD_DRAWN":
        playSound("draw");
        break;
      case "TURN_STARTED":
        playSound("turn_start");
        break;
      case "GAME_OVER":
        playSound(event.winner === 0 ? "victory" : "defeat");
        break;
      default:
        break;
    }
  }, [later, playSound, pulseShield]);

  const handleQueueComplete = useCallback((item: BattleQueueItem) => {
    busyRef.current = false;
    actionPendingRef.current = false;
    gameRef.current = item.finalState;
    setGame(item.finalState);
    setGhosts({});
    setDefeated(new Set());
    // Shield rings own their timers and may finish after the state commit.
    setLunge(null);
    setRecoil(null);
    hitStopNonceRef.current += 1;
    setHitStop(false);
    setShaking(false);
    clearSelection();
    if (item.finalState.phase === "GAME_OVER" && item.finalState.winner !== null) {
      if (rewardRef.current !== item.id) {
        rewardRef.current = item.id;
        const winner = item.finalState.winner;
        const outcome: MatchOutcome = winner === "DRAW" ? "DRAW" : winner === 0 ? "WIN" : "LOSS";
        const amount = getCoinReward(outcome);
        setReward(amount);
        updateCollection((current) => applyMatchResult(current, outcome));
      }
    }
  }, [clearSelection, updateCollection]);

  const { enqueue, clear, busy, activeEvent } = useBattleQueue({
    speed,
    onEvent: handleQueueEvent,
    onComplete: handleQueueComplete,
  });
  busyRef.current = busy || actionPendingRef.current;

  const startMatch = useCallback(() => {
    clearTimers();
    clear();
    actionPendingRef.current = false;
    busyRef.current = false;
    const requestedDeck = deckOverride ?? activeDeck;
    const composition = validateDeckComposition(requestedDeck.cards);
    const deck = composition.legal ? requestedDeck : DEFAULT_DECK;
    const opponent = getOpponentDeck(deck);
    const seed = (seedRef.current = (seedRef.current + 0x9e3779b9) >>> 0);
    try {
      const result = createMatch({
        seed,
        decks: [[...deck.cards], [...opponent.deck.cards]],
        leaders: [getDeckLeader(deck), opponent.leader],
      });
      rewardRef.current = null;
      setReward(null);
      setLog([]);
      setGhosts({});
      setDefeated(new Set());
      setShieldPulses({});
      setLunge(null);
      setRecoil(null);
      setNotice(null);
      if (!composition.legal) showNotice("The saved deck was invalid; the starter deck was loaded instead.");
      hitStopNonceRef.current += 1;
      setHitStop(false);
      setShaking(false);
      clearSelection();
      gameRef.current = result.state;
      setGame(result.state);
      busyRef.current = true;
      actionPendingRef.current = true;
      enqueue(result.state, result);
    } catch (error: unknown) {
      busyRef.current = false;
      actionPendingRef.current = false;
      showNotice(error instanceof Error ? error.message : "Unable to create this match.");
    }
  }, [activeDeck, deckOverride, clear, clearTimers, clearSelection, enqueue, showNotice]);

  useEffect(() => {
    if (hydrated && !startedRef.current) {
      startedRef.current = true;
      startMatch();
    }
  }, [hydrated, startMatch]);

  const dispatchAction = useCallback((action: Action) => {
    const current = gameRef.current;
    if (!current || current.phase !== "PLAYING" || busyRef.current) return;
    const validation = isLegalAction(current, action);
    if (!validation.legal) {
      if (validation.reason === "GUARD_BLOCKS_LEADER") {
        showNotice("GUARD blocks a direct Leader attack. Target the GUARD Fighter first.");
        playSound("guard_block");
      } else {
        showNotice(validation.reason?.replaceAll("_", " ").toLowerCase() ?? "That action is not legal.");
      }
      return;
    }
    const result = applyAction(current, action);
    if (result.events.length === 0) {
      showNotice("The engine rejected that action.");
      return;
    }
    busyRef.current = true;
    actionPendingRef.current = true;
    setNotice(null);
    clearSelection();
    enqueue(current, result);
  }, [clearSelection, enqueue, playSound, showNotice]);

  useEffect(() => {
    if (!game || game.phase !== "PLAYING" || game.activePlayer !== aiSide || busy) return;
    if (botTimerRef.current !== null) window.clearTimeout(botTimerRef.current);
    botTimerRef.current = window.setTimeout(() => {
      botTimerRef.current = null;
      const current = gameRef.current;
      if (!current || current.phase !== "PLAYING" || current.activePlayer !== aiSide || busyRef.current) return;
      dispatchAction(chooseBotAction(current, aiSide));
    }, 480 / speed);
    return () => {
      if (botTimerRef.current !== null) {
        window.clearTimeout(botTimerRef.current);
        botTimerRef.current = null;
      }
    };
  }, [game, busy, dispatchAction, speed]);

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        clearSelection();
        setLogOpen(false);
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [clearSelection]);

  const player = game?.players[0];
  const opponent = game?.players[1];
  const isPlayerTurn = Boolean(game && game.phase === "PLAYING" && game.activePlayer === 0 && !busy);
  const selectedCard = useMemo(() => {
    if (!player || selectedHand === null) return undefined;
    const cardId = player.hand[selectedHand];
    return cardId ? getCardById(cardId) : undefined;
  }, [player, selectedHand]);
  const emptySlots = useMemo(
    () => game && selectedCard?.type === "FIGHTER" && isPlayerTurn ? getEmptySlots(game, 0) : [],
    [game, selectedCard, isPlayerTurn],
  );
  const attackTargets = useMemo(
    () => game && selectedAttacker !== null && isPlayerTurn ? getValidAttackTargets(game, 0, selectedAttacker) : [],
    [game, selectedAttacker, isPlayerTurn],
  );
  const techniqueTargets = useMemo(
    () => game && selectedCard?.type === "TECHNIQUE" && isPlayerTurn ? getValidTechniqueTargets(game, 0, selectedCard.id) : [],
    [game, selectedCard, isPlayerTurn],
  );
  const summonTargets = useMemo(
    () => game && selectedCard?.type === "FIGHTER" && isPlayerTurn ? getValidSummonAbilityTargets(game, 0, selectedCard.id) : [],
    [game, selectedCard, isPlayerTurn],
  );
  const leaderTargets = useMemo(
    () => game && leaderTargeting && isPlayerTurn ? getValidLeaderAbilityTargets(game, 0, leaderChoice) : [],
    [game, leaderTargeting, leaderChoice, isPlayerTurn],
  );
  const selectionSourceKey = leaderTargeting
    ? leaderVfxKey(0)
    : selectedAttacker !== null
      ? fighterVfxKey(0, selectedAttacker)
      : selectedHand !== null
        ? `hand:${selectedHand}`
        : null;

  const fighterHighlight = useCallback((side: PlayerId, slot: number): Highlight => {
    if (leaderTargeting) {
      const target: TechniqueTarget = { kind: "FIGHTER", side, slot };
      return leaderTargets.some((candidate) => sameTarget(candidate, target)) ? "valid" : "invalid";
    }
    if (selectedAttacker !== null) {
      if (side === 0 && slot === selectedAttacker) return "selected";
      if (side === 1) {
        return attackTargets.some((target) => attackTargetMatches(target, slot)) ? "valid" : "invalid";
      }
      return null;
    }
    if (selectedCard?.type === "FIGHTER") {
      if (side === 0) return emptySlots.includes(slot) ? "valid" : null;
      if (summonTargets.length > 0) {
        const target: TechniqueTarget = { kind: "FIGHTER", side, slot };
        if (summonTarget && sameTarget(summonTarget, target)) return "selected";
        return summonTargets.some((candidate) => sameTarget(candidate, target)) ? "valid" : "invalid";
      }
      return null;
    }
    if (selectedCard?.type === "TECHNIQUE") {
      const target: TechniqueTarget = { kind: "FIGHTER", side, slot };
      return techniqueTargets.some((candidate) => sameTarget(candidate, target)) ? "valid" : "invalid";
    }
    return null;
  }, [leaderTargeting, leaderTargets, selectedAttacker, attackTargets, selectedCard, emptySlots, summonTargets, summonTarget, techniqueTargets]);

  const leaderHighlight = useCallback((side: PlayerId): Highlight => {
    if (leaderTargeting) return "invalid";
    if (selectedAttacker !== null && side === 1) {
      return attackTargets.some((target) => target.kind === "LEADER") ? "valid" : "invalid";
    }
    if (selectedCard?.type === "TECHNIQUE" && side === 1) {
      const target: TechniqueTarget = { kind: "LEADER", side };
      return techniqueTargets.some((candidate) => sameTarget(candidate, target)) ? "valid" : "invalid";
    }
    return null;
  }, [leaderTargeting, selectedAttacker, attackTargets, selectedCard, techniqueTargets]);

  const handleHover = useCallback((key: string, highlight: Highlight, hovered: boolean) => {
    if (!selectionSourceKey || key === selectionSourceKey || !highlight) {
      if (!hovered) setHoverTarget((current) => current?.key === key ? null : current);
      return;
    }
    if (hovered && (highlight === "valid" || highlight === "invalid" || highlight === "selected")) {
      const legal = highlight !== "invalid";
      setHoverTarget((current) => current?.key === key && current.legal === legal ? current : { key, legal });
      const now = performance.now();
      if (now - lastHoverRef.current > 55) {
        lastHoverRef.current = now;
        void audio.play("hover");
      }
    } else if (!hovered) {
      setHoverTarget((current) => current?.key === key ? null : current);
    }
  }, [selectionSourceKey, audio]);

  const inspectFighter = useCallback((side: PlayerId, slot: number) => {
    const current = gameRef.current;
    const fighter = current?.players[side].board[slot];
    const card = fighter ? getCardById(fighter.cardId) : undefined;
    if (fighter && card) openInspect({ card, fighter });
  }, [openInspect]);

  const handleFighterClick = useCallback((side: PlayerId, slot: number) => {
    const current = gameRef.current;
    if (!current || busyRef.current || current.phase !== "PLAYING") return;
    const fighter = current.players[side].board[slot];
    if (leaderTargeting && current.activePlayer === 0) {
      dispatchAction({
        type: "USE_LEADER_ABILITY",
        player: 0,
        choice: leaderChoice,
        target: { kind: "FIGHTER", side, slot },
      });
      return;
    }
    if (selectedCard && selectedHand !== null && current.activePlayer === 0) {
      if (selectedCard.type === "FIGHTER" && side === 0 && !fighter) {
        dispatchAction({
          type: "SUMMON_FIGHTER",
          player: 0,
          cardId: selectedCard.id,
          slot,
          abilityTarget: summonTarget,
        });
        return;
      }
      if (selectedCard.type === "FIGHTER" && side === 1 && fighter && summonTargets.length > 0) {
        const target: TechniqueTarget = { kind: "FIGHTER", side, slot };
        setSummonTarget((currentTarget) => currentTarget && sameTarget(currentTarget, target) ? undefined : target);
        return;
      }
      if (selectedCard.type === "TECHNIQUE") {
        dispatchAction({
          type: "CAST_TECHNIQUE",
          player: 0,
          cardId: selectedCard.id,
          target: { kind: "FIGHTER", side, slot },
        });
        return;
      }
    }
    if (selectedAttacker !== null && side === 1) {
      dispatchAction({
        type: "ATTACK",
        player: 0,
        attackerSlot: selectedAttacker,
        target: { kind: "FIGHTER", slot },
      });
      return;
    }
    if (side === 0 && fighter && current.activePlayer === 0 && canAttack(current, 0, slot)) {
      setSelectedHand(null);
      setLeaderTargeting(false);
      setSummonTarget(undefined);
      setSelectedAttacker((currentSlot) => currentSlot === slot ? null : slot);
      return;
    }
    inspectFighter(side, slot);
  }, [leaderTargeting, leaderChoice, selectedCard, selectedHand, summonTarget, summonTargets, selectedAttacker, dispatchAction, inspectFighter]);

  const handleLeaderClick = useCallback((side: PlayerId) => {
    const current = gameRef.current;
    if (!current || busyRef.current) return;
    if (leaderTargeting) {
      dispatchAction({
        type: "USE_LEADER_ABILITY",
        player: 0,
        choice: leaderChoice,
        target: { kind: "LEADER", side },
      });
      return;
    }
    if (selectedAttacker !== null && side === 1) {
      dispatchAction({ type: "ATTACK", player: 0, attackerSlot: selectedAttacker, target: { kind: "LEADER" } });
      return;
    }
    if (selectedCard?.type === "TECHNIQUE" && selectedHand !== null) {
      dispatchAction({
        type: "CAST_TECHNIQUE",
        player: 0,
        cardId: selectedCard.id,
        target: { kind: "LEADER", side },
      });
      return;
    }
    const leader = current.players[side].leader;
    openInspect({ card: leader, leaderHp: current.players[side].leaderHp });
  }, [leaderTargeting, leaderChoice, selectedAttacker, selectedCard, selectedHand, dispatchAction, openInspect]);

  const handleHandClick = useCallback((index: number) => {
    const current = gameRef.current;
    if (!current || current.activePlayer !== 0 || busyRef.current || current.phase !== "PLAYING") return;
    const cardId = current.players[0].hand[index];
    const card = cardId ? getCardById(cardId) : undefined;
    if (!card) return;
    if (selectedHand === index) {
      clearSelection();
      return;
    }
    setSelectedAttacker(null);
    setLeaderTargeting(false);
    setSummonTarget(undefined);
    setHoverTarget(null);
    setSelectedHand(index);
    if (card.type === "DOMAIN") {
      dispatchAction({ type: "PLAY_DOMAIN", player: 0, cardId: card.id });
    } else if (card.type === "TECHNIQUE") {
      const targets = getValidTechniqueTargets(current, 0, card.id);
      if (targets.length === 0) showNotice("There is no legal target for that Technique right now.");
      else if (targets.length === 1 && targets[0]?.kind === "NONE") {
        dispatchAction({ type: "CAST_TECHNIQUE", player: 0, cardId: card.id, target: { kind: "NONE" } });
      }
    } else if (getEmptySlots(current, 0).length === 0) {
      showNotice("All six Fighter slots are occupied.");
    }
  }, [selectedHand, clearSelection, dispatchAction, showNotice]);

  const useLeaderAbility = useCallback((choice: number) => {
    const current = gameRef.current;
    if (!current || !isLeaderAbilityEligible(current, 0) || busyRef.current) return;
    const targets = getValidLeaderAbilityTargets(current, 0, choice);
    if (targets.length === 0) {
      showNotice(choice === 1 ? "Magic Shield needs an allied Fighter." : "Choose a legal ability target first.");
      return;
    }
    if (targets.length === 1 && targets[0]?.kind === "NONE") {
      dispatchAction({ type: "USE_LEADER_ABILITY", player: 0, choice, target: { kind: "NONE" } });
      return;
    }
    setLeaderChoice(choice);
    setLeaderTargeting(true);
    setSelectedHand(null);
    setSelectedAttacker(null);
    setSummonTarget(undefined);
    setHoverTarget(null);
  }, [dispatchAction, showNotice]);

  const inspectDomain = useCallback((side: PlayerId) => {
    const current = gameRef.current;
    const domain = current?.players[side].domain;
    const card = domain ? getCardById(domain.cardId) : undefined;
    if (card) openInspect({ card });
    else showNotice("Empty Domain slot · play a Domain card from your hand.");
  }, [openInspect, showNotice]);

  const inspectDiscard = useCallback((side: PlayerId) => {
    const current = gameRef.current;
    const cardId = current?.players[side].discard.at(-1);
    const card = cardId ? getCardById(cardId) : undefined;
    if (card) openInspect({ card });
    else showNotice("The discard pile is empty.");
  }, [openInspect, showNotice]);

  const renderFighter = (side: PlayerId, slot: number) => {
    if (!game) return null;
    const fighter = game.players[side].board[slot] ?? null;
    const key = fighterVfxKey(side, slot);
    const ghost = ghosts[key];
    const highlight = fighterHighlight(side, slot);
    const isHit = activeEvent?.event.type === "DAMAGE_DEALT" && targetKey(activeEvent.event) === key;
    const isDefeated = defeated.has(key);
    const shieldPulseId = shieldPulses[key];
    const isShieldPulse = shieldPulseId !== undefined;
    const isLunging = lunge?.key === key;
    const isRecoiling = recoil?.key === key;
    const ready = side === 0 && fighter !== null && canAttack(game, 0, slot) && isPlayerTurn;
    const transform = isLunging && lunge
      ? `translate(${lunge.x}px, ${lunge.y}px)`
      : isRecoiling && recoil
        ? `translate(${recoil.x}px, ${recoil.y}px)`
        : "translate(0, 0)";
    return (
      <div
        className={`fighter-motion ${ready ? "is-attack-ready" : ""} ${isHit ? "is-hit" : ""} ${isLunging && lunge ? `is-attack-${lunge.phase}` : ""}`}
        style={{ transform } as CSSProperties}
        data-attack-phase={isLunging ? lunge?.phase : undefined}
        data-recoil={isRecoiling ? recoil?.magnitude : undefined}
      >
        <FighterSlot
          fighter={fighter}
          ghostCard={ghost}
          side={side}
          slot={slot}
          highlight={highlight}
          onClick={() => handleFighterClick(side, slot)}
          onInspect={() => inspectFighter(side, slot)}
          onHover={(hovered) => handleHover(key, highlight, hovered)}
          shieldPulseId={shieldPulseId}
          className={`${isDefeated ? "is-defeated" : ""} ${isShieldPulse ? "is-shield-pulse" : ""}`}
        >
          {isShieldPulse && <span key={shieldPulseId} className="shield-pulse-ring" aria-hidden="true" />}
        </FighterSlot>
      </div>
    );
  };

  const renderLeader = (side: PlayerId) => {
    if (!game) return null;
    const playerState = game.players[side];
    const key = leaderVfxKey(side);
    const highlight = leaderHighlight(side);
    const isHit = activeEvent?.event.type === "DAMAGE_DEALT" && targetKey(activeEvent.event) === key;
    const isRecoiling = recoil?.key === key;
    return (
      <div
        className={`leader-motion ${isHit ? "is-hit" : ""}`}
        style={{ transform: isRecoiling && recoil ? `translate(${recoil.x}px, ${recoil.y}px)` : "translate(0, 0)" } as CSSProperties}
        data-recoil={isRecoiling ? recoil?.magnitude : undefined}
      >
        <LeaderStrip
          player={playerState}
          side={side}
          active={game.activePlayer === side && game.phase === "PLAYING"}
          onClick={() => handleLeaderClick(side)}
          onInspect={() => openInspect({ card: playerState.leader, leaderHp: playerState.leaderHp })}
          onHover={(hovered) => handleHover(key, highlight, hovered)}
          highlight={highlight}
        />
      </div>
    );
  };

  const renderZone = (side: PlayerId) => {
    if (!game) return null;
    const zonePlayer = game.players[side];
    return (
      <section className={`combat-zone ${side === 0 ? "player-zone" : "opponent-zone"}`} aria-label={side === 0 ? "Your combat zone" : "Opponent combat zone"}>
        <div className="leader-zone">{renderLeader(side)}</div>
        <div className="fighter-grid" data-testid={`board-${side}`}>
          {Array.from({ length: 6 }, (_, slot) => <div className="fighter-grid-cell" key={`${side}-${slot}`}>{renderFighter(side, slot)}</div>)}
        </div>
        <ResourceRail
          player={zonePlayer}
          side={side}
          onDomainClick={() => inspectDomain(side)}
          onDiscardClick={() => inspectDiscard(side)}
        />
      </section>
    );
  };

  if (!hydrated || !game || !player || !opponent) {
    return <div className="battle-loading"><LoaderCircle className="spin" size={26} /><span>Preparing the table…</span><small>SHUFFLING / DEALING / READING THE RULES</small></div>;
  }

  const abilityEligible = isLeaderAbilityEligible(game, 0) && isPlayerTurn;
  const outcome = game.winner;
  const leaderEffect = player.leader.abilityEffect;
  const abilityNames = player.leader.abilityName.split(" / ");
  const selectionHint = busy
    ? "Resolving the exact event sequence…"
    : leaderTargeting
      ? "Choose an amber friendly Fighter · crimson is illegal · Esc cancels"
      : selectedAttacker !== null
        ? "Choose an amber target · GUARD blocks the Leader"
        : selectedCard?.type === "FIGHTER"
          ? summonTargets.length > 0
            ? summonTarget
              ? "Ability target locked · now choose an empty Fighter slot"
              : "Optional: choose an ability target, then an empty slot"
            : "Choose an amber empty Fighter slot"
          : selectedCard?.type === "TECHNIQUE"
            ? "Choose an amber enemy Fighter · crimson targets are illegal"
            : "Select a hand card or READY Fighter · ⓘ inspects full card text";

  const toggleAudio = () => {
    const muted = !settings.muted;
    audio.setMuted(muted);
    setSettings((current) => ({ ...current, muted }));
    if (!muted) void audio.unlock().then(() => setAudioDiag(audio.getDiagnostics()));
    else setAudioDiag(audio.getDiagnostics());
  };

  const testSfx = () => {
    if (settings.muted || settings.volume <= 0) {
      const volume = Math.max(0.55, settings.volume);
      audio.setMuted(false);
      audio.setVolume(volume);
      setSettings((current) => ({ ...current, muted: false, volume }));
    }
    const before = audio.getDiagnostics().playCount;
    void audio.unlock();
    void audio.play("impact_heavy").then(() => {
      const diagnostics = audio.getDiagnostics();
      const played = diagnostics.playCount > before && diagnostics.lastScheduledGain > 0;
      setAudioDiag(diagnostics);
      setSfxTested(played);
      if (!played) showNotice("Audio is unavailable in this browser; battle controls remain fully playable.");
      later(() => setSfxTested(false), 1400);
    });
  };

  return (
    <div
      className={`battle-page h-dvh overflow-hidden ${shaking ? "is-shaking" : ""} ${hitStop ? "is-hit-stop" : ""}`}
      data-testid="battle-page"
      data-turn={game.turn}
      data-active-player={game.activePlayer}
      data-hit-stop={hitStop ? "true" : "false"}
    >
      <header className="battle-hud">
        <Link href="/" className="hud-back" data-testid="battle-back"><ArrowLeft size={15} /><span>BACK</span></Link>
        <div className="match-turn" data-testid="match-turn">
          <span>TURN {game.turn}</span>
          <strong>{game.phase === "GAME_OVER" ? "MATCH OVER" : busy ? "RESOLVING" : game.activePlayer === 0 ? "YOUR MOVE" : "AI MOVE"}</strong>
        </div>
        <div className="hud-controls">
          <button type="button" className="hud-button" onClick={() => setLogOpen(true)} aria-label={`Open battle log, ${log.length} events`} data-testid="log-button"><ScrollText size={14} /><span>LOG</span><b>{log.length}</b></button>
          <button
            type="button"
            className="hud-button speed-button"
            aria-label={`Animation speed ${speed}x`}
            aria-pressed={settings.fastAnimations}
            data-testid="speed-toggle"
            onClick={() => setSettings((current) => ({ ...current, fastAnimations: !current.fastAnimations }))}
          ><FastForward size={13} /><span>{speed}×</span></button>
          <button
            type="button"
            className={`hud-button audio-button ${settings.muted ? "is-muted" : "is-on"}`}
            onClick={toggleAudio}
            aria-label={settings.muted ? "Turn audio on" : "Turn audio off"}
            data-testid="audio-toggle"
            data-audio-state={audioDiag.state}
            data-scheduled-gain={audioDiag.lastScheduledGain}
            data-fallback={audioDiag.fallback ? "true" : "false"}
            data-play-count={audioDiag.playCount}
          >{settings.muted ? <VolumeX size={14} /> : <Volume2 size={14} />}<span>{settings.muted ? "AUDIO OFF" : "AUDIO ON"}</span></button>
          <button type="button" className="hud-button test-sfx" onClick={testSfx} data-testid="test-sfx">{sfxTested ? "SFX ✓" : "TEST SFX"}</button>
        </div>
      </header>

      <main className="battle-table">
        {renderZone(1)}
        <section className="clash-divider" aria-label="Turn controls">
          <div className="selection-hint" data-testid="selection-hint"><Info size={12} /><span>{selectionHint}</span></div>
          <div className="leader-ability-controls" data-testid="leader-ability-controls">
            {leaderEffect.kind === "CHOOSE_ONE" ? leaderEffect.options.map((option, choice) => {
              const targets = getValidLeaderAbilityTargets(game, 0, choice);
              return (
                <button
                  type="button"
                  key={choice}
                  className="leader-ability-button"
                  disabled={!abilityEligible || targets.length === 0}
                  onClick={() => useLeaderAbility(choice)}
                  title={player.leader.abilityText}
                  data-testid={`leader-choice-${choice}`}
                ><Zap size={13} /><span><strong>{abilityNames[choice] ?? `OPTION ${choice + 1}`}</strong><small>{effectOptionLabel(option)}</small></span></button>
              );
            }) : (
              <button
                type="button"
                className="leader-ability-button"
                disabled={!abilityEligible}
                onClick={() => useLeaderAbility(0)}
                title={player.leader.abilityText}
                data-testid="leader-ability"
              ><Zap size={13} /><span><strong>{player.leader.abilityName}</strong><small>{player.leaderAbilityUsedThisTurn ? "SPENT THIS TURN" : "+200 ATK · RUSH · CHOOSE ALLY"}</small></span></button>
            )}
          </div>
          <div className="phase-controls">
            {(selectedHand !== null || selectedAttacker !== null || leaderTargeting) && <button type="button" className="hud-button cancel-selection" aria-label="Cancel selection" onClick={clearSelection}><X size={14} /></button>}
            <button type="button" className="end-turn-button" disabled={!isPlayerTurn} onClick={() => dispatchAction({ type: "END_TURN", player: 0 })} data-testid="end-turn">
              {busy ? <LoaderCircle className="spin" size={14} /> : <ChevronRight size={15} />}
              <span>{game.activePlayer === 1 ? "AI TURN" : busy ? "RESOLVING" : "END TURN"}</span>
            </button>
          </div>
        </section>
        {renderZone(0)}
      </main>

      <section className="hand-dock" aria-label="Your hand" data-testid="hand-dock">
        <div className="hand-dock-header">
          <strong>HAND · {player.hand.length}</strong>
          <span>ENERGY {player.energy}/{player.maxEnergy}</span>
          <small>Tap to play · ⓘ to inspect · swipe on mobile</small>
        </div>
        <div className="hand-rail" data-testid="hand-rail">
          {player.hand.length === 0 ? <div className="empty-hand">No cards in hand. End the turn to draw.</div> : player.hand.map((cardId, index) => {
            const card = getCardById(cardId);
            if (!card) return null;
            const playable = isPlayerTurn && player.energy >= card.cost;
            return (
              <div
                className={`hand-card ${selectedHand === index ? "is-selected" : ""}`}
                key={`${cardId}-${index}`}
                data-vfx-key={`hand:${index}`}
                data-testid={`hand-card-${index}`}
                style={{ "--hand-order": player.hand.length - index } as CSSProperties}
                onPointerEnter={() => {
                  const now = performance.now();
                  if (now - lastHoverRef.current > 55) {
                    lastHoverRef.current = now;
                    void audio.play("hover");
                  }
                }}
              >
                <TcgCard
                  card={card}
                  size="sm"
                  showAbility={false}
                  battleMode
                  onClick={() => handleHandClick(index)}
                  onInspect={() => openInspect({ card })}
                  selected={selectedHand === index}
                  disabled={!playable}
                  playable={playable}
                  statusLabel={isPlayerTurn && player.energy < card.cost ? "NEED ENERGY" : undefined}
                />
              </div>
            );
          })}
        </div>
      </section>

      <BattleVfxCanvas activeEvent={activeEvent} speed={speed} resetKey={game.seed} />
      <TargetingArrow sourceKey={selectionSourceKey} target={hoverTarget} />
      {notice && <div className="battle-notice" role="status"><Info size={14} /><span>{notice}</span><button type="button" onClick={() => setNotice(null)} aria-label="Dismiss notice"><X size={13} /></button></div>}
      <BattleLogDrawer open={logOpen} onClose={() => setLogOpen(false)} entries={log} />
      {game.phase === "GAME_OVER" && outcome !== null && reward !== null && !busy && <GameOverOverlay winner={outcome} turns={game.turn} eventCount={log.length} reward={reward} onRematch={startMatch} />}
    </div>
  );
}
