import type { GameState } from "@/engine/types";

export interface Storage {
  load(): GameState | null;
  save(state: GameState): void;
  clear(): void;
}
