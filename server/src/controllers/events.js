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

// The Event columns that predate live streaming. If a deploy lands before its
// `prisma db push` (or `node scripts/sync-live-columns.js --apply`), the five
// live columns are absent and a `SELECT *`-style query fails outright — which
// used to 500 the whole news & events feed. Falling back to these keeps the
// public site up; stream features are simply unavailable until the column is
// added. Keep this list to real columns that always exist.
const BASE_SELECT = {
  id: true,
  title: true,
  description: true,
  image: true,
  images: true,
  eventDate: true,
  startTime: true,
  endTime: true,
  venue: true,
  status: true,
  createdAt: true,
  updatedAt: true,
};

// Prisma reports a missing column as P2022 ("The column … does not exist").
function isMissingColumnError(error) {
  if (!error) return false;
  if (error.code === "P2022") return true;
  return /column .* does not exist/i.test(String(error.message || ""));
}

// Runs a Prisma read, and on a missing-column failure retries with only the
// base columns so an out-of-date schema cannot break the public pages.
async function readWithFallback(runFull, runBase) {
  try {
    return { rows: await runFull(), degraded: false };
  } catch (error) {
    if (!isMissingColumnError(error)) throw error;
    console.warn(
      "Event live columns are missing from the database — serving events " +
        "without stream fields. Run `node scripts/sync-live-columns.js --apply`.",
    );
    return { rows: await runBase(), degraded: true };
  }
}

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
  const take = limit ? parseTake(limit) : undefined;
  const { rows: items } = await readWithFallback(
    () =>
      prisma.event.findMany({
        where,
        orderBy: { eventDate: "desc" },
        take,
      }),
    () =>
      prisma.event.findMany({
        where,
        orderBy: { eventDate: "desc" },
        take,
        select: BASE_SELECT,
      }),
  );
  res.json({ data: items.map(withLive), total: items.length });
}

async function get(req, res) {
  const id = Number(req.params.id);
  const { rows: item } = await readWithFallback(
    () => prisma.event.findUnique({ where: { id } }),
    () => prisma.event.findUnique({ where: { id }, select: BASE_SELECT }),
  );
  if (!item) return res.status(404).json({ error: "Not found" });
  if (!isPubliclyVisible(req, item, "published"))
    return res.status(404).json({ error: "Not found" });
  res.json(withLive(item));
}

// A write that touches a live column on an out-of-date schema fails with the
// same missing-column error the reads recover from.
const LIVE_FIELDS = [
  "zoomMeetingId",
  "zoomPasscode",
  "zoomJoinUrl",
  "liveEmbedUrl",
  "liveOverride",
];

// Splits a pick() payload into columns that always exist and live-stream ones.
function splitLive(data) {
  const base = {};
  const live = {};
  for (const [key, value] of Object.entries(data)) {
    if (LIVE_FIELDS.includes(key)) live[key] = value;
    else base[key] = value;
  }
  return { base, live };
}

// True only when the payload actually carries streaming settings. The form sends
// liveOverride:"auto" by default, which is a no-op, so it does not count.
function hasLiveSettings(live) {
  return (
    ["zoomMeetingId", "zoomPasscode", "zoomJoinUrl", "liveEmbedUrl"].some(
      (key) =>
        live[key] !== undefined &&
        live[key] !== null &&
        String(live[key]).trim() !== "",
    ) ||
    (live.liveOverride !== undefined &&
      live.liveOverride !== null &&
      live.liveOverride !== "auto")
  );
}

// There is no safe partial write for real streaming data, so explain the fix
// instead of surfacing a raw Prisma message. A plain event (no stream settings)
// is retried without the live columns by the caller.
function explainWriteError(error) {
  if (isMissingColumnError(error)) {
    const err = new Error(
      "The live-streaming columns are missing from the database, so an event " +
        "with stream settings cannot be saved. Run " +
        "`node scripts/sync-live-columns.js --apply` on the server (or " +
        "`npx prisma db push`), then try again.",
    );
    err.status = 503;
    return err;
  }
  return error;
}

async function create(req, res) {
  const { title, description } = req.body;
  if (!title || !description)
    return res.status(400).json({ error: "Title and description required" });
  const data = pick(req.body);
  const { base, live } = splitLive(data);
  try {
    const created = await prisma.event.create({ data });
    res.json(withLive(created));
  } catch (error) {
    // A plain event on a database without the live columns: save the base
    // fields so the common case (a normal event, no stream) still works before
    // the migration is run.
    if (isMissingColumnError(error) && !hasLiveSettings(live)) {
      const created = await prisma.event.create({ data: base });
      return res.json(withLive(created));
    }
    throw explainWriteError(error);
  }
}

async function update(req, res) {
  const id = Number(req.params.id);
  const data = pick(req.body);
  const { base, live } = splitLive(data);
  try {
    const updated = await prisma.event.update({ where: { id }, data });
    res.json(withLive(updated));
  } catch (error) {
    if (isMissingColumnError(error) && !hasLiveSettings(live)) {
      const updated = await prisma.event.update({ where: { id }, data: base });
      return res.json(withLive(updated));
    }
    throw explainWriteError(error);
  }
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
