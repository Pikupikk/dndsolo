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

export function hasServices(id: string): boolean {
  return id === "desa-hilir" || id === "kota-ambar";
}
