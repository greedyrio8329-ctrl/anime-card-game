# Inkbound audio

## App-wide BGM

The shared audio manager streams the supplied PixelVault track from:

`https://img.pixelvault.dev/proj_rkh5xetccmf8/aud_oytvze23oqsn.mp3`

This is app BGM, not a battle-only cue. One hidden looping media element persists across routes and starts after the first user gesture. Shared mute/audio-volume settings apply to it; BGM is deliberately separate from the SFX manifest below. The exact hosted MP3 is streamed, not replaced with a generated or alternate track.

## SFX drop folder

Real recordings are opt-in through `manifest.json`. Until a hook is registered and decoded, the adapter immediately schedules layered Web Audio foley using filtered noise and sine low-frequency impacts. It never uses square-wave/triangle chiptune substitutes, and missing unregistered files are never requested. A registered cue uses buffer playback once its local file has decoded; the first cue may already have used fallback while loading.

## Exact hooks

| Hook / filename | Recommended duration | Style |
| --- | ---: | --- |
| `hover.mp3` | 0.03–0.08 s | Very soft pointer/paper tick |
| `draw.mp3` | 0.12–0.3 s | Single card leaving a deck |
| `pack_rip.mp3` | 0.35–0.7 s | Dry paper perforation tear with a short wrapper peel |
| `card_slide.mp3` | 0.15–0.35 s | Soft cardstock slide across a matte playmat |
| `card_slam_light.mp3` | 0.15–0.3 s | Light Tier 1–2 card tap and paper settle |
| `card_slam_heavy.mp3` | 0.35–0.7 s | Weighty Tier 3–4 card slam with a low paper thump |
| `impact_hit.mp3` | 0.15–0.45 s | Crisp manga impact, cloth hit, and short tail |
| `impact_heavy.mp3` | 0.25–0.7 s | Weighty hit with a short low-frequency tail |
| `guard_block.mp3` | 0.2–0.45 s | Dull steel/wood block, not a magical chime |
| `shield_break.mp3` | 0.3–0.65 s | Thin barrier crack and glass-like paper shatter |
| `ability_cutin.mp3` | 0.45–0.8 s | Fast ink sweep with a restrained anime cut-in accent |
| `turn_start.mp3` | 0.25–0.6 s | Restrained turn marker with a soft tonal lift |
| `reveal_rare.mp3` | 0.4–0.8 s | Brushed silver foil sweep and subtle chime |
| `reveal_legendary.mp3` | 0.7–1.2 s | Heavy gold foil slam with a short metallic tail |
| `reveal_god.mp3` | 1.0–1.8 s | Deep impact, etched foil shimmer, and sparse ember-like texture |
| `victory.mp3` | 1.0–2.0 s | Restrained triumphant taiko/strings sting |
| `defeat.mp3` | 0.8–2.0 s | Low, restrained descending impact |

Use royalty-free or properly licensed recordings. Keep files small, normalized, and free of long silence. `.ogg` variants can be used by changing the corresponding `url` in `manifest.json`.

## Enable a file

1. Drop the real file into this folder using the exact filename above.
2. Open `manifest.json` and add its hook name to the `available` array, for example:

```json
{
  "available": ["pack_rip", "card_slide"],
  "files": {
    "pack_rip": { "url": "/audio/pack_rip.mp3" },
    "card_slide": { "url": "/audio/card_slide.mp3" }
  }
}
```

The `files` map may retain all 17 hooks; only names in `available` are fetched. This prevents a fresh checkout from generating missing-audio 404s. Audio starts after a browser user gesture, as required by Web Audio autoplay policies. Fallback scheduling and registered-buffer diagnostics verify adapter behavior, not audible output on a particular device.
