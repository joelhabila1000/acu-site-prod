// Read-only probe of the /api auth surface on a running API.
//
//   node scripts/probe-login.js http://127.0.0.1:4101 [password]
//
// Checks the three things that broke the Hostinger admin login:
//   1. /api answers JSON, never index.html (the SPA fallback swallowing it).
//   2. A wrong password is a 401 with a JSON error, not a hang.
//   3. A protected route without a token is a JSON 401.
// With a password argument it also performs one real sign-in and uses the
// returned token against /api/users. It never changes any data.
const base = (process.argv[2] || "http://127.0.0.1:4101").replace(/\/+$/, "");
const password = process.argv[3];
const username = process.env.CHECK_USERNAME || "admin";

let failures = 0;

function check(name, ok, detail) {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failures += 1;
}

function looksHtml(text) {
  return /^\s*<(?:!doctype html|html)/i.test(text || "");
}

async function call(path, options = {}) {
  const res = await fetch(`${base}${path}`, options);
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { res, text, json };
}

async function main() {
  console.log(`target: ${base}`);

  const health = await call("/api/health");
  check(
    "GET /api/health is JSON",
    health.res.ok && health.json && health.json.ok === true,
    `${health.res.status} ${health.res.headers.get("content-type")}`,
  );

  const missing = await call("/api/definitely-not-a-route");
  check(
    "unknown /api route is a JSON 404",
    missing.res.status === 404 && missing.json && !looksHtml(missing.text),
    `${missing.res.status} ${missing.res.headers.get("content-type")}`,
  );

  const unauthed = await call("/api/users");
  check(
    "protected route without a token is a JSON 401",
    unauthed.res.status === 401 && unauthed.json && !looksHtml(unauthed.text),
    `${unauthed.res.status} ${unauthed.json && unauthed.json.error}`,
  );

  const empty = await call("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });
  check(
    "login with no credentials is a JSON 400",
    empty.res.status === 400 && empty.json,
    `${empty.res.status} ${empty.json && empty.json.error}`,
  );

  const wrong = await call("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password: `wrong-${Date.now()}` }),
  });
  if (wrong.res.status === 503) {
    // The API is answering, but not from a database. That is a different fault
    // from the one this probe exists to catch, so report it as such rather than
    // as a pass or a generic failure.
    console.log(
      "BLOCKED  login cannot be checked — the API answers 503, so the " +
        `database is unreachable: ${wrong.json && wrong.json.error}`,
    );
    failures += 1;
  } else {
    check(
      "login with a wrong password is a JSON 401 (not a hang)",
      wrong.res.status === 401 && wrong.json && !looksHtml(wrong.text),
      `${wrong.res.status} ${wrong.json && wrong.json.error}`,
    );
  }

  if (password) {
    const good = await call("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    });
    const hasToken = Boolean(good.json && typeof good.json.token === "string");
    check(
      "login with the real password returns { token, user }",
      good.res.ok && hasToken && good.json.user && good.json.user.username,
      `${good.res.status} token=${hasToken}`,
    );

    if (hasToken) {
      // An editor-level route, not /api/users: a Content Editor is supposed to
      // be refused there, so it proves nothing about the session.
      const authed = await call("/api/news?status=draft", {
        headers: { Authorization: `Bearer ${good.json.token}` },
      });
      const role = good.json.user.role && good.json.user.role.name;
      check(
        `that token is accepted on a protected route (role: ${role})`,
        authed.res.ok && authed.json && !looksHtml(authed.text),
        `${authed.res.status}`,
      );
    }
  } else {
    console.log("SKIP  real sign-in (pass the password as the 2nd argument)");
  }

  console.log(failures ? `\n${failures} check(s) failed` : "\nall checks passed");
  process.exitCode = failures ? 1 : 0;
}

main().catch((error) => {
  console.error("PROBE FAILED:", error.message);
  process.exitCode = 1;
});
