# ⚰️ Git Resurrection

**Decide which of your abandoned GitHub projects deserve a second chance — and which should stay buried.**

Give it a GitHub username. It finds the abandoned-but-substantive repos, diagnoses *why each one likely stalled*, then uses **live Google Search grounding** to test whether that reason still holds today. The output is a ranked set of **resurrection memos**, each with a verdict: **revive**, **remix**, or **leave buried**.

> This is **not** a hype tool. Most abandoned projects were abandoned for good reasons, and the system's credibility depends on its willingness to say **"leave buried."** A strong "revive" must point to a concrete, *cited*, current change in the market or technology. No citation, no revive.

The core intellectual move is the **stall-reason-vs-current-reality test**: diagnose why it stalled, then check whether that specific reason still applies.

---

## What you get

- **Stall diagnosis** — the most likely reason a repo died (lost interest, superseded, no market, technical dead-end, blocked on a hard problem, or simply finished).
- **Grounded market check** — current competitors, recent funding, and technology shifts pulled from **live Google Search**, with real source citations.
- **A verdict + the smallest credible plan** — something you could start *this weekend*, not a pitch deck.
- **Resurrection-committee UI** — each memo is presented as three investigation stages: 🦄 **Unicorn Analysis** → 📈 **GTM Plan** → 💼 **VC Verdict**.
- **Live progress streaming (SSE)** — watch each repo move through the stages in real time.
- **Mock mode** — an instant, quota-free demo replaying a captured real run (real data, real citations, zero API calls).

---

## How it works

```
[Browser]  ── username ──>  [ Node server (Express) ]
   SSE  <───── memos ──────  ┌──────────────────────────────┐
                             │ GitHub GraphQL + REST          │
                             │ Gemini generateContent         │
                             │   + googleSearch grounding     │
                             └──────────────────────────────┘
```

The analysis pipeline runs as discrete, individually testable stages (`src/pipeline.js`):

| Stage | What it does | Module |
|------:|--------------|--------|
| 0 | Fetch the user's repos (GitHub GraphQL) | `src/github/client.js` |
| 1 | Filter to abandoned-but-substantive candidates (cheap, no LLM) | `src/github/filter.js` |
| 2 | Gather evidence: README, file tree, manifests | `src/github/evidence.js` |
| 3 | Diagnose the stall reason (Gemini, structured JSON) | `src/gemini/diagnose.js` |
| 4 | Market reality check (Gemini + Google Search grounding) | `src/gemini/market.js` |
| 5 | Synthesize verdict + memo (Gemini, enforces the thesis) | `src/gemini/synthesize.js` |
| 6 | Rank memos across the set | `src/rank.js` |

Per-candidate stages run concurrently with a limit, and each memo streams to the browser as it completes.

### The three-stage committee

Each memo's fields map onto three named "investigators" so the reasoning reads like a resurrection committee rather than a wall of text:

- **🦄 Unicorn Analysis** — intrinsic merit: resurrection score, why it stalled, key risks.
- **📈 GTM Plan** — the market: what's changed, competitors, evidence, smallest credible plan.
- **💼 VC Verdict** — the culmination: revive / remix / leave buried, conviction, and a punchy one-line thesis.

---

## Tech stack

- **Runtime:** Node.js 20+
- **LLM:** Google Gemini via the [`@google/genai`](https://www.npmjs.com/package/@google/genai) SDK (Flash for analysis, Pro for synthesis — see `config.js`)
- **Server:** Express, streaming results over Server-Sent Events
- **Frontend:** vanilla HTML/CSS/JS (no build step) using `EventSource`

> Designed to deploy to Google Cloud Run + Firebase Hosting, but it runs entirely locally as-is.

---

## Getting started

### Prerequisites

- Node.js **20+**
- A **GitHub Personal Access Token** ([create one](https://github.com/settings/tokens))
- A **Google Gemini API key** ([get one](https://aistudio.google.com/apikey)) — **paid tier** required for Google Search grounding (the free tier 429s on grounded calls; mock mode needs no key at all)

### Setup

```bash
git clone <your-fork-url> git-resurrection
cd git-resurrection
npm install

cp .env.example .env
# edit .env and add your GITHUB_TOKEN and GEMINI_API_KEY

npm run serve
```

Then open **http://localhost:8080**.

- **Live mode:** type any GitHub username and hit **Exhume**.
- **Mock mode:** flip the toggle to **▶ Mock demo** — instant, no keys or API calls needed.

The **"Count as abandoned after"** slider controls the staleness threshold (default 12 months). Lower it to include recently-paused repos.

---

## Usage

### Web UI
- `http://localhost:8080` — the app
- `http://localhost:8080/?mock=1` — auto-run the mock demo
- `http://localhost:8080/?run=<username>&months=<N>` — auto-run a live analysis (shareable link)

### CLI

```bash
npm run analyze <username>              # full ranked analysis, printed to the terminal
npm run candidates <username>           # Stage 0–1 only: just the candidate list (no LLM)
```

### Scripts

| Command | Description |
|---------|-------------|
| `npm run serve` | Start the web server (SSE + static frontend) on `PORT` (default 8080) |
| `npm run analyze <user>` | Run the full pipeline in the terminal |
| `npm run candidates <user>` | Cheap candidate filtering only |
| `npm run capture [user] [months]` | Capture a real run into `fixtures/` for mock mode (defaults: `michi883 2`) |

---

## Mock mode & fixtures

Mock mode replays `fixtures/michi883-2mo.json` — a **real** captured pipeline run (real GitHub repos + real grounded citations) with snappy synthetic progress, so you get a deterministic, quota-free demo. Regenerate it (e.g. after tweaking prompts) with:

```bash
npm run capture michi883 2
```

This makes real API calls once and overwrites the fixture.

---

## Project structure

```
config.js              Tunable models, thresholds, concurrency
prompts/               Versioned LLM prompts (diagnose / market / synthesize)
src/
  github/              Stages 0–2: GraphQL client, candidate filter, evidence
  gemini/              Stages 3–5: client wrapper, diagnose, market, synthesize
  pipeline.js          Orchestrator (async generator, concurrency-limited)
  rank.js              Stage 6: cross-candidate ranking
  cli.js               Terminal entrypoint
  server.js            Express SSE server + static hosting
  mock.js              Fixture replayer for mock mode
public/                Vanilla frontend (index.html, app.js, styles.css)
scripts/               Fixture capture + calibration regression checks
fixtures/              Captured real runs for mock mode
CLAUDE.md              Original design/spec document
```

---

## Notes & limitations

- **Grounding requires a paid Gemini tier.** Plain generation works on the free tier, but Google Search grounding (the citation engine) returns `429` on the free tier. Without grounding, the system degrades gracefully: zero citations forces a `leave_buried` verdict (honest by design).
- **Results are non-deterministic.** Live runs vary because grounded LLM output isn't deterministic — the same repo may score slightly differently across runs. Use mock mode for a stable demo.
- **All secrets stay server-side.** `GITHUB_TOKEN` and `GEMINI_API_KEY` are only ever read by the Node server; the browser never sees them.

---

## License

MIT — see [`LICENSE`](LICENSE). Change or remove if you prefer a different license.

---

🤖 Built with [Claude Code](https://claude.com/claude-code).
