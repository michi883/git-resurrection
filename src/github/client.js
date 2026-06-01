// Stage 0 — Resolve user & fetch repos via the GitHub GraphQL API.
// One query returns everything Stage 1 needs to score candidates cheaply.

const GITHUB_GRAPHQL = "https://api.github.com/graphql";

const REPOS_QUERY = `
query UserRepos($login: String!, $cursor: String) {
  user(login: $login) {
    login
    repositories(
      first: 100
      after: $cursor
      ownerAffiliations: [OWNER]
      orderBy: { field: PUSHED_AT, direction: DESC }
    ) {
      pageInfo { hasNextPage endCursor }
      nodes {
        name
        description
        url
        pushedAt
        createdAt
        stargazerCount
        forkCount
        diskUsage
        isArchived
        isFork
        primaryLanguage { name }
        repositoryTopics(first: 10) { nodes { topic { name } } }
      }
    }
  }
}`;

/**
 * Fetch all of a user's owned repositories (paginated).
 * @param {string} login - GitHub username.
 * @param {string} token - GITHUB_TOKEN (server-side only).
 * @returns {Promise<Array>} normalized repo objects.
 */
export async function fetchUserRepos(login, token) {
  if (!token) throw new Error("GITHUB_TOKEN is required (server-side only).");

  const repos = [];
  let cursor = null;

  do {
    const res = await fetch(GITHUB_GRAPHQL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        query: REPOS_QUERY,
        variables: { login, cursor },
      }),
    });

    if (!res.ok) {
      throw new Error(`GitHub GraphQL HTTP ${res.status}: ${await res.text()}`);
    }

    const json = await res.json();
    if (json.errors) {
      throw new Error(`GitHub GraphQL error: ${JSON.stringify(json.errors)}`);
    }

    const user = json.data?.user;
    if (!user) throw new Error(`GitHub user not found: ${login}`);

    const conn = user.repositories;
    for (const node of conn.nodes) {
      repos.push(normalizeRepo(node));
    }
    cursor = conn.pageInfo.hasNextPage ? conn.pageInfo.endCursor : null;
  } while (cursor);

  return repos;
}

function normalizeRepo(node) {
  return {
    name: node.name,
    description: node.description ?? "",
    url: node.url,
    pushedAt: node.pushedAt,
    createdAt: node.createdAt,
    stars: node.stargazerCount,
    forks: node.forkCount,
    diskUsageKb: node.diskUsage ?? 0,
    isArchived: node.isArchived,
    isFork: node.isFork,
    primaryLanguage: node.primaryLanguage?.name ?? null,
    topics: (node.repositoryTopics?.nodes ?? []).map((t) => t.topic.name),
  };
}
