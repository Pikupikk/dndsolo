import encounterData from "@/content/encounters.json";
import { type Rng } from "./dice";

interface PoolEntry {
  enemyId: string;
  weight: number;
}

interface EncounterZone {
  chance: number;
  pool: PoolEntry[];
}

const ZONES = (
  encounterData as { locations: Record<string, EncounterZone> }
).locations;

export function getEncounterZone(locationId: string): EncounterZone | null {
  return ZONES[locationId] ?? null;
}

/**
 * Menentukan apakah pemain dihadang saat tiba di sebuah lokasi.
 * Mengembalikan id musuh, atau null jika perjalanan aman.
 * Server yang mengundi; AI tidak ikut menentukan.
 */
export function rollEncounter(
  locationId: string,
  rng: Rng = Math.random,
): string | null {
  const zone = getEncounterZone(locationId);
  if (!zone || zone.chance <= 0 || zone.pool.length === 0) return null;
  if (rng() >= zone.chance) return null;

  const totalWeight = zone.pool.reduce((sum, entry) => sum + entry.weight, 0);
  if (totalWeight <= 0) return null;

  let cursor = rng() * totalWeight;
  for (const entry of zone.pool) {
    cursor -= entry.weight;
    if (cursor < 0) return entry.enemyId;
  }
  return zone.pool[zone.pool.length - 1].enemyId;
}
