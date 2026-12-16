// Shared (client + server safe). Booking states and allowed moves, PRD v1.1 §6.6. One machine for temple, home/venue and
// online bookings (§10: shared booking foundation).

/**
 * `draft` and `pending_payment` are reserved for online payment (no gateway yet): bookings are created as
 * `pending_confirmation` (temple approval / Pandit request) or `confirmed` (instant-confirm temple services).
 */
export const BOOKING_STATUSES = [
  "draft", "pending_payment", "pending_confirmation", "confirmed", "rejected", "reschedule_requested",
  "cancelled", "refund_pending", "refunded", "completed", "no_show", "disputed",
] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

export const BOOKING_STATUS_LABEL: Record<BookingStatus, string> = {
  draft: "Draft", pending_payment: "Pending payment", pending_confirmation: "Pending confirmation", confirmed: "Confirmed",
  rejected: "Rejected", reschedule_requested: "Reschedule requested", cancelled: "Cancelled", refund_pending: "Refund pending",
  refunded: "Refunded", completed: "Completed", no_show: "No-show", disputed: "Disputed",
};

export const BOOKING_TYPES = ["temple", "home", "online"] as const;
export type BookingType = (typeof BOOKING_TYPES)[number];
export const BOOKING_TYPE_LABEL: Record<BookingType, string> = { temple: "At a temple", home: "At home / venue", online: "Online" };

/** States that still hold a slot / a Pandit's time. */
export const ACTIVE_BOOKING_STATUSES: readonly BookingStatus[] = ["pending_payment", "pending_confirmation", "confirmed", "reschedule_requested"];
export const isActiveBooking = (s: BookingStatus) => ACTIVE_BOOKING_STATUSES.includes(s);

export const BOOKING_PAYMENT_STATUSES = ["not_required", "unpaid", "paid", "refunded"] as const;
export type BookingPaymentStatus = (typeof BOOKING_PAYMENT_STATUSES)[number];
export const BOOKING_PAYMENT_LABEL: Record<BookingPaymentStatus, string> = { not_required: "No payment", unpaid: "To be paid", paid: "Paid", refunded: "Refunded" };

/** Staff actions. `to` is the resulting status; "end" actions on a paid booking go to `refund_pending` instead (see nextStatus). */
export const STAFF_ACTIONS = {
  confirm: { from: ["pending_confirmation", "reschedule_requested"], to: "confirmed", label: "Confirm" },
  reject: { from: ["pending_confirmation", "reschedule_requested"], to: "rejected", label: "Reject" },
  reschedule: { from: ["pending_confirmation", "confirmed", "reschedule_requested"], to: "reschedule_requested", label: "Propose new time" },
  cancel: { from: ["pending_payment", "pending_confirmation", "confirmed", "reschedule_requested"], to: "cancelled", label: "Cancel" },
  complete: { from: ["confirmed"], to: "completed", label: "Mark completed" },
  no_show: { from: ["confirmed"], to: "no_show", label: "Mark no-show" },
  dispute: { from: ["completed", "no_show"], to: "disputed", label: "Open dispute" },
  resolve: { from: ["disputed"], to: "completed", label: "Resolve as completed" },
  refund: { from: ["refund_pending", "disputed"], to: "refunded", label: "Record refund" },
} as const satisfies Record<string, { from: readonly BookingStatus[]; to: BookingStatus; label: string }>;
export type StaffAction = keyof typeof STAFF_ACTIONS;
export const STAFF_ACTION_KEYS = Object.keys(STAFF_ACTIONS) as StaffAction[];

/** Customer actions on their own booking. */
export const CUSTOMER_ACTIONS = {
  cancel: { from: ["pending_payment", "pending_confirmation", "confirmed", "reschedule_requested"], to: "cancelled" },
  accept_reschedule: { from: ["reschedule_requested"], to: "confirmed" },
} as const satisfies Record<string, { from: readonly BookingStatus[]; to: BookingStatus }>;
export type CustomerAction = keyof typeof CUSTOMER_ACTIONS;

const ENDS: readonly BookingStatus[] = ["rejected", "cancelled"];

/**
 * Status after an action, or null if the action is not allowed from `from`. A booking that was paid and is then
 * rejected or cancelled moves to `refund_pending` (PRD §6.6: payment handling follows policy) rather than ending silently.
 */
export function nextStatus(action: StaffAction | CustomerAction, from: BookingStatus, paid: boolean, by: "staff" | "customer"): BookingStatus | null {
  const table: Record<string, { from: readonly BookingStatus[]; to: BookingStatus }> = by === "staff" ? STAFF_ACTIONS : CUSTOMER_ACTIONS;
  const rule = table[action];
  if (!rule || !rule.from.includes(from)) return null;
  if (action === "refund" && !paid) return null;
  if (paid && ENDS.includes(rule.to)) return "refund_pending";
  return rule.to;
}

/** Actions a staff member may offer for a booking in `status` (for the admin screen). */
export const staffActionsFor = (status: BookingStatus, paid: boolean) =>
  STAFF_ACTION_KEYS.filter((a) => nextStatus(a, status, paid, "staff") !== null);
