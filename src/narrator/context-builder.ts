import type { GameState } from "@/engine/types";
import { getLocation } from "@/engine/travel";
import {
  getNpcsAtLocation,
  getObjectsAtLocation,
  getSceneAtLocation,
} from "@/engine/world-content";
import type { NarratorContext } from "./types";

const RECENT_EVENT_LIMIT = 10;

export function buildNarratorContext(
  state: GameState,
  playerInput: string,
): NarratorContext {
  const currentLocation = getLocation(state.locationId);
  const connectedLocations = currentLocation.links.map((id) => {
    const location = getLocation(id);
    return { id: location.id, name: location.name };
  });

  return {
    character: state.hero,
    location: {
      id: currentLocation.id,
      name: currentLocation.name,
      connectedLocations,
    },
    survival: state.survival,
    gold: state.gold,
    time: state.time,
    inventory: state.inventory ?? [],
    worldObjects: getObjectsAtLocation(state.locationId).map((definition) => {
      const runtime = (state.worldObjects ?? []).find(
        (object) => object.id === definition.id,
      );
      return {
        id: definition.id,
        name: definition.name,
        locationId: definition.locationId,
        description: definition.description,
        status: runtime?.status ?? definition.initialStatus,
        availableActions: definition.availableActions,
        flavorText: definition.flavorText,
      };
    }),
    npcs: getNpcsAtLocation(state.locationId, state.time).map((npc) => ({
      id: npc.id,
      name: npc.name,
      role: npc.role,
      locationId: npc.locationId,
      availability: npc.availability,
      personality: npc.personality,
      description: npc.description,
      dialogueStyle: npc.dialogueStyle,
      knowledge: npc.knowledge,
      opinion: npc.opinion,
      services: npc.services,
      tags: npc.tags,
    })),
    scene: getSceneAtLocation(state.locationId) ?? null,
    recentEvents: (state.events ?? []).slice(-RECENT_EVENT_LIMIT),
    playerInput: playerInput.trim(),
  };
}
