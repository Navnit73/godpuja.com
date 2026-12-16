import type { Metadata } from "next";
import Forbidden from "@/components/ui/Forbidden";
import PageHeader from "@/components/ui/PageHeader";
import { isTempleScoped } from "@/lib/roles";
import { currentUser } from "@/server/auth/guard";
import { can } from "@/server/auth/permissions";
import TempleEditor from "../TempleEditor";

export const metadata: Metadata = { title: "New temple" };

export default async function NewTemple() {
  const user = await currentUser();
  if (!user || !can(user.role, "temples:write") || isTempleScoped(user.role)) return <Forbidden />;
  return (
    <>
      <PageHeader title="New temple" description="Temples start as unverified drafts. Verify and publish them once the temple and its representative have been checked." />
      <TempleEditor temple={null} canFeature={can(user.role, "temples:verify")} />
    </>
  );
}
