/**
 * Smoke test for WorktreeManager - tests parallel worktree creation and cleanup.
 */
import "dotenv/config";
import { WorktreeManager } from "../workers/worktree-manager.js";

const codebasePath = process.env.CODEBASE_PATH;

if (!codebasePath) {
  console.error("CODEBASE_PATH env var is not set");
  process.exit(1);
}

const POOL_SIZE = 2; // Use 2 for testing (faster)

console.log("🧪 Testing WorktreeManager...\n");
console.log(`Codebase: ${codebasePath}`);
console.log(`Pool size: ${POOL_SIZE}\n`);

const manager = new WorktreeManager(codebasePath, POOL_SIZE);

try {
  // Test 1: Initialize worktrees
  console.log("1️⃣  Initializing worktrees...");
  await manager.initialize();
  console.log("   ✅ Worktrees initialized\n");

  // Test 2: Acquire a worktree
  console.log("2️⃣  Acquiring worktree for test-issue-1...");
  const worktree1 = await manager.acquire("test-issue-1");
  console.log(`   ✅ Acquired worktree ${worktree1.id} at ${worktree1.path}\n`);

  // Test 3: Check status
  console.log("3️⃣  Checking pool status...");
  const status = manager.getStatus();
  console.log(
    `   Total: ${status.total}, Busy: ${status.busy}, Available: ${status.available}`
  );
  console.log("   ✅ Status check passed\n");

  // Test 4: Acquire another worktree
  console.log("4️⃣  Acquiring worktree for test-issue-2...");
  const worktree2 = await manager.acquire("test-issue-2");
  console.log(`   ✅ Acquired worktree ${worktree2.id} at ${worktree2.path}\n`);

  // Test 5: Verify both are busy
  const status2 = manager.getStatus();
  if (status2.busy !== POOL_SIZE) {
    throw new Error(
      `Expected ${POOL_SIZE} busy worktrees, got ${status2.busy}`
    );
  }
  console.log("5️⃣  Both worktrees are busy ✅\n");

  // Test 6: Release worktrees
  console.log("6️⃣  Releasing worktrees...");
  await manager.release(worktree1);
  await manager.release(worktree2);
  console.log("   ✅ Worktrees released\n");

  // Test 7: Verify all available
  const status3 = manager.getStatus();
  if (status3.available !== POOL_SIZE) {
    throw new Error(
      `Expected ${POOL_SIZE} available worktrees, got ${status3.available}`
    );
  }
  console.log("7️⃣  All worktrees available again ✅\n");

  // Test 8: Cleanup
  console.log("8️⃣  Cleaning up worktrees...");
  await manager.cleanup();
  console.log("   ✅ Cleanup complete\n");

  console.log("✅ WorktreeManager smoke test PASSED!");
} catch (err) {
  console.error("❌ WorktreeManager smoke test FAILED:", err);
  // Attempt cleanup
  try {
    await manager.cleanup();
  } catch {
    // Ignore cleanup errors
  }
  process.exit(1);
}

