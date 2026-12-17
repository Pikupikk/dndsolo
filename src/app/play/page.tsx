"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { applyAction, type Action } from "@/engine/apply-action";
import { CLASSES, RACES } from "@/engine/character";
import { modifier } from "@/engine/dice";
import { clock, warnings } from "@/engine/survival";
import { getLocation } from "@/engine/travel";
import { buildNarratorContext } from "@/narrator/context-builder";
import type { NarratorChoice, NarratorResponse } from "@/narrator/types";
import { localSave } from "@/storage/local";
import { useGameStore } from "@/store/game-store";
import { equipItem, getItemDefinition, unequipItem } from "@/engine/inventory";
import type { EquipmentSlot, ItemCategory } from "@/engine/types";
import { storySave } from "@/storage/story";
import type { InterpretedAction } from "@/narrator/action-interpreter";
import { useDiceStore } from "@/store/dice-store";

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

const tabs: { id: Tab; label: string; icon: string }[] = [
  { id: "cerita", label: "Cerita", icon: "▤" },
  { id: "map", label: "Map", icon: "▦" },
  { id: "tas", label: "Tas", icon: "▣" },
  { id: "hero", label: "Hero", icon: "♙" },
];

function MapViewer() {
  const [scale, setScale] = useState(1);
  const [position, setPosition] = useState({ x: 0, y: 0 });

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

  function handleWheel(e: React.WheelEvent<HTMLDivElement>) {
    e.preventDefault();
    zoom(e.deltaY < 0 ? 0.2 : -0.2);
  }

  function resetMap() {
    setScale(1);
    setPosition({ x: 0, y: 0 });
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div
        className="relative min-h-0 flex-1 w-full overflow-hidden bg-zinc-900"
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onPointerUp={stopDrag}
        onPointerCancel={stopDrag}
        onWheel={handleWheel}
        style={{ touchAction: "none" }}
      >
        <img
          src="/assets/maps/world-map.png"
          alt="Peta Dunia"
          draggable={false}
          className="absolute inset-0 h-full w-full select-none object-cover"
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
  const [imageFailed, setImageFailed] = useState(false);
  const [narratorChoices, setNarratorChoices] = useState<NarratorChoice[]>([]);
  const [storyLoaded, setStoryLoaded] = useState(false);

  const introStartedRef = useRef(false);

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

  useEffect(() => {
    setImageFailed(false);
  }, [game?.locationId]);

  async function sendAction(actionText: string) {
    const text = actionText.trim();

    if (!text || sending || !game) return;

    setSending(true);

    try {
      // TAHAP 1: ACTION INTERPRETER
      const context = buildNarratorContext(game, text);

      const response = await fetch("/api/narrator", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ context }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Gagal memproses aksi.");
      }

      // INPUT DI LUAR DUNIA GAME
      if (data.outWorld) {
        const result = data.response as NarratorResponse;

        setLog([result.narrative]);
        setNarratorChoices(result.choices);
        return;
      }

      const action = data.action as InterpretedAction;
      const validation = data.validation as {
        valid: boolean;
        message: string;
      };

      if (!validation.valid) {
        setLog([validation.message]);
        return;
      }

      // AKSI YANG BELUM DIDUKUNG
      if (action.type === "unknown") {
        setLog([action.reason]);
        return;
      }

      if (action.type === "interact" || action.type === "talk") {
        setLog([
          "Interaksi ini belum tersedia dalam sistem gameplay saat ini.",
        ]);
        return;
      }

      // TAHAP 2: SIAPKAN GAME STATE
      let nextState = game;

      // EXPLORE TIDAK MENGUBAH GAME STATE.
      // AKSI TETAP DITERUSKAN KE DUNGEON MASTER.
      if (action.type !== "explore") {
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

          default:
            return;
        }

        // TAHAP 3: EKSEKUSI ENGINE
        const engineResult = applyAction(game, engineAction);

        nextState = engineResult.state;

        setGame(nextState);
        localSave.save(nextState);

        // Simpan pesan Engine sementara.
        setLog([engineResult.message]);
      }

      // TAHAP 4: DUNGEON MASTER
      const updatedContext = buildNarratorContext(nextState, text);

      const narratorResponse = await fetch("/api/narrator", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          mode: "narrate",
          context: updatedContext,
        }),
      });

      const narratorData = await narratorResponse.json();

      if (!narratorResponse.ok) {
        throw new Error(narratorData.error || "Gagal membuat narasi.");
      }

      const narratorResult = narratorData as NarratorResponse;

      // LATEST STORY
      setLog([narratorResult.narrative]);
      setNarratorChoices(narratorResult.choices);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Terjadi kesalahan saat menghubungi Dungeon Master.";

      setLog([message]);
    } finally {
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
  const equipment = hero.equipment ?? {
    weapon: null,
    body: null,
  };

  const location = getLocation(game.locationId);

  function addLog(text: string) {
    setLog([text]);
  }

  function act(action: Action) {
    const result = applyAction(game!, action);

    setGame(result.state);
    localSave.save(result.state);
    addLog(result.message);
  }

  function handleEquip(itemId: string) {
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
              <h2 className="mb-3 font-semibold text-amber-400">
                {location.name}
              </h2>

              <div className="mb-4 aspect-[16/9] w-full overflow-hidden bg-zinc-900">
                {!imageFailed ? (
                  <img
                    src={`/assets/locations/${game.locationId}.png`}
                    alt={location.name}
                    className="h-full w-full object-cover"
                    onError={() => setImageFailed(true)}
                  />
                ) : (
                  <div className="flex h-full items-center justify-center text-sm text-zinc-600">
                    Ilustrasi {location.name}
                  </div>
                )}
              </div>

              <div className="space-y-4">
                {log.length === 0 ? (
                  <p className="text-sm leading-7 text-zinc-300">
                    {sending
                      ? "Dungeon Master sedang menyiapkan petualanganmu..."
                      : `Kau berada di ${location.name}.`}
                  </p>
                ) : (
                  log.map((line, index) => (
                    <p
                      key={index}
                      className="whitespace-pre-wrap text-sm leading-7 text-zinc-300"
                    >
                      {line}
                    </p>
                  ))
                )}

                <p className="text-xs text-zinc-500">{clock(game.time)}</p>

                {warnings(game).map((warning) => (
                  <p key={warning} className="text-sm text-red-400">
                    {warning}
                  </p>
                ))}
              </div>
            </section>

            <section className="space-y-3 py-5">
              <h3 className="text-sm font-semibold text-zinc-300">Aksi</h3>

              {narratorChoices.length > 0 && (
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
              ) : (
                <form onSubmit={send} className="flex gap-2 pt-2">
                  <input
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    maxLength={300}
                    disabled={sending}
                    placeholder="Ketik aksi atau ucapan..."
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
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-sm text-zinc-200">Gold</p>
                        <p className="text-xs text-zinc-500">Mata uang</p>
                      </div>

                      <p className="text-sm font-semibold text-amber-400">
                        {game.gold} gp
                      </p>
                    </div>
                  ) : items.length === 0 ? (
                    <p className="text-xs text-zinc-600">Belum ada barang.</p>
                  ) : (
                    <div className="space-y-3">
                      {items.map((item, index) => {
                        const definition = getItemDefinition(item.id);

                        if (!definition) return null;

                        return (
                          <div
                            key={`${item.id}-${index}`}
                            className="flex items-start justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <p className="text-sm text-zinc-200">
                                {definition.name}
                              </p>

                              <p className="mt-1 text-xs leading-relaxed text-zinc-500">
                                {definition.description}
                              </p>

                              {definition.category === "consumable" && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    act({
                                      type: "use-item",
                                      itemId: item.id,
                                    })
                                  }
                                  className="mt-2 rounded border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300 hover:border-amber-500 hover:text-amber-400"
                                >
                                  Gunakan
                                </button>
                              )}

                              {definition.slot && (
                                <button
                                  type="button"
                                  onClick={() => handleEquip(item.id)}
                                  className="mt-2 rounded border border-amber-700 px-3 py-1.5 text-xs text-amber-400 hover:bg-amber-500/10"
                                >
                                  Equip
                                </button>
                              )}
                            </div>

                            <span className="shrink-0 text-sm text-zinc-400">
                              x{item.qty}
                            </span>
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
          <section className="space-y-5 py-5">
            <div>
              <h2 className="font-semibold text-amber-400">Karakter</h2>

              <p className="mt-1 text-sm text-zinc-400">{hero.name}</p>

              <p className="text-xs text-zinc-500">
                {RACES[hero.race].label} · {CLASSES[hero.heroClass].label}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <p className="text-xs text-zinc-500">Kenyang</p>
                <p className="text-lg font-semibold">
                  {100 - survival.hunger}/100
                </p>
              </div>

              <div>
                <p className="text-xs text-zinc-500">Hidrasi</p>
                <p className="text-lg font-semibold">
                  {100 - survival.thirst}/100
                </p>
              </div>
            </div>

            <div className="border-t border-zinc-800 pt-4">
              <h3 className="mb-3 text-sm font-semibold">Equipment</h3>

              <div className="space-y-3">
                {(
                  [
                    { slot: "weapon", label: "Weapon" },
                    { slot: "body", label: "Body" },
                  ] as const
                ).map(({ slot, label }) => {
                  const itemId = equipment[slot];

                  const definition = itemId
                    ? getItemDefinition(itemId)
                    : undefined;

                  return (
                    <div
                      key={slot}
                      className="flex items-center justify-between gap-3 rounded-lg border border-zinc-800 p-3"
                    >
                      <div className="min-w-0">
                        <p className="text-xs text-zinc-500">{label}</p>

                        <p className="mt-1 text-sm text-zinc-200">
                          {definition?.name ?? "Kosong"}
                        </p>
                      </div>

                      {itemId && (
                        <button
                          type="button"
                          onClick={() => handleUnequip(slot)}
                          className="shrink-0 rounded border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300 hover:border-amber-500 hover:text-amber-400"
                        >
                          Unequip
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="border-t border-zinc-800 pt-4">
              <h3 className="mb-4 text-sm font-semibold">Atribut</h3>

              <div className="space-y-4">
                {stats.map((stat) => {
                  const value = hero.stats[stat.key];
                  const mod = modifier(value);

                  return (
                    <div
                      key={stat.key}
                      className="flex items-center justify-between border-b border-zinc-800 pb-3"
                    >
                      <div>
                        <p className="text-sm text-zinc-200">{stat.label}</p>

                        <p className="text-xs text-zinc-500">
                          {stat.key.toUpperCase()}
                        </p>
                      </div>

                      <div className="flex items-center gap-5">
                        <span className="text-lg font-semibold tabular-nums">
                          {value}
                        </span>

                        <span className="w-8 text-right text-sm text-amber-400">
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
