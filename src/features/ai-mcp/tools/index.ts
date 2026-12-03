// All AI MCP tools, with the filters a key's mode and its user apply to what is listed and callable.
import type { AuthUser } from "@/lib/auth";
import type { Tool, ToolCtx } from "../types";
import { READ_TOOLS } from "./read";
import { WRITE_TOOLS } from "./write";
import { runAction } from "./action";

export const ALL_TOOLS: Tool[] = [...READ_TOOLS, ...WRITE_TOOLS, runAction];
export const TOOL_BY_NAME = new Map(ALL_TOOLS.map((t) => [t.name, t]));

/** Tools a key may see: a read key lists read tools only; some tools hide for users they cannot work for. */
export function toolsFor(mode: ToolCtx["mode"], user: AuthUser): Tool[] {
  return ALL_TOOLS.filter((t) => (mode === "full" || t.readOnly) && (!t.available || t.available(user)));
}
export const toolInfo = (t: Tool) => ({
  name: t.name, title: t.title, description: t.description, inputSchema: t.inputSchema,
  annotations: { title: t.title, readOnlyHint: t.readOnly, destructiveHint: !t.readOnly && !!t.destructive, idempotentHint: false, openWorldHint: false },
});
