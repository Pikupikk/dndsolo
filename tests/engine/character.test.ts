import { describe, expect, it } from "vitest";
import { applyRace, createGame, maxHp, rollStats } from "../../src/engine/character";

const base = rollStats(() => 0.5);

describe("karakter", () => {
  it("bonus ras diterapkan tanpa mengubah stat dasar", () => {
    expect(applyRace(base, "elf", []).dex).toBe(base.dex + 2);
    expect(applyRace(base, "human", ["str", "wis"]).wis).toBe(base.wis + 1);
    expect(applyRace(base, "dwarf", []).con).toBe(base.con + 2);
  });
  it("HP awal = dasar class + modifier CON", () => {
    expect(maxHp("fighter", 14)).toBe(12);
    expect(maxHp("mage", 3)).toBe(2);
  });
  it("game baru mulai di Desa Hilir dengan HP penuh", () => {
    const g = createGame({ name: " Sabrina ", race: "human", heroClass: "mage", stats: base });
    expect(g.hero.name).toBe("Sabrina");
    expect(g.hero.hp).toBe(g.hero.maxHp);
    expect(g.locationId).toBe("desa-hilir");
  });
});
