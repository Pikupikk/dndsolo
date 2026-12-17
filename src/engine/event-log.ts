import type {
  DiceCheckDetails,
  GameEvent,
  GameEventType,
  GameState,
} from "./types";

export function appendGameEvent(
  state: GameState,
  type: GameEventType,
  message: string,
  details?: DiceCheckDetails,
): GameState {
  const event: GameEvent = {
    time: state.time,
    locationId: state.locationId,
    type,
    message,
    ...(details ? { details } : {}),
  };

  return {
    ...state,
    events: [...(state.events ?? []), event],
  };
}

export function getRecentEvents(state: GameState, limit = 10): GameEvent[] {
  if (!Number.isInteger(limit) || limit <= 0) {
    return [];
  }

  return (state.events ?? []).slice(-limit);
}
