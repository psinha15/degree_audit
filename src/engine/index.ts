export { audit } from "./audit.ts";

// The rest isn't built yet: their tests came first. Each fails loudly so nothing can mistake "not built" for a real answer.
import type { Catalog, ClassRow, PlanLimits, PlanProblem, Student } from "./types.ts";

const notBuilt = (name: string): never => {
  throw new Error(`${name} is not built yet`);
};

export const checkPlan = (_: { student: Student; catalog: Catalog; limits: PlanLimits }): PlanProblem[] => notBuilt("checkPlan");
/** Places `needed` courses into terms. Returns planned rows. */
export const makePlan = async (_: {
  student: Student; catalog: Catalog; limits: PlanLimits; needed: string[]; terms: string[];
}): Promise<ClassRow[]> => notBuilt("makePlan");
export type TranscriptResult = { ok: true; classes: ClassRow[]; warnings: string[] } | { ok: false; message: string };
export const readTranscript = async (_: Uint8Array): Promise<TranscriptResult> => notBuilt("readTranscript");
