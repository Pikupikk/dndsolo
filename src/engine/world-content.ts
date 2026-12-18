import npcsJson from "@/content/npcs.json";
import objectsJson from "@/content/objects.json";
import scenesJson from "@/content/scenes.json";
import type { WorldObjectStatus } from "./types";

export interface NpcDefinition {
  id: string;
  name: string;
  role: string;
  locationId: string;
  availability: string;
  personality: string[];
  description: string;
  dialogueStyle: string;
  knowledge: string[];
  inventory: string[];
  opinion: number;
  opinionRules?: {
    positive: string[];
    negative: string[];
  };
  services: string[];
  tags: string[];
  secret?: {
    summary: string;
    discoveryConditions: string[];
    revealToNarratorOnlyWhenUnlocked: boolean;
  };
}

export interface ObjectDefinition {
  id: string;
  name: string;
  locationId: string;
  description: string;
  initialStatus: WorldObjectStatus;
  availableActions: string[];
  discovery: string;
  interactionRange: string;
  stateScope: string;
  flavorText: string;
}

export interface SceneDefinition {
  id: string;
  locationId: string;
  title: string;
  summary: string;
  atmosphere: string;
  landmarks: string[];
  services: string[];
  ambientEvents: string[];
  dangerLevel: string;
}

export const NPCS = npcsJson as NpcDefinition[];
export const OBJECTS = objectsJson as ObjectDefinition[];
export const SCENES = scenesJson as SceneDefinition[];

export function isNpcAvailable(
  npc: NpcDefinition,
  timeMinutes: number,
): boolean {
  const hour = Math.floor(((timeMinutes + 360) % 1440) / 60);

  if (npc.availability === "day_and_night" || npc.availability === "always") {
    return true;
  }
  if (npc.availability === "daytime") return hour >= 6 && hour < 18;
  if (npc.availability === "evening_and_night") return hour >= 18 || hour < 6;
  return true;
}

export function getNpcsAtLocation(
  locationId: string,
  timeMinutes?: number,
): NpcDefinition[] {
  return NPCS.filter(
    (npc) =>
      npc.locationId === locationId &&
      (timeMinutes === undefined || isNpcAvailable(npc, timeMinutes)),
  );
}

export function getObjectsAtLocation(locationId: string): ObjectDefinition[] {
  return OBJECTS.filter(
    (object) =>
      object.locationId === locationId &&
      object.discovery !== "requires_discovery",
  );
}

export function getObjectDefinition(id: string): ObjectDefinition | undefined {
  return OBJECTS.find((object) => object.id === id);
}

export function getNpcById(id: string): NpcDefinition | undefined {
  return NPCS.find((npc) => npc.id === id);
}

export function getSceneAtLocation(
  locationId: string,
): SceneDefinition | undefined {
  return SCENES.find((scene) => scene.locationId === locationId);
}
