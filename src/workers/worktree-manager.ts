/**
 * Manages a pool of git worktrees for parallel task processing.
 * Each worktree is an isolated copy of the repository that can be
 * worked on independently.
 */

import { execSync } from "child_process";
import { existsSync, mkdirSync, rmSync } from "fs";
import { join } from "path";

export interface Worktree {
  id: number;
  path: string;
  busy: boolean;
  currentIssueId: string | null;
}

type WorktreeResolver = (worktree: Worktree) => void;

export class WorktreeManager {
  private worktrees: Worktree[] = [];
  private waitQueue: WorktreeResolver[] = [];
  private worktreeBasePath: string;
  private initialized = false;

  constructor(
    private mainRepoPath: string,
    private poolSize: number = 3,
  ) {
    this.worktreeBasePath = join("/tmp", "engineer-agent-workers");
  }

  /**
   * Initialize the pool of worktrees.
   * Creates `poolSize` worktrees from the main repository.
   */
  async initialize(): Promise<void> {
    if (this.initialized) {
      console.log("WorktreeManager already initialized");
      return;
    }

    console.log(
      `Initializing ${this.poolSize} worktrees from ${this.mainRepoPath}`,
    );

    // Create base directory if it doesn't exist
    if (!existsSync(this.worktreeBasePath)) {
      mkdirSync(this.worktreeBasePath, { recursive: true });
    }

    // Clean up any stale worktrees from previous runs
    await this.cleanupStaleWorktrees();

    // Create worktrees
    for (let i = 0; i < this.poolSize; i++) {
      const worktreePath = join(this.worktreeBasePath, `worker-${i}`);
      await this.createWorktree(i, worktreePath);
    }

    this.initialized = true;
    console.log(`✅ WorktreeManager initialized with ${this.poolSize} workers`);
  }

  private async createWorktree(id: number, path: string): Promise<void> {
    // Remove if exists (clean slate)
    if (existsSync(path)) {
      console.log(`  Removing existing worktree at ${path}`);
      try {
        execSync(`git worktree remove --force "${path}"`, {
          cwd: this.mainRepoPath,
          stdio: "pipe",
        });
      } catch {
        // Worktree might not be registered, just remove the directory
        rmSync(path, { recursive: true, force: true });
      }
    }

    // Get the default branch name
    const defaultBranch = this.getDefaultBranch();

    // Create new worktree with detached HEAD at the default branch
    // This allows multiple worktrees to start from the same commit
    console.log(`  Creating worktree ${id} at ${path}`);
    execSync(`git worktree add --detach "${path}" origin/${defaultBranch}`, {
      cwd: this.mainRepoPath,
      stdio: "pipe",
    });

    this.worktrees.push({
      id,
      path,
      busy: false,
      currentIssueId: null,
    });
  }

  private getDefaultBranch(): string {
    try {
      const result = execSync(
        "git symbolic-ref refs/remotes/origin/HEAD --short",
        {
          cwd: this.mainRepoPath,
          encoding: "utf-8",
          stdio: "pipe",
        },
      );
      return result.trim().replace("origin/", "");
    } catch {
      // Fallback to main
      return "main";
    }
  }

  private async cleanupStaleWorktrees(): Promise<void> {
    try {
      // Prune any stale worktrees
      execSync("git worktree prune", {
        cwd: this.mainRepoPath,
        stdio: "pipe",
      });
    } catch (err) {
      console.warn("Warning: Could not prune worktrees:", err);
    }
  }

  /**
   * Acquire an available worktree for processing.
   * If no worktrees are available, waits until one is released.
   */
  async acquire(issueId: string): Promise<Worktree> {
    // Find first available worktree
    const available = this.worktrees.find((w) => !w.busy);

    if (available) {
      available.busy = true;
      available.currentIssueId = issueId;
      await this.resetWorktree(available);
      console.log(
        `Worker ${available.id} acquired for issue ${issueId} at ${available.path}`,
      );
      return available;
    }

    // No available worktree, wait for one
    console.log(`All workers busy, queuing issue ${issueId}`);
    return new Promise((resolve) => {
      this.waitQueue.push(async (worktree: Worktree) => {
        worktree.currentIssueId = issueId;
        await this.resetWorktree(worktree);
        console.log(
          `Worker ${worktree.id} acquired for issue ${issueId} at ${worktree.path}`,
        );
        resolve(worktree);
      });
    });
  }

  /**
   * Reset a worktree to clean state at the latest commit of the default branch.
   */
  private async resetWorktree(worktree: Worktree): Promise<void> {
    const defaultBranch = this.getDefaultBranch();

    // First, fetch the latest from origin
    execSync("git fetch origin", {
      cwd: worktree.path,
      stdio: "pipe",
    });

    // Clean up any local changes
    execSync("git checkout -- .", {
      cwd: worktree.path,
      stdio: "pipe",
    });

    // Clean untracked files
    execSync("git clean -fd", {
      cwd: worktree.path,
      stdio: "pipe",
    });

    // Reset to the latest commit on origin's default branch (detached HEAD)
    execSync(`git checkout origin/${defaultBranch}`, {
      cwd: worktree.path,
      stdio: "pipe",
    });
  }

  /**
   * Release a worktree back to the pool after task completion.
   */
  async release(worktree: Worktree): Promise<void> {
    console.log(
      `Worker ${worktree.id} released (was processing ${worktree.currentIssueId})`,
    );

    worktree.busy = false;
    worktree.currentIssueId = null;

    // If there are waiting tasks, assign this worktree to the next one
    if (this.waitQueue.length > 0) {
      const nextResolver = this.waitQueue.shift()!;
      worktree.busy = true;
      await nextResolver(worktree);
    }
  }

  /**
   * Get current status of all worktrees.
   */
  getStatus(): {
    total: number;
    busy: number;
    available: number;
    queued: number;
  } {
    const busy = this.worktrees.filter((w) => w.busy).length;
    return {
      total: this.worktrees.length,
      busy,
      available: this.worktrees.length - busy,
      queued: this.waitQueue.length,
    };
  }

  /**
   * Clean up all worktrees on shutdown.
   */
  async cleanup(): Promise<void> {
    console.log("Cleaning up worktrees...");

    for (const worktree of this.worktrees) {
      try {
        execSync(`git worktree remove --force "${worktree.path}"`, {
          cwd: this.mainRepoPath,
          stdio: "pipe",
        });
        console.log(`  Removed worktree ${worktree.id}`);
      } catch (err) {
        console.warn(
          `  Warning: Could not remove worktree ${worktree.id}:`,
          err,
        );
        // Try to remove directory directly
        try {
          rmSync(worktree.path, { recursive: true, force: true });
        } catch {
          // Ignore
        }
      }
    }

    // Prune worktree references
    try {
      execSync("git worktree prune", {
        cwd: this.mainRepoPath,
        stdio: "pipe",
      });
    } catch {
      // Ignore
    }

    this.worktrees = [];
    this.initialized = false;
    console.log("✅ Worktrees cleaned up");
  }
}
