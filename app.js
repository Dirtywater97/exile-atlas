const pages = {
  Tree: mapUI,
  Insights: Insights.view,
  Optimize: optimizeView,
  Lab: Lab.view,
  Skills: skills,
  Gear: gear,
  Stats: statsView,
  Library: library,
  Trade: trade,
  Filters: filters,
};
const symbols = ["✥", "◈", "✧", "⚗", "◇", "♜", "▥", "▤", "⚖", "▽"];
const OVERLAY_TOOLS = [
  ["Stats", "▥", "Stats", "Tree & build totals, skill DPS evaluator & baseline comparison"],
  ["Optimize", "✧", "Pathing", "Passive tree swaps, point cuts & class tests"],
  ["Skills", "◇", "Skills", "Active skills, supports & tree-aware recommendations"],
  ["Gear", "♜", "Gear", "Equipped item cards, unique ideas & gear comparison"],
  ["Insights", "◈", "Audit", "Build review, gear shortlist, benchmark & ascendancy"],
];
const MORE_TOOLS = [
  ["Lab", "⚗", "Lab", "Experiment log & AI Agent brief"],
  ["Library", "▤", "Library", "Search PoE 2 1.0 uniques and gems"],
  ["Trade", "⚖", "Trade", "Official trade links & saved listings"],
  ["Filters", "▽", "Filters", "Loot filter generator"],
];
const toolMeta = (k) =>
  [...OVERLAY_TOOLS, ...MORE_TOOLS].find(([id]) => id === k) || [k, "◈", k, ""];
const DRAWER_KEY = "atlas-drawer-rect-v1",
  WINDOWS_KEY = "atlas-windows-v1",
  ASIDE_KEY = "atlas-aside-v3",
  ASIDE_AUTOHIDE_MAX_MOVE_PX = 5,
  DRAWER_MIN_W = 320,
  DRAWER_MIN_H = 240,
  DRAWER_PAD = 12,
  DRAWER_HUD_TOP = 68,
  DRAWER_HUD_BOTTOM = 66,
  TAB_DETACH_DRAG_PX = 24;
let drawer = null,
  drawerRect = null,
  overlayWindows = [],
  focusedWindowId = null,
  savedPanelRects = {},
  nextWinSeq = 1,
  nextWinZ = 10,
  activeRenderPanel = null,
  asideState = { collapsed: true, autoHide: true },
  moreOpen = false,
  toastTimer = null,
  sharedPreview = null;
const cloudUi = {
  expanded: false,
  editingConfig: false,
  busy: false,
  error: "",
  notice: "",
  urlDraft: "",
  anonDraft: "",
  emailDraft: "",
};
const winElMap = new Map();

const ICON_SIDEBAR_PANEL =
  '<svg class="asideIcon" width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<rect x="1.75" y="2.25" width="12.5" height="11.5" rx="2"/>' +
  '<rect class="asidePane" x="2.25" y="2.75" width="4.25" height="10.5" rx="1.2" fill="currentColor" fill-opacity="0.28" stroke="none"/>' +
  '<path d="M6.5 2.5v11"/>' +
  "</svg>";

function rotationLabel(rot) {
  return (rot.breakdown || []).map(row =>
    `${Number((row.weightExact ?? row.weight).toFixed(1))}% ${row.name}`).join(" / ");
}

function loadAsideState() {
  try {
    const raw = localStorage.getItem(ASIDE_KEY);
    if (!raw) return { collapsed: true, autoHide: true };
    const p = JSON.parse(raw);
    return {
      collapsed: typeof p?.collapsed === "boolean" ? p.collapsed : true,
      autoHide: typeof p?.autoHide === "boolean" ? p.autoHide : true,
    };
  } catch {
    return { collapsed: true, autoHide: true };
  }
}
function saveAsideState() {
  try {
    localStorage.setItem(ASIDE_KEY, JSON.stringify(asideState));
  } catch {}
}
let _tacticalCache = null;
function fmtTacticalNum(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return "—";
  return Math.round(n).toLocaleString("en-US");
}
function getTacticalTelemetry(needTactical = true) {
  const empty = {
    dps: null,
    ehp: null,
    weakMaxHit: null,
    weakLabel: "Max Hit",
    level: Number(B?.level) || null,
    alerts: [],
    topNodes: [],
  };
  if (typeof B === "undefined" || !B) return empty;
  const fp = JSON.stringify([
    B.name,
    B.cls,
    B.asc,
    B.variants,
    B.level || 0,
    B.ids || [],
    B.set1 || [],
    B.set2 || [],
    B.skills || [],
    B.skillMeta || null,
    B.gear || {},
    B.playstyle || null,
  ]);
  if (
    _tacticalCache &&
    _tacticalCache.fp === fp &&
    (!needTactical || _tacticalCache.hasTactical)
  ) {
    return _tacticalCache.data;
  }
  const reuse = _tacticalCache && _tacticalCache.fp === fp;
  let rotation = reuse ? _tacticalCache.data.rotation : "";
  let dps = reuse ? _tacticalCache.data.dps : null;
  let ehp = reuse ? _tacticalCache.data.ehp : null;
  let weakMaxHit = reuse ? _tacticalCache.data.weakMaxHit : null;
  let weakLabel = reuse ? _tacticalCache.data.weakLabel : "Weakest";
  let level = reuse ? _tacticalCache.data.level : Number(B.level) || null;
  const alerts = reuse ? _tacticalCache.data.alerts.slice() : [];
  let topNodes = reuse ? _tacticalCache.data.topNodes.slice() : [];

  if (!reuse) {
    try {
      if (typeof BuildEval !== "undefined" && BuildEval.evaluateRotation) {
        const rot = BuildEval.evaluateRotation(B, { source: "combined", usePlaystyle: true });
        if (rot) {
          if (B.skills?.length) rotation = rotationLabel(rot);
          dps = Number.isFinite(rot.dps) ? rot.dps : rot.primary?.dps ?? null;
          const def = rot.defences || {};
          ehp = Number.isFinite(def.ehp) ? def.ehp : null;
          if (!level && Number.isFinite(Number(def.level)) && Number(def.level) > 0) {
            level = Math.round(Number(def.level));
          }
          const mh = def.maxHit || {};
          const entries = [
            ["Phys", mh.phys],
            ["Fire", mh.fire],
            ["Cold", mh.cold],
            ["Light", mh.lightning],
            ["Chaos", mh.chaos],
          ].filter(([, v]) => Number.isFinite(v) && v > 0);
          if (entries.length) {
            entries.sort((a, b) => a[1] - b[1]);
            weakLabel = entries[0][0];
            weakMaxHit = entries[0][1];
          }
        }
      }
    } catch {}
  }

  if (needTactical && (!reuse || !_tacticalCache.hasTactical)) {
    alerts.length = 0;
    try {
      if (typeof AtlasEngine !== "undefined" && AtlasEngine.evaluatePlayability) {
        const play = AtlasEngine.evaluatePlayability(B);
        if (play) {
          const uncapped = play.survivability?.uncappedEleResists || [];
          if (uncapped.length) {
            const detail = uncapped
              .slice(0, 3)
              .map((r) => `${r.type[0].toUpperCase() + r.type.slice(1)} ${r.current}%`)
              .join(" · ");
            alerts.push({ sev: "crit", tag: "RES", text: `Uncapped resists: ${detail}` });
          }
          const pillarTagMap = {
            requirements: "REQ",
            survivability: "DEF",
            mana: "MANA",
            spirit: "SPIRIT",
            feel: "FEEL",
          };
          for (const iss of play.issues || []) {
            if (alerts.length >= 2) break;
            if (/resist/i.test(iss.message || "") && alerts.some((a) => a.tag === "RES")) continue;
            const pKey = String(iss.pillar || "").toLowerCase();
            alerts.push({
              sev: iss.severity === "critical" ? "crit" : "warn",
              tag: pillarTagMap[pKey] || (iss.pillar ? String(iss.pillar).slice(0, 5).toUpperCase() : "FIX"),
              text: String(iss.message || "").slice(0, 86),
            });
          }
        }
      }
    } catch {}

    topNodes = [];
    try {
      if (typeof AtlasEngine !== "undefined" && AtlasEngine.rankPassiveNodes && (B.ids || []).length > 0) {
        const ranked = AtlasEngine.rankPassiveNodes(B, {
          sortBy: "dps_per_pt",
          maxPoints: 12,
          limit: 3,
        });
        if (Array.isArray(ranked?.nodes)) {
          topNodes = ranked.nodes.slice(0, 3).map((n, i) => ({
            rank: i + 1,
            id: n.id,
            name: n.name || "Passive",
            cost: n.cost ?? 1,
            dpsPerPt: Number(n.dpsPerPoint || 0),
            dpsPct: Number(n.dpsPct || 0),
            stat: n.statSummary || "",
            path: Array.isArray(n.pathIds) ? n.pathIds.join(",") : "",
          }));
        }
      }
    } catch {}
  }

  const data = { rotation, dps, ehp, weakMaxHit, weakLabel, level, alerts: alerts.slice(0, 2), topNodes };
  _tacticalCache = { fp, hasTactical: needTactical || !!_tacticalCache?.hasTactical, data };
  return data;
}
function applyAsideUI() {
  const mainEl = $("main");
  const collapsed = !!asideState.collapsed;
  if (mainEl) mainEl.classList.toggle("asideCollapsed", collapsed);
  const { passCount, ascCount, editedPass, editedAsc } = passivePointTotals(B || {}, N);
  const budget = B?.budget || 123;
  const ascCap = 8;
  const heroId = typeof T !== "undefined" && T?.pics ? T.pics[B?.asc || B?.cls] || 0 : 0;
  const dispLevel = Number(B?.level) || getTacticalTelemetry(false).level || null;
  const clsLine =
    (B?.cls || "Build") +
    (B?.asc ? ` · ${B.asc}` : "") +
    (dispLevel ? ` · Lv ${dispLevel}` : "");
  const med = $("#buildMedallion");
  if (med) {
    med.hidden = false;
    med.classList.toggle("on", !collapsed);
    med.setAttribute?.("aria-expanded", collapsed ? "false" : "true");
    med.title = collapsed ? "Open Tactical Build Card" : "Close Tactical Build Card";
    if (editedPass !== passCount || editedAsc !== ascCount) {
      med.title += ` · Last save shown · Edited tree ${editedPass} pts, ${editedAsc} Asc`;
    }
    med.innerHTML =
      `<span class="medPortrait" style="--hero:url(hero${heroId}.webp)" aria-hidden="true"></span>` +
      `<span class="medText">` +
      `<span class="medClass">${esc(clsLine)}</span>` +
      `<span class="medBadges">` +
      `<span class="medPtsBadge${passCount > budget ? " bad" : ""}">${passCount}/${budget} pts</span>` +
      `<span class="medAscBadge${ascCount > ascCap ? " bad" : ""}">${ascCount}/${ascCap} Asc</span>` +
      `</span>` +
      `</span>` +
      `<span class="medCaret" aria-hidden="true">${collapsed ? "▾" : "▴"}</span>`;
  }
}
// The editor and estimates include local additions. The saved spend changes
// even when an allocation merely changes colour on the edited tree.
function passivePointTotals(b, nodes) {
  const live = Array.isArray(b.liveIds)
    ? { ids: b.liveIds, set1: b.liveSet1, set2: b.liveSet2 } : b;
  return {
    passCount: passiveSpend(live, nodes), ascCount: paidAscendancy(live.ids || [], nodes),
    editedPass: passiveSpend(b, nodes), editedAsc: paidAscendancy(b.ids || [], nodes),
  };
}
function setAsideCollapsed(next, persistPref = true) {
  asideState.collapsed = !!next;
  if (persistPref) saveAsideState();
  if (!asideState.collapsed) sidebar();
  applyAsideUI();
  if (typeof resize === "function" && page === "Tree") {
    requestAnimationFrame(() => {
      resize();
      applyAllWindowGeometries();
    });
  }
}
function toggleAside() {
  setAsideCollapsed(!asideState.collapsed, true);
}
function toggleAsidePin() {
  asideState.autoHide = !asideState.autoHide;
  if (!asideState.autoHide) asideState.collapsed = false;
  saveAsideState();
  sidebar();
  applyAsideUI();
  updateSyncButtonsUI();
  applyAllWindowGeometries();
}
function autoHideAsideOnTreeInteract(movePx = 0) {
  if (!asideState.autoHide || asideState.collapsed || page !== "Tree") {
    return false;
  }
  if (!Number.isFinite(movePx) || movePx >= ASIDE_AUTOHIDE_MAX_MOVE_PX) {
    return false;
  }
  setAsideCollapsed(true, true);
  return true;
}

function clampDrawerRect(rect, stageW, stageH) {
  if (!rect || !Number.isFinite(stageW) || !Number.isFinite(stageH) || stageW <= 0 || stageH <= 0)
    return null;
  const maxW = Math.max(240, Math.floor(stageW - DRAWER_PAD * 2));
  const maxH = Math.max(200, Math.floor(stageH - DRAWER_PAD * 2));
  const minW = Math.min(DRAWER_MIN_W, maxW);
  const minH = Math.min(DRAWER_MIN_H, maxH);
  const width = Math.round(Math.max(minW, Math.min(maxW, Number(rect.width) || minW)));
  const height = Math.round(Math.max(minH, Math.min(maxH, Number(rect.height) || minH)));
  const maxLeft = Math.max(DRAWER_PAD, Math.floor(stageW - width - DRAWER_PAD));
  const maxTop = Math.max(DRAWER_PAD, Math.floor(stageH - height - DRAWER_PAD));
  const left = Math.round(Math.max(DRAWER_PAD, Math.min(maxLeft, Number(rect.left) || DRAWER_PAD)));
  const top = Math.round(Math.max(DRAWER_PAD, Math.min(maxTop, Number(rect.top) || DRAWER_PAD)));
  return { left, top, width, height };
}
function resizeDrawerRect(start, dir, dx, dy, stageW, stageH) {
  const maxW = Math.max(240, Math.floor(stageW - DRAWER_PAD * 2));
  const maxH = Math.max(200, Math.floor(stageH - DRAWER_PAD * 2));
  const minW = Math.min(DRAWER_MIN_W, maxW);
  const minH = Math.min(DRAWER_MIN_H, maxH);
  let { left, top, width, height } = start;
  if (dir.includes("e")) {
    const capW = Math.max(minW, Math.floor(stageW - DRAWER_PAD - left));
    width = Math.max(minW, Math.min(capW, start.width + dx));
  }
  if (dir.includes("s")) {
    const capH = Math.max(minH, Math.floor(stageH - DRAWER_PAD - top));
    height = Math.max(minH, Math.min(capH, start.height + dy));
  }
  if (dir.includes("w")) {
    const right = start.left + start.width;
    const capW = Math.max(minW, Math.floor(right - DRAWER_PAD));
    width = Math.max(minW, Math.min(capW, start.width - dx));
    left = right - width;
  }
  if (dir.includes("n")) {
    const bottom = start.top + start.height;
    const capH = Math.max(minH, Math.floor(bottom - DRAWER_PAD));
    height = Math.max(minH, Math.min(capH, start.height - dy));
    top = bottom - height;
  }
  return clampDrawerRect({ left, top, width, height }, stageW, stageH);
}
function loadWindowPrefs() {
  const rects = {};
  try {
    const raw = localStorage.getItem(WINDOWS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      const src = parsed?.rects && typeof parsed.rects === "object" ? parsed.rects : parsed;
      if (src && typeof src === "object") {
        for (const [k, r] of Object.entries(src)) {
          if (
            r &&
            ["left", "top", "width", "height"].every((f) => Number.isFinite(Number(r[f])))
          ) {
            rects[k] = {
              left: Number(r.left),
              top: Number(r.top),
              width: Number(r.width),
              height: Number(r.height),
            };
          }
        }
      }
    }
  } catch {}
  return rects;
}
function saveWindowPrefs() {
  try {
    if (Object.keys(savedPanelRects).length) {
      localStorage.setItem(WINDOWS_KEY, JSON.stringify({ rects: savedPanelRects }));
    } else {
      localStorage.removeItem(WINDOWS_KEY);
    }
  } catch {}
}
function loadDrawerRect() {
  try {
    const raw = localStorage.getItem(DRAWER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      ["left", "top", "width", "height"].every((k) => Number.isFinite(Number(parsed[k])))
    ) {
      return {
        left: Number(parsed.left),
        top: Number(parsed.top),
        width: Number(parsed.width),
        height: Number(parsed.height),
      };
    }
  } catch {}
  return null;
}
function saveDrawerRect(rect) {
  drawerRect = rect;
  const fw = getFocusedWindow();
  if (fw) {
    if (rect) {
      fw.rect = { ...rect };
      fw.customRect = true;
      savedPanelRects[fw.activeTab] = { ...rect };
    } else {
      fw.customRect = false;
      for (const t of fw.tabs) delete savedPanelRects[t];
    }
    saveWindowPrefs();
  }
  try {
    if (rect) localStorage.setItem(DRAWER_KEY, JSON.stringify(rect));
    else localStorage.removeItem(DRAWER_KEY);
  } catch {}
}
function getStageSize() {
  const stage = $("#map");
  return {
    width: stage?.clientWidth || 1280,
    height: stage?.clientHeight || 820,
  };
}
function getWindowById(winId) {
  if (!winId) return null;
  return overlayWindows.find((w) => w.id === winId) || null;
}
function getWindowByPanel(panelKey) {
  if (!panelKey) return null;
  return overlayWindows.find((w) => w.tabs.includes(panelKey)) || null;
}
function getFocusedWindow() {
  if (!overlayWindows.length) return null;
  const exact = focusedWindowId && overlayWindows.find((w) => w.id === focusedWindowId);
  if (exact) return exact;
  return overlayWindows.reduce((best, w) => (!best || w.z > best.z ? w : best), null);
}
function isPanelOpen(panelKey) {
  return overlayWindows.some((w) => w.tabs.includes(panelKey));
}
function isPanelVisible(panelKey) {
  if (!panelKey) return false;
  if (page === panelKey) return true;
  return page === "Tree" && overlayWindows.some((w) => w.activeTab === panelKey);
}
function syncDrawerGlobals() {
  const fw = getFocusedWindow();
  focusedWindowId = fw ? fw.id : null;
  drawer = fw ? fw.activeTab : null;
  drawerRect = fw && fw.customRect && fw.rect ? { ...fw.rect } : null;
}
function setActiveRenderPanel(panelKey) {
  activeRenderPanel = panelKey || null;
}
function computeDefaultWindowRect(panelKey, existingWindows, stageW, stageH) {
  const wStage = Number.isFinite(stageW) && stageW > 0 ? stageW : 1280;
  const hStage = Number.isFinite(stageH) && stageH > 0 ? stageH : 820;
  const others = Array.isArray(existingWindows) ? existingWindows : [];
  const saved = savedPanelRects[panelKey] || (others.length === 0 ? loadDrawerRect() : null);
  if (saved) {
    let rect = clampDrawerRect(saved, wStage, hStage);
    if (rect) {
      let guard = 0;
      while (
        guard < 6 &&
        others.some(
          (o) =>
            o.rect &&
            Math.abs(o.rect.left - rect.left) < 22 &&
            Math.abs(o.rect.top - rect.top) < 22,
        )
      ) {
        rect = clampDrawerRect(
          { left: rect.left + 28, top: rect.top + 28, width: rect.width, height: rect.height },
          wStage,
          hStage,
        );
        guard++;
      }
      return { rect, customRect: true };
    }
  }
  const width =
    wStage < 820
      ? Math.max(DRAWER_MIN_W, Math.floor(wStage - DRAWER_PAD * 2))
      : Math.min(520, Math.max(360, Math.floor(wStage * 0.41)));
  const topPad = hStage > 420 ? DRAWER_HUD_TOP : DRAWER_PAD;
  const bottomPad = hStage > 420 ? DRAWER_HUD_BOTTOM : DRAWER_PAD;
  const height = Math.max(
    DRAWER_MIN_H,
    Math.min(Math.floor(hStage - topPad - bottomPad), Math.floor(hStage - DRAWER_PAD * 2)),
  );
  const rightSlot = clampDrawerRect(
    { left: wStage - width - DRAWER_PAD, top: topPad, width, height },
    wStage,
    hStage,
  );
  const leftSlot = clampDrawerRect(
    { left: DRAWER_PAD, top: topPad, width, height },
    wStage,
    hStage,
  );
  if (!others.length) return { rect: rightSlot, customRect: false, defaultSlot: "right" };
  const hasRight = others.some((o) => o.rect && o.rect.left + o.rect.width / 2 >= wStage * 0.52);
  const hasLeft = others.some((o) => o.rect && o.rect.left + o.rect.width / 2 < wStage * 0.48);
  if (!hasRight) return { rect: rightSlot, customRect: false, defaultSlot: "right" };
  if (!hasLeft) return { rect: leftSlot, customRect: false, defaultSlot: "left" };
  const baseLeft = Math.max(DRAWER_PAD, Math.round((wStage - width) / 2) - 24);
  for (let i = 0; i < 8; i++) {
    const cand = clampDrawerRect(
      { left: baseLeft + i * 28, top: topPad + 16 + i * 24, width, height },
      wStage,
      hStage,
    );
    const collides = others.some(
      (o) =>
        o.rect &&
        Math.abs(o.rect.left - cand.left) < 22 &&
        Math.abs(o.rect.top - cand.top) < 22,
    );
    if (!collides) return { rect: cand, customRect: false, defaultSlot: "center" };
  }
  return { rect: leftSlot, customRect: false, defaultSlot: "left" };
}
function getWindowEl(winId) {
  return winElMap.get(winId) || null;
}
function getWindowBodyEl(winId) {
  const el = winElMap.get(winId);
  return el ? el.querySelector(".winBody") : null;
}
function dockBounds(stageW, sidebarRight) {
  const left = sidebarRight ? sidebarRight + 12 : 14;
  const available = Math.floor((stageW - left - DRAWER_PAD - 12) / 2);
  const width = Math.min(520, Math.max(360, Math.floor(stageW * 0.41)));
  return { left, width: sidebarRight ? Math.min(width, Math.max(DRAWER_MIN_W, available)) : width };
}

function applyWindowGeometry(win) {
  if (!win) return;
  const stage = $("#map");
  const stageW = stage?.clientWidth || 0;
  const stageH = stage?.clientHeight || 0;
  if (!win.rect) {
    const placed = computeDefaultWindowRect(
      win.activeTab,
      overlayWindows.filter((o) => o.id !== win.id),
      stageW || 1280,
      stageH || 820,
    );
    win.rect = placed.rect;
    win.customRect = placed.customRect;
    win.defaultSlot = placed.defaultSlot || null;
  } else if (stageW > 0 && stageH > 0) {
    if (!win.customRect && (win.defaultSlot === "right" || win.defaultSlot === "left")) {
      const right = !asideState.collapsed && !asideState.autoHide
        ? $("#sidebar").getBoundingClientRect().right - stage.getBoundingClientRect().left : 0;
      const dock = dockBounds(stageW, right);
      const width =
        stageW < 820
          ? Math.max(DRAWER_MIN_W, Math.floor(stageW - DRAWER_PAD * 2))
          : dock.width;
      const topPad = stageH > 420 ? DRAWER_HUD_TOP : DRAWER_PAD;
      const bottomPad = stageH > 420 ? DRAWER_HUD_BOTTOM : DRAWER_PAD;
      const height = Math.max(
        DRAWER_MIN_H,
        Math.min(Math.floor(stageH - topPad - bottomPad), Math.floor(stageH - DRAWER_PAD * 2)),
      );
      const left = win.defaultSlot === "right" ? stageW - width - DRAWER_PAD : dock.left;
      win.rect = clampDrawerRect({ left, top: topPad, width, height }, stageW, stageH) || win.rect;
    } else {
      win.rect = clampDrawerRect(win.rect, stageW, stageH) || win.rect;
    }
  }
  const el = getWindowEl(win.id);
  if (!el || !win.rect) return;
  el.classList.toggle("customRect", !!win.customRect);
  el.style.left = win.rect.left + "px";
  el.style.top = win.rect.top + "px";
  el.style.width = win.rect.width + "px";
  el.style.height = win.rect.height + "px";
  el.style.zIndex = String(win.z);
  el.classList.toggle("focused", win.id === focusedWindowId);
}
function applyAllWindowGeometries() {
  for (const w of overlayWindows) applyWindowGeometry(w);
  syncDrawerGlobals();
}
function applyDrawerGeometry() {
  const fw = getFocusedWindow();
  if (fw) {
    if (drawerRect) {
      fw.rect = { ...drawerRect };
      fw.customRect = true;
    }
    applyWindowGeometry(fw);
    syncDrawerGlobals();
  }
}
const ICON_DOCK_RESET =
  '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<rect x="1.75" y="2.25" width="12.5" height="11.5" rx="2" opacity="0.55"/>' +
  '<rect x="8.5" y="4" width="4" height="8" rx="1" fill="currentColor" fill-opacity="0.28"/>' +
  '<path d="M4 8h3M5.75 6.25 7.5 8 5.75 9.75"/>' +
  "</svg>";
const ICON_FULL_PAGE =
  '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M10 2.25h3.75V6M6 13.75H2.25V10M13.75 2.25 9.5 6.5M2.25 13.75 6.5 9.5"/>' +
  "</svg>";
const ICON_POP_OUT =
  '<svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M9.5 2.5h4v4M13.5 2.5 8 8"/>' +
  '<path d="M12 9.5v3a1 1 0 0 1-1 1h-7.5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h3"/>' +
  "</svg>";
function renderWindowHeadHtml(win) {
  if (!win) return "";
  const isMulti = win.tabs.length >= 2;
  let tabsHtml = "";
  if (isMulti) {
    tabsHtml =
      `<div class="winTabs multi" role="tablist" aria-label="Docked overlay tabs">` +
      `<span class="dragGrip" aria-hidden="true" title="Drag window">⋮⋮</span>` +
      win.tabs
        .map((tabKey) => {
          const [, tSym, tLabel] = toolMeta(tabKey);
          const isActive = tabKey === win.activeTab;
          const pair = esc(win.id + ":" + tabKey);
          return (
            `<div class="winTab${isActive ? " on" : ""}" role="tab" aria-selected="${isActive ? "true" : "false"}" data-win-id="${esc(win.id)}" data-tab="${esc(tabKey)}" title="Click to view · Drag away to pop out">` +
            `<button class="winTabBtn" type="button" data-a="focusTab" data-v="${pair}"><span class="winTabSym">${tSym}</span><b>${esc(tLabel)}</b></button>` +
            `<button class="winTabMini winTabDetach" type="button" data-a="detachTab" data-v="${pair}" title="Pop out ${esc(tLabel)} into its own window" aria-label="Pop out ${esc(tLabel)}">${ICON_POP_OUT}</button>` +
            `<button class="winTabMini winTabClose" type="button" data-a="closeTab" data-v="${pair}" title="Close ${esc(tLabel)} tab" aria-label="Close ${esc(tLabel)}">×</button>` +
            `</div>`
          );
        })
        .join("") +
      `</div>`;
  } else {
    const [, sym, label] = toolMeta(win.activeTab);
    tabsHtml =
      `<div class="winTabs single">` +
      `<div class="drawerTitle"><span class="dragGrip" aria-hidden="true">⋮⋮</span><span>${sym}</span><b>${esc(label)}</b></div>` +
      `</div>`;
  }
  return (
    tabsHtml +
    `<div class="winDropHint" aria-hidden="true">Drop to dock as tab</div>` +
    `<div class="drawerActs winActs">` +
    (win.customRect
      ? `<button class="mini iconBtn ghostIcon" data-a="resetDrawer" data-v="${esc(win.id)}" title="Reset window size &amp; position" aria-label="Reset window size and position">${ICON_DOCK_RESET}</button>`
      : "") +
    `<button class="mini iconBtn ghostIcon" data-a="expandDrawer" data-v="${esc(win.id)}" title="Open full page" aria-label="Open full page">${ICON_FULL_PAGE}</button>` +
    `<button class="mini iconBtn ghostIcon" data-a="closeOverlay" data-v="${esc(win.id)}" title="Close overlay (Esc)" aria-label="Close overlay">×</button>` +
    `</div>`
  );
}
function updateWindowHead(win) {
  const el = getWindowEl(win?.id);
  const head = el?.querySelector(".winHead");
  if (!head || !win) return;
  const [, , label] = toolMeta(win.activeTab);
  el.dataset.activeTab = win.activeTab;
  el.setAttribute("aria-label", `${label} overlay panel`);
  head.title =
    win.tabs.length >= 2
      ? "Drag header to move or dock · drag tab away to pop out · Esc to close"
      : "Drag header to move or drop onto another window to dock as tab · drag edges to resize · Esc to close";
  head.innerHTML = renderWindowHeadHtml(win);
}
function updateDrawerHead() {
  const fw = getFocusedWindow();
  if (fw) updateWindowHead(fw);
}
function createWindowEl(win) {
  if (typeof document === "undefined" || typeof document.createElement !== "function") {
    return null;
  }
  const el = document.createElement("section");
  el.className = "floatWin";
  el.dataset.winId = win.id;
  el.dataset.activeTab = win.activeTab;
  el.innerHTML =
    `<div class="winHead"></div>` +
    `<div class="winBody"></div>` +
    `<div class="rz rz-n" data-rz="n" aria-hidden="true"></div>` +
    `<div class="rz rz-s" data-rz="s" aria-hidden="true"></div>` +
    `<div class="rz rz-e" data-rz="e" aria-hidden="true"></div>` +
    `<div class="rz rz-w" data-rz="w" aria-hidden="true"></div>` +
    `<div class="rz rz-ne" data-rz="ne" aria-hidden="true"></div>` +
    `<div class="rz rz-nw" data-rz="nw" aria-hidden="true"></div>` +
    `<div class="rz rz-se" data-rz="se" title="Drag to resize" aria-hidden="true"></div>` +
    `<div class="rz rz-sw" data-rz="sw" title="Drag to resize" aria-hidden="true"></div>`;
  winElMap.set(win.id, el);
  return el;
}
function updateTopbarOverlayState() {
  const tools = $("#treeTools");
  if (!tools || typeof tools.querySelectorAll !== "function") return;
  const isTree = page === "Tree";
  const fw = getFocusedWindow();
  tools.querySelectorAll('button[data-a="overlay"]').forEach((b) => {
    const k = b.dataset.v;
    const isOn = isTree ? isPanelOpen(k) : page === k;
    const isFoc = isTree && fw && fw.activeTab === k;
    b.classList.toggle("on", !!isOn);
    b.classList.toggle("focused", !!isFoc);
  });
}
function focusWindow(winId) {
  const win = getWindowById(winId);
  if (!win) return null;
  if (focusedWindowId !== win.id || win.z < nextWinZ) {
    win.z = ++nextWinZ;
    focusedWindowId = win.id;
    syncDrawerGlobals();
  }
  for (const w of overlayWindows) {
    const el = getWindowEl(w.id);
    if (!el) continue;
    el.style.zIndex = String(w.z);
    el.classList.toggle("focused", w.id === focusedWindowId);
  }
  updateTopbarOverlayState();
  return win;
}
function focusTab(winId, tabKey) {
  const win = getWindowById(winId) || getWindowByPanel(tabKey);
  if (!win || !win.tabs.includes(tabKey)) return null;
  const changed = win.activeTab !== tabKey;
  if (changed && win.activeTab === "Optimize" && typeof clearSwapPreview === "function") {
    clearSwapPreview();
  }
  win.activeTab = tabKey;
  focusWindow(win.id);
  if (changed) {
    updateWindowHead(win);
    renderWindowBody(win, { resetScroll: true });
    updateTopbarOverlayState();
  }
  return win;
}
function resetDrawerRect(winId) {
  const win = getWindowById(winId) || getFocusedWindow();
  if (!win) {
    saveDrawerRect(null);
    return;
  }
  for (const t of win.tabs) delete savedPanelRects[t];
  saveWindowPrefs();
  if (!Object.keys(savedPanelRects).length) {
    try {
      localStorage.removeItem(DRAWER_KEY);
    } catch {}
  }
  const { width: stageW, height: stageH } = getStageSize();
  const placed = computeDefaultWindowRect(
    win.activeTab,
    overlayWindows.filter((o) => o.id !== win.id),
    stageW,
    stageH,
  );
  win.rect = placed.rect;
  win.customRect = false;
  win.defaultSlot = placed.defaultSlot || null;
  syncDrawerGlobals();
  applyWindowGeometry(win);
  updateWindowHead(win);
}
function renderWindowBody(win, opts = {}) {
  if (!win || !pages[win.activeTab]) return;
  const body = getWindowBodyEl(win.id);
  const prevScroll = body && !opts.resetScroll ? body.scrollTop : 0;
  if (body) body.oninput = null;
  const prevPanel = activeRenderPanel;
  activeRenderPanel = win.activeTab;
  try {
    pages[win.activeTab]();
  } finally {
    activeRenderPanel = prevPanel;
  }
  if (body) {
    body.scrollTop = opts.resetScroll ? 0 : prevScroll;
  }
}
function rerenderOpenOverlays(opts = {}) {
  if (page !== "Tree" || !overlayWindows.length) return;
  const skip = opts.exceptPanel || null;
  for (const w of overlayWindows) {
    if (skip && w.activeTab === skip) continue;
    updateWindowHead(w);
    renderWindowBody(w, { resetScroll: false });
  }
}
function rerenderOtherOverlays(exceptPanel) {
  rerenderOpenOverlays({ exceptPanel });
}
function syncOverlayWindowsDOM(opts = {}) {
  const layer = $("#overlayLayer");
  const isTree = page === "Tree";
  if (!layer) return;
  const openIds = new Set(isTree ? overlayWindows.map((w) => w.id) : []);
  for (const [id, el] of [...winElMap.entries()]) {
    if (!openIds.has(id)) {
      el.remove?.();
      winElMap.delete(id);
    }
  }
  if (!isTree || !overlayWindows.length) {
    layer.hidden = true;
    return;
  }
  layer.hidden = false;
  const { width: stageW, height: stageH } = getStageSize();
  for (const win of overlayWindows) {
    let el = winElMap.get(win.id);
    const isNew = !el;
    if (!el) {
      el = createWindowEl(win);
      if (el && layer.appendChild) layer.appendChild(el);
    }
    if (!win.rect) {
      const placed = computeDefaultWindowRect(
        win.activeTab,
        overlayWindows.filter((o) => o.id !== win.id),
        stageW,
        stageH,
      );
      win.rect = placed.rect;
      win.customRect = placed.customRect;
    }
    applyWindowGeometry(win);
    updateWindowHead(win);
    renderWindowBody(win, { resetScroll: isNew || opts.resetPanel === win.activeTab });
  }
}
function dismissUnpinnedCard() {
  if (asideState.autoHide && !asideState.collapsed) setAsideCollapsed(true);
}
function openOverlay(panelKey, opts = {}) {
  if (!pages[panelKey]) return null;
  dismissUnpinnedCard();
  moreOpen = false;
  page = "Tree";
  const existing = getWindowByPanel(panelKey);
  if (existing) {
    const switchedTab = existing.activeTab !== panelKey;
    if (switchedTab && existing.activeTab === "Optimize" && typeof clearSwapPreview === "function") {
      clearSwapPreview();
    }
    existing.activeTab = panelKey;
    existing.z = ++nextWinZ;
    focusedWindowId = existing.id;
    syncDrawerGlobals();
    render();
    if (switchedTab || opts.resetScroll) {
      const body = getWindowBodyEl(existing.id);
      if (body) body.scrollTop = 0;
    }
    return existing;
  }
  const { width: stageW, height: stageH } = getStageSize();
  const placed = computeDefaultWindowRect(panelKey, overlayWindows, stageW, stageH);
  const win = {
    id: `win-${nextWinSeq++}`,
    tabs: [panelKey],
    activeTab: panelKey,
    rect: placed.rect,
    customRect: placed.customRect,
    defaultSlot: placed.defaultSlot || null,
    z: ++nextWinZ,
  };
  overlayWindows.push(win);
  focusedWindowId = win.id;
  syncDrawerGlobals();
  render();
  const body = getWindowBodyEl(win.id);
  if (body) body.scrollTop = 0;
  return win;
}
function mergeWindows(sourceWinId, targetWinId) {
  if (!sourceWinId || !targetWinId || sourceWinId === targetWinId) return null;
  const src = getWindowById(sourceWinId);
  const dst = getWindowById(targetWinId);
  if (!src || !dst) return null;
  for (const t of src.tabs) {
    if (!dst.tabs.includes(t)) dst.tabs.push(t);
  }
  dst.activeTab = src.activeTab;
  overlayWindows = overlayWindows.filter((w) => w.id !== src.id);
  dst.z = ++nextWinZ;
  focusedWindowId = dst.id;
  syncDrawerGlobals();
  render();
  return dst;
}
function detachTab(winId, tabKey, customPos = null) {
  const src = getWindowById(winId) || getWindowByPanel(tabKey);
  if (!src || src.tabs.length < 2 || !src.tabs.includes(tabKey)) return null;
  const prevIdx = src.tabs.indexOf(tabKey);
  src.tabs = src.tabs.filter((t) => t !== tabKey);
  if (src.activeTab === tabKey) {
    src.activeTab = src.tabs[Math.max(0, prevIdx - 1)] || src.tabs[0];
  }
  const { width: stageW, height: stageH } = getStageSize();
  let rect, customRect, defaultSlot = null;
  if (customPos && Number.isFinite(customPos.left) && Number.isFinite(customPos.top)) {
    const baseW = src.rect?.width || 500;
    const baseH = src.rect?.height || Math.max(DRAWER_MIN_H, stageH - 74);
    rect = clampDrawerRect(
      { left: customPos.left, top: customPos.top, width: baseW, height: baseH },
      stageW,
      stageH,
    );
    customRect = true;
  } else {
    const placed = computeDefaultWindowRect(tabKey, overlayWindows, stageW, stageH);
    rect = placed.rect;
    customRect = placed.customRect;
    defaultSlot = placed.defaultSlot || null;
  }
  const newWin = {
    id: `win-${nextWinSeq++}`,
    tabs: [tabKey],
    activeTab: tabKey,
    rect,
    customRect,
    defaultSlot,
    z: ++nextWinZ,
  };
  overlayWindows.push(newWin);
  focusedWindowId = newWin.id;
  syncDrawerGlobals();
  render();
  return newWin;
}
function closeTab(winId, tabKey) {
  const win = getWindowById(winId) || getWindowByPanel(tabKey);
  if (!win || !win.tabs.includes(tabKey)) return;
  if (tabKey === "Optimize" && typeof clearSwapPreview === "function") {
    clearSwapPreview();
  }
  if (win.tabs.length <= 1) {
    closeOverlay(win.id);
    return;
  }
  const idx = win.tabs.indexOf(tabKey);
  win.tabs = win.tabs.filter((t) => t !== tabKey);
  if (win.activeTab === tabKey) {
    win.activeTab = win.tabs[Math.max(0, idx - 1)] || win.tabs[0];
  }
  syncDrawerGlobals();
  render();
}
function closeOverlay(winId) {
  if (!overlayWindows.length) return;
  const target = getWindowById(winId) || getFocusedWindow();
  if (!target) return;
  if (target.tabs.includes("Optimize") && typeof clearSwapPreview === "function") {
    clearSwapPreview();
  }
  overlayWindows = overlayWindows.filter((w) => w.id !== target.id);
  const nextTop = getFocusedWindow();
  focusedWindowId = nextTop ? nextTop.id : null;
  syncDrawerGlobals();
  render();
}
function closeAllOverlays() {
  if (!overlayWindows.length) return;
  if (overlayWindows.some((w) => w.tabs.includes("Optimize")) && typeof clearSwapPreview === "function") {
    clearSwapPreview();
  }
  overlayWindows = [];
  focusedWindowId = null;
  syncDrawerGlobals();
  render();
}
function findDockTargetWindow(draggedWinId, clientX, clientY) {
  const candidates = overlayWindows
    .filter((w) => w.id !== draggedWinId)
    .sort((a, b) => b.z - a.z);
  for (const w of candidates) {
    const el = getWindowEl(w.id);
    if (!el || el.hidden) continue;
    const r = el.getBoundingClientRect();
    if (
      clientX >= r.left - 8 &&
      clientX <= r.right + 8 &&
      clientY >= r.top - 10 &&
      clientY <= r.top + 60
    ) {
      return w.id;
    }
  }
  return null;
}
function setDockTargetHighlight(draggedWinId, targetWinId) {
  for (const w of overlayWindows) {
    const el = getWindowEl(w.id);
    if (!el) continue;
    el.classList.toggle("dockTarget", w.id === targetWinId);
    el.classList.toggle("dockingSource", w.id === draggedWinId && !!targetWinId);
  }
}
function initOverlayInteractions() {
  const layer = $("#overlayLayer");
  const stage = $("#map");
  if (!layer || !stage) return;

  layer.addEventListener("wheel", (e) => {
    if (e.target.closest(".floatWin")) e.stopPropagation();
  });

  let drag = null;

  function beginDragOrResize(e, win, mode, dir = "", extra = {}) {
    const el = getWindowEl(win.id);
    if (!el) return;
    const stageBox = stage.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    const startRect = {
      left: box.left - stageBox.left,
      top: box.top - stageBox.top,
      width: box.width,
      height: box.height,
    };
    drag = {
      mode,
      winId: win.id,
      dir,
      startX: e.clientX,
      startY: e.clientY,
      startRect,
      pointerId: e.pointerId,
      dockTargetId: null,
      moved: false,
      ...extra,
    };
    if (mode !== "tab-pending") {
      document.body.classList.add(mode === "drag" ? "drawerDragging" : "drawerResizing");
      el.classList.add("interacting");
      e.preventDefault();
    }
  }

  layer.addEventListener("pointerdown", (e) => {
    const winEl = e.target.closest(".floatWin");
    if (!winEl) return;
    e.stopPropagation();
    const win = getWindowById(winEl.dataset.winId);
    if (!win) return;
    focusWindow(win.id);
    if (e.button !== 0 && e.pointerType === "mouse") return;

    const rz = e.target.closest("[data-rz]");
    if (rz) {
      beginDragOrResize(e, win, "resize", rz.dataset.rz);
      return;
    }

    const head = e.target.closest(".winHead");
    if (!head) return;
    if (e.target.closest(".winActs, .winTabDetach, .winTabClose, a, input, select")) return;

    const tabEl = e.target.closest(".winTab");
    if (tabEl && win.tabs.length >= 2) {
      beginDragOrResize(e, win, "tab-pending", "", {
        tabKey: tabEl.dataset.tab,
        headRect: head.getBoundingClientRect(),
      });
      return;
    }
    beginDragOrResize(e, win, "drag");
  });

  function move(e) {
    if (!drag) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    const stageW = stage.clientWidth;
    const stageH = stage.clientHeight;

    if (drag.mode === "tab-pending") {
      const hr = drag.headRect;
      const distY =
        e.clientY < hr.top ? hr.top - e.clientY : e.clientY > hr.bottom ? e.clientY - hr.bottom : 0;
      const dist = Math.hypot(dx, dy);
      if (distY > TAB_DETACH_DRAG_PX || dist > TAB_DETACH_DRAG_PX + 12) {
        const stageBox = stage.getBoundingClientRect();
        const detached = detachTab(drag.winId, drag.tabKey, {
          left: e.clientX - stageBox.left - 110,
          top: e.clientY - stageBox.top - 18,
        });
        if (!detached) {
          drag = null;
          return;
        }
        const newEl = getWindowEl(detached.id);
        drag = {
          mode: "drag",
          winId: detached.id,
          dir: "",
          startX: e.clientX,
          startY: e.clientY,
          startRect: { ...detached.rect },
          pointerId: e.pointerId,
          dockTargetId: null,
          moved: true,
        };
        document.body.classList.add("drawerDragging");
        newEl?.classList.add("interacting");
      }
      return;
    }

    const win = getWindowById(drag.winId);
    if (!win) {
      drag = null;
      return;
    }
    if (Math.abs(dx) > 2 || Math.abs(dy) > 2) drag.moved = true;
    if (drag.mode === "drag") {
      win.rect = clampDrawerRect(
        {
          left: drag.startRect.left + dx,
          top: drag.startRect.top + dy,
          width: drag.startRect.width,
          height: drag.startRect.height,
        },
        stageW,
        stageH,
      );
      win.customRect = true;
      applyWindowGeometry(win);
      drag.dockTargetId = findDockTargetWindow(win.id, e.clientX, e.clientY);
      setDockTargetHighlight(win.id, drag.dockTargetId);
    } else if (drag.mode === "resize") {
      win.rect = resizeDrawerRect(drag.startRect, drag.dir, dx, dy, stageW, stageH);
      win.customRect = true;
      applyWindowGeometry(win);
    }
  }

  function end() {
    if (!drag) return;
    const st = drag;
    drag = null;
    document.body.classList.remove("drawerDragging", "drawerResizing");
    setDockTargetHighlight(null, null);
    const el = getWindowEl(st.winId);
    el?.classList.remove("interacting");
    if (st.mode === "tab-pending") return;

    if (st.mode === "drag" && st.dockTargetId) {
      mergeWindows(st.winId, st.dockTargetId);
      return;
    }
    const win = getWindowById(st.winId);
    if (win && st.moved && win.rect) {
      win.customRect = true;
      savedPanelRects[win.activeTab] = { ...win.rect };
      saveWindowPrefs();
      syncDrawerGlobals();
      updateWindowHead(win);
    }
  }

  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", end);
  window.addEventListener("pointercancel", end);

  // Delegated Pathing swap/synergy/weapon-set hover preview on passive tree canvas
  layer.addEventListener("pointerover", (e) => {
    const winEl = e.target.closest(".floatWin");
    if (!winEl || winEl.dataset.activeTab !== "Optimize") return;
    if (
      previewSwapIdx >= 0 ||
      (typeof previewSynergyIdx !== "undefined" && previewSynergyIdx >= 0) ||
      (typeof previewWsSplitIdx !== "undefined" && previewWsSplitIdx >= 0)
    ) {
      return;
    }
    const card = e.target.closest(".swapCard[data-swap-idx]");
    if (card) {
      const swap = swapChoices[Number(card.dataset.swapIdx)];
      if (swap && typeof setSwapPreview === "function")
        setSwapPreview(swap.cut, swap.add, false);
      return;
    }
    const syn = e.target.closest(".synRow[data-syn-idx]");
    if (syn && typeof synergyChoices !== "undefined") {
      const pkg = synergyChoices[Number(syn.dataset.synIdx)];
      if (pkg && typeof setSwapPreview === "function")
        setSwapPreview(pkg.removedNodes || [], pkg.addedNodes || [], false);
      return;
    }
    const wsRow = e.target.closest(".wsPlanRow[data-ws-plan]");
    if (wsRow && typeof wsSplitChoices !== "undefined") {
      const plan = wsSplitChoices[Number(wsRow.dataset.wsPlan)];
      if (plan && typeof setWeaponSetPreview === "function")
        setWeaponSetPreview(plan.preview?.set1Ids || [], plan.preview?.set2Ids || [], false);
    }
  });
  layer.addEventListener("pointerout", (e) => {
    const fromWin = e.target.closest(".floatWin");
    if (!fromWin || fromWin.dataset.activeTab !== "Optimize") return;
    const toWin = e.relatedTarget?.closest?.(".floatWin");
    if (toWin === fromWin) return;
    if (
      previewSwapIdx < 0 &&
      (typeof previewSynergyIdx === "undefined" || previewSynergyIdx < 0) &&
      (typeof previewWsSplitIdx === "undefined" || previewWsSplitIdx < 0) &&
      typeof clearSwapPreview === "function"
    ) {
      clearSwapPreview();
    }
  });

  if (typeof ResizeObserver !== "undefined") {
    new ResizeObserver(() => {
      if (overlayWindows.length && page === "Tree") {
        applyAllWindowGeometries();
      }
    }).observe(stage);
  }
}

let gemTipTarget = null;
let gemTipCurvesRequested = false;
let gemTipHideTimer = null;

function hideGemTooltip() {
  clearTimeout(gemTipHideTimer);
  gemTipHideTimer = null;
  gemTipTarget = null;
  const el = typeof $ === "function" ? $("#gemTip") : document.getElementById("gemTip");
  if (el) {
    el.hidden = true;
    el.innerHTML = "";
  }
  if (typeof AtlasGemTags !== "undefined" && typeof AtlasGemTags.hideTagCard === "function") {
    AtlasGemTags.hideTagCard();
  }
}

function scheduleHideGemTooltip(delayMs = 130) {
  clearTimeout(gemTipHideTimer);
  gemTipHideTimer = setTimeout(() => {
    hideGemTooltip();
  }, delayMs);
}

function positionGemTooltip(target, clientX = null, clientY = null) {
  const el = typeof $ === "function" ? $("#gemTip") : document.getElementById("gemTip");
  if (!el || el.hidden || !target) return;
  const pad = 12;
  const gap = 10;
  const vw = window.innerWidth || 1280;
  const vh = window.innerHeight || 800;
  const tr = target.getBoundingClientRect();
  const er = el.getBoundingClientRect();
  const tw = er.width || 340;
  const th = er.height || 180;

  // Prefer anchoring cleanly outside an enclosing floating window so the tooltip never obscures row text
  const floatWin = target.closest?.(".floatWin");
  const wr = floatWin ? floatWin.getBoundingClientRect() : null;
  let x;
  let y = tr.top - 10;
  if (wr) {
    if (wr.left - gap - tw >= pad) {
      x = wr.left - gap - tw;
    } else if (wr.right + gap + tw + pad <= vw) {
      x = wr.right + gap;
    } else {
      x = tr.left;
      y = tr.bottom + gap;
      if (y + th + pad > vh && tr.top - gap - th >= pad) {
        y = tr.top - gap - th;
      }
    }
  } else {
    x = tr.right + gap;
    if (x + tw + pad > vw) {
      if (tr.left - gap - tw >= pad) {
        x = tr.left - gap - tw;
      } else {
        x = clientX != null ? clientX + 16 : tr.left;
        y = tr.bottom + gap;
        if (y + th + pad > vh && tr.top - gap - th >= pad) {
          y = tr.top - gap - th;
        }
      }
    }
  }
  x = Math.max(pad, Math.min(vw - tw - pad, x));
  y = Math.max(pad, Math.min(vh - th - pad, y));
  el.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
}

function initGemTooltip() {
  const el = typeof $ === "function" ? $("#gemTip") : document.getElementById("gemTip");
  if (!el) return;

  const showFor = (target, clientX = null, clientY = null) => {
    if (!target || typeof resolveGemTooltipData !== "function" || typeof renderGemTooltipHtml !== "function") {
      return;
    }
    const name = target.dataset.gemTip;
    const kind = target.dataset.gemKind || "";
    if (!name) return;
    clearTimeout(gemTipHideTimer);
    gemTipTarget = target;
    const data = resolveGemTooltipData(name, kind);
    if (!data) {
      hideGemTooltip();
      return;
    }
    el.innerHTML = renderGemTooltipHtml(data);
    el.hidden = false;
    positionGemTooltip(target, clientX, clientY);

    // Lazily load full datamined gem-curves.json on first hover and refresh in-place
    if (
      !data.hasCurve &&
      !gemTipCurvesRequested &&
      typeof AtlasEngine !== "undefined" &&
      AtlasEngine.hasExtraData &&
      !AtlasEngine.hasExtraData(["gemCurves"]) &&
      AtlasEngine.ensureExtraData
    ) {
      gemTipCurvesRequested = true;
      AtlasEngine.ensureExtraData(["gemCurves"])
        .then(() => {
          if (gemTipTarget === target && !el.hidden) {
            const refreshed = resolveGemTooltipData(name, kind);
            if (refreshed) {
              el.innerHTML = renderGemTooltipHtml(refreshed);
              positionGemTooltip(target, clientX, clientY);
            }
          }
        })
        .catch(() => {
          gemTipCurvesRequested = false;
        });
    }
  };

  document.addEventListener("mouseover", (e) => {
    if (
      e.target?.closest?.("#gemTip") ||
      e.target?.closest?.("#eaTagCard") ||
      e.target?.closest?.("#tagTipStack")
    ) {
      clearTimeout(gemTipHideTimer);
      return;
    }
    const target = e.target?.closest?.("[data-gem-tip]");
    if (!target) return;
    if (target === gemTipTarget && !el.hidden) {
      clearTimeout(gemTipHideTimer);
      return;
    }
    showFor(target, e.clientX, e.clientY);
  });

  document.addEventListener("mouseout", (e) => {
    if (!gemTipTarget) return;
    const rel = e.relatedTarget;
    if (
      rel?.closest?.("#gemTip") ||
      rel?.closest?.("#eaTagCard") ||
      rel?.closest?.("#tagTipStack")
    ) {
      clearTimeout(gemTipHideTimer);
      return;
    }
    const next = rel?.closest?.("[data-gem-tip]");
    if (next === gemTipTarget) return;
    if (next) {
      showFor(next, e.clientX, e.clientY);
      return;
    }
    scheduleHideGemTooltip(130);
  });

  document.addEventListener("scroll", (e) => {
    if (
      gemTipTarget &&
      !e.target?.closest?.("#gemTip") &&
      !e.target?.closest?.("#eaTagCard") &&
      !e.target?.closest?.("#tagTipStack")
    ) {
      hideGemTooltip();
    }
  }, true);

  document.addEventListener("mousedown", (e) => {
    if (
      gemTipTarget &&
      !e.target?.closest?.("#gemTip") &&
      !e.target?.closest?.("#eaTagCard") &&
      !e.target?.closest?.("#tagTipStack")
    ) {
      hideGemTooltip();
    }
  }, true);

  window.addEventListener("blur", hideGemTooltip);

  // Hook standalone AtlasGemTags filter & passive highlight callbacks
  window.onAtlasGemTagFilter = (tagId) => {
    const clean = String(tagId || "").trim().toLowerCase();
    if (!clean) return;
    hideGemTooltip();
    if (typeof skillsTagFilter !== "undefined") {
      skillsTagFilter = skillsTagFilter === clean ? "" : clean;
    }
    if (typeof skillsUI !== "undefined") skillsUI.tab = "gems";
    const visible =
      typeof isPanelVisible === "function"
        ? isPanelVisible("Skills")
        : page === "Skills";
    if (visible) {
      skills();
    } else if (page === "Tree" && typeof openOverlay === "function") {
      openOverlay("Skills");
    } else {
      go("Skills");
    }
  };

  window.onAtlasTagHighlightPassives = (tagId) => {
    const clean = String(tagId || "").trim().toLowerCase();
    if (!clean) return;
    hideGemTooltip();
    if (typeof highlightTagOnTree === "function") {
      if (page !== "Tree") go("Tree");
      highlightTagOnTree(clean, { panToFirst: false });
      return;
    }
    const meta =
      typeof AtlasGemTags !== "undefined" && AtlasGemTags.getTagMeta
        ? AtlasGemTags.getTagMeta(clean)
        : null;
    const queryText = meta?.label || clean.replace(/_/g, " ");
    if (page !== "Tree") {
      go("Tree");
    }
    const findInput = $("#find input");
    if (findInput) {
      findInput.value = queryText;
      if (typeof lookup === "function") lookup();
      else findInput.dispatchEvent(new Event("input", { bubbles: true }));
    }
    if (typeof showToast === "function") {
      showToast(`Highlighted passives for ${queryText}`, false);
    }
  };
}

// =========================================================================
// PoE 2 In-Game Nested Keyword & Tag Definition Card System (AtlasTagUI)
// =========================================================================
let tagTipStackState = [];
let tagTipLocked = false;
let tagTipCloseTimer = null;

function clearTagCloseTimer() {
  if (tagTipCloseTimer) {
    clearTimeout(tagTipCloseTimer);
    tagTipCloseTimer = null;
  }
}

function renderTagDefinitionCardHtml(tagId, depth, openIdsSet) {
  if (typeof AtlasTags === "undefined" || !AtlasTags.isReady || !AtlasTags.isReady()) return "";
  const entry = AtlasTags.getTag(tagId);
  if (!entry) return "";
  const links = AtlasTags.getTagLinks(entry.id, typeof B !== "undefined" ? B : null);
  const exclude = new Set(openIdsSet || []);
  exclude.add(entry.id);
  const defHtml = AtlasTags.renderAnnotatedStatLine(entry.definition, {
    excludeTagIds: exclude,
  });
  const scalesHtml =
    Array.isArray(entry.scalesWith) && entry.scalesWith.length
      ? `<div class="ea-tag-scales"><span>Scales with</span>${esc(entry.scalesWith.slice(0, 4).join(" · "))}</div>`
      : "";
  const pTot = links?.passives?.total ?? 0;
  const pAlloc = links?.passives?.allocated ?? 0;
  const sTot = links?.skills?.total ?? 0;
  const sBuild = links?.skills?.inBuild ?? 0;
  const supTot = links?.supports?.total ?? 0;
  const supBuild = links?.supports?.inBuild ?? 0;
  const uTot = links?.uniques?.total ?? 0;
  const uEq = links?.uniques?.equipped ?? 0;
  const gearTagCounts =
    typeof AtlasGearTags !== "undefined" && AtlasGearTags.isReady && AtlasGearTags.isReady()
      ? AtlasGearTags.findGearByTag(entry.id)?.counts || null
      : null;
  const afTot = gearTagCounts?.affixes ?? 0;
  const rkTot = gearTagCounts?.runes ?? 0;

  const covInfo = AtlasTags.getTagCoverage ? AtlasTags.getTagCoverage(entry.id) : null;
  const covHtml = covInfo
    ? `<span class="ea-tag-cov" data-cov="${esc(covInfo.coverage)}" title="${esc(covInfo.description)}">${esc(covInfo.label)}</span>`
    : "";
  const roleCounts = AtlasTags.getTagRoleCounts ? AtlasTags.getTagRoleCounts(entry.id) : null;
  const roleParts = [];
  if (roleCounts) {
    if (roleCounts.enabler > 0) roleParts.push(`<span class="ea-role-pill" data-role="enabler"><b>${roleCounts.enabler}</b> Enablers</span>`);
    if (roleCounts.scaler > 0) roleParts.push(`<span class="ea-role-pill" data-role="scaler"><b>${roleCounts.scaler}</b> Scalers</span>`);
    if (roleCounts.payoff > 0) roleParts.push(`<span class="ea-role-pill" data-role="payoff"><b>${roleCounts.payoff}</b> Payoffs</span>`);
    if (roleCounts.defense > 0) roleParts.push(`<span class="ea-role-pill" data-role="defense"><b>${roleCounts.defense}</b> Defense</span>`);
  }
  const rolesHtml =
    roleParts.length >= 2 || (roleCounts && (roleCounts.enabler > 0 || roleCounts.payoff > 0))
      ? `<div class="ea-tag-roles" aria-label="Directional tag graph roles">${roleParts.join("")}</div>`
      : "";

  return (
    `<div class="ea-tag-head">` +
    `<div class="ea-tag-title-row">` +
    `<span class="ea-tag-title">${esc(entry.label)}</span>` +
    `<span class="ea-tag-cat" data-cat="${esc(entry.category.toLowerCase())}">${esc(entry.category)}</span>` +
    covHtml +
    `</div>` +
    `<button type="button" class="ea-tag-close" data-tag-action="closeCard" data-depth="${depth}" aria-label="Close ${esc(entry.label)} definition">×</button>` +
    `</div>` +
    `<p class="ea-tag-def">${defHtml}</p>` +
    scalesHtml +
    rolesHtml +
    `<div class="ea-tag-links">` +
    `<div class="ea-tag-counts">` +
    `<button type="button" class="ea-link-chip" data-tag-action="highlight" data-tag-id="${esc(entry.id)}" title="Highlight ${pTot} matching passive nodes on tree"><b>${pTot}</b> Passives${pAlloc ? `<em> (${pAlloc})</em>` : ""}</button>` +
    `<button type="button" class="ea-link-chip" data-tag-action="jumpSkills" data-tag-id="${esc(entry.id)}" title="Browse ${sTot} matching active skills"><b>${sTot}</b> Skills${sBuild ? `<em> (${sBuild})</em>` : ""}</button>` +
    `<button type="button" class="ea-link-chip" data-tag-action="jumpSupports" data-tag-id="${esc(entry.id)}" title="Browse ${supTot} matching support gems"><b>${supTot}</b> Supports${supBuild ? `<em> (${supBuild})</em>` : ""}</button>` +
    `<button type="button" class="ea-link-chip" data-tag-action="jumpUniques" data-tag-id="${esc(entry.id)}" title="Browse ${uTot} matching unique items"><b>${uTot}</b> Uniques${uEq ? `<em> (${uEq})</em>` : ""}</button>` +
    (afTot > 0
      ? `<button type="button" class="ea-link-chip" data-tag-action="filterGearRare" data-tag-id="${esc(entry.id)}" title="Browse ${afTot} matching rare affix families"><b>${afTot}</b> Affixes</button>`
      : "") +
    (rkTot > 0
      ? `<button type="button" class="ea-link-chip" data-tag-action="filterGearRare" data-tag-id="${esc(entry.id)}" title="Browse ${rkTot} matching runes &amp; soul cores"><b>${rkTot}</b> Runes</button>`
      : "") +
    `</div>` +
    `<div class="ea-tag-actions">` +
    `<button type="button" class="ea-hl-btn" data-tag-action="highlight" data-tag-id="${esc(entry.id)}">✦ Highlight on tree</button>` +
    `<button type="button" class="ea-jump-btn" data-tag-action="filterGear" data-tag-id="${esc(entry.id)}" title="Filter Gear by ${esc(entry.label)}">Filter Gear</button>` +
    `<button type="button" class="ea-jump-btn" data-tag-action="jumpSkills" data-tag-id="${esc(entry.id)}">Gems</button>` +
    `<button type="button" class="ea-jump-btn" data-tag-action="jumpUniques" data-tag-id="${esc(entry.id)}">Uniques</button>` +
    `</div>` +
    (depth < 2 ? `<div class="ea-tag-subhint">Hover underlined terms above to inspect deeper</div>` : "") +
    `</div>`
  );
}

function positionTagCard(cardEl, anchorEl, depth) {
  if (!cardEl || !anchorEl) return;
  const pad = 12;
  const gap = 10;
  const vw = window.innerWidth || 1280;
  const vh = window.innerHeight || 800;
  const cw = cardEl.offsetWidth || 318;
  const ch = cardEl.offsetHeight || 210;

  // Anchor outside the enclosing tooltip/card/sidebar/floating window so we never obscure the text being read
  const container =
    anchorEl.closest?.(".ea-tag-card") ||
    anchorEl.closest?.("#hover") ||
    anchorEl.closest?.("#gemTip") ||
    anchorEl.closest?.("#tip") ||
    anchorEl.closest?.("#rankPopover") ||
    anchorEl.closest?.("#sidebar") ||
    anchorEl.closest?.(".floatWin") ||
    anchorEl;
  const cr = container.getBoundingClientRect();
  const ar = anchorEl.getBoundingClientRect();

  let x;
  let y = Math.min(ar.top - 10, cr.top + depth * 12);

  // If anchored inside #gemTip and an open floating window sits to its right, prefer docking left of #gemTip
  const openFloatWin = container.id === "gemTip" ? document.querySelector(".floatWin") : null;
  const fwr = openFloatWin ? openFloatWin.getBoundingClientRect() : null;
  const rightHitsWin = Boolean(fwr && cr.right + gap + cw > fwr.left - 4);

  // Prefer right of container (unless hitting a floatWin); flip left if right overflows; fallback below/above if both tight
  if (!rightHitsWin && cr.right + gap + cw + pad <= vw) {
    x = cr.right + gap;
  } else if (cr.left - gap - cw >= pad) {
    x = cr.left - gap - cw;
  } else {
    x = Math.max(pad, Math.min(vw - cw - pad, cr.left + 16 * (depth + 1)));
    if (cr.bottom + gap + ch + pad <= vh) {
      y = cr.bottom + gap;
    } else if (cr.top - gap - ch >= pad) {
      y = cr.top - gap - ch;
    }
  }

  // Clamp strictly inside viewport
  x = Math.max(pad, Math.min(vw - cw - pad, x));
  y = Math.max(64, Math.min(vh - ch - pad, y));

  cardEl.style.left = Math.round(x) + "px";
  cardEl.style.top = Math.round(y) + "px";
  cardEl.style.zIndex = String(96 + depth * 2);
}

function syncActiveKeywordHighlight() {
  document.querySelectorAll(".ea-kw.is-active, .ea-tag-pill.is-active").forEach((el) => {
    el.classList.remove("is-active");
  });
  for (const item of tagTipStackState) {
    if (item.anchorEl && item.anchorEl.isConnected) {
      item.anchorEl.classList.add("is-active");
    }
  }
}

function closeTagCardsFromDepth(minDepth = 0) {
  const stackEl = $("#tagTipStack");
  const keep = [];
  for (const item of tagTipStackState) {
    if (item.depth >= minDepth) {
      item.cardEl?.remove();
    } else {
      keep.push(item);
    }
  }
  tagTipStackState = keep;
  if (tagTipStackState.length === 0) {
    tagTipLocked = false;
    if (stackEl) stackEl.hidden = true;
  }
  syncActiveKeywordHighlight();
}

function closeAllTagCards(force = true) {
  clearTagCloseTimer();
  if (!force && tagTipLocked) return false;
  tagTipLocked = false;
  closeTagCardsFromDepth(0);
  return true;
}

function openTagCard(tagIdOrAlias, anchorEl, depth = 0, opts = {}) {
  if (typeof AtlasTags === "undefined" || !AtlasTags.isReady || !AtlasTags.isReady()) return null;
  const entry = AtlasTags.getTag(tagIdOrAlias);
  if (!entry) return null;
  const stackEl = $("#tagTipStack");
  if (!stackEl) return null;

  const clampedDepth = Math.max(0, Math.min(2, Number(depth) || 0));
  clearTagCloseTimer();

  const existing = tagTipStackState.find((x) => x.depth === clampedDepth);
  if (existing && existing.tagId === entry.id && existing.anchorEl === anchorEl) {
    if (opts.lock) tagTipLocked = true;
    closeTagCardsFromDepth(clampedDepth + 1);
    return existing.cardEl;
  }

  closeTagCardsFromDepth(clampedDepth);

  const openIds = new Set(tagTipStackState.map((x) => x.tagId));
  const html = renderTagDefinitionCardHtml(entry.id, clampedDepth, openIds);
  if (!html) return null;

  const cardEl = document.createElement("div");
  cardEl.className = "ea-tag-card";
  cardEl.dataset.depth = String(clampedDepth);
  cardEl.dataset.tagId = entry.id;
  cardEl.setAttribute("role", "dialog");
  cardEl.setAttribute("aria-label", `${entry.label} definition`);
  cardEl.innerHTML = html;

  stackEl.hidden = false;
  stackEl.appendChild(cardEl);
  positionTagCard(cardEl, anchorEl, clampedDepth);

  tagTipStackState.push({
    depth: clampedDepth,
    tagId: entry.id,
    anchorEl,
    cardEl,
  });
  if (opts.lock) tagTipLocked = true;
  syncActiveKeywordHighlight();
  return cardEl;
}

function scheduleTagCardClose(minDepth = 0, delayMs = 200) {
  if (tagTipLocked) return;
  clearTagCloseTimer();
  tagTipCloseTimer = setTimeout(() => {
    tagTipCloseTimer = null;
    if (!tagTipLocked) closeTagCardsFromDepth(minDepth);
  }, delayMs);
}

function jumpToLibraryForTag(tagId, mode) {
  if (typeof AtlasTags === "undefined" || !AtlasTags.isReady || !AtlasTags.isReady()) return;
  const entry = AtlasTags.getTag(tagId);
  if (!entry) return;
  closeAllTagCards(true);
  if (typeof unpinHoverTooltip === "function") unpinHoverTooltip(true);
  if (typeof catalog !== "undefined") {
    catalog = mode === "uniques" ? "Uniques" : "Gems";
  }
  if (typeof term !== "undefined") {
    term = entry.label;
    libraryTag = { id: entry.id, kind: mode };
  }
  if (typeof category !== "undefined") {
    category = mode === "supports" ? "Support" : "All";
  }
  if (typeof limit !== "undefined") {
    limit = 45;
  }
  if (typeof openOverlay === "function") {
    openOverlay("Library", { resetScroll: true });
  } else if (typeof go === "function") {
    go("Library");
  }
}

window.AtlasTagUI = {
  open: openTagCard,
  closeAll: closeAllTagCards,
  closeFromDepth: closeTagCardsFromDepth,
  isOpen: () => tagTipStackState.length > 0,
  isLocked: () => tagTipLocked,
  getStack: () => tagTipStackState.map((x) => ({ depth: x.depth, tagId: x.tagId })),
  lock: () => {
    tagTipLocked = true;
  },
  unlock: () => {
    tagTipLocked = false;
  },
};

function initTagTooltipSystem() {
  const stackEl = $("#tagTipStack");
  if (!stackEl) return;

  const stopCanvasBubble = (el) => {
    if (!el) return;
    for (const ev of ["pointerdown", "wheel"]) {
      el.addEventListener(ev, (e) => e.stopPropagation());
    }
  };
  stopCanvasBubble(stackEl);
  stopCanvasBubble($("#hover"));

  // Hold Alt to pin the passive hover tooltip in place (PoE 2 ALT INSPECT!)
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Alt") return;
    if ($("dialog")?.open) return;
    if (/INPUT|TEXTAREA|SELECT/.test(e.target?.tagName || "")) return;
    const h = $("#hover");
    if (h && !h.hidden && typeof pinHoverTooltip === "function") {
      pinHoverTooltip("alt");
    }
  });

  const releaseAltInspect = (blur = false) => {
    if (hoverClickPinned || tagTipLocked) return;
    if (blur || !pointerOnCanvas) unpinHoverTooltip(true);
    else if (hoverAltPinned) unpinHoverTooltip(false);
  };
  document.addEventListener("keyup", (e) => {
    if (e.key === "Alt") releaseAltInspect();
  });
  window.addEventListener("blur", () => releaseAltInspect(true));

  // Hovering any underlined .ea-kw or .ea-tag-pill pops open the nested Tag Definition Card
  document.addEventListener("pointerover", (e) => {
    const kw = e.target?.closest?.(".ea-kw[data-tag], .ea-tag-pill[data-tag]");
    if (kw) {
      const inHover = kw.closest("#hover");
      if (inHover && !inHover.classList.contains("is-pinned")) return;
      const parentCard = kw.closest(".ea-tag-card");
      const nextDepth = parentCard ? Number(parentCard.dataset.depth || 0) + 1 : 0;
      if (nextDepth > 2) return;
      const tagId = kw.dataset.tag;
      if (tagId) openTagCard(tagId, kw, nextDepth);
      return;
    }
    const overCard = e.target?.closest?.(".ea-tag-card");
    if (overCard) {
      clearTagCloseTimer();
      return;
    }
    const overPinnedHover = e.target?.closest?.("#hover.is-pinned");
    if (overPinnedHover) {
      clearTagCloseTimer();
    }
  });

  document.addEventListener("pointerout", (e) => {
    if (tagTipLocked || tagTipStackState.length === 0) return;
    const leavingRelevant = e.target?.closest?.(".ea-kw[data-tag], .ea-tag-pill[data-tag], .ea-tag-card");
    if (!leavingRelevant) return;
    const nextEl = e.relatedTarget;
    if (nextEl?.closest?.(".ea-tag-card")) {
      const cardDepth = Number(nextEl.closest(".ea-tag-card").dataset.depth || 0);
      if (tagTipStackState.length > cardDepth + 1) {
        scheduleTagCardClose(cardDepth + 1, 220);
      }
      return;
    }
    if (nextEl?.closest?.(".ea-kw[data-tag], .ea-tag-pill[data-tag]")) return;
    if (nextEl?.closest?.("#hover.is-pinned") && leavingRelevant.closest?.("#hover.is-pinned")) {
      scheduleTagCardClose(0, 220);
      return;
    }
    scheduleTagCardClose(0, 200);
  });

  // Click interactions on tag cards and keywords (lock open, highlight on tree, jump to Gems/Uniques)
  document.addEventListener("click", (e) => {
    const actBtn = e.target?.closest?.("[data-tag-action]");
    if (actBtn) {
      e.preventDefault();
      e.stopPropagation();
      const action = actBtn.dataset.tagAction;
      const tagId = actBtn.dataset.tagId || "";
      if (action === "closeCard") {
        const d = Number(actBtn.dataset.depth || 0);
        closeTagCardsFromDepth(d);
      } else if (action === "highlight" && tagId) {
        closeAllTagCards(true);
        if (typeof unpinHoverTooltip === "function") unpinHoverTooltip(true);
        if (typeof highlightTagOnTree === "function") {
          highlightTagOnTree(tagId, { panToFirst: false });
        }
      } else if (action === "filterGear" && tagId) {
        closeAllTagCards(true);
        if (typeof unpinHoverTooltip === "function") unpinHoverTooltip(true);
        if (typeof gearTagFilter !== "undefined") gearTagFilter = tagId;
        if (gearTab !== "Unique ideas" && gearTab !== "Rare targets") {
          gearTab = "Unique ideas";
        }
        gearUniqueLimit = 30;
        if (!isPanelVisible("Gear")) go("Gear");
        else gear();
      } else if (action === "filterGearRare" && tagId) {
        closeAllTagCards(true);
        if (typeof unpinHoverTooltip === "function") unpinHoverTooltip(true);
        if (typeof gearTagFilter !== "undefined") gearTagFilter = tagId;
        gearTab = "Rare targets";
        gearUniqueLimit = 30;
        if (!isPanelVisible("Gear")) go("Gear");
        else gear();
      } else if (action === "jumpSkills" && tagId) {
        jumpToLibraryForTag(tagId, "skills");
      } else if (action === "jumpSupports" && tagId) {
        jumpToLibraryForTag(tagId, "supports");
      } else if (action === "jumpUniques" && tagId) {
        jumpToLibraryForTag(tagId, "uniques");
      }
      return;
    }

    const kw = e.target?.closest?.(".ea-kw[data-tag], .ea-tag-pill[data-tag]");
    if (kw) {
      const navBtn = kw.closest("button[data-a]");
      if (navBtn && !kw.classList.contains("ea-tag-pill")) return;
      e.preventDefault();
      e.stopPropagation();
      const parentCard = kw.closest(".ea-tag-card");
      const nextDepth = parentCard ? Number(parentCard.dataset.depth || 0) + 1 : 0;
      const tagId = kw.dataset.tag;
      if (tagId) {
        if (kw.closest("#hover") && typeof pinHoverTooltip === "function") {
          pinHoverTooltip("click");
        }
        openTagCard(tagId, kw, Math.min(2, nextDepth), { lock: true });
      }
      return;
    }

    if (
      (tagTipStackState.length > 0 || (typeof isHoverPinned === "function" && isHoverPinned())) &&
      !e.target?.closest?.("#tagTipStack") &&
      !e.target?.closest?.("#hover")
    ) {
      closeAllTagCards(true);
      if (typeof unpinHoverTooltip === "function") unpinHoverTooltip(true);
    }
  });
}

function host(panelKey = activeRenderPanel) {
  if (page !== "Tree") return $("#page");
  const win =
    (panelKey && overlayWindows.find((w) => w.activeTab === panelKey)) ||
    getFocusedWindow();
  if (win) {
    const body = getWindowBodyEl(win.id);
    if (body) return body;
  }
  return $("#drawerBody") || $("#page");
}
function content(title, sub, body) {
  const isOverlay = page === "Tree" && overlayWindows.length > 0;
  host().innerHTML = isOverlay
    ? body
    : "<h1>" + title + "</h1><p>" + sub + "</p>" + body;
}
function showToast(msg, withUndo = false, externalSync = false, adjustRotation = false) {
  const el = $("#toast");
  if (!el) return;
  clearTimeout(toastTimer);
  el.hidden = false;
  el.classList.toggle("externalSync", externalSync);
  el.innerHTML =
    "<span>" +
    esc(msg) +
    "</span>" +
    (adjustRotation ? btn("Adjust Rotation", "adjustRotation", "", "mini gold") : "") +
    (withUndo && past.length ? btn("Undo", "undo", "", "mini gold") : "") +
    btn("×", "hideToast", "", "mini");
  toastTimer = setTimeout(() => {
    el.hidden = true;
  }, 7500);
}
function hideToast() {
  clearTimeout(toastTimer);
  const el = $("#toast");
  if (el) el.hidden = true;
}

function renderShareBanner() {
  const el = $("#shareBanner");
  if (!el) return;
  if (!sharedPreview) {
    el.hidden = true;
    el.innerHTML = "";
    return;
  }
  const name = sharedPreview.name || B?.name || "Shared Build";
  el.hidden = false;
  el.innerHTML =
    `<div class="sbInfo">` +
    `<span class="sbTag">SHARED</span>` +
    `<span class="sbText">Loaded shared build: <b>${esc(name)}</b> · Save to My Builds</span>` +
    `</div>` +
    `<div class="sbActions">` +
    `<button type="button" class="sbSave gold" data-a="saveSharedBuild">Save</button>` +
    `<button type="button" class="sbDismiss" data-a="dismissSharedBuild">Dismiss</button>` +
    `</div>`;
}

function editResistPenalty() {
  const ps = BuildEval.getPlaystyle(B);
  modal("Elemental resistance penalty",
    `<form id="resistForm">
      <label>Penalty (%)<input id="resistInput" type="number" min="-60" max="0" required value="${ps.resistPenalty ?? ""}"></label>
      <p>Auto uses an explicit PoB penalty when available, otherwise your character level.</p>
      <button class="gold" type="submit">Apply</button>
      <button type="button" id="resistAuto">Auto</button>
    </form>`);
  const save = value => {
    closeModal();
    change(() => {
      B.playstyle = BuildEval.normalizePlaystyle({ ...ps, resistPenalty: value }, B);
      BuildEval.invalidateCache();
      invalidatePowerMap();
      invalidateGearDeltaCache();
    });
  };
  $("#resistForm").onsubmit = e => {
    e.preventDefault();
    save($("#resistInput").valueAsNumber);
  };
  $("#resistAuto").onclick = () => save(null);
  $("#resistInput").focus();
}

function editEnemyLevel() {
  const ps = BuildEval.getPlaystyle(B);
  const target = BuildEval.attackTarget(B, ps);
  const profile = ps.target;
  modal("Enemy level · " + target.label,
    `<form id="enemyLevelForm">
      <p>Currently Lv ${target.enemyLevel} · ${target.evasion} base Evasion · ${target.distance / 10} m</p>
      <label>Enemy level (1–85)<input id="enemyLevelInput" type="number" required min="1" max="85" value="${target.enemyLevel}"></label>
      <p>Apply uses standard Evasion for this level. Auto follows your character up to level 85. Other profiles keep their own settings.</p>
      <button class="gold" type="submit">Apply</button>
      <button type="button" id="enemyLevelAuto">Auto · Lv ${target.automatic}</button>
      ${target.hasImport ? '<button type="button" id="enemyLevelImport">Use PoB settings</button>' : ""}
    </form>`);
  const save = level => {
    closeModal();
    change(() => {
      ps.enemyLevels = { ...ps.enemyLevels, [profile]: level };
      B.playstyle = BuildEval.normalizePlaystyle(ps, B);
      BuildEval.invalidateCache();
      invalidatePowerMap();
      invalidateGearDeltaCache();
    });
  };
  $("#enemyLevelForm").onsubmit = e => {
    e.preventDefault();
    save($("#enemyLevelInput").valueAsNumber);
  };
  $("#enemyLevelAuto").onclick = () => save("auto");
  if ($("#enemyLevelImport")) $("#enemyLevelImport").onclick = () => save(null);
  $("#enemyLevelInput").select();
}

function updateContextPin(key, value) {
  change(() => {
    const ps = BuildEval.getPlaystyle(B, { set: statsUI.set });
    B.playstyle = key ? BuildEval.pinContext(ps, key, value) : BuildEval.resetContext(ps);
    BuildEval.invalidateCache();
    invalidatePowerMap();
    invalidateGearDeltaCache();
    cached = null;
  });
}

function setRageMode(mode, value) {
  if (!["auto", "cap", "manual"].includes(mode)) return;
  change(() => {
    const ps = BuildEval.getPlaystyle(B);
    ps.rageMode = mode;
    if (ps.pinnedStates) delete ps.pinnedStates.rage;
    if (value != null) ps.states.rage = value;
    ps.manualOverrides.rage = mode === "manual";
    B.playstyle = BuildEval.normalizePlaystyle(ps, B);
    BuildEval.invalidateCache();
    invalidatePowerMap();
    invalidateGearDeltaCache();
  });
}

async function copyTextToClipboard(text) {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {}
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    ta.style.pointerEvents = "none";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return Boolean(ok);
  } catch {
    return false;
  }
}

async function copyShareLinkForBuild(build, triggerEl) {
  if (!build || typeof AtlasCloudSync === "undefined" || !AtlasCloudSync.buildShareUrl) {
    showToast("Share links are unavailable in this environment.", false);
    return;
  }
  try {
    const url = await AtlasCloudSync.buildShareUrl(build);
    await copyTextToClipboard(url);
    const shareInput = $("#shareLinkInput");
    if (shareInput && build === B) shareInput.value = url;
    if (triggerEl) {
      const orig = triggerEl.dataset.origLabel || triggerEl.textContent;
      triggerEl.dataset.origLabel = orig;
      triggerEl.textContent = "Link copied!";
      triggerEl.classList.add("copied");
      clearTimeout(triggerEl._copyTimer);
      triggerEl._copyTimer = setTimeout(() => {
        triggerEl.textContent = triggerEl.dataset.origLabel || orig;
        triggerEl.classList.remove("copied");
      }, 1800);
    }
    showToast("Link copied!", false);
  } catch (err) {
    showToast(err?.message || "Could not create share link.", false);
  }
}

function clearUrlBuildHash() {
  try {
    if (typeof history !== "undefined" && history.replaceState && location.hash.startsWith("#build=")) {
      history.replaceState(null, "", location.pathname + location.search);
    }
  } catch {}
}

async function handleShareHash(rawHash) {
  if (typeof AtlasCloudSync === "undefined" || !AtlasCloudSync.decodeBuildFromHash) return false;
  const hashStr = String(rawHash || "");
  if (!hashStr.startsWith("#build=")) return false;
  const decoded = await AtlasCloudSync.decodeBuildFromHash(hashStr);
  if (!decoded) {
    showToast("Could not read shared build link — kept your saved build.", false);
    return false;
  }
  let validated;
  try {
    validated = validate(decoded);
  } catch {
    showToast("Shared build link is incompatible with this tree snapshot.", false);
    return false;
  }
  sharedPreview = {
    build: validated,
    hash: hashStr,
    name: validated.name || "Shared Build",
  };
  B = validated;
  past = [];
  future = [];
  sel = null;
  if (typeof paintMode !== "undefined") paintMode = "shared";
  if (typeof clearSwapPreview === "function") clearSwapPreview();
  if (typeof closeAscPicker === "function") closeAscPicker();
  sync();
  render();
  fit();
  renderShareBanner();
  return true;
}

function saveSharedPreviewToBuilds() {
  if (!sharedPreview) return;
  const copy = structuredClone(B);
  delete copy.syncSource;
  if (typeof AtlasCloudSync !== "undefined" && AtlasCloudSync.generateBuildId) {
    copy.buildId = AtlasCloudSync.generateBuildId();
    copy.updatedAt = new Date().toISOString();
  }
  sharedPreview = null;
  clearUrlBuildHash();
  addBuild(copy);
  renderShareBanner();
  showToast(`Saved "${copy.name}" to My Builds`, false);
}

function dismissSharedPreview() {
  if (!sharedPreview) return;
  sharedPreview = null;
  clearUrlBuildHash();
  B = db.builds[db.index] || db.builds[0];
  past = [];
  future = [];
  sel = null;
  sync();
  render();
  fit();
  renderShareBanner();
}

function refreshBuildsModalIfOpen() {
  const dlg = $("dialog");
  if (dlg && dlg.open && dlg.classList.contains("buildsDlg")) {
    builds();
  }
}

function primePersistedBuildHashes() {
  if (typeof _persistedBuildHashes === "undefined" || typeof AtlasCloudSync === "undefined") return;
  _persistedBuildHashes.clear();
  for (const b of db?.builds || []) {
    if (b && b.buildId) {
      _persistedBuildHashes.set(b.buildId, AtlasCloudSync.computePayloadHash(b));
    }
  }
}

function handleCloudMerged(merged) {
  if (!db) return;
  if (!Array.isArray(db.builds) || db.builds.length === 0) {
    db.builds = [wolf()];
    db.index = 0;
    if (typeof AtlasCloudSync !== "undefined") AtlasCloudSync.ensureBuildMetadata(db);
  }
  if (db.index < 0 || db.index >= db.builds.length) db.index = 0;
  try {
    localStorage.setItem("atlas-v1", JSON.stringify(db));
  } catch {}
  primePersistedBuildHashes();
  if (!sharedPreview) {
    const nextActive = db.builds[db.index];
    if (nextActive && nextActive !== B) {
      if (nextActive.buildId !== B?.buildId ||
          AtlasCloudSync.computePayloadHash(nextActive) !== AtlasCloudSync.computePayloadHash(B)) {
        resetBuildEditingState();
      }
      B = nextActive;
      sync();
      render();
    }
  }
  if (merged?.stats?.conflicts > 0) {
    showToast(
      `Cloud sync preserved ${merged.stats.conflicts} conflict cop${merged.stats.conflicts === 1 ? "y" : "ies"} in My Builds.`,
      false,
    );
  }
  refreshBuildsModalIfOpen();
}

function getCloudSyncContext() {
  return {
    db,
    onApplyMerged: handleCloudMerged,
  };
}

function scheduleCloudSync() {
  if (typeof AtlasCloudSync === "undefined" || !AtlasCloudSync.scheduleAutoPush) return;
  AtlasCloudSync.scheduleAutoPush(getCloudSyncContext);
}

async function triggerQuietCloudSync({ showFeedback = false } = {}) {
  if (typeof AtlasCloudSync === "undefined" || !AtlasCloudSync.syncNow) return null;
  const cfg = AtlasCloudSync.getConfig();
  const sess = cfg.configured ? AtlasCloudSync.getSession() : null;
  if (!cfg.configured || !sess) return null;
  cloudUi.busy = true;
  cloudUi.error = "";
  refreshBuildsModalIfOpen();
  try {
    const res = await AtlasCloudSync.syncNow(getCloudSyncContext());
    if (res?.ok) {
      if (showFeedback) {
        const msg = `Cloud synced · ${res.buildCount} build${res.buildCount === 1 ? "" : "s"}`;
        cloudUi.notice = msg;
        showToast(msg, false);
      }
    } else if (res?.authExpired) {
      cloudUi.error = res.error || "Session expired — sign in again to resume Cloud Sync.";
    } else if (showFeedback && res?.error && !res?.busy) {
      cloudUi.error = res.error;
    }
    return res;
  } finally {
    cloudUi.busy = false;
    refreshBuildsModalIfOpen();
  }
}
let _lvlPulseTimer = null;
function applySilentAutoLevelBump(bump) {
  if (!bump || typeof B === "undefined" || !B) return false;
  const toLvl = Math.floor(Number(bump.to) || 0);
  const prevLvl = Math.floor(Number(B.level) || 0);
  if (toLvl < 1 || toLvl > 100 || toLvl <= prevLvl) return false;
  const delta = Math.max(1, prevLvl > 0 ? toLvl - prevLvl : 1);
  B.level = toLvl;
  if (typeof BuildEval !== "undefined" && BuildEval.invalidateCache) BuildEval.invalidateCache();
  if (typeof invalidatePowerMap === "function") invalidatePowerMap();
  // Persist quietly to localStorage without stealing focus, closing modals, or resetting UI state
  try {
    if (typeof db !== "undefined" && db && Array.isArray(db.builds)) {
      db.builds[db.index] = B;
      localStorage.setItem("atlas-v1", JSON.stringify(db));
    }
  } catch {}
  applyAsideUI();
  const medBtn = $("#buildMedallion");
  if (medBtn) {
    medBtn.classList.remove("lvlPulse");
    void medBtn.offsetWidth;
    medBtn.classList.add("lvlPulse");
    let badge = medBtn.querySelector(".lvlBumpBadge");
    if (!badge) {
      badge = document.createElement("span");
      badge.className = "lvlBumpBadge";
      medBtn.appendChild(badge);
    }
    badge.textContent = `+${delta} pt`;
    clearTimeout(_lvlPulseTimer);
    _lvlPulseTimer = setTimeout(() => {
      medBtn.classList.remove("lvlPulse");
      const bEl = medBtn.querySelector(".lvlBumpBadge");
      if (bEl) bEl.remove();
    }, 3600);
  }
  showToast(`Level ${toLvl} synced from Client.txt`, false);
  return true;
}
function toggleOverlay(k) {
  dismissUnpinnedCard();
  moreOpen = false;
  if (page !== "Tree") {
    openOverlay(k, { resetScroll: true });
    return;
  }
  const existing = getWindowByPanel(k);
  if (!existing) {
    openOverlay(k, { resetScroll: true });
    return;
  }
  if (existing.activeTab !== k) {
    focusTab(existing.id, k);
    return;
  }
  if (existing.id !== focusedWindowId) {
    focusWindow(existing.id);
    return;
  }
  closeTab(existing.id, k);
}
function sidebar() {
  const asideEl = $("aside");
  if (!asideEl || !B) return;
  const { passCount, ascCount, editedPass, editedAsc } = passivePointTotals(B || {}, N);
  const budget = Number(B.budget || 123);
  const ascCap = 8;
  const passPct = Math.min(100, Math.round((passCount / Math.max(1, budget)) * 100));
  const ascPct = Math.min(100, Math.round((ascCount / Math.max(1, ascCap)) * 100));
  const heroId = typeof T !== "undefined" && T?.pics ? T.pics[B.asc || B.cls] || 0 : 0;
  const syncLbl =
    typeof syncSourceLabel === "function" ? syncSourceLabel(B.syncSource) : "";
  const hasSync = Boolean(B.syncSource && B.syncSource.kind);
  const tel = getTacticalTelemetry(!asideState.collapsed);
  if (
    (!asideState.collapsed || B.skills?.some(group => BuildEval.triggerIndex(group) >= 0)) &&
    typeof AtlasEngine !== "undefined" &&
    AtlasEngine.hasExtraData &&
    !AtlasEngine.hasExtraData(["gemCurves"]) &&
    AtlasEngine.ensureExtraData &&
    !sidebar._loadingCurves
  ) {
    sidebar._loadingCurves = true;
    AtlasEngine.ensureExtraData(["gemCurves"])
      .then(() => {
        sidebar._loadingCurves = false;
        _tacticalCache = null;
        invalidatePowerMap();
        draw();
        if (!asideState.collapsed) sidebar();
      })
      .catch(() => {
        sidebar._loadingCurves = false;
      });
  }
  const dispLevel = Number(B.level) || tel.level || null;
  const clsMeta =
    `${B.cls || ""}${B.asc ? ` · ${B.asc}` : " · Base class"}` +
    (dispLevel ? ` · Lv ${dispLevel}` : "");
  const isEmptyBuild = editedPass === 0 && editedAsc === 0;
  const showEdited = editedPass !== passCount || editedAsc !== ascCount;

  const emptyPromptHtml = isEmptyBuild
    ? `<div class="tactEmptyPrompt" role="status">` +
      `<span>Import from PoB 2 or click any passive to start</span>` +
      `<button type="button" class="tactEmptyBtn" data-a="import">Import</button>` +
      `</div>`
    : "";

  const alertsHtml = tel.alerts.length
    ? tel.alerts
        .map(
          (a) =>
            `<button type="button" class="tactAlert${a.sev === "warn" ? " warn" : ""}" data-a="openPlayability" title="Open Audit → Playability">` +
            `<span class="tactAlertTag">${esc(a.tag)}</span>` +
            `<span class="tactAlertText">${esc(a.text)}</span>` +
            `</button>`,
        )
        .join("")
    : `<button type="button" class="tactAlert ok" data-a="openPlayability" title="Open Audit → Playability">` +
      `<span class="tactAlertTag">OK</span>` +
      `<span class="tactAlertText">No critical playability blockers detected</span>` +
      `</button>`;

  const nodesHtml = tel.topNodes.length
    ? tel.topNodes
        .map((n) => {
          const perStr = `${n.dpsPerPt >= 0 ? "+" : ""}${n.dpsPerPt.toFixed(1)}%/pt`;
          const hoverAttrs = ` data-rank-hover="${esc(n.id)}"${n.path ? ` data-rank-path="${esc(n.path)}"` : ""}`;
          return (
            `<button type="button" class="tactNodeRow" data-a="node" data-v="${esc(n.id)}"${hoverAttrs} title="Pan to ${esc(n.name)} on tree">` +
            `<span class="tactNodeRank">#${n.rank}</span>` +
            `<span class="tactNodeMain">` +
            `<span class="tactNodeName">${esc(n.name)}</span>` +
            `<span class="tactNodeStat">${typeof AtlasTags !== "undefined" && AtlasTags.isReady && AtlasTags.isReady() ? AtlasTags.renderAnnotatedStatLine(n.stat || `${n.dpsPct.toFixed(1)}% total DPS`) : esc(n.stat || `${n.dpsPct.toFixed(1)}% total DPS`)}</span>` +
            `</span>` +
            `<span class="tactNodeMeta">` +
            `<span class="tactNodeDelta">${perStr}</span>` +
            `<span class="tactNodeCost">${n.cost} pt${n.cost === 1 ? "" : "s"}</span>` +
            `</span>` +
            `</button>`
          );
        })
        .join("")
    : `<div class="tactNodesEmpty">Allocate a starting passive to rank upgrades.</div>`;

  asideEl.innerHTML =
    `<div class="tactCard">` +
    `<div class="tactHero" style="--hero:url(hero${heroId}.webp)">` +
    `<div class="portraitBtns">` +
    `<button type="button" data-a="edit" title="Edit name, class, ascendancy &amp; level">Edit</button>` +
    `<button type="button" class="autoHideBtn${asideState.autoHide ? "" : " on"}" data-a="toggleAsidePin" aria-pressed="${!asideState.autoHide}" title="${asideState.autoHide ? "Keep this card open" : "Unpin this card"}">${asideState.autoHide ? "Pin" : "Pinned"}</button>` +
    `<button type="button" class="hideBtn" data-a="toggleAside" title="Close Tactical Build Card" aria-label="Close Tactical Build Card">×</button>` +
    `</div>` +
    `<div class="tactHeroBottom">` +
    `<h2>${esc(B.name || "Untitled Build")}</h2>` +
    `<div class="tactHeroMeta">${esc(clsMeta)}</div>` +
    `</div>` +
    `</div>` +
    `<div class="tactBody">` +
    (showEdited ? `<div class="tactMeterHead">Last save</div>` : "") +
    `<div class="tactMeters">` +
    `<div>` +
    `<div class="tactMeterHead"><span>Passives</span><b class="${passCount > budget ? "bad" : ""}">${passCount}<em> / ${budget}</em></b></div>` +
    `<div class="tactBarTrack"><div class="tactBarFill" style="width:${passPct}%"></div></div>` +
    `</div>` +
    `<div>` +
    `<div class="tactMeterHead"><span>Ascendancy</span><b class="asc${ascCount > ascCap ? " bad" : ""}">${ascCount}<em> / ${ascCap}</em></b></div>` +
    `<div class="tactBarTrack"><div class="tactBarFill asc" style="width:${ascPct}%"></div></div>` +
    `</div>` +
    `</div>` +
    (showEdited ? `<div class="tactMeterHead"><span>Edited tree</span><b class="${editedPass > budget || editedAsc > ascCap ? "bad" : ""}">${editedPass} pts · ${editedAsc} Asc</b></div>` : "") +
    `<div class="tactActions">` +
    `<button type="button" data-a="import">Import</button>` +
    `<button type="button" data-a="export">Export</button>` +
    `<button type="button" class="tactShareBtn" data-a="shareCurrent" title="Copy instant #build= share link">Share link</button>` +
    `<button id="sidebarSyncBtn" type="button" class="syncBtn${hasSync ? " linked" : ""}" data-a="quickSync" title="${hasSync ? `Sync ${esc(B.name || "build")} from ${esc(syncLbl)}` : "Sync latest PoB 2 build"}"><span class="syncIcon" aria-hidden="true">↻</span><span class="syncLabel">Sync</span><span class="syncDot" aria-hidden="true" hidden></span></button>` +
    `</div>` +
    emptyPromptHtml +
    `<section class="tactSec">` +
    `<div class="tactSecHead"><small>LIVE VITALS &amp; ALERTS</small><span class="tactSecMeta">Click alert → Audit</span></div>` +
    `<div class="tactVitals">` +
    `<div class="tactVital dps"><small>ROT. DPS</small><b>${fmtTacticalNum(tel.dps)}</b><span>Verified</span></div>` +
    `<div class="tactVital ehp"><small>EHP</small><b>${fmtTacticalNum(tel.ehp)}</b><span>Effective</span></div>` +
    `<div class="tactVital mh"><small>MAX HIT</small><b>${fmtTacticalNum(tel.weakMaxHit)}</b><span>${esc(tel.weakLabel)}</span></div>` +
    `</div>` +
    (tel.rotation ? `<button class="rotationReceipt" data-a="openPlaystyle" title="${esc(tel.rotation)}"><span>${esc(tel.rotation)}</span> · Edit →</button>` : "") +
    `<div class="tactAlertList">${alertsHtml}</div>` +
    `</section>` +
    `<section class="tactSec">` +
    `<div class="tactSecHead"><small>TOP 3 NEXT BEST POINTS</small><span class="tactSecMeta">DPS / pt · ≤12 pts</span></div>` +
    `<div class="tactNodeList">${nodesHtml}</div>` +
    `</section>` +
    `</div>` +
    `<div class="tactFoot">` +
    `<button type="button" data-a="help">Data &amp; help</button>` +
    `<small>${hasSync ? esc(syncLbl) : "Local save"}</small>` +
    `</div>` +
    `</div>`;
  updateSyncButtonsUI();
}
function render() {
  const isTree = page === "Tree";
  const moreActive = MORE_TOOLS.some(([k]) => k === page);
  const findClusterEl = $("#findCluster");
  if (findClusterEl) findClusterEl.hidden = !isTree;
  const findEl = $("#find");
  if (findEl) findEl.hidden = !isTree;
  const modesEl = $("#modes");
  if (modesEl) modesEl.hidden = true;
  syncDrawerGlobals();
  const fw = getFocusedWindow();

  $("nav").innerHTML =
    `<div id="treeTools" role="toolbar" aria-label="Tree overlays">` +
    (!isTree ? btn("Tree", "goTree", "", "treeHomeBtn") : "") +
    OVERLAY_TOOLS.map(([k, sym, label, tip]) => {
      const isOn = isTree ? isPanelOpen(k) : page === k;
      const isFoc = isTree && fw && fw.activeTab === k;
      return `<button class="${isOn ? (isFoc ? "on focused" : "on") : ""}" data-a="overlay" data-v="${esc(k)}" title="${esc(tip)}"><span class="toolSym" aria-hidden="true">${sym}</span>${esc(label)}</button>`;
    }).join("") +
    (isTree && overlayWindows.length >= 2
      ? `<button class="closeAllBtn" data-a="closeAllOverlays" title="Close all floating windows (Shift+Esc)" aria-label="Close all overlays">× All</button>`
      : "") +
    `</div>`;

  const toolsWrap = $("#toolsMenuWrap");
  if (toolsWrap) {
    const hasPin = Boolean(typeof db !== "undefined" && db?.baseline);
    toolsWrap.innerHTML =
      `<button type="button" class="toolsGearBtn${moreActive || moreOpen ? " on" : ""}" data-a="toggleMore" title="Tools, Pin HUD, Compare &amp; Utilities" aria-label="Tools menu" aria-haspopup="menu" aria-expanded="${moreOpen ? "true" : "false"}">⚙</button>` +
      (moreOpen
        ? `<div class="moreMenu" role="menu">` +
          `<label class="overlayOpacity">Overlay Opacity<output for="overlayOpacity">${overlayPercent}%</output>` +
          `<input type="range" id="overlayOpacity" min="50" max="100" step="1" value="${overlayPercent}" aria-label="Overlay Opacity"></label>` +
          `<small>HUD &amp; COMPARE</small>` +
          `<button type="button" role="menuitem" data-a="pinBaseline" class="${hasPin ? "on" : ""}"><span>◎</span>${hasPin ? "Re-pin HUD" : "Pin HUD"}</button>` +
          (hasPin
            ? `<button type="button" role="menuitem" data-a="clearBaseline"><span>×</span>Clear pinned HUD</button>`
            : "") +
          `<button type="button" role="menuitem" data-a="openCompare"><span>⇄</span>Compare</button>` +
          `<small>UTILITIES</small>` +
          MORE_TOOLS.map(([k, sym, label, tip]) =>
            `<button type="button" role="menuitem" class="${page === k ? "on" : ""}" data-a="goFull" data-v="${esc(k)}" title="${esc(tip)}"><span>${sym}</span>${esc(label)}</button>`,
          ).join("") +
          `<small>FULL-SCREEN VIEWS</small>` +
          OVERLAY_TOOLS.map(([k, sym, label, tip]) =>
            `<button type="button" role="menuitem" class="${!isTree && page === k ? "on" : ""}" data-a="goFull" data-v="${esc(k)}" title="${esc(tip)}"><span>${sym}</span>${esc(label)}</button>`,
          ).join("") +
          `<small>DESKTOP &amp; HELP</small>` +
          (appUpdates
            ? `<button type="button" role="menuitem" id="checkUpdates" data-a="checkUpdates"><span>↻</span>Check for updates</button><output id="updateFeedback" role="status"></output>`
            : "") +
          `<a class="moreMenuLink" role="menuitem" href="https://github.com/Dirtywater97/exile-atlas/releases/latest" target="_blank" rel="noopener noreferrer" title="Standalone 1-click Windows overlay — no Node or PowerShell required"><span>⬇</span>Download Windows Overlay (.exe)</a>` +
          `<button type="button" role="menuitem" data-a="help"><span>?</span>Data &amp; Help</button>` +
          `</div>`
        : "");
  }
  if (moreOpen) appUpdates?.display();
  sidebar();
  applyAsideUI();
  updateSyncButtonsUI();
  $("#page").hidden = isTree;
  $("#map").hidden = !isTree;
  $("#page").oninput = null;
  if (isTree) {
    $("#page").innerHTML = "";
    mapUI();
    syncOverlayWindowsDOM();
  } else {
    syncOverlayWindowsDOM();
    pages[page]();
  }
}
function go(k, forceFull = false) {
  moreOpen = false;
  if (k === "Tree") {
    page = "Tree";
    if (
      overlayWindows.some((w) => w.tabs.includes("Optimize")) &&
      typeof clearSwapPreview === "function"
    ) {
      clearSwapPreview();
    }
    overlayWindows = [];
    focusedWindowId = null;
    syncDrawerGlobals();
    render();
    return;
  }
  if (!forceFull && OVERLAY_TOOLS.some(([name]) => name === k)) {
    openOverlay(k, { resetScroll: true });
    return;
  }
  page = k;
  overlayWindows = [];
  focusedWindowId = null;
  syncDrawerGlobals();
  if (typeof clearSwapPreview === "function") clearSwapPreview();
  render();
  $("#page").scrollTop = 0;
}
const closeModal = () => $("dialog").close();
function load(i) {
  if (sharedPreview) {
    sharedPreview = null;
    clearUrlBuildHash();
    renderShareBanner();
  }
  db.index = i;
  B = db.builds[i];
  resetBuildEditingState();
  if (typeof paintMode !== "undefined") paintMode = "shared";
  if (typeof AtlasFolderSync !== "undefined" && AtlasFolderSync.resetWatchCursor) {
    AtlasFolderSync.resetWatchCursor();
  }
  sync();
  persist({ touchBuild: false });
  go("Tree");
  fit();
  closeModal();
}
function addBuild(b) {
  if (typeof AtlasCloudSync !== "undefined") {
    b.buildId = AtlasCloudSync.generateBuildId();
    AtlasCloudSync.markBuildDirty(b);
  }
  db.builds.push(b);
  load(db.builds.length - 1);
  if (typeof _persistedBuildHashes !== "undefined" && typeof AtlasCloudSync !== "undefined") {
    _persistedBuildHashes.set(b.buildId, AtlasCloudSync.computePayloadHash(b));
  }
  scheduleCloudSync();
}
function submit(fresh) {
  let b = empty(
    $("#title").value.trim() || "New build",
    $("#cls").value,
    $("#asc").value,
  );
  b.budget = Math.min(200, Math.max(1, Math.round(+$("#budget").value || 123)));
  if (fresh) return addBuild(b);
  if (
    b.cls !== B.cls &&
    !confirm("Clear passive allocations for the new class?")
  )
    return;
  sel = null;
  if (typeof closeAscPicker === "function") closeAscPicker();
  change(() => {
    B.ids =
      b.cls !== B.cls ? [] : B.ids.filter((i) => !N[i].a || N[i].a === b.asc);
    if (b.cls !== B.cls) {
      B.set1 = [];
      B.set2 = [];
    }
    Object.assign(B, {
      name: b.name,
      cls: b.cls,
      asc: b.asc,
      budget: b.budget,
    });
  });
  closeModal();
  if (page === "Tree") fit();
}
function apply() {
  if (!preview.length) return;
  let ids = preview.slice();
  const current = routeForMode(sel, paintMode);
  if (ids.length !== current.length || ids.some((id, i) => id !== current[i])) {
    mapUI();
    return;
  }
  if (paintMode === "set1" || paintMode === "set2") {
    const targetKey = paintMode;
    const ownSet = paintMode === "set1" ? activeSet1 : activeSet2;
    const remove = ownSet.has(sel);
    const wsLbl = paintMode === "set1" ? "Set I" : "Set II";
    if (!remove && typeof isWeaponSetOverCap === "function" && isWeaponSetOverCap(sel, ids, paintMode)) {
      showToast(`Weapon ${wsLbl} budget full (${ownSet.size}/${WEAPON_SET_CAP}) — refund a ${wsLbl} point first`, false);
      return;
    }
    if (
      ids.length > 1 &&
      remove &&
      !confirm(
        `Refund ${ids.length} ${wsLbl} points including ` +
          ids
            .slice(1, 7)
            .map((i) => N[i].name)
            .join(", ") +
          (ids.length > 7 ? "…" : "") +
          "?",
      )
    )
      return;
    sel = null;
    preview = [];
    change(() => {
      const cur = Array.isArray(B[targetKey]) ? B[targetKey] : [];
      B[targetKey] = remove ? cur.filter((i) => !ids.includes(i)) : cur.concat(ids);
    });
    return;
  }
  let remove = active.has(sel);
  if (!remove && typeof isAscAllocationOverCap === "function" && isAscAllocationOverCap(sel, ids)) {
    const used = typeof ascPointsUsed === "function" ? ascPointsUsed() : 8;
    showToast(`Ascendancy budget full (${used}/8) — refund a point first`, false);
    return;
  }
  if (
    ids.length > 1 &&
    remove &&
    !confirm(
      "Refund " +
        (N[sel]?.a ? paidAscendancy(ids, N) : ids.length) +
        " points including " +
        ids
          .slice(1, 7)
          .map((i) => N[i].name)
          .join(", ") +
        (ids.length > 7 ? "…" : "") +
        "?",
    )
  )
    return;
  change(() => {
    B.ids = remove
      ? B.ids.filter((i) => !ids.includes(i))
      : B.ids.concat(ids);
    if (remove && typeof pruneOrphanedWeaponSetNodes === "function") {
      pruneOrphanedWeaponSetNodes(B);
    }
  });
}
const importUi = {
  tab: "local",
  userPickedTab: false,
  loading: false,
  busy: false,
  dir: null,
  builds: [],
  localAvailable: true,
  serverExpanded: false,
  folderLoading: false,
  folderLinked: false,
  folderName: "",
  folderPermission: "none",
  folderMode: "none",
  folderBuilds: [],
  autoSync: true,
  error: "",
  urlValue: "",
  droppedFile: null,
};
let syncInFlight = false;
let syncFlashTimer = null;
let syncFlashActive = false;

function triggerSyncSuccessFlash() {
  syncFlashActive = true;
  if (syncFlashTimer) clearTimeout(syncFlashTimer);
  updateSyncButtonsUI();
  syncFlashTimer = setTimeout(() => {
    syncFlashActive = false;
    syncFlashTimer = null;
    updateSyncButtonsUI();
  }, 2200);
}

function getSyncButtonState() {
  const src = typeof B !== "undefined" && B?.syncSource && B.syncSource.kind ? B.syncSource : null;
  const syncLbl = src && typeof syncSourceLabel === "function" ? syncSourceLabel(src) : "";
  const folderLinked = Boolean(importUi.folderLinked);
  const autoSyncOn = Boolean(importUi.autoSync);
  const hasAutoFolder =
    (folderLinked && importUi.folderMode !== "webkit" && autoSyncOn) ||
    (src?.kind === "browser-folder" && autoSyncOn);
  const isLinked = Boolean(src || folderLinked);

  let title = "Sync latest PoB 2 build";
  if (syncInFlight) {
    title = syncLbl ? `Syncing from ${syncLbl}…` : "Syncing latest PoB 2 build…";
  } else if (src && syncLbl) {
    const bName = (typeof B !== "undefined" && B?.name) || "build";
    title =
      src.kind === "browser-folder" && autoSyncOn
        ? `Sync ${bName} from ${syncLbl} (auto-sync on)`
        : `Sync ${bName} from ${syncLbl}`;
  } else if (folderLinked) {
    const fName = importUi.folderName || "Builds";
    title =
      autoSyncOn && importUi.folderMode !== "webkit"
        ? `Sync latest PoB 2 build from ${fName} (auto-sync on)`
        : `Sync latest PoB 2 build from ${fName}`;
  }

  return {
    syncing: syncInFlight,
    synced: !syncInFlight && syncFlashActive,
    linked: isLinked,
    autoFolder: hasAutoFolder,
    title,
  };
}

function applySyncButtonVisual(btn, st, { compact = false } = {}) {
  if (!btn) return;
  btn.disabled = st.syncing;
  btn.setAttribute?.("aria-busy", st.syncing ? "true" : "false");
  btn.classList?.toggle?.("linked", st.linked);
  btn.classList?.toggle?.("autoLinked", st.autoFolder);
  btn.classList?.toggle?.("syncing", st.syncing);
  btn.classList?.toggle?.("synced", st.synced);
  btn.title = st.title;
  const iconEl = btn.querySelector?.(".syncIcon");
  const labelEl = btn.querySelector?.(".syncLabel");
  const dotEl = btn.querySelector?.(".syncDot");
  if (iconEl) iconEl.textContent = st.synced ? "✓" : "↻";
  if (labelEl) {
    if (st.syncing) labelEl.textContent = compact ? "Sync" : "Syncing…";
    else if (st.synced) labelEl.textContent = compact ? "Sync" : "Synced";
    else labelEl.textContent = "Sync";
  }
  if (dotEl) {
    dotEl.hidden = !st.autoFolder;
  }
}

function updateSyncButtonsUI() {
  if (typeof $ !== "function") return;
  const st = getSyncButtonState();
  applySyncButtonVisual($("#dockQuickSync"), st, { compact: true });
  applySyncButtonVisual($("#sidebarSyncBtn"), st, { compact: false });
}

function formatRelativeTime(val) {
  if (val == null || val === "") return "";
  const ts = typeof val === "number" ? val : Date.parse(val);
  if (!Number.isFinite(ts) || ts <= 0) return "";
  const diffSec = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (diffSec < 60) return "just now";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 86400 * 14) return `${Math.floor(diffSec / 86400)}d ago`;
  return new Date(ts).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function shortenLocalDir(dir) {
  if (!dir) return "";
  return String(dir).replace(/^\/home\/[^/]+/, "~").replace(/^\/Users\/[^/]+/, "~");
}

async function parsePobXmlClient(xmlText, filename = "build.xml") {
  let parsed;
  if (typeof AtlasEngine !== "undefined" && AtlasEngine.parsePobXml) {
    parsed = AtlasEngine.parsePobXml(xmlText);
    const stem = String(filename || "").replace(/\.xml$/i, "").trim();
    if (stem && (!parsed.name || /^PoB · /.test(parsed.name))) parsed.name = stem;
    if (!Array.isArray(parsed.skillMeta) && Array.isArray(parsed.skillDetails)) {
      const meta = Array(parsed.skillDetails.length).fill(null);
      let hasAny = false;
      for (let i = 0; i < parsed.skillDetails.length; i++) {
        const det = parsed.skillDetails[i];
        if (!det) continue;
        if (det.set1 === true && det.set2 === false) {
          meta[i] = { weaponSet: "set1" };
          hasAny = true;
        } else if (det.set1 === false && det.set2 === true) {
          meta[i] = { weaponSet: "set2" };
          hasAny = true;
        } else if (/weapon\s*(?:1\s*swap|ii)|offhand\s*ii|swap/i.test(String(det.slot || ""))) {
          meta[i] = { weaponSet: "set2" };
          hasAny = true;
        }
      }
      if (hasAny) parsed.skillMeta = meta;
    }
    parsed = validate(parsed);
  } else {
    parsed = await readBuild(xmlText);
  }
  return parsed;
}

function externalBuildMatch(saved, incoming) {
  return syncedBuildRank(saved, incoming);
}

function rotationNudge(build, previous) {
  if (typeof BuildEval === "undefined" || !BuildEval.evaluateRotation) return "";
  const damaging = b => (b.skills || []).flatMap((group, skillIdx) =>
    group?.[0] && !BuildEval.classifySkillRole(group).isBuffLike && BuildEval.triggerIndex(group) < 0
      ? [{ name: group[0], skillIdx }] : []);
  const skills = damaging(build);
  if (skills.length < 2) return "";
  if (previous) {
    const known = new Set(damaging(previous).map(row => row.name));
    // PoB also seeds 100% when the old save had only one damaging skill.
    if (known.size > 1 && previous.playstyle?.rotation?.length) return "";
    if (skills.every(row => known.has(row.name))) return "";
  }
  const { breakdown } = BuildEval.evaluateRotation(build, { source: "combined", usePlaystyle: true });
  if (breakdown.length !== 1 || !skills.some(row => row.skillIdx === breakdown[0].skillIdx)) return "";
  return `Imported ${build.name} · Scoring 100% ${breakdown[0].name} —`;
}

function applyExternalBridgeBuildPush(push) {
  if (sharedPreview || !push?.build || Array.isArray(push.build.gear)) return false;
  let incoming;
  try {
    incoming = validate(structuredClone(push.build));
    if (!incoming.name.trim() ||
        (!incoming.ids.length && !incoming.set1.length && !incoming.set2.length &&
         !incoming.skills.some(group => group[0]?.trim()) && !Object.keys(incoming.gear).length)) return false;
  } catch {
    return false;
  }

  let index = -1, best = 0;
  db.builds.forEach((saved, i) => {
    const rank = externalBuildMatch(saved, incoming);
    if (rank > best) {
      index = i;
      best = rank;
    }
  });
  const existing = db.builds[index];
  const { build, diff } = existing
    ? mergeSyncedBuild(existing, incoming, incoming.syncSource)
    : { build: incoming };
  const switching = index !== db.index;
  if (!existing) index = db.builds.length;
  db.index = index;
  B = build;
  resetBuildEditingState();
  if (switching) paintMode = "shared";
  if (typeof AtlasFolderSync !== "undefined") AtlasFolderSync.resetWatchCursor?.();
  update();
  if (switching && page === "Tree") fit();
  refreshBuildsModalIfOpen();

  const origin = build.syncSource?.kind === "poe.ninja" ? "poe.ninja" : "PoB 2";
  let delta = "";
  if (diff?.passivesAdded || diff?.passivesRemoved) {
    delta = ` · +${diff.passivesAdded} / -${diff.passivesRemoved} nodes`;
  } else if (diff && diff.levelFrom !== diff.levelTo) {
    delta = ` · Lv ${diff.levelFrom} → ${diff.levelTo}`;
  }
  const nudge = rotationNudge(build, existing);
  if (nudge) showToast(nudge, false, false, true);
  else showToast(`Auto-${existing ? "synced" : "imported"} ${build.name} from ${origin}${delta}`, false, true);
  return true;
}

function applySyncedToCurrent(incomingBuild, sourceMeta = null, opts = {}) {
  const previous = B;
  const { build: merged, summary } = mergeSyncedBuild(B, incomingBuild, sourceMeta);
  if (typeof clearSwapPreview === "function") clearSwapPreview();
  sel = null;
  preview = [];
  change(() => {
    B = merged;
  });
  if (typeof AtlasBridge !== "undefined" && AtlasBridge.syncNow) {
    AtlasBridge.syncNow(true);
  }
  if (!opts.keepModalOpen && $("dialog")?.open) closeModal();
  const toastMsg =
    opts.toastMessage || (opts.autoSync ? `Synced ${merged.name} from linked folder` : summary);
  const nudge = rotationNudge(merged, previous);
  showToast(nudge || toastMsg, true, false, !!nudge);
}

function importAsNewBuild(incomingBuild, sourceMeta = null) {
  const candidate = structuredClone(incomingBuild);
  if (sourceMeta && typeof sourceMeta === "object") {
    candidate.syncSource = { ...sourceMeta };
  }
  const validated = validate(candidate);
  addBuild(validated);
  if (typeof AtlasBridge !== "undefined" && AtlasBridge.syncNow) {
    AtlasBridge.syncNow(true);
  }
  const nudge = rotationNudge(validated);
  showToast(
    nudge || `Imported ${validated.name}${validated.level ? " · Lv " + validated.level : ""}`,
    false, false, !!nudge,
  );
}

async function parseDroppedXmlFile(file) {
  if (!file) return;
  importUi.error = "";
  try {
    const text = await file.text();
    const parsed = await parsePobXmlClient(text, file.name || "build.xml");
    importUi.droppedFile = {
      filename: file.name || "build.xml",
      build: parsed,
    };
  } catch (err) {
    importUi.droppedFile = null;
    importUi.error = err?.message || "Could not parse the selected .xml file.";
  }
  renderImportModal();
}

function renderFolderBuildRows(items) {
  const activeRel =
    B?.syncSource?.kind === "browser-folder"
      ? B.syncSource.relPath || B.syncSource.filename || ""
      : "";
  return items
    .map((item) => {
      const metaParts = [];
      if (item.level) metaParts.push(`Lv ${item.level}`);
      if (item.ascendancy) metaParts.push(item.ascendancy);
      else if (item.className) metaParts.push(item.className);
      const metaStr = metaParts.join(" · ");
      const relTime = formatRelativeTime(item.updatedAt);
      const subParts = [item.relPath || item.filename];
      if (relTime) subParts.push(relTime);
      const isCurrent = Boolean(activeRel && activeRel === (item.relPath || item.filename));
      return (
        `<div class="impRow" data-folder-file="${esc(item.relPath || item.filename)}">` +
        `<div class="impRowMain">` +
        `<div class="impRowTop"><b>${esc(item.name)}</b>` +
        (metaStr ? `<span class="impMeta">${esc(metaStr)}</span>` : "") +
        (isCurrent ? `<span class="impActiveBadge">Linked</span>` : "") +
        `</div>` +
        `<div class="impSub">${esc(subParts.join(" · "))}</div>` +
        `</div>` +
        `<div class="impRowActs">` +
        `<button class="ghostAct accent" data-a="folderImportNew" data-v="${esc(item.relPath || item.filename)}"${importUi.busy ? " disabled" : ""}>Import</button>` +
        `<button class="ghostAct" data-a="folderImportUpdate" data-v="${esc(item.relPath || item.filename)}" title="Update ${esc(B.name)} in-place while preserving Playstyle &amp; Context settings"${importUi.busy ? " disabled" : ""}>Update current</button>` +
        `</div>` +
        `</div>`
      );
    })
    .join("");
}

function renderImportModal() {
  const localCount = importUi.folderBuilds.length || importUi.builds.length;
  const tabs = [
    ["local", "PoB 2 Local" + (localCount ? ` (${localCount})` : "")],
    ["url", "URL (poe.ninja / pobb.in)"],
    ["code", "Code / XML"],
  ];

  const tabBar =
    `<div class="panelBar impTabs"><div class="barGroup" role="tablist">` +
    tabs
      .map(
        ([k, lbl]) =>
          `<button role="tab" aria-selected="${importUi.tab === k ? "true" : "false"}" class="tabBtn${importUi.tab === k ? " on" : ""}" data-a="importTab" data-v="${k}">${esc(lbl)}</button>`,
      )
      .join("") +
    `</div></div>`;

  let bodyHtml = "";
  if (importUi.tab === "local") {
    const fsSupport =
      typeof AtlasFolderSync !== "undefined" && AtlasFolderSync.isSupported
        ? AtlasFolderSync.isSupported()
        : { directoryPicker: false, webkitDirectory: false };

    let folderSectionHtml = "";
    if (!importUi.folderLinked) {
      const linkBtnHtml = fsSupport.directoryPicker
        ? `<button class="gold impLinkBtn" id="linkPobFolderBtn" data-a="folderLink"${importUi.busy ? " disabled" : ""}>📁 Link PoB 2 Builds Folder</button>`
        : fsSupport.webkitDirectory
          ? `<button class="gold impLinkBtn" id="linkPobFolderBtn" data-a="folderLink"${importUi.busy ? " disabled" : ""}>📁 Choose PoB 2 Builds Folder</button>`
          : `<button class="gold impLinkBtn" id="linkPobFolderBtn" disabled title="Requires Chrome, Edge, or a browser with folder picker support">📁 Link PoB 2 Builds Folder</button>`;
      folderSectionHtml =
        `<div class="impSec impClientSec">` +
        `<div class="impSecHead"><span class="impSecLabel">YOUR COMPUTER FOLDER (WINDOWS / LOCAL)</span></div>` +
        `<div class="impFolderCard">` +
        `<div class="impLinkRow">${linkBtnHtml}</div>` +
        `<p class="impFolderHint">Pick your <code>Documents\\Path of Building (PoE2)\\Builds</code> folder once — lists all your characters with 1-click Refresh &amp; Auto-sync on save.</p>` +
        (fsSupport.webkitDirectory
          ? `<input type="file" id="webkitDirInput" webkitdirectory multiple accept=".xml" hidden />`
          : "") +
        `</div>` +
        `</div>`;
    } else if (importUi.folderPermission !== "granted") {
      folderSectionHtml =
        `<div class="impSec impClientSec">` +
        `<div class="impSecHead"><span class="impSecLabel">YOUR COMPUTER FOLDER (WINDOWS / LOCAL)</span></div>` +
        `<div class="impFolderBanner">` +
        `<div class="impFolderBannerText">📁 <b>${esc(importUi.folderName || "Builds")}</b> linked — click Reconnect to read latest XMLs</div>` +
        `<div class="impFolderBannerActs">` +
        `<button class="gold" data-a="folderReconnect"${importUi.busy ? " disabled" : ""}>Reconnect</button>` +
        `<button class="ghostAct" data-a="folderUnlink"${importUi.busy ? " disabled" : ""}>Unlink</button>` +
        `</div>` +
        `</div>` +
        `</div>`;
    } else {
      const fCount = importUi.folderBuilds.length;
      const isPersistentHandle = importUi.folderMode === "handle";
      const folderListHtml = importUi.folderLoading
        ? `<p class="impHint">Scanning linked folder…</p>`
        : fCount
          ? `<div class="impList">${renderFolderBuildRows(importUi.folderBuilds)}</div>`
          : `<div class="impEmpty"><p>No PoB 2 <code>.xml</code> builds found in <b>${esc(importUi.folderName || "Builds")}</b>.</p><small>Save a build in Path of Building 2 and click <b>↻ Rescan</b>.</small></div>`;
      folderSectionHtml =
        `<div class="impSec impClientSec">` +
        `<div class="impSecHead"><span class="impSecLabel">YOUR COMPUTER FOLDER (WINDOWS / LOCAL)</span></div>` +
        `<div class="impFolderHead">` +
        `<div class="impFolderTitle" title="${esc(importUi.folderName || "Builds")}">` +
        `<span>📁</span><b>${esc(importUi.folderName || "Builds")}</b>` +
        `<span class="impFolderCount">· ${fCount} build${fCount === 1 ? "" : "s"}</span>` +
        `</div>` +
        `<div class="impFolderActs">` +
        `<button class="ghostAct" data-a="folderRescan" title="Rescan linked folder"${importUi.busy ? " disabled" : ""}>↻ Rescan</button>` +
        (isPersistentHandle
          ? `<button class="impAutoPill${importUi.autoSync ? " on" : ""}" data-a="folderToggleAuto" aria-pressed="${importUi.autoSync ? "true" : "false"}" title="Automatically re-import when the active build XML is saved in PoB 2"><span class="impAutoDot" aria-hidden="true"></span>Auto-sync on save</button>`
          : "") +
        `<button class="ghostAct" data-a="folderLink" title="Choose a different PoB 2 Builds folder"${importUi.busy ? " disabled" : ""}>Change</button>` +
        `<button class="ghostAct" data-a="folderUnlink" title="Unlink saved folder"${importUi.busy ? " disabled" : ""}>Unlink</button>` +
        `</div>` +
        `</div>` +
        folderListHtml +
        (fsSupport.webkitDirectory
          ? `<input type="file" id="webkitDirInput" webkitdirectory multiple accept=".xml" hidden />`
          : "") +
        `</div>`;
    }

    const df = importUi.droppedFile;
    const dropHtml = df
      ? `<div class="impDropReady">` +
        `<div class="impDropInfo">` +
        `<b>${esc(df.build.name)}</b>` +
        `<span class="impMeta">${esc([df.build.level ? "Lv " + df.build.level : "", df.build.asc || df.build.cls, df.build.ids.length + " passives"].filter(Boolean).join(" · "))}</span>` +
        `<div class="impSub">${esc(df.filename)}</div>` +
        `</div>` +
        `<div class="impRowActs">` +
        `<button class="ghostAct accent" data-a="importDroppedNew">Import</button>` +
        `<button class="ghostAct" data-a="importDroppedUpdate">Update current</button>` +
        `<button class="ghostAct" data-a="importDroppedClear" title="Clear file">×</button>` +
        `</div>` +
        `</div>`
      : `<div id="xmlDropZone" class="impDropZone" role="button" tabindex="0" aria-label="Drop or choose a PoB 2 XML file">` +
        `<span class="impDropTitle">Drop a PoB 2 <code>.xml</code> file here, or <b>choose file</b></span>` +
        `<small>Parses tree, gear, skills, and weapon sets locally in your browser</small>` +
        `<input type="file" id="xmlFileInput" accept=".xml" hidden />` +
        `</div>`;

    const srvBadge = importUi.loading
      ? "scanning…"
      : !importUi.localAvailable
        ? "server offline"
        : `${importUi.builds.length} build${importUi.builds.length === 1 ? "" : "s"}`;
    const srvListHtml = importUi.loading
      ? `<p class="impHint">Scanning server PoB 2 Builds folder…</p>`
      : importUi.builds.length
        ? `<div class="impDirBar">` +
          `<span class="impDirPath" title="${esc(importUi.dir || "")}">${esc(shortenLocalDir(importUi.dir || ""))}</span>` +
          `<button class="ghostAct" data-a="importRefreshLocal" title="Rescan server PoB 2 Builds folder">↻ Rescan</button>` +
          `</div>` +
          `<div class="impList impServerList">` +
          importUi.builds
            .map((item) => {
              const metaParts = [];
              if (item.level) metaParts.push(`Lv ${item.level}`);
              if (item.ascendancy) metaParts.push(item.ascendancy);
              else if (item.className) metaParts.push(item.className);
              const metaStr = metaParts.join(" · ");
              const relTime = formatRelativeTime(item.updatedAt);
              const subParts = [item.filename];
              if (relTime) subParts.push(relTime);
              return (
                `<div class="impRow" data-pob-file="${esc(item.filename)}">` +
                `<div class="impRowMain">` +
                `<div class="impRowTop"><b>${esc(item.name)}</b>` +
                (metaStr ? `<span class="impMeta">${esc(metaStr)}</span>` : "") +
                `</div>` +
                `<div class="impSub">${esc(subParts.join(" · "))}</div>` +
                `</div>` +
                `<div class="impRowActs">` +
                `<button class="ghostAct accent" data-a="importLocalNew" data-v="${esc(item.filename)}"${importUi.busy ? " disabled" : ""}>Import</button>` +
                `<button class="ghostAct" data-a="importLocalUpdate" data-v="${esc(item.filename)}" title="Update ${esc(B.name)} in-place while preserving Playstyle settings"${importUi.busy ? " disabled" : ""}>Update current</button>` +
                `</div>` +
                `</div>`
              );
            })
            .join("") +
          `</div>`
        : `<div class="impEmpty">` +
          `<p>${importUi.localAvailable ? "No saved PoB 2 .xml builds found in Gnosis server Builds folders." : "Server PoB 2 folder scanning requires the local Exile Atlas workstation server."}</p>` +
          `<small>Server reads <code>POB_DIRECTORY</code> or <code>~/.local/share/poe2-builds</code> on the host running Exile Atlas.</small>` +
          `</div>`;

    const serverSectionHtml =
      `<div class="impServerSec">` +
      `<button class="impServerToggle" data-a="toggleServerFolder" aria-expanded="${importUi.serverExpanded ? "true" : "false"}">` +
      `<span class="impServerLeft">` +
      `<span class="impSecLabel">SERVER FOLDER (GNOSIS)</span>` +
      `<span class="impServerBadge">· ${esc(srvBadge)}</span>` +
      (importUi.dir ? `<span class="impServerPathMini">${esc(shortenLocalDir(importUi.dir))}</span>` : "") +
      `</span>` +
      `<span class="impServerChevron" aria-hidden="true">${importUi.serverExpanded ? "▾" : "▸"}</span>` +
      `</button>` +
      (importUi.serverExpanded ? `<div class="impServerBody">${srvListHtml}</div>` : "") +
      `</div>`;

    bodyHtml = folderSectionHtml + dropHtml + serverSectionHtml;
  } else if (importUi.tab === "url") {
    const prefill =
      importUi.urlValue ||
      (B?.syncSource && (B.syncSource.kind === "pobb.in" || B.syncSource.kind === "poe.ninja")
        ? B.syncSource.url || ""
        : "");
    bodyHtml =
      `<div class="impUrlWrap">` +
      `<label>Character or build URL` +
      `<input type="url" id="importUrlInput" placeholder="Paste poe.ninja character URL or pobb.in link…" value="${esc(prefill)}" autocomplete="off" />` +
      `</label>` +
      `<p class="impHint">Supports <code>https://pobb.in/&lt;id&gt;</code> and <code>https://poe.ninja/poe2/builds/&lt;league&gt;/character/&lt;account&gt;/&lt;name&gt;</code>. Saves the link on your build for 1-click <b>↻ Sync</b> in the sidebar.</p>` +
      `<div class="actions impUrlActs">` +
      `<button class="gold" data-a="importUrlNew"${importUi.busy ? " disabled" : ""}>${importUi.busy ? "Importing…" : "Import build"}</button>` +
      `<button class="ghostAct" data-a="importUrlUpdate" title="Update ${esc(B.name)} in-place while preserving Playstyle settings"${importUi.busy ? " disabled" : ""}>Update current</button>` +
      `</div>` +
      `</div>`;
  } else {
    bodyHtml =
      `<p class="impHint">Accepts PoB 2 (1.0) export codes, raw XML, single GGG character JSON, Atlas JSON, or a poe.ninja passive tree link. Never paste session cookies or access tokens.</p>` +
      area("raw", "") +
      `<input type="file" id="file" accept=".txt,.json,.xml">` +
      `<p id="err"></p>` +
      btn("Review import", "read", "", "gold");
  }

  const errHtml = importUi.error
    ? `<p id="impErr" class="impErr" role="alert">${esc(importUi.error)}</p>`
    : `<p id="impErr" class="impErr" hidden></p>`;

  modal("Import character or build", tabBar + `<div class="impBody">${bodyHtml}${errHtml}</div>`, "importDlg");

  if (importUi.tab === "local") {
    const wkInput = $("#webkitDirInput");
    if (wkInput) {
      wkInput.onchange = async (e) => {
        const files = e.target.files;
        if (!files || !files.length || typeof AtlasFolderSync === "undefined") return;
        importUi.folderLoading = true;
        importUi.error = "";
        renderImportModal();
        try {
          const res = await AtlasFolderSync.scanWebkitFiles(files);
          importUi.folderLinked = true;
          importUi.folderName = res.name;
          importUi.folderPermission = "granted";
          importUi.folderMode = "webkit";
          importUi.folderBuilds = res.builds;
        } catch (err) {
          importUi.error = err?.message || "Could not read selected folder.";
        } finally {
          importUi.folderLoading = false;
          if ($("dialog")?.open && $("dialog").classList.contains("importDlg")) {
            renderImportModal();
          }
        }
      };
    }
    const zone = $("#xmlDropZone");
    const fileInput = $("#xmlFileInput");
    if (zone && fileInput) {
      zone.onclick = (e) => {
        if (e.target !== fileInput) fileInput.click();
      };
      zone.onkeydown = (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          fileInput.click();
        }
      };
      zone.ondragover = (e) => {
        e.preventDefault();
        zone.classList.add("dragOver");
      };
      zone.ondragleave = () => zone.classList.remove("dragOver");
      zone.ondrop = async (e) => {
        e.preventDefault();
        zone.classList.remove("dragOver");
        const f = e.dataTransfer?.files?.[0];
        if (f) await parseDroppedXmlFile(f);
      };
      fileInput.onchange = async (e) => {
        const f = e.target.files?.[0];
        if (f) await parseDroppedXmlFile(f);
      };
    }
  } else if (importUi.tab === "url") {
    const inp = $("#importUrlInput");
    if (inp) {
      inp.oninput = () => {
        importUi.urlValue = inp.value;
        importUi.error = "";
        const errEl = $("#impErr");
        if (errEl) {
          errEl.textContent = "";
          errEl.hidden = true;
        }
      };
      inp.onkeydown = (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          actions.importUrlNew();
        }
      };
      inp.focus();
    }
  } else {
    const f = $("#file");
    if (f) {
      f.onchange = async (e) => {
        if (e.target.files[0]) $("#raw").value = await e.target.files[0].text();
      };
    }
  }
}

async function refreshSavedFolderState({ scanIfGranted = true } = {}) {
  if (typeof AtlasFolderSync === "undefined") return;
  importUi.autoSync = AtlasFolderSync.isAutoSyncEnabled();
  try {
    const saved = await AtlasFolderSync.getSavedFolder();
    importUi.folderLinked = Boolean(saved.linked);
    importUi.folderName = saved.name || "";
    importUi.folderPermission = saved.permission || "none";
    importUi.folderMode = saved.mode || "none";
    if (saved.linked && saved.permission === "granted" && scanIfGranted) {
      importUi.folderLoading = true;
      if ($("dialog")?.open && $("dialog").classList.contains("importDlg")) {
        renderImportModal();
      }
      importUi.folderBuilds = await AtlasFolderSync.scanFolder();
    } else if (!saved.linked) {
      importUi.folderBuilds = [];
    }
  } catch (err) {
    if (err?.code === "PERMISSION_REQUIRED") {
      importUi.folderPermission = "prompt";
    } else {
      importUi.error = err?.message || "Could not read linked folder.";
    }
  } finally {
    importUi.folderLoading = false;
    updateSyncButtonsUI();
    if ($("dialog")?.open && $("dialog").classList.contains("importDlg")) {
      renderImportModal();
    }
  }
}

async function handleLinkFolderAction() {
  if (typeof AtlasFolderSync === "undefined") return;
  const support = AtlasFolderSync.isSupported();
  if (!support.directoryPicker) {
    const wk = $("#webkitDirInput");
    if (wk) wk.click();
    return;
  }
  importUi.error = "";
  importUi.folderLoading = true;
  if ($("dialog")?.open && $("dialog").classList.contains("importDlg")) {
    renderImportModal();
  }
  try {
    const res = await AtlasFolderSync.pickFolder();
    importUi.folderLinked = true;
    importUi.folderName = res.name;
    importUi.folderPermission = "granted";
    importUi.folderMode = "handle";
    importUi.folderBuilds = res.builds;
    importUi.autoSync = AtlasFolderSync.isAutoSyncEnabled();
    ensureFolderAutoWatch();
  } catch (err) {
    if (err?.name !== "AbortError") {
      importUi.error = err?.message || "Could not link PoB 2 Builds folder.";
    }
  } finally {
    importUi.folderLoading = false;
    updateSyncButtonsUI();
    if ($("dialog")?.open && $("dialog").classList.contains("importDlg")) {
      renderImportModal();
    }
  }
}

async function handleReconnectFolderAction() {
  if (typeof AtlasFolderSync === "undefined") return;
  importUi.error = "";
  importUi.folderLoading = true;
  renderImportModal();
  try {
    const ok = await AtlasFolderSync.ensurePermission(true);
    if (!ok) {
      importUi.folderPermission = "prompt";
      importUi.error = "Folder permission was not granted. Click Reconnect to try again.";
    } else {
      importUi.folderPermission = "granted";
      importUi.folderBuilds = await AtlasFolderSync.scanFolder();
      AtlasFolderSync.resetWatchCursor();
      ensureFolderAutoWatch();
    }
  } catch (err) {
    importUi.error = err?.message || "Could not reconnect linked folder.";
  } finally {
    importUi.folderLoading = false;
    updateSyncButtonsUI();
    if ($("dialog")?.open && $("dialog").classList.contains("importDlg")) {
      renderImportModal();
    }
  }
}

async function handleRescanFolderAction() {
  if (typeof AtlasFolderSync === "undefined") return;
  importUi.error = "";
  importUi.folderLoading = true;
  renderImportModal();
  try {
    const ok = await AtlasFolderSync.ensurePermission(true);
    if (!ok) {
      importUi.folderPermission = "prompt";
    } else {
      importUi.folderPermission = "granted";
      importUi.folderBuilds = await AtlasFolderSync.scanFolder();
    }
  } catch (err) {
    importUi.error = err?.message || "Could not scan linked folder.";
  } finally {
    importUi.folderLoading = false;
    updateSyncButtonsUI();
    if ($("dialog")?.open && $("dialog").classList.contains("importDlg")) {
      renderImportModal();
    }
  }
}

async function handleUnlinkFolderAction() {
  if (typeof AtlasFolderSync === "undefined") return;
  await AtlasFolderSync.unlinkFolder();
  importUi.folderLinked = false;
  importUi.folderName = "";
  importUi.folderPermission = "none";
  importUi.folderMode = "none";
  importUi.folderBuilds = [];
  importUi.error = "";
  updateSyncButtonsUI();
  if ($("dialog")?.open && $("dialog").classList.contains("importDlg")) {
    renderImportModal();
  }
}

async function runBrowserFolderImport(relPath, mode = "new") {
  if (!relPath || importUi.busy || typeof AtlasFolderSync === "undefined") return;
  const matchesTarget = AtlasFolderSync.captureTarget(B);
  importUi.busy = true;
  importUi.error = "";
  renderImportModal();
  try {
    const granted = await AtlasFolderSync.ensurePermission(true);
    if (!granted) {
      throw new Error("Folder permission required — click Reconnect to read build XMLs.");
    }
    const res = await AtlasFolderSync.readBuildXml(relPath);
    const parsed = await parsePobXmlClient(res.xml, res.filename);
    if (!matchesTarget(B)) throw Error("Active build or linked folder changed. Sync cancelled.");
    const sourceMeta =
      importUi.folderMode === "handle"
        ? {
            kind: "browser-folder",
            relPath: res.relPath,
            filename: res.filename,
            folderName: res.folderName || importUi.folderName || "",
            lastModified: res.lastModified || 0,
            xmlDigest: res.xmlDigest,
            syncedAt: new Date().toISOString(),
          }
        : null;
    importUi.busy = false;
    if (mode === "update") {
      applySyncedToCurrent(parsed, sourceMeta);
    } else {
      importAsNewBuild(parsed, sourceMeta);
    }
    AtlasFolderSync.resetWatchCursor();
    ensureFolderAutoWatch();
  } catch (err) {
    importUi.busy = false;
    importUi.error = err?.message || "Failed to import build from linked folder.";
    if ($("dialog")?.open && $("dialog").classList.contains("importDlg")) {
      renderImportModal();
    }
  }
}

async function handleAutoSyncedFolderFile(res, matches) {
  if (syncInFlight || !res?.xml || B?.syncSource?.kind !== "browser-folder" ||
      res.relPath !== (B.syncSource.relPath || B.syncSource.filename) || !matches?.(B)) return false;
  syncInFlight = true;
  updateSyncButtonsUI();
  try {
    const parsed = await parsePobXmlClient(res.xml, res.filename);
    if (!matches(B)) return false;
    applySyncedToCurrent(
      parsed,
      {
        kind: "browser-folder",
        relPath: res.relPath,
        filename: res.filename,
        folderName: res.folderName || B.syncSource.folderName || "",
        lastModified: res.lastModified || 0,
        xmlDigest: res.xmlDigest,
        syncedAt: new Date().toISOString(),
      },
      { autoSync: true, keepModalOpen: true },
    );
    triggerSyncSuccessFlash();
    return true;
  } catch {
    // Retry transient half-written XML on the next poll.
    return false;
  } finally {
    syncInFlight = false;
    updateSyncButtonsUI();
  }
}

function ensureFolderAutoWatch() {
  if (typeof AtlasFolderSync === "undefined" || !AtlasFolderSync.startAutoWatch) return;
  AtlasFolderSync.startAutoWatch({
    getActiveBuild: () => B,
    onFileChanged: handleAutoSyncedFolderFile,
    intervalMs: AtlasFolderSync.DEFAULT_POLL_MS || 3000,
  });
}

async function fetchLocalPobList({ autoSwitchTab = false } = {}) {
  importUi.loading = true;
  importUi.error = "";
  if ($("dialog")?.open && $("dialog").classList.contains("importDlg")) {
    renderImportModal();
  }
  const hasBrowserFolderSupport =
    typeof AtlasFolderSync !== "undefined" &&
    AtlasFolderSync.isSupported &&
    (AtlasFolderSync.isSupported().directoryPicker ||
      AtlasFolderSync.isSupported().webkitDirectory);
  try {
    const res = await fetch("/api/import/pob-local", { cache: "no-store" });
    if (!res.ok) {
      importUi.localAvailable = false;
      importUi.builds = [];
      importUi.dir = null;
      if (autoSwitchTab && !importUi.userPickedTab && !hasBrowserFolderSupport) {
        importUi.tab = "code";
      }
    } else {
      const data = await res.json();
      importUi.localAvailable = true;
      importUi.dir = data?.dir || null;
      importUi.builds = Array.isArray(data?.builds) ? data.builds : [];
      if (autoSwitchTab && !importUi.userPickedTab && !hasBrowserFolderSupport) {
        importUi.tab = importUi.builds.length > 0 ? "local" : "url";
      }
    }
  } catch {
    importUi.localAvailable = false;
    importUi.builds = [];
    importUi.dir = null;
    if (autoSwitchTab && !importUi.userPickedTab && !hasBrowserFolderSupport) {
      importUi.tab = "code";
    }
  } finally {
    importUi.loading = false;
    if ($("dialog")?.open && $("dialog").classList.contains("importDlg")) {
      renderImportModal();
    }
  }
}

async function runLocalPobImport(filename, mode = "new") {
  if (!filename || importUi.busy) return;
  importUi.busy = true;
  importUi.error = "";
  renderImportModal();
  try {
    const res = await fetch("/api/import/pob-local", {
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ filename }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok || !data.build) {
      throw new Error(data?.error || `Failed to import ${filename} (HTTP ${res.status})`);
    }
    importUi.busy = false;
    if (mode === "update") {
      applySyncedToCurrent(data.build, data.source);
    } else {
      importAsNewBuild(data.build, data.source);
    }
  } catch (err) {
    importUi.busy = false;
    importUi.error = err?.message || "Failed to import local PoB 2 build.";
    if ($("dialog")?.open && $("dialog").classList.contains("importDlg")) {
      renderImportModal();
    }
  }
}

async function runUrlImport(mode = "new") {
  if (importUi.busy) return;
  const inp = $("#importUrlInput");
  const rawUrl = (inp ? inp.value : importUi.urlValue).trim();
  importUi.urlValue = rawUrl;
  if (!rawUrl) {
    importUi.error = "Paste a https://pobb.in/... or https://poe.ninja/... character URL.";
    renderImportModal();
    return;
  }
  importUi.busy = true;
  importUi.error = "";
  renderImportModal();
  try {
    const res = await fetch("/api/import/url", {
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: rawUrl }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok || !data.build) {
      throw new Error(data?.error || `Failed to import from URL (HTTP ${res.status})`);
    }
    importUi.busy = false;
    if (mode === "update") {
      applySyncedToCurrent(data.build, data.source);
    } else {
      importAsNewBuild(data.build, data.source);
    }
  } catch (err) {
    importUi.busy = false;
    importUi.error = err?.message || "Could not import build from that URL.";
    if ($("dialog")?.open && $("dialog").classList.contains("importDlg")) {
      renderImportModal();
    }
  }
}

async function syncCurrentBuild() {
  if (syncInFlight || !B?.syncSource?.kind) return;
  const matchesTarget = typeof AtlasFolderSync !== "undefined" && AtlasFolderSync.captureTarget(B);
  const src = B.syncSource;
  syncInFlight = true;
  updateSyncButtonsUI();
  try {
    if (src.kind === "browser-folder") {
      if (typeof AtlasFolderSync === "undefined") {
        throw new Error("Browser folder sync is unavailable in this session.");
      }
      const granted = await AtlasFolderSync.ensurePermission(true);
      if (!granted) {
        throw new Error(
          "Folder permission needed — open Import → PoB 2 Local and click Reconnect.",
        );
      }
      const res = await AtlasFolderSync.readBuildXml(src.relPath || src.filename);
      if (src.folderName && src.folderName !== res.folderName) throw Error("Linked folder changed.");
      const parsed = await parsePobXmlClient(res.xml, res.filename);
      if (!matchesTarget(B)) throw Error("Active build or linked folder changed. Sync cancelled.");
      applySyncedToCurrent(parsed, {
        kind: "browser-folder",
        relPath: res.relPath,
        filename: res.filename,
        folderName: res.folderName || src.folderName || "",
        lastModified: res.lastModified || 0,
        xmlDigest: res.xmlDigest,
        syncedAt: new Date().toISOString(),
      });
      AtlasFolderSync.resetWatchCursor();
      ensureFolderAutoWatch();
      triggerSyncSuccessFlash();
      return;
    }

    let res;
    if (src.kind === "pob-local") {
      res = await fetch("/api/import/pob-local", {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ filename: src.filename }),
      });
    } else if (src.kind === "pobb.in" || src.kind === "poe.ninja") {
      res = await fetch("/api/import/url", {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: src.url }),
      });
    } else {
      throw new Error("Unsupported sync source.");
    }
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok || !data.build) {
      throw new Error(data?.error || `Sync failed (HTTP ${res.status})`);
    }
    if (matchesTarget && !matchesTarget(B)) throw Error("Active build changed. Sync cancelled.");
    applySyncedToCurrent(data.build, data.source);
    triggerSyncSuccessFlash();
  } catch (err) {
    showToast(err?.message || "Could not sync character.", false);
  } finally {
    syncInFlight = false;
    updateSyncButtonsUI();
  }
}

async function quickSync() {
  if (syncInFlight) return;
  const matchesTarget = typeof AtlasFolderSync !== "undefined" && AtlasFolderSync.captureTarget(B);
  const cloudSignedIn = Boolean(
    typeof AtlasCloudSync !== "undefined" &&
      AtlasCloudSync.getConfig().configured &&
      AtlasCloudSync.getSession(),
  );
  let cloudPromise = null;
  if (cloudSignedIn) {
    cloudPromise = triggerQuietCloudSync({ showFeedback: false }).catch(() => null);
  }
  const src = B?.syncSource && B.syncSource.kind ? B.syncSource : null;

  // A watcher save may already be waiting, even without a browser handle.
  // If it replaced B, do not immediately import a second file over it.
  const original = B;
  if (typeof AtlasBridge !== "undefined" && AtlasBridge.pollProposals && !src?.url) {
    syncInFlight = true;
    updateSyncButtonsUI();
    try {
      await AtlasBridge.pollProposals();
      if (B !== original) return;
    } finally {
      syncInFlight = false;
      updateSyncButtonsUI();
    }
  }

  // 1. Active build already has a direct pullable syncSource -> re-sync immediately
  if (
    src &&
    (src.kind === "browser-folder" ||
      src.kind === "pob-local" ||
      src.kind === "pobb.in" ||
      src.kind === "poe.ninja")
  ) {
    return await syncCurrentBuild();
  }

  // 2. Check linked local PoB 2 Builds folder (AtlasFolderSync)
  if (src?.kind !== "bld-pob-watch" && typeof AtlasFolderSync !== "undefined" && AtlasFolderSync.getSavedFolder) {
    let saved = null;
    try {
      saved = await AtlasFolderSync.getSavedFolder();
    } catch {}
    if (B !== original) return;
    if (saved?.linked) {
      importUi.folderLinked = true;
      importUi.folderName = saved.name || "";
      importUi.folderPermission = saved.permission || "none";
      importUi.folderMode = saved.mode || "none";
      importUi.autoSync = AtlasFolderSync.isAutoSyncEnabled
        ? AtlasFolderSync.isAutoSyncEnabled()
        : true;
      syncInFlight = true;
      updateSyncButtonsUI();
      try {
        const granted = await AtlasFolderSync.ensurePermission(true);
        if (!granted) {
          importUi.folderPermission = "prompt";
          syncInFlight = false;
          updateSyncButtonsUI();
          importTree();
          showToast("Folder permission needed — click Reconnect to sync.", false);
          return;
        }
        importUi.folderPermission = "granted";
        const builds = await AtlasFolderSync.scanFolder();
        importUi.folderBuilds = builds;
        if (!builds.length) {
          syncInFlight = false;
          updateSyncButtonsUI();
          importTree();
          showToast(`No PoB 2 .xml builds found in ${saved.name || "linked folder"}.`, false);
          return;
        }
        const wantFile = src?.filename ? String(src.filename).toLowerCase() : "";
        const wantName = String(B?.name || "").trim().toLowerCase();
        const target =
          (wantFile && builds.find((b) => String(b.filename || "").toLowerCase() === wantFile)) ||
          (wantName && builds.find((b) => String(b.name || "").trim().toLowerCase() === wantName)) ||
          builds[0];
        const res = await AtlasFolderSync.readBuildXml(target.relPath || target.filename);
        const parsed = await parsePobXmlClient(res.xml, res.filename);
        if (B !== original || !matchesTarget(B)) throw Error("Active build or linked folder changed. Sync cancelled.");
        const sourceMeta =
          saved.mode === "handle"
            ? {
                kind: "browser-folder",
                relPath: res.relPath,
                filename: res.filename,
                folderName: res.folderName || saved.name || "",
                lastModified: res.lastModified || 0,
                xmlDigest: res.xmlDigest,
                syncedAt: new Date().toISOString(),
              }
            : null;
        applySyncedToCurrent(parsed, sourceMeta);
        AtlasFolderSync.resetWatchCursor();
        ensureFolderAutoWatch();
        triggerSyncSuccessFlash();
        return;
      } catch (err) {
        showToast(err?.message || "Could not sync from linked PoB 2 folder.", false);
        return;
      } finally {
        syncInFlight = false;
        updateSyncButtonsUI();
      }
    }
  }

  // 3. No linked browser folder: check server PoB 2 folder (/api/import/pob-local)
  syncInFlight = true;
  updateSyncButtonsUI();
  let serverBuilds = [];
  let serverAvailable = false;
  let serverDir = null;
  try {
    const res = await fetch("/api/import/pob-local", { cache: "no-store" });
    if (res.ok) {
      const data = await res.json().catch(() => null);
      serverAvailable = Boolean(data?.ok);
      serverDir = data?.dir || null;
      serverBuilds = Array.isArray(data?.builds) ? data.builds : [];
    }
  } catch {
    serverAvailable = false;
  } finally {
    syncInFlight = false;
    updateSyncButtonsUI();
  }

  if (B !== original) return;
  if (serverAvailable && serverBuilds.length > 0) {
    importUi.localAvailable = true;
    importUi.dir = serverDir;
    importUi.builds = serverBuilds;
    const watched = src?.kind === "bld-pob-watch";
    const watchedPath = syncPath(src?.sourcePath || src?.path);
    const target = watched
      ? serverBuilds.find(b => watchedPath && serverDir
          ? syncPath(serverDir + "/" + b.filename) === watchedPath
          : b.filename === (src.relPath || src.filename))
      : serverBuilds.find(b => b.name?.trim().toLowerCase() === B.name?.trim().toLowerCase()) || serverBuilds[0];
    if (target?.filename) {
      syncInFlight = true;
      updateSyncButtonsUI();
      try {
        const impRes = await fetch("/api/import/pob-local", {
          method: "POST",
          cache: "no-store",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ filename: target.filename }),
        });
        const impData = await impRes.json().catch(() => null);
        if (!impRes.ok || !impData?.ok || !impData.build) {
          throw new Error(impData?.error || `Sync failed (HTTP ${impRes.status})`);
        }
        if (B !== original || (matchesTarget && !matchesTarget(B))) return;
        applySyncedToCurrent(impData.build, watched ? { ...src, syncedAt: impData.source?.syncedAt } : impData.source);
        triggerSyncSuccessFlash();
        return;
      } catch (err) {
        showToast(err?.message || "Could not sync from server PoB 2 folder.", false);
        return;
      } finally {
        syncInFlight = false;
        updateSyncButtonsUI();
      }
    }
  }

  if (src?.kind === "bld-pob-watch") {
    showToast("Watched file unavailable. Save the build in PoB 2 or check the overlay Builds folder.", false);
    return;
  }
  // 4. No linked folder or server builds found
  if (cloudPromise) {
    const cloudRes = await cloudPromise;
    if (cloudRes?.ok) {
      triggerSyncSuccessFlash();
      showToast(`Cloud synced · ${cloudRes.buildCount} build${cloudRes.buildCount === 1 ? "" : "s"}`, false);
      return;
    }
  }
  importTree();
}

function importTree() {
  importUi.error = "";
  importUi.busy = false;
  importUi.droppedFile = null;
  importUi.userPickedTab = false;
  importUi.tab = "local";
  importUi.serverExpanded = false;
  renderImportModal();
  refreshSavedFolderState({ scanIfGranted: true });
  fetchLocalPobList({ autoSwitchTab: true });
}
const actions = {
  ...Lab.actions,
  ...Insights.actions,
  ...Connection.actions,
  ...(typeof AtlasBridge !== "undefined" ? AtlasBridge.actions : {}),
  configure: assumptions,
  optTab: (v) => {
    optTab = v;
    if (typeof previewSwapIdx !== "undefined") previewSwapIdx = -1;
    if (typeof previewSynergyIdx !== "undefined") previewSynergyIdx = -1;
    if (typeof previewWsSplitIdx !== "undefined") previewWsSplitIdx = -1;
    if (typeof clearSwapPreview === "function") clearSwapPreview();
    optimizeView();
  },
  paintMode: (v) => {
    const next = v === "set1" || v === "set2" ? v : "shared";
    paintMode = next;
    sel = null;
    preview = [];
    if (typeof invalidatePowerMap === "function") invalidatePowerMap();
    if (typeof BuildEval !== "undefined" && BuildEval.invalidateCache) BuildEval.invalidateCache();
    mapUI();
    if (typeof draw === "function" && page === "Tree") draw();
    if (isPanelVisible("Optimize") && optTab === "Weapon sets") optimizeView();
  },
  moveSharedToSet: (v) => {
    const [rawId, mode] = String(v || "").split(",");
    const id = Number(rawId);
    if (!Number.isInteger(id) || (mode !== "set1" && mode !== "set2")) return;
    if (typeof canMoveSharedNodeToSet === "function" && !canMoveSharedNodeToSet(id, mode)) {
      showToast("Cannot move this Shared node without breaking tree connectivity.", false);
      return;
    }
    const nm = N?.[id]?.name || "node";
    const lbl = mode === "set1" ? "Set I" : "Set II";
    sel = null;
    preview = [];
    change(() => {
      B.ids = B.ids.filter((i) => i !== id);
      B[mode] = (B[mode] || []).concat(id);
    });
    showToast(`Moved ${nm} → Weapon ${lbl}`, true);
  },
  setSkillWs: (v) => {
    const [rawIdx, ws] = String(v || "").split(",");
    const idx = Number(rawIdx);
    if (!Number.isInteger(idx) || !B.skills?.[idx]) return;
    const norm = typeof normalizeWeaponSetValue === "function" ? normalizeWeaponSetValue(ws) : ws;
    const skName = B.skills[idx][0];
    if (typeof previewWsSplitIdx !== "undefined") previewWsSplitIdx = -1;
    if (typeof clearSwapPreview === "function") clearSwapPreview();
    change(() => {
      if (typeof setSkillWeaponSet === "function") setSkillWeaponSet(B, idx, norm);
    });
    const lbl = norm === "set1" ? "Weapon Set I" : norm === "set2" ? "Weapon Set II" : "Both sets";
    showToast(`${skName} → ${lbl}`, true);
  },
  applyWsPreset: (v) => {
    const preset =
      typeof wsSplitPresets !== "undefined"
        ? wsSplitPresets.find((p) => p.id === v)
        : null;
    if (!preset) return;
    if (typeof previewWsSplitIdx !== "undefined") previewWsSplitIdx = -1;
    if (typeof clearSwapPreview === "function") clearSwapPreview();
    change(() => {
      const s1Set = new Set(preset.set1Skills || []);
      const s2Set = new Set(preset.set2Skills || []);
      for (let i = 0; i < (B.skills || []).length; i++) {
        const ws = s2Set.has(i) ? "set2" : s1Set.has(i) ? "set1" : "both";
        if (typeof setSkillWeaponSet === "function") setSkillWeaponSet(B, i, ws);
      }
    });
    showToast(`Applied preset: ${preset.label}`, true);
  },
  previewWsSplit: (v) => {
    const idx = Number(v);
    const plan = typeof wsSplitChoices !== "undefined" ? wsSplitChoices[idx] : null;
    if (!plan) return;
    if (previewWsSplitIdx === idx) {
      previewWsSplitIdx = -1;
      if (typeof clearSwapPreview === "function") clearSwapPreview();
    } else {
      previewWsSplitIdx = idx;
      if (typeof setWeaponSetPreview === "function") {
        setWeaponSetPreview(plan.preview?.set1Ids || [], plan.preview?.set2Ids || [], true);
      }
    }
    if (isPanelVisible("Optimize")) optimizeView();
  },
  applyWsSplit: (v) => {
    const idx = Number(v);
    const plan = typeof wsSplitChoices !== "undefined" ? wsSplitChoices[idx] : null;
    if (!plan) return;
    if (typeof previewWsSplitIdx !== "undefined") previewWsSplitIdx = -1;
    if (typeof clearSwapPreview === "function") clearSwapPreview();
    const assigns = typeof wsSplitLastAssignments !== "undefined" ? wsSplitLastAssignments : [];
    change(() => {
      B.ids = plan.nextSharedIds.slice();
      B.set1 = plan.nextSet1Ids.slice();
      B.set2 = plan.nextSet2Ids.slice();
      for (const a of assigns) {
        if (a && Number.isInteger(a.skillIdx) && ["set1", "set2", "both"].includes(a.weaponSet)) {
          if (typeof setSkillWeaponSet === "function") setSkillWeaponSet(B, a.skillIdx, a.weaponSet);
        }
      }
    });
    showToast(
      `Applied ${plan.pointsSwapped}-pt Weapon Set split (${plan.rotationDpsPct > 0 ? "+" : ""}${plan.rotationDpsPct}% Rotation DPS)`,
      true,
    );
  },
  clearWeaponSets: () => {
    if (!B.set1?.length && !B.set2?.length) return;
    if (typeof previewWsSplitIdx !== "undefined") previewWsSplitIdx = -1;
    if (typeof clearSwapPreview === "function") clearSwapPreview();
    change(() => {
      B.set1 = [];
      B.set2 = [];
    });
    showToast("Cleared Weapon Set I & II allocations", true);
  },
  synMech: (v) => {
    if (typeof synergyMechFilter !== "undefined") synergyMechFilter = v || "all";
    if (typeof previewSynergyIdx !== "undefined") previewSynergyIdx = -1;
    if (typeof clearSwapPreview === "function") clearSwapPreview();
    optimizeView();
  },
  previewSynergy: (v) => {
    const idx = Number(v);
    const pkg = typeof synergyChoices !== "undefined" ? synergyChoices[idx] : null;
    if (!pkg) return;
    if (previewSynergyIdx === idx) {
      previewSynergyIdx = -1;
      if (typeof clearSwapPreview === "function") clearSwapPreview();
    } else {
      previewSynergyIdx = idx;
      if (typeof setSwapPreview === "function") {
        setSwapPreview(pkg.removedNodes || [], pkg.addedNodes || [], true);
      }
    }
    if (isPanelVisible("Optimize")) optimizeView();
  },
  applySynergy: (v) => {
    const pkg = typeof synergyChoices !== "undefined" ? synergyChoices[Number(v)] : null;
    const res =
      typeof applySynergyPackageToBuild === "function"
        ? applySynergyPackageToBuild(B, pkg, typeof synergySkillIdx !== "undefined" ? synergySkillIdx : 0)
        : { ok: false, error: "Synergy helper unavailable." };
    if (!res.ok) {
      showToast(res.error || "Unable to apply package", false);
      return;
    }
    if (typeof previewSynergyIdx !== "undefined") previewSynergyIdx = -1;
    if (typeof clearSwapPreview === "function") clearSwapPreview();
    change(() => {
      B.ids = res.nextIds;
      B.skills = res.nextSkills;
    });
    const ptTxt =
      res.remCount && res.addCount
        ? `−${res.remCount} / +${res.addCount} pts`
        : res.addCount
          ? `+${res.addCount} pts`
          : "";
    const detail = [res.supportNote, ptTxt].filter(Boolean).join(" · ");
    showToast(`Applied synergy: ${res.title}${detail ? " (" + detail + ")" : ""}`, true);
  },
  ascBudget: (v) => {
    if (typeof ascCmpState !== "undefined") ascCmpState.budget = Number(v) === 4 ? 4 : 8;
    optimizeView();
  },
  ascScope: (v) => {
    if (typeof ascCmpState !== "undefined") ascCmpState.sameClassOnly = v === "same";
    optimizeView();
  },
  ascMetric: (v) => {
    if (typeof ascCmpState !== "undefined") {
      ascCmpState.metric = v === "dps" || v === "ehp" ? v : "combined";
    }
    optimizeView();
  },
  applyAscPath: (v) => {
    const entry = typeof ascCmpChoices !== "undefined" ? ascCmpChoices[Number(v)] : null;
    if (!entry || !entry.sameClass) return;
    const targetAsc = entry.ascendancy;
    const pathIds = (entry.bestPath || []).map((p) => p.id).filter((id) => N?.[id]?.a === targetAsc);
    if (typeof clearSwapPreview === "function") clearSwapPreview();
    if (paidAscendancy(pathIds, N) > 8) return;
    if (sel && N?.[sel]?.a && N[sel].a !== targetAsc) sel = null;
    change(() => {
      B.asc = targetAsc;
      B.ids = B.ids.filter((id) => !N?.[id]?.a).concat(pathIds);
    });
    showToast(`Switched to ${targetAsc} & applied ${paidAscendancy(pathIds, N)}-pt path`, true);
  },
  gearTab: (v) => {
    gearTab = v;
    if (typeof gearEditingSlot !== "undefined") gearEditingSlot = null;
    if (v !== "Unique ideas" && typeof gearUniqueTargetSlot !== "undefined") {
      gearUniqueTargetSlot = null;
    }
    gear();
  },
  gearInlineEdit: (v) => {
    if (typeof gearEditingSlot !== "undefined") {
      gearEditingSlot = gearEditingSlot === v ? null : v;
    }
    gear();
  },
  gearInlineCancel: () => {
    if (typeof gearEditingSlot !== "undefined") gearEditingSlot = null;
    gear();
  },
  gearInlineSave: (v) => {
    const slotKey = typeof canonicalGearSlot === "function" ? canonicalGearSlot(v) : v;
    const raw = $("#gearInlineText")?.value?.trim() || "";
    if (typeof gearEditingSlot !== "undefined") gearEditingSlot = null;
    change(() => {
      if (!B.gear || typeof B.gear !== "object") B.gear = {};
      if (raw) B.gear[slotKey] = raw;
      else delete B.gear[slotKey];
    });
    const lbl = typeof gearSlotMeta === "function" ? gearSlotMeta(slotKey).label : slotKey;
    showToast(raw ? `Equipped item in ${lbl}` : `Cleared ${lbl}`, true);
  },
  gearClearSlot: (v) => {
    const slotKey = typeof canonicalGearSlot === "function" ? canonicalGearSlot(v) : v;
    if (typeof gearEditingSlot !== "undefined" && gearEditingSlot === slotKey) {
      gearEditingSlot = null;
    }
    change(() => {
      if (B.gear && Object.hasOwn(B.gear, slotKey)) delete B.gear[slotKey];
    });
    const lbl = typeof gearSlotMeta === "function" ? gearSlotMeta(slotKey).label : slotKey;
    showToast(`Cleared ${lbl}`, true);
  },
  gearPickUnique: (v) => {
    const meta = typeof gearSlotMeta === "function" ? gearSlotMeta(v) : { key: v, uniqueBucket: "All slots" };
    gearTab = "Unique ideas";
    gearUniqueSlot = meta.uniqueBucket || "All slots";
    if (typeof gearUniqueTargetSlot !== "undefined") gearUniqueTargetSlot = meta.key;
    gearUniqueLimit = 30;
    if (typeof gearEditingSlot !== "undefined") gearEditingSlot = null;
    gear();
  },
  clearUniqueTarget: () => {
    if (typeof gearUniqueTargetSlot !== "undefined") gearUniqueTargetSlot = null;
    gear();
  },
  gearTargetRare: (v) => {
    const meta = typeof gearSlotMeta === "function" ? gearSlotMeta(v) : { rareSlot: "Ring I" };
    gearTab = "Rare targets";
    if (typeof gearRareSlot !== "undefined") gearRareSlot = meta.rareSlot || "Ring I";
    if (typeof gearEditingSlot !== "undefined") gearEditingSlot = null;
    gear();
  },
  equipRareTarget: () => {
    const res = typeof gearRareCache !== "undefined" ? gearRareCache?.result : null;
    const card = res?.shoppingCard;
    if (!card?.itemText) return;
    const targetSlot =
      typeof canonicalGearSlot === "function"
        ? canonicalGearSlot(res.gearSlot)
        : res.gearSlot;
    change(() => {
      if (!B.gear || typeof B.gear !== "object") B.gear = {};
      B.gear[targetSlot] = card.itemText;
    });
    const lbl = typeof gearSlotMeta === "function" ? gearSlotMeta(targetSlot).label : targetSlot;
    showToast(`Equipped ${card.title || "target rare"} to ${lbl}`, true);
  },
  rareBudget: (v) => {
    if (typeof gearRareBudget !== "undefined") {
      gearRareBudget = v === "league_start" || v === "endgame" ? v : "mid";
    }
    gear();
  },
  rareMetric: (v) => {
    if (typeof gearRareMetric !== "undefined") {
      gearRareMetric = v === "dps" || v === "ehp" || v === "max_hit" ? v : "combined";
    }
    gear();
  },
  compareRareTarget: () => {
    const res = typeof gearRareCache !== "undefined" ? gearRareCache?.result : null;
    const card = res?.shoppingCard;
    if (!card?.itemText) return;
    gearTab = "Compare";
    if (!isPanelVisible("Gear")) go("Gear");
    else gear();
    if (typeof GearCompare !== "undefined" && GearCompare.setSlotAndCandidate) {
      GearCompare.setSlotAndCandidate(res.gearSlot, card.itemText, card.title);
    }
  },
  lootVerdictSlot: (v) => {
    if (typeof lootVerdictState !== "undefined" && lootVerdictState?.rawText) {
      openLootVerdict(lootVerdictState.rawText, v);
    }
  },
  equipLootVerdict: () => {
    if (typeof lootVerdictState === "undefined" || !lootVerdictState) return;
    const { slot, rawText, swap } = lootVerdictState;
    const itemName = swap?.candidateName || "item";
    closeLootVerdict();
    change(() => {
      B.gear[slot] = rawText;
    });
    showToast(`Equipped ${itemName} to ${slot}`, true);
  },
  compareLootVerdict: () => {
    if (typeof lootVerdictState === "undefined" || !lootVerdictState) return;
    const { slot, rawText, swap } = lootVerdictState;
    closeLootVerdict();
    gearTab = "Compare";
    go("Gear");
    if (typeof GearCompare !== "undefined" && GearCompare.setSlotAndCandidate) {
      GearCompare.setSlotAndCandidate(slot, rawText, swap?.candidateName || "");
    }
  },
  closeLootVerdict: () => {
    if (typeof closeLootVerdict === "function") closeLootVerdict();
  },
  uniqueTier: (v) => {
    gearUniqueTier = v || "all";
    gearUniqueLimit = 30;
    gear();
  },
  gearFilterTag: (v, el) => {
    const tagId = String(v || "").trim().toLowerCase();
    if (!tagId) return;
    const fromPopover = Boolean(el && typeof el.closest === "function" && el.closest("#gearTagPopover"));
    if (typeof AtlasGearTags !== "undefined" && AtlasGearTags.hideKeywordPopover) {
      AtlasGearTags.hideKeywordPopover();
    }
    if (typeof gearTagFilter !== "undefined") {
      if (fromPopover) {
        gearTagFilter = tagId;
        if (gearTab !== "Unique ideas" && gearTab !== "Rare targets") {
          gearTab = "Unique ideas";
        }
      } else if (gearTab === "Equipped" || (gearTab !== "Unique ideas" && gearTab !== "Rare targets")) {
        gearTagFilter = tagId;
        gearTab = "Unique ideas";
      } else {
        gearTagFilter = gearTagFilter === tagId ? "" : tagId;
      }
    }
    gearUniqueLimit = 30;
    if (!isPanelVisible("Gear")) go("Gear");
    else gear();
  },
  clearGearTagFilter: () => {
    if (typeof gearTagFilter !== "undefined") gearTagFilter = "";
    gearUniqueLimit = 30;
    gear();
  },
  gearTagJumpTab: (v) => {
    if (v === "Unique ideas" || v === "Rare targets" || v === "Equipped" || v === "Compare") {
      gearTab = v;
      gearUniqueLimit = 30;
      gear();
    }
  },
  compareUnique: (v) => {
    const u = U[Number(v)];
    if (!u) return;
    const targetSlot =
      typeof defaultEquipSlotFor === "function" ? defaultEquipSlotFor(u[1]) : slots[0];
    const text =
      typeof BuildEval !== "undefined" && BuildEval.formatUniqueAsItemText
        ? BuildEval.formatUniqueAsItemText(u, { buildLevel: Number(B?.level) || 65 })
        : [u[0], u[2], ...u[3]].join("\n");
    gearTab = "Compare";
    if (!isPanelVisible("Gear")) go("Gear");
    else gear();
    if (typeof GearCompare !== "undefined" && GearCompare.setSlotAndCandidate) {
      GearCompare.setSlotAndCandidate(targetSlot, text, u[0]);
    }
  },
  trial: (v) => addBuild(trial[Number(v)]),
  analyze: () => {
    openOverlay("Stats");
    analyze();
  },
  overlay: (v) => toggleOverlay(v),
  closeOverlay: (v) => closeOverlay(v),
  closeAllOverlays: () => closeAllOverlays(),
  focusTab: (v) => {
    const [winId, tabKey] = String(v || "").split(":");
    if (winId && tabKey) focusTab(winId, tabKey);
  },
  detachTab: (v) => {
    const [winId, tabKey] = String(v || "").split(":");
    if (winId && tabKey) detachTab(winId, tabKey);
  },
  closeTab: (v) => {
    const [winId, tabKey] = String(v || "").split(":");
    if (winId && tabKey) closeTab(winId, tabKey);
  },
  toggleAside,
  toggleAsidePin,
  toggleFindList: () => typeof toggleFindList === "function" && toggleFindList(),
  clearSearch: () => typeof clearSearch === "function" && clearSearch(),
  resetDrawer: (v) => resetDrawerRect(v),
  expandDrawer: (v) => {
    const win = getWindowById(v) || getFocusedWindow();
    const k = win ? win.activeTab : drawer;
    if (!k) return;
    go(k, true);
  },
  goTree: () => go("Tree"),
  goFull: (v) => go(v, true),
  checkUpdates: () => appUpdates?.refresh(true),
  toggleMore: () => {
    moreOpen = !moreOpen;
    if (moreOpen && typeof powerMenuOpen !== "undefined") powerMenuOpen = false;
    render();
  },
  togglePowerMenu: () => {
    if (typeof powerMenuOpen === "undefined") return;
    powerMenuOpen = !powerMenuOpen;
    if (powerMenuOpen) {
      moreOpen = false;
      if (typeof closeFindList === "function") closeFindList();
    }
    mapUI();
  },
  closePowerMenu: () => {
    if (typeof powerMenuOpen === "undefined" || !powerMenuOpen) return;
    powerMenuOpen = false;
    mapUI();
  },
  powerMode: (v, el) => {
    if (typeof setPowerMode === "function") {
      setPowerMode(v, { keepMenuOpen: el?.dataset?.keepOpen === "1" });
    }
  },
  powerScale: (v, el) => {
    if (typeof setPowerScale === "function") {
      setPowerScale(v, { keepMenuOpen: el?.dataset?.keepOpen === "1" });
    }
  },
  rankSort: (v) => {
    if (typeof rankFinder === "undefined") return;
    rankFinder.sortBy = v || "dps_per_pt";
    if (typeof renderRankPopover === "function") renderRankPopover();
  },
  rankDist: (v) => {
    if (typeof rankFinder === "undefined") return;
    rankFinder.maxPoints = Number(v) || 0;
    if (typeof renderRankPopover === "function") renderRankPopover();
  },
  rankScope: (v) => {
    if (typeof rankFinder === "undefined") return;
    rankFinder.includeSmall = v === "all";
    if (typeof renderRankPopover === "function") renderRankPopover();
  },
  rankSelectNode: (v) => {
    const id = Number(v);
    if (!Number.isFinite(id)) return;
    const pathIds = rankedPaths.get(id) || (rankHoverId === id ? rankHoverPath : null);
    if (typeof clearRankHover === "function") clearRankHover();
    if (typeof locate === "function") locate(id, { keepRankPopover: true, pathIds });
  },
  optTopSort: (v) => {
    if (typeof optTopState === "undefined") return;
    optTopState.sortBy = v || "dps_per_pt";
    if (isPanelVisible("Optimize")) optimizeView();
  },
  optTopDist: (v) => {
    if (typeof optTopState === "undefined") return;
    optTopState.maxPoints = Number(v) || 0;
    if (isPanelVisible("Optimize")) optimizeView();
  },
  optTopScope: (v) => {
    if (typeof optTopState === "undefined") return;
    optTopState.includeSmall = v === "all";
    if (isPanelVisible("Optimize")) optimizeView();
  },
  optTopScale: (v) => {
    if (typeof optTopState === "undefined") return;
    optTopState.nodeOnly = v === "nodeOnly" || v === "total";
    if (isPanelVisible("Optimize")) optimizeView();
  },
  editFlowSplit: (_, el) => {
    const split = el.closest(".skillHeroCard").querySelector(".splitDetails");
    split.open = true;
    split.scrollIntoView({ block: "nearest" });
  },
  jewelLocate: v => focusJewelSocket(Number(v)),
  jewelRadius: v => selectJewelRadius(v),
  optTopLocate: (v) => {
    const id = Number(v);
    if (!Number.isFinite(id)) return;
    if (typeof clearRankHover === "function") clearRankHover();
    if (typeof locate === "function") locate(id);
  },
  hideToast,
  applySwap: (v) => {
    const swap = typeof swapChoices !== "undefined" ? swapChoices[Number(v)] : null;
    const res = applyOptimizerSwap(B, swap);
    if (!res.ok) {
      showToast(res.error, false);
      cached = null;
      if (isPanelVisible("Optimize")) optimizeView();
      return;
    }
    if (typeof clearSwapPreview === "function") clearSwapPreview();
    change(() => {
      B.ids = res.nextIds;
    });
    showToast(
      "Applied swap: −" +
        res.removedLabel +
        ", +" +
        res.addedLabel +
        " (−" +
        res.cutCount +
        " / +" +
        res.addCount +
        " pts)",
      true,
    );
  },
  previewSwap: (v) => {
    const idx = Number(v);
    const swap = typeof swapChoices !== "undefined" ? swapChoices[idx] : null;
    if (!swap) return;
    if (previewSwapIdx === idx) {
      previewSwapIdx = -1;
      if (typeof clearSwapPreview === "function") clearSwapPreview();
    } else {
      previewSwapIdx = idx;
      if (typeof setSwapPreview === "function") setSwapPreview(swap.cut, swap.add, true);
    }
    if (isPanelVisible("Optimize")) optimizeView();
  },
  applyCuts: () => {
    const cuts = cached?.result?.five;
    if (!cuts?.length) return;
    const res = applyOptimizerSwap(B, { cut: cuts, add: [] });
    if (!res.ok) {
      showToast(res.error, false);
      return;
    }
    if (typeof clearSwapPreview === "function") clearSwapPreview();
    change(() => {
      B.ids = res.nextIds;
    });
    showToast(
      "Trimmed " + res.cutCount + " passive point" + (res.cutCount === 1 ? "" : "s"),
      true,
    );
  },
  pinBaseline: () => {
    moreOpen = false;
    db.baseline = { ...structuredClone(B), pinnedAt: Date.now() };
    if (typeof statsUI !== "undefined") statsUI.compareTarget = "baseline";
    persist();
    render();
  },
  clearBaseline: () => {
    moreOpen = false;
    delete db.baseline;
    if (typeof statsUI !== "undefined" && statsUI.compareTarget === "baseline")
      statsUI.compareTarget = "none";
    persist();
    render();
  },
  openCompare: () => {
    if (typeof statsUI !== "undefined" && db.baseline)
      statsUI.compareTarget = "baseline";
    go("Stats");
  },
  openPlayability: () => {
    if (typeof Insights !== "undefined" && Insights.actions?.insightTab) {
      openOverlay("Insights", { resetScroll: true });
      Insights.actions.insightTab(0);
    } else {
      go("Insights");
    }
  },
  openRankFinder: () => {
    page = "Tree";
    if (typeof powerMenuOpen !== "undefined") {
      powerMenuOpen = true;
      moreOpen = false;
      if (typeof closeFindList === "function") closeFindList();
      mapUI();
    }
  },
  adjustRotation: () => {
    hideToast();
    actions.openPlaystyle();
  },
  contextAuto: () => updateContextPin(),
  contextPin: (key, button) => {
    const ps = BuildEval.getPlaystyle(B, { set: statsUI.set });
    const value = ps.states[key];
    if (typeof value !== "number") return updateContextPin(key, !value);
    modal(button.textContent.split(" · ")[0],
      '<form id="contextCount"><label>Scenario value<input type="number" min="0" required value="' +
      value + '"></label><button class="gold" type="submit">Pin value</button></form>');
    $("#contextCount").onsubmit = e => {
      e.preventDefault();
      const count = $("#contextCount input").valueAsNumber;
      closeModal();
      updateContextPin(key, count);
    };
  },
  openPlaystyle: () => {
    if (typeof skillsUI !== "undefined") skillsUI.tab = "playstyle";
    go("Skills");
  },
  skillsTab: (v) => {
    if (typeof skillsUI !== "undefined") {
      skillsUI.tab = v === "playstyle" ? "playstyle" : "gems";
    }
    skills();
    const body = host("Skills");
    if (body) body.scrollTop = 0;
  },
  enemyLevel: editEnemyLevel,
  resistPenalty: editResistPenalty,
  rageMode: (v) => setRageMode(v),
  statTab: (v) => {
    if (v === "playstyle") {
      if (typeof skillsUI !== "undefined") skillsUI.tab = "playstyle";
      go("Skills");
      return;
    }
    statsUI.tab = v === "skill" ? "skill" : "totals";
    statsView();
    const body = host("Stats");
    if (body) body.scrollTop = 0;
  },
  statCat: (v) => {
    statsUI.category = v || "all";
    statsView();
  },
  statSource: (v) => {
    statsUI.source = v;
    if (typeof invalidatePowerMap === "function") invalidatePowerMap();
    if (typeof renderDiffBar === "function") renderDiffBar();
    statsView();
    rerenderOtherOverlays("Stats");
  },
  statSet: (v) => {
    statsUI.set = v;
    if (typeof invalidatePowerMap === "function") invalidatePowerMap();
    if (typeof invalidateGearDeltaCache === "function") invalidateGearDeltaCache();
    if (typeof renderDiffBar === "function") renderDiffBar();
    if (typeof draw === "function" && page === "Tree") draw();
    statsView();
    rerenderOtherOverlays("Stats");
  },
  toggleContextDrawer: () => {
    statsUI.contextDrawerOpen = !statsUI.contextDrawerOpen;
    statsView();
  },
  openContextDrawer: () => {
    statsUI.contextDrawerOpen = true;
    statsView();
    const dr = $("#contextAdjustmentsDrawer");
    if (dr && typeof dr.scrollIntoView === "function") {
      dr.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  },
  openContextAdjustments: () => {
    statsUI.tab = "totals";
    statsUI.contextDrawerOpen = true;
    if (page === "Tree" && typeof openOverlay === "function") {
      openOverlay("Stats");
    } else {
      go("Stats");
    }
    setTimeout(() => {
      const dr = $("#contextAdjustmentsDrawer");
      if (dr && typeof dr.scrollIntoView === "function") {
        dr.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    }, 30);
  },
  toggleContextUnmodAll: () => {
    statsUI.contextUnmodShowAll = !statsUI.contextUnmodShowAll;
    statsView();
  },
  addUnmodeledKnob: (v) => {
    const idx = Number(v);
    if (!Number.isInteger(idx) || idx < 0) return;
    if (typeof AtlasEngine === "undefined" || !AtlasEngine.getUnmodeledMechanics) return;
    const unmod = AtlasEngine.getUnmodeledMechanics(B);
    const item = unmod.items?.[idx];
    if (!item) return;
    const knob = item.suggestedKnob || {
      kind: "more_multiplier",
      label: item.sourceName || "Unmodeled mechanic",
      defaultRange: [1.05, 1.15, 1.25],
    };
    const rng = Array.isArray(knob.defaultRange) ? knob.defaultRange : [1.05, 1.15, 1.25];
    const modIr = typeof AtlasModIR !== "undefined" ? AtlasModIR : AtlasEngine.getModIR?.();
    let baselineStats = null;
    if ((knob.kind || "more_multiplier") === "hit_count") {
      try {
        const ir = AtlasEngine.compileBuildIR(B);
        let aoeSum = 0;
        for (const list of [ir.passives, ir.items, ir.skills]) {
          for (const ent of list || []) {
            for (const eff of ent.effects || []) {
              if (eff.stat === "aoe" && typeof eff.value === "number" && Number.isFinite(eff.value)) {
                aoeSum += eff.value;
              }
            }
          }
        }
        baselineStats = { aoe: 100 + aoeSum };
      } catch {}
    }
    const candidate = {
      id: `knob_${String(item.sourceId || item.sourceName || idx).toLowerCase().replace(/[^a-z0-9]+/g, "_")}_${idx}`,
      kind: knob.kind || "more_multiplier",
      label: knob.label || `${item.sourceName}: ${item.category}`,
      author: "user",
      enabled: true,
      sourceType: item.sourceType || null,
      sourceId: item.sourceId != null ? String(item.sourceId) : null,
      sourceName: item.sourceName || null,
      sourceLine: item.line || "",
      targetSkill:
        Array.isArray(item.affectedSkills) && item.affectedSkills.length === 1
          ? item.affectedSkills[0]
          : null,
      low: Number(rng[0]),
      expected: Number(rng[1]),
      high: Number(rng[2]),
      ...(baselineStats ? { baselineStats } : {}),
      reason: item.line || "Added from ModIR unmodeled detector.",
    };
    const finalAssump =
      modIr?.validateAssumption
        ? (() => {
            const chk = modIr.validateAssumption(candidate);
            return chk.valid ? { ...chk.assumption, sourceLine: item.line || "" } : null;
          })()
        : candidate;
    if (!finalAssump) return;
    statsUI.contextDrawerOpen = true;
    change(() => {
      const list = Array.isArray(B.contextAssumptions) ? B.contextAssumptions.slice() : [];
      const existingIdx = list.findIndex((x) => x && x.id === finalAssump.id);
      if (existingIdx >= 0) list[existingIdx] = finalAssump;
      else list.push(finalAssump);
      B.contextAssumptions = list;
    });
    if (typeof showToast === "function") {
      showToast(`Added Context Adjustment: ${finalAssump.label}`, true);
    }
  },
  removeContextAssumption: (v) => {
    const idx = Number(v);
    if (!Number.isInteger(idx) || idx < 0) return;
    if (!Array.isArray(B.contextAssumptions) || !B.contextAssumptions[idx]) return;
    const removedLabel = B.contextAssumptions[idx].label || "Context Adjustment";
    change(() => {
      const list = B.contextAssumptions.slice();
      list.splice(idx, 1);
      if (list.length) B.contextAssumptions = list;
      else {
        delete B.contextAssumptions;
        delete B.includeContextInOptimizer;
      }
    });
    if (typeof showToast === "function") {
      showToast(`Removed Context Adjustment: ${removedLabel}`, true);
    }
  },
  resetSplit: (v) => {
    delete statsUI.splitOverrides[v];
    statsView();
  },
  inspectSkillDps: (v) => {
    statsUI.skillIdx = Number(v) || 0;
    statsUI.tab = "skill";
    if (typeof renderDiffBar === "function") renderDiffBar();
    statsView();
  },
  toggleAddSkill: () => {
    if (typeof skillsAddOpen !== "undefined") {
      skillsAddOpen = !skillsAddOpen;
      skillsAddQuery = "";
    }
    skills();
    if (typeof skillsAddOpen !== "undefined" && skillsAddOpen && $("#skAddSearch")) {
      $("#skAddSearch").focus();
    }
  },
  clearGemTagFilter: () => {
    if (typeof skillsTagFilter !== "undefined") skillsTagFilter = "";
    skills();
  },
  browseGemTagSkills: (v) => {
    if (typeof skillsTagFilter !== "undefined" && v) {
      skillsTagFilter = String(v).trim().toLowerCase();
    }
    if (typeof skillsAddOpen !== "undefined") {
      skillsAddOpen = true;
      skillsAddQuery = "";
    }
    skills();
    if ($("#skAddSearch")) $("#skAddSearch").focus();
  },
  quickAddSkill: (v) => {
    const g = G[Number(v)];
    if (!g) return;
    if (typeof skillsAddOpen !== "undefined") {
      skillsAddOpen = false;
      skillsAddQuery = "";
    }
    change(() => {
      B.skills.push([g[0]]);
    });
    showToast(`Added skill ${g[0]}`, true);
  },
  toggleSupPicker: (v) => {
    const idx = Number(v);
    if (typeof skillPickerIdx !== "undefined") {
      skillPickerIdx = skillPickerIdx === idx ? -1 : idx;
      skillPickerQuery = "";
      skillPickerTag = "";
      skillPickerShowAll = false;
      skillSwapPending = null;
    }
    skills();
    if (typeof skillPickerIdx !== "undefined" && skillPickerIdx === idx && $("#skSupSearch")) {
      $("#skSupSearch").focus({ preventScroll: true });
      $(".skSupPicker").scrollIntoView({ block: "nearest" });
    }
  },
  toggleSupport: (v) => {
    const [i, j] = v.split(",").map(Number);
    const supName = B.skills?.[i]?.[j];
    if (!supName) return;
    const low = supName.toLowerCase();
    let nowDisabled = false;
    change(() => {
      if (!Array.isArray(B.skillMeta)) B.skillMeta = [];
      const cur = B.skillMeta[i] ? { ...B.skillMeta[i] } : {};
      const list = Array.isArray(cur.disabled) ? cur.disabled.slice() : [];
      const pos = list.findIndex((x) => String(x || "").toLowerCase() === low);
      if (pos >= 0) {
        list.splice(pos, 1);
        nowDisabled = false;
      } else {
        list.push(supName);
        nowDisabled = true;
      }
      cur.disabled = list;
      B.skillMeta[i] = cur;
    });
    showToast(`${nowDisabled ? "Disabled" : "Enabled"} ${supName} on ${B.skills[i][0]}`, true);
  },
  removeSupport: (v) => {
    const [i, j] = v.split(",").map(Number);
    const supName = B.skills?.[i]?.[j];
    const skName = B.skills?.[i]?.[0];
    if (!supName || !j) return;
    change(() => {
      B.skills[i].splice(j, 1);
      if (Array.isArray(B.skillMeta) && B.skillMeta[i]?.disabled) {
        B.skillMeta[i] = {
          ...B.skillMeta[i],
          disabled: B.skillMeta[i].disabled.filter(
            (x) => String(x || "").toLowerCase() !== supName.toLowerCase(),
          ),
        };
      }
    });
    showToast(`Removed ${supName} from ${skName}`, true);
  },
  startSwapSupport: (v) => {
    const [skillIdx, gemIndex] = v.split(",").map(Number);
    if (typeof skillSwapPending !== "undefined") {
      skillSwapPending =
        skillSwapPending &&
        skillSwapPending.skillIdx === skillIdx &&
        skillSwapPending.gemIndex === gemIndex
          ? null
          : { skillIdx, gemIndex };
    }
    skills();
  },
  cancelSwapSupport: () => {
    if (typeof skillSwapPending !== "undefined") skillSwapPending = null;
    skills();
  },
  applySwapSupport: (v) => {
    const [i, j, k] = v.split(",").map(Number);
    const g = G[k];
    if (!g || !B.skills?.[i] || !B.skills[i][j]) return;
    if (
      g[2].includes("Lineage") &&
      B.skills.some((r, a) => r.some((s, b) => s === g[0] && (a !== i || b !== j)))
    ) {
      return showToast("Lineage support already linked on another skill.", false);
    }
    const oldName = B.skills[i][j];
    const skName = B.skills[i][0];
    if (typeof skillSwapPending !== "undefined") skillSwapPending = null;
    change(() => {
      B.skills[i][j] = g[0];
      if (Array.isArray(B.skillMeta) && B.skillMeta[i]?.disabled) {
        B.skillMeta[i] = {
          ...B.skillMeta[i],
          disabled: B.skillMeta[i].disabled.filter(
            (x) => String(x || "").toLowerCase() !== oldName.toLowerCase(),
          ),
        };
      }
    });
    showToast(`Swapped ${oldName} → ${g[0]} on ${skName}`, true);
  },
  soloSkill: (v) => {
    const idx = Number(v);
    if (!B.skills?.[idx]) return;
    const skName = B.skills[idx][0];
    change(() => {
      const curPs =
        typeof BuildEval !== "undefined" && BuildEval.getPlaystyle
          ? BuildEval.getPlaystyle(B)
          : { rotation: [] };
      const nextPs = structuredClone(curPs);
      nextPs.rotation = [{ skillIdx: idx, weight: 100 }];
      B.playstyle =
        typeof BuildEval !== "undefined" && BuildEval.normalizePlaystyle
          ? BuildEval.normalizePlaystyle(nextPs, B)
          : nextPs;
      statsUI.skillIdx = idx;
    });
    showToast(`Solo mode: 100% ${skName}`, true);
  },
  setMainSkill: (v) => {
    actions.soloSkill(v);
  },
  quickAddSupport: (v) => {
    const [i, k] = v.split(",").map(Number);
    const g = G[k];
    if (!g || !B.skills[i] || B.skills[i].length >= 6) return;
    if (g[1] !== "Support" || supportConflict(B.skills[i], g[0])) return;
    if (
      g[2].includes("Lineage") &&
      B.skills.some((r) => r.slice(1).includes(g[0]))
    )
      return showToast("Lineage support already linked.", false);
    const skName = B.skills[i][0];
    if (typeof skillPickerIdx !== "undefined") skillPickerIdx = -1;
    change(() => {
      B.skills[i].push(g[0]);
    });
    showToast(`Linked ${g[0]} to ${skName}`, true);
  },
  builds,
  go,
  apply,
  close: closeModal,
  pickAsc: (v) => {
    if (typeof selectAscendancy === "function") selectAscendancy(v);
  },
  fit,
  in: () => zoom(1.25),
  out: () => zoom(0.8),
  undo: () => {
    if (!past.length) return;
    if (typeof clearSwapPreview === "function") clearSwapPreview();
    step(past, future);
    showToast("Undid last change", false);
  },
  redo: () => {
    if (!future.length) return;
    if (typeof clearSwapPreview === "function") clearSwapPreview();
    step(future, past);
  },
  deselect: () => {
    sel = null;
    mapUI();
  },
  treeVariant: (v) => chooseTreeVariant(...v.split(",").map(Number)),
  node: (v) => locate(+v),
  new: () => edit(true),
  edit: () => edit(false),
  create: () => submit(true),
  editSave: () => submit(false),
  load: (v) => load(+v),
  wolf: () => addBuild(wolf()),
  clone: (v) => {
    let b = structuredClone(db.builds[v]);
    delete b.buildId;
    delete b.updatedAt;
    b.name += " · Copy";
    addBuild(b);
  },
  delete: (v) => {
    if (db.builds.length > 1 && confirm("Delete " + db.builds[v].name + "?")) {
      const removed = db.builds[+v];
      if (removed?.buildId && typeof AtlasCloudSync !== "undefined") {
        AtlasCloudSync.recordDeleteTombstone(removed.buildId);
      }
      db.builds.splice(+v, 1);
      load(Math.max(0, db.builds.indexOf(B)));
      scheduleCloudSync();
    }
  },
  shareBuild: (v, el) => {
    const target = db.builds[+v];
    if (target) copyShareLinkForBuild(target, el);
  },
  shareCurrent: (_v, el) => {
    if (B) copyShareLinkForBuild(B, el);
  },
  saveSharedBuild: () => saveSharedPreviewToBuilds(),
  dismissSharedBuild: () => dismissSharedPreview(),
  cloudEditConfig: () => {
    cloudUi.editingConfig = !cloudUi.editingConfig;
    cloudUi.error = "";
    cloudUi.notice = "";
    builds();
  },
  cloudSaveConfig: () => {
    if (typeof AtlasCloudSync === "undefined") return;
    const url = ($("#cloudUrlInput")?.value || "").trim();
    const anon = ($("#cloudAnonInput")?.value || "").trim();
    cloudUi.urlDraft = url;
    cloudUi.anonDraft = anon;
    cloudUi.error = "";
    cloudUi.notice = "";
    const res = AtlasCloudSync.saveLocalConfig({ supabaseUrl: url, supabaseAnonKey: anon });
    if (!res.ok) {
      cloudUi.error = res.error;
      cloudUi.expanded = true;
    } else {
      cloudUi.editingConfig = false;
      cloudUi.notice = "Supabase project connected. Sign in below to start syncing.";
    }
    builds();
  },
  cloudClearConfig: async () => {
    if (typeof AtlasCloudSync === "undefined") return;
    await AtlasCloudSync.signOut().catch(() => {});
    AtlasCloudSync.clearLocalConfig();
    cloudUi.editingConfig = false;
    cloudUi.expanded = false;
    cloudUi.error = "";
    cloudUi.notice = "";
    builds();
  },
  cloudSendMagicLink: async () => {
    if (typeof AtlasCloudSync === "undefined" || cloudUi.busy) return;
    const email = ($("#cloudEmailInput")?.value || "").trim();
    cloudUi.emailDraft = email;
    cloudUi.error = "";
    cloudUi.notice = "";
    cloudUi.busy = true;
    builds();
    try {
      const res = await AtlasCloudSync.sendMagicLink(email);
      if (res.ok) {
        cloudUi.notice = `Magic link sent to ${res.email} — open it on this device to sign in.`;
      } else {
        cloudUi.error = res.error || "Could not send magic link.";
      }
    } finally {
      cloudUi.busy = false;
      builds();
    }
  },
  cloudOAuth: (v) => {
    if (typeof AtlasCloudSync === "undefined") return;
    const url = AtlasCloudSync.getOAuthUrl(v);
    if (url) location.href = url;
  },
  cloudSyncNow: async () => {
    cloudUi.notice = "";
    await triggerQuietCloudSync({ showFeedback: true });
  },
  cloudSignOut: async () => {
    if (typeof AtlasCloudSync === "undefined") return;
    await AtlasCloudSync.signOut();
    cloudUi.notice = "Signed out. Local builds stay safely in this browser.";
    cloudUi.error = "";
    builds();
  },
  import: importTree,
  importTab: (v) => {
    if (v === "local" || v === "url" || v === "code") {
      importUi.tab = v;
      importUi.userPickedTab = true;
      importUi.error = "";
      renderImportModal();
      if (v === "local") {
        refreshSavedFolderState({ scanIfGranted: true });
        fetchLocalPobList({ autoSwitchTab: false });
      }
    }
  },
  importRefreshLocal: () => fetchLocalPobList({ autoSwitchTab: false }),
  importLocalNew: (v) => runLocalPobImport(v, "new"),
  importLocalUpdate: (v) => runLocalPobImport(v, "update"),
  folderLink: handleLinkFolderAction,
  folderReconnect: handleReconnectFolderAction,
  folderRescan: handleRescanFolderAction,
  folderToggleAuto: () => {
    if (typeof AtlasFolderSync === "undefined") return;
    importUi.autoSync = AtlasFolderSync.setAutoSyncEnabled(!importUi.autoSync);
    if (importUi.autoSync) ensureFolderAutoWatch();
    updateSyncButtonsUI();
    renderImportModal();
  },
  folderUnlink: handleUnlinkFolderAction,
  folderImportNew: (v) => runBrowserFolderImport(v, "new"),
  folderImportUpdate: (v) => runBrowserFolderImport(v, "update"),
  toggleServerFolder: () => {
    importUi.serverExpanded = !importUi.serverExpanded;
    renderImportModal();
  },
  importUrlNew: () => runUrlImport("new"),
  importUrlUpdate: () => runUrlImport("update"),
  importDroppedNew: () => {
    if (importUi.droppedFile?.build) {
      importAsNewBuild(importUi.droppedFile.build, null);
    }
  },
  importDroppedUpdate: () => {
    if (importUi.droppedFile?.build) {
      applySyncedToCurrent(importUi.droppedFile.build, null);
    }
  },
  importDroppedClear: () => {
    importUi.droppedFile = null;
    importUi.error = "";
    renderImportModal();
  },
  quickSync,
  syncBuild: quickSync,
  read: async () => {
    try {
      let s = $("#raw").value.trim();
      importReview(await readBuild(s));
    } catch (e) {
      $("#err").textContent = e.message;
    }
  },
  export: exchange,
  exportFile: () => download(B.name + ".json", JSON.stringify(B, null, 2)),
  copy: async (id) => {
    try {
      await navigator.clipboard.writeText($("#" + id).value);
    } catch {
      $("#" + id).select();
      document.execCommand("copy");
    }
    let el = $('[data-v="' + id + '"]');
    if (el) {
      let old = el.textContent;
      el.textContent = "Copied";
      setTimeout(() => (el.textContent = old), 1500);
    }
  },
  help: () =>
    modal(
      "Exile Atlas",
      '<p>Pan by dragging and pinch or scroll to zoom. Select a passive to preview a route, or refund points in red. Fit shows the allocation. Edit changes the class and point target.</p><p>Clone a build to compare under Stats. Tree links omit weapon sets, jewel contents and masteries. Attribute choices remain unassigned. Stats summarize passive modifiers only. Gem links are experimental.</p><p>Unofficial planner. Game data and artwork © Grinding Gear Games. PoE 2 1.0 snapshot from <a href="https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2" target="_blank">Path of Building Community</a>. <a href="credits.txt" target="_blank">License</a>.</p>',
    ),
  pick,
  drop: (v) => {
    const idx = +v;
    const skName = B.skills?.[idx]?.[0] || "skill";
    if (typeof skillPickerIdx !== "undefined") {
      if (skillPickerIdx === idx) skillPickerIdx = -1;
      else if (skillPickerIdx > idx) skillPickerIdx--;
    }
    if (typeof skillSwapPending !== "undefined") skillSwapPending = null;
    change(() => {
      B.skills.splice(idx, 1);
      if (Array.isArray(B.skillMeta)) B.skillMeta.splice(idx, 1);
      if (Array.isArray(B.skillDetails)) B.skillDetails.splice(idx, 1);
      if (B.playstyle?.rotationLocks) {
        B.playstyle.rotationLocks = Object.fromEntries(
          Object.entries(B.playstyle.rotationLocks)
            .filter(([i]) => +i !== idx)
            .map(([i, locked]) => [+i > idx ? +i - 1 : +i, locked]),
        );
      }
      if (B.playstyle && Array.isArray(B.playstyle.rotation)) {
        B.playstyle.rotation = B.playstyle.rotation
          .filter((r) => r.skillIdx !== idx)
          .map((r) => ({ ...r, skillIdx: r.skillIdx > idx ? r.skillIdx - 1 : r.skillIdx }));
      }
    });
    showToast(`Removed ${skName}`, true);
  },
  unlink: (v) => {
    let [i, j] = v.split(",");
    change(() => B.skills[i].splice(+j, 1));
    closeModal();
  },
  link: (v) => {
    let [i, j, k] = v.split(",").map(Number),
      g = G[k];
    if (
      j &&
      g[2].includes("Lineage") &&
      B.skills.some((r, a) =>
        r.some((s, b) => s === g[0] && (i !== a || j !== b)),
      )
    )
      return alert("Lineage support already linked.");
    change(() => {
      if (i < 0) B.skills.push([g[0]]);
      else B.skills[i][j] = g[0];
    });
    closeModal();
    if (page === "Library") go("Skills");
  },
  catalog: (v) => {
    libraryTag = null;
    catalog = v;
    term = category = "";
    limit = 45;
    render();
  },
  gear: (k) => equip(k, B.gear[k]),
  equip: (v) => {
    const u = U[Number(v)];
    if (!u) return;
    const [name, k, base, mods] = u;
    const explicitTarget =
      typeof gearUniqueTargetSlot !== "undefined" && gearUniqueTargetSlot
        ? gearUniqueTargetSlot
        : null;
    const targetSlot =
      explicitTarget ||
      (typeof defaultEquipSlotFor === "function"
        ? defaultEquipSlotFor(k)
        : slots.find((s) => s.toLowerCase().startsWith(k)) || slots[0]);
    const text =
      typeof BuildEval !== "undefined" && BuildEval.formatUniqueAsItemText
        ? BuildEval.formatUniqueAsItemText(u, { buildLevel: Number(B?.level) || 65 })
        : [name, base, ...mods].join("\n");
    if (typeof gearUniqueTargetSlot !== "undefined") gearUniqueTargetSlot = null;
    change(() => {
      if (!B.gear || typeof B.gear !== "object") B.gear = {};
      B.gear[targetSlot] = text;
    });
    if (explicitTarget) {
      gearTab = "Equipped";
      if (isPanelVisible("Gear")) gear();
    }
    const lbl = typeof gearSlotMeta === "function" ? gearSlotMeta(targetSlot).label : targetSlot;
    showToast(`Equipped ${name} to ${lbl}`, true);
  },
  clearItem: () => ($("#item").value = ""),
  saveItem: () => {
    change(() => (B.gear[$("#slot").value] = $("#item").value));
    closeModal();
    go("Gear");
  },
  support: (v) =>
    modal(
      "Link " + G[v][0],
      B.skills
        .map((s, i) =>
          s.length < 6 ? btn(esc(s[0]), "link", [i, s.length, v], "wide") : "",
        )
        .join("") || "<p>Add an active skill first.</p>",
    ),
  add: (v) => {
    change(() => B.skills.push([G[v][0]]));
    go("Skills");
  },
  find: (v) => {
    query.name = U[v][0];
    query.base = U[v][2];
    go("Trade");
  },
  tradeOpen: openTrade,
  saveSearch: () => {
    readSearch();
    db.searches.push({ ...query });
    persist();
    trade();
  },
  deleteSearch: (v) => {
    db.searches.splice(+v, 1);
    persist();
    trade();
  },
  loadSearch: (v) => {
    query = { ...db.searches[v] };
    trade();
  },
  paste: () =>
    modal(
      "Save listing",
      area("item", "") +
        input("Asking price", "price", 1, "number") +
        input("Currency", "unit", "Exalted Orb") +
        btn("Save listing", "saveListing", "", "gold"),
    ),
  saveListing: () => {
    let text = $("#item").value.trim();
    if (!text) return;
    db.listings.push({
      text,
      price: Math.max(0, +$("#price").value),
      currency: $("#unit").value,
    });
    persist();
    closeModal();
    trade();
  },
  equipListing: (v) => equip(slots[0], db.listings[v].text),
  removeListing: (v) => {
    db.listings.splice(+v, 1);
    persist();
    trade();
  },
  toggleHoverPin: () => {
    if (typeof isHoverPinned !== "function") return;
    if (typeof hoverClickPinned !== "undefined" && hoverClickPinned) {
      if (typeof unpinHoverTooltip === "function") unpinHoverTooltip(true);
    } else if (typeof pinHoverTooltip === "function") {
      pinHoverTooltip("click");
    }
  },
  download: () =>
    download(
      (db.filter.name.trim() || "Atlas") + ".filter",
      filterText(db.filter),
    ),
};
let overlayPercent = 95;
function initOverlayOpacity() {
  const native = window.EXILE_OVERLAY_MODE === "workstation" && window.exileOverlay;
  const key = "atlas-overlay-opacity";
  function apply(percent) {
    if (!Number.isFinite(percent)) return;
    overlayPercent = Math.min(100, Math.max(50, Math.round(percent)));
    document.documentElement.style.setProperty("--overlay-backdrop-opacity", overlayPercent / 100);
    const slider = $("#overlayOpacity");
    if (slider) {
      slider.value = overlayPercent;
      $(".overlayOpacity output").textContent = overlayPercent + "%";
    }
    try { localStorage.setItem(key, overlayPercent); } catch {}
  }
  if (native?.getOpacity) {
    document.documentElement.classList.add("nativeWorkstation");
    native.onOpacity(value => apply(value * 100));
    native.getOpacity().then(value => apply(value * 100));
  } else {
    try { apply(Number(localStorage.getItem(key) ?? 95)); } catch {}
  }
  document.addEventListener("input", event => {
    if (event.target.id !== "overlayOpacity") return;
    apply(event.target.valueAsNumber);
    native?.setOpacity?.(overlayPercent / 100);
  });
}

let appUpdates;
function initAppUpdates() {
  const native = window.EXILE_OVERLAY_MODE === "workstation" && window.exileOverlay;
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
  if (!native && !local) return;
  const pill = $("#updatePill");
  let web, overlay, timer, requestId = 0;
  function display() {
    const install = overlay?.status === "downloaded";
    const reload = web?.stagedSha && !["checking", "downloading"].includes(web.status);
    pill.hidden = !(install || reload);
    if (!pill.hidden) {
      pill.querySelector("span").textContent = install
        ? `Overlay v${overlay.version} ready`
        : `Update ready (${web.stagedShortSha})`;
      pill.querySelector("strong").textContent = install ? "Restart to update" : "Reload";
    }

    const output = $("#updateFeedback");
    if (!output || (!web && !overlay)) return;
    const busy = ["checking", "downloading"].includes(web?.status) ||
      ["checking", "available", "downloading"].includes(overlay?.status);
    $("#checkUpdates").disabled = busy;
    output.textContent = install || reload ? "Update ready above"
      : busy ? "Checking and downloading updates…"
      : web?.reason?.startsWith("Requires overlay") ? web.reason
      : web?.status === "error" || overlay?.status === "error" ? "Couldn’t check for updates. Try again later."
      : !web?.enabled && (!overlay || overlay.status === "disabled") ? "Updates require standalone mode."
      : "Up to date";
  }
  async function request(action, method) {
    const response = await fetch("/api/app/" + action, { method, cache: "no-store" });
    if (!response.ok) throw new Error("Update unavailable");
    return response.json();
  }
  async function refresh(manual = false) {
    clearTimeout(timer);
    const id = ++requestId;
    if (manual) {
      if (local) web = { ...web, status: "checking" };
      $("#checkUpdates").disabled = true;
      $("#updateFeedback").textContent = "Checking for updates…";
      native?.checkNativeUpdates?.().then(setNative, () => setNative({ status: "error" }));
    }
    if (local) {
      const response = await (manual ? request("check-updates", "POST") : request("update-status", "GET"))
        .catch(() => ({ ...web, status: "error" }));
      if (id !== requestId) return;
      web = response;
    }
    display();
    if (web?.enabled) {
      timer = setTimeout(refresh, ["checking", "downloading"].includes(web.status) ? 1500 : 30_000);
    }
  }
  function setNative(state) {
    overlay = state;
    display();
  }
  native?.onNativeUpdateState?.(setNative);
  native?.getNativeUpdateState?.().then(setNative, () => setNative({ status: "error" }));
  pill.onclick = async () => {
    pill.disabled = true;
    try {
      if (overlay?.status === "downloaded") {
        if (await native.restartToInstallUpdate()) return;
      } else {
        const result = await request("apply-web-update", "POST");
        if (result.status === "idle" && result.activeSource === "cached") return location.reload();
      }
    } catch { /* Keep the current page and its local state intact. */ }
    pill.disabled = false;
    showToast("Couldn’t apply the update. Check for updates again.");
    refresh();
  };
  refresh();
  window.addEventListener("focus", () => refresh());
  return { refresh, display };
}

async function start() {
  initOverlayOpacity();
  appUpdates = initAppUpdates();
  let glossaryData = null;
  let nodeTagsData = null;
  const gearTagsPromise =
    typeof AtlasGearTags !== "undefined" && AtlasGearTags.load
      ? AtlasGearTags.load("data/gear-tags.json").catch(() => null)
      : Promise.resolve(null);
  const gemTagsPromise =
    typeof AtlasGemTags !== "undefined" && AtlasGemTags.load
      ? AtlasGemTags.load("data/gem-tags.json").catch(() => null)
      : Promise.resolve(null);
  [T, G, U, classIDs, BASES, glossaryData, nodeTagsData] = await Promise.all([
    ...["tree", "gems", "items", "classes", "bases"].map((n) =>
      fetch(n + ".json" + (n === "tree" ? "?v=4" : "")).then((r) => r.json()),
    ),
    fetch("glossary.json")
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null),
    fetch("node-tags.json")
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null),
    gearTagsPromise,
    gemTagsPromise,
    // The tree can evaluate any saved build before the first overlay opens.
    // Load in parallel with tree data. The sidebar retries a failed request.
    AtlasEngine.ensureExtraData(["gemCurves"]).catch(() => null),
  ]);
  initTree();
  if (typeof AtlasTags !== "undefined" && AtlasTags.init && glossaryData) {
    AtlasTags.init({
      glossary: glossaryData,
      nodeTags: nodeTagsData,
      tree: T,
      gems: G,
      items: U,
    });
    if (typeof AtlasGemTags !== "undefined" && typeof AtlasGemTags.registerWithAtlasTags === "function") {
      AtlasGemTags.registerWithAtlasTags();
    }
  }
  if (typeof AtlasGearTags !== "undefined" && AtlasGearTags.syncWithAtlasTags) {
    AtlasGearTags.syncWithAtlasTags();
  }
  if (typeof AtlasEngine !== "undefined" && AtlasEngine.init) {
    AtlasEngine.init({
      tree: T,
      gems: G,
      items: U,
      bases: BASES,
      classes: classIDs,
      AtlasModIR: typeof AtlasModIR !== "undefined" ? AtlasModIR : null,
    });
  }
  try {
    db = JSON.parse(localStorage.getItem("atlas-v1"));
  } catch {}
  db ??= {
    builds: [wolf()],
    index: 0,
    listings: [],
    searches: [],
    filter: { ...defaults },
  };
  B = db.builds[db.index];
  for (const build of db.builds) migratePassiveTree(build);
  for (const build of db.builds) if (build.name === "Frostfang Wolf" && !("lab" in build)) build.lab = structuredClone(Research.examples);
  if (typeof AtlasCloudSync !== "undefined") {
    if (AtlasCloudSync.ensureBuildMetadata(db)) {
      try {
        localStorage.setItem("atlas-v1", JSON.stringify(db));
      } catch {}
    }
    primePersistedBuildHashes();
    AtlasCloudSync.initOnlineListener(getCloudSyncContext);
  }
  sync();
  asideState = loadAsideState();
  savedPanelRects = loadWindowPrefs();
  initOverlayInteractions();
  initGemTooltip();
  initTagTooltipSystem();
  if (typeof AtlasGearTags !== "undefined" && AtlasGearTags.initKeywordPopover) {
    AtlasGearTags.initKeywordPopover();
  }
  const lvEl = $("#lootVerdict");
  if (lvEl) {
    for (const ev of ["pointerdown", "wheel"]) {
      lvEl.addEventListener(ev, (e) => e.stopPropagation());
    }
  }
  window.addEventListener("paste", (e) => {
    if ($("dialog")?.open) return;
    if (
      typeof isEditableTarget === "function" &&
      (isEditableTarget(e.target) || isEditableTarget(document.activeElement))
    ) {
      return;
    }
    const text = e.clipboardData?.getData("text/plain") || "";
    if (typeof looksLikePoeItemText === "function" && looksLikePoeItemText(text)) {
      e.preventDefault();
      if (typeof openLootVerdict === "function") openLootVerdict(text);
    }
  });
  const bindRankHover = (container) => {
    if (!container) return;
    container.addEventListener("pointerover", (e) => {
      const row = e.target.closest?.("[data-rank-hover]");
      if (!row || typeof setRankHover !== "function") return;
      const nid = Number(row.dataset.rankHover);
      if (!Number.isFinite(nid)) return;
      const rawPath = row.dataset.rankPath || "";
      const pathIds = rawPath
        ? rawPath.split(",").map(Number).filter(Number.isFinite)
        : null;
      setRankHover(nid, pathIds);
    });
    container.addEventListener("pointerout", (e) => {
      const row = e.target.closest?.("[data-rank-hover]");
      if (!row || typeof clearRankHover !== "function") return;
      const related = e.relatedTarget?.closest?.("[data-rank-hover]");
      if (!related) clearRankHover();
    });
  };
  document.addEventListener("toggle", e => {
    if (e.target.id === "jewelRanker" && e.target.open) renderJewelRanks();
  }, true);
  document.addEventListener("change", e => {
    if (e.target.matches("[data-jewel-options]")) selectJewelRadius(e.target.value);
  });
  bindRankHover($("#rankPopover"));
  bindRankHover($("#sidebar"));
  bindRankHover($("#overlayLayer"));
  bindRankHover($("#page"));
  document.addEventListener("click", (e) => {
    if (moreOpen && (!e.target.closest(".moreWrap") || e.target.closest("a.moreMenuLink"))) {
      moreOpen = false;
      render();
    }
    if (
      typeof powerMenuOpen !== "undefined" &&
      powerMenuOpen &&
      !e.target.closest("#findCluster") &&
      !e.target.closest("#powerLegend") &&
      !e.target.closest("#tip")
    ) {
      powerMenuOpen = false;
      if (page === "Tree") mapUI();
    }
    if (
      typeof ascPickerOpen !== "undefined" &&
      ascPickerOpen &&
      !e.target.closest("#ascPicker") &&
      e.target !== $("#map canvas")
    ) {
      closeAscPicker();
    }
    if (
      typeof isReceiptPopoverOpen === "function" &&
      isReceiptPopoverOpen() &&
      !e.target.closest("#receiptPopover") &&
      !e.target.closest("[data-receipt-trigger]")
    ) {
      closeReceiptPopover();
    }
    let el = e.target.closest("[data-a]");
    if (["builds", "context"].includes(el?.dataset.a)) dismissUnpinnedCard();
    if (el) actions[el.dataset.a]?.(el.dataset.v, el);
  });
  document.addEventListener("keydown", (e) => {
    if ($("dialog").open) return;
    if (e.key === "Escape") {
      if (typeof hideGemTooltip === "function") hideGemTooltip();
      if (
        (typeof AtlasTagUI !== "undefined" && AtlasTagUI.isOpen && AtlasTagUI.isOpen()) ||
        (typeof isHoverPinned === "function" && isHoverPinned())
      ) {
        if (typeof closeAllTagCards === "function") closeAllTagCards(true);
        if (typeof unpinHoverTooltip === "function") unpinHoverTooltip(true);
        return;
      }
      if (typeof isReceiptPopoverOpen === "function" && isReceiptPopoverOpen()) {
        closeReceiptPopover();
        return;
      }
      if (typeof lootVerdictState !== "undefined" && lootVerdictState) {
        closeLootVerdict();
        return;
      }
      if (typeof powerMenuOpen !== "undefined" && powerMenuOpen) {
        powerMenuOpen = false;
        if (page === "Tree") mapUI();
        return;
      }
      if (typeof ascPickerOpen !== "undefined" && ascPickerOpen) {
        closeAscPicker();
        return;
      }
      if (moreOpen) {
        moreOpen = false;
        render();
        return;
      }
      if (page === "Tree" && (jewelHover != null || N[sel]?.k === "socket")) {
        jewelHover = null;
        if (N[sel]?.k === "socket") sel = null;
        mapUI();
        return;
      }
      if (page === "Tree" && overlayWindows.length > 0) {
        if (e.shiftKey) closeAllOverlays();
        else closeOverlay();
        return;
      }
    }
    if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
    if (page === "Tree" && overlayWindows.length === 0 && e.key === "/") {
      e.preventDefault();
      search.focus();
    }
    if ((e.ctrlKey || e.metaKey) && e.key === "z") {
      e.preventDefault();
      e.shiftKey ? actions.redo() : actions.undo();
    }
  });
  render();
  if (!active.has(sel)) fit();
  Connection.check();
  window.addEventListener("focus",Connection.check);
  if (typeof AtlasBridge !== "undefined" && AtlasBridge.init) {
    AtlasBridge.init();
  }
  ensureFolderAutoWatch();
  refreshSavedFolderState({ scanIfGranted: false });

  // Cloud Sync auth callback (#access_token=... or ?code=...) & Zero-Backend #build= share links
  if (typeof AtlasCloudSync !== "undefined") {
    try {
      const authCb = await AtlasCloudSync.parseAuthCallback(location.href);
      if (authCb?.handled) {
        try {
          const cleanUrl = new URL(location.href);
          if (authCb.clearHash) cleanUrl.hash = "";
          if (authCb.clearCode) cleanUrl.searchParams.delete("code");
          history.replaceState(null, "", cleanUrl.pathname + cleanUrl.search + cleanUrl.hash);
        } catch {}
        if (authCb.ok) {
          showToast(`Signed in as ${authCb.session?.user?.email || "Cloud Sync"}`, false);
          triggerQuietCloudSync({ showFeedback: false });
        } else if (authCb.error) {
          showToast(authCb.error, false);
        }
      }
    } catch {}

    if (location.hash && location.hash.startsWith("#build=")) {
      await handleShareHash(location.hash);
    }
    window.addEventListener("hashchange", () => {
      if (location.hash && location.hash.startsWith("#build=")) {
        handleShareHash(location.hash);
      }
    });

    if (AtlasCloudSync.getConfig().configured && AtlasCloudSync.getSession()) {
      triggerQuietCloudSync({ showFeedback: false });
    }
  }
}
if (!window.EXILE_OVERLAY_STANDALONE) {
  start().catch(
    (e) => (document.body.textContent = "Unable to load planner. " + e.message),
  );
}
