import enemyData from "@/content/enemies.json";
import { modifier, roll, type Rng } from "./dice";
import { addItem, getItemDefinition, removeItem } from "./inventory";
import { appendGameEvent } from "./event-log";
import { getDurability, getHeroArmorClass, getWeaponStats } from "./equipment-stats";
import { getResources, performSecondWind, spendSpellSlot } from "./class-abilities";
import { applyLevelUps } from "./progression";
import type { CombatEnemyState, CombatState, GameState, HeroClass, Stat } from "./types";

type EnemyDefinition = Omit<CombatEnemyState, "hp" | "maxHp"> & {
  hp: number;
  description: string;
};
const ENEMIES = Object.fromEntries(
  (enemyData as EnemyDefinition[]).map((enemy) => [enemy.id, enemy]),
) as Record<string, EnemyDefinition>;

export type CombatPlayerAction =
  | { type: "attack"; attackRoll: number; damageRolls: number[] }
  | { type: "defend" }
  | { type: "skill"; skill: "athletics" | "stealth" | "arcana"; checkRoll: number; damageRoll?: number; damageRolls?: number[] }
  | { type: "item"; itemId: string }
  | { type: "second-wind"; roll: number }
  | { type: "flee"; checkRoll: number };

export interface CombatResult {
  state: GameState;
  message: string;
  ended: boolean;
}

const clampRoll = (value: number, sides: number) =>
  Number.isInteger(value) && value >= 1 && value <= sides ? value : 1;

function proficiency(level: number) {
  return level >= 5 ? 3 : 2;
}

const COMBAT_MINUTES = 10;
const COMBAT_THIRST = 3;
const COMBAT_HUNGER = 1;

/** Biaya waktu dan survival satu pertarungan (tabel Survival di GDD). */
function withCombatCost(state: GameState): GameState {
  return {
    ...state,
    time: state.time + COMBAT_MINUTES,
    survival: {
      hunger: Math.min(100, state.survival.hunger + COMBAT_HUNGER),
      thirst: Math.min(100, state.survival.thirst + COMBAT_THIRST),
    },
  };
}

function withCombatEvent(state: GameState, message: string): GameState {
  return appendGameEvent(state, "combat-action", message);
}

function finishCombat(state: GameState, message: string, won: boolean): CombatResult {
  const endedState = withCombatCost({
    ...state,
    combat: null,
    hero: won
      ? { ...state.hero, xp: state.hero.xp + (state.combat?.enemy.xp ?? 0) }
      : state.hero,
  });
  const logged = appendGameEvent(
    appendGameEvent(endedState, "combat-end", message),
    won ? "combat-action" : "combat-end",
    won ? `Mendapat ${state.combat?.enemy.xp ?? 0} XP dari pertarungan.` : message,
  );
  const leveled = won ? applyLevelUps(logged) : { state: logged, messages: [] };
  return {
    state: leveled.state,
    message: [message, ...leveled.messages].join(" "),
    ended: true,
  };
}

function rewardEnemy(state: GameState, rng: Rng): CombatResult {
  const enemy = state.combat!.enemy;
  const gold = enemy.goldMin + Math.floor(rng() * (enemy.goldMax - enemy.goldMin + 1));
  let inventory = state.inventory;
  const drops: string[] = [];
  for (const loot of enemy.loot) {
    if (rng() < loot.chance && getItemDefinition(loot.itemId)) {
      inventory = addItem(inventory, loot.itemId, loot.quantity);
      drops.push(`${getItemDefinition(loot.itemId)?.name ?? loot.itemId} x${loot.quantity}`);
    }
  }
  const withLoot = { ...state, gold: state.gold + gold, inventory };
  const details = [
    `Pertarungan dimenangkan. Mendapat ${enemy.xp} XP.`,
    gold > 0 ? `Mendapat ${gold} gold.` : "",
    drops.length ? `Loot: ${drops.join(", ")}.` : "Tidak ada loot tambahan.",
  ].filter(Boolean).join(" ");
  const result = finishCombat(withLoot, details, true);
  return result;
}

function enemyTurn(state: GameState, rng: Rng): CombatResult {
  const combat = state.combat;
  if (!combat) return { state, message: "Tidak ada pertarungan aktif.", ended: true };

  if (combat.enemyStunned) {
    const next = {
      ...state,
      combat: { ...combat, enemyStunned: false, playerDefending: false, round: combat.round + 1, turn: "player" as const },
    };
    return { state: withCombatEvent(next, `${combat.enemy.name} kehilangan gilirannya.`), message: `${combat.enemy.name} kehilangan gilirannya.`, ended: false };
  }

  const natural = roll(20, rng);
  const total = natural + combat.enemy.attackBonus;
  const heroAC = getHeroArmorClass(state, combat.playerDefending);
  const hit = natural === 20 || (natural !== 1 && total >= heroAC);
  const damage = hit
    ? (natural === 20 ? 2 : 1) * roll(combat.enemy.damageDie, rng) + combat.enemy.damageBonus
    : 0;
  const finalDamage = Math.max(0, damage);
  const hp = Math.max(0, state.hero.hp - finalDamage);
  const nextCombat = {
    ...combat,
    playerDefending: false,
    round: combat.round + 1,
    turn: "player" as const,
  };
  let next: GameState = {
    ...state,
    hero: { ...state.hero, hp },
    combat: nextCombat,
  };
  const message = hit
    ? `${combat.enemy.name} menyerang (D20 ${natural}, total ${total}) dan memberikan ${finalDamage} damage.`
    : `${combat.enemy.name} menyerang (D20 ${natural}, total ${total}), tetapi meleset.`;
  next = withCombatEvent(next, message);

  if (hp <= 0) {
    next = {
      ...next,
      status: "dying",
      combat: null,
      deathSaving: { successes: 0, failures: 0, stableUntil: null },
    };
    return {
      state: appendGameEvent(next, "death", "Karaktermu tumbang dalam pertarungan dan memasuki kondisi sekarat."),
      message: `${message} Karaktermu tumbang dan memasuki kondisi sekarat.`,
      ended: true,
    };
  }
  return { state: next, message, ended: false };
}

export function startCombat(
  state: GameState,
  enemyId: string,
  rng: Rng = Math.random,
): CombatResult {
  if ((state.status ?? "alive") !== "alive" || state.hero.hp <= 0) {
    return { state, message: "Karakter tidak dalam kondisi untuk bertarung.", ended: true };
  }
  if (state.combat) return { state, message: "Pertarungan sedang berlangsung.", ended: false };
  const definition = ENEMIES[enemyId];
  if (!definition) return { state, message: "Musuh tidak ditemukan.", ended: true };

  const enemy: CombatEnemyState = {
    id: definition.id,
    name: definition.name,
    hp: definition.hp,
    maxHp: definition.hp,
    armorClass: definition.armorClass,
    attackBonus: definition.attackBonus,
    damageDie: definition.damageDie,
    damageBonus: definition.damageBonus,
    xp: definition.xp,
    goldMin: definition.goldMin,
    goldMax: definition.goldMax,
    loot: definition.loot,
    initiativeBonus: definition.initiativeBonus ?? 0,
  };
  // Musuh dilempar server; pemain menekan d20 sendiri (rollInitiative).
  const enemyInitiative = roll(20, rng) + (enemy.initiativeBonus ?? 0);
  const next: GameState = {
    ...state,
    combat: {
      enemy,
      round: 1,
      turn: "initiative",
      enemyInitiative,
      playerDefending: false,
      enemyStunned: false,
      status: "active",
    },
  };
  const message = `${enemy.name} menghadangmu. Pertarungan dimulai! Lempar d20 untuk inisiatif.`;
  return {
    state: appendGameEvent(next, "combat-start", message),
    message,
    ended: false,
  };
}

/**
 * Inisiatif: d20 pemain + modifier DEX melawan lemparan musuh.
 * Seri dimenangkan pemain. Bila musuh lebih cepat, musuh langsung menyerang
 * sekali sebelum pemain mendapat giliran.
 */
export function rollInitiative(
  state: GameState,
  naturalRoll: number,
  rng: Rng = Math.random,
): CombatResult {
  const combat = state.combat;
  if (!combat || combat.status !== "active") {
    return { state, message: "Tidak ada pertarungan aktif.", ended: true };
  }
  if (combat.turn !== "initiative") {
    return { state, message: "Inisiatif sudah ditentukan.", ended: false };
  }

  const natural = clampRoll(naturalRoll, 20);
  const dexMod = modifier(state.hero.stats.dex);
  const playerTotal = natural + dexMod;
  const enemyTotal = combat.enemyInitiative ?? 0;
  const playerFirst = playerTotal >= enemyTotal;
  const signed = dexMod >= 0 ? `+${dexMod}` : `${dexMod}`;

  const message =
    `Inisiatif: D20 ${natural} ${signed} = ${playerTotal}, ${combat.enemy.name} ${enemyTotal}. ` +
    (playerFirst
      ? "Kau bergerak lebih dulu."
      : `${combat.enemy.name} bergerak lebih dulu.`);

  const decided = withCombatEvent(
    {
      ...state,
      combat: { ...combat, turn: playerFirst ? "player" : "enemy" },
    },
    message,
  );

  if (playerFirst) return { state: decided, message, ended: false };

  const enemyResult = enemyTurn(decided, rng);
  // Serangan pembuka musuh tidak dihitung sebagai satu ronde penuh.
  const settled =
    enemyResult.state.combat
      ? {
          ...enemyResult.state,
          combat: { ...enemyResult.state.combat, round: combat.round },
        }
      : enemyResult.state;
  return {
    state: settled,
    message: `${message} ${enemyResult.message}`,
    ended: enemyResult.ended,
  };
}

export function performCombatAction(
  state: GameState,
  action: CombatPlayerAction,
  rng: Rng = Math.random,
): CombatResult {
  const combat = state.combat;
  if (!combat || combat.status !== "active") {
    return { state, message: "Tidak ada pertarungan aktif.", ended: true };
  }
  if (combat.turn === "initiative") {
    return { state, message: "Lempar inisiatif terlebih dahulu.", ended: false };
  }
  if (combat.turn !== "player") {
    return { state, message: "Belum giliranmu.", ended: false };
  }
  if ((state.status ?? "alive") !== "alive" || state.hero.hp <= 0) {
    return { state, message: "Karakter tidak dapat bertindak.", ended: true };
  }

  let next = state;
  let message = "";

  if (action.type === "defend") {
    next = { ...state, combat: { ...combat, playerDefending: true, turn: "enemy" } };
    message = "Kau mengambil posisi bertahan. AC meningkat 2 sampai serangan musuh berikutnya.";
  } else if (action.type === "attack") {
    const weapon = getWeaponStats(state);
    const stat = weapon.attackStat;
    const natural = clampRoll(action.attackRoll, 20);
    const attackBonus = modifier(state.hero.stats[stat]) + proficiency(state.hero.level) + weapon.bonus;
    const total = natural + attackBonus;
    const critical = natural === 20;
    const hit = critical || (natural !== 1 && total >= combat.enemy.armorClass);
    const durability = { ...(state.itemDurability ?? {}) };
    let breakNote = "";
    if (weapon.id && !weapon.broken) {
      durability[weapon.id] = Math.max(0, getDurability(state, weapon.id) - (natural === 1 ? 2 : 1));
      if (durability[weapon.id] === 0) {
        breakNote = " Senjatamu rusak dan tak bisa dipakai sampai diperbaiki.";
      }
    }
    const brokenPrefix = weapon.broken
      ? "Senjatamu rusak, kau bertarung dengan tangan kosong. "
      : "";

    if (!hit) {
      message = natural === 1
        ? `Serangan gagal kritis (D20 ${natural}).${weapon.id && !weapon.broken ? " Senjatamu kehilangan 2 durability." : ""}`
        : `Serangan meleset (D20 ${natural}, total ${total}) melawan AC ${combat.enemy.armorClass}.`;
      next = { ...state, itemDurability: durability, combat: { ...combat, turn: "enemy" } };
    } else {
      const die = weapon.damageDie;
      const rolledDamage = action.damageRolls.length
        ? action.damageRolls.reduce((sum, value) => sum + clampRoll(value, die), 0)
        : 1;
      const damage = Math.max(1, rolledDamage + modifier(state.hero.stats[stat]) + weapon.bonus);
      const enemyHp = Math.max(0, combat.enemy.hp - damage);
      message = `${critical ? "Critical hit" : "Serangan mengenai"} (D20 ${natural}, total ${total}). ${combat.enemy.name} menerima ${damage} damage.`;
      next = {
        ...state,
        itemDurability: durability,
        combat: { ...combat, enemy: { ...combat.enemy, hp: enemyHp }, turn: enemyHp <= 0 ? "player" : "enemy" },
      };
      if (enemyHp <= 0) {
        const won = rewardEnemy(next, rng);
        return { ...won, message: won.message + breakNote };
      }
    }
    message = brokenPrefix + message + breakNote;
  } else if (action.type === "skill") {
    // Arcana adalah sihir: memakai 1 jatah spell setiap dicoba.
    let working = state;
    if (action.skill === "arcana") {
      const spent = spendSpellSlot(state);
      if (!spent) {
        return { state, message: "Jatah spell habis. Tidurlah untuk memulihkannya.", ended: false };
      }
      working = spent;
    }
    const skillStat: Record<typeof action.skill, Stat> = { athletics: "str", stealth: "dex", arcana: "int" };
    const stat = skillStat[action.skill];
    const natural = clampRoll(action.checkRoll, 20);
    const proficient = (action.skill === "athletics" && state.hero.heroClass === "fighter")
      || (action.skill === "stealth" && state.hero.heroClass === "rogue")
      || (action.skill === "arcana" && state.hero.heroClass === "mage");
    const total = natural + modifier(state.hero.stats[stat]) + (proficient ? proficiency(state.hero.level) : 0);
    const dc = 10 + Math.floor(combat.enemy.armorClass / 4);
    if (action.skill === "arcana" && total >= dc) {
      const rolledDamage = action.damageRolls?.length
        ? action.damageRolls.reduce((sum, value) => sum + clampRoll(value, 6), 0)
        : clampRoll(action.damageRoll ?? 1, 6);
      const spellDamage = rolledDamage + modifier(state.hero.stats.int);
      const enemyHp = Math.max(0, combat.enemy.hp - Math.max(1, spellDamage));
      message = `Arcana berhasil (total ${total} vs DC ${dc}). Serangan sihir memberikan ${Math.max(1, spellDamage)} damage.`;
      next = { ...working, combat: { ...combat, enemy: { ...combat.enemy, hp: enemyHp }, turn: enemyHp <= 0 ? "player" : "enemy" } };
      if (enemyHp <= 0) return rewardEnemy(next, rng);
    } else if (total >= dc) {
      message = `${action.skill} berhasil (total ${total} vs DC ${dc}). ${combat.enemy.name} kehilangan giliran berikutnya.`;
      next = { ...working, combat: { ...combat, enemyStunned: true, turn: "enemy" } };
    } else {
      message = `${action.skill} gagal (total ${total} vs DC ${dc}).`;
      next = { ...working, combat: { ...combat, turn: "enemy" } };
    }
    if (action.skill === "arcana") {
      message += ` Jatah spell tersisa: ${getResources(working).spellSlots}.`;
    }
  } else if (action.type === "item") {
    const definition = getItemDefinition(action.itemId);
    const item = state.inventory.find((entry) => entry.id === action.itemId && entry.qty > 0);
    const amount = (definition as (typeof definition & { use?: { kind?: string; amount?: number } }))?.use?.amount;
    const kind = (definition as (typeof definition & { use?: { kind?: string } }))?.use?.kind;
    if (!item || kind !== "restore_hp" || !amount || state.hero.hp >= state.hero.maxHp) {
      return { state, message: "Item tidak tersedia atau tidak dapat digunakan dalam kondisi ini.", ended: false };
    }
    const inventory = removeItem(state.inventory, action.itemId, 1);
    if (!inventory) return { state, message: "Item gagal digunakan.", ended: false };
    const healed = Math.min(state.hero.maxHp, state.hero.hp + amount);
    next = { ...state, inventory, hero: { ...state.hero, hp: healed }, combat: { ...combat, turn: "enemy" } };
    message = `${definition?.name ?? action.itemId} digunakan. HP pulih ${healed - state.hero.hp}.`;
  } else if (action.type === "second-wind") {
    const wind = performSecondWind(state, action.roll);
    if (!wind.success) return { state, message: wind.message, ended: false };
    next = { ...wind.state, combat: { ...combat, turn: "enemy" } };
    message = wind.message;
  } else {
    const natural = clampRoll(action.checkRoll, 20);
    const total = natural + modifier(state.hero.stats.dex) + (state.hero.heroClass === "rogue" ? proficiency(state.hero.level) : 0);
    const dc = 12 + combat.enemy.attackBonus;
    if (total >= dc) {
      const nextState = withCombatCost({ ...state, combat: null });
      return { state: appendGameEvent(nextState, "combat-end", `Kau berhasil melarikan diri dari ${combat.enemy.name}.`), message: `Kau berhasil melarikan diri dari ${combat.enemy.name}.`, ended: true };
    }
    message = `Gagal melarikan diri (total ${total} vs DC ${dc}).`;
    next = { ...state, combat: { ...combat, turn: "enemy" } };
  }

  next = withCombatEvent(next, message);
  if (!next.combat) return { state: next, message, ended: true };
  const enemyResult = enemyTurn(next, rng);
  return {
    state: enemyResult.state,
    message: `${message} ${enemyResult.message}`,
    ended: enemyResult.ended,
  };
}

export function listEnemies() {
  return (enemyData as EnemyDefinition[]).map(({ id, name, description, hp, armorClass, xp }) => ({
    id, name, description, hp, armorClass, xp,
  }));
}
