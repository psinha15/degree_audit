// Not built yet: the tests in tests/ come first. Each function fails loudly
// so that nothing can mistake "not built" for a real answer.
import type { Audit, AuditInput, Catalog, ClassRow, PlanLimits, PlanProblem, Student } from "./types.ts";

const notBuilt = (name: string): never => {
  throw new Error(`${name} is not built yet`);
};

export const audit = async (_: AuditInput): Promise<Audit> => notBuilt("audit");
export const checkPlan = (_: { student: Student; catalog: Catalog; limits: PlanLimits }): PlanProblem[] => notBuilt("checkPlan");
/** Places `needed` courses into terms. Returns planned rows. */
export const makePlan = async (_: {
  student: Student; catalog: Catalog; limits: PlanLimits; needed: string[]; terms: string[];
}): Promise<ClassRow[]> => notBuilt("makePlan");
export type TranscriptResult = { ok: true; classes: ClassRow[]; warnings: string[] } | { ok: false; message: string };
export const readTranscript = async (_: Uint8Array): Promise<TranscriptResult> => notBuilt("readTranscript");
