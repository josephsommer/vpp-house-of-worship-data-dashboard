// node --test "tests/*.test.js"
const test = require("node:test");
const assert = require("node:assert/strict");
["data", "engine", "nlq"].forEach((f) => require(`../js/${f}.js`));
const engine = Engine.createEngine(CASE_DATA);
const { parse } = NLQ.createParser(engine);
const GUNS = ["Firearm (Unknown)", "Handgun", "Shotgun", "Assault Weapon", "Rifle"];

// question -> [filters as {field: value}, other expected spec parts]
const show = (fs) => Object.fromEntries(fs.map((f) => [(f.op === "notin" ? "!" : "") + f.f, f.v]));
const READS = [
  ["How many attacks happened in Texas?", { state: ["TX"] }, { intent: "count", measure: "cases" }],
  ["Which states had the most shootings since 2015?", { year: [2015, null], weapon: GUNS }, { group: "state" }],
  ["How many people were killed in Florida between 2010 and 2015?", { year: [2010, 2015], state: ["FL"] }, { measure: "victims" }],
  ["shootings not in Texas", { weapon: GUNS, "!state": ["TX"] }],
  ["attacks outside texas", { "!state": ["TX"] }],
  ["attacks outside", { location: ["Outside", "Both"] }],
  ["cases with no evidence of mental illness", { "!mentalHealth": ["Yes"] }],
  ["handguns vs knives", { weapon: ["Handgun", "Knife or Cutting Instrument"] }, { group: "weapon" }],
  // who is being described
  ["black victims of white shooters", { vicRace: ["Black"], perpRace: ["White"] }],
  ["where the victim was a woman and the shooter was a man", { vicGender: ["Female"], perpGender: ["Male"] }, { group: null }],
  ["cases where a pastor was killed", { vicAffiliation: ["Pastor"] }],
  ["pastors who killed someone", { perpAffiliation: ["Pastor"] }],
  ["attacks by church members", { perpAffiliation: ["Church Member"] }],
  ["how many women were killed by their husbands", { vicGender: ["Female"], vicRelationship: ["Spouse"] }, { measure: "victims" }],
  ["stabbings of women by their ex-husbands", { weapon: ["Knife or Cutting Instrument"], vicGender: ["Female"], vicRelationship: ["Ex-Relationship"] }],
  // ages and counts
  ["victims under 18", { vicAge: [null, 17] }],
  ["perpetrators over 60 years old", { perpAge: [61, null] }],
  ["men over 50 killed", { vicAge: [51, null], vicGender: ["Male"] }],
  ["cases with more than 3 victims", { killed: [4, null] }],
  ["more than 5 people injured", { injured: [6, null] }, { measure: "cases" }],
  ["mass shootings", { killed: [4, null], weapon: GUNS }],
  // grouping, averages, superlatives
  ["bar chart of victims by age group", {}, { group: "vicAgeBand", measure: "victims", chart: "bar" }],
  ["pie chart of weapons used", {}, { group: "weapon", chart: "pie" }],
  ["average age of perpetrators", {}, { measure: "avg:perpAge", group: null }],
  ["average age of victims by weapon", {}, { measure: "avg:vicAge", group: "weapon" }],
  ["top 5 deadliest attacks", {}, { intent: "list", listSort: "-killed", limit: 5 }],
  ["deadliest year", {}, { group: "year", measure: "victims" }],
  ["youngest perpetrator", {}, { listSort: "perpAge", limit: 1 }],
  ["how did perpetrators get their guns", {}, { group: "weaponSource" }],
  // words with no field fall through to text search
  ["shootings during a funeral", { weapon: GUNS, "*": "funeral" }],
  ["Dylann Roof", { "*": "dylann roof" }],
  ["stabings in califronia", { weapon: ["Knife or Cutting Instrument"], state: ["CA"] }],
];
for (const [q, filters, rest = {}] of READS) {
  test(q, () => {
    const spec = parse(q);
    assert.deepEqual(show(spec.filters), filters);
    for (const [k, v] of Object.entries(rest)) assert.equal(spec[k], v, k);
  });
}

test("percentages separate the base from the condition", () => {
  const s = parse("What percent of shootings in Texas were gang related?");
  assert.equal(s.intent, "percent");
  assert.deepEqual(show(s.base), { weapon: GUNS, state: ["TX"] });
  assert.deepEqual(show(s.filters), { weapon: GUNS, state: ["TX"], gang: ["Yes"] });
  assert.equal(parse("percentage of victims who were women").measure, "victims");
});

test("the base survives a verb inside it", () => {
  const s = parse("what percentage of victims killed in Texas were black");
  assert.deepEqual(show(s.base), { state: ["TX"] });
  assert.equal(s.measure, "victims");
  assert.deepEqual(parse("what percentage of attacks that happened in Texas were domestic").base.map((f) => f.f), ["state"]);
  assert.deepEqual(parse("percentage of attacks that happened in Texas").base, []);
  assert.deepEqual(parse("percent of shootings at night").base.map((f) => f.f), ["weapon"]);
  assert.deepEqual(parse("what percentage of cases were domestic and involved a handgun").base, []);
});

test("nonsense is reported, not answered", () => {
  assert.equal(parse("hello there").understood, false);
  assert.equal(parse("").understood, false);
});

test("no question crashes the parser", () => {
  for (const q of ["?", "2015", "over", "by", "more than", "between 2010 and", "top", "IN", "\"", "how many", "not", "average", "percent"]) {
    engine.aggregate(parse(q));
  }
});
