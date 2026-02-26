import { Annotation, StateGraph, END, START } from "@langchain/langgraph";
import { AgentState, ReviewComment, initialState } from "./state.js";
import { fetchLinearIssue } from "./nodes/linear.js";
import { runClaude } from "./nodes/claude-coder.js";
import { createPullRequest } from "./nodes/github.js";
import { notifyPRCreated } from "./nodes/notify-pr-created.js";
import { requestReview } from "./nodes/request-review.js";
import { addressComments } from "./nodes/address-comments.js";
import { notifySlack } from "./nodes/slack.js";

const StateAnnotation = Annotation.Root({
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

function reviewOrNotify(state: AgentState): string {
  if (state.error) return END;
  if (state.reviewComplete) return "notifySlack";
  return "addressComments";
}

const graph = new StateGraph(StateAnnotation)
  .addNode("fetchIssue", fetchLinearIssue)
  .addNode("writeCode", runClaude)
  .addNode("openPR", createPullRequest)
  .addNode("notifyPRCreated", notifyPRCreated)
  .addNode("requestReview", requestReview)
  .addNode("addressComments", addressComments)
  .addNode("notifySlack", notifySlack)
  .addEdge(START, "fetchIssue")
  .addConditionalEdges("fetchIssue", orEnd("writeCode"))
  .addConditionalEdges("writeCode", orEnd("openPR"))
  .addConditionalEdges("openPR", orEnd("notifyPRCreated"))
  .addConditionalEdges("notifyPRCreated", orEnd("requestReview"))
  .addConditionalEdges("requestReview", orEnd("addressComments"))
  .addConditionalEdges("addressComments", reviewOrNotify)
  .addEdge("notifySlack", END);

export const agentGraph = graph.compile();

export async function runAgent(issueId: string): Promise<void> {
  try {
    const state = initialState(issueId);
    const result = await agentGraph.invoke(state);
    console.log("Final state:", result);
  } catch (err) {
    console.error("Agent error:", err instanceof Error ? err.message : err);
  }
}
