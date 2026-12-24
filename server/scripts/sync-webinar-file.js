// Adds the Webinar.fileUrl column (webinar materials) to an existing database.
// Idempotent and additive, so it can be run against a live database without
// touching any other table or row.
//
//   node scripts/sync-webinar-file.js          # check only
//   node scripts/sync-webinar-file.js --apply  # add the column
const path = require("path");

process.chdir(path.join(__dirname, ".."));
require("../src/loadEnv");

const prisma = require("../src/lib/prisma");

const apply = process.argv.includes("--apply");

async function main() {
  const rows = await prisma.$queryRawUnsafe(
    "SELECT COUNT(*) AS n FROM INFORMATION_SCHEMA.COLUMNS " +
      "WHERE TABLE_SCHEMA = DATABASE() " +
      "AND TABLE_NAME = 'Webinar' AND COLUMN_NAME = 'fileUrl'",
  );
  const exists = rows.length > 0 && Number(rows[0].n) > 0;

  if (exists) {
    console.log("Webinar.fileUrl already exists.");
    return;
  }
  if (!apply) {
    console.log(
      "Webinar.fileUrl is missing. Re-run with --apply to add it.",
    );
    return;
  }

  await prisma.$executeRawUnsafe(
    "ALTER TABLE `Webinar` ADD COLUMN `fileUrl` VARCHAR(512) NULL AFTER `recordingUrl`",
  );
  console.log("Added Webinar.fileUrl.");
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
