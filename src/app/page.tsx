import Link from "next/link";

export default function HomePage() {
  return (
    <div className="space-y-3 pt-16 text-center">
      <h1 className="text-3xl font-bold">DnD Solo</h1>
      <Link href="/create" className="block rounded-lg bg-amber-600 p-3 font-bold text-black">Karakter baru</Link>
      <Link href="/play" className="block rounded-lg border border-zinc-700 p-3">Lanjutkan</Link>
    </div>
  );
}
