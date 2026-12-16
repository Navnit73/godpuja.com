"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import Button from "@/components/ui/Button";
import Modal from "@/components/ui/Modal";
import { api, ApiClientError } from "@/lib/api";
import { useAuthState } from "@/lib/auth-state";
import type { PlaylistSummary } from "@/server/services/playlists";

/** Favourite, add to a playlist, share. Signed-out visitors are sent to sign in (share works for everyone). */
export default function DevotionalActions({ id, title }: { id: string; title: string }) {
  const router = useRouter();
  const path = usePathname();
  const auth = useAuthState();
  const [fav, setFav] = useState(false);
  const [lists, setLists] = useState<PlaylistSummary[] | null>(null);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (auth !== "in") return;
    let live = true;
    api.get<{ ids: string[] }>("/account/favorites").then((r) => live && setFav(r.ids.includes(id))).catch(() => {});
    return () => { live = false; };
  }, [auth, id]);

  const signIn = () => router.push(`/login?next=${encodeURIComponent(path)}`);
  const fail = (e: unknown) => { if (e instanceof ApiClientError && e.status === 401) signIn(); else setMsg(e instanceof ApiClientError ? e.message : "Something went wrong. Try again."); };

  async function toggleFav() {
    if (auth === "out") return signIn();
    setMsg(null);
    const was = fav;
    setFav(!was);
    try { if (was) await api.delete(`/account/favorites/${id}`); else await api.post("/account/favorites", { devotionalId: id }); }
    catch (e) { setFav(was); fail(e); }
  }
  async function openLists() {
    if (auth === "out") return signIn();
    setMsg(null); setOpen(true);
    try { setLists(await api.get<PlaylistSummary[]>("/account/playlists")); } catch (e) { setOpen(false); fail(e); }
  }
  async function addTo(listId: string) {
    setBusy(true);
    try { await api.post(`/account/playlists/${listId}/items`, { devotionalId: id }); setOpen(false); setMsg("Added to your playlist."); }
    catch (e) { fail(e); } finally { setBusy(false); }
  }
  async function create() {
    if (!name.trim()) return;
    setBusy(true);
    try { await api.post("/account/playlists", { name, devotionalId: id }); setOpen(false); setName(""); setMsg("Playlist created."); }
    catch (e) { fail(e); } finally { setBusy(false); }
  }
  async function share() {
    const url = window.location.href;
    try {
      if (navigator.share) await navigator.share({ title, url });
      else { await navigator.clipboard.writeText(url); setMsg("Link copied."); }
    } catch { /* the share sheet was closed */ }
  }

  return (
    <div className="mt-6">
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" aria-pressed={fav} onClick={toggleFav}>{fav ? "♥ Favourite" : "♡ Add to favourites"}</Button>
        <Button variant="outline" size="sm" onClick={openLists}>Add to playlist</Button>
        <Button variant="ghost" size="sm" onClick={share}>Share</Button>
      </div>
      {msg && <p role="status" className="mt-2 text-sm text-muted">{msg}</p>}
      <Modal open={open} onClose={() => setOpen(false)} title="Add to playlist">
        {!lists ? <p role="status" className="text-muted">Loading…</p> : (
          <div className="space-y-4">
            {lists.length > 0 && (
              <ul className="space-y-2">{lists.map((l) => {
                const has = l.itemIds.includes(id);
                return <li key={l.id}><Button variant="outline" className="w-full justify-between" disabled={has || busy} onClick={() => addTo(l.id)}><span>{l.name}</span><span className="text-xs text-muted">{has ? "Already added" : `${l.count} item${l.count === 1 ? "" : "s"}`}</span></Button></li>;
              })}</ul>
            )}
            <form onSubmit={(e) => { e.preventDefault(); create(); }} className="flex items-end gap-2">
              <div className="flex-1"><label htmlFor="new-pl" className="label">New playlist</label><input id="new-pl" className="input" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Morning aarti" /></div>
              <Button type="submit" loading={busy} disabled={!name.trim()}>Create</Button>
            </form>
          </div>
        )}
      </Modal>
    </div>
  );
}
