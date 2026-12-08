// Thin fetch client for the ACU CMS API.
// - Local dev: empty base, Vite proxies /api to the local Express server.
// - Single-app deploy (Hostinger: Express serves dist/ and the API): empty base,
//   so every call is same-origin.
// - Split hosting (static site elsewhere, API on its own host): set
//   VITE_API_BASE=https://your-api-host at build time.

import { upload as putToBlob } from "@vercel/blob/client";

export const API_BASE = (import.meta.env.VITE_API_BASE || "").replace(/\/+$/, "");

// No request may hang the UI forever. A stalled sign-in used to sit on
// "Signing in…" with no way out; a timeout turns that into a real error.
const REQUEST_TIMEOUT_MS = 20000;

// An upload is not a login: a 100 MB PDF over a slow connection can legitimately
// take minutes. It still needs a ceiling, just a much higher one — reusing the
// 20s deadline here would have aborted every large upload.
const UPLOAD_TIMEOUT_MS = 10 * 60 * 1000;

// Returned when a non-API answer arrives instead of JSON. The status decides
// which of the two very different faults to name, because "the API is not
// reachable" is misleading when the real answer was an Apache 404:
//  * 200 + index.html: the SPA fallback swallowed /api, so no route reaches
//    Node at all.
//  * 404 + an error page: /api is not being forwarded to Node (or the process
//    is down), and the web server is answering in its place.
function nonJsonMessage(res, text) {
  const contentType = (res.headers.get("content-type") || "").toLowerCase();
  const excerpt = String(text || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
  const said = excerpt ? `. Server said: “${excerpt}”` : "";

  if (res.status === 404) {
    return (
      "The server has no API at this address (HTTP 404, " +
      `${contentType || "unknown content type"}). The /api path is not being ` +
      "forwarded to the Node process — on Hostinger, deploy this project as a " +
      `Node.js Web App rather than uploading the static dist/ folder${said}.`
    );
  }

  if (res.status >= 500) {
    return (
      `The server failed while handling the request (HTTP ${res.status}, ` +
      `${contentType || "unknown content type"})${said}.`
    );
  }

  return (
    "The server answered with a web page instead of data, so /api requests " +
    `are being handled by the website rather than the API (HTTP ${res.status}, ` +
    `${contentType || "unknown content type"}). Check that the Node process is ` +
    `running and that /api is routed to it${said}.`
  );
}

// Uploaded assets are stored as paths (`/uploads/<file>` on disk, or
// `/api/files/<name>` when the bytes live in the database), but older rows may
// carry an absolute URL with the host that happened to serve the upload. Either
// way, rebase the path onto the API origin so it is fetched from the same place
// as the rest of the API: through the dev proxy locally (empty base) or from the
// deployed API host when VITE_API_BASE is set.
const UPLOAD_PATHS = ["/uploads/", "/api/files/"];

function resolveUploadUrl(value) {
  if (typeof value === "string") {
    for (const prefix of UPLOAD_PATHS) {
      const index = value.indexOf(prefix);
      if (index !== -1) return `${API_BASE}${value.slice(index)}`;
    }
    return value;
  }
  if (Array.isArray(value)) return value.map(resolveUploadUrl);
  if (value && typeof value === "object") {
    const out = {};
    for (const key of Object.keys(value)) out[key] = resolveUploadUrl(value[key]);
    return out;
  }
  return value;
}

function looksLikeHtml(text) {
  if (typeof text !== "string") return false;
  const head = text.trimStart().slice(0, 200).toLowerCase();
  return head.startsWith("<!doctype html") || head.startsWith("<html");
}

// fetch with a deadline. Network failures and aborts both become a message the
// login screen can show instead of an unhandled rejection.
async function request(url, options, timeoutMs = REQUEST_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (error) {
    if (error && error.name === "AbortError") {
      throw new Error("The server took too long to respond. Please try again.");
    }
    throw new Error(
      "Could not reach the server. Check your connection and try again.",
    );
  } finally {
    clearTimeout(timer);
  }
}

// Reads a response once and records whether it was real JSON. The old client
// only tried JSON.parse and silently returned the raw text otherwise, so an
// HTML page from the SPA was treated as a successful API reply.
async function readBody(res) {
  const text = await res.text();
  if (!text) return { isJson: false, json: null, text: "" };
  try {
    return { isJson: true, json: resolveUploadUrl(JSON.parse(text)), text };
  } catch {
    return { isJson: false, json: null, text };
  }
}

async function handleResponse(res, label) {
  const body = await readBody(res);

  if (!res.ok) {
    if (body.isJson && body.json && typeof body.json.error === "string") {
      throw new Error(body.json.error);
    }
    // A page here is the web server answering in place of the API. Name which
    // fault it is instead of blaming the credentials.
    if (looksLikeHtml(body.text)) throw new Error(nonJsonMessage(res, body.text));
    throw new Error(`${label} failed (${res.status})`);
  }

  if (!body.isJson) {
    // A 200 that is not JSON means something other than the API answered —
    // almost always index.html from the SPA fallback. Never treat it as data.
    if (
      looksLikeHtml(body.text) ||
      /text\/html/i.test(res.headers.get("content-type") || "")
    ) {
      throw new Error(nonJsonMessage(res, body.text));
    }
    return body.text || null;
  }

  return body.json;
}

export async function apiGet(path, { token } = {}) {
  const res = await request(`${API_BASE}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  });
  return handleResponse(res, "Request");
}

export async function apiSend(path, method, body, { token } = {}) {
  const res = await request(`${API_BASE}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return handleResponse(res, "Request");
}

export async function apiUpload(path, file, { token } = {}) {
  const form = new FormData();
  form.append("file", file);
  const res = await request(
    `${API_BASE}${path}`,
    {
      method: "POST",
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      body: form,
    },
    UPLOAD_TIMEOUT_MS,
  );
  return handleResponse(res, "Upload");
}

// Uploads a file straight from the browser to Vercel Blob. The bytes never pass
// through the API, so they are not subject to the serverless request-body limit
// that rejects large uploads with a bare 413. The API route only issues the
// short-lived token. Throws if the host has no Blob store configured, which
// lets the caller fall back to apiUpload().
export async function apiClientUpload(
  path,
  file,
  { token, kind = "image", maxMb } = {},
) {
  // Strip the extension before filtering: the allow-list keeps dots, so
  // "evil.php.pdf" would otherwise keep a .php segment for the store to act on.
  const name = String(file.name || "file").replace(/\.[^./\\]*$/, "");
  const safe = (name.replace(/[^\w-]+/g, "_").slice(0, 80) || "file");
  const extension = (file.name || "").match(/\.([A-Za-z0-9]+)$/);
  const blobName = `acu/${Date.now()}-${safe}${extension ? `.${extension[1].toLowerCase()}` : ""}`;
  const blob = await putToBlob(blobName, file, {
    access: "public",
    contentType: file.type || undefined,
    handleUploadUrl: `${API_BASE}${path}`,
    clientPayload: JSON.stringify({ kind, maxMb }),
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  });
  return { url: blob.url, name: file.name, size: file.size, type: file.type };
}
