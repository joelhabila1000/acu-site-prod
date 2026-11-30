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
  "status",
  "sortOrder",
];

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
  const items = await prisma.webinar.findMany({
    where,
    orderBy: [{ date: "asc" }, { id: "asc" }],
  });
  res.json({ data: items, total: items.length });
}

async function get(req, res) {
  const id = Number(req.params.id);
  const item = await prisma.webinar.findUnique({ where: { id } });
  if (!item) return res.status(404).json({ error: "Not found" });
  res.json(item);
}

async function create(req, res) {
  const { title } = req.body;
  if (!title) return res.status(400).json({ error: "Title is required" });
  const created = await prisma.webinar.create({ data: pick(req.body) });
  res.json(created);
}

async function update(req, res) {
  const id = Number(req.params.id);
  const updated = await prisma.webinar.update({
    where: { id },
    data: pick(req.body),
  });
  res.json(updated);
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
