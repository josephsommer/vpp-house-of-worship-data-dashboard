const test = require("node:test");
const assert = require("node:assert/strict");
["data", "engine"].forEach((f) => require(`../js/${f}.js`));
const e = Engine.createEngine(CASE_DATA);

test("every case's death count equals its victim rows", () => {
  for (const c of e.cases) assert.equal(c.killed, c.victims.length, `case ${c.id}`);
});

test("groups add up to the total for every coded field", () => {
  for (const f of e.fields.filter((x) => x.type !== "text")) {
    const measure = f.level === "victim" ? "victims" : "cases";
    const r = e.aggregate({ group: f.key, measure });
    assert.equal(r.sum, r.total, f.key);
  }
});

test("victim filters must all hold for the same victim", () => {
  const filters = [{ f: "vicGender", op: "in", v: ["Female"] }, { f: "vicAge", op: "range", v: [null, 17] }];
  for (const { victims } of e.match(filters)) {
    assert.ok(victims.length);
    for (const v of victims) assert.ok(v.vicGender === "Female" && v.vicAge <= 17);
  }
});

test("unknown ages never match an age range", () => {
  for (const { c } of e.match([{ f: "perpAge", op: "range", v: [null, 200] }])) assert.equal(typeof c.perpAge, "number");
});

test("grouping cases by a victim field counts each case once per group", () => {
  const r = e.aggregate({ group: "vicGender", measure: "cases" });
  for (const g of r.groups) assert.ok(g.value <= e.cases.length);
  assert.equal(r.additive, false);
});

test("text search matches word starts and survives odd input", () => {
  const hit = (v) => e.match([{ f: "*", op: "text", v }]).length;
  assert.ok(hit("parsonage") > 0);
  assert.equal(hit("arsonage"), 0);
  assert.equal(hit("(((zzz"), 0);
});

test("the switch hides only cases with no tie to the house of worship", () => {
  const tied = e.withoutIncidental();
  const has = (id) => !!tied.caseById(id);
  assert.equal(tied.cases.length + e.cases.filter((c) => c.incidental).length, e.cases.length);
  // Dumping ground; off-hours meetup; killed elsewhere; nobody identified
  for (const id of [391, 385, 222, 287]) assert.ok(!has(id), `case ${id} should be hidden`);
  // Coded with no known link, but the write-up shows one: volunteering, unloading for band practice, during Mass
  for (const id of [333, 56, 27]) assert.ok(has(id), `case ${id} should stay`);
  for (const c of e.cases.filter((x) => x.situation === "Ideological")) assert.ok(has(c.id), `case ${c.id} should stay`);
});

test("the congregation rate divides cases by the census count", () => {
  const r = Engine.congregationRate(399, 26);
  assert.equal(r.per100k.toFixed(1), "111.8");
  assert.equal(r.perYear.toFixed(1), "4.3");
  assert.equal(r.oneIn, 895);
});

test("no two cases share an address, so a case can stand for a congregation", () => {
  const seen = e.cases.filter((c) => c.address).map((c) => `${c.address}|${c.city}|${c.state}`.toLowerCase());
  assert.equal(new Set(seen).size, seen.length);
});

test("a person's risk divides people by adherents, then by years", () => {
  const r = Engine.personRisk(1612, 10);
  assert.equal(r.period.perMillion.toFixed(6), "10.000000");
  assert.equal(r.period.percent.toFixed(6), "0.001000");
  assert.equal(r.period.oneIn, 100000);
  assert.equal(r.year.oneIn, 1000000);
  assert.equal(Engine.personRisk(0, 10).year.oneIn, null);
});

test("the traffic death rate matches the one FHWA published", () => {
  const { deaths, drivers } = Engine.TRAFFIC;
  assert.equal(((deaths / drivers) * 1e5).toFixed(2), "16.37");
});
