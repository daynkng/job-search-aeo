// Keep public professional facts grouped by person. Do not export the name,
// raw profile, URL, or the other person's numerical outcomes to the editor.
const { clean } = require("./engine.cjs");
const { canonical } = require("./evaluation.cjs");
const roles =
  /\b(?:product manager|product lead|product designer|research engineer|software engineer|applied AI engineer|solutions? architect|data scientist|designer|engineer|analyst|researcher|developer|consultant|specialist|founder|CTO|CEO|marketer|writer|manager|director|architect|vice president|designer|scientist|recruiter|editor|professor|strategist)s?\b/i;
const activities = [
  [
    "implementation",
    /\b(?:built|developed|implemented|implementing|designed|engineered|created|deployed|shipped|launched|implementation|deployment)\b/i,
  ],
  ["evaluation", /\b(?:evaluat\w*|test(?:ed|ing|s)?|benchmarks?|measur\w+)\b/i],
  [
    "experimentation",
    /\b(?:a\/b|experiments?|experimentation|controlled trials?)\b/i,
  ],
  [
    "public contributions",
    /\b(?:open.source|contribut\w+|published|authored|repository|patents?)\b/i,
  ],
  ["leadership", /\b(?:oversaw|led|managed|directed|head of|leading)\b/i],
];
const subjects = [
  [
    "AI search",
    /\b(?:AI[- ](?:powered |based )?(?:product )?search|search (?:with|using) AI)\b/i,
  ],
  ["product search", /\b(?:product|e-?commerce) search\b/i],
  [
    "AI agents",
    /\b(?:agentic AI|AI agents?|agentic systems?|agent-based systems?|agent platforms?)\b/i,
  ],
  ["LLMs", /\b(?:LLMs?|large language models?)\b/i],
  ["generative AI", /\b(?:GenAI|generative AI)\b/i],
  ["digital advertising", /\bdigital advertising\b/i],
  [
    "enterprise GenAI platforms",
    /\benterprise (?:generative AI|GenAI) platforms?\b/i,
  ],
  ["LLM platforms", /\b(?:LLM|large language model) platforms?\b/i],
  ["multi-agent systems", /\bmulti[- ]agent systems?\b/i],
  ["retrieval", /\b(?:retrieval|RAG|indexing)\b/i],
  [
    "recommendation systems",
    /\brecommendation (?:model|system|engine|algorithm)s?\b/i,
  ],
  ["developer tools", /\b(?:developer (tools|platforms?)|APIs?|SDKs?)\b/i],
  ["machine learning", /\b(?:machine learning|ML)\b/i],
  [
    "data infrastructure",
    /\b(?:data (?:infrastructure|platforms?|pipelines?))\b/i,
  ],
  [
    "production systems",
    /\bproduction (?:systems?|engineering|workflows?)\b|into production/i,
  ],
  [
    "user research",
    /\b(?:user research|usability testing|customer interviews?)\b/i,
  ],
  [
    "product launches",
    /\b(?:product launches|go.to.market|launched a product)\b/i,
  ],
  ["growth", /\b(?:growth|customer acquisition)\b/i],
  ["security", /\b(?:security|cybersecurity)\b/i],
  ["automation", /\bautomation\b/i],
];
// Keep concrete methods distinct from broad actions such as "evaluation".
const techniques = [
  [
    "LLM judging",
    /\b(?:LLM[- ](?:as[- ]a[- ]judge|judg(?:ing|es?))|model[- ]as[- ]a[- ]judge)\b/i,
  ],
  [
    "information retrieval metrics",
    /\b(?:IR|information retrieval) metrics\b/i,
  ],
  ["A/B testing", /\bA\/B (?:experiment\w*|test\w*)\b/i],
  ["usability testing", /\busability test\w*\b/i],
  ["customer interviews", /\bcustomer interviews?\b/i],
  ["controlled trials", /\bcontrolled trials?\b/i],
  ["load testing", /\bload test\w*\b/i],
  ["query reformulation", /\bquery reformulation\b/i],
  ["dashboards", /\bdashboards?\b/i],
  ["benchmarks", /\bbenchmarks?\b/i],
];
const measures = [
  [
    "unsuccessful searches",
    /\b(?:zero[- ](?:search )?results?|failed searches|no results|empty results|unsuccessful searches)\b/i,
  ],
  ["conversion", /\bconversion(?:s| rates?)?\b/i],
  ["relevance", /\brelevan(?:ce|cy)\b/i],
  ["click-through rate", /click.through|\bCTR\b/i],
  ["accuracy", /\baccuracy\b/i],
  ["recall", /\brecall\b/i],
  ["latency", /\blatency\b/i],
  ["search quality", /\bsearch quality\b/i],
  ["search performance", /\bsearch performance\b/i],
  ["revenue", /\b(revenue|ARR|MRR)\b/i],
  ["cost", /\bcosts?\b/i],
  ["adoption", /\badoption\b/i],
  ["retention", /\bretention\b/i],
  ["engagement", /\bengagement\b/i],
  ["reliability", /\breliability\b/i],
  ["customer satisfaction", /customer satisfaction|\b(?:NPS|CSAT)\b/i],
];
const matches = (rules, text) =>
  rules.filter(([, pattern]) => pattern.test(text)).map(([term]) => term);
const format = (s) =>
  clean(s)
    .toLowerCase()
    .replace(/[^\p{L}\d]+/gu, " ")
    .trim();
function facts(raw, terms = []) {
  const text = clean(raw).replace(/https?:\/\/\S+/g, "");
  const line = " " + format(text) + " ";
  return {
    role: text.match(roles)?.[0].toLowerCase(),
    work: matches(subjects, text),
    actions: matches(activities, text),
    techniques: matches(techniques, text),
    measures: matches(measures, text),
    // Keep the actual outcome wording, limited to the vocabulary above.
    wording: Object.fromEntries(
      measures.flatMap(([key, re]) => {
        const phrase = text.match(re)?.[0];
        return phrase ? [[key, phrase]] : [];
      }),
    ),
    quantified: /\d(?:\.\d+)?\s*%|[$€£]\d|\b\d+(?:ms|x)\b/i.test(text),
    topics: terms
      .filter((t) => line.includes(" " + format(t) + " "))
      .slice(0, 8),
  };
}
const useful = (f) =>
  f.role ||
  f.actions.length ||
  f.measures.length ||
  f.work.length ||
  f.topics.length;
const jobPage =
  /(?:^|\.)(?:jobs?|careers?|job-boards?)\.|\/(?:jobs?|careers?|vacancies|job-postings?|openings)(?:[/?-]|$)|(?:^|\.)jobs\.ashbyhq\.com\//i;
const vacancy =
  /\b(?:job (?:openings?|postings?|listings?|vacancies)|is (?:seeking|hiring|looking for)|apply now|this role requires|open positions?|we are hiring)\b/i;
const noPeople =
  /\b(?:could(?:n.t| not)|unable to|did(?:n.t| not)) (?:find|identify|locate|verify|provide) (?:any |specific |suitable |qualified |matching )*(?:individuals|people|candidates|professionals)|no (?:qualifying |verified |matching )*candidates/i;
function extract(rows, terms, profile) {
  const examples = { recommended: [], filtered: [], unconfirmed: [] };
  const mine = new Set(profile.links.map(canonical));
  const names = [profile.name, ...(profile.variants || [])]
    .filter(Boolean)
    .map(format);
  const seen = new Set();
  let jobListings = false,
    unsupported = false;
  function record(group, text, id, source) {
    if (
      !text ||
      vacancy.test(text) ||
      names.some((n) => n && (" " + format(text) + " ").includes(" " + n + " "))
    )
      return;
    const info = facts(text, terms);
    const key = group + ":" + (id || format(text));
    if (!useful(info) || seen.has(key)) return;
    seen.add(key);
    // A local link for the report, excluded from JSON sent to the optimizer.
    if (source) Object.defineProperty(info, "source", { value: source });
    examples[group].push(info);
  }
  for (const x of rows) {
    if (x.error || x.expired || x.status === "Incomplete") continue;
    const ex = x.method === "exa";
    const explicit = ex && Array.isArray(x.shortlist);
    const text = x.text || "";
    const intro = text.split(/^\s*(?:\d+[.)]|[-•])\s+/m)[0];
    const postings =
      vacancy.test(intro) ||
      (noPeople.test(intro) &&
        /job (?:requirements|descriptions)|openings|vacancies/i.test(text));
    if (postings) jobListings = true;
    const results = x.sourceResults?.length
      ? x.sourceResults
      : x.snippets || x.list || [];
    const listed = new Set();
    const cited = new Set((x.cites || []).map(canonical).filter(Boolean));
    const returned = new Map(results.map((z) => [canonical(z.url), z]));
    const sources = [
      ...(x.sources || []).map(canonical),
      ...returned.keys(),
      ...cited,
    ].filter(Boolean);
    if (!ex && sources.length && sources.every((u) => jobPage.test(u)))
      jobListings = true;

    if (!ex && !postings && !noPeople.test(intro)) {
      const blocks = text.split(/^\s*(?:\d+[.)]|[-•])\s+/m).slice(1);
      for (const block of blocks) {
        const line = block.split(/\n\s*\n/)[0];
        const urls = (line.match(/https?:\/\/[^\s)\]]+/g) || [])
          .map((u) => canonical(u.replace(/[.,;]+$/, "")))
          .filter(Boolean);
        if (urls.some((u) => mine.has(u)) || vacancy.test(line)) continue;
        const title = line.match(
          /^\s*(?:\*\*|\[)?([\p{Lu}][\p{L}.’'-]+(?:\s+[\p{Lu}][\p{L}.’'-]+){1,4})(?:\*\*|\]|\s*[,–—:-])/u,
        )?.[1];
        if (!title && !/linkedin\.com\/in\//i.test(line)) continue;
        if (
          title &&
          (names.includes(format(title)) ||
            /\b(?:team|group|company|labs|inc|llc)$/i.test(title))
        )
          continue;
        // A URL printed in the answer is not evidence of a retrieved profile.
        // Use cited entries or the actual returned professional snippet only.
        const key = urls.find(
          (u) =>
            !jobPage.test(u) &&
            !vacancy.test(returned.get(u)?.title || "") &&
            (cited.has(u) || returned.get(u)?.snippet),
        );
        if (!key) {
          unsupported = true;
          continue;
        }
        listed.add(key);
        const rejected =
          /not (?:shortlisted|recommended)|excluded|filtered out/i.test(line);
        record(
          rejected ? "filtered" : "recommended",
          cited.has(key)
            ? line.replace(title || "", "")
            : returned.get(key).snippet,
          key,
          (x.cites || []).find((u) => canonical(u) === key) ||
            returned.get(key)?.url,
        );
      }
    }
    results.forEach((z, i) => {
      const key = canonical(z.url);
      if (!key || mine.has(key) || listed.has(key)) return;
      // Native search can return job ads and background pages. A profile URL
      // identifies a discoverable person, but never proves rejection.
      if (!ex && !/^linkedin\.com\/in\/[^/]+|^github\.com\/[^/?]+$/i.test(key))
        return;
      const group = explicit
        ? x.shortlist.includes(i + 1)
          ? "recommended"
          : "filtered"
        : "unconfirmed";
      record(group, [z.title, z.snippet].join(" "), key, z.url);
    });
  }
  const weight = (f) =>
    f.measures.length * 3 +
    f.work.length * 2 +
    f.actions.length +
    Number(f.quantified) * 2 +
    f.topics.length;
  for (const g of Object.keys(examples))
    examples[g] = examples[g]
      .sort((a, b) => weight(b) - weight(a))
      .slice(0, 10);
  return { ...examples, jobListings, unsupported };
}
// One example per search. A provider's unconfirmed results are never rejections.
function brief(a, pair) {
  const c = a.candidates;
  if (!a.usable)
    return a.attempts.some((x) => x.unavailable === "Result details expired")
      ? "The saved profile details expired."
      : "This search didn’t finish.";
  const f =
    pair?.peer ||
    c.recommended.find(
      (x) => x.work.length || x.measures.length || x.topics.length,
    );
  if (!f && c.unsupported)
    return c.jobListings
      ? "The sources were job postings. None of the listed people had a supporting profile citation."
      : "No listed candidate had a matching profile citation or usable profile excerpt.";
  if (!f)
    return c.jobListings
      ? "The search found job ads and no usable candidate examples."
      : c.filtered.length && !c.recommended.length
        ? "The model didn’t recommend any of the profiles it reviewed."
        : "Too little profile detail to compare candidates.";
  const work = f.work.slice(0, 2);
  const outcomes = f.measures.slice(0, 2).map((m) => f.wording[m] || m);
  const actor = f.role
    ? "A shortlisted " +
      (/^(cto|ceo)$/.test(f.role) ? f.role.toUpperCase() : f.role)
    : "One recommended profile";
  const detail = work.length
    ? join(work)
    : join(f.topics.filter((t) => t.includes(" ") && t !== f.role));
  const body =
    outcomes.length && detail
      ? "linked " + detail + " to " + join(outcomes)
      : work.length === 2
        ? "paired " + work[0] + " with " + work[1]
        : "highlighted " + (join(outcomes) || detail || join(f.topics));
  const methods = new Intl.ListFormat("en").format(f.techniques.slice(0, 3));
  let summary =
    methods && (outcomes.length || f.techniques.length > 1)
      ? actor +
        " described " +
        methods +
        (outcomes.length ? " in work on " + join(outcomes) : "") +
        "."
      : actor + " " + body + ".";
  const other = c.filtered.find((x) => x.work.length && !x.measures.length);
  const result = pair?.quote.match(/\b\d+(?:\.\d+)?% of [\w-]+ [\w-]+/i)?.[0];
  if (
    result &&
    pair.shared.measures.some((m) => facts(result).measures.includes(m))
  )
    summary += " Your closest result is “" + result + "”.";
  else if (outcomes.length && other)
    summary +=
      " A profile the model skipped named " +
      other.work[0] +
      " without a metric.";
  return summary;
}
const join = (arr) => arr.slice(0, 2).join(" and ");
function describe(f) {
  const actor = f.role
    ? "A shortlisted " +
      (/^(cto|ceo)$/.test(f.role) ? f.role.toUpperCase() : f.role)
    : "One shortlisted profile";
  const subject = join(f.work);
  if (subject && f.measures.length)
    return (
      actor +
      " described " +
      subject +
      " work in terms of " +
      join(f.measures) +
      "."
    );
  if (f.measures.length)
    return actor + " highlighted " + join(f.measures) + ".";
  return subject
    ? actor + " highlighted " + subject + "."
    : f.topics.length
      ? actor + " mentioned " + join(f.topics) + "."
      : "";
}
function compare(a) {
  const c = a.candidates;
  const f = c.recommended.find(
    (x) => x.work.length || x.measures.length || x.topics.length,
  );
  if (!f)
    return c.unsupported
      ? "No supported profile comparison."
      : c.jobListings
        ? "The search returned job descriptions. There’s no candidate example to learn from here."
        : c.filtered.length
          ? "The model reviewed profiles but didn’t recommend anyone with enough detail for comparison."
          : "";
  let sentence = describe(f);
  if (c.filtered.length) {
    const other = c.filtered.find((t) => t.work.length || t.topics.length);
    if (other && f.measures.length && !other.measures.length)
      sentence +=
        " A profile left out of the shortlist described " +
        join(other.work.length ? other.work : other.topics) +
        " without naming a comparable outcome in the available text.";
  }
  return sentence;
}
module.exports = { facts, extract, compare, describe, brief };
