import type { NarratorChoice } from "@/narrator/types";

export interface StorySave {
  log: string[];
  choices: NarratorChoice[];
}

const KEY = "dndsolo-story";

export const storySave = {
  load(): StorySave {
    if (typeof window === "undefined") {
      return { log: [], choices: [] };
    }

    try {
      const raw = localStorage.getItem(KEY);

      if (!raw) {
        return { log: [], choices: [] };
      }

      const parsed = JSON.parse(raw) as Partial<StorySave>;

      const log = Array.isArray(parsed.log)
        ? parsed.log.filter((item): item is string => typeof item === "string")
        : [];

      const choices = Array.isArray(parsed.choices)
        ? parsed.choices.filter(
            (item): item is NarratorChoice =>
              !!item &&
              typeof item.id === "string" &&
              typeof item.label === "string" &&
              typeof item.intent === "string",
          )
        : [];

      return { log, choices };
    } catch {
      return { log: [], choices: [] };
    }
  },

  save(data: StorySave) {
    if (typeof window === "undefined") return;

    localStorage.setItem(KEY, JSON.stringify(data));
  },

  clear() {
    if (typeof window === "undefined") return;

    localStorage.removeItem(KEY);
  },
};
