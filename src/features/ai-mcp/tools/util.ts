// Helpers shared by the AI MCP tool files.
import { can, ForbiddenError } from "@/lib/auth";
import type { ModuleKey } from "@/lib/permissions";
import { getDb } from "@/lib/db";
import { ToolError, type JsonSchema, type ToolCtx } from "../types";

/** Throws ForbiddenError (shown to the model as the tool error) unless the key's user holds the permission. */
export function need(ctx: ToolCtx, module: ModuleKey, action = "view"): void {
  if (!can(ctx.user, module, action)) throw new ForbiddenError(module, action);
}
export const schema = (properties: Record<string, unknown>, required: string[] = []): JsonSchema => ({ type: "object", properties, ...(required.length ? { required } : {}), additionalProperties: false });
export const S = {
  str: (description: string, extra: Record<string, unknown> = {}) => ({ type: "string", description, ...extra }),
  num: (description: string, extra: Record<string, unknown> = {}) => ({ type: "number", description, ...extra }),
  int: (description: string, extra: Record<string, unknown> = {}) => ({ type: "integer", description, ...extra }),
  bool: (description: string) => ({ type: "boolean", description }),
  date: (description: string) => ({ type: "string", description: `${description} (YYYY-MM-DD)`, pattern: "^\\d{4}-\\d{2}-\\d{2}$" }),
  enum: (description: string, values: readonly string[]) => ({ type: "string", description, enum: [...values] }),
  arr: (description: string, items: unknown) => ({ type: "array", description, items }),
};

/** Minimal JSON-Schema check (required, primitive types, enum): enough to give the model a precise message instead of a crash. */
export function validateArgs(sch: JsonSchema, args: Record<string, unknown>): void {
  for (const r of sch.required ?? []) if (args[r] === undefined || args[r] === null || args[r] === "") throw new ToolError(`Missing required argument '${r}'.`);
  for (const [k, v] of Object.entries(args)) {
    const p = sch.properties[k] as { type?: string; enum?: string[]; items?: { type?: string } } | undefined;
    if (!p) throw new ToolError(`Unknown argument '${k}'. Valid arguments: ${Object.keys(sch.properties).join(", ") || "(none)"}.`);
    if (v === undefined || v === null) continue;
    const t = p.type;
    if (t === "string" && typeof v !== "string") throw new ToolError(`Argument '${k}' must be a string.`);
    if ((t === "number" || t === "integer") && (typeof v !== "number" || !Number.isFinite(v))) {
      if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) args[k] = Number(v); else throw new ToolError(`Argument '${k}' must be a number.`);
    }
    if (t === "integer" && !Number.isInteger(args[k])) throw new ToolError(`Argument '${k}' must be a whole number.`);
    if (t === "boolean" && typeof v !== "boolean") throw new ToolError(`Argument '${k}' must be true or false.`);
    if (t === "array" && !Array.isArray(v)) throw new ToolError(`Argument '${k}' must be an array.`);
    if (t === "object" && (typeof v !== "object" || Array.isArray(v))) throw new ToolError(`Argument '${k}' must be an object.`);
    if (p.enum && !p.enum.includes(String(v))) throw new ToolError(`Argument '${k}' must be one of: ${p.enum.join(", ")}.`);
  }
}

export const optStr = (a: Record<string, unknown>, k: string): string | undefined => (a[k] === undefined || a[k] === null || a[k] === "" ? undefined : String(a[k]));
export const optNum = (a: Record<string, unknown>, k: string): number | undefined => (a[k] === undefined || a[k] === null || a[k] === "" ? undefined : Number(a[k]));
export const reqNum = (a: Record<string, unknown>, k: string): number => { const n = optNum(a, k); if (n === undefined || !Number.isFinite(n)) throw new ToolError(`Missing required argument '${k}'.`); return n; };

/** Drops keys not in `keys` (list/detail rows must not leak whole table rows). */
export function pick<T extends object>(row: T, keys: string[]): Record<string, unknown> {
  const o: Record<string, unknown> = {};
  for (const k of keys) if (k in row) o[k] = (row as Record<string, unknown>)[k];
  return o;
}

export const one = <T>(sql: string, ...a: unknown[]) => getDb().prepare(sql).get(...(a as never[])) as T | undefined;
export const all = <T>(sql: string, ...a: unknown[]) => getDb().prepare(sql).all(...(a as never[])) as T[];

/** The record must belong to a country the key's user may access (else it "does not exist"). */
export function assertCountry(ctx: ToolCtx, entityId: number | null | undefined, what: string): void {
  if (!entityId || !ctx.user.entityIds.includes(entityId)) throw new ToolError(`${what} not found.`);
}
