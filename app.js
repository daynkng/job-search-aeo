const $ = (s) => document.querySelector(s),
  main = $("main"),
  dialog = $("dialog");
let S,
  tab = "Dashboard",
  id = "",
  rid = "",
  busy = false,
  timer;
const esc = (x) =>
  String(x ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const btn = (label, act, primary = false) =>
  `<button type="button" data-do="${esc(act)}" class="${primary ? "primary" : ""}">${label}</button>`;
const tag = (t, c = "") => `<span class="tag ${c}">${esc(t)}</span>`;
const date = (x) =>
  new Date(x).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
const link = (u, t = u) =>
  /^https?:\/\//i.test(u)
    ? `<a target="_blank" rel="noopener noreferrer" href="${esc(u)}">${esc(t)} ↗</a>`
    : esc(t);
const links = (arr) =>
  `<div class="links">${(arr || []).map((u) => link(u)).join("")}</div>`;
const icon = (d) => `<svg viewBox="0 0 24 24"><path d="${d}"/></svg>`;
const current = () =>
  S.jobs.find((j) => j.id === id) || S.jobs.find((j) => j.jd) || S.jobs[0];
const selected = () =>
  current()?.runs.find((r) => r.id === rid) || current()?.runs.at(-1);
const title = (j) => esc(j.company + " · " + j.role);
const header = (name, sub, action = "") =>
  `<header><div><h1>${name}</h1><p>${sub}</p></div>${action}</header>`;
const opts = (rows, value) =>
  rows
    .map(
      ([k, v]) =>
        `<option value="${esc(k)}" ${k === value ? "selected" : ""}>${esc(v)}</option>`,
    )
    .join("");
function modal(name, html) {
  dialog.innerHTML = `<div class="row between"><h2>${esc(name)}</h2>${btn("Close", "close")}</div>${html}<div class="error" role="alert"></div>`;
  dialog.showModal();
}
function notify(msg) {
  clearTimeout(timer);
  $("#toast").hidden = false;
  $("#toast").textContent = msg;
  timer = setTimeout(() => ($("#toast").hidden = true), 5500);
}
const field = (t, n, v = "", ph = "", other = "") =>
  `<label>${t}<input name="${n}" value="${esc(v)}" placeholder="${esc(ph)}" ${other}></label>`;
const area = (t, n, v = "", ph = "", extra = "") =>
  `<label>${t}<textarea name="${n}" placeholder="${esc(ph)}" ${extra}>${esc(v)}</textarea></label>`;
const submit = (t) => `<button class="primary">${t}</button>`;
function jobForm(j) {
  modal(
    j ? "Edit target" : "Add target",
    `<form data-op="job" data-job="${j?.id || ""}">${field("Company", "company", j?.company, "Company name", "required")}${field("Function or role", "role", j?.role, "Technical Product Manager", "required")}${field("Public job URL · optional", "source", j?.source, "https://…", 'type="url"')}${area("Job description", "jd", j?.jd, "Paste the job requirements here.", 'rows="7" maxlength="20000"')}<p>Pasted text takes priority. With only a link, Job Search AEO tries to read the page. Leave both blank to save an empty target.</p><div class="actions">${submit("Save target")}</div></form>`,
  );
}
const pending = (x) => ["Review", "Incomplete"].includes(x.status);
const provider = (t) =>
  ({ ai: "OpenAI", exa: "Exa People", claude: "Claude", grok: "Grok" })[t];
function counts(rows) {
  rows = rows.filter((x) => !x.diagnostic);
  const done = rows.filter((x) => !pending(x)),
    hits = done.filter((x) => x.status === "Found").length;
  return {
    hits,
    n: done.length,
    unresolved: rows.length - done.length,
    rate: done.length ? hits / done.length : null,
  };
}
function diff(x, y) {
  if (x.rate === null || y.rate === null) return "—";
  const d = Math.round((y.rate - x.rate) * 1000) / 10;
  return (d > 0 ? "+" : "") + d + " percentage points";
}
const distinct = (arr) => [...new Set(arr)];
let platform = "",
  resume = null,
  dirty = false;
const tabs = {
  Dashboard: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  Targets: "M21 12a9 9 0 1 1-9-9M17 12a5 5 0 1 1-5-5M12 12l9-9M16 3h5v5",
  Improvements: "M4 20L17 7l-3-3L1 17v3h3M17 14v7M13.5 17.5h7M5 3v6M2 6h6",
  Settings:
    "M3 7h9m4 0h5M3 17h4m4 0h10M16 7a2 2 0 1 0-4 0 2 2 0 1 0 4 0M11 17a2 2 0 1 0-4 0 2 2 0 1 0 4 0",
};

const shortDate = (t) =>
  new Date(t).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
const percent = (n) => (n == null ? "—" : Math.round(n * 1000) / 10 + "%");
const nameplate = (j) =>
  `<div class="company"><span class="tile">${esc(j.company[0].toUpperCase())}</span><div><b>${esc(j.company)}</b><p>${esc(j.role)}</p></div></div>`;
const go = (action, content, cls = "textbtn") =>
  `<button class="${cls}" type="button" data-do="${esc(action)}">${content}</button>`;
const menu = (id, label, list, value) =>
  `<select aria-label="${label}" id="${id}">${opts(list, value)}</select>`;
const jobMenu = () =>
  menu(
    "target",
    "Target",
    S.jobs.map((j) => [
      j.id,
      j.company +
        " · " +
        j.role +
        (j.lock?.version > 1 ? " (v" + j.lock.version + ")" : ""),
    ]),
    current()?.id,
  );
let section = "Overview";
const modelLabel = (m) =>
  m.startsWith("gpt-")
    ? m.replace("gpt-", "GPT-").replace("-mini", " mini")
    : m === "claude-haiku-5-5"
      ? "Claude Haiku 5.5"
      : m === "grok-4.7"
        ? "Grok 4.7"
        : m;
const methodName = (m) => (m === "exa" ? "Exa People Search" : "Native search");
const modelType = (r) =>
  r?.providers?.find((t) => t !== "exa") ||
  r?.rows.find((x) => x.type !== "exa")?.type;
const labelRun = (r) =>
  modelLabel(r.model) +
  " · " +
  (isDiagnostic(r) ? "Exa diagnostics" : methodName(r.method));
const web = (r) => (r?.rows || []).filter((x) => x.type !== "exa");
const found = (x) =>
  !!x.summary?.mine?.length ||
  x.status === "Found" ||
  x.status === "Cited only";
const latest = (j) => {
  const seen = new Set();
  return j.runs
    .slice()
    .reverse()
    .filter((r) => {
      const key = r.model + "/" + (r.method || "native");
      if (seen.has(key) || !web(r).length) return false;
      seen.add(key);
      return true;
    });
};
const runButton = (j) => btn("Run search", "search:" + (j?.id || ""), true);
function render() {
  const initials =
    S.profile.name
      .split(/\s+/)
      .slice(0, 2)
      .map((t) => t[0])
      .join("")
      .toUpperCase() || "ME";
  $("aside").innerHTML =
    `<div class="logo"><span>${icon("M4 19v-4M9 19v-8M14 19V7M19 19V3")}</span>Job Search AEO</div><small>Workspace</small><nav>${Object.keys(
      tabs,
    )
      .map((t) => go("nav:" + t, icon(tabs[t]) + t, t === tab ? "active" : ""))
      .join(
        "",
      )}</nav><div class="me"><span class="tile">${esc(initials)}</span><div><b>${esc(S.profile.name || "My profile")}</b><p>Personal workspace</p></div></div>`;
  main.innerHTML = `<div class="crumb">Workspace <span>/</span><b>${tab}</b></div><div class="content">${{ Dashboard: dash, Targets: targets, Improvements: improvements, Settings: settings }[tab]()}</div>`;
}
function cards(rows) {
  rows = rows.filter((x) => !x.diagnostic);
  if (!rows.length) return "";
  const c = counts(rows),
    visible = rows.filter(
      (x) => !pending(x) && (!x.summary?.uncertain || found(x)),
    );
  const ranks = rows
    .filter((x) => x.status === "Found" && Number(x.rank) > 0)
    .map((x) => Number(x.rank));
  const n = visible.filter(found).length;
  return `<div class="stats">${[
    [
      "Recommendation rate",
      percent(c.rate),
      c.n
        ? `You made the shortlist in ${c.hits} of ${c.n} searches`
        : "No confirmed results yet",
    ],
    [
      "Found in search",
      visible.length ? percent(n / visible.length) : "—",
      visible.length
        ? `Your links appeared in ${n} of ${visible.length} searches`
        : "No search results to measure",
    ],
    [
      "Best shortlist position",
      ranks.length ? "#" + Math.min(...ranks) : "—",
      ranks.length
        ? "Your highest position"
        : c.hits
          ? "Position unavailable"
          : c.n
            ? "You haven’t been shortlisted"
            : "No shortlist yet",
    ],
  ]
    .map(
      ([t, v, d]) =>
        `<article><h3>${t}</h3><strong>${v}</strong><p>${d}</p></article>`,
    )
    .join(
      "",
    )}</div>${c.unresolved ? `<p class="warning">${c.unresolved} excluded · ${rows.filter((x) => x.status === "Incomplete").length} incomplete, ${rows.filter((x) => x.status === "Review").length} uncertain matches. ${esc(rows.find((x) => x.error)?.error)}</p>` : ""}`;
}
function outcome(rows, ratio = true) {
  const c = counts(rows);
  if (!rows.length) return '<span class="muted">Not run</span>';
  if (!c.n)
    return tag(
      rows.some((x) => x.error) ? "Incomplete" : "Unconfirmed",
      "warn",
    );
  return (
    tag(
      c.hits ? "Shortlisted" : rows.some(found) ? "Found only" : "Not found",
      c.hits ? "good" : rows.some(found) ? "warn" : "neutral",
    ) + (ratio ? ` <span class="muted">${c.hits}/${c.n}</span>` : "")
  );
}
function table(head, rows) {
  return `<div class="tablewrap"><table><thead><tr>${head.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.map((cells) => `<tr>${cells.map((cell, i) => `<td data-label="${head[i]}">${cell}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
}
function comparison(j) {
  const runs = latest(j);
  const list = distinct([
    ...runs.map((r) => r.model),
    ...S.models.filter((m) => S.keys[m.type]).map((m) => m.id),
  ]);
  return `<section class="panel"><div class="row between"><h2>Model comparison</h2>${tag("Latest runs", "neutral")}</div><p>Native search measures recommendations. Exa checks whether your links appear.</p>${table(
    ["Model", "Native search", "Exa"],
    list.map((m) => {
      const type =
        S.models.find((s) => s.id === m)?.type ||
        modelType(runs.find((r) => r.model === m));
      return [
        `<div class="company"><span class="tile ${type}">${provider(type)?.[0] || "•"}</span><b>${esc(modelLabel(m))}</b></div>`,
        ...["native", "exa"].map((method) => {
          const r = runs.find(
            (r) => r.model === m && (r.method || "native") === method,
          );
          return r
            ? go(
                "detail:" + r.id,
                (isDiagnostic(r)
                  ? esc(diagnosticSummary(r))
                  : outcome(web(r))) + " ›",
                "result",
              )
            : outcome([]);
        }),
      ];
    }),
  )}</section>`;
}
function perTarget() {
  return `<section class="panel"><h2>Visibility by target</h2>${table(
    ["Target role", "Recommendation rate", "Last search", ""],
    singles().map((j) => {
      const runs = latest(j),
        c = counts(runs.flatMap(web));
      return [
        nameplate(j),
        c.n ? percent(c.rate) + " · " + c.hits + " of " + c.n : "—",
        runs.length ? date(runs[0].time) : "Not run",
        go("pick:" + j.id, "Analytics"),
      ];
    }),
  )}</section>`;
}
function history(j) {
  return `<section class="panel"><h2>Run history</h2><p>Changes compare the same model, method, searches and profile links. Results can vary each time.</p>${table(
    ["Date", "Model and method", "Result", "Change", ""],
    j.runs
      .map((r, i) => {
        const prior = j.runs
          .slice(0, i)
          .reverse()
          .find(
            (b) =>
              b.model === r.model &&
              b.evalVersion &&
              b.evalVersion === r.evalVersion &&
              (b.method || "native") === (r.method || "native") &&
              b.trials === r.trials &&
              counts(web(b)).n === web(b).length,
          );
        const c = counts(web(r));
        return [
          date(r.time),
          esc(labelRun(r)),
          isDiagnostic(r)
            ? diagnosticSummary(r)
            : c.n
              ? c.hits + " of " + c.n
              : "—",
          prior && c.n && !c.unresolved ? diff(counts(web(prior)), c) : "—",
          go("detail:" + r.id, "View results"),
        ];
      })
      .reverse(),
  )}</section>`;
}
function queryTrace(q, rows, method) {
  const issued = distinct(
    rows
      .flatMap((x) =>
        (x.calls || []).flatMap((c) =>
          c.queries?.length ? c.queries : [c.query],
        ),
      )
      .filter(Boolean),
  );
  if (method === "exa")
    return `<p>Request sent to Exa People</p><h3>${esc(q)}</h3>`;
  const exact = issued.length === 1 && issued[0] === q;
  const trace = exact
    ? ""
    : !issued.length
      ? "<p>The provider didn’t report its search terms.</p>"
      : `<details><summary>${issued.some((t) => t.endsWith("Request: " + q)) ? "The search included formatting instructions. View exact text" : "View provider search terms"}</summary>${issued.map((t) => `<p>${esc(t)}</p>`).join("")}</details>`;
  return `<p>${exact ? "Recruiter request and reported web search" : "Recruiter request"}</p><h3>${esc(q)}</h3>${trace}`;
}
function diagnosticSummary(r) {
  const valid = r.rows.filter((x) => !pending(x));
  if (!valid.length) return "No completed tests";
  return (
    valid.filter(found).length + " of " + valid.length + " phrases found you"
  );
}
function diagnosticTrace(r) {
  const name = r.rows[0]?.identity;
  const ids = name?.results || [];
  const check = name?.error
    ? esc(name.error)
    : !name
      ? "Name results unavailable."
      : ids.length
        ? ids.filter((t) => t.known).length +
          " saved links found. Other results may belong to namesakes."
        : "No name matches returned.";
  return `<p>${diagnosticSummary(r)} in the first ten results.</p>${r.rows.map((x, i) => `<article class="query"><div class="row between"><small>${i ? "Alternate wording" : "Role and skill"}</small>${tag(x.error ? "Incomplete" : x.rank ? "Found at #" + x.rank : "Outside top 10", x.rank ? "good" : "neutral")}</div><h3>${esc(x.q)}</h3>${x.error ? `<p>${esc(x.error)}</p>` : ""}${(x.summary.mine || []).map((u) => link(u)).join(" ")}</article>`).join("")}
 <article class="query"><small>Public identity</small><h3>${esc(name?.query)}</h3><p>${check}</p>${ids.length ? `<details><summary>Review public pages</summary>${ids.map((t) => `<p>${t.known ? "Saved link" : "Unconfirmed"} · ${link(t.url, t.title || t.url)}</p>`).join("")}</details>` : ""}</article>`;
}
function organicTrace(r) {
  const row = r.rows[0],
    info = r.aeo.insights[0];
  if (row.expired) return "<p>Detailed results expired.</p>";
  if (row.error) return `<p class="error">${esc(row.error)}</p>`;
  const actions = (row.calls || [])
    .map((c) => {
      const terms = (c.queries || [c.query]).filter(Boolean);
      return `<li>${terms.length ? terms.map(esc).join(" · ") : c.url ? esc(c.type) + " " + link(c.url) + (c.pattern ? " · " + esc(c.pattern) : "") : "Search terms unavailable"}${c.urls?.length ? `<details><summary>Pages returned</summary>${links(c.urls)}</details>` : ""}</li>`;
    })
    .join("");
  const urls = distinct([...(row.sources || []), ...(row.cites || [])]);
  const selected = info.candidates.recommended.length,
    excluded = info.candidates.filtered.length;
  const evidence = (r.order || [])
    .slice(0, 3)
    .map(
      (x) =>
        `<p><b>#${x.position}</b> ${esc(x.reason)} ${link(x.url, "Source")}</p>`,
    )
    .join("");
  const outcomeText =
    row.status === "Found"
      ? "Recommended" + (row.rank ? " at #" + row.rank : "")
      : row.status === "Review"
        ? "Name match unconfirmed"
        : row.summary.used
          ? "Your profile was cited"
          : row.summary.mine.length
            ? "Your link appeared in search"
            : "No saved link in the available results";
  return `<article class="query"><h3>${esc(outcomeText)}</h3>
 <details><summary>${r.members ? "Combined brief" : "Recruiter request"}</summary><pre>${esc(r.plan.instructions)}\n\n${esc(row.q)}</pre></details>
 <h3>Search activity</h3>${actions ? "<ol>" + actions + "</ol>" : "<p>Search terms unavailable.</p>"}
 ${!row.calls?.some((c) => c.urls?.length) && urls.length ? `<details><summary>Pages returned</summary>${links(urls)}</details>` : ""}
 <h3>Selection and ranking</h3>
 ${evidence || `<p>${selected ? esc(info.takeaway) : row.status === "Found" ? "Your entry has a matching citation." : "No candidate examples with usable sources."}</p>`}
 <p>${excluded ? excluded + " explicit exclusions. " : ""}${row.filterReason ? esc(row.filterReason) : "Only explicit exclusions count. Unlisted pages have no recorded rejection reason."}</p>
 <details><summary>Original answer and citations</summary><pre>${esc(row.rawAnswer || row.text)}</pre>${links(row.cites)}</details>
 </article>`;
}
function trace(j) {
  const r = selected();
  return `<section class="panel"><div class="row between"><h2>Searches for this role</h2>${menu("run", "Saved run", j.runs.map((t) => [t.id, labelRun(t) + " · " + date(t.time)]).reverse(), r.id)}</div>
 ${
   isDiagnostic(r)
     ? diagnosticTrace(r)
     : r.plan?.mode === "organic"
       ? organicTrace(r)
       : r.queries
           .map((q, i) => {
             const rows = web(r).filter((x) => x.q === q);
             const error = distinct(
               rows.map((x) => x.error).filter(Boolean),
             ).join(" ");
             const ranks = rows
               .filter((x) => x.status === "Found" && x.rank)
               .map((x) => x.rank);
             const label =
               rows.length > 1
                 ? outcome(rows)
                 : rows[0]?.status === "Found"
                   ? tag(
                       "Shortlisted" +
                         (ranks.length ? " #" + Math.min(...ranks) : ""),
                       "good",
                     )
                   : outcome(rows, false);
             return `<article class="query"><div class="row between"><small>Search ${i + 1}</small>${label}</div>${queryTrace(q, rows, r.method)}${error ? `<p class="error">${esc(error)}</p>` : ""}</article>`;
           })
           .join("")
 }</section>`;
}
function dash() {
  const j = current(),
    all = !id;
  const list = all ? singles() : [j],
    runs = list.flatMap(latest);
  const head = header(
    "Search analytics",
    "See how often AI recommends you for your target roles.",
    runButton(all ? null : j),
  );
  if (!j)
    return (
      head +
      '<section class="panel empty"><h2>What role are you looking for?</h2><p>Add a company and job description to start your first search.</p>' +
      btn("Add target", "job", true) +
      "</section>"
    );
  const runCount = list.reduce((n, t) => n + t.runs.length, 0);
  const filter = `<div class="filter"><b>Target role</b>${menu("target", "Target role", [["", "Individual targets · overview"], ...S.jobs.map((t) => [t.id, t.company + " · " + t.role])], id)}<span>${runCount} saved run${runCount === 1 ? "" : "s"}</span></div>`;
  const tabs = ["Overview", "Search details", "Run history"];
  const bar = `<div class="switches">${tabs.map((t) => go("section:" + t, t, section === t ? "active" : "")).join("")}</div>`;
  if (section !== "Overview" && j.runs.length)
    return (
      head + filter + bar + (section === "Run history" ? history(j) : trace(j))
    );
  const empty = !runs.length
    ? `<section class="panel empty"><h2>No searches yet</h2><p>${j.jd ? "Choose Run search to select a model." : "Add the job description in Targets to start."}</p></section>`
    : "";
  return (
    head +
    filter +
    (runs.length
      ? bar +
        cards(runs.flatMap(web)) +
        (all && S.jobs.length > 1 ? "" : comparison(j))
      : empty) +
    (all ? perTarget() : "")
  );
}
function targets() {
  return (
    header(
      "Targets",
      "Save the jobs you want to be found for.",
      '<div class="row">' +
        (S.active.length > 1 ? runButton(null) : "") +
        btn("Add target", "job", true) +
        "</div>",
    ) +
    (singles()
      .map(
        (j) =>
          `<section class="panel"><div class="row between">${nameplate(j)}<div class="row">${j.jd ? go("pick:" + j.id, "Analytics") + runButton(j) : btn("Add description", "job:" + j.id, true)}</div></div>${j.jd ? `<details><summary>Job description</summary><pre>${esc(j.jd)}</pre>${link(j.source, "Job posting")}${!j.runs.length && !j.lock ? btn("Edit target", "job:" + j.id) : ""}</details>` : ""}</section>`,
      )
      .join("") ||
      '<section class="panel empty">Add a company and job description to start.</section>')
  );
}
let preview = null;
const singles = () => S.jobs.filter((j) => !j.members);
const isDiagnostic = (r) => r?.plan?.mode === "diagnostics";
const matchGroup = (ids) =>
  S.jobs.find(
    (j) =>
      !j.stale &&
      j.members?.length === ids.length &&
      ids.every((key) => j.members.includes(key)),
  );
const defaultView = () =>
  matchGroup(S.active)?.id || (singles().length === 1 ? singles()[0].id : "");
function searchDialog(job) {
  const jobs = singles().filter((j) => j.jd);
  if (!jobs.length)
    return jobForm(singles().find((j) => j.id === job) || singles()[0]);
  if (
    !S.profile.name ||
    !S.profile.links.length ||
    !S.models.some((m) => S.keys[m.type])
  )
    return modal(
      "Run search",
      "<p>Save a name, public links and a model key first.</p>" +
        btn("Open settings", "nav:Settings"),
    );
  const chosen = S.jobs.find((j) => j.id === job);
  const ids = chosen?.members || (chosen ? [job] : S.active);
  const previous = chosen || matchGroup(ids);
  const first =
    S.models.find(
      (m) => m.id === previous?.runs.at(-1)?.model && S.keys[m.type],
    ) || S.models.find((m) => S.keys[m.type]);
  preview = null;
  modal(
    "Run search",
    `<form data-op="search" data-previous="${esc(chosen?.id)}">
 <fieldset class="choices"><legend>Target jobs</legend>${jobs.map((j) => `<label><input name="targets" type="checkbox" value="${esc(j.id)}" ${ids.includes(j.id) ? "checked" : ""}>${title(j)}</label>`).join("")}</fieldset>
 <label id="scopeBox">Search together or separately<select name="scope"><option value="combined">Combined targets · one shared brief</option><option value="separate">Each job separately</option></select></label>
 <label>Model<select name="model">${opts(
   S.models.map((m) => [
     m.id,
     provider(m.type) +
       " · " +
       modelLabel(m.id) +
       (S.keys[m.type] ? "" : " — key needed"),
   ]),
   first.id,
 )}</select></label>
 <fieldset><legend>Search method</legend><div class="methods"><label><input type="radio" name="method" value="native" checked>Native search</label><label><input type="radio" name="method" value="exa">Exa diagnostics</label></div></fieldset>
 <div id="review"></div><div id="cost" aria-live="polite"></div></form>`,
  );
  updateSearch();
}
function searchData(form) {
  const data = new FormData(form);
  return {
    ...Object.fromEntries(data),
    targets: data.getAll("targets"),
    selection: preview?.key,
    notes: preview?.notes,
  };
}
function showBrief(value) {
  preview = value;
  $("#review").innerHTML =
    area(
      "Review combined brief",
      "brief",
      value.brief,
      "",
      'rows="5" maxlength="2000" minlength="40" required',
    ) +
    (value.notes ? `<p>${esc(value.notes)}</p>` : "") +
    (value.reused
      ? "<p>Using your saved brief. Editing it starts a separate baseline.</p>"
      : "");
  updateSearch();
}
function updateSearch() {
  const f = dialog.querySelector("form"),
    data = searchData(f),
    m = S.models.find((t) => t.id === data.model);
  const n = data.targets.length,
    combined = n > 1 && data.scope === "combined",
    ex = data.method === "exa";
  $("#scopeBox").hidden = n < 2;
  if (!combined) {
    preview = null;
    $("#review").innerHTML = "";
  }
  if (combined && !preview) {
    const group =
      S.jobs.find(
        (x) =>
          x.id === f.dataset.previous &&
          !x.stale &&
          x.members?.length === n &&
          data.targets.every((t) => x.members.includes(t)),
      ) || matchGroup(data.targets);
    if (group)
      return showBrief({
        key: group.selection,
        brief: group.jd,
        notes: group.notes,
        reused: true,
      });
  }
  const missing = !S.keys[m.type]
    ? provider(m.type)
    : ex && !S.keys.exa
      ? "Exa"
      : "";
  const count = combined ? 1 : n;
  const help = ex
    ? "Two Exa People searches vary one skill. A separate web lookup sends your public name to Exa to check your links."
    : "The model receives " +
      (combined ? "the shared brief" : "the original job description") +
      " and chooses its own web searches." +
      (m.type !== "grok" ? " Up to four search actions per request." : "");
  $("#cost").innerHTML = !n
    ? "<p>Select at least one job.</p>"
    : missing
      ? `<p>Connect ${esc(missing)} in Settings.</p>${btn("Open settings", "nav:Settings")}`
      : `<p>${help}</p><div class="actions">${submit(combined && !preview ? "Review combined brief" : count > 1 ? "Run " + count + " jobs separately" : "Start search")}</div>`;
}
let optimizationModel = "";
const docLinks = (refs) =>
  `<div class="docs">${refs.map(([t, u]) => link(u, t)).join("")}</div>`;
function candidateNotes(r) {
  const notes = r.aeo.guidance
    .map(
      ({ label, text, url }) =>
        `<div><small>${esc(label)}</small><p>${esc(text)}${url ? " " + link(url, "Source") : ""}</p></div>`,
    )
    .join("");
  const title = isDiagnostic(r)
    ? "What the wording tests showed"
    : r.aeo.insights.some((a) => a.candidates.recommended.length)
      ? "How candidates matched the role"
      : "How your profile matches the job";
  return notes
    ? `<details class="panel comparisonNotes" open><summary>${title}</summary>${notes}</details>`
    : "";
}
function controls(j, r) {
  const connected = S.models.filter((m) => S.keys[m.type]);
  const choice = [
    optimizationModel,
    S.optimizationModel,
    r.model,
    connected[0]?.id,
  ].find((id) => connected.some((m) => m.id === id));
  const selectedModel = r.optimization?.model;
  const related =
    r.plan?.mode &&
    j.runs.findLast(
      (x) =>
        x.plan?.mode &&
        x.plan.mode !== r.plan.mode &&
        x.model === r.model &&
        x.time <= r.time &&
        JSON.stringify(x.profile) === JSON.stringify(r.profile) &&
        x.rows.every(
          (z) => !z.expired && !z.error && z.status !== "Incomplete",
        ),
    );
  const run = j.runs
    .map((t) => [t.id, labelRun(t) + " · " + date(t.time)])
    .reverse();
  return `<section class="panel optimize"><div class="optrow">
 <label>Search results${menu("run", "Search results", run, r.id)}</label>
 <label>Optimization model${menu(
   "optimizer",
   "Optimization model",
   S.models.map((m) => [
     m.id,
     modelLabel(m.id) + (S.keys[m.type] ? "" : " — key needed"),
   ]),
   choice,
 )}</label>
 <div id="optAction">${choice ? btn("Optimize", "optimize", true) : btn("Connect model", "nav:Settings")}</div></div>
 <p>${selectedModel ? `Last analysis by ${esc(modelLabel(selectedModel))} · ${date(r.optimization.time)}. ${r.optimization.accepted ? r.optimization.accepted + (r.optimization.accepted === 1 ? " edit" : " edits") + " passed the evidence checks." : "No new edits passed the evidence checks. Previous suggestions kept."}` : related ? "Uses your saved native search and Exa diagnostics together." : "Uses saved results and profile evidence. No new search."}</p></section>
 ${candidateNotes(r)}`;
}
function improvements() {
  const j = current(),
    r = selected();
  const top = header("Improvements", "", j ? jobMenu() : "");
  if (!r)
    return (
      top +
      "<p>Run a search for this job to see suggestions.</p>" +
      runButton(j)
    );
  const fixes = r.aeo.suggestions;
  const group = (x) =>
    ["LinkedIn", "GitHub", "Website"].includes(x.platform)
      ? x.platform
      : "Other profiles";
  const groups = ["LinkedIn", "Website", "GitHub", "Other profiles"].filter(
    (g) => fixes.some((x) => group(x) === g),
  );
  if (!groups.includes(platform)) platform = groups[0];
  return (
    top +
    controls(j, r) +
    `<div class="pills">${groups.map((g) => go("platform:" + g, esc(g) + " <span>" + fixes.filter((x) => group(x) === g).length + "</span>", platform === g ? "active" : "")).join("")}</div>` +
    (fixes
      .map((x, index) =>
        group(x) === platform
          ? `<article class="panel suggestion"><div class="row between"><h2>${esc(x.title)}</h2>${link(x.url, x.action === "Request a change" ? "Request a change" : x.platform)}</div>
 ${x.note ? `<p class="instruction">${esc(x.note)}</p>` : ""}
 ${x.after ? `<pre class="draft">${esc(x.after)}</pre>` : ""}
 <div class="reason"><p>${esc(x.why)}</p>${x.after ? btn("Copy text", "copyFix:" + index) : ""}</div>
 ${docLinks(x.refs)}</article>`
          : "",
      )
      .join("") || "<p>No supported changes for this run.</p>")
  );
}
function resumePreview() {
  const sections = Object.entries(resume ?? S.material?.resume ?? {}).filter(
    ([, v]) => v,
  );
  return sections.length
    ? `<details><summary>${resume ? "Review imported résumé" : "View saved résumé"}</summary>${sections.map(([k, v]) => `<h3>${esc(k)}</h3><pre>${esc(v)}</pre>`).join("")}</details>`
    : "";
}
function settings() {
  return (
    header("Settings", "") +
    `<form data-op="settings"><section class="panel"><h2>Profile</h2>${field("Name", "name", S.profile.name, "Your professional name", "required")}${area("Public links · one per line", "links", S.profile.links.join("\n"), "https://…", 'required rows="3"')}</section>
 <section class="panel"><h2>Résumé</h2><p>PDF or Word document up to 10 MB. Only extracted text is saved on this Mac.</p><input aria-label="Upload résumé" type="file" data-upload="resume" accept=".pdf,.docx"><div id="preview">${resumePreview()}</div></section>
 <section class="panel"><h2>API keys</h2><p>Saved locally without encryption. Leave a field blank to keep its key.</p>
 ${["ai", "exa", "claude", "grok"].map((t) => `<label>${provider(t)} ${S.keys[t] ? tag("Key saved") : ""}<input type="password" autocomplete="off" name="${t}" placeholder="${S.keys[t] ? "Replace key" : "Enter key"}"></label>${S.keys[t] ? `<label><input type="checkbox" name="clear${t}"> Remove saved key</label>` : ""}`).join("")}<p id="keyResult" role="alert"></p></section>${submit("Save settings")}</form>`
  );
}
document.addEventListener("change", async (e) => {
  const kind = e.target.dataset.upload;
  if (!kind || !e.target.files[0] || busy) return;
  const file = e.target.files[0];
  if (file.size > 10485760) {
    notify("Choose a file under 10 MB.");
    return;
  }
  if (
    Object.values(S.material?.[kind] || {}).some(Boolean) &&
    !confirm("Replace the saved résumé when you save settings?")
  )
    return;
  const reader = new FileReader();
  reader.onload = () =>
    send({ op: "extract", kind, file: reader.result.split(",")[1] });
  reader.onerror = () => notify("Unable to read the file.");
  reader.readAsDataURL(file);
});
window.addEventListener("beforeunload", (e) => {
  if (dirty) {
    e.preventDefault();
    e.returnValue = true;
  }
});
async function send(data) {
  if (busy) return;
  busy = true;
  let prepared;
  const origin = dialog.open ? dialog : main,
    clicked = document.activeElement;
  let msg = document.createElement("p");
  msg.className = "tag warn";
  msg.setAttribute("role", "status");
  msg.textContent =
    {
      search: "Searching…",
      prepareBrief: "Combining job descriptions…",
      optimize: "Analyzing saved results and writing suggestions…",
      extract: "Reading document locally…",
    }[data.op] || "Saving…";
  if (clicked?.tagName === "BUTTON" && origin.contains(clicked))
    clicked.after(msg);
  else origin.prepend(msg);
  document
    .querySelectorAll(
      "button,select,input[type=radio],dialog input[type=checkbox],dialog textarea",
    )
    .forEach((x) => (x.disabled = true));
  try {
    let res = await fetch("/api", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      }),
      payload = await res.json();
    if (!res.ok) throw Error(payload.error);

    if (data.op === "prepareBrief") {
      prepared = payload.preview;
      return;
    }
    if (data.op === "extract") {
      if (!Object.keys(payload.fields || {}).length)
        throw Error("No readable résumé text found.");
      resume = payload.fields;
      dirty = true;
      $("#preview").innerHTML = resumePreview();
      notify("Résumé ready. Save settings to keep it.");
      return;
    }
    S = payload;
    dialog.close();
    if (data.op === "settings") {
      dirty = false;
      resume = null;
    }
    if (data.op === "job" || data.op === "search") {
      id =
        data.op === "search"
          ? payload.searched.length === 1
            ? payload.searched[0]
            : ""
          : data.job || singles()[0].id;
      rid = "";
      section = data.op === "search" && id ? "Search details" : "Overview";
      tab = data.op === "job" ? "Targets" : "Dashboard";
      window.scrollTo(0, 0);
    }
    render();
    notify(
      data.op === "optimize"
        ? "Analysis saved"
        : data.op === "search"
          ? "Search saved to run history"
          : "Saved",
    );
  } catch (e) {
    if (data.op === "settings" && $("#keyResult")) {
      $("#keyResult").textContent = e.message;
      $("#keyResult").scrollIntoView({ block: "center" });
      return;
    }
    if (dialog.open) dialog.querySelector(".error").textContent = e.message;
    else notify(e.message);
  } finally {
    busy = false;
    msg.remove();
    document
      .querySelectorAll(
        "button,select,input[type=radio],dialog input[type=checkbox],dialog textarea",
      )
      .forEach((x) => (x.disabled = false));
    if (prepared) showBrief(prepared);
  }
}

document.addEventListener("input", (e) => {
  if (e.target.closest('form[data-op="settings"]')) dirty = true;
});
document.addEventListener("submit", (e) => {
  e.preventDefault();
  const f = e.target;
  if (f.dataset.op === "search") {
    const values = searchData(f);
    if (!values.targets.length) return;
    return send({
      ...values,
      op:
        values.scope === "combined" && values.targets.length > 1 && !preview
          ? "prepareBrief"
          : "search",
    });
  }
  send({
    job: f.dataset.op === "settings" ? undefined : current()?.id,
    run: selected()?.id,
    ...f.dataset,
    ...Object.fromEntries(new FormData(f)),
    ...(f.dataset.op === "settings" && resume ? { resume } : {}),
  });
});
document.addEventListener("change", (e) => {
  if (e.target.closest('form[data-op="search"]')) {
    if (["targets", "scope"].includes(e.target.name)) {
      preview = null;
      $("#review").innerHTML = "";
    }
    if (e.target.name !== "brief") updateSearch();
    return;
  }
  if (e.target.id === "optimizer") {
    optimizationModel = e.target.value;
    const spec = S.models.find((m) => m.id === optimizationModel);
    $("#optAction").innerHTML = S.keys[spec.type]
      ? btn("Optimize", "optimize", true)
      : btn("Connect model", "nav:Settings");
    return;
  }
  if (e.target.id === "target") {
    id = e.target.value;
    rid = "";
    platform = "";
    section = "Overview";
  } else if (e.target.id === "run") rid = e.target.value;
  else return;
  render();
});
dialog.addEventListener("close", () => {
  preview = null;
});
dialog.addEventListener("cancel", (e) => {
  if (busy) e.preventDefault();
});
document.addEventListener("click", async (e) => {
  const act = e.target.closest("[data-do]")?.dataset.do;
  if (!act || busy) return;
  const [op, arg] = act.split(":"),
    j = current(),
    r = selected();
  if (op === "search") return searchDialog(arg);
  if (op === "optimize") {
    const model = $("#optimizer").value;
    if (
      confirm(
        "Send this job, saved professional text, page introductions and anonymous work examples from the search to " +
          modelLabel(model) +
          "? One model request, estimated $0.05. Other people’s names, links and raw profiles are excluded.",
      )
    )
      return send({ op, model, job: j.id, run: r.id });
    return;
  }
  if (op === "nav" && dirty) {
    if (arg === tab || !confirm("Leave without saving settings?")) return;
    dirty = false;
    resume = null;
  }
  if (op === "platform") platform = arg;
  if (op === "close") return dialog.close();
  if (op === "job") return jobForm(S.jobs.find((x) => x.id === arg));
  if (op === "copyFix") {
    try {
      await navigator.clipboard.writeText(r.aeo.suggestions[Number(arg)].after);
    } catch {
      return notify("Select the text and copy it manually.");
    }
    return notify("Copied");
  }
  if (op === "nav") {
    dialog.close();
    tab = arg;
    if (tab === "Dashboard") id = defaultView();
    if (tab === "Improvements" && !id)
      id = defaultView() || current()?.id || "";
    if (tab !== "Improvements") rid = "";
    platform = "";
    section = "Overview";
  }
  if (op === "pick") {
    id = arg;
    rid = "";
    section = "Overview";
    tab = "Dashboard";
  }
  if (op === "section") {
    section = arg;
    if (!id && arg !== "Overview")
      id = (singles().find((t) => t.runs.length) || j).id;
  }
  if (op === "detail") {
    id = j.id;
    rid = arg;
    section = "Search details";
  }
  render();
  if (!["section", "platform"].includes(op)) window.scrollTo(0, 0);
});
fetch("/api")
  .then((x) => x.json())
  .then((x) => {
    S = x;
    id = defaultView();
    render();
  })
  .catch(
    () =>
      (main.textContent =
        "Start the Job Search AEO server and reload this page."),
  );
