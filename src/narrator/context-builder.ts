import type { GameState } from "@/engine/types";
import { getLocation } from "@/engine/travel";
import type { NarratorContext } from "./types";

const RECENT_EVENT_LIMIT = 10;

export function buildNarratorContext(
  state: GameState,
  playerInput: string,
): NarratorContext {
  const currentLocation = getLocation(state.locationId);

  const connectedLocations = currentLocation.links.map((id) => {
    const location = getLocation(id);

    return {
      id: location.id,
      name: location.name,
    };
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
    worldObjects: state.worldObjects ?? [],

    recentEvents: (state.events ?? []).slice(-RECENT_EVENT_LIMIT),

    playerInput: playerInput.trim(),
  };
}
