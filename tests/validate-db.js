// Schema audit of the live Recall database (JSON files pulled from the artifact).
const fs = require("fs");
const path = require("path");
const dir = path.join(__dirname, "..", ".live", "db", "decks");
const STATES = new Set(["new", "learning", "review"]);
const problems = [];
let decks = 0, cards = 0, byState = { new: 0, learning: 0, review: 0 }, suspended = 0;

for (const file of fs.readdirSync(dir)) {
  const id = file.replace(/\.json$/, "");
  const d = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8"));
  decks++;
  if (typeof d.name !== "string" || !d.name.trim()) problems.push(`${id}: missing name`);
  if (typeof d.cards !== "object" || d.cards === null) { problems.push(`${id}: missing cards map`); continue; }
  for (const [cid, c] of Object.entries(d.cards)) {
    cards++;
    const where = `${id}/${cid}`;
    if (typeof c.f !== "string" || !c.f.trim()) problems.push(`${where}: empty front`);
    if (typeof c.b !== "string") problems.push(`${where}: back not a string`);
    if (!STATES.has(c.state)) problems.push(`${where}: bad state "${c.state}"`);
    else byState[c.state]++;
    if (typeof c.ease !== "number" || c.ease < 1.3 || c.ease > 5) problems.push(`${where}: ease out of range (${c.ease})`);
    if (!Number.isFinite(c.ivl) || c.ivl < 0 || c.ivl > 3650) problems.push(`${where}: bad ivl (${c.ivl})`);
    if (!Number.isFinite(c.due) || c.due < 0) problems.push(`${where}: bad due (${c.due})`);
    if (c.state === "review" && c.due > Date.now() + 11 * 365 * 86400000) problems.push(`${where}: due absurdly far (${new Date(c.due).toISOString()})`);
    if (c.state === "review" && c.ivl < 1) problems.push(`${where}: review card with ivl ${c.ivl}`);
    for (const k of ["reps", "lapses", "step"]) if (!Number.isInteger(c[k]) || c[k] < 0) problems.push(`${where}: bad ${k} (${c[k]})`);
    if (typeof c.susp !== "boolean") problems.push(`${where}: susp not boolean`);
    if (/<\s*(script|iframe|object|embed)\b/i.test(c.f + " " + c.b)) problems.push(`${where}: suspicious HTML tag in content`);
  }
  if (!Object.keys(d.cards).length && id !== "hello-5axt") problems.push(`${id}: deck has no cards`);
}
const meta = JSON.parse(fs.readFileSync(path.join(__dirname, "..", ".live", "db", "meta", "app.json"), "utf8"));
for (const k of ["goal", "newPerSession"]) if (!Number.isFinite(meta[k])) problems.push(`meta: bad ${k}`);
if (!["simple", "full"].includes(meta.mode)) problems.push(`meta: bad mode "${meta.mode}"`);

console.log(JSON.stringify({ decks, cards, byState, suspended, meta, problems }, null, 1));
process.exitCode = problems.length ? 1 : 0;
