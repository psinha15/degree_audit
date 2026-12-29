// Works out what each class earns: hours, GPA, and whether it can fill a
// requirement. These are tracked apart because a repeat changes them differently.
import type { Catalog, ClassRow, Course, Student } from "./types.ts";

const POINTS: Record<string, number> = {
  "A+": 4, A: 4, "A-": 3.7, "B+": 3.3, B: 3, "B-": 2.7, "C+": 2.3, C: 2, "C-": 1.7, "D+": 1.3, D: 1, "D-": 0.7, F: 0,
};
export const gradePoints = (g: string | undefined) => (g === undefined ? undefined : POINTS[g.toUpperCase()]);

/** A class that earns credit and may fill requirements. */
export type Usable = {
  row: ClassRow;
  /** All codes for this course, including cross-listed and older numbers. */
  codes: Set<string>;
  tags: Set<string>;
  hours: number;
  level: 0 | 1 | 2; // completed, in progress, planned
};
/** Every class that may be used, plus every Vanderbilt grade that counts in a GPA. */
export type Classes = Usable[] & { graded: Usable[] };
export type CreditResult = {
  usable: Classes;
  /** Classes whose Vanderbilt equivalent or grade isn't known. */
  unknown: ClassRow[];
  credit: Record<string, { hours: number; reason: string }>;
  questions: { rowId: string; question: string }[];
  earnedHours: number;
  gpa: number | null;
};

export function gpaOf(classes: Usable[]): number | null {
  const hours = classes.reduce((t, u) => t + u.hours, 0);
  return hours ? classes.reduce((t, u) => t + gradePoints(u.row.grade)! * u.hours, 0) / hours : null;
}

export function codesFor(code: string, catalog: Catalog): Set<string> {
  const codes = new Set([code]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const group of catalog.sameCourse) {
      if (group.some((c) => codes.has(c)) && group.some((c) => !codes.has(c))) {
        group.forEach((c) => codes.add(c));
        grew = true;
      }
    }
  }
  return codes;
}

const LEVEL = { completed: 0, inProgress: 1, planned: 2 } as const;

export function countCredit(student: Student, catalog: Catalog): CreditResult {
  const credit: CreditResult["credit"] = {};
  const questions: CreditResult["questions"] = [];
  const unknown: ClassRow[] = [];
  const none = (r: ClassRow, reason: string) => { credit[r.id] = { hours: 0, reason }; };

  type Attempt = { row: ClassRow; code: string | null; order: number };
  const attempts: Attempt[] = [];
  student.classes.forEach((row, order) => {
    if (row.status === "withdrawn") return none(row, "Withdrawn, so it earns no credit.");
    const outside = row.credit !== "vanderbilt";
    const code = outside ? row.equivalent : row.code;
    if (row.status === "completed") {
      const points = gradePoints(row.grade);
      const readable = points !== undefined || row.grade === "P" || (outside && row.grade === undefined);
      if (!readable) {
        unknown.push(row);
        questions.push({ rowId: row.id, question: `What is the final grade for ${row.code}?` });
        return none(row, "No final grade yet, so no credit is counted.");
      }
      if ((row.credit === "transfer" || row.credit === "transferAfterAdmission") && points !== undefined && points < 1.7) {
        return none(row, "Transfer grades below C- earn no credit.");
      }
    }
    if (code === undefined) {
      unknown.push(row);
      questions.push({ rowId: row.id, question: `Which Vanderbilt course, if any, is ${row.code} equivalent to?` });
      attempts.push({ row, code: null, order }); // hours still count
      return;
    }
    attempts.push({ row, code, order });
  });

  // Group attempts at the same course. Topics courses that may be retaken stay apart.
  const groups = new Map<string, Attempt[]>();
  for (const a of attempts) {
    const course = a.code ? catalog.courses[a.code] : undefined;
    const key = a.code === null || course?.repeatable ? `row:${a.row.id}` : [...codesFor(a.code, catalog)].sort().join("|");
    groups.set(key, [...(groups.get(key) ?? []), a]);
  }

  const graded: Usable[] = [];
  const known = (codes: Set<string>) => [...codes].map((c) => catalog.courses[c]).filter((c): c is Course => !!c);
  const tagsOf = (codes: Set<string>) => new Set(known(codes).flatMap((c) => c.tags));
  const active: Attempt[] = [];
  for (const group of groups.values()) {
    group.sort((a, b) => a.row.term.localeCompare(b.row.term) || a.order - b.order);
    const latest = group.filter((a) => a.row.status === "completed").at(-1);
    const latestPoints = gradePoints(latest?.row.grade);
    if (latest && latest.row.credit === "vanderbilt" && latestPoints !== undefined) {
      const codes = codesFor(latest.code!, catalog);
      graded.push({ row: latest.row, codes, tags: tagsOf(codes), hours: latest.row.hours, level: 0 });
    }
    const failed = latestPoints === 0;
    const pending = group.filter((a) => a.row.status !== "completed")
      .sort((a, b) => LEVEL[a.row.status as "planned"] - LEVEL[b.row.status as "planned"]);
    const counts = latest && !failed ? latest : pending[0];
    if (counts) active.push(counts);
    for (const a of group) {
      if (a === counts) continue;
      none(a.row, a === latest ? "Failed, so it earns no credit."
        : a.row.status === "completed" ? "Replaced by a later attempt."
        : "A repeat of this course adds no hours.");
    }
  }

  // Shared limits take hours from the second course, or from test or transfer credit.
  const rank = (a: Attempt) => [LEVEL[a.row.status as "planned"], a.row.credit === "vanderbilt" ? 0 : 1] as const;
  active.sort((a, b) => rank(a)[0] - rank(b)[0] || rank(a)[1] - rank(b)[1] || a.row.term.localeCompare(b.row.term) || a.order - b.order);
  const usable: Usable[] = [];
  const inGroup = (u: Usable, codes: string[]) => codes.some((c) => u.codes.has(c));
  for (const { row, code } of active) {
    const codes = code ? codesFor(code, catalog) : new Set<string>();
    let hours = row.hours;
    let reason = row.status === "completed" ? "Counts in full." : "Will count in full if passed.";
    const limits = [
      ...known(codes).flatMap((c) => (c.creditLimits ?? []).map((l) => ({ others: usable.filter((u) => inGroup(u, l.with)), max: l.maxHours }))),
      ...usable.flatMap((u) => [...u.codes].flatMap((c) => catalog.courses[c]?.creditLimits ?? [])
        .filter((l) => l.with.some((w) => codes.has(w))).map((l) => ({ others: [u], max: l.maxHours }))),
    ];
    for (const { others, max } of limits) {
      const left = Math.max(0, max - others.reduce((s, u) => s + u.hours, 0));
      if (others.length && left < hours) {
        hours = left;
        reason = `Shares credit with ${others.map((u) => u.row.code).join(", ")}: at most ${max} hours together.`;
      }
    }
    credit[row.id] = { hours, reason };
    usable.push({ row, codes, tags: tagsOf(codes), hours, level: LEVEL[row.status as "planned"] });
  }

  return {
    usable: Object.assign(usable, { graded }), unknown, credit, questions,
    earnedHours: usable.filter((u) => u.level === 0).reduce((s, u) => s + u.hours, 0),
    gpa: gpaOf(graded),
  };
}
