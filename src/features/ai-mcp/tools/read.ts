// AI MCP read tools (section 5A): context, search, lists, details, the SQL report tool and the action catalogue browser.
import Database from "better-sqlite3";
import { DB_PATH, getDb } from "@/lib/db";
import { can, type AuthUser } from "@/lib/auth";
import { MODULES, type ModuleKey } from "@/lib/permissions";
import { getEntityByCode } from "@/lib/entities";
import { OPEN_TENDER_STATUSES } from "@/lib/status";
import { userInEntitySql } from "@/lib/entities";
import { globalSearch, SEARCH_TYPES, type SearchType } from "@/lib/search";
import { getApprovalStatus, getMyPendingTasks, type PendingTaskRow } from "@/lib/approvals/engine";
import { getDelayAttribution } from "@/lib/metrics";
import type { ApprovalDocType } from "@/lib/types";
import { listTenders, getTender, getRevisions, getBudgetLines, getSections, getNegotiations } from "@/features/tenders/queries";
import { listProjects, getProjectRow, getStages, getAssignments, getReports, getInvoices, getCertificates, getIssues } from "@/features/projects/queries";
import { listClients, getClient, clientTenders, clientProjects } from "@/features/clients/queries";
import { listSubcontractors, getSubcontractor, getDocuments } from "@/features/subcontractors/queries";
import { listInvoices, getInvoiceDetail } from "@/features/invoices/queries";
import { listRfx, rfxHeader } from "@/features/procurement/queries";
import { internalBids } from "@/features/procurement/bid-core";
import { activeProjectHealth, expiringDocuments, pendingApprovals, portfolioTotals, tenderFunnel, upcomingDeadlines } from "@/features/dashboard/queries";
import { procurementCard } from "@/features/procurement/queries";
import { CATALOG, CATALOG_BY_NAME } from "../catalog";
import { isAdminLevel, setActorCountry } from "../keys";
import { ToolError, type Tool, type ToolCtx } from "../types";
import { S, all, assertCountry, need, one, optNum, optStr, pick, schema } from "./util";

export const LIST_TYPES = ["tenders", "projects", "clients", "subcontractors", "assignments", "invoices", "rfx_tenders", "approvals_pending", "progress_reports", "certificates", "users"] as const;
type ListType = (typeof LIST_TYPES)[number];
const DETAIL_TYPES = ["tenders", "projects", "clients", "subcontractors", "assignments", "invoices", "rfx_tenders", "progress_reports", "certificates", "users", "approval_requests"] as const;
type DetailType = (typeof DETAIL_TYPES)[number];

const LIST_MODULE: Record<ListType, ModuleKey> = {
  tenders: "tenders", projects: "projects", clients: "clients", subcontractors: "subcontractors", assignments: "subcontractors", invoices: "invoices", rfx_tenders: "procurement",
  approvals_pending: "approvals", progress_reports: "progress", certificates: "certificates", users: "users",
};
const PATH: Record<string, string> = { tenders: "tenders", projects: "projects", clients: "clients", subcontractors: "subcontractors", invoices: "invoices", rfx_tenders: "procurement" };

/* ------------------------------------------------------------------ whoami / switch_country */

const whoami: Tool = {
  name: "whoami", title: "Who am I", readOnly: true,
  description: "Start here. Returns the user this key acts as (name, email, role), a summary of what that user may do (permission modules with their actions), the ACTIVE country with its currency, and every country the user may switch to. Use it to know which country you are working in before reading or creating anything, and to know which tools will be refused.",
  inputSchema: schema({}),
  async run(_a, ctx) {
    const perms = Object.fromEntries((Object.keys(MODULES) as ModuleKey[]).map((m) => [m, ctx.user.isSuperAdmin ? [...MODULES[m].actions] : ctx.user.permissions[m]]).filter(([, a]) => (a as string[]).length));
    return {
      user: { id: ctx.user.id, name: ctx.user.name, email: ctx.user.email, role: ctx.user.roleName, role_code: ctx.user.roleCode, super_admin: ctx.user.isSuperAdmin },
      key: { id: ctx.actor.keyId, name: ctx.actor.keyName, mode: ctx.mode },
      active_country: { code: ctx.entity.code, name: ctx.entity.country, currency: ctx.entity.currency, company: ctx.entity.legal_name },
      allowed_countries: ctx.entities.map((e) => ({ code: e.code, name: e.country, currency: e.currency, legal_name: e.legal_name })),
      permissions: perms,
      app_url: ctx.baseUrl,
    };
  },
};

const switchCountry: Tool = {
  name: "switch_country", title: "Switch country", readOnly: true,
  description: "Change the ACTIVE country of this key (it persists for later calls). Everything you read or create is scoped to the active country: tenders, projects, clients, suppliers and invoices of the other country are invisible until you switch. Input: code, the country code from whoami.allowed_countries (for example AE or OM). Returns the new active country and its currency. Always tell the user which country you are working in.",
  inputSchema: schema({ code: S.str("Country code, e.g. AE or OM") }, ["code"]),
  async run(a, ctx) {
    const e = getEntityByCode(String(a.code));
    if (!e || !ctx.user.entityIds.includes(e.id)) throw new ToolError(`This key's user has no access to country '${a.code}'. Allowed: ${ctx.entities.map((x) => x.code).join(", ")}.`);
    setActorCountry(ctx.actor.keyId, e.id);
    ctx.actor.entityId = e.id;
    ctx.entity = e;
    return { ok: true, active_country: { code: e.code, name: e.country, currency: e.currency } };
  },
};

/* ------------------------------------------------------------------ search */

const search: Tool = {
  name: "search", title: "Search records", readOnly: true,
  description: "Find records by code or name in the active country: tenders (code, title), projects (code, name), subcontractors (code, name, trade), clients (name, contact) and supplier tenders (code, title). Use it to turn a name the user said (\"the Sharjah fibre job\") into an id before calling get_record or a write tool. Input: q (text), optional types (a subset of tenders, projects, subcontractors, clients, rfx_tenders; default all the user may view). Returns up to 20 hits per type with id, code, status and the link.",
  inputSchema: schema({ q: S.str("Text to look for (at least 2 characters)"), types: S.arr("Limit to these record types", S.enum("type", SEARCH_TYPES)) }, ["q"]),
  async run(a, ctx) {
    const q = String(a.q).trim();
    if (q.length < 2) throw new ToolError("Search text must have at least 2 characters.");
    const want = (Array.isArray(a.types) && a.types.length ? (a.types as SearchType[]) : SEARCH_TYPES);
    const mod: Record<SearchType, ModuleKey> = { tenders: "tenders", projects: "projects", subcontractors: "subcontractors", clients: "clients", rfx_tenders: "procurement" };
    const allowed = want.filter((t) => can(ctx.user, mod[t], "view"));
    if (!allowed.length) throw new ToolError("This key's user may not view any of the requested record types.");
    const hits = globalSearch(ctx.entity.id, q, allowed);
    const link = (t: string, id: number) => ctx.abs(`/${PATH[t]}/${id}`);
    return {
      country: ctx.entity.code, query: q,
      tenders: hits.tenders.map((r) => ({ ...r, url: link("tenders", r.id) })), projects: hits.projects.map((r) => ({ ...r, url: link("projects", r.id) })),
      subcontractors: hits.subcontractors.map((r) => ({ ...r, url: link("subcontractors", r.id) })), clients: hits.clients.map((r) => ({ ...r, url: link("clients", r.id) })),
      rfx_tenders: hits.rfx_tenders.map((r) => ({ ...r, url: link("rfx_tenders", r.id) })),
    };
  },
};

/* ------------------------------------------------------------------ dashboard */

const getDashboard: Tool = {
  name: "get_dashboard", title: "Executive dashboard", readOnly: true,
  description: "The numbers behind the executive dashboard for the active country: tender pipeline by status with value and win rate, tenders due soon, portfolio totals of the active projects (contract value, budget, actual cost, earned value, SPI/CPI) with each project's health, delay attribution by responsibility, items waiting for approval or verification, expiring supplier documents and procurement counts. Use it first for \"how are we doing\" questions; use list_records / run_report_sql for detail.",
  inputSchema: schema({}),
  async run(_a, ctx) {
    need(ctx, "dashboard");
    const eid = ctx.entity.id;
    const funnel = tenderFunnel(eid);
    const health = activeProjectHealth(eid);
    const port = portfolioTotals(health);
    const pending = pendingApprovals(eid);
    return {
      country: ctx.entity.code, currency: ctx.entity.currency,
      tender_pipeline: { by_status: funnel.rows, win_rate: funnel.winRate, open_value: funnel.openValue, open_count: funnel.openCount },
      deadlines_next: upcomingDeadlines(eid).map((d) => ({ ...d, url: ctx.abs(`/tenders/${d.id}`) })),
      portfolio: port,
      projects: health.map(({ project: p, m, client_name }) => ({ id: p.id, code: p.code, name: p.name, client: client_name, status: p.status, contract_value: p.contract_value, budget: m.bac, actual_cost: m.ac, earned_value: m.ev, spi: m.spi, cpi: m.cpi, progress_pct: m.actualPct, planned_pct: m.plannedPct, delay_days: m.delayDays, rag: m.rag, url: ctx.abs(`/projects/${p.id}`) })),
      delays: getDelayAttribution(null, eid),
      waiting: { my_approval_tasks: getMyPendingTasks(ctx.user.id, eid).length, progress_reports: pending.progress.length, invoices: pending.invoices.length, certificates: pending.certs.length },
      expiring_documents: expiringDocuments(eid),
      procurement: can(ctx.user, "procurement", "view") ? procurementCard(eid) : null,
    };
  },
};

/* ------------------------------------------------------------------ list_records */

type Row = Record<string, unknown>;
type Filters = { status?: string; q?: string; min?: number; max?: number };
const has = (v: unknown, q?: string) => !q || String(v ?? "").toLowerCase().includes(q.toLowerCase());

function listRows(type: ListType, ctx: ToolCtx, f: Filters): Row[] {
  const eid = ctx.entity.id;
  const url = (t: string, id: unknown) => ctx.abs(`/${PATH[t]}/${id}`);
  switch (type) {
    case "tenders": {
      const open = f.status === "open";
      return listTenders(eid, { status: open ? undefined : f.status, q: f.q })
        .filter((t) => !open || (OPEN_TENDER_STATUSES as readonly string[]).includes(t.status))
        .map((t) => ({ ...pick(t, ["id", "code", "title", "status", "kind", "category", "client_id", "client_name", "owner_name", "location", "submission_deadline", "probability_pct", "estimated_value", "won_value", "project_id", "rev_label"]), value: t.value, current_price: t.rev_price, url: url("tenders", t.id) }));
    }
    case "projects":
      return listProjects(eid).filter((p) => (!f.status || p.status === f.status) && (has(p.code, f.q) || has(p.name, f.q) || has(p.client_name, f.q)))
        .map((p) => ({ ...pick(p, ["id", "code", "name", "status", "client_id", "client_name", "manager_name", "region", "location", "category", "start_date", "end_date", "contract_value", "budget_cost", "parent_code", "tender_code"]), value: p.contract_value, progress_pct: p.metrics.actualPct, planned_pct: p.metrics.plannedPct, actual_cost: p.metrics.ac, spi: p.metrics.spi, cpi: p.metrics.cpi, rag: p.metrics.rag, url: url("projects", p.id) }));
    case "clients":
      return listClients(eid).filter((c) => has(c.name, f.q) || has(c.contact_person, f.q)).map((c) => ({ ...pick(c, ["id", "name", "type", "contact_person", "email", "phone", "tender_count", "won_count", "lost_count", "project_count", "won_value"]), url: url("clients", c.id) }));
    case "subcontractors":
      return ((rows) => rows.filter((s) => (!f.status || (rows.some((x) => x.status === f.status) ? s.status === f.status : s.registration_status === f.status)) && (has(s.name, f.q) || has(s.code, f.q) || has(s.trade, f.q))))(listSubcontractors(eid))
        .map((s) => ({ ...pick(s, ["id", "code", "name", "trade", "status", "registration_status", "contact_person", "email", "phone", "rating", "active_assignments", "total_assignments", "expired_docs", "expiring_docs"]), url: url("subcontractors", s.id) }));
    case "assignments":
      return (all<Row>(`SELECT a.id, a.code, a.status, a.scope, a.contract_value, a.quantity, a.quantity_unit, a.unit_rate, a.start_date, a.end_date, a.advance_pct, a.retention_pct, a.payment_days, a.source,
          p.id AS project_id, p.code AS project_code, p.name AS project_name, s.id AS subcontractor_id, s.name AS subcontractor_name, st.code AS stage_code
        FROM assignments a JOIN projects p ON p.id = a.project_id JOIN subcontractors s ON s.id = a.subcontractor_id LEFT JOIN stages st ON st.id = a.stage_id
        WHERE p.entity_id = ? ${f.status ? "AND a.status = ?" : ""} ORDER BY a.id DESC`, ...(f.status ? [eid, f.status] : [eid])))
        .filter((r) => has(r.code, f.q) || has(r.project_name, f.q) || has(r.subcontractor_name, f.q) || has(r.scope, f.q)).map((r) => ({ ...r, value: r.contract_value, url: ctx.abs(`/projects/${r.project_id}?tab=subcontracts`) }));
    case "invoices":
      return listInvoices(eid, f.status).filter((i) => has(i.invoice_no, f.q) || has(i.project_code, f.q) || has(i.subcontractor_name, f.q))
        .map((i) => ({ ...pick(i, ["id", "invoice_no", "invoice_date", "status", "project_id", "project_code", "project_name", "assignment_code", "subcontractor_id", "subcontractor_name", "currency", "claimed_amount", "certified_amount", "retention_amount", "advance_recovery", "net_payable", "paid_amount", "due_date"]), value: i.status === "paid" ? i.paid_amount : i.certified_amount || i.claimed_amount, url: url("invoices", i.id) }));
    case "rfx_tenders":
      return listRfx(eid, { status: f.status, q: f.q }).map((r) => ({ ...pick(r, ["id", "code", "title", "status", "project_id", "project_code", "project_name", "category_name", "owner_name", "procedure", "evaluation_method", "estimate", "award_value", "closing_at", "opening_at", "bids", "stage_codes", "currency"]), value: r.award_value ?? r.estimate, url: url("rfx_tenders", r.id) }));
    case "approvals_pending":
      return getMyPendingTasks(ctx.user.id, eid).filter((t) => has(t.title, f.q) || has(t.document_ref, f.q)).map((t: PendingTaskRow) => ({ task_id: t.task_id, request_id: t.request_id, document_type: t.document_type, document_id: t.document_id, reference: t.document_ref, title: t.title, amount: t.amount, value: t.amount, level: t.level_name, level_no: t.level_no, levels: t.level_count, requested_by: t.requester_name, requested_at: t.requested_at, due_at: t.due_at, overdue: t.overdue, delegated_from: t.delegated_from_name, url: ctx.abs(t.url) }));
    case "progress_reports":
      return all<Row>(`SELECT r.id, r.report_date, r.status, r.source, r.quantity_done, r.cumulative_quantity, r.percent_complete, r.delay_days, r.delay_responsibility, r.work_done, r.issues,
          p.id AS project_id, p.code AS project_code, a.code AS assignment_code, s.name AS subcontractor_name, st.code AS stage_code
        FROM progress_reports r JOIN projects p ON p.id = r.project_id LEFT JOIN assignments a ON a.id = r.assignment_id LEFT JOIN subcontractors s ON s.id = a.subcontractor_id LEFT JOIN stages st ON st.id = r.stage_id
        WHERE p.entity_id = ? ${f.status ? "AND r.status = ?" : ""} ORDER BY r.report_date DESC, r.id DESC`, ...(f.status ? [eid, f.status] : [eid]))
        .filter((r) => has(r.project_code, f.q) || has(r.subcontractor_name, f.q) || has(r.work_done, f.q)).map((r) => ({ ...r, url: ctx.abs(`/projects/${r.project_id}?tab=progress`) }));
    case "certificates":
      return all<Row>(`SELECT c.id, c.cert_no, c.cert_type, c.cert_date, c.status, c.percent, c.quantity, c.remarks, p.id AS project_id, p.code AS project_code, a.code AS assignment_code, s.name AS subcontractor_name
        FROM completion_certificates c JOIN projects p ON p.id = c.project_id JOIN assignments a ON a.id = c.assignment_id JOIN subcontractors s ON s.id = a.subcontractor_id
        WHERE p.entity_id = ? ${f.status ? "AND c.status = ?" : ""} ORDER BY c.id DESC`, ...(f.status ? [eid, f.status] : [eid]))
        .filter((r) => has(r.cert_no, f.q) || has(r.project_code, f.q) || has(r.subcontractor_name, f.q)).map((r) => ({ ...r, url: ctx.abs(`/projects/${r.project_id}?tab=certificates`) }));
    case "users":
      return all<Row>(`SELECT u.id, u.name, u.email, COALESCE(r.name, u.role) AS role, r.code AS role_code, u.status, u.job_title, u.phone, d.name AS department
        FROM users u LEFT JOIN roles r ON r.id = u.role_id LEFT JOIN departments d ON d.id = u.department_id
        WHERE ${userInEntitySql("u")} ${f.status ? "AND u.status = ?" : ""} ORDER BY u.name`, ...(f.status ? [eid, f.status] : [eid])).filter((r) => has(r.name, f.q) || has(r.email, f.q) || has(r.role, f.q));
  }
}

const listRecords: Tool = {
  name: "list_records", title: "List records", readOnly: true,
  description: `List records of one type in the ACTIVE country (call switch_country first for another one). type: ${LIST_TYPES.join(", ")}. Optional: status (a status value of that type; for tenders "open" means every not-yet-decided tender), q (text matched on code / name / client), min_value / max_value (filter on the money value: tender value, contract value, invoice amount, approval amount), limit (default 50, max 200), offset. Returns { total, count, offset, rows } where every row has id, key fields, value and a url to open it. Use this for lists and quick filters; use run_report_sql for aggregation and joins (administrators only). approvals_pending lists the approval tasks waiting for this key's user: its task_id / request_id feed decide_approval.`,
  inputSchema: schema({
    type: S.enum("Record type", LIST_TYPES), status: S.str("Status filter (tenders: draft, in_preparation, under_review, approved, submitted, negotiation, won, lost, cancelled, no_bid or 'open'; invoices: submitted, under_review, certified, approved, paid, rejected; projects: planning, mobilizing, active, on_hold, completed, closed; ...)"),
    q: S.str("Text filter"), min_value: S.num("Minimum value (in the country's currency)"), max_value: S.num("Maximum value"), limit: S.int("Rows to return (default 50, max 200)", { minimum: 1, maximum: 200 }), offset: S.int("Rows to skip", { minimum: 0 }),
  }, ["type"]),
  async run(a, ctx) {
    const type = String(a.type) as ListType;
    need(ctx, LIST_MODULE[type], "view");
    const limit = Math.min(Math.max(optNum(a, "limit") ?? 50, 1), 200), offset = Math.max(optNum(a, "offset") ?? 0, 0);
    const min = optNum(a, "min_value"), max = optNum(a, "max_value");
    let rows = listRows(type, ctx, { status: optStr(a, "status"), q: optStr(a, "q") });
    if (min !== undefined || max !== undefined) rows = rows.filter((r) => { const v = Number(r.value ?? NaN); return Number.isFinite(v) && (min === undefined || v >= min) && (max === undefined || v <= max); });
    return { type, country: ctx.entity.code, currency: ctx.entity.currency, total: rows.length, count: Math.min(limit, Math.max(rows.length - offset, 0)), offset, rows: rows.slice(offset, offset + limit) };
  },
};

/* ------------------------------------------------------------------ get_record */

function approvalInfo(type: ApprovalDocType, id: number) {
  const st = getApprovalStatus(type, id);
  if (!st) return null;
  return {
    request_id: st.request.id, type, status: st.request.status, workflow: st.workflowName, current_level: st.request.current_level, requested_by: st.requesterName, amount: st.request.amount,
    levels: st.levels.map((l) => ({ level: l.level.level_no, name: l.level.name, state: l.state, tasks: l.tasks.map((t) => ({ task_id: t.id, assignee: t.assignee_name, status: t.status, comment: t.decision_comment })) })),
    pending_tasks: st.levels.flatMap((l) => l.tasks).filter((t) => t.status === "pending").map((t) => ({ task_id: t.id, assignee: t.assignee_name })),
  };
}
const noGeom = <T extends object>(r: T): Record<string, unknown> => { const { geometry: _g, ...rest } = r as Record<string, unknown>; void _g; return rest; };

function resolveId(type: DetailType, a: Record<string, unknown>, ctx: ToolCtx): number {
  const id = optNum(a, "id");
  if (id !== undefined) return id;
  const code = optStr(a, "code");
  if (!code) throw new ToolError("Provide id or code.");
  const col: Record<string, [string, string]> = { tenders: ["tenders", "code"], projects: ["projects", "code"], subcontractors: ["subcontractors", "code"], assignments: ["assignments", "code"], rfx_tenders: ["rfx_tenders", "code"], invoices: ["sub_invoices", "invoice_no"], certificates: ["completion_certificates", "cert_no"], clients: ["clients", "name"], users: ["users", "email"] };
  const c = col[type];
  if (!c) throw new ToolError(`'${type}' records are found by id only.`);
  const rows = all<{ id: number }>(`SELECT id FROM ${c[0]} WHERE lower(${c[1]}) = lower(?)`, code);
  const ok = rows.filter((r) => { try { return entityOfRecord(type, r.id) === undefined || ctx.user.entityIds.includes(entityOfRecord(type, r.id)!); } catch { return false; } });
  if (!ok.length) throw new ToolError(`No ${type} record with code '${code}' (in the countries this key's user may access).`);
  return ok[0].id;
}
function entityOfRecord(type: DetailType, id: number): number | undefined {
  const q: Record<string, string> = {
    tenders: "SELECT entity_id e FROM tenders WHERE id = ?", projects: "SELECT entity_id e FROM projects WHERE id = ?", clients: "SELECT entity_id e FROM clients WHERE id = ?", subcontractors: "SELECT entity_id e FROM subcontractors WHERE id = ?",
    assignments: "SELECT p.entity_id e FROM assignments a JOIN projects p ON p.id = a.project_id WHERE a.id = ?", invoices: "SELECT p.entity_id e FROM sub_invoices i JOIN projects p ON p.id = i.project_id WHERE i.id = ?",
    rfx_tenders: "SELECT entity_id e FROM rfx_tenders WHERE id = ?", progress_reports: "SELECT p.entity_id e FROM progress_reports r JOIN projects p ON p.id = r.project_id WHERE r.id = ?",
    certificates: "SELECT p.entity_id e FROM completion_certificates c JOIN projects p ON p.id = c.project_id WHERE c.id = ?", approval_requests: "SELECT entity_id e FROM approval_requests WHERE id = ?",
    users: "SELECT ? e",
  };
  return type === "users" ? undefined : one<{ e: number }>(q[type], id)?.e;
}

const DETAIL_MODULE: Record<DetailType, ModuleKey> = { ...LIST_MODULE, approval_requests: "approvals" } as Record<DetailType, ModuleKey>;

const getRecord: Tool = {
  name: "get_record", title: "Get one record in full", readOnly: true,
  description: `Full detail of ONE record. type: ${DETAIL_TYPES.join(", ")}; give id or code (tender/project/subcontractor/assignment/supplier-tender code, invoice number, certificate number, client name, user email). tenders: header, revisions, current budget lines (needs tender budget view), department sections, negotiations and approval requests. projects: header, EVM metrics, stages, subcontracts, invoices, progress reports, certificates, issues, supplier tenders. invoices: lines, deductions, statement and approval trail. rfx_tenders: BOQ, steps and criteria with ids (needed for score_bid), requirements, committee and the bids as the sealed-bid rule allows (bidder names and prices stay hidden until the opening). Returns JSON including a url to open the record.`,
  inputSchema: schema({ type: S.enum("Record type", DETAIL_TYPES), id: S.int("Record id"), code: S.str("Code / number / name / email instead of id") }, ["type"]),
  async run(a, ctx) {
    const type = String(a.type) as DetailType;
    need(ctx, DETAIL_MODULE[type], "view");
    const id = resolveId(type, a, ctx);
    if (type !== "users") assertCountry(ctx, entityOfRecord(type, id), "Record");
    const url = (p: string) => ctx.abs(p);
    switch (type) {
      case "tenders": {
        const t = getTender(id); if (!t) throw new ToolError("Tender not found.");
        const revs = getRevisions(id);
        const budget = can(ctx.user, "tender_budget", "view") && t.current_revision_id ? getBudgetLines(t.current_revision_id) : null;
        const projectId = t.project_id;
        return {
          tender: noGeom(t), url: url(`/tenders/${id}`), project_url: projectId ? url(`/projects/${projectId}`) : null, current_revision_id: t.current_revision_id, revisions: revs,
          budget_lines: budget ? budget.map((l) => pick(l, ["id", "category", "item_code", "description", "unit", "quantity", "unit_cost", "margin_pct", "wbs_stage", "notes"])) : "hidden: no tender budget permission",
          sections: getSections(id).map((s) => pick(s, ["id", "title", "department_name", "assignee_name", "status", "due_date"])), negotiations: getNegotiations(id),
          approvals: { submission: approvalInfo("tender_submission", id), award: approvalInfo("tender_award", id), revision: t.current_revision_id ? approvalInfo("tender_revision", t.current_revision_id) : null },
        };
      }
      case "projects": {
        const p = getProjectRow(id); if (!p) throw new ToolError("Project not found.");
        const metrics = listProjects(ctx.entity.id).find((x) => x.id === id)?.metrics;
        return {
          project: noGeom(p), url: url(`/projects/${id}`), metrics: metrics ? pick(metrics, ["bac", "ev", "pv", "ac", "spi", "cpi", "eac", "vac", "actualPct", "plannedPct", "committed", "delayDays", "forecastFinish", "rag"]) : null,
          stages: getStages(id).map((s) => ({ ...pick(s, ["id", "code", "name", "status", "planned_quantity", "quantity_unit", "chainage_from", "chainage_to", "planned_start", "planned_end", "budget_amount", "weight_pct"]), progress_pct: s.progress.actualPct })),
          assignments: getAssignments(id).map((s) => ({ ...pick(s, ["id", "code", "status", "subcontractor_id", "subcontractor_name", "stage_code", "scope", "contract_value", "start_date", "end_date", "source"]), progress_pct: s.progress.actualPct })),
          invoices: getInvoices(id).map((i) => pick(i, ["id", "invoice_no", "invoice_date", "status", "claimed_amount", "certified_amount", "net_payable", "paid_amount", "subcontractor_name"])),
          progress_reports: getReports(id, {}, 30).map((r) => pick(r, ["id", "report_date", "status", "quantity_done", "percent_complete", "stage_code", "subcontractor_name"])),
          certificates: getCertificates(id).map((c) => pick(c, ["id", "cert_no", "cert_type", "status", "percent", "assignment_code"])), issues: getIssues(id).map((i) => pick(i, ["id", "title", "status", "responsibility", "impact_days", "impact_cost"])),
          supplier_tenders: all<Row>("SELECT id, code, title, status, closing_at, award_value, estimate FROM rfx_tenders WHERE project_id = ? ORDER BY id DESC", id),
        };
      }
      case "clients": {
        const c = getClient(id); if (!c) throw new ToolError("Client not found.");
        return { client: pick(c, ["id", "name", "type", "contact_person", "email", "phone", "address", "notes", "portal_enabled", "portal_slug"]), url: url(`/clients/${id}`), tenders: clientTenders(id).map((t) => pick(t, ["id", "code", "title", "status", "rev_price", "won_value"])), projects: clientProjects(id).map((p) => pick(p, ["id", "code", "name", "status", "contract_value"])) };
      }
      case "subcontractors": {
        const s = getSubcontractor(id); if (!s) throw new ToolError("Subcontractor not found.");
        const { iban: _i, bank_name: _b, ...safe } = s as unknown as Record<string, unknown>; void _i; void _b;
        return { subcontractor: safe, url: url(`/subcontractors/${id}`), documents: getDocuments(id).map((d) => pick(d, ["id", "doc_type", "ref_no", "issue_date", "expiry_date", "status"])), assignments: all<Row>("SELECT a.id, a.code, a.status, a.contract_value, p.code AS project_code FROM assignments a JOIN projects p ON p.id = a.project_id WHERE a.subcontractor_id = ? ORDER BY a.id DESC", id), approval: approvalInfo("subcontractor_onboarding", id) };
      }
      case "assignments": {
        const r = one<Row>("SELECT a.*, p.code AS project_code, s.name AS subcontractor_name FROM assignments a JOIN projects p ON p.id = a.project_id JOIN subcontractors s ON s.id = a.subcontractor_id WHERE a.id = ?", id);
        if (!r) throw new ToolError("Subcontract not found.");
        const { portal_token: _t, ...rest } = r; void _t;
        return { assignment: rest, url: url(`/projects/${r.project_id}?tab=subcontracts`), invoices: all<Row>("SELECT id, invoice_no, status, claimed_amount, certified_amount, net_payable, paid_amount FROM sub_invoices WHERE assignment_id = ? ORDER BY id", id), approval: approvalInfo("subcontract_award", id) };
      }
      case "invoices": {
        const d = getInvoiceDetail(id); if (!d) throw new ToolError("Invoice not found.");
        return { url: url(`/invoices/${id}`), invoice: pick(d.invoice, ["id", "invoice_no", "invoice_date", "status", "currency", "claimed_amount", "certified_amount", "retention_amount", "advance_recovery", "net_payable", "paid_amount", "paid_date", "subtotal", "vat_amount", "gross_amount", "period_from", "period_to", "due_date", "notes", "assignment_code"]), lines: d.lines, subcontractor: { id: d.subcontractor.id, code: d.subcontractor.code, name: d.subcontractor.name }, project: d.project, assignment: d.assignment, kpis: d.kpis, statement: d.statement, approval: approvalInfo("sub_invoice", id), payment_approval: approvalInfo("invoice_payment", id), trail: d.trail };
      }
      case "rfx_tenders": {
        const h = rfxHeader(id); if (!h) throw new ToolError("Supplier tender not found.");
        const db = getDb();
        return {
          tender: pick(h, ["id", "code", "title", "description", "status", "project_id", "project_code", "project_name", "scope_kind", "procedure", "evaluation_method", "tech_weight", "commercial_weight", "estimate", "publish_at", "closing_at", "opening_at", "validity_days", "bid_bond_pct", "performance_bond_pct", "advance_pct", "retention_pct", "payment_days", "award_value", "currency", "owner_name"]), url: url(`/procurement/${id}`),
          boq: all<Row>("SELECT id, item_no, description, unit, quantity, estimate_rate FROM rfx_boq_lines WHERE rfx_id = ? ORDER BY sort, id", id),
          steps: all<Row>("SELECT id, step_key, name, kind, gate, weight, pass_mark FROM rfx_steps WHERE rfx_id = ? ORDER BY sort", id).map((s) => ({ ...s, criteria: db.prepare("SELECT id, criterion, max_score FROM rfx_criteria WHERE step_id = ? ORDER BY sort").all(s.id as number) })),
          requirements: all<Row>("SELECT id, name, kind, mandatory, envelope, step_id FROM rfx_requirements WHERE rfx_id = ? ORDER BY sort", id),
          committee: all<Row>("SELECT c.user_id, u.name, c.role FROM rfx_committee c JOIN users u ON u.id = c.user_id WHERE c.rfx_id = ?", id),
          invited_suppliers: all<Row>("SELECT i.subcontractor_id, s.name, i.intent FROM rfx_invitations i JOIN subcontractors s ON s.id = i.subcontractor_id WHERE i.rfx_id = ?", id),
          bids: internalBids(db, id), approvals: { publish: approvalInfo("rfx_publish", id), award: approvalInfo("rfx_award", id) },
        };
      }
      case "progress_reports": {
        const r = one<Row>("SELECT r.*, p.code AS project_code FROM progress_reports r JOIN projects p ON p.id = r.project_id WHERE r.id = ?", id);
        if (!r) throw new ToolError("Progress report not found.");
        return { report: r, url: url(`/projects/${r.project_id}?tab=progress`), manpower: all<Row>("SELECT trade, headcount, hours FROM progress_manpower WHERE progress_report_id = ?", id), materials: all<Row>("SELECT material, unit, quantity, unit_cost FROM progress_materials WHERE progress_report_id = ?", id) };
      }
      case "certificates": {
        const r = one<Row>("SELECT c.*, p.code AS project_code FROM completion_certificates c JOIN projects p ON p.id = c.project_id WHERE c.id = ?", id);
        if (!r) throw new ToolError("Certificate not found.");
        return { certificate: r, url: url(`/projects/${r.project_id}?tab=certificates`), approval: approvalInfo("completion_certificate", id) };
      }
      case "users": {
        const r = one<Row>("SELECT u.id, u.name, u.email, COALESCE(r.name, u.role) AS role, u.status, u.job_title, u.phone, u.department_id, u.manager_id FROM users u LEFT JOIN roles r ON r.id = u.role_id WHERE u.id = ?", id);
        if (!r) throw new ToolError("User not found.");
        return { user: r, url: url(`/admin/users/${id}`) };
      }
      case "approval_requests": {
        const r = one<{ document_type: ApprovalDocType; document_id: number }>("SELECT document_type, document_id FROM approval_requests WHERE id = ?", id);
        if (!r) throw new ToolError("Approval request not found.");
        return { approval: approvalInfo(r.document_type, r.document_id), document_type: r.document_type, document_id: r.document_id };
      }
    }
  },
};

/* ------------------------------------------------------------------ describe_database / run_report_sql */

/** Tables a report may never read: credentials, sessions, audit of sign-ins, mail bodies (can hold temporary passwords), settings and the sealed bid contents. */
const SENSITIVE_TABLES = new Set([
  "users", "sessions", "password_resets", "api_keys", "api_key_calls", "portal_users", "portal_sessions", "portal_password_resets", "client_users", "client_sessions",
  "auth_events", "portal_auth_events", "client_auth_events", "email_outbox", "settings", "user_permission_overrides",
  "rfx_bids", "rfx_bid_prices", "rfx_bid_responses", "rfx_bid_history",
]);
export const isSensitiveTable = (t: string): boolean => { const l = t.toLowerCase(); return SENSITIVE_TABLES.has(l) || /_sessions$/.test(l) || l.includes("password") || l.includes("token"); };
const SENSITIVE_COL = /token|password|hash|secret|^iban$/i;
const FORBIDDEN_WORDS = new Set(["attach", "detach", "pragma", "load_extension", "vacuum", "reindex", "analyze"]);

const RELATIONS = `Key relations (all ids are INTEGER, money columns are in the country's currency; *_usd columns hold the locked USD equivalent): every business table is scoped by entity_id (countries, table entities: AE = UAE/AED, OM = Oman/OMR) directly (tenders, projects, clients, subcontractors, rfx_tenders) or through its parent (assignments/stages/invoices/progress_reports/certificates -> projects.entity_id). Sales: clients <- tenders (client_id) -> tender_revisions (current_revision_id; total_cost / total_price) -> budget_lines (revision_id); tenders.project_id points at the project created when the tender was won; loss_analyses.tender_id. Delivery: projects (tender_id, client_id, parent_id for sub-projects) -> stages (project_id) and assignments (project_id, stage_id, subcontractor_id; source = direct | tender, rfx_id) -> progress_reports (assignment_id, stage_id) / sub_invoices (assignment_id, project_id; status submitted -> under_review -> certified -> approved -> paid) -> sub_invoice_lines; completion_certificates (assignment_id); project_costs and project_budget_lines per project. Procurement: rfx_tenders (project_id, status draft...awarded) -> rfx_boq_lines, rfx_steps -> rfx_criteria, rfx_requirements, rfx_committee, rfx_invitations; bids are sealed (use get_record). Suppliers: subcontractors (+ documents, categories, registration_*). Approvals: approval_requests (document_type, document_id, status, amount) -> approval_tasks (assignee_user_id, status) / approval_events; approval_workflows -> approval_levels. People: join users through the view "people" (id, name, email, role, status, department_id); roles, departments. Audit: activity_log (entity_type, entity_id, action, user_id).`;

const describeDatabase: Tool = {
  name: "describe_database", title: "Describe the database", readOnly: true,
  description: "Lists the tables and columns you may use in run_report_sql (credential, session, mail and sealed-bid tables are left out), plus a short explanation of how the tables relate. Call it once before writing a report query so column names are right. Returns { tables: [{ name, columns: [{ name, type }] }], relations }.",
  inputSchema: schema({ table: S.str("Only describe this table") }),
  async run(a) {
    const db = getDb();
    const only = optStr(a, "table")?.toLowerCase();
    const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as { name: string }[]).map((t) => t.name).filter((n) => !isSensitiveTable(n) && (!only || n === only));
    if (only && !tables.length) throw new ToolError(`Unknown table '${only}'.`);
    return {
      tables: tables.map((name) => ({ name, columns: (db.prepare(`PRAGMA table_info("${name}")`).all() as { name: string; type: string }[]).filter((c) => !SENSITIVE_COL.test(c.name)).map((c) => `${c.name} ${c.type || "ANY"}`) })),
      views: [{ name: "people", columns: ["id", "name", "email", "role", "status", "department_id"], note: "safe view of users: join it instead of users" }],
      relations: RELATIONS,
    };
  },
};

const MAX_ROWS = 1000;
/** Runs one read-only SELECT on a separate readonly connection. Throws ToolError for anything else. */
export function runReportSql(sql: string, params: unknown[]): { columns: string[]; rows: unknown[][]; row_count: number; truncated: boolean; hidden_columns: string[]; note: string } {
  const text = sql.trim().replace(/;+\s*$/, "");
  if (!text) throw new ToolError("sql is empty.");
  if (!/^(select|with)\b/i.test(text)) throw new ToolError("Only a single SELECT (or WITH ... SELECT) statement is allowed.");
  for (const w of text.match(/[A-Za-z_][A-Za-z0-9_]*/g) ?? []) {
    const l = w.toLowerCase();
    if (FORBIDDEN_WORDS.has(l)) throw new ToolError(`'${w}' is not allowed in report queries.`);
    if (isSensitiveTable(l)) throw new ToolError(`Table '${w}' is not available to reports (it holds credentials, sessions, mail or sealed bids). For people use the view 'people'; call describe_database for the allowed tables.`);
  }
  const db = new Database(DB_PATH, { readonly: true, fileMustExist: true });
  try {
    db.exec("CREATE TEMP VIEW people AS SELECT id, name, email, role, status, department_id FROM users"); // temp objects live outside the read-only main file
    db.pragma("query_only = ON");
    let stmt;
    try { stmt = db.prepare(text); } catch (e) { throw new ToolError(`SQL error: ${(e as Error).message}`); }
    if (!stmt.readonly) throw new ToolError("The statement is not read-only.");
    if (!stmt.reader) throw new ToolError("The statement does not return rows.");
    const cols = stmt.columns().map((c) => c.name);
    const keep = cols.map((c) => !SENSITIVE_COL.test(c));
    const rows: unknown[][] = [];
    let truncated = false;
    try {
      stmt.raw(true);
      for (const r of stmt.iterate(...(params as never[])) as IterableIterator<unknown[]>) {
        if (rows.length >= MAX_ROWS) { truncated = true; break; }
        rows.push(r.filter((_, i) => keep[i]));
      }
    } catch (e) { throw new ToolError(`SQL error: ${(e as Error).message}`); }
    const hidden = cols.filter((_, i) => !keep[i]);
    return { columns: cols.filter((_, i) => keep[i]), rows, row_count: rows.length, truncated, hidden_columns: hidden, note: truncated ? `Result capped at ${MAX_ROWS} rows: add a WHERE / LIMIT or aggregate.` : `${rows.length} row${rows.length === 1 ? "" : "s"}.` };
  } finally { db.close(); }
}

const runReportSqlTool: Tool = {
  name: "run_report_sql", title: "Run a read-only SQL report", readOnly: true,
  description: "Run ONE read-only SQL statement (SELECT or WITH ... SELECT, SQLite dialect) for reports that list_records cannot do: totals by client or month, joins, rankings, ageing. Call describe_database first for tables and columns. Rules: a single statement; no PRAGMA / ATTACH; credential, session, mail and sealed-bid tables are blocked (use the view people instead of users); results are capped at 1000 rows and columns holding secrets are dropped. Scope yourself: filter by entity_id (the active country's id is in whoami / describe: AE = 1 unless changed) or the numbers will mix countries and currencies. Optional params = values for ? placeholders. Available to administrators only. Returns { columns, rows, row_count, truncated }; summarise it for the user in a table.",
  inputSchema: schema({ sql: S.str("The SELECT statement"), params: S.arr("Values for ? placeholders", {}) }, ["sql"]),
  available: (u: AuthUser) => isAdminLevel(u),
  async run(a, ctx) {
    if (!isAdminLevel(ctx.user)) throw new ToolError("run_report_sql is available to administrators only.");
    return { country: ctx.entity.code, entity_id: ctx.entity.id, currency: ctx.entity.currency, ...runReportSql(String(a.sql), Array.isArray(a.params) ? a.params : []) };
  },
};

/* ------------------------------------------------------------------ action catalogue */

const listActions: Tool = {
  name: "list_actions", title: "List the action catalogue", readOnly: true,
  description: `Lists every staff action that run_action can execute (${CATALOG.length} of them): name, module, a one-line summary and whether it is destructive (needs confirm). Prefer the curated tools (create_client, create_tender, ...) when one exists; use this catalogue for everything else (stages, progress reports, settings, users, procurement set-up, ...). Optional: module (a permission module such as tenders, projects, procurement, subcontractors, invoices, users, settings) or q (text) to narrow it. Then call describe_action for the exact fields.`,
  inputSchema: schema({ module: S.str("Permission module filter"), q: S.str("Text filter on name and summary") }),
  async run(a) {
    const mod = optStr(a, "module"), q = optStr(a, "q")?.toLowerCase();
    const rows = CATALOG.filter((c) => (!mod || c.module === mod) && (!q || c.name.toLowerCase().includes(q) || c.summary.toLowerCase().includes(q)));
    return { count: rows.length, actions: rows.map((c) => ({ name: c.name, module: c.module, summary: c.summary, destructive: c.destructive })) };
  },
};

const describeAction: Tool = {
  name: "describe_action", title: "Describe one action", readOnly: true,
  description: "Exact input of one catalogued action (use before run_action). Input: name as listed by list_actions, e.g. \"projects.saveStage\". Returns the summary, whether it is destructive (run_action then needs confirm: true), and every field with its type, whether it is required and a help text. Field types: string, number, date (YYYY-MM-DD), boolean, string[] (a JSON array), json (an object or array).",
  inputSchema: schema({ name: S.str("Action name, e.g. tenders.createTender") }, ["name"]),
  async run(a) {
    const c = CATALOG_BY_NAME.get(String(a.name));
    if (!c) {
      const near = CATALOG.filter((x) => x.name.toLowerCase().includes(String(a.name).toLowerCase().replace(/^.*\./, ""))).slice(0, 8).map((x) => x.name);
      throw new ToolError(`Unknown action '${a.name}'.${near.length ? ` Did you mean: ${near.join(", ")}?` : " Call list_actions."}`);
    }
    return { name: c.name, module: c.module, summary: c.summary, destructive: c.destructive, call: c.call, fields: c.fields, note: c.destructive ? "Destructive or irreversible: ask the user first, then call run_action with confirm: true." : undefined };
  },
};

export const READ_TOOLS: Tool[] = [whoami, switchCountry, search, getDashboard, listRecords, getRecord, describeDatabase, runReportSqlTool, listActions, describeAction];
