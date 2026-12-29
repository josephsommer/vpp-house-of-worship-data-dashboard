// Bars, columns and pies from plain DOM and SVG. Every mark is a button: hover or
// focus shows the numbers, a click opens the cases behind it.
(function () {
  const { fmt, pct } = Wording;
  const SLOTS = 6; // colours checked for colour-blind separation, including last-to-first

  function h(tag, props = {}, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else if (k === "class") el.className = v;
      else if (k in el && typeof v !== "string") el[k] = v;
      else el.setAttribute(k, v === true ? "" : v);
    }
    el.append(...kids.flat(Infinity).filter((x) => x != null && x !== false));
    return el;
  }
  const svg = (tag, attrs = {}) => {
    const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    return el;
  };

  const tip = () => document.getElementById("tip");
  function placeTip(x, y) {
    const t = tip(),
      r = t.getBoundingClientRect();
    t.style.left =
      Math.max(8, Math.min(innerWidth - r.width - 8, x - r.width / 2)) + "px";
    t.style.top = (y - r.height - 12 < 8 ? y + 18 : y - r.height - 12) + "px";
  }
  function hideTip() {
    tip().hidden = true;
  }
  function withTip(el, lines) {
    const fill = () => {
      tip().replaceChildren(
        h("strong", {}, lines[0]),
        ...lines
          .slice(1)
          .filter(Boolean)
          .map((l) => h("span", {}, l))
      );
      tip().hidden = false;
    };
    el.addEventListener("pointermove", (e) => {
      fill();
      placeTip(e.clientX, e.clientY);
    });
    el.addEventListener("pointerleave", hideTip);
    el.addEventListener("focus", () => {
      if (!el.matches(":focus-visible")) return;
      fill();
      const r = el.getBoundingClientRect();
      placeTip(r.left + r.width / 2, r.top);
    });
    el.addEventListener("blur", hideTip);
    el.addEventListener("click", hideTip);
  }

  // m: { groups, label(key), amount(n), share(n)|null, pick(key)|null, limit }
  const lines = (m, g) => [
    m.amount(g.value),
    m.label(g.key),
    m.share && m.share(g.value) + " of total",
    g.n != null && `from ${fmt(g.n)} records`,
  ];
  function mark(m, g, cls, ...kids) {
    const live = m.pick && g.cases > 0;
    const el = h(
      live ? "button" : "div",
      {
        class: cls + (g.unknown ? " unknown" : ""),
        type: live ? "button" : null,
        "aria-label": live
          ? lines(m, g).filter(Boolean).join(", ") + ". Show cases"
          : null,
        onclick: live ? () => m.pick(g.key) : null,
      },
      ...kids
    );
    withTip(el, lines(m, g));
    return el;
  }

  function bars(m) {
    const max = Math.max(...m.groups.map((g) => g.value || 0), 0) || 1;
    const box = h("div", { class: "bars" });
    const draw = (n) => {
      box.replaceChildren(
        ...m.groups.slice(0, n).map((g) => {
          const bar = h("span", { class: "bar" });
          bar.style.width = `calc((100% - 3.5rem) * ${(g.value || 0) / max})`;
          return mark(
            m,
            g,
            "bar-row",
            h("span", { class: "bar-label" }, m.label(g.key)),
            h(
              "span",
              { class: "bar-track" },
              bar,
              h("span", { class: "bar-value" }, fmt(g.value))
            )
          );
        })
      );
      if (n < m.groups.length)
        box.append(
          m.expandable === false
            ? h(
                "p",
                { class: "muted small" },
                `${m.groups.length - n} more not shown`
              )
            : h(
                "button",
                {
                  type: "button",
                  class: "btn quiet",
                  onclick: () => draw(m.groups.length),
                },
                `Show all ${m.groups.length}`
              )
        );
    };
    draw(
      m.groups.length > (m.limit || 15) + 2 ? m.limit || 15 : m.groups.length
    );
    return box;
  }

  function niceStep(max) {
    const raw = max / 3,
      p = 10 ** Math.floor(Math.log10(raw || 1));
    return Math.max(
      [1, 2, 5, 10].map((x) => x * p).find((x) => x >= raw),
      1
    );
  }
  function columns(m) {
    const max = Math.max(...m.groups.map((g) => g.value || 0), 0) || 1;
    const many = m.groups.length > 12;
    const step = niceStep(max),
      top = many ? Math.ceil(max / step) * step : max;
    const plot = h("div", { class: "cols" + (many ? " many" : "") });
    if (many)
      for (let y = step; y <= top; y += step) {
        const line = h("span", { class: "grid" }, h("i", {}, fmt(y)));
        line.style.bottom = (100 * y) / top + "%";
        plot.append(line);
      }
    const peak = m.groups.find((g) => g.value === max);
    for (const g of m.groups) {
      const bar = h(
        "span",
        { class: "col-bar" },
        !many || g === peak
          ? h("span", { class: "col-value" }, fmt(g.value))
          : null
      );
      bar.style.height = (100 * (g.value || 0)) / top + "%";
      plot.append(mark(m, g, "col", bar));
    }
    const every = many ? 5 : 1;
    const axis = h(
      "div",
      { class: "cols-axis" + (many ? " many" : ""), "aria-hidden": "true" },
      m.groups.map((g) =>
        h(
          "span",
          {},
          !many || (typeof g.key === "number" && g.key % every === 0)
            ? m.short(g.key)
            : ""
        )
      )
    );
    return h("div", { class: "cols-wrap" }, plot, axis);
  }

  function pie(m) {
    // Biggest six keep a colour, the rest fold into Other; unknown is always grey.
    const known = m.groups.filter((g) => !g.unknown && g.value > 0);
    const fixed =
      m.fixedOrder && m.fixedOrder.length <= SLOTS ? m.fixedOrder : null;
    const ranked = [...known].sort((a, b) =>
      fixed ? fixed.indexOf(a.key) - fixed.indexOf(b.key) : b.value - a.value
    );
    const room = ranked.length > SLOTS ? SLOTS : ranked.length;
    const slices = ranked
      .slice(0, room)
      .map((g) => ({
        ...g,
        cls: "s" + ((fixed ? fixed.indexOf(g.key) : ranked.indexOf(g)) + 1),
      }));
    const rest = ranked.slice(room);
    if (rest.length)
      slices.push({
        key:
          rest.length === 1
            ? m.label(rest[0].key)
            : `${rest.length} smaller groups`,
        value: rest.reduce((s, g) => s + g.value, 0),
        cases: 0,
        cls: "other",
        keys: rest.map((g) => g.key),
      });
    m.groups
      .filter((g) => g.unknown && g.value > 0)
      .forEach((g) => slices.push({ ...g, cls: "unknown" }));
    const total = slices.reduce((s, g) => s + g.value, 0);
    const label = (g) => (g.keys ? g.key : m.label(g.key));
    const pickOf = (g) => m.pick && (() => m.pick(g.keys || g.key));

    const el = svg("svg", {
      viewBox: "-102 -102 204 204",
      class: "pie",
      "aria-hidden": "true",
    });
    let at = 0;
    const pt = (f) => {
      const a = 2 * Math.PI * f - Math.PI / 2;
      return `${(100 * Math.cos(a)).toFixed(3)} ${(100 * Math.sin(a)).toFixed(
        3
      )}`;
    };
    for (const g of slices) {
      const f = g.value / total;
      const p =
        f > 0.9999
          ? svg("circle", { r: 100 })
          : svg("path", {
              d: `M0 0L${pt(at)}A100 100 0 ${f > 0.5 ? 1 : 0} 1 ${pt(at + f)}Z`,
            });
      p.setAttribute("class", "slice " + g.cls);
      withTip(p, [
        m.amount(g.value),
        label(g),
        pct(g.value, total) + " of total",
      ]);
      if (m.pick) p.addEventListener("click", pickOf(g));
      el.append(p);
      at += f;
    }
    const legend = h(
      "ul",
      { class: "legend" },
      slices.map((g) =>
        h(
          "li",
          {},
          h(
            m.pick ? "button" : "span",
            {
              class: "legend-row",
              type: m.pick ? "button" : null,
              onclick: pickOf(g) || null,
            },
            h("i", { class: "swatch " + g.cls }),
            h("span", { class: "legend-name" }, label(g)),
            h("span", { class: "num" }, fmt(g.value)),
            h("span", { class: "num muted" }, pct(g.value, total))
          )
        )
      )
    );
    return h("div", { class: "pie-wrap" }, el, legend);
  }

  function table(m, heading, measure) {
    return h(
      "details",
      { class: "table-view" },
      h("summary", {}, "Show as table"),
      h(
        "table",
        {},
        h(
          "thead",
          {},
          h(
            "tr",
            {},
            h("th", { scope: "col" }, heading),
            h("th", { scope: "col", class: "num" }, measure),
            m.share && h("th", { scope: "col", class: "num" }, "Share")
          )
        ),
        h(
          "tbody",
          {},
          m.groups.map((g) =>
            h(
              "tr",
              {},
              h("th", { scope: "row" }, m.label(g.key)),
              h("td", { class: "num" }, fmt(g.value)),
              m.share && h("td", { class: "num" }, m.share(g.value))
            )
          )
        )
      )
    );
  }

  globalThis.Charts = { h, bars, columns, pie, table, hideTip };
})();
