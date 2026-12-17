export type Sides = 4 | 6 | 8 | 10 | 12 | 20 | 100;

/** Menghasilkan angka 0 <= n < 1. Bisa diganti saat testing. */
export type Rng = () => number;

export function roll(sides: Sides, rng: Rng = Math.random): number {
  return Math.floor(rng() * sides) + 1;
}

export function modifier(score: number): number {
  return Math.floor((score - 10) / 2);
}

/** 4d6, buang angka terendah. */
export function rollStat(rng: Rng = Math.random): number {
  const rolls = [0, 1, 2, 3].map(() => roll(6, rng)).sort((a, b) => a - b);
  return rolls[1] + rolls[2] + rolls[3];
}
