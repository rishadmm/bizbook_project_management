// AI MCP: the "actor" of a tool call. While a tool runs inside apiActor.run(...), getSession() (lib/auth.ts) returns a session for the key's user
// instead of reading the cookie jar, so every existing server action keeps enforcing the same permissions and country scope for that user.
import { AsyncLocalStorage } from "node:async_hooks";

export interface ApiActor {
  keyId: number; userId: number;
  /** active country (entities.id); switch_country mutates it, so later calls in the same request see the new country */
  entityId: number;
  keyName?: string; ip?: string | null; mode?: "read" | "full";
}

const g = globalThis as unknown as { __apiActor?: AsyncLocalStorage<ApiActor> };
/** One store per process (kept on globalThis so a hot-reloaded module graph still shares it with the route handlers). */
export const apiActor: AsyncLocalStorage<ApiActor> = (g.__apiActor ??= new AsyncLocalStorage<ApiActor>());
