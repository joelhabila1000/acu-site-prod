const fs = require("fs");
const path = require("path");
const app = require("./app");

const port = process.env.PORT || 4000;

// The database URL must use the protocol Prisma's schema expects. They were
// allowed to drift apart once during the Postgres → MySQL move, and the result
// was invisible: the process started, logged "DB=set", and only failed on the
// first sign-in as a 500. Report the scheme next to the schema's provider so a
// mismatch is obvious in the deploy log instead of in a browser.
function describeDatabase() {
  const url = process.env.DATABASE_URL || "";
  if (!url) return "MISSING";

  const scheme = url.split("://")[0];

  let provider = null;
  try {
    const schema = fs.readFileSync(
      path.join(__dirname, "..", "prisma", "schema.prisma"),
      "utf8",
    );
    // Only look inside the datasource block: the generator block above it also
    // has a `provider =` line (`prisma-client-js`), which must not be mistaken
    // for the database provider.
    const datasource = schema.match(/datasource\s+\w+\s*\{([\s\S]*?)\}/);
    if (datasource) {
      provider =
        (datasource[1].match(/provider\s*=\s*"([^"]+)"/) || [])[1] || null;
    }
  } catch {
    // Schema unreadable (unlikely) — the scheme is still worth printing.
  }

  if (provider && scheme !== provider) {
    console.error(
      `DATABASE_URL uses the "${scheme}" protocol but prisma/schema.prisma is ` +
        `configured for "${provider}". Every query will fail with a validation ` +
        `error until these agree.`,
    );
    return `${scheme} (MISMATCH with schema provider "${provider}")`;
  }

  return scheme;
}

const server = app.listen(port, async () => {
  // Printed so a deploy can tell at a glance that the process booted with the
  // environment it was supposed to: a missing AUTH_SECRET would have thrown
  // before this line, and a missing DATABASE_URL only fails on first query.
  console.log(
    `ACU CMS API listening on ${port} ` +
      `(NODE_ENV=${process.env.NODE_ENV || "development"}, ` +
      `DB=${describeDatabase()}, ` +
      `AUTH_SECRET=${process.env.AUTH_SECRET ? "set" : "MISSING"})`,
  );

  // Prove the connection once, at boot, rather than waiting for an
  // administrator's first sign-in to discover it is wrong. A failure is a
  // warning, not an exit: a process that stays up answers /api with JSON
  // errors, while a dead one lets the web server serve index.html for /api —
  // the exact "login returns HTML" symptom this deploy is recovering from.
  try {
    await require("./lib/prisma").$queryRaw`SELECT 1`;
    console.log("Database connection OK.");
  } catch (error) {
    // Prisma's message starts with the invocation and puts the actionable
    // sentence ("the URL must start with the protocol `mysql://`") further
    // down, so print the lines that carry the cause rather than the stack top.
    const lines = String(error.message || error)
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    const cause =
      lines.find((line) => /^error:/i.test(line)) ||
      lines.find((line) => /protocol|reach|denied|EMPTY/i.test(line)) ||
      lines[0] ||
      error.name;
    console.error(
      "Database connection FAILED at startup — admin sign-in will return a " +
        `JSON 500 until this is fixed: ${cause}`,
    );
  }
});

// A rejected promise from an async handler would otherwise exit the process and
// leave the host serving the static SPA in its place — the "login returns HTML"
// state. Keep it up and keep the reason.
process.on("unhandledRejection", (reason) => {
  console.error("Unhandled promise rejection:", reason);
});

server.on("error", (err) => {
  console.error(`Failed to start the API on port ${port}:`, err);
  process.exit(1);
});
