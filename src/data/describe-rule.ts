// Says a rule in plain English, from the data itself, so a reviewer checks
// what the engine will do and not just what the label claims.
import type { CreditKind, Matcher, Program, Requirement } from "./rules-schema.ts";

const KIND: Record<CreditKind, string> = {
  vanderbilt: "Vanderbilt classes", test: "AP, IB and other test credit", transfer: "transfer credit",
  transferAfterAdmission: "transfer credit earned after admission", abroad: "study abroad credit",
};
const list = (items: string[], word: string) =>
  items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} ${word} ${items.at(-1)}`;
export const termName = (t: string) => `${{ 1: "Spring", 2: "Summer", 3: "Fall" }[t.slice(-1)]} ${t.slice(0, 4)}`;

export function describeMatcher(m: Matcher): string {
  const parts: string[] = [];
  if (m.codes) parts.push(list(m.codes, "or"));
  const { subject, numberFrom: from, numberTo: to } = m;
  if (subject || from !== undefined || to !== undefined) {
    parts.push(`any ${subject ? `${subject} ` : ""}class${
      from !== undefined && to !== undefined ? ` numbered ${from} to ${to}`
      : from !== undefined ? ` numbered ${from} or higher` : to !== undefined ? ` numbered ${to} or lower` : ""}`);
  }
  if (m.anyTag) parts.push(`${parts.length ? "" : "any class "}tagged ${list(m.anyTag, "or")}`);
  if (m.anyOf) parts.push(m.anyOf.map((x) => `(${describeMatcher(x)})`).join(" or "));
  if (m.topic) parts.push(`with "${m.topic}" in its title`);
  if (m.takenBefore) parts.push(`taken before ${termName(m.takenBefore)}`);
  if (m.takenFrom) parts.push(`taken in ${termName(m.takenFrom)} or later`);
  if (m.onlyCredit) parts.push(`counting only ${list(m.onlyCredit.map((k) => KIND[k]), "or")}`);
  if (m.noPassFail) parts.push("not counting classes graded Pass");
  if (m.except) parts.push(`except ${describeMatcher(m.except)}`);
  if (m.notCredit) parts.push(`not counting ${list(m.notCredit.map((k) => KIND[k]), "or")}`);
  return parts.join(", ");
}

const amount = (n: number | undefined, unit: string) => (n === undefined ? [] : [`${n} ${unit}${n === 1 ? "" : unit.endsWith("s") ? "es" : "s"}`]);

export function describeRule(r: Requirement, p: Program, labelOf: (id: string) => string): string {
  // Top-level requirements that use classes, leaving out ones that only add up others.
  const usesClasses = (x: Requirement): boolean => x.type === "courses" || ((x.type === "all" || x.type === "choose") && x.children.some(usesClasses));
  const classRules = p.requirements.filter(usesClasses).map((x) => x.id);
  const over = (ids: string[]) => ids.includes("*") ? "all classes that earned credit" :
    ids.length > 4 && classRules.every((id) => ids.includes(id)) ? `the whole ${p.kind}` : list(ids.map((i) => `"${labelOf(i)}"`), "and");
  const waived = r.waivedFor ? " Waived for transfer students." : "";
  const text = ((): string => {
    switch (r.type) {
      case "courses":
        return `At least ${[...amount(r.minCourses, "class"), ...amount(r.minHours, "hour")].join(" and ")} from: ${describeMatcher(r.from)}.` +
          (r.minGrade ? ` Each needs a grade of ${r.minGrade} or better.` : "");
      case "condition": {
        const min = [...amount(r.minCourses, "class"), ...amount(r.minHours, "hour")];
        const max = [...amount(r.maxCourses, "class"), ...amount(r.maxHours, "hour")];
        const limits = [min.length ? `at least ${min.join(" and ")}` : "", max.length ? `at most ${max.join(" and ")}` : ""].filter(Boolean).join(" and ");
        return `Among the classes used for ${over(r.over)}: ${limits}${r.matching ? ` must be ${describeMatcher(r.matching)}` : ""}.`
          .replace(/(at most [^:]*?) must be/, "$1 may be");
      }
      case "tagTotals": {
        const sum = Object.values(r.totals).reduce((a, b) => a + b, 0);
        return `The classes used for ${over(r.over)} must together carry ${sum} tags: ${Object.entries(r.totals).map(([t, n]) => `${t} ×${n}`).join(", ")}. A class counts once for each tag it has.`;
      }
      case "testScore":
        return `A score of ${r.minScore} or higher on ${r.test}${r.takenFrom ? `, taken in ${termName(r.takenFrom)} or later` : ""}${r.takenBefore ? `, taken before ${termName(r.takenBefore)}` : ""}.`;
      case "gpa": return `A GPA of at least ${r.minGpa.toFixed(3)} across all classes taken that are ${describeMatcher(r.matching)}, including failed ones.`;
      case "all": return "Every part below.";
      case "choose": return `Any ${r.count} of the ${r.children.length} options below.`;
      case "track": return `The student picks one track: ${list(r.options.map((o) => o.label), "or")}.`;
      case "unclear": return `Always shown as "needs confirmation": ${r.question}`;
    }
  })();
  return text + waived;
}
