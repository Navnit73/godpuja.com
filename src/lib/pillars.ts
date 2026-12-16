/**
 * The five pillars plus Donate (PRD v1.1 §3, §4). A pillar shows "Coming soon" while `live` is false.
 */
export const PILLARS = [
  { key: "shop", label: "Shop Products", text: "Puja samagri, idols and more", href: "/shop", live: true },
  { key: "temples", label: "Find Temples", text: "Temples and their services", href: "/temples", live: true },
  { key: "book", label: "Book a Pooja", text: "At a temple, at home or online", href: "/book-a-pooja", live: true },
  { key: "vidhi", label: "Pooja Vidhi", text: "Step-by-step ritual guides", href: "/pooja-vidhi", live: true },
  { key: "aarti", label: "Aarti & Mantras", text: "Lyrics, meaning and audio", href: "/aarti", live: true },
  { key: "donate", label: "Donate", text: "Support temples and seva", href: "/donate", live: true },
] as const;

