// The format every program's requirements are written in. Adding or fixing a
// program means editing a JSON file that fits this schema, with no new code.
import { z } from "zod";

/** Terms sort as plain strings: 2026-1 spring, 2026-2 summer, 2026-3 fall. */
export const Term = z.string().regex(/^\d{4}-[123]$/);
export const CourseCode = z.string().regex(/^[A-Z-]+ \d{4}[A-Z]?$/);

/** Where a rule comes from. The quote must appear word for word in the source. */
const Source = z.strictObject({
  doc: z.string(), // path under data/
  quote: z.string().min(1),
});

export const CreditKind = z.enum(["vanderbilt", "test", "transfer", "transferAfterAdmission", "abroad"]);
export type CreditKind = z.infer<typeof CreditKind>;

/** Describes a set of courses. All the fields given must match. */
export type Matcher = {
  codes?: string[];
  subject?: string;
  numberFrom?: number;
  numberTo?: number;
  /** Tags as printed at the end of the description, e.g. "CORE A", "LE HFA". */
  anyTag?: string[];
  /** Special topics: words the section's own title must contain. */
  topic?: string;
  takenBefore?: string;
  takenFrom?: string;
  /** Kinds of credit that never count here, e.g. AP for the College Core. */
  notCredit?: CreditKind[];
  /** Only these kinds of credit count here. */
  onlyCredit?: CreditKind[];
  /** Leaves out classes graded Pass, where the rules require a letter grade. */
  noPassFail?: true;
  anyOf?: Matcher[];
  except?: Matcher;
};
export const Matcher: z.ZodType<Matcher> = z.lazy(() =>
  z.strictObject({
    codes: z.array(CourseCode).min(1).optional(),
    subject: z.string().optional(),
    numberFrom: z.number().int().optional(),
    numberTo: z.number().int().optional(),
    anyTag: z.array(z.string()).min(1).optional(),
    topic: z.string().optional(),
    takenBefore: Term.optional(),
    takenFrom: Term.optional(),
    notCredit: z.array(CreditKind).optional(),
    onlyCredit: z.array(CreditKind).optional(),
    noPassFail: z.literal(true).optional(),
    anyOf: z.array(Matcher).min(1).optional(),
    except: Matcher.optional(),
  }).refine((m) => Object.keys(m).some((k) => !["except", "notCredit", "onlyCredit", "noPassFail"].includes(k)), {
    message: "a matcher must say which courses it accepts",
  }),
);

const base = { id: z.string(), label: z.string(), source: Source };
const amount = {
  minCourses: z.number().int().positive().optional(),
  minHours: z.number().positive().optional(),
};

type Base = { id: string; label: string; source: { doc: string; quote: string } };
export type Requirement = Base & (
  /** Uses classes up: within one program a class fills only one of these. */
  | { type: "courses"; from: Matcher; minCourses?: number; minHours?: number; minGrade?: string }
  /** A check across classes that other requirements use. over: ["*"] means all credited classes. */
  | { type: "condition"; over: string[]; matching?: Matcher;
      minCourses?: number; minHours?: number; maxCourses?: number; maxHours?: number }
  /** Tag totals, where one class counts once for each tag it carries. */
  | { type: "tagTotals"; over: string[]; totals: Record<string, number> }
  /** Met by a test score, e.g. SAT Reading and Writing of 660. */
  | { type: "testScore"; test: string; minScore: number; takenFrom?: string; takenBefore?: string }
  /** GPA over every graded class that fits, failed ones included, used or not. */
  | { type: "gpa"; minGpa: number; matching: Matcher }
  | { type: "all"; children: Requirement[] }
  | { type: "choose"; count: number; children: Requirement[] }
  /** The student picks one option, which brings its own requirements. */
  | { type: "track"; options: { id: string; label: string; children: Requirement[] }[] }
  /** The source is missing or unclear. Always reported as "needs confirmation". */
  | { type: "unclear"; question: string }
) & { waivedFor?: "transferStudents" };

const waivedFor = z.literal("transferStudents").optional();
export const Requirement: z.ZodType<Requirement> = z.lazy(() =>
  z.discriminatedUnion("type", [
    z.strictObject({ ...base, waivedFor, type: z.literal("courses"), from: Matcher, ...amount, minGrade: z.string().optional() })
      .refine((r) => r.minCourses || r.minHours, { message: "needs minCourses or minHours" }),
    z.strictObject({ ...base, waivedFor, type: z.literal("condition"), over: z.array(z.string()).min(1), matching: Matcher.optional(), ...amount,
      maxCourses: z.number().int().nonnegative().optional(), maxHours: z.number().nonnegative().optional() })
      .refine((r) => r.minCourses ?? r.minHours ?? r.maxCourses ?? r.maxHours, { message: "needs a limit" }),
    z.strictObject({ ...base, waivedFor, type: z.literal("tagTotals"), over: z.array(z.string()).min(1),
      totals: z.record(z.string(), z.number().int().positive()) }),
    z.strictObject({ ...base, waivedFor, type: z.literal("testScore"), test: z.string(), minScore: z.number(),
      takenFrom: z.string().optional(), takenBefore: z.string().optional() }),
    z.strictObject({ ...base, waivedFor, type: z.literal("gpa"), minGpa: z.number().positive(), matching: Matcher }),
    z.strictObject({ ...base, waivedFor, type: z.literal("all"), children: z.array(Requirement).min(1) }),
    z.strictObject({ ...base, waivedFor, type: z.literal("choose"), count: z.number().int().positive(), children: z.array(Requirement).min(1) }),
    z.strictObject({ ...base, waivedFor, type: z.literal("track"),
      options: z.array(z.strictObject({ id: z.string(), label: z.string(), children: z.array(Requirement).min(1) })).min(1) }),
    z.strictObject({ ...base, waivedFor, type: z.literal("unclear"), question: z.string() }),
  ]),
);

export const Program = z.strictObject({
  id: z.string(),
  name: z.string(),
  school: z.string(),
  kind: z.enum(["core", "major", "minor", "degree"]),
  catalogYear: z.string().regex(/^\d{4}-\d{2}$/),
  /** Entry terms these rules cover. Anyone else sees "not checked yet". */
  enteredFrom: Term.optional(),
  enteredBefore: Term.optional(),
  sourceUrl: z.url(),
  /** Documents the rules were read from. Changing one undoes the approval. */
  sourceDocs: z.array(z.string()).min(1),
  /** Hours that must count for this program and no other major or minor. */
  minHoursOnlyHere: z.strictObject({ hours: z.number().positive(), source: Source }).optional(),
  requirements: z.array(Requirement).min(1),
  /** Doubts for the person approving this program. Not shown to students. */
  reviewerNotes: z.array(z.string()).optional(),
});
export type Program = z.infer<typeof Program>;

/** Written only when a person approves. The hashes tie it to exact text. */
export const Approval = z.strictObject({
  programId: z.string(),
  catalogYear: z.string(),
  reviewer: z.string().min(1),
  approvedOn: z.iso.date(),
  rulesHash: z.string(),
  sourceHash: z.string(),
});
export type Approval = z.infer<typeof Approval>;

/** Every requirement in a program, including nested ones. */
export function walk(reqs: Requirement[]): Requirement[] {
  return reqs.flatMap((r) => [
    r,
    ...(r.type === "all" || r.type === "choose" ? walk(r.children) : []),
    ...(r.type === "track" ? r.options.flatMap((o) => walk(o.children)) : []),
  ]);
}
