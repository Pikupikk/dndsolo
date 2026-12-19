import { appendGameEvent } from "./event-log";
import { addItem, getItemDefinition, removeItem } from "./inventory";
import { passTime } from "./survival";
import type { GameState, ItemDefinition } from "./types";

const MARKET_LOCATION = "kota-ambar";
const BUY_MULTIPLIER = 1.5;
const SELL_MULTIPLIER = 0.5;
const MAX_TRANSACTION_QTY = 10;
const TOWN_WORK_HOURS = 4;
const TOWN_WORK_WAGE = 8;

const MARKET_ITEM_IDS = [
  "ration",
  "water-flask",
  "torch",
  "apple",
  "dried-fish",
  "herbal-tea",
  "minor-healing-potion",
  "antidote-bitter",
  "dagger",
  "iron-sword",
  "leather-armor",
  "wooden-shield",
];

export interface ShopItem {
  definition: ItemDefinition;
  buyPrice: number;
  sellPrice: number;
}

export function getShopStock(): ShopItem[] {
  return MARKET_ITEM_IDS.flatMap((id) => {
    const definition = getItemDefinition(id);
    if (!definition) return [];

    const baseValue = Math.max(1, definition.value ?? 1);
    return [{
      definition,
      buyPrice: Math.max(1, Math.ceil(baseValue * BUY_MULTIPLIER)),
      sellPrice: Math.max(1, Math.floor(baseValue * SELL_MULTIPLIER)),
    }];
  });
}

function reject(state: GameState, message: string) {
  return {
    state: appendGameEvent(state, "action-rejected", message),
    message,
    success: false,
  };
}

function canTrade(state: GameState): boolean {
  return (state.status ?? "alive") === "alive" && state.hero.hp > 0 && !state.combat;
}

export function buyItem(
  state: GameState,
  itemId: string,
  quantity = 1,
) {
  if (!canTrade(state)) return reject(state, "Kondisimu tidak memungkinkan untuk berdagang.");
  if (state.locationId !== MARKET_LOCATION || state.currentPlaceId !== "market") return reject(state, "Kau harus berada di Pasar Kota Ambar untuk berdagang.");
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_TRANSACTION_QTY) {
    return reject(state, "Jumlah pembelian harus antara 1 sampai 10.");
  }

  const stock = getShopStock().find((entry) => entry.definition.id === itemId);
  if (!stock) return reject(state, "Barang tersebut tidak tersedia di pasar.");

  const total = stock.buyPrice * quantity;
  if (state.gold < total) return reject(state, `Gold tidak cukup. Dibutuhkan ${total} gp.`);

  const next = {
    ...state,
    gold: state.gold - total,
    inventory: addItem(state.inventory, itemId, quantity),
  };
  const message = `Membeli ${stock.definition.name} x${quantity} seharga ${total} gp.`;
  return {
    state: appendGameEvent(next, "purchase", message),
    message,
    success: true,
  };
}

export function sellItem(state: GameState, itemId: string, quantity = 1) {
  if (!canTrade(state)) return reject(state, "Kondisimu tidak memungkinkan untuk berdagang.");
  if (state.locationId !== MARKET_LOCATION || state.currentPlaceId !== "market") return reject(state, "Kau harus berada di Pasar Kota Ambar untuk menjual barang.");
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_TRANSACTION_QTY) {
    return reject(state, "Jumlah penjualan harus antara 1 sampai 10.");
  }

  const definition = getItemDefinition(itemId);
  if (!definition || (definition.value ?? 0) <= 0 || definition.category === "special" || definition.category === "currency") {
    return reject(state, "Pedagang tidak menerima barang tersebut.");
  }

  const equippedIds = Object.values(state.hero.equipment ?? {}).filter(Boolean);
  if (equippedIds.includes(itemId)) {
    return reject(state, "Lepaskan perlengkapan tersebut sebelum menjualnya.");
  }

  const inventory = removeItem(state.inventory, itemId, quantity);
  if (!inventory) return reject(state, "Jumlah barang di tas tidak mencukupi.");

  const unitPrice = Math.max(1, Math.floor((definition.value ?? 0) * SELL_MULTIPLIER));
  const total = unitPrice * quantity;
  const next = {
    ...state,
    gold: state.gold + total,
    inventory,
  };
  const message = `Menjual ${definition.name} x${quantity} dan menerima ${total} gp.`;
  return {
    state: appendGameEvent(next, "sale", message),
    message,
    success: true,
  };
}

export function workInTown(state: GameState) {
  if (!canTrade(state)) return reject(state, "Kondisimu tidak memungkinkan untuk bekerja.");
  if (state.locationId !== MARKET_LOCATION || state.currentPlaceId !== "market") return reject(state, "Pekerjaan harian hanya tersedia melalui papan kerja di Pasar Kota Ambar.");

  const elapsed = passTime(state, TOWN_WORK_HOURS);
  if ((elapsed.status ?? "alive") !== "alive" || elapsed.hero.hp <= 0) {
    const message = "Pekerjaan terhenti karena kondisimu memburuk. Kau tidak menerima upah.";
    return {
      state: appendGameEvent(elapsed, "action-rejected", message),
      message,
      success: false,
    };
  }

  const next = {
    ...elapsed,
    gold: elapsed.gold + TOWN_WORK_WAGE,
  };
  const message = `Kau menyelesaikan pekerjaan harian selama ${TOWN_WORK_HOURS} jam dan menerima ${TOWN_WORK_WAGE} gp.`;
  return {
    state: appendGameEvent(next, "work", message),
    message,
    success: true,
  };
}
