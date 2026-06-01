# CLAUDE.md — Git Resurrection

> Context file for Claude Code. **This is a planning pass.** Read everything below, ask clarifying questions where the spec is genuinely ambiguous, then propose an architecture and an implementation plan. Do not start writing application code until the plan is agreed.

---

## 1. What we're building

**Git Resurrection** helps a developer decide which of their abandoned projects deserve a second chance — and which should stay buried.

Input: a GitHub username.
Output: a ranked set of **resurrection memos**, one per candidate repo. Each memo answers:
- Why did this project likely stall?
- Does that reason still matter today?
- What has changed in the market or technology landscape since it stalled?
- Is the opportunity still relevant?
- What is the *smallest credible* plan to bring it back to life?
- **Verdict: revive / remix / leave buried.**

## 2. Product thesis (this shapes every prompt and every ranking decision)

This is **not** a hype tool. Most abandoned projects were abandoned for good reasons, and the system's credibility depends entirely on its willingness to say **"leave buried."** A tool that finds opportunity in every repo is worthless.

Non-negotiables that must be reflected in the prompts, scoring, and UI:
1. **The system must be willing to reject.** "Leave buried" is a first-class, common outcome, not an edge case. If most outputs say "revive," the calibration is wrong.
2. **Verdicts must be grounded in evidence, not optimism.** A "revive" claim must point to a concrete, current, *verifiable* market or technology change — ideally with a citation from live search. No citation, no strong claim.
3. **The core intellectual move is the stall-reason-vs-current-reality test.** Diagnose *why* it stalled, then test whether that specific reason still holds. That comparison is the product. Everything else is plumbing.
4. **"Smallest credible plan," not a pitch deck.** Revival plans should be something a developer could start this weekend, not a Series A narrative.

## 3. Tech stack (fixed)

- **Runtime:** Node.js (use Node 20 LTS; the Gemini SDK requires 18+).
- **LLM:** Google Gemini via the **`@google/genai`** SDK.
- **Compute:** Google Cloud Run (the backend analysis service).
- **Hosting:** Firebase Hosting (the frontend).
- **Storage (recommended, see §7):** Firestore for caching analysis results.

## 4. Architecture

```
[Browser]  ── username ──>  [Firebase Hosting: static frontend]
                                     │  (calls backend API)
                                     ▼
                          [Cloud Run: Node.js service]
                          ┌──────────────────────────────┐
                          │  GitHub API (repo + readme)    │
                          │  Gemini generateContent        │
                          │   + googleSearch grounding      │
                          │  Firestore (cache)              │
                          └──────────────────────────────┘
```

- **Frontend (Firebase Hosting):** minimal. Username input → triggers analysis → renders ranked memos. Keep it static (plain HTML/JS or a small React/Vite build). All secrets stay server-side.
- **Backend (Cloud Run, Node):** owns the whole pipeline. This is where GitHub calls and Gemini calls happen, because both require secret keys that must never reach the client.
- **Why Cloud Run and not Cloud Functions:** analysis is long-running (multiple repos × multiple LLM calls, some with search grounding). Cloud Run handles longer requests and streaming responses better. See the latency notes in §7.

## 5. The analysis pipeline (the heart of the system)

Build this as discrete, individually testable stages.

**Stage 0 — Resolve user & fetch repos.**
Fetch the user's public repos via the GitHub API. Prefer the **GraphQL API** — one query can return, per repo: `name`, `description`, `url`, `pushedAt`, `createdAt`, `stargazerCount`, `forkCount`, `primaryLanguage`, `isArchived`, `isFork`, `repositoryTopics`.

**Stage 1 — Candidate filtering (cheap, no LLM).**
From all repos, select "abandoned but substantive" candidates. Suggested heuristics (make these tunable):
- `pushedAt` older than ~12 months (abandoned).
- Not a fork.
- Has a README and/or non-trivial size.
- `isArchived` repos are arguably *deliberately* closed rather than *forgotten* — default to excluding, but make it a flag.
- Stars/forks are a weak positive signal of external interest, but **do not require them** — forgotten gems are the whole point.
Score, sort, and take the **top ~5–8** candidates. This cap is what keeps cost and latency sane; everything downstream is expensive.

**Stage 2 — Per-candidate evidence gathering.**
For each candidate, pull: README text, top-level file tree, manifest files (`package.json`, `requirements.txt`, `go.mod`, etc.) to infer what it is and how complete it was, and the shape of commit activity over time (when did it drop off?). Produce a structured "what was this project" summary.

**Stage 3 — Stall diagnosis (LLM).**
Given the evidence, infer the most likely reason(s) it stalled, with a category and a confidence. Categories to consider: lost interest / hobby fade, technical dead-end, no market, superseded by a better alternative, blocked on a genuinely hard problem, or simply finished its purpose.

**Stage 4 — Market reality check (LLM + Google Search grounding).**
This is the "does the reason still matter" test, and it is the source of the verifiable signals the pitch promises. Use Gemini with the `googleSearch` tool to find: current competitors/alternatives and their traction, recent funding in the space, and technology shifts that may have *removed the original blocker* (e.g., a problem that was hard in 2021 is now a one-line call to a new API/library/model). **Capture `groundingMetadata` and surface the source URLs** — these citations are what make a memo feel real instead of generated.

**Stage 5 — Verdict & memo synthesis (LLM).**
Combine stall diagnosis + market check into a memo and a verdict (revive / remix / leave buried). Rank candidates across the set. Enforce the thesis from §2: a strong "revive" must cite a concrete change.

**Stage 6 — Output.**
Return ranked memos. Ideally stream per-repo as each completes (see §7) so the UI shows progress instead of a long blank wait.

## 6. Data model (sketch — refine in planning)

```ts
RepoCandidate {
  name, url, description, primaryLanguage,
  stars, forks, createdAt, pushedAt, isArchived,
  readme, fileTree, manifests, heuristicScore
}

StallDiagnosis {
  primaryReason, category, confidence, evidence[]
}

MarketCheck {
  competitors[], recentFunding[], techShifts[], demandSignals[],
  citations[],            // {title, uri} from groundingMetadata
  reasonStillApplies: boolean
}

ResurrectionMemo {
  repo, verdict: "revive" | "remix" | "leave_buried",
  thesis, whyFailed, whatChanged, opportunityStillRelevant,
  smallestCrediblePlan, risks[], score
}
```

## 7. Engineering risks & constraints (read carefully — these are where this breaks)

- **GitHub rate limits.** Unauthenticated = 60 req/hr (unusable). A Personal Access Token raises this to 5,000 req/hr. Store `GITHUB_TOKEN` server-side only (Cloud Run env / Secret Manager).
- **Latency & cost.** Each candidate involves multiple LLM calls, some with search grounding (slow). Mitigate: hard-cap candidate count (§1), run per-candidate analysis in parallel with a **concurrency limit**, and cache aggressively.
- **Cloud Run request timeout.** Default is 5 min; a full analysis can approach it. Two viable patterns: (a) **stream results over SSE** as each memo completes — best demo experience; or (b) a **job + poll** pattern (kick off, poll for status). Pick one in planning. SSE is the cleaner hackathon demo.
- **Firestore cache (strongly recommended for a live demo).** Key by `username` + an analysis-version tag. This makes re-running the same demo instant and protects you from burning GitHub/Gemini quota mid-judging. Build a cache-bust flag.
- **Cold starts.** Cloud Run cold starts add seconds. Consider `min-instances=1` during the event.

## 8. Gemini SDK notes (important — avoid the deprecated package)

- Use **`@google/genai`** (the unified Google Gen AI SDK). **Do NOT use `@google/generative-ai`** — it is deprecated. Google's own docs warn that LLMs frequently suggest the old package and outdated patterns from memory.
- **Before writing any Gemini code, verify the current API surface, model names, and grounding syntax against the live docs** (`ai.google.dev/gemini-api/docs`) rather than relying on training data. Model versions and API shapes change frequently.
- Workhorse model: a current **Flash** model for per-repo analysis (cheap, fast); optionally a **Pro** model for the final memo synthesis where reasoning quality matters most. Confirm exact current model IDs from the docs.
- **Grounding with Google Search** (the live-evidence engine), current shape:

```js
import { GoogleGenAI } from "@google/genai";
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

const response = await ai.models.generateContent({
  model: "gemini-2.5-flash", // verify current model ID against docs
  contents: "Active competitors and recent funding for <project concept>",
  config: { tools: [{ googleSearch: {} }] },
});
// response.text  → grounded answer
// response.candidates[0].groundingMetadata → source URLs for citations
```

- **Stretch idea, not MVP:** Gemini's Deep Research agent (`interactions.create` with `background: true`) could power a deeper market memo. Flag it as a stretch — it adds latency and complexity not worth it for the first build.

## 9. Scope

**MVP (target for the hackathon):**
- Username input → repo fetch → candidate filter → top-N analysis.
- Stall diagnosis + grounded market check + verdict + memo, ranked.
- At least one **visible, real citation** per memo (this is the credibility moment in the demo).

**Stretch (only after MVP works end-to-end):**
- Firestore caching + SSE streaming progress.
- "Your own backlog" mode via GitHub OAuth (likely the strongest real user story — a dev triaging their own dead repos).
- Deep Research agent for premium memos.
- Shareable memo links.

**Out of scope:** actually rebuilding projects, user accounts/billing, anything not demoable in the time available.

## 10. Conventions

- Server-side only for all API keys: `GITHUB_TOKEN`, `GEMINI_API_KEY`.
- Keep LLM prompts in a dedicated `/prompts` directory, versioned and separate from logic, so they can be iterated without code changes.
- Each pipeline stage should be independently runnable/testable against a fixed sample username (pick one real abandoned-repo-heavy account as a fixture).
- Prefer structured LLM output (JSON schema / response schema) so memos parse reliably into the data model.

---

## What I want from this planning pass

1. Ask any genuinely blocking clarifying questions (e.g. self-backlog vs. scouting others, SSE vs. job-poll).
2. Propose the concrete architecture and module breakdown.
3. Propose a build order that gets a thin end-to-end slice working first (one username → one memo with one real citation), then widens.
4. Call out anything in this doc you think is the wrong call.