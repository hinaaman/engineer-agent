/**
 * Smoke test for TaskQueue - tests queueing and deduplication.
 */
import { TaskQueue } from "../workers/task-queue.js";

console.log("🧪 Testing TaskQueue...\n");

const queue = new TaskQueue();

// Test 1: Enqueue tasks
console.log("1️⃣  Enqueueing tasks...");
const added1 = queue.enqueue("issue-1");
const added2 = queue.enqueue("issue-2", 10); // Higher priority
const added3 = queue.enqueue("issue-3", 5);
console.log(`   Added issue-1: ${added1}`);
console.log(`   Added issue-2 (priority 10): ${added2}`);
console.log(`   Added issue-3 (priority 5): ${added3}`);
console.log("   ✅ Tasks enqueued\n");

// Test 2: Check queue size
console.log("2️⃣  Checking queue size...");
if (queue.size !== 3) {
  throw new Error(`Expected 3 tasks, got ${queue.size}`);
}
console.log(`   Queue size: ${queue.size} ✅\n`);

// Test 3: Dequeue (should get highest priority first)
console.log("3️⃣  Dequeueing (should get highest priority first)...");
const task1 = queue.dequeue();
if (!task1 || task1.issueId !== "issue-2") {
  throw new Error(`Expected issue-2 (highest priority), got ${task1?.issueId}`);
}
console.log(`   Dequeued: ${task1.issueId} (priority ${task1.priority}) ✅\n`);

// Test 4: Check processing state
console.log("4️⃣  Checking processing state...");
if (!queue.isProcessing("issue-2")) {
  throw new Error("issue-2 should be processing");
}
console.log("   issue-2 is processing ✅\n");

// Test 5: Try to add duplicate (should fail)
console.log("5️⃣  Trying to add duplicate (should fail)...");
const addedDupe = queue.enqueue("issue-2");
if (addedDupe) {
  throw new Error("Should not be able to add duplicate");
}
console.log("   Duplicate rejected ✅\n");

// Test 6: Complete a task
console.log("6️⃣  Completing task...");
queue.complete("issue-2");
if (!queue.isCompleted("issue-2")) {
  throw new Error("issue-2 should be completed");
}
console.log("   issue-2 completed ✅\n");

// Test 7: Try to add completed task (should fail)
console.log("7️⃣  Trying to add completed task (should fail)...");
const addedCompleted = queue.enqueue("issue-2");
if (addedCompleted) {
  throw new Error("Should not be able to add completed task");
}
console.log("   Completed task rejected ✅\n");

// Test 8: Check stats
console.log("8️⃣  Checking stats...");
const stats = queue.getStats();
console.log(
  `   Queued: ${stats.queued}, Processing: ${stats.processing}, Completed: ${stats.completed}`
);
if (stats.queued !== 2 || stats.processing !== 0 || stats.completed !== 1) {
  throw new Error("Stats don't match expected values");
}
console.log("   Stats correct ✅\n");

// Test 9: Clear completed
console.log("9️⃣  Clearing completed tasks...");
queue.clearCompleted();
const addedAgain = queue.enqueue("issue-2"); // Should work now
if (!addedAgain) {
  throw new Error("Should be able to add task after clearing completed");
}
console.log("   Completed cleared, can re-add ✅\n");

console.log("✅ TaskQueue smoke test PASSED!");

