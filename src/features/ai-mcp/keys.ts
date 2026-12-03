// Access keys of the AI MCP feature: generation, lookup, listing, revocation and the call audit. Only the sha256 hash and a short prefix are stored;
// the raw key exists once, in the response of the generate action.
import crypto from "node:crypto";
import { getDb } from "@/lib/db";
import { hashToken, nowIso, parseDbDate, type AuthUser } from "@/lib/auth";

export type KeyMode = "read" | "full";
export interface ApiKeyRow {
  id: number; name: string; user_id: number; mode: KeyMode; key_prefix: string; key_hash: string; default_entity_id: number | null; expires_at: string | null;
  last_used_at: string | null; last_used_ip: string | null; use_count: number; revoked_at: string | null; revoked_by: number | null; created_by: number; created_at: string;
}
export type KeyListRow = Omit<ApiKeyRow, "key_hash"> & { user_name: string; user_email: string | null; entity_code: string | null; entity_flag: string | null; status: "active" | "expired" | "revoked" };

/** `bbp_` + 40 random hex characters. */
export const generateRawKey = (): string => `bbp_${crypto.randomBytes(20).toString("hex")}`;
export const KEY_RE = /^bbp_[0-9a-f]{40}$/;
export const EXPIRY_CHOICES = [30, 90, 365, 0] as const; // 0 = never

export function createKey(o: { name: string; userId: number; mode: KeyMode; entityId: number | null; expiryDays: number; createdBy: number }): { id: number; raw: string } {
  const raw = generateRawKey();
  const expires = o.expiryDays > 0 ? new Date(Date.now() + o.expiryDays * 86_400_000).toISOString() : null;
  const r = getDb().prepare(`INSERT INTO api_keys(name, user_id, mode, key_prefix, key_hash, default_entity_id, expires_at, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?)`)
    .run(o.name, o.userId, o.mode, raw.slice(0, 12), hashToken(raw), o.entityId, expires, o.createdBy, nowIso());
  return { id: Number(r.lastInsertRowid), raw };
}

export type AuthFailure = "missing" | "invalid" | "revoked" | "expired" | "user";
export function lookupKey(raw: string | null | undefined): { key: ApiKeyRow } | { failure: AuthFailure } {
  if (!raw || !KEY_RE.test(raw)) return { failure: raw ? "invalid" : "missing" };
  const key = getDb().prepare("SELECT * FROM api_keys WHERE key_hash = ?").get(hashToken(raw)) as ApiKeyRow | undefined;
  if (!key) return { failure: "invalid" };
  if (key.revoked_at) return { failure: "revoked" };
  if (key.expires_at && parseDbDate(key.expires_at) <= Date.now()) return { failure: "expired" };
  const u = getDb().prepare("SELECT status FROM users WHERE id = ?").get(key.user_id) as { status: string } | undefined;
  if (!u || u.status === "disabled" || u.status === "locked") return { failure: "user" };
  return { key };
}

/** Throttled usage stamp: at most one write per key every 30 s; the use count carries the requests seen in between. */
const g = globalThis as unknown as { __mcpUse?: Map<number, { at: number; pending: number }> };
const usage = (g.__mcpUse ??= new Map());
export function touchKey(id: number, ip: string | null): void {
  const u = usage.get(id) ?? { at: 0, pending: 0 };
  u.pending++;
  if (Date.now() - u.at >= 30_000) {
    getDb().prepare("UPDATE api_keys SET last_used_at = ?, last_used_ip = ?, use_count = use_count + ? WHERE id = ?").run(nowIso(), ip, u.pending, id);
    u.at = Date.now(); u.pending = 0;
  }
  usage.set(id, u);
}

const REDACT = /pass(word|wd)?|token|secret|api[_-]?key|authorization|credential/i;
function redact(v: unknown, depth = 0): unknown {
  if (depth > 6) return "[deep]";
  if (Array.isArray(v)) return v.slice(0, 100).map((x) => redact(x, depth + 1));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, REDACT.test(k) ? "[redacted]" : redact(x, depth + 1)]));
  return v;
}
/** args as logged: fields named like password / token redacted, 4 KB cap. */
export function argsForLog(args: unknown): string | null {
  if (args === undefined) return null;
  let s: string;
  try { s = JSON.stringify(redact(args)); } catch { return null; }
  return s.length > 4096 ? s.slice(0, 4096) : s;
}
export function logCall(keyId: number, tool: string, args: unknown, ok: boolean, error: string | null, ms: number): void {
  getDb().prepare("INSERT INTO api_key_calls(api_key_id, tool, args_json, ok, error, duration_ms, created_at) VALUES (?,?,?,?,?,?,?)")
    .run(keyId, tool, argsForLog(args), ok ? 1 : 0, error ? error.slice(0, 500) : null, Math.round(ms), nowIso());
}

/** Keys the viewer may see: `manage` sees every key, `view` only their own. */
export function listKeys(viewerId: number, all: boolean): KeyListRow[] {
  const rows = getDb().prepare(`SELECT k.id, k.name, k.user_id, k.mode, k.key_prefix, k.default_entity_id, k.expires_at, k.last_used_at, k.last_used_ip, k.use_count, k.revoked_at, k.revoked_by,
      k.created_by, k.created_at, u.name AS user_name, u.email AS user_email, e.code AS entity_code, e.flag AS entity_flag
    FROM api_keys k JOIN users u ON u.id = k.user_id LEFT JOIN entities e ON e.id = k.default_entity_id
    ${all ? "" : "WHERE k.user_id = ?"} ORDER BY k.id DESC`).all(...(all ? [] : [viewerId])) as Omit<KeyListRow, "status">[];
  return rows.map((r) => ({ ...r, status: r.revoked_at ? "revoked" : r.expires_at && parseDbDate(r.expires_at) <= Date.now() ? "expired" : "active" }));
}

export type CallRow = { id: number; created_at: string; key_id: number; key_name: string; user_name: string; tool: string; args_json: string | null; ok: number; error: string | null; duration_ms: number | null };
export function recentCalls(viewerId: number, all: boolean, limit = 50): CallRow[] {
  return getDb().prepare(`SELECT c.id, c.created_at, k.id AS key_id, k.name AS key_name, u.name AS user_name, c.tool, c.args_json, c.ok, c.error, c.duration_ms
    FROM api_key_calls c JOIN api_keys k ON k.id = c.api_key_id JOIN users u ON u.id = k.user_id ${all ? "" : "WHERE k.user_id = ?"} ORDER BY c.id DESC LIMIT ?`).all(...(all ? [limit] : [viewerId, limit])) as CallRow[];
}

/** Revokes a key. Returns false when it does not exist or was already revoked. Permission is checked by the caller. */
export function revokeKey(id: number, byUserId: number): boolean {
  return getDb().prepare("UPDATE api_keys SET revoked_at = ?, revoked_by = ? WHERE id = ? AND revoked_at IS NULL").run(nowIso(), byUserId, id).changes > 0;
}
export const getKey = (id: number) => getDb().prepare("SELECT * FROM api_keys WHERE id = ?").get(id) as ApiKeyRow | undefined;

/** Whether a user may use the SQL report tool: super admins and administrators. */
export const isAdminLevel = (u: Pick<AuthUser, "isSuperAdmin" | "roleCode">): boolean => u.isSuperAdmin || u.roleCode === "admin";

/** switch_country: the key's starting country is stored on the key, so the choice persists across calls. */
export function setActorCountry(keyId: number, entityId: number): void {
  getDb().prepare("UPDATE api_keys SET default_entity_id = ? WHERE id = ?").run(entityId, keyId);
}
