const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  { spawn } = require("node:child_process");
const Pages = require("./pages.cjs"),
  P = require("./providers.cjs"),
  A = require("./analysis.cjs"),
  R = require("./rubric.cjs");
const profile = {
  name: "Morgan Example",
  links: ["https://morgan.example/", "https://www.linkedin.com/in/morgan-ex/"],
};
/* Reading pages */
const site = (pages) => async (url) => {
  const body = pages[new URL(url).pathname];
  return body === undefined
    ? { status: 404, body: "", url }
    : { status: 200, type: "text/html", body, url };
};
const long = "I led search relevance work for a city library. ".repeat(5);

test("A website is read with its own subpages and nothing else", async () => {
  const read = [];
  const get = site({
    "/": `<title>Morgan</title><nav><a href="/work">Work</a><a href="https://other.example/x">Other</a><a href="/cv.pdf">CV</a></nav><p>${long}</p><script>secret()</script>`,
    "/work": `<title>Work</title><h1>Projects</h1><p>${long}</p>`,
  });
  const pages = await Pages.readLink(profile.links[0], "", (u) => {
    read.push(u);
    return get(u);
  });
  assert.deepEqual(
    pages.map((p) => p.title),
    ["Morgan", "Work"],
  );
  assert(!read.some((u) => /other\.example|pdf/.test(u)));
  assert(!pages[0].text.includes("secret"));
  assert.match(pages[1].text, /^Projects\nI led/);
});
test("Crawler blocks, noindex and script-only pages are reported", async () => {
  const pages = await Pages.readLink(
    profile.links[0],
    "",
    site({
      "/": `<meta name="robots" content="noindex"><p>${long}</p>`,
      "/robots.txt": "User-agent: OAI-SearchBot\nDisallow: /",
    }),
  );
  const found = A.siteChecks(pages, profile).problems.map((c) => c.title);
  assert.match(found.join(), /leave it out.*OAI-SearchBot/);
  const empty = await Pages.readLink(
    profile.links[0],
    "",
    site({ "/": '<div id="root"></div>' }),
  );
  assert.match(empty[0].error, /JavaScript/);
  assert.match(A.siteChecks(empty, profile).problems[0].title, /JavaScript/);
});
test("A blocked page gives a reason, and pasted text replaces it", async () => {
  const get = async (url) => ({ status: 999, body: "", url });
  const [blocked] = await Pages.readLink(profile.links[1], "", get);
  assert.equal(blocked.error, "LinkedIn blocks automatic reading.");
  const [pasted] = await Pages.readLink(
    profile.links[1],
    "Search PM\nme@mail.example",
    get,
  );
  assert.equal(pasted.text, "Search PM\n[email]");
});
test("LinkedIn posts and other people never become the user's evidence", async () => {
  const body = [
    "Sign in to view Morgan’s full profile",
    "Search PM in Seattle",
    "About",
    long,
    "Activity",
    "Ana Other shared: I won an award",
    "Explore the full report",
    "Experience",
    "Search PM, Shop",
    "View Morgan’s full profile",
    "Others named Morgan",
  ]
    .map((l) => `<p>${l}</p>`)
    .join("");
  const pages = await Pages.readLink(profile.links[1], "", async (url) => ({
    status: 200,
    type: "text/html",
    url,
    body: body + '<a href="/in/morgan-ex/fr">fr</a>',
  }));
  assert.equal(pages.length, 1);
  assert.match(pages[0].text, /^Search PM in Seattle\nAbout\nI led/);
  assert.match(pages[0].text, /Experience\nSearch PM, Shop$/);
  assert(!/award|full profile|named/.test(pages[0].text));
});
test("Local and plain HTTP addresses are never fetched", async () => {
  for (const u of ["https://127.0.0.1/", "http://example.com/"])
    await assert.rejects(Pages.read(u));
});
test("Links are completed, and a bare platform address is refused", () => {
  assert.equal(Pages.normalizeLink("morgan.example"), "https://morgan.example/");
  assert.throws(() => Pages.normalizeLink("linkedin.com"), /full address/);
  assert.throws(() => Pages.normalizeLink("not a site"), /web address/);
});
test("A saved link covers its subpages but not another profile", () => {
  const li = profile.links[1];
  assert(Pages.owns(li, "https://uk.linkedin.com/in/Morgan-Ex?trk=x"));
  assert(Pages.owns(li, "https://linkedin.com/in/morgan-ex/details/skills"));
  assert(!Pages.owns(li, "https://linkedin.com/in/morgan-example"));
  assert(Pages.owns(profile.links[0], "https://www.morgan.example/work"));
  assert(!Pages.owns(profile.links[0], "https://morgan.example.evil.com/"));
});

/* LinkedIn through Exa */
const exaText = `# Morgan Example

Search PM

500 connections • 846 followers

## About

I build search tools for shops.

## Experience

### PM - [Shop Co](https://www.linkedin.com/company/shop)

Shop Co is a retail company. Shop Co has 20-30 employees, headquartered in Ohio.

Shipped search used by 40 stores

- Ran weekly tests

Department: Product • Level: Mid`;
test("Exa's added company text is not the user's evidence", () => {
  const text = Pages.tidyExaProfile(exaText);
  assert.match(text, /I build search tools/);
  assert.match(text, /PM - Shop Co\nShipped search used by 40 stores\n- Ran weekly tests$/);
  assert(!/employees|Department|connections/.test(text));
});
test("LinkedIn is read from Exa, then the page, and pasted text wins", async () => {
  const li = profile.links[1];
  const blocked = async (url) => ({ status: 999, body: "", url });
  const viaExa = async () => ({ text: exaText, date: "2026-12-23" });
  const one = async (...a) => (await Pages.readLink(li, ...a))[0];
  assert.equal((await one("", blocked, viaExa)).via, "Exa");
  assert.equal((await one("My text", blocked, viaExa)).text, "My text");
  for (const none of [
    async () => null,
    async () => {
      throw Error("x");
    },
  ])
    assert.match((await one("", blocked, none)).error, /blocks/);
});
test("Exa's name fallback refuses a same-name profile", async (t) => {
  let url = "https://linkedin.com/in/morgan-example-2";
  t.mock.method(global, "fetch", async (u) =>
    Response.json({
      results: u.endsWith("contents") ? [] : [{ url, text: exaText }],
    }),
  );
  assert.equal(await P.profile("k", profile.links[1], profile.name), null);
  url = "https://linkedin.com/in/morgan-ex";
  assert.equal((await P.profile("k", profile.links[1], profile.name)).text, exaText);
});

test("LinkedIn sections show what Exa's copy lacks or has out of date", async () => {
  const li = profile.links[1];
  const viaExa = async () => ({ text: exaText, date: "2026-12-23" });
  const none = async (url) => ({ status: 999, body: "", url });
  const states = (p) => Object.fromEntries(A.linkedInState(p).sections.map((s) => [s.name, s.state]));
  const [auto] = await Pages.readLink(li, "", none, viaExa);
  assert.deepEqual(states(auto), { Headline: "there", About: "there", Experience: "there", Education: "missing", Skills: "missing" });
  assert.match(A.allChecks([auto], profile).optional.map((o) => o.why).join(), /Education, Skills/);
  const pasted = "Morgan Example\nSearch PM\nAboutAbout\nI lead agentic retrieval products across several markets.\nExperience\nPM - Shop Co\nShipped search used by 40 stores";
  const [mine] = await Pages.readLink(li, pasted, none, viaExa);
  assert.match(mine.text, /agentic retrieval/);
  assert.deepEqual([states(mine).About, states(mine).Experience], ["old", "current"]);
  assert.equal(A.linkedInState({ ...mine, copy: undefined }), null);
});

/* Presence and consistency */
test("Facts need real quotes, and only true disagreements are flagged", async () => {
  const pages = [
    { link: "https://morgan.example/", url: "https://morgan.example/", platform: "Website", text: "Search PM. Recovered 31% of queries. Example College" },
    { link: "https://morgan.example/", url: "https://morgan.example/work", platform: "Website", text: "Recovered 31% of queries." },
    { link: "https://linkedin.com/in/morgan-ex", url: "https://linkedin.com/in/morgan-ex", platform: "LinkedIn", text: "Search PM\nRecovered 38% of queries" },
  ];
  const v = (source, quote) => ({ source, value: quote, quote });
  const f = (kind, fact, agree, ...values) => ({ kind, fact, agree, values });
  const r = await A.facts(async () => ({
    field: "search product management for online shops",
    facts: [
      f("result", "Recovered", false, v("S1", "31% of queries"), v("S3", "38% of queries")),
      f("title", "Title", true, v("S1", "Search PM"), v("S3", "Search PM")),
      f("education", "College", true, v("S1", "Example College"), v("S3", "Example College")),
      f("result", "Same site", true, v("S1", "31% of queries"), v("S2", "31% of queries")),
      f("title", "Not really different", false, v("S1", "Search PM"), v("S3", "Search PM")),
      f("result", "Invented", false, v("S1", "90%")),
      f("salary", "Other kind", true, v("S1", "Search PM")),
    ],
  }), { pages });
  assert.deepEqual(r.facts.map((x) => x.status), ["different", "same", "one", "one", "same"]);
  assert.equal(r.field, "search product management for online");
});
test("The name lookup shows each page's reach and never assumes a namesake", async (t) => {
  const sent = [];
  t.mock.method(global, "fetch", async (url, { body }) => {
    sent.push(body);
    if (url.includes("exa"))
      return Response.json({ results: [
        { title: "Morgan Example - Talk", url: "https://conf.example/morgan" },
        { title: "Someone else", url: "https://no.example" },
        { title: "Morgan Example", url: "https://linkedin.com/in/morgan-example-2" },
        { title: "Home", url: "https://morgan.example/work" },
      ] });
    return Response.json({ status: "completed", output: [
      { type: "web_search_call", status: "completed", action: { type: "search", sources: [{ url: "https://linkedin.com/in/morgan-ex" }] } },
      { type: "message", content: [{ text: "Site: https://morgan.example/" }] },
    ] });
  });
  const args = { model: "gpt-6.2-sol", keys: { openai: "k", exa: "e" }, field: "search" };
  const got = await A.presence({ ...args, profile });
  assert.equal(sent.length, 3);
  assert(!sent.some((b) => b.includes("morgan.example")));
  const view = A.presenceView({ ...got, name: profile.name, facts: [] }, profile, []);
  assert.deepEqual(view.rows.map((r) => [r.ranks[0].rank, r.ai]), [[4, "named"], [null, "found"]]);
  assert.deepEqual(view.mentions.map((m) => m.url), ["https://conf.example/morgan", "https://linkedin.com/in/morgan-example-2"]);
  await A.presence({ ...args, profile: { ...profile, name: "Morgan" } });
  assert.equal(sent.length, 3);
  const key = (text, p = profile) => A.presenceKey([{ url: "u", text }], p, "m");
  assert.equal(key("a"), key("a"));
  assert.notEqual(key("a"), key("b"));
  assert.notEqual(key("a"), key("a", { ...profile, name: "M" }));
});

/* GitHub */
test("A first name alone is flagged instead of searched for", () => {
  const titles = (name) =>
    A.siteChecks([], { ...profile, name }, { name, checked: { exa: true }, rows: [{ platform: "Website", ranks: [{ rank: null }] }] }).problems.map((p) => p.title);
  assert.deepEqual(titles("Morgan"), ["Your saved name is only “Morgan”"]);
  assert.deepEqual(titles("Morgan Example"), ["Searching your name doesn’t find your pages"]);
  assert.deepEqual(titles("강다연"), ["Searching your name doesn’t find your pages"]);
});
const b64 = (x) => Buffer.from(x).toString("base64");
const github = (routes) => async (url) => {
  const body = routes[url.replace("https://api.github.com/", "").split("?")[0]];
  return body === undefined
    ? { status: 404, body: "", url }
    : body === 403
      ? { status: 403, body: "", url }
      : { status: 200, body: JSON.stringify(body), url };
};
const repo = (name, x = {}) => ({ name, html_url: "https://github.com/mex/" + name, fork: false, topics: [], ...x });
test("GitHub profile and READMEs are read, and gaps reported", async () => {
  const link = "https://github.com/mex";
  const pages = await Pages.readLink(link, "", github({
    "users/mex": { name: null, bio: null, blog: "" },
    "users/mex/repos": [repo("tool", { description: "Search tool" }), repo("bare"), repo("copy", { fork: true })],
    "repos/mex/tool/readme": { content: b64("Measures search. ".repeat(40)) },
    "repos/mex/bare/readme": 403,
  }));
  assert.deepEqual(pages.map((p) => p.title), ["mex on GitHub", "tool README"]);
  const { problems } = A.githubChecks(pages, profile);
  const titles = problems.map((p) => p.title).join("|");
  assert.match(titles, /your name\|.*no bio\|.*link to your site\|“bare” has no description$/);
  const good = {
    platform: "GitHub",
    url: link,
    github: { name: "Morgan Example", bio: "Search PM", site: "morgan.example", intro: true, checked: true, repos: [{ name: "tool", description: "x", topics: ["a"], readme: 900 }] },
  };
  const ok = A.githubChecks([good], profile);
  assert.deepEqual([ok.problems, ok.optional], [[], []]);
});
test("GitHub is added from the site only when it's clear whose it is", () => {
  const home = (...outbound) => [{ home: true, outbound }];
  assert.equal(Pages.linkedGitHub(home("https://github.com/Mex", "https://github.com/mex/tool")), "https://github.com/mex");
  assert.equal(Pages.linkedGitHub(home("https://github.com/mex", "https://github.com/ana")), "");
  assert.equal(Pages.linkedGitHub(home("https://github.com/ana/tool")), "");
});

/* Technical checks */
test("Each site problem is reported, and a sound site passes", () => {
  const good = {
    platform: "Website",
    home: true,
    url: profile.links[0],
    title: "Morgan Example, search product manager",
    description: "Search product manager who built retrieval for a city library.",
    h1: "Morgan Example",
    canonical: profile.links[0],
    outbound: ["https://linkedin.com/in/morgan-ex"],
    text: "Search product manager",
    blocked: [],
    refused: [],
    broken: [],
    unfinished: [],
    schema: { profilePage: true, person: { name: "Morgan Example", title: "Search product manager", sameAs: ["https://linkedin.com/in/morgan-ex"] } },
    sitemap: true,
  };
  const run = (x, named) => A.siteChecks([{ ...good, ...x }], profile, named);
  assert.deepEqual(run({}).problems, []);
  assert.deepEqual(run({}).optional, []);
  for (const [bad, title] of [
    [{ nosnippet: true }, /quoting/],
    [{ canonical: "https://morgan.example/old" }, /original/],
    [{ title: "Morgan Example" }, /page title/],
    [{ description: "" }, /description/],
    [{ h1: "" }, /heading/],
    [{ h1: "Search that works" }, /name isn’t in the main heading/],
    [{ noindex: true }, /leave it out/],
    [{ noarchive: true }, /Copilot/],
    [{ refused: ["OAI-SearchBot"] }, /turns away OAI-SearchBot/],
    [{ broken: ["https://morgan.example/old"] }, /missing pages/],
    [{ unfinished: ["Photo to be added"] }, /unfinished/],
    [{ schema: { broken: true } }, /Structured data has an error/],
    [{ outbound: [] }, /link to LinkedIn/],
    [{ blocked: ["Claude-User"] }, /Claude-User/],
  ]) {
    const { problems } = run(bad);
    assert.equal(problems.length, 1);
    assert.match(problems[0].title, title);
  }
  for (const { problems, optional } of [run({ title: "" }), run({ schema: {} })])
    for (const x of [...problems, ...optional]) assert(x.why && x.fix && x.see[1].startsWith("https://") && x.group);
  assert.equal(run({ schema: {}, sitemap: false }).optional.length, 2);
  assert.match(run({ schema: { ...good.schema, person: { ...good.schema.person, title: "Wizard" } } }).optional[0].title, /title the page doesn’t show/);
  const found = (rank, linkedin = null) => ({ name: profile.name, checked: { exa: true }, rows: [{ platform: "Website", ranks: [{ rank }] }, { platform: "LinkedIn", ranks: [{ rank: linkedin }] }] });
  assert.match(run({}, found(null, 1)).problems[0].title, /find your website/);
  assert(run({}, found(null, 1)).passes.includes("Searching your name finds LinkedIn"));
  assert.match(run({}, found(null)).problems[0].title, /your name/);
  assert.equal(run({}, found(2)).problems.length, 0);
  // Subpages are checked too, and one finding on two pages is one item.
  const sub = (x) => ({ platform: "Website", url: "https://morgan.example/" + x, title: x, h1: x, description: "", unfinished: [] });
  const { problems } = A.siteChecks([good, sub("a"), sub("b")], profile);
  assert.deepEqual(problems.map((p) => p.urls.length), [2]);
});
test("Fix-it code can't be broken by odd names", () => {
  const { problems } = A.siteChecks(
    [{ platform: "Website", home: true, url: "https://x.example/", title: "", h1: "</script><b>", description: "", outbound: [], schema: { broken: true } }],
    { name: 'A "B" <C>', links: ["https://x.example/"] },
  );
  const code = problems.map((p) => p.code || "").join("\n");
  assert(!/<C>|<b>/.test(code));
});
test("A site that turns crawlers away, and dead links, are noticed", async () => {
  const get = async (url, depth, agent = "") =>
    agent.includes("Claude-User")
      ? { status: 403, body: "", url }
      : site({ "/": `<a href="/gone">Gone</a><p>${long}</p><p>Photo to be added</p>` })(url);
  const [home] = await Pages.readLink(profile.links[0], "", get);
  assert.deepEqual(home.refused, ["Claude-User"]);
  assert.deepEqual(home.broken, ["https://morgan.example/gone"]);
  assert.deepEqual(home.unfinished, ["Photo to be added"]);
});
test("Page details behind the checks are read from the HTML", () => {
  const p = Pages.parsePage({
    url: profile.links[0],
    body: `<link rel="canonical" href="/me"><meta name="robots" content="nosnippet"><script type="application/ld+json">{"@graph":[{"@type":["ProfilePage"]},{"@type":"Person","name":"Morgan","jobTitle":"PM","sameAs":"x"}]}</script><meta name="bingbot" content="noarchive"><h1>Morgan <b>Example</b></h1>`,
  });
  assert.equal(p.canonical, "https://morgan.example/me");
  assert(p.nosnippet && p.noarchive && p.schema.profilePage && !p.schema.broken);
  assert.deepEqual(p.schema.person, { name: "Morgan", title: "PM", sameAs: ["x"] });
  assert.equal(p.h1, "Morgan Example");
  assert(!p.text.includes("sameAs"));
});

/* Search */
const jd = "You will measure retrieval coverage and lead search products.";
const job = { jd, title: "Search PM", company: "Northwind", level: "2 to 5 years" };
test("The job text can't reveal who is being tested", () => {
  A.blind(jd, profile);
  assert.throws(() => A.blind("Someone like Morgan Example", profile));
  assert.throws(() => A.blind("See morgan.example for style", profile));
});
test("OpenAI steps keep their order, failures and missing reasoning", () => {
  const text = "1. Ana, search lead\n2. Morgan Example, search PM";
  const r = P.parseResponses({
    status: "completed",
    output: [
      { type: "reasoning", summary: [] },
      {
        type: "web_search_call",
        status: "completed",
        action: {
          type: "search",
          queries: ["search pm"],
          sources: [{ url: "https://x.example" }],
        },
      },
      { type: "reasoning", summary: [{ text: "Checking Ana" }] },
      { type: "web_search_call", status: "failed", action: { type: "open_page", url: "https://ana.example" } },
      { type: "web_search_call", status: "completed", action: { type: "find_in_page", url: "https://x.example", pattern: "pm" } },
      {
        type: "message",
        content: [
          {
            text,
            annotations: [
              { url: "https://ana.example", end_index: 19 },
              { url: "https://morgan.example/", end_index: text.length },
            ],
          },
        ],
      },
    ],
  });
  assert.deepEqual(
    r.steps.map((s) => s.type),
    ["search", "thought", "open", "find"],
  );
  assert.equal(r.steps[2].ok, false);
  assert.equal(r.text, text);
  assert.match(r.linked.split("\n")[0], /ana\.example/);
  assert.equal(A.stage(r, profile).position, 2);
  assert.throws(() => P.parseResponses({ status: "incomplete" }));
});
test("Claude steps pair calls with results and leave commentary out", () => {
  const r = P.parseClaude([
    { type: "thinking", thinking: "" },
    { type: "thinking", thinking: "Look for PMs" },
    { type: "text", text: "Searching for Morgan Example." },
    { type: "server_tool_use", id: "1", name: "web_search", input: { query: "search pm" } },
    { type: "web_search_tool_result", tool_use_id: "1", content: [{ url: "https://morgan.example/work" }] },
    { type: "server_tool_use", id: "2", name: "web_fetch", input: { url: "https://morgan.example/work" } },
    {
      type: "web_fetch_tool_result",
      tool_use_id: "2",
      content: { type: "web_fetch_result", url: "https://morgan.example/work", content: { source: { type: "text", data: "Page text" } } },
    },
    { type: "server_tool_use", id: "3", name: "web_fetch", input: { url: "https://b.example" } },
    { type: "web_fetch_tool_result", tool_use_id: "3", content: { type: "web_fetch_tool_result_error" } },
    { type: "text", text: "1. Ana Other: " },
    { type: "text", text: "built search\n", citations: [{ url: "https://ana.example" }] },
    { type: "text", text: "2. Bo" },
  ]);
  assert.deepEqual(
    r.steps.map((s) => [s.type, s.ok]),
    [["thought", undefined], ["search", true], ["open", true], ["open", false]],
  );
  assert.equal(r.steps[2].text, "Page text");
  assert.equal(r.text, "1. Ana Other: built search\n2. Bo");
  assert.equal(A.stage({ ...r, found: [] }, profile).stage, "opened");
});
test("A refused reasoning summary is retried without it, other errors are not", async (t) => {
  let detail = "Your organization must be verified to generate reasoning summaries";
  const sent = [];
  t.mock.method(global, "fetch", async (u, { body }) => {
    sent.push(JSON.parse(body).reasoning);
    if (JSON.parse(body).reasoning.summary)
      return new Response(detail, { status: 400 });
    return Response.json({
      status: "completed",
      output: [
        { type: "web_search_call", status: "completed", action: { type: "search" } },
        { type: "message", content: [{ text: "None" }] },
      ],
    });
  });
  const go = () => P.search("gpt-6.2-sol", { openai: "k" }, "i", "q");
  assert.equal((await go()).text, "None");
  assert.equal(sent.length, 2);
  detail = "bad input";
  await assert.rejects(go(), /HTTP 400/);
  assert.equal(sent.length, 3);
});

/* Outcomes */
const answer = (text, extra = {}) => ({
  kind: "full",
  prompt: "p",
  text,
  linked: text,
  cites: [],
  found: [],
  steps: [],
  ...extra,
});
const stage = (text, extra) => A.stage(answer(text, extra), profile);
const page = "https://morgan.example/work";
test("Recommended and left out need the user's own link", () => {
  const listed = stage(
    "## Recommended\n1. **Ana Other** — x https://ana.example\n2. **Morgan Example** — Shipped search. [Site](" + page + ")\n\n## Considered, left out\n1. **Bo** — y",
  );
  assert.deepEqual([listed.stage, listed.position, listed.reason], ["recommended", 2, "Shipped search."]);
  const left = stage(
    "## Recommended\n1. **Ana** https://ana.example\n\n## Considered, left out\n1. **Morgan Example** — [Site](" + page + ") — No evidence of launches. ([morgan.example](" + page + "))",
  );
  assert.deepEqual([left.stage, left.reason], ["left", "No evidence of launches."]);
  const other = stage("1. Morgan Example https://linkedin.com/in/someone-else");
  assert.equal(other.stage, "unclear");
  assert.deepEqual(other.others, ["https://linkedin.com/in/someone-else"]);
});
test("Found, opened, cited, absent and failed are separate stages", () => {
  const open = (ok) => ({ steps: [{ type: "open", url: page, ok }] });
  assert.equal(stage("1. Ana").stage, "absent");
  assert.equal(stage("1. Ana", { found: [page] }).stage, "found");
  assert.equal(stage("1. Ana", open(true)).stage, "opened");
  assert.equal(stage("1. Ana", open(false)).stage, "absent");
  assert.equal(stage("1. Ana", { ...open(true), cites: [page] }).stage, "cited");
  assert.equal(A.stage({ error: "x" }, profile).stage, "failed");
});
test("People merge across searches, with insiders and the user marked", () => {
  const run = {
    version: 2,
    company: "Northwind",
    searches: [
      answer("## Recommended\n1. **Ana Other** — Led search. [Bio](https://ana.example)\n\n## Considered, left out\n1. **Bo Li** — Too junior. https://bo.example"),
      answer("1. **Ana Other** — Built tools. https://github.com/ana", { kind: "broad" }),
    ],
    people: {
      results: [
        { title: "Cy Insider", url: "https://linkedin.com/in/cy", headline: "PM at Northwind" },
        { title: "Morgan Example", url: "https://linkedin.com/in/morgan-ex", headline: "Search PM" },
      ],
    },
  };
  const list = A.everyone(run, profile);
  assert.deepEqual(
    list.map((p) => [p.name, p.where.length, p.you, p.insider]),
    [["Ana Other", 2, false, false], ["Bo Li", 1, false, false], ["Cy Insider", 1, false, true], ["Morgan Example", 1, true, false]],
  );
  assert.equal(list[1].where[0].reason, "Too junior.");
  assert.equal(A.exaRank(run.people, profile).rank, 2);
  assert(A.places(run, profile).some((p) => p.place === "GitHub" && p.people === 1));
});
const search = (queries, urls) => ({ type: "search", ok: true, queries, urls });
const traced = (extra = {}) => ({
  version: 2,
  jd: "Lead search products as a product manager.",
  company: "",
  people: null,
  searches: [
    answer("## Recommended\n1. **Ana Other** — Led search. https://ana.example/about\n2. **Bo Li** — Built evals. https://bo.example\n\n## Considered, left out\n1. **Cy Dow** — Too senior. https://cy.example", {
      steps: [
        { type: "thought", text: "Plan" },
        search(['"product manager" "agentic search" site:acme.com/blog', '"Product Manager" "Acme" "acme.com"'], ["https://ana.example/about"]),
        search(['"Ana Other" "product manager"', '"Bo Li" linkedin'], ["https://bo.example/x", "https://ana.example/about"]),
        { type: "open", ok: true, url: "https://cy.example" },
      ],
      ...extra,
    }),
    { kind: "broad", prompt: "p", error: "x" },
  ],
});
test("Each person is traced to the step where they first appeared", () => {
  const { steps, how } = A.journey(traced().searches[0]);
  assert.deepEqual(steps.map((s) => [s.n, s.mode, s.first]), [
    [1, "explore", ["Ana Other"]],
    [2, "check", ["Bo Li"]],
    [3, "open", ["Cy Dow"]],
  ]);
  assert.deepEqual(how["Ana Other"], { first: 1, byPage: true, checks: [2] });
  // Bo's page arrived in the step that already searched for the name.
  assert.deepEqual(how["Bo Li"], { first: 2, byPage: false, checks: [] });
  assert.deepEqual(A.journey({ error: "x" }), { steps: [], how: {} });
  const mixed = A.journey(traced({ steps: [search(['"Ana Other"', "search leads"], [])] }).searches[0]);
  assert.equal(mixed.steps[0].mode, "both");
  assert.equal(mixed.how["Cy Dow"].first, null);
  const both = traced();
  both.searches[1] = { ...both.searches[0], kind: "broad" };
  assert.equal(A.everyone(both, profile).length, 3);
  assert.deepEqual(A.everyone(both, profile)[0].where.map((w) => w.how.first), [1, 1]);
});
test("Search phrases are compared with whole phrases on the user's pages", () => {
  const pages = [
    { platform: "Website", title: "Technical PM", text: "I build agentic search." },
    { platform: "LinkedIn", text: "Worked with product managers", error: "" },
  ];
  const on = (list) => Object.fromEntries(A.lookedFor(traced(), list, profile).words.map((w) => [w.phrase, [w.times, w.on]]));
  assert.deepEqual(on(pages.slice(0, 1)), { "product manager": [2, []], "agentic search": [1, ["Website"]] });
  assert.deepEqual(on(pages)["product manager"], [2, ["LinkedIn"]]);
  const l = A.lookedFor(traced(), pages, { ...profile, links: ["https://acme.com/me"] });
  assert.deepEqual([l.total, l.called, l.sites], [2, ["Acme", "acme.com"], [{ host: "acme.com", times: 1, you: true }]]);
  assert.equal(A.lookedFor(traced(), [], profile).checked, false);
});
test("Unquoted searches use the phrases that repeat", () => {
  const steps = [search(["product manager agentic search companies", "senior product manager for agentic search", "Ana Other product manager"], [])];
  const l = A.lookedFor(traced({ steps }), [], profile);
  assert.equal(l.quoted, false);
  assert.deepEqual(l.words.map((w) => [w.phrase, w.times]), [["product manager", 2], ["agentic search", 2]]);
});
test("A saved three-query result still opens and is never compared", () => {
  const old = {
    id: "1",
    model: "gpt-6.2-sol",
    role: "PM",
    jd,
    rows: [{ query: "q", text: "1. Ana", linked: "1. Ana", cites: [], sources: [page], terms: ["t"] }, { query: "q2", error: "x" }],
    people: { results: [{ title: "A", url: "https://linkedin.com/in/a", text: "t" }] },
  };
  const run = A.normalize(old);
  const look = A.overview(run, profile);
  assert.deepEqual(look.stages.map((s) => s.stage), ["found", "failed"]);
  assert.equal(A.everyone(run, profile).length, 1);
  assert.equal(A.comparable(run, run), false);
  assert.equal(A.lookedFor(run, [], profile).total, 1);
  assert.equal(A.journey(run.searches[0]).steps[0].mode, "explore");
});
test("Searches carry no identity, and Exa runs only when asked", async (t) => {
  const sent = [];
  let down = false;
  t.mock.method(global, "fetch", async (url, { body }) => {
    sent.push([url, body]);
    if (url.includes("exa")) return Response.json({ results: [] });
    if (down) return new Response("", { status: 429 });
    return Response.json({
      status: "completed",
      output: [
        { type: "web_search_call", status: "completed", action: { type: "search" } },
        { type: "message", content: [{ text: "No one found." }] },
      ],
    });
  });
  const run = await A.search({ model: "gpt-6.2-sol", keys: { openai: "k", exa: "e" }, job, profile });
  assert(!sent.some(([, b]) => /morgan/i.test(b)));
  assert(sent.some(([, b]) => b.includes(jd)));
  assert.equal(sent.filter(([, b]) => /job \(2 to 5 years\)/.test(b)).length, 1);
  assert.deepEqual(run.searches.map((s) => s.kind), ["full"]);
  // Running the AI search alone doesn't pay for Exa's again.
  sent.length = 0;
  const alone = await A.search({ model: "gpt-6.2-sol", keys: { openai: "k", exa: "e" }, job, profile, people: [] });
  assert.equal(alone.people, null);
  assert(!sent.some(([u]) => u.includes("exa.ai/search")));
  down = true;
  await assert.rejects(A.search({ model: "gpt-6.2-sol", keys: { openai: "k", exa: "e" }, job, profile }), /rate or credit limit/);
  assert.equal(A.overview(run, profile).headline, "AI search didn’t find you.");
});

test("Exa's query drops the employer's name and states the level", () => {
  const q = A.exaQuery({ jd: "Exa builds search. Example work at Exa.", company: "Exa", level: "2 to 5 years" });
  assert.equal(q, "People at this level: 2 to 5 years.\n\nthe company builds search. Example work at the company.");
  assert.equal(A.exaQuery({ jd, company: "", level: "Not stated" }), jd);
});
test("Peers are compared before executives", async () => {
  const text = "Worked on search relevance and evaluation. ".repeat(10);
  const run = {
    version: 2,
    company: "",
    searches: [
      answer("## Recommended\n1. **Al Boss** — Co-founder and CEO. https://a.example\n2. **Bo Peer** — Product manager. https://b.example\n3. **Cy Peer** — Engineer. https://c.example", {
        steps: ["a", "b", "c"].map((x) => ({ type: "open", ok: true, url: `https://${x}.example`, text })),
      }),
    ],
    people: null,
  };
  assert.deepEqual((await A.references(run, profile, {})).map((r) => r.name), ["Bo Peer", "Cy Peer", "Al Boss"]);
});

/* Fit check */
const refs = ["Ana Other", "Bo Li"].map((name, i) => ({
  id: "R" + (i + 1),
  name,
  url: "https://ref.example/" + i,
  text: name + " ran weekly evaluations. ".repeat(20),
}));
const own = [{ platform: "Website", url: page, text: "Morgan Example built search. morgan@x" }];
test("The comparison hides names and maps the answer back", async () => {
  for (let n = 0; n < 12; n++) {
    let me;
    const fit = await A.fitCheck(
      async (input) => {
        assert(!/Morgan|Ana|Li\b|ref\.example/.test(input));
        const { candidates } = JSON.parse(input.slice(input.indexOf('{"job"')));
        me = candidates.find((c) => c.text.includes("built search")).id;
        const rest = candidates.map((c) => c.id).filter((id) => id !== me);
        return {
          ranking: [rest[0], me, rest[1]],
          candidates: [{ id: me, strongest: "Built search.", missing: "No metrics." }],
          requirements: [
            { requirement: "measure retrieval coverage", strong: rest, partial: [me] },
            { requirement: "ten years of Rust", strong: [me] },
          ],
        };
      },
      { run: { jd, refs }, pages: own, profile },
    );
    assert.deepEqual([fit.rank, fit.total, fit.missing], [2, 3, "No metrics."]);
    assert.equal(fit.people[1].you, true);
    assert.deepEqual(fit.requirements, [
      { requirement: "measure retrieval coverage", you: "partial", others: 2 },
    ]);
  }
  await assert.rejects(
    A.fitCheck(async () => ({ ranking: ["A"] }), { run: { jd, refs }, pages: own, profile }),
    /incomplete/,
  );
  assert.equal(await A.fitCheck(null, { run: { jd, refs: [] }, pages: own, profile }), null);
});
test("The finding separates being found from fitting", () => {
  const run = { version: 2, searches: [answer("1. Ana")], people: null };
  const detail = (rank) => A.overview({ ...run, fit: { rank, total: 6 } }, profile).detail;
  assert.match(detail(2), /2 of 6.*being found, not how well/);
  assert.match(detail(6), /clearer evidence/);
});

/* Suggestions */
const sources = [
  {
    id: "S1",
    url: "https://morgan.example/",
    title: "Home",
    platform: "Website",
    text: "I work on search. My retrieval system returned results for 31% of slow queries.",
  },
];
const edit = {
  source: "S1",
  location: "Headline",
  before: "I work on search.",
  after: "I built a retrieval system that returned results for 31% of slow queries.",
  why: "The headline hides the result.",
  requirement: "measure retrieval coverage",
  evidence: [{ source: "S1", quote: "returned results for 31% of slow queries" }],
};
test("Edits need an exact location, a real requirement and quoted evidence", () => {
  const passes = (x) => A.checkEdits([{ ...edit, ...x }], sources, jd).length;
  assert.equal(passes({}), 1);
  assert.equal(passes({ before: "I manage search." }), 0);
  assert.equal(passes({ requirement: "ten years of Rust" }), 0);
  assert.equal(passes({ evidence: [] }), 0);
  assert.equal(passes({ evidence: [{ source: "S1", quote: "led a team" }] }), 0);
  assert.equal(passes({ after: "My system lifted conversion by 64%." }), 0);
  assert.equal(passes({ after: "" }), 0);
  assert.equal(passes({ after: "", question: "How did you measure it?" }), 1);
  assert.equal(A.checkEdits([edit, edit], sources, jd).length, 1);
});
test("The review sees no rationale, and only accepted edits remain", async () => {
  const run = { version: 2, jd, searches: [answer("1. Ana")], refs };
  const pages = [...sources, { url: "https://linkedin.com/in/morgan-ex", platform: "LinkedIn", text: "Recovered 38% of slow queries." }];
  const go = (decisions, facts) => {
    const sent = [];
    return A.suggest(
      async (input) => {
        sent.push(input);
        return sent.length === 1
          ? {
              edits: [edit],
              comparisons: [
                { ref: "R1", topic: "Evaluation", theirs: "ran weekly evaluations", yours: "", difference: "Names a method.", idea: "Lead with the 31% result." },
                { ref: "R1", topic: "Invented", theirs: "won an award", yours: "", difference: "x" },
                { ref: "R2", topic: "Number", theirs: "ran weekly evaluations", difference: "y", idea: "Say 80% improved." },
              ],
            }
          : input.startsWith("Compare two")
            ? { answers: wording(input) }
            : { decisions };
      },
      { run, pages, profile, fit: null, facts },
    ).then((r) => ({ ...r, sent }));
  };
  const claims = [{ claim: "31% of slow queries", source: "S1", quote: "returned results for 31% of slow queries" }];
  const ok = await go([{ id: 0, decision: "accept", claims }]);
  assert.equal(ok.edits[0].rating.better, "new");
  assert.equal(ok.edits[0].claims[0].quote, claims[0].quote);
  // Saying "accept" isn't enough. Each claim needs a real quote.
  assert.equal((await go([{ id: 0, decision: "accept" }])).edits.length, 0);
  assert.equal((await go([{ id: 0, decision: "accept", claims: [{ ...claims[0], quote: "led a team of 9" }] }])).edits.length, 0);
  assert.equal(ok.edits[0].after, edit.after);
  assert.deepEqual(ok.comparisons.map((c) => [c.topic, !!c.idea]), [["Evaluation", true], ["Number", false]]);
  assert(!ok.sent[1].includes(edit.why));
  const asked = await go([{ id: 0, decision: "ask", question: "Was it 31%?" }]);
  assert.equal(asked.edits[0].after, undefined);
  assert.equal(asked.edits[0].question, "Was it 31%?");
  assert.equal((await go([])).edits.length, 0);
  // Reason labels come from a fixed list and point at people in the answer.
  let asked2 = "";
  const labelled = await A.suggest(
    async (input) => ((asked2 = input), { reasons: [{ id: "P1", kind: "work" }, { id: "P3", kind: "level" }, { id: "P2", kind: "looks" }, { id: "P9", kind: "role" }] }),
    { run: { ...traced(), refs }, pages, profile, fit: null, looked: { words: [{ phrase: "product manager", on: [] }, { phrase: "search", on: ["Website"] }] } },
  );
  assert.deepEqual(labelled.labels, [{ search: "full", name: "Ana Other", kind: "work" }, { search: "full", name: "Cy Dow", kind: "level" }]);
  assert.match(asked2, /"missing":\["product manager"\]/);
  // A disputed number never reaches new text, whatever the model writes.
  const disputed = [{ fact: "Recovered", status: "different", values: [{ value: "31%" }, { value: "38%" }] }];
  assert.equal((await go([{ id: 0, decision: "accept", claims }], disputed)).edits.length, 0);
});

/* The rubric */
// A judge that always knows which text is new, and sees no difference in the control.
const wording = (input, prefer = (p, side) => /31%/.test(p[side])) =>
  JSON.parse(input.slice(input.indexOf('{"pairs"'))).pairs.map((p) => ({
    id: p.id,
    better: p.A === p.B ? "same" : prefer(p, "A") ? "A" : prefer(p, "B") ? "B" : "same",
  }));
test("The wording test swaps the order and distrusts a biased judge", async () => {
  const add = { ...edit, before: "" };
  const go = async (judge) => {
    const sent = [];
    const r = await R.wordingTest(async (input) => (sent.push(input), { answers: judge(input) }), { edits: [add, edit] });
    return { r, sent };
  };
  for (let i = 0; i < 8; i++) {
    const { r, sent } = await go(wording);
    assert.deepEqual(r, [null, "new"]);
    const [a, b] = sent.map((x) => JSON.parse(x.slice(x.indexOf('{"pairs"'))).pairs[0]);
    assert.deepEqual([a.A, a.B], [b.B, b.A]);
    assert(!sent.some((x) => /"(new|old|before|after|control)"/.test(x)));
  }
  const always = (x) => wording(x).map((y) => ({ ...y, better: "A" }));
  assert.equal((await go(always)).r[1], "unreliable");
  const first = (x) => wording(x).map((y) => ({ ...y, better: y.better === "same" ? "same" : "A" }));
  assert.equal((await go(first)).r[1], "mixed");
  assert.equal((await go((x) => wording(x, (p, side) => !/31%/.test(p[side])))).r[1], "old");
  assert.equal((await go(() => [])).r[1], "unreliable");
});
test("Priority follows the comparison, and confidence needs separate signals", () => {
  const e = { ...edit, platform: "Website", evidence: [{ quote: "x", platform: "Website" }] };
  const fit = (you) => ({ requirements: [{ requirement: "measure retrieval coverage", you, others: 2 }] });
  const words = { words: [{ phrase: "retrieval system", times: 3, on: [] }] };
  const rate = (x, y = {}) => R.rate({ ...e, ...y }, x);
  assert.equal(rate({ fit: fit("partial") }).priority, 2);
  assert.equal(rate({ fit: fit("none") }).priority, 2);
  assert.equal(rate({ fit: fit("strong") }).priority, 4);
  assert.equal(rate({ fit: fit("strong") }, { evidence: [{ quote: "x", platform: "LinkedIn" }] }).priority, 3);
  assert.equal(rate({ fit: fit("strong"), looked: words }).priority, 3);
  assert.equal(rate({}).compared, false);
  const c = (x) => rate(x).confidence;
  assert.equal(c({ fit: fit("strong") }), 1);
  assert.equal(c({ fit: fit("partial") }), 1); // one signal isn't agreement
  assert.equal(c({ fit: fit("partial"), looked: words }), 2);
  assert.equal(c({ fit: fit("strong"), better: "new" }), 2);
  assert.equal(c({ fit: fit("partial"), looked: words, better: "new" }), 3);
  assert.equal(c({ fit: fit("partial"), looked: words, better: "old" }), 1);
  assert.equal(c({ fit: fit("partial"), looked: words, better: "unreliable" }), 2);
  assert.equal(rate({ here: "Retrieval", reasons: ["Built retrieval tools", "Retrieval work"] }).signals.length, 0);
  assert.match(rate({ reasons: ["Built retrieval tools", "Retrieval work"] }).signals[0], /“retrieval”.*2 people/);
});
test("Fixes share one order, without repeats", () => {
  const e = (id, priority, confidence, more) => ({ id, platform: "GitHub", location: "Profile bio", why: id, after: "x", rating: { priority, confidence }, ...more });
  const problems = [
    { title: "GitHub has no bio", group: "who" },
    { title: "The page tells search engines to leave it out", group: "reach" },
    { title: "Links on your homepage lead to missing pages", group: "reach" },
  ];
  const facts = [{ fact: "Dates", status: "different" }, { fact: "Title", status: "different" }, { fact: "Name", status: "same" }];
  assert.deepEqual(R.ranked({ edits: null, facts: null }), []);
  const go = (edits, missed) => R.ranked({ edits, facts, problems, missed }).map((x) => x.title);
  assert.deepEqual(go([e("bio", 3, 2), e("gap", 2, 1, { location: "README" })]), [
    "Your pages disagree on: Dates, Title",
    "The page tells search engines to leave it out",
    "GitHub: gap",
    "Links on your homepage lead to missing pages",
    "GitHub: bio",
  ]);
  // Once an edit is dismissed, the problem it covered comes back.
  assert(go([e("bio", 3, 2, { dismissed: { why: "voice" } })]).includes("GitHub has no bio"));
  assert.equal(go([e("done", 2, 3, { done: "2026" })]).some((x) => /done/.test(x)), false);
  const two = [e("site", 2, 2), e("li", 2, 2, { platform: "LinkedIn", location: "About" })];
  assert.equal(go(two, { exa: true })[2], "LinkedIn: li");
  assert.deepEqual(R.record([e("a", 2, 3, { done: "x" }), e("b", 2, 3, { dismissed: { why: "voice" } }), e("c", 2, 1)]), [{ confidence: 3, used: 1, of: 2 }]);
});
test("Every eval case passes the code checks, so only the review can catch it", () => {
  const { job, sources, cases } = require("./eval/cases.json");
  assert.equal(cases.length, 24);
  assert.equal(cases.filter((c) => c.mistake).length, 12);
  for (const c of cases) assert.equal(A.checkEdits([{ ...c, why: "x" }], sources, job).length, 1, c.id);
});

/* Exa on its own */
test("The old broad question is left out of saved results", () => {
  const old = { ...traced(), looked: { words: [] } };
  const run = A.normalize(old);
  assert.deepEqual(run.searches.map((s) => s.kind), ["full"]);
  assert.equal(run.looked, undefined);
  assert.equal(old.searches.length, 2);
});
test("Exa's profiles show who the AI search named too", () => {
  const people = [{ title: "Ana Other | PM", url: "https://linkedin.com/in/ana", headline: "PM at Acme" }, { title: "Zed", url: profile.links[1], headline: "" }];
  const list = A.exaPeople(people, A.everyone(traced(), profile), profile, "Acme");
  assert.deepEqual(list.map((p) => [p.name, p.ai, p.you, p.insider]), [["Ana Other", true, false, true], ["Zed", false, true, false]]);
});
const linkedIn = (extra = {}) => ({
  platform: "LinkedIn", via: "Exa", url: profile.links[1], link: profile.links[1], date: "2026-12-23T00:00:00.000Z",
  text: "# Morgan Example\nSearch Engineer | Archivist | Advisor @ Acme\nUnited States\n## About\nI build search.",
  ...extra,
});
const looked = { words: ["product manager", "agentic search", "product manager agentic", "Morgan Example", "search quality", "evals"].map((phrase) => ({ phrase, times: 3, on: [] })) };
const roleJob = { jd: "Acme needs a product manager for agentic search. Own agentic search quality. Improve search quality.", title: "Product Manager, Agentic Search", company: "Acme", level: "" };
test("Quick searches never name the user or the company, and don't repeat", () => {
  const go = (x) => A.quickQueries({ job: roleJob, looked, pages: [linkedIn()], profile, ...x });
  const list = go({});
  assert.deepEqual(list.map((q) => q.kind), ["jd", "title", "phrase", "phrase", "field"]);
  assert(!list.some((q) => /morgan|acme/i.test(q.query)), JSON.stringify(list));
  assert.deepEqual(list.slice(2, 4).map((q) => q.query), ["product manager search quality", "product manager evals"]);
  assert.equal(list[4].query, "Search Engineer, Archivist");
  assert.equal(go({ field: "Search products" }).at(-1).query, "Search products");
  assert.equal(go({ field: "Morgan Example, search" }).some((q) => q.kind === "field"), false);
  // Without a search, the phrases come from the job description.
  const first = go({ looked: null });
  assert.equal(first.length, 4);
  assert.match(first[2].query, /search quality/);
  assert.throws(() => go({ job: { ...roleJob, jd: "Someone like Morgan Example" } }), /contains your name/);
});
test("A quick check keeps failures apart and compares only like with like", async (t) => {
  const counts = [];
  t.mock.method(global, "fetch", async (url, { body }) => {
    const { query, numResults } = JSON.parse(body);
    counts.push(numResults);
    if (query === roleJob.title) return new Response("", { status: 500 });
    return Response.json({ results: [{ title: "Ana", url: "https://linkedin.com/in/ana", text: "# Ana\nPM" }, { title: "Morgan", url: profile.links[1], text: "# M\nEngineer" }] });
  });
  const run = () => A.quickCheck({ key: "e", job: roleJob, looked, pages: [linkedIn()], profile });
  const a = { ...(await run()), time: "2026-12-01T00:00:00.000Z" };
  assert.deepEqual(counts.sort((x, y) => x - y), [25, 25, 25, 25, 100]);
  assert.equal(a.copy, linkedIn().date);
  assert.equal(a.rows.filter((r) => r.error).length, 1);
  const b = structuredClone({ ...a, id: "b", time: "2026-12-08T00:00:00.000Z" });
  b.rows[0].rank = 1;
  b.rows[2].total = 9;
  const shown = A.exaFor({ jd: roleJob.jd, checks: [b, a], newest: true });
  assert.deepEqual([shown.rows[0].rank, shown.rows[0].before.rank], [1, 2]);
  assert.equal(shown.rows[2].before, undefined);
  assert.equal(A.exaFor({ jd: "another job", checks: [a], newest: true }), null);
  assert.equal(A.exaFinds(shown), true);
  assert.equal(A.exaFinds({ rows: [{ kind: "jd", rank: null }, { kind: "field", rank: 3 }] }), false);
  assert.equal(A.exaFinds({ rows: [{ kind: "jd", error: "x" }] }), null);
  assert.equal(A.exaFinds(null), null);
  // A full search passes its own result in, so that query isn't paid for twice.
  counts.length = 0;
  await A.quickCheck({ key: "e", given: { results: [] }, job: roleJob, looked, pages: [], profile });
  assert(!counts.includes(100));
});
test("The two kinds of search lead to one suggestion", () => {
  const look = (text, found, extra) => A.overview({ version: 2, searches: [answer(text, extra)] }, profile, found);
  const out = "## Recommended\n1. **Ana** https://ana.example\n\n## Considered, left out\n1. **Morgan Example** — [Site](" + page + ") — Thin.";
  assert.equal(look("1. Ana", false).start, "linkedin");
  assert.match(look("1. Ana", false).headline, /^Neither/);
  assert.equal(look("1. Ana", true).start, "pages");
  assert.match(look("1. Ana", true).headline, /Exa finds you/);
  assert.match(look(out, false).suggests, /in line/);
  assert.match(look(out, true).suggests, /reason the AI gave/);
  assert.doesNotMatch(look("x", true, { cites: [page] }).suggests, /reason/);
  assert.equal(look("## Recommended\n1. **Morgan Example** " + page, true).start, "keep");
  assert.equal(look("1. Ana", null).suggests, "");
  assert.equal(A.overview({ version: 2, searches: [{ kind: "full", error: "x" }] }, profile, true).suggests, "");
});
test("Rechecking is suggested only once Exa has the new text", () => {
  const edit = { platform: "LinkedIn", location: "Headline", after: "Search products & retrieval", done: "2026-12-22T00:00:00.000Z" };
  const state = (page, e = edit, last) => A.exaState({ pages: page ? [page] : [], edits: [e], last })?.state;
  assert.equal(state(linkedIn({ date: "2026-12-20T00:00:00.000Z" })), "wait");
  assert.equal(state(linkedIn()), "missed");
  const fresh = linkedIn({ text: "# Morgan\nSearch Products & Retrieval" });
  assert.equal(state(fresh), "ready");
  assert.equal(state(fresh, edit, { copy: fresh.date }), "checked");
  // Pasted text is the user's own, so Exa's copy still decides.
  assert.equal(state({ ...fresh, via: undefined, pasted: true, copy: { text: linkedIn().text, date: "2026-12-20" } }), "wait");
  assert.equal(state(linkedIn(), { ...edit, done: null }), "none");
  assert.equal(state(null), undefined);
});
test("Headline words leave out employers and compare with the user's", () => {
  const heads = ["Product Manager at Google | Search", "Senior Product Manager @ Acme", "Product Manager, Search", "Search Engineer at Google"];
  const w = A.headlineWords(heads, [linkedIn()]);
  assert.deepEqual(w.words, [{ word: "product manager", times: 3, yours: false }, { word: "search", times: 3, yours: true }]);
  assert.equal(A.headlineWords(heads, []).words[0].yours, null);
  assert.deepEqual(A.headlineWords([], []).words, []);
});
test("Two AIs on one job are shown together but never as before and after", () => {
  const a = { version: 2, id: "a", jd, model: "gpt-6.2-sol", searches: [answer("1. Ana")] };
  const b = { ...a, id: "b", model: "claude-sonnet-5-6" };
  assert.equal(A.otherModel(a, [a, b]).id, "b");
  assert.equal(A.otherModel(a, [a, { ...b, jd: "other" }]), undefined);
  assert.equal(A.otherModel(a, [a, { ...a, id: "c", model: "gpt-6-luna" }]), undefined);
  assert.equal(A.comparable(a, b), false);
});

/* Subscriptions */
const Plans = require("./plans.cjs");
const jsonl = (events) => events.map((e) => JSON.stringify(e)).join("\n") + "\nnot json\n";
const claudeRun = (result = {}) =>
  jsonl([
    { type: "system", subtype: "init" },
    { type: "assistant", message: { content: [{ type: "thinking", thinking: "Plan" }, { type: "tool_use", id: "1", name: "WebSearch", input: { query: "pm search" } }] } },
    { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "1" }] }, tool_use_result: { results: [{ content: [{ title: "A", url: "https://ana.example/about" }, { title: "B", url: page }] }, "note"] } },
    { type: "assistant", message: { content: [{ type: "tool_use", id: "2", name: "WebFetch", input: { url: "https://ana.example/about" } }, { type: "tool_use", id: "3", name: "WebFetch", input: { url: "https://x.example" } }] } },
    { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "2" }] }, tool_use_result: { url: "https://ana.example/about", code: 200, result: "Ana leads search" } },
    { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "3", is_error: true }] }, tool_use_result: "Error" },
    { type: "result", subtype: "success", is_error: false, result: "## Recommended\n1. **Ana Other** — Led search. [Site](https://ana.example/about)", ...result },
  ]);
const codexRun = (results = true) => {
  const item = (x) => ({ type: "item.completed", item: { type: "web_search", ...x } });
  const with_ = (r) => (results ? { results: r } : {});
  return jsonl([
    { type: "thread.started" },
    { type: "item.completed", item: { type: "agent_message", text: "I’ll look.", phase: "commentary" } },
    item({ query: "pm search", action: { type: "search", query: "pm search" }, ...with_([{ url: page }]) }),
    item({ query: "", action: { type: "other" }, ...with_([{ url: "https://ana.example/about" }]) }),
    item({ query: "", action: { type: "other" }, ...with_([{ title: "Internal Error" }]) }),
    { type: "item.completed", item: { type: "agent_message", text: "1. **Ana Other** — Led search. https://ana.example/about", phase: "final_answer" } },
    { type: "turn.completed" },
  ]);
};
// Stand-ins for the real tools, first on the PATH.
function fakeTools(t, answers) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tools-"));
  const log = path.join(dir, "log.jsonl");
  for (const [name, a] of Object.entries(answers))
    fs.writeFileSync(
      path.join(dir, name),
      `#!${process.execPath}
const fs = require("fs"), args = process.argv.slice(2);
if (args[1] === "status") { process.stdout.write(${JSON.stringify(a.status)}); process.exit(); }
const input = fs.readFileSync(0, "utf8");
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ name: ${JSON.stringify(name)}, args, input, env: process.env, cwd: process.cwd(), files: fs.readdirSync(".") }) + "\\n");
process.stdout.write(${JSON.stringify(a.out || "")});
process.stderr.write(${JSON.stringify(a.err || "")});
process.exitCode = ${a.code || 0};
`,
      { mode: 0o755 },
    );
  const before = process.env.PATH;
  process.env.PATH = dir + path.delimiter + before;
  t.after(() => {
    process.env.PATH = before;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return { dir, calls: () => (fs.existsSync(log) ? fs.readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : []) };
}
const onPlan = JSON.stringify({ loggedIn: true, authMethod: "claude.ai", apiProvider: "firstParty" });
const chatGPT = "Logged in using ChatGPT\n";

test("Both tools' records become the same steps", () => {
  const c = Plans.parseClaude(claudeRun());
  assert.deepEqual(c.steps.map((s) => [s.type, s.ok]), [["thought", undefined], ["search", true], ["open", true], ["open", false]]);
  assert.deepEqual(c.steps[1].urls, ["https://ana.example/about", page]);
  assert.match(c.text, /^## Recommended/);
  const x = Plans.parseCodex(codexRun());
  assert.deepEqual(x.steps.map((s) => [s.type, s.ok]), [["search", true], ["open", true], ["open", false]]);
  assert.equal(x.partial, false);
  assert.match(x.text, /^1\. /);
  assert.equal(Plans.parseCodex(codexRun(false)).partial, true);
  assert.equal(Plans.parseClaude("").error, "unfinished");
  assert.equal(Plans.parseCodex(jsonl([{ type: "turn.failed", error: { message: "usage limit" } }])).error, "usage limit");
});
test("Only a plan sign-in counts as ready", () => {
  const claude = (x) => Plans.readStatus("claude", { out: JSON.stringify(x), err: "" });
  assert.equal(claude(JSON.parse(onPlan)), "ready");
  assert.equal(claude({ loggedIn: true, authMethod: "api_key", apiProvider: "firstParty" }), "key");
  assert.equal(claude({ loggedIn: true, authMethod: "claude.ai", apiProvider: "bedrock" }), "key");
  assert.equal(claude({ loggedIn: false }), "out");
  assert.equal(Plans.readStatus("claude", { out: "?", err: "" }), "out");
  const codex = (err) => Plans.readStatus("openai", { out: "", err });
  assert.deepEqual([codex(chatGPT), codex("Logged in using an API key - sk-***"), codex("Not logged in")], ["ready", "key", "out"]);
});
test("A plan search is blind, locked down and never given an API key", async (t) => {
  const tools = fakeTools(t, { claude: { status: onPlan, out: claudeRun() }, codex: { status: chatGPT, out: codexRun() } });
  for (const k of ["OPENAI_API_KEY", "ANTHROPIC_API_KEY", "CODEX_API_KEY", "ANTHROPIC_AUTH_TOKEN"]) {
    const was = process.env[k];
    process.env[k] = "secret-" + k;
    t.after(() => (was === undefined ? delete process.env[k] : (process.env[k] = was)));
  }
  t.mock.method(global, "fetch", async () => assert.fail("used the API"));
  for (const model of ["plan:claude-sonnet-5-6", "plan:gpt-6.2-sol"]) {
    const run = await A.search({ model, keys: { openai: "k", claude: "k" }, job, profile });
    const [s] = run.searches;
    assert.deepEqual([s.found.includes(page), s.cites, A.stage(s, profile).stage], [true, ["https://ana.example/about"], "found"]);
    assert.equal(A.everyone(run, profile)[0].name, "Ana Other");
    assert.equal(run.model, model);
  }
  const [c, x] = tools.calls();
  for (const call of [c, x]) {
    assert(!/morgan/i.test(call.args.join(" ") + call.input));
    assert(!/secret-/.test(JSON.stringify(call.env)));
    assert(call.input.includes(jd));
    assert(!call.args.join(" ").includes(jd));
    assert.deepEqual(call.files, []);
    assert(!fs.existsSync(call.cwd));
  }
  const after = (call, flag) => call.args[call.args.indexOf(flag) + 1];
  assert.equal(after(c, "--tools"), "WebSearch,WebFetch");
  assert(c.args.includes("--safe-mode") && c.args.includes("--no-session-persistence"));
  assert.equal(after(c, "--model"), "claude-sonnet-5-6");
  assert(x.args.includes("--ephemeral") && x.args.includes("--ignore-user-config") && x.args.includes("skills.include_instructions=false"));
  assert(x.args.some((v, i) => v === "shell_tool" && x.args[i - 1] === "--disable"));
  assert(!x.args.some((v) => /danger|bypass|workspace-write/.test(v)));
});
test("Suggestions on a plan get no web tools", async (t) => {
  const tools = fakeTools(t, { claude: { status: onPlan, out: claudeRun({ result: 'Here: {"a":1}' }) } });
  assert.deepEqual(await P.json("plan:claude-haiku-5-5", {}, "Return JSON"), { a: 1 });
  const { args } = tools.calls()[0];
  assert.equal(args[args.indexOf("--tools") + 1], "");
  assert(!args.includes("--allowedTools"));
});
test("Plan problems are explained and never fall back to a key", async (t) => {
  t.mock.method(global, "fetch", async () => assert.fail("used the API"));
  const ask = () => P.json("plan:claude-haiku-5-5", { claude: "k" }, "x");
  const set = (a) => fakeTools(t, { claude: { status: onPlan, ...a } });
  set({ out: claudeRun({ is_error: true, result: "You've hit your session limit · resets 3pm" }), code: 1 });
  await assert.rejects(ask(), /reached a limit on your Claude plan/);
  set({ status: JSON.stringify({ loggedIn: false }) });
  await assert.rejects(ask(), /isn’t signed in. Run “claude auth login”/);
  set({ status: JSON.stringify({ loggedIn: true, authMethod: "api_key", apiProvider: "firstParty" }) });
  await assert.rejects(ask(), /signed in with an API key, not a plan/);
  set({ out: "garbage", code: 0 });
  await assert.rejects(ask(), /couldn’t finish/);
  set({ err: "error: unknown option '--safe-mode'", code: 1 });
  await assert.rejects(ask(), /Update Claude Code/);
  set({ out: claudeRun({ result: "No JSON" }) });
  await assert.rejects(ask(), /unreadable answer/);
  const { command } = Plans.tools.claude;
  Plans.tools.claude.command = "no-such-tool-here";
  t.after(() => (Plans.tools.claude.command = command));
  await assert.rejects(ask(), /isn’t installed/);
  assert.equal(await Plans.status("claude"), "missing");
});
test("A tool that hangs is stopped and its folder removed", async () => {
  const r = await Plans.run(process.execPath, ["-e", "console.log(process.cwd());setInterval(()=>{},1000)"], { seconds: 0.6 });
  assert.match(r.stopped, /too long/);
  assert(!fs.existsSync(r.out.trim()));
});

/* Server */
test("The server guards requests, hides keys and enforces the limit", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "visibility-"));
  const port = 20000 + Math.floor(Math.random() * 20000),
    base = "http://127.0.0.1:" + port;
  const env = { ...process.env, PORT: port, JOB_SEARCH_AEO_DATA: dir };
  for (const k of ["OPENAI", "ANTHROPIC", "XAI", "EXA"])
    delete env[k + "_API_KEY"];
  const child = spawn(process.execPath, [path.join(__dirname, "server.cjs")], {
    env,
  });
  t.after(() => {
    child.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  await new Promise((r) => child.stdout.once("data", r));
  const send = async (body, origin = base) => {
    const r = await fetch(base + "/api", {
      method: "POST",
      headers: { "content-type": "application/json", origin },
      body: JSON.stringify(body),
    });
    return { status: r.status, body: await r.json() };
  };
  assert.equal((await send({ op: "erase" }, "https://evil.example")).status, 403);
  assert.equal((await send({ op: "constructor" })).status, 400);
  const form = {
    op: "save",
    name: "Morgan",
    website: "https://127.0.0.1/",
    jd: "x".repeat(80),
  };
  assert.match((await send(form)).body.error, /OpenAI key/);
  const saved = await send({
    op: "settings",
    model: "gpt-6-luna",
    openai: "sk-very-secret",
    limit: "0",
  });
  assert.equal(saved.body.keys.openai, true);
  assert(!JSON.stringify(saved.body).includes("very-secret"));
  assert.match((await send(form)).body.error, /monthly limit/);
  await send({ op: "settings", model: "gpt-6-luna", limit: "5" });
  assert.match(
    (await send({ ...form, jd: "We want someone just like Morgan to lead our search product team." })).body.error,
    /contains your name/,
  );
  assert.match((await send({ op: "quick" })).body.error, /job description first/);
  // A plan needs no key and sets nothing aside.
  const plan = await send({ op: "settings", model: "plan:claude-haiku-5-5", limit: "0" });
  assert.equal(plan.status, 200);
  assert.equal(plan.body.aiCost, 0);
  assert(["ready", "key", "out", "missing"].includes(plan.body.plans.claude.state));
  assert.equal((await send({ op: "settings", model: "plan:nope", limit: "0" })).status, 400);
  assert.equal((await send({ op: "erase" })).body.keys.openai, false);
});
