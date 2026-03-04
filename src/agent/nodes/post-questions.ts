import { AgentState } from "../state.js";
import { postLinearComment } from "./linear.js";

export async function postQuestionsToLinear(
  state: AgentState
): Promise<AgentState> {
  console.log("\n📝 Posting clarification questions to Linear...");

  try {
    if (state.clarificationQuestions.length === 0) {
      console.log("No questions to post");
      return state;
    }

    // Format the questions as a comment
    const questionsList = state.clarificationQuestions
      .map((q, i) => `${i + 1}. ${q}`)
      .join("\n");

    const commentBody = `🤖 **Engineer Agent - Clarification Needed**

I need some clarification before I can implement this feature:

${questionsList}

Please provide answers to these questions, and I'll proceed with the implementation.`;

    const result = await postLinearComment(state.linearIssueId, commentBody);

    if (!result.success) {
      throw new Error(result.error || "Failed to post comment");
    }

    console.log("✅ Posted clarification questions to Linear");

    return {
      ...state,
      lastCheckedCommentId: result.commentId || null,
    };
  } catch (err) {
    return {
      ...state,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

