/**
 * App-wide hosted BGM uses one persistent looping media element. SFX use real
 * registered recordings first, with immediate layered Web Audio foley fallback.
 * Foley uses filtered noise and sine low-frequency impact layers only — never
 * square/triangle chiptune oscillators. All browser APIs are feature-detected.
 */

export const APP_BGM_URL = "https://img.pixelvault.dev/proj_rkh5xetccmf8/aud_oytvze23oqsn.mp3";
const APP_BGM_VOLUME_SCALE = 0.38;

export const SOUND_FILES = {
  hover: "/audio/hover.mp3",
  draw: "/audio/draw.mp3",
  pack_rip: "/audio/pack_rip.mp3",
  card_slide: "/audio/card_slide.mp3",
  card_slam_light: "/audio/card_slam_light.mp3",
  card_slam_heavy: "/audio/card_slam_heavy.mp3",
  impact_hit: "/audio/impact_hit.mp3",
  impact_heavy: "/audio/impact_heavy.mp3",
  guard_block: "/audio/guard_block.mp3",
  shield_break: "/audio/shield_break.mp3",
  ability_cutin: "/audio/ability_cutin.mp3",
  turn_start: "/audio/turn_start.mp3",
  reveal_rare: "/audio/reveal_rare.mp3",
  reveal_legendary: "/audio/reveal_legendary.mp3",
  reveal_god: "/audio/reveal_god.mp3",
  victory: "/audio/victory.mp3",
  defeat: "/audio/defeat.mp3",
} as const;

export type SoundName = keyof typeof SOUND_FILES;
export const AUDIO_HOOKS = Object.keys(SOUND_FILES) as SoundName[];

interface ManifestEntry {
  url?: string;
}

export interface AudioDiagnostics {
  state: AudioContextState | "unavailable";
  masterGain: number;
  lastScheduledGain: number;
  lastSound: SoundName | null;
  fallback: boolean;
  registeredMp3: boolean;
  playCount: number;
  bgmState: "idle" | "loading" | "playing" | "paused" | "unavailable";
  bgmVolume: number;
  bgmUrl: string;
  bgmError: string | null;
}

type AudioContextConstructor = new () => AudioContext;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseManifest(value: unknown): {
  available: SoundName[];
  entries: Partial<Record<SoundName, ManifestEntry>>;
} {
  const available: SoundName[] = [];
  const entries: Partial<Record<SoundName, ManifestEntry>> = {};
  if (!isRecord(value)) return { available, entries };
  if (Array.isArray(value.available)) {
    for (const name of value.available) {
      if (typeof name === "string" && name in SOUND_FILES) available.push(name as SoundName);
    }
  }
  if (isRecord(value.files)) {
    for (const name of AUDIO_HOOKS) {
      const entry = value.files[name];
      if (isRecord(entry) && typeof entry.url === "string") entries[name] = { url: entry.url };
    }
  }
  return { available, entries };
}

export class AudioManager {
  private context: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private buffers = new Map<SoundName, AudioBuffer>();
  private pending = new Map<SoundName, Promise<AudioBuffer | null>>();
  private entries: Partial<Record<SoundName, ManifestEntry>> = {};
  private available = new Set<SoundName>();
  private manifestPromise: Promise<void> | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private volume = 0.55;
  private lastScheduledGain = 0;
  private lastSound: SoundName | null = null;
  private lastFallback = false;
  private playCount = 0;
  private bgm: HTMLAudioElement | null = null;
  private bgmUnlocked = false;
  private bgmPending = false;
  private bgmUnavailable = false;
  private bgmError: string | null = null;

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyVolume();
    this.syncBgm();
  }

  setVolume(volume: number): void {
    this.volume = Math.min(1, Math.max(0, volume));
    this.applyVolume();
    this.syncBgm();
  }

  getDiagnostics(): AudioDiagnostics {
    const lastSound = this.lastSound;
    return {
      state: this.context?.state ?? "unavailable",
      masterGain: this.masterGain?.gain.value ?? 0,
      lastScheduledGain: this.lastScheduledGain,
      lastSound,
      fallback: this.lastFallback,
      registeredMp3: lastSound !== null && !this.lastFallback && this.available.has(lastSound) && this.buffers.has(lastSound),
      playCount: this.playCount,
      bgmState: this.bgmUnavailable
        ? "unavailable"
        : this.bgm === null
          ? "idle"
          : this.muted || this.volume <= 0
            ? "paused"
            : this.bgmPending
              ? "loading"
              : this.bgm.paused
                ? "paused"
                : "playing",
      bgmVolume: this.bgm?.volume ?? 0,
      bgmUrl: APP_BGM_URL,
      bgmError: this.bgmError,
    };
  }

  /** Call from a pointer/key gesture. Safe on the server and repeatable. */
  async unlock(): Promise<void> {
    if (typeof window === "undefined") return;
    // Start the app-wide loop from the same gesture that unlocks Web Audio.
    // Do not await it: SFX must still be scheduled synchronously.
    this.bgmUnlocked = true;
    this.syncBgm();
    try {
      if (this.context === null) {
        const scope = window as unknown as {
          AudioContext?: AudioContextConstructor;
          webkitAudioContext?: AudioContextConstructor;
        };
        const Constructor = scope.AudioContext ?? scope.webkitAudioContext;
        if (!Constructor) return;
        this.context = new Constructor();
        this.masterGain = this.context.createGain();
        this.masterGain.connect(this.context.destination);
        this.applyVolume();
      }
      if (this.context.state === "suspended") await this.context.resume();
      if (!this.manifestPromise) {
        void this.loadManifest().then(() => {
          // Decode registered cues for subsequent hits. The current cue never
          // waits for this work; its fallback has already been scheduled.
          for (const name of this.available) void this.load(name);
        });
      }
    } catch {
      // Audio is an enhancement; interaction must continue without it.
    }
  }

  setManifest(value: unknown): void {
    const parsed = parseManifest(value);
    this.available = new Set(parsed.available);
    this.entries = parsed.entries;
  }

  async preload(names: SoundName[] = AUDIO_HOOKS): Promise<void> {
    await this.unlock();
    await this.loadManifest();
    await Promise.all(names.filter((name) => this.available.has(name)).map((name) => this.load(name)));
  }

  /**
   * Never rejects and never awaits an asset before making sound. A decoded,
   * registered MP3 wins immediately. Otherwise filtered-noise/sine foley is
   * scheduled in this same call while any registered MP3 loads for next time.
   */
  play(name: SoundName): Promise<void> {
    if (this.muted || this.volume <= 0 || typeof window === "undefined") {
      return Promise.resolve();
    }
    // unlock() constructs/resumes the context synchronously before its first
    // await, so scheduling below still belongs to the initiating gesture.
    const unlocking = this.unlock();
    try {
      if (!this.context || !this.masterGain || this.muted) return unlocking;
      if (this.available.has(name)) {
        const buffer = this.buffers.get(name);
        if (buffer) {
          const source = this.context.createBufferSource();
          source.buffer = buffer;
          source.connect(this.masterGain);
          source.start();
          this.lastSound = name;
          this.lastFallback = false;
          this.lastScheduledGain = this.volume;
          this.playCount += 1;
          return unlocking;
        }
        void this.load(name);
      }
      this.scheduleFoley(name);
    } catch {
      // Deliberately silent: gameplay never depends on an audio asset.
    }
    return unlocking;
  }

  private getBgm(): HTMLAudioElement | null {
    if (this.bgm) return this.bgm;
    if (typeof document === "undefined") return null;
    try {
      const element = document.createElement("audio");
      // No preload or network request happens before the first gesture.
      element.preload = "none";
      element.loop = true;
      element.src = APP_BGM_URL;
      element.setAttribute("aria-hidden", "true");
      element.setAttribute("data-inkbound-bgm", "app");
      // Keep one media element alive outside route-level React trees. It has
      // no controls and is never rendered as part of the game interface.
      if (document.body) document.body.appendChild(element);
      element.addEventListener("playing", () => {
        this.bgmUnavailable = false;
        this.bgmError = null;
      });
      element.addEventListener("error", () => {
        this.failBgm(new Error("The hosted app BGM could not be loaded."));
      });
      this.bgm = element;
      return element;
    } catch {
      return null;
    }
  }

  private failBgm(error: unknown): void {
    this.bgmPending = false;
    const name = typeof error === "object" && error !== null && "name" in error
      ? String((error as { name?: unknown }).name)
      : "";
    // Autoplay rejection is retryable on the next gesture. An abort caused by
    // muting is not a missing asset and should not disable future playback.
    if (name === "NotAllowedError" || name === "AbortError") return;
    this.bgmUnavailable = true;
    this.bgmError = error instanceof Error ? error.message : "App BGM playback failed.";
    if (this.bgm) {
      this.bgm.pause();
      this.bgm.muted = true;
      this.bgm.volume = 0;
    }
  }

  private syncBgm(): void {
    if (!this.bgmUnlocked || typeof window === "undefined") return;
    const element = this.getBgm();
    if (!element) return;
    const audible = !this.muted && this.volume > 0 && !this.bgmUnavailable;
    element.muted = !audible;
    element.volume = audible ? Math.min(1, this.volume * APP_BGM_VOLUME_SCALE) : 0;
    if (!audible) {
      if (!element.paused) element.pause();
      return;
    }
    if (!element.paused || this.bgmPending) return;
    this.bgmPending = true;
    this.bgmError = null;
    try {
      const playback = element.play();
      if (!playback) {
        this.bgmPending = false;
        return;
      }
      void playback.then(() => {
        this.bgmPending = false;
        this.bgmError = null;
      }).catch((error: unknown) => this.failBgm(error));
    } catch (error) {
      this.failBgm(error);
    }
  }

  private applyVolume(): void {
    if (!this.masterGain || !this.context) return;
    const value = this.muted ? 0 : this.volume;
    try {
      this.masterGain.gain.setTargetAtTime(value, this.context.currentTime, 0.015);
    } catch {
      this.masterGain.gain.value = value;
    }
  }

  private async loadManifest(): Promise<void> {
    if (this.manifestPromise) return this.manifestPromise;
    this.manifestPromise = (async () => {
      try {
        const response = await fetch("/audio/manifest.json", { cache: "no-store" });
        if (!response.ok) return;
        this.setManifest(await response.json() as unknown);
      } catch {
        // A missing manifest means the default foley library remains active.
      }
    })();
    return this.manifestPromise;
  }

  private load(name: SoundName): Promise<AudioBuffer | null> {
    const existing = this.buffers.get(name);
    if (existing) return Promise.resolve(existing);
    const pending = this.pending.get(name);
    if (pending) return pending;
    if (!this.available.has(name) || !this.context) return Promise.resolve(null);
    const url = this.entries[name]?.url ?? SOUND_FILES[name];
    const request = (async () => {
      try {
        const response = await fetch(url, { cache: "force-cache" });
        if (!response.ok || !this.context) return null;
        const data = await response.arrayBuffer();
        const buffer = await this.context.decodeAudioData(data);
        this.buffers.set(name, buffer);
        return buffer;
      } catch {
        return null;
      } finally {
        this.pending.delete(name);
      }
    })();
    this.pending.set(name, request);
    return request;
  }

  private getNoise(): AudioBuffer | null {
    if (!this.context) return null;
    if (this.noiseBuffer) return this.noiseBuffer;
    const length = Math.floor(this.context.sampleRate * 2);
    const buffer = this.context.createBuffer(1, length, this.context.sampleRate);
    const data = buffer.getChannelData(0);
    let seed = 0x51f15e;
    for (let index = 0; index < length; index++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      data[index] = (seed / 2147483648 - 1) * 0.85;
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  private noise(
    start: number,
    duration: number,
    peak: number,
    filterType: BiquadFilterType,
    frequency: number,
    endFrequency: number,
    q = 0.8,
    delay = 0,
  ): void {
    if (!this.context || !this.masterGain) return;
    const noise = this.getNoise();
    if (!noise) return;
    const at = start + delay;
    const source = this.context.createBufferSource();
    const filter = this.context.createBiquadFilter();
    const gain = this.context.createGain();
    source.buffer = noise;
    source.loop = true;
    filter.type = filterType;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(Math.max(20, frequency), at);
    filter.frequency.exponentialRampToValueAtTime(Math.max(20, endFrequency), at + duration);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), at + Math.min(0.018, duration * 0.2));
    gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    source.start(at);
    source.stop(at + duration + 0.03);
    this.lastScheduledGain = Math.max(this.lastScheduledGain, peak);
  }

  private sine(
    start: number,
    duration: number,
    peak: number,
    frequency: number,
    endFrequency: number,
    delay = 0,
  ): void {
    if (!this.context || !this.masterGain) return;
    const at = start + delay;
    const oscillator = this.context.createOscillator();
    const gain = this.context.createGain();
    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(Math.max(20, frequency), at);
    oscillator.frequency.exponentialRampToValueAtTime(Math.max(20, endFrequency), at + duration);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), at + Math.min(0.025, duration * 0.2));
    gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    oscillator.connect(gain);
    gain.connect(this.masterGain);
    oscillator.start(at);
    oscillator.stop(at + duration + 0.03);
    this.lastScheduledGain = Math.max(this.lastScheduledGain, peak);
  }

  private scheduleFoley(name: SoundName): void {
    if (!this.context || !this.masterGain || this.muted) return;
    const now = this.context.currentTime + 0.005;
    this.lastSound = name;
    this.lastFallback = true;
    this.lastScheduledGain = 0;
    this.playCount += 1;
    switch (name) {
      case "hover":
        this.noise(now, 0.035, 0.025, "highpass", 1800, 2600, 0.7);
        break;
      case "draw":
      case "card_slide":
        this.noise(now, 0.14, 0.075, "bandpass", 850, 2600, 0.75);
        this.noise(now, 0.08, 0.025, "highpass", 2800, 4200, 0.6, 0.035);
        break;
      case "pack_rip":
        this.noise(now, 0.28, 0.12, "bandpass", 700, 3400, 0.65);
        this.noise(now, 0.12, 0.05, "highpass", 3000, 5200, 0.7, 0.12);
        break;
      case "card_slam_light":
        this.noise(now, 0.09, 0.16, "lowpass", 1400, 260, 0.8);
        this.sine(now, 0.12, 0.12, 130, 70);
        break;
      case "card_slam_heavy":
        this.noise(now, 0.2, 0.28, "lowpass", 1000, 110, 0.9);
        this.noise(now, 0.055, 0.12, "highpass", 2600, 4200, 0.7);
        this.sine(now, 0.24, 0.24, 95, 42);
        break;
      case "impact_hit":
        this.noise(now, 0.12, 0.18, "bandpass", 650, 170, 0.85);
        this.sine(now, 0.15, 0.14, 120, 55);
        break;
      case "impact_heavy":
        this.noise(now, 0.25, 0.32, "lowpass", 1500, 100, 0.9);
        this.noise(now, 0.07, 0.16, "highpass", 3000, 5200, 0.7);
        this.sine(now, 0.28, 0.26, 85, 35);
        break;
      case "guard_block":
        this.noise(now, 0.17, 0.12, "bandpass", 1500, 700, 4);
        this.sine(now, 0.22, 0.08, 240, 180);
        break;
      case "shield_break":
        this.noise(now, 0.08, 0.13, "highpass", 2600, 4800, 0.8);
        this.noise(now, 0.09, 0.11, "highpass", 3200, 5400, 0.8, 0.045);
        this.noise(now, 0.12, 0.09, "highpass", 2400, 4200, 0.8, 0.09);
        this.sine(now, 0.25, 0.1, 500, 90);
        break;
      case "ability_cutin":
      case "reveal_rare":
      case "reveal_legendary":
      case "reveal_god":
        this.noise(now, 0.42, name === "reveal_god" ? 0.2 : 0.14, "bandpass", 300, 4200, 1.2);
        this.noise(now, 0.12, 0.1, "highpass", 4200, 6500, 0.7, 0.28);
        this.sine(now, 0.38, 0.1, 75, 180);
        break;
      case "turn_start":
        this.noise(now, 0.32, 0.08, "bandpass", 500, 1800, 0.9);
        this.sine(now, 0.28, 0.07, 180, 270);
        this.sine(now, 0.24, 0.05, 270, 360, 0.12);
        break;
      case "victory":
        this.noise(now, 0.7, 0.1, "lowpass", 400, 3000, 0.7);
        this.sine(now, 0.5, 0.06, 220, 330);
        this.sine(now, 0.5, 0.055, 330, 495, 0.12);
        this.sine(now, 0.48, 0.05, 440, 660, 0.24);
        break;
      case "defeat":
        this.noise(now, 0.8, 0.12, "lowpass", 1800, 120, 0.8);
        this.sine(now, 0.75, 0.14, 140, 45);
        this.sine(now, 0.6, 0.06, 210, 70, 0.1);
        break;
    }
  }
}

export const audioManager = new AudioManager();

declare global {
  interface Window {
    __inkboundAudio?: AudioManager;
  }
}
