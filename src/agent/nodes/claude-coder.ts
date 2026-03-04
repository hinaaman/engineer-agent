import Anthropic from "@anthropic-ai/sdk";
import { execSync } from "child_process";
import { AgentState } from "../state.js";
import {
  readFile,
  writeFile,
  listFiles,
  runCommand,
  findFiles,
  gitStatus,
  runPreCommitHooks,
} from "../tools/file-tools.js";

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .substring(0, 50);
}

const tools: Anthropic.Tool[] = [
  {
    name: "read_file",
    description:
      "Read the contents of a file from the codebase. Use this to understand existing code before making changes.",
    input_schema: {
      type: "object",
      properties: {
        file_path: {
          type: "string",
          description: "Path to the file relative to the codebase root",
        },
      },
      required: ["file_path"],
    },
  },
  {
    name: "write_file",
    description:
      "Write content to a file. This will create a new file or overwrite an existing one. Make sure to include the complete file content.",
    input_schema: {
      type: "object",
      properties: {
        file_path: {
          type: "string",
          description: "Path to the file relative to the codebase root",
        },
        content: {
          type: "string",
          description: "The complete content to write to the file",
        },
      },
      required: ["file_path", "content"],
    },
  },
  {
    name: "list_files",
    description: "List files and directories in a given directory path.",
    input_schema: {
      type: "object",
      properties: {
        dir_path: {
          type: "string",
          description:
            "Directory path relative to codebase root (default: '.')",
        },
      },
    },
  },
  {
    name: "run_command",
    description:
      "Run a shell command in the codebase directory. Use this for running linters, tests, or other build commands.",
    input_schema: {
      type: "object",
      properties: {
        command: {
          type: "string",
          description: "The shell command to execute",
        },
      },
      required: ["command"],
    },
  },
  {
    name: "find_files",
    description:
      "Search for files matching a pattern (e.g., '*.tsx', 'UserContext.*').",
    input_schema: {
      type: "object",
      properties: {
        pattern: {
          type: "string",
          description: "File name pattern to search for",
        },
      },
      required: ["pattern"],
    },
  },
  {
    name: "git_status",
    description:
      "Get the current git status to see what files have been modified.",
    input_schema: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "run_pre_commit_hooks",
    description:
      "Run the actual pre-commit hooks (lint-staged) that will be executed when committing. This runs prettier, eslint --fix, and other formatters/linters on staged files. Use this to validate your changes match what the commit hook expects. This is the most accurate way to check if your code will pass the commit validation.",
    input_schema: {
      type: "object",
      properties: {},
    },
  },
];

// Max characters per tool output to prevent context overflow
const MAX_TOOL_OUTPUT_CHARS = parseInt(
  process.env.MAX_TOOL_OUTPUT_CHARS || "50000",
  10,
);

function truncateOutput(
  output: string,
  maxChars: number = MAX_TOOL_OUTPUT_CHARS,
): string {
  if (output.length <= maxChars) {
    return output;
  }
  const truncated = output.substring(0, maxChars);
  return `${truncated}\n\n... [OUTPUT TRUNCATED - ${output.length - maxChars} more characters]`;
}

function executeTool(
  toolName: string,
  toolInput: Record<string, unknown>,
  codebasePath: string,
): string {
  let result: string;

  switch (toolName) {
    case "read_file": {
      const res = readFile(codebasePath, toolInput.file_path as string);
      result = res.success ? res.output! : `Error: ${res.error}`;
      break;
    }
    case "write_file": {
      const res = writeFile(
        codebasePath,
        toolInput.file_path as string,
        toolInput.content as string,
      );
      result = res.success ? res.output! : `Error: ${res.error}`;
      break;
    }
    case "list_files": {
      const res = listFiles(
        codebasePath,
        (toolInput.dir_path as string) || ".",
      );
      result = res.success ? res.output! : `Error: ${res.error}`;
      break;
    }
    case "run_command": {
      const res = runCommand(codebasePath, toolInput.command as string);
      if (res.success) {
        result = res.output || "Command executed successfully";
      } else {
        result = `Error: ${res.error}\nOutput: ${res.output || ""}`;
      }
      break;
    }
    case "find_files": {
      const res = findFiles(codebasePath, toolInput.pattern as string);
      result = res.success ? res.output! : `Error: ${res.error}`;
      break;
    }
    case "git_status": {
      const res = gitStatus(codebasePath);
      result = res.success ? res.output! : `Error: ${res.error}`;
      break;
    }
    case "run_pre_commit_hooks": {
      const res = runPreCommitHooks(codebasePath);
      if (res.success) {
        result = res.output || "✓ Pre-commit hooks passed";
      } else {
        result = `Pre-commit hooks failed:\n${res.error}`;
      }
      break;
    }
    default:
      result = `Error: Unknown tool ${toolName}`;
  }

  return truncateOutput(result);
}

export async function runClaude(state: AgentState): Promise<AgentState> {
  const codebasePath = state.codebasePath;
  const apiKey = process.env.ANTHROPIC_API_KEY;
  const maxTokens = parseInt(process.env.CLAUDE_MAX_TOKENS || "16384", 10);

  if (!codebasePath) {
    return { ...state, error: "codebasePath is not set in state" };
  }
  if (!apiKey) {
    return { ...state, error: "ANTHROPIC_API_KEY env var is not set" };
  }

  console.log(`\n📁 Working in codebase: ${codebasePath}`);

  const anthropic = new Anthropic({ apiKey });
  // Use Linear's suggested branch name if available, otherwise generate one
  const branchName =
    state.linearBranchName || `agent/${slugify(state.linearIssueTitle)}`;
  const commitMessage = `feat: ${state.linearIssueTitle} (${state.linearIssueId})`;

  console.log(`🌿 Branch: ${branchName}`);

  const systemPrompt = `You are an expert software engineer working on a React + TypeScript project.

Your task is to implement the following feature:
Title: ${state.linearIssueTitle}
Description: ${state.linearIssueDescription}

CRITICAL INSTRUCTIONS:
1. This is a React + TypeScript monorepo project
2. First, explore the codebase structure using list_files and read_file to understand the existing patterns
3. Look for similar existing files to understand the coding style and patterns
4. Follow the existing project structure exactly
5. Remove ALL unused imports or variables - this is critical!
6. Ensure all code follows TypeScript best practices
7. After making changes, use 'run_pre_commit_hooks' to validate your code (runs prettier, eslint, etc.)
8. If pre-commit hooks fail, read the error messages carefully and fix ALL issues by editing the files
9. Keep running 'run_pre_commit_hooks' after each fix until it passes with zero errors
10. Use git_status to verify what files you've changed
11. The pre-commit hooks will automatically format and fix many issues, so run them frequently!

IMPORTANT: Use 'run_pre_commit_hooks' tool to validate your changes - this runs the EXACT same checks that will run when committing!

VALIDATION IS CRITICAL: The commit will fail if pre-commit hooks don't pass. You MUST ensure all validation passes before saying you're done.

COMPLETION CRITERIA - You MUST complete ALL of these before finishing:
1. Feature is fully implemented according to the requirements
2. Run 'run_pre_commit_hooks' and verify it passes with ZERO errors
3. Use git_status to verify your changes
4. Review all modified files to ensure quality

When ALL criteria are met, respond with a message containing EXACTLY this phrase: "IMPLEMENTATION_COMPLETE"

If you're stuck or unsure how to proceed, explain what's blocking you instead of continuing to try the same approach.`;

  const run = (cmd: string) => {
    console.log(`$ ${cmd}`);
    execSync(cmd, { cwd: codebasePath, stdio: "inherit" });
  };

  try {
    // Fetch latest from remote to check for existing remote branches
    try {
      execSync("git fetch origin", { cwd: codebasePath, stdio: "pipe" });
    } catch {
      // Fetch failed, continue anyway
    }

    // Check if branch exists locally or remotely - if so, resume from it
    let isResumingExistingBranch = false;
    let branchExistsLocally = false;
    let branchExistsRemotely = false;

    try {
      execSync(`git rev-parse --verify ${branchName}`, {
        cwd: codebasePath,
        stdio: "pipe",
      });
      branchExistsLocally = true;
    } catch {
      // Branch doesn't exist locally
    }

    try {
      execSync(`git rev-parse --verify origin/${branchName}`, {
        cwd: codebasePath,
        stdio: "pipe",
      });
      branchExistsRemotely = true;
    } catch {
      // Branch doesn't exist remotely
    }

    if (branchExistsLocally) {
      // Local branch exists - check it out and resume
      console.log(`📂 Found existing local branch ${branchName}, resuming...`);
      run(`git checkout ${branchName}`);
      isResumingExistingBranch = true;
    } else if (branchExistsRemotely) {
      // Remote branch exists - create local tracking branch
      console.log(
        `📂 Found existing remote branch origin/${branchName}, checking out...`,
      );
      run(`git checkout -b ${branchName} origin/${branchName}`);
      isResumingExistingBranch = true;
    } else {
      // No existing branch - create new one
      run(`git checkout -b ${branchName}`);
    }

    // Get current git status to see what's already been done
    const currentStatus = gitStatus(codebasePath);
    const existingChanges = currentStatus.success ? currentStatus.output : "";

    // Build the initial prompt based on whether we're resuming or starting fresh
    let initialPrompt: string;
    if (isResumingExistingBranch && existingChanges) {
      initialPrompt = `You are RESUMING work on a feature that was previously started but not completed.

The branch ${branchName} already exists with some changes. Here's the current git status:

${existingChanges}

A previous attempt may have failed due to pre-commit hook errors or other issues.

YOUR TASK:
1. First, run 'git_status' and review what files have been changed
2. Run 'run_pre_commit_hooks' to see if there are any linting/formatting errors
3. If there are errors, fix them by editing the files
4. If the implementation looks incomplete, continue implementing the feature
5. Keep running 'run_pre_commit_hooks' until it passes with zero errors
6. When everything is complete and hooks pass, say "IMPLEMENTATION_COMPLETE"

Start by checking the current status and running pre-commit hooks.`;
    } else {
      initialPrompt = `Please implement the feature described in the system prompt.

IMPORTANT: Follow this workflow:
1. First, explore the codebase structure (list_files, read key files)
2. Plan your implementation approach
3. Implement the feature incrementally
4. After each significant change, use 'run_pre_commit_hooks' to validate (runs prettier, eslint, etc.)
5. Use git_status periodically to track your progress
6. When complete and pre-commit hooks pass, say "IMPLEMENTATION_COMPLETE"

Start by exploring the codebase structure.`;
    }

    // Start conversation with Claude
    const messages: Anthropic.MessageParam[] = [
      {
        role: "user",
        content: initialPrompt,
      },
    ];

    let continueLoop = true;
    let iterationCount = 0;
    const maxIterations = parseInt(
      process.env.MAX_CLAUDE_ITERATIONS || "50",
      10,
    ); // Prevent infinite loops

    // Track tool usage to detect if Claude is stuck
    const recentToolCalls: string[] = [];
    const maxRecentTools = 10;

    while (continueLoop && iterationCount < maxIterations) {
      iterationCount++;
      console.log(
        `\n--- Claude Iteration ${iterationCount}/${maxIterations} ---`,
      );

      const response = await anthropic.messages.create({
        model: "claude-sonnet-4-20250514",
        max_tokens: maxTokens,
        system: systemPrompt,
        messages,
        tools,
      });

      console.log(`Stop reason: ${response.stop_reason}`);

      // Add assistant's response to messages
      messages.push({
        role: "assistant",
        content: response.content,
      });

      if (response.stop_reason === "end_turn") {
        // Check if Claude says it's done
        const textContent = response.content.find((c) => c.type === "text");
        if (
          textContent &&
          "text" in textContent &&
          textContent.text.includes("IMPLEMENTATION_COMPLETE")
        ) {
          console.log("\n✅ Claude completed the implementation");
          continueLoop = false;
        } else {
          // Ask Claude to continue with better context
          const progressPrompt = `Continue with the implementation.

Current iteration: ${iterationCount}/${maxIterations}

Review your progress:
1. Use git_status to see what files you've changed
2. Check if the feature requirements are met
3. Run 'run_pre_commit_hooks' to verify your changes pass validation
4. If everything is complete and pre-commit hooks pass, say "IMPLEMENTATION_COMPLETE"
5. If you're stuck or blocked, explain the issue

What's the next step?`;

          messages.push({
            role: "user",
            content: progressPrompt,
          });
        }
      } else if (response.stop_reason === "tool_use") {
        // Execute tools
        const toolResults: Anthropic.ToolResultBlockParam[] = [];

        for (const block of response.content) {
          if (block.type === "tool_use") {
            console.log(`\nExecuting tool: ${block.name}`);
            console.log(`Input:`, JSON.stringify(block.input, null, 2));

            // Track tool usage to detect loops
            const toolSignature = `${block.name}:${JSON.stringify(
              block.input,
            )}`;
            recentToolCalls.push(toolSignature);
            if (recentToolCalls.length > maxRecentTools) {
              recentToolCalls.shift();
            }

            const result = executeTool(
              block.name,
              block.input as Record<string, unknown>,
              codebasePath,
            );

            console.log(
              `Result: ${result.substring(0, 200)}${
                result.length > 200 ? "..." : ""
              }`,
            );

            toolResults.push({
              type: "tool_result",
              tool_use_id: block.id,
              content: result,
            });
          }
        }

        // Check if Claude is stuck in a loop (same tool calls repeating)
        if (recentToolCalls.length >= maxRecentTools) {
          const uniqueTools = new Set(recentToolCalls);
          if (uniqueTools.size <= 3) {
            console.warn(
              `⚠️  Warning: Claude may be stuck - only ${uniqueTools.size} unique tool patterns in last ${maxRecentTools} calls`,
            );
            // Add a hint to help Claude break out of the loop
            toolResults.push({
              type: "tool_result",
              tool_use_id: "system_hint",
              content: `SYSTEM NOTICE: You've been using similar tools repeatedly. Consider:
1. Running 'run_pre_commit_hooks' to validate your changes
2. Using git_status to see what you've changed
3. If the feature is complete and hooks pass, say "IMPLEMENTATION_COMPLETE"
4. If you're stuck, try a different approach or explain what's blocking you`,
            } as Anthropic.ToolResultBlockParam);
          }
        }

        // Send tool results back to Claude
        messages.push({
          role: "user",
          content: toolResults,
        });
      } else if (response.stop_reason === "max_tokens") {
        // Claude hit the token limit mid-response - ask it to continue
        console.log("Claude hit max_tokens, asking to continue...");
        messages.push({
          role: "user",
          content:
            "Your response was cut off due to length. Please continue where you left off. If you were in the middle of a tool call, please make the tool call again.",
        });
      } else {
        console.log(
          `Unexpected stop reason: ${response.stop_reason}, ending loop`,
        );
        continueLoop = false;
      }
    }

    if (iterationCount >= maxIterations) {
      // Get git status to see what was changed
      const gitStatusResult = gitStatus(codebasePath);
      const changesInfo = gitStatusResult.success
        ? `\n\nFiles changed:\n${gitStatusResult.output}`
        : "";

      return {
        ...state,
        error: `Claude exceeded maximum iterations (${maxIterations}) without completing the task.${changesInfo}\n\nConsider:
1. Increasing MAX_CLAUDE_ITERATIONS in .env if the task is complex
2. Breaking down the Linear issue into smaller subtasks
3. Checking if the task description is clear and actionable
4. Reviewing the logs to see where Claude got stuck`,
      };
    }

    // Final verification: Run pre-commit hooks and give Claude a chance to fix errors
    console.log(
      "\n🔍 Running final pre-commit hook validation before committing...",
    );
    let hookAttempts = 0;
    const maxHookAttempts = 3;

    while (hookAttempts < maxHookAttempts) {
      const hookResult = runPreCommitHooks(codebasePath);

      if (hookResult.success) {
        console.log("✅ Pre-commit hooks passed!");
        break; // Hooks passed, exit loop
      } else {
        hookAttempts++;
        const hookOutput = hookResult.error || "Unknown pre-commit hook error";
        console.error(
          `❌ Pre-commit hooks failed (attempt ${hookAttempts}/${maxHookAttempts}):`,
        );
        console.error(hookOutput);

        if (hookAttempts >= maxHookAttempts) {
          // Out of attempts, return error
          return {
            ...state,
            error: `Pre-commit hooks failed after ${maxHookAttempts} attempts:\n\n${hookOutput}`,
          };
        }

        // Ask Claude to fix the errors
        console.log("\n🔧 Asking Claude to fix pre-commit hook errors...");
        messages.push({
          role: "user",
          content: `PRE-COMMIT HOOKS FAILED! You must fix these errors before we can commit.

ERROR OUTPUT:
${hookOutput}

INSTRUCTIONS:
1. Carefully read the error output above to identify ALL specific errors
2. Look for ESLint errors (they usually show file paths, line numbers, and error messages)
3. Read each affected file using the read_file tool
4. Fix ALL the errors in each file:
   - Remove unused imports or variables
   - Add missing imports
   - Fix type errors
   - Fix any other linting issues
5. After fixing, use 'run_pre_commit_hooks' to verify all errors are resolved

Common issues to look for:
- Unused imports or variables (remove them)
- Missing imports (add them)
- Type errors (fix the types)
- Formatting issues (prettier will auto-fix these)
- ESLint rule violations (follow the rule requirements)

Fix all errors now.`,
        });

        // Give Claude a few more iterations to fix
        const fixIterations = 5;
        for (let i = 0; i < fixIterations; i++) {
          console.log(
            `\n--- Claude Fix Iteration ${i + 1}/${fixIterations} ---`,
          );

          const fixResponse = await anthropic.messages.create({
            model: "claude-sonnet-4-20250514",
            max_tokens: maxTokens,
            system: systemPrompt,
            messages,
            tools,
          });

          messages.push({
            role: "assistant",
            content: fixResponse.content,
          });

          if (fixResponse.stop_reason === "tool_use") {
            const toolResults: Anthropic.ToolResultBlockParam[] = [];

            for (const block of fixResponse.content) {
              if (block.type === "tool_use") {
                console.log(`Executing tool: ${block.name}`);
                const result = executeTool(
                  block.name,
                  block.input as Record<string, unknown>,
                  codebasePath,
                );
                toolResults.push({
                  type: "tool_result",
                  tool_use_id: block.id,
                  content: result,
                });
              }
            }

            messages.push({
              role: "user",
              content: toolResults,
            });
          } else if (fixResponse.stop_reason === "max_tokens") {
            // Claude hit the token limit - ask it to continue
            console.log(
              "Claude hit max_tokens in fix loop, asking to continue...",
            );
            messages.push({
              role: "user",
              content:
                "Your response was cut off. Please continue where you left off.",
            });
          } else {
            // Claude stopped using tools, check if it says it's done
            break;
          }
        }

        // Loop back to check linting again
      }
    }

    // Commit and push
    run(`git add .`);

    try {
      run(`git commit -m "${commitMessage.replace(/"/g, '\\"')}"`);
    } catch (commitError) {
      const err = commitError as { stdout?: string; stderr?: string };
      const commitOutput = err.stdout || err.stderr || "Unknown commit error";
      return {
        ...state,
        error: `Pre-commit hook failed:\n\n${commitOutput}`,
      };
    }

    run(`git push origin ${branchName} --force`);

    return { ...state, branchName };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ...state, error: message };
  }
}
