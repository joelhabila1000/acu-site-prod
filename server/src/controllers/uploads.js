const fs = require("fs");
const path = require("path");
const multer = require("multer");
const { handleUpload } = require("@vercel/blob/client");
const prisma = require("../lib/prisma");
const {
  createDocToken,
  readDocToken,
  PRIVATE_REF_PREFIX,
} = require("../lib/docToken");

// Where uploads actually go.
//
// 1. MySQL (default). The Blob store is blocked and a folder inside the
//    deployed code is wiped on every deploy, so the database is the only store
//    that survives a redeploy and is backed up. Files are written to the
//    StoredFile table and served back through GET /api/files/:name.
// 2. Vercel Blob, only when a token is present AND MySQL is unavailable.
// 3. Local disk, for a host with a persistent volume or local development.
//
// Set UPLOAD_STORE=blob or UPLOAD_STORE=disk to skip MySQL deliberately.
const UPLOAD_STORE = (process.env.UPLOAD_STORE || "mysql").toLowerCase();

const IMAGE_MAX_MB =
  Number(process.env.UPLOAD_MAX_MB) > 0 ? Number(process.env.UPLOAD_MAX_MB) : 10;

// Reports and other documents are allowed to be larger than images.
const DOCUMENT_MAX_MB =
  Number(process.env.UPLOAD_DOC_MAX_MB) > 0
    ? Number(process.env.UPLOAD_DOC_MAX_MB)
    : 20;

// Absolute ceiling for any single upload. A field may ask for more than the
// defaults above (lecture proceedings run long), but never beyond this — the
// request can only lower the limit, it can never raise the ceiling.
const HARD_MAX_MB =
  Number(process.env.UPLOAD_HARD_MAX_MB) > 0
    ? Number(process.env.UPLOAD_HARD_MAX_MB)
    : 100;

function clampMaxMb(requested, fallbackMb) {
  const value = Number(requested);
  if (!Number.isFinite(value) || value <= 0) return fallbackMb;
  return Math.min(value, HARD_MAX_MB);
}

// Uploaded files are served back to browsers, so only content types that cannot
// execute script when opened are accepted. SVG and HTML are deliberately left
// out: both can carry script and would be served from the storage host.
const IMAGE_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif",
];

const DOCUMENT_TYPES = [
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "text/plain",
  "text/csv",
];

function typeFilter(allowed) {
  return (_req, file, cb) => {
    if (allowed.includes(file.mimetype)) return cb(null, true);
    cb(new Error(`Unsupported file type: ${file.mimetype || "unknown"}`));
  };
}

// multer's fileFilter only sees the client-declared MIME type, which is trivial
// to spoof. These signatures let us confirm the actual bytes match a type we
// accept, so a renamed script is rejected before it is ever stored.
const OLE = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
const ZIP = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
const SIGNATURES = {
  "image/jpeg": [Buffer.from([0xff, 0xd8, 0xff])],
  "image/png": [Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
  "image/gif": [Buffer.from("GIF87a"), Buffer.from("GIF89a")],
  "application/pdf": [Buffer.from("%PDF-")],
  "application/msword": [OLE],
  "application/vnd.ms-excel": [OLE],
  "application/vnd.ms-powerpoint": [OLE],
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": [ZIP],
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": [ZIP],
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": [ZIP],
};

function contentMatches(buffer, mimetype) {
  if (!buffer || buffer.length === 0) return false;

  const signatures = SIGNATURES[mimetype];
  if (signatures) {
    return signatures.some(
      (sig) =>
        buffer.length >= sig.length && buffer.subarray(0, sig.length).equals(sig),
    );
  }

  if (mimetype === "image/webp") {
    return (
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
      buffer.subarray(8, 12).toString("ascii") === "WEBP"
    );
  }

  if (mimetype === "image/avif") {
    return (
      buffer.length >= 12 &&
      buffer.subarray(4, 8).toString("ascii") === "ftyp" &&
      ["avif", "avis", "mif1", "msf1"].includes(
        buffer.subarray(8, 12).toString("ascii"),
      )
    );
  }

  // Plain text has no signature; a NUL byte in the header means the file is
  // binary (a renamed executable, say), not text.
  if (mimetype === "text/plain" || mimetype === "text/csv") {
    return !buffer.subarray(0, 1024).includes(0);
  }

  return false;
}

// The stored extension comes from the validated MIME type, never from the name
// the client sent — so a mislabelled upload can never land on disk as `.html`
// and be served as a web page by express.static.
const EXTENSIONS = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/avif": "avif",
  "application/pdf": "pdf",
  "application/msword": "doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.ms-excel": "xls",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "application/vnd.ms-powerpoint": "ppt",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx",
  "text/plain": "txt",
  "text/csv": "csv",
};

const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: IMAGE_MAX_MB * 1024 * 1024 },
  fileFilter: typeFilter(IMAGE_TYPES),
});

// The document limit is chosen per request (see parseDocumentUpload), so cache
// one multer per distinct size instead of rebuilding one on every upload.
const documentUploads = new Map();
function documentUploadFor(maxMb) {
  let instance = documentUploads.get(maxMb);
  if (!instance) {
    instance = multer({
      storage: multer.memoryStorage(),
      limits: { fileSize: maxMb * 1024 * 1024 },
      fileFilter: typeFilter(DOCUMENT_TYPES),
    });
    documentUploads.set(maxMb, instance);
  }
  return instance;
}

// Overridable so a host with a persistent disk (not a serverless bundle) can
// point uploads somewhere that survives deployments.
const LOCAL_DIR =
  process.env.UPLOAD_DIR || path.join(__dirname, "..", "..", "..", "uploads");

// Applicant documents live outside the statically-served folder. Serving them
// from `express.static` would make every certificate and payment slip readable
// by anyone who learned its URL.
const PRIVATE_DIR =
  process.env.UPLOAD_PRIVATE_DIR || path.join(LOCAL_DIR, "..", "uploads-private");

function safeName(file) {
  const extension = EXTENSIONS[file.mimetype] || "bin";
  const base =
    String(file.originalname || "file")
      .replace(/\.[^./\\]*$/, "")
      .replace(/[^\w-]+/g, "_")
      .slice(0, 80) || "file";
  return `${Date.now()}-${base}.${extension}`;
}

// Wraps multer so size/field errors return JSON instead of a generic 500.
function parseWith(instance, maxMb) {
  return (req, res, next) => {
    instance.single("file")(req, res, (err) => {
      if (err) {
        if (err.code === "LIMIT_FILE_SIZE") {
          return res
            .status(413)
            .json({ error: `File is too large. Maximum size is ${maxMb} MB.` });
        }
        return res.status(400).json({ error: err.message || "Upload failed" });
      }
      if (req.file && !contentMatches(req.file.buffer, req.file.mimetype)) {
        return res
          .status(400)
          .json({ error: "The file contents do not match its declared type." });
      }
      return next();
    });
  };
}

const parseUpload = parseWith(imageUpload, IMAGE_MAX_MB);

// An uploader may ask for a bigger limit than the document default via
// ?maxMb= (a lecture PDF, say). It is clamped to HARD_MAX_MB, so a request can
// raise the limit up to the ceiling but never past it.
function parseDocumentUpload(req, res, next) {
  const maxMb = clampMaxMb(req.query.maxMb, DOCUMENT_MAX_MB);
  return parseWith(documentUploadFor(maxMb), maxMb)(req, res, next);
}

// Public transcript applicants upload a certificate and proof of payment, which
// may be a scan (image) or a PDF, so both families are allowed here. The same
// signature check applies, so a renamed script is still rejected.
const transcriptUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: DOCUMENT_MAX_MB * 1024 * 1024 },
  fileFilter: typeFilter([...IMAGE_TYPES, ...DOCUMENT_TYPES]),
});

function parseTranscriptUpload(req, res, next) {
  return parseWith(transcriptUpload, DOCUMENT_MAX_MB)(req, res, next);
}

// Direct (client-side) uploads. Serverless hosts — Vercel in particular — cap a
// request body at 4.5 MB, so a file sent through the API is rejected before it
// reaches us. Instead the browser asks this route for a short-lived token and
// then PUTs the file straight to Vercel Blob, bypassing the function entirely.
// The size limit is enforced by the token. Returns 501 when Blob is not
// configured so the client can fall back to the multipart routes above.
async function clientUploadToken(req, res) {
  // With the database as the store there is nothing to hand out: the file has
  // to pass through this API to be written to MySQL. 501 makes the browser fall
  // back to the multipart routes, which is exactly what we want.
  if (UPLOAD_STORE === "mysql") {
    return res.status(501).json({
      error: "Direct uploads are not configured; files are stored in the database",
    });
  }

  const token = process.env.BLOB_READ_WRITE_TOKEN;
  if (!token) {
    return res
      .status(501)
      .json({ error: "Direct uploads are not configured on this host" });
  }

  try {
    const result = await handleUpload({
      token,
      request: req,
      body: req.body,
      onBeforeGenerateToken: async (_pathname, clientPayload) => {
        let kind = "image";
        let requestedMb;
        try {
          const payload = JSON.parse(clientPayload || "{}");
          kind = payload.kind || "image";
          requestedMb = payload.maxMb;
        } catch {
          kind = "image";
        }
        const isDocument = kind === "document";
        // Only documents may raise their own limit; images stay at the
        // configured cap whatever the request asks for.
        const maxMb = isDocument
          ? clampMaxMb(requestedMb, DOCUMENT_MAX_MB)
          : IMAGE_MAX_MB;
        return {
          allowedContentTypes: isDocument ? DOCUMENT_TYPES : IMAGE_TYPES,
          maximumSizeInBytes: maxMb * 1024 * 1024,
          addRandomSuffix: true,
        };
      },
    });
    res.json(result);
  } catch (error) {
    res.status(400).json({ error: error.message || "Upload failed" });
  }
}

// Whether a file written to LOCAL_DIR survives a redeploy. On Vercel the code
// bundle is read-only and /tmp is wiped between invocations, so writing to disk
// there either throws or hands back a URL that will 404 — better to report the
// Blob failure than to pretend the upload worked.
function diskIsPersistent() {
  return !process.env.VERCEL;
}

// Writes the buffer and returns the stored file name (not a URL — a private
// document must not get a public-looking path).
function writeToDisk(file, dir = LOCAL_DIR) {
  fs.mkdirSync(dir, { recursive: true });
  const name = safeName(file);
  fs.writeFileSync(path.join(dir, name), file.buffer);
  return name;
}

// Writes the bytes into MySQL and returns the URL the site should save. The
// name is what identifies the row, so the URL stays valid across redeploys.
async function storeInDatabase(file) {
  // safeName() is timestamp-based, so two uploads landing in the same
  // millisecond (a bulk import) would collide on the unique index. Retry with a
  // random tail rather than failing the second file.
  let name = safeName(file);
  for (let attempt = 0; ; attempt += 1) {
    try {
      await prisma.storedFile.create({
        data: {
          name,
          mimeType: file.mimetype,
          size: file.size,
          data: file.buffer,
        },
      });
      return `/api/files/${encodeURIComponent(name)}`;
    } catch (error) {
      if (error.code === "P2002" && attempt < 3) {
        const extension = path.extname(name);
        const base = name.slice(0, name.length - extension.length);
        name = `${base}-${Math.random().toString(36).slice(2, 7)}${extension}`;
        continue;
      }
      throw error;
    }
  }
}

// Streams a stored file back to the browser. Public: every file reachable here
// was uploaded to be shown on the public site, and the name carries a timestamp
// so it is not guessable in practice.
async function getFile(req, res, next) {
  const name = path.basename(String(req.params.name || ""));
  if (!name) return res.status(404).json({ error: "Not found" });

  try {
    const file = await prisma.storedFile.findUnique({ where: { name } });
    if (!file) return res.status(404).json({ error: "Not found" });

    res.setHeader("Content-Type", file.mimeType);
    res.setHeader("Content-Length", file.size);
    // Immutable: the name embeds a timestamp, so a re-upload is a new name.
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    // Never let a mislabelled file be sniffed into something executable.
    res.setHeader("X-Content-Type-Options", "nosniff");
    if (req.query.download !== undefined) {
      res.setHeader("Content-Disposition", "attachment");
    }
    res.end(file.data);
  } catch (error) {
    next(error);
  }
}

async function storeFile(file, dir) {
  if (UPLOAD_STORE === "mysql") {
    try {
      return await storeInDatabase(file);
    } catch (error) {
      // A file larger than the server's max_allowed_packet is rejected by
      // MySQL, not by us. Fall through so the upload still lands somewhere
      // rather than failing outright.
      console.warn(
        `Could not store the upload in MySQL (${error.code || error.message}); ` +
          "falling back to Blob/disk.",
      );
    }
  }

  const token = process.env.BLOB_READ_WRITE_TOKEN;
  if (token && UPLOAD_STORE !== "disk") {
    try {
      const { put: blobPut } = require("@vercel/blob");
      const blob = await blobPut(
        `acu/${safeName(file)}`,
        file.buffer,
        { access: "public", token, contentType: file.mimetype },
      );
      return blob.url;
    } catch (error) {
      if (!diskIsPersistent()) throw error;
      console.warn(
        `Blob upload failed (${error.code || error.message}); storing the file ` +
          "on disk instead.",
      );
    }
  }

  return `/uploads/${writeToDisk(file, dir)}`;
}

// Applicant documents (certificates, proofs of payment) are personal, so they
// are never written to the public folder and never uploaded to a public blob
// store. They go to PRIVATE_DIR — outside `express.static` — and are served
// through an authenticated route instead. Blob is skipped on purpose: it only
// offers public access here, which is exactly what must not happen.
function storePrivateFile(file) {
  return writeToDisk(file, PRIVATE_DIR);
}

// Hands back two things: a signed, expiring handle the client can fetch now,
// and a stable `ref` that is what actually gets saved on the application. The
// token must not be the stored value — it expires, and an application outlives
// it; the ref never expires and is only resolvable by an editor.
function putTranscriptDocument(req, res) {
  if (!req.file) return res.status(400).json({ error: "No file uploaded" });
  try {
    const name = storePrivateFile(req.file);
    res.json({
      url: `/api/transcript-applications/document/${createDocToken(name)}`,
      ref: `${PRIVATE_REF_PREFIX}${name}`,
      name: req.file.originalname,
      type: req.file.mimetype,
      size: req.file.size,
    });
  } catch (error) {
    res.status(500).json({ error: storageError(error) });
  }
}

// Streams a stored document to an editor, or to an applicant who holds its
// signed token. Never cached, and never indexed.
function getDocument(req, res, next) {
  const name = readDocToken(req.params.token);
  if (!name) return res.status(404).json({ error: "Not found" });

  const file = path.join(PRIVATE_DIR, name);
  if (!fs.existsSync(file)) return res.status(404).json({ error: "Not found" });

  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  // Always download rather than render, so a mislabelled file cannot become a
  // page on this origin.
  res.setHeader("Content-Disposition", "attachment");
  res.sendFile(file, (error) => {
    if (error) next(error);
  });
}

// An editor may look at any applicant's document — by its stable `private:` ref
// (as stored on the application) or by stored file name. Both resolve to the
// same private folder; only a name ever reaches the filesystem, so the ref
// prefix is stripped rather than trusted.
function getDocumentForEditor(req, res, next) {
  let name = String(req.params.name || "");
  if (name.startsWith(PRIVATE_REF_PREFIX)) {
    name = name.slice(PRIVATE_REF_PREFIX.length);
  }
  name = path.basename(name);
  if (!name || name === "." || name.includes("..")) {
    return res.status(400).json({ error: "Invalid document name" });
  }
  const file = path.join(PRIVATE_DIR, name);
  if (!fs.existsSync(file)) return res.status(404).json({ error: "Not found" });

  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Disposition", "attachment");
  res.sendFile(file, (error) => {
    if (error) next(error);
  });
}

function storageError(error) {
  const reason = error.code || error.message || "unknown error";
  if (process.env.BLOB_READ_WRITE_TOKEN && !diskIsPersistent()) {
    return (
      "The file store rejected this upload and this host has no persistent " +
      `disk to fall back to. Check BLOB_READ_WRITE_TOKEN. (${reason})`
    );
  }
  return (
    `The file could not be stored. Check that UPLOAD_DIR (${LOCAL_DIR}) exists ` +
    `and that the server can write to it. (${reason})`
  );
}

async function put(req, res) {
  if (!req.file) return res.status(400).json({ error: "No file uploaded" });
  try {
    const url = await storeFile(req.file, LOCAL_DIR);
    res.json({ url });
  } catch (error) {
    res.status(500).json({ error: storageError(error) });
  }
}

// Same storage, but returns the metadata the Document model records so the
// admin can save the original filename, MIME type and byte size.
async function putDocument(req, res) {
  if (!req.file) return res.status(400).json({ error: "No file uploaded" });
  try {
    const url = await storeFile(req.file, LOCAL_DIR);
    res.json({
      url,
      name: req.file.originalname,
      type: req.file.mimetype,
      size: req.file.size,
    });
  } catch (error) {
    res.status(500).json({ error: storageError(error) });
  }
}

module.exports = {
  parseUpload,
  put,
  parseDocumentUpload,
  parseTranscriptUpload,
  putDocument,
  putTranscriptDocument,
  getDocument,
  getDocumentForEditor,
  getFile,
  clientUploadToken,
};
