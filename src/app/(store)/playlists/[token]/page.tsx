import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { io } from "next/cache";
import { Suspense } from "react";
import PageBand from "@/components/store/PageBand";
import PlaylistPlayer from "@/components/store/PlaylistPlayer";
import { findSharedPlaylist } from "@/server/services/playlists";

export const metadata: Metadata = { title: "Shared playlist", robots: { index: false, follow: false } };

/** A playlist someone shared. Only the playlist's name and items are shown, nothing about its owner. */
async function Content({ params }: PageProps<"/playlists/[token]">) {
  await io();
  const p = await findSharedPlaylist((await params).token);
  if (!p) notFound();
  return (
    <main id="main" tabIndex={-1} className="w-full flex-1">
      <PageBand title={p.name} description="A shared aarti and mantra playlist" crumbs={[{ name: "Home", href: "/" }, { name: "Shared playlist" }]} />
      <div className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6">
        {p.tracks.length === 0 ? <p className="text-muted">This playlist is empty.</p> : <PlaylistPlayer tracks={p.tracks} />}
      </div>
    </main>
  );
}

export default function SharedPlaylistPage(props: PageProps<"/playlists/[token]">) {
  return <Suspense fallback={<div className="mx-auto w-full max-w-3xl flex-1 px-4 py-12 text-muted" role="status">Loading…</div>}><Content {...props} /></Suspense>;
}
