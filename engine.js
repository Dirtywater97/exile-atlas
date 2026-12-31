// Headless, UI-agnostic JSON calculation & library engine contract for Exile Atlas.
// Works identically in Browser (window.AtlasEngine) and Node.js (require('./public/engine.js')).
// Zero DOM dependencies; never mutates caller build objects or global planner state.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root && typeof root === "object") {
    root.AtlasEngine = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const rules = typeof AtlasTreeRules !== "undefined" ? AtlasTreeRules : require("./model.js");
  const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

  let _state = {
    initialized: false,
    tree: null,
    nodes: null,
    nodeList: null,
    gems: [],
    items: [],
    bases: {},
    classes: {},
    affixes: [],
    mechanics: [],
    tags: [],
    tagsBySlot: {},
    runes: [],
    gemCurves: [],
    interactions: [],
    evalMod: null,
    supportMod: null,
    analysisMod: null,
    interactionsMod: null,
    playabilityMod: null,
    modIrMod: null,
    nodeVmCtx: null,
  };

  let _registrySupportCache = null;
  let _activeCurveMap = null;
  let _supportCurveMap = null;
  let _uniqueComputedCache = null;
  let _buildIRCache = new Map();
  const _loadedExtraLibs = new Set();
  const _extraLibPromises = new Map();

  const EXTRA_LIB_SPECS = Object.assign(Object.create(null), {
    affixes: { file: "affixes.json" },
    runes: { file: "runes.json" },
    gemCurves: { file: "gem-curves.json" },
    interactions: { file: "interactions.json" },
    tags: { file: "tags.json" },
    mechanics: { file: "mechanics.json" },
    glossary: { file: "glossary.json" },
    nodeTags: { file: "node-tags.json" },
  });

  // sync-pob2-data stores intermediate levels by field to avoid repeating
  // long stat names. Expand once when loading either browser or Node data.
  function expandLevels(curve) {
    if (!curve.columns) return curve;
    const {columns,levelIds, ...result} = curve;
    const levels = result.levels = {...curve.levels};
    const ids = levelIds || Array.from({length:40}, (_,i)=>i+1).filter(n=>!levels[n]);
    for (const id of ids) levels[id] = {};
    for (const [path,values] of Object.entries(columns)) {
      const [key,subkey] = path.split(".");
      if (key === "__proto__" || subkey === "__proto__") continue;
      values.forEach((value,i)=>{
        if (value == null) return;
        const row = levels[ids[i]];
        if (subkey) (row[key] ||= {})[subkey] = value;
        else row[key] = value;
      });
    }
    return result;
  }

  function readCurves(raw) {
    const gems = Array.isArray(raw) ? raw : raw?.gems || [];
    return gems.map(g=>g.statSets ? {...expandLevels(g),statSets:g.statSets.map(expandLevels)} : expandLevels(g));
  }

  function applyExtraLibPayload(key, raw) {
    if (key === "affixes") {
      _state.affixes = Array.isArray(raw) ? raw : Array.isArray(raw?.affixes) ? raw.affixes : [];
    } else if (key === "mechanics") {
      _state.mechanics = Array.isArray(raw) ? raw : Array.isArray(raw?.mechanics) ? raw.mechanics : [];
    } else if (key === "tags") {
      _state.tags = Array.isArray(raw) ? raw : Array.isArray(raw?.tags) ? raw.tags : [];
      if (raw && typeof raw === "object" && !Array.isArray(raw) && raw.bySlotModTags && typeof raw.bySlotModTags === "object") {
        _state.tagsBySlot = raw.bySlotModTags;
      }
    } else if (key === "runes") {
      _state.runes = Array.isArray(raw) ? raw : Array.isArray(raw?.runes) ? raw.runes : [];
    } else if (key === "gemCurves") {
      _state.gemCurves = readCurves(raw);
      _state.evalMod?.invalidateCache?.();
      _activeCurveMap = null;
      _supportCurveMap = null;
    } else if (key === "interactions") {
      _state.interactions = Array.isArray(raw) ? raw : Array.isArray(raw?.edges) ? raw.edges : [];
    } else if (key === "glossary") {
      _state.glossary = raw || null;
    } else if (key === "nodeTags") {
      _state.nodeTags = raw || null;
    }
    _buildIRCache.clear();
    _loadedExtraLibs.add(key);
  }

  function hasExtraData(keys) {
    const list = Array.isArray(keys) ? keys : keys ? [keys] : [];
    for (const rawKey of list) {
      const k = String(rawKey || "").trim();
      if (!Object.hasOwn(EXTRA_LIB_SPECS, k)) continue;
      if (_loadedExtraLibs.has(k)) continue;
      if (Array.isArray(_state[k]) && _state[k].length > 0) {
        _loadedExtraLibs.add(k);
        continue;
      }
      return false;
    }
    return true;
  }

  function ensureExtraData(keys, opts = {}) {
    const list = (Array.isArray(keys) ? keys : keys ? [keys] : [])
      .map((k) => String(k || "").trim())
      .filter((k) => Object.hasOwn(EXTRA_LIB_SPECS, k));
    if (!list.length || hasExtraData(list)) {
      return Promise.resolve(true);
    }
    const baseUrl = String(opts.baseUrl || "");
    const tasks = list.map((key) => {
      if (_loadedExtraLibs.has(key) || (Array.isArray(_state[key]) && _state[key].length > 0)) {
        _loadedExtraLibs.add(key);
        return Promise.resolve(true);
      }
      if (_extraLibPromises.has(key)) return _extraLibPromises.get(key);
      const spec = EXTRA_LIB_SPECS[key];
      const p = (async () => {
        try {
          if (typeof fetch === "function" && !isNodeEnv()) {
            const res = await fetch(baseUrl + spec.file);
            if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${spec.file}`);
            const json = await res.json();
            applyExtraLibPayload(key, json);
            return true;
          }
          if (isNodeEnv()) {
            const fs = require("fs");
            const path = require("path");
            const dir = opts.publicDir || __dirname;
            const json = JSON.parse(fs.readFileSync(path.join(dir, spec.file), "utf8"));
            applyExtraLibPayload(key, json);
            return true;
          }
        } catch (err) {
          _extraLibPromises.delete(key);
          throw err;
        }
        return false;
      })();
      _extraLibPromises.set(key, p);
      return p;
    });
    return Promise.all(tasks).then(() => true);
  }

  function isNodeEnv() {
    return (
      typeof process !== "undefined" &&
      process.versions &&
      Boolean(process.versions.node) &&
      typeof require === "function"
    );
  }

  function normalizeTreeGraph(tree) {
    if (!tree || !tree.nodes) return { nodes: {}, nodeList: [] };
    const nodes = tree.nodes;
    const nodeList = Object.values(nodes);
    if (tree.classes && Array.isArray(tree.classes.Witch)) {
      tree.classes.Witch = tree.classes.Witch.filter((a) => a !== "Abyssal Lich");
    }
    // Ensure undirected Set adjacency without breaking already-initialized browser tree
    for (const n of nodeList) {
      if (!(n.e instanceof Set)) {
        n.e = new Set((n.e || []).filter((i) => nodes[i]));
      }
    }
    for (const n of nodeList) {
      for (const i of n.e) {
        if (nodes[i]) nodes[i].e.add(n.id);
      }
    }
    return { nodes, nodeList };
  }

  function init(data = {}) {
    weightCache.clear();
    const tree = data.tree || (typeof T !== "undefined" ? T : null);
    const gems = data.gems || (typeof G !== "undefined" ? G : []);
    const items = data.items || (typeof U !== "undefined" ? U : []);
    const bases = data.bases || (typeof BASES !== "undefined" ? BASES : {});
    const classes = data.classes || (typeof classIDs !== "undefined" ? classIDs : {});
    const rawAffixes =
      data.affixes !== undefined
        ? data.affixes
        : typeof AFFIXES !== "undefined"
          ? AFFIXES
          : _state.affixes || [];
    const affixes = Array.isArray(rawAffixes)
      ? rawAffixes
      : Array.isArray(rawAffixes?.affixes)
        ? rawAffixes.affixes
        : [];
    const rawMechanics =
      data.mechanics !== undefined
        ? data.mechanics
        : typeof MECHANICS !== "undefined"
          ? MECHANICS
          : _state.mechanics || [];
    const mechanics = Array.isArray(rawMechanics)
      ? rawMechanics
      : Array.isArray(rawMechanics?.mechanics)
        ? rawMechanics.mechanics
        : [];
    const rawTags =
      data.tags !== undefined
        ? data.tags
        : typeof TAGS !== "undefined"
          ? TAGS
          : _state.tags || [];
    const tags = Array.isArray(rawTags)
      ? rawTags
      : Array.isArray(rawTags?.tags)
        ? rawTags.tags
        : [];
    const tagsBySlot =
      data.tagsBySlot && typeof data.tagsBySlot === "object"
        ? data.tagsBySlot
        : rawTags && typeof rawTags === "object" && !Array.isArray(rawTags) && rawTags.bySlotModTags && typeof rawTags.bySlotModTags === "object"
          ? rawTags.bySlotModTags
          : _state.tagsBySlot || {};
    const rawRunes =
      data.runes !== undefined
        ? data.runes
        : typeof RUNES !== "undefined"
          ? RUNES
          : _state.runes || [];
    const runes = Array.isArray(rawRunes)
      ? rawRunes
      : Array.isArray(rawRunes?.runes)
        ? rawRunes.runes
        : [];
    const rawGemCurves =
      data.gemCurves !== undefined
        ? data.gemCurves
        : typeof GEM_CURVES !== "undefined"
          ? GEM_CURVES
          : _state.gemCurves || [];
    const gemCurves = readCurves(rawGemCurves);
    const rawInteractions =
      data.interactions !== undefined
        ? data.interactions
        : typeof INTERACTIONS !== "undefined"
          ? INTERACTIONS
          : _state.interactions || [];
    const interactions = Array.isArray(rawInteractions)
      ? rawInteractions
      : Array.isArray(rawInteractions?.edges)
        ? rawInteractions.edges
        : [];
    const { nodes, nodeList } = normalizeTreeGraph(tree);

    let evalMod = data.BuildEval || (typeof BuildEval !== "undefined" ? BuildEval : null);
    let supportMod =
      data.SupportAdvisor || (typeof SupportAdvisor !== "undefined" ? SupportAdvisor : null);
    let analysisMod =
      data.AtlasAnalysis || (typeof AtlasAnalysis !== "undefined" ? AtlasAnalysis : null);
    let interactionsMod =
      data.InteractionsEngine ||
      (typeof InteractionsEngine !== "undefined" ? InteractionsEngine : _state.interactionsMod || null);
    if (!interactionsMod && isNodeEnv()) {
      try {
        const path = require("path");
        const dir = data.publicDir || __dirname;
        interactionsMod = require(path.resolve(dir, "interactions-engine.js"));
      } catch {
        interactionsMod = null;
      }
    }
    let playabilityMod =
      data.AtlasPlayability ||
      (typeof AtlasPlayability !== "undefined" ? AtlasPlayability : _state.playabilityMod || null);
    if (!playabilityMod && isNodeEnv()) {
      try {
        const path = require("path");
        const dir = data.publicDir || __dirname;
        playabilityMod = require(path.resolve(dir, "playability.js"));
      } catch {
        playabilityMod = null;
      }
    }
    let modIrMod =
      data.AtlasModIR ||
      (typeof AtlasModIR !== "undefined" ? AtlasModIR : _state.modIrMod || null);
    if (!modIrMod && isNodeEnv()) {
      try {
        const path = require("path");
        const dir = data.publicDir || __dirname;
        modIrMod = require(path.resolve(dir, "mod-ir.js"));
      } catch {
        modIrMod = null;
      }
    }
    let nodeVmCtx = _state.nodeVmCtx;

    // If running in Node and BuildEval was not passed explicitly, spin up an isolated VM context
    if (!evalMod && isNodeEnv()) {
      const fs = require("fs");
      const path = require("path");
      const vm = require("vm");
      const dir = data.publicDir || __dirname;
      const sandbox = {
        console,
        Math,
        Number,
        String,
        Boolean,
        Array,
        Object,
        Map,
        Set,
        RegExp,
        Date,
        JSON,
        Proxy,
        Infinity,
        NaN,
        isFinite,
        isNaN,
        parseInt,
        parseFloat,
        AtlasTreeRules: rules,
        AtlasBuildContext: require(path.resolve(dir, "build-context.js")),
        T: tree,
        N: nodes,
        L: nodeList,
        G: gems,
        U: items,
        BASES: bases,
        classIDs: classes,
      };
      nodeVmCtx = vm.createContext(sandbox);
      const loadScript = (filename) => {
        const full = path.join(dir, filename);
        const code = fs.readFileSync(full, "utf8");
        vm.runInContext(code, nodeVmCtx, { filename });
      };
      loadScript("analysis.js");
      loadScript("evaluator.js");
      loadScript("supports.js");
      analysisMod = vm.runInContext("AtlasAnalysis", nodeVmCtx);
      evalMod = vm.runInContext("BuildEval", nodeVmCtx);
      supportMod = vm.runInContext("SupportAdvisor", nodeVmCtx);
    } else if (nodeVmCtx && isNodeEnv()) {
      const vm = require("vm");
      nodeVmCtx.T = tree;
      nodeVmCtx.N = nodes;
      nodeVmCtx.L = nodeList;
      nodeVmCtx.G = gems;
      nodeVmCtx.U = items;
      nodeVmCtx.BASES = bases;
      nodeVmCtx.classIDs = classes;
      vm.runInContext("if (BuildEval.invalidateCache) BuildEval.invalidateCache();", nodeVmCtx);
    }

    _state = {
      initialized: true,
      starts: nodeList.filter((n) => n.k === "start"),
      publicDir: data.publicDir,
      tree,
      nodes,
      nodeList,
      gems: Array.isArray(gems) ? gems : [],
      items: Array.isArray(items) ? items : [],
      bases: bases && typeof bases === "object" ? bases : {},
      classes: classes && typeof classes === "object" ? classes : {},
      affixes,
      mechanics,
      tags,
      tagsBySlot,
      runes,
      gemCurves,
      interactions,
      evalMod,
      supportMod,
      analysisMod,
      interactionsMod,
      playabilityMod,
      modIrMod,
      nodeVmCtx,
    };
    evalMod?.configureTriggerLoops?.({
      ir: modIrMod, playability: playabilityMod, getGemCurve,
      get gemCurves() { return _state.gemCurves; },
      get runes() { return _state.runes; },
    });
    _registrySupportCache = null;
    _activeCurveMap = null;
    _supportCurveMap = null;
    _uniqueComputedCache = null;
    _buildIRCache.clear();
    if (affixes.length) _loadedExtraLibs.add("affixes");
    if (mechanics.length) _loadedExtraLibs.add("mechanics");
    if (tags.length) _loadedExtraLibs.add("tags");
    if (runes.length) _loadedExtraLibs.add("runes");
    if (gemCurves.length) _loadedExtraLibs.add("gemCurves");
    if (interactions.length) _loadedExtraLibs.add("interactions");
    return api;
  }

  function loadFromDisk(publicDir) {
    if (!isNodeEnv()) {
      throw new Error("AtlasEngine.loadFromDisk() is only available in Node.js");
    }
    const fs = require("fs");
    const path = require("path");
    const dir = publicDir || __dirname;
    const readJson = (name) => JSON.parse(fs.readFileSync(path.join(dir, name), "utf8"));
    const readOptionalJson = (name, fallback) => {
      try {
        return JSON.parse(fs.readFileSync(path.join(dir, name), "utf8"));
      } catch {
        return fallback;
      }
    };
    return init({
      publicDir: dir,
      tree: readJson("tree.json"),
      gems: readJson("gems.json"),
      items: readJson("items.json"),
      bases: readJson("bases.json"),
      classes: readJson("classes.json"),
      affixes: readOptionalJson("affixes.json", []),
      mechanics: readOptionalJson("mechanics.json", []),
      tags: readOptionalJson("tags.json", []),
      runes: readOptionalJson("runes.json", []),
      gemCurves: readOptionalJson("gem-curves.json", []),
      interactions: readOptionalJson("interactions.json", []),
    });
  }

  function ensureReady() {
    if (_state.initialized && _state.evalMod && _state.tree) return _state;
    if (isNodeEnv()) {
      loadFromDisk(__dirname);
      return _state;
    }
    if (typeof T !== "undefined" && T && typeof BuildEval !== "undefined") {
      init();
      return _state;
    }
    throw new Error("AtlasEngine is not initialized. Call AtlasEngine.init(data) first.");
  }

  function nowMs() {
    if (typeof performance !== "undefined" && typeof performance.now === "function") {
      return performance.now();
    }
    return Date.now();
  }

  function normalizeSlotName(slot) {
    const raw = String(slot || "").trim();
    if (!raw || UNSAFE_KEYS.has(raw) || UNSAFE_KEYS.has(raw.toLowerCase())) {
      return "Body armour";
    }
    return rules.canonicalGearSlot(raw);
  }

  // PoB 2 18719539 Modules/Data.lua, jewelRadii["0_1"] (also used by 1_0).
  // Variable labels in index order from Data/Uniques/jewel.lua.
  // Data/Misc.lua PassiveTreeJewelDistanceMultiplier. Both the resolver
  // and the canvas consume world units, so scale exactly once here.
  const JEWEL_DISTANCE_MULTIPLIER = 0.84;
  const jewelRadii = Object.freeze(Object.fromEntries([
    ["Small", 0, 1000], ["Medium", 0, 1150], ["Large", 0, 1300], ["Very Large", 0, 1500],
    ["Very Small Ring", 650, 950], ["Small Ring", 800, 1100],
    ["Medium-Small Ring", 950, 1250], ["Medium Ring", 1100, 1400],
    ["Medium-Large Ring", 1250, 1550], ["Large Ring", 1400, 1700],
    ["Very Large Ring", 1650, 1950], ["Massive Ring", 1800, 2100],
    ["Increased Small", 0, 1400], ["Increased Medium", 0, 1610],
    ["Increased Large", 0, 1820], ["Increased Very Large", 0, 2100],
  ].map(([key, inner, outer]) => [key, Object.freeze({
    inner: inner * JEWEL_DISTANCE_MULTIPLIER, outer: outer * JEWEL_DISTANCE_MULTIPLIER,
  })])));

  function getNodesInJewelRadius(socketId, radiusKey, build = {}) {
    const { nodes, nodeList } = ensureReady();
    const socket = nodes[socketId];
    const key = radiusKey === "Ring" ? "Medium Ring" : radiusKey === "Massive" ? "Massive Ring" : radiusKey;
    if (socket?.k !== "socket" || socket.a || socket.noRadius || !Object.hasOwn(jewelRadii, key)) return [];
    const { inner, outer } = jewelRadii[key];
    // Classes/PassiveTree.lua:388–393 uses inclusive boundaries in world space.
    const ids = [];
    for (const n of nodeList) {
      if (n === socket || n.a || n.g == null || n.isProxy || n.isBlighted || n.isMastery ||
          (n.c?.length && !n.c.includes(build.cls))) continue;
      const dx = n.x - socket.x, dy = n.y - socket.y;
      const d2 = dx * dx + dy * dy;
      // Radius depends on isMastery, not the pathing name heuristic:
      // Temporal Mastery (12412) is a notable in PoB's socket cache.
      if (d2 >= inner * inner && d2 <= outer * outer && n.k !== "start" && !n.oi &&
          rules.variantVisible(n, build, nodes)) ids.push(n.id);
    }
    return ids;
  }

  function passiveTags(st) {
    const tags = typeof AtlasTags !== "undefined" ? AtlasTags : require("./tags.js");
    if (isNodeEnv() && !tags.isReady()) {
      const dir = st.publicDir || __dirname;
      const read = name => JSON.parse(require("fs").readFileSync(require("path").join(dir, name), "utf8"));
      tags.init({ tree: st.tree, gems: st.gems, glossary: read("glossary.json"), nodeTags: read("node-tags.json"),
        gemTags: read("data/gem-tags.json") });
    }
    return tags;
  }

  function jewelSummaryReader(build) {
    const st = ensureReady(), tags = passiveTags(st);
    const signature = tags.computeBuildTagSignature(build).topTags;
    const allocated = new Set([...(build.ids || []), ...(build.set1 || []), ...(build.set2 || [])]);
    return (id, radiusKey) => {
      const ids = getNodesInJewelRadius(id, radiusKey, build);
      const found = new Set(), notables = [];
      let attributes = 0, matches = 0, allocatedNotables = 0;
      for (const nid of ids) {
        const node = st.nodes[nid];
        if (node.k === "big") {
          notables.push(nid);
          if (allocated.has(nid)) allocatedNotables++;
        }
        const [name, stats] = rules.passiveData(node, build);
        if (name === "Attribute" || stats.some(line => /(?:\+\d+\s+to|\d+%\s+increased)\s+(?:all\s+)?(?:strength|dexterity|intelligence|attributes)\b/i.test(line))) attributes++;
        const nodeTags = tags.getNodeTagIds(nid, build.cls);
        let matched = false;
        for (const tag of signature) {
          if (!nodeTags.includes(tag.tagId)) continue;
          found.add(tag.label);
          matched = true;
        }
        if (matched) matches++;
      }
      // Keep the landmark stable even when a ring excludes its centre.
      const socket = st.nodes[id];
      const nearby = jewelRadii[radiusKey]?.inner === 0 ? notables :
        getNodesInJewelRadius(id, "Small", build).filter(nid => st.nodes[nid].k === "big");
      let landmark = "", nearest = Infinity;
      for (const nid of nearby) {
        const node = st.nodes[nid];
        const distance = (node.x - socket.x) ** 2 + (node.y - socket.y) ** 2;
        if (distance < nearest) {
          nearest = distance;
          landmark = rules.passiveData(node, build)[0];
        }
      }
      return { id, ids, landmark, notables, allocatedNotables, unallocatedNotables: notables.length - allocatedNotables,
        attributes, matches, tags: [...found] };
    };
  }

  function jewelSummary(id, radiusKey, build) {
    return jewelSummaryReader(build)(id, radiusKey);
  }

  function rankJewelSockets(build, radiusKey = "Medium") {
    const st = ensureReady(), BE = st.evalMod;
    const paths = rules.allocationPaths(build, st.nodes, getBuildRoots(build), "shared", false);
    const summarize = jewelSummaryReader(build);
    const rows = st.nodeList.filter(n => n.k === "socket" && !n.noRadius && !n.a &&
      (paths.has(n.id) || build.ids?.includes(n.id))).map(n => ({
        ...summarize(n.id, radiusKey), cost: paths.get(n.id)?.length || 0,
      }));
    // Score unique unallocated notables once, only when Pathing is expanded.
    const owned = new Set([...(build.ids || []), ...(build.set1 || []), ...(build.set2 || [])]);
    const candidates = [...new Set(rows.flatMap(r => r.notables))].filter(id => !owned.has(id));
    const positive = new Set(BE.evaluateNodePathsBatch(BE.getFastBaseline(build),
      candidates.map(id => [id, [id]])).filter(v => v.dpsDeltaPct > 0).map(v => v.id));
    for (const r of rows) {
      r.dpsNotables = r.notables.filter(id => positive.has(id)).length;
      r.score = r.notables.length + r.dpsNotables + r.matches / Math.max(1, r.ids.length);
    }
    return rows.sort((a,b) => b.score - a.score || a.cost - b.cost || a.id - b.id);
  }

  function getNodeInfo(nodeId, cls, build) {
    const st = ensureReady();
    const n = st.nodes?.[nodeId];
    if (!n) return null;
    const data = rules.passiveDisplay(n,build || {cls});
    const options = n.effects?.map((effect,i)=>{
      const [name,stats] = n.v[i+1];
      return {effect,name,stats};
    });
    return {
      id: n.id,
      name: data[0] || n.name || "",
      stats: Array.isArray(data[1]) ? data[1] : [],
      ...(options && {options}),
      icon: data[2] || "",
      kind: n.k || "small",
      asc: n.a || "",
      classes: Array.isArray(n.c) ? n.c : [],
      neighbors: [...(n.e || [])],
    };
  }

  function getBuildRoots(build) {
    const st = ensureReady();
    const out = [];
    for (const n of st.starts) {
      if (n.c?.includes(build?.cls) || (n.a && n.a === build?.asc)) {
        out.push(n.id);
      }
    }
    return out;
  }

  function isValidTraversalNode(n, build) {
    return rules.canTraverse(n, build, ensureReady().nodes);
  }

  function computePureRoute(build, nodeId, mode = "shared") {
    const pathIds = rules.treeRoute(build, ensureReady().nodes, getBuildRoots(build), nodeId, mode);
    const own = build[mode === "set1" || mode === "set2" ? mode : "ids"];
    return { action: !pathIds.length ? "unreachable" : own?.includes(nodeId) ? "refund" : "allocate", pathIds };
  }

  function subMaxHit(a, b) {
    if (a === Infinity && b === Infinity) return 0;
    if (a === Infinity) return Infinity;
    if (b === Infinity) return -Infinity;
    return Math.round((Number(a) || 0) - (Number(b) || 0));
  }

  function extractItemName(rawText) {
    if (!rawText || !String(rawText).trim()) return null;
    const lines = String(rawText)
      .replace(/\r/g, "")
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    for (const l of lines) {
      if (
        /^(?:Rarity:|Item Class:|Unique ID:|Implicits?:|Item Level:|LevelReq:|Quality:|Sockets:|Rune:|Armour:|Evasion|Energy Shield:|Ward:|Block Chance:|Physical Damage:|Elemental Damage:|Chaos Damage:|Attacks per Second:|Critical Hit Chance:|--------|\{)/i.test(
          l,
        )
      ) {
        continue;
      }
      return l;
    }
    return "Custom Item";
  }

  function normalizeEvalOpts(build, opts = {}) {
    const st = ensureReady();
    const BE = st.evalMod;
    const playstyle = opts.playstyle
      ? BE.normalizePlaystyle(opts.playstyle, build)
      : BE.getPlaystyle(build, opts);
    const out = {
      source: opts.source || "combined",
      set: opts.set || "I",
      includeConditional: !!opts.includeConditional,
      gemLevel: opts.gemLevel || null,
      playstyle,
      usePlaystyle: true,
      splitOverrides: opts.splitOverrides || null,
      overrides: opts.overrides || null,
    };
    for (const key of ["enemyEvasion", "enemyEvasionPct", "enemyDistance", "enemyResist", "cannotBeEvaded", "generatorAps"]) {
      if (opts[key] != null) out[key] = opts[key];
    }
    if (opts.enemyLevel != null) out.enemyLevel = opts.enemyLevel;
    if (opts.resistPenalty != null) out.resistPenalty = opts.resistPenalty;
    if (opts.enemyElePen != null) out.enemyElePen = opts.enemyElePen;
    if (opts.includeCampaignQuests != null) out.includeCampaignQuests = opts.includeCampaignQuests;
    if (opts.bondedActive != null) out.bondedActive = opts.bondedActive;
    if (opts.useRefGear != null) out.useRefGear = opts.useRefGear;
    if (opts.pinnedStates) out.pinnedStates = opts.pinnedStates;
    if (opts.scenario) out.scenario = opts.scenario;
    if (opts.autoDeriveUptimes != null) out.autoDeriveUptimes = !!opts.autoDeriveUptimes;
    if (opts.impaleExtractor != null) out.impaleExtractor = !!opts.impaleExtractor;
    if (opts.strictSet != null) out.strictSet = !!opts.strictSet;
    if (opts._skipAilmentDetails) out._skipAilmentDetails = true;
    if (opts._screening) out._screening = true;
    const pm = opts.paintMode || opts.weaponSet || null;
    if (pm === "shared" || pm === "set1" || pm === "set2") {
      out.paintMode = pm;
      out.weaponSet = pm;
    }
    if (opts.allowLockedWeaponFallback != null) out.allowLockedWeaponFallback = !!opts.allowLockedWeaponFallback;
    if (opts.weaponSet != null) out.weaponSet = opts.weaponSet;
    return out;
  }

  // =========================================================================
  // 1. computeBuildState(build, opts)
  // =========================================================================
  function computeBuildState(build, opts = {}) {
    const st = ensureReady();
    const BE = st.evalMod;
    const evalOpts = normalizeEvalOpts(build, opts);
    const rot = BE.evaluateRotation(build, evalOpts);
    return buildStateFromRotation(build, rot, evalOpts);
  }

  // Compare global modifiers, never equip an extra item or change attributes.
  // A standard probe is useful even when the library has no such craft (e.g.
  // flat Chaos to Spells). Only real affixes enter the trade ranking.
  const weightCache = new Map();
  function computeBuildStatWeights(build, options = {}) {
    const st = ensureReady();
    const BE = st.evalMod;
    const opts = normalizeEvalOpts(build, options);
    const { affixSlot, itemLevel } = options;
    const key = JSON.stringify([BE.buildFingerprint(build, opts), affixSlot, itemLevel,
      st.affixes.length, st.gemCurves.length]);
    if (weightCache.has(key)) return weightCache.get(key);

    const base = BE.evaluateRotation(build, opts);
    const attacks = base.breakdown.filter(b => b.eval.accuracy != null);
    const spells = base.breakdown.some(b => b.eval.profile.tags.isSpell) || base.triggeredSpellDps > 0;
    const capped = attacks.length > 0 && attacks.every(b => b.eval.hitChance === 100);
    const saturation = [];
    const requirements = evaluatePlayability(build, { ...opts, _rot: base }).requirements;
    const fixes = Object.entries(requirements.deficits).filter(([, amount]) => amount > 0)
      .map(([stat, amount]) => ({ stat, amount, kind: "requirement" }));
    if (capped) saturation.push("Hit Chance capped 100% · Accuracy = 0%");
    const increased = BE.computeDamageBuckets(base).increasedPct;
    if (increased >= 400) saturation.push(`Increased Damage saturated (+${Math.round(increased)}%)`);

    const rows = [];
    const pct = (next, prev) => prev > 0 ? +((next / prev - 1) * 100).toFixed(2) : 0;
    function measure(mod) {
      const next = BE.evaluateRotation(build, { ...opts, statProbe: mod });
      return { mod, dpsPct: pct(next.dpsRaw, base.dpsRaw), ehpPct: pct(next.defences.ehp, base.defences.ehp) };
    }
    function add(id, label, mod, group, metric = "dps", cap = false) {
      const row = { id, label, metric, capped: cap, ...measure(mod) };
      rows.push(row);
      if (!group) return;
      // Select a valid roll near the midpoint of the best available T1/T2.
      for (const affix of st.affixes) {
        if (affix.source !== "item" || affix.group !== group ||
            (affixSlot && !affix.slots.includes(affixSlot))) continue;
        const tier = affix.tiers.list.find(t => t.tier <= 2 && (!itemLevel || t.level <= itemLevel) &&
          (!affixSlot || !t.slots?.length || t.slots.includes(affixSlot)));
        if (!tier || tier.stats.length !== 1) continue;
        const roll = tier.stats[0].replace(/\(([\d.]+)-([\d.]+)\)/g,
          (_, lo, hi) => String(Math.round((Number(lo) + Number(hi)) / 2)));
        row.roll = { group, tier: tier.tier, slots: tier.slots || affix.slots,
          affixType: affix.affixType, ...measure(roll) };
        break;
      }
    }
    for (const type of ["Physical", "Fire", "Cold", "Lightning", "Chaos"]) {
      if (attacks.length) add("flatAttack" + type, type + " to attacks",
        `Adds 15 to 15 ${type} Damage to Attacks`, type + "Damage");
      if (spells) add("flatSpell" + type, type + " to spells", `Adds 15 to 15 ${type} Damage to Spells`);
      // Local weapon % Physical changes the base hit before conversion.
      // There is no equivalent global rare affix in this snapshot.
      const group = type === "Physical" ? null : type === "Chaos" ? "IncreasedChaosDamage" : type + "DamagePercentage";
      add("inc" + type, type + " damage", `25% increased ${type} Damage`, group);
    }
    if (attacks.length) {
      add("attackDamage", "Attack damage", "25% increased Attack Damage");
      add("elementalAttack", "Elemental attacks", "25% increased Elemental Damage with Attacks", "IncreasedWeaponElementalDamagePercent");
      add("attackSpeed", "Attack speed", "15% increased Attack Speed", "IncreasedAttackSpeed");
      add("accuracy", "Accuracy", "+150 to Accuracy Rating", "IncreasedAccuracy", "dps", capped);
      if (capped) rows.at(-1).kind = "cap";
    }
    if (spells) {
      add("spellDamage", "Spell damage", "25% increased Spell Damage", "SpellDamage");
      add("castSpeed", "Cast speed", "15% increased Cast Speed", "IncreasedCastSpeed");
    }
    add("critChance", "Crit chance", "25% increased Critical Hit Chance", "CriticalStrikeChance");
    add("critBonus", "Crit damage bonus", "25% increased Critical Damage Bonus", "CriticalStrikeMultiplier");
    if (base.ailments?.totalAilmentDps > 0) add("ailmentMagnitude", "Ailment magnitude",
      "25% increased Magnitude of Damaging Ailments you inflict", "DamagingAilmentEffect");
    add("skillLevels", "All skill levels", "+1 to Level of all Skills");
    for (const kind of ["Spell", "Melee", "Projectile"]) {
      if (base.breakdown.some(b => b.eval.profile.tags["is" + kind]))
        add(kind + "Level", kind + " levels", `+1 to Level of all ${kind} Skills`, "GlobalIncrease" + kind + "SkillGemLevel");
    }
    add("life", "Life", "+60 to maximum Life", "IncreasedLife", "ehp");
    add("es", "Energy shield", "+40 to maximum Energy Shield", "EnergyShield", "ehp");
    add("incArmour", "Armour", "25% increased Armour", "GlobalPhysicalDamageReductionRatingPercent", "ehp");
    add("incEvasion", "Evasion", "25% increased Evasion Rating", "GlobalEvasionRatingPercent", "ehp");
    add("incEs", "Increased ES", "25% increased maximum Energy Shield", "GlobalEnergyShieldPercent", "ehp");
    add("deflection", "Evasion to deflection", "Gain Deflection Rating equal to 10% of Evasion Rating", "EvasionAppliesToDeflection", "ehp");
    add("block", "Block chance", "10% increased Block chance", "LocalIncreasedBlockPercentage", "ehp");
    for (const type of ["Fire", "Cold", "Lightning", "Chaos"]) {
      const stat = type.toLowerCase();
      const missing = Math.max(0, base.defences.maxResists[stat] - base.defences.effectiveResists[stat]);
      add(stat + "Res", type + " res", `+30% to ${type} Resistance`, type + "Resistance", "ehp", !missing);
      rows.at(-1).kind = "cap";
      if (missing) {
        fixes.push({ stat: stat + "Res", amount: missing, kind: "cap" });
        saturation.push(`${type} Res uncapped · missing ${missing}%`);
      }
    }
    function rank(list, metric) {
      const field = metric + "Pct";
      list.sort((a, b) => b[field] - a[field]);
      const peak = list[0]?.[field] || 0;
      for (const row of list) row.weight = peak > 0 ? Math.max(0, Math.round(100 * row[field] / peak)) : 0;
      return list;
    }
    const scaling = rows.filter(row => !row.kind);
    const trade = scaling.filter(row => row.roll).map(({ id, label, metric, roll }) => ({ id, label, metric, ...roll }));
    const byMetric = (list, metric) => rank(list.filter(row => row.metric === metric), metric);
    const result = {
      baseline: { dps: base.dpsRaw, ehp: base.defences.ehp, set: base.primarySet },
      offense: byMetric(trade, "dps"), defense: byMetric(trade, "ehp"),
      probes: [...byMetric(scaling, "dps"), ...byMetric(scaling, "ehp"),
        ...rows.filter(row => row.kind).map(row => ({ ...row, weight: 0 }))],
      fixes, saturation,
    };
    if (weightCache.size >= 8) weightCache.delete(weightCache.keys().next().value);
    weightCache.set(key, result);
    return result;
  }

  function buildStateFromRotation(build, rot, evalOpts) {
    const def = rot.defences;
    const primaryEval = rot.breakdown[0]?.eval || ensureReady().evalMod.evaluateSkill(build, build?.skills?.[0] || ["Generic Attack"], { ...evalOpts, agg: rot.agg, defences: def });

    return {
      meta: {
        name: build?.name || "Untitled Build",
        cls: build?.cls || "",
        asc: build?.asc || "",
        level: def.level,
        budget: Number(build?.budget) || 123,
        points: { ...rot.agg.points },
        itemCount: rot.agg.itemCount || 0,
        source: evalOpts.source,
        set: evalOpts.set,
      },
      playstyle: rot.playstyle,
      buildContext: rot.agg.buildContext,
      offence: {
        skill: primaryEval.profile.name,
        skills: (build?.skills || []).map((g) => g[0]).filter(Boolean),
        dps: rot.dps,
        dpsRaw: rot.dpsRaw,
        hitDps: rot.hitDps,
        ailmentDps: rot.ailmentDps,
        ailments: rot.ailments || primaryEval.ailments || null,
        triggeredSpellDps: rot.triggeredSpellDps,
        triggeredAilmentDps: rot.triggeredAilmentDps,
        primarySkillDps: primaryEval.dps,
        primaryHitDps: primaryEval.hitDps,
        primaryAilmentDps: primaryEval.ailmentDps,
        primaryAilments: primaryEval.ailments || null,
        avgHit: primaryEval.avgHit,
        hitMin: primaryEval.hitMin,
        hitMax: primaryEval.hitMax,
        hitsPerSec: primaryEval.hitsPerSec,
        hitChance: primaryEval.hitChance,
        accuracy: primaryEval.accuracy,
        targetEvasion: primaryEval.targetEvasion,
        rageRamp: primaryEval.rageRamp,
        critChance: primaryEval.effCritChance,
        critBonus: primaryEval.effCritBonus,
        effectiveIncreased: primaryEval.effectiveIncreased,
        speedFactor: primaryEval.speedFactor,
        critFactor: primaryEval.critFactor,
        moreAndExtraFactor: primaryEval.moreAndExtraFactor,
        penFactor: primaryEval.penFactor,
        effectiveShares: { ...primaryEval.effectiveShares },
        weaponSource: primaryEval.weaponSource,
        effectiveGemLevel: primaryEval.effectiveGemLevel,
        wasted: primaryEval.wasted || [],
      },
      rotation: {
        triggerLoops: rot.triggerLoops,
        label: rot.label,
        isMultiSkill: rot.isMultiSkill,
        dps: rot.dps,
        dpsRaw: rot.dpsRaw,
        hitDps: rot.hitDps,
        ailmentDps: rot.ailmentDps,
        breakdown: rot.breakdown.map((b) => ({
          skillIdx: b.skillIdx,
          name: b.name,
          weight: b.weight,
          weightExact: b.weightExact,
          ailmentDps: b.eval?.ailmentDps?.total ?? 0,
          dps: b.dps,
          dpsRaw: b.dpsRaw,
          contribution: b.contribution,
        })),
      },
      defences: {
        life: def.totalLife,
        es: def.totalEs,
        ward: def.totalWard,
        mana: def.totalMana,
        spirit: def.totalSpirit,
        pool: def.pool,
        protection: def.protection,
        attributes: {
          str: def.totalStr,
          dex: def.totalDex,
          int: def.totalInt,
        },
        armour: def.totalArmour,
        evasion: def.totalEvasion,
        block: def.blockPct,
        deflection: def.deflectionPct,
        deflectionRating: def.deflectionRating,
        deflectDRPct: def.deflectDRPct,
        physDRPct: def.physDRPct,
        evadePct: def.evadePct,
        armourToElePct: def.armourToElePct,
        resists: { ...def.effectiveResists },
        rawResists: { ...def.rawResists },
        overcapResists: { ...def.overcapResists },
        maxResists: { ...def.maxResists },
        resistPenalty: def.resistPenalty,
        maxHit: { ...def.maxHit },
        ehp: def.ehp,
      },
      receipt: rot.receipt || null,
      unmodeled: (rot.unmodeled || []).map((u) => ({
        nodeId: u.nodeId ?? null,
        label: u.label || "",
        kind: u.kind || "",
        text: u.text || "",
        source: u.source || "",
      })),
    };
  }

  // =========================================================================
  // 2. evaluateNodeDelta(build, nodeId, opts)
  // =========================================================================
  function evaluateNodeDelta(build, nodeId, opts = {}) {
    const st = ensureReady();
    const BE = st.evalMod;
    const nid = Number(nodeId);
    const info = getNodeInfo(nid, build?.cls, build);
    if (!info) return null;

    const rawPaint = opts.paintMode || opts.weaponSet || "shared";
    const paintMode = rawPaint === "set1" || rawPaint === "set2" ? rawPaint : "shared";
    const { action, pathIds } = Array.isArray(opts.pathIds) && opts.pathIds.length
      ? {
          action: new Set(build?.[paintMode === "shared" ? "ids" : paintMode] || []).has(nid) ? "refund" : "allocate",
          pathIds: opts.pathIds,
        }
      : computePureRoute(build, nid, paintMode);

    if (!pathIds.length || action === "unreachable") {
      return {
        nodeId: nid,
        name: info.name,
        kind: info.kind,
        asc: info.asc,
        action: "unreachable",
        cost: 0,
        pathIds: [],
        dpsDelta: 0,
        dpsPct: 0,
        dpsPerPoint: 0,
        ehpDelta: 0,
        ehpPct: 0,
        ehpPerPoint: 0,
        maxHitDelta: { phys: 0, fire: 0, cold: 0, lightning: 0, chaos: 0, min: 0 },
        defenceDeltas: {
          life: 0,
          es: 0,
          armour: 0,
          evasion: 0,
          resists: { fire: 0, cold: 0, lightning: 0, chaos: 0 },
        },
        unmodeled: [],
      };
    }

    const evalOpts = normalizeEvalOpts(build, { ...opts, paintMode, weaponSet: paintMode });
    const res = BE.evaluateNodeDelta(build, nid, pathIds, evalOpts);
    return {
      nodeId: nid,
      name: info.name,
      kind: info.kind,
      asc: info.asc,
      action,
      cost: res.points,
      pathIds: pathIds.slice(),
      paintModeScored: res.paintModeScored || paintMode,
      setScored: res.setScored || (paintMode === "set2" ? "II" : "I"),
      receipt: res.receipt || null,
      dpsDelta: res.dpsDelta,
      dpsPct: res.dpsDeltaPct,
      dpsPerPoint: res.dpsPctPerPt,
      ailmentDpsDelta: res.ailmentDpsDelta || 0,
      ailmentDeltas: res.ailmentDeltas || null,
      ehpDelta: res.ehpDelta,
      ehpPct: res.ehpDeltaPct,
      ehpPerPoint: res.ehpPctPerPt,
      maxHitDelta: res.maxHitDelta || { phys: 0, fire: 0, cold: 0, lightning: 0, chaos: 0, min: 0 },
      defenceDeltas: {
        life: res.lifeDelta,
        es: res.esDelta,
        armour: res.armourDelta,
        evasion: res.evasionDelta,
        resists: { ...res.resDeltas },
      },
      unmodeled: res.unmodeledLines || [],
    };
  }

  // =========================================================================
  // 3. computeNodePowerMap(build, opts) & rankPassiveNodes(build, opts)
  // =========================================================================
  function classifyPowerPercentiles(items, getScore, isAnchorFn) {
    const anchorScores = [];
    const allPosScores = [];
    for (let i = 0; i < items.length; i++) {
      const s = Number(getScore(items[i])) || 0;
      if (!(s > 0.001)) continue;
      allPosScores.push(s);
      if (!isAnchorFn || isAnchorFn(items[i])) anchorScores.push(s);
    }
    const dist = anchorScores.length ? anchorScores : allPosScores;
    dist.sort((a, b) => a - b);
    const n = dist.length;
    if (!n) {
      return {
        thresholds: { p45: 0, p75: 0, p92: 0, count: 0 },
        classify: () => ({ tier: "muted", percentile: 0 }),
      };
    }
    const atPct = (p) => dist[Math.min(n - 1, Math.max(0, Math.floor(p * (n - 1))))];
    const p45 = atPct(0.45);
    const p75 = atPct(0.75);
    const p92 = atPct(0.92);

    const classify = (rawScore) => {
      const s = Number(rawScore) || 0;
      if (!(s > 0.001)) return { tier: "muted", percentile: 0 };
      let lo = 0;
      let hi = n;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (dist[mid] <= s) lo = mid + 1;
        else hi = mid;
      }
      const percentile = Math.round((lo / n) * 1000) / 1000;
      let tier = "muted";
      if (s >= p92) tier = "S";
      else if (s >= p75) tier = "A";
      else if (s >= p45) tier = "B";
      return { tier, percentile };
    };

    return {
      thresholds: {
        p45: Math.round(p45 * 1000) / 1000,
        p75: Math.round(p75 * 1000) / 1000,
        p92: Math.round(p92 * 1000) / 1000,
        count: n,
      },
      classify,
    };
  }

  function getFullBfsPaths(baseline, build, includeAsc, paintMode = "shared") {
    const st = ensureReady();
    const nodes = st.nodes;
    const pm = paintMode === "set1" || paintMode === "set2" ? paintMode : "shared";
    const effIncludeAsc = pm === "shared" && includeAsc;
    const cacheKey = `${pm}:${effIncludeAsc && build?.asc ? `1:${build.asc}` : "0"}`;
    const bfsCache = baseline._fullBfsCache || (baseline._fullBfsCache = new Map());
    if (bfsCache.has(cacheKey)) return bfsCache.get(cacheKey);

    const pathMap = rules.allocationPaths(build, nodes, getBuildRoots(build), pm, effIncludeAsc);
    const remaining = rules.weaponSetLimit(build) - rules.paidSetPoints(build[pm],nodes);
    const ascRemaining = 8 - rules.paidAscendancy(build.ids || [], nodes);
    for (const [id, path] of pathMap) {
      if ((pm !== "shared" && rules.paidSetPoints(path,nodes) > remaining) ||
          (nodes[id].a && rules.ascPathCost(build, path, nodes) > ascRemaining)) pathMap.delete(id);
    }
    bfsCache.set(cacheKey, pathMap);
    return pathMap;
  }

  // Cache the standalone pass alongside route totals. Filter before computing
  // percentiles or slicing the first three recommendations.
  function scorePassiveRoutes(BE, baseline, entries, opts) {
    const routes = BE.evaluateNodePathsBatch(baseline, entries, opts);
    const singles = entries.filter(([, path]) => path.length > 1).map(([id]) => [id, [id]]);
    const endpoints = new Map(BE.evaluateNodePathsBatch(baseline, singles, opts).map(row => [row.id, row]));
    return routes.map(row => ({ ...row, endpoint: endpoints.get(row.id) || row }));
  }

  function endpointGain(row, metric, weight) {
    const { dpsDeltaPct, ehpDeltaPct } = row.endpoint || row;
    if (metric.startsWith("dps")) return dpsDeltaPct;
    if (metric.startsWith("ehp")) return ehpDeltaPct;
    return (1 - weight) * dpsDeltaPct + weight * ehpDeltaPct;
  }

  function computeNodePowerMap(build, opts = {}) {
    const t0 = nowMs();
    const st = ensureReady();
    const BE = st.evalMod;
    const nodes = st.nodes;

    const maxHops = Math.max(1, Math.min(16, Math.round(Number(opts.maxHops) || 8)));
    const mode =
      opts.mode === "nodeOnly"
        ? "nodeOnly"
        : opts.mode === "total"
          ? "total"
          : "perPoint";
    const metric =
      opts.metric === "dps" || opts.metric === "ehp" ? opts.metric : "combined";
    const ehpWeight =
      opts.ehpWeight != null && Number.isFinite(Number(opts.ehpWeight))
        ? Math.max(0, Math.min(1, Number(opts.ehpWeight)))
        : 0.35;
    const limit = Math.max(1, Math.min(50, Math.round(Number(opts.limit) || 15)));
    const includeAsc = opts.includeAscendancy !== false;
    const rawPaint = opts.paintMode || opts.weaponSet || "shared";
    const paintMode = rawPaint === "set1" || rawPaint === "set2" ? rawPaint : "shared";

    const evalOpts = normalizeEvalOpts(build, { ...opts, paintMode, weaponSet: paintMode });
    const rawBaseline = BE.getFastBaseline(build, evalOpts);
    const ctxAdj =
      opts.useContext !== false && build?.includeContextInOptimizer === true
        ? buildContextOptimizerAdjust(build, rawBaseline)
        : null;
    const baseline = ctxAdj
      ? { ...rawBaseline, _contextSkillAdjust: ctxAdj }
      : rawBaseline;
    const ownWsIds = paintMode === "set1" ? (build?.set1 || []) : paintMode === "set2" ? (build?.set2 || []) : [];
    const active = new Set([...(build?.ids || []), ...ownWsIds]);
    const fullPaths = getFullBfsPaths(rawBaseline, build, includeAsc, paintMode);

    const batchKey = `${paintMode}:${ctxAdj ? "ctx:" : ""}${mode === "nodeOnly" ? "nodeOnly" : "path"}:${maxHops}:${includeAsc ? 1 : 0}`;
    const powerBatchCache =
      rawBaseline._powerBatchCache || (rawBaseline._powerBatchCache = new Map());
    let batchResults = powerBatchCache.get(batchKey);
    if (!batchResults) {
      if (mode === "nodeOnly") {
        // Standalone node-only evaluation (ignores travel path — great for Amulet Anoints)
        // Includes all unallocated notables & keystones across the entire tree + reachable small nodes within maxHops
        const targetEntries = [];
        const seen = new Set();
        for (const n of st.nodeList || []) {
          if (!n || active.has(n.id) || !isValidTraversalNode(n, build)) continue;
          if (!includeAsc && n.a) continue;
          if (paintMode !== "shared" && !rules.isWeaponSetEligibleNode(n)) continue;
          const isNotableOrKey = n.k === "big" || n.k === "key";
          const bfsPath = fullPaths.get(n.id);
          if (!isNotableOrKey && (!bfsPath || bfsPath.length > maxHops)) continue;
          if (seen.has(n.id)) continue;
          seen.add(n.id);
          targetEntries.push([n.id, [n.id]]);
        }
        const rawBatch = BE.evaluateNodePathsBatch(baseline, targetEntries, { paintMode, weaponSet: paintMode });
        batchResults = rawBatch.map((ev) => {
          const bfsPath = fullPaths.get(ev.id);
          return {
            id: ev.id,
            cost: bfsPath ? bfsPath.length : null,
            dpsDeltaPct: ev.dpsDeltaPct,
            ehpDeltaPct: ev.ehpDeltaPct,
            maxHitDelta: ev.maxHitDelta || 0,
          };
        });
      } else {
        const reachable = [];
        for (const [nid, p] of fullPaths.entries()) {
          if (p.length <= maxHops) {
            reachable.push([nid, p]);
          }
        }
        batchResults = scorePassiveRoutes(BE, baseline, reachable, { paintMode, weaponSet: paintMode });
      }
      powerBatchCache.set(batchKey, batchResults);
    }

    const rawEntries = [];
    let maxPosDps = 0;
    let maxNegDps = 0;
    let maxPosEhp = 0;
    let maxNegEhp = 0;
    let maxPosComb = 0;
    let maxNegComb = 0;

    const r3 = (v) => Math.round(v * 1000) / 1000;
    for (let i = 0; i < batchResults.length; i++) {
      const ev = batchResults[i];
      const nid = ev.id;
      const cost = nodes[nid].a && fullPaths.has(nid)
        ? rules.ascPathCost(build, fullPaths.get(nid), nodes) : ev.cost;
      const effCost = cost && cost > 0 ? cost : 1;
      const dpsPct = ev.dpsDeltaPct;
      const ehpPct = ev.ehpDeltaPct;
      const maxHitDelta = ev.maxHitDelta || 0;
      const dpsPerPoint = mode === "nodeOnly" ? r3(dpsPct) : r3(dpsPct / effCost);
      const ehpPerPoint = mode === "nodeOnly" ? r3(ehpPct) : r3(ehpPct / effCost);
      const perPoint = mode === "perPoint";
      const dpsVal = !perPoint ? dpsPct : endpointGain(ev, "dps") > 0 ? dpsPerPoint : 0;
      const ehpVal = !perPoint ? ehpPct : endpointGain(ev, "ehp") > 0 ? ehpPerPoint : 0;
      const combined = perPoint && endpointGain(ev, "both", ehpWeight) <= 0 ? 0
        : r3((1 - ehpWeight) * (perPoint ? dpsPerPoint : dpsPct) + ehpWeight * (perPoint ? ehpPerPoint : ehpPct));

      if (dpsVal > maxPosDps) maxPosDps = dpsVal;
      if (dpsVal < maxNegDps) maxNegDps = dpsVal;
      if (ehpVal > maxPosEhp) maxPosEhp = ehpVal;
      if (ehpVal < maxNegEhp) maxNegEhp = ehpVal;
      if (combined > maxPosComb) maxPosComb = combined;
      if (combined < maxNegComb) maxNegComb = combined;

      const nObj = nodes[nid];
      rawEntries.push({
        id: nid,
        kind: nObj?.k || "small",
        cost,
        dpsPct,
        dpsPerPoint,
        ehpPct,
        ehpPerPoint,
        maxHitDelta,
        dpsVal,
        ehpVal,
        combined,
      });
    }

    const isAnchor = (e) => e.kind === "big" || e.kind === "key";
    const pctDpsCls = classifyPowerPercentiles(rawEntries, (e) => e.dpsVal, isAnchor);
    const pctEhpCls = classifyPowerPercentiles(rawEntries, (e) => e.ehpVal, isAnchor);
    const pctCombCls = classifyPowerPercentiles(rawEntries, (e) => e.combined, isAnchor);

    const normVal = (v, maxP, minN) => {
      if (v > 0 && maxP > 0) return r3(Math.min(1, v / maxP));
      if (v < 0 && minN < 0) return r3(Math.max(-1, v / Math.abs(minN)));
      return 0;
    };

    const nodeMap = {};
    for (const e of rawEntries) {
      const td = pctDpsCls.classify(e.dpsVal);
      const te = pctEhpCls.classify(e.ehpVal);
      const tc = pctCombCls.classify(e.combined);
      const activeTier = metric === "dps" ? td : metric === "ehp" ? te : tc;
      nodeMap[e.id] = {
        cost: e.cost,
        dpsPct: e.dpsPct,
        dpsPerPoint: e.dpsPerPoint,
        ehpPct: e.ehpPct,
        ehpPerPoint: e.ehpPerPoint,
        maxHitDelta: e.maxHitDelta,
        combined: e.combined,
        normDps: normVal(e.dpsVal, maxPosDps, maxNegDps),
        normEhp: normVal(e.ehpVal, maxPosEhp, maxNegEhp),
        normCombined: normVal(e.combined, maxPosComb, maxNegComb),
        tierDps: td.tier,
        pctDps: td.percentile,
        tierEhp: te.tier,
        pctEhp: te.percentile,
        tierCombined: tc.tier,
        pctCombined: tc.percentile,
        tier: activeTier.tier,
        percentile: activeTier.percentile,
      };
    }

    const toTopItem = (e) => {
      const info = getNodeInfo(e.id, build?.cls, build);
      const nm = nodeMap[e.id];
      return {
        id: e.id,
        name: info?.name || "",
        kind: info?.kind || "small",
        cost: e.cost,
        dpsPct: e.dpsPct,
        dpsPerPoint: e.dpsPerPoint,
        ehpPct: e.ehpPct,
        ehpPerPoint: e.ehpPerPoint,
        maxHitDelta: e.maxHitDelta,
        tier: nm?.tier || "muted",
        percentile: nm?.percentile || 0,
      };
    };

    const topDps = rawEntries
      .filter(e => mode !== "perPoint" || e.dpsVal > 0)
      .sort((a, b) => b.dpsVal - a.dpsVal || (a.cost ?? 999) - (b.cost ?? 999) || a.id - b.id)
      .slice(0, limit)
      .map(toTopItem);

    const topEhp = rawEntries
      .filter(e => mode !== "perPoint" || e.ehpVal > 0)
      .sort((a, b) => b.ehpVal - a.ehpVal || (a.cost ?? 999) - (b.cost ?? 999) || a.id - b.id)
      .slice(0, limit)
      .map(toTopItem);

    const topCombined = rawEntries
      .filter(e => mode !== "perPoint" || e.combined > 0)
      .sort((a, b) => b.combined - a.combined || (a.cost ?? 999) - (b.cost ?? 999) || a.id - b.id)
      .slice(0, limit)
      .map(toTopItem);

    return {
      mode,
      metric,
      maxHops,
      ehpWeight,
      paintModeScored: paintMode,
      receipt: rawBaseline.rotation?.receipt || null,
      nodes: nodeMap,
      percentiles: {
        dps: pctDpsCls.thresholds,
        ehp: pctEhpCls.thresholds,
        combined: pctCombCls.thresholds,
      },
      topDps,
      topEhp,
      topCombined,
      contextOptInActive: Boolean(ctxAdj),
      computedMs: +(nowMs() - t0).toFixed(2),
      evaluatedCount: rawEntries.length,
    };
  }

  // =========================================================================
  // 3b. rankPassiveNodes(build, opts) — fast deterministic reverse-lookup ranking
  // =========================================================================
  function rankPassiveNodes(build, opts = {}) {
    const t0 = nowMs();
    const st = ensureReady();
    const BE = st.evalMod;
    const nodes = st.nodes;

    const validSorts = ["dps_per_pt", "dps", "ehp_per_pt", "ehp", "max_hit", "both"];
    const sortBy = validSorts.includes(opts.sortBy) ? opts.sortBy : "dps_per_pt";
    const nodeOnly = Boolean(opts.nodeOnly || opts.mode === "nodeOnly" || opts.scoring === "nodeOnly");
    const includeSmall = Boolean(opts.includeSmall);
    const includeAsc = opts.includeAscendancy !== false;
    const maxPointsRaw =
      opts.maxPoints === "any" || opts.maxPoints == null || opts.maxPoints === ""
        ? null
        : Number(opts.maxPoints);
    const maxPoints =
      maxPointsRaw != null && Number.isFinite(maxPointsRaw) && maxPointsRaw > 0
        ? Math.max(1, Math.round(maxPointsRaw))
        : null;
    const query = String(opts.query || "").trim();
    let tagged = null;
    if (/^tag:/i.test(query)) {
      const tags = passiveTags(st);
      tagged = new Set(tags.findNodesByTag(query.slice(4).trim(), { asc: build.asc || "", build }));
    }
    const tokens = !tagged && query ? query.toLowerCase().split(/\s+/).filter(Boolean) : [];
    const limit = Math.max(1, Math.min(100, Math.round(Number(opts.limit) || 20)));
    const ehpWeight =
      opts.ehpWeight != null && Number.isFinite(Number(opts.ehpWeight))
        ? Math.max(0, Math.min(1, Number(opts.ehpWeight)))
        : 0.35;

    const rawPaint = opts.paintMode || opts.weaponSet || "shared";
    const paintMode = rawPaint === "set1" || rawPaint === "set2" ? rawPaint : "shared";

    const evalOpts = normalizeEvalOpts(build, { ...opts, paintMode, weaponSet: paintMode });
    const rawBaseline = BE.getFastBaseline(build, evalOpts);
    const ctxAdj =
      opts.useContext !== false && build?.includeContextInOptimizer === true
        ? buildContextOptimizerAdjust(build, rawBaseline)
        : null;
    const baseline = ctxAdj
      ? { ...rawBaseline, _contextSkillAdjust: ctxAdj }
      : rawBaseline;
    const ownWsIds = paintMode === "set1" ? (build?.set1 || []) : paintMode === "set2" ? (build?.set2 || []) : [];
    const active = new Set([...(build?.ids || []), ...ownWsIds]);
    const fullPaths = getFullBfsPaths(rawBaseline, build, includeAsc, paintMode);

    const pathCap = maxPoints ?? Infinity;
    const smallCap = pathCap;
    const rankCache = rawBaseline._rankBatchCache || (rawBaseline._rankBatchCache = new Map());
    const cacheKey = `${paintMode}:${ctxAdj ? "ctx:" : ""}${nodeOnly ? "node" : "path:" + pathCap}:${includeSmall ? "all:" + smallCap : "notables"}:${includeAsc ? 1 : 0}`;
    let batchResults = rankCache.get(cacheKey);
    if (!batchResults) {
      if (nodeOnly) {
        const entries = [];
        for (const n of st.nodeList || []) {
          if (!n || active.has(n.id) || !isValidTraversalNode(n, build)) continue;
          if (n.k === "socket") continue;
          if (!includeAsc && n.a) continue;
          if (paintMode !== "shared" && !rules.isWeaponSetEligibleNode(n)) continue;
          const isBigOrKey = n.k === "big" || n.k === "key";
          const bfsPath = fullPaths.get(n.id);
          if (!includeSmall && !isBigOrKey) continue;
          if (includeSmall && !isBigOrKey && (!bfsPath || bfsPath.length > smallCap)) continue;
          entries.push([n.id, [n.id]]);
        }
        const raw = BE.evaluateNodePathsBatch(baseline, entries, { includeMaxHit: true, paintMode, weaponSet: paintMode });
        batchResults = raw.map((ev) => {
          const bfsPath = fullPaths.get(ev.id);
          return {
            id: ev.id,
            cost: bfsPath ? bfsPath.length : null,
            dpsDeltaPct: ev.dpsDeltaPct,
            ehpDeltaPct: ev.ehpDeltaPct,
            maxHitDelta: ev.maxHitDelta || 0,
          };
        });
      } else {
        const entries = [];
        for (const [nid, p] of fullPaths.entries()) {
          if (!nodes[nid].a && p.length > pathCap) continue;
          const n = nodes[nid];
          if (!n || n.k === "socket") continue;
          if (paintMode !== "shared" && !rules.isWeaponSetEligibleNode(n)) continue;
          const isBigOrKey = n.k === "big" || n.k === "key";
          if (!includeSmall && !isBigOrKey) continue;
          if (includeSmall && !isBigOrKey && !n.a && p.length > smallCap) continue;
          entries.push([nid, p]);
        }
        batchResults = scorePassiveRoutes(BE, baseline, entries, { includeMaxHit: true, paintMode, weaponSet: paintMode });
      }
      rankCache.set(cacheKey, batchResults);
    }

    const r3 = (v) => Math.round(v * 1000) / 1000;
    const scoredAll = [];
    for (let i = 0; i < batchResults.length; i++) {
      const ev = batchResults[i];
      const n = nodes[ev.id];
      if (!n) continue;
      const cost = n.a && fullPaths.has(ev.id)
        ? rules.ascPathCost(build, fullPaths.get(ev.id), nodes) : ev.cost;
      const effCost = cost && cost > 0 ? cost : 1;
      const dpsPct = ev.dpsDeltaPct;
      const ehpPct = ev.ehpDeltaPct;
      const maxHitDelta = ev.maxHitDelta || 0;
      const dpsPerPoint = nodeOnly ? r3(dpsPct) : r3(dpsPct / effCost);
      const ehpPerPoint = nodeOnly ? r3(ehpPct) : r3(ehpPct / effCost);
      const combPerPt = r3((1 - ehpWeight) * dpsPerPoint + ehpWeight * ehpPerPoint);
      const combTotal = r3((1 - ehpWeight) * dpsPct + ehpWeight * ehpPct);
      const combined = nodeOnly ? combTotal : combPerPt;

      let score = 0;
      if (nodeOnly) {
        if (sortBy === "dps_per_pt" || sortBy === "dps") score = dpsPct;
        else if (sortBy === "ehp_per_pt" || sortBy === "ehp") score = ehpPct;
        else if (sortBy === "max_hit") score = maxHitDelta;
        else score = combTotal;
      } else {
        if (sortBy === "dps_per_pt") score = dpsPerPoint;
        else if (sortBy === "dps") score = dpsPct;
        else if (sortBy === "ehp_per_pt") score = ehpPerPoint;
        else if (sortBy === "ehp") score = ehpPct;
        else if (sortBy === "max_hit") score = maxHitDelta;
        else score = combPerPt;
      }

      // Explicit name/tag searches remain a lookup, including zero-value nodes.
      if (!nodeOnly && sortBy !== "max_hit" && endpointGain(ev, sortBy, ehpWeight) <= 0) {
        if (!query || opts.recommendationsOnly) continue;
        score = Math.min(0, score);
      }
      scoredAll.push({
        endpoint: ev.endpoint,
        id: ev.id,
        kind: n.k || "small",
        asc: n.a || "",
        cost,
        dpsPct,
        dpsPerPoint,
        ehpPct,
        ehpPerPoint,
        maxHitDelta,
        combined,
        score,
      });
    }

    const pctCls = classifyPowerPercentiles(
      scoredAll,
      (e) => e.score,
      (e) => e.kind === "big" || e.kind === "key",
    );

    const filtered = [];
    for (let i = 0; i < scoredAll.length; i++) {
      const e = scoredAll[i];
      if (maxPoints != null && (e.cost == null || e.cost > maxPoints)) continue;
      if (tagged ? !tagged.has(e.id) : !tokens.length && !(e.score > 0.001)) continue;
      const info = getNodeInfo(e.id, build?.cls, build);
      if (!info) continue;
      if (tokens.length) {
        const hay = [info.name, ...(info.stats || [])].join(" ").toLowerCase();
        if (!tokens.every((tok) => hay.includes(tok))) continue;
      }
      filtered.push({ ...e, info });
    }

    filtered.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const totA = sortBy.startsWith("ehp") ? a.ehpPct : sortBy === "max_hit" ? a.ehpPct : a.dpsPct;
      const totB = sortBy.startsWith("ehp") ? b.ehpPct : sortBy === "max_hit" ? b.ehpPct : b.dpsPct;
      if (totB !== totA) return totB - totA;
      const cA = a.cost ?? 999;
      const cB = b.cost ?? 999;
      if (cA !== cB) return cA - cB;
      return a.id - b.id;
    });

    const topSlice = filtered.slice(0, limit);

    const resultRows = topSlice.map((item, idx) => {
      const tierInfo = pctCls.classify(item.score);
      const pathIds = fullPaths.get(item.id)?.slice() || [];
      const stats = item.info.stats || [];
      let pathOnlyDps = null;
      let pathDominatedNote = null;
      if (!nodeOnly && (item.cost || 0) > 1 && item.dpsPct >= 0.05) {
        const stAlone = item.endpoint;
        if (stAlone) {
          const targetDpsPct = stAlone.dpsDeltaPct;
          const pathCount = item.cost - 1;
          if (Math.abs(targetDpsPct) < 0.05) {
            pathOnlyDps = {
              pathNodeCount: pathCount,
              targetDpsPct: 0,
              note: `(from ${pathCount} path node${pathCount === 1 ? "" : "s"}; notable 0%)`,
            };
          } else if (targetDpsPct < item.dpsPct * 0.35) {
            const pathShare = +(item.dpsPct - targetDpsPct).toFixed(1);
            pathDominatedNote = `Notable +${Number(targetDpsPct.toFixed(1))}% · ${pathCount} path node${pathCount === 1 ? "" : "s"} +${pathShare}%`;
          }
        }
      }
      return {
        rank: idx + 1,
        id: item.id,
        name: item.info.name,
        kind: item.kind,
        asc: item.asc,
        icon: item.info.icon,
        cost: item.cost,
        pathIds,
        stats,
        statSummary: stats[0] || "",
        score: item.score,
        dpsPct: item.dpsPct,
        dpsPerPoint: item.dpsPerPoint,
        ehpPct: item.ehpPct,
        ehpPerPoint: item.ehpPerPoint,
        maxHitDelta: item.maxHitDelta,
        combined: item.combined,
        tier: tierInfo.tier,
        percentile: tierInfo.percentile,
        pathOnlyDps,
        pathDominatedNote,
      };
    });

    return {
      sortBy,
      scoring: nodeOnly ? "nodeOnly" : "perPoint",
      maxPoints,
      query,
      includeSmall,
      paintModeScored: paintMode,
      receipt: rawBaseline.rotation?.receipt || null,
      totalMatched: filtered.length,
      percentiles: pctCls.thresholds,
      contextOptInActive: Boolean(ctxAdj),
      computedMs: +(nowMs() - t0).toFixed(2),
      nodes: resultRows,
    };
  }

  // =========================================================================
  // 4. evaluateItemSwap(build, slot, candidateItem, opts)
  // =========================================================================
  function resolveCandidateItemText(candidateItem, build) {
    const st = ensureReady();
    const BE = st.evalMod;
    if (candidateItem == null || candidateItem === "") {
      return { text: null, name: null };
    }
    if (typeof candidateItem === "string") {
      // Check if string is an exact Unique name in items.json rather than raw PoB text
      if (!candidateItem.includes("\n")) {
        const u = st.items.find(
          (item) => String(item[0] || "").toLowerCase() === candidateItem.trim().toLowerCase(),
        );
        if (u) {
          return {
            text: BE.formatUniqueAsItemText(u, { bases: st.bases, buildLevel: build?.level }),
            name: u[0],
          };
        }
      }
      return { text: candidateItem, name: extractItemName(candidateItem) };
    }
    if (Array.isArray(candidateItem)) {
      return {
        text: BE.formatUniqueAsItemText(candidateItem, { bases: st.bases, buildLevel: build?.level }),
        name: candidateItem[0] || "Unique Item",
      };
    }
    if (typeof candidateItem === "object") {
      if (typeof candidateItem.text === "string")
        return {text:candidateItem.text,name:candidateItem.name || extractItemName(candidateItem.text)};
      if (typeof candidateItem.rawText === "string") {
        return {
          text: candidateItem.rawText,
          name: candidateItem.name || extractItemName(candidateItem.rawText),
        };
      }
      if (candidateItem.name && !candidateItem.mods && !candidateItem.cleanMods) {
        const u = st.items.find(
          (item) => String(item[0] || "").toLowerCase() === String(candidateItem.name).toLowerCase(),
        );
        if (u) {
          return {
            text: BE.formatUniqueAsItemText(u, { bases: st.bases, buildLevel: build?.level }),
            name: u[0],
          };
        }
      }
      return {
        text: BE.formatUniqueAsItemText(candidateItem, { bases: st.bases, buildLevel: build?.level }),
        name: candidateItem.name || "Unique Item",
      };
    }
    return { text: null, name: null };
  }

  function evaluateItemSwap(build, slot, candidateItem, opts = {}) {
    const st = ensureReady();
    const BE = st.evalMod;
    const normSlot = normalizeSlotName(slot);
    const currentRaw = build?.gear?.[normSlot] ?? build?.gear?.[slot] ?? null;
    const currentName = extractItemName(currentRaw);
    const resolved = resolveCandidateItemText(candidateItem, build);

    const nextBuild = { ...build, gear: {...build?.gear} };
    rules.replaceGearSlot(nextBuild,slot,resolved.text,candidateItem?.active);

    // Use consistent non-ref-gear evaluation if either build has any gear (so unequipping last piece works accurately)
    const evalOpts = normalizeEvalOpts(build, {
      ...opts,
      // A batch of item swaps already has a resolved baseline playstyle.
      playstyle: opts._baseRot?.playstyle || opts.playstyle,
      useRefGear:
        opts.useRefGear != null
          ? opts.useRefGear
          : Object.keys(build?.gear || {}).length === 0 && resolved.text == null,
    });

    const baseRot = opts._baseRot || BE.evaluateRotation(build, evalOpts);
    const nextRot = BE.evaluateRotation(nextBuild, {
      ...evalOpts,
      _candidate: opts._candidate,
      playstyle: baseRot.playstyle,
    });

    const bDef = baseRot.defences;
    const nDef = nextRot.defences;
    const dpsDelta = Math.round(nextRot.dpsRaw - baseRot.dpsRaw);
    const dpsPct =
      baseRot.dpsRaw > 0
        ? +((nextRot.dpsRaw / baseRot.dpsRaw - 1) * 100).toFixed(2)
        : 0;
    const ehpDelta = Math.round(nDef.ehp - bDef.ehp);
    const ehpPct =
      bDef.ehp > 0 ? +((nDef.ehp / bDef.ehp - 1) * 100).toFixed(2) : 0;

    const maxHitDelta = {
      phys: subMaxHit(nDef.maxHit.phys, bDef.maxHit.phys),
      fire: subMaxHit(nDef.maxHit.fire, bDef.maxHit.fire),
      cold: subMaxHit(nDef.maxHit.cold, bDef.maxHit.cold),
      lightning: subMaxHit(nDef.maxHit.lightning, bDef.maxHit.lightning),
      chaos: subMaxHit(nDef.maxHit.chaos, bDef.maxHit.chaos),
      min: subMaxHit(nDef.maxHit.min, bDef.maxHit.min),
    };

    const baseUnmodeledSet = new Set((baseRot.unmodeled || []).map((u) => u.text));
    const addedUnmodeled = (nextRot.unmodeled || [])
      .filter((u) => u.source === "gear" && u.label === normSlot && !baseUnmodeledSet.has(u.text))
      .map((u) => ({ label: u.label, text: u.text }));

    return {
      slot: normSlot,
      currentName,
      candidateName: resolved.name,
      dpsDelta,
      dpsPct,
      ehpDelta,
      ehpPct,
      maxHitDelta,
      lifeDelta: Math.round(nDef.totalLife - bDef.totalLife),
      esDelta: Math.round(nDef.totalEs - bDef.totalEs),
      armourDelta: Math.round(nDef.totalArmour - bDef.totalArmour),
      evasionDelta: Math.round(nDef.totalEvasion - bDef.totalEvasion),
      resistDeltas: {
        fire: nDef.effectiveResists.fire - bDef.effectiveResists.fire,
        cold: nDef.effectiveResists.cold - bDef.effectiveResists.cold,
        lightning: nDef.effectiveResists.lightning - bDef.effectiveResists.lightning,
        chaos: nDef.effectiveResists.chaos - bDef.effectiveResists.chaos,
      },
      unmodeled: addedUnmodeled,
    };
  }

  // =========================================================================
  // 5 & 6. Progressive-Disclosure Library Search & Drill-Down
  // =========================================================================
  function tokenizeQuery(q) {
    return String(q || "")
      .toLowerCase()
      .trim()
      .split(/\s+/)
      .filter(Boolean);
  }

  function normalizeTagsFilter(tags) {
    if (!tags) return [];
    if (Array.isArray(tags)) return tags.map((t) => String(t).toLowerCase().trim()).filter(Boolean);
    return String(tags)
      .split(",")
      .map((t) => t.toLowerCase().trim())
      .filter(Boolean);
  }

  function matchesAllTokens(haystack, tokens) {
    if (!tokens.length) return true;
    const low = String(haystack || "").toLowerCase();
    return tokens.every((t) => low.includes(t));
  }

  function getMechanicRegistry() {
    const st = ensureReady();
    return Array.isArray(st.evalMod?.MECHANIC_REGISTRY) ? st.evalMod.MECHANIC_REGISTRY : [];
  }

  function getMechanicDef(raw) {
    const k = normalizeMechanicFilter(raw);
    if (!k) return null;
    const reg = getMechanicRegistry();
    return reg.find((m) => m.id === k) || null;
  }

  function normalizeMechanicFilter(raw) {
    const k = String(raw || "").toLowerCase().trim().replace(/[\s-]+/g, "_");
    if (!k) return "";
    const reg = getMechanicRegistry();
    for (const def of reg) {
      if (def.id === k) return def.id;
      if (def.legacyKey && def.legacyKey.toLowerCase() === k) return def.id;
      if (Array.isArray(def.aliases)) {
        for (const a of def.aliases) {
          const normA = String(a).toLowerCase().trim().replace(/[\s-]+/g, "_");
          if (normA === k) return def.id;
        }
      }
    }
    const extraAliases = {
      combo_culmination: "combo",
      freeze_chill: "chill_freeze",
      crit_poe2: "crit",
      stun: "heavy_stun",
      charges_poe2: "power_charges",
    };
    return extraAliases[k] || k;
  }

  function getSupportsForMechanic(def) {
    const st = ensureReady();
    const SA = st.supportMod;
    if (!_registrySupportCache) _registrySupportCache = new Map();
    if (_registrySupportCache.has(def.id)) return _registrySupportCache.get(def.id);

    const out = [];
    const seen = new Set();
    const addName = (nm) => {
      const key = String(nm || "").toLowerCase();
      if (!key || seen.has(key)) return;
      seen.add(key);
      out.push(nm);
    };
    // 1. Preferred curated supports first (ordered best-first)
    for (const nm of def.preferredSupports || []) addName(nm);

    // 2. Auto-discover any additional matching supports from public/gems.json via preferredSupportTags & supportMatchPatterns
    const prefTags = (def.preferredSupportTags || []).map((t) => String(t).toLowerCase());
    const matchPats = def.supportMatchPatterns || [];
    for (const g of st.gems || []) {
      if (g[1] !== "Support") continue;
      const name = String(g[0] || "");
      const desc = String(g[4] || "");
      const meta = SA && SA.getMetaByName ? SA.getMetaByName(name) : null;
      const syn = (meta?.synergies || []).map((x) => String(x).toLowerCase());
      const tagHit = prefTags.length > 0 && prefTags.some((t) => syn.includes(t));
      const patHit = matchPats.some((rx) => rx.test(`${name} ${desc}`));
      if ((tagHit || patHit) && !(def.excludeRx && def.excludeRx.test(desc) && !def.matchRx.test(name))) {
        addName(name);
      }
    }
    _registrySupportCache.set(def.id, out);
    return out;
  }

  function classifySupportRoles(name, desc, meta, mechKey) {
    const roles = new Set();
    const e = meta?.effects || {};
    const syn = (meta?.synergies || []).map((x) => String(x).toLowerCase());
    const text = `${name} ${desc}`;
    const def = mechKey ? getMechanicDef(mechKey) : null;
    const normMech = def ? def.id : mechKey;

    if (normMech) {
      let matchesMech = false;
      if (def) {
        if ((def.preferredSupportTags || []).some((s) => syn.includes(String(s).toLowerCase()))) matchesMech = true;
        if (def.matchRx.test(text) && !(def.excludeRx && def.excludeRx.test(desc) && !def.matchRx.test(name))) {
          matchesMech = true;
        }
        if ((def.supportMatchPatterns || []).some((rx) => rx.test(text))) matchesMech = true;
      } else if (text.toLowerCase().includes(normMech) || syn.includes(normMech)) {
        matchesMech = true;
      }
      if (!matchesMech) return { matched: false, roles: [] };
    }

    // Structured effect checks first
    if ((!normMech || normMech === "impale") && (e.impaleChance > 0 || /^impale$|^impaling blade|^crystalline shards$/i.test(name))) {
      roles.add("enabler");
    }
    if ((!normMech || normMech === "impale") && (e.extraImpaleExtract > 0 || /^excision$/i.test(name))) {
      roles.add("spender");
      roles.add("scaler");
    }
    if ((!normMech || normMech === "daze") && (e.enablesDaze || e.dazeChance > 0 || e.dazeOnCrit)) roles.add("enabler");
    if ((!normMech || normMech === "blind") && (e.enablesBlind || e.blindChance > 0 || e.blindAura || /^blind\b/i.test(name))) roles.add("enabler");
    if ((!normMech || normMech === "blind") && (e.incBlindEffect > 0 || e.blindConditionalCritChance > 0 || /^blindside$|^blinding potency$/i.test(name))) {
      roles.add("scaler");
      if (/^blindside$/i.test(name)) roles.add("spender");
    }
    if ((!normMech || normMech === "armour_break") && e.enablesArmourBreak) roles.add("enabler");
    if ((!normMech || normMech === "armour_break") && (e.incBrokenArmourEffect > 0 || e.incArmourBreak > 0 || e.brokenArmourAppliesCold || e.brokenArmourAppliesLightning)) roles.add("scaler");
    if ((!normMech || normMech === "combo") && e.extraComboChance > 0) {
      roles.add("enabler");
      roles.add("scaler");
    }
    if ((!normMech || normMech === "combo") && (e.comboSpender || /^culmination|^combo finisher|^ailith's chimes$|^garukhan's resolve$/i.test(name))) {
      roles.add("spender");
      if (e.morePerCombo > 0) roles.add("scaler");
    }
    if ((!normMech || normMech === "shock") && (e.enablesShock || e.shockChance > 0)) roles.add("enabler");
    if ((!normMech || normMech === "shock") && e.incShockMag > 0) roles.add("scaler");
    if ((!normMech || normMech === "electrocute") && e.enablesElectrocute) roles.add("enabler");
    if ((!normMech || normMech === "electrocute") && (e.electrocuteBuildup > 0 || e.electrocuteDuration > 0)) roles.add("scaler");
    if ((!normMech || normMech === "pin") && e.enablesPin) roles.add("enabler");
    if ((!normMech || normMech === "pin") && (e.pinBuildup > 0 || e.pinDuration > 0 || e.pinPhysTaken > 0)) roles.add("scaler");
    if ((!normMech || normMech === "maim") && (e.enablesMaim || e.maimChance > 0)) roles.add("enabler");
    if ((!normMech || normMech === "exposure") && (e.enablesExposure || e.exposureFire > 0 || e.exposureCold > 0 || e.exposureLightning > 0)) roles.add("enabler");
    if ((!normMech || normMech === "exposure") && e.exposureEffect > 0) roles.add("scaler");
    if ((!normMech || normMech === "curse") && e.enablesCurse) roles.add("enabler");
    if ((!normMech || normMech === "curse") && e.curseEffect > 0) roles.add("scaler");
    if ((!normMech || normMech === "mark") && e.markEffect > 0) roles.add("scaler");
    if ((!normMech || normMech === "bleed") && (e.enablesBleed || e.bleedChance > 0)) roles.add("enabler");
    if ((!normMech || normMech === "poison") && (e.enablesPoison || e.poisonChance > 0)) roles.add("enabler");
    if ((!normMech || normMech === "crit") && (e.moreCritChance > 0 || e.incCritChance > 0)) {
      roles.add("enabler");
      roles.add("scaler");
    }
    if ((!normMech || normMech === "crit") && e.moreCritDamage > 0) roles.add("scaler");

    // Registry regex classification over clean description
    const cleanDesc = desc.replace(/cannot (?:extract impales?|blind|inflict [a-z]+)/gi, "");
    const cleanText = `${name} . ${cleanDesc}`;
    if (def) {
      if ((def.enablerPatterns || []).some((rx) => rx.test(cleanText)) && !e.cannotBlind && !e.extraImpaleExtract) roles.add("enabler");
      if ((def.spenderPatterns || []).some((rx) => rx.test(cleanText)) && !e.cannotExtractImpale) roles.add("spender");
      if ((def.payoffPatterns || []).some((rx) => rx.test(cleanText)) && !e.cannotExtractImpale) roles.add("scaler");
    } else {
      if (/\bchance to\b|\binflict\b|\bgain\b[^.;]*\bon hit/i.test(cleanDesc)) roles.add("enabler");
      if (/\bconsum(?:e|ing|ed)\b|\bexpend\b|\bextract/i.test(cleanDesc)) roles.add("spender");
      if (/\bmore\b|\bincreased\b|\bmagnitude\b|\beffect\b|\bduration\b/i.test(cleanDesc)) roles.add("scaler");
    }

    if (roles.size === 0 && normMech) roles.add("scaler");
    return { matched: true, roles: [...roles] };
  }

  function classifyPassiveRoles(name, stats, mechKey) {
    const statsText = (stats || []).join(" ; ");
    const fullText = `${name} ; ${statsText}`;
    const def = mechKey ? getMechanicDef(mechKey) : null;
    const normMech = def ? def.id : mechKey;
    if (normMech) {
      if (def) {
        if (!def.matchRx.test(fullText)) return { matched: false, roles: [] };
        if (def.excludeRx && def.excludeRx.test(statsText) && !def.matchRx.test(name)) {
          return { matched: false, roles: [] };
        }
        if (stats.length === 1 && def.excludeRx && def.excludeRx.test(stats[0])) {
          return { matched: false, roles: [] };
        }
      } else if (!fullText.toLowerCase().includes(normMech)) {
        return { matched: false, roles: [] };
      }
    }

    const roles = new Set();
    const lines = stats && stats.length ? stats : [name];
    if (def) {
      for (const line of lines) {
        if ((def.enablerPatterns || []).some((rx) => rx.test(line))) roles.add("enabler");
        if ((def.spenderPatterns || []).some((rx) => rx.test(line))) roles.add("spender");
        if ((def.payoffPatterns || []).some((rx) => rx.test(line))) roles.add("scaler");
      }
    } else {
      for (const line of lines) {
        if (/\bchance to\b|\bon hit\b|\bin your presence are\b|\bbuild an additional\b|\bgain \d+ rage/i.test(line)) {
          roles.add("enabler");
        }
        if (/\bconsum(?:e|ing|ed)\b|\bextracted\b|\bexpend/i.test(line)) {
          roles.add("spender");
        }
        if (/\bincreased\b|\bmore\b|\bmagnitude\b|\beffect\b|\bagainst\b/i.test(line)) {
          roles.add("scaler");
        }
      }
    }
    if (roles.size === 0 && normMech) roles.add("scaler");
    return { matched: true, roles: [...roles] };
  }

  function computeHopDistances(build, maxHops) {
    const st = ensureReady();
    const nodes = st.nodes;
    const active = new Set(build?.ids || []);
    const roots = getBuildRoots(build);
    const paths = rules.allocationPaths(build, nodes, roots, "shared", true, null, maxHops);
    const dists = new Map();
    for (const [id, path] of paths) dists.set(id, path.length);
    return { dists, active };
  }

  function isTriggeredVariant(gem) {
    return gem.skillTypes?.some(t => t === "InbuiltTrigger" || t === "Triggered");
  }

  function getGemCurveMaps() {
    const st = ensureReady();
    if (_activeCurveMap && _supportCurveMap) {
      return { active: _activeCurveMap, support: _supportCurveMap };
    }
    _activeCurveMap = new Map();
    _supportCurveMap = new Map();
    for (const c of st.gemCurves || []) {
      if (!c || typeof c !== "object") continue;
      const target = c.gemType === "support" ? _supportCurveMap : _activeCurveMap;
      const keys = [c.name, c.id, c.grantedEffectId].filter(Boolean);
      if (c.id?.startsWith("PlayerDefault") && c.skillTypes?.includes("DualWieldOnly"))
        keys.push("dual:"+c.name);
      for (const k of keys) {
        const low = String(k).trim().toLowerCase();
        const prior = target.get(low);
        if (low && (!prior || (isTriggeredVariant(prior) && !isTriggeredVariant(c)))) target.set(low, c);
      }
    }
    return { active: _activeCurveMap, support: _supportCurveMap };
  }

  function getUniqueComputedCatalog() {
    const st = ensureReady();
    if (_uniqueComputedCache) return _uniqueComputedCache;
    const BE = st.evalMod;
    _uniqueComputedCache = (st.items || []).map((u) => ({
      u,
      c: BE.computeUniqueStats(u, { bases: st.bases }),
    }));
    return _uniqueComputedCache;
  }

  function normalizeRuneSlotFilter(slotFilter) {
    const s = String(slotFilter || "").toLowerCase().trim().replace(/[\s-]+/g, "_");
    if (!s) return null;
    const map = Object.assign(Object.create(null), {
      armour: ["armour", "body_armour", "helmet", "gloves", "boots"],
      armor: ["armour", "body_armour", "helmet", "gloves", "boots"],
      body: ["body_armour", "armour"],
      chest: ["body_armour", "armour"],
      bodyarmour: ["body_armour", "armour"],
      body_armor: ["body_armour", "armour"],
      body_armour: ["body_armour", "armour"],
      helm: ["helmet", "armour"],
      helmet: ["helmet", "armour"],
      gloves: ["gloves", "armour"],
      boots: ["boots", "armour"],
      weapon: [
        "weapon",
        "one_hand_mace",
        "two_hand_mace",
        "one_hand_sword",
        "two_hand_sword",
        "sword",
        "dagger",
        "bow",
        "crossbow",
        "quarterstaff",
        "spear",
        "talisman",
      ],
      weapon_i: [
        "weapon",
        "one_hand_mace",
        "two_hand_mace",
        "one_hand_sword",
        "two_hand_sword",
        "sword",
        "dagger",
        "bow",
        "crossbow",
        "quarterstaff",
        "spear",
        "talisman",
      ],
      "1h": ["weapon", "one_hand_mace", "one_hand_sword", "sword", "dagger", "spear"],
      "2h": ["weapon", "two_hand_mace", "two_hand_sword", "quarterstaff", "bow", "crossbow", "talisman"],
      mace: ["weapon", "one_hand_mace", "two_hand_mace"],
      sword: ["weapon", "sword", "one_hand_sword", "two_hand_sword"],
      shield: ["buckler", "crest_shield", "targe", "tower_shield", "armour"],
      offhand: ["buckler", "crest_shield", "targe", "tower_shield", "focus", "armour"],
      offhand_i: ["buckler", "crest_shield", "targe", "tower_shield", "focus", "armour"],
      caster: ["caster", "wand", "staff", "sceptre"],
      wand: ["wand", "caster"],
      staff: ["staff", "caster"],
      sceptre: ["sceptre", "caster"],
    });
    return Object.hasOwn(map, s) ? map[s] : [s];
  }

  function normalizeAffixSlotFilter(slotFilter) {
    const s = String(slotFilter || "").toLowerCase().trim().replace(/[\s-]+/g, "_");
    if (!s) return null;
    const map = Object.assign(Object.create(null), {
      helm: ["helmet"],
      body: ["body_armour"],
      chest: ["body_armour"],
      bodyarmour: ["body_armour"],
      body_armor: ["body_armour"],
      weapon: ["one_hand_weapon", "two_hand_weapon", "talisman", "bow", "staff", "wand"],
      weapon_i: ["one_hand_weapon", "two_hand_weapon", "talisman", "bow", "staff", "wand"],
      "1h": ["one_hand_weapon"],
      "2h": ["two_hand_weapon"],
      mace: ["one_hand_weapon", "two_hand_weapon"],
      sword: ["one_hand_weapon", "two_hand_weapon"],
      dagger: ["one_hand_weapon"],
      ring_i: ["ring"],
      ring_ii: ["ring"],
      offhand: ["shield", "focus", "quiver"],
      offhand_i: ["shield", "focus", "quiver"],
    });
    return Object.hasOwn(map, s) ? map[s] : [s];
  }

  function formatAffixRange(range) {
    if (!Array.isArray(range)) return "";
    if (Array.isArray(range[0]) && Array.isArray(range[1])) {
      return `(${range[0][0]}-${range[0][1]}) to (${range[1][0]}-${range[1][1]})`;
    }
    return range[0] === range[1] ? `${range[0]}` : `${range[0]}-${range[1]}`;
  }

  function searchLibrary(opts = {}) {
    const st = ensureReady();
    const BE = st.evalMod;
    const SA = st.supportMod;
    const kind = String(opts.kind || "uniques").toLowerCase();
    const tokens = tokenizeQuery(opts.query);
    const tagFilter = normalizeTagsFilter(opts.tags);
    const slotFilter = String(opts.slot || "").toLowerCase().trim();
    const tierFilter = String(opts.tier || "").toLowerCase().trim();
    const mechFilter = normalizeMechanicFilter(opts.mechanic);
    const roleFilter = String(opts.role || "").toLowerCase().trim();
    const limit = Math.max(1, Math.min(30, Math.round(Number(opts.limit) || 10)));
    const offset = Math.max(0, Math.round(Number(opts.offset) || 0));
    const build = opts.build || null;
    const cls = opts.cls || build?.cls || "";
    const maxHops =
      opts.maxHops != null && Number.isFinite(Number(opts.maxHops)) && Number(opts.maxHops) > 0
        ? Math.max(1, Math.min(20, Math.round(Number(opts.maxHops))))
        : null;

    let matched = [];

    if (kind === "interactions") {
      if (opts.chains === true) {
        return findInteractionChains(opts.from || opts.query, opts);
      }
      return searchInteractions(opts);
    }

    if (kind === "passives") {
      const hopInfo = build && maxHops != null ? computeHopDistances(build, maxHops) : null;
      for (const n of st.nodeList || []) {
        if (n.k === "start" || (build && n.vr && !rules.variantVisible(n, build, st.nodes))) continue;
        let hops = null;
        if (hopInfo) {
          if (hopInfo.active.has(n.id)) continue;
          const d = hopInfo.dists.get(n.id);
          if (d == null || d < 1 || d > maxHops) continue;
          hops = d;
        }
        const data = rules.passiveDisplay(n,build || {cls});
        const name = data[0] || "";
        const stats = Array.isArray(data[1]) ? data[1] : [];
        if (slotFilter && n.k !== slotFilter) continue;
        const hay = `${n.d[0]} ${name} ${n.k} ${n.a || ""} ${stats.join(" ")}`;
        if (!matchesAllTokens(hay, tokens)) continue;
        if (tagFilter.length && !matchesAllTokens(hay, tagFilter)) continue;

        let roles = null;
        if (mechFilter || roleFilter) {
          const clsRes = classifyPassiveRoles(name, stats, mechFilter);
          if (!clsRes.matched) continue;
          if (roleFilter && !clsRes.roles.includes(roleFilter)) continue;
          roles = clsRes.roles;
        }

        const entry = {
          id: n.id,
          name,
          kind: n.k,
          asc: n.a || "",
          summary: stats.slice(0, n.effects ? undefined : 2).join(" · ") || name,
        };
        if (hops != null) entry.hops = hops;
        if (roles && roles.length) entry.roles = roles;
        matched.push(entry);
      }
      const kindRank = { key: 0, big: 1, socket: 2, small: 3 };
      if (hopInfo) {
        matched.sort(
          (a, b) =>
            a.hops - b.hops ||
            (kindRank[a.kind] ?? 4) - (kindRank[b.kind] ?? 4) ||
            a.name.localeCompare(b.name),
        );
      } else {
        matched.sort(
          (a, b) => (kindRank[a.kind] ?? 4) - (kindRank[b.kind] ?? 4) || a.name.localeCompare(b.name),
        );
      }
    } else if (kind === "supports") {
      const supports = st.gems.filter((g) => g[1] === "Support");
      for (const g of supports) {
        const meta = SA && SA.getMetaByName ? SA.getMetaByName(g[0]) : null;
        const tags = String(g[2] || "");
        const tierNum = Number(g[3]) || 0;
        const desc = String(g[4] || "");
        if (tierFilter && String(tierNum) !== tierFilter) continue;
        const hay = `${g[0]} ${tags} ${desc} ${(meta?.synergies || []).join(" ")}`;
        if (!matchesAllTokens(hay, tokens)) continue;
        if (tagFilter.length && !matchesAllTokens(`${tags} ${(meta?.synergies || []).join(" ")}`, tagFilter)) continue;

        let roles = null;
        if (mechFilter || roleFilter) {
          const clsRes = classifySupportRoles(g[0], desc, meta, mechFilter);
          if (!clsRes.matched) continue;
          if (roleFilter && !clsRes.roles.includes(roleFilter)) continue;
          roles = clsRes.roles;
        }

        const shortDesc = desc.length > 120 ? desc.slice(0, 117) + "..." : desc;
        const entry = {
          name: g[0],
          tags: tags ? tags.split(/,\s*/).filter(Boolean) : [],
          tier: tierNum,
          summary: shortDesc,
        };
        if (roles && roles.length) entry.roles = roles;
        matched.push(entry);
      }
      matched.sort((a, b) => a.name.localeCompare(b.name));
    } else if (kind === "affixes") {
      const wantedSlots = normalizeAffixSlotFilter(slotFilter);
      for (const a of st.affixes || []) {
        const slots = Array.isArray(a.slots) ? a.slots : [];
        if (wantedSlots && !slots.some((sl) => wantedSlots.includes(String(sl).toLowerCase()))) {
          continue;
        }
        if (
          tierFilter &&
          String(a.affixType || "").toLowerCase() !== tierFilter &&
          !(a.tiers && tierFilter in a.tiers)
        ) {
          continue;
        }
        const hay = `${a.id} ${a.name} ${a.affixType} ${slots.join(" ")} ${(a.tags || []).join(" ")} ${a.statTemplate || ""} ${a.notes || ""}`;
        if (!matchesAllTokens(hay, tokens)) continue;
        if (tagFilter.length && !matchesAllTokens(`${(a.tags || []).join(" ")} ${a.affixType} ${slots.join(" ")}`, tagFilter)) {
          continue;
        }
        if (mechFilter) {
          const mTokens = [mechFilter, mechFilter.replace(/_/g, " ")];
          const lowHay = hay.toLowerCase();
          if (!mTokens.some((t) => lowHay.includes(t))) continue;
        }
        const endStr = formatAffixRange(a.tiers?.endgame?.range || a.endgame?.range);
        const midStr = formatAffixRange(a.tiers?.mid?.range || a.mid?.range);
        const tierCount = Array.isArray(a.tiers?.list) ? a.tiers.list.length : 0;
        matched.push({
          id: a.id,
          name: a.name,
          affixType: a.affixType,
          source: a.source || "item",
          slots,
          tags: a.tags || [],
          statTemplate: a.statTemplate,
          tierCount,
          mid: midStr,
          endgame: endStr,
          summary: `${a.statTemplate} [mid ${midStr} | endgame ${endStr}${tierCount ? ` | ${tierCount} tiers` : ""}]`,
        });
      }
      matched.sort((a, b) => a.name.localeCompare(b.name));
    } else if (kind === "tags") {
      const catOrSlot = slotFilter.replace(/[\s-]+/g, "_");
      const tierCat = tierFilter.replace(/[\s-]+/g, "_");
      const slotModTags =
        catOrSlot && st.tagsBySlot && Object.hasOwn(st.tagsBySlot, catOrSlot)
          ? new Set(st.tagsBySlot[catOrSlot].map((x) => String(x).toLowerCase()))
          : null;
      const queryLow = String(opts.query || "").trim().toLowerCase();
      for (const t of st.tags || []) {
        const cat = String(t.category || "").toLowerCase();
        if (catOrSlot) {
          if (slotModTags) {
            if (!slotModTags.has(String(t.id || "").toLowerCase())) continue;
          } else if (cat !== catOrSlot) {
            continue;
          }
        }
        if (tierCat && cat !== tierCat) continue;
        const hay = `${t.id} ${t.label || ""} ${cat} ${(t.sources || []).join(" ")} ${t.description || ""} ${(t.scalesWith || []).join(" ")}`;
        if (!matchesAllTokens(hay, tokens)) continue;
        if (tagFilter.length && !matchesAllTokens(hay, tagFilter)) continue;
        if (mechFilter) {
          const lowHay = hay.toLowerCase();
          if (!lowHay.includes(mechFilter) && !lowHay.includes(mechFilter.replace(/_/g, " "))) {
            continue;
          }
        }
        const totalRefs =
          (t.gemCount || 0) + (t.supportCount || 0) + (t.passiveCount || 0) + (t.affixCount || 0);
        const exact =
          queryLow &&
          (String(t.id || "").toLowerCase() === queryLow ||
            String(t.label || "").toLowerCase() === queryLow);
        matched.push({
          id: t.id,
          label: t.label,
          category: t.category,
          gemCount: t.gemCount || 0,
          supportCount: t.supportCount || 0,
          passiveCount: t.passiveCount || 0,
          affixCount: t.affixCount || 0,
          summary: `${t.description || t.label} (${t.gemCount || 0} gems · ${t.supportCount || 0} sup · ${t.passiveCount || 0} passives · ${t.affixCount || 0} affixes)`,
          _score: (exact ? 1e6 : 0) + totalRefs,
        });
      }
      matched.sort((a, b) => b._score - a._score || a.id.localeCompare(b.id));
      for (const m of matched) delete m._score;
    } else if (kind === "runes") {
      const wantedSlots = normalizeRuneSlotFilter(slotFilter);
      const normTier = tierFilter.replace(/[\s-]+/g, "_");
      const queryLow = String(opts.query || "").trim().toLowerCase();
      for (const r of st.runes || []) {
        const bySlot = r.bySlot && typeof r.bySlot === "object" ? r.bySlot : {};
        const slotKeys = Object.keys(bySlot);
        if (wantedSlots && !slotKeys.some((sk) => wantedSlots.includes(String(sk).toLowerCase()))) {
          continue;
        }
        const rKind = String(r.kind || "").toLowerCase();
        const rTier = String(r.tier || "").toLowerCase();
        if (normTier && rKind !== normTier && rTier !== normTier) continue;
        const slotText = slotKeys
          .map((sk) => {
            const entry = bySlot[sk] || {};
            return `${sk} ${(entry.stats || []).join(" ")} ${(entry.bonded || []).join(" ")}`;
          })
          .join(" ");
        const hay = `${r.id} ${r.name} ${rKind} ${rKind.replace(/_/g, " ")} ${rTier} ${(r.tags || []).join(" ")} ${slotText}`;
        if (!matchesAllTokens(hay, tokens)) continue;
        if (tagFilter.length && !matchesAllTokens(`${(r.tags || []).join(" ")} ${rKind} ${rTier} ${slotKeys.join(" ")}`, tagFilter)) {
          continue;
        }
        if (mechFilter) {
          const lowHay = hay.toLowerCase();
          if (!lowHay.includes(mechFilter) && !lowHay.includes(mechFilter.replace(/_/g, " "))) {
            continue;
          }
        }
        const displaySlots = wantedSlots
          ? slotKeys.filter((sk) => wantedSlots.includes(String(sk).toLowerCase()))
          : slotKeys;
        const previewSlots = (displaySlots.length ? displaySlots : slotKeys).slice(0, 3);
        const slotSummaries = previewSlots
          .map((sk) => `${sk}: ${(bySlot[sk]?.stats || []).slice(0, 2).join(", ")}`)
          .filter(Boolean);
        const exact =
          queryLow &&
          (String(r.id || "").toLowerCase() === queryLow ||
            String(r.name || "").toLowerCase() === queryLow);
        matched.push({
          id: r.id,
          name: r.name,
          kind: r.kind,
          tier: r.tier || "",
          reqLevel: r.reqLevel || 0,
          slots: slotKeys,
          tags: r.tags || [],
          summary: slotSummaries.join(" | "),
          _exact: exact ? 1 : 0,
        });
      }
      matched.sort((a, b) => b._exact - a._exact || b.reqLevel - a.reqLevel || a.name.localeCompare(b.name));
      for (const m of matched) delete m._exact;
    } else if (kind === "mechanics") {
      for (const m of st.mechanics || []) {
        if (
          slotFilter &&
          String(m.category || "").toLowerCase() !== slotFilter
        ) {
          continue;
        }
        if (
          tierFilter &&
          String(m.category || "").toLowerCase() !== tierFilter
        ) {
          continue;
        }
        const hay = `${m.id} ${m.name} ${m.category || ""} ${(m.tags || []).join(" ")} ${m.summary || ""} ${m.poe2Differences || ""} ${(m.synergies || []).join(" ")}`;
        if (!matchesAllTokens(hay, tokens)) continue;
        if (tagFilter.length && !matchesAllTokens(`${m.category || ""} ${(m.tags || []).join(" ")}`, tagFilter)) {
          continue;
        }
        if (mechFilter) {
          const def = getMechanicDef(mechFilter);
          const lowHay = `${m.id} ${(m.tags || []).join(" ")} ${m.name}`.toLowerCase();
          const tokensToTry = [
            mechFilter,
            mechFilter.replace(/_/g, " "),
            ...(def?.aliases || []).map((a) => String(a).toLowerCase()),
            ...(def?.preferredSupportTags || []).map((t) => String(t).toLowerCase()),
          ];
          if (!tokensToTry.some((t) => t && lowHay.includes(t))) {
            continue;
          }
        }
        matched.push({
          id: m.id,
          name: m.name,
          category: m.category || "",
          tags: m.tags || [],
          summary: m.summary || "",
        });
      }
      matched.sort((a, b) => a.name.localeCompare(b.name));
    } else if (kind === "gems") {
      const actives = st.gems.filter((g) => g[1] !== "Support");
      for (const g of actives) {
        const category = String(g[1] || "");
        const tags = String(g[2] || "");
        const tierNum = Number(g[3]) || 0;
        const desc = String(g[4] || "");
        if (slotFilter && category.toLowerCase() !== slotFilter) continue;
        if (tierFilter && String(tierNum) !== tierFilter) continue;
        const hay = `${g[0]} ${category} ${tags} ${desc}`;
        if (!matchesAllTokens(hay, tokens)) continue;
        if (tagFilter.length && !matchesAllTokens(`${category} ${tags}`, tagFilter)) continue;
        const shortDesc = desc.length > 120 ? desc.slice(0, 117) + "..." : desc;
        const curve = getGemCurve(g[0],"active");
        const socketRules = SA?.getMetaSocketRule(curve);
        matched.push({
          name: g[0],
          ...(socketRules && {socketRules}),
          ...(curve?.gloryCost && {gloryCost:curve.gloryCost}),
          category,
          tags: tags ? tags.split(/,\s*/).filter(Boolean) : [],
          tier: tierNum,
          summary: shortDesc,
        });
      }
      matched.sort((a, b) => a.name.localeCompare(b.name));
    } else if (kind === "bases") {
      for (const [name, b] of Object.entries(st.bases || {})) {
        const tierInfo = BE.classifyLevelTier(b.reqLevel || 1);
        if (slotFilter && !String(b.itemClass || "").toLowerCase().includes(slotFilter)) continue;
        if (tierFilter && tierInfo.tier !== tierFilter) continue;
        const parts = [];
        if (b.armour) parts.push(`Arm ${b.armour}`);
        if (b.evasion) parts.push(`Eva ${b.evasion}`);
        if (b.energyShield) parts.push(`ES ${b.energyShield}`);
        if (b.ward) parts.push(`Ward ${b.ward}`);
        if (b.block) parts.push(`Blk ${b.block}%`);
        if (b.physMin != null) parts.push(`Phys ${b.physMin}-${b.physMax} @ ${b.aps} APS`);
        if (b.spirit) parts.push(`Spirit ${b.spirit}`);
        const hay = `${name} ${b.itemClass || ""} ${parts.join(" ")}`;
        if (!matchesAllTokens(hay, tokens)) continue;
        if (tagFilter.length && !matchesAllTokens(hay, tagFilter)) continue;
        matched.push({
          name,
          itemClass: b.itemClass || "",
          reqLevel: b.reqLevel || 1,
          tier: tierInfo.tier,
          summary: parts.join(" · ") || b.itemClass || name,
        });
      }
      matched.sort((a, b) => b.reqLevel - a.reqLevel || a.name.localeCompare(b.name));
    } else {
      // uniques (uses cached computed stats per init())
      for (const { c } of getUniqueComputedCatalog()) {
        if (
          slotFilter &&
          !String(c.slot || "").toLowerCase().includes(slotFilter) &&
          !String(c.itemClass || "").toLowerCase().includes(slotFilter)
        ) {
          continue;
        }
        if (tierFilter && c.tier !== tierFilter) continue;
        const hay = `${c.name} ${c.slot} ${c.baseName} ${c.itemClass} ${c.cleanMods.join(" ")}`;
        if (!matchesAllTokens(hay, tokens)) continue;
        if (tagFilter.length && !matchesAllTokens(hay, tagFilter)) continue;
        const statHint = c.statRows
          .slice(0, 2)
          .map((r) => `${r.label}: ${r.value}`)
          .join(" · ");
        matched.push({
          name: c.name,
          slot: c.slot,
          base: c.baseName,
          itemClass: c.itemClass,
          reqLevel: c.reqLevel,
          tier: c.tier,
          powerScore: c.powerScore,
          summary: statHint || c.cleanMods.slice(0, 2).join(" · "),
        });
      }
      matched.sort((a, b) => b.powerScore - a.powerScore || a.name.localeCompare(b.name));
    }

    return {
      kind,
      total: matched.length,
      offset,
      limit,
      items: matched.slice(offset, offset + limit),
    };
  }

  function getLibraryItem(kind, idOrName, opts = {}) {
    const st = ensureReady();
    const BE = st.evalMod;
    const SA = st.supportMod;
    const k = String(kind || "").toLowerCase();
    const keyStr = String(idOrName ?? "").trim();
    const keyLow = keyStr.toLowerCase();
    if (!keyStr) return null;

    if (k === "passives" || k === "passive") {
      const asNum = Number(idOrName);
      if (Number.isInteger(asNum) && st.nodes[asNum]) {
        return getNodeInfo(asNum, opts.cls, opts.build);
      }
      for (const n of st.nodeList || []) {
        const data = rules.passiveData(n,opts.build || {cls:opts.cls});
        if ([n.d[0],data[0]].some(name=>name.toLowerCase() === keyLow)) {
          return getNodeInfo(n.id, opts.cls, opts.build);
        }
      }
      return null;
    }

    if (k === "supports" || k === "support") {
      const g = st.gems.find((x) => x[1] === "Support" && String(x[0]).toLowerCase() === keyLow);
      const curve = getGemCurveMaps().support.get(keyLow) || null;
      if (!g && !curve) return null;
      const name = g ? g[0] : curve.name;
      const meta = SA && SA.getMetaByName ? SA.getMetaByName(name) : null;
      const base = {
        name,
        category: "Support",
        tags: g
          ? String(g[2] || "").split(/,\s*/).filter(Boolean)
          : Array.isArray(curve?.tags)
            ? curve.tags
            : [],
        tier: g ? Number(g[3]) || 0 : Number(curve?.tier) || 0,
        description: (g && g[4]) || curve?.description || "",
        effects: meta?.effects || {},
        synergies: meta?.synergies || [],
        conflicts: meta?.conflicts || [],
        downsides: meta?.downsides || [],
      };
      if (curve) {
        if (curve.id) base.id = curve.id;
        if (curve.grantedEffectId) base.grantedEffectId = curve.grantedEffectId;
        if (curve.color) base.color = curve.color;
        if (curve.gemFamily) base.gemFamily = curve.gemFamily;
        if (curve.isLineage != null) base.isLineage = !!curve.isLineage;
        if (curve.costMultiplier != null) base.costMultiplier = curve.costMultiplier;
        if (curve.reservationMultiplier != null) base.reservationMultiplier = curve.reservationMultiplier;
        if (curve.manaCost != null) base.manaCost = curve.manaCost;
        base.spiritCost = curve.spiritCost ?? 0;
        base.cooldown = curve.cooldown ?? 0;
        if (curve.castTime != null) base.castTime = curve.castTime;
        if (curve.baseCrit != null) base.baseCrit = curve.baseCrit;
        if (curve.damageEffectiveness != null) base.damageEffectiveness = curve.damageEffectiveness;
        if (Array.isArray(curve.weaponTypes)) base.weaponTypes = curve.weaponTypes;
        base.requireSkillTypes = Array.isArray(curve.requireSkillTypes) ? curve.requireSkillTypes : [];
        base.excludeSkillTypes = Array.isArray(curve.excludeSkillTypes) ? curve.excludeSkillTypes : [];
        if (Array.isArray(curve.addSkillTypes)) base.addSkillTypes = curve.addSkillTypes;
        if (curve.levels) base.levels = curve.levels;
        base.statLines = Array.isArray(curve.statLines) ? curve.statLines : [];
      }
      return base;
    }

    if (k === "gems" || k === "gem") {
      const g = st.gems.find((x) => x[1] !== "Support" && String(x[0]).toLowerCase() === keyLow);
      const curve = getGemCurveMaps().active.get(keyLow) || null;
      if (!g && !curve) return null;
      const base = {
        name: g ? g[0] : curve.name,
        category: (g && g[1]) || curve?.skillClass || "",
        tags: g
          ? String(g[2] || "").split(/,\s*/).filter(Boolean)
          : Array.isArray(curve?.tags)
            ? curve.tags
            : [],
        tier: g ? Number(g[3]) || 0 : Number(curve?.tier) || 0,
        description: (g && g[4]) || "",
      };
      if (curve) {
        if (curve.id) base.id = curve.id;
        if (curve.grantedEffectId) base.grantedEffectId = curve.grantedEffectId;
        if (curve.skillClass) base.skillClass = curve.skillClass;
        if (curve.glory) Object.assign(base,{glory:curve.glory,gloryCost:curve.gloryCost ?? null});
        if (curve.additionalGrantedEffects) base.additionalGrantedEffects = curve.additionalGrantedEffects;
        const socketRules = SA?.getMetaSocketRule(curve);
        if (socketRules) base.socketRules = socketRules;
        if (curve.color) base.color = curve.color;
        if (Array.isArray(curve.skillTypes)) base.skillTypes = curve.skillTypes;
        if (Array.isArray(curve.weaponTypes)) base.weaponTypes = curve.weaponTypes;
        if (curve.levels && typeof curve.levels === "object") {
          base.levels = curve.levels;
          const lv20 = curve.levels["20"];
          const lv1 = curve.levels["1"];
          const sampleCost = lv20?.manaCost ?? lv1?.manaCost;
          if (sampleCost != null) base.manaCost = sampleCost;
        }
        base.spiritCost = curve.spiritCost ?? 0;
        if (curve.costMultiplier != null) base.costMultiplier = curve.costMultiplier;
        base.cooldown = curve.cooldown ?? 0;
        if (curve.castTime != null) base.castTime = curve.castTime;
        if (curve.attackSpeedMult != null) base.attackSpeedMult = curve.attackSpeedMult;
        if (curve.baseCrit !== undefined) base.baseCrit = curve.baseCrit;
        if (curve.damageEffectiveness !== undefined) base.damageEffectiveness = curve.damageEffectiveness;
        if (Array.isArray(curve.statSets)) base.statSets = curve.statSets;
        if (Array.isArray(curve.constantStats)) base.constantStats = curve.constantStats;
        if (Array.isArray(curve.qualityStats)) base.qualityStats = curve.qualityStats;
        if (Array.isArray(curve.statLines)) {
          base.statLines = curve.statLines;
        } else if (Array.isArray(curve.constantStats)) {
          base.statLines = curve.constantStats;
        }
      }
      return base;
    }

    if (k === "bases" || k === "base") {
      const entry = BE.lookupBase(keyStr, st.bases);
      if (!entry) return null;
      const exactKey =
        Object.keys(st.bases).find((bk) => bk.toLowerCase() === keyLow) || keyStr;
      return {
        name: exactKey,
        ...entry,
        ...BE.classifyLevelTier(entry.reqLevel || 1),
      };
    }

    if (k === "uniques" || k === "unique") {
      const u = st.items.find((x) => String(x[0] || "").toLowerCase() === keyLow);
      if (!u) return null;
      const computed = BE.computeUniqueStats(u, { bases: st.bases, buildLevel: opts.buildLevel });
      return {
        ...computed,
        rawText: BE.formatUniqueAsItemText(u, { bases: st.bases, buildLevel: opts.buildLevel }),
      };
    }

    if (k === "affixes" || k === "affix") {
      const found = (st.affixes || []).find(
        (a) =>
          String(a.id || "").toLowerCase() === keyLow ||
          String(a.name || "").toLowerCase() === keyLow,
      );
      if (!found) return null;
      const mid = found.tiers?.mid || found.mid || null;
      const endgame = found.tiers?.endgame || found.endgame || null;
      const list = Array.isArray(found.tiers?.list) ? found.tiers.list : [];
      return {
        ...found,
        mid,
        endgame,
        tiers: {
          mid,
          endgame,
          list,
        },
      };
    }

    if (k === "tags" || k === "tag") {
      const normKey = keyLow.replace(/[\s-]+/g, "_");
      const found = (st.tags || []).find(
        (t) =>
          String(t.id || "").toLowerCase() === keyLow ||
          String(t.id || "").toLowerCase() === normKey ||
          String(t.label || "").toLowerCase() === keyLow,
      );
      return found ? { ...found } : null;
    }

    if (k === "runes" || k === "rune") {
      const normKey = keyLow.replace(/[\s-]+/g, "_");
      const found = (st.runes || []).find(
        (r) =>
          String(r.id || "").toLowerCase() === keyLow ||
          String(r.id || "").toLowerCase() === normKey ||
          String(r.name || "").toLowerCase() === keyLow,
      );
      return found ? { ...found } : null;
    }

    if (k === "interactions" || k === "interaction") {
      return st.interactionsMod
        ? st.interactionsMod.getInteractionDetail(st.interactions, keyStr)
        : null;
    }

    if (k === "mechanics" || k === "mechanic") {
      const normKey = normalizeMechanicFilter(keyStr);
      const found =
        (st.mechanics || []).find(
          (m) =>
            String(m.id || "").toLowerCase() === keyLow ||
            String(m.name || "").toLowerCase() === keyLow,
        ) ||
        (st.mechanics || []).find(
          (m) =>
            String(m.id || "").toLowerCase() === normKey ||
            (Array.isArray(m.tags) && m.tags.some((t) => String(t).toLowerCase() === normKey)),
        );
      return found ? { ...found } : null;
    }

    return null;
  }

  // =========================================================================
  // 7. parsePobXml(xmlString) — Pure JS Node + Browser PoB 2 XML parser
  // =========================================================================
  // A single pass over PoB's XML subset. Consume every byte, including the
  // gaps between tags, so an incomplete save cannot become a valid snapshot.
  function pobDocument(xml, headerOnly = false) {
    const invalidChar = /[^\x09\x0a\x0d\x20-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/u;
    const invalid = () => { throw Error("Incomplete or malformed PoB XML."); };
    if (invalidChar.test(xml)) invalid();
    const entities = {amp:"&", lt:"<", gt:">", apos:"'", quot:'"'};
    const decode = text => text.replace(/&(?:(amp|lt|gt|apos|quot|#\d+|#x[\da-fA-F]+);)?/g, (_, key) => {
      if (!key) invalid();
      if (key[0] !== "#") return entities[key];
      const point = key[1] === "x" ? parseInt(key.slice(2),16) : Number(key.slice(1));
      const char = String.fromCodePoint(point);
      if (invalidChar.test(char)) invalid();
      return char;
    });
    const token = /<!--(?:(?!--)[\s\S])*-->|<\?[^?]*\?>|<!\[CDATA\[([\s\S]*?)\]\]>|([^<]+)|<\/([\w:.-]+)\s*>|<([A-Za-z_:][\w:.-]*)/y;
    const attribute = /\s+([A-Za-z_:][\w:.-]*)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/y;
    const end = /\s*(\/?)>/y;
    const doc = {children:[]}, stack = [doc];
    while (token.lastIndex < xml.length) {
      const parent = stack.at(-1);
      const match = token.exec(xml);
      if (!match) invalid();
      const [, cdata, text, close, tag] = match;
      if (close) {
        if (parent.tag !== close) invalid();
        stack.pop();
      } else if (tag) {
        const attrs = Object.create(null);
        attribute.lastIndex = token.lastIndex;
        let pair;
        while ((pair = attribute.exec(xml))) {
          if (Object.hasOwn(attrs,pair[1])) invalid();
          attrs[pair[1]] = decode(pair[2] ?? pair[3]);
          token.lastIndex = attribute.lastIndex;
        }
        end.lastIndex = token.lastIndex;
        const tail = end.exec(xml);
        if (!tail) invalid();
        token.lastIndex = end.lastIndex;
        const node = {tag, attrs, children:[], text:""};
        if (parent === doc && (doc.children.length || !/^PathOfBuilding2?$/.test(tag))) invalid();
        parent.children.push(node);
        // Folder listings read only the first 8 KiB, often mid-PlayerStat.
        if (headerOnly && tag === "Build" && parent === doc.children[0]) return parent;
        if (!tail[1]) stack.push(node);
      } else if (cdata != null || text != null) {
        if (text?.includes("]]>")) invalid();
        if (parent === doc) {
          if (cdata != null || text.trim()) invalid();
        } else parent.text += cdata ?? decode(text);
      }
    }
    if (stack.at(-1).tag === "Build") throw Error("Missing <Build> closing tag in PoB XML");
    if (stack.length !== 1 || !doc.children.length) invalid();
    return doc.children[0];
  }

  function findAllTags(parent, tag) {
    const result = [], pending = parent.children.slice().reverse();
    while (pending.length) {
      const node = pending.pop();
      if (node.tag === tag) result.push(node);
      else for (let i=node.children.length-1; i>=0; i--) pending.push(node.children[i]);
    }
    return result;
  }

  function parsePobXml(xmlString, {treeVersion} = {}) {
    const st = ensureReady();
    const xml = String(xmlString || "");
    if (!xml.trim()) throw new Error("Empty PoB XML input");
    const root = pobDocument(xml);
    const child = tag => root.children.find(node => node.tag === tag);
    const buildTag = child("Build");
    if (!buildTag) throw new Error("Missing <Build> element in PoB XML");
    const bAttrs = buildTag.attrs;
    const treeTag = child("Tree");
    const specs = treeTag?.children.filter(node => node.tag === "Spec") || [];
    const activeSpecIdx = Number(treeTag?.attrs?.activeSpec ?? 1) - 1;
    const spec = specs[activeSpecIdx];
    if (!spec || !/^(?:\d+(?:,\d+)*,?)?$/.test(spec.attrs.nodes))
      throw Error("Missing or invalid active PoB tree specification.");
    const sAttrs = spec.attrs;
    if (treeVersion && sAttrs.treeVersion !== treeVersion)
      throw Error("Expected a PoB 2 tree for 1.0, a poe.ninja tree URL or an Atlas export.");

    // Resolve Ascendancy & Class cleanly
    const classIDsMap = st.classes || {};
    const treeClasses = st.tree?.classes || {};
    let asc = "";
    if (sAttrs.ascendancyInternalId) {
      asc =
        Object.keys(classIDsMap).find(
          (k) => classIDsMap[k][1] === sAttrs.ascendancyInternalId,
        ) || "";
    }
    if (!asc && bAttrs.ascendClassName && bAttrs.ascendClassName !== "None") {
      asc =
        Object.keys(classIDsMap).find(
          (k) => k.toLowerCase() === bAttrs.ascendClassName.toLowerCase(),
        ) || bAttrs.ascendClassName;
    }
    let cls =
      Object.keys(treeClasses).find((c) => treeClasses[c].includes(asc)) ||
      Object.keys(treeClasses).find(
        (c) => c.toLowerCase() === String(bAttrs.className || "").toLowerCase(),
      ) ||
      bAttrs.className ||
      "Warrior";
    if (asc && treeClasses[cls] && !treeClasses[cls].includes(asc)) {
      asc = "";
    }

    const level = Math.max(1, Math.min(100, parseInt(bAttrs.level, 10) || 100));
    const rawIds = String(sAttrs.nodes || "")
      .split(",")
      .filter(Boolean)
      .map(Number);
    const ids = [...new Set(rawIds)].filter(
      (i) => st.nodes[i] && st.nodes[i].k !== "start" && (!st.nodes[i].a || st.nodes[i].a === asc),
    );
    const treeSelection = { ids, variants: {} };
    for (const { attrs } of findAllTags(spec, "VariantOverride")) {
      treeSelection.variants[Number(attrs.nodeId)] = Number(attrs.effectId);
    }
    rules.normalizeTreeChoices(treeSelection, st.nodes);
    const allocatedSet = new Set(treeSelection.ids);

    // Attribute overrides (<AttributeOverride strNodes="..." dexNodes="..." intNodes="..."/>)
    const attrOvTag = findAllTags(spec, "AttributeOverride")[0];
    let attrOverrides = null;
    if (attrOvTag) {
      const parseNumList = (v) =>
        String(v || "")
          .split(",")
          .filter(Boolean)
          .map(Number)
          .filter((n) => Number.isInteger(n));
      attrOverrides = {
        str: parseNumList(attrOvTag.attrs.strNodes),
        dex: parseNumList(attrOvTag.attrs.dexNodes),
        int: parseNumList(attrOvTag.attrs.intNodes),
      };
      for (const {attrs} of findAllTags(attrOvTag,"other")) {
        const key=new Map([["Damage","damage"],["Defences","defences"],["Cost Efficiency","cost"]]).get(attrs.dn);
        if (key && Number.isInteger(+attrs.id)) (attrOverrides[key]??=[]).push(+attrs.id);
      }
    }

    // Items & active ItemSet + active Socketed Jewels
    const companion = child("AtlasCompanion");
    const companionGear = companion && rules.companionItems(Object.fromEntries(
      findAllTags(companion,"Equipment").map(e=>[e.attrs.slot,e.text])));
    const itemsTag = child("Items");
    const itemMap = new Map();
    if (itemsTag) {
      for (const it of findAllTags(itemsTag, "Item")) {
        const id = it.attrs.id;
        if (!id) continue;
        itemMap.set(id, it.text.trim());
      }
    }

    const gear = {};
    const activeSlots = {};
    const assignSlot = (key, text) => {
      if (!text) return;
      const rawKey = String(key || "").trim();
      if (!rawKey || UNSAFE_KEYS.has(rawKey) || UNSAFE_KEYS.has(rawKey.toLowerCase())) return;
      const norm = normalizeSlotName(rawKey);
      if (UNSAFE_KEYS.has(norm)) return;
      let s = norm;
      let k = 2;
      while (Object.hasOwn(gear, s)) s = norm + " " + k++;
      gear[s] = text;
    };

    if (itemsTag) {
      const itemSets = findAllTags(itemsTag, "ItemSet");
      const activeItemSetId = itemsTag.attrs.activeItemSet || "1";
      const activeItemSet =
        itemSets.find((s) => s.attrs.id === activeItemSetId) || itemSets[0] || itemsTag;
      for (const sl of findAllTags(activeItemSet, "Slot")) {
        const itemId = sl.attrs.itemId;
        if (!itemId || itemId === "0") continue;
        const text = itemMap.get(itemId);
        if (text) assignSlot(sl.attrs.name, text);
        if (text && /^(?:Flask|Charm) [123]$/.test(sl.attrs.name) && sl.attrs.active==="true")
          activeSlots[normalizeSlotName(sl.attrs.name)] = true;
      }
    }

    for (const sock of findAllTags(spec, "Socket")) {
      const itemId = sock.attrs.itemId;
      const nodeId = Number(sock.attrs.nodeId);
      if (!itemId || itemId === "0") continue;
      const text = itemMap.get(itemId);
      if (text) {
        if (Number.isInteger(nodeId) && nodeId > 0) {
          if (allocatedSet.has(nodeId)) {
            assignSlot("Jewel " + nodeId, text);
          }
        } else {
          assignSlot("Jewel", text);
        }
      }
    }

    // Skills & SkillDetails (respecting mainSocketGroup)
    const skills = [];
    const skillDetails = [];
    let mainSkillIdx = 0;
    const targetGroupNum = parseInt(bAttrs.mainSocketGroup, 10) || 1;
    const skillsTag = child("Skills");
    if (skillsTag) {
      const skillSets = findAllTags(skillsTag, "SkillSet");
      const activeSkillSetId = skillsTag.attrs.activeSkillSet || "1";
      const activeSkillSet =
        skillSets.find((s) => s.attrs.id === activeSkillSetId) || skillSets[0] || skillsTag;
      const groupTags = findAllTags(activeSkillSet, "Skill");
      groupTags.forEach((grp, idx) => {
        if (grp.attrs.enabled === "false") return;
        const gemName = g => (g.attrs.nameSpec || g.attrs.name || g.attrs.skillId || "").replace(/^(Skeletal .+) Minion$/, "$1");
        const gems = findAllTags(grp, "Gem").filter(g => gemName(g) &&
          (g.attrs.enabled !== "false" || getGemCurve(gemName(g),"support")?.gemType === "support"));
        if (!gems.some(g=>g.attrs.enabled !== "false")) return;
        // The editor keeps the active gem first. Move its metadata with it.
        const trigger = st.modIrMod?.triggerIndex?.(gems.map(gemName));
        if (trigger > 0) gems.unshift(...gems.splice(trigger, 1));
        const names = gems.map(gemName);
        if (idx + 1 === targetGroupNum) {
          mainSkillIdx = skills.length;
        }
        const s1Attr = grp.attrs.set1;
        const s2Attr = grp.attrs.set2;
        const s1 = s1Attr === "true" ? true : s1Attr === "false" ? false : null;
        const s2 = s2Attr === "true" ? true : s2Attr === "false" ? false : null;
        const slotStr = grp.attrs.slot || "";
        skills.push(names);
        skillDetails.push({
          groupId: grp.attrs.id || String(idx),
          names: [...names],
          source: grp.attrs.source || "",
          slot: slotStr,
          set1: s1,
          set2: s2,
          ...(grp.attrs.set3 ? {set3:grp.attrs.set3==="true"} : {}),
          gems: gems.map((g) => ({
            name: gemName(g),
            skillId: g.attrs.skillId,
            ...(g.attrs.skillMinionSkill ? {skillMinionSkill:Number(g.attrs.skillMinionSkill)} : {}),
            ...(/^Skeletal /.test(gemName(g)) || getGemCurve(gemName(g))?.skillTypes?.includes("SummonsTotem")
              ? {count:Math.max(0,Math.floor(Number(grp.attrs.groupCount??g.attrs.count??1)||0))}:{}),
            ...(g.attrs.enabled === "false" ? {enabled:false} : {}),
            statSetIndex: Number(findAllTags(g, "StatSetIndex").find(t =>
              !t.attrs.grantedEffect || t.attrs.grantedEffect === g.attrs.skillId)?.attrs.index) || undefined,
            level: g.attrs.level || "",
            quality: g.attrs.quality || "0",
          })),
        });
      });
    }

    const pools = rules.pobPassivePools(treeSelection.ids, st.nodes,
      tag => findAllTags(spec, tag).map(t => t.attrs), spec.attrs);

    // Config quest rewards & PoB enemy/combat config
    const questMods = [];
    const pobConfig = {};
    const configTag = child("Config");
    if (configTag) {
      const cfgSets = findAllTags(configTag, "ConfigSet");
      const activeCfgId = configTag.attrs.activeConfigSet || "1";
      const activeCfg =
        cfgSets.find((c) => c.attrs.id === activeCfgId) || cfgSets[0] || configTag;
      // PoB serializes its default Pinnacle preview as numeric placeholders.
      // Only Inputs are user choices. Keep provenance even on a reset/sync.
      pobConfig.explicitTargetInputs = true;
      for (const inp of findAllTags(activeCfg, "Input")) {
        const nm = (inp.attrs.name || "").trim();
        if (!nm || UNSAFE_KEYS.has(nm.toLowerCase())) continue;
        if (/^quest/i.test(nm) && inp.attrs.string) {
          const lines = inp.attrs.string
            .replace(/\r/g, "")
            .split("\n")
            .map((l) => l.trim())
            .filter(Boolean);
          questMods.push(...lines);
        } else if (nm === "enemyIsBoss" && ["None", "Boss", "Pinnacle", "Uber"].includes(inp.attrs.string)) {
          pobConfig.enemyIsBoss = inp.attrs.string;
        } else if (nm === "bloodSandStance" || nm === "conditionUnravelling") {
          pobConfig[nm] = inp.attrs.string;
        } else if (inp.attrs.boolean != null) {
          pobConfig[nm] = inp.attrs.boolean === "true";
        } else if (inp.attrs.number != null && Number.isFinite(Number(inp.attrs.number))) {
          pobConfig[nm] = Number(inp.attrs.number);
        }
      }
      for (const ph of findAllTags(activeCfg, "Placeholder")) {
        if (["enemyLevel", "enemyEvasion", "enemyDistance", "enemyFireResist", "enemyColdResist", "enemyLightningResist", "enemyChaosResist", "resistancePenalty", "multiplierCombo", "purpleFlameStacks"].includes(ph.attrs.name)) continue;
        if (ph.attrs.name && !UNSAFE_KEYS.has(ph.attrs.name.toLowerCase()) && ph.attrs.number != null &&
            Number.isFinite(Number(ph.attrs.number)) && !Object.hasOwn(pobConfig, ph.attrs.name)) {
          pobConfig[ph.attrs.name] = Number(ph.attrs.number);
        }
      }
    }

    // Optional embedded PoB PlayerStat ground truth (useful for cross-validation benchmarks)
    const pobStats = {};
    for (const ps of findAllTags(buildTag, "PlayerStat")) {
      if (ps.attrs.stat && ps.attrs.value != null) {
        const num = Number(ps.attrs.value);
        pobStats[ps.attrs.stat] = Number.isFinite(num) ? num : ps.attrs.value;
      }
    }

    const notes = child("Notes")?.text.trim() || root.attrs.Notes || "";

    const build = {
      name: bAttrs.characterName || "PoB · " + (asc || cls),
      cls,
      asc,
      level,
      ...treeSelection,
      ...pools,
      skills,
      skillDetails,
      gear,
      ...(Object.keys(activeSlots).length && {activeSlots}),
      ...(companionGear && Object.keys(companionGear).length && {companionGear}),
      notes,
      budget: 123,
      source: "PoB 2",
      playstyle: {
        target: pobConfig.enemyIsBoss === "None" ? "mapping" : "boss",
        rotation: [{ skillIdx: mainSkillIdx, weight: 100 }],
        states: {
          hitRecently: !!pobConfig.conditionBeenHitRecently,
          critRecently: !!pobConfig.conditionCritRecently,
          enemyChilled: !!pobConfig.conditionEnemyChilled,
          enemyIgnited: !!pobConfig.conditionEnemyIgnited,
          powerCharges: pobConfig.usePowerCharges ? 3 : 0,
          frenzyCharges: pobConfig.useFrenzyCharges ? 3 : 0,
          enduranceCharges: pobConfig.useEnduranceCharges ? 3 : 0,
        },
        mechanics: {
          overlapHits: 1,
          ancestralBoostUptime: 0,
          customMorePct: 0,
        },
      },
    };
    // CalcSetup leaves unassigned +5 travel nodes blank, including when
    // the XML omits AttributeOverride entirely. Only manual builds estimate.
    if (attrOverrides || treeSelection.ids.length)
      build.attrOverrides = attrOverrides || {str:[],dex:[],int:[]};
    if (questMods.length) build.questMods = questMods;
    if (Object.keys(pobConfig).length) build.pobConfig = pobConfig;
    if (Object.keys(pobStats).length) build._pobStats = pobStats;

    rules.applyImportedSkillSets(build);
    rules.normalizeTreeChoices(build,st.nodes);
    return rules.captureLiveTree(build);
  }

  // =========================================================================
  // 8. deriveMechanics(build, opts) — Enabler <-> Payoff Uptime Audit
  // =========================================================================
  function deriveMechanics(build, opts = {}) {
    const st = ensureReady();
    const BE = st.evalMod;
    const evalOpts = normalizeEvalOpts(build, opts);
    if (opts.skillIdx != null) evalOpts.skillIdx = opts.skillIdx;
    return BE.deriveMechanics(build, evalOpts);
  }

  // =========================================================================
  // 9. evaluatePackage(build, pkg, opts) — Atomic Multi-Change Simulator
  // =========================================================================
  function cloneBuildSafe(build) {
    const copy = {
      ...build,
      ids: Array.isArray(build?.ids) ? build.ids.slice() : [],
      set1: Array.isArray(build?.set1) ? build.set1.slice() : [],
      set2: Array.isArray(build?.set2) ? build.set2.slice() : [],
      ...(Array.isArray(build?.set3) ? {set3:build.set3.slice()} : {}),
      skills: Array.isArray(build?.skills)
        ? build.skills.map((g) => (Array.isArray(g) ? g.slice() : []))
        : [],
      skillMeta: Array.isArray(build?.skillMeta)
        ? build.skillMeta.map((m) => (m && typeof m === "object" ? { ...m, ...(Array.isArray(m.disabled) ? { disabled: m.disabled.slice() } : {}) } : m))
        : undefined,
      gear: build?.gear && typeof build.gear === "object" ? { ...build.gear } : {},
    };
    if (build?.playstyle && typeof build.playstyle === "object") {
      copy.playstyle = {
        ...build.playstyle,
        rotation: Array.isArray(build.playstyle.rotation)
          ? build.playstyle.rotation.map((r) => ({ ...r }))
          : undefined,
        buffUptimes: build.playstyle.buffUptimes ? { ...build.playstyle.buffUptimes } : undefined,
        states: build.playstyle.states ? { ...build.playstyle.states } : undefined,
        mechanics: build.playstyle.mechanics ? { ...build.playstyle.mechanics } : undefined,
      };
    }
    return copy;
  }

  function partitionBuildNodes(build) {
    const st = ensureReady();
    const nodes = st.nodes;
    const roots = getBuildRoots(build);
    const allIds = (build?.ids || []).filter((id) => nodes[id]);
    const bonusSet = new Set();
    const graphSet = new Set();
    for (const id of allIds) {
      if (!nodes[id].e || nodes[id].e.size === 0) bonusSet.add(id);
      else graphSet.add(id);
    }
    const visited = new Set(roots);
    const queue = roots.slice();
    for (let qi = 0; qi < queue.length; qi++) {
      const cur = nodes[queue[qi]];
      if (!cur) continue;
      for (const nb of cur.e) {
        if (graphSet.has(nb) && !visited.has(nb)) {
          visited.add(nb);
          queue.push(nb);
        }
      }
    }
    const connectedSet = new Set();
    const detachedSet = new Set();
    for (const id of graphSet) {
      if (visited.has(id)) connectedSet.add(id);
      else detachedSet.add(id);
    }
    return { roots, bonusSet, connectedSet, detachedSet };
  }

  function evaluatePackage(build, pkg = {}, opts = {}) {
    const st = ensureReady();
    const BE = st.evalMod;
    const SA = st.supportMod;
    const nodes = st.nodes;
    const nextBuild = cloneBuildSafe(build);
    const warnings = [];
    let valid = true;

    const basePs = opts.playstyle
      ? BE.normalizePlaystyle(opts.playstyle, build)
      : BE.getPlaystyle(build, opts);
    const defaultSkillIdx =
      basePs.rotation?.[0]?.skillIdx != null && nextBuild.skills[basePs.rotation[0].skillIdx]
        ? basePs.rotation[0].skillIdx
        : 0;
    const targetSkillIdx =
      pkg.skillIdx != null && Number.isFinite(Number(pkg.skillIdx))
        ? Math.max(0, Math.floor(Number(pkg.skillIdx)))
        : opts.skillIdx != null && Number.isFinite(Number(opts.skillIdx))
          ? Math.max(0, Math.floor(Number(opts.skillIdx)))
          : defaultSkillIdx;

    // 1. Atomic Support Swaps
    const supportChanges = [];
    if (Array.isArray(pkg.swapSupports) && pkg.swapSupports.length) {
      if (!nextBuild.skills.length) nextBuild.skills.push(["Generic Attack"]);
      for (const sw of pkg.swapSupports) {
        if (!sw || typeof sw !== "object") continue;
        const reqIdx =
          sw.skillIdx != null && Number.isFinite(Number(sw.skillIdx))
            ? Math.max(0, Math.floor(Number(sw.skillIdx)))
            : targetSkillIdx;
        const skIdx = Math.min(reqIdx, nextBuild.skills.length - 1);
        const grp = nextBuild.skills[skIdx];
        let removed = null;
        let added = null;
        if (sw.remove) {
          const remLow = String(sw.remove).trim().toLowerCase();
          const idx = grp.findIndex((s, i) => i > 0 && String(s).toLowerCase() === remLow);
          if (idx > 0) {
            removed = grp.splice(idx, 1)[0];
          } else {
            warnings.push(`Support "${sw.remove}" was not linked on ${grp[0]}`);
          }
        }
        if (sw.add) {
          const addName = String(sw.add).trim();
          const addLow = addName.toLowerCase();
          const alreadyLinked = grp.some((s, i) => i > 0 && String(s).toLowerCase() === addLow);
          if (alreadyLinked) {
            warnings.push(`Support "${addName}" is already linked on ${grp[0]}`);
          } else {
            if (SA && SA.getMetaByName && SA.isCompatible) {
              const meta = SA.getMetaByName(addName);
              if (meta) {
                const profNow = BE.deriveSkillProfile(grp, nextBuild);
                if (!SA.isCompatible(meta, profNow, nextBuild, skIdx)) {
                  warnings.push(`Support "${addName}" may be incompatible with ${grp[0]}`);
                }
              }
            }
            grp.push(addName);
            added = addName;
          }
        }
        if (removed || added) rules.updateSupportDetails(nextBuild, skIdx, removed, added);
        supportChanges.push({ skillIdx: skIdx, skillName: grp[0], removed, added });
      }
    }

    // Cut first. A proposed route may need to buy back its own anchor.
    const autoPath = pkg.autoPath != null ? !!pkg.autoPath : !!opts.autoPath;
    const part = partitionBuildNodes(build);
    const mode = pkg.wsMode || "shared";
    if (!["shared", "set1", "set2"].includes(mode)) throw new Error("Invalid package wsMode");
    const pool = mode === "shared" ? "ids" : mode;
    const baseIdSet = new Set(build[pool] || []);
    const activeSet = new Set(baseIdSet);
    const cuts = new Set(Array.isArray(pkg.removeNodes) ? pkg.removeNodes.map(Number) : []);
    for (const id of cuts) {
      if (part.bonusSet.has(id) && !opts.allowRemoveBonus) {
        warnings.push(`Preserved zero-edge PoB quest node ${id}`);
      } else activeSet.delete(id);
    }
    nextBuild[pool] = [...activeSet];
    for (const rawId of Array.isArray(pkg.addNodes) ? pkg.addNodes : []) {
      const id = Number(rawId);
      // Explicit cuts win duplicate requests. Auto-path can still restore a
      // required connector, which cancels that refund in the final diff.
      if (activeSet.has(id) || cuts.has(id)) continue;
      const path = autoPath ? rules.treeRoute(nextBuild, nodes, part.roots, id, mode) : [id];
      if (!path.length || !rules.canTraverse(nodes[id], nextBuild, nodes) ||
          (pool !== "ids" && (!rules.isWeaponSetEligibleNode(nodes[id]) || build.ids.includes(id) ||
            build[pool === "set1" ? "set2" : "set1"]?.includes(id) || build.set3?.includes(id)))) {
        valid = false;
        warnings.push(`Passive node ${id} is unavailable for this build`);
        continue;
      }
      for (const pid of path) activeSet.add(pid);
      nextBuild[pool] = [...activeSet];
    }
    rules.normalizeTreeChoices(nextBuild, nodes);
    const finalIds = new Set(nextBuild.ids);
    const addedNodes = nextBuild[pool].filter((i) => !baseIdSet.has(i));
    const removedNodes = [...baseIdSet].filter((i) => !nextBuild[pool].includes(i));
    for (const key of ["set1", "set2", "set3"]) {
      if (key === "set3" && !nextBuild[key]) continue;
      nextBuild[key] = (nextBuild[key] || []).filter((id) => !finalIds.has(id));
      if (rules.paidSetPoints(nextBuild[key], nodes) > rules.weaponSetLimit(nextBuild)) {
        valid = false;
        warnings.push("Weapon Set point cap exceeded");
      }
    }
    const reachable = rules.treeReachable(nextBuild, nodes, part.roots, finalIds);
    const disconnected = nextBuild.ids.filter((id) =>
      !part.bonusSet.has(id) && !part.detachedSet.has(id) && !reachable.has(id));
    if (disconnected.length || !rules.setsConnected(nextBuild, nodes, part.roots, finalIds)) {
      valid = false;
      warnings.push("Package disconnects shared or Weapon Set passives");
    }
    const paid = rules.paidAscendancy(nextBuild.ids, nodes);
    if (paid > 8) {
      valid = false;
      warnings.push(`Ascendancy budget exceeded (${paid}/8)`);
    }

    // 4. Atomic Item Swaps
    let gearModified = false;
    if (pkg.itemSwaps && typeof pkg.itemSwaps === "object") {
      for (const [slot, candidate] of Object.entries(pkg.itemSwaps)) {
        if (UNSAFE_KEYS.has(slot) || UNSAFE_KEYS.has(String(slot).toLowerCase())) continue;
        const resolved = resolveCandidateItemText(candidate, nextBuild);
        if (slot.startsWith("Companion:")) {
          const key=slot.slice(10);
          if (!rules.companionSlots.includes(key)) throw Error("Invalid companion slot");
          rules.updateCompanionSlot(nextBuild,key,resolved.text);
          continue;
        }
        rules.replaceGearSlot(nextBuild,slot,resolved.text,candidate?.active);
        gearModified = true;
      }
    }

    // 5. Playstyle Patch / Plain-English Text
    const autoDeriveUptimes =
      pkg.autoDeriveUptimes != null
        ? !!pkg.autoDeriveUptimes
        : opts.autoDeriveUptimes != null
          ? !!opts.autoDeriveUptimes
          : true;

    const pinnedStates = {};
    let simPs = BE.normalizePlaystyle(basePs, nextBuild);
    if (typeof pkg.playstyleText === "string" && pkg.playstyleText.trim()) {
      const parsed = BE.parsePlaystyleText(pkg.playstyleText, nextBuild);
      const p = parsed.playstyle;
      if (parsed.chips.some((c) => c.kind === "target")) simPs.target = p.target;
      if (parsed.chips.some((c) => c.kind === "rotation")) simPs.rotation = p.rotation;
      for (const c of parsed.chips) {
        if (c.kind === "state") {
          simPs.states[c.key] = c.value;
          pinnedStates[c.key] = c.value;
        } else if (c.kind === "counter") {
          simPs.states[c.key] = c.value;
          pinnedStates[c.key] = c.value;
        } else if (c.kind === "mechanic") {
          simPs.mechanics[c.key] = c.value;
        }
      }
    }
    if (pkg.playstylePatch && typeof pkg.playstylePatch === "object") {
      const pp = pkg.playstylePatch;
      if (pp.target) simPs.target = pp.target;
      if (Array.isArray(pp.rotation) && pp.rotation.length) simPs.rotation = pp.rotation;
      if (pp.impaleExtractor != null) {
        simPs.impaleExtractor = !!pp.impaleExtractor;
        simPs.mechanics.impaleExtractor = !!pp.impaleExtractor;
      }
      if (pp.states && typeof pp.states === "object") {
        for (const [k, v] of Object.entries(pp.states)) {
          simPs.states[k] = v;
          pinnedStates[k] = v;
        }
      }
      if (pp.mechanics && typeof pp.mechanics === "object") {
        for (const [k, v] of Object.entries(pp.mechanics)) {
          simPs.mechanics[k] = v;
          if (k === "impaleExtractor") simPs.impaleExtractor = !!v;
        }
      }
      simPs = BE.normalizePlaystyle(simPs, nextBuild);
    }

    // Focus evaluation on pkg.skillIdx if caller explicitly targeted a skill not in baseline rotation
    let evalBasePs = basePs;
    let evalSimPs = simPs;
    if (pkg.skillIdx != null) {
      const inRot = (basePs.rotation || []).some((r) => r.skillIdx === targetSkillIdx);
      if (!inRot && targetSkillIdx < Math.max(1, nextBuild.skills.length)) {
        evalBasePs = { ...basePs, rotation: [{ skillIdx: targetSkillIdx, weight: 100 }] };
        evalSimPs = { ...simPs, rotation: [{ skillIdx: targetSkillIdx, weight: 100 }] };
      }
    }

    const useRefGear =
      opts.useRefGear != null
        ? opts.useRefGear
        : !gearModified && Object.keys(build?.gear || {}).length === 0
          ? undefined
          : Object.keys(build?.gear || {}).length === 0 &&
            Object.keys(nextBuild.gear || {}).length === 0;

    const baseOpts = normalizeEvalOpts(build, {
      ...opts,
      playstyle: evalBasePs,
      autoDeriveUptimes,
      useRefGear,
    });
    const simOpts = normalizeEvalOpts(nextBuild, {
      ...opts,
      playstyle: evalSimPs,
      autoDeriveUptimes,
      useRefGear,
    });
    if (Object.keys(pinnedStates).length) simOpts.pinnedStates = pinnedStates;

    // Rotation already derives uptimes. Net searches consume the rotation
    // and deltas only, so skip the separate mechanics explanation passes.
    const baseMech = opts._capturePackage ? null :
      opts._baseCache?.mech ||
      BE.deriveMechanics(build, { ...baseOpts, skillIdx: targetSkillIdx, autoDeriveUptimes: false });
    const baseRot = opts._baseCache?.rot || BE.evaluateRotation(build, baseOpts);

    const simMech = opts._capturePackage ? null : BE.deriveMechanics(nextBuild, {
      ...simOpts,
      skillIdx: targetSkillIdx,
      autoDeriveUptimes: false,
    });
    if (opts._netParser) simOpts._netParser = opts._netParser;
    const simRot = BE.evaluateRotation(nextBuild, simOpts);

    opts._capturePackage?.({ baseRot, baseMech, simRot, nextBuild });
    const bDef = baseRot.defences;
    const sDef = simRot.defences;
    const bPrim = baseRot.breakdown[0]?.eval;
    const sPrim = simRot.breakdown[0]?.eval;

    const dpsDelta = Math.round(simRot.dpsRaw - baseRot.dpsRaw);
    const dpsPct =
      baseRot.dpsRaw > 0 ? +((simRot.dpsRaw / baseRot.dpsRaw - 1) * 100).toFixed(2) : 0;
    const ehpDelta = Math.round(sDef.ehp - bDef.ehp);
    const ehpPct = bDef.ehp > 0 ? +((sDef.ehp / bDef.ehp - 1) * 100).toFixed(2) : 0;
    const maxHitDelta = {
      phys: subMaxHit(sDef.maxHit.phys, bDef.maxHit.phys),
      fire: subMaxHit(sDef.maxHit.fire, bDef.maxHit.fire),
      cold: subMaxHit(sDef.maxHit.cold, bDef.maxHit.cold),
      lightning: subMaxHit(sDef.maxHit.lightning, bDef.maxHit.lightning),
      chaos: subMaxHit(sDef.maxHit.chaos, bDef.maxHit.chaos),
      min: subMaxHit(sDef.maxHit.min, bDef.maxHit.min),
    };

    // Diff derived uptimes & mechanics
    const uptimeChanges = {};
    for (const k of Object.keys(simMech?.uptimes || {})) {
      const before = baseMech.uptimes?.[k];
      const after = simMech.uptimes?.[k];
      if (before !== after) {
        uptimeChanges[k] = { before, after };
      }
    }

    // Surface any new Impale / Combo warnings from simulated primary eval
    const baseWarnReasons = new Set((bPrim?.wasted || []).map((w) => w.reason));
    for (const w of sPrim?.wasted || []) {
      if (!baseWarnReasons.has(w.reason) && /impale|combo/i.test(w.label + " " + w.reason)) {
        warnings.push(w.reason);
      }
    }

    const netPointDelta = rules.passiveSpend(nextBuild, nodes) - rules.passiveSpend(build, nodes);
    const ascendancyPointDelta = paid - rules.paidAscendancy(build.ids || [], nodes);
    const beatsBaseline = dpsPct > 0 || (dpsPct >= -0.05 && ehpPct > 0);

    return {
      valid,
      warnings,
      netPointDelta,
      ascendancyPointDelta,
      addedNodes,
      removedNodes,
      supportChanges,
      baseline: {
        dps: baseRot.dps,
        dpsRaw: baseRot.dpsRaw,
        netMana: baseRot.resources?.netManaPerSec ?? null,
        freeSpirit: baseRot.defences.budget?.freeSpirit ?? null,
        hitDps: baseRot.hitDps,
        ailmentDps: baseRot.ailmentDps,
        impaleDps: baseRot.impaleDps || 0,
        ehp: bDef.ehp,
        minMaxHit: bDef.maxHit.min,
        maxHit: { ...bDef.maxHit },
      },
      simulated: {
        dps: simRot.dps,
        dpsRaw: simRot.dpsRaw,
        netMana: simRot.resources?.netManaPerSec ?? null,
        freeSpirit: simRot.defences.budget?.freeSpirit ?? null,
        hitDps: simRot.hitDps,
        ailmentDps: simRot.ailmentDps,
        impaleDps: simRot.impaleDps || 0,
        ehp: sDef.ehp,
        minMaxHit: sDef.maxHit.min,
        maxHit: { ...sDef.maxHit },
      },
      delta: {
        dpsDelta,
        dpsPct,
        ehpDelta,
        ehpPct,
        maxHitDelta,
        resistDeltas: {
          fire: Math.round((sDef.effectiveResists?.fire || 0) - (bDef.effectiveResists?.fire || 0)),
          cold: Math.round((sDef.effectiveResists?.cold || 0) - (bDef.effectiveResists?.cold || 0)),
          lightning: Math.round((sDef.effectiveResists?.lightning || 0) - (bDef.effectiveResists?.lightning || 0)),
          chaos: Math.round((sDef.effectiveResists?.chaos || 0) - (bDef.effectiveResists?.chaos || 0)),
        },
      },
      uptimeChanges,
      beatsBaseline,
      ...(opts.includeProposedBuild ? { proposedBuild: { ...nextBuild, playstyle: simPs } } : {}),
      breakdown: {
        skillIdx: targetSkillIdx,
        skillName: sPrim?.profile?.name || baseRot.label,
        effectiveShares: sPrim ? { ...sPrim.effectiveShares } : {},
        impaleDpsDelta: Math.round((simRot.impaleDps || 0) - (baseRot.impaleDps || 0)),
        potentialImpaleDps: sPrim?.potentialImpaleDps || 0,
        effectiveCombo: {
          before: bPrim?.effectiveCombo || 0,
          after: sPrim?.effectiveCombo || 0,
        },
        ...(!opts._capturePackage && {baselineMechanics: {
          uptimes: baseMech.uptimes,
          orphanedCount: baseMech.orphanedPayoffs.length,
        },
        simulatedMechanics: {
          uptimes: simMech.uptimes,
          orphanedCount: simMech.orphanedPayoffs.length,
        }}),
      },
    };
  }

  // =========================================================================
  // 10. findSynergyPackages(build, opts) — Data-Driven Joint Enabler + Payoff Discovery
  //     Driven directly by BuildEval.MECHANIC_REGISTRY across all 6 tree quadrants.
  // =========================================================================
  function findSynergyPackages(build, opts = {}) {
    // Packages expose score deltas and derived uptimes only. Skip the
    // inspection rows and sustain report, keeping reservation and trigger costs.
    opts = { ...opts, _screening: true };
    const t0 = nowMs();
    const st = ensureReady();
    const BE = st.evalMod;
    const SA = st.supportMod;
    const nodes = st.nodes;
    const registry = getMechanicRegistry();
    const regMap = BE.MECHANIC_REGISTRY_MAP || Object.fromEntries(registry.map((m) => [m.id, m]));

    const maxHops = Math.max(1, Math.min(14, Math.round(Number(opts.maxHops) || 8)));
    const limit = Math.max(1, Math.min(20, Math.round(Number(opts.limit) || 6)));
    const explicitFilter = Array.isArray(opts.mechanics) && opts.mechanics.length > 0;
    const reqMechs = explicitFilter
      ? [...new Set(opts.mechanics.map((m) => normalizeMechanicFilter(m)).filter((m) => m in regMap))]
      : registry.filter((m) => m.synergyEligible).map((m) => m.id);

    const basePs = opts.playstyle
      ? BE.normalizePlaystyle(opts.playstyle, build)
      : BE.getPlaystyle(build, opts);
    const skillIdx =
      opts.skillIdx != null && Number.isFinite(Number(opts.skillIdx))
        ? Math.max(0, Math.floor(Number(opts.skillIdx)))
        : basePs.rotation?.[0]?.skillIdx ?? 0;
    const skills = Array.isArray(build?.skills) && build.skills.length ? build.skills : [["Generic Attack"]];
    const safeSkillIdx = Math.min(skillIdx, skills.length - 1);
    const targetGroup = skills[safeSkillIdx] || ["Generic Attack"];
    const linkedSupports = targetGroup.slice(1);

    // Precompute baseline once (reused across all candidate evaluations)
    const evalBasePs = (basePs.rotation || []).some((r) => r.skillIdx === safeSkillIdx)
      ? basePs
      : { ...basePs, rotation: [{ skillIdx: safeSkillIdx, weight: 100 }] };
    const baseEvalOpts = normalizeEvalOpts(build, {
      ...opts,
      playstyle: evalBasePs,
      autoDeriveUptimes: true,
    });
    const baseMech = BE.deriveMechanics(build, {
      ...baseEvalOpts,
      skillIdx: safeSkillIdx,
      autoDeriveUptimes: false,
    });
    const baseRot = BE.evaluateRotation(build, baseEvalOpts);
    const basePrimary = baseRot.breakdown[0]?.eval;
    const baseCache = { mech: baseMech, rot: baseRot };

    const active = new Set(build.ids || []);
    const paths = rules.allocationPaths(build, nodes, getBuildRoots(build), "shared", false, null, maxHops);

    // Tag reachable unallocated nodes by MECHANIC_REGISTRY entry
    const mechNodes = {};
    for (const m of reqMechs) mechNodes[m] = [];
    for (const [nid, p] of paths.entries()) {
      if (!p.length || p.length > maxHops || active.has(nid)) continue;
      const info = getNodeInfo(nid, build?.cls, build);
      if (!info) continue;
      const statsText = info.stats.join(" ; ");
      const fullText = `${info.name} ; ${statsText}`;
      for (const m of reqMechs) {
        const def = regMap[m];
        if (!def.matchRx.test(fullText)) continue;
        if (def.excludeRx && def.excludeRx.test(statsText) && !def.matchRx.test(info.name)) continue;
        if (info.stats.length === 1 && def.excludeRx && def.excludeRx.test(info.stats[0])) continue;
        mechNodes[m].push({ id: nid, path: p, kind: info.kind, name: info.name, stats: info.stats });
      }
    }

    // Step 2: Group nearby mechanic nodes into cohesive clusters (top 2 when filtered, top 1 per mechanic on full 23-family scan for <250ms budget)
    const maxClustersPerMech = explicitFilter ? 2 : 1;
    const clustersByMech = {};
    for (const m of reqMechs) {
      const list = mechNodes[m];
      if (!list.length) continue;
      const mechSet = new Set(list.map((x) => x.id));
      const anchors = list
        .filter((x) => x.kind === "big" || x.kind === "key")
        .sort((a, b) => a.path.length - b.path.length);
      const seeds = anchors.length
        ? anchors
        : list.slice().sort((a, b) => a.path.length - b.path.length).slice(0, 2);

      const built = [];
      const usedAnchors = new Set();
      for (const anchor of seeds) {
        if (usedAnchors.has(anchor.id)) continue;
        const clusterSet = new Set(anchor.path);
        const localQ = [[anchor.id, 0]];
        const seenLocal = new Set([anchor.id]);
        for (let lqi = 0; lqi < localQ.length; lqi++) {
          const [cid, dist] = localQ[lqi];
          if (dist >= 2 || clusterSet.size >= maxHops + 3) continue;
          const cn = nodes[cid];
          if (!cn) continue;
          for (const nbId of cn.e) {
            if (seenLocal.has(nbId) || active.has(nbId)) continue;
            seenLocal.add(nbId);
            const nb = nodes[nbId];
            if (!nb || nb.a || !isValidTraversalNode(nb, build)) continue;
            if (mechSet.has(nbId)) {
              if (clusterSet.has(cid)) {
                clusterSet.add(nbId);
                if (nb.k === "big") usedAnchors.add(nbId);
              }
              localQ.push([nbId, dist + 1]);
            }
          }
        }
        const addIds = [...clusterSet];
        const clusterInfos = addIds
          .filter((id) => mechSet.has(id))
          .map((id) => {
            const inf = getNodeInfo(id, build?.cls, build);
            return { id, name: inf?.name || "", kind: inf?.kind || "small" };
          });
        built.push({
          anchorName: anchor.name,
          hasNotable: anchor.kind === "big" || anchor.kind === "key",
          addIds,
          clusterNodes: clusterInfos,
          pointCost: addIds.length,
        });
        if (built.length >= maxClustersPerMech) break;
      }
      if (built.length) clustersByMech[m] = built;
    }

    // Determine whether we should swap the weakest currently linked support (full 6-link or explicit swapSupport)
    const shouldSwapSupport =
      (opts.swapSupport === true && linkedSupports.length > 0) || linkedSupports.length >= 5;
    let weakestSupport = null;
    if (linkedSupports.length > 0) {
      let bestRemainingDps = -Infinity;
      for (const sup of linkedSupports) {
        const testBuild = cloneBuildSafe(build);
        testBuild.skills[safeSkillIdx] = [
          targetGroup[0],
          ...linkedSupports.filter((s) => s !== sup),
        ];
        const r = BE.evaluateRotation(testBuild, baseEvalOpts);
        if (r.dpsRaw > bestRemainingDps) {
          bestRemainingDps = r.dpsRaw;
          weakestSupport = sup;
        }
      }
    }
    const targetSkillName = basePrimary?.profile?.name || targetGroup[0];
    // Precompute best Ready-Now standalone simple support(s) once for K-slot Opportunity-Cost comparison (<4ms)
    let bestSimpleSupportName = null;
    let bestSimpleAddPct = 0;
    let bestSimpleSwapPct = 0;
    if (SA && SA.recommendForSkill) {
      const readyRecs = SA.recommendForSkill(build, safeSkillIdx, {
        playstyle: evalBasePs,
        usePlaystyle: true,
        agg: baseRot.agg,
        // Standalone support probes share gear and pools. The actual
        // package below still reprices its changed sockets and tree.
        defences: BE.evaluateDefences(build, baseRot.agg, evalBasePs),
        _equippedWeapon: BE.getEquippedWeapon(build, baseRot.agg.set),
        limit: 4,
        skipEnablerRecipes: true,
      });
      const bestReady = (readyRecs?.recommendations || []).find(
        (r) => r.preconditionStatus === "ready" && r.compatible && !(r.warnings || []).length && r.dpsGainPct > 0,
      );
      if (bestReady) {
        bestSimpleSupportName = bestReady.name;
        const addRes = evaluatePackage(
          build,
          { skillIdx: safeSkillIdx, swapSupports: [{ add: bestReady.name }], autoDeriveUptimes: true },
          { ...opts, playstyle: evalBasePs, _baseCache: baseCache },
        );
        bestSimpleAddPct = addRes.delta.dpsPct;
        if (shouldSwapSupport && weakestSupport) {
          const swRes = evaluatePackage(
            build,
            { skillIdx: safeSkillIdx, swapSupports: [{ remove: weakestSupport, add: bestReady.name }], autoDeriveUptimes: true },
            { ...opts, playstyle: evalBasePs, _baseCache: baseCache },
          );
          bestSimpleSwapPct = swRes.delta.dpsPct;
        }
      }
    }

    // Optional budget-matched leaf refund pool (only when budgetMatch is requested or tree is at budget)
    const budgetMatch =
      opts.budgetMatch === true ||
      (opts.budgetMatch !== false && rules.passiveSpend(build, nodes) >= (Number(build?.budget) || 123));
    let rankedLeaves = [];
    if (budgetMatch) {
      const part = partitionBuildNodes(build);
      const leafIds = [];
      for (const id of part.connectedSet) {
        const n = nodes[id];
        // These clusters buy ordinary points only. Never refund Ascendancy nodes.
        if (!n || n.a) continue;
        let deg = 0;
        for (const nb of n.e) {
          if (active.has(nb) || part.roots.includes(nb)) deg++;
        }
        if (deg === 1) leafIds.push(id);
      }
      const safeLeaves = [];
      const blocked = new Set();
      for (const item of leafIds
        .map((id) => {
          const ev = BE.evaluateNodeDelta(build, id, [id], baseEvalOpts);
          return { id, lossPct: ev ? -ev.dpsDeltaPct : 0 };
        })
        .sort((a, b) => a.lossPct - b.lossPct)) {
        if (blocked.has(item.id)) continue;
        safeLeaves.push(item);
        const n = nodes[item.id];
        if (n) {
          for (const nb of n.e) blocked.add(nb);
        }
      }
      rankedLeaves = safeLeaves;
    }

    // Step 3 & 4: Pair each nearby cluster with compatible support from gems.json via MECHANIC_REGISTRY & evaluate atomically
    const testGrp = shouldSwapSupport && weakestSupport
      ? [targetGroup[0], ...linkedSupports.filter((s) => s !== weakestSupport)]
      : targetGroup.slice();
    const testProf = BE.deriveSkillProfile(testGrp, build, baseRot.agg);
    const shares = basePrimary?.effectiveShares || {};

    // Build evaluation queue and prioritize highest-relevance regional clusters so full 23-family scans stay <200ms
    const evalQueue = [];
    for (const m of reqMechs) {
      const clusters = clustersByMech[m];
      if (!clusters || !clusters.length) continue;
      const def = regMap[m];
      const hasBlindAlready = m === "blind" && (baseMech.sources?.blind?.length || 0) > 0;
      const pool = hasBlindAlready && def.payoffSupports ? def.payoffSupports : getSupportsForMechanic(def);

      let chosenSupport = null;
      let alreadyHasSupport = false;
      for (const supName of pool) {
        if (linkedSupports.some((s) => String(s).toLowerCase() === supName.toLowerCase())) {
          alreadyHasSupport = true;
          break;
        }
        const meta = SA && SA.getMetaByName ? SA.getMetaByName(supName) : null;
        if (!meta) continue;
        if (!SA || !SA.isCompatible || SA.isCompatible(meta, testProf, build, safeSkillIdx)) {
          chosenSupport = supName;
          break;
        }
      }

      // Compute lightweight relevance priority for full-registry scans
      let prio = chosenSupport ? 4 : alreadyHasSupport ? 3 : 1;
      if (m === "bleed" || m === "impale" || m === "pin" || m === "daze" || m === "armour_break" || m === "heavy_stun") {
        if ((shares.physical || 0) >= 25) prio += 3;
      } else if (m === "poison") {
        if ((shares.physical || 0) + (shares.chaos || 0) >= 25) prio += 3;
      } else if (m === "ignite" || m === "exposure") {
        if ((shares.fire || 0) + (shares.cold || 0) + (shares.lightning || 0) >= 25) prio += 3;
      } else if (m === "shock" || m === "electrocute") {
        if ((shares.lightning || 0) >= 15) prio += 3;
      } else if (m === "chill_freeze") {
        if ((shares.cold || 0) >= 15) prio += 3;
      } else if (m === "combo" || m === "blind" || m === "crit" || m === "curse" || m === "mark" || m === "warcry" || m === "rage") {
        prio += 2;
      }
      for (const cluster of clusters) {
        evalQueue.push({
          m,
          def,
          cluster,
          chosenSupport,
          alreadyHasSupport,
          prio: prio + (cluster.hasNotable ? 2 : 0) - cluster.pointCost * 0.25,
        });
      }
    }

    if (!explicitFilter && evalQueue.length > 14) {
      evalQueue.sort((a, b) => b.prio - a.prio);
      evalQueue.length = 14;
    }

    const candidates = [];
    for (const item of evalQueue) {
      if (!explicitFilter && nowMs() - t0 > 185 && candidates.length >= limit) break;
      const { m, def, cluster, chosenSupport, alreadyHasSupport } = item;
      const swapSupports = [];
      if (chosenSupport && !alreadyHasSupport) {
        swapSupports.push(
          shouldSwapSupport && weakestSupport
            ? { remove: weakestSupport, add: chosenSupport }
            : { add: chosenSupport },
        );
      }
      const removeNodes = budgetMatch
        ? rankedLeaves.slice(0, Math.min(cluster.pointCost, rankedLeaves.length)).map((x) => x.id)
        : [];

      const pkg = {
        skillIdx: safeSkillIdx,
        swapSupports,
        addNodes: cluster.addIds,
        removeNodes,
        autoPath: removeNodes.length > 0,
        autoDeriveUptimes: true,
      };
      const res = evaluatePackage(build, pkg, {
        ...opts,
        playstyle: evalBasePs,
        _baseCache: baseCache,
      });

      if (!res.valid) continue;
      cluster.pointCost = res.addedNodes.length;
      const derivedUptime =
        def.uptimeKey && def.uptimeKey in (res.breakdown.simulatedMechanics.uptimes || {})
          ? res.breakdown.simulatedMechanics.uptimes[def.uptimeKey]
          : null;
      const dpsPct = res.delta.dpsPct;
      const ehpPct = res.delta.ehpPct;
      const pts = Math.max(1, cluster.pointCost);
      const dpsPctPerPoint = +(dpsPct / pts).toFixed(2);
      const isOpenSocketAdd = Boolean(swapSupports[0] && !swapSupports[0].remove && swapSupports[0].add);
      const isSupportSwap = Boolean(swapSupports[0] && swapSupports[0].add);
      const slotsUsed = swapSupports.filter((s) => s && s.add).length;
      let opportunityCost = null;
      if (isSupportSwap) {
        const baselineLinkPct = isOpenSocketAdd
          ? bestSimpleAddPct
          : bestSimpleSupportName
            ? bestSimpleSwapPct
            : 0;
        const netVsSimple = +(
          ((1 + dpsPct / 100) / Math.max(0.01, 1 + baselineLinkPct / 100) - 1) *
          100
        ).toFixed(1);
        opportunityCost = {
          slotsUsed,
          vsSupport: bestSimpleSupportName || weakestSupport || null,
          vsLabel: bestSimpleSupportName
            ? `simple link (${bestSimpleSupportName})`
            : weakestSupport
              ? `replacing ${weakestSupport}`
              : "unchanged links",
          baselineLinkPct,
          netDpsPct: netVsSimple,
          netVsSimpleLinksPct: netVsSimple,
          worthUnlocking: netVsSimple > 2,
        };
      } else {
        // Pure passive cluster (0 support slots used): still expose explicit 0-slot opportunityCost cleanly
        opportunityCost = {
          slotsUsed: 0,
          vsSupport: null,
          vsLabel: "0 support slots used",
          baselineLinkPct: 0,
          netDpsPct: dpsPct,
          netVsSimpleLinksPct: dpsPct,
          worthUnlocking: dpsPct > 2,
        };
      }
      const supportSwap = swapSupports[0]
        ? {
            skillName: targetSkillName,
            remove: swapSupports[0].remove || null,
            add: swapSupports[0].add || null,
            isOpenSocket: isOpenSocketAdd,
            socketCount: linkedSupports.length,
            nextSocket: Math.min(5, linkedSupports.length + 1),
            maxSockets: 5,
            opportunityCost,
          }
        : {
            skillName: targetSkillName,
            remove: null,
            add: null,
            isOpenSocket: false,
            socketCount: linkedSupports.length,
            nextSocket: linkedSupports.length,
            maxSockets: 5,
            opportunityCost: null,
          };
      const removedNodeNames = (res.removedNodes || [])
        .map((id) => getNodeInfo(id, build?.cls, build)?.name)
        .filter(Boolean);
      const pointExpense = {
        kind: (res.removedNodes || []).length > 0 ? "swap" : "add",
        addedCount: (res.addedNodes || []).length,
        removedCount: (res.removedNodes || []).length,
        removedNames: removedNodeNames,
      };

      // Honest 1-line plain-English verdict
      const pkgLabel = chosenSupport
        ? `${chosenSupport} + ${cluster.anchorName}`
        : `${cluster.anchorName} cluster`;
      const signed = (v) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(1)}%`;
      const physShare = Math.round(res.breakdown.effectiveShares?.physical || 0);
      let why = "";
      if (m === "impale" && res.breakdown.potentialImpaleDps > 0 && res.simulated.impaleDps === 0) {
        why = `${def.label} package adds ${signed(dpsPct)} active DPS (+${res.breakdown.potentialImpaleDps} potential) — needs a 2nd non-Impaling attack or companion to extract`;
      } else if (m === "impale" && dpsPct <= 0 && physShare < 50) {
        why = `${def.label} package loses (${signed(dpsPct)} DPS) because ${res.breakdown.skillName} is only ${physShare}% Physical`;
      } else if (m === "combo") {
        const cAfter = res.breakdown.effectiveCombo?.after || 0;
        why = res.beatsBaseline
          ? `${pkgLabel} (${cluster.pointCost} pts) scales Combo to ${cAfter} stacks/cast for ${signed(dpsPct)} DPS (${signed(dpsPctPerPoint)}/pt)`
          : `${pkgLabel} loses (${signed(dpsPct)} DPS) vs current support setup at ${cAfter} Combo stacks`;
      } else if (m === "blind") {
        const upPct = Math.round((Number(derivedUptime) || 0) * 100);
        why = res.beatsBaseline
          ? `${pkgLabel} (${cluster.pointCost} pts) reaches ${upPct}% Blind uptime for ${signed(dpsPct)} DPS and ${signed(ehpPct)} EHP`
          : `${pkgLabel} (${upPct}% Blind uptime) yields ${signed(dpsPct)} DPS and ${signed(ehpPct)} EHP`;
      } else if (res.beatsBaseline) {
        const upText =
          typeof derivedUptime === "number" && derivedUptime > 0 && derivedUptime <= 1
            ? ` at ${Math.round(derivedUptime * 100)}% uptime`
            : "";
        why = `${pkgLabel} (${cluster.pointCost} pts)${upText} yields ${signed(dpsPct)} DPS (${signed(dpsPctPerPoint)}/pt)${ehpPct >= 1 ? ` and ${signed(ehpPct)} EHP` : ""}`;
      } else {
        why = `${pkgLabel} loses (${signed(dpsPct)} DPS) compared to keeping ${supportSwap.remove || "current setup"}`;
      }

      candidates.push({
        mechanic: m,
        title: pkgLabel,
        beatsCurrent: res.beatsBaseline,
        dpsDelta: res.delta.dpsDelta,
        dpsPct,
        dpsPctPerPoint,
        ehpDelta: res.delta.ehpDelta,
        ehpPct,
        maxHitDelta: res.delta.maxHitDelta,
        pointCost: cluster.pointCost,
        netPointDelta: res.netPointDelta,
        pointExpense,
        skillName: targetSkillName,
        supportSwap,
        opportunityCost,
        clusterNodes: cluster.clusterNodes,
        addedNodes: res.addedNodes,
        removedNodes: res.removedNodes,
        derivedUptime,
        warnings: res.warnings,
        why,
      });
    }

    candidates.sort(
      (a, b) =>
        (b.beatsCurrent ? 1 : 0) - (a.beatsCurrent ? 1 : 0) ||
        (b.dpsPct + b.ehpPct * 0.35) - (a.dpsPct + a.ehpPct * 0.35) ||
        a.pointCost - b.pointCost,
    );

    return {
      skillIdx: safeSkillIdx,
      skillName: basePrimary?.profile?.name || targetGroup[0],
      maxHops,
      budgetMatched: budgetMatch,
      computedMs: +(nowMs() - t0).toFixed(2),
      evaluatedCount: candidates.length,
      packages: candidates.slice(0, limit),
    };
  }

  function createGraphHelpers(build) {
    const st = ensureReady();
    const { nodes, nodeList } = st;
    const roots = getBuildRoots(build);
    const nodeName = (id) => {
      const n = nodes[id];
      if (!n) return "";
      const d = (n.v && build?.cls && n.v[build.cls]) || n.d || [""];
      return d[0] || n.name || "";
    };
    const valid = (id) => isValidTraversalNode(nodes[id], build);
    function reachable(idSet) {
      const out = new Set();
      const q = roots.slice();
      for (let qi = 0; qi < q.length; qi++) {
        const cur = nodes[q[qi]];
        if (!cur) continue;
        for (const j of cur.e) {
          if (idSet.has(j) && valid(j) && !out.has(j)) {
            out.add(j);
            q.push(j);
          }
        }
      }
      return out;
    }
    function partition(ids) {
      const seen = new Set();
      const all = [];
      for (const rawId of ids || []) {
        const id = Number(rawId);
        if (Number.isInteger(id) && nodes[id] && !seen.has(id)) {
          seen.add(id);
          all.push(id);
        }
      }
      const bonus = [];
      const graphIds = [];
      for (const id of all) {
        if (!nodes[id].e || nodes[id].e.size === 0) bonus.push(id);
        else graphIds.push(id);
      }
      const connSet = reachable(new Set(graphIds));
      const connected = graphIds.filter((id) => connSet.has(id));
      const detached = graphIds.filter((id) => !connSet.has(id));
      return { bonus, connected, detached, preserved: bonus.concat(detached) };
    }
    function routesFrom(usedSet, limit, ascend = false) {
      const q = [...roots, ...usedSet].filter((i) => nodes[i] && Boolean(nodes[i].a) === ascend);
      const paths = new Map(q.map((i) => [i, []]));
      for (let qi = 0; qi < q.length; qi++) {
        const i = q[qi];
        const p = paths.get(i);
        if (p.length >= limit) continue;
        const cur = nodes[i];
        if (!cur) continue;
        for (const j of cur.e) {
          if (!paths.has(j) && valid(j) && Boolean(nodes[j].a) === ascend) {
            paths.set(j, p.concat(j));
            if (nodes[j].k !== "key") q.push(j);
          }
        }
      }
      const out = [];
      for (const p of paths.values()) {
        if (p.length) out.push(p);
      }
      return out;
    }
    return { nodes, nodeList, roots, nodeName, valid, reachable, partition, routesFrom };
  }

  function getGemCurve(name, kind = "") {
    if (!name || !Array.isArray(_state.gemCurves) || !_state.gemCurves.length) return null;
    getGemCurveMaps();
    const low = String(name).trim().toLowerCase();
    if (kind === "support") {
      return _supportCurveMap?.get(low) || _activeCurveMap.get(low) || null;
    }
    if (kind === "active") {
      return _activeCurveMap.get(low) || _supportCurveMap?.get(low) || null;
    }
    return _activeCurveMap.get(low) || _supportCurveMap?.get(low) || null;
  }

  // =========================================================================
  // 11. Build-Around Interaction Graph & Full Ascendancy Comparator (PR #14)
  // =========================================================================
  function searchInteractions(opts = {}) {
    const st = ensureReady();
    if (!st.interactionsMod) {
      return { kind: "interactions", total: 0, offset: 0, limit: 10, items: [] };
    }
    return st.interactionsMod.searchInteractions(st.interactions, opts);
  }

  function findInteractionChains(concept, opts = {}) {
    const st = ensureReady();
    if (!st.interactionsMod) {
      return { kind: "interactions", mode: "chains", concept: String(concept || ""), total: 0, limit: 8, chains: [] };
    }
    return st.interactionsMod.findInteractionChains(st.interactions, concept, opts);
  }

  function compareAscendancies(build, opts = {}) {
    const st = ensureReady();
    if (!st.interactionsMod) {
      throw new Error("InteractionsEngine is not loaded; include public/interactions-engine.js");
    }
    return st.interactionsMod.compareAscendancies(api, build, opts);
  }

  // =========================================================================
  // 12. Playability & Resource Reality Engine + Budget Rare/Rune Optimizer
  // =========================================================================
  function getPlayabilityData(st) {
    return {
      AtlasEngine: api,
      BuildEval: st.evalMod,
      gemCurves: st.gemCurves,
      affixes: st.affixes,
      runes: st.runes,
      bases: st.bases,
      items: st.items,
      tree: st.tree,
      gems: st.gems,
    };
  }

  function evaluatePlayability(build, opts = {}) {
    const st = ensureReady();
    if (!st.playabilityMod) {
      throw new Error("AtlasPlayability is not loaded; include public/playability.js");
    }
    return st.playabilityMod.evaluatePlayability(build, getPlayabilityData(st), opts);
  }

  function findRareTargets(build, opts = {}) {
    const st = ensureReady();
    if (!st.playabilityMod) {
      throw new Error("AtlasPlayability is not loaded; include public/playability.js");
    }
    return st.playabilityMod.findRareTargets(build, getPlayabilityData(st), opts);
  }

  // =========================================================================
  // 13. Context-Aware Dual Weapon Set Split Optimizer
  // =========================================================================

  function suggestWeaponSetPresets(build, skillsInfo, hasWeapon2) {
    const presets = [];
    const damageSkills = skillsInfo.filter((s) => !s.isBuffLike);
    const activeBuffs = skillsInfo.filter(
      (s) => s.isBuffLike && s.kind !== "herald" && s.kind !== "aura" && s.kind !== "persistent",
    );
    const curseMarkSkills = skillsInfo.filter(
      (s) =>
        s.kind === "curse" ||
        s.kind === "mark" ||
        /curse|mark|exposure|hypothermia|vulnerability|flammability|conductivity|despair|enfeeble|temporal|pounce|lunar assault/i.test(
          s.name,
        ),
    );
    const warcrySkills = skillsInfo.filter((s) => s.kind === "warcry" || /cry\b|roar\b|blessing/i.test(s.name));

    const namesOf = (idxs) =>
      idxs
        .map((i) => skillsInfo.find((s) => s.skillIdx === i)?.name)
        .filter(Boolean)
        .slice(0, 3)
        .join(", ");

    // Preset 1: Clear / Freeze on Set I, Boss Finisher / Burst on Set II
    if (damageSkills.length >= 2) {
      const finisherScore = (s) => {
        const nm = s.name.toLowerCase();
        let sc = 0;
        if (/cross slash|rend|hammer of the gods|sunder|perfect strike|comet|snipe|plasma|falling thunder|bell|tempest|detonate|slam|discharge/i.test(nm)) sc += 5;
        if (/shred|lunar assault|ice strike|spark|lightning arrow|mace strike|cleave|frostbolt/i.test(nm)) sc -= 3;
        if (s.rotWeight > 0 && s.rotWeight <= 45) sc += 2;
        if (s.skillIdx > 0) sc += 1;
        return sc;
      };
      const sortedDmg = damageSkills.slice().sort((a, b) => finisherScore(b) - finisherScore(a));
      const set2Count = damageSkills.length >= 3 ? Math.min(2, Math.floor(damageSkills.length / 2)) : 1;
      const set2Dmg = sortedDmg.slice(0, set2Count).map((s) => s.skillIdx);
      const set2Set = new Set(set2Dmg);
      const set1Dmg = damageSkills.filter((s) => !set2Set.has(s.skillIdx)).map((s) => s.skillIdx);
      const leadFinisher = skillsInfo.find((s) => s.skillIdx === set2Dmg[0])?.name || "Boss skill";
      presets.push({
        id: "boss_finisher",
        label: `Boss finisher (${leadFinisher}) on Set II`,
        summary: `Set I: ${namesOf(set1Dmg)} · Set II: ${namesOf(set2Dmg)}`,
        set1Skills: set1Dmg,
        set2Skills: set2Dmg,
      });
    }

    // Preset 2: Attacks/Spells on Set I, Buffs & Warcries on Set II
    const buffSet2List = [...new Set([...warcrySkills, ...activeBuffs].map((s) => s.skillIdx))];
    if (buffSet2List.length && damageSkills.length) {
      const s2Set = new Set(buffSet2List);
      const s1List = damageSkills.filter((s) => !s2Set.has(s.skillIdx)).map((s) => s.skillIdx);
      if (s1List.length) {
        presets.push({
          id: "buff_warcry",
          label: `Buffs & Warcries (${namesOf(buffSet2List)}) on Set II`,
          summary: `Set I: ${namesOf(s1List)} · Set II: ${namesOf(buffSet2List)}`,
          set1Skills: s1List,
          set2Skills: buffSet2List,
        });
      }
    }

    // Preset 3: Primary DPS on Set I, Curse / Mark / Setup on Set II
    const setupList = curseMarkSkills.map((s) => s.skillIdx);
    if (setupList.length && damageSkills.length) {
      const s2Set = new Set(setupList);
      const s1List = damageSkills.filter((s) => !s2Set.has(s.skillIdx)).map((s) => s.skillIdx);
      if (s1List.length && !presets.some((p) => JSON.stringify(p.set2Skills) === JSON.stringify(setupList))) {
        presets.push({
          id: "curse_exposure",
          label: `Curse / Setup (${namesOf(setupList)}) on Set II`,
          summary: `Set I: ${namesOf(s1List)} · Set II: ${namesOf(setupList)}`,
          set1Skills: s1List,
          set2Skills: setupList,
        });
      }
    }

    // Preset 4: Dual Weapons (when Weapon II is equipped)
    if (hasWeapon2 && skillsInfo.length >= 2) {
      const s1 = [skillsInfo[0].skillIdx];
      const s2 = [skillsInfo[1].skillIdx];
      if (!presets.some((p) => JSON.stringify(p.set1Skills) === JSON.stringify(s1) && JSON.stringify(p.set2Skills) === JSON.stringify(s2))) {
        presets.push({
          id: "dual_weapons",
          label: `Weapon I (${skillsInfo[0].name}) vs Weapon II (${skillsInfo[1].name})`,
          summary: `Set I: ${skillsInfo[0].name} · Set II: ${skillsInfo[1].name}`,
          set1Skills: s1,
          set2Skills: s2,
        });
      }
    }

    // Fallback for single-skill builds
    if (!presets.length && skillsInfo.length >= 1) {
      presets.push({
        id: "single_swap",
        label: `Clear (${skillsInfo[0].name}) on Set I · Boss / Utility on Set II`,
        summary: `Set I: ${skillsInfo[0].name} · Set II: Defensive / Boss swap`,
        set1Skills: [skillsInfo[0].skillIdx],
        set2Skills: [],
      });
    }

    return presets.slice(0, 4);
  }

  function optimizeWeaponSets(build, opts = {}) {
    const t0 = nowMs();
    const st = ensureReady();
    const BE = st.evalMod;
    const nodes = st.nodes;
    const metric = opts.metric === "dps" || opts.metric === "ehp" ? opts.metric : "combined";
    const ehpWeight = metric === "dps" ? 0 : metric === "ehp" ? 1 : 0.35;
    const limit = Math.max(1, Math.min(10, Math.round(Number(opts.limit) || 6)));

    const rawBuild = cloneBuildSafe(build);
    const cap = rules.weaponSetLimit(rawBuild);
    const paid = pool => rules.paidSetPoints(pool,nodes);
    const sharedSetInit = new Set(rawBuild.ids || []);
    const cleanWsIds = (arr, blocked) => {
      const out = [];
      const seen = new Set();
      for (const x of Array.isArray(arr) ? arr : []) {
        const id = Number(x);
        if (!Number.isInteger(id) || seen.has(id) || blocked.has(id)) continue;
        const n = nodes[id];
        if (!rules.isWeaponSetEligibleNode(n) || (!rules.weaponMastery(n) && paid(out)>=cap)) continue;
        seen.add(id);
        out.push(id);
      }
      return out;
    };
    rawBuild.set1 = cleanWsIds(rawBuild.set1, sharedSetInit);
    rawBuild.set2 = cleanWsIds(rawBuild.set2, new Set([...sharedSetInit, ...rawBuild.set1]));

    const playstyle = BE.getPlaystyle(rawBuild);
    const rotMap = new Map();
    for (const r of playstyle.rotation || []) {
      if (r && r.weight > 0) rotMap.set(r.skillIdx, r.weight);
    }
    const skills = Array.isArray(rawBuild.skills) ? rawBuild.skills : [];
    const skillsInfo = skills.map((grp, idx) => {
      const role = BE.classifySkillRole(grp);
      const ws = BE.getSkillWeaponSet(rawBuild, idx);
      return {
        skillIdx: idx,
        name: String(grp?.[0] || `Skill ${idx + 1}`),
        kind: role.kind,
        isBuffLike: role.isBuffLike,
        rotWeight: rotMap.get(idx) || 0,
        weaponSet: ws,
      };
    });
    const hasWeapon2 = BE.hasWeaponSet2Gear(rawBuild);
    const presets = suggestWeaponSetPresets(rawBuild, skillsInfo, hasWeapon2);
    const currentUsage = {
      shared: rawBuild.ids.length,
      set1: paid(rawBuild.set1),
      set2: paid(rawBuild.set2),
      cap,
    };

    // Determine explicit skill assignments from opts, preset, or build
    const presetId = opts.preset || opts.presetId || null;
    let chosenPreset = null;
    if (presetId) {
      chosenPreset =
        presets.find((p) => p.id === presetId) ||
        presets.find((p) => p.label.toLowerCase().includes(String(presetId).toLowerCase())) ||
        null;
    }

    const hasExplicitOptSkills =
      (Array.isArray(opts.set1Skills) && opts.set1Skills.length > 0) ||
      (Array.isArray(opts.set2Skills) && opts.set2Skills.length > 0);
    const buildSet1Skills = skillsInfo.filter((s) => s.weaponSet === "set1").map((s) => s.skillIdx);
    const buildSet2Skills = skillsInfo.filter((s) => s.weaponSet === "set2").map((s) => s.skillIdx);
    const hasBuildSplit =
      (buildSet1Skills.length > 0 && buildSet2Skills.length > 0) ||
      (buildSet2Skills.length > 0 && skillsInfo.length >= 2) ||
      (buildSet1Skills.length > 0 && (hasWeapon2 || rawBuild.set2.length > 0));

    // Context-Aware Ambiguity Check: ask human with smart build-specific presets before blind splitting
    if (!hasExplicitOptSkills && !chosenPreset && !hasBuildSplit && !opts.forceRun) {
      const hintParts = presets.slice(0, 2).map((p) => p.label);
      const question =
        skillsInfo.length <= 1 && !hasWeapon2
          ? "Only one active skill is present with no Weapon II equipped — should Weapon Set II specialize for boss burst/debuffs or defensive swap?"
          : `Which skills should use Weapon Set II? Assign skills below or pick a preset (${hintParts.join(" · ")}) before splitting up to ${cap} Weapon Set points.`;
      return {
        needsContext: true,
        build: rawBuild.name || "Build",
        question,
        skills: skillsInfo,
        presets,
        hasWeapon2,
        currentUsage,
        plans: [],
        computedMs: Math.round(nowMs() - t0),
      };
    }

    // Apply resolved per-skill Weapon Set assignments on a working copy (never mutating caller's build)
    const workBuild = cloneBuildSafe(rawBuild);
    if (!Array.isArray(workBuild.skillMeta)) workBuild.skillMeta = [];
    const applyAssignments = (s1List, s2List) => {
      const s1Set = new Set((s1List || []).map(Number).filter((i) => Number.isInteger(i) && i >= 0 && i < skills.length));
      const s2Set = new Set((s2List || []).map(Number).filter((i) => Number.isInteger(i) && i >= 0 && i < skills.length));
      for (let i = 0; i < skills.length; i++) {
        const ws = s2Set.has(i) ? "set2" : s1Set.has(i) ? "set1" : "both";
        workBuild.skillMeta[i] = { ...(workBuild.skillMeta[i] || {}), weaponSet: ws };
      }
    };
    if (hasExplicitOptSkills) {
      applyAssignments(opts.set1Skills || [], opts.set2Skills || []);
    } else if (chosenPreset) {
      applyAssignments(chosenPreset.set1Skills, chosenPreset.set2Skills);
    } else {
      // Ensure unassigned damage skills default cleanly to set1 if set2 skills exist
      const s1 = buildSet1Skills.length
        ? buildSet1Skills
        : skillsInfo.filter((s) => !s.isBuffLike && !buildSet2Skills.includes(s.skillIdx)).map((s) => s.skillIdx);
      applyAssignments(s1, buildSet2Skills);
    }

    const resolvedSkills = skillsInfo.map((s) => ({
      ...s,
      weaponSet: BE.getSkillWeaponSet(workBuild, s.skillIdx),
    }));
    const set2SkillIdxs = resolvedSkills.filter((s) => s.weaponSet === "set2").map((s) => s.skillIdx);
    const set1DmgIdxs = resolvedSkills.filter((s) => s.weaponSet === "set1" && !s.isBuffLike).map((s) => s.skillIdx);
    const set2DmgIdxs = resolvedSkills.filter((s) => s.weaponSet === "set2" && !s.isBuffLike).map((s) => s.skillIdx);
    const set2BuffOnly = set2SkillIdxs.length > 0 && set2DmgIdxs.length === 0;
    const set2Roles = new Set(resolvedSkills.filter((s) => s.weaponSet === "set2").map((s) => s.kind));

    // Compare against the rotation Apply keeps, even when it omits one set.
    const workPlaystyle = BE.normalizePlaystyle(playstyle, workBuild);

    // Build focused Set I & Set II fast-baseline playstyles for <100ms branch screening
    const psSet1 = {
      ...workPlaystyle,
      rotation: set1DmgIdxs.length
        ? set1DmgIdxs.map((idx) => ({ skillIdx: idx, weight: Math.round(100 / set1DmgIdxs.length) }))
        : workPlaystyle.rotation,
    };
    const psSet2 = {
      ...workPlaystyle,
      rotation: set2DmgIdxs.length
        ? set2DmgIdxs.map((idx) => ({ skillIdx: idx, weight: Math.round(100 / set2DmgIdxs.length) }))
        : workPlaystyle.rotation,
    };

    const baseRot = BE.evaluateRotation(rawBuild, {
      source: "combined",
      playstyle: workPlaystyle,
      usePlaystyle: true,
    });
    const base1 = BE.getFastBaseline(workBuild, {
      source: "combined",
      set: "I",
      playstyle: psSet1,
      strictSet: true,
    });
    const base2 = BE.getFastBaseline(workBuild, {
      source: "combined",
      set: "II",
      allowLockedWeaponFallback: true,
      playstyle: psSet2,
      strictSet: true,
    });

    const baseSet1Dps = base1.rotation.dpsRaw || 0;
    const baseSet2Dps = base2.rotation.dpsRaw || 0;
    const baseRotDps = baseRot.dpsRaw || 0;
    const baseEhp1 = baseRot.set1?.defences?.ehp || baseRot.defences?.ehp || 1;
    const baseEhp2 = baseRot.set2?.defences?.ehp || baseRot.defences?.ehp || 1;
    const avgBreakdownDps = (rotObj, wsKey) => {
      let sum = 0, wSum = 0;
      for (const b of rotObj?.breakdown || []) {
        const assigned = b.assignedWeaponSet || b.weaponSet;
        if (assigned === wsKey || (wsKey === "set1" && assigned === "both")) {
          sum += (b.dpsRaw || 0) * (b.weight || 0);
          wSum += b.weight || 0;
        }
      }
      return wSum > 0 ? sum / wSum : 0;
    };
    const baseS1RotDps = avgBreakdownDps(baseRot, "set1");
    const baseS2RotDps = avgBreakdownDps(baseRot, "set2");

    // Score Set II buff/warcry/curse/exposure/duration/EHP utility value when Set II hosts utility/buff skills
    const utilityScoreOfNodes = (nodeIds) => {
      if (!set2BuffOnly) return 0;
      let sc = 0;
      for (const id of nodeIds) {
        const info = getNodeInfo(id, workBuild.cls, workBuild);
        const txt = (info?.stats || []).join(" ").toLowerCase();
        if (!txt) continue;
        if (set2Roles.has("warcry") && /warcry|empowered attack/i.test(txt)) sc += 3.2;
        if (set2Roles.has("curse") && /curse|hex/i.test(txt)) sc += 3.5;
        if (set2Roles.has("mark") && /\bmark\b|marked/i.test(txt)) sc += 3.2;
        if (/exposure/i.test(txt)) sc += 2.8;
        if (/skill effect duration|buff.*duration|warcry.*duration|curse.*duration|mark.*duration|charge duration|presence/i.test(txt)) sc += 2.6;
        if (/cooldown recovery/i.test(txt)) sc += 2.2;
        if (/area of effect/i.test(txt)) sc += 0.7;
        if (/maximum life|armour|evasion|energy shield|block|all elemental resistances/i.test(txt)) sc += 0.9;
      }
      return sc;
    };

    const { roots, reachable, partition, routesFrom } = createGraphHelpers(workBuild);
    const { connected, bonus, detached } = partition(workBuild.ids);
    const preservedSet = new Set([...bonus, ...detached]);
    const curSet1 = workBuild.set1.slice();
    const curSet2 = workBuild.set2.slice();
    const curSet1Set = new Set(curSet1);
    const curSet2Set = new Set(curSet2);
    const cap1Left = Math.max(0, cap - paid(curSet1));
    const cap2Left = Math.max(0, cap - paid(curSet2));
    const pairCap = Math.min(cap1Left, cap2Left);

    if (pairCap <= 0 || !connected.length) {
      return {
        needsContext: false,
        build: workBuild.name || "Build",
        presetUsed: chosenPreset?.id || null,
        skillAssignments: resolvedSkills,
        presets,
        hasWeapon2,
        currentUsage,
        base: {
          rotationDps: baseRot.dps,
          set1Dps: Math.round(baseSet1Dps),
          set2Dps: Math.round(baseSet2Dps),
          ehp: Math.round(baseEhp1),
        },
        plans: [],
        note: pairCap <= 0 ? `All ${cap} Weapon Set points are already allocated.` : "No connected passive nodes available to split.",
        computedMs: Math.round(nowMs() - t0),
      };
    }

    const usedShared = new Set(connected);
    const nodeName = (id) => getNodeInfo(id, workBuild.cls, workBuild)?.name || `#${id}`;
    const isMovableSharedNode = (id) => {
      const n = nodes[id];
      if (!rules.isWeaponSetEligibleNode(n)) return false;
      if (nodeName(id) === "Attribute") return false;
      const rec = BE.getFastNodeDelta(id, workBuild.cls, workPlaystyle, workBuild, false);
      if (n.k === "big" && rec?.unmodeled?.length > 0) return false;
      return true;
    };

    // Step 1: Enumerate removable Shared branches (1..5 pts)
    const maxBranch = Math.min(5, pairCap);
    const movableToSet1 = [];
    const movableToSet2 = [];
    const seenCutKey = new Set();
    const classRoots = roots.filter((id) => !nodes[id]?.a);

    for (const i of connected) {
      if (!isMovableSharedNode(i)) continue;
      const keep = new Set(usedShared);
      keep.delete(i);
      const left = reachable(keep);
      const cut = connected.filter((j) => !left.has(j));
      if (!cut.length || cut.length > maxBranch) continue;
      if (cut.some((j) => !isMovableSharedNode(j))) continue;
      const key = cut.slice().sort((a, b) => a - b).join(",");
      if (seenCutKey.has(key)) continue;
      seenCutKey.add(key);

      // Verify existing opposite weapon set stays connected to left + classRoots
      const keepsSetConnected = (wsIds) => {
        if (!wsIds.length) return true;
        const pool = new Set([...left, ...wsIds]);
        const r = reachable(pool);
        return wsIds.every((id) => r.has(id));
      };

      const ev1 = BE.evaluateTreeSwapFast(base1, cut, []);
      const ev2 = BE.evaluateTreeSwapFast(base2, cut, []);
      const cutUtil = utilityScoreOfNodes(cut);

      // Moving Shared -> Set I: Set I loses 0, Set II loses ev2 (+ cutUtil)
      if (keepsSetConnected(curSet2)) {
        const set2Loss = (set2BuffOnly ? ev2.ehpDeltaPct * 0.4 - cutUtil : ev2.dpsDeltaPct * (1 - ehpWeight) + ev2.ehpDeltaPct * ehpWeight);
        movableToSet1.push({
          cut,
          left,
          set2Loss,
          lossPerPt: set2Loss / cut.length,
        });
      }
      // Moving Shared -> Set II: Set II loses 0, Set I loses ev1
      if (keepsSetConnected(curSet1)) {
        const set1Loss = ev1.dpsDeltaPct * (1 - ehpWeight) + ev1.ehpDeltaPct * ehpWeight;
        movableToSet2.push({
          cut,
          left,
          set1Loss,
          lossPerPt: set1Loss / cut.length,
        });
      }
    }

    movableToSet1.sort((a, b) => b.lossPerPt - a.lossPerPt || b.cut.length - a.cut.length);
    movableToSet2.sort((a, b) => b.lossPerPt - a.lossPerPt || b.cut.length - a.cut.length);

    // Step 2: Score reachable candidate additions (1..maxBranch pts) for Set II and Set I
    const extractRoutes = (usedSet, blockedSet) => {
      const rawPaths = [];
      for (const add of routesFrom(usedSet, maxBranch, false)) {
        if (add.length < 1 || add.length > maxBranch) continue;
        if (
          add.some(
            (id) =>
              preservedSet.has(id) ||
              blockedSet.has(id) ||
              !nodes[id] ||
              nodes[id].a ||
              nodes[id].k === "key" ||
              nodes[id].k === "socket",
          )
        ) {
          continue;
        }
        rawPaths.push([add[add.length - 1], add]);
      }
      return rawPaths;
    };
    const scoreRouteBuckets = (rawPaths, targetBaseline, isSet2) => {
      const batch = BE.evaluateNodePathsBatch(targetBaseline, rawPaths);
      const buckets = new Map();
      for (let len = 1; len <= maxBranch; len++) buckets.set(len, []);
      for (let i = 0; i < rawPaths.length; i++) {
        const add = rawPaths[i][1];
        const b = batch[i];
        const utilBonus = isSet2 ? utilityScoreOfNodes(add) : 0;
        const score = isSet2 && set2BuffOnly
          ? b.ehpDeltaPct * 0.5 + b.dpsDeltaPct * 0.25 + utilBonus
          : b.dpsDeltaPct * (1 - ehpWeight) + b.ehpDeltaPct * ehpWeight + utilBonus * 0.5;
        if (score > 0.05) {
          buckets.get(add.length).push({ add, end: add[add.length - 1], score, dpsPct: b.dpsDeltaPct, ehpPct: b.ehpDeltaPct, utilBonus });
        }
      }
      for (const [len, list] of buckets.entries()) {
        list.sort((a, b) => b.score - a.score);
        const dedup = [];
        const seenEnd = new Set();
        for (const item of list) {
          if (seenEnd.has(item.end)) continue;
          seenEnd.add(item.end);
          dedup.push(item);
          if (dedup.length >= 16) break;
        }
        buckets.set(len, dedup);
      }
      return buckets;
    };

    const sameBaseGraph = curSet1.length === 0 && curSet2.length === 0;
    const sharedRoutes = sameBaseGraph ? extractRoutes(usedShared, curSet1Set) : null;
    const routesSet2 = sharedRoutes || extractRoutes(new Set([...connected, ...curSet2]), curSet1Set);
    const routesSet1 = sharedRoutes || extractRoutes(new Set([...connected, ...curSet1]), curSet2Set);
    const addBucketsSet2 = scoreRouteBuckets(routesSet2, base2, true);
    const addBucketsSet1 = set2BuffOnly ? new Map() : scoreRouteBuckets(routesSet1, base1, false);

    // Step 3: Pair equal-cost Shared moves + opposite-set investments (netPointDelta === 0)
    const rawCandidates = [];

    // Direction 1: Shared -> Set I, invest freed pts into Set II
    for (const m of movableToSet1.slice(0, 18)) {
      const cutSet = new Set(m.cut);
      const attachPool = new Set([...m.left, ...curSet2, ...classRoots]);
      const cands = addBucketsSet2.get(m.cut.length) || [];
      let picked = 0;
      for (const a of cands) {
        if (a.add.some((id) => cutSet.has(id) || curSet1Set.has(id))) continue;
        let connects = false;
        for (const nb of nodes[a.add[0]].e) {
          if (attachPool.has(nb)) {
            connects = true;
            break;
          }
        }
        if (!connects) continue;
        const est = a.score + m.set2Loss;
        if (est > 0.05) {
          rawCandidates.push({
            direction: "shared_to_set1_invest_set2",
            est,
            pointsSwapped: m.cut.length,
            set1MoveIds: m.cut,
            set2MoveIds: [],
            set1AddIds: [],
            set2AddIds: a.add,
            utilBonus: a.utilBonus,
          });
          if (++picked >= 3) break;
        }
      }
    }

    // Direction 2: Shared -> Set II, invest freed pts into Set I
    if (!set2BuffOnly) {
      for (const m of movableToSet2.slice(0, 14)) {
        const cutSet = new Set(m.cut);
        const attachPool = new Set([...m.left, ...curSet1, ...classRoots]);
        const cands = addBucketsSet1.get(m.cut.length) || [];
        let picked = 0;
        for (const a of cands) {
          if (a.add.some((id) => cutSet.has(id) || curSet2Set.has(id))) continue;
          let connects = false;
          for (const nb of nodes[a.add[0]].e) {
            if (attachPool.has(nb)) {
              connects = true;
              break;
            }
          }
          if (!connects) continue;
          const est = a.score + m.set1Loss;
          if (est > 0.05) {
            rawCandidates.push({
              direction: "shared_to_set2_invest_set1",
              est,
              pointsSwapped: m.cut.length,
              set1MoveIds: [],
              set2MoveIds: m.cut,
              set1AddIds: a.add,
              set2AddIds: [],
              utilBonus: 0,
            });
            if (++picked >= 2) break;
          }
        }
      }
    }

    rawCandidates.sort((a, b) => b.est - a.est);

    // Exact verification helper
    const verifyPlan = (cand) => {
      const moveSet = new Set([...cand.set1MoveIds, ...cand.set2MoveIds]);
      const nextSharedIds = workBuild.ids.filter((id) => !moveSet.has(id));
      const nextSet1Ids = [...new Set([...curSet1, ...cand.set1MoveIds, ...cand.set1AddIds])];
      const nextSet2Ids = [...new Set([...curSet2, ...cand.set2MoveIds, ...cand.set2AddIds])];
      if (paid(nextSet1Ids) > cap || paid(nextSet2Ids) > cap) return null;

      const testBuild = {
        ...workBuild,
        ids: nextSharedIds,
        set1: nextSet1Ids,
        set2: nextSet2Ids,
      };
      if (!rules.setsConnected(testBuild, nodes, roots, new Set(nextSharedIds))) return null;
      const rot = BE.evaluateRotation(testBuild, {
        source: "combined",
        playstyle: workPlaystyle,
        usePlaystyle: true,
      });
      const rotDps = rot.dpsRaw || 0;
      const rotDpsPct = baseRotDps > 0 ? +((rotDps / baseRotDps - 1) * 100).toFixed(2) : 0;
      const rotDpsDelta = Math.round(rotDps - baseRotDps);

      // Reuse exact Set I / Set II breakdown already computed inside evaluateRotation (zero extra aggregates!)
      const s1RotDps = avgBreakdownDps(rot, "set1");
      const s2RotDps = avgBreakdownDps(rot, "set2");
      const set1DpsPct = baseS1RotDps > 0 && s1RotDps > 0 ? +((s1RotDps / baseS1RotDps - 1) * 100).toFixed(2) : 0;
      const set2DpsPct = baseS2RotDps > 0 && s2RotDps > 0 ? +((s2RotDps / baseS2RotDps - 1) * 100).toFixed(2) : 0;

      const ehp1 = rot.set1?.defences?.ehp || rot.defences?.ehp || baseEhp1;
      const ehp2 = rot.set2?.defences?.ehp || rot.defences?.ehp || baseEhp2;
      const ehpPct = baseEhp1 > 0 ? +((ehp1 / baseEhp1 - 1) * 100).toFixed(2) : 0;
      const ehpSet2Pct = baseEhp2 > 0 ? +((ehp2 / baseEhp2 - 1) * 100).toFixed(2) : 0;

      const set1HighlightIds = [...cand.set1MoveIds, ...cand.set1AddIds];
      const set2HighlightIds = [...cand.set2MoveIds, ...cand.set2AddIds];
      const pickLabel = (ids) => {
        const big = ids.filter((id) => nodes[id]?.k === "big");
        const target = big.length ? big[big.length - 1] : ids[ids.length - 1];
        return target != null ? nodeName(target) : "branch";
      };
      const s1Label = pickLabel(set1HighlightIds);
      const s2Label = pickLabel(set2HighlightIds);

      const title =
        cand.direction === "combined"
          ? `Full ${cand.pointsSwapped}-pt Split: ${s1Label} (Set I) / ${s2Label} (Set II)`
          : cand.direction === "shared_to_set1_invest_set2"
            ? `Move ${s1Label} → Set I · Invest ${s2Label} in Set II`
            : `Move ${s2Label} → Set II · Invest ${s1Label} in Set I`;

      const utilScore = set2BuffOnly ? utilityScoreOfNodes(cand.set2AddIds) - utilityScoreOfNodes(cand.set1MoveIds) : 0;
      const rank =
        metric === "dps"
          ? rotDpsPct + (set2BuffOnly ? utilScore * 0.6 : 0)
          : metric === "ehp"
            ? Math.max(ehpPct, ehpSet2Pct) + rotDpsPct * 0.15
            : rotDpsPct * (1 - ehpWeight) + ((ehpPct + ehpSet2Pct) / 2) * ehpWeight + (set2BuffOnly ? utilScore * 0.5 : 0);

      const whyParts = [];
      if (cand.set1MoveIds.length && cand.set2AddIds.length) {
        whyParts.push(
          `Moves ${cand.set1MoveIds.length} Shared pt${cand.set1MoveIds.length === 1 ? "" : "s"} (${s1Label}) to Set I to free ${cand.set2AddIds.length} Set II pt${cand.set2AddIds.length === 1 ? "" : "s"} for ${s2Label} at 0 net points.`,
        );
      } else if (cand.set2MoveIds.length && cand.set1AddIds.length) {
        whyParts.push(
          `Moves ${cand.set2MoveIds.length} Shared pt${cand.set2MoveIds.length === 1 ? "" : "s"} (${s2Label}) to Set II to free ${cand.set1AddIds.length} Set I pt${cand.set1AddIds.length === 1 ? "" : "s"} for ${s1Label} at 0 net points.`,
        );
      }
      if (rotDpsPct > 0.05) whyParts.push(`Rotation DPS ${rotDpsPct > 0 ? "+" : ""}${rotDpsPct}%.`);
      if (set2DpsPct > 0.5 && !set2BuffOnly) whyParts.push(`Set II skills +${set2DpsPct}% DPS.`);
      if (set1DpsPct > 0.5) whyParts.push(`Set I skills +${set1DpsPct}% DPS.`);
      if (set2BuffOnly && utilScore > 0.5) whyParts.push(`Boosts Set II buff/debuff scaling (+${ehpSet2Pct}% Set II EHP).`);

      return {
        title,
        direction: cand.direction,
        pointsSwapped: cand.pointsSwapped,
        netPointDelta: 0,
        set1MoveIds: cand.set1MoveIds.slice(),
        set2MoveIds: cand.set2MoveIds.slice(),
        set1AddIds: cand.set1AddIds.slice(),
        set2AddIds: cand.set2AddIds.slice(),
        nextSharedIds,
        nextSet1Ids,
        nextSet2Ids,
        set1Names: set1HighlightIds.map(nodeName),
        set2Names: set2HighlightIds.map(nodeName),
        rotationDpsPct: rotDpsPct,
        rotationDpsDelta: rotDpsDelta,
        set1DpsPct,
        set2DpsPct,
        ehpPct,
        ehpSet2Pct,
        rank: +rank.toFixed(3),
        why: whyParts.join(" "),
        preview: {
          set1Ids: set1HighlightIds,
          set2Ids: set2HighlightIds,
        },
      };
    };

    const verified = [];
    const seenTargets = new Set();
    const seenTitles = new Set();
    const cutUseCount = new Map();
    let verifiedTries = 0;
    for (const cand of rawCandidates) {
      const targetKey = `${cand.direction}:${cand.set1AddIds.at(-1) || cand.set2AddIds.at(-1)}`;
      if (seenTargets.has(targetKey)) continue;
      const cutKey = String((cand.set1MoveIds.length ? cand.set1MoveIds : cand.set2MoveIds)[0]);
      if ((cutUseCount.get(cutKey) || 0) >= 2) continue;
      if (++verifiedTries > 8) break;
      const v = verifyPlan(cand);
      if (!v || seenTitles.has(v.title)) continue;
      if ((v.rotationDpsPct > 0 || v.ehpSet2Pct > 0 || (metric === "ehp" && v.ehpPct > 0)) &&
          (v.rank > 0.02 || v.rotationDpsPct > 0.05 || v.ehpSet2Pct > 0.5)) {
        seenTargets.add(targetKey);
        seenTitles.add(v.title);
        cutUseCount.set(cutKey, (cutUseCount.get(cutKey) || 0) + 1);
        verified.push(v);
      }
    }
    verified.sort((a, b) => b.rank - a.rank);

    // Optional Combined Multi-Branch Split Plan (bundles up to 3 disjoint positive plans within the build's paid set limit)
    if (verified.length >= 2) {
      const bundled = [];
      const usedMove = new Set();
      const usedAdd = new Set();
      let totalPts = 0;
      for (const p of verified) {
        if (totalPts + p.pointsSwapped > pairCap) continue;
        const mIds = [...p.set1MoveIds, ...p.set2MoveIds];
        const aIds = [...p.set1AddIds, ...p.set2AddIds];
        if (mIds.some((id) => usedMove.has(id) || usedAdd.has(id))) continue;
        if (aIds.some((id) => usedMove.has(id) || usedAdd.has(id))) continue;
        bundled.push(p);
        mIds.forEach((id) => usedMove.add(id));
        aIds.forEach((id) => usedAdd.add(id));
        totalPts += p.pointsSwapped;
        if (bundled.length >= 3) break;
      }
      if (bundled.length >= 2) {
        const combMoveSet = new Set(bundled.flatMap((p) => [...p.set1MoveIds, ...p.set2MoveIds]));
        const remShared = new Set(connected.filter((id) => !combMoveSet.has(id)));
        const remReach = reachable(remShared);
        if (remReach.size === remShared.size) {
          const combCand = {
            direction: "combined",
            pointsSwapped: totalPts,
            set1MoveIds: bundled.flatMap((p) => p.set1MoveIds),
            set2MoveIds: bundled.flatMap((p) => p.set2MoveIds),
            set1AddIds: bundled.flatMap((p) => p.set1AddIds),
            set2AddIds: bundled.flatMap((p) => p.set2AddIds),
          };
          // Verify both Set I and Set II stay connected to remShared + classRoots
          const s1Pool = new Set([...remShared, ...curSet1, ...combCand.set1MoveIds, ...combCand.set1AddIds]);
          const s2Pool = new Set([...remShared, ...curSet2, ...combCand.set2MoveIds, ...combCand.set2AddIds]);
          if (reachable(s1Pool).size === s1Pool.size && reachable(s2Pool).size === s2Pool.size) {
            const vComb = verifyPlan(combCand);
            if (vComb && vComb.rank > verified[0].rank + 0.05) {
              verified.unshift(vComb);
            }
          }
        }
      }
    }

    return {
      needsContext: false,
      build: workBuild.name || "Build",
      presetUsed: chosenPreset?.id || null,
      skillAssignments: resolvedSkills,
      presets,
      hasWeapon2,
      currentUsage,
      base: {
        rotationDps: baseRot.dps,
        set1Dps: Math.round(baseSet1Dps),
        set2Dps: Math.round(baseSet2Dps),
        ehp: Math.round(baseEhp1),
      },
      plans: verified.slice(0, limit),
      computedMs: Math.round(nowMs() - t0),
    };
  }

  // =========================================================================
  // 14. Unified ModIR, Unmodeled Detector, Split Context Eval & Swaps Helper
  // =========================================================================
  function buildIRFingerprint(build, st) {
    const safe = build && typeof build === "object" ? build : {};
    const gear = safe.gear && typeof safe.gear === "object" ? safe.gear : {};
    const gearSig = Object.keys(gear)
      .sort()
      .map((k) => {
        const raw = gear[k];
        const s = typeof raw === "string" ? raw : JSON.stringify(raw || "");
        let h = s.length;
        for (let i = 0; i < s.length; i++) {
          h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0;
        }
        return `${k}:${s.length}:${h}`;
      })
      .join("|");
    return [
      safe.name || "",
      safe.cls || "",
      safe.asc || "",
      safe.level || 0,
      Array.isArray(safe.ids) ? safe.ids.join(",") : "",
      Array.isArray(safe.set1) ? safe.set1.join(",") : "",
      Array.isArray(safe.set2) ? safe.set2.join(",") : "",
      JSON.stringify(safe.set3 || []),
      JSON.stringify(safe.variants || {}),
      JSON.stringify(safe.skills || []),
      JSON.stringify(safe.skillMeta || []),
      JSON.stringify(safe.skillDetails || []),
      gearSig, JSON.stringify(safe.activeSlots), JSON.stringify(safe.pobConfig),
      st.gemCurves?.length || 0,
      st.tags?.length || 0,
      st.affixes?.length || 0,
    ].join("#");
  }

  function compileBuildIR(build) {
    const st = ensureReady();
    if (!st.modIrMod || typeof st.modIrMod.compileBuildIR !== "function") {
      throw new Error("AtlasModIR is not loaded; include public/mod-ir.js before public/engine.js");
    }
    const key = buildIRFingerprint(build, st);
    if (_buildIRCache.has(key)) {
      return _buildIRCache.get(key);
    }
    const ir = st.modIrMod.compileBuildIR(build, {
      rules,
      tree: st.tree,
      gemCurves: st.gemCurves,
      bases: st.bases,
      items: st.items,
      affixes: st.affixes,
      runes: st.runes,
      tags: st.tags,
    });
    if (_buildIRCache.size >= 16) {
      const oldest = _buildIRCache.keys().next().value;
      _buildIRCache.delete(oldest);
    }
    _buildIRCache.set(key, ir);
    return ir;
  }

  function getUnmodeledMechanics(build) {
    const ir = compileBuildIR(build);
    return {
      count: ir.unmodeled.length,
      items: ir.unmodeled,
      compileMs: ir.stats?.compileMs || 0,
    };
  }

  function buildEvalViewForContext(state, buildIR) {
    const breakdown = Array.isArray(state?.rotation?.breakdown) ? state.rotation.breakdown : [];
    const skills = breakdown.map((b) => ({
      name: b.name,
      weight: Number(b.weightExact ?? b.weight) || 0,
      dps: Number(b.dpsRaw ?? b.dps) || 0,
      ailmentDps: b.ailmentDps,
    }));
    let aoeSum = 0;
    if (buildIR) {
      for (const list of [buildIR.passives, buildIR.items, buildIR.skills]) {
        for (const ent of list || []) {
          for (const eff of ent.effects || []) {
            if (eff.stat === "aoe" && typeof eff.value === "number" && Number.isFinite(eff.value)) {
              aoeSum += eff.value;
            }
          }
        }
      }
    }
    return {
      dps: Number(state?.offence?.dps) || 0,
      ehp: Number(state?.defences?.ehp) || 0,
      skill: state?.offence?.skill || "",
      skills,
      offence: state?.offence || {},
      defences: state?.defences || {},
      stats: {
        aoe: 100 + aoeSum,
        attackSpeed: Number(state?.offence?.hitsPerSec) || 0,
        dps: Number(state?.offence?.dps) || 0,
        ehp: Number(state?.defences?.ehp) || 0,
      },
    };
  }

  function evaluateWithContext(build, assumptions, opts = {}) {
    const st = ensureReady();
    if (!st.modIrMod || typeof st.modIrMod.evaluateContextAssumptions !== "function") {
      throw new Error("AtlasModIR is not loaded; include public/mod-ir.js before public/engine.js");
    }
    const baseState = opts.baseState || computeBuildState(build, opts);
    const buildIR = compileBuildIR(build);
    const assumpList = Array.isArray(assumptions)
      ? assumptions
      : Array.isArray(build?.contextAssumptions)
        ? build.contextAssumptions
        : [];
    const evalView = buildEvalViewForContext(baseState, buildIR);
    const proj = st.modIrMod.evaluateContextAssumptions(buildIR, evalView, assumpList);
    return {
      verified: proj.verified,
      contextDelta: proj.contextDelta,
      combined: proj.combined,
      unmodeled: buildIR.unmodeled,
      optInOptimizerReady: proj.optInOptimizerReady,
      includeContextInOptimizer: Boolean(build?.includeContextInOptimizer) && proj.optInOptimizerReady,
    };
  }

  function buildContextOptimizerAdjust(build, baseline) {
    if (!build || build.includeContextInOptimizer !== true) return null;
    const rawAssumps = Array.isArray(build.contextAssumptions) ? build.contextAssumptions : [];
    if (!rawAssumps.length) return null;
    const st = ensureReady();
    const modIr = st.modIrMod;
    if (!modIr) return null;

    const buildIR = compileBuildIR(build);
    const rot = baseline?.rotation;
    if (!rot || !baseline.profiles?.length) return null;
    const state = buildStateFromRotation(build, rot, baseline.evalOpts);
    const evalView = buildEvalViewForContext(state, buildIR);
    const proj = modIr.evaluateContextAssumptions(buildIR, evalView, rawAssumps, { optimizer: true });
    return proj.optInOptimizerReady ? proj.optimizerAdjust : null;
  }

  // Compare complete rotations. The single-node heatmap and its eight-hop
  // cache stay independent of this (more expensive) package search.
  function optimizeNetSwaps(build, opts = {}) {
    const st = ensureReady(), BE = st.evalMod;
    const { metric = "combined", budget = 10, maxHops = 12, limit = 8,
      wsMode = "shared", includeSustain = false } = opts;
    if (!["dps", "ehp", "combined"].includes(metric)) throw Error("Unsupported net_swaps metric");
    if (!Number.isInteger(budget) || budget < 2 || budget > 12)
      throw Error("net_swaps requires a numeric point budget (integer 2..12)");
    if (!Number.isInteger(maxHops) || maxHops < 1 || maxHops > 12) throw Error("net_swaps maxHops must be 1..12");
    if (!["shared","set1","set2"].includes(wsMode)) throw Error("net_swaps slot must be shared, set1 or set2");
    const wanted = new Set((opts.mechanics || []).map(normalizeMechanicFilter));
    const buildKey = JSON.stringify([build,st.gemCurves.length]);
    const fingerprint = JSON.stringify([metric,budget,maxHops,limit,wsMode,includeSustain,
      opts.skillIdx,[...wanted]]);
    const last = st.lastNetSearch;
    if (last?.buildKey === buildKey && last.fingerprint === fingerprint) return structuredClone(last.result);
    const { nodes, roots, nodeName } = createGraphHelpers(build);
    const ps = BE.getPlaystyle(build);
    const skillIdx = opts.skillIdx ?? ps.rotation?.[0]?.skillIdx ?? 0;
    const group = build.skills?.[skillIdx] || [];
    if (opts.skillIdx != null && (!Number.isInteger(skillIdx) || !group.length)) throw Error("Unknown skillIdx");
    const result = { mode:"net_swaps", metric, budget, maxHops, wsMode, skillIdx,
      skillName:group[0], recommendations:[] };
    const pool = wsMode === "shared" ? "ids" : wsMode;
    const painted = pool !== "ids";
    const owned = build[pool] || [];
    const score = (d, e) => metric === "dps" ? d : metric === "ehp" ? e : +(d*.65 + e*.35).toFixed(4);
    const values = ({dpsPct,dpsDelta,ehpPct,ehpDelta}) =>
      ({dpsPct,dpsDelta,ehpPct,ehpDelta,metricPct:score(dpsPct,ehpPct)});
    const byId = (a,b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    const key = ids => ids.slice().sort((a,b)=>a-b).join(",");
    const byScore = (a,b) => b.rank - a.rank || a.add.length - b.add.length || byId(a,b);
    const start = rules.passiveSpend(build,nodes);
    const cost = (add,cut=[]) => rules.passiveSpend({...build,
      [pool]:owned.filter(i=>!cut.includes(i)).concat(add)},nodes) - start;
    const spec = (addNodes, removeNodes=[], swapSupports=[]) => ({
      addNodes, removeNodes, swapSupports, autoPath:false, itemSwaps:{}, ...(painted && {wsMode}),
    });

    // Only the socket target changes with skillIdx. In particular do not
    // silently replace a multi-skill rotation with a single-skill preview.
    // A metric or budget change reuses exact package outcomes. Keep only
    // the last build and never share mutable result arrays with callers.
    const cache = last?.buildKey === buildKey ? last.cache : new Map();
    const parser = {shared:new Set(build.ids),parsed:new Map()};
    const finish = () => {
      st.lastNetSearch = {buildKey,fingerprint,cache,base,result:structuredClone(result)};
      return result;
    };
    let base = last?.buildKey === buildKey ? last.base : null;
    function simulate(packageSpec) {
      const id = JSON.stringify(packageSpec);
      if (cache.has(id)) {
        const row = cache.get(id);
        return {...values(row.res.delta),res:row.res,warnings:row.warnings,row};
      }
      let capture;
      const res = evaluatePackage(build, packageSpec, {
        _baseCache:base, _netParser:parser, _capturePackage:data => { capture = data; },
      });
      const { baseRot, simRot, nextBuild } = capture;
      base ||= {rot:baseRot};
      const { addNodes, removeNodes, swapSupports } = packageSpec;
      const changed = swapSupports[0];
      const warnings = [];
      if (!res.valid || res.addedNodes.length !== addNodes.length || res.removedNodes.length !== removeNodes.length)
        warnings.push(res.warnings[0] || "Check passive connectivity and point limits.");
      for (const issue of simRot.linkIssues || [])
        warnings.push("Check socket " + issue.name + " on " + issue.skill + " (" + issue.code + ").");
      for (const [i,g] of nextBuild.skills.entries())
        if (g.length>6 && rules.enabledGems(nextBuild,i).length>6)
          warnings.push("Disable extra gems on " + g[0] + " (six enabled sockets maximum).");
      for (const [set,p] of Object.entries(simRot.receipt.spiritBySet)) {
        if (p?.overBudget || p?.invalidCompanions) warnings.push("Reduce Spirit or Companion reservation on Set " + set + ".");
        if (p && (p.freeLife<=0 || p.reservedMana>p.totalMana)) warnings.push("Reduce Life or Mana reservation on Set " + set + ".");
      }
      if (changed?.add && (res.supportChanges[0].added !== changed.add ||
          !simRot.defences.links?.groups[changed.skillIdx]?.some(l=>l.name === changed.add && l.gem?.gemType === "support")))
        warnings.push("Support could not be linked.");
      // Audit only contenders, never a travel-only comparison or a losing
      // displacement. Cache the verdict without retaining its projected builds.
      const row = {res,warnings, audit:warnings.length ? null : {
        build:nextBuild,playstyle:simRot.playstyle,primarySet:simRot.primarySet,
      }};
      if (cache.size >= 256) cache.clear();
      cache.set(id,row);
      return {...values(res.delta),res,warnings,row};
    }
    function legal({row,warnings}) {
      if (row.audit) {
        const req = st.playabilityMod.auditRequirements(row.audit.build,row.audit,
          {BE,bases:st.bases,gemCurves:st.gemCurves,parser});
        row.audit=null;
        if (!req.met) warnings.push(...req.fixes);
        for (const set of Object.values(req.bySet)) {
          if (set.linkIssues.length) warnings.push("Check sockets on Set " + set.set + " (" + set.linkIssues[0].code + ").");
          if (set.legalSpirit.overBudget) warnings.push("Reduce Spirit reservation on Set " + set.set + ".");
        }
        if (!req.met && !warnings.length) warnings.push("Resolve equipment or gem requirements.");
      }
      return !warnings.length;
    }
    const zero = simulate(spec([]));
    if (!legal(zero)) {
      result.warnings = [...new Set(zero.warnings)];
      return finish();
    }
    // Hold derived states fixed only for screening. Re-derive the complete
    // rotation for each contender and its same-budget alternative.
    const baseline = BE.getFastBaseline(build, normalizeEvalOpts(build,{playstyle:base.rot.playstyle}));
    const fast = (cut,add) => {
      const v = BE.evaluateTreeSwapFast(baseline,cut,add,{wsMode,includeSustain});
      return score(v.dpsDeltaPct,v.ehpDeltaPct);
    };
    const blocked = new Set([...(build.set1 || []),...(build.set2 || []),...(build.set3 || [])]);
    const paths = rules.allocationPaths(build,nodes,roots,wsMode,false,null,maxHops);
    const routes = [];
    for (const [end,add] of paths) {
      const notable = ["big","key"].includes(nodes[end].k);
      if (!add.length || (add.length > 8 && !notable) || nodes[end].a ||
          add.some(i=>blocked.has(i) || nodes[i].k === "socket")) continue;
      routes.push({end,add,notable,id:key(add),points:cost(add)});
    }
    // A painted route still competes on the full rotation's defence set.
    const batch = {paintMode:wsMode,previewMode:baseline.primarySet==="II" ? "set2" : "set1"};
    // Reuse path scores across budget, metric and mechanic changes. Cache
    // only scores, never the sorted or filtered candidate array.
    const routeScores = (baseline.netScores ||= new Map());
    function scorePaths(entries) {
      const missing = entries.filter(([,add])=>!routeScores.has(wsMode+"/"+add));
      if (missing.length) {
        const rows = BE.evaluateNodePathsBatch(baseline,missing,batch);
        missing.forEach(([,add],i)=>routeScores.set(wsMode+"/"+add,rows[i]));
      }
      return entries.map(([,add])=>routeScores.get(wsMode+"/"+add));
    }
    const scores = scorePaths(routes.map(r=>[r.end,r.add]));
    const cap = rules.weaponSetLimit(build);
    const fits = (add,cut=[]) => !painted ||
      rules.paidSetPoints(owned,nodes) + rules.paidSetPoints(add,nodes) - rules.paidSetPoints(cut,nodes) <= cap;
    for (const [i,r] of routes.entries()) {
      const ev = scores[i];
      r.rank = score(ev.dpsDeltaPct,ev.ehpDeltaPct);
    }
    routes.sort(byScore);
    const affordable = routes.filter(r=>r.points<=budget && fits(r.add));
    const ordinary = affordable.filter(r=>r.add.length<=8);
    // A point budget is a ceiling. A cheaper legal path (including staying
    // put on a point-neutral pivot) can dominate spending every point.
    const baselines = new Map();
    function bestPath(points) {
      if (baselines.has(points)) return baselines.get(points);
      let best = {nodeIds:[],nodeNames:[],pointsCost:0,...values(zero)};
      for (const r of ordinary) {
        if (r.points > points) continue;
        if (r.rank <= best.metricPct) break;
        const v = simulate(spec(r.add));
        if (v.metricPct <= best.metricPct || !legal(v)) continue;
        best = {nodeIds:r.add,nodeNames:r.add.map(nodeName),pointsCost:v.res.netPointDelta,...values(v)};
        if (r.rank === v.metricPct) break;
      }
      baselines.set(points,best);
      return best;
    }

    const candidates = [], pending = new Map();
    function consider(kind, add, cut=[], swap=null, mechanic=null) {
      const packageSpec = spec(add,cut,swap ? [swap] : []);
      const v = simulate(packageSpec);
      if (v.metricPct <= 0 || v.warnings.length) return;
      // A bad cut must leave its shortlist slot open for the next pivot.
      if (cut.length && !legal(v)) return;
      const {res} = v, pointsCost = res.netPointDelta;
      if (pointsCost > budget) return;
      const best = bestPath(Math.max(0,pointsCost));
      if (!best) return;
      const advantage = {};
      for (const [k,n] of Object.entries(values(v))) advantage[k] = +(n-best[k]).toFixed(4);
      const removed = swap?.remove && simulate(spec([],[],[{skillIdx,remove:swap.remove}]));
      const warnings = res.warnings.slice();
      if (res.simulated.netMana < 0) warnings.push("Mana drains at this rotation's modeled rate.");
      if (advantage.metricPct < 0) warnings.push("The no-swap route wins at this budget.");
      const end = nodeName(add.at(-1));
      const prefix = swap ? (swap.remove ? "Replace " + swap.remove + " → " : "Link ") + swap.add + " + " :
        cut.length ? "Refund " + nodeName(cut[0]) + " → " :
        kind === "extended_horizon" ? "Extended horizon (" + add.length + " hops) · " : "";
      const id = [kind,wsMode,key(add),key(cut),swap?.skillIdx,swap?.remove,swap?.add].join("/");
      pending.set(id,v);
      const snapshot = ({dps,ehp,minMaxHit,netMana,freeSpirit}) => ({dps,ehp,minMaxHit,netMana,freeSpirit});
      candidates.push({
        id,kind,mechanic,title:prefix + end + " (" + pointsCost + (Math.abs(pointsCost) === 1 ? " pt)" : " pts)"),
        summary:add.map(nodeName).join(" → "), pointsCost, travelCost:add.length, hops:add.length,
        current:snapshot(res.baseline), candidate:snapshot(res.simulated),
        netGain:{...values(v),dpsPctPerPt:pointsCost>0 ? +(v.dpsPct/pointsCost).toFixed(2) : null,
          ehpPctPerPt:pointsCost>0 ? +(v.ehpPct/pointsCost).toFixed(2) : null},
        bestNoSwapBaseline:best, opportunityAdvantage:advantage, packageSpec,
        displaced:{supportRemoved:removed ? {skillIdx,name:swap.remove,
          standaloneDpsDeltaPct:removed.dpsPct, standaloneEhpDeltaPct:removed.ehpPct} : null,
          nodesRemoved:cut.map(id=>({id,name:nodeName(id)}))},
        assumptions:["Current rotation with derived uptimes", "Shortest connected routes up to eight hops for comparison",
          ...(swap ? [swap.add + " linked to " + group[0]] : [])], warnings,
      });
    }

    const defs = getMechanicRegistry().filter(d=>!wanted.size || wanted.has(d.id));
    const texts = new Map();
    function textOf(id) {
      if (!texts.has(id)) texts.set(id,rules.passiveData(nodes[id],build).slice(0,2).flat().join(" "));
      return texts.get(id);
    }
    const matches = (d,t) => d.matchRx.test(t) && !d.excludeRx?.test(t);
    const relevant = r => !wanted.size || defs.some(d=>matches(d,textOf(r.end))) ||
      (wanted.has("banner") && /Banner/i.test(textOf(r.end)));
    const focused = affordable.filter(relevant);
    // Only rank distant endpoints whose final point actually contributes.
    const distant = focused.filter(r=>r.add.length>8 && r.rank>0);
    const prefixes = scorePaths(distant.map(r=>[r.end,r.add.slice(0,-1)]));
    for (const [i,r] of distant.entries()) {
      const before = prefixes[i];
      if (r.rank > score(before.dpsDeltaPct,before.ehpDeltaPct)) consider("extended_horizon",r.add);
    }

    // A transferable effect can have zero marginal value in both directions.
    // Join the shortest paths to its source and payoff, paying overlaps once.
    const bundles = new Map();
    const queueBundle = (add,mechanic) => {
      if (add.length < 2 || add.length > maxHops || cost(add)>budget || !fits(add)) return;
      bundles.set(key(add),{add,mechanic});
    };
    for (const [id,mech,rx] of [[16150,"companions_minions",/Companions deal .*Damage/i],
      [36189,"banner",/Banner Skills/i]]) {
      if (wanted.size && !wanted.has(mech)) continue;
      if (id===36189 && (!build.ids.includes(id) || !build.variants?.[id])) continue;
      const anchor = paths.get(id) || [];
      if (!anchor.length && !build.ids.includes(id)) continue;
      for (const r of affordable.filter(r=>rx.test(textOf(r.end))).slice(0,6))
        queueBundle([...new Set([...r.add,...anchor])],mech);
    }
    for (const d of defs) {
      const local = affordable.filter(r=>matches(d,textOf(r.end)));
      const anchors = local.filter(r=>r.notable);
      const sources = local.filter(r=>d.enablerPatterns?.some(rx=>rx.test(textOf(r.end))));
      for (const a of anchors.slice(0,2)) {
        if (a.add.length<=8 && a.add.some(i=>d.enablerPatterns?.some(rx=>rx.test(textOf(i)))))
          queueBundle(a.add,d.id);
        for (const e of sources.slice(0,2)) queueBundle([...new Set([...e.add,...a.add])],d.id);
      }
    }
    for (const {add,mechanic} of bundles.values()) {
      if (!candidates.some(c=>key(c.packageSpec.addNodes)===key(add))) consider("passive_bundle",add,[],null,mechanic);
    }

    // The cheapest standalone displacement may disable the payoff. Price
    // every compatible enabled displacement with its endpoint and travel.
    const active = group.length ? rules.enabledGems(build,skillIdx) : [];
    const linked = active.slice(1);
    const removals = linked.length < 5 ? [undefined] : linked.filter(n=>getGemCurve(n,"support")?.gemType==="support");
    if (active.length) for (const d of defs) {
      const anchors = focused.filter(r=>r.notable && matches(d,textOf(r.end)));
      const payoffs = anchors.filter(r=>d.payoffPatterns?.some(rx=>rx.test(textOf(r.end))));
      const targets = (payoffs.length ? payoffs : anchors).slice(0,wanted.size ? 4 : 1);
      if (!targets.length) continue;
      const names = getSupportsForMechanic(d).filter(n=>!linked.includes(n) &&
        !/^(Blind|Potential|Splinter)$/i.test(n) && getGemCurve(n,"support")?.gemType==="support");
      let tried = 0;
      for (const add of names) {
        const replacements = removals.filter(name=>{
          const draft = cloneBuildSafe(build);
          const g = draft.skills[skillIdx];
          const idx = name ? g.indexOf(name,1) : -1;
          if (idx>0) g.splice(idx,1);
          g.push(add);
          rules.updateSupportDetails(draft,skillIdx,name,add);
          const links = BE.resolveBuildLinks(draft,{totalStr:Infinity,totalInt:Infinity,totalDex:Infinity},"I",Infinity);
          return !links.issues.some(i=>i.skillIdx===skillIdx) && links.groups[skillIdx].some(l=>l.name===add);
        });
        if (!replacements.length) continue;
        for (const r of targets) {
          let bestSwap, bestRank = 0;
          for (const remove of replacements) {
            const swap = {skillIdx,add,...(remove && {remove})};
            const v = simulate(spec(r.add,[],[swap]));
            if (v.metricPct <= bestRank || v.warnings.length) continue;
            const travel = simulate(spec(r.add.slice(0,-1),[],[swap]));
            if (v.metricPct > travel.metricPct && v.metricPct > simulate(spec(r.add)).metricPct && legal(v)) {
              bestRank = v.metricPct;
              bestSwap = swap;
            }
          }
          if (bestSwap) consider("support_swap_combo",r.add,[],bestSwap,d.id);
        }
        if (++tried >= (wanted.size ? 5 : 2)) break;
      }
    }

    // Cut all descendants stranded by a refund, retaining detached grants.
    // A path cannot use its own refund as the first connector.
    const all = new Set([...(build.ids || []),...owned]);
    const connected = rules.treeReachable(build,nodes,roots,all);
    const cuts = [];
    for (const id of owned) {
      if (!connected.has(id) || nodes[id].a) continue;
      const left = new Set(all);
      left.delete(id);
      const seen = rules.treeReachable(build,nodes,roots,left);
      const cut = owned.filter(i=>connected.has(i) && !seen.has(i));
      if (!cut.length || cut.length>maxHops || cut.some(i=>nodes[i].a || nodes[i].k==="socket")) continue;
      cuts.push({cut,seen,id:key(cut),unit:fast(cut,[])/cut.length});
    }
    const pivots = [];
    cuts.sort((a,b)=>b.unit-a.unit || byId(a,b));
    const options = routes.filter(relevant);
    for (const {cut,seen} of cuts.slice(0,12)) {
      const counts = new Map();
      for (const {add,id} of options) {
        const net = painted ? cost(add,cut) : add.length-cut.length, bucket = Math.min(1,net);
        const count = counts.get(bucket) || 0;
        if (net>budget || count >= (net<0 ? 1 : 3) || !fits(add,cut)) continue;
        if (![...nodes[add[0]].e].some(i=>seen.has(i)||roots.includes(i))) continue;
        const rank = fast(cut,add);
        pivots.push({add,cut,id:id+"/"+key(cut),rank,net});
        counts.set(bucket,count+1);
      }
    }
    const ends = new Set(), savings = new Set();
    for (const p of pivots.sort(byScore)) {
      const id = p.add.at(-1) + "/" + Math.sign(p.net);
      if (p.rank <= 0) continue;
      // Keep the best profitable route per refund size separately. A
      // longer purchase should not crowd every cheaper exchange out.
      if (p.net<0 ? savings.has(p.net) || savings.size>=4 : ends.has(id) || ends.size>=5) continue;
      const before = candidates.length;
      consider("tree_pivot",p.add,p.cut);
      if (before < candidates.length) {
        if (p.net<0) savings.add(p.net);
        else ends.add(id);
      }
    }
    candidates.sort((a,b)=>b.opportunityAdvantage.metricPct-a.opportunityAdvantage.metricPct ||
      b.netGain.metricPct-a.netGain.metricPct || a.pointsCost-b.pointsCost || byId(a,b));
    for (const row of candidates) {
      const v = pending.get(row.id);
      if (!v || !legal(v)) continue;
      pending.delete(row.id);
      result.recommendations.push(row);
      if (result.recommendations.length >= Math.min(26,Math.max(1,limit))) break;
    }
    return finish();
  }

  function findSwaps(build, opts = {}) {
    const st = ensureReady();
    const BE = st.evalMod;
    const metric = opts.metric === "dps" || opts.metric === "ehp" ? opts.metric : "combined";
    const ehpWeight =
      opts.ehpWeight != null && Number.isFinite(Number(opts.ehpWeight))
        ? Math.max(0, Math.min(1, Number(opts.ehpWeight)))
        : metric === "dps"
          ? 0
          : metric === "ehp"
            ? 1
            : 0.35;
    const limit = Math.max(1, Math.min(15, Math.round(Number(opts.limit) || 5)));

    const { nodes, nodeList, roots, nodeName, reachable, partition, routesFrom } = createGraphHelpers(build);
    const { bonus, connected, detached, preserved } = partition(build?.ids || []);
    const preservedSet = new Set(preserved);
    const playstyle = opts.playstyle ? BE.normalizePlaystyle(opts.playstyle, build) : BE.getPlaystyle(build);
    const rawBaseline = BE.getFastBaseline(build, {
      source: opts.source || "combined",
      set: opts.set || "I",
      playstyle,
      usePlaystyle: true,
    });
    const ctxAdj =
      opts.useContext !== false && build?.includeContextInOptimizer === true
        ? buildContextOptimizerAdjust(build, rawBaseline)
        : null;
    const baseline = ctxAdj ? { ...rawBaseline, _contextSkillAdjust: ctxAdj } : rawBaseline;
    const baseMinHit = rawBaseline.defences?.maxHit?.min ?? 0;
    const rankOf = (dpsPct, ehpPct) =>
      +(dpsPct * (1 - ehpWeight) + ehpPct * ehpWeight).toFixed(3);
    const readNode = (id) => {
      const rec = BE.getFastNodeDelta(id, build.cls, playstyle, build, false);
      return { unmodeled: rec?.unmodeled || [] };
    };
    const unmodeledOf = (ids) => {
      const out = [];
      for (const id of ids) {
        const u = readNode(id).unmodeled;
        for (const item of u) out.push(item.label || item.text);
      }
      return [...new Set(out)].slice(0, 4);
    };

    const used = new Set(connected);
    const hops = Math.min(12,Math.max(1,Number(opts.maxHops)||5));
    const cuts = [];
    for (const i of connected) {
      if (nodes[i].a) continue;
      const keep = new Set(used);
      keep.delete(i);
      const left = reachable(keep);
      const cut = connected.filter((j) => !left.has(j));
      if (
        cut.length > hops ||
        cut.some((j) => nodes[j].k === "socket" || nodes[j].a)
      ) {
        continue;
      }
      if (
        cut.some(
          (j) =>
            nodeName(j) === "Attribute" ||
            (nodes[j].k === "big" && readNode(j).unmodeled.length > 0),
        )
      ) {
        continue;
      }
      const ev = BE.evaluateTreeSwapFast(baseline, cut, []);
      const rk = rankOf(ev.dpsDeltaPct, ev.ehpDeltaPct);
      cuts.push({ cut, left, unit: rk / cut.length });
    }
    cuts.sort((a, b) => b.unit - a.unit || b.cut.length - a.cut.length);

    const addBuckets = new Map(Array.from({length:hops},(_,i)=>[i+1,[]]));
    for (const add of routesFrom(used, hops, false)) {
      if (
        add.length < 1 ||
        add.length > hops ||
        add.some((j) => preservedSet.has(j) || nodes[j].k === "socket")
      ) {
        continue;
      }
      const ev = BE.evaluateTreeSwapFast(baseline, [], add);
      const rScore = rankOf(ev.dpsDeltaPct, ev.ehpDeltaPct);
      if (rScore > -0.5) {
        addBuckets.get(add.length).push({ add, preRank: rScore, end: add.at(-1) });
      }
    }
    for (const [len, list] of addBuckets.entries()) {
      list.sort((a, b) => b.preRank - a.preRank);
      const dedup = [];
      const seenEnd = new Set();
      for (const item of list) {
        if (seenEnd.has(item.end)) continue;
        seenEnd.add(item.end);
        dedup.push(item);
        if (dedup.length >= 24) break;
      }
      addBuckets.set(len, dedup);
    }

    const classRootIds = nodeList.filter((n) => n.c.includes(build.cls)).map((n) => n.id);
    const swaps = [];
    for (const { cut, left } of cuts.slice(0, 22)) {
      const cutSet = new Set(cut);
      const leftRoots = new Set([...left, ...classRootIds]);
      const candidates = addBuckets.get(cut.length) || [];
      const best = [];
      for (const { add } of candidates) {
        if (add.some((j) => cutSet.has(j))) continue;
        let connectsToLeft = false;
        for (const nb of nodes[add[0]].e) {
          if (leftRoots.has(nb)) {
            connectsToLeft = true;
            break;
          }
        }
        if (!connectsToLeft) continue;
        const shared = new Set([...left, ...add]);
        if (reachable(shared).size !== shared.size || !rules.setsConnected(build, nodes, roots, shared)) continue;
        const ev = BE.evaluateTreeSwapFast(baseline, cut, add);
        const rank = rankOf(ev.dpsDeltaPct, ev.ehpDeltaPct);
        if (rank > 0.005) {
          best.push({
            rank,
            points: add.length,
            cut,
            add,
            dpsPct: ev.dpsDeltaPct,
            dpsDelta: ev.dpsDelta,
            ehpPct: ev.ehpDeltaPct,
            ehpDelta: ev.ehpDelta,
            maxHitMinDelta: subMaxHit(ev.defences?.maxHit?.min, baseMinHit),
            unmodeledRemoved: unmodeledOf(cut),
          });
        }
      }
      swaps.push(...best.sort((a, b) => b.rank - a.rank).slice(0, 3));
    }
    swaps.sort((a, b) => b.rank - a.rank);

    const uniqueByEnd = [];
    const seenTarget = new Set();
    for (const s of swaps) {
      const end = s.add.at(-1);
      if (seenTarget.has(end)) continue;
      seenTarget.add(end);
      uniqueByEnd.push({
        title: `${nodeName(s.cut[0])} → ${nodeName(end)}`,
        points: s.points,
        removeNodes: s.cut,
        addNodes: s.add,
        removeNames: s.cut.map(nodeName),
        addNames: s.add.map(nodeName),
        dpsPct: s.dpsPct,
        dpsDelta: s.dpsDelta,
        ehpPct: s.ehpPct,
        ehpDelta: s.ehpDelta,
        maxHitMinDelta: s.maxHitMinDelta,
        unmodeledRemoved: s.unmodeledRemoved,
      });
      if (uniqueByEnd.length >= limit) break;
    }

    return {
      mode: "swaps",
      build: build.name,
      metric,
      contextOptInActive: Boolean(ctxAdj),
      preservedBonusNodes: bonus.length,
      preservedDetachedNodes: detached.length,
      recommendations: uniqueByEnd,
    };
  }

  function findEnablerRecipe(build, skillIdx, supportName, opts = {}) {
    const st = ensureReady();
    if (!st.supportMod || !st.supportMod.findEnablerRecipe) return null;
    return st.supportMod.findEnablerRecipe(build, skillIdx, supportName, opts);
  }

  const api = {
    init,
    loadFromDisk,
    hasExtraData,
    ensureExtraData,
    ensureLibraries: ensureExtraData,
    getGemCurve,
    computeBuildState,
    computeBuildStatWeights,
    evaluateNodeDelta,
    computeNodePowerMap,
    rankPassiveNodes,
    findSwaps,
    optimizeNetSwaps,
    classifyPowerPercentiles,
    compileBuildIR,
    getUnmodeledMechanics,
    evaluateWithContext,
    buildContextOptimizerAdjust,
    evaluateItemSwap,
    deriveMechanics,
    evaluatePackage,
    findSynergyPackages,
    findEnablerRecipe,
    searchInteractions,
    findInteractionChains,
    compareAscendancies,
    evaluatePlayability,
    findRareTargets,
    optimizeWeaponSets,
    searchLibrary,
    getLibraryItem,
    parsePobXml,
    parsePobHeader: xml => pobDocument(xml, true).children.find(node=>node.tag==="Build")?.attrs,
    normalizeSlotName,
    getNodeInfo,
    JEWEL_DISTANCE_MULTIPLIER,
    jewelRadii,
    getNodesInJewelRadius,
    jewelSummary,
    rankJewelSockets,
    computePureRoute,
    variantVisible: rules.variantVisible,
    subMaxHit,
    extractItemName,
    createGraphHelpers,
    inferBuildContext: (build, options) => ensureReady().evalMod.buildContext(build, options),
    getBuildEval: () => ensureReady().evalMod,
    getSupportAdvisor: () => ensureReady().supportMod,
    getModIR: () => ensureReady().modIrMod,
    getData: () => {
      const st = ensureReady();
      return {
        tree: st.tree,
        nodes: st.nodes,
        nodeList: st.nodeList,
        gems: st.gems,
        items: st.items,
        bases: st.bases,
        classes: st.classes,
        affixes: st.affixes,
        mechanics: st.mechanics,
        tags: st.tags,
        tagsBySlot: st.tagsBySlot,
        runes: st.runes,
        gemCurves: st.gemCurves,
        interactions: st.interactions,
      };
    },
  };

  return api;
});
