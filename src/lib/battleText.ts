import type { BattleEvent } from "../engine/types";

function sideName(side: 0 | 1): string {
  return side === 0 ? "You" : "AI";
}

export function describeBattleEvent(event: BattleEvent): string {
  switch (event.type) {
    case "MATCH_STARTED":
      return `Match started · seed ${event.seed} · ${sideName(event.firstPlayer)} move first`;
    case "TURN_STARTED":
      return `Turn ${event.turn} · ${sideName(event.player)} start with ${event.maxEnergy} max energy`;
    case "CARD_DRAWN":
      return `${sideName(event.player)} drew ${event.cardId.replaceAll("_", " ")} · hand ${event.handSize}`;
    case "FATIGUE_DAMAGE":
      return `${sideName(event.player)} fatigue ${event.fatigueCount} · ${event.damage} damage · leader ${event.leaderHp} HP`;
    case "FIGHTER_SUMMONED":
      return `${sideName(event.player)} summoned ${event.name} to slot ${event.slot + 1}`;
    case "TECHNIQUE_CAST":
      return `${sideName(event.player)} cast ${event.name}`;
    case "DOMAIN_PLAYED":
      return `${sideName(event.player)} played ${event.name} · ${event.turnsRemaining} turns`;
    case "DOMAIN_EXPIRED":
      return `${sideName(event.player)}’s ${event.name} expired`;
    case "LEADER_ABILITY_USED":
      return `${sideName(event.player)} used ${event.abilityName}`;
    case "SIGNATURE_ABILITY_TRIGGERED":
      return `${event.sourceName} triggered ${event.abilityName} · ${event.trigger.replaceAll("_", " ")}`;
    case "ATTACK_DECLARED":
      return `${event.attackerName} attacked ${event.target.kind === "LEADER" ? "the leader" : `fighter slot ${event.target.slot + 1}`}`;
    case "DAMAGE_DEALT":
      return `${event.target.kind === "LEADER" ? `${sideName(event.target.side)} leader` : event.target.name} took ${event.amount} damage${event.piercing ? " (shield piercing)" : ""}${event.source ? ` from ${event.source}` : ""}`;
    case "SHIELD_BROKEN":
      return `${event.name}’s shield broke`;
    case "FIGHTER_HEALED":
      return `${event.target.kind === "LEADER" ? `${sideName(event.target.side)} leader` : event.target.name} healed ${event.amount} · ${event.newHp} HP`;
    case "FIGHTER_BUFFED":
      return `${event.target.name} ${event.amount >= 0 ? "gained" : "lost"} ${Math.abs(event.amount)} ${event.buffType}${event.duration ? ` · ${event.duration.toLowerCase()}` : ""}`;
    case "RUSH_GRANTED":
      return `${event.name} gained RUSH · ${event.duration.toLowerCase()}`;
    case "FIGHTER_STUNNED":
      return `${event.name} is stunned for ${event.stunTurns} turn${event.stunTurns === 1 ? "" : "s"}`;
    case "FIGHTER_DEFEATED":
      return `${event.name} was defeated · slot ${event.slot + 1}`;
    case "TURN_ENDED":
      return `${sideName(event.player)} ended turn ${event.turn}`;
    case "GAME_OVER":
      return event.winner === "DRAW" ? "Game over · draw" : `Game over · ${sideName(event.winner)} win`;
  }
}

export function battleEventLabel(event: BattleEvent): string {
  return event.type.replaceAll("_", " ").toLowerCase();
}
