import { ApiError } from "../api";
import { userFromRequest } from "./guard";

/**
 * Signed-in customer with a confirmed email, for bookings and donations: confirmations, the account pages and staff
 * contact all rely on that address being the customer's own (same rule as checkout).
 */
export async function requireVerifiedCustomer(req: Request) {
  const user = await userFromRequest(req);
  if (!user) throw new ApiError("UNAUTHENTICATED", "Please sign in to continue.");
  if (!user.emailVerifiedAt) throw new ApiError("FORBIDDEN", "Please verify your email address first. You can request a new link from your account.");
  return user;
}
