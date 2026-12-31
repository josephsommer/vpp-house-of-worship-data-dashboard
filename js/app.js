// Views, routing and shared filter state. The URL hash holds everything, so any
// filtered list, chart, case or question can be bookmarked or sent to someone.
//   #/cases/234?f=state~in~TX&s=words&sort=-killed
//   #/charts?f=...&by=weapon&m=cases&c=pie&hide=1
//   #/ask?q=...
//   #/discussion
// Any of them can carry tied=1: leave out cases with no tie to the house of worship.
(function () {
  const everyCase = Engine.createEngine(CASE_DATA);
  const tiedCases = everyCase.withoutIncidental();
  const parser = NLQ.createParser(everyCase); // a question reads the same whichever cases are counted
  const wording = new Map(
    [everyCase, tiedCases].map((e) => [e, Wording.createWording(e)])
  );
  let engine = everyCase,
    words = wording.get(engine); // follow state.tied; set in render()
  const { fmt, pct, plural } = Wording;
  const { h } = Charts;
  const main = document.getElementById("main");
  const dialog = document.getElementById("filter-dialog");
  const field = (k) => engine.byKey[k];

  const SORTS = [
    ["-date", "Newest first"],
    ["date", "Oldest first"],
    ["-killed", "Most killed"],
    ["-injured", "Most injured"],
  ];
  const MEASURES = [
    "cases",
    "victims",
    "injured",
    "avg:killed",
    "avg:perpAge",
    "avg:vicAge",
  ];
  const COLUMN_FIELDS = new Set([
    "year",
    "month",
    "weekday",
    "timeOfDay",
    "perpAgeBand",
    "vicAgeBand",
  ]);
  const QUICK_FILTERS = [
    "year",
    "state",
    "situation",
    "weapon",
    "religion",
    "outcome",
    "killed",
    "vicAge",
    "perpAge",
  ];
  const SECTIONS = [
    ...new Set([
      "When",
      "Place",
      "Incident",
      "Weapon",
      "Circumstances",
      "Outcome",
      "Victims",
      ...engine.fields.map((f) => f.section),
    ]),
  ];
  const groupable = engine.fields.filter(
    (f) =>
      f.type === "cat" ||
      f.type === "flag" ||
      ["year", "killed", "injured"].includes(f.key)
  );
  const filterable = engine.fields.filter((f) => !/Band$/.test(f.key));

  const defaults = {
    view: "cases",
    id: null,
    filters: [],
    search: "",
    sort: "-date",
    by: "situation",
    m: "cases",
    c: "bar",
    hide: false,
    q: "",
    tied: false,
  };
  let state = { ...defaults };

  // --- URL ------------------------------------------------------------------------
  const clean = (s) => String(s).replace(/[|~]/g, " ");
  const encodeFilter = (x) =>
    [
      x.f,
      x.op,
      x.op === "text"
        ? clean(x.v)
        : x.v.map((v) => (v == null ? "" : clean(v))).join("|"),
    ].join("~");
  function decodeFilter(s) {
    const [f, op, raw = ""] = s.split("~");
    if (
      !(field(f) || (f === "*" && op === "text")) ||
      !["in", "notin", "range", "text"].includes(op) ||
      !raw
    )
      return null;
    if (op === "text") return { f, op, v: raw };
    if (op === "range") {
      const v = raw
        .split("|")
        .map((x) => (x === "" || isNaN(x) ? null : Number(x)));
      return { f, op, v: [v[0] ?? null, v[1] ?? null] };
    }
    return { f, op, v: raw.split("|") };
  }
  function toHash(s) {
    const p = new URLSearchParams();
    if (s.view === "ask") {
      if (s.q) p.set("q", s.q);
    } else if (s.view !== "discussion") {
      s.filters.forEach((x) => p.append("f", encodeFilter(x)));
      if (s.search) p.set("s", s.search);
      if (s.view === "cases" && s.sort !== defaults.sort) p.set("sort", s.sort);
      if (s.view === "charts") {
        if (s.by !== defaults.by) p.set("by", s.by);
        if (s.m !== defaults.m) p.set("m", s.m);
        if (s.c !== defaults.c) p.set("c", s.c);
        if (s.hide) p.set("hide", "1");
      }
    }
    if (s.tied) p.set("tied", "1");
    const qs = p.toString();
    return `#/${s.view}${s.view === "cases" && s.id ? "/" + s.id : ""}${
      qs ? "?" + qs : ""
    }`;
  }
  function fromHash() {
    const [path, qs = ""] = location.hash.replace(/^#\/?/, "").split("?");
    const [view, id] = path.split("/");
    const p = new URLSearchParams(qs);
    const pick = (k, ok, d) => (ok(p.get(k)) ? p.get(k) : d);
    const next = {
      ...state,
      view: ["cases", "charts", "ask" /*, "discussion" */].includes(view) ? view : "cases",
    };
    next.tied = p.get("tied") === "1";
    next.id =
      next.view === "cases" && everyCase.caseById(id) ? Number(id) : null;
    if (next.view === "ask") next.q = p.get("q") || "";
    else if (next.view !== "discussion") {
      next.filters = p.getAll("f").map(decodeFilter).filter(Boolean);
      next.search = p.get("s") || "";
      if (next.view === "cases")
        next.sort = pick(
          "sort",
          (v) => SORTS.some(([k]) => k === v),
          defaults.sort
        );
      else {
        next.by = pick(
          "by",
          (v) => groupable.some((f) => f.key === v),
          defaults.by
        );
        next.m = pick("m", (v) => MEASURES.includes(v), defaults.m);
        next.c = pick("c", (v) => v === "pie", defaults.c);
        next.hide = p.get("hide") === "1";
      }
    }
    return next;
  }
  // push: a step the Back button should undo. Typing and toggles replace instead.
  function go(change, push) {
    state = { ...state, ...change };
    history[push ? "pushState" : "replaceState"](null, "", toHash(state));
    render();
  }
  const allFilters = () =>
    state.search
      ? [...state.filters, { f: "*", op: "text", v: state.search }]
      : state.filters;

  // --- Shared pieces -----------------------------------------------------------------
  function options(list, current) {
    return list.map(([v, l]) =>
      h("option", { value: v, selected: v === current }, l)
    );
  }
  function fieldOptions(list, current) {
    return SECTIONS.map((s) => {
      const fs = list.filter((f) => f.section === s);
      return fs.length
        ? h(
            "optgroup",
            { label: s },
            options(
              fs.map((f) => [f.key, f.label]),
              current
            )
          )
        : null;
    });
  }
  function chip(label, onRemove, onEdit) {
    return h(
      "li",
      { class: "chip" },
      onEdit
        ? h(
            "button",
            {
              type: "button",
              class: "chip-label",
              title: "Edit filter",
              onclick: onEdit,
            },
            label
          )
        : h("span", { class: "chip-label" }, label),
      onRemove &&
        h(
          "button",
          {
            type: "button",
            class: "chip-x",
            "aria-label": `Remove ${label}`,
            onclick: onRemove,
          },
          "×"
        )
    );
  }
  function filterChips() {
    const chips = state.filters.map((x, i) =>
      chip(
        words.filterLabel(x),
        () => go({ filters: state.filters.filter((_, j) => j !== i) }),
        x.f === "*" ? null : () => openFilter(x.f)
      )
    );
    if (state.search && state.view !== "cases")
      chips.push(chip(`Mentions “${state.search}”`, () => go({ search: "" })));
    if (chips.length > 1)
      chips.push(
        h(
          "li",
          {},
          h(
            "button",
            {
              type: "button",
              class: "link",
              onclick: () => go({ filters: [], search: "" }),
            },
            "Clear all"
          )
        )
      );
    return h(
      "ul",
      { class: "chips", "aria-label": "Active filters", hidden: !chips.length },
      chips
    );
  }
  const filterButton = () =>
    h(
      "button",
      { type: "button", class: "btn", onclick: () => openFilter() },
      "Add filter"
    );

  function caseCard(c, extra) {
    const href = toHash({ ...state, view: "cases", id: c.id });
    return h(
      "a",
      {
        class: "card",
        href,
        "data-id": String(c.id),
        onclick: (e) => {
          if (state.view !== "cases" || e.metaKey || e.ctrlKey || e.shiftKey)
            return;
          e.preventDefault();
          openCase(c.id);
        },
      },
      h("span", { class: "card-title" }, words.titleOf(c)),
      h(
        "span",
        { class: "card-meta" },
        `${words.placeOf(c)} · ${words.dateOf(c, true)}`
      ),
      h("span", { class: "card-text" }, c.summary),
      h(
        "span",
        { class: "card-facts" },
        [
          extra,
          `${c.killed} killed`,
          c.injured ? `${c.injured} injured` : null,
          c.weapon === "Unknown" ? null : words.valueLabel("weapon", c.weapon),
          c.incidental ? "Unknown link" : null
        ]
          .filter(Boolean)
          .join(" · ")
      )
    );
  }
  function cardList(items, size = 30) {
    const box = h("div", { class: "card-list" });
    let shown = 0;
    const more = h("button", {
      type: "button",
      class: "btn wide",
      onclick: () => add(),
    });
    function add(until) {
      do {
        more.before(
          ...items.slice(shown, shown + size).map((x) => caseCard(x.c, x.extra))
        );
        shown += size;
      } while (
        until &&
        shown < items.length &&
        !items.slice(0, shown).some((x) => x.c.id === until)
      );
      more.hidden = shown >= items.length;
      more.textContent = `Show more (${fmt(
        Math.max(0, items.length - shown)
      )} left)`;
    }
    box.append(more);
    add(state.id);
    return box;
  }

  // --- Filter dialog --------------------------------------------------------------------
  function openFilter(key) {
    const body = h("div", { class: "filter-body" });
    const select = h(
      "select",
      { id: "filter-field", onchange: () => show(select.value) },
      h("option", { value: "" }, "Choose a field…"),
      fieldOptions(filterable, key)
    );
    const quick = h(
      "div",
      { class: "quick" },
      QUICK_FILTERS.map((k) =>
        h(
          "button",
          {
            type: "button",
            class: "btn small",
            onclick: () => {
              select.value = k;
              show(k);
            },
          },
          field(k).label
        )
      )
    );
    const apply = h(
      "button",
      { type: "submit", class: "btn primary", disabled: true },
      "Apply"
    );
    let read = null;

    function show(k) {
      quick.hidden = !!k;
      apply.disabled = !k;
      if (!k) {
        body.replaceChildren();
        return;
      }
      const f = field(k),
        now = state.filters.find((x) => x.f === k);
      const parts = [f.help && h("p", { class: "muted small help" }, f.help)];
      if (f.type === "num") {
        const input = (id, label, v) =>
          h(
            "label",
            {},
            label,
            h("input", {
              type: "number",
              id,
              inputmode: "numeric",
              min: "0",
              value: v == null ? "" : String(v),
            })
          );
        const single = now && now.op === "in" ? now.v.map(Number) : null;
        const [lo, hi] = single
          ? [Math.min(...single), Math.max(...single)]
          : now
          ? now.v
          : [null, null];
        parts.push(
          h(
            "div",
            { class: "range" },
            input("lo", "From", lo),
            input("hi", "To", hi)
          )
        );
        read = () => {
          const v = ["lo", "hi"].map((id) => {
            const x = dialog.querySelector("#" + id).value;
            return x === "" ? null : Number(x);
          });
          if (v[0] != null && v[1] != null && v[0] > v[1]) v.reverse();
          return v[0] == null && v[1] == null ? null : { f: k, op: "range", v };
        };
      } else if (f.type === "text") {
        parts.push(
          h(
            "label",
            {},
            "Contains",
            h("input", { type: "text", id: "txt", value: now ? now.v : "" })
          )
        );
        read = () => {
          const v = clean(dialog.querySelector("#txt").value).trim();
          return v ? { f: k, op: "text", v } : null;
        };
      } else {
        const counts = new Map(engine.values(k).map((x) => [x.value, x.count]));
        const vals = everyCase
          .values(k)
          .map(({ value }) => ({ value, count: counts.get(value) || 0 }));
        const on = (v) =>
          !!now && now.v.includes(String(v)) !== (now.op === "notin");
        const items = vals.map(({ value, count }) =>
          h(
            "label",
            { class: "check" },
            h("input", {
              type: "checkbox",
              value: String(value),
              checked: on(value),
            }),
            h("span", {}, words.valueLabel(k, value)),
            h("span", { class: "num muted" }, fmt(count))
          )
        );
        if (vals.length > 12)
          parts.push(
            h("input", {
              type: "search",
              placeholder: `Find a ${f.label.toLowerCase()}`,
              "aria-label": `Find a ${f.label.toLowerCase()}`,
              oninput: (e) => {
                const t = e.target.value.toLowerCase();
                items.forEach(
                  (el) =>
                    (el.hidden = !el.textContent.toLowerCase().includes(t))
                );
              },
            })
          );
        parts.push(h("div", { class: "checks" }, items));
        read = () => {
          const v = [...dialog.querySelectorAll(".checks input:checked")].map(
            (x) => x.value
          );
          return v.length && v.length < vals.length
            ? { f: k, op: "in", v }
            : null;
        };
      }
      body.replaceChildren(...parts.filter(Boolean));
    }

    dialog.replaceChildren(
      h(
        "form",
        {
          method: "dialog",
          onsubmit: () => {
            const k = select.value;
            if (!k) return;
            const next = read(),
              i = state.filters.findIndex((x) => x.f === k);
            const filters = state.filters.filter((x) => x.f !== k);
            if (next) filters.splice(i < 0 ? filters.length : i, 0, next);
            go({ filters });
          },
        },
        h("h2", { id: "filter-title" }, "Filter cases"),
        h("label", { class: "stack" }, "Field", select),
        quick,
        body,
        h(
          "div",
          { class: "dialog-actions" },
          h(
            "button",
            { type: "button", class: "btn", onclick: () => dialog.close() },
            "Cancel"
          ),
          apply
        )
      )
    );
    show(key || "");
    dialog.showModal();
  }
  dialog.addEventListener("click", (e) => {
    if (e.target === dialog) dialog.close();
  });

  // --- Cases --------------------------------------------------------------------------
  let casesUI = null,
    listScroll = 0;
  const wide = matchMedia("(min-width: 900px)");

  function openCase(id) {
    if (!state.id) listScroll = scrollY;
    go({ id }, true);
  }
  function renderCases() {
    if (!casesUI) {
      const search = h("input", {
        type: "search",
        placeholder: "Search names, places, details",
        "aria-label": "Search cases",
        oninput: () => {
          clearTimeout(casesUI.timer);
          casesUI.timer = setTimeout(() => {
            if (state.view === "cases")
              go({ search: clean(search.value).trim(), id: null });
          }, 150);
        },
      });
      const sort = h(
        "select",
        {
          "aria-label": "Sort cases",
          onchange: () => go({ sort: sort.value }),
        },
        options(SORTS, state.sort)
      );
      casesUI = {
        search,
        sort,
        chips: h("div"),
        count: h("p", { class: "muted small", role: "status" }),
        list: h("div"),
        detail: h("article", { class: "detail", tabindex: "-1" }),
        key: null,
        order: [],
      };
      casesUI.root = h(
        "div",
        { class: "cases" },
        h(
          "section",
          { class: "list-pane", "aria-label": "Case list" },
          h(
            "div",
            { class: "list-tools" },
            search,
            h("div", { class: "row" }, filterButton(), sort),
            casesUI.chips,
            casesUI.count
          ),
          casesUI.list
        ),
        casesUI.detail
      );
    }
    const ui = casesUI;
    if (main.firstChild !== ui.root) main.replaceChildren(ui.root);
    if (
      document.activeElement !== ui.search &&
      ui.search.value !== state.search
    )
      ui.search.value = state.search;
    ui.sort.value = state.sort;
    const key = JSON.stringify([
      state.filters,
      state.search,
      state.sort,
      state.tied,
    ]);
    if (ui.key !== key) {
      ui.key = key;
      const rows = engine.match(allFilters());
      ui.order = words.sortRows(rows, state.sort);
      ui.chips.replaceChildren(filterChips());
      ui.count.textContent =
        rows.length === engine.cases.length
          ? `${rows.length} cases`
          : `${rows.length} of ${engine.cases.length} cases`;
      ui.list.replaceChildren(
        rows.length
          ? cardList(ui.order)
          : h(
              "div",
              { class: "empty" },
              h("p", {}, "No cases match."),
              h(
                "button",
                {
                  type: "button",
                  class: "btn",
                  onclick: () => {
                    ui.search.value = "";
                    go({ filters: [], search: "" });
                  },
                },
                "Clear search and filters"
              )
            )
      );
      if (!state.id) ui.list.parentElement.scrollTop = 0;
    }
    const wasOpen = ui.root.classList.contains("open");
    ui.root.classList.toggle("open", !!state.id);
    const c = state.id
      ? everyCase.caseById(state.id)
      : wide.matches && ui.order[0] && ui.order[0].c;
    ui.list
      .querySelectorAll("[aria-current]")
      .forEach((el) => el.removeAttribute("aria-current"));
    if (c) {
      const card = ui.list.querySelector(`[data-id="${c.id}"]`);
      if (card) {
        card.setAttribute("aria-current", "true");
        if (state.id && wide.matches) card.scrollIntoView({ block: "nearest" });
      }
      if (ui.shown !== c.id || ui.shownKey !== key) {
        ui.detail.replaceChildren(...caseDetail(c));
        ui.detail.scrollTop = 0;
        ui.shown = c.id;
        ui.shownKey = key;
      }
    } else {
      ui.detail.replaceChildren();
      ui.shown = null;
    }
    if (!wide.matches) {
      if (state.id) scrollTo(0, 0);
      else if (wasOpen) scrollTo(0, listScroll);
    }
  }

  function fact(label, value) {
    return h("div", { class: "fact" }, h("dt", {}, label), h("dd", {}, value));
  }
  const isFinding = (v) =>
    v != null &&
    v !== "" &&
    v !== Engine.NONE &&
    !Engine.UNKNOWN.has(v) &&
    v !== "N/A";

  function caseDetail(c) {
    const order = casesUI.order.map((x) => x.c.id),
      i = order.indexOf(c.id);
    const step = (d, label) =>
      h(
        "button",
        {
          type: "button",
          class: "btn small",
          disabled: i < 0 || !order[i + d],
          onclick: () => go({ id: order[i + d] }),
        },
        label
      );
    const out = [
      h(
        "div",
        { class: "detail-nav" },
        h(
          "button",
          {
            type: "button",
            class: "btn small back",
            onclick: () => go({ id: null }),
          },
          "‹ All cases"
        ),
        h("span", { class: "spacer" }),
        i >= 0 &&
          h(
            "span",
            { class: "muted small" },
            `${fmt(i + 1)} of ${fmt(order.length)}`
          ),
        step(-1, "Previous"),
        step(1, "Next")
      ),
      h(
        "header",
        {},
        h("h2", {}, words.titleOf(c)),
        h(
          "p",
          { class: "muted" },
          [c.address, words.placeOf(c)].filter(Boolean).join(", "),
          ` · ${
            c.weekday === Engine.BLANK ? "" : c.weekday + ", "
          }${words.dateOf(c)}`
        )
      ),
      h(
        "dl",
        { class: "facts key" },
        fact("Killed", fmt(c.killed)),
        fact("Injured", fmt(c.injured)),
        fact("Weapon", words.valueLabel("weapon", c.weapon)),
        fact("Situation", c.situation),
        fact("Outcome", c.outcome)
      ),
      !c.description.includes(c.summary) &&
        h("p", { class: "lead" }, c.summary),
      h(
        "section",
        {},
        h("h3", {}, "What happened"),
        c.description.split(/\n+/).map((p) => h("p", {}, p))
      ),
      h(
        "section",
        {},
        h(
          "h3",
          {},
          c.victims.length === 1 ? "Victim" : `Victims (${c.victims.length})`
        ),
        h(
          "ul",
          { class: "people" },
          c.victims.map((v) => {
            const age =
              v.vicAgeText || (v.vicAge != null ? `age ${v.vicAge}` : null);
            const about = [age, v.vicGender, v.vicRace, v.vicAffiliation]
              .filter(isFinding)
              .join(" · ");
            const rel = isFinding(v.vicRelationship)
              ? `Relationship to perpetrator: ${v.vicRelationship.toLowerCase()}`
              : null;
            return h(
              "li",
              {},
              h("strong", {}, v.vicName),
              about && h("span", {}, about),
              rel && h("span", { class: "muted" }, rel)
            );
          })
        )
      ),
    ];
    // Remaining fields: findings first, everything empty folded away.
    const done = new Set([
      "name",
      "address",
      "city",
      "state",
      "killed",
      "injured",
      "weapon",
      "situation",
      "outcome",
      "summary",
      "description",
      "year",
      "month",
      "weekday",
      "perpAgeBand",
      "region",
    ]);
    const nothing = [];
    for (const s of SECTIONS) {
      const facts = [];
      for (const f of engine.fields.filter(
        (x) => x.section === s && x.level === "case" && !done.has(x.key)
      )) {
        if (/Detail$/.test(f.key) && field(f.key.slice(0, -6))) continue; // shown with its flag
        const v = c[f.key],
          detail = c[f.key + "Detail"];
        if (!isFinding(v) && !detail) {
          nothing.push([f.label, v == null ? Engine.BLANK : String(v)]);
          continue;
        }
        if (f.key === "conviction")
          facts.push(
            fact(
              f.label,
              h(
                "ul",
                { class: "plain" },
                v.split(/\n+/).map((x) => h("li", {}, x))
              )
            )
          );
        else
          facts.push(
            fact(
              f.label,
              detail ? (v === "Yes" ? detail : `${v}. ${detail}`) : String(v)
            )
          );
      }
      if (facts.length)
        out.push(
          h("section", {}, h("h3", {}, s), h("dl", { class: "facts" }, facts))
        );
    }
    if (c.sources.length || c.lat != null)
      out.push(
        h(
          "section",
          {},
          h("h3", {}, "Sources"),
          h(
            "ul",
            { class: "sources" },
            c.sources.map((s) =>
              h(
                "li",
                {},
                s.url
                  ? h(
                      "a",
                      {
                        href: s.url,
                        target: "_blank",
                        rel: "noopener noreferrer",
                      },
                      s.title ||
                        s.url
                          .replace(/^https?:\/\/(www\.)?/, "")
                          .split(/[/?]/)[0]
                    )
                  : s.title,
                s.title &&
                  s.url &&
                  h(
                    "span",
                    { class: "muted small" },
                    " " +
                      s.url.replace(/^https?:\/\/(www\.)?/, "").split("/")[0]
                  )
              )
            ),
            c.lat != null &&
              h(
                "li",
                {},
                h(
                  "a",
                  {
                    href: `https://www.openstreetmap.org/?mlat=${c.lat}&mlon=${c.lon}#map=16/${c.lat}/${c.lon}`,
                    target: "_blank",
                    rel: "noopener noreferrer",
                  },
                  "Location on OpenStreetMap"
                )
              )
          )
        )
      );
    out.push(
      h(
        "details",
        { class: "nothing" },
        h("summary", {}, `${nothing.length} fields with no finding`),
        h(
          "p",
          { class: "muted small" },
          "“No evidence” means researchers found nothing on the record. It does not rule something out."
        ),
        h(
          "dl",
          { class: "facts" },
          nothing.map(([l, v]) => fact(l, v))
        )
      )
    );
    out.push(
      h("p", { class: "muted small" }, `Case ${c.id} in the source database`)
    );
    return out.filter(Boolean);
  }

  // --- Charts ---------------------------------------------------------------------------
  function shortLabel(key) {
    return (v) =>
      key === "month" || key === "weekday"
        ? v === Engine.BLANK
          ? "n/a"
          : v.slice(0, 3)
        : String(v);
  }
  function chartFor({
    filters,
    by,
    measure,
    type,
    hide,
    result,
    limit,
    expandable,
    pick = true,
  }) {
    const res =
      result ||
      engine.aggregate({ filters, group: by, measure, hideUnknown: hide });
    const model = {
      groups: res.groups,
      limit,
      expandable,
      label: (k) => words.valueLabel(by, k),
      short: shortLabel(by),
      amount: (n) => words.amount(n, measure),
      share: res.additive ? (n) => pct(n, res.sum) : null,
      fixedOrder: everyCase
        .values(by)
        .map((x) => x.value)
        .filter((v) => !Engine.UNKNOWN.has(v)),
      pick:
        pick &&
        ((k) => {
          const keys = [].concat(k).map(String);
          const search = filters === allFiltersNow ? state.search : "";
          const base = (search ? state.filters : filters).filter(
            (x) => x.f !== by
          );
          go(
            {
              view: "cases",
              id: null,
              search,
              filters: [...base, { f: by, op: "in", v: keys }],
            },
            true
          );
          scrollTo(0, 0);
        }),
    };
    const canPie = res.additive && res.sum > 0;
    const el = !res.groups.some((g) => g.value)
      ? h("p", { class: "empty" }, "Nothing to chart for this selection.")
      : type === "pie" && canPie
      ? Charts.pie(model)
      : COLUMN_FIELDS.has(by) && type !== "rank"
      ? Charts.columns(model)
      : Charts.bars(model);
    return { el, model, res, canPie };
  }
  let allFiltersNow = null;

  const OVERVIEW = [
    ["year", "bar"],
    ["weekday", "bar"],
    ["weapon", "pie"],
    ["outcome", "pie"],
    ["state", "bar"],
    ["vicRelationship", "bar"],
    ["perpAgeBand", "bar"],
    ["timeOfDay", "bar"],
  ];

  function renderCharts() {
    const focus = document.activeElement && document.activeElement.id;
    const filters = (allFiltersNow = allFilters());
    const { by, m, c, hide } = state;
    const main_ = chartFor({ filters, by, measure: m, type: c, hide });
    const { res } = main_;
    const total = (x) => engine.valueOf(res.rows, x).value;
    const tile = (n, l) =>
      h(
        "div",
        { class: "tile" },
        h("span", { class: "tile-n" }, fmt(n)),
        h("span", { class: "muted" }, l)
      );
    const radio = (v, l) =>
      h(
        "button",
        {
          type: "button",
          id: "type-" + v,
          "aria-pressed": String(c === v),
          onclick: () => go({ c: v }),
        },
        l
      );
    const notes = [];
    if (c === "pie" && !main_.canPie && res.cases)
      notes.push(
        engine.avgField(m)
          ? "Averages do not add up to a whole, so this is shown as bars."
          : "One case can fall in several of these groups, so this is shown as bars."
      );
    else if (!res.additive && !engine.avgField(m))
      notes.push(
        "A case with several victims can count in more than one group."
      );
    if (m === "injured" && engine.levelOf(by) === "victim")
      notes.push(
        "The database describes only people who were killed; injuries here are totals for the whole case."
      );
    if (hide && res.unknown)
      notes.push(
        `${words.amount(res.unknown, m)} hidden as unknown or not recorded.`
      );

    main.replaceChildren(
      h(
        "div",
        { class: "page" },
        h("div", { class: "row filters" }, filterButton(), filterChips()),
        h(
          "div",
          { class: "tiles" },
          tile(res.cases, res.cases === 1 ? "case" : "cases"),
          tile(total("victims"), "people killed"),
          tile(total("injured"), "people injured")
        ),
        h(
          "section",
          { class: "panel" },
          h(
            "div",
            { class: "controls" },
            h(
              "label",
              {},
              "Show",
              h(
                "select",
                { id: "m", onchange: (e) => go({ m: e.target.value }) },
                options(
                  MEASURES.map((x) => [x, words.measureLabel(x)]),
                  m
                )
              )
            ),
            h(
              "label",
              {},
              "By",
              h(
                "select",
                {
                  id: "by",
                  onchange: (e) => {
                    const k = e.target.value;
                    go({
                      by: k,
                      m:
                        engine.levelOf(k) === "victim" && m === "cases"
                          ? "victims"
                          : m,
                    });
                  },
                },
                fieldOptions(groupable, by)
              )
            ),
            h(
              "div",
              { class: "seg", role: "group", "aria-label": "Chart type" },
              radio("bar", "Bar"),
              radio("pie", "Pie")
            ),
            h(
              "label",
              { class: "check inline" },
              h("input", {
                type: "checkbox",
                id: "hide",
                checked: hide,
                onchange: (e) => go({ hide: e.target.checked }),
              }),
              "Hide unknown"
            )
          ),
          h(
            "h2",
            {},
            `${words.measureLabel(m)} by ${field(by).label.toLowerCase()}`
          ),
          main_.el,
          notes.map((n) => h("p", { class: "muted small" }, n)),
          field(by).help &&
            h(
              "p",
              { class: "muted small help" },
              `How this is defined: ${field(by).help}`
            ),
          res.groups.length > 0 &&
            Charts.table(main_.model, field(by).label, words.measureLabel(m))
        ),
        h("h2", { class: "more-title" }, "At a glance"),
        h(
          "div",
          { class: "grid-cards" },
          OVERVIEW.map(([k, t]) => {
            const measure =
              engine.levelOf(k) === "victim" ? "victims" : "cases";
            return h(
              "section",
              { class: "panel mini" },
              h(
                "div",
                { class: "mini-head" },
                h(
                  "h3",
                  {},
                  `${words.measureLabel(measure)} by ${field(k)
                    .label.toLowerCase()
                    .replace("victim's ", "")}`
                ),
                h(
                  "button",
                  {
                    type: "button",
                    class: "link",
                    "aria-label": `Open ${field(k).label} above`,
                    onclick: () => {
                      go({ by: k, m: measure, c: t }, true);
                      scrollTo(0, 0);
                    },
                  },
                  "Open"
                )
              ),
              chartFor({
                filters,
                by: k,
                measure,
                type: t,
                limit: 8,
                expandable: false,
              }).el
            );
          })
        )
      )
    );
    if (focus) {
      const el = document.getElementById(focus);
      if (el) el.focus();
    }
  }

  // --- Ask -------------------------------------------------------------------------------
  const EXAMPLES = [
    "Which states had the most shootings since 2015?",
    "What percentage of cases were domestic?",
    "Pie chart of weapons used in robberies",
    "How many victims were under 18?",
    "Average age of perpetrators by situation",
    "Top 5 deadliest attacks",
    "Attacks on synagogues and mosques",
    "Stabbings on Sundays by year",
  ];
  let askEdit = null; // spec after the user removed a condition; not kept in the URL

  function renderAsk() {
    const input = h("input", {
      type: "search",
      id: "q",
      value: state.q,
      placeholder: "Ask about the cases",
      "aria-label": "Your question",
      autocomplete: "off",
      enterkeyhint: "search",
    });
    const ask = (q) => {
      askEdit = null;
      go({ q: q.trim() }, true);
    };
    const page = h(
      "div",
      { class: "page ask" },
      h(
        "form",
        {
          class: "ask-form",
          role: "search",
          onsubmit: (e) => {
            e.preventDefault();
            input.blur();
            ask(input.value);
          },
        },
        input,
        h("button", { type: "submit", class: "btn primary" }, "Ask")
      )
    );
    const examples = (title) =>
      h(
        "section",
        {},
        h("h2", { class: "small-title" }, title),
        h(
          "ul",
          { class: "examples" },
          EXAMPLES.map((x) =>
            h(
              "li",
              {},
              h(
                "button",
                { type: "button", class: "btn", onclick: () => ask(x) },
                x
              )
            )
          )
        )
      );
    if (!state.q) {
      page.append(
        examples("Try one of these"),
        h(
          "p",
          { class: "muted small" },
          "Questions are matched to the database’s own fields inside your browser. Nothing you type is sent anywhere."
        )
      );
    } else {
      const spec = askEdit || parser.parse(state.q);
      page.append(
        ...(spec.understood
          ? askResult(spec)
          : [
              h(
                "section",
                { class: "answer" },
                h(
                  "p",
                  { class: "headline" },
                  "That didn’t match anything in the data"
                ),
                h(
                  "p",
                  {},
                  "Ask about a place, date, weapon, motive, outcome, or the people involved. You can also type any word to search the case write-ups."
                )
              ),
              examples("Examples that work"),
            ])
      );
    }
    main.replaceChildren(page);
    if (!state.q && wide.matches) input.focus();
  }

  function askResult(spec) {
    const a = words.answer(spec);
    const edit = (change) => {
      askEdit = { ...spec, ...change };
      render();
    };
    const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
    const chips = spec.filters.map((x) =>
      chip(words.filterLabel(x), () => {
        const base = spec.base && spec.base.filter((b) => !same(b, x));
        const filters = spec.filters.filter((y) => y !== x);
        edit({
          filters,
          base,
          intent:
            spec.intent === "percent" && filters.length === (base || []).length
              ? "count"
              : spec.intent,
        });
      })
    );
    if (spec.group)
      chips.push(
        chip(`By ${field(spec.group).label.toLowerCase()}`, () =>
          edit({ group: null })
        )
      );
    if (!chips.length) chips.push(chip(`All ${engine.cases.length} cases`));
    const notes = [...a.notes];
    if (spec.corrected.length)
      notes.push(
        "Spelling: read " +
          spec.corrected.map(([x, y]) => `“${x}” as “${y}”`).join(", ") +
          "."
      );
    if (spec.ignored.length)
      notes.push(
        "Not used: " + spec.ignored.map((x) => `“${x}”`).join(", ") + "."
      );

    const out = [
      h(
        "section",
        { class: "answer", "aria-live": "polite" },
        h("p", { class: "headline" }, a.headline),
        a.detail && h("p", {}, a.detail),
        notes.map((n) => h("p", { class: "muted small" }, n)),
        h(
          "div",
          { class: "read-as" },
          h("span", { class: "muted small" }, "Read as"),
          h("ul", { class: "chips" }, chips)
        )
      ),
    ];

    if (spec.group && a.result.groups && a.result.groups.length) {
      const type =
        spec.chart === "pie"
          ? "pie"
          : spec.limit || spec.dir === "asc"
          ? "rank"
          : "bar";
      const ch = chartFor({
        filters: spec.filters,
        by: spec.group,
        measure: spec.measure,
        type,
        result: a.result,
      });
      out.push(
        h(
          "section",
          { class: "panel" },
          h(
            "h2",
            {},
            `${words.measureLabel(spec.measure)} by ${field(
              spec.group
            ).label.toLowerCase()}`
          ),
          ch.el,
          spec.chart === "pie" &&
            !ch.canPie &&
            h(
              "p",
              { class: "muted small" },
              "These groups do not add up to a whole, so this is shown as bars."
            ),
          Charts.table(
            ch.model,
            field(spec.group).label,
            words.measureLabel(spec.measure)
          )
        )
      );
    }
    if (a.list.length) {
      const go_ = { filters: spec.filters, search: "", id: null };
      const canChart =
        spec.group &&
        groupable.some((f) => f.key === spec.group) &&
        MEASURES.includes(spec.measure);
      const ranked = spec.listSort;
      out.push(
        h(
          "section",
          {},
          h(
            "div",
            { class: "row between" },
            h(
              "h2",
              { class: "small-title" },
              ranked ? "Cases" : `Matching cases (${fmt(a.list.length)})`
            ),
            h(
              "span",
              { class: "row" },
              canChart &&
                h(
                  "button",
                  {
                    type: "button",
                    class: "btn small",
                    onclick: () =>
                      go(
                        {
                          ...go_,
                          view: "charts",
                          by: spec.group,
                          m: spec.measure,
                          c: spec.chart === "pie" ? "pie" : "bar",
                        },
                        true
                      ),
                  },
                  "Open in Charts"
                ),
              !ranked &&
                h(
                  "button",
                  {
                    type: "button",
                    class: "btn small",
                    onclick: () => go({ ...go_, view: "cases" }, true),
                  },
                  "Open in Cases"
                )
            )
          ),
          cardList(
            a.list.map((x) => ({
              c: x.c,
              extra: /Age$/.test(ranked || "")
                ? `${/vic/.test(ranked) ? "Victim" : "Perpetrator"} age ${
                    x.val
                  }`
                : null,
            })),
            10
          )
        )
      );
    }
    return out;
  }

  // --- Which cases count ---------------------------------------------------------------
  const INCIDENTAL = {
    location: {
      one: "The record shows no tie between this case and the house of worship beyond where it happened.",
      many: "The location was incidental",
      eg: "A robbery or argument in the parking lot between people with no known link to the house of worship.",
    },
    elsewhere: {
      one: "In this case a body was left here, or the violence began or took place somewhere else. Nothing on record shows an attack on the house of worship itself.",
      many: "A body was left there, or the violence began elsewhere",
      eg: "with no record of an attack on the house of worship itself",
    },
    unsolved: {
      one: "No attacker has been identified in this case, no link between the victim and the house of worship is known.",
      many: "Not enough is known",
      eg: "no attacker identified, and the case records no known link between the victim and the house of worship",
    },
  };
  const scope = (() => {
    const n = (why) =>
      everyCase.cases.filter((c) => c.incidental === why).length;
    const box = h("input", {
      type: "checkbox",
      id: "tied",
      onchange: () => go({ tied: box.checked }),
    });
    const count = h("span", { class: "muted small", role: "status" });
    document.getElementById("scope").append(
      h(
        "label",
        { class: "check" },
        box,
        h("span", {}, "Hide cases not directly involving the house of worship")
      ),
      count,
      h(
        "details",
        {},
        h("summary", {}, "What does this hide?"),
        h(
          "div",
          { class: "scope-help" },
          h(
            "p",
            {},
            "The data lists every homicide discovered on or near the grounds of a house of worship. In many of these cases the location is incidental. This toggle filters out these cases to focus the data set on cases that targeted the building and its people."
          ),
          h(
            "ul",
            {},
            Object.entries(INCIDENTAL).map(([k, x]) =>
              h(
                "li",
                {},
                h("strong", {}, `${x.many} (${n(k)} cases)`),
                `: ${x.eg}.`
              )
            )
          ),
          h(
            "p",
            {},
            "This filter is made for this site and does not reflect any categorization in the original data set."
          )
        )
      )
    );
    return () => {
      box.checked = state.tied;
      const hidden = everyCase.cases.length - tiedCases.cases.length;
      count.textContent = state.tied
        ? `${hidden} of ${everyCase.cases.length} cases hidden`
        : "";
    };
  })();

  // --- Discussion ------------------------------------------------------------------------
  function renderDiscussion() {
    const years = everyCase.cases.map((c) => c.year);
    const from = Math.min(...years),
      to = Math.max(...years);
    const n = engine.cases.length;
    const span = to - from + 1;
    const r = Engine.congregationRate(n, span);
    const rows = engine.match();
    const killed = engine.valueOf(rows, "victims").value;
    const injured = engine.valueOf(rows, "injured").value;
    const people = [killed, injured, killed + injured];
    const risks = people.map((x) => Engine.personRisk(x, span));
    const either = risks[2];
    // Two significant digits, written out in full: 0.000012, not 1.2e-5
    const small = (x) =>
      x.toLocaleString("en-US", {
        maximumSignificantDigits: 2,
        minimumSignificantDigits: 2,
      });
    const rough = (x) => Number(x.toPrecision(3)).toLocaleString("en-US");
    const traffic = Engine.TRAFFIC;
    const trafficRisk = traffic.deaths / traffic.drivers;
    const riskRow = (label, cells) =>
      h(
        "tr",
        {},
        h("th", { scope: "row" }, label),
        cells.map((x) => h("td", { class: "num" }, x))
      );
    main.replaceChildren(
      h(
        "div",
        { class: "page discussion" },
        h(
          "section",
          { class: "panel" },
          h("h2", {}, "How many congregations are affected by homicide?"),
          h(
            "p",
            { class: "headline" },
            `${r.per100k.toFixed(1)} per 100,000 US congregations`
          ),
          h(
            "p",
            {},
            `were affected by homicide in ${from}–${to}: ${fmt(
              n
            )} cases, or about 1 in ${fmt(r.oneIn)} (${small(
              r.per100k / 1000
            )}%). That is ${r.perYear.toFixed(
              1
            )} per 100,000 a year.`
          ),
          h(
            "p",
            { class: "muted small" },
            `The rate divides cases in this database by the ${fmt(
              Engine.CONGREGATIONS
            )} congregations counted in 2020. Each case is counted as one congregation. The number follows the switch at the top of the page, but not search or filters.`
          )
        ),
        h(
          "section",
          { class: "panel" },
          h("h2", {}, "What is one person’s chance of being a victim?"),
          h(
            "p",
            { class: "headline" },
            `${small(either.year.percent)}% a year`
          ),
          h(
            "p",
            {},
            `or about 1 in ${rough(
              either.year.oneIn
            )}, of being killed or injured in one of these cases. Over all of ${from}–${to} it is ${small(
              either.period.percent
            )}%, or about 1 in ${rough(either.period.oneIn)}.`
          ),
          h(
            "div",
            { class: "table-view" },
            h(
              "table",
              {},
              h(
                "thead",
                {},
                h(
                  "tr",
                  {},
                  h("td", {}),
                  ["Killed", "Injured", "Either"].map((x) =>
                    h("th", { scope: "col", class: "num" }, x)
                  )
                )
              ),
              h(
                "tbody",
                {},
                riskRow(`People, ${from}–${to}`, people.map(fmt)),
                riskRow(
                  "Per million adherents",
                  risks.map((x) => small(x.period.perMillion))
                ),
                riskRow(
                  "Per million a year",
                  risks.map((x) => small(x.year.perMillion))
                ),
                riskRow(
                  `Chance, ${from}–${to}`,
                  risks.map((x) => small(x.period.percent) + "%")
                ),
                riskRow(
                  "Chance in a year",
                  risks.map((x) => small(x.year.percent) + "%")
                )
              )
            )
          ),
          h(
            "p",
            { class: "muted small" },
            "These are averages: people killed or injured, divided by the 161.2 million adherents counted in 2020. Not every victim was an adherent, and risk differs from person to person and place to place."
          ),
          h(
            "p",
            { class: "muted small" },
            "The database only includes cases where someone was killed. Assaults, shootings and other violence with no death are not counted, so the chance of being a victim of any violence is higher than this."
          )
        ),
        h(
          "section",
          { class: "panel" },
          h("h2", {}, "How many people die in motor vehicle traffic?"),
          h(
            "p",
            { class: "headline" },
            `${(trafficRisk * 1e5).toFixed(2)} deaths per 100,000 licensed drivers`
          ),
          h(
            "p",
            {},
            `in ${traffic.year}: ${fmt(traffic.deaths)} deaths and ${fmt(
              traffic.drivers
            )} licensed drivers in the US. That is ${small(
              trafficRisk * 100
            )}%, or about 1 in ${rough(1 / trafficRisk)}, in one year.`
          ),
          h(
            "p",
            { class: "muted small" },
            "Deaths include everyone killed in a highway vehicle crash who died within 30 days, not only drivers. This number does not change with the switch at the top of the page."
          ),
          h(
            "p",
            { class: "small" },
            "Source: Federal Highway Administration, U.S. Department of Transportation. April 2026. “",
            h(
              "a",
              {
                href: "https://www.fhwa.dot.gov/policyinformation/statistics/2024/fi200.cfm",
                target: "_blank",
                rel: "noopener noreferrer",
              },
              "Motor Vehicle Traffic Fatalities, 1900–2024"
            ),
            ",” Table FI-200. ",
            h("cite", {}, "Highway Statistics 2024"),
            "."
          )
        ),
        h(
          "section",
          { class: "panel" },
          h("h2", {}, "Source for congregations and adherents"),
          h(
            "p",
            {},
            `2020 U.S. Religion Census: 161.2M adherents in ${fmt(
              Engine.CONGREGATIONS
            )} congregations.`
          ),
          h(
            "p",
            { class: "small" },
            "Clifford A. Grammich, Erica Dollhopf, Mary Gautier, Richard Houseal, Dale E. Jones, Alexei Krindatch, Richie Stanley, and Scott Thumma. 2022. ",
            h(
              "cite",
              {},
              "2020 U.S. Religion Census: Religious Congregations & Adherents Study"
            ),
            ". Association of Statisticians of American Religious Bodies."
          )
        )
      )
    );
  }

  // --- Router ----------------------------------------------------------------------------
  let lastView = null;
  function render() {
    Charts.hideTip();
    engine = state.tied ? tiedCases : everyCase;
    words = wording.get(engine);
    scope();
    document.querySelector("h1 a").href = toHash({
      ...defaults,
      tied: state.tied,
    });
    document.querySelectorAll("nav [data-view]").forEach((a) => {
      if (a.dataset.view === state.view) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
      // Filters follow you between Cases and Charts
      a.href = toHash({ ...state, view: a.dataset.view, id: null, q: "" });
    });
    document.body.dataset.view = state.view;
    ({ cases: renderCases, charts: renderCharts, ask: renderAsk, discussion: renderDiscussion })[
      state.view
    ]();
    if (lastView !== state.view) {
      if (lastView && !(state.view === "cases" && !state.id)) scrollTo(0, 0);
      lastView = state.view;
    }
    const c = state.view === "cases" && state.id && engine.caseById(state.id);
    document.title =
      (c
        ? `${words.titleOf(c)}, ${words.placeOf(c)}`
        : { cases: "Cases", charts: "Charts", ask: state.q || "Ask", discussion: "Discussion" }[
            state.view
          ]) + " | VPP House of Worship Data Dashboard";
  }
  function onNavigate() {
    const next = fromHash();
    if (next.q !== state.q) askEdit = null;
    state = next;
    render();
  }
  addEventListener("popstate", onNavigate); // also fires when a plain #/link is followed
  wide.addEventListener("change", render);
  addEventListener("scroll", Charts.hideTip, { passive: true });
  if ("scrollRestoration" in history) history.scrollRestoration = "manual";
  onNavigate();
})();
