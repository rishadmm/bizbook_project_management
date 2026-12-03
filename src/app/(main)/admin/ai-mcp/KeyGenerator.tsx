"use client";
import { Check, Copy, KeyRound, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { Button, Field, Input, Modal, Select, buttonClass } from "@/components/ui";
import { cn } from "@/components/ui/cn";
import { useServerForm } from "@/components/useServerForm";
import { generateKeyAction, type GenState } from "./actions";

type Opt = { value: string | number; label: string };

function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  async function copy() {
    try { await navigator.clipboard.writeText(text); }
    catch { const t = document.createElement("textarea"); t.value = text; document.body.appendChild(t); t.select(); try { document.execCommand("copy"); } catch { /* nothing else to try */ } t.remove(); }
    setDone(true); setTimeout(() => setDone(false), 1800);
  }
  return <button type="button" onClick={copy} className={buttonClass("secondary", "sm")} data-testid="copy-btn">{done ? <Check size={14} /> : <Copy size={14} />}{done ? "Copied" : label}</button>;
}

const TABS = [
  { key: "prompt", label: "Prompt for Claude" }, { key: "url", label: "Connector URL" }, { key: "code", label: "Claude Code" }, { key: "desktop", label: "Claude Desktop" }, { key: "raw", label: "Raw key" },
] as const;
const HELP: Record<(typeof TABS)[number]["key"], string> = {
  prompt: "Paste this into a Claude chat, or better into a Claude Project's instructions. It tells Claude what the system is, which tools it has and how to work.",
  url: "Claude (claude.ai, Desktop, mobile): Settings > Connectors > Add custom connector > paste this URL. Voice mode uses the same connector.",
  code: "Run this in a terminal to add the connector to Claude Code.",
  desktop: "Add this to claude_desktop_config.json (Settings > Developer > Edit config), then restart Claude Desktop. Needs Node.js (npx).",
  raw: "The bare key, for any other MCP client. Send it as Authorization: Bearer <key>.",
};

function ResultPanel({ r, onDone }: { r: Extract<NonNullable<GenState>, { ok: true }>; onDone: () => void }) {
  const [tab, setTab] = useState<(typeof TABS)[number]["key"]>("prompt");
  const value = { prompt: r.snippets.prompt, url: r.snippets.connectorUrl, code: r.snippets.claudeCode, desktop: r.snippets.claudeDesktop, raw: r.snippets.raw }[tab];
  return (
    <div data-testid="key-result" className="min-w-0">
      <div role="alert" className="mb-3 flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-sm font-bold text-amber-900"><TriangleAlert size={18} className="mt-0.5 shrink-0" />Copy now: the key is shown only once.</div>
      {r.insecure && <p data-testid="warn-insecure" className="mb-3 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">claude.ai and Claude mobile connectors need an https address reachable from the internet. Put the app behind a domain with TLS (for example Caddy or nginx with Let&apos;s Encrypt), then set PUBLIC_BASE_URL. Claude Desktop via mcp-remote and Claude Code work over http, but the key travels unencrypted.</p>}
      {r.local && <p data-testid="note-local" className="mb-3 rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-xs text-sky-900">This address is on this computer ({r.baseUrl}): only Claude running on this computer can reach it.</p>}
      <p className="mb-2 text-xs text-slate-500">Key <b className="text-dark">{r.name}</b> created.</p>
      <div className="mb-3 flex gap-1 overflow-x-auto border-b border-line" role="tablist">
        {TABS.map((t) => (
          <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} onClick={() => setTab(t.key)} data-testid={`tab-${t.key}`}
            className={cn("-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-xs font-semibold", tab === t.key ? "border-primary font-bold text-primary" : "border-transparent text-slate-500 hover:text-slate-800")}>{t.label}</button>
        ))}
      </div>
      <div className="mb-2 flex items-start justify-between gap-3"><p className="text-xs text-slate-500">{HELP[tab]}</p><CopyButton text={value} /></div>
      <pre data-testid="key-text" className="max-h-[46vh] overflow-y-auto whitespace-pre-wrap break-all rounded-xl border border-line bg-slate-50 p-3 font-mono text-[11px] leading-relaxed text-slate-800">{value}</pre>
      <div className="mt-4 flex justify-end"><Button variant="primary" onClick={onDone} data-testid="key-done">I have copied it, close</Button></div>
    </div>
  );
}

export default function KeyGenerator({ defaultName, meId, isSuper, users, countries, defaultCountry }: {
  defaultName: string; meId: number; isSuper: boolean; users: Opt[]; countries: Opt[]; defaultCountry: number;
}) {
  const [open, setOpen] = useState(false);
  const [round, setRound] = useState(0);
  const close = () => { setOpen(false); setRound((n) => n + 1); };
  return (
    <>
      <Button variant="primary" onClick={() => setOpen(true)} data-testid="generate-key"><KeyRound size={15} />Generate key</Button>
      <Modal open={open} onClose={() => { /* an unseen key must not vanish by a stray click: closing goes through the button once the key exists */ if (!document.querySelector('[data-testid="key-result"]')) close(); }} title="Generate access key" wide>
        <Form key={round} {...{ defaultName, meId, isSuper, users, countries, defaultCountry }} onDone={close} />
      </Modal>
    </>
  );
}

function Form({ defaultName, meId, isSuper, users, countries, defaultCountry, onDone }: {
  defaultName: string; meId: number; isSuper: boolean; users: Opt[]; countries: Opt[]; defaultCountry: number; onDone: () => void;
}) {
  const { state, pending, onSubmit } = useServerForm<GenState>(generateKeyAction, null);
  if (state?.ok) return <ResultPanel r={state} onDone={onDone} />;
  return (
    <form onSubmit={onSubmit} data-action-form="" className="grid grid-cols-1 gap-3 sm:grid-cols-2" data-testid="key-form">
      <Field label="Name" className="sm:col-span-2"><Input name="name" defaultValue={defaultName} required maxLength={80} data-testid="key-name" /></Field>
      <Field label="Acts as" hint={isSuper ? "The key has exactly this user's permissions." : "A key always acts as you."}>
        {isSuper ? <Select name="user_id" defaultValue={String(meId)} options={users} /> : <><input type="hidden" name="user_id" value={meId} /><Input value={users.find((u) => u.value === meId)?.label ?? ""} disabled readOnly /></>}
      </Field>
      <Field label="Access" hint="Read only: Claude can look but not change anything."><Select name="mode" defaultValue="full" options={[{ value: "full", label: "Full access" }, { value: "read", label: "Read only" }]} data-testid="key-mode" /></Field>
      <Field label="Starting country" hint="Claude can switch between the user's countries."><Select name="entity_id" defaultValue={String(defaultCountry)} options={countries} /></Field>
      <Field label="Expires"><Select name="expiry_days" defaultValue="90" options={[{ value: 30, label: "In 30 days" }, { value: 90, label: "In 90 days" }, { value: 365, label: "In 365 days" }, { value: 0, label: "Never" }]} /></Field>
      {state && !state.ok && <p role="alert" className="text-xs font-medium text-red-600 sm:col-span-2">{state.error}</p>}
      <div className="flex justify-end gap-2 sm:col-span-2"><Button type="submit" variant="primary" disabled={pending} data-testid="key-submit">{pending ? "Generating..." : "Generate"}</Button></div>
    </form>
  );
}
