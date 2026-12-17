import type { GameState, CharacterStatus } from "./types";
import { roll } from "./dice";

const HUNGER_PER_HOUR = 2;
const THIRST_PER_HOUR = 4;

/**
 * Memajukan waktu permainan.
 * Jika HP mencapai 0, karakter masuk ke status dying.
 * Jika karakter stable dan waktu pemulihan tercapai,
 * karakter kembali hidup dengan 1 HP.
 */
export function passTime(state: GameState, hours: number): GameState {
  if (!Number.isFinite(hours) || hours < 0) {
    return state;
  }

  if ((state.status ?? "alive") === "dead") {
    return state;
  }

  const totalMinutes = Math.floor(hours * 60);
  const newTime = state.time + totalMinutes;

  let hunger = state.survival.hunger;
  let thirst = state.survival.thirst;
  let hp = state.hero.hp;

  const fullHours = Math.floor(totalMinutes / 60);

  for (let i = 0; i < fullHours; i++) {
    hunger = Math.min(100, hunger + HUNGER_PER_HOUR);
    thirst = Math.min(100, thirst + THIRST_PER_HOUR);

    if (hunger === 100 || thirst === 100) {
      hp = Math.max(0, hp - 1);
    }
  }

  let status = state.status ?? "alive";
  let deathSaving = state.deathSaving ?? {
    successes: 0,
    failures: 0,
    stableUntil: null,
  };

  if (hp <= 0 && status === "alive") {
    status = "dying";
    deathSaving = {
      successes: 0,
      failures: 0,
      stableUntil: null,
    };
  }

  if (
    status === "stable" &&
    deathSaving.stableUntil !== null &&
    newTime >= deathSaving.stableUntil
  ) {
    hp = 1;
    status = "alive";

    deathSaving = {
      successes: 0,
      failures: 0,
      stableUntil: null,
    };
  }

  return {
    ...state,
    time: newTime,
    survival: { hunger, thirst },
    hero: {
      ...state.hero,
      hp,
    },
    status,
    deathSaving,
  };
}

/**
 * Memulai Death Saving Throw.
 * D20 natural 20 langsung memulihkan 1 HP.
 * D20 natural 1 dihitung sebagai 2 kegagalan.
 */
export function performDeathSave(
  state: GameState,
  naturalRoll: number,
): { state: GameState; message: string; roll: number | null } {
  if ((state.status ?? "alive") !== "dying") {
    return {
      state,
      message: "Karakter tidak sedang dalam kondisi dying.",
      roll: null,
    };
  }

  // Satu kali Death Saving Throw memajukan waktu 1 jam.
  const timedState = passTime(state, 1);

  // Jika status berubah karena proses waktu, jangan lanjutkan roll.
  if (timedState.status !== "dying") {
    return {
      state: timedState,
      message: "Kondisi karakter berubah.",
      roll: null,
    };
  }
  if (!Number.isInteger(naturalRoll) || naturalRoll < 1 || naturalRoll > 20) {
    return {
      state,
      message: "Hasil D20 tidak valid.",
      roll: null,
    };
  }
  let successes = timedState.deathSaving?.successes ?? 0;
  let failures = timedState.deathSaving?.failures ?? 0;

  let status: CharacterStatus = "dying";
  let hp = timedState.hero.hp;
  let stableUntil: number | null = null;

  let message = `Death Saving Throw: ${naturalRoll}.`;

  if (naturalRoll === 20) {
    hp = 1;
    status = "alive";
    successes = 0;
    failures = 0;
    message = "Natural 20! Karaktermu kembali sadar dengan 1 HP.";
  } else if (naturalRoll === 1) {
    failures += 2;
    message += " Natural 1 dihitung sebagai 2 kegagalan.";
  } else if (naturalRoll >= 10) {
    successes += 1;
    message += " Berhasil.";
  } else {
    failures += 1;
    message += " Gagal.";
  }

  if (failures >= 3) {
    status = "dead";
    hp = 0;
    message = "Tiga kegagalan tercapai. Karaktermu meninggal permanen.";
  } else if (successes >= 3) {
    status = "stable";

    // Waktu pemulihan 1d4 jam.
    const recoveryHours = roll(4);
    stableUntil = timedState.time + recoveryHours * 60;

    message = `Tiga keberhasilan tercapai. Karaktermu stabil dan akan pulih dalam ${recoveryHours} jam.`;
  } else {
    message += ` Keberhasilan: ${successes}/3. Kegagalan: ${failures}/3.`;
  }

  const nextState: GameState = {
    ...timedState,
    hero: {
      ...timedState.hero,
      hp,
    },
    status,
    deathSaving: {
      successes,
      failures,
      stableUntil,
    },
  };

  return {
    state: nextState,
    message,
    roll: naturalRoll,
  };
}

/**
 * Memajukan waktu sampai karakter stable pulih.
 */
export function waitForRecovery(state: GameState): {
  state: GameState;
  message: string;
} {
  if (
    (state.status ?? "alive") !== "stable" ||
    state.deathSaving?.stableUntil === null ||
    state.deathSaving?.stableUntil === undefined
  ) {
    return {
      state,
      message: "Karakter tidak sedang menunggu pemulihan.",
    };
  }

  const remainingMinutes = Math.max(
    0,
    state.deathSaving.stableUntil - state.time,
  );

  const hours = remainingMinutes / 60;
  const nextState = passTime(state, hours);

  if (nextState.status === "alive") {
    return {
      state: nextState,
      message: "Karaktermu telah pulih dan kembali sadar dengan 1 HP.",
    };
  }

  return {
    state: nextState,
    message: "Karaktermu masih dalam proses pemulihan.",
  };
}

export function warnings({ survival }: GameState): string[] {
  const out: string[] = [];

  if (survival.hunger >= 75) {
    out.push("Pandanganmu berkunang-kunang karena lapar.");
  } else if (survival.hunger >= 50) {
    out.push("Perutmu mulai keroncongan.");
  }

  if (survival.thirst >= 75) {
    out.push("Kepalamu pening, tubuhmu menjerit meminta air.");
  } else if (survival.thirst >= 50) {
    out.push("Tenggorokanmu kering.");
  }

  return out;
}

export function clock(time: number): string {
  const total = time + 6 * 60;
  const day = Math.floor(total / 1440) + 1;
  const hour = Math.floor((total % 1440) / 60);

  return `Hari ${day}, ${String(hour).padStart(2, "0")}:00`;
}
