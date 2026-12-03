// AI MCP curated write tools (section 5B.1): clean JSON schemas for the golden-order flow. Each one builds the FormData exactly as the UI form does and
// calls the existing server action (through runner.act), so permissions, country scope, approvals and the activity log behave exactly like the app.
import { getDb } from "@/lib/db";
import { ENUMS } from "@/lib/status";
import { getEntityByCode } from "@/lib/entities";
import { generateTempPassword } from "@/lib/password";
import type { ApprovalDocType } from "@/lib/types";
import { getCategories } from "@/features/supplier-registration/core";
import { act } from "../runner";
import { ToolError, type Tool, type ToolCtx, type WriteResult } from "../types";
import { S, all, assertCountry, one, optNum, optStr, reqNum, schema } from "./util";

const keys = (kind: keyof typeof ENUMS) => Object.keys(ENUMS[kind]);
type A = Record<string, unknown>;
type Row = Record<string, unknown>;

/** Copies the listed keys of `a` into a field map (undefined / empty values are skipped). */
const take = (a: A, names: string[]): A => Object.fromEntries(names.filter((n) => a[n] !== undefined && a[n] !== null && a[n] !== "").map((n) => [n, a[n]]));
const link = (ctx: ToolCtx, path: string) => ctx.abs(path);

/** Latest approval request of a document: what the model needs to continue (decide_approval takes request_id). */
function latestRequest(type: ApprovalDocType, id: number) {
  const r = one<{ id: number; status: string; current_level: number; amount: number }>("SELECT id, status, current_level, amount FROM approval_requests WHERE document_type = ? AND document_id = ? ORDER BY id DESC LIMIT 1", type, id);
  if (!r) return null;
  const tasks = all<{ id: number; name: string; user_id: number }>("SELECT t.id, u.name, u.id AS user_id FROM approval_tasks t JOIN users u ON u.id = t.assignee_user_id WHERE t.request_id = ? AND t.status = 'pending'", r.id);
  return { request_id: r.id, document_type: type, status: r.status, current_level: r.current_level, waiting_for: tasks.map((t) => ({ task_id: t.id, user: t.name, user_id: t.user_id })) };
}

/* ------------------------------------------------------------------ clients and tenders */

const CLIENT_PROPS = {
  name: S.str("Client company name (unique per country)"), type: S.enum("Client type", keys("clientType")), contact_person: S.str("Main contact"), email: S.str("Contact email"),
  phone: S.str("Contact phone"), address: S.str("Address"), notes: S.str("Internal notes"),
};
const createClient: Tool = {
  name: "create_client", title: "Create a client", readOnly: false,
  description: "Create a client (the customer a tender is bid to) in the ACTIVE country. A client must exist before its tender. Check search first so you do not duplicate one: names are unique per country. Input: name (required), type (default other), contact_person, email, phone, address, notes. Returns { ok, id, code (the name), url }.",
  inputSchema: schema(CLIENT_PROPS, ["name"]),
  async run(a, ctx) {
    const r = await act("clients.saveClient", take(a, Object.keys(CLIENT_PROPS)), ctx);
    const row = one<{ id: number }>("SELECT id FROM clients WHERE lower(name) = lower(?) AND entity_id = ?", String(a.name).trim(), ctx.entity.id);
    return { ...r, message: `Client created in ${ctx.entity.country}.`, id: row?.id, code: String(a.name).trim(), url: row ? link(ctx, `/clients/${row.id}`) : undefined, country: ctx.entity.code };
  },
};

const TENDER_PROPS = {
  title: S.str("Tender title"), client_id: S.int("Client id (create_client / search first)"), kind: S.enum("Kind (default tender)", keys("tenderKind")), category: S.enum("Category (default other)", keys("category")),
  location: S.str("Location / route"), scope_summary: S.str("Scope summary"), technical_spec: S.str("Technical specification notes"), quantity: S.num("Quantity of work"), quantity_unit: S.enum("Quantity unit", keys("quantityUnit")),
  issue_date: S.date("Issue date"), clarification_deadline: S.date("Clarification deadline"), submission_deadline: S.date("Submission deadline"), bid_bond_amount: S.num("Bid bond amount"),
  estimated_value: S.num("Estimated contract value, in the country's currency"), owner_id: S.int("Owner user id (default: the key's user)"), probability_pct: S.int("Win probability 0-100", { minimum: 0, maximum: 100 }),
};
const TENDER_KEYS = Object.keys(TENDER_PROPS);

const createTenderTool: Tool = {
  name: "create_tender", title: "Create a tender", readOnly: false,
  description: "Create a tender in the ACTIVE country (status draft, revision R0 with an empty budget, and the standard department sections). The client must already exist (client_id from create_client or search). Input: title (required), client_id, kind, category, location, scope_summary, technical_spec, quantity + quantity_unit, issue_date, clarification_deadline, submission_deadline (YYYY-MM-DD), bid_bond_amount, estimated_value, owner_id, probability_pct. Returns { ok, id, code (e.g. TND-0001), url, revision_id, status } - give the user the url. Next: add_tender_budget_line, then submit_tender_for_approval.",
  inputSchema: schema(TENDER_PROPS, ["title", "client_id"]),
  async run(a, ctx) {
    const r = await act("tenders.createTender", take(a, TENDER_KEYS), ctx);
    const t = r.id ? one<{ code: string; current_revision_id: number | null; status: string }>("SELECT code, current_revision_id, status FROM tenders WHERE id = ?", r.id) : undefined;
    return { ...r, message: `Tender ${t?.code ?? ""} created in ${ctx.entity.country} (draft).`, code: t?.code ?? r.code, revision_id: t?.current_revision_id, status: t?.status, country: ctx.entity.code };
  },
};

const updateTender: Tool = {
  name: "update_tender", title: "Update tender details", readOnly: false,
  description: "Change details of an existing tender. Input: id (required) plus ONLY the fields to change (same fields as create_tender); every other field keeps its value. Cannot change status (use the workflow tools). Returns { ok, id, code, url }.",
  inputSchema: schema({ id: S.int("Tender id"), ...TENDER_PROPS }, ["id"]),
  async run(a, ctx) {
    const id = reqNum(a, "id");
    const cur = one<Row & { entity_id: number }>("SELECT * FROM tenders WHERE id = ?", id);
    if (!cur) throw new ToolError("Tender not found.");
    assertCountry(ctx, cur.entity_id, "Tender");
    // updateTender overwrites every column from the form: start from the stored values
    const merged: A = { id };
    for (const k of TENDER_KEYS) { const v = a[k] !== undefined ? a[k] : cur[k]; if (v !== null && v !== undefined) merged[k] = v; }
    const r = await act("tenders.updateTender", merged, ctx);
    return { ...r, message: "Tender updated.", id, code: String(cur.code), url: link(ctx, `/tenders/${id}`) };
  },
};

const BUDGET_PROPS = {
  tender_id: S.int("Tender id"), category: S.enum("Budget category", keys("budgetCategory")), description: S.str("Line description"), unit: S.str("Unit, e.g. nos, m, km, day (default nos)"),
  quantity: S.num("Quantity", { minimum: 0 }), unit_cost: S.num("Cost per unit, in the country's currency", { minimum: 0 }), margin_pct: S.num("Mark-up % on cost (needs edit-margin permission; default: the category's current margin or 10)"),
  item_code: S.str("Item code"), wbs_stage: S.str("WBS stage label"), notes: S.str("Notes"),
};
const addBudgetLine: Tool = {
  name: "add_tender_budget_line", title: "Add a tender budget line", readOnly: false,
  description: "Add one cost line to the current draft revision of a tender's budget (price = cost x (1 + margin %)). Input: tender_id, category (manpower, material, equipment, services, subcontract, overhead, contingency), description, quantity, unit_cost (required); unit, margin_pct, item_code, wbs_stage, notes optional. Fails when the revision is no longer a draft or an approval is pending. Returns { ok, line_id, revision_id, total_cost, total_price } so you can tell the user the running totals. Call it once per line.",
  inputSchema: schema(BUDGET_PROPS, ["tender_id", "category", "description", "quantity", "unit_cost"]),
  async run(a, ctx) {
    const tid = reqNum(a, "tender_id");
    const t = one<{ entity_id: number; current_revision_id: number | null; code: string }>("SELECT entity_id, current_revision_id, code FROM tenders WHERE id = ?", tid);
    if (!t) throw new ToolError("Tender not found.");
    assertCountry(ctx, t.entity_id, "Tender");
    if (!t.current_revision_id) throw new ToolError("The tender has no current revision.");
    const rev = t.current_revision_id;
    await act("tenders.addBudgetLine", { revision_id: rev, category: a.category }, ctx);
    const line = one<{ id: number }>("SELECT id FROM budget_lines WHERE revision_id = ? ORDER BY id DESC LIMIT 1", rev)!;
    const patch: A = { description: String(a.description).trim(), quantity: Number(a.quantity), unit_cost: Number(a.unit_cost) };
    for (const k of ["unit", "item_code", "wbs_stage", "notes"]) if (optStr(a, k) !== undefined) patch[k] = a[k];
    if (optNum(a, "margin_pct") !== undefined) patch.margin_pct = Number(a.margin_pct);
    try { await act("tenders.updateBudgetLine", { line_id: line.id, patch, reason: patch.margin_pct !== undefined ? "Margin set through AI MCP" : undefined }, ctx); }
    catch (e) { try { await act("tenders.deleteBudgetLine", { line_id: line.id }, ctx); } catch { /* keep the original error */ } throw e; }
    const tot = one<{ total_cost: number; total_price: number }>("SELECT total_cost, total_price FROM tender_revisions WHERE id = ?", rev);
    return { ok: true, message: `Budget line added to ${t.code}.`, line_id: line.id, id: tid, code: t.code, revision_id: rev, total_cost: tot?.total_cost, total_price: tot?.total_price, currency: ctx.entity.currency, url: link(ctx, `/tenders/${tid}?tab=budget`) };
  },
};

const completeSections: Tool = {
  name: "complete_tender_sections", title: "Complete the tender's department sections", readOnly: false,
  description: "Mark every department section of a tender as completed (keeping its content, assignee and due date). A tender cannot be sent for review while sections are open, unless an administrator overrides. Input: tender_id. Use it only when the user confirms the sections are done. Returns how many sections were completed.",
  inputSchema: schema({ tender_id: S.int("Tender id") }, ["tender_id"]),
  async run(a, ctx) {
    const tid = reqNum(a, "tender_id");
    const t = one<{ entity_id: number; code: string }>("SELECT entity_id, code FROM tenders WHERE id = ?", tid);
    if (!t) throw new ToolError("Tender not found.");
    assertCountry(ctx, t.entity_id, "Tender");
    const open = all<{ id: number; content: string | null; assignee_id: number | null; due_date: string | null }>("SELECT id, content, assignee_id, due_date FROM tender_sections WHERE tender_id = ? AND status != 'completed'", tid);
    for (const s of open) await act("tenders.saveSection", { id: s.id, status: "completed", ...take({ content: s.content, assignee_id: s.assignee_id, due_date: s.due_date }, ["content", "assignee_id", "due_date"]) }, ctx);
    return { ok: true, message: `${open.length} section(s) of ${t.code} marked completed.`, id: tid, code: t.code, completed: open.length, url: link(ctx, `/tenders/${tid}?tab=departments`) };
  },
};

const submitTenderForApproval: Tool = {
  name: "submit_tender_for_approval", title: "Send a tender for approval", readOnly: false,
  description: "Move a draft or in-preparation tender to 'under review', which raises its tender-submission approval workflow (the tender becomes 'approved' once the last level approves; with no workflow it is approved at once). Draft tenders are first moved to in-preparation. Every department section must be completed (complete_tender_sections) unless override_open_sections is true (administrators only). Input: tender_id, optional override_open_sections. Returns { ok, status, approval: { request_id, waiting_for: [{ task_id, user }] } }: the request_id is what decide_approval needs.",
  inputSchema: schema({ tender_id: S.int("Tender id"), override_open_sections: S.bool("Administrators only: send for review although sections are still open") }, ["tender_id"]),
  async run(a, ctx) {
    const tid = reqNum(a, "tender_id");
    let t = one<{ entity_id: number; status: string; code: string }>("SELECT entity_id, status, code FROM tenders WHERE id = ?", tid);
    if (!t) throw new ToolError("Tender not found.");
    assertCountry(ctx, t.entity_id, "Tender");
    if (t.status === "draft") await act("tenders.transitionTender", { id: tid, to: "in_preparation" }, ctx);
    t = one<{ entity_id: number; status: string; code: string }>("SELECT entity_id, status, code FROM tenders WHERE id = ?", tid)!;
    if (t.status === "in_preparation") await act("tenders.transitionTender", { id: tid, to: "under_review", override: a.override_open_sections === true ? "on" : undefined }, ctx);
    else if (t.status !== "under_review") throw new ToolError(`Tender ${t.code} is '${t.status}': only draft or in-preparation tenders can be sent for approval.`);
    const after = one<{ status: string }>("SELECT status FROM tenders WHERE id = ?", tid)!;
    return { ok: true, message: after.status === "approved" ? "No approval level applied: the tender is approved." : "Submitted: waiting for approval.", id: tid, code: t.code, status: after.status, approval: latestRequest("tender_submission", tid), url: link(ctx, `/tenders/${tid}?tab=approvals`) };
  },
};

const decideApproval: Tool = {
  name: "decide_approval", title: "Approve, reject or return an approval", readOnly: false, destructive: true,
  description: "Decide the pending approval task of the key's user on an approval request (find it with list_records approvals_pending, or the approval.request_id returned by a submit tool). decision: approve, reject or return (reject / return need a comment). A super administrator may decide on behalf of the assigned approver. DECISION: confirm with the user before calling it. Approving the last level triggers the document's follow-up (tender approved, project created from a won tender, invoice approved, payment posted, supplier tender published or awarded). Returns { ok, request_status, document_type, document_id, next } where next shows the new state or the next approver.",
  inputSchema: schema({ request_id: S.int("Approval request id"), decision: S.enum("Decision", ["approve", "reject", "return"]), comment: S.str("Comment (required for reject / return)") }, ["request_id", "decision"]),
  async run(a, ctx) {
    const rid = reqNum(a, "request_id");
    const req = one<{ id: number; status: string; entity_id: number; document_type: ApprovalDocType; document_id: number }>("SELECT id, status, entity_id, document_type, document_id FROM approval_requests WHERE id = ?", rid);
    if (!req) throw new ToolError("Approval request not found.");
    assertCountry(ctx, req.entity_id, "Approval request");
    if (req.status !== "pending") throw new ToolError(`The request is already ${req.status}.`);
    const tasks = all<{ id: number; assignee_user_id: number }>("SELECT id, assignee_user_id FROM approval_tasks WHERE request_id = ? AND status = 'pending' ORDER BY id", rid);
    const mine = tasks.find((t) => t.assignee_user_id === ctx.user.id) ?? (ctx.user.isSuperAdmin ? tasks[0] : undefined);
    if (!mine) throw new ToolError(`No pending task of this request is assigned to ${ctx.user.name}. Waiting for: ${tasks.map((t) => one<{ name: string }>("SELECT name FROM users WHERE id = ?", t.assignee_user_id)?.name).join(", ") || "nobody"}.`);
    const r = await act("approvals.decideTaskAction", { task_id: mine.id, decision: a.decision, comment: optStr(a, "comment") }, ctx);
    const after = one<{ status: string }>("SELECT status FROM approval_requests WHERE id = ?", rid)!;
    const extra: Row = {};
    if (req.document_type === "tender_award" && after.status === "approved") { const p = one<{ project_id: number | null }>("SELECT project_id FROM tenders WHERE id = ?", req.document_id); if (p?.project_id) { extra.project_id = p.project_id; extra.project_url = link(ctx, `/projects/${p.project_id}`); } }
    return { ...r, ok: true, message: `Decision '${a.decision}' recorded.`, request_id: rid, request_status: after.status, document_type: req.document_type, document_id: req.document_id, next: latestRequest(req.document_type, req.document_id), ...extra };
  },
};

const submitToClient: Tool = {
  name: "submit_tender_to_client", title: "Mark an approved tender as submitted to the client", readOnly: false,
  description: "After the tender is approved, record that the bid was submitted to the client (status approved -> submitted). Required before mark_tender_won / mark_tender_lost. Input: tender_id. Returns { ok, status, url }.",
  inputSchema: schema({ tender_id: S.int("Tender id") }, ["tender_id"]),
  async run(a, ctx) {
    const tid = reqNum(a, "tender_id");
    const r = await act("tenders.transitionTender", { id: tid, to: "submitted" }, ctx);
    const t = one<{ status: string; code: string }>("SELECT status, code FROM tenders WHERE id = ?", tid);
    return { ...r, message: "Tender recorded as submitted to the client.", id: tid, code: t?.code, status: t?.status, url: link(ctx, `/tenders/${tid}`) };
  },
};

const markWon: Tool = {
  name: "mark_tender_won", title: "Mark a tender won", readOnly: false,
  description: "Record that the tender was awarded to us. The tender must be submitted or in negotiation. It raises the tender-award approval; when the last level approves (decide_approval) the PROJECT is created from the tender automatically (code PRJ-...), and the tender status becomes won. With no workflow the project is created at once. Input: tender_id, won_value (final contract value), award_date, start_date, end_date, manager_id (project manager user id: always set it, project-level approvals such as subcontract awards go to the project manager). Confirm the value with the user first. Returns { ok, approval, project_id, project_url } (project_id only when it already exists).",
  inputSchema: schema({ tender_id: S.int("Tender id"), won_value: S.num("Final contract value", { exclusiveMinimum: 0 }), award_date: S.date("Award date (default today)"), start_date: S.date("Planned project start"), end_date: S.date("Planned project end"), manager_id: S.int("Project manager user id") }, ["tender_id", "won_value"]),
  async run(a, ctx) {
    const tid = reqNum(a, "tender_id");
    const r = await act("tenders.markWon", { id: tid, ...take(a, ["won_value", "award_date", "start_date", "end_date", "manager_id"]) }, ctx);
    const t = one<{ status: string; code: string; project_id: number | null }>("SELECT status, code, project_id FROM tenders WHERE id = ?", tid);
    return { ...r, message: t?.project_id ? "Tender won: the project was created." : "Award submitted for approval: the project is created when it is approved.", id: tid, code: t?.code, status: t?.status, approval: latestRequest("tender_award", tid), project_id: t?.project_id ?? undefined, project_url: t?.project_id ? link(ctx, `/projects/${t.project_id}`) : undefined, url: link(ctx, `/tenders/${tid}`) };
  },
};

const markLost: Tool = {
  name: "mark_tender_lost", title: "Mark a tender lost", readOnly: false, destructive: true,
  description: "Record that the tender was lost (it must be submitted or in negotiation); this opens a loss analysis. Confirm with the user first: it ends the tender. Input: tender_id, primary_reason (price, technical, timeline, experience, compliance, relationship, scope, other), winner_name, winner_price, client_feedback, decided_at. Returns { ok, loss_analysis_id, url }.",
  inputSchema: schema({ tender_id: S.int("Tender id"), primary_reason: S.enum("Main reason", keys("lossReason")), winner_name: S.str("Who won"), winner_price: S.num("Winning price"), client_feedback: S.str("Client feedback"), decided_at: S.date("Decision date") }, ["tender_id", "primary_reason"]),
  async run(a, ctx) {
    const tid = reqNum(a, "tender_id");
    const r = await act("tenders.markLost", { id: tid, ...take(a, ["primary_reason", "winner_name", "winner_price", "client_feedback", "decided_at"]) }, ctx);
    return { ...r, message: "Tender marked lost; a loss analysis was opened.", tender_id: tid, loss_analysis_id: r.id, id: tid };
  },
};

/* ------------------------------------------------------------------ projects, stages, subcontracts, progress, invoices */

const STAGE_PROPS = {
  project_id: S.int("Project id"), name: S.str("Stage name"), code: S.str("Stage code, e.g. S1"), description: S.str("Description"), planned_quantity: S.num("Planned quantity"), quantity_unit: S.str("Unit (km, m, nos, ...)"),
  chainage_from: S.num("Chainage from (km)"), chainage_to: S.num("Chainage to (km)"), planned_start: S.date("Planned start"), planned_end: S.date("Planned end"), budget_amount: S.num("Stage budget"), weight_pct: S.num("Weight % in the project"),
  status: S.enum("Status (default not_started)", keys("stageStatus")),
};
const addStage: Tool = {
  name: "add_project_stage", title: "Add a project stage", readOnly: false,
  description: "Add a stage (work package, for example a route section) to a project. Input: project_id and name (required); code, description, planned_quantity + quantity_unit, chainage_from / chainage_to, planned_start / planned_end, budget_amount, weight_pct, status optional. Returns { ok, id (stage id), project_id, url }. Stages are what subcontractors are assigned to and what progress is reported against.",
  inputSchema: schema(STAGE_PROPS, ["project_id", "name"]),
  async run(a, ctx) {
    const pid = reqNum(a, "project_id");
    const r = await act("projects.saveStage", take(a, Object.keys(STAGE_PROPS)), ctx);
    const s = one<{ id: number; code: string | null }>("SELECT id, code FROM stages WHERE project_id = ? AND name = ? ORDER BY id DESC LIMIT 1", pid, String(a.name).trim());
    return { ...r, message: `Stage added to the project.`, id: s?.id, code: s?.code ?? undefined, project_id: pid, url: link(ctx, `/projects/${pid}?tab=stages`) };
  },
};

const ASSIGN_PROPS = {
  project_id: S.int("Project id"), subcontractor_id: S.int("Approved subcontractor id (same country as the project)"), stage_id: S.int("Stage id the work belongs to"), scope: S.str("Scope of work"),
  contract_value: S.num("Contract value (or give quantity x unit_rate)"), quantity: S.num("Contract quantity"), quantity_unit: S.str("Quantity unit"), unit_rate: S.num("Rate per unit"),
  start_date: S.date("Start date"), end_date: S.date("End date"), payment_terms: S.str("Payment terms"), advance_pct: S.num("Advance payment %", { minimum: 0, maximum: 100 }), retention_pct: S.num("Retention %", { minimum: 0, maximum: 100 }),
  payment_days: S.int("Payment days (default 30)"), activate: S.bool("true (default) = submit the subcontract for award approval; false = keep it as a draft"),
};
const assignDirectly: Tool = {
  name: "assign_subcontractor_directly", title: "Assign a subcontractor directly", readOnly: false,
  description: "Award work on a project to a subcontractor WITHOUT a supplier tender (direct assignment). Creates a subcontract (code like SC-...) with the contract value (or quantity x unit_rate), dates and payment terms; unless activate is false it is submitted to the subcontract-award approval and becomes active when approved (decide_approval). Input: project_id, subcontractor_id (required); stage_id, scope, contract_value | quantity + unit_rate, start_date, end_date, payment_terms, advance_pct, retention_pct, payment_days. The subcontractor must be approved and in the project's country. Confirm value and supplier with the user first. Returns { ok, id (subcontract id), code, status, approval, url }.",
  inputSchema: schema(ASSIGN_PROPS, ["project_id", "subcontractor_id"]),
  async run(a, ctx) {
    const pid = reqNum(a, "project_id"), sid = reqNum(a, "subcontractor_id");
    const fields = take(a, Object.keys(ASSIGN_PROPS).filter((k) => k !== "activate"));
    fields.status = a.activate === false ? "draft" : "active";
    const r = await act("projects.saveAssignment", fields, ctx);
    const row = one<{ id: number; code: string; status: string }>("SELECT id, code, status FROM assignments WHERE project_id = ? AND subcontractor_id = ? ORDER BY id DESC LIMIT 1", pid, sid);
    return { ...r, message: "Subcontract created.", id: row?.id, code: row?.code, status: row?.status, approval: row ? latestRequest("subcontract_award", row.id) : null, url: link(ctx, `/projects/${pid}?tab=subcontracts`) };
  },
};

const PROGRESS_PROPS = {
  project_id: S.int("Project id"), assignment_id: S.int("Subcontract id (or give stage_id)"), stage_id: S.int("Stage id (or give assignment_id)"), report_date: S.date("Report date (default today)"),
  quantity_done: S.num("Quantity done in this period", { minimum: 0 }), work_done: S.str("Work done"), issues: S.str("Issues on site"), delay_days: S.num("Delay days in this period"), delay_cause: S.str("Delay cause"),
  delay_responsibility: S.enum("Who is responsible for the delay (default none)", keys("responsibility")),
};
const addProgress: Tool = {
  name: "add_progress_report", title: "Add a progress report", readOnly: false,
  description: "Record an internal progress report on a project (it is created already verified, and moves the stage / subcontract percentage). Input: project_id, quantity_done, and assignment_id or stage_id; report_date, work_done, issues, delay_days, delay_cause, delay_responsibility optional. Returns { ok, id (report id), project_id, url }. Subcontractors normally submit these themselves in their portal; verify_progress_report verifies those.",
  inputSchema: schema(PROGRESS_PROPS, ["project_id", "quantity_done"]),
  async run(a, ctx) {
    const pid = reqNum(a, "project_id");
    const r = await act("projects.addProgressReport", take(a, Object.keys(PROGRESS_PROPS)), ctx);
    const row = one<{ id: number }>("SELECT id FROM progress_reports WHERE project_id = ? ORDER BY id DESC LIMIT 1", pid);
    return { ...r, message: "Progress report recorded.", id: row?.id, project_id: pid, url: link(ctx, `/projects/${pid}?tab=progress`) };
  },
};

const verifyProgress: Tool = {
  name: "verify_progress_report", title: "Verify a progress report", readOnly: false,
  description: "Verify a progress report submitted by a subcontractor (find them with list_records progress_reports, status submitted), so it counts in the project's progress and cost. Input: report_id. Returns { ok, id, url }.",
  inputSchema: schema({ report_id: S.int("Progress report id") }, ["report_id"]),
  async run(a, ctx) {
    const id = reqNum(a, "report_id");
    const r = await act("projects.verifyProgressReport", { id }, ctx);
    const row = one<{ project_id: number }>("SELECT project_id FROM progress_reports WHERE id = ?", id);
    return { ...r, message: "Progress report verified.", id, url: row ? link(ctx, `/projects/${row.project_id}?tab=progress`) : undefined };
  },
};

const recordInvoice: Tool = {
  name: "record_subcontractor_invoice", title: "Record a subcontractor invoice", readOnly: false,
  description: "Record an invoice claimed by a subcontractor against one of its subcontracts (status submitted), when it arrived outside the supplier portal. Input: project_id, assignment_id, claimed_amount (gross, VAT included); invoice_no, invoice_date, period_from, period_to, notes optional. Files cannot be attached. Returns { ok, id (invoice id), code (invoice no), url }. Next: certify_invoice.",
  inputSchema: schema({ project_id: S.int("Project id"), assignment_id: S.int("Subcontract id"), claimed_amount: S.num("Claimed amount incl. VAT", { exclusiveMinimum: 0 }), invoice_no: S.str("Invoice number (generated when empty)"), invoice_date: S.date("Invoice date"), period_from: S.date("Period from"), period_to: S.date("Period to"), notes: S.str("Notes") }, ["project_id", "assignment_id", "claimed_amount"]),
  async run(a, ctx) {
    const aid = reqNum(a, "assignment_id");
    const r = await act("projects.createInvoice", take(a, ["project_id", "assignment_id", "claimed_amount", "invoice_no", "invoice_date", "period_from", "period_to", "notes"]), ctx);
    const row = one<{ id: number; invoice_no: string }>("SELECT id, invoice_no FROM sub_invoices WHERE assignment_id = ? ORDER BY id DESC LIMIT 1", aid);
    return { ...r, message: "Invoice recorded (submitted).", id: row?.id, code: row?.invoice_no, url: row ? link(ctx, `/invoices/${row.id}`) : undefined };
  },
};

const certifyInvoice: Tool = {
  name: "certify_invoice", title: "Certify an invoice", readOnly: false,
  description: "Certify a submitted / under-review subcontractor invoice: the certified amount (gross, incl. VAT; default = the claimed amount, never above it) is what will be paid, less retention and advance recovery computed from the subcontract. It then raises the invoice approval (decide_approval) and becomes 'approved' when approved. Input: invoice_id, optional certified_amount. Returns { ok, status, certified_amount, net_payable, approval, url }.",
  inputSchema: schema({ invoice_id: S.int("Invoice id"), certified_amount: S.num("Certified amount (gross)", { minimum: 0 }) }, ["invoice_id"]),
  async run(a, ctx) {
    const id = reqNum(a, "invoice_id");
    const r = await act("projects.certifyInvoice", { id, ...take(a, ["certified_amount"]) }, ctx);
    const i = one<{ status: string; certified_amount: number; net_payable: number; invoice_no: string }>("SELECT status, certified_amount, net_payable, invoice_no FROM sub_invoices WHERE id = ?", id);
    return { ...r, message: "Invoice certified.", id, code: i?.invoice_no, status: i?.status, certified_amount: i?.certified_amount, net_payable: i?.net_payable, approval: latestRequest("sub_invoice", id), url: link(ctx, `/invoices/${id}`) };
  },
};

const approveInvoice: Tool = {
  name: "approve_invoice", title: "Request approval of a certified invoice", readOnly: false, destructive: true,
  description: "Request the approval of a CERTIFIED invoice (status certified, no approval pending yet: certifying normally raises it already, so use this only after a rejection or when none is pending). The approvers then decide through decide_approval. Confirm with the user first. Input: invoice_id. Returns { ok, status, approval, url }.",
  inputSchema: schema({ invoice_id: S.int("Invoice id") }, ["invoice_id"]),
  async run(a, ctx) {
    const id = reqNum(a, "invoice_id");
    const r = await act("projects.approveInvoice", { id }, ctx);
    const i = one<{ status: string; invoice_no: string }>("SELECT status, invoice_no FROM sub_invoices WHERE id = ?", id);
    return { ...r, message: "Approval requested.", id, code: i?.invoice_no, status: i?.status, approval: latestRequest("sub_invoice", id), url: link(ctx, `/invoices/${id}`) };
  },
};

const markPaid: Tool = {
  name: "mark_invoice_paid", title: "Pay an approved invoice", readOnly: false, destructive: true,
  description: "MONEY. Request the payment of an APPROVED invoice: it raises the payment approval, and the invoice becomes 'paid' (and the payment is recorded) when that approval completes (decide_approval). Always confirm the invoice and amount with the user before calling. Input: invoice_id; optional paid_amount (default = net payable), paid_date, payment_method (default Bank transfer), payment_ref. Returns { ok, approval (request_id to decide), status, url }.",
  inputSchema: schema({ invoice_id: S.int("Invoice id"), paid_amount: S.num("Amount paid (default net payable)", { exclusiveMinimum: 0 }), paid_date: S.date("Payment date (default today)"), payment_method: S.str("Method, e.g. Bank transfer"), payment_ref: S.str("Bank reference") }, ["invoice_id"]),
  async run(a, ctx) {
    const id = reqNum(a, "invoice_id");
    const r = await act("projects.payInvoice", { id, ...take(a, ["paid_amount", "paid_date", "payment_method", "payment_ref"]) }, ctx);
    const i = one<{ status: string; invoice_no: string; net_payable: number }>("SELECT status, invoice_no, net_payable FROM sub_invoices WHERE id = ?", id);
    return { ...r, message: i?.status === "paid" ? "Invoice paid." : "Payment submitted for approval.", id, code: i?.invoice_no, status: i?.status, net_payable: i?.net_payable, approval: latestRequest("invoice_payment", id), url: link(ctx, `/invoices/${id}`) };
  },
};

const issueCertificate: Tool = {
  name: "issue_completion_certificate", title: "Issue a completion certificate", readOnly: false,
  description: "Issue a completion certificate for a subcontract. Either pass certificate_id of an existing draft certificate, or create and issue one: project_id, assignment_id, cert_type (partial, substantial, final, taking_over), percent / quantity, remarks, cert_date. Issuing raises the certificate-issue approval (decide_approval) unless no workflow applies. Returns { ok, id, code (certificate no), approval, url }.",
  inputSchema: schema({ certificate_id: S.int("Existing certificate id to issue"), project_id: S.int("Project id (to create one)"), assignment_id: S.int("Subcontract id (to create one)"), cert_type: S.enum("Certificate type", keys("certType")), percent: S.num("% of the subcontract completed"), quantity: S.num("Quantity completed"), remarks: S.str("Remarks"), cert_date: S.date("Certificate date"), cert_no: S.str("Certificate number (generated when empty)") }),
  async run(a, ctx) {
    const cid = optNum(a, "certificate_id");
    if (cid !== undefined) {
      const r = await act("projects.issueCertificate", { id: cid }, ctx);
      const c = one<{ cert_no: string | null; status: string; project_id: number }>("SELECT cert_no, status, project_id FROM completion_certificates WHERE id = ?", cid);
      return { ...r, message: "Certificate submitted for issue.", id: cid, code: c?.cert_no ?? undefined, status: c?.status, approval: latestRequest("completion_certificate", cid), url: c ? link(ctx, `/projects/${c.project_id}?tab=certificates`) : undefined };
    }
    const pid = reqNum(a, "project_id"), aid = reqNum(a, "assignment_id");
    const r = await act("projects.saveCertificate", { ...take(a, ["project_id", "assignment_id", "cert_type", "percent", "quantity", "remarks", "cert_date", "cert_no"]), issue_now: true }, ctx);
    const c = one<{ id: number; cert_no: string | null; status: string }>("SELECT id, cert_no, status FROM completion_certificates WHERE assignment_id = ? ORDER BY id DESC LIMIT 1", aid);
    return { ...r, message: "Certificate created and submitted for issue.", id: c?.id, code: c?.cert_no ?? undefined, status: c?.status, approval: c ? latestRequest("completion_certificate", c.id) : null, url: link(ctx, `/projects/${pid}?tab=certificates`) };
  },
};

/* ------------------------------------------------------------------ supplier tendering (RFx) */

const createSupplierTender: Tool = {
  name: "create_supplier_tender", title: "Create a supplier tender", readOnly: false,
  description: "Start a supplier tender (RFx: invite subcontractors to bid) for work on a project, as an alternative to assign_subcontractor_directly. Creates a DRAFT with the template's evaluation steps and requirements. Input: project_id, title, scope_kind (project = whole project, subproject, stages = the stage_ids given), stage_ids, description, category_id (supplier category), template_id, procedure (open | selective). Returns { ok, id (rfx id), code, url }. A draft still needs its dates, BOQ, terms, board and invitees before publishing: set them with run_action (procurement.saveRfxDates, saveRfxBoq, saveRfxTerms, saveRfxCommittee, saveRfxInvitees; describe_action shows the fields), then submit_supplier_tender_for_approval.",
  inputSchema: schema({ project_id: S.int("Project id"), title: S.str("Tender title"), scope_kind: S.enum("Scope", ["project", "subproject", "stages"]), stage_ids: S.arr("Stage ids when scope_kind = stages", { type: "integer" }), description: S.str("Scope description"), category_id: S.int("Supplier category id"), template_id: S.int("Tender template id"), procedure: S.enum("Procedure", ["open", "selective"]) }, ["project_id", "title", "scope_kind"]),
  async run(a, ctx) {
    const r = await act("procurement.createRfxAction", { ...take(a, ["project_id", "title", "scope_kind", "description", "category_id", "template_id", "procedure"]), stage: a.stage_ids }, ctx);
    return { ...r, message: "Supplier tender drafted. Complete dates, BOQ, terms, board and invitees before submitting it for approval.", url: r.id ? link(ctx, `/procurement/${r.id}/edit`) : r.url };
  },
};

const rfxLink = (ctx: ToolCtx, id: number) => link(ctx, `/procurement/${id}`);
const rfxState = (id: number) => one<{ status: string; code: string }>("SELECT status, code FROM rfx_tenders WHERE id = ?", id);
const rfxGuard = (id: number, ctx: ToolCtx) => { const r = one<{ entity_id: number }>("SELECT entity_id FROM rfx_tenders WHERE id = ?", id); if (!r) throw new ToolError("Supplier tender not found."); assertCountry(ctx, r.entity_id, "Supplier tender"); };

const submitSupplierTender: Tool = {
  name: "submit_supplier_tender_for_approval", title: "Submit a supplier tender for publication approval", readOnly: false,
  description: "Submit a complete DRAFT supplier tender for its publication approval (status draft -> pending approval); it is published to the invited / eligible suppliers when approved (decide_approval, or immediately when no workflow applies). Fails with the first blocker (missing dates, BOQ, board, invitees...). Input: rfx_id, optional note. Returns { ok, status, approval, url }.",
  inputSchema: schema({ rfx_id: S.int("Supplier tender id"), note: S.str("Note to the approvers") }, ["rfx_id"]),
  async run(a, ctx) {
    const id = reqNum(a, "rfx_id"); rfxGuard(id, ctx);
    const r = await act("procurement.submitPublish", { id, ...take(a, ["note"]) }, ctx);
    return { ...r, id, code: rfxState(id)?.code, status: rfxState(id)?.status, approval: latestRequest("rfx_publish", id), url: rfxLink(ctx, id) };
  },
};

const closeAndOpenBids: Tool = {
  name: "close_and_open_bids", title: "Close bidding and record the bid opening", readOnly: false, destructive: true,
  description: "Close bidding on a PUBLISHED supplier tender now (if it is still open) and record the tender-board opening of the received bids, which reveals the bidders (and prices, for a single-envelope tender). Irreversible and it ends the sealed period: confirm with the user first. Input: rfx_id; optional attendee_user_ids (default: the key's user), observers, minutes. For a two-envelope tender this opens the technical envelope; the commercial opening happens later in the evaluation (run_action procurement.recordOpeningAction kind=commercial_opening). Returns { ok, status, bids: [...] as visible after the opening }.",
  inputSchema: schema({ rfx_id: S.int("Supplier tender id"), attendee_user_ids: S.arr("Board members present (user ids)", { type: "integer" }), observers: S.str("Observers present"), minutes: S.str("Minutes of the opening") }, ["rfx_id"]),
  async run(a, ctx) {
    const id = reqNum(a, "rfx_id"); rfxGuard(id, ctx);
    let st = rfxState(id)!;
    if (st.status === "published") { await act("procurement.closeBiddingAction", { id }, ctx); st = rfxState(id)!; }
    if (st.status !== "closed") throw new ToolError(`The tender is '${st.status}': bidding must be closed to record the opening.`);
    const two = one<{ evaluation_method: string }>("SELECT evaluation_method FROM rfx_tenders WHERE id = ?", id)?.evaluation_method === "two_envelope_weighted";
    const r = await act("procurement.recordOpeningAction", { id, kind: two ? "tech_opening" : "opening", at: new Date().toISOString().slice(0, 16), attendee: (Array.isArray(a.attendee_user_ids) && a.attendee_user_ids.length ? a.attendee_user_ids : [ctx.user.id]), ...take(a, ["observers", "minutes"]) }, ctx);
    return { ...r, message: "Bidding closed and the opening recorded.", id, code: st.code, status: rfxState(id)?.status, url: rfxLink(ctx, id) };
  },
};

const startEvaluation: Tool = {
  name: "start_evaluation", title: "Start the bid evaluation", readOnly: false,
  description: "Start the evaluation of a supplier tender after the opening (status opening -> evaluation). The board then scores the bids (score_bid). Input: rfx_id. Returns { ok, status, url }.",
  inputSchema: schema({ rfx_id: S.int("Supplier tender id") }, ["rfx_id"]),
  async run(a, ctx) {
    const id = reqNum(a, "rfx_id"); rfxGuard(id, ctx);
    const r = await act("procurement.startEvaluationAction", { id }, ctx);
    return { ...r, id, code: rfxState(id)?.code, status: rfxState(id)?.status, url: rfxLink(ctx, id) };
  },
};

const scoreBid: Tool = {
  name: "score_bid", title: "Score a bid", readOnly: false,
  description: "Save the key's user's scores for one bid in one evaluation step (the user must be a board member). Get step_id and the criterion ids / max scores from get_record rfx_tenders (steps[].criteria) and bid_id from bids. Input: rfx_id, bid_id, step_id, scores = [{ criterion_id, score, comment? }]. Returns { ok, saved }.",
  inputSchema: schema({ rfx_id: S.int("Supplier tender id"), bid_id: S.int("Bid id"), step_id: S.int("Evaluation step id"), scores: S.arr("One entry per criterion", { type: "object", properties: { criterion_id: { type: "integer" }, score: { type: "number" }, comment: { type: "string" } }, required: ["criterion_id", "score"] }) }, ["rfx_id", "bid_id", "step_id", "scores"]),
  async run(a, ctx) {
    const id = reqNum(a, "rfx_id"); rfxGuard(id, ctx);
    const fields: A = { id, bid_id: a.bid_id, step_id: a.step_id };
    for (const s of a.scores as Row[]) { fields[`score_${s.criterion_id}`] = s.score; if (s.comment) fields[`comment_${s.criterion_id}`] = s.comment; }
    const r = await act("procurement.saveScoresAction", fields, ctx);
    return { ...r, id, saved: (a.scores as unknown[]).length, url: rfxLink(ctx, id) };
  },
};

const recommendAward: Tool = {
  name: "recommend_award", title: "Recommend a bid for award", readOnly: false,
  description: "Record the evaluation board's recommendation of one bid for award (after scoring). Input: rfx_id, bid_id, justification, optional value (the award value, default = the bid total). Board members then sign off (run_action procurement.signOffAction) and award_supplier_tender submits it for approval. Returns { ok, status, url }.",
  inputSchema: schema({ rfx_id: S.int("Supplier tender id"), bid_id: S.int("Bid id to recommend"), justification: S.str("Why this bid"), value: S.num("Award value") }, ["rfx_id", "bid_id", "justification"]),
  async run(a, ctx) {
    const id = reqNum(a, "rfx_id"); rfxGuard(id, ctx);
    const r = await act("procurement.recommendAction", { id, ...take(a, ["bid_id", "justification", "value"]) }, ctx);
    return { ...r, id, code: rfxState(id)?.code, status: rfxState(id)?.status, url: rfxLink(ctx, id) };
  },
};

const awardTender: Tool = {
  name: "award_supplier_tender", title: "Submit the award of a supplier tender for approval", readOnly: false, destructive: true,
  description: "COMMITMENT. Submit the recommended bid for award approval (status recommended -> award pending). When the approval completes (decide_approval) the tender is awarded, the subcontract is created and the bidders are notified. Fails with the first blocker (sign-offs, compliance, conflicts of interest). Confirm with the user first. Input: rfx_id, optional note. Returns { ok, status, approval, url }.",
  inputSchema: schema({ rfx_id: S.int("Supplier tender id"), note: S.str("Note to the approvers") }, ["rfx_id"]),
  async run(a, ctx) {
    const id = reqNum(a, "rfx_id"); rfxGuard(id, ctx);
    const r = await act("procurement.submitAwardAction", { id, ...take(a, ["note"]) }, ctx);
    return { ...r, id, code: rfxState(id)?.code, status: rfxState(id)?.status, approval: latestRequest("rfx_award", id), url: rfxLink(ctx, id) };
  },
};

/* ------------------------------------------------------------------ users, suppliers, portals */

const createUser: Tool = {
  name: "create_user", title: "Create a user", readOnly: false,
  description: "Create an app user (needs the users permission). Input: name, email (the login), role_code (e.g. estimator, project_manager, finance, viewer - see list_records users or ask the user) or role_id; optional department_id, job_title, phone, manager_id, countries (codes like [\"AE\",\"OM\"], default = the active country). A temporary password is generated and returned ONCE: pass it to the user, who must change it at first sign-in. Only a super admin can create admins / super admins. Returns { ok, id, email, temporary_password, url }.",
  inputSchema: schema({ name: S.str("Full name"), email: S.str("Email address (login id)"), role_code: S.str("Role code, e.g. estimator"), role_id: S.int("Role id (alternative to role_code)"), department_id: S.int("Department id"), job_title: S.str("Job title"), phone: S.str("Phone"), manager_id: S.int("Manager user id"), countries: S.arr("Country codes the user may work in", { type: "string" }) }, ["name", "email"]),
  async run(a, ctx) {
    let roleId = optNum(a, "role_id");
    if (roleId === undefined) {
      const code = optStr(a, "role_code");
      if (!code) throw new ToolError("Give role_code or role_id.");
      const role = one<{ id: number }>("SELECT id FROM roles WHERE lower(code) = lower(?) OR lower(name) = lower(?)", code, code);
      if (!role) throw new ToolError(`Unknown role '${code}'. Roles: ${all<{ code: string }>("SELECT code FROM roles ORDER BY code").map((r) => r.code).join(", ")}.`);
      roleId = role.id;
    }
    const ents = (Array.isArray(a.countries) && a.countries.length ? (a.countries as string[]) : [ctx.entity.code]).map((c) => { const e = getEntityByCode(c); if (!e) throw new ToolError(`Unknown country '${c}'.`); return e.id; });
    const r = await act("admin.createUserAction", { ...take(a, ["name", "email", "department_id", "job_title", "phone", "manager_id"]), role_id: roleId, entity_ids: ents.map(String), default_entity_id: ents[0], generate: true }, ctx);
    const d = (r.data ?? {}) as { tempPassword?: string; email?: string };
    const u = one<{ id: number }>("SELECT id FROM users WHERE lower(email) = lower(?)", String(a.email).trim());
    return { ok: true, message: r.message ?? "User created.", id: u?.id, code: String(a.email).toLowerCase(), email: d.email ?? String(a.email).toLowerCase(), temporary_password: d.tempPassword, note: "Shown once. The user must choose a new password at first sign-in.", url: u ? link(ctx, `/admin/users/${u.id}`) : undefined };
  },
};

const SUB_PROPS = {
  name: S.str("Company name"), trade: S.str("Trade, e.g. HDD / cable laying"), categories: S.str("Categories (free text)"), contact_person: S.str("Contact person"), email: S.str("Email"), phone: S.str("Phone"), address: S.str("Address"),
  trade_license_no: S.str("Trade licence number"), trade_license_expiry: S.date("Trade licence expiry"), tax_no: S.str("Tax / TRN number"), bank_name: S.str("Bank"), iban: S.str("IBAN"), rating: S.num("Rating 0-5", { minimum: 0, maximum: 5 }), notes: S.str("Notes"),
};
const createSubcontractor: Tool = {
  name: "create_subcontractor", title: "Create a subcontractor", readOnly: false,
  description: "Add a subcontractor / supplier to the ACTIVE country; it starts in onboarding (checklist, documents, approval) and cannot be assigned work until approved. Input: name (required) plus optional trade, contact person, email, phone, address, trade licence no + expiry, tax no, bank, IBAN, rating, notes. Returns { ok, id, code (SUB-...), url }. Suppliers who register themselves through the public form are reviewed with approve_supplier_registration instead.",
  inputSchema: schema(SUB_PROPS, ["name"]),
  async run(a, ctx) {
    const r = await act("subcontractors.createSubcontractor", take(a, Object.keys(SUB_PROPS)), ctx);
    return { ...r, message: `Subcontractor created in ${ctx.entity.country} (onboarding).`, url: r.id ? link(ctx, `/subcontractors/${r.id}?tab=onboarding`) : undefined, country: ctx.entity.code };
  },
};

const approveRegistration: Tool = {
  name: "approve_supplier_registration", title: "Approve a supplier registration", readOnly: false, destructive: true,
  description: "Approve a supplier's self-registration that is UNDER REVIEW (start_registration_review through run_action supplierReview.startRegistrationReview first): choose the approved categories (default: all the categories they requested), the prequalification grade A, B or C, and the validity date (default one year). Raises the onboarding approval when a workflow applies. Confirm with the user first. Input: subcontractor_id, grade, optional category_ids, valid_until, note. Returns { ok, approval, url }.",
  inputSchema: schema({ subcontractor_id: S.int("Supplier id"), grade: S.enum("Prequalification grade", ["A", "B", "C"]), category_ids: S.arr("Approved supplier category ids (default: all requested)", { type: "integer" }), valid_until: S.date("Approval valid until"), note: S.str("Note") }, ["subcontractor_id", "grade"]),
  async run(a, ctx) {
    const id = reqNum(a, "subcontractor_id");
    const s = one<{ entity_id: number }>("SELECT entity_id FROM subcontractors WHERE id = ?", id);
    if (!s) throw new ToolError("Supplier not found.");
    assertCountry(ctx, s.entity_id, "Supplier");
    const cats = Array.isArray(a.category_ids) && a.category_ids.length ? (a.category_ids as number[]) : getCategories(getDb(), id).filter((c) => c.status !== "declined").map((c) => c.category_id);
    const r = await act("supplierReview.approveRegistration", { id, category: cats.map(String), grade: a.grade, ...take(a, ["valid_until", "note"]) }, ctx);
    return { ...r, id, approval: latestRequest("subcontractor_onboarding", id), url: link(ctx, `/subcontractors/${id}/registration`) };
  },
};

const PORTAL_COMMON = { name: S.str("Full name"), email: S.str("Email (login)"), phone: S.str("Phone"), job_title: S.str("Job title"), password: S.str("Initial password (generated and returned once when omitted)") };
const createClientPortalUser: Tool = {
  name: "create_client_portal_user", title: "Create a client portal user", readOnly: false,
  description: "Give a client contact access to the client portal (read-only dashboards of the client's projects). The client needs at least one project. Input: client_id, name, email, role (admin = also sees the team list, viewer); optional phone, job_title, password. A temporary password is generated and returned ONCE when none is given. Returns { ok, credentials: { email, password, portal_address }, url }.",
  inputSchema: schema({ client_id: S.int("Client id"), ...PORTAL_COMMON, role: S.enum("Portal role", ["admin", "viewer"]) }, ["client_id", "name", "email", "role"]),
  async run(a, ctx) {
    const gen = !optStr(a, "password");
    const r = await act("clientPortalAdmin.createClientUser", { ...take(a, ["client_id", "name", "email", "role", "phone", "job_title"]), password: gen ? generateTempPassword() : a.password, must_change: gen, scope_mode: "all" }, ctx);
    const c = ((r.data ?? {}) as { credentials?: { email: string; password: string; slug: string } }).credentials;
    return { ok: true, message: "Client portal user created.", credentials: c ? { email: c.email, password: c.password, portal_address: link(ctx, `/c/${c.slug}`) } : undefined, note: gen ? "Temporary password: shown once, the user must change it." : undefined, url: link(ctx, `/clients/${a.client_id}`) };
  },
};

const createSupplierPortalUser: Tool = {
  name: "create_supplier_portal_user", title: "Create a supplier portal user", readOnly: false,
  description: "Give a subcontractor's staff access to the supplier portal (progress, invoices, tenders, documents). Input: subcontractor_id, name, email, portal_role (owner, manager, tendering, site, accounts, viewer); optional phone, job_title, password. A temporary password is generated and returned ONCE when none is given. Returns { ok, credentials: { email, password, portal_address }, url }.",
  inputSchema: schema({ subcontractor_id: S.int("Subcontractor id"), ...PORTAL_COMMON, portal_role: S.enum("Portal role", ["owner", "manager", "tendering", "site", "accounts", "viewer"]) }, ["subcontractor_id", "name", "email", "portal_role"]),
  async run(a, ctx) {
    const gen = !optStr(a, "password");
    const r = await act("portalAdmin.createPortalUser", { ...take(a, ["subcontractor_id", "name", "email", "portal_role", "phone", "job_title"]), password: gen ? generateTempPassword() : a.password, must_change: gen, scope_mode: "all" }, ctx);
    const c = ((r.data ?? {}) as { credentials?: { email: string; password: string; slug: string; name: string } }).credentials;
    return { ok: true, message: "Supplier portal user created.", credentials: c ? { name: c.name, email: c.email, password: c.password, portal_address: link(ctx, `/p/${c.slug}`) } : undefined, note: gen ? "Temporary password: shown once, the user must change it." : undefined, url: link(ctx, `/subcontractors/${a.subcontractor_id}`) };
  },
};

export const WRITE_TOOLS: Tool[] = [
  createClient, createTenderTool, updateTender, addBudgetLine, completeSections, submitTenderForApproval, decideApproval, submitToClient, markWon, markLost,
  addStage, assignDirectly, addProgress, verifyProgress, recordInvoice, certifyInvoice, approveInvoice, markPaid, issueCertificate,
  createSupplierTender, submitSupplierTender, closeAndOpenBids, startEvaluation, scoreBid, recommendAward, awardTender,
  createUser, createSubcontractor, approveRegistration, createClientPortalUser, createSupplierPortalUser,
];
export type { WriteResult };
