import app from "./app";
import { logger } from "./lib/logger";
import { db, usersTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import bcrypt from "bcryptjs";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

async function ensureAdminExists() {
  const adminEmail = process.env["ADMIN_EMAIL"];
  const adminPassword = process.env["ADMIN_PASSWORD"];

  if (!adminEmail || !adminPassword) {
    logger.warn(
      "ADMIN_EMAIL or ADMIN_PASSWORD not set — skipping automatic admin bootstrap"
    );
    return;
  }

  try {
    const [existing] = await db
      .select({ id: usersTable.id })
      .from(usersTable)
      .where(eq(usersTable.email, adminEmail));

    if (!existing) {
      const hashed = await bcrypt.hash(adminPassword, 10);
      await db.insert(usersTable).values({
        email: adminEmail,
        password: hashed,
        name: "Admin",
        role: "admin",
      });
      logger.info({ email: adminEmail }, "Admin user created automatically");
    }
  } catch (err) {
    logger.warn({ err }, "Could not ensure admin user exists");
  }
}

app.listen(port, async (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");
  await ensureAdminExists();
  startKeepAlive();
});

function startKeepAlive() {
  // Only run self-ping in production (Render.com) to prevent sleep
  if (process.env.NODE_ENV !== "production") return;

  const selfUrl = process.env.RENDER_EXTERNAL_URL;
  if (!selfUrl) return;

  const INTERVAL_MS = 14 * 60 * 1000; // 14 minutes

  setInterval(async () => {
    try {
      await fetch(`${selfUrl}/api/healthz`, { signal: AbortSignal.timeout(10_000) });
      logger.info("Keep-alive ping sent");
    } catch (err) {
      logger.warn({ err }, "Keep-alive ping failed");
    }
  }, INTERVAL_MS);

  logger.info({ selfUrl, intervalMin: 14 }, "Keep-alive started");
}
