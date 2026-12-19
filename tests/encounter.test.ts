import assert from "node:assert/strict";
import { applyAction } from "@/engine/apply-action";
import { createGame } from "@/engine/character";
import { performCombatAction, rollInitiative } from "@/engine/combat";
import { getArmorBonus, getHeroArmorClass, getWeaponStats } from "@/engine/equipment-stats";
import { equipItem } from "@/engine/inventory";
import { levelForXp, applyLevelUps, xpProgress, XP_TABLE } from "@/engine/progression";
import { getResources, maxSpellSlots, performSecondWind } from "@/engine/class-abilities";
import { passTime, warnings } from "@/engine/survival";
import { rollEncounter } from "@/engine/encounter";
import type { GameState } from "@/engine/types";

let passed = 0;
function test(name: string, fn: () => void) {
  try { fn(); passed++; console.log("  ok  -", name); }
  catch (e) { console.log("FAIL  -", name, "\n", (e as Error).message); process.exitCode = 1; }
}

const hero = (): GameState =>
  createGame({ name: "Uji", race: "human", heroClass: "fighter",
    stats: { str: 14, dex: 12, con: 14, int: 10, wis: 10, cha: 10 } });
const at = (loc: string): GameState => ({ ...hero(), locationId: loc });
const seq = (...v: number[]) => { let i = 0; return () => v[Math.min(i++, v.length - 1)]; };

test("lokasi aman (desa/kota) tidak pernah memicu encounter", () => {
  assert.equal(rollEncounter("kota-ambar", () => 0), null);
  assert.equal(rollEncounter("desa-hilir", () => 0), null);
});
test("rng rendah di hutan memilih musuh pertama (serigala)", () => {
  assert.equal(rollEncounter("hutan-rimbun", () => 0), "wild-wolf");
});
test("rng tinggi = perjalanan aman", () => {
  assert.equal(rollEncounter("hutan-rimbun", () => 0.99), null);
});
test("frekuensi hutan sekitar 25%", () => {
  let hit = 0; const n = 20000;
  for (let i = 0; i < n; i++) if (rollEncounter("hutan-rimbun")) hit++;
  const r = hit / n; assert.ok(r > 0.22 && r < 0.28, `rasio ${r}`);
});
test("semua musuh di tabel ada di enemies.json", async () => {
  const enc = (await import("@/content/encounters.json")).default as any;
  const en = (await import("@/content/enemies.json")).default as any[];
  const ids = new Set(en.map((e) => e.id));
  for (const [loc, z] of Object.entries<any>(enc.locations))
    for (const p of z.pool) assert.ok(ids.has(p.enemyId), `${loc}: ${p.enemyId}`);
});
test("travel ke kota (aman) tidak memulai combat", () => {
  const r = applyAction({ ...hero(), locationId: "desa-hilir" }, { type: "travel", to: "kota-ambar" }, () => 0);
  assert.equal(r.state.combat ?? null, null);
  assert.equal(r.state.locationId, "kota-ambar");
});
test("travel ke hutan memicu combat, lokasi & waktu benar", () => {
  const s = at("kota-ambar");
  const r = applyAction(s, { type: "travel", to: "hutan-rimbun" }, () => 0);
  assert.equal(r.state.locationId, "hutan-rimbun");
  assert.equal(r.state.combat?.enemy.id, "wild-wolf");
  assert.equal(r.state.combat?.turn, "initiative");
  assert.equal(r.state.time - s.time, 120);
  assert.match(r.message, /Pertarungan dimulai/);
  const types = r.state.events.slice(-2).map((e) => e.type);
  assert.deepEqual(types, ["travel", "combat-start"]);
});
test("rute multi-ruas berhenti di lokasi tempat dihadang", () => {
  const s = at("kota-ambar");
  const r = applyAction(s, { type: "travel", to: "reruntuhan" }, () => 0);
  assert.equal(r.state.locationId, "hutan-rimbun");
  assert.ok(r.state.combat);
  assert.match(r.message, /terhenti di Hutan Rimbun/);
  assert.equal(r.state.time - s.time, 120);
});
test("rute multi-ruas lolos hutan lalu dihadang di tujuan", () => {
  // hutan: chance 0.25 -> 0.9 lolos; reruntuhan: 0.0 hadang, 0 pilih musuh
  const s = at("kota-ambar");
  const r = applyAction(s, { type: "travel", to: "reruntuhan" }, seq(0.9, 0, 0));
  assert.equal(r.state.locationId, "reruntuhan");
  assert.equal(r.state.combat?.enemy.id, "goblin-raider");
  assert.equal(r.state.time - s.time, 240);
  assert.doesNotMatch(r.message, /terhenti/);
});
test("tidak ada encounter bila karakter sudah tumbang di tengah jalan", () => {
  const s = { ...at("kota-ambar"), survival: { hunger: 100, thirst: 100 }, hero: { ...hero().hero, hp: 1 } };
  const r = applyAction(s, { type: "travel", to: "hutan-rimbun" }, () => 0);
  assert.equal(r.state.combat ?? null, null);
});
test("aksi dunia ditolak selama combat berlangsung", () => {
  const started = applyAction(at("kota-ambar"), { type: "travel", to: "hutan-rimbun" }, () => 0).state;
  const r = applyAction(started, { type: "travel", to: "kota-ambar" }, () => 0.99);
  assert.ok(r.state.combat);
  assert.equal(r.state.locationId, "hutan-rimbun");
});
test("combat sampai menang: XP, +10 menit, haus +3, lapar +1", () => {
  const s0 = at("kota-ambar");
  let s = applyAction(s0, { type: "travel", to: "hutan-rimbun" }, () => 0).state;
  s = rollInitiative(s, 20, () => 0.5).state; // pemain pasti duluan
  const before = s;
  let guard = 0, last: any;
  while (s.combat && guard++ < 50) {
    last = performCombatAction(s, { type: "attack", attackRoll: 20, damageRolls: [8, 8] }, () => 0.5);
    s = last.state;
  }
  assert.equal(s.combat ?? null, null);
  assert.equal(s.hero.xp, before.hero.xp + 25);
  assert.equal(s.time - before.time, 10);
  assert.equal(s.survival.thirst - before.survival.thirst, 3);
  assert.equal(s.survival.hunger - before.survival.hunger, 1);
});
test("kabur berhasil juga memakan 10 menit dan menutup combat", () => {
  const started = applyAction(at("kota-ambar"), { type: "travel", to: "hutan-rimbun" }, () => 0).state;
  const before = rollInitiative(started, 20, () => 0.5).state;
  const r = performCombatAction(before, { type: "flee", checkRoll: 20 }, () => 0.5);
  assert.equal(r.state.combat ?? null, null);
  assert.equal(r.state.time - before.time, 10);
  assert.ok(r.ended);
});
test("hasil sama: state tersimpan bisa di-JSON-kan (aman untuk localStorage)", () => {
  const r = applyAction(at("kota-ambar"), { type: "travel", to: "hutan-rimbun" }, () => 0);
  assert.deepEqual(JSON.parse(JSON.stringify(r.state)).combat, r.state.combat);
});

// ---------- inisiatif ----------
const fight = (rng = () => 0) =>
  applyAction(at("kota-ambar"), { type: "travel", to: "hutan-rimbun" }, rng).state;

test("combat dimulai di fase inisiatif dan musuh sudah melempar", () => {
  const s = fight();
  assert.equal(s.combat?.turn, "initiative");
  assert.equal(s.combat?.enemyInitiative, 3); // d20=1 + bonus serigala 2
});
test("aksi combat ditolak sebelum inisiatif dilempar", () => {
  const s = fight();
  const r = performCombatAction(s, { type: "defend" });
  assert.match(r.message, /inisiatif/i);
  assert.equal(r.state.combat?.turn, "initiative");
});
test("inisiatif tinggi: pemain duluan, tak ada serangan musuh, ronde 1", () => {
  const s = fight();
  const r = rollInitiative(s, 20, () => 0.99);
  assert.equal(r.state.combat?.turn, "player");
  assert.equal(r.state.combat?.round, 1);
  assert.equal(r.state.hero.hp, s.hero.hp);
  assert.match(r.message, /Kau bergerak lebih dulu/);
});
test("inisiatif seri dimenangkan pemain", () => {
  const s = fight(); // musuh 3, DEX 12 => +1, jadi natural 2 = 3
  const r = rollInitiative(s, 2, () => 0.99);
  assert.equal(r.state.combat?.turn, "player");
});
test("musuh duluan: menyerang sekali, lalu giliran pemain, ronde tetap 1", () => {
  const s = fight();
  const r = rollInitiative(s, 1, () => 0.99); // pemain 2 < musuh 3; serangan musuh nat 20
  assert.match(r.message, /serigala liar bergerak lebih dulu/i);
  assert.ok(r.state.hero.hp < s.hero.hp, "HP pemain harus berkurang");
  assert.equal(r.state.combat?.turn, "player");
  assert.equal(r.state.combat?.round, 1);
});
test("inisiatif tidak bisa dilempar dua kali", () => {
  const once = rollInitiative(fight(), 20).state;
  const twice = rollInitiative(once, 1);
  assert.match(twice.message, /sudah ditentukan/);
  assert.equal(twice.state, once);
});
test("save combat lama (tanpa fase inisiatif) tetap bisa dimainkan", () => {
  const s = rollInitiative(fight(), 20).state;
  const legacy = { ...s, combat: { ...s.combat!, enemyInitiative: undefined } } as GameState;
  const r = performCombatAction(legacy, { type: "defend" }, () => 0.5);
  assert.ok(r.state.combat || r.ended);
});

// ---------- senjata: sumber tunggal items.json ----------
test("statistik senjata starter dibaca dari items.json", () => {
  const mk = (heroClass: any) => createGame({ name: "x", race: "human", heroClass,
    stats: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } });
  const f = getWeaponStats(mk("fighter")), r = getWeaponStats(mk("rogue")), m = getWeaponStats(mk("mage"));
  assert.deepEqual([f.damageDie, f.attackStat], [8, "str"]);
  assert.deepEqual([r.damageDie, r.attackStat], [4, "dex"]);
  assert.deepEqual([m.damageDie, m.attackStat], [6, "str"]);
});
test("tangan kosong: d4 + STR", () => {
  const s = hero(); s.hero.equipment = { ...s.hero.equipment, mainHand: null };
  const w = getWeaponStats(s);
  assert.deepEqual([w.id, w.damageDie, w.bonus, w.attackStat], [null, 4, 0, "str"]);
});
test("data senjata & armor di items.json valid", async () => {
  const items = (await import("@/content/items.json")).default as any[];
  for (const it of items) {
    if (it.weapon) {
      assert.ok([4, 6, 8, 10, 12].includes(it.weapon.damageDie), it.id);
      assert.ok(["str","dex","con","int","wis","cha"].includes(it.weapon.attackStat), it.id);
      assert.equal(it.slot, "mainHand", it.id);
    }
    if (it.armor) assert.ok(Number.isInteger(it.armor.acBonus), it.id);
  }
});

// ---------- armor memengaruhi AC ----------
test("AC dasar = 10 + mod DEX; bertahan +2", () => {
  const s = hero(); // DEX 12 => +1
  assert.equal(getHeroArmorClass(s), 11);
  assert.equal(getHeroArmorClass(s, true), 13);
});
test("zirah kulit + perisai kayu menambah AC +3", () => {
  let s: GameState = { ...hero(), inventory: [...hero().inventory, { id: "leather-armor", qty: 1 }, { id: "wooden-shield", qty: 1 }] };
  s = equipItem(s, "leather-armor"); s = equipItem(s, "wooden-shield");
  assert.equal(s.hero.equipment.body, "leather-armor");
  assert.equal(s.hero.equipment.offHand, "wooden-shield");
  assert.equal(getArmorBonus(s), 3);
  assert.equal(getHeroArmorClass(s), 14);
});
test("armor benar-benar mengubah hasil serangan musuh di combat", () => {
  // musuh nat 8 + 3 = 11: kena AC 11 (tanpa armor), meleset AC 14 (berarmor)
  const rng = () => 0.375;
  const setup = (armored: boolean) => {
    let s = rollInitiative(fight(), 20, rng).state;
    if (armored) s = { ...s, hero: { ...s.hero, equipment: { ...s.hero.equipment, body: "leather-armor", offHand: "wooden-shield" } } };
    return performCombatAction(s, { type: "attack", attackRoll: 1, damageRolls: [] }, rng); // pemain meleset, musuh balas
  };
  const bare = setup(false), armored = setup(true);
  assert.ok(bare.state.hero.hp < hero().hero.hp, "tanpa armor harus kena");
  assert.equal(armored.state.hero.hp, hero().hero.hp, "berarmor harus meleset");
});
test("ganti perlengkapan diblokir saat combat", () => {
  let s = rollInitiative(fight(), 20).state;
  s = { ...s, inventory: [...s.inventory, { id: "leather-armor", qty: 1 }] };
  const after = equipItem(s, "leather-armor");
  assert.equal(after, s);
  assert.equal(after.hero.equipment.body, "traveler-clothes");
});

// ---------- level up ----------
const mkHero = (heroClass: any, xp = 0, con = 14): GameState => {
  const g = createGame({ name: "x", race: "human", heroClass,
    stats: { str: 14, dex: 12, con, int: 14, wis: 10, cha: 10 } });
  return { ...g, hero: { ...g.hero, xp } };
};
test("tabel XP sesuai GDD: 300/900/2700/6500, maks level 5", () => {
  assert.deepEqual([...XP_TABLE], [0, 300, 900, 2700, 6500]);
  const at = (xp: number) => levelForXp(xp);
  assert.deepEqual([0, 299, 300, 899, 900, 2699, 2700, 6499, 6500, 99999].map(at), [1,1,2,2,3,3,4,4,5,5]);
});
test("level up: HP maks dan HP saat ini naik (Fighter CON 14 = +6+2)", () => {
  const r = applyLevelUps(mkHero("fighter", 300));
  assert.equal(r.state.hero.level, 2);
  assert.equal(r.state.hero.maxHp, 12 + 8);
  assert.equal(r.state.hero.hp, 12 + 8);
  assert.equal(r.state.events.at(-1)?.type, "level-up");
  assert.match(r.messages[0], /level 2/);
});
test("lompat beberapa level sekaligus, berhenti di level 5", () => {
  const r = applyLevelUps(mkHero("rogue", 50000));
  assert.equal(r.state.hero.level, 5);
  assert.equal(r.messages.length, 4);
  assert.match(r.messages.at(-1)!, /\+3/);
  assert.equal(applyLevelUps(r.state).messages.length, 0);
});
test("tanpa XP cukup: tidak ada perubahan", () => {
  const s = mkHero("mage", 299);
  const r = applyLevelUps(s);
  assert.equal(r.state, s);
});
test("HP minimum +1 meski CON sangat rendah", () => {
  const r = applyLevelUps(mkHero("mage", 300, 3)); // mod -4, 4-4=0 -> 1
  assert.equal(r.state.hero.maxHp - mkHero("mage", 0, 3).hero.maxHp, 1);
});
test("progres XP untuk UI", () => {
  const p = xpProgress({ ...mkHero("fighter", 450), hero: { ...mkHero("fighter", 450).hero, level: 2 } });
  assert.deepEqual(p, { xp: 450, floor: 300, next: 900 });
  assert.equal(xpProgress(applyLevelUps(mkHero("fighter", 9999)).state).next, null);
});
test("menang combat yang melewati ambang XP memicu level up", () => {
  let s = mkHero("fighter", 290);
  s = applyAction({ ...s, locationId: "kota-ambar" }, { type: "travel", to: "hutan-rimbun" }, () => 0).state;
  s = rollInitiative(s, 20, () => 0.5).state;
  let last: any, guard = 0;
  while (s.combat && guard++ < 50) { last = performCombatAction(s, { type: "attack", attackRoll: 20, damageRolls: [8, 8] }, () => 0.5); s = last.state; }
  assert.equal(s.hero.level, 2);
  assert.match(last.message, /Naik ke level 2/);
  assert.equal(s.events.filter((e) => e.type === "level-up").length, 1);
});

// ---------- Mage: jatah spell ----------
test("jatah spell Mage: 2 di level 1, bertambah tiap level", () => {
  assert.deepEqual([1,2,3,4,5].map((l) => maxSpellSlots("mage", l)), [2,3,4,5,6]);
  assert.equal(maxSpellSlots("fighter", 3), 0);
  assert.equal(getResources(mkHero("mage")).spellSlots, 2);
});
test("save lama tanpa resources: Mage dianggap penuh", () => {
  const s = mkHero("mage"); delete (s.hero as any).resources;
  assert.equal(getResources(s).spellSlots, 2);
});
test("level up Mage menambah jatah spell saat ini", () => {
  const r = applyLevelUps(mkHero("mage", 300));
  assert.equal(getResources(r.state).spellSlots, 3);
  assert.match(r.messages[0], /Jatah spell \+1/);
});
const mageFight = (): GameState => {
  const s = applyAction({ ...mkHero("mage"), locationId: "kota-ambar" }, { type: "travel", to: "hutan-rimbun" }, () => 0).state;
  return rollInitiative(s, 20, () => 0.5).state;
};
test("Arcana memakai 1 jatah spell setiap dicoba (berhasil atau gagal)", () => {
  const s = mageFight();
  const miss = performCombatAction(s, { type: "skill", skill: "arcana", checkRoll: 1, damageRolls: [1] }, () => 0.5);
  assert.equal(getResources(miss.state).spellSlots, 1);
  assert.match(miss.message, /tersisa: 1/);
  const hit = performCombatAction(miss.state, { type: "skill", skill: "arcana", checkRoll: 20, damageRolls: [6] }, () => 0.5);
  assert.equal(getResources(hit.state).spellSlots, 0);
});
test("jatah spell habis: Arcana ditolak dan giliran tidak terpakai", () => {
  let s = mageFight();
  s = { ...s, hero: { ...s.hero, resources: { spellSlots: 0, secondWindAvailable: true } } };
  const r = performCombatAction(s, { type: "skill", skill: "arcana", checkRoll: 20, damageRolls: [6] }, () => 0.5);
  assert.match(r.message, /Jatah spell habis/);
  assert.equal(r.state, s);
  assert.equal(r.state.combat?.turn, "player");
});
test("tidur memulihkan jatah spell Mage", () => {
  let s = { ...mkHero("mage"), hero: { ...mkHero("mage").hero, resources: { spellSlots: 0, secondWindAvailable: true } } };
  const r = applyAction(s, { type: "sleep" });
  assert.equal(getResources(r.state).spellSlots, 2);
  assert.match(r.message, /jatah spell pulih/);
});

// ---------- Fighter: Second Wind ----------
const hurt = (hp = 5): GameState => { const s = mkHero("fighter"); return { ...s, hero: { ...s.hero, hp } }; };
test("Second Wind memulihkan d10 + level HP dan hanya sekali", () => {
  const a = performSecondWind(hurt(5), 6);
  assert.ok(a.success);
  assert.equal(a.state.hero.hp, 5 + 6 + 1);
  const b = performSecondWind(a.state, 6);
  assert.ok(!b.success);
  assert.match(b.message, /sudah dipakai/);
});
test("Second Wind tidak melebihi HP maksimal & ditolak saat HP penuh", () => {
  assert.equal(performSecondWind(hurt(11), 10).state.hero.hp, 12);
  const full = performSecondWind(mkHero("fighter"), 5);
  assert.ok(!full.success);
  assert.equal(getResources(full.state).secondWindAvailable, true); // tidak terbuang
});
test("Second Wind hanya untuk Fighter dan roll harus valid", () => {
  const m = mkHero("mage"); const mh = { ...m, hero: { ...m.hero, hp: 1 } };
  assert.ok(!performSecondWind(mh, 5).success);
  assert.ok(!performSecondWind(hurt(), 11).success);
  assert.ok(!performSecondWind(hurt(), 0).success);
});
test("Second Wind via applyAction mencatat event ability; tidur memulihkannya", () => {
  const used = applyAction(hurt(), { type: "second-wind", roll: 4 });
  assert.equal(used.state.events.at(-1)?.type, "ability");
  assert.equal(getResources(used.state).secondWindAvailable, false);
  const slept = applyAction(used.state, { type: "sleep" });
  assert.equal(getResources(slept.state).secondWindAvailable, true);
  assert.match(slept.message, /Second Wind pulih/);
});
test("Second Wind di combat menghabiskan giliran (musuh membalas)", () => {
  let s = mkHero("fighter");
  s = applyAction({ ...s, locationId: "kota-ambar" }, { type: "travel", to: "hutan-rimbun" }, () => 0).state;
  s = rollInitiative(s, 20, () => 0.5).state;
  s = { ...s, hero: { ...s.hero, hp: 4 } };
  const r = performCombatAction(s, { type: "second-wind", roll: 5 }, () => 0.99);
  assert.match(r.message, /Second Wind/);
  assert.match(r.message, /menyerang/); // giliran musuh berjalan
  assert.equal(getResources(r.state).secondWindAvailable, false);
});
test("Second Wind gagal di combat tidak menghabiskan giliran", () => {
  let s = mkHero("fighter");
  s = applyAction({ ...s, locationId: "kota-ambar" }, { type: "travel", to: "hutan-rimbun" }, () => 0).state;
  s = rollInitiative(s, 20, () => 0.5).state; // HP penuh
  const r = performCombatAction(s, { type: "second-wind", roll: 5 });
  assert.equal(r.state, s);
  assert.equal(r.state.combat?.turn, "player");
});

// ---------- senjata rusak ----------
const armedFight = (durability?: number): GameState => {
  let s = mkHero("fighter");
  if (durability !== undefined) s = { ...s, itemDurability: { "iron-sword": durability } };
  s = applyAction({ ...s, locationId: "kota-ambar" }, { type: "travel", to: "hutan-rimbun" }, () => 0).state;
  return rollInitiative(s, 20, () => 0.5).state;
};
test("durability 0 = senjata rusak: d4 + STR, tanpa bonus senjata", () => {
  const w = getWeaponStats(armedFight(0));
  assert.deepEqual([w.broken, w.damageDie, w.attackStat], [true, 4, "str"]);
  assert.equal(getWeaponStats(armedFight(5)).broken, false);
  assert.equal(getWeaponStats(armedFight(5)).damageDie, 8);
});
test("senjata patah saat durability mencapai 0 dan pemain diberi tahu", () => {
  const r = performCombatAction(armedFight(1), { type: "attack", attackRoll: 3, damageRolls: [] }, () => 0.5);
  assert.equal(r.state.itemDurability?.["iron-sword"], 0);
  assert.match(r.message, /Senjatamu rusak dan tak bisa dipakai/);
});
test("menyerang dengan senjata rusak: pesan, dan durability tidak negatif", () => {
  const r = performCombatAction(armedFight(0), { type: "attack", attackRoll: 1, damageRolls: [] }, () => 0.5);
  assert.match(r.message, /tangan kosong/);
  assert.equal(r.state.itemDurability?.["iron-sword"], 0);
  assert.doesNotMatch(r.message, /kehilangan 2 durability/);
});
test("durability terkikis normal: -1 per serangan, -2 untuk nat 1", () => {
  assert.equal(performCombatAction(armedFight(), { type: "attack", attackRoll: 5, damageRolls: [] }, () => 0.5).state.itemDurability?.["iron-sword"], 19);
  assert.equal(performCombatAction(armedFight(), { type: "attack", attackRoll: 1, damageRolls: [] }, () => 0.5).state.itemDurability?.["iron-sword"], 18);
});

// ---------- survival: verifikasi klaim sebelumnya ----------
test("tidur menambah haus +32 dan lapar +16 (sesuai GDD)", () => {
  const s = mkHero("fighter");
  const r = applyAction(s, { type: "sleep" });
  assert.equal(r.state.survival.thirst - s.survival.thirst, 32);
  assert.equal(r.state.survival.hunger - s.survival.hunger, 16);
  assert.equal(r.state.time - s.time, 480);
});
test("peringatan lapar/haus muncul di 50 dan 75, tidak sebelum itu", () => {
  const w = (hunger: number, thirst: number) => warnings({ ...mkHero("fighter"), survival: { hunger, thirst } });
  assert.deepEqual(w(49, 49), []);
  assert.deepEqual(w(50, 0), ["Perutmu mulai keroncongan."]);
  assert.match(w(75, 0)[0], /berkunang-kunang/);
  assert.deepEqual(w(0, 50), ["Tenggorokanmu kering."]);
  assert.match(w(0, 75)[0], /pening/);
});
test("lapar/haus 100: HP berkurang tepat 1 per jam", () => {
  const s = { ...mkHero("fighter"), survival: { hunger: 100, thirst: 0 } };
  const after = passTime(s, 3);
  assert.equal(s.hero.hp - after.hero.hp, 3);
  const fine = passTime({ ...s, survival: { hunger: 90, thirst: 0 } }, 3); // 90 -> 96, belum 100
  assert.equal(fine.hero.hp, s.hero.hp);
});
console.log(`\n${passed} tes lulus`);
