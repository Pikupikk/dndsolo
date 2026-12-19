import type { GameState, HeroClass, HeroResources } from "./types";

/** Usulan awal (belum final): Mage mendapat 1 + level jatah spell per istirahat. */
export function maxSpellSlots(heroClass: HeroClass, level: number): number {
  return heroClass === "mage" ? 1 + Math.max(1, level) : 0;
}

export function initialResources(
  heroClass: HeroClass,
  level = 1,
): HeroResources {
  return {
    spellSlots: maxSpellSlots(heroClass, level),
    secondWindAvailable: true,
  };
}

/** Sumber daya saat ini; save lama tanpa field ini dianggap penuh. */
export function getResources(state: GameState): HeroResources {
  const max = maxSpellSlots(state.hero.heroClass, state.hero.level);
  const saved = state.hero.resources;
  return {
    spellSlots: Math.max(0, Math.min(max, saved?.spellSlots ?? max)),
    secondWindAvailable: saved?.secondWindAvailable ?? true,
  };
}

function withResources(state: GameState, resources: HeroResources): GameState {
  return { ...state, hero: { ...state.hero, resources } };
}

/** Memakai 1 jatah spell. Mengembalikan null bila habis. */
export function spendSpellSlot(state: GameState): GameState | null {
  const resources = getResources(state);
  if (resources.spellSlots <= 0) return null;
  return withResources(state, {
    ...resources,
    spellSlots: resources.spellSlots - 1,
  });
}

/** Istirahat panjang (tidur): jatah spell dan Second Wind pulih penuh. */
export function restoreRest(state: GameState): GameState {
  return withResources(
    state,
    initialResources(state.hero.heroClass, state.hero.level),
  );
}

/** Kalimat singkat tentang apa yang pulih setelah tidur ("" bila tidak ada). */
export function describeRestRecovery(
  before: GameState,
  after: GameState,
): string {
  const a = getResources(before);
  const b = getResources(after);
  const parts: string[] = [];
  if (b.spellSlots > a.spellSlots) parts.push("jatah spell");
  if (b.secondWindAvailable && !a.secondWindAvailable) parts.push("Second Wind");
  return parts.length ? `${parts.join(" dan ")} pulih kembali.` : "";
}

/**
 * Fighter: Second Wind, sekali per istirahat. Memulihkan d10 + level HP.
 * Pemanggil yang mencatat event dan (di combat) menghabiskan giliran.
 */
export function performSecondWind(
  state: GameState,
  naturalRoll: number,
): { state: GameState; message: string; success: boolean } {
  const fail = (message: string) => ({ state, message, success: false });

  if (state.hero.heroClass !== "fighter") {
    return fail("Hanya Fighter yang dapat menggunakan Second Wind.");
  }
  if ((state.status ?? "alive") !== "alive" || state.hero.hp <= 0) {
    return fail("Kondisimu tidak memungkinkan untuk memakai Second Wind.");
  }

  const resources = getResources(state);
  if (!resources.secondWindAvailable) {
    return fail("Second Wind sudah dipakai. Tidurlah untuk memulihkannya.");
  }
  if (state.hero.hp >= state.hero.maxHp) {
    return fail("HP-mu sudah penuh.");
  }
  if (!Number.isInteger(naturalRoll) || naturalRoll < 1 || naturalRoll > 10) {
    return fail("Hasil D10 tidak valid.");
  }

  const heal = naturalRoll + state.hero.level;
  const hp = Math.min(state.hero.maxHp, state.hero.hp + heal);
  const next = withResources(
    { ...state, hero: { ...state.hero, hp } },
    { ...resources, secondWindAvailable: false },
  );

  return {
    state: next,
    message: `Second Wind: D10 ${naturalRoll} + level ${state.hero.level}. Kau menarik napas dalam dan HP pulih ${hp - state.hero.hp}.`,
    success: true,
  };
}
