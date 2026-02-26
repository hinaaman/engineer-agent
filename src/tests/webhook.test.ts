/**
 * Requires Node >= 22.3.0 for mock.module() support.
 * Switch with: nvm use 22
 */

// Set env vars before any imports (read at request-handling time, not module load time)
process.env.LINEAR_WEBHOOK_SECRET = "test-secret";
process.env.LINEAR_AGENT_USER_ID = "agent-user-123";

import { test, describe, mock, before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import type { AgentState } from "../agent/state.js";

// ── Mocks ─────────────────────────────────────────────────────────────────────

let runAgentCallCount = 0;
let lastRunAgentIssueId: string | null = null;

// Mock node functions so no real APIs or shell commands are invoked
await mock.module("../agent/nodes/linear.js", {
  namedExports: {
    fetchLinearIssue: async (state: AgentState): Promise<AgentState> => ({
      ...state,
      linearIssueTitle: "Test Issue",
      linearIssueDescription: "Test Description",
      linearIssueUrl: "https://linear.app/test/issue/123",
    }),
  },
});

await mock.module("../agent/nodes/claude-coder.js", {
  namedExports: {
    runClaude: async (state: AgentState): Promise<AgentState> => ({
      ...state,
      branchName: "agent/eng-123",
    }),
  },
});

await mock.module("../agent/nodes/github.js", {
  namedExports: {
    createPullRequest: async (state: AgentState): Promise<AgentState> => ({
      ...state,
      prUrl: "https://github.com/test/repo/pull/1",
      prNumber: 1,
    }),
  },
});

await mock.module("../agent/nodes/notify-pr-created.js", {
  namedExports: {
    notifyPRCreated: async (state: AgentState): Promise<AgentState> => ({
      ...state,
      slackMessageTs: "1234567890.123456",
    }),
  },
});

await mock.module("../agent/nodes/request-review.js", {
  namedExports: {
    requestReview: async (state: AgentState): Promise<AgentState> => state,
  },
});

await mock.module("../agent/nodes/address-comments.js", {
  namedExports: {
    addressComments: async (state: AgentState): Promise<AgentState> => ({
      ...state,
      reviewComplete: true,
    }),
  },
});

await mock.module("../agent/nodes/slack.js", {
  namedExports: {
    notifySlack: async (state: AgentState): Promise<AgentState> => state,
  },
});

// Mock runAgent at the graph level to track calls without invoking the real pipeline
await mock.module("../agent/graph.js", {
  namedExports: {
    runAgent: async (issueId: string): Promise<void> => {
      runAgentCallCount++;
      lastRunAgentIssueId = issueId;
    },
  },
});

// Import app AFTER mocks are registered
const { app } = await import("../webhooks/server.js");

// ── Helpers ───────────────────────────────────────────────────────────────────

function sign(body: string): string {
  return crypto
    .createHmac("sha256", process.env.LINEAR_WEBHOOK_SECRET!)
    .update(body)
    .digest("hex");
}

function post(
  server: http.Server,
  body: string,
  signature: string
): Promise<{ status: number; body: unknown }> {
  return new Promise((resolve, reject) => {
    const port = (server.address() as AddressInfo).port;
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port,
        path: "/webhooks/linear",
        method: "POST",
        headers: {
          "content-type": "application/json",
          "linear-signature": signature,
          "content-length": Buffer.byteLength(body),
        },
      },
      (res) => {
        let data = "";
        res.on("data", (chunk) => {
          data += chunk;
        });
        res.on("end", () =>
          resolve({ status: res.statusCode!, body: JSON.parse(data) })
        );
      }
    );
    req.on("error", reject);
    req.write(body);
    req.end();
  });
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe("POST /webhooks/linear", () => {
  let server: http.Server;

  const validPayload = JSON.stringify({
    type: "Issue",
    action: "update",
    data: { id: "ENG-123", assigneeId: process.env.LINEAR_AGENT_USER_ID },
  });

  before(() => {
    server = http.createServer(app);
    return new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve)
    );
  });

  after(() => {
    return new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  });

  test("valid webhook triggers agent", async () => {
    runAgentCallCount = 0;

    const body = validPayload;
    const res = await post(server, body, sign(body));

    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { ok: true });

    // Give the fire-and-forget call a tick to register
    await new Promise((r) => setImmediate(r));
    assert.equal(runAgentCallCount, 1);
    assert.equal(lastRunAgentIssueId, "ENG-123");
  });

  test("invalid signature returns 401", async () => {
    runAgentCallCount = 0;

    const res = await post(server, validPayload, "invalidsignature");

    assert.equal(res.status, 401);
    assert.equal(runAgentCallCount, 0);
  });

  test("webhook with wrong assignee does not trigger agent", async () => {
    runAgentCallCount = 0;

    const body = JSON.stringify({
      type: "Issue",
      action: "update",
      data: { id: "ENG-123", assigneeId: "someone-else" },
    });
    const res = await post(server, body, sign(body));

    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { ok: true });

    await new Promise((r) => setImmediate(r));
    assert.equal(runAgentCallCount, 0);
  });

  test("webhook with wrong type does not trigger agent", async () => {
    runAgentCallCount = 0;

    const body = JSON.stringify({
      type: "Comment",
      action: "update",
      data: { id: "ENG-123", assigneeId: process.env.LINEAR_AGENT_USER_ID },
    });
    const res = await post(server, body, sign(body));

    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { ok: true });

    await new Promise((r) => setImmediate(r));
    assert.equal(runAgentCallCount, 0);
  });
});
