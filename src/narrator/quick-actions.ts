import type { InterpretedAction } from "./action-interpreter";
import type { NarratorContext } from "./types";

function normalize(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const SIMPLE_ACTIONS: Record<string, InterpretedAction> = {
  makan: { type: "eat" },
  minum: { type: "drink" },
  tidur: { type: "sleep" },
};

/**
 * Jalur cepat tanpa AI untuk perintah yang maknanya pasti:
 * "makan", "minum", "tidur", dan "pergi/kembali ke <lokasi>".
 * Mengembalikan null jika ragu, lalu input diteruskan ke Action Interpreter (AI).
 * Validasi sebenarnya tetap dilakukan Engine.
 */
export function quickInterpretAction(
  rawInput: string,
  context: NarratorContext,
): InterpretedAction | null {
  let input = normalize(rawInput);
  input = input.replace(/^(aku |saya |gue )?(ingin |mau |akan )?/, "");

  if (!input || input.split(" ").length > 6) return null;

  if (input in SIMPLE_ACTIONS) return SIMPLE_ACTIONS[input];

  const travel = input.match(
    /^(pergi|kembali|berangkat|menuju|jalan|pulang)( lagi)?( ke| menuju)? (.+)$/,
  );

  if (!travel) return null;

  const target = travel[4];

  if (target.length < 3) return null;

  const matches = context.location.connectedLocations.filter((location) => {
    if (location.id === context.location.id) return false;
    const name = normalize(location.name);
    return name === target || name.includes(target);
  });

  // Hanya jika tepat satu lokasi yang cocok; selain itu serahkan ke AI.
  if (matches.length !== 1) return null;

  return { type: "travel", targetLocationId: matches[0].id };
}
