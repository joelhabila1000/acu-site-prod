// Exports every table from the CURRENT (Postgres) database to NDJSON files.
//
// READ-ONLY against the source: only findMany(). Nothing is written back.
// Run this BEFORE changing the datasource provider, because it uses the
// Postgres-flavoured Prisma client.
//
//   node scripts/export-postgres.js [--out .migration]
//
// Output per table: <table>.ndjson (one JSON object per line, dates as UTC
// ISO-8601). Plus manifest.json with row counts, a per-table SHA-256 and the
// max character length seen per string column — the ground truth the MySQL
// schema widths are checked against.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

process.chdir(path.join(__dirname, ".."));
require("dotenv").config();
const prisma = require("../src/lib/prisma");

// Parents first, so an import can follow this order directly.
const ORDER = [
  "role",
  "permission",
  "user",
  "rolePermission",
  "news",
  "activityLog",
  "faculty",
  "department",
  "programme",
  "staff",
  "principalOfficer",
  "page",
  "siteSetting",
  "homepageSetting",
  "contactInfo",
  "galleryAlbum",
  "galleryImage",
  "document",
  "inauguralLecture",
  "announcement",
  "postgraduateProgramme",
  "contactMessage",
  "publication",
  "hostel",
  "room",
  "bed",
  "studentAccount",
  "hostelApplication",
  "hostelPayment",
  "maintenanceRequest",
  "repositoryItem",
  "libraryBranch",
  "libraryBook",
  "libraryEResource",
  "libraryService",
  "transcriptApplication",
  "event",
];

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? fallback : process.argv[i + 1];
}

// Dates -> UTC ISO so a MySQL DATETIME never shifts by a timezone offset.
function serialise(value) {
  if (value === null || value === undefined) return value;
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(serialise);
  if (typeof value === "object") {
    const out = {};
    for (const k of Object.keys(value)) out[k] = serialise(value[k]);
    return out;
  }
  if (typeof value === "bigint") return Number(value);
  return value;
}

// Longest string per column — decides VarChar vs LongText.
function trackWidths(row, widths) {
  for (const [key, value] of Object.entries(row)) {
    if (typeof value === "string") {
      widths[key] = Math.max(widths[key] || 0, value.length);
    } else if (value !== null && typeof value === "object") {
      widths[key] = Math.max(widths[key] || 0, JSON.stringify(value).length);
    }
  }
}

(async () => {
  const outDir = path.resolve(arg("out", ".migration"));
  fs.mkdirSync(outDir, { recursive: true });

  const manifest = {
    createdAt: new Date().toISOString(),
    source: "postgresql",
    tables: {},
    totalRows: 0,
  };

  try {
    for (const model of ORDER) {
      const rows = await prisma[model].findMany();
      const widths = {};
      const lines = rows.map((row) => {
        const clean = serialise(row);
        trackWidths(clean, widths);
        return JSON.stringify(clean);
      });

      const body = lines.length ? lines.join("\n") + "\n" : "";
      fs.writeFileSync(path.join(outDir, `${model}.ndjson`), body);

      const hash = crypto.createHash("sha256").update(body).digest("hex");
      manifest.tables[model] = {
        rows: rows.length,
        bytes: Buffer.byteLength(body),
        sha256: hash,
        maxStringLength: widths,
      };
      manifest.totalRows += rows.length;

      console.log(
        `${model.padEnd(24)} ${String(rows.length).padStart(4)} rows  ${(Buffer.byteLength(body) / 1024).toFixed(1)} KB`,
      );
    }

    fs.writeFileSync(
      path.join(outDir, "manifest.json"),
      JSON.stringify(manifest, null, 2),
    );

    console.log(`\nTOTAL: ${manifest.totalRows} rows across ${ORDER.length} tables`);
    console.log(`written to: ${outDir}`);

    // Anything over MySQL's 64 KB TEXT ceiling must be LongText.
    const risky = [];
    for (const [table, info] of Object.entries(manifest.tables)) {
      for (const [col, len] of Object.entries(info.maxStringLength)) {
        if (len > 60000) risky.push(`${table}.${col} = ${len} chars (EXCEEDS TEXT)`);
      }
    }
    if (risky.length) {
      console.log("\n!! columns exceeding MySQL TEXT (need LONGTEXT):");
      risky.forEach((r) => console.log("   " + r));
    }
  } catch (error) {
    console.error("EXPORT FAILED:", error.message);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
})();
