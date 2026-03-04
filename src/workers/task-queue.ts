/**
 * Task queue with deduplication for managing Linear issues to process.
 * Ensures each issue is only processed once.
 */

export interface QueuedTask {
  issueId: string;
  addedAt: Date;
  priority: number; // Higher priority = processed first
}

export class TaskQueue {
  private queue: QueuedTask[] = [];
  private processing = new Set<string>();
  private completed = new Set<string>();

  /**
   * Add a task to the queue.
   * Returns true if added, false if already queued/processing/completed.
   */
  enqueue(issueId: string, priority: number = 0): boolean {
    // Skip if already in any state
    if (
      this.processing.has(issueId) ||
      this.completed.has(issueId) ||
      this.queue.some((t) => t.issueId === issueId)
    ) {
      return false;
    }

    const task: QueuedTask = {
      issueId,
      addedAt: new Date(),
      priority,
    };

    // Insert in priority order (higher priority first)
    const insertIndex = this.queue.findIndex((t) => t.priority < priority);
    if (insertIndex === -1) {
      this.queue.push(task);
    } else {
      this.queue.splice(insertIndex, 0, task);
    }

    console.log(
      `📥 Queued issue ${issueId} (priority: ${priority}, queue size: ${this.queue.length})`
    );
    return true;
  }

  /**
   * Get the next task from the queue.
   * Returns null if queue is empty.
   */
  dequeue(): QueuedTask | null {
    const task = this.queue.shift();
    if (task) {
      this.processing.add(task.issueId);
      console.log(
        `📤 Dequeued issue ${task.issueId} (remaining: ${this.queue.length})`
      );
    }
    return task ?? null;
  }

  /**
   * Mark a task as complete.
   */
  complete(issueId: string): void {
    this.processing.delete(issueId);
    this.completed.add(issueId);
    console.log(`✅ Completed issue ${issueId}`);
  }

  /**
   * Mark a task as failed (can be retried).
   */
  fail(issueId: string): void {
    this.processing.delete(issueId);
    console.log(`❌ Failed issue ${issueId} (removed from processing)`);
  }

  /**
   * Check if an issue is currently being processed.
   */
  isProcessing(issueId: string): boolean {
    return this.processing.has(issueId);
  }

  /**
   * Check if an issue has been completed.
   */
  isCompleted(issueId: string): boolean {
    return this.completed.has(issueId);
  }

  /**
   * Check if an issue is in any state (queued, processing, or completed).
   */
  isKnown(issueId: string): boolean {
    return (
      this.processing.has(issueId) ||
      this.completed.has(issueId) ||
      this.queue.some((t) => t.issueId === issueId)
    );
  }

  /**
   * Get current queue stats.
   */
  getStats(): {
    queued: number;
    processing: number;
    completed: number;
  } {
    return {
      queued: this.queue.length,
      processing: this.processing.size,
      completed: this.completed.size,
    };
  }

  /**
   * Get the number of items in the queue.
   */
  get size(): number {
    return this.queue.length;
  }

  /**
   * Check if the queue is empty.
   */
  get isEmpty(): boolean {
    return this.queue.length === 0;
  }

  /**
   * Clear completed tasks from memory (useful for long-running processes).
   */
  clearCompleted(): void {
    const count = this.completed.size;
    this.completed.clear();
    console.log(`🧹 Cleared ${count} completed tasks from memory`);
  }
}

