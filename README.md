# Job Search AEO · 0.11

A local searchability workspace. On macOS, use Node 24 or 25 and double-click **Start Job Search AEO.command**. Keep Terminal open. Alternatively run `npm start` and open http://127.0.0.1:4317/. The launcher runs `npm ci` if dependencies are missing. Stop with Control-C.

## Run a search

1. In **Settings**, save a name, public profile links and a model API key. An optional PDF or DOCX résumé supplies professional evidence. Review the extracted text before saving.
2. In **Targets**, add a company, role and job description.
3. Choose **Run search** on Dashboard. With multiple jobs selected, review and edit the combined brief. Run one shared search, choose **Each job separately**, or start from one card in Targets. Combined runs are saved separately from the jobs that informed them.
4. **Native search** sends the approved brief or the original JD directly to the selected model. Search details shows the provider’s recorded actions, pages, available cited recommendations in order and original answer. OpenAI and Claude can take up to four actions. The actual terms can vary between runs.
5. **Exa diagnostics** runs two controlled searches with the same sentence and one changed phrase. A separate name lookup shows registered links and pages you may want to review. Only Exa diagnostics requires an Exa key. These checks never contribute to native recommendation rates.
6. **Run history** retains older queries and results. Edited combined briefs start their own histories. See the [implementation plan](PLAN.md) for how to interpret and retest results.

## Improvements

Select the newest saved run and an **Optimization model**. Compatible earlier results from the other search method can inform the same recommendations. **Optimize** sends the job, saved professional evidence, profile introductions and de-identified professional details extracted from candidate examples to that model. It does not repeat discovery. The previous search model and its scores stay unchanged. The most recent interpretation is saved with that run. New edits must quote saved evidence and pass wording and numerical checks. Review claims before publishing. If no edits pass, previous suggestions stay in place.

**How candidates matched the role** compares a sourced example with your saved evidence and identifies a LinkedIn edit. Native examples require a matching citation URL or a retrieved snippet. A citation connects a model summary to a source without independently verifying its claims. When that evidence is missing, **How your profile matches the job** uses the job description and your saved text. Missing evidence cannot establish why a model left someone out. The app compares professional roles, actions, methods and outcomes within individual profiles. Older Exa shortlists remain in history. New Exa diagnostics measure retrieval only. Native results can include background pages and job listings. Only explicit exclusions count as filtered profiles. Unconfirmed matches and missing excerpts limit the comparison. Search summaries can be inaccurate.

Each platform groups technical placement advice and wording into one edit per field or bullet. Suggestions include relevant documentation. Crawler, page title and structured data changes apply only to websites you control. Publishing remains manual.

## Saved evaluations

The app retains existing evaluation sets, participant records and results in the local database. Each personal run can be indexed against its frozen query and profile version. The following definitions describe those stored measurements.

### Metric definitions

A trial is one provider, query, target and repeat. Each returned result contributes a log row for that target. Empty or failed searches have a trial marker so they remain countable without inventing a result. Fields a provider does not expose remain unavailable. The evaluation module can recompute a run directly with `summarize(run.log)`. Retention removes identifying result fields, leaving match flags, ranks and outcomes for measurement.

- Success@1, @3 and @10 use the first registered URL rank. MRR averages its reciprocal, assigning zero to a completed ranked miss. Exa People and ordered Claude results support rank measurements. A citation list or an unordered consulted-source list does not establish rank.
- Citation rate divides trials citing a matching page by trials retrieving a matching page, where citation is supported. Cited URLs count as observed retrievals. Answer-only traces can therefore inflate the conditional rate. Exa People has no answer citation or recommendation metric.
- Recommendation rate uses completed web answers. A confirmed listing or a detected list entry with a registered name and matching citation counts. List detection is heuristic and may miss prose or misattribute a citation. Ambiguous automated matches remain unresolved.
- Only registered URL matches earn relevance credit. Tracking parameters, www and trailing slashes are normalized. Same-domain pages, suspected namesakes and mentions alone do not count. Missing retrieval means no labeled result appeared in the available trace.
- Values are pooled means over eligible trials. Spread is the sample standard deviation of the per-repeat means. Fewer than two eligible repeats leave spread unavailable. Percentage deltas use percentage points. MRR deltas use the raw scale. A shared search across people does not produce independent observations.
- Each unsuccessful retrieval or citation trial gets one failure category. Errors take priority and are excluded from metrics. A retrieved web page without citation is a citation miss. For missing pages, suspected identity confusion takes precedence over query drift, then ordinary non-retrieval. Drift is a heuristic when observed reformulations retain under half the tracked terms. An unknown reformulation cannot establish drift. A citation without a recommendation is still a successful citation.
- Small samples and API coverage limit interpretation. Results cover registered known items only. They do not measure the relevance of unrelated candidates or predict consumer app results.

## API usage and privacy

A fresh combined brief uses one model request. Native search reserves four action allowances per scope. Exa diagnostics uses a planning request for a new pair, two Exa People calls and a public-name web lookup. Optimize reserves one model request. Your résumé and saved links are separate from blind search prompts. No candidate search is run during brief review.

The app blocks actions above the estimated per-action or UTC monthly cap. Defaults are $1 and $10. Reservations use $0.05 per model request and $0.007 per Exa request, including retries and failed attempts. These planning allowances are not a billing guarantee. Token usage, multiple tool calls and provider rates can vary. Set provider-side limits separately. The ledger starts with this version and does not reconcile invoices.

- [OpenAI web search](https://developers.openai.com/api/docs/guides/tools-web-search) exposes completed search calls, available consulted URLs and citations. See [pricing](https://developers.openai.com/api/docs/pricing).
- [Exa People](https://exa.ai/library/person/) returns ranked titles and URLs. See [pricing](https://exa.ai/pricing).
- [Claude web search](https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-search-tool) provides tool queries, results and citations when available.
- Grok uses [web](https://docs.grok.com/developers/tools/web-search) and [X search](https://docs.grok.com/developers/tools/x-search). Coverage is answer-level. A response without verifiable citations is incomplete.
- Content references include [Google AI Search](https://developers.google.com/search/docs/fundamentals/ai-optimization-guide), [ProfilePage](https://developers.google.com/search/docs/appearance/structured-data/profile-page) and [OpenAI crawlers](https://developers.openai.com/api/docs/bots).

This single-user app stores keys, jobs and evidence in unencrypted local SQLite under private/. Never share that folder. OPENAI_API_KEY and EXA_API_KEY are optional environment alternatives. Search results and edits stay in the local database. Comparison profiles are excluded from optimization requests and the distribution archive.
