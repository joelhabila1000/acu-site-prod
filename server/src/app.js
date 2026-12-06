require("./loadEnv");
const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const fs = require("fs");
const path = require("path");
const routes = require("./routes");
const auth = require("./controllers/auth");

const app = express();

// Baseline security headers on every response. On Vercel the static site also
// gets these from vercel.json; on any other host (a VM running this server
// directly) helmet is what protects both the API and the bundled SPA. The CSP
// mirrors vercel.json — keep the two in step.
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        imgSrc: ["'self'", "https:", "data:", "blob:"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        fontSrc: ["'self'", "data:"],
        // Zoom's Meeting SDK (component view) is loaded at runtime from its CDN
        // and pulls its WebAssembly/video assets from the same origin, so both
        // hostnames must be allowed for script, connect, worker and media.
        // 'wasm-unsafe-eval' is required for the SDK's WebAssembly decoder.
        scriptSrc: [
          "'self'",
          "'wasm-unsafe-eval'",
          "https://source.zoom.us",
          "https://*.zoom.us",
        ],
        connectSrc: [
          "'self'",
          "https:",
          "blob:",
          "wss://*.zoom.us",
          "https://*.zoom.us",
        ],
        workerSrc: ["'self'", "blob:", "https://source.zoom.us"],
        mediaSrc: ["'self'", "blob:", "https://*.zoom.us"],
        frameSrc: [
          "'self'",
          "https://www.google.com",
          "https://www.youtube.com",
          "https://www.youtube-nocookie.com",
          "https://player.vimeo.com",
          "https://*.public.blob.vercel-storage.com",
        ],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'self'"],
      },
    },
    // Uploads are served from the API origin and embedded by the site even when
    // the two are hosted separately, so they must stay cross-origin readable.
    crossOriginResourcePolicy: { policy: "cross-origin" },
    referrerPolicy: { policy: "strict-origin-when-cross-origin" },
  }),
);

// helmet ships no Permissions-Policy; send the same one vercel.json uses.
// camera/microphone are allowed for same-origin so the in-page Zoom Meeting SDK
// can use them; everything else stays off.
app.use((req, res, next) => {
  res.setHeader(
    "Permissions-Policy",
    "camera=(self), microphone=(self), geolocation=(), payment=(), usb=()",
  );
  next();
});

// Behind a reverse proxy (Hostinger, nginx, …) Express must trust the
// X-Forwarded-* headers, or every request appears to come from the proxy — the
// sign-in rate limiter would then share one bucket across all visitors, and
// req.protocol would report http. Only enabled when TRUST_PROXY is set, because
// trusting proxy headers on a directly-exposed server lets clients spoof their IP.
if (process.env.TRUST_PROXY) {
  const value = process.env.TRUST_PROXY;
  app.set("trust proxy", value === "true" ? 1 : value);
}

// Comma-separated list of allowed origins (e.g. the Hostinger site URL).
//
// In production an empty list now means "no cross-origin access" rather than
// "allow everyone": losing the env var should not silently open the API to any
// website. Locally it still allows all origins, which is what dev needs.
const corsOrigins = (process.env.CORS_ORIGINS || "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);
if (corsOrigins.length) {
  app.use(cors({ origin: corsOrigins }));
} else if (process.env.NODE_ENV === "production") {
  console.warn(
    "CORS_ORIGINS is not set: no cross-origin requests will be allowed. " +
      "Set it to the site origin(s), comma-separated, if the API is called " +
      "from a different host than it is served from.",
  );
  app.use(cors({ origin: false }));
} else {
  app.use(cors());
}

app.use(express.json({ limit: "8mb" }));

// Uploads live outside the code so they survive redeploys. Point UPLOAD_DIR at a
// persistent folder on the host; locally it falls back to <repo>/uploads.
const uploadsDir =
  process.env.UPLOAD_DIR || path.join(__dirname, "..", "..", "uploads");

// The fallback sits inside the deployed code. Managed hosts replace that code
// on every deploy — Hostinger's Node hosting repoints hbuilds/current at a
// fresh version folder and deletes the old one — so uploads written there are
// lost on the next push. Say so once at startup rather than failing silently.
if (!process.env.UPLOAD_DIR && process.env.NODE_ENV === "production") {
  console.warn(
    `UPLOAD_DIR is not set, so uploads are written to ${uploadsDir}. If that ` +
      "folder is inside the deployed code, every upload is lost on the next " +
      "deployment. Set UPLOAD_DIR to a persistent folder outside the code.",
  );
}

app.use("/uploads", express.static(uploadsDir));

// Liveness probe, deliberately ahead of the router so it touches no database.
// A deploy can be checked with `curl -i /api/health`: JSON here means Express is
// answering /api, HTML means the web server (or SPA fallback) is answering
// instead and the Node process is not in the path.
app.get("/api/health", (_req, res) => {
  res.json({ ok: true, service: "acu-cms-api" });
});


// Where the built SPA lands. Declared before the routes that read it — an
// earlier debug endpoint referenced it before this line and threw.
const distDir = path.join(__dirname, "..", "..", "dist");

// Deployment diagnostics, behind the editor role: it names files, and a public
// listing of the deploy root tells an attacker which paths are worth trying.
// Answers whether the built site is actually present next to the API.
app.get("/api/debug-dist", auth.requireEditor, (_req, res) => {
  const listing = (dir) => {
    try {
      return fs.readdirSync(dir);
    } catch {
      return null;
    }
  };
  res.json({
    distExists: fs.existsSync(distDir),
    indexExists: fs.existsSync(path.join(distDir, "index.html")),
    distEntries: listing(distDir),
    cwd: process.cwd(),
  });
});

// Recognise an editor on the shared GET routes without requiring a token, so
// the admin (which sends one) can read drafts while the public site cannot.
app.use("/api", auth.optionalAuth);
app.use("/api", routes);

// Any /api path that no route matched is a missing endpoint, not a page. Answer
// it as JSON so a client never receives index.html with a 200 — the old failure
// mode, where a mistyped or mis-routed API call looked like a successful login.
// `app.use` (not app.all) so the bare "/api" is caught as well as subpaths.
app.use("/api", (req, res) => {
  res
    .status(404)
    .json({ error: `No API route for ${req.method} ${req.originalUrl}` });
});

// Single-app deploys bundle the built SPA next to the API: serve it and fall
// back to index.html so client-side routes resolve on refresh. Skipped in dev,
// where Vite serves the site, and whenever dist/ has not been built.
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get(/^\/(?!api(\/|$)|uploads(\/|$)).*/, (req, res) => {
    res.sendFile(path.join(distDir, "index.html"));
  });
}

// Central error handler so a rejected handler returns a response instead of
// crashing the process. Prisma's known codes are mapped to sensible statuses so
// a duplicate unique value is a 409 and a missing row is a 404, not a bare 500.
app.use((err, req, res, _next) => {
  // A database that cannot be reached is not an internal bug and it is not the
  // visitor's fault. Without this branch the sign-in screen showed the useless
  // "Server error", which is what a wrong DATABASE_URL looked like in
  // production. Name the cause instead, and log the detail for the operator.
  const dbUnreachable =
    err.name === "PrismaClientInitializationError" ||
    ["P1000", "P1001", "P1002", "P1003", "P1008", "P1010", "P1017"].includes(
      err.code,
    );

  if (dbUnreachable) {
    console.error(
      "Database unreachable:",
      String(err.message || err)
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
        .slice(0, 3)
        .join(" "),
    );
    return res.status(503).json({
      error:
        "The database is not reachable right now, so sign-in is unavailable. " +
        "Please try again shortly; if it persists, the site administrator " +
        "needs to check the server's database settings.",
    });
  }

  const status =
    err.status ||
    err.statusCode ||
    (err.code === "P2002" ? 409 : err.code === "P2025" ? 404 : 500);

  if (status >= 500) console.error(err);

  const message =
    err.code === "P2002"
      ? "A record with that unique value already exists"
      : err.code === "P2025"
        ? "Not found"
        : status < 500
          ? err.message
          : "Server error";

  res.status(status).json({ error: message });
});

module.exports = app;
