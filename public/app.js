// Frontend: drives the SSE analysis stream, shows live progress, and renders
// compact, expandable memo cards ranked by verdict then score.

const form = document.getElementById("analyze-form");
const input = document.getElementById("username");
const goBtn = document.getElementById("go");
const monthsInput = document.getElementById("months");
const monthsVal = document.getElementById("months-val");
const modeToggle = document.querySelector(".mode-toggle");
const modeNote = document.getElementById("mode-note");
const progressEl = document.getElementById("progress");
const activityEl = document.getElementById("activity");
const timerEl = document.getElementById("timer");
const barFill = document.getElementById("bar-fill");
const stageLegend = document.getElementById("stage-legend");
const candChips = document.getElementById("candidate-chips");
const summaryEl = document.getElementById("summary");
const tally = {
  revive: document.getElementById("n-revive"),
  remix: document.getElementById("n-remix"),
  leave_buried: document.getElementById("n-buried"),
};
const memosEl = document.getElementById("memos");
const memoTpl = document.getElementById("memo-template");

const VERDICT_RANK = { revive: 0, remix: 1, leave_buried: 2 };
const VERDICT_LABEL = { revive: "Revive", remix: "Remix", leave_buried: "Leave buried" };
const STAGE_LABEL = {
  evidence: "reading the code",
  diagnose: "diagnosing the stall",
  market: "searching the web",
  synthesize: "writing the verdict",
};
const STALL_LABEL = {
  lost_interest: "lost interest",
  technical_dead_end: "technical dead-end",
  no_market: "no market",
  superseded: "superseded",
  blocked_hard_problem: "hard problem",
  finished_purpose: "finished its purpose",
};

const LEGEND_LABEL = ["reading", "diagnosing", "searching", "writing"];

let es = null;
let stages = ["evidence", "diagnose", "market", "synthesize"];
let totalSteps = 0;
let lastUser = "";
let lastMonths = 12;
let lastCandidateCount = 0;
const repoSteps = {}; // repo -> completed stage units
const counts = { revive: 0, remix: 0, leave_buried: 0 };
let startTime = 0;
let ticker = null;

// Real-time overall tally: how many repos sit in each stage right now.
function updateLegend() {
  const inStage = stages.map(() => 0);
  let done = 0;
  let queued = 0;
  for (const repo in repoSteps) {
    const s = repoSteps[repo];
    if (s < 0) queued++;
    else if (s >= stages.length) done++;
    else inStage[Math.min(s, stages.length - 1)]++;
  }
  const parts = [];
  inStage.forEach((n, i) => { if (n) parts.push(`${LEGEND_LABEL[i]} ${n}`); });
  if (done) parts.push(`✓ done ${done}`);
  if (queued) parts.push(`${queued} queued`);
  stageLegend.textContent = parts.join("   ·   ");
}

function setBusy(busy) {
  goBtn.disabled = busy;
  goBtn.textContent = busy ? "Exhuming…" : "Exhume";
  input.disabled = busy;
}

function reset() {
  if (es) es.close();
  if (ticker) clearInterval(ticker);
  candChips.innerHTML = "";
  memosEl.innerHTML = "";
  summaryEl.hidden = true;
  for (const k in counts) counts[k] = 0;
  for (const k in repoSteps) delete repoSteps[k];
  barFill.style.width = "0%";
  barFill.classList.remove("running");
  stageLegend.textContent = "";
  progressEl.hidden = false;
}

const fmt = (s) => (s < 60 ? `${Math.round(s)}s` : `${Math.floor(s / 60)}m ${Math.round(s % 60)}s`);

function tick() {
  timerEl.textContent = fmt((Date.now() - startTime) / 1000);
  const completed = Object.values(repoSteps).reduce((a, b) => a + Math.max(0, b), 0);
  const fraction = totalSteps ? completed / totalSteps : 0;
  barFill.style.width = `${Math.min(98, fraction * 100)}%`;
}

function chipFor(name) {
  return candChips.querySelector(`[data-repo="${CSS.escape(name)}"]`);
}

function renderCandidates(data) {
  stages = data.stages || stages;
  lastCandidateCount = data.candidates.length;
  totalSteps = data.candidates.length * stages.length;
  startTime = Date.now();
  if (!data.candidates.length) return; // empty state handled by the caller
  const pips = stages.map((s) => `<i class="pip" data-stage="${s}"></i>`).join("");
  for (const c of data.candidates) {
    repoSteps[c.name] = -1; // queued (not yet started)
    const chip = document.createElement("span");
    chip.className = "chip";
    chip.dataset.repo = c.name;
    chip.innerHTML = `${c.name}<span class="pips">${pips}</span><span class="stage">queued</span>`;
    candChips.appendChild(chip);
  }
  activityEl.textContent = `Analyzing ${data.candidates.length} candidates (${data.concurrency} at a time)…`;
  barFill.classList.add("running");
  updateLegend();
  ticker = setInterval(tick, 1000);
  tick();
}

// Light up completed pips, pulse the active one.
function setChipStage(repo, stage, { done = false } = {}) {
  const chip = chipFor(repo);
  if (!chip) return;
  const cur = stages.indexOf(stage);
  chip.querySelectorAll(".pip").forEach((pip) => {
    const i = stages.indexOf(pip.dataset.stage);
    pip.classList.toggle("done", done || i < cur);
    pip.classList.toggle("active", !done && i === cur);
  });
  chip.classList.toggle("analyzing", !done);
  chip.classList.toggle("done", done);
}

function onProgress({ repo, stage }) {
  repoSteps[repo] = stages.indexOf(stage); // stages before this one are done
  setChipStage(repo, stage);
  chipFor(repo)?.querySelector(".stage").replaceChildren(STAGE_LABEL[stage] || stage);
  activityEl.textContent = `${repo} — ${STAGE_LABEL[stage] || stage}…`;
  updateLegend();
  tick();
}

function citationHost(uri) {
  try { return new URL(uri).hostname.replace(/^www\./, ""); } catch { return uri; }
}

function renderMemo(memo) {
  const node = memoTpl.content.firstElementChild.cloneNode(true);
  node.classList.add(`v-${memo.verdict}`);
  node.dataset.score = memo.score;
  node.dataset.verdict = memo.verdict;

  const set = (sel, val) => { const el = node.querySelector(sel); if (el) el.textContent = val; };

  // Header (at-a-glance)
  set(".badge", VERDICT_LABEL[memo.verdict] ?? memo.verdict);
  set(".repo-name", memo.repo.name);
  set(".thesis-inline", memo.thesis);
  set(".score-pill", memo.score);
  node.querySelector(".repo-link").href = memo.repo.url;

  // Committee timeline — one-line conclusions per stage
  const conviction = memo.conviction ? `${memo.conviction} conviction` : "";
  set(".unicorn-take", memo.unicornTake || memo.whyFailed);
  set(".gtm-take", memo.gtmTake || memo.whatChanged);
  set(".vc-take", `${VERDICT_LABEL[memo.verdict]}${conviction ? " · " + conviction : ""}`);

  // ── Stage 1: Unicorn Analysis (intrinsic merit) ──
  node.querySelector(".sm-fill").style.width = `${Math.max(2, Math.min(100, memo.score))}%`;
  set(".sm-num", memo.score);
  const cat = memo.stall?.category;
  const catTag = node.querySelector(".cat-tag");
  if (cat) catTag.textContent = STALL_LABEL[cat] ?? cat.replace(/_/g, " ");
  else catTag.remove();
  set(".why-failed", memo.whyFailed);
  const risks = node.querySelector(".risks");
  for (const r of memo.risks ?? []) {
    const span = document.createElement("span");
    span.className = "risk";
    span.textContent = r;
    risks.appendChild(span);
  }

  // ── Stage 2: GTM Plan (market shift) ──
  const relTag = node.querySelector(".relevance-tag");
  if (memo.opportunityStillRelevant) { relTag.textContent = "opportunity open"; relTag.classList.add("yes"); }
  else { relTag.textContent = "no opening"; relTag.classList.add("no"); }
  set(".what-changed", memo.whatChanged);
  const comp = node.querySelector(".competitors");
  if (memo.competitors?.length) {
    for (const c of memo.competitors) {
      const span = document.createElement("span");
      span.className = "competitor";
      span.textContent = c;
      comp.appendChild(span);
    }
  } else {
    node.querySelector(".competitors-wrap").classList.add("empty");
  }
  set(".plan", memo.smallestCrediblePlan);
  const cites = node.querySelector(".citations");
  const citeCount = node.querySelector(".cite-count");
  if (memo.citations?.length) {
    const seen = new Set();
    for (const c of memo.citations) {
      const host = citationHost(c.uri);
      if (seen.has(host)) continue;
      seen.add(host);
      const a = document.createElement("a");
      a.className = "cite";
      a.href = c.uri;
      a.target = "_blank";
      a.rel = "noopener";
      a.textContent = host;
      cites.appendChild(a);
    }
    citeCount.textContent = `· ${seen.size} source${seen.size > 1 ? "s" : ""}`;
  } else {
    const span = document.createElement("span");
    span.className = "cite empty";
    span.textContent = "no live citation — verdict capped";
    cites.appendChild(span);
  }

  // ── Stage 3: VC Verdict (culmination, emphasized) ──
  set(".vb-verdict", (VERDICT_LABEL[memo.verdict] ?? memo.verdict).toUpperCase());
  set(".vb-conviction", conviction || "—");
  set(".vb-quote", memo.verdictQuote || memo.thesis);
  set(".vc-thesis", memo.thesis);

  // Wire the three stages: click a head to reveal its details panel.
  const committee = node.querySelector(".committee");
  committee.querySelectorAll(".cstep-head").forEach((head) => {
    const toggle = () => {
      const body = committee.querySelector(`.cstep-body[data-stage="${head.dataset.stage}"]`);
      head.setAttribute("aria-expanded", String(body.classList.toggle("open")));
    };
    head.addEventListener("click", toggle);
    head.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(); }
    });
  });
  // Open the VC Verdict panel by default — it's the culmination.
  committee.querySelector('.cstep-body[data-stage="vc"]').classList.add("open");
  committee.querySelector('.cstep-head[data-stage="vc"]').setAttribute("aria-expanded", "true");

  // Card collapse/expand (revive/remix auto-expanded).
  const cardHead = node.querySelector(".memo-head");
  if (memo.verdict !== "leave_buried") { node.classList.add("open"); cardHead.setAttribute("aria-expanded", "true"); }
  cardHead.addEventListener("click", () => {
    cardHead.setAttribute("aria-expanded", String(node.classList.toggle("open")));
  });

  return node;
}

// Insert in ranked position (verdict class, then score desc).
function insertRanked(memo) {
  const node = renderMemo(memo);
  const before = [...memosEl.children].find((el) => {
    const v = VERDICT_RANK[el.dataset.verdict] - VERDICT_RANK[memo.verdict];
    if (v !== 0) return v > 0;
    return Number(el.dataset.score) < memo.score;
  });
  memosEl.insertBefore(node, before ?? null);
}

function onMemo(memo) {
  repoSteps[memo.repo.name] = stages.length; // fully done
  setChipStage(memo.repo.name, null, { done: true });
  chipFor(memo.repo.name)?.querySelector(".stage").replaceChildren(VERDICT_LABEL[memo.verdict]);
  counts[memo.verdict] = (counts[memo.verdict] || 0) + 1;
  tally[memo.verdict].textContent = counts[memo.verdict];
  summaryEl.hidden = false;
  insertRanked(memo);
  updateLegend();
  tick();
}

function finishUI() {
  if (ticker) clearInterval(ticker);
  barFill.classList.remove("running");
  if (lastCandidateCount === 0) { barFill.style.width = "0%"; return; } // empty state already shown
  barFill.style.width = "100%";
  stageLegend.textContent = "";
  const total = counts.revive + counts.remix + counts.leave_buried;
  activityEl.textContent =
    counts.revive || counts.remix
      ? `Done — ${counts.revive} revive, ${counts.remix} remix, ${counts.leave_buried} leave buried.`
      : `Done — all ${total} should stay buried.`;
}

// No repos cleared the staleness threshold — guide the user to the slider.
function showEmptyState(totalRepos) {
  if (ticker) clearInterval(ticker);
  barFill.classList.remove("running");
  barFill.style.width = "0%";
  stageLegend.textContent = "";
  activityEl.textContent = `No abandoned repos for @${lastUser} at the ${lastMonths}-month threshold.`;
  const suggest = lastMonths <= 1 ? 0 : Math.min(3, lastMonths - 1);
  const div = document.createElement("div");
  div.className = "empty-card";
  div.innerHTML =
    `<p>Scanned <b>${totalRepos}</b> repos — none have been idle for <b>${lastMonths}+ months</b>. ` +
    `They may just be recently paused rather than abandoned.</p>` +
    `<button type="button" class="retry-btn">Lower to ${suggest === 0 ? "any age" : suggest + " months"} &amp; retry ↻</button>`;
  memosEl.appendChild(div);
  div.querySelector(".retry-btn").addEventListener("click", () => {
    monthsInput.value = String(suggest);
    renderMonths();
    start(lastUser);
  });
}

function start(username) {
  reset();
  setBusy(true);
  startTime = Date.now();
  activityEl.textContent = `Fetching @${username}'s repositories…`;
  let done = 0;

  const months = Number(monthsInput.value);
  lastUser = username;
  lastMonths = months;
  const url =
    mode === "mock"
      ? `/api/analyze?mock=1`
      : `/api/analyze?username=${encodeURIComponent(username)}&abandonedAfterMonths=${months}`;
  es = new EventSource(url);

  es.addEventListener("candidates", (e) => {
    const data = JSON.parse(e.data);
    renderCandidates(data);
    if (!data.candidates.length) showEmptyState(data.totalRepos);
  });
  es.addEventListener("progress", (e) => onProgress(JSON.parse(e.data)));
  es.addEventListener("memo", (e) => { done++; onMemo(JSON.parse(e.data)); });

  es.addEventListener("error", (e) => {
    if (!e.data) return; // transport error handled by onerror
    const data = JSON.parse(e.data);
    if (data.repo) {
      const chip = chipFor(data.repo);
      if (chip) { chip.className = "chip failed"; chip.querySelector(".stage").textContent = "failed"; }
    }
    if (data.fatal) { showError(data.error); finish(); }
  });

  es.addEventListener("done", () => { finishUI(); finish(); });

  es.onerror = () => {
    if (es.readyState === EventSource.CLOSED && !done) {
      showError("Connection lost. Is the server running?");
    }
    finish();
  };
}

function showError(msg) {
  const div = document.createElement("div");
  div.className = "error-card";
  div.textContent = `Error: ${msg}`;
  memosEl.prepend(div);
}

function finish() {
  setBusy(false);
  if (es) es.close();
  if (ticker) clearInterval(ticker);
}

function renderMonths() {
  const n = Number(monthsInput.value);
  monthsVal.textContent = n === 0 ? "any age" : `${n} month${n === 1 ? "" : "s"}`;
}
monthsInput.addEventListener("input", renderMonths);
renderMonths();

// Live / Mock data-source toggle.
let mode = "live";
function setMode(m) {
  mode = m;
  modeToggle.querySelectorAll("button").forEach((b) => b.classList.toggle("active", b.dataset.mode === m));
  const locked = m === "mock";
  input.disabled = locked;
  monthsInput.disabled = locked;
  if (locked) {
    input.value = "michi883";
    monthsInput.value = "2";
    renderMonths();
    modeNote.textContent = "Cached @michi883 run — instant, real citations, no API calls.";
  } else {
    modeNote.textContent = "";
  }
}
modeToggle.addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-mode]");
  if (btn) setMode(btn.dataset.mode);
});

form.addEventListener("submit", (e) => {
  e.preventDefault();
  const username = mode === "mock" ? "michi883" : input.value.trim().replace(/^@/, "");
  if (username) start(username);
});

// Auto-run from URL: ?run=<user>[&months=N] — handy for sharing/demo links.
const params = new URLSearchParams(location.search);
const runUser = params.get("run");
if (params.get("mock") === "1") {
  setMode("mock");
  start("michi883");
} else if (runUser) {
  input.value = runUser;
  if (params.get("months") !== null) { monthsInput.value = params.get("months"); renderMonths(); }
  start(runUser.replace(/^@/, ""));
}

// Demo mode (?demo=1 finished view, ?demo=progress mid-analysis view) renders
// representative output without hitting the backend. Handy for UI iteration.
const demoMode = new URLSearchParams(location.search).get("demo");
if (demoMode === "progress") {
  reset();
  renderCandidates({
    concurrency: 3, stages,
    candidates: [{ name: "disque" }, { name: "neural-redis" }, { name: "hping" }, { name: "sds" }, { name: "kilo" }, { name: "smallchat" }],
  });
  onMemo({
    repo: { name: "sds", url: "#" }, verdict: "leave_buried", score: 35,
    stall: { category: "finished_purpose" }, opportunityStillRelevant: false,
    unicornTake: "Battle-tested library, but frozen and legacy-locked.",
    gtmTake: "C still lacks native dynamic strings, but the niche is settled.",
    competitors: ["vendored sds", "glib GString"], conviction: "medium",
    verdictQuote: "Revival effort outweighs the opportunity.",
    thesis: "A frozen, mature library still useful as a vendored dependency.",
    whyFailed: "Reached a finished state; active work moved into the Redis codebase.",
    whatChanged: "C23 still lacks native dynamic strings, but the code is legacy-locked.",
    smallestCrediblePlan: "Build a clean 'SDS3' fixing the masquerading-pointer API as a weekend project.",
    risks: ["C devs prefer vendoring mature single-file libs."],
    citations: [{ title: "libhunt.com", uri: "https://libhunt.com" }],
  });
  onProgress({ repo: "disque", stage: "synthesize" });
  onProgress({ repo: "neural-redis", stage: "market" });
  onProgress({ repo: "hping", stage: "diagnose" });
  activityEl.textContent = "neural-redis — searching the web…";
}
if (demoMode && demoMode !== "progress") {
  reset();
  renderCandidates({
    concurrency: 3, stages,
    candidates: [{ name: "voicepad" }, { name: "disque" }, { name: "hping" }],
  });
  const samples = [
    {
      repo: { name: "voicepad", url: "#" }, verdict: "revive", score: 88,
      stall: { category: "blocked_hard_problem" }, opportunityStillRelevant: true,
      unicornTake: "Solid private-first concept, previously blocked by transcription accuracy.",
      gtmTake: "Whisper made accurate, fully-local transcription a non-issue.",
      competitors: ["Otter", "cloud notes apps"], conviction: "high",
      verdictQuote: "Two years ago this needed a custom STT stack; today it's a single whisper.cpp call.",
      thesis: "Whisper solved the core blocker — accurate local transcription — making a fully private voice-memo tool viable today.",
      whyFailed: "Stalled in 2020: on-device speech-to-text was too inaccurate, and cloud STT broke the project's privacy premise.",
      whatChanged: "Whisper (2022, MIT) reaches near-human accuracy and whisper.cpp runs locally on a laptop CPU — no cloud. No dominant product owns the private, hackable niche.",
      smallestCrediblePlan: "Wrap whisper.cpp in a tiny local web server that accepts phone-browser audio, transcribes offline, and appends to a markdown file.",
      risks: ["Niche may be too small to sustain attention.", "whisper.cpp setup friction on some platforms."],
      citations: [{ title: "openai/whisper", uri: "https://github.com/openai/whisper" }, { title: "whisper.cpp", uri: "https://github.com/ggerganov/whisper.cpp" }],
    },
    {
      repo: { name: "disque", url: "#" }, verdict: "leave_buried", score: 10,
      stall: { category: "superseded" }, opportunityStillRelevant: false,
      unicornTake: "Elegant design, but its purpose was absorbed upstream.",
      gtmTake: "Redis Streams and NATS closed the gap entirely.",
      competitors: ["Redis Streams", "NATS JetStream", "BullMQ"], conviction: "high",
      verdictQuote: "The original obstacle still exists: Redis already does this natively.",
      thesis: "Disque's concepts were absorbed into Redis Streams, leaving the standalone broker redundant.",
      whyFailed: "An experiment by Redis's creator; once proven, the ideas were folded into Redis 5.0 as Streams.",
      whatChanged: "Nothing reopens it: the ecosystem matured around Redis/Valkey Streams, NATS JetStream, and BullMQ.",
      smallestCrediblePlan: "To change this verdict, the market would need to abandon natively-integrated queues for bespoke C brokers — exceedingly unlikely.",
      risks: ["Competes with universally adopted Redis Streams and NATS.", "Zero developer demand for a fringe standalone broker."],
      citations: [{ title: "antirez.com", uri: "https://antirez.com" }, { title: "redis.io", uri: "https://redis.io" }],
    },
    {
      repo: { name: "hping", url: "#" }, verdict: "leave_buried", score: 15,
      stall: { category: "finished_purpose" }, opportunityStillRelevant: false,
      unicornTake: "Mature, complete tool that fully met its original goal.",
      gtmTake: "No meaningful market shift; the protocols are unchanged.",
      competitors: ["Scapy", "nmap"], conviction: "medium",
      verdictQuote: "No meaningful market shift detected.",
      thesis: "A finished, feature-complete network tool; nothing material has changed to justify reviving it.",
      whyFailed: "Reached a finished state as a reliable packet-crafting utility for core network protocols.",
      whatChanged: "Underlying protocols are unchanged; Homebrew disabled the formula in 2024 due to upstream inactivity.",
      smallestCrediblePlan: "A new vulnerability class needing novel raw packet injection would be required to justify reviving upstream.",
      risks: ["Scapy covers programmatic packet crafting.", "Zero commercial return on maintenance."],
      citations: [{ title: "sourceforge.net", uri: "https://sourceforge.net" }],
    },
  ];
  samples.forEach((m) => onMemo(m));
  finishUI();
}
