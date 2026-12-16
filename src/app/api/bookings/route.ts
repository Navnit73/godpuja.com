import { ApiError, handle, ok, readJson } from "@/server/api";
import { requireVerifiedCustomer } from "@/server/auth/customer";
import { clientIp, rateLimitShared } from "@/server/rate-limit";
import { createPanditRequest, createTempleBooking } from "@/server/services/bookings";
import { createBookingSchema } from "@/lib/validation/bookings";
import { idempotencyKeySchema } from "@/lib/validation/orders";

// Temple pooja booking or Pandit request. `Idempotency-Key` makes retries safe (PRD v1.1 §15.1).
export const POST = handle(async (req) => {
  await rateLimitShared(`booking:${clientIp(req)}`, 10, 60_000);
  const key = idempotencyKeySchema.safeParse(req.headers.get("idempotency-key") ?? "");
  if (!key.success) throw new ApiError("VALIDATION_ERROR", "A valid Idempotency-Key header is required");
  const user = await requireVerifiedCustomer(req);
  await rateLimitShared(`booking-user:${String(user._id)}`, 10, 60_000);
  const input = createBookingSchema.parse(await readJson(req));
  const r = input.type === "temple" ? await createTempleBooking(user, input, key.data) : await createPanditRequest(user, input, key.data);
  return ok(r, { status: r.created ? 201 : 200 });
});
