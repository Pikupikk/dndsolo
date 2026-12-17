import type { GameState } from "@/engine/types";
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
          equipment: parsed.hero.equipment ?? {
            weapon: null,
            body: null,
          },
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
        worldObjects: Array.isArray(parsed.worldObjects)
          ? parsed.worldObjects
          : [],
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
