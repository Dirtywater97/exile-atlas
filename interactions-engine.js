// Headless, UI-agnostic Build-Around Interaction Graph & Full Ascendancy Comparator for Exile Atlas.
// Works identically in Browser (window.InteractionsEngine) and Node.js (require('./public/interactions-engine.js')).
// Zero DOM dependencies; never mutates caller build objects or global planner state.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root && typeof root === "object") {
    root.InteractionsEngine = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const CONCEPT_ALIASES = Object.assign(Object.create(null), {
    es: "energy_shield",
    energyshield: "energy_shield",
    armor: "armour",
    phys: "physical",
    ele: "elemental",
    elem: "elemental",
    critical: "crit",
    crit_chance: "crit",
    critical_hit: "crit",
    fire_res: "fire_resistance",
    cold_res: "cold_resistance",
    lightning_res: "lightning_resistance",
    chaos_res: "chaos_resistance",
    ele_res: "elemental_resistance",
    elemental_res: "elemental_resistance",
    res: "elemental_resistance",
    resists: "elemental_resistance",
    str: "strength",
    dex: "dexterity",
    int: "intelligence",
    attr: "attributes",
    attribute: "attributes",
    ms: "movement_speed",
    move_speed: "movement_speed",
    as: "attack_speed",
    atk_speed: "attack_speed",
    cs: "cast_speed",
    power_charge: "power_charges",
    frenzy_charge: "frenzy_charges",
    endurance_charge: "endurance_charges",
    charge: "charges",
    broken_armour: "armour_break",
    break_armour: "armour_break",
    bleeding: "bleed",
    frozen: "freeze",
    chilled: "chill",
    ignited: "ignite",
    flammability: "ignite",
    shocked: "shock",
    electrocuted: "electrocute",
    poisoned: "poison",
    blinded: "blind",
    dazed: "daze",
    pinned: "pin",
    maimed: "maim",
    withered: "wither",
    cursed: "curse",
    marked: "mark",
    stunned: "stun",
    heavy_stunned: "heavy_stun",
    companions: "companion",
    minions: "minion",
    totems: "totem",
    allies: "ally",
    warcries: "warcry",
    slams: "slam",
    strikes: "strike",
    fissures: "fissure",
    grenades: "grenade",
    spells: "spell",
    attacks: "attack",
    aftershocks: "aftershock",
    remnants: "remnant",
    infusions: "infusion",
    corpses: "corpse",
    flasks: "flask",
    charms: "charm",
    block_chance: "block",
    chance_to_block: "block",
    light: "light_radius",
    evade: "evasion",
    deflect: "deflection",
    parried: "parry",
    triggered: "trigger",
    invoke: "trigger",
    invocation: "trigger",
    damage_over_time: "dot",
    area: "aoe",
    area_of_effect: "aoe",
    shields: "shield",
    bows: "bow",
    crossbows: "crossbow",
    wands: "wand",
    staves: "staff",
    sceptres: "sceptre",
    talismans: "talisman",
    projectiles: "projectile",
    bolts: "crossbow",
    ammo: "crossbow",
    ammunition: "crossbow",
    small_passive: "small_passives",
    jewels: "jewel",
  });

  // Concept family expansion for ergonomic matching (e.g. searching "mana" also matches "mana_regen" / "mana_flask")
  const CONCEPT_FAMILIES = Object.assign(Object.create(null), {
    mana: ["mana", "mana_regen", "mana_flask"],
    life: ["life", "life_regen", "life_flask"],
    energy_shield: ["energy_shield", "es_recharge"],
    charges: ["charges", "power_charges", "frenzy_charges", "endurance_charges"],
    resistance: [
      "elemental_resistance",
      "fire_resistance",
      "cold_resistance",
      "lightning_resistance",
      "chaos_resistance",
    ],
    elemental: ["elemental", "fire", "cold", "lightning"],
    ailment: ["ailment", "ignite", "chill", "freeze", "shock", "electrocute", "bleed", "poison"],
    stun: ["stun", "heavy_stun", "stun_threshold"],
    flask: ["flask", "life_flask", "mana_flask"],
    spell: ["spell", "spell_damage", "cast_speed"],
    attack: ["attack", "attack_damage", "attack_speed"],
  });

  const EDGE_TYPE_PRIORITY = Object.assign(Object.create(null), {
    stat_bridge: 7,
    conversion: 7,
    ailment_bridge: 7,
    gain_extra: 5,
    consume_payoff: 5,
    trigger_meta: 5,
    rule_override: 4,
  });

  const SOURCE_KIND_PRIORITY = Object.assign(Object.create(null), {
    unique: 6,
    keystone: 6,
    ascendancy: 5,
    notable: 4,
    support: 4,
    rune: 3,
    gem: 2,
  });

  // Generic pivot concepts that produce low-signal chains if allowed as intermediate bridges
  const NOISY_BRIDGE_CONCEPTS = new Set([
    "damage",
    "attack",
    "spell",
    "melee",
    "projectile",
    "aoe",
    "duration",
    "cooldown",
    "presence",
    "ally",
  ]);

  let _cachedRawRef = null;
  let _cachedIndex = null;

  function nowMs() {
    if (typeof performance !== "undefined" && typeof performance.now === "function") {
      return performance.now();
    }
    return Date.now();
  }

  function normalizeConcept(raw) {
    const cleaned = String(raw || "")
      .trim()
      .toLowerCase()
      .replace(/['’]/g, "")
      .replace(/[\s-]+/g, "_")
      .replace(/^_+|_+$/g, "");
    if (!cleaned) return "";
    return Object.hasOwn(CONCEPT_ALIASES, cleaned) ? CONCEPT_ALIASES[cleaned] : cleaned;
  }

  function expandConceptFilter(norm) {
    if (!norm) return null;
    if (Object.hasOwn(CONCEPT_FAMILIES, norm)) return new Set(CONCEPT_FAMILIES[norm]);
    return new Set([norm]);
  }

  function getEdgesArray(interactionsData) {
    if (Array.isArray(interactionsData)) return interactionsData;
    if (interactionsData && Array.isArray(interactionsData.edges)) return interactionsData.edges;
    return [];
  }

  function buildIndex(interactionsData) {
    const edges = getEdgesArray(interactionsData);
    if (_cachedRawRef === edges && _cachedIndex) return _cachedIndex;

    const byId = new Map();
    const byFrom = new Map();
    const byTo = new Map();
    const bySourceKind = new Map();
    const byEdgeType = new Map();

    for (const e of edges) {
      if (!e || !e.id) continue;
      byId.set(String(e.id).toLowerCase(), e);
      if (!bySourceKind.has(e.sourceKind)) bySourceKind.set(e.sourceKind, []);
      bySourceKind.get(e.sourceKind).push(e);
      if (!byEdgeType.has(e.edgeType)) byEdgeType.set(e.edgeType, []);
      byEdgeType.get(e.edgeType).push(e);
      for (const c of e.from || []) {
        if (!byFrom.has(c)) byFrom.set(c, []);
        byFrom.get(c).push(e);
      }
      for (const c of e.to || []) {
        if (!byTo.has(c)) byTo.set(c, []);
        byTo.get(c).push(e);
      }
    }

    _cachedRawRef = edges;
    _cachedIndex = { edges, byId, byFrom, byTo, bySourceKind, byEdgeType };
    return _cachedIndex;
  }

  function tokenizeQuery(query) {
    return String(query || "")
      .toLowerCase()
      .split(/\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }

  function formatCompactEdge(e) {
    const out = {
      id: e.id,
      sourceKind: e.sourceKind,
      sourceId: e.sourceId,
      sourceName: e.sourceName,
      edgeType: e.edgeType,
      from: e.from,
      to: e.to,
      line: e.line,
    };
    if (e.ascendancy) out.ascendancy = e.ascendancy;
    if (e.slot) out.slot = e.slot;
    return out;
  }

  // =========================================================================
  // 1. Direct Interaction Search & Detail Lookup
  // =========================================================================
  function getInteractionDetail(interactionsData, idOrName) {
    const idx = buildIndex(interactionsData);
    const key = String(idOrName || "").trim().toLowerCase();
    if (!key) return null;
    const direct = idx.byId.get(key);
    if (direct) return { ...direct };

    // Fallback: match by exact sourceName (returns all edges for that source)
    const byName = idx.edges.filter((e) => String(e.sourceName || "").toLowerCase() === key);
    if (byName.length === 1) return { ...byName[0] };
    if (byName.length > 1) {
      return {
        sourceKind: byName[0].sourceKind,
        sourceId: byName[0].sourceId,
        sourceName: byName[0].sourceName,
        ...(byName[0].ascendancy ? { ascendancy: byName[0].ascendancy } : {}),
        ...(byName[0].slot ? { slot: byName[0].slot } : {}),
        edgeCount: byName.length,
        edges: byName.map(formatCompactEdge),
      };
    }
    return null;
  }

  function searchInteractions(interactionsData, opts = {}) {
    const idx = buildIndex(interactionsData);
    const fromNorm = normalizeConcept(opts.from);
    const toNorm = normalizeConcept(opts.to);
    const fromSet = expandConceptFilter(fromNorm);
    const toSet = expandConceptFilter(toNorm);
    const edgeTypeFilter = String(opts.edgeType || "").trim().toLowerCase();
    const sourceKindFilter = String(opts.sourceKind || "").trim().toLowerCase();
    const slotFilter = String(opts.slot || "").trim().toLowerCase();
    const ascFilter = String(opts.ascendancy || "").trim().toLowerCase();
    const tokens = tokenizeQuery(opts.query);
    const queryAsConcept = tokens.length <= 2 ? normalizeConcept(opts.query) : "";
    const limit = Math.max(1, Math.min(30, Math.round(Number(opts.limit) || 10)));
    const offset = Math.max(0, Math.round(Number(opts.offset) || 0));

    // Use inverted index to narrow candidate pool when possible
    let pool = idx.edges;
    if (fromSet && fromSet.size === 1 && idx.byFrom.has(fromNorm)) {
      pool = idx.byFrom.get(fromNorm);
    } else if (toSet && toSet.size === 1 && idx.byTo.has(toNorm)) {
      pool = idx.byTo.get(toNorm);
    } else if (edgeTypeFilter && idx.byEdgeType.has(edgeTypeFilter)) {
      pool = idx.byEdgeType.get(edgeTypeFilter);
    } else if (sourceKindFilter && idx.bySourceKind.has(sourceKindFilter)) {
      pool = idx.bySourceKind.get(sourceKindFilter);
    }

    const scored = [];
    for (const e of pool) {
      if (edgeTypeFilter && e.edgeType !== edgeTypeFilter) continue;
      if (sourceKindFilter && e.sourceKind !== sourceKindFilter) continue;
      if (slotFilter && !String(e.slot || "").toLowerCase().includes(slotFilter)) continue;
      if (ascFilter && !String(e.ascendancy || "").toLowerCase().includes(ascFilter)) continue;

      let exactFrom = false;
      if (fromSet) {
        const hit = (e.from || []).some((c) => fromSet.has(c));
        if (!hit) continue;
        exactFrom = (e.from || []).includes(fromNorm);
      }

      let exactTo = false;
      if (toSet) {
        const hit = (e.to || []).some((c) => toSet.has(c));
        if (!hit) continue;
        exactTo = (e.to || []).includes(toNorm);
      }

      if (tokens.length) {
        const hay = `${e.sourceName} ${e.sourceKind} ${e.ascendancy || ""} ${e.slot || ""} ${e.edgeType} ${(e.from || []).join(" ")} ${(e.to || []).join(" ")} ${e.line}`.toLowerCase();
        const haySpaced = hay.replace(/_/g, " ");
        const ok = tokens.every((t) => hay.includes(t) || haySpaced.includes(t));
        if (!ok) continue;
      }

      let score =
        (EDGE_TYPE_PRIORITY[e.edgeType] || 2) * 3 +
        (SOURCE_KIND_PRIORITY[e.sourceKind] || 1) * 2;
      if (exactFrom) score += 10;
      if (exactTo) score += 10;
      if (queryAsConcept && ((e.from || []).includes(queryAsConcept) || (e.to || []).includes(queryAsConcept))) {
        score += 8;
      }
      if (tokens.length && String(e.sourceName || "").toLowerCase().includes(tokens.join(" "))) {
        score += 12;
      }

      scored.push({ e, score });
    }

    scored.sort(
      (a, b) =>
        b.score - a.score ||
        a.e.sourceName.localeCompare(b.e.sourceName) ||
        a.e.id.localeCompare(b.e.id),
    );

    return {
      kind: "interactions",
      total: scored.length,
      offset,
      limit,
      items: scored.slice(offset, offset + limit).map((x) => formatCompactEdge(x.e)),
    };
  }

  // =========================================================================
  // 2. 2-Hop Transitive Build-Around Chain Discovery
  // =========================================================================
  const DEFENSIVE_TAKEN_RE =
    /\btaken\s+as\b|\bdamage\s+from\s+hits\s+taken\b|\bdamage\s+taken\b/i;
  const ENEMY_DEBUFF_TAKEN_RE =
    /\byou\s+inflict\b[\s\S]*\bdamage\s+taken\b/i;

  function getEdgePolarity(e) {
    const line = String(e?.line || "");
    if (!line) return "offensive";
    if (ENEMY_DEBUFF_TAKEN_RE.test(line)) return "offensive";
    if (DEFENSIVE_TAKEN_RE.test(line)) return "defensive";
    return "offensive";
  }

  function sourceFamilyKey(e) {
    // Prevent pairing "Culmination I" with "Culmination II" or two mods from the same unique
    return String(e.sourceName || "")
      .toLowerCase()
      .replace(/\s+(?:i|ii|iii|iv|v)$/i, "")
      .trim();
  }

  function findInteractionChains(interactionsData, concept, opts = {}) {
    const idx = buildIndex(interactionsData);
    const startNorm = normalizeConcept(concept || opts.from || opts.query);
    if (!startNorm) {
      return {
        kind: "interactions",
        mode: "chains",
        concept: "",
        total: 0,
        limit: 0,
        chains: [],
      };
    }

    const startSet = expandConceptFilter(startNorm);
    const targetNorm = normalizeConcept(opts.to);
    const targetSet = expandConceptFilter(targetNorm);
    const edgeTypeFilter = String(opts.edgeType || "").trim().toLowerCase();
    const sourceKindFilter = String(opts.sourceKind || "").trim().toLowerCase();
    const limit = Math.max(1, Math.min(20, Math.round(Number(opts.limit) || 8)));

    // Collect Hop 1 edges originating from startConcept
    const hop1Pool = [];
    const seenHop1 = new Set();
    for (const sc of startSet) {
      for (const e of idx.byFrom.get(sc) || []) {
        if (seenHop1.has(e.id)) continue;
        seenHop1.add(e.id);
        hop1Pool.push(e);
      }
    }

    const rawChains = [];
    const seenPairKeys = new Set();

    const considerChain = (edgeA, bridgeConcept, edgeB, modeTag) => {
      if (edgeA.sourceId === edgeB.sourceId && edgeA.sourceKind === edgeB.sourceKind) return;
      const famA = sourceFamilyKey(edgeA);
      const famB = sourceFamilyKey(edgeB);
      if (famA === famB) return;

      // Never mix defensive incoming damage-taken edges with offensive outgoing damage/ailment edges
      const polA = getEdgePolarity(edgeA);
      const polB = getEdgePolarity(edgeB);
      if (polA !== polB) return;

      if (edgeTypeFilter && edgeA.edgeType !== edgeTypeFilter && edgeB.edgeType !== edgeTypeFilter) {
        return;
      }
      if (
        sourceKindFilter &&
        edgeA.sourceKind !== sourceKindFilter &&
        edgeB.sourceKind !== sourceKindFilter
      ) {
        return;
      }

      // Pick the most meaningful target concept from edgeB.to
      const validTargets = (edgeB.to || []).filter((c) => c !== bridgeConcept);
      const endConcepts = validTargets.length ? validTargets : edgeB.to || [];
      if (!endConcepts.length) return;

      if (targetSet && !endConcepts.some((c) => targetSet.has(c))) return;

      const targetConcept = targetSet
        ? endConcepts.find((c) => targetSet.has(c)) || endConcepts[0]
        : endConcepts.find((c) => !NOISY_BRIDGE_CONCEPTS.has(c) && c !== startNorm) ||
          endConcepts[0];

      // Deduplicate by (sourceA, sourceB, bridge, target)
      const pairKey = `${famA}|${famB}|${bridgeConcept}|${targetConcept}`;
      if (seenPairKeys.has(pairKey)) return;
      seenPairKeys.add(pairKey);

      let score =
        (EDGE_TYPE_PRIORITY[edgeA.edgeType] || 2) * 4 +
        (EDGE_TYPE_PRIORITY[edgeB.edgeType] || 2) * 4 +
        (SOURCE_KIND_PRIORITY[edgeA.sourceKind] || 1) * 3 +
        (SOURCE_KIND_PRIORITY[edgeB.sourceKind] || 1) * 3;

      // Cross-sourceKind bonus (e.g. Unique + Ascendancy, Keystone + Unique, Unique + Notable)
      if (edgeA.sourceKind !== edgeB.sourceKind) score += 10;
      // Distinct slot bonus when combining two uniques (can actually be equipped together!)
      if (edgeA.sourceKind === "unique" && edgeB.sourceKind === "unique") {
        if (edgeA.slot && edgeB.slot && edgeA.slot === edgeB.slot && edgeA.slot !== "ring") {
          score -= 18; // Conflicting unique slot (two helmets / two body armours)
        } else {
          score += 6;
        }
      }
      // Bonus for exact start concept match
      if ((edgeA.from || []).includes(startNorm)) score += 6;
      // Bonus for genuine multi-axis transformation (start -> bridge -> different end)
      if (bridgeConcept !== startNorm && targetConcept !== startNorm && targetConcept !== bridgeConcept) {
        score += 12;
      }
      // Bonus for classic conversion/bridge -> ailment/bridge combos
      if (
        (edgeA.edgeType === "conversion" || edgeA.edgeType === "stat_bridge") &&
        (edgeB.edgeType === "ailment_bridge" ||
          edgeB.edgeType === "stat_bridge" ||
          edgeB.edgeType === "conversion" ||
          edgeB.edgeType === "consume_payoff")
      ) {
        score += 10;
      }
      if (modeTag === "enabler_payoff") score += 4;
      if (NOISY_BRIDGE_CONCEPTS.has(targetConcept)) score -= 6;
      if (edgeA.sourceKind === "gem" && edgeB.sourceKind === "gem") score -= 10;

      const arrow =
        bridgeConcept === startNorm
          ? `${startNorm} (override/cap) -> ${targetConcept}`
          : `${startNorm} -> ${bridgeConcept} -> ${targetConcept}`;

      rawChains.push({
        concept: startNorm,
        bridge: bridgeConcept,
        target: targetConcept,
        polarity: polA,
        score,
        summary: `${edgeA.sourceName} [${edgeA.sourceKind}] + ${edgeB.sourceName} [${edgeB.sourceKind}]: ${arrow}`,
        hop1: formatCompactEdge(edgeA),
        hop2: formatCompactEdge(edgeB),
        _famA: famA,
        _famB: famB,
      });
    };

    for (const edgeA of hop1Pool) {
      // A) Forward transitive 2-hop: start -> mid -> end
      for (const mid of edgeA.to || []) {
        if (mid === startNorm || NOISY_BRIDGE_CONCEPTS.has(mid)) continue;
        const hop2List = idx.byFrom.get(mid) || [];
        for (const edgeB of hop2List) {
          // Skip pure self-loops on hop2 unless it's a rule_override cap/enabler
          if (
            (edgeB.to || []).length === 1 &&
            edgeB.to[0] === mid &&
            edgeB.edgeType !== "rule_override"
          ) {
            continue;
          }
          considerChain(edgeA, mid, edgeB, "transitive");
        }
      }

      // B) Enabler/Override + Bridge synergy on the same pivot concept
      // e.g. Turtle Charm / Renly's Training (rule_override on block) + Chernobog's Pillar (block -> fire)
      if (
        edgeA.edgeType === "rule_override" &&
        (edgeA.to || []).some((c) => startSet.has(c))
      ) {
        for (const sc of startSet) {
          for (const edgeB of idx.byFrom.get(sc) || []) {
            if (
              edgeB.edgeType === "stat_bridge" ||
              edgeB.edgeType === "conversion" ||
              edgeB.edgeType === "gain_extra" ||
              edgeB.edgeType === "ailment_bridge" ||
              edgeB.edgeType === "consume_payoff"
            ) {
              considerChain(edgeA, sc, edgeB, "enabler_payoff");
            }
          }
        }
      }
    }

    rawChains.sort(
      (a, b) =>
        b.score - a.score ||
        a.hop1.sourceName.localeCompare(b.hop1.sourceName) ||
        a.hop2.sourceName.localeCompare(b.hop2.sourceName),
    );

    // Diversity filter: cap how many chains reuse the exact same hop1 or hop2 source so results stay creative
    const diverse = [];
    const usedHop1Count = new Map();
    const usedUnorderedPair = new Set();
    for (const ch of rawChains) {
      const unordered = [ch._famA, ch._famB].sort().join("|");
      if (usedUnorderedPair.has(unordered)) continue;
      const c1 = usedHop1Count.get(ch._famA) || 0;
      if (c1 >= 2 && diverse.length < limit) continue;
      usedUnorderedPair.add(unordered);
      usedHop1Count.set(ch._famA, c1 + 1);
      const { _famA, _famB, ...clean } = ch;
      diverse.push(clean);
      if (diverse.length >= limit) break;
    }

    // Backfill if diversity cap left fewer than limit
    if (diverse.length < limit) {
      const already = new Set(diverse.map((c) => `${c.hop1.id}|${c.hop2.id}`));
      for (const ch of rawChains) {
        const k = `${ch.hop1.id}|${ch.hop2.id}`;
        if (already.has(k)) continue;
        already.add(k);
        const { _famA, _famB, ...clean } = ch;
        diverse.push(clean);
        if (diverse.length >= limit) break;
      }
    }

    return {
      kind: "interactions",
      mode: "chains",
      concept: startNorm,
      ...(targetNorm ? { target: targetNorm } : {}),
      total: rawChains.length,
      limit,
      chains: diverse,
    };
  }

  // =========================================================================
  // 3. Full PoE 2 Ascendancy Comparator (compareAscendancies)
  // =========================================================================
  const _ascGraphsCache = new WeakMap();

  function buildAscendancyGraphs(tree, nodes) {
    if (tree && typeof tree === "object" && _ascGraphsCache.has(tree)) {
      return _ascGraphsCache.get(tree);
    }
    const ascToClass = Object.create(null);
    for (const [clsName, ascList] of Object.entries(tree?.classes || {})) {
      for (const ascName of ascList || []) {
        ascToClass[ascName] = clsName;
      }
    }

    const byAsc = new Map();
    for (const n of Object.values(nodes || {})) {
      if (!n || !n.a) continue;
      if (!byAsc.has(n.a)) byAsc.set(n.a, []);
      byAsc.get(n.a).push(n);
    }

    const graphs = [];
    for (const [ascName, list] of byAsc.entries()) {
      const startNode = list.find((n) => n.k === "start");
      if (!startNode) continue;

      // Reachability BFS from startNode inside this ascendancy
      const reachableIds = [];
      const visited = new Set([startNode.id]);
      const q = [startNode.id];
      for (let qi = 0; qi < q.length; qi++) {
        const cur = nodes[q[qi]];
        if (!cur) continue;
        for (const nbId of cur.e) {
          const nb = nodes[nbId];
          if (nb && nb.a === ascName && !visited.has(nbId)) {
            visited.add(nbId);
            reachableIds.push(nbId);
            q.push(nbId);
          }
        }
      }
      if (!reachableIds.length) continue;

      graphs.push({
        ascendancy: ascName,
        className: ascToClass[ascName] || "",
        startId: startNode.id,
        nodeIds: reachableIds,
      });
    }
    graphs.sort((a, b) => a.ascendancy.localeCompare(b.ascendancy));
    if (tree && typeof tree === "object") {
      _ascGraphsCache.set(tree, graphs);
    }
    return graphs;
  }

  // Connected subset enumeration charging only paid Ascendancy points starting from startId,
  // with safe hub-leaf pruning ONLY for giant forge/warband hubs (>8 direct leaf children).
  function enumerateAscendancySubsets(graph, nodes, budget, singleScoreMap) {
    const startNode = nodes[graph.startId];
    if (!startNode) return [];

    // Identify pruned leaf set for massive star-hubs (Smith's Masterwork 12 leaves, Lessons in War 11 leaves)
    const prunedSet = new Set();
    const maxHubLeaves = Math.min(7, Math.max(5, budget));
    for (const nid of graph.nodeIds) {
      const n = nodes[nid];
      if (!n) continue;
      const directLeaves = [];
      for (const nbId of n.e) {
        const nb = nodes[nbId];
        if (!nb || nb.a !== graph.ascendancy || nb.k === "start") continue;
        // Count in-ascendancy neighbors of nb
        let deg = 0;
        for (const x of nb.e) {
          if (nodes[x] && nodes[x].a === graph.ascendancy) deg++;
        }
        if (deg === 1) directLeaves.push(nbId);
      }
      if (directLeaves.length > maxHubLeaves) {
        directLeaves.sort(
          (a, b) => (singleScoreMap.get(b) ?? 0) - (singleScoreMap.get(a) ?? 0) || a - b,
        );
        for (let i = maxHubLeaves; i < directLeaves.length; i++) {
          prunedSet.add(directLeaves[i]);
        }
      }
    }

    const activeIds = graph.nodeIds.filter((id) => !prunedSet.has(id));
    const cost = activeIds.map((id) => nodes[id].isFreeAllocate ? 0 : 1);
    const effBudget = Math.min(budget, cost.reduce((sum, x) => sum + x, 0));
    if (effBudget <= 0) return [];

    const idxOf = new Map(activeIds.map((id, i) => [id, i]));
    const adj = activeIds.map((id) => {
      const out = [];
      for (const nb of nodes[id].e) {
        if (idxOf.has(nb)) out.push(idxOf.get(nb));
      }
      return out;
    });

    const startNbs = [];
    for (const nb of startNode.e) {
      if (idxOf.has(nb)) startNbs.push(idxOf.get(nb));
    }

    const subsets = [];
    const MAX_SUBSETS = 2500;
    const chosen = [];
    function conflicts(idx, depth) {
      const parent = nodes[activeIds[idx]].choiceParent;
      if (!parent) return false;
      for (let i = 0; i < depth; i++) {
        if (nodes[activeIds[chosen[i]]].choiceParent === parent) return true;
      }
      return false;
    }

    if (activeIds.length <= 30) {
      // Fast 32-bit bitmask DFS iterating only set bits
      const adjMask = adj.map((nbs) => {
        let m = 0;
        for (let j = 0; j < nbs.length; j++) m |= 1 << nbs[j];
        return m;
      });
      let initCand = 0;
      for (let j = 0; j < startNbs.length; j++) initCand |= 1 << startNbs[j];

      const dfs32 = (chosenMask, depth, candMask, forbidMask, paid = 0) => {
        if (subsets.length >= MAX_SUBSETS) return;
        if (paid === effBudget) {
          const ids = new Array(depth);
          for (let i = 0; i < depth; i++) ids[i] = activeIds[chosen[i]];
          subsets.push(ids);
          return;
        }
        let avail = candMask & ~forbidMask;
        let localForbid = forbidMask;
        while (avail !== 0) {
          const bit = avail & -avail;
          avail ^= bit;
          const idx = 31 - Math.clz32(bit);
          if (conflicts(idx, depth)) continue;
          chosen[depth] = idx;
          const nextChosen = chosenMask | bit;
          const nextCand = (candMask & ~bit) | (adjMask[idx] & ~nextChosen);
          dfs32(nextChosen, depth + 1, nextCand, localForbid | bit, paid + cost[idx]);
          localForbid |= bit;
          if (subsets.length >= MAX_SUBSETS) return;
        }
      };
      dfs32(0, 0, initCand, 0);
      return subsets;
    }

    function dfsBig(chosenMask, depth, candMask, forbidMask, paid = 0) {
      if (subsets.length >= MAX_SUBSETS) return;
      if (paid === effBudget) {
        const ids = new Array(depth);
        for (let i = 0; i < depth; i++) ids[i] = activeIds[chosen[i]];
        subsets.push(ids);
        return;
      }

      const avail = candMask & ~forbidMask;
      let localForbid = forbidMask;
      for (let i = 0; i < activeIds.length; i++) {
        const bit = 1n << BigInt(i);
        if ((avail & bit) === 0n) continue;
        if (conflicts(i, depth)) continue;
        chosen[depth] = i;
        let nextCand = candMask & ~bit;
        const nbs = adj[i];
        for (let j = 0; j < nbs.length; j++) {
          const nbBit = 1n << BigInt(nbs[j]);
          if ((chosenMask & nbBit) === 0n) nextCand |= nbBit;
        }
        dfsBig(chosenMask | bit, depth + 1, nextCand, localForbid | bit, paid + cost[i]);
        localForbid |= bit;
        if (subsets.length >= MAX_SUBSETS) return;
      }
    }

    let initCand = 0n;
    for (const i of startNbs) initCand |= 1n << BigInt(i);
    dfsBig(0n, 0, initCand, 0n);
    return subsets;
  }

  function compareAscendancies(engine, build, opts = {}) {
    const t0 = nowMs();
    const safeBuild = build && typeof build === "object" ? build : {};
    const BE = engine.getBuildEval();
    const { tree, nodes } = engine.getData();

    const rawBudget = Number(opts.budget);
    const budget =
      Number.isFinite(rawBudget) && rawBudget > 0
        ? Math.max(2, Math.min(8, Math.round(rawBudget)))
        : 8;
    const sameClassOnly = opts.sameClassOnly === true;
    const metric =
      opts.metric === "dps" || opts.metric === "ehp" ? opts.metric : "combined";
    const ehpWeight =
      opts.ehpWeight != null && Number.isFinite(Number(opts.ehpWeight))
        ? Math.max(0, Math.min(1, Number(opts.ehpWeight)))
        : 0.35;
    const limit = Math.max(1, Math.min(30, Math.round(Number(opts.limit) || 8)));

    const scoreOf = (dpsPct, ehpPct) => {
      if (metric === "dps") return dpsPct;
      if (metric === "ehp") return ehpPct;
      return (1 - ehpWeight) * dpsPct + ehpWeight * ehpPct;
    };

    const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100;

    // 1. Evaluate current build baseline (with autoDeriveUptimes: true)
    const basePs = opts.playstyle
      ? BE.normalizePlaystyle(opts.playstyle, safeBuild)
      : BE.getPlaystyle(safeBuild, opts);
    const exactEvalOpts = {
      source: opts.source || "combined",
      set: opts.set || "I",
      includeConditional: !!opts.includeConditional,
      gemLevel: opts.gemLevel || null,
      playstyle: basePs,
      pinnedStates: opts.pinnedStates,
      scenario: opts.scenario,
      usePlaystyle: true,
      autoDeriveUptimes: true,
    };
    // Candidate builds share sockets and support toggles. Profiles still
    // depend on conversions, which the evaluator keys separately.
    exactEvalOpts._comparisonProfiles = new Map();
    const baseRot = BE.evaluateRotation(safeBuild, exactEvalOpts);
    const baseDpsRaw = baseRot.dpsRaw || 0;
    const baseEhp = baseRot.defences?.ehp || 0;
    const baseMinHit = baseRot.defences?.maxHit?.min ?? 0;

    // 2. Build stripped build (all current ascendancy nodes removed) & compute fast baseline once
    const strippedIds = (safeBuild?.ids || []).filter((id) => {
      const n = nodes[id];
      return n && !n.a;
    });
    const strippedBuild = {
      ...safeBuild,
      asc: "",
      ids: strippedIds,
    };
    const fastBaseline = BE.getFastBaseline(strippedBuild, {
      source: exactEvalOpts.source,
      set: exactEvalOpts.set,
      includeConditional: exactEvalOpts.includeConditional,
      gemLevel: exactEvalOpts.gemLevel,
      pinnedStates: opts.pinnedStates,
      scenario: opts.scenario,
      playstyle: basePs,
    });

    // 3. Collect all candidate ascendancies
    const allGraphs = buildAscendancyGraphs(tree, nodes).map((g) => ({
      ...g,
      nodeIds: g.nodeIds.filter((id) => !nodes[id].vr ||
        (nodes[id].vr[1] != null && engine.variantVisible(nodes[id], safeBuild, nodes))),
    }));
    const graphs = sameClassOnly
      ? allGraphs.filter((g) => g.className === safeBuild?.cls)
      : allGraphs;

    // 4. Single-node pre-scoring across ALL candidate ascendancy nodes in ONE fast batch!
    const allAscNodeEntries = [];
    for (const g of graphs) {
      for (const nid of g.nodeIds) {
        allAscNodeEntries.push([nid, [nid]]);
      }
    }
    const singleBatch = BE.evaluateNodePathsBatch(fastBaseline, allAscNodeEntries);
    const singleScoreMap = new Map();
    const complexNodeSet = new Set();
    const unmodeledByNode = new Map();

    for (let i = 0; i < singleBatch.length; i++) {
      const ev = singleBatch[i];
      const nid = ev.id;
      const sc = scoreOf(ev.dpsDeltaPct, ev.ehpDeltaPct);
      const parseRec = fastBaseline.nodeParseMap?.get(nid);
      if (parseRec?.hasComplex && !(parseRec.summonOnly && !fastBaseline.needsSummon)) complexNodeSet.add(nid);
      if (parseRec?.unmodeled?.length) {
        unmodeledByNode.set(nid, parseRec.unmodeled.slice());
      }
      // Small tie-break bonus for notables and complex/unmodeled notables when numeric deltas are equal
      const node = nodes[nid];
      const notableBonus = node?.k === "big" ? 0.05 : 0;
      singleScoreMap.set(nid, sc + notableBonus);
    }

    // 5. Per-Ascendancy connected subset enumeration + fast batch screening + exact top evaluation
    const ranked = [];
    for (const g of graphs) {
      const subsets = enumerateAscendancySubsets(g, nodes, budget, singleScoreMap);
      if (!subsets.length) continue;

      // Score all enumerated connected subsets via additive heuristic
      const scoredSubsets = subsets.map((ids) => {
        let sum = 0;
        let hasComplex = false;
        let notableCount = 0;
        for (let i = 0; i < ids.length; i++) {
          const nid = ids[i];
          sum += singleScoreMap.get(nid) || 0;
          if (complexNodeSet.has(nid)) hasComplex = true;
          if (nodes[nid]?.k === "big") notableCount++;
        }
        return { ids, heur: sum, hasComplex, notableCount };
      });
      scoredSubsets.sort((a, b) => b.heur - a.heur || b.notableCount - a.notableCount);

      // Select top 18 subsets by heuristic + ensure top 2 subsets for each complex notable are tested
      const shortlist = [];
      const seenKeys = new Set();
      const pushCandidate = (item) => {
        const key = item.ids.slice().sort((a, b) => a - b).join(",");
        if (seenKeys.has(key)) return;
        seenKeys.add(key);
        shortlist.push(item.ids);
      };

      const hasAnyComplex = g.nodeIds.some((id) => complexNodeSet.has(id));
      const maxHeurKeep = Math.min(hasAnyComplex ? 10 : 24, scoredSubsets.length);
      for (let i = 0; i < maxHeurKeep; i++) pushCandidate(scoredSubsets[i]);

      // Guarantee complex notables (like Hulking Form, Chayula's Gift, Coal Stoker) get evaluated even if additive heuristic undervalued them
      const complexInAsc = g.nodeIds.filter((id) => complexNodeSet.has(id) && nodes[id]?.k === "big");
      for (const cid of complexInAsc) {
        for (let i = 0; i < scoredSubsets.length; i++) {
          if (scoredSubsets[i].ids.includes(cid)) {
            pushCandidate(scoredSubsets[i]);
            break;
          }
        }
      }

      // Evaluate shortlist via evaluateNodePathsBatch against strippedBaseline
      const batchInput = shortlist.map((ids, idx) => [idx, ids]);
      const batchRes = BE.evaluateNodePathsBatch(fastBaseline, batchInput);

      let bestIdx = 0;
      let bestFastScore = -Infinity;
      let secondIdx = -1;
      let secondFastScore = -Infinity;
      for (let i = 0; i < batchRes.length; i++) {
        const r = batchRes[i];
        const s = scoreOf(r.dpsDeltaPct, r.ehpDeltaPct);
        if (s > bestFastScore) {
          secondFastScore = bestFastScore;
          secondIdx = bestIdx;
          bestFastScore = s;
          bestIdx = i;
        } else if (s > secondFastScore) {
          secondFastScore = s;
          secondIdx = i;
        }
      }

      // Run exact evaluateRotation (with autoDeriveUptimes: true + real asc name for Shaman etc.) on winner (+ close runner-up if near-tied)
      const finalIndices = [bestIdx];
      if (secondIdx >= 0 && secondIdx !== bestIdx && bestFastScore - secondFastScore < 0.75) {
        finalIndices.push(secondIdx);
      }

      let bestExact = null;
      const candExactOpts = {
        ...exactEvalOpts,
        _screening: true,
        _equippedArmour: fastBaseline.evalOpts?._equippedArmour,
        _equippedWeapon: fastBaseline.evalOpts?._equippedWeapon,
        _hasGear: fastBaseline.evalOpts?._hasGear,
      };
      for (const fi of finalIndices) {
        const pathIds = shortlist[fi];
        const candBuild = {
          ...strippedBuild,
          asc: g.ascendancy,
          ids: strippedIds.concat(pathIds),
        };
        const hasComplexInPath = pathIds.some((id) => complexNodeSet.has(id));
        const fastAgg =
          !hasComplexInPath && typeof BE.applyNodeDeltasFast === "function"
            ? BE.applyNodeDeltasFast(fastBaseline, pathIds, [])
            : null;
        const candRot = BE.evaluateRotation(
          candBuild,
          fastAgg ? { ...candExactOpts, agg: fastAgg } : candExactOpts,
        );
        const cDpsRaw = candRot.dpsRaw || 0;
        const cEhp = candRot.defences?.ehp || 0;
        const cMinHit = candRot.defences?.maxHit?.min ?? 0;

        const dpsDelta = Math.round(cDpsRaw - baseDpsRaw);
        const dpsPct = baseDpsRaw > 0 ? r2((cDpsRaw / baseDpsRaw - 1) * 100) : 0;
        const ehpDelta = Math.round(cEhp - baseEhp);
        const ehpPct = baseEhp > 0 ? r2((cEhp / baseEhp - 1) * 100) : 0;
        const minMaxHitDelta = engine.subMaxHit(cMinHit, baseMinHit);
        const combinedScore = r2(scoreOf(dpsPct, ehpPct));

        if (!bestExact || combinedScore > bestExact.combinedScore) {
          bestExact = {
            pathIds,
            dpsDelta,
            dpsPct,
            ehpDelta,
            ehpPct,
            minMaxHitDelta,
            combinedScore,
          };
        }
      }

      // Format bestPath cleanly (notables + travel nodes in order)
      const bestPath = bestExact.pathIds.map((nid) => {
        const info = engine.getNodeInfo(nid, safeBuild?.cls);
        return {
          id: nid,
          name: info?.name || "",
          ...(info?.kind === "big" ? { notable: true } : {}),
        };
      });

      // Surface high-impact unmodeled mechanical ascendancy notables (prioritizing those in bestPath, then other notables in the ascendancy)
      const bestSet = new Set(bestExact.pathIds);
      const unmodeledNotables = [];
      const notableIdsOrdered = [
        ...bestExact.pathIds.filter((id) => nodes[id]?.k === "big"),
        ...g.nodeIds.filter((id) => nodes[id]?.k === "big" && !bestSet.has(id)),
      ];
      for (const nid of notableIdsOrdered) {
        const uLines = unmodeledByNode.get(nid);
        const info = engine.getNodeInfo(nid, safeBuild?.cls);
        if (!info) continue;
        // Also capture Grants Skill / purely mechanical notables whose stats didn't parse numerically
        let lines = uLines && uLines.length ? uLines : [];
        if (!lines.length && info.stats.length) {
          const mechLines = info.stats.filter((l) =>
            /Grants Skill:|increased effect of Small Passive|Glory|Honour|Unbound|Aftershock|Trigger|Explode|instead|Ignore|Double|Remnant|Cannot|Companion|Totem|Warcry|Blocked/i.test(
              l,
            ),
          );
          if (mechLines.length) lines = mechLines;
        }
        if (!lines.length) continue;
        unmodeledNotables.push({
          id: nid,
          name: info.name,
          inBestPath: bestSet.has(nid),
          text: lines.slice(0, 2).join(" · "),
        });
        if (unmodeledNotables.length >= 4) break;
      }

      ranked.push({
        ascendancy: g.ascendancy,
        className: g.className,
        sameClass: g.className === safeBuild?.cls,
        bestPath,
        dpsDelta: bestExact.dpsDelta,
        dpsPct: bestExact.dpsPct,
        ehpDelta: bestExact.ehpDelta,
        ehpPct: bestExact.ehpPct,
        minMaxHitDelta: bestExact.minMaxHitDelta,
        combinedScore: bestExact.combinedScore,
        unmodeledNotables,
      });
    }

    ranked.sort(
      (a, b) =>
        b.combinedScore - a.combinedScore ||
        b.dpsPct - a.dpsPct ||
        a.ascendancy.localeCompare(b.ascendancy),
    );

    return {
      currentAscendancy: safeBuild?.asc || "",
      currentClass: safeBuild?.cls || "",
      budget,
      metric,
      sameClassOnly,
      totalEvaluated: ranked.length,
      baseline: {
        dps: Math.round(baseDpsRaw),
        ehp: Math.round(baseEhp),
        minMaxHit: Number.isFinite(baseMinHit) ? Math.round(baseMinHit) : baseMinHit,
      },
      ranked: ranked.slice(0, limit),
      computedMs: +(nowMs() - t0).toFixed(2),
    };
  }

  return {
    normalizeConcept,
    getEdgePolarity,
    buildIndex,
    searchInteractions,
    getInteractionDetail,
    findInteractionChains,
    compareAscendancies,
  };
});
