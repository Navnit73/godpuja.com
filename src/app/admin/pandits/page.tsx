import type { Metadata } from "next";
import Forbidden from "@/components/ui/Forbidden";
import PageHeader from "@/components/ui/PageHeader";
import { currentUser } from "@/server/auth/guard";
import { can } from "@/server/auth/permissions";
import { listPanditsAdmin, listPendingPanditReviews } from "@/server/services/pandits";
import PanditReviews from "./PanditReviews";
import PanditsClient from "./PanditsClient";

export const metadata: Metadata = { title: "Pandits" };

export default async function PanditsPage() {
  const user = await currentUser();
  if (!user || !can(user.role, "providers:read")) return <Forbidden />;
  return (
    <>
      <PageHeader title="Pandits" description="Profiles of the Pandits we assign to home, venue and online bookings. Only verified, active profiles are public and assignable." />
      <PanditsClient initial={await listPanditsAdmin()} canWrite={can(user.role, "providers:write")} />
      <PanditReviews items={await listPendingPanditReviews()} canWrite={can(user.role, "providers:write")} />
    </>
  );
}
