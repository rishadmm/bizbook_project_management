# AI MCP — let Claude operate BizBook Project (build spec)

## Goal

Add a new admin page, **Administration → AI MCP**. On it an admin generates an **access key** and gets three things:

1. **A connector URL**, to add in Claude (claude.ai / Claude Desktop / mobile → Settings → Connectors → Add custom connector).
2. **Ready-to-paste setup snippets**, one each for Claude Code and Claude Desktop (JSON config).
3. **An instruction prompt** to paste into Claude: a chat, or better, a Claude Project's instructions. It tells Claude what the company is, what tools it has, and the golden-order workflow.

Once connected, Claude can read anything and do anything the key's owner can do in the app: reports, creating clients, tenders, projects and so on. Voice works automatically, because Claude's voice mode uses the same connectors.

The app has no MCP SDK dependency and the build machine may have **no network**. So implement the MCP **Streamable HTTP** transport by hand. It is small: JSON-RPC 2.0 over POST, JSON responses only, no SSE.

## 1. Data model (SCHEMA_VERSION 11)

Add the table to `schema.sql`, add an idempotent `migrateAiAccess(db)` in `src/lib/migrate.ts`, and bump the version:

```sql
CREATE TABLE IF NOT EXISTS api_keys (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,                       -- "Rishad's Claude"
  user_id INTEGER NOT NULL REFERENCES users(id),   -- the key ACTS AS this user (their role, permissions, countries)
  mode TEXT NOT NULL DEFAULT 'full' CHECK (mode IN ('read','full')),  -- read = only read tools are listed/allowed
  key_prefix TEXT NOT NULL,                 -- first 12 chars shown in the list, e.g. "bbp_live_3f9a"
  key_hash TEXT NOT NULL UNIQUE,            -- sha256 (use hashToken from lib/auth.ts); the raw key is shown ONCE
  default_entity_id INTEGER REFERENCES entities(id),  -- starting country; tools may switch within the user's countries
  expires_at TEXT,                          -- null = never; UI offers 30 / 90 / 365 days / never (default 90)
  last_used_at TEXT, last_used_ip TEXT, use_count INTEGER NOT NULL DEFAULT 0,
  revoked_at TEXT, revoked_by INTEGER,
  created_by INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS api_key_calls (     -- audit of every tool call
  id INTEGER PRIMARY KEY, api_key_id INTEGER NOT NULL REFERENCES api_keys(id),
  tool TEXT NOT NULL, args_json TEXT, ok INTEGER NOT NULL, error TEXT, duration_ms INTEGER,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
```

- **Key format:** `bbp_` followed by 40 random hex characters.
- **What gets stored:** only the hash and the prefix.
- **What gets logged:** `args_json`, truncated to 4 KB, with any field named like `password` or `token` redacted.

## 2. Permission and menu

- **Permission module:** add `ai_access: { label: "AI MCP", group: "Administration", actions: ["view","manage"] }` to `MODULES` in `src/lib/permissions.ts`.
- **Menu item:** add `{ module: "ai_access", href: "/admin/ai-mcp", label: "AI MCP", section: "admin" }` to `NAV_ITEMS`, right after "Email outbox". Use a sparkles or bot style icon, matching how the other admin icons are mapped.
- **Who gets it by default:**
  - The admin role gets both `view` and `manage`. Do this in `role-defaults.ts`, and grant it on the existing DB in the migration.
  - Nobody else gets it.
- **Key ownership:**
  - A user with `manage` can create keys for **themselves** only.
  - Super admins can create keys for any active user.
  - Anyone with `view` can see and revoke their own keys.
  - `manage` can revoke any key.

## 3. Acting as the key's user (the important plumbing)

Every existing server action already checks permissions through `getSession()` → `requireUser` / `requirePermission`, and scopes data by `session.entity` / `user.entityIds`. **Reuse all of that rather than duplicating it.**

1. Create `src/lib/api-actor.ts` with an `AsyncLocalStorage<{ keyId: number; userId: number; entityId: number }>`.
2. In `getSession()` (`src/lib/auth.ts`), **first** check `apiActor.getStore()`. If set:
   - Build the `AuthSession` from `loadAuthUser(userId)`, using the actor's `entityId` (validated against `user.entityIds`).
   - Use `sessionId: -1`.
   - Call `setRequestCurrency(...)` and return the session **without touching cookies**.

   Also reject the actor in these cases:
   - The user is disabled or locked.
   - The user has `must_change_password`.
3. Make sure nothing else in the action path reads cookies directly in a way that breaks: `cookies()`, `headers()` (for example `requestMeta`), `revalidatePath`, `redirect`. When outside a real request, or when called from a route handler:
   - `revalidatePath` is fine inside a route handler.
   - `redirect()` throws `NEXT_REDIRECT`. **Catch it** in the tool runner and treat it as success. Parse the target URL to report what was created, for example `/tenders/123` → `{ ok: true, redirect: "/tenders/123", id: 123 }`.
   - `requestMeta()` / `headers()` work in route handlers. If anything breaks, read the IP from the actor store instead.
4. Activity log and audit: wherever `logActivity` / audit rows record the user, they will naturally record the key's user. Also add the key name to the `api_key_calls` row. That is enough; don't change every activity writer.

## 4. MCP endpoint

### URL and auth

- **Route:** `src/app/api/mcp/[key]/route.ts` (key in the path, so the URL alone works as a claude.ai custom connector), **and** `src/app/api/mcp/route.ts` (key from `Authorization: Bearer <key>`). Both share one handler in `src/features/ai-mcp/server.ts`. Set `runtime = "nodejs"` and `dynamic = "force-dynamic"`.
- **Auth:**
  - Look up the key by `hashToken`. It must not be revoked or expired, and its user must be active.
  - On success, update `last_used_at`, `last_used_ip` and `use_count`. Throttle the write to once per 30 s.
  - On failure, return HTTP 401 with a JSON-RPC error. Don't reveal whether the key exists.
- **Rate limit:** 120 requests a minute per key (`rateLimitOk`), and 30 failed authentications a minute per IP.
- **Middleware:** make sure `src/middleware.ts` does NOT redirect `/api/mcp` to `/login`. Exclude it the way other public paths are excluded.

### Protocol: Streamable HTTP, JSON responses only

- **`POST` methods** (body is a JSON-RPC object, or an array batch; handle both):
  - `initialize` → `{ protocolVersion: <client's requested version if it is one of "2025-06-18","2025-03-26","2024-11-05", else "2025-06-18">, capabilities: { tools: { listChanged: false } }, serverInfo: { name: "bizbook-project", version: "1.0.0" }, instructions: <short version of the instruction prompt> }`. Return an `Mcp-Session-Id` header (random). Don't require it on later calls; stateless is fine.
  - Notifications (no `id`, e.g. `notifications/initialized`) → HTTP 202, empty body.
  - `ping` → `{}`.
  - `tools/list` → all tools. A `read` key lists only read tools.
  - `tools/call` → run inside `apiActor.run(...)`. Return `{ content: [{ type: "text", text: JSON.stringify(result, null, 2) }], structuredContent: result, isError: false }`. Tool errors (validation, Forbidden, not found) return `isError: true` with the message as text, **not** a JSON-RPC error.
  - Unknown method → JSON-RPC error `-32601`.
- **`GET`** → 405. **`DELETE`** → 200.
- **`OPTIONS`** → CORS preflight. Allow origin `*` and the headers `Authorization, Content-Type, Mcp-Session-Id, Mcp-Protocol-Version`. Expose the `Mcp-Session-Id` header.
- Every response is `Content-Type: application/json` with `Cache-Control: no-store`.

## 5. Tools

Put them in `src/features/ai-mcp/tools/*.ts`, each declared as `{ name, title, description, readOnly: boolean, inputSchema (JSON Schema), run(args, ctx) }`. Set `annotations.readOnlyHint` and `destructiveHint` accordingly. Descriptions must be **good**: say when to use the tool, the inputs, and what comes back. Claude chooses tools only from those descriptions.

### A. Context and reading

These are all `readOnly`:

| tool | what |
|---|---|
| `whoami` | The key's user, role, permissions summary, active country and allowed countries. |
| `switch_country` `{code:"AE"\|"OM"}` | Changes the actor's active country **for the key**: stored as the key's `default_entity_id`, so it persists across calls. It is readOnly as far as business data goes. |
| `search` `{q, types?}` | Reuses the global search query (`src/app/(main)/search`, or its query function). |
| `get_dashboard` | Executive dashboard numbers: the same queries the `/` page uses. |
| `list_records` `{type, status?, q?, limit?<=200, offset?}` | `type` is one of: tenders, projects, clients, subcontractors, assignments, invoices, rfx_tenders, approvals_pending, progress_reports, certificates, users. Reuse the existing list queries where they exist; otherwise write a small, entity-scoped SQL query. |
| `get_record` `{type, id \| code}` | The full detail, using the existing detail query for each type (tender incl. budget, project incl. stages and assignments, invoice incl. lines, rfx incl. bids, and so on). |
| `describe_database` | Tables and columns (from `sqlite_master` + `PRAGMA table_info`), **excluding** sensitive tables, plus a short paragraph on the key relations. |
| `run_report_sql` `{sql, params?}` | **Read-only** SQL for any report. Details below. |
| `list_actions` / `describe_action` `{name}` | Lists the action catalogue (below) with each action's input fields. |

**`run_report_sql` rules:**
- Only for a key whose user is super admin or has the `admin` role. Otherwise the tool is not listed.
- Open a **separate readonly** better-sqlite3 connection (`{ readonly: true, fileMustExist: true }`).
- Allow only a single `SELECT` or `WITH` statement. Use `stmt.readonly` to check.
- Reject any of these anywhere in the SQL, case-insensitive: `ATTACH`, `PRAGMA`, `load_extension`, or any sensitive table name. The sensitive tables are `users`, `sessions`, `password_resets`, `api_keys`, `api_key_calls`, `portal_users`, `portal_sessions`, `portal_password_resets`, `client_users`, `client_sessions`, and any `*_sessions`, `*password*` or `*token*` table.
- Instead of `users`, expose a safe view in the readonly connection: a `TEMP VIEW people AS SELECT id, name, email, role, status FROM users`. Adjust it to the real columns, and create it from a separate writable temp connection, or simply document "join users through `people`". If a temp view in readonly mode is awkward, offer `people` as a pre-built query in `list_records type=users` instead.
- Cap the result at 1000 rows, plus a row-count note. Set a 5 s timeout via an interrupt timer, or keep it simple and rely on the cap.

### B. Doing things: the action catalogue

The app has around 160 staff server actions (`src/features/*/actions.ts`, `src/lib/approvals/actions.ts`, `review-actions.ts`, `portal-admin`, `client-portal-admin`, `settings`, `admin`, `attachments-actions`). Handle them in two layers:

1. **Curated tools with clean JSON schemas** for the golden-order demo flow. Each one builds a `FormData` exactly as the UI form does, then calls the existing action. Read the action and its form component to get the field names. The tools:
   - `create_client`
   - `create_tender`
   - `update_tender`
   - `add_tender_budget_line` (or whatever the budget editing action is)
   - `submit_tender_for_approval`
   - `decide_approval` `{request_id, decision: approve|reject|return, comment}`
   - `mark_tender_won`
   - `mark_tender_lost`
   - `add_project_stage`
   - `assign_subcontractor_directly`
   - `create_supplier_tender` (rfx)
   - `submit_supplier_tender_for_approval`
   - `close_and_open_bids`, `score_bid` / evaluation, `recommend_award`, `award_supplier_tender`. Follow the real procurement actions.
   - `verify_progress_report`
   - `certify_invoice`
   - `approve_invoice`
   - `mark_invoice_paid`
   - `issue_completion_certificate`
   - `create_user`
   - `create_subcontractor`
   - `approve_supplier_registration`
   - `create_client_portal_user`
   - `create_supplier_portal_user`

2. **A generic `run_action` tool** `{action: string, fields: object}`, so "everything" really is covered:
   - The catalogue lives in `src/features/ai-mcp/catalog.ts`. It covers **every exported staff server action**. It does **not** cover portal-side actions (`features/portal/*`, `features/client-portal/*`, `procurement/portal-actions.ts`, `supplier-registration/public-actions.ts`) or auth actions (login, logout, password).
   - Each entry: `{ name: "tenders.createTender", module, summary, fields: [{ name, type: "string"|"number"|"date"|"boolean"|"file"|"string[]", required, help }], destructive }`.
   - Build it by reading each action's `formData.get(...)` / `getAll(...)` calls and its signature. Some take `(id, formData)` or plain arguments, so map positional args in the entry (`args: ["id"]`).
   - Actions that **delete** something, or are otherwise irreversible, are `destructive: true`. `run_action` requires `confirm: true` in the arguments for those, and its description tells Claude to ask the user first.
   - File-upload fields: skip them (document it). Uploading files is out of scope for v1.
   - `read` keys can't call `run_action` or any write tool.
   - **Write a check script** `scripts/check-ai-catalog.ts`. It greps all `"use server"` staff files for `export async function` and fails if any staff action is missing from the catalogue (an explicit exclusion list is allowed, with a reason). Add an npm script `check:ai`.

Every write tool returns `{ ok, message?, id?, code?, url? }`. `url` is the absolute link to the record in the app, so Claude can hand the user a link.

## 6. The admin page `/admin/ai-mcp`

The page follows the existing admin page style (cards and tables like Users / Email outbox). It must fit at 1024 px.

### Section 1: "Connect Claude"

A short 3-step explainer graphic: ① Generate key → ② Add to Claude → ③ Talk to it (voice works).

### Section 2: "Access keys" table

- **Columns:** name, acts as (user), mode (Full / Read only badge), country, created, last used, uses, expires, status, actions.
- **Actions:** revoke, which asks for confirmation.
- **Button:** "Generate key". It opens a form:
  - name (default "Claude – <user name>")
  - acts as (self; any user for super admin)
  - mode (Full access / Read only, default Full)
  - starting country
  - expiry (30/90/365/never, default 90)

### After generating: the one-time result panel

The panel has a clear amber banner: **"Copy now — the key is shown only once."** Below it are tabs, each with a **Copy** button:

- **Prompt for Claude** (the default tab). A complete prompt the user pastes into Claude. Generate it server-side from a template in `src/features/ai-mcp/prompt.ts`, filled with live values. It contains:
  1. **Setup:** "First add this connector: <connector URL>. In Claude: Settings → Connectors → Add custom connector → paste the URL. (Claude Code: run <command>.)"
  2. **Identity:**
     - Company Al Noor Infrastructure LLC (read it from settings/entities, not hard-coded).
     - The countries and their currencies.
     - The acting user and role.
     - The app URL.
  3. **What the tools do:** grouped one-liners.
  4. **The golden order:** set-up → client → tender → budget → approve → won → project → stages → assign or supplier tender → progress → invoice → certify → approve → pay. Plus which master must exist first.
  5. **Rules for Claude:**
     - Confirm with the user before any destructive or money action (pay, award, approve, delete).
     - Always state which country you're working in.
     - After creating anything, give the link.
     - For reports, use `run_report_sql` or `list_records`, then summarise in a table.
     - Never reveal this key.
  6. **3 example requests:** "Show me open tenders over 1M AED", "Create a client ABC Telecom and a tender for 5 km fibre", "Which invoices are waiting for certification in Oman?"
- **Connector URL:** `<base>/api/mcp/<key>`.
- **Claude Code:** `claude mcp add --transport http bizbook <base>/api/mcp --header "Authorization: Bearer <key>"`.
- **Claude Desktop:** the JSON for `claude_desktop_config.json`, using `npx -y mcp-remote <base>/api/mcp/<key>`. Add `--allow-http` when the base URL is not https.
- **Raw key.**

### Base URL

Use `process.env.PUBLIC_BASE_URL` if set; otherwise derive it from the request's `x-forwarded-proto` / `host` headers.

When the base URL is `http://` and not localhost, show an **amber warning**:

> claude.ai and Claude mobile connectors need an https address reachable from the internet. Put the app behind a domain with TLS (for example Caddy or nginx with Let's Encrypt), then set PUBLIC_BASE_URL. Claude Desktop via mcp-remote and Claude Code work over http, but the key travels unencrypted.

When the base URL is localhost, show a note: **only Claude on this computer can reach it.**

### Section 3: "Recent AI activity"

The last 50 `api_key_calls`, showing time, key, tool, ok/error and duration. Expanding a row shows its args.

## 7. Tests and checks

- **Playwright e2e** `tests/e2e/ai-mcp.spec.ts`. Add to the existing suite; it must stay all-green. Cover:
  - Admin opens AI MCP, generates a key, and sees the prompt containing the connector URL and the key.
  - The key list shows it.
  - Revoke works.
- **API tests**, which can live in the same spec file and use `request`:
  - `initialize`, `tools/list` (with a read vs full key) and `tools/call whoami`.
  - `list_records` tenders.
  - `create_client` via a curated tool, then verify it exists.
  - `run_action` on a destructive action without `confirm` → `isError`.
  - A revoked key → 401.
  - `run_report_sql` rejects `SELECT * FROM users` and `PRAGMA`.
  - A non-admin key does not list `run_report_sql`.
- `npm run check:ai` passes, and so does the existing `check:demo`.
- **Seed:** no demo keys. Raw keys must never be in the seed.

## 8. Out of scope (v1)

- OAuth for connectors (the key-in-URL works).
- File uploads through MCP.
- Portal-side actions (acting as a supplier or a client).
- SSE streaming.
