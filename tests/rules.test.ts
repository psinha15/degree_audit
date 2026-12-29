// Each kind of rule the format supports, plus a brute-force check of the solver.
import { expect, test } from "vitest";
import { catalog, course, fakes, need, program, results, rule, run, student, took } from "./fake.ts";

const statuses = async (reqs: object[], rows: ReturnType<typeof took>[], c = catalog(fakes(1000, 2000, 3000, 3100, 3200)), extra = {}) => {
  const a = await run(student(rows, extra), [program("major", reqs)], c);
  return Object.fromEntries(Object.entries(results(a, "major")).map(([k, r]) => [k, r.status]));
};

test("a range with an exception (any FAKE 3000+ except 3100)", async () => {
  const reqs = [rule("upper", { type: "courses", minHours: 3, from: { subject: "FAKE", numberFrom: 3000, except: { codes: ["FAKE 3100"] } } })];
  expect(await statuses(reqs, [took("FAKE 3100"), took("FAKE 2000")])).toEqual({ upper: "notMet" });
  expect(await statuses(reqs, [took("FAKE 3200")])).toEqual({ upper: "completed" });
});

test("a cap on research hours", async () => {
  const research = [3000, 3100, 3200].map((n) => `FAKE ${n}`);
  const reqs = [need("depth", [...research, "FAKE 1000", "FAKE 2000"], { minCourses: undefined, minHours: 9 }),
    rule("cap", { type: "condition", over: ["depth"], matching: { codes: research }, maxHours: 6 })];
  expect(await statuses(reqs, research.map((x) => took(x)))).toEqual({ depth: "notMet", cap: "completed" });
  expect(await statuses(reqs, [...research, "FAKE 1000"].map((x) => took(x)))).toEqual({ depth: "completed", cap: "completed" });
});

test("nested rules, and one from each area", async () => {
  const reqs = [rule("areas", { type: "all", children: [
    need("one", ["FAKE 1000"]),
    rule("two", { type: "choose", count: 1, children: [need("two-a", ["FAKE 2000"]), need("two-b", ["FAKE 3000"])] })] })];
  expect(await statuses(reqs, [took("FAKE 1000"), took("FAKE 3000")])).toMatchObject({ areas: "completed", two: "completed", "two-a": "notMet" });
  expect(await statuses(reqs, [took("FAKE 1000")])).toMatchObject({ areas: "notMet", one: "completed", two: "notMet" });
});

test("a track changes the requirements below it", async () => {
  const reqs = [rule("track", { type: "track", options: [
    { id: "x", label: "X", children: [need("x-course", ["FAKE 1000"])] },
    { id: "y", label: "Y", children: [need("y-course", ["FAKE 2000"])] }] })];
  const rows = [took("FAKE 1000")];
  expect(await statuses(reqs, rows)).toEqual({ track: "needsConfirmation" });
  expect(await statuses(reqs, rows, undefined, { tracks: { track: "x" } })).toEqual({ track: "completed", "x-course": "completed" });
  expect(await statuses(reqs, rows, undefined, { tracks: { track: "y" } })).toEqual({ track: "notMet", "y-course": "notMet" });
});

test("a minimum grade, and a Pass that can't show it", async () => {
  const reqs = [need("intro", ["FAKE 1000"], { minGrade: "C" })];
  expect(await statuses(reqs, [took("FAKE 1000", { grade: "C-" })])).toEqual({ intro: "notMet" });
  expect(await statuses(reqs, [took("FAKE 1000", { grade: "C" })])).toEqual({ intro: "completed" });
  expect(await statuses(reqs, [took("FAKE 1000", { grade: "P" })])).toEqual({ intro: "needsConfirmation" });
});

test("an unclear rule is never satisfied, but a recorded exception is shown as the student's report", async () => {
  const p = program("major", [rule("odd", { type: "unclear", question: "The catalog doesn't say." })]);
  const plain = results(await run(student([took("FAKE 1000")]), [p], catalog(fakes(1000))), "major").odd!;
  expect(plain).toMatchObject({ status: "needsConfirmation", explanation: "The catalog doesn't say." });
  const s = student([], { exceptions: [{ programId: "major", requirementId: "odd", approvedBy: "FAKE adviser", approvedOn: "2026-12-01" }] });
  expect(results(await run(s, [p], catalog([])), "major").odd!.explanation).toContain("reported by student");
});

test("special topics count twice and match by term and topic", async () => {
  const c = catalog([course("FAKE 3890", { repeatable: true })]);
  const reqs = [rule("topic", { type: "courses", minCourses: 1, from: { codes: ["FAKE 3890"], topic: "robots", takenFrom: "2025-3", takenBefore: "2026-1" } })];
  const robots = took("FAKE 3890", { title: "FAKE Topics: Robots" });
  const other = took("FAKE 3890", { title: "FAKE Topics: Poems", term: "2026-1" });
  const a = await run(student([robots, other]), [program("major", reqs)], c);
  expect(a.earnedHours).toBe(6);
  expect(results(a, "major").topic!.rowIds).toEqual([robots.id]);
});

test("planned classes are planned, not completed", async () => {
  const row = took("FAKE 1000", { term: "2027-3", status: "planned", grade: undefined });
  expect(await statuses([need("intro", ["FAKE 1000"])], [row])).toEqual({ intro: "planned" });
});

test("on 60 random cases, no assignment beats the solver", async () => {
  let seed = 7;
  const random = (n: number) => { // mulberry32
    let t = (seed = (seed + 0x6d2b79f5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * n);
  };
  const seen = new Set<number>();
  const numbers = [1000, 1001, 1002, 1003, 1004];
  for (let i = 0; i < 60; i++) {
    const make = (prefix: string) => Array.from({ length: 3 }, (_, k) => {
      const codes = numbers.filter(() => random(2)).map((n) => `FAKE ${n}`);
      return { id: `${prefix}${k}`, codes: codes.length ? codes : ["FAKE 1000"], min: 1 + random(2) };
    });
    const specs = [make("a"), make("b")];
    const hours = 3 * (1 + random(3));
    const programs = specs.map((spec, k) => program(`p${k}`, spec.map((r) => need(r.id, r.codes, { minCourses: r.min })),
      k ? { kind: "minor", minHoursOnlyHere: { hours, source: { doc: "fake", quote: "FAKE" } } } : {}));
    const taken = numbers.filter(() => random(4)).map((n) => `FAKE ${n}`);

    // Every way to give each class to one requirement (or none) in each program.
    const ways = (spec: typeof specs[0]) => taken.reduce<number[][]>((all, code) =>
      all.flatMap((w) => [-1, 0, 1, 2].filter((r) => r < 0 || spec![r]!.codes.includes(code)).map((r) => [...w, r])), [[]]);
    const metIn = (spec: typeof specs[0], w: number[]) => spec!.filter((r, k) => w.filter((x) => x === k).length >= r.min).length;
    let best = 0;
    const minorWays = ways(specs[1]!);
    for (const w0 of ways(specs[0]!)) {
      const m0 = metIn(specs[0]!, w0);
      for (const w1 of minorWays) {
        const only = 3 * w1.filter((r, k) => r >= 0 && w0[k]! < 0).length;
        best = Math.max(best, m0 + metIn(specs[1]!, w1) + (only >= hours ? 1 : 0));
      }
    }
    seen.add(best);
    const a = await run(student(taken.map((x) => took(x))), programs, catalog(fakes(...numbers)));
    const all = [...Object.values(results(a, "p0")), ...Object.values(results(a, "p1"))];
    expect(all.filter((r) => r.status === "needsConfirmation"), `case ${i}`).toEqual([]);
    expect(all.filter((r) => r.status === "completed").length, `case ${i}`).toBe(best);
  }
  expect(seen.size).toBeGreaterThan(3); // the cases really do vary
}, 60_000);
