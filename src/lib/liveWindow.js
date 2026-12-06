// Mirror of server/src/lib/liveWindow.js for the browser. The API sends the
// computed `live` flag with each event, but the site also counts down to the
// start locally, so it re-evaluates the window on a timer without another
// request. Keep the two files in step — including the timezone offset.

// Clock times are University wall-clock time (WAT, UTC+1, no DST).
const SITE_TZ_OFFSET_MINUTES = 60;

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

function instantFor(dateValue, timeValue) {
  const date = new Date(dateValue);
  if (Number.isNaN(date.getTime())) return null;
  const time = parseTime(timeValue);
  const offset = SITE_TZ_OFFSET_MINUTES * 60 * 1000;
  if (!time) {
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

export function eventLiveState(event, now = Date.now()) {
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

  return { live: now >= startsAt && now < endsAt, startsAt, endsAt };
}

export function eventHasStream(event) {
  return Boolean(
    event && (event.zoomMeetingId || event.liveEmbedUrl || event.zoomJoinUrl),
  );
}
