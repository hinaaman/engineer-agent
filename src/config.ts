/**
 * Configuration module with dependency injection support.
 * Allows overriding config values for testing and parallel workers.
 */

export interface AgentConfig {
  // Codebase
  codebasePath: string;

  // Anthropic
  anthropicApiKey: string;
  maxClaudeIterations: number;

  // GitHub
  githubToken: string;
  githubRepo: string;

  // Slack
  slackBotToken: string;
  slackUserId: string;

  // Linear
  linearApiKey: string;
  linearAgentUserId: string;
  linearPollIntervalMs: number;
  linearIssuePrefix: string; // Only process issues with titles starting with this prefix (e.g., "[Agent]")

  // Parallelism
  workerPoolSize: number;
}

/**
 * Load configuration from environment variables.
 * Throws if required variables are missing.
 */
export function loadConfigFromEnv(): AgentConfig {
  const required = (key: string): string => {
    const value = process.env[key];
    if (!value) {
      throw new Error(`Required environment variable ${key} is not set`);
    }
    return value;
  };

  const optional = (key: string, defaultValue: string): string => {
    return process.env[key] || defaultValue;
  };

  return {
    codebasePath: required("CODEBASE_PATH"),
    anthropicApiKey: required("ANTHROPIC_API_KEY"),
    maxClaudeIterations: parseInt(optional("MAX_CLAUDE_ITERATIONS", "50"), 10),
    githubToken: required("GITHUB_TOKEN"),
    githubRepo: required("GITHUB_REPO"),
    slackBotToken: required("SLACK_BOT_TOKEN"),
    slackUserId: required("SLACK_USER_ID"),
    linearApiKey: required("LINEAR_API_KEY"),
    linearAgentUserId: required("LINEAR_AGENT_USER_ID"),
    linearPollIntervalMs: parseInt(
      optional("LINEAR_POLL_INTERVAL_MS", "60000"),
      10,
    ),
    linearIssuePrefix: optional("LINEAR_ISSUE_PREFIX", "[Agent]"),
    workerPoolSize: parseInt(optional("WORKER_POOL_SIZE", "3"), 10),
  };
}

/**
 * Create a test configuration with optional overrides.
 * Useful for smoke tests and unit tests.
 */
export function createTestConfig(overrides: Partial<AgentConfig>): AgentConfig {
  const baseConfig = loadConfigFromEnv();
  return {
    ...baseConfig,
    ...overrides,
  };
}

/**
 * Validate that a config has all required fields.
 * Returns an array of validation errors (empty if valid).
 */
export function validateConfig(config: Partial<AgentConfig>): string[] {
  const errors: string[] = [];
  const requiredFields: (keyof AgentConfig)[] = [
    "codebasePath",
    "anthropicApiKey",
    "githubToken",
    "githubRepo",
    "slackBotToken",
    "slackUserId",
    "linearApiKey",
    "linearAgentUserId",
  ];

  for (const field of requiredFields) {
    if (!config[field]) {
      errors.push(`Missing required config field: ${field}`);
    }
  }

  return errors;
}
