// Loads server/.env regardless of the directory the process was started from.
//
// `require("dotenv").config()` resolves `.env` against process.cwd(). On
// Hostinger the Node app's working directory is not guaranteed to be server/
// (the entry file is server/src/index.js, but the cwd may be the repo root or a
// hosting-managed folder), so a plain config() silently loads nothing. The app
// then starts without DATABASE_URL / AUTH_SECRET, authSecret.js throws, the
// process dies, and the web server answers every request — /api included —
// with the built index.html. That is exactly the "login returns HTML"
// symptom. Pointing dotenv at this file's own directory removes the guesswork.
const path = require("path");

// server/.env (this file lives in server/src)
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });

// Some deploys put a .env at the repo root instead. Load it too, without
// overriding anything already set, so either layout works.
require("dotenv").config({ path: path.join(__dirname, "..", "..", ".env") });
