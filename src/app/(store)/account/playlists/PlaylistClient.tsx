"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import Button from "@/components/ui/Button";
import Modal from "@/components/ui/Modal";
import { api, ApiClientError } from "@/lib/api";
import type { DevotionalTrack } from "@/server/services/devotional";

/** New playlist form (account page). */
export function NewPlaylist() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function create() {
    setBusy(true); setError(null);
    try { const p = await api.post<{ id: string }>("/account/playlists", { name }); router.push(`/account/playlists/${p.id}`); }
    catch (e) { setError(e instanceof ApiClientError ? e.message : "Could not create the playlist."); setBusy(false); }
  }
  return (
    <form onSubmit={(e) => { e.preventDefault(); create(); }} className="flex flex-wrap items-end gap-2">
      <div className="min-w-48 flex-1"><label htmlFor="pl-name" className="label">New playlist</label><input id="pl-name" className="input" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Evening aarti" /></div>
      <Button type="submit" loading={busy} disabled={!name.trim()}>Create</Button>
      {error && <p role="alert" className="field-error w-full">{error}</p>}
    </form>
  );
}

export function RemoveFavorite({ id, title }: { id: string; title: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return <Button variant="ghost" size="sm" loading={busy} onClick={async () => { setBusy(true); await api.delete(`/account/favorites/${id}`).catch(() => {}); router.refresh(); }}>Remove<span className="sr-only"> {title} from favourites</span></Button>;
}

/** Rename, reorder, remove, share and delete one playlist. Every change is saved at once. */
export function PlaylistEditor({ id, name, tracks, shareToken }: { id: string; name: string; tracks: DevotionalTrack[]; shareToken: string | null }) {
  const router = useRouter();
  const [title, setTitle] = useState(name);
  const [items, setItems] = useState(tracks);
  const [token, setToken] = useState(shareToken);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const save = async (body: Record<string, unknown>) => {
    setError(null); setMsg(null);
    try { const r = await api.patch<{ shareToken: string | null }>(`/account/playlists/${id}`, body); router.refresh(); return r; }
    catch (e) { setError(e instanceof ApiClientError ? e.message : "Could not save. Try again."); throw e; }
  };
  const move = (i: number, d: -1 | 1) => {
    const next = [...items];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    setItems(next);
    save({ items: next.map((t) => t.id) }).catch(() => setItems(items));
  };
  const remove = (i: number) => { const next = items.filter((_, j) => j !== i); setItems(next); save({ items: next.map((t) => t.id) }).catch(() => setItems(items)); };
  const link = token ? `${typeof window === "undefined" ? "" : window.location.origin}/playlists/${token}` : "";
  async function toggleShare() {
    const r = await save({ shared: !token }).catch(() => null);
    if (r) setToken(r.shareToken);
  }
  return (
    <div className="space-y-6">
      {error && <p role="alert" className="alert-error">{error}</p>}
      {msg && <p role="status" className="text-sm text-muted">{msg}</p>}
      <form onSubmit={(e) => { e.preventDefault(); save({ name: title }).then(() => setMsg("Name saved.")).catch(() => {}); }} className="flex flex-wrap items-end gap-2">
        <div className="min-w-48 flex-1"><label htmlFor="pl-title" className="label">Name</label><input id="pl-title" className="input" maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} /></div>
        <Button type="submit" variant="outline" disabled={!title.trim() || title === name}>Save name</Button>
      </form>
      <section aria-labelledby="share-h" className="panel p-4 text-sm">
        <h2 id="share-h" className="font-sans font-semibold">Sharing</h2>
        {token ? (
          <div className="mt-2 space-y-2">
            <p>Anyone with this link can listen. Turning sharing off stops the link working.</p>
            <p className="break-all font-mono text-xs">{link}</p>
            <div className="flex gap-2"><Button size="sm" variant="outline" onClick={() => navigator.clipboard.writeText(link).then(() => setMsg("Link copied."))}>Copy link</Button><Button size="sm" variant="ghost" onClick={toggleShare}>Stop sharing</Button></div>
          </div>
        ) : <div className="mt-2 flex flex-wrap items-center gap-2"><p>Only you can see this playlist.</p><Button size="sm" variant="outline" onClick={toggleShare} >Get a share link</Button></div>}
      </section>
      {items.length > 0 && (
        <section aria-labelledby="order-h">
          <h2 id="order-h" className="mb-2 font-sans font-semibold">Order</h2>
          <ol className="divide-y divide-border rounded-2xl border border-sandal-200 bg-surface">
            {items.map((t, i) => (
              <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
                <span>{i + 1}. {t.title}</span>
                <span className="flex gap-1">
                  <Button size="sm" variant="ghost" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move ${t.title} up`}>↑</Button>
                  <Button size="sm" variant="ghost" disabled={i === items.length - 1} onClick={() => move(i, 1)} aria-label={`Move ${t.title} down`}>↓</Button>
                  <Button size="sm" variant="ghost" onClick={() => remove(i)}>Remove<span className="sr-only"> {t.title}</span></Button>
                </span>
              </li>
            ))}
          </ol>
        </section>
      )}
      <Button variant="ghost" onClick={() => setDeleting(true)}>Delete playlist</Button>
      <Modal open={deleting} onClose={() => setDeleting(false)} title={`Delete ${name}?`}>
        <p className="text-sm text-muted">The playlist and its share link are removed. The aartis and mantras themselves are not affected.</p>
        <div className="mt-5 flex justify-end gap-2"><Button variant="outline" onClick={() => setDeleting(false)}>Keep</Button>
          <Button variant="danger" onClick={async () => { await api.delete(`/account/playlists/${id}`).catch(() => {}); router.push("/account/playlists"); }}>Delete</Button></div>
      </Modal>
    </div>
  );
}
