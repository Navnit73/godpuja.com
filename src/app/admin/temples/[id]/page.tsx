import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import Forbidden from "@/components/ui/Forbidden";
import PageHeader from "@/components/ui/PageHeader";
import { ApiError } from "@/server/api";
import { assertTempleAccess } from "@/server/auth/scope";
import { currentUser } from "@/server/auth/guard";
import { can } from "@/server/auth/permissions";
import { listTempleServices } from "@/server/services/temple-services";
import { activeBookingCount, getTempleAdmin } from "@/server/services/temples";
import ServicesPanel from "../ServicesPanel";
import TempleControls from "../TempleControls";
import TempleEditor from "../TempleEditor";

export const metadata: Metadata = { title: "Temple" };

export default async function TempleAdminPage({ params }: PageProps<"/admin/temples/[id]">) {
  const user = await currentUser();
  if (!user || !can(user.role, "temples:read")) return <Forbidden />;
  const { id } = await params;
  const t = await getTempleAdmin(user, id).catch((e) => { if (e instanceof ApiError && e.code === "NOT_FOUND") notFound(); throw e; });
  let canWrite = true;
  try { assertTempleAccess(user, id, "temples:write"); } catch { canWrite = false; }
  const canVerify = can(user.role, "temples:verify");
  const [services, active] = await Promise.all([listTempleServices(user, id), canVerify ? activeBookingCount(id) : 0]);
  return (
    <>
      <PageHeader title={t.name} description={`${t.city}, ${t.country}`}
        actions={<>{t.public && <Link href={t.href} className="btn-outline" target="_blank">View public page<span className="sr-only"> (opens in a new tab)</span></Link>}<Link href={`/admin/bookings?temple=${t.id}`} className="btn-outline">Bookings</Link></>} />
      <div className="space-y-8">
        {canVerify && <TempleControls temple={t} activeBookings={active} />}
        <ServicesPanel templeId={t.id} services={services} canWrite={canWrite} />
        {canWrite ? <TempleEditor temple={t} canFeature={canVerify} /> : <p className="text-sm text-muted">You can view this temple but not edit it.</p>}
      </div>
    </>
  );
}
