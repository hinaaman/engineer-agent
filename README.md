# engineer-agent

An AI agent that watches for Linear issue assignments and autonomously implements them. When a Linear issue is assigned to the agent user, it uses Claude (Anthropic API) to explore the codebase and write the code — then pushes a branch, opens a GitHub PR, requests a review, addresses review comments and notifies Slack.

## How it works

```
Linear webhook
      │
      ▼
 fetchIssue          Fetch issue title, description, URL from Linear API
      │
      ▼
  writeCode          Claude explores the codebase using tool calls, writes
      │              the code, runs the linter, then commits and pushes
      │              a new branch: agent/{issue-title-slug}
      ▼
   openPR            Opens a GitHub pull request against main
      │
      ▼
notifyPRCreated      Posts to Slack: "PR created, self-review is being run..."
      │
      ▼
requestReview        Posts "auggie review" comment on the PR
      │              + Posts thread reply to Slack: "Auggie review triggered"
      ▼
addressComments      Waits for review, then Claude fixes non-false-positive
      │              comments. Loops up to 3 times until review is clean.
      │◄─────────────┘
      ▼
 notifySlack         Updates original Slack message with:
                     "✅ Self-review complete. Please review and merge!"
```

Each step passes state to the next. If any step sets `state.error`, the graph short-circuits to `END` (no PR, no Slack notification on error).

### Slack notifications

The agent posts Slack notifications at three key points:

1. **After PR creation** (`notifyPRCreated`): Posts a message announcing the PR is created and self-review is running
2. **When Auggie review is triggered** (`requestReview`): Posts a thread reply on the original message that Auggie has been triggered
3. **When review is complete** (`notifySlack`): Updates the original message to add "✅ Self-review complete. Please review and merge!"

### Self-review loop

After the PR is opened, the agent:

1. Posts `auggie review` comment to trigger automated review
2. Polls every 60 seconds for review completion (up to 10 minutes)
3. Fetches review comments from the PR
4. Uses Claude to analyze each comment:
   - **Valid issues**: Fixed by editing the files
   - **False positives**: Skipped with explanation
5. Pushes fixes and repeats (up to 3 iterations)
6. Once no comments remain or max iterations reached, updates Slack message for human review

### Claude's coding loop

`writeCode` runs a multi-turn conversation with `claude-sonnet-4-20250514`. Claude has six tools:

| Tool          | What it does                                  |
| ------------- | --------------------------------------------- |
| `list_files`  | List files in a directory                     |
| `find_files`  | Glob search for files by name pattern         |
| `read_file`   | Read a file's contents                        |
| `write_file`  | Create or overwrite a file                    |
| `run_command` | Run a shell command (used for `npm run lint`) |
| `git_status`  | Check which files were modified               |

Claude starts by exploring the project structure, writes the implementation, then iterates on linting errors until `npm run lint` passes with zero errors. It signals completion by including `IMPLEMENTATION_COMPLETE` in its final message. The loop runs for a maximum of 30 iterations, with up to 3 lint-fix attempts after the main loop.

## Prerequisites

- **Node.js 18+**
- **Anthropic API key** — for Claude to write code
- **[ngrok](https://ngrok.com)** — exposes the local server to Linear webhooks

## Setup

### 1. Clone and install

```bash
git clone <repo-url>
cd engineer-agent
npm install
```

### 2. Configure environment

```bash
cp .env.example .env
```

Fill in all values in `.env` — see [Environment variables](#environment-variables) below.

### 3. Run smoke tests

Verify your credentials before starting the server:

```bash
npm run smoke:claude    # Check Anthropic API key and Claude response
npm run smoke:linear    # Check Linear API key and agent user ID
npm run smoke:github    # Check GitHub token and repo access
npm run smoke:slack     # Post a test message to your Slack channel
```

### 4. Start the server

```bash
npm start
```

The server starts on port 8000 (or `PORT` if set) and listens at `POST /webhooks/linear`.

### 5. Expose with ngrok

```bash
ngrok http 8000
```

Copy the `https://` forwarding URL.

### 6. Create the Linear webhook

1. Go to **Linear → Settings → API → Webhooks → New webhook**
2. URL: `https://<your-ngrok-subdomain>.ngrok-free.app/webhooks/linear`
3. Signing secret: generate one and paste it into `LINEAR_WEBHOOK_SECRET` in `.env`
4. Resources: enable **Issues**
5. Save

From now on, assigning any issue to the agent user fires the webhook and starts the pipeline.

## Environment variables

| Variable                | Description                                                                               |
| ----------------------- | ----------------------------------------------------------------------------------------- |
| `ANTHROPIC_API_KEY`     | Anthropic API key — used by Claude to write code                                          |
| `LINEAR_API_KEY`        | Linear personal API key — used to fetch issue details                                     |
| `LINEAR_WEBHOOK_SECRET` | Signing secret from the Linear webhook settings — used to verify incoming payloads        |
| `LINEAR_AGENT_USER_ID`  | Linear user ID of the agent account — only issues assigned to this user trigger the agent |
| `GITHUB_TOKEN`          | GitHub personal access token with `repo` scope — used to open PRs                         |
| `GITHUB_REPO`           | Target repository in `owner/repo` format (e.g. `acme/frontend`)                           |
| `SLACK_BOT_TOKEN`       | Slack bot OAuth token (`xoxb-…`) — used to post notifications                             |
| `SLACK_CHANNEL_ID`      | Slack channel ID where the agent posts updates                                            |
| `CODEBASE_PATH`         | Absolute path to the local repository Claude should edit                                  |
| `PORT`                  | Port for the webhook server (default: `8000`)                                             |

## npm scripts

| Script                 | Description                                       |
| ---------------------- | ------------------------------------------------- |
| `npm start`            | Start the webhook server                          |
| `npm run dev`          | Start with hot reload (tsx watch)                 |
| `npm test`             | Run webhook integration tests (requires Node 22+) |
| `npm run smoke:claude` | Check Anthropic API key and Claude responds       |
| `npm run smoke:linear` | Check Linear API key and list assigned issues     |
| `npm run smoke:github` | Check GitHub token and list open PRs              |
| `npm run smoke:slack`  | Post a test message to Slack                      |
| `npm run smoke:all`    | Run all smoke tests in sequence                   |

## Project structure

```
src/
├── main.ts                    # Entry point — starts Express server on PORT
├── agent/
│   ├── state.ts               # AgentState interface + initialState()
│   ├── graph.ts               # LangGraph pipeline (fetchIssue → writeCode → openPR → requestReview → addressComments → notifySlack)
│   ├── nodes/
│   │   ├── linear.ts          # Fetch issue from Linear GraphQL API
│   │   ├── claude-coder.ts    # Claude tool-use loop — explores, writes, lints, commits
│   │   ├── github.ts          # Open GitHub PR via Octokit
│   │   ├── request-review.ts  # Post "auggie review" comment on PR
│   │   ├── address-comments.ts # Fetch review comments, use Claude to fix valid issues
│   │   └── slack.ts           # Post notification to Slack
│   └── tools/
│       └── file-tools.ts      # Tool implementations (read/write/list/find/run/git)
├── webhooks/
│   └── server.ts              # Express app — POST /webhooks/linear with HMAC verification
├── smoke/
│   ├── claude.ts              # Smoke test: Claude API
│   ├── linear.ts              # Smoke test: Linear
│   ├── github.ts              # Smoke test: GitHub
│   └── slack.ts               # Smoke test: Slack
└── tests/
    └── webhook.test.ts        # Integration tests for webhook signature + routing logic
```
