// The real Economics rules against made-up students.
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { Program } from "../src/data/rules-schema.ts";
import { catalog, collegeCore, course, results, run, student, took } from "./fake.ts";

const load = (f: string) => Program.parse(JSON.parse(readFileSync(new URL(`../data/rules/2026-27/${f}.json`, import.meta.url), "utf8")));
const major = load("economics-major");
const minor = load("economics-minor");
const shared = [{ with: ["ECON 3035"], maxHours: 3 }];
const c = catalog([course("ECON 1010", { tags: ["CORE B", "LE SBS"] }), course("ECON 3032", { creditLimits: shared }), course("ECON 3851"),
  ...["1020", "1500", "3012", "3022", "3035", "2100", "2300", "3100", "3200", "3250", "3600"].map((n) => course(`ECON ${n}`)),
  ...["MATH 2810", "MATH 2820L"].map((x) => course(x))]);
const core = ["1010", "1020", "1500", "3012", "3022", "3032"];
const econ = (ns: string[], extra = {}) => ns.map((n) => took(`ECON ${n}`, extra));
const status = async (p: Program, rows: ReturnType<typeof took>[]) => {
  const a = await run(student(rows), [p], c);
  return { complete: (a.programs[p.id] as { complete: boolean }).complete, ...Object.fromEntries(Object.entries(results(a, p.id)).map(([k, r]) => [k, r.status])) };
};

test("a finished Economics major", async () => {
  expect(await status(major, econ([...core, "2100", "2300", "3100", "3200", "3250"]))).toMatchObject({ complete: true, total: "completed" });
});
test("ECON 3032 and 3035 together don't reach 33 hours", async () => {
  expect(await status(major, econ([...core, "3035", "2300", "3100", "3200", "3250"]))).toMatchObject({ complete: false, total: "notMet" });
});
test("needs 9 hours above 3035", async () => {
  expect(await status(major, econ([...core, "2100", "2300", "1111", "3200", "3250"]))).toMatchObject({ advanced: "notMet" });
});
test("only 3 hours of independent study count", async () => {
  const rows = [...econ([...core, "2100", "3100", "3200"]), took("ECON 3851"), took("ECON 3852")];
  expect(await status(major, rows)).toMatchObject({ total: "notMet", complete: false });
});
test("the Math statistics route needs confirmation when its hours are needed, and not when they aren't", async () => {
  const math = [took("MATH 2810"), took("MATH 2820L", { hours: 1 })];
  const noStats = core.filter((n) => n !== "1500");
  const ten = [...noStats, "2100", "2300", "3100", "3200", "3250"];
  expect(await status(major, [...math, ...econ(ten)])).toMatchObject({ statistics: "completed", total: "needsConfirmation", complete: false });
  expect(await status(major, [...math, ...econ([...ten, "3600"])])).toMatchObject({ total: "completed", complete: true });
});
test("a low major GPA counts failed classes too", async () => {
  const rows = [...econ([...core, "2100", "2300", "3100", "3200", "3250"], { grade: "C" }), ...econ(["3600"], { grade: "F" })];
  expect(await status(major, rows)).toMatchObject({ gpa: "notMet", complete: false });
});
test("fewer than 15 hours at Vanderbilt", async () => {
  const rows = [...core, "2100", "2300", "3100", "3200", "3250"].map((n, i) =>
    i < 4 ? took(`ECON ${n}`) : took("FAKE 1", { credit: "transfer", equivalent: `ECON ${n}`, grade: undefined }));
  expect(await status(major, rows)).toMatchObject({ "at-vanderbilt": "notMet", total: "completed" });
});
test("a finished Economics minor, and one with no elective above 3015", async () => {
  expect(await status(minor, econ(["1010", "1020", "1500", "3012", "2100", "2300", "3100"]))).toMatchObject({ complete: true });
  expect(await status(minor, econ(["1010", "1020", "1500", "3012", "2100", "2300", "1111"]))).toMatchObject({ complete: false, advanced: "notMet" });
});
test("a Pass counts toward neither the major nor the College Core", async () => {
  const a = await run(student([took("ECON 1010", { grade: "P" })]), [collegeCore, major], c);
  expect(results(a, "as-economics-major")["macro-principles"]!.status).toBe("notMet");
  expect(results(a, "as-college-core").capacity!.rowIds).toEqual([]);
  expect(a.earnedHours).toBe(3);
});
