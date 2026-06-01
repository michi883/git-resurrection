// Thin wrapper around @google/genai. All Gemini access goes through here so
// model IDs, JSON handling, and the (version-sensitive) grounding/citation
// surface live in exactly one place.

import { GoogleGenAI } from "@google/genai";
import { config } from "../../config.js";

let _ai;
function ai() {
  if (!_ai) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) throw new Error("GEMINI_API_KEY is required (server-side only).");
    _ai = new GoogleGenAI({ apiKey });
  }
  return _ai;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Retry a Gemini call on transient 429 (per-minute throttle) with exponential
 * backoff. A persistent 429 (daily/feature cap) will exhaust retries and rethrow
 * a clear message — that's a billing/quota issue, not something backoff can fix.
 */
async function withRetry(fn, { tries = 4, baseMs = 8000 } = {}) {
  const RETRYABLE = new Set([429, 503]); // quota throttle, transient overload
  let lastErr;
  for (let i = 0; i < tries; i++) {
    try {
      return await fn();
    } catch (err) {
      if (!RETRYABLE.has(err?.status)) throw err;
      lastErr = err;
      if (i < tries - 1) {
        const wait = baseMs * 2 ** i;
        console.error(`  [gemini] ${err.status}; backing off ${wait / 1000}s (retry ${i + 1}/${tries - 1})`);
        await sleep(wait);
      }
    }
  }
  throw new Error(
    `Gemini quota exhausted (429) after ${tries} attempts. Free-tier requests-per-minute ` +
      `and Google Search grounding have low limits — enable billing on the API key or slow the pipeline. ` +
      `Original: ${lastErr?.message ?? lastErr}`
  );
}

/**
 * Structured generation with a JSON response schema. Use for stages where we
 * want clean, parseable output and do NOT need live search.
 */
export async function generateJson({ model = config.models.flash, prompt, schema, systemInstruction }) {
  const res = await withRetry(() =>
    ai().models.generateContent({
      model,
      contents: prompt,
      config: {
        ...(systemInstruction ? { systemInstruction } : {}),
        responseMimeType: "application/json",
        ...(schema ? { responseSchema: schema } : {}),
      },
    })
  );
  return JSON.parse(res.text);
}

/**
 * Grounded generation with Google Search. Returns the free-text answer plus
 * deduped citations extracted from groundingMetadata. This is the live-evidence
 * engine behind Stage 4.
 *
 * Citation access path verified against ai.google.dev on 2026-06-01:
 *   candidates[0].groundingMetadata.groundingChunks[i].web.{uri,title}
 */
export async function generateGrounded({ model = config.models.flash, prompt, systemInstruction }) {
  const res = await withRetry(() =>
    ai().models.generateContent({
      model,
      contents: prompt,
      config: {
        ...(systemInstruction ? { systemInstruction } : {}),
        tools: [{ googleSearch: {} }],
      },
    })
  );
  return { text: res.text, citations: extractCitations(res) };
}

/** Pull deduped {title, uri} citations out of a grounded response. */
export function extractCitations(res) {
  const chunks = res?.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  const seen = new Set();
  const citations = [];
  for (const c of chunks) {
    const uri = c?.web?.uri;
    if (!uri || seen.has(uri)) continue;
    seen.add(uri);
    citations.push({ title: c.web.title ?? uri, uri });
  }
  return citations;
}
