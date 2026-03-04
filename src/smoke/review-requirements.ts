import "dotenv/config";
import { reviewRequirements } from "../agent/nodes/review-requirements.js";
import { AgentState } from "../agent/state.js";

console.log("🧪 Testing reviewRequirements node...\n");

const apiKey = process.env.ANTHROPIC_API_KEY;
if (!apiKey) {
  console.error("❌ ANTHROPIC_API_KEY env var is not set");
  process.exit(1);
}

console.log("✅ ANTHROPIC_API_KEY is set");
console.log(`   Length: ${apiKey.length} characters`);
console.log(`   Starts with: ${apiKey.substring(0, 7)}...`);

// Test with a clear requirement
const clearState: AgentState = {
  linearIssueId: "TEST-1",
  linearIssueTitle: "Add a logout button to the user profile page",
  linearIssueDescription:
    "Add a logout button in the top right corner of the user profile page. When clicked, it should log the user out and redirect to the login page.",
  linearIssueUrl: "https://linear.app/test/TEST-1",
  branchName: null,
  prUrl: null,
  prNumber: null,
  error: null,
  reviewIteration: 0,
  reviewComments: [],
  reviewComplete: false,
  slackMessageTs: null,
  requirementsClear: false,
  clarificationQuestions: [],
  clarificationResponses: [],
  lastCheckedCommentId: null,
};

console.log("\n📋 Testing with CLEAR requirements:");
console.log(`   Title: ${clearState.linearIssueTitle}`);
console.log(`   Description: ${clearState.linearIssueDescription}`);

try {
  const result = await reviewRequirements(clearState);

  if (result.error) {
    console.error("\n❌ Error:", result.error);
    process.exit(1);
  }

  console.log("\n✅ Success!");
  console.log(`   Requirements Clear: ${result.requirementsClear}`);
  console.log(`   Questions: ${result.clarificationQuestions.length}`);
  if (result.clarificationQuestions.length > 0) {
    result.clarificationQuestions.forEach((q, i) => {
      console.log(`      ${i + 1}. ${q}`);
    });
  }
} catch (err) {
  console.error("\n❌ Exception:", err);
  process.exit(1);
}

// Test with an unclear requirement
const unclearState: AgentState = {
  ...clearState,
  linearIssueTitle: "Fix this thing from last week",
  linearIssueDescription: "Fix this thing from last week that broke things",
};

console.log("\n📋 Testing with UNCLEAR requirements:");
console.log(`   Title: ${unclearState.linearIssueTitle}`);
console.log(`   Description: ${unclearState.linearIssueDescription}`);

try {
  const result = await reviewRequirements(unclearState);

  if (result.error) {
    console.error("\n❌ Error:", result.error);
    process.exit(1);
  }

  console.log("\n✅ Success!");
  console.log(`   Requirements Clear: ${result.requirementsClear}`);
  console.log(`   Questions: ${result.clarificationQuestions.length}`);
  if (result.clarificationQuestions.length > 0) {
    result.clarificationQuestions.forEach((q, i) => {
      console.log(`      ${i + 1}. ${q}`);
    });
  }
} catch (err) {
  console.error("\n❌ Exception:", err);
  process.exit(1);
}

console.log("\n✅ All tests passed!");

