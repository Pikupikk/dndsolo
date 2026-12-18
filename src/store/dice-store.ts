import { create } from "zustand";
import type { Sides } from "@/engine/dice";

export interface RollRequest {
  label: string;
  sides: Sides;
  count?: number;
  run: (value: number, values?: number[]) => string;
  locked?: boolean;
}

interface DiceStore {
  request: RollRequest | null;
  setRequest: (request: RollRequest | null) => void;
}

export const useDiceStore = create<DiceStore>((set) => ({
  request: null,
  setRequest: (request) => set({ request }),
}));
