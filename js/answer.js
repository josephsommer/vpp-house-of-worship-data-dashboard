// Wording: turns filters, measures and results into English. No DOM.
(function () {
  const GUNS = "Assault Weapon,Firearm (Unknown),Handgun,Rifle,Shotgun";
  const nf = new Intl.NumberFormat("en-US");
  const fmt = (n) =>
    n == null ? "–" : Number.isInteger(n) ? nf.format(n) : n.toFixed(1);
  const pct = (a, b) =>
    b
      ? ((100 * a) / b).toFixed(a / b < 0.1 ? 1 : 0).replace(/\.0$/, "") + "%"
      : "–";
  const plural = (n, one, many) =>
    `${fmt(n)} ${n === 1 ? one : many || one + "s"}`;
  const joinOr = (xs) =>
    xs.length < 2
      ? xs.join("")
      : xs.slice(0, -1).join(", ") + " or " + xs.at(-1);

  function createWording(engine) {
    const field = (k) => engine.byKey[k];
    const valueLabel = (key, v) =>
      key === "state"
        ? NLQ.STATES[v] || v
        : v === "Firearm (Unknown)"
        ? "Firearm (type unknown)"
        : String(v);

    function rangeLabel(f, [lo, hi]) {
      const year = f === "year",
        age = /Age$/.test(f);
      if (lo != null && hi != null)
        return lo === hi ? String(lo) : `${lo} to ${hi}`;
      if (lo != null)
        return year
          ? `${lo} or later`
          : age
          ? `${lo} or older`
          : `${lo} or more`;
      if (hi != null)
        return year
          ? `${hi} or earlier`
          : age
          ? `${hi} or younger`
          : `${hi} or fewer`;
      return "any";
    }
    function filterLabel(flt) {
      if (flt.op === "text")
        return flt.f === "*"
          ? `Mentions “${flt.v}”`
          : `${field(flt.f).label} has “${flt.v}”`;
      const f = field(flt.f);
      if (flt.op === "range") return `${f.label}: ${rangeLabel(flt.f, flt.v)}`;
      const not = flt.op === "notin";
      if (f.type === "flag" && flt.v.length === 1) {
        if (flt.v[0] === "Yes")
          return not ? `${f.label}: not found` : `${f.label}: yes`;
      }
      const guns = GUNS.split(",");
      const anyGun = flt.f === "weapon" && guns.every((g) => flt.v.includes(g));
      const vals = (
        anyGun ? flt.v.filter((v) => !guns.includes(v)) : flt.v
      ).map((v) => valueLabel(flt.f, v));
      if (anyGun) vals.push("any firearm");
      const shown =
        vals.length > 4
          ? vals.slice(0, 3).join(", ") + ` + ${vals.length - 3} more`
          : joinOr(vals);
      return `${f.label}: ${not ? "not " : ""}${shown}`;
    }
    function measureLabel(m) {
      const af = engine.avgField(m);
      if (af === "killed") return "Average killed per case";
      if (af === "injured") return "Average injured per case";
      if (af) return "Average " + field(af).label.toLowerCase();
      return {
        cases: "Cases",
        victims: "People killed",
        injured: "People injured",
      }[m];
    }
    function amount(n, m) {
      const af = engine.avgField(m);
      if (af) return /Age$/.test(af) ? `${fmt(n)} years` : fmt(n);
      return m === "victims"
        ? `${plural(n, "person", "people")} killed`
        : m === "injured"
        ? `${plural(n, "person", "people")} injured`
        : plural(n, "case");
    }

    const placeOf = (c) => `${c.city}, ${c.state}`;
    const titleOf = (c) => c.name || "Unnamed house of worship";
    function dateOf(c, short) {
      const [y, m, d] = c.date.split("-").map(Number);
      const month = new Date(2000, m - 1, 1).toLocaleString("en-US", {
        month: short ? "short" : "long",
      });
      return d ? `${month} ${d}, ${y}` : `${month} ${y}`;
    }

    // Sort matched rows for a list question. Returns [{ c, note }].
    function sortRows(rows, by, limit) {
      const desc = by[0] === "-",
        key = by.replace(/^-/, "");
      const val = ({ c, victims }) => {
        if (key === "date") return c.date;
        if (key === "vicAge") {
          const ages = victims.map((v) => v.vicAge).filter((x) => x != null);
          return ages.length
            ? desc
              ? Math.max(...ages)
              : Math.min(...ages)
            : null;
        }
        return c[key] ?? null;
      };
      const all = rows
        .map((r) => ({ c: r.c, val: val(r) }))
        .filter((x) => x.val !== null);
      all.sort(
        (a, b) =>
          (a.val < b.val ? -1 : a.val > b.val ? 1 : 0) * (desc ? -1 : 1) ||
          a.c.id - b.c.id
      );
      if (!limit) return all;
      let end = Math.min(limit, all.length);
      if (limit === 1)
        while (end < all.length && end < 20 && all[end].val === all[0].val)
          end++; // keep ties
      return all.slice(0, end);
    }

    // spec -> { headline, detail, notes, result, list }
    function answer(spec) {
      const limitGroups = spec.group && spec.limit;
      const res = engine.aggregate({
        ...spec,
        sort: limitGroups || spec.dir === "asc" ? "value" : undefined,
      });
      const m = spec.measure;
      const out = { result: res, notes: [], list: null };
      if (!res.cases) {
        out.headline = "No matching cases";
        out.detail =
          spec.filters.length > 1
            ? "Nothing meets all of these conditions at once. Remove one to widen the search."
            : "";
        out.list = [];
        return out;
      }
      const totals = () => {
        const killed = engine.valueOf(res.rows, "victims").value;
        const hasVic = spec.filters.some(
          (f) => engine.levelOf(f.f) === "victim"
        );
        const hurt = engine.valueOf(res.rows, "injured").value;
        if (hasVic)
          return `${plural(killed, "victim")} ${
            killed === 1 ? "matches" : "match"
          } this description.`;
        return `${plural(killed, "person", "people")} killed and ${fmt(
          hurt
        )} injured.`;
      };

      if (spec.intent === "percent") {
        const base = engine.aggregate({ filters: spec.base || [], measure: m });
        const noun = m === "victims" ? "victims" : "cases";
        const of =
          spec.base && spec.base.length
            ? `${noun} with ${spec.base.map(filterLabel).join("; ")}`
            : noun;
        out.headline = pct(res.total, base.total);
        out.detail = `${fmt(res.total)} of ${fmt(base.total)} ${of}.`;
        // Say how much of the base has no answer either way.
        for (const f of spec.filters
          .filter((x) => !(spec.base || []).some((b) => b.f === x.f))
          .slice(0, 2)) {
          if (f.op === "text") continue;
          let unknown;
          if (f.op === "range") {
            const have = engine.aggregate({
              filters: [
                ...(spec.base || []),
                { f: f.f, op: "range", v: [null, null] },
              ],
              measure: m,
            });
            unknown = base.total - have.total;
          } else {
            unknown = engine.aggregate({
              filters: [
                ...(spec.base || []),
                { f: f.f, op: "in", v: [...Engine.UNKNOWN] },
              ],
              measure: m,
            }).total;
          }
          if (unknown > 0 && !(f.op === "in" && f.v.includes("Unknown"))) {
            out.notes.push(
              `${field(f.f).label} is unknown for ${fmt(
                unknown
              )} of those ${fmt(
                base.total
              )}. Leaving them out, the share is ${pct(
                res.total,
                base.total - unknown
              )}.`
            );
          }
        }
      } else if (spec.group) {
        let known = res.groups.filter(
          (g) => !g.unknown && g.key !== "N/A" && g.value != null
        );
        // An average of one or two cases should not be the answer if there are better ones.
        const thin = known.filter((g) => g.n != null && g.n < 5);
        const skipThin = thin.length > 0 && thin.length < known.length;
        if (skipThin) known = known.filter((g) => !thin.includes(g));
        if (limitGroups) res.groups = known.slice(0, spec.limit);
        if (known.length) {
          const best = known.reduce((a, b) =>
            (spec.dir === "asc" ? b.value < a.value : b.value > a.value) ? b : a
          );
          const ties = known.filter((g) => g.value === best.value);
          const names = ties.map((g) => valueLabel(spec.group, g.key));
          out.headline =
            ties.length > 3
              ? `${ties.length}-way tie`
              : ties.length > 1
              ? names.slice(0, -1).join(", ") + " and " + names.at(-1)
              : names[0];
          const share =
            res.additive && res.total
              ? `, ${pct(best.value, res.total)} of ${fmt(res.total)}`
              : "";
          const by = field(spec.group).label.toLowerCase();
          const n = best.n != null ? ` (from ${fmt(best.n)})` : "";
          out.detail = `${
            spec.dir === "asc" ? "Lowest" : "Highest"
          } by ${by}: ${amount(best.value, m)}${
            ties.length > 1 ? " each" : ""
          }${ties.length > 1 ? "" : share}${n}.`;
          if (thin.length)
            out.notes.push(
              skipThin
                ? `Not ranked, because fewer than 5 records: ${thin
                    .map((g) => valueLabel(spec.group, g.key))
                    .join(", ")}.`
                : "These averages rest on fewer than 5 records each."
            );
        } else out.headline = "Unknown for every matching case";
        if (res.unknown && !engine.avgField(m))
          out.notes.push(
            `${field(spec.group).label} is unknown for ${amount(
              res.unknown,
              m
            )}.`
          );
      } else if (spec.listSort) {
        out.list = sortRows(res.rows, spec.listSort, spec.limit);
        const first = out.list[0],
          key = spec.listSort.replace("-", "");
        const stat = !first
          ? ""
          : key === "date"
          ? dateOf(first.c)
          : /Age$/.test(key)
          ? `age ${first.val}`
          : key === "injured"
          ? `${first.val} injured`
          : `${first.val} killed`;
        if (!first) out.headline = "No matching cases";
        else if (spec.limit === 1 && out.list.length === 1) {
          out.headline = titleOf(first.c);
          out.detail = [
            placeOf(first.c),
            dateOf(first.c),
            key === "date" ? `${first.val && first.c.killed} killed` : stat,
          ].join(" · ");
        } else if (spec.limit === 1) {
          out.headline = `${out.list.length} cases tie`;
          out.detail = `Each: ${stat}.`;
        } else {
          out.headline = `${out.list.length} cases`;
          out.detail = `Starting with ${titleOf(first.c)} in ${placeOf(
            first.c
          )}: ${stat}.`;
        }
      } else if (engine.avgField(m)) {
        out.headline = amount(res.total, m);
        out.detail = `${measureLabel(m)}, from ${fmt(
          res.n
        )} with a recorded number.`;
      } else {
        out.headline = amount(res.total, m);
        out.detail =
          m === "cases" ? totals() : `Across ${plural(res.cases, "case")}.`;
        if (m === "cases" && res.cases < engine.cases.length)
          out.detail =
            `${pct(res.cases, engine.cases.length)} of all ${
              engine.cases.length
            } cases. ` + out.detail;
      }
      if (!out.list)
        out.list = sortRows(res.rows, "-date").map((x) => ({ c: x.c }));
      return out;
    }

    return {
      filterLabel,
      valueLabel,
      measureLabel,
      amount,
      answer,
      sortRows,
      titleOf,
      placeOf,
      dateOf,
    };
  }
  globalThis.Wording = { createWording, fmt, pct, plural };
})();
