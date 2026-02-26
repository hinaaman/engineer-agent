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
1. This is a React + TypeScript project using Vite
2. ALL source files MUST be placed in the src/ directory (e.g., src/components/, src/contexts/, etc.)
3. First, explore the codebase structure using list_files and read_file to understand the existing patterns
4. Look for similar existing files to understand the coding style and patterns
5. Follow the existing project structure exactly
6. Remove ALL unused imports or variables - this is critical!
7. Ensure all code follows TypeScript best practices
8. After making changes, ALWAYS run 'npm run lint' (without --fix) to check for errors
9. If linting fails, read the error messages carefully and fix ALL issues by editing the files
10. Keep running 'npm run lint' until it passes with zero errors
11. Only after linting passes with zero errors, run 'npm run lint:fix' to apply auto-fixes
12. Then run 'npm run lint' one final time to verify everything is clean
13. Use git_status to verify what files you've changed
14. Make sure to read package.json, tsconfig.json, and eslint.config.js to understand the project setup

LINTING IS CRITICAL: The commit will fail if there are ANY linting errors. You MUST fix all linting errors before saying you're done.

When you're done implementing the feature and ALL linting passes with ZERO errors, respond with a message starting with "IMPLEMENTATION_COMPLETE".`;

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
        content:
          "Please implement the feature described in the system prompt. Start by exploring the codebase structure.",
      },
    ];

    let continueLoop = true;
    let iterationCount = 0;
    const maxIterations = 30; // Prevent infinite loops

    while (continueLoop && iterationCount < maxIterations) {
      iterationCount++;
      console.log(`\n--- Claude Iteration ${iterationCount} ---`);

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
          // Ask Claude to continue
          messages.push({
            role: "user",
            content: "Please continue with the implementation.",
          });
        }
      } else if (response.stop_reason === "tool_use") {
        // Execute tools
        const toolResults: Anthropic.ToolResultBlockParam[] = [];

        for (const block of response.content) {
          if (block.type === "tool_use") {
            console.log(`\nExecuting tool: ${block.name}`);
            console.log(`Input:`, JSON.stringify(block.input, null, 2));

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
      return {
        ...state,
        error: "Claude exceeded maximum iterations without completing",
      };
    }

    // Final verification: Run linting and give Claude a chance to fix errors
    console.log("\n🔍 Running final lint check before committing...");
    let lintAttempts = 0;
    const maxLintAttempts = 3;

    while (lintAttempts < maxLintAttempts) {
      try {
        execSync("npm run lint", {
          cwd: codebasePath,
          encoding: "utf-8",
          stdio: "pipe",
        });
        console.log("✅ Linting passed!");
        break; // Linting passed, exit loop
      } catch (lintError) {
        lintAttempts++;
        const err = lintError as { stdout?: string; stderr?: string };
        const lintOutput = err.stdout || err.stderr || "Unknown linting error";
        console.error(
          `❌ Linting failed (attempt ${lintAttempts}/${maxLintAttempts}):`
        );
        console.error(lintOutput);

        if (lintAttempts >= maxLintAttempts) {
          // Out of attempts, return error
          return {
            ...state,
            error: `Linting failed after ${maxLintAttempts} attempts:\n\n${lintOutput}`,
          };
        }

        // Ask Claude to fix the linting errors
        console.log("\n🔧 Asking Claude to fix linting errors...");
        messages.push({
          role: "user",
          content: `LINTING FAILED! You must fix these errors before we can commit:\n\n${lintOutput}\n\nPlease read the affected files, fix ALL the errors, and run 'npm run lint' again to verify. Common issues:\n- Unused imports or variables (remove them)\n- Missing imports (add them)\n- Type errors (fix the types)\n\nFix all errors now.`,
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
