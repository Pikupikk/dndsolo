"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import {
  applyRace,
  CLASSES,
  createGame,
  MAX_REROLL,
  maxHp,
  RACES,
  rollStats,
  STAT_INFO,
  STATS,
  type Stats,
} from "@/engine/character";

import { modifier } from "@/engine/dice";

import type { HeroClass, Race, Stat } from "@/engine/types";

import { localSave } from "@/storage/local";
import { useDiceStore } from "@/store/dice-store";

const DRAFT = "dndsolo-draft";

const RACE_IMAGE: Record<Race, string> = {
  human: "/assets/characters/human.png",
  elf: "/assets/characters/elf.png",
  dwarf: "/assets/characters/dwarf.png",
};

const CLASS_IMAGE: Record<HeroClass, string> = {
  fighter: "/assets/characters/fighter.png",
  rogue: "/assets/characters/rogue.png",
  mage: "/assets/characters/mage.png",
};

const RACE_DESCRIPTION: Record<Race, string> = {
  human: "Bonus +1 pada dua atribut pilihan.",
  elf: "+2 DEX dan penglihatan dalam gelap.",
  dwarf: "+2 CON, lebih tahan haus dan racun.",
};

const CLASS_DESCRIPTION: Record<HeroClass, string> = {
  fighter: "Petarung tangguh jarak dekat.",
  rogue: "Lincah, licik, dan serangan mendadak.",
  mage: "Pengguna sihir dengan kemampuan magis.",
};

export default function CreatePage() {
  const router = useRouter();

  const [name, setName] = useState("");
  const [showStartConfirmation, setShowStartConfirmation] = useState(false);
  const [race, setRace] = useState<Race>("human");
  const [heroClass, setHeroClass] = useState<HeroClass>("fighter");

  const [picks, setPicks] = useState<Stat[]>([]);

  const [draft, setDraft] = useState<{
    stats: Stats;
    rerolls: number;
  } | null>(null);

  const setRequest = useDiceStore((state) => state.setRequest);

  // LOAD DRAFT

  useEffect(() => {
    try {
      const raw = localStorage.getItem(DRAFT);

      if (raw) {
        const parsed = JSON.parse(raw) as {
          stats: Stats;
          rerolls: number;
        };

        if (parsed?.stats && typeof parsed.rerolls === "number") {
          setDraft(parsed);
        }
      }
    } catch {
      localStorage.removeItem(DRAFT);
    }
  }, []);

  // DICE SYSTEM

  // DICE SYSTEM

  useEffect(() => {
    const rerolls = draft ? draft.rerolls + 1 : 0;

    // BATAS REROLL HABIS
    if (rerolls > MAX_REROLL) {
      setRequest({
        label: "Batas reroll habis",
        sides: 6,
        locked: true,
        run: () => "Jatah reroll sudah habis.",
      });

      return () => setRequest(null);
    }

    setRequest({
      label: draft
        ? `Acak ulang atribut (sisa ${MAX_REROLL - draft.rerolls})`
        : "Acak atribut: 4d6, buang terendah, 6 kali",

      sides: 6,

      run: () => {
        const next = {
          stats: rollStats(),
          rerolls,
        };

        localStorage.setItem(DRAFT, JSON.stringify(next));

        setDraft(next);

        return "Atribut karakter berhasil diacak.";
      },
    });

    return () => setRequest(null);
  }, [draft, setRequest]);

  // HUMAN BONUS

  function togglePick(stat: Stat) {
    setPicks((current) => {
      if (current.includes(stat)) {
        return current.filter((item) => item !== stat);
      }

      if (current.length < 2) {
        return [...current, stat];
      }

      return current;
    });
  }

  // CALCULATIONS

  const stats = draft ? applyRace(draft.stats, race, picks) : null;

  const rerollsLeft = draft ? MAX_REROLL - draft.rerolls : MAX_REROLL;

  const hp = stats ? maxHp(heroClass, stats.con) : null;

  const ready =
    name.trim().length > 0 &&
    stats !== null &&
    (race !== "human" || picks.length === 2);

  const missing = [
    !name.trim() && "nama karakter",
    !stats && "atribut karakter",
    stats && race === "human" && picks.length < 2 && "dua bonus atribut Human",
  ].filter(Boolean);

  // START GAME

  function startGame() {
    if (!ready || !stats) return;
    setShowStartConfirmation(true);
  }

  function confirmStartGame() {
    if (!ready || !stats) return;

    localSave.save(
      createGame({
        name: name.trim(),
        race,
        heroClass,
        stats,
      }),
    );

    localStorage.removeItem(DRAFT);
    localStorage.removeItem("dndsolo-story");
    localStorage.setItem("dndsolo-start-intro", "1");

    router.push("/play");
  }

  return (
    <main className="mx-auto w-full max-w-4xl space-y-8 pb-12">
      {/* HEADER */}

      <header>
        <button
          onClick={() => router.push("/")}
          className="text-sm text-zinc-400 hover:text-white"
        >
          ← Kembali ke beranda
        </button>

        <h1 className="mt-5 text-2xl font-bold text-white">Buat Karakter</h1>
      </header>

      {/* NAME */}

      <section className="space-y-3">
        <h2 className="text-base font-semibold text-white">Nama Karakter</h2>

        <input
          type="text"
          value={name}
          onChange={(event) => setName(event.target.value)}
          maxLength={24}
          placeholder="Masukkan nama karakter..."
          className="w-full border-b border-white/20 bg-transparent px-0 py-3 text-white outline-none placeholder:text-zinc-600 focus:border-amber-400"
        />

        <p className="text-right text-xs text-zinc-500">{name.length}/24</p>
      </section>

      {/* RACE */}

      <section className="space-y-4">
        <div>
          <h2 className="text-base font-semibold text-white">Pilih Ras</h2>

          <p className="mt-1 text-sm text-zinc-500">Tentukan ras karakter.</p>
        </div>

        <div className="grid grid-cols-3 gap-3">
          {(Object.keys(RACES) as Race[]).map((r) => {
            const active = race === r;

            return (
              <button
                key={r}
                type="button"
                onClick={() => setRace(r)}
                aria-pressed={active}
                className={`overflow-hidden rounded-lg border transition ${
                  active
                    ? "border-amber-400"
                    : "border-transparent hover:border-white/20"
                }`}
              >
                <img
                  src={RACE_IMAGE[r]}
                  alt={RACES[r].label}
                  className="aspect-square w-full object-contain"
                />

                <p className="py-2 text-sm font-semibold text-white">
                  {RACES[r].label}
                </p>

                <p className="px-1 pb-3 text-xs text-zinc-500">
                  {RACE_DESCRIPTION[r]}
                </p>
              </button>
            );
          })}
        </div>
      </section>

      {/* CLASS */}

      <section className="space-y-4">
        <div>
          <h2 className="text-base font-semibold text-white">Pilih Class</h2>

          <p className="mt-1 text-sm text-zinc-500">
            Tentukan peran karakter dalam petualangan.
          </p>
        </div>

        <div className="grid grid-cols-3 gap-3">
          {(Object.keys(CLASSES) as HeroClass[]).map((c) => {
            const active = heroClass === c;

            return (
              <button
                key={c}
                type="button"
                onClick={() => setHeroClass(c)}
                aria-pressed={active}
                className={`overflow-hidden rounded-lg border transition ${
                  active
                    ? "border-amber-400"
                    : "border-transparent hover:border-white/20"
                }`}
              >
                <img
                  src={CLASS_IMAGE[c]}
                  alt={CLASSES[c].label}
                  className="aspect-square w-full object-contain"
                />

                <p className="py-2 text-sm font-semibold text-white">
                  {CLASSES[c].label}
                </p>

                <p className="px-1 pb-2 text-xs text-zinc-500">
                  {CLASS_DESCRIPTION[c]}
                </p>

                <p className="pb-3 text-xs text-zinc-400">
                  HP dasar {CLASSES[c].baseHp} + CON
                </p>
              </button>
            );
          })}
        </div>
      </section>

      {/* ATTRIBUTES */}

      <section className="space-y-4">
        <div>
          <h2 className="text-base font-semibold text-white">
            Atribut Karakter
          </h2>

          <p className="mt-1 text-sm text-zinc-500">
            Sistem 4d6, buang hasil terendah. Reroll tersisa: {rerollsLeft}.
          </p>
        </div>

        {!draft ? (
          <p className="py-6 text-center text-sm text-zinc-500">
            Tekan tombol dadu untuk mengacak atribut.
          </p>
        ) : (
          <>
            {race === "human" && (
              <p className="text-sm text-amber-300">
                Pilih dua atribut untuk bonus +1. ({picks.length}/2)
              </p>
            )}

            <div className="grid grid-cols-3 gap-3">
              {STATS.map((stat) => {
                const picked = race === "human" && picks.includes(stat);

                const important = CLASSES[heroClass].key.includes(stat);

                const value = stats![stat];
                const mod = modifier(value);

                return (
                  <button
                    key={stat}
                    type="button"
                    disabled={race !== "human"}
                    onClick={() => togglePick(stat)}
                    className={`border-b p-3 text-left transition ${
                      picked
                        ? "border-amber-400 bg-amber-400/5"
                        : "border-white/10"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-zinc-400">
                        {STAT_INFO[stat].name}
                      </span>

                      {important && (
                        <span className="text-xs text-amber-400">★</span>
                      )}
                    </div>

                    <p className="mt-2 text-3xl font-bold text-white">
                      {value}
                    </p>

                    <p
                      className={`mt-1 text-sm ${
                        mod > 0
                          ? "text-emerald-400"
                          : mod < 0
                            ? "text-red-400"
                            : "text-zinc-500"
                      }`}
                    >
                      {mod >= 0 ? "+" : ""}
                      {mod}
                    </p>

                    {picked && (
                      <p className="mt-2 text-xs text-amber-300">Bonus +1</p>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-between border-t border-white/10 pt-4">
              <div>
                <p className="text-xs text-zinc-500">HP Awal</p>

                <p className="text-xl font-bold text-white">{hp} HP</p>
              </div>

              <div className="text-right">
                <p className="text-xs text-zinc-500">Atribut Utama</p>

                <p className="mt-1 text-sm text-amber-300">
                  {CLASSES[heroClass].key
                    .map((s) => STAT_INFO[s].name)
                    .join(" · ")}
                </p>
              </div>
            </div>
          </>
        )}
      </section>

      {/* SUMMARY */}

      <section className="space-y-4 border-t border-white/10 pt-5">
        <h2 className="text-base font-semibold text-white">
          Ringkasan Karakter
        </h2>

        <div className="grid grid-cols-2 gap-4 text-sm">
          <div>
            <p className="text-xs text-zinc-500">Nama</p>
            <p className="mt-1 font-semibold text-white">
              {name.trim() || "—"}
            </p>
          </div>

          <div>
            <p className="text-xs text-zinc-500">Ras</p>
            <p className="mt-1 font-semibold text-white">{RACES[race].label}</p>
          </div>

          <div>
            <p className="text-xs text-zinc-500">Class</p>
            <p className="mt-1 font-semibold text-white">
              {CLASSES[heroClass].label}
            </p>
          </div>

          <div>
            <p className="text-xs text-zinc-500">HP</p>
            <p className="mt-1 font-semibold text-white">{hp ?? "—"}</p>
          </div>
        </div>

        <button
          type="button"
          onClick={startGame}
          disabled={!ready}
          className="w-full rounded-lg bg-amber-400 px-5 py-3 font-bold text-black transition hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-30"
        >
          Mulai Petualangan →
        </button>

        {!ready && (
          <p className="text-center text-xs text-zinc-500">
            Lengkapi: {missing.join(", ")}.
          </p>
        )}
      </section>
      {showStartConfirmation && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 px-5">
          <div className="w-full max-w-sm space-y-4 rounded-xl border border-zinc-700 bg-zinc-900 p-5">
            <h2 className="text-lg font-bold text-amber-400">
              Mulai Permainan?
            </h2>

            <p className="text-sm leading-6 text-zinc-300">
              Karaktermu sudah siap. Apakah kamu ingin memulai petualangan dan
              memasuki dunia permainan?
            </p>

            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setShowStartConfirmation(false)}
                className="flex-1 rounded-lg border border-zinc-700 px-4 py-3 text-sm text-zinc-300"
              >
                Kembali
              </button>

              <button
                type="button"
                onClick={confirmStartGame}
                className="flex-1 rounded-lg bg-amber-400 px-4 py-3 text-sm font-bold text-black"
              >
                Mulai
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
