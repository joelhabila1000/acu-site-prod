// When is an event "live"?
//
// Shared by the API and the site so the LIVE badge, the home-page callout and
// the player all flip on the same instant. An event is live during
//   [eventDate + startTime, eventDate + endTime)
// and stays live for a whole day when it has no times. `liveOverride` wins:
//   "on"  — force live regardless of the clock (used when a stream starts late)
//   "off" — force offline even inside the window
//   "auto" (default) — follow the schedule
//
// The clock times are wall-clock times at the University, not UTC: "10:00" means
// 10:00 in Oyo. Nigeria is WAT (UTC+1) with no daylight saving, so a constant
// offset converts to the real instant and server and browser always agree no
// matter which timezone either runs in. Change SITE_TZ_OFFSET_MINUTES (and the
// copy in src/lib/liveWindow.js) if the University ever moves to another zone.
const SITE_TZ_OFFSET_MINUTES = 60;

// "HH:MM", "HH:MM:SS", "9:00am", "9.00 pm" → { hours, minutes } or null.
function parseTime(value) {
  if (!value) return null;
  const text = String(value).trim().toLowerCase();
  const match = text.match(/^(\d{1,2})[:.](\d{2})\s*(am|pm)?$/);
  if (!match) return null;
  let hours = Number(match[1]);
  const minutes = Number(match[2]);
  const meridiem = match[3];
  if (Number.isNaN(hours) || Number.isNaN(minutes) || minutes > 59) return null;
  if (meridiem === "pm" && hours < 12) hours += 12;
  if (meridiem === "am" && hours === 12) hours = 0;
  if (hours > 23) return null;
  return { hours, minutes };
}

// The UTC milliseconds for a calendar day plus an optional clock time, with the
// clock read as University wall-clock time (WAT).
function instantFor(dateValue, timeValue) {
  const date = new Date(dateValue);
  if (Number.isNaN(date.getTime())) return null;
  const time = parseTime(timeValue);
  const offset = SITE_TZ_OFFSET_MINUTES * 60 * 1000;
  if (!time) {
    // No usable time: treat the event as spanning the whole day it is dated.
    return (
      Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) -
      offset
    );
  }
  return (
    Date.UTC(
      date.getUTCFullYear(),
      date.getUTCMonth(),
      date.getUTCDate(),
      time.hours,
      time.minutes,
    ) - offset
  );
}

// Returns { live, startsAt, endsAt } for an event row. `now` is injectable so
// the client can re-use this without reading the clock twice.
function eventLiveState(event, now = Date.now()) {
  if (!event) return { live: false, startsAt: null, endsAt: null };

  if (event.liveOverride === "on") {
    return { live: true, startsAt: null, endsAt: null, forced: true };
  }
  if (event.liveOverride === "off") {
    return { live: false, startsAt: null, endsAt: null, forced: true };
  }

  const startsAt = instantFor(event.eventDate, event.startTime);
  if (startsAt === null) return { live: false, startsAt: null, endsAt: null };

  const endTime = parseTime(event.endTime);
  const date = new Date(event.eventDate);
  const endsAt = endTime
    ? Date.UTC(
        date.getUTCFullYear(),
        date.getUTCMonth(),
        date.getUTCDate(),
        endTime.hours,
        endTime.minutes,
      ) -
      SITE_TZ_OFFSET_MINUTES * 60 * 1000
    : startsAt + 24 * 60 * 60 * 1000;

  return {
    live: now >= startsAt && now < endsAt,
    startsAt,
    endsAt,
  };
}

// True when the event is configured for live streaming at all — a Zoom meeting
// or a fallback player. The site only shows live chrome for these events.
function eventHasStream(event) {
  return Boolean(
    event && (event.zoomMeetingId || event.liveEmbedUrl || event.zoomJoinUrl),
  );
}

module.exports = { parseTime, instantFor, eventLiveState, eventHasStream };
