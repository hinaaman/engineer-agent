import { Annotation, StateGraph, END, START } from "@langchain/langgraph";
import { AgentState, ReviewComment, initialState } from "./state.js";
import { fetchLinearIssue } from "./nodes/linear.js";
import { runClaude } from "./nodes/claude-coder.js";
import { createPullRequest } from "./nodes/github.js";
import { notifySlack } from "./nodes/slack.js";

const StateAnnotation = Annotation.Root({
  // Issue info
  linearIssueId: Annotation<string>({
    reducer: (_prev, next) => next,
    default: () => "",
  }),
  linearIssueTitle: Annotation<string>({
    reducer: (_prev, next) => next,
    default: () => "",
  }),
  linearIssueDescription: Annotation<string>({
    reducer: (_prev, next) => next,
    default: () => "",
  }),
  linearIssueUrl: Annotation<string>({
    reducer: (_prev, next) => next,
    default: () => "",
  }),
  linearBranchName: Annotation<string>({
    reducer: (_prev, next) => next,
    default: () => "",
  }),

  // Codebase path (supports parallel workers)
  codebasePath: Annotation<string>({
    reducer: (_prev, next) => next,
    default: () => process.env.CODEBASE_PATH ?? "",
  }),

  // Git/PR info
  branchName: Annotation<string | null>({
    reducer: (_prev, next) => next,
    default: () => null,
  }),
  prUrl: Annotation<string | null>({
    reducer: (_prev, next) => next,
    default: () => null,
  }),
  prNumber: Annotation<number | null>({
    reducer: (_prev, next) => next,
    default: () => null,
  }),

  // Status
  error: Annotation<string | null>({
    reducer: (_prev, next) => next,
    default: () => null,
  }),
  reviewIteration: Annotation<number>({
    reducer: (_prev, next) => next,
    default: () => 0,
  }),
  reviewComments: Annotation<ReviewComment[]>({
    reducer: (_prev, next) => next,
    default: () => [],
  }),
  reviewComplete: Annotation<boolean>({
    reducer: (_prev, next) => next,
    default: () => false,
  }),
  slackMessageTs: Annotation<string | null>({
    reducer: (_prev, next) => next,
    default: () => null,
  }),
});

function orEnd(next: string) {
  return (state: AgentState) => (state.error ? END : next);
}

const graph = new StateGraph(StateAnnotation)
  .addNode("fetchIssue", fetchLinearIssue)
  .addNode("writeCode", runClaude)
  .addNode("openPR", createPullRequest)
  .addNode("notifySlack", notifySlack)
  .addEdge(START, "fetchIssue")
  .addConditionalEdges("fetchIssue", orEnd("writeCode"))
  .addConditionalEdges("writeCode", orEnd("openPR"))
  .addConditionalEdges("openPR", orEnd("notifySlack"))
  .addEdge("notifySlack", END);

export const agentGraph = graph.compile();

/**
 * Run the agent pipeline for an issue.
 * @param issueId - The Linear issue ID
 * @param codebasePath - Optional path to codebase (for parallel workers using worktrees)
 */
export async function runAgent(
  issueId: string,
  codebasePath?: string,
): Promise<void> {
  try {
    const state = initialState(issueId, codebasePath);
    console.log(`\n🚀 Starting agent for issue ${issueId}`);
    if (codebasePath) {
      console.log(`   Working in: ${codebasePath}`);
    }
    const result = await agentGraph.invoke(state);
    console.log("Final state:", result);
  } catch (err) {
    console.error("Agent error:", err instanceof Error ? err.message : err);
  }
}
