"use client";

import { useEffect, useRef } from "react";
import { getCardById } from "../data/cards";
import type { BattleEvent, Card, PlayerId } from "../engine/types";
import { hasLocalArtwork } from "../lib/artwork";
import type { ActiveBattleEvent } from "./useBattleQueue";

interface Point {
  x: number;
  y: number;
}

type EffectKind = "attack" | "impact" | "shield" | "heal" | "cutin" | "turn";

interface VfxEffect {
  id: string;
  itemId: number;
  kind: EffectKind;
  start: number;
  duration: number;
  from: Point;
  to: Point;
  amount: number;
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
}

interface CutInDetails {
  title: string;
  subtitle: string;
  kicker: string;
  imagePath: string;
}

const imageCache = new Map<string, HTMLImageElement>();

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
  if (event.type === "SHIELD_BROKEN" || event.type === "FIGHTER_STUNNED") {
    return centerOf(fighterKey(event.side, event.slot));
  }
  return null;
}

function sourceCard(event: BattleEvent, active: ActiveBattleEvent): Card | undefined {
  if (event.type === "DOMAIN_PLAYED" || event.type === "TECHNIQUE_CAST") {
    return getCardById(event.cardId);
  }
  if (event.type !== "SIGNATURE_ABILITY_TRIGGERED") return undefined;
  const direct = getCardById(event.sourceId);
  if (direct) return direct;
  const fighter = active.item.beforeState.players[event.player].board.find(
    (candidate) => candidate?.instanceId === event.sourceId,
  );
  return fighter ? getCardById(fighter.cardId) : undefined;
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
  if (!card) return null;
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

export default function BattleVfxCanvas({
  activeEvent,
  speed = 1,
}: {
  activeEvent: ActiveBattleEvent | null;
  speed?: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const effectsRef = useRef<VfxEffect[]>([]);
  const seenEffectIdsRef = useRef<Set<string>>(new Set());
  const frameRef = useRef(0);
  const lastAttackRef = useRef<{ itemId: number; from: Point; to: Point } | null>(null);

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
      context.strokeStyle = effect.player === 0 ? "#f3b65b" : "#ef5b6b";
      context.lineWidth = 2;
      context.stroke();
      context.fillStyle = effect.player === 0 ? "#f3b65b" : "#ef5b6b";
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
      context.fillStyle = effect.player === 0 ? "#f3b65b" : "#ef5b6b";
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
      context.save();
      if (elapsed < 80) {
        const anticipation = 12 * (elapsed / 80);
        const x = effect.from.x - ux * anticipation;
        const y = effect.from.y - uy * anticipation;
        context.strokeStyle = "rgba(243,182,91,.9)";
        context.lineWidth = 2;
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
      const travel = Math.min(1, (elapsed - 80) / Math.max(1, effect.duration - 150));
      const eased = 1 - Math.pow(1 - travel, 3);
      const x = effect.from.x + dx * eased;
      const y = effect.from.y + dy * eased;
      const gradient = context.createLinearGradient(effect.from.x, effect.from.y, x, y);
      gradient.addColorStop(0, "rgba(243,182,91,0)");
      gradient.addColorStop(1, effect.heavy ? "rgba(239,91,107,.95)" : "rgba(243,182,91,.95)");
      context.strokeStyle = gradient;
      context.lineWidth = effect.heavy ? 8 : 4;
      context.beginPath();
      context.moveTo(effect.from.x, effect.from.y);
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
      context.strokeStyle = effect.heavy ? "#ef5b6b" : "#f3b65b";
      context.lineWidth = 2;
      context.beginPath();
      context.arc(0, 0, 16 + travel * 22, -0.8, 0.8);
      context.stroke();
      context.restore();
    };

    const drawImpact = (effect: VfxEffect, elapsed: number, kind: "impact" | "shield" | "heal") => {
      const hitStop = effect.heavy ? 85 : 55;
      const local = Math.max(0, elapsed - hitStop);
      const progress = Math.min(1, local / Math.max(1, effect.duration - hitStop));
      const angle = random01(effect.seed, 2) * Math.PI * 2;
      context.save();
      context.translate(effect.to.x, effect.to.y);
      if (elapsed < hitStop) {
        context.strokeStyle = kind === "shield" ? "#8de1e8" : "#f3b65b";
        context.lineWidth = 3;
        context.beginPath();
        context.arc(0, 0, 24 + effect.recoil, 0, Math.PI * 2);
        context.stroke();
        context.restore();
        return;
      }
      if (effect.heavy && local < 34) {
        context.fillStyle = `rgba(255,244,223,${0.2 * (1 - local / 34)})`;
        context.fillRect(-window.innerWidth, -window.innerHeight, window.innerWidth * 2, window.innerHeight * 2);
      }
      context.rotate(angle);
      const color = kind === "heal" ? "#8fd6a4" : kind === "shield" ? "#8de1e8" : effect.piercing ? "#ef5b6b" : "#f3b65b";
      for (let index = 0; index < (effect.heavy ? 5 : 3); index++) {
        const offset = (index - 1) * 13;
        context.strokeStyle = color;
        context.globalAlpha = 1 - progress;
        context.lineWidth = effect.heavy ? 5 - index * 0.5 : 3;
        context.beginPath();
        context.moveTo(-70 - progress * 35, offset - 24);
        context.quadraticCurveTo(0, offset, 72 + progress * 45, offset + 24);
        context.stroke();
      }
      context.rotate(-angle);
      context.globalAlpha = 1 - progress;
      context.strokeStyle = color;
      context.lineWidth = 3;
      context.beginPath();
      context.arc(0, 0, 18 + progress * (effect.heavy ? 95 : 58), 0, Math.PI * 2);
      context.stroke();

      const particles = kind === "shield" ? 16 : effect.heavy ? 24 : 12;
      for (let index = 0; index < particles; index++) {
        const particleAngle = random01(effect.seed, index + 10) * Math.PI * 2;
        const speed = 35 + random01(effect.seed, index + 40) * (effect.heavy ? 150 : 85);
        const distance = speed * progress;
        const x = Math.cos(particleAngle) * distance;
        const y = Math.sin(particleAngle) * distance + progress * progress * 35;
        context.fillStyle = color;
        context.globalAlpha = 1 - progress;
        if (kind === "shield") {
          context.save();
          context.translate(x, y);
          context.rotate(particleAngle + progress * 4);
          context.fillRect(-2, -6, 4, 12);
          context.restore();
        } else {
          context.beginPath();
          context.arc(x, y, 1.5 + random01(effect.seed, index + 70) * 3, 0, Math.PI * 2);
          context.fill();
        }
      }

      if (kind !== "shield" && effect.amount > 0) {
        const y = -34 - progress * 58;
        context.globalAlpha = Math.min(1, (1 - progress) * 2);
        context.textAlign = "center";
        context.font = `800 ${effect.heavy ? 34 : 27}px 'Oswald', sans-serif`;
        context.lineWidth = 5;
        context.strokeStyle = "rgba(5,7,9,.95)";
        const text = `${kind === "heal" ? "+" : "−"}${effect.amount.toLocaleString("en-US")}`;
        context.strokeText(text, 0, y);
        context.fillStyle = kind === "heal" ? "#a9efbc" : "#fff1d6";
        context.fillText(text, 0, y);
      }
      context.restore();
    };

    const drawTurn = (effect: VfxEffect, elapsed: number) => {
      const progress = elapsed / effect.duration;
      context.save();
      context.globalAlpha = Math.sin(progress * Math.PI) * 0.65;
      context.strokeStyle = effect.player === 0 ? "#f3b65b" : "#ef5b6b";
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
      for (const effect of effectsRef.current) {
        const elapsed = Math.max(0, now - effect.start);
        if (effect.kind === "cutin") drawCutIn(effect, elapsed);
        else if (effect.kind === "attack") drawAttack(effect, elapsed);
        else if (effect.kind === "turn") drawTurn(effect, elapsed);
        else drawImpact(effect, elapsed, effect.kind);
      }
      frameRef.current += 1;
      canvas.dataset.frameCount = String(frameRef.current);
      canvas.dataset.activeEffects = String(effectsRef.current.length);
      canvas.dataset.activeEffectIds = effectsRef.current.map((effect) => effect.id).join("|");
      canvas.dataset.effectStartTimes = effectsRef.current
        .map((effect) => `${effect.id}@${effect.start.toFixed(3)}`)
        .join("|");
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
    };
  }, []);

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
    const seed = hashKey(key);
    const base = {
      id: key,
      itemId: item.id,
      start: now,
      amount: 0,
      heavy: false,
      piercing: false,
      shield: false,
      recoil: 3,
      seed,
      player: (event.type === "ATTACK_DECLARED" || event.type === "TURN_STARTED" || event.type === "LEADER_ABILITY_USED" || event.type === "SIGNATURE_ABILITY_TRIGGERED" || event.type === "DOMAIN_PLAYED" || event.type === "TECHNIQUE_CAST" ? event.player : 0) as PlayerId,
      title: "",
      subtitle: "",
      kicker: "",
      imagePath: "",
      from: { x: 0, y: 0 },
      to: { x: window.innerWidth / 2, y: window.innerHeight / 2 },
    };
    const add = (effect: VfxEffect) => {
      const duration = effect.duration / safeSpeed;
      // An event can produce both an impact and a shield effect, so identity
      // includes the kind. A repeated wrapper render must never restart it.
      const next = { ...effect, id: `${effect.id}:${effect.kind}`, duration };
      if (seenEffectIdsRef.current.has(next.id)) return;
      seenEffectIdsRef.current.add(next.id);
      effectsRef.current = [
        ...effectsRef.current.filter((candidate) =>
          next.kind !== "cutin" || candidate.kind !== "cutin",
        ),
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
        lastAttackRef.current = { itemId: item.id, from, to };
        add({
          ...base,
          kind: "attack",
          duration: 480,
          from,
          to,
          heavy: (attacker?.tier ?? 1) >= 3,
          recoil: 12,
          player: event.player,
        });
      }
      return;
    }

    if (event.type === "DAMAGE_DEALT" || event.type === "FIGHTER_HEALED") {
      const to = eventTargetPoint(event);
      if (!to) return;
      const heavy = event.type === "DAMAGE_DEALT" && event.amount >= 800;
      const previous = lastAttackRef.current?.itemId === item.id ? lastAttackRef.current : null;
      const shielded = event.type === "DAMAGE_DEALT" && (event.shieldAbsorbed ?? 0) > 0;
      add({
        ...base,
        kind: event.type === "FIGHTER_HEALED" ? "heal" : "impact",
        duration: heavy ? 430 : 310,
        from: previous?.from ?? { x: to.x - 90, y: to.y + 40 },
        to,
        amount: event.amount,
        heavy,
        piercing: event.type === "DAMAGE_DEALT" && event.piercing === true,
        shield: shielded,
        recoil: heavy ? 14 : event.amount >= 400 ? 9 : 3,
        player: event.target.side === 0 ? 1 : 0,
      });
      if (shielded) {
        add({
          ...base,
          kind: "shield",
          duration: 380,
          to,
          amount: 0,
          heavy: false,
          shield: true,
          recoil: 9,
          player: event.target.side,
        });
      }
      return;
    }

    if (event.type === "SHIELD_BROKEN") {
      const to = eventTargetPoint(event);
      if (!to) return;
      add({
        ...base,
        kind: "shield",
        duration: 480,
        to,
        heavy: true,
        shield: true,
        recoil: 9,
        player: event.side,
      });
      return;
    }

    if (event.type === "TURN_STARTED") {
      add({ ...base, kind: "turn", duration: 360, player: event.player });
      return;
    }

    const details = cutInDetails(event, activeEvent);
    if (details) {
      add({
        ...base,
        kind: "cutin",
        duration: 650,
        player: event.type === "LEADER_ABILITY_USED" || event.type === "SIGNATURE_ABILITY_TRIGGERED" || event.type === "DOMAIN_PLAYED" || event.type === "TECHNIQUE_CAST" ? event.player : 0,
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
      aria-hidden="true"
    />
  );
}
