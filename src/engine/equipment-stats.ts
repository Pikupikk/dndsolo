import { modifier } from "./dice";
import { getItemDefinition, normalizeEquipment } from "./inventory";
import type { GameState, Stat, WeaponStats } from "./types";

export const BASE_ARMOR_CLASS = 10;
export const DEFEND_AC_BONUS = 2;

/** Durability awal setiap senjata (usulan, belum final). */
export const DEFAULT_MAX_DURABILITY = 20;

export interface HeroWeapon extends WeaponStats {
  /** null bila bertangan kosong. */
  id: string | null;
  /** Durability 0: senjata rusak dan dihitung sebagai tangan kosong. */
  broken: boolean;
}

export function getDurability(state: GameState, itemId: string): number {
  return state.itemDurability?.[itemId] ?? DEFAULT_MAX_DURABILITY;
}

/** Bertangan kosong, atau senjata tanpa data `weapon` di items.json. */
const UNARMED: WeaponStats = { damageDie: 4, bonus: 0, attackStat: "str" };

/** Satu-satunya sumber statistik senjata: content/items.json. */
export function getWeaponStats(state: GameState): HeroWeapon {
  const id = normalizeEquipment(state.hero.equipment).mainHand;
  if (id && getDurability(state, id) <= 0) {
    return { id, ...UNARMED, broken: true };
  }
  const stats = (id ? getItemDefinition(id)?.weapon : undefined) ?? UNARMED;
  return { id, ...stats, broken: false };
}

export function getAttackStat(state: GameState): Stat {
  return getWeaponStats(state).attackStat;
}

/** Jumlah bonus AC dari semua slot equipment yang terpasang. */
export function getArmorBonus(state: GameState): number {
  return Object.values(normalizeEquipment(state.hero.equipment)).reduce(
    (sum, itemId) =>
      sum + (itemId ? (getItemDefinition(itemId)?.armor?.acBonus ?? 0) : 0),
    0,
  );
}

/** AC = 10 + modifier DEX + armor terpasang (+2 saat bertahan). */
export function getHeroArmorClass(state: GameState, defending = false): number {
  return (
    BASE_ARMOR_CLASS +
    modifier(state.hero.stats.dex) +
    getArmorBonus(state) +
    (defending ? DEFEND_AC_BONUS : 0)
  );
}
