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
  content: string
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
  dirPath: string = "."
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
export function runCommand(
  codebasePath: string,
  command: string
): ToolResult {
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
export function findFiles(
  codebasePath: string,
  pattern: string
): ToolResult {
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

