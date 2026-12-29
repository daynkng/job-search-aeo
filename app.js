const $ = (q) => document.querySelector(q),
  main = $("main"),
  dialog = $("dialog"),
  status = $("#status");
let S,
  open = new Set(), // sections the user has opened
  editing = false,
  shown = "", // selected run, empty for the latest
  tab = "result",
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
const label = (id) =>
  (S.models.find((m) => m.id === id)?.label || id).replace(/ \(.*/, "");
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
    : `<div class="table"><table><thead><tr><th>LinkedIn section</th><th>Exa’s copy${x.date ? " from " + day(x.date) : ""}</th></tr></thead><tbody>${x.sections.map((s) => `<tr><td>${s.name}</td><td class="${parts[s.state][1]}">${parts[s.state][0]}</td></tr>`).join("")}</tbody></table></div><p>This is one copy that search tools may use. A missing section can still be on your live profile.</p>`;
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
      <div class="actions"><button type="button" data-do="edit">Edit</button><button type="button" class="primary" data-do="search">${current() ? "Search again" : "Search"}</button></div></div>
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
      <h3>Each search asks two things, in separate sessions</h3><ol><li>The full job description, as you pasted it.</li><li>“Who would be a good candidate for the ${esc(S.job.title)} role${S.job.company ? " at " + esc(S.job.company) : ""}?”</li></ol>
      <p>Your name and links are never sent with these. A separate search looks you up by name, when your pages change or after a week.${S.keys.exa ? " The job description also goes to Exa’s people search, without the company’s name." : " Add an Exa key in Settings to also search people and read LinkedIn."}</p>
      ${S.job.level ? `<p>The AI is told to match this level: ${esc(S.job.level)}. Change it under Edit.</p>` : ""}
      <p>${esc(label(S.model))} searches and ${esc(label(writer()))} writes the comparison and suggestions, up to about $${S.cost.toFixed(2)} in total.</p></details>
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
  return `<section class="setup"><h2>Your profile and the job</h2><form id="profile">
    <div class="pair"><label>Your full name<input name="name" required autocomplete="name" value="${esc(typed("name", S.profile.name))}"></label>
    <label>Your website<input name="website" required inputmode="url" autocapitalize="off" spellcheck="false" placeholder="yourname.com" value="${esc(typed("website", site))}"></label></div>
    <label>LinkedIn and other profiles, one per line<textarea name="links" rows="2" spellcheck="false" placeholder="linkedin.com/in/yourname">${esc(typed("links", others.join("\n")))}</textarea></label>
    ${paste}
    <label>Job description<textarea name="jd" required rows="8" placeholder="Paste the text or a link to the posting">${esc(typed("jd", S.job?.jd))}</textarea></label>
    ${S.job?.known ? `<div class="pair"><label>Role<input name="title" value="${esc(typed("title", S.job.title))}"></label><label>Company<input name="company" value="${esc(typed("company", S.job.company))}"></label></div><label>Level<small>The AI is told to look for people at this level.</small><input name="level" value="${esc(typed("level", S.job.level))}" placeholder="Early career, 2 to 5 years"></label>` : ""}
    <div class="actions"><button class="primary">Save</button>${S.job ? '<button type="button" data-do="cancel">Cancel</button>' : ""}</div>
    <p class="error" role="alert"></p></form></section>`;
}

/* Result */
const kinds = {
  full: "Full job description",
  broad: "Broad question",
  query: "Recruiter query",
};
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
  ({
    recommended: s.reason,
    left: s.reason,
    cited: "It used one of your pages as a source without naming you as a candidate.",
    opened: "It read one of your pages and didn’t mention you.",
    found: "One of your pages was in its search results.",
    unclear:
      "It named you without linking to your pages, so it may be someone else.",
    absent: "None of your pages appeared in anything it searched, opened or cited.",
    failed: s.reason,
  })[s.stage];
function since(now, before) {
  if (!before || before.stage === "failed" || now.stage === "failed") return "";
  const same =
    before.stage === now.stage && before.position === now.position;
  return same
    ? "Same as last time."
    : "Last time: " +
        stages[before.stage][0].toLowerCase() +
        (before.position ? " #" + before.position : "") +
        ".";
}
// The most useful fix of each kind, before a second of the same kind.
function fixes(run) {
  const kinds = [
    (S.presence?.facts || []).filter((f) => f.status === "different").map((f) => "Your pages disagree on: " + f.fact),
    S.checks.problems.map((p) => p.title),
    (run.advice?.edits || []).filter((x) => x.after && !x.done).map((x) => x.platform + ": " + x.why),
  ];
  return [0, 1, 2].flatMap((i) => kinds.map((k) => k[i])).filter(Boolean).slice(0, 3);
}
const rich = (text) =>
  esc(text)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/^#+ (.+)$/gm, "<strong>$1</strong>");
function result(run) {
  const o = run.overview,
    x = o.exa;
  const rows = run.searches.map((s, i) => [
    kinds[s.kind],
    s.stage,
    explain(s),
    s.position,
    since(s, run.previous?.stages[i]),
  ]);
  const exa = !x
    ? ""
    : `<li><h3>Exa people search</h3><strong class="${x.rank ? "good" : x.error ? "mid" : "bad"}">${x.error ? "Failed" : x.rank ? "#" + x.rank + " of " + x.total : "Not found"}</strong><p>${
        x.error
          ? esc(x.error)
          : (x.rank
              ? "Your profile matched the job description."
              : `You weren’t among the ${x.total} closest profiles.`) +
            (x.namesakes.length ? " Someone else with your name was." : "") +
            (run.previous && run.previous.rank !== x.rank
              ? " Last time: " + (run.previous.rank ? "#" + run.previous.rank : "not found") + "."
              : "")
      }</p></li>`;
  const f = run.fit;
  const top = run.looked.words[0];
  const hint =
    run.looked.checked && top?.times > 2 && !top.on.length && run.searches.every((s) => ["absent", "failed"].includes(s.stage))
      ? `<p>The phrase it searched for most, <strong>“${esc(top.phrase)}”</strong>, isn’t on your pages. This may be part of why.</p>`
      : "";
  return `<ul class="reach">${rows.map(([k, s, why, pos, last]) => `<li><h3>${k}</h3><strong class="${stages[s][1]}">${stages[s][0]}${pos ? " #" + pos : ""}</strong><p>${esc(why)} ${esc(last)}</p></li>`).join("")}${exa}</ul>${hint}
    ${
      f
        ? `<h2>How your pages compare for this job</h2><p>${esc(f.strongest)} ${esc(f.missing)}</p>
      <div class="table"><table><thead><tr><th>The job asks for</th><th>You</th><th>Others with strong evidence</th></tr></thead><tbody>${f.requirements
        .map(
          (r) =>
            `<tr><td>${esc(r.requirement)}</td><td class="${{ strong: "good", partial: "mid", none: "bad" }[r.you]}">${{ strong: "Strong", partial: "Partial", none: "Not shown" }[r.you]}</td><td>${r.others} of ${f.total - 1}</td></tr>`,
        )
        .join("")}</tbody></table></div>`
        : ""
    }
    ${missingAdvice(run)}`;
}
const missingAdvice = (run) =>
  run.advice || run.legacy
    ? ""
    : `<div class="actions"><button type="button" class="primary" data-do="advise">Compare and write suggestions</button></div><p class="error" role="alert"></p>`;

/* What happened */
const list = (names, max = 4) =>
  names.length > max
    ? names.slice(0, max - 1).join(", ") + " and " + (names.length - max + 1) + " others"
    : names.length > 1
      ? names.slice(0, -1).join(", ") + " and " + names.at(-1)
      : names[0] || "";
const inSearch = { full: "Full description", broad: "Broad question", query: "Search" };
const queriesIn = (s) => (s.steps || []).reduce((n, x) => n + (x.type === "search" ? x.queries.length : 0), 0);

function lookedFor(run) {
  const l = run.looked;
  const flow = run.searches.map((s) => {
    if (s.error) return `<li><h3>${kinds[s.kind]}</h3><p class="mid">${esc(s.error)}</p></li>`;
    const named = run.everyone.flatMap((p) => p.where.filter((w) => w.search === s.kind));
    const picked = named.filter((w) => w.stage === "recommended").length;
    return `<li><h3>${kinds[s.kind]}</h3><ol class="flow"><li><strong>${queriesIn(s)}</strong> searches</li><li><strong>${(s.found || []).length}</strong> pages found</li><li><strong>${named.length}</strong> people considered</li><li><strong>${picked}</strong> recommended</li></ol><p>You: <strong class="${stages[s.stage][1]}">${stages[s.stage][0].toLowerCase()}</strong></p></li>`;
  });
  const missing = l.words.filter((w) => !w.on.length);
  const row = (w) =>
    `<tr><td>“${esc(w.phrase)}”</td><td>${w.times}</td><td class="${w.on.length ? "good" : l.checked ? "bad" : ""}">${w.on.length ? "Yes: " + esc(list(w.on)) : l.checked ? "No" : "Not checked"}</td></tr>`;
  const table = (words) =>
    `<div class="table"><table class="words"><thead><tr><th>It searched for</th><th>Times</th><th>On your pages</th></tr></thead><tbody>${words.map(row).join("")}</tbody></table></div>`;
  return `<h2>What it looked for</h2><ul class="flows">${run.legacy ? "" : flow.join("")}</ul>
    ${
      l.words.length
        ? `<p>${l.total} of its ${run.searches.reduce((n, s) => n + (s.error ? 0 : queriesIn(s)), 0)} searches explored. The rest checked people by name. ${l.quoted ? "These are the phrases it put in quotes." : "These are the phrases it repeated."}${missing.length && l.checked ? " Ones missing from your pages may be part of why you didn’t come up more. Add one only if it’s true of you." : ""}</p>
      ${table(l.words.slice(0, 6))}${l.words.length > 6 ? `<details><summary>${plural(l.words.length - 6, "more phrase")}</summary>${table(l.words.slice(6))}</details>` : ""}${l.later ? "<p><small>Compared with your pages as they are now, not when this search ran.</small></p>" : ""}`
        : "<p>The provider didn’t report enough search terms to compare.</p>"
    }
    ${l.sites.length ? `<p><strong>Sites it searched directly:</strong> ${l.sites.map((x) => esc(x.host) + (x.you ? ' <span class="good">(you have a page here)</span>' : "")).join(", ")}.</p>` : ""}
    ${l.called.length ? `<p><strong>Companies and names it searched for:</strong> ${esc(l.called.join(", "))}.</p>` : ""}`;
}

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
function people(run) {
  const ai = (p) => p.where.filter((w) => w.search !== "exa");
  const picks = (p) => ai(p).filter((w) => w.stage === "recommended").length;
  const label = (w, p) =>
    (run.advice?.labels || []).find((x) => x.search === w.search && x.name === p.name)?.kind;
  const others = run.everyone.filter((p) => !p.you);
  const person = (p) =>
    `<li><h4>${p.links[0] ? link(p.links[0], p.name) : esc(p.name)}</h4><small>${[p.source && "Found on: " + esc(p.source), p.insider && "Already at " + esc(run.company), ...p.where.filter((w) => w.search === "exa").map((w) => "Exa #" + w.position)].filter(Boolean).join(". ")}</small>
      ${ai(p)
        .map((w) => {
          // Nearly everyone recommended has relevant work, so it says little.
          const k = w.stage === "left" && label(w, p);
          return `<div class="said"><p><strong class="${w.stage === "recommended" ? "good" : "bad"}">${w.stage === "recommended" ? "Recommended" + (w.position ? " #" + w.position : "") : "Left out"}</strong>, ${inSearch[w.search].toLowerCase()}${k ? `. <strong>${why[k]}</strong>` : ""}</p>${w.reason ? `<p>${esc(w.reason)}</p>` : ""}${run.legacy ? "" : `<small>${path(w, run.searches.find((s) => s.kind === w.search))}</small>`}</div>`;
        })
        .join("")}</li>`;
  const group = (title, list) =>
    list.length ? `<h3>${title} (${list.length})</h3><ul class="found">${list.slice(0, 4).map(person).join("")}</ul>${list.length > 4 ? `<details><summary>${list.length - 4} more</summary><ul class="found">${list.slice(4).map(person).join("")}</ul></details>` : ""}` : "";
  const known = others.filter((p) => ai(p).length);
  const tally = (stage) => {
    const n = {};
    for (const p of known)
      for (const w of ai(p).filter((w) => w.stage === stage)) {
        const k = label(w, p);
        if (k) n[k] = (n[k] || 0) + 1;
      }
    return Object.entries(n).sort((a, b) => b[1] - a[1]).map(([k, c]) => c + " for " + why[k].toLowerCase());
  };
  const out = tally("left");
  const x = run.overview.exa;
  const me = [
    ...run.searches.map((s) => `${inSearch[s.kind]}: <strong class="${stages[s.stage][1]}">${stages[s.stage][0].toLowerCase()}</strong>${s.reason ? ". " + esc(s.reason) : ""}`),
    x && !x.error && `Exa people search: <strong class="${x.rank ? "good" : "bad"}">${x.rank ? "#" + x.rank : "not in the top " + x.total}</strong>`,
  ].filter(Boolean);
  const exa = others.filter((p) => !ai(p).length && !p.insider);
  const inside = others.filter((p) => !ai(p).length && p.insider).length;
  return `<h2>Who came up</h2><p>Reasons are what the AI said about its choices. Neither OpenAI nor Claude shares its ranking scores.</p>
    ${out.length ? `<p class="lead">Left out: ${esc(list(out))}.</p>` : ""}
    <div class="me"><h4>You</h4>${me.map((m) => `<p>${m}</p>`).join("")}</div>
    ${group(run.legacy ? "Recommended more than once" : "Recommended by both searches", known.filter((p) => picks(p) > 1))}
    ${!run.legacy && known.length && run.searches.every((s) => !s.error) && !known.some((p) => picks(p) > 1) ? "<p>The two searches agreed on no one. How the question is asked changes who comes up.</p>" : ""}
    ${group("Recommended by one search", known.filter((p) => picks(p) === 1))}
    ${group("Considered, left out", known.filter((p) => !picks(p)))}
    ${known.length ? "" : "<p>The AI named no one with a link.</p>"}
    ${
      run.exaResults.length
        ? `<details><summary>${exa.length ? `Only in Exa’s top 10 (${exa.length})` : "Exa people search"}</summary>${exa.length ? `<ul>${exa.map((p) => `<li>#${p.where[0].position} ${p.links[0] ? link(p.links[0], p.name) : esc(p.name)}${p.headline ? ", " + esc(p.headline) : ""}</li>`).join("")}</ul>` : ""}
      ${inside ? `<p>Not shown: ${plural(inside, "person", "people")} who already work at ${esc(run.company)}.</p>` : ""}
      ${run.exaResults.length > 10 ? `<details><summary>All ${run.exaResults.length} people from Exa</summary><ol>${run.exaResults.map((r) => `<li>${link(r.url, r.title)}${r.headline ? ", " + esc(r.headline) : ""}</li>`).join("")}</ol></details>` : ""}</details>`
        : ""
    }`;
}

function timeline(s) {
  if (s.error) return `<p>${esc(s.error)}</p>`;
  const mine = (u) =>
    s.mine.includes(u) ? ' <strong class="good">You</strong>' : "";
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
  const thought = s.steps.some((x) => x.type === "thought");
  return `${s.stage === "unclear" && s.others?.length ? `<p>It linked your name to ${s.others.map((u) => link(u)).join(", ")}. If that’s you, add it to your profiles.</p>` : ""}
    <ol class="steps">${steps.join("")}</ol>
    ${thought || s.kind === "query" ? "" : "<p>The provider returned no reasoning summary for this search.</p>"}
    <details><summary>Full answer</summary><div class="pre">${rich(s.text)}</div></details>`;
}
function searched(s) {
  const modes = (m) => (s.journey || []).filter((x) => x.mode === m).length;
  const opened = (s.steps || []).filter((x) => x.type === "open" && x.ok).length;
  const note = s.error
    ? ""
    : `${plural(modes("explore") + modes("both") + modes("check"), "search step")}, ${modes("check") + modes("both")} of them checking people by name. ${plural(opened, "page")} opened`;
  return fold("search-" + s.kind + s.prompt.length, kinds[s.kind], note, `${s.kind === "query" ? `<p>“${esc(s.prompt)}”</p>` : ""}${timeline(s)}`, `<strong class="${stages[s.stage][1]}">${stages[s.stage][0]}</strong>`);
}
const happened = (run) => `${lookedFor(run)}${people(run)}
    <h2>How it searched</h2><p>Each step can run several searches at once. The provider reports their pages together, so the app can tell which step found someone, but not which search.</p>
    <div>${run.searches.map(searched).join("")}</div>`;

/* What to change */
function consistency(p) {
  const status = { different: ["Different", "bad"], same: ["Same", "good"], one: ["Only on one page", "mid"] };
  const order = ["different", "one", "same"];
  const facts = [...p.facts].sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status));
  const different = facts.filter((f) => f.status === "different");
  const row = (f) =>
    `<tr><td><strong>${esc(f.fact)}</strong><small class="${status[f.status][1]}">${status[f.status][0]}</small></td><td>${f.values.map((v) => `<p>${esc(v.value)}<small>${link(v.url, v.platform + ": " + short(v.url))}</small></p>`).join("")}</td></tr>`;
  const table = (list) =>
    `<div class="table"><table class="facts"><thead><tr><th>Fact</th><th>What each page says</th></tr></thead><tbody>${list.map(row).join("")}</tbody></table></div>`;
  const rest = facts.filter((f) => f.status !== "different");
  return `<h2 id="facts">Consistency</h2>${
    !facts.length
      ? `<p>${esc(p.error || "No facts could be compared.")}</p>`
      : different.length
        ? `<p>Your pages disagree on ${plural(different.length, "fact")}. Check which version is right, then use it everywhere.</p>${table(different)}`
        : "<p>Your pages don’t contradict each other.</p>"
  }${rest.length ? `<details data-fold="rest" ${open.has("rest") ? "open" : ""}><summary>${plural(rest.length, "other fact")} compared</summary>${table(rest)}</details>` : ""}`;
}
function presence(p) {
  const first = !p.checked.exa && !p.checked.ai && !p.aiError && !p.exaError;
  const ai = { named: ["Linked in its answer", "good"], opened: ["Opened, not linked", "mid"], found: ["Came up, not opened", "mid"], absent: ["Didn’t come up", "bad"] };
  const best = (r) => Math.min(...r.ranks.map((x) => x.rank || 99));
  const rows = p.rows.map(
    (r) =>
      `<tr><td>${link(r.link, r.platform)}<small>${esc(short(r.link))}</small></td>
      <td class="${r.readable === null || r.pasted ? "" : r.readable ? "good" : "bad"}">${r.pasted ? "Text pasted, not checked" : r.readable === null ? "Not read yet" : r.readable ? "Yes" : "No"}</td>
      <td class="${!p.checked.exa ? "" : best(r) < 99 ? "good" : "bad"}">${!p.checked.exa ? "Not checked" : best(r) < 99 ? "#" + best(r) : "Not in the top 10"}</td>
      <td class="${r.ai ? ai[r.ai][1] : ""}">${r.ai ? ai[r.ai][0] : "Not checked"}</td></tr>`,
  );
  return `<h2 id="presence">Where you appear publicly</h2>
    ${first ? `<p>${S.presence.name === S.profile.name && !/\s/.test(p.name) ? "Choose Edit and enter your full name, then search again to check this." : esc(p.error || "Search again to check this.")}</p>` : `<p>Looked up as “${esc(p.name)}”${p.field ? " and “" + esc(p.name + " " + p.field) + "”" : ""} on ${esc(day(p.time))}. This is separate from the job searches, which never see your name.</p>`}
    <div class="table"><table class="wide"><thead><tr><th>Page</th><th>Readable</th><th>Found by name</th><th>AI asked “Who is…?”</th></tr></thead><tbody>${rows.join("")}</tbody></table></div>
    ${[p.aiError, p.exaError].filter(Boolean).map((x) => `<p class="mid">${esc(x)}</p>`).join("")}
    ${p.answer ? `<details data-fold="answer" ${open.has("answer") ? "open" : ""}><summary>What AI says when asked about you</summary><div class="pre">${rich(p.answer)}</div></details>` : ""}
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
      const list = problems.filter((p) => p.group === g);
      return list.length ? `<h3>${title}</h3>${list.map(setupItem).join("")}` : "";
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
    top = fixes(run);
  const head = `${top.length ? `<h2>Fix these first</h2><ol class="top">${top.map((t) => `<li>${esc(t)}</li>`).join("")}</ol>` : ""}
    ${S.presence ? consistency(S.presence) + presence(S.presence) : "<h2>Consistency and public presence</h2><p>Search again to compare your pages with each other and see where you appear.</p>"}
    <h2>More detail</h2>`;
  if (!a) return `${head}<div>${technical()}</div>${run.legacy ? "<p>Search again to get page edits.</p>" : missingAdvice(run)}`;
  const edits = a.edits.map(
    (e) =>
      `<article class="${e.done ? "done" : ""}"><h3>${esc(e.why)}</h3><small>${link(e.url, e.platform + ": " + short(e.url))}, ${esc(e.location)}</small>
      ${e.before ? `<h4>Now</h4><blockquote>${esc(e.before)}</blockquote>` : ""}
      ${e.after ? `<h4>${e.before ? "Change to" : "Add"}</h4><blockquote class="new">${esc(e.after)}</blockquote>` : `<h4>Answer this first</h4><p>${esc(e.question)}</p>`}
      <p>The job asks for: “${esc(e.requirement)}”</p>
      <div class="actions">${e.after ? `<button type="button" data-do="copy" data-id="${e.id}">Copy</button>` : ""}<label class="check"><input type="checkbox" data-done="${e.id}" ${e.done ? "checked" : ""}> Done${e.done ? " " + esc(day(e.done)) : ""}</label></div></article>`,
  );
  const places = run.places || [];
  const refs = (a.comparisons || []).map(
    (c) =>
      `<article><h3>${esc(c.topic)}</h3><div class="pair"><div><small>${link(c.url, c.name || short(c.url))}</small><blockquote>${esc(c.theirs)}</blockquote></div><div><small>You</small><blockquote>${c.yours ? esc(c.yours) : "Nothing comparable on your pages"}</blockquote></div></div><p>${esc(c.difference)}</p>${c.idea ? `<p><strong>Try:</strong> ${esc(c.idea)}</p>` : ""}</article>`,
  );
  const toMake = a.edits.filter((e) => e.after && !e.done).length,
    asks = a.edits.filter((e) => !e.after && !e.done).length;
  return `${head}<div>${technical()}
    ${fold("edits", "Page edits", `${plural(toMake, "edit")} to make, ${plural(asks, "question")}`, `<div class="stack"><p>Written by ${esc(label(a.model || run.model))} from the job, your pages and the people who came up. It then checks each edit against your own words a second time.</p>${edits.join("") || "<p>No edit passed the evidence check.</p>"}</div>`)}
    ${fold("positioning", "Positioning", plural(refs.length, "comparison") + " with people who came up", `<div class="stack">${places.length ? `<h3>Where AI search found the others</h3><div class="table"><table><thead><tr><th>Kind of page</th><th>People</th><th>You</th></tr></thead><tbody>${places.map((p) => `<tr><td>${esc(p.place)}</td><td>${p.people}</td><td class="${p.you ? "good" : "bad"}">${p.you ? "Came up" : "Didn’t come up"}</td></tr>`).join("")}</tbody></table></div>` : ""}
    ${refs.length ? `<h3>How they describe similar work</h3>${refs.join("")}` : "<p>No supported comparison with other people for this search.</p>"}</div>`)}</div>`;
}

/* Page */
const tabs = [
  ["result", "Result", result],
  ["happened", "What happened", happened],
  ["change", "What to change", change],
];
function render() {
  const run = S.job && current();
  let body = "";
  if (!run && S.job && S.runs.length)
    body = `<section id="finding"><h2 class="big">Ready for a new search</h2><p class="lead">Your saved result used the old three queries, so it isn’t shown here. Choose Search to run the new version.</p><div class="actions"><button type="button" data-do="old">Open the old result</button></div></section>`;
  if (run) {
    const o = run.overview;
    const picker =
      S.runs.length > 1
        ? `<label class="when">Search from<select id="run">${S.runs
            .map(
              (x) =>
                `<option value="${x.id}" ${x === run ? "selected" : ""}>${esc(when(x.time) + ", " + label(x.model) + (x.legacy ? ", old version" : ""))}</option>`,
            )
            .reverse()
            .join("")}</select></label>`
        : `<p>${esc(when(run.time) + ", " + label(run.model))}</p>`;
    body = `<section id="finding">${picker}${run.jd !== S.job.jd ? `<p>For an earlier job: ${esc(jobName(run))}</p>` : ""}<h2 class="big">${esc(o.headline)}</h2>${o.detail ? `<p class="lead">${esc(o.detail)}</p>` : ""}</section>
      <div role="tablist" aria-label="Details">${tabs.map(([id, t]) => `<button type="button" role="tab" id="tab-${id}" aria-controls="panel" aria-selected="${id === tab}" tabindex="${id === tab ? 0 : -1}" data-tab="${id}">${t}</button>`).join("")}</div>
      <section id="panel" role="tabpanel" aria-labelledby="tab-${tab}">${tabs.find(([id]) => id === tab)[2](run)}</section>`;
  }
  main.innerHTML = setup() + body;
}

/* Settings */
function keyField(name, title, saved) {
  return `<label>${title}<input type="password" name="${name}" autocomplete="off" placeholder="${saved ? "Saved. Paste a new key to replace it." : "Paste your key"}"></label>`;
}
function openSettings(note = "") {
  dialog.innerHTML = `<form id="settings"><h2 id="settings-title">Settings</h2>${note ? `<p>${esc(note)}</p>` : ""}
    <label>Search model<select name="model">${S.models.map((m) => `<option value="${m.id}" ${m.id === S.model ? "selected" : ""}>${esc(m.label)}</option>`).join("")}</select></label>
    <label>Suggestions model<small>Compares you with others and writes the edits.</small><select name="adviceModel"><option value="">Same as search</option>${S.models.map((m) => `<option value="${m.id}" ${m.id === S.adviceModel ? "selected" : ""}>${esc(m.label)}</option>`).join("")}</select></label>
    <div id="key"></div>
    ${keyField("exa", "Exa key (people search and LinkedIn)", S.keys.exa)}
    <label>Monthly spending limit in dollars<input name="limit" type="number" min="0" max="1000" step="1" required value="${S.limit}"><small>About $${S.spent.toFixed(2)} set aside this month. This is an estimate, not a bill.</small></label>
    <p>Keys and results are stored unencrypted on this Mac.</p>
    <p class="error" role="alert"></p>
    <div class="actions"><button class="primary">Save</button><button type="button" data-do="close">Cancel</button><button type="button" class="danger" data-do="erase">Delete all data</button></div></form>`;
  showKey();
  dialog.showModal();
}
// One key field for each provider in use.
function showKey() {
  const field = (n) => dialog.querySelector(`[name=${n}]`).value;
  const used = [
    ...new Set([field("model"), field("adviceModel") || field("model")].map(typeOf)),
  ];
  $("#key").innerHTML =
    used
      .map((t) => keyField(t, S.providers[t] + " key", S.keys[t]))
      .join("") +
    `<small>${typeOf(field("model")) === "claude" ? "Claude shows which pages it opened and a summary of its reasoning." : "OpenAI shows searches, pages found and pages opened. It often leaves out its reasoning summary."}</small>`;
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
const hasKeys = () => S.keys[typeOf(S.model)] && S.keys[typeOf(writer())];
const fail = (at, text) => (at ? (at.textContent = text) : say(text));
function needKey(next) {
  if (hasKeys()) return false;
  openSettings("Add a key for each model you chose.");
  pending = next;
  return true;
}
// Old copies of the user's pages are replaced when the app opens.
async function refresh() {
  const error = await send({ op: "refresh" }, "Reading your pages again.");
  if (error) return say(error);
  if (!editing) render();
}
async function search() {
  if (needKey(search)) return;
  const error = await send(
    { op: "search" },
    "Searching twice and reading your pages. This takes a minute or two.",
  );
  if (error) return fail($(".setup .error"), error);
  shown = "";
  tab = "result";
  render();
  await advise(current().id);
}
async function advise(run) {
  const error = await send(
    { op: "advise", run },
    "Comparing you with the people who came up. This takes a minute or two.",
  );
  render();
  if (error) fail($("#panel .error"), error);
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
  else if (e.target.dataset.done) {
    const edit = e.target.dataset.done;
    const error = await send({
      op: "done",
      run: current().id,
      edit,
      done: e.target.checked,
    });
    render();
    if (error) say(error);
    $(`[data-done="${edit}"]`)?.focus();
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
    tab = "result";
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
