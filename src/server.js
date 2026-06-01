// Local + Cloud Run server. Serves the static frontend and streams analysis
// results over SSE using the same runPipeline generator the CLI uses.

import "dotenv/config";
import express from "express";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { runPipeline } from "./pipeline.js";
import { mockPipeline, fixtureExists } from "./mock.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 8080;

const app = express();
app.use(express.static(join(__dirname, "..", "public")));

/**
 * SSE analysis stream.
 *   GET /api/analyze?username=<login>
 * Emits named events: candidates, memo, error, done.
 */
app.get("/api/analyze", async (req, res) => {
  const mock = req.query.mock === "1";
  const username = String(req.query.username || "").trim();
  const token = process.env.GITHUB_TOKEN;

  if (!mock && !username) {
    res.status(400).json({ error: "username query param required" });
    return;
  }
  if (!mock && !token) {
    res.status(500).json({ error: "server missing GITHUB_TOKEN" });
    return;
  }
  if (mock && !fixtureExists()) {
    res.status(503).json({ error: "no fixture captured — run: node scripts/capture-fixture.mjs" });
    return;
  }

  // Tunable filter overrides from the client (e.g. the staleness slider).
  const overrides = {};
  const months = Number(req.query.abandonedAfterMonths);
  if (Number.isFinite(months) && months >= 0) overrides.abandonedAfterMonths = months;

  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no", // disable proxy buffering (Cloud Run/nginx)
  });
  res.flushHeaders?.();

  const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  // Heartbeat so intermediaries don't drop the long-lived connection.
  const heartbeat = setInterval(() => res.write(": ping\n\n"), 15000);

  let closed = false;
  req.on("close", () => {
    closed = true;
    clearInterval(heartbeat);
  });

  try {
    const source = mock ? mockPipeline() : runPipeline(username, token, overrides);
    for await (const ev of source) {
      if (closed) break;
      if (ev.type === "candidates") {
        send("candidates", {
          totalRepos: ev.totalRepos,
          concurrency: ev.concurrency,
          stages: ev.stages,
          candidates: ev.candidates.map((c) => ({
            name: c.name,
            url: c.url,
            description: c.description,
            stars: c.stars,
            primaryLanguage: c.primaryLanguage,
            ageMonths: Math.round(c.ageMonths),
          })),
        });
      } else if (ev.type === "progress") {
        send("progress", { repo: ev.repo, stage: ev.stage });
      } else if (ev.type === "memo") {
        send("memo", ev.memo);
      } else if (ev.type === "error") {
        send("error", { repo: ev.repo, error: ev.error });
      }
    }
    if (!closed) send("done", { ok: true });
  } catch (err) {
    if (!closed) send("error", { fatal: true, error: err.message });
  } finally {
    clearInterval(heartbeat);
    if (!closed) res.end();
  }
});

app.get("/healthz", (_req, res) => res.json({ ok: true }));

app.listen(PORT, () => {
  console.log(`Git Resurrection server on http://localhost:${PORT}`);
});
