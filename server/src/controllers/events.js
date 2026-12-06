const prisma = require("../lib/prisma");
const {
  applyPublicListFilter,
  isPubliclyVisible,
} = require("../lib/visibility");
const { parseTake } = require("../lib/pagination");
const { eventLiveState, eventHasStream } = require("../lib/liveWindow");

const WRITABLE = [
  "title",
  "description",
  "image",
  "images",
  "eventDate",
  "startTime",
  "endTime",
  "venue",
  "status",
  "zoomMeetingId",
  "zoomPasscode",
  "zoomJoinUrl",
  "liveEmbedUrl",
  "liveOverride",
];

const LIVE_OVERRIDES = ["auto", "on", "off"];

function pick(body) {
  const data = {};
  for (const key of WRITABLE) {
    if (body[key] !== undefined) {
      // Empty strings mean "not set" for the optional stream fields, so a
      // cleared admin input becomes NULL rather than "".
      data[key] = body[key] === "" ? null : body[key];
    }
  }
  if (data.eventDate !== undefined) data.eventDate = new Date(data.eventDate);
  if (data.liveOverride === null) data.liveOverride = "auto";
  if (data.liveOverride && !LIVE_OVERRIDES.includes(data.liveOverride)) {
    data.liveOverride = "auto";
  }
  if (data.status === "published" && !data.eventDate) {
    data.eventDate = new Date();
  }
  return data;
}

// Adds the computed live window so the site does not have to duplicate the
// schedule rules (it still re-checks locally for the countdown).
function withLive(row) {
  if (!row) return row;
  return {
    ...row,
    hasStream: eventHasStream(row),
    live: eventLiveState(row),
  };
}

async function list(req, res) {
  const { q, status, limit } = req.query;
  const where = {};
  applyPublicListFilter(req, where, status, "published");
  if (q) {
    where.OR = [
      { title: { contains: q } },
      { description: { contains: q } },
    ];
  }
  const items = await prisma.event.findMany({
    where,
    orderBy: { eventDate: "desc" },
    take: limit ? parseTake(limit) : undefined,
  });
  res.json({ data: items.map(withLive), total: items.length });
}

async function get(req, res) {
  const id = Number(req.params.id);
  const item = await prisma.event.findUnique({ where: { id } });
  if (!item) return res.status(404).json({ error: "Not found" });
  if (!isPubliclyVisible(req, item, "published"))
    return res.status(404).json({ error: "Not found" });
  res.json(withLive(item));
}

async function create(req, res) {
  const { title, description } = req.body;
  if (!title || !description)
    return res.status(400).json({ error: "Title and description required" });
  const created = await prisma.event.create({ data: pick(req.body) });
  res.json(withLive(created));
}

async function update(req, res) {
  const id = Number(req.params.id);
  const updated = await prisma.event.update({
    where: { id },
    data: pick(req.body),
  });
  res.json(withLive(updated));
}

async function remove(req, res) {
  const id = Number(req.params.id);
  await prisma.event.delete({ where: { id } });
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
