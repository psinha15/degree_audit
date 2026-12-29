import { expect, test } from "vitest";
import { checkPlan, makePlan, readTranscript } from "../src/engine/index.ts";
import { catalog, course, fakes, student, took } from "./fake.ts";

const planned = (code: string, term: string) => took(code, { term, status: "planned", grade: undefined });
const limits = { maxHoursPerTerm: 18, awayTerms: [] as string[] };

test("a required class not offered in the planned term", () => {
  const c = catalog([course("FAKE 1000", { offered: ["fall"] })]);
  expect(checkPlan({ student: student([planned("FAKE 1000", "2027-1")]), catalog: c, limits }))
    .toMatchObject([{ kind: "notOffered", code: "FAKE 1000", term: "2027-1" }]);
  expect(checkPlan({ student: student([planned("FAKE 1000", "2027-3")]), catalog: c, limits })).toEqual([]);
});

test("an unknown offering pattern is flagged, not assumed", () => {
  expect(checkPlan({ student: student([planned("FAKE 1000", "2027-1")]), catalog: catalog(fakes(1000)), limits }))
    .toMatchObject([{ kind: "offeringUnknown" }]);
});

test("a plan with one term abroad", async () => {
  const both = { offered: ["fall", "spring"] as ("fall" | "spring")[] };
  const c = catalog([course("FAKE 1000", both), course("FAKE 2000", { ...both, prereq: { course: "FAKE 1000" } })]);
  const away = { maxHoursPerTerm: 18, awayTerms: ["2027-3"] };
  const rows = await makePlan({ student: student([]), catalog: c, limits: away,
    needed: ["FAKE 2000", "FAKE 1000"], terms: ["2027-1", "2027-3", "2028-1"] });
  expect(Object.fromEntries(rows.map((r) => [r.code, r.term]))).toEqual({ "FAKE 1000": "2027-1", "FAKE 2000": "2028-1" });
  expect(checkPlan({ student: student(rows), catalog: c, limits: away })).toEqual([]);
  expect(checkPlan({ student: student([planned("FAKE 1000", "2027-3")]), catalog: c, limits: away }))
    .toMatchObject([{ kind: "awayTerm", term: "2027-3" }]);
});

test("a transcript that cannot be read", async () => {
  const r = await readTranscript(new TextEncoder().encode("FAKE: this is not a PDF"));
  expect(r).toMatchObject({ ok: false });
  expect(r).not.toHaveProperty("classes");
});
