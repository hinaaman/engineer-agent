import "dotenv/config";

const token = process.env.GITHUB_TOKEN;

if (!token) {
  console.error("GITHUB_TOKEN env var is not set");
  process.exit(1);
}

console.log("🔍 Debugging GitHub access...\n");

// Check token scopes
console.log("1️⃣ Checking token scopes...");
const scopeResponse = await fetch("https://api.github.com/user", {
  headers: { Authorization: `token ${token}` },
});

const scopes = scopeResponse.headers.get("x-oauth-scopes");
console.log(`   Scopes: ${scopes || "none"}`);
console.log(`   Has 'repo' scope: ${scopes?.includes("repo") ? "✅ YES" : "❌ NO"}\n`);

// Get authenticated user
const userData = await scopeResponse.json();
console.log(`2️⃣ Authenticated as: ${userData.login}\n`);

// List accessible repos in the organization
console.log("3️⃣ Fetching repos in 'monte-carlo-data' organization...");
const orgReposResponse = await fetch(
  "https://api.github.com/orgs/monte-carlo-data/repos?per_page=100",
  {
    headers: { Authorization: `token ${token}` },
  }
);

if (orgReposResponse.ok) {
  const repos = await orgReposResponse.json();
  console.log(`   Found ${repos.length} repos:\n`);
  repos.forEach((repo: any) => {
    console.log(`   - ${repo.full_name} ${repo.private ? "(private)" : "(public)"}`);
  });
} else {
  console.log(`   ❌ Error ${orgReposResponse.status}: ${orgReposResponse.statusText}`);
  console.log(`   This might mean:`);
  console.log(`   - Token not authorized for SSO (if org uses it)`);
  console.log(`   - You don't have access to this organization`);
  console.log(`   - Organization name is incorrect\n`);
}

// Try to access the specific repo
console.log("\n4️⃣ Trying to access 'monte-carlo-data/frontend'...");
const repoResponse = await fetch(
  "https://api.github.com/repos/monte-carlo-data/frontend",
  {
    headers: { Authorization: `token ${token}` },
  }
);

if (repoResponse.ok) {
  const repo = await repoResponse.json();
  console.log(`   ✅ SUCCESS! Found: ${repo.full_name}`);
  console.log(`   Default branch: ${repo.default_branch}`);
  console.log(`   Private: ${repo.private}`);
} else {
  console.log(`   ❌ Error ${repoResponse.status}: ${repoResponse.statusText}`);
  const errorData = await repoResponse.json();
  console.log(`   Message: ${errorData.message}`);
}

