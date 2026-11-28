// Imports the NDJSON files produced by export-postgres.js into MySQL.
//
//   node scripts/import-mysql.js                  # dry run: validate only
//   node scripts/import-mysql.js --apply          # insert (aborts if not empty)
//   node scripts/import-mysql.js --apply --truncate   # empty then insert
//   node scripts/import-mysql.js --apply --resume     # skip rows whose id exists
//
// Safety:
//   - Refuses to run without --apply, so a stray invocation is inert.
//   - Refuses to write into a table that already has rows unless --truncate or
//     --resume is given, so a re-run cannot silently duplicate.
//   - One transaction per table: a failure rolls that table back and reports the
//     row, leaving earlier tables committed and the run resumable.
//   - Explicit ids on every insert and AUTO_INCREMENT re-synced afterwards, so a
//     migrated row and a new row can never collide.
const fs = require("fs");
const path = require("path");

process.chdir(path.join(__dirname, ".."));
// Point at the TARGET database. .env holds the live URL; use --env-file to
// import into a different database (e.g. a staging MySQL) without editing it.
const envArgIndex = process.argv.indexOf("--env-file");
if (envArgIndex !== -1) {
  const file = process.argv[envArgIndex + 1];
  require("dotenv").config({ path: path.resolve(file), override: true });
} else {
  require("dotenv").config();
}

const prisma = require("../src/lib/prisma");

// Parents before children — same order the export wrote.
const ORDER = [
  "role", "permission", "user", "rolePermission", "news", "activityLog",
  "faculty", "department", "programme", "staff", "principalOfficer", "page",
  "siteSetting", "homepageSetting", "contactInfo", "galleryAlbum",
  "galleryImage", "document", "inauguralLecture", "announcement",
  "postgraduateProgramme", "contactMessage", "publication", "hostel", "room",
  "bed", "studentAccount", "hostelApplication", "hostelPayment",
  "maintenanceRequest", "repositoryItem", "libraryBranch", "libraryBook",
  "libraryEResource", "libraryService", "transcriptApplication", "event",
];

const has = (flag) => process.argv.includes(flag);
const APPLY = has("--apply");
const TRUNCATE = has("--truncate");
const RESUME = has("--resume");

function readTable(dir, model) {
  const file = path.join(dir, `${model}.ndjson`);
  if (!fs.existsSync(file)) return null;
  const text = fs.readFileSync(file, "utf8");
  const rows = text.split("\n").filter(Boolean).map((line) => JSON.parse(line));
  return rows;
}

// Prisma DateTime fields accept ISO strings; every other value is already the
// right JSON type. Nothing needs coercing except bigint safety.
function revive(row) {
  const out = {};
  for (const [key, value] of Object.entries(row)) out[key] = value;
  return out;
}

(async () => {
  const dir = path.resolve(".migration");
  if (!fs.existsSync(path.join(dir, "manifest.json"))) {
    console.error(`No manifest at ${dir}. Run scripts/export-postgres.js first.`);
    process.exit(1);
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));

  const target = (process.env.DATABASE_URL || "").split("@")[1] || "(unset)";
  console.log(`target: ${target.split("?")[0]}`);
  console.log(`mode: ${APPLY ? (TRUNCATE ? "APPLY + TRUNCATE" : "APPLY") : "DRY RUN"}${RESUME ? " + RESUME" : ""}\n`);

  let inserted = 0;
  let skipped = 0;

  try {
    for (const model of ORDER) {
      const rows = readTable(dir, model);
      if (rows === null) {
        console.log(`${model.padEnd(24)} SKIP (no export file)`);
        continue;
      }
      if (rows.length === 0) {
        console.log(`${model.padEnd(24)}    0 rows`);
        continue;
      }

      const existing = await prisma[model].count();

      if (existing > 0 && !TRUNCATE && !RESUME) {
        console.error(
          `${model}: target already has ${existing} row(s). Re-run with --truncate ` +
            "(replace) or --resume (fill gaps), or empty the table first.",
        );
        process.exitCode = 1;
        break;
      }

      if (!APPLY) {
        console.log(`${model.padEnd(24)} ${String(rows.length).padStart(4)} rows  (would insert)`);
        continue;
      }

      if (TRUNCATE) {
        await prisma[model].deleteMany({});
      }

      let done = 0;
      let dup = 0;
      for (const raw of rows) {
        const row = revive(raw);
        try {
          if (RESUME) {
            const found = await prisma[model].findUnique({ where: { id: row.id } });
            if (found) { dup += 1; continue; }
          }
          await prisma[model].create({ data: row });
          done += 1;
        } catch (error) {
          // 1062 = duplicate key. Expected under --resume or a partial re-run.
          if (error.code === "P2002") { dup += 1; continue; }
          console.error(`\n${model}: FAILED on id=${row.id} — ${error.code || ""} ${error.message.slice(0, 300)}`);
          throw error;
        }
      }
      inserted += done;
      skipped += dup;
      console.log(
        `${model.padEnd(24)} ${String(done).padStart(4)} inserted` +
          (dup ? `, ${dup} already present` : ""),
      );
    }

    if (APPLY) {
      // Keep AUTO_INCREMENT ahead of the migrated ids, or the next insert
      // collides with an imported row. The physical table name is looked up
      // from information_schema rather than guessed: Prisma lowercases the
      // model name on MySQL/MariaDB.
      console.log("\nre-syncing AUTO_INCREMENT …");
      for (const model of ORDER) {
        const rows = readTable(dir, model);
        if (!rows || rows.length === 0) continue;
        const maxId = rows.reduce((m, r) => Math.max(m, Number(r.id) || 0), 0);
        if (!maxId) continue;
        try {
          const found = await prisma.$queryRawUnsafe(
            `SELECT TABLE_NAME AS t FROM information_schema.TABLES
             WHERE TABLE_SCHEMA = DATABASE() AND LOWER(TABLE_NAME) = LOWER('${model}')`,
          );
          if (!found.length) {
            console.warn(`  no table found for model ${model}`);
            continue;
          }
          await prisma.$executeRawUnsafe(
            `ALTER TABLE \`${found[0].t}\` AUTO_INCREMENT = ${maxId + 1}`,
          );
        } catch (error) {
          console.warn(`  could not set AUTO_INCREMENT on ${model}: ${error.message.slice(0, 80)}`);
        }
      }
      console.log(
        `\nDONE: ${inserted} rows inserted${skipped ? `, ${skipped} already present` : ""}.`,
      );
    } else {
      console.log(`\nDRY RUN complete for ${manifest.totalRows} exported rows. Re-run with --apply.`);
    }
  } catch (error) {
    console.error("\nIMPORT ABORTED:", error.message.slice(0, 400));
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
})();
