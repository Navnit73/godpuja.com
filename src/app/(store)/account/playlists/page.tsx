import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import PlaylistPlayer from "@/components/store/PlaylistPlayer";
import { requireAccount } from "@/server/auth/guard";
import { listFavorites, listMyPlaylists } from "@/server/services/playlists";
import AccountShell, { Loading } from "../AccountShell";
import { NewPlaylist, RemoveFavorite } from "./PlaylistClient";

export const metadata: Metadata = { title: "Aarti & playlists", robots: { index: false, follow: false } };

async function Content() {
  const user = await requireAccount("/account/playlists");
  const id = String(user._id);
  const [favorites, playlists] = await Promise.all([listFavorites(id), listMyPlaylists(id)]);
  return (
    <div className="space-y-8">
      <section aria-labelledby="pls" className="space-y-4">
        <h2 id="pls" className="font-sans text-lg font-semibold">Your playlists</h2>
        {playlists.length === 0 ? <p className="text-sm text-muted">No playlists yet. Create one here, or use “Add to playlist” on any aarti or mantra.</p> : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {playlists.map((p) => (
              <li key={p.id} className="panel p-4">
                <Link href={`/account/playlists/${p.id}`} className="font-medium hover:text-primary">{p.name}</Link>
                <p className="text-xs text-muted">{p.count} item{p.count === 1 ? "" : "s"}{p.shared ? " · shared" : ""}</p>
              </li>
            ))}
          </ul>
        )}
        <NewPlaylist />
      </section>
      <section aria-labelledby="favs" className="space-y-4">
        <h2 id="favs" className="font-sans text-lg font-semibold">Favourites</h2>
        {favorites.length === 0 ? <p className="text-sm text-muted">Tap “Add to favourites” on an <Link href="/aarti" className="underline">aarti</Link> or <Link href="/mantras" className="underline">mantra</Link> to keep it here.</p> : (
          <>
            <PlaylistPlayer tracks={favorites} />
            <ul className="flex flex-wrap gap-2">{favorites.map((f) => <li key={f.id} className="chip gap-1">{f.title}<RemoveFavorite id={f.id} title={f.title} /></li>)}</ul>
          </>
        )}
      </section>
    </div>
  );
}

export default function PlaylistsPage() {
  return <AccountShell active="playlists" title="Aarti & playlists" crumbs={[{ name: "Aarti & playlists" }]}><Suspense fallback={<Loading />}><Content /></Suspense></AccountShell>;
}
