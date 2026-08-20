import { Octokit } from '@octokit/rest';
import { graphql } from '@octokit/graphql';

export function makeOctokit(token) {
  return new Octokit({ auth: token });
}

export function makeGraphql(token) {
  return graphql.defaults({
    headers: { authorization: `token ${token}` },
  });
}

export async function getAuthenticatedUser(token) {
  const octokit = makeOctokit(token);
  const { data } = await octokit.rest.users.getAuthenticated();
  return data;
}

export async function getAssignedIssues(token, owner, repo, login) {
  return fetchIssues(token, owner, repo, { assignee: login });
}

export async function getAllOpenIssues(token, owner, repo) {
  return fetchIssues(token, owner, repo, {});
}

async function fetchIssues(token, owner, repo, extra) {
  const octokit = makeOctokit(token);
  const issues = [];
  let page = 1;
  while (true) {
    const { data } = await octokit.rest.issues.listForRepo({
      owner,
      repo,
      state: 'open',
      per_page: 100,
      page,
      ...extra,
    });
    issues.push(...data.filter(i => !i.pull_request));
    if (data.length < 100) break;
    page++;
  }
  return issues;
}

// ── GraphQL: list + fetch projects ────────────────────────────────────────

const LIST_PROJECTS_USER_QUERY = `
  query($login: String!) {
    user(login: $login) {
      projectsV2(first: 30) {
        nodes { id number title }
      }
    }
  }
`;

const LIST_PROJECTS_ORG_QUERY = `
  query($login: String!) {
    organization(login: $login) {
      projectsV2(first: 30) {
        nodes { id number title }
      }
    }
  }
`;

const PROJECT_FIELDS_BY_ID_QUERY = `
  query($id: ID!) {
    node(id: $id) {
      ... on ProjectV2 {
        id
        number
        title
        fields(first: 50) {
          nodes {
            ... on ProjectV2Field {
              id
              name
              dataType
            }
          }
        }
      }
    }
  }
`;

/**
 * List all accessible ProjectsV2 for `owner` (user or org).
 * Returns [] if the token lacks project scope — caller should warn about that.
 */
export async function listProjects(gql, owner) {
  // Try as user first (personal accounts), fall through to org
  try {
    const data = await gql(LIST_PROJECTS_USER_QUERY, { login: owner });
    const nodes = data.user?.projectsV2?.nodes;
    if (nodes) return nodes; // even if empty — owner is a user
  } catch {
    // Not a user (or partial error) — try org
  }

  try {
    const data = await gql(LIST_PROJECTS_ORG_QUERY, { login: owner });
    return data.organization?.projectsV2?.nodes ?? [];
  } catch (err) {
    const hint = err.message?.includes('organization')
      ? `"${owner}" is not a known user or organization.`
      : `GraphQL error: ${err.message}`;
    throw new Error(
      `Could not list projects for "${owner}".\n` +
      `${hint}\n` +
      `Make sure your token has the "project" or "read:project" scope.`
    );
  }
}

/** Fetch a single project (with its fields) by its GraphQL node ID. */
export async function getProjectFieldsById(gql, projectId) {
  const data = await gql(PROJECT_FIELDS_BY_ID_QUERY, { id: projectId });
  const project = data.node;
  if (!project) throw new Error(`Project not accessible (id: ${projectId}). Check token scopes.`);
  return project;
}

// ── GraphQL: find project item for an issue ────────────────────────────────

const ITEMS_QUERY = `
  query($projectId: ID!, $after: String) {
    node(id: $projectId) {
      ... on ProjectV2 {
        items(first: 100, after: $after) {
          pageInfo { hasNextPage endCursor }
          nodes {
            id
            fieldValues(first: 20) {
              nodes {
                ... on ProjectV2ItemFieldNumberValue {
                  number
                  field {
                    ... on ProjectV2Field { id name }
                  }
                }
              }
            }
            content {
              ... on Issue { number }
            }
          }
        }
      }
    }
  }
`;

export async function findProjectItem(gql, projectId, issueNumber, fieldId) {
  let after = null;

  while (true) {
    const data = await gql(ITEMS_QUERY, { projectId, after });
    const page = data.node?.items;
    if (!page) throw new Error('Could not read project items. Check your token scopes.');

    for (const item of page.nodes) {
      if (item.content?.number !== issueNumber) continue;

      const fieldValue = item.fieldValues.nodes.find(
        v => v.field?.id === fieldId
      );
      const currentValue = fieldValue?.number ?? 0;
      return { itemId: item.id, currentValue };
    }

    if (!page.pageInfo.hasNextPage) break;
    after = page.pageInfo.endCursor;
  }

  return null; // issue not in project
}

// ── GraphQL: update field value ────────────────────────────────────────────

const UPDATE_MUTATION = `
  mutation($projectId: ID!, $itemId: ID!, $fieldId: ID!, $value: Float!) {
    updateProjectV2ItemFieldValue(input: {
      projectId: $projectId
      itemId: $itemId
      fieldId: $fieldId
      value: { number: $value }
    }) {
      projectV2Item { id }
    }
  }
`;

export async function updateTimeField(gql, projectId, itemId, fieldId, value) {
  await gql(UPDATE_MUTATION, { projectId, itemId, fieldId, value });
}

// ── REST: issues, labels, branches, PRs ───────────────────────────────────

export async function fetchIssuesForUI(token, owner, repo, extra = {}) {
  const octokit = makeOctokit(token);
  const issues = [];
  let page = 1;
  while (true) {
    const { data } = await octokit.rest.issues.listForRepo({
      owner, repo, state: 'open', per_page: 100, page, ...extra,
    });
    issues.push(...data
      .filter(i => !i.pull_request)
      .map(i => ({
        number: i.number,
        title: i.title,
        labels: i.labels.map(l => ({ name: l.name, color: l.color })),
        assignees: i.assignees.map(a => a.login),
      }))
    );
    if (data.length < 100) break;
    page++;
  }
  return issues;
}

export async function listLabels(token, owner, repo) {
  const octokit = makeOctokit(token);
  const { data } = await octokit.rest.issues.listLabelsForRepo({ owner, repo, per_page: 100 });
  return data.map(l => ({ name: l.name, color: l.color }));
}

export async function listBranches(token, owner, repo) {
  const octokit = makeOctokit(token);
  const branches = [];
  let page = 1;
  while (true) {
    const { data } = await octokit.rest.repos.listBranches({ owner, repo, per_page: 100, page });
    branches.push(...data.map(b => b.name));
    if (data.length < 100) break;
    page++;
  }
  return branches;
}

export async function listOpenPRs(token, owner, repo) {
  const octokit = makeOctokit(token);
  const { data } = await octokit.rest.pulls.list({ owner, repo, state: 'open', per_page: 50 });
  return data.map(pr => ({
    number: pr.number,
    title: pr.title,
    head: pr.head.ref,
    base: pr.base.ref,
    author: pr.user?.login,
    draft: pr.draft,
    url: pr.html_url,
  }));
}

export async function createIssue(token, owner, repo, { title, body, labels, assignees }) {
  const octokit = makeOctokit(token);
  const params = { owner, repo, title };
  if (body) params.body = body;
  if (labels?.length) params.labels = labels;
  if (assignees?.length) params.assignees = assignees;
  const { data } = await octokit.rest.issues.create(params);
  return { number: data.number, title: data.title, url: data.html_url };
}

export async function createPullRequest(token, owner, repo, { title, body, head, base, draft }) {
  const octokit = makeOctokit(token);
  const params = { owner, repo, title, head, base, draft: !!draft };
  if (body) params.body = body;
  const { data } = await octokit.rest.pulls.create(params);
  return { number: data.number, title: data.title, url: data.html_url };
}
