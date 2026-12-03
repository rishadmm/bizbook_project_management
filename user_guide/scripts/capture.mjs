// Captures every guide screenshot. Usage: node capture.mjs <group> [group...]   (groups listed at the bottom)
import { launch, newSession, go, settle, shot } from "./lib.mjs";

const side = (re) => (p) => p.locator("aside").getByRole("link", { name: re });
const lnk = (re) => (p) => p.locator("main").getByRole("link", { name: re });
const btn = (re) => (p) => p.locator("main").getByRole("button", { name: re });
const mbtn = (re) => (p) => p.locator("div.fixed.inset-0").getByRole("button", { name: re });
const css = (s) => (p) => p.locator(s);
const text = (re) => (p) => p.locator("main").getByText(re);
const nm = (n) => (p) => p.locator(`[name=${n}]`);
const mnm = (n) => (p) => p.locator(`div.fixed.inset-0 [name=${n}]`);
const C = (n, find, anchor) => ({ n, find, anchor });
const switcher = (p) => p.locator("[data-testid=country-switcher]");
const tab = (re) => (p) => p.locator("main").getByRole("link", { name: re });

async function fill(page, scope, name, val) {
  const el = page.locator(`${scope} [name=${name}]`).first();
  if (!(await el.count())) { console.log("  ?? no field", name); return; }
  const tag = await el.evaluate((e) => e.tagName);
  if (tag === "SELECT") { if (typeof val === "number") await el.selectOption({ index: val }); else await el.selectOption({ label: val }).catch(async () => { await el.selectOption({ index: 1 }); }); }
  else await el.fill(String(val));
}
const MODAL = "div.fixed.inset-0";
const FORM = "main";

const G = {};

// ---------- A. Settings, country switcher ----------
G.settings = async (b) => {
  const { page } = await newSession(b, "admin");
  await go(page, "/");
  await shot(page, "a0_dashboard_top", [C(1, switcher, "l"), C(2, side(/^Tenders/), "l"), C(3, (p) => p.getByText("Al Noor Infrastructure LLC").first(), "tr")]);
  await switcher(page).click(); await page.waitForTimeout(500);
  await shot(page, "a1_country_switcher", [C(1, switcher, "l"), C(2, (p) => p.getByText(/Oman/).last(), "r")]);
  await page.keyboard.press("Escape");
  await go(page, "/settings");
  await shot(page, "a2_company", [C(1, nm("company_name"), "l"), C(2, nm("currency"), "tr"), C(3, btn(/^Save$/), "r")]);
  await shot(page, "a3_countries", [C(1, (p) => p.locator("main").getByText("United Arab Emirates").first(), "l"), C(2, (p) => p.locator("main").getByRole("columnheader", { name: /PREFIX/i }), "t"), C(3, (p) => p.locator("main").getByRole("button", { name: "Edit" }).first(), "r")], { scrollTo: (p) => p.getByText("Legal entities / branches") });
  await shot(page, "a4_fx", [C(1, (p) => p.locator("main").getByRole("cell", { name: "OMR" }).first(), "l"), C(2, nm("rate_to_usd"), "t"), C(3, btn(/Add rate/), "r"), C(4, btn(/Re-value from date/), "r")], { scrollTo: (p) => p.getByText("Rates are USD per 1 unit") });
  await shot(page, "a5_approval_toggles", [C(1, nm("approval_cost_threshold"), "l"), C(2, nm("approval_required_tender_submission"), "l"), C(3, btn(/Save approval settings/), "r")], { scrollTo: (p) => p.getByText("Approval required by document type") });
  await shot(page, "a6_departments", [C(1, btn(/Add department/), "l"), C(2, (p) => p.locator("main").getByRole("cell", { name: "Commercial" }).first(), "l"), C(3, (p) => p.locator("main").getByRole("button", { name: "Edit" }).last(), "r")], { scrollTo: (p) => p.getByRole("button", { name: "Add department" }) });
  await page.getByRole("button", { name: "Add department" }).click(); await page.waitForTimeout(700);
  await shot(page, "a7_department_new", [C(1, mnm("name"), "r"), C(2, mnm("code"), "r"), C(3, mbtn(/Save|Create|Add/), "r")]);
};

// ---------- B. Users, roles, audit ----------
G.users = async (b) => {
  const { page } = await newSession(b, "admin");
  await go(page, "/admin/users");
  await shot(page, "b1_users", [C(1, lnk(/New user/), "l"), C(2, nm("role"), "t"), C(3, (p) => p.locator("main").getByRole("link", { name: "Layla Hassan" }), "l")]);
  await go(page, "/admin/users/new");
  await fill(page, FORM, "name", "Yousef Al Hammadi"); await fill(page, FORM, "email", "yousef.hammadi2@alnoor.demo");
  await fill(page, FORM, "department_id", 1); await fill(page, FORM, "role_id", "Project manager"); await fill(page, FORM, "job_title", "Project Coordinator");
  await shot(page, "b2_user_new", [C(1, nm("name"), "l"), C(2, nm("role_id"), "tr"), C(3, css("[name=entity_ids]"), "l"), C(4, btn(/Create user/), "r")]);
  await page.getByRole("button", { name: /Create user/ }).click(); await settle(page, 1500);
  await shot(page, "b3_user_created", [C(1, (p) => p.getByText(/User .* created\./), "l"), C(2, (p) => p.getByText("Temporary password (shown once)"), "l")], { scrollTo: (p) => p.getByText(/User .* created\./), offset: 330 });
  await go(page, "/admin/users/2");
  await shot(page, "b4_user_detail", [C(1, tab(/^Access/), "t"), C(2, nm("role_id"), "tr"), C(3, btn(/Reset password/), "l")]);
  await go(page, "/admin/roles");
  await shot(page, "b5_roles", [C(1, btn(/New role/), "l"), C(2, lnk(/^Edit$/), "l")]);
  await go(page, "/admin/roles/2");
  await shot(page, "b6_role_matrix", [C(1, (p) => p.getByText(/^approve$/i).first(), "t"), C(2, (p) => p.locator("main").getByText("Tenders", { exact: true }).first(), "l"), C(3, (p) => p.getByText("Menu preview"), "l")]);
  await shot(page, "b6b_role_save", [C(1, btn(/Save permissions/), "l")], { scrollTo: (p) => p.getByRole("button", { name: /Save permissions/ }), offset: 600 });
  await go(page, "/admin/audit");
  await shot(page, "b7_audit", [C(1, nm("user"), "t"), C(2, nm("event"), "t"), C(3, btn(/Filter/), "r")]);
};

// ---------- C. Approvals ----------
G.approvals = async (b) => {
  const { page } = await newSession(b, "admin");
  await go(page, "/admin/approval-workflows");
  await shot(page, "c1_workflows", [C(1, lnk(/New workflow/), "l"), C(2, (p) => p.locator("main").getByRole("link", { name: "Tender submission review" }).first(), "l"), C(3, btn(/^Clone$/), "l")]);
  await go(page, "/admin/approval-workflows/1");
  await shot(page, "c2_workflow_levels", [C(1, nm("document_type"), "t"), C(2, btn(/Add level/), "l"), C(3, (p) => p.getByRole("button", { name: "Move level 1 up" }), "l"), C(4, btn(/Save workflow/), "l")]);
  await shot(page, "c3_workflow_conditions", [C(1, nm("condition_min_amount"), "t"), C(2, nm("condition_department_id"), "t")], { scrollTo: (p) => p.locator("[name=condition_min_amount]") });
  const m = await newSession(b, "mgmt");
  await go(m.page, "/approvals");
  await shot(m.page, "c4_inbox", [C(1, lnk(/Pending for me/), "t"), C(2, (p) => p.locator("main").getByRole("link", { name: /loss/ }).first(), "l")]);
  await go(m.page, "/tenders/11?tab=approvals");
  await shot(m.page, "c5_tender_approvals_tab", [C(1, (p) => p.getByText("Tender submission approval").first(), "l"), C(2, (p) => p.getByText(/Level 2 · Finance review/), "t")]);
};

// ---------- D. Clients ----------
G.clients = async (b) => {
  const { page } = await newSession(b, "admin");
  await go(page, "/clients");
  await shot(page, "d1_clients", [C(1, btn(/New client/), "l"), C(2, nm("q"), "tl")]);
  await btn(/New client/)(page).click(); await page.waitForTimeout(700);
  await fill(page, MODAL, "name", "Gulf Marine Works (demo)"); await fill(page, MODAL, "type", 1);
  await fill(page, MODAL, "contact_person", "Hana Al Suwaidi"); await fill(page, MODAL, "email", "hana.suwaidi@gulfmarine-demo.ae");
  await fill(page, MODAL, "phone", "+971 4 555 0142"); await fill(page, MODAL, "address", "Port Rashid, Dubai");
  await shot(page, "d2_client_new", [C(1, mnm("name"), "l"), C(2, mnm("contact_person"), "l"), C(3, mnm("email"), "l"), C(4, mbtn(/Save client/), "t")]);
  await page.locator(MODAL).getByRole("button", { name: /Save client/ }).click(); await settle(page, 1500);
  await go(page, "/clients");
  await shot(page, "d3_client_created", [C(1, (p) => p.locator("main").getByText("Gulf Marine Works").first(), "l")]);
  await go(page, "/clients/1");
  await shot(page, "d4_client_detail", [C(1, tab(/^Overview/), "t"), C(2, tab(/Portal access/), "t"), C(3, (p) => p.locator("main").getByRole("link", { name: /^TND-2026-001/ }).first(), "l")]);
  await go(page, "/clients/1?tab=portal");
  await shot(page, "d5_client_portal_access", [C(1, nm("slug"), "t"), C(2, btn(/Show financials/), "t"), C(3, btn(/Add portal user/), "l"), C(4, btn(/Open portal as client/), "l")]);
  await btn(/Add portal user/)(page).click(); await page.waitForTimeout(700);
  await shot(page, "d6_client_portal_user", [C(1, mnm("name"), "l"), C(2, mnm("email"), "l")]);
};

// ---------- E. Tenders ----------
G.tenders = async (b) => {
  const { page } = await newSession(b, "admin");
  await go(page, "/tenders");
  await shot(page, "e1_tenders_kanban", [C(1, lnk(/New tender/), "l"), C(2, lnk(/^Table/), "l"), C(3, nm("status"), "t")]);
  await go(page, "/tenders?view=table");
  await shot(page, "e2_tenders_table", [C(1, nm("status"), "t"), C(2, lnk(/New tender/), "l")]);
  await go(page, "/tenders/new");
  await fill(page, FORM, "title", "Jumeirah Beach Road drainage upgrade – 6 km");
  await fill(page, FORM, "category", "road");
  await page.locator("[name=client_id]").selectOption({ label: "Gulf Marine Works (demo)" }).catch(() => {});
  await fill(page, FORM, "location", "Jumeirah, Dubai"); await fill(page, FORM, "quantity", "6"); await fill(page, FORM, "quantity_unit", "km");
  await fill(page, FORM, "estimated_value", "12500000"); await fill(page, FORM, "submission_deadline", "2026-12-28");
  await shot(page, "e3_tender_new", [C(1, nm("title"), "l"), C(2, nm("client_id"), "tr"), C(3, nm("estimated_value"), "t"), C(4, nm("submission_deadline"), "t"), C(5, btn(/Create tender/), "r")]);
  await page.getByRole("button", { name: "Create tender" }).click();
  await page.waitForURL(/\/tenders\/\d+/); await settle(page, 1000);
  const id = page.url().match(/tenders\/(\d+)/)[1]; console.log("new tender id", id);
  await shot(page, "e4_tender_overview_draft", [C(1, css("main ol, main [class*=stepper], main > div:nth-of-type(2)"), "tl"), C(2, btn(/Start preparation/), "t"), C(3, tab(/^Departments/), "t")]);
  await page.getByRole("button", { name: "Start preparation" }).click(); await settle(page, 1200);
  await go(page, `/tenders/${id}?tab=departments`);
  await shot(page, "e5_departments_new", [C(1, tab(/^Departments/), "t"), C(2, (p) => p.locator("textarea[name=content]").first(), "l"), C(3, (p) => p.locator("select[name=status]").first(), "t"), C(4, btn(/Save section/), "t")]);
  await go(page, "/tenders/12?tab=departments");
  await shot(page, "e5b_departments", [C(1, (p) => p.locator("select[name=assignee_id]").first(), "t"), C(2, (p) => p.locator("select[name=status]").first(), "t"), C(3, btn(/Add section/), "l")]);
  await go(page, "/tenders/10?tab=budget");
  await shot(page, "e6_budget", [C(1, btn(/Bulk markup/), "l"), C(2, (p) => p.locator("input[data-col=margin_pct]").first(), "t"), C(3, btn(/Import CSV/), "t"), C(4, btn(/^Add line/), "r")]);
  await go(page, "/tenders/10?tab=budget");
  await shot(page, "e6b_budget_scrolled", [C(1, (p) => p.locator("input[data-col=quantity]").first(), "t"), C(2, (p) => p.locator("input[data-col=unit_cost]").first(), "t"), C(3, (p) => p.locator("input[data-col=margin_pct]").first(), "t")], { scrollTo: (p) => p.locator("input[data-col=quantity]") });
  await go(page, "/tenders/11?tab=approvals");
  await shot(page, "e7_tender_approvals", [C(1, tab(/^Approvals/), "t"), C(2, css("[data-approval-panel]"), "tl")]);
  await go(page, "/tenders/8?tab=commercial");
  await shot(page, "e8_commercial", [C(1, btn(/Log negotiation/), "l"), C(2, btn(/Submit R2 for approval/), "l"), C(3, tab(/^Commercial/), "t")]);
  await go(page, "/tenders/10");
  await shot(page, "e9_overview_approved", [C(1, btn(/Submit to client/), "t"), C(2, css("main section:first-of-type, main > div:nth-of-type(2)"), "tl")]);
  await go(page, "/tenders/9");
  await shot(page, "e10_overview_submitted", [C(1, btn(/Move to negotiation/), "t"), C(2, btn(/Mark Won/), "t"), C(3, btn(/Mark Lost/), "t")]);
  await btn(/Mark Won/)(page).click(); await page.waitForTimeout(800);
  await fill(page, MODAL, "start_date", "2027-01-15"); await fill(page, MODAL, "end_date", "2027-09-30"); await fill(page, MODAL, "manager_id", 2);
  await shot(page, "e11_mark_won", [C(1, mnm("start_date"), "l"), C(2, mnm("manager_id"), "l"), C(3, mbtn(/Mark won and create project/), "t")]);
  await page.keyboard.press("Escape"); await go(page, "/tenders/9");
  await btn(/Mark Lost/)(page).click(); await page.waitForTimeout(800);
  await shot(page, "e12_mark_lost", [C(1, (p) => p.locator(MODAL).locator("select, input").first(), "l"), C(2, mbtn(/Mark lost|Confirm|Save/), "t")]);
  await go(page, "/lost-analysis");
  await shot(page, "e13_loss_register", [C(1, nm("q"), "l"), C(2, lnk(/^TND-2026-007/), "l")]);
  await go(page, "/lost-analysis/5");
  await shot(page, "e14_loss_detail", [C(1, nm("primary_reason"), "t"), C(2, nm("winner_price"), "t"), C(3, nm("lessons_learned"), "t"), C(4, btn(/Save analysis/), "t")]);
  await go(page, "/tenders/1");
  await shot(page, "e15_won_tender", [C(1, (p) => p.locator("main").getByText(/Won/).first(), "r"), C(2, lnk(/^PRJ-2026-001/), "l")]);
};

// ---------- F. Projects ----------
G.projects = async (b) => {
  const { page } = await newSession(b, "admin");
  await go(page, "/projects");
  await shot(page, "f1_projects_cards", [C(1, lnk(/^Table/), "l"), C(2, lnk(/^Map/), "l"), C(3, nm("status"), "t"), C(4, lnk(/PRJ-2026-003/), "tl")]);
  await go(page, "/projects/3");
  await shot(page, "f2_project_overview", [C(1, (p) => p.locator("main").getByRole("heading").first(), "l"), C(2, tab(/^Stages/), "t"), C(3, tab(/^Map/), "t"), C(4, tab(/^Subcontracts/), "t")]);
  await go(page, "/projects/3?tab=stages");
  await shot(page, "f3_stages", [C(1, btn(/Add stage/), "l"), C(2, btn(/Split route/), "l"), C(3, (p) => p.locator("main").getByText(/S1 · Reach A/).first(), "l")]);
  await btn(/Add stage/)(page).click(); await page.waitForTimeout(700);
  await fill(page, MODAL, "code", "S6"); await fill(page, MODAL, "name", "Commissioning & handover");
  await fill(page, MODAL, "planned_quantity", "0.4"); await fill(page, MODAL, "chainage_from", "12.3"); await fill(page, MODAL, "chainage_to", "12.7");
  await fill(page, MODAL, "planned_start", "2026-12-01"); await fill(page, MODAL, "planned_end", "2027-01-15"); await fill(page, MODAL, "budget_amount", "180000");
  await shot(page, "f4_stage_new", [C(1, mnm("name"), "l"), C(2, mnm("planned_quantity"), "l"), C(3, mnm("chainage_from"), "l"), C(4, mnm("budget_amount"), "l"), C(5, mbtn(/Create stage/), "t")]);
  await page.locator(MODAL).getByRole("button", { name: /Create stage/ }).click(); await settle(page, 1500);
  // second stage used later for the supplier tender route
  await btn(/Add stage/)(page).click(); await page.waitForTimeout(700);
  await fill(page, MODAL, "code", "S7"); await fill(page, MODAL, "name", "Signage & road furniture");
  await fill(page, MODAL, "planned_quantity", "0.8"); await fill(page, MODAL, "chainage_from", "12.7"); await fill(page, MODAL, "chainage_to", "13.5"); await fill(page, MODAL, "budget_amount", "260000");
  await page.locator(MODAL).getByRole("button", { name: /Create stage/ }).click(); await settle(page, 1500);
  await go(page, "/projects/3?tab=stages");
  await shot(page, "f5_stages_after", [C(1, (p) => p.locator("main").getByText(/S6 · Commissioning/).first(), "l"), C(2, (p) => p.locator("main").getByText(/S7 · Signage/).first(), "l")], { scrollTo: (p) => p.getByText(/S7 · Signage/) });
  await go(page, "/projects/2?tab=subprojects");
  await shot(page, "f6_subprojects", [C(1, tab(/^Sub-projects/), "t"), C(2, (p) => p.locator("main").getByText(/Fibre Link/).first(), "l")]);
  await go(page, "/projects/3?tab=map", 2500);
  await shot(page, "f7_map", [C(1, lnk(/Edit map/), "l"), C(2, lnk(/Open in Live Ops Map/), "l"), C(3, css(".leaflet-container"), "c")], { wait: 2500 });
  await go(page, "/projects/3?tab=map&edit=1", 2500);
  await shot(page, "f8_map_edit", [C(1, css(".leaflet-pm-toolbar, .leaflet-control-container .leaflet-top.leaflet-left"), "r"), C(2, nm("n"), "t"), C(3, nm("chainages"), "t")], { wait: 2000 });
  await go(page, "/projects/3?tab=budget");
  await shot(page, "f9_budget", [C(1, tab(/Budget & Cost/), "t"), C(2, btn(/Add manual cost/), "l")]);
  await go(page, "/projects/3?tab=progress");
  await shot(page, "f10_progress", [C(1, btn(/Add report/), "l"), C(2, btn(/^Verify$/), "t"), C(3, btn(/^Reject$/), "t")]);
  await go(page, "/projects/3?tab=delays");
  await shot(page, "f11_delays", [C(1, tab(/Delays & Issues/), "t"), C(2, btn(/Raise issue/), "l")], { scrollTo: (p) => p.getByText("Who is failing"), offset: 100 });
  await go(page, "/projects/3?tab=documents");
  await shot(page, "f12_documents", [C(1, btn(/Upload/), "l")]);
};

// ---------- G. Suppliers ----------
G.suppliers = async (b) => {
  const pub = await b.newContext({ baseURL: "http://localhost:3151", viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  const pp = await pub.newPage(); pp.setDefaultTimeout(60000);
  await go(pp, "/suppliers");
  await shot(pp, "g1_suppliers_landing", [C(1, (p) => p.getByRole("link", { name: /Register your company/ }).nth(1), "r"), C(2, (p) => p.getByRole("link", { name: /^Sign in$/ }).nth(1), "r"), C(3, (p) => p.getByText("Where do you want to register?"), "l")]);
  await go(pp, "/suppliers/register");
  await shot(pp, "g2_supplier_register", [C(1, (p) => p.getByText("United Arab Emirates").first(), "l"), C(2, (p) => p.getByPlaceholder(/Al Batinah/), "l"), C(3, (p) => p.getByPlaceholder("you@company.com"), "l")]);
  await go(pp, "/suppliers/login");
  await shot(pp, "g3_supplier_login", [C(1, css("[name=email]"), "l"), C(2, css("[name=password]"), "l"), C(3, (p) => p.getByRole("button", { name: /sign in/i }).first(), "r")]);
  const { page } = await newSession(b, "supplier");
  await go(page, "/p/gulf-trench/registration");
  await shot(page, "g4_registration_wizard", [C(1, (p) => p.getByText("Your registration").first(), "l"), C(2, (p) => p.getByText("Review history"), "l")]);
  const a = await newSession(b, "admin");
  const s = a.page;
  await go(s, "/subcontractors");
  await shot(s, "g5_suppliers_list", [C(1, lnk(/New subcontractor/), "l"), C(2, lnk(/^Registrations/), "t"), C(3, nm("status"), "t")]);
  await go(s, "/subcontractors/new");
  await fill(s, FORM, "name", "Najm Al Sahra Civil Works LLC"); await fill(s, FORM, "trade", "Civil & road works"); await fill(s, FORM, "contact_person", "Omar Bin Hamad");
  await fill(s, FORM, "email", "omar@najmalsahra-demo.ae"); await fill(s, FORM, "phone", "+971 50 555 0188"); await fill(s, FORM, "trade_license_no", "CN-1893021");
  await shot(s, "g6_subcontractor_new", [C(1, nm("name"), "l"), C(2, nm("trade_license_no"), "l"), C(3, nm("email"), "l"), C(4, btn(/Create subcontractor/), "r")]);
  await go(s, "/subcontractors/registrations");
  await shot(s, "g7_registrations_queue", [C(1, (p) => p.getByText(/New \/ Submitted/).first(), "t"), C(2, (p) => p.getByText(/Referred back/).first(), "t"), C(3, (p) => p.locator("main").getByRole("link", { name: /Fujairah Fibre/ }), "l")]);
  await go(s, "/subcontractors/8/registration");
  await shot(s, "g8_registration_review", [C(1, (p) => p.getByText("Company details").first(), "l"), C(2, (p) => p.getByRole("button", { name: "Accept" }).first(), "t"), C(3, (p) => p.getByRole("button", { name: "Query" }).first(), "t"), C(4, (p) => p.getByText("Decision").first(), "l")]);
  await shot(s, "g9_registration_decision", [C(1, (p) => p.getByRole("button", { name: "Refer back" }), "l"), C(2, (p) => p.getByRole("button", { name: "Approve registration" }), "l"), C(3, (p) => p.getByRole("button", { name: "Reject registration" }), "l")], { scrollTo: (p) => p.getByText("Decision").first(), offset: 120 });
  await go(s, "/subcontractors/3");
  await shot(s, "g10_supplier_profile", [C(1, tab(/^Profile/), "t"), C(2, tab(/^Documents/), "t"), C(3, tab(/^Onboarding/), "t"), C(4, tab(/Portal access/), "t")]);
  await go(s, "/subcontractors/3?tab=documents");
  await shot(s, "g11_supplier_documents", [C(1, btn(/Upload|Add document/), "l")]);
  await go(s, "/subcontractors/3?tab=onboarding");
  await shot(s, "g12_supplier_onboarding", [C(1, tab(/^Onboarding/), "t")]);
  await go(s, "/subcontractors/3?tab=portal");
  await shot(s, "g13_supplier_portal_access", [C(1, nm("slug"), "t"), C(2, btn(/Add portal user/), "l"), C(3, btn(/Open portal as subcontractor/), "l")]);
  await go(s, "/subcontractors/categories");
  await shot(s, "g14_categories", [C(1, btn(/Add category/), "l")]);
  await go(s, "/subcontractors/document-types");
  await shot(s, "g15_doc_types", [C(1, btn(/Add document type/), "l")]);
};


const optIndex = async (page, scope, name, re) => {
  const el = page.locator(`${scope} [name=${name}]`).first();
  const opts = await el.evaluate((e) => [...e.options].map((o) => [o.value, o.text]));
  const hit = opts.find(([v, t]) => re.test(t));
  if (hit) await el.selectOption(hit[0]); else console.log("  ?? option not found", name, re);
};

// ---------- H. Assign work ----------
G.assign = async (b) => {
  const { page } = await newSession(b, "admin");
  await go(page, "/projects/3?tab=subcontracts");
  await shot(page, "h1_two_routes", [C(1, btn(/Assign directly/), "l"), C(2, lnk(/Float a tender/), "l"), C(3, tab(/^Subcontracts/), "t")]);
  await btn(/Assign directly/)(page).click(); await page.waitForTimeout(800);
  await optIndex(page, MODAL, "subcontractor_id", /Blue Horizon/); await optIndex(page, MODAL, "stage_id", /S6/);
  await fill(page, MODAL, "scope", "Commissioning survey, as-built drawings and handover pack");
  await fill(page, MODAL, "quantity", "0.4"); await fill(page, MODAL, "unit_rate", "450000"); await fill(page, MODAL, "contract_value", "180000");
  await fill(page, MODAL, "start_date", "2026-12-05"); await fill(page, MODAL, "end_date", "2027-01-15");
  await fill(page, MODAL, "advance_pct", "10"); await fill(page, MODAL, "retention_pct", "5"); await fill(page, MODAL, "payment_days", "45");
  await shot(page, "h2_direct_form", [C(1, mnm("subcontractor_id"), "l"), C(2, mnm("stage_id"), "l"), C(3, mnm("contract_value"), "l"), C(4, mnm("retention_pct"), "t"), C(5, mbtn(/Create subcontract/), "t")]);
  await page.locator(MODAL).getByRole("button", { name: /Create subcontract/ }).click(); await settle(page, 1500);
  await go(page, "/projects/3?tab=subcontracts");
  await shot(page, "h3_direct_result", [C(1, (p) => p.getByText(/Blue Horizon/).first(), "l")], { scrollTo: (p) => p.getByText(/Blue Horizon/).first(), offset: 330 });
};

// ---------- I. Procurement ----------
G.procurement = async (b) => {
  const { page } = await newSession(b, "procurement");
  await go(page, "/procurement");
  await shot(page, "i1_procurement_list", [C(1, lnk(/New supplier tender/), "l"), C(2, lnk(/^Templates/), "l"), C(3, lnk(/Award pending/), "t"), C(4, lnk(/^RFX-2026-043/), "l")]);
  await go(page, "/procurement/setup/templates");
  await shot(page, "i2_templates", [C(1, lnk(/Telecom civil/), "l"), C(2, btn(/Duplicate/), "l")]);
  await lnk(/Telecom civil/)(page).click(); await settle(page, 1000);
  await shot(page, "i3_template_detail", [C(1, (p) => p.locator("main h1, main h2").first(), "l")]);
  await go(page, "/procurement/new?project=3");
  const canCreate = (await page.locator("input[name=stage]:not([disabled])").count()) > 0;
  if (canCreate) await page.locator("input[name=stage]:not([disabled])").last().check();
  await fill(page, FORM, "title", "Signage & road furniture – Al Ain Road (S7)");
  await page.locator("[name=category_id]").selectOption({ index: 1 }).catch(() => {});
  await page.locator("[name=template_id]").selectOption({ index: 1 }).catch(() => {});
  if (canCreate) await shot(page, "i4_new_tender", [C(1, nm("project"), "l"), C(2, (p) => p.locator("input[name=stage]").last(), "l"), C(3, nm("title"), "l"), C(4, nm("template_id"), "l"), C(5, btn(/Create draft/), "r")]);
  if (canCreate) { await page.getByRole("button", { name: /Create draft/ }).click(); await page.waitForURL(/\/procurement\/\d+/, { timeout: 60000 }).catch(() => {}); await settle(page, 1200); }
  const id = (page.url().match(/procurement\/(\d+)/) || [])[1] || process.env.NEWRFX; console.log("new rfx", id, page.url());
  await go(page, `/procurement/${id}/edit`);
  await shot(page, "i5_edit_details", [C(1, nm("title"), "l"), C(2, nm("procedure"), "l"), C(3, btn(/^Save$/), "r")]);
  await fill(page, FORM, "publish_at", "2026-12-04T09:00"); await fill(page, FORM, "clarification_deadline", "2026-12-14T17:00"); await fill(page, FORM, "closing_at", "2026-12-21T10:00"); await fill(page, FORM, "opening_at", "2026-12-21T14:00");
  await shot(page, "i6_edit_dates", [C(1, nm("closing_at"), "t"), C(2, nm("opening_at"), "t"), C(3, btn(/Save dates/), "r")], { scrollTo: (p) => p.locator("[name=closing_at]"), offset: 260 });
  await page.getByRole("button", { name: /Save dates/ }).click(); await settle(page, 1200);
  await shot(page, "i7_edit_boq", [C(1, btn(/Rebuild from budget lines/), "l"), C(2, btn(/Save BOQ/), "r")], { scrollTo: (p) => p.getByRole("button", { name: /Save BOQ/ }), offset: 600 });
  await shot(page, "i8_edit_committee", [C(1, btn(/Add \/ update member/), "l")], { scrollTo: (p) => p.getByRole("button", { name: /Add \/ update member/ }), offset: 500 });
  await shot(page, "i9_submit_approval", [C(1, btn(/Submit for approval/), "l")], { before: (p) => p.evaluate(() => window.scrollTo(0, document.body.scrollHeight)) });
  await page.getByRole("button", { name: /Submit for approval/ }).click(); await settle(page, 1800);
  await go(page, `/procurement/${id}?tab=approvals`);
  await shot(page, "i10_after_submit", [C(1, tab(/^Approvals/), "t")]);
  await go(page, "/procurement/35");
  await shot(page, "i11_published_overview", [C(1, tab(/^Suppliers/), "t"), C(2, tab(/^Clarifications/), "t"), C(3, tab(/^Addenda/), "t")]);
  await go(page, "/procurement/35?tab=suppliers");
  await shot(page, "i12_suppliers_sealed", [C(1, tab(/^Suppliers/), "t")]);
  await go(page, "/procurement/38");
  await shot(page, "i13_closed", [C(1, tab(/^Opening/), "t")]);
  await go(page, "/procurement/39?tab=opening");
  await shot(page, "i14_opening", [C(1, tab(/^Opening/), "t")]);
  await go(page, "/procurement/41?tab=evaluation");
  await shot(page, "i15_evaluation", [C(1, tab(/^Evaluation/), "t"), C(2, btn(/^Compliant$/), "t"), C(3, btn(/^Non-compliant$/), "t")]);
  await go(page, "/procurement/41?tab=comparison");
  await shot(page, "i16_comparison", [C(1, tab(/^Comparison/), "t")]);
  await go(page, "/procurement/42?tab=award");
  await shot(page, "i17_recommendation", [C(1, tab(/^Recommendation/), "t")]);
  await go(page, "/procurement/43?tab=approvals");
  await shot(page, "i18_award_approval", [C(1, tab(/^Approvals/), "t")]);
  await go(page, "/procurement/10");
  await shot(page, "i19_awarded", [C(1, (p) => p.getByText(/Awarded/).first(), "r")]);
  await go(page, "/projects/3?tab=subcontracts");
  await shot(page, "i20_assignment_via_tender", [C(1, (p) => p.getByText(/Tender RFX-2026-010/).first(), "l")]);
};

// ---------- J. Supplier portal ----------
G.sportal = async (b) => {
  const { page } = await newSession(b, "supplier");
  const S = "/p/gulf-trench";
  await go(page, S);
  await shot(page, "j1_supplier_dashboard", [C(1, (p) => p.locator("aside").getByRole("link", { name: /Projects/ }), "r"), C(2, (p) => p.locator("aside").getByRole("link", { name: /Tenders/ }), "r"), C(3, (p) => p.locator("aside").getByRole("link", { name: /Invoices/ }), "r")]);
  await go(page, S + "/projects");
  await shot(page, "j2_supplier_projects", [C(1, (p) => p.locator("main").getByRole("link", { name: /^SC-012/ }).first(), "l")]);
  await lnk(/^SC-012/)(page).first().click(); await settle(page, 1200);
  await shot(page, "j3_supplier_project_detail", [C(1, (p) => p.locator("main h1").first(), "l")]);
  await go(page, S + "/progress");
  await shot(page, "j4_progress_list", [C(1, lnk(/New update/), "l")]);
  await go(page, S + "/progress/new");
  await page.locator("[name=assignment_id]").first().selectOption({ index: 0 }).catch(() => {});
  await fill(page, FORM, "quantity_done", "0.35"); await fill(page, FORM, "work_done", "Trenching and duct laying completed between CH 5+100 and CH 5+450; backfill compacted.");
  await shot(page, "j5_progress_new", [C(1, nm("report_date"), "t"), C(2, nm("quantity_done"), "t"), C(3, nm("work_done"), "t"), C(4, btn(/Add trade/), "t")]);
  await shot(page, "j6_progress_submit", [C(1, nm("photos"), "t"), C(2, btn(/Submit progress update/), "r")], { scrollTo: (p) => p.getByRole("button", { name: /Submit progress update/ }).last(), offset: 600 });
  await go(page, S + "/invoices");
  await shot(page, "j7_invoices_list", [C(1, lnk(/New invoice/), "l"), C(2, lnk(/^SC-010-INV-07/), "l")]);
  await go(page, S + "/invoices/new");
  await shot(page, "j8_invoice_new", [C(1, btn(/This month/), "t"), C(2, nm("sub_invoice_ref"), "t"), C(3, nm("period_from"), "t")]);
  await shot(page, "j9_invoice_lines", [C(1, btn(/Fill to contract/), "l"), C(2, nm("line_this_qty"), "t"), C(3, btn(/Submit invoice/), "r")], { scrollTo: (p) => p.locator("[name=line_this_qty]").first(), offset: 280 });
  await go(page, S + "/invoices");
  await lnk(/^SC-010-INV-07/)(page).first().click(); await settle(page, 1200);
  await shot(page, "j10_invoice_detail", [C(1, (p) => p.locator("main h1").first(), "l")]);
  await go(page, S + "/certificates");
  await shot(page, "j11_certificates", [C(1, lnk(/Request certificate/), "l"), C(2, lnk(/^Issued/), "t")]);
  await go(page, S + "/issues");
  await shot(page, "j12_issues", [C(1, lnk(/Raise issue/), "l")]);
  await go(page, S + "/payments");
  await shot(page, "j13_payments", [C(1, lnk(/Export CSV/), "l"), C(2, nm("assignment"), "t")]);
  await go(page, S + "/tenders");
  await shot(page, "j14_tenders_opps", [C(1, lnk(/^Opportunities/), "t"), C(2, lnk(/^My bids/), "t"), C(3, lnk(/^Awarded/), "t")]);
  await go(page, S + "/tenders?tab=bids");
  await shot(page, "j15_my_bids", [C(1, lnk(/^My bids/), "t")]);
  await go(page, S + "/tenders/35");
  await shot(page, "j16_tender_page", [C(1, lnk(/Start bid|Continue my bid/), "l"), C(2, btn(/^Interested$/), "t")]);
  await go(page, S + "/tenders/35/bid");
  await shot(page, "j17_bid_step1", [C(1, lnk(/1 Technical envelope/), "t"), C(2, lnk(/2 Commercial envelope/), "t"), C(3, lnk(/3 Review/), "t")]);
  await lnk(/2 Commercial envelope/)(page).click(); await settle(page, 1000);
  for (const el of await page.locator("main table input").all()) { try { await el.fill("95"); } catch {} }
  await shot(page, "j18_bid_step2", [C(1, lnk(/2 Commercial envelope/), "t")]);
  await lnk(/3 Review/)(page).click(); await settle(page, 1000);
  await shot(page, "j19_bid_step3", [C(1, lnk(/3 Review/), "t")]);
  await go(page, S + "/team");
  await shot(page, "j20_team", [C(1, btn(/Invite user/), "l")]);
  const om = await newSession(b, "supplierOm");
  await go(om.page, "/p/al-hajar");
  await shot(om.page, "j21_supplier_oman", [C(1, (p) => p.getByText(/OMR/).first(), "r")]);
};

// ---------- K. Staff: progress -> invoice -> payment ----------
G.invoices = async (b) => {
  const { page } = await newSession(b, "admin");
  await go(page, "/projects/3?tab=progress");
  await shot(page, "k1_verify_progress", [C(1, btn(/^Verify$/), "t"), C(2, btn(/^Reject$/), "t")]);
  await go(page, "/invoices");
  await shot(page, "k2_invoice_queue", [C(1, lnk(/^Submitted/), "t"), C(2, lnk(/^Certified/), "t"), C(3, lnk(/^Paid/), "t")]);
  await go(page, "/invoices/33");
  await shot(page, "k3_invoice_detail_submitted", [C(1, btn(/^Review$/), "t"), C(2, btn(/^Certify$/), "t"), C(3, btn(/^Reject$/), "t"), C(4, lnk(/Download PDF/), "l")]);
  await shot(page, "k4_invoice_usd", [C(1, (p) => p.getByText(/≈ USD/).first(), "l")], { scrollTo: (p) => p.getByText(/≈ USD/).first(), offset: 400 });
  await go(page, "/invoices/25");
  await shot(page, "k5_invoice_certified", [C(1, (p) => p.getByRole("button", { name: /Invoice approval/ }).first(), "l")]);
  await go(page, "/invoices/24");
  await shot(page, "k6_invoice_approval_panel", [C(1, (p) => p.getByRole("button", { name: /^Approve$/ }).first(), "t"), C(2, (p) => p.getByRole("button", { name: /Payment approval/ }).first(), "t")], { scrollTo: (p) => p.getByRole("button", { name: /^Approve$/ }).first(), offset: 400 });
  await go(page, "/invoices?status=approved");
  await shot(page, "k7_mark_paid", [C(1, btn(/Mark paid/), "l")]);
  await btn(/Mark paid/)(page).first().click().catch(() => {}); await page.waitForTimeout(900);
  await shot(page, "k8_pay_modal", [C(1, (p) => p.locator(MODAL).locator("input, select").first(), "l"), C(2, (p) => p.locator(MODAL).getByRole("button").last(), "t")]);
  await go(page, "/invoices/15");
  await shot(page, "k9_invoice_paid", [C(1, (p) => p.getByText(/Paid/).first(), "r")]);
  // invoice PDF -> PNG (fetched with the session, rasterised by the deck pipeline)
  const r = await page.request.get("/invoices/15/pdf");
  const fs = await import("node:fs"); fs.writeFileSync(new URL("../screenshots/invoice-15.pdf", import.meta.url), await r.body());
  await go(page, "/projects/3?tab=invoices");
  await shot(page, "l1_certificates_staff", [C(1, btn(/New certificate/), "l"), C(2, btn(/^Issue$/), "t")], { scrollTo: (p) => p.getByRole("button", { name: /New certificate/ }), offset: 150 });
  await btn(/New certificate/)(page).click(); await page.waitForTimeout(800);
  await shot(page, "l2_certificate_new", [C(1, mnm("cert_type"), "l"), C(2, mnm("percent"), "l"), C(3, mbtn(/Save certificate/), "t")]);
};

// ---------- M. Client portal ----------
G.cportal = async (b) => {
  const { page } = await newSession(b, "client");
  const S = "/c/rta";
  await go(page, S, 2500);
  await shot(page, "m1_client_dashboard", [C(1, (p) => p.locator("aside").getByRole("link", { name: /Projects/ }).first(), "r"), C(2, (p) => p.locator("aside").getByRole("link", { name: /Map/ }).first(), "r")], { wait: 1500 });
  await go(page, S + "/projects");
  await shot(page, "m2_client_projects", [C(1, lnk(/^Table/), "l"), C(2, lnk(/PRJ-2026-001/), "l")]);
  await go(page, S + "/projects/1", 2500);
  await shot(page, "m3_client_project", [C(1, (p) => p.getByRole("link", { name: /^Map/ }).first(), "t"), C(2, (p) => p.getByRole("link", { name: /^Reports/ }).first(), "t")]);
  await go(page, S + "/map", 3000);
  await shot(page, "m4_client_map", [C(1, (p) => p.getByRole("button", { name: "Delay cause" }), "t"), C(2, (p) => p.getByRole("button", { name: "Play replay" }), "t")], { wait: 2000 });
  await go(page, S + "/photos");
  await shot(page, "m5_client_photos", [C(1, (p) => p.locator("main button").first(), "l")]);
  await go(page, S + "/reports");
  await shot(page, "m6_client_reports", [C(1, lnk(/Monthly progress summary/), "l"), C(2, lnk(/Project progress report/), "l")]);
  await go(page, S + "/reports/monthly");
  await shot(page, "m7_client_monthly", [C(1, (p) => p.locator("main h1").first(), "l")]);
  await go(page, S + "/issues");
  await shot(page, "m8_client_issues", [C(1, lnk(/^Open/), "t")]);
};

// ---------- N. Dashboard, map, search; O. email outbox ----------
G.misc = async (b) => {
  const { page } = await newSession(b, "admin");
  await go(page, "/", 3000);
  await shot(page, "n1_dashboard", [C(1, (p) => p.getByText("Executive dashboard"), "l"), C(2, side(/^Approvals/), "r")], { wait: 1500 });
  await shot(page, "n2_dashboard_map", [C(1, lnk(/Full screen/), "l")], { scrollTo: (p) => p.getByRole("link", { name: /Full screen/ }), offset: 200, wait: 2500 });
  await go(page, "/map", 4000);
  await shot(page, "n3_live_ops_map", [C(1, (p) => p.getByRole("button", { name: "Delay cause" }), "t"), C(2, (p) => p.getByRole("button", { name: "Plan vs Actual" }), "t"), C(3, (p) => p.getByRole("button", { name: "Play replay" }), "t")], { wait: 2500 });
  await go(page, "/map?project=3&color=delay", 4000);
  await shot(page, "n4_map_project", [C(1, (p) => p.getByRole("button", { name: "Copy share link" }), "t")], { wait: 2500 });
  await go(page, "/search?q=fibre");
  await shot(page, "n5_search", [C(1, nm("q"), "l")]);
  await go(page, "/admin/email-outbox");
  await shot(page, "o1_email_outbox", [C(1, nm("template"), "t"), C(2, nm("status"), "t")]);
  await go(page, "/tenders");
  await switcher(page).click(); await page.waitForTimeout(400);
  await page.getByText(/Oman/).last().click(); await settle(page, 1500);
  await go(page, "/projects");
  await shot(page, "n6_oman_projects", [C(1, switcher, "l")]);
  await go(page, "/tenders");
  await shot(page, "n7_oman_tenders", [C(1, switcher, "l")]);
};

const which = process.argv.slice(2);
const b = await launch();
for (const g of which) { console.log("== group", g); await G[g](b); }
await b.close();
