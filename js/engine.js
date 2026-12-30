// Filtering and aggregation. Pure functions over CASE_DATA: no DOM, so Node can test it.
//
// Filter: { f: fieldKey, op: "in" | "notin" | "range" | "text", v }
//   in / notin  v = [value, ...]
//   range       v = [min | null, max | null], inclusive; cases with no number never match
//   text        v = "phrase"; f may be "*" to search every prose field
// Measure: "cases" | "victims" | "injured" | "avg:<numeric field>"
(function () {
  const NONE = "No evidence";
  const BLANK = "Not recorded";
  const UNKNOWN = new Set(["Unknown", BLANK]);

  function createEngine(data) {
    const fields = data.fields;
    const byKey = Object.fromEntries(fields.map((f) => [f.key, f]));
    const flags = (level) =>
      fields
        .filter((f) => f.type === "flag" && f.level === level)
        .map((f) => f.key);
    const caseFlags = flags("case");

    // The payload leaves out "No evidence" flags; put them back.
    const cases = data.cases.map((c) => {
      const full = { ...c };
      for (const k of caseFlags) if (full[k] === undefined) full[k] = NONE;
      return full;
    });

    const proseKeys = fields
      .filter((f) => f.type === "text" || f.key === "city")
      .map((f) => f.key);
    const haystacks = new Map();
    function haystack(c) {
      if (!haystacks.has(c)) {
        const parts = [];
        for (const k of proseKeys) {
          if (byKey[k].level === "victim")
            c.victims.forEach((v) => parts.push(v[k]));
          else parts.push(c[k]);
        }
        haystacks.set(
          c,
          parts.filter(Boolean).join("\n").toLowerCase().replace(/[’‘]/g, "'")
        );
      }
      return haystacks.get(c);
    }
    // Match at the start of a word, so "arson" does not find "parson".
    const textCache = new Map();
    function textRe(q) {
      if (!textCache.has(q)) {
        const esc = q
          .toLowerCase()
          .replace(/[’‘]/g, "'")
          .trim()
          .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
          .replace(/\s+/g, "\\s+");
        textCache.set(q, new RegExp("(^|[^a-z0-9])" + esc, "i"));
      }
      return textCache.get(q);
    }

    const levelOf = (key) => (byKey[key] ? byKey[key].level : "case");

    function test(rec, flt) {
      if (flt.op === "text") {
        const hay = flt.f === "*" ? haystack(rec) : String(rec[flt.f] ?? "");
        return textRe(flt.v).test(hay);
      }
      const val = rec[flt.f];
      if (flt.op === "range") {
        const [lo, hi] = flt.v;
        return (
          typeof val === "number" &&
          (lo == null || val >= lo) &&
          (hi == null || val <= hi)
        );
      }
      const hit = flt.v.some((x) => String(x) === String(val));
      return flt.op === "notin" ? !hit : hit;
    }

    // Rows are { c, victims } where victims are those that satisfy every victim-level
    // filter at once ("women under 18" must be one person, not two).
    function match(filters = []) {
      const cf = filters.filter((f) => levelOf(f.f) === "case");
      const vf = filters.filter((f) => levelOf(f.f) === "victim");
      const rows = [];
      for (const c of cases) {
        if (!cf.every((f) => test(c, f))) continue;
        const victims = vf.length
          ? c.victims.filter((v) => vf.every((f) => test(v, f)))
          : c.victims;
        if (vf.length && !victims.length) continue;
        rows.push({ c, victims });
      }
      return rows;
    }

    const avgField = (measure) =>
      measure.startsWith("avg:") ? measure.slice(4) : null;

    function valueOf(rows, measure) {
      const af = avgField(measure);
      if (af) {
        const nums = (
          levelOf(af) === "victim"
            ? rows.flatMap((r) => r.victims)
            : rows.map((r) => r.c)
        )
          .map((x) => x[af])
          .filter((n) => typeof n === "number");
        return {
          value: nums.length
            ? nums.reduce((a, b) => a + b, 0) / nums.length
            : null,
          n: nums.length,
        };
      }
      if (measure === "victims")
        return { value: rows.reduce((s, r) => s + r.victims.length, 0) };
      if (measure === "injured")
        return { value: rows.reduce((s, r) => s + r.c.injured, 0) };
      return { value: rows.length };
    }

    const label = (v) =>
      v === undefined || v === null || v === "" ? BLANK : v;

    function group(rows, key) {
      const map = new Map();
      const put = (k, c, victims) => {
        if (!map.has(k)) map.set(k, new Map());
        const g = map.get(k);
        if (g.has(c)) g.get(c).victims.push(...victims);
        else g.set(c, { c, victims: [...victims] });
      };
      for (const { c, victims } of rows) {
        if (levelOf(key) === "victim")
          victims.forEach((v) => put(label(v[key]), c, [v]));
        else put(label(c[key]), c, victims);
      }
      return map;
    }

    // Fields whose values have their own order keep it; the rest sort by size.
    const isOrdered = (key) =>
      !!(byKey[key] && (byKey[key].order || byKey[key].type === "num"));

    function aggregate({
      filters = [],
      measure = "cases",
      group: key,
      dir = "desc",
      sort,
      hideUnknown = false,
    }) {
      const rows = match(filters);
      const total = valueOf(rows, measure);
      const out = {
        rows,
        total: total.value,
        n: total.n,
        cases: rows.length,
        unknown: 0,
        groups: null,
      };
      if (!key) return out;
      const groups = [];
      for (const [k, m] of group(rows, key)) {
        const gr = [...m.values()];
        const v = valueOf(gr, measure);
        groups.push({
          key: k,
          value: v.value,
          n: v.n,
          cases: gr.length,
          unknown: UNKNOWN.has(k),
        });
      }
      if (key === "year" && groups.length > 1) {
        // A year with no cases is a real zero and belongs on the axis.
        const ys = groups.map((g) => g.key);
        const have = new Set(ys);
        for (let y = Math.min(...ys); y <= Math.max(...ys); y++) {
          if (!have.has(y))
            groups.push({
              key: y,
              value: avgField(measure) ? null : 0,
              cases: 0,
              unknown: false,
            });
        }
      }
      out.unknown = groups
        .filter((g) => g.unknown)
        .reduce((s, g) => s + (g.value || 0), 0);
      const kept = hideUnknown ? groups.filter((g) => !g.unknown) : groups;
      const natural =
        (sort || (isOrdered(key) ? "natural" : "value")) === "natural";
      const order = byKey[key].order || [];
      const pos = (k) =>
        typeof k === "number"
          ? k
          : order.indexOf(k) < 0
          ? 1e6
          : order.indexOf(k);
      const sign = dir === "asc" ? 1 : -1;
      kept.sort(
        (a, b) =>
          a.unknown - b.unknown ||
          (natural
            ? pos(a.key) - pos(b.key)
            : sign * ((a.value ?? -1) - (b.value ?? -1)) ||
              String(a.key).localeCompare(String(b.key)))
      );
      out.groups = kept;
      // Shares only make sense where the parts add up to the whole.
      out.sum = kept.reduce((s, g) => s + (g.value || 0), 0);
      out.additive =
        !avgField(measure) &&
        !(levelOf(key) === "victim" && measure !== "victims");
      return out;
    }

    // Every value a coded field takes, with case counts, in display order.
    const valueCache = {};
    function values(key) {
      if (!valueCache[key]) {
        valueCache[key] = aggregate({
          group: key,
          measure: levelOf(key) === "victim" ? "victims" : "cases",
        })
          .groups.filter((g) => g.value > 0)
          .map((g) => ({ value: g.key, count: g.value }));
      }
      return valueCache[key];
    }

    return {
      data,
      fields,
      byKey,
      cases,
      match,
      aggregate,
      values,
      haystack,
      textRe,
      isOrdered,
      levelOf,
      avgField,
      valueOf,
      // The same engine without the cases that have no tie to the house of worship.
      withoutIncidental: () =>
        createEngine({
          ...data,
          cases: data.cases.filter((c) => !c.incidental),
        }),
      caseById: (id) => cases.find((c) => c.id === Number(id)),
    };
  }

  // Congregations and adherents in the 2020 U.S. Religion Census (cited on the Discussion tab).
  const CONGREGATIONS = 356910;
  const ADHERENTS = 161200000; // published as 161.2M
  // Each case is a different place, so cases stand in for congregations affected.
  function congregationRate(cases, years) {
    const per100k = (cases / CONGREGATIONS) * 100000;
    return {
      per100k,
      perYear: per100k / years,
      oneIn: Math.round(CONGREGATIONS / cases),
    };
  }

  // FHWA Highway Statistics 2024, Table FI-200 (cited on the Discussion tab).
  const TRAFFIC = { year: 2024, deaths: 39254, drivers: 239824944 };

  // Average risk to one adherent, over the whole period and in one year.
  function personRisk(people, years) {
    const chance = people / ADHERENTS;
    const both = (p) => ({
      perMillion: p * 1e6,
      percent: p * 100,
      oneIn: p ? Math.round(1 / p) : null,
    });
    return { period: both(chance), year: both(chance / years) };
  }

  globalThis.Engine = {
    createEngine,
    congregationRate,
    personRisk,
    CONGREGATIONS,
    ADHERENTS,
    TRAFFIC,
    NONE, BLANK, UNKNOWN };
})();
