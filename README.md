# Job search visibility

See whether AI search finds you for a job, who it picks instead and why, and what to change on your website, LinkedIn and GitHub.

Paste a job description and your links. The app searches the way a recruiter using AI might, without telling it who you are, then shows how far you got. It runs on your own computer as one page, with no account and no tracking.

**Contents:** [What you get](#what-you-get) · [Get started](#get-started) · [First run](#first-run) · [The two searches](#the-two-searches) · [Reading the results](#reading-the-results) · [Your pages](#your-pages) · [Using a subscription](#using-a-subscription) · [Cost](#cost) · [Privacy](#privacy) · [Limits](#limits) · [Troubleshooting](#troubleshooting) · [For developers](#for-developers)

## What you get

| Tab | What it answers |
|---|---|
| **AI search** | Did AI find you? Who did it recommend or leave out, and why? What did it type to find them? |
| **Exa people search** | How closely does your profile match the job, compared with other stored profiles? |
| **What to change** | Which fixes matter most, where your pages disagree, and text you can paste |

## Get started

You need [Node.js](https://nodejs.org) 24 or later, and one way to run the AI search:

| Option | What you pay | What you need |
|---|---|---|
| **API key** | The provider bills each search | A key from [OpenAI](https://platform.openai.com/api-keys) or [Anthropic](https://platform.claude.com/settings/keys) |
| **Subscription** | Searches count toward your ChatGPT or Claude plan's limits | [Codex](https://learn.chatgpt.com/docs/codex/cli) or [Claude Code](https://code.claude.com/docs/en/setup), signed in on your computer. See [Using a subscription](#using-a-subscription) |

An [Exa](https://exa.ai) API key is optional but recommended. Without one you don't get:

- Exa people search
- automatic LinkedIn reading, in most cases, because LinkedIn often blocks it
- the check of whether searching your name finds your pages
- the side-by-side comparison, in most cases, because Exa supplies the other people's page text

Download and start the app:

```sh
git clone https://github.com/daynkng/job-search-aeo.git
cd job-search-aeo
npm ci
npm start
```

Then open http://127.0.0.1:4317/. On a Mac, you can double-click **Start Job Search AEO.command** instead. It installs what's missing and opens the page.

Press Control-C in the Terminal window to stop. To update, stop the app, run `git pull` and `npm ci`, then start it again.

The app has only been tested on a Mac.

## First run

1. **Choose a model.** Open **Settings**, pick a search model, and add a key if that model needs one. Add your Exa key here too.
2. **Enter your details.** Use your full name as it appears online, your website, and your other profiles, one per line. You can add up to eight links in total.
3. **Add the job.** Paste the description, or a link to the posting. If the link can't be read, paste the text.
4. **Save.** The app reads your pages and works out the role, company and experience level. Choose **Edit** to correct them.
5. **Run it.** A run takes a few minutes. The button's note says what it may cost first.

## The two searches

They answer different questions, so you can do well in one and not the other.

| | AI search | Exa people search |
|---|---|---|
| Question | Would AI find you and pick you? | Does your profile match the job? |
| Runs on | An OpenAI or Claude model | Exa |
| Reads | Web pages it finds by searching | Stored copies of profiles, mostly from LinkedIn |
| Decides by | Its own judgment, after comparing people | How closely a profile's text matches the job's text |
| Reasons | A sentence for each person | None, only an order |
| Rerun it | Once your edits are live | Once a LinkedIn edit reaches Exa's copy |

The first run does both if you have an Exa key. After that, each has its own **Run again**.

### AI search

The model gets the full job description and searches the web for people who fit. It's told to match the job's level, and to leave out executives and famous experts unless the job asks for them. It returns up to ten people it recommends and up to ten it left out.

**This search never includes your name or links.** If the job description contains either, the app stops and asks you to remove it.

Three steps follow:

1. **Side-by-side comparison.** The model sees your page text next to that of up to five people who came up, in random order and with names removed. This separates "it never found me" from "it wouldn't pick me". It needs readable pages from at least two other people.
2. **Your public presence.** A separate search asks the AI who you are, and Exa looks up your name. The model also compares the facts on your pages with each other. The result is reused for a week unless your name, links, pages or search model change.
3. **Suggestions.** The model drafts edits, then checks them in a second pass.

The comparison, fact check and suggestions use the **Suggestions model**, which is the same as your search model unless you change it in Settings.

### Exa people search

It runs up to five searches, none with your name or the company's:

| Search | People returned |
|---|---|
| The full job description | 100 |
| The role title | 25 |
| Two phrases, usually ones the AI searched for most | 25 each |
| Your own field, for comparison | 25 |

Your field comes from the presence check, or from your LinkedIn headline.

## Reading the results

The top of the page combines both searches into one suggestion about where to start. It's a starting point, not proof of the cause.

### AI search results

| Result | Meaning |
|---|---|
| **Recommended** | It listed you, with a link to one of your pages |
| **Left out** | It considered you and gave a reason for not recommending you |
| **Cited, not recommended** | It used one of your pages without naming you as a candidate |
| **Opened, not recommended** | It read one of your pages and didn't mention you |
| **Came up, not opened** | One of your pages was in its search results |
| **Unclear** | Your name appeared without one of your links, so it may be someone else |
| **Not found** | None of your pages came up |

The tab also shows who it picked and left out, the phrases it searched for and whether they're on your pages, how your pages compare, and every step it took.

### Exa results

You see your position for each search, the words most common in the top 50 headlines, and the closest profiles in order. Exa gives no reasons, so the shared words are only a clue.

### What to change

It starts with the three most useful fixes, followed by:

- **Consistency:** facts that differ between your pages, such as dates or numbers. Each value is quoted from the page. You decide which is right.
- **Where you appear publicly:** whether each page can be read, is found by your name, and comes up when AI is asked about you. Other pages that mention your name count only after you choose **This is me**.
- **Technical setup:** what helps or stops search tools reading your pages, each with a fix.
  - *Website:* crawler access, text that needs JavaScript, titles, descriptions, headings, structured data, broken links and unfinished text.
  - *GitHub:* your name, bio, website link, repository descriptions and READMEs.
  - *LinkedIn:* sections that are missing or out of date in Exa's copy.
- **Page edits:** the current text, a replacement to copy, and the evidence behind it. If your pages don't support a claim, you get a question instead.
- **Positioning:** how people who came up describe similar work.

Every edit has to quote the job and your own pages exactly, and can't use a number missing from those quotes. **Still read each one before you publish it.**

When you mark a LinkedIn edit **Done**, the app checks whether Exa's copy has the new text, so you don't pay to test the old version.

## Your pages

| Source | What's read |
|---|---|
| **Website** | The address you enter, plus up to seven pages it links to on the same site |
| **LinkedIn** | Exa's stored copy, with its date. Without an Exa key, the app tries the public page, which LinkedIn often blocks |
| **GitHub** | Your profile, profile README, and your five most recently updated original repositories |
| **Other links** | The public page |

- If LinkedIn is out of date or a page can't be read, choose **Edit** and paste the text. The app uses your text and shows which parts of Exa's copy are old.
- If your homepage links to one GitHub profile, it's added for you once. You can remove it under **Edit**.
- Pages more than a day old are read again when you open the app.

## Using a subscription

1. Install Codex (ChatGPT) or Claude Code (Claude).
2. In Terminal, run `codex login` or `claude auth login`, and sign in with your plan.
3. In the app, open **Settings**, choose **Check again**, then pick a model under **ChatGPT plan** or **Claude plan**.

How it works:

- **Your login stays with the provider's tool.** The app runs that tool on your computer. It never asks for or stores your password or login token.
- **It never switches to an API key.** At a plan limit, the app stops and says so. If you turned on extra usage or credits with the provider, they may still charge you.
- **Each run is isolated.** It gets an empty temporary folder and only web search and page reading. Commands, file changes, add-ons, memory and your personal instructions are turned off.
- **It uses a lot of searches.** In testing, one AI search took three to four minutes and ran about 50 web searches. API runs are capped much lower.
- **Plan and API results aren't compared as before and after**, because the tools add their own instructions and search differently.

This option is for running your own searches with your own plan. Don't share a login or run searches for other people through it. API keys are the standard way to use these models from an app, and each provider's terms decide what your plan allows: [Anthropic](https://code.claude.com/docs/en/legal-and-compliance), [OpenAI](https://openai.com/policies/).

## Cost

Before each paid step, the app sets aside an estimate against your monthly limit. The limit starts at $10, and you can change it in Settings.

| Step | With an API key | With a subscription |
|---|---|---|
| Reading a new job description | $0.10 | $0 |
| AI search | $0.35 | $0 |
| Comparison and suggestions | $0.30 | $0 |
| Presence check, at most weekly unless something changes | $0.45 | $0 |
| **AI search, all steps** | **Up to $1.10** | **$0, uses your plan** |
| Exa people search | $0.20 | $0.20 |

These are rough estimates, not your bill. The small Exa requests that read LinkedIn, look up your name and fetch other people's pages aren't counted separately. **Set a spending limit with each provider too.**

## Privacy

**What leaves your computer:**

| Sent to | What |
|---|---|
| Search model | The job description. Separately, your name and field for the presence check |
| Suggestions model | The job description, your page text, and public page text from people who came up |
| Exa, if you add a key | The job description without the company's name, search phrases, your field, your name, your LinkedIn address, and the addresses of pages it reads |
| GitHub and the sites you enter | Ordinary requests for public pages |

Email addresses and common phone number formats are removed from your page text first. Your name can still be in the text used for suggestions. The providers' own data policies apply to what they receive.

**What stays on your computer:** your profile, results and keys are saved in `private/`, **unencrypted**. Git ignores that folder. Don't share it.

**To delete everything,** open **Settings** and choose **Delete all data**. This can't be undone.

## Limits

- **Results vary between runs.** One better result doesn't prove that an edit worked.
- **Reasons are the model's own account.** OpenAI and Claude don't share ranking scores, and OpenAI often returns no reasoning summary.
- **Asking for a "left out" list may shape the answer slightly.** It's also what makes the reasons visible.
- **Results can differ from the ChatGPT and Claude apps,** which use their own instructions and settings.
- **The app can't tell which search found someone.** One step can run several searches and report their pages together.
- **Crawler checks are a guide.** The app requests your site using search crawlers' names, which can't prove that the real crawlers get through.
- **It doesn't predict hiring.** It shows what these tools return for one job description.

## Troubleshooting

| Problem | What to do |
|---|---|
| A plan says **Not signed in** | Run the command shown in Settings, then choose **Check again** |
| A plan says **Using an API key** | Sign in to the tool again with your plan, using the command shown |
| A plan says **Not installed**, but it is | Check that `codex` or `claude` runs in a new Terminal window, then restart the app |
| "You've reached a limit on your plan" | Wait for the limit to reset, or choose another model |
| The tool "didn't accept the app's request" | Update Codex or Claude Code |
| "This would pass your monthly limit" | Raise the limit in Settings |
| "The job description contains your name or one of your links" | Remove it from the description, so the search stays blind |
| **Pages found** says **Not reported** | Your version of Codex didn't list the pages its searches found. The other results still count |
| LinkedIn is missing or old | Choose **Edit** and paste your current profile text |
| No side-by-side comparison | Too few other people's pages could be read. Add an Exa key |
| The page looks wrong after an update | Restart the app, then reload the page |
| The port is already in use | The app may already be running. Open http://127.0.0.1:4317/, or start it with `PORT=4400 npm start` |

## For developers

It's plain Node.js and browser JavaScript, with no framework or build step.

| File | Role |
|---|---|
| `server.cjs` | Stores data in SQLite, tracks spending and serves the page |
| `pages.cjs` | Reads websites, GitHub and LinkedIn text |
| `providers.cjs` | Calls OpenAI, Anthropic and Exa |
| `plans.cjs` | Runs Codex and Claude Code for subscriptions |
| `analysis.cjs` | Builds the searches, results, comparison, suggestions and technical checks |
| `index.html`, `app.js`, `style.css` | The page |
| `test.cjs` | Tests, with simulated provider answers |

Run the tests with `npm test`. They need no keys and make no paid requests.

These environment variables are optional:

| Variable | Purpose |
|---|---|
| `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `EXA_API_KEY` | Keys to use when none is saved in Settings |
| `PORT` | Port for `npm start`. The default is 4317 |
| `JOB_SEARCH_AEO_DATA` | Folder for saved data. The default is `private/` |

The server accepts connections only from your own computer. Page addresses must be public and use HTTPS, so a link can't point the app at your local network.

## License

[MIT](LICENSE). This project isn't affiliated with or endorsed by OpenAI, Anthropic, Exa, LinkedIn or GitHub.
