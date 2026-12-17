import { appendGameEvent } from "./event-log";
import { performSkillCheck } from "./skill-check";
import type { Skill } from "./skill-check";
import type { Rng } from "./dice";
import type { GameState, WorldObjectStatus } from "./types";

export interface InteractionDefinition {
  id: string;
  objectId: string;
  locationId: string;
  name: string;
  skill: Skill;
  dc: number;
  requiredStatus: WorldObjectStatus;
  successStatus: WorldObjectStatus;
  successMessage: string;
  failureMessage: string;
}

export const INTERACTIONS: InteractionDefinition[] = [];

export function getAvailableInteractions(
  state: GameState,
): InteractionDefinition[] {
  return INTERACTIONS.filter((interaction) => {
    if (interaction.locationId !== state.locationId) return false;

    const object = state.worldObjects?.find(
      (item) => item.id === interaction.objectId,
    );

    return object?.status === interaction.requiredStatus;
  });
}

export function resolveInteraction(
  state: GameState,
  interaction: InteractionDefinition,
  rng: Rng = Math.random,
): {
  state: GameState;
  message: string;
  success: boolean;
  result: ReturnType<typeof performSkillCheck>["result"] | null;
} {
  const reject = (message: string) => ({
    state: appendGameEvent(state, "action-rejected", message),
    message,
    success: false,
    result: null,
  });

  if (state.hero.hp <= 0) {
    return reject("Karaktermu sudah tumbang.");
  }

  if (state.locationId !== interaction.locationId) {
    return reject("Interaksi ini tidak tersedia di lokasi sekarang.");
  }

  const objectIndex = (state.worldObjects ?? []).findIndex(
    (object) => object.id === interaction.objectId,
  );

  if (objectIndex === -1) {
    return reject("Objek tidak ditemukan.");
  }

  const object = state.worldObjects[objectIndex];

  if (object.locationId !== state.locationId) {
    return reject("Objek tidak berada di lokasi sekarang.");
  }

  if (object.status !== interaction.requiredStatus) {
    return reject("Kondisi objek tidak memungkinkan interaksi ini.");
  }

  const check = performSkillCheck(
    state,
    interaction.skill,
    interaction.dc,
    rng,
  );

  const success =
    check.result.outcome === "success" ||
    check.result.outcome === "critical-success";

  const message = success
    ? interaction.successMessage
    : interaction.failureMessage;

  let nextState = check.state;

  if (success) {
    const updatedObjects = [...nextState.worldObjects];

    updatedObjects[objectIndex] = {
      ...updatedObjects[objectIndex],
      status: interaction.successStatus,
    };

    nextState = {
      ...nextState,
      worldObjects: updatedObjects,
    };
  }

  nextState = appendGameEvent(
    nextState,
    "interaction",
    `${interaction.name}: ${message}`,
  );

  return {
    state: nextState,
    message,
    success,
    result: check.result,
  };
}

export function performInteraction(
  state: GameState,
  interactionId: string,
  rng: Rng = Math.random,
) {
  const interaction = INTERACTIONS.find((item) => item.id === interactionId);

  if (!interaction) {
    const message = "Interaksi tidak ditemukan.";

    return {
      state: appendGameEvent(state, "action-rejected", message),
      message,
      success: false,
      result: null,
    };
  }

  return resolveInteraction(state, interaction, rng);
}
