export interface AgentState {
  linearIssueId: string;
  linearIssueTitle: string;
  linearIssueDescription: string;
  linearIssueUrl: string;
  branchName: string | null;
  prUrl: string | null;
  prNumber: number | null;
  error: string | null;
}

export function initialState(issueId: string): AgentState {
  return {
    linearIssueId: issueId,
    linearIssueTitle: "",
    linearIssueDescription: "",
    linearIssueUrl: "",
    branchName: null,
    prUrl: null,
    prNumber: null,
    error: null,
  };
}
