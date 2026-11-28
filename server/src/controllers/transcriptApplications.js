const crypto = require("crypto");
const prisma = require("../lib/prisma");
const { PRIVATE_REF_PREFIX } = require("../lib/docToken");

// Fees are the university's official schedule, effective 2026/2027. The server
// owns them so a request cannot pick its own price; keep this in step with
// src/data/transcriptServices.js.
const SERVICES = {
  "official-transcript-nigeria": {
    label: "Official Transcript Within Nigeria",
    fee: 20000,
    needsInstitution: true,
  },
  "official-transcript-international": {
    label: "Official Transcript Outside Nigeria",
    fee: 50000,
    needsInstitution: true,
  },
  "student-transcript": {
    label: "Student Transcript",
    fee: 20000,
    needsInstitution: false,
  },
  "recommendation-letter": {
    label: "Recommendation Letter",
    fee: 25000,
    needsInstitution: true,
  },
  "recommendation-letter-generic": {
    label: "Recommendation Letter (To Whom It May Concern)",
    fee: 25000,
    needsInstitution: false,
  },
  "proficiency-english": {
    label: "Proficiency in English",
    fee: 25000,
    needsInstitution: true,
  },
  "proficiency-english-generic": {
    label: "Proficiency in English (To Whom It May Concern)",
    fee: 25000,
    needsInstitution: false,
  },
  "verification-nigeria": {
    label: "Verification Within Nigeria",
    fee: 15000,
    needsInstitution: true,
  },
  "verification-international": {
    label: "Verification Outside Nigeria",
    fee: 20000,
    needsInstitution: true,
  },
  "verification-current-student": {
    label: "Verification Current Student",
    fee: 20000,
    needsInstitution: false,
  },
};

const STATUSES = [
  "submitted",
  "payment_verification",
  "under_review",
  "processing",
  "ready",
  "completed",
];

const WRITABLE = [
  "service",
  "fullName",
  "matricNumber",
  "email",
  "phone",
  "gender",
  "faculty",
  "department",
  "programme",
  "graduationYear",
  "category",
  "institutionName",
  "institutionAddress",
  "destinationCountry",
  "institutionEmail",
  "wesReference",
  "ddrCode",
  "notes",
  "certificateUrl",
  "paymentProofUrl",
  "status",
];

function pick(body) {
  const data = {};
  for (const key of WRITABLE) {
    if (body[key] !== undefined) data[key] = body[key];
  }
  return data;
}

function required(body, keys) {
  return keys.filter((key) => !String(body[key] || "").trim());
}

function newReference() {
  const year = new Date().getFullYear();
  const suffix = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `ACU-TR-${year}-${suffix}`;
}

function publicView(row) {
  return {
    reference: row.reference,
    service: row.service,
    serviceLabel: (SERVICES[row.service] || {}).label || row.service,
    fee: row.fee,
    status: row.status,
    history: Array.isArray(row.history) ? row.history : [],
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

// Public: submit a request. The fee comes from SERVICES, never from the client,
// and the status starts at "submitted" — nothing is marked paid or approved here.
async function create(req, res) {
  const body = req.body || {};
  const missing = required(body, [
    "service",
    "fullName",
    "matricNumber",
    "email",
    "phone",
    "category",
  ]);
  if (missing.length)
    return res.status(400).json({ error: `Missing: ${missing.join(", ")}` });
  if (!SERVICES[body.service])
    return res.status(400).json({ error: "Unknown service" });

  const service = SERVICES[body.service];
  if (
    service.needsInstitution &&
    required(body, ["institutionName", "institutionAddress"]).length
  )
    return res
      .status(400)
      .json({ error: "Receiving institution name and address are required" });

  const data = pick(body);
  data.fee = service.fee;
  data.status = "submitted";

  // Supporting documents must be refs this server issued via the upload route,
  // not arbitrary URLs. Anything else is dropped, so the record can only ever
  // point into the private store.
  for (const key of ["certificateUrl", "paymentProofUrl"]) {
    const value = data[key];
    if (value === undefined || value === null || value === "") continue;
    if (typeof value !== "string" || !value.startsWith(PRIVATE_REF_PREFIX)) {
      return res
        .status(400)
        .json({ error: `Invalid ${key}. Please re-upload the document.` });
    }
    if (value.includes("..") || value.includes("/") || value.includes("\\")) {
      return res
        .status(400)
        .json({ error: `Invalid ${key}. Please re-upload the document.` });
    }
  }

  data.history = [
    {
      status: "submitted",
      at: new Date().toISOString(),
      note: "Application received.",
    },
  ];

  for (let attempt = 0; attempt < 5; attempt += 1) {
    data.reference = newReference();
    try {
      const created = await prisma.transcriptApplication.create({ data });
      return res.status(201).json(publicView(created));
    } catch (error) {
      // P2002 = the reference collided; draw another one.
      if (error.code !== "P2002") throw error;
    }
  }
  return res
    .status(500)
    .json({ error: "Could not allocate a reference. Please try again." });
}

// Public: look a request up with its reference AND matriculation number, so a
// reference number alone is not enough to read someone else's application.
async function track(req, res) {
  const reference = String(req.query.reference || "").trim();
  const matricNumber = String(req.query.matricNumber || "").trim();
  if (!reference || !matricNumber)
    return res
      .status(400)
      .json({ error: "Reference number and matriculation number are required" });

  // MySQL's default collation is already case-insensitive, so the comparisons
  // below need no `mode` option (the MySQL client does not accept one).
  const row = await prisma.transcriptApplication.findFirst({
    where: {
      reference: { equals: reference },
      matricNumber: { equals: matricNumber },
    },
  });
  if (!row)
    return res.status(404).json({ error: "No application matches those details" });
  res.json(publicView(row));
}

async function list(req, res) {
  const { q } = req.query;
  const where = q
    ? {
        OR: [
          { reference: { contains: q } },
          { fullName: { contains: q } },
          { matricNumber: { contains: q } },
          { email: { contains: q } },
        ],
      }
    : {};
  const items = await prisma.transcriptApplication.findMany({
    where,
    orderBy: { createdAt: "desc" },
  });
  res.json({ data: items, total: items.length });
}

async function get(req, res) {
  const id = Number(req.params.id);
  const item = await prisma.transcriptApplication.findUnique({ where: { id } });
  if (!item) return res.status(404).json({ error: "Not found" });
  res.json(item);
}

// Admin: advance the request. Every status change is appended to the history so
// the applicant's tracker shows a real timestamp for each stage.
async function update(req, res) {
  const id = Number(req.params.id);
  const existing = await prisma.transcriptApplication.findUnique({ where: { id } });
  if (!existing) return res.status(404).json({ error: "Not found" });

  const data = pick(req.body);
  if (data.status !== undefined) {
    if (!STATUSES.includes(data.status))
      return res.status(400).json({ error: "Unknown status" });
    if (data.status !== existing.status) {
      const history = Array.isArray(existing.history) ? existing.history : [];
      data.history = [
        ...history,
        {
          status: data.status,
          at: new Date().toISOString(),
          note: String(req.body.note || "").trim() || undefined,
        },
      ];
    }
  }

  const updated = await prisma.transcriptApplication.update({ where: { id }, data });
  res.json(updated);
}

async function remove(req, res) {
  const id = Number(req.params.id);
  await prisma.transcriptApplication.delete({ where: { id } });
  res.json({ success: true });
}

function handle(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

module.exports = {
  SERVICES,
  STATUSES,
  create: handle(create),
  track: handle(track),
  list: handle(list),
  get: handle(get),
  update: handle(update),
  remove: handle(remove),
};
