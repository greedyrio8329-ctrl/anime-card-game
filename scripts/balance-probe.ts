import { chooseBotAction } from "../src/engine/bot";
import { applyAction, createMatch } from "../src/engine/reducer";
import { LEADER_AINZ, LEADER_LUFFY } from "../src/data/leaders";
import type { PlayerId } from "../src/engine/types";

function expand(pairs: [string, number][]): string[] {
  return pairs.flatMap(([id, count]) => Array.from({ length: count }, () => id));
}
const decks = {
  rush: expand([["rock_lee",2],["tanjiro_kamado",2],["rasengan",2],["yuji_itadori",2],["luffy_fighter",2],["getsuga_tensho",2],["goku",2],["gojo_satoru",2],["ichigo_kurosaki",2],["naruto_uzumaki",2]]),
  control: expand([["rock_lee",2],["tanjiro_kamado",2],["rasengan",2],["yuji_itadori",2],["luffy_fighter",2],["shadow_garden",2],["kamehameha",2],["hollow_purple",2],["gojo_satoru",1],["infinite_void",1],["ainz_ooal_gown",1],["goku_god",1]]),
  core: expand([["rock_lee",2],["tanjiro_kamado",2],["rasengan",2],["yuji_itadori",2],["luffy_fighter",2],["getsuga_tensho",2],["goku",2],["gojo_satoru",2],["ichigo_kurosaki",1],["naruto_uzumaki",1],["ainz_ooal_gown",1],["goku_god",1]]),
  mid: expand([["rock_lee",2],["tanjiro_kamado",2],["rasengan",2],["yuji_itadori",2],["luffy_fighter",2],["getsuga_tensho",2],["kamehameha",2],["hollow_purple",2],["gojo_satoru",2],["ainz_ooal_gown",1],["infinite_void",1]]),
  noGod: expand([["rock_lee",2],["tanjiro_kamado",2],["rasengan",2],["yuji_itadori",2],["luffy_fighter",2],["getsuga_tensho",2],["goku",2],["gojo_satoru",2],["ichigo_kurosaki",2],["infinite_void",1],["ainz_ooal_gown",1]]),
  nz1: expand([["rock_lee",2],["tanjiro_kamado",2],["rasengan",2],["yuji_itadori",2],["luffy_fighter",2],["getsuga_tensho",2],["goku",1],["kamehameha",1],["gojo_satoru",1],["shadow_garden",1],["ichigo_kurosaki",1],["ainz_ooal_gown",1],["infinite_void",1],["goku_god",1]]),
  nz2: expand([["rock_lee",2],["tanjiro_kamado",2],["rasengan",2],["yuji_itadori",2],["luffy_fighter",2],["getsuga_tensho",2],["goku",2],["gojo_satoru",1],["hollow_purple",1],["shadow_garden",1],["ichigo_kurosaki",1],["ainz_ooal_gown",1],["infinite_void",1]]),
  nz3: expand([["rock_lee",2],["tanjiro_kamado",2],["rasengan",2],["yuji_itadori",2],["luffy_fighter",2],["getsuga_tensho",2],["goku",2],["gojo_satoru",2],["shadow_garden",1],["ichigo_kurosaki",1],["ainz_ooal_gown",1],["infinite_void",1]]),
  nz4: expand([["rock_lee",2],["tanjiro_kamado",2],["rasengan",2],["yuji_itadori",2],["luffy_fighter",2],["getsuga_tensho",2],["goku",2],["gojo_satoru",2],["ichigo_kurosaki",1],["naruto_uzumaki",1],["ainz_ooal_gown",1],["infinite_void",1]]),
  nz5: expand([["rock_lee",2],["tanjiro_kamado",2],["rasengan",2],["yuji_itadori",2],["luffy_fighter",2],["getsuga_tensho",2],["goku",2],["gojo_satoru",2],["ichigo_kurosaki",1],["naruto_uzumaki",1],["ainz_ooal_gown",1],["shadow_garden",1]]),
  nz6: expand([["rock_lee",2],["tanjiro_kamado",2],["rasengan",2],["yuji_itadori",2],["luffy_fighter",2],["getsuga_tensho",2],["goku",2],["gojo_satoru",2],["ichigo_kurosaki",1],["naruto_uzumaki",1],["infinite_void",1],["goku_god",1]]),
} as const;
type DeckName = keyof typeof decks;

function run(a: DeckName, b: DeckName, games = 100): void {
  if (decks[a].length !== 20 || decks[b].length !== 20) throw new Error("bad deck");
  let aw = 0, bw = 0, draws = 0, turns = 0, errors = 0;
  for (let i = 0; i < games; i++) {
    const firstPlayer: PlayerId = i % 2 === 0 ? 0 : 1;
    try {
      let state = createMatch({ seed: 0x9e3779b9 + i * 7919, decks: [[...decks[a]],[...decks[b]]], leaders: [LEADER_LUFFY, LEADER_AINZ], firstPlayer }).state;
      let actions = 0;
      while (state.phase === "PLAYING" && actions < 3000 && state.turn <= 160) {
        state = applyAction(state, chooseBotAction(state, state.activePlayer)).state;
        actions++;
      }
      if (state.phase !== "PLAYING" && state.winner === 0) aw++;
      else if (state.phase !== "PLAYING" && state.winner === 1) bw++;
      else if (state.phase !== "PLAYING") draws++;
      else errors++;
      turns += state.turn;
    } catch { errors++; }
  }
  console.log(`${a.padEnd(8)} vs ${b.padEnd(8)} ${String(aw).padStart(3)}-${String(bw).padStart(3)} draw ${draws} err ${errors} turns ${(turns/games).toFixed(1)}`);
}

run("rush", "rush");
run("control", "control");
run("core", "core");
run("mid", "mid");
run("noGod", "noGod");
run("rush", "core");
run("core", "rush");
run("rush", "mid");
run("mid", "rush");
run("core", "mid");
run("mid", "core");
run("control", "core");
run("core", "control");
run("rush", "noGod");
run("noGod", "rush");
run("core", "noGod");
run("noGod", "core");
run("rush", "nz1");
run("nz1", "rush");
run("rush", "nz2");
run("nz2", "rush");
run("rush", "nz3");
run("nz3", "rush");
run("rush", "nz4");
run("nz4", "rush");
run("rush", "nz5");
run("nz5", "rush");
run("rush", "nz6");
run("nz6", "rush");
run("nz1", "nz1");
run("nz2", "nz2");
run("nz3", "nz3");
run("nz4", "nz4");
run("nz5", "nz5");
run("nz6", "nz6");
