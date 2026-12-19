import { z } from "zod";
import { isCurrency } from "@/lib/money";
import { slugify } from "@/lib/slug";

const text = (max: number) => z.string().trim().max(max).default("");
const id = z.string().regex(/^[a-f0-9]{24}$/, "Invalid id");
const money = z.number().int("Whole minor units").min(0).max(100_000_000_00);

export const recipientInputSchema = z.object({
  legalName: z.string().trim().min(2, "Enter the legal name").max(200), displayName: text(200), templeId: id.nullable().default(null), registrationId: text(100),
  verification: z.object({ status: z.enum(["unverified", "verified", "suspended"]).default("unverified"), evidence: text(2000), reviewer: text(100) }),
  payment: z.object({
    method: z.enum(["upi", "bank", "link"]), upiId: text(100), bankDetails: text(1000),
    paymentUrl: z.union([z.literal(""), z.url({ protocol: /^https$/ }).max(500)]).default(""), instructions: text(1000),
  }),
  receiptIssuer: z.string().trim().min(2, "Say who issues receipts").max(300),
  taxDeductible: z.object({ confirmed: z.boolean().default(false), note: text(500) }),
  platformFeeBps: z.number().int().min(0).max(2000, "At most 20%").default(0), isActive: z.boolean().default(true),
}).superRefine((r, ctx) => {
  const p = r.payment;
  if (p.method === "upi" && !/^[\w.-]{2,}@[a-zA-Z]{2,}$/.test(p.upiId)) ctx.addIssue({ code: "custom", path: ["payment.upiId"], message: "Enter a UPI ID such as trust@bank" });
  if (p.method === "bank" && p.bankDetails.length < 10) ctx.addIssue({ code: "custom", path: ["payment.bankDetails"], message: "Enter the account name, number and IFSC/SWIFT" });
  if (p.method === "link" && !p.paymentUrl) ctx.addIssue({ code: "custom", path: ["payment.paymentUrl"], message: "Enter the recipient's payment page" });
  if (r.verification.status === "verified" && (!r.verification.reviewer || !r.verification.evidence)) ctx.addIssue({ code: "custom", path: ["verification.reviewer"], message: "Name the reviewer and the evidence before verifying" });
  if (r.taxDeductible.confirmed && !r.taxDeductible.note) ctx.addIssue({ code: "custom", path: ["taxDeductible.note"], message: "State the exact, confirmed wording (e.g. the section and jurisdiction)" });
});
export type RecipientInput = z.infer<typeof recipientInputSchema>;

export const campaignInputSchema = z.object({
  recipientId: id, title: z.string().trim().min(2, "Enter a title").max(150), slug: z.string().trim().toLowerCase().max(80).regex(/^([a-z0-9]+(?:-[a-z0-9]+)*)?$/).default(""),
  purpose: z.string().trim().min(10, "Describe what the donations are for").max(5000), image: z.union([z.literal(""), z.url({ protocol: /^https$/ }).max(500)]).default(""),
  goal: money.min(1).nullable().default(null), presetAmounts: z.array(money.min(1)).max(6).default([]), minAmount: money.min(1).default(100),
  currency: z.string().trim().toUpperCase().refine(isCurrency, "Unknown currency").default("INR"),
  startsAt: z.union([z.literal(""), z.null(), z.iso.datetime({ offset: true })]).optional().transform((v) => v || null),
  endsAt: z.union([z.literal(""), z.null(), z.iso.datetime({ offset: true })]).optional().transform((v) => v || null),
  isActive: z.boolean().default(true),
}).transform((c) => ({ ...c, slug: c.slug || slugify(c.title), presetAmounts: [...new Set(c.presetAmounts)].sort((a, b) => a - b) }))
  .refine((x) => !!x.slug, { path: ["slug"], message: "Enter a web address using English letters (the name has none)" })
  .refine((c) => !c.startsAt || !c.endsAt || c.endsAt > c.startsAt, { path: ["endsAt"], message: "Must be after the start" });
export type CampaignInput = z.infer<typeof campaignInputSchema>;

export const donateSchema = z.object({
  campaignId: id, amount: money.min(1, "Enter an amount"), donor: z.object({ name: z.string().trim().min(2, "Enter your name").max(100), phone: text(30) }),
  dedication: text(200), message: text(500), donorReference: text(100),
  acceptTerms: z.literal(true, { error: "Please confirm you will pay the recipient directly" }),
});
export type DonateInput = z.infer<typeof donateSchema>;

export const donationUpdateSchema = z.object({
  status: z.enum(["received", "not_received", "refunded"]), receiptNumber: text(100), note: text(500), baseUpdatedAt: z.iso.datetime({ offset: true }),
});
