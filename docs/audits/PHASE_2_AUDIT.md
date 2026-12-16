# Phase 2 audit — Stages 18–23 (temples, slots, bookings, donations, Pandits)

Date: 2026-12-16 · Status: `IMPLEMENTATION_COMPLETE` (independent code review done and its findings fixed; release sign-off open)

## Verification run

| Check | Result |
|---|---|
| `tsc --noEmit`, `eslint` | Clean |
| `next build` (Next 16.4.6) | Passes; the Stage 17 security blocker no longer occurs |
| `tests/phase2.test.ts` | 28 tests: status machine, schedules, devotee-field minimisation, pricing, donation rules, plus DB scenarios §21.1 #5–11, #13 and review regressions |
| `scripts/e2e-phase2.mjs` (real Chrome, isolated `godpuja_e2e` DB) | 40/40: discovery and real 404s, instant vs approval booking, last-slot race (exactly one 201, one 409), operator scope, capacity floor, rejection releases the place, Pandit assign→confirm, donation→reconciliation→CSV, sitemap; axe clean on every new public/account page; 390 px fit |

## Independent review (fresh reviewer, server code) — findings and fixes

| # | Finding | Fix |
|---|---|---|
| 1 | Donation CSV: a `\r` inside a field was not quoted, so a formula could start a new row | `\r` now forces quoting (test) |
| 2 | Re-confirming a paid Pandit booking reset payment to unpaid, skipping the refund on later cancel | Price/payment cannot change once paid (test) |
| 3 | Customer "accept new time" could confirm a Pandit request with no Pandit assigned | Goes back to pending confirmation instead (test) |
| 4 | `bookings:refund` was never enforced; operators could record payments/refunds | `mark_paid` and `refund` require it; UI hides them otherwise (test) |
| 5 | Changing a temple's time zone created a second set of slots next to booked ones (overbooking) | Time zone is fixed while upcoming slots exist (test) |
| 6 | Pledged donors still saw payment details of a suspended recipient | Details hidden, warning shown (test) |
| — | Smaller: mark-paid on closed bookings; reschedule into the past; booking beyond the 90-day window by slot id | All refused |

Reviewer confirmed correct: guarded slot take/release inside transactions (no drift, never negative); reschedule moves the reservation atomically; idempotency (key bound to the account, duplicate-key race handled); NOT_FOUND for out-of-scope temple records; devotee details only for in-scope `bookings:write`; public queries always require published + verified; Pandit contact details never public; donation amounts immutable.

## Known limits (accepted, owner to decide)

- **No online payment** (gateway decision 8 open): booking prices are shown and paid at the temple / as agreed; staff record payment. `pending_payment` is reserved for the gateway.
- **Decision 12 assumed** = direct recipient arrangement (PRD §23 recommendation): donors pay the recipient; GodPuja records and reconciles, never holds funds.
- Deleting a temple/service checks for bookings without a transaction (an admin-only, rare race).
- Admin "not found" pages stream with HTTP 200 (same as all existing admin records); public pages return real 404s.
- §21.1 #12 (currency at checkout) is Phase 3. Pandit ratings, homepage temple/Pandit section types and header menu entries (admin data) are not built.
- Not done: screen-reader pass, Lighthouse, release audit of email copy with real Resend.
