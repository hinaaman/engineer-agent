import { readFileSync, writeFileSync, readdirSync, statSync } from "fs";
import { join, relative } from "path";
import { execSync, execFileSync } from "child_process";

export interface ToolResult {
  success: boolean;
  output?: string;
  error?: string;
}

/**
 * Read a file from the codebase
 */
export function readFile(codebasePath: string, filePath: string): ToolResult {
  try {
    const fullPath = join(codebasePath, filePath);
    const content = readFileSync(fullPath, "utf-8");
    return {
      success: true,
      output: content,
    };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * Write content to a file (creates or overwrites)
 */
export function writeFile(
  codebasePath: string,
  filePath: string,
  content: string,
): ToolResult {
  try {
    const fullPath = join(codebasePath, filePath);
    writeFileSync(fullPath, content, "utf-8");
    return {
      success: true,
      output: `Successfully wrote to ${filePath}`,
    };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * List files in a directory
 */
export function listFiles(
  codebasePath: string,
  dirPath: string = ".",
): ToolResult {
  try {
    const fullPath = join(codebasePath, dirPath);
    const entries = readdirSync(fullPath);
    const details = entries.map((entry) => {
      const entryPath = join(fullPath, entry);
      const stats = statSync(entryPath);
      return {
        name: entry,
        type: stats.isDirectory() ? "directory" : "file",
        path: relative(codebasePath, entryPath),
      };
    });
    return {
      success: true,
      output: JSON.stringify(details, null, 2),
    };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * Run a shell command in the codebase directory
 */
export function runCommand(codebasePath: string, command: string): ToolResult {
  try {
    const output = execSync(command, {
      cwd: codebasePath,
      encoding: "utf-8",
      stdio: "pipe",
    });
    return {
      success: true,
      output,
    };
  } catch (error) {
    const err = error as { stdout?: string; stderr?: string; message: string };
    return {
      success: false,
      error: err.stderr || err.message,
      output: err.stdout,
    };
  }
}

/**
 * Search for files matching a pattern
 */
export function findFiles(codebasePath: string, pattern: string): ToolResult {
  try {
    const output = execFileSync("find", [".", "-name", pattern, "-type", "f"], {
      cwd: codebasePath,
      encoding: "utf-8",
    });
    return {
      success: true,
      output,
    };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * Get git status
 */
export function gitStatus(codebasePath: string): ToolResult {
  try {
    const output = execSync("git status --short", {
      cwd: codebasePath,
      encoding: "utf-8",
    });
    return {
      success: true,
      output,
    };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * Extract ESLint errors from lint-staged output
 * Helps identify the actual linting errors from the verbose output
 */
function extractLintErrors(output: string): string {
  const lines = output.split("\n");
  const errorLines: string[] = [];
  let inErrorSection = false;

  for (const line of lines) {
    // Look for file paths with line numbers (typical ESLint error format)
    // e.g., "/path/to/file.ts:10:5" or "file.ts(10,5)"
    if (
      line.match(/\.(ts|tsx|js|jsx):\d+:\d+/) ||
      line.match(/\.(ts|tsx|js|jsx)\(\d+,\d+\)/) ||
      line.includes("error ") ||
      line.includes("warning ")
    ) {
      inErrorSection = true;
      errorLines.push(line);
    } else if (inErrorSection && line.trim()) {
      // Continue capturing lines that are part of the error message
      errorLines.push(line);
    } else if (inErrorSection && !line.trim()) {
      // Empty line might indicate end of error section
      inErrorSection = false;
    }
  }

  return errorLines.length > 0 ? errorLines.join("\n") : "";
}

/**
 * Run pre-commit hooks on staged files
 * This runs the actual pre-commit validation (lint-staged, prettier, eslint, etc.)
 */
export function runPreCommitHooks(codebasePath: string): ToolResult {
  try {
    // First, stage all modified files
    execSync("git add -A", {
      cwd: codebasePath,
      encoding: "utf-8",
      stdio: "pipe",
    });

    // Run lint-staged which is what the pre-commit hook does
    // Try different lint-staged commands in order of likelihood
    const lintStagedCommands = [
      "pnpm lint:staged", // Common alias in monorepos (colon style)
      "pnpm lint-staged --verbose", // Direct lint-staged via pnpm
      "npm run lint:staged", // npm alias
      "npx lint-staged --verbose", // Fallback to npx
    ];

    let output = "";
    let commandSucceeded = false;

    for (const cmd of lintStagedCommands) {
      try {
        output = execSync(cmd, {
          cwd: codebasePath,
          encoding: "utf-8",
          stdio: "pipe",
        });
        commandSucceeded = true;
        break; // Command succeeded, exit loop
      } catch (cmdError) {
        const err = cmdError as { stderr?: string; message: string };
        // Check if this is a "command not found" error vs an actual lint failure
        const isCommandNotFound =
          err.message?.includes("not found") ||
          err.stderr?.includes("not found") ||
          err.message?.includes("ERR_PNPM_RECURSIVE_EXEC_FIRST_FAIL");

        if (!isCommandNotFound) {
          // This is an actual lint failure, not a missing command
          throw cmdError;
        }
        // Command not found, try next one
      }
    }

    if (!commandSucceeded) {
      // No lint-staged command found - skip linting gracefully
      console.log(
        "⚠️ No lint-staged command found, skipping pre-commit validation",
      );
      return {
        success: true,
        output: "✓ Pre-commit hooks skipped (no lint-staged configured)",
      };
    }

    return {
      success: true,
      output: output || "✓ Pre-commit hooks passed",
    };
  } catch (error) {
    const err = error as { stdout?: string; stderr?: string; message: string };

    // Combine stdout and stderr to get complete error information
    // lint-staged outputs workflow to stdout and actual errors might be in both
    const stdout = err.stdout || "";
    const stderr = err.stderr || "";

    // Try to extract just the linting errors for clarity
    const extractedErrors = extractLintErrors(stdout);

    // Build a comprehensive error message
    let errorMessage = "";

    // If we found specific lint errors, highlight them first
    if (extractedErrors) {
      errorMessage += "=== LINTING ERRORS ===\n";
      errorMessage += extractedErrors;
      errorMessage += "\n\n=== FULL OUTPUT ===\n";
    }

    // Include full output for complete context
    if (stdout) {
      errorMessage += stdout;
    }

    if (stderr && stderr !== stdout) {
      if (errorMessage) errorMessage += "\n\n";
      errorMessage += "=== STDERR ===\n" + stderr;
    }

    // If we still don't have a good error message, use the generic message
    if (!errorMessage) {
      errorMessage = err.message;
    }

    return {
      success: false,
      error: errorMessage,
      output: stdout,
    };
  }
}
