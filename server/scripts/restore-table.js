// Restores a single table from the export — used to undo test writes.
const fs = require("fs");
const path = require("path");
process.chdir(path.join(__dirname, ".."));
require("dotenv").config();
const prisma = require("../src/lib/prisma");

(async () => {
  const model = process.argv[2];
  if (!model) { console.error("usage: node scripts/restore-table.js <model>"); process.exit(1); }
  const file = path.resolve(".migration", `${model}.ndjson`);
  const rows = fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map(JSON.parse);
  await prisma[model].deleteMany({});
  for (const row of rows) await prisma[model].create({ data: row });
  console.log(`${model}: restored ${rows.length} rows from export`);
  await prisma.$disconnect();
})();
