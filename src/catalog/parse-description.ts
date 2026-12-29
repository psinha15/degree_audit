// Pulls the facts printed inside a catalog description. Anything it can't read
// is null, never a guess. Free text is kept so people can see the original.
export type ParsedDescription = {
  hours: { min: number; max: number; raw: string } | null;
  /** "CORE A".."CORE E", "CORE LA" (World Language), "CORE LB" (Inquiry Lab), "LE HFA"... */
  tags: string[];
  /** Bracketed groups at the end that weren't recognized, for a person to look at. */
  unknownTags: string[];
  prerequisiteText: string | null;
  corequisiteText: string | null;
  offered: ("fall" | "spring" | "summer")[] | null;
  /** Together, this course and `with` earn at most `maxHours`. */
  creditLimits: { with: string[]; maxHours: number }[];
  /** Courses this one repeats: taking both earns credit once. */
  repeatCreditFor: string[];
  alsoListedAs: string[];
  gradedOnly: boolean;
};

const AXLE = ["HCA", "INT", "US", "SBS", "MNS", "P"];

/** Reads course numbers from a phrase; a bare number takes the last subject seen. */
export function readCodes(text: string, subject: string): string[] {
  const codes: string[] = [];
  let current = subject;
  for (const m of text.matchAll(/\b(?:([A-Z]{2,5}(?:-(?:PC|NYC))?|Math) ?)?(\d{4}[A-Z]?)\b/g)) {
    if (m[1]) current = m[1].toUpperCase();
    codes.push(`${current} ${m[2]}`);
  }
  return [...new Set(codes)];
}

export function parseDescription(code: string, description: string): ParsedDescription {
  const subject = code.split(" ")[0]!;
  const text = description.replace(/\s+/g, " ").trim();

  const hoursMatch = [...text.matchAll(/\[(\d+(?:\.\d+)?)(?:\s*[-–]\s*(\d+(?:\.\d+)?))?[^\]]*\]/g)].at(-1);
  const hours = hoursMatch
    ? { min: Number(hoursMatch[1]), max: Number(hoursMatch[2] ?? hoursMatch[1]), raw: hoursMatch[0] }
    : null;

  const tags: string[] = [];
  const unknownTags: string[] = [];
  const tail = hoursMatch ? text.slice(hoursMatch.index + hoursMatch[0].length) : "";
  for (const [, inner = ""] of tail.matchAll(/\(([^()]*)(?=[()])/g)) {
    const group = inner.trim().replace(/^AXLE:\s*/i, "");
    const core = group.match(/^CORE(?::\s*|\s+)([A-Z, ]+)$/i);
    const le = group.match(/^LE(?::\s*|\s+)([A-Z, ]+)$/i);
    const parts = (s: string) => s.toUpperCase().split(/[,\s]+/).filter(Boolean);
    if (core && parts(core[1]!).every((t) => /^([A-E]|LA|LB)$/.test(t))) {
      tags.push(...parts(core[1]!).map((t) => `CORE ${t}`));
    } else if (le && parts(le[1]!).every((t) => /^(HFA|SBS|MNS)$/.test(t))) {
      tags.push(...parts(le[1]!).map((t) => `LE ${t}`));
    } else if (AXLE.includes(group)) {
      tags.push(`AXLE ${group}`);
    } else if (!/^no axle credit$/i.test(group)) {
      unknownTags.push(group);
    }
  }

  const sentence = (re: RegExp) => text.match(re)?.[1]?.trim() ?? null;
  const both = sentence(/\bPrerequisite or corequisite: (.*?)(?=\.(?:\s|$)| \[)/i);
  const terms = text.match(/\b((?:FALL|SPRING|SUMMER)(?:, (?:FALL|SPRING|SUMMER))*)\b\.?(?= ?\[|$)/)?.[1];

  return {
    hours,
    tags: [...new Set(tags)],
    unknownTags,
    prerequisiteText: sentence(/(?<!or )\bPrerequisites?: (.*?)(?=\.(?:\s|$)| \[)/i),
    corequisiteText: sentence(/(?<!or )\bCorequisites?: (.*?)(?=\.(?:\s|$)| \[)/i) ?? (both && `(before or with) ${both}`),
    offered: terms ? (terms.toLowerCase().split(", ") as ParsedDescription["offered"]) : null,
    creditLimits: [...text.matchAll(/total credit for this course and (.*?) will not exceed (\d+) credit hours/gi)]
      .map((m) => ({ with: readCodes(m[1]!, subject), maxHours: Number(m[2]) })),
    repeatCreditFor: [...text.matchAll(/(?:serves as )?repeat credit for ([^.]*)/gi)].flatMap((m) => readCodes(m[1]!, subject)),
    alsoListedAs: [...text.matchAll(/(?:also listed as|same as|cross-listed (?:as|with)) ([^.]*)/gi)].flatMap((m) => readCodes(m[1]!, subject)),
    gradedOnly: /offered on a graded basis only/i.test(text),
  };
}
