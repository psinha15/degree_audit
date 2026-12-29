// Checks every rules file: format, quotes that really appear in the source,
// ids that resolve, and course codes that exist in the course list.
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { isChecked } from "../src/data/approval.ts";
import { Approval, Program, walk, type Matcher } from "../src/data/rules-schema.ts";

const root = join(import.meta.dirname, "../data");
const read = (p: string) => readFileSync(join(root, p), "utf8");
const squash = (s: string) => s.replace(/\s+/g, " ");
const jsonIn = (dir: string) => readdirSync(join(root, dir)).filter((f) => f.endsWith(".json")).map((f) => `${dir}/${f}`);

const errors: string[] = [];
const warnings: string[] = [];
const approvals = existsSync(join(root, "approvals")) ? jsonIn("approvals").map((f) => Approval.parse(JSON.parse(read(f)))) : [];

const codesIn = (m: Matcher): string[] =>
  [...(m.codes ?? []), ...(m.anyOf ?? []).flatMap(codesIn), ...(m.except ? codesIn(m.except) : [])];

for (const year of readdirSync(join(root, "rules"))) {
  const known = new Set((JSON.parse(read(`catalog/${year}/courses-list.json`)) as { code: string; subject: string }[])
    .map((c) => `${c.subject} ${c.code.slice(c.subject.length).trim()}`));
  for (const file of jsonIn(`rules/${year}`)) {
    const parsed = Program.safeParse(JSON.parse(read(file)));
    if (!parsed.success) { errors.push(`${file}: ${parsed.error.message}`); continue; }
    const p = parsed.data;
    const texts = Object.fromEntries(p.sourceDocs.map((d) => [d, read(d)]));
    const all = walk(p.requirements);
    const ids = new Set(all.map((r) => r.id));
    if (ids.size !== all.length) errors.push(`${file}: a requirement id is used twice`);
    const sources = [...all.map((r) => ({ id: r.id, ...r.source })), ...(p.minHoursOnlyHere ? [{ id: "onlyHere", ...p.minHoursOnlyHere.source }] : [])];
    for (const s of sources) {
      const text = texts[s.doc];
      if (text === undefined) errors.push(`${file} ${s.id}: ${s.doc} is not in sourceDocs`);
      else if (!squash(text).includes(squash(s.quote))) errors.push(`${file} ${s.id}: quote not found in ${s.doc}`);
    }
    for (const r of all) {
      if (r.type === "condition" || r.type === "tagTotals") {
        for (const o of r.over) if (o !== "*" && !ids.has(o)) errors.push(`${file} ${r.id}: no requirement "${o}"`);
      }
      const m = r.type === "courses" ? r.from : r.type === "condition" ? r.matching : undefined;
      for (const c of m ? codesIn(m) : []) if (!known.has(c)) warnings.push(`${file} ${r.id}: ${c} is not in the course list`);
    }
    console.log(`${p.name} (${p.catalogYear}): ${isChecked(p, texts, approvals) ? "checked" : "not checked yet"}, ${all.length} requirements`);
  }
}
for (const w of warnings) console.log(`warning: ${w}`);
for (const e of errors) console.error(`ERROR: ${e}`);
process.exit(errors.length ? 1 : 0);
