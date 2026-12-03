// MCP Streamable HTTP endpoint, hand-written (no SDK): JSON-RPC 2.0 over POST, JSON responses only, stateless.
// One handler serves /api/mcp (Authorization: Bearer <key>) and /api/mcp/<key> (key in the path).
import crypto from "node:crypto";
import { getSession } from "@/lib/auth";
import { apiActor, type ApiActor } from "@/lib/api-actor";
import { rateLimitOk } from "@/lib/rate-limit";
import { ToolError, type ToolCtx } from "./types";
import { logCall, lookupKey, touchKey, type ApiKeyRow } from "./keys";
import { SERVER_INSTRUCTIONS, baseUrlFrom } from "./prompt";
import { TOOL_BY_NAME, toolInfo, toolsFor } from "./tools";
import { validateArgs } from "./tools/util";

const VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, Mcp-Session-Id, Mcp-Protocol-Version, Accept",
  "Access-Control-Allow-Methods": "POST, GET, DELETE, OPTIONS",
  "Access-Control-Expose-Headers": "Mcp-Session-Id",
  "Access-Control-Max-Age": "86400",
};
const baseHeaders = (extra: Record<string, string> = {}) => ({ "Content-Type": "application/json", "Cache-Control": "no-store", ...CORS, ...extra });
const json = (body: unknown, status = 200, extra: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: baseHeaders(extra) });
const rpcError = (id: unknown, code: number, message: string, data?: unknown) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message, ...(data !== undefined ? { data } : {}) } });
const rpcOk = (id: unknown, result: unknown) => ({ jsonrpc: "2.0", id, result });

function clientIp(req: Request): string | null {
  return req.headers.get("x-forwarded-for")?.split(",")[0].trim() || req.headers.get("x-real-ip") || null;
}
function bearer(req: Request): string | null {
  const m = /^Bearer\s+(\S+)$/i.exec(req.headers.get("authorization") ?? "");
  return m ? m[1] : null;
}

type Rpc = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };

async function callTool(key: ApiKeyRow, ip: string | null, baseUrl: string, params: Record<string, unknown> | undefined): Promise<unknown> {
  const name = String(params?.name ?? "");
  const args = (params?.arguments && typeof params.arguments === "object" ? params.arguments : {}) as Record<string, unknown>;
  const t0 = Date.now();
  const actor: ApiActor = { keyId: key.id, userId: key.user_id, entityId: key.default_entity_id ?? 0, keyName: key.name, ip, mode: key.mode };
  const fail = (text: string) => { logCall(key.id, name || "(none)", args, false, text, Date.now() - t0); return { content: [{ type: "text", text }], isError: true }; };
  return apiActor.run(actor, async () => {
    try {
      const session = await getSession();
      if (!session) return fail("This key's user can no longer sign in (disabled, locked or must change their password). Ask an administrator.");
      const tool = TOOL_BY_NAME.get(name);
      if (!tool || (key.mode !== "full" && !tool.readOnly) || (tool.available && !tool.available(session.user))) {
        return fail(tool && key.mode !== "full" && !tool.readOnly ? `'${name}' is not available: this key is read only.` : `Unknown tool '${name}'. Call tools/list.`);
      }
      validateArgs(tool.inputSchema, args);
      const ctx: ToolCtx = { actor, user: session.user, entity: session.entity, entities: session.entities, mode: key.mode, baseUrl, abs: (p) => `${baseUrl}${p.startsWith("/") ? p : `/${p}`}` };
      const result = await tool.run(args, ctx);
      logCall(key.id, name, args, true, null, Date.now() - t0);
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }], structuredContent: result && typeof result === "object" && !Array.isArray(result) ? result : { result }, isError: false };
    } catch (e) {
      if (e instanceof ToolError) return fail(e.details !== undefined ? `${e.message}\n${JSON.stringify(e.details)}` : e.message);
      const msg = e instanceof Error ? e.message : String(e);
      console.error("[ai-mcp]", name, e);
      return fail(msg.startsWith("Forbidden") || /permission|not allowed|not found|invalid|required/i.test(msg) ? msg : `Unexpected error: ${msg}`);
    }
  });
}

async function dispatch(msg: Rpc, key: ApiKeyRow, ip: string | null, baseUrl: string): Promise<unknown | null> {
  if (!msg || typeof msg !== "object" || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") return rpcError((msg as Rpc | undefined)?.id, -32600, "Invalid Request");
  const isNotification = msg.id === undefined || msg.id === null;
  const id = msg.id;
  switch (msg.method) {
    case "initialize": {
      const asked = String((msg.params as { protocolVersion?: unknown } | undefined)?.protocolVersion ?? "");
      return rpcOk(id, { protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[0], capabilities: { tools: { listChanged: false } }, serverInfo: { name: "bizbook-project", version: "1.0.0" }, instructions: SERVER_INSTRUCTIONS });
    }
    case "ping": return isNotification ? null : rpcOk(id, {});
    case "tools/list": {
      const actor: ApiActor = { keyId: key.id, userId: key.user_id, entityId: key.default_entity_id ?? 0, keyName: key.name, ip, mode: key.mode };
      const user = await apiActor.run(actor, async () => (await getSession())?.user ?? null);
      if (!user) return rpcError(id, -32001, "This key's user can no longer sign in.");
      return rpcOk(id, { tools: toolsFor(key.mode, user).map(toolInfo) });
    }
    case "tools/call": return isNotification ? null : rpcOk(id, await callTool(key, ip, baseUrl, msg.params));
    default:
      if (msg.method.startsWith("notifications/") || isNotification) return null;
      return rpcError(id, -32601, `Method not found: ${msg.method}`);
  }
}

/** POST: the whole protocol. */
export async function handlePost(req: Request, pathKey: string | null): Promise<Response> {
  const ip = clientIp(req);
  const raw = pathKey ?? bearer(req);
  const auth = lookupKey(raw);
  if ("failure" in auth) {
    if (!rateLimitOk(`mcp-fail:${ip ?? "?"}`, 30, 60_000)) return json(rpcError(null, -32000, "Too many failed attempts. Try again in a minute."), 429, { "Retry-After": "60" });
    // never say whether the key exists
    return json(rpcError(null, -32001, "Unauthorized: missing, invalid, revoked or expired access key."), 401, { "WWW-Authenticate": 'Bearer realm="bizbook"' });
  }
  const key = auth.key;
  if (!rateLimitOk(`mcp-key:${key.id}`, 120, 60_000)) return json(rpcError(null, -32000, "Rate limit: 120 requests a minute per key."), 429, { "Retry-After": "30" });
  touchKey(key.id, ip);
  let body: unknown;
  try { body = await req.json(); } catch { return json(rpcError(null, -32700, "Parse error: the body must be JSON."), 400); }
  const baseUrl = baseUrlFrom(req.headers);
  const session = { "Mcp-Session-Id": crypto.randomUUID() };
  if (Array.isArray(body)) {
    if (!body.length) return json(rpcError(null, -32600, "Invalid Request: empty batch"), 400);
    const out: unknown[] = [];
    for (const m of body) { const r = await dispatch(m as Rpc, key, ip, baseUrl); if (r !== null) out.push(r); }
    return out.length ? json(out, 200, session) : new Response(null, { status: 202, headers: baseHeaders() });
  }
  const r = await dispatch(body as Rpc, key, ip, baseUrl);
  if (r === null) return new Response(null, { status: 202, headers: baseHeaders() });
  const isInit = (body as Rpc)?.method === "initialize";
  return json(r, 200, isInit ? session : {});
}

export const handleGet = () => new Response(JSON.stringify(rpcError(null, -32000, "Method not allowed: this server answers POST only (no SSE stream).")), { status: 405, headers: baseHeaders({ Allow: "POST, DELETE, OPTIONS" }) });
export const handleDelete = () => new Response(null, { status: 200, headers: baseHeaders() });
export const handleOptions = () => new Response(null, { status: 204, headers: CORS });
