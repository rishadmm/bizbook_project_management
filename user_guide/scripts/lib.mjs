// Shared helpers for the user-guide screenshot capture.
import { chromium } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const BASE = process.env.GUIDE_BASE || "http://localhost:3151";
export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const SHOTS = path.join(HERE, "..", "screenshots");
export const MANIFEST = path.join(SHOTS, "manifest.json");

export const LOGINS = {
  admin: { path: "/login", email: "admin@alnoor.demo", pw: "Admin@12345" },
  procurement: { path: "/login", email: "rashid.al.mazrouei@alnoor.demo", pw: "Password@123" },
  finance: { path: "/login", email: "imran.qureshi@alnoor.demo", pw: "Password@123" },
  mgmt: { path: "/login", email: "hamdan.al.zaabi@alnoor.demo", pw: "Password@123" },
  supplier: { path: "/p/gulf-trench", email: "bilal.siddiqui@gulftrenchcabl-demo.ae", pw: "Portal@123", portal: true },
  supplierOm: { path: "/p/al-hajar", email: "said.busaidi@alhajar-demo.om", pw: "Portal@123", portal: true },
  client: { path: "/c/rta", email: "khalid.mansoori@rta-demo.ae", pw: "Portal@123", portal: true },
};

export async function newSession(browser, who) {
  const ctx = await browser.newContext({ baseURL: BASE, viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  page.setDefaultTimeout(60000);
  page.setDefaultNavigationTimeout(120000);
  page.on("dialog", (d) => d.accept());
  const l = LOGINS[who];
  await page.goto(l.path);
  await page.locator("[name=email]").fill(l.email);
  await page.locator("[name=password]").fill(l.pw);
  await page.getByRole("button", { name: /sign in/i }).first().click();
  await page.waitForURL((u) => !/\/login\/?$/.test(u.pathname) && !u.pathname.endsWith("/login"), { timeout: 120000 }).catch(() => {});
  await page.waitForLoadState("networkidle").catch(() => {});
  return { ctx, page };
}

export async function go(page, url, wait = 800) {
  await page.goto(url);
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.addStyleTag({ content: "nextjs-portal,[data-nextjs-toast],#__next-build-watcher{display:none!important}" }).catch(() => {});
  await page.waitForTimeout(wait);
}
export async function settle(page, ms = 600) { await page.waitForLoadState("networkidle").catch(() => {}); await page.waitForTimeout(ms); }

export function loadManifest() {
  try { return JSON.parse(fs.readFileSync(MANIFEST, "utf8")); } catch { return {}; }
}
export function saveManifest(m) { fs.mkdirSync(SHOTS, { recursive: true }); fs.writeFileSync(MANIFEST, JSON.stringify(m, null, 1)); }

/**
 * Capture a 1440x900 viewport screenshot + callout boxes.
 * callouts: array of { n, find: (page)=>Locator, dx?, dy?, anchor?: 'tl'|'center'|'tr' }
 */
export async function shot(page, name, callouts = [], opts = {}) {
  const m = loadManifest();
  if (opts.scrollTo) { const el = opts.scrollTo(page).first(); await el.evaluate((e) => e.scrollIntoView({ block: "start" })).catch(() => {}); await page.evaluate((d) => window.scrollBy(0, -(d ?? 130)), opts.offset).catch(() => {}); await page.waitForTimeout(400); }
  if (opts.before) await opts.before(page);
  await page.waitForTimeout(opts.wait ?? 500);
  const file = name + ".jpg";
  await page.screenshot({ path: path.join(SHOTS, file), type: "jpeg", quality: 88, animations: "disabled" });
  const boxes = [];
  for (const c of callouts) {
    try {
      const loc = c.find(page).first();
      await loc.waitFor({ state: "visible", timeout: 4000 });
      const b = await loc.boundingBox();
      if (!b) throw new Error("no box");
      boxes.push({ n: c.n, x: b.x, y: b.y, w: b.width, h: b.height, anchor: c.anchor || "tl" });
    } catch (e) { console.log(`  !! callout ${c.n} not found in ${name}`); }
  }
  m[name] = { file, w: 1440, h: 900, callouts: boxes };
  saveManifest(m);
  console.log("shot", name, boxes.length + "/" + callouts.length);
}

export async function launch() { return chromium.launch(); }
