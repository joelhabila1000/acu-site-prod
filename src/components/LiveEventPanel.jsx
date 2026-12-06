import { useState } from "react";
import ZoomPlayer from "./ZoomPlayer.jsx";
import { useEventLive } from "../lib/useEventLive.js";
import "./LiveEventPanel.css";

function formatWhen(ms) {
  if (!ms) return "";
  // Show the University's clock time (WAT, UTC+1), not the visitor's zone.
  return new Date(ms).toLocaleString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Africa/Lagos",
  });
}

// Turns a YouTube / Vimeo / HLS "watch" link into an embeddable one; anything
// already an embed URL is left as-is. Returns null when there is nothing usable.
function toEmbedUrl(value) {
  if (!value) return null;
  const url = String(value).trim();
  if (!url) return null;

  const yt = url.match(
    /(?:youtube\.com\/(?:watch\?v=|live\/|embed\/)|youtu\.be\/)([\w-]{6,})/i,
  );
  if (yt) return `https://www.youtube-nocookie.com/embed/${yt[1]}?autoplay=1`;

  const vimeo = url.match(/vimeo\.com\/(?:video\/)?(\d+)/i);
  if (vimeo) return `https://player.vimeo.com/video/${vimeo[1]}?autoplay=1`;

  if (/^https?:\/\//i.test(url)) return url;
  return null;
}

export default function LiveEventPanel({ event, token, userName }) {
  const { live, startsAt, hasStream } = useEventLive(event);
  const [embedFailed, setEmbedFailed] = useState(false);

  if (!event || !hasStream) return null;

  const embedUrl = event.liveEmbedUrl ? toEmbedUrl(event.liveEmbedUrl) : null;

  if (!live) {
    // A stream that has not started yet. Nothing to show for a past event.
    if (!startsAt || startsAt < Date.now()) return null;
    return (
      <div className="live-panel live-panel--upcoming">
        <span className="live-panel__pill live-panel__pill--soon">Upcoming live</span>
        <p>
          This event will be streamed live on <strong>{formatWhen(startsAt)}</strong>.
          The player appears here automatically when it starts.
        </p>
        {event.zoomJoinUrl && (
          <a
            className="btn btn-outline"
            href={event.zoomJoinUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            Meeting link
          </a>
        )}
      </div>
    );
  }

  return (
    <section className="live-panel live-panel--live" aria-label="Live stream">
      <div className="live-panel__head">
        <span className="live-panel__pill live-panel__pill--live">
          <span className="live-panel__dot" aria-hidden="true" />
          Live now
        </span>
        <span className="live-panel__title">{event.title}</span>
        {event.zoomJoinUrl && (
          <a
            className="btn btn-navy live-panel__join"
            href={event.zoomJoinUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            Join in Zoom
          </a>
        )}
      </div>

      {embedUrl && !embedFailed ? (
        <div className="live-panel__frame">
          <iframe
            src={embedUrl}
            title={`${event.title} — live stream`}
            allow="autoplay; fullscreen; picture-in-picture; encrypted-media"
            allowFullScreen
            onError={() => setEmbedFailed(true)}
          />
        </div>
      ) : event.zoomMeetingId ? (
        <ZoomPlayer
          event={event}
          token={token}
          userName={userName}
          onError={() => setEmbedFailed(true)}
        />
      ) : (
        <div className="live-panel__fallback">
          <p>The stream is live. Use the button above to join in Zoom.</p>
        </div>
      )}
    </section>
  );
}
