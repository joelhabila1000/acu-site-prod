const { zoomConfigured, buildMeetingSignature } = require("../lib/zoom");

// GET /api/events/:id/zoom-signature
//
// The meeting number and passcode come from the event record, never from the
// query string, so a visitor cannot ask the server to sign a JWT for an
// arbitrary meeting. A non-live event is refused unless the caller is an
// editor, which keeps the token (and the meeting) for the scheduled window.
async function signature(req, res) {
  const prisma = require("../lib/prisma");
  const { eventLiveState } = require("../lib/liveWindow");

  if (!zoomConfigured()) {
    return res.status(503).json({
      error:
        "Live video is not configured on this server. The site will show a " +
        "Join in Zoom link instead.",
      configured: false,
    });
  }

  const id = Number(req.params.id);
  const event = await prisma.event.findUnique({ where: { id } });
  if (!event) return res.status(404).json({ error: "Not found" });

  const visible = req.user || event.status === "published";
  if (!visible) return res.status(404).json({ error: "Not found" });

  if (!event.zoomMeetingId) {
    return res
      .status(400)
      .json({ error: "This event has no Zoom meeting number set." });
  }

  // An editor may preview the player before the event goes live.
  const { live } = eventLiveState(event);
  if (!live && !req.user) {
    return res
      .status(409)
      .json({ error: "This event is not live yet.", live: false });
  }

  const signature = buildMeetingSignature({
    meetingNumber: event.zoomMeetingId.replace(/\s+/g, ""),
    role: 0,
  });

  res.json({
    signature,
    meetingNumber: event.zoomMeetingId.replace(/\s+/g, ""),
    passcode: event.zoomPasscode || "",
    sdkKey: process.env.ZOOM_SDK_CLIENT_ID,
  });
}

function handle(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

module.exports = { signature: handle(signature) };
