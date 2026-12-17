import { create } from "zustand";
import type { GameState } from "@/engine/types";

interface GameStore {
  game: GameState | null;
  setGame: (game: GameState | null) => void;
}

export const useGameStore = create<GameStore>((set) => ({
  game: null,
  setGame: (game) => set({ game }),
}));
