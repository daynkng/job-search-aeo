const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  E = require("./engine.cjs");
const p = { name: "Morgan Example", links: ["https://linkedin.com/in/example/"] },
  k = { ai: "sk-" + "x".repeat(32), exa: "fixture" };
const qs = [
  "Find technical people with ranking expertise",
  "Find product managers with search expertise",
  "Find product leaders demonstrating search evaluation",
];
test("No personal data or duplicates in the query set", () => {
  E.validateQueries(qs, p);
  for (const x of [
    "Find candidates like Morgan Example",
    "Find linkedin.com/in/example here",
    qs[2],
  ])
    assert.throws(() => E.validateQueries([x, ...qs.slice(1)], p));
});
test("Read page evidence and exclude scripts", () => {
  const d = E.parsePage({
    body: '<title>My profile</title><meta name="description" content="Bio"><script type="application/ld+json">{"name":"me"}</script><main>One <strong>project</strong></main><script>bad()</script>',
  });
  assert.equal(d.title, "My profile");
  assert.equal(d.description, "Bio");
  assert.equal(E.clean(d.text), "One project");
  assert.match(d.schema, /name/);
});
test("OpenAI citation, possible identity and search failure are distinct", async (t) => {
  let q = qs[0],
    text = "A project",
    status = "completed";
  t.mock.method(global, "fetch", async (u, a) => {
    assert(!a.body.includes(p.name));
    return Response.json({
      status: "completed",
      output: [
        { type: "web_search_call", status },
        { content: [{ text, annotations: [{ url: p.links[0] }] }] },
      ],
    });
  });
  const run = async () => (await E.result("ai", q, p, k)).status;
  assert.equal(await run(), "Cited only");
  text = p.name;
  assert.equal(await run(), "Review");
  status = "failed";
  assert.equal(await run(), "Incomplete");
});
test("Exa uses people category and exact profile match, not just a name", async (t) => {
  let results = [{ title: p.name, url: "https://linkedin.com/in/another" }];
  t.mock.method(global, "fetch", async (u, a) => {
    const q = JSON.parse(a.body);
    assert.equal(q.category, "people");
    assert.equal(q.numResults, 10);
    return Response.json({ results });
  });
  const run = () => E.result("exa", qs[0], p, k);
  assert.equal((await run()).status, "Review");
  results.push({
    title: p.name,
    url: "https://www.linkedin.com/in/example?x=1",
  });
  assert.equal((await run()).rank, 2);
  results = [];
  assert.equal((await run()).status, "Absent");
});
test("Failed provider calls stay incomplete", async (t) => {
  t.mock.method(global, "fetch", async () => new Response("", { status: 429 }));
  for (const type of ["ai", "exa"])
    assert.equal((await E.result(type, qs[0], p, k)).status, "Incomplete");
});
test("Local and non-HTTPS pages cannot be used as public evidence", async () => {
  for (const link of ["http://example.com", "https://127.0.0.1/"])
    assert((await E.inspect(link)).unknown);
});

test("reject invalid keys locally and distinguish authentication errors", async (t) => {
  let n = 0;
  t.mock.method(global, "fetch", async (url) => {
    assert.equal(url, "https://api.openai.com/v1/models");
    return new Response(null, { status: ++n === 1 ? 401 : 200 });
  });
  await assert.rejects(E.testKey("several words pasted here"), /sk-/);
  assert.equal(n, 0);
  await assert.rejects(E.testKey(k.ai), /401/);
  await E.testKey(k.ai);
});
const P = require("./profile.cjs");
test("Contact lines and irrelevant sections stay out of professional fields", () => {
  const x = P.split(
    "Name\nAbout\nSearch engineer\nExperience\nBuilt ranking tools\nname@example.org\n+1 (415) 555-0111\n44 Maple Road, Town\nEducation\nMBA\nInterests\nSailing",
    "resume",
  );
  assert.deepEqual(x, {
    about: "Search engineer",
    experience: "Built ranking tools",
    education: "MBA",
  });
});
test("Manual corrections outrank both uploads and leave public version distinct", () => {
  const src = P.sources(
    {
      manual: { about: "Manual" },
      linkedin: { about: "Old bio", skills: "Ranking" },
      resume: { skills: "ML", projects: "Search tool" },
    },
    [{ url: "https://example.org", text: "Public profile" }],
  );
  assert.deepEqual(
    src.map((x) => x.text),
    ["Manual", "Search tool", "Ranking", "Public profile"],
  );
});
const proof = {
  id: "experience",
  source: "Résumé · Experience",
  text: "Built ranking tools",
};
const context = {
  jobs: [{ id: "one" }],
  evidence: [proof],
  pages: [],
  targets: P.targets([], [proof]),
};
const good = {
  job: "one",
  target: "experience",
  position: "Search team · first bullet",
  before: proof.text,
  after: "Built tools for search ranking.",
  quote: proof.text,
  evidenceId: "experience",
  why: "Show ranking experience.",
  verify: "Repeat the search.",
  terms: "search ranking",
};
test("Résumé evidence supports a LinkedIn draft but cannot supply the original", () => {
  const x = P.proposals({ edits: [good] }, context, []).edits[0];
  assert.equal(x.before, "");
  assert.equal(x.draft, true);
  assert.equal(x.source, proof.source);
});
test("Reject employer suggestions, invented roles, ungrounded facts and false targets", () => {
  const bad =
    "Founding experience and technical PM experience are preferred but clearly define equivalent startup or end-to-end product leadership roles to widen qualified candidate pool.";
  const result = P.proposals(
    {
      edits: [
        { ...good, after: bad },
        { ...good, after: "I founded a product studio." },
        { ...good, after: "Improved performance by 15%." },
        { ...good, quote: "Led a company" },
        { ...good, target: "job description" },
      ],
      gaps: { one: bad },
    },
    context,
    [],
  );
  assert.deepEqual(result, { edits: [], gaps: {} });
});
test("Only analysis receives the full selected professional fields", async (t) => {
  const sent = [];
  t.mock.method(global, "fetch", async (_, req) => {
    const body = JSON.parse(req.body);
    sent.push(body);
    const text = body.tools
      ? "Public profile"
      : body.input.startsWith("Translate one")
        ? JSON.stringify({
            request: "Looking for someone to test search",
            signals: [
              {
                phrase: "search testing",
                quote: "Test search performance",
                question: "How did you test it?",
              },
            ],
            queries: qs,
          })
        : JSON.stringify({ edits: [] });
    return Response.json({
      status: "completed",
      output: [
        {
          type: "web_search_call",
          status: "completed",
          action: { sources: [] },
        },
        { content: [{ text }] },
      ],
    });
  });
  const result = await E.improve(
    { ai: k.ai },
    { name: "Test Person", links: [] },
    [{ role: "PM", jd: "Test search performance", id: "one", runs: [] }],
    {
      manual: {
        about:
          "Distinctive experience\n555-123-4567\nuser@example.org\n12 Main Street",
      },
    },
  );
  assert.equal(result.limited, true);
  assert.equal(result.edits.length, 0);
  assert(!sent[0].input.includes("Distinctive experience"));
  assert(!sent[1].input.includes("Distinctive experience"));
  assert(sent[2].input.includes("Distinctive experience"));
  assert(sent[0].input.startsWith("Translate one"));
  assert(!sent[2].tools);
  assert(!JSON.stringify(sent).match(/555-123|user@example|Main Street/));
});
test("No professional evidence means no fabricated work history", () => {
  const pages = [
    {
      url: "https://github.com/test",
      github: true,
      title: "test · GitHub",
      text: "",
    },
    { unknown: true },
  ];
  assert.deepEqual(P.sources({}, pages), []);
  const job = {
    id: "one",
    role: "Product Manager, Agentic Search",
    company: "Example",
    jd: "We raised a round with Benchmark.\n- Define metrics for our evaluation data suites",
  };
  const out = P.complete({ edits: [] }, [job], []);
  assert.match(out.gaps.one, /evaluation data/);
  assert.doesNotMatch(out.gaps.one, /Benchmark/);
  assert.equal(out.edits.length, 0);
});
test("Job text cannot become candidate evidence, but a job description can be the subject of a project", () => {
  const text = "My app evaluates three searches per job description.";
  const ctx = {
    ...context,
    evidence: [{ id: "projects", source: "Manual · Projects", text }],
  };
  const proposal = {
    ...good,
    target: "project",
    quote: text,
    after: "I test three queries per job description.",
    evidenceId: "projects",
  };
  assert.equal(
    P.proposals(
      {
        edits: [
          proposal,
          { ...proposal, evidenceId: "one", after: "PM at Example" },
        ],
      },
      ctx,
      [],
    ).edits.length,
    1,
  );
});
test("Do not turn a project into a job or claim an unmeasured metric", () => {
  const project = {
    id: "projects",
    source: "Manual · Projects",
    text: "designed local AI search evaluation tool",
  };
  const ctx = {
    ...context,
    evidence: [project],
    targets: P.targets([], [project]),
  };
  const base = {
    ...good,
    evidenceId: "projects",
    quote: project.text,
    before: "",
  };
  const cases = [
    ["project", "I designed a local AI search evaluation tool."],
    [
      "about",
      "I specialize in building and evaluating AI-driven search tools.",
    ],
    [
      "experience",
      "Developed a tool to measure candidate search ranking accuracy.",
    ],
    ["project", "I measured ranking accuracy."],
  ];
  const out = P.proposals(
    { edits: cases.map(([target, after]) => ({ ...base, target, after })) },
    ctx,
    [],
  );
  assert.deepEqual(
    out.edits.map((x) => x.after),
    [cases[0][1]],
  );
});
test("A target role alone never qualifies as LinkedIn copy", () => {
  const x = {
    ...good,
    target: "about",
    after:
      "I’m interested in product management roles focused on Agentic Search.",
  };
  assert.equal(P.proposals({ edits: [x] }, context, []).edits.length, 0);
});
const R = require("./recruiting.cjs");
test("Never accept a recruiter requirement as candidate evidence", () => {
  const job = {
    id: "J",
    brief: {
      signals: [{ phrase: "dispatch", quote: "Monitor dispatch windows" }],
    },
  };
  const proof = [
    {
      id: "projects",
      text: "Tested weekly dispatch windows for Route Lab.",
      source: "Manual · Projects",
    },
  ];
  const ctx = {
    evidence: proof,
    jobs: [job],
    pages: [],
    targets: P.targets([], proof),
  };
  const valid = {
    job: "J",
    factIds: ["projects-0"],
    target: "project",
    signal: "dispatch",
    position: "Opening sentence",
    after: "Route Lab tested weekly dispatch windows.",
    why: "Matches dispatch work.",
    verify: "Check the link.",
  };
  const edits = R.validate(
    {
      edits: [
        valid,
        { ...valid, after: "I built a shipping app.", factIds: ["J"] },
        { ...valid, after: "Improved dispatch by 80%." },
        {
          ...valid,
          after: "Testing dispatch windows increased customer satisfaction.",
        },
      ],
    },
    ctx,
    R.facts(proof),
    [],
  );
  assert.equal(edits.length, 1);
  assert.equal(edits[0].requirement, "Monitor dispatch windows");
});
test("Brief cache is scoped to the exact posting", async () => {
  let calls = 0;
  const mock = async () => {
    calls++;
    return {
      request: "Find a nurse",
      signals: [
        {
          phrase: "care",
          quote: "Manage patient handovers",
          question: "What did you change?",
        },
        {
          phrase: "finance",
          quote: "Increase quarterly revenue",
          question: "How?",
        },
      ],
      queries: qs,
    };
  };
  let j = { company: "Test", role: "Nurse", jd: "Manage patient handovers." };
  j.brief = await R.translate(mock, "", j);
  assert.equal(j.brief.signals.length, 1);
  await R.translate(mock, "", j);
  assert.equal(calls, 1);
  j.jd += " Train staff.";
  await R.translate(mock, "", j);
  assert.equal(calls, 2);
});
test("Blocked LinkedIn and missing pages show different access notices", () => {
  const a = E.unavailable(p.links[0], 999),
    b = E.unavailable(p.links[0], 404);
  assert.match(a.notice, /blocked.*999/);
  assert.match(b.notice, /not found/);
  assert.deepEqual(P.sources({}, [a, b]), []);
});

test("Retain professional affiliations while excluding contact handles and email", () => {
  const { redact } = require("./profile.cjs");
  const headline = "Data Scientist @ University | Search";
  assert.equal(
    redact(
      [headline, "me@example.org", "@handle", "me @ example.org"].join("\n"),
    ),
    headline,
  );
});

test("Reject recycled copy and resolve replacements from the original field", () => {
  const evidence = [
    { id: "headline", text: "Software Engineer", source: "Manual" },
    {
      id: "experience",
      text: "Built freight dispatch software.",
      source: "Manual",
    },
  ];
  const ctx = {
    evidence,
    targets: P.targets([], evidence),
    pages: [],
    jobs: [
      {
        id: "job",
        brief: { signals: [{ phrase: "dispatch", quote: "Improve dispatch" }] },
      },
    ],
  };
  const edit = {
    job: "job",
    signal: "dispatch",
    target: "headline",
    position: "Full headline",
    factIds: ["headline-0", "experience-0"],
    why: "Makes dispatch searchable",
    verify: "Search for freight dispatch engineers",
  };
  const rows = R.validate(
    {
      edits: [
        "Software Engineer.",
        "Engineer Software",
        "Software Engineer | Freight Dispatch",
      ].map((after) => ({ ...edit, after })),
    },
    ctx,
    R.facts(evidence),
    [],
  );
  assert.deepEqual(
    rows.map((e) => e.before),
    ["Software Engineer"],
  );
});

test("Experience edits stay attached to the supporting bullet and reject role prefixes", () => {
  const evidence = [
    {
      id: "experience",
      text: "Designed a dashboard for warehouse teams.\nReduced dispatch delays by 12% through automated routing.",
      source: "Manual",
    },
  ];
  const ctx = {
    evidence,
    targets: P.targets([], evidence),
    pages: [],
    jobs: [
      {
        id: "job",
        brief: { signals: [{ phrase: "dispatch", quote: "Improve dispatch" }] },
      },
    ],
  };
  const edit = {
    job: "job",
    signal: "dispatch",
    target: "experience",
    position: "Bullet",
    replaceId: "experience-0",
    factIds: ["experience-1"],
    why: "Shows routing impact",
    verify: "Search for routing",
    after: "Automated routing to reduce dispatch delays by 12%.",
  };
  const rows = R.validate(
    { edits: [edit, { ...edit, after: "Intern: " + edit.after }] },
    ctx,
    R.facts(evidence),
    [],
  );
  assert.deepEqual(
    rows.map((e) => e.before),
    [evidence[0].text.split("\n")[1]],
  );
});

test("Qualifications, ownership and metrics cannot migrate from a JD to copy", () => {
  const fact = "Built automated dispatch software for 150 regional teams.";
  for (const claim of [
    "Product manager",
    "Owned dispatch",
    "Agentic dispatch",
    "Built for 50 teams",
    "Built for 150+ teams",
    "Led 150 teams",
  ])
    assert.equal(R.supportedClaims(claim, fact), false);
  assert.equal(
    R.supportedClaims("Built dispatch software for 150 teams", fact),
    true,
  );
});
test("A reviewed edit must point to a saved search, an added phrase and an evidenced match", async () => {
  const query =
    "Find engineers who automated route planning for regional teams";
  const ctx = {
    jobs: [
      {
        id: "a",
        brief: {
          queries: [query],
          signals: [{ quote: "Improve route planning" }],
        },
      },
    ],
  };
  const draft = {
    id: "d",
    job: "a",
    before: "Built automation",
    after: "Automated route planning",
    quote: "Built route planning automation.",
  };
  const r = {
    id: "1",
    job: "a",
    query: 1,
    signal: 1,
    criterion: "route planning",
    term: "route planning",
    alignment: "transferable",
    why: "Shows routing work.",
    limit: "Planning ownership is unclear.",
    supported: true,
  };
  const run = (patch) =>
    R.review(async () => ({ reviews: [{ ...r, ...patch }] }), "", ctx, [draft]);
  assert.equal((await run({}))[0].verify, query);
  for (const patch of [
    { job: "b" },
    { signal: 2 },
    { query: 4 },
    { criterion: "sales" },
    { term: "unrelated text" },
    { limit: "" },
    { supported: false },
    { alignment: "unrelated" },
  ])
    assert.equal((await run(patch)).length, 0);
});

test("Running an experiment does not confer a title or ownership of its design", () => {
  const fact = "Executed A/B tests to measure customer response.";
  for (const claim of [
    "Experimentation Specialist",
    "Designed A/B tests",
    "Defined success criteria",
    "Ran A/B tests to define success criteria",
  ])
    assert.equal(R.supportedClaims(claim, fact), false);
  assert.equal(
    R.supportedClaims("Ran A/B tests to measure customer response.", fact),
    true,
  );
});
test("The search determines which job evidence appears, even if reviewer picks a different signal", async () => {
  const quote = "Measure coverage and speed for delivery";
  const years = "3–7+ years of operations experience";
  const brief = await R.translate(
    async () => ({
      request: "Find an operator",
      must: [years],
      signals: [years, quote].map((quote) => ({
        quote,
        phrase: "delivery",
        question: "How?",
      })),
      queries: [
        "Find operators with three years",
        "Find candidates who have measured delivery speed and coverage in regional supply chains",
        qs[2],
      ],
    }),
    "",
    { role: "Operator", company: "Test", jd: years + "\n" + quote },
  );
  assert.ok(brief.queries[0].includes(years));
  const [edit] = await R.review(
    async () => ({
      reviews: [
        {
          id: 1,
          job: "j",
          query: 2,
          signal: 1,
          criterion: "delivery speed",
          term: "transit times",
          alignment: "direct",
          supported: true,
          why: "Measured duration",
          limit: "No ownership shown",
        },
      ],
    }),
    "",
    { jobs: [{ id: "j", brief }] },
    [
      {
        job: "j",
        quote: "Measured regional shipping durations",
        after: "Measured transit times",
      },
    ],
  );
  assert.equal(edit.requirement, quote);
  assert.equal(edit.alignment, "transferable");
});

test("A role search cannot be used to imply management tenure from engineering", () => {
  assert.equal(
    R.canClaimRole(
      "6 years building software",
      "Product Manager, AI",
      "4+ years of management",
    ),
    false,
  );
  assert.equal(
    R.canClaimRole(
      "Product Manager",
      "Product Manager, AI",
      "4+ years of management",
    ),
    false,
  );
});

test("Review links the literal criterion to a unique eligible query and excludes the tenure query", async () => {
  const queries = [
    "Find managers with 4+ years in fleet management",
    "Find people working on vehicle routing",
    "Who measures delivery speed?",
  ];
  const ctx = {
    jobs: [
      {
        id: "x",
        role: "Fleet Manager",
        brief: {
          queries,
          signals: queries.map((quote, queryIndex) => ({ queryIndex, quote })),
        },
      },
    ],
  };
  const evidence = "Calculated time spent in transit.";
  const ai = async (key, prompt) => {
    assert.ok(!prompt.includes(queries[0]));
    return {
      reviews: [
        {
          id: 1,
          term: "transit times",
          criterion: "delivery speed",
          alignment: "transferable",
          supported: true,
          why: "Measures time in transit.",
          limit: "Does not show fleet management.",
        },
      ],
    };
  };
  const [e] = await R.review(ai, "", ctx, [
    { job: "x", after: "Measured transit times", quote: evidence },
  ]);
  assert.equal(e.verify, queries[2]);
  assert.equal(e.requirement, queries[2]);
});

test("Reject appended keyword labels", () =>
  assert.equal(
    R.supportedClaims(
      "Built routing software. Skill: route analysis.",
      "Built routing software.",
    ),
    false,
  ));

test("Headlines identify a person without pasting resume bullets or a keyword list", () => {
  assert.ok(
    R.naturalHeadline("Software Engineer | Logistics & Routing | MBA ’28"),
  );
  for (const line of [
    "Engineer | Designed logistics software",
    "Analyst | Reduced errors 20%",
    "MBA | Analyst | Dashboards | Forecasts",
    "Engineer | Model implementation",
  ])
    assert.equal(R.naturalHeadline(line), false);
});
test("Review preserves an entire summary, separate role bullets and existing skill language", async () => {
  const about = "I enjoy working in logistics.\nI care about deliveries.";
  const evidence = P.sources({
    manual: {
      headline: "Software Engineer",
      about,
      experience:
        "Routing Engineer\nJan 2020 - Jan 2021\n• Built route planning software for trucks to reduce empty trips by 20%\n• Tested vehicle routing software for trucks and improved delivery speed by 12%",
    },
  });
  const ctx = {
    evidence,
    targets: P.targets([], evidence),
    pages: [],
    jobs: [
      {
        id: "j",
        role: "Planner",
        brief: {
          queries: ["Find people with logistics software experience"],
          signals: [
            {
              queryIndex: 0,
              phrase: "logistics software",
              quote: "Experience with logistics software",
            },
          ],
        },
      },
    ],
  };
  ctx.jobs[0].brief.signals[0].queryIndex = 1;
  ctx.jobs[0].brief.queries.unshift("Find experienced planners");
  const summary =
    "I build route planning software for trucks. My work helps trucks carry a load more often. I built software that reduced empty trips by 20%.\n\nI also tested vehicle routing software and improved delivery speed by 12%.";
  const generated = [
    ["headline", [1, 6], "Software Engineer | Route Planning"],
    ["about", [6, 7], summary],
    [
      "experience",
      [6],
      "Built route planning software that reduced empty trips by 20%.",
    ],
    [
      "experience",
      [7],
      "Improved delivery speed by 12% in tests of vehicle routing software.",
    ],
    ["skills", [6, 7], "Route planning\nVehicle routing"],
  ];
  const ai = async (k, input) => {
    const data = JSON.parse(input.trim().split("\n").at(-1));
    if (data.candidateFacts)
      return {
        edits: generated.map(([target, facts, after]) => ({
          job: 1,
          target,
          facts,
          after,
        })),
      };
    return {
      reviews: data.candidates.map(({ id, after }) => ({
        id,
        supported: true,
        term: /route planning/i.test(after)
          ? "route planning"
          : "vehicle routing",
        criterion: "logistics software",
        alignment: "transferable",
        why: "Shows work in routing.",
        limit: "No evidence of fleet ownership.",
      })),
    };
  };
  const edits = await R.recommend(ai, "", ctx, [], []);
  assert.deepEqual(
    edits.map((e) => e.section),
    generated.map((g) => g[0]),
  );
  assert.equal(edits[1].before, about);
  assert.equal(edits[1].after, summary);
  assert.equal(edits[2].location, "Routing Engineer · Bullet 1");
  assert.equal(edits[3].location, "Routing Engineer · Bullet 2");
});

test("Remove unsupported launch or prioritization claims while retaining a corroborated outcome", () => {
  const shared = {
    state: "Open",
    job: "j",
    quote: "Ran transport tests and reduced delays by 18%.",
    why: "Routing tests",
  };
  const draft = {
    ...shared,
    section: "about",
    after:
      "I test routes. I chose the priorities for launching tests that reduced delays by 18%.",
  };
  const bullet = {
    ...shared,
    section: "experience",
    after: "Reduced delays by 18% in transport tests.",
  };
  assert.equal(
    R.finishDrafts([draft, bullet])[0].after,
    "I test routes. I reduced delays by 18% in transport tests.",
  );
  assert.equal(R.finishDrafts([draft])[0].after, "I test routes.");
  assert.equal(
    R.finishDrafts([{ ...draft, state: "Applied" }])[0].after,
    draft.after,
  );
});
test("The intended purpose of a tool is not a proven result", () => {
  const e = {
    state: "Open",
    section: "experience",
    quote: "Designed reports to improve routing and detect delays.",
    after: "Improved routing and detected delays by designing reports.",
    why: "Routing",
  };
  assert.equal(
    R.finishDrafts([e])[0].after,
    "Designed reports to improve routing and detect delays.",
  );
});

const X = require("./experiment.cjs");
test("Only verified candidate matches enter the recruiter simulation", () => {
  const rows = [
    { type: "ai", status: "Cited only", quote: "citation" },
    { type: "ai", status: "Found", quote: "verified" },
    { status: "Review" },
    { status: "Incomplete" },
    {
      type: "exa",
      status: "Found",
      rank: 2,
      list: [{ title: "other" }, { title: "match" }],
    },
    { status: "Absent" },
  ];
  assert.deepEqual(
    X.sourcesForAssessment({ rows }).map((x) => x.text),
    ["verified", "match"],
  );
  assert.deepEqual(X.rate(rows), { hits: 2, n: 4, pending: 2, percent: 50 });
  assert.equal(X.rate([{ status: "Incomplete" }]).percent, null);
});
test("Unverified qualifications and inaccessible profiles do not lower readiness", () => {
  const inputs = [
    {
      id: "experience",
      text: "I built a search index using a new approach that reduced latency by 30%.",
    },
    { id: "headline", text: "Search engineer" },
  ];
  const score = X.score(
    inputs,
    p,
    [{ kind: "Unverified", requirement: "Founder" }],
    { pages: [{ unknown: true }] },
  );
  assert.equal(score.value, 100);
  assert.equal(score.coverage, 50);
  assert.equal(X.score([], p, [], {}).value, null);
});
test("Screening stays separate and retests repeat the frozen JD searches after publication", async (t) => {
  const calls = [],
    j = { runs: [] },
    keys = { ai: k.ai };
  t.mock.method(E, "inspect", async (url) => ({ url, unknown: true }));
  t.mock.method(E, "ai", async () => ({
    text: "AMBIGUOUS",
    cites: ["https://example.org/unknown"],
  }));
  const query = t.mock.method(E, "queries", async () => qs);
  t.mock.method(E, "result", async (type, q) => {
    calls.push(q);
    return { q, type, status: "Absent" };
  });
  const run = await X.audit(keys, p, j, {}, {}, () => {});
  assert.equal(run.rows.length, 2);
  assert.deepEqual(run.screening.checks[0].urls, []);
  assert.equal(run.screening.checks[0].status, "Possible namesake");
  const snapshot = structuredClone(run);
  const edit = { published: null };
  j.experiments = [{ id: "g", edits: [edit] }];
  const repeat = () => X.audit(keys, p, j, {}, { experiment: "g" }, () => {});
  await assert.rejects(repeat(), /publication/);
  edit.published = new Date().toISOString();
  const again = await repeat();
  assert.equal(query.mock.callCount(), 1);
  assert.deepEqual(calls.slice(0, 2), calls.slice(2));
  assert.deepEqual(run, snapshot);
  edit.published = null;
  assert.ok(again.changes[0].published);
});
test("Ranked fixes require saved evidence, favor cited pages on ties and cap at three", () => {
  const edit = {
    job: "a",
    section: "experience",
    quote: "Built search",
    after: "Built search tools",
    verify: qs[0],
    requirement: "Search",
    state: "Open",
  };
  const run = {
    inputs: [{ text: edit.quote }],
    queries: qs,
    rows: [{ q: qs[0], status: "Absent", cites: p.links }],
    analysis: {
      gaps: [
        {
          full: { requirement: "Search", text: edit.quote },
          search: { kind: "Unverified" },
        },
      ],
    },
  };
  const fixes = X.rank({ id: "a" }, run, {
    edits: [
      edit,
      edit,
      edit,
      { ...edit, url: p.links[0] },
      { ...edit, quote: "unverified", url: p.links[0] },
    ],
  });
  assert.equal(fixes.length, 3);
  assert.equal(fixes[0].priority, 3);
  assert.equal(fixes.filter((x) => x.cited).length, 1);
});
const D = require("./discovery.cjs");
test("JD-only lock records language translations and appends verified location", async (t) => {
  const queries = [
    "Find software engineers building search infrastructure and LLM applications with API integrations, retrieval benchmarks and indexing expertise",
    ...qs.slice(1),
  ];
  t.mock.method(E, "ai", async (key, input) => {
    assert(!input.includes(p.name));
    return {
      queries,
      terms: ["LLM", "API"],
      location: "Boston",
      translated: ["AI native → LLM"],
      deferred: ["4 years"],
    };
  });
  const l = await D.lock(k.ai, { jd: "AI native in Boston" }, p, 2);
  assert.equal(l.version, 2);
  assert.equal(l.queries.length, 2);
  assert(l.queries.every((x) => x.endsWith("Boston")));
  queries[1] += " high autonomy";
  await assert.rejects(D.lock(k.ai, { jd: "Boston" }, p, 3));
});
test("Discovery reports retrieval, citations, name ambiguity and failure separately", () => {
  const x = {
    status: "Absent",
    type: "ai",
    text: "Other profiles",
    sources: p.links,
    cites: [],
  };
  assert.equal(D.trace(x, p).stage, "Retrieved, not cited");
  assert.equal(D.trace({ ...x, cites: p.links }, p).stage, "Cited only");
  assert.equal(D.trace({ ...x, sources: [] }, p).stage, "Not retrieved");
  assert.equal(D.trace({ ...x, status: "Incomplete" }, p).stage, "Incomplete");
  assert.equal(
    D.capture({ ...x, text: "alias test" }, { ...p, variants: ["alias test"] })
      .status,
    "Review",
  );
  assert.equal(D.match("https://linkedin.com/in/someone", p), "Same domain");
});
test("Comparison counts paired movements, condition drift and uncertainty", () => {
  const row = (trial, status, stage) => ({
    trial,
    status,
    q: "test",
    summary: { stage },
  });
  const base = [
    row(1, "Absent", "Not retrieved"),
    row(2, "Found", "Recommended"),
  ];
  const next = [row(1, "Found", "Recommended"), base[1]];
  assert.equal(D.compare(base, next).signal, "No clear change");
  assert.equal(D.compare(base, next).moves["Not retrieved → Recommended"], 1);
  next[0].model = "changed";
  assert(D.compare(base, next).changed);
});
test("Caps block before dispatch and retention removes detail, including retry history", () => {
  let s = { limits: { run: 0.1, month: 0.15, days: 30 } };
  D.reserve(s, 2, 0, () => {});
  assert.throws(() => D.reserve(s, 2, 0, () => {}));
  assert.throws(() => D.reserve(s, 3, 0, () => {}));
  const x = {
    time: "2000-01-01",
    text: "snippet",
    type: "ai",
    status: "Absent",
    sources: ["https://example.com"],
    history: ["quote"],
  };
  s.jobs = [{ runs: [{ profile: p, rows: [x] }] }];
  assert(D.purge(s));
  assert(!x.text && !x.sources && !x.history);
  assert.equal(x.summary.stage, "Not retrieved");
});
test("Platform recommendations use observed evidence, name credits and public document access", () => {
  const pages = [
    { url: p.links[0], unknown: true },
    { url: "https://devpost.com/project", text: "Alias Name" },
    {
      url: "https://site.example",
      title: "Work",
      text: "Location: Old",
      searchAllowed: false,
    },
    { url: "https://github.com/profile", text: "Example" },
  ];
  const r = {
    id: "sample",
    rows: [],
    queries: qs,
    profile: {
      ...p,
      links: pages.map((x) => x.url),
      variants: ["Alias Name"],
      facts: { location: "Boston" },
    },
    inputs: [
      {
        id: "experience",
        source: "Résumé",
        text: "Built search infrastructure enabling a 23% latency reduction.",
      },
      { id: "headline", text: "Engineer | Student | Developer" },
      { id: "projects", text: "Ranking tool" },
    ],
    screening: { pages },
  };
  const a = D.analytics({ role: "Engineer", lock: { terms: ["search"] } }, r);
  assert.equal(a.fixes.length, 10);
  assert(
    a.fixes.every(
      (f, i) =>
        f.after &&
        f.basis &&
        f.requirements.length &&
        (!i || f.priority <= a.fixes[i - 1].priority),
    ),
  );
  assert(a.surfaces[0].missing.includes("search"));
  assert(
    a.fixes.some(
      (x) => x.action === "Request a change" && x.before === "Alias Name",
    ),
  );
  assert(a.fixes.some((x) => x.location.includes("Document")));
  assert(a.fixes.some((x) => x.location.includes("credit")));
  assert(a.fixes.some((x) => x.after === "Boston"));
});
test("Draft calls exclude comparison data and reject invented experience", async (t) => {
  const quote = "Implemented a retrieval benchmark using Python.";
  t.mock.method(E, "ai", async (_, input) => {
    assert(!input.includes("unrelated person"));
    return {
      edits: [
        "Founder and product manager",
        "Implemented a Python retrieval benchmark.",
      ].map((after) => ({
        after,
        quote,
        url: p.links[0],
        section: "experience",
      })),
    };
  });
  const list = await D.drafts(
    k.ai,
    {},
    {
      inputs: [{ id: "experience", text: quote }],
      screening: { pages: [{ url: p.links[0] }] },
      profile: p,
      queries: qs,
      rows: [{ text: "unrelated person" }],
    },
  );
  assert.equal(list.length, 1);
});
test("Claude records plans, results and citations while Grok retains answer-level coverage", async (t) => {
  const keys = { claude: "fixture", grok: "fixture" };
  t.mock.method(global, "fetch", async (url, opt) => {
    const req = JSON.parse(opt.body);
    assert(!opt.body.includes(p.name));
    const c = url.includes("anthropic");
    if (!c)
      assert.deepEqual(
        req.tools.map((z) => z.type),
        ["web_search", "x_search"],
      );
    return {
      ok: true,
      json: async () =>
        c
          ? {
              stop_reason: "end_turn",
              content: [
                { type: "server_tool_use", input: { query: "search" } },
                {
                  type: "web_search_tool_result",
                  content: [{ url: p.links[0], title: "profile" }],
                },
                {
                  type: "text",
                  text: "Other profiles",
                  citations: [{ url: p.links[0] }],
                },
              ],
            }
          : {
              status: "completed",
              output: [
                {
                  content: [
                    {
                      text: "Other profiles",
                      annotations: [{ url: p.links[0] }],
                    },
                  ],
                },
              ],
            },
    };
  });
  const c = await E.result("claude", qs[0], p, keys),
    g = await E.result("grok", qs[0], p, keys);
  assert.equal(c.calls[0].query, "search");
  assert.equal(c.snippets[0].rank, 1);
  assert.equal(c.status, "Cited only");
  assert.equal(D.trace(g, p).uncertain, true);
  assert.equal(g.status, "Cited only");
});
test("Unverifiable responses and provider errors are incomplete", async (t) => {
  t.mock.method(global, "fetch", async () => ({
    ok: true,
    json: async () => ({ status: "completed", content: [] }),
  }));
  for (const type of ["grok", "claude"])
    assert.equal((await E.result(type, qs[0], p, {})).status, "Incomplete");
});

const V = require("./evaluation.cjs");
const samplePerson = {
  name: "Casey Example",
  links: ["https://example.org/me"],
  variants: ["Case Example"],
};
const sampleJob = {
  id: "jd",
  lock: { version: 1, queries: qs, terms: ["ranking", "search"] },
  runs: [],
};
const evItem = () => ({
  ...V.itemsFor(sampleJob, samplePerson)[0],
  version: 1,
});
const logged = (x, i = evItem()) =>
  V.logRows({ id: "r", time: "2026-01-01" }, i, {
    type: "exa",
    trial: 1,
    ...x,
  });
test("Participants require consent, snapshots version changed labels and query text", () => {
  const input = { name: "Test Person", links: "https://person.example/me" };
  assert.throws(() => V.person(input), /permission/);
  const other = V.person({ ...input, consent: "on" });
  const s = {
    profile: structuredClone(samplePerson),
    jobs: [structuredClone(sampleJob)],
    people: [other],
  };
  const a = { pair_jd_self: "on", ["pair_jd_" + other.id]: "on" };
  const first = V.create(s, a);
  assert.equal(first.items.length, 6);
  assert.deepEqual(
    first.items.slice(0, 3).map((i) => i.detail),
    ["detailed", "plain", "plain"],
  );
  assert.equal(V.create(s, a).version, 1);
  other.links[0] += "/new";
  assert.equal(V.create(s, a).version, 2);
  assert.equal(first.items.at(-1).urls[0], input.links);
  s.jobs[0].lock.queries[1] += " platforms";
  assert.equal(V.create(s, a).version, 3);
  assert.equal(first.items[1].query, qs[1]);
});
test("Success, MRR and repeat spread use first matching rank, including empty trials", () => {
  const hit = { url: samplePerson.links[0] + "?utm_source=test" };
  const rows = [
    ...logged({ list: [{ url: "https://example.org/other" }, hit, hit] }),
    ...logged({ trial: 2, list: [] }),
    ...logged({ trial: 3, status: "Incomplete", error: "timeout" }),
  ];
  assert.equal(rows[0].matchType, "same domain");
  assert.equal(rows[0].match, false);
  const a = V.summarize(rows),
    g = a.groups[0];
  assert.equal(g.n, 2);
  assert.equal(g.failed, 1);
  assert.equal(g.scores.s1.mean, 0);
  assert.equal(g.scores.s3.mean, 0.5);
  assert.equal(g.scores.s10.mean, 0.5);
  assert.equal(g.scores.mrr.mean, 0.25);
  assert.equal(g.scores.s3.spread, Math.sqrt(0.5));
  assert.equal(g.scores.citation, undefined);
  assert.equal(g.scores.recommendation, undefined);
  assert.equal(a.failures.length, 2);
});
test("No citation order inferred as search rank. Conditional citation excludes nonretrieval", () => {
  const base = {
    type: "ai",
    sources: samplePerson.links,
    text: "No candidates listed.",
    hasSources: true,
  };
  const rows = [
    ...logged(base),
    ...logged({
      ...base,
      trial: 2,
      text: "1. Casey Example — Engineer",
      cites: samplePerson.links,
    }),
    ...logged({ ...base, trial: 3, sources: [] }),
  ];
  const a = V.summarize(rows).groups[0];
  assert.equal(a.scores.mrr, undefined);
  assert.equal(a.scores.citation.mean, 0.5);
  assert.equal(a.scores.citation.n, 2);
  assert.equal(a.scores.recommendation.mean, 1 / 3);
  assert.equal(rows[0].failure, "Retrieved but not cited");
  assert.equal(rows[1].failure, null);
  assert.equal(rows[2].failure, "Not retrieved");
});
test("Identity confusion precedes drift, errors override all other tags", () => {
  const x = {
    type: "claude",
    calls: [{ query: "football coaches" }],
    snippets: [
      { title: "Casey Example", url: "https://different.example/", rank: 1 },
    ],
  };
  assert.equal(logged(x)[0].failure, "Identity confusion");
  assert.equal(logged({ ...x, snippets: [] })[0].failure, "Query drift");
  assert.equal(logged({ ...x, error: "timeout" })[0].failure, "Incomplete run");
  assert.equal(
    logged({
      ...x,
      snippets: [{ url: "https://example.org/me?id=another" }],
    })[0].match,
    false,
  );
});
test("Matched evaluation versions only. Log alone reproduces deltas after retention", () => {
  const a = { version: 1, id: "r", log: logged({ list: [] }) },
    b = {
      version: 1,
      id: "s",
      log: logged({ list: [{ url: samplePerson.links[0] }] }).map((z) => ({
        ...z,
        runId: "s",
      })),
    };
  const set = { version: 1, runs: [a, b] };
  assert.equal(V.report(set, b).groups[0].delta.s1, 1);
  V.purge({ evaluations: [set] }, true);
  assert.equal(b.log[0].url, null);
  assert.equal(V.report(set, b).groups[0].delta.mrr, 1);
  b.version = 2;
  assert.throws(() => V.report(set, b), /versions/);
  assert.throws(() => V.summarize([...a.log, ...b.log]));
});
test("Group evaluation shares provider requests without sending participant information", async (t) => {
  const a = V.person({
    name: "Ally Person",
    links: "https://ally.example/",
    consent: "on",
  });
  const s = { jobs: [sampleJob], profile: samplePerson, people: [a] };
  const set = V.create(s, { pair_jd_self: "on", ["pair_jd_" + a.id]: "on" });
  const calls = t.mock.method(E, "result", async (type, q, p) => {
    assert.deepEqual(p.links, []);
    assert(qs.includes(q));
    return { status: "Absent", text: "No results", sources: [], cites: [] };
  });
  await V.execute(s, set, { ai: k.ai }, 2, () => {});
  assert.equal(calls.mock.callCount(), 6);
  assert.equal(set.runs[0].log.length, 12);
  assert.equal(V.report(set, set.runs[0]).groups.length, 2);
});
test("Personal history reuses frozen labels until the profile changes", () => {
  const s = {},
    j = structuredClone(sampleJob);
  function sample(id) {
    return {
      id,
      profile: structuredClone(samplePerson),
      time: "2026-01-01",
      queries: qs,
      rows: qs.map((q) => ({ q, type: "exa", list: [], status: "Absent" })),
    };
  }
  const a = sample("a"),
    b = sample("b"),
    c = sample("c");
  V.attach(s, j, a);
  V.attach(s, j, b);
  V.attach(s, j, b);
  assert.equal(s.evaluations[0].runs.length, 2);
  c.profile.variants.push("Another alias");
  V.attach(s, j, c);
  assert.equal(c.evalVersion, 2);
  assert.equal(s.evaluations[1].runs.length, 1);
});
test("A pilot with 3 participants and 30 queries fits one local set and enforces the cap", async (t) => {
  const people = ["One", "Two"].map((name, i) =>
    V.person({
      name: "Tester " + name,
      consent: "on",
      links: "https://test.example/" + i,
    }),
  );
  const jobs = Array.from({ length: 10 }, (_, i) => ({
    ...sampleJob,
    id: "job" + i,
    lock: { ...sampleJob.lock, queries: qs.map((q) => q + " in market " + i) },
  }));
  const s = { people, jobs, profile: samplePerson };
  const set = V.create(
    s,
    Object.fromEntries(
      jobs.flatMap((j) =>
        ["self", ...people.map((p) => p.id)].map((id) => [
          "pair_" + j.id + "_" + id,
          "on",
        ]),
      ),
    ),
  );
  assert.equal(set.items.length, 90);
  assert.equal(V.overview(s)[0].queries, 30);
  const calls = t.mock.method(E, "result", async () => ({
    list: [],
    status: "Absent",
  }));
  await assert.rejects(
    V.execute(s, set, k, 3, () => {}),
    /cap exceeded/,
  );
  assert.equal(calls.mock.callCount(), 0);
  s.limits = { run: 6, month: 10, days: 30 };
  await V.execute(s, set, k, 3, () => {});
  assert.equal(calls.mock.callCount(), 180);
  assert.equal(set.runs[0].log.length, 540);
});

const Search8 = require("./search.cjs");
test("Automatic shortlists need a matching citation and a positive list entry", () => {
  const x = {
    type: "ai",
    text: "2. **" + p.name + "** " + p.links[0],
    cites: p.links,
    sources: p.links,
    status: "Review",
  };
  const listed = Search8.classify({ ...x }, p);
  assert.equal(listed.status, "Found");
  assert.equal(listed.rank, 2);
  assert.equal(
    Search8.classify({ ...x, cites: ["https://example.org/"] }, p).status,
    "Review",
  );
  assert.equal(
    Search8.classify({ ...x, text: "Not recommended: " + p.name }, p).status,
    "Review",
  );
  assert.equal(
    Search8.classify({ ...x, text: "No matches" }, p).status,
    "Cited only",
  );
});
test("Run search isolates models and methods, reuses queries, and needs no edit log", async (t) => {
  const B = require("./providers.cjs"),
    s = { profile: p, jobs: [] },
    j = {
      id: "j",
      company: "Example",
      role: "Engineer",
      jd: "Find engineers",
      runs: [],
    };
  const keys = { claude: "example", exa: "example" };
  const gen = [],
    calls = [],
    exa = [];
  const plan = [
    "Find software engineers building search infrastructure and LLM applications with API integrations, retrieval benchmarks and indexing expertise",
    "Search engineers building APIs",
  ];
  t.mock.method(E, "inspect", async (url) => ({
    url,
    text: "Search engineering",
  }));
  t.mock.method(B, "json", async (type, key, input) => {
    assert.equal(type, "claude");
    if (input.includes("shortlist")) {
      assert.match(input, /built ranking/);
      return { shortlist: [2, 1] };
    }
    assert(!input.includes(p.name));
    gen.push(input);
    return { queries: plan };
  });
  t.mock.method(E, "result", async (type, q) => {
    calls.push(type);
    return { type, q, text: "None", status: "Absent", sources: [], cites: [] };
  });
  t.mock.method(E, "exa", async (key, q, detailed) => {
    exa.push(q);
    assert(detailed);
    return [
      { title: p.name, url: p.links[0], evidence: "built ranking" },
      { title: "Other", url: "https://example.org/" },
    ];
  });
  const run = (method) =>
    Search8.run(s, j, keys, { model: B.models.claude, method }, () => {});
  const a = await run("native");
  assert.equal(calls.length, 2);
  assert(calls.every((c) => c === "claude"));
  assert.equal(exa.length, 0);
  const b = await run("exa");
  assert.equal(calls.length, 2);
  assert.equal(exa.length, 2);
  assert.equal(b.rows[0].rank, 2);
  const log = s.evaluations.find((e) => e.version === b.evalVersion).runs[0]
    .log;
  assert.equal(log.length, 4);
  assert.equal(log[0].rank, 1);
  assert(log[0].recommended);
  const again = await run("native");
  assert.equal(gen.length, 1);
  assert.match(gen[0], /exactly two/);
  assert.deepEqual(a.queries, plan);
  assert(Search8.compatible(a, again));
  assert(!Search8.compatible(a, b));
  assert.deepEqual(a.queries, b.queries);
  assert.equal(again.rows.length, 2);
  s.profile = { ...p, links: ["https://example.org/changed"] };
  assert(!Search8.compatible(a, await run("native")));
});
test("Missing provider credentials cannot silently fall back to another model", async () => {
  const s = { profile: p },
    j = { jd: "JD", runs: [] };
  await assert.rejects(
    Search8.run(s, j, k, { model: "unsupported", method: "native" }),
    /Select a model/,
  );
  await assert.rejects(
    Search8.run(s, j, { ai: k.ai }, { model: E.model, method: "exa" }),
    /Exa/,
  );
  assert.equal(j.runs.length, 0);
});

const Opt = require("./optimize.cjs");
function comparisonRun() {
  return {
    id: "test",
    queries: qs,
    profile: p,
    screening: { pages: [{ url: p.links[0], unknown: true }] },
    inputs: [
      {
        id: "experience",
        text: "Built search evaluation benchmarks that measured relevance.",
      },
    ],
    rows: qs.map((q) => ({
      q,
      trial: 1,
      type: "ai",
      method: "exa",
      status: "Absent",
      snippets: [
        {
          url: "https://example.com/other",
          title: "PRIVATE_FIXTURE search evaluation",
          snippet: "ranking",
        },
        { url: "https://example.org/other", title: "Marketing director" },
      ],
      shortlist: [1],
      filterReason: "Looked for demonstrated search experience.",
    })),
  };
}
test("Query analysis distinguishes explicit filtering from native page evidence", () => {
  const r = comparisonRun();
  r.rows.push({
    ...r.rows[0],
    trial: 2,
    error: "timeout",
    status: "Incomplete",
  });
  r.rows[1] = {
    ...r.rows[1],
    method: "native",
    text: "1. Test profile [project](https://example.com/other)",
    cites: ["https://example.org/other"],
  };
  const [exa, native] = Opt.analyze(r);
  assert.equal(exa.usable, 1);
  assert.equal(exa.explicit, true);
  assert.equal(exa.returned.count, 2);
  assert.equal(exa.selected.count, 1);
  assert.equal(exa.other.count, 1);
  assert.equal(native.explicit, false);
  assert.equal(native.selected.count, 1);
  assert.deepEqual(native.selected.terms, [["search", 1]]);
  assert(!JSON.stringify(exa).includes("PRIVATE_FIXTURE"));
});
test("Optimizer uses selected model and per-query aggregates, preserves original run, rejects invented experience", async (t) => {
  const r = comparisonRun(),
    before = structuredClone(r),
    B = require("./providers.cjs");
  t.mock.method(B, "json", async (type, key, input, id) => {
    assert.equal(type, "grok");
    assert.equal(id, B.models.grok);
    assert.equal(key, "mock");
    assert(!input.includes("PRIVATE_FIXTURE"));
    assert(!input.includes("example.org/other"));
    const data = JSON.parse(input.split("\n").at(-1));
    assert.equal(data.observations[1].candidates.recommended.length, 1);
    assert.equal(data.observations[2].candidates.filtered.length, 1);
    return {
      explanations: [1, 2, 3].map((queryIndex) => ({
        queryIndex,
        intent: "Intent",
        filter: "Evidence",
        advice: "Advice",
      })),
      edits: [
        "Founded a team as product manager.",
        "Measured relevance by building search evaluation benchmarks.",
      ].map((after) => ({
        queryIndex: 3,
        after,
        why: "Makes the method clear",
        quote: r.inputs[0].text,
        section: "experience",
        url: p.links[0],
      })),
    };
  });
  const out = await Opt.generate(
    { grok: "mock" },
    { jd: "Search engineer" },
    r,
    B.models.grok,
  );
  assert.equal(out.drafts.length, 1);
  assert.equal(out.drafts[0].queryIndex, 3);
  assert.equal(out.optimization.explanations.length, 3);
  assert.deepEqual(r, before);
  await assert.rejects(Opt.generate({}, {}, r, B.models.grok), /connected/);
});
test("Technical suggestions trace phrases to evidence and scope crawler edits to a website", () => {
  const r = comparisonRun();
  r.screening.pages[0].searchAllowed = false;
  const cards = Opt.technical(r, Opt.analyze(r));
  assert(cards.some((c) => c.queryIndex && c.copy === r.inputs[0].text));
  assert(!cards.some((c) => c.copy?.includes("OAI-SearchBot")));
  r.screening.pages.push({
    url: "https://example.com/profile",
    searchAllowed: false,
  });
  const site = Opt.technical(r, Opt.analyze(r));
  assert(
    site.some(
      (c) =>
        c.copy?.includes("Allow: /profile$") &&
        c.refs[0][1].includes("openai.com"),
    ),
  );
  assert(site.some((c) => c.copy?.includes("ProfilePage")));
  assert(site.every((c) => c.refs.length));
});
test("Search criterion is captured separately and cannot qualify as a candidate", () => {
  const row = Search8.classify(
    {
      type: "ai",
      status: "Absent",
      text: "No candidates.\nFILTER: Required a documented project.",
      cites: [],
    },
    p,
  );
  assert.equal(row.filterReason, "Required a documented project.");
  assert.equal(row.text, "No candidates.");
});
test("Own retrieved profile omitted from Exa is distinguished from an absent URL", () => {
  const r = comparisonRun();
  r.rows[0].snippets[1].url = p.links[0];
  const a = Opt.analyze(r);
  assert.equal(a[0].attempts[0].outcome, "Filtered out");
  assert.equal(a[1].attempts[0].outcome, "No matching link");
  assert.deepEqual(a[0].other.platforms, [["LinkedIn", 1]]);
});

test("Native comparison ignores job postings and preserves candidate work and outcomes together", () => {
  const r = comparisonRun();
  r.rows = r.rows.map((x, i) => ({
    q: x.q,
    trial: 1,
    type: "ai",
    status: "Absent",
    cites: ["https://example.org/alex", "https://example.org/other"],
    text:
      i === 0
        ? "I couldn't identify specific individuals. Here are job openings instead.\n1. **Product Manager at Sample** is hiring."
        : "1. **Alex Sample**, product manager, improved conversion with AI search by 29%. https://example.org/alex\n2. **Other Person**, software engineer, developed APIs. https://example.org/other",
  }));
  const [ads, people] = Opt.analyze(r);
  assert(ads.candidates.jobListings);
  assert.deepEqual(ads.candidates.recommended, []);
  const first = people.candidates.recommended[0];
  assert.equal(first.role, "product manager");
  assert(first.measures.includes("conversion"));
  assert(!first.work.includes("developer tools"));
  assert(!JSON.stringify(people.candidates).match(/Alex|Sample|29%/));
  assert.equal(people.candidates.filtered.length, 0);
});
test("One platform card per point preserves bullet numbers and merges technical advice", () => {
  const base = {
    platform: "LinkedIn",
    url: p.links[0],
    section: "experience",
    location: "LinkedIn · Engineer · Bullet 1",
    proof: "Measured search relevance in the product.",
    after: "Search relevance improved by 5%.",
  };
  const f = [
    base,
    {
      ...base,
      location: "LinkedIn · Other heading",
      after: "I measured relevance.",
    },
    {
      ...base,
      location: "LinkedIn · Engineer · Bullet 2",
      after: "Search relevance improved by 15%.",
      proof: "The new tool raised relevance by 15%.",
    },
    {
      ...base,
      section: "about",
      location: "LinkedIn · Full About section",
      after: "I work in search.",
    },
  ];
  const list = Opt.consolidate(
    f,
    [
      {
        url: p.links[0],
        title: "Use “search” in LinkedIn About",
        copy: "I work in search.",
        refs: [Opt.docs.language],
      },
    ],
    [],
  );
  assert.equal(list.length, 3);
  assert(list[1].title.endsWith("Bullet 2"));
  assert(list[2].note.includes("search"));
  assert.equal(list[2].refs.length, 1);
});
test("A saved three-query job runs its first two once each without changing its historical plan", async (t) => {
  const calls = [],
    j = { id: "t", jd: "JD", lock: { queries: qs, version: 1 }, runs: [] },
    s = { profile: p };
  t.mock.method(E, "inspect", async (url) => ({ url, unknown: true }));
  t.mock.method(E, "result", async (type, q) => {
    calls.push(q);
    return { type, q, text: "No people found", status: "Absent", cites: [] };
  });
  const r = await Search8.run(
    s,
    j,
    k,
    { model: E.model, method: "native" },
    () => {},
  );
  assert.deepEqual(calls, qs.slice(0, 2));
  assert.equal(j.lock.queries.length, 3);
  assert.equal(r.version, 2);
  assert.equal(r.trials, 1);
  assert.equal(s.spend.amount, 100);
  assert.equal(s.evaluations[0].items.length, 2);
});

test("Comparison ties the right person's evidence to a source bullet before writing", async (t) => {
  const r = comparisonRun(),
    B = require("./providers.cjs");
  const quote =
    "Implemented product search suggestions that recovered 42% of failed searches.";
  r.inputs[0].text =
    quote + "\nImplemented a security feature for account recovery.";
  r.rows[1] = {
    q: qs[1],
    type: "ai",
    method: "native",
    trial: 1,
    status: "Absent",
    cites: ["https://example.org/alex", "https://example.org/dana"],
    text: [
      "1. **Alex Fixture**, product manager, implemented AI search to reduce zero search results by 91% and improve conversion. https://example.org/alex",
      "2. **Dana Person**, engineer, implemented AI search to reduce failed searches. https://example.org/dana",
      "3. **Morgan Example**, product manager, implemented product search to recover failed searches.",
      "4. **Example Team**, product manager, implemented product search to recover failed searches.",
    ].join("\n"),
  };
  const after =
    "Recovered 42% of failed searches by implementing product search suggestions.";
  t.mock.method(B, "json", async (type, k, input) => {
    const { comparisons, observations } = JSON.parse(input.split("\n").at(-1));
    assert.equal(observations[1].candidates.recommended.length, 2);
    assert.equal(comparisons.length, 1);
    const m = comparisons[0];
    assert.equal(m.quote, quote);
    assert.equal(m.peer.role, "product manager");
    assert.equal(
      m.peer.wording["unsuccessful searches"],
      "zero search results",
    );
    assert(m.peerOnly.includes("conversion"));
    assert(!input.includes("Alex Fixture") && !input.includes("91%"));
    const draft = {
      queryIndex: "2",
      comparisonId: m.id,
      quote,
      section: "experience",
      url: p.links[0],
      why: "Generic",
      after,
    };
    return {
      explanations: [],
      edits: [
        { ...draft, after: "Reduced zero search results by 42%." },
        { ...draft, after: after + " Improved conversion." },
        { ...draft, after: after + " Informed product prioritization." },
        { ...draft, after: "Reduced failed searches by 42%." },
        { ...draft, comparisonId: "different", after: after + " Other." },
        { ...draft, queryIndex: 3, after: after + " Wrong query." },
        draft,
      ],
    };
  });
  const out = await Opt.generate(
    { grok: "mock" },
    { jd: "Search product management", role: "Product Manager" },
    r,
    B.models.grok,
  );
  assert.equal(out.drafts.length, 1);
  assert.equal(out.drafts[0].after, after);
  assert.match(
    out.drafts[0].why,
    /product manager.*zero search results.*42% of failed searches/,
  );
  assert.equal(out.optimization.compared, 1);
});
test("Broad keyword overlap, rejected profiles and job listings do not create comparison matches", () => {
  const r = comparisonRun(),
    C = require("./comparison.cjs");
  r.inputs[0].text =
    "Implemented a product search tool to recover failed searches.";
  r.rows[1].snippets = [
    {
      url: "https://example.org/a",
      title: "CEO working on AI search and security adoption.",
    },
    {
      url: "https://example.org/b",
      title:
        "Product manager, implemented product search to recover failed searches.",
    },
  ];
  const job = { role: "Product manager", jd: "AI search" };
  assert.deepEqual(C.rank(job, Opt.analyze(r), r.inputs), []);
  r.rows[1].shortlist = [2];
  const matched = C.rank(job, Opt.analyze(r), r.inputs);
  assert.equal(matched.length, 1);
  assert.equal(matched[0].queryIndex, 2);
  r.rows[1].expired = true;
  assert.deepEqual(C.rank(job, Opt.analyze(r), r.inputs), []);
});

test("Experience labels come from a unique source bullet and reset at the next role", () => {
  const text = [
    "Software Developer",
    "Jan 2018 - Feb 2020",
    "• Shipped internal tools.",
    "Infrastructure Engineer",
    "Full-time",
    "Sep 2021 - Jun 2023",
    "Hybrid",
    "• Built a monitoring system.",
    "",
    "• Reduced errors in mobile applications by 21%.",
  ].join("\n");
  assert.equal(
    R.experienceLocation(text, "Reduced errors in mobile applications by 21%."),
    "Infrastructure Engineer · Bullet 2",
  );
  assert.equal(
    R.experienceLocation(text, "• Shipped internal tools."),
    "Software Developer · Bullet 1",
  );
  assert.equal(
    R.experienceLocation(
      text + "\n• Shipped internal tools.",
      "Shipped internal tools.",
    ),
    undefined,
  );
  assert.equal(
    R.experienceLocation(
      "No heading\n• Built a monitoring system.",
      "Built a monitoring system.",
    ),
    undefined,
  );
  const edits = D.validateEdits(
    {
      edits: [
        {
          url: p.links[0],
          section: "experience",
          location: "Wrong role · Bullet 4",
          quote: "Reduced errors in mobile applications by 21%.",
          after: "Reduced mobile application errors by 21%.",
          why: "Clarifies the result.",
        },
      ],
    },
    [{ id: "experience", text }],
    [{ url: p.links[0] }],
  );
  assert.equal(edits[0].location, "Infrastructure Engineer · Bullet 2");
});
test("A blocked LinkedIn page doesn't turn saved work into an access warning or an unchanged draft", () => {
  const r = comparisonRun();
  const job = { role: "Engineer", jd: "Design quality metrics." };
  r.inputs[0].text = [
    "Platform Engineer",
    "Feb 2022 - Present",
    "• Fixed issues.",
    "• Designed quality metrics for reliability dashboards.",
    "• Improved release efficiency by reducing deployment time by 35% using automated tests.",
  ].join("\n");
  r.inputs[0].source = "LinkedIn export · Experience";
  r.queries = ["Platform engineer quality metrics"];
  r.plan = { terms: ["quality metrics", "deployment", "tests"] };
  r.rows = [];
  const result = D.analytics(job, r);
  Opt.enrich(r, result, job);
  const items = result.suggestions.filter((e) => e.platform === "LinkedIn");
  assert(
    !JSON.stringify(items).match(
      /Signed-out access|selectable public text|Public work example|Profile links|Document to public/,
    ),
  );
  const bullet = items.find((x) => x.title === "Platform Engineer · Bullet 3");
  assert.equal(
    bullet.after,
    "Reduced deployment time by 35% using automated tests.",
  );
  assert.notEqual(bullet.before, bullet.after);
  assert(
    items.some(
      (f) =>
        f.title === "Platform Engineer · Bullet 2" &&
        !f.after &&
        f.note.includes("Move"),
    ),
  );
});
test("Short candidate insights use specific evidence and only compare explicitly omitted profiles", () => {
  const r = comparisonRun();
  const row = r.rows[0];
  row.snippets[0].title =
    "Product manager who measured conversion rates for AI search";
  row.snippets[1].title = "Engineer building developer tools";
  const C = require("./candidates.cjs");
  const a = Opt.analyze(r)[0];
  a.interpretation = {
    filter: "Here is the full search prompt ".repeat(20) + "AI search",
  };
  const note = C.brief(a);
  assert.match(note, /AI search.*conversion rates/);
  assert.match(note, /skipped.*developer tools/);
  assert(note.split(/\s+/).length <= 25);
  assert(!note.includes("search prompt"));
  delete row.shortlist;
  assert(!C.brief(Opt.analyze(r)[0]).includes("skipped"));
});

test("A list of uncited names backed only by careers pages cannot inform profile edits", () => {
  const r = comparisonRun();
  r.queries = ["Find engineers who evaluated AI agents"];
  r.rows = [
    {
      type: "ai",
      q: r.queries[0],
      method: "native",
      status: "Absent",
      sources: ["https://example.com/careers/jobs/1"],
      cites: [],
      text: "1. **Sam Example**, product manager, evaluated AI agents with LLM judging. https://linkedin.com/in/example2",
    },
  ];
  r.inputs[0].text =
    "Search Engineer\n• Built a catalog.\n• Used weekly A/B testing on search results, improving model accuracy by 12%.";
  const a = { fixes: [] };
  Opt.enrich(r, a, {
    role: "Product Manager",
    jd: "Evaluate AI agents and LLMs using quality metrics.",
  });
  assert.equal(a.insights[0].candidates.recommended.length, 0);
  assert.match(a.guidance[0].text, /job ads/);
  assert.match(a.guidance[1].text, /AI agents and LLMs/);
  assert.match(
    a.guidance[2].text,
    /Search Engineer · Bullet 2.*12%.*weekly A\/B testing/,
  );
  assert(!JSON.stringify(a.guidance).includes("LLM judging"));
});
test("Cited method differences check the whole saved profile, preserve related metrics and include a local source", () => {
  const r = comparisonRun();
  const url = "https://example.org/person";
  r.queries = ["Find engineers who evaluate search quality"];
  r.rows = [
    {
      type: "ai",
      q: r.queries[0],
      method: "native",
      status: "Absent",
      sources: [url],
      cites: [url],
      text:
        "1. **Sam Example**, engineer, evaluated search quality using LLM judging, IR metrics and A/B testing. " +
        url,
    },
  ];
  r.inputs[0].text =
    "Data Scientist\n• Used weekly A/B testing on search results to evaluate recall, improving model accuracy by 15%.";
  const a = { fixes: [] };
  Opt.enrich(r, a, { jd: "Evaluate search quality." });
  assert.equal(a.guidance[0].url, url);
  assert(!JSON.stringify(a.insights[0].candidates).includes(url));
  assert.match(
    a.guidance[1].text,
    /recall and A\/B testing.*find LLM judging in/,
  );
  r.inputs.push({ id: "projects", text: "Built a pipeline for LLM judging." });
  Opt.enrich(r, a, { jd: "Evaluate search quality." });
  assert(!a.guidance.some((x) => x.label === "Difference"));
});
test("OpenAI receives the recruiter sentence as input, with format instructions separate from recorded tool queries", async (t) => {
  let body;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    body = JSON.parse(options.body);
    return new Response(
      JSON.stringify({
        status: "completed",
        output: [
          {
            type: "web_search_call",
            status: "completed",
            action: {
              type: "search",
              queries: ["search quality engineers"],
              sources: [],
            },
          },
          {
            type: "message",
            content: [{ text: "No matches", annotations: [] }],
          },
        ],
      }),
    );
  });
  const x = await E.result("ai", qs[0], p, k);
  assert.equal(body.input, qs[0]);
  assert.match(body.instructions, /numbered list/);
  assert.deepEqual(x.calls[0].queries, ["search quality engineers"]);
  assert.equal(x.q, qs[0]);
});
test("Old keyword chains get a distinct version and natural requests are reused once per search", async (t) => {
  const keyword = [
    "Product Manager search platform advertising analytics US business metrics design customer data",
    "Product Manager AI agents platform ads",
  ];
  const plan = { version: 4, queries: keyword };
  const next = [
    "Find product managers who tested search features and measured the effect on shopping conversion.",
    "Who built search products for shoppers?",
  ];
  const j = {
      id: "job",
      company: "Sample",
      role: "PM",
      jd: "Search for shopping",
      runs: [],
      lock: plan,
    },
    s = { profile: p };
  const B = require("./providers.cjs");
  let generated = 0;
  t.mock.method(B, "json", async () => {
    generated++;
    return { queries: next };
  });
  await assert.rejects(
    D.lock(k.ai, j, p, 1, async () => ({ queries: keyword })),
    /quality check/,
  );
  t.mock.method(E, "inspect", async (url) => ({ url, unknown: true }));
  t.mock.method(E, "result", async (type, q) => ({
    q,
    type,
    text: "No matches",
    status: "Absent",
    sources: [],
    cites: [],
  }));
  for (let i = 0; i < 2; i++) {
    const run = await Search8.run(
      s,
      j,
      k,
      { model: E.model, method: "native" },
      () => {},
    );
    assert.equal(run.version, 5);
    assert.deepEqual(
      run.rows.map((x) => x.q),
      next,
    );
  }
  assert.equal(generated, 1);
  assert.deepEqual(j.lock.queries, keyword);
});

const Position = require("./positioning.cjs");
function sharedFixtures(t) {
  const s = {
    profile: p,
    material: {
      manual: {
        experience:
          "Private baseline built developer tools and evaluation dashboards.",
      },
    },
    jobs: ["First", "Second"].map((id) => ({
      id,
      role: "Product Manager",
      company: id,
      jd:
        "Find a product manager building technical search tools and evaluating relevance for " +
        id +
        ".",
      runs: [],
    })),
  };
  const request = {
    targets: ["Second", "First"],
    method: "native",
    model: E.model,
  };
  const brief =
    "Product managers building search tools and evaluating relevance with online experiments.";
  const queries = [
    "Product managers who evaluated search quality",
    "Product managers who evaluated search relevance",
  ];
  const noop = () => {};
  const calls = [];
  t.mock.method(E, "inspect", async (url) => ({ url, unknown: true }));
  t.mock.method(
    require("./providers.cjs"),
    "json",
    async (type, key, input) => {
      assert(!input.includes(p.name) && !input.includes("Private baseline"));
      calls.push(input);
      return input.includes("controlled Exa")
        ? {
            template: "Product managers who evaluated {skill}",
            phrases: ["search quality", "search relevance"],
          }
        : { brief, notes: "One role emphasizes enterprise customers." };
    },
  );
  t.mock.method(E, "result", async (type, q, prof, keys, m, options) => {
    calls.push({ type, q, options });
    return {
      type,
      q,
      sources: p.links,
      cites: p.links,
      calls: [{ queries: ["search relevance PM"] }],
      text: "1. " + p.name + " — Built search tools " + p.links[0],
      status: "Review",
      hasSources: true,
    };
  });
  return { s, request, brief, queries, noop, calls };
}
test("Shared briefs are reviewed before a blind search and versioned independently of their jobs", async (t) => {
  const { s, request, brief, noop, calls } = sharedFixtures(t);
  await assert.rejects(Position.run(s, request, k, noop), /combined brief/);
  const preview = await Position.prepare(s, request, k, noop);
  assert.equal(preview.brief, brief);
  assert(calls[0].includes("First") && calls[0].includes("Second"));
  const approved = {
    ...request,
    brief: brief + " Experience with online testing preferred.",
    selection: preview.key,
  };
  const ids = await Position.run(s, approved, k, noop);
  const g = s.groups[0],
    r = g.runs[0];
  assert.equal(ids[0], g.id);
  assert(s.jobs.every((j) => !j.runs.length));
  assert.equal(calls.length, 2);
  assert.equal(calls[1].q, approved.brief);
  assert.equal(calls[1].options.maxCalls, 4);
  assert(!calls[1].options.instructions.includes("FILTER:"));
  assert.equal(r.rows[0].status, "Found");
  assert.equal(r.rows[0].rawAnswer, r.rows[0].text);
  assert.equal(Position.order(r.rows[0])[0].position, 1);
  assert.equal((await Position.prepare(s, request, k, noop)).reused, true);
  await Position.run(s, approved, k, noop);
  assert.equal(r.evalVersion, g.runs[1].evalVersion);
  await Position.run(s, { ...approved, brief }, k, noop);
  assert.equal(s.groups.length, 2);
  assert.notEqual(s.groups[0].runs[0].evalVersion, r.evalVersion);
  await assert.rejects(
    Position.run(s, { ...approved, brief: brief + p.name }, k, noop),
    /name/,
  );
  s.jobs[0].jd += " Revised";
  await assert.rejects(Position.run(s, approved, k, noop), /combined brief/);
  D.purge(s, true);
  assert(!r.rows[0].rawAnswer);
});
test("Single and separate searches delegate the original jobs without preparing new terms", async (t) => {
  const { s, request, noop, calls } = sharedFixtures(t);
  await Position.run(s, { ...request, targets: ["First"] }, k, noop);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].q, s.jobs[0].jd);
  await Position.run(s, { ...request, scope: "separate" }, k, noop);
  assert.deepEqual(
    calls.slice(1).map((x) => x.q),
    s.jobs.map((j) => j.jd),
  );
  assert(!s.groups);
});
test("Two controlled Exa lookups and a separate name search never count as recommendations", async (t) => {
  const { s, request, queries, noop, calls } = sharedFixtures(t);
  const lookups = [];
  t.mock.method(E, "exa", async (key, q, detailed, scope) => {
    lookups.push([q, scope]);
    return q === queries[1] ? [] : [{ title: "Profile", url: p.links[0] }];
  });
  const a = { ...request, targets: ["First"], method: "exa" };
  await Position.run(s, a, k, noop);
  const r = s.jobs[0].runs[0];
  assert.deepEqual(
    lookups.map((x) => x[0]),
    [...queries, p.name],
  );
  assert.equal(lookups[2][1], "web");
  assert.equal(r.rows[0].rank, 1);
  assert.equal(r.rows[0].identity.results[0].known, true);
  assert(r.rows.every((x) => x.status !== "Found"));
  assert(
    s.evaluations[0].runs[0].log.every(
      (x) =>
        x.recommended === null &&
        x.cited === null &&
        x.failure !== "Retrieved but not cited",
    ),
  );
  assert.equal(Opt.analyze(r)[0].attempts[0].outcome, "Found only");
  assert.match(Position.diagnosticNotes(r)[0].text, /at #1/);
  await Position.run(s, a, k, noop);
  assert.equal(calls.length, 1);
  assert.equal(s.jobs[0].runs.at(-1).evalVersion, r.evalVersion);
  D.purge(s, true);
  assert(!r.rows[0].identity);
});
test("Native provider actions record the returned queries and pages, preserving multiple searches", async (t) => {
  const seen = [];
  t.mock.method(globalThis, "fetch", async (url, o) => {
    const body = JSON.parse(o.body);
    seen.push(body);
    const site = "https://example.com/test";
    const output = ["query1", "query2"].map((query) => ({
      type: "web_search_call",
      status: "completed",
      action: { type: "search", query, sources: [{ url: site }] },
    }));
    const content = ["query1", "query2"].flatMap((query, i) => [
      {
        type: "server_tool_use",
        name: "web_search",
        input: { query },
        id: "c" + i,
      },
      {
        type: "web_search_tool_result",
        tool_use_id: "c" + i,
        content: [{ title: "Results", url: site }],
      },
    ]);
    return Response.json({
      status: "completed",
      stop_reason: "end_turn",
      output: [
        ...output,
        { type: "message", content: [{ text: "No matches" }] },
      ],
      content: [...content, { type: "text", text: "No matches" }],
    });
  });
  for (const type of ["ai", "claude"]) {
    const r = await E.result(
      type,
      "Original posting",
      p,
      { ...k, claude: "mock" },
      undefined,
      { instructions: "Find people", maxCalls: 4 },
    );
    assert.equal(r.calls.length, 2);
    assert.deepEqual(r.calls[0].urls, ["https://example.com/test"]);
    assert(!JSON.stringify(seen.at(-1)).includes(p.name));
  }
  assert.equal(seen[0].max_tool_calls, 4);
  assert.equal(seen[1].tools[0].max_uses, 4);
});

test("Native response preserves inline source annotations without changing the provider answer", async (t) => {
  const input = "1. Morgan Example — Built a product search benchmark.";
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      status: "completed",
      output: [
        {
          type: "web_search_call",
          status: "completed",
          action: {
            type: "search",
            query: "product search engineer",
            sources: [{ url: p.links[0] }],
          },
        },
        {
          type: "message",
          content: [
            {
              text: input,
              annotations: [
                {
                  url: p.links[0],
                  start_index: input.length - 1,
                  end_index: input.length,
                },
              ],
            },
          ],
        },
      ],
    }),
  );
  const row = await E.result(
    "ai",
    "Source people for product search",
    p,
    k,
    E.model,
    { maxCalls: 4, instructions: "Search" },
  );
  assert.equal(row.text, input);
  assert.equal(
    Position.order({ ...row, text: row.linkedText })[0].url,
    p.links[0],
  );
  assert.deepEqual(
    Position.order({ text: "1. Test User https://example.org", cites: [] }),
    [],
  );
});
