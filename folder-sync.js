// Exile Atlas Client-Side Linked Folder Store (File System Access API + IndexedDB + Auto-Sync).
// Zero-dependency UMD module: works in Browser (window.AtlasFolderSync) and Node.js (require('./public/folder-sync.js')).
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root && typeof root === "object") {
    root.AtlasFolderSync = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const DB_NAME = "exile-atlas-fs";
  const STORE_NAME = "handles";
  const HANDLE_KEY = "pob2-builds-dir";
  const AUTOSYNC_KEY = "exile-atlas-folder-autosync";
  const MAX_XML_BYTES = 5 * 1024 * 1024;
  const MAX_SCAN_FILES = 120;
  const MAX_SUBFOLDER_DEPTH = 4;
  const HEAD_BYTES = 8192;
  const DEFAULT_POLL_MS = 3000;
  const IGNORED_SYSTEM_NAMES = new Set([
    ".git",
    ".svn",
    ".hg",
    ".ds_store",
    ".idea",
    ".vscode",
    "node_modules",
  ]);

  function isIgnoredSystemEntry(name) {
    return IGNORED_SYSTEM_NAMES.has(String(name || "").trim().toLowerCase());
  }

  let folderGeneration = 0;
  let activeHandle = null;
  let activeMode = "none"; // "none" | "handle" | "webkit"
  let webkitFolderName = "";
  const webkitFiles = new Map();

  let watchTimer = null;
  let watchPollInFlight = false;
  let watchOpts = null;
  let watchVisibilityHandler = null;
  let watchCursor = { key: null, lastModified: null };

  // =========================================================================
  // 1. Pure Helpers (XML metadata extraction, path normalization, sorting)
  // =========================================================================

  function decodeXmlEntities(s) {
    return String(s || "")
      .replace(/&apos;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&amp;/g, "&");
  }

  function stemFromFilename(name) {
    const base = String(name || "")
      .replace(/\\/g, "/")
      .split("/")
      .pop();
    return String(base || "").replace(/\.xml$/i, "").trim();
  }

  function normalizeRelPath(rawRelPath) {
    if (typeof rawRelPath !== "string" || !rawRelPath.trim()) {
      return { ok: false, error: "Missing build filename." };
    }
    const normalized = rawRelPath.trim().replace(/\\/g, "/");
    if (
      normalized.includes("\0") ||
      normalized.startsWith("/") ||
      /^[A-Za-z]:/.test(normalized)
    ) {
      return { ok: false, error: "Invalid build path." };
    }
    const segments = normalized.split("/").filter(Boolean);
    if (!segments.length) {
      return { ok: false, error: "Missing build filename." };
    }
    for (const seg of segments) {
      if (seg === "." || seg === ".." || isIgnoredSystemEntry(seg)) {
        return { ok: false, error: "Invalid path segment." };
      }
    }
    if (segments.length > MAX_SUBFOLDER_DEPTH + 1) {
      return { ok: false, error: "Subfolder depth exceeds limit." };
    }
    const filename = segments[segments.length - 1];
    if (!/\.xml$/i.test(filename)) {
      return { ok: false, error: "Only .xml PoB 2 build files are supported." };
    }
    return {
      ok: true,
      relPath: segments.join("/"),
      filename,
      segments,
    };
  }

  function parseQuickXmlMeta(xmlText, fileMeta = {}) {
    const opts =
      typeof fileMeta === "string"
        ? { filename: fileMeta, relPath: fileMeta, lastModified: 0 }
        : fileMeta && typeof fileMeta === "object"
          ? fileMeta
          : {};
    const relPath = String(opts.relPath || opts.filename || "").replace(/\\/g, "/");
    const filename =
      String(opts.filename || "").trim() ||
      (relPath ? relPath.split("/").pop() : "build.xml");
    const fallbackName = stemFromFilename(filename) || "Build";
    const lastModified = Number(opts.lastModified ?? opts.updatedAt) || 0;

    const head = String(xmlText || "").slice(0, HEAD_BYTES);
    const buildMatch = head.match(/<Build\b([^>]*?)>/);
    const attrs = Object.create(null);
    if (buildMatch) {
      const rx = /([A-Za-z0-9_:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
      let am;
      while ((am = rx.exec(buildMatch[1]))) {
        attrs[am[1]] = decodeXmlEntities(am[2] !== undefined ? am[2] : am[3]);
      }
    }

    const className = (attrs.className || "").trim();
    const rawAsc = (attrs.ascendClassName || "").trim();
    const ascendancy = rawAsc && rawAsc !== "None" ? rawAsc : "";
    const levelNum = parseInt(attrs.level, 10);
    const level =
      Number.isFinite(levelNum) && levelNum > 0 ? Math.min(100, levelNum) : 0;
    const charName = (attrs.characterName || "").trim();
    const name = charName || fallbackName;
    const isPobXml = Boolean(buildMatch || /<PathOfBuilding2?\b/.test(head));

    return {
      name,
      className,
      ascendancy,
      level,
      updatedAt: lastModified,
      filename,
      relPath: relPath || filename,
      isPobXml,
    };
  }

  function sortBuildsNewestFirst(builds) {
    return (Array.isArray(builds) ? builds.slice() : []).sort((a, b) => {
      const diff = (Number(b?.updatedAt) || 0) - (Number(a?.updatedAt) || 0);
      if (diff !== 0) return diff;
      return String(a?.relPath || a?.filename || "").localeCompare(
        String(b?.relPath || b?.filename || ""),
      );
    });
  }

  // =========================================================================
  // 2. IndexedDB Handle Persistence (graceful fallback when unavailable)
  // =========================================================================

  function getIndexedDB() {
    try {
      if (typeof indexedDB !== "undefined" && indexedDB && typeof indexedDB.open === "function") {
        return indexedDB;
      }
      if (
        typeof globalThis !== "undefined" &&
        globalThis.indexedDB &&
        typeof globalThis.indexedDB.open === "function"
      ) {
        return globalThis.indexedDB;
      }
    } catch {}
    return null;
  }

  function openHandleDb() {
    const idb = getIndexedDB();
    if (!idb) return Promise.resolve(null);
    return new Promise((resolve) => {
      try {
        const req = idb.open(DB_NAME, 1);
        req.onupgradeneeded = () => {
          try {
            const db = req.result;
            if (!db.objectStoreNames.contains(STORE_NAME)) {
              db.createObjectStore(STORE_NAME);
            }
          } catch {}
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
        req.onblocked = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  async function idbGetHandle() {
    const db = await openHandleDb();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, "readonly");
        const store = tx.objectStore(STORE_NAME);
        const req = store.get(HANDLE_KEY);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
        tx.oncomplete = () => {
          try { db.close(); } catch {}
        };
        tx.onerror = () => {
          try { db.close(); } catch {}
          resolve(null);
        };
      } catch {
        try { db.close(); } catch {}
        resolve(null);
      }
    });
  }

  async function idbPutHandle(handle) {
    const db = await openHandleDb();
    if (!db) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, "readwrite");
        const store = tx.objectStore(STORE_NAME);
        store.put(handle, HANDLE_KEY);
        tx.oncomplete = () => {
          try { db.close(); } catch {}
          resolve(true);
        };
        tx.onerror = () => {
          try { db.close(); } catch {}
          resolve(false);
        };
      } catch {
        try { db.close(); } catch {}
        resolve(false);
      }
    });
  }

  async function idbDeleteHandle() {
    const db = await openHandleDb();
    if (!db) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, "readwrite");
        const store = tx.objectStore(STORE_NAME);
        store.delete(HANDLE_KEY);
        tx.oncomplete = () => {
          try { db.close(); } catch {}
          resolve(true);
        };
        tx.onerror = () => {
          try { db.close(); } catch {}
          resolve(false);
        };
      } catch {
        try { db.close(); } catch {}
        resolve(false);
      }
    });
  }

  // =========================================================================
  // 3. Feature Detection & Directory Operations
  // =========================================================================

  function isSupported() {
    const win = typeof window !== "undefined" ? window : globalThis;
    const directoryPicker = Boolean(
      win && typeof win.showDirectoryPicker === "function",
    );
    let webkitDirectory = false;
    try {
      if (typeof document !== "undefined" && typeof document.createElement === "function") {
        const inp = document.createElement("input");
        webkitDirectory = "webkitdirectory" in inp;
      }
    } catch {}
    return { directoryPicker, webkitDirectory };
  }

  async function getActiveHandle() {
    if (activeHandle) return activeHandle;
    const generation = folderGeneration;
    const saved = await idbGetHandle();
    if (saved && generation === folderGeneration) {
      activeHandle = saved;
      activeMode = "handle";
    }
    return activeHandle;
  }

  async function queryHandlePermission(handle) {
    if (!handle) return "none";
    if (typeof handle.queryPermission !== "function") return "granted";
    try {
      const perm = await handle.queryPermission({ mode: "read" });
      if (perm === "granted" || perm === "prompt" || perm === "denied") {
        return perm;
      }
      return "prompt";
    } catch {
      return "prompt";
    }
  }

  async function iterateDirEntries(dirHandle) {
    const list = [];
    if (typeof dirHandle.entries === "function") {
      for await (const [name, entry] of dirHandle.entries()) {
        list.push([name || entry?.name || "", entry]);
      }
      return list;
    }
    if (typeof dirHandle.values === "function") {
      for await (const entry of dirHandle.values()) {
        list.push([entry?.name || "", entry]);
      }
      return list;
    }
    return list;
  }

  async function collectHandleXmlCandidates(dirHandle, subPrefix = "", depth = 0, out = []) {
    if (!dirHandle || depth > MAX_SUBFOLDER_DEPTH) return out;
    let entries;
    try {
      entries = await iterateDirEntries(dirHandle);
    } catch {
      return out;
    }
    for (const [entryName, entry] of entries) {
      if (
        !entryName ||
        entryName === "." ||
        entryName === ".." ||
        isIgnoredSystemEntry(entryName) ||
        !entry
      ) {
        continue;
      }
      const relPath = subPrefix ? `${subPrefix}/${entryName}` : entryName;
      if (entry.kind === "directory") {
        if (depth < MAX_SUBFOLDER_DEPTH) {
          await collectHandleXmlCandidates(entry, relPath, depth + 1, out);
        }
      } else if (entry.kind === "file" && /\.xml$/i.test(entryName)) {
        try {
          const file = await entry.getFile();
          if (!file) continue;
          const size = Number(file.size) || 0;
          if (size > MAX_XML_BYTES) continue;
          out.push({
            filename: entryName,
            relPath,
            file,
            lastModified: Number(file.lastModified) || 0,
            size,
          });
        } catch {
          // Skip unreadable files
        }
      }
    }
    return out;
  }

  async function readFileHead(file) {
    if (!file) return "";
    if (typeof file.slice === "function") {
      const chunk = file.slice(0, HEAD_BYTES);
      if (chunk && typeof chunk.text === "function") {
        return await chunk.text();
      }
    }
    if (typeof file.text === "function") {
      return (await file.text()).slice(0, HEAD_BYTES);
    }
    return "";
  }

  async function extractBuildsFromCandidates(candidates) {
    const newest = candidates
      .slice()
      .sort((a, b) => {
        const diff = (Number(b.lastModified) || 0) - (Number(a.lastModified) || 0);
        if (diff !== 0) return diff;
        return String(a.relPath).localeCompare(String(b.relPath));
      })
      .slice(0, MAX_SCAN_FILES);

    const builds = [];
    for (const item of newest) {
      try {
        const head = await readFileHead(item.file);
        const meta = parseQuickXmlMeta(head, {
          filename: item.filename,
          relPath: item.relPath,
          lastModified: item.lastModified,
        });
        if (!meta.isPobXml) continue;
        builds.push({
          name: meta.name,
          className: meta.className,
          ascendancy: meta.ascendancy,
          level: meta.level,
          updatedAt: meta.updatedAt,
          filename: meta.filename,
          relPath: meta.relPath,
          size: item.size,
        });
      } catch {
        // Skip unreadable or invalid XML files
      }
    }
    return sortBuildsNewestFirst(builds);
  }

  async function scanFolder(dirHandleOverride = null) {
    if (!dirHandleOverride && activeMode === "webkit" && webkitFiles.size > 0) {
      const candidates = [];
      for (const [relPath, file] of webkitFiles.entries()) {
        candidates.push({
          filename: relPath.split("/").pop(),
          relPath,
          file,
          lastModified: Number(file.lastModified) || 0,
          size: Number(file.size) || 0,
        });
      }
      return extractBuildsFromCandidates(candidates);
    }

    const handle = dirHandleOverride || (await getActiveHandle());
    if (!handle) return [];

    if (!dirHandleOverride) {
      const perm = await queryHandlePermission(handle);
      if (perm !== "granted") {
        const err = new Error("Folder read permission not granted.");
        err.code = "PERMISSION_REQUIRED";
        throw err;
      }
    }

    const candidates = await collectHandleXmlCandidates(handle, "", 0, []);
    return extractBuildsFromCandidates(candidates);
  }

  async function pickFolder() {
    const win = typeof window !== "undefined" ? window : globalThis;
    if (!win || typeof win.showDirectoryPicker !== "function") {
      throw new Error(
        "Your browser does not support showDirectoryPicker. Use Chrome or Edge, or choose a folder with the fallback picker.",
      );
    }
    const handle = await win.showDirectoryPicker({
      id: "pob2-builds",
      mode: "read",
    });
    folderGeneration++;
    activeHandle = handle;
    activeMode = "handle";
    webkitFiles.clear();
    webkitFolderName = "";
    resetWatchCursor();
    await idbPutHandle(handle);
    const builds = await scanFolder(handle);
    return {
      name: handle.name || "Builds",
      builds,
    };
  }

  async function scanWebkitFiles(fileList) {
    const files = Array.from(fileList || []);
    folderGeneration++;
    activeHandle = null;
    activeMode = "webkit";
    webkitFiles.clear();
    webkitFolderName = "";
    resetWatchCursor();

    const candidates = [];
    for (const file of files) {
      if (!file || !/\.xml$/i.test(file.name || "")) continue;
      const size = Number(file.size) || 0;
      if (size > MAX_XML_BYTES) continue;
      const rawRel = String(file.webkitRelativePath || file.name || "").replace(/\\/g, "/");
      const parts = rawRel.split("/").filter(Boolean);
      if (!parts.length) continue;
      if (file.webkitRelativePath && parts.length >= 2) {
        if (!webkitFolderName) webkitFolderName = parts[0];
        parts.shift();
      }
      if (parts.length > MAX_SUBFOLDER_DEPTH + 1) continue;
      if (parts.some((p) => p === ".." || p === "." || isIgnoredSystemEntry(p))) continue;
      const relPath = parts.join("/");
      const filename = parts[parts.length - 1];
      webkitFiles.set(relPath, file);
      candidates.push({
        filename,
        relPath,
        file,
        lastModified: Number(file.lastModified) || 0,
        size,
      });
    }
    const builds = await extractBuildsFromCandidates(candidates);
    return {
      name: webkitFolderName || "Selected folder",
      builds,
    };
  }

  async function getSavedFolder() {
    if (activeMode === "webkit" && webkitFiles.size > 0) {
      return {
        linked: true,
        name: webkitFolderName || "Selected folder",
        permission: "granted",
        mode: "webkit",
      };
    }
    const handle = await getActiveHandle();
    if (!handle) {
      return {
        linked: false,
        name: null,
        permission: "none",
        mode: "none",
      };
    }
    const permission = await queryHandlePermission(handle);
    return {
      linked: true,
      name: handle.name || "Builds",
      permission,
      mode: "handle",
    };
  }

  async function ensurePermission(interactive = true) {
    if (activeMode === "webkit" && webkitFiles.size > 0) {
      return true;
    }
    const handle = await getActiveHandle();
    if (!handle) return false;
    const current = await queryHandlePermission(handle);
    if (current === "granted") return true;
    if (!interactive) return false;
    if (typeof handle.requestPermission !== "function") return false;
    try {
      const requested = await handle.requestPermission({ mode: "read" });
      return requested === "granted";
    } catch {
      return false;
    }
  }

  async function resolveFileHandle(dirHandle, norm) {
    let cur = dirHandle;
    for (let i = 0; i < norm.segments.length - 1; i++) {
      cur = await cur.getDirectoryHandle(norm.segments[i]);
    }
    return await cur.getFileHandle(norm.filename);
  }

  async function readBuildXml(relPath, dirHandleOverride = null) {
    const norm = normalizeRelPath(relPath);
    if (!norm.ok) {
      throw new Error(norm.error || "Invalid build path.");
    }

    if (!dirHandleOverride && activeMode === "webkit") {
      const file = webkitFiles.get(norm.relPath);
      if (!file) {
        throw new Error(`Build file not found in selected folder: ${norm.relPath}`);
      }
      const size = Number(file.size) || 0;
      if (size > MAX_XML_BYTES) {
        throw new Error("PoB XML build file exceeds 5 MB limit.");
      }
      const xml = await file.text();
      return {
        xml,
        lastModified: Number(file.lastModified) || 0,
        filename: norm.filename,
        relPath: norm.relPath,
        size,
        folderName: webkitFolderName || "Selected folder",
      };
    }

    const handle = dirHandleOverride || (await getActiveHandle());
    if (!handle) {
      throw new Error("No PoB 2 Builds folder linked.");
    }

    const fh = await resolveFileHandle(handle, norm);
    return readHandleFile(await fh.getFile(), norm, handle);
  }

  async function readHandleFile(file, norm, handle) {
    const size = Number(file.size) || 0;
    if (size > MAX_XML_BYTES) throw new Error("PoB XML build file exceeds 5 MB limit.");
    const xml = await file.text();
    // File timestamps can survive a replacement or collide within one tick.
    // Persist only a digest with the local binding so this works after reload.
    const bytes = globalThis.crypto?.subtle
      ? await crypto.subtle.digest("SHA-256", new TextEncoder().encode(xml)) : null;
    return {
      xml,
      xmlDigest: bytes ? Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, "0")).join("") : undefined,
      lastModified: Number(file.lastModified) || 0,
      filename: norm.filename,
      relPath: norm.relPath,
      size,
      folderName: handle.name || "Builds",
    };
  }

  async function unlinkFolder() {
    stopAutoWatch();
    folderGeneration++;
    activeHandle = null;
    activeMode = "none";
    webkitFiles.clear();
    webkitFolderName = "";
    resetWatchCursor();
    await idbDeleteHandle();
    return { ok: true };
  }

  // =========================================================================
  // 4. Opt-in Auto-Sync on Save Watcher (3s stat poll, paused when hidden)
  // =========================================================================

  function getLocalStorage() {
    try {
      if (typeof localStorage !== "undefined" && localStorage) return localStorage;
    } catch {}
    return null;
  }

  function isAutoSyncEnabled() {
    const ls = getLocalStorage();
    if (!ls) return true;
    try {
      const raw = ls.getItem(AUTOSYNC_KEY);
      return raw !== "false";
    } catch {
      return true;
    }
  }

  function setAutoSyncEnabled(enabled) {
    const val = Boolean(enabled);
    const ls = getLocalStorage();
    if (ls) {
      try {
        ls.setItem(AUTOSYNC_KEY, val ? "true" : "false");
      } catch {}
    }
    if (val) {
      resetWatchCursor();
    }
    return val;
  }

  function resetWatchCursor() {
    watchCursor = { key: null, lastModified: null };
  }

  // Snapshot primitive values, since a build or its source can mutate in place.
  function captureTarget(build) {
    const id = build?.buildId;
    const generation = folderGeneration;
    const sourceKey = (b) => JSON.stringify([
      b?.syncSource?.kind, b?.syncSource?.folderName,
      b?.syncSource?.relPath || b?.syncSource?.filename, b?.syncSource?.url,
    ]);
    const key = sourceKey(build);
    return (current) => generation === folderGeneration &&
      (id ? current?.buildId === id : current === build) && sourceKey(current) === key;
  }

  async function checkWatchOnce(options = {}) {
    const opts = options || watchOpts || {};
    const hidden =
      typeof opts.isHidden === "boolean"
        ? opts.isHidden
        : typeof document !== "undefined" && Boolean(document.hidden);
    if (hidden) {
      return { status: "paused_hidden" };
    }
    if (!isAutoSyncEnabled()) {
      return { status: "disabled" };
    }

    const getActiveBuild = opts.getActiveBuild || watchOpts?.getActiveBuild;
    const onFileChanged = opts.onFileChanged || watchOpts?.onFileChanged;
    const build = typeof getActiveBuild === "function" ? getActiveBuild() : null;
    const src = build?.syncSource;
    if (!src || src.kind !== "browser-folder") {
      return { status: "not_linked_build" };
    }
    const matches = captureTarget(build);
    const buildId = build.buildId;
    const relPath = src.relPath || src.filename;
    const norm = normalizeRelPath(relPath);
    if (!norm.ok) {
      return { status: "invalid_path" };
    }

    const handle = opts.dirHandleOverride || (await getActiveHandle());
    if (!handle) {
      return { status: "no_handle" };
    }

    const perm = await queryHandlePermission(handle);
    if (perm !== "granted") {
      return { status: "permission_required" };
    }

    let file;
    try {
      const fh = await resolveFileHandle(handle, norm);
      file = await fh.getFile();
    } catch {
      return { status: "file_missing" };
    }

    const result = await readHandleFile(file, norm, handle);
    if (!matches(getActiveBuild()) || (src.folderName && src.folderName !== handle.name))
      return { status: "stale" };
    const cursorKey = `${buildId}:${handle.name || ""}:${norm.relPath}`;
    const mtime = result.lastModified;
    const content = result.xmlDigest || result.xml;
    if (watchCursor.key !== cursorKey) {
      watchCursor = { key: cursorKey, lastModified: Number(src.lastModified) || mtime,
        content: src.xmlDigest || content };
    }
    if (mtime !== watchCursor.lastModified || content !== watchCursor.content) {
      if (await onFileChanged?.(result, matches) !== true) return { status: "retry" };
      if (watchCursor.key === cursorKey) watchCursor = { key: cursorKey, lastModified: mtime, content };
      return { status: "synced", result };
    }

    return { status: "unchanged", lastModified: mtime };
  }

  function startAutoWatch(options = {}) {
    stopAutoWatch();
    watchOpts = {
      getActiveBuild: options.getActiveBuild,
      onFileChanged: options.onFileChanged,
      intervalMs: Math.max(500, Number(options.intervalMs) || DEFAULT_POLL_MS),
    };

    const tick = async () => {
      if (watchPollInFlight || !watchOpts) return;
      watchPollInFlight = true;
      try {
        await checkWatchOnce(watchOpts);
      } catch {
        // Never emit unhandled background errors
      } finally {
        watchPollInFlight = false;
      }
    };

    watchTimer = setInterval(tick, watchOpts.intervalMs);
    if (watchTimer && typeof watchTimer.unref === "function") {
      watchTimer.unref();
    }

    if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
      watchVisibilityHandler = () => {
        if (!document.hidden) tick();
      };
      document.addEventListener("visibilitychange", watchVisibilityHandler);
    }
    return true;
  }

  function stopAutoWatch() {
    if (watchTimer) {
      clearInterval(watchTimer);
      watchTimer = null;
    }
    if (
      watchVisibilityHandler &&
      typeof document !== "undefined" &&
      typeof document.removeEventListener === "function"
    ) {
      document.removeEventListener("visibilitychange", watchVisibilityHandler);
      watchVisibilityHandler = null;
    }
    watchOpts = null;
    watchPollInFlight = false;
  }

  return {
    DB_NAME,
    STORE_NAME,
    HANDLE_KEY,
    AUTOSYNC_KEY,
    MAX_XML_BYTES,
    MAX_SCAN_FILES,
    MAX_SUBFOLDER_DEPTH,
    DEFAULT_POLL_MS,
    parseQuickXmlMeta,
    sortBuildsNewestFirst,
    normalizeRelPath,
    isIgnoredSystemEntry,
    isSupported,
    pickFolder,
    scanWebkitFiles,
    getSavedFolder,
    ensurePermission,
    scanFolder,
    readBuildXml,
    unlinkFolder,
    isAutoSyncEnabled,
    setAutoSyncEnabled,
    resetWatchCursor,
    captureTarget,
    checkWatchOnce,
    startAutoWatch,
    stopAutoWatch,
  };
});
