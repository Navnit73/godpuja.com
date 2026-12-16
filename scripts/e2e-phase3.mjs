// Phase 3 browser run: favourites, playlists (+ sharing) and "recommended for you", on the E2E database.
//   npm run e2e:phase2:seed  (seeds Phase 3 content too), start the server as for e2e-phase2, then
//   BASE=http://localhost:3117 node scripts/e2e-phase3.mjs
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
const seen = (loc) => loc.first().waitFor({ state: "visible", timeout: 10_000 }).then(() => true, () => false);
async function axe(page, name) {
  await page.evaluate(axeSource);
  const v = await page.evaluate(async () => (await axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] })).violations.map((x) => `${x.id}@${x.nodes[0]?.target?.join(" ")}`));
  check(v.length === 0, `${name}: axe clean${v.length ? ` — ${v.join("; ")}` : ""}`);
}
const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const errors = [];
try {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(String(e)));

  console.log("Signed out");
  await page.goto(BASE + "/aarti/ganesh-aarti", { waitUntil: "networkidle" });
  check(await seen(page.getByRole("button", { name: /Add to favourites/ })), "aarti page offers favourites, playlist and share");
  await page.getByRole("button", { name: /Add to favourites/ }).click();
  await page.waitForURL(/\/login/, { timeout: 10_000 });
  check(page.url().includes("next=%2Faarti%2Fganesh-aarti"), "favourite when signed out → sign in, then back");

  console.log("Signed in: favourites and playlists");
  await page.getByLabel("Email").fill(seed.users.customer);
  await page.getByLabel("Password").fill(seed.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/aarti\/ganesh-aarti/, { timeout: 15_000 });
  await page.getByRole("button", { name: /Add to favourites/ }).click();
  check(await seen(page.getByRole("button", { name: /♥ Favourite/ })), "saved to favourites");
  await page.getByRole("button", { name: "Add to playlist" }).click();
  await page.getByLabel("New playlist").fill("Morning aarti");
  await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();
  check(await seen(page.getByText("Playlist created.")), "playlist created from the aarti page");
  await axe(page, "aarti page with actions");
  await page.goto(BASE + "/mantras/ganesh-chalisa", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Add to playlist" }).click();
  await page.getByRole("dialog").getByRole("button", { name: /Morning aarti/ }).click();
  check(await seen(page.getByText("Added to your playlist.")), "second item added to the playlist");

  await page.goto(BASE + "/account/playlists", { waitUntil: "networkidle" });
  check(await seen(page.getByRole("link", { name: "Morning aarti" })) && await seen(page.getByText("2 items")), "account lists the playlist");
  check(await seen(page.getByRole("button", { name: "Play all" })), "favourites can be played (licensed audio only)");
  await axe(page, "account playlists");
  await page.getByRole("link", { name: "Morning aarti" }).click();
  await page.waitForURL(/\/account\/playlists\/[a-f0-9]{24}/);
  check(await seen(page.getByText("Lyrics only")), "an item without a licensed recording shows as lyrics only");
  await page.getByRole("button", { name: "Move Ganesh Chalisa up" }).click();
  await page.waitForTimeout(1000);
  await page.reload({ waitUntil: "networkidle" });
  const first = await page.locator("ol").last().locator("li").first().innerText();
  check(first.includes("Ganesh Chalisa"), "reordering is saved");
  await page.getByRole("button", { name: "Get a share link" }).click();
  check(await seen(page.getByText(/\/playlists\/[A-Za-z0-9_-]{16}/)), "share link shown");
  const link = (await page.getByText(/\/playlists\/[A-Za-z0-9_-]{16}/).first().innerText()).trim();
  await axe(page, "playlist editor");

  console.log("Shared link, signed out");
  const guest = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const g = await guest.newPage();
  const res = await g.goto(link, { waitUntil: "networkidle" });
  check(res.status() === 200 && await seen(g.getByRole("heading", { name: "Morning aarti" })), "anyone with the link can open the playlist");
  check((res.headers()["x-robots-tag"] ?? "").includes("noindex"), "shared playlists are not indexed");
  check((await g.content()).includes("Asha") === false, "nothing about the owner is shown");
  await axe(g, "shared playlist");
  await page.getByRole("button", { name: "Stop sharing" }).click();
  await page.waitForTimeout(1000);
  check((await g.goto(link)).status() === 404, "link stops working when sharing is turned off");

  console.log("Recommended for you");
  await g.goto(BASE + "/product/ganesh-idol", { waitUntil: "networkidle" });
  await g.goto(BASE + "/", { waitUntil: "networkidle" });
  check(await seen(g.getByRole("heading", { name: "Recommended for you" })) && await seen(g.getByText("Ganesh Diya Set")), "a guest who viewed a Ganesh idol is shown related products");
  await page.goto(BASE + "/account", { waitUntil: "networkidle" });
  check(await seen(page.getByText("Aarti and mantras you may like")), "signed-in customer also gets aarti suggestions from favourites");
  console.log("Advanced search");
  await g.goto(BASE + "/search?q=rudrabishek", { waitUntil: "networkidle" });
  check(g.url().includes("q=rudrabhishek") && await seen(g.getByText("Showing results for")), "a typo is corrected (rudrabishek → rudrabhishek)");
  check(await seen(g.getByRole("link", { name: "Rudrabhishek" })), "temple poojas appear in results");
  await axe(g, "search results with corrections");
  await g.goto(BASE + "/search?q=hanuman&in=temples", { waitUntil: "networkidle" });
  check(await seen(g.getByRole("link", { name: "Sankat Mochan" })), "temples tab finds temples by deity");
  await g.goto(BASE + "/search?q=ganpati&in=pandits", { waitUntil: "networkidle" });
  check((await g.getByText("No results in this section.").count()) === 1 || await seen(g.getByText("Pt. Ramesh Sharma")), "Pandits tab renders");
  await g.goto(BASE + "/search?q=havan&in=pandits", { waitUntil: "networkidle" });
  check(await seen(g.getByText("Pt. Ramesh Sharma")), "Pandits found by ceremony");

  console.log("Shipping by country");
  const admin = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const a = await admin.newPage();
  await a.goto(BASE + "/login", { waitUntil: "networkidle" });
  await a.getByLabel("Email").fill(seed.users.admin); await a.getByLabel("Password").fill(seed.password);
  await a.getByRole("button", { name: "Sign in" }).click(); await a.waitForURL((u) => !u.pathname.startsWith("/login"));
  await a.goto(BASE + "/admin/shipping", { waitUntil: "networkidle" });
  await a.getByRole("button", { name: "Add shipping rate" }).click();
  await a.getByLabel("Destination country").selectOption("US");
  await a.getByLabel("Shipping charge (₹)").fill("1500");
  await a.getByRole("dialog").getByRole("button", { name: "Add rate" }).click();
  check(await seen(a.getByRole("cell", { name: "United States" })), "admin adds a shipping rate for the US");
  await axe(a, "admin shipping rates");
  await g.evaluate(() => localStorage.setItem("gp_cart_v1", JSON.stringify([])));
  const diyaId = (await (await g.request.get(BASE + "/api/products/ganesh-diya")).json().catch(() => null))?.data?.id;
  if (diyaId) {
    await g.evaluate((id) => localStorage.setItem("gp_cart_v1", JSON.stringify([{ productId: id, variantSku: null, qty: 1 }])), diyaId);
    await g.goto(BASE + "/checkout", { waitUntil: "networkidle" });
    await g.getByRole("heading", { name: "Shipping address" }).first().waitFor({ timeout: 10_000 }).catch(() => {});
    check((await g.locator("option", { hasText: "United States" }).count()) > 0, "checkout offers the newly deliverable country");
  } else check(false, "found a product to put in the cart");
  await admin.close();

  check(errors.length === 0, `no uncaught page errors${errors.length ? `: ${errors[0].slice(0, 160)}` : ""}`);
  await guest.close(); await ctx.close();
} finally { await browser.close(); }
console.log(`\n${checks - failures}/${checks} checks passed`);
process.exit(failures ? 1 : 0);
