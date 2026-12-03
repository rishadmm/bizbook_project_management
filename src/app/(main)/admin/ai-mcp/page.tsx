import { headers } from "next/headers";
import { KeyRound, Mic, Plug, Sparkles } from "lucide-react";
import { Badge, CardSection, EmptyState, ModalButton, PageHeader, Table, TBody, TD, TH, THead, TR } from "@/components/ui";
import ActionForm from "@/components/ActionForm";
import { Button } from "@/components/ui";
import { can, requirePage } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { listEntities } from "@/lib/entities";
import { formatDate, formatDateTime } from "@/lib/format";
import { listKeys, recentCalls } from "@/features/ai-mcp/keys";
import { baseUrlFrom, isInsecureRemote, isLocalBase } from "@/features/ai-mcp/prompt";
import { ALL_TOOLS } from "@/features/ai-mcp/tools";
import { revokeKeyAction } from "./actions";
import ActivityList from "./ActivityList";
import KeyGenerator from "./KeyGenerator";

export const metadata = { title: "AI MCP" };
const TONE = { active: "green", expired: "amber", revoked: "slate" } as const;

const STEPS = [
  { icon: KeyRound, title: "1. Generate a key", text: "Choose who Claude acts as, full or read-only access and an expiry." },
  { icon: Plug, title: "2. Add it to Claude", text: "Paste the connector URL (or the Claude Code / Desktop snippet) and the instruction prompt." },
  { icon: Mic, title: "3. Talk to it", text: "Ask in chat or by voice: Claude reads reports and does the work as that user." },
];

export default async function AiMcpPage() {
  const me = await requirePage("ai_access", "view");
  const manage = can(me, "ai_access", "manage");
  const keys = listKeys(me.id, manage);
  const calls = recentCalls(me.id, manage, 50);
  const base = baseUrlFrom(await headers());
  const insecure = isInsecureRemote(base), local = isLocalBase(base);
  const users = me.isSuperAdmin ? (getDb().prepare("SELECT id, name FROM users WHERE status = 'active' ORDER BY name").all() as { id: number; name: string }[]) : [{ id: me.id, name: me.name }];
  const ents = listEntities().filter((e) => me.isSuperAdmin || me.entityIds.includes(e.id));
  return (
    <>
      <PageHeader title="AI MCP" description="Let Claude work in BizBook Project: it reads reports and does tasks as the person whose key it holds, with the same permissions." badges={<Badge tone="blue"><Sparkles size={12} />{ALL_TOOLS.length} tools</Badge>}
        actions={manage ? <KeyGenerator defaultName={`Claude - ${me.name}`} meId={me.id} isSuper={me.isSuperAdmin} users={users.map((u) => ({ value: u.id, label: u.name }))} countries={ents.map((e) => ({ value: e.id, label: `${e.flag ?? ""} ${e.country} (${e.currency})`.trim() }))} defaultCountry={me.entityIds[0] ?? ents[0]?.id} /> : undefined} />
      {insecure && <p data-testid="base-warning" className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">This app is served over <b>{base}</b>. claude.ai and Claude mobile connectors need an https address reachable from the internet: put the app behind a domain with TLS (for example Caddy or nginx with Let&apos;s Encrypt), then set PUBLIC_BASE_URL. Claude Desktop via mcp-remote and Claude Code work over http, but the key travels unencrypted.</p>}
      {local && <p data-testid="base-local" className="mb-4 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-xs text-sky-900">The connector address is <b>{base}</b>, on this computer: only Claude running on this computer can reach it. Set PUBLIC_BASE_URL to a public https address to use claude.ai or your phone.</p>}
      <CardSection title="Connect Claude" className="mb-5">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {STEPS.map((s) => (
            <div key={s.title} className="flex gap-3 rounded-xl border border-line bg-[#f8fafc] p-3.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary-50 text-primary"><s.icon size={18} /></span>
              <div className="min-w-0"><div className="text-sm font-extrabold text-dark">{s.title}</div><p className="mt-0.5 text-xs text-slate-500">{s.text}</p></div>
            </div>
          ))}
        </div>
        {!manage && <p className="mt-3 text-xs text-slate-500">You can see and revoke your own keys. Ask an administrator to generate one for you.</p>}
      </CardSection>
      <CardSection title="Access keys" subtitle={`${keys.filter((k) => k.status === "active").length} active of ${keys.length}${manage ? "" : " (yours)"}`} className="mb-5" flush>
        {keys.length === 0 ? <div className="p-5"><EmptyState title="No keys yet" description={manage ? "Generate a key to connect Claude." : "You have no keys."} /></div> : (
          <Table className="[&_td]:px-2 [&_th]:px-2">
            <THead><TR><TH>Name</TH><TH>Acts as</TH><TH>Mode</TH><TH>Last used</TH><TH>Created / expires</TH><TH>Status</TH><TH className="text-right">&nbsp;</TH></TR></THead>
            <TBody>
              {keys.map((k) => (
                <TR key={k.id} data-testid="key-row">
                  <TD><div className="max-w-[120px] truncate font-semibold text-dark" title={k.name}>{k.name}</div><div className="font-mono text-[10px] text-slate-400">{k.key_prefix}...</div></TD>
                  <TD className="text-xs"><div className="max-w-[90px] truncate" title={k.user_email ?? ""}>{k.user_name}</div><div className="text-[10px] text-slate-400">{k.entity_flag} {k.entity_code}</div></TD>
                  <TD><Badge tone={k.mode === "full" ? "blue" : "slate"}>{k.mode === "full" ? "Full" : "Read only"}</Badge></TD>
                  <TD className="text-xs text-slate-500"><div className="whitespace-nowrap">{k.last_used_at ? formatDate(k.last_used_at) : "never"}</div><div className="text-[10px] text-slate-400">{k.use_count} uses</div></TD>
                  <TD className="whitespace-nowrap text-xs text-slate-500"><div>{formatDate(k.created_at)}</div><div className="text-[10px] text-slate-400">{k.expires_at ? `exp. ${formatDate(k.expires_at)}` : "never expires"}</div></TD>
                  <TD><Badge tone={TONE[k.status]}>{k.status}</Badge></TD>
                  <TD className="text-right">{k.status !== "revoked" && (me.id === k.user_id || manage) && (
                    <ModalButton label="Revoke" title="Revoke access key" variant="danger" size="sm">
                      <ActionForm action={revokeKeyAction} className="space-y-4">
                        <input type="hidden" name="id" value={k.id} />
                        <p className="text-sm text-slate-600">Revoke <b>{k.name}</b>? Claude loses access immediately and the key cannot be restored.</p>
                        <div className="flex justify-end"><Button type="submit" variant="danger" data-testid="confirm-revoke">Revoke key</Button></div>
                      </ActionForm>
                    </ModalButton>
                  )}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </CardSection>
      <CardSection title="Recent AI activity" subtitle="The last 50 tool calls. Click a row to see what was asked." flush>
        {calls.length === 0 ? <div className="p-5"><EmptyState title="No activity yet" description="Calls made through a key appear here." /></div> : (
          <ActivityList items={calls.map((c) => ({ id: c.id, when: formatDateTime(c.created_at), key: c.key_name, user: c.user_name, tool: c.tool, ok: !!c.ok, error: c.error, ms: c.duration_ms, args: c.args_json }))} />
        )}
      </CardSection>
    </>
  );
}
