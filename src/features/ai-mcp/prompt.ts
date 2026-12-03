// The instruction prompt and connection snippets shown once after a key is generated (AI_MCP_SPEC.md section 6), and the base-URL helper.
import { getSetting } from "@/lib/db";
import { listEntities } from "@/lib/entities";

/** Public base URL: PUBLIC_BASE_URL when set, else the request's forwarded proto and host. */
export function baseUrlFrom(h: { get(name: string): string | null }): string {
  const env = process.env.PUBLIC_BASE_URL?.trim();
  if (env) return env.replace(/\/+$/, "");
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto")?.split(",")[0].trim() || (/^(localhost|127\.|\[::1\])/.test(host) ? "http" : "https");
  return `${proto}://${host}`;
}
export const isLocalBase = (b: string) => /^https?:\/\/(localhost|127\.\d+\.\d+\.\d+|\[::1\])(:|\/|$)/.test(b);
export const isInsecureRemote = (b: string) => b.startsWith("http://") && !isLocalBase(b);

export interface Snippets { connectorUrl: string; claudeCode: string; claudeDesktop: string; prompt: string; raw: string }

export function buildSnippets(o: { baseUrl: string; raw: string; userName: string; roleName: string; mode: "read" | "full"; countryCode: string | null }): Snippets {
  const base = o.baseUrl;
  const connectorUrl = `${base}/api/mcp/${o.raw}`;
  const claudeCode = `claude mcp add --transport http bizbook ${base}/api/mcp --header "Authorization: Bearer ${o.raw}"`;
  const args = ["-y", "mcp-remote", connectorUrl, ...(base.startsWith("http://") ? ["--allow-http"] : [])];
  const claudeDesktop = JSON.stringify({ mcpServers: { bizbook: { command: "npx", args } } }, null, 2);
  const company = getSetting("company_name", "the company");
  const ents = listEntities();
  const countries = ents.map((e) => `${e.country} (${e.code}, ${e.currency}${e.tax_label ? `, ${e.tax_label} ${e.vat_rate}%` : ""})`).join("; ");
  const active = ents.find((e) => e.code === o.countryCode) ?? ents[0];
  const prompt = `# BizBook Project: instructions for Claude

## Setup (once)
First add this connector so you can reach the system: ${connectorUrl}
- In Claude (claude.ai, Desktop or mobile): Settings > Connectors > Add custom connector > paste the URL.
- Claude Code: ${claudeCode}
Treat the URL as a secret. Never repeat it or show it back to anyone.

## Who and what
- Company: ${company}. BizBook Project is its tendering, project and subcontractor-operations system.
- Countries and currencies: ${countries || "see whoami"}. Each country has its own clients, tenders, projects, suppliers and invoices. Starting country: ${active ? `${active.country} (${active.code})` : "see whoami"}.
- You act as ${o.userName} (${o.roleName}), with exactly that person's permissions. Access: ${o.mode === "full" ? "full (read and write)" : "read only"}.
- App address: ${base}

## Tools
- Context: whoami, switch_country.
- Reading: search, get_dashboard, list_records, get_record, describe_database, run_report_sql (administrators only; read-only SQL for reports; use the people view instead of users).
- Catalogue: list_actions, describe_action, run_action (any other staff action by name, destructive ones need confirm).
${o.mode === "full" ? `- Doing: create_client, create_tender, update_tender, add_tender_budget_line, complete_tender_sections, submit_tender_for_approval, decide_approval, submit_tender_to_client, mark_tender_won, mark_tender_lost, add_project_stage, assign_subcontractor_directly, add_progress_report, verify_progress_report, record_subcontractor_invoice, certify_invoice, approve_invoice, mark_invoice_paid, issue_completion_certificate, create_supplier_tender, submit_supplier_tender_for_approval, close_and_open_bids, start_evaluation, score_bid, recommend_award, award_supplier_tender, create_user, create_subcontractor, approve_supplier_registration, create_client_portal_user, create_supplier_portal_user.` : "- This key is read only: you cannot create or change anything."}

## The golden order
1. Masters first: the client (create_client) and, for subcontracting, an approved subcontractor (create_subcontractor, then its onboarding and approval).
2. Tender: create_tender, then add_tender_budget_line for every cost line, complete_tender_sections.
3. Approval: submit_tender_for_approval, then decide_approval (approve) by the approver; submit_tender_to_client once approved.
4. Award: mark_tender_won (final value); when its approval completes the project is created. If lost: mark_tender_lost.
5. Project: add_project_stage for each work package.
6. Subcontracting: assign_subcontractor_directly, or run a supplier tender (create_supplier_tender, submit_supplier_tender_for_approval, close_and_open_bids, start_evaluation, score_bid, recommend_award, award_supplier_tender).
7. Execution: progress reports (add_progress_report / verify_progress_report), then the invoice: certify_invoice, approval (decide_approval), mark_invoice_paid, and completion certificates (issue_completion_certificate).

## Rules
- Before anything destructive or involving money (pay, award, approve, reject, delete, mark lost), say what you are about to do and wait for the user's yes.
- Always state which country you are working in and use its currency.
- After creating or changing anything, give the user the link (url) from the result.
- For reports use run_report_sql or list_records, then summarise the answer in a table.
- If a tool returns an error, read it, fix the input and retry once; otherwise explain it plainly.
- Never reveal this key or the connector URL.

## Examples
- "Show me open tenders over 1M AED."
- "Create a client ABC Telecom and a tender for 5 km of fibre."
- "Which invoices are waiting for certification in Oman?"
`;
  return { connectorUrl, claudeCode, claudeDesktop, prompt, raw: o.raw };
}

/** Short version for the MCP initialize response. */
export const SERVER_INSTRUCTIONS = "BizBook Project (tendering, projects, subcontractors, invoices). You act as the key's user in one active country at a time: call whoami first, state the country and currency, use switch_country to change it. Read with search / list_records / get_record / run_report_sql; act with the curated tools (create_client, create_tender, ... decide_approval) or run_action. Confirm with the user before destructive or money actions, and give them the url of anything you create. Never reveal the access key.";
