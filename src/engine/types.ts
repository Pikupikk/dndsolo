export type Race = "human" | "elf" | "dwarf";
export type HeroClass = "fighter" | "rogue" | "mage";
export type Stat = "str" | "dex" | "con" | "int" | "wis" | "cha";

export type ItemCategory =
  | "consumable"
  | "equipment"
  | "material"
  | "currency"
  | "special";

export type EquipmentSlot =
  | "head"
  | "neck"
  | "body"
  | "mainHand"
  | "offHand"
  | "hands"
  | "waist"
  | "legs"
  | "feet"
  | "ring1"
  | "ring2";

export interface Equipment {
  head: string | null;
  neck: string | null;
  body: string | null;
  mainHand: string | null;
  offHand: string | null;
  hands: string | null;
  waist: string | null;
  legs: string | null;
  feet: string | null;
  ring1: string | null;
  ring2: string | null;
}

/** Sumber daya yang pulih saat tidur. Opsional agar save lama tetap terbaca. */
export interface HeroResources {
  spellSlots: number;
  secondWindAvailable: boolean;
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
  resources?: HeroResources;
}

export interface Item {
  id: string;
  qty: number;
  durability?: number;
}

export interface WeaponStats {
  damageDie: 4 | 6 | 8 | 10 | 12;
  /** Bonus yang berlaku untuk lemparan serangan dan damage. */
  bonus: number;
  attackStat: Stat;
}

export interface ArmorStats {
  /** Tambahan Armor Class bila dipakai pada slot equipment. */
  acBonus: number;
}

export interface ItemDefinition {
  id: string;
  name: string;
  description: string;
  category: ItemCategory;
  stackable: boolean;
  slot?: EquipmentSlot | "ring";
  image?: string;
  value?: number;
  weapon?: WeaponStats;
  armor?: ArmorStats;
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
  | "talk"
  | "death-save"
  | "death"
  | "stabilize"
  | "recover"
  | "wait"
  | "combat-start"
  | "combat-action"
  | "combat-end"
  | "purchase"
  | "sale"
  | "work"
  | "level-up"
  | "ability";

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

export interface CombatEnemyState {
  id: string;
  name: string;
  hp: number;
  maxHp: number;
  armorClass: number;
  attackBonus: number;
  damageDie: 4 | 6 | 8 | 10 | 12;
  damageBonus: number;
  xp: number;
  initiativeBonus?: number;
  goldMin: number;
  goldMax: number;
  loot: { itemId: string; chance: number; quantity: number }[];
}

export interface CombatState {
  enemy: CombatEnemyState;
  round: number;
  /** "initiative": menunggu pemain melempar d20 inisiatif. */
  turn: "initiative" | "player" | "enemy";
  /** Total inisiatif musuh, dilempar server saat combat dimulai. */
  enemyInitiative?: number;
  playerDefending: boolean;
  enemyStunned: boolean;
  status: "active";
}

export interface GameState {
  hero: Hero;
  survival: { hunger: number; thirst: number };
  gold: number;
  time: number;
  locationId: string;
  /** Lokasi spesifik di dalam area besar, misalnya pasar atau kedai. */
  currentPlaceId?: string | null;
  inventory: Item[];
  events: GameEvent[];
  worldObjects: WorldObject[];
  // Save-compatible: combat and durability are optional for older saves.
  combat?: CombatState | null;
  itemDurability?: Record<string, number>;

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
  slot?: EquipmentSlot | "ring";
  image?: string;
  effect?: ItemEffect;
  use?: { kind: "restore_hp"; amount: number };
}
