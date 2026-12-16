import { handle, ok, readJson } from "@/server/api";
import { requireUser } from "@/server/auth/guard";
import { Order } from "@/server/models/Order";
import { connectDB } from "@/server/db";
import { isId } from "@/server/utils";
import { refundOrder } from "@/server/services/orders";
import { refundThroughRazorpay } from "@/server/services/razorpay-payments";
import { refundSchema } from "@/lib/validation/orders";

// Razorpay-paid orders are refunded through Razorpay (money moves), then recorded; other orders record the refund only.
export const POST = handle(async (req, ctx: RouteContext<"/api/admin/orders/[id]/refund">) => {
  const user = await requireUser("orders:refund");
  const { amount, reason } = refundSchema.parse(await readJson(req));
  const id = (await ctx.params).id;
  const actor = { id: String(user._id), name: user.name };
  await connectDB();
  const viaRazorpay = isId(id) && !!(await Order.exists({ _id: id, "payment.method": "razorpay", "payment.providerPaymentId": { $type: "string" } }));
  return ok(await (viaRazorpay ? refundThroughRazorpay(id, amount, reason, actor) : refundOrder(id, amount, reason, actor)), { status: 201 });
});
