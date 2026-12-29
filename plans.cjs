// Runs requests on a ChatGPT or Claude subscription, using the provider's own
// command-line tool on this computer. People sign in to the tool themselves.
// The app never sees a password or token.
const { spawn } = require("node:child_process"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");

const tools = {
  claude: {
    plan: "Claude plan",
    tool: "Claude Code",
    command: "claude",
    login: "claude auth login",
    install: "https://code.claude.com/docs/en/setup",
  },
  openai: {
    plan: "ChatGPT plan",
    tool: "Codex",
    command: "codex",
    login: "codex login",
    install: "https://learn.chatgpt.com/docs/codex/cli",
  },
};

// The tools are often installed outside the PATH an app is started with.
const folders = () => [
  ...(process.env.PATH || "").split(path.delimiter),
  path.join(os.homedir(), ".local", "bin"),
  path.join(os.homedir(), ".claude", "local"),
  "/opt/homebrew/bin",
  "/usr/local/bin",
];
function find(type) {
  const names =
    process.platform === "win32" ? [tools[type].command + ".exe"] : [tools[type].command];
  for (const dir of folders())
    for (const name of names) {
      const file = path.join(dir, name);
      try {
        if (!path.isAbsolute(file) || !fs.statSync(file).isFile()) continue;
        fs.accessSync(file, fs.constants.X_OK);
        return file;
      } catch {}
    }
  return null;
}

// Only what the tools need to start and find their own login. Leaving out API
// keys means a run can't be billed to one.
const passed =
  /^(HOME|USER|LOGNAME|LANG|LC_ALL|TMPDIR|TEMP|TMP|CODEX_HOME|CLAUDE_CONFIG_DIR|CLAUDE_CODE_OAUTH_TOKEN|(HTTPS?|NO|ALL)_PROXY|SSL_CERT_(FILE|DIR)|NODE_EXTRA_CA_CERTS|USERPROFILE|APPDATA|LOCALAPPDATA|SYSTEMROOT|COMSPEC|PATHEXT)$/i;
const environment = () => ({
  ...Object.fromEntries(Object.entries(process.env).filter(([k]) => passed.test(k))),
  PATH: folders().join(path.delimiter),
});

// Runs in an empty folder that is deleted afterwards, without a shell.
function run(file, args, { input = "", seconds = 480 } = {}) {
  const cwd = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "search-"));
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { cwd, env: environment(), stdio: "pipe" });
    let out = "",
      err = "",
      stopped = "";
    const stop = (why) => {
      stopped ||= why;
      child.kill();
      setTimeout(() => child.kill("SIGKILL"), 3000).unref();
    };
    const timer = setTimeout(() => stop("took too long to answer."), seconds * 1000);
    child.stdout.setEncoding("utf8").on("data", (x) => {
      out += x;
      if (out.length > 30e6) stop("returned too much text.");
    });
    child.stderr.setEncoding("utf8").on("data", (x) => (err = (err + x).slice(-20000)));
    child.stdin.on("error", () => {});
    child.stdin.end(input);
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ out, err, code, stopped });
    });
  }).finally(() => fs.rmSync(cwd, { recursive: true, force: true }));
}

const off =
  "shell_tool unified_exec apps plugins hooks browser_use in_app_browser computer_use image_generation view_image tool_suggest sleep_tool".split(" ");
const settings = [
  "project_doc_max_bytes=0",
  "skills.include_instructions=false",
  "skills.bundled.enabled=false",
  "include_environment_context=false",
  "include_permissions_instructions=false",
  "include_apps_instructions=false",
  'approval_policy="never"',
  'default_permissions="search"',
  'permissions.search.filesystem={":minimal"="read"}',
];
// Web search and page reading only: no commands, files, add-ons, memory or
// personal instructions, and nothing saved.
const args = {
  claude: ({ model, web, system }) => [
    "-p",
    ...["--model", model, "--output-format", "stream-json", "--verbose"],
    ...["--safe-mode", "--strict-mcp-config", "--disable-slash-commands", "--no-session-persistence"],
    ...["--setting-sources", ""],
    ...["--tools", web ? "WebSearch,WebFetch" : ""],
    ...(web ? ["--allowedTools", "WebSearch,WebFetch"] : []),
    ...["--system-prompt", system],
  ],
  openai: ({ model, web, system }) => [
    ...["exec", "--json", "--ephemeral", "--ignore-user-config", "--ignore-rules"],
    ...["--skip-git-repo-check", "--model", model],
    ...["--web-search", web ? "live" : "disabled", "--reasoning-summary", "auto"],
    ...["--no-read-memories", "--no-subagents"],
    ...off.flatMap((x) => ["--disable", x]),
    ...settings.flatMap((x) => ["-c", x]),
    ...["-c", "developer_instructions=" + JSON.stringify(system)],
    "-",
  ],
};

/* Signing in happens in the tool. This only reads whether it's done. */
function readStatus(type, { out, err }) {
  if (type === "openai") {
    const text = out + err;
    return /using ChatGPT/i.test(text) ? "ready" : /API key/i.test(text) ? "key" : "out";
  }
  try {
    const s = JSON.parse(out);
    if (!s.loggedIn) return "out";
    return s.apiProvider === "firstParty" && ["claude.ai", "oauth_token"].includes(s.authMethod)
      ? "ready"
      : "key";
  } catch {
    return "out";
  }
}
async function status(type) {
  const file = find(type);
  if (!file) return "missing";
  try {
    return readStatus(
      type,
      await run(file, type === "claude" ? ["auth", "status"] : ["login", "status"], { seconds: 15 }),
    );
  } catch {
    return "missing";
  }
}
const statuses = async () => {
  const types = Object.keys(tools);
  const found = await Promise.all(types.map(status));
  return Object.fromEntries(types.map((t, i) => [t, found[i]]));
};

/* Reading what each tool reports */
const lines = (out) =>
  out.split("\n").flatMap((l) => {
    try {
      return [JSON.parse(l)];
    } catch {
      return [];
    }
  });
const unique = (a) => [...new Set(a.filter(Boolean))];
function parseClaude(out) {
  const events = lines(out),
    results = new Map(),
    steps = [];
  for (const e of events)
    if (e.type === "user" && Array.isArray(e.message?.content))
      for (const b of e.message.content)
        if (b.type === "tool_result")
          results.set(b.tool_use_id, { failed: !!b.is_error, data: e.tool_use_result });
  for (const e of events)
    if (e.type === "assistant")
      for (const b of e.message?.content || []) {
        if (b.type === "thinking" && b.thinking?.trim())
          steps.push({ type: "thought", text: b.thinking.trim() });
        if (b.type !== "tool_use") continue;
        const { failed = true, data } = results.get(b.id) || {};
        if (b.name === "WebSearch")
          steps.push({
            type: "search",
            queries: unique([b.input?.query]),
            urls: unique((data?.results || []).flatMap((r) => r?.content || []).map((x) => x?.url)),
            ok: !failed,
          });
        if (b.name === "WebFetch")
          steps.push({
            type: "open",
            url: data?.url || b.input?.url,
            ok: !failed && !(data?.code >= 400),
            text: typeof data?.result === "string" ? data.result : "",
          });
      }
  const last = events.findLast((e) => e.type === "result");
  return {
    text: last && !last.is_error ? String(last.result || "").trim() : "",
    steps,
    error: !last ? "unfinished" : last.is_error || last.subtype !== "success" ? String(last.result || last.subtype) : "",
  };
}
function parseCodex(out) {
  const events = lines(out);
  const items = events.filter((e) => e.type === "item.completed").map((e) => e.item || {});
  const steps = items.flatMap((x) => {
    if (x.type === "reasoning") return x.text?.trim() ? [{ type: "thought", text: x.text.trim() }] : [];
    if (x.type !== "web_search") return [];
    const a = x.action || {},
      urls = unique((x.results || []).map((r) => r?.url));
    if (a.type === "open_page") return [{ type: "open", url: a.url, ok: !!a.url }];
    if (a.type === "find_in_page")
      return [{ type: "find", url: a.url, pattern: a.pattern, ok: !!a.url }];
    const queries = unique(a.queries || [a.query || x.query]);
    if (queries.length) return [{ type: "search", queries, urls, ok: true }];
    // An opened page has no query, only the page itself, or no address if it failed.
    return x.results?.length ? [{ type: "open", url: urls[0], ok: !!urls[0] }] : [];
  });
  const searches = items.filter((x) => x.type === "web_search" && (x.query || x.action?.type === "search"));
  const said = items.filter((x) => x.type === "agent_message");
  const done = events.some((e) => e.type === "turn.completed");
  const failed = events.findLast((e) => e.type === "turn.failed" || e.type === "error");
  return {
    text: (said.findLast((x) => x.phase === "final_answer") || said.at(-1))?.text?.trim() || "",
    steps,
    // The results aren't documented, so a version of Codex may leave them out.
    partial: searches.length > 0 && !searches.some((x) => x.results),
    error: done ? "" : String(failed?.error?.message || failed?.message || "unfinished"),
  };
}

// Never falls back to an API key: a run either uses the plan or stops.
async function request(type, options) {
  const { plan, tool, login } = tools[type];
  const state = await status(type);
  if (state === "missing") throw Error(tool + " isn’t installed. See Subscriptions in Settings.");
  if (state === "key")
    throw Error(`${tool} is signed in with an API key, not a plan. Run “${login}” in Terminal.`);
  if (state === "out") throw Error(`${tool} isn’t signed in. Run “${login}” in Terminal.`);
  const r = await run(find(type), args[type](options), { input: options.input, seconds: options.web ? 540 : 240 });
  if (r.stopped) throw Error(tool + " " + r.stopped);
  const answer = (type === "claude" ? parseClaude : parseCodex)(r.out);
  if (answer.error || r.code) {
    const why = answer.error + " " + (r.out.trim() ? "" : r.err);
    if (/limit|quota|credit/i.test(why))
      throw Error(`You’ve reached a limit on your ${plan}. Try again later, or choose another model in Settings.`);
    if (/log ?in|auth|401|sign/i.test(why))
      throw Error(`${tool} needs you to sign in again. Run “${login}” in Terminal.`);
    if (/model/i.test(why))
      throw Error(`Your ${plan} doesn’t offer this model in ${tool}. Choose another in Settings.`);
    if (/unexpected argument|unknown option|unrecognized/i.test(why))
      throw Error(`${tool} didn’t accept the app’s request. Update ${tool} and try again.`);
    throw Error(tool + " couldn’t finish. Try again.");
  }
  return answer;
}

module.exports = { tools, find, run, args, environment, readStatus, status, statuses, parseClaude, parseCodex, request };
