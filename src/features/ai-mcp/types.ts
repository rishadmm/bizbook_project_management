// Shared types of the AI MCP feature (AI_MCP_SPEC.md section 5).
import type { ApiActor } from "@/lib/api-actor";
import type { AuthUser } from "@/lib/auth";
import type { Entity } from "@/lib/entities";

/** A problem the model should read and react to (validation, not found, forbidden): returned as `isError: true`, never as a JSON-RPC error. */
export class ToolError extends Error {
  constructor(message: string, public details?: unknown) { super(message); this.name = "ToolError"; }
}

export interface ToolCtx {
  actor: ApiActor;
  user: AuthUser;
  /** the active country of this call (switch_country changes it) */
  entity: Entity;
  entities: Entity[];
  mode: "read" | "full";
  /** public base URL of the app (PUBLIC_BASE_URL or the request's host) */
  baseUrl: string;
  /** absolute link to a path of the app */
  abs(path: string): string;
}

export type JsonSchema = { type: "object"; properties: Record<string, unknown>; required?: string[]; additionalProperties?: boolean };

export interface Tool {
  name: string;
  title: string;
  /** shown to the model: when to use it, the inputs, what comes back */
  description: string;
  /** reads data only (listed for read keys); everything else needs a full key */
  readOnly: boolean;
  /** irreversible / money / decision: sets annotations.destructiveHint */
  destructive?: boolean;
  inputSchema: JsonSchema;
  /** hide the tool for users it cannot work for (e.g. run_report_sql is for administrators only) */
  available?(user: AuthUser): boolean;
  run(args: Record<string, unknown>, ctx: ToolCtx): Promise<unknown>;
}

/** What every write tool returns. */
export interface WriteResult { ok: boolean; message?: string; id?: number; code?: string; url?: string; [k: string]: unknown }
