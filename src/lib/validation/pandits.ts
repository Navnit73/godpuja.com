import { z } from "zod";
import { isCountry } from "@/lib/address";
import { slugify } from "@/lib/slug";
import { VERIFICATION_STATUSES } from "./temples";

/** PRD v1.1 §10.1 service categories. */
export const PANDIT_SERVICES = [
  { key: "griha-pravesh", label: "Griha Pravesh" }, { key: "satyanarayan", label: "Satyanarayan Pooja" }, { key: "ganesh", label: "Ganesh Pooja" },
  { key: "rudrabhishek", label: "Rudrabhishek" }, { key: "marriage", label: "Marriage Pooja" }, { key: "vastu-shanti", label: "Vastu Shanti" },
  { key: "navgraha-shanti", label: "Navgraha Shanti" }, { key: "havan", label: "Havan" }, { key: "birthday-anniversary", label: "Birthday / anniversary pooja" },
  { key: "custom", label: "Custom ceremony" },
] as const;
export const PANDIT_SERVICE_KEYS = PANDIT_SERVICES.map((s) => s.key) as [string, ...string[]];
export const panditServiceLabel = (key: string) => PANDIT_SERVICES.find((s) => s.key === key)?.label ?? key;

const text = (max: number) => z.string().trim().max(max).default("");
const list = (max: number) => z.array(z.string().trim().min(1).max(60)).max(max).default([]).transform((a) => [...new Set(a)]);

export const panditInputSchema = z.object({
  name: z.string().trim().min(2, "Enter a name").max(120), slug: z.string().trim().toLowerCase().max(80).regex(/^([a-z0-9]+(?:-[a-z0-9]+)*)?$/, "Use lowercase letters, numbers and single hyphens").default(""),
  photo: z.union([z.literal(""), z.url({ protocol: /^https$/ }).max(500)]).default(""), intro: text(3000),
  experienceYears: z.number().int().min(0).max(80).nullable().default(null), credentials: text(2000),
  languages: list(20), traditions: list(20), services: z.array(z.enum(PANDIT_SERVICE_KEYS)).max(PANDIT_SERVICES.length).default([]),
  coverage: z.object({
    countries: z.array(z.string().trim().toUpperCase().refine(isCountry, "Unknown country")).max(50).default([]),
    cities: list(100), homeVisits: z.boolean().default(true), online: z.boolean().default(false),
  }),
  verification: z.object({ status: z.enum(VERIFICATION_STATUSES).default("unverified"), evidence: text(2000), reviewer: text(100) }),
  phone: text(40), email: z.union([z.literal(""), z.email().max(200)]).default(""), isActive: z.boolean().default(true),
}).transform((p) => ({ ...p, slug: p.slug || slugify(p.name) }))
  .superRefine((p, ctx) => {
    if (p.verification.status === "verified" && (!p.verification.reviewer || !p.verification.evidence)) ctx.addIssue({ code: "custom", path: ["verification.reviewer"], message: "Name the reviewer and the evidence before verifying" });
    if (!p.coverage.homeVisits && !p.coverage.online) ctx.addIssue({ code: "custom", path: ["coverage.online"], message: "Offer home visits, online, or both" });
  });
export type PanditInput = z.infer<typeof panditInputSchema>;
