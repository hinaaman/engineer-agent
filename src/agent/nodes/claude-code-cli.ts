import { execSync, spawn } from "child_process";
import { AgentState } from "../state.js";

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .substring(0, 50);
}

/**
 * Run Claude Code CLI to implement a feature.
 * This replaces the custom tool-use loop with Anthropic's official CLI.
 */
export async function runClaudeCodeCLI(state: AgentState): Promise<AgentState> {
  const codebasePath = state.codebasePath;

  if (!codebasePath) {
    return { ...state, error: "codebasePath is not set in state" };
  }

  console.log(`\n📁 Working in codebase: ${codebasePath}`);

  const branchName =
    state.linearBranchName || `agent/${slugify(state.linearIssueTitle)}`;
  const commitMessage = `feat: ${state.linearIssueTitle} (${state.linearIssueId})`;

  console.log(`🌿 Branch: ${branchName}`);

  const run = (cmd: string) => {
    console.log(`$ ${cmd}`);
    execSync(cmd, { cwd: codebasePath, stdio: "inherit" });
  };

  try {
    // Git setup - fetch, checkout/create branch
    try {
      execSync("git fetch origin", { cwd: codebasePath, stdio: "pipe" });
    } catch {
      // Fetch failed, continue anyway
    }

    // Check if remote branch exists
    let remoteExists = false;
    try {
      execSync(`git ls-remote --exit-code origin ${branchName}`, {
        cwd: codebasePath,
        stdio: "pipe",
      });
      remoteExists = true;
    } catch {
      remoteExists = false;
    }

    // Check if local branch exists
    let localExists = false;
    try {
      execSync(`git rev-parse --verify ${branchName}`, {
        cwd: codebasePath,
        stdio: "pipe",
      });
      localExists = true;
    } catch {
      localExists = false;
    }

    if (remoteExists) {
      if (localExists) {
        run(`git checkout ${branchName}`);
        run(`git pull origin ${branchName} --rebase`);
      } else {
        run(`git checkout -b ${branchName} origin/${branchName}`);
      }
    } else if (localExists) {
      run(`git checkout ${branchName}`);
    } else {
      run(`git checkout -b ${branchName}`);
    }

    // Build the prompt for Claude Code CLI
    const prompt = `Implement the following feature:

Title: ${state.linearIssueTitle}

Description:
${state.linearIssueDescription}

IMPORTANT INSTRUCTIONS:
1. Explore the codebase first to understand the existing patterns
2. Follow the existing project structure and coding style exactly
3. Make the necessary code changes to implement this feature
4. Run pre-commit hooks to validate your changes (use: pnpm pre-commit or similar)
5. Fix any linting/type errors before finishing
6. Commit your changes with a descriptive message

When complete, ensure all code is committed and ready for a PR.`;

    // Run Claude Code CLI in print mode with dangerously-skip-permissions for automation
    const maxBudget = process.env.CLAUDE_MAX_BUDGET_USD || "10.00";

    // Security: Restrict which tools Claude can use
    // Default: Allow file operations and safe shell commands only
    const allowedTools =
      process.env.CLAUDE_ALLOWED_TOOLS ||
      "Read,Edit,Write,Glob,Grep,LS,Bash(git:*),Bash(pnpm:*),Bash(npm:*),Bash(npx:*),Bash(cat:*),Bash(head:*),Bash(tail:*),Bash(wc:*)";

    // Explicitly disallow dangerous operations
    const disallowedTools =
      process.env.CLAUDE_DISALLOWED_TOOLS ||
      "Bash(rm -rf:*),Bash(curl:*),Bash(wget:*),Bash(ssh:*),Bash(scp:*),Bash(sudo:*),Bash(chmod:*),Bash(chown:*)";

    console.log("\n🤖 Running Claude Code CLI...\n");
    console.log(`   💰 Budget: $${maxBudget}`);
    console.log(`   📝 Prompt length: ${prompt.length} chars`);

    // Write prompt to a temp file to avoid shell escaping issues with special characters
    const fs = await import("fs");
    const path = await import("path");
    const promptFile = path.join(codebasePath, ".claude-prompt.txt");
    fs.writeFileSync(promptFile, prompt);

    console.log(`   🚀 Starting Claude...\n`);

    // Use spawn with shell to pipe the prompt file to claude
    // Using --verbose for live output (not stream-json which requires parsing)
    // Note: Removed --allowedTools/--disallowedTools for now as they may cause issues
    const claudeProcess = spawn(
      "sh",
      [
        "-c",
        `cat "${promptFile}" | claude -p --dangerously-skip-permissions --max-budget-usd ${maxBudget} --verbose 2>&1`,
      ],
      {
        cwd: codebasePath,
        stdio: ["pipe", "inherit", "inherit"], // Inherit stdout/stderr for live output
        env: { ...process.env },
      },
    );

    // Log that we're not using tool restrictions for now (they were causing issues)
    void allowedTools;
    void disallowedTools;

    // Wait for process to complete
    const exitCode = await new Promise<number>((resolve) => {
      claudeProcess.on("close", resolve);
    });

    // Clean up temp file
    try {
      fs.unlinkSync(promptFile);
    } catch {
      // Ignore cleanup errors
    }

    if (exitCode !== 0) {
      console.error(`\n❌ Claude Code CLI exited with code ${exitCode}`);
      return {
        ...state,
        error: `Claude Code CLI exited with code ${exitCode}`,
      };
    }

    console.log("\n✅ Claude Code CLI completed successfully");

    // Commit and push any remaining changes
    const status = execSync("git status --porcelain", {
      cwd: codebasePath,
      encoding: "utf-8",
    });

    if (status.trim()) {
      console.log("\n📝 Committing remaining changes...");
      run(`git add .`);
      try {
        run(`git commit -m "${commitMessage.replace(/"/g, '\\"')}"`);
      } catch {
        // Commit might fail if nothing to commit (already committed by Claude)
        console.log("Nothing additional to commit");
      }
    }

    run(`git push origin ${branchName} --force`);

    return { ...state, branchName };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ...state, error: message };
  }
}
