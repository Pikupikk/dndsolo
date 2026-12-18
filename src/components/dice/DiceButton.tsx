"use client";

import { useEffect, useRef, useState } from "react";
import type { Sides } from "@/engine/dice";
import { useDiceStore } from "@/store/dice-store";

const DICE: Sides[] = [20, 12, 10, 8, 6, 4];

type DieResult = {
  value?: number;
};

type DiceBoxInstance = {
  init: () => Promise<void>;
  roll: (notation: string) => Promise<DieResult[]>;
  show: () => void;
  hide: () => void;
  clear: () => void;
};

export default function DiceButton() {
  const request = useDiceStore((s) => s.request);

  const boxRef = useRef<DiceBoxInstance | null>(null);
  const initPromiseRef = useRef<Promise<DiceBoxInstance> | null>(null);
  const rollingRef = useRef(false);
  const cleanupTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [open, setOpen] = useState(false);
  const [ready, setReady] = useState(false);
  const [rolling, setRolling] = useState(false);
  const [result, setResult] = useState("");

  // INITIALIZE 3D DICE

  useEffect(() => {
    let cancelled = false;

    if (!initPromiseRef.current) {
      initPromiseRef.current = (async () => {
        // Pastikan elemen target sudah benar-benar terpasang sebelum DiceBox
        // mencari selector container. Ini juga menghindari race saat dev StrictMode.
        let stage: HTMLElement | null = null;
        for (let attempt = 0; attempt < 120; attempt += 1) {
          stage = document.querySelector<HTMLElement>("#dice-box-stage");
          if (stage) break;
          await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        }

        if (!stage) {
          throw new Error("Elemen #dice-box-stage belum tersedia di DOM.");
        }

        const { default: DiceBox } = await import("@3d-dice/dice-box");

        const box = new DiceBox({
          container: "#dice-box-stage",
          assetPath: "/assets/dice-box/",
          theme: "default",
          themeColor: "#d97706",
          gravity: 1,
          mass: 1,
          friction: 0.8,
          restitution: 0.3,
          angularDamping: 0.4,
          linearDamping: 0.4,
          spinForce: 4,
          throwForce: 5,
          startingHeight: 8,
          settleTimeout: 5000,
          enableShadows: true,
          scale: 6,
        });

        await box.init();

        return box as DiceBoxInstance;
      })();
    }

    initPromiseRef.current
      .then((box) => {
        boxRef.current = box;

        if (!cancelled) {
          setReady(true);
        }
      })
      .catch((error) => {
        console.error("Dice Box error:", error);
        initPromiseRef.current = null;
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // ROLL DICE DIRECTLY WHEN SELECTED
  // Kunci tetap aktif sampai dadu dibersihkan dan canvas disembunyikan.
  async function throwDice(sides: Sides) {
    const currentRequest = useDiceStore.getState().request;
    if (currentRequest?.locked || !boxRef.current || rollingRef.current) return;

    rollingRef.current = true;
    setRolling(true);
    setOpen(false);
    setResult("");

    const finishRoll = () => {
      if (cleanupTimerRef.current) {
        clearTimeout(cleanupTimerRef.current);
        cleanupTimerRef.current = null;
      }

      boxRef.current?.clear();
      boxRef.current?.hide();
      rollingRef.current = false;
      setRolling(false);
    };

    try {
      boxRef.current.show();

      const requestedCount = Math.max(1, currentRequest?.count ?? 1);
      const diceResults = await boxRef.current.roll(`${requestedCount}d${sides}`);

      const values = (diceResults ?? [])
        .map((die) => die.value)
        .filter((value): value is number => typeof value === "number");
      const value = values.reduce((total, die) => total + die, 0);

      // Pastikan request belum berubah selama animasi berlangsung.
      const latestRequest = useDiceStore.getState().request;
      if (
        latestRequest &&
        latestRequest.sides === sides &&
        values.length > 0
      ) {
        latestRequest.run(value, values);
      }

      if (values.length > 0) {
        setResult(
          values.length > 1 ? `${values.join(" + ")} = ${value}` : `${value}`,
        );

        cleanupTimerRef.current = setTimeout(() => {
          finishRoll();
          setResult("");
        }, 2000);
      } else {
        finishRoll();
      }
    } catch (error) {
      console.error("Dice roll error:", error);
      setResult("Lemparan gagal.");

      cleanupTimerRef.current = setTimeout(() => {
        finishRoll();
        setResult("");
      }, 1000);
    }
  }

  return (
    <>
      {/* FULL SCREEN DICE CANVAS */}

      <style jsx global>{`
        #dice-box-stage {
          position: fixed !important;
          inset: 0 !important;
          width: 100vw !important;
          height: 100vh !important;
          height: 100dvh !important;
          overflow: hidden !important;
          pointer-events: none !important;
          z-index: 40 !important;
          background: transparent !important;
        }

        #dice-box-stage canvas {
          display: block !important;
          width: 100% !important;
          height: 100% !important;
          background: transparent !important;
          pointer-events: none !important;
        }
      `}</style>

      <div id="dice-box-stage" aria-hidden="true" />

      {/* HASIL ROLL DI TENGAH LAYAR */}

      {result && (
        <div className="pointer-events-none fixed inset-0 z-[60] flex items-center justify-center">
          <div className="rounded-lg backdrop-blur-sm">
            <p className="text-5xl font-bold text-white text-center">
              {result}
            </p>
          </div>
        </div>
      )}

      {/* DICE CONTROL */}

      <div
        className="fixed right-4 z-50 flex flex-col items-center gap-2"
        style={{ bottom: "calc(env(safe-area-inset-bottom) + 76px)" }}
      >
        {/* DICE OPTIONS */}

        {open && (
          <div className="flex flex-col items-center gap-2">
            {DICE.map((d) => {
              const isRequested = request?.sides === d;
              const isLocked = request !== null && request.sides !== d;

              return (
                <button
                  key={d}
                  type="button"
                  disabled={
                    !ready || rolling || isLocked || request?.locked === true
                  }
                  onClick={() => throwDice(d)}
                  className={`flex h-11 w-16 items-center justify-center rounded-md border text-sm font-semibold transition ${
                    isRequested
                      ? "border-amber-500 bg-amber-500/10 text-amber-400"
                      : isLocked
                        ? "border-zinc-800 bg-zinc-950 text-zinc-700 opacity-30 cursor-not-allowed"
                        : "border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-amber-500 hover:text-amber-400"
                  } disabled:cursor-not-allowed`}
                >
                  d{d}
                </button>
              );
            })}

            {!ready && (
              <span className="text-[10px] text-zinc-500">Memuat dadu...</span>
            )}
          </div>
        )}

        {/* ROUND DICE BUTTON */}

        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-label="Buka pilihan dadu"
          disabled={rolling}
          className={`flex h-16 w-16 items-center justify-center bg-transparent transition hover:scale-110 disabled:opacity-50 ${
            request && !open ? "animate-pulse" : ""
          }`}
        >
          <img
            src="/assets/dice.png"
            alt="D20"
            className="h-16 w-16 object-contain"
          />
        </button>
      </div>
    </>
  );
}
