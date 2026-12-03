import { launch, newSession, go } from "./lib.mjs";
const b = await launch(); const { page } = await newSession(b, "admin"); await go(page, "/");
console.log(await page.evaluate(() => [...document.querySelectorAll("button")].slice(0,6).map(e=>e.outerHTML.slice(0,300))));
await b.close();
