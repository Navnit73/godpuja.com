import type { Metadata } from "next";
import Forbidden from "@/components/ui/Forbidden";
import PageHeader from "@/components/ui/PageHeader";
import { currentUser } from "@/server/auth/guard";
import { can } from "@/server/auth/permissions";
import { getAdminTheme } from "@/server/services/theme";
import ThemeEditor from "./ThemeEditor";

export const metadata: Metadata = { title: "Theme & design" };

export default async function AdminThemePage() {
  const user = await currentUser();
  if (!user || !can(user.role, "settings:write")) return <Forbidden />;
  const theme = await getAdminTheme();
  return (
    <>
      <PageHeader
        title="Theme & design"
        description="Customize storefront colors, typography, button styles, corner radii, shadows and announcement copy without changing code. All color pairings are validated against WCAG 2.1 AA contrast."
      />
      <ThemeEditor initial={theme} />
    </>
  );
}
