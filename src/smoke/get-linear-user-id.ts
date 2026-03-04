import "dotenv/config";

const apiKey = process.env.LINEAR_API_KEY;

if (!apiKey) {
  console.error("LINEAR_API_KEY env var is not set");
  process.exit(1);
}

const query = `
  query {
    viewer {
      id
      name
      email
    }
  }
`;

try {
  const res = await fetch("https://api.linear.app/graphql", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: apiKey },
    body: JSON.stringify({ query }),
  });

  if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);

  const data = (await res.json()) as {
    data?: { viewer?: { id: string; name: string; email: string } };
    errors?: Array<{ message: string }>;
  };

  if (data.errors?.length)
    throw new Error(data.errors.map((e) => e.message).join(", "));

  const viewer = data.data?.viewer;
  if (!viewer) throw new Error("Could not fetch viewer info");

  console.log("\n✅ Linear User Info:");
  console.log(`   Name: ${viewer.name}`);
  console.log(`   Email: ${viewer.email}`);
  console.log(`   User ID: ${viewer.id}`);
  console.log(
    `\nAdd this to your .env file:\nLINEAR_AGENT_USER_ID=${viewer.id}\n`
  );
} catch (err) {
  console.error("Linear error:", err instanceof Error ? err.message : err);
  process.exit(1);
}

