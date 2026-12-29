// FAKE sample data. "FAKE" courses, programs and students don't exist.
import { readFileSync } from "node:fs";
import { Program } from "../src/data/rules-schema.ts";
import { audit } from "../src/engine/index.ts";
import type { Catalog, ClassRow, Course, RequirementResult, Student } from "../src/engine/types.ts";

const source = { doc: "fake", quote: "FAKE requirement" };
export const need = (id: string, codes: string[], extra: object = {}) =>
  ({ id, label: id, source, type: "courses", minCourses: 1, from: { codes }, ...extra });
export const rule = (id: string, body: object) => ({ id, label: id, source, ...body });
export const program = (id: string, requirements: object[], extra: object = {}) =>
  Program.parse({ id, name: `FAKE ${id}`, school: "FAKE", kind: "major", catalogYear: "2026-27",
    sourceUrl: "https://example.com/fake", sourceDocs: ["fake"], requirements, ...extra });

export const course = (code: string, extra: Partial<Course> = {}): Course =>
  ({ code, title: `FAKE ${code}`, hours: 3, tags: [], ...extra });
export const catalog = (courses: Course[], sameCourse: string[][] = []): Catalog =>
  ({ courses: Object.fromEntries(courses.map((c) => [c.code, c])), sameCourse });
export const fakes = (...numbers: number[]) => numbers.map((n) => course(`FAKE ${n}`));

let next = 0;
export const took = (code: string, extra: Partial<ClassRow> = {}): ClassRow =>
  ({ id: `row${++next}`, credit: "vanderbilt", code, term: "2025-3", hours: 3, grade: "A", status: "completed", ...extra });
export const student = (classes: ClassRow[], extra: Partial<Student> = {}): Student =>
  ({ entryTerm: "2025-3", enteredAs: "firstYear", classes, testScores: [], ...extra });

/** Audits with every program treated as checked, for tests only. */
export const run = (s: Student, programs: Program[], c: Catalog) =>
  audit({ student: s, programs: programs.map((p) => ({ program: p, checked: true })), catalog: c });
export function results(a: Awaited<ReturnType<typeof audit>>, id: string): Record<string, RequirementResult> {
  const p = a.programs[id];
  if (p?.state !== "audited") throw new Error(`${id} was not audited`);
  return p.requirements;
}

export const collegeCore = Program.parse(JSON.parse(
  readFileSync(new URL("../data/rules/2026-27/college-core.json", import.meta.url), "utf8")));
