import type { Metadata } from "next";
import Forbidden from "@/components/ui/Forbidden";
import PageHeader from "@/components/ui/PageHeader";
import { allCountries, countryName } from "@/lib/address";
import { formatMoney } from "@/lib/money";
import { currentUser } from "@/server/auth/guard";
import { can } from "@/server/auth/permissions";
import { env } from "@/server/env";
import { listShippingRates } from "@/server/services/shipping";
import ShippingClient from "./ShippingClient";

export const metadata: Metadata = { title: "Shipping rates" };

export default async function ShippingPage() {
  const user = await currentUser();
  if (!user || !can(user.role, "tax:write")) return <Forbidden />;
  const e = env();
  return (
    <>
      <PageHeader title="Shipping rates" description="One rate per destination country. A country with an active rate can be delivered to." />
      <p className="mb-4 text-sm text-muted">
        Countries without a rate use the default ({formatMoney(e.SHIPPING_FLAT_PAISE)}, free over {formatMoney(e.FREE_SHIPPING_OVER_PAISE)}) and are deliverable only if listed in SHIPPING_COUNTRIES: {e.SHIPPING_COUNTRIES.map((c) => countryName(c) ?? c).join(", ")}.
        To stop a product going to a country, set “Cannot ship to” on the product.
      </p>
      <ShippingClient initial={await listShippingRates()} countries={allCountries()} />
    </>
  );
}
