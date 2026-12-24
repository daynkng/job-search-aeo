const fs = require("node:fs"),
  path = require("node:path"),
  { execFileSync } = require("node:child_process");
const labels = {
  headline: "Headline",
  about: "About",
  experience: "Experience",
  projects: "Projects",
  education: "Education",
  skills: "Skills",
};
const one = (s) => (typeof s === "string" ? s.replace(/\s+/g, " ").trim() : "");
const contact =
  /(?<!\s)@|@(?!\s)|@\s+\S+\.\w+|\b(?:phone|e-?mail|cell|mobile|whatsapp|residential|mailing address|address|postcode|zip code|birth date|dob|passport|references|SSN)\b|(?:\d[\s.()+–-]*){7,}|\b\d{1,6}\s+[\p{L}.' -]{1,60}\s+(?:st|rd|ave|blvd|ln|way|pl|ct|dr|drive|street|road|avenue|lane|terrace|boulevard|court|circle|parkway|place|square)\b|\b(?:apt|suite|unit|p\.?\s*o\.? box)\b\s*#?\s*\d+|\b[A-Z]{2}\s+\d{5}\b|\bsk-[a-z0-9_-]{15,}|\d+\s*번지|(?:로|길)\s*\d+/iu;
function redact(raw) {
  return String(raw || "")
    .normalize("NFKC")
    .replace(/[\u200b-\u200f\ufeff]/g, "")
    .split(/[\r\n]+/)
    .map(one)
    .filter(
      (l) =>
        l &&
        !contact.test(l) &&
        !/^\d+\s+\p{L}/u.test(l) &&
        !/^page \d+|^https?:|^www\./i.test(l),
    )
    .join("\n");
}
function normalizeFields(obj = {}) {
  const out = {};
  for (const k of Object.keys(labels)) {
    const text = redact(obj?.[k]).slice(0, 10000);
    if (text) out[k] = text;
  }
  return out;
}
function split(text, kind, name = "") {
  const result = {},
    lines = text
      .split(/[\r\n]+/)
      .map(one)
      .filter(Boolean);
  let key = "",
    maybeTitle = false;
  for (const line of lines) {
    if (one(name) && line.toLowerCase() === one(name).toLowerCase()) {
      maybeTitle = kind === "linkedin";
      key = "";
      continue;
    }
    const match = line.match(
      /^(headline|summary|about(?: me)?|profile|objective|professional summary|(?:professional |relevant |work |leadership |professional work |industry )?experience|work history|employment(?: history)?|(?:technical |selected |personal )?projects|education|(?:top |technical |core )?skills|publications|certifications|languages|honors|awards|interests|references|contact|volunteering)\s*:?(?:\s*[:|]\s*(.*))?$/i,
    );
    if (match) {
      let v = match[1].toLowerCase();
      key = /headline/.test(v)
        ? "headline"
        : /summary|profile|about|objective/.test(v)
          ? "about"
          : /employment|experience|history/.test(v)
            ? "experience"
            : /projects|publications/.test(v)
              ? "projects"
              : /education/.test(v)
                ? "education"
                : /skills|certifications|languages/.test(v)
                  ? "skills"
                  : "";
      maybeTitle = false;
      if (key && match[2]) result[key] = (result[key] || "") + match[2] + "\n";
      continue;
    }
    if (maybeTitle) {
      maybeTitle = false;
      if (
        line.length <= 220 &&
        /engineer|manager|scientist|founder|candidate|designer|developer|research|product|mba|specialist|analyst|student/i.test(
          line,
        )
      )
        result.headline = line;
    }
    if (key) result[key] = (result[key] || "") + line + "\n";
  }
  return normalizeFields(result);
}
function extract(data, kind, name, dir) {
  if (!["linkedin", "resume"].includes(kind))
    throw Error("Choose LinkedIn or résumé.");
  const file = Buffer.from(data, "base64"),
    type =
      file.subarray(0, 5).toString() === "%PDF-"
        ? "pdf"
        : file.subarray(0, 2).toString() === "PK"
          ? "docx"
          : "";
  if (!type || file.length > 10485760)
    throw Error("Use a PDF or DOCX up to 10 MB.");
  const bin = path.join(dir, "extract-local"),
    source = path.join(__dirname, "extract.m");
  let text;
  try {
    if (
      !fs.existsSync(bin) ||
      fs.statSync(bin).mtimeMs < fs.statSync(source).mtimeMs
    )
      execFileSync(
        "/usr/bin/clang",
        [
          "-fobjc-arc",
          "-framework",
          "PDFKit",
          "-framework",
          "AppKit",
          "-framework",
          "Foundation",
          source,
          "-o",
          bin,
        ],
        { stdio: "pipe", timeout: 30000 },
      );
    text = execFileSync(bin, [type], {
      input: file,
      timeout: 15000,
      maxBuffer: 2000000,
      encoding: "utf8",
      stdio: "pipe",
    });
  } catch {
    throw Error(
      "Could not read the file locally. Try a text PDF, a DOCX or paste the sections manually.",
    );
  }
  const fields = split(text, kind, name);
  if (!Object.keys(fields).length)
    throw Error(
      "No professional sections detected. Use a selectable-text document with headings or paste the sections manually.",
    );
  return fields;
}
function sources(profile = {}, pages = []) {
  const results = [];
  for (const [field, label] of Object.entries(labels)) {
    const entry = ["manual", "linkedin", "resume"].find(
      (key) => profile[key]?.[field],
    );
    if (!entry) continue;
    const text = redact(profile[entry][field]);
    if (text)
      results.push({
        id: field,
        source:
          {
            manual: "Manual correction",
            linkedin: "LinkedIn export",
            resume: "Résumé",
          }[entry] +
          " · " +
          label,
        text,
      });
  }
  pages.forEach((a, i) => {
    if (
      a.unknown ||
      (a.github && !a.text) ||
      /doesn.t have any public repositories yet/i.test(a.text || "")
    )
      return;
    const text = [
      a.github ? "" : a.title,
      a.description,
      a.text?.slice(0, 7000),
      a.schema,
      a.rules,
    ]
      .map(redact)
      .filter(Boolean)
      .join("\n");
    if (text) results.push({ id: "page" + i, source: a.url, text });
  });
  return results;
}
const wrong =
  /\b(?:our|your) (?:applicants?|hiring|recruitment|candidate pool|job ad)|\b(?:expand|increase|diversify|improve|revise|update|adjust|modify|relax|lower|rethink|rewrite) (?:your |the )?(?:pool|hiring|criteria|qualifications|posting|requirements|eligibility)|\b(?:we seek|seeking candidates|this role requires applicants|applicants are|successful candidate|candidates should|our team is hiring)\b|candidate pool|qualified applicants|job (?:posting|listing|ad\b)|(?:revise|rewrite|change|adjust|edit|update) (?:the |your )?job description|hiring (?:team|manager|process|criteria)|ideal candidate|applicants? (?:must|should|will)|(?:we(?:'re| are) (?:looking|hiring|seeking))|you(?:'ll| will) (?:own|lead|work|be)|(?:are|is) (?:preferred|required)\b|equal opportunity|(?:widen|broaden|attract|recruit|hire) (?:the |more |qualified )?(?:talent|pool|candidates|applicants)|define equivalent|change the requirements|sub-bullet|apply now/i;
const destinations = {
  headline: "LinkedIn · Headline",
  about: "LinkedIn · About (Summary)",
  skills: "LinkedIn · Profile skills",
  experience: "LinkedIn · Experience",
  project: "LinkedIn · Projects",
  homepage: "Portfolio · Home",
  bio: "Portfolio · About",
  caseStudy: "Portfolio · Project",
  github: "GitHub · README",
  githubBio: "GitHub · Bio",
  metadata: "Website · Metadata",
  robots: "Website · robots.txt",
  schema: "Website · Structured data",
};
function proposals(out, ctx, docs, citedFacts = []) {
  const { evidence, targets, jobs } = ctx;
  const edits = [],
    gaps = {},
    seen = new Set();
  for (const j of jobs) {
    const gap = one(out.gaps?.[j.id]);
    if (
      gap &&
      !wrong.test(gap) &&
      !contact.test(gap) &&
      !/candidate should|candidate (?:lacks|needs)|add (?:projects|outcomes|achievements)|experience is missing/i.test(
        gap,
      )
    )
      gaps[j.id] = gap;
  }
  for (const x of Array.isArray(out.edits) ? out.edits : []) {
    if (
      !x ||
      !Object.hasOwn(destinations, x.target) ||
      !["overall", ...jobs.map((j) => j.id)].includes(x.job)
    )
      continue;
    const proof = evidence.find((e) => e.id === x.evidenceId),
      quote = one(x.quote),
      after = typeof x.after === "string" ? x.after.trim() : "";
    const loc = one(x.position),
      why = one(x.why),
      terms = one(x.terms),
      verify = one(x.verify);
    const dest = targets.find((t) => t.id === x.target);
    const supported = [
      quote,
      ...citedFacts
        .filter((f) =>
          evidence.some(
            (e) => e.id === f.field && one(e.text).includes(one(f.text)),
          ),
        )
        .map((f) => f.text),
    ].join(" ");
    if (
      !dest ||
      !proof ||
      quote.length < 5 ||
      !one(proof.text).includes(quote) ||
      !why ||
      !loc ||
      !terms ||
      !verify ||
      /^(?:i(?:’m|'m| am) (?:interested in|seeking|looking for|passionate about)|seeking |interested in |looking for |open to )/i.test(
        after,
      ) ||
      after.length < 3 ||
      seen.has(after)
    )
      continue;
    if (
      wrong.test([loc, after].join(" ")) ||
      /candidate pool|candidate should|employer should/i.test(why + verify) ||
      contact.test(after) ||
      /^(add|insert|rewrite|include|mention|highlight|emphasize|consider|update|change|replace|create|suggest|clarify)\b/i.test(
        after,
      ) ||
      /\[(?:insert|your|name|company|metric)/i.test(after)
    )
      continue;
    if (
      /\b(?:co-?founder|founder|founding member|founded)\b/i.test(after) &&
      !/\b(?:co-?founder|founder|founding member|founded)\b/i.test(quote)
    )
      continue;
    if (
      /\b(?:as (?:a |an )?|former |was (?:a |an )?)(?:technical )?(?:pm|product manager)\b/i.test(
        after,
      ) &&
      !/\b(?:pm|product manager)\b/i.test(quote)
    )
      continue;
    if (
      (after.match(/\b\d+(?:\.\d+)?%/g) || []).some(
        (n) => !supported.includes(n),
      )
    )
      continue;
    let page =
      ctx.pages.find((a) => a.url === x.url && dest.urls.includes(a.url)) ||
      ctx.pages.find((a) => dest.urls.includes(a.url));
    const exact = dest.original
      ? evidence.find((e) => e.id === dest.original)
      : page && evidence.find((e) => e.source === page.url);
    const before =
      one(x.before) && one(exact?.text).includes(one(x.before))
        ? one(x.before)
        : "";
    if (wrong.test(before)) continue;
    if (before === one(after)) continue;
    if (x.target === "experience" && proof.id === "projects" && !dest.original)
      continue;
    if (
      /\b(?:ranking accuracy|precision|recall|conversion rate|revenue growth|user growth)\b/i.test(
        after,
      ) &&
      after
        .match(
          /\b(?:ranking accuracy|precision|recall|conversion rate|revenue growth|user growth)\b/gi,
        )
        .some((m) => !supported.toLowerCase().includes(m.toLowerCase()))
    )
      continue;
    if (
      /data-driven strategies|enhance product visibility|drive meaningful impact|proven track record/i.test(
        after,
      )
    )
      continue;
    if (
      x.target === "about" &&
      proof.id === "projects" &&
      /\bI (?:specialize|am an expert|have extensive experience)\b/i.test(after)
    )
      continue;
    const tech = ["robots", "schema", "metadata"].includes(x.target);
    if (
      tech &&
      (!page ||
        page.unknown ||
        (x.target === "robots" && page.searchAllowed !== false))
    )
      continue;
    const existing = !!before;
    seen.add(after);
    edits.push({
      id: crypto.randomUUID(),
      job: x.job,
      title: destinations[x.target],
      location: loc,
      kind: tech ? "Technical" : "Content",
      guide: Number.isInteger(x.guide) ? docs[x.guide] : null,
      basis:
        x.target === "robots"
          ? "Documented"
          : x.target === "schema"
            ? "Optional"
            : "Experiment",
      url:
        x.target === "robots"
          ? new URL("/robots.txt", page.url).href
          : page?.url || "",
      source: proof.source,
      quote,
      terms,
      before,
      original: existing ? exact.source : "",
      after,
      why,
      verify,
      effort: one(x.effort) || "Review",
      draft: !existing,
      state: "Open",
    });
  }
  return { edits, gaps };
}
function targets(links, evidence) {
  const list = [];
  for (const [id, label] of Object.entries(destinations)) {
    const urls = links.filter((u) => {
      const h = new URL(u).hostname.replace(/^www\./, "");
      const platform = /(^|\.)linkedin\.com$/.test(h)
        ? "LinkedIn"
        : /(^|\.)github(?:usercontent)?\.com$/.test(h)
          ? "GitHub"
          : "Website";
      return (
        label.startsWith(platform) ||
        (platform === "Website" && label.startsWith("Portfolio"))
      );
    });
    if (!urls.length && !label.startsWith("LinkedIn")) continue;
    const field = id === "project" ? "projects" : id;
    const original = label.startsWith("LinkedIn")
      ? evidence.find((e) => e.id === field && !e.source.startsWith("Résumé"))
          ?.id
      : null;
    list.push({ id, label, urls, original });
  }
  return list;
}
function complete(output, jobs, links) {
  const hasEdits = output.edits.length > 0;
  const edits = [],
    gaps = {};
  for (const j of jobs) {
    const role = one(j.role);
    if (!role) continue;
    const criteria = String(j.jd || "")
      .split(/\n/)
      .map((l) =>
        l
          .replace(/^[*•\s-]+/, "")
          .replaceAll("**", "")
          .trim(),
      )
      .filter(
        (l) =>
          l.length > 15 &&
          l.length <= 220 &&
          !contact.test(l) &&
          !wrong.test(l),
      );
    const tasks = criteria.filter((l) =>
      /^(define|build|design|develop|lead|launch|own|manage|evaluate|measure|deliver|create|improve|partner|implement|drive|ship)\b/i.test(
        l,
      ),
    );
    const focus =
      tasks.find((l) => /evaluation/i.test(l)) ||
      tasks.find((l) => /evalua|metrics|benchmark|relevance/i.test(l)) ||
      tasks[0];
    gaps[j.id] = focus
      ? "The posting asks for “" +
        focus +
        "” In Profile → Projects, describe one project, the decision you made and how you measured it."
      : "In Profile → Projects, enter one project name, your contribution and one result you can substantiate.";
    if (hasEdits) {
      const card =
        output.edits.find((x) => x.job === j.id) ||
        output.edits.find((x) => x.job === "overall");
      if (card && focus)
        gaps[j.id] =
          "Role requirement — “" +
          focus +
          "”. " +
          card.title +
          " → " +
          card.location +
          ". " +
          card.why;
      else if (card) gaps[j.id] = card.why;
      continue;
    }
  }
  if (hasEdits) return { ...output, gaps };
  return { edits, gaps, limited: true };
}
module.exports = {
  complete,
  redact,
  normalizeFields,
  split,
  extract,
  sources,
  targets,
  proposals,
};
