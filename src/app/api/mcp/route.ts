// MCP endpoint, key in the Authorization header (AI_MCP_SPEC.md section 4).
import { handleDelete, handleGet, handleOptions, handlePost } from "@/features/ai-mcp/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = (req: Request) => handlePost(req, null);
export const GET = () => handleGet();
export const DELETE = () => handleDelete();
export const OPTIONS = () => handleOptions();
