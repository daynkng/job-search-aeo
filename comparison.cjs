// Compare one professional example with one piece of the user's evidence.
// A match is a writing example, never evidence of a qualification.
const { clean } = require("./engine.cjs");
const { facts } = require("./candidates.cjs");
const intersect = (a, b) => a.filter((x) => b.includes(x));
const key = (text) =>
  clean(text)
    .replace(/^[•*-]\s*/, "")
    .replace(/[.]$/, "")
    .toLowerCase();
const concrete =
  /^(?:unsuccessful searches|search quality|search performance|click-through rate|latency|recall)$/;
function rank(job, insights, evidence) {
  const target = facts(job?.role || "").role;
  const matches = [];
  for (const a of insights) {
    if (!a.usable) continue;
    const roleTopics = facts([job?.role, job?.jd, a.query].join(" ")).work;
    for (const { id, text } of evidence) {
      if (["headline", "education", "skills"].includes(id)) continue;
      for (const line of text.split("\n")) {
        const quote = clean(line);
        if (quote.length < 25 || quote.length > 750) continue;
        const own = facts(quote, a.terms);
        for (const peer of a.candidates.recommended) {
          const work = intersect(peer.work, own.work);
          const measures = intersect(peer.measures, own.measures);
          const methods = intersect(peer.actions, own.actions);
          const topics = intersect(peer.topics, own.topics);
          const sameRole = !!target && target === peer.role;
          // Never rely just on a title, a broad keyword or a generic KPI.
          if (
            !topics.length &&
            !intersect(work, roleTopics).length &&
            !measures.some((m) => a.query.toLowerCase().includes(m))
          )
            continue;
          const specific = measures.some((m) => concrete.test(m));
          const experiment =
            methods.includes("experimentation") &&
            topics.some(
              (t) => !["ai", "product", "testing", "metrics"].includes(t),
            );
          if (
            !specific &&
            !experiment &&
            !(work.length && (sameRole || measures.length || methods.length))
          )
            continue;
          const score =
            +sameRole * 5 +
            (specific ? 5 : 0) +
            work.length * 3 +
            measures.length * 2 +
            methods.length +
            Number(own.quantified);
          matches.push({
            score,
            queryIndex: a.queryIndex,
            field: id,
            quote,
            peer,
            shared: { work, measures, methods, topics },
            peerOnly: [...peer.work, ...peer.measures, ...peer.actions].filter(
              (t) => ![...work, ...measures, ...methods].includes(t),
            ),
          });
        }
      }
    }
  }
  const selected = [];
  for (const { score, ...item } of matches.sort((a, b) => b.score - a.score)) {
    if (selected.some((x) => key(x.quote) === key(item.quote))) continue;
    selected.push({ ...item, id: "match-" + (selected.length + 1) });
    if (selected.length === 6) break;
  }
  return selected;
}
function find(matches, edit) {
  const quote = key(edit.quote || edit.proof || edit.before || "");
  return matches.find((m) => key(m.quote) === quote);
}
function supported(edit, pair) {
  const own = facts(edit.quote),
    proposed = facts(edit.after);
  if (proposed.techniques.some((t) => !own.techniques.includes(t)))
    return false;
  if (proposed.measures.some((m) => !own.measures.includes(m))) return false;
  if (proposed.role && !key(edit.quote).includes(proposed.role)) return false;
  if (
    /\bprioriti[sz]\w*\b/i.test(edit.after) &&
    !/\bprioriti[sz]\w*\b/i.test(edit.quote)
  )
    return false;
  if (
    /\b(?:zero[- ](?:search )?results?|no results)\b/i.test(edit.after) &&
    !/\b(?:zero[- ](?:search )?results?|no results)\b/i.test(edit.quote)
  )
    return false;
  if (!pair) return !edit.comparisonId;
  if (
    edit.queryIndex !== pair.queryIndex ||
    (edit.comparisonId && edit.comparisonId !== pair.id)
  )
    return false;
  if (
    [...proposed.work, ...proposed.actions].some((t) =>
      pair.peerOnly.includes(t),
    )
  )
    return false;
  if (["experience", "project"].includes(edit.section)) {
    if (pair.shared.measures.some((m) => !proposed.measures.includes(m)))
      return false;
    // A recovery rate and a reduction in failures have different denominators.
    for (const [, n, what] of edit.quote.matchAll(
      /(\d+(?:\.\d+)?%) of ([\w-]+ [\w-]+)/gi,
    )) {
      if (!key(edit.after).includes(key(n + " of " + what))) return false;
    }
    if (
      pair.shared.methods.includes("experimentation") &&
      !proposed.actions.includes("experimentation")
    )
      return false;
    const figures = (str) =>
      str.match(/[$€£]\d[\d,.]*[KMB]?|\d+(?:\.\d+)?%/gi) || [];
    if (figures(edit.quote).some((n) => !figures(edit.after).includes(n)))
      return false;
  }
  return true;
}
// Show what actually overlapped, even if a provider gives a vague rationale.
// A saved edit can lose useful context when condensed. Restore only literal
// phrases from its supporting quote, never the other person's wording.
function explain(f, pair) {
  const { peer, shared, quote } = pair;
  const actor = peer.role
    ? "A shortlisted " + peer.role
    : "One shortlisted profile";
  const metric = shared.measures[0];
  const own = facts(quote);
  const contains = (term) => key(f.after).includes(key(term));
  const phrase = (re) => quote.match(re)?.[0];
  const scope = own.work.find((w) => key(quote).includes(w.toLowerCase()));
  const test = phrase(
    /\b(?:weekly |monthly |daily )?(?:A\/B (?:testing|tests?)|controlled trials?|experimentation)\b/i,
  );
  const instruments = phrase(
    /\b(?:dashboards?|benchmarks?|surveys?|interviews?|experiments?|tests?)\b/i,
  );
  if (metric) {
    const theirTerm = peer.wording[metric],
      term = own.wording[metric];
    const portion = phrase(/\b\d+(?:\.\d+)?% of [\w-]+ [\w-]+/i);
    f.why =
      actor +
      " described " +
      (peer.work[0] ? peer.work[0] + " using " : "") +
      "“" +
      theirTerm +
      "”. ";
    if (!f.fromOptimizer) {
      // Reuse the more specific noun in the original when a condensed draft
      // only names its broad category (e.g. a generic "search" or "tools").
      if (scope && !contains(scope) && scope.includes(" ")) {
        const noun = scope.split(" ").at(-1);
        const generic = new RegExp("\\b" + noun + "\\b");
        if (generic.test(f.after)) f.after = f.after.replace(generic, scope);
      }
      if (portion && key(portion).includes("failed ") && contains(portion)) {
        const filler = "Converted " + portion + " into successes";
        if (f.after.startsWith(filler))
          f.after = "Recovered " + portion + f.after.slice(filler.length);
      }
    }
    if (portion && contains(portion) && key(portion).includes(key(term))) {
      f.why +=
        "Keep “" +
        portion +
        "”" +
        (scope && contains(scope) ? " beside “" + scope + "”" : "") +
        ". That tells a recruiter exactly what the percentage covers.";
    } else if (instruments && contains(instruments)) {
      f.why +=
        "Pair “" +
        term +
        "” with “" +
        instruments +
        "” to show how you measured it.";
    } else {
      f.why +=
        "Use your own wording, “" + term + "”, alongside the change you made.";
    }
  } else if (shared.methods.includes("experimentation")) {
    const result = phrase(
      /\b[\w-]+ (?:accuracy|relevance|retention|latency|conversion|engagement|revenue) by \d+(?:\.\d+)?%/i,
    );
    f.why =
      actor +
      " described experimentation" +
      (peer.measures[0] ? " to evaluate " + peer.measures[0] : "") +
      ". ";
    f.why +=
      test && contains(test) && result && contains(result)
        ? "Keep “" +
          test +
          "” next to “" +
          result +
          "” so a recruiter can see what the test measured."
        : "Keep " +
          (test && contains(test) ? "“" + test + "”" : "the test method") +
          " next to the outcome it measured.";
  } else if (shared.work.length) {
    f.why =
      actor +
      " described " +
      shared.work[0] +
      ". Name the specific change you made in that area and what happened as a result.";
  }
  return f.why;
}
// Compare against all saved professional text, not just the single line
// used to write an edit. An absent phrase is only a gap in this snapshot.
function guidance(job, run, insights, pairs, suggestions) {
  const { experienceLocation } = require("./recruiting.cjs");
  const inputs = run.inputs || [];
  const experience = inputs.find((i) => i.id === "experience");
  const all = inputs.map((i) => i.text).join("\n");
  const own = facts(all);
  // A profile can name individual retrieval metrics without using the umbrella term.
  const retrievalMeasure = all
    .split("\n")
    .filter((line) => /\b(?:search|retrieval|ranking)\b/i.test(line))
    .map((line) => line.match(/\b(?:recall|precision|nDCG|MRR)\b/i)?.[0])
    .find(Boolean);
  if (retrievalMeasure) {
    own.techniques.push("information retrieval metrics");
    own.measures.push("search quality");
  }
  const target = facts([job?.role, job?.jd].join(" "));
  const samples = insights.filter((a) => a.candidates.recommended.length);
  const paired = pairs[0];
  const strongest =
    samples.find((a) => a.queryIndex === paired?.queryIndex) || samples[0];
  const peer =
    paired?.peer ||
    strongest?.candidates.recommended.find(
      (x) => x.work.length || x.measures.length || x.topics.length,
    );
  const rows = [];
  const add = (label, text, url) => {
    if (text) rows.push({ label, text, url });
  };
  if (peer) {
    for (const a of samples) {
      if (rows.some((row) => row.text === a.takeaway)) continue;
      const example =
        pairs.find((m) => m.queryIndex === a.queryIndex)?.peer ||
        a.candidates.recommended.find(
          (x) => x.work.length || x.measures.length || x.topics.length,
        );
      add("Search " + a.queryIndex, a.takeaway, example?.source);
    }
  } else if (insights.some((a) => a.candidates.unsupported)) {
    const complete = insights.filter((a) => a.usable);
    add(
      "Shortlist",
      complete.every((a) => a.candidates.jobListings)
        ? "The search returned job ads. None of the people named in the answers had a supporting profile source."
        : "No cited profile or returned excerpt backed the listed people. A candidate comparison isn’t possible.",
    );
  } else {
    add(
      "Shortlist",
      insights.find((a) => a.usable)?.takeaway || insights[0]?.takeaway,
    );
  }
  if (!insights.some((a) => a.usable)) return rows;
  const common = peer
    ? intersect(peer.techniques, own.techniques).map((t) =>
        t === "information retrieval metrics" && retrievalMeasure
          ? retrievalMeasure
          : t,
      )
    : [];
  const missing = (
    peer ? [...peer.techniques, ...peer.work, ...peer.measures] : target.work
  )
    .filter(
      (t) => ![...own.techniques, ...own.work, ...own.measures].includes(t),
    )
    .filter((t) => !(t === "LLMs" && peer?.techniques.includes("LLM judging")))
    .slice(0, 2);
  const joined = missing.join(" and ");
  if (!all.trim()) {
    add(
      "Your profile",
      "No profile text was saved for this search. Add your experience in Settings before the next search.",
    );
    return rows;
  }
  if (missing.length) {
    add(
      peer ? "Difference" : "Job requirement",
      peer
        ? (common.length
            ? "Your profile also shows " +
              common.slice(0, 2).join(" and ") +
              ". "
            : "") +
            "I couldn’t find " +
            joined +
            " in your saved material."
        : "The role asks for " +
            joined +
            ". Your saved material doesn’t show that work. Only add it if you can name a project and your contribution.",
    );
  }
  if (!missing.length && peer && common.length)
    add(
      "Overlap",
      "You already show " +
        common.join(" and ") +
        ". The saved results don’t establish a gap here.",
    );
  const edits = suggestions.filter(
    (e) => e.platform === "LinkedIn" && e.section === "experience",
  );
  const location = (quote) => experienceLocation(experience?.text, quote);
  const direction = paired && edits.find((e) => find([paired], e));
  const evaluation =
    /\b(?:evaluat\w*|quality|testing|experiments?|metrics|accuracy|measurement)\b/i.test(
      job?.jd,
    );
  // Prefer an intact method and outcome from a single source line.
  for (const line of (experience?.text || "").split("\n")) {
    const title = location(line);
    if (
      !title ||
      !evaluation ||
      (peer &&
        !pairs.some((m) => m.peer === peer && key(m.quote) === key(line)))
    )
      continue;
    const method = line.match(
      /\b(?:weekly |monthly |daily )?(?:A\/B test(?:ing|s)?|controlled trials?|experiments?|benchmarks?|usability tests?)\b/i,
    )?.[0];
    const result = line.match(
      /\b(?:boosting|increasing|improving|raising|increased|boosted|improved|raised|reduced|reducing|lowering|lowered) ([\w -]{2,48}?) by (\d+(?:\.\d+)?%)/i,
    );
    if (method && result) {
      const change = /^(?:reduc|lower)/i.test(result[0])
        ? "decrease"
        : "increase";
      add(
        "LinkedIn",
        title +
          " — Lead with the " +
          result[2] +
          " " +
          change +
          " in " +
          result[1] +
          ", then explain how you used " +
          method +
          ".",
      );
      return rows;
    }
  }
  if (paired) {
    const title =
      location(paired.quote) ||
      direction?.title ||
      (paired.field === "projects" ? "Projects" : "Experience");
    const term = paired.shared.measures[0];
    const method = paired.quote.match(
      /\b(?:dashboards?|benchmarks?|surveys?|interviews?|experiments?|A\/B testing|tests?)\b/i,
    )?.[0];
    const topic = facts(paired.quote).wording[term] || paired.shared.work[0];
    if (topic)
      add(
        "LinkedIn",
        title +
          " — " +
          (method
            ? "Show how you used “" + method + "” to measure “" + topic + "”."
            : "Lead with your own evidence for “" +
              topic +
              "” and the change you made."),
      );
  }
  if (!rows.some((x) => x.label === "LinkedIn")) {
    const edit = edits.find((e) => e.note) || edits[0];
    if (edit) add("LinkedIn", edit.title + " — " + (edit.note || edit.after));
    else if (missing.length)
      add(
        "LinkedIn",
        "If you’ve worked on " +
          missing[0] +
          ", add the feature, your contribution and a measured outcome under the relevant role in Experience.",
      );
  }
  return rows;
}
module.exports = { rank, find, supported, explain, guidance };
