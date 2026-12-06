import { useEffect, useRef, useState } from "react";
import { API_BASE } from "../lib/api.js";
import "./ZoomPlayer.css";

// Loads Zoom's component-view Meeting SDK from its CDN once per page.
//
// It cannot be bundled with npm here: @zoom/meetingsdk pins React 18.3.1 and
// this site is on React 19, so installing it breaks the build. The CDN build is
// self-contained (it injects its own styles) and attaches ZoomMtgEmbedded to the
// window, firing "zoom-embedded-ready" when it is ready.
const SDK_VERSION = "6.10.5";
const SDK_URL = `https://source.zoom.us/${SDK_VERSION}/zoom-meeting-embedded-${SDK_VERSION}.min.js`;

let sdkPromise = null;

function loadZoomSdk() {
  if (typeof window === "undefined") return Promise.reject(new Error("no window"));
  if (window.ZoomMtgEmbedded) return Promise.resolve(window.ZoomMtgEmbedded);
  if (sdkPromise) return sdkPromise;

  sdkPromise = new Promise((resolve, reject) => {
    const onReady = () => {
      if (window.ZoomMtgEmbedded) resolve(window.ZoomMtgEmbedded);
      else reject(new Error("Zoom SDK loaded without ZoomMtgEmbedded"));
    };
    // The script signals completion with this event; also poll as a fallback
    // for browsers that had already finished before the listener attached.
    window.addEventListener("zoom-embedded-ready", onReady, { once: true });

    const script = document.createElement("script");
    script.src = SDK_URL;
    script.async = true;
    script.onload = () => {
      if (window.ZoomMtgEmbedded) {
        resolve(window.ZoomMtgEmbedded);
      } else {
        // Give the bundle a tick to run after load, then fall back to polling.
        let tries = 0;
        const timer = window.setInterval(() => {
          tries += 1;
          if (window.ZoomMtgEmbedded) {
            window.clearInterval(timer);
            resolve(window.ZoomMtgEmbedded);
          } else if (tries > 40) {
            window.clearInterval(timer);
            reject(new Error("Zoom SDK did not initialise"));
          }
        }, 100);
      }
    };
    script.onerror = () => reject(new Error("Could not load the Zoom SDK"));
    document.body.appendChild(script);
  });

  return sdkPromise;
}

// Fetch a short-lived Meeting SDK JWT from our API. The meeting number and
// passcode are decided server-side from the event, so the browser never asks
// for a signature on an arbitrary meeting.
async function fetchSignature(eventId, token) {
  const res = await fetch(`${API_BASE}/api/events/${eventId}/zoom-signature`, {
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = new Error(body.error || "Could not authorise the live player");
    error.code = res.status;
    throw error;
  }
  return body;
}

export default function ZoomPlayer({ event, token, userName, onError }) {
  const rootRef = useRef(null);
  const clientRef = useRef(null);
  const [status, setStatus] = useState("loading"); // loading | ready | error
  const [message, setMessage] = useState("");
  const [needsName, setNeedsName] = useState(!userName);

  // Kept in a ref so a changing callback prop does not tear down and rebuild the
  // meeting; the effect only depends on the values that identify the session.
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  // The database id drives the signature request. Read once so the effect's
  // dependency list stays a simple, statically checkable value.
  const eventId = event && event.eventId;

  // A name is required by Zoom; remember the visitor's choice for next time.
  const [displayName, setDisplayName] = useState(
    () =>
      userName ||
      (typeof window !== "undefined" && window.localStorage.getItem("acu-live-name")) ||
      "",
  );

  useEffect(() => {
    if (needsName || !displayName.trim() || !event || !eventId) return undefined;

    let cancelled = false;

    async function start() {
      setStatus("loading");
      setMessage("");
      try {
        const SDK = await loadZoomSdk();
        const auth = await fetchSignature(eventId, token);
        if (cancelled) return;

        if (!rootRef.current) return;

        // A fresh client per mount; component view keeps a singleton internally.
        const client = SDK.createClient();
        clientRef.current = client;

        await client.init({
          zoomAppRoot: rootRef.current,
          language: "en-US",
          patchJsMedia: true,
          customize: {
            video: {
              isResizable: true,
              viewSizes: { default: { width: 1000, height: 600 } },
            },
          },
        });
        if (cancelled) return;

        await client.join({
          signature: auth.signature,
          meetingNumber: auth.meetingNumber,
          password: auth.passcode || "",
          userName: displayName.trim(),
        });
        if (cancelled) return;

        window.localStorage.setItem("acu-live-name", displayName.trim());
        setStatus("ready");
      } catch (err) {
        if (cancelled) return;
        const text =
          err && err.code === 409
            ? "This event is not live yet."
            : err && err.code === 503
              ? "Live video is not set up on the server. Use the Join in Zoom button instead."
              : err && err.message
                ? err.message
                : "Could not start the live player.";
        setStatus("error");
        setMessage(text);
        if (onErrorRef.current) onErrorRef.current(text);
      }
    }

    start();

    return () => {
      cancelled = true;
      const client = clientRef.current;
      clientRef.current = null;
      // Leaving the page must actually leave the meeting, or the audio keeps
      // playing after navigation.
      if (client && typeof client.leaveMeeting === "function") {
        try {
          client.leaveMeeting();
        } catch {
          /* already gone */
        }
      }
    };
  }, [event, eventId, token, needsName, displayName]);

  if (needsName) {
    return (
      <div className="zoom-player zoom-player--gate">
        <h3>Join the live stream</h3>
        <p>Enter your name so the host and other viewers can see who joined.</p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (displayName.trim()) setNeedsName(false);
          }}
        >
          <input
            type="text"
            value={displayName}
            placeholder="Your name"
            autoFocus
            maxLength={60}
            onChange={(e) => setDisplayName(e.target.value)}
          />
          <button type="submit" className="btn btn-navy" disabled={!displayName.trim()}>
            Watch live
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="zoom-player">
      <div ref={rootRef} id="meetingSDKElement" className="zoom-player__root" />
      {status === "loading" && (
        <div className="zoom-player__overlay">
          <span className="zoom-player__spinner" aria-hidden="true" />
          <p>Starting the live stream…</p>
        </div>
      )}
      {status === "error" && (
        <div className="zoom-player__overlay zoom-player__overlay--error">
          <p>{message}</p>
          {event && event.zoomJoinUrl && (
            <a
              className="btn btn-navy"
              href={event.zoomJoinUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              Open in Zoom
            </a>
          )}
        </div>
      )}
    </div>
  );
}
