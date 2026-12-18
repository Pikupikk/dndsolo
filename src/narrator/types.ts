import type { GameState, GameEvent } from "@/engine/types";

export interface NarratorChoice {
  id: string;
  label: string;
  intent: string;
}

export type NarratorSegment =
  | {
      type: "narrative";
      text: string;
    }
  | {
      type: "dialogue";
      speaker: string;
      text: string;
    };

export interface NarratorResponse {
  narrative: string;
  segments: NarratorSegment[];
  choices: NarratorChoice[];
  needs_clarification: boolean;
  clarification: string | null;
}

export interface NarratorContext {
  character: GameState["hero"];

  location: {
    id: string;
    name: string;
    currentPlaceId: string | null;
    currentPlaceName: string | null;
    places: { id: string; name: string; kind: string; services: string[]; description: string }[];
    connectedLocations: {
      id: string;
      name: string;
    }[];
  };

  survival: GameState["survival"];
  gold: number;
  time: number;
  inventory: GameState["inventory"];

  worldObjects: {
    id: string;
    name: string;
    locationId: string;
    description: string;
    status: string;
    availableActions: string[];
    flavorText: string;
  }[];

  npcs: {
    id: string;
    name: string;
    role: string;
    locationId: string;
    availability: string;
    personality: string[];
    description: string;
    dialogueStyle: string;
    knowledge: string[];
    opinion: number;
    services: string[];
    tags: string[];
  }[];

  scene: {
    title: string;
    summary: string;
    atmosphere: string;
    landmarks: string[];
    services: string[];
    ambientEvents: string[];
    dangerLevel: string;
  } | null;

  recentEvents: GameEvent[];
  playerInput: string;
}

function normalizeText(value: string): string {
  return value
    .replace(/\\r\\n/g, "\n")
    .replace(/\\n/g, "\n")
    .replace(/\\r/g, "\n")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .trim();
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
      label: normalizeText(item.label),
      intent: normalizeText(item.intent),
    });
  }

  if (typeof response.needs_clarification !== "boolean") {
    return null;
  }

  let clarification: string | null = null;

  if (response.needs_clarification) {
    if (
      typeof response.clarification !== "string" ||
      !response.clarification.trim()
    ) {
      return null;
    }

    clarification = normalizeText(response.clarification);
  }

  let segments: NarratorSegment[] = [];

  if (Array.isArray(response.segments)) {
    for (const segment of response.segments) {
      if (!segment || typeof segment !== "object") {
        return null;
      }

      const item = segment as Record<string, unknown>;

      if (
        item.type === "narrative" &&
        typeof item.text === "string" &&
        item.text.trim()
      ) {
        segments.push({
          type: "narrative",
          text: normalizeText(item.text),
        });
      } else if (
        item.type === "dialogue" &&
        typeof item.speaker === "string" &&
        item.speaker.trim() &&
        typeof item.text === "string" &&
        item.text.trim()
      ) {
        segments.push({
          type: "dialogue",
          speaker: normalizeText(item.speaker),
          text: normalizeText(item.text),
        });
      } else {
        return null;
      }
    }
  }

  // Kompatibilitas dengan save/response cerita versi lama.
  if (segments.length === 0) {
    segments = [
      {
        type: "narrative",
        text: normalizeText(response.narrative),
      },
    ];
  }

  return {
    narrative: normalizeText(response.narrative),
    segments,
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
