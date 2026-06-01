// Stage 2 — Per-candidate evidence gathering (GitHub REST).
// Pulls README, top-level file tree, and manifest files so a downstream LLM
// can infer what the project was and how complete it got.

const GITHUB_REST = "https://api.github.com";

// Manifests we recognize, in rough priority order. Their presence tells us the
// ecosystem; their contents hint at scope/completeness.
const MANIFEST_FILES = [
  "package.json",
  "requirements.txt",
  "pyproject.toml",
  "go.mod",
  "Cargo.toml",
  "pom.xml",
  "build.gradle",
  "Gemfile",
  "composer.json",
  "Makefile",
  "Dockerfile",
];

const MAX_README_CHARS = 8000; // keep token cost bounded

async function gh(path, token, { raw = false } = {}) {
  const res = await fetch(`${GITHUB_REST}${path}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: raw ? "application/vnd.github.raw+json" : "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
    },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GitHub REST ${res.status} on ${path}: ${await res.text()}`);
  return raw ? res.text() : res.json();
}

function ownerRepoFromUrl(url) {
  // https://github.com/<owner>/<repo>
  const [owner, repo] = new URL(url).pathname.replace(/^\//, "").split("/");
  return { owner, repo };
}

async function fetchReadme(owner, repo, token) {
  const text = await gh(`/repos/${owner}/${repo}/readme`, token, { raw: true });
  if (!text) return null;
  return text.length > MAX_README_CHARS
    ? text.slice(0, MAX_README_CHARS) + "\n…(truncated)"
    : text;
}

async function fetchTopLevelTree(owner, repo, token) {
  const contents = await gh(`/repos/${owner}/${repo}/contents`, token);
  if (!Array.isArray(contents)) return [];
  return contents.map((e) => ({ name: e.name, type: e.type, size: e.size }));
}

async function fetchManifests(owner, repo, tree, token) {
  const present = tree.filter((e) => e.type === "file" && MANIFEST_FILES.includes(e.name));
  const manifests = {};
  for (const file of present) {
    const text = await gh(`/repos/${owner}/${repo}/contents/${file.name}`, token, { raw: true });
    if (text) manifests[file.name] = text.slice(0, 4000);
  }
  return manifests;
}

/**
 * Gather evidence for a single candidate repo.
 * @returns candidate enriched with { readme, fileTree, manifests }.
 */
export async function gatherEvidence(candidate, token) {
  const { owner, repo } = ownerRepoFromUrl(candidate.url);
  const fileTree = await fetchTopLevelTree(owner, repo, token);
  const [readme, manifests] = await Promise.all([
    fetchReadme(owner, repo, token),
    fetchManifests(owner, repo, fileTree, token),
  ]);
  return { ...candidate, readme, fileTree, manifests };
}
