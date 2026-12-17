import type { GameState, GameEvent } from "@/engine/types";

export interface NarratorChoice {
  id: string;
  label: string;
  intent: string;
}

export interface NarratorResponse {
  narrative: string;
  choices: NarratorChoice[];
  needs_clarification: boolean;
  clarification: string | null;
}

export type InputGuardResult = "IN_WORLD" | "OUT_WORLD";

export interface NarratorContext {
  character: GameState["hero"];

  location: {
    id: string;
    name: string;
    connectedLocations: {
      id: string;
      name: string;
    }[];
  };

  survival: GameState["survival"];

  gold: number;
  time: number;

  inventory: GameState["inventory"];
  worldObjects: GameState["worldObjects"];

  recentEvents: GameEvent[];

  playerInput: string;
}

export function normalizeNarratorResponse(
  value: unknown,
): NarratorResponse | null {
  if (!value || typeof value !== "object") {
    return null;
  }

  const response = value as Record<string, unknown>;

  if (typeof response.narrative !== "string" || !response.narrative.trim()) {
    return null;
  }

  if (!Array.isArray(response.choices) || response.choices.length !== 5) {
    return null;
  }

  const choices: NarratorChoice[] = [];

  for (const choice of response.choices) {
    if (!choice || typeof choice !== "object") {
      return null;
    }

    const item = choice as Record<string, unknown>;

    if (
      typeof item.id !== "string" ||
      !item.id.trim() ||
      typeof item.label !== "string" ||
      !item.label.trim() ||
      typeof item.intent !== "string" ||
      !item.intent.trim()
    ) {
      return null;
    }

    choices.push({
      id: item.id.trim(),
      label: item.label.trim(),
      intent: item.intent.trim(),
    });
  }

  if (typeof response.needs_clarification !== "boolean") {
    return null;
  }

  let clarification: string | null;

  if (response.needs_clarification) {
    if (
      typeof response.clarification !== "string" ||
      !response.clarification.trim()
    ) {
      return null;
    }

    clarification = response.clarification.trim();
  } else {
    // Jika AI tidak menyertakan clarification,
    // normalisasi menjadi null.
    clarification = null;
  }

  return {
    narrative: response.narrative.trim(),
    choices,
    needs_clarification: response.needs_clarification,
    clarification,
  };
}

export function isValidNarratorResponse(
  value: unknown,
): value is NarratorResponse {
  return normalizeNarratorResponse(value) !== null;
}
