import { passTime, performDeathSave, waitForRecovery } from "./survival";
import { getLocation, hasServices, neighbors } from "./travel";
import { CONSUMABLE_EFFECTS, getItemDefinition, removeItem } from "./inventory";
import { appendGameEvent } from "./event-log";
import {
  getNpcById,
  getObjectDefinition,
  isNpcAvailable,
} from "./world-content";
import type { GameEventType, GameState } from "./types";

export type Action =
  | { type: "travel"; to: string }
  | { type: "eat" }
  | { type: "drink" }
  | { type: "sleep" }
  | { type: "use-item"; itemId: string }
  | { type: "death-save"; roll: number }
  | { type: "wait-recovery" }
  | { type: "talk"; targetId: string; message: string }
  | { type: "interact"; objectId: string; verb: "inspect" | "read" | "search" };

export const FOOD_PRICE = 2;

function finish(
  state: GameState,
  message: string,
  type: GameEventType,
): { state: GameState; message: string } {
  return {
    state: appendGameEvent(state, type, message),
    message,
  };
}

/** Satu-satunya pintu untuk mengubah state melalui aksi gameplay. */
export function applyAction(
  state: GameState,
  action: Action,
): { state: GameState; message: string } {
  const status = state.status ?? "alive";

  // Selama combat aktif, aksi dunia biasa tidak boleh melewati giliran combat.
  if (state.combat && action.type !== "death-save") {
    return finish(
      state,
      "Pertarungan sedang berlangsung. Selesaikan giliran combat terlebih dahulu.",
      "action-rejected",
    );
  }

  if (status === "dead") {
    return finish(
      state,
      "Karaktermu telah meninggal permanen.",
      "action-rejected",
    );
  }

  if (status === "dying") {
    if (action.type !== "death-save") {
      return finish(
        state,
        "Karaktermu sedang sekarat. Lakukan Death Saving Throw.",
        "action-rejected",
      );
    }

    const result = performDeathSave(state, action.roll);

    const eventType: GameEventType =
      result.state.status === "dead"
        ? "death"
        : result.state.status === "stable"
          ? "stabilize"
          : "death-save";

    return finish(result.state, result.message, eventType);
  }

  if (status === "stable") {
    if (action.type !== "wait-recovery") {
      return finish(
        state,
        "Karaktermu sedang tidak sadar dan masih dalam pemulihan.",
        "action-rejected",
      );
    }

    const result = waitForRecovery(state);

    return finish(
      result.state,
      result.message,
      result.state.status === "alive" ? "recover" : "wait",
    );
  }

  if (action.type === "death-save" || action.type === "wait-recovery") {
    return finish(
      state,
      "Aksi tersebut tidak dapat dilakukan saat karaktermu masih sehat.",
      "action-rejected",
    );
  }

  if (state.hero.hp <= 0) {
    const nextState: GameState = {
      ...state,
      status: "dying",
      deathSaving: {
        successes: 0,
        failures: 0,
        stableUntil: null,
      },
    };

    return finish(
      nextState,
      "Karaktermu tumbang dan memasuki kondisi sekarat.",
      "action-rejected",
    );
  }

  switch (action.type) {
    case "talk": {
      const npc = getNpcById(action.targetId);

      if (
        !npc ||
        npc.locationId !== state.locationId ||
        !isNpcAvailable(npc, state.time)
      ) {
        return finish(
          state,
          "Orang yang ingin kau ajak bicara tidak berada di lokasi ini.",
          "action-rejected",
        );
      }

      const message = `Kau berbicara dengan ${npc.name}: ${action.message}`;

      return finish(state, message, "talk");
    }

    case "interact": {
      const definition = getObjectDefinition(action.objectId);
      const runtimeObject = (state.worldObjects ?? []).find(
        (object) =>
          object.id === action.objectId &&
          object.locationId === state.locationId,
      );

      if (!definition || !runtimeObject) {
        return finish(
          state,
          "Objek tersebut tidak ditemukan di lokasi ini.",
          "action-rejected",
        );
      }

      if (!definition.availableActions.includes(action.verb)) {
        return finish(
          state,
          "Objek tersebut tidak mendukung tindakan itu.",
          "action-rejected",
        );
      }

      const actionLabel =
        action.verb === "read"
          ? "Membaca"
          : action.verb === "search"
            ? "Mencari"
            : "Memeriksa";

      const message = `${actionLabel} ${definition.name}. ${definition.description} ${definition.flavorText}`;

      return finish(state, message, "interaction");
    }

    case "travel": {
      const target = neighbors(state.locationId).find(
        (location) => location.id === action.to,
      );

      if (!target) {
        return finish(state, "Tidak ada jalan ke sana.", "action-rejected");
      }

      const next = {
        ...passTime(state, 2),
        locationId: target.id,
      };

      const message = `Setelah dua jam berjalan, kau tiba di ${target.name}.`;

      return finish(next, message, "travel");
    }

    case "eat": {
      if (!hasServices(state.locationId)) {
        return finish(
          state,
          "Tidak ada penjual makanan di sini.",
          "action-rejected",
        );
      }

      if (state.gold < FOOD_PRICE) {
        return finish(state, "Koinmu tidak cukup.", "action-rejected");
      }

      const hunger = Math.max(0, state.survival.hunger - 50);

      const next = {
        ...state,
        gold: state.gold - FOOD_PRICE,
        survival: {
          ...state.survival,
          hunger,
        },
      };

      return finish(next, "Semangkuk sup hangat mengisi perutmu.", "eat");
    }

    case "drink": {
      if (!hasServices(state.locationId)) {
        return finish(
          state,
          "Tidak ada sumber air bersih di sini.",
          "action-rejected",
        );
      }

      const next = {
        ...state,
        survival: {
          ...state.survival,
          thirst: 0,
        },
      };

      return finish(
        next,
        "Air sumur yang dingin melegakan tenggorokanmu.",
        "drink",
      );
    }

    case "use-item": {
      const definition = getItemDefinition(action.itemId);
      const effect = CONSUMABLE_EFFECTS[action.itemId];

      if (!definition || !effect || definition.category !== "consumable") {
        return finish(
          state,
          "Barang ini tidak bisa digunakan.",
          "action-rejected",
        );
      }

      const itemExists = state.inventory.some(
        (item) => item.id === action.itemId && item.qty > 0,
      );

      if (!itemExists) {
        return finish(
          state,
          "Barang tersebut tidak ada di tasmu.",
          "action-rejected",
        );
      }

      const currentValue = state.survival[effect.survival];

      if (currentValue <= 0) {
        return finish(
          state,
          effect.survival === "hunger"
            ? "Kau belum merasa lapar."
            : "Kau belum merasa haus.",
          "action-rejected",
        );
      }

      const inventory = removeItem(state.inventory, action.itemId, 1);

      if (!inventory) {
        return finish(
          state,
          "Barang tersebut tidak bisa digunakan.",
          "action-rejected",
        );
      }

      const nextValue = Math.max(0, currentValue - effect.recovery);

      const next = {
        ...state,
        inventory,
        survival: {
          ...state.survival,
          [effect.survival]: nextValue,
        },
      };

      const message =
        effect.survival === "hunger"
          ? `Kau memakan ${definition.name}. Rasa laparmu berkurang.`
          : `Kau meminum ${definition.name}. Rasa hausmu berkurang.`;

      return finish(next, message, "use-item");
    }

    case "sleep": {
      const next = passTime(state, 8);
      const hp = next.hero.hp > 0 ? next.hero.maxHp : 0;

      const rested = {
        ...next,
        hero: {
          ...next.hero,
          hp,
        },
      };

      const message = `Kau terlelap selama delapan jam di ${getLocation(state.locationId).name}.`;

      return finish(rested, message, "sleep");
    }
  }
}
