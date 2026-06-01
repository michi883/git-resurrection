// Loads versioned prompt templates from /prompts and fills {{placeholders}}.
// Prompts live as files (CLAUDE.md §10) so they can be iterated without code changes.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const PROMPTS_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "prompts");

const cache = new Map();

function load(name) {
  if (!cache.has(name)) {
    cache.set(name, readFileSync(join(PROMPTS_DIR, name), "utf8"));
  }
  return cache.get(name);
}

/** Fill {{key}} placeholders; missing keys render as empty string. */
export function renderPrompt(name, vars = {}) {
  return load(name).replace(/\{\{(\w+)\}\}/g, (_, key) =>
    vars[key] == null ? "" : String(vars[key])
  );
}
