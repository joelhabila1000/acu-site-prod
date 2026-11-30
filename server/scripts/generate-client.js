// Generates the Prisma client, and refuses to believe it worked until the files
// are actually on disk.
//
// Why this exists: `prisma generate` can print "✔ Generated Prisma Client" and
// still leave node_modules/.prisma/client full of ~2 KB type stubs — which is
// what happens when npm skips install scripts (npm 10+ with
// `ignore-scripts`, or an install where the postinstall hook never ran). The
// app then dies on its very first require:
//
//   Error: @prisma/client did not initialize yet.
//
// That kills the process before it binds a port, so the web server answers
// /api with its own 404 page and the admin login looks "unreachable" with no
// obvious cause. Generating here, in the build step, and verifying the output
// means a broken client fails the deploy loudly instead of at runtime.
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const serverDir = path.join(__dirname, "..");
const clientIndex = path.join(
  serverDir,
  "node_modules",
  ".prisma",
  "client",
  "index.js",
);

// A generated client is hundreds of KB. Anything near a couple of KB is the
// un-initialised stub that ships inside the @prisma/client package itself.
const MIN_GENERATED_BYTES = 50_000;

function generate() {
  execFileSync(process.execPath, [require.resolve("prisma/build/index.js"), "generate"], {
    cwd: serverDir,
    stdio: "inherit",
    env: process.env,
  });
}

function size() {
  try {
    return fs.statSync(clientIndex).size;
  } catch {
    return 0;
  }
}

generate();

if (size() < MIN_GENERATED_BYTES) {
  // One retry: a generate that raced an install, or a stale lock, often
  // succeeds the second time.
  generate();
}

const bytes = size();
if (bytes < MIN_GENERATED_BYTES) {
  console.error(
    `Prisma client was not generated properly: ${clientIndex} is ` +
      `${bytes ? `${bytes} bytes` : "missing"} (expected at least ` +
      `${MIN_GENERATED_BYTES}). The server would start and then crash on its ` +
      "first database call. Fix the install (npm may be skipping install " +
      "scripts, or run `npx prisma generate` in server/) and redeploy.",
  );
  process.exit(1);
}

console.log(`Prisma client generated (${bytes} bytes).`);
