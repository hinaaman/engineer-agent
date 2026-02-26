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

function executeTool(
  toolName: string,
  toolInput: Record<string, unknown>,
  codebasePath: string
): string {
  switch (toolName) {
    case "read_file": {
      const result = readFile(codebasePath, toolInput.file_path as string);
      return result.success ? result.output! : `Error: ${result.error}`;
    }
    case "write_file": {
      const result = writeFile(
        codebasePath,
        toolInput.file_path as string,
        toolInput.content as string
      );
      return result.success ? result.output! : `Error: ${result.error}`;
    }
    case "list_files": {
      const result = listFiles(
        codebasePath,
        (toolInput.dir_path as string) || "."
      );
      return result.success ? result.output! : `Error: ${result.error}`;
    }
    case "run_command": {
      const result = runCommand(codebasePath, toolInput.command as string);
      if (result.success) {
        return result.output || "Command executed successfully";
      } else {
        return `Error: ${result.error}\nOutput: ${result.output || ""}`;
      }
    }
    case "find_files": {
      const result = findFiles(codebasePath, toolInput.pattern as string);
      return result.success ? result.output! : `Error: ${result.error}`;
    }
    case "git_status": {
      const result = gitStatus(codebasePath);
      return result.success ? result.output! : `Error: ${result.error}`;
    }
    case "run_pre_commit_hooks": {
      const result = runPreCommitHooks(codebasePath);
      if (result.success) {
        return result.output || "✓ Pre-commit hooks passed";
      } else {
        return `Pre-commit hooks failed:\n${result.error}`;
      }
    }
    default:
      return `Error: Unknown tool ${toolName}`;
  }
}

export async function runClaude(state: AgentState): Promise<AgentState> {
  const codebasePath = process.env.CODEBASE_PATH;
  const apiKey = process.env.ANTHROPIC_API_KEY;

  if (!codebasePath) {
    return { ...state, error: "CODEBASE_PATH env var is not set" };
  }
  if (!apiKey) {
    return { ...state, error: "ANTHROPIC_API_KEY env var is not set" };
  }

  const anthropic = new Anthropic({ apiKey });
  const slug = slugify(state.linearIssueTitle);
  const branchName = `agent/${slug}`;
  const commitMessage = `feat: ${state.linearIssueTitle} (${state.linearIssueId})`;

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
    // Check if branch exists, if so delete it to start fresh
    try {
      execSync(`git rev-parse --verify ${branchName}`, {
        cwd: codebasePath,
        stdio: "pipe",
      });
      run(`git checkout main`);
      run(`git branch -D ${branchName}`);
    } catch {
      // Branch doesn't exist, that's fine
    }

    run(`git checkout -b ${branchName}`);

    // Start conversation with Claude
    const messages: Anthropic.MessageParam[] = [
      {
        role: "user",
        content: `Please implement the feature described in the system prompt.

IMPORTANT: Follow this workflow:
1. First, explore the codebase structure (list_files, read key files)
2. Plan your implementation approach
3. Implement the feature incrementally
4. After each significant change, use 'run_pre_commit_hooks' to validate (runs prettier, eslint, etc.)
5. Use git_status periodically to track your progress
6. When complete and pre-commit hooks pass, say "IMPLEMENTATION_COMPLETE"

Start by exploring the codebase structure.`,
      },
    ];

    let continueLoop = true;
    let iterationCount = 0;
    const maxIterations = parseInt(
      process.env.MAX_CLAUDE_ITERATIONS || "50",
      10
    ); // Prevent infinite loops

    // Track tool usage to detect if Claude is stuck
    const recentToolCalls: string[] = [];
    const maxRecentTools = 10;

    while (continueLoop && iterationCount < maxIterations) {
      iterationCount++;
      console.log(
        `\n--- Claude Iteration ${iterationCount}/${maxIterations} ---`
      );

      const response = await anthropic.messages.create({
        model: "claude-sonnet-4-20250514",
        max_tokens: 8000,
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
              block.input
            )}`;
            recentToolCalls.push(toolSignature);
            if (recentToolCalls.length > maxRecentTools) {
              recentToolCalls.shift();
            }

            const result = executeTool(
              block.name,
              block.input as Record<string, unknown>,
              codebasePath
            );

            console.log(
              `Result: ${result.substring(0, 200)}${
                result.length > 200 ? "..." : ""
              }`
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
              `⚠️  Warning: Claude may be stuck - only ${uniqueTools.size} unique tool patterns in last ${maxRecentTools} calls`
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
      } else {
        console.log("Unexpected stop reason, ending loop");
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
      "\n🔍 Running final pre-commit hook validation before committing..."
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
          `❌ Pre-commit hooks failed (attempt ${hookAttempts}/${maxHookAttempts}):`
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
            `\n--- Claude Fix Iteration ${i + 1}/${fixIterations} ---`
          );

          const fixResponse = await anthropic.messages.create({
            model: "claude-sonnet-4-20250514",
            max_tokens: 8000,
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
                  codebasePath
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
