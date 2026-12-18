import { NextRequest, NextResponse } from "next/server";

import { MASTER_PROMPT } from "@/narrator/master-prompt";

import {
  ACTION_INTERPRETER_PROMPT,
  isValidInterpretedAction,
  validateInterpretedAction,
  type ActionInterpreterContext,
} from "@/narrator/action-interpreter";

import {
  normalizeNarratorResponse,
  type NarratorContext,
} from "@/narrator/types";

const GROQ_API_URL = "https://api.groq.com/openai/v1/chat/completions";

class GroqApiError extends Error {
  status: number;
  retryAfter: number;

  constructor(message: string, status: number, retryAfter = 0) {
    super(message);
    this.name = "GroqApiError";
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

function getApiConfig() {
  const apiKey = process.env.GROQ_API_KEY;
  const model = process.env.GROQ_MODEL;

  if (!apiKey || !model) {
    throw new Error("GROQ_API_KEY atau GROQ_MODEL belum diatur.");
  }

  return { apiKey, model };
}

function getRetrySeconds(errorText: string, headers: Headers): number {
  // Membaca pesan seperti:
  // Please try again in 11.085s
  const match = errorText.match(/try again in\s+([\d.]+)\s*s/i);

  if (match) {
    return Math.max(1, Math.ceil(Number(match[1])));
  }

  const retryHeader = headers.get("retry-after");

  if (retryHeader) {
    const seconds = Number(retryHeader);

    if (Number.isFinite(seconds) && seconds > 0) {
      return Math.ceil(seconds);
    }
  }

  return 15;
}

async function callGroq(
  systemPrompt: string,
  userContent: string,
  jsonMode = false,
  temperature = 0.5,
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
      temperature,
      messages: [
        {
          role: "system",
          content: systemPrompt,
        },
        {
          role: "user",
          content: userContent,
        },
      ],
      ...(jsonMode
        ? {
            response_format: {
              type: "json_object",
            },
          }
        : {}),
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();

    console.error("Groq API error:", errorText);

    if (response.status === 429) {
      const retryAfter = getRetrySeconds(errorText, response.headers);

      throw new GroqApiError("AI sedang sibuk.", 429, retryAfter);
    }

    throw new GroqApiError("Gagal menghubungi layanan AI.", response.status);
  }

  const data = await response.json();

  const content = data.choices?.[0]?.message?.content;

  if (typeof content !== "string" || !content.trim()) {
    throw new Error("AI tidak memberikan respons.");
  }

  return content.trim();
}

function isValidContext(value: unknown): value is NarratorContext {
  if (!value || typeof value !== "object") {
    return false;
  }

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
      name: object.name,
      locationId: object.locationId,
      status: object.status,
      description: "",
      availableActions: object.availableActions,
    })),

    npcs: context.npcs.map((npc) => ({
      id: npc.id,
      name: npc.name,
      role: npc.role,
      locationId: npc.locationId,
      availability: npc.availability,
      knowledge: [],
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

    // MODE DUNGEON MASTER
    if (mode === "narrate") {
      const narratorResult = await callGroq(
        MASTER_PROMPT,
        JSON.stringify(context),
        true,
        0.7,
      );

      let parsedResult: unknown;

      try {
        parsedResult = JSON.parse(narratorResult);
      } catch {
        return NextResponse.json(
          {
            error: "Format respons Dungeon Master tidak valid.",
          },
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
          {
            error: "Respons Dungeon Master gagal divalidasi.",
          },
          { status: 502 },
        );
      }

      return NextResponse.json(normalizedResult);
    }

    // MODE ACTION INTERPRETER
    const interpreterContext = buildInterpreterContext(context);

    const interpreterPrompt = ACTION_INTERPRETER_PROMPT.replace(
      "{{CONTEXT}}",
      JSON.stringify(interpreterContext),
    ).replace("{{PLAYER_INPUT}}", playerInput);

    const interpreterResult = await callGroq(
      interpreterPrompt,
      "Terjemahkan aksi pemain sesuai GAME CONTEXT. Keluarkan JSON valid saja.",
      true,
      0.2,
    );

    let parsedAction: unknown;

    try {
      parsedAction = JSON.parse(interpreterResult);
    } catch {
      console.error("INVALID ACTION JSON:", interpreterResult);

      return NextResponse.json(
        {
          error: "Format aksi dari Action Interpreter tidak valid.",
        },
        { status: 502 },
      );
    }

    if (!isValidInterpretedAction(parsedAction)) {
      console.error(
        "INVALID ACTION INTERPRETER RESPONSE:",
        JSON.stringify(parsedAction, null, 2),
      );

      return NextResponse.json(
        {
          error: "Aksi dari Action Interpreter gagal divalidasi.",
        },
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

    if (error instanceof GroqApiError) {
      const headers: HeadersInit = {};

      if (error.status === 429) {
        headers["Retry-After"] = String(error.retryAfter);
      }

      return NextResponse.json(
        {
          error: error.message,
          retryable: error.status === 429,
          retryAfter: error.retryAfter,
        },
        {
          status: error.status,
          headers,
        },
      );
    }

    return NextResponse.json(
      {
        error: "Terjadi kesalahan saat memproses aksi.",
      },
      { status: 500 },
    );
  }
}
