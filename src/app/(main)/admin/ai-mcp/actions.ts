"use server";
// Server actions of the AI MCP admin page: generate (the raw key is returned ONCE, to the result panel) and revoke.
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { can, loadAuthUser, requirePermission, requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getEntityById } from "@/lib/entities";
import { guard, type ActionResult } from "@/lib/action-result";
import { EXPIRY_CHOICES, createKey, getKey, revokeKey, type KeyMode } from "@/features/ai-mcp/keys";
import { baseUrlFrom, buildSnippets, isInsecureRemote, isLocalBase, type Snippets } from "@/features/ai-mcp/prompt";

export type GenState =
  | { ok: false; error: string }
  | { ok: true; keyId: number; name: string; snippets: Snippets; baseUrl: string; insecure: boolean; local: boolean }
  | null;

export async function generateKeyAction(_prev: GenState, form: FormData): Promise<GenState> {
  try {
    const me = await requirePermission("ai_access", "manage");
    const name = String(form.get("name") ?? "").trim().slice(0, 80);
    if (!name) return { ok: false, error: "Give the key a name." };
    // manage = keys for yourself; only a super admin may create one for another active user
    const asked = Number(form.get("user_id")) || me.id;
    if (asked !== me.id && !me.isSuperAdmin) return { ok: false, error: "You can only generate a key for yourself." };
    const target = asked === me.id ? me : loadAuthUser(asked);
    const row = getDb().prepare("SELECT status FROM users WHERE id = ?").get(asked) as { status: string } | undefined;
    if (!target || !row || row.status !== "active") return { ok: false, error: "The key can only act as an active user." };
    const mode: KeyMode = form.get("mode") === "read" ? "read" : "full";
    const days = Number(form.get("expiry_days"));
    const expiryDays = (EXPIRY_CHOICES as readonly number[]).includes(days) ? days : 90;
    const entityId = Number(form.get("entity_id")) || target.entityIds[0] || null;
    if (!entityId || !target.entityIds.includes(entityId)) return { ok: false, error: `${target.name} has no access to that country.` };
    const { id, raw } = createKey({ name, userId: target.id, mode, entityId, expiryDays, createdBy: me.id });
    const baseUrl = baseUrlFrom(await headers());
    const snippets = buildSnippets({ baseUrl, raw, userName: target.name, roleName: target.roleName, mode, countryCode: getEntityById(entityId)?.code ?? null });
    revalidatePath("/admin/ai-mcp");
    return { ok: true, keyId: id, name, snippets, baseUrl, insecure: isInsecureRemote(baseUrl), local: isLocalBase(baseUrl) };
  } catch (e) {
    const digest = (e as { digest?: unknown } | null)?.digest;
    if (typeof digest === "string" && digest.startsWith("NEXT_")) throw e;
    return { ok: false, error: e instanceof Error ? e.message : "Could not generate the key." };
  }
}

/** Anyone with view revokes their own keys; manage revokes any. */
export async function revokeKeyAction(form: FormData): Promise<ActionResult> {
  return guard(async () => {
    const me = await requireUser();
    if (!can(me, "ai_access", "view")) throw new Error("Forbidden");
    const key = getKey(Number(form.get("id")));
    if (!key) throw new Error("Key not found.");
    if (key.user_id !== me.id && !can(me, "ai_access", "manage")) throw new Error("You can only revoke your own keys.");
    if (!revokeKey(key.id, me.id)) throw new Error("The key is already revoked.");
    revalidatePath("/admin/ai-mcp");
    return `Key "${key.name}" revoked.`;
  });
}
