import "dotenv/config";
import { WebClient } from "@slack/web-api";

const token = process.env.SLACK_BOT_TOKEN;
const channel = process.env.SLACK_CHANNEL_ID;

if (!token) { console.error("SLACK_BOT_TOKEN env var is not set"); process.exit(1); }
if (!channel) { console.error("SLACK_CHANNEL_ID env var is not set"); process.exit(1); }

const slack = new WebClient(token);

try {
  const res = await slack.chat.postMessage({
    channel,
    text: ":white_check_mark: Engineer Agent smoke test — Slack integration working.",
  });

  console.log(`Message timestamp: ${res.ts}`);
  console.log("✅ Slack is working");
} catch (err: unknown) {
  const e = err as { code?: string; message?: string };
  console.error(`Slack error: ${e.code ?? e.message ?? err}`);
  console.error("Common issues: wrong channel name format (needs # prefix) or bot not invited to channel");
  process.exit(1);
}
