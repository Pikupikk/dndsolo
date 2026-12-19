import { modifier, rollStat, type Rng } from "./dice";
import { initialResources } from "./class-abilities";
import { createStarterInventory } from "./inventory";
import type { GameState, HeroClass, Race, Stat } from "./types";
import { OBJECTS } from "./world-content";

export const MAX_REROLL = 3;
export const STATS: Stat[] = ["str", "dex", "con", "int", "wis", "cha"];

export const RACES: Record<Race, { label: string; info: string }> = {
  human: { label: "Human", info: "+1 pada dua stat pilihan" },
  elf: { label: "Elf", info: "+2 Kelincahan" },
  dwarf: { label: "Dwarf", info: "+2 Daya tahan" },
};

export const CLASSES: Record<
  HeroClass,
  { label: string; info: string; baseHp: number; key: Stat[] }
> = {
  fighter: {
    label: "Fighter",
    info: "Tangguh, jarak dekat",
    baseHp: 10,
    key: ["str", "con"],
  },
  rogue: {
    label: "Rogue",
    info: "Lincah dan licik",
    baseHp: 8,
    key: ["dex", "cha"],
  },
  mage: {
    label: "Mage",
    info: "Sihir kuat, badan rapuh",
    baseHp: 6,
    key: ["int", "con"],
  },
};

export type Stats = Record<Stat, number>;

export const STAT_INFO: Record<Stat, { name: string; info: string }> = {
  str: { name: "Kekuatan", info: "Memukul, mendobrak, mengangkat" },
  dex: { name: "Kelincahan", info: "Menghindar, mengendap, memanah" },
  con: { name: "Daya tahan", info: "Menambah HP, tahan racun dan lelah" },
  int: { name: "Kecerdasan", info: "Sihir, pengetahuan, memecahkan teka-teki" },
  wis: { name: "Kepekaan", info: "Waspada, membaca niat orang" },
  cha: { name: "Karisma", info: "Membujuk, menawar, berbohong" },
};

export function rollStats(rng: Rng = Math.random): Stats {
  return Object.fromEntries(STATS.map((s) => [s, rollStat(rng)])) as Stats;
}

export function applyRace(base: Stats, race: Race, humanPicks: Stat[]): Stats {
  const out = { ...base };

  if (race === "elf") out.dex += 2;
  if (race === "dwarf") out.con += 2;

  if (race === "human") {
    for (const s of humanPicks) out[s] += 1;
  }

  return out;
}

export function maxHp(heroClass: HeroClass, con: number): number {
  return Math.max(1, CLASSES[heroClass].baseHp + modifier(con));
}

export function createGame(input: {
  name: string;
  race: Race;
  heroClass: HeroClass;
  stats: Stats;
}): GameState {
  const hp = maxHp(input.heroClass, input.stats.con);

  const starterInventory = createStarterInventory(input.heroClass);

  const starterWeapon = starterInventory.find(
    (item) =>
      item.id === "iron-sword" ||
      item.id === "dagger" ||
      item.id === "wooden-staff",
  );

  return {
    hero: {
      ...input,
      name: input.name.trim(),
      level: 1,
      xp: 0,
      hp,
      maxHp: hp,
      resources: initialResources(input.heroClass),
      equipment: {
        head: null,
        neck: null,
        body: "traveler-clothes",
        mainHand: starterWeapon?.id ?? null,
        offHand: null,
        hands: null,
        waist: null,
        legs: null,
        feet: null,
        ring1: null,
        ring2: null,
      },
    },
    survival: {
      hunger: 0,
      thirst: 0,
    },
    gold: 10,
    time: 0,
    status: "alive",

    deathSaving: {
      successes: 0,
      failures: 0,
      stableUntil: null,
    },
    locationId: "desa-hilir",
    inventory: starterInventory.filter(
      (item) => item.id !== starterWeapon?.id && item.id !== "traveler-clothes",
    ),
    events: [],
    combat: null,
    itemDurability: {},
    worldObjects: OBJECTS.filter(
      (object) => object.discovery !== "requires_discovery",
    ).map((object) => ({
      id: object.id,
      locationId: object.locationId,
      status: object.initialStatus,
    })),
  };
}
