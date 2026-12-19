"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { applyAction, type Action } from "@/engine/apply-action";
import { appendGameEvent } from "@/engine/event-log";
import {
  performCombatAction,
  rollInitiative,
  type CombatPlayerAction,
} from "@/engine/combat";
import {
  DEFAULT_MAX_DURABILITY,
  getDurability,
  getHeroArmorClass,
  getWeaponStats,
} from "@/engine/equipment-stats";
import { getResources, maxSpellSlots } from "@/engine/class-abilities";
import { xpProgress } from "@/engine/progression";
import { CLASSES, RACES } from "@/engine/character";
import { modifier } from "@/engine/dice";
import { clock, warnings } from "@/engine/survival";
import { getLocation } from "@/engine/travel";
import { buildNarratorContext } from "@/narrator/context-builder";
import type { NarratorChoice, NarratorResponse } from "@/narrator/types";
import { localSave } from "@/storage/local";
import { useGameStore } from "@/store/game-store";
import {
  equipItem,
  getItemDefinition,
  normalizeEquipment,
  unequipItem,
} from "@/engine/inventory";
import type { EquipmentSlot, ItemCategory } from "@/engine/types";
import { storySave } from "@/storage/story";
import type { InterpretedAction } from "@/narrator/action-interpreter";
import { useDiceStore } from "@/store/dice-store";
import { buyItem, getShopStock, sellItem, workInTown } from "@/engine/economy";
import { enterPlace, getCurrentPlace } from "@/engine/places";
import { quickInterpretAction } from "@/narrator/quick-actions";

type Tab = "cerita" | "map" | "tas" | "hero";

const button =
  "rounded-lg border border-zinc-700 px-3 py-3 text-left text-sm text-zinc-200 transition hover:border-amber-500 hover:text-amber-400";

const stats = [
  { key: "str", label: "Kekuatan" },
  { key: "dex", label: "Kelincahan" },
  { key: "con", label: "Daya tahan" },
  { key: "int", label: "Kecerdasan" },
  { key: "wis", label: "Kepekaan" },
  { key: "cha", label: "Karisma" },
] as const;

const inventoryCategories: {
  id: ItemCategory;
  label: string;
}[] = [
  { id: "consumable", label: "Consumables" },
  { id: "equipment", label: "Equipment" },
  { id: "material", label: "Crafting Materials" },
  { id: "currency", label: "Currency" },
  { id: "special", label: "Special Items" },
];

const equipmentSlots: { id: EquipmentSlot; label: string }[] = [
  { id: "head", label: "Head" },
  { id: "neck", label: "Neck" },
  { id: "body", label: "Body / Armor" },
  { id: "mainHand", label: "Main Hand" },
  { id: "offHand", label: "Off Hand" },
  { id: "hands", label: "Hands" },
  { id: "waist", label: "Waist" },
  { id: "legs", label: "Legs" },
  { id: "feet", label: "Feet" },
  { id: "ring1", label: "Ring 1" },
  { id: "ring2", label: "Ring 2" },
];

const AFTER_COMBAT_CHOICES: NarratorChoice[] = [
  {
    id: "after_combat_look",
    label: "Mengamati sekeliling",
    intent: "Aku mengamati sekelilingku setelah pertarungan.",
  },
  {
    id: "after_combat_check",
    label: "Memeriksa luka dan perlengkapan",
    intent: "Aku memeriksa lukaku dan perlengkapanku.",
  },
  {
    id: "after_combat_rest",
    label: "Mengatur napas sejenak",
    intent: "Aku mengatur napas dan beristirahat sejenak.",
  },
];

const tabs: { id: Tab; label: string; icon: string }[] = [
  { id: "cerita", label: "Cerita", icon: "▤" },
  { id: "map", label: "Map", icon: "▦" },
  { id: "tas", label: "Tas", icon: "▣" },
  { id: "hero", label: "Hero", icon: "♙" },
];

async function requestNarrator(
  body: Record<string, unknown>,
  maxRetries = 3,
): Promise<{ response: Response; data: Record<string, unknown> }> {
  let retries = 0;

  while (true) {
    let response: Response;

    try {
      response = await fetch("/api/narrator", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    } catch (networkError) {
      // Jaringan putus: coba lagi beberapa kali sebelum menyerah.
      if (retries >= maxRetries) throw networkError;
      retries += 1;
      await new Promise((resolve) => setTimeout(resolve, 2000 * retries));
      continue;
    }

    const data = (await response.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;

    const retryable = response.status === 429 || response.status >= 500;

    if (!retryable || retries >= maxRetries) {
      return { response, data };
    }

    if (response.status >= 500) {
      retries += 1;
      await new Promise((resolve) => setTimeout(resolve, 2000 * retries));
      continue;
    }

    const headerRetry = Number(response.headers.get("Retry-After"));
    const bodyRetry = Number(data.retryAfter);
    const retrySeconds =
      Number.isFinite(bodyRetry) && bodyRetry > 0
        ? bodyRetry
        : Number.isFinite(headerRetry) && headerRetry > 0
          ? headerRetry
          : 15;

    retries += 1;
    await new Promise((resolve) =>
      setTimeout(resolve, (retrySeconds + 1) * 1000),
    );
  }
}

function MapViewer() {
  const [scale, setScale] = useState(1);
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const mapContainerRef = useRef<HTMLDivElement>(null);

  const dragRef = useRef({
    active: false,
    x: 0,
    y: 0,
  });

  const lastTapRef = useRef<{
    time: number;
    x: number;
    y: number;
  } | null>(null);

  function zoom(amount: number) {
    setScale((current) => {
      const next = Math.min(3, Math.max(1, current + amount));

      if (next === 1) {
        setPosition({ x: 0, y: 0 });
      }

      return next;
    });
  }

  function startDrag(e: React.PointerEvent<HTMLDivElement>) {
    if (e.pointerType === "touch") {
      const now = Date.now();
      const previous = lastTapRef.current;

      const isDoubleTap =
        previous !== null &&
        now - previous.time < 300 &&
        Math.hypot(e.clientX - previous.x, e.clientY - previous.y) < 30;

      if (isDoubleTap) {
        lastTapRef.current = null;

        setScale((current) => {
          const next = current === 1 ? 2 : 1;

          if (next === 1) {
            setPosition({ x: 0, y: 0 });
          }

          return next;
        });

        dragRef.current.active = false;
        return;
      }

      lastTapRef.current = {
        time: now,
        x: e.clientX,
        y: e.clientY,
      };
    }

    if (scale <= 1) return;

    dragRef.current = {
      active: true,
      x: e.clientX - position.x,
      y: e.clientY - position.y,
    };

    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function moveDrag(e: React.PointerEvent<HTMLDivElement>) {
    if (!dragRef.current.active) return;

    setPosition({
      x: e.clientX - dragRef.current.x,
      y: e.clientY - dragRef.current.y,
    });
  }

  function stopDrag() {
    dragRef.current.active = false;
  }

  useEffect(() => {
    const element = mapContainerRef.current;
    if (!element) return;

    function handleWheel(event: WheelEvent) {
      event.preventDefault();

      setScale((current) => {
        const amount = event.deltaY < 0 ? 0.2 : -0.2;
        const next = Math.min(3, Math.max(1, current + amount));

        if (next === 1) {
          setPosition({ x: 0, y: 0 });
        }

        return next;
      });
    }

    element.addEventListener("wheel", handleWheel, { passive: false });

    return () => {
      element.removeEventListener("wheel", handleWheel);
    };
  }, []);

  function resetMap() {
    setScale(1);
    setPosition({ x: 0, y: 0 });
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div
        ref={mapContainerRef}
        className="relative min-h-0 flex-1 w-full overflow-hidden bg-zinc-900"
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onPointerUp={stopDrag}
        onPointerCancel={stopDrag}
        style={{ touchAction: "none" }}
      >
        <img
          src="/assets/maps/world-map.png"
          alt="Peta Dunia"
          draggable={false}
          className="absolute inset-0 h-full w-full select-none object-contain"
          style={{
            transform: `translate(${position.x}px, ${position.y}px) scale(${scale})`,
            transformOrigin: "center",
            transition: dragRef.current.active
              ? "none"
              : "transform 150ms ease",
          }}
        />
      </div>

      <div className="flex shrink-0 items-center justify-between">
        <p className="text-xs text-zinc-500">
          Zoom: {Math.round(scale * 100)}%
        </p>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => zoom(-0.25)}
            disabled={scale <= 1}
            className="h-9 w-10 rounded border border-zinc-700 text-lg disabled:opacity-30"
          >
            −
          </button>

          <button
            type="button"
            onClick={() => zoom(0.25)}
            disabled={scale >= 3}
            className="h-9 w-10 rounded border border-zinc-700 text-lg disabled:opacity-30"
          >
            +
          </button>

          <button
            type="button"
            onClick={resetMap}
            className="rounded border border-zinc-700 px-3 text-xs"
          >
            Reset
          </button>
        </div>
      </div>
    </div>
  );
}

export default function PlayPage() {
  const { game, setGame } = useGameStore();
  const setDiceRequest = useDiceStore((s) => s.setRequest);
  const [activeTab, setActiveTab] = useState<Tab>("cerita");
  const [log, setLog] = useState<string[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [narratorChoices, setNarratorChoices] = useState<NarratorChoice[]>([]);
  const [storyLoaded, setStoryLoaded] = useState(false);

  const introStartedRef = useRef(false);
  const actionLockRef = useRef(false);

  useEffect(() => {
    const savedStory = storySave.load();

    setLog(savedStory.log);
    setNarratorChoices(savedStory.choices);
    setStoryLoaded(true);

    setGame(localSave.load());
  }, [setGame]);

  useEffect(() => {
    if (!storyLoaded) return;

    storySave.save({
      log,
      choices: narratorChoices,
    });
  }, [log, narratorChoices, storyLoaded]);

  function saveCombatResult(result: {
    state: typeof game;
    message: string;
    ended: boolean;
  }) {
    if (!result.state) return;
    setGame(result.state);
    localSave.save(result.state);
    setLog([result.message]);
    // Setelah combat selesai dan karakter masih hidup, beri pilihan lanjutan
    // supaya pemain tidak buntu tanpa panggilan AI.
    const aliveAfterCombat =
      !result.state.combat &&
      (result.state.status ?? "alive") === "alive" &&
      result.state.hero.hp > 0;
    setNarratorChoices(aliveAfterCombat ? AFTER_COMBAT_CHOICES : []);
    // Permintaan dadu sudah terpakai; kalau dibiarkan, lemparan berikutnya
    // akan menjalankan ulang aksi lama dengan state yang sudah basi.
    setDiceRequest(null);
  }

  function runCombatAction(action: CombatPlayerAction) {
    if (!game || !game.combat || sending) return;
    const result = performCombatAction(game, action);
    saveCombatResult(result);
  }

  function requestCombatRoll(
    label: string,
    sides: 4 | 6 | 8 | 10 | 12 | 20,
    onRoll: (value: number, values?: number[]) => void,
    count = 1,
  ) {
    setDiceRequest({
      label,
      sides,
      count,
      locked: false,
      run: (value: number, values?: number[]) => {
        onRoll(value, values);
        return `${label}: ${value}`;
      },
    });
  }

  function requestInitiativeRoll() {
    if (!game?.combat || game.combat.turn !== "initiative") return;
    requestCombatRoll("Initiative", 20, (natural) => {
      saveCombatResult(rollInitiative(game, natural));
    });
  }

  function requestSecondWindRoll() {
    if (!game) return;
    if (game.combat) {
      if (game.combat.turn !== "player") return;
      requestCombatRoll("Second Wind", 10, (roll) => {
        runCombatAction({ type: "second-wind", roll });
      });
      return;
    }
    setDiceRequest({
      label: "Second Wind",
      sides: 10,
      locked: false,
      run: (value: number) => {
        const result = applyAction(game, { type: "second-wind", roll: value });
        setGame(result.state);
        localSave.save(result.state);
        setLog([result.message]);
        setDiceRequest(null);
        return result.message;
      },
    });
  }

  function requestAttackRoll() {
    if (!game?.combat) return;
    requestCombatRoll("Attack Roll", 20, (attackRoll) => {
      const damageDie = getWeaponStats(game).damageDie;
      const critical = attackRoll === 20;
      requestCombatRoll(
        critical ? "Critical Damage Roll" : "Damage Roll",
        damageDie,
        (_totalDamage, damageRolls) => {
          const result = performCombatAction(game, {
            type: "attack",
            attackRoll,
            damageRolls: damageRolls ?? [_totalDamage],
          });
          saveCombatResult(result);
        },
        critical ? 2 : 1,
      );
    });
  }

  function requestSkillRoll(skill: "athletics" | "stealth" | "arcana") {
    if (!game?.combat) return;
    requestCombatRoll(`${skill} Check`, 20, (checkRoll) => {
      if (skill !== "arcana") {
        runCombatAction({ type: "skill", skill, checkRoll });
        return;
      }
      requestCombatRoll("Arcana Damage", 6, (damageRoll, damageRolls) => {
        runCombatAction({
          type: "skill",
          skill,
          checkRoll,
          damageRoll,
          damageRolls,
        });
      });
    });
  }

  function requestFleeRoll() {
    if (!game?.combat) return;
    requestCombatRoll("Flee Check", 20, (checkRoll) => {
      runCombatAction({ type: "flee", checkRoll });
    });
  }

  async function sendAction(actionText: string) {
    const text = actionText.trim();

    if (!text || actionLockRef.current || !game) return;

    // Mengunci langsung, tidak menunggu React render.
    actionLockRef.current = true;
    setSending(true);

    try {
      // TAHAP 1: ACTION INTERPRETER
      const context = buildNarratorContext(game, text);

      // Jalur cepat tanpa AI untuk perintah sederhana (hemat limit Groq).
      const quickAction = quickInterpretAction(text, context);

      let action: InterpretedAction;
      let validation: { valid: boolean; message: string };

      if (quickAction) {
        action = quickAction;
        validation = { valid: true, message: "" };
      } else {
        const interpreterRequest = await requestNarrator({ context });
        const response = interpreterRequest.response;
        const data = interpreterRequest.data;

        if (!response.ok) {
          throw new Error("INTERPRETER_FAILED");
        }

        if (data.outWorld) {
          const result = data.response as NarratorResponse;

          setLog([result.narrative]);
          setNarratorChoices(result.choices);
          return;
        }

        action = data.action as InterpretedAction;
        validation = data.validation as {
          valid: boolean;
          message: string;
        };
      }

      if (!validation.valid) {
        setLog([validation.message]);
        return;
      }

      if (action.type === "unknown") {
        // Fallback: teruskan input asli ke Dungeon Master sebagai tindakan bebas.
      }

      // TAHAP 2: SIAPKAN GAME STATE
      let nextState = game;

      if (action.type === "enter-place") {
        const placeResult = enterPlace(game, action.placeId);
        nextState = placeResult.state;
        setGame(nextState);
        localSave.save(nextState);
        setLog([placeResult.message]);
      }

      if (
        action.type !== "explore" &&
        action.type !== "free" &&
        action.type !== "unknown" &&
        action.type !== "enter-place"
      ) {
        let engineAction: Action;

        switch (action.type) {
          case "travel":
            engineAction = {
              type: "travel",
              to: action.targetLocationId,
            };
            break;

          case "eat":
            engineAction = { type: "eat" };
            break;

          case "drink":
            engineAction = { type: "drink" };
            break;

          case "sleep":
            engineAction = { type: "sleep" };
            break;

          case "use-item":
            engineAction = {
              type: "use-item",
              itemId: action.itemId,
            };
            break;

          case "talk":
            engineAction = {
              type: "talk",
              targetId: action.targetId,
              message: action.message,
            };
            break;

          case "interact":
            engineAction = {
              type: "interact",
              objectId: action.objectId,
              verb: action.verb,
            };
            break;

          default:
            return;
        }

        // TAHAP 3: EKSEKUSI ENGINE
        const engineResult = applyAction(game, engineAction);

        nextState = engineResult.state;

        setGame(nextState);
        localSave.save(nextState);
        setLog([engineResult.message]);

        // Engine memulai combat (misalnya encounter saat perjalanan).
        // Narator tidak dipanggil: fakta combat dipegang engine, dan
        // panel combat mengambil alih sampai pertarungan selesai.
        if (nextState.combat) {
          setNarratorChoices([]);
          return;
        }
      }

      // Simpan maksud bebas pemain sebagai event agar Dungeon Master
      // dan NPC dapat menjaga kesinambungan interaksi pada giliran berikutnya.
      if (
        action.type === "free" ||
        action.type === "unknown" ||
        action.type === "explore"
      ) {
        nextState = appendGameEvent(
          nextState,
          "interaction",
          `${game.hero.name}: ${text}`,
        );
        setGame(nextState);
        localSave.save(nextState);
      }

      // TAHAP 4: DUNGEON MASTER
      const updatedContext = buildNarratorContext(nextState, text);

      const narratorRequest = await requestNarrator({
        mode: "narrate",
        context: updatedContext,
      });

      const narratorResponse = narratorRequest.response;
      const narratorData = narratorRequest.data;

      if (!narratorResponse.ok) {
        throw new Error("NARRATOR_FAILED");
      }

      const narratorResult = narratorData as unknown as NarratorResponse;

      // Simpan ucapan NPC yang benar-benar berasal dari NPC terdaftar ke event log.
      // Event ini menjadi memori percakapan untuk giliran berikutnya.
      for (const segment of narratorResult.segments) {
        if (segment.type === "dialogue") {
          nextState = appendGameEvent(
            nextState,
            "talk",
            `${segment.speaker}: ${segment.text}`,
          );
        }
      }

      if (
        narratorResult.segments.some((segment) => segment.type === "dialogue")
      ) {
        setGame(nextState);
        localSave.save(nextState);
      }

      // Simpan segmen untuk ditampilkan.
      setLog(
        narratorResult.segments.map((segment) => {
          if (segment.type === "dialogue") {
            return `${segment.speaker}\n${segment.text}`;
          }

          return segment.text;
        }),
      );

      setNarratorChoices(narratorResult.choices);
    } catch (error) {
      console.error("Game action error:", error);
      // Pilihan sebelumnya dibiarkan agar pemain tidak buntu.
      setLog([
        "Dungeon Master sedang mengalami gangguan (koneksi atau AI sedang penuh). Tunggu sekitar satu menit, lalu kirim aksimu sekali lagi.",
      ]);
    } finally {
      actionLockRef.current = false;
      setSending(false);
    }
  }

  useEffect(() => {
    if (!game || !storyLoaded || introStartedRef.current) return;
    const shouldStart = localStorage.getItem("dndsolo-start-intro");

    if (shouldStart !== "1") return;

    introStartedRef.current = true;
    localStorage.removeItem("dndsolo-start-intro");

    void sendAction(
      "Aku mengamati keadaan di sekitarku dan mencoba memahami mengapa aku berada di Desa Hilir.",
    );
  }, [game, storyLoaded]);

  // DEATH SAVING THROW - INTEGRASI D20
  useEffect(() => {
    if (
      !game ||
      game.combat ||
      (game.status ?? (game.hero.hp <= 0 ? "dying" : "alive")) !== "dying"
    ) {
      setDiceRequest(null);
      return;
    }

    setDiceRequest({
      label: "Death Saving Throw",
      sides: 20,
      locked: false,

      run: (value: number) => {
        const result = applyAction(game, {
          type: "death-save",
          roll: value,
        });

        setGame(result.state);
        localSave.save(result.state);
        setLog([`Hasil D20: ${value}. ${result.message}`]);

        return result.message;
      },
    });

    return () => {
      setDiceRequest(null);
    };
  }, [game, setGame, setDiceRequest]);

  // Hook harus dipanggil pada setiap render, termasuk saat game belum dimuat.
  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  if (!game) {
    return (
      <main className="min-h-screen bg-zinc-950 p-5 text-zinc-100">
        <p>
          Belum ada karakter.{" "}
          <Link href="/create" className="text-amber-400 underline">
            Buat dulu
          </Link>
          .
        </p>
      </main>
    );
  }

  const { hero, survival } = game;
  const resources = getResources(game);
  const maxSlots = maxSpellSlots(hero.heroClass, hero.level);
  const progress = xpProgress(game);
  const weapon = getWeaponStats(game);
  const weaponName = weapon.id ? (getItemDefinition(weapon.id)?.name ?? weapon.id) : null;
  const characterStatus = game.status ?? (hero.hp <= 0 ? "dying" : "alive");

  const deathSaving = game.deathSaving ?? {
    successes: 0,
    failures: 0,
    stableUntil: null,
  };

  const recoveryHours =
    deathSaving.stableUntil !== null
      ? Math.max(0, Math.ceil((deathSaving.stableUntil - game.time) / 60))
      : 0;
  const equipment = normalizeEquipment(hero.equipment);

  const location = getLocation(game.locationId);

  function showToast(message: string) {
    setToastMessage(message);

    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, 2800);
  }

  function addLog(text: string) {
    setLog([text]);
  }

  function act(action: Action) {
    const result = applyAction(game!, action);

    setGame(result.state);
    localSave.save(result.state);

    // Pemakaian consumable dari tab Tas hanya memberi notifikasi,
    // tidak menambahkan pesan ke riwayat Cerita.
    if (action.type === "use-item") {
      const eventType = result.state.events.at(-1)?.type;
      showToast(result.message);
      if (eventType === "use-item") return;
      return;
    }

    addLog(result.message);
  }

  function handleEconomyResult(result: {
    state: typeof game;
    message: string;
  }) {
    if (!result.state) return;
    setGame(result.state);
    localSave.save(result.state);
    addLog(result.message);
  }

  function handleBuy(itemId: string) {
    if (!game) return;
    handleEconomyResult(buyItem(game, itemId));
  }

  function handleSell(itemId: string) {
    if (!game) return;
    handleEconomyResult(sellItem(game, itemId));
  }

  function handleTownWork() {
    if (!game) return;
    handleEconomyResult(workInTown(game));
  }

  function handleEquip(itemId: string) {
    if (game?.combat) {
      showToast("Tidak bisa berganti perlengkapan saat bertarung.");
      return;
    }

    const safeGame = {
      ...game!,
      hero: {
        ...game!.hero,
        equipment,
      },
    };

    const nextGame = equipItem(safeGame, itemId);

    setGame(nextGame);
    localSave.save(nextGame);
  }

  function handleUnequip(slot: EquipmentSlot) {
    if (game?.combat) {
      showToast("Tidak bisa berganti perlengkapan saat bertarung.");
      return;
    }

    const safeGame = {
      ...game!,
      hero: {
        ...game!.hero,
        equipment,
      },
    };

    const nextGame = unequipItem(safeGame, slot);

    setGame(nextGame);
    localSave.save(nextGame);
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();

    const text = input.trim();

    if (!text || sending) return;

    setInput("");
    await sendAction(text);
  }

  return (
    <main className="min-h-screen w-full bg-zinc-950 text-zinc-100">
      <div className="w-full px-4 pt-5 pb-28 sm:px-6">
        {/* TAB CERITA */}
        {activeTab === "cerita" && (
          <>
            <section className="border-b border-zinc-800 py-5">
              <h2 className="mb-1 font-semibold text-amber-400">
                {location.name}
              </h2>
              {getCurrentPlace(game) ? (
                <p className="mb-3 text-xs text-zinc-500">
                  {getCurrentPlace(game)?.name}
                </p>
              ) : null}

              <div className="space-y-4">
                {log.length === 0 ? (
                  <p className="text-sm leading-7 text-zinc-300">
                    {sending
                      ? "Dungeon Master sedang menyiapkan petualanganmu..."
                      : `Kau berada di ${location.name}.`}
                  </p>
                ) : (
                  log.map((line, index) => {
                    const separator = line.indexOf("\n");

                    if (separator >= 0) {
                      const speaker = line.slice(0, separator);
                      const dialogue = line.slice(separator + 1);

                      return (
                        <div
                          key={index}
                          className="space-y-2 border-l-2 border-amber-700 pl-3"
                        >
                          <p className="text-sm font-semibold text-amber-400">
                            {speaker}
                          </p>
                          <p className="whitespace-pre-wrap text-sm leading-7 text-zinc-300">
                            {dialogue}
                          </p>
                        </div>
                      );
                    }

                    return (
                      <p
                        key={index}
                        className="whitespace-pre-wrap text-sm leading-7 text-zinc-300"
                      >
                        {line}
                      </p>
                    );
                  })
                )}

                {sending && (
                  <div
                    className="flex items-center gap-3 py-3"
                    role="status"
                    aria-live="polite"
                  >
                    <div className="h-4 w-4 animate-spin rounded-full border-2 border-zinc-700 border-t-amber-400" />
                    <div>
                      <p className="text-sm text-amber-400">
                        Dungeon Master sedang menyusun cerita...
                      </p>
                      <p className="mt-1 text-xs text-zinc-500">
                        Petualanganmu akan segera berlanjut.
                      </p>
                    </div>
                  </div>
                )}

                <p className="text-xs text-zinc-500">{clock(game.time)}</p>

                {warnings(game).map((warning) => (
                  <p key={warning} className="text-sm text-red-400">
                    {warning}
                  </p>
                ))}
              </div>
            </section>

            {game.combat ? (
              <section className="space-y-4 border-b border-zinc-800 py-5">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-xs uppercase tracking-wide text-red-400">
                      Combat
                    </p>
                    <h3 className="font-semibold text-zinc-100">
                      {game.combat.enemy.name}
                    </h3>
                    <p className="text-xs text-zinc-400">
                      Round {game.combat.round} · AC musuh{" "}
                      {game.combat.enemy.armorClass} · AC-mu{" "}
                      {getHeroArmorClass(game, game.combat.playerDefending)}
                    </p>
                  </div>
                  <p className="text-sm font-semibold text-red-300">
                    HP {game.combat.enemy.hp}/{game.combat.enemy.maxHp}
                  </p>
                </div>
                <div className="h-2 overflow-hidden rounded bg-zinc-800">
                  <div
                    className="h-full bg-red-600"
                    style={{
                      width: `${Math.max(0, (game.combat.enemy.hp / game.combat.enemy.maxHp) * 100)}%`,
                    }}
                  />
                </div>
                <p className="text-xs text-zinc-400">
                  {game.combat.turn === "initiative"
                    ? "Lempar d20 untuk menentukan siapa bergerak lebih dulu."
                    : game.combat.turn === "player"
                      ? "Giliranmu."
                      : "Giliran musuh."}
                  {game.combat.playerDefending ? " Posisi bertahan aktif." : ""}
                  {game.combat.enemyStunned ? " Musuh terkena stun." : ""}
                </p>
                {weaponName && (
                  <p
                    className={`text-xs ${weapon.broken ? "text-red-400" : "text-zinc-500"}`}
                  >
                    {weaponName}:{" "}
                    {weapon.broken
                      ? "rusak (bertarung tangan kosong)"
                      : `${getDurability(game, weapon.id!)}/${DEFAULT_MAX_DURABILITY}`}
                  </p>
                )}
                {game.combat.turn === "initiative" && (
                  <button
                    type="button"
                    onClick={requestInitiativeRoll}
                    className={button}
                  >
                    Lempar Inisiatif (d20)
                  </button>
                )}
                {game.combat.turn === "player" && (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={requestAttackRoll}
                      className={button}
                    >
                      Attack
                    </button>
                    <button
                      type="button"
                      onClick={() => runCombatAction({ type: "defend" })}
                      className={button}
                    >
                      Defend
                    </button>
                    <button
                      type="button"
                      disabled={hero.heroClass === "mage" && resources.spellSlots <= 0}
                      onClick={() =>
                        requestSkillRoll(
                          game.hero.heroClass === "fighter"
                            ? "athletics"
                            : game.hero.heroClass === "rogue"
                              ? "stealth"
                              : "arcana",
                        )
                      }
                      className={`${button} disabled:opacity-40`}
                    >
                      Skill (
                      {game.hero.heroClass === "fighter"
                        ? "Athletics"
                        : game.hero.heroClass === "rogue"
                          ? "Stealth"
                          : `Arcana · ${resources.spellSlots}/${maxSlots}`}
                      )
                    </button>
                    <button
                      type="button"
                      onClick={requestFleeRoll}
                      className={button}
                    >
                      Flee
                    </button>
                    {hero.heroClass === "fighter" && (
                      <button
                        type="button"
                        disabled={
                          !resources.secondWindAvailable ||
                          hero.hp >= hero.maxHp
                        }
                        onClick={requestSecondWindRoll}
                        className={`${button} disabled:opacity-40`}
                      >
                        Second Wind (d10)
                      </button>
                    )}
                  </div>
                )}
                {game.combat.turn === "player" &&
                  game.inventory.some((entry) => {
                    const definition = getItemDefinition(entry.id);
                    return (
                      entry.qty > 0 &&
                      definition?.use?.kind === "restore_hp" &&
                      game.hero.hp < game.hero.maxHp
                    );
                  }) && (
                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-zinc-400">
                        Item pemulihan
                      </p>
                      {game.inventory
                        .filter((entry) => {
                          const definition = getItemDefinition(entry.id);
                          return (
                            entry.qty > 0 &&
                            definition?.use?.kind === "restore_hp" &&
                            game.hero.hp < game.hero.maxHp
                          );
                        })
                        .map((entry) => (
                          <button
                            key={entry.id}
                            type="button"
                            onClick={() =>
                              runCombatAction({
                                type: "item",
                                itemId: entry.id,
                              })
                            }
                            className={`${button} w-full`}
                          >
                            Gunakan{" "}
                            {getItemDefinition(entry.id)?.name ?? entry.id} ×
                            {entry.qty}
                          </button>
                        ))}
                    </div>
                  )}
                <p className="text-xs text-amber-400">
                  Gunakan tombol dadu di kanan bawah untuk lemparan yang
                  diminta.
                </p>
              </section>
            ) : null}

            {!game.combat &&
              game.locationId === "kota-ambar" &&
              game.currentPlaceId === "market" &&
              characterStatus === "alive" && (
                <section className="space-y-3 border-b border-zinc-800 py-5">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-sm font-semibold text-zinc-300">
                        Pasar Kota Ambar
                      </h3>
                      <p className="mt-1 text-xs text-zinc-500">
                        Beli perlengkapan dan kebutuhan perjalanan.
                      </p>
                    </div>
                    <p className="text-sm font-semibold text-amber-400">
                      {game.gold} gp
                    </p>
                  </div>
                  <div className="grid grid-cols-1 gap-2">
                    {getShopStock().map(({ definition, buyPrice }) => (
                      <div
                        key={definition.id}
                        className="flex items-center gap-3 rounded-lg border border-zinc-800 p-3"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="text-sm text-zinc-200">
                            {definition.name}
                          </p>
                          <p className="text-xs text-zinc-500">
                            {definition.description}
                          </p>
                          <p className="mt-1 text-xs text-amber-400">
                            {buyPrice} gp
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={sending || game.gold < buyPrice}
                          onClick={() => handleBuy(definition.id)}
                          className="rounded border border-amber-700 px-3 py-2 text-xs text-amber-400 hover:bg-amber-500/10 disabled:opacity-40"
                        >
                          Beli
                        </button>
                      </div>
                    ))}
                  </div>
                  <div className="rounded-lg border border-zinc-800 p-3">
                    <p className="text-sm font-medium text-zinc-200">
                      Pekerjaan harian
                    </p>
                    <p className="mt-1 text-xs text-zinc-500">
                      Bekerja selama 4 jam dan menerima 8 gp. Waktu dan
                      kebutuhan karakter tetap berjalan.
                    </p>
                    <button
                      type="button"
                      disabled={sending}
                      onClick={handleTownWork}
                      className="mt-3 rounded border border-zinc-700 px-3 py-2 text-xs text-zinc-200 hover:border-amber-500 disabled:opacity-40"
                    >
                      Ambil pekerjaan · 8 gp
                    </button>
                  </div>
                </section>
              )}

            <section className="space-y-3 py-5">
              <h3 className="text-sm font-semibold text-zinc-300">Aksi</h3>

              {!game.combat && narratorChoices.length > 0 && (
                <div className="grid grid-cols-1 gap-2">
                  {narratorChoices.map((choice) => (
                    <button
                      key={choice.id}
                      type="button"
                      disabled={sending || hero.hp <= 0}
                      onClick={() => sendAction(choice.label)}
                      className={`${button} disabled:opacity-40`}
                    >
                      {choice.label}
                    </button>
                  ))}
                </div>
              )}

              {characterStatus === "dying" ? (
                <div className="space-y-4 rounded-lg border border-red-900 bg-red-950/20 p-4">
                  <h3 className="font-semibold text-red-400">
                    Karaktermu sedang sekarat
                  </h3>

                  <p className="text-sm leading-6 text-zinc-300">
                    Lakukan Death Saving Throw untuk menentukan nasib
                    karaktermu. Setiap lemparan memajukan waktu permainan satu
                    jam.
                  </p>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="rounded border border-zinc-800 p-3">
                      <p className="text-xs text-zinc-500">Keberhasilan</p>
                      <p className="text-xl font-semibold text-green-400">
                        {deathSaving.successes}/3
                      </p>
                    </div>

                    <div className="rounded border border-zinc-800 p-3">
                      <p className="text-xs text-zinc-500">Kegagalan</p>
                      <p className="text-xl font-semibold text-red-400">
                        {deathSaving.failures}/3
                      </p>
                    </div>
                  </div>
                  <p className="text-sm text-amber-400">
                    Buka menu dadu dan pilih D20 untuk melakukan Death Saving
                    Throw.
                  </p>
                </div>
              ) : characterStatus === "stable" ? (
                <div className="space-y-4 rounded-lg border border-amber-900 bg-amber-950/20 p-4">
                  <h3 className="font-semibold text-amber-400">
                    Karaktermu stabil
                  </h3>

                  <p className="text-sm leading-6 text-zinc-300">
                    Karaktermu tidak sadar, tetapi sudah melewati kondisi
                    kritis. Tunggu sampai proses pemulihan selesai.
                  </p>

                  <p className="text-sm text-zinc-400">
                    Perkiraan waktu pemulihan: {recoveryHours} jam
                  </p>

                  <button
                    type="button"
                    onClick={() => act({ type: "wait-recovery" })}
                    disabled={sending}
                    className="w-full rounded-lg bg-amber-600 px-4 py-3 text-sm font-bold text-black hover:bg-amber-500 disabled:opacity-40"
                  >
                    Tunggu pemulihan
                  </button>
                </div>
              ) : characterStatus === "dead" ? (
                <div className="space-y-3">
                  <h3 className="font-semibold text-red-500">
                    Karaktermu meninggal permanen
                  </h3>

                  <p className="text-sm text-zinc-400">
                    Tiga kegagalan Death Saving Throw telah tercapai. Perjalanan
                    karakter ini berakhir.
                  </p>

                  <Link
                    href="/create"
                    className="inline-block rounded-lg bg-amber-600 px-4 py-3 text-sm font-bold text-black hover:bg-amber-500"
                  >
                    Buat karakter baru
                  </Link>
                </div>
              ) : game.combat ? (
                <p className="text-sm text-zinc-500">
                  Aksi bebas dinonaktifkan selama pertarungan. Selesaikan combat
                  atau melarikan diri.
                </p>
              ) : (
                <form onSubmit={send} className="flex gap-2 pt-2">
                  <input
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    maxLength={300}
                    disabled={sending}
                    placeholder="Ketik aksi mis: Leo mencari kedai"
                    className="min-w-0 flex-1 rounded-lg border border-zinc-700 bg-transparent px-3 py-3 text-sm outline-none placeholder:text-zinc-600 focus:border-amber-500"
                  />

                  <button
                    type="submit"
                    disabled={sending || !input.trim()}
                    className="rounded-lg bg-amber-600 px-4 text-sm font-bold text-black hover:bg-amber-500 disabled:opacity-40"
                  >
                    {sending ? "..." : "Kirim"}
                  </button>
                </form>
              )}
            </section>
          </>
        )}

        {/* TAB MAP */}
        {activeTab === "map" && (
          <section className="fixed inset-x-0 top-0 bottom-[100px] z-30 flex flex-col bg-zinc-950 px-4 pt-5">
            <h2 className="mb-3 shrink-0 font-semibold text-amber-400">Map</h2>

            <div className="min-h-0 flex-1 pb-3">
              <MapViewer />
            </div>
          </section>
        )}

        {/* TAB TAS */}
        {activeTab === "tas" && (
          <section className="space-y-5 py-5">
            <div>
              <h2 className="font-semibold text-amber-400">Tas</h2>
              <p className="mt-1 text-xs text-zinc-500">
                Barang yang sedang dibawa
              </p>
            </div>

            {inventoryCategories.map((category) => {
              const items =
                category.id === "currency"
                  ? []
                  : game.inventory.filter(
                      (item) =>
                        getItemDefinition(item.id)?.category === category.id,
                    );

              return (
                <section
                  key={category.id}
                  className="border-b border-zinc-800 pb-4"
                >
                  <h3 className="mb-3 text-sm font-semibold text-zinc-300">
                    {category.label}
                  </h3>

                  {category.id === "currency" ? (
                    <div className="flex items-center gap-3 rounded-lg border border-zinc-800 bg-zinc-900/60 p-3">
                      <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-md border border-zinc-700 bg-zinc-950">
                        <img
                          src="/assets/items/gold-coin-pouch.png"
                          alt="Gold"
                          className="h-full w-full object-contain"
                          loading="lazy"
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-zinc-100">
                          Gold
                        </p>
                        <p className="mt-1 text-xs text-zinc-500">Mata uang</p>
                      </div>
                      <p className="shrink-0 text-sm font-semibold text-amber-400">
                        {game.gold} gp
                      </p>
                    </div>
                  ) : items.length === 0 ? (
                    <p className="text-xs text-zinc-600">Belum ada barang.</p>
                  ) : (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {items.map((item, index) => {
                        const definition = getItemDefinition(item.id);

                        if (!definition) return null;

                        return (
                          <div
                            key={`${item.id}-${index}`}
                            className="flex min-w-0 items-center gap-3 rounded-lg border border-zinc-800 bg-zinc-900/60 p-3"
                          >
                            <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-md border border-zinc-700 bg-zinc-950">
                              {definition.image ? (
                                <img
                                  src={definition.image}
                                  alt={definition.name}
                                  className="h-full w-full object-contain p-1"
                                  loading="lazy"
                                />
                              ) : (
                                <div className="flex h-full w-full items-center justify-center text-xs text-zinc-600">
                                  No image
                                </div>
                              )}
                              {item.qty > 1 && (
                                <span className="absolute bottom-1 right-1 rounded bg-black/80 px-1.5 py-0.5 text-[10px] font-semibold text-zinc-200">
                                  x{item.qty}
                                </span>
                              )}
                            </div>

                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-medium text-zinc-100">
                                {definition.name}
                              </p>
                              <p className="mt-1 text-xs leading-relaxed text-zinc-500">
                                {definition.description}
                              </p>

                              <div className="mt-2 flex flex-wrap gap-2">
                                {definition.category === "consumable" && (
                                  <button
                                    type="button"
                                    disabled={sending}
                                    onClick={() =>
                                      act({
                                        type: "use-item",
                                        itemId: item.id,
                                      })
                                    }
                                    className="rounded border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300 hover:border-amber-500 hover:text-amber-400 disabled:opacity-40"
                                  >
                                    Gunakan
                                  </button>
                                )}

                                {definition.slot && (
                                  <button
                                    type="button"
                                    disabled={sending}
                                    onClick={() => handleEquip(item.id)}
                                    className="rounded border border-amber-700 px-3 py-1.5 text-xs text-amber-400 hover:bg-amber-500/10 disabled:opacity-40"
                                  >
                                    Equip
                                  </button>
                                )}
                                {game.locationId === "kota-ambar" &&
                                  game.currentPlaceId === "market" &&
                                  (definition.value ?? 0) > 0 &&
                                  definition.category !== "special" &&
                                  definition.category !== "currency" && (
                                    <button
                                      type="button"
                                      disabled={sending}
                                      onClick={() => handleSell(item.id)}
                                      className="rounded border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300 hover:border-amber-500 hover:text-amber-400 disabled:opacity-40"
                                    >
                                      Jual 1 ·{" "}
                                      {Math.max(
                                        1,
                                        Math.floor(
                                          (definition.value ?? 0) * 0.5,
                                        ),
                                      )}{" "}
                                      gp
                                    </button>
                                  )}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              );
            })}

            <p className="text-xs text-zinc-600">
              Equipment yang dipasang dapat dilihat dan dilepas melalui tab
              Hero.
            </p>
          </section>
        )}

        {/* TAB HERO */}
        {activeTab === "hero" && (
          <section className="space-y-5 py-4">
            <div className="overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900">
              <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-3">
                <div>
                  <p className="text-xs uppercase tracking-[0.18em] text-amber-500">
                    Character
                  </p>
                  <h2 className="mt-1 text-lg font-semibold text-zinc-100">
                    {hero.name}
                  </h2>
                  <p className="text-xs text-zinc-400">
                    Level {hero.level} · {RACES[hero.race].label} ·{" "}
                    {CLASSES[hero.heroClass].label}
                  </p>
                </div>
                <div className="rounded-md border border-amber-800/70 px-3 py-2 text-center">
                  <p className="text-[10px] uppercase tracking-wider text-zinc-500">
                    Gold
                  </p>
                  <p className="text-sm font-semibold text-amber-400">
                    {game.gold} gp
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-[1fr_1.1fr_1fr] items-center gap-2 px-3 py-4">
                <div className="space-y-2">
                  {equipmentSlots.slice(0, 5).map(({ id, label }) => {
                    const itemId = equipment[id];
                    const item = itemId ? getItemDefinition(itemId) : undefined;
                    return (
                      <div
                        key={id}
                        className="min-w-0 rounded-lg border border-zinc-700 bg-zinc-950 p-2 text-center"
                      >
                        <p className="truncate text-[10px] text-zinc-500">
                          {label}
                        </p>
                        <div className="mx-auto mt-1 flex h-11 w-11 items-center justify-center overflow-hidden rounded border border-zinc-800 bg-zinc-900">
                          {item?.image ? (
                            <img
                              src={item.image}
                              alt={item.name}
                              className="h-full w-full object-contain"
                              onError={(e) => {
                                e.currentTarget.style.display = "none";
                              }}
                            />
                          ) : (
                            <span className="text-xs text-zinc-600">—</span>
                          )}
                        </div>
                        <p className="mt-1 truncate text-[10px] text-zinc-300">
                          {item?.name ?? "Kosong"}
                        </p>
                        {itemId && (
                          <button
                            type="button"
                            disabled={sending}
                            onClick={() => handleUnequip(id)}
                            className="mt-1 text-[10px] text-amber-500 disabled:opacity-40"
                          >
                            Unequip
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="flex flex-col items-center justify-center">
                  <div className="flex h-48 w-full items-center justify-center overflow-hidden rounded-lg border border-zinc-700 bg-zinc-950">
                    <img
                      src={`/assets/characters/${hero.race}.png`}
                      alt={`${RACES[hero.race].label} ${CLASSES[hero.heroClass].label}`}
                      className="h-full w-full object-contain"
                    />
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <img
                      src={`/assets/characters/${hero.heroClass}.png`}
                      alt={CLASSES[hero.heroClass].label}
                      className="h-8 w-8 rounded border border-zinc-700 object-contain"
                    />
                    <span className="text-[10px] text-zinc-400">
                      {CLASSES[hero.heroClass].label}
                    </span>
                  </div>
                </div>

                <div className="space-y-2">
                  {equipmentSlots.slice(5).map(({ id, label }) => {
                    const itemId = equipment[id];
                    const item = itemId ? getItemDefinition(itemId) : undefined;
                    return (
                      <div
                        key={id}
                        className="min-w-0 rounded-lg border border-zinc-700 bg-zinc-950 p-2 text-center"
                      >
                        <p className="truncate text-[10px] text-zinc-500">
                          {label}
                        </p>
                        <div className="mx-auto mt-1 flex h-11 w-11 items-center justify-center overflow-hidden rounded border border-zinc-800 bg-zinc-900">
                          {item?.image ? (
                            <img
                              src={item.image}
                              alt={item.name}
                              className="h-full w-full object-contain"
                              onError={(e) => {
                                e.currentTarget.style.display = "none";
                              }}
                            />
                          ) : (
                            <span className="text-xs text-zinc-600">—</span>
                          )}
                        </div>
                        <p className="mt-1 truncate text-[10px] text-zinc-300">
                          {item?.name ?? "Kosong"}
                        </p>
                        {itemId && (
                          <button
                            type="button"
                            disabled={sending}
                            onClick={() => handleUnequip(id)}
                            className="mt-1 text-[10px] text-amber-500 disabled:opacity-40"
                          >
                            Unequip
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="border-t border-zinc-800 px-4 py-3">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    Health
                  </span>
                  <span className="text-sm font-semibold tabular-nums text-red-400">
                    {hero.hp} / {hero.maxHp} HP
                  </span>
                </div>
                <div
                  className="h-2.5 overflow-hidden rounded-full bg-zinc-800"
                  role="progressbar"
                  aria-label="Health Points"
                  aria-valuemin={0}
                  aria-valuemax={hero.maxHp}
                  aria-valuenow={Math.max(0, Math.min(hero.maxHp, hero.hp))}
                >
                  <div
                    className="h-full rounded-full bg-red-600 transition-all duration-300"
                    style={{
                      width: `${hero.maxHp > 0 ? Math.max(0, Math.min(100, (hero.hp / hero.maxHp) * 100)) : 0}%`,
                    }}
                  />
                </div>
              </div>
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold uppercase tracking-wider text-zinc-300">
                  Inventory
                </h3>
                <span className="text-xs text-zinc-500">
                  {game.inventory.reduce((sum, item) => sum + item.qty, 0)}{" "}
                  items
                </span>
              </div>
              {game.inventory.length === 0 ? (
                <p className="rounded-lg border border-zinc-800 p-4 text-sm text-zinc-500">
                  Inventory kosong.
                </p>
              ) : (
                <div className="grid grid-cols-4 gap-2 sm:grid-cols-5">
                  {game.inventory.map((item, index) => {
                    const definition = getItemDefinition(item.id);
                    if (!definition) return null;
                    const canEquip = Boolean(definition.slot);
                    return (
                      <div
                        key={`${item.id}-${index}`}
                        className="min-w-0 rounded-lg border border-zinc-800 bg-zinc-900 p-2"
                      >
                        <div className="relative flex aspect-square items-center justify-center overflow-hidden rounded-md border border-zinc-700 bg-zinc-950">
                          <span className="absolute text-lg font-semibold text-zinc-700">
                            {definition.name.slice(0, 2).toUpperCase()}
                          </span>
                          {definition.image && (
                            <img
                              src={definition.image}
                              alt={definition.name}
                              className="relative z-10 h-full w-full object-contain"
                              onError={(e) => {
                                e.currentTarget.style.display = "none";
                              }}
                            />
                          )}
                          {item.qty > 1 && (
                            <span className="absolute bottom-1 right-1 z-20 rounded bg-black/80 px-1.5 py-0.5 text-[10px] text-white">
                              ×{item.qty}
                            </span>
                          )}
                        </div>
                        <p className="mt-2 line-clamp-2 min-h-8 text-[11px] leading-4 text-zinc-200">
                          {definition.name}
                        </p>
                        {canEquip && (
                          <button
                            type="button"
                            disabled={sending || characterStatus !== "alive"}
                            onClick={() => handleEquip(item.id)}
                            className="mt-2 w-full rounded border border-amber-800 px-1 py-1.5 text-[10px] text-amber-400 disabled:opacity-40"
                          >
                            Equip
                          </button>
                        )}
                        {!canEquip && (
                          <p className="mt-2 text-center text-[10px] text-zinc-600">
                            ×{item.qty}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-lg border border-zinc-800 p-3">
                <p className="text-xs text-zinc-500">Kenyang</p>
                <p className="text-lg font-semibold">
                  {100 - survival.hunger}/100
                </p>
              </div>
              <div className="rounded-lg border border-zinc-800 p-3">
                <p className="text-xs text-zinc-500">Hidrasi</p>
                <p className="text-lg font-semibold">
                  {100 - survival.thirst}/100
                </p>
              </div>
            </div>

            <div className="border-t border-zinc-800 pt-4">
              <h3 className="mb-3 text-sm font-semibold uppercase tracking-wider text-zinc-300">
                Attributes
              </h3>
              <p className="mb-3 text-xs text-zinc-400">
                Armor Class{" "}
                <span className="font-semibold text-amber-400">
                  {getHeroArmorClass(game)}
                </span>
              </p>
              <div className="mb-4 space-y-2 text-xs text-zinc-400">
                <div>
                  <p>
                    XP{" "}
                    <span className="font-semibold text-amber-400">
                      {progress.xp}
                      {progress.next !== null
                        ? ` / ${progress.next}`
                        : " (level maksimum)"}
                    </span>
                  </p>
                  {progress.next !== null && (
                    <div className="mt-1 h-1.5 overflow-hidden rounded bg-zinc-800">
                      <div
                        className="h-full bg-amber-500"
                        style={{
                          width: `${Math.max(0, Math.min(100, ((progress.xp - progress.floor) / (progress.next - progress.floor)) * 100))}%`,
                        }}
                      />
                    </div>
                  )}
                </div>
                {hero.heroClass === "mage" && (
                  <p>
                    Jatah spell{" "}
                    <span className="font-semibold text-amber-400">
                      {resources.spellSlots}/{maxSlots}
                    </span>{" "}
                    · pulih saat tidur
                  </p>
                )}
                {hero.heroClass === "fighter" && (
                  <p className="flex items-center gap-2">
                    Second Wind:{" "}
                    <span className="font-semibold text-amber-400">
                      {resources.secondWindAvailable ? "siap" : "terpakai"}
                    </span>
                    <button
                      type="button"
                      disabled={
                        sending ||
                        !!game.combat ||
                        !resources.secondWindAvailable ||
                        hero.hp >= hero.maxHp
                      }
                      onClick={requestSecondWindRoll}
                      className="rounded border border-zinc-700 px-2 py-1 text-xs text-zinc-200 hover:border-amber-500 disabled:opacity-40"
                    >
                      Gunakan
                    </button>
                  </p>
                )}
                {weaponName && (
                  <p>
                    Senjata {weaponName}:{" "}
                    <span
                      className={
                        weapon.broken
                          ? "font-semibold text-red-400"
                          : "font-semibold text-amber-400"
                      }
                    >
                      {weapon.broken
                        ? "rusak"
                        : `${getDurability(game, weapon.id!)}/${DEFAULT_MAX_DURABILITY}`}
                    </span>
                  </p>
                )}
              </div>
              <div className="grid grid-cols-2 gap-x-5 gap-y-3">
                {stats.map((stat) => {
                  const value = hero.stats[stat.key];
                  const mod = modifier(value);
                  return (
                    <div
                      key={stat.key}
                      className="flex items-center justify-between border-b border-zinc-800 pb-2"
                    >
                      <div>
                        <p className="text-sm text-zinc-200">{stat.label}</p>
                        <p className="text-[10px] text-zinc-500">
                          {stat.key.toUpperCase()}
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-lg font-semibold tabular-nums">
                          {value}
                        </span>
                        <span className="w-7 text-right text-sm text-amber-400">
                          {mod >= 0 ? `+${mod}` : mod}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="border-t border-zinc-800 pt-4">
              <h3 className="mb-2 text-sm font-semibold">Ras dan Class</h3>
              <p className="text-sm text-zinc-400">{RACES[hero.race].info}</p>
              <p className="mt-1 text-sm text-zinc-400">
                {CLASSES[hero.heroClass].info}
              </p>
            </div>
          </section>
        )}

        {toastMessage && (
          <div
            className="fixed bottom-[calc(76px+env(safe-area-inset-bottom))] left-1/2 z-[60] w-[calc(100%-2rem)] max-w-sm -translate-x-1/2"
            role="status"
            aria-live="polite"
          >
            <div className="flex items-start gap-2 rounded-xl border border-zinc-700 bg-zinc-900/95 px-4 py-3 shadow-xl backdrop-blur-sm">
              <span className="mt-0.5 text-sm text-emerald-400">✓</span>
              <p className="text-sm leading-5 text-zinc-100">{toastMessage}</p>
            </div>
          </div>
        )}

        {/* NAVIGASI BAWAH */}
        <nav className="fixed bottom-0 left-0 right-0 z-40 grid grid-cols-4 border-t border-zinc-800 bg-zinc-950 px-2 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex flex-col items-center gap-1 py-1 text-xs transition ${
                activeTab === tab.id
                  ? "text-amber-400"
                  : "text-zinc-500 hover:text-zinc-300"
              }`}
            >
              <span className="text-xl">{tab.icon}</span>
              <span>{tab.label}</span>
            </button>
          ))}
        </nav>
      </div>
    </main>
  );
}
