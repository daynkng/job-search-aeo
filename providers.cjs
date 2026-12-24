const { sourcingInstructions, check, norm, clean } = require("./engine.cjs");
const enabled = (k) =>
  ["ai", "exa", "claude", "grok"].filter((t) => t === "ai" || k[t]);
const unique = (a) => [...new Set(a.filter(Boolean))];
const models = {
  ai: require("./engine.cjs").model,
  claude: "claude-haiku-5-5",
  grok: "grok-4.7",
};
async function json(type, key, input, model = models[type]) {
  if (type === "ai")
    return require("./engine.cjs").ai(key, input, false, true, model, 3800);
  const claude = type === "claude";
  const response = await fetch(
    claude
      ? "https://api.anthropic.com/v1/messages"
      : "https://api.x.ai/v1/responses",
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(claude
          ? { "x-api-key": key, "anthropic-version": "2023-06-01" }
          : { authorization: "Bearer " + key }),
      },
      body: JSON.stringify(
        claude
          ? {
              model,
              max_tokens: 3800,
              messages: [{ role: "user", content: input }],
            }
          : { model, store: false, input, max_output_tokens: 3800 },
      ),
      signal: AbortSignal.timeout(120000),
    },
  );
  check(response.ok, type + " returned HTTP " + response.status);
  const data = await response.json();
  check(
    claude ? data.stop_reason === "end_turn" : data.status === "completed",
    "Incomplete answer from " + type,
  );
  const blocks = claude
    ? data.content
    : data.output.flatMap((o) => o.content || []);
  return JSON.parse(
    blocks
      .map((b) => b.text)
      .filter(Boolean)
      .join("\n")
      .trim()
      .replace(/^```(?:json)?|```$/gi, ""),
  );
}
async function lookup(type, q, p, k, identity = false, options = {}) {
  const instructions = options.instructions || sourcingInstructions;
  const claude = type === "claude",
    model = models[type];
  const input = identity
    ? "Search for " +
      q +
      ". Cite only matching public profiles. Say AMBIGUOUS if several people might match."
    : q;
  const base = {
    type,
    q,
    time: new Date().toISOString(),
    model,
    settings: {
      model,
      tool: claude ? "web_search_20250305" : "web_search + x_search",
      location: "provider default",
      output: 1800,
      maxCalls: claude ? options.maxCalls || 1 : "provider default",
    },
  };
  try {
    const response = await fetch(
      claude
        ? "https://api.anthropic.com/v1/messages"
        : "https://api.x.ai/v1/responses",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(claude
            ? { "x-api-key": k[type], "anthropic-version": "2023-06-01" }
            : { authorization: "Bearer " + k[type] }),
        },
        body: JSON.stringify(
          claude
            ? {
                model,
                max_tokens: 1800,
                ...(!identity ? { system: instructions } : {}),
                messages: [{ role: "user", content: input }],
                tools: [
                  {
                    type: "web_search_20250305",
                    name: "web_search",
                    max_uses: options.maxCalls || 1,
                  },
                ],
              }
            : {
                model,
                store: false,
                input: identity
                  ? input
                  : [
                      { role: "system", content: instructions },
                      { role: "user", content: input },
                    ],
                tools: [{ type: "web_search" }, { type: "x_search" }],
                max_output_tokens: 1800,
              },
        ),
        signal: AbortSignal.timeout(120000),
      },
    );
    check(response.ok, type + " HTTP " + response.status);
    const data = await response.json();
    let text,
      cites,
      sources = [],
      calls = [],
      snippets = [];
    if (claude) {
      const blocks = data.content || [];
      calls = blocks
        .filter((b) => b.type === "server_tool_use")
        .map((b) => ({ type: b.name, query: b.input?.query, id: b.id }));
      const results = blocks.filter((b) => b.type === "web_search_tool_result");
      check(
        data.stop_reason === "end_turn" &&
          results.length &&
          results.every((b) => Array.isArray(b.content)),
        "Claude web search incomplete",
      );
      snippets = results
        .flatMap((b) => b.content)
        .map(({ title, url }, i) => ({ title, url, rank: i + 1 }));
      for (const call of calls)
        if (call.id)
          call.urls =
            results
              .find((b) => b.tool_use_id === call.id)
              ?.content.map((z) => z.url) || [];
      if (calls.length > 1) for (const z of snippets) delete z.rank;
      sources = snippets.map((z) => z.url);
      text = blocks
        .map((b) => b.text)
        .filter(Boolean)
        .join("\n");
      cites = blocks.flatMap((b) => b.citations || []).map((c) => c.url);
    } else {
      calls = (data.output || [])
        .filter((o) => /^(?:web|x)_search_call$/.test(o.type) && o.action)
        .map((o) => ({
          type: o.type,
          queries: o.action.queries || [o.action.query].filter(Boolean),
        }));
      const blocks = (data.output || []).flatMap((o) => o.content || []);
      text = blocks
        .map((b) => b.text)
        .filter(Boolean)
        .join("\n");
      cites = [
        ...(data.citations || []),
        ...blocks.flatMap((b) => b.annotations || []).map((c) => c.url),
      ];
      check(
        data.status === "completed" && cites.length,
        "Grok returned no verifiable search citations",
      );
    }
    check(text, "Empty search answer");
    cites = unique(cites);
    const status = text.toLowerCase().includes(p.name.toLowerCase())
      ? "Review"
      : cites.some((u) => p.links.some((l) => norm(u) === norm(l)))
        ? "Cited only"
        : "Absent";
    return {
      ...base,
      model: data.model || model,
      excerpts: claude
        ? Object.fromEntries(
            data.content.flatMap((b) =>
              (b.citations || [])
                .filter((c) => c.url)
                .map((c) => [
                  c.url,
                  clean(c.cited_text || b.text).slice(0, 300),
                ]),
            ),
          )
        : {},
      ...(claude && options.maxCalls
        ? {
            linkedText: data.content
              .filter((b) => b.text)
              .map((b) =>
                [
                  b.text,
                  ...(b.citations || [])
                    .map((c) => c.url)
                    .filter((u) => u && !b.text.includes(u)),
                ].join(" "),
              )
              .join("\n"),
          }
        : {}),
      snippets,
      calls,
      cites,
      sources,
      text,
      status,
      hasSources: claude,
    };
  } catch (e) {
    return { ...base, status: "Incomplete", error: e.message };
  }
}
module.exports = { models, json, lookup, enabled };
