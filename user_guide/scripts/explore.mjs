import { launch, newSession, go, BASE } from "./lib.mjs";
const [who, ...urls] = process.argv.slice(2);
const b = await launch();
const { page } = await newSession(b, who);
console.log("after login", page.url());
for (const u of urls) {
  await go(page, u, 500);
  const info = await page.evaluate(() => {
    const t = (e) => (e.innerText || e.getAttribute("aria-label") || "").trim().replace(/\s+/g, " ").slice(0, 50);
    return {
      h: [...document.querySelectorAll("h1,h2")].slice(0, 6).map(t),
      links: [...document.querySelectorAll("main a")].map(t).filter(Boolean).slice(0, 30),
      btn: [...document.querySelectorAll("main button")].map(t).filter(Boolean).slice(0, 40),
      inputs: [...document.querySelectorAll("input,select,textarea")].map((e) => e.name || e.placeholder).filter(Boolean).slice(0, 40),
    };
  });
  console.log("\n=== " + u + " (" + page.url() + ")\n" + JSON.stringify(info));
}
await b.close();
