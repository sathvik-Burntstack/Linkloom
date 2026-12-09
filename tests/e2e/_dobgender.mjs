import { chromium } from "playwright";
import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { installMock, fixtures } from "./mock-api.mjs";

const DIST = "C:/Users/SATHVIK/AppData/Local/Temp/claude/s/674121811263/scratchpad/dist-pt";
const SHOTS = "C:/Users/SATHVIK/AppData/Local/Temp/claude/s/674121811263/scratchpad/";
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2" };
const browser = await chromium.launch({ executablePath: "C:/Users/SATHVIK/AppData/Local/ms-playwright/chromium-1243/chrome-win64/chrome.exe" });

async function ctxFor(vp, extra) {
  const ctx = await browser.newContext({ viewport: vp });
  const log = [];
  await installMock(ctx, "creator", log, extra || {});
  await ctx.route("http://ll.test/**", async route => {
    let p = new URL(route.request().url()).pathname;
    if (p === "/" || !extname(p)) p = "/app.html";
    try {
      const body = await readFile(join(DIST, p));
      route.fulfill({ status: 200, contentType: MIME[extname(p)] || "application/octet-stream", body });
    } catch {
      route.fulfill({ status: 404, body: "" });
    }
  });
  return { ctx, log };
}

const errs = [];
// 1. Profile without DOB/gender: Add date of birth, then Save with both missing
{
  const { ctx, log } = await ctxFor({ width: 1440, height: 900 });
  const page = await ctx.newPage();
  page.on("pageerror", e => errs.push(String(e)));
  await page.goto("http://ll.test/app.html#profile");
  await page.waitForTimeout(2500);
  await page.evaluate(() => window.LLD.store.set(s => {
    const m = s.me;
    m.photo = "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='400' height='400'><rect width='400' height='400' fill='red'/></svg>";
    m.languages = ["English"];
    m.platforms.instagram = { handle: "@testcreator", url: "instagram.com/testcreator", followers: 52000, avgViews: 0, er: 0, updated: "2026-12-01", source: "Self-reported" };
    m.startPrice = { id: "p1", format: "Reel", platform: "instagram", price: 800000, deliveryDays: 5 };
    m.upi = "test@okhdfcbank";
    m.mobile = "9876543210";
  }, "test"));
  await page.waitForTimeout(400);
  const add = page.getByText("Add date of birth");
  console.log("add dob button:", await add.count());
  await page.screenshot({ path: SHOTS + "dg-profile.png" });
  await add.first().click();
  await page.waitForTimeout(800);
  console.log("dob err on open:", await page.locator('[data-pf="dob"] .err').textContent());
  await page.screenshot({ path: SHOTS + "dg-edit-open.png" });
  // save with nothing chosen
  await page.locator("[data-save]").first().click().catch(e => console.log("save click", e.message));
  await page.waitForTimeout(600);
  console.log("gender err:", await page.locator('[data-pf="gender"] .err').textContent());
  console.log("focused:", await page.evaluate(() => document.activeElement && (document.activeElement.id || document.activeElement.name)));
  const g = page.locator('[data-pf="gender"]');
  await g.scrollIntoViewIfNeeded();
  await page.screenshot({ path: SHOTS + "dg-edit-errs.png" });
  // fill a minor date
  await page.locator("#pe-dob").fill("2012-05-05");
  await page.locator("[data-save]").first().click();
  await page.waitForTimeout(400);
  console.log("minor err:", await page.locator('[data-pf="dob"] .err').textContent());
  await page.locator("#pe-dob").fill("1999-05-05");
  await page.locator('input[name="pe-gender"][value="Woman"]').check({ force: true });
  console.log("gender err after pick:", JSON.stringify(await page.locator('[data-pf="gender"] .err').textContent()));
  await page.locator("[data-save]").first().click();
  await page.waitForTimeout(1500);
  console.log("errors left:", JSON.stringify(await page.$$eval(".is-err", els => els.map(e => (e.dataset.pf || "") + ": " + ((e.querySelector(".err") || {}).textContent || "")))));
  const me = await page.evaluate(() => ({ dob: window.LLD.store.s.me.dob, gender: window.LLD.store.s.me.gender }));
  console.log("saved me:", JSON.stringify(me));
  console.log("dob row:", await page.locator("dd", { hasText: "1999" }).first().textContent().catch(() => "none"));
  console.log("writes:", log.filter(l => l.includes("creators/me/ ")).join(" | ").slice(0, 300));
  await ctx.close();
}
// 2. Phone layout of the edit sheet
{
  const { ctx } = await ctxFor({ width: 390, height: 844 });
  const page = await ctx.newPage();
  page.on("pageerror", e => errs.push(String(e)));
  await page.goto("http://ll.test/app.html#profile");
  await page.waitForTimeout(2500);
  await page.getByText("Add date of birth").first().click();
  await page.waitForTimeout(800);
  await page.screenshot({ path: SHOTS + "dg-phone.png" });
  await ctx.close();
}
// 3. Setup step 1: gender required
for (const vp of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  const u = { ...fixtures("creator")["GET /v1/auth/me/"], needsOnboarding: true };
  const { ctx } = await ctxFor(vp, { "GET /v1/auth/me/": u });
  const page = await ctx.newPage();
  page.on("pageerror", e => errs.push(String(e)));
  await page.goto("http://ll.test/app.html#setup");
  await page.waitForTimeout(2500);
  console.log("at:", await page.evaluate(() => location.hash));
  await page.locator("#setup-name").fill("Test Creator");
  if (await page.locator("#setup-mobile").count()) await page.locator("#setup-mobile").fill("9876543210");
  await page.locator("#setup-dob").fill("1999-05-05").catch(e => console.log("dob fill", e.message.slice(0, 120)));
  await page.locator("[data-next]").click();
  await page.waitForTimeout(800);
  console.log(vp.width, "setup errs:", JSON.stringify(await page.$$eval(".is-err", els => els.map(e => (e.dataset.field || "") + ": " + ((e.querySelector(".err") || {}).textContent || "")))));
  console.log("focused:", await page.evaluate(() => document.activeElement && (document.activeElement.id || document.activeElement.name + "=" + document.activeElement.value)));
  await page.screenshot({ path: SHOTS + `dg-setup-${vp.width}.png` });
  await page.locator('input[name="gender"][value="Prefer not to say"]').check({ force: true });
  await page.locator("[data-next]").click();
  await page.waitForTimeout(800);
  console.log(vp.width, "after pick, step heading:", (await page.locator("h1, h2").first().textContent()).trim());
  await ctx.close();
}
console.log("page errors:", errs);
await browser.close();
