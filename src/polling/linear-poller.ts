import { WorkerPool } from "../workers/worker-pool.js";
import { AgentConfig } from "../config.js";
import { runAgent } from "../agent/graph.js";

const LINEAR_API_URL = "https://api.linear.app/graphql";

interface LinearIssue {
  id: string;
  title: string;
  description: string;
  url: string;
  state: { name: string };
  updatedAt: string;
}

const query = `
  query GetAssignedIssues($userId: ID!) {
    issues(
      filter: {
        assignee: { id: { eq: $userId } }
      }
      first: 50
      orderBy: updatedAt
    ) {
      nodes {
        id
        title
        description
        url
        state { name }
        updatedAt
      }
    }
  }
`;

export class LinearPoller {
  private intervalId: NodeJS.Timeout | null = null;
  private isPolling = false;
  private lastPollTime: Date;
  private workerPool: WorkerPool | null = null;

  constructor(private config: AgentConfig) {
    // Initialize lastPollTime to now, so we only pick up issues assigned AFTER the agent starts
    this.lastPollTime = new Date();
  }

  async start(): Promise<void> {
    const pollIntervalSec = this.config.linearPollIntervalMs / 1000;
    console.log(`Starting Linear poller (checking every ${pollIntervalSec}s)`);
    console.log(
      `Only processing issues assigned after: ${this.lastPollTime.toISOString()}`,
    );

    // Initialize worker pool for parallel processing
    this.workerPool = new WorkerPool(this.config, this.processIssue.bind(this));
    await this.workerPool.start();

    // Poll on interval (no initial poll - we only want NEW issues)
    this.intervalId = setInterval(() => {
      this.poll().catch((err) =>
        console.error(
          "Polling error:",
          err instanceof Error ? err.message : err,
        ),
      );
    }, this.config.linearPollIntervalMs);
  }

  async stop(): Promise<void> {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
      console.log("Linear poller stopped");
    }

    if (this.workerPool) {
      await this.workerPool.stop();
    }
  }

  /**
   * Process a single issue - called by the worker pool.
   */
  private async processIssue(
    issueId: string,
    codebasePath: string,
    _config: AgentConfig,
  ): Promise<void> {
    await runAgent(issueId, codebasePath);
  }

  private async poll(): Promise<void> {
    if (this.isPolling) {
      console.log("Previous poll still running, skipping...");
      return;
    }

    this.isPolling = true;

    try {
      const currentPollTime = new Date();
      const issues = await this.fetchAssignedIssues();

      // Filter for issues that are:
      // 1. Title starts with the configured prefix (e.g., "[Agent]")
      // 2. Not already known to the worker pool (queued, processing, or completed)
      // 3. In a "started" or "in progress" state (not done/cancelled)
      // 4. Updated after the last poll time (newly assigned or updated)
      const prefix = this.config.linearIssuePrefix;
      const newIssues = issues.filter((issue) => {
        const issueUpdatedAt = new Date(issue.updatedAt);
        const hasPrefix = prefix ? issue.title.startsWith(prefix) : true;
        return (
          hasPrefix &&
          !this.workerPool?.isKnown(issue.id) &&
          !["Done", "Canceled", "Cancelled"].includes(issue.state.name) &&
          issueUpdatedAt > this.lastPollTime
        );
      });

      if (newIssues.length > 0) {
        console.log(`Found ${newIssues.length} new issue(s) to process`);

        for (const issue of newIssues) {
          console.log(
            `[${issue.state.name}] ${issue.id}: ${issue.title} (updated: ${issue.updatedAt})`,
          );

          // Add to worker pool queue
          this.workerPool?.addTask(issue.id);
        }

        // Log current pool status
        const status = this.workerPool?.getStatus();
        if (status) {
          console.log(
            `📊 Pool status: ${status.workers.busy}/${status.workers.total} workers busy, ` +
              `${status.tasks.queued} queued, ${status.tasks.processing} processing`,
          );
        }
      } else {
        console.log("No new issues found");
      }

      // Update last poll time for next iteration
      this.lastPollTime = currentPollTime;
    } catch (err) {
      console.error(
        "Failed to poll Linear:",
        err instanceof Error ? err.message : err,
      );
    } finally {
      this.isPolling = false;
    }
  }

  private async fetchAssignedIssues(): Promise<LinearIssue[]> {
    const response = await fetch(LINEAR_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: this.config.linearApiKey,
      },
      body: JSON.stringify({
        query,
        variables: { userId: this.config.linearAgentUserId },
      }),
    });

    if (!response.ok) {
      throw new Error(`Linear API error: ${response.statusText}`);
    }

    const data = (await response.json()) as {
      data?: {
        issues?: {
          nodes: LinearIssue[];
        };
      };
      errors?: Array<{ message: string }>;
    };

    if (data.errors?.length) {
      throw new Error(`Linear GraphQL error: ${data.errors[0].message}`);
    }

    return data.data?.issues?.nodes ?? [];
  }
}
