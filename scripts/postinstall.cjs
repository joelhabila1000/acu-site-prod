// Runs after `npm install` at the repo root.
//
// Purpose: make an installed tree immediately startable. Hostinger runs
// `npm install` before its build step, and a Node app that boots with no Prisma
// client dies before it binds a port (the web server then answers /api with
// 404s). So the server dependencies and a verified client are non-negotiable.
//
// The site build is best-effort on purpose. If npm skipped devDependencies —
// `NODE_ENV=production` does that — `vite` is simply not present, and a failed
// postinstall would fail `npm install` itself, taking the whole deploy down
// over a step the build command runs anyway. Report and continue instead.
const { spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");

function run(command, label) {
  console.log(`\n[postinstall] ${label}`);
  // A command string with shell: true, not an argv array: on Windows npm is a
  // .cmd shim that Node refuses to spawn without a shell, and passing an array
  // alongside shell: true triggers DEP0190. Every argument here is a literal
  // from this file, so there is nothing to escape.
  const result = spawnSync(command, {
    cwd: root,
    stdio: "inherit",
    shell: true,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`${label} failed (exit ${result.status})`);
  }
}

// Required. installs server/, then generate-client.js generates and verifies
// the Prisma client.
run(
  "npm --prefix server install --include=dev",
  "installing server dependencies",
);
run("npm --prefix server run build", "generating the Prisma client");

// Optional. Absent vite = devDependencies were skipped; the build command will
// install them and build the site.
//
// Resolve the package directory, not "vite/bin/vite.js": vite's exports map
// does not expose that path, and require.resolve throws
// ERR_PACKAGE_PATH_NOT_EXPORTED even when the file is right there. The bin
// script is then read from the resolved package root.
let viteBin = null;
try {
  const viteDir = path.dirname(require.resolve("vite/package.json", { paths: [root] }));
  const candidate = path.join(viteDir, "bin", "vite.js");
  if (fs.existsSync(candidate)) viteBin = candidate;
} catch {
  // Not installed, or not resolvable — both mean "skip the site build".
}

if (!viteBin) {
  console.log(
    "\n[postinstall] vite is not installed (devDependencies skipped); " +
      "skipping the site build — `npm run build` will produce dist/.",
  );
}

if (viteBin) {
  const result = spawnSync(process.execPath, [viteBin, "build"], {
    cwd: root,
    stdio: "inherit",
  });
  if (result.status !== 0) {
    console.error(
      `\n[postinstall] the site build failed (exit ${result.status}). The API ` +
        "is installed; fix the build before deploying dist/.",
    );
    process.exitCode = result.status;
  }
}
