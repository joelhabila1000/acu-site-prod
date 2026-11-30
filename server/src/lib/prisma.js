// A single Prisma client for the whole process.
//
// `@prisma/client` ships an un-generated stub. Depending on version it either
// throws as soon as it is required or only when the client is constructed, and
// nothing above this module catches that — the process dies before it binds a
// port, the web server answers /api in its place, and the browser reports "the
// API is unreachable" with no clue why. Catch both forms and say what to do.
function loadPrismaClient() {
  try {
    const { PrismaClient } = require("@prisma/client");
    // Touching a static property forces a stub that failed silently to surface.
    void PrismaClient.Prisma;
    return PrismaClient;
  } catch (error) {
    console.error(
      "The Prisma client has not been generated, so the API cannot start.\n" +
        "Run this in server/ and redeploy:\n" +
        "  npx prisma generate\n" +
        `Original error: ${error.message}`,
    );
    process.exit(1);
  }
}

const Prisma = loadPrismaClient();

// Every `new PrismaClient()` opens its own connection pool, and on serverless
// platforms (Vercel) each warm function instance would otherwise create one
// pool per controller — quickly exhausting the database's connection limit.
// Cache it on globalThis so dev hot-reloads reuse the same client instead of
// leaking new ones.
const globalForPrisma = globalThis;

let prisma;
try {
  prisma = globalForPrisma.__acuPrisma || new Prisma();
} catch (error) {
  console.error(
    `Could not create the Prisma client: ${error.message}\n` +
      "If this says the client did not initialize, run `npx prisma generate` " +
      "in server/ and redeploy.",
  );
  process.exit(1);
}

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.__acuPrisma = prisma;
}

module.exports = prisma;
