const $ = (q) => document.querySelector(q),
  main = $("main"),
  dialog = $("dialog"),
  status = $("#status");
let S,
  open = new Set(), // sections the user has opened
  editing = false,
  shown = "", // selected run, empty for the latest
  tab = "ai",
  busy = false,
  timer,
  pending = null; // what to do once a key has been added
// Unsaved typing survives a re-render, for example after changing settings.
let draft = {};

const esc = (x) =>
  String(x ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const short = (u) => {
  const t = u
    .replace(/^https?:\/\/(www\.)?/, "")
    .replace(/[?#].*$/, "")
    .replace(/\/$/, "");
  return t.length > 64 ? t.slice(0, 61) + "…" : t;
};
const link = (u, text) =>
  /^https?:\/\//i.test(u)
    ? `<a target="_blank" rel="noopener noreferrer" href="${esc(u)}">${esc(text || short(u))}</a>`
    : esc(text || u);
const when = (t) =>
  new Date(t).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
const day = (t) =>
  new Date(t).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    // A date without a time is midnight UTC, which is the day before here.
    ...(/T(?!00:00:00)/.test(t) ? {} : { timeZone: "UTC" }),
  });
const planOf = (id) => {
  const m = S.models.find((m) => m.id === id);
  return m?.plan ? S.plans[m.type] : null;
};
const label = (id) =>
  (S.models.find((m) => m.id === id)?.label || id).replace(/ \(.*/, "") +
  (planOf(id) ? " on your " + planOf(id).plan : "");
// What a run costs: dollars set aside, a subscription's allowance, or both.
const price = (dollars, ...models) => {
  const used = [...new Set(models.map(planOf).filter(Boolean).map((p) => p.plan))].join(" and ");
  return [dollars > 0.001 && `up to $${dollars.toFixed(2)}`, used && "uses your " + used].filter(Boolean).join(", ");
};
const typed = (name, saved) => draft[name] ?? saved ?? "";
const writer = () => S.adviceModel || S.model;
// Results from the old three-query version only open when picked.
const current = () =>
  S.runs.find((r) => r.id === shown) || S.runs.findLast((r) => !r.legacy);
const plural = (n, one, many = one + "s") => n + " " + (n === 1 ? one : many);
const jobName = (j) => j.title + (j.company ? ", " + j.company : "");

const read = (d) => (d ? ", copy from " + day(d) : "");
// A row that opens to show its detail, closed until needed.
const fold = (id, title, note, body, outcome = "") =>
  `<details class="search" data-fold="${id}" ${open.has(id) ? "open" : ""}><summary><span>${title}<small>${note}</small></span>${outcome}</summary>${body}</details>`;

/* Setup */
const parts = {
  there: ["In Exa’s copy", ""],
  current: ["Up to date", "good"],
  old: ["Older than your text", "mid"],
  missing: ["Not in Exa’s copy", "mid"],
};
const sections = (x) =>
  !x
    ? ""
    : `${table(["LinkedIn section", "Exa’s copy" + (x.date ? " from " + day(x.date) : "")], x.sections.map((s) => [s.name, pill(parts[s.state][1], parts[s.state][0])]))}<p>This is one copy that search tools may use. A missing section can still be on your live profile.</p>`;
const isLinkedIn = (u) => /linkedin\.com\//i.test(u);
function pageState(url) {
  const pages = S.pages.filter((p) => p.link === url);
  const p = pages[0];
  const bad = pages.find((x) => x.error);
  if (bad) return { bad: true, text: bad.error };
  if (!p) return { text: "Not read yet" };
  if (p.pasted) return { text: "Using the text you pasted" };
  if (p.via) return { text: `Read through ${p.via}${read(p.date)}` };
  return {
    text: pages.length > 1 ? `${pages.length} pages read` : "Page read",
  };
}
function setup() {
  if (S.job && !editing) {
    const bad = S.profile.links.some((u) => pageState(u).bad);
    return `<section class="setup"><div class="head"><div><h2>${esc(jobName(S.job))}</h2>
      <p>${esc(S.profile.name)}, ${plural(S.profile.links.length, "link")}${bad ? '. <span class="mid">One couldn’t be read.</span>' : ""}</p></div>
      <div class="actions"><button type="button" data-do="edit">Edit</button>${hasRun() ? "" : `<button type="button" class="primary" data-do="search">${S.keys.exa ? "Run both searches" : "Run AI search"}</button>`}</div></div>
      ${hasRun() ? "" : `<p>A few minutes, ${price(S.aiCost + (S.keys.exa ? S.quickCost : 0), S.model, writer())}.</p>`}
      <details class="quiet"><summary>What was read from your pages, and what gets asked</summary>
      ${S.profile.links
        .map((u) => {
          const p = pageState(u);
          const text = S.pages
            .filter((x) => x.link === u && x.text)
            .map((x) => x.text)
            .join("\n\n");
          return `<h3>${link(u)}</h3><p class="${p.bad ? "mid" : ""}">${esc(p.text)}${p.bad ? " Choose Edit to paste its text." : ""}</p>${sections(S.pages.find((x) => x.link === u)?.linkedin)}${text ? `<div class="scroll" tabindex="0">${esc(text)}</div>` : ""}`;
        })
        .join("")}
      <h3>What each search is given</h3>
      <p><strong>AI search:</strong> the full job description, as you pasted it.</p>
      <p><strong>Exa people search:</strong> ${S.keys.exa ? "the job description without the company’s name, the role, two phrases AI searched for and your own field." : "nothing yet. Add an Exa key in Settings to use it and to read LinkedIn."}</p>
      <p>Neither is given your name or links. A separate lookup asks about you by name, when your pages change or after a week.</p>
      ${S.job.level ? `<p>The AI is told to match this level: ${esc(S.job.level)}. Change it under Edit.</p>` : ""}
      <p>${esc(label(S.model))} searches and ${esc(label(writer()))} writes the comparison and suggestions.</p></details>
      <p class="error" role="alert"></p></section>`;
  }
  const [site, ...others] = S.profile.links;
  // LinkedIn copies can be out of date, so pasting is always possible there.
  const paste = S.profile.links
    .filter(
      (u) =>
        isLinkedIn(u) ||
        S.pasted[u] ||
        S.pages.some((p) => p.link === u && p.error),
    )
    .map(
      (u) =>
        `<label>Text from ${esc(short(u))} (optional)<small>${esc(S.pasted[u] ? "Used in place of the page. Clear it to read the page again." : pageState(u).text.replace(/\.?$/, ".") + " Paste the profile text here to use that instead.")}</small><textarea name="paste:${esc(u)}" rows="3">${esc(typed("paste:" + u, S.pasted[u]))}</textarea></label>`,
    )
    .join("");
  const intro = S.job || hasKeys()
    ? ""
    : `<div class="intro"><p>See whether AI search finds you for a job, who it picks instead, and what to change on your pages.</p>
      <p>To run it, choose one in Settings:</p><ul><li><strong>An API key</strong> from OpenAI or Anthropic. You pay for each search, up to about $1.30.</li><li><strong>Your ChatGPT or Claude plan</strong>, through Codex or Claude Code on this computer. Searches count toward your plan’s limits.</li></ul>
      <p>An Exa key is optional. It adds people search and reads LinkedIn. Everything you enter is saved on this computer.</p></div>`;
  return `<section class="setup"><h2>Your profile and the job</h2>${intro}<form id="profile">
    <div class="pair"><label>Your full name<input name="name" required autocomplete="name" value="${esc(typed("name", S.profile.name))}"></label>
    <label>Your website<input name="website" required inputmode="url" autocapitalize="off" spellcheck="false" placeholder="yourname.com" value="${esc(typed("website", site))}"></label></div>
    <label>LinkedIn and other profiles, one per line<textarea name="links" rows="2" spellcheck="false" placeholder="linkedin.com/in/yourname">${esc(typed("links", others.join("\n")))}</textarea></label>
    ${paste}
    <label>Job description<textarea name="jd" required rows="8" placeholder="Paste the text or a link to the posting">${esc(typed("jd", S.job?.jd))}</textarea></label>
    ${S.job?.known ? `<div class="pair"><label>Role<input name="title" value="${esc(typed("title", S.job.title))}"></label><label>Company<input name="company" value="${esc(typed("company", S.job.company))}"></label></div><label>Level<small>The AI is told to look for people at this level.</small><input name="level" value="${esc(typed("level", S.job.level))}" placeholder="Early career, 2 to 5 years"></label>` : ""}
    <div class="actions"><button class="primary">Save</button>${S.job ? '<button type="button" data-do="cancel">Cancel</button>' : ""}</div>
    <p class="error" role="alert"></p></form></section>`;
}

/* Shared pieces */
// A status always says so in words. The color only repeats it.
const pill = (tone, text) => `<strong class="${tone}">${text}</strong>`;
// On phones each cell becomes a labelled line, so cells carry their heading.
const table = (heads, rows, cls = "") =>
  `<table class="${cls}"><thead><tr>${heads.map((h) => `<th scope="col">${h}</th>`).join("")}</tr></thead><tbody>${rows
    .map((r) => `<tr>${r.map((c, i) => `<td data-th="${esc(heads[i])}"><div>${c}</div></td>`).join("")}</tr>`)
    .join("")}</tbody></table>`;
const more = (id, title, body) =>
  `<details data-fold="${id}" ${open.has(id) ? "open" : ""}><summary>${title}</summary><div class="stack">${body}</div></details>`;
const list = (names, max = 4) =>
  names.length > max
    ? names.slice(0, max - 1).join(", ") + " and " + (names.length - max + 1) + " others"
    : names.length > 1
      ? names.slice(0, -1).join(", ") + " and " + names.at(-1)
      : names[0] || "";
const rich = (text) =>
  esc(text)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/^#+ (.+)$/gm, "<strong>$1</strong>");
const stages = {
  recommended: ["Recommended", "good"],
  left: ["Left out", "bad"],
  cited: ["Cited, not recommended", "mid"],
  opened: ["Opened, not recommended", "mid"],
  found: ["Came up, not opened", "mid"],
  unclear: ["Unclear", "mid"],
  absent: ["Not found", "bad"],
  failed: ["Failed", "mid"],
};
const explain = (s) =>
  // Some versions of Codex don't list the pages their searches found.
  s.partial && s.stage === "absent"
    ? "It didn’t open, cite or name your pages. Codex didn’t report which pages its searches found."
    : ({
    recommended: s.reason,
    left: s.reason,
    cited: "It used one of your pages without naming you as a candidate.",
    opened: "It read one of your pages and didn’t mention you.",
    found: "One of your pages was in its search results.",
    unclear: "It named you without linking to your pages, so it may be someone else.",
    absent: "None of your pages came up in its searches.",
    failed: s.reason,
  })[s.stage];
function since(now, before) {
  if (!before || before.stage === "failed" || now.stage === "failed") return "";
  return before.stage === now.stage && before.position === now.position
    ? "Same as last time."
    : "Last time: " + stages[before.stage][0].toLowerCase() + (before.position ? " #" + before.position : "") + ".";
}
const missingAdvice = (run) =>
  run.advice || run.legacy
    ? ""
    : `<div class="actions"><button type="button" class="primary" data-do="advise">Compare and write suggestions</button></div><p class="error" id="advise-error" role="alert"></p>`;

/* The two searches, side by side */
const jdRow = (x) => x?.rows.find((r) => r.kind === "jd");
const position = (r) =>
  r.error ? ["Failed", "mid"] : r.rank ? [`#${r.rank} of ${r.total}`, "good"] : [r.total ? "Not in the top " + r.total : "No results", "bad"];
const hasRun = () => S.runs.some((r) => !r.legacy && r.jd === S.job.jd);
const provider = (id) => ({ claude: "Claude" })[typeOf(id)] || S.providers[typeOf(id)];
function card(kind, c) {
  return `<article class="card ${kind}"><header><h2>${c.name}</h2><p>${c.asks}</p></header>
    <div class="body"><p class="status ${c.status[1]}">${c.status[0]}</p><p>${c.text}</p>
    <dl><dt>What it reads</dt><dd>${c.reads}</dd><dt>How it decides</dt><dd>${c.decides}</dd><dt>Reasons</dt><dd>${c.reasons}</dd></dl></div>
    <footer>${c.foot}</footer></article>`;
}
function cards(run) {
  const again = hasRun() && run.jd === S.job.jd;
  const s = run.searches[0];
  const o = run.other;
  const x = run.exa,
    jd = jdRow(x);
  const picker =
    S.runs.length > 1
      ? `<label class="when"><span class="hide">AI search result from</span><select id="run">${S.runs
          .map((r) => `<option value="${r.id}" ${r === run ? "selected" : ""}>${esc(when(r.time) + ", " + label(r.model) + (r.legacy ? ", old version" : ""))}</option>`)
          .reverse()
          .join("")}</select></label>`
      : `<small>${esc(when(run.time) + ", " + label(run.model))}</small>`;
  const ai = card("ai", {
    name: "AI search",
    asks: "Would AI find you and pick you?",
    status: run.legacy ? stages[run.overview.best || "failed"] : [stages[s.stage][0] + (s.position ? " #" + s.position : ""), stages[s.stage][1]],
    text:
      esc(run.legacy ? "Best of three older queries." : [explain(s), since(s, run.previous?.stages[0]), run.previous?.edits && `You marked ${plural(run.previous.edits, "edit")} done in between.`].filter(Boolean).join(" ")) +
      (o ? ` ${esc(provider(o.model))}, same job: ${stages[o.best][0].toLowerCase()} (${esc(day(o.time))}).` : ""),
    reads: "Web pages it finds by searching: sites, articles, talks and profiles",
    decides: "Its own judgment, after comparing people",
    reasons: "Yes, a sentence for each person",
    foot: picker + (again ? `<button type="button" data-do="search-ai">Run again<span class="cost">${price(S.aiCost, S.model, writer())}</span></button>` : ""),
  });
  const exa = card("exa", {
    name: "Exa people search",
    asks: "Does your profile match the job?",
    status: jd ? position(jd) : [S.keys.exa ? "Not run yet" : "Not set up", "mid"],
    text: (!jd
      ? S.keys.exa ? "Run it to see where you rank." : "It needs an Exa key."
      : jd.error
        ? esc(jd.error)
        : (jd.rank ? "Your profile is among the closest matches." : "Your profile isn’t among the closest matches.") +
          (jd.before ? ` ${jd.before.rank === jd.rank ? "Same as last time" : `${jd.before.rank ? "It was #" + jd.before.rank : "It wasn’t found"} on ${esc(day(jd.before.time))}`}.` : "") +
          (jd.namesakes?.length ? " Someone else with your name is." : "")) + (again ? recheck() : ""),
    reads: "Stored copies of profiles, mostly from LinkedIn",
    decides: "How closely a profile’s text matches the job’s text",
    reasons: "No, only an order",
    foot:
      `<small>${x ? esc(when(x.time)) : ""}</small>` +
      (!S.keys.exa
        ? '<button type="button" data-do="exa-key">Add Exa key</button>'
        : again
          ? `<button type="button" data-do="quick">${jd ? "Run again" : "Run"}<span class="cost">up to $${S.quickCost.toFixed(2)}</span></button>`
          : ""),
  });
  return `<div class="duo">${ai}${exa}</div><p class="error" id="run-error" role="alert"></p>`;
}

/* AI search */
const queriesIn = (s) => (s.steps || []).reduce((n, x) => n + (x.type === "search" ? x.queries.length : 0), 0);
const why = {
  work: "Relevant work",
  level: "Experience level",
  role: "Type of role",
  evidence: "Not enough evidence",
};
function path(w, s) {
  const h = w.how;
  if (!h?.first) return "The step that found them wasn’t reported.";
  const step = s?.journey.find((x) => x.n === h.first);
  const start = h.byPage
    ? `Page came up in step ${h.first}${["explore", "both"].includes(step?.mode) ? " while exploring" : ""}`
    : `First searched by name in step ${h.first}`;
  return start + (h.checks.length ? `, checked again in ${h.checks.length > 1 ? "steps" : "step"} ${list(h.checks.map(String), 9)}.` : ".");
}
// The funnel every person goes through, and where the user dropped out.
function funnel(run, s) {
  if (s.error) return `<p class="mid">${esc(s.error)}</p>`;
  const named = run.everyone.flatMap((p) => p.where.filter((w) => w.search === s.kind));
  const reached = { absent: 0, found: 1, opened: 1, cited: 1, left: 2, recommended: 3 }[s.stage];
  const step = (n, text, at) =>
    `<li class="${reached >= at ? "in" : ""}"><strong>${n}</strong><span>${text}</span>${reached === undefined ? "" : `<small class="${reached >= at ? "good" : "bad"}">${reached >= at ? "You’re here" : "Not you"}</small>`}</li>`;
  const pages = s.partial
    ? `<li><strong>Not reported</strong><span>pages found</span>${reached >= 1 ? '<small class="good">You’re here</small>' : ""}</li>`
    : step((s.found || []).length, "pages found", 1);
  return `<ol class="funnel"><li><strong>${queriesIn(s)}</strong><span>searches typed</span></li>${pages}${step(named.length, "people compared", 2)}${step(named.filter((w) => w.stage === "recommended").length, "recommended", 3)}</ol>`;
}
function person(run, p, w, kind) {
  const id = "person-" + run.id + p.name;
  const at = run.exa?.people.findIndex((x) => x.name === p.name) ?? -1;
  const facts = [p.source && "Found on: " + esc(p.source), p.insider && "Already at " + esc(run.company), at >= 0 && "Also #" + (at + 1) + " in Exa"].filter(Boolean);
  return `<details class="row" data-fold="${esc(id)}" ${open.has(id) ? "open" : ""}><summary><strong>${esc(p.name)}</strong><span class="line">${kind ? `<strong>${why[kind]}.</strong> ` : ""}${esc(w.reason || "No reason given")}</span></summary>
    <div class="stack"><p>${esc(w.reason || "")}</p>${run.legacy ? "" : `<p>${path(w, run.searches.find((s) => s.kind === w.search))}</p>`}
    <p>${facts.join(". ")}${facts.length ? ". " : ""}${p.links.map((u) => link(u)).join(", ")}</p></div></details>`;
}
function aiTab(run) {
  const l = run.looked,
    f = run.fit;
  const labelOf = (w, p) => (run.advice?.labels || []).find((x) => x.search === w.search && x.name === p.name)?.kind;
  const named = run.everyone
    .filter((p) => !p.you)
    .map((p) => {
      const said = p.where.filter((w) => w.search !== "exa");
      return { p, w: said.find((w) => w.stage === "recommended") || said[0] };
    })
    .filter((x) => x.w);
  const group = (id, stage) => {
    const some = named.filter((x) => x.w.stage === stage);
    // Nearly everyone recommended has relevant work, so that label says little.
    const rows = some.map(({ p, w }) => person(run, p, w, stage === "left" && labelOf(w, p)));
    return !some.length
      ? "<p>No one it could link to.</p>"
      : `<div class="rows">${rows.slice(0, 6).join("")}</div>${rows.length > 6 ? more(id, `${rows.length - 6} more`, `<div class="rows">${rows.slice(6).join("")}</div>`) : ""}`;
  };
  const counts = {};
  for (const { p, w } of named) {
    const k = w.stage === "left" && labelOf(w, p);
    if (k) counts[k] = (counts[k] || 0) + 1;
  }
  const out = Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([k, c]) => c + " for " + why[k].toLowerCase());
  const words = (some) =>
    table(
      ["It searched for", "Times", "On your pages"],
      some.map((w) => [`“${esc(w.phrase)}”`, w.times, w.on.length ? pill("good", "Yes") + `<small>${esc(list(w.on))}</small>` : l.checked ? pill("bad", "No") : "Not checked"]),
    );
  const extra = [
    l.words.length > 6 && words(l.words.slice(6)),
    l.sites.length && `<p><strong>Sites it searched directly:</strong> ${l.sites.map((x) => esc(x.host) + (x.you ? ' <span class="good">(you have a page here)</span>' : "")).join(", ")}.</p>`,
    l.called.length && `<p><strong>Companies and names it searched for:</strong> ${esc(l.called.join(", "))}.</p>`,
  ].filter(Boolean);
  const fit = { strong: ["Strong", "good"], partial: ["Partial", "mid"], none: ["Not shown", "bad"] };
  return `<h2>How far you got</h2>${run.searches.map((s) => funnel(run, s)).join("")}
    <h2>Who it picked, and why</h2>${group("picked", "recommended")}
    <h2>Who it left out, and why</h2>${out.length ? `<p>${esc(list(out))}.</p>` : ""}${group("left", "left")}
    <h2>What it typed to find them</h2>
    <p>A phrase missing from your pages may be part of why you didn’t come up. Add one only if it’s true of you.${l.later ? " Compared with your pages as they are now." : ""}</p>
    ${l.words.length ? words(l.words.slice(0, 6)) : "<p>The provider didn’t report enough search terms to compare.</p>"}
    ${extra.length ? more("looked", "More phrases, sites and companies", extra.join("")) : ""}
    ${
      f
        ? `<h2>${["absent", "found"].includes(run.overview.best) ? "If it had read your pages" : "How your pages compare"}</h2><p>${esc(run.overview.detail)}</p>
      ${table(["The job asks for", "You", "Others with strong evidence"], f.requirements.map((r) => [esc(r.requirement), pill(fit[r.you][1], fit[r.you][0]), `${r.others} of ${f.total - 1}`]))}
      <p>${esc(f.strongest)} ${esc(f.missing)}</p>`
        : ""
    }
    <h2>Every step it took</h2><p>Reasons are the AI’s own account. It doesn’t share ranking scores, and results vary between runs.</p>
    <div>${run.searches.map((s) => fold("search-" + s.kind + s.prompt.length, run.legacy ? "Older query" : "Search log", s.error ? "Failed" : `${plural((s.journey || []).length, "step")}, ${plural(queriesIn(s), "search", "searches")}`, timeline(s))).join("")}</div>`;
}
function timeline(s) {
  if (s.error) return `<p>${esc(s.error)}</p>`;
  const mine = (u) => (s.mine.includes(u) ? " " + pill("good", "You") : "");
  let n = 0;
  const steps = s.steps.map((x) => {
    if (x.type === "thought")
      return `<li><h4>Reasoning summary</h4><p class="pre">${rich(x.text)}</p></li>`;
    const j = s.journey[n++];
    const first = j.first.length ? ` New: ${esc(list(j.first))}.` : "";
    if (x.type !== "search")
      return `<li><h4>Step ${j.n}: ${x.type === "find" ? "Looking inside a page" : x.ok ? "Opening a page" : "Couldn’t open a page"}</h4><p>${x.url ? link(x.url) + mine(x.url) : "Address not reported."}${x.pattern ? " for “" + esc(x.pattern) + "”." : ""}${first}</p></li>`;
    const title = !x.ok ? "Search failed" : { check: "Checking people", both: "Exploring and checking people" }[j.mode] || "Exploring";
    const also = j.checked.filter((p) => !j.first.includes(p));
    return `<li><h4>Step ${j.n}: ${title}</h4><p>${x.urls.length ? plural(x.urls.length, "page") + " found" + (x.urls.some((u) => s.mine.includes(u)) ? ", <strong class=\"good\">including yours</strong>" : "") + "." : "No pages reported."}${first}${also.length ? ` Checked again: ${esc(list(also))}.` : ""}</p>
      <details><summary>${x.queries.length ? plural(x.queries.length, "search", "searches") : "Search terms not reported"}</summary>${x.queries.length ? `<ul class="terms">${x.queries.map((q) => `<li>${esc(q)}</li>`).join("")}</ul>` : ""}${x.urls.length ? `<h4>Pages found by this step</h4><ul>${x.urls.map((u) => `<li>${link(u)}${mine(u)}</li>`).join("")}</ul>` : ""}</details></li>`;
  });
  return `<div class="stack">${s.kind === "query" ? `<p>“${esc(s.prompt)}”</p>` : ""}${s.stage === "unclear" && s.others?.length ? `<p>It linked your name to ${s.others.map((u) => link(u)).join(", ")}. If that’s you, add it to your profiles.</p>` : ""}
    <ol class="steps">${steps.join("")}</ol>
    <details><summary>Full answer</summary><div class="pre">${rich(s.text)}</div></details></div>`;
}

/* Exa people search */
const moved = (r) =>
  !r.before
    ? "Not compared"
    : r.before.rank === r.rank
      ? "Same"
      : `${r.before.rank ? "#" + r.before.rank : "Not found"} on ${day(r.before.time)}`;
const bar = (n, of) =>
  `<svg class="bar" viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true"><rect class="track" width="100" height="8"/><rect width="${Math.round((n / of) * 100)}" height="8"/></svg>`;
function exaTab(run) {
  const x = run.exa;
  if (!x) return `<h2>No Exa result yet</h2><p>${S.keys.exa ? "Run Exa people search above to see where you rank." : "Add an Exa key to see where you rank among stored profiles."}</p>`;
  const job = x.rows.filter((r) => r.kind !== "field" && !r.error),
    field = x.rows.find((r) => r.kind === "field" && !r.error);
  const missed = job.length && !job.some((r) => r.rank);
  const sum = !missed || !field ? "" : field.rank ? "Exa knows you, but not for this kind of job." : "Exa didn’t rank you highly for your own field either, so this isn’t only about this job.";
  const changes = x.rows.some((r) => r.before);
  const text = (r) => (r.kind === "jd" ? "The full job description" : esc(r.query) + (r.kind === "field" ? "<small>Your own field, for comparison</small>" : ""));
  const w = x.words;
  const profile = (p, i) =>
    `<li class="${p.you ? "you" : ""}"><span class="rank">${i + 1}</span><div>${link(p.url, p.name)}${p.you ? ' <strong class="good">You</strong>' : ""}<small>${esc(p.headline)}</small>${p.ai ? "<small><strong>AI search named them too</strong></small>" : ""}</div></li>`;
  const ranked = x.people.map(profile);
  return `<h2>Where you rank</h2>${sum ? `<p>${sum}</p>` : ""}
    ${table(["When someone searches for", "Your position", ...(changes ? ["Last time"] : [])], x.rows.map((r) => {
      const [t, tone] = position(r);
      return [text(r), pill(tone, t) + (r.error ? `<small>${esc(r.error)}</small>` : ""), ...(changes ? [moved(r)] : [])];
    }))}
    ${x.rows.length < 2 ? "<p>Run it again to also check the role title, common phrases and your own field.</p>" : ""}
    ${
      w?.words.length
        ? `<h2>What the closest profiles have in common</h2><p>Exa gives no reasons, so this counts the words in the top ${w.of} headlines. Add one only if it’s true of you.</p>
      ${table(["Word", `Headlines, out of ${w.of}`, "In yours"], w.words.map((r) => [esc(r.word), `<span class="count">${bar(r.times, w.of)}${r.times}</span>`, r.yours === null ? "Not read" : r.yours ? pill("good", "Yes") : pill("bad", "No")]), "words")}
      ${w.mine ? `<p><strong>Your headline:</strong> ${esc(w.mine)}</p>` : ""}`
        : ""
    }
    ${ranked.length ? `<h2>Closest profiles, in order</h2>${x.peopleFrom ? `<p>From ${esc(when(x.peopleFrom))}.</p>` : ""}<ol class="ranked">${ranked.slice(0, 10).join("")}</ol>${ranked.length > 10 ? more("ranked", `${ranked.length - 10} more`, `<ol class="ranked">${ranked.slice(10).join("")}</ol>`.replace("<ol", '<ol start="11"')) : ""}` : ""}`;
}

/* What to change */
function recheck() {
  const r = S.recheck;
  if (!r || r.state === "none") return "";
  const from = r.date ? ` from ${day(r.date)}` : "";
  const where = r.where ? esc(list(r.where)).replace(/^./, (c) => c.toLowerCase()) : "";
  const [tone, title, text] = {
    ready: ["good", "Ready to rerun", `Exa’s copy${from} has your new LinkedIn text. Running Exa people search again is worthwhile.`],
    checked: ["", "Already checked", `You’ve already searched this copy${from}. Wait for a newer one.`],
    wait: ["mid", "Wait to rerun", `Exa’s copy${from} still has your old LinkedIn text (${where}). Running it now would test the old version.`],
    missed: ["mid", "Check LinkedIn", `Exa’s copy${from} is newer than your edit but doesn’t show it (${where}). Make sure it’s saved and public on LinkedIn.`],
  }[r.state];
  return `</p><p class="recheck">${pill(tone, title + ".")} ${text}`;
}
const choices = { todo: "To do", done: "Done", untrue: "Dismiss: not true", voice: "Dismiss: not my voice", useless: "Dismiss: not useful" };
const priorities = { 1: "Blocker", 2: "Gap", 3: "Hard to find", 4: "Polish" };
const confidences = { 1: "Low confidence", 2: "Medium confidence", 3: "High confidence", 4: "Checked directly" };
const judged = (x) => `${priorities[x.priority]}, ${confidences[x.confidence].toLowerCase()}`;
const tested = {
  new: "Yes. A blind test preferred it over your current text both times.",
  old: "No. A blind test preferred your current text both times.",
  mixed: "Unclear. The two blind tests disagreed.",
  same: "No clear difference in two blind tests.",
  unreliable: "Unknown. The blind test wasn’t reliable this time.",
};
const reasoning = (e) => `<details data-fold="why-${e.id}" ${open.has("why-" + e.id) ? "open" : ""}><summary>${judged(e.rating)}</summary><dl class="checks">
  <dt>Is it true?</dt><dd>Yes. ${e.claims.length === 1 ? "Its one claim has a quote" : `Each of its ${e.claims.length} claims has a quote`} from your pages.${more("quotes-" + e.id, "See the quotes", `<ul>${e.claims.map((c) => `<li>${esc(c.claim)}: “${esc(c.quote)}”</li>`).join("")}</ul>`)}</dd>
  <dt>Is it needed?</dt><dd>${["No measurement says so.", "One measurement says so.", ""][Math.min(e.rating.signals.length, 2)] || plural(e.rating.signals.length, "measurement") + " say so."}${e.rating.compared ? "" : " This requirement wasn’t part of the comparison."}${e.rating.signals.length ? `<ul>${e.rating.signals.map((x) => `<li>${esc(x)}.</li>`).join("")}</ul>` : ""}</dd>
  <dt>Is it better?</dt><dd>${tested[e.rating.better] || "Not tested. There’s no current text to compare it with."}</dd></dl></details>`;
function consistency(p) {
  const status = { different: ["Different", "bad"], same: ["Same", "good"], one: ["Only on one page", "mid"] };
  const order = ["different", "one", "same"];
  const facts = [...p.facts].sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status));
  const different = facts.filter((f) => f.status === "different"),
    rest = facts.filter((f) => f.status !== "different");
  const show = (some) =>
    table(
      ["Fact", "What each page says"],
      some.map((f) => [`<strong>${esc(f.fact)}</strong><br>${pill(status[f.status][1], status[f.status][0])}`, f.values.map((v) => `<p>${esc(v.value)}<small>${link(v.url, v.platform + ": " + short(v.url))}</small></p>`).join("")]),
      "facts",
    );
  return `<h2>Consistency</h2>${
    !facts.length
      ? `<p>${esc(p.error || "No facts could be compared.")}</p>`
      : different.length
        ? `<p>Your pages disagree on ${plural(different.length, "fact")}. Check which version is right, then use it everywhere.</p>${show(different)}`
        : "<p>Your pages don’t contradict each other.</p>"
  }${rest.length ? more("rest", `${plural(rest.length, "other fact")} compared`, show(rest)) : ""}`;
}
function presence(p) {
  const first = !p.checked.exa && !p.checked.ai && !p.aiError && !p.exaError;
  const ai = { named: ["Linked in its answer", "good"], opened: ["Opened, not linked", "mid"], found: ["Came up, not opened", "mid"], absent: [p.partial ? "Not opened or linked" : "Didn’t come up", "bad"] };
  const best = (r) => Math.min(...r.ranks.map((x) => x.rank || 99));
  const rows = p.rows.map((r) => [
    `${link(r.link, r.platform)}<small>${esc(short(r.link))}</small>`,
    r.pasted ? "Text pasted, not checked" : r.readable === null ? "Not read yet" : r.readable ? pill("good", "Yes") : pill("bad", "No"),
    !p.checked.exa ? "Not checked" : best(r) < 99 ? pill("good", "#" + best(r)) : pill("bad", "Not in the top 10"),
    r.ai ? pill(ai[r.ai][1], ai[r.ai][0]) : "Not checked",
  ]);
  return `<h2>Where you appear publicly</h2>
    ${first ? `<p>${S.presence.name === S.profile.name && !/\s/.test(p.name) ? "Choose Edit and enter your full name, then search again to check this." : esc(p.error || "Search again to check this.")}</p>` : `<p>Looked up as “${esc(p.name)}”${p.field ? " and “" + esc(p.name + " " + p.field) + "”" : ""} on ${esc(day(p.time))}.</p>`}
    ${table(["Page", "Readable", "Found by name", "AI asked “Who is…?”"], rows)}
    ${[p.aiError, p.exaError].filter(Boolean).map((x) => `<p class="mid">${esc(x)}</p>`).join("")}
    ${p.answer ? more("answer", "What AI says when asked about you", `<div class="pre">${rich(p.answer)}</div>`) : ""}
    ${p.mentions.length ? `<h3>Other pages that mention your name</h3><p>These may be about someone else. Adding one includes it in every check.</p><ul class="mentions">${p.mentions.map((m) => `<li><div>${link(m.url, m.title || short(m.url))}<small>${esc(short(m.url))}${m.ai ? ", linked by the AI" : ""}</small></div><button type="button" data-do="claim" data-url="${esc(m.url)}">This is me</button></li>`).join("")}</ul><p class="error" id="claim-error" role="alert"></p>` : ""}`;
}
const groups = { reach: "Can AI reach it?", who: "Can AI tell who you are?", cite: "Is there something to cite?" };
const source = (x) => (x ? `<small>Source: ${link(x[1], x[0])}</small>` : "");
function setupItem(p) {
  return `<article><h4>${esc(p.title)}</h4>${p.why ? `<p>${esc(p.why)}</p>` : ""}<p><strong>Fix:</strong> ${esc(p.fix)}</p>${p.code ? `<pre tabindex="0">${esc(p.code)}</pre>` : ""}${(p.urls || []).length ? `<small>${p.urls.map((u) => link(u)).join(", ")}</small>` : ""}${source(p.see)}</article>`;
}
function technical() {
  const { problems, passes, optional, once } = S.checks;
  const body = Object.entries(groups)
    .map(([g, title]) => {
      const some = problems.filter((p) => p.group === g);
      return some.length ? `<h3>${title}</h3>${some.map(setupItem).join("")}` : "";
    })
    .join("");
  return fold(
    "technical",
    "Technical setup",
    `${plural(problems.length, "problem")}, ${optional.length} optional`,
    `<div class="stack">${body || "<p>No problems found on the pages that were read.</p>"}
    ${passes.length ? `<p><strong class="good">Working:</strong> ${esc([...new Set(passes)].join(". "))}.</p>` : ""}
    ${optional.length ? `<h3>Optional</h3>${optional.map(setupItem).join("")}` : ""}
    <h3>Do once</h3><p>The app can’t see whether these are done.</p>${once.map((o) => `<article><h4>${esc(o.title)}</h4><p>${esc(o.text)}</p>${source(o.see)}</article>`).join("")}
    <p>You don’t need an llms.txt file, text split into chunks or special wording for AI. ${link("https://developers.google.com/search/docs/appearance/ai-features", "Google says so")}.</p></div>`,
  );
}
function change(run) {
  const a = run.advice,
    top = run.ranked;
  const head = `${top.length ? `<h2>Fix these first</h2><ol class="top">${top.map((t) => `<li>${esc(t.title)}<small>${judged(t)}</small></li>`).join("")}</ol>` : ""}
    ${S.presence ? consistency(S.presence) + presence(S.presence) : "<h2>Consistency and public presence</h2><p>Search again to compare your pages with each other and see where you appear.</p>"}
    <h2>More detail</h2>`;
  if (!a) return `${head}<div>${technical()}</div>${run.legacy ? "<p>Search again to get page edits.</p>" : missingAdvice(run)}`;
  const old = a.edits.some((e) => e.after && !e.rating);
  const edits = a.edits.map(
    (e) =>
      `<article class="${e.done || e.dismissed ? "done" : ""}"><h3>${esc(e.why)}</h3><small>${link(e.url, e.platform + ": " + short(e.url))}, ${esc(e.location)}</small>
      ${e.before ? `<h4>Now</h4><blockquote>${esc(e.before)}</blockquote>` : ""}
      ${e.after ? `<h4>${e.before ? "Change to" : "Add"}</h4><blockquote class="new">${esc(e.after)}</blockquote>` : `<h4>Answer this first</h4><p>${esc(e.question)}</p>`}
      <p>The job asks for: “${esc(e.requirement)}”</p>
      ${e.rating ? reasoning(e) : ""}
      <div class="actions">${e.after ? `<button type="button" data-do="copy" data-id="${e.id}">Copy</button>` : ""}<select class="state" aria-label="Status" data-edit="${e.id}">${Object.entries(choices).map(([k, v]) => `<option value="${k}" ${k === (e.done ? "done" : e.dismissed?.why || "todo") ? "selected" : ""}>${v}${k === "done" && e.done ? " " + esc(day(e.done)) : ""}</option>`).join("")}</select></div></article>`,
  );
  const places = run.places || [];
  const refs = (a.comparisons || []).map(
    (c) =>
      `<article><h3>${esc(c.topic)}</h3><div class="pair"><div><small>${link(c.url, c.name || short(c.url))}</small><blockquote>${esc(c.theirs)}</blockquote></div><div><small>You</small><blockquote>${c.yours ? esc(c.yours) : "Nothing comparable on your pages"}</blockquote></div></div><p>${esc(c.difference)}</p>${c.idea ? `<p><strong>Try:</strong> ${esc(c.idea)}</p>` : ""}</article>`,
  );
  const toMake = a.edits.filter((e) => e.after && !e.done && !e.dismissed).length,
    asks = a.edits.filter((e) => !e.after && !e.done && !e.dismissed).length;
  return `${head}<div>${technical()}
    ${fold("edits", "Page edits", `${plural(toMake, "edit")} to make, ${plural(asks, "question")}`, `<div class="stack"><p>Written by ${esc(label(a.model || run.model))} from the job, your pages and the people who came up.${old ? " These are from before suggestions were rated." : ""}</p>${old ? `<div class="actions"><button type="button" data-do="advise">Write rated suggestions<span class="cost">${price(S.adviceCost, writer())}</span></button></div><p class="error" id="advise-error" role="alert"></p>` : ""}${track()}${edits.join("") || "<p>No edit passed the evidence check.</p>"}</div>`)}
    ${fold("positioning", "Positioning", plural(refs.length, "comparison") + " with people who came up", `<div class="stack">${places.length ? `<h3>Where AI search found the others</h3>${table(["Kind of page", "People", "You"], places.map((p) => [esc(p.place), p.people, p.you ? pill("good", "Came up") : pill("bad", "Didn’t come up")]))}` : ""}
    ${refs.length ? `<h3>How they describe similar work</h3>${refs.join("")}` : "<p>No supported comparison with other people for this search.</p>"}</div>`)}
    ${basis()}</div>`;
}

// What suggestions are based on, in one place.
const basis = () =>
  fold("basis", "What gets checked", "How suggestions are found and judged", `<div class="stack"><ul>
    <li><strong>Evidence:</strong> how your pages compare on the job’s main requirements.</li>
    <li><strong>Words:</strong> phrases the AI searched for and words in the closest Exa headlines.</li>
    <li><strong>Consistency:</strong> names, titles, dates and results that differ between your pages.</li>
    <li><strong>Technical setup:</strong> crawler access, titles, headings, descriptions, structured data, links and GitHub details.</li>
    <li><strong>People who came up:</strong> why the AI picked them and how they describe similar work.</li></ul>
    <p><strong>Priority:</strong> a blocker stops pages being read or makes them contradict each other. A gap is a requirement your pages show weakly. Hard to find means the evidence isn’t on that page. Polish is the rest.</p>
    <p><strong>Confidence:</strong> high means the edit is true, needed and better. It doesn’t predict a higher ranking. ${link("https://github.com/daynkng/job-search-aeo#how-suggestions-are-judged", "Full checklist")}</p></div>`);
const track = () => {
  const said = S.record.map((x) => `${x.used} of ${x.of} ${confidences[x.confidence].split(" ")[0].toLowerCase()}`);
  return said.length ? `<p>You’ve used ${list(said)}-confidence edits you decided on.</p>` : "";
};

/* Page */
const tabs = [
  ["ai", "AI search", aiTab],
  ["exa", "Exa people search", exaTab],
  ["change", "What to change", change],
];
function render() {
  const run = S.job && current();
  let body = "";
  if (!run && S.job && S.runs.length)
    body = `<section id="finding"><h2 class="big">Ready for a new search</h2><p class="lead">Your saved result used the old three queries, so it isn’t shown here.</p><div class="actions"><button type="button" data-do="old">Open the old result</button></div></section>`;
  if (run) {
    const o = run.overview;
    body = `<section id="finding">${run.jd !== S.job.jd ? `<p>For an earlier job: ${esc(jobName(run))}</p>` : ""}<h2 class="big">${esc(o.headline)}</h2>
      ${o.suggests || o.detail ? `<p class="lead">${esc(o.suggests || o.detail)}</p>` : ""}</section>
      ${cards(run)}
      <div class="sheet ${tab}"><div role="tablist" aria-label="Details">${tabs.map(([id, t]) => `<button type="button" role="tab" id="tab-${id}" class="${id}" aria-controls="panel" aria-selected="${id === tab}" tabindex="${id === tab ? 0 : -1}" data-tab="${id}">${t}</button>`).join("")}</div>
      <section id="panel" role="tabpanel" aria-labelledby="tab-${tab}">${tabs.find(([id]) => id === tab)[2](run)}</section></div>`;
  }
  main.innerHTML = setup() + body;
}

/* Settings */
function keyField(name, title, saved, note = "") {
  return `<label>${title}${note ? `<small>${note}</small>` : ""}<input type="password" name="${name}" autocomplete="off" placeholder="${saved ? "Saved. Paste a new key to replace it." : "Paste your key"}"></label>`;
}
const states = {
  ready: ["Ready", "good"],
  key: ["Using an API key", "mid"],
  out: ["Not signed in", "mid"],
  missing: ["Not installed", "mid"],
};
// Signing in happens in the provider's own tool, never here.
const planRows = () =>
  Object.values(S.plans)
    .map((p) => {
      const [text, tone] = states[p.state] || states.missing;
      const next =
        p.state === "ready"
          ? `Through ${p.tool} on this computer.`
          : p.state === "missing"
            ? `Install ${link(p.install, p.tool)}, then run <code>${p.login}</code> in Terminal.`
            : `Run <code>${p.login}</code> in Terminal and sign in with your plan.`;
      return `<li><strong>${p.plan}</strong>${pill(tone, text)}<small>${next}</small></li>`;
    })
    .join("");
function modelOptions(chosen) {
  const group = (title, some, off) =>
    `<optgroup label="${title}">${some.map((m) => `<option value="${m.id}" ${m.id === chosen ? "selected" : ""} ${off && m.id !== chosen ? "disabled" : ""}>${esc(m.label)}</option>`).join("")}</optgroup>`;
  return (
    Object.entries(S.plans)
      .map(([type, p]) =>
        group(p.plan + (p.state === "ready" ? "" : " (not ready)"), S.models.filter((m) => m.plan && m.type === type), p.state !== "ready"),
      )
      .join("") + group("API key", S.models.filter((m) => !m.plan))
  );
}
function openSettings(note = "") {
  dialog.innerHTML = `<form id="settings"><h2 id="settings-title">Settings</h2>${note ? `<p>${esc(note)}</p>` : ""}
    <label>Search model<small>Answers whether AI finds and picks you.</small><select name="model">${modelOptions(S.model)}</select></label>
    <label>Suggestions model<small>Compares you with others and writes the edits.</small><select name="adviceModel"><option value="">Same as search</option>${modelOptions(S.adviceModel)}</select></label>
    <div id="key"></div>
    <fieldset><legend>Subscriptions</legend><ul class="plans">${planRows()}</ul>
    <small>For your own use. Searches count toward your plan’s limits, and never fall back to an API key. Each provider’s terms apply.</small>
    <button type="button" data-do="plans">Check again</button></fieldset>
    ${keyField("exa", "Exa key (optional)", S.keys.exa, "Powers Exa people search and reads your LinkedIn profile. Not part of either plan.")}
    <label>Monthly spending limit in dollars<input name="limit" type="number" min="0" max="1000" step="1" required value="${S.limit}"><small>About $${S.spent.toFixed(2)} set aside this month for API keys and Exa. This is an estimate, not a bill.</small></label>
    <p>Keys and results are stored unencrypted on this computer.</p>
    <p class="error" role="alert"></p>
    <div class="actions"><button class="primary">Save</button><button type="button" data-do="close">Cancel</button><button type="button" class="danger" data-do="erase">Delete all data</button></div></form>`;
  showKey();
  if (!dialog.open) dialog.showModal();
}
// One key field for each provider used with a key.
function showKey() {
  const field = (n) => dialog.querySelector(`[name=${n}]`).value;
  const search = field("model");
  const used = [
    ...new Set([search, field("adviceModel") || search].filter((id) => !planOf(id)).map(typeOf)),
  ];
  const shows =
    typeOf(search) === "claude"
      ? "Claude shows the pages it found and opened, and often a summary of its reasoning."
      : planOf(search)
        ? "Codex shows searches, pages found and pages opened. It often leaves out its reasoning summary."
        : "OpenAI shows searches, pages found and pages opened. It often leaves out its reasoning summary.";
  $("#key").innerHTML =
    used.map((t) => keyField(t, S.providers[t] + " key", S.keys[t])).join("") + `<small>${shows}</small>`;
}
// Keeps what was chosen or typed but not saved yet.
async function checkPlans() {
  const typed = Object.fromEntries(new FormData($("#settings")));
  const error = await send({ op: "plans" });
  openSettings();
  const fill = () => {
    for (const [k, v] of Object.entries(typed)) {
      const at = dialog.querySelector(`[name="${k}"]`);
      if (at) at.value = v;
    }
  };
  fill();
  showKey(); // the key fields depend on the models chosen
  fill();
  if (error) fail(dialog.querySelector(".error"), error);
  $("[data-do=plans]").focus();
}

/* Requests */
function say(text, sticky) {
  clearTimeout(timer);
  status.hidden = !text;
  status.textContent = text;
  if (text && !sticky) timer = setTimeout(() => (status.hidden = true), 4000);
}
// Returns an error message, or an empty string when it worked.
async function send(data, message) {
  if (busy) return "Still working on the last request.";
  busy = true;
  const locked = [
    ...document.querySelectorAll("button:not([role=tab]),input,select,textarea"),
  ].filter((x) => !x.disabled);
  locked.forEach((x) => (x.disabled = true));
  if (message) say(message, true);
  try {
    const r = await fetch("/api", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(data),
    });
    const body = await r.json();
    if (!r.ok) return body.error || "Something went wrong. Try again.";
    S = body;
    return "";
  } catch {
    return "The app isn’t running. Start it again and retry.";
  } finally {
    say("");
    busy = false;
    locked.forEach((x) => (x.disabled = false));
  }
}
const typeOf = (id) => S.models.find((m) => m.id === id).type;
const ready = (id) => (planOf(id) ? planOf(id).state === "ready" : S.keys[typeOf(id)]);
const hasKeys = () => ready(S.model) && ready(writer());
const fail = (at, text) => (at ? (at.textContent = text) : say(text));
function needKey(next) {
  if (hasKeys()) return false;
  openSettings("Choose a subscription or add an API key to continue.");
  pending = next;
  return true;
}
// Old copies of the user's pages are replaced when the app opens.
async function refresh() {
  const error = await send({ op: "refresh" }, "Reading your pages again.");
  if (error) return say(error);
  if (!editing) render();
}
async function search(only) {
  if (needKey(() => search(only))) return;
  const error = await send(
    { op: "search", only },
    `Searching the web and reading your pages. This takes ${planOf(S.model) ? "three to four minutes" : "a minute or two"}.`,
  );
  if (error) return fail($("#run-error") || $(".setup .error"), error);
  shown = "";
  tab = "ai";
  render();
  await advise(current().id);
}
async function quick() {
  const error = await send({ op: "quick" }, "Checking Exa’s people search. This takes a few seconds.");
  if (error) return fail($("#run-error") || $(".setup .error"), error);
  // The new positions belong to the latest result for this job.
  shown = "";
  tab = "exa";
  render();
}
async function advise(run) {
  const error = await send(
    { op: "advise", run },
    "Comparing you with the people who came up. This takes a minute or two.",
  );
  if (error) tab = "change";
  render();
  if (error) fail($("#advise-error"), error);
}

document.addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = e.target,
    values = Object.fromEntries(new FormData(form)),
    at = form.querySelector(".error");
  at.textContent = "";
  if (form.id === "settings") {
    const error = await send({ op: "settings", ...values });
    if (error) return fail(at, error);
    const next = pending;
    pending = null;
    dialog.close();
    render();
    if (next && hasKeys()) next();
    return;
  }
  if (needKey(() => $("#profile")?.requestSubmit())) return;
  const pasted = {};
  for (const [k, v] of Object.entries(values))
    if (k.startsWith("paste:")) pasted[k.slice(6)] = v;
  const { name, website, links, jd, title, company, level } = values;
  const error = await send(
    { op: "save", name, website, links, jd, title, company, level, pasted },
    "Reading your pages and the job description.",
  );
  if (error) return fail(at, error);
  draft = {};
  editing = false;
  render();
  window.scrollTo(0, 0);
});
document.addEventListener("input", (e) => {
  if (e.target.name && main.contains(e.target))
    draft[e.target.name] = e.target.value;
});
document.addEventListener("change", async (e) => {
  if (e.target.id === "run") {
    shown = e.target.value;
    render();
    $("#run").focus();
  } else if (/^(model|adviceModel)$/.test(e.target.name)) showKey();
  else if (e.target.dataset.edit) {
    const edit = e.target.dataset.edit;
    const error = await send({
      op: "done",
      run: current().id,
      edit,
      status: e.target.value,
    });
    render();
    if (error) say(error);
    $(`[data-edit="${edit}"]`)?.focus();
  }
});
// "toggle" doesn't bubble, so it is caught on the way down.
document.addEventListener(
  "toggle",
  (e) => {
    const id = e.target.dataset?.fold;
    if (id) open[e.target.open ? "add" : "delete"](id);
  },
  true,
);
function openTab(id) {
  tab = id;
  render();
  $("#tab-" + id).focus();
}
document.addEventListener("keydown", (e) => {
  if (!e.target.dataset?.tab || !/^Arrow(Left|Right)$/.test(e.key) || busy)
    return;
  const i = tabs.findIndex(([id]) => id === tab);
  const step = e.key === "ArrowRight" ? 1 : tabs.length - 1;
  openTab(tabs[(i + step) % tabs.length][0]);
});
document.addEventListener("click", async (e) => {
  const chosen = e.target.closest("[data-tab]");
  if (chosen && !busy) return openTab(chosen.dataset.tab);
  const at = e.target.closest("[data-do]");
  if (!at || busy) return;
  const act = at.dataset.do;
  if (act === "edit" || act === "cancel") {
    editing = act === "edit";
    draft = {};
    render();
    if (editing) $("[name=name]").focus();
  }
  if (act === "old") {
    shown = S.runs.at(-1).id;
    render();
  }
  if (act === "search") search();
  if (act === "search-ai") search("ai");
  if (act === "exa-key") openSettings();
  if (act === "plans") checkPlans();
  if (act === "quick") quick();
  if (act === "advise") advise(current().id);
  if (act === "close") {
    pending = null;
    dialog.close();
  }
  if (act === "claim") {
    const error = await send({ op: "claim", url: at.dataset.url }, "Adding and reading that page.");
    render();
    if (error) fail($("#claim-error"), error);
    else say("Added to your profiles");
  }
  if (act === "copy") {
    const text = current().advice.edits.find((x) => x.id === at.dataset.id).after;
    try {
      await navigator.clipboard.writeText(text);
      say("Copied");
    } catch {
      say("Select the text and copy it.");
    }
  }
  if (
    act === "erase" &&
    confirm(
      "Delete your profile, job, results and saved keys, including data from earlier versions of this app? This can’t be undone.",
    )
  ) {
    const error = await send({ op: "erase" });
    if (error) return fail(dialog.querySelector(".error"), error);
    draft = {};
    shown = "";
    tab = "ai";
    editing = false;
    dialog.close();
    render();
  }
});
$("#open-settings").addEventListener("click", () => busy || openSettings());
dialog.addEventListener("cancel", (e) => {
  if (busy) e.preventDefault();
  else pending = null;
});
fetch("/api")
  .then((r) => r.json())
  .then((x) => {
    S = x;
    render();
    if (S.stale) refresh();
  })
  .catch(() => (main.textContent = "Start the app again, then reload this page."));
