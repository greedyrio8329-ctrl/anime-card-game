# Inkbound — Anime Card Game

Inkbound is a deterministic anime trading-card game with a headless TypeScript engine and a responsive Next.js Player-vs-local-AI interface. The tabletop UI includes tactile rarity foil, sequential battle choreography, five-stage pack opening, a persistent collection, and a validated deck builder. Local artwork is manifest-gated with a clean fallback, and audio combines an app-wide hosted BGM loop with registered local recordings when available and layered Web Audio foley otherwise.

## Run

```bash
npm install
npm run dev
```

Routes:

- `/` — home, quick launches, and interactive card previews
- `/battle` — Player vs. local heuristic AI
- `/packs` — sealed rip, card stack, sequential reveals, and collection summary
- `/decks` — leader selection, filters, ownership, cost curve, and deck saving

The UI starts with **300 coins** and clearly labeled **Test Mode / All Cards Unlocked**, allowing three paid packs or free test packs immediately. Collection, settings, and the active deck persist in local storage under `inkbound.collection.v1`, `inkbound.settings.v1`, and `inkbound.active-deck.v1`. Storage is read only after client mounting.

## Verify

```bash
npx tsc --noEmit
npx tsx scripts/sim.ts
npm run build
npm audit
```

The simulation runs focused mechanics assertions and 100 deterministic AI-vs-AI matches. It checks finite numbers, energy limits, six-slot boards, card conservation (including an active Domain), input-state immutability, deterministic packs, and the 100-turn stall limit.

## Engine API

- `createInitialState(config)` creates a shuffled match with four-card opening hands.
- `createMatch(config)` also returns the opening `MATCH_STARTED`, `CARD_DRAWN`, and `TURN_STARTED` events.
- `applyAction(state, action)` returns `{ state, events }` without mutating the input state. A first legal action on a state from `createInitialState` emits the opening event batch automatically.
- `chooseBotAction(state, player)` returns a legal heuristic action for the active player.
- `openPack(seed)` deterministically returns five card pulls with rarity/tier metadata.
- `validateDeck(cards, collection, testMode)` checks exactly 20 known cards, at most two copies, and ownership unless Test Mode is enabled.

All random choices thread through `src/engine/rng.ts`. React never calculates combat outcomes: controls use the engine's legal-action/target helpers, and `applyAction` remains authoritative. `src/components/useBattleQueue.ts` presents each typed `BattleEvent` in sequence before committing the resulting state. Engine and data modules have no React, DOM, Next.js, animation, audio, or external-API dependency.

## Local artwork

Card data owns the exact 3:4 portrait paths in `imagePath`: `/cards/<id>.png` and `/cards/leader_<id>.png`. Four local PNGs are currently registered in `public/cards/manifest.json`; the other fourteen cards use deterministic field-study SVG blueprints with large initials, geometric motifs, and verse/rarity accents. Only registered paths are requested. Images remain absolutely positioned and hidden until decoded, while the blueprint stays mounted underneath, so loading or failure does not expose broken-image icons or shift the card frame. Add properly licensed artwork at the canonical path and register it in the manifest to enable it. No remote image URLs are used.

## File-based audio with immediate foley fallback

`public/audio/manifest.json` starts with an empty `available` list, so a fresh checkout makes **no missing local SFX requests**. The adapter immediately schedules filtered-noise and sine-based Web Audio foley; it does not use square/triangle chiptune beeps. When a hook is registered and decoded, subsequent cues use Web Audio buffer playback instead. Audio failures never interrupt play.

## App-wide BGM

The shared audio manager streams the supplied **PixelVault MP3** from `https://img.pixelvault.dev/proj_rkh5xetccmf8/aud_oytvze23oqsn.mp3`. It is a single looping, hidden media element owned outside the route components, so Home, Packs, Decks, and Battle share the same playback rather than restarting a battle-only track. It starts after the first pointer/key gesture required by browser autoplay policies and follows the shared mute and audio-volume controls. BGM is separate from the 17 SFX manifest hooks; no substitute or generated music is used. The hosted file is streamed rather than copied into this repository.

1. Add licensed recordings using the 17 exact hooks documented in [`public/audio/README.md`](public/audio/README.md).
2. Add each enabled hook name to `available` in `public/audio/manifest.json`.
3. Adjust `files.<hook>.url` if using another local format such as `.ogg` or `.wav`.

Browser autoplay rules require the first pointer/key gesture before audio can start. Mute and audio volume are available in the shared header and battle toolbar. Diagnostics describe scheduling, decoded-buffer state, and BGM media state; they are not a measure of speaker audibility.

See [`docs/pass-2.md`](docs/pass-2.md) for the UI architecture and verification notes.
