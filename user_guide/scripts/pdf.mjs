import { launch, newSession } from "./lib.mjs";
import fs from "node:fs";
const b = await launch(); const { page } = await newSession(b, "admin");
const r = await page.request.get("/invoices/15/pdf"); fs.writeFileSync(new URL("../screenshots/invoice-15.pdf", import.meta.url), await r.body());
await b.close();
