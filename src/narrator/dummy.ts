import type { Narrator } from "./narrator";

// Pengganti sementara sampai AI disambungkan.
export const dummyNarrator: Narrator = {
  async reply(input) {
    return `Kau mencoba: "${input}". Sang Dungeon Master belum hadir untuk menjawab.`;
  },
};