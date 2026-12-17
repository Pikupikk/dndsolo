import { modifier, roll, type Rng } from "./dice";
import { appendGameEvent } from "./event-log";
import type {
  DiceCheckDetails,
  DiceCheckOutcome,
  GameState,
  Stat,
} from "./types";

export interface DiceCheckResult extends DiceCheckDetails {
  description: string;
}

export interface DiceCheckOptions {
  stat: Stat;
  dc: number;
  proficient?: boolean;
  description?: string;
}

/** Proficiency bonus untuk level karakter 1-5. */
export function proficiencyBonus(level: number): number {
  if (level >= 5) return 3;
  if (level >= 1) return 2;
  return 0;
}

/** Menentukan hasil dari lemparan D20. */
export function resolveDiceCheck(
  naturalRoll: number,
  statModifier: number,
  proficiency: number,
  dc: number,
): DiceCheckOutcome {
  if (naturalRoll === 20) return "critical-success";
  if (naturalRoll === 1) return "critical-failure";

  const total = naturalRoll + statModifier + proficiency;

  return total >= dc ? "success" : "failure";
}

/** Menjalankan ability check dan mencatat hasilnya ke Event Log. */
export function performAbilityCheck(
  state: GameState,
  options: DiceCheckOptions,
  rng: Rng = Math.random,
): {
  state: GameState;
  result: DiceCheckResult;
} {
  if (!Number.isInteger(options.dc) || options.dc < 1) {
    throw new Error("DC harus berupa bilangan bulat minimal 1.");
  }

  const naturalRoll = roll(20, rng);
  const statModifier = modifier(state.hero.stats[options.stat]);

  const proficiency = options.proficient
    ? proficiencyBonus(state.hero.level)
    : 0;

  const total = naturalRoll + statModifier + proficiency;

  const outcome = resolveDiceCheck(
    naturalRoll,
    statModifier,
    proficiency,
    options.dc,
  );

  const result: DiceCheckResult = {
    stat: options.stat,
    naturalRoll,
    modifier: statModifier,
    proficiencyBonus: proficiency,
    total,
    dc: options.dc,
    outcome,
    description: options.description ?? "Ability Check",
  };

  const outcomeText: Record<DiceCheckOutcome, string> = {
    success: "Berhasil",
    failure: "Gagal",
    "critical-success": "Critical Success!",
    "critical-failure": "Critical Failure!",
  };

  const message =
    `${result.description}: D20 (${naturalRoll})` +
    ` + Modifier (${statModifier})` +
    ` + Proficiency (${proficiency})` +
    ` = ${total} vs DC ${options.dc}. ` +
    outcomeText[outcome];

  const details: DiceCheckDetails = {
    stat: result.stat,
    naturalRoll: result.naturalRoll,
    modifier: result.modifier,
    proficiencyBonus: result.proficiencyBonus,
    total: result.total,
    dc: result.dc,
    outcome: result.outcome,
  };

  const nextState = appendGameEvent(state, "dice-check", message, details);

  return {
    state: nextState,
    result,
  };
}
