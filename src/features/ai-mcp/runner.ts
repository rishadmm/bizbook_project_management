// Runs a server action as the key's user. The caller is already inside apiActor.run(...) (see server.ts), so getSession() answers with the key's user.
// Many actions end in redirect(): the NEXT_REDIRECT is caught here and reported as success (with the id parsed from the target URL).
import { getDb } from "@/lib/db";
import { ToolError, type ToolCtx, type WriteResult } from "./types";
import { CATALOG_BY_NAME, type CatalogEntry, type CatalogField } from "./catalog";
import { ACTION_IMPL } from "./action-impl";

const digestOf = (e: unknown): string => { const d = (e as { digest?: unknown } | null)?.digest; return typeof d === "string" ? d : ""; };

/** Table + code column behind the first path segment of a record URL, used to report the human code of what an action created. */
const CODE_LOOKUP: Record<string, { table: string; col: string }> = {
  tenders: { table: "tenders", col: "code" }, projects: { table: "projects", col: "code" }, subcontractors: { table: "subcontractors", col: "code" },
  invoices: { table: "sub_invoices", col: "invoice_no" }, procurement: { table: "rfx_tenders", col: "code" }, clients: { table: "clients", col: "name" },
};
export function codeOf(segment: string, id: number): string | undefined {
  const l = CODE_LOOKUP[segment]; if (!l) return undefined;
  try { return ((getDb().prepare(`SELECT ${l.col} AS c FROM ${l.table} WHERE id = ?`).get(id) as { c: string | null } | undefined)?.c) ?? undefined; } catch { return undefined; }
}

/** "/tenders/123?tab=x" -> { id: 123, segment: "tenders" }; "/procurement/7/edit" -> 7. */
export function parseRedirect(url: string): { id?: number; segment?: string; path: string } {
  const path = url.split("?")[0].split("#")[0];
  const parts = path.split("/").filter(Boolean);
  const idx = parts.findIndex((p, i) => i > 0 && /^\d+$/.test(p));
  return { path: url, segment: parts[0], id: idx > 0 ? Number(parts[idx]) : undefined };
}

export interface ActionOutcome { ok: true; message?: string; redirect?: string; id?: number; code?: string; url?: string; data?: unknown }

/** Converts whatever an action returned (void, ActionResult, AdminState, CredResult, rows, ...) into success or a ToolError. */
export function interpretResult(r: unknown): { message?: string; data?: unknown } {
  if (r === undefined || r === null) return {};
  if (typeof r !== "object" || Array.isArray(r)) return { data: r };
  const o = r as Record<string, unknown>;
  if (typeof o.error === "string" && o.error) throw new ToolError(o.error);
  if (o.ok === false) throw new ToolError("The action reported a failure without a message.");
  const { ok, error: _e, message, ...rest } = o; void _e;
  const msg = typeof message === "string" ? message : typeof ok === "string" ? ok : undefined;
  return { message: msg, data: Object.keys(rest).length ? rest : undefined };
}

/** Calls fn, catching Next control flow: redirect -> success outcome, notFound / forbidden -> ToolError, everything else -> ToolError(message). */
export async function runAsAction(fn: () => Promise<unknown>, ctx: Pick<ToolCtx, "abs">): Promise<ActionOutcome> {
  let result: unknown;
  try { result = await fn(); }
  catch (e) {
    const d = digestOf(e);
    if (d.startsWith("NEXT_REDIRECT")) {
      const target = d.split(";")[2] ?? "/";
      if (target.startsWith("/login")) throw new ToolError("The key's user is not signed in or may not use the app (disabled, locked or password change pending).");
      const p = parseRedirect(target);
      return { ok: true, redirect: target, id: p.id, code: p.id && p.segment ? codeOf(p.segment, p.id) : undefined, url: ctx.abs(target) };
    }
    if (d.startsWith("NEXT_HTTP_ERROR_FALLBACK") || d.includes("NEXT_NOT_FOUND")) throw new ToolError("Record not found (or it belongs to a country this key's user cannot access).");
    if (e instanceof ToolError) throw e;
    throw new ToolError(e instanceof Error ? e.message : "The action failed.");
  }
  const { message, data } = interpretResult(result);
  return { ok: true, message, data };
}

const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2})?)?/.test(s);

function coerce(f: CatalogField, v: unknown): string[] {
  if (v === null || v === undefined || v === "") return [];
  switch (f.type) {
    case "string[]": return (Array.isArray(v) ? v : [v]).map((x) => String(x));
    case "boolean": return v === true || v === "true" || v === "on" || v === "1" || v === 1 ? ["on"] : [];
    case "json": return [typeof v === "string" ? v : JSON.stringify(v)];
    case "number": { const n = Number(v); if (!Number.isFinite(n)) throw new ToolError(`Field '${f.name}' must be a number.`); return [String(n)]; }
    case "date": { const s = String(v); if (!isDate(s)) throw new ToolError(`Field '${f.name}' must be a date like 2026-03-31 (or a local date-time 2026-03-31T09:00).`); return [s]; }
    default: return [typeof v === "object" ? JSON.stringify(v) : String(v)];
  }
}

const patternOf = (name: string) => new RegExp("^" + name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace("<i>", "\\d+") + "$");

/** Builds the FormData exactly as the UI form would send it. Unknown field names are rejected (they would be silently ignored by the action). */
export function buildForm(entry: CatalogEntry, input: Record<string, unknown>): FormData {
  const form = new FormData();
  const byName = new Map(entry.fields.map((f) => [f.name, f]));
  const patterns = entry.fields.filter((f) => f.name.includes("<i>")).map((f) => ({ f, re: patternOf(f.name) }));
  for (const k of Object.keys(input)) {
    if (byName.has(k)) continue;
    if (entry.name.startsWith("procurement.") && k === "rfx_id") continue;
    if (patterns.some((p) => p.re.test(k))) continue;
    if (/^approval_required_\w+$/.test(k)) continue;
    throw new ToolError(`Unknown field '${k}' for ${entry.name}. Valid fields: ${entry.fields.map((f) => f.name).join(", ") || "(none)"}. Call describe_action for details.`);
  }
  for (const f of entry.fields) {
    if (f.required && (input[f.name] === undefined || input[f.name] === null || input[f.name] === "") && !(entry.name.startsWith("procurement.") && f.name === "id" && input.rfx_id !== undefined))
      throw new ToolError(`Missing required field '${f.name}' for ${entry.name}.`);
  }
  for (const [k, v] of Object.entries(input)) {
    const f = byName.get(k) ?? ({ name: k, type: Array.isArray(v) ? "string[]" : typeof v === "boolean" ? "boolean" : "string", required: false } as CatalogField);
    const name = k === "rfx_id" ? "id" : k;
    if (f.type === "string[]") for (const x of coerce(f, v)) form.append(name, x);
    else for (const x of coerce(f, v)) form.set(name, x);
  }
  return form;
}

function positional(entry: CatalogEntry, input: Record<string, unknown>): unknown[] {
  const unknown = Object.keys(input).filter((k) => !entry.fields.some((f) => f.name === k));
  if (unknown.length) throw new ToolError(`Unknown field '${unknown[0]}' for ${entry.name}. Valid fields: ${entry.fields.map((f) => f.name).join(", ")}.`);
  return entry.fields.map((f) => {
    const v = input[f.name];
    if (v === undefined || v === null || v === "") {
      if (f.required) throw new ToolError(`Missing required field '${f.name}' for ${entry.name}.`);
      return f.type === "boolean" ? false : undefined;
    }
    if (f.type === "number") { const n = Number(v); if (!Number.isFinite(n)) throw new ToolError(`Field '${f.name}' must be a number.`); return n; }
    if (f.type === "boolean") return v === true || v === "true" || v === "on" || v === 1;
    if (f.type === "json") { if (typeof v !== "string") return v; try { return JSON.parse(v); } catch { throw new ToolError(`Field '${f.name}' must be valid JSON.`); } }
    return String(v);
  });
}

/** Invokes a catalogued action with named fields. */
export async function invokeAction(name: string, input: Record<string, unknown>, ctx: Pick<ToolCtx, "abs">): Promise<ActionOutcome> {
  const entry = CATALOG_BY_NAME.get(name);
  const fn = ACTION_IMPL[name];
  if (!entry || !fn) throw new ToolError(`Unknown action '${name}'. Call list_actions to see the catalogue.`);
  if (entry.call === "args") { const args = positional(entry, input); return runAsAction(() => fn(...args), ctx); }
  const form = buildForm(entry, input);
  return entry.call === "state-form" ? runAsAction(() => fn(undefined, form), ctx) : runAsAction(() => fn(form), ctx);
}

/** `invokeAction` shaped for the curated tools: { ok, message, id, code, url, ... }. */
export async function act(name: string, input: Record<string, unknown>, ctx: ToolCtx): Promise<WriteResult> {
  const o = await invokeAction(name, input, ctx);
  const out: WriteResult = { ok: true };
  if (o.message) out.message = o.message;
  if (o.id !== undefined) out.id = o.id;
  if (o.code) out.code = o.code;
  if (o.url) out.url = o.url;
  if (o.redirect) out.redirect = o.redirect;
  if (o.data !== undefined) out.data = o.data;
  return out;
}
