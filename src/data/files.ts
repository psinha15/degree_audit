// Reads programs, sources and approvals from the data folder. Node only.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { Approval, Program } from "./rules-schema.ts";

export const root = join(import.meta.dirname, "../../data");
export const read = (path: string) => readFileSync(join(root, path), "utf8");
export const jsonIn = (dir: string) => existsSync(join(root, dir))
  ? readdirSync(join(root, dir)).filter((f) => f.endsWith(".json")).map((f) => `${dir}/${f}`) : [];
export const approvals = () => jsonIn("approvals").map((f) => Approval.parse(JSON.parse(read(f))));
export const sourcesOf = (p: Program) => Object.fromEntries(p.sourceDocs.map((d) => [d, read(d)]));

export function findProgram(year: string, id: string): Program {
  const file = `rules/${year}/${id}.json`;
  if (!/^\d{4}-\d{2}$/.test(year) || !/^[a-z0-9-]+$/.test(id) || !existsSync(join(root, file))) throw new Error(`No rules file data/${file}`);
  return Program.parse(JSON.parse(read(file)));
}
