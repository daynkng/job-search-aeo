// Local, URL-labelled evaluation. Search requests are shared across targets.
const E = require("./engine.cjs"),
  D = require("./discovery.cjs"),
  B = require("./providers.cjs");
const { clean, check } = E;
const uid = () => crypto.randomUUID(),
  now = () => new Date().toISOString();
const uniq = (a) => [...new Set(a)],
  lower = (s) => clean(s).normalize("NFKC").toLowerCase();
function canonical(raw) {
  try {
    const u = new URL(raw);
    if (!/^https?:$/.test(u.protocol) || u.username || u.password) return "";
    for (const k of [...u.searchParams.keys()])
      if (/^(utm_|gclid$|fbclid$|trk$)/i.test(k)) u.searchParams.delete(k);
    u.searchParams.sort();
    // Preserve significant query parameters and case-sensitive paths.
    return (
      u.host.replace(/^www\./, "") + u.pathname.replace(/\/+$/, "") + u.search
    );
  } catch {
    return "";
  }
}
function person(a) {
  const links = uniq(a.links.split(/\s+/).filter(Boolean)),
    name = clean(a.name);
  check(
    a.consent === "on",
    "Confirm permission to use this person’s public identity.",
  );
  check(
    name &&
      links.length &&
      links.every((l) => l.startsWith("https://") && canonical(l)),
    "Add a name and valid public HTTPS URLs.",
  );
  return {
    id: uid(),
    name,
    links,
    variants: uniq((a.variants || "").split(",").map(clean).filter(Boolean)),
    consentedAt: now(),
  };
}
function itemsFor(j, p, run) {
  const plan = run?.plan || j.lock;
  const queries = run?.queries || plan?.queries || j.runs[0]?.queries;
  check(
    ([2, 3].includes(queries?.length) ||
      (run?.plan?.mode === "organic" && queries?.length === 1)) &&
      p?.links?.length,
    "Choose a locked job and a registered person.",
  );
  if (!run) {
    E.validateQueries(queries, p);
    check(
      !queries.some((q) =>
        p.variants?.some((v) => lower(q).includes(lower(v))),
      ),
      "A query contains a participant alias. Create a different query version.",
    );
  }
  return queries.map((query, i) => ({
    jdId: j.id,
    queryId: j.id + "-" + (plan?.version || 1) + "-" + (i + 1),
    detail:
      plan?.mode === "organic"
        ? "organic"
        : plan?.mode === "diagnostics"
          ? i
            ? "variant"
            : "role"
          : plan && !plan.legacy
            ? i === 0
              ? "detailed"
              : "plain"
            : "legacy",
    query,
    targetId: p.id || "self",
    urls: [...p.links],
    variants: uniq([p.name, ...(p.variants || [])]),
    terms: (plan?.terms || []).filter((t) => lower(query).includes(lower(t))),
  }));
}
function freeze(s, items, source = "custom") {
  check(items.length, "Select at least one job and person.");
  const sets = (s.evaluations ??= []);
  const fingerprint = require("node:crypto")
    .createHash("sha256")
    .update(JSON.stringify(items))
    .digest("hex");
  const previous = sets.filter((t) => t.source === source).at(-1);
  if (previous?.fingerprint === fingerprint) return previous;
  const version = sets.length + 1;
  const set = {
    version,
    source,
    fingerprint,
    created: now(),
    items: items.map((x) => ({ ...structuredClone(x), version })),
    runs: [],
  };
  sets.push(set);
  return set;
}
function create(s, a) {
  const people = [{ ...s.profile, id: "self" }, ...(s.people || [])];
  const items = [];
  for (const j of s.jobs)
    for (const p of people)
      if (a["pair_" + j.id + "_" + p.id] === "on") {
        check(p.id === "self" || p.consentedAt, "Consent required.");
        items.push(...itemsFor(j, p));
      }
  const owner = new Map();
  for (const i of items)
    for (const url of i.urls) {
      const key = canonical(url);
      check(
        !owner.has(key) || owner.get(key) === i.targetId,
        "Two participants share a relevance URL. Use individual pages.",
      );
      owner.set(key, i.targetId);
    }
  return freeze(s, items);
}
const tokens = (q) => lower(q).match(/[\p{L}\d]+/gu) || [];
function drift(item, issued) {
  if (!issued.length) return false;
  const stop = new Set(
    "the and for with who are find looking candidates candidate professionals people searchengine someone that has have from their including based using experience building built expertise experienced".split(
      " ",
    ),
  );
  const terms = uniq(
    tokens(item.terms?.length ? item.terms.join(" ") : item.query).filter(
      (x) => !stop.has(x) && (x.length > 2 || x === "ai"),
    ),
  );
  const actual = new Set(tokens(issued.join(" ")));
  return (
    terms.length > 0 &&
    terms.filter((t) => actual.has(t)).length < terms.length / 2
  );
}
function rawResults(x) {
  if (x.type === "exa")
    return (x.list || []).map((z, i) => ({ ...z, rank: i + 1 }));
  const list = x.sourceResults?.length
    ? x.sourceResults.map((z) => ({ ...z }))
    : x.snippets?.length
      ? x.snippets.map((z) => ({ ...z }))
      : (x.sources || []).map((url) => ({ url }));
  const seen = new Set(list.map((z) => canonical(z.url)));
  for (const url of x.cites || [])
    if (!seen.has(canonical(url))) {
      list.push({ url });
      seen.add(canonical(url));
    }
  return list;
}
function logRows(run, item, x) {
  const ex = x.type === "exa",
    issued = ex
      ? [item.query]
      : (x.calls || []).flatMap((c) => c.queries || [c.query]).filter(Boolean);
  const unavailable = !!x.error || x.status === "Incomplete",
    results = unavailable ? [] : rawResults(x);
  const rankAvailable =
    ex ||
    x.method === "exa" ||
    (x.type === "claude" &&
      x.hasSources &&
      results.every((z) => Number.isInteger(z.rank)));
  const labels = item.urls.map(canonical);
  const names = item.variants.map(lower).filter(Boolean);
  const mentions = (text) =>
    names.some((n) =>
      (" " + tokens(text).join(" ") + " ").includes(
        " " + tokens(n).join(" ") + " ",
      ),
    );
  const cited = new Set((x.cites || []).map(canonical));
  const context = clean(x.text);
  const base = {
    runId: run.id,
    version: item.version,
    jdId: item.jdId,
    queryId: item.queryId,
    detail: item.detail,
    targetId: item.targetId,
    lockedQuery: item.query,
    issuedQueries: issued,
    timestamp: x.time || run.time,
    provider: x.diagnostic ? "exa" : x.type,
    model: x.settings?.model || x.model || (ex ? "Exa People" : null),
    modelVersion: x.model || null,
    settings: x.settings || null,
    repeat: x.trial || 1,
    coverage: D.trace(x, { links: item.urls }).coverage,
    rankAvailable,
    canCite: !ex && !x.diagnostic,
    canRecommend: !ex && !!context && !(x.auto && x.status === "Review"),
    incomplete: unavailable,
    drift: item.detail !== "organic" && drift(item, issued),
  };
  const rows = results.map((z) => {
    const key = canonical(z.url),
      exact = !!key && labels.includes(key);
    const isCited = cited.has(key),
      named = mentions([z.title, z.snippet].join(" "));
    const same = labels.some((u) => u.split("/")[0] === key.split("/")[0]);
    const rejected = !!x.namesake && (named || exact);
    const match = exact && !rejected;
    const listed =
      match &&
      !ex &&
      isCited &&
      ((x.status === "Found" && canonical(x.verifiedUrl) === key) ||
        (!x.namesake &&
          !x.auto &&
          (x.text || "")
            .split("\n")
            .some(
              (l) =>
                /^\s*(?:[-*•]|\d+[.)])\s+/.test(l) &&
                mentions(l) &&
                !/(?:not a match|excluded|not recommended)/i.test(l),
            )));
    return {
      ...base,
      kind: "result",
      url: z.url,
      title: z.title || x.citationTitles?.[z.url] || null,
      snippet: clean(z.snippet || x.excerpts?.[z.url]).slice(0, 360) || null,
      rank: z.rank ?? null,
      match,
      matchType:
        rejected || (named && !exact)
          ? "namesake"
          : exact
            ? "exact URL"
            : same
              ? "same domain"
              : mentions(x.excerpts?.[z.url])
                ? "third-party mention"
                : null,
      retrieved: true,
      cited: !base.canCite ? null : isCited,
      recommended: base.canRecommend ? listed : null,
    };
  });
  // Empty and failed trials require a record for their denominators.
  if (!rows.length)
    rows.push({
      ...base,
      kind: "trial",
      url: null,
      title: null,
      snippet: null,
      rank: null,
      match: false,
      matchType: null,
      retrieved: false,
      cited: !base.canCite ? null : false,
      recommended: base.canRecommend ? false : null,
    });
  const hit = rows.some((z) => z.match);
  const failure = unavailable
    ? "Incomplete run"
    : hit
      ? base.canCite && !rows.some((z) => z.match && z.cited)
        ? "Retrieved but not cited"
        : null
      : x.namesake ||
          rows.some((z) => z.matchType === "namesake") ||
          mentions(context)
        ? "Identity confusion"
        : base.drift
          ? "Query drift"
          : "Not retrieved";
  for (const row of rows) row.failure = failure;
  return rows;
}
function group(list, key) {
  const groups = new Map();
  for (const x of list) {
    const id = key(x);
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(x);
  }
  return groups;
}
function summarize(log) {
  const top = log[0];
  check(
    top && log.every((x) => x.version === top.version && x.runId === top.runId),
    "Choose one run from one evaluation version.",
  );
  const trials = [];
  for (const rows of group(log, (x) =>
    JSON.stringify([x.provider, x.queryId, x.targetId, x.repeat]),
  ).values()) {
    const x = rows[0],
      matches = rows.filter((z) => z.match && z.retrieved);
    const first = Math.min(...matches.map((z) => z.rank ?? Infinity));
    const measures = {};
    if (!x.incomplete) {
      if (x.rankAvailable) {
        for (const k of [1, 3, 10]) measures["s" + k] = Number(first <= k);
        measures.mrr = first === Infinity ? 0 : 1 / first;
      }
      if (x.canCite && matches.length)
        measures.citation = Number(matches.some((z) => z.cited));
      if (x.canRecommend)
        measures.recommendation = Number(matches.some((z) => z.recommended));
    }
    trials.push({
      x: matches[0] || rows.find((z) => z.matchType === "namesake") || x,
      measures,
      retrieved: matches.length > 0,
    });
  }
  const failures = [
    ...group(
      trials.filter((t) => t.x.failure),
      (t) => t.x.failure,
    ),
  ].map(([type, a]) => ({ type, count: a.length, example: a[0].x }));
  const groups = [];
  for (const [key, a] of group(
    trials,
    (t) => t.x.provider + "/" + t.x.detail,
  )) {
    const scores = {};
    for (const metric of [
      "s1",
      "s3",
      "s10",
      "mrr",
      "citation",
      "recommendation",
    ]) {
      const eligible = a.filter((t) => metric in t.measures);
      if (!eligible.length) continue;
      const avg = (v) =>
        v.reduce((sum, t) => sum + t.measures[metric], 0) / v.length;
      const repeats = [...group(eligible, (t) => t.x.repeat).values()].map(avg);
      const center = repeats.reduce((u, v) => u + v, 0) / repeats.length;
      scores[metric] = {
        mean: avg(eligible),
        spread:
          repeats.length < 2
            ? null
            : Math.sqrt(
                repeats.reduce((n, x) => n + (x - center) ** 2, 0) /
                  (repeats.length - 1),
              ),
        n: eligible.length,
        repeats: repeats.length,
      };
    }
    groups.push({
      key,
      found: a.filter((t) => t.retrieved && !t.x.incomplete).length,
      provider: a[0].x.provider,
      detail: a[0].x.detail,
      n: a.filter((t) => !t.x.incomplete).length,
      failed: a.filter((t) => t.x.incomplete).length,
      scores,
    });
  }
  return { version: top.version, groups, failures };
}
function report(set, run) {
  check(
    set.runs.includes(run) &&
      run.version === set.version &&
      set.runs[0].version === set.version,
    "Incompatible evaluation versions.",
  );
  const current = summarize(run.log),
    baseline = summarize(set.runs[0].log);
  check(
    current.version === baseline.version && current.version === set.version,
    "Incompatible evaluation versions.",
  );
  return {
    ...current,
    groups: current.groups.map((g) => {
      const base = baseline.groups.find((z) => z.key === g.key);
      return {
        ...g,
        baseline: base?.scores,
        delta: Object.fromEntries(
          Object.keys(g.scores)
            .filter((k) => base?.scores[k])
            .map((k) => [k, g.scores[k].mean - base.scores[k].mean]),
        ),
      };
    }),
  };
}
function attach(s, j, r) {
  if (
    !r.profile?.links?.length ||
    !r.rows.length ||
    r.rows.some((x) => x.expired)
  )
    return;
  const items = itemsFor(j, r.profile, r);
  const existing = s.evaluations?.find((t) => t.version === r.evalVersion);
  const set =
    existing &&
    JSON.stringify(existing.items.map(({ version, ...rest }) => rest)) ===
      JSON.stringify(items)
      ? existing
      : freeze(
          s,
          items,
          "job:" +
            j.id +
            (r.plan?.mode
              ? ":" + r.plan.mode + ":" + r.model
              : r.method === "exa"
                ? ":exa:" + r.model
                : r.plan && !r.plan.legacy
                  ? ":native:" + r.model
                  : ""),
        );
  r.evalVersion = set.version;
  const run = {
    id: r.id,
    time: r.time,
    version: set.version,
    trials: r.trials || 1,
  };
  run.log = r.rows.flatMap((x) =>
    logRows(
      run,
      set.items.find((i) => i.query === x.q),
      x,
    ),
  );
  const i = set.runs.findIndex((t) => t.id === r.id);
  if (i < 0) set.runs.push(run);
  else set.runs[i] = run;
}
async function execute(s, set, k, n, save) {
  check(
    set?.source === "custom" && Number.isInteger(n) && n >= 1 && n <= 10,
    "Select a saved set and 1–10 repeats.",
  );
  const providers = set.runs[0]?.providers || B.enabled(k);
  check(
    providers.every((t) => k[t]),
    "Reconnect the providers used in this baseline.",
  );
  const queries = group(set.items, (i) => i.queryId);
  const calls = n * queries.size;
  D.reserve(
    s,
    calls * providers.filter((t) => t !== "exa").length,
    providers.includes("exa") ? calls : 0,
    save,
  );
  const run = {
    id: uid(),
    version: set.version,
    trials: n,
    time: now(),
    providers,
    model: set.runs[0]?.model || E.model,
  };
  const tasks = [];
  for (const items of queries.values())
    for (const type of providers)
      for (let trial = 1; trial <= n; trial++)
        tasks.push({ items, type, trial });
  const build = (task, x) =>
    task.items.flatMap((item) =>
      logRows(run, item, { ...x, type: task.type, trial: task.trial }),
    );
  const chunks = tasks.map((t) => build(t, { error: "Interrupted" }));
  set.runs.push(run);
  function persist() {
    run.log = chunks.flat();
    save();
  }
  persist();
  let cursor = 0;
  async function worker() {
    while (cursor < tasks.length) {
      const i = cursor++,
        task = tasks[i];
      let x;
      try {
        x = await E.result(
          task.type,
          task.items[0].query,
          { name: "__unlabelled__", links: [] },
          k,
          run.model,
        );
      } catch {
        x = { error: "Search failed" };
      }
      chunks[i] = build(task, x);
      if (i % 10 === 0) persist();
    }
  }
  await Promise.all([worker(), worker(), worker()]);
  run.completed = now();
  persist();
}
function purge(s, all = false) {
  let changed = false;
  for (const set of s.evaluations || [])
    for (const run of set.runs)
      if (
        !run.expired &&
        (all ||
          Date.now() - Date.parse(run.time) >=
            (s.limits || D.defaults).days * 86400000)
      ) {
        for (const row of run.log) {
          row.url = row.title = row.snippet = null;
          row.issuedQueries = [];
        }
        run.expired = true;
        changed = true;
      }
  return changed;
}
function overview(s) {
  return (s.evaluations || []).map((set) => ({
    version: set.version,
    source: set.source,
    created: set.created,
    items: set.items,
    queries: uniq(set.items.map((i) => i.queryId)).length,
    people: uniq(set.items.map((i) => i.targetId)).length,
    runs: set.runs.map(({ log, ...run }) => ({
      ...run,
      count: log.filter((z) => z.kind === "result").length,
    })),
  }));
}
module.exports = {
  canonical,
  person,
  itemsFor,
  freeze,
  create,
  logRows,
  summarize,
  report,
  attach,
  execute,
  purge,
  overview,
};
