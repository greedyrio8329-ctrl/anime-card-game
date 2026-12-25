import type { LeaderCard } from "../engine/types";

/** Two playable 7,500-HP Leaders with executable once-per-turn abilities. */
export const LEADER_LUFFY: LeaderCard = {
  id: "luffy",
  name: "Monkey D. Luffy",
  verse: "One Piece",
  formLabel: "Gear 5 — Wano",
  hp: 7500,
  imagePath: "/cards/leader_luffy.png",
  abilityName: "Drums of Liberation",
  abilityText: "Once per turn: target a friendly Fighter gains +200 ATK and RUSH this turn.",
  abilityTrigger: { kind: "ACTIVE_ONCE_PER_TURN" },
  abilityEffect: {
    kind: "SEQUENCE",
    effects: [
      { kind: "BUFF_ATK", amount: 200, target: "ALLY_FIGHTER", duration: "THIS_TURN" },
      { kind: "GRANT_RUSH", target: "ALLY_FIGHTER", duration: "THIS_TURN" },
    ],
  },
};

export const LEADER_AINZ: LeaderCard = {
  id: "ainz",
  name: "Ainz Ooal Gown",
  verse: "Overlord",
  formLabel: "Overlord of Nazarick",
  hp: 7500,
  imagePath: "/cards/leader_ainz.png",
  abilityName: "Dark Wisdom / Magic Shield",
  abilityText: "Once per turn, choose one: heal your Leader 250 HP, or grant the lowest-HP allied Fighter +200 Shield.",
  abilityTrigger: { kind: "ACTIVE_ONCE_PER_TURN" },
  abilityEffect: {
    kind: "CHOOSE_ONE",
    options: [
      { kind: "HEAL", amount: 250, target: "ALLY_LEADER" },
      { kind: "GRANT_SHIELD", amount: 200, target: "ALLY_FIGHTER", automaticTarget: true },
    ],
  },
};

export const LEADERS: LeaderCard[] = [LEADER_LUFFY, LEADER_AINZ];

export function getLeaderById(id: string): LeaderCard | undefined {
  return LEADERS.find((leader) => leader.id === id);
}
