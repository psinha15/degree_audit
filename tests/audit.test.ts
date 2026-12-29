import { expect, test } from "vitest";
import { isChecked } from "../src/data/approval.ts";
import { audit } from "../src/engine/index.ts";
import { parseDescription } from "../src/catalog/parse-description.ts";
import { catalog, collegeCore, course, fakes, need, program, results, rule, run, student, took } from "./fake.ts";

test("no transcript at all", async () => {
  const p = program("major", [need("intro", ["FAKE 1000"]), need("next", ["FAKE 2000"])]);
  const a = await run(student([]), [p], catalog(fakes(1000, 2000)));
  expect(results(a, "major").intro).toMatchObject({ status: "notMet", rowIds: [] });
  expect(results(a, "major").next!.status).toBe("notMet");
  expect(a).toMatchObject({ earnedHours: 0, gpa: null });
});

test("a class in progress, then failed", async () => {
  const p = program("major", [need("intro", ["FAKE 1000"])]);
  const c = catalog(fakes(1000));
  const before = await run(student([took("FAKE 1000", { status: "inProgress", grade: undefined })]), [p], c);
  expect(results(before, "major").intro!.status).toBe("inProgress");
  expect(before).toMatchObject({ earnedHours: 0, gpa: null });
  const after = await run(student([took("FAKE 1000", { grade: "F" })]), [p], c);
  expect(results(after, "major").intro!.status).toBe("notMet");
  expect(after).toMatchObject({ earnedHours: 0, gpa: 0 });
});

test("a passed class repeated, then failed: the latest grade sets GPA and credit", async () => {
  const p = program("major", [need("intro", ["FAKE 1000"])]);
  const a = await run(student([took("FAKE 1000", { grade: "B" }), took("FAKE 1000", { term: "2026-1", grade: "F" })]),
    [p], catalog(fakes(1000)));
  expect(results(a, "major").intro!.status).toBe("notMet");
  expect(a).toMatchObject({ earnedHours: 0, gpa: 0 });
});

test("AP credit counts for hours but not for the College Core", async () => {
  const econ = course("ECON 1010", { tags: ["CORE B", "LE SBS"] });
  const ap = took("ECON 1010", { credit: "test", equivalent: "ECON 1010", grade: undefined });
  const a = await run(student([ap]), [collegeCore], catalog([econ]));
  expect(a.earnedHours).toBe(3);
  expect(a.gpa).toBeNull();
  expect(results(a, "as-college-core").capacity!.rowIds).toEqual([]);
  expect(results(a, "as-college-core").tags!.rowIds).toEqual([]);
});

test("a 4 on AP English does meet the College Core writing requirement", async () => {
  const s = student([], { testScores: [{ test: "AP English Language", score: 4 }] });
  expect(results(await run(s, [collegeCore], catalog([])), "as-college-core").writing!.status).toBe("completed");
});

test("transfer credit with no Vanderbilt equivalent earns hours only", async () => {
  const p = program("major", [need("intro", ["FAKE 1101"])]);
  // The other school's code happens to match a Vanderbilt code.
  const row = took("FAKE 1101", { credit: "transfer", equivalent: null, grade: undefined });
  const a = await run(student([row]), [p], catalog(fakes(1101)));
  expect(a.earnedHours).toBe(3);
  expect(results(a, "major").intro!.status).toBe("notMet");
});

test("transfer credit with an unknown equivalent asks, and never matches by code", async () => {
  const p = program("major", [need("intro", ["FAKE 1101"])]);
  const row = took("FAKE 1101", { credit: "transfer", grade: undefined });
  const a = await run(student([row]), [p], catalog(fakes(1101)));
  expect(results(a, "major").intro!.status).toBe("needsConfirmation");
  expect(a.questions.map((q) => q.rowId)).toEqual([row.id]);
});

test("one class that could fill two requirements fills only one", async () => {
  const p = program("major", [need("x", ["FAKE 2000"]), need("y", ["FAKE 2000"])]);
  const a = await run(student([took("FAKE 2000")]), [p], catalog(fakes(2000)));
  expect([results(a, "major").x!.status, results(a, "major").y!.status].sort()).toEqual(["completed", "notMet"]);
});

test("a minor that needs 15 hours not shared with anything else", async () => {
  const numbers = [1001, 1002, 1003, 1004, 1005, 1006, 1007];
  const all = numbers.map((n) => `FAKE ${n}`);
  const major = program("major", [need("a", ["FAKE 1001"]), need("b", ["FAKE 1002"])]);
  const minor = program("minor", [need("courses", all, { minCourses: 6 })],
    { kind: "minor", minHoursOnlyHere: { hours: 15, source: { doc: "fake", quote: "FAKE" } } });
  const c = catalog(fakes(...numbers));
  // Six classes, two of them needed by the major: only 12 hours are unshared.
  const short = await run(student(all.slice(0, 6).map((x) => took(x))), [major, minor], c);
  expect(short.programs.major).toMatchObject({ complete: true });
  expect(short.programs.minor).toMatchObject({ complete: false });
  const enough = await run(student(all.map((x) => took(x))), [major, minor], c);
  expect(enough.programs.major).toMatchObject({ complete: true });
  expect(enough.programs.minor).toMatchObject({ complete: true });
  expect(results(enough, "minor").onlyHere!.status).toBe("completed");
});

test("first-fit matching leaves a gap, but a better assignment does not", async () => {
  const p = program("major", [need("either", ["FAKE 1000", "FAKE 2000"]), need("only", ["FAKE 1000"])]);
  const [one, two] = [took("FAKE 1000"), took("FAKE 2000")];
  const a = await run(student([one, two]), [p], catalog(fakes(1000, 2000)));
  expect(results(a, "major").either).toMatchObject({ status: "completed", rowIds: [two.id] });
  expect(results(a, "major").only).toMatchObject({ status: "completed", rowIds: [one.id] });
});

test("a cross-listed class taken once counts under either code, with credit once", async () => {
  const c = catalog([course("FAKE 2201"), course("SHAM 2201")], [["FAKE 2201", "SHAM 2201"]]);
  const p = program("major", [need("structures", ["FAKE 2201"])]);
  const a = await run(student([took("SHAM 2201")]), [p], c);
  expect(results(a, "major").structures!.status).toBe("completed");
  expect(a.earnedHours).toBe(3);
  const both = await run(student([took("SHAM 2201"), took("FAKE 2201", { term: "2026-1" })]), [p], c);
  expect(both.earnedHours).toBe(3);
});

test("an old course number satisfies a renumbered requirement", async () => {
  const c = catalog(fakes(2250), [["FAKE 2150", "FAKE 2250"]]);
  const a = await run(student([took("FAKE 2150")]), [program("major", [need("micro", ["FAKE 2250"])])], c);
  expect(results(a, "major").micro!.status).toBe("completed");
});

test("a pinned class that breaks a rule is reported and not counted", async () => {
  const row = took("FAKE 3000");
  const s = student([row], { pins: [{ rowId: row.id, programId: "major", requirementId: "intro" }] });
  const a = await run(s, [program("major", [need("intro", ["FAKE 1000"])])], catalog(fakes(1000, 3000)));
  expect(a.pinProblems).toMatchObject([{ rowId: row.id, requirementId: "intro" }]);
  expect(results(a, "major").intro).toMatchObject({ status: "notMet", rowIds: [] });
});

test("a valid pin is kept", async () => {
  const row = took("FAKE 1000");
  const s = student([row], { pins: [{ rowId: row.id, programId: "major", requirementId: "y" }] });
  const a = await run(s, [program("major", [need("x", ["FAKE 1000"]), need("y", ["FAKE 1000"])])], catalog(fakes(1000)));
  expect(results(a, "major").y!.rowIds).toEqual([row.id]);
  expect(results(a, "major").x!.status).toBe("notMet");
});

test("enough total hours, but a requirement still open", async () => {
  const numbers = Array.from({ length: 40 }, (_, i) => 2000 + i);
  const p = program("degree", [
    rule("hours", { type: "condition", over: ["*"], minHours: 120 }), need("intro", ["FAKE 1000"])]);
  const a = await run(student(numbers.map((n) => took(`FAKE ${n}`))), [p], catalog(fakes(1000, ...numbers)));
  expect(a.earnedHours).toBe(120);
  expect(results(a, "degree").hours!.status).toBe("completed");
  expect(results(a, "degree").intro!.status).toBe("notMet");
  expect(a.programs.degree).toMatchObject({ complete: false });
});

test("ECON 3032 and 3035 both taken: 3 hours in total, not 6", async () => {
  // Real catalog sentences, so this also covers reading the limit.
  const limit = (other: string) => parseDescription("ECON 3032",
    `Total credit for this course and ${other} will not exceed 3 credit hours. [3] (SBS)`).creditLimits;
  const c = catalog([course("ECON 3032", { creditLimits: limit("3035") }), course("ECON 3035", { creditLimits: limit("3032") })]);
  const [first, second] = [took("ECON 3032"), took("ECON 3035", { term: "2026-1" })];
  const a = await run(student([second, first]), [], c);
  expect(a.earnedHours).toBe(3);
  expect(a.credit[first.id]!.hours).toBe(3);
  expect(a.credit[second.id]!.hours).toBe(0);
});

test("a course that counts only if taken before Fall 2025", async () => {
  const p = program("major", [rule("foundations", { type: "courses", minCourses: 1,
    from: { anyOf: [{ codes: ["FAKE 2100"] }, { codes: ["FAKE 1920"], takenBefore: "2025-3" }] } })]);
  const c = catalog(fakes(1920, 2100));
  const status = async (term: string) =>
    results(await run(student([took("FAKE 1920", { term })]), [p], c), "major").foundations!.status;
  expect(await status("2025-1")).toBe("completed");
  expect(await status("2025-3")).toBe("notMet");
});

test("a program that is not checked yet never shows satisfied", async () => {
  const p = program("major", [need("intro", ["FAKE 1000"])]);
  const checked = isChecked(p, { fake: "FAKE text" }, []);
  const a = await audit({ student: student([took("FAKE 1000")]), programs: [{ program: p, checked }], catalog: catalog(fakes(1000)) });
  expect(a.programs.major).toEqual({ programId: "major", state: "notCheckedYet" });
});

test("students under older rules see not checked yet, even for a checked program", async () => {
  const a = await run(student([], { entryTerm: "2024-3" }), [collegeCore], catalog([]));
  expect(a.programs["as-college-core"]).toEqual({ programId: "as-college-core", state: "notCheckedYet" });
});

// The College Core answers given by the project owner on 2026-12-29.
test("College Core: one class can't be both a Capacity course and the World Language course", async () => {
  const c = catalog([course("FAKE 1101", { tags: ["CORE C", "CORE LA", "LE HFA"] })]);
  const r = results(await run(student([took("FAKE 1101")]), [collegeCore], c), "as-college-core");
  expect(r.capacity!.rowIds.length + r["world-language"]!.rowIds.length).toBe(1);
});

test("College Core: a tagged class can also count toward the major", async () => {
  const c = catalog([course("ECON 1010", { tags: ["CORE B", "LE SBS"] })]);
  const row = took("ECON 1010");
  const a = await run(student([row]), [collegeCore, program("major", [need("macro", ["ECON 1010"])])], c);
  expect(results(a, "as-college-core").capacity!.rowIds).toEqual([row.id]);
  expect(results(a, "major").macro!.rowIds).toEqual([row.id]);
});

test("College Core: transfer students skip the first-year courses but need all 16 tags", async () => {
  const tagged = (n: number, tags: string) => course(`${n >= 2200 ? "CORE" : "FAKE"} ${n}`, { tags: tags.split("|") });
  // 2 Exploratory + 5 Capacity: every tag twice, which is enough only with the first-year courses.
  const list = [tagged(2201, "CORE C|CORE E"), tagged(2202, "CORE A|CORE C"), tagged(1001, "CORE A|CORE B|LE HFA"),
    tagged(1002, "CORE B|CORE D|LE SBS"), tagged(1003, "CORE D|CORE E|LE MNS"), tagged(1004, "LE HFA|CORE A"), tagged(1005, "LE SBS|CORE B")];
  const extra = [course("CORE 1010", { hours: 4, tags: ["CORE A", "CORE C", "CORE E"] }), course("CORE 1020", { hours: 4, tags: ["CORE A", "CORE B", "CORE D"] })];
  const c = catalog([...list, ...extra]);
  const seven = list.map((x) => took(x.code));
  const transfer = results(await run(student(seven, { enteredAs: "transfer" }), [collegeCore], c), "as-college-core");
  expect(transfer["core-1010"]!.status).toBe("completed");
  expect(transfer.capacity!.status).toBe("completed");
  expect(transfer.tags!.status).toBe("notMet");
  const firstYear = results(await run(student([...seven, took("CORE 1010", { hours: 4 }), took("CORE 1020", { hours: 4 })]), [collegeCore], c), "as-college-core");
  expect(firstYear.tags!.status).toBe("completed");
});

test("College Core: transfer credit for ENGL 1100 meets the writing requirement, unless earned after admission", async () => {
  const status = async (credit: "transfer" | "transferAfterAdmission") => {
    const row = took("FAKE 101", { credit, equivalent: "ENGL 1100", grade: undefined });
    return results(await run(student([row]), [collegeCore], catalog([course("ENGL 1100")])), "as-college-core").writing!.status;
  };
  expect(await status("transfer")).toBe("completed");
  expect(await status("transferAfterAdmission")).toBe("notMet");
});
