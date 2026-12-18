import placesJson from "@/content/places.json";
import { appendGameEvent } from "./event-log";
import type { GameState } from "./types";

export interface PlaceDefinition {
  id: string;
  locationId: string;
  name: string;
  kind: string;
  services: string[];
  description: string;
}

export const PLACES = placesJson as PlaceDefinition[];

export function getPlacesAtLocation(locationId: string): PlaceDefinition[] {
  return PLACES.filter((place) => place.locationId === locationId);
}

export function getPlaceById(placeId: string): PlaceDefinition | undefined {
  return PLACES.find((place) => place.id === placeId);
}

export function getCurrentPlace(state: GameState): PlaceDefinition | null {
  if (!state.currentPlaceId) return null;
  const place = getPlaceById(state.currentPlaceId);
  return place?.locationId === state.locationId ? place : null;
}

export function enterPlace(state: GameState, placeId: string) {
  const place = getPlaceById(placeId);
  if (!place || place.locationId !== state.locationId) {
    const message = "Tempat tersebut tidak tersedia di lokasi ini.";
    return {
      state: appendGameEvent(state, "action-rejected", message),
      message,
      success: false,
    };
  }

  if ((state.status ?? "alive") !== "alive" || state.hero.hp <= 0 || state.combat) {
    const message = "Kondisimu tidak memungkinkan untuk memasuki tempat itu.";
    return {
      state: appendGameEvent(state, "action-rejected", message),
      message,
      success: false,
    };
  }

  const next = { ...state, currentPlaceId: place.id };
  const message = `Kau memasuki ${place.name}.`;
  return {
    state: appendGameEvent(next, "interaction", message),
    message,
    success: true,
  };
}
