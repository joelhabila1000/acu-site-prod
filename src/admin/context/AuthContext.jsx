import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { apiGet, apiSend, apiUpload, apiClientUpload } from "../../lib/api.js";
import { clearSession, getToken, getUser, setSession } from "../lib/auth.js";

const AuthContext = createContext(null);

const AUTH_ERROR_RE = /not authenticated|invalid token|401/i;

export function AuthProvider({ children }) {
  const [token, setToken] = useState(() => getToken());
  const [user, setUser] = useState(() => getUser());
  const [sessionExpired, setSessionExpired] = useState(false);

  const logout = useCallback(() => {
    clearSession();
    setToken(null);
    setUser(null);
    setSessionExpired(false);
  }, []);

  // The server rejected our token. Drop the session and flag why, so the login
  // screen can explain itself instead of leaving a dead session in place.
  const endExpiredSession = useCallback(() => {
    clearSession();
    setToken(null);
    setUser(null);
    setSessionExpired(true);
  }, []);

  const login = useCallback(async (username, password) => {
    const res = await apiSend("/api/auth/login", "POST", { username, password });
    // The API always answers with { token, user }. Anything else — a bare
    // string, an HTML page the SPA fallback returned — is not a session, so
    // fail loudly instead of storing a dead token and pretending to be signed
    // in. This is a guard, not a bypass: the token still has to come from the
    // server's password check.
    if (!res || typeof res.token !== "string" || !res.token) {
      throw new Error(
        "The sign-in endpoint did not return a session. The API may be " +
          "unreachable — please contact the site administrator.",
      );
    }
    setSession(res.token, res.user);
    setToken(res.token);
    setUser(res.user);
    setSessionExpired(false);
    return res.user;
  }, []);

  // Every authenticated request goes through here: falls back to the stored
  // token if the React state is empty, and signs the user out on a 401.
  const runAuthed = useCallback(
    async (request) => {
      const active = token || getToken();
      try {
        return await request(active);
      } catch (error) {
        if (AUTH_ERROR_RE.test(error.message)) endExpiredSession();
        throw error;
      }
    },
    [token, endExpiredSession],
  );

  // The signed-in admin's identity and grants, read from the server rather than
  // trusted from localStorage: a stored `user` can be stale (an older login
  // payload has no role at all), and the grants must come from the database.
  //
  // `me` stays null until the request succeeds. That distinction matters — the
  // sidebar must not treat "we have not heard back yet" or "the request failed"
  // as "this role has no permissions", which is what emptied the menu when the
  // permissions request was blocked.
  const [me, setMe] = useState(null);

  useEffect(() => {
    if (!token) {
      setMe(null);
      return;
    }
    let cancelled = false;
    apiGet("/api/auth/me", { token })
      .then((data) => {
        if (!cancelled && data && typeof data === "object") setMe(data);
      })
      .catch(() => {
        // Keep whatever we already had. Signing out or hiding navigation on a
        // transient failure leaves an administrator staring at an empty admin
        // with no explanation.
        if (!cancelled) setMe((prev) => prev);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const permissions = useMemo(
    () => (me && Array.isArray(me.permissions) ? me.permissions : []),
    [me],
  );

  // Prefer the server's answer; fall back to the stored user only until it
  // arrives, so a Super Admin is never locked out by a missing localStorage
  // field.
  const roleName =
    (me && me.role && me.role.name) || (user && user.role && user.role.name) || "";
  const isSuperAdmin = roleName === "Super Admin";

  // True only when we have positively established the grant set. While `unknown`,
  // callers should not hide anything they cannot prove is denied.
  const permissionsKnown = Boolean(me);

  const can = useCallback(
    (permission) => {
      if (isSuperAdmin) return true;
      // Before the server has answered, hide nothing: showing a section the
      // server then refuses is a 403 the user can understand, whereas an empty
      // admin looks broken.
      if (!permissionsKnown) return true;
      return permissions.includes(permission);
    },
    [isSuperAdmin, permissionsKnown, permissions],
  );

  const authGet = useCallback(
    (path) => runAuthed((active) => apiGet(path, { token: active })),
    [runAuthed],
  );

  const authSend = useCallback(
    (path, method, body) =>
      runAuthed((active) => apiSend(path, method, body, { token: active })),
    [runAuthed],
  );

  const authUpload = useCallback(
    (path, file) => runAuthed((active) => apiUpload(path, file, { token: active })),
    [runAuthed],
  );

  // Direct-to-Blob upload; the file bypasses the API entirely. Used in
  // preference to authUpload so large files clear the serverless body limit.
  const authClientUpload = useCallback(
    (path, file, options) =>
      runAuthed((active) =>
        apiClientUpload(path, file, { token: active, ...options }),
      ),
    [runAuthed],
  );

  const value = useMemo(
    () => ({
      token,
      user,
      isAuthed: Boolean(token),
      sessionExpired,
      permissions,
      permissionsKnown,
      isSuperAdmin,
      can,
      login,
      logout,
      authGet,
      authSend,
      authUpload,
      authClientUpload,
    }),
    [
      token,
      user,
      sessionExpired,
      permissions,
      permissionsKnown,
      isSuperAdmin,
      can,
      login,
      logout,
      authGet,
      authSend,
      authUpload,
      authClientUpload,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}
