// Assigns classes to requirements across all programs at once, using integer
// programming, then re-checks the answer with separate code (evaluate).
import { walk, type Matcher, type Program, type Requirement } from "../data/rules-schema.ts";
import { countCredit, gpaOf, gradePoints, type Classes, type Usable } from "./credit.ts";
import { canFill, matches } from "./match.ts";
import { LinearModel, type Expr } from "./solver.ts";
import type { Audit, AuditInput, RequirementResult, Status, Student } from "./types.ts";

const ONLY_HERE = "onlyHere";
const sharesHours = (p: Program) => p.kind === "major" || p.kind === "minor";
const key = (p: Program, reqId: string) => `${p.id}/${reqId}`;

/** Nested requirements that apply, following only the tracks the student chose. */
function active(reqs: Requirement[], s: Student): Requirement[] {
  return reqs.flatMap((r) => {
    if (r.type === "all" || r.type === "choose") return [r, ...active(r.children, s)];
    if (r.type === "track") return [r, ...active(r.options.find((o) => o.id === s.tracks?.[r.id])?.children ?? [], s)];
    return [r];
  });
}
const childrenOf = (r: Requirement, s: Student): Requirement[] =>
  r.type === "all" || r.type === "choose" ? r.children
  : r.type === "track" ? r.options.find((o) => o.id === s.tracks?.[r.id])?.children ?? [] : [];

const covers = (p: Program, s: Student) =>
  (!p.enteredFrom || s.entryTerm >= p.enteredFrom) && (!p.enteredBefore || s.entryTerm < p.enteredBefore);

/** A reason this requirement is met without using classes, if there is one. */
function metWithoutClasses(p: Program, r: { id: string } & Partial<Requirement>, s: Student): string | null {
  const ex = s.exceptions?.find((e) => e.programId === p.id && e.requirementId === r.id);
  if (ex) return `Exception approved by ${ex.approvedBy} on ${ex.approvedOn} (reported by student).`;
  if (r.waivedFor === "transferStudents" && s.enteredAs === "transfer") return "Waived for transfer students.";
  if (r.type === "testScore") {
    const hit = s.testScores.find((t) => t.test === r.test && t.score >= r.minScore! &&
      (!r.takenFrom || !t.term || t.term >= r.takenFrom) && (!r.takenBefore || (t.term !== undefined && t.term < r.takenBefore)));
    if (hit) return `Met by a score of ${hit.score} on ${hit.test}.`;
  }
  return null;
}

/** Which classes ended up in which requirement: key(program, requirement) -> classes. */
type Assignment = Map<string, Usable[]>;

export async function audit({ student, programs, catalog }: AuditInput): Promise<Audit> {
  const { usable, unknown, ...credit } = countCredit(student, catalog);
  const audited = programs.filter((p) => p.checked && covers(p.program, student)).map((p) => p.program);
  const out: Audit = { ...credit, programs: {}, pinProblems: [] };
  for (const { program } of programs) out.programs[program.id] = { programId: program.id, state: "notCheckedYet" };
  if (!audited.length) return out;

  const model = new LinearModel();
  const fill = new Map<string, Map<Usable, string>>(); // requirement -> class -> variable
  const met = new Map<string, string>();
  const optional = new Set<string>(); // options inside a "choose": not a gap when unmet
  const progress: Expr = [];

  const filled = (p: Program, over: string[]): [Usable, string][] => {
    const all = active(p.requirements, student);
    const ids = new Set(walk(all.filter((r) => over.includes(r.id))).map((r) => r.id));
    return [...ids].flatMap((id) => [...(fill.get(key(p, id)) ?? [])]);
  };
  const atLeast = (expr: Expr, min: number, metVar: string) => {
    model.add([...expr, [-min, metVar]], ">=", 0);
    // Partial progress is worth showing, up to the amount needed.
    const part = model.variable(min);
    model.add([...expr, [-1, part]], ">=", 0);
    progress.push([1, part]);
  };

  for (const p of audited) {
    const reqs = active(p.requirements, student);
    for (const r of reqs) {
      met.set(key(p, r.id), model.binary());
      if (r.type === "choose") walk(r.children).forEach((c) => optional.add(key(p, c.id)));
      if (r.type === "courses") {
        fill.set(key(p, r.id), new Map(usable.filter((u) => canFill(u, r)).map((u) => [u, model.binary()])));
      }
    }
    for (const u of usable) {
      const vars = reqs.flatMap((r) => fill.get(key(p, r.id))?.get(u) ?? []);
      if (vars.length > 1) model.add(vars.map((v) => [1, v]), "<=", 1); // once per program
    }
    for (const r of reqs) {
      const y = met.get(key(p, r.id))!;
      if (metWithoutClasses(p, r, student)) { model.add([[1, y]], "=", 1); continue; }
      const count = (rows: [Usable, string][]): Expr => rows.map(([, v]) => [1, v]);
      const hours = (rows: [Usable, string][]): Expr => rows.map(([u, v]) => [u.hours, v]);
      if (r.type === "courses" || r.type === "condition") {
        if (r.type === "condition" && r.over.includes("*")) {
          model.add([[1, y]], "=", evaluate(p, r, new Map(), usable, student, 2) ? 1 : 0);
          continue;
        }
        const rows = r.type === "courses" ? [...fill.get(key(p, r.id))!]
          : filled(p, r.over).filter(([u]) => !r.matching || matches(u, r.matching));
        if (r.minCourses) atLeast(count(rows), r.minCourses, y);
        if (r.minHours) atLeast(hours(rows), r.minHours, y);
        // Caps limit what may be counted, so extra classes are simply left out.
        if (r.type === "condition" && r.maxCourses !== undefined) model.add(count(rows), "<=", r.maxCourses);
        if (r.type === "condition" && r.maxHours !== undefined) model.add(hours(rows), "<=", r.maxHours);
      } else if (r.type === "gpa") {
        model.add([[1, y]], "=", evaluate(p, r, new Map(), usable, student, 0) ? 1 : 0);
      } else if (r.type === "tagTotals") {
        for (const [tag, total] of Object.entries(r.totals)) {
          atLeast(count(filled(p, r.over).filter(([u]) => u.tags.has(tag))), total, y);
        }
      } else if (r.type === "all" || r.type === "choose" || r.type === "track") {
        const kids = childrenOf(r, student);
        const needed = r.type === "choose" ? r.count : kids.length;
        model.add([...kids.map((c): [number, string] => [1, met.get(key(p, c.id))!]), [-(needed || 1), y]], ">=", 0);
      } else {
        model.add([[1, y]], "=", 0); // unclear, or a test score they don't have
      }
    }
  }
  for (const p of audited) {
    if (!p.minHoursOnlyHere) continue;
    const y = model.binary();
    met.set(key(p, ONLY_HERE), y);
    if (metWithoutClasses(p, { id: ONLY_HERE }, student)) { model.add([[1, y]], "=", 1); continue; }
    const varsIn = (q: Program, u: Usable) => active(q.requirements, student).flatMap((r) => fill.get(key(q, r.id))?.get(u) ?? []);
    const rows = usable.flatMap((u): Expr => {
      const here = varsIn(p, u);
      if (!here.length) return [];
      const only = model.binary();
      model.add([[1, only], ...here.map((v): [number, string] => [-1, v])], "<=", 0);
      for (const q of audited) {
        if (q === p || !sharesHours(q)) continue;
        const there = varsIn(q, u);
        if (there.length) model.add([[1, only], ...there.map((v): [number, string] => [1, v])], "<=", 1);
      }
      return [[u.hours, only]];
    });
    atLeast(rows, p.minHoursOnlyHere.hours, y);
  }

  const pinned = new Set<string>();
  for (const pin of student.pins ?? []) {
    const u = usable.find((x) => x.row.id === pin.rowId);
    const v = u && fill.get(`${pin.programId}/${pin.requirementId}`)?.get(u);
    const once = `${pin.programId}/${pin.rowId}`;
    const reason = !audited.some((p) => p.id === pin.programId) ? "This program isn't checked yet, so the pin can't be used."
      : !v ? "This class isn't allowed to fill this requirement, so the pin was ignored."
      : pinned.has(once) ? "This class is already pinned to another requirement in the same program."
      : null;
    if (reason) out.pinProblems.push({ rowId: pin.rowId, requirementId: pin.requirementId, reason });
    else { pinned.add(once); model.add([[1, v!]], "=", 1); }
  }

  // 1. Fill the most requirements. 2. On a tie, favor programs listed first.
  // 3. Show the most progress, using completed classes before planned ones.
  const counted = [...met].filter(([k]) => !optional.has(k));
  const rankOf = (k: string) => audited.length - audited.findIndex((p) => k.startsWith(`${p.id}/`));
  const useCost = [...fill.values()].flatMap((m) => [...m].map(([u, v]): [number, string] => [-(1 + u.level), v]));
  const solution = await model.maximizeInOrder([
    counted.map(([, v]) => [1, v]),
    counted.map(([k, v]) => [rankOf(k), v]),
    [...progress.map(([, v]): [number, string] => [10, v]), ...useCost],
  ]);

  const assignment: Assignment = new Map([...fill].map(([k, m]) =>
    [k, solution ? [...m].filter(([, v]) => solution(v) > 0.5).map(([u]) => u) : []]));

  for (const p of audited) {
    const requirements: Record<string, RequirementResult> = {};
    const reqs: ({ id: string } & Partial<Requirement>)[] = [...active(p.requirements, student), ...(p.minHoursOnlyHere ? [{ id: ONLY_HERE }] : [])];
    for (const r of reqs) {
      const k = key(p, r.id);
      const check = (level: 0 | 1 | 2) => evaluate(p, r, assignment, usable, student, level, audited);
      const rows = rowsFor(p, r, assignment, usable, student).map((u) => u.row.id);
      const free = metWithoutClasses(p, r, student);
      const said = solution ? solution(met.get(k)!) > 0.5 : null;
      let status: Status = check(0) ? "completed" : check(1) ? "inProgress" : check(2) ? "planned" : "notMet";
      let explanation = free ?? describe(p, r, status, assignment, usable, student);
      if (said === null || (said && status === "notMet") || (!said && status !== "notMet" && !optional.has(k))) {
        status = "needsConfirmation";
        explanation = "The two checks of this requirement didn't agree, so please confirm it with an adviser.";
      } else if (r.type === "unclear" && !free) {
        status = "needsConfirmation";
        explanation = r.question!;
      } else if (r.type === "track" && !free && !student.tracks?.[r.id]) {
        status = "needsConfirmation";
        explanation = "Choose a track to see what this requires.";
      } else if (status === "notMet" && r.type === "courses" && r.minGrade &&
          usable.some((u) => u.level === 0 && u.hours > 0 && gradePoints(u.row.grade) === undefined && matches(u, r.from!))) {
        status = "needsConfirmation";
        explanation = `This needs a grade of ${r.minGrade} or better, and the record doesn't show a letter grade for every class that fits.`;
      } else if (status === "notMet" && mightBeMet(p, r, assignment, usable, unknown, student)) {
        status = "needsConfirmation";
        explanation = `${explanation} ${unknown.map((u) => u.code).join(", ")} might count here once you answer the question about it.`;
      }
      requirements[r.id] = { status, rowIds: rows, explanation };
    }
    // A group is unsure when it's unmet and something it depends on is unsure.
    for (const r of [...active(p.requirements, student)].reverse()) {
      const kids = childrenOf(r, student);
      const mine = requirements[r.id]!;
      if (mine.status !== "notMet" || !kids.length) continue;
      const open = kids.filter((c) => requirements[c.id]!.status === "notMet").length;
      if (kids.length - open >= (r.type === "choose" ? r.count : kids.length)) mine.status = "needsConfirmation";
    }
    const top = [...p.requirements.map((r) => r.id), ...(p.minHoursOnlyHere ? [ONLY_HERE] : [])];
    out.programs[p.id] = {
      programId: p.id, state: "audited", requirements,
      complete: top.every((id) => requirements[id]!.status === "completed"),
    };
  }
  return out;
}

// ---- The separate check. It reads only the assignment, never the solver's answer. ----

function rowsFor(p: Program, r: { id: string } & Partial<Requirement>, a: Assignment, usable: Classes, s: Student): Usable[] {
  const inside = (reqs: Requirement[]) => [...new Set(active(reqs, s).flatMap((c) => a.get(key(p, c.id)) ?? []))];
  if (r.id === ONLY_HERE) return inside(p.requirements);
  if (r.type === "gpa") return usable.graded.filter((u) => matches(u, r.matching!));
  if (r.type === "condition" || r.type === "tagTotals") {
    const rows = r.over!.includes("*") ? usable : inside(active(p.requirements, s).filter((c) => r.over!.includes(c.id)));
    if (r.type === "tagTotals") return rows.filter((u) => Object.keys(r.totals!).some((t) => u.tags.has(t)));
    const { matching } = r as { matching?: Matcher };
    return rows.filter((u) => !matching || matches(u, matching));
  }
  return inside([r as Requirement]);
}

/** Is this requirement met, counting only classes up to `level`? */
function evaluate(p: Program, r: { id: string } & Partial<Requirement>, a: Assignment, usable: Classes, s: Student,
  level: 0 | 1 | 2, audited: Program[] = []): boolean {
  if (metWithoutClasses(p, r, s)) return true;
  const rows = rowsFor(p, r, a, usable, s).filter((u) => u.level <= level);
  const hours = rows.reduce((t, u) => t + u.hours, 0);
  if (r.id === ONLY_HERE) {
    const elsewhere = new Set(audited.filter((q) => q !== p && sharesHours(q)).flatMap((q) => rowsFor(q, { id: ONLY_HERE }, a, usable, s)));
    return rows.filter((u) => !elsewhere.has(u)).reduce((t, u) => t + u.hours, 0) >= p.minHoursOnlyHere!.hours;
  }
  switch (r.type) {
    case "courses":
      return rows.every((u) => canFill(u, r as Extract<Requirement, { type: "courses" }>)) &&
        rows.length >= (r.minCourses ?? 0) && hours >= (r.minHours ?? 0);
    case "condition":
      return rows.length >= (r.minCourses ?? 0) && hours >= (r.minHours ?? 0) &&
        rows.length <= (r.maxCourses ?? Infinity) && hours <= (r.maxHours ?? Infinity);
    case "gpa":
      return (gpaOf(rows) ?? -1) + 1e-9 >= r.minGpa!;
    case "tagTotals":
      return Object.entries(r.totals!).every(([t, n]) => rows.filter((u) => u.tags.has(t)).length >= n);
    case "all": case "choose": case "track": {
      const kids = childrenOf(r as Requirement, s);
      const ok = kids.filter((c) => evaluate(p, c, a, usable, s, level, audited)).length;
      return kids.length > 0 && ok >= (r.type === "choose" ? (r as { count: number }).count : kids.length);
    }
    default:
      return false;
  }
}

/** Could classes with unknown facts close this gap? */
function mightBeMet(p: Program, r: { id: string } & Partial<Requirement>, a: Assignment, usable: Classes,
  unknown: Student["classes"], s: Student): boolean {
  if (!unknown.length) return false;
  const reqs = active(p.requirements, s);
  const accepts = (c: Requirement) => c.type !== "courses" ? [] : unknown.filter((u) =>
    !c.from.notCredit?.includes(u.credit) && (!c.from.onlyCredit || c.from.onlyCredit.includes(u.credit)));
  const rows = rowsFor(p, r, a, usable, s);
  const extra = r.type === "courses" ? accepts(r as Requirement)
    : r.id === ONLY_HERE || (r.type === "condition" && r.over!.includes("*")) ? unknown
    : r.type === "condition" || r.type === "tagTotals"
      ? [...new Set(active(reqs.filter((c) => r.over!.includes(c.id)), s).flatMap(accepts))]
    : [];
  if (!extra.length) return false;
  const extraHours = extra.reduce((t, u) => t + u.hours, 0);
  const hours = rows.reduce((t, u) => t + u.hours, 0);
  if (r.type === "tagTotals") {
    return Object.entries(r.totals!).every(([t, n]) => rows.filter((u) => u.tags.has(t)).length + extra.length >= n);
  }
  if (r.id === ONLY_HERE) return true;
  const { minCourses = 0, minHours = 0 } = r as { minCourses?: number; minHours?: number };
  return rows.length + extra.length >= minCourses && hours + extraHours >= minHours;
}

function describe(p: Program, r: { id: string } & Partial<Requirement>, status: Status, a: Assignment, usable: Classes, s: Student): string {
  const rows = rowsFor(p, r, a, usable, s);
  const names = rows.map((u) => u.row.code).join(", ");
  const hours = rows.reduce((t, u) => t + u.hours, 0);
  if (r.id === ONLY_HERE) return `At least ${p.minHoursOnlyHere!.hours} hours must count here and toward no other major or minor.`;
  if (r.type === "tagTotals") {
    const left = Object.entries(r.totals!).map(([t, n]) => [t, n - rows.filter((u) => u.tags.has(t)).length] as const).filter(([, n]) => n > 0);
    return left.length ? `Tags still needed: ${left.map(([t, n]) => `${t} ×${n}`).join(", ")}.` : `All tags covered by ${names}.`;
  }
  if (r.type === "gpa") {
    const gpa = gpaOf(rows);
    return gpa === null ? "No letter grades yet." : `GPA of ${gpa.toFixed(3)} across ${names}. The minimum is ${r.minGpa!.toFixed(3)}.`;
  }
  if (r.type === "testScore") return "No qualifying score entered.";
  if (r.type === "courses" || r.type === "condition") {
    const { minCourses, minHours } = r as { minCourses?: number; minHours?: number };
    const have = rows.length ? `${names} count${rows.length === 1 ? "s" : ""} here for "${r.label}".` : "No class counts here yet.";
    if (status !== "notMet") return r.type === "condition" && !minCourses && !minHours ? "Within the limit." : have;
    const need = [
      minCourses && rows.length < minCourses ? `${minCourses - rows.length} more class${minCourses - rows.length === 1 ? "" : "es"}` : "",
      minHours && hours < minHours ? `${minHours - hours} more hours` : "",
    ].filter(Boolean).join(" and ");
    return `${have} Still needed: ${need}.`;
  }
  return status === "notMet" ? "Some parts below are still open." : "All the parts it needs are covered.";
}
