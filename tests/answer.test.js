const test = require("node:test");
const assert = require("node:assert/strict");
["data", "engine", "nlq", "answer"].forEach((f) => require(`../js/${f}.js`));
const engine = Engine.createEngine(CASE_DATA);
const { parse } = NLQ.createParser(engine);
const words = Wording.createWording(engine);
const ask = (q) => words.answer(parse(q));

// Expected numbers are recounted from the raw rows, not from the engine.
const cases = CASE_DATA.cases;
const victims = cases.flatMap((c) => c.victims.map((v) => ({ ...v, state: c.state })));

test("counts match a direct recount", () => {
  assert.equal(ask("How many attacks happened in Texas?").headline, `${cases.filter((c) => c.state === "TX").length} cases`);
  assert.equal(ask("how many people were killed in Texas").headline, `${victims.filter((v) => v.state === "TX").length} people killed`);
});

test("percentages divide by the right base", () => {
  const tx = victims.filter((v) => v.state === "TX");
  const black = tx.filter((v) => v.vicRace === "Black").length;
  assert.match(ask("what percentage of victims killed in Texas were black").detail, new RegExp(`^${black} of ${tx.length} victims`));
});

test("averages skip missing ages", () => {
  const ages = cases.map((c) => c.perpAge).filter((x) => x != null);
  assert.equal(ask("average age of perpetrators").headline, `${(ages.reduce((a, b) => a + b) / ages.length).toFixed(1)} years`);
});

test("unknown and N/A are never the headline", () => {
  assert.equal(ask("how did perpetrators get their guns").headline, "Purchased Legally");
  assert.equal(ask("What is the most common motive?").headline, "Domestic");
});

test("an average of one case is not the headline", () => {
  const a = ask("average age of perpetrators by situation");
  assert.equal(a.headline, "Domestic");
  assert.match(a.notes.join(), /Interpersonal/);
});

test("ties are shown, not hidden", () => {
  assert.match(ask("youngest perpetrator").headline, /tie/);
});

test("nothing found says so", () => {
  assert.equal(ask("shootings in Vermont").headline, "No matching cases");
});
