import { getCardById } from "../data/cards";
import type {
  Card,
  CardType,
  DomainInstance,
  FighterInstance,
  Keyword,
  LeaderCard,
  Rarity,
  Tier,
  Verse,
} from "../engine/types";

export type CardLike = Card | LeaderCard;
export type DisplayType = CardType | "LEADER";

export interface CardPresentation {
  id: string;
  name: string;
  verse: Verse;
  formLabel: string;
  imagePath: string;
  type: DisplayType;
  tier: Tier | null;
  rarity: Rarity | null;
  cost: number | null;
  atk: number | null;
  hp: number | null;
  maxHp: number | null;
  shield: number;
  keywords: Keyword[];
  abilityName: string;
  abilityText: string;
  flavorText?: string;
  domainDuration?: number;
}

const rarityByTier: Record<Tier, Rarity> = {
  1: "COMMON",
  2: "RARE",
  3: "LEGENDARY",
  4: "GOD",
};

export function isLeaderCard(card: CardLike): card is LeaderCard {
  return !("type" in card);
}

export function presentCard(
  card: CardLike,
  fighter?: FighterInstance,
  leaderHp?: number,
): CardPresentation {
  if (isLeaderCard(card)) {
    return {
      id: card.id,
      name: card.name,
      verse: card.verse,
      formLabel: card.formLabel,
      imagePath: card.imagePath,
      type: "LEADER",
      tier: null,
      rarity: null,
      cost: null,
      atk: null,
      hp: leaderHp ?? card.hp,
      maxHp: card.hp,
      shield: 0,
      keywords: [],
      abilityName: card.abilityName,
      abilityText: card.abilityText,
    };
  }
  return {
    id: card.id,
    name: card.name,
    verse: card.verse,
    formLabel: card.formLabel,
    imagePath: card.imagePath,
    type: card.type,
    tier: card.tier,
    rarity: card.rarity,
    cost: card.cost,
    atk: fighter
      ? Math.max(0, Math.floor(fighter.baseAtk + fighter.buffAtk + fighter.tempAtk + fighter.auraAtk))
      : card.atk,
    hp: fighter ? fighter.hp : card.hp,
    maxHp: fighter
      ? Math.max(0, Math.floor(fighter.baseHp + fighter.buffHp + fighter.tempHp))
      : card.hp,
    shield: fighter ? fighter.shield : (card.shield ?? 0),
    keywords: fighter
      ? [...fighter.keywords, ...(fighter.tempRush && !fighter.keywords.includes("RUSH") ? ["RUSH" as const] : [])]
      : [...card.keywords],
    abilityName: fighter?.abilityName ?? card.abilityName ?? card.name,
    abilityText: fighter?.abilityName
      ? (card.abilityText ?? "Signature ability")
      : (card.abilityText ?? ""),
    flavorText: card.flavorText,
    domainDuration: card.domainDuration,
  };
}

export function presentFighter(fighter: FighterInstance): CardPresentation {
  const card = getCardById(fighter.cardId);
  if (card) return presentCard(card, fighter);
  return {
    id: fighter.cardId,
    name: fighter.name,
    verse: fighter.verse,
    formLabel: fighter.formLabel,
    imagePath: `/cards/${fighter.cardId}.png`,
    type: "FIGHTER",
    tier: fighter.tier,
    rarity: rarityByTier[fighter.tier],
    cost: null,
    atk: Math.max(0, Math.floor(fighter.baseAtk + fighter.buffAtk + fighter.tempAtk + fighter.auraAtk)),
    hp: fighter.hp,
    maxHp: Math.max(0, Math.floor(fighter.baseHp + fighter.buffHp + fighter.tempHp)),
    shield: fighter.shield,
    keywords: [...fighter.keywords],
    abilityName: fighter.abilityName ?? fighter.name,
    abilityText: "Signature ability",
  };
}

export function presentDomain(domain: DomainInstance): CardPresentation | null {
  const card = getCardById(domain.cardId);
  if (!card) return null;
  return {
    ...presentCard(card),
    domainDuration: domain.turnsRemaining,
  };
}

export function formatStat(value: number | null): string {
  return value === null ? "—" : value.toLocaleString("en-US");
}

export function rarityName(rarity: Rarity | null): string {
  if (rarity === null) return "LEADER";
  return rarity.charAt(0) + rarity.slice(1).toLowerCase();
}

export function typeName(type: DisplayType): string {
  if (type === "TECHNIQUE") return "Technique";
  if (type === "DOMAIN") return "Domain";
  if (type === "LEADER") return "Leader";
  return "Fighter";
}

export function keywordName(keyword: Keyword): string {
  if (keyword === "FIRST_STRIKE") return "First Strike";
  return keyword.charAt(0) + keyword.slice(1).toLowerCase();
}
