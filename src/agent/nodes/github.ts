import { Octokit } from "@octokit/rest";
import { AgentState } from "../state.js";

export async function createPullRequest(
  state: AgentState,
): Promise<AgentState> {
  console.log(`Opening PR for branch ${state.branchName}`);

  try {
    const token = process.env.GITHUB_TOKEN;
    if (!token) throw new Error("GITHUB_TOKEN is not set");

    const githubRepo = process.env.GITHUB_REPO;
    if (!githubRepo) throw new Error("GITHUB_REPO is not set");

    const [owner, repo] = githubRepo.split("/");
    if (!owner || !repo)
      throw new Error(`GITHUB_REPO must be in "owner/repo" format`);

    const octokit = new Octokit({ auth: token });

    const { data: pr } = await octokit.pulls.create({
      owner,
      repo,
      title: state.linearIssueTitle,
      body: `Closes: ${state.linearIssueUrl}\n\n${state.linearIssueDescription}`,
      head: state.branchName!,
      base: "main",
      draft: true,
    });

    console.log(`PR created: ${pr.html_url}`);
    return { ...state, prUrl: pr.html_url, prNumber: pr.number };
  } catch (err) {
    return {
      ...state,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
