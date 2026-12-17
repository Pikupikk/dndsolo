import type { GameState } from "@/engine/types";

export interface Narrator {
  reply(input: string, state: GameState): Promise<string>;
}