// Controlled calibration of the SYNTHESIS stage only. We feed hand-crafted
// diagnosis + market inputs to isolate whether the prompt CAN reach revive/remix.
// No live search here — inputs are fixed so the test is about the verdict logic.
import "dotenv/config";
import { synthesizeMemo } from "../src/gemini/synthesize.js";

const cite = (title, uri) => ({ title, uri });

const cases = [
  {
    label: "IDEAL REVIVE (blocker gone + cited + unsaturated niche)",
    evidence: {
      name: "voicepad",
      url: "https://github.com/example/voicepad",
      description: "Self-hosted, private, hackable personal voice-memo transcriber. Local only.",
      ageMonths: 60,
    },
    diagnosis: {
      primaryReason:
        "Stalled in 2020: on-device speech-to-text was too inaccurate to be usable, and cloud STT (Google/AWS) was expensive and sent private audio off-device, defeating the project's whole privacy premise.",
      category: "blocked_hard_problem",
      confidence: 0.9,
    },
    market: {
      grounded: true,
      reasonStillApplies: false,
      citations: [
        cite("openai/whisper — robust open speech recognition", "https://github.com/openai/whisper"),
        cite("whisper.cpp — runs locally on CPU", "https://github.com/ggerganov/whisper.cpp"),
      ],
      text:
        "The single blocker (no accurate, private, local speech-to-text) is gone: OpenAI Whisper (2022, MIT, free) reaches near-human accuracy and whisper.cpp runs it locally on a laptop CPU with no cloud. Searches show NO dominant product in the specific niche of a private, self-hosted, developer-hackable personal voice-memo tool — commercial options (Otter, cloud notes apps) are SaaS that upload audio, which is the exact thing this project's users reject. Privacy concern about audio uploads has only grown. The original stall reason no longer applies.",
    },
  },
  {
    label: "CONTROL BURY (blocker gone BUT space saturated by funded incumbents)",
    evidence: {
      name: "paperfinder",
      url: "https://github.com/example/paperfinder",
      description: "TF-IDF academic paper recommender.",
      ageMonths: 54,
    },
    diagnosis: {
      primaryReason: "TF-IDF relevance was weak; modern embeddings didn't exist yet.",
      category: "superseded",
      confidence: 0.85,
    },
    market: {
      grounded: true,
      reasonStillApplies: true,
      citations: [cite("Elicit raises $22M Series A", "https://example.com/elicit-funding")],
      text:
        "Embeddings remove the original technical hurdle, BUT the space is now dominated by heavily funded incumbents (Elicit $22M Series A, Undermind, Semantic Scholar). No defensible opening for a generic clone.",
    },
  },
];

for (const c of cases) {
  const memo = await synthesizeMemo(c.evidence, c.diagnosis, c.market);
  console.log(`\n${"═".repeat(60)}\n${c.label}`);
  console.log(`  VERDICT: ${memo.verdict.toUpperCase()}  (score ${memo.score})`);
  console.log(`  Thesis: ${memo.thesis}`);
  console.log(`  Smallest plan: ${memo.smallestCrediblePlan}`);
  if (memo._downgraded) console.log(`  [guardrail] ${memo._downgraded}`);
}
