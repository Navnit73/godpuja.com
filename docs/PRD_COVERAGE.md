# PRD v1.1 coverage (as of Stage 23, 2026-12-16)

✅ built · 🟡 partly · ❌ not built (planned stage in brackets)

| PRD § | Feature | Status | Notes |
|---|---|---|---|
| 3 | Primary nav: Shop, Pooja Vidhi, Aarti & Mantras, Support | ✅ | Header menu is admin-managed (`/admin/navigation`) |
| 3 | Nav: Temples, Book a Pooja, Donate | 🟡 | Pages are live; add them to the header menu in `/admin/navigation` (menus are admin data) |
| 3 | My Account: profile, orders, bookings, donations, wishlist, addresses | ✅ | |
| 3 | Support pages: about, contact, FAQs, shipping, returns, privacy, terms, cookies, retention | ✅ | **Cancellation policy page missing**; legal text is sample (owner review) |
| 4 | Hero, quick-access tiles, categories, featured/best-selling products | ✅ | Homepage sections are reorderable in `/admin/homepage` |
| 4 | Festival collections and campaigns | 🟡 | A category + banner; no scheduled campaigns |
| 4 | Featured temples, temple-booking promo, Pandit promo | 🟡 | Quick-access tiles link to Temples / Book a Pooja / Donate; no dedicated homepage section types yet |
| 4 | Pooja Vidhi and Aarti/Mantra highlights | ✅ | Audio badge only where rights are valid |
| 5 | Catalogue, filters (category, price, deity, material, occasion, size, availability, rating), sorting | ✅ | |
| 5 | Product detail, reviews, related, recently viewed, wishlist | ✅ | |
| 5 | Cart, coupons, tax, guest checkout, order tracking, cancel/return, invoice, admin fulfilment | ✅ | |
| 5 | Online payment | ✅ | Razorpay (UPI, cards, net banking, wallets) + COD; needs `RAZORPAY_*` keys and the webhook set up. Bookings: online optional/required per pooja |
| 6 | Temples: discovery, profiles, service catalogue, booking, operator portal, verification | ✅ | Online payment via Razorpay (per-pooja setting) or at the temple |
| 7 | Donations | ✅ | Donor pays the verified recipient directly (assumed decision 12; owner to confirm) |
| 8 | Pooja Vidhi module | ✅ | Reviewer + date required to publish |
| 9 | Aarti & Mantras: lyrics, meaning, language, browse/search, player, rights expiry, favourites, playlists, sharing | ✅ | No licensed audio yet |
| 10 | Book a Pandit (home, venue, online) | ✅ | Request-and-confirm; availability (hours, away dates, clash check) and moderated ratings (Stage 27) |
| 11 | Customer accounts | ✅ | |
| 12 | Admin: products, orders, content, media, SEO, users/roles, temples, bookings, Pandits, donations | ✅ | Assign temples to operators via `User.templeIds` |
| 13 | Multi-currency, localisation | ❌ | Deferred by owner; data is global-ready |
| 13 | Destination-dependent shipping and product restrictions | ✅ | Per-country rates in `/admin/shipping`; "Cannot ship to" per product |
| 20 | Phase 3: advanced search, playlists, personalisation | ✅ | Pandit availability + online-session links done (Stage 27); Hindi UI not built (owner: out of scope for now) |
| 16 | GA4 / Search Console | ✅ | Consent-gated; needs IDs in `/admin/seo` |
| 16 | Email (Resend), Google sign-in, Cloudinary | 🟡 | Built; need real credentials |
| 19 | Security, privacy pages, accessibility | ✅ / 🟡 | Self-verified; independent audit pending |
| 19.3 | Performance targets (Lighthouse) | ❌ | Not measured yet |
