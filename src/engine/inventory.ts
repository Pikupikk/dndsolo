import itemsData from "@/content/items.json";

import type {
  GameState,
  HeroClass,
  Item,
  ItemDefinition,
  Equipment,
  EquipmentSlot,
  ItemEffect,
} from "./types";

import { appendGameEvent } from "./event-log";

// Database item diambil dari content/items.json.
export const ITEMS: Record<string, ItemDefinition> = Object.fromEntries(
  itemsData.map((item) => [item.id, item]),
) as Record<string, ItemDefinition>;



export function normalizeEquipment(
  equipment?: Partial<Equipment> | null,
): Equipment {
  const legacy = equipment as (Partial<Equipment> & {
    weapon?: string | null;
  }) | undefined;

  return {
    head: legacy?.head ?? null,
    neck: legacy?.neck ?? null,
    body: legacy?.body ?? null,
    mainHand: legacy?.mainHand ?? legacy?.weapon ?? null,
    offHand: equipment?.offHand ?? null,
    hands: equipment?.hands ?? null,
    waist: equipment?.waist ?? null,
    legs: equipment?.legs ?? null,
    feet: equipment?.feet ?? null,
    ring1: equipment?.ring1 ?? null,
    ring2: equipment?.ring2 ?? null,
  };
}

// Memeriksa apakah karakter masih boleh mengelola inventory.
function canManageInventory(state: GameState): boolean {
  return (state.status ?? "alive") === "alive" && state.hero.hp > 0;
}

const STARTER_WEAPON: Record<HeroClass, string> = {
  fighter: "iron-sword",
  rogue: "dagger",
  mage: "wooden-staff",
};

export function createStarterInventory(heroClass: HeroClass): Item[] {
  return [
    { id: STARTER_WEAPON[heroClass], qty: 1 },
    { id: "traveler-clothes", qty: 1 },
    { id: "ration", qty: 3 },
    { id: "water-flask", qty: 2 },
  ];
}

export function getItemDefinition(id: string): ItemDefinition | undefined {
  return ITEMS[id];
}

export function countItem(inventory: Item[], id: string): number {
  return inventory
    .filter((item) => item.id === id)
    .reduce((total, item) => total + item.qty, 0);
}

export function hasItem(inventory: Item[], id: string, quantity = 1): boolean {
  return countItem(inventory, id) >= quantity;
}

export function addItem(inventory: Item[], id: string, quantity = 1): Item[] {
  const definition = getItemDefinition(id);

  if (!definition || !Number.isInteger(quantity) || quantity <= 0) {
    return inventory;
  }

  if (!definition.stackable) {
    return [
      ...inventory,
      ...Array.from({ length: quantity }, () => ({ id, qty: 1 })),
    ];
  }

  const existing = inventory.find((item) => item.id === id);

  if (!existing) {
    return [...inventory, { id, qty: quantity }];
  }

  return inventory.map((item) =>
    item.id === id ? { ...item, qty: item.qty + quantity } : item,
  );
}

export function removeItem(
  inventory: Item[],
  id: string,
  quantity = 1,
): Item[] | null {
  if (!Number.isInteger(quantity) || quantity <= 0) return null;
  if (!hasItem(inventory, id, quantity)) return null;

  let remaining = quantity;

  return inventory
    .map((item) => {
      if (item.id !== id || remaining <= 0) return item;

      const removed = Math.min(item.qty, remaining);
      remaining -= removed;

      return { ...item, qty: item.qty - removed };
    })
    .filter((item) => item.qty > 0);
}

export function addItemToGame(
  state: GameState,
  id: string,
  quantity = 1,
): GameState {
  if (!canManageInventory(state)) return state;

  return {
    ...state,
    inventory: addItem(state.inventory, id, quantity),
  };
}

export function equipItem(state: GameState, itemId: string): GameState {
  if (!canManageInventory(state) || state.combat) return state;

  const definition = getItemDefinition(itemId);
  let slot = definition?.slot;

  if (!definition || !slot || !hasItem(state.inventory, itemId)) {
    return state;
  }

  const currentEquipment = state.hero.equipment;
  if (slot === "ring") {
    slot = currentEquipment.ring1 ? "ring2" : "ring1";
  }
  const currentlyEquipped = currentEquipment[slot];

  if (currentlyEquipped === itemId) {
    return state;
  }

  const updatedInventory = removeItem(state.inventory, itemId, 1);

  if (!updatedInventory) {
    return state;
  }

  const inventoryWithOldEquipment = currentlyEquipped
    ? addItem(updatedInventory, currentlyEquipped, 1)
    : updatedInventory;

  const next = {
    ...state,
    inventory: inventoryWithOldEquipment,
    hero: {
      ...state.hero,
      equipment: {
        ...normalizeEquipment(currentEquipment),
        [slot]: itemId,
      },
    },
  };

  return appendGameEvent(
    next,
    "equip",
    `Memasang ${definition.name} pada slot ${slot}.`,
  );
}

export function unequipItem(state: GameState, slot: EquipmentSlot): GameState {
  if (!canManageInventory(state) || state.combat) return state;

  const currentEquipment = normalizeEquipment(state.hero.equipment);
  const itemId = currentEquipment[slot];

  if (!itemId) {
    return state;
  }

  const definition = getItemDefinition(itemId);

  const next = {
    ...state,
    inventory: addItem(state.inventory, itemId, 1),
    hero: {
      ...state.hero,
      equipment: {
        ...currentEquipment,
        [slot]: null,
      },
    },
  };

  return appendGameEvent(
    next,
    "unequip",
    `Melepas ${definition?.name ?? itemId} dari slot ${slot}.`,
  );
}

// Efek consumable otomatis dibaca dari items.json.
export const CONSUMABLE_EFFECTS: Record<string, ItemEffect> =
  Object.fromEntries(
    Object.values(ITEMS)
      .filter(
        (item) => item.category === "consumable" && item.effect !== undefined,
      )
      .map((item) => [item.id, item.effect!]),
  );
