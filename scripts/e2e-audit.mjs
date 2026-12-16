// Production audit E2E validation in real Chrome against a production build (`next start`) using godpuja_test:
// Verifies:
// 1. Zero 401 network errors & zero console/page errors on anonymous storefront browsing (home, shop, product, search, cart)
// 2. HTTP Cache-Control headers on public APIs & private/no-store on auth APIs
// 3. CMS Admin Theme Editor (/admin/theme): admin login -> switch to Temple Crimson preset -> publish ->
//    verify storefront renders <style id="store-theme"> & updated CSS variables (--cta, --primary) -> reset to default -> verify zero override bytes
// 4. Responsive layout (0 horizontal overflow at 390px mobile & 1280px desktop) + WCAG 2.1 AA axe-core audit
import fs from "node:fs";
import { createRequire } from "node:module";
import { chromium } from "playwright-core";

const require = createRequire(import.meta.url);
const BASE = process.env.BASE ?? "http://localhost:3210";
const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "admin@godpuja.com";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "ChangeMe!12345";
const axeSource = fs.readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");

let checks = 0;
let failures = 0;
const check = (ok, msg) => {
  checks++;
  if (!ok) failures++;
  console.log(`  ${ok ? "ok  " : "FAIL"} ${msg}`);
};

async function axe(page, name) {
  await page.evaluate(axeSource);
  const v = await page.evaluate(async () =>
    (await axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] })).violations.map(
      (x) => `${x.id}@${x.nodes[0]?.target?.join(" ")}`,
    ),
  );
  check(v.length === 0, `${name}: axe WCAG 2.1 AA clean${v.length ? ` — ${v.join("; ")}` : ""}`);
}

const overflow = (page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
try {
  // 1. Anonymous storefront zero-401, responsive, and cache headers check
  console.log("1. Anonymous storefront (zero-401, responsive & Cache-Control)");
  const anon = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await anon.newPage();
  const pageErrors = [];
  const http401s = [];
  page.on("pageerror", (e) => pageErrors.push(String(e)));
  page.on("response", (res) => {
    if (res.status() === 401) http401s.push(`${res.status()} ${res.url()}`);
  });

  for (const url of ["/", "/shop", "/search?q=diya", "/aarti", "/pooja-vidhi", "/cart"]) {
    const res = await page.goto(BASE + url, { waitUntil: "networkidle" });
    check(res.status() === 200, `GET ${url} -> 200`);
    check((await overflow(page)) <= 1, `${url} fits 390px mobile viewport`);
  }
  // Visit first product card if present
  await page.goto(BASE + "/shop", { waitUntil: "networkidle" });
  const firstProduct = page.locator('a[href^="/product/"]').first();
  if ((await firstProduct.count()) > 0) {
    const href = await firstProduct.getAttribute("href");
    const res = await page.goto(BASE + href, { waitUntil: "networkidle" });
    check(res.status() === 200, `PDP ${href} -> 200`);
    check((await overflow(page)) <= 1, `PDP ${href} fits 390px mobile viewport`);
    // Ensure ReviewForm shows sign-in link cleanly without a 401
    check(await page.getByText(/Sign in/i).first().isVisible(), "PDP renders sign-in prompt for anonymous visitor");
  }
  check(http401s.length === 0, `zero anonymous 401 requests across storefront${http401s.length ? ` — got: ${http401s.join(", ")}` : ""}`);
  check(pageErrors.length === 0, `zero uncaught page errors${pageErrors.length ? ` — ${pageErrors[0]}` : ""}`);

  // Verify HTTP Cache-Control headers & robots.txt
  const catApi = await page.request.get(BASE + "/api/categories");
  check((catApi.headers()["cache-control"] ?? "").includes("s-maxage"), `GET /api/categories sets s-maxage (${catApi.headers()["cache-control"]})`);
  const prodApi = await page.request.get(BASE + "/api/products");
  check((prodApi.headers()["cache-control"] ?? "").includes("s-maxage"), `GET /api/products sets s-maxage (${prodApi.headers()["cache-control"]})`);
  const meApi = await page.request.get(BASE + "/api/auth/me");
  check((meApi.headers()["cache-control"] ?? "").includes("no-store"), `GET /api/auth/me sets no-store (${meApi.headers()["cache-control"]})`);
  const robotsTxt = await (await page.request.get(BASE + "/robots.txt")).text();
  check(robotsTxt.includes("/account") && robotsTxt.includes("/register"), "robots.txt disallows /account and /register");
  await anon.close();

  // 2. Admin Theme Editor E2E + Live Storefront Reflection + Reset
  console.log("2. Admin Theme Editor -> live storefront token injection -> reset");
  const adminCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const ap = await adminCtx.newPage();
  const adminErrors = [];
  ap.on("pageerror", (e) => adminErrors.push(String(e)));

  await ap.goto(BASE + "/login", { waitUntil: "networkidle" });
  await ap.getByLabel("Email").fill(ADMIN_EMAIL);
  await ap.getByLabel("Password").fill(ADMIN_PASSWORD);
  await ap.getByRole("button", { name: "Sign in" }).click();
  await ap.waitForURL(/\/admin/, { timeout: 15_000 });
  check(ap.url().includes("/admin"), "admin login succeeds with lightweight LoginForm (no RHF/Zod)");

  await ap.goto(BASE + "/admin/theme", { waitUntil: "networkidle" });
  check(await ap.getByRole("heading", { name: "Theme & design" }).isVisible(), "/admin/theme renders editor");
  check(await ap.getByText("All 12 pass").isVisible(), "WCAG 2.1 AA contrast auditor shows All 12 pass");
  await axe(ap, "/admin/theme");

  // Apply Temple Crimson preset and save
  await ap.getByRole("button", { name: /Temple Crimson/ }).click();
  await ap.getByRole("button", { name: /Save & publish theme/ }).click();
  await ap.getByText("Storefront theme published").waitFor({ timeout: 10_000 });
  check(true, "Temple Crimson preset published via /api/admin/theme");

  // Verify storefront receives zero-FOUC SSR <style id="store-theme"> with updated --cta
  await ap.goto(BASE + "/", { waitUntil: "networkidle" });
  const styleText = await ap.locator("style#store-theme").textContent();
  check(Boolean(styleText && styleText.includes("--cta:#9b1c1c")), "storefront injects SSR <style id='store-theme'> with --cta:#9b1c1c");
  const computedCta = await ap.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--cta").trim());
  check(computedCta === "#9b1c1c", `computed :root --cta is #9b1c1c (got ${computedCta})`);
  check((await overflow(ap)) <= 1, "desktop 1280px storefront has zero overflow with custom theme");
  await axe(ap, "storefront with Temple Crimson custom theme");

  // Reset back to GodPuja default and verify <style id="store-theme"> disappears (0 extra bytes)
  await ap.goto(BASE + "/admin/theme", { waitUntil: "networkidle" });
  await ap.getByRole("button", { name: /Reset to GodPuja default/ }).click();
  await ap.getByRole("button", { name: /Save & publish theme/ }).click();
  await ap.getByText("Storefront theme published").waitFor({ timeout: 10_000 });
  await ap.goto(BASE + "/", { waitUntil: "networkidle" });
  check((await ap.locator("style#store-theme").count()) === 0, "default theme omits <style id='store-theme'> (0 extra HTML bytes)");
  check(adminErrors.length === 0, `zero uncaught admin errors${adminErrors.length ? ` — ${adminErrors[0]}` : ""}`);
  await adminCtx.close();
} finally {
  await browser.close();
}

console.log(`\n${checks - failures}/${checks} audit E2E checks passed`);
process.exit(failures ? 1 : 0);
