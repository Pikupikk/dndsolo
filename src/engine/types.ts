export type Race = "human" | "elf" | "dwarf";
export type HeroClass = "fighter" | "rogue" | "mage";
export type Stat = "str" | "dex" | "con" | "int" | "wis" | "cha";

export type ItemCategory =
  | "consumable"
  | "equipment"
  | "material"
  | "currency"
  | "special";

export type EquipmentSlot = "weapon" | "body";

export interface Equipment {
  weapon: string | null;
  body: string | null;
}

export interface Hero {
  name: string;
  race: Race;
  heroClass: HeroClass;
  level: number;
  xp: number;
  hp: number;
  maxHp: number;
  stats: Record<Stat, number>;
  equipment: Equipment;
}

export interface Item {
  id: string;
  qty: number;
  durability?: number;
}

export interface ItemDefinition {
  id: string;
  name: string;
  description: string;
  category: ItemCategory;
  stackable: boolean;
  slot?: EquipmentSlot;
}

export type WorldObjectStatus =
  | "locked"
  | "opened"
  | "closed"
  | "unlocked"
  | "active"
  | "disabled";

export interface WorldObject {
  id: string;
  locationId: string;
  status: WorldObjectStatus;
}

export type CharacterStatus = "alive" | "dying" | "stable" | "dead";

export interface DeathSaving {
  successes: number;
  failures: number;
  stableUntil: number | null;
}

export type GameEventType =
  | "travel"
  | "eat"
  | "drink"
  | "sleep"
  | "use-item"
  | "equip"
  | "unequip"
  | "action-rejected"
  | "dice-check"
  | "interaction"
  | "death-save"
  | "death"
  | "stabilize"
  | "recover"
  | "wait";

export type DiceCheckOutcome =
  | "success"
  | "failure"
  | "critical-success"
  | "critical-failure";

export interface DiceCheckDetails {
  stat: Stat;
  naturalRoll: number;
  modifier: number;
  proficiencyBonus: number;
  total: number;
  dc: number;
  outcome: DiceCheckOutcome;
}

export interface GameEvent {
  time: number;
  locationId: string;
  type: GameEventType;
  message: string;
  details?: DiceCheckDetails;
}

export interface GameState {
  hero: Hero;
  survival: { hunger: number; thirst: number };
  gold: number;
  time: number;
  locationId: string;
  inventory: Item[];
  events: GameEvent[];
  worldObjects: WorldObject[];

  // Optional agar save karakter lama tetap bisa dibaca.
  status?: CharacterStatus;
  deathSaving?: DeathSaving;
}

export interface ItemEffect {
  survival: "hunger" | "thirst";
  recovery: number;
}

export interface ItemDefinition {
  id: string;
  name: string;
  description: string;
  category: ItemCategory;
  stackable: boolean;
  slot?: EquipmentSlot;
  effect?: ItemEffect;
}
