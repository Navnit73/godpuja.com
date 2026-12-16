import crypto from "node:crypto";
import mongoose from "mongoose";
import { ApiError } from "../api";
import { connectDB } from "../db";
import { Devotional } from "../models/Devotional";
import { DevotionalFavorite, Playlist, type PlaylistDoc } from "../models/Playlist";
import { dupKey, isId, liveFilter } from "../utils";
import { findLiveCardsByDeity, findLiveTracks, type DevotionalCard, type DevotionalTrack } from "./devotional";

export const FAVORITES_MAX = 500;
export const PLAYLISTS_MAX = 50;
export const PLAYLIST_ITEMS_MAX = 100;
const oid = (id: string) => new mongoose.Types.ObjectId(id);
const NOT_FOUND = () => new ApiError("NOT_FOUND", "Not found");

async function assertLiveItem(devotionalId: string) {
  if (!isId(devotionalId)) throw NOT_FOUND();
  await connectDB();
  if (!(await Devotional.exists({ _id: devotionalId, ...liveFilter(new Date()) }))) throw NOT_FOUND();
}

// ---------- favourites ----------
export async function favoriteIds(userId: string): Promise<string[]> {
  await connectDB();
  return (await DevotionalFavorite.find({ user: oid(userId) }).sort({ createdAt: -1, _id: -1 }).limit(FAVORITES_MAX).select("devotional").lean()).map((r) => String(r.devotional));
}
/** Idempotent: saving twice is a no-op. Only published items can be saved. */
export async function addFavorite(userId: string, devotionalId: string) {
  await assertLiveItem(devotionalId);
  if (await DevotionalFavorite.exists({ user: oid(userId), devotional: oid(devotionalId) })) return { added: false };
  if ((await DevotionalFavorite.countDocuments({ user: oid(userId) })) >= FAVORITES_MAX) throw new ApiError("CONFLICT", `You can keep up to ${FAVORITES_MAX} favourites.`);
  try { await DevotionalFavorite.create({ user: oid(userId), devotional: oid(devotionalId) }); return { added: true }; }
  catch (e) { if (dupKey(e)) return { added: false }; throw e; }
}
export async function removeFavorite(userId: string, devotionalId: string) {
  if (!isId(devotionalId)) return { removed: false };
  await connectDB();
  return { removed: (await DevotionalFavorite.deleteOne({ user: oid(userId), devotional: oid(devotionalId) })).deletedCount > 0 };
}
export const listFavorites = async (userId: string) => findLiveTracks(await favoriteIds(userId));

// ---------- playlists ----------
export type PlaylistSummary = { id: string; name: string; count: number; shared: boolean; shareToken: string | null; itemIds: string[]; updatedAt: string };
const summary = (p: PlaylistDoc): PlaylistSummary => ({ id: String(p._id), name: p.name, count: p.items.length, shared: !!p.shareToken, shareToken: p.shareToken ?? null, itemIds: p.items.map(String), updatedAt: p.updatedAt.toISOString() });

async function own(userId: string, id: string) {
  if (!isId(id)) throw NOT_FOUND();
  await connectDB();
  const p = await Playlist.findOne({ _id: id, user: oid(userId) }).lean();
  if (!p) throw NOT_FOUND();
  return p;
}

export async function listMyPlaylists(userId: string): Promise<PlaylistSummary[]> {
  await connectDB();
  return (await Playlist.find({ user: oid(userId) }).sort({ updatedAt: -1 }).limit(PLAYLISTS_MAX).lean()).map(summary);
}

export async function createPlaylist(userId: string, name: string, firstItem?: string | null): Promise<PlaylistSummary> {
  if (firstItem) await assertLiveItem(firstItem);
  await connectDB();
  if ((await Playlist.countDocuments({ user: oid(userId) })) >= PLAYLISTS_MAX) throw new ApiError("CONFLICT", `You can have up to ${PLAYLISTS_MAX} playlists.`);
  const p = await Playlist.create({ user: oid(userId), name, items: firstItem ? [oid(firstItem)] : [] });
  return summary(p.toObject() as PlaylistDoc);
}

/** Add one item to the end (no duplicates). Atomic: the size limit and the duplicate check are part of the update. */
export async function addToPlaylist(userId: string, id: string, devotionalId: string) {
  await own(userId, id);
  await assertLiveItem(devotionalId);
  const res = await Playlist.updateOne(
    { _id: id, user: oid(userId), items: { $ne: oid(devotionalId) }, [`items.${PLAYLIST_ITEMS_MAX - 1}`]: { $exists: false } },
    { $push: { items: oid(devotionalId) } },
  );
  if (res.modifiedCount) return { added: true };
  const p = await own(userId, id);
  if (p.items.some((x) => String(x) === devotionalId)) return { added: false };
  throw new ApiError("CONFLICT", `A playlist can hold up to ${PLAYLIST_ITEMS_MAX} items.`);
}

/**
 * Rename, reorder / remove items (the new list must be a subset of the current one: nothing new sneaks in here), or turn
 * sharing on/off. Turning sharing on makes a new random link; off deletes it.
 */
export async function updatePlaylist(userId: string, id: string, u: { name?: string; items?: string[]; shared?: boolean }): Promise<PlaylistSummary> {
  const cur = await own(userId, id);
  const set: Record<string, unknown> = {};
  if (u.name !== undefined) set.name = u.name;
  if (u.items !== undefined) {
    const have = new Set(cur.items.map(String));
    const next = [...new Set(u.items)];
    if (!next.every((x) => have.has(x))) throw new ApiError("VALIDATION_ERROR", "Add items from an aarti or mantra page", { items: "Unknown item" });
    set.items = next.map(oid);
  }
  if (u.shared !== undefined) set.shareToken = u.shared ? cur.shareToken ?? crypto.randomBytes(12).toString("base64url") : null;
  const res = await Playlist.findOneAndUpdate({ _id: id, user: oid(userId) }, { $set: set }, { returnDocument: "after" }).lean();
  if (!res) throw NOT_FOUND();
  return summary(res);
}

export async function deletePlaylist(userId: string, id: string) {
  await own(userId, id);
  await Playlist.deleteOne({ _id: id, user: oid(userId) });
}

export type PlaylistView = { id: string; name: string; shareToken: string | null; tracks: DevotionalTrack[]; missing: number };
/** The owner's playlist with playable tracks; `missing` counts items that are no longer published. */
export async function getMyPlaylist(userId: string, id: string): Promise<PlaylistView> {
  const p = await own(userId, id);
  const tracks = await findLiveTracks(p.items.map(String));
  return { id: String(p._id), name: p.name, shareToken: p.shareToken, tracks, missing: p.items.length - tracks.length };
}

/** A shared playlist by its link. Shows the playlist's name and items only: nothing about its owner. */
export async function findSharedPlaylist(token: string): Promise<{ name: string; tracks: DevotionalTrack[] } | null> {
  if (!/^[A-Za-z0-9_-]{16}$/.test(token)) return null;
  await connectDB();
  const p = await Playlist.findOne({ shareToken: token }).select("name items").lean();
  return p ? { name: p.name, tracks: await findLiveTracks(p.items.map(String)) } : null;
}

/** Aarti / mantras "for you": deities the customer has favourited or put in playlists, not already saved. */
export async function recommendedDevotionals(userId: string, extraDeities: string[] = [], limit = 8): Promise<DevotionalCard[]> {
  await connectDB();
  const favs = await favoriteIds(userId);
  const lists = await Playlist.find({ user: oid(userId) }).select("items").limit(PLAYLISTS_MAX).lean();
  const known = [...new Set([...favs, ...lists.flatMap((l) => l.items.map(String))])];
  const deities = known.length ? (await Devotional.distinct("deity", { _id: { $in: known.slice(0, 500).map(oid) } })) as string[] : [];
  return findLiveCardsByDeity([...new Set([...deities, ...extraDeities])].filter(Boolean).slice(0, 10), favs, limit);
}
