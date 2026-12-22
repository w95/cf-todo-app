import { connect, migrate } from "@baton/db";
import { buildApp } from "./app.ts";

const authSecret = process.env.AUTH_SECRET;
if (!authSecret) throw new Error("AUTH_SECRET is required. Copy .env.example to .env.");

const db = await connect();
await migrate(db);
const { app, service } = await buildApp(db, {
  authSecret,
  leaseTtlSeconds: Number(process.env.LEASE_TTL_SECONDS ?? 300),
  webOrigin: process.env.WEB_ORIGIN ?? "http://localhost:3000",
  logger: true,
});

const sweep = setInterval(() => {
  service.expireLeases().catch((err) => app.log.error(err, "lease sweep failed"));
}, 5_000);

app.addHook("onClose", async () => {
  clearInterval(sweep);
  await db.close();
});
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => void app.close());

await app.listen({ port: Number(process.env.API_PORT ?? 4000), host: "0.0.0.0" });
