import { AgentState } from "../state.js";

const LINEAR_API_URL = "https://api.linear.app/graphql";

const query = `
  query GetIssue($id: String!) {
    issue(id: $id) {
      id
      title
      description
      url
      branchName
    }
  }
`;

export async function fetchLinearIssue(state: AgentState): Promise<AgentState> {
  console.log(`Fetching Linear issue ${state.linearIssueId}`);

  try {
    const apiKey = process.env.LINEAR_API_KEY;
    if (!apiKey) throw new Error("LINEAR_API_KEY is not set");

    const response = await fetch(LINEAR_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: apiKey,
      },
      body: JSON.stringify({ query, variables: { id: state.linearIssueId } }),
    });

    if (!response.ok) {
      throw new Error(`Linear API error: ${response.statusText}`);
    }

    const data = (await response.json()) as {
      data?: {
        issue?: {
          id: string;
          title: string;
          description: string;
          url: string;
          branchName: string;
        };
      };
      errors?: Array<{ message: string }>;
    };

    if (data.errors?.length) {
      throw new Error(`Linear GraphQL error: ${data.errors[0].message}`);
    }

    const issue = data.data?.issue;
    if (!issue) throw new Error(`Issue ${state.linearIssueId} not found`);

    console.log(`Fetched: ${issue.title}`);
    console.log(`Branch name: ${issue.branchName}`);

    return {
      ...state,
      linearIssueTitle: issue.title,
      linearIssueDescription: issue.description ?? "",
      linearIssueUrl: issue.url,
      linearBranchName: issue.branchName,
    };
  } catch (err) {
    return {
      ...state,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
