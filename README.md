# Job search visibility

Shows how AI search finds, filters and picks people for a job description, how far you got, and what to change on your site, LinkedIn and GitHub. It runs on your Mac as one page.

Double-click **Start Job Search AEO.command**, or run `npm ci` once and then `npm start`, and open http://127.0.0.1:4317/. It needs Node 24 or later. Stop it with Control-C, and restart it after updating the code.

## What one search does

1. **Two AI searches in separate sessions.** One pastes the full job description. The other asks "Who would be a good candidate for the (role) role at (company)?" Neither includes your name or links. Both ask for people at the job's level, which you can change under Edit, and to leave out executives and famous experts unless the job asks for them.
2. **Exa people search** on the job description, up to 50 people. The company's name is removed so its current employees don't fill the list. Needs an Exa key.
3. **Side-by-side comparison.** The model sees your page text next to up to five people who came up, peers before executives, without names and in random order, and ranks everyone for the job. This separates "it never found me" from "it wouldn't pick me".
4. **Your public presence.** A separate search asks the AI who you are, and Exa looks up your name. This is the only search that includes your name. The model also compares the facts on your pages with each other. Both are reused for a week unless your name, links, pages or search model change.
5. **Suggestions** from all of the above. The model drafts edits, then checks them in a second pass. This and the comparison use the **Suggestions model** in Settings, which is the search model unless you change it.

## Reading it

- **Result** shows how far you got in each search: not found, came up, opened, cited, left out or recommended. **Unclear** means your name appeared without one of your links, so it could be someone else.
- **What happened** answers three questions:
  - **What it looked for:** the phrases and sites the AI used in searches that didn't name a listed person, and whether those phrases are on your pages. A missing phrase may be part of why you didn't come up, but can't prove it.
  - **Who came up:** each person with the AI's reason, and the step where they first appeared. The short reason labels are the model's reading of its own sentence.
  - **How it searched:** each step, marked as exploring or checking people by name. A step can run several searches and reports their pages together, so the app can't tell which one found someone.
- **What to change** starts with the three most useful fixes, then:
  - **Consistency:** facts that differ between your pages. Every value is quoted from the page. The app never decides which is right.
  - **Where you appear publicly:** whether each page can be read, is found by name and comes up when AI is asked about you. Pages that mention your name may be about someone else, so they count only after you choose **This is me**.
  - **Technical setup:** checks of every page read, each with a fix and its source. The app requests your site using search crawlers' names, which can't prove that the real crawlers get through.
  - **Page edits** and **Positioning** compared with people who came up.

Things to keep in mind:

- OpenAI and Claude don't share ranking scores. Reasons and reasoning summaries are the model's own account. OpenAI often returns no summary.
- Asking for a "left out" list is what makes the reasons visible, and it may shape the answer slightly. API results can also differ from the ChatGPT and Claude apps.
- Results vary between runs, so one better result doesn't prove that an edit worked.
- Edits must quote the job and your own pages exactly, use no number missing from those quotes, and pass a second check by the model. Read them before publishing.

## Your pages

The app reads your homepage and up to seven pages it links to. With an Exa key, LinkedIn is read from Exa's stored copy, whose date is shown. That copy can lag behind your profile, so the page lists which sections it has, and you can paste your current text under Edit. The app then uses your text and shows which parts of Exa's copy are out of date. Pages are read again when you open the app if they are over a day old.

For GitHub, it reads your profile, profile README, and the descriptions and READMEs of your five most recently updated original repositories. If your homepage links to one GitHub profile, it's added for you once. You can remove it under Edit.

## Cost and privacy

- A search sets aside up to $1.55, or $1.10 when your presence check is reused: $0.35 per AI search, $0.10 for Exa and $0.30 for the comparison and suggestions, plus $0.45 for the presence check. Reading a new job description sets aside $0.10. These are estimates, so set a limit with your provider too.
- Your page text, without emails and phone numbers, goes to the suggestions model. Your name goes to the search model, and to Exa if you added a key, in the separate presence check.
- Keys and results are stored unencrypted in `private/`. Don't share that folder. Keys can also come from `OPENAI_API_KEY`, `ANTHROPIC_API_KEY` and `EXA_API_KEY`.

## Code

`pages.cjs` reads pages, `providers.cjs` calls OpenAI, Claude and Exa, `analysis.cjs` handles stages, presence, comparison, suggestions and technical checks, and `server.cjs` stores data and serves the page. Run the tests with `npm test`.
