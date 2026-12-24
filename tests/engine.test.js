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
