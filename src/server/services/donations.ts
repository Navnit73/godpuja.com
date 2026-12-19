import mongoose from "mongoose";
import { ApiError } from "../api";
import { connectDB } from "../db";
import { env } from "../env";
import { Campaign, Donation, DonationRecipient, type CampaignDoc, type DonationDoc, type DonationRecipientDoc, type DonationStatus } from "../models/Donation";
import { PUBLIC_TEMPLE, Temple } from "../models/Temple";
import * as T from "../email/templates";
import { dupKey, isId, iso } from "../utils";
import { defer, deliver, siteName } from "./notifications";
import { nextNumber } from "./sequence";
import { formatMoney, minorToDecimal } from "@/lib/money";
import { templeHref } from "@/lib/validation/temples";
import type { CampaignInput, DonateInput, RecipientInput } from "@/lib/validation/donations";

// ---------- pure rules (PRD v1.1 §7) ----------
/** Gross, platform fee and net to the recipient, all in minor units. Fee rounds half up; net is never negative. */
export function donationSplit(amount: number, feeBps: number) {
  const fee = Math.min(amount, Math.round((amount * feeBps) / 10_000));
  return { fee, net: amount - fee };
}
/** Tax wording appears only when confirmed for this recipient; otherwise nothing is said about tax at all. */
export const taxNotice = (r: Pick<DonationRecipientDoc, "taxDeductible">) => (r.taxDeductible?.confirmed && r.taxDeductible.note ? r.taxDeductible.note : null);
/** How to pay the recipient directly. */
export function paymentLines(r: Pick<DonationRecipientDoc, "payment" | "legalName">): string[] {
  const p = r.payment;
  const how = p.method === "upi" ? [`UPI ID: ${p.upiId}`] : p.method === "bank" ? p.bankDetails.split("\n").filter(Boolean) : [`Pay online: ${p.paymentUrl}`];
  return [`Payee: ${r.legalName}`, ...how, ...(p.instructions ? [p.instructions] : [])];
}
const DONATION_MOVES: Record<DonationStatus, DonationStatus[]> = { pledged: ["received", "not_received"], not_received: ["received"], received: ["refunded"], refunded: [] };
export const canMoveDonation = (from: DonationStatus, to: DonationStatus) => DONATION_MOVES[from].includes(to);
export const DONATION_STATUS_LABEL: Record<DonationStatus, string> = { pledged: "Awaiting payment", received: "Received by recipient", not_received: "Not received", refunded: "Refunded" };

const isLiveCampaign = (c: Pick<CampaignDoc, "isActive" | "startsAt" | "endsAt">, now = new Date()) => c.isActive && (!c.startsAt || c.startsAt <= now) && (!c.endsAt || c.endsAt > now);
const PUBLIC_RECIPIENT = { isActive: true, "verification.status": "verified" as const };

// ---------- admin: recipients ----------
export type AdminRecipient = RecipientInput & { id: string; templeName: string; reviewedAt: string | null; updatedAt: string };
async function recipientsView(rows: DonationRecipientDoc[]): Promise<AdminRecipient[]> {
  const temples = new Map((await Temple.find({ _id: { $in: rows.map((r) => r.temple).filter(Boolean) } }).select("name").lean()).map((t) => [String(t._id), t.name]));
  return rows.map((r) => ({
    id: String(r._id), legalName: r.legalName, displayName: r.displayName, templeId: r.temple ? String(r.temple) : null, templeName: r.temple ? temples.get(String(r.temple)) ?? "" : "",
    registrationId: r.registrationId, verification: { status: r.verification.status, evidence: r.verification.evidence, reviewer: r.verification.reviewer },
    payment: r.payment, receiptIssuer: r.receiptIssuer, taxDeductible: r.taxDeductible, platformFeeBps: r.platformFeeBps, isActive: r.isActive,
    reviewedAt: iso(r.verification.reviewedAt), updatedAt: r.updatedAt.toISOString(),
  }));
}
export async function listRecipients() {
  await connectDB();
  return recipientsView(await DonationRecipient.find().sort({ legalName: 1 }).limit(1000).lean());
}
const recipientDoc = (i: RecipientInput, reviewedAt: Date | null) => ({ ...i, temple: i.templeId ? new mongoose.Types.ObjectId(i.templeId) : null, verification: { ...i.verification, reviewedAt } });
export async function saveRecipient(id: string | null, input: RecipientInput, baseUpdatedAt?: string) {
  await connectDB();
  if (input.templeId && !(await Temple.exists({ _id: input.templeId }))) throw new ApiError("VALIDATION_ERROR", "Temple not found", { templeId: "Not found" });
  if (!id) return (await recipientsView([(await DonationRecipient.create(recipientDoc(input, input.verification.status === "verified" ? new Date() : null))).toObject() as DonationRecipientDoc]))[0];
  if (!isId(id)) throw new ApiError("NOT_FOUND", "Recipient not found");
  const cur = await DonationRecipient.findById(id).select("verification").lean();
  if (!cur) throw new ApiError("NOT_FOUND", "Recipient not found");
  const v = input.verification;
  const reviewed = v.status !== cur.verification.status || v.reviewer !== cur.verification.reviewer || v.evidence !== cur.verification.evidence;
  const res = await DonationRecipient.findOneAndUpdate({ _id: id, updatedAt: new Date(baseUpdatedAt ?? 0) }, { $set: recipientDoc(input, reviewed ? new Date() : cur.verification.reviewedAt) }, { returnDocument: "after" }).lean();
  if (!res) throw new ApiError("CONFLICT", "This recipient was changed by someone else. Reload and try again.");
  return (await recipientsView([res]))[0];
}

// ---------- admin: campaigns ----------
export type AdminCampaign = Omit<CampaignInput, "startsAt" | "endsAt"> & { id: string; recipientName: string; startsAt: string | null; endsAt: string | null; live: boolean; raised: number; updatedAt: string };
async function raisedFor(ids: mongoose.Types.ObjectId[]) {
  const rows = await Donation.aggregate<{ _id: mongoose.Types.ObjectId; total: number }>([{ $match: { campaign: { $in: ids }, status: "received" } }, { $group: { _id: "$campaign", total: { $sum: "$amount" } } }]);
  return new Map(rows.map((r) => [String(r._id), r.total]));
}
export async function listCampaignsAdmin(): Promise<AdminCampaign[]> {
  await connectDB();
  const rows = await Campaign.find().sort({ createdAt: -1 }).limit(1000).lean();
  const [recips, raised] = await Promise.all([DonationRecipient.find({ _id: { $in: rows.map((c) => c.recipient) } }).select("legalName").lean(), raisedFor(rows.map((c) => c._id))]);
  const names = new Map(recips.map((r) => [String(r._id), r.legalName]));
  return rows.map((c) => ({
    id: String(c._id), recipientId: String(c.recipient), recipientName: names.get(String(c.recipient)) ?? "", title: c.title, slug: c.slug, purpose: c.purpose, image: c.image,
    goal: c.goal ?? null, presetAmounts: c.presetAmounts, minAmount: c.minAmount, currency: c.currency, startsAt: iso(c.startsAt), endsAt: iso(c.endsAt), isActive: c.isActive,
    live: isLiveCampaign(c), raised: raised.get(String(c._id)) ?? 0, updatedAt: c.updatedAt.toISOString(),
  }));
}
export async function saveCampaign(id: string | null, input: CampaignInput, baseUpdatedAt?: string) {
  await connectDB();
  if (!(await DonationRecipient.exists({ _id: input.recipientId }))) throw new ApiError("VALIDATION_ERROR", "Choose a recipient", { recipientId: "Not found" });
  const { recipientId, ...rest } = input;
  const doc = { ...rest, recipient: new mongoose.Types.ObjectId(recipientId), startsAt: input.startsAt ? new Date(input.startsAt) : null, endsAt: input.endsAt ? new Date(input.endsAt) : null };
  try {
    if (!id) return String((await Campaign.create(doc))._id);
    if (!isId(id)) throw new ApiError("NOT_FOUND", "Campaign not found");
    const res = await Campaign.findOneAndUpdate({ _id: id, updatedAt: new Date(baseUpdatedAt ?? 0) }, { $set: doc }, { returnDocument: "after" }).lean();
    if (!res) throw new ApiError("CONFLICT", "This campaign was changed by someone else. Reload and try again.");
    return id;
  } catch (e) {
    if (dupKey(e)) throw new ApiError("CONFLICT", "Another campaign already uses this URL", { slug: "Already in use" });
    throw e;
  }
}

// ---------- public ----------
export type PublicCampaign = {
  id: string; slug: string; title: string; purpose: string; image: string; goal: number | null; raised: number; presetAmounts: number[]; minAmount: number; currency: string; endsAt: string | null;
  recipient: { legalName: string; displayName: string; registrationId: string; receiptIssuer: string; platformFeeBps: number; taxNotice: string | null; payment: string[]; temple: { name: string; href: string } | null };
};
async function toPublic(rows: CampaignDoc[]): Promise<PublicCampaign[]> {
  const [recips, raised] = await Promise.all([DonationRecipient.find({ _id: { $in: rows.map((c) => c.recipient) }, ...PUBLIC_RECIPIENT }).lean(), raisedFor(rows.map((c) => c._id))]);
  const temples = new Map((await Temple.find({ _id: { $in: recips.map((r) => r.temple).filter(Boolean) }, ...PUBLIC_TEMPLE }).select("name slug country citySlug").lean()).map((t) => [String(t._id), { name: t.name, href: templeHref(t) }]));
  const byId = new Map(recips.map((r) => [String(r._id), r]));
  return rows.flatMap((c) => {
    const r = byId.get(String(c.recipient));
    if (!r) return []; // recipient not verified / switched off: the campaign is not shown
    return [{
      id: String(c._id), slug: c.slug, title: c.title, purpose: c.purpose, image: c.image, goal: c.goal ?? null, raised: raised.get(String(c._id)) ?? 0,
      presetAmounts: c.presetAmounts, minAmount: c.minAmount, currency: c.currency, endsAt: iso(c.endsAt),
      recipient: {
        legalName: r.legalName, displayName: r.displayName || r.legalName, registrationId: r.registrationId, receiptIssuer: r.receiptIssuer, platformFeeBps: r.platformFeeBps,
        taxNotice: taxNotice(r), payment: paymentLines(r), temple: r.temple ? temples.get(String(r.temple)) ?? null : null,
      },
    }];
  });
}
const liveFilter = (now: Date) => ({ isActive: true, $and: [{ $or: [{ startsAt: null }, { startsAt: { $lte: now } }] }, { $or: [{ endsAt: null }, { endsAt: { $gt: now } }] }] });

export async function findPublicCampaigns(now = new Date()) {
  await connectDB();
  return toPublic(await Campaign.find(liveFilter(now)).sort({ createdAt: -1 }).limit(100).lean());
}
export async function findPublicCampaign(slug: string, now = new Date()) {
  await connectDB();
  const c = await Campaign.findOne({ slug, ...liveFilter(now) }).lean();
  return c ? (await toPublic([c]))[0] ?? null : null;
}
export async function campaignsForTemple(templeId: string, now = new Date()) {
  await connectDB();
  const recips = await DonationRecipient.find({ temple: new mongoose.Types.ObjectId(templeId), ...PUBLIC_RECIPIENT }).select("_id").lean();
  if (!recips.length) return [];
  return toPublic(await Campaign.find({ recipient: { $in: recips.map((r) => r._id) }, ...liveFilter(now) }).sort({ createdAt: -1 }).limit(10).lean());
}
export const campaignExists = async (slug: string) => !!(await findPublicCampaign(slug));
export async function findCampaignsForSitemap() {
  return (await findPublicCampaigns()).map((c) => ({ path: `/donate/${c.slug}`, lastModified: new Date() }));
}

// ---------- donating ----------
const url = (id: string) => `${env().SITE_URL.replace(/\/$/, "")}/account/donations/${id}`;

/**
 * Record a donation the donor will pay to the recipient directly (PRD §7 steps 3–6). The amount, fee and net are
 * fixed now; staff later confirm whether the recipient received it.
 */
export async function createDonation(user: { _id: unknown; email: string }, input: DonateInput, now = new Date()) {
  await connectDB();
  const c = await Campaign.findOne({ _id: input.campaignId, ...liveFilter(now) }).lean();
  const r = c ? await DonationRecipient.findOne({ _id: c.recipient, ...PUBLIC_RECIPIENT }).lean() : null;
  if (!c || !r) throw new ApiError("NOT_FOUND", "This campaign is not accepting donations");
  if (input.amount < c.minAmount) throw new ApiError("VALIDATION_ERROR", `The smallest donation is ${formatMoney(c.minAmount, c.currency)}`, { amount: "Below the minimum" });
  const { fee, net } = donationSplit(input.amount, r.platformFeeBps);
  const d = await Donation.create({
    reference: await nextNumber("DN", "donation", now), recipient: r._id, campaign: c._id, recipientName: r.legalName, campaignTitle: c.title,
    user: new mongoose.Types.ObjectId(String(user._id)), donor: { name: input.donor.name, email: user.email, phone: input.donor.phone },
    amount: input.amount, fee, net, currency: c.currency, dedication: input.dedication, message: input.message, donorReference: input.donorReference,
    history: [{ to: "pledged", note: "Donation recorded", by: { id: null, name: "System" }, at: now }],
  });
  const id = String(d._id);
  defer(async () => deliver(T.donationPledged(await siteName(), user.email, {
    reference: d.reference, recipient: r.legalName, purpose: c.title, amount: formatMoney(d.amount, d.currency), payTo: paymentLines(r), receiptIssuer: r.receiptIssuer,
  }, url(id)), "donation.pledged", { kind: "donation", id }));
  return { id, reference: d.reference };
}

export type DonationView = {
  id: string; reference: string; recipientName: string; campaignTitle: string; donor: { name: string; email: string; phone: string }; amount: number; fee: number; net: number; currency: string;
  dedication: string; message: string; donorReference: string; receiptNumber: string; status: DonationStatus; statusLabel: string; receivedAt: string | null; createdAt: string; updatedAt: string;
  history: { to: DonationStatus; note: string; by: string; at: string }[];
};
const toView = (d: DonationDoc): DonationView => ({
  id: String(d._id), reference: d.reference, recipientName: d.recipientName, campaignTitle: d.campaignTitle, donor: d.donor, amount: d.amount, fee: d.fee, net: d.net, currency: d.currency,
  dedication: d.dedication, message: d.message, donorReference: d.donorReference, receiptNumber: d.receiptNumber, status: d.status, statusLabel: DONATION_STATUS_LABEL[d.status],
  receivedAt: iso(d.receivedAt), createdAt: d.createdAt.toISOString(), updatedAt: d.updatedAt.toISOString(),
  history: d.history.map((h) => ({ to: h.to, note: h.note, by: h.by.name, at: h.at.toISOString() })),
});

export async function listMyDonations(userId: string) {
  await connectDB();
  return (await Donation.find({ user: new mongoose.Types.ObjectId(userId) }).sort({ createdAt: -1 }).limit(100).lean()).map(toView);
}
export async function getMyDonation(userId: string, id: string) {
  if (!isId(id)) throw new ApiError("NOT_FOUND", "Donation not found");
  await connectDB();
  const d = await Donation.findOne({ _id: id, user: new mongoose.Types.ObjectId(userId) }).lean();
  if (!d) throw new ApiError("NOT_FOUND", "Donation not found");
  const r = await DonationRecipient.findById(d.recipient).lean();
  // A suspended or switched-off recipient's payment details are never shown again, even to earlier donors.
  const payable = !!r && r.isActive && r.verification.status === "verified";
  return { donation: toView(d), receiptIssuer: r?.receiptIssuer ?? d.recipientName, payTo: payable && d.status === "pledged" ? paymentLines(r) : [], paused: !payable && d.status === "pledged", taxNotice: r ? taxNotice(r) : null };
}

// ---------- reconciliation ----------
const donationFilter = (q: { status?: DonationStatus; recipient?: string }) => {
  const filter: Record<string, unknown> = {};
  if (q.status) filter.status = q.status;
  if (q.recipient && isId(q.recipient)) filter.recipient = new mongoose.Types.ObjectId(q.recipient);
  return filter;
};

/** One page of donations. Totals are separate (donationTotals) so the admin screen can cache them across pages. */
export async function listDonationsAdmin(q: { status?: DonationStatus; recipient?: string; page: number }, limit = 50) {
  await connectDB();
  const filter = donationFilter(q);
  const [rows, total] = await Promise.all([
    Donation.find(filter).sort({ createdAt: -1 }).skip((q.page - 1) * limit).limit(limit).lean(), Donation.countDocuments(filter),
  ]);
  return { items: rows.map(toView), total, page: q.page, pages: Math.max(1, Math.ceil(total / limit)) };
}

/** Exact gross/fee/net per status and currency for a filter. Scans the matching donations; cache it (public/donation-totals). */
export async function donationTotals(q: { status?: DonationStatus; recipient?: string }) {
  await connectDB();
  const sums = await Donation.aggregate<{ _id: { status: string; currency: string }; gross: number; fee: number; net: number; n: number }>([{ $match: donationFilter(q) }, { $group: { _id: { status: "$status", currency: "$currency" }, gross: { $sum: "$amount" }, fee: { $sum: "$fee" }, net: { $sum: "$net" }, n: { $sum: 1 } } }]);
  return sums.map((s) => ({ status: s._id.status as DonationStatus, currency: s._id.currency, gross: s.gross, fee: s.fee, net: s.net, count: s.n }));
}

/** Record what the recipient reported. Amounts never change; every move is a history row (PRD §15.1 immutable financial records). */
export async function updateDonationStatus(staff: { _id: unknown; name: string }, id: string, u: { status: DonationStatus; receiptNumber: string; note: string; baseUpdatedAt: string }) {
  if (!isId(id)) throw new ApiError("NOT_FOUND", "Donation not found");
  await connectDB();
  const cur = await Donation.findById(id).lean();
  if (!cur) throw new ApiError("NOT_FOUND", "Donation not found");
  if (!canMoveDonation(cur.status, u.status)) throw new ApiError("CONFLICT", `A donation that is ${DONATION_STATUS_LABEL[cur.status].toLowerCase()} cannot be marked ${DONATION_STATUS_LABEL[u.status].toLowerCase()}.`);
  const now = new Date();
  const res = await Donation.findOneAndUpdate(
    { _id: id, status: cur.status, updatedAt: new Date(u.baseUpdatedAt) },
    { $set: { status: u.status, ...(u.receiptNumber ? { receiptNumber: u.receiptNumber } : {}), ...(u.status === "received" ? { receivedAt: now } : {}) }, $push: { history: { to: u.status, note: u.note, by: { id: new mongoose.Types.ObjectId(String(staff._id)), name: staff.name }, at: now } } },
    { returnDocument: "after" },
  ).lean();
  if (!res) throw new ApiError("CONFLICT", "This donation was changed by someone else. Reload and try again.");
  const r = await DonationRecipient.findById(res.recipient).select("receiptIssuer").lean();
  defer(async () => deliver(T.donationStatus(await siteName(), res.donor.email, {
    reference: res.reference, recipient: res.recipientName, amount: formatMoney(res.amount, res.currency), status: DONATION_STATUS_LABEL[res.status], note: u.note, receiptIssuer: r?.receiptIssuer ?? res.recipientName,
  }, url(id)), `donation.${res.status}`, { kind: "donation", id }));
  return toView(res);
}

const csvCell = (v: unknown) => {
  const s = String(v ?? "");
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; // never let a spreadsheet run a donor-typed formula
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
/** Reconciliation export, separate from order reports (PRD §7). Amounts in major units. */
export async function donationsCsv(q: { status?: DonationStatus; recipient?: string }) {
  await connectDB();
  const rows = await Donation.find(donationFilter(q)).select("reference createdAt recipientName campaignTitle donor currency amount fee net status donorReference receiptNumber receivedAt").sort({ createdAt: 1 }).limit(50_000).lean();
  const head = ["reference", "created_at", "recipient", "campaign", "donor_name", "donor_email", "currency", "gross", "fee", "net", "status", "donor_reference", "receipt_number", "received_at"];
  const lines = rows.map((d) => [d.reference, d.createdAt.toISOString(), d.recipientName, d.campaignTitle, d.donor.name, d.donor.email, d.currency, minorToDecimal(d.amount, d.currency), minorToDecimal(d.fee, d.currency), minorToDecimal(d.net, d.currency), d.status, d.donorReference, d.receiptNumber, iso(d.receivedAt) ?? ""].map(csvCell).join(","));
  return [head.join(","), ...lines].join("\n") + "\n";
}
