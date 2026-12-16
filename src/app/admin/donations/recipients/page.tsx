import type { Metadata } from "next";
import Link from "next/link";
import Forbidden from "@/components/ui/Forbidden";
import PageHeader from "@/components/ui/PageHeader";
import { currentUser } from "@/server/auth/guard";
import { can } from "@/server/auth/permissions";
import { listRecipients } from "@/server/services/donations";
import { templeOptions } from "@/server/services/temples";
import RecipientsClient from "./RecipientsClient";

export const metadata: Metadata = { title: "Donation recipients" };

export default async function RecipientsPage() {
  const user = await currentUser();
  if (!user || !can(user.role, "donations:read")) return <Forbidden />;
  const [rows, temples] = await Promise.all([listRecipients(), templeOptions(user)]);
  return (
    <>
      <PageHeader title="Donation recipients" description="The legal bodies that receive donations, and how donors pay them directly. Only verified, active recipients appear to donors."
        actions={<Link href="/admin/donations" className="btn-outline">Back to donations</Link>} />
      <RecipientsClient initial={rows} temples={temples} canWrite={can(user.role, "donations:write")} />
    </>
  );
}
