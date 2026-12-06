// Generates the staff bulk-import templates (CSV + XLSX) with exactly the
// columns the admin Bulk import accepts. Run with: node scripts/make-staff-template.cjs
const fs = require("fs");
const path = require("path");

const OUT = path.join(__dirname, "..", "templates");

// Must stay in step with src/admin/schema/resources.js -> staff.import.columns
// and server/src/controllers/staff.js COLUMN_ALIASES.
const COLUMNS = [
  "title",
  "name",
  "staffId",
  "position",
  "staffType",
  "faculty",
  "department",
  "unit",
  "email",
  "phone",
  "linkedin",
  "orcid",
  "googleScholar",
  "scopus",
  "researchGate",
  "academia",
  "webOfScience",
  "ssrn",
  "biography",
  "status",
];

const ROWS = [
  {
    title: "Prof.",
    name: "Jane Doe",
    staffId: "ACU/STAFF/0001",
    position: "Professor of Software Engineering",
    staffType: "academic",
    faculty: "Computing",
    department: "Computer Science",
    unit: "",
    email: "jane.doe@acu.edu.ng",
    phone: "+2348000000000",
    linkedin: "",
    orcid: "0000-0002-1825-0097",
    googleScholar: "",
    scopus: "",
    researchGate: "",
    academia: "",
    webOfScience: "",
    ssrn: "",
    biography: "",
    status: "active",
  },
  {
    title: "Mr.",
    name: "John Adeyemi",
    staffId: "ACU/STAFF/0002",
    position: "ICT Support Officer",
    staffType: "non-academic",
    faculty: "",
    department: "",
    unit: "ICT Directorate",
    email: "john.adeyemi@acu.edu.ng",
    phone: "+2348000000001",
    linkedin: "",
    orcid: "",
    googleScholar: "",
    scopus: "",
    researchGate: "",
    academia: "",
    webOfScience: "",
    ssrn: "",
    biography: "",
    status: "active",
  },
];

function csvCell(value) {
  const text = value == null ? "" : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function toCsv() {
  const lines = [COLUMNS.join(",")];
  for (const row of ROWS) {
    lines.push(COLUMNS.map((column) => csvCell(row[column])).join(","));
  }
  return `${lines.join("\r\n")}\r\n`;
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });

  const csvPath = path.join(OUT, "staff-directory-template.csv");
  // BOM so Excel opens UTF-8 correctly; the server strips it.
  fs.writeFileSync(csvPath, `\ufeff${toCsv()}`, "utf8");
  console.log(`wrote ${csvPath}`);

  const { default: writeXlsxFile } = await import("write-excel-file/node");
  const xlsxPath = path.join(OUT, "staff-directory-template.xlsx");
  // The Node build returns a builder ({ toFile, toBuffer, toStream }) rather
  // than writing on its own — the browser build auto-downloads instead.
  await writeXlsxFile(
    [
      COLUMNS,
      ...ROWS.map((row) => COLUMNS.map((column) => row[column] || null)),
    ],
    { sheet: "Staff" },
  ).toFile(xlsxPath);
  console.log(`wrote ${xlsxPath}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
