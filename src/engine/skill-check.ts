import { performAbilityCheck } from "./dice-check";
import type { Rng } from "./dice";
import type { GameState, HeroClass, Stat } from "./types";

export type Skill = "athletics" | "stealth" | "lockpicking" | "arcana";

interface SkillDefinition {
  name: string;
  stat: Stat;
  proficientClasses: HeroClass[];
}

export const SKILLS: Record<Skill, SkillDefinition> = {
  athletics: {
    name: "Athletics",
    stat: "str",
    proficientClasses: ["fighter"],
  },
  stealth: {
    name: "Stealth",
    stat: "dex",
    proficientClasses: ["rogue"],
  },
  lockpicking: {
    name: "Lockpicking",
    stat: "dex",
    proficientClasses: ["rogue"],
  },
  arcana: {
    name: "Arcana",
    stat: "int",
    proficientClasses: ["mage"],
  },
};

/** Memeriksa apakah class karakter memiliki proficiency pada skill. */
export function hasSkillProficiency(
  heroClass: HeroClass,
  skill: Skill,
): boolean {
  return SKILLS[skill].proficientClasses.includes(heroClass);
}

/** Menjalankan skill check berdasarkan class karakter. */
export function performSkillCheck(
  state: GameState,
  skill: Skill,
  dc: number,
  rng: Rng = Math.random,
): ReturnType<typeof performAbilityCheck> {
  const definition = SKILLS[skill];

  if (!definition) {
    throw new Error("Skill tidak dikenal.");
  }

  const proficient = hasSkillProficiency(state.hero.heroClass, skill);

  return performAbilityCheck(
    state,
    {
      stat: definition.stat,
      dc,
      proficient,
      description: `Skill Check: ${definition.name}`,
    },
    rng,
  );
}
