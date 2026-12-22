import { connect, migrate, seed } from "./index.ts";

const command = process.argv[2];
const db = await connect();
try {
  const applied = await migrate(db);
  console.log(applied.length ? `Applied ${applied.join(", ")}` : "Schema is up to date");
  if (command === "seed") {
    const result = await seed(db);
    if (!result) console.log("Demo workspace already exists, nothing to seed");
    else {
      console.log("Seeded demo workspace.");
      console.log(`  Sign in:     ${result.email} / ${result.password}`);
      console.log(`  Agent token: ${result.agentToken}  (shown once)`);
    }
  }
} finally {
  await db.close();
}
