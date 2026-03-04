import { AgentState } from "../state.js";
import { fetchLinearComments } from "./linear.js";

const POLL_INTERVAL_SECONDS = 30; // Check every 30 seconds
const MAX_WAIT_SECONDS = 3600; // Wait up to 1 hour

function sleep(seconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, seconds * 1000));
}

export async function waitForClarification(
  state: AgentState
): Promise<AgentState> {
  console.log("\n⏳ Waiting for clarification from Linear...");

  try {
    let totalWaited = 0;
    const agentUserId = process.env.LINEAR_AGENT_USER_ID;

    while (totalWaited < MAX_WAIT_SECONDS) {
      console.log(
        `⏳ Checking for new comments... (${totalWaited}s / ${MAX_WAIT_SECONDS}s elapsed)`
      );

      // Fetch new comments since the last checked comment
      const { comments, error } = await fetchLinearComments(
        state.linearIssueId,
        state.lastCheckedCommentId
      );

      if (error) {
        throw new Error(error);
      }

      console.log(`   Fetched ${comments.length} total comment(s)`);
      if (state.lastCheckedCommentId) {
        console.log(
          `   Looking for comments after ID: ${state.lastCheckedCommentId}`
        );
      }

      // Filter out comments from the agent itself
      const humanComments = comments.filter((c) => c.user.id !== agentUserId);

      console.log(
        `   Found ${humanComments.length} human comment(s) (filtered out ${
          comments.length - humanComments.length
        } agent comment(s))`
      );

      if (humanComments.length > 0) {
        console.log(
          `✅ Found ${humanComments.length} new comment(s) from humans`
        );

        // Extract the clarification responses
        const clarificationResponses = humanComments.map((c) => c.body);

        // Update the last checked comment ID to the most recent one
        const lastCommentId =
          comments.length > 0
            ? comments[comments.length - 1].id
            : state.lastCheckedCommentId;

        return {
          ...state,
          clarificationResponses: [
            ...state.clarificationResponses,
            ...clarificationResponses,
          ],
          lastCheckedCommentId: lastCommentId,
        };
      }

      // No new comments yet, wait and try again
      await sleep(POLL_INTERVAL_SECONDS);
      totalWaited += POLL_INTERVAL_SECONDS;
    }

    // Timeout reached
    throw new Error(
      `Timeout waiting for clarification after ${MAX_WAIT_SECONDS} seconds. Please respond to the questions on the Linear issue.`
    );
  } catch (err) {
    return {
      ...state,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
