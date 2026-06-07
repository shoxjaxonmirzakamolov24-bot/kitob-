import { db, usersTable } from "@workspace/db";
import { logger } from "../../artifacts/api-server/src/lib/logger";
import bcrypt from "bcryptjs";

async function seed() {
  logger.info("Seeding database...");

  const adminEmail = process.env["ADMIN_EMAIL"];
  const adminPassword = process.env["ADMIN_PASSWORD"];

  if (!adminEmail || !adminPassword) {
    logger.warn(
      "ADMIN_EMAIL or ADMIN_PASSWORD not set — skipping admin seed. Set both env vars and redeploy to create the admin account."
    );
    process.exit(0);
  }

  const hashedPassword = await bcrypt.hash(adminPassword, 10);

  const [admin] = await db
    .insert(usersTable)
    .values({
      email: adminEmail,
      password: hashedPassword,
      name: "Admin",
      role: "admin",
    })
    .onConflictDoNothing()
    .returning();

  if (admin) {
    logger.info({ email: admin.email }, "Admin user created");
  } else {
    logger.info("Admin user already exists, skipping");
  }

  logger.info("Seeding complete!");

  process.exit(0);
}

seed().catch((err) => {
  logger.error(err, "Seeding failed");
  process.exit(1);
});
