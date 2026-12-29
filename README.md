# Job search visibility

Shows how AI search finds, filters and picks people for a job description, how far you got, and what to change on your site, LinkedIn and GitHub. It runs on your Mac as one page.

## Get started

You need [Node.js](https://nodejs.org) 24 or later, and one of these to run the AI search:

- **An OpenAI or Anthropic API key.** You pay the provider for each search.
- **A ChatGPT or Claude plan**, through [Codex](https://learn.chatgpt.com/docs/codex/cli) or [Claude Code](https://code.claude.com/docs/en/setup) on your computer. See [Using a subscription](#using-a-subscription).

An [Exa](https://exa.ai) API key is optional. It adds people search and reads LinkedIn.

```
git clone https://github.com/daynkng/job-search-aeo.git
cd job-search-aeo
npm ci
npm start
```

Then open http://127.0.0.1:4317/. On a Mac you can double-click **Start Job Search AEO.command** instead. Stop it with Control-C, and restart it after updating the code. It has only been tested on a Mac.

Choose your model and add keys in **Settings**, then enter your name, your website, your other profiles and a job description.

## Two searches

| | AI search (OpenAI or Claude) | Exa people search |
|---|---|---|
| Question | Would AI find you and pick you? | Does your profile match the job? |
| Reads | Web pages it finds by searching | Stored copies of profiles, mostly from LinkedIn |
| Decides by | Its own judgment, after comparing people | How closely a profile's text matches the job's text |
| Reasons | A sentence for each person | None, only an order |
| Sets aside | Up to $1.10 | $0.20 |

The first run does both. After that, each has its own **Run again**. Rerun Exa after a LinkedIn edit reaches its copy. When you mark a LinkedIn edit **Done**, the app compares it with that copy and says whether to wait. Rerun the AI search once your edits are live.

**AI search** gets the full job description. It's asked for people at the job's level, which you can change under Edit, and to leave out executives and famous experts unless the job asks for them. Three things follow it:

1. **Side-by-side comparison.** The model sees your page text next to up to five people who came up, peers before executives, without names and in random order. This separates "it never found me" from "it wouldn't pick me".
2. **Your public presence.** A separate search asks the AI who you are, and Exa looks up your name. This is the only search that includes your name. The model also compares the facts on your pages with each other. Both are reused for a week unless your name, links, pages or search model change.
3. **Suggestions.** The model drafts edits, then checks them in a second pass. This and the comparison use the **Suggestions model** in Settings.

**Exa people search** runs up to five searches: the full job description (100 people), the role title, two phrases AI searched for most, and your own field for comparison (25 people each). None includes your name or the company's. Your field comes from the presence check, or from your LinkedIn headline.

To cross-check with a second AI, change the search model in Settings and run the AI search again. The card shows both results. They are never treated as before and after.

## Reading it

- **The top of the page** combines both searches into one suggestion about where to start. It isn't proof of the cause.
- **AI search:** how far you got, who it picked or left out and why, the phrases it searched for and whether they're on your pages, how your pages compare, and every step. **Unclear** means your name appeared without one of your links. A step can run several searches and reports their pages together, so the app can't tell which one found someone.
- **Exa people search:** your position for each search, the words most common in the top 50 headlines, and the closest profiles in order.
- **What to change** starts with the three most useful fixes, then:
  - **Consistency:** facts that differ between your pages. Every value is quoted from the page. The app never decides which is right.
  - **Where you appear publicly:** whether each page can be read, is found by name and comes up when AI is asked about you. Pages that mention your name count only after you choose **This is me**.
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

## Using a subscription

1. Install Codex or Claude Code.
2. In Terminal, run `codex login` or `claude auth login`, and sign in with your plan.
3. In the app, open **Settings**, choose **Check again**, then pick a model under **Claude plan** or **ChatGPT plan**.

How it works:

- The app runs the provider's own tool on your computer. It never asks for, sees or stores your password or login token.
- Searches count toward your plan's limits. At a limit, the app stops and says so. It never switches to an API key. If you turned on extra usage or credits with the provider, they may still charge you.
- Each run gets an empty temporary folder and only web search and page reading. Commands, file changes, add-ons, memory and your personal instructions are turned off, so the job search doesn't know who you are.
- An AI search usually takes three to four minutes and can run dozens of web searches.
- Results from a plan and from the API aren't compared as before and after, because the tools add their own instructions.
- An update to either tool can change what it reports. If it stops listing the pages its searches found, the app says **Not reported**.

This is for running your own searches with your own plan. Don't share a login or run searches for other people through it. API keys are the standard way to use these models from an app, and each provider's terms decide what your plan allows: [Anthropic](https://code.claude.com/docs/en/legal-and-compliance), [OpenAI](https://openai.com/policies/). This project isn't affiliated with or endorsed by OpenAI, Anthropic or Exa.

## Cost and privacy

- With an API key, the AI search sets aside up to $1.10, or $0.65 when your presence check is reused: $0.35 for the search, $0.30 for the comparison and suggestions, and $0.45 for the presence check. Exa people search sets aside $0.20. Reading a new job description sets aside $0.10. These are estimates, so set a limit with your provider too.
- Your page text, without emails and phone numbers, goes to the suggestions model. Your name goes to the search model, and to Exa if you added a key, in the separate presence check.
- Everything is saved on your computer, and there is no account or tracking. The app contacts the AI provider you choose, Exa if you added a key, GitHub's public API, and the pages you enter.
- Keys and results are stored unencrypted in `private/`, which Git ignores. Don't share that folder. Keys can also come from `OPENAI_API_KEY`, `ANTHROPIC_API_KEY` and `EXA_API_KEY`.

## Code

`pages.cjs` reads pages, `providers.cjs` calls OpenAI, Claude and Exa, `plans.cjs` runs Codex and Claude Code, `analysis.cjs` handles stages, presence, comparison, suggestions and technical checks, and `server.cjs` stores data and serves the page. Run the tests with `npm test`.

## License

[MIT](LICENSE)
