// A program is "checked" only while a person's approval matches the exact rules
// and source text they read. Editing either returns it to "not checked yet".
import { createHash } from "node:crypto";
import type { Approval, Program } from "./rules-schema.ts";

function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object") {
    return `{${Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([k, x]) => `${JSON.stringify(k)}:${canonical(x)}`).join(",")}}`;
  }
  return JSON.stringify(v);
}
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

export const rulesHash = (p: Program) => sha(canonical(p));
/** `texts` holds each document in program.sourceDocs, by path. */
export const sourceHash = (p: Program, texts: Record<string, string>) =>
  sha(canonical(p.sourceDocs.map((d) => {
    const text = texts[d];
    if (text === undefined) throw new Error(`missing source ${d}`);
    return [d, text];
  })));

export function isChecked(p: Program, texts: Record<string, string>, approvals: Approval[]): boolean {
  return approvals.some((a) =>
    a.programId === p.id && a.catalogYear === p.catalogYear &&
    a.rulesHash === rulesHash(p) && a.sourceHash === sourceHash(p, texts));
}
