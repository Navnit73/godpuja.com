import type { Metadata } from "next";
import Link from "next/link";
import Forbidden from "@/components/ui/Forbidden";
import PageHeader from "@/components/ui/PageHeader";
import { currentUser } from "@/server/auth/guard";
import { can } from "@/server/auth/permissions";
import { listCampaignsAdmin, listRecipients } from "@/server/services/donations";
import CampaignsClient from "./CampaignsClient";

export const metadata: Metadata = { title: "Donation campaigns" };

export default async function CampaignsPage() {
  const user = await currentUser();
  if (!user || !can(user.role, "donations:read")) return <Forbidden />;
  const [rows, recipients] = await Promise.all([listCampaignsAdmin(), listRecipients()]);
  return (
    <>
      <PageHeader title="Donation campaigns" description="What people give for, such as Annadanam or a temple's general fund. A campaign is public only while its recipient is verified and active."
        actions={<Link href="/admin/donations" className="btn-outline">Back to donations</Link>} />
      <CampaignsClient initial={rows} recipients={recipients.map((r) => ({ id: r.id, name: r.legalName, verified: r.verification.status === "verified" && r.isActive }))} canWrite={can(user.role, "donations:write")} />
    </>
  );
}
