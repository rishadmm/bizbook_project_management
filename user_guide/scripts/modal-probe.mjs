import { launch, newSession, go } from "./lib.mjs";
const b = await launch();
const { page } = await newSession(b, "admin");
const probes = [
  ["/clients", "New client"], ["/projects/3?tab=stages", "Add stage"], ["/projects/3?tab=subcontracts", "Assign directly"],
  ["/tenders/8", "Mark Won"], ["/tenders/8", "Mark Lost"], ["/projects/3?tab=progress", "Add report"], ["/projects/3?tab=invoices", "New certificate"], ["/admin/users", "New user"],
  ["/projects/3?tab=map","Edit map"],["/projects/12?tab=subcontracts","Assign directly"],
];
for (const [u, name] of probes) {
  await go(page, u, 600);
  const el = page.getByRole("button", { name }).or(page.getByRole("link", { name })).first();
  if (!(await el.count())) { console.log("NO", u, name); continue; }
  await el.click(); await page.waitForTimeout(1200);
  const info = await page.evaluate(() => {
    const m = document.querySelector("div.fixed.inset-0") || document;
    return [...m.querySelectorAll("input,select,textarea,button")].map((e) => (e.tagName[0] + ":" + (e.name || e.innerText || e.placeholder || "")).replace(/\s+/g, " ").slice(0, 40)).filter((x) => !/\$ACTION/.test(x));
  });
  console.log("\n###", u, name, page.url(), !!(await page.locator("div.fixed.inset-0").count())); console.log(info.join(" | "));
}
await b.close();
