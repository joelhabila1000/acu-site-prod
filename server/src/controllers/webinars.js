const prisma = require("../lib/prisma");

const WRITABLE = [
  "title",
  "category",
  "date",
  "time",
  "duration",
  "speaker",
  "speakerRole",
  "platform",
  "summary",
  "registerUrl",
  "recordingUrl",
  "fileUrl",
  "status",
  "sortOrder",
];

// The columns that predate webinar materials. If a deploy lands before
// `node scripts/sync-webinar-file.js --apply` (or `npx prisma db push`), the
// fileUrl column is absent and a full select fails with P2022. Reads fall back
// to these columns so the public page and admin keep working; writes without
// materials also save.
const BASE_SELECT = {
  id: true,
  title: true,
  category: true,
  date: true,
  time: true,
  duration: true,
  speaker: true,
  speakerRole: true,
  platform: true,
  summary: true,
  registerUrl: true,
  recordingUrl: true,
  status: true,
  sortOrder: true,
  createdAt: true,
  updatedAt: true,
};

function isMissingColumnError(error) {
  if (!error) return false;
  if (error.code === "P2022") return true;
  return /column .* does not exist/i.test(String(error.message || ""));
}

// Managed hosts do not run scripts/sync-webinar-file.js during deploy, so the
// first request that detects the missing column adds it in place and retries.
// The ALTER is additive (a nullable VARCHAR) and checked against
// INFORMATION_SCHEMA first. Deduped so concurrent requests only try once.
let ensureColumnPromise = null;

function ensureFileUrlColumn() {
  if (!ensureColumnPromise) {
    ensureColumnPromise = (async () => {
      try {
        const rows = await prisma.$queryRawUnsafe(
          "SELECT COUNT(*) AS n FROM INFORMATION_SCHEMA.COLUMNS " +
            "WHERE TABLE_SCHEMA = DATABASE() " +
            "AND TABLE_NAME = 'Webinar' AND COLUMN_NAME = 'fileUrl'",
        );
        if (rows.length && Number(rows[0].n) > 0) return true;
        await prisma.$executeRawUnsafe(
          "ALTER TABLE `Webinar` ADD COLUMN `fileUrl` VARCHAR(512) NULL AFTER `recordingUrl`",
        );
        console.log("Added missing Webinar.fileUrl column to the database.");
        return true;
      } catch (error) {
        console.warn(
          "Could not add the Webinar.fileUrl column automatically (" +
            (error.code || error.message) +
            "). Run `node scripts/sync-webinar-file.js --apply` on the server.",
        );
        return false;
      }
    })();
  }
  return ensureColumnPromise;
}

async function readWithFallback(runFull, runBase) {
  try {
    return await runFull();
  } catch (error) {
    if (!isMissingColumnError(error)) throw error;
    if (await ensureFileUrlColumn()) {
      return runFull();
    }
    console.warn(
      "Webinar materials column is missing from the database — serving " +
        "webinars without materials. Run `node scripts/sync-webinar-file.js --apply`.",
    );
    return runBase();
  }
}

function hasMaterials(data) {
  return typeof data.fileUrl === "string" && data.fileUrl.trim() !== "";
}

function explainMissingColumn(error) {
  if (isMissingColumnError(error)) {
    const err = new Error(
      "The webinar materials column is missing from the database, so a webinar " +
        "with materials cannot be saved. Run " +
        "`node scripts/sync-webinar-file.js --apply` on the server (or " +
        "`npx prisma db push`), then try again.",
    );
    err.status = 503;
    err.expose = true;
    return err;
  }
  return error;
}

function pick(body) {
  const data = {};
  for (const key of WRITABLE) {
    if (body[key] !== undefined) data[key] = body[key];
  }
  if ("sortOrder" in data) data.sortOrder = Number(data.sortOrder) || 0;
  if (data.date === "" || data.date === null) {
    data.date = null;
  } else if (data.date !== undefined) {
    data.date = new Date(data.date);
  }
  return data;
}

// Webinars have no draft state — both "upcoming" and "past" sessions are public,
// so unlike the other resources there is nothing to hide from anonymous readers.
// An optional `?status=` still filters for the admin.
async function list(req, res) {
  const { q, status } = req.query;
  const where = {};
  if (status) where.status = status;
  if (q) {
    where.OR = [{ title: { contains: q } }, { speaker: { contains: q } }];
  }
  const items = await readWithFallback(
    () =>
      prisma.webinar.findMany({
        where,
        orderBy: [{ date: "asc" }, { id: "asc" }],
      }),
    () =>
      prisma.webinar.findMany({
        where,
        orderBy: [{ date: "asc" }, { id: "asc" }],
        select: BASE_SELECT,
      }),
  );
  res.json({ data: items, total: items.length });
}

async function get(req, res) {
  const id = Number(req.params.id);
  const item = await readWithFallback(
    () => prisma.webinar.findUnique({ where: { id } }),
    () => prisma.webinar.findUnique({ where: { id }, select: BASE_SELECT }),
  );
  if (!item) return res.status(404).json({ error: "Not found" });
  res.json(item);
}

async function create(req, res) {
  const { title } = req.body;
  if (!title) return res.status(400).json({ error: "Title is required" });
  const data = pick(req.body);
  try {
    const created = await prisma.webinar.create({ data });
    res.json(created);
  } catch (error) {
    if (isMissingColumnError(error)) {
      if (hasMaterials(data) && (await ensureFileUrlColumn())) {
        const created = await prisma.webinar.create({ data });
        return res.json(created);
      }
      if (!hasMaterials(data)) {
        const base = { ...data };
        delete base.fileUrl;
        const created = await prisma.webinar.create({ data: base });
        return res.json(created);
      }
    }
    throw explainMissingColumn(error);
  }
}

async function update(req, res) {
  const id = Number(req.params.id);
  const data = pick(req.body);
  try {
    const updated = await prisma.webinar.update({ where: { id }, data });
    res.json(updated);
  } catch (error) {
    if (isMissingColumnError(error)) {
      if (hasMaterials(data) && (await ensureFileUrlColumn())) {
        const updated = await prisma.webinar.update({ where: { id }, data });
        return res.json(updated);
      }
      if (!hasMaterials(data)) {
        const base = { ...data };
        delete base.fileUrl;
        const updated = await prisma.webinar.update({ where: { id }, data: base });
        return res.json(updated);
      }
    }
    throw explainMissingColumn(error);
  }
}

async function remove(req, res) {
  const id = Number(req.params.id);
  await prisma.webinar.delete({ where: { id } });
  res.json({ success: true });
}

function handle(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

module.exports = {
  list: handle(list),
  get: handle(get),
  create: handle(create),
  update: handle(update),
  remove: handle(remove),
};
