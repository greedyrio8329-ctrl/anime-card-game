# Pass 2 — responsive tabletop UI

## Scope and invariants

Pass 2 preserves the Pass 1 engine, card registry, leaders, starter decks, and simulation. Next.js 16.5.3 and React 19.3.1 remain unchanged. Animation imports come from `motion/react`; icons come from `lucide-react`; Tailwind CSS v4 enters through `@import "tailwindcss"` and `@tailwindcss/postcss`.

The interface uses a warm matte obsidian/slate playmat, registration marks, cream ink, and rarity-restricted paper/silver/gold/crimson treatments. It uses no remote artwork or generic neon gradients. Registered local PNGs are opt-in through the artwork manifest; other cards retain the print-style fallback. Audio combines an app-wide hosted BGM loop with optional registered local recordings and immediate filtered-noise/sine Web Audio foley.

## Application structure

- `AppProvider` owns mounted client persistence for collection, settings, active deck, and card inspection.
- `AppShell` provides Home/Battle/Packs/Decks navigation, coins, mute, and shared audio volume. The singleton `AudioManager` owns one hidden looping app-BGM media element outside route trees, so navigation does not restart it.
- `TcgCard` owns the strict 3:4 card hierarchy, local-image fallback, pointer CSS variables, rarity foil, and inspect action. `CardInspectModal` provides the full-screen readable view.
- `BattleArena` maps engine legal targets to summons, techniques, attacks, GUARD, leader abilities, and End Turn. Nested inspect/domain actions stop click and keyboard propagation.
- `useBattleQueue` walks typed `BattleEvent[]` sequentially. Summon ghosts, lunges, 40/65ms heavy hit-stop timing, recoil, damage/healing numbers, shield cracks, defeat fades, Domain banners, and ability cut-ins are presentation only. Authoritative state commits when the batch completes; React does not reimplement damage or shield rules.
- `PackOpener` uses deterministic `openPack(seed)` / `purchasePack` results, sorts the five pulls by ascending tier, supports click/swipe/keyboard rip, individual reveals, Reveal All, God Grade anticipation, and NEW/DUPLICATE summaries. Collection updates happen once when the pack starts.
- `DeckBuilder` uses engine composition/ownership validation, leader choice, Tier/Type/Verse filters, a live Cost 1–10 curve, two-copy limits, local saves, and Save & Battle.

Below `lg`, leaders become compact strips, each six-slot board becomes two rows of three, and the hand remains a separate safe-area-padded horizontal rail. At desktop widths the six-column board and dedicated hand dock remain in normal flow rather than overlapping the HUD.

## Persistence and Test Mode

| Key | Contents |
| --- | --- |
| `inkbound.collection.v1` | Coins, owned card counts, Test Mode, pack/match statistics |
| `inkbound.settings.v1` | Mute, volume, Fast Animations |
| `inkbound.active-deck.v1` | Active leader, deck name, and 20 card IDs |

Fresh browser state includes 300 coins and Test Mode. Free Test Pack is visible only while Test Mode is enabled. Reset Progress restores the fresh collection, settings, and active starter deck. All storage access is guarded by browser effects and `try/catch`.

## Asset activation

Artwork uses the exact data-file `imagePath` values. Only paths registered in `public/cards/manifest.json` are requested; the fourteen unregistered cards use deterministic SVG field-study blueprints with distinct geometric motifs, verse/rarity accents, and large initials. Registered images stay hidden until decoded and failed images are removed synchronously, while the absolutely positioned blueprint remains underneath, preventing broken-image glyphs and layout shifts. See `public/audio/README.md` for the supplied app-wide PixelVault BGM URL and the 17 SFX hooks, duration/style guidance, and manifest activation. BGM is a separate persistent looping media element, starts after a user gesture, and follows shared mute/volume settings; it is not controlled by battle events. The empty initial SFX manifest prevents missing-local-file request spam while the Web Audio foley fallback remains available. Registered cues are decoded for buffer playback on subsequent plays; diagnostics report scheduling/media state, not speaker audibility.

## Verification

Required commands:

```bash
npx tsc --noEmit
npx tsx scripts/sim.ts
npm run build
npm audit
```

Pass 2 browser checks covered 390px, 1280px, and 1440px layouts on all four routes, document overflow, hand/player-HUD intersection, hydration, missing-image fallback, and absence of unregistered external artwork/SFX requests. Artwork checks confirmed all fourteen distinct blueprints alongside four registered PNGs, stable geometry while a PNG response was deliberately held pending, decoded-image reveal, inspection and small battle-card readability, and invalid-PNG recovery without a visible broken-image glyph or application errors. Interaction checks covered a legal summon, AI turn handoff, exactly one attack declaration per target click, booster click charging exactly 100 coins, five-card ownership persistence, ascending-tier reveal order, no unregistered SFX MP3 requests with the empty manifest, reset, deck ownership validation, filters, two-copy cap, save/reload, and Save & Battle. The app-BGM audit verified gesture gating, the exact PixelVault URL, looping, route continuity, mute/volume, and failure containment with a test-only mocked media response; the sandbox could not retrieve the hosted MP3, so live speaker audibility remains a browser check.
