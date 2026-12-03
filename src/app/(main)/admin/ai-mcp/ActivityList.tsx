"use client";
import { ChevronRight } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui";
import { cn } from "@/components/ui/cn";

export interface ActivityItem { id: number; when: string; key: string; user: string; tool: string; ok: boolean; error: string | null; ms: number | null; args: string | null }

function pretty(args: string | null): string {
  if (!args) return "(no arguments)";
  try { return JSON.stringify(JSON.parse(args), null, 2); } catch { return args; }
}

export default function ActivityList({ items }: { items: ActivityItem[] }) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <ul className="divide-y divide-[#f1f5f9]" data-testid="activity-list">
      {items.map((c) => (
        <li key={c.id} data-testid="activity-row">
          <button type="button" onClick={() => setOpen(open === c.id ? null : c.id)} aria-expanded={open === c.id} className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs hover:bg-[#f8fafc]">
            <ChevronRight size={14} className={cn("shrink-0 text-slate-400 transition", open === c.id && "rotate-90")} />
            <span className="w-[112px] shrink-0 text-slate-500">{c.when}</span>
            <span className="min-w-0 flex-1 truncate"><b className="font-semibold text-dark">{c.tool}</b><span className="text-slate-400"> · {c.key} · {c.user}</span></span>
            <Badge tone={c.ok ? "green" : "red"}>{c.ok ? "ok" : "error"}</Badge>
            <span className="w-14 shrink-0 text-right tabular-nums text-slate-500">{c.ms ?? "-"} ms</span>
          </button>
          {open === c.id && (
            <div className="border-t border-[#f1f5f9] bg-slate-50 px-9 py-2.5" data-testid="activity-detail">
              <pre className="max-h-48 overflow-y-auto whitespace-pre-wrap break-all font-mono text-[11px] text-slate-700">{pretty(c.args)}</pre>
              {c.error && <p className="mt-1.5 break-words text-xs font-medium text-red-600">{c.error}</p>}
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
