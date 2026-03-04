import "dotenv/config";
import { WebClient } from "@slack/web-api";

const token = process.env.SLACK_BOT_TOKEN;
const userId = process.env.SLACK_USER_ID;

if (!token) {
  console.error("SLACK_BOT_TOKEN env var is not set");
  process.exit(1);
}
if (!userId) {
  console.error("SLACK_USER_ID env var is not set");
  process.exit(1);
}

const slack = new WebClient(token);

try {
  const res = await slack.chat.postMessage({
    channel: userId,
    text: ":white_check_mark: Engineer Agent smoke test — Slack DM integration working.",
  });

  console.log(`Message timestamp: ${res.ts}`);
  console.log(`✅ Slack is working - DM sent to user ${userId}`);
} catch (err: unknown) {
  const e = err as { code?: string; message?: string };
  console.error(`Slack error: ${e.code ?? e.message ?? err}`);
  console.error(
    "Common issues: invalid user ID or bot doesn't have permission to send DMs",
  );
  process.exit(1);
}
