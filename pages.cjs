// Reads the user's own public pages. Everything returned is untrusted text.
const https = require("node:https"),
  dns = require("node:dns").promises,
  ip = require("ipaddr.js"),
  html = require("parse5"),
  robots = require("robots-parser");

const clean = (x) =>
  String(x ?? "")
    .replace(/\s+/g, " ")
    .trim();
function check(ok, message) {
  if (!ok) throw Error(message);
}

// Lowercase host and path, ignoring tracking parameters and platform aliases.
function address(raw) {
  try {
    const u = new URL(raw);
    if (!/^https?:$/.test(u.protocol)) return null;
    let host = u.hostname.toLowerCase().replace(/^(www|m|mobile)\./, "");
    if (host.endsWith(".linkedin.com")) host = "linkedin.com";
    if (host === "twitter.com") host = "x.com";
    let path = u.pathname;
    try {
      path = decodeURIComponent(path);
    } catch {}
    return { host, path: path.toLowerCase().replace(/\/+$/, "") };
  } catch {
    return null;
  }
}
// A saved link covers itself and the pages under it, never a sibling profile.
function owns(link, url) {
  const a = address(link),
    b = address(url);
  return (
    !!a &&
    !!b &&
    a.host === b.host &&
    (b.path === a.path || b.path.startsWith(a.path + "/"))
  );
}
const platforms = {
  "linkedin.com": "LinkedIn",
  "github.com": "GitHub",
  "x.com": "X",
};
const platform = (url) => platforms[address(url)?.host] || "Website";
const shared =
  /^(linkedin\.com|github\.com|x\.com|medium\.com|substack\.com|instagram\.com|facebook\.com|youtube\.com|notion\.so|behance\.net|dribbble\.com|threads\.net|sites\.google\.com)$/;

function normalizeLink(raw) {
  let text = clean(raw);
  if (!/^[a-z]+:\/\//i.test(text)) text = "https://" + text;
  text = text.replace(/^http:/i, "https:");
  let u;
  try {
    u = new URL(text);
  } catch {}
  check(
    u &&
      u.protocol === "https:" &&
      u.hostname.includes(".") &&
      !u.username &&
      !u.password,
    "“" + clean(raw) + "” isn’t a web address.",
  );
  const at = address(u.href);
  check(
    at.path || !shared.test(at.host),
    "Use the full address of your profile, not just " + at.host + ".",
  );
  u.hash = "";
  return u.href;
}

// Raise this when saved pages need reading again to gain new details.
const version = 3;
const reader = "Mozilla/5.0 (compatible; PageReader/1.0)";
async function fetchPage(link, depth = 0, agent = reader) {
  const u = new URL(link);
  check(
    depth < 5 &&
      u.protocol === "https:" &&
      !u.username &&
      !u.password &&
      !u.port,
    "Use a public HTTPS address.",
  );
  // Resolve once and pin the address so a page can't redirect to a local host.
  const a = await dns.lookup(u.hostname, { family: 4 });
  check(ip.parse(a.address).range() === "unicast", "Public pages only.");
  return new Promise((resolve, reject) => {
    const req = https.get(
      u,
      {
        agent: false,
        family: 4,
        lookup: (_, o, cb) =>
          o?.all
            ? cb(null, [{ address: a.address, family: 4 }])
            : cb(null, a.address, 4),
        headers: {
          "User-Agent": agent,
          "Accept-Encoding": "identity",
        },
        signal: AbortSignal.timeout(10000),
      },
      (res) => {
        res.on("error", reject);
        if (
          res.statusCode >= 300 &&
          res.statusCode < 400 &&
          res.headers.location
        ) {
          res.resume();
          return Promise.resolve()
            .then(() =>
              fetchPage(new URL(res.headers.location, u).href, depth + 1, agent),
            )
            .then(resolve, reject);
        }
        const buf = [];
        let size = 0;
        res.on("data", (b) => {
          size += b.length;
          if (size > 2500000) res.destroy(Error("Page too large."));
          else buf.push(b);
        });
        res.on("end", () =>
          resolve({
            status: res.statusCode,
            type: res.headers["content-type"] || "",
            robots: String(res.headers["x-robots-tag"] || ""),
            body: Buffer.concat(buf).toString(),
            url: u.href,
          }),
        );
      },
    );
    req.on("error", reject);
  });
}

const hidden = new Set(["style", "script", "svg", "noscript", "template"]);
const repeated = new Set(["nav", "footer"]);
const block =
  /^(p|div|li|h[1-6]|section|article|header|main|br|tr|td|th|dd|dt|blockquote|ul|ol)$/;
// Text that tells a reader the page isn't finished.
const unfinished = /\b(to be added|to be announced|coming soon|lorem ipsum|under construction|placeholder text)\b/i;
// Every item in the page's structured data, however it is nested.
function schemaItems(scripts) {
  const items = [];
  let broken = false;
  const walk = (x) => {
    if (!x || typeof x !== "object") return;
    if (!Array.isArray(x) && x["@type"]) items.push({ ...x, types: [x["@type"]].flat() });
    Object.values(x).forEach(walk);
  };
  for (const s of scripts)
    try {
      walk(JSON.parse(s));
    } catch {
      broken = true;
    }
  return { items, broken };
}
function parsePage(r) {
  const page = { url: r.url, title: "", description: "", links: [], h1: "" };
  const inner = (n) =>
    (n.value || "") + (n.childNodes || []).map(inner).join(" ");
  const schema = [];
  let text = "",
    noindex = /noindex/i.test(r.robots || "");
  page.nosnippet = /nosnippet/i.test(r.robots || "");
  page.noarchive = /noarchive/i.test(r.robots || "");
  (function walk(node, skip) {
    const tag = node.nodeName;
    const attr = (n) => node.attrs?.find((a) => a.name === n)?.value;
    if (tag === "title" && !page.title) {
      page.title = clean(node.childNodes[0]?.value);
      return;
    }
    if (tag === "script" && attr("type") === "application/ld+json")
      schema.push(inner(node));
    if (hidden.has(tag)) return;
    if (tag === "h1" && !page.h1) page.h1 = clean(inner(node));
    if (tag === "link" && /\bcanonical\b/i.test(attr("rel") || ""))
      try {
        page.canonical = new URL(attr("href"), r.url).href;
      } catch {}
    if (tag === "meta") {
      const name = (attr("name") || "").toLowerCase();
      if (name === "description") page.description = clean(attr("content"));
      if (name === "robots" && /noindex|none/i.test(attr("content") || ""))
        noindex = true;
      if (/^(robots|googlebot)$/.test(name) && /nosnippet/i.test(attr("content") || ""))
        page.nosnippet = true;
      if (/^(robots|bingbot)$/.test(name) && /noarchive/i.test(attr("content") || ""))
        page.noarchive = true;
    }
    if (tag === "a" && attr("href"))
      try {
        page.links.push(new URL(attr("href"), r.url).href);
      } catch {}
    skip ||= repeated.has(tag);
    if (tag === "#text" && !skip) text += node.value.replace(/\s+/g, " ");
    if (block.test(tag)) text += "\n";
    for (const child of node.childNodes || []) walk(child, skip);
    if (block.test(tag)) text += "\n";
  })(html.parse(r.body), false);
  page.text = redact(text).slice(0, 60000);
  page.noindex = noindex;
  page.unfinished = page.text.split("\n").filter((l) => unfinished.test(l)).map((l) => l.slice(0, 160)).slice(0, 5);
  const { items, broken } = schemaItems(schema);
  const person = items.find((x) => x.types.includes("Person") && x.name);
  page.schema = {
    broken,
    profilePage: items.some((x) => x.types.includes("ProfilePage")),
    person: person && {
      name: clean(person.name),
      title: clean([person.jobTitle].flat()[0]),
      sameAs: [person.sameAs].flat().filter((x) => typeof x === "string").slice(0, 20),
    },
  };
  return page;
}
// Contact details add nothing to the analysis, so they never leave this Mac.
function redact(text) {
  return String(text || "")
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[email]")
    .replace(/(?<![\w/])\+?\(?\d{2,3}\)?[ .-]\d{3,4}[ .-]\d{4}\b/g, "[phone]")
    .split("\n")
    .map(clean)
    .filter(Boolean)
    .join("\n");
}

async function read(url, get = fetchPage) {
  const r = await get(url);
  if (r.status !== 200)
    throw Object.assign(Error("HTTP " + r.status), { status: r.status });
  check(
    !r.type || /html|text\/plain/i.test(r.type),
    "This address isn’t a web page.",
  );
  return parsePage(r);
}

// A public LinkedIn page is mostly sign-in prompts, shared posts and other
// people. Keep only what the profile's owner wrote about themselves.
const prompts =
  /^(skip to main content|sign in\b.*|email or phone|password|show|forgot password.*|or|new to linkedin.*|by clicking continue.*|see your mutual.*|view mutual.*|join to view.*|message|report this profile|.*followers.*connections?)$/i;
const career =
  /^(experience|education|skills|projects|publications|patents|courses|languages|organizations|volunteer experience|licenses & certifications|honors & awards)$/i;
function tidyLinkedIn(text) {
  const kept = [];
  let skip = false;
  for (const line of text.split("\n")) {
    if (
      !skip &&
      /^(view .+ full profile|more activity by|other similar profiles|others named|explore )/i.test(
        line,
      )
    )
      break;
    if (/^(articles by .+|activity)$/i.test(line)) skip = true;
    if (career.test(line)) skip = false;
    if (!skip && !prompts.test(line)) kept.push(line);
  }
  return kept.join("\n");
}

// The parts of a LinkedIn profile, from Exa's copy or from pasted text.
const heading = /^#*\s*(about|experience|education|skills|projects|publications|languages|certifications|licenses & certifications|volunteer experience|honors & awards|courses|activity|recommendations|organizations|patents|interests|featured)\s*$/i;
function linkedInSections(text) {
  const parts = { headline: [], about: [], experience: [], education: [], skills: [] };
  let at = "headline";
  for (const raw of String(text || "").split("\n")) {
    // Copying from LinkedIn repeats each heading, as in "AboutAbout".
    const line = raw.trim().replace(/^(\p{Lu}[\p{L} &]+)\1$/u, "$1");
    const found = line.match(heading);
    if (found) at = found[1].toLowerCase();
    else if (line && !/^# /.test(line)) parts[at]?.push(line);
  }
  return Object.fromEntries(
    ["headline", "about", "experience", "education", "skills"].map((k) => [k, parts[k].join("\n")]),
  );
}

// Exa adds company descriptions and labels to a profile. They aren't the
// person's own words, so they can't be used as evidence.
function tidyExaProfile(text) {
  let company = "";
  return redact(text)
    .split("\n")
    .filter((line) => {
      const heading = line.match(/^#{2,4} .*\[([^\]]+)\]/);
      if (heading) company = heading[1].toLowerCase();
      if (/^(department:|total experience:|\d+ connections)/i.test(line))
        return false;
      const about =
        /\bis an? .{0,80}\b(company|organi[sz]ation|institution|firm|school|university)\b|\b\d[\d,+-]* employees\b|\bheadquartered in\b/i;
      return !(
        !/^[-*#•]/.test(line) &&
        about.test(line) &&
        (!company || line.toLowerCase().includes(company.split(" ")[0]))
      );
    })
    .map((line) => line.replace(/\[([^\]]+)\]\(https?:[^)]*\)/g, "$1"))
    .join("\n");
}

const useful =
  /about|work|project|experience|case|portfolio|resume|cv\b|career|writing|bio/i;
const asset =
  /\.(pdf|png|jpe?g|gif|svg|webp|zip|mp4|css|js|xml|json|ico|docx?)$/i;
const bots = [
  "OAI-SearchBot",
  "ChatGPT-User",
  "Claude-SearchBot",
  "Claude-User",
  "Googlebot",
  "Bingbot",
];
async function readSite(link, get) {
  const home = await read(link, get);
  if (platform(link) !== "Website")
    return [
      platform(link) === "LinkedIn"
        ? { ...home, text: tidyLinkedIn(home.text) }
        : home,
    ];
  const seen = new Set([address(home.url).path, address(link).path]);
  const found = [];
  for (const url of home.links) {
    const at = address(url);
    if (!at || !owns(link, url) || seen.has(at.path) || asset.test(at.path))
      continue;
    seen.add(at.path);
    found.push(url.split("#")[0]);
  }
  found.sort((a, b) => useful.test(b) - useful.test(a));
  const broken = [];
  const more = await Promise.all(
    found.slice(0, 7).map((u) =>
      read(u, get).catch((e) => {
        if (e.status >= 400) broken.push(u);
        return null;
      }),
    ),
  );
  const pages = [home, ...more.filter((p) => p?.text)];
  // A firewall can turn a crawler away even when robots.txt allows it.
  const refused = (
    await Promise.all(
      bots.map((bot) =>
        (get || fetchPage)(home.url, 0, `Mozilla/5.0 (compatible; ${bot}/1.0)`).then(
          (r) => ([401, 403, 406, 429, 451, 503].includes(r.status) ? bot : ""),
          () => "",
        ),
      ),
    )
  ).filter(Boolean);
  try {
    const r = await (get || fetchPage)(new URL("/robots.txt", home.url).href);
    if (r.status === 200 && !/<html/i.test(r.body)) {
      const rules = robots(r.url, r.body);
      for (const p of pages)
        p.blocked = bots.filter((bot) => rules.isAllowed(p.url, bot) === false);
    }
  } catch {}
  let sitemap = false;
  try {
    const r = await (get || fetchPage)(new URL("/sitemap.xml", home.url).href);
    sitemap = r.status === 200 && /<(urlset|sitemapindex)/i.test(r.body);
  } catch {}
  return pages.map((p, i) => ({
    ...p,
    blocked: p.blocked || [],
    ...(i ? {} : { home: true, refused, broken, sitemap }),
  }));
}
// The profile, its README, and the README of each recent original repository.
async function readGitHub(link, user, get = fetchPage) {
  const json = async (path) => {
    const r = await get("https://api.github.com/" + path);
    if (r.status !== 200)
      throw Object.assign(Error("HTTP " + r.status), { status: r.status });
    return JSON.parse(r.body);
  };
  // null means there is no README, undefined that it couldn't be checked.
  const readme = (repo) =>
    json("repos/" + user + "/" + repo + "/readme").then(
      (r) => redact(Buffer.from(r.content || "", "base64").toString()),
      (e) => (e.status === 404 ? null : undefined),
    );
  const [bio, all, intro] = await Promise.all([
    json("users/" + user),
    json("users/" + user + "/repos?sort=updated&per_page=30").catch(() => null),
    readme(user),
  ]);
  const repos = (all || [])
    .filter((r) => !r.fork && r.name.toLowerCase() !== user.toLowerCase())
    .slice(0, 5);
  const texts = await Promise.all(repos.map((r) => readme(r.name)));
  return [
    {
      url: link,
      title: user + " on GitHub",
      text: redact(
        [
          bio.name && "Name: " + bio.name,
          bio.bio && "Bio: " + bio.bio,
          intro,
          ...repos.map(
            (r) => r.name + (r.description ? ": " + r.description : ""),
          ),
        ]
          .filter(Boolean)
          .join("\n"),
      ),
      github: {
        name: bio.name || "",
        bio: bio.bio || "",
        site: bio.blog || "",
        intro: intro === undefined ? undefined : !!intro,
        checked: !!all,
        repos: repos.map((r, i) => ({
          name: r.name,
          url: r.html_url,
          description: r.description || "",
          topics: r.topics || [],
          readme: texts[i] === undefined ? undefined : (texts[i] || "").length,
        })),
      },
    },
    ...repos
      .map((r, i) => ({ url: r.html_url, title: r.name + " README", text: texts[i] }))
      .filter((p) => p.text),
  ];
}
// The one GitHub profile a website points to, if it's clear which it is.
function linkedGitHub(pages) {
  const users = pages
    .filter((p) => p.home)
    .flatMap((p) => p.outbound || [])
    .map(address)
    .filter((a) => a?.host === "github.com" && /^\/[\w-]+$/.test(a.path))
    .map((a) => a.path);
  const found = [...new Set(users)];
  return found.length === 1 ? "https://github.com" + found[0] : "";
}
function reason(link, e) {
  const site = platform(link) === "Website" ? "This page" : platform(link);
  if ([401, 403, 429, 999].includes(e.status))
    return site + " blocks automatic reading.";
  if (e.status === 404) return "Page not found. Check the address.";
  if (e.status) return site + " returned an error (HTTP " + e.status + ").";
  return e.code || e.name === "TimeoutError"
    ? site + " could not be reached."
    : e.message;
}
// One record per page read. Pasted text wins, since it's what the user sees.
async function readLink(link, pasted, get, viaExa) {
  const base = { link, platform: platform(link) };
  const exaCopy = async () => {
    if (!viaExa || base.platform !== "LinkedIn") return null;
    const copy = await viaExa(link).catch(() => null);
    const text = copy && tidyExaProfile(copy.text).slice(0, 12000);
    return text?.length >= 120 ? { text, date: copy.date } : null;
  };
  const copy = await exaCopy();
  if (pasted)
    return [
      {
        ...base,
        url: link,
        title: base.platform + " (pasted)",
        text: redact(pasted).slice(0, 20000),
        pasted: true,
        ...(copy ? { copy } : {}),
      },
    ];
  if (copy)
    return [
      { ...base, url: link, title: "LinkedIn profile", ...copy, via: "Exa" },
    ];
  try {
    const user = link.match(/^https:\/\/(?:www\.)?github\.com\/([\w-]+)\/?$/i);
    const pages = user
      ? await readGitHub(link, user[1], get)
      : await readSite(link, get);
    const wall =
      base.platform === "LinkedIn" &&
      /authwall|\/login|\/signup/.test(pages[0].url);
    if (wall) throw Object.assign(Error(), { status: 401 });
    if (pages.every((p) => p.text.length < 120) && !user)
      return [
        {
          ...base,
          url: link,
          text: "",
          empty: true,
          error:
            "The page loaded with almost no text. It probably needs JavaScript, which many search crawlers don’t run.",
        },
      ];
    return pages.map(({ links, ...p }) => ({
      ...base,
      ...p,
      outbound: [
        ...new Set((links || []).filter((l) => platforms[address(l)?.host])),
      ].slice(0, 30),
      text: p.text.slice(0, 9000),
    }));
  } catch (e) {
    return [{ ...base, url: link, text: "", error: reason(link, e) }];
  }
}
const readAll = async (links, pasted = {}, get, viaExa) =>
  (
    await Promise.all(links.map((l) => readLink(l, pasted[l], get, viaExa)))
  ).flat();

module.exports = {
  check,
  clean,
  address,
  owns,
  platform,
  normalizeLink,
  parsePage,
  redact,
  tidyExaProfile,
  read,
  readLink,
  linkedGitHub,
  linkedInSections,
  version,
  readAll,
};
