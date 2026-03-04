/**
 * Smoke test for the fetchIssue pipeline step.
 * Tests that we can fetch issue details from Linear.
 *
 * Usage: npx tsx src/smoke/pipeline-fetch.ts <issue-id>
 */
import "dotenv/config";
import { fetchLinearIssue } from "../agent/nodes/linear.js";
import { initialState } from "../agent/state.js";

const issueId = process.argv[2];

if (!issueId) {
  console.error("Usage: npx tsx src/smoke/pipeline-fetch.ts <issue-id>");
  console.error("\nTo find an issue ID:");
  console.error(
    "  1. Open Linear and go to an issue"
  );
  console.error(
    '  2. The ID is in the URL (e.g., "HIN-123" or the UUID)'
  );
  console.error("\nOr run `npm run smoke:linear` to see assigned issues.");
  process.exit(1);
}

console.log("🧪 Testing fetchIssue pipeline step...\n");
console.log(`Issue ID: ${issueId}\n`);

try {
  const state = initialState(issueId);
  const result = await fetchLinearIssue(state);

  if (result.error) {
    console.error("❌ fetchIssue failed:", result.error);
    process.exit(1);
  }

  console.log("✅ fetchIssue succeeded!\n");
  console.log("Issue Details:");
  console.log(`  Title: ${result.linearIssueTitle}`);
  console.log(`  URL: ${result.linearIssueUrl}`);
  console.log(`  Description (first 200 chars):`);
  console.log(
    `    ${result.linearIssueDescription?.substring(0, 200) || "(no description)"}...`
  );

  console.log("\n✅ Pipeline fetchIssue smoke test PASSED!");
} catch (err) {
  console.error(
    "❌ Pipeline fetchIssue smoke test FAILED:",
    err instanceof Error ? err.message : err
  );
  process.exit(1);
}

