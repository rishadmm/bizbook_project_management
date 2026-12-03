// Generic run_action: executes any catalogued staff server action by name (AI_MCP_SPEC.md section 5B.2).
import { CATALOG_BY_NAME } from "../catalog";
import { invokeAction } from "../runner";
import { ToolError, type Tool } from "../types";
import { S, schema } from "./util";

export const runAction: Tool = {
  name: "run_action", title: "Run any staff action", readOnly: false, destructive: true,
  description: "Runs ANY action of the app by its catalogue name (list_actions shows them all, describe_action gives the exact fields), acting as the key's user with the same permissions and country scope as the screens. Use it only when no curated tool fits (editing a record, adding a negotiation entry, a manual cost, workflows, settings...). Input: action (e.g. \"projects.saveStage\"), fields (object of the fields describe_action lists; numbers as numbers, dates as YYYY-MM-DD, lists as arrays), confirm. Actions marked destructive (deletes, cancellations, decisions) are refused unless confirm is true: ask the user first, then repeat the call with confirm: true. File uploads are not available. Returns { ok, message?, id?, code?, url?, redirect? } or an error text to fix and retry.",
  inputSchema: schema({ action: S.str("Catalogue name, e.g. tenders.updateTender"), fields: { type: "object", description: "Field values as listed by describe_action", additionalProperties: true }, confirm: S.bool("Required (true) for destructive actions, after the user agreed") }, ["action"]),
  async run(a, ctx) {
    if (ctx.mode !== "full") throw new ToolError("This key is read only: run_action is not available.");
    const name = String(a.action);
    const entry = CATALOG_BY_NAME.get(name);
    if (!entry) throw new ToolError(`Unknown action '${name}'. Call list_actions to see the catalogue.`);
    if (entry.destructive && a.confirm !== true) throw new ToolError(`'${name}' is destructive or irreversible (${entry.summary}). Ask the user to confirm, then call again with confirm: true.`);
    const fields = a.fields && typeof a.fields === "object" && !Array.isArray(a.fields) ? (a.fields as Record<string, unknown>) : {};
    const o = await invokeAction(name, fields, ctx);
    return { ok: true, action: name, ...(o.message ? { message: o.message } : {}), ...(o.id !== undefined ? { id: o.id } : {}), ...(o.code ? { code: o.code } : {}), ...(o.url ? { url: o.url } : {}), ...(o.redirect ? { redirect: o.redirect } : {}), ...(o.data !== undefined ? { data: o.data } : {}) };
  },
};
