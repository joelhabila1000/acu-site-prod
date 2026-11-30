// Read-only probe of the production MySQL database.
// Confirms: connection works, schema is present, and the admin account is
// intact (password hash still verifies against a supplied password).
// It NEVER writes, never seeds, never resets.
const path = require("path");
require(path.join(__dirname, "..", "src", "loadEnv"));

const bcrypt = require("bcryptjs");
const { PrismaClient } = require("@prisma/client");

const prisma = new PrismaClient();

async function main() {
  const url = process.env.DATABASE_URL || "";
  const scheme = url.split("://")[0];
  const host = (url.match(/@([^/:]+)/) || [])[1] || "?";
  const db = (url.match(/\/([^/?]+)(\?|$)/) || [])[1] || "?";
  console.log(`target: scheme=${scheme} host=${host} db=${db}`);

  const users = await prisma.user.findMany({
    select: {
      id: true,
      name: true,
      username: true,
      email: true,
      status: true,
      passwordHash: true,
      role: { select: { name: true } },
    },
  });

  console.log(`users: ${users.length}`);
  for (const u of users) {
    const looksHashed = /^\$2[aby]\$/.test(u.passwordHash || "");
    console.log(
      `  #${u.id} ${u.username || "(no username)"} <${u.email}> ` +
        `status=${u.status} role=${(u.role && u.role.name) || "-"} ` +
        `hash=${looksHashed ? "bcrypt" : "NOT BCRYPT"}`,
    );
  }

  const admin = users.find((u) => u.username === "admin" || u.email === "admin@acu.edu.ng");
  if (admin) {
    const supplied = process.env.CHECK_PASSWORD;
    if (supplied) {
      const ok = await bcrypt.compare(supplied, admin.passwordHash);
      console.log(`CHECK_PASSWORD matches admin: ${ok}`);
    } else {
      console.log("CHECK_PASSWORD not supplied; skipped password verification.");
    }
  } else {
    console.log("No admin account found by username/email.");
  }

  const counts = {
    role: await prisma.role.count(),
    siteSetting: await prisma.siteSetting.count(),
    news: await prisma.news.count(),
  };
  console.log("counts:", JSON.stringify(counts));
}

main()
  .catch((e) => {
    console.error("PROBE FAILED:", e.message);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
