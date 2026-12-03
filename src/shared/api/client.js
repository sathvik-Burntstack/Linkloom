/* The one place the frontend talks to the backend.

   Backend contract (collab-api):
   - Every response is { success, data, error: { code, message, details, requestId }, meta: { nextCursor, hasMore } }.
   - JWT bearer auth. The access token lasts 15 minutes; POST /v1/auth/token/refresh/ { refresh } renews it.
   - Lists take ?limit= (max 50) and ?cursor= from meta.nextCursor.
   - Money is { amount: paise, currency: "INR" }.

   Tokens live in localStorage when the person ticked "Remember me", otherwise in sessionStorage for this tab. */
import { pagePath } from "../addr";
const DEFAULT_BASE = "https://collab-api-ewju.onrender.com";
const RAW_BASE = (import.meta.env.VITE_API_BASE_URL || DEFAULT_BASE).replace(/\/+$/, "");
const SAME_SITE = RAW_BASE.startsWith("/");
/* A base that starts with "/" (production: "/api") goes through the site's own address: vercel.json (and the dev
   server) forward /api/* to the backend. The browser then never makes a cross-site call, so sign-in doesn't depend
   on the backend's CORS list naming this site. */
export const API_BASE = SAME_SITE ? location.origin + RAW_BASE : RAW_BASE;
/* A rewrite can't carry a WebSocket, so live updates always connect to the backend itself. */
export const REALTIME_BASE = (import.meta.env.VITE_REALTIME_URL || (SAME_SITE ? DEFAULT_BASE : RAW_BASE))
  .replace(/\/+$/, "")
  .replace(/^http/, "ws");
const AUTH_KEY = "ll-auth";

/** The parity build runs on the prototype's sample data and must never call the server. */
export const apiEnabled = () => !import.meta.env.VITE_TEST_HOOKS;

/* ---------- token storage ---------- */

const stores = () => {
  const out = [];
  try {
    out.push(localStorage);
  } catch {
    /* blocked */
  }
  try {
    out.push(sessionStorage);
  } catch {
    /* blocked */
  }
  return out;
};

export function readAuth() {
  for (const s of stores()) {
    try {
      const raw = s.getItem(AUTH_KEY);
      if (raw) return JSON.parse(raw);
    } catch {
      /* unreadable: try the next one */
    }
  }
  return null;
}

export function saveAuth(t, remember) {
  const prev = readAuth();
  const keep =
    remember ??
    (() => {
      try {
        return !!localStorage.getItem(AUTH_KEY);
      } catch {
        return false;
      }
    })();
  const next = {
    access: t.access,
    refresh: t.refresh || prev?.refresh || "",
    user: t.user ?? prev?.user ?? null,
  };
  clearAuth();
  try {
    (keep ? localStorage : sessionStorage).setItem(AUTH_KEY, JSON.stringify(next));
  } catch {
    try {
      sessionStorage.setItem(AUTH_KEY, JSON.stringify(next));
    } catch {
      /* no storage at all: the person signs in again after a reload */
    }
  }
}

export function setStoredUser(user) {
  const t = readAuth();
  if (t) saveAuth({ ...t, user });
}

export function clearAuth() {
  for (const s of stores()) {
    try {
      s.removeItem(AUTH_KEY);
    } catch {
      /* ignore */
    }
  }
}

export const getToken = () => readAuth()?.access ?? null;
export const isSignedIn = () => !!readAuth()?.refresh;
export const storedUser = () => readAuth()?.user ?? null;

/* ---------- errors ---------- */

export class ApiError extends Error {
  status;
  code;
  details;
  constructor(status, message, code = "", details = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
  /** First message for a field from a VALIDATION_ERROR, if the server named one. */
  field(name) {
    const d = this.details;
    const v = d && typeof d === "object" ? d[name] : null;
    if (Array.isArray(v) && typeof v[0] === "string") return v[0];
    if (typeof v === "string") return v;
    return null;
  }
}

const OFFLINE = "We couldn't reach Linkloom. Check your connection and try again.";
const FALLBACK = "Something went wrong. Please try again.";
/** A 5xx: the server failed, whatever the person typed. Its own message ("Something went wrong.") reads like a wrong password. */
const SERVER_DOWN = "Linkloom's server had a problem. Please try again in a minute.";

/** Called once when the session can no longer be refreshed. The dashboards send the person to sign-in. */
let onSessionLost = null;
export const setSessionLostHandler = f => {
  onSessionLost = f;
};

/* ---------- requests ---------- */

const url = (path, query) => {
  const u = new URL(API_BASE + path);
  if (query)
    for (const [k, v] of Object.entries(query))
      if (v !== undefined && v !== null && v !== "") u.searchParams.set(k, String(v));
  return u.toString();
};

/** "ok": a fresh access token is stored. "rejected": the backend says the session is over (signed out, revoked, or
    past its 7 days). "failed": the server couldn't be reached or errored, so nothing is known and the session stays. */

let refreshing = null;

/* The backend rotates the refresh token on every renewal and rejects the old one. Two tabs renewing at the same moment
   would send the same token, and the slower one would be told the session expired, signing every tab out. So renewals
   queue on a lock shared by all of this site's tabs, and a tab that finds the stored token already replaced by another
   tab simply uses the new one. */
function renew() {
  if (refreshing) return refreshing;
  const started = readAuth()?.refresh;
  if (!started) return Promise.resolve("rejected");
  const run = async () => {
    const t = readAuth();
    if (!t?.refresh) return "rejected";
    if (t.refresh !== started) return "ok"; // another tab renewed while this one waited
    try {
      const res = await fetch(url("/v1/auth/token/refresh/"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh: t.refresh }),
      });
      if (res.status === 401 || res.status === 400) {
        const now = readAuth();
        if (now?.refresh && now.refresh !== t.refresh) return "ok"; // renewed by a tab without the lock (older browsers)
        clearAuth();
        return "rejected";
      }
      const env = await res.json().catch(() => null);

      const d = env?.data;
      if (!res.ok || !d?.access) return "failed";
      if (!readAuth()) return "rejected"; // signed out in another tab meanwhile
      saveAuth({ access: d.access, refresh: d.refresh || t.refresh, user: t.user });
      return "ok";
    } catch {
      return "failed";
    }
  };
  const locks = navigator.locks;
  refreshing = (locks?.request ? locks.request("ll-auth-refresh", run) : run()).finally(() =>
    setTimeout(() => (refreshing = null), 0),
  );
  return refreshing;
}

/** Renews the access token once, however many requests (and tabs) are waiting on it. */
export const refreshSession = () => renew().then(r => r === "ok");

/** True when the access token is a JWT whose expiry has passed (or is seconds away). Anything unreadable is "not known". */
function expired(token) {
  try {
    const part = token.split(".")[1];
    if (!part) return false;
    const exp = Number(JSON.parse(atob(part.replace(/-/g, "+").replace(/_/g, "/"))).exp);
    return exp > 0 && exp * 1000 < Date.now() + 10_000;
  } catch {
    return false;
  }
}

/** Told about every request as it starts (not retries), so the UI can show which button is waiting (shared/ux.ts). */

let requestObserver = null;
export const onRequest = f => {
  requestObserver = f;
};

function raw(path, o, retried = false) {
  const p = send(path, o, retried);
  if (!retried && requestObserver) {
    try {
      requestObserver(p, o.method ?? "GET", path);
    } catch {
      /* the UI hook must never break a request */
    }
  }
  return p;
}

async function send(path, o, retried) {
  const useAuth = o.auth !== false;
  let token = useAuth ? getToken() : null;
  /* A returning visitor's 15-minute token has almost always run out: renew it first rather than spend a round trip on a 401. */
  if (token && !retried && expired(token) && (await refreshSession())) token = getToken();
  let res;
  try {
    res = await fetch(url(path, o.query), {
      method: o.method ?? "GET",
      headers: {
        Accept: "application/json",
        ...(o.body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: o.body === undefined ? undefined : JSON.stringify(o.body),
      signal: o.signal,
    });
  } catch (e) {
    if (e?.name === "AbortError") throw e;
    throw new ApiError(0, OFFLINE, "NETWORK");
  }
  if (res.status === 204) return { data: undefined, meta: null };
  const env = await res.json().catch(() => null);
  if (res.status === 401 && useAuth && token && !retried) {
    const r = await renew();
    if (r === "ok") return raw(path, o, true);
    /* Couldn't renew because the server is asleep, restarting or offline: keep the person signed in and let them retry.
       Only the backend rejecting the session itself ends it. */
    if (r === "failed") throw new ApiError(0, navigator.onLine === false ? OFFLINE : SERVER_DOWN, "NETWORK");
    clearAuth();
    onSessionLost?.();
  }
  if (!res.ok || env?.success === false) {
    const err = env?.error;
    /* A suspended account is refused on every signed-in call: end the session and say why on the sign-in page. */
    if (res.status === 403 && err?.code === "ACCOUNT_SUSPENDED" && token) {
      clearAuth();
      if (!/\/signin(\.html)?$/.test(pagePath())) location.replace("/signin?suspended=1");
    }
    const msg =
      res.status >= 500
        ? SERVER_DOWN
        : typeof err?.message === "string" && err.message
          ? err.message
          : FALLBACK;
    throw new ApiError(res.status, msg, err?.code || "", err?.details ?? null);
  }
  return { data: env && "data" in env ? env.data : env, meta: env?.meta ?? null };
}

/** One request; resolves to `data`. */
export async function api(path, o = {}) {
  return (await raw(path, o)).data;
}

/** One page of a list. */
export async function apiPage(path, o = {}) {
  const r = await raw(path, o);
  return {
    items: Array.isArray(r.data) ? r.data : [],
    next: r.meta?.hasMore === false ? null : (r.meta?.nextCursor ?? null),
  };
}

/** Every page of a list, up to `max` rows. */
export async function apiAll(path, o = {}, max = 500) {
  const out = [];
  let cursor = null;
  do {
    const page = await apiPage(path, {
      ...o,
      query: { limit: 50, ...o.query, ...(cursor ? { cursor } : {}) },
    });
    out.push(...page.items);
    cursor = page.next;
  } while (cursor && out.length < max);
  return out;
}

/* ---------- small helpers shared by both dashboards ---------- */

export const paise = m => (m == null ? 0 : typeof m === "number" ? m : Math.round(Number(m.amount) || 0));

/** The form the backend expects for money it is sent. */
export const money = p => ({ amount: Math.round(p), currency: "INR" });

/** Random key for POSTs that must not run twice. */
export const idemKey = () => crypto.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now();
