import type { Permission } from "@/server/auth/permissions";
import type { IconName } from "./icons";

export type NavGroup = "Overview" | "Content" | "Commerce" | "Temples & bookings" | "Settings";
export type NavItem = { label: string; href: string; permission: Permission; icon: IconName; group: NavGroup };
export const NAV_GROUPS: NavGroup[] = ["Overview", "Content", "Commerce", "Temples & bookings", "Settings"];

// Order within a group = sidebar order: most-used first. Add an item here when its module ships (see docs/IMPLEMENTATION_PLAN.md).
export const ADMIN_NAV: NavItem[] = [
  { label: "Dashboard", href: "/admin", permission: "dashboard:read", icon: "dashboard", group: "Overview" },
  { label: "Homepage", href: "/admin/homepage", permission: "home:write", icon: "home", group: "Content" },
  { label: "Pages", href: "/admin/pages", permission: "pages:read", icon: "pages", group: "Content" },
  { label: "Blog", href: "/admin/blog", permission: "pages:read", icon: "blog", group: "Content" },
  { label: "Guides", href: "/admin/guides", permission: "pages:read", icon: "guides", group: "Content" },
  { label: "Pooja Vidhi", href: "/admin/pooja-vidhi", permission: "vidhi:read", icon: "guides", group: "Content" },
  { label: "Aarti & Mantras", href: "/admin/aarti-mantras", permission: "devotional:read", icon: "guides", group: "Content" },
  { label: "Media", href: "/admin/media", permission: "media:write", icon: "media", group: "Content" },
  { label: "Navigation", href: "/admin/navigation", permission: "nav:write", icon: "navigation", group: "Content" },
  { label: "Footer", href: "/admin/footer", permission: "footer:write", icon: "footer", group: "Content" },
  { label: "Orders", href: "/admin/orders", permission: "orders:read", icon: "orders", group: "Commerce" },
  { label: "Products", href: "/admin/products", permission: "products:read", icon: "products", group: "Commerce" },
  { label: "Categories", href: "/admin/categories", permission: "categories:write", icon: "categories", group: "Commerce" },
  { label: "Inventory", href: "/admin/inventory", permission: "inventory:write", icon: "inventory", group: "Commerce" },
  { label: "Coupons", href: "/admin/coupons", permission: "coupons:write", icon: "orders", group: "Commerce" },
  { label: "Reviews", href: "/admin/reviews", permission: "reviews:write", icon: "guides", group: "Commerce" },
  { label: "Shipping rates", href: "/admin/shipping", permission: "tax:write", icon: "inventory", group: "Commerce" },
  { label: "Tax rules", href: "/admin/tax", permission: "tax:write", icon: "seo", group: "Commerce" },
  { label: "Bookings", href: "/admin/bookings", permission: "bookings:read", icon: "calendar", group: "Temples & bookings" },
  { label: "Temples", href: "/admin/temples", permission: "temples:read", icon: "temple", group: "Temples & bookings" },
  { label: "Pandits", href: "/admin/pandits", permission: "providers:read", icon: "pandit", group: "Temples & bookings" },
  { label: "Donations", href: "/admin/donations", permission: "donations:read", icon: "heart", group: "Temples & bookings" },
  { label: "SEO", href: "/admin/seo", permission: "seo:write", icon: "seo", group: "Settings" },
  { label: "Theme & design", href: "/admin/theme", permission: "settings:write", icon: "palette", group: "Settings" },
  { label: "Users & roles", href: "/admin/users", permission: "users:read", icon: "users", group: "Settings" },
];

export const BREADCRUMB_LABELS: Record<string, string> = {
  admin: "Admin",
  users: "Users & roles",
  pages: "Pages",
  blog: "Blog",
  guides: "Guides",
  "pooja-vidhi": "Pooja Vidhi",
  "aarti-mantras": "Aarti & Mantras",
  navigation: "Navigation",
  seo: "SEO",
  theme: "Theme & design",
  homepage: "Homepage",
  categories: "Categories",
  products: "Products",
  inventory: "Inventory",
  orders: "Orders",
  coupons: "Coupons",
  reviews: "Reviews",
  tax: "Tax rules",
  shipping: "Shipping rates",
  media: "Media",
  footer: "Footer",
  temples: "Temples",
  services: "Services",
  bookings: "Bookings",
  pandits: "Pandits",
  donations: "Donations",
  recipients: "Recipients",
  campaigns: "Campaigns",
  new: "New",
};
