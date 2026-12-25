"use client";

import { useEffect, useRef } from "react";
import { getCardById } from "../data/cards";
import type { BattleEvent, Card, LeaderCard, PlayerId, Tier } from "../engine/types";
import { hasLocalArtwork } from "../lib/artwork";
import {
  getEventTiming,
  getImpactProfile,
  type ActiveBattleEvent,
} from "./useBattleQueue";

interface Point {
  x: number;
  y: number;
}

type EffectKind = "attack" | "impact" | "shield" | "heal" | "cutin" | "turn" | "slash" | "beam" | "summon" | "defeat";
type SourceCard = Card | LeaderCard;

interface VfxEffect {
  id: string;
  itemId: number;
  kind: EffectKind;
  start: number;
  duration: number;
  from: Point;
  to: Point;
  amount: number;
  absorbed: number;
  heavy: boolean;
  piercing: boolean;
  shield: boolean;
  recoil: number;
  seed: number;
  player: PlayerId;
  title: string;
  subtitle: string;
  kicker: string;
  imagePath: string;
  tier: Tier;
  intensity: number;
  hitStop: number;
  coilDuration: number;
  finisher: boolean;
  broken: boolean;
  color: string;
}

interface CutInDetails {
  title: string;
  subtitle: string;
  kicker: string;
  imagePath: string;
}

interface AttackMemory {
  itemId: number;
  from: Point;
  to: Point;
  card?: SourceCard;
  player: PlayerId;
}

const imageCache = new Map<string, HTMLImageElement>();
const PARTICLE_CAP = 180;

function hashKey(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index++) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function random01(seed: number, index: number): number {
  const value = Math.sin(seed * 0.001 + index * 91.733) * 43758.5453;
  return value - Math.floor(value);
}

function centerOf(key: string): Point | null {
  const element = document.querySelector<HTMLElement>(`[data-vfx-key="${key}"]`);
  if (!element) return null;
  const rect = element.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

function fighterKey(side: PlayerId, slot: number): string {
  return `${side}:fighter:${slot}`;
}

function leaderKey(side: PlayerId): string {
  return `${side}:leader`;
}

function eventTargetPoint(event: BattleEvent): Point | null {
  if (event.type === "DAMAGE_DEALT" || event.type === "FIGHTER_HEALED") {
    return event.target.kind === "LEADER"
      ? centerOf(leaderKey(event.target.side))
      : centerOf(fighterKey(event.target.side, event.target.slot));
  }
  if (event.type === "FIGHTER_SUMMONED") {
    return centerOf(fighterKey(event.player, event.slot));
  }
  if (
    event.type === "SHIELD_BROKEN" ||
    event.type === "FIGHTER_STUNNED" ||
    event.type === "FIGHTER_DEFEATED" ||
    event.type === "RUSH_GRANTED"
  ) {
    return centerOf(fighterKey(event.side, event.slot));
  }
  if (event.type === "FIGHTER_BUFFED") {
    return centerOf(fighterKey(event.target.side, event.target.slot));
  }
  return null;
}

function cardFromSource(source: string | undefined, active: ActiveBattleEvent): SourceCard | undefined {
  if (!source) return undefined;
  const direct = getCardById(source);
  if (direct) return direct;
  for (const player of active.item.beforeState.players) {
    if (player.leader.id === source || player.leader.name === source) return player.leader;
    const fighter = player.board.find((candidate) => candidate && (
      candidate.instanceId === source || candidate.name === source || candidate.cardId === source
    ));
    if (fighter) return getCardById(fighter.cardId);
  }
  return undefined;
}

function sourcePoint(source: string | undefined, active: ActiveBattleEvent): Point | null {
  if (!source) return null;
  for (const player of active.item.beforeState.players) {
    const side = player === active.item.beforeState.players[0] ? 0 : 1;
    if (player.leader.id === source || player.leader.name === source) return centerOf(leaderKey(side));
    const slot = player.board.findIndex((candidate) => candidate && (
      candidate.instanceId === source || candidate.name === source || candidate.cardId === source
    ));
    if (slot >= 0) return centerOf(fighterKey(side, slot));
  }
  return null;
}

function sourceCard(event: BattleEvent, active: ActiveBattleEvent): SourceCard | undefined {
  if (event.type === "DAMAGE_DEALT") return cardFromSource(event.source, active);
  if (event.type === "ATTACK_DECLARED") {
    const fighter = active.item.beforeState.players[event.player].board[event.attackerSlot];
    return fighter ? getCardById(fighter.cardId) : undefined;
  }
  if (event.type === "FIGHTER_SUMMONED" || event.type === "DOMAIN_PLAYED" || event.type === "TECHNIQUE_CAST") {
    return getCardById(event.cardId);
  }
  if (event.type === "LEADER_ABILITY_USED") return active.item.beforeState.players[event.player].leader;
  if (event.type === "SIGNATURE_ABILITY_TRIGGERED") {
    return cardFromSource(event.sourceId, active);
  }
  return undefined;
}

function tierOf(card: SourceCard | undefined, fallback: Tier = 1): Tier {
  return card && "tier" in card ? card.tier : fallback;
}

function colorOf(card: SourceCard | undefined, player: PlayerId): string {
  if (!card) return player === 0 ? "#f3b65b" : "#ef5b6b";
  const techniqueColors: Record<string, string> = {
    rasengan: "#8ecae6",
    kamehameha: "#8de1e8",
    getsuga_tensho: "#ef5b6b",
    hollow_purple: "#c77dff",
  };
  const techniqueColor = techniqueColors[card.id];
  if (techniqueColor) return techniqueColor;
  const colors: Record<string, string> = {
    "Dragon Ball": "#f3b65b",
    "One Piece": "#f2c14e",
    Naruto: "#ef8c62",
    "Jujutsu Kaisen": "#a99be8",
    Bleach: "#e8e1d2",
    "Demon Slayer": "#8de1e8",
    Overlord: "#c77dff",
    "The Eminence in Shadow": "#8ecae6",
  };
  return colors[card.verse] ?? (player === 0 ? "#f3b65b" : "#ef5b6b");
}

function cutInDetails(event: BattleEvent, active: ActiveBattleEvent): CutInDetails | null {
  if (event.type === "LEADER_ABILITY_USED") {
    const leader = active.item.beforeState.players[event.player].leader;
    return {
      title: leader.name,
      subtitle: event.abilityName,
      kicker: "LEADER ABILITY",
      imagePath: leader.imagePath,
    };
  }
  const card = sourceCard(event, active);
  if (!card || !("tier" in card)) return null;
  if (event.type === "DOMAIN_PLAYED") {
    return {
      title: card.name,
      subtitle: `${event.turnsRemaining} TURN DOMAIN`,
      kicker: "FIELD SHIFT",
      imagePath: card.imagePath,
    };
  }
  if (event.type === "TECHNIQUE_CAST" && card.tier >= 2) {
    return {
      title: card.name,
      subtitle: card.abilityName ?? "TECHNIQUE",
      kicker: `TIER ${card.tier} TECHNIQUE`,
      imagePath: card.imagePath,
    };
  }
  if (event.type === "SIGNATURE_ABILITY_TRIGGERED") {
    if (card.type !== "DOMAIN" && card.tier < 3) return null;
    return {
      title: card.name,
      subtitle: event.abilityName,
      kicker: card.type === "DOMAIN" ? "DOMAIN ABILITY" : `TIER ${card.tier} SIGNATURE`,
      imagePath: card.imagePath,
    };
  }
  return null;
}

function imageFor(path: string): HTMLImageElement | null {
  if (!path || !hasLocalArtwork(path)) return null;
  const cached = imageCache.get(path);
  if (cached) return cached.complete && cached.naturalWidth > 0 ? cached : null;
  const image = new Image();
  image.src = path;
  imageCache.set(path, image);
  return null;
}

function roundedRect(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  context.beginPath();
  context.roundRect(x, y, width, height, radius);
}

function eventPlayer(event: BattleEvent): PlayerId {
  switch (event.type) {
    case "ATTACK_DECLARED":
    case "TURN_STARTED":
    case "LEADER_ABILITY_USED":
    case "SIGNATURE_ABILITY_TRIGGERED":
    case "DOMAIN_PLAYED":
    case "TECHNIQUE_CAST":
    case "FIGHTER_SUMMONED":
      return event.player;
    case "DAMAGE_DEALT":
    case "FIGHTER_HEALED":
      return event.target.side === 0 ? 1 : 0;
    case "SHIELD_BROKEN":
    case "FIGHTER_STUNNED":
    case "FIGHTER_DEFEATED":
    case "RUSH_GRANTED":
      return event.side;
    case "FIGHTER_BUFFED":
      return event.target.side;
    default:
      return 0;
  }
}

export default function BattleVfxCanvas({
  activeEvent,
  speed = 1,
  resetKey,
}: {
  activeEvent: ActiveBattleEvent | null;
  speed?: number;
  resetKey?: number | string;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const effectsRef = useRef<VfxEffect[]>([]);
  const seenEffectIdsRef = useRef<Set<string>>(new Set());
  const frameRef = useRef(0);
  const lastAttackRef = useRef<AttackMemory | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext("2d");
    if (!context) return;
    let raf = 0;
    let previousEffectCount = -1;

    const resize = () => {
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.floor(window.innerWidth * ratio);
      canvas.height = Math.floor(window.innerHeight * ratio);
      canvas.style.width = `${window.innerWidth}px`;
      canvas.style.height = `${window.innerHeight}px`;
      canvas.dataset.pixelRatio = String(ratio);
    };
    resize();
    window.addEventListener("resize", resize);

    const drawImageTop = (image: HTMLImageElement, x: number, y: number, width: number, height: number) => {
      const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight);
      const drawWidth = image.naturalWidth * scale;
      const drawHeight = image.naturalHeight * scale;
      context.drawImage(image, x + (width - drawWidth) / 2, y, drawWidth, drawHeight);
    };

    const drawCutIn = (effect: VfxEffect, elapsed: number) => {
      const progress = Math.min(1, elapsed / effect.duration);
      const enter = Math.min(1, progress / 0.14);
      const exit = Math.max(0, (progress - 0.82) / 0.18);
      const alpha = Math.min(enter, 1 - exit);
      const width = Math.min(650, window.innerWidth * 0.9);
      const height = window.innerWidth < 600 ? 96 : 126;
      const direction = effect.player === 0 ? -1 : 1;
      const slide = (1 - enter) * direction * width * 0.75 + exit * direction * width * 0.35;
      const x = (window.innerWidth - width) / 2 + slide;
      const y = window.innerHeight * 0.43 - height / 2;
      context.save();
      context.globalAlpha = alpha;
      for (let index = 0; index < 18; index++) {
        const lineY = random01(effect.seed, index) * window.innerHeight;
        const lineX = random01(effect.seed, index + 30) * window.innerWidth;
        context.strokeStyle = index % 3 === 0 ? "rgba(239,91,107,.28)" : "rgba(243,182,91,.2)";
        context.lineWidth = 1 + random01(effect.seed, index + 60) * 3;
        context.beginPath();
        context.moveTo(lineX - 180 * direction, lineY);
        context.lineTo(lineX + 420 * direction, lineY - 80 * direction);
        context.stroke();
      }
      context.translate(x + width / 2, y + height / 2);
      context.rotate(-0.025 * direction);
      context.translate(-width / 2, -height / 2);
      roundedRect(context, 0, 0, width, height, 5);
      context.fillStyle = "rgba(10,12,15,.96)";
      context.fill();
      context.strokeStyle = effect.color;
      context.lineWidth = 2;
      context.stroke();
      context.fillStyle = effect.color;
      context.fillRect(0, 0, 7, height);
      const portraitWidth = height * 0.78;
      context.save();
      roundedRect(context, 16, 10, portraitWidth, height - 20, 3);
      context.clip();
      context.fillStyle = "#20252b";
      context.fillRect(16, 10, portraitWidth, height - 20);
      const image = imageFor(effect.imagePath);
      if (image) drawImageTop(image, 16, 10, portraitWidth, height - 20);
      else {
        context.fillStyle = "#d7c9ac";
        context.font = "700 32px 'Bebas Neue', sans-serif";
        context.textAlign = "center";
        context.fillText(effect.title.slice(0, 2).toUpperCase(), 16 + portraitWidth / 2, height / 2 + 10);
      }
      context.restore();
      const textX = portraitWidth + 34;
      context.textAlign = "left";
      context.fillStyle = effect.color;
      context.font = "600 11px 'Oswald', sans-serif";
      context.fillText(effect.kicker, textX, 30);
      context.fillStyle = "#f5eddf";
      context.font = `700 ${window.innerWidth < 600 ? 25 : 34}px 'Bebas Neue', sans-serif`;
      context.fillText(effect.title, textX, window.innerWidth < 600 ? 59 : 70, width - textX - 18);
      context.fillStyle = "#c8bdab";
      context.font = "600 13px 'Oswald', sans-serif";
      context.fillText(effect.subtitle, textX, height - 20, width - textX - 18);
      context.restore();
    };

    const drawAttack = (effect: VfxEffect, elapsed: number) => {
      const dx = effect.to.x - effect.from.x;
      const dy = effect.to.y - effect.from.y;
      const distance = Math.max(1, Math.hypot(dx, dy));
      const ux = dx / distance;
      const uy = dy / distance;
      const angle = Math.atan2(dy, dx);
      const coil = Math.max(1, effect.coilDuration);
      context.save();
      if (elapsed < coil) {
        const anticipation = 12 * Math.min(1, elapsed / coil);
        const x = effect.from.x - ux * anticipation;
        const y = effect.from.y - uy * anticipation;
        context.strokeStyle = effect.color;
        context.globalAlpha = 0.9;
        context.lineWidth = 2 + effect.intensity;
        context.beginPath();
        context.arc(x, y, 22 + anticipation, 0, Math.PI * 2);
        context.stroke();
        context.beginPath();
        context.moveTo(x - ux * 28, y - uy * 28);
        context.lineTo(x - ux * (28 + anticipation * 2), y - uy * (28 + anticipation * 2));
        context.stroke();
        context.restore();
        return;
      }
      const travel = Math.min(1, (elapsed - coil) / Math.max(1, effect.duration - coil - 24));
      const eased = 1 - Math.pow(1 - travel, 3);
      const startX = effect.from.x - ux * 12;
      const startY = effect.from.y - uy * 12;
      const x = startX + (effect.to.x - startX) * eased;
      const y = startY + (effect.to.y - startY) * eased;
      const gradient = context.createLinearGradient(startX, startY, x, y);
      gradient.addColorStop(0, "rgba(243,182,91,0)");
      gradient.addColorStop(1, effect.color);
      context.strokeStyle = gradient;
      context.lineWidth = 3 + effect.intensity * 3;
      context.beginPath();
      context.moveTo(startX, startY);
      context.lineTo(x, y);
      context.stroke();
      context.translate(x, y);
      context.rotate(angle);
      context.strokeStyle = "#fff4df";
      context.lineWidth = effect.heavy ? 5 : 3;
      context.beginPath();
      context.moveTo(-34, -18);
      context.quadraticCurveTo(8, 0, -34, 18);
      context.stroke();
      context.strokeStyle = effect.color;
      context.lineWidth = 2;
      context.beginPath();
      context.arc(0, 0, 16 + travel * 22, -0.8, 0.8);
      context.stroke();
      context.restore();
    };

    const drawSlash = (effect: VfxEffect, elapsed: number) => {
      const progress = Math.min(1, elapsed / effect.duration);
      const angle = random01(effect.seed, 2) * Math.PI * 2;
      context.save();
      context.translate(effect.to.x, effect.to.y);
      context.rotate(angle);
      context.globalAlpha = Math.sin(progress * Math.PI) * 0.95;
      context.strokeStyle = effect.color;
      context.lineCap = "round";
      for (let index = 0; index < 3; index++) {
        const offset = (index - 1) * 13;
        context.lineWidth = Math.max(1, (effect.heavy ? 5 : 3) - index * 0.5);
        context.beginPath();
        context.moveTo(-70 - progress * 35, offset - 24);
        context.quadraticCurveTo(0, offset, 72 + progress * 45, offset + 24);
        context.stroke();
      }
      context.restore();
    };

    const drawBeam = (effect: VfxEffect, elapsed: number) => {
      const progress = Math.min(1, elapsed / effect.duration);
      const alpha = Math.sin(progress * Math.PI);
      const dx = effect.to.x - effect.from.x;
      const dy = effect.to.y - effect.from.y;
      const distance = Math.max(1, Math.hypot(dx, dy));
      const ux = dx / distance;
      const uy = dy / distance;
      if (effect.finisher && elapsed < 68) {
        const inverted = Math.floor(elapsed / 34) % 2 === 1;
        const flashAlpha = 1 - elapsed / 68;
        context.save();
        context.globalAlpha = flashAlpha * 0.42;
        context.fillStyle = inverted ? "#05070a" : "#fff4df";
        context.fillRect(0, 0, window.innerWidth, window.innerHeight);
        context.translate(effect.to.x, effect.to.y);
        context.rotate(-0.35);
        context.fillStyle = inverted ? "#fff4df" : "#05070a";
        context.beginPath();
        context.moveTo(-150, -22);
        context.lineTo(80, -70);
        context.lineTo(150, 0);
        context.lineTo(65, 64);
        context.lineTo(-130, 28);
        context.closePath();
        context.fill();
        context.restore();
      }
      context.save();
      context.globalAlpha = alpha;
      context.strokeStyle = effect.color;
      context.lineWidth = 12 + effect.intensity * 5;
      context.globalAlpha = alpha * 0.2;
      context.beginPath();
      context.moveTo(effect.from.x, effect.from.y);
      context.lineTo(effect.to.x, effect.to.y);
      context.stroke();
      context.globalAlpha = alpha;
      context.strokeStyle = effect.color;
      context.lineCap = "round";
      context.lineWidth = 2 + effect.intensity * 3;
      context.beginPath();
      context.moveTo(effect.from.x, effect.from.y);
      context.lineTo(effect.to.x, effect.to.y);
      context.stroke();
      context.strokeStyle = "#fff4df";
      context.lineWidth = 1;
      context.beginPath();
      context.moveTo(effect.from.x, effect.from.y);
      context.lineTo(effect.to.x, effect.to.y);
      context.stroke();
      const travel = (progress * 1.4) % 1;
      const x = effect.from.x + dx * travel;
      const y = effect.from.y + dy * travel;
      context.fillStyle = "#fff4df";
      context.beginPath();
      context.arc(x, y, 3 + effect.intensity * 2, 0, Math.PI * 2);
      context.fill();
      context.strokeStyle = effect.color;
      context.lineWidth = 1.5;
      context.beginPath();
      context.arc(effect.to.x, effect.to.y, 12 + progress * 28, 0, Math.PI * 2);
      context.stroke();
      // Keep the direction explicit for narrow/mobile layouts.
      context.beginPath();
      context.moveTo(effect.to.x - ux * 18, effect.to.y - uy * 18);
      context.lineTo(effect.to.x, effect.to.y);
      context.stroke();
      context.restore();
    };

    const drawSummon = (effect: VfxEffect, elapsed: number) => {
      const progress = Math.min(1, elapsed / effect.duration);
      context.save();
      context.translate(effect.to.x, effect.to.y);
      context.globalAlpha = 1 - progress;
      context.strokeStyle = effect.color;
      context.lineWidth = 2 + effect.intensity;
      context.beginPath();
      context.ellipse(0, 18, 18 + progress * 62, 7 + progress * 20, 0, 0, Math.PI * 2);
      context.stroke();
      context.beginPath();
      context.moveTo(0, 12);
      context.lineTo(0, -45 - progress * 35);
      context.stroke();
      for (let index = 0; index < 8; index++) {
        const angle = (index / 8) * Math.PI * 2;
        const radius = 20 + progress * 48;
        context.beginPath();
        context.moveTo(Math.cos(angle) * radius, 18 + Math.sin(angle) * radius * 0.3);
        context.lineTo(Math.cos(angle) * (radius + 12), 18 + Math.sin(angle) * (radius + 12) * 0.3);
        context.stroke();
      }
      context.restore();
    };

    const drawImpact = (effect: VfxEffect, elapsed: number, kind: "impact" | "shield" | "heal", particleBudget: number): number => {
      const hitStop = Math.max(0, effect.hitStop);
      const local = Math.max(0, elapsed - hitStop);
      const progress = Math.min(1, local / Math.max(1, effect.duration - hitStop));
      const angle = random01(effect.seed, 2) * Math.PI * 2;
      const color = kind === "heal" ? "#8fd6a4" : kind === "shield" ? "#8de1e8" : effect.color;
      const numberColor = kind === "heal"
        ? "#8fd6a4"
        : kind === "shield"
          ? "#8de1e8"
          : effect.piercing
            ? "#c77dff"
            : "#ef5b6b";
      context.save();
      context.translate(effect.to.x, effect.to.y);
      if (elapsed < hitStop) {
        context.strokeStyle = color;
        context.lineWidth = 3;
        context.beginPath();
        context.arc(0, 0, 24 + effect.recoil, 0, Math.PI * 2);
        context.stroke();
        context.restore();
        return 0;
      }
      if ((effect.heavy || effect.finisher) && local < 68) {
        // Two 34ms inverted frames: a white ink burst followed by its negative.
        const inverted = Math.floor(local / 34) % 2 === 1;
        const alpha = 1 - local / 68;
        context.fillStyle = inverted ? `rgba(5,7,9,${0.3 * alpha})` : `rgba(255,244,223,${0.24 * alpha})`;
        context.fillRect(-window.innerWidth, -window.innerHeight, window.innerWidth * 2, window.innerHeight * 2);
        context.fillStyle = inverted ? `rgba(255,244,223,${0.34 * alpha})` : `rgba(5,7,9,${0.28 * alpha})`;
        context.beginPath();
        context.moveTo(-window.innerWidth, -window.innerHeight);
        context.lineTo(window.innerWidth * 0.2, -window.innerHeight);
        context.lineTo(-window.innerWidth * 0.15, window.innerHeight);
        context.lineTo(-window.innerWidth, window.innerHeight);
        context.fill();
      }
      context.rotate(angle);
      context.globalAlpha = 1 - progress;
      context.strokeStyle = color;
      context.lineWidth = 2 + effect.intensity * 2;
      const radius = 18 + progress * (effect.heavy ? 95 : 58);
      context.beginPath();
      if (kind === "shield") {
        for (let point = 0; point < 6; point++) {
          const theta = (point / 6) * Math.PI * 2 - Math.PI / 2;
          const x = Math.cos(theta) * radius;
          const y = Math.sin(theta) * radius;
          if (point === 0) context.moveTo(x, y);
          else context.lineTo(x, y);
        }
        context.closePath();
        context.fillStyle = color;
        context.globalAlpha = (1 - progress) * 0.12;
        context.fill();
        context.globalAlpha = 1 - progress;
      } else {
        context.arc(0, 0, radius, 0, Math.PI * 2);
      }
      context.stroke();
      context.rotate(-angle);
      const desired = kind === "shield"
        ? effect.broken ? 42 : 24
        : kind === "heal"
          ? 18
          : Math.round((effect.heavy ? 34 : 14) * effect.intensity);
      const particles = Math.min(PARTICLE_CAP, particleBudget, desired);
      for (let index = 0; index < particles; index++) {
        const particleAngle = random01(effect.seed, index + 10) * Math.PI * 2;
        const velocity = 35 + random01(effect.seed, index + 40) * (effect.heavy ? 150 : 85);
        const distance = velocity * progress;
        const x = Math.cos(particleAngle) * distance;
        const y = Math.sin(particleAngle) * distance + progress * progress * 35;
        context.fillStyle = color;
        context.globalAlpha = 1 - progress;
        if (kind === "shield") {
          context.save();
          context.translate(x, y);
          context.rotate(particleAngle + progress * 4);
          context.beginPath();
          context.moveTo(0, -8);
          context.lineTo(5, 5);
          context.lineTo(-4, 8);
          context.closePath();
          context.fill();
          context.restore();
        } else {
          context.beginPath();
          context.arc(x, y, 1.5 + random01(effect.seed, index + 70) * 3, 0, Math.PI * 2);
          context.fill();
        }
      }
      const number = kind === "heal"
        ? effect.amount
        : kind === "shield"
          ? effect.absorbed || effect.amount
          : Math.max(0, effect.amount - effect.absorbed);
      if (number > 0 || (kind === "shield" && effect.broken)) {
        const y = kind === "shield" ? 14 - progress * 48 : -34 - progress * 58;
        const x = kind === "shield" ? 38 : 0;
        const label = kind === "shield" && effect.broken && number === 0
          ? "SHIELD BREAK"
          : `${kind === "heal" ? "+" : "−"}${number.toLocaleString("en-US")}${kind === "heal" ? "" : "!"} ${kind === "shield" ? "SH" : "HP"}`;
        context.globalAlpha = Math.min(1, (1 - progress) * 2);
        context.textAlign = "center";
        context.font = `800 ${effect.heavy || effect.finisher ? 34 : 27}px 'Oswald', sans-serif`;
        context.lineWidth = 7;
        context.strokeStyle = "rgba(5,7,9,.95)";
        context.strokeText(label, x, y);
        context.lineWidth = 3;
        context.strokeStyle = "rgba(255,244,223,.96)";
        context.strokeText(label, x, y);
        context.shadowColor = "rgba(0,0,0,.95)";
        context.shadowOffsetX = 3;
        context.shadowOffsetY = 3;
        context.fillStyle = numberColor;
        context.fillText(label, x, y);
      }
      context.restore();
      return particles;
    };

    const drawDefeat = (effect: VfxEffect, elapsed: number, particleBudget: number): number => {
      const progress = Math.min(1, elapsed / effect.duration);
      const dx = effect.to.x - effect.from.x;
      const dy = effect.to.y - effect.from.y;
      const count = Math.min(24, particleBudget);
      context.save();
      if (elapsed < 34) {
        context.fillStyle = `rgba(220,225,224,${0.2 * (1 - elapsed / 34)})`;
        context.fillRect(0, 0, window.innerWidth, window.innerHeight);
      }
      for (let index = 0; index < count; index++) {
        const delay = random01(effect.seed, index + 120) * 0.28;
        const local = Math.max(0, Math.min(1, (progress - delay) / Math.max(0.01, 1 - delay)));
        const startX = effect.from.x + (random01(effect.seed, index + 140) - 0.5) * 72;
        const startY = effect.from.y + (random01(effect.seed, index + 160) - 0.5) * 72;
        const x = startX + dx * local;
        const y = startY + dy * local - Math.sin(local * Math.PI) * 42;
        context.save();
        context.translate(x, y);
        context.rotate(random01(effect.seed, index + 180) * Math.PI + local * 5);
        context.globalAlpha = (1 - local) * 0.82;
        context.fillStyle = index % 3 === 0 ? "#f1e7d4" : index % 3 === 1 ? "#4b5358" : "#171d22";
        context.beginPath();
        context.moveTo(-5, -8);
        context.lineTo(7, -2);
        context.lineTo(-2, 9);
        context.closePath();
        context.fill();
        context.restore();
      }
      context.restore();
      return count;
    };

    const drawTurn = (effect: VfxEffect, elapsed: number) => {
      const progress = elapsed / effect.duration;
      context.save();
      context.globalAlpha = Math.sin(progress * Math.PI) * 0.65;
      context.strokeStyle = effect.color;
      context.lineWidth = 2;
      context.beginPath();
      context.moveTo(0, window.innerHeight / 2);
      context.lineTo(window.innerWidth * progress, window.innerHeight / 2);
      context.stroke();
      context.restore();
    };

    const frame = (now: number) => {
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.clearRect(0, 0, window.innerWidth, window.innerHeight);
      const effects = effectsRef.current;
      effectsRef.current = effects.filter((effect) => now - effect.start < effect.duration);
      let particleBudget = PARTICLE_CAP;
      for (const effect of effectsRef.current) {
        const elapsed = Math.max(0, now - effect.start);
        if (effect.kind === "cutin") drawCutIn(effect, elapsed);
        else if (effect.kind === "attack") drawAttack(effect, elapsed);
        else if (effect.kind === "turn") drawTurn(effect, elapsed);
        else if (effect.kind === "slash") drawSlash(effect, elapsed);
        else if (effect.kind === "beam") drawBeam(effect, elapsed);
        else if (effect.kind === "summon") drawSummon(effect, elapsed);
        else if (effect.kind === "defeat") particleBudget -= drawDefeat(effect, elapsed, particleBudget);
        else particleBudget -= drawImpact(effect, elapsed, effect.kind, particleBudget);
      }
      frameRef.current += 1;
      canvas.dataset.frameCount = String(frameRef.current);
      canvas.dataset.activeEffects = String(effectsRef.current.length);
      canvas.dataset.activeEffectIds = effectsRef.current.map((effect) => effect.id).join("|");
      canvas.dataset.effectStartTimes = effectsRef.current.map((effect) => `${effect.id}@${effect.start.toFixed(3)}`).join("|");
      canvas.dataset.particleCount = String(PARTICLE_CAP - particleBudget);
      canvas.dataset.particleCap = String(PARTICLE_CAP);
      if (effectsRef.current.length !== previousEffectCount) {
        canvas.dataset.effectState = effectsRef.current.length > 0 ? "active" : "idle";
        previousEffectCount = effectsRef.current.length;
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      effectsRef.current = [];
    };
  }, []);

  // A rematch reuses this component. Clear every presentation-owned effect
  // before the new match's first event is registered.
  useEffect(() => {
    effectsRef.current = [];
    seenEffectIdsRef.current.clear();
    lastAttackRef.current = null;
    const canvas = canvasRef.current;
    if (canvas) {
      canvas.dataset.activeEffects = "0";
      canvas.dataset.activeEffectIds = "";
      canvas.dataset.effectStartTimes = "";
      canvas.dataset.effectState = "idle";
      canvas.dataset.particleCount = "0";
      canvas.dataset.lastEvent = "";
      canvas.dataset.lastEventKey = "";
      canvas.dataset.lastEffect = "";
    }
  }, [resetKey]);

  useEffect(() => {
    if (!activeEvent) return;
    const { event, item, key } = activeEvent;
    const canvas = canvasRef.current;
    if (canvas) {
      canvas.dataset.lastEvent = event.type;
      canvas.dataset.lastEventKey = key;
    }
    const now = performance.now();
    const safeSpeed = Math.max(0.5, speed);
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const seed = hashKey(key);
    const player = eventPlayer(event);
    const card = sourceCard(event, activeEvent);
    const base: VfxEffect = {
      id: key,
      itemId: item.id,
      kind: "impact",
      start: now,
      duration: 1,
      amount: 0,
      absorbed: 0,
      heavy: false,
      piercing: false,
      shield: false,
      recoil: 3,
      seed,
      player,
      title: "",
      subtitle: "",
      kicker: "",
      imagePath: "",
      from: { x: 0, y: 0 },
      to: { x: window.innerWidth / 2, y: window.innerHeight / 2 },
      tier: tierOf(card),
      intensity: 0.35,
      hitStop: 0,
      coilDuration: 80,
      finisher: false,
      broken: false,
      color: colorOf(card, player),
    };
    const add = (input: Partial<VfxEffect> & Pick<VfxEffect, "kind">) => {
      const duration = Math.max(1, (input.duration ?? base.duration) / safeSpeed);
      const next: VfxEffect = {
        ...base,
        ...input,
        id: `${key}:${input.kind}`,
        duration: reducedMotion ? Math.min(140, duration) : duration,
        hitStop: reducedMotion ? 0 : (input.hitStop ?? 0) / safeSpeed,
        coilDuration: reducedMotion ? 1 : (input.coilDuration ?? 80) / safeSpeed,
      };
      // An event can produce several effect kinds; identity includes the kind.
      if (seenEffectIdsRef.current.has(next.id)) return;
      seenEffectIdsRef.current.add(next.id);
      effectsRef.current = [
        ...effectsRef.current.filter((candidate) => next.kind !== "cutin" || candidate.kind !== "cutin"),
        next,
      ];
      if (canvas) {
        canvas.dataset.lastEffect = next.kind;
        canvas.dataset.effectState = "active";
      }
    };

    if (event.type === "ATTACK_DECLARED") {
      const defender: PlayerId = event.player === 0 ? 1 : 0;
      const from = centerOf(fighterKey(event.player, event.attackerSlot));
      const to = event.target.kind === "LEADER"
        ? centerOf(leaderKey(defender))
        : centerOf(fighterKey(defender, event.target.slot));
      if (from && to) {
        const attacker = item.beforeState.players[event.player].board[event.attackerSlot];
        const attackCard = attacker ? getCardById(attacker.cardId) : undefined;
        const tier = tierOf(attackCard);
        lastAttackRef.current = { itemId: item.id, from, to, card: attackCard, player: event.player };
        add({
          kind: "attack",
          duration: 280,
          from,
          to,
          tier,
          heavy: tier >= 3,
          intensity: 0.55 + tier * 0.2,
          recoil: 12,
          coilDuration: 80,
          color: colorOf(attackCard, event.player),
          player: event.player,
        });
      }
      return;
    }

    if (event.type === "DAMAGE_DEALT" || event.type === "FIGHTER_HEALED") {
      const to = eventTargetPoint(event);
      if (!to) return;
      const previous = lastAttackRef.current?.itemId === item.id ? lastAttackRef.current : null;
      const from = sourcePoint(event.type === "DAMAGE_DEALT" ? event.source : undefined, activeEvent)
        ?? previous?.from
        ?? { x: to.x - 90, y: to.y + 40 };
      if (event.type === "FIGHTER_HEALED") {
        add({
          kind: "heal",
          duration: 480,
          from,
          to,
          amount: event.amount,
          intensity: 0.65,
          color: "#8fd6a4",
          player: event.target.side,
        });
        return;
      }
      const profile = getImpactProfile(event, item.beforeState);
      const impactCard = card ?? previous?.card;
      const tier = tierOf(impactCard, profile.tier);
      const finisher = profile.finisher || tier >= 3;
      const heavy = profile.heavy || tier >= 3;
      const hitStop = finisher ? 95 : heavy ? 75 : 45;
      const timing = getEventTiming(event, item.beforeState);
      const absorbed = event.shieldAbsorbed ?? 0;
      const color = colorOf(impactCard, previous?.player ?? player);
      const common = {
        from,
        to,
        tier,
        heavy,
        finisher,
        hitStop,
        intensity: Math.min(2, profile.intensity + Math.max(0, tier - profile.tier) * 0.15),
        piercing: event.piercing === true,
        color,
        player: previous?.player ?? player,
      };
      add({
        ...common,
        kind: "impact",
        duration: timing.duration + hitStop,
        amount: event.amount,
        absorbed,
        recoil: heavy ? 14 : event.amount >= 400 ? 9 : 3,
      });
      add({ ...common, kind: "slash", duration: 240, amount: 0 });
      if (absorbed > 0) {
        add({
          ...common,
          kind: "shield",
          duration: 420,
          amount: absorbed,
          absorbed,
          shield: true,
          heavy: false,
          finisher: false,
          hitStop: 0,
          color: "#8de1e8",
          player: event.target.side,
        });
      }
      return;
    }

    if (event.type === "SHIELD_BROKEN") {
      const to = eventTargetPoint(event);
      if (!to) return;
      add({
        kind: "shield",
        duration: 420,
        to,
        amount: 0,
        absorbed: 0,
        heavy: true,
        finisher: true,
        shield: true,
        broken: true,
        recoil: 9,
        color: "#8de1e8",
        player: event.side,
      });
      return;
    }

    if (event.type === "FIGHTER_SUMMONED") {
      const to = eventTargetPoint(event);
      if (!to) return;
      const summonCard = getCardById(event.cardId);
      const tier = tierOf(summonCard);
      add({
        kind: "summon",
        duration: 280,
        to,
        tier,
        heavy: tier >= 3,
        intensity: 0.5 + tier * 0.2,
        color: colorOf(summonCard, event.player),
        player: event.player,
      });
      return;
    }

    if (event.type === "FIGHTER_DEFEATED") {
      const from = eventTargetPoint(event);
      const to = centerOf(`${event.side}:discard`);
      if (from && to) {
        add({
          kind: "defeat",
          duration: 240,
          from,
          to,
          heavy: true,
          finisher: true,
          color: "#a7b0b5",
          player: event.side,
        });
      }
      return;
    }

    if (event.type === "TURN_STARTED") {
      add({ kind: "turn", duration: 360, color: colorOf(undefined, event.player), player: event.player });
      return;
    }

    if (event.type === "TECHNIQUE_CAST") {
      const from = centerOf(leaderKey(event.player));
      const to = event.target.kind === "LEADER"
        ? centerOf(leaderKey(event.target.side))
        : event.target.kind === "FIGHTER"
          ? centerOf(fighterKey(event.target.side, event.target.slot))
          : null;
      if (from && to) {
        const mangaFlash = event.cardId === "kamehameha" || event.cardId === "getsuga_tensho" || event.cardId === "hollow_purple";
        add({
          kind: "beam",
          duration: 360,
          from,
          to,
          tier: tierOf(card),
          intensity: 0.7 + tierOf(card) * 0.2,
          finisher: mangaFlash,
          color: colorOf(card, event.player),
          player: event.player,
        });
      }
    }

    if (event.type === "DOMAIN_PLAYED") {
      const to = centerOf(`${event.player}:domain`);
      if (to) add({ kind: "summon", duration: 280, to, tier: tierOf(card), color: colorOf(card, event.player), player: event.player });
    }

    const details = cutInDetails(event, activeEvent);
    if (details) {
      add({
        kind: "cutin",
        duration: 550,
        player: eventPlayer(event),
        color: colorOf(card, eventPlayer(event)),
        tier: tierOf(card),
        ...details,
      });
    }
  }, [activeEvent, speed]);

  return (
    <canvas
      ref={canvasRef}
      className="battle-vfx-canvas"
      data-testid="battle-vfx"
      data-frame-count="0"
      data-active-effects="0"
      data-active-effect-ids=""
      data-effect-start-times=""
      data-effect-state="idle"
      data-particle-count="0"
      data-particle-cap={PARTICLE_CAP}
      aria-hidden="true"
    />
  );
}
