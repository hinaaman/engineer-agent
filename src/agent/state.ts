export interface ReviewComment {
  id: number;
  body: string;
  path: string | null;
  line: number | null;
  user: string;
}

export interface AgentState {
  linearIssueId: string;
  linearIssueTitle: string;
  linearIssueDescription: string;
  linearIssueUrl: string;
  branchName: string | null;
  prUrl: string | null;
  prNumber: number | null;
  error: string | null;
  reviewIteration: number;
  reviewComments: ReviewComment[];
  reviewComplete: boolean;
  slackMessageTs: string | null;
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
    reviewIteration: 0,
    reviewComments: [],
    reviewComplete: false,
    slackMessageTs: null,
  };
}
