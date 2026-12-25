/**
 * Seeded deterministic PRNG (Mulberry32).
 * Zero unseeded randomness inside reducer.ts / economy.ts — all randomness
 * flows through this module so matches are fully reproducible from a seed.
 */

/** Advance a Mulberry32 state by one step. Pure: returns value + new state. */
export function rngNext(state: number): { value: number; state: number } {
  let s = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return { value, state: s >>> 0 };
}

/** Deterministic integer in [min, max] inclusive. Pure. */
export function rngNextInt(
  state: number,
  min: number,
  max: number,
): { value: number; state: number } {
  const r = rngNext(state);
  const span = max - min + 1;
  return { value: min + Math.floor(r.value * span), state: r.state };
}

/** Deterministic Fisher-Yates shuffle. Pure: returns new array + new state. */
export function rngShuffle<T>(
  input: readonly T[],
  state: number,
): { shuffled: T[]; state: number } {
  const arr = [...input];
  let s = state >>> 0;
  for (let i = arr.length - 1; i > 0; i--) {
    const r = rngNext(s);
    s = r.state;
    const j = Math.floor(r.value * (i + 1));
    const tmp = arr[i] as T;
    arr[i] = arr[j] as T;
    arr[j] = tmp;
  }
  return { shuffled: arr, state: s };
}

/** Deterministic index pick in [0, length). Pure. */
export function rngPickIndex(
  state: number,
  length: number,
): { index: number; state: number } {
  const r = rngNext(state);
  return { index: Math.floor(r.value * length), state: r.state };
}

/** Closure-based Mulberry32 generator (convenience for economy / scripts). */
export function mulberry32(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    const r = rngNext(s);
    s = r.state;
    return r.value;
  };
}

/** Stateful RNG wrapper for non-reducer call sites (economy, sim). */
export class Rng {
  private state: number;

  constructor(seed: number) {
    this.state = seed >>> 0;
  }

  next(): number {
    const r = rngNext(this.state);
    this.state = r.state;
    return r.value;
  }

  nextInt(min: number, max: number): number {
    const r = rngNextInt(this.state, min, max);
    this.state = r.state;
    return r.value;
  }

  pick<T>(arr: readonly T[]): T {
    const idx = this.nextInt(0, arr.length - 1);
    return arr[idx] as T;
  }

  shuffle<T>(arr: readonly T[]): T[] {
    const r = rngShuffle(arr, this.state);
    this.state = r.state;
    return r.shuffled;
  }

  getState(): number {
    return this.state >>> 0;
  }

  setState(s: number): void {
    this.state = s >>> 0;
  }
}
