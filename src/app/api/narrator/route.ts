import { NextRequest, NextResponse } from "next/server";
import { MASTER_PROMPT } from "@/narrator/master-prompt";
import { INPUT_GUARD_PROMPT } from "@/narrator/input-guard";
import {
  ACTION_INTERPRETER_PROMPT,
  isValidInterpretedAction,
  validateInterpretedAction,
  type ActionInterpreterContext,
} from "@/narrator/action-interpreter";
import {
  normalizeNarratorResponse,
  type NarratorContext,
  type NarratorResponse,
} from "@/narrator/types";

const GROQ_API_URL = "https://api.groq.com/openai/v1/chat/completions";

function getApiConfig() {
  const apiKey = process.env.GROQ_API_KEY;
  const model = process.env.GROQ_MODEL;

  if (!apiKey || !model) {
    throw new Error("GROQ_API_KEY atau GROQ_MODEL belum diatur.");
  }

  return { apiKey, model };
}

async function callGroq(
  systemPrompt: string,
  userContent: string,
  jsonMode = false,
): Promise<string> {
  const { apiKey, model } = getApiConfig();

  const response = await fetch(GROQ_API_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.7,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userContent },
      ],
      ...(jsonMode ? { response_format: { type: "json_object" } } : {}),
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    console.error("Groq API error:", errorText);
    throw new Error("Gagal menghubungi layanan AI.");
  }

  const data = await response.json();
  const content = data.choices?.[0]?.message?.content;

  if (typeof content !== "string" || !content.trim()) {
    throw new Error("AI tidak memberikan respons.");
  }

  return content.trim();
}

function createOutWorldResponse(): NarratorResponse {
  return {
    narrative:
      "Sang Dungeon Master mengabaikan pertanyaan itu. Dunia petualangan masih menantimu. Tetaplah berfokus pada perjalananmu.",
    choices: [
      {
        id: "choice_1",
        label: "Lanjutkan perjalanan",
        intent: "continue_adventure",
      },
      {
        id: "choice_2",
        label: "Periksa sekitar",
        intent: "inspect_surroundings",
      },
      { id: "choice_3", label: "Bicara dengan NPC", intent: "talk_to_npc" },
      {
        id: "choice_4",
        label: "Periksa inventaris",
        intent: "check_inventory",
      },
      { id: "choice_5", label: "Jelajahi lokasi", intent: "explore_location" },
    ],
    needs_clarification: false,
    clarification: null,
  };
}

function isValidContext(value: unknown): value is NarratorContext {
  if (!value || typeof value !== "object") return false;

  const context = value as Record<string, unknown>;

  return (
    typeof context.playerInput === "string" &&
    typeof context.character === "object" &&
    context.character !== null &&
    typeof context.location === "object" &&
    context.location !== null
  );
}

function buildInterpreterContext(
  context: NarratorContext,
): ActionInterpreterContext {
  return {
    playerInput: context.playerInput,
    character: {
      name: context.character.name,
      heroClass: context.character.heroClass,
    },
    location: {
      id: context.location.id,
      name: context.location.name,
      connectedLocations: context.location.connectedLocations,
    },
    inventory: context.inventory.map((item) => ({
      id: item.id,
      qty: item.qty,
    })),
    worldObjects: context.worldObjects.map((object) => ({
      id: object.id,
      locationId: object.locationId,
      status: object.status,
    })),
  };
}

export async function POST(request: NextRequest) {
  try {
    const body: unknown = await request.json();

    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { error: "Format request tidak valid." },
        { status: 400 },
      );
    }

    const requestBody = body as Record<string, unknown>;
    const contextValue = requestBody.context;
    const mode = requestBody.mode;

    if (!isValidContext(contextValue)) {
      return NextResponse.json(
        { error: "Data karakter atau dunia tidak valid." },
        { status: 400 },
      );
    }

    const context = contextValue;
    const playerInput = context.playerInput.trim();

    if (!playerInput) {
      return NextResponse.json(
        { error: "Aksi pemain tidak boleh kosong." },
        { status: 400 },
      );
    }

    if (playerInput.length > 300) {
      return NextResponse.json(
        { error: "Aksi maksimal 300 karakter." },
        { status: 400 },
      );
    }

    // MODE NARRATE: AI hanya menceritakan hasil dari Engine.
    if (mode === "narrate") {
      const narratorResult = await callGroq(
        MASTER_PROMPT,
        JSON.stringify(context),
        true,
      );

      let parsedResult: unknown;

      try {
        parsedResult = JSON.parse(narratorResult);
      } catch {
        return NextResponse.json(
          { error: "Format respons Dungeon Master tidak valid." },
          { status: 502 },
        );
      }

      const normalizedResult = normalizeNarratorResponse(parsedResult);

      if (!normalizedResult) {
        console.error(
          "Invalid Dungeon Master response:",
          JSON.stringify(parsedResult),
        );

        return NextResponse.json(
          { error: "Respons Dungeon Master gagal divalidasi." },
          { status: 502 },
        );
      }

      return NextResponse.json(normalizedResult);
    }

    // TAHAP 1: INPUT GUARD
    const guardResult = await callGroq(INPUT_GUARD_PROMPT, playerInput);

    const classification = guardResult
      .replace(/["'`]/g, "")
      .trim()
      .toUpperCase();

    if (classification === "OUT_WORLD") {
      return NextResponse.json({
        outWorld: true,
        response: createOutWorldResponse(),
      });
    }

    if (classification !== "IN_WORLD") {
      return NextResponse.json(
        { error: "Input Guard memberikan hasil yang tidak valid." },
        { status: 502 },
      );
    }

    // TAHAP 2: ACTION INTERPRETER
    const interpreterContext = buildInterpreterContext(context);

    const interpreterPrompt = ACTION_INTERPRETER_PROMPT.replace(
      "{{CONTEXT}}",
      JSON.stringify(interpreterContext),
    ).replace("{{PLAYER_INPUT}}", playerInput);

    const interpreterResult = await callGroq(
      interpreterPrompt,
      "Terjemahkan aksi pemain sesuai GAME CONTEXT dan keluarkan JSON.",
      true,
    );

    let parsedAction: unknown;

    try {
      parsedAction = JSON.parse(interpreterResult);
    } catch {
      return NextResponse.json(
        { error: "Format aksi dari Action Interpreter tidak valid." },
        { status: 502 },
      );
    }

    if (!isValidInterpretedAction(parsedAction)) {
      return NextResponse.json(
        { error: "Aksi dari Action Interpreter gagal divalidasi." },
        { status: 502 },
      );
    }

    const validation = validateInterpretedAction(
      parsedAction,
      interpreterContext,
    );

    return NextResponse.json({
      outWorld: false,
      action: parsedAction,
      validation,
    });
  } catch (error) {
    console.error("Narrator API error:", error);

    return NextResponse.json(
      { error: "Terjadi kesalahan saat memproses aksi pemain." },
      { status: 500 },
    );
  }
}
