import { Octokit } from "@octokit/rest";
import Anthropic from "@anthropic-ai/sdk";
import { execSync } from "child_process";
import { AgentState, ReviewComment } from "../state.js";
import {
  readFile,
  writeFile,
  listFiles,
  runCommand,
  findFiles,
  gitStatus,
} from "../tools/file-tools.js";

const MAX_REVIEW_ITERATIONS = 3;
const REVIEW_POLL_INTERVAL_SECONDS = 60;
const REVIEW_MAX_WAIT_SECONDS = 600; // 10 minutes max

async function sleep(seconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, seconds * 1000));
}

async function fetchReviewComments(
  octokit: Octokit,
  owner: string,
  repo: string,
  prNumber: number
): Promise<ReviewComment[]> {
  const { data: comments } = await octokit.pulls.listReviewComments({
    owner,
    repo,
    pull_number: prNumber,
  });

  return comments.map((c) => ({
    id: c.id,
    body: c.body,
    path: c.path ?? null,
    line: c.line ?? c.original_line ?? null,
    user: c.user?.login ?? "unknown",
  }));
}

async function checkReviewStatus(
  octokit: Octokit,
  owner: string,
  repo: string,
  prNumber: number
): Promise<{ ready: boolean; pending: boolean }> {
  const { data: checks } = await octokit.checks.listForRef({
    owner,
    repo,
    ref: `refs/pull/${prNumber}/head`,
  });

  const auggieCheck = checks.check_runs.find(
    (run) => run.name.toLowerCase().includes("auggie") || run.name.toLowerCase().includes("review")
  );

  if (!auggieCheck) {
    return { ready: false, pending: true };
  }

  return {
    ready: auggieCheck.status === "completed",
    pending: auggieCheck.status === "in_progress" || auggieCheck.status === "queued",
  };
}

async function waitForReview(
  octokit: Octokit,
  owner: string,
  repo: string,
  prNumber: number
): Promise<void> {
  let totalWaited = 0;

  while (totalWaited < REVIEW_MAX_WAIT_SECONDS) {
    console.log(`⏳ Waiting ${REVIEW_POLL_INTERVAL_SECONDS}s for Auggie review... (${totalWaited}s elapsed)`);
    await sleep(REVIEW_POLL_INTERVAL_SECONDS);
    totalWaited += REVIEW_POLL_INTERVAL_SECONDS;

    const status = await checkReviewStatus(octokit, owner, repo, prNumber);

    if (status.ready) {
      console.log("✅ Auggie review completed");
      return;
    }

    if (!status.pending) {
      console.log("ℹ️ No Auggie review check found, proceeding anyway");
      return;
    }

    console.log("⏳ Review still in progress, waiting more...");
  }

  console.log(`⚠️ Max wait time (${REVIEW_MAX_WAIT_SECONDS}s) reached, proceeding anyway`);
}

const tools: Anthropic.Tool[] = [
  {
    name: "read_file",
    description: "Read the contents of a file from the codebase.",
    input_schema: {
      type: "object",
      properties: {
        file_path: { type: "string", description: "Path to the file" },
      },
      required: ["file_path"],
    },
  },
  {
    name: "write_file",
    description: "Write content to a file.",
    input_schema: {
      type: "object",
      properties: {
        file_path: { type: "string", description: "Path to the file" },
        content: { type: "string", description: "Complete file content" },
      },
      required: ["file_path", "content"],
    },
  },
  {
    name: "list_files",
    description: "List files in a directory.",
    input_schema: {
      type: "object",
      properties: {
        dir_path: { type: "string", description: "Directory path" },
      },
    },
  },
  {
    name: "run_command",
    description: "Run a shell command.",
    input_schema: {
      type: "object",
      properties: {
        command: { type: "string", description: "Shell command" },
      },
      required: ["command"],
    },
  },
  {
    name: "find_files",
    description: "Search for files by pattern.",
    input_schema: {
      type: "object",
      properties: {
        pattern: { type: "string", description: "File pattern" },
      },
      required: ["pattern"],
    },
  },
  {
    name: "git_status",
    description: "Get git status.",
    input_schema: { type: "object", properties: {} },
  },
];

function executeTool(
  toolName: string,
  toolInput: Record<string, unknown>,
  codebasePath: string
): string {
  switch (toolName) {
    case "read_file":
      return readFile(codebasePath, toolInput.file_path as string).output ?? "";
    case "write_file":
      return writeFile(codebasePath, toolInput.file_path as string, toolInput.content as string).output ?? "";
    case "list_files":
      return listFiles(codebasePath, (toolInput.dir_path as string) || ".").output ?? "";
    case "run_command":
      return runCommand(codebasePath, toolInput.command as string).output ?? "";
    case "find_files":
      return findFiles(codebasePath, toolInput.pattern as string).output ?? "";
    case "git_status":
      return gitStatus(codebasePath).output ?? "";
    default:
      return `Error: Unknown tool ${toolName}`;
  }
}

export async function addressComments(state: AgentState): Promise<AgentState> {
  const codebasePath = process.env.CODEBASE_PATH;
  const apiKey = process.env.ANTHROPIC_API_KEY;
  const githubToken = process.env.GITHUB_TOKEN;
  const githubRepo = process.env.GITHUB_REPO;

  if (!codebasePath) return { ...state, error: "CODEBASE_PATH not set" };
  if (!apiKey) return { ...state, error: "ANTHROPIC_API_KEY not set" };
  if (!githubToken) return { ...state, error: "GITHUB_TOKEN not set" };
  if (!githubRepo) return { ...state, error: "GITHUB_REPO not set" };
  if (!state.prNumber) return { ...state, error: "No PR number" };

  const [owner, repo] = githubRepo.split("/");
  const octokit = new Octokit({ auth: githubToken });
  const anthropic = new Anthropic({ apiKey });

  const newIteration = state.reviewIteration + 1;
  console.log(`\n📝 Review iteration ${newIteration}/${MAX_REVIEW_ITERATIONS}`);

  if (newIteration > MAX_REVIEW_ITERATIONS) {
    console.log("⚠️ Max review iterations reached, proceeding to notify");
    return { ...state, reviewComplete: true };
  }

  await waitForReview(octokit, owner, repo, state.prNumber);

  const comments = await fetchReviewComments(octokit, owner, repo, state.prNumber);
  console.log(`Found ${comments.length} review comments`);

  if (comments.length === 0) {
    console.log("✅ No review comments - review complete!");
    return { ...state, reviewIteration: newIteration, reviewComments: [], reviewComplete: true };
  }

  const commentsText = comments
    .map((c) => `File: ${c.path ?? "N/A"}, Line: ${c.line ?? "N/A"}\nComment: ${c.body}`)
    .join("\n\n---\n\n");

  const systemPrompt = `You are an expert software engineer addressing PR review comments.

REVIEW COMMENTS TO ADDRESS:
${commentsText}

INSTRUCTIONS:
1. Analyze each review comment carefully
2. For VALID issues: read the file, fix the issue, and write the corrected file
3. For FALSE POSITIVES: skip them (e.g., stylistic preferences, incorrect suggestions)
4. After fixing, run 'npm run lint' to ensure no new errors
5. When done, respond with "FIXES_COMPLETE" and list what you fixed vs skipped`;

  const messages: Anthropic.MessageParam[] = [
    { role: "user", content: "Please address the review comments. Fix valid issues and skip false positives." },
  ];

  let continueLoop = true;
  let iterations = 0;
  const maxIterations = 15;

  while (continueLoop && iterations < maxIterations) {
    iterations++;
    console.log(`Claude fix iteration ${iterations}/${maxIterations}`);

    const response = await anthropic.messages.create({
      model: "claude-sonnet-4-20250514",
      max_tokens: 8000,
      system: systemPrompt,
      messages,
      tools,
    });

    messages.push({ role: "assistant", content: response.content });

    if (response.stop_reason === "end_turn") {
      const textContent = response.content.find((c) => c.type === "text");
      if (textContent && "text" in textContent && textContent.text.includes("FIXES_COMPLETE")) {
        console.log("✅ Claude completed fixing review comments");
        continueLoop = false;
      } else {
        messages.push({ role: "user", content: "Please continue fixing the review comments." });
      }
    } else if (response.stop_reason === "tool_use") {
      const toolResults: Anthropic.ToolResultBlockParam[] = [];
      for (const block of response.content) {
        if (block.type === "tool_use") {
          console.log(`Executing: ${block.name}`);
          const result = executeTool(block.name, block.input as Record<string, unknown>, codebasePath);
          toolResults.push({ type: "tool_result", tool_use_id: block.id, content: result });
        }
      }
      messages.push({ role: "user", content: toolResults });
    } else {
      continueLoop = false;
    }
  }

  const run = (cmd: string) => {
    console.log(`$ ${cmd}`);
    execSync(cmd, { cwd: codebasePath, stdio: "inherit" });
  };

  try {
    run("git add .");
    run(`git commit -m "fix: address review comments (iteration ${newIteration})"`);
    run(`git push origin ${state.branchName} --force`);
  } catch (err) {
    console.log("No changes to commit or push failed");
  }

  return {
    ...state,
    reviewIteration: newIteration,
    reviewComments: comments,
    reviewComplete: false,
  };
}

