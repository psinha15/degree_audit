import { expect, test } from "vitest";
import { isChecked, rulesHash, sourceHash } from "../src/data/approval.ts";
import { parseDescription, readCodes } from "../src/catalog/parse-description.ts";
import { need, program } from "./fake.ts";

test("editing the rules or the source text undoes an approval", () => {
  const p = program("major", [need("intro", ["FAKE 1000"])]);
  const texts = { fake: "FAKE text" };
  const ok = [{ programId: p.id, catalogYear: p.catalogYear, reviewer: "FAKE person", approvedOn: "2026-12-29",
    rulesHash: rulesHash(p), sourceHash: sourceHash(p, texts) }];
  expect(isChecked(p, texts, ok)).toBe(true);
  expect(isChecked(program("major", [need("intro", ["FAKE 1001"])]), texts, ok)).toBe(false);
  expect(isChecked(p, { fake: "FAKE text, edited" }, ok)).toBe(false);
});

// The descriptions below are real catalog text, shortened.
test("reads ECON 3032", () => {
  const d = parseDescription("ECON 3032", "Experience with data and computer applications. Not open to students who have earned credit for 3035 or 3050. Total credit for this course and 3035 will not exceed 3 credit hours. Total credit for this course and 3050 will not exceed 3 credit hours. Prerequisite: 1020; either 1500, 1510, or both MATH 2820L and either MATH 2810 or 2820; and either Math 1201 or 1301. [3] (SBS)");
  expect(d.hours).toMatchObject({ min: 3, max: 3 });
  expect(d.tags).toEqual(["AXLE SBS"]);
  expect(d.creditLimits).toEqual([{ with: ["ECON 3035"], maxHours: 3 }, { with: ["ECON 3050"], maxHours: 3 }]);
  expect(d.prerequisiteText).toBe("1020; either 1500, 1510, or both MATH 2820L and either MATH 2810 or 2820; and either Math 1201 or 1301");
  expect(d.offered).toBeNull();
});

test("reads Core tags in each style the catalog uses", () => {
  const tags = (s: string) => parseDescription("CORE 2202", s).tags;
  expect(tags("Offered on a graded basis only. [4] (HCA) (CORE A, C, E)")).toEqual(["AXLE HCA", "CORE A", "CORE C", "CORE E"]);
  expect(tags("What it can accomplish. [3] (CORE C,E) (LE: HFA)  ")).toEqual(["CORE C", "CORE E", "LE HFA"]);
  expect(tags("Prerequisite: 1101. [3] (INT) (CORE LA)")).toEqual(["AXLE INT", "CORE LA"]);
  expect(tags("Soils. [1] (CORE:LB)")).toEqual(["CORE LB"]);
  expect(tags("Poetry. [3] (AXLE: HCA) (LE:HFA)")).toEqual(["AXLE HCA", "LE HFA"]);
  expect(tags("Language. [5] (INT (CORE LA)")).toEqual(["AXLE INT", "CORE LA"]);
  expect(tags("Topics vary. [3] (No AXLE credit)")).toEqual([]);
});

test("reads terms offered and cross-listings", () => {
  const d = parseDescription("CS 2201", "Also listed as ECE 2201. Continuation of CS 1101. Serves as repeat credit for ECE 2201. Prerequisite: CS 1101, 1104, or 1105. FALL, SPRING. [3]");
  expect(d.offered).toEqual(["fall", "spring"]);
  expect(d.alsoListedAs).toEqual(["ECE 2201"]);
  expect(d.repeatCreditFor).toEqual(["ECE 2201"]);
  expect(d.prerequisiteText).toBe("CS 1101, 1104, or 1105");
});

test("codes keep the last subject named", () => {
  expect(readCodes("either 1010, or MATH 2810 or 2820L", "ECON")).toEqual(["ECON 1010", "MATH 2810", "MATH 2820L"]);
});
