// Global search query shared by the /search page and the AI MCP `search` tool. Scoped to one country (entity).
import { getDb } from "./db";

export type SearchType = "tenders" | "projects" | "subcontractors" | "clients" | "rfx_tenders";
export const SEARCH_TYPES: SearchType[] = ["tenders", "projects", "subcontractors", "clients", "rfx_tenders"];

export interface SearchHits {
  tenders: { id: number; code: string; title: string; status: string }[];
  projects: { id: number; code: string; name: string; status: string }[];
  subcontractors: { id: number; code: string | null; name: string; trade: string | null; status: string }[];
  clients: { id: number; name: string; type: string }[];
  rfx_tenders: { id: number; code: string; title: string; status: string }[];
}

export function globalSearch(entityId: number, q: string, types: SearchType[] = ["tenders", "projects", "subcontractors"], limit = 20): SearchHits {
  const out: SearchHits = { tenders: [], projects: [], subcontractors: [], clients: [], rfx_tenders: [] };
  if (!q) return out;
  const like = `%${q}%`;
  const db = getDb();
  if (types.includes("tenders")) out.tenders = db.prepare("SELECT id, code, title, status FROM tenders WHERE entity_id = ? AND (code LIKE ? OR title LIKE ?) ORDER BY id DESC LIMIT ?").all(entityId, like, like, limit) as SearchHits["tenders"];
  if (types.includes("projects")) out.projects = db.prepare("SELECT id, code, name, status FROM projects WHERE entity_id = ? AND (code LIKE ? OR name LIKE ?) ORDER BY id DESC LIMIT ?").all(entityId, like, like, limit) as SearchHits["projects"];
  if (types.includes("subcontractors")) out.subcontractors = db.prepare("SELECT id, code, name, trade, status FROM subcontractors WHERE entity_id = ? AND (code LIKE ? OR name LIKE ? OR trade LIKE ?) ORDER BY name LIMIT ?").all(entityId, like, like, like, limit) as SearchHits["subcontractors"];
  if (types.includes("clients")) out.clients = db.prepare("SELECT id, name, type FROM clients WHERE entity_id = ? AND (name LIKE ? OR contact_person LIKE ?) ORDER BY name LIMIT ?").all(entityId, like, like, limit) as SearchHits["clients"];
  if (types.includes("rfx_tenders")) out.rfx_tenders = db.prepare("SELECT id, code, title, status FROM rfx_tenders WHERE entity_id = ? AND (code LIKE ? OR title LIKE ?) ORDER BY id DESC LIMIT ?").all(entityId, like, like, limit) as SearchHits["rfx_tenders"];
  return out;
}
