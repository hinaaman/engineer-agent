import { Annotation, StateGraph, END, START } from "@langchain/langgraph";
import { AgentState, initialState } from "./state.js";
import { fetchLinearIssue } from "./nodes/linear.js";
import { runClaude } from "./nodes/claude-coder.js";
import { createPullRequest } from "./nodes/github.js";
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

export async function runAgent(issueId: string): Promise<void> {
  try {
    const state = initialState(issueId);
    const result = await agentGraph.invoke(state);
    console.log("Final state:", result);
  } catch (err) {
    console.error("Agent error:", err instanceof Error ? err.message : err);
  }
}
