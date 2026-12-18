export type InterpretedAction =
  | { type: "travel"; targetLocationId: string }
  | { type: "enter-place"; placeId: string }
  | { type: "eat" }
  | { type: "drink" }
  | { type: "sleep" }
  | { type: "use-item"; itemId: string }
  | {
      type: "interact";
      objectId: string;
      verb: "inspect" | "read" | "search";
      skill: null;
    }
  | { type: "explore"; description?: string }
  | { type: "free"; intent: string }
  | {
      type: "talk";
      targetId: string;
      targetName: string;
      message: string;
    }
  | { type: "unknown"; reason: string };

export interface ActionInterpreterContext {
  playerInput: string;

  character: {
    name: string;
    heroClass: string;
  };

  location: {
    id: string;
    name: string;
    currentPlaceId: string | null;
    currentPlaceName: string | null;
    places: { id: string; name: string; kind: string; services: string[]; description: string }[];
    connectedLocations: {
      id: string;
      name: string;
    }[];
  };

  inventory: {
    id: string;
    qty: number;
  }[];

  worldObjects: {
    id: string;
    name: string;
    locationId: string;
    status: string;
    description: string;
    availableActions: string[];
  }[];

  npcs: {
    id: string;
    name: string;
    role: string;
    locationId: string;
    availability: string;
    knowledge: string[];
  }[];
}

export const ACTION_INTERPRETER_PROMPT = `
Kamu adalah penerjemah aksi pemain untuk game DnD Solo.

Tugas:
Ubah input pemain menjadi SATU JSON aksi.

Jangan bercerita.
Jangan mengubah GameState.
Jangan menentukan keberhasilan aksi.
Jangan mengarang target.

Gunakan hanya ID dari GAME CONTEXT.

JENIS AKSI:

1. travel
Gunakan jika pemain ingin berpindah lokasi.
targetLocationId harus berasal dari daftar connectedLocations.
Daftar ini mencakup semua lokasi yang dapat dicapai melalui rute
yang sah, termasuk lokasi yang memerlukan transit.

2. enter-place
Gunakan saat pemain masuk, keluar, atau berpindah ke tempat spesifik
yang terdaftar pada location.places. Untuk keluar ke jalan umum,
gunakan placeId "city-street" jika tersedia. Jangan mengarang placeId.

3. eat
Gunakan jika pemain ingin membeli atau memakan makanan
melalui layanan yang tersedia.

4. drink
Gunakan jika pemain ingin minum.

5. sleep
Gunakan jika pemain ingin tidur atau beristirahat.

6. use-item
Gunakan jika pemain ingin memakai barang dari inventory.
itemId harus tersedia di inventory.

7. explore
Gunakan jika pemain ingin melihat, mengamati, atau
menjelajahi lingkungan secara umum.

8. talk
Gunakan jika pemain ingin berbicara dengan NPC terdaftar.
targetId harus cocok dengan NPC di npcs.
targetName harus menggunakan nama NPC.
message berisi maksud atau ucapan pemain.

Pahami bahasa alami dan sinonim.
Contoh:
"Mendekati penjaga kota lalu bertanya"
berarti talk kepada NPC penjaga kota jika tersedia.

Jangan menolak target hanya karena pemain tidak menyebut
nama NPC secara persis.

9. interact
Gunakan hanya untuk memeriksa, membaca, atau mencari objek.
objectId harus cocok dengan objek di worldObjects.
verb hanya boleh:
- inspect
- read
- search

skill harus selalu null.

10. free
Gunakan untuk setiap tindakan/ucapan yang tidak membutuhkan aksi
mekanis yang sudah tersedia. Contoh: menawarkan bantuan, bertanya,
menjawab NPC, persuasi, intimidasi, ancaman, pencurian, menyerang,
menyelidiki, berbohong, menyamar, menolong, atau tindakan kreatif.
Isi intent dengan maksud pemain. Jangan mengubahnya menjadi pertanyaan
balik yang tidak sesuai maksud pemain.

11. unknown
Hanya untuk input kosong atau benar-benar di luar permainan.
Jika ragu, pilih free. Jangan menolak input in-game.

ATURAN PENTING:
- Jangan menciptakan NPC, objek, lokasi, atau ID baru.
- Jangan menganggap NPC berada di lokasi jika tidak tercantum.
- Jangan mengklaim aksi berhasil.
- Jangan menolak input in-game karena tidak memiliki kategori khusus.
- Gunakan free untuk aksi yang belum memiliki mekanik Engine.
- Jangan memproses combat.
- Jangan memproses pengambilan loot.
- Jangan memproses transaksi dagang.
- Jangan membuka kunci atau mengubah status objek.
- Jangan mengubah inventory atau gold.

FORMAT OUTPUT JSON:

Talk:
{"type":"talk","targetId":"ID_NPC","targetName":"Nama NPC","message":"Maksud ucapan"}

Interact:
{"type":"interact","objectId":"ID_OBJEK","verb":"inspect","skill":null}

Explore:
{"type":"explore","description":"Mengamati sekitar"}

Free:
{"type":"free","intent":"Maksud pemain dalam kalimat singkat"}

Unknown:
{"type":"unknown","reason":"Alasan singkat"}

Travel:
{"type":"travel","targetLocationId":"ID_LOKASI"}

Enter or leave a specific place:
{"type":"enter-place","placeId":"PLACE_ID"}

Use item:
{"type":"use-item","itemId":"ID_ITEM"}

Eat:
{"type":"eat"}

Drink:
{"type":"drink"}

Sleep:
{"type":"sleep"}

GAME CONTEXT:
{{CONTEXT}}

PLAYER INPUT:
{{PLAYER_INPUT}}

Keluarkan JSON valid saja tanpa Markdown atau penjelasan.
`;

export function isValidInterpretedAction(
  value: unknown,
): value is InterpretedAction {
  if (!value || typeof value !== "object") {
    return false;
  }

  const action = value as Record<string, unknown>;

  switch (action.type) {
    case "travel":
      return (
        typeof action.targetLocationId === "string" &&
        action.targetLocationId.length > 0
      );

    case "eat":
    case "drink":
    case "sleep":
      return true;

    case "enter-place":
      return typeof action.placeId === "string" && action.placeId.length > 0;

    case "use-item":
      return typeof action.itemId === "string" && action.itemId.length > 0;

    case "interact":
      return (
        typeof action.objectId === "string" &&
        action.objectId.length > 0 &&
        ["inspect", "read", "search"].includes(String(action.verb)) &&
        action.skill === null
      );

    case "explore":
      return (
        action.description === undefined ||
        typeof action.description === "string"
      );

    case "free":
      return typeof action.intent === "string" && action.intent.trim().length > 0;

    case "talk":
      return (
        typeof action.targetId === "string" &&
        action.targetId.length > 0 &&
        typeof action.targetName === "string" &&
        action.targetName.length > 0 &&
        typeof action.message === "string" &&
        action.message.length > 0
      );

    case "unknown":
      return typeof action.reason === "string" && action.reason.length > 0;

    default:
      return false;
  }
}

export function validateInterpretedAction(
  action: InterpretedAction,
  context: ActionInterpreterContext,
): { valid: boolean; message: string } {
  switch (action.type) {
    case "travel": {
      const destination = context.location.connectedLocations.find(
        (location) => location.id === action.targetLocationId,
      );

      return destination
        ? {
            valid: true,
            message: "Tujuan perjalanan tersedia.",
          }
        : {
            valid: false,
            message: "Lokasi tujuan tidak dapat dicapai dari sini melalui jaringan jalan.",
          };
    }

    case "enter-place": {
      const place = context.location.places.find((item) => item.id === action.placeId);
      return place
        ? { valid: true, message: `Tempat tersedia: ${place.name}.` }
        : { valid: false, message: "Tempat tersebut tidak tersedia di lokasi ini." };
    }

    case "use-item": {
      const item = context.inventory.find(
        (item) => item.id === action.itemId && item.qty > 0,
      );

      return item
        ? {
            valid: true,
            message: "Item ditemukan di inventory.",
          }
        : {
            valid: false,
            message: "Item tidak dimiliki karakter.",
          };
    }

    case "interact": {
      const object = context.worldObjects.find(
        (item) =>
          item.id === action.objectId &&
          item.locationId === context.location.id,
      );

      if (!object) {
        return {
          valid: false,
          message: "Objek tidak tersedia di lokasi ini.",
        };
      }

      return object.availableActions.includes(action.verb)
        ? {
            valid: true,
            message: "Objek tersedia untuk diperiksa.",
          }
        : {
            valid: false,
            message: "Tindakan tersebut tidak tersedia pada objek ini.",
          };
    }

    case "talk": {
      const npc = context.npcs.find(
        (item) =>
          item.id === action.targetId &&
          item.locationId === context.location.id,
      );

      return npc
        ? {
            valid: true,
            message: "NPC tersedia untuk diajak berbicara.",
          }
        : {
            valid: false,
            message: "NPC tersebut tidak ada di lokasi ini.",
          };
    }

    case "eat":
    case "drink":
    case "sleep":
    case "explore":
    case "free":
      return {
        valid: true,
        message: "Aksi diterima untuk pemeriksaan lanjutan.",
      };

    case "unknown":
      return {
        valid: false,
        message: action.reason,
      };
  }
}
