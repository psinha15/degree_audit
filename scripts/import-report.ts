// Summarizes the imported descriptions and lists text the parser couldn't read.
import { readFileSync } from "node:fs";
import { parseDescription } from "../src/catalog/parse-description.ts";

const dir = new URL("../data/catalog/2026-27/", import.meta.url);
const list = JSON.parse(readFileSync(new URL("courses-list.json", dir), "utf8")) as { code: string; subject: string }[];
const subjects = new Map(list.map((c) => [c.code, c.subject]));
const rows = readFileSync(new URL("course-descriptions.jsonl", dir), "utf8").split("\n").filter(Boolean)
  .map((l) => JSON.parse(l) as { code: string; description: string | null });
const tally: Record<string, number> = {};
const add = (k: string) => { tally[k] = (tally[k] ?? 0) + 1; };
const unknown: string[] = [];
const noHours: string[] = [];
for (const r of rows) {
  const subject = subjects.get(r.code)!;
  const code = `${subject} ${r.code.slice(subject.length).trim()}`;
  if (!r.description) { add("no description"); continue; }
  const d = parseDescription(code, r.description);
  d.tags.forEach(add);
  if (!d.hours) noHours.push(code);
  d.unknownTags.forEach((t) => unknown.push(`${code}: (${t})`));
  if (d.prerequisiteText) add("has prerequisites");
  if (d.offered) add("says when it's offered");
}
console.log(`${rows.length} of ${list.length} imported`);
for (const [k, n] of Object.entries(tally).sort()) console.log(`  ${k}: ${n}`);
console.log(`No hours found (${noHours.length}): ${noHours.slice(0, 40).join(", ")}`);
console.log(`Unrecognized tags (${unknown.length}): ${unknown.slice(0, 60).join("; ")}`);
