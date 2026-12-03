/**
 * AI MCP e2e (AI_MCP_SPEC.md section 7): the admin page (generate / list / revoke) and the MCP endpoint over HTTP.
 * Needs a running server + seeded DB; the DB is read through OPS_DB_PATH (same file as the server):
 *   E2E_BASE_URL=http://localhost:3100 npm run test:e2e -- ai-mcp
 */
import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import Database from "better-sqlite3";
import path from "node:path";

const BASE = process.env.E2E_BASE_URL || "http://localhost:3100";
const q = <T,>(sql: string, ...p: unknown[]) => { const d = new Database(process.env.OPS_DB_PATH ?? path.join(process.cwd(), "data", "ops.db"), { readonly: true }); try { return d.prepare(sql).all(...p) as T[]; } finally { d.close(); } };

const keys: Record<string, string> = {};
let n = 0;
const rpc = async (request: APIRequestContext, key: string, method: string, params?: unknown, id: number | undefined = ++n) =>
  request.post(`${BASE}/api/mcp`, { headers: { Authorization: `Bearer ${key}`, Accept: "application/json, text/event-stream" }, data: { jsonrpc: "2.0", ...(id === undefined ? {} : { id }), method, ...(params ? { params } : {}) } });
async function call(request: APIRequestContext, key: string, name: string, args: Record<string, unknown> = {}) {
  const r = await rpc(request, key, "tools/call", { name, arguments: args });
  expect(r.status()).toBe(200);
  return (await r.json()).result as { isError: boolean; content: { text: string }[]; structuredContent?: Record<string, unknown> };
}

async function login(page: Page) {
  await page.goto("/login");
  await page.locator("[name=email]").fill("admin@alnoor.demo");
  await page.locator("[name=password]").fill("Admin@12345");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
}
/** Generates a key through the page; returns { raw, prompt }. */
async function generate(page: Page, name: string, mode: "full" | "read", userId?: number) {
  await page.goto("/admin/ai-mcp");
  await page.waitForLoadState("networkidle");
  await page.getByTestId("generate-key").click();
  await page.getByTestId("key-name").fill(name);
  await page.getByTestId("key-mode").selectOption(mode);
  if (userId) await page.locator("select[name=user_id]").selectOption(String(userId));
  await page.getByTestId("key-submit").click();
  await expect(page.getByTestId("key-result")).toBeVisible();
  const prompt = await page.getByTestId("key-text").innerText();
  await page.getByTestId("tab-raw").click();
  const raw = (await page.getByTestId("key-text").innerText()).trim();
  await page.getByTestId("key-done").click();
  return { raw, prompt };
}

test.describe.serial("AI MCP", () => {
  let page: Page;
  test.beforeAll(async ({ browser }) => { page = await (await browser.newContext()).newPage(); await login(page); });
  test.afterAll(async () => { await page.context().close(); });

  test("admin generates a key and sees the prompt with the connector URL and the key", async () => {
    const { raw, prompt } = await generate(page, "e2e full", "full");
    expect(raw).toMatch(/^bbp_[0-9a-f]{40}$/);
    expect(prompt).toContain(`${BASE}/api/mcp/${raw}`);
    expect(prompt).toContain("golden order");
    keys.full = raw;
    // only the hash is stored
    const row = q<{ key_hash: string; key_prefix: string }>("select key_hash, key_prefix from api_keys where name = 'e2e full'")[0];
    expect(row.key_prefix).toBe(raw.slice(0, 12));
    expect(row.key_hash).not.toContain(raw);
    // the list shows it, no raw key in the page
    await expect(page.getByTestId("key-row").filter({ hasText: "e2e full" })).toBeVisible();
    expect(await page.content()).not.toContain(raw);
    keys.read = (await generate(page, "e2e read", "read")).raw;
    keys.est = (await generate(page, "e2e estimator", "full", 3)).raw;
    keys.gone = (await generate(page, "e2e to revoke", "full")).raw;
  });

  test("initialize, notifications, ping and tools/list (full vs read vs non-admin)", async ({ request }) => {
    const init = await rpc(request, keys.full, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "e2e", version: "1" } });
    expect(init.status()).toBe(200);
    expect(init.headers()["mcp-session-id"]).toBeTruthy();
    const ij = (await init.json()).result;
    expect(ij.protocolVersion).toBe("2025-06-18");
    expect(ij.capabilities.tools).toBeTruthy();
    expect((await rpc(request, keys.full, "notifications/initialized", undefined, undefined)).status()).toBe(202);
    expect((await (await rpc(request, keys.full, "ping")).json()).result).toEqual({});
    const names = async (k: string) => ((await (await rpc(request, k, "tools/list")).json()).result.tools as { name: string }[]).map((t) => t.name);
    const full = await names(keys.full), read = await names(keys.read), est = await names(keys.est);
    expect(full).toEqual(expect.arrayContaining(["whoami", "create_client", "run_action", "run_report_sql", "decide_approval"]));
    expect(read).toContain("list_records");
    expect(read).not.toContain("create_client");
    expect(read).not.toContain("run_action");
    expect(read.length).toBeLessThan(full.length);
    expect(est).toContain("create_client");
    expect(est).not.toContain("run_report_sql");
    expect((await rpc(request, keys.full, "nope/nothing")).status()).toBe(200);
  });

  test("whoami, list_records and a curated write (create_client) acting as the key's user", async ({ request }) => {
    const who = await call(request, keys.full, "whoami");
    expect(who.isError).toBe(false);
    expect((who.structuredContent as { user: { email: string } }).user.email).toBe("admin@alnoor.demo");
    const est = await call(request, keys.est, "whoami");
    expect((est.structuredContent as { user: { role_code: string } }).user.role_code).toBe("estimator");
    const list = await call(request, keys.full, "list_records", { type: "tenders", limit: 5 });
    expect(list.isError).toBe(false);
    expect((list.structuredContent as { count: number }).count).toBeGreaterThan(0);
    const name = `E2E MCP Client ${Date.now()}`;
    const made = await call(request, keys.full, "create_client", { name, type: "other" });
    expect(made.isError).toBe(false);
    const id = (made.structuredContent as { id: number }).id;
    expect(q<{ name: string }>("select name from clients where id = ?", id)[0].name).toBe(name);
    // a read key cannot write
    const denied = await call(request, keys.read, "create_client", { name: "nope" });
    expect(denied.isError).toBe(true);
    // the call is audited
    expect(q<{ c: number }>("select count(*) c from api_key_calls where tool = 'create_client' and ok = 1")[0].c).toBeGreaterThan(0);
  });

  test("run_action needs confirm for destructive actions; run_report_sql is guarded", async ({ request }) => {
    const r = await call(request, keys.full, "run_action", { action: "tenders.deleteTender", fields: { id: 999999 } });
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toMatch(/confirm/i);
    const bad = await call(request, keys.full, "run_action", { action: "nothing.here" });
    expect(bad.isError).toBe(true);
    for (const sql of ["SELECT * FROM users", "PRAGMA table_info(tenders)", "SELECT 1; DROP TABLE tenders", "SELECT * FROM api_keys"]) expect((await call(request, keys.full, "run_report_sql", { sql })).isError, sql).toBe(true);
    const ok = await call(request, keys.full, "run_report_sql", { sql: "SELECT status, count(*) AS n FROM tenders GROUP BY status" });
    expect(ok.isError).toBe(false);
    expect((ok.structuredContent as { rows: unknown[] }).rows.length).toBeGreaterThan(0);
    expect((await call(request, keys.full, "run_report_sql", { sql: "SELECT name FROM people LIMIT 3" })).isError).toBe(false);
    expect((await call(request, keys.est, "run_report_sql", { sql: "select 1" })).isError).toBe(true);
  });

  test("revoke on the page ends the key (401); unknown keys and missing auth are 401 too", async ({ request }) => {
    expect((await rpc(request, keys.gone, "ping")).status()).toBe(200);
    await page.goto("/admin/ai-mcp");
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(500);
    const row = page.getByTestId("key-row").filter({ hasText: "e2e to revoke" });
    await row.getByRole("button", { name: "Revoke" }).click();
    await page.getByTestId("confirm-revoke").click();
    await expect(row.getByText("revoked")).toBeVisible();
    const r = await rpc(request, keys.gone, "ping");
    expect(r.status()).toBe(401);
    expect((await r.json()).error).toBeTruthy();
    expect((await rpc(request, "bbp_" + "0".repeat(40), "ping")).status()).toBe(401);
    expect((await request.post(`${BASE}/api/mcp`, { data: {} })).status()).toBe(401);
    expect((await request.get(`${BASE}/api/mcp/${keys.full}`)).status()).toBe(405);
    // key in the path works too
    expect((await request.post(`${BASE}/api/mcp/${keys.full}`, { data: { jsonrpc: "2.0", id: 1, method: "ping" } })).status()).toBe(200);
  });

  test("the activity section lists calls and expands their arguments", async () => {
    await page.goto("/admin/ai-mcp");
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(500);
    const row = page.getByTestId("activity-row").filter({ hasText: "create_client" }).filter({ hasText: "e2e full" }).first();
    await row.locator("button").click();
    await expect(row.getByTestId("activity-detail")).toContainText("E2E MCP Client");
  });
});
