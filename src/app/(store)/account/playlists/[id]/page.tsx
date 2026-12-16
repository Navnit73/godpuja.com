import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import PlaylistPlayer from "@/components/store/PlaylistPlayer";
import { ApiError } from "@/server/api";
import { requireAccount } from "@/server/auth/guard";
import { getMyPlaylist } from "@/server/services/playlists";
import AccountShell, { Loading } from "../../AccountShell";
import { PlaylistEditor } from "../PlaylistClient";

export const metadata: Metadata = { title: "Playlist", robots: { index: false, follow: false } };

async function Content({ params }: PageProps<"/account/playlists/[id]">) {
  const { id } = await params;
  const user = await requireAccount(`/account/playlists/${id}`);
  const p = await getMyPlaylist(String(user._id), id).catch((e) => { if (e instanceof ApiError && e.code === "NOT_FOUND") notFound(); throw e; });
  return (
    <div className="space-y-8">
      {p.tracks.length === 0 ? <p className="text-sm text-muted">This playlist is empty. Use “Add to playlist” on any aarti or mantra.</p> : <PlaylistPlayer tracks={p.tracks} />}
      {p.missing > 0 && <p className="text-xs text-muted">{p.missing} item(s) are no longer published and are hidden.</p>}
      <PlaylistEditor id={p.id} name={p.name} tracks={p.tracks} shareToken={p.shareToken} />
    </div>
  );
}

export default function PlaylistPage(props: PageProps<"/account/playlists/[id]">) {
  return <AccountShell active="playlists" title="Playlist" crumbs={[{ name: "Aarti & playlists", href: "/account/playlists" }, { name: "Playlist" }]}><Suspense fallback={<Loading />}><Content {...props} /></Suspense></AccountShell>;
}
