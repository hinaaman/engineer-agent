import "dotenv/config";
import Anthropic from "@anthropic-ai/sdk";

const apiKey = process.env.ANTHROPIC_API_KEY;
if (!apiKey) {
  console.error("ANTHROPIC_API_KEY env var is not set");
  process.exit(1);
}

const client = new Anthropic({ apiKey });

try {
  const message = await client.messages.create({
    model: "claude-sonnet-4-20250514",
    max_tokens: 256,
    messages: [
      {
        role: "user",
        content:
          "Write a TypeScript function that adds two numbers. Return only the code, no explanation.",
      },
    ],
  });

  const content = message.content[0];
  if (content.type !== "text") throw new Error("Unexpected response type");

  console.log(content.text);
  console.log("✅ Claude is working");
} catch (err) {
  console.error("Claude error:", err instanceof Error ? err.message : err);
  console.error("Check your ANTHROPIC_API_KEY is valid and has available credits.");
  process.exit(1);
}
