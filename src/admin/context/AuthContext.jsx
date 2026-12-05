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

  // The signed-in admin's own grants, fetched once per session. The sidebar and
  // the Permissions page use this; the server re-checks every request anyway,
  // so this only decides what to *show*, never what is allowed.
  const [permissions, setPermissions] = useState([]);

  useEffect(() => {
    if (!token) {
      setPermissions([]);
      return;
    }
    let cancelled = false;
    apiGet("/api/auth/me", { token })
      .then((me) => {
        if (!cancelled) setPermissions(Array.isArray(me?.permissions) ? me.permissions : []);
      })
      .catch(() => {
        if (!cancelled) setPermissions([]);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const isSuperAdmin = String(user?.role?.name || "") === "Super Admin";
  const can = useCallback(
    (permission) => isSuperAdmin || permissions.includes(permission),
    [isSuperAdmin, permissions],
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
