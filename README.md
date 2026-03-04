# engineer-agent

An AI agent that polls for Linear issue assignments and autonomously implements them. The agent periodically checks for issues assigned to the agent user, then uses Claude (Anthropic API) to explore the codebase and write the code — then pushes a branch, opens a draft GitHub PR, and sends you a Slack DM when it's ready for review.

## How it works

```
Linear API polling (every 60s by default)
      │
      ▼
 fetchIssue          Fetch issue title, description, URL from Linear API
      │
      ▼
  writeCode          Claude explores the codebase using tool calls, writes
      │              the code, runs the linter, then commits and pushes
      │              a new branch: agent/{issue-title-slug}
      ▼
   openPR            Opens a draft GitHub pull request against main
      │
      ▼
 notifySlack         Sends you a Slack DM with the PR link
```

The agent polls Linear every 60 seconds (configurable via `LINEAR_POLL_INTERVAL_MS`) for issues assigned to the agent user. **Only issues assigned or updated AFTER the agent starts** are processed, preventing it from picking up old issues. When a new issue is detected, it triggers the pipeline. Each step passes state to the next. If any step sets `state.error`, the graph short-circuits to `END` (no PR, no Slack notification on error).

### Slack notifications

After the draft PR is created, the agent sends you a direct message on Slack with:

- The Linear issue title and link
- The GitHub PR link
- A reminder to review the draft PR and mark it as ready when satisfied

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
- **Linear API key** — for polling assigned issues (no admin access required)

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

### 4. Start the agent

```bash
npm start
```

The agent starts polling Linear every 60 seconds (or the interval specified in `LINEAR_POLL_INTERVAL_MS`). When you assign an issue to the agent user in Linear, it will be picked up on the next poll and the pipeline will start automatically.

### How new issues are detected

The agent only processes issues that are **assigned or updated AFTER the agent starts**. This prevents it from picking up old issues that were already assigned.

**To have the agent work on an existing issue:**

1. Make a small edit to the issue (e.g., add a comment or update the description)
2. The updated timestamp will trigger the agent to pick it up on the next poll

**To have the agent work on ALL currently assigned issues:**

- Restart the agent with a backdated start time (advanced users can modify `this.lastPollTime` in the constructor)

## Environment variables

| Variable                  | Description                                                                               |
| ------------------------- | ----------------------------------------------------------------------------------------- |
| `ANTHROPIC_API_KEY`       | Anthropic API key — used by Claude to write code                                          |
| `LINEAR_API_KEY`          | Linear personal API key — used to fetch issue details                                     |
| `LINEAR_AGENT_USER_ID`    | Linear user ID of the agent account — only issues assigned to this user trigger the agent |
| `LINEAR_POLL_INTERVAL_MS` | Polling interval in milliseconds (default: `60000` = 60 seconds)                          |
| `GITHUB_TOKEN`            | GitHub personal access token with `repo` scope — used to open PRs                         |
| `GITHUB_REPO`             | Target repository in `owner/repo` format (e.g. `acme/frontend`)                           |
| `SLACK_BOT_TOKEN`         | Slack bot OAuth token (`xoxb-…`) — used to send DMs                                       |
| `SLACK_USER_ID`           | Slack user ID to send notifications to (e.g. `U01234567`)                                 |
| `CODEBASE_PATH`           | Absolute path to the local repository Claude should edit                                  |

## npm scripts

| Script                 | Description                                   |
| ---------------------- | --------------------------------------------- |
| `npm start`            | Start the Linear polling agent                |
| `npm run dev`          | Start with hot reload (tsx watch)             |
| `npm test`             | Run integration tests (requires Node 22+)     |
| `npm run smoke:claude` | Check Anthropic API key and Claude responds   |
| `npm run smoke:linear` | Check Linear API key and list assigned issues |
| `npm run smoke:github` | Check GitHub token and list open PRs          |
| `npm run smoke:slack`  | Post a test message to Slack                  |
| `npm run smoke:all`    | Run all smoke tests in sequence               |

## Project structure

```
src/
├── main.ts                    # Entry point — starts Linear polling service
├── agent/
│   ├── state.ts               # AgentState interface + initialState()
│   ├── graph.ts               # LangGraph pipeline (fetchIssue → writeCode → openPR → notifySlack)
│   ├── nodes/
│   │   ├── linear.ts          # Fetch issue from Linear GraphQL API
│   │   ├── claude-coder.ts    # Claude tool-use loop — explores, writes, lints, commits
│   │   ├── github.ts          # Open draft GitHub PR via Octokit
│   │   └── slack.ts           # Send DM notification to Slack user
│   └── tools/
│       └── file-tools.ts      # Tool implementations (read/write/list/find/run/git)
├── polling/
│   └── linear-poller.ts       # Polls Linear API for newly assigned issues
├── smoke/
│   ├── claude.ts              # Smoke test: Claude API
│   ├── linear.ts              # Smoke test: Linear
│   ├── github.ts              # Smoke test: GitHub
│   └── slack.ts               # Smoke test: Slack
└── tests/
    └── webhook.test.ts        # Integration tests (legacy webhook tests)
```
