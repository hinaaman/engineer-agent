/**
 * Worker pool that orchestrates parallel task processing.
 * Coordinates worktrees, task queue, and agent execution.
 */

import { WorktreeManager, Worktree } from "./worktree-manager.js";
import { TaskQueue } from "./task-queue.js";
import { AgentConfig } from "../config.js";

export type TaskProcessor = (
  issueId: string,
  codebasePath: string,
  config: AgentConfig
) => Promise<void>;

export class WorkerPool {
  private worktreeManager: WorktreeManager;
  private taskQueue: TaskQueue;
  private running = false;
  private workerPromises: Promise<void>[] = [];

  constructor(
    private config: AgentConfig,
    private taskProcessor: TaskProcessor
  ) {
    this.worktreeManager = new WorktreeManager(
      config.codebasePath,
      config.workerPoolSize
    );
    this.taskQueue = new TaskQueue();
  }

  /**
   * Start the worker pool.
   * Initializes worktrees and starts worker loops.
   */
  async start(): Promise<void> {
    console.log(
      `\n🚀 Starting worker pool with ${this.config.workerPoolSize} parallel workers`
    );

    await this.worktreeManager.initialize();
    this.running = true;

    // Start worker loops (one per worktree)
    for (let i = 0; i < this.config.workerPoolSize; i++) {
      const workerPromise = this.runWorkerLoop(i);
      this.workerPromises.push(workerPromise);
    }

    console.log("✅ Worker pool started\n");
  }

  /**
   * Add an issue to the processing queue.
   */
  addTask(issueId: string, priority: number = 0): boolean {
    return this.taskQueue.enqueue(issueId, priority);
  }

  /**
   * Check if an issue is known (queued, processing, or completed).
   */
  isKnown(issueId: string): boolean {
    return this.taskQueue.isKnown(issueId);
  }

  /**
   * Get current pool status.
   */
  getStatus(): {
    workers: { total: number; busy: number; available: number; queued: number };
    tasks: { queued: number; processing: number; completed: number };
  } {
    return {
      workers: this.worktreeManager.getStatus(),
      tasks: this.taskQueue.getStats(),
    };
  }

  /**
   * Stop the worker pool gracefully.
   * Waits for in-progress tasks to complete.
   */
  async stop(): Promise<void> {
    console.log("\n🛑 Stopping worker pool...");
    this.running = false;

    // Wait for all workers to finish their current tasks
    await Promise.all(this.workerPromises);

    // Cleanup worktrees
    await this.worktreeManager.cleanup();

    console.log("✅ Worker pool stopped\n");
  }

  /**
   * Main worker loop - runs continuously, processing tasks as they arrive.
   */
  private async runWorkerLoop(workerId: number): Promise<void> {
    console.log(`  Worker ${workerId} started`);

    while (this.running) {
      const task = this.taskQueue.dequeue();

      if (!task) {
        // No tasks, wait a bit before checking again
        await this.sleep(1000);
        continue;
      }

      let worktree: Worktree | null = null;

      try {
        // Acquire a worktree for this task
        worktree = await this.worktreeManager.acquire(task.issueId);

        console.log(
          `\n🔧 Worker ${workerId} processing issue ${task.issueId} in ${worktree.path}`
        );

        // Process the task with the worktree path
        await this.taskProcessor(task.issueId, worktree.path, this.config);

        // Mark as complete
        this.taskQueue.complete(task.issueId);
      } catch (err) {
        console.error(
          `❌ Worker ${workerId} failed on issue ${task.issueId}:`,
          err instanceof Error ? err.message : err
        );
        this.taskQueue.fail(task.issueId);
      } finally {
        // Release the worktree back to the pool
        if (worktree) {
          await this.worktreeManager.release(worktree);
        }
      }
    }

    console.log(`  Worker ${workerId} stopped`);
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}

