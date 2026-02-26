import "dotenv/config";

const apiKey = process.env.LINEAR_API_KEY;
const agentUserId = process.env.LINEAR_AGENT_USER_ID;

if (!apiKey) { console.error("LINEAR_API_KEY env var is not set"); process.exit(1); }
if (!agentUserId) { console.error("LINEAR_AGENT_USER_ID env var is not set"); process.exit(1); }

const query = `
  query GetAssignedIssues($userId: ID!) {
    issues(
      filter: { assignee: { id: { eq: $userId } } }
      first: 3
      orderBy: updatedAt
    ) {
      nodes {
        id
        title
        description
        url
        state { name }
      }
    }
  }
`;

try {
  const res = await fetch("https://api.linear.app/graphql", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: apiKey },
    body: JSON.stringify({ query, variables: { userId: agentUserId } }),
  });

  if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);

  const data = (await res.json()) as {
    data?: { issues?: { nodes: Array<{ id: string; title: string; url: string; state: { name: string } }> } };
    errors?: Array<{ message: string }>;
  };

  if (data.errors?.length) throw new Error(data.errors.map((e) => e.message).join(", "));

  const issues = data.data?.issues?.nodes ?? [];

  if (issues.length === 0) {
    console.warn("No issues assigned to agent user — this is fine, just assign one to test");
  } else {
    for (const issue of issues) {
      console.log(`[${issue.state.name}] ${issue.id}: ${issue.title}`);
    }
  }

  console.log("✅ Linear is working");
} catch (err) {
  console.error("Linear error:", err instanceof Error ? err.message : err);
  process.exit(1);
}
