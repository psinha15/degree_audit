// Lists courses that catalog pages name but the course list lacks.
import { readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { read, root } from "../src/data/files.ts";

const year = "2026-27";
const list = JSON.parse(read(`catalog/${year}/courses-list.json`)) as { code: string; subject: string }[];
const known = new Set(list.map((c) => c.code.replace(/\s/g, "")));
const subjects = new Set(list.map((c) => c.subject));
const missing = new Map<string, Set<string>>();
for (const f of readdirSync(join(root, `catalog/${year}/pages`))) {
  for (const m of read(`catalog/${year}/pages/${f}`).matchAll(/\b([A-Z]{2,5}(?:-[A-Z]{2,3})?) (\d{4}[A-Z]?)\b/g)) {
    // 5000 and up is graduate level, which an undergraduate list leaves out.
    if (Number(m[2]!.slice(0, 4)) >= 5000 || !subjects.has(m[1]!) || known.has(m[1]! + m[2]!)) continue;
    const code = `${m[1]} ${m[2]}`;
    missing.set(code, (missing.get(code) ?? new Set()).add(f.replace(".txt", "")));
  }
}
const rows = [...missing].sort(([a], [b]) => a.localeCompare(b));
writeFileSync(join(root, "../docs/missing-courses.md"), `# Courses named in requirements but not in the ${year} course list
Made by \`npm run missing-courses\`. They may be retired, renumbered or misprinted. ${rows.length} undergraduate codes.

${rows.map(([c, p]) => `- ${c}: ${[...p].join(", ")}`).join("\n")}\n`);
console.log(`${rows.length} missing codes`);
