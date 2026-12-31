const cv = $("canvas"),
  ctx = cv.getContext("2d"),
  sprite = new Image(),
  search = $("#find input");
let X = 7780,
  Y = -4510,
  Z = innerWidth < 800 ? 0.21 : 0.29,
  W,
  H,
  DPR = 1,
  sel = null,
  high = new Set(),
  searchMatches = [],
  resultsOpen = false,
  swapCut = new Set(),
  swapAdd = new Set(),
  wsPreviewSet1 = new Set(),
  wsPreviewSet2 = new Set(),
  preview = [],
  visible = [],
  frame,
  powerMode = "off",
  powerPerPoint = true,
  powerMenuOpen = false,
  powerMapCache = null,
  rankFinder = {
    sortBy: "dps_per_pt",
    maxPoints: 0,
    includeSmall: false,
  },
  rankHoverId = null,
  rankHoverPath = [],
  ascPickerOpen = false,
  ascControlHover = null,
  ascControls = [],
  ascTitleBox = null,
  ascTransformCache = new Map(),
  ascTransformTreeRef = null,
  edgeCurveCache = null,
  edgeCurveTreeRef = null,
  treeEdges = [];

const DEFAULT_ORBIT_RADII = [0, 82, 162, 335, 493, 662, 846, 251, 1080, 1322];
const STRAIGHT_ORBIT_SENTINEL = 2147483647;

function edgeCurveKey(u, v) {
  return u < v ? `${u}:${v}` : `${v}:${u}`;
}

function normSignedAngle(a) {
  let x = a;
  while (x <= -Math.PI) x += Math.PI * 2;
  while (x > Math.PI) x -= Math.PI * 2;
  return x;
}

function toPoB2OrbitAngle(canvasAngle) {
  let p = canvasAngle + Math.PI / 2;
  while (p < 0) p += Math.PI * 2;
  while (p >= Math.PI * 2) p -= Math.PI * 2;
  return p;
}

/**
 * Exact PoB 2 PassiveTree.lua BuildConnector arc math for a single undirected edge.
 * `connOrbit` is sign-normalized to the canonical direction `lo -> hi` (`lo.id < hi.id`).
 */
function computePoB2EdgeCurve(nodeA, nodeB, connOrbit = 0, orbitRadii = DEFAULT_ORBIT_RADII, groups = null) {
  if (!nodeA || !nodeB || nodeA.id === nodeB.id) return null;
  if (nodeA.a !== nodeB.a || nodeA.k === "start" || nodeB.k === "start") return null;
  const lo = nodeA.id < nodeB.id ? nodeA : nodeB;
  const hi = nodeA.id < nodeB.id ? nodeB : nodeA;
  const radii = Array.isArray(orbitRadii) && orbitRadii.length ? orbitRadii : DEFAULT_ORBIT_RADII;

  // Case 1: Explicit non-zero connection.orbit (positive or negative radius arc through lo & hi)
  if (connOrbit && connOrbit !== 0) {
    const absOrbit = Math.abs(connOrbit);
    // Out-of-range sentinel (e.g. 2147483647) forces a straight line even on same-group same-orbit
    if (absOrbit >= radii.length || absOrbit === STRAIGHT_ORBIT_SENTINEL) return null;
    const r = radii[absOrbit];
    if (!(r > 0)) return null;
    const dx = hi.x - lo.x;
    const dy = hi.y - lo.y;
    const dist = Math.hypot(dx, dy);
    if (!(dist > 1e-6) || dist >= r * 2) return null;
    const perp = Math.sqrt(Math.max(0, r * r - (dist * dist) / 4)) * (connOrbit > 0 ? 1 : -1);
    const cx = lo.x + dx / 2 + perp * (dy / dist);
    const cy = lo.y + dy / 2 - perp * (dx / dist);
    const startAngle = Math.atan2(lo.y - cy, lo.x - cx);
    const endAngle = Math.atan2(hi.y - cy, hi.x - cx);
    const diff = normSignedAngle(endAngle - startAngle);
    const absSpan = Math.abs(diff);
    if (!(absSpan > 1e-6) || absSpan > Math.PI + 1e-6) return null;
    const errLo = Math.abs(Math.hypot(lo.x - cx, lo.y - cy) - r);
    const errHi = Math.abs(Math.hypot(hi.x - cx, hi.y - cy) - r);
    return {
      cx,
      cy,
      r,
      startAngle,
      endAngle,
      ccw: diff < 0,
      startCos: Math.cos(startAngle),
      startSin: Math.sin(startAngle),
      span: Math.min(Math.PI, absSpan),
      maxErr: Math.max(errLo, errHi),
      source: "pob2_orbit",
      connOrbit,
    };
  }

  // Case 2: connOrbit === 0 and both nodes share the same group & non-zero orbit -> group orbit arc
  if (lo.g != null && lo.g === hi.g && lo.o != null && lo.o === hi.o && lo.o > 0) {
    const r = radii[lo.o];
    const grp = groups ? groups[lo.g] || groups[String(lo.g)] : null;
    if (!(r > 0) || !grp || grp.length < 2) return null;
    const cx = grp[0];
    const cy = grp[1];
    const errLo = Math.abs(Math.hypot(lo.x - cx, lo.y - cy) - r);
    const errHi = Math.abs(Math.hypot(hi.x - cx, hi.y - cy) - r);
    if (errLo > 2.0 || errHi > 2.0) return null;
    let a1 = Math.atan2(lo.y - cy, lo.x - cx);
    let a2 = Math.atan2(hi.y - cy, hi.x - cx);
    let p1 = toPoB2OrbitAngle(a1);
    let p2 = toPoB2OrbitAngle(a2);
    if (p1 > p2) {
      [a1, a2] = [a2, a1];
      [p1, p2] = [p2, p1];
    }
    let arcAngle = p2 - p1;
    if (arcAngle >= Math.PI - 1e-3) {
      [a1, a2] = [a2, a1];
      arcAngle = Math.PI * 2 - arcAngle;
    }
    if (!(arcAngle > 1e-6) || arcAngle > Math.PI + 2e-3) return null;
    return {
      cx,
      cy,
      r,
      startAngle: a1,
      endAngle: a2,
      ccw: false,
      startCos: Math.cos(a1),
      startSin: Math.sin(a1),
      span: Math.min(Math.PI, arcAngle),
      maxErr: Math.max(errLo, errHi),
      source: "pob2_group_orbit",
      connOrbit: 0,
    };
  }

  return null;
}

function isOnlyImageNode(n) {
  if (!n) return true;
  if (n.oi === 1) return true;
  return n.k === "small" && (n.name || n.d?.[0] || "").endsWith(" Mastery");
}

function buildTreeEdgeCurves(nodesMap, treeData) {
  const curves = new Map();
  if (!nodesMap) return curves;
  const td = treeData || (typeof T !== "undefined" ? T : null);
  const orbitRadii = td?.orbitRadii || DEFAULT_ORBIT_RADII;
  const groups = td?.groups || null;
  const edgeOrbits = td?.edgeOrbits || null;
  const seen = new Set();

  for (const n of Object.values(nodesMap)) {
    if (!n || n.k === "start" || isOnlyImageNode(n)) continue;
    const edges = n.e ? (Array.isArray(n.e) ? n.e : [...n.e]) : [];
    for (let k = 0; k < edges.length; k++) {
      const to = edges[k];
      if (to === n.id) continue;
      const m = nodesMap[to];
      if (!m || m.a !== n.a || m.k === "start" || isOnlyImageNode(m)) continue;
      const key = edgeCurveKey(n.id, m.id);
      if (seen.has(key)) continue;
      seen.add(key);
      const connOrbit = edgeOrbits && Object.hasOwn(edgeOrbits, key) ? edgeOrbits[key] : 0;
      const curve = computePoB2EdgeCurve(n, m, connOrbit, orbitRadii, groups);
      if (curve) {
        if (n.a) {
          const tr = getAscTransform(n.a);
          if (!tr) continue;
          curve.cx = (curve.cx - tr.cx) * tr.scale + tr.offsetX;
          curve.cy = (curve.cy - tr.cy) * tr.scale + tr.offsetY;
          curve.r *= tr.scale;
          curve.maxErr *= tr.scale;
        }
        curves.set(key, curve);
      }
    }
  }

  return curves;
}

// World-space bounds are independent of pan and zoom. Include each cardinal
// angle swept by the arc, even when both endpoints are outside the viewport.
function edgeBounds(a, b, curve) {
  const u = nodeWorldPos(a), v = nodeWorldPos(b);
  const xs = [u.x, v.x], ys = [u.y, v.y];
  if (curve) {
    for (let i = 0; i < 4; i++) {
      const angle = i * Math.PI / 2;
      const sweep = (curve.ccw ? -1 : 1) * normSignedAngle(angle - curve.startAngle);
      if (sweep < 0 || sweep > curve.span) continue;
      xs.push(curve.cx + curve.r * Math.cos(angle));
      ys.push(curve.cy + curve.r * Math.sin(angle));
    }
  }
  return { a, b, left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
}

function ensureEdgeCurveCache() {
  if (!N) return null;
  if (edgeCurveCache && edgeCurveTreeRef === T) return edgeCurveCache;
  edgeCurveCache = buildTreeEdgeCurves(N, T);
  treeEdges = [];
  for (const a of L) {
    for (const id of a.e) {
      if (id <= a.id) continue;
      const b = N[id];
      if (a.a !== b.a && !(a.k === "start" && b.k === "start")) continue;
      treeEdges.push(edgeBounds(a, b, edgeCurveCache.get(edgeCurveKey(a.id, id))));
    }
  }
  edgeCurveTreeRef = T;
  return edgeCurveCache;
}

function buildEdgeCurve(nodeA, nodeB) {
  if (!nodeA || !nodeB || nodeA.id === nodeB.id) return null;
  const cache = ensureEdgeCurveCache();
  if (!cache) return null;
  return cache.get(edgeCurveKey(nodeA.id, nodeB.id)) || null;
}

function strokeEdge(c, a, b, sxFn, syFn) {
  if (!a || !b || a.id === b.id) return;
  const curve = buildEdgeCurve(a, b);
  if (curve) {
    const scx = (curve.cx - X) * Z + W / 2;
    const scy = (curve.cy - Y) * Z + H / 2;
    const sr = curve.r * Z;
    c.moveTo(scx + curve.startCos * sr, scy + curve.startSin * sr);
    c.arc(scx, scy, sr, curve.startAngle, curve.endAngle, curve.ccw);
  } else {
    c.moveTo(sxFn(a), syFn(a));
    c.lineTo(sxFn(b), syFn(b));
  }
}

/**
 * Matches PoB 2 PassiveSpec:IsNodeVariantVisible(node) so mutually-exclusive
 * variantRequirement nodes (e.g. Duelist Master at Arms Warband branches) never
 * stack on top of each other at the same coordinates.
 */
function isNodeVariantVisible(n, activeSet = typeof active !== "undefined" ? active : null, nodesMap = typeof N !== "undefined" ? N : null) {
  if (!n?.vr) return true;
  const build = activeSet === active ? B : { ids: activeSet || [] };
  return variantVisible(n, build, nodesMap);
}

let lastTreeContext = "", rankedPaths = new Map(), selectedRankPath = null;
function refreshTreeContext() {
  selectedRankPath = null;
  rankedPaths.clear();
  if (rankHoverId != null && String(rankHoverPath) !== String(routeForMode(rankHoverId))) clearRankHover();
  if (swapCut.size || swapAdd.size || wsPreviewSet1.size || wsPreviewSet2.size) clearSwapPreview();
  const context = JSON.stringify([B.cls, B.asc, B.variants]);
  if (lastTreeContext === context) return;
  lastTreeContext = context;
  if (sel && !treeNodeVisible(N[sel])) sel = null;
  if (search?.value?.trim()) lookup();
}
function treeNodeVisible(n) {
  return !!n && (!n.a || n.a === B.asc) && !isOnlyImageNode(n) && isNodeVariantVisible(n);
}

const ASC_MEDALLION_R = 1140;
const ASC_CONTENT_R = 875;
const ASC_CENTER_Y = 30;
const ASC_MAX_SCALE = 0.82;
const ASC_POINT_CAP = 8;

function getAscTransform(ascName) {
  if (!ascName || !L || !L.length) return null;
  if (ascTransformTreeRef !== T) {
    ascTransformCache.clear();
    ascTransformTreeRef = T;
  }
  if (ascTransformCache.has(ascName)) return ascTransformCache.get(ascName);
  const an = L.filter((n) => n.a === ascName && !isOnlyImageNode(n));
  if (!an.length) return null;
  let minX = Infinity,
    maxX = -Infinity,
    minY = Infinity,
    maxY = -Infinity;
  for (let i = 0; i < an.length; i++) {
    const n = an[i];
    if (n.x < minX) minX = n.x;
    if (n.x > maxX) maxX = n.x;
    if (n.y < minY) minY = n.y;
    if (n.y > maxY) maxY = n.y;
  }
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  let maxR = 1;
  for (let i = 0; i < an.length; i++) {
    const d = Math.hypot(an[i].x - cx, an[i].y - cy);
    if (d > maxR) maxR = d;
  }
  const scale = Math.min(ASC_MAX_SCALE, ASC_CONTENT_R / maxR);
  const tr = {
    ascName,
    cx,
    cy,
    scale,
    offsetX: 0,
    offsetY: ASC_CENTER_Y,
    maxR,
  };
  ascTransformCache.set(ascName, tr);
  return tr;
}

function nodeWorldPos(n) {
  if (!n) return { x: 0, y: 0, scale: 1 };
  if (!n.a) return { x: n.x, y: n.y, scale: 1 };
  const tr = getAscTransform(n.a);
  if (!tr) return { x: n.x, y: n.y, scale: 1 };
  return {
    x: (n.x - tr.cx) * tr.scale + tr.offsetX,
    y: (n.y - tr.cy) * tr.scale + tr.offsetY,
    scale: tr.scale,
  };
}

function ascPointsUsed() {
  return paidAscendancy(B?.ids || [], N);
}

function isAscAllocationOverCap(id, path) {
  const n = N?.[id];
  if (!n || !n.a || active.has(id) || !path?.length) return false;
  return ascPointsUsed() + ascPathCost(B, path, N) > ASC_POINT_CAP;
}

function closeAscPicker() {
  if (!ascPickerOpen) return;
  ascPickerOpen = false;
  renderAscPicker();
  draw();
}

function toggleAscPicker() {
  ascPickerOpen = !ascPickerOpen;
  renderAscPicker();
  draw();
}

function renderAscPicker() {
  const el = $("#ascPicker");
  if (!el) return;
  if (!ascPickerOpen || page !== "Tree" || !B || !T?.classes?.[B.cls]) {
    el.hidden = true;
    el.innerHTML = "";
    return;
  }
  const choices = T.classes[B.cls] || [];
  const used = ascPointsUsed();
  el.hidden = false;
  el.innerHTML =
    `<small>${esc(B.cls.toUpperCase())} ASCENDANCY · ${used}/${ASC_POINT_CAP}</small>` +
    choices
      .map(
        (name) =>
          `<button class="${B.asc === name ? "on" : ""}" data-a="pickAsc" data-v="${esc(name)}" role="menuitemradio" aria-checked="${B.asc === name ? "true" : "false"}">${esc(name)}</button>`,
      )
      .join("") +
    `<button class="ascPickerClear${!B.asc ? " on" : ""}" data-a="pickAsc" data-v="" role="menuitemradio" aria-checked="${!B.asc ? "true" : "false"}">None (Base class)</button>`;
  const box = ascTitleBox;
  const estW = 216;
  const estH = (choices.length + 1) * 32 + 34;
  const left = box
    ? Math.max(10, Math.min(box.x + box.w / 2 - estW / 2, (W || 1280) - estW - 10))
    : Math.max(10, ((W || 1280) - estW) / 2);
  const top = box
    ? Math.max(68, Math.min(box.y + box.h + 6, (H || 800) - estH - 10))
    : Math.max(68, ((H || 800) - estH) / 2);
  el.style.left = Math.round(left) + "px";
  el.style.top = Math.round(top) + "px";
}

function selectAscendancy(nextAsc) {
  const target = String(nextAsc || "");
  if (!B || !T?.classes?.[B.cls]) return false;
  if (target && !T.classes[B.cls].includes(target)) return false;
  ascPickerOpen = false;
  renderAscPicker();
  if (target === (B.asc || "")) return true;
  const prevAscCount = ascPointsUsed();
  if (sel && N?.[sel]?.a && N[sel].a !== target) sel = null;
  change(() => {
    B.asc = target;
    B.ids = B.ids.filter((id) => !N?.[id]?.a || N[id].a === target);
  });
  if (typeof showToast === "function") {
    showToast(
      target
        ? `Ascendancy: ${target}${prevAscCount ? ` (cleared ${prevAscCount} asc pt${prevAscCount > 1 ? "s" : ""})` : ""}`
        : `Cleared ascendancy${prevAscCount ? ` (${prevAscCount} asc pt${prevAscCount > 1 ? "s" : ""})` : ""}`,
      true,
    );
  }
  return true;
}

function invalidatePowerMap() {
  powerMapCache = null;
}

function getPowerCacheKey() {
  if (!B) return "";
  const ui=typeof statsUI!=="undefined" ? statsUI : {};
  return JSON.stringify([powerMode,powerPerPoint,BuildEval.buildFingerprint(B,{
    set:ui.set, includeConditional:ui.includeConditional, gemLevel:ui.gemLevel,
    splitOverrides:ui.splitOverrides, scenario:ui.scenario,
    paintMode:typeof paintMode!=="undefined" ? paintMode : "shared",
  })]);
}

function getActivePowerMap() {
  if (powerMode === "off") return null;
  if (typeof AtlasEngine === "undefined" || !AtlasEngine.computeNodePowerMap) return null;
  const key = getPowerCacheKey();
  if (powerMapCache && powerMapCache.key === key) return powerMapCache;
  const curPaint = typeof paintMode !== "undefined" ? paintMode : "shared";
  const opts = {
    maxHops: 8,
    mode: powerPerPoint ? "perPoint" : "nodeOnly",
    metric: powerMode,
    paintMode: curPaint,
    weaponSet: curPaint,
    set: curPaint === "set2" ? "II" : curPaint === "set1" ? "I" : typeof statsUI !== "undefined" ? statsUI.set : "I",
    includeConditional:
      typeof statsUI !== "undefined" ? !!statsUI.includeConditional : false,
    gemLevel: typeof statsUI !== "undefined" ? statsUI.gemLevel : null,
    splitOverrides: typeof statsUI !== "undefined" ? statsUI.splitOverrides : null,
    scenario:typeof statsUI!=="undefined" ? statsUI.scenario : undefined,
    limit: 15,
  };
  const data = AtlasEngine.computeNodePowerMap(B, opts);
  const scoreOf = (entry) =>
    powerMode === "dps"
      ? entry.normDps
      : powerMode === "ehp"
        ? entry.normEhp
        : entry.normCombined;
  const ascRemaining = Math.max(0, ASC_POINT_CAP - ascPointsUsed());
  const mainScored = [];
  const ascScored = [];
  for (const [idStr, entry] of Object.entries(data.nodes || {})) {
    const sc = scoreOf(entry);
    if (sc <= 0.02) continue;
    const id = Number(idStr);
    const node = N?.[id];
    if (!node) continue;
    if (powerPerPoint && node.a && entry.cost != null && entry.cost > ascRemaining) continue;
    const rawVal =
      powerMode === "dps"
        ? powerPerPoint
          ? entry.dpsPerPoint
          : entry.dpsPct
        : powerMode === "ehp"
          ? powerPerPoint
            ? entry.ehpPerPoint
            : entry.ehpPct
          : entry.combined;
    (node.a ? ascScored : mainScored).push([id, rawVal, entry.cost ?? 999]);
  }
  const cmpTop = (a, b) => b[1] - a[1] || a[2] - b[2];
  mainScored.sort(cmpTop);
  ascScored.sort(cmpTop);
  const topMain = new Set(mainScored.slice(0, 5).map((x) => x[0]));
  const topAsc = new Set(ascScored.slice(0, 3).map((x) => x[0]));
  powerMapCache = {
    key,
    data,
    topMain,
    topAsc,
    topAll: new Set([...topMain, ...topAsc]),
  };
  return powerMapCache;
}

function lerpRgb(a, b, t) {
  const k = Math.max(0, Math.min(1, t));
  return [
    Math.round(a[0] + (b[0] - a[0]) * k),
    Math.round(a[1] + (b[1] - a[1]) * k),
    Math.round(a[2] + (b[2] - a[2]) * k),
  ];
}

function powerNodeStyle(entry, mode) {
  if (!entry) return null;
  const score =
    mode === "dps"
      ? entry.normDps
      : mode === "ehp"
        ? entry.normEhp
        : entry.normCombined;
  const rawTier =
    mode === "dps"
      ? entry.tierDps
      : mode === "ehp"
        ? entry.tierEhp
        : entry.tierCombined;
  const tier =
    rawTier ||
    (score >= 0.85 ? "S" : score >= 0.55 ? "A" : score >= 0.25 ? "B" : "muted");
  if (tier === "muted" || !(score > 0.005)) return null;

  let rgb;
  let bloomRgb;
  if (mode === "dps") {
    if (tier === "S") {
      rgb = [255, 168, 62];
      bloomRgb = [255, 122, 48];
    } else if (tier === "A") {
      rgb = [235, 174, 86];
      bloomRgb = [235, 152, 68];
    } else {
      rgb = [166, 138, 96];
      bloomRgb = rgb;
    }
  } else if (mode === "ehp") {
    if (tier === "S") {
      rgb = [72, 245, 202];
      bloomRgb = [38, 224, 186];
    } else if (tier === "A") {
      rgb = [66, 198, 178];
      bloomRgb = [58, 182, 166];
    } else {
      rgb = [98, 152, 148];
      bloomRgb = rgb;
    }
  } else {
    // Both: magenta-gold radiant standout for Tier S, warm gold/teal balance for A/B
    if (tier === "S") {
      const dpsPos = Math.max(0, entry.normDps || 0);
      const ehpPos = Math.max(0, entry.normEhp || 0);
      const sum = dpsPos + ehpPos;
      const ehpShare = sum > 0 ? ehpPos / sum : 0.5;
      rgb = lerpRgb([255, 186, 86], [238, 122, 255], Math.min(1, Math.max(0.25, 0.55 - Math.abs(ehpShare - 0.5) * 0.6)));
      bloomRgb = [242, 118, 238];
    } else if (tier === "A") {
      const dpsPos = Math.max(0, entry.normDps || 0);
      const ehpPos = Math.max(0, entry.normEhp || 0);
      const sum = dpsPos + ehpPos;
      const ehpShare = sum > 0 ? ehpPos / sum : 0.5;
      rgb = ehpShare >= 0.5
        ? lerpRgb([238, 192, 108], [86, 214, 192], Math.min(1, (ehpShare - 0.5) * 2.2))
        : lerpRgb([238, 192, 108], [244, 134, 96], Math.min(1, (0.5 - ehpShare) * 2.2));
      bloomRgb = rgb;
    } else {
      rgb = [144, 142, 156];
      bloomRgb = rgb;
    }
  }

  const intensity = tier === "S" ? 1 : tier === "A" ? 0.62 : 0.24;
  return {
    tier,
    rgb,
    bloomRgb,
    score,
    intensity,
    stroke: `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`,
    haloOuter:
      tier === "S"
        ? `rgba(${bloomRgb[0]},${bloomRgb[1]},${bloomRgb[2]},0.34)`
        : tier === "A"
          ? `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0.16)`
          : `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0.08)`,
    haloInner:
      tier === "S"
        ? `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0.42)`
        : tier === "A"
          ? `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0.22)`
          : `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0.10)`,
    ringPrimary:
      tier === "S"
        ? `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0.95)`
        : tier === "A"
          ? `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0.78)`
          : `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0.34)`,
    topRing: `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0.95)`,
    topOuter: `rgba(${bloomRgb[0]},${bloomRgb[1]},${bloomRgb[2]},0.55)`,
  };
}

function setPowerMode(nextMode, opts = {}) {
  const valid = ["off", "dps", "ehp", "combined"];
  powerMode = valid.includes(nextMode) ? nextMode : "off";
  if (!opts.keepMenuOpen) powerMenuOpen = false;
  invalidatePowerMap();
  if (typeof mapUI === "function") mapUI();
}

function setPowerScale(modeStr, opts = {}) {
  powerPerPoint = modeStr !== "total" && modeStr !== "nodeOnly";
  invalidatePowerMap();
  if (typeof mapUI === "function") mapUI();
}

function setRankHover(nodeId, pathIds = null) {
  const nextId = nodeId != null ? Number(nodeId) : null;
  const nextPath = Array.isArray(pathIds)
    ? pathIds
    : nextId != null && typeof route === "function"
      ? routeForMode(nextId)
      : [];
  if (rankHoverId === nextId && rankHoverPath.length === nextPath.length && rankHoverPath.every((id, i) => nextPath[i] === id)) return;
  rankHoverId = nextId;
  rankHoverPath = nextPath;
  draw();
}

function clearRankHover() {
  if (rankHoverId == null && !rankHoverPath.length) return;
  rankHoverId = null;
  rankHoverPath = [];
  draw();
}

function formatRankMetricBadge(row, sortBy, nodeOnly) {
  const fmtPct = (v) => (v > 0 ? "+" : "") + Number((v || 0).toFixed(1)) + "%";
  const fmtInt = (v) => (v > 0 ? "+" : "−") + Math.round(Math.abs(v || 0)).toLocaleString("en-US");
  if (nodeOnly) {
    if (sortBy === "ehp_per_pt" || sortBy === "ehp") {
      return { primary: `${fmtPct(row.ehpPct)} EHP`, secondary: "node only" };
    }
    if (sortBy === "max_hit") {
      return {
        primary: `${fmtInt(row.maxHitDelta)} Max Hit`,
        secondary: Math.abs(row.ehpPct) >= 0.05 ? `${fmtPct(row.ehpPct)} EHP` : "node only",
      };
    }
    if (sortBy === "both") {
      const parts = [];
      if (Math.abs(row.dpsPct) >= 0.05) parts.push(`${fmtPct(row.dpsPct)} DPS`);
      if (Math.abs(row.ehpPct) >= 0.05) parts.push(`${fmtPct(row.ehpPct)} EHP`);
      return { primary: parts[0] || `${fmtPct(row.dpsPct)} DPS`, secondary: parts[1] || "node only" };
    }
    return { primary: `${fmtPct(row.dpsPct)} DPS`, secondary: "node only" };
  }
  if (sortBy === "dps_per_pt") {
    return {
      primary: `${fmtPct(row.dpsPerPoint)}/pt`,
      secondary: `${fmtPct(row.dpsPct)} DPS`,
    };
  }
  if (sortBy === "dps") {
    return {
      primary: `${fmtPct(row.dpsPct)} DPS`,
      secondary: `${fmtPct(row.dpsPerPoint)}/pt`,
    };
  }
  if (sortBy === "ehp_per_pt") {
    return {
      primary: `${fmtPct(row.ehpPerPoint)}/pt`,
      secondary: `${fmtPct(row.ehpPct)} EHP`,
    };
  }
  if (sortBy === "ehp") {
    return {
      primary: `${fmtPct(row.ehpPct)} EHP`,
      secondary: `${fmtPct(row.ehpPerPoint)}/pt`,
    };
  }
  if (sortBy === "max_hit") {
    return {
      primary: `${fmtInt(row.maxHitDelta)} Max Hit`,
      secondary: Math.abs(row.ehpPct) >= 0.05 ? `${fmtPct(row.ehpPct)} EHP` : "",
    };
  }
  const bothParts = [];
  if (Math.abs(row.dpsPerPoint) >= 0.05) bothParts.push(`${fmtPct(row.dpsPerPoint)} DPS/pt`);
  if (Math.abs(row.ehpPerPoint) >= 0.05) bothParts.push(`${fmtPct(row.ehpPerPoint)} EHP/pt`);
  return {
    primary: bothParts[0] || `${fmtPct(row.dpsPerPoint)}/pt`,
    secondary: bothParts[1] || `${fmtPct(row.dpsPct)} DPS`,
  };
}

function renderPowerPill() {
  const pill = $("#powerPill");
  if (!pill) return;
  const labelMap = { off: "Top", dps: "DPS", ehp: "EHP", combined: "Both" };
  const activeMode = powerMode !== "off";
  pill.classList?.toggle("on", activeMode);
  pill.classList?.toggle("open", !!powerMenuOpen);
  if (pill.dataset) pill.dataset.mode = powerMode;
  pill.setAttribute?.("aria-expanded", powerMenuOpen ? "true" : "false");
  pill.title = activeMode
    ? `Ranked Node Finder & Power Heatmap (${labelMap[powerMode]} · ${powerPerPoint ? "Per point" : "Node only"})`
    : "Ranked Node Finder & Power Heatmap";
  const lblEl = pill.querySelector?.(".powerLabel");
  if (lblEl) lblEl.textContent = labelMap[powerMode] || "Top";
}

function renderRankPopover() {
  const el = $("#rankPopover");
  if (!el) return;
  if (!powerMenuOpen || page !== "Tree" || !B) {
    el.hidden = true;
    el.innerHTML = "";
    clearRankHover();
    return;
  }
  el.hidden = false;
  const query = (search?.value || "").trim();
  const nodeOnly = !powerPerPoint;
  const curPaint = typeof paintMode !== "undefined" ? paintMode : "shared";
  const rankRes =
    typeof AtlasEngine !== "undefined" && AtlasEngine.rankPassiveNodes
      ? AtlasEngine.rankPassiveNodes(B, {
          sortBy: rankFinder.sortBy,
          maxPoints: rankFinder.maxPoints || null,
          query,
          includeSmall: !!rankFinder.includeSmall,
          nodeOnly,
          paintMode: curPaint,
          weaponSet: curPaint,
          set: curPaint === "set2" ? "II" : curPaint === "set1" ? "I" : typeof statsUI !== "undefined" ? statsUI.set : "I",
          includeConditional:
            typeof statsUI !== "undefined" ? !!statsUI.includeConditional : false,
          gemLevel: typeof statsUI !== "undefined" ? statsUI.gemLevel : null,
          splitOverrides: typeof statsUI !== "undefined" ? statsUI.splitOverrides : null,
          limit: 20,
        })
      : { nodes: [], totalMatched: 0, computedMs: 0 };

  rankedPaths = new Map(rankRes.nodes.map((row) => [row.id, row.pathIds]));
  const glowOpts = [
    ["off", "Off", "Turn off passive tree canvas glow"],
    ["dps", "DPS", "Glow nodes by DPS upgrade tier"],
    ["ehp", "EHP", "Glow nodes by EHP upgrade tier"],
    ["combined", "Both", "Glow nodes by combined DPS + EHP upgrade tier"],
  ];
  const sortOpts = [
    ["dps_per_pt", "DPS / point", "Highest DPS gain per passive point spent"],
    ["dps", "Total DPS", "Highest total DPS gain"],
    ["ehp_per_pt", "EHP / point", "Highest EHP gain per passive point spent"],
    ["ehp", "Total EHP", "Highest total EHP gain"],
    ["max_hit", "Max Hit", "Highest minimum Max Hit increase"],
    ["both", "Both", "Combined DPS + EHP ranking"],
  ];
  const distOpts = [
    [0, "Any"],
    [3, "≤ 3 pts"],
    [6, "≤ 6 pts"],
    [12, "≤ 12 pts"],
  ];

  const isDpsSort =
    rankFinder.sortBy === "dps_per_pt" ||
    rankFinder.sortBy === "dps" ||
    rankFinder.sortBy === "both";

  const rowsHtml = rankRes.nodes.length
    ? rankRes.nodes
        .map((row) => {
          const metric = formatRankMetricBadge(row, rankFinder.sortBy, nodeOnly);
          const distText =
            row.cost == null
              ? "Anoint"
              : `${row.cost} pt${row.cost === 1 ? "" : "s"}`;
          const kindCls =
            row.kind === "key" ? "isKey" : row.kind === "big" ? "isBig" : "isSmall";
          const tierCls = row.tier === "S" ? "tierS" : row.tier === "A" ? "tierA" : "";
          const honestNote =
            isDpsSort && row.pathOnlyDps?.note
              ? row.pathOnlyDps.note
              : isDpsSort && row.pathDominatedNote
                ? row.pathDominatedNote
                : "";
          const isSelected = sel === row.id;
          return (
            `<button type="button" class="rfRow ${kindCls}${isSelected ? " selected" : ""}" data-a="rankSelectNode" data-v="${row.id}" data-rank-hover="${row.id}" data-rank-path="${esc((row.pathIds || []).join(","))}" title="Click to locate ${esc(row.name)} on tree · Hover to preview path">` +
            `<span class="rfRank ${tierCls}">#${row.rank}</span>` +
            `<span class="rfMain">` +
            `<span class="rfTopLine">` +
            `<b class="rfName">${esc(row.name)}</b>` +
            `<span class="rfDist${row.cost == null ? " anoint" : ""}">${esc(distText)}</span>` +
            `</span>` +
            (row.statSummary
              ? `<span class="rfStat">${annotateStatHtml(row.statSummary)}</span>`
              : "") +
            (honestNote
              ? `<span class="rfPathNote">${esc(honestNote)}</span>`
              : "") +
            `</span>` +
            `<span class="rfMetrics">` +
            `<b class="rfPrimary${row.score > 0 ? " pos" : row.score < 0 ? " neg" : ""}">${esc(metric.primary)}</b>` +
            (metric.secondary
              ? `<span class="rfSecondary">${esc(metric.secondary)}</span>`
              : "") +
            `</span>` +
            `</button>`
          );
        })
        .join("")
    : `<div class="rfEmpty">${
        query
          ? `No unallocated passives match “${esc(query)}” within the active filters.`
          : "No positive unallocated passives within this distance filter. Try “Any” distance or “Node only”."
      }</div>`;

  el.innerHTML =
    `<div class="rfHead">` +
    `<div class="rfTitle"><span class="powerBolt" aria-hidden="true">⚡</span><b>RANKED NODE FINDER</b>` +
    (query ? `<span class="rfQueryChip">“${esc(query)}”</span>` : "") +
    `</div>` +
    `<div class="rfHeadRight">` +
    `<span class="rfMeta">${rankRes.totalMatched} found · ${Math.max(1, Math.round(rankRes.computedMs || 0))}ms</span>` +
    `<button type="button" class="rfClose" data-a="closePowerMenu" title="Close Ranked Node Finder (Esc)" aria-label="Close Ranked Node Finder">×</button>` +
    `</div></div>` +
    `<div class="rfRowBar rfGlowBar">` +
    `<div class="rfSegGroup" role="group" aria-label="Canvas heatmap glow">` +
    `<span class="rfGrpLbl">Glow</span>` +
    glowOpts
      .map(
        ([k, lbl, tip]) =>
          `<button type="button" class="rfChip${powerMode === k ? " on" : ""}" data-a="powerMode" data-v="${k}" data-keep-open="1" title="${esc(tip)}" aria-pressed="${powerMode === k ? "true" : "false"}">${esc(lbl)}</button>`,
      )
      .join("") +
    `</div>` +
    `<div class="rfSegGroup rfScoreGroup" role="group" aria-label="Scoring mode">` +
    `<button type="button" class="rfChip${powerPerPoint ? " on" : ""}" data-a="powerScale" data-v="perPoint" data-keep-open="1" title="Gain divided by travel points needed to reach it" aria-pressed="${powerPerPoint ? "true" : "false"}">Per point</button>` +
    `<button type="button" class="rfChip${!powerPerPoint ? " on" : ""}" data-a="powerScale" data-v="total" data-keep-open="1" title="Strength of the notable itself, ignoring travel distance — great for Amulet Anoints" aria-pressed="${!powerPerPoint ? "true" : "false"}">Node only</button>` +
    `</div>` +
    `</div>` +
    `<div class="rfRowBar rfSortBar" role="group" aria-label="Sort passive nodes by metric">` +
    sortOpts
      .map(
        ([k, lbl, tip]) =>
          `<button type="button" class="rfChip${rankFinder.sortBy === k ? " on" : ""}" data-a="rankSort" data-v="${k}" title="${esc(tip)}" aria-pressed="${rankFinder.sortBy === k ? "true" : "false"}">${esc(lbl)}</button>`,
      )
      .join("") +
    `</div>` +
    `<div class="rfRowBar rfFilterBar">` +
    `<div class="rfSegGroup" role="group" aria-label="Maximum travel distance">` +
    distOpts
      .map(
        ([d, lbl]) =>
          `<button type="button" class="rfChip${Number(rankFinder.maxPoints || 0) === d ? " on" : ""}" data-a="rankDist" data-v="${d}" aria-pressed="${Number(rankFinder.maxPoints || 0) === d ? "true" : "false"}">${esc(lbl)}</button>`,
      )
      .join("") +
    `</div>` +
    `<div class="rfSegGroup" role="group" aria-label="Node type scope">` +
    `<button type="button" class="rfChip${!rankFinder.includeSmall ? " on" : ""}" data-a="rankScope" data-v="notables" title="Rank Notables and Keystones only" aria-pressed="${!rankFinder.includeSmall ? "true" : "false"}">Notables + Keystones</button>` +
    `<button type="button" class="rfChip${rankFinder.includeSmall ? " on" : ""}" data-a="rankScope" data-v="all" title="Include small travel passives" aria-pressed="${rankFinder.includeSmall ? "true" : "false"}">All nodes</button>` +
    `</div>` +
    `</div>` +
    `<div class="rfList" role="list">${rowsHtml}</div>`;
}

function renderPowerLegend() {
  const el = $("#powerLegend");
  if (!el) return;
  if (powerMode === "off" || page !== "Tree") {
    el.hidden = true;
    el.innerHTML = "";
    return;
  }
  const labelMap = { dps: "DPS", ehp: "EHP", combined: "Both" };
  const modeLbl = labelMap[powerMode] || "Both";
  const unitLbl = powerPerPoint ? "Per point" : "Node only";
  const diffbar = $("#diffbar");
  const topPx =
    diffbar && !diffbar.hidden && diffbar.offsetHeight
      ? 68 + diffbar.offsetHeight + 8
      : 68;
  el.style.top = topPx + "px";
  el.hidden = false;
  el.classList?.toggle("popoverOpen", !!powerMenuOpen);
  el.innerHTML =
    `<span class="plTitle">Power · <b>${esc(modeLbl)}</b><em>${esc(unitLbl)}</em></span>` +
    `<span class="plSep" aria-hidden="true"></span>` +
    `<div class="plScaleToggle" role="group" aria-label="Power calculation mode">` +
    `<button class="${powerPerPoint ? "on" : ""}" data-a="powerScale" data-v="perPoint" title="Gain divided by travel points needed to reach it">Per point</button>` +
    `<button class="${!powerPerPoint ? "on" : ""}" data-a="powerScale" data-v="total" title="Strength of the notable itself, ignoring travel distance — great for Amulet Anoints">Node only</button>` +
    `</div>` +
    `<span class="plSep" aria-hidden="true"></span>` +
    `<div class="plGradWrap" title="${powerMode === "combined" ? "Percentile tiers · Below P45 muted · B · A · S standout (magenta-gold)" : "Percentile tiers · Below P45 muted · B · A · S standout"}">` +
    `<span>B</span><span class="plGrad grad-${esc(powerMode)}"></span><span>S</span>` +
    `</div>` +
    `<button class="plClose" data-a="powerMode" data-v="off" title="Turn off Power heatmap" aria-label="Turn off Power heatmap">×</button>`;
}

// Deterministic astronomical star catalog (~2,620 native-pixel stars + 28 smooth Gaussian-halo anchor stars)
const NIGHT_STARS = (() => {
  let seed = 0x51a27b3f;
  const rand = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  // Authentic blackbody star temperatures (O/B ice-blue, A white, F warm-white, G cream, K subtle amber)
  const hues = [
    [206, 224, 255],
    [242, 246, 255],
    [255, 250, 240],
    [255, 236, 206],
    [246, 208, 166],
    [224, 230, 244],
  ];
  const stars = [];
  // Align Milky Way star density with night-sky.webp diagonal (upper-left -> lower-right)
  const samplePos = (bandBias) => {
    if (rand() < bandBias) {
      const along = rand();
      const spread = (rand() + rand() + rand() - 1.5) * 0.22;
      const nx = ((along + spread * 0.35) % 1 + 1) % 1;
      const ny = ((0.18 + along * 0.68 + spread) % 1 + 1) % 1;
      return [nx, ny];
    }
    return [rand(), rand()];
  };
  // Layer 0: 2,200 faint Milky Way dust & deep-field 1x1 physical-pixel pinpoint stars
  for (let i = 0; i < 2200; i++) {
    const [nx, ny] = samplePos(0.56);
    const lum = Math.pow(rand(), 2.8);
    const rgb = hues[Math.floor(rand() * hues.length)];
    stars.push({
      layer: 0,
      nx,
      ny,
      rgb,
      lum,
      alpha: 0.14 + lum * 0.56,
      size: lum > 0.72 ? 1.25 : 1,
      halo: 0,
    });
  }
  // Layer 1: 392 crisp mid-field pinpoint stars
  for (let i = 0; i < 392; i++) {
    const [nx, ny] = samplePos(0.42);
    const lum = Math.pow(rand(), 2.2);
    const rgb = hues[Math.floor(rand() * hues.length)];
    stars.push({
      layer: 1,
      nx,
      ny,
      rgb,
      lum,
      alpha: 0.34 + lum * 0.56,
      size: 1 + lum * 0.45,
      halo: 0,
    });
  }
  // Layer 1: 28 bright astronomical anchor stars with smooth radial Gaussian halos (zero flat circles)
  for (let i = 0; i < 28; i++) {
    const [nx, ny] = samplePos(0.35);
    const lum = 0.55 + rand() * 0.45;
    const rgb = hues[Math.floor(rand() * hues.length)];
    stars.push({
      layer: 1,
      nx,
      ny,
      rgb,
      lum,
      alpha: 0.8 + lum * 0.18,
      size: 1.25 + lum * 0.35,
      halo: 4.5 + lum * 5.5,
    });
  }
  return stars;
})();

let starCache = null;

function ensureStarCache() {
  const tileW = Math.max(W || 0, 1280);
  const tileH = Math.max(H || 0, 800);
  const key = `${tileW}x${tileH}@${DPR}`;
  if (starCache && starCache.key === key) return starCache;
  const pw = Math.round(tileW * DPR);
  const ph = Math.round(tileH * DPR);
  const layers = [0, 1].map((layerIdx) => {
    const off = document.createElement("canvas");
    off.width = pw;
    off.height = ph;
    const octx = off.getContext("2d");
    // Draw directly in native physical pixels for true 1x1 crispness on 1080p/1440p/4K
    for (let i = 0; i < NIGHT_STARS.length; i++) {
      const s = NIGHT_STARS[i];
      if (s.layer !== layerIdx) continue;
      const px = Math.floor(s.nx * pw);
      const py = Math.floor(s.ny * ph);
      const [r, g, b] = s.rgb;
      if (s.halo > 0) {
        const hr = s.halo * DPR;
        const grad = octx.createRadialGradient(px + 0.5, py + 0.5, 0, px + 0.5, py + 0.5, hr);
        grad.addColorStop(0, `rgba(255,255,255,${s.alpha.toFixed(2)})`);
        grad.addColorStop(0.16, `rgba(${r},${g},${b},${(s.alpha * 0.58).toFixed(2)})`);
        grad.addColorStop(0.42, `rgba(${r},${g},${b},${(s.alpha * 0.16).toFixed(2)})`);
        grad.addColorStop(0.75, `rgba(${r},${g},${b},${(s.alpha * 0.035).toFixed(3)})`);
        grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
        octx.fillStyle = grad;
        octx.beginPath();
        octx.arc(px + 0.5, py + 0.5, hr, 0, 7);
        octx.fill();
        // Razor-sharp pinpoint star core
        const core = Math.max(1, Math.round(s.size * DPR));
        octx.fillStyle = `rgba(255,255,255,${Math.min(1, s.alpha + 0.08).toFixed(2)})`;
        octx.fillRect(px - Math.floor(core / 2), py - Math.floor(core / 2), core, core);
      } else {
        const sz = s.size <= 1.05 ? 1 : Math.max(1, Math.round(s.size * Math.min(DPR, 1.5)));
        octx.fillStyle = `rgba(${r},${g},${b},${s.alpha.toFixed(2)})`;
        octx.fillRect(px, py, sz, sz);
      }
    }
    return off;
  });
  starCache = { key, tileW, tileH, layers };
  return starCache;
}

function drawNightSky() {
  const cache = ensureStarCache();
  const { tileW, tileH, layers } = cache;
  const parallaxes = [0.025, 0.07];
  for (let l = 0; l < layers.length; l++) {
    const p = parallaxes[l];
    const ox = (((-X * Z * p) % tileW) + tileW) % tileW;
    const oy = (((-Y * Z * p) % tileH) + tileH) % tileH;
    const x0 = ox - tileW;
    const y0 = oy - tileH;
    for (let dx = x0; dx < W; dx += tileW) {
      for (let dy = y0; dy < H; dy += tileH) {
        ctx.drawImage(layers[l], dx, dy, tileW, tileH);
      }
    }
  }
}
sprite.src = "icons.webp";
sprite.onload = () => {
  if (active) draw();
};
function icon(n) {
  return n.icon < 0
    ? "◇"
    : '<i style="background-position:' +
        ((n.icon % 32) / 31) * 100 +
        "% " +
        (Math.floor(n.icon / 32) / 21) * 100 +
        '%"></i>';
}
function annotateStatHtml(text, opts) {
  if (typeof AtlasTags !== "undefined" && AtlasTags.isReady && AtlasTags.isReady()) {
    return AtlasTags.renderAnnotatedStatLine(text, opts);
  }
  return esc(text);
}
function renderNodeTagChipsHtml(nodeId, maxChips = 5) {
  if (typeof AtlasTags === "undefined" || !AtlasTags.isReady || !AtlasTags.isReady()) {
    return "";
  }
  const tags = AtlasTags.getNodeTags(nodeId, maxChips, B.cls);
  if (!tags.length) return "";
  return (
    `<div class="ea-tag-strip" aria-label="Passive tags">` +
    tags
      .map(
        (t) =>
          `<button type="button" class="ea-tag-pill" data-tag="${esc(t.id)}" data-cat="${esc(t.category.toLowerCase())}">${esc(t.label)}</button>`,
      )
      .join("") +
    `</div>`
  );
}
function info(n) {
  const kindLabel = {
    big: "Notable",
    small: "Passive",
    start: "Origin",
    socket: "Jewel",
    key: "Keystone",
  }[n.k];
  const allocBadge = active.has(n.id)
    ? " · Allocated"
    : activeSet1?.has(n.id)
      ? " · Weapon Set I"
      : activeSet2?.has(n.id)
        ? " · Weapon Set II"
        : "";
  return (
    "<div class=row>" +
    icon(n) +
    "<div><small>" +
    (n.a ? esc(n.a) + " · " : "") +
    kindLabel +
    allocBadge +
    "</small><h3>" +
    esc(n.name) +
    "</h3></div></div>" +
    n.stats.map((s) => "<p>" + annotateStatHtml(s) + "</p>").join("") +
    renderNodeTagChipsHtml(n.id)
  );
}
function renderDiffBar() {
  const bar = $("#diffbar");
  if (!bar) return;
  if (!db?.baseline || typeof BuildEval === "undefined") {
    bar.hidden = true;
    bar.innerHTML = "";
    return;
  }
  const evalBaseOpts = {
    source: typeof statsUI !== "undefined" ? statsUI.source : "tree",
    set: typeof statsUI !== "undefined" ? statsUI.set : "I",
    includeConditional:
      typeof statsUI !== "undefined" ? statsUI.includeConditional : false,
    usePlaystyle: true,
    gemLevel: typeof statsUI !== "undefined" ? statsUI.gemLevel : null,
  };
  const psNow =
    typeof BuildEval.getPlaystyle === "function" ? BuildEval.getPlaystyle(B) : null;
  const rotCount = (psNow?.rotation || []).filter(
    (r) => r && r.weight > 0 && r.skillIdx >= 0 && r.skillIdx < (B.skills || []).length,
  ).length;
  const rawSel = typeof statsUI !== "undefined" ? statsUI.skillIdx : "auto";
  const useRotationHud =
    rotCount >= 2 &&
    (rawSel === "auto" || rawSel === "rotation" || rawSel == null) &&
    typeof BuildEval.evaluateRotation === "function";

  let curDps = 0;
  let dpsDeltaPct = 0;
  let hudSkillLabel = "";
  let hudSkillTitle = "";
  let curAgg = null;
  let baseAgg = null;
  let curDef = null;
  let baseDef = null;
  let pointDelta = 0;
  let ehpDeltaPct = 0;
  let totalLifeDelta = 0;
  let lifeFlatDelta = 0;
  let lifePctDelta = 0;
  let armourDelta = 0;
  let evasionDelta = 0;
  let esDelta = 0;

  if (useRotationHud) {
    const curRot = BuildEval.evaluateRotation(B, {
      ...evalBaseOpts,
      playstyle: psNow,
      splitOverrides: typeof statsUI !== "undefined" ? statsUI.splitOverrides : null,
    });
    const baseRot = BuildEval.evaluateRotation(db.baseline, {
      ...evalBaseOpts,
      playstyle: curRot.playstyle,
      splitOverrides: typeof statsUI !== "undefined" ? statsUI.splitOverrides : null,
    });
    curDps = curRot.dps;
    dpsDeltaPct =
      baseRot.dpsRaw > 0 ? +((curRot.dpsRaw / baseRot.dpsRaw - 1) * 100).toFixed(2) : 0;
    hudSkillLabel = "Rotation";
    hudSkillTitle = curRot.breakdown.map((b) => `${b.weight}% ${b.name}`).join(" / ");
    curAgg = curRot.agg;
    baseAgg = baseRot.agg;
    curDef = curRot.defences;
    baseDef = baseRot.defences;
    pointDelta = curAgg.points.total - baseAgg.points.total;
    ehpDeltaPct =
      baseDef.ehp > 0 ? +((curDef.ehp / baseDef.ehp - 1) * 100).toFixed(2) : 0;
    totalLifeDelta = Math.round(curDef.totalLife - baseDef.totalLife);
    lifeFlatDelta = Math.round((curAgg.defence.lifeFlat || 0) - (baseAgg.defence.lifeFlat || 0));
    lifePctDelta = +((curAgg.defence.lifePct || 0) - (baseAgg.defence.lifePct || 0)).toFixed(2);
    armourDelta = +((curAgg.defence.totalArmourPct || 0) - (baseAgg.defence.totalArmourPct || 0)).toFixed(2);
    evasionDelta = +((curAgg.defence.totalEvasionPct || 0) - (baseAgg.defence.totalEvasionPct || 0)).toFixed(2);
    esDelta = +((curAgg.defence.totalEsPct || 0) - (baseAgg.defence.totalEsPct || 0)).toFixed(2);
  } else {
    const idx =
      typeof rawSel === "number" && B.skills[rawSel]
        ? rawSel
        : psNow?.rotation?.[0]?.skillIdx != null && B.skills[psNow.rotation[0].skillIdx]
          ? psNow.rotation[0].skillIdx
          : 0;
    const skill = B.skills[idx] || ["Generic Attack"];
    const skillKey = skill[0];
    const overrides =
      typeof statsUI !== "undefined" ? statsUI.splitOverrides[skillKey] : null;
    const cmp = BuildEval.compareBuilds(B, db.baseline, skill, {
      ...evalBaseOpts,
      skillIdx: idx,
      overrides,
    });
    curDps = cmp.current.dps;
    dpsDeltaPct = cmp.dpsDeltaPct;
    hudSkillLabel = cmp.current.profile.name;
    curAgg = cmp.current.agg;
    baseAgg = cmp.baseline.agg;
    curDef = cmp.current.defences;
    baseDef = cmp.baseline.defences;
    pointDelta = cmp.pointDelta;
    ehpDeltaPct = cmp.ehpDeltaPct || 0;
    totalLifeDelta = cmp.totalLifeDelta || 0;
    lifeFlatDelta = cmp.lifeFlatDelta;
    lifePctDelta = cmp.lifePctDelta;
    armourDelta = cmp.armourDelta;
    evasionDelta = cmp.evasionDelta;
    esDelta = cmp.esDelta;
  }
  const inlineDelta = (v, suffix = "", invert = false, threshold = 0.05) => {
    if (Math.abs(v) < threshold) return "";
    const good = invert ? v < 0 : v > 0;
    const cls = good ? "pos" : "neg";
    const sign = v > 0 ? "+" : "";
    const num = Math.abs(v) >= 100 ? Math.round(v).toLocaleString("en-US") : Number(v.toFixed(1));
    return ` <sup class="hudDelta ${cls}">(${sign}${num}${suffix})</sup>`;
  };
  const cd = curAgg.defence;
  const curPts = curAgg.points.passive;
  const curArm = Number((cd.totalArmourPct || 0).toFixed(1));
  const curEva = Number((cd.totalEvasionPct || 0).toFixed(1));
  const curEs = Number((cd.totalEsPct || 0).toFixed(1));
  const curEhpStr = curDef ? Math.round(curDef.ehp).toLocaleString("en-US") : "—";
  const curMinHit = curDef?.maxHit?.min > 0 ? Math.round(curDef.maxHit.min) : 0;
  const baseMinHit = baseDef?.maxHit?.min > 0 ? Math.round(baseDef.maxHit.min) : 0;
  const maxHitMinDelta = curMinHit && baseMinHit ? curMinHit - baseMinHit : 0;
  const curTotalLifeStr = curDef ? Math.round(curDef.totalLife).toLocaleString("en-US") : "";
  const useLifeFlat = cd.lifeFlat > 0 || Math.abs(lifeFlatDelta) >= 1;
  const curLifeStr = curTotalLifeStr || (useLifeFlat ? `+${Math.round(cd.lifeFlat)}` : `+${Number((cd.lifePct || 0).toFixed(1))}%`);
  const lifeDeltaHtml = curTotalLifeStr
    ? inlineDelta(totalLifeDelta, "", false, 1)
    : useLifeFlat
      ? inlineDelta(lifeFlatDelta, "", false, 1)
      : inlineDelta(lifePctDelta, "%", false, 0.05);
  const dpsStr =
    curDps >= 100
      ? Math.round(curDps).toLocaleString("en-US")
      : Number(curDps.toFixed(1)).toLocaleString("en-US");
  const srcMode = typeof statsUI !== "undefined" ? statsUI.source : "tree";
  const buildGrpLabel = srcMode === "tree" ? "Tree" : "Build";
  bar.hidden = false;
  const hasOpenOverlay =
    typeof overlayWindows !== "undefined"
      ? overlayWindows.length > 0
      : typeof drawer !== "undefined" && !!drawer;
  bar.classList.toggle("shifted", hasOpenOverlay);
  bar.innerHTML =
    `<div class="diffHead"><small>PINNED · ${esc(db.baseline.name)}</small>` +
    `<div class="diffBtns">` +
    btn("Compare", "openCompare", "", "mini") +
    btn("×", "clearBaseline", "", "mini") +
    `</div></div>` +
    `<div class="diffMetrics">` +
    `<div class="diffGroup"><span class="diffGroupLabel">${esc(buildGrpLabel)}</span>` +
    `<span><b>${curPts}</b><em>pts</em>${inlineDelta(pointDelta, "", true, 1)}</span>` +
    `<span><em>EHP</em> <b>${curEhpStr}</b>${inlineDelta(ehpDeltaPct, "%", false, 0.05)}</span>` +
    (curMinHit
      ? `<span><em>MaxHit</em> <b>${curMinHit.toLocaleString("en-US")}</b>${inlineDelta(maxHitMinDelta, "", false, 1)}</span>`
      : "") +
    `<span><em>Life</em> <b>${curLifeStr}</b>${lifeDeltaHtml}</span>` +
    `<span><em>Arm</em> <b>+${curArm}%</b>${inlineDelta(armourDelta, "%")}</span>` +
    `<span><em>Eva</em> <b>+${curEva}%</b>${inlineDelta(evasionDelta, "%")}</span>` +
    `<span><em>ES</em> <b>+${curEs}%</b>${inlineDelta(esDelta, "%")}</span>` +
    `</div>` +
    `<span class="diffSep" aria-hidden="true"></span>` +
    `<div class="diffGroup diffSkillGroup"${hudSkillTitle ? ` title="${esc(hudSkillTitle)}"` : ""}><span class="diffGroupLabel">${esc(hudSkillLabel)}</span>` +
    `<span><b>${dpsStr}</b><em>DPS</em>${inlineDelta(dpsDeltaPct, "%", false, 0.05)}</span>` +
    `</div>` +
    `</div>`;
}
function drawerHorizontalOffset() {
  if (!W) return 0;
  const layer = $("#overlayLayer");
  const wins =
    layer && !layer.hidden
      ? [...layer.querySelectorAll(".floatWin")].filter((el) => !el.hidden && el.offsetWidth > 0)
      : [];
  if (wins.length) {
    let hasLeft = false,
      hasRight = false;
    for (const el of wins) {
      const center = el.offsetLeft + el.offsetWidth / 2;
      if (center >= W / 2) hasRight = true;
      else hasLeft = true;
    }
    if (hasLeft && hasRight) return 0;
    const focusEl = wins.find((el) => el.classList.contains("focused")) || wins[0];
    const dw = focusEl.offsetWidth;
    if (!dw || W <= dw + 180) return 0;
    const center = focusEl.offsetLeft + dw / 2;
    return center >= W / 2 ? dw / (2 * Z) : -dw / (2 * Z);
  }
  const drawerEl = $("#drawer");
  if (!drawerEl || drawerEl.hidden) return 0;
  const dw = drawerEl.offsetWidth;
  if (!dw || W <= dw + 180) return 0;
  const left = drawerEl.offsetLeft;
  const center = left + dw / 2;
  // Offset canvas center away from whichever side the drawer currently occupies
  return center >= W / 2 ? dw / (2 * Z) : -dw / (2 * Z);
}
function fitPreview(ids) {
  const points = ids.map((i) => N[i]).filter(Boolean).map(nodeWorldPos);
  if (!points.length || !W || !H) return;
  const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs);
  const y0 = Math.min(...ys), y1 = Math.max(...ys);
  let left = 36, right = W - 36;
  const panels = [$("#sidebar"), $("#drawer"), ...($("#overlayLayer")?.querySelectorAll(".floatWin") || [])];
  for (const panel of panels) {
    const box = !panel?.hidden && panel?.getBoundingClientRect?.();
    if (!box?.width || box.width > W - 160) continue;
    if (box.left + box.width / 2 < W / 2) left = Math.max(left, box.right + 28);
    else right = Math.min(right, box.left - 28);
  }
  if (right - left < 100) { left = 36; right = W - 36; }
  const top = Math.min(112, H / 4), bottom = H - Math.min(88, H / 4);
  Z = Math.min(0.55, (right - left) / Math.max(1, x1 - x0), (bottom - top) / Math.max(1, y1 - y0));
  X = (x0 + x1) / 2 + (W - left - right) / (2 * Z);
  Y = (y0 + y1) / 2 + (H - top - bottom) / (2 * Z);
}
function setSwapPreview(cutIds = [], addIds = [], panTo = true) {
  swapCut = new Set(cutIds);
  swapAdd = new Set(addIds);
  wsPreviewSet1.clear();
  wsPreviewSet2.clear();
  if (panTo) fitPreview([...cutIds, ...addIds]);
  draw();
}
function setWeaponSetPreview(set1Ids = [], set2Ids = [], panTo = true) {
  swapCut.clear();
  swapAdd.clear();
  wsPreviewSet1 = new Set(set1Ids);
  wsPreviewSet2 = new Set(set2Ids);
  if (panTo) fitPreview([...set1Ids, ...set2Ids]);
  draw();
}
function clearSwapPreview() {
  if (!swapCut.size && !swapAdd.size && !wsPreviewSet1.size && !wsPreviewSet2.size) return;
  swapCut.clear();
  swapAdd.clear();
  wsPreviewSet1.clear();
  wsPreviewSet2.clear();
  if (typeof previewSwapIdx !== "undefined") previewSwapIdx = -1;
  if (typeof previewSynergyIdx !== "undefined") previewSynergyIdx = -1;
  if (typeof previewWsSplitIdx !== "undefined") previewWsSplitIdx = -1;
  draw();
}
function isWeaponSetOverCap(id, path, mode = paintMode) {
  if (mode !== "set1" && mode !== "set2") return false;
  if (!path?.length) return false;
  const ownSet = mode === "set1" ? activeSet1 : activeSet2;
  if (ownSet.has(id)) return false;
  return paidSetPoints([...ownSet,...path],N) > weaponSetLimit(B);
}
function renderWeaponSetPaintPill() {
  const el = $("#wsPaint");
  if (!el) return;
  if (page !== "Tree" || !B) {
    el.hidden = true;
    return;
  }
  el.hidden = false;
  const s1Count = paidSetPoints(B.set1,N);
  const s2Count = paidSetPoints(B.set2,N);
  el.innerHTML =
    `<button class="wsSeg shared${paintMode === "shared" ? " on" : ""}" data-a="paintMode" data-v="shared" type="button" aria-pressed="${paintMode === "shared" ? "true" : "false"}" title="Allocate / refund Shared passives (gold)">` +
    `<i class="wsDot shared" aria-hidden="true"></i>Shared</button>` +
    `<button class="wsSeg set1${paintMode === "set1" ? " on" : ""}" data-a="paintMode" data-v="set1" type="button" aria-pressed="${paintMode === "set1" ? "true" : "false"}" title="Allocate / refund Weapon Set I passives (ice-blue, max ${weaponSetLimit(B)})">` +
    `<i class="wsDot set1" aria-hidden="true"></i>Set I <em>${s1Count}/${weaponSetLimit(B)}</em></button>` +
    `<button class="wsSeg set2${paintMode === "set2" ? " on" : ""}" data-a="paintMode" data-v="set2" type="button" aria-pressed="${paintMode === "set2" ? "true" : "false"}" title="Allocate / refund Weapon Set II passives (ember-red, max ${weaponSetLimit(B)})">` +
    `<i class="wsDot set2" aria-hidden="true"></i>Set II <em>${s2Count}/${weaponSetLimit(B)}</em></button>`;
}
let jewelRadiusKey = "Medium", jewelHover = null, jewelPreview = null;

function updateJewelPreview() {
  const panel = $("#jewelPreview");
  const socket = N[jewelHover ?? sel];
  jewelPreview = null;
  if (!panel || socket?.k !== "socket" || socket.noRadius || typeof AtlasEngine === "undefined") {
    if (panel) panel.hidden = true;
    return;
  }
  const row = AtlasEngine.jewelSummary(socket.id, jewelRadiusKey, B);
  jewelPreview = { socket, ids: new Set(row.ids), radius: AtlasEngine.jewelRadii[jewelRadiusKey] };
  panel.innerHTML = jewelPanel(row, jewelRadiusKey);
  panel.hidden = false;
}

function setJewelHover(id) {
  if (jewelHover === id) return;
  jewelHover = id;
  updateJewelPreview();
  draw();
}

function focusJewelSocket(id) {
  if (N[id]?.k !== "socket" || N[id].noRadius) return;
  locate(id);
  fitJewelSocket();
}

function fitJewelSocket() {
  if (!jewelPreview || !W || !H) return;
  const { socket, radius } = jewelPreview;
  const offset = drawerHorizontalOffset() * Z;
  const width = W - 2 * Math.abs(offset);
  Z = Math.min(0.55, Math.max(100, Math.min(width - 90, H - 205)) / (2 * radius.outer));
  X = socket.x + offset / Z;
  Y = socket.y - 12 / Z;
  draw();
}

function selectJewelRadius(key) {
  if (!Object.hasOwn(AtlasEngine.jewelRadii, key)) return;
  jewelRadiusKey = key;
  updateJewelPreview();
  renderJewelRanks();
  if (jewelPreview && !jewelHover) fitJewelSocket();
  else draw();
}

function drawJewelRadius(x, y, { inner, outer }) {
  ctx.save();
  ctx.translate(x, y);
  ctx.beginPath();
  ctx.arc(0, 0, outer * Z, 0, 2 * Math.PI);
  if (inner) {
    ctx.moveTo(inner * Z, 0);
    ctx.arc(0, 0, inner * Z, 0, 2 * Math.PI, true);
  }
  ctx.fillStyle = "rgba(244,180,80,.075)";
  ctx.fill();
  ctx.strokeStyle = "#ffd28c";
  ctx.lineWidth = 1.6;
  ctx.shadowBlur = 9;
  ctx.shadowColor = "#ffac41";
  ctx.stroke();
  ctx.restore();
}

function mapUI() {
  jewelHover = null;
  updateJewelPreview();
  const modesEl = $("#modes");
  if (modesEl) {
    modesEl.innerHTML = "";
    modesEl.hidden = true;
  }
  renderPowerPill();
  renderRankPopover();
  renderDiffBar();
  renderPowerLegend();
  renderAscPicker();
  renderWeaponSetPaintPill();
  if (typeof AtlasBridge !== "undefined" && AtlasBridge.renderBar) {
    AtlasBridge.renderBar();
  }
  if (typeof unpinHoverTooltip === "function") unpinHoverTooltip(true);
  $("#hover").hidden = true;
  preview = selectedRankPath && selectedRankPath.id === sel && selectedRankPath.mode === paintMode
    ? selectedRankPath.path.slice() : routeForMode(sel, paintMode);
  let m = N[sel]?.a ? ascPathCost(B, preview, N) : preview.length,
    inOwnSet =
      paintMode === "set1"
        ? activeSet1.has(sel)
        : paintMode === "set2"
          ? activeSet2.has(sel)
          : active.has(sel),
    overAscCap = paintMode === "shared" && !inOwnSet && isAscAllocationOverCap(sel, preview),
    overWsCap = !inOwnSet && isWeaponSetOverCap(sel, preview, paintMode),
    ascUsed = ascPointsUsed(),
    wsUsed = paidSetPoints(B[paintMode],N),
    wsLbl = paintMode === "set1" ? "Set I" : paintMode === "set2" ? "Set II" : "";
  let tipActionHtml = "";
  if (N[sel]) {
    if (overAscCap) {
      tipActionHtml = `<p class="ascCapNote">Ascendancy budget (${ascUsed}/${ASC_POINT_CAP}) — refund ${ascUsed + m - ASC_POINT_CAP} point${ascUsed + m - ASC_POINT_CAP > 1 ? "s" : ""} first</p>`;
    } else if (overWsCap) {
      tipActionHtml = `<p class="ascCapNote">Weapon ${wsLbl} budget (${wsUsed}/${weaponSetLimit(B)}) — refund ${wsUsed + m - weaponSetLimit(B)} ${wsLbl} point${wsUsed + m - weaponSetLimit(B) > 1 ? "s" : ""} first</p>`;
    } else if (preview.length) {
      const btnLbl = inOwnSet
        ? `Refund ${m} ${wsLbl ? wsLbl + " " : ""}point${m > 1 ? "s" : ""}`
        : N[sel].choiceParent && !m ? "Switch culture" : `Allocate ${m} ${wsLbl ? wsLbl + " " : ""}point${m > 1 ? "s" : ""}`;
      tipActionHtml = btn(
        btnLbl,
        "apply",
        "",
        inOwnSet ? "refund" : paintMode === "set1" ? "ws1Btn" : paintMode === "set2" ? "ws2Btn" : "gold",
      );
    } else if (
      (paintMode === "set1" || paintMode === "set2") &&
      active.has(sel) &&
      typeof canMoveSharedNodeToSet === "function" &&
      canMoveSharedNodeToSet(sel, paintMode)
    ) {
      tipActionHtml = btn(
        `Move Shared → ${wsLbl}`,
        "moveSharedToSet",
        `${sel},${paintMode}`,
        paintMode === "set1" ? "ws1Btn" : "ws2Btn",
      );
    } else if (paintMode === "set1" && activeSet2.has(sel)) {
      tipActionHtml = `<p class="mutedSmall">Allocated in Weapon Set II — switch to Set II to refund.</p>`;
    } else if (paintMode === "set2" && activeSet1.has(sel)) {
      tipActionHtml = `<p class="mutedSmall">Allocated in Weapon Set I — switch to Set I to refund.</p>`;
    } else if (paintMode === "shared" && (activeSet1.has(sel) || activeSet2.has(sel))) {
      const which = activeSet1.has(sel) ? "Set I" : "Set II";
      tipActionHtml = `<p class="mutedSmall">Allocated in Weapon ${which} — switch to ${which} paint mode to edit.</p>`;
    } else if ((paintMode === "set1" || paintMode === "set2") && !isWeaponSetEligibleNode(N[sel])) {
      tipActionHtml = `<p class="mutedSmall">Ascendancy, Keystone and Jewel socket nodes are always Shared.</p>`;
    } else {
      tipActionHtml = "<p>Origin or unavailable path</p>";
    }
  }
  if (weaponMastery(N[sel]) && paintMode === "shared")
    tipActionHtml = "<p>Allocate Manifold Master, then paint one free mastery per Weapon Set.</p>";
  const parent = N[sel]?.vr?.[0] || sel;
  const options = N[parent]?.effects?.flatMap((effect, i) => {
    const label = N[parent].v?.[i + 1]?.[0];
    return label ? [{effect, label}] : [];
  });
  if (options?.length && paintMode === "shared") {
    const cost = active.has(parent) ? 0 : ascPathCost(B, route(parent), N);
    const prompt = parent !== 635 ? "Choose " + N[parent].d[0] + (cost ? " (" + cost + " Asc pts)" : "") : cost ? `Choose a Warband and allocate its path (${cost} Asc pts).` : "Choose a Warband to reveal its passives.";
    tipActionHtml += `<p>${esc(prompt)}${parent === 635 ? " Switching refunds the previous branch." : ""}</p>` +
      options.map(({effect, label}) => btn(label, "treeVariant", parent + "," + effect,
        B.variants?.[parent] === effect ? "gold" : "")).join("");
  }
  $("#tip").innerHTML = N[sel]
    ? btn("×", "deselect", "", "close") +
      info(N[sel]) +
      (preview.length ? renderNodeImpactHtml(N[sel], preview) : "") +
      tipActionHtml
    : "";
  $("[data-a=undo]").disabled = !past.length;
  $("[data-a=redo]").disabled = !future.length;
  resize();
}
function resize() {
  if (page !== "Tree") return;
  W = cv.clientWidth;
  H = cv.clientHeight;
  DPR = Math.min(devicePixelRatio || 1, 3);
  cv.width = Math.round(W * DPR);
  cv.height = Math.round(H * DPR);
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  draw();
}
new ResizeObserver(() => {
  if (active) resize();
}).observe(cv);
function zoom(f, x = W / 2, y = H / 2) {
  let z = Math.max(0.009, Math.min(1.6, Z * f));
  X += (x - W / 2) * (1 / Z - 1 / z);
  Y += (y - H / 2) * (1 / Z - 1 / z);
  Z = z;
  if (ascPickerOpen) {
    ascPickerOpen = false;
    renderAscPicker();
  }
  draw();
}
function fit() {
  let a = L.filter(
    (n) =>
      (!n.a || (B?.asc && n.a === B.asc)) &&
      (active.has(n.id) || activeSet1.has(n.id) || activeSet2.has(n.id) || roots.includes(n.id)),
  );
  if (!a.length) return;
  const pts = a.map((n) => nodeWorldPos(n));
  X = (Math.max(...pts.map((p) => p.x)) + Math.min(...pts.map((p) => p.x))) / 2;
  Y = (Math.max(...pts.map((p) => p.y)) + Math.min(...pts.map((p) => p.y))) / 2;
  Z = Math.min(
    0.55,
    (W - 42) / (2 * Math.max(1, ...pts.map((p) => Math.abs(X - p.x)))),
    Math.max(H - 170, 90) /
      (2 * Math.max(1, ...pts.map((p) => Math.abs(Y - p.y)))),
  );
  sel = null;
  ascPickerOpen = false;
  closeFindList();
  mapUI();
}
function locate(i) {
  const opts = arguments[1] || {};
  let n = N[i];
  if (!treeNodeVisible(n)) return;
  selectedRankPath = opts.pathIds?.length ? { id: i, mode: paintMode, path: opts.pathIds.slice() } : null;
  const pos = nodeWorldPos(n);
  sel = i;
  ascPickerOpen = false;
  Z = Math.max(n.a ? 0.45 : 0.42, Z);
  const keepDrawer = page === "Tree" && typeof drawer !== "undefined" && !!drawer;
  X = pos.x + (keepDrawer ? drawerHorizontalOffset() : 0);
  Y = pos.y;
  page = "Tree";
  closeFindList();
  if (!opts.keepRankPopover && typeof powerMenuOpen !== "undefined" && powerMenuOpen) {
    powerMenuOpen = false;
  }
  if (keepDrawer || opts.keepRankPopover) {
    mapUI();
    sidebar();
  } else {
    render();
  }
}
function draw() {
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(paint);
}
function drawPill(x, y, w, h, r, fill, stroke, lineWidth = 1) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") {
    ctx.roundRect(x, y, w, h, rad);
  } else {
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.lineTo(x + w, y + rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.lineTo(x + w - rad, y + h);
    ctx.lineTo(x + rad, y + h);
    ctx.lineTo(x, y + h - rad);
    ctx.lineTo(x, y + rad);
    ctx.closePath();
  }
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
}

const masterySheet = new Image();
masterySheet.onload = () => { if (active) draw(); };
masterySheet.src = "masteries.webp";
let masterySource, masteryCenters;
function drawMasteries() {
  if (!masterySheet.naturalWidth || typeof masteryTiles === "undefined") return;
  if (masterySource !== L) {
    masterySource = L;
    masteryCenters = L.filter(n => n.oi && masteryTiles[n.id] != null);
  }
  ctx.save();
  ctx.globalAlpha = .26;
  const size = 440 * Z;
  for (const n of masteryCenters) {
    const x = (n.x - X) * Z + W / 2 - size / 2;
    const y = (n.y - Y) * Z + H / 2 - size / 2;
    if (x < -size || y < -size || x > W || y > H) continue;
    const tile = masteryTiles[n.id];
    ctx.drawImage(masterySheet, tile % 8 * 122, Math.floor(tile / 8) * 120, 122, 120, x, y, size, size);
  }
  ctx.restore();
}

const portrait = new Image();
portrait.onload = draw;
let portraitId, medallionCache, lastMedallionKey;

// Pack repeated faces and rims into one bounded sheet. Keep live state halos
// outside the cache so hover, search and power overlays never go stale.
const faces = new Map();
let faceSheet, faceX = 0, faceY = 0, rowHeight = 0;
const pipColors = { Strength: "#ff5145", Dexterity: "#33e891", Intelligence: "#489cff" };
function drawFace(n, radius, color, bright) {
  const pip = n.d?.[0] === "Attribute" && (n.name === "Attribute" || Object.hasOwn(pipColors, n.name));
  // The 1.0 class-start tile is a TEMP placeholder.
  const icon = sprite.naturalWidth && !(n.k === "start" && !n.a) ? n.icon : -1;
  const size = radius * DPR < 9 ? 24 : radius * DPR < 23 ? 64 : 144;
  const key = [size, n.k, pip ? n.name : icon, color, bright].join("/");
  let cell = faces.get(key);
  if (!cell) {
    if (!faceSheet) {
      faceSheet = document.createElement("canvas");
      faceSheet.width = faceSheet.height = 2048;
    }
    if (faceX + size > faceSheet.width) {
      faceX = 0;
      faceY += rowHeight;
      rowHeight = 0;
    }
    if (faceY + size > faceSheet.height) {
      faces.clear();
      faceX = faceY = rowHeight = 0;
      faceSheet.getContext("2d").clearRect(0, 0, 2048, 2048);
    }
    cell = { x: faceX, y: faceY };
    faces.set(key, cell);
    faceX += size;
    rowHeight = Math.max(rowHeight, size);
    const g = faceSheet.getContext("2d");
    g.save();
    g.translate(cell.x + size / 2, cell.y + size / 2);
    const r = size * .4;
    const small = n.k === "small", socket = n.k === "socket", crest = n.k === "key";
    const rim = crest && !bright ? "#edbf75" : color;
    const width = Math.max(1.6, Math.min(3, r * .09));
    function border(scale, sides, stroke, weight, fill) {
      g.beginPath();
      if (!sides) g.arc(0, 0, r * scale, 0, 7);
      else for (let i = 0; i <= sides; i++) {
        const a = i * 2 * Math.PI / sides;
        g.lineTo(Math.sin(a) * r * scale, Math.cos(a) * r * scale);
      }
      if (fill) { g.fillStyle = fill; g.fill(); }
      g.strokeStyle = stroke;
      g.lineWidth = weight;
      g.stroke();
    }
    border(1, socket ? 8 : 0, rim, width, "#090e17");
    if (socket) {
      border(.87, 4, "#a5ded8", width * .68, "#193133");
      border(.49, 8, rim, width * .55, "#080e16");
    } else if (!small) {
      border(.88, 0, bright ? rim : "#80603b", width * .62);
      const count = crest ? 12 : 4;
      for (let i = 0; i < count; i++) {
        g.rotate(2 * Math.PI / count);
        g.beginPath();
        g.moveTo(0, -r * (crest && i % 3 === 0 ? 1.21 : 1.09));
        g.lineTo(r * .13, -r * .97);
        g.lineTo(0, -r * .83);
        g.lineTo(-r * .13, -r * .97);
        g.fillStyle = rim;
        g.fill();
      }
    }
    if (!socket) {
      g.beginPath();
      g.arc(0, 0, r, Math.PI * 1.03, Math.PI * 1.57);
      g.strokeStyle = small ? "#dfedff99" : "#fff1c5dd";
      g.lineWidth = width * .65;
      g.stroke();
    }
    if (pip) {
      const colors = Object.values(pipColors);
      for (let i = 0; i < 3; i++) {
        g.beginPath();
        g.moveTo(0, 0);
        g.arc(0, 0, r * .88, i * 2.094 - 1.57, (i + 1) * 2.094 - 1.56);
        g.fillStyle = pipColors[n.name] || colors[i];
        g.fill();
      }
      g.fillStyle = "#fff";
      g.fillRect(-r * .62, -r * .14, r * 1.24, r * .28);
      g.fillRect(-r * .14, -r * .62, r * .28, r * 1.24);
    } else if (!socket && icon < 0) {
      border(.65, 4, rim, width * .75, "#192538");
      border(.29, 0, rim, width * .6, rim);
    } else if (!socket && icon >= 0) {
      const u = r * (small ? .92 : .82);
      g.beginPath();
      g.arc(0, 0, u, 0, 7);
      g.clip();
      g.globalAlpha = bright ? 1 : .85;
      g.drawImage(sprite, icon % 32 * 88, Math.floor(icon / 32) * 88, 88, 88, -u, -u, u * 2, u * 2);
    }
    g.restore();
  }
  const half = radius * 1.25;
  ctx.drawImage(faceSheet, cell.x, cell.y, size, size, -half, -half, half * 2, half * 2);
}

function drawCenterMedallionBackdrop() {
  if (!B || !W || !H) return null;
  const cx = (0 - X) * Z + W / 2;
  const cy = (0 - Y) * Z + H / 2;
  const mr = ASC_MEDALLION_R * Z;
  if (cx + mr < -60 || cx - mr > W + 60 || cy + mr < -60 || cy - mr > H + 60) {
    return null;
  }

  const hero = T.pics?.[B.asc];
  if (hero && hero !== portraitId) {
    portraitId = hero;
    portrait.src = `hero${hero}.webp`;
  }
  // Reuse the large portrait, gradients and engraving during pans. Wait for
  // a repeated scale so a wheel gesture doesn't allocate a sheet per step.
  const key = [mr, DPR, hero, portrait.complete].join("/");
  if (mr >= 300 && key === lastMedallionKey) {
    const span = Math.ceil(mr * 2.25);
    if (medallionCache?.key !== key) {
      const sheet = document.createElement("canvas");
      sheet.width = sheet.height = Math.min(2048, Math.ceil(span * DPR));
      const g = sheet.getContext("2d");
      const scale = sheet.width / span;
      g.setTransform(scale, 0, 0, scale, 0, 0);
      paintMedallion(g, span / 2, span / 2, mr, hero);
      medallionCache = { key, sheet };
    }
    ctx.drawImage(medallionCache.sheet, cx - span / 2, cy - span / 2, span, span);
  } else {
    paintMedallion(ctx, cx, cy, mr, hero);
  }
  lastMedallionKey = key;
  return { cx, cy, mr };
}

function paintMedallion(ctx, cx, cy, mr, hero) {
  ctx.save();
  // Soft dark atmospheric outer halo separating medallion cleanly from starfield
  if (typeof ctx.createRadialGradient === "function") {
    const outerG = ctx.createRadialGradient(cx, cy, mr * 0.94, cx, cy, mr * 1.12);
    outerG.addColorStop(0, "rgba(4, 6, 12, 0.56)");
    outerG.addColorStop(1, "rgba(4, 6, 12, 0)");
    ctx.beginPath();
    ctx.arc(cx, cy, mr * 1.12, 0, Math.PI * 2);
    ctx.fillStyle = outerG;
    ctx.fill();

    // Deep dark translucent obsidian radial backing
    const bg = ctx.createRadialGradient(cx, cy - mr * 0.14, mr * 0.04, cx, cy, mr);
    bg.addColorStop(0, "rgba(18, 22, 34, 0.78)");
    bg.addColorStop(0.55, "rgba(10, 13, 21, 0.85)");
    bg.addColorStop(0.9, "rgba(7, 9, 15, 0.91)");
    bg.addColorStop(1, "rgba(24, 19, 13, 0.92)");
    ctx.beginPath();
    ctx.arc(cx, cy, mr, 0, Math.PI * 2);
    ctx.fillStyle = bg;
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.arc(cx, cy, mr, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(10, 13, 21, 0.86)";
    ctx.fill();
  }

  if (hero && portrait.complete && portrait.naturalWidth) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, mr * .98, 0, 7);
    ctx.clip();
    ctx.globalAlpha = .24;
    ctx.drawImage(portrait, cx - mr, cy - mr, mr * 2, mr * 2);
    ctx.restore();
  }
  // Subtle astrolabe interior guide ring & perimeter hairline ticks
  const innerInset = Math.max(4, Math.min(18, 24 * Z));
  const innerR = Math.max(10, mr - innerInset);
  if (mr >= 60) {
    ctx.beginPath();
    ctx.arc(cx, cy, mr * 0.88, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(214, 174, 108, 0.075)";
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.beginPath();
    for (let i = 0; i < 12; i++) {
      const ang = (i * Math.PI) / 6;
      const r0 = innerR;
      const r1 = mr;
      ctx.moveTo(cx + Math.cos(ang) * r0, cy + Math.sin(ang) * r0);
      ctx.lineTo(cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1);
    }
    ctx.strokeStyle = "rgba(214, 174, 108, 0.17)";
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // Delicate antique-gold double-hairline circular ring
  ctx.beginPath();
  ctx.arc(cx, cy, mr, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(231, 190, 118, 0.78)";
  ctx.lineWidth = Math.max(1, Math.min(2, Z * 4.5));
  ctx.stroke();

  if (mr >= 24) {
    ctx.beginPath();
    ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(214, 174, 108, 0.55)";
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  if (mr > 110) {
    ctx.beginPath();
    for (let i = 0; i <= 144; i++) {
      const angle = i * Math.PI / 72;
      const r = mr - innerInset * (i % 2 ? .23 : .77);
      if (i) ctx.lineTo(cx + r * Math.cos(angle), cy + r * Math.sin(angle));
      else ctx.moveTo(cx + r, cy);
    }
    ctx.strokeStyle = "#c4945277";
    ctx.stroke();
  }
  // Quiet cardinal antique-gold diamond finials
  if (mr >= 90) {
    const dSz = Math.max(2.6, Math.min(5, mr * 0.013));
    ctx.fillStyle = "rgba(226, 187, 122, 0.62)";
    for (let i = 0; i < 4; i++) {
      const ang = (i * Math.PI) / 2;
      const dx = cx + Math.cos(ang) * mr;
      const dy = cy + Math.sin(ang) * mr;
      ctx.beginPath();
      ctx.moveTo(dx, dy - dSz);
      ctx.lineTo(dx + dSz, dy);
      ctx.lineTo(dx, dy + dSz);
      ctx.lineTo(dx - dSz, dy);
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawCenterMedallionOverlay(geom) {
  ascControls = [];
  ascTitleBox = null;
  if (!geom || !B) return;
  const { cx, cy, mr } = geom;
  ctx.save();
  const used = ascPointsUsed();
  const hasAsc = Boolean(B.asc);

  if (hasAsc && mr >= 78) {
    // Crisp small-caps Ascendancy header pill neatly seated inside top interior arc
    const titleStr = B.asc.toUpperCase();
    const countStr = `· ${used}/${ASC_POINT_CAP} ▾`;
    let fontSize = Math.max(9.5, Math.min(13, mr * 0.044));
    const yRatio = 0.855;
    const chordW = 2 * mr * Math.sqrt(Math.max(0.05, 1 - yRatio * yRatio)) * 0.94;
    ctx.font = `600 ${fontSize.toFixed(1)}px system-ui`;
    let tW = ctx.measureText(titleStr).width;
    let cW = ctx.measureText("  " + countStr).width;
    let pillW = tW + cW + 24;
    if (pillW > chordW && pillW > 1) {
      fontSize = Math.max(8.5, fontSize * (chordW / pillW));
      ctx.font = `600 ${fontSize.toFixed(1)}px system-ui`;
      tW = ctx.measureText(titleStr).width;
      cW = ctx.measureText("  " + countStr).width;
      pillW = tW + cW + 20;
    }
    const pillH = Math.max(20, Math.round(fontSize * 1.95));
    const pillX = cx - pillW / 2;
    const pillY = cy - mr * yRatio - pillH / 2;
    const hot = ascPickerOpen || ascControlHover?.type === "title";
    drawPill(
      pillX,
      pillY,
      pillW,
      pillH,
      pillH / 2,
      hot ? "rgba(26, 23, 18, 0.95)" : "rgba(10, 12, 19, 0.90)",
      hot ? "rgba(236, 194, 126, 0.66)" : "rgba(214, 174, 108, 0.32)",
      1,
    );
    const baseY = pillY + pillH / 2 + fontSize * 0.34;
    const textX = pillX + (pillW - (tW + cW)) / 2;
    ctx.fillStyle = hot ? "#f6dc9f" : "#dfbe82";
    ctx.fillText(titleStr, textX, baseY);
    ctx.fillStyle = used >= ASC_POINT_CAP ? "#e8c486" : "#98a3b8";
    ctx.fillText("  " + countStr, textX + tW, baseY);
    const box = { type: "title", x: pillX, y: pillY, w: pillW, h: pillH };
    ascTitleBox = box;
    ascControls.push(box);
  } else if (!hasAsc && mr >= 75) {
    // No ascendancy selected yet: render clean class Ascendancy choices inside the center medallion
    const choices = T?.classes?.[B.cls] || [];
    const headFont = Math.max(10, Math.min(13.5, mr * 0.048));
    const subFont = Math.max(9, Math.min(11.5, mr * 0.038));
    const btnFont = Math.max(10, Math.min(13, mr * 0.046));
    const btnH = Math.max(24, Math.min(34, mr * 0.125));
    const gap = Math.max(6, Math.min(11, mr * 0.034));
    const totalH = headFont + subFont + 18 + choices.length * btnH + Math.max(0, choices.length - 1) * gap;
    let curY = cy - totalH / 2;

    ctx.textAlign = "center";
    ctx.font = `600 ${headFont.toFixed(1)}px system-ui`;
    ctx.fillStyle = "#e2c389";
    ctx.fillText("CHOOSE ASCENDANCY", cx, curY + headFont);
    curY += headFont + 5;

    ctx.font = `500 ${subFont.toFixed(1)}px system-ui`;
    ctx.fillStyle = "#8a95aa";
    ctx.fillText(`${B.cls || "Class"} · 0/${ASC_POINT_CAP}`, cx, curY + subFont);
    curY += subFont + 13;

    ctx.font = `500 ${btnFont.toFixed(1)}px system-ui`;
    const btnW = Math.max(120, Math.min(mr * 1.16, 224));
    for (const ascName of choices) {
      const bx = cx - btnW / 2;
      const by = curY;
      const isHover = ascControlHover?.type === "choice" && ascControlHover.asc === ascName;
      drawPill(
        bx,
        by,
        btnW,
        btnH,
        7,
        isHover ? "rgba(236, 194, 126, 0.16)" : "rgba(13, 17, 27, 0.88)",
        isHover ? "rgba(236, 194, 126, 0.68)" : "rgba(214, 174, 108, 0.30)",
        1,
      );
      ctx.fillStyle = isHover ? "#f8e2b0" : "#d8dee9";
      ctx.fillText(ascName, cx, by + btnH / 2 + btnFont * 0.34);
      ascControls.push({ type: "choice", asc: ascName, x: bx, y: by, w: btnW, h: btnH });
      curY += btnH + gap;
    }
    ctx.textAlign = "left";
  }

  ctx.restore();
}

function hitAscControl(x, y) {
  for (let i = 0; i < ascControls.length; i++) {
    const c = ascControls[i];
    if (x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h) {
      return c;
    }
  }
  return null;
}

let searchFade = 0;
const aheadColors = ["#c084fc", "#9995ff", "#ed8adc"];
function aheadPassives(b) {
  const ahead = new Set();
  if (Array.isArray(b.liveIds)) {
    for (const [pool, live] of passivePools) {
      const owned = new Set(b[live] || []);
      for (const id of b[pool] || []) if (!owned.has(id)) ahead.add(id);
    }
  }
  return ahead;
}
function paint() {
  if (page !== "Tree") return;
  let x = (n) => (nodeWorldPos(n).x - X) * Z + W / 2,
    y = (n) => (nodeWorldPos(n).y - Y) * Z + H / 2,
    litShared = (i) => active.has(i) || roots.includes(i),
    litSet1 = (i) => activeSet1.has(i),
    litSet2 = (i) => activeSet2.has(i),
    lit = (i) => litShared(i) || litSet1(i) || litSet2(i),
    trace = new Set(preview),
    rankTrace = new Set(rankHoverPath || []),
    selInOwn =
      paintMode === "set1"
        ? activeSet1.has(sel)
        : paintMode === "set2"
          ? activeSet2.has(sel)
          : active.has(sel);
  ctx.clearRect(0, 0, W, H);
  ctx.save();
  ctx.globalAlpha = .16;
  drawNightSky();
  ctx.restore();
  drawMasteries();
  const medallionGeom = drawCenterMedallionBackdrop();
  const valid = treeNodeVisible;
  visible = L.filter(
    (n) =>
      valid(n) &&
      Math.abs(x(n) - W / 2) < W / 2 + 150 &&
      Math.abs(y(n) - H / 2) < H / 2 + 150,
  );
  // 0: main unalloc, 1: asc unalloc, 2: shared gold, 3: set1 ice-blue, 4: set2 ember-red,
  // 5: preview route, 6: swapCut, 7: swapAdd, 8: wsPreviewSet1, 9: wsPreviewSet2, 10: rankHoverRoute
  // 11–13 use the same solid geometry for points beyond the last PoB save.
  const ahead = aheadPassives(B);
  const paths = Array.from({ length: 14 }, () => []);
  ensureEdgeCurveCache();
  const dx = (W / 2 + 8) / Z, dy = (H / 2 + 8) / Z;
  const anchor = (id) => litShared(id) || (paintMode === "set1" && litSet1(id)) ||
    (paintMode === "set2" && litSet2(id));
  const onPath = (set, a, b, connected) =>
    (set.has(a) && (set.has(b) || connected(b))) || (set.has(b) && connected(a));
  const selectedAnchor = (id) => !selInOwn && anchor(id);
  const anchor1 = (id) => litShared(id) || litSet1(id);
  const anchor2 = (id) => litShared(id) || litSet2(id);
  for (const { a: n, b: m, left, right, top, bottom } of treeEdges) {
    if (left > X + dx || right < X - dx || top > Y + dy || bottom < Y - dy) continue;
    if (!valid(n) || !valid(m)) continue;
    const j = m.id;
    const aShared = litShared(n.id) && litShared(j),
      aSet1 = !aShared && anchor1(n.id) && anchor1(j),
      aSet2 = !aShared && anchor2(n.id) && anchor2(j),
      p = onPath(trace, n.id, j, selectedAnchor),
      rh = onPath(rankTrace, n.id, j, anchor),
      sc = onPath(swapCut, n.id, j, lit),
      sa = onPath(swapAdd, n.id, j, lit),
      wp1 = onPath(wsPreviewSet1, n.id, j, anchor1),
      wp2 = onPath(wsPreviewSet2, n.id, j, anchor2);
    const allocated = aSet2 ? 4 : aSet1 ? 3 : aShared ? 2 : 0;
    const offset = allocated && (ahead.has(n.id) || ahead.has(j)) ? 9 : 0;
    paths[
      rh
        ? 10
        : wp2
          ? 9
          : wp1
            ? 8
            : sc
              ? 6
              : sa
                ? 7
                : p
                  ? 5
                  : allocated ? allocated + offset : n.a ? 1 : 0
    ].push([n, m]);
  }
  const searching = high.size > 0;
  searchFade += (Number(searching) - searchFade) * .35;
  if (Math.abs(Number(searching) - searchFade) > .02) draw();
  else searchFade = Number(searching);
  const previewRouteColor = selInOwn
    ? "#ff9979"
    : paintMode === "set1"
      ? "#5ec8ff"
      : paintMode === "set2"
        ? "#ff785a"
        : "#69efe2";
  paths.forEach((pairs, i) => {
    if (!pairs.length) return;
    ctx.save();
    if (i < 2) ctx.globalAlpha = 1 - .52 * searchFade;
    ctx.beginPath();
    const drawn = new Set();
    for (let [a, b] of pairs) {
      const ek = edgeCurveKey(a.id, b.id);
      if (drawn.has(ek)) continue;
      drawn.add(ek);
      strokeEdge(ctx, a, b, x, y);
    }
    ctx.strokeStyle = [
      "rgba(155,170,194,.46)",
      "#3c475e",
      "#f9bf62",
      "#5ec8ff",
      "#ff785a",
      previewRouteColor,
      "#ff6b60",
      "#5effc2",
      "#5ec8ff",
      "#ff785a",
      "#79f8e4",
      ...aheadColors,
    ][i];
    if (i >= 2 && i <= 4) {
      ctx.lineWidth = Math.min(5, 2.6 + Z * 5);
      ctx.shadowColor = ["#ef8100", "#137aff", "#ff2233"][i - 2];
      ctx.shadowBlur = 4;
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = ["#fff3ba", "#cceeff", "#ffb0a1"][i - 2];
      ctx.lineWidth = Math.min(2.4, 1 + Z * 2);
    } else {
      ctx.lineWidth = i >= 5 ? Math.min(5, 2 + Z * 5) : Math.min(1.5, 1.12 + Z * .65);
      ctx.shadowColor = ctx.strokeStyle;
      ctx.shadowBlur = i >= 5 ? 7 : 0;
    }
    ctx.stroke();
    ctx.restore();
  });
  drawCenterMedallionOverlay(medallionGeom);
  if (jewelPreview) drawJewelRadius(x(jewelPreview.socket), y(jewelPreview.socket), jewelPreview.radius);
  // Pre-fetch cached Node Power heatmap (zero per-frame recalculation!)
  const pmap = getActivePowerMap();
  const powerNodes = pmap?.data?.nodes || null;
  const ascRemaining = Math.max(0, ASC_POINT_CAP - ascPointsUsed());

  const tierRankOf = (n) => {
    if (n.id === sel || n.id === rankHoverId) return 5;
    if (high.has(n.id)) return 4;
    if (!powerNodes || lit(n.id)) return 0;
    const pe = powerNodes[n.id];
    if (!pe) return 0;
    const t =
      powerMode === "dps"
        ? pe.tierDps
        : powerMode === "ehp"
          ? pe.tierEhp
          : pe.tierCombined;
    return t === "S" ? 3 : t === "A" ? 2 : t === "B" ? 1 : 0;
  };

  // Draw muted nodes first, then Tier B -> Tier A -> Tier S -> highlighted/selected on top so glows are never covered
  const ordered =
    searching || pmap || rankHoverId != null
      ? visible.slice().sort((a, b) => tierRankOf(a) - tierRankOf(b))
      : visible;
  for (let n of ordered) {
    const pos = nodeWorldPos(n);
    let isSet1 = litSet1(n.id),
      isSet2 = litSet2(n.id),
      isWsPrev1 = wsPreviewSet1.has(n.id),
      isWsPrev2 = wsPreviewSet2.has(n.id),
      on = lit(n.id),
      big = n.k !== "small",
      baseR = n.a
        ? (n.k === "start" ? 56 : big ? 60 : 32) * pos.scale
        : n.k === "key"
          ? 82
          : big
            ? 63
            : 32,
      r = Math.max(on ? 2.6 : 1.5, Math.min(58, baseR * Z)),
      isCut = swapCut.has(n.id),
      isAdd = swapAdd.has(n.id),
      isRankHov = n.id === rankHoverId || rankTrace.has(n.id),
      hi = high.has(n.id),
      rawPEntry = !on && powerNodes ? powerNodes[n.id] : null,
      pEntry =
        rawPEntry &&
        (!powerPerPoint || !n.a || (rawPEntry.cost != null && rawPEntry.cost <= ascRemaining))
          ? rawPEntry
          : null,
      pStyle = pEntry ? powerNodeStyle(pEntry, powerMode) : null,
      isTierS = pStyle?.tier === "S",
      isTierA = pStyle?.tier === "A";
    n.sx = (pos.x - X) * Z + W / 2;
    n.sy = (pos.y - Y) * Z + H / 2;
    n.r = r;
    ctx.save();
    ctx.translate(n.sx, n.sy);
    if (searchFade && !on && !hi && !isCut && !isAdd && !isWsPrev1 && !isWsPrev2 && !isRankHov && n.id !== sel) {
      ctx.globalAlpha = 1 - .58 * searchFade;
    } else if (pmap && !on && !pStyle && !isCut && !isAdd && !isWsPrev1 && !isWsPrev2 && !isRankHov && !hi && n.id !== sel) {
      // Subtly dim below-P45 / zero-gain unallocated nodes so Tier S & A standout clusters command immediate focus
      ctx.globalAlpha = 0.36;
    } else if (pmap && !on && pStyle?.tier === "B" && !isRankHov && !hi && n.id !== sel) {
      ctx.globalAlpha = 0.72;
    }
    function ring(radius, fill, stroke, w = 1) {
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, 7);
      if (fill) {
        ctx.fillStyle = fill;
        ctx.fill();
      }
      if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = w;
        ctx.stroke();
      }
    }
    let c = isWsPrev2
      ? "#ff785a"
      : isWsPrev1
        ? "#5ec8ff"
        : isCut
          ? "#ff6b60"
          : isAdd
            ? "#5effc2"
            : isRankHov
              ? "#79f8e4"
              : hi
                ? "#5bffdf"
                : isSet2
                  ? "#ff8b70"
                  : isSet1
                    ? "#73d2ff"
                    : on
                      ? "#ffda84"
                      : pStyle
                        ? pStyle.stroke
                        : big
                          ? "#a4906f"
                          : "#74869b";
    const aheadColor = ahead.has(n.id) && !hi && !isCut && !isAdd && !isRankHov && !isWsPrev1 && !isWsPrev2
      ? aheadColors[isSet2 ? 2 : isSet1 ? 1 : 0] : null;
    if (aheadColor) c = aheadColor;
    if (n.id === rankHoverId) {
      const auraR = Math.max(r + 16, big ? 24 : 15);
      ring(auraR, "rgba(121, 248, 228, 0.24)", null, 0);
      ring(Math.max(r + 6, 10), null, "#79f8e4", 2.6);
      ring(Math.max(r + 11, 14), null, "rgba(248, 212, 134, 0.85)", 1.4);
    } else if (hi) {
      const auraR = Math.max(r + 14, big ? 20 : 14);
      ring(auraR, "rgba(91, 255, 223, 0.20)", null, 0);
      ring(Math.max(r + 6, 9), null, "#5bffdf", 2.4);
      ring(Math.max(r + 11, 13), null, "rgba(91, 255, 223, 0.72)", 1.3);
    } else if (isWsPrev1 || isWsPrev2) {
      const wsFill = isWsPrev1 ? "rgba(94, 200, 255, 0.18)" : "rgba(255, 120, 90, 0.18)";
      ring(Math.max(r + 11, big ? 16 : 11), wsFill, null, 0);
      ring(r + 5.5, null, c, 2.2);
      ring(r + 9.5, null, c, 1.1);
    } else if (isCut || isAdd || n.id === sel) {
      ring(r + 6, null, isCut || isAdd ? c : "#fff1c3", 2.2);
      ring(r + 10, null, c);
    } else if (aheadColor) {
      ctx.shadowColor = c;
      ctx.shadowBlur = 7;
      ring(r + 1.5, null, c, 2);
    } else if (isSet1 || isSet2) {
      const wsAura = isSet1 ? "rgba(94, 200, 255, 0.16)" : "rgba(255, 120, 90, 0.16)";
      const wsRing = isSet1 ? "rgba(94, 200, 255, 0.72)" : "rgba(255, 120, 90, 0.72)";
      ring(r + (big ? 8 : 5), wsAura, null, 0);
      ring(r + (big ? 3.5 : 2), null, wsRing, 1.35);
    } else if (pStyle) {
      if (isTierS) {
        // Tier S (top 8%): radiant double-ring halo + warm outer radial bloom
        const bloomR = Math.max(r + (big ? 22 : 12), big ? 28 : 14);
        if (typeof ctx.createRadialGradient === "function") {
          const [br, bg, bb] = pStyle.bloomRgb || pStyle.rgb;
          const grad = ctx.createRadialGradient(0, 0, Math.max(2, r * 0.6), 0, 0, bloomR);
          grad.addColorStop(0, `rgba(${br},${bg},${bb},0.46)`);
          grad.addColorStop(0.45, `rgba(${br},${bg},${bb},0.20)`);
          grad.addColorStop(1, `rgba(${br},${bg},${bb},0)`);
          ring(bloomR, grad, null, 0);
        } else {
          ring(bloomR, pStyle.haloOuter, null, 0);
        }
        ring(Math.max(r + (big ? 5.5 : 3.5), big ? 9 : 6), null, pStyle.ringPrimary, big ? 2.35 : 1.7);
        ring(Math.max(r + (big ? 10.5 : 6.5), big ? 14 : 9), null, pStyle.topOuter, big ? 1.35 : 1.0);
      } else if (isTierA) {
        // Tier A (P75–P92): crisp single medium ring, clearly subordinate to Tier S
        const auraA = Math.max(r + (big ? 8 : 4.5), big ? 12 : 7);
        ring(auraA, pStyle.haloInner, null, 0);
        ring(Math.max(r + (big ? 3.5 : 2), big ? 6.5 : 4.5), null, pStyle.ringPrimary, big ? 1.55 : 1.15);
      } else {
        // Tier B (P45–P75): faint low-opacity subtle rim
        ring(Math.max(r + (big ? 2.2 : 1.2), big ? 4.5 : 3), null, pStyle.ringPrimary, 0.95);
      }
    } else if (n.a && n.k === "start") {
      // Subtle antique-gold origin halo for the Ascendancy root node
      ring(r + Math.max(4, r * 0.28), null, "rgba(236, 194, 126, 0.34)", 1.2);
    }
    if (on || hi || isCut || isAdd || isWsPrev1 || isWsPrev2 || isRankHov || isTierS || isTierA) {
      ctx.shadowBlur = hi || n.id === rankHoverId
        ? 20
        : isTierS
          ? (big ? 19 : 11)
          : isTierA
            ? (big ? 7 : 4)
            : big || isCut || isAdd || isWsPrev1 || isWsPrev2
              ? 16
              : 8;
      ctx.shadowColor =
        isRankHov
          ? "#79f8e4"
          : isWsPrev1 || isSet1
            ? "#5ec8ff"
            : isWsPrev2 || isSet2
              ? "#ff785a"
              : isCut || isAdd || hi
                ? c
                : isTierS || isTierA
                  ? pStyle.stroke
                  : "#ffa332";
    }
    if (aheadColor) ctx.shadowColor = aheadColor;
    if (on && !hi) ctx.shadowBlur = 4;
    const covered = jewelPreview?.ids.has(n.id);
    if (covered) {
      ctx.globalAlpha = 1;
      ctx.shadowColor = "#ffc164";
      ctx.shadowBlur = big ? 12 : 5;
      ring(r + (big ? 4 : 2), "#ffc46924", big ? "#ffda90" : "#efbe78ad", big ? 1.8 : 1);
    }
    drawFace(n, r, c, on || hi || isWsPrev1 || isWsPrev2 || isTierS || isRankHov || covered);
    ctx.restore();
  }
  let boxes = [];
  // Top-5 Standout Floating Callout Badges (on-screen notables/keystones only, >= 70px spacing, zero overlap!)
  if (pmap && powerNodes && !searching) {
    const badgeCandidates = [];
    for (let i = 0; i < visible.length; i++) {
      const n = visible[i];
      if (lit(n.id) || (n.k !== "big" && n.k !== "key")) continue;
      if (n.sx < 56 || n.sx > W - 56 || n.sy < 66 || n.sy > H - 54) continue;
      const pe = powerNodes[n.id];
      if (!pe) continue;
      if (powerPerPoint && n.a && (pe.cost == null || pe.cost > ascRemaining)) continue;
      const ps = powerNodeStyle(pe, powerMode);
      if (!ps || (ps.tier !== "S" && ps.tier !== "A")) continue;
      const metricVal =
        powerMode === "dps"
          ? powerPerPoint
            ? pe.dpsPerPoint
            : pe.dpsPct
          : powerMode === "ehp"
            ? powerPerPoint
              ? pe.ehpPerPoint
              : pe.ehpPct
            : pe.combined;
      if (!(metricVal > 0.05)) continue;
      badgeCandidates.push({ n, pe, ps, metricVal });
    }
    badgeCandidates.sort((a, b) => b.metricVal - a.metricVal || (a.pe.cost ?? 999) - (b.pe.cost ?? 999));

    const placedCenters = [];
    const MIN_BADGE_DIST = 72;
    let placedCount = 0;
    ctx.save();
    ctx.font = "600 11.5px system-ui";
    for (let i = 0; i < badgeCandidates.length && placedCount < 5; i++) {
      const { n, pe, ps } = badgeCandidates[i];
      if (placedCenters.some(([cx, cy]) => Math.hypot(n.sx - cx, n.sy - cy) < MIN_BADGE_DIST)) {
        continue;
      }
      const fmtVal = (v) => "+" + Number(v.toFixed(1)) + "%";
      let badgeText;
      if (powerMode === "dps") {
        badgeText = powerPerPoint ? `${fmtVal(pe.dpsPerPoint)}/pt` : fmtVal(pe.dpsPct);
      } else if (powerMode === "ehp") {
        badgeText = powerPerPoint ? `${fmtVal(pe.ehpPerPoint)}/pt` : fmtVal(pe.ehpPct);
      } else {
        const dVal = powerPerPoint ? pe.dpsPerPoint : pe.dpsPct;
        const eVal = powerPerPoint ? pe.ehpPerPoint : pe.ehpPct;
        if (eVal > dVal * 1.15 && eVal > 0.05) {
          badgeText = powerPerPoint ? `${fmtVal(eVal)} EHP/pt` : `${fmtVal(eVal)} EHP`;
        } else {
          badgeText = powerPerPoint ? `${fmtVal(dVal)}/pt` : fmtVal(dVal);
        }
      }
      const textW = ctx.measureText(badgeText).width;
      const pillW = Math.ceil(textW + 18);
      const pillH = 20;
      const pillX = Math.round(n.sx - pillW / 2);
      const pillY = Math.round(n.sy + n.r + (ps.tier === "S" ? 11 : 7));
      if (boxes.some((b) => pillX < b[1] + 6 && pillX + pillW > b[0] - 6 && Math.abs(pillY - b[2]) < 24)) {
        continue;
      }
      placedCenters.push([n.sx, n.sy]);
      boxes.push([pillX, pillX + pillW, pillY]);
      placedCount++;

      const [rCol, gCol, bCol] = ps.rgb;
      const borderCol =
        ps.tier === "S"
          ? `rgba(${rCol},${gCol},${bCol},0.88)`
          : `rgba(${rCol},${gCol},${bCol},0.55)`;
      drawPill(
        pillX,
        pillY,
        pillW,
        pillH,
        10,
        "rgba(8, 10, 17, 0.93)",
        borderCol,
        ps.tier === "S" ? 1.35 : 1,
      );
      // Small glowing tier dot
      ctx.beginPath();
      ctx.arc(pillX + 7.5, pillY + pillH / 2, 2.5, 0, Math.PI * 2);
      ctx.fillStyle = ps.stroke;
      ctx.fill();
      ctx.fillStyle = ps.tier === "S" ? "#fff2d6" : "#dce4f2";
      ctx.fillText(badgeText, pillX + 13, pillY + 14);
    }
    ctx.restore();
  }

  for (let n of visible
    .filter(
      (n) =>
        n.id === sel ||
        n.id === rankHoverId ||
        high.has(n.id) ||
        swapCut.has(n.id) ||
        swapAdd.has(n.id) ||
        wsPreviewSet1.has(n.id) ||
        wsPreviewSet2.has(n.id) ||
        (Z > 0.15 &&
          n.k !== "small" &&
          !(n.a && n.k === "start") &&
          (lit(n.id) || Z > 0.74)),
    )
    .sort(
      (a, b) =>
        (b.id === sel || b.id === rankHoverId) - (a.id === sel || a.id === rankHoverId),
    )) {
    ctx.font = "500 13px system-ui";
    const isS1Lbl = litSet1(n.id) || wsPreviewSet1.has(n.id);
    const isS2Lbl = litSet2(n.id) || wsPreviewSet2.has(n.id);
    const isRankLbl = n.id === rankHoverId;
    let w = ctx.measureText(n.name).width + 14,
      l = n.sx - w / 2,
      h = n.sy + n.r + (isRankLbl ? 11 : 8);
    if (boxes.some((b) => l < b[1] && l + w > b[0] && Math.abs(h - b[2]) < 25))
      continue;
    boxes.push([l, l + w, h]);
    ctx.fillStyle = "#090e16eb";
    ctx.fillRect(l, h, w, 22);
    if (high.has(n.id) || isRankLbl) {
      ctx.strokeStyle = "#5bffdf88";
      ctx.lineWidth = 1;
      ctx.strokeRect(l + 0.5, h + 0.5, w - 1, 21);
    } else if (isS1Lbl) {
      ctx.strokeStyle = "rgba(94, 200, 255, 0.58)";
      ctx.lineWidth = 1;
      ctx.strokeRect(l + 0.5, h + 0.5, w - 1, 21);
    } else if (isS2Lbl) {
      ctx.strokeStyle = "rgba(255, 120, 90, 0.58)";
      ctx.lineWidth = 1;
      ctx.strokeRect(l + 0.5, h + 0.5, w - 1, 21);
    }
    ctx.fillStyle =
      high.has(n.id) || isRankLbl
        ? "#7dffee"
        : isS1Lbl
          ? "#9ee3ff"
          : isS2Lbl
            ? "#ffb3a1"
            : lit(n.id)
              ? "#ffda94"
              : "#c5d0df";
    ctx.fillText(n.name, l + 7, h + 15);
  }
}
function renderSearchUI() {
  const q = search.value.trim();
  const countBtn = $("#findCount");
  const clearBtn = $("#findClear");
  const listEl = $("#results");
  if (clearBtn) clearBtn.hidden = !q;
  if (countBtn) {
    countBtn.hidden = !q;
    if (q) {
      countBtn.textContent =
        searchMatches.length + (searchMatches.length ? (resultsOpen ? " ▴" : " ▾") : "");
      countBtn.classList.toggle("empty", !searchMatches.length);
    }
  }
  if (listEl) {
    if (q && resultsOpen && searchMatches.length) {
      listEl.hidden = false;
      listEl.innerHTML =
        "<small>" +
        searchMatches.length +
        " highlighted · click to focus</small>" +
        searchMatches
          .slice(0, 55)
          .map((n) => btn(icon(n) + esc(n.name), "node", n.id))
          .join("");
    } else {
      listEl.hidden = true;
      listEl.innerHTML = "";
    }
  }
}
function closeFindList() {
  if (!resultsOpen) return;
  resultsOpen = false;
  renderSearchUI();
}
function toggleFindList() {
  if (!searchMatches.length) return;
  resultsOpen = !resultsOpen;
  renderSearchUI();
}
function clearSearch() {
  search.value = "";
  resultsOpen = false;
  lookup();
}
function matchNodesByQuery(nodesList, query, ascName) {
  const q = String(query || "").trim().toLowerCase();
  if (!q) return [];
  // Interconnected canonical tag filter: tag:<id>
  if (q.startsWith("tag:") && typeof AtlasTags !== "undefined" && AtlasTags.isReady && AtlasTags.isReady()) {
    const rawTag = q.slice(4).trim();
    const entry = AtlasTags.getTag(rawTag);
    if (entry) {
      const idSet = new Set(
        AtlasTags.findNodesByTag(entry.id, { asc: ascName || "", build: typeof B !== "undefined" ? B : null, excludeMastery: true }),
      );
      return nodesList
        .filter((n) => idSet.has(n.id))
        .sort(
          (a, b) =>
            Number(b.k === "key") - Number(a.k === "key") ||
            Number(b.k === "big") - Number(a.k === "big") ||
            String(a.name || "").localeCompare(String(b.name || "")),
        );
    }
  }
  const tokens = q.split(/\s+/).filter(Boolean);
  return nodesList
    .filter((n) => {
      const onlyImg =
        typeof isOnlyImageNode === "function"
          ? isOnlyImageNode(n)
          : n.oi === 1 || (n.k === "small" && (n.name || "").endsWith(" Mastery"));
      const varHidden = typeof isNodeVariantVisible === "function" && !isNodeVariantVisible(n);
      if ((n.a && n.a !== ascName) || onlyImg || varHidden) return false;
      const hay = [n.name, ...(n.stats || [])].join(" ").toLowerCase();
      return tokens.every((tok) => hay.includes(tok));
    })
    .sort(
      (a, b) =>
        Number(b.name.toLowerCase().startsWith(q)) -
          Number(a.name.toLowerCase().startsWith(q)) ||
        Number(b.k !== "small") - Number(a.k !== "small"),
    );
}
function highlightTagOnTree(tagIdOrAlias, opts = {}) {
  if (typeof AtlasTags === "undefined" || !AtlasTags.isReady || !AtlasTags.isReady()) return 0;
  const entry = AtlasTags.getTag(tagIdOrAlias);
  if (!entry) return 0;
  if (typeof page !== "undefined" && page !== "Tree" && typeof go === "function") {
    go("Tree");
  }
  search.value = "tag:" + entry.id;
  resultsOpen = false;
  lookup();
  if (opts.panToFirst && searchMatches.length && typeof nodeWorldPos === "function") {
    const pick = searchMatches.find((n) => n.k === "big" || n.k === "key") || searchMatches[0];
    if (pick) {
      const p = nodeWorldPos(pick);
      Z = Math.max(Z, 0.24);
      X = p.x;
      Y = p.y;
      draw();
    }
  }
  if (typeof showToast === "function") {
    showToast(
      `Highlighted ${searchMatches.length} ${entry.label} passive${searchMatches.length === 1 ? "" : "s"} on tree`,
      false,
    );
  }
  return searchMatches.length;
}
function lookup() {
  const q = search.value.trim();
  searchMatches = matchNodesByQuery(L || [], q, B?.asc || "");
  high = new Set(searchMatches.map((n) => n.id));
  if (!q) resultsOpen = false;
  renderSearchUI();
  if (powerMenuOpen) renderRankPopover();
  draw();
}
search.oninput = lookup;
search.onkeydown = (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    if (resultsOpen && searchMatches.length) {
      locate(searchMatches[0].id);
    } else {
      closeFindList();
      search.blur();
    }
  } else if (e.key === "Escape") {
    if (resultsOpen) {
      closeFindList();
    } else {
      search.blur();
    }
  }
};
let touch = new Map(),
  moved = 0,
  lastHoverKey = "",
  hoverNodeId = null,
  hoverAltPinned = false,
  hoverClickPinned = false;

function isHoverPinned() {
  return Boolean(hoverAltPinned || hoverClickPinned);
}
function getHoverNodeId() {
  return hoverNodeId;
}
function updateHoverInspectFooter() {
  const h = $("#hover");
  if (!h) return;
  const pinned = isHoverPinned();
  h.classList?.toggle("is-pinned", pinned);
  const pinBtn = h.querySelector?.(".hoverPinBtn");
  if (pinBtn) {
    pinBtn.classList?.toggle("on", hoverClickPinned);
    pinBtn.setAttribute?.("aria-pressed", hoverClickPinned ? "true" : "false");
    pinBtn.title = hoverClickPinned
      ? "Unpin tooltip (Esc)"
      : "Pin tooltip to inspect tags (or hold Alt)";
  }
  const hint = h.querySelector?.(".hoverInspectHint");
  if (hint) {
    hint.innerHTML = hoverClickPinned
      ? '<kbd>ESC</kbd><span>Pinned · hover underlined terms or tags to inspect</span>'
      : hoverAltPinned
        ? '<kbd>ALT</kbd><span>Inspecting · hover underlined terms or tags · click to lock</span>'
        : '<kbd>ALT</kbd><span>Hold Alt to inspect tags</span>';
  }
}
function pinHoverTooltip(mode = "alt") {
  const h = $("#hover");
  if (!h || h.hidden) return false;
  if (mode === "click") {
    hoverClickPinned = true;
    hoverAltPinned = false;
  } else if (!hoverClickPinned) {
    hoverAltPinned = true;
  }
  updateHoverInspectFooter();
  return true;
}
function unpinHoverTooltip(force = false) {
  if (!force && hoverClickPinned) return false;
  const wasPinned = isHoverPinned();
  hoverAltPinned = false;
  if (force) hoverClickPinned = false;
  const h = $("#hover");
  if (h) {
    h.classList?.remove("is-pinned");
    if (force) {
      h.hidden = true;
      hoverNodeId = null;
      lastHoverKey = "";
    } else {
      updateHoverInspectFooter();
    }
  }
  if (typeof AtlasTagUI !== "undefined" && AtlasTagUI.closeAll) {
    AtlasTagUI.closeAll(force);
  }
  return wasPinned;
}
function renderHoverTooltipForNode(n, x, y) {
  const h = $("#hover");
  if (!h || !n) return;
  hoverNodeId = n.id;
  const psTag = JSON.stringify([B.level, B.playstyle, B.pobConfig, B.variants, B.skillMeta]);
  const srcTag =
    typeof statsUI !== "undefined"
      ? `${statsUI.source}:${statsUI.set}:${statsUI.includeConditional ? 1 : 0}`
      : "c";
  const key = `${n.id}:${B.ids.length}:${B.set1?.length || 0}:${B.set2?.length || 0}:${paintMode}:${active.has(n.id) ? 1 : 0}:${activeSet1.has(n.id) ? 1 : 0}:${activeSet2.has(n.id) ? 1 : 0}:${psTag}:${srcTag}:${powerMode}:${typeof AtlasTags !== "undefined" && AtlasTags.isReady() ? 1 : 0}`;
  if (lastHoverKey !== key) {
    lastHoverKey = key;
    const p =
      typeof routeForMode === "function" ? routeForMode(n.id, n.k === "key" ? "shared" : paintMode) : route(n.id);
    const hasTags =
      typeof AtlasTags !== "undefined" &&
      AtlasTags.isReady &&
      AtlasTags.isReady() &&
      (AtlasTags.getNodeTagIds(n.id, B.cls).length > 0 || (n.stats && n.stats.length > 0));
    const pinBtnHtml = hasTags
      ? '<button type="button" class="hoverPinBtn" data-a="toggleHoverPin" aria-label="Pin tooltip to inspect tags" title="Pin tooltip to inspect tags (or hold Alt)"><svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.8 2.2l4 4-2.2 2.2.4 2.8-2.6-2.6-4.2 4.2L4 14l1.2-1.2 4.2-4.2L6.8 6l2.8.4 2.2-2.2"/></svg></button>'
      : "";
    const inspectHintHtml = hasTags
      ? '<div class="hoverInspectHint"><kbd>ALT</kbd><span>Hold Alt to inspect tags</span></div>'
      : "";
    h.innerHTML =
      pinBtnHtml +
      info(n) +
      renderNodeImpactHtml(n, p) +
      hoverActionHint(n) +
      inspectHintHtml;
    updateHoverInspectFooter();
  }
  h.hidden = false;
  const tw = h.offsetWidth || 306;
  const th = h.offsetHeight || 140;
  h.style.left = Math.max(4, Math.min(x + 20, W - tw - 12)) + "px";
  h.style.top = Math.max(68, Math.min(y + 20, H - th - 12)) + "px";
}
// The evaluator reuses a delta object until the scoring inputs change. Keep
// tooltip-only work out of batch heatmaps and off the repeated hover path.
const rotationHints = new WeakMap();
function inactiveSkillHint(build, id, delta, options) {
  if (Math.abs(delta.dpsDeltaPct) >= 0.05 || !build.skills?.length) return "";
  if (rotationHints.has(delta)) return rotationHints.get(delta);
  const baseline = BuildEval.getFastBaseline(build, options);
  build = baseline.build;
  const activeSkills = new Set(baseline.rotation.breakdown.map(row => row.skillIdx));
  const mode = options.paintMode;
  const pool = mode === "set1" || mode === "set2" ? mode : "ids";
  const rotation = [];
  build.skills.forEach((group, skillIdx) => {
    if (!group?.[0] || activeSkills.has(skillIdx) || BuildEval.classifySkillRole(group).isBuffLike ||
        BuildEval.triggerIndex(group) >= 0) return;
    const set = BuildEval.resolveSkillWeaponSet(build, skillIdx);
    if (pool !== "ids" && set !== "both" && set !== pool) return;
    rotation.push({ skillIdx, weight: 100 });
  });
  let hint = "";
  if (rotation.length) {
    // Compare only this passive, ignoring any gains from travel nodes.
    const ids = build[pool] || [];
    const without = { ...build, [pool]: ids.filter(n => n !== id) };
    const withNode = { ...without, [pool]: [...without[pool], id] };
    const probe = { ...options, playstyle: { ...baseline.playstyle, rotation }, usePlaystyle: true };
    const before = BuildEval.evaluateRotation(without, probe).breakdown;
    const after = BuildEval.evaluateRotation(withNode, probe).breakdown;
    const names = new Set();
    for (const row of after) {
      const old = before.find(b => b.skillIdx === row.skillIdx);
      if (!old || row.dpsRaw <= old.dpsRaw || row.dpsRaw <= 0) continue;
      const required = BuildEval.getSkillRequiredWeapons(row.name, row.eval.profile.desc);
      // A locked swap uses the first weapon with a separate passive tree.
      const swap = row.weaponSet === "set2" && BuildEval.hasWeaponSet2Gear(build);
      const kinds = BuildEval.weaponKinds(build, swap ? "II" : "I");
      if (required.length && !kinds.some(kind => required.includes(kind))) continue;
      names.add(row.name);
    }
    if (names.size) {
      const list = [...names].slice(0, 2).join(", ") + (names.size > 2 ? ` +${names.size - 2} more` : "");
      hint = `0% Rotation DPS · scales ${list} (0% weight)`;
    }
  }
  rotationHints.set(delta, hint);
  return hint;
}

function renderNodeImpactHtml(n, routeIds) {
  if (!n || n.k === "start" || typeof BuildEval === "undefined" || !BuildEval.evaluateNodeDelta)
    return "";
  const p = Array.isArray(routeIds) ? routeIds : typeof routeForMode === "function" ? routeForMode(n.id, paintMode) : route(n.id);
  if (!p.length) return "";
  const options = {
    source:
      powerMode !== "off"
        ? "combined"
        : typeof statsUI !== "undefined"
          ? statsUI.source
          : "combined",
    set: paintMode === "set2" ? "II" : paintMode === "set1" ? "I" : typeof statsUI !== "undefined" ? statsUI.set : "I",
    paintMode: n.k === "key" ? "shared" : paintMode,
    weaponSet: n.k === "key" ? "shared" : paintMode,
    includeConditional:
      typeof statsUI !== "undefined" ? !!statsUI.includeConditional : false,
    gemLevel: typeof statsUI !== "undefined" ? statsUI.gemLevel : null,
    splitOverrides: typeof statsUI !== "undefined" ? statsUI.splitOverrides : null,
  };
  const delta = BuildEval.evaluateNodeDelta(B, n.id, p, options);
  if (!delta) return "";

  const fmtPct = (v) =>
    (v > 0 ? "+" : "") + Number(v.toFixed(1)) + "%";
  const fmtInt = (v) =>
    (v > 0 ? "+" : "−") + Math.round(Math.abs(v)).toLocaleString("en-US");

  const scoredPm = delta.paintModeScored || paintMode || "shared";
  const painted = scoredPm !== "shared" && (!n.a || weaponMastery(n)) && n.k !== "key" && n.k !== "socket";
  const setTagHtml = painted
    ? `<span class="impactSetTag ${scoredPm === "set2" ? "ws2" : "ws1"}">Paint Set ${scoredPm === "set2" ? "II" : "I"} ·</span>`
    : n.k === "key" ? '<span class="impactMuted">Global · </span>' : "";
  const blocked = delta.blockers?.[0];
  const blockedHtml = blocked ? '<div class="impactMuted">Blocked by ' + esc(blocked.source) +
    (blocked.scope === "link" ? " on " + esc(blocked.name) + " (Set " + blocked.set + ")" : "") + "</div>" : "";

  const pathOnly = delta.unmodeledLines?.length && !delta.unmodeledLines.some(line => line.nodeId === n.id);
  const warning = delta.hasUnmodeled
    ? `<div class="impactUnmodeled">${pathOnly ? "Path has" : "Has"} unmodeled mechanic</div>`
    : "";
  if (delta.endpoint && delta.travel) {
    const both = powerMode === "combined";
    const ehp = powerMode === "ehp";
    const gain = row => both ? 0.65 * row.dpsDeltaPct + 0.35 * row.ehpDeltaPct
      : ehp ? row.ehpDeltaPct : row.dpsDeltaPct;
    const own = gain(delta.endpoint);
    const travel = gain(delta.travel);
    if (own <= 0 && travel > 0) {
      const metric = both ? "combined gain" : ehp ? "EHP" : "DPS";
      const kind = n.k === "big" ? "notable" : n.k === "key" ? "keystone" : "node";
      const count = delta.travel.cost;
      const rate = count ? " (" + fmtPct(travel / count) + "/pt if you stop before it)" : "";
      return '<div class="nodeImpact pathReceipt"><div class="impactMuted">' + setTagHtml +
        fmtPct(own) + " " + metric + " from this " + kind + '</div><div class="impactMuted">' +
        "Path to here: " + fmtPct(travel) + " from " + count + " travel node" + (count === 1 ? "" : "s") +
        rate + "</div>" + blockedHtml + warning + "</div>";
    }
  }

  const lines = blockedHtml ? [blockedHtml] : [];
  const hasDps = Math.abs(delta.dpsDeltaPct) >= 0.05 || Math.abs(delta.dpsDelta) >= 1;
  const hasEhp = Math.abs(delta.ehpDeltaPct) >= 0.05 || Math.abs(delta.ehpDelta) >= 1;
  const mhd = delta.maxHitDelta || null;
  const hasMinMaxHit = mhd && Number.isFinite(mhd.min) && Math.abs(mhd.min) >= 1;
  const ciGain = mhd && mhd.chaos === Infinity;
  const ciLoss = mhd && mhd.chaos === -Infinity;

  const ad = delta.ailmentDeltas || null;
  if (hasDps) {
    const cls = delta.dpsDeltaPct > 0 ? "pos" : "neg";
    const ptSuffix =
      delta.points > 1
        ? ` <span class="impactPerPt">${fmtPct(delta.dpsPctPerPt)}/pt</span>`
        : "";
    const ailDotParts = [];
    if (ad) {
      if (Math.abs(ad.poisonDps) >= 1) ailDotParts.push(`${fmtInt(ad.poisonDps)} Poison DPS`);
      if (Math.abs(ad.bleedDps) >= 1) ailDotParts.push(`${fmtInt(ad.bleedDps)} Bleed DPS`);
      if (Math.abs(ad.igniteDps) >= 1) ailDotParts.push(`${fmtInt(ad.igniteDps)} Ignite DPS`);
    }
    const ailDotSum = ad ? (ad.poisonDps || 0) + (ad.bleedDps || 0) + (ad.igniteDps || 0) : 0;
    const allFromAilment = ailDotParts.length === 1 && Math.abs(delta.dpsDelta - ailDotSum) <= 2;
    const via = delta.attribution?.slice(0,2) || [];
    const remaining = (delta.attribution?.length || 0) - via.length;
    const absTxt = ailDotParts.length
      ? (allFromAilment ? ailDotParts[0] : `${fmtInt(delta.dpsDelta)} · ${ailDotParts.slice(0, 2).join(", ")}`)
      : fmtInt(delta.dpsDelta);
    lines.push(
      `<div class="impactLine ${cls}">${setTagHtml}<b>${fmtPct(delta.dpsDeltaPct)} ${esc(delta.label)} DPS</b>${via.length && !remaining ? "" : ' <span class="impactAbs">(' + esc(absTxt) + ')</span>'}${ptSuffix}</div>`,
    );
    if (via.length) {
      const sources = via.map(r => {
        const share = r.trigger ? "trigger" : Number(r.weight.toFixed(1)) + "% weight";
        const amount = via.length === 1 && allFromAilment ? absTxt : (Math.abs(r.dps) < .5 ? (r.dps > 0 ? "+" : "") + r.dps.toPrecision(2) : fmtInt(r.dps)) + " DPS";
        return `${r.name} (Set ${r.set}, ${share}) · ${amount}`;
      });
      lines.push(`<div class="impactMuted attribution">Via ${esc(sources.join(" / "))}${remaining ? " +" + remaining + " more" : ""}</div>`);
    }
    if (delta.pathOnlyDps?.note) {
      lines.push(`<div class="impactMuted">${esc(delta.pathOnlyDps.note)}</div>`);
    }
  }
  const hit = delta.hitDelta;
  if (hit) {
    const target = 'vs Lv ' + hit.level + ' ' + hit.target;
    const skill = hit.multiple ? esc(hit.skill) + " · " : "";
    const receipt = hit.before === hit.after
      ? `Hit 100% · Capped ${target} · 0% DPS from Accuracy`
      : `${hit.bossOnly ? "Boss only · " : ""}Hit ${hit.before}% → ${hit.after}% ${target}${hit.bossOnly ? " (100% in Mapping)" : ""}`;
    lines.push(`<div class="impactMuted hitChange">${skill}${receipt}</div>`);
  }
  const appDeltaParts = [];
  if (ad) {
    const fmtH = (h) => (h >= 10 ? Math.round(h) : Number(h.toFixed(1)));
    const fmtB = (label, b) => {
      if (!b || b.hitsBefore == null || b.hitsAfter == null) return;
      if (Math.min(b.hitsBefore, b.hitsAfter) > 50) return;
      if (Math.abs(b.hitsAfter - b.hitsBefore) < 0.05) return;
      const pctChg = b.hitsBefore > 0 ? ((b.hitsBefore / b.hitsAfter - 1) * 100) : 0;
      const pctStr = Math.abs(pctChg) >= 1 ? `${pctChg > 0 ? "+" : ""}${Math.round(pctChg)}% ` : "";
      appDeltaParts.push({
        pos: b.hitsAfter < b.hitsBefore,
        text: `${pctStr}${label} (${fmtH(b.hitsBefore)} → ${fmtH(b.hitsAfter)} hits)`,
      });
    };
    if (Math.abs(ad.shockEffectDelta) >= 0.5 && (ad.shockEffectAfter > 0 || ad.shockEffectBefore > 0)) {
      appDeltaParts.push({
        pos: ad.shockEffectDelta > 0,
        text: `${ad.shockEffectDelta > 0 ? "+" : ""}${Number(ad.shockEffectDelta.toFixed(1))}% Shock Effect (+${Number(ad.shockEffectBefore.toFixed(1))}% → +${Number(ad.shockEffectAfter.toFixed(1))}%)`,
      });
    }
    if (Math.abs(ad.shockChanceDelta) >= 0.5) {
      appDeltaParts.push({
        pos: ad.shockChanceDelta > 0,
        text: `${ad.shockChanceDelta > 0 ? "+" : ""}${Number(ad.shockChanceDelta.toFixed(1))}% Shock Chance`,
      });
    }
    if (Math.abs(ad.chillEffectDelta) >= 0.5) {
      appDeltaParts.push({
        pos: ad.chillEffectDelta > 0,
        text: `${ad.chillEffectDelta > 0 ? "+" : ""}${Number(ad.chillEffectDelta.toFixed(1))}% Chill Effect (${Number(ad.chillEffectBefore.toFixed(1))}% → ${Number(ad.chillEffectAfter.toFixed(1))}%)`,
      });
    }
    fmtB("Freeze Buildup", ad.freeze);
    fmtB("Electrocute Buildup", ad.electrocute);
    fmtB("Stun Buildup", ad.heavyStun);
    fmtB("Pin Buildup", ad.pin);
    fmtB("Armour Break", ad.armourBreak);
  }
  const hasAppDelta = appDeltaParts.length > 0;
  if (hasAppDelta) {
    for (const part of appDeltaParts.slice(0, 2)) {
      lines.push(
        `<div class="impactLine impactAil ${part.pos ? "pos" : "neg"}"><span>${esc(part.text)}</span></div>`,
      );
    }
  }
  if (delta.tagMismatch?.text) {
    lines.push(`<div class="impactMuted">${esc(delta.tagMismatch.text)}</div>`);
  }
  if (hasEhp) {
    const cls = delta.ehpDeltaPct > 0 ? "pos" : "neg";
    const ptSuffix =
      delta.points > 1 && !hasDps
        ? ` <span class="impactPerPt">${fmtPct(delta.ehpPctPerPt)}/pt</span>`
        : "";
    lines.push(
      `<div class="impactLine ${cls}">${!hasDps ? setTagHtml : ""}<b>${fmtInt(delta.ehpDelta)} EHP</b> <span class="impactAbs">(${fmtPct(delta.ehpDeltaPct)})</span>${ptSuffix}</div>`,
    );
  }
  if (ciGain || ciLoss) {
    lines.push(
      `<div class="impactLine ${ciGain ? "pos" : "neg"}"><b>${ciGain ? "Chaos Immune (CI)" : "Loses Chaos Immunity"}</b></div>`,
    );
  } else if (hasMinMaxHit) {
    const cls = mhd.min > 0 ? "pos" : "neg";
    const typeParts = [];
    if (Number.isFinite(mhd.phys) && Math.abs(mhd.phys) >= 10) typeParts.push(`Phys ${fmtInt(mhd.phys)}`);
    if (Number.isFinite(mhd.fire) && Math.abs(mhd.fire) >= 10) typeParts.push(`Fire ${fmtInt(mhd.fire)}`);
    if (Number.isFinite(mhd.cold) && Math.abs(mhd.cold) >= 10) typeParts.push(`Cold ${fmtInt(mhd.cold)}`);
    if (Number.isFinite(mhd.lightning) && Math.abs(mhd.lightning) >= 10) typeParts.push(`Light ${fmtInt(mhd.lightning)}`);
    if (Number.isFinite(mhd.chaos) && Math.abs(mhd.chaos) >= 10) typeParts.push(`Chaos ${fmtInt(mhd.chaos)}`);
    const detail = typeParts.length ? ` <span class="impactAbs">(${esc(typeParts.slice(0, 2).join(", "))})</span>` : "";
    lines.push(
      `<div class="impactLine ${cls}"><b>${fmtInt(mhd.min)} Max Hit</b>${detail}</div>`,
    );
  } else if (mhd) {
    const bestType = [
      ["Phys", mhd.phys],
      ["Fire", mhd.fire],
      ["Cold", mhd.cold],
      ["Light", mhd.lightning],
      ["Chaos", mhd.chaos],
    ]
      .filter(([, v]) => Number.isFinite(v) && Math.abs(v) >= 15)
      .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))[0];
    if (bestType) {
      const cls = bestType[1] > 0 ? "pos" : "neg";
      lines.push(
        `<div class="impactLine ${cls}"><b>${fmtInt(bestType[1])} ${bestType[0]} Max Hit</b></div>`,
      );
    }
  }

  const subDef = [];
  if (Math.abs(delta.lifeDelta) >= 1) subDef.push(`${fmtInt(delta.lifeDelta)} Life`);
  if (Math.abs(delta.esDelta) >= 1) subDef.push(`${fmtInt(delta.esDelta)} ES`);
  if (Math.abs(delta.armourDelta) >= 1) subDef.push(`${fmtInt(delta.armourDelta)} Armour`);
  if (Math.abs(delta.evasionDelta) >= 1) subDef.push(`${fmtInt(delta.evasionDelta)} Evasion`);
  if (delta.resDeltas.fire) subDef.push(`${delta.resDeltas.fire > 0 ? "+" : ""}${delta.resDeltas.fire}% Fire Res`);
  if (delta.resDeltas.cold) subDef.push(`${delta.resDeltas.cold > 0 ? "+" : ""}${delta.resDeltas.cold}% Cold Res`);
  if (delta.resDeltas.lightning) subDef.push(`${delta.resDeltas.lightning > 0 ? "+" : ""}${delta.resDeltas.lightning}% Light Res`);
  if (delta.resDeltas.chaos) subDef.push(`${delta.resDeltas.chaos > 0 ? "+" : ""}${delta.resDeltas.chaos}% Chaos Res`);

  if (subDef.length) {
    lines.push(`<div class="impactSub">${esc(subDef.slice(0, 4).join(" · "))}</div>`);
  }
  const hint = !blocked && inactiveSkillHint(B, n.id, delta, options);
  if (hint) lines.push(`<div class="impactMuted rotationHint" title="${esc(hint)}">${esc(hint)}</div>`);
  else if (!blocked && !hit && !hasDps && !hasAppDelta && !hasEhp && !hasMinMaxHit && !ciGain && !ciLoss && !subDef.length) {
    lines.push(`<div class="impactMuted">${setTagHtml}No direct DPS or EHP change</div>`);
  }
  if (warning) lines.push(warning);
  return `<div class="nodeImpact">${lines.join("")}</div>`;
}
function hoverActionHint(n) {
  if (!n || n.k === "start") return "";
  const p = typeof routeForMode === "function" ? routeForMode(n.id, paintMode) : route(n.id);
  if (paintMode === "set1" || paintMode === "set2") {
    const wsLbl = paintMode === "set1" ? "Set I" : "Set II";
    const ownSet = paintMode === "set1" ? activeSet1 : activeSet2;
    const otherSet = paintMode === "set1" ? activeSet2 : activeSet1;
    if (!isWeaponSetEligibleNode(n)) {
      return `<div class="hoverHint">Shared only (${n.a ? "Ascendancy" : n.k === "key" ? "Keystone" : "Jewel socket"})</div>`;
    }
    if (active.has(n.id)) {
      if (typeof canMoveSharedNodeToSet === "function" && canMoveSharedNodeToSet(n.id, paintMode)) {
        return `<div class="hoverHint allocHint">Shared node · click to move → ${wsLbl}</div>`;
      }
      return `<div class="hoverHint">Shared passive</div>`;
    }
    if (otherSet.has(n.id)) {
      return `<div class="hoverHint">Allocated in Weapon ${paintMode === "set1" ? "Set II" : "Set I"}</div>`;
    }
    if (!p.length) return "";
    if (!ownSet.has(n.id) && isWeaponSetOverCap(n.id, p, paintMode)) {
      const rem = Math.max(0, weaponSetLimit(B) - paidSetPoints([...ownSet],N));
      return rem === 0
        ? `<div class="hoverHint ascCapHint">${wsLbl} cap (${paidSetPoints([...ownSet],N)}/${weaponSetLimit(B)}) — refund a ${wsLbl} point first</div>`
        : `<div class="hoverHint ascCapHint">Needs ${p.length} ${wsLbl} pts (${rem} left of ${weaponSetLimit(B)})</div>`;
    }
    if (p.length === 1) {
      return ownSet.has(n.id)
        ? `<div class="hoverHint refundHint">Click to refund (${wsLbl})</div>`
        : `<div class="hoverHint allocHint">Click to allocate (${wsLbl})</div>`;
    }
    return ownSet.has(n.id)
      ? `<div class="hoverHint">Click to preview ${wsLbl} refund (${p.length} pts)</div>`
      : `<div class="hoverHint">Click to preview ${p.length} ${wsLbl} pts</div>`;
  }
  if (!p.length) {
    if (activeSet1.has(n.id)) return '<div class="hoverHint">Weapon Set I · switch paint mode to edit</div>';
    if (activeSet2.has(n.id)) return '<div class="hoverHint">Weapon Set II · switch paint mode to edit</div>';
    return "";
  }
  if (!active.has(n.id) && isAscAllocationOverCap(n.id, p)) {
    const used = ascPointsUsed();
    const rem = Math.max(0, ASC_POINT_CAP - used);
    return rem === 0
      ? `<div class="hoverHint ascCapHint">Ascendancy cap (${used}/${ASC_POINT_CAP}) — refund a point first</div>`
      : `<div class="hoverHint ascCapHint">Needs ${ascPathCost(B, p, N)} Asc pts (${rem} left of ${ASC_POINT_CAP})</div>`;
  }
  if (p.length === 1) {
    return active.has(n.id)
      ? '<div class="hoverHint refundHint">Click to refund</div>'
      : '<div class="hoverHint allocHint">Click to allocate</div>';
  }
  if (p.length > 1) {
    const cost = n.a ? ascPathCost(B, p, N) : p.length;
    return active.has(n.id)
      ? `<div class="hoverHint">Click to preview refund (${cost} pts)</div>`
      : `<div class="hoverHint">Click to preview ${cost} pts</div>`;
  }
  return "";
}
function chooseTreeVariant(parent, effect) {
  const node = N[parent];
  if (node?.a !== B.asc || !node?.effects?.includes(effect) || paintMode !== "shared") return;
  const path = active.has(parent) ? [] : route(parent);
  if (!active.has(parent) && (!path.length || isAscAllocationOverCap(parent, path))) {
    showToast("Refund Ascendancy points to reach this choice first", false);
    return;
  }
  sel = parent;
  change(() => {
    B.ids = B.ids.concat(path);
    B.variants = { ...B.variants, [parent]: effect };
  });
}
function handleNodeCanvasClick(id) {
  selectedRankPath = null;
  const n = N[id];
  if (!n) {
    sel = null;
    mapUI();
    return { action: "clear", ids: [] };
  }
  if (n.effects && active.has(id) && paintMode === "shared") {
    sel = id;
    mapUI();
    return { action: "inspect", ids: [] };
  }
  const path = typeof routeForMode === "function" ? routeForMode(id, paintMode) : route(id);
  if (paintMode === "set1" || paintMode === "set2") {
    const targetKey = paintMode;
    const ownSet = paintMode === "set1" ? activeSet1 : activeSet2;
    const removing = ownSet.has(id);
    if (!removing && isWeaponSetOverCap(id, path, paintMode)) {
      sel = id;
      mapUI();
      if (typeof showToast === "function") {
        const wsLbl = paintMode === "set1" ? "Set I" : "Set II";
        showToast(
          `Weapon ${wsLbl} budget (${paidSetPoints([...ownSet],N)}/${weaponSetLimit(B)}) — refund a ${wsLbl} point first`,
          false,
        );
      }
      return { action: "cap", ids: path };
    }
    if (path.length === 1) {
      sel = null;
      preview = [];
      change(() => {
        const cur = Array.isArray(B[targetKey]) ? B[targetKey] : [];
        B[targetKey] = removing
          ? cur.filter((i) => !path.includes(i))
          : cur.concat(path);
      });
      return { action: removing ? "refund" : "allocate", ids: path, weaponSet: targetKey };
    }
    sel = id;
    mapUI();
    return { action: path.length > 1 ? "preview" : "inspect", ids: path, weaponSet: targetKey };
  }
  const removing = active.has(id);
  if (!removing && isAscAllocationOverCap(id, path)) {
    sel = id;
    mapUI();
    if (typeof showToast === "function") {
      const used = ascPointsUsed();
      showToast(
        `Ascendancy budget (${used}/${ASC_POINT_CAP}) — refund a point first`,
        false,
      );
    }
    return { action: "cap", ids: path };
  }
  if (path.length === 1) {
    sel = n.k === "socket" || (!removing && n.effects) ? id : null;
    preview = [];
    change(() => {
      B.ids = removing
        ? B.ids.filter((i) => !path.includes(i))
        : B.ids.concat(path);
      if (removing && typeof pruneOrphanedWeaponSetNodes === "function") {
        pruneOrphanedWeaponSetNodes(B);
      }
    });
    return { action: removing ? "refund" : "allocate", ids: path };
  }
  sel = id;
  mapUI();
  return { action: path.length > 1 ? "preview" : "inspect", ids: path };
}
function hit(x, y) {
  let d = (n) => Math.hypot(n.sx - x, n.sy - y);
  return visible
    .filter((n) => d(n) < Math.max(10, n.r + 5))
    .sort((a, b) => d(a) - d(b))[0];
}
function dist() {
  let [a, b] = touch.values();
  return b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
}
let pointerOnCanvas = false;
cv.onpointerenter = () => { pointerOnCanvas = true; };
cv.onpointerdown = (e) => {
  pointerOnCanvas = true;
  cv.setPointerCapture(e.pointerId);
  touch.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
  moved = touch.size > 1 ? 20 : 0;
  lastHoverKey = "";
  unpinHoverTooltip(true);
  $("#hover").hidden = true;
  closeFindList();
};
cv.onpointermove = (e) => {
  pointerOnCanvas = true;
  let p = touch.get(e.pointerId),
    x = e.offsetX,
    y = e.offsetY;
  if (p) {
    let d = dist(),
      dx = x - p.x,
      dy = y - p.y;
    p.x = x;
    p.y = y;
    moved += Math.hypot(dx, dy);
    if (d) {
      const [a, b] = touch.values();
      // One finger moved, so the midpoint moved by half its displacement.
      X -= dx / (2 * Z);
      Y -= dy / (2 * Z);
      zoom(dist() / d, (a.x + b.x) / 2, (a.y + b.y) / 2);
    } else {
      X -= dx / Z;
      Y -= dy / Z;
      if (ascPickerOpen && moved > 6) {
        ascPickerOpen = false;
        renderAscPicker();
      }
      draw();
    }
    return;
  }
  if (isHoverPinned()) {
    cv.style.cursor = "default";
    return;
  }
  let ctrl = hitAscControl(x, y),
    n = ctrl ? null : hit(x, y),
    h = $("#hover");
  const prevHoverSig = ascControlHover
    ? `${ascControlHover.type}:${ascControlHover.asc || ""}`
    : "";
  const nextHoverSig = ctrl ? `${ctrl.type}:${ctrl.asc || ""}` : "";
  if (prevHoverSig !== nextHoverSig) {
    ascControlHover = ctrl;
    draw();
  }
  setJewelHover(n?.k === "socket" && !n.noRadius && n.id !== sel ? n.id : null);
  const showHover = Boolean(n && n.id !== sel);
  cv.style.cursor = n || ctrl ? "pointer" : "grab";
  if (showHover) {
    renderHoverTooltipForNode(n, x, y);
  } else {
    h.hidden = true;
    hoverNodeId = null;
    lastHoverKey = "";
  }
};
$("#jewelPreview")?.addEventListener?.("pointerleave", e => {
  if (e.relatedTarget !== cv) setJewelHover(null);
});
cv.onpointerleave = (e) => {
  if (!e?.relatedTarget?.closest?.("#jewelPreview")) setJewelHover(null);
  pointerOnCanvas = false;
  if (isHoverPinned()) return;
  lastHoverKey = "";
  hoverNodeId = null;
  $("#hover").hidden = true;
  if (ascControlHover) {
    ascControlHover = null;
    draw();
  }
};
cv.onpointercancel = (e) => touch.delete(e.pointerId);
cv.onpointerup = (e) => {
  const hadPointer = touch.has(e.pointerId);
  const totalMoved = moved;
  touch.delete(e.pointerId);
  if (hadPointer && totalMoved < 6) {
    const ctrl = hitAscControl(e.offsetX, e.offsetY);
    closeFindList();
    lastHoverKey = "";
    if (ctrl?.type === "title") toggleAscPicker();
    else if (ctrl?.type === "choice") selectAscendancy(ctrl.asc);
    else {
      closeAscPicker();
      handleNodeCanvasClick(hit(e.offsetX, e.offsetY)?.id);
    }
    if (totalMoved < 5 && typeof autoHideAsideOnTreeInteract === "function") {
      autoHideAsideOnTreeInteract(totalMoved);
    }
  }
};
cv.onwheel = (e) => {
  e.preventDefault();
  zoom(Math.exp(-e.deltaY * 0.0015), e.offsetX, e.offsetY);
};
