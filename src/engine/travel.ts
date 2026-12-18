import locations from "@/content/locations.json";

export function getLocation(id: string) {
  const location = locations.find((l) => l.id === id);

  if (!location) {
    throw new Error(`Lokasi dengan ID "${id}" tidak ditemukan.`);
  }

  return location;
}

export function neighbors(id: string) {
  return getLocation(id).links.map(getLocation);
}

/** Mencari rute terpendek pada peta tanpa melewati lokasi yang tidak terhubung. */
export function findRoute(fromId: string, toId: string): string[] | null {
  if (!locations.some((location) => location.id === fromId)) return null;
  if (!locations.some((location) => location.id === toId)) return null;
  if (fromId === toId) return [fromId];

  const queue: string[][] = [[fromId]];
  const visited = new Set<string>([fromId]);

  while (queue.length > 0) {
    const path = queue.shift()!;
    const currentId = path[path.length - 1];
    const current = getLocation(currentId);

    for (const nextId of current.links) {
      if (visited.has(nextId)) continue;
      const nextPath = [...path, nextId];
      if (nextId === toId) return nextPath;
      visited.add(nextId);
      queue.push(nextPath);
    }
  }

  return null;
}

/** Semua tujuan yang bisa dicapai, termasuk yang memerlukan lokasi transit. */
export function reachableLocations(fromId: string) {
  return locations
    .filter((location) => location.id !== fromId && findRoute(fromId, location.id) !== null)
    .map((location) => ({ id: location.id, name: location.name }));
}

export function hasServices(id: string): boolean {
  return id === "desa-hilir" || id === "kota-ambar";
}
