# Job Search AEO · Product and implementation plan

Help a job seeker learn whether AI can find their work, identify the evidence that surfaced and decide which public profile change to test next.

## 1. Choose the scope

**Implemented.** The general Run search action selects saved jobs with descriptions and defaults to a combined search. Empty and archived jobs are left out. For a job with multiple saved versions, the current version is preselected.

- For long-term positioning, select the roles you want to pursue together. Review the short shared brief and any requirements the model left out. Remove accidental requirements before starting. A new brief uses the selected model and the job descriptions only.
- For an upcoming application, open Targets and use the job's Run search button. This sends its original description to the selected model. To compare independent roles in one session, select Each job separately.
- A combined report belongs to its own set of jobs and approved text. A new combination, changed posting or edited brief starts a different baseline. Historical runs remain available. Individual role scores exclude the shared run.

## 2. Establish an organic visibility baseline

**Implemented.** Start with Native search. The app gives the provider the approved brief or single JD with a short instruction to search the web and return supported recommendations in order. The model chooses the web queries. No résumé, profile or candidate list is added to that request. OpenAI and Claude have up to four tool actions per request. The provider may use fewer. Grok uses its provider default.

Read Search details in this order.

1. **Search activity** shows the recorded queries and pages when available. Missing search terms mean the provider did not expose them.
2. **Selection and ranking** shows cited examples in answer order. Explicit exclusions are separated from pages that were merely retrieved. Open the original answer for all reported reasons and citations.
3. **Your outcome** distinguishes a retrieved link, a citation and a confirmed recommendation. Only a listed name with a matching registered citation earns recommendation credit. Uncertain identities and incomplete calls stay out of the rate.

A numbered answer establishes presentation order. Internal scores and unreported filtering decisions remain unknown. A role with only job ads and no supported people provides weak evidence for profile changes.

## 3. Test discoverability with Exa

**Implemented.** Choose the same targets, brief and model, then select Exa diagnostics. The model proposes a shared sentence and two alternatives for one skill phrase. The app substitutes each phrase and runs each search once. Reruns reuse the exact pair.

| Check | Observable result | How to act |
| --- | --- | --- |
| Profile discovery | First registered URL in Exa People’s top ten for each description | Look for missing public examples of the work described. |
| Semantic discovery | How the result changes when one phrase changes | Read both phrases first. If they describe equivalent work, try the accurate wording in an evidence-backed bullet. |
| Cross-platform identity | A separate general web lookup using your public name, with registered links marked | Review unfamiliar pages and correct inconsistent names or links on pages you control. Never assume a name match is yours. |

The public-name lookup is separate from both professional searches and never earns visibility credit. A top-ten miss says nothing conclusive about indexing or qualification. Exa and native recommendations use different measures.

## 4. Decide what to edit

**Implemented.** Open Improvements on the most recent run. Optimize uses the selected run and can also use the latest earlier completed search of the other kind for the same job or group, model and profile identity. This analysis runs separately from discovery. Check claims against the original source before publishing.

- Use shared work and skills in the headline and About section. Keep narrower examples in the corresponding role or project.
- For a wording difference, find an existing accomplishment that supports the term. Preserve the action, product, metric and denominator.
- If an accurate capability appears only in the résumé, move one relevant example into public text.
- If the saved evidence doesn't support a qualification, keep it out of the copy. If the provider lacked useful candidate evidence, base edits on the JD and the user's actual work.

## 5. Retest

**Implemented.** Publish one meaningful change manually. Rerun the saved brief with the same model, method and profile links when ready. Review native recommendation status and reported queries. For Exa, compare the same two descriptions and their returned positions. Record the date of the edit when interpreting changes. A single improved result cannot establish causation.

## Next iterations, informed by real usage

1. **Show exactly which targets support an edit.** Add links to the relevant JD sentences. Keep one recommendation per destination and separate conflicting requirements.
2. **Make uncertainty easier to judge.** Compare the same wording across optional manual reruns and show which queries changed. Keep the default to one run.
3. **Improve identity checks.** Let the user confirm newly discovered URLs before adding them to the next baseline. Preserve previous identity labels.
