import { launch, newSession, go } from "./lib.mjs";
const [who, ...urls] = process.argv.slice(2);
const b = await launch();
const { page } = await newSession(b, who);
let i = 0;
for (const u of urls) {
  await go(page, u, 1500);
  const full = process.env.FULL === "1";
  await page.screenshot({ path: `/private/tmp/claude-503/guide/explore/${who}-${++i}.jpg`, type: "jpeg", quality: 60, fullPage: full });
  console.log(i, u, page.url());
}
await b.close();
