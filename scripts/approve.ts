// Records a person's approval, using the fingerprint from their review page.
//   npm run approve -- 2026-27 college-core <fingerprint> "<reviewer>"
// Only for relaying an approval a person actually gave. Never run it for a draft.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { rulesHash, sourceHash } from "../src/data/approval.ts";
import { findProgram, root, sourcesOf } from "../src/data/files.ts";
import { Approval } from "../src/data/rules-schema.ts";

const [year = "", file = "", print = "", reviewer = ""] = process.argv.slice(2);
const p = findProgram(year, file);
const hashes = { rulesHash: rulesHash(p), sourceHash: sourceHash(p, sourcesOf(p)) };
if (print !== `${hashes.rulesHash.slice(0, 12)}-${hashes.sourceHash.slice(0, 12)}`) {
  console.error("The rules or source changed since that review page was made. Make a new page and review it again.");
  process.exit(1);
}
const approval = Approval.parse({ programId: p.id, catalogYear: p.catalogYear, reviewer: reviewer.trim(),
  approvedOn: new Date().toISOString().slice(0, 10), ...hashes });
mkdirSync(join(root, "approvals"), { recursive: true });
writeFileSync(join(root, `approvals/${year}-${file}.json`), `${JSON.stringify(approval, null, 2)}\n`);
console.log(`Recorded: ${p.name}, approved by ${approval.reviewer}`);
