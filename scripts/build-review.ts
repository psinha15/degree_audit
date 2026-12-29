// Makes one web page that shows a program's draft rules beside the source text.
//   npm run review -- 2026-27 college-core
import { mkdirSync, writeFileSync } from "node:fs";
import { approvals, findProgram, sourcesOf } from "../src/data/files.ts";
import { isChecked, rulesHash, sourceHash } from "../src/data/approval.ts";
import { describeRule, termName } from "../src/data/describe-rule.ts";
import { walk, type Requirement } from "../src/data/rules-schema.ts";

const [year = "", file = ""] = process.argv.slice(2);
const p = findProgram(year, file);
const texts = sourcesOf(p);
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const all = walk(p.requirements);
const labelOf = (id: string) => all.find((r) => r.id === id)?.label ?? id;

/** Find a quote even where the source wraps its lines differently. */
const locate = (text: string, quote: string): [number, number] | null => {
  const m = text.match(new RegExp(quote.trim().split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+")));
  return m ? [m.index!, m.index! + m[0].length] : null;
};
const cites = [...all.map((r) => ({ id: r.id, ...r.source })), ...(p.minHoursOnlyHere ? [{ id: "onlyHere", ...p.minHoursOnlyHere.source }] : [])];
const marked = p.sourceDocs.map((doc, i) => {
  const text = texts[doc]!;
  const spans = cites.filter((c) => c.doc === doc).map((c) => {
    const at = locate(text, c.quote);
    if (!at) throw new Error(`${c.id}: quote not found in ${doc}`);
    return { id: c.id, at };
  });
  // Quotes can overlap, so cut the text wherever one starts or ends.
  const cuts = [...new Set([0, text.length, ...spans.flatMap((s) => s.at)])].sort((a, b) => a - b);
  const html = cuts.slice(0, -1).map((from, k) => {
    const ids = spans.filter((s) => s.at[0] <= from && s.at[1] >= cuts[k + 1]!).map((s) => s.id);
    const piece = esc(text.slice(from, cuts[k + 1]));
    return ids.length ? `<mark data-ids="${esc(ids.join(" "))}">${piece}</mark>` : piece;
  }).join("");
  return `<details ${i === 0 ? "open" : ""}><summary>${esc(doc)}</summary><div class="text">${html}</div></details>`;
}).join("");

let boxes = 0;
const card = (id: string, label: string, text: string, quote: string, inner = "") => {
  boxes++;
  return `<li class="rule"><label><input type="checkbox"><span class="name">${esc(label)}</span></label>
<p>${esc(text)}</p><button type="button" class="quote" data-id="${esc(id)}">“${esc(quote)}”</button>${inner}</li>`;
};
const rule = (r: Requirement): string => card(r.id, r.label, describeRule(r, p, labelOf), r.source.quote,
  r.type === "all" || r.type === "choose" ? `<ul>${r.children.map(rule).join("")}</ul>`
  : r.type === "track" ? r.options.map((o) => `<h3>${esc(o.label)}</h3><ul>${o.children.map(rule).join("")}</ul>`).join("") : "");
const rules = p.requirements.map(rule).join("") + (p.minHoursOnlyHere
  ? card("onlyHere", "Unshared hours", `At least ${p.minHoursOnlyHere.hours} hours must count here and toward no other major or minor.`, p.minHoursOnlyHere.source.quote) : "");

// Ties the approval to exactly what this page shows.
const print = `${rulesHash(p).slice(0, 12)}-${sourceHash(p, texts).slice(0, 12)}`;
const who = [p.enteredFrom && `entered ${termName(p.enteredFrom)} or later`, p.enteredBefore && `entered before ${termName(p.enteredBefore)}`].filter(Boolean).join(" and ");
const checked = isChecked(p, texts, approvals());

const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Review: ${esc(p.name)}</title>
<style>
:root{color-scheme:light;--ink:#1f1d1a;--soft:#66615a;--line:#ddd8ce;--gold:#f3e3b5;--strong:#e0b94a}
*{box-sizing:border-box}body{margin:0;font:16px/1.5 system-ui,sans-serif;color:var(--ink);background:#fff}
header{padding:20px 24px;border-bottom:1px solid var(--line)}h1{font-size:24px;margin:0 0 4px}h2{font-size:18px;margin:0 0 12px}h3{font-size:16px}
header p{margin:4px 0;color:var(--soft);max-width:75ch}
main{display:grid;grid-template-columns:1fr 1fr}section{padding:20px 24px;min-width:0}
#source{border-left:1px solid var(--line);position:sticky;top:0;height:100vh;overflow:auto;background:#faf8f4}
ul{list-style:none;padding:0;margin:0}li ul{margin:12px 0 0 28px}
.rule{padding:14px 0;border-top:1px solid var(--line)}.rule p{margin:4px 0 6px 28px}
label{display:flex;gap:10px;align-items:baseline}.name{font-weight:600}input[type=checkbox]{width:18px;height:18px;flex:none;position:relative;top:3px}
.quote{margin-left:28px;text-align:left;font:inherit;font-size:14px;color:var(--soft);background:none;border:0;padding:4px 0;cursor:pointer;text-decoration:underline;text-underline-offset:3px}
.text{white-space:pre-wrap;overflow-wrap:anywhere;font-size:14px;padding:8px 0}summary{cursor:pointer;font-weight:600;overflow-wrap:anywhere;padding:6px 0}
mark{background:var(--gold);color:inherit}mark.on{background:var(--strong)}
.notes{background:#faf8f4;padding:14px 18px;margin:0 0 20px}.notes ul{list-style:disc;padding-left:20px}
#approve{border-top:2px solid var(--ink);padding-top:18px;margin-top:8px}#approve input[type=text]{font:inherit;padding:8px;width:100%;max-width:320px;border:1px solid var(--soft)}
#approve button{font:inherit;padding:9px 16px;margin-top:12px;background:var(--ink);color:#fff;border:0;cursor:pointer}#approve button:disabled{background:#a29d94;cursor:default}
output{display:block;margin-top:12px;font-family:ui-monospace,monospace;font-size:14px;overflow-wrap:anywhere}
@media(max-width:800px){main{grid-template-columns:1fr}#source{position:static;height:auto;border-left:0;border-top:1px solid var(--line)}}
</style>
<header><h1>${esc(p.name)}, ${esc(p.catalogYear)}</h1>
<p>${checked ? "Checked." : "Not checked yet."}${who ? ` For students who ${esc(who)}.` : ""} <a href="${esc(p.sourceUrl)}">Official catalog page</a></p>
<p>Tick each rule once it matches the source. Select a quote to find it in the text. Highlighted text is used by a rule, so read the rest for anything the rules missed.</p></header>
<main><section><h2>Draft rules</h2>
${p.reviewerNotes?.length ? `<div class="notes"><strong>Please look closely at these</strong><ul>${p.reviewerNotes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul></div>` : ""}
<ul>${rules}</ul>
<div id="approve"><h2>Approve</h2><p id="left"></p>
<label for="name">Your name, as it should be recorded</label><input id="name" type="text" autocomplete="off"><br>
<button type="button" id="make" disabled>Make approval message</button><output id="out"></output></div></section>
<section id="source"><h2>Source text</h2>${marked}</section></main>
<script>
const boxes=[...document.querySelectorAll(".rule input")],name=document.getElementById("name"),make=document.getElementById("make"),left=document.getElementById("left"),out=document.getElementById("out");
function update(){const n=boxes.filter(b=>!b.checked).length;left.textContent=n?n+" of ${boxes} rules left to tick.":"All rules ticked.";make.disabled=n>0||!name.value.trim();out.textContent=""}
boxes.forEach(b=>b.addEventListener("change",update));name.addEventListener("input",update);update();
document.querySelectorAll(".quote").forEach(q=>q.addEventListener("click",()=>{document.querySelectorAll("mark.on").forEach(m=>m.classList.remove("on"));
const hits=[...document.querySelectorAll("mark")].filter(m=>m.dataset.ids.split(" ").includes(q.dataset.id));hits.forEach(m=>m.classList.add("on"));
if(hits[0]){hits[0].closest("details").open=true;hits[0].scrollIntoView({block:"center"})}}));
make.addEventListener("click",()=>{const t="I approve ${year} ${file} (${print}). Reviewer: "+name.value.trim();out.textContent=t;
if(navigator.clipboard)navigator.clipboard.writeText(t).then(()=>{out.textContent=t+"  (copied)"},()=>{})});
</script></html>`;
mkdirSync("review", { recursive: true });
writeFileSync(`review/${file}.html`, html);
console.log(`review/${file}.html: ${boxes} rules, fingerprint ${print}`);
