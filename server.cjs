const http = require("node:http"),
  fs = require("node:fs"),
  path = require("node:path"),
  { DatabaseSync } = require("node:sqlite"),
  E = require("./engine.cjs");
const X = require("./experiment.cjs");
const { check, clean } = E;
const P = require("./profile.cjs");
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
const save = (id, s) =>
  db
    .prepare("INSERT OR REPLACE INTO local VALUES(?,?)")
    .run(id, JSON.stringify(s));
let s = get(1) || {
    profile: { name: "", links: [] },
    jobs: [],
    report: null,
    archive: [],
  },
  k = {
    ai: process.env.OPENAI_API_KEY,
    exa: process.env.EXA_API_KEY,
    ...get(2),
  },
  busy = false;
// Recheck open drafts on upgrade without regenerating or changing applied edits.
if (s.report?.coverage && !s.report.copyReviewed) {
  s.report.edits = require("./recruiting.cjs").finishDrafts(s.report.edits);
  s.report.copyReviewed = true;
  save(1, s);
}
const uid = () => crypto.randomUUID();
function displayReport() {
  if (s.report?.version !== 3) return null;
  return s.report;
}
const B = require("./providers.cjs");
const D = require("./discovery.cjs");
const V = require("./evaluation.cjs");
const Search = require("./search.cjs");
const Position = require("./positioning.cjs");
const targets = () => [...(s.groups || []), ...s.jobs];
const Optimize = require("./optimize.cjs");
let migrated = false;
for (const j of targets())
  for (const r of j.runs)
    if (
      !r.evalVersion &&
      r.profile?.links?.length &&
      !r.rows.some((x) => x.expired)
    ) {
      V.attach(s, j, r);
      migrated = true;
    }
if (migrated) save(1, s);
function cleanup() {
  if (!busy) {
    const normal = D.purge(s);
    if (V.purge(s) || normal) save(1, s);
  }
}
cleanup();
setInterval(cleanup, 3600000).unref();
function report(j, r) {
  const rows = r.rows.map((x) => ({ ...x, summary: D.trace(x, r.profile) }));
  const result = {
    ...r,
    rows,
    analysis: undefined,
    keywordPlan: !r.plan?.mode && D.keywordPlan(r.plan || r),
    members: j.members,
  };
  result.aeo = D.analytics(j, result, s.report?.edits);
  // Keep reviewed wording with its original search when displaying a saved draft.
  for (const fix of result.aeo.fixes) {
    const edit = s.report?.edits?.find(
      (e) =>
        e.job === j.id &&
        e.url === fix.url &&
        e.after === fix.after &&
        e.terms &&
        e.criterion &&
        r.queries.includes(e.verify),
    );
    if (edit)
      fix.context = {
        phrase: edit.terms,
        criterion: edit.criterion,
        query: edit.verify,
      };
  }
  Optimize.enrich(result, result.aeo, j);
  if (r.plan?.mode === "organic") result.order = Position.order(rows[0]);
  if (r.plan?.mode === "diagnostics")
    result.aeo.guidance = Position.diagnosticNotes(r);
  result.comparisons = !Search.compatible(j.runs[0], r)
    ? {}
    : Object.fromEntries(
        [...new Set(rows.map((x) => x.type))].map((t) => [
          t,
          D.compare(
            j.runs[0].rows
              .filter((x) => x.type === t)
              .map((x) => ({ ...x, summary: D.trace(x, j.runs[0].profile) })),
            rows.filter((x) => x.type === t),
          ),
        ]),
      );
  return result;
}
const view = () => ({
  ...s,
  models: Search.models,
  evaluations: V.overview(s),
  limits: s.limits || D.defaults,
  groups: undefined,
  active: Position.eligible(s).map((j) => j.id),
  jobs: targets().map((j) => ({
    ...j,
    stale:
      j.members &&
      j.selection !==
        Position.selectionKey(s.jobs.filter((x) => j.members.includes(x.id))),
    keywordPlan: D.keywordPlan(j.lock),
    runs: j.runs.map((r) => report(j, r)),
  })),
  archive: undefined,
  selectedFields: P.sources(s.material),
  report: null,
  outdated: !!s.report && s.report.version !== 3,
  keys: {
    ai: E.validKey(k.ai),
    invalid: !!k.ai && !E.validKey(k.ai),
    exa: !!k.exa,
    claude: !!k.claude,
    grok: !!k.grok,
  },
  busy,
});
async function action(a) {
  let p = s.profile,
    j = targets().find((j) => j.id === a.job),
    r = j?.runs.find((r) => r.id === a.run),
    edit = s.report?.edits.find((e) => e.id === a.id);
  if (j?.members)
    check(
      ["optimize", "search", "settings"].includes(a.op),
      "Choose an individual job to edit a target.",
    );
  const charge = (ai, exa = 0) => D.reserve(s, ai, exa, () => save(1, s));
  switch (a.op) {
    case "search": {
      return Position.run(s, a, k, () => save(1, s));
    }
    case "participant": {
      const target = V.person(a);
      const list = (s.people ??= []);
      if (a.personId) {
        const idx = list.findIndex((x) => x.id === a.personId);
        check(idx >= 0, "Participant not found.");
        target.id = a.personId;
        list[idx] = target;
      } else list.push(target);
      break;
    }
    case "freeze":
      V.create(s, a);
      break;
    case "evaluate": {
      const set = s.evaluations?.find((x) => x.version === +a.version);
      E.requireKey(k.ai);
      await V.execute(s, set, k, Number(a.trials), () => save(1, s));
      break;
    }
    case "optimize": {
      check(r?.rows.length, "Choose a saved search.");
      const model = Search.models.find((m) => m.id === a.model);
      check(model && k[model.type], "Connect this model in Settings.");
      check(
        Optimize.analyze(r).some((x) => x.usable),
        "No result details available. Run a search first.",
      );
      charge(1);
      const output = await Optimize.generate(k, j, r, a.model);
      if (output.drafts.length) r.drafts = output.drafts;
      r.optimization = output.optimization;
      s.optimizationModel = model.id;
      break;
    }
    case "drafts": {
      check(
        r?.rows.length && r.inputs.some((e) => !e.id.startsWith("page")),
        "Choose a baseline with saved professional text.",
      );
      E.requireKey(k.ai);
      charge(1);
      r.drafts = await D.drafts(k.ai, j, r);
      break;
    }
    case "purge":
      D.purge(s, true);
      V.purge(s, true);
      break;
    case "lock": {
      check(
        j?.jd && p.name && p.links.length,
        "Save a target and your public identity first.",
      );
      E.requireKey(k.ai);
      const family = j.family || j.id;
      const version =
        1 +
        Math.max(
          0,
          ...s.jobs
            .filter((t) => (t.family || t.id) === family)
            .map((t) => t.lock?.version || (t.runs.length ? 1 : 0)),
        );
      charge(1);
      const lock = await D.lock(k.ai, j, p, version);
      if (j.lock || j.runs.length)
        s.jobs.unshift({
          family,
          id: uid(),
          company: j.company,
          role: j.role,
          jd: j.jd,
          source: j.source,
          runs: [],
          lock,
        });
      else j.lock = lock;
      break;
    }
    case "profile": {
      let profile = {};
      for (const type of ["manual", "linkedin", "resume"])
        profile[type] = P.normalizeFields(a.profile?.[type]);
      s.material = profile;
      break;
    }
    case "settings": {
      if (a.ai?.trim()) E.requireKey(a.ai.trim());
      let name = clean(a.name),
        links = [...new Set(a.links.split(/\s+/).filter(Boolean))];
      check(
        name && links.length && links.length <= 8,
        "Enter a name and 1–8 public profile links.",
      );
      for (let l of links) {
        const u = new URL(l);
        check(
          u.protocol === "https:" && !u.username && !u.password,
          "Use HTTPS links.",
        );
      }
      const limits = {
        run: Number(a.runCap ?? s.limits?.run ?? 1),
        month: Number(a.monthCap ?? s.limits?.month ?? 10),
        days: Number(a.days ?? s.limits?.days ?? 30),
      };
      check(
        limits.run >= 0 &&
          limits.month >= 0 &&
          Number.isInteger(limits.days) &&
          limits.days >= 1 &&
          limits.days <= 365,
        "Enter valid caps and a retention period of 1–365 days.",
      );
      const imported = a.resume ? P.normalizeFields(a.resume) : null;
      if (imported)
        check(
          Object.keys(imported).length,
          "No readable résumé sections found.",
        );
      if (["runCap", "monthCap", "days"].some((x) => x in a)) s.limits = limits;
      if (imported) s.material = { ...s.material, resume: imported };
      const keys = get(2) || {};
      for (let type of ["ai", "exa", "claude", "grok"]) {
        if (a["clear" + type]) {
          delete k[type];
          delete keys[type];
        }
        if (a[type]?.trim()) keys[type] = k[type] = a[type].trim();
      }
      save(2, keys);
      s.profile = { ...p, name, links };
      for (const key of ["location", "title", "date"])
        if (key in a)
          s.profile.facts = { ...s.profile.facts, [key]: clean(a[key]) };
      if ("variants" in a)
        s.profile.variants = a.variants.split(",").map(clean).filter(Boolean);
      if ("external" in a)
        s.profile.external = a.external
          .split(/\s+/)
          .filter((x) => links.includes(x));
      D.purge(s);
      V.purge(s);
      break;
    }
    case "job": {
      let jd = a.jd.trim(),
        source = a.source.trim();
      if (!jd && source) jd = (await E.read(source)).text;
      check(clean(a.company) && clean(a.role), "Add a company and function.");
      check(
        !jd || jd.length >= 60,
        "Add a more complete job description (at least 60 characters).",
      );
      if (!j) {
        j = { id: uid(), runs: [] };
        s.jobs.unshift(j);
      }
      check(
        !j.lock && !j.runs.length,
        "Create a separate target for a revised posting.",
      );
      if (
        j.jd !== jd ||
        j.role !== clean(a.role) ||
        j.company !== clean(a.company)
      )
        delete j.brief;
      Object.assign(j, {
        company: clean(a.company),
        role: clean(a.role),
        jd: jd.slice(0, 20000),
        source,
      });
      break;
    }
    case "screen": {
      check(
        j && !j.runs.length && p.name,
        "Select a target without a baseline.",
      );
      E.requireKey(k.ai);
      charge(2 * B.enabled(k).filter((t) => t !== "exa").length, k.exa ? 2 : 0);
      j.screening = {
        ...(await X.screen(k, p, B.enabled(k))),
        identity: JSON.stringify(p),
      };
      break;
    }
    case "audit": {
      check(j?.jd, "Add a job description in Targets first.");
      check(p.name, "Save your profile in Settings first.");
      E.requireKey(k.ai);
      const first = j.runs[0];
      check(
        !first || first.profile.name === p.name,
        "Use the original profile for comparisons.",
      );
      check(!first || a.experiment, "Choose a published experiment to retest.");
      check(first || j.lock, "Prepare your two searches first.");
      const n = Number(a.trials ?? 1);
      check(Number.isInteger(n) && n >= 1 && n <= 10, "Choose 1–10 trials.");
      const ex = first ? first.rows.some((x) => x.type === "exa") : !!k.exa;
      check(!ex || k.exa, "Restore Exa first.");
      if (first)
        check(
          j.experiments
            ?.find((g) => g.id === a.experiment)
            ?.edits.every((e) => e.published),
          "Record publication first.",
        );
      E.validateQueries(first?.queries || j.lock.queries, p);
      const providers = first
        ? [...new Set(first.rows.map((x) => x.type))]
        : B.enabled(k);
      check(
        providers.every((t) => k[t]),
        "Restore the provider keys used by this baseline.",
      );
      charge(
        (2 * n + 2) * providers.filter((t) => t !== "exa").length,
        ex ? 2 * n + 2 : 0,
      );
      const captured = await X.audit(k, p, j, s.material, a, () => save(1, s));
      V.attach(s, j, captured);
      break;
    }
    case "correction": {
      check(j && !j.runs.length, "The baseline is already frozen.");
      check(
        clean(a.before) &&
          clean(a.after) &&
          clean(a.url) &&
          new URL(a.url).protocol === "https:" &&
          Date.parse(a.published) <= Date.now(),
        "Add a public URL, original, correction and publication date.",
      );
      delete j.screening;
      (j.corrections ??= []).push({
        url: a.url,
        before: clean(a.before),
        after: clean(a.after),
        published: a.published,
      });
      break;
    }
    case "experiment": {
      const base = j?.runs[0];
      check(
        base && r && clean(a.name) && clean(a.hypothesis),
        "Select a saved baseline and enter an experiment name and hypothesis.",
      );
      const edits = report(j, r)
        .aeo.fixes.filter((x) => a["select_" + x.id])
        .map((x) => ({ ...x, published: null }));
      check(edits.length, "Choose at least one edit.");
      (j.experiments ??= []).push({
        id: uid(),
        name: clean(a.name),
        hypothesis: clean(a.hypothesis),
        base: base.id,
        created: new Date().toISOString(),
        edits,
      });
      break;
    }
    case "published": {
      const group = j.experiments.find((x) => x.id === a.experiment);
      const change = group?.edits.find((x) => x.id === a.edit);
      check(change && !change.published, "Choose an unpublished edit.");
      check(
        Date.parse(a.published) >=
          Date.parse(j.runs[0].completed || j.runs[0].time) - 60000 &&
          Date.parse(a.published) <= Date.now(),
        "Use an actual publication time after baseline and before now.",
      );
      check(clean(a.text), "Record the actual published text.");
      check(
        /^https:\/\//i.test(a.url) && new URL(a.url).hostname,
        "Enter a public URL.",
      );
      change.url = a.url;
      change.before = clean(a.before) || change.before || "New text";
      change.published = new Date(a.published).toISOString();
      change.actual = a.text.trim();
      const original = s.report?.edits.find((x) => x.id === change.id);
      if (original) {
        original.state = "Applied";
        original.date = change.published;
      }
      break;
    }
    case "retrieve": {
      const change = j.experiments
        .find((x) => x.id === a.experiment)
        ?.edits.find((x) => x.id === a.edit);
      check(change?.published && change.url, "Record the public page first.");
      const page = await E.inspect(change.url);
      (change.checks ??= []).push({
        time: new Date().toISOString(),
        status: page.unknown
          ? "Unverified"
          : clean([page.title, page.description, page.text].join(" ")).includes(
                clean(change.actual),
              )
            ? "Text retrieved"
            : "Exact text not detected",
      });
      break;
    }
    case "retry": {
      const row = r.rows[a.i];
      check(
        row.status === "Incomplete",
        "Only incomplete searches can be retried.",
      );
      check(
        r !== j.runs[0] ||
          !j.experiments?.some((g) => g.edits.some((e) => e.published)),
        "Baseline searches freeze when an edit is published.",
      );
      charge(row.type !== "exa" ? 1 : 0, row.type === "exa" ? 1 : 0);
      const { attempts = [], ...prior } = row;
      r.rows[a.i] = {
        ...D.capture(
          await E.result(row.type, row.q, r.profile, k, r.model),
          r.profile,
        ),
        trial: row.trial,
        attempts: [...attempts, prior],
      };
      if (r.analysis) r.analysis.stale = true;
      V.attach(s, j, r);
      break;
    }
    case "review": {
      let row = r.rows[a.i];
      check(
        row &&
          !row.error &&
          ["Absent", "Found", "Cited only", "Review"].includes(a.status),
        "Invalid review",
      );
      check(!row.expired, "This comparison has expired.");
      if (a.namesake) a.status = "Absent";
      if (a.status === "Found" && row.type !== "exa")
        check(
          [r.profile.name, ...(r.profile.variants || [])].some((v) =>
            clean(row.text).toLowerCase().includes(v.toLowerCase()),
          ),
          "A registered name must appear in the answer.",
        );

      const url =
        row.type === "exa" ? row.list[Number(a.rank) - 1]?.url : a.url;
      if (["Found", "Cited only"].includes(a.status)) {
        check(
          url && (row.type === "exa" || row.cites.includes(url)),
          "Select a supporting result URL.",
        );
        check(
          D.match(url, r.profile) === "Exact URL" ||
            (a.confirmed && clean(a.reason)),
          "Verify the identifying page and record evidence.",
        );
        if (row.type !== "exa" && a.status === "Found")
          check(
            Number.isInteger(+a.position) &&
              +a.position > 0 &&
              +a.position <= 10 &&
              a.listed,
            "Confirm the listing and enter position 1–10.",
          );
      }
      if (row.type === "exa" && a.status === "Found") {
        check(row.list[Number(a.rank) - 1], "Select the matching result.");
        row.rank = Number(a.rank);
      }
      if (a.status === "Found")
        check(clean(a.reason), "Record the source or identity evidence.");
      if (row.type !== "exa" && a.status === "Found")
        check(
          clean(row.text).includes(clean(a.quote)) &&
            clean(a.quote).length >= 4,
          "Paste the exact candidate name or quotation from the answer.",
        );
      (row.history ??= []).push({
        status: row.status,
        quote: row.quote,
        reason: row.reason,
        time: new Date().toISOString(),
      });
      if (r.analysis) r.analysis.stale = true;
      if (
        a.register &&
        a.confirmed &&
        a.status === "Found" &&
        url.startsWith("https://") &&
        !p.links.includes(url) &&
        p.links.length < 8
      )
        p.links.push(url);
      row.namesake = !!a.namesake;
      row.verifiedUrl = ["Found", "Cited only"].includes(a.status) ? url : null;
      if (row.type !== "exa")
        row.rank = a.status === "Found" ? +a.position : null;
      row.accuracy = a.namesake
        ? "Namesake"
        : a.employer
          ? "Wrong employer"
          : a.accuracy;
      row.checks = ["school", "role", "past", "skills"].filter((k) => a[k]);
      row.omissions = clean(a.omissions);
      row.auto ??= row.status;
      row.status = a.status;
      row.reason = clean(a.reason);
      row.quote = clean(a.quote);
      V.attach(s, j, r);
      break;
    }
    default:
      throw Error("Unknown action");
  }
  save(1, s);
}
const server = http.createServer(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
  );
  res.setHeader("Referrer-Policy", "no-referrer");
  if (req.headers.host !== host) {
    res.writeHead(403);
    return res.end();
  }
  const file = {
    "/": "index.html",
    "/style.css": "style.css",
    "/app.js": "app.js",
  }[req.url];
  if (typeof file === "string") {
    res.setHeader(
      "content-type",
      {
        "/": "text/html",
        "/style.css": "text/css",
        "/app.js": "text/javascript",
      }[req.url] + "; charset=utf-8",
    );
    return res.end(fs.readFileSync(path.join(__dirname, file)));
  }
  res.setHeader("content-type", "application/json");
  if (req.url != "/api") {
    res.writeHead(404);
    return res.end("{}");
  }
  if (req.method === "GET") return res.end(JSON.stringify(view()));
  if (
    req.method !== "POST" ||
    req.headers.origin !== "http://" + host ||
    req.headers["content-type"] !== "application/json" ||
    busy
  ) {
    res.writeHead(409);
    return res.end(
      JSON.stringify({ error: "Busy or invalid request. Refresh and retry." }),
    );
  }
  busy = true;
  try {
    req.setEncoding("utf8");
    let b = "";
    for await (const chunk of req) {
      b += chunk;
      check(b.length < 14500000, "Request too large");
    }
    const request = JSON.parse(b);
    if (request.op === "evalReport") {
      const set = s.evaluations?.find((t) => t.version === +request.version);
      const run = set?.runs.find((t) => t.id === request.run);
      check(run, "Choose an evaluation run.");
      const summary = V.report(set, run);
      const offset = Math.max(0, Number(request.offset) || 0);
      busy = false;
      return res.end(
        JSON.stringify({
          ...summary,
          offset,
          total: run.log.length,
          rows: run.log.slice(offset, offset + 40),
        }),
      );
    }
    if (request.op === "extract") {
      const fields = P.extract(request.file, request.kind, s.profile.name, dir);
      busy = false;
      return res.end(JSON.stringify({ fields }));
    }
    if (request.op === "testKey") {
      await E.testKey(request.ai?.trim() || k.ai);
      busy = false;
      return res.end(JSON.stringify({ ok: true }));
    }
    if (request.op === "prepareBrief") {
      const preview = await Position.prepare(s, request, k, () => save(1, s));
      busy = false;
      return res.end(JSON.stringify({ preview }));
    }
    const searched = await action(request);
    busy = false;
    res.end(JSON.stringify({ ...view(), searched }));
  } catch (e) {
    busy = false;
    res.writeHead(400);
    res.end(
      JSON.stringify({
        error:
          e instanceof SyntaxError
            ? "Invalid response format. Please retry."
            : e.message,
      }),
    );
  }
});
server.listen(port, "127.0.0.1", () =>
  console.log(
    "Job Search AEO is ready at http://" + host + "  •  Ctrl+C to stop",
  ),
);
