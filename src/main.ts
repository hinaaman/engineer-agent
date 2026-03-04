import "dotenv/config";
import { LinearPoller } from "./polling/linear-poller.js";
import { loadConfigFromEnv, validateConfig } from "./config.js";

// Load and validate configuration
let config;
try {
  config = loadConfigFromEnv();
  const errors = validateConfig(config);
  if (errors.length > 0) {
    console.error("Configuration errors:");
    errors.forEach((err) => console.error(`  - ${err}`));
    process.exit(1);
  }
} catch (err) {
  console.error(
    "Failed to load configuration:",
    err instanceof Error ? err.message : err,
  );
  process.exit(1);
}

console.log("Engineer Agent starting...");
console.log(`  Codebase: ${config.codebasePath}`);
console.log(`  Workers: ${config.workerPoolSize}`);
console.log(`  Poll interval: ${config.linearPollIntervalMs / 1000}s`);
console.log(
  `  Issue prefix: "${config.linearIssuePrefix}" (only issues with titles starting with this will be processed)`,
);

const poller = new LinearPoller(config);

// Start the poller (which initializes the worker pool)
poller.start().catch((err) => {
  console.error("Failed to start poller:", err);
  process.exit(1);
});

// Graceful shutdown
async function shutdown(): Promise<void> {
  console.log("\nShutting down...");
  await poller.stop();
  process.exit(0);
}

process.on("SIGINT", () => {
  shutdown();
});

process.on("SIGTERM", () => {
  shutdown();
});
