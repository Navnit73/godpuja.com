// Phase 2 end-to-end run (PRD v1.1 §21.1 #5–11, #13) in real Chrome against a server on the E2E database.
//   npx tsx scripts/e2e-phase2-seed.ts
//   MONGODB_URI=<…/godpuja_e2e> SITE_URL=http://localhost:3117 npx next start -p 3117   (after `next build`)
//   BASE=http://localhost:3117 node scripts/e2e-phase2.mjs
// #12 (destination country / currency at checkout) belongs to Phase 3 multi-currency and is not covered here.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { chromium } from "playwright-core";

const require = createRequire(import.meta.url);
const BASE = process.env.BASE ?? "http://localhost:3117";
const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const seed = JSON.parse(fs.readFileSync(path.join(os.tmpdir(), "godpuja-e2e-phase2.json"), "utf8"));
const axeSource = fs.readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
let failures = 0, checks = 0;
const check = (ok, msg) => { checks++; if (!ok) failures++; console.log(`  ${ok ? "ok  " : "FAIL"} ${msg}`); };
async function axe(page, name) {
  await page.evaluate(axeSource);
  const v = await page.evaluate(async () => (await axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] })).violations.map((x) => `${x.id}@${x.nodes[0]?.target?.join(" ")}`));
  check(v.length === 0, `${name}: axe clean${v.length ? ` — ${v.join("; ")}` : ""}`);
}
/** Visible within 10 s (content streams in after navigation; isVisible() alone does not wait). */
const seen = (loc) => loc.first().waitFor({ state: "visible", timeout: 10_000 }).then(() => true, () => false);
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const istDay = (offset) => new Date(Date.now() + 5.5 * 3600_000 + offset * 86_400_000).toISOString().slice(0, 10);

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const errors = [];
async function session(email, viewport = { width: 1280, height: 900 }) {
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(String(e)));
  if (email) {
    await page.goto(BASE + "/login", { waitUntil: "networkidle" });
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(seed.password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 15_000 });
  }
  return { ctx, page };
}

try {
  // ---- #5 discovery, verification, timezone, offerings
  console.log("#5 Temple discovery");
  {
    const { ctx, page } = await session(null, { width: 390, height: 844 });
    await page.goto(BASE + "/temples", { waitUntil: "networkidle" });
    check(await seen(page.getByRole("link", { name: "Shri Kashi Vishwanath" })), "directory lists a verified temple");
    check((await page.getByRole("link", { name: "Hidden Mandir" }).count()) === 0, "…and hides the unverified one");
    check((await overflow(page)) <= 1, "directory fits 390 px");
    await axe(page, "temple directory");
    check((await page.goto(BASE + "/temples/in/varanasi/hidden-mandir")).status() === 404, "unverified temple URL is a real 404");
    await page.goto(BASE + "/temples?deity=Hanuman", { waitUntil: "networkidle" });
    check(await seen(page.getByRole("link", { name: "Sankat Mochan" })) && (await page.getByRole("link", { name: "Shri Kashi Vishwanath" }).count()) === 0, "deity filter works");
    const res = await page.goto(BASE + "/temples/in/varanasi/shri-kashi-vishwanath", { waitUntil: "networkidle" });
    check(res.status() === 200, "temple profile 200");
    check((await page.getByText(/Asia\/Kolkata/).count()) > 0, "temple shows its local time zone");
    check(await seen(page.getByRole("heading", { name: "Rudrabhishek" })), "temple lists its own poojas");
    check((await page.getByText("Verified by GodPuja").count()) > 0 && (await page.getByText(/not independently verified/).count()) > 0, "verified vs supplied sections are labelled");
    const ld = (await page.locator('script[type="application/ld+json"]').allTextContents()).join(" ");
    check(ld.includes("HinduTemple") && ld.includes("GeoCoordinates") && !ld.includes('"event"'), "JSON-LD has verified location only (events not verified)");
    check((await overflow(page)) <= 1, "temple profile fits 390 px");
    await axe(page, "temple profile");
    await ctx.close();
  }

  // ---- #6 book: instant → confirmed, approval → pending
  console.log("#6 Temple booking");
  const { ctx: cctx, page: cp } = await session(seed.users.customer);
  await cp.goto(BASE + "/temples/in/varanasi/shri-kashi-vishwanath/ganga-aarti-seva", { waitUntil: "networkidle" });
  await axe(cp, "pooja page with booking form");
  await cp.getByLabel("Date").fill(istDay(2));
  await cp.getByText(/18:30/).click();
  await cp.getByLabel("Gotra").fill("Kashyap");
  await cp.getByLabel("Phone").fill("9876543210");
  await cp.getByRole("checkbox", { name: /cancellation terms/ }).check();
  await cp.getByRole("button", { name: "Book now" }).click();
  await cp.waitForURL(/\/account\/bookings\/[a-f0-9]{24}/, { timeout: 15_000 });
  check(await seen(cp.getByText("Your booking is confirmed.")), "instant service: confirmed straight away");
  check(await seen(cp.getByText(/6:30 pm IST/).first()), "booking time shown with its zone");
  await axe(cp, "account booking page");

  await cp.goto(BASE + "/temples/in/varanasi/shri-kashi-vishwanath/rudrabhishek", { waitUntil: "networkidle" });
  await cp.getByLabel("Date").fill(istDay(1));
  await cp.getByText(/10:00/).click();
  await cp.getByLabel("Phone").fill("9876543210");
  await cp.getByRole("checkbox", { name: /cancellation terms/ }).check();
  await cp.getByRole("button", { name: "Send booking request" }).click();
  await cp.waitForURL(/\/account\/bookings\/[a-f0-9]{24}/, { timeout: 15_000 });
  const pendingUrl = cp.url();
  const pendingId = pendingUrl.match(/bookings\/([a-f0-9]{24})/)[1];
  check(await seen(cp.getByText("Pending confirmation").first()), "approval service: pending temple confirmation");

  // ---- #7 two customers race for the last place
  console.log("#7 Last-slot race");
  const { ctx: c2ctx, page: c2 } = await session(seed.users.customer2);
  const day3 = istDay(3);
  const avail = await (await cp.request.get(`${BASE}/api/temple-services/${seed.rudra}/availability?day=${day3}`)).json();
  const slotId = avail.data.slots[0].id;
  const body = (name) => ({ type: "temple", serviceId: seed.rudra, slotId, contact: { name, phone: "9876543210" }, devotees: [{ name, gotra: "", nakshatra: "", rashi: "", dateOfBirth: "" }], sankalpa: "", attendees: null, instructions: "", offering: null, acceptTerms: true });
  const post = (p, name) => p.request.post(`${BASE}/api/bookings`, { data: body(name), headers: { "Idempotency-Key": `race-${name}-${Date.now()}`, Origin: BASE } });
  const [r1, r2] = await Promise.all([post(cp, "Asha"), post(c2, "Ravi")]);
  const codes = [r1.status(), r2.status()].sort();
  check(codes[0] === 201 && codes[1] === 409, `exactly one wins the last place (got ${codes.join(", ")})`);

  // ---- #8 / #13 operator: scope, capacity cannot drop below booked
  console.log("#8 & #13 Temple operator");
  const { ctx: octx, page: op } = await session(seed.users.operator);
  await op.goto(BASE + "/admin/temples", { waitUntil: "networkidle" });
  check(await seen(op.getByRole("link", { name: "Shri Kashi Vishwanath" })) && (await op.getByRole("link", { name: "Sankat Mochan" }).count()) === 0, "operator sees only their temple");
  // Admin pages stream inside the layout's Suspense, so "not found" is rendered with status 200 (as for every admin record).
  await op.goto(BASE + `/admin/bookings/${seed.otherBooking}`, { waitUntil: "networkidle" });
  check(await seen(op.getByRole("heading", { name: "Page not found" })) && (await op.getByText("Hanuman Chalisa Path").count()) === 0, "operator cannot open another temple's booking (#13)");
  await op.goto(BASE + "/admin/bookings", { waitUntil: "networkidle" });
  check((await op.getByText("Hanuman Chalisa Path").count()) === 0, "…nor see it in the list");
  await op.goto(BASE + `/admin/temples/${seed.kashi}/services/${seed.rudra}?from=${day3}`, { waitUntil: "networkidle" });
  const cap = op.getByLabel(`Capacity at ${day3} 10:00`);
  await cap.fill("0");
  await op.getByRole("row", { name: /10:00/ }).first().getByRole("button", { name: "Save" }).click();
  check(await seen(op.getByText(/already booked at this time/)), "capacity below booked places is refused (#8)");
  await axe(op, "admin slot calendar");

  // ---- #9 operator rejects → customer sees it
  console.log("#9 Rejection");
  await op.goto(BASE + `/admin/bookings/${pendingId}`, { waitUntil: "networkidle" });
  check(await seen(op.getByText("Asha").first()), "operator sees the devotee details of their booking");
  await op.getByRole("button", { name: "Reject" }).click();
  await op.getByLabel(/Note to the customer/).fill("The priest is away that day, sorry.");
  await op.getByRole("dialog").getByRole("button", { name: "Reject" }).click();
  await op.waitForTimeout(1500);
  await cp.goto(pendingUrl, { waitUntil: "networkidle" });
  check(await seen(cp.getByText("Rejected").first()) && await seen(cp.getByText("The priest is away that day, sorry.").first()), "customer sees the rejection and the temple's message");
  const again = await (await cp.request.get(`${BASE}/api/temple-services/${seed.rudra}/availability?day=${istDay(1)}`)).json();
  check(again.data.slots.length === 1, "the rejected booking's place is free again");
  await octx.close();

  // ---- #10 Pandit request → assign → confirm
  console.log("#10 Pandit booking");
  await cp.goto(BASE + "/book-a-pooja", { waitUntil: "networkidle" });
  check(await seen(cp.getByText("Pt. Ramesh Sharma")), "verified Pandit listed");
  await axe(cp, "book a pooja");
  await cp.getByLabel("Online / live").check();
  await cp.getByLabel("Ceremony").selectOption("havan");
  await cp.getByLabel("Preferred date").fill(istDay(5));
  await cp.getByLabel("Phone").fill("9876543210");
  await cp.getByLabel("How you would like to join").fill("Zoom please");
  await cp.getByRole("checkbox", { name: /understand this is a request/ }).check();
  await cp.getByRole("button", { name: "Send request" }).click();
  await cp.waitForURL(/\/account\/bookings\/[a-f0-9]{24}/, { timeout: 15_000 });
  const panditUrl = cp.url();
  const panditId = panditUrl.match(/bookings\/([a-f0-9]{24})/)[1];
  check(await seen(cp.getByText("Pending confirmation").first()), "request is pending");
  const { ctx: actx, page: ap } = await session(seed.users.admin);
  await ap.goto(BASE + `/admin/bookings/${panditId}`, { waitUntil: "networkidle" });
  await ap.getByRole("button", { name: "Assign Pandit" }).click();
  await ap.getByLabel("Pandit", { exact: true }).selectOption({ label: "Pt. Ramesh Sharma" });
  await ap.getByRole("dialog").getByRole("button", { name: "Assign Pandit" }).click();
  await ap.waitForTimeout(1500);
  await ap.reload({ waitUntil: "networkidle" });
  await ap.getByRole("button", { name: "Confirm" }).click();
  await ap.getByLabel(/Agreed price/).fill("5100");
  await ap.getByRole("dialog").getByRole("button", { name: "Confirm" }).click();
  await ap.waitForTimeout(1500);
  await cp.goto(panditUrl, { waitUntil: "networkidle" });
  check(await seen(cp.getByText("Confirmed").first()) && await seen(cp.getByText("Pt. Ramesh Sharma")) && await seen(cp.getByText("₹5,100")), "customer sees confirmed, assigned Pandit and price");

  // ---- #11 donation to a verified recipient
  console.log("#11 Donation");
  check((await cp.goto(BASE + "/donate/hidden-appeal")).status() === 404, "unverified recipient's campaign is a real 404");
  await cp.goto(BASE + "/donate/annadanam", { waitUntil: "networkidle" });
  await axe(cp, "campaign page");
  await cp.getByRole("button", { name: "₹1,100" }).click();
  await cp.getByRole("checkbox", { name: /pay Shri Kashi/ }).check();
  await cp.getByRole("button", { name: "Continue" }).click();
  await cp.waitForURL(/\/account\/donations\/[a-f0-9]{24}/, { timeout: 15_000 });
  check(await seen(cp.getByText("UPI ID: kashitrust@sbi")), "donor sees how to pay the recipient directly");
  check(await seen(cp.getByText(/not an invoice or a tax receipt/)) && (await cp.getByText(/tax.deductible|80G/i).count()) === 0, "acknowledgement is not an invoice and makes no tax claim");
  await axe(cp, "donation acknowledgement");
  await ap.goto(BASE + "/admin/donations", { waitUntil: "networkidle" });
  await ap.getByRole("button", { name: /^Update/ }).first().click();
  await ap.getByLabel(/receipt number/).fill("KVT-881");
  await ap.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await ap.waitForTimeout(1500);
  const csv = await (await ap.request.get(BASE + "/api/admin/donations/export")).text();
  check(csv.includes("1100.00") && csv.includes("received") && csv.includes("KVT-881"), "reconciliation export shows the received donation");
  await cp.reload({ waitUntil: "networkidle" });
  check(await seen(cp.getByText("Received by recipient")), "donor sees it received");
  await actx.close();

  const sm = await (await cp.request.get(BASE + "/sitemap.xml")).text();
  check(sm.includes("/temples/in/varanasi/shri-kashi-vishwanath") && sm.includes("/donate/annadanam") && !sm.includes("hidden-mandir") && !sm.includes("hidden-appeal"), "sitemap lists public temples and campaigns only");
  check(errors.length === 0, `no uncaught page errors${errors.length ? `: ${errors[0].slice(0, 160)}` : ""}`);
  await cctx.close(); await c2ctx.close();
} finally { await browser.close(); }
console.log(`\n${checks - failures}/${checks} checks passed`);
process.exit(failures ? 1 : 0);
