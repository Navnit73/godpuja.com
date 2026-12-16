import type { Metadata } from "next";
import { io } from "next/cache";
import { Suspense, type ReactNode } from "react";
import { themeToCssRule } from "@/lib/theme";
import { env } from "@/server/env";
import { getSiteSettings } from "@/server/public/settings";
import { getPublicTheme } from "@/server/public/theme";
import SiteFooter, { FooterShell } from "@/components/store/SiteFooter";
import Analytics from "@/components/store/Analytics";
import SiteHeader, { HeaderShell } from "@/components/store/SiteHeader";

/** Site-wide SEO defaults from /admin/seo; each page fills in its own title, description and canonical. */
export async function generateMetadata(): Promise<Metadata> {
  await io();
  const s = await getSiteSettings();
  return {
    metadataBase: new URL(env().SITE_URL),
    title: { default: s.defaultTitle, template: `%s — ${s.siteName}` },
    description: s.defaultDescription,
    openGraph: { siteName: s.siteName, locale: "en_IN", type: "website", images: s.defaultOgImage ? [{ url: s.defaultOgImage }] : undefined },
    twitter: { card: s.defaultOgImage ? "summary_large_image" : "summary", site: s.twitterHandle || undefined },
  };
}

/** Zero-FOUC SSR design-token overrides from /admin/theme. Emits nothing when the default palette is active. */
async function StoreThemeStyle() {
  await io();
  const theme = await getPublicTheme().catch((e) => {
    console.error("[theme] read failed", e);
    return null;
  });
  const css = theme ? themeToCssRule(theme, ":root") : "";
  if (!css) return null;
  return <style id="store-theme" dangerouslySetInnerHTML={{ __html: css }} />;
}

/** Search Console tag and consent-gated GA4, from /admin/seo. Renders nothing until an ID is configured. */
async function Tracking() {
  await io();
  const s = await getSiteSettings();
  return (
    <>
      {s.searchConsoleVerification && <meta name="google-site-verification" content={s.searchConsoleVerification} />}
      {s.gaMeasurementId && <Analytics id={s.gaMeasurementId} />}
    </>
  );
}

// Storefront chrome. Admin and login sit outside this group and keep their own layouts.
export default function StoreLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <Suspense fallback={null}>
        <StoreThemeStyle />
      </Suspense>
      <Suspense fallback={<HeaderShell />}>
        <SiteHeader />
      </Suspense>
      {children}
      <Suspense fallback={<FooterShell />}>
        <SiteFooter />
      </Suspense>
      <Suspense fallback={null}>
        <Tracking />
      </Suspense>
    </>
  );
}
