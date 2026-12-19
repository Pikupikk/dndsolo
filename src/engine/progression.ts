import { maxSpellSlots, getResources } from "./class-abilities";
import { modifier } from "./dice";
import { appendGameEvent } from "./event-log";
import type { GameState, HeroClass } from "./types";

export const MAX_LEVEL = 5;

/** Total XP untuk mencapai level 1..5 (GDD bagian 3). */
export const XP_TABLE: readonly number[] = [0, 300, 900, 2700, 6500];

/** Usulan awal: rata-rata dadu hit die per class (d10, d8, d6), sebelum modifier CON. */
export const HP_PER_LEVEL: Record<HeroClass, number> = {
  fighter: 6,
  rogue: 5,
  mage: 4,
};

export function levelForXp(xp: number): number {
  let level = 1;
  for (let i = 0; i < XP_TABLE.length; i++) {
    if (xp >= XP_TABLE[i]) level = i + 1;
  }
  return Math.min(level, MAX_LEVEL);
}

/** Posisi XP di level sekarang. `next` null bila sudah level maksimum. */
export function xpProgress(state: GameState): {
  xp: number;
  floor: number;
  next: number | null;
} {
  const { level, xp } = state.hero;
  return {
    xp,
    floor: XP_TABLE[Math.min(level, MAX_LEVEL) - 1] ?? 0,
    next: level >= MAX_LEVEL ? null : XP_TABLE[level],
  };
}

/**
 * Menaikkan level selama XP cukup (bisa lebih dari satu level sekaligus).
 * Tiap level: HP maksimal naik (dan HP saat ini ikut naik), Mage mendapat
 * tambahan jatah spell. Proficiency mengikuti level lewat proficiencyBonus().
 */
export function applyLevelUps(state: GameState): {
  state: GameState;
  messages: string[];
} {
  let current = state;
  const messages: string[] = [];

  while (
    current.hero.level < MAX_LEVEL &&
    current.hero.xp >= XP_TABLE[current.hero.level]
  ) {
    const { heroClass, stats } = current.hero;
    const level = current.hero.level + 1;
    const hpGain = Math.max(1, HP_PER_LEVEL[heroClass] + modifier(stats.con));
    const slotGain =
      maxSpellSlots(heroClass, level) - maxSpellSlots(heroClass, level - 1);
    const resources = getResources(current);

    current = {
      ...current,
      hero: {
        ...current.hero,
        level,
        maxHp: current.hero.maxHp + hpGain,
        hp: current.hero.hp > 0 ? current.hero.hp + hpGain : current.hero.hp,
        resources: {
          ...resources,
          spellSlots: resources.spellSlots + slotGain,
        },
      },
    };

    const message =
      `Naik ke level ${level}! HP maksimal +${hpGain}.` +
      (slotGain > 0 ? ` Jatah spell +${slotGain}.` : "") +
      (level === MAX_LEVEL ? " Proficiency bonus naik menjadi +3." : "");

    current = appendGameEvent(current, "level-up", message);
    messages.push(message);
  }

  return { state: current, messages };
}
