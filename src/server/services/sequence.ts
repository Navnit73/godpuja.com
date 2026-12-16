import { Counter } from "../models/Counter";
import { dupKey } from "../utils";

/**
 * `<PREFIX>-YYMM-NNNNNN` (GP-2611-000042 orders, BK-… bookings, DN-… donations). One atomic $inc per month and kind;
 * a number may be skipped if the surrounding write later fails, never reused.
 */
export async function nextNumber(prefix: string, kind: string, now = new Date()) {
  const ym = `${String(now.getUTCFullYear()).slice(2)}${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
  for (let attempt = 0; ; attempt++) {
    try {
      const c = await Counter.findOneAndUpdate({ _id: `${kind}-${ym}` }, { $inc: { n: 1 } }, { upsert: true, returnDocument: "after" }).lean();
      return `${prefix}-${ym}-${String(c!.n).padStart(6, "0")}`;
    } catch (err) {
      if (dupKey(err) && attempt < 3) continue; // two first-ever upserts of the same counter raced
      throw err;
    }
  }
}
