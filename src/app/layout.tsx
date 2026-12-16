import type { Metadata } from "next";
import { DM_Sans, Hind, Inter, Lora, Noto_Sans_Devanagari, Playfair_Display, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";

const hind = Hind({ variable: "--font-hind", subsets: ["latin", "devanagari"], weight: ["400", "500", "600"], display: "swap" });
const jakarta = Plus_Jakarta_Sans({ variable: "--font-jakarta", subsets: ["latin"], weight: ["500", "600", "700", "800"], display: "swap" });

// Optional CMS theme fonts: preload=false so default pages download 0 extra font bytes unless selected in /admin/theme.
const inter = Inter({ variable: "--font-inter", subsets: ["latin"], weight: ["400", "500", "600", "700"], display: "swap", preload: false });
const dmSans = DM_Sans({ variable: "--font-dm-sans", subsets: ["latin"], weight: ["400", "500", "600", "700"], display: "swap", preload: false });
const playfair = Playfair_Display({ variable: "--font-playfair", subsets: ["latin"], weight: ["600", "700", "800"], display: "swap", preload: false });
const lora = Lora({ variable: "--font-lora", subsets: ["latin"], weight: ["600", "700"], display: "swap", preload: false });

// Mantras and aarti are written in Devanagari (PRD v1.1 §17). Not preloaded: the browser fetches it only for pages that contain such text.
const devanagari = Noto_Sans_Devanagari({ variable: "--font-devanagari", subsets: ["devanagari"], weight: ["400", "500", "600"], display: "swap", preload: false });

const FONT_VARS = [hind, jakarta, inter, dmSans, playfair, lora, devanagari].map((f) => f.variable).join(" ");

export const metadata: Metadata = {
  metadataBase: new URL(process.env.SITE_URL ?? "http://localhost:3000"),
  title: "GodPuja — Sacred rituals, made simple",
  description: "Book pujas, find blessings and connect with tradition.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${FONT_VARS} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col"><a href="#main" className="skip-link">Skip to main content</a>{children}</body>
    </html>
  );
}
