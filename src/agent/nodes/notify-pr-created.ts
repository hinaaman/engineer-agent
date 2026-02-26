import { WebClient } from "@slack/web-api";
import { AgentState } from "../state.js";

export async function notifyPRCreated(state: AgentState): Promise<AgentState> {
  try {
    const token = process.env.SLACK_BOT_TOKEN;
    if (!token) throw new Error("SLACK_BOT_TOKEN is not set");

    const channel = process.env.SLACK_CHANNEL_ID;
    if (!channel) throw new Error("SLACK_CHANNEL_ID is not set");

    console.log(`Notifying Slack channel ${channel} about PR creation`);

    const slack = new WebClient(token);

    const text =
      `:robot_face: PR created for *${state.linearIssueTitle}*\n` +
      `• Linear: ${state.linearIssueUrl}\n` +
      `• PR: ${state.prUrl ?? "N/A"}\n\n` +
      `:hourglass_flowing_sand: Self-review is being run...`;

    const result = await slack.chat.postMessage({ channel, text });

    console.log(`Posted Slack message with ts: ${result.ts}`);

    return { ...state, slackMessageTs: result.ts ?? null };
  } catch (err) {
    return { ...state, error: err instanceof Error ? err.message : String(err) };
  }
}

