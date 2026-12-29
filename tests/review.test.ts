import { expect, test } from "vitest";
import { describeRule } from "../src/data/describe-rule.ts";
import { walk } from "../src/data/rules-schema.ts";
import { collegeCore, program, rule } from "./fake.ts";

test("rules read back in plain English, including every limit", () => {
  const all = walk(collegeCore.requirements);
  const say = (id: string) => describeRule(all.find((r) => r.id === id)!, collegeCore, (i) => all.find((r) => r.id === i)!.label);
  expect(say("capacity")).toBe("At least 5 classes from: any class tagged CORE A, CORE B, CORE C, CORE D or CORE E, not counting classes graded Pass, except any CORE class, not counting AP, IB and other test credit or transfer credit earned after admission.");
  expect(say("core-1010")).toBe("At least 1 class from: CORE 1010, not counting classes graded Pass. Waived for transfer students.");
  expect(say("capacity-hfa")).toBe('Among the classes used for "At least five Capacity courses": at least 1 class must be any class tagged LE HFA.');
  expect(say("tags")).toContain("16 tags: CORE A ×4, CORE B ×3");
});

test("a cap reads as a maximum", () => {
  const p = program("major", [rule("cap", { type: "condition", over: ["*"], matching: { codes: ["FAKE 3860"] }, maxHours: 6 })]);
  expect(describeRule(p.requirements[0]!, p, (i) => i)).toBe("Among the classes used for all classes that earned credit: at most 6 hours may be FAKE 3860.");
});
