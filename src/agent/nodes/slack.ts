import { WebClient } from "@slack/web-api";
import { AgentState } from "../state.js";

export async function notifySlack(state: AgentState): Promise<AgentState> {
  try {
    const token = process.env.SLACK_BOT_TOKEN;
    if (!token) throw new Error("SLACK_BOT_TOKEN is not set");

    const channel = process.env.SLACK_CHANNEL_ID;
    if (!channel) throw new Error("SLACK_CHANNEL_ID is not set");

    console.log(`Notifying Slack channel ${channel}`);

    const slack = new WebClient(token);

    const reviewInfo = state.reviewIteration > 0
      ? `\n• Self-review iterations: ${state.reviewIteration}`
      : "";

    const text =
      `:robot_face: I've completed *${state.linearIssueTitle}* and it's ready for human review.\n` +
      `• Linear: ${state.linearIssueUrl}\n` +
      `• PR: ${state.prUrl ?? "N/A"}` +
      reviewInfo +
      `\n\n:white_check_mark: Self-review complete. Please review and merge!`;

    await slack.chat.postMessage({ channel, text });

    return state;
  } catch (err) {
    return { ...state, error: err instanceof Error ? err.message : String(err) };
  }
}
