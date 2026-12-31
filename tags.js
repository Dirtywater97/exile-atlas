// Exile Atlas Canonical PoE 2 1.0 Keyword Glossary, Passive Tree Tag Index & Interconnected Linker.
// Zero-DOM UMD module: works identically in Browser (window.AtlasTags) and Node.js (require('./public/tags.js')).
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root && typeof root === "object") {
    root.AtlasTags = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);
  const DIRECTIONAL_ROLES = ["enabler", "scaler", "payoff", "defense"];
  const DEFAULT_ROLE_BITS = { enabler: 1, scaler: 2, payoff: 4, defense: 8 };

  const COVERAGE_META = Object.assign(Object.create(null), {
    verified: {
      coverage: "verified",
      label: "Verified math",
      description: "Deterministically modeled in AtlasEngine DPS / EHP / Playability calculations.",
    },
    conditional: {
      coverage: "conditional",
      label: "Conditional state",
      description: "Auto-detected or Playstyle-gated combat state in MECHANIC_REGISTRY.",
    },
    unmodeled: {
      coverage: "unmodeled",
      label: "Tagged · Context only",
      description: "Tracked in the canonical Tag Graph & Context Adjustments; not yet in deterministic DPS math.",
    },
  });

  // Core PoE 2 mechanics eligible for Missing-Link Enabler <-> Payoff detection.
  // Excludes always-present structural tags (physical, attack, melee, life, armour, evasion, etc.).
  const CORE_TRACKED_MECHANICS = [
    "poison",
    "bleed",
    "ignite",
    "freeze",
    "shock",
    "electrocute",
    "armour_break",
    "heavy_stun",
    "pin",
    "rage",
    "glory",
    "endurance_charge",
    "frenzy_charge",
    "power_charge",
    "curse",
    "mark",
    "exposure",
    "withered",
    "impale",
  ];
  const CORE_TRACKED_SET = new Set(CORE_TRACKED_MECHANICS);

  // Playstyle state keys that indicate the player manually asserted a mechanic is active
  const MECHANIC_PLAYSTYLE_KEYS = Object.assign(Object.create(null), {
    poison: "enemyPoisoned",
    bleed: "enemyBleeding",
    ignite: "enemyIgnited",
    freeze: "enemyFrozen",
    shock: "enemyShocked",
    electrocute: "enemyElectrocuted",
    armour_break: "enemyArmourBroken",
    heavy_stun: "enemyStunned",
    pin: "enemyPinned",
    rage: "rage",
    endurance_charge: "enduranceCharges",
    frenzy_charge: "frenzyCharges",
    power_charge: "powerCharges",
    curse: "enemyCursed",
    mark: "enemyMarked",
    exposure: "enemyExposed",
    withered: "witheredStacks",
    impale: "impaleChance",
  });

  // Natural hit-damage enablers in PoE 2 (e.g. Cold hit skills naturally build Freeze)
  const NATURAL_HIT_ELEMENT_FOR_MECHANIC = Object.assign(Object.create(null), {
    freeze: "cold",
    shock: "lightning",
    ignite: "fire",
    heavy_stun: "melee_or_phys",
  });

  // Fast rare-gear line enabler detectors so equipped rare weapons/rings/gloves count as enablers
  const RARE_GEAR_ENABLER_RX = Object.assign(Object.create(null), {
    poison: /\b(?:chance to poison|inflict(?:s|ing)? poison|poison on hit|always poison|hits? poison)\b/i,
    bleed: /\b(?:chance to (?:inflict )?bleed(?:ing)?|inflict(?:s|ing)? bleed(?:ing)?|bleed(?:ing)? on hit|always (?:inflict )?bleed)\b/i,
    ignite: /\b(?:chance to ignite|inflict(?:s|ing)? ignite|ignite on hit|flammability|always ignite)\b/i,
    freeze: /\b(?:inflict(?:s|ing)? freeze|contributes? to freeze|adds \d+ to \d+ cold damage)\b/i,
    shock: /\b(?:chance to shock|inflict(?:s|ing)? shock|shock on hit|adds \d+ to \d+ lightning damage)\b/i,
    electrocute: /\b(?:electrocute(?:s|ing)? (?:enemies|targets)|contributes? to electrocut(?:e|ion)|can electrocute|chance to electrocute)\b/i,
    armour_break: /\b(?:breaks? (?:\d+%? (?:of )?)?(?:enemy )?armour|fully break(?:s|ing)? armour|armour break on hit|chance to break armour)\b/i,
    heavy_stun: /\b(?:heavy stun(?:s|ning)?|crushing blow)\b/i,
    pin: /\b(?:contributes? to pin|can pin|chance to pin|builds? pin)\b/i,
    rage: /\b(?:gain(?:s|ing)? (?:\d+ )?rage|grant(?:s|ing)? (?:you )?(?:\d+ )?rage|rage on (?:hit|melee hit|kill|attack|block|crit))\b/i,
    glory: /\b(?:gain(?:s|ing)? (?:\d+ )?glory|build(?:s|ing)? glory|generat(?:e|es|ing) glory)\b/i,
    endurance_charge: /\b(?:gain(?:s|ing)? (?:an? |\d+ )?endurance charge|chance to gain an? endurance charge)\b/i,
    frenzy_charge: /\b(?:gain(?:s|ing)? (?:a |\d+ )?frenzy charge|chance to gain a frenzy charge)\b/i,
    power_charge: /\b(?:gain(?:s|ing)? (?:a |\d+ )?power charge|chance to gain a power charge)\b/i,
    curse: /\b(?:curse(?:s|ing)? (?:enemies|targets)|curse on hit|grants skill:.*(?:despair|elemental weakness|enfeeble|temporal chains|vulnerability|hypothermia|conductivity|flammability))\b/i,
    mark: /\b(?:mark(?:s|ing)? (?:a |the )?(?:target|enemy)|grants skill:.*mark)\b/i,
    exposure: /\b(?:inflict(?:s|ing)? (?:fire |cold |lightning |elemental )?exposure|apply(?:ing)? (?:fire |cold |lightning |elemental )?exposure)\b/i,
    withered: /\b(?:inflict(?:s|ing)? wither(?:ed)?|chance to wither|wither(?:s|ing)? on hit)\b/i,
    impale: /\b(?:chance to impale|inflict(?:s|ing)? impale|impale on hit|hits? impale)\b/i,
  });

  const RARE_GEAR_PAYOFF_RX = Object.assign(Object.create(null), {
    poison: /\b(?:against poisoned|per poison|for each poison|consum(?:e|es|ing) poison)\b/i,
    bleed: /\b(?:against bleeding|per bleeding|consum(?:e|es|ing) bleed)\b/i,
    ignite: /\b(?:against ignited|consum(?:e|es|ing) ignite)\b/i,
    freeze: /\b(?:against frozen|consum(?:e|es|ing) freeze|shatter)\b/i,
    shock: /\b(?:against shocked|consum(?:e|es|ing) shock)\b/i,
    electrocute: /\b(?:against electrocuted|consum(?:e|es|ing) electrocut)\b/i,
    armour_break: /\b(?:against (?:enemies with )?(?:fully )?broken armour|consum(?:e|es|ing) (?:fully )?broken armour)\b/i,
    heavy_stun: /\b(?:against heavy stunned|consum(?:e|es|ing) heavy stun)\b/i,
    pin: /\b(?:against pinned|consum(?:e|es|ing) pin)\b/i,
    rage: /\b(?:per rage|while you have rage|spend(?:s|ing)? rage|consum(?:e|es|ing) rage)\b/i,
    glory: /\b(?:per glory|while you have glory|spend(?:s|ing)? glory|requires? glory)\b/i,
    endurance_charge: /\b(?:per endurance charge|consum(?:e|es|ing) (?:an? |all )?endurance charge)\b/i,
    frenzy_charge: /\b(?:per frenzy charge|consum(?:e|es|ing) (?:a |all )?frenzy charge)\b/i,
    power_charge: /\b(?:per power charge|consum(?:e|es|ing) (?:a |all )?power charge)\b/i,
    curse: /\b(?:against cursed|enemies you curse|per curse|consum(?:e|es|ing) (?:a )?curse)\b/i,
    mark: /\b(?:against marked|enemies you mark|consum(?:e|es|ing) (?:a )?mark)\b/i,
    exposure: /\b(?:against (?:enemies with )?exposure|against exposed)\b/i,
    withered: /\b(?:against withered|per withered)\b/i,
    impale: /\b(?:extract(?:s|ed|ing)? .*impale|per impale|against impaled)\b/i,
  });

  const GENERIC_SIGNATURE_EXCLUDE = new Set([
    "hits",
    "attributes",
    "strength",
    "dexterity",
    "intelligence",
    "recently",
    "weapon_set",
    "one_handed",
    "two_handed",
    "dual_wield",
  ]);

  const _state = {
    ready: false,
    patch: "PoE 2 1.0",
    provenance: "",
    categories: [],
    entries: [],
    byId: Object.create(null),
    byAlias: Object.create(null),
    matcherRx: null,
    nodeTagTable: [],
    nodeRoleBits: { ...DEFAULT_ROLE_BITS },
    nodeToTagIds: Object.create(null),
    nodeToTagRoles: Object.create(null),
    tagToNodeIds: Object.create(null),
    tagRoleToNodeIds: Object.create(null),
    nodeTagRoleCounts: Object.create(null),
    treeNodes: null,
    gems: [],
    items: [],
    mechanicsById: Object.create(null),
    // Lazy cross-domain caches built on first getTagLinks() query
    _skillIndex: null,
    _supportIndex: null,
    _uniqueIndex: null,
    _tagMatchRxCache: Object.create(null),
    // Optional external cross-domain indexes from PR #45 (gem-tags) & PR #46 (gear-tags)
    externalGemTags: null,
    externalGearTags: null,
    domains: Object.create(null),
  };

  // Canonical ID synonym bridge so external indexes or legacy callers using either
  // form ("critical_hit" <-> "critical", "chaos_damage" <-> "chaos", etc.) resolve cleanly.
  const ID_SYNONYMS = Object.assign(Object.create(null), {
    critical_hit: "critical",
    crit: "critical",
    physical_damage: "physical",
    fire_damage: "fire",
    cold_damage: "cold",
    lightning_damage: "lightning",
    chaos_damage: "chaos",
    elemental_damage: "elemental",
    aoe: "area_of_effect",
    area: "area_of_effect",
    bleeding: "bleed",
    chaining: "chain",
    wither: "withered",
    deflect: "deflection",
    dot: "damage_over_time",
  });

  function escHtml(v) {
    return String(v ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
  }

  function escapeRegex(s) {
    return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function normalizeKey(raw) {
    return String(raw || "")
      .trim()
      .toLowerCase()
      .replace(/[_-]+/g, " ")
      .replace(/\s+/g, " ");
  }

  function buildMatcher(entries) {
    const pairs = [];
    const byAlias = Object.create(null);
    for (const entry of entries) {
      if (!entry || !entry.id || UNSAFE_KEYS.has(entry.id)) continue;
      const aliases = Array.isArray(entry.aliases) ? entry.aliases : [];
      for (const a of aliases) {
        const clean = String(a || "").trim();
        if (!clean) continue;
        const low = clean.toLowerCase();
        if (!byAlias[low]) {
          byAlias[low] = entry.id;
          pairs.push({ alias: clean, lower: low, id: entry.id });
        }
      }
      const lblLow = String(entry.label || "").trim().toLowerCase();
      if (lblLow && !byAlias[lblLow]) {
        byAlias[lblLow] = entry.id;
      }
    }
    pairs.sort((a, b) => b.alias.length - a.alias.length || a.lower.localeCompare(b.lower));
    const rx = pairs.length
      ? new RegExp(`(?<![A-Za-z0-9_])(${pairs.map((p) => escapeRegex(p.alias)).join("|")})(?![A-Za-z0-9_])`, "gi")
      : null;
    return { rx, byAlias };
  }

  function getTagTextMatcher(tagId) {
    if (_state._tagMatchRxCache[tagId]) return _state._tagMatchRxCache[tagId];
    const entry = _state.byId[tagId];
    if (!entry) return null;
    const terms = new Set();
    if (entry.label) terms.add(entry.label);
    for (const a of entry.aliases || []) {
      if (a) terms.add(a);
    }
    const sorted = [...terms].sort((a, b) => b.length - a.length || a.localeCompare(b));
    if (!sorted.length) return null;
    const rx = new RegExp(`(?<![A-Za-z0-9_])(${sorted.map(escapeRegex).join("|")})(?![A-Za-z0-9_])`, "i");
    _state._tagMatchRxCache[tagId] = rx;
    return rx;
  }

  function init(opts = {}) {
    const glossary = opts.glossary || null;
    const nodeTags = opts.nodeTags || null;

    if (glossary) {
      const entries = Array.isArray(glossary.entries)
        ? glossary.entries
        : Array.isArray(glossary)
          ? glossary
          : [];
      _state.patch = glossary.patch || "PoE 2 1.0";
      _state.provenance = glossary.provenance || "";
      _state.categories = Array.isArray(glossary.categories) ? [...glossary.categories] : [];
      _state.entries = entries.map((e) => ({
        id: String(e.id),
        label: String(e.label || e.id),
        category: String(e.category || "Mechanic"),
        aliases: Array.isArray(e.aliases) ? [...e.aliases] : [String(e.label || e.id)],
        definition: String(e.definition || ""),
        related: Array.isArray(e.related) ? [...e.related] : [],
        mechanicIds: Array.isArray(e.mechanicIds) ? [...e.mechanicIds] : [],
        scalesWith: Array.isArray(e.scalesWith) ? [...e.scalesWith] : [],
        passiveCount: Number(e.passiveCount) || 0,
        engineCoverage:
          e.engineCoverage === "verified" || e.engineCoverage === "conditional" || e.engineCoverage === "unmodeled"
            ? e.engineCoverage
            : "unmodeled",
      }));
      _state.byId = Object.create(null);
      for (const e of _state.entries) {
        if (!UNSAFE_KEYS.has(e.id)) _state.byId[e.id] = e;
      }
      const { rx, byAlias } = buildMatcher(_state.entries);
      _state.matcherRx = rx;
      _state.byAlias = byAlias;
      _state._tagMatchRxCache = Object.create(null);
      _state.ready = _state.entries.length > 0;
    }

    if (nodeTags && typeof nodeTags === "object") {
      const table = Array.isArray(nodeTags.tags) ? nodeTags.tags : [];
      const roleBits =
        nodeTags.roleBits && typeof nodeTags.roleBits === "object"
          ? { ...DEFAULT_ROLE_BITS, ...nodeTags.roleBits }
          : { ...DEFAULT_ROLE_BITS };
      _state.nodeTagTable = table;
      _state.nodeRoleBits = roleBits;
      _state.nodeToTagIds = Object.create(null);
      _state.nodeToTagRoles = Object.create(null);
      _state.tagToNodeIds = Object.create(null);
      _state.tagRoleToNodeIds = Object.create(null);
      _state.nodeTagRoleCounts =
        nodeTags.tagRoleCounts && typeof nodeTags.tagRoleCounts === "object"
          ? nodeTags.tagRoleCounts
          : Object.create(null);
      const rawNodes = nodeTags.nodes && typeof nodeTags.nodes === "object" ? nodeTags.nodes : {};
      const rawMasks =
        nodeTags.nodeRoleMasks && typeof nodeTags.nodeRoleMasks === "object"
          ? nodeTags.nodeRoleMasks
          : null;
      for (const [nidStr, idxs] of Object.entries(rawNodes)) {
        if (UNSAFE_KEYS.has(nidStr) || !Array.isArray(idxs)) continue;
        const nid = Number(nidStr);
        const nidVal = Number.isFinite(nid) ? nid : nidStr;
        const masks = rawMasks && Array.isArray(rawMasks[nidStr]) ? rawMasks[nidStr] : null;
        const ids = [];
        const rolesForNode = Object.create(null);
        for (let i = 0; i < idxs.length; i++) {
          const idx = idxs[i];
          const tid = typeof idx === "number" ? table[idx] : String(idx || "");
          if (tid && !UNSAFE_KEYS.has(tid)) {
            ids.push(tid);
            if (!_state.tagToNodeIds[tid]) _state.tagToNodeIds[tid] = [];
            _state.tagToNodeIds[tid].push(nidVal);
            if (masks && typeof masks[i] === "number") {
              const mask = masks[i];
              const rList = [];
              for (const r of DIRECTIONAL_ROLES) {
                if (mask & roleBits[r]) {
                  rList.push(r);
                  if (!_state.tagRoleToNodeIds[tid]) {
                    _state.tagRoleToNodeIds[tid] = {
                      enabler: [],
                      scaler: [],
                      payoff: [],
                      defense: [],
                    };
                  }
                  _state.tagRoleToNodeIds[tid][r].push(nidVal);
                }
              }
              rolesForNode[tid] = rList;
            }
          }
        }
        _state.nodeToTagIds[nidStr] = ids;
        if (masks) _state.nodeToTagRoles[nidStr] = rolesForNode;
      }
    }

    if (opts.tree) {
      _state.treeNodes = opts.tree.nodes || opts.tree;
    }
    if (opts.gems) {
      _state.gems = Array.isArray(opts.gems) ? opts.gems : [];
      _state._skillIndex = null;
      _state._supportIndex = null;
    }
    if (opts.items) {
      _state.items = Array.isArray(opts.items) ? opts.items : [];
      _state._uniqueIndex = null;
    }
    if (opts.mechanics) {
      const list = Array.isArray(opts.mechanics)
        ? opts.mechanics
        : Array.isArray(opts.mechanics.mechanics)
          ? opts.mechanics.mechanics
          : [];
      _state.mechanicsById = Object.create(null);
      for (const m of list) {
        if (m && m.id && !UNSAFE_KEYS.has(m.id)) _state.mechanicsById[m.id] = m;
      }
    }
    if (opts.gemTags) registerGemTags(opts.gemTags);
    if (opts.gearTags) registerGearTags(opts.gearTags);

    return api;
  }

  function normalizeExternalTagIndex(doc, itemKeys) {
    if (!doc || typeof doc !== "object") return null;
    const tagTable = Array.isArray(doc.tags) ? doc.tags : null;
    const byTag = Object.create(null);
    const byItem = Object.create(null);
    const byItemLower = Object.create(null);
    const byTagRole = Object.create(null);
    const addLink = (itemName, rawTag) => {
      const resolved = getTag(rawTag);
      const tid = resolved ? resolved.id : String(rawTag || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
      if (!tid || UNSAFE_KEYS.has(tid)) return;
      if (!byTag[tid]) byTag[tid] = [];
      byTag[tid].push(itemName);
      const low = String(itemName).toLowerCase();
      if (!UNSAFE_KEYS.has(low)) {
        if (!byItem[low]) byItem[low] = [];
        byItem[low].push(tid);
      }
    };
    const decodeList = (arr) =>
      (Array.isArray(arr) ? arr : []).map((v) => (typeof v === "number" && tagTable ? tagTable[v] : v)).filter(Boolean);

    // Index entity records with tagRoles when present
    for (const key of itemKeys) {
      const mapObj = doc[key];
      if (!mapObj || typeof mapObj !== "object" || Array.isArray(mapObj)) continue;
      for (const [name, rec] of Object.entries(mapObj)) {
        if (UNSAFE_KEYS.has(name) || !rec || typeof rec !== "object") continue;
        const low = name.toLowerCase();
        if (!UNSAFE_KEYS.has(low)) {
          byItemLower[`${key}:${low}`] = { name, kind: key, rec };
          if (!byItemLower[low]) byItemLower[low] = { name, kind: key, rec };
        }
      }
    }

    if (doc.byTagRole && typeof doc.byTagRole === "object") {
      for (const [rawTag, roleMap] of Object.entries(doc.byTagRole)) {
        if (UNSAFE_KEYS.has(rawTag) || !roleMap || typeof roleMap !== "object") continue;
        const resolved = getTag(rawTag);
        const tid = resolved ? resolved.id : String(rawTag).trim().toLowerCase().replace(/[\s-]+/g, "_");
        if (!tid || UNSAFE_KEYS.has(tid)) continue;
        byTagRole[tid] = roleMap;
      }
    }

    if (doc.byTag && typeof doc.byTag === "object") {
      for (const [tid, items] of Object.entries(doc.byTag)) {
        if (UNSAFE_KEYS.has(tid)) continue;
        if (Array.isArray(items)) {
          for (const item of items) addLink(typeof item === "string" ? item : item?.name || "", tid);
        } else if (items && typeof items === "object") {
          for (const subArr of Object.values(items)) {
            if (!Array.isArray(subArr)) continue;
            for (const item of subArr) addLink(typeof item === "string" ? item : item?.name || "", tid);
          }
        }
      }
    } else {
      for (const key of itemKeys) {
        const mapObj = doc[key];
        if (!mapObj || typeof mapObj !== "object") continue;
        if (Array.isArray(mapObj)) {
          for (const rec of mapObj) {
            if (!rec || !rec.name) continue;
            for (const tid of decodeList(rec.tags)) addLink(rec.name, tid);
          }
        } else {
          for (const [name, rawTags] of Object.entries(mapObj)) {
            if (UNSAFE_KEYS.has(name)) continue;
            const tagsArr = Array.isArray(rawTags) ? decodeList(rawTags) : decodeList(rawTags?.tags);
            for (const tid of tagsArr) addLink(name, tid);
          }
        }
      }
    }
    return { raw: doc, byTag, byItem, byItemLower, byTagRole };
  }

  function registerGemTags(gemTagsDoc) {
    _state.externalGemTags = normalizeExternalTagIndex(gemTagsDoc, ["gems", "skills", "supports", "byName"]);
    return api;
  }

  function registerGearTags(gearTagsDoc) {
    _state.externalGearTags = normalizeExternalTagIndex(gearTagsDoc, ["uniques", "affixes", "runes", "items", "gear", "bases", "byName"]);
    return api;
  }

  function registerDomain(domainName, payload) {
    const k = String(domainName || "").trim().toLowerCase();
    if (!k || UNSAFE_KEYS.has(k)) return api;
    _state.domains[k] = payload || null;
    return api;
  }

  function isReady() {
    return _state.ready;
  }

  function getTag(idOrAlias) {
    if (!idOrAlias) return null;
    const raw = String(idOrAlias).trim();
    if (!raw || UNSAFE_KEYS.has(raw)) return null;
    if (_state.byId[raw]) return _state.byId[raw];
    const low = raw.toLowerCase();
    if (!UNSAFE_KEYS.has(low) && _state.byId[low]) return _state.byId[low];
    const snake = low.replace(/[\s-]+/g, "_");
    if (!UNSAFE_KEYS.has(snake) && _state.byId[snake]) return _state.byId[snake];
    if (!UNSAFE_KEYS.has(snake) && ID_SYNONYMS[snake] && _state.byId[ID_SYNONYMS[snake]]) {
      return _state.byId[ID_SYNONYMS[snake]];
    }
    const aliasHit = _state.byAlias[low] || _state.byAlias[normalizeKey(raw)];
    if (aliasHit && _state.byId[aliasHit]) return _state.byId[aliasHit];
    return null;
  }

  function getNodeTagIds(nodeId, cls) {
    const key = String(nodeId ?? "");
    if (!key || UNSAFE_KEYS.has(key)) return [];
    const variant = cls && _state.treeNodes?.[key]?.v?.[cls];
    if (variant) return extractTagIdsFromText(variant[1].join("\n"));
    const mapped = _state.nodeToTagIds[key];
    if (Array.isArray(mapped)) return mapped.slice();
    // Runtime fallback if node-tags.json wasn't provided but tree node is available
    const node = _state.treeNodes && _state.treeNodes[key];
    if (node && _state.matcherRx) {
      const stats = Array.isArray(node.stats)
        ? node.stats
        : Array.isArray(node.d) && Array.isArray(node.d[1])
          ? node.d[1]
          : [];
      return extractTagIdsFromText(stats.join("\n"));
    }
    return [];
  }

  function getNodeTags(nodeId, limit, cls) {
    const ids = getNodeTagIds(nodeId, cls);
    const entries = [];
    for (const id of ids) {
      const e = _state.byId[id];
      if (e) entries.push(e);
      if (limit && entries.length >= limit) break;
    }
    return entries;
  }

  function getNodeTagRoles(nodeId, tagId) {
    const key = String(nodeId ?? "");
    if (!key || UNSAFE_KEYS.has(key)) return [];
    const roleMap = _state.nodeToTagRoles[key];
    if (!roleMap) return [];
    if (tagId) {
      const resolved = getTag(tagId);
      const tid = resolved ? resolved.id : String(tagId).toLowerCase();
      return Array.isArray(roleMap[tid]) ? roleMap[tid].slice() : [];
    }
    const copy = Object.create(null);
    for (const [tid, list] of Object.entries(roleMap)) {
      copy[tid] = Array.isArray(list) ? list.slice() : [];
    }
    return copy;
  }

  function getTagCoverage(tagIdOrAlias) {
    const entry = getTag(tagIdOrAlias);
    if (!entry) return null;
    const cov = entry.engineCoverage || "unmodeled";
    const meta = COVERAGE_META[cov] || COVERAGE_META.unmodeled;
    return {
      tagId: entry.id,
      label: meta.label,
      coverage: meta.coverage,
      description: meta.description,
    };
  }

  function resolveNodeBrief(nid) {
    const n = _state.treeNodes && (_state.treeNodes[nid] || _state.treeNodes[String(nid)]);
    if (!n) return { id: nid, name: `Node ${nid}`, kind: "small", asc: "" };
    const name = n.name || (Array.isArray(n.d) ? String(n.d[0] || "") : "") || `Node ${nid}`;
    return {
      id: Number(n.id ?? nid),
      name,
      kind: n.k || "small",
      asc: n.a || "",
    };
  }

  // PoE 2 1.0 gems.json descriptions. Keep the directional graph intact,
  // but omit payoffs and prerequisite-dependent links from unconditional fixes.
  const conditionalArmourBreak = new Set([
    "armour break",       // rewards an existing break
    "uruk's smelting",    // scales an existing break
    "corrosion",          // requires Poison
    "breachlord's rift",  // requires Freeze or Electrocute
    "brittle armour",     // requires Freeze
    "styrn's ferocity",   // requires Shield hits and Crushed
  ]);
  function unconditionalSupport(tagId, name) {
    return tagId !== "armour_break" || !conditionalArmourBreak.has(String(name).toLowerCase());
  }

  function getEntitiesByTagRole(tagIdOrAlias, role) {
    const entry = getTag(tagIdOrAlias);
    const tid = entry ? entry.id : String(tagIdOrAlias || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
    if (!tid || UNSAFE_KEYS.has(tid)) return null;

    const buildBucket = (r) => {
      const rawNodeIds = _state.tagRoleToNodeIds[tid]?.[r] || [];
      const passives = rawNodeIds.map((nid) => resolveNodeBrief(nid));
      const gemBucket = _state.externalGemTags?.byTagRole?.[tid]?.[r] || null;
      const gearBucket = _state.externalGearTags?.byTagRole?.[tid]?.[r] || null;
      const skills = Array.isArray(gemBucket?.skills) ? gemBucket.skills.slice() : [];
      const supports = Array.isArray(gemBucket?.supports) ? gemBucket.supports.slice() : [];
      const uniques = Array.isArray(gearBucket?.uniques) ? gearBucket.uniques.slice() : [];
      const affixes = Array.isArray(gearBucket?.affixes) ? gearBucket.affixes.slice() : [];
      const runes = Array.isArray(gearBucket?.runes) ? gearBucket.runes.slice() : [];
      const counts = {
        passives: passives.length,
        skills: skills.length,
        supports: supports.length,
        uniques: uniques.length,
        affixes: affixes.length,
        runes: runes.length,
        total: passives.length + skills.length + supports.length + uniques.length + affixes.length + runes.length,
      };
      return { tagId: tid, role: r, passives, skills, supports, uniques, affixes, runes, counts };
    };

    if (role) {
      const rNorm = String(role).trim().toLowerCase();
      if (!DIRECTIONAL_ROLES.includes(rNorm)) return null;
      return buildBucket(rNorm);
    }

    const roles = {};
    const counts = {};
    for (const r of DIRECTIONAL_ROLES) {
      roles[r] = buildBucket(r);
      counts[r] = roles[r].counts.total;
    }
    return { tagId: tid, roles, counts };
  }

  function getTagRoleCounts(tagIdOrAlias) {
    const entry = getTag(tagIdOrAlias);
    const tid = entry ? entry.id : String(tagIdOrAlias || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
    if (!tid || UNSAFE_KEYS.has(tid)) return { enabler: 0, scaler: 0, payoff: 0, defense: 0 };
    const counts = { enabler: 0, scaler: 0, payoff: 0, defense: 0 };
    const pCounts = _state.nodeTagRoleCounts?.[tid] || null;
    for (const r of DIRECTIONAL_ROLES) {
      const pN = pCounts ? Number(pCounts[r]) || 0 : (_state.tagRoleToNodeIds[tid]?.[r]?.length || 0);
      const gmB = _state.externalGemTags?.byTagRole?.[tid]?.[r];
      const grB = _state.externalGearTags?.byTagRole?.[tid]?.[r];
      const gN = (gmB?.skills?.length || 0) + (gmB?.supports?.length || 0);
      const uN = grB?.uniques?.length || 0;
      counts[r] = pN + gN + uN;
    }
    return counts;
  }

  function isMechanicToggledInPlaystyle(mechId, playstyle) {
    if (!playstyle || typeof playstyle !== "object") return false;
    const states = playstyle.states && typeof playstyle.states === "object" ? playstyle.states : {};
    const key = MECHANIC_PLAYSTYLE_KEYS[mechId];
    if (key && key in states) {
      const val = states[key];
      if (val === true) return true;
      if (typeof val === "number" && val > 0) return true;
    }
    if (mechId === "glory" && typeof playstyle.notes === "string" && /\bglory\b/i.test(playstyle.notes)) {
      return true;
    }
    return false;
  }

  function lookupGemRecord(kind, name) {
    if (!name || !_state.externalGemTags) return null;
    const low = String(name).trim().toLowerCase();
    const map = _state.externalGemTags.byItemLower;
    if (!map) return null;
    const direct = map[`${kind}:${low}`];
    if (direct) return direct;
    if (kind === "supports") {
      const stripped = low.replace(/\s+support$/i, "").trim();
      if (map[`supports:${stripped}`]) return map[`supports:${stripped}`];
      // Support family fallback (e.g., "Armour Break" -> "Armour Break I" or vice versa)
      for (const suf of [" i", " ii", " iii"]) {
        if (map[`supports:${stripped}${suf}`]) return map[`supports:${stripped}${suf}`];
      }
      const noRoman = stripped.replace(/\s+(?:i|ii|iii|iv|v)$/i, "").trim();
      if (map[`supports:${noRoman}`]) return map[`supports:${noRoman}`];
    }
    return map[low] || null;
  }

  function computeBuildTagSignature(build) {
    const b = build && typeof build === "object" ? build : {};
    const byTag = Object.create(null);

    const ensureBucket = (rawTag) => {
      const entry = getTag(rawTag);
      const tid = entry ? entry.id : String(rawTag || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
      if (!tid || UNSAFE_KEYS.has(tid)) return null;
      if (!byTag[tid]) {
        byTag[tid] = {
          tagId: tid,
          label: entry ? entry.label : tid.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
          category: entry ? entry.category : "Mechanic",
          engineCoverage: entry ? entry.engineCoverage || "unmodeled" : "unmodeled",
          weight: 0,
          enablers: [],
          scalers: [],
          payoffs: [],
          defenses: [],
          sources: { passives: 0, skills: 0, supports: 0, gear: 0 },
          _seen: new Set(),
        };
      }
      return byTag[tid];
    };

    const recordRole = (tid, role, sourceObj, weightDelta = 1) => {
      const bucket = ensureBucket(tid);
      if (!bucket) return;
      const dedupKey = `${role}|${sourceObj.kind}|${sourceObj.name}`;
      if (bucket._seen.has(dedupKey)) return;
      bucket._seen.add(dedupKey);
      bucket.weight += weightDelta;
      if (sourceObj.kind === "passive") bucket.sources.passives++;
      else if (sourceObj.kind === "skill") bucket.sources.skills++;
      else if (sourceObj.kind === "support") bucket.sources.supports++;
      else bucket.sources.gear++;
      if (role === "enabler") bucket.enablers.push(sourceObj);
      else if (role === "scaler") bucket.scalers.push(sourceObj);
      else if (role === "payoff") bucket.payoffs.push(sourceObj);
      else if (role === "defense") bucket.defenses.push(sourceObj);
    };

    // 1. Allocated Passive Nodes (main + weapon set I/II)
    const allocNodeIds = new Set();
    for (const arr of [b.ids, b.set1, b.set2]) {
      if (!Array.isArray(arr)) continue;
      for (const id of arr) {
        const n = Number(id);
        if (Number.isFinite(n)) allocNodeIds.add(n);
      }
    }
    for (const nid of allocNodeIds) {
      const info = resolveNodeBrief(nid);
      if (info.kind === "start") continue;
      const tagIds = getNodeTagIds(nid, build?.cls);
      const roleMap = _state.nodeToTagRoles[String(nid)] || null;
      const w = info.kind === "key" ? 4 : info.kind === "big" ? 2.5 : 1;
      for (const tid of tagIds) {
        const roles = roleMap && Array.isArray(roleMap[tid]) && roleMap[tid].length ? roleMap[tid] : ["scaler"];
        for (const r of roles) {
          recordRole(tid, r, { kind: "passive", id: nid, name: info.name, nodeKind: info.kind }, w);
        }
      }
    }

    // 2. Active Skills & Supports (respecting skillDetails.enabled and skillMeta.disabled)
    const skillDetails = Array.isArray(b.skillDetails) ? b.skillDetails : [];
    const skillMeta = Array.isArray(b.skillMeta) ? b.skillMeta : [];
    const activeElements = new Set();
    let hasMeleeOrPhysAttack = false;

    const groups = Array.isArray(b.skills) ? b.skills : [];
    for (let gi = 0; gi < groups.length; gi++) {
      const grp = groups[gi];
      if (!Array.isArray(grp) || !grp.length) continue;
      if (skillDetails[gi] && skillDetails[gi].enabled === false) continue;
      const disabledSet = new Set(
        Array.isArray(skillMeta[gi]?.disabled)
          ? skillMeta[gi].disabled.map((x) => String(x || "").toLowerCase())
          : [],
      );

      const activeName = String(grp[0] || "").trim();
      if (activeName && !disabledSet.has(activeName.toLowerCase())) {
        const gemRec = lookupGemRecord("skills", activeName);
        if (gemRec && gemRec.rec) {
          const tags = Array.isArray(gemRec.rec.tags) ? gemRec.rec.tags : [];
          const tagRoles = gemRec.rec.tagRoles || {};
          if (tags.includes("cold") && (tags.includes("attack") || tags.includes("spell"))) activeElements.add("cold");
          if (tags.includes("fire") && (tags.includes("attack") || tags.includes("spell"))) activeElements.add("fire");
          if (tags.includes("lightning") && (tags.includes("attack") || tags.includes("spell"))) activeElements.add("lightning");
          if (tags.includes("melee") || (tags.includes("attack") && tags.includes("physical"))) hasMeleeOrPhysAttack = true;
          for (const tid of tags) {
            const roles = Array.isArray(tagRoles[tid]) && tagRoles[tid].length ? tagRoles[tid] : ["enabler"];
            for (const r of roles) {
              recordRole(tid, r, { kind: "skill", name: activeName, skillIdx: gi }, 3.5);
            }
          }
        } else {
          // Fallback to catalog text match if gem-tags.json not loaded
          const extracted = extractTagIdsFromText(activeName);
          for (const tid of extracted) {
            recordRole(tid, "enabler", { kind: "skill", name: activeName, skillIdx: gi }, 3);
          }
        }
      }

      for (let si = 1; si < grp.length; si++) {
        const supName = String(grp[si] || "").trim();
        if (!supName || disabledSet.has(supName.toLowerCase())) continue;
        const supRec = lookupGemRecord("supports", supName);
        if (supRec && supRec.rec) {
          const tags = Array.isArray(supRec.rec.tags) ? supRec.rec.tags : [];
          const tagRoles = supRec.rec.tagRoles || {};
          const actualKind = supRec.kind === "skills" ? "skill" : "support";
          for (const tid of tags) {
            const roles = Array.isArray(tagRoles[tid]) && tagRoles[tid].length ? tagRoles[tid] : ["scaler"];
            for (const r of roles) {
              if (r === "enabler" && !unconditionalSupport(tid, supName)) continue;
              recordRole(tid, r, { kind: actualKind, name: supName, skillIdx: gi }, 2.5);
            }
          }
        } else {
          const extracted = extractTagIdsFromText(supName);
          for (const tid of extracted) {
            const isFallbackEnabler =
              /\b(?:poison|bleed|ignite|impaling|impale|electrocute|armour break|brittle armour|exposure|rage|pin|blind|maim|daze|withering|cursed ground)\b/i.test(
                supName,
              );
            recordRole(tid, isFallbackEnabler ? "enabler" : "scaler", { kind: "support", name: supName, skillIdx: gi }, 2);
          }
        }
      }
    }

    // 3. Equipped Gear (Uniques via gear-tags.json + Rare item text extraction)
    if (b.gear && typeof b.gear === "object") {
      for (const [slot, rawVal] of Object.entries(b.gear)) {
        if (!rawVal || UNSAFE_KEYS.has(slot)) continue;
        const text =
          typeof rawVal === "string"
            ? rawVal
            : typeof rawVal === "object"
              ? [rawVal.name || "", rawVal.base || "", rawVal.text || "", ...(rawVal.mods || [])].join("\n")
              : "";
        if (!text.trim()) continue;
        const lines = text
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean);
        const itemName =
          lines.find((l) => !/^(Item Class|Rarity|--------)/i.test(l)) || slot;
        const lowName = itemName.toLowerCase();
        const uniqueRec = _state.externalGearTags?.byItemLower?.[`uniques:${lowName}`] || null;

        if (uniqueRec && uniqueRec.rec) {
          const tags = Array.isArray(uniqueRec.rec.tags) ? uniqueRec.rec.tags : [];
          const tagRoles = uniqueRec.rec.tagRoles || {};
          for (const tid of tags) {
            const roles = Array.isArray(tagRoles[tid]) && tagRoles[tid].length ? tagRoles[tid] : ["scaler"];
            for (const r of roles) {
              recordRole(tid, r, { kind: "unique", name: uniqueRec.name, slot }, 3);
            }
          }
        } else {
          const extracted = extractTagIdsFromText(text);
          for (const tid of extracted) {
            let role = "scaler";
            if (RARE_GEAR_ENABLER_RX[tid]?.test(text)) role = "enabler";
            else if (RARE_GEAR_PAYOFF_RX[tid]?.test(text)) role = "payoff";
            recordRole(tid, role, { kind: "gear", name: itemName, slot }, 1.5);
          }
          // Check flat elemental damage on weapon/rings enabling Freeze/Shock/Ignite naturally
          if (/adds \d+ to \d+ cold damage/i.test(text)) activeElements.add("cold");
          if (/adds \d+ to \d+ fire damage/i.test(text)) activeElements.add("fire");
          if (/adds \d+ to \d+ lightning damage/i.test(text)) activeElements.add("lightning");
        }
      }
    }

    // Build ranked topTags & role summaries
    const allTagSummaries = Object.values(byTag).map((bucket) => {
      const { _seen, ...clean } = bucket;
      return clean;
    });

    const topTags = allTagSummaries
      .filter((t) => !GENERIC_SIGNATURE_EXCLUDE.has(t.tagId) && t.weight > 0)
      .sort((a, b) => {
        const aMech = CORE_TRACKED_SET.has(a.tagId) ? 1.25 : 1;
        const bMech = CORE_TRACKED_SET.has(b.tagId) ? 1.25 : 1;
        return b.weight * bMech - a.weight * aMech || a.tagId.localeCompare(b.tagId);
      });

    const activeEnablers = [];
    const activeScalers = [];
    const activePayoffs = [];
    const missingEnablers = [];

    for (const t of topTags) {
      if (t.enablers.length) activeEnablers.push({ tagId: t.tagId, label: t.label, sources: t.enablers });
      if (t.scalers.length) activeScalers.push({ tagId: t.tagId, label: t.label, sources: t.scalers });
      if (t.payoffs.length) activePayoffs.push({ tagId: t.tagId, label: t.label, sources: t.payoffs });
    }

    // Missing-Link Enabler <-> Payoff Gap Detection (core PoE 2 mechanics only, zero false positives)
    for (const mechId of CORE_TRACKED_MECHANICS) {
      const bucket = byTag[mechId];
      if (!bucket) continue;
      // Ignore if already enabled by a passive/skill/support/gear OR manually toggled in Playstyle
      if (bucket.enablers.length > 0) continue;
      if (isMechanicToggledInPlaystyle(mechId, b.playstyle)) continue;

      // Respect natural PoE 2 hit enablers (Cold -> Freeze, Lightning -> Shock, Fire -> Ignite, Melee/Phys -> Heavy Stun)
      const natElem = NATURAL_HIT_ELEMENT_FOR_MECHANIC[mechId];
      if (natElem === "melee_or_phys" && hasMeleeOrPhysAttack) continue;
      if (natElem && natElem !== "melee_or_phys" && activeElements.has(natElem)) continue;

      // Require >= 1 allocated Passive / Support / Unique with role "payoff" or pure mechanic "scaler"
      // (Never warn for active skills whose optional bonus consumes a resource, or pure defense nodes!)
      const isDependentKind = (s) => s.kind === "passive" || s.kind === "support" || s.kind === "unique";
      const depPayoffs = bucket.payoffs.filter(isDependentKind);
      const hasPayoff = depPayoffs.length > 0;
      const strongScalers = bucket.scalers.filter(
        (s) =>
          s.kind === "support" ||
          s.kind === "unique" ||
          (s.kind === "passive" && (s.nodeKind === "big" || s.nodeKind === "key")),
      );
      const passiveScalers = bucket.scalers.filter((s) => s.kind === "passive");
      const hasDedicatedScaler = strongScalers.length > 0 || passiveScalers.length >= 2;
      if (!hasPayoff && !hasDedicatedScaler) continue;

      const dependents = hasPayoff ? depPayoffs : strongScalers.length ? strongScalers : passiveScalers;
      const enablerEntities = getEntitiesByTagRole(mechId, "enabler");
      const suggestions = {
        supports: (enablerEntities?.supports || []).filter((s) => unconditionalSupport(mechId, s)).slice(0, 4),
        skills: (enablerEntities?.skills || []).slice(0, 4),
        uniques: (enablerEntities?.uniques || []).slice(0, 3),
        passives: (enablerEntities?.passives || [])
          .filter((p) => p.kind === "key" || p.kind === "big")
          .slice(0, 3),
      };

      missingEnablers.push({
        mechanicId: mechId,
        label: bucket.label,
        engineCoverage: bucket.engineCoverage,
        reason: hasPayoff ? "payoff_without_enabler" : "scaler_without_enabler",
        payoffs: bucket.payoffs.slice(0, 6),
        scalers: bucket.scalers.slice(0, 6),
        dependents: dependents.slice(0, 6),
        suggestions,
      });
    }

    // Clean internal _seen from byTag copy
    const cleanByTag = Object.create(null);
    for (const s of allTagSummaries) cleanByTag[s.tagId] = s;

    return {
      topTags: topTags.slice(0, 14),
      allTags: topTags,
      byTag: cleanByTag,
      activeEnablers,
      activeScalers,
      activePayoffs,
      missingEnablers,
    };
  }

  function extractTagIdsFromText(text) {
    if (!text || !_state.matcherRx) return [];
    const found = [];
    const seen = new Set();
    const rx = new RegExp(_state.matcherRx.source, "gi");
    let m;
    while ((m = rx.exec(String(text))) !== null) {
      const id = _state.byAlias[m[1].toLowerCase()];
      if (id && !seen.has(id)) {
        seen.add(id);
        found.push(id);
      }
    }
    return found;
  }

  function findNodesByTag(tagIdOrAlias, opts = {}) {
    const entry = getTag(tagIdOrAlias);
    if (!entry) return [];
    const rawIds = _state.tagToNodeIds[entry.id] || [];
    const ascFilter = typeof opts.asc === "string" ? opts.asc : null;
    const excludeMastery = opts.excludeMastery !== false;
    const nodesObj = opts.treeNodes || _state.treeNodes;
    if (!nodesObj) return rawIds.slice();
    const ids = new Set(rawIds);
    const cls = opts.build?.cls || opts.cls;
    if (cls) {
      for (const n of Object.values(nodesObj)) {
        if (!n.v?.[cls]) continue;
        if (getNodeTagIds(n.id, cls).includes(entry.id)) ids.add(n.id);
        else ids.delete(n.id);
      }
    }
    return [...ids].filter((nid) => {
      const n = nodesObj[nid] || nodesObj[String(nid)];
      if (!n) return true;
      if (n.vr && opts.build) {
        const rules = typeof AtlasTreeRules !== "undefined" ? AtlasTreeRules : require("./model.js");
        if (!rules.variantVisible(n, opts.build, nodesObj)) return false;
      }
      const nodeAsc = n.a || "";
      if (ascFilter !== null && nodeAsc && nodeAsc !== ascFilter) return false;
      const nodeName = n.name || (Array.isArray(n.d) ? String(n.d[0] || "") : "");
      if (excludeMastery && nodeName.endsWith(" Mastery")) return false;
      return true;
    });
  }

  function ensureCrossDomainIndices() {
    if (!_state._skillIndex || !_state._supportIndex) {
      const skills = [];
      const supports = [];
      for (const g of _state.gems || []) {
        if (!Array.isArray(g) || !g[0]) continue;
        const name = String(g[0]);
        const kind = String(g[1] || "");
        const tagStr = String(g[2] || "");
        const desc = String(g[4] || "");
        const hay = `${name} ${kind} ${tagStr} ${desc}`;
        const rec = {
          name,
          kind,
          tags: tagStr
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
          hay,
        };
        if (kind === "Support") supports.push(rec);
        else skills.push(rec);
      }
      _state._skillIndex = skills;
      _state._supportIndex = supports;
    }
    if (!_state._uniqueIndex) {
      const uniques = [];
      for (const u of _state.items || []) {
        if (!Array.isArray(u) || !u[0]) continue;
        const name = String(u[0]);
        const slot = String(u[1] || "");
        const base = String(u[2] || "");
        const mods = Array.isArray(u[3]) ? u[3] : [];
        uniques.push({
          name,
          slot,
          base,
          hay: `${name} ${base} ${mods.join(" ")}`,
        });
      }
      _state._uniqueIndex = uniques;
    }
  }

  function getTagLinks(tagIdOrAlias, build = null, matchLimit = 40) {
    const entry = getTag(tagIdOrAlias);
    if (!entry) return null;
    ensureCrossDomainIndices();

    const asc = build && typeof build.asc === "string" ? build.asc : null;
    const nodeIds = findNodesByTag(entry.id, { asc, build, excludeMastery: true });
    const allocSet = new Set([
      ...((build && Array.isArray(build.ids) ? build.ids : []) || []),
      ...((build && Array.isArray(build.set1) ? build.set1 : []) || []),
      ...((build && Array.isArray(build.set2) ? build.set2 : []) || []),
    ]);
    const allocatedIds = nodeIds.filter((id) => allocSet.has(id) || allocSet.has(Number(id)));

    const sampleNames = [];
    if (_state.treeNodes) {
      const notables = [];
      const smalls = [];
      for (const nid of nodeIds) {
        const n = _state.treeNodes[nid] || _state.treeNodes[String(nid)];
        if (!n) continue;
        const nm = n.name || (Array.isArray(n.d) ? String(n.d[0] || "") : "");
        if (!nm) continue;
        if (n.k === "key" || n.k === "big") notables.push(nm);
        else smalls.push(nm);
      }
      const seenNm = new Set();
      for (const nm of [...notables, ...smalls]) {
        if (seenNm.has(nm)) continue;
        seenNm.add(nm);
        sampleNames.push(nm);
        if (sampleNames.length >= 8) break;
      }
    }

    const rx = getTagTextMatcher(entry.id);
    const matchSkills = [];
    const matchSupports = [];
    const matchUniques = [];

    const extGemNames = _state.externalGemTags?.byTag?.[entry.id]
      ? new Set(_state.externalGemTags.byTag[entry.id].map((s) => String(s).toLowerCase()))
      : null;
    const extGearNames = _state.externalGearTags?.byTag?.[entry.id]
      ? new Set(_state.externalGearTags.byTag[entry.id].map((s) => String(s).toLowerCase()))
      : null;

    for (const sk of _state._skillIndex || []) {
      const hit = extGemNames ? extGemNames.has(sk.name.toLowerCase()) : rx && rx.test(sk.hay);
      if (hit) matchSkills.push({ name: sk.name, kind: sk.kind, tags: sk.tags });
    }
    for (const sp of _state._supportIndex || []) {
      const hit = extGemNames ? extGemNames.has(sp.name.toLowerCase()) : rx && rx.test(sp.hay);
      if (hit) matchSupports.push({ name: sp.name, tags: sp.tags });
    }
    for (const un of _state._uniqueIndex || []) {
      const hit = extGearNames ? extGearNames.has(un.name.toLowerCase()) : rx && rx.test(un.hay);
      if (hit) matchUniques.push({ name: un.name, slot: un.slot, base: un.base });
    }

    const matchSkillNameSet = new Set(matchSkills.map((s) => s.name.toLowerCase()));
    const matchSupportNameSet = new Set(matchSupports.map((s) => s.name.toLowerCase()));
    const matchUniqueNameSet = new Set(matchUniques.map((u) => u.name.toLowerCase()));

    const buildSkills = [];
    const buildSupports = [];
    const seenBuildSkills = new Set();
    const seenBuildSupports = new Set();
    if (build && Array.isArray(build.skills)) {
      for (const group of build.skills) {
        if (!Array.isArray(group) || !group.length) continue;
        const activeName = String(group[0] || "").trim();
        if (activeName) {
          const low = activeName.toLowerCase();
          if (matchSkillNameSet.has(low) && !seenBuildSkills.has(low)) {
            seenBuildSkills.add(low);
            buildSkills.push(activeName);
          }
        }
        for (let i = 1; i < group.length; i++) {
          const supName = String(group[i] || "").trim();
          if (!supName) continue;
          const low = supName.toLowerCase();
          if (matchSupportNameSet.has(low) && !seenBuildSupports.has(low)) {
            seenBuildSupports.add(low);
            buildSupports.push(supName);
          }
        }
      }
    }

    const equippedUniques = [];
    const equippedGearMatches = [];
    if (build && build.gear && typeof build.gear === "object") {
      for (const [slot, rawVal] of Object.entries(build.gear)) {
        if (!rawVal) continue;
        const text =
          typeof rawVal === "string"
            ? rawVal
            : typeof rawVal === "object"
              ? [rawVal.name || "", rawVal.base || "", rawVal.text || "", ...(rawVal.mods || [])].join(" ")
              : "";
        if (!text.trim()) continue;
        const firstLine = text.split(/\r?\n/).find((l) => l.trim() && !/^(Item Class|Rarity):/i.test(l.trim())) || slot;
        const lowName = firstLine.trim().toLowerCase();
        if (matchUniqueNameSet.has(lowName)) {
          equippedUniques.push({ slot, name: firstLine.trim() });
        }
        if (rx && rx.test(text)) {
          equippedGearMatches.push({ slot, name: firstLine.trim() });
        }
      }
    }

    const mechanics = (entry.mechanicIds || [])
      .map((mid) => _state.mechanicsById[mid])
      .filter(Boolean);

    return {
      tag: entry,
      passives: {
        total: nodeIds.length,
        allocated: allocatedIds.length,
        nodeIds,
        allocatedIds,
        sampleNames,
      },
      skills: {
        total: matchSkills.length,
        inBuild: buildSkills.length,
        matches: matchSkills.slice(0, matchLimit),
        buildMatches: buildSkills,
      },
      supports: {
        total: matchSupports.length,
        inBuild: buildSupports.length,
        matches: matchSupports.slice(0, matchLimit),
        buildMatches: buildSupports,
      },
      uniques: {
        total: matchUniques.length,
        equipped: equippedUniques.length,
        matches: matchUniques.slice(0, matchLimit),
        equippedMatches: equippedUniques,
      },
      gear: {
        equipped: equippedGearMatches.length,
        matches: equippedGearMatches,
      },
      mechanics,
    };
  }

  /**
   * Safely wraps recognized PoE 2 keywords in a plain-text stat line with
   * <span class="ea-kw" data-tag="<id>">originalText</span>.
   * Always HTML-escapes every non-matched segment AND every matched token independently
   * so XSS/HTML injection is impossible and HTML entities are never corrupted.
   */
  function renderAnnotatedStatLine(text, opts = {}) {
    const raw = String(text ?? "");
    if (!raw) return "";
    if (!_state.matcherRx) return escHtml(raw);

    const excludeSet = new Set();
    if (opts.excludeTagId) excludeSet.add(String(opts.excludeTagId));
    if (Array.isArray(opts.excludeTagIds)) {
      for (const id of opts.excludeTagIds) excludeSet.add(String(id));
    } else if (opts.excludeTagIds instanceof Set) {
      for (const id of opts.excludeTagIds) excludeSet.add(String(id));
    }

    const rx = new RegExp(_state.matcherRx.source, "gi");
    let out = "";
    let lastIdx = 0;
    let m;
    while ((m = rx.exec(raw)) !== null) {
      const start = m.index;
      const matched = m[1];
      const tagId = _state.byAlias[matched.toLowerCase()];
      if (!tagId || excludeSet.has(tagId)) continue;
      if (start > lastIdx) {
        out += escHtml(raw.slice(lastIdx, start));
      }
      out += `<span class="ea-kw" data-tag="${escHtml(tagId)}">${escHtml(matched)}</span>`;
      lastIdx = start + matched.length;
    }
    if (lastIdx < raw.length) {
      out += escHtml(raw.slice(lastIdx));
    }
    return out;
  }

  // Single Tag Popover Interaction Owner (DOM-guarded; zero DOM side effects in Node)
  const _pop = { stack: [], locked: false, closeTimer: null, bound: false, hooks: Object.create(null), lastFocusAnchor: null };
  const KW_SEL = ".ea-kw[data-tag], .ea-tag-pill[data-tag]";
  const CONTAINER_SEL = ".ea-tag-card, #hover, #gemTip, #tip, #rankPopover, #sidebar, .floatWin";

  function clearPopTimer() {
    if (_pop.closeTimer) {
      clearTimeout(_pop.closeTimer);
      _pop.closeTimer = null;
    }
  }

  function renderPopoverCardHtml(tagId, depth, openIdsSet) {
    if (!_state.ready) return "";
    const entry = getTag(tagId);
    if (!entry) return "";
    const eid = escHtml(entry.id);
    const label = escHtml(entry.label);
    const links = getTagLinks(entry.id, _pop.hooks.getBuild?.() || null);
    const exclude = new Set(openIdsSet || []);
    exclude.add(entry.id);
    const defHtml = renderAnnotatedStatLine(entry.definition, { excludeTagIds: exclude });
    const scalesHtml = entry.scalesWith?.length
      ? `<div class="ea-tag-scales"><span>Scales with</span>${escHtml(entry.scalesWith.slice(0, 4).join(" · "))}</div>`
      : "";
    const gearCounts = _state.domains.gear?.countsForTag?.(entry.id);
    const cov = getTagCoverage(entry.id);
    const covHtml = cov ? `<span class="ea-tag-cov" data-cov="${escHtml(cov.coverage)}" title="${escHtml(cov.description)}">${escHtml(cov.label)}</span>` : "";
    const rc = getTagRoleCounts(entry.id);
    const roleParts = rc
      ? [["enabler", "Enablers"], ["scaler", "Scalers"], ["payoff", "Payoffs"], ["defense", "Defense"]]
          .filter(([k]) => rc[k] > 0)
          .map(([k, lbl]) => `<span class="ea-role-pill" data-role="${k}"><b>${rc[k]}</b> ${lbl}</span>`)
      : [];
    const rolesHtml =
      roleParts.length >= 2 || rc?.enabler > 0 || rc?.payoff > 0
        ? `<div class="ea-tag-roles" aria-label="Directional tag graph roles">${roleParts.join("")}</div>`
        : "";
    const chip = (act, n, lbl, title, sub = 0) =>
      `<button type="button" class="ea-link-chip" data-tag-action="${act}" data-tag-id="${eid}" title="${title}"><b>${n}</b> ${lbl}${sub ? `<em> (${sub})</em>` : ""}</button>`;
    const counts = [
      chip("highlight", links?.passives?.total ?? 0, "Passives", `Highlight ${links?.passives?.total ?? 0} matching passive nodes on tree`, links?.passives?.allocated ?? 0),
      chip("jumpSkills", links?.skills?.total ?? 0, "Skills", `Browse ${links?.skills?.total ?? 0} matching active skills`, links?.skills?.inBuild ?? 0),
      chip("jumpSupports", links?.supports?.total ?? 0, "Supports", `Browse ${links?.supports?.total ?? 0} matching support gems`, links?.supports?.inBuild ?? 0),
      chip("jumpUniques", links?.uniques?.total ?? 0, "Uniques", `Browse ${links?.uniques?.total ?? 0} matching unique items`, links?.uniques?.equipped ?? 0),
      gearCounts?.affixes > 0 ? chip("filterGearRare", gearCounts.affixes, "Affixes", `Browse ${gearCounts.affixes} matching rare affix families`) : "",
      gearCounts?.runes > 0 ? chip("filterGearRare", gearCounts.runes, "Runes", `Browse ${gearCounts.runes} matching runes &amp; soul cores`) : "",
    ].join("");
    const acts = [
      ["ea-hl-btn", "highlight", "✦ Highlight on tree", ""],
      ["ea-jump-btn", "filterGear", "Filter Gear", ` title="Filter Gear by ${label}"`],
      ["ea-jump-btn", "jumpSkills", "Gems", ""],
      ["ea-jump-btn", "jumpUniques", "Uniques", ""],
    ]
      .map(([cls, act, txt, t]) => `<button type="button" class="${cls}" data-tag-action="${act}" data-tag-id="${eid}"${t}>${txt}</button>`)
      .join("");
    return `<div class="ea-tag-head"><div class="ea-tag-title-row"><span class="ea-tag-title">${label}</span><span class="ea-tag-cat" data-cat="${escHtml(entry.category.toLowerCase())}">${escHtml(entry.category)}</span>${covHtml}</div><button type="button" class="ea-tag-close" data-tag-action="closeCard" data-depth="${depth}" aria-label="Close ${label} definition">×</button></div><p class="ea-tag-def">${defHtml}</p>${scalesHtml}${rolesHtml}<div class="ea-tag-links"><div class="ea-tag-counts">${counts}</div><div class="ea-tag-actions">${acts}</div>${depth < 2 ? `<div class="ea-tag-subhint">Hover underlined terms above to inspect deeper</div>` : ""}</div>`;
  }

  function positionPopoverCard(cardEl, anchorEl, depth) {
    if (!cardEl || !anchorEl || typeof window === "undefined") return;
    const pad = 12, gap = 10, vw = window.innerWidth || 1280, vh = window.innerHeight || 800;
    const cw = cardEl.offsetWidth || 318, ch = cardEl.offsetHeight || 210;
    const container = anchorEl.closest?.(CONTAINER_SEL) || anchorEl;
    const cr = container.getBoundingClientRect(), ar = anchorEl.getBoundingClientRect();
    let x, y = Math.min(ar.top - 10, cr.top + depth * 12);
    const fwr = container.id === "gemTip" ? document.querySelector(".floatWin")?.getBoundingClientRect() : null;
    if (!(fwr && cr.right + gap + cw > fwr.left - 4) && cr.right + gap + cw + pad <= vw) x = cr.right + gap;
    else if (cr.left - gap - cw >= pad) x = cr.left - gap - cw;
    else {
      x = Math.max(pad, Math.min(vw - cw - pad, cr.left + 16 * (depth + 1)));
      if (cr.bottom + gap + ch + pad <= vh) y = cr.bottom + gap;
      else if (cr.top - gap - ch >= pad) y = cr.top - gap - ch;
    }
    cardEl.style.left = Math.round(Math.max(pad, Math.min(vw - cw - pad, x))) + "px";
    cardEl.style.top = Math.round(Math.max(64, Math.min(vh - ch - pad, y))) + "px";
    cardEl.style.zIndex = String(96 + depth * 2);
  }

  function syncActiveKeywordHighlight() {
    if (typeof document === "undefined") return;
    document.querySelectorAll(".ea-kw.is-active, .ea-tag-pill.is-active").forEach((el) => el.classList.remove("is-active"));
    for (const item of _pop.stack) if (item.anchorEl?.isConnected) item.anchorEl.classList.add("is-active");
  }

  function closePopoverFromDepth(minDepth = 0) {
    if (typeof document === "undefined") return;
    const keep = [];
    for (const item of _pop.stack) {
      if (item.depth >= minDepth) item.cardEl?.remove();
      else keep.push(item);
    }
    _pop.stack = keep;
    if (!_pop.stack.length) {
      _pop.locked = false;
      const stackEl = document.getElementById("tagTipStack");
      if (stackEl) stackEl.hidden = true;
    }
    syncActiveKeywordHighlight();
  }

  function closeAllPopovers(force = true) {
    clearPopTimer();
    if (!force && _pop.locked) return false;
    _pop.locked = false;
    closePopoverFromDepth(0);
    return true;
  }

  function openPopoverCard(tagIdOrAlias, anchorEl, depth = 0, opts = {}) {
    if (typeof document === "undefined" || !_state.ready) return null;
    const entry = getTag(tagIdOrAlias);
    const stackEl = entry ? document.getElementById("tagTipStack") : null;
    if (!stackEl) return null;
    const clamped = Math.max(0, Math.min(2, Number(depth) || 0));
    clearPopTimer();
    const existing = _pop.stack.find((x) => x.depth === clamped);
    if (existing && existing.tagId === entry.id && existing.anchorEl === anchorEl) {
      if (opts.lock) _pop.locked = true;
      closePopoverFromDepth(clamped + 1);
      return existing.cardEl;
    }
    closePopoverFromDepth(clamped);
    const html = renderPopoverCardHtml(entry.id, clamped, new Set(_pop.stack.map((x) => x.tagId)));
    if (!html) return null;
    const cardEl = document.createElement("div");
    cardEl.className = "ea-tag-card";
    cardEl.dataset.depth = String(clamped);
    cardEl.dataset.tagId = entry.id;
    cardEl.setAttribute("role", "dialog");
    cardEl.setAttribute("aria-label", `${entry.label} definition`);
    cardEl.innerHTML = html;
    stackEl.hidden = false;
    stackEl.appendChild(cardEl);
    positionPopoverCard(cardEl, anchorEl, clamped);
    _pop.stack.push({ depth: clamped, tagId: entry.id, anchorEl, cardEl });
    if (opts.lock) _pop.locked = true;
    syncActiveKeywordHighlight();
    return cardEl;
  }

  function schedulePopoverClose(minDepth = 0, delayMs = 200) {
    if (_pop.locked) return;
    clearPopTimer();
    _pop.closeTimer = setTimeout(() => {
      _pop.closeTimer = null;
      if (!_pop.locked) closePopoverFromDepth(minDepth);
    }, delayMs);
  }

  function resolveKeywordAnchor(target) {
    const kw = target?.closest?.(KW_SEL);
    if (!kw) return null;
    const inHover = kw.closest("#hover");
    if (inHover && !inHover.classList.contains("is-pinned")) return null;
    const parentCard = kw.closest(".ea-tag-card");
    const depth = parentCard ? Number(parentCard.dataset.depth || 0) + 1 : 0;
    return depth <= 2 && kw.dataset.tag ? { kw, tagId: kw.dataset.tag, depth } : null;
  }

  function restoreFocusAnchor() {
    const anchor = _pop.lastFocusAnchor;
    _pop.lastFocusAnchor = null;
    if (!anchor?.isConnected) return;
    _pop.restoringFocus = true;
    try {
      anchor.focus?.();
    } finally {
      _pop.restoringFocus = false;
    }
  }

  function initPopover(hostHooks = {}) {
    if (typeof document === "undefined") return popoverApi;
    Object.assign(_pop.hooks, hostHooks || {});
    if (_pop.bound) return popoverApi;
    const stackEl = document.getElementById("tagTipStack");
    if (!stackEl) return popoverApi;
    _pop.bound = true;

    for (const el of [stackEl, document.getElementById("hover")]) {
      if (!el) continue;
      for (const ev of ["pointerdown", "wheel"]) el.addEventListener(ev, (e) => e.stopPropagation());
    }

    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape" || document.querySelector("dialog")?.open) return;
      const hadOpen = _pop.stack.length > 0 || Boolean(_pop.hooks.isHoverPinned?.());
      const hadGem = Boolean(_pop.hooks.onBeforeEscape?.());
      if (!hadOpen && !hadGem) return;
      const inCard = Boolean(document.activeElement?.closest?.("#tagTipStack"));
      closeAllPopovers(true);
      _pop.hooks.unpinHoverTooltip?.(true);
      if (inCard) restoreFocusAnchor();
      else _pop.lastFocusAnchor = null;
      e.preventDefault();
      e.stopImmediatePropagation();
    });

    document.addEventListener("pointerover", (e) => {
      const hit = resolveKeywordAnchor(e.target);
      if (hit) openPopoverCard(hit.tagId, hit.kw, hit.depth);
      else if (e.target?.closest?.(".ea-tag-card, #hover.is-pinned")) clearPopTimer();
    });

    document.addEventListener("focusin", (e) => {
      if (_pop.restoringFocus) return;
      const hit = resolveKeywordAnchor(e.target);
      if (!hit) return;
      _pop.lastFocusAnchor = hit.kw;
      openPopoverCard(hit.tagId, hit.kw, hit.depth);
    });

    document.addEventListener("pointerout", (e) => {
      if (_pop.locked || !_pop.stack.length) return;
      const leaving = e.target?.closest?.(".ea-kw[data-tag], .ea-tag-pill[data-tag], .ea-tag-card");
      if (!leaving) return;
      const next = e.relatedTarget;
      const nextCard = next?.closest?.(".ea-tag-card");
      if (nextCard) {
        const d = Number(nextCard.dataset.depth || 0);
        if (_pop.stack.length > d + 1) schedulePopoverClose(d + 1, 220);
      } else if (!next?.closest?.(KW_SEL)) {
        schedulePopoverClose(0, next?.closest?.("#hover.is-pinned") && leaving.closest?.("#hover.is-pinned") ? 220 : 200);
      }
    });

    document.addEventListener(
      "scroll",
      (e) => {
        if (!_pop.locked && _pop.stack.length && !e.target?.closest?.("#tagTipStack")) closeAllPopovers(false);
      },
      true,
    );

    document.addEventListener("click", (e) => {
      const btn = e.target?.closest?.("[data-ea-tag-filter], [data-ea-tag-passives], [data-tag-action]");
      if (btn) {
        e.preventDefault();
        e.stopPropagation();
        if (btn.dataset.eaTagFilter) {
          closeAllPopovers(true);
          (_state.domains.gems?.triggerFilterByTag || _pop.hooks.onGemTagFilter)?.(btn.dataset.eaTagFilter);
        } else if (btn.dataset.eaTagPassives) {
          closeAllPopovers(true);
          (_state.domains.gems?.triggerHighlightPassivesByTag || _pop.hooks.highlightTagOnTree)?.(btn.dataset.eaTagPassives);
        } else if (btn.dataset.tagAction === "closeCard") {
          const depth = Number(btn.dataset.depth || 0);
          const inCard = Boolean(document.activeElement?.closest?.("#tagTipStack"));
          closePopoverFromDepth(depth);
          if (depth === 0 && inCard) restoreFocusAnchor();
        } else if (btn.dataset.tagId) {
          closeAllPopovers(true);
          _pop.hooks.unpinHoverTooltip?.(true);
          _pop.hooks.onAction?.(btn.dataset.tagAction, btn.dataset.tagId);
        }
        return;
      }
      const kw = e.target?.closest?.(KW_SEL);
      if (kw) {
        if (kw.closest("button[data-a]") && !kw.classList.contains("ea-tag-pill")) return;
        e.preventDefault();
        e.stopPropagation();
        const parentCard = kw.closest(".ea-tag-card");
        const depth = Math.min(2, parentCard ? Number(parentCard.dataset.depth || 0) + 1 : 0);
        if (kw.dataset.tag) {
          if (kw.closest("#hover")) _pop.hooks.pinHoverTooltip?.("click");
          openPopoverCard(kw.dataset.tag, kw, depth, { lock: true });
        }
        return;
      }
      if ((_pop.stack.length || _pop.hooks.isHoverPinned?.()) && !e.target?.closest?.("#tagTipStack, #hover")) {
        closeAllPopovers(true);
        _pop.hooks.unpinHoverTooltip?.(true);
      }
    });

    return popoverApi;
  }

  const popoverApi = {
    open: openPopoverCard,
    closeAll: closeAllPopovers,
    closeFromDepth: closePopoverFromDepth,
    isOpen: () => _pop.stack.length > 0,
    isLocked: () => _pop.locked,
    init: initPopover,
  };

  const api = {
    init,
    registerGemTags,
    registerGearTags,
    registerDomain,
    popover: popoverApi,
    isReady,
    getTag,
    getTagCoverage,
    getTagRoleCounts,
    unconditionalSupport,
    getEntitiesByTagRole,
    computeBuildTagSignature,
    getNodeTagIds,
    getNodeTags,
    getNodeTagRoles,
    findNodesByTag,
    getTagLinks,
    extractTagIdsFromText,
    renderAnnotatedStatLine,
    CORE_TRACKED_MECHANICS,
    DIRECTIONAL_ROLES,
    get categories() {
      return _state.categories.slice();
    },
    get count() {
      return _state.entries.length;
    },
  };

  return api;
});
