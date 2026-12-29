// Search and text requests. Each search returns the same shape for any model.
const { check, redact, owns, clean } = require("./pages.cjs");
const Plans = require("./plans.cjs");

const byKey = [
  { id: "gpt-6.2-sol", label: "GPT-6.2 Sol", type: "openai" },
  { id: "gpt-6-luna", label: "GPT-6 Luna (cheapest)", type: "openai" },
  { id: "claude-sonnet-5-6", label: "Claude Sonnet 5.6", type: "claude" },
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5", type: "claude" },
  { id: "claude-opus-5-6", label: "Claude Opus 5.6", type: "claude" },
];
// The same models, run on a subscription through the provider's own tool.
const models = [
  ...byKey,
  ...byKey.map((m) => ({ ...m, id: "plan:" + m.id, label: m.label.replace(/ \(.*/, ""), plan: true })),
];
const names = { openai: "OpenAI", claude: "Anthropic", exa: "Exa" };
const urls = {
  openai: "https://api.openai.com/v1/responses",
  claude: "https://api.anthropic.com/v1/messages",
  exa: "https://api.exa.ai/",
};
const unique = (a) => [...new Set(a.filter(Boolean))];

async function post(type, key, body, path = "") {
  check(key, "Add your " + names[type] + " key in Settings.");
  let r;
  try {
    r = await fetch(urls[type] + path, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(type === "claude"
          ? { "x-api-key": key, "anthropic-version": "2023-06-01" }
          : type === "exa"
            ? { "x-api-key": key }
            : { authorization: "Bearer " + key }),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(240000),
    });
  } catch (e) {
    throw Error(
      names[type] +
        (e.name === "TimeoutError"
          ? " took too long to answer."
          : " could not be reached."),
    );
  }
  if (r.ok) return r.json();
  const why = {
    401: "rejected the key. Check it in Settings.",
    402: "says the account is out of credit.",
    403: "denied access. Check the key’s permissions.",
    404: "doesn’t offer this model to your account.",
    429: "says you hit a rate or credit limit. Try again later.",
  }[r.status];
  const detail = await r.text().catch(() => "");
  const error = Error(
    names[type] + " " + (why || "returned an error (HTTP " + r.status + ")."),
  );
  throw Object.assign(error, { status: r.status, detail });
}

// Put each citation next to the words it supports, so a link can be tied to
// the list entry it belongs to.
function withCitations(block) {
  let text = block.text || "";
  const marks = (block.annotations || [])
    .filter((a) => a.url && Number.isInteger(a.end_index))
    .sort((a, b) => b.end_index - a.end_index);
  for (const { url, end_index: end } of marks) {
    const line = text.slice(text.lastIndexOf("\n", end - 1) + 1, end);
    if (end <= text.length && !line.includes(url))
      text = text.slice(0, end) + " " + url + " " + text.slice(end);
  }
  return text;
}
const words = (text) => redact(text).slice(0, 4000);
const joined = (steps) =>
  unique(steps.flatMap((s) => (s.type === "search" ? s.urls : [])));

function parseResponses(data) {
  check(data.status === "completed", "OpenAI gave an incomplete answer.");
  const output = data.output || [];
  const blocks = output
    .filter((o) => o.type === "message" && o.phase !== "commentary")
    .flatMap((o) => o.content || []);
  const steps = output.flatMap((o) => {
    if (o.type === "reasoning") {
      const text = (o.summary || []).map((s) => s.text).join("\n").trim();
      return text ? [{ type: "thought", text }] : [];
    }
    if (o.type !== "web_search_call") return [];
    const a = o.action || {},
      ok = o.status === "completed";
    if (a.type === "open_page") return [{ type: "open", url: a.url, ok }];
    if (a.type === "find_in_page")
      return [{ type: "find", url: a.url, pattern: a.pattern, ok }];
    return [
      {
        type: "search",
        queries: unique(a.queries || [a.query]),
        urls: unique((a.sources || []).map((s) => s.url)),
        ok,
      },
    ];
  });
  return {
    text: blocks.map((b) => b.text || "").join("\n").trim(),
    linked: blocks.map(withCitations).join("\n").trim(),
    cites: unique(
      blocks.flatMap((b) => b.annotations || []).map((a) => a.url),
    ),
    steps,
    searched: steps.some((s) => s.type === "search" && s.ok),
  };
}
function parseClaude(blocks) {
  const results = new Map(
    blocks.filter((b) => b.tool_use_id).map((b) => [b.tool_use_id, b.content]),
  );
  const steps = [];
  let text = "",
    linked = "";
  // Text written before the last tool call is commentary, not the answer.
  const last = blocks.findLastIndex((b) => b.type === "server_tool_use");
  blocks.forEach((b, i) => {
    if (b.type === "thinking" && b.thinking?.trim())
      steps.push({ type: "thought", text: b.thinking.trim() });
    if (b.type === "server_tool_use") {
      const r = results.get(b.id);
      if (b.name === "web_search")
        steps.push({
          type: "search",
          queries: unique([b.input?.query]),
          urls: Array.isArray(r) ? unique(r.map((x) => x.url)) : [],
          ok: Array.isArray(r),
        });
      if (b.name === "web_fetch")
        steps.push({
          type: "open",
          url: r?.url || b.input?.url,
          ok: r?.type === "web_fetch_result",
          text: words(r?.content?.source?.type === "text" ? r.content.source.data : ""),
        });
    }
    if (b.type !== "text" || i < last) return;
    text += b.text;
    const end = b.text.trimEnd().length;
    linked +=
      b.text.slice(0, end) +
      unique((b.citations || []).map((c) => c.url))
        .filter((u) => !b.text.includes(u))
        .map((u) => " " + u + " ")
        .join("") +
      b.text.slice(end);
  });
  return {
    text: text.trim(),
    linked: linked.trim(),
    cites: unique(
      blocks.flatMap((b) => b.citations || []).map((c) => c.url),
    ),
    steps,
    searched: steps.some((s) => s.type === "search" && s.ok),
  };
}
async function claude(key, body) {
  const blocks = [];
  let messages = body.messages;
  for (let turn = 0; turn < 5; turn++) {
    const data = await post("claude", key, { ...body, messages });
    blocks.push(...(data.content || []));
    if (data.stop_reason === "end_turn") return blocks;
    check(
      data.stop_reason === "pause_turn",
      "Anthropic gave an incomplete answer.",
    );
    messages = [...body.messages, { role: "assistant", content: blocks }];
  }
  throw Error("Anthropic took too many steps to answer.");
}

const typeOf = (model) => models.find((m) => m.id === model)?.type;
const onPlan = (model) => !!models.find((m) => m.id === model)?.plan;
const bare = (model) => model.replace(/^plan:/, "");
const linksIn = (text) =>
  unique((text.match(/https?:\/\/[^\s<>"'\])}]+/g) || []).map((u) => u.replace(/[.,;:!?]+$/, "")));

async function openai(key, body) {
  const ask = (reasoning) =>
    post("openai", key, { ...body, store: false, reasoning });
  try {
    return await ask({ effort: "medium", summary: "auto" });
  } catch (e) {
    // Some accounts must be verified before they can receive summaries.
    if (e.status !== 400 || !/summar|verif/i.test(e.detail)) throw e;
    return ask({ effort: "medium" });
  }
}

async function searchOnPlan(model, system, input) {
  const type = typeOf(model),
    { tool } = Plans.tools[type];
  const { text, steps, partial } = await Plans.request(type, { model: bare(model), web: true, system, input });
  check(text, tool + " returned an empty answer.");
  check(steps.some((s) => s.type === "search" && s.ok), tool + " answered without searching the web.");
  return {
    text,
    linked: text,
    cites: linksIn(text),
    steps: steps.map((s) => (s.type === "open" && s.text ? { ...s, text: words(s.text) } : s)),
    searched: true,
    found: joined(steps),
    // Set when the tool doesn't say which pages its searches found.
    ...(partial ? { partial: true } : {}),
  };
}
async function search(model, keys, instructions, prompt) {
  if (onPlan(model)) return searchOnPlan(model, instructions, prompt);
  const type = typeOf(model),
    key = keys[type];
  const answer =
    type === "claude"
      ? parseClaude(
          await claude(key, {
            model,
            max_tokens: 20000,
            thinking: { type: "adaptive", display: "summarized" },
            system: instructions,
            messages: [{ role: "user", content: prompt }],
            tools: [
              { type: "web_search_20250305", name: "web_search", max_uses: 8 },
              {
                type: "web_fetch_20250910",
                name: "web_fetch",
                max_uses: 8,
                max_content_tokens: 6000,
              },
            ],
          }),
        )
      : parseResponses(
          await openai(key, {
            model,
            max_output_tokens: 20000,
            max_tool_calls: 12,
            tool_choice: "required",
            include: ["web_search_call.action.sources"],
            tools: [{ type: "web_search" }],
            input: [
              { role: "system", content: instructions },
              { role: "user", content: prompt },
            ],
          }),
        );
  check(answer.text, names[type] + " returned an empty answer.");
  check(answer.searched, names[type] + " answered without searching the web.");
  return { ...answer, found: joined(answer.steps) };
}

async function json(model, keys, input) {
  const type = typeOf(model),
    key = keys[type];
  const { text } = onPlan(model)
    ? await Plans.request(type, {
        model: bare(model),
        web: false,
        system: "Follow the request exactly. Reply with only the JSON it asks for.",
        input,
      })
    : type === "claude"
      ? parseClaude(
          await claude(key, {
            model,
            max_tokens: 20000,
            messages: [{ role: "user", content: input }],
          }),
        )
      : parseResponses(
          await post(type, key, {
            model,
            store: false,
            max_output_tokens: 20000,
            input,
          }),
        );
  try {
    return JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
  } catch {
    throw Error(names[type] + " returned an unreadable answer. Try again.");
  }
}

/* Exa */
async function exa(key, path, body) {
  const data = await post("exa", key, body, path);
  check(Array.isArray(data.results), "Exa gave an incomplete answer.");
  return data.results;
}
// Exa profiles open with "# Name" and then the person's headline.
const headline = (text) =>
  clean(
    String(text || "")
      .split("\n")
      .filter((l) => l.trim() && !l.startsWith("#"))[0],
  ).slice(0, 160);
async function people(key, query, count = 100) {
  const results = await exa(key, "search", {
    query,
    category: "people",
    type: "auto",
    numResults: count,
    contents: { text: { maxCharacters: 800 } },
  });
  return results.map((r) => ({
    title: redact(r.title),
    url: r.url,
    headline: redact(headline(r.text)),
  }));
}
async function contents(key, links, size = 6000) {
  const results = await exa(key, "contents", {
    urls: links,
    text: { maxCharacters: size },
  });
  return results.map((r) => ({
    url: r.url,
    text: r.text || "",
    date: r.publishedDate,
  }));
}
// Read a LinkedIn profile from Exa's index. A same-name profile never counts.
async function profile(key, link, name) {
  const match = (list) => list.find((r) => owns(link, r.url) && r.text);
  const direct = await contents(key, [link], 14000).catch(() => []);
  if (match(direct)) return match(direct);
  const found = await exa(key, "search", {
    query: name + " LinkedIn profile",
    category: "people",
    type: "auto",
    numResults: 10,
    contents: { text: { maxCharacters: 14000 } },
  });
  const hit = match(found);
  return hit ? { text: hit.text, date: hit.publishedDate } : null;
}
async function byName(key, name) {
  const results = await exa(key, "search", {
    query: name,
    type: "auto",
    numResults: 10,
  });
  return results.map((r) => ({ title: redact(r.title), url: r.url }));
}

module.exports = {
  models,
  names,
  typeOf,
  onPlan,
  linksIn,
  search,
  json,
  people,
  headline,
  contents,
  profile,
  byName,
  parseResponses,
  parseClaude,
};
