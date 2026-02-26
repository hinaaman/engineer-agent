import "dotenv/config";
import { Octokit } from "@octokit/rest";

const token = process.env.GITHUB_TOKEN;
const githubRepo = process.env.GITHUB_REPO;

if (!token) { console.error("GITHUB_TOKEN env var is not set"); process.exit(1); }
if (!githubRepo) { console.error("GITHUB_REPO env var is not set"); process.exit(1); }

const [owner, repo] = githubRepo.split("/");
if (!owner || !repo) {
  console.error(`GITHUB_REPO must be in "owner/repo" format, got: ${githubRepo}`);
  process.exit(1);
}

const octokit = new Octokit({ auth: token });

try {
  const { data: repoData } = await octokit.repos.get({ owner, repo });
  console.log(`Repo: ${repoData.full_name}`);
  console.log(`Default branch: ${repoData.default_branch}`);

  const { data: prs } = await octokit.pulls.list({ owner, repo, state: "open", per_page: 3 });
  if (prs.length === 0) {
    console.log("No open PRs");
  } else {
    console.log(`\nMost recent open PRs:`);
    for (const pr of prs) {
      console.log(`  #${pr.number} ${pr.title}\n  ${pr.html_url}`);
    }
  }

  console.log("\n✅ GitHub is working");
} catch (err: unknown) {
  const e = err as { status?: number; message?: string };
  console.error(`GitHub error ${e.status ?? ""}: ${e.message ?? err}`);
  console.error("Common issues: wrong token scope (needs 'repo') or incorrect GITHUB_REPO format");
  process.exit(1);
}
