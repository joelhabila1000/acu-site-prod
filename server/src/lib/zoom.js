// Zoom Meeting SDK authorization.
//
// The web Meeting SDK refuses to start or join without a short-lived JWT signed
// with the app's Client Secret, so the secret never reaches the browser: the
// client asks this server for a signature and gets only the token.
//
// Create a "Meeting SDK" app at https://marketplace.zoom.us and put its Client
// ID and Client Secret in ZOOM_SDK_CLIENT_ID / ZOOM_SDK_CLIENT_SECRET. Without
// them the site still works — it falls back to a "Join in Zoom" link.

function clientId() {
  return String(process.env.ZOOM_SDK_CLIENT_ID || "").trim();
}

function clientSecret() {
  return String(process.env.ZOOM_SDK_CLIENT_SECRET || "").trim();
}

// True only when both halves of the SDK credentials are present.
function zoomConfigured() {
  return Boolean(clientId() && clientSecret());
}

// base64url without padding, as JWTs require.
function b64url(input) {
  return Buffer.from(input)
    .toString("base64")
    .replace(/=+$/, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

// Builds the HS256 Meeting SDK JWT. `role` is 0 for a participant, 1 for a host.
// The token is valid for two hours, the same window Zoom's own samples use.
function buildMeetingSignature({ meetingNumber, role = 0, ttlSeconds = 7200 }) {
  const iat = Math.round(Date.now() / 1000) - 30;
  const exp = iat + ttlSeconds;

  const header = { alg: "HS256", typ: "JWT" };
  const payload = {
    appKey: clientId(),
    mn: String(meetingNumber),
    role,
    iat,
    exp,
    tokenExp: exp,
    // Prefer WebRTC video so the player does not fall back to the heavier WASM
    // decoder on browsers that support it.
    video_webrtc_mode: 1,
  };

  const signingInput = `${b64url(JSON.stringify(header))}.${b64url(
    JSON.stringify(payload),
  )}`;
  const signature = require("crypto")
    .createHmac("sha256", clientSecret())
    .update(signingInput)
    .digest("base64")
    .replace(/=+$/, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");

  return `${signingInput}.${signature}`;
}

module.exports = {
  zoomConfigured,
  buildMeetingSignature,
  sdkClientId: clientId,
};
