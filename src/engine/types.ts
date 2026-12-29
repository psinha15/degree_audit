import type { CreditKind, Program } from "../data/rules-schema.ts";

export type Prereq =
  | { course: string; minGrade?: string; mayBeConcurrent?: boolean }
  | { all: Prereq[] }
  | { any: Prereq[] }
  /** Couldn't be read by code, e.g. "a course in computer science". */
  | { unclear: string };

export type Season = "fall" | "spring" | "summer";
export type Course = {
  code: string;
  title: string;
  hours: number;
  tags: string[];
  prereq?: Prereq;
  /** Undefined means the catalog doesn't say. */
  offered?: Season[];
  /** May be taken again for new credit, e.g. special topics. */
  repeatable?: boolean;
  creditLimits?: { with: string[]; maxHours: number }[];
};
export type Catalog = {
  courses: Record<string, Course>;
  /** Codes for one course: cross-listed, renumbered or merged. Credit counts once. */
  sameCourse: string[][];
};

export type ClassRow = {
  id: string;
  credit: CreditKind;
  /** Code as printed. For transfer credit this is the OTHER school's code. */
  code: string;
  title?: string;
  /** Vanderbilt course for outside credit. null: confirmed none. undefined: not known yet. */
  equivalent?: string | null;
  term: string;
  hours: number;
  grade?: string;
  status: "completed" | "inProgress" | "planned" | "withdrawn";
};
export type Student = {
  entryTerm: string;
  enteredAs: "firstYear" | "transfer";
  classes: ClassRow[];
  testScores: { test: string; score: number; term?: string }[];
  tracks?: Record<string, string>;
  pins?: { rowId: string; programId: string; requirementId: string }[];
  /** Always shown as "reported by student". */
  exceptions?: { programId: string; requirementId: string; approvedBy: string; approvedOn: string; note?: string }[];
};

export type Status = "completed" | "inProgress" | "planned" | "notMet" | "needsConfirmation";
export type RequirementResult = { status: Status; rowIds: string[]; explanation: string };
/** An unchecked program has no field that could say a requirement is satisfied. */
export type ProgramAudit =
  | { programId: string; state: "notCheckedYet" }
  /** `requirements` is keyed by requirement id, plus "onlyHere" for minHoursOnlyHere. */
  | { programId: string; state: "audited"; complete: boolean; requirements: Record<string, RequirementResult> };

export type AuditInput = {
  student: Student;
  /** On a tie, programs listed first are filled first. */
  programs: { program: Program; checked: boolean }[];
  catalog: Catalog;
};
export type Audit = {
  programs: Record<string, ProgramAudit>;
  earnedHours: number;
  gpa: number | null;
  /** Credit each class earns after repeats, duplicates and shared limits. */
  credit: Record<string, { hours: number; reason: string }>;
  pinProblems: { rowId: string; requirementId: string; reason: string }[];
  /** Facts the student must supply, e.g. a transfer class's Vanderbilt equivalent. */
  questions: { rowId: string; question: string }[];
};

export type PlanLimits = { maxHoursPerTerm: number; awayTerms: string[] };
export type PlanProblem = {
  kind: "notOffered" | "offeringUnknown" | "awayTerm" | "prereqMissing" | "prereqUnclear" | "tooManyHours";
  term: string;
  code?: string;
  message: string;
};
