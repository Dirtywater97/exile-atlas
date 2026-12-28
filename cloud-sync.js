// Exile Atlas — Zero-Backend Share Links & Optional Local-First Supabase Cloud Sync.
// Zero-dependency UMD module: works in Browser (window.AtlasCloudSync) and Node.js (require('./public/cloud-sync.js')).
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root && typeof root === "object") {
    root.AtlasCloudSync = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const CONFIG_KEY = "exile-atlas-cloud-config-v1";
  const SESSION_KEY = "exile-atlas-cloud-session-v1";
  const STATE_KEY = "exile-atlas-cloud-state-v1";
  const PKCE_KEY = "exile-atlas-cloud-pkce-v1";

  const HASH_PREFIX = "#build=";
  const MAX_ENCODED_TOKEN_LEN = 500000;
  const MAX_DECOMPRESSED_BYTES = 5 * 1024 * 1024;
  const DEFAULT_DEBOUNCE_MS = 1500;

  // Transient UI/local-only keys stripped before generating a share link or computing content hash
  const TRANSIENT_KEYS = new Set([
    "syncSource",
    "buildId",
    "updatedAt",
    "deletedAt",
    "cloudUpdatedAt",
    "lastSyncedAt",
    "lastSyncedHash",
    "importedAt",
    "__proto__",
    "constructor",
    "prototype",
  ]);

  let _debounceTimer = null;
  let _syncInFlight = false;
  let _onlineBound = false;
  let _statusListeners = [];
  let _runtimeStatus = {
    state: "idle", // "idle" | "syncing" | "synced" | "offline" | "paused" | "error"
    lastSyncedAt: null,
    lastError: "",
    pendingCount: 0,
    buildCount: 0,
  };

  // =========================================================================
  // 1. Storage, Fetch & Base64URL Helpers
  // =========================================================================

  function getStorage(opts) {
    if (opts && opts.storage) return opts.storage;
    try {
      if (typeof globalThis !== "undefined" && globalThis.localStorage) {
        return globalThis.localStorage;
      }
    } catch {}
    return null;
  }

  function getFetch(opts) {
    if (opts && typeof opts.fetchImpl === "function") return opts.fetchImpl;
    if (typeof globalThis !== "undefined" && typeof globalThis.fetch === "function") {
      return globalThis.fetch.bind(globalThis);
    }
    return null;
  }

  function readJson(storage, key, fallback) {
    if (!storage) return fallback;
    try {
      const raw = storage.getItem(key);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : fallback;
    } catch {
      return fallback;
    }
  }

  function writeJson(storage, key, val) {
    if (!storage) return false;
    try {
      storage.setItem(key, JSON.stringify(val));
      return true;
    } catch {
      return false;
    }
  }

  function removeKey(storage, key) {
    if (!storage) return;
    try {
      storage.removeItem(key);
    } catch {}
  }

  function bytesToBase64Url(bytes) {
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const CHUNK = 0x8000;
    let bin = "";
    for (let i = 0; i < u8.length; i += CHUNK) {
      bin += String.fromCharCode.apply(null, u8.subarray(i, i + CHUNK));
    }
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  }

  function base64UrlToBytes(b64url) {
    if (typeof b64url !== "string" || !b64url.length) {
      throw new Error("Empty base64url payload");
    }
    if (!/^[A-Za-z0-9\-_]+={0,2}$/.test(b64url)) {
      throw new Error("Invalid base64url characters");
    }
    let b64 = b64url.replace(/-/g, "+").replace(/_/g, "/");
    const pad = b64.length % 4;
    if (pad === 1) throw new Error("Invalid base64url length");
    if (pad === 2) b64 += "==";
    else if (pad === 3) b64 += "=";
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  async function runStreamCodec(bytes, isCompress) {
    const Ctor = isCompress
      ? typeof CompressionStream === "function"
        ? CompressionStream
        : null
      : typeof DecompressionStream === "function"
        ? DecompressionStream
        : null;
    if (!Ctor) throw new Error("Stream compression unavailable");
    const stream = new Blob([bytes]).stream().pipeThrough(new Ctor("deflate-raw"));
    const reader = stream.getReader();
    const chunks = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (!isCompress && total > MAX_DECOMPRESSED_BYTES) {
        try {
          await reader.cancel();
        } catch {}
        throw new Error("Decompressed build exceeds safety limit");
      }
      chunks.push(value);
    }
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
      merged.set(c, offset);
      offset += c.byteLength;
    }
    return merged;
  }

  function generateBuildId() {
    try {
      if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
        return crypto.randomUUID();
      }
    } catch {}
    const hex = "0123456789abcdef";
    let out = "";
    for (let i = 0; i < 36; i++) {
      if (i === 8 || i === 13 || i === 18 || i === 23) out += "-";
      else if (i === 14) out += "4";
      else if (i === 19) out += hex[(Math.random() * 4) | 8];
      else out += hex[(Math.random() * 16) | 0];
    }
    return out;
  }

  function stableStringify(val) {
    if (val === null || typeof val !== "object") return JSON.stringify(val);
    if (Array.isArray(val)) return "[" + Array.from(val, (v) => stableStringify(v ?? null)).join(",") + "]";
    const keys = Object.keys(val).sort();
    const parts = [];
    for (const k of keys) {
      if (val[k] === undefined) continue;
      parts.push(JSON.stringify(k) + ":" + stableStringify(val[k]));
    }
    return "{" + parts.join(",") + "}";
  }

  function hashString(str) {
    let h1 = 0x811c9dc5;
    let h2 = 0x01000193;
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      h1 ^= c;
      h1 = Math.imul(h1, 0x01000193);
      h2 ^= c + i;
      h2 = Math.imul(h2, 0x85ebca6b);
    }
    return (h1 >>> 0).toString(16).padStart(8, "0") + (h2 >>> 0).toString(16).padStart(8, "0");
  }

  // =========================================================================
  // 2. Zero-Backend Instant Share Links (#build=...)
  // =========================================================================

  function sanitizePlainValue(val, depth = 0) {
    if (depth > 16) return undefined;
    if (val === null || typeof val === "string" || typeof val === "number" || typeof val === "boolean") {
      return val;
    }
    if (Array.isArray(val)) {
      return val.map((item) => sanitizePlainValue(item, depth + 1));
    }
    if (typeof val === "object") {
      const out = {};
      for (const [k, v] of Object.entries(val)) {
        if (k === "__proto__" || k === "constructor" || k === "prototype") continue;
        if (depth === 0 && (k.startsWith("_") || TRANSIENT_KEYS.has(k))) continue;
        if (v === undefined || typeof v === "function") continue;
        out[k] = sanitizePlainValue(v, depth + 1);
      }
      return out;
    }
    return undefined;
  }

  function sanitizeBuildForShare(build) {
    if (!build || typeof build !== "object" || Array.isArray(build)) {
      throw new Error("Build must be an object");
    }
    const clean = sanitizePlainValue(build, 0) || {};
    clean.name = typeof clean.name === "string" && clean.name.trim() ? clean.name.trim() : "Shared Build";
    clean.cls = typeof clean.cls === "string" ? clean.cls : "";
    clean.asc = typeof clean.asc === "string" ? clean.asc : "";
    clean.ids = Array.isArray(clean.ids)
      ? clean.ids.map(Number).filter((n) => Number.isInteger(n) && n >= 0)
      : [];
    clean.set1 = Array.isArray(clean.set1)
      ? clean.set1.map(Number).filter((n) => Number.isInteger(n) && n >= 0)
      : [];
    clean.set2 = Array.isArray(clean.set2)
      ? clean.set2.map(Number).filter((n) => Number.isInteger(n) && n >= 0)
      : [];
    for (const key of ["liveIds", "liveSet1", "liveSet2"]) {
      if (Array.isArray(clean[key])) clean[key] = clean[key].filter(Number.isInteger);
      else delete clean[key];
    }
    clean.skills = Array.isArray(clean.skills)
      ? clean.skills
          .filter((g) => Array.isArray(g))
          .map((g) => g.filter((s) => typeof s === "string"))
      : [];
    clean.gear =
      clean.gear && typeof clean.gear === "object" && !Array.isArray(clean.gear)
        ? clean.gear
        : {};
    clean.notes = typeof clean.notes === "string" ? clean.notes : "";
    clean.budget = Number.isFinite(Number(clean.budget)) && Number(clean.budget) > 0
      ? Math.round(Number(clean.budget))
      : 123;
    if (clean.level != null) {
      const lvl = Math.round(Number(clean.level));
      if (Number.isFinite(lvl) && lvl >= 1 && lvl <= 100) clean.level = lvl;
      else delete clean.level;
    }
    return clean;
  }

  function computePayloadHash(build) {
    try {
      const clean = sanitizeBuildForShare(build);
      return hashString(stableStringify(clean));
    } catch {
      return "";
    }
  }

  async function encodeBuildToHash(build, opts = {}) {
    const clean = sanitizeBuildForShare(build);
    const jsonBytes = new TextEncoder().encode(JSON.stringify(clean));
    if (jsonBytes.length > MAX_DECOMPRESSED_BYTES) throw Error("Build too large to share.");
    const checkedHash = (token) => {
      if (token.length > MAX_ENCODED_TOKEN_LEN) throw Error("Build too large to share.");
      return HASH_PREFIX + token;
    };
    const useCompression =
      !opts.forceUncompressed &&
      typeof CompressionStream === "function" &&
      typeof Blob === "function";
    if (useCompression) {
      let compressed;
      try {
        compressed = await runStreamCodec(jsonBytes, true);
      } catch {
        // Fall through cleanly to uncompressed v1: format
      }
      if (compressed) return checkedHash("z1:" + bytesToBase64Url(compressed));
    }
    return checkedHash("v1:" + bytesToBase64Url(jsonBytes));
  }

  async function decodeBuildFromHash(hash) {
    try {
      if (typeof hash !== "string") return null;
      let raw = hash.trim();
      if (!raw) return null;
      const hashIdx = raw.indexOf("#");
      if (hashIdx >= 0) raw = raw.slice(hashIdx);
      let token = "";
      if (raw.startsWith("#build=")) token = raw.slice(7);
      else if (raw.startsWith("build=")) token = raw.slice(6);
      else return null;

      // Strip trailing query/param noise if appended after '&'
      const ampIdx = token.indexOf("&");
      if (ampIdx >= 0) token = token.slice(0, ampIdx);
      try {
        token = decodeURIComponent(token);
      } catch {}
      token = token.trim();
      if (!token || token.length > MAX_ENCODED_TOKEN_LEN) return null;

      let jsonText = "";
      if (token.startsWith("z1:")) {
        const body = token.slice(3);
        if (!body) return null;
        const compressed = base64UrlToBytes(body);
        const inflated = await runStreamCodec(compressed, false);
        jsonText = new TextDecoder("utf-8", { fatal: true }).decode(inflated);
      } else if (token.startsWith("v1:")) {
        const body = token.slice(3);
        if (!body) return null;
        const rawBytes = base64UrlToBytes(body);
        if (rawBytes.byteLength > MAX_DECOMPRESSED_BYTES) return null;
        jsonText = new TextDecoder("utf-8", { fatal: true }).decode(rawBytes);
      } else {
        return null;
      }

      const parsed = JSON.parse(jsonText);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
      if (typeof parsed.cls !== "string" || !parsed.cls.trim() || !Array.isArray(parsed.ids)) {
        return null;
      }
      return sanitizeBuildForShare(parsed);
    } catch {
      return null;
    }
  }

  async function buildShareUrl(build, baseHref) {
    const hash = await encodeBuildToHash(build);
    const base = String(
      baseHref || (typeof location !== "undefined" ? location.origin + location.pathname + location.search : ""),
    ).split("#")[0];
    return base + hash;
  }

  // =========================================================================
  // 3. Configuration & Security (BYO Supabase Free Tier, Zero service_role)
  // =========================================================================

  function normalizeSupabaseUrl(rawUrl) {
    const s = String(rawUrl || "").trim().replace(/\/+$/g, "");
    if (!s) return "";
    try {
      const u = new URL(s);
      if (u.protocol !== "https:" && u.protocol !== "http:") return "";
      return u.origin + (u.pathname === "/" ? "" : u.pathname.replace(/\/+$/g, ""));
    } catch {
      return "";
    }
  }

  function decodeJwtPayload(token) {
    try {
      const parts = String(token || "").trim().split(".");
      if (parts.length !== 3) return null;
      const bytes = base64UrlToBytes(parts[1]);
      return JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      return null;
    }
  }

  function isServiceRoleKey(key) {
    const s = String(key || "").trim();
    if (!s) return false;
    if (/^sb_secret_/i.test(s)) return true;
    const payload = decodeJwtPayload(s);
    if (payload && String(payload.role || "").toLowerCase() === "service_role") return true;
    return false;
  }

  function normalizeOAuthProviders(raw) {
    if (!Array.isArray(raw)) return [];
    const allowed = new Set(["github", "discord"]);
    return [...new Set(raw.map((p) => String(p || "").trim().toLowerCase()).filter((p) => allowed.has(p)))];
  }

  function getConfig(opts = {}) {
    const runtimeCfg =
      opts.runtimeConfig !== undefined
        ? opts.runtimeConfig
        : typeof globalThis !== "undefined"
          ? globalThis.EXILE_ATLAS_CLOUD_CONFIG
          : null;
    if (runtimeCfg && typeof runtimeCfg === "object") {
      const url = normalizeSupabaseUrl(runtimeCfg.supabaseUrl || runtimeCfg.url);
      const key = String(runtimeCfg.supabaseAnonKey || runtimeCfg.anonKey || "").trim();
      if (url && key && !isServiceRoleKey(key)) {
        return {
          configured: true,
          source: "runtime",
          supabaseUrl: url,
          supabaseAnonKey: key,
          oauthProviders: normalizeOAuthProviders(runtimeCfg.oauthProviders),
        };
      }
    }

    const storage = getStorage(opts);
    const saved = readJson(storage, CONFIG_KEY, null);
    if (saved) {
      const url = normalizeSupabaseUrl(saved.supabaseUrl);
      const key = String(saved.supabaseAnonKey || "").trim();
      if (url && key && !isServiceRoleKey(key)) {
        return {
          configured: true,
          source: "local",
          supabaseUrl: url,
          supabaseAnonKey: key,
          oauthProviders: normalizeOAuthProviders(saved.oauthProviders),
        };
      }
    }

    return {
      configured: false,
      source: "none",
      supabaseUrl: "",
      supabaseAnonKey: "",
      oauthProviders: [],
    };
  }

  function saveLocalConfig(input, opts = {}) {
    const url = normalizeSupabaseUrl(input?.supabaseUrl);
    const key = String(input?.supabaseAnonKey || "").trim();
    if (!url) {
      return { ok: false, error: "Enter a valid Supabase Project URL (https://your-project.supabase.co)." };
    }
    if (!key || key.length < 16) {
      return { ok: false, error: "Enter your Supabase Public Anon Key." };
    }
    if (isServiceRoleKey(key)) {
      return {
        ok: false,
        error: "Refused service_role / secret key. Only paste the public anon key.",
      };
    }
    const storage = getStorage(opts);
    const oauthProviders = normalizeOAuthProviders(input?.oauthProviders);
    const saved = writeJson(storage, CONFIG_KEY, {
      supabaseUrl: url,
      supabaseAnonKey: key,
      oauthProviders,
      savedAt: new Date().toISOString(),
    });
    if (!saved) {
      return { ok: false, error: "Could not save Cloud Sync config to browser storage." };
    }
    return {
      ok: true,
      config: {
        configured: true,
        source: "local",
        supabaseUrl: url,
        supabaseAnonKey: key,
        oauthProviders,
      },
    };
  }

  function clearLocalConfig(opts = {}) {
    const storage = getStorage(opts);
    removeKey(storage, CONFIG_KEY);
    removeKey(storage, SESSION_KEY);
    updateRuntimeStatus({ state: "idle", lastError: "", pendingCount: 0 });
  }

  // =========================================================================
  // 4. Pure Fetch Supabase Auth REST Client
  // =========================================================================

  function getSession(opts = {}) {
    const storage = getStorage(opts);
    const sess = readJson(storage, SESSION_KEY, null);
    if (!sess || !sess.accessToken) return null;
    return sess;
  }

  let sessionGeneration = 0;
  const staleSession = () => ({ ok: false, stale: true, error: "Session changed." });

  function saveSession(session, opts = {}) {
    sessionGeneration++;
    const storage = getStorage(opts);
    if (!session || !session.accessToken) {
      removeKey(storage, SESSION_KEY);
      return null;
    }
    const normalized = {
      accessToken: String(session.accessToken),
      refreshToken: String(session.refreshToken || ""),
      tokenType: String(session.tokenType || "bearer"),
      expiresAt: Number(session.expiresAt) || Date.now() + 3600 * 1000,
      user: session.user
        ? {
            id: String(session.user.id || ""),
            email: String(session.user.email || ""),
          }
        : null,
    };
    writeJson(storage, SESSION_KEY, normalized);
    return normalized;
  }

  function clearSession(opts = {}) {
    sessionGeneration++;
    const storage = getStorage(opts);
    removeKey(storage, SESSION_KEY);
  }

  function isSessionExpired(session, skewSeconds = 60, nowMs = Date.now()) {
    if (!session || !session.accessToken) return true;
    const exp = Number(session.expiresAt) || 0;
    return exp <= nowMs + skewSeconds * 1000;
  }

  function authHeaders(cfg, accessToken) {
    const h = {
      apikey: cfg.supabaseAnonKey,
      "Content-Type": "application/json",
    };
    if (accessToken) h.Authorization = `Bearer ${accessToken}`;
    else h.Authorization = `Bearer ${cfg.supabaseAnonKey}`;
    return h;
  }

  function normalizeSessionFromTokenPayload(data, existingUser = null, nowMs = Date.now()) {
    if (!data || !data.access_token) return null;
    const expiresIn = Number(data.expires_in) || 3600;
    const expiresAt = data.expires_at
      ? Number(data.expires_at) * (Number(data.expires_at) < 1e12 ? 1000 : 1)
      : nowMs + expiresIn * 1000;
    const user = data.user
      ? { id: String(data.user.id || ""), email: String(data.user.email || "") }
      : existingUser;
    return {
      accessToken: String(data.access_token),
      refreshToken: String(data.refresh_token || ""),
      tokenType: String(data.token_type || "bearer"),
      expiresAt,
      user,
    };
  }

  async function fetchCurrentUser(accessToken, opts = {}) {
    const cfg = getConfig(opts);
    const fetchImpl = getFetch(opts);
    if (!cfg.configured || !fetchImpl || !accessToken) {
      return { ok: false, error: "Not configured or missing access token." };
    }
    try {
      const res = await fetchImpl(`${cfg.supabaseUrl}/auth/v1/user`, {
        method: "GET",
        headers: authHeaders(cfg, accessToken),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.id) {
        return {
          ok: false,
          status: res.status,
          error: data?.msg || data?.error_description || data?.error || `HTTP ${res.status}`,
        };
      }
      return {
        ok: true,
        user: { id: String(data.id), email: String(data.email || "") },
      };
    } catch (err) {
      return { ok: false, offline: true, error: err?.message || "Network error" };
    }
  }

  async function sendMagicLink(email, opts = {}) {
    const cleanEmail = String(email || "").trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return { ok: false, error: "Enter a valid email address." };
    }
    const cfg = getConfig(opts);
    const fetchImpl = getFetch(opts);
    if (!cfg.configured || !fetchImpl) {
      return { ok: false, error: "Cloud Sync is not configured." };
    }
    const redirectTo =
      opts.redirectTo ||
      (typeof location !== "undefined" ? location.origin + location.pathname : "");
    const qs = redirectTo ? `?redirect_to=${encodeURIComponent(redirectTo)}` : "";
    try {
      const res = await fetchImpl(`${cfg.supabaseUrl}/auth/v1/otp${qs}`, {
        method: "POST",
        headers: authHeaders(cfg, null),
        body: JSON.stringify({
          email: cleanEmail,
          create_user: true,
          ...(redirectTo ? { options: { emailRedirectTo: redirectTo } } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return {
          ok: false,
          status: res.status,
          error: data?.msg || data?.error_description || data?.message || `HTTP ${res.status}`,
        };
      }
      return { ok: true, email: cleanEmail };
    } catch (err) {
      return { ok: false, offline: true, error: err?.message || "Unable to reach Supabase." };
    }
  }

  function getOAuthUrl(provider, opts = {}) {
    const clean = String(provider || "").trim().toLowerCase();
    if (clean !== "github" && clean !== "discord") return "";
    const cfg = getConfig(opts);
    if (!cfg.configured) return "";
    const redirectTo =
      opts.redirectTo ||
      (typeof location !== "undefined" ? location.origin + location.pathname : "");
    const params = new URLSearchParams({ provider: clean });
    if (redirectTo) params.set("redirect_to", redirectTo);
    return `${cfg.supabaseUrl}/auth/v1/authorize?${params.toString()}`;
  }

  async function refreshSession(opts = {}) {
    const generation = sessionGeneration;
    const cfg = getConfig(opts);
    const fetchImpl = getFetch(opts);
    const current = getSession(opts);
    if (!cfg.configured || !fetchImpl || !current?.refreshToken) {
      return { ok: false, authExpired: true, error: "No refresh token available." };
    }
    try {
      const res = await fetchImpl(`${cfg.supabaseUrl}/auth/v1/token?grant_type=refresh_token`, {
        method: "POST",
        headers: authHeaders(cfg, null),
        body: JSON.stringify({ refresh_token: current.refreshToken }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.access_token) {
        if (res.status === 400 || res.status === 401) {
          if (generation !== sessionGeneration) return staleSession();
          clearSession(opts);
          return {
            ok: false,
            authExpired: true,
            status: res.status,
            error: data?.error_description || data?.msg || "Session expired — please sign in again.",
          };
        }
        return {
          ok: false,
          status: res.status,
          paused: res.status === 503 || res.status === 520 || res.status === 540,
          error: data?.error_description || data?.msg || `Refresh failed (HTTP ${res.status})`,
        };
      }
      const next = normalizeSessionFromTokenPayload(data, current.user, opts.nowMs || Date.now());
      if (!next.user?.id) {
        const userRes = await fetchCurrentUser(next.accessToken, opts);
        if (userRes.ok) next.user = userRes.user;
      }
      if (generation !== sessionGeneration) return staleSession();
      saveSession(next, opts);
      return { ok: true, session: next };
    } catch (err) {
      return { ok: false, offline: true, error: err?.message || "Network error during refresh" };
    }
  }

  async function ensureValidSession(opts = {}) {
    const cfg = getConfig(opts);
    if (!cfg.configured) return { ok: false, unconfigured: true };
    let session = getSession(opts);
    if (!session) return { ok: false, signedOut: true };
    const nowMs = opts.nowMs || Date.now();
    if (isSessionExpired(session, 60, nowMs)) {
      const refreshed = await refreshSession(opts);
      if (!refreshed.ok) return refreshed;
      session = refreshed.session;
    }
    if (!session.user?.id) {
      const generation = sessionGeneration;
      const userRes = await fetchCurrentUser(session.accessToken, opts);
      if (generation !== sessionGeneration) return staleSession();
      if (userRes.ok) {
        session = saveSession({ ...session, user: userRes.user }, opts);
      } else if (userRes.status === 401 && session.refreshToken) {
        const refreshed = await refreshSession(opts);
        if (!refreshed.ok) return refreshed;
        session = refreshed.session;
      } else {
        return userRes;
      }
    }
    return { ok: true, session };
  }

  async function parseAuthCallback(href, opts = {}) {
    const generation = sessionGeneration;
    const cfg = getConfig(opts);
    if (!cfg.configured) return { handled: false };
    const rawHref = String(href || (typeof location !== "undefined" ? location.href : ""));
    if (!rawHref) return { handled: false };

    let urlObj;
    try {
      urlObj = new URL(rawHref, "http://127.0.0.1");
    } catch {
      return { handled: false };
    }

    // 1. Implicit hash callback: #access_token=...&refresh_token=...
    const hashStr = urlObj.hash.startsWith("#") ? urlObj.hash.slice(1) : "";
    if (hashStr && /(?:^|&)access_token=/.test(hashStr)) {
      const params = new URLSearchParams(hashStr);
      const accessToken = params.get("access_token");
      const refreshToken = params.get("refresh_token") || "";
      const expiresIn = Number(params.get("expires_in")) || 3600;
      const expiresAtRaw = Number(params.get("expires_at")) || 0;
      const nowMs = opts.nowMs || Date.now();
      const expiresAt = expiresAtRaw
        ? expiresAtRaw * (expiresAtRaw < 1e12 ? 1000 : 1)
        : nowMs + expiresIn * 1000;
      const userRes = await fetchCurrentUser(accessToken, opts);
      if (!userRes.ok) {
        return { handled: true, ok: false, error: userRes.error || "Failed to verify sign-in token." };
      }
      if (generation !== sessionGeneration) return staleSession();
      const session = saveSession(
        {
          accessToken,
          refreshToken,
          tokenType: params.get("token_type") || "bearer",
          expiresAt,
          user: userRes.user,
        },
        opts,
      );
      return { handled: true, ok: true, session, clearHash: true };
    }

    // 2. PKCE query callback: ?code=...
    const code = urlObj.searchParams.get("code");
    if (code) {
      const fetchImpl = getFetch(opts);
      if (!fetchImpl) return { handled: true, ok: false, error: "Fetch unavailable." };
      const storage = getStorage(opts);
      const pkce = readJson(storage, PKCE_KEY, null);
      const body = { auth_code: code };
      if (pkce?.verifier) body.code_verifier = pkce.verifier;
      try {
        const res = await fetchImpl(`${cfg.supabaseUrl}/auth/v1/token?grant_type=pkce`, {
          method: "POST",
          headers: authHeaders(cfg, null),
          body: JSON.stringify(body),
        });
        const data = await res.json().catch(() => null);
        removeKey(storage, PKCE_KEY);
        if (!res.ok || !data?.access_token) {
          return {
            handled: true,
            ok: false,
            error: data?.error_description || data?.msg || `Auth callback failed (HTTP ${res.status})`,
          };
        }
        const next = normalizeSessionFromTokenPayload(data, null, opts.nowMs || Date.now());
        if (!next.user?.id) {
          const userRes = await fetchCurrentUser(next.accessToken, opts);
          if (userRes.ok) next.user = userRes.user;
        }
        if (generation !== sessionGeneration) return staleSession();
        const session = saveSession(next, opts);
        return { handled: true, ok: true, session, clearCode: true };
      } catch (err) {
        return { handled: true, ok: false, error: err?.message || "Auth callback network error" };
      }
    }

    return { handled: false };
  }

  async function signOut(opts = {}) {
    const cfg = getConfig(opts);
    const fetchImpl = getFetch(opts);
    const session = getSession(opts);
    clearSession(opts);
    updateRuntimeStatus({ state: "idle", lastError: "", pendingCount: 0 });
    if (cfg.configured && fetchImpl && session?.accessToken) {
      try {
        await fetchImpl(`${cfg.supabaseUrl}/auth/v1/logout`, {
          method: "POST",
          headers: authHeaders(cfg, session.accessToken),
        });
      } catch {}
    }
    return { ok: true };
  }

  // =========================================================================
  // 5. Local-First Sync State, Metadata, Tombstones & Conflict Merge
  // =========================================================================

  function getSyncState(opts = {}) {
    const storage = getStorage(opts);
    const raw = readJson(storage, STATE_KEY, null);
    return {
      tombstones: raw && typeof raw.tombstones === "object" && !Array.isArray(raw.tombstones)
        ? { ...raw.tombstones }
        : {},
      lastSynced: raw && typeof raw.lastSynced === "object" && !Array.isArray(raw.lastSynced)
        ? { ...raw.lastSynced }
        : {},
      dirtyIds: Array.isArray(raw?.dirtyIds) ? [...new Set(raw.dirtyIds.filter(Boolean))] : [],
      lastPullAt: typeof raw?.lastPullAt === "string" ? raw.lastPullAt : null,
      lastPushAt: typeof raw?.lastPushAt === "string" ? raw.lastPushAt : null,
    };
  }

  function saveSyncState(state, opts = {}) {
    const storage = getStorage(opts);
    const clean = {
      tombstones: state?.tombstones || {},
      lastSynced: state?.lastSynced || {},
      dirtyIds: [...new Set((state?.dirtyIds || []).filter(Boolean))],
      lastPullAt: state?.lastPullAt || null,
      lastPushAt: state?.lastPushAt || null,
    };
    writeJson(storage, STATE_KEY, clean);
    return clean;
  }

  function ensureBuildMetadata(dbObj, nowIso = new Date().toISOString()) {
    if (!dbObj || !Array.isArray(dbObj.builds)) return false;
    let changed = false;
    const seen = new Set();
    for (const b of dbObj.builds) {
      if (!b || typeof b !== "object") continue;
      if (typeof b.buildId !== "string" || !b.buildId.trim() || seen.has(b.buildId)) {
        b.buildId = generateBuildId();
        changed = true;
      }
      seen.add(b.buildId);
      if (typeof b.updatedAt !== "string" || !Number.isFinite(Date.parse(b.updatedAt))) {
        b.updatedAt = nowIso;
        changed = true;
      }
    }
    return changed;
  }

  function markBuildDirty(build, opts = {}) {
    if (!build || typeof build !== "object") return null;
    const nowIso = opts.nowIso || new Date().toISOString();
    if (typeof build.buildId !== "string" || !build.buildId.trim()) {
      build.buildId = generateBuildId();
    }
    build.updatedAt = nowIso;
    const state = getSyncState(opts);
    delete state.tombstones[build.buildId];
    if (!state.dirtyIds.includes(build.buildId)) state.dirtyIds.push(build.buildId);
    saveSyncState(state, opts);
    updateRuntimeStatus({ pendingCount: state.dirtyIds.length });
    return build.buildId;
  }

  function recordDeleteTombstone(buildId, opts = {}) {
    if (!buildId || typeof buildId !== "string") return;
    const nowIso = opts.nowIso || new Date().toISOString();
    const state = getSyncState(opts);
    state.tombstones[buildId] = nowIso;
    if (!state.dirtyIds.includes(buildId)) state.dirtyIds.push(buildId);
    saveSyncState(state, opts);
    updateRuntimeStatus({ pendingCount: state.dirtyIds.length });
  }

  function makeConflictName(name) {
    const base = String(name || "Build").trim();
    if (/\(Conflict copy(?:\s+\d+)?\)$/i.test(base)) return base;
    return `${base} (Conflict copy)`;
  }

  function parseIsoMs(iso) {
    const ms = Date.parse(iso || "");
    return Number.isFinite(ms) ? ms : 0;
  }

  function rowToLocalBuild(row) {
    const payload = row?.payload && typeof row.payload === "object" ? sanitizePlainValue(row.payload, 0) : {};
    return {
      ...payload,
      name: typeof row.name === "string" && row.name.trim() ? row.name : payload.name || "Synced Build",
      cls: payload.cls || row.class_name || "",
      asc: payload.asc != null ? payload.asc : row.ascendancy || "",
      level: payload.level != null ? payload.level : row.level != null ? Number(row.level) : undefined,
      ids: Array.isArray(payload.ids) ? payload.ids : [],
      set1: Array.isArray(payload.set1) ? payload.set1 : [],
      set2: Array.isArray(payload.set2) ? payload.set2 : [],
      skills: Array.isArray(payload.skills) ? payload.skills : [],
      gear: payload.gear && typeof payload.gear === "object" ? payload.gear : {},
      notes: typeof payload.notes === "string" ? payload.notes : "",
      budget: Number(payload.budget) || 123,
      buildId: String(row.build_id),
      updatedAt: String(row.updated_at || new Date().toISOString()),
    };
  }

  function localBuildToRow(build, userId, deletedAt = null) {
    const clean = sanitizeBuildForShare(build);
    return {
      user_id: userId,
      build_id: String(build.buildId),
      name: String(clean.name || "Untitled Build"),
      class_name: clean.cls || null,
      ascendancy: clean.asc || null,
      level: Number.isFinite(Number(clean.level)) ? Math.round(Number(clean.level)) : null,
      payload: clean,
      updated_at: build.updatedAt || new Date().toISOString(),
      deleted_at: deletedAt,
    };
  }

  function mergeRemoteRows({ localBuilds, remoteRows, syncState, nowIso = new Date().toISOString() }) {
    const nextState = {
      tombstones: { ...(syncState?.tombstones || {}) },
      lastSynced: { ...(syncState?.lastSynced || {}) },
      dirtyIds: [...new Set((syncState?.dirtyIds || []).filter(Boolean))],
      lastPullAt: syncState?.lastPullAt || null,
      lastPushAt: syncState?.lastPushAt || null,
    };
    const dirtySet = new Set(nextState.dirtyIds);

    const localList = (Array.isArray(localBuilds) ? localBuilds : []).map((b) => ({
      ...b,
      buildId: b.buildId || generateBuildId(),
      updatedAt: b.updatedAt || nowIso,
    }));
    const localMap = new Map();
    const localOrder = [];
    for (const b of localList) {
      localMap.set(b.buildId, b);
      localOrder.push(b.buildId);
    }

    const remoteMap = new Map();
    for (const r of Array.isArray(remoteRows) ? remoteRows : []) {
      if (r && typeof r.build_id === "string" && r.build_id) {
        remoteMap.set(r.build_id, r);
      }
    }

    const allIds = new Set([
      ...localOrder,
      ...remoteMap.keys(),
      ...Object.keys(nextState.tombstones),
    ]);

    const resultMap = new Map();
    const extraCopies = [];
    let pulled = 0;
    let deleted = 0;
    let conflicts = 0;

    for (const id of allIds) {
      const local = localMap.get(id) || null;
      const remote = remoteMap.get(id) || null;
      const localTombstone = nextState.tombstones[id] || null;
      const base = nextState.lastSynced[id] || null;

      // Case A: Remote has deleted_at tombstone
      if (remote && remote.deleted_at) {
        const remoteDelMs = parseIsoMs(remote.deleted_at);
        if (local) {
          const localHash = computePayloadHash(local);
          const localEditedSinceSync = !base || base.hash !== localHash;
          const localMs = parseIsoMs(local.updatedAt);
          if (localEditedSinceSync && localMs > remoteDelMs) {
            // Local edit happened AFTER remote delete -> preserve local & push resurrection
            resultMap.set(id, local);
            delete nextState.tombstones[id];
            dirtySet.add(id);
          } else {
            // Propagate remote delete cleanly
            nextState.tombstones[id] = remote.deleted_at;
            nextState.lastSynced[id] = {
              updatedAt: remote.updated_at || remote.deleted_at,
              deletedAt: remote.deleted_at,
              hash: "",
            };
            dirtySet.delete(id);
            deleted++;
          }
        } else {
          nextState.tombstones[id] = remote.deleted_at;
          nextState.lastSynced[id] = {
            updatedAt: remote.updated_at || remote.deleted_at,
            deletedAt: remote.deleted_at,
            hash: "",
          };
          dirtySet.delete(id);
        }
        continue;
      }

      // Case B: Deleted locally (tombstone present, no local build)
      if (!local && localTombstone) {
        if (remote) {
          const tombMs = parseIsoMs(localTombstone);
          const remMs = parseIsoMs(remote.updated_at);
          if (remMs > tombMs) {
            // Remote was updated after our local delete -> restore remote
            const restored = rowToLocalBuild(remote);
            resultMap.set(id, restored);
            delete nextState.tombstones[id];
            nextState.lastSynced[id] = {
              updatedAt: restored.updatedAt,
              hash: computePayloadHash(restored),
            };
            dirtySet.delete(id);
            pulled++;
          } else {
            // Keep deleted locally & ensure tombstone pushes to remote
            dirtySet.add(id);
          }
        } else {
          // Remote doesn't have this build (or already purged)
          dirtySet.delete(id);
        }
        continue;
      }

      // Case C: Only remote exists (new build from another device)
      if (!local && remote) {
        const incoming = rowToLocalBuild(remote);
        resultMap.set(id, incoming);
        nextState.lastSynced[id] = {
          updatedAt: incoming.updatedAt,
          hash: computePayloadHash(incoming),
        };
        dirtySet.delete(id);
        pulled++;
        continue;
      }

      // Case D: Only local exists (never pushed yet)
      if (local && !remote) {
        resultMap.set(id, local);
        dirtySet.add(id);
        continue;
      }

      // Case E: Both local and remote exist (neither deleted)
      const remoteBuild = rowToLocalBuild(remote);
      if (local.syncSource) remoteBuild.syncSource = local.syncSource;
      const localHash = computePayloadHash(local);
      const remoteHash = computePayloadHash(remoteBuild);

      if (localHash === remoteHash) {
        const newerUpdatedAt =
          parseIsoMs(remoteBuild.updatedAt) > parseIsoMs(local.updatedAt)
            ? remoteBuild.updatedAt
            : local.updatedAt;
        resultMap.set(id, { ...local, updatedAt: newerUpdatedAt });
        nextState.lastSynced[id] = { updatedAt: newerUpdatedAt, hash: localHash };
        dirtySet.delete(id);
        continue;
      }

      const localChanged = !base || base.hash !== localHash;
      const remoteChanged = !base || base.hash !== remoteHash;

      if (localChanged && remoteChanged) {
        // True conflict: NEVER silently drop user work! Keep newer as primary, older as "(Conflict copy)"
        conflicts++;
        const localMs = parseIsoMs(local.updatedAt);
        const remoteMs = parseIsoMs(remoteBuild.updatedAt);
        const localWins = localMs >= remoteMs;
        const winner = localWins ? local : remoteBuild;
        const loser = localWins ? remoteBuild : local;

        resultMap.set(id, winner);
        // This source ID and remote revision are now represented by a saved
        // copy. A retry against the same remote hash is a local-only change.
        nextState.lastSynced[id] = { updatedAt: remoteBuild.updatedAt, hash: remoteHash };
        if (localWins) {
          dirtySet.add(id);
        } else {
          dirtySet.delete(id);
          pulled++;
        }

        const copyId = generateBuildId();
        const conflictCopy = {
          ...sanitizeBuildForShare(loser),
          name: makeConflictName(loser.name),
          buildId: copyId,
          updatedAt: nowIso,
        };
        extraCopies.push(conflictCopy);
        dirtySet.add(copyId);
      } else if (remoteChanged && !localChanged) {
        // Remote cleanly ahead
        resultMap.set(id, remoteBuild);
        nextState.lastSynced[id] = {
          updatedAt: remoteBuild.updatedAt,
          hash: remoteHash,
        };
        dirtySet.delete(id);
        pulled++;
      } else {
        // Local cleanly ahead
        resultMap.set(id, local);
        dirtySet.add(id);
      }
    }

    // Preserve local ordering first, then newly pulled builds, then conflict copies
    const finalBuilds = [];
    const added = new Set();
    for (const id of localOrder) {
      if (resultMap.has(id) && !added.has(id)) {
        finalBuilds.push(resultMap.get(id));
        added.add(id);
      }
    }
    for (const [id, b] of resultMap.entries()) {
      if (!added.has(id)) {
        finalBuilds.push(b);
        added.add(id);
      }
    }
    for (const c of extraCopies) {
      finalBuilds.push(c);
    }

    nextState.dirtyIds = [...dirtySet];
    nextState.lastPullAt = nowIso;

    return {
      builds: finalBuilds,
      syncState: nextState,
      stats: {
        pulled,
        deleted,
        conflicts,
        toPush: nextState.dirtyIds.length,
      },
    };
  }

  // =========================================================================
  // 6. Full PostgREST Pull + Merge + Push Cycle & Offline Queue
  // =========================================================================

  function updateRuntimeStatus(patch) {
    _runtimeStatus = { ..._runtimeStatus, ...patch };
    for (const fn of _statusListeners) {
      try {
        fn({ ..._runtimeStatus });
      } catch {}
    }
  }

  function getStatus(opts = {}) {
    const state = getSyncState(opts);
    return {
      ..._runtimeStatus,
      pendingCount: state.dirtyIds.length,
      lastSyncedAt: _runtimeStatus.lastSyncedAt || state.lastPushAt || state.lastPullAt || null,
    };
  }

  function onStatusChange(fn) {
    if (typeof fn !== "function") return () => {};
    _statusListeners.push(fn);
    return () => {
      _statusListeners = _statusListeners.filter((x) => x !== fn);
    };
  }

  async function syncNow({ db, onApplyMerged, ...opts } = {}) {
    if (_syncInFlight) {
      return { ok: false, busy: true };
    }
    const cfg = getConfig(opts);
    if (!cfg.configured) return { ok: false, unconfigured: true };
    const fetchImpl = getFetch(opts);
    if (!fetchImpl) return { ok: false, error: "Fetch unavailable." };

    _syncInFlight = true;
    try {
      return await syncAuthenticated(db, onApplyMerged, opts, cfg, fetchImpl);
    } finally {
      _syncInFlight = false;
    }
  }

  async function syncAuthenticated(db, onApplyMerged, opts, cfg, fetchImpl) {
    const auth = await ensureValidSession(opts);
    const generation = sessionGeneration;
    if (auth.ok && auth.session.accessToken !== getSession(opts)?.accessToken) return staleSession();
    if (!auth.ok) {
      const st = auth.offline ? "offline" : auth.paused ? "paused" : "idle";
      updateRuntimeStatus({
        state: st,
        lastError: auth.error || "",
        pendingCount: getSyncState(opts).dirtyIds.length,
      });
      return auth;
    }
    const session = auth.session;
    const userId = session.user?.id;
    if (!userId) {
      return { ok: false, error: "Signed-in session missing user ID." };
    }

    updateRuntimeStatus({ state: "syncing", lastError: "" });
    const nowIso = opts.nowIso || new Date().toISOString();

    try {
      // 1. PULL all user rows from PostgREST
      const pullUrl =
        `${cfg.supabaseUrl}/rest/v1/user_builds` +
        `?select=build_id,name,class_name,ascendancy,level,payload,updated_at,deleted_at` +
        `&order=updated_at.desc`;
      const pullRes = await fetchImpl(pullUrl, {
        method: "GET",
        headers: {
          ...authHeaders(cfg, session.accessToken),
          Accept: "application/json",
        },
      });
      if (!pullRes.ok) {
        const errBody = await pullRes.text().catch(() => "");
        const isPaused = pullRes.status === 503 || pullRes.status === 520 || pullRes.status === 540;
        const isAuth = pullRes.status === 401;
        updateRuntimeStatus({
          state: isPaused ? "paused" : "error",
          lastError: isPaused
            ? "Supabase project may be paused — edits queued offline."
            : `Pull failed (HTTP ${pullRes.status})`,
          pendingCount: getSyncState(opts).dirtyIds.length,
        });
        return {
          ok: false,
          status: pullRes.status,
          paused: isPaused,
          authExpired: isAuth,
          error: errBody || `Pull failed (HTTP ${pullRes.status})`,
        };
      }
      const remoteRows = await pullRes.json().catch(() => null);
      if (generation !== sessionGeneration) return staleSession();
      if (!Array.isArray(remoteRows)) {
        const error = "Invalid cloud response. Sync stopped before upload.";
        updateRuntimeStatus({ state: "error", lastError: error });
        return { ok: false, error };
      }
      ensureBuildMetadata(db, nowIso);

      // 2. MERGE locally (with conflict copy safety & tombstone propagation)
      const merged = mergeRemoteRows({
        localBuilds: db?.builds || [],
        remoteRows,
        syncState: getSyncState(opts),
        nowIso,
      });

      // Apply merged builds to live db safely (always keep at least 1 build if caller passes fallback)
      if (db && Array.isArray(db.builds)) {
        const activeId = db.builds[db.index]?.buildId;
        db.builds = merged.builds.slice();
        if (db.builds.length > 0) {
          const nextIdx = activeId
            ? db.builds.findIndex((b) => b.buildId === activeId)
            : -1;
          db.index = nextIdx >= 0 ? nextIdx : Math.min(db.index || 0, db.builds.length - 1);
        }
      }
      // Persist the pull and update the active editor even if POST throws.
      onApplyMerged?.(merged);
      let nextState = saveSyncState(merged.syncState, opts);

      // 3. PUSH dirty builds & tombstones via upsert (Prefer: resolution=merge-duplicates)
      const rowsToPush = [];
      const pushedMeta = [];
      const buildById = new Map((db?.builds || []).map((b) => [b.buildId, b]));
      for (const id of nextState.dirtyIds) {
        const b = buildById.get(id);
        if (b) {
          rowsToPush.push(localBuildToRow(b, userId, null));
          pushedMeta.push({
            id,
            updatedAt: b.updatedAt || nowIso,
            hash: computePayloadHash(b),
            deletedAt: null,
          });
        } else if (nextState.tombstones[id]) {
          const delAt = nextState.tombstones[id];
          rowsToPush.push({
            user_id: userId,
            build_id: id,
            name: "(Deleted)",
            class_name: null,
            ascendancy: null,
            level: null,
            payload: {},
            updated_at: delAt,
            deleted_at: delAt,
          });
          pushedMeta.push({
            id,
            updatedAt: delAt,
            hash: "",
            deletedAt: delAt,
          });
        }
      }

      let pushedCount = 0;
      if (rowsToPush.length > 0) {
        const pushUrl = `${cfg.supabaseUrl}/rest/v1/user_builds?on_conflict=user_id,build_id`;
        const pushRes = await fetchImpl(pushUrl, {
          method: "POST",
          headers: {
            ...authHeaders(cfg, session.accessToken),
            Prefer: "resolution=merge-duplicates,return=representation",
          },
          body: JSON.stringify(rowsToPush),
        });
        if (!pushRes.ok) {
          const errBody = await pushRes.text().catch(() => "");
          const isPaused = pushRes.status === 503 || pushRes.status === 520 || pushRes.status === 540;
          updateRuntimeStatus({
            state: isPaused ? "paused" : "error",
            lastError: isPaused
              ? "Supabase project paused — edits queued offline."
              : `Push failed (HTTP ${pushRes.status})`,
            pendingCount: nextState.dirtyIds.length,
            buildCount: db?.builds?.length || 0,
          });
          return {
            ok: false,
            status: pushRes.status,
            paused: isPaused,
            error: errBody || `Push failed (HTTP ${pushRes.status})`,
          };
        }
        pushedCount = rowsToPush.length;
        if (generation !== sessionGeneration) return staleSession();
        nextState = getSyncState(opts);
        const current = new Map((db?.builds || []).map((b) => [b.buildId, b]));
        const flushed = new Set();
        for (const m of pushedMeta) {
          const live = current.get(m.id);
          const unchanged = m.deletedAt
            ? !live && nextState.tombstones[m.id] === m.deletedAt
            : live && live.updatedAt === m.updatedAt && computePayloadHash(live) === m.hash;
          if (unchanged) flushed.add(m.id);
          // Baseline describes the acknowledged row, even for a newer queued edit.
          nextState.lastSynced[m.id] = {
            updatedAt: m.updatedAt,
            hash: m.hash,
            ...(m.deletedAt ? { deletedAt: m.deletedAt } : {}),
          };
        }
        nextState.dirtyIds = nextState.dirtyIds.filter((id) => !flushed.has(id));
        nextState.lastPushAt = nowIso;
        nextState = saveSyncState(nextState, opts);
      }

      const buildCount = db?.builds?.length || 0;
      updateRuntimeStatus({
        state: "synced",
        lastSyncedAt: nowIso,
        lastError: "",
        pendingCount: nextState.dirtyIds.length,
        buildCount,
      });

      return {
        ok: true,
        buildCount,
        pushed: pushedCount,
        pulled: merged.stats.pulled,
        deleted: merged.stats.deleted,
        conflicts: merged.stats.conflicts,
        syncedAt: nowIso,
      };
    } catch (err) {
      const pending = getSyncState(opts).dirtyIds.length;
      updateRuntimeStatus({
        state: "offline",
        lastError: "Offline — changes saved locally and queued to sync.",
        pendingCount: pending,
        buildCount: db?.builds?.length || 0,
      });
      return {
        ok: false,
        offline: true,
        error: err?.message || "Network error — queued offline",
      };
    }
  }

  function scheduleAutoPush(getContext, delayMs = DEFAULT_DEBOUNCE_MS) {
    if (_debounceTimer) clearTimeout(_debounceTimer);
    const cfg = getConfig();
    const sess = getSession();
    if (!cfg.configured || !sess?.accessToken) return;
    _debounceTimer = setTimeout(() => {
      _debounceTimer = null;
      const ctx = typeof getContext === "function" ? getContext() : null;
      if (!ctx || !ctx.db) return;
      syncNow(ctx).catch(() => {});
    }, delayMs);
  }

  function initOnlineListener(getContext) {
    if (_onlineBound || typeof window === "undefined" || !window.addEventListener) return;
    _onlineBound = true;
    window.addEventListener("online", () => {
      const cfg = getConfig();
      const sess = getSession();
      if (!cfg.configured || !sess?.accessToken) return;
      const ctx = typeof getContext === "function" ? getContext() : null;
      if (!ctx || !ctx.db) return;
      syncNow(ctx).catch(() => {});
    });
  }

  return {
    // Share links (zero backend)
    encodeBuildToHash,
    decodeBuildFromHash,
    buildShareUrl,
    sanitizeBuildForShare,
    computePayloadHash,
    // Config & security
    getConfig,
    saveLocalConfig,
    clearLocalConfig,
    isServiceRoleKey,
    normalizeSupabaseUrl,
    // Auth REST
    getSession,
    saveSession,
    clearSession,
    isSessionExpired,
    sendMagicLink,
    getOAuthUrl,
    parseAuthCallback,
    refreshSession,
    ensureValidSession,
    fetchCurrentUser,
    signOut,
    // Local-first sync engine
    generateBuildId,
    getSyncState,
    saveSyncState,
    ensureBuildMetadata,
    markBuildDirty,
    recordDeleteTombstone,
    mergeRemoteRows,
    syncNow,
    scheduleAutoPush,
    initOnlineListener,
    getStatus,
    onStatusChange,
    // Constants (for tests & inspection)
    CONFIG_KEY,
    SESSION_KEY,
    STATE_KEY,
    HASH_PREFIX,
  };
});
