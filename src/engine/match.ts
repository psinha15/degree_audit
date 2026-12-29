import type { Matcher, Requirement } from "../data/rules-schema.ts";
import { gradePoints, type Usable } from "./credit.ts";

/** Does this class fit the description? Every field given must match. */
export function matches(u: Usable, m: Matcher): boolean {
  const { row } = u;
  const inRange = [...u.codes].some((c) => {
    const [subject, number] = c.split(" ");
    const n = parseInt(number ?? "", 10);
    return (m.subject === undefined || subject === m.subject) &&
      (m.numberFrom === undefined || n >= m.numberFrom) && (m.numberTo === undefined || n <= m.numberTo);
  });
  const usesRange = m.subject !== undefined || m.numberFrom !== undefined || m.numberTo !== undefined;
  return (
    (!m.codes || m.codes.some((c) => u.codes.has(c))) &&
    (!usesRange || inRange) &&
    (!m.anyTag || m.anyTag.some((t) => u.tags.has(t))) &&
    (!m.topic || (row.title ?? "").toLowerCase().includes(m.topic.toLowerCase())) &&
    (!m.takenBefore || row.term < m.takenBefore) &&
    (!m.takenFrom || row.term >= m.takenFrom) &&
    (!m.notCredit || !m.notCredit.includes(row.credit)) &&
    (!m.onlyCredit || m.onlyCredit.includes(row.credit)) &&
    (!m.noPassFail || row.grade !== "P") &&
    (!m.anyOf || m.anyOf.some((x) => matches(u, x))) &&
    (!m.except || !matches(u, m.except))
  );
}

/** Can this class fill this requirement? A class that earned no hours can't. */
export function canFill(u: Usable, r: Extract<Requirement, { type: "courses" }>): boolean {
  if (u.hours <= 0 && u.row.hours > 0) return false;
  if (r.minGrade && u.level === 0) {
    const got = gradePoints(u.row.grade);
    const needed = gradePoints(r.minGrade);
    // Pass and transfer grades don't show whether the minimum was met.
    if (got === undefined || needed === undefined || got < needed) return false;
  }
  return matches(u, r.from);
}
