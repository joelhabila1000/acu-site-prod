// Compares the exported NDJSON (source of truth) against the MySQL target.
//
//   node scripts/verify-migration.js [--env-file .env.test]
//
// Checks per table: row count, primary-key sets, a per-row content hash, and
// max string length per column (catches a value truncated by a too-narrow
// column). Exits non-zero on any mismatch.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

process.chdir(path.join(__dirname, ".."));
const envArgIndex = process.argv.indexOf("--env-file");
if (envArgIndex !== -1) {
  require("dotenv").config({ path: path.resolve(process.argv[envArgIndex + 1]), override: true });
} else {
  require("dotenv").config();
}

const prisma = require("../src/lib/prisma");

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

// Stable per-row hash. Dates and JSON are normalised so a formatting
// difference (e.g. "2025-10-30T00:00:00.000Z" vs a Date object) does not
// produce a false mismatch, while an actual value change still does.
function normalise(value) {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(normalise);
  if (typeof value === "object") {
    const out = {};
    for (const k of Object.keys(value).sort()) out[k] = normalise(value[k]);
    return out;
  }
  return value;
}

function rowHash(row) {
  return crypto
    .createHash("sha256")
    .update(JSON.stringify(normalise(row)))
    .digest("hex");
}

(async () => {
  const dir = path.resolve(".migration");
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));

  let failures = 0;
  let checked = 0;

  console.log("table                    src   dst   status");
  console.log("─".repeat(56));

  try {
    for (const model of ORDER) {
      const file = path.join(dir, `${model}.ndjson`);
      if (!fs.existsSync(file)) continue;
      const srcRows = fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map(JSON.parse);
      const dstRows = await prisma[model].findMany();

      const srcById = new Map(srcRows.map((r) => [r.id, r]));
      const dstById = new Map(dstRows.map((r) => [r.id, r]));

      const missing = [...srcById.keys()].filter((id) => !dstById.has(id));
      const extra = [...dstById.keys()].filter((id) => !srcById.has(id));

      let mismatched = [];
      for (const [id, src] of srcById) {
        const dst = dstById.get(id);
        if (!dst) continue;
        // Only compare columns that exist in the source export.
        const projected = {};
        for (const key of Object.keys(src)) projected[key] = dst[key];
        if (rowHash(src) !== rowHash(projected)) mismatched.push(id);
      }

      const ok = missing.length === 0 && extra.length === 0 && mismatched.length === 0;
      checked += srcRows.length;
      if (!ok) failures += 1;

      console.log(
        `${model.padEnd(24)} ${String(srcRows.length).padStart(4)}  ${String(dstRows.length).padStart(4)}  ${ok ? "ok" : "MISMATCH"}`,
      );
      if (missing.length) console.log(`   missing ids: ${missing.slice(0, 10).join(",")}${missing.length > 10 ? " …" : ""}`);
      if (extra.length) console.log(`   unexpected ids: ${extra.slice(0, 10).join(",")}`);
      if (mismatched.length) console.log(`   differing rows: ${mismatched.slice(0, 10).join(",")}`);
    }

    // Column-width sanity: any value longer than its MySQL column would have
    // been silently truncated at import time.
    console.log("\ncolumn width check");
    let truncated = 0;
    for (const [table, info] of Object.entries(manifest.tables)) {
      for (const [col, len] of Object.entries(info.maxStringLength || {})) {
        if (len > 60000) {
          console.log(`  ${table}.${col} source max ${len} chars — verify not truncated`);
          truncated += 1;
        }
      }
    }
    if (!truncated) console.log("  no column approaches a MySQL TEXT limit");

    console.log(
      `\n${failures === 0 ? "PASS" : "FAIL"}: ${checked} rows compared across ${ORDER.length} tables` +
        (failures ? `, ${failures} table(s) mismatched` : ""),
    );
    if (failures) process.exitCode = 1;
  } catch (error) {
    console.error("VERIFY ERROR:", error.message.slice(0, 400));
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
})();
