import { WebClient } from "@slack/web-api";
import { AgentState } from "../state.js";

export async function notifySlack(state: AgentState): Promise<AgentState> {
  try {
    const token = process.env.SLACK_BOT_TOKEN;
    if (!token) throw new Error("SLACK_BOT_TOKEN is not set");

    const userId = process.env.SLACK_USER_ID;
    if (!userId) throw new Error("SLACK_USER_ID is not set");

    console.log(`Sending DM to Slack user ${userId}`);

    const slack = new WebClient(token);

    const text =
      `:robot_face: *Draft PR ready for review!*\n\n` +
      `*Issue:* ${state.linearIssueTitle}\n` +
      `• Linear: ${state.linearIssueUrl}\n` +
      `• PR: ${state.prUrl ?? "N/A"}\n\n` +
      `:eyes: Please review the draft PR and mark it as ready when you're satisfied.`;

    // Send a DM to the user
    await slack.chat.postMessage({
      channel: userId,
      text,
    });

    console.log(`Sent DM to user ${userId}`);

    return state;
  } catch (err) {
    return {
      ...state,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
