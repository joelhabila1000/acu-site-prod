// Adds the live-streaming columns to the Event table.
//
// This exists because `prisma db push` is a manual deploy step, so a deploy that
// adds a column can land ahead of the database and every Event query then fails
// with "The column `…Event.zoomMeetingId` does not exist". Running this brings an
// existing database up to date without touching any other table or any data.
//
//   node scripts/sync-live-columns.js            # show what would change
//   node scripts/sync-live-columns.js --apply    # add the missing columns
//
// Idempotent: a column that already exists is left alone, so it is safe to run
// on every deploy. MySQL does not support "ADD COLUMN IF NOT EXISTS" (that is
// MariaDB), so presence is checked against information_schema first.
const path = require("path");

process.chdir(path.join(__dirname, ".."));
require("dotenv").config();

const prisma = require("../src/lib/prisma");

// Must match prisma/schema.prisma's Event model.
const COLUMNS = [
  { name: "zoomMeetingId", ddl: "VARCHAR(64) NULL" },
  { name: "zoomPasscode", ddl: "VARCHAR(64) NULL" },
  { name: "zoomJoinUrl", ddl: "VARCHAR(512) NULL" },
  { name: "liveEmbedUrl", ddl: "VARCHAR(512) NULL" },
  {
    name: "liveOverride",
    ddl: "VARCHAR(191) NOT NULL DEFAULT 'auto'",
  },
];

const apply = process.argv.includes("--apply");

async function tableName() {
  // The schema has no @@map, so Prisma created `Event`; find it case-insensitively
  // in case a host treated the name differently.
  const rows = await prisma.$queryRawUnsafe(
    "SELECT TABLE_NAME AS t FROM information_schema.TABLES " +
      "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Event'",
  );
  return rows && rows[0] ? rows[0].t : null;
}

async function existingColumns(table) {
  const rows = await prisma.$queryRawUnsafe(
    "SELECT COLUMN_NAME AS c FROM information_schema.COLUMNS " +
      "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?",
    table,
  );
  return new Set((rows || []).map((row) => row.c));
}

async function main() {
  const table = await tableName();
  if (!table) {
    console.error(
      "No Event table found in this database. Is DATABASE_URL pointing at the " +
        "right schema? Run `npx prisma db push` to create the tables first.",
    );
    process.exit(1);
  }

  const present = await existingColumns(table);
  const missing = COLUMNS.filter((column) => !present.has(column.name));

  if (missing.length === 0) {
    console.log(`Event table already has all live columns — nothing to do.`);
    return;
  }

  console.log(`Event table is missing ${missing.length} column(s):`);
  for (const column of missing) console.log(`  + ${column.name} ${column.ddl}`);

  if (!apply) {
    console.log("\nDry run. Re-run with --apply to add them.");
    return;
  }

  for (const column of missing) {
    // Identifiers cannot be parameterised; they come from the fixed list above,
    // never from user input.
    await prisma.$executeRawUnsafe(
      `ALTER TABLE \`${table}\` ADD COLUMN \`${column.name}\` ${column.ddl}`,
    );
    console.log(`  added ${column.name}`);
  }

  console.log("\nDone. The Event table now matches the schema.");
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
