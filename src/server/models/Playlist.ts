import mongoose, { type Model } from "mongoose";

/** A saved aarti / mantra (PRD v1.1 §9 favourites). Unique per user + item, so saving twice is harmless. */
export type DevotionalFavoriteDoc = { _id: mongoose.Types.ObjectId; user: mongoose.Types.ObjectId; devotional: mongoose.Types.ObjectId; createdAt: Date };
const favSchema = new mongoose.Schema(
  { user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true }, devotional: { type: mongoose.Schema.Types.ObjectId, ref: "Devotional", required: true } },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);
favSchema.index({ user: 1, devotional: 1 }, { unique: true });
favSchema.index({ user: 1, createdAt: -1, _id: -1 });
if (process.env.NODE_ENV !== "production") delete mongoose.models.DevotionalFavorite;
export const DevotionalFavorite: Model<DevotionalFavoriteDoc> = (mongoose.models.DevotionalFavorite as Model<DevotionalFavoriteDoc>) || mongoose.model<DevotionalFavoriteDoc>("DevotionalFavorite", favSchema as never);

/**
 * A customer's ordered list of aartis / mantras (PRD v1.1 §20 Phase 3 "playlists"). Private unless shared: sharing
 * gives it a random `shareToken` (the public link); turning sharing off removes the token, so old links stop working.
 */
export type PlaylistDoc = {
  _id: mongoose.Types.ObjectId; user: mongoose.Types.ObjectId; name: string; items: mongoose.Types.ObjectId[]; shareToken: string | null;
  createdAt: Date; updatedAt: Date;
};
const schema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    items: { type: [mongoose.Schema.Types.ObjectId], default: [] },
    shareToken: { type: String, default: null },
  },
  { timestamps: true },
);
schema.index({ user: 1, updatedAt: -1 });
schema.index({ shareToken: 1 }, { unique: true, partialFilterExpression: { shareToken: { $type: "string" } } });
if (process.env.NODE_ENV !== "production") delete mongoose.models.Playlist;
export const Playlist: Model<PlaylistDoc> = (mongoose.models.Playlist as Model<PlaylistDoc>) || mongoose.model<PlaylistDoc>("Playlist", schema as never);
