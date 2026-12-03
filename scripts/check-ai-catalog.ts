// AI MCP catalogue check (npm run check:ai): every exported staff server action must be in src/features/ai-mcp/catalog.ts or in its EXCLUDED list (with a reason),
// every catalogue entry must point at a real exported function and have an implementation in action-impl.ts, and no stale exclusions may remain.
// Static (reads the sources); it does not load the app.
import fs from "node:fs";
import path from "node:path";
import { CATALOG, EXCLUDED } from "../src/features/ai-mcp/catalog";

const root = path.resolve(__dirname, "..");
const problems: string[] = [];
const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : /\.tsx?$/.test(e.name) ? [path.join(d, e.name)] : []));
const files = walk(path.join(root, "src")).filter((f) => /^\s*["']use server["']/m.test(fs.readFileSync(f, "utf8").split("\n").slice(0, 5).join("\n")));
const exportsOf = (src: string): string[] => {
  const out = new Set<string>();
  for (const m of src.matchAll(/^export\s+(?:async\s+)?function\s+(\w+)/gm)) out.add(m[1]);
  for (const m of src.matchAll(/^export\s+(?:const|let)\s+(\w+)\s*=\s*(?:async\b|\()/gm)) out.add(m[1]);
  return [...out];
};
const impl = fs.readFileSync(path.join(root, "src/features/ai-mcp/action-impl.ts"), "utf8");
const covered = new Set(CATALOG.map((c) => `${c.file}#${c.fn}`));
let actions = 0;
for (const abs of files) {
  const rel = path.relative(root, abs).split(path.sep).join("/");
  const names = exportsOf(fs.readFileSync(abs, "utf8"));
  for (const n of names) {
    actions++;
    const key = `${rel}#${n}`;
    if (covered.has(key)) continue;
    if (EXCLUDED[rel]) { continue; }
    if (EXCLUDED[key]) { continue; }
    problems.push(`not in the catalogue or EXCLUDED: ${key}`);
  }
}
for (const c of CATALOG) {
  const abs = path.join(root, c.file);
  if (!fs.existsSync(abs)) { problems.push(`catalogue entry ${c.name}: file ${c.file} does not exist`); continue; }
  if (!exportsOf(fs.readFileSync(abs, "utf8")).includes(c.fn)) problems.push(`catalogue entry ${c.name}: ${c.file} does not export ${c.fn}`);
  if (!impl.includes(`"${c.name}":`)) problems.push(`catalogue entry ${c.name}: no implementation in action-impl.ts`);
  if (c.call === "args" && !c.args?.length) problems.push(`catalogue entry ${c.name}: call "args" without args`);
}
const dup = CATALOG.map((c) => c.name).filter((n, i, a) => a.indexOf(n) !== i);
for (const d of new Set(dup)) problems.push(`duplicate catalogue name ${d}`);
for (const k of Object.keys(EXCLUDED)) if (!fs.existsSync(path.join(root, k.split("#")[0]))) problems.push(`EXCLUDED entry for a file that no longer exists: ${k}`);
const destructive = CATALOG.filter((c) => c.destructive).length;
console.log(`AI catalogue: ${CATALOG.length} entries (${destructive} destructive), ${Object.keys(EXCLUDED).length} exclusions, ${actions} exported actions in ${files.length} "use server" files.`);
if (problems.length) { console.error(`\n${problems.length} problem(s):\n - ${problems.join("\n - ")}`); process.exit(1); }
console.log("OK");
