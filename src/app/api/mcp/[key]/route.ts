// MCP endpoint, key in the path so the URL alone works as a claude.ai custom connector.
import { handleDelete, handleGet, handleOptions, handlePost } from "@/features/ai-mcp/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ key: string }> };
export const POST = async (req: Request, { params }: Ctx) => handlePost(req, (await params).key);
export const GET = () => handleGet();
export const DELETE = () => handleDelete();
export const OPTIONS = () => handleOptions();
