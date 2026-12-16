import { z } from "zod";
import { handle } from "@/server/api";
import { requireUser } from "@/server/auth/guard";
import { donationsCsv } from "@/server/services/donations";
import { DONATION_STATUSES } from "@/server/models/Donation";

const query = z.object({ status: z.enum(DONATION_STATUSES).optional(), recipient: z.string().regex(/^[a-f0-9]{24}$/).optional() });

// Donation reconciliation export, kept apart from order reports (PRD v1.1 §7). Formula-injection safe cells.
export const GET = handle(async (req) => {
  await requireUser("donations:read");
  const csv = await donationsCsv(query.parse(Object.fromEntries(new URL(req.url).searchParams)));
  return new Response("﻿" + csv, { headers: {
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="donations-${new Date().toISOString().slice(0, 10)}.csv"`,
    "Cache-Control": "no-store",
  } });
});
