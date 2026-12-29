// One-time import of course descriptions from the catalog's data service.
// The service is undocumented: one request at a time, one every 2 seconds, and
// never from the live site. Safe to stop and rerun: it skips saved courses.
import { appendFileSync, existsSync, readFileSync } from "node:fs";

const dir = new URL("../data/catalog/2026-27/", import.meta.url);
const out = new URL("course-descriptions.jsonl", dir);
const base = "https://vanderbilt.kuali.co/api/v1/catalog/course/69861616dc1d2450f8837f3a/";
const PACE_MS = 2000;
const MAX_FAILURES_IN_A_ROW = 5;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const list = JSON.parse(readFileSync(new URL("courses-list.json", dir), "utf8"));
const saved = new Set(
  existsSync(out)
    ? readFileSync(out, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l).pid)
    : [],
);
const todo = list.filter((c) => !saved.has(c.pid));
console.log(`${saved.size} saved, ${todo.length} to fetch`);

let failuresInARow = 0;
const failed = [];
for (const [i, c] of todo.entries()) {
  const started = Date.now();
  try {
    const res = await fetch(base + encodeURIComponent(c.pid), { signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const d = await res.json();
    if (d.pid !== c.pid) throw new Error("response is for a different course");
    appendFileSync(out, JSON.stringify({
      code: c.code, pid: c.pid, title: d.title, description: d.description ?? null,
      dateStart: d.dateStart ?? null, importedAt: new Date().toISOString(),
    }) + "\n");
    failuresInARow = 0;
  } catch (e) {
    failed.push(c.code);
    console.log(`FAILED ${c.code}: ${e.message}`);
    if (++failuresInARow >= MAX_FAILURES_IN_A_ROW) {
      console.log("Stopping: too many failures in a row. Rerun later to continue.");
      process.exit(1);
    }
    await sleep(10_000 * failuresInARow);
  }
  if ((i + 1) % 100 === 0) console.log(`${i + 1}/${todo.length}`);
  await sleep(Math.max(0, PACE_MS - (Date.now() - started)));
}
console.log(`Done. ${failed.length} failed: ${failed.join(", ")}`);
process.exit(failed.length ? 1 : 0);
