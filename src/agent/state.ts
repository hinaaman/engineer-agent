export interface ReviewComment {
  id: number;
  body: string;
  path: string | null;
  line: number | null;
  user: string;
}

export interface AgentState {
  // Issue info
  linearIssueId: string;
  linearIssueTitle: string;
  linearIssueDescription: string;
  linearIssueUrl: string;
  linearBranchName: string; // Branch name suggested by Linear

  // Codebase (supports parallel workers with different paths)
  codebasePath: string;

  // Git/PR info
  branchName: string | null;
  prUrl: string | null;
  prNumber: number | null;

  // Status
  error: string | null;
  reviewIteration: number;
  reviewComments: ReviewComment[];
  reviewComplete: boolean;
  slackMessageTs: string | null;
}

/**
 * Create initial state for an issue.
 * @param issueId - The Linear issue ID
 * @param codebasePath - Path to the codebase (worktree path for parallel workers)
 */
export function initialState(
  issueId: string,
  codebasePath?: string,
): AgentState {
  return {
    linearIssueId: issueId,
    linearIssueTitle: "",
    linearIssueDescription: "",
    linearIssueUrl: "",
    linearBranchName: "",
    codebasePath: codebasePath ?? process.env.CODEBASE_PATH ?? "",
    branchName: null,
    prUrl: null,
    prNumber: null,
    error: null,
    reviewIteration: 0,
    reviewComments: [],
    reviewComplete: false,
    slackMessageTs: null,
  };
}
