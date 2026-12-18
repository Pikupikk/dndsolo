import type { GameState } from "@/engine/types";
import { OBJECTS } from "@/engine/world-content";
import { normalizeEquipment } from "@/engine/inventory";
import type { Storage } from "./storage";

const KEY = "dndsolo-save";

export const localSave: Storage = {
  load() {
    const raw = localStorage.getItem(KEY);

    if (!raw) return null;

    try {
      const parsed = JSON.parse(raw) as Partial<GameState>;

      if (!parsed.hero) return null;

      const hp = Math.max(
        0,
        Math.min(parsed.hero.maxHp ?? 1, parsed.hero.hp ?? 0),
      );

      const status = parsed.status ?? (hp <= 0 ? "dying" : "alive");

      return {
        ...parsed,
        hero: {
          ...parsed.hero,
          hp,
          equipment: normalizeEquipment(parsed.hero.equipment),
        },
        status,
        deathSaving: parsed.deathSaving ?? {
          successes: 0,
          failures: 0,
          stableUntil: null,
        },
        survival: parsed.survival ?? {
          hunger: 0,
          thirst: 0,
        },
        inventory: Array.isArray(parsed.inventory) ? parsed.inventory : [],
        events: Array.isArray(parsed.events) ? parsed.events : [],
        combat: parsed.combat ?? null,
        itemDurability:
          parsed.itemDurability && typeof parsed.itemDurability === "object"
            ? parsed.itemDurability
            : {},
        worldObjects: (() => {
          const savedObjects = Array.isArray(parsed.worldObjects)
            ? parsed.worldObjects
            : [];
          const savedById = new Map(
            savedObjects.map((object) => [object.id, object]),
          );

          return OBJECTS.filter(
            (object) => object.discovery !== "requires_discovery",
          ).map(
            (definition) =>
              savedById.get(definition.id) ?? {
                id: definition.id,
                locationId: definition.locationId,
                status: definition.initialStatus,
              },
          );
        })(),
      } as GameState;
    } catch {
      return null;
    }
  },

  save(state) {
    localStorage.setItem(KEY, JSON.stringify(state));
  },

  clear() {
    localStorage.removeItem(KEY);
  },
};
