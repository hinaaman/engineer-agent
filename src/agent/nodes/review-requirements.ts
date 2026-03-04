import Anthropic from "@anthropic-ai/sdk";
import { AgentState } from "../state.js";

const CLARITY_CHECK_PROMPT = `You are an expert software engineer analyzing requirements for a coding task.

Your job is to determine if the requirements are CLEAR enough to implement, or if you need CLARIFICATION.

Requirements to analyze:
Title: {TITLE}
Description: {DESCRIPTION}

Previous clarifications (if any):
{CLARIFICATIONS}

Evaluate the requirements based on these criteria:
1. **Scope clarity**: Is it clear what needs to be built/changed?
2. **Acceptance criteria**: Are success conditions defined or obvious?
3. **Technical approach**: Is the implementation approach specified or can it be reasonably inferred?
4. **Ambiguity**: Are there vague terms or unclear expectations?
5. **Dependencies**: Are any required integrations, APIs, or components mentioned if needed?

Respond in this EXACT format:

STATUS: [CLEAR or UNCLEAR]

REASONING:
[Explain your assessment in 2-3 sentences]

QUESTIONS:
[If UNCLEAR, list specific questions, one per line, starting with "-". If CLEAR, write "None"]

Example CLEAR response:
STATUS: CLEAR
REASONING: The requirements specify adding a new button to the user profile page that opens a modal. The acceptance criteria are implicit (button should be visible, clickable, and open the modal). The technical approach is straightforward given the existing modal system.
QUESTIONS: None

Example UNCLEAR response:
STATUS: UNCLEAR
REASONING: The requirements mention "improving the search functionality" but don't specify what improvements are needed. It's unclear if this is about performance, UI/UX, or adding new features.
QUESTIONS:
- What specific improvements are needed for the search functionality?
- Are there performance issues to address, or is this about adding new features?
- What is the expected behavior after the improvement?`;

async function callAnthropicWithRetry(
  anthropic: Anthropic,
  prompt: string,
  maxRetries = 3
): Promise<Anthropic.Message> {
  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      console.log(
        `Calling Anthropic API (attempt ${attempt}/${maxRetries})...`
      );
      const response = await anthropic.messages.create({
        model: "claude-sonnet-4-20250514",
        max_tokens: 2000,
        messages: [
          {
            role: "user",
            content: prompt,
          },
        ],
      });
      console.log("✅ Received response from Anthropic API");
      return response;
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      console.error(`❌ Attempt ${attempt} failed: ${lastError.message}`);

      if (attempt < maxRetries) {
        const waitTime = attempt * 2; // 2s, 4s, 6s
        console.log(`⏳ Waiting ${waitTime}s before retry...`);
        await new Promise((resolve) => setTimeout(resolve, waitTime * 1000));
      }
    }
  }

  throw lastError || new Error("Failed to call Anthropic API");
}

export async function reviewRequirements(
  state: AgentState
): Promise<AgentState> {
  console.log("\n🔍 Reviewing requirements for clarity...");

  try {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) throw new Error("ANTHROPIC_API_KEY is not set");

    console.log("Creating Anthropic client...");
    const anthropic = new Anthropic({
      apiKey,
      timeout: 60000, // 60 second timeout
    });

    // Build clarifications context
    const clarificationsContext =
      state.clarificationResponses.length > 0
        ? state.clarificationResponses.join("\n\n")
        : "No previous clarifications";

    // Prepare the prompt
    const prompt = CLARITY_CHECK_PROMPT.replace(
      "{TITLE}",
      state.linearIssueTitle
    )
      .replace(
        "{DESCRIPTION}",
        state.linearIssueDescription || "No description provided"
      )
      .replace("{CLARIFICATIONS}", clarificationsContext);

    const response = await callAnthropicWithRetry(anthropic, prompt);

    const textContent = response.content.find((c) => c.type === "text");
    if (!textContent || !("text" in textContent)) {
      throw new Error("No text response from Claude");
    }

    const responseText = textContent.text;
    console.log("\n--- Claude's Assessment ---");
    console.log(responseText);
    console.log("--- End Assessment ---\n");

    // Parse the response
    const statusMatch = responseText.match(/STATUS:\s*(CLEAR|UNCLEAR)/i);
    const status = statusMatch ? statusMatch[1].toUpperCase() : "UNCLEAR";

    // Extract questions
    const questionsSection = responseText.split("QUESTIONS:")[1];
    const questions: string[] = [];

    if (questionsSection && status === "UNCLEAR") {
      const lines = questionsSection.split("\n");
      for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed.startsWith("-")) {
          questions.push(trimmed.substring(1).trim());
        }
      }
    }

    const requirementsClear = status === "CLEAR";

    console.log(
      `Requirements are ${requirementsClear ? "✅ CLEAR" : "❓ UNCLEAR"}`
    );
    if (!requirementsClear) {
      console.log(`Found ${questions.length} clarification questions`);
    }

    return {
      ...state,
      requirementsClear,
      clarificationQuestions: questions,
    };
  } catch (err) {
    console.error("❌ Error in reviewRequirements:", err);

    // Provide more detailed error information
    let errorMessage = "Unknown error in requirements review";
    if (err instanceof Error) {
      errorMessage = `Requirements review failed: ${err.message}`;
      if (err.stack) {
        console.error("Stack trace:", err.stack);
      }
    } else {
      errorMessage = `Requirements review failed: ${String(err)}`;
    }

    return {
      ...state,
      error: errorMessage,
    };
  }
}
