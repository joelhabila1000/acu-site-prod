// Signed, expiring handles for applicant documents.
//
// Transcript uploads are certificates and proofs of payment. They used to be
// written into the public uploads folder, so anyone holding the URL could read
// them. They now live outside the static directory and are reached only through
// an authenticated route, addressed by one of these tokens.
//
// The token is not a secret store: it is `<payload>.<hmac>`, so the server can
// verify it without a database lookup and it cannot be altered. It expires, so
// a token that leaks later is useless. It is still an unguessable filename
// component, because the HMAC makes forgery infeasible.

const crypto = require("crypto");
const SECRET = require("./authSecret");

const TTL_MS = 1000 * 60 * 60 * 24 * 30; // 30 days

// Marks a value as a private-store reference rather than a URL. Applications
// store `<prefix><stored name>`; only an editor can resolve one.
const PRIVATE_REF_PREFIX = "private:";

function base64url(buffer) {
  return Buffer.from(buffer).toString("base64url");
}

function sign(payload) {
  return crypto
    .createHmac("sha256", SECRET)
    .update(payload)
    .digest("base64url");
}

// `name` is the stored file name (already sanitised by the upload path).
function createDocToken(name) {
  const payload = base64url(
    JSON.stringify({ f: name, e: Date.now() + TTL_MS }),
  );
  return `${payload}.${sign(payload)}`;
}

// Returns the stored file name, or null when the token is missing, malformed,
// tampered with, or expired. Comparison is constant-time so a caller cannot
// learn the correct signature byte by byte.
function readDocToken(token) {
  if (typeof token !== "string") return null;
  const dot = token.lastIndexOf(".");
  if (dot < 1) return null;

  const payload = token.slice(0, dot);
  const signature = token.slice(dot + 1);
  const expected = sign(payload);

  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  let parsed;
  try {
    parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed.f !== "string") return null;
  if (!Number.isFinite(parsed.e) || parsed.e < Date.now()) return null;

  // A stored name never contains a separator; reject anything that could be
  // used to walk out of the private directory.
  if (parsed.f.includes("/") || parsed.f.includes("\\") || parsed.f.includes(".."))
    return null;

  return parsed.f;
}

module.exports = { createDocToken, readDocToken, PRIVATE_REF_PREFIX };
