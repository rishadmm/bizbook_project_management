# BizBook Project — User Guide deck (build brief)

**Audience.** The product owner, who demos tomorrow to a customer, and end users. The owner's own words: *"I am confused which entry I have to put first, which master I update first, then next, next, next."*

So the deck is a **visual, step-numbered walkthrough**:
- one big flow map first
- then one section per module
- every step shows a **real screenshot** with numbered callouts (circles 1, 2, 3 on the buttons or fields to click) plus at most 3 short lines of text
- no paragraphs

Output: `user_guide/BizBook_Project_User_Guide.pptx`, with screenshots in `user_guide/screenshots/`.

## Golden order (the spine of the deck)

```
SET-UP (once)                         SELL                     DELIVER                                   GET PAID & REPORT
1 Company & Countries & FX  ─┐
2 Departments                │
3 Users & Roles              ├─►  6 Client  ─► 7 Tender ─► 8 Budget/BOQ ─► 9 Approve & Submit ─► 10 Won → Project
4 Approval workflows         │                                   │ (Lost → Loss analysis)
5 Supplier categories & docs ┘                                   ▼
                                  11 Stages / Sub-projects / Map ─► 12a Assign directly  ─┐
                                  (suppliers register & get        12b Float supplier tender ─► bids ─► evaluate ─► award ─┤
                                   approved: Registrations)                                                                ▼
                                  13 Subcontractor portal: progress ─► 14 Verify progress ─► 15 Invoice ─► certify ─► approve ─► pay
                                  16 Completion certificate ─► 17 Client portal ─► 18 Dashboard & Live Ops Map ─► 19 Approvals inbox (all along)
```

## Sections and slides

Use a 16:9 layout (LAYOUT_WIDE, 13.33 × 7.5 in).

0. **Cover.** "BizBook Project — User Guide", subtitle "Tender → Project → Subcontract → Payment", Al Noor Infrastructure LLC demo.
1. **The big picture.** The flow map above, drawn as a graphic with colored phase lanes: Set-up / Sell / Deliver / Get paid. Each box is numbered and the number matches its section.
2. **Who uses what.** Three portals as three cards:
   - Staff app (`/login`)
   - Subcontractor portal (`/p/<slug>`, `/suppliers`)
   - Client portal (`/c/<slug>`)

   Each card has an icon, 3 bullets and the demo login.
3. **Master data checklist.** "Do these first, once": a checklist graphic. Each master shows its menu path and what depends on it, for example: "Client → needed before Tender"; "Approved supplier → needed before Assignment / Tender bid"; "Approval workflow → needed before submit".
4. **One section per module.** Each section has a divider slide, then step slides with a screenshot and numbered callouts:
   - **A. Settings:** Company, Countries (UAE / Oman, currency, VAT, prefix), Currencies & FX rates (USD reporting), Departments. Also the country switcher in the top bar.
   - **B. Users, Roles & Permissions:** Users (new user, country access), Roles (permission matrix), Audit log.
   - **C. Approval workflows:** list, workflow levels (approver types, thresholds), and the Approvals inbox (approve / reject / return).
   - **D. Clients (customers):** list → new client → client detail → Portal access tab (create client user).
   - **E. Tenders (sales):**
     - tenders list → new tender → overview
     - Departments tab: sections assigned to departments
     - Budget / BOQ tab: cost lines, markup
     - Approvals tab: submit for approval
     - Commercial & Negotiation: revisions R1, R2
     - Mark Won (creates the project) / Mark Lost → Loss analysis
     - Show the tender status chain as a graphic: draft → in preparation → under review → approved → submitted → negotiation → won / lost.
   - **F. Projects:**
     - projects list → project overview
     - Stages tab (add stages, chainage, quantities)
     - Sub-projects
     - Map tab (draw the route)
     - Budget & Cost
     - Progress, Delays & Issues, Documents
   - **G. Subcontractors / Suppliers:**
     - **Path 1:** the supplier self-registers at `/suppliers` → the register wizard (8 steps as one graphic) → submitted.
     - **Path 2:** staff create one (`/subcontractors/new`).
     - Then: Registrations queue → review page (accept / query per item) → Refer back / Approve / Reject.
     - Supplier detail tabs: Profile, Documents, Onboarding, Portal access (create portal user).
     - Setup: Categories, Document types.
   - **H. Assign work: two routes.** A decision graphic: "Assign directly" vs "Float a tender". On the project Subcontracts tab, show both buttons. Direct assign form, then show the result.
   - **I. Procurement (supplier tenders).** The lifecycle graphic is: draft → approval → published → closed → opening → evaluation → recommended → award approval → awarded (assignment auto-created). Steps:
     1. Templates: steps, criteria, requirements.
     2. New supplier tender: scope, procedure, dates, BOQ, committee.
     3. Submit for approval.
     4. Supplier sees it in the portal and bids (bid workspace: 3 steps).
     5. Close & opening.
     6. Evaluation matrix.
     7. Comparison sheet.
     8. Recommendation.
     9. Award approval.
     10. Assignment created ("Awarded via tender").
   - **J. Subcontractor portal (supplier's view):**
     - dashboard → Projects
     - progress update (new)
     - invoices (new invoice)
     - certificates request, issues/RFIs, payments & statement, team
     - Tenders (opportunities, my bids)
   - **K. Progress → Invoice → Payment (staff side):**
     - verify a progress report
     - invoice list → invoice detail → certify → approve (approvals) → mark paid
     - invoice PDF, plus the USD equivalent line
     - Show the status chain as a graphic: submitted → under review → certified → approved → paid.
   - **L. Completion certificates.**
   - **M. Client portal (customer's view):** dashboard, projects, map, photos, reports (monthly, progress, schedule, issues).
   - **N. Dashboard & Live Ops Map & Search.**
   - **O. Email outbox** (Admin): what emails the system sends.
5. **Demo script (tomorrow).** One slide per phase with "click this → then this". It follows the golden order, and each step references the module slide number, e.g.:
   1. Switch country.
   2. Create client.
   3. Create tender + budget.
   4. Approve.
   5. Mark won → project.
   6. Add stages.
   7. Float supplier tender.
   8. Supplier bids (portal).
   9. Evaluate & award.
   10. Supplier posts progress & invoice.
   11. Certify & pay.
   12. Client portal view.
   13. Dashboard.
6. **Cheat-sheet (last slide).** One page: the golden order as numbered chips, the logins and the URLs.

## Design
- **Palette:** the BizBook brand: violet `635BFF` (primary), dark `111827`, light background `F6F7FB`, and accents green `16A34A`, amber `D97706`, red `DC2626`.
- **Fonts:** Calibri for the body; titles in Calibri bold (safe fonts).
- **Dark slides** for the cover, section dividers and the closing; light slides for content.
- **Motif:** numbered violet circles. The same circles are used for the flow steps and for the callouts on screenshots.
- **Screenshots:** in a rounded frame with a soft shadow. Callouts are violet circles with white numbers, placed on the screenshot over the exact element, with the matching numbered caption beside it.
- **Section dividers:** each shows the phase and a mini version of the flow map with this module highlighted.
- **Footer:** "BizBook Project · User Guide" plus the slide number, on the layout.

## Demo logins (use these only; never real passwords from mynotes/)
| Who | Where | Login |
|---|---|---|
| Admin, both countries | `/login` | `admin@alnoor.demo` / `Admin@12345` |
| Any other staff | `/login` | `<first.last>@alnoor.demo` / `Password@123` |
| Procurement UAE | `/login` | `rashid.al.mazrouei@alnoor.demo` / `Password@123` |
| Supplier UAE | `/suppliers/login` or `/p/gulf-trench` | `bilal.siddiqui@gulftrenchcabl-demo.ae` / `Portal@123` |
| Supplier Oman | `/p/al-hajar` | `said.busaidi@alhajar-demo.om` / `Portal@123` |
| Client | `/c/rta` | `khalid.mansoori@rta-demo.ae` / `Portal@123` |
