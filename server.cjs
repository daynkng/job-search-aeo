const http = require("node:http"),
  fs = require("node:fs"),
  path = require("node:path"),
  { DatabaseSync } = require("node:sqlite");
const Pages = require("./pages.cjs"),
  P = require("./providers.cjs"),
  A = require("./analysis.cjs"),
  Plans = require("./plans.cjs"),
  Rubric = require("./rubric.cjs");
const { check, clean } = Pages;
process.umask(0o077);

const port = Number(process.env.PORT || 4317),
  host = "127.0.0.1:" + port,
  dir =
    process.env.JOB_SEARCH_AEO_DATA ||
    process.env.SIGNAL_DATA ||
    path.join(__dirname, "private");
fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
const db = new DatabaseSync(path.join(dir, "signal.sqlite"));
db.exec("CREATE TABLE IF NOT EXISTS local(id INTEGER PRIMARY KEY,data TEXT)");
const get = (id) =>
  JSON.parse(
    db.prepare("SELECT data FROM local WHERE id=?").get(id)?.data || "null",
  );
const put = (id, value) =>
  db
    .prepare("INSERT OR REPLACE INTO local VALUES(?,?)")
    .run(id, JSON.stringify(value));

// Runs from the three-query version keep their own shape and are converted by
// analysis.normalize when shown. Row 1 belongs to the earlier multi-target version and is left untouched.
// Row 2 holds keys. Row 3 is this version's workspace.
const fresh = () => ({
  profile: { name: "", links: [] },
  pasted: {},
  pages: [],
  job: null,
  runs: [],
  quick: [], // Exa people searches, kept apart from full searches
  model: P.models[0].id,
  adviceModel: "", // empty means the search model
  limit: 10,
  spend: null,
});
const previous = get(1)?.profile;
let s = get(3) || {
  ...fresh(),
  ...(previous?.name
    ? { profile: { name: previous.name, links: previous.links || [] } }
    : {}),
};
s.quick ||= [];
// Also moves saved Grok users to a model that is still offered.
if (!P.typeOf(s.model)) s.model = P.models[0].id;
if (!P.typeOf(s.adviceModel)) s.adviceModel = "";
const writer = () => s.adviceModel || s.model;
const stored = () => get(2) || {};
function loadKeys() {
  const k = stored();
  return {
    openai: k.openai || k.ai || process.env.OPENAI_API_KEY,
    claude: k.claude || process.env.ANTHROPIC_API_KEY,
    exa: k.exa || process.env.EXA_API_KEY,
  };
}
let keys = loadKeys(),
  busy = false;
const save = () => put(3, s);
let plans = {}; // whether each subscription's tool is ready
const checkedPlans = Plans.statuses().then((x) => (plans = x));

// Rough allowances in dollars, deliberately on the high side.
// A subscription run costs nothing here. It counts toward the plan's own limits.
const cost = { text: 0.1, search: 0.35, exa: 0.2 };
// The AI search with everything that follows it, and Exa on top.
const aiCost = () => onKey(s.model, cost.search) + adviceCost() + (presenceDue() ? presenceCost() : 0);
const onKey = (model, amount) => (P.onPlan(model) ? 0 : amount);
// The comparison, the draft, the evidence review and two rounds of the wording test.
const adviceCost = () => onKey(writer(), 5 * cost.text);
// Looking the user up by name and comparing their facts.
const presenceCost = () =>
  onKey(writer(), cost.text) + (A.onlyFirst(s.profile.name) ? 0 : onKey(s.model, cost.search));
const week = 7 * 86400000;
const presenceDue = () =>
  !s.presence ||
  s.presence.failed ||
  Date.now() - new Date(s.presence.time) > week ||
  s.presence.key !== A.presenceKey(s.pages, s.profile, s.model);
async function checkPresence() {
  if (!presenceDue()) return;
  const base = {
    time: new Date().toISOString(),
    name: s.profile.name,
    key: A.presenceKey(s.pages, s.profile, s.model),
  };
  try {
    reserve(presenceCost());
  } catch (e) {
    s.presence = { ...base, searches: [], ai: null, failed: true, error: e.message };
    return;
  }
  // One part failing shouldn't lose the other.
  const same = await A.facts(ask, { pages: s.pages }).catch((e) => ({
    field: "",
    facts: [],
    factsError: e.message,
  }));
  const found = await A.presence({
    model: s.model,
    keys,
    profile: { ...s.profile },
    field: same.field,
  });
  s.presence = {
    ...base,
    ...same,
    ...found,
    failed: !!(same.factsError || found.ai?.error || found.searches.some((x) => x.error)),
  };
}
// The latest result for the current job supplies the phrases to search for.
async function quickCheck(run, given) {
  const { title, company, level, jd } = s.job;
  return {
    ...(await A.quickCheck({
      key: keys.exa,
      given,
      job: { title: title || "", company, level, jd },
      looked: run && (run.looked || A.lookedFor(run, s.pages, s.profile)),
      pages: s.pages,
      profile: s.profile,
      field: s.presence?.field,
    })),
    ...(given ? { run: run.id } : {}),
  };
}
const keep = (quick) => (s.quick = [...s.quick, quick].slice(-30));
function reserve(amount) {
  const month = new Date().toISOString().slice(0, 7);
  const used = s.spend?.month === month ? s.spend.amount : 0;
  check(
    used + amount <= s.limit + 1e-9,
    "This would pass your monthly limit of $" +
      s.limit +
      ". You can raise it in Settings.",
  );
  s.spend = { month, amount: used + amount };
  save();
}
const ask = (input) => P.json(writer(), keys, input);
const needKey = () => {
  // A plan is checked again by plans.cjs just before each run.
  for (const model of [s.model, writer()])
    check(
      P.onPlan(model) || keys[P.typeOf(model)],
      "Add your " + P.names[P.typeOf(model)] + " key in Settings, or choose a subscription.",
    );
};

async function readPages() {
  const read = (links) =>
    Pages.readAll(
      links,
      s.pasted,
      undefined,
      keys.exa && ((link) => P.profile(keys.exa, link, s.profile.name)),
    );
  const pages = await read(s.profile.links);
  // Add the GitHub profile the user's site links to, once. If they remove it
  // afterwards, it stays removed.
  const found = Pages.linkedGitHub(pages);
  if (
    !found ||
    s.githubAdded ||
    s.profile.links.length >= 8 ||
    s.profile.links.some((l) => Pages.platform(l) === "GitHub")
  )
    return pages;
  s.githubAdded = found;
  s.profile.links = [...s.profile.links, found];
  return [...pages, ...(await read([found]))];
}
async function refresh() {
  s.pages = await readPages();
  s.read = { time: new Date().toISOString(), version: Pages.version };
}
const stale = () =>
  !!s.job &&
  (s.read?.version !== Pages.version ||
    Date.now() - new Date(s.read.time) > 86400000);
function view() {
  const found = A.presenceView(s.presence, s.profile, s.pages);
  const runs = s.runs.map(A.normalize);
  const checksNow = A.allChecks(s.pages, s.profile, found);
  const checks = [
    ...s.quick,
    ...runs
      .filter((r) => !s.quick.some((q) => q.run === r.id))
      .map((r) => A.asCheck(r, s.profile))
      .filter(Boolean),
  ];
  const exaWith = (q, named = []) => {
    const exa = A.exaFor({ ...q, checks });
    if (!exa) return null;
    // Checks saved before the people were kept hold only headlines.
    // The list then comes from the latest check that kept it.
    const { headlines, people: kept, ...rest } = exa;
    const other = kept ? null : checks.filter((c) => c.jd === exa.jd && c.people?.length).sort((a, b) => (a.time < b.time ? -1 : 1)).at(-1);
    const people = kept || other?.people || [];
    return {
      ...rest,
      peopleFrom: other?.time,
      words: A.headlineWords(headlines || people.map((r) => r.headline), s.pages),
      people: A.exaPeople(people, named, s.profile, (q.run || s.job)?.company),
    };
  };
  const latest = s.job && exaWith({ jd: s.job.jd, newest: true });
  return {
    profile: s.profile,
    pasted: s.pasted,
    pages: s.pages.map(({ outbound, copy, ...p }) => ({
      ...p,
      linkedin: p.platform === "LinkedIn" ? A.linkedInState({ ...p, copy }) : null,
    })),
    stale: stale(),
    presence: found,
    job: s.job && {
      ...s.job,
      title: s.job.title || s.job.role,
      company: s.job.company || "",
      known: !!s.job.title,
    },
    checks: checksNow,
    record: Rubric.record(s.runs.flatMap((r) => r.advice?.edits || [])),
    runs: runs.map((run, i) => {
      const before = runs.slice(0, i).findLast((r) => A.comparable(r, run));
      const newest = runs.findLast((r) => !r.legacy && r.jd === run.jd) === run;
      const everyone = A.everyone(run, s.profile);
      const exa = exaWith({ run, newest }, everyone);
      const look = A.overview(run, s.profile, run.legacy ? null : A.exaFinds(exa));
      const other = A.otherModel(run, runs);
      const { rows, refs, named, role, people, rules, ...rest } = run;
      return {
        ...rest,
        searches: run.searches.map(({ linked, ...x }, n) => ({
          ...x,
          steps: x.steps?.map(({ text, ...step }) =>
            step.type === "thought" ? { ...step, text } : step,
          ),
          ...look.stages[n],
          journey: A.journey(run.searches[n]).steps,
        })),
        overview: { ...look, stages: undefined },
        exa,
        other: other && {
          model: other.model,
          time: other.time,
          best: A.overview(other, s.profile).best || "failed",
        },
        everyone,
        ranked: Rubric.ranked({
          edits: run.advice?.edits,
          facts: found && s.presence.facts,
          problems: checksNow.problems,
          missed: { ai: look.best !== "recommended", exa: A.exaFinds(exa) === false },
        }).slice(0, 3),
        looked: run.looked || { ...A.lookedFor(run, s.pages, s.profile), later: true },
        places: A.places(run, s.profile),
        previous: before && {
          time: before.time,
          // Edits marked done between the two searches. This is what happened
          // next, not proof that they caused it.
          edits: s.runs
            .filter((r) => r.jd === run.jd)
            .flatMap((r) => r.advice?.edits || [])
            .filter((e) => e.done > before.time && e.done < run.time).length,
          stages: before.searches.map((x) => A.stage(x, s.profile)),
        },
      };
    }),
    exa: latest,
    recheck: A.exaState({
      pages: s.pages,
      edits: s.runs.filter((r) => r.jd === s.job?.jd).flatMap((r) => r.advice?.edits || []),
      last: s.quick.findLast((q) => q.jd === s.job?.jd),
    }),
    quickCost: cost.exa,
    model: s.model,
    adviceModel: s.adviceModel,
    models: P.models,
    providers: P.names,
    plans: Object.fromEntries(
      Object.entries(Plans.tools).map(([type, { command, ...t }]) => [type, { ...t, state: plans[type] }]),
    ),
    keys: Object.fromEntries(Object.entries(keys).map(([k, v]) => [k, !!v])),
    limit: s.limit,
    spent:
      s.spend?.month === new Date().toISOString().slice(0, 7)
        ? s.spend.amount
        : 0,
    aiCost: aiCost(),
    adviceCost: adviceCost(),
  };
}

const actions = {
  async save(a) {
    const name = clean(a.name);
    check(name, "Enter your name as it appears online.");
    check(clean(a.website), "Enter your website address.");
    const links = [
      ...new Set(
        [a.website, ...String(a.links || "").split(/[\s,]+/)]
          .filter((l) => clean(l))
          .map(Pages.normalizeLink),
      ),
    ];
    check(links.length <= 8, "Use up to eight links.");
    let jd = String(a.jd || "").trim();
    check(jd, "Paste a job description or a link to one.");
    if (/^https?:\/\/\S+$/i.test(jd))
      try {
        jd = (await Pages.read(jd.replace(/^http:/i, "https:"))).text;
        check(jd.length >= 200);
      } catch {
        throw Error(
          "The job link couldn’t be read. Paste the description instead.",
        );
      }
    check(jd.length >= 60, "Paste more of the job description.");
    jd = jd.slice(0, 20000);
    needKey();
    s.profile = { name, links };
    s.pasted = Object.fromEntries(
      links
        .map((l) => [l, String(a.pasted?.[l] || "").trim().slice(0, 20000)])
        .filter(([, text]) => text),
    );
    A.blind(jd, s.profile);
    await refresh();
    save();
    if (s.job?.jd !== jd) {
      reserve(onKey(writer(), cost.text));
      s.job = { jd, ...(await A.describeJob(ask, jd)) };
    } else if (clean(a.title))
      s.job = {
        jd,
        title: clean(a.title).slice(0, 100),
        company: clean(a.company).slice(0, 80),
        level: clean(a.level).slice(0, 120) || "Not stated",
      };
  },
  // `only` is "ai" when Exa already has a result for this job.
  async search(a) {
    check(s.job, "Add a job description first.");
    needKey();
    A.prompts(s.job).forEach((p) => A.blind(p.prompt, s.profile));
    const jd = s.job.jd;
    const last = A.normalize(s.runs.findLast((r) => r.version === 2 && r.jd === jd && r.people?.results) || { version: 2, searches: [] });
    const known =
      a.only === "ai"
        ? s.quick.findLast((q) => q.jd === jd && q.people?.length)?.people || last.people?.results || []
        : undefined;
    reserve(onKey(s.model, cost.search) + (keys.exa && !known ? cost.exa : 0));
    // Jobs saved by earlier versions lack some of these details.
    if (!s.job.title || !s.job.level)
      s.job = {
        ...(await A.describeJob(ask, s.job.jd)),
        ...(s.job.title ? { title: s.job.title, company: s.job.company } : {}),
        jd: s.job.jd,
      };
    // The job searches never see the name, so the lookup runs on its own.
    const [run] = await Promise.all([
      A.search({ model: s.model, keys, job: s.job, profile: s.profile, people: known }),
      refresh().then(checkPresence).finally(save),
    ]);
    // Kept with the result, because the pages can change later.
    run.looked = A.lookedFor(run, s.pages, s.profile);
    s.runs = [...s.runs, run].slice(-50);
    if (run.people) {
      save();
      keep(await quickCheck(run, run.people));
    }
  },
  async quick() {
    check(s.job, "Add a job description first.");
    check(keys.exa, "Add your Exa key in Settings.");
    A.blind(s.job.jd, s.profile);
    reserve(cost.exa);
    if (stale()) await actions.refresh();
    const quick = await quickCheck(
      s.runs.filter((r) => r.version === 2 && r.jd === s.job.jd).map(A.normalize).at(-1),
    );
    const failed = quick.rows.filter((r) => r.error);
    check(failed.length < quick.rows.length, failed[0]?.error);
    keep(quick);
  },
  // Runs when the app opens with old pages. A page that can't be reached right
  // now keeps the text saved earlier.
  async refresh() {
    if (!stale()) return;
    const before = s.pages;
    await refresh();
    const lost = s.profile.links.filter(
      (l) =>
        s.pages.some((p) => p.link === l && p.error) &&
        before.some((p) => p.link === l && p.text),
    );
    s.pages = s.profile.links.flatMap((l) =>
      (lost.includes(l) ? before : s.pages).filter((p) => p.link === l),
    );
  },
  // The user confirmed that a page naming them is theirs.
  async claim(a) {
    const found = A.presenceView(s.presence, s.profile, s.pages);
    check(found?.mentions.some((m) => m.url === a.url), "Page not found.");
    check(s.profile.links.length < 8, "Use up to eight links. Remove one under Edit first.");
    const url = Pages.normalizeLink(a.url);
    s.profile.links = [...s.profile.links, url];
    await refresh();
  },
  async advise(a) {
    const run = s.runs.find((r) => r.id === a.run);
    check(run?.version === 2, "Run a new search to get suggestions.");
    needKey();
    reserve(adviceCost());
    const given = { run: A.normalize(run), pages: s.pages, profile: s.profile };
    if (!run.fit) {
      run.fit = await A.fitCheck(ask, given);
      save();
    }
    const closest = s.quick.findLast((q) => q.jd === run.jd && q.people?.length);
    run.advice = {
      ...(await A.suggest(ask, {
        ...given,
        fit: run.fit,
        facts: s.presence?.facts,
        looked: run.looked || A.lookedFor(given.run, s.pages, s.profile),
        headline: A.headlineWords(closest?.people.map((p) => p.headline) || [], s.pages).words,
        problems: A.allChecks(s.pages, s.profile, A.presenceView(s.presence, s.profile, s.pages)).problems,
      })),
      model: writer(),
    };
  },
  done(a) {
    const edit = s.runs
      .find((r) => r.id === a.run)
      ?.advice?.edits.find((e) => e.id === a.edit);
    check(edit, "Suggestion not found.");
    check(["todo", "done", "untrue", "voice", "useless"].includes(a.status), "Choose a status.");
    const now = new Date().toISOString();
    edit.done = a.status === "done" ? now : null;
    edit.dismissed = ["todo", "done"].includes(a.status) ? null : { why: a.status, time: now };
  },
  // The user may have just installed or signed in to a tool.
  async plans() {
    plans = await Plans.statuses();
  },
  settings(a) {
    check(P.typeOf(a.model), "Choose a model.");
    check(!a.adviceModel || P.typeOf(a.adviceModel), "Choose a model.");
    const limit = Number(a.limit);
    check(
      a.limit !== "" && limit >= 0 && limit <= 1000,
      "Enter a monthly limit from $0 to $1,000.",
    );
    const next = stored();
    for (const name of ["openai", "claude", "exa"]) {
      const key = String(a[name] || "").trim();
      check(!/\s/.test(key), "Keys can’t contain spaces.");
      if (key) next[name] = key;
    }
    put(2, next);
    keys = loadKeys();
    s.model = a.model;
    s.adviceModel = a.adviceModel || "";
    s.limit = limit;
  },
  erase() {
    db.exec("DELETE FROM local");
    db.exec("VACUUM");
    s = fresh();
    keys = loadKeys();
  },
};

// Read once at startup, so the page always matches the server that is running,
// even if the code is updated before the next restart.
const files = Object.fromEntries(
  [
    ["/", "index.html", "text/html"],
    ["/style.css", "style.css", "text/css"],
    ["/app.js", "app.js", "text/javascript"],
  ].map(([url, file, type]) => [
    url,
    [fs.readFileSync(path.join(__dirname, file)), type],
  ]),
);
const server = http.createServer(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
  );
  res.setHeader("Referrer-Policy", "no-referrer");
  const reply = (status, body) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  };
  if (req.headers.host !== host) return reply(403, {});
  if (Object.hasOwn(files, req.url)) {
    const [content, type] = files[req.url];
    res.setHeader("content-type", type + "; charset=utf-8");
    return res.end(content);
  }
  if (req.url === "/favicon.ico") {
    res.writeHead(204);
    return res.end();
  }
  if (req.url !== "/api") return reply(404, {});
  await checkedPlans;
  if (req.method === "GET") return reply(200, view());
  if (
    req.method !== "POST" ||
    req.headers.origin !== "http://" + host ||
    req.headers["content-type"] !== "application/json"
  )
    return reply(403, { error: "Reload the page and try again." });
  if (busy) return reply(409, { error: "Still working on the last request." });
  busy = true;
  try {
    let body = "";
    req.setEncoding("utf8");
    for await (const chunk of req) {
      body += chunk;
      check(body.length < 1000000, "That’s too much text.");
    }
    const a = JSON.parse(body);
    check(Object.hasOwn(actions, a.op), "Unknown action.");
    await actions[a.op](a);
    save();
    reply(200, view());
  } catch (e) {
    reply(400, { error: e.message });
  } finally {
    busy = false;
  }
});
server.listen(port, "127.0.0.1", () =>
  console.log("Ready at http://" + host + "  (Ctrl+C to stop)"),
);
