// A small wrapper around the HiGHS solver, which runs in Node and the browser.
import loadHighs from "highs";

export type Expr = [number, string][];

export class LinearModel {
  private rows: string[] = [];
  private bounds: string[] = [];
  private binaries: string[] = [];
  private size = 0;

  binary(): string {
    const v = `b${this.size++}`;
    this.binaries.push(v);
    return v;
  }
  /** A number from 0 to max. */
  variable(max: number): string {
    const v = `v${this.size++}`;
    this.bounds.push(`0 <= ${v} <= ${max}`);
    return v;
  }
  add(expr: Expr, op: "<=" | ">=" | "=", value: number): void {
    const terms = expr.filter(([n]) => n !== 0);
    // The solver's text format has no empty rows, so use a variable fixed at 0.
    this.rows.push(`${terms.length ? text(terms) : `0 ${this.zero()}`} ${op} ${value}`);
  }
  private zeroVar?: string;
  private zero(): string {
    return (this.zeroVar ??= this.variable(0));
  }

  /** Maximizes each goal in turn, never giving up an earlier one. Null if unsolved. */
  async maximizeInOrder(goals: Expr[]): Promise<((v: string) => number) | null> {
    // A fresh solver each time: a failed solve can leave an instance unusable.
    const highs = await loadHighs();
    const kept: string[] = [];
    let columns: Record<string, { Primal?: number }> | null = null;
    for (const goal of goals) {
      const terms = goal.length ? goal : ([[0, this.zero()]] as Expr);
      const lp = ["Maximize", ` obj: ${text(terms)}`, "Subject To",
        ...[...this.rows, ...kept].map((r, i) => ` c${i}: ${r}`),
        "Bounds", ...this.bounds.map((b) => ` ${b}`), "Binary", ` ${this.binaries.join(" ")}`, "End"].join("\n");
      const result = highs.solve(lp, { mip_rel_gap: 0, mip_abs_gap: 0.5, time_limit: 10 });
      if (result.Status !== "Optimal") return null;
      columns = result.Columns as Record<string, { Primal?: number }>;
      kept.push(`${text(terms)} >= ${result.ObjectiveValue - 0.5}`); // goals have whole-number values
    }
    return (v) => columns?.[v]?.Primal ?? 0;
  }
}

const text = (e: Expr) => e.map(([n, v]) => `${n < 0 ? "-" : "+"} ${Math.abs(n)} ${v}`).join("\n ");
