import { Octokit } from "@octokit/rest";
import { WebClient } from "@slack/web-api";
import { AgentState } from "../state.js";

export async function requestReview(state: AgentState): Promise<AgentState> {
  console.log(`Requesting review for PR #${state.prNumber}`);

  try {
    const token = process.env.GITHUB_TOKEN;
    if (!token) throw new Error("GITHUB_TOKEN is not set");

    const githubRepo = process.env.GITHUB_REPO;
    if (!githubRepo) throw new Error("GITHUB_REPO is not set");

    const [owner, repo] = githubRepo.split("/");
    if (!owner || !repo)
      throw new Error(`GITHUB_REPO must be in "owner/repo" format`);

    if (!state.prNumber) {
      return { ...state, error: "No PR number available for review request" };
    }

    const octokit = new Octokit({ auth: token });

    await octokit.issues.createComment({
      owner,
      repo,
      issue_number: state.prNumber,
      body: "auggie review",
    });

    console.log(`Posted "auggie review" comment on PR #${state.prNumber}`);

    // Post thread reply to Slack if we have a message timestamp
    if (state.slackMessageTs) {
      try {
        const slackToken = process.env.SLACK_BOT_TOKEN;
        const slackChannel = process.env.SLACK_CHANNEL_ID;

        if (slackToken && slackChannel) {
          const slack = new WebClient(slackToken);
          await slack.chat.postMessage({
            channel: slackChannel,
            thread_ts: state.slackMessageTs,
            text: `:mag: Auggie review has been triggered`,
          });
          console.log(`Posted Slack thread reply about Auggie review`);
        }
      } catch (slackErr) {
        console.error(`Failed to post Slack thread reply:`, slackErr);
        // Don't fail the whole step if Slack fails
      }
    }

    return state;
  } catch (err) {
    return {
      ...state,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
