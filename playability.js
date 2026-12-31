// Playability & Resource Reality Engine + Realistic Budget Rare/Rune Optimizer for Exile Atlas.
// Works identically in Browser (window.AtlasPlayability) and Node.js (require('./public/playability.js')).
// Zero DOM dependencies; never mutates caller build or data objects.
(function (root, factory) {
  const api = factory(root);
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root && typeof root === "object") {
    root.AtlasPlayability = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  "use strict";

  const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

  const BUDGET_PROFILES = Object.assign(Object.create(null), {
    league_start: {
      id: "league_start",
      label: "League Start",
      maxIlvl: 55,
      minTierRank: 4,
      rollFactor: 0.45,
      modCount: 4,
      runeTiers: new Set(["lesser", "normal"]),
      allowSoulCoreNormal: false,
      allowSoulCoreEndgame: false,
      maxRuneReqLevel: 45,
    },
    mid: {
      id: "mid",
      label: "Mid-Budget",
      maxIlvl: 72,
      minTierRank: 2,
      rollFactor: 0.65,
      modCount: 5,
      runeTiers: new Set(["lesser", "normal", "greater"]),
      allowSoulCoreNormal: true,
      allowSoulCoreEndgame: false,
      maxRuneReqLevel: 49,
    },
    endgame: {
      id: "endgame",
      label: "Endgame",
      maxIlvl: 82,
      minTierRank: 1,
      rollFactor: 0.85,
      modCount: 6,
      runeTiers: new Set(["lesser", "normal", "greater", "perfect"]),
      allowSoulCoreNormal: true,
      allowSoulCoreEndgame: true,
      maxRuneReqLevel: 100,
    },
  });

  const RUNE_TIER_RANK = Object.assign(Object.create(null), {
    lesser: 1,
    normal: 2,
    greater: 3,
    perfect: 4,
    endgame: 5,
  });

  // Fallback bases when a build has an empty slot (e.g., tree-only theorycraft like Frostfang Wolf)
  const DEFAULT_SLOT_BASES = Object.assign(Object.create(null), {
    belt: "Double Belt",
    ring: "Ruby Ring",
    amulet: "Solar Amulet",
    helmet: "Ornate Helm",
    body_armour: "Ornate Plate",
    gloves: "Ornate Gauntlets",
    boots: "Ornate Greaves",
    shield: "Blacksteel Tower Shield",
    focus: "Tonal Focus",
    quiver: "Volant Quiver",
    one_hand_weapon: "Flanged Mace",
    two_hand_weapon: "Oak Greathammer",
    talisman: "Lumbering Talisman",
    bow: "Composite Bow",
    crossbow: "Dyad Crossbow",
    staff: "Chiming Staff",
    wand: "Acrid Wand",
    sceptre: "Rattling Sceptre",
    jewel: "Ruby",
  });

  const MARTIAL_WEAPON_CLASSES = new Set([
    "One Hand Mace",
    "Two Hand Mace",
    "One Hand Axe",
    "Two Hand Axe",
    "One Hand Sword",
    "Two Hand Sword",
    "Quarterstaff",
    "Spear",
    "Flail",
    "Dagger",
    "Claw",
    "Bow",
    "Crossbow",
    "Talisman",
  ]);

  const PASSIVE_OR_SYSTEM_SKILL_NAMES = new Set([
    "mace strike",
    "bow shot",
    "crossbow shot",
    "quarterstaff strike",
    "spear stab",
    "unarmed strike",
    "raise shield",
    "dodge roll",
    "thornsplayer",
    "default attack",
    "portal",
    "radiance",
    "harbinger of madness",
    "into the breach",
    "herald of chayula",
  ]);

  const FLAVOR_RUNE_RE =
    /destroys the item|crafted modifier|transforms all|corrupts|can be socketed|cannot be modified|socketed into a unique|maximum quality is|rarity of items found|gold found|light radius|runic ward|charm charges|flask charges|reduced attribute requirements|\+\d+ (?:intelligence|strength|dexterity) requirement/i;

  const COMBAT_STAT_HINT_RE =
    /damage|attack speed|cast speed|critical|life|mana|energy shield|armour|evasion|resistance|block|strength|dexterity|intelligence|attribute|spirit|level of|penetration|chill|freeze|shock|ignite|bleed|poison|impale|blind|rage|accuracy|movement speed|leech|deflect|physical|fire|cold|lightning|chaos|elemental|spell|melee|projectile/i;

  const NON_COMBAT_AFFIX_GROUPS = new Set([
    "ItemFoundRarityIncrease",
    "ItemFoundRarityIncreasePrefix",
    "LightRadius",
  ]);

  function nowMs() {
    return typeof performance !== "undefined" && typeof performance.now === "function"
      ? performance.now()
      : Date.now();
  }

  function r1(v) {
    return Math.round(Number(v || 0) * 10) / 10;
  }

  function r2(v) {
    return Math.round(Number(v || 0) * 100) / 100;
  }

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function isNodeEnv() {
    return (
      typeof process !== "undefined" &&
      process.versions &&
      Boolean(process.versions.node) &&
      typeof require === "function"
    );
  }

  function resolveEngine(data, opts) {
    if (opts && opts.engine) return opts.engine;
    if (data && data.AtlasEngine) return data.AtlasEngine;
    if (root && root.AtlasEngine) return root.AtlasEngine;
    if (isNodeEnv()) {
      try {
        return require("./engine.js");
      } catch {
        return null;
      }
    }
    return null;
  }

  function unwrapArray(raw, key) {
    if (Array.isArray(raw)) return raw;
    if (raw && typeof raw === "object" && Array.isArray(raw[key])) return raw[key];
    return [];
  }

  function resolveContext(data, opts) {
    const engine = resolveEngine(data, opts);
    let engineData = null;
    if (engine && typeof engine.getData === "function") {
      try {
        engineData = engine.getData();
      } catch {
        engineData = null;
      }
    }

    const BE =
      (opts && opts.BuildEval) ||
      (data && data.BuildEval) ||
      (engine && typeof engine.getBuildEval === "function"
        ? (() => {
            try {
              return engine.getBuildEval();
            } catch {
              return null;
            }
          })()
        : null) ||
      (root && root.BuildEval) ||
      null;

    const gemCurves = unwrapArray(
      data && data.gemCurves !== undefined
        ? data.gemCurves
        : engineData
          ? engineData.gemCurves
          : root && root.GEM_CURVES,
      "gems",
    );
    const affixes = unwrapArray(
      data && data.affixes !== undefined
        ? data.affixes
        : engineData
          ? engineData.affixes
          : root && root.AFFIXES,
      "affixes",
    );
    const runes = unwrapArray(
      data && data.runes !== undefined
        ? data.runes
        : engineData
          ? engineData.runes
          : root && root.RUNES,
      "runes",
    );
    const bases =
      (data && data.bases) ||
      (engineData && engineData.bases) ||
      (root && root.BASES) ||
      {};
    const items =
      (data && data.items) ||
      (engineData && engineData.items) ||
      (root && root.U) ||
      [];

    return { engine, BE, gemCurves, affixes, runes, bases, items };
  }

  // Build lookup indexes over gemCurves (cached by WeakMap on array reference)
  const _gemIndexCache = new WeakMap();
  function getGemIndex(gemCurves) {
    if (!Array.isArray(gemCurves)) {
      return { byName: new Map(), activeByName: new Map(), supportByName: new Map(), supportByFamily: new Map() };
    }
    if (_gemIndexCache.has(gemCurves)) return _gemIndexCache.get(gemCurves);
    const byName = new Map();
    const activeByName = new Map();
    const supportByName = new Map();
    const supportByFamily = new Map();

    for (const g of gemCurves) {
      if (!g || !g.name) continue;
      const key = String(g.name).toLowerCase().trim();
      if (!byName.has(key)) byName.set(key, g);
      if (g.gemType === "support") {
        supportByName.set(key, g);
        const fam = String(g.gemFamily || g.name.replace(/\s+(I|II|III|IV|V)$/i, ""))
          .toLowerCase()
          .trim();
        if (fam && !supportByFamily.has(fam)) supportByFamily.set(fam, g);
      } else {
        const prior = activeByName.get(key);
        if (!prior || prior.skillTypes?.some(t => t === "Triggered" || t === "InbuiltTrigger")) activeByName.set(key, g);
      }
    }
    const idx = { byName, activeByName, supportByName, supportByFamily };
    _gemIndexCache.set(gemCurves, idx);
    return idx;
  }

  function lookupActiveGem(name, gemIndex) {
    if (!name) return null;
    const low = String(name).toLowerCase().trim();
    return gemIndex.activeByName.get(low) || gemIndex.byName.get(low) || null;
  }

  function lookupSupportGem(name, gemIndex) {
    if (!name) return null;
    const low = String(name).toLowerCase().trim();
    if (gemIndex.supportByName.has(low)) return gemIndex.supportByName.get(low);
    const stripped = low.replace(/\s+support$/i, "").trim();
    if (gemIndex.supportByName.has(stripped)) return gemIndex.supportByName.get(stripped);
    const fam = stripped.replace(/\s+(i|ii|iii|iv|v)$/i, "").trim();
    return gemIndex.supportByFamily.get(fam) || null;
  }

  // Interpolate a numeric field on gem.levels (keys like 1, 5, 10, 15, 18, 20, 21, 25)
  function interpolateGemLevelField(gem, level, field, useLogLinear) {
    if (!gem || !gem.levels || typeof gem.levels !== "object") return null;
    const lvl = Math.max(1, Number(level) || 1);
    const exact = gem.levels[lvl]?.[field];
    if (Number.isFinite(exact)) return exact;
    const pts = [];
    for (const [k, obj] of Object.entries(gem.levels)) {
      const numK = Number(k);
      if (!Number.isFinite(numK) || !obj || obj[field] == null) continue;
      const val = Number(obj[field]);
      if (Number.isFinite(val)) pts.push([numK, val]);
    }
    if (!pts.length) return null;
    pts.sort((a, b) => a[0] - b[0]);

    for (const [k, v] of pts) {
      if (k === lvl) return v;
    }
    if (lvl < pts[0][0]) return pts[0][1];
    const last = pts[pts.length - 1];
    if (lvl > last[0]) {
      if (pts.length >= 2) {
        const prev = pts[pts.length - 2];
        const slope = (last[1] - prev[1]) / Math.max(1, last[0] - prev[0]);
        return Math.max(0, last[1] + slope * (lvl - last[0]));
      }
      return last[1];
    }
    for (let i = 0; i < pts.length - 1; i++) {
      const [l1, v1] = pts[i];
      const [l2, v2] = pts[i + 1];
      if (lvl >= l1 && lvl <= l2) {
        const t = (lvl - l1) / Math.max(1, l2 - l1);
        if (useLogLinear && v1 > 0 && v2 > 0) {
          return v1 * Math.pow(v2 / v1, t);
        }
        return v1 + (v2 - v1) * t;
      }
    }
    return last[1];
  }

  function interpolateGemOtherCost(gem, level, costKey) {
    if (!gem || !gem.levels || typeof gem.levels !== "object") return null;
    const lvl = Math.max(1, Number(level) || 1);
    const exact = gem.levels[lvl]?.otherCost?.[costKey];
    if (Number.isFinite(exact)) return exact;
    const pts = [];
    for (const [k, obj] of Object.entries(gem.levels)) {
      const numK = Number(k);
      if (!Number.isFinite(numK) || !obj || !obj.otherCost || obj.otherCost[costKey] == null) continue;
      const val = Number(obj.otherCost[costKey]);
      if (Number.isFinite(val)) pts.push([numK, val]);
    }
    if (!pts.length) return null;
    pts.sort((a, b) => a[0] - b[0]);
    for (const [k, v] of pts) {
      if (k === lvl) return v;
    }
    if (lvl < pts[0][0]) return pts[0][1];
    const last = pts[pts.length - 1];
    if (lvl > last[0]) return last[1];
    for (let i = 0; i < pts.length - 1; i++) {
      const [l1, v1] = pts[i];
      const [l2, v2] = pts[i + 1];
      if (lvl >= l1 && lvl <= l2) {
        const t = (lvl - l1) / Math.max(1, l2 - l1);
        if (v1 > 0 && v2 > 0) return v1 * Math.pow(v2 / v1, t);
        return v1 + (v2 - v1) * t;
      }
    }
    return last[1];
  }

  function normalizeGearSlot(rawSlot) {
    if (!rawSlot || typeof rawSlot !== "string") return "Ring I";
    const trimmed = rawSlot.trim();
    const low = trimmed.toLowerCase();
    if (!low || UNSAFE_KEYS.has(low)) return "Ring I";
    if (/^(?:one_hand_weapon|two_hand_weapon|talisman|bow|crossbow|staff|wand|sceptre)$/.test(low)) return "Weapon I";
    if (typeof AtlasTreeRules !== "undefined") return AtlasTreeRules.canonicalGearSlot(trimmed);
    return root.AtlasEngine?.normalizeSlotName(trimmed) || require("./model.js").canonicalGearSlot(trimmed);
  }

  function getBuildSkillGroups(build, BE) {
    const skills = Array.isArray(build && build.skills) ? build.skills : [];
    const details = Array.isArray(build && build.skillDetails) ? build.skillDetails : [];
    const metaList = Array.isArray(build && build.skillMeta) ? build.skillMeta : [];
    const out = [];
    for (let i = 0; i < skills.length; i++) {
      const grp = skills[i];
      if (!Array.isArray(grp) || !grp.length) continue;
      const det = details[i] || null;
      const meta = metaList[i] || null;
      const disabledSet = new Set(
        Array.isArray(meta && meta.disabled)
          ? meta.disabled.map((x) => String(x || "").toLowerCase())
          : [],
      );
      const activeIdx = BE?.activeIndex?.(grp) ?? Math.max(0, BE?.triggerIndex?.(grp) ?? 0);
      const enabled = meta?.enabled !== false && det?.enabled !== false && det?.gems?.[activeIdx]?.enabled !== false;
      const slot = det && det.slot ? String(det.slot) : "";
      const source = det && det.source ? String(det.source) : "";
      const isSwap = /swap/i.test(slot) || (det && det.set1 === false);
      let weaponSet = "both";
      if (meta && (meta.weaponSet === "set1" || meta.weaponSet === "set2" || meta.weaponSet === "both")) {
        weaponSet = meta.weaponSet;
      } else if (grp.weaponSet === "set1" || grp.weaponSet === "set2" || grp.weaponSet === "both") {
        weaponSet = grp.weaponSet;
      } else if (det && det.set1 === true && det.set2 === false) {
        weaponSet = "set1";
      } else if (det && det.set1 === false && det.set2 === true) {
        weaponSet = "set2";
      } else if (/weapon\s*(?:1\s*swap|ii)|offhand\s*ii|swap/i.test(slot)) {
        weaponSet = "set2";
      }
      const gemObjs = Array.isArray(det && det.gems) ? det.gems : [];
      const activeSupports = grp
        .filter((_, j) => j !== activeIdx && gemObjs[j]?.enabled !== false)
        .map((s) => String(s || "").trim())
        .filter((s) => s && !disabledSet.has(s.toLowerCase()));
      out.push({
        idx: i,
        activeName: String(grp[activeIdx] || "").trim(),
        supports: activeSupports,
        allNames: [String(grp[activeIdx] || "").trim(), ...activeSupports].filter(Boolean),
        enabled,
        slot,
        source,
        isSwap,
        weaponSet,
        gems: activeIdx ? [gemObjs[activeIdx], ...gemObjs.filter((_, j) => j !== activeIdx)] : gemObjs,
        levelOverride: meta && Number(meta.level) > 0 ? Number(meta.level) : null,
      });
    }
    return out;
  }

  function signedPct(v) {
    const n = Math.round(Number(v || 0));
    return `${n >= 0 ? "+" : ""}${n}%`;
  }

  function inferLegalGemLevel(gem, charLevel) {
    const lvl = Math.max(1, Math.round(Number(charLevel) || 70));
    if (gem && gem.levels && typeof gem.levels === "object") {
      let best = 1;
      for (let gLvl = 1; gLvl <= 20; gLvl++) {
        const req = interpolateGemLevelField(gem, gLvl, "reqLevel", false);
        if (req != null && req <= lvl) best = gLvl;
      }
      return best;
    }
    if (lvl >= 90) return 20;
    if (lvl >= 78) return 18;
    if (lvl >= 64) return 15;
    if (lvl >= 36) return 10;
    if (lvl >= 14) return 5;
    return clamp(Math.floor(lvl / 4), 1, 20);
  }

  function getGroupGemLevel(group, build, BE, evalEntry, gem) {
    if (gem?.id?.startsWith("PlayerDefault") && evalEntry?.effectiveGemLevel) return evalEntry.effectiveGemLevel;
    // 0. Explicit per-skill level override from Skills sandbox (B.skillMeta[i].level)
    if (group && Number(group.levelOverride) >= 1) {
      const bonus = evalEntry && Number.isFinite(evalEntry.bonusGemLevels) ? evalEntry.bonusGemLevels : 0;
      return clamp(Math.round(Number(group.levelOverride) + bonus), 1, 40);
    }
    // 1. Explicit gem level from PoB XML / skillDetails
    if (group && Array.isArray(group.gems) && group.gems[0] && group.gems[0].level != null) {
      const lv = Number(group.gems[0].level);
      if (Number.isFinite(lv) && lv >= 1) {
        const bonus = evalEntry && Number.isFinite(evalEntry.bonusGemLevels) ? evalEntry.bonusGemLevels : 0;
        return clamp(Math.round(lv + bonus), 1, 40);
      }
    }
    // 2. If gem curve is known and no explicit gem level was provided, use highest level legal for build.level
    const charLvl = Number(build && build.level) || 70;
    if (gem) {
      const baseLvl = inferLegalGemLevel(gem, charLvl);
      const bonus = evalEntry && Number.isFinite(evalEntry.bonusGemLevels) ? evalEntry.bonusGemLevels : 0;
      return clamp(Math.round(baseLvl + bonus), 1, 40);
    }
    // 3. Evaluated skill effective gem level or fallback
    if (evalEntry && Number.isFinite(evalEntry.effectiveGemLevel)) {
      return clamp(Math.round(evalEntry.effectiveGemLevel), 1, 40);
    }
    if (BE && typeof BE.defaultGemLevel === "function") {
      return clamp(BE.defaultGemLevel(charLvl), 1, 20);
    }
    return clamp(Math.round(1 + (charLvl / 90) * 19), 1, 20);
  }

  // CalcOffence 2368–2518. Support multipliers are floored once. Conversion
  // feeds Life before its own modifiers and reduces Mana after its modifiers.
  function priceCosts(mods, utility, baseMana, baseLife, mult, perSecond) {
    const fraction = clamp(amount(mods,"convertCost","mana"),0,100) / 100;
    const mana = Math.floor(baseMana * mult);
    const life = baseLife * mult;
    const lifeBase = fraction || amount(mods,"extraCost","life")
      ? Math.round(life + Math.round(mana*fraction) + mana*amount(mods,"extraCost","life")/100) : Math.floor(life);
    const efficiency = pool => Math.max(0.0001,multiplier(mods,"costEfficiency",pool,
      pool === "mana" ? utility.manaCostEfficiency : 0));
    function cost(pool, base, flat) {
      const inc = amount(mods,"cost",pool,"inc") + (pool === "mana" ? utility.manaCostPct : 0);
      for (const factor of [1 + inc/100, product(mods,"cost",pool,false), product(mods,"cost","all",false)*(utility.blueCost?.7:1)])
        base = Math.max(0,(factor < 1 ? Math.ceil : Math.floor)(base * factor));
      const scaled = base / efficiency(pool);
      return Math.max(0, perSecond ? scaled : Math.round(scaled) + flat);
    }
    const flat = amount(mods,"flatCost","mana");
    const manaCost = cost("mana",mana,flat);
    return { mana:fraction ? Math.floor((1-fraction)*manaCost) : manaCost,
      life:cost("life",lifeBase,amount(mods,"flatCost","life") + Math.round(Math.max(0,flat)*fraction)),
      efficiency:r2((efficiency("mana")-1)*100), convertedPct:r2(fraction*100) };
  }

  // Data/Misc.lua monsterLeechResistanceTable (basis points by enemy level).
  const leechResistance = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 248, 638, 987, 1416, 1835, 2246, 2634, 3013, 3384, 3742, 4077, 4405, 4717, 5022, 5307, 5453, 5601, 5749, 5892, 6038, 6178, 6314, 6453, 6586, 6718, 6848, 6973, 7097, 7218, 7336, 7453, 7565, 7674, 7781, 7884, 8003, 8119, 8227, 8332, 8432, 8528, 8619, 8706, 8789, 8867, 8942, 9013, 9080, 9144, 9204, 9262, 9316, 9367, 9415, 9460, 9502, 9542, 9579, 9613, 9645, 9675, 9703, 9729, 9752, 9775, 9795, 9814, 9831, 9847, 9861];
  // CalcOffence.lua getEffectiveRoll / calcEffectiveInstanceRoll.
  // A crit outranks a normal roll. Instant recovery still uses every hit.
  function activeLeech([min,max,critMin,critMax],chance,instances) {
    const best = (lo,hi,n) => n<=1 ? (lo+hi)/2 : lo+(hi-lo)*n/(n+1);
    const share = 1-(1-chance)**Math.max(1,instances);
    return share*best(critMin,critMax,instances*chance)+(1-share)*best(min,max,instances);
  }
  function hitRecovery(ev, mods, agg, recovery) {
    const rates = { life:0, mana:0, es:0, instantLife:0, instantMana:0, instantEs:0, lifeOnHit:0, manaOnHit:0 };
    const hits = ev?.minion || ev?.totem || ev?.profile?.tags?.isTrap ? 0 : ev?.hitRate || 0;
    if (!hits || !recovery || !mods.some(m => m.stat === "leech" || m.stat === "hit")) return rates;
    const damage = ev.resourceHits || ev.damageFlow?.mitigated || {};
    const resistance = (leechResistance[recovery.enemyLevel-1] || 0) / 10000;
    for (const pool of ["life","mana"]) {
      const r = recovery[pool];
      if (!r.noGains) rates[pool+"OnHit"] = hits * amount(mods,"hit",pool);
      if (pool === "mana" && r.noGains) continue;
      const elemental = ["fire","cold","lightning"];
      const extra = mods.filter(m => m.stat === "leechType" && matches(m,pool)).map(m => m.mode);
      const eligible = new Set(extra.flatMap(t => t === "elemental" ? elemental : [t]));
      eligible.add("phys");
      const physical = pool === "mana" && amount(mods,"elementalManaOnly") ? new Set(elemental) : eligible;
      let raw = 0;
      const rolls = ev.leechRolls && [0,0,0,0];
      for (const mod of mods) {
        if (mod.stat !== "leech" || mod.resource !== pool) continue;
        const types = mod.mode === "any" ? Object.keys(damage) : mod.mode === "elemental" ? elemental : physical;
        let perHit = 0;
        for (const t of types) perHit += (damage[t] || 0)/hits;
        raw += Math.min(40000,perHit) * mod.value/100;
        if (rolls) for (let i=0;i<4;i++) {
          let hit=0;
          for (const type of types) hit+=ev.leechRolls.types[type]?.[i] || 0;
          rolls[i]+=Math.min(40000,hit)*mod.value/100;
        }
      }
      // Alternating hands and relative estimates retain the average hit.
      const bonus = pool === "mana" ? agg.utility.manaLeech : agg.defence.lifeLeech;
      const abundance = recovery.fullLife && pool === "life" ? 1 - (agg.defence.fullLifeLeechLess || 0)/100 : 1;
      const scale = multiplier(mods,"leechAmount",pool,bonus) * (1-resistance);
      const speed = Math.max(0.01,multiplier(mods,"leechRate",pool));
      const instant = clamp(amount(mods,"instant",pool)/100,0,1);
      const now = raw*scale*abundance*instant*hits;
      const transfer = pool === "life" && (amount(mods,"leechToEs") ||
        (recovery.fullLife && amount(mods,"excessLeechToEs")));
      const destination = transfer ? "es" : pool;
      if (!recovery[destination].cap) continue;
      const strongest = rolls ? activeLeech(rolls,ev.leechRolls.chance,hits/speed) : raw;
      const timed = strongest*scale*abundance*(1-instant)*Math.min(hits,speed)*recovery[destination].recovery;
      rates[transfer ? "instantEs" : pool === "life" ? "instantLife" : "instantMana"] = now;
      rates[destination] += timed + now;
    }
    return rates;
  }

  // =========================================================================
  // Pillar 1: Mana Sustain Audit
  // =========================================================================
  // Shared between Karui attack damage and sustain. Only the upfront
  // Life cost enters PoB's PercentStat LifeCost, not ongoing drain.
  function skillPrice(gemIndex,gem,gemLevel,supports,ev,utility,totalLife,totalMana,ctx) {
    let supportMult = 1;
    const supportCostMults = [];
    let hasInspiration = false;
    const actors = skillActors(gem, ev?.profile);
    const mods = utility.resourceMods.filter(m => actors.has(m.actor));
    if (utility.wildsurge && actors.has("spell") && gem?.skillTypes?.some(t=>t==="Plant" || t==="Storm"))
      mods.push({stat:"cost",mode:"more",resource:"all",value:-50});
    for (const sName of supports) {
      const sg = lookupSupportGem(sName, gemIndex);
      mods.push(...linkedMods(sg,ctx.BE));
      const multPct = sg?.costMultiplier ?? 100;
      if (/^inspiration/i.test(sName)) hasInspiration = true;
      supportMult *= multPct / 100;
      supportCostMults.push({ name: sName, costMultiplier: multPct });
    }
    const gemCooldown =
      (gem?.levels?.[gemLevel] ? gem.levels[gemLevel].cooldown : gem && interpolateGemLevelField(gem, gemLevel, "cooldown", false)) ||
      (gem && Number(gem.cooldown)) ||
      0;
    let baseManaCost = null;
    let isChanneledPerMin = false;
    let estimatedBaseCost = false;
    if (gem) {
      const interpMana = interpolateGemLevelField(gem, gemLevel, "manaCost", true);
      if (interpMana != null) {
        baseManaCost = interpMana;
      } else {
        const mpm = interpolateGemOtherCost(gem, gemLevel, "ManaPerMinute");
        if (mpm != null) {
          baseManaCost = mpm / 60; // base mana per second
          isChanneledPerMin = true;
        } else {
          baseManaCost = 0;
        }
      }
    } else if (/^(Punch|Unarmed Strike)$/i.test(ev?.profile?.name)) {
      baseManaCost=0;
    } else {
      // Graceful fallback for custom/unlisted active skill
      const isSpell = Boolean(ev && ev.profile && ev.profile.isSpell);
      baseManaCost = isSpell ? 8 + gemLevel * 2.2 : 6 + gemLevel * 1.5;
      estimatedBaseCost = true;
    }
    const levelCosts = gem?.levels?.[gemLevel];
    const other = key => levelCosts ? (levelCosts.otherCost?.[key] || 0) : interpolateGemOtherCost(gem,gemLevel,key) || 0;
    const pct = pool => other(pool+"Percent") + amount(mods,"poolCost",pool.toLowerCase());
    const baseLife = other("Life") + Math.floor(totalLife*pct("Life")/100);
    baseManaCost += Math.floor(totalMana*pct("Mana")/100);
    const mult = Math.floor(supportMult*1e4 + 1e-8)/1e4;
    const upfront = priceCosts(mods,utility,isChanneledPerMin ? 0 : baseManaCost,baseLife,mult,false);
    const perSecondMana = (isChanneledPerMin ? baseManaCost : other("ManaPerMinute")/60)
      + totalMana*other("ManaPercentPerMinute")/6000;
    const perSecondLife = totalLife*other("LifePercentPerMinute")/6000;
    const ongoing = perSecondMana || perSecondLife ?
      priceCosts(mods,utility,perSecondMana,perSecondLife,mult,true) : { mana:0,life:0 };
    return { upfront, ongoing, mods, gemCooldown, baseManaCost, estimatedBaseCost, isChanneledPerMin,
      supportMult, supportCostMults, hasInspiration };
  }
  function upfrontLifeCost(profile, level, utility, defences, ctx) {
    const index = getGemIndex(ctx.gemCurves);
    return skillPrice(index,lookupActiveGem(profile.name,index),level,profile.supports || [],
      {profile},utility,defences.totalLife,defences.totalMana,ctx).upfront.life;
  }
  function auditMana(build, rot, ctx, opts = {}) {
    const gemIndex = getGemIndex(ctx.gemCurves);
    const defs = (rot && rot.defences) || {};
    const aggUtil = (rot && rot.agg && rot.agg.utility) || {};
    const breakdown = Array.isArray(rot && rot.breakdown) ? rot.breakdown : [];
    const cache = opts.loopCache || {};
    const groups = cache.groups ||= getBuildSkillGroups(build, ctx?.BE);
    const maxMana = defs.budget?.freeMana ?? defs.totalMana ?? 0;
    const recovery = defs.recovery;

    // Evaluate a single skill breakdown entry (or primary skill group)
    function computeSkillMana(entry, grp) {
      const ev = entry && entry.eval ? entry.eval : null;
      const skillName =
        (entry && entry.name) ||
        (ev && ev.profile && ev.profile.name) ||
        (grp && grp.activeName) ||
        "Primary Skill";
      const gem = lookupActiveGem(skillName, gemIndex);
      const gemLevel = getGroupGemLevel(grp, build, ctx.BE, ev, gem);
      const supports =
        ev?.profile?.supports || grp?.supports ||
        [];

      const active = rot[entry?.weaponSet]?.agg ? rot[entry.weaponSet] : rot;
      const witch=active.defences.witch;
      const utility=active.defences.gemStudded?.blue ? {...active.agg.utility,blueCost:true}:active.agg.utility;
      const { totalMana, totalLife } = active.defences;
      // Prices depend on the skill and its resource inputs. Rates and hit
      // recovery below are always recomputed from this candidate's damage.
      const prices = opts.loopCache && (cache.prices ||= new Map());
      const priceKey = prices && JSON.stringify([skillName,gemLevel,supports,totalLife,totalMana,
        utility.blueCost,utility.manaCostPct,utility.manaCostEfficiency,utility.resourceMods]);
      let price = prices?.get(priceKey);
      if (!price) {
        price = skillPrice(gemIndex,gem,gemLevel,supports,ev,utility,totalLife,totalMana,ctx);
        prices?.set(priceKey,price);
      }
      const { upfront, ongoing, mods, gemCooldown, baseManaCost, estimatedBaseCost, isChanneledPerMin,
        supportMult, supportCostMults, hasInspiration } = price;
      const rawHitsPerSec = Number(ev && ev.hitsPerSec) || 1;
      const cdrMult = 1 + Math.max(0, Number(utility.cooldownRecovery || 0)) / 100;
      const effCooldown = gemCooldown > 0 ? gemCooldown / cdrMult : 0;
      const usesPerSec = ev?.ammunition?.reloadsPerSecond ?? ev?.usesPerSec ?? (effCooldown > 0 ? Math.min(rawHitsPerSec, 1 / effCooldown) : rawHitsPerSec);

      const spell=ev?.profile?.tags?.isSpell && !ev.minion;
      const pact=spell && !ev.profile.tags.isChannelling ? witch?.pactCost||0 : 0;
      const manaPerUse=Math.floor((upfront.mana+pact)*(witch?.moreManaCost?1.5:1));
      const costPerSec = manaPerUse*usesPerSec + ongoing.mana;
      const costPerUse = manaPerUse + ongoing.mana/(usesPerSec || 1);
      const lifeCostPerSec = upfront.life*usesPerSec + ongoing.life;
      const lifeCostPerUse = upfront.life + ongoing.life/(usesPerSec || 1);
      return {
        sacrifice:spell?(witch?.sacrifice||0)*usesPerSec:0,
        skill: skillName, lifeCostPerSec:r2(lifeCostPerSec), lifeCostPerUse:r1(lifeCostPerUse),
        costEfficiencyPct:upfront.efficiency, convertedPct:upfront.convertedPct,
        gains:hitRecovery(ev,mods,active.agg,active.defences.recovery),
        keepLeech:!!amount(mods,"keepLeech"),
        gemLevel,
        baseManaCost: r1(baseManaCost),
        estimatedBaseCost,
        isChanneledPerMin,
        costMultiplier: r2(supportMult),
        supportCostMults,
        hasInspiration,
        costPerUse: r1(costPerUse),
        usesPerSec: r2(usesPerSec),
        costPerSec: r2(costPerSec),
        weight: entry?.weightExact ?? entry?.weight ?? 100,
        isAttack: Boolean(
          (gem && gem.skillClass === "Attack") || (ev && ev.profile && ev.profile.isAttack),
        ),
        hitDps: Number(ev && (ev.hitDpsRaw ?? ev.hitDps ?? 0)) || 0,
        physShare: Number(ev && ev.effectiveShares && ev.effectiveShares.physical) || 0,
      };
    }

    const rotationSkills = [];
    if (breakdown.length) {
      for (const b of breakdown) {
        const grp = groups.find((g) => g.idx === b.skillIdx) || groups[0] || null;
        if (grp && !grp.enabled) continue;
        rotationSkills.push(computeSkillMana(b, grp));
      }
    } else if (groups.length) {
      rotationSkills.push(computeSkillMana(null, groups[0]));
    }

    const primary = rotationSkills[0] || {
      skill: "None",
      gemLevel: 1,
      baseManaCost: 0,
      estimatedBaseCost: false,
      costMultiplier: 1,
      costPerUse: 0,
      usesPerSec: 0,
      costPerSec: 0,
      weight: 100,
      isAttack: false,
      hitDps: 0,
      physShare: 0,
    };

    // Weighted rotation mana cost/sec
    let totalWeight = 0;
    let weightedCostPerSec = 0;
    for (const rs of rotationSkills) {
      const w = Math.max(0, Number(rs.weight) || 0);
      totalWeight += w;
      weightedCostPerSec += rs.costPerSec * w;
    }
    const primaryCostPerSec =
      totalWeight > 0 ? r2(weightedCostPerSec / totalWeight) : r2(primary.costPerSec);

    // Price each linked spell with the same cost/efficiency code as a manual
    // skill. The audit reports demand before stalls, never the reduced spend.
    const triggers = (opts.triggerEntries || []).map(entry =>
      entry.free ? null : computeSkillMana(entry, { levelOverride:entry.eval.gemLevel }));
    const triggerCosts = triggers.map(t => t?.costPerUse || 0);
    const triggerLifeCosts = triggers.map(t => t?.lifeCostPerUse || 0);
    const triggerCostPerSec = (rot.triggerLoops || []).reduce((s,l) => s + l.manaCostPerSec,0);
    const triggerLife = (rot.triggerLoops || []).reduce((s,l) => s + (l.lifeCostPerSec || 0),0);
    const costPerSec = primaryCostPerSec + triggerCostPerSec;
    const weightedRaw = fn => rotationSkills.reduce((s,r) => s + r.weight * fn(r),0)/(totalWeight || 1);
    const weighted = fn => r2(weightedRaw(fn));
    const gain = key => weighted(r => (r.gains[key] || 0));
    if (opts.triggerEntries) {
      const total = r2(recovery.mana.regen + recovery.mana.killPerSec + gain("mana") + gain("manaOnHit"));
      return { triggerCosts, triggerLifeCosts, primaryCostPerSec, maxMana, regenPerSec:recovery.mana.regen,
        sustain:{ mana:{ total } } };
    }
    const lifeCostPerSec = r2(weighted(r => r.lifeCostPerSec) + triggerLife);
    const sustain = {};
    for (const pool of ["life","mana","es"]) {
      const leechRaw=weightedRaw(r=>r.gains[pool]||0);
      const rates = recovery[pool], leech = r2(leechRaw), onHit = gain(pool+"OnHit") || 0;
      const cost = pool === "life" ? lifeCostPerSec : pool === "mana" ? costPerSec : 0;
      const flask=rates.noGains ? 0 : (rot.agg?.buildContext?.consumables?.[pool]||0)*rates.recovery;
      const total = r2(flask + rates.regen + rates.killPerSec + leech + onHit + (rates.blockPerSec || 0));
      const degen=pool==="es"?weighted(r=>r.sacrifice||0):rot.defences?.witch?.[pool+"Degen"]||0;
      sustain[pool] = { ...rates, flask, leech, leechRaw, onHit, cost, total, degen, net:r2(total-cost-degen) };
    }
    if (rot.defences?.witch?.lifeLocked) {
      sustain.life.locked=true;
      sustain.life.costBlocked=sustain.life.cost>0;
      sustain.life.net=0;
    }
    if (rot.defences?.witch?.remnant) {
      sustain.life.remnantGain=rot.defences.witch.remnant;
      sustain.life.overflowCap=2*rot.defences.totalLife;
    }
    sustain.life.keepLeech ||= rotationSkills.some(r => r.keepLeech);
    sustain.life.instantLeech = gain("instantLife");
    sustain.mana.instantLeech = gain("instantMana");
    sustain.es.instantLeech = gain("instantEs");
    // Potential rate at full unreserved Life, after ongoing costs. Overflow
    // storage and decay are not part of the hit pool or a second gain.
    const life = sustain.life;
    const eligible = (life.leechOverflow ? life.leech : 0) + (life.regenOverflow ? life.regen : 0);
    life.overflowPerSec = recovery.fullLife ? r2(clamp(life.net,0,eligible)) : 0;
    life.retainedLeechPerSec = recovery.fullLife && life.keepLeech ? Math.max(0,r2(life.leech-life.instantLeech)) : 0;
    const regenPerSec = recovery.mana.regen, leechPerSec = sustain.mana.leech;
    const incManaRegenPct = aggUtil.manaRegenRate;
    const netManaPerSec = sustain.mana.net;
    const sustainable = costPerSec <= 0 || netManaPerSec >= 0;
    const timeToOomSec = sustainable
      ? Infinity
      : maxMana > 0
        ? r1(maxMana / Math.abs(netManaPerSec))
        : 0;

    let verdict = "smooth";
    if (!sustainable) {
      verdict = timeToOomSec < 12 ? "oom_risk" : "tight";
    }

    const fixes = [];
    if (verdict !== "smooth") {
      if (!groups.some(g => g.enabled && g.supports.some(s => /^clarity/i.test(s)))) {
        fixes.push("Link Clarity I (10 Spirit, +30% Mana Regen) or Clarity II (20 Spirit, +50%) to a persistent buff");
      }
      if (primary.isAttack && primary.physShare >= 25 && leechPerSec === 0) {
        fixes.push("Add a Physical Attack Damage Leeched as Mana suffix on Ring, Gloves, or Weapon");
      }
      if (primary.costMultiplier >= 1.35 && !primary.hasInspiration) {
        fixes.push("Swap a high-cost-multiplier support for Inspiration or invest in Mana Cost Efficiency");
      }
      if (incManaRegenPct < 50) {
        fixes.push("Roll +% increased Mana Regeneration Rate on Rings/Amulet or allocate mana regen passives");
      }
      if (recovery.mana.onKill > 0) {
        fixes.push(
          `Mapping is aided by +${recovery.mana.onKill} Mana on Kill, but bring an upgraded Mana Flask for bosses`,
        );
      } else {
        fixes.push("Keep an upgraded Mana Flask for sustained single-target boss windows");
      }
    }

    return {
      triggerCosts, triggerLifeCosts, primaryCostPerSec, triggerCostPerSec, sustain,
      lifeCostPerUse:primary.lifeCostPerUse || 0, lifeCostPerSec, netLifePerSec:sustain.life.net,
      skill: primary.skill,
      gemLevel: primary.gemLevel,
      maxMana: Math.round(maxMana),
      costPerUse: primary.costPerUse,
      usesPerSec: primary.usesPerSec,
      costMultiplier: primary.costMultiplier,
      costEfficiencyPct: primary.costEfficiencyPct || 0,
      costPerSec,
      regenPerSec,
      leechPerSec,
      manaOnKill: Math.round(recovery.mana.onKill),
      netManaPerSec,
      timeToOomSec,
      sustainable,
      verdict,
      estimatedBaseCost: primary.estimatedBaseCost,
      mappingNote:
        recovery.mana.onKill > 0
          ? `+${Math.round(recovery.mana.onKill)} Mana on Kill helps clear packs (not counted toward boss sustain)`
          : null,
      rotationSkills: rotationSkills.map((rs) => ({
        skill: rs.skill,
        gemLevel: rs.gemLevel,
        costPerUse: rs.costPerUse, lifeCostPerUse:rs.lifeCostPerUse, lifeCostPerSec:rs.lifeCostPerSec,
        convertedPct:rs.convertedPct, costEfficiencyPct:rs.costEfficiencyPct,
        usesPerSec: rs.usesPerSec,
        costPerSec: rs.costPerSec,
        costMultiplier: rs.costMultiplier,
        weight: rs.weight,
      })),
      fixes: fixes.slice(0, 4),
    };
  }

  // =========================================================================
  // Pillar 2: Spirit Budget Audit (Per-Weapon-Set aware per PoE 2 CalcSetup.lua)
  // =========================================================================
  // PoB 2 18719539, CalcDefence.lua 197–344. Keep socket data separate.
  // Pools, skill filters and modifiers can change for every passive preview.
  function skillActors(gem, profile) {
    const types = gem?.skillTypes || [];
    const companion = types.includes("CreatesCompanion");
    const minion = companion || types.includes("Minion") || types.includes("CreatesMinion");
    const actors = new Set(["all", companion ? "companion" : "non-companion", minion ? "minion" : "non-minion"]);
    for (const type of ["Herald", "Meta", "Attack", "Spell", "Curse", "Mark"])
      if (types.includes(type) || gem?.tags?.includes(type) || profile?.["is" + type]) actors.add(type.toLowerCase());
    if (types.includes("CreatesUndeadMinion")) actors.add("undead");
    if (types.includes("Persistent") && types.includes("Buff")) actors.add("persistent");
    if (actors.has("spell") && !types.includes("Channel") && !types.includes("Channelling")) actors.add("nonChannelSpell");
    return actors;
  }
  function linkedMods(gem, BE) {
    return (gem?.statLines || []).map(l => BE.resourceModifier(l.text || "")).filter(Boolean);
  }
  const matches = (m, pool) => m.resource === pool || m.resource === "all" ||
    (m.resource === "life and mana" && (pool === "life" || pool === "mana"));
  function amount(mods, stat, pool, mode) {
    return mods.reduce((v,m) => v + (m.stat === stat && matches(m,pool) && (!mode || m.mode === mode) ? m.value : 0), 0);
  }
  function product(mods, stat, pool, generic = true) {
    return mods.reduce((v,m) => m.stat === stat && m.mode === "more" &&
      (generic ? matches(m,pool) : m.resource === pool) ? v * (1 + m.value / 100) : v, 1);
  }
  function multiplier(mods, stat, pool, extra = 0) {
    return Math.max(0, 1 + (amount(mods,stat,pool,"inc") + extra) / 100) * product(mods,stat,pool);
  }
  function reservationSources(build, ctx, set) {
    const index = getGemIndex(ctx.gemCurves), rows = [];
    for (const g of getBuildSkillGroups(build, ctx.BE)) {
      if (!g.enabled || !g.activeName) continue;
      const ws = ctx.BE.resolveSkillWeaponSet(build, g.idx, g.activeName);
      if (set === "III" ? !ctx.BE.usesThirdSet(build,g.idx) : ws === "set3" || ws === (set === "II" ? "set1" : "set2")) continue;
      if (ctx.links) g.supports = ctx.links.groups[g.idx].map(l=>l.name);
      const gem = lookupActiveGem(g.activeName==="Charge Infusion"?"Charge Regulation":g.activeName, index) || lookupActiveGem(g.activeName.replace(/^(Companion|Soul Crystal): .+$/, "$1: {0}"), index) ||
        (/^cast on (freeze|shock|ignite)$/i.test(g.activeName) ? lookupActiveGem("Cast on Elemental Ailment", index) :
          /^cast on crit$/i.test(g.activeName) ? lookupActiveGem("Cast on Critical", index) : null);
      const poolReservation = gem?.lifeReservationFlat || gem?.manaReservationFlat ||
        gem?.lifeReservationPercent || gem?.manaReservationPercent;
      if (!poolReservation && !gem?.spiritCost && !gem?.skillTypes?.includes("HasReservation") &&
        !g.supports.some(name => lookupSupportGem(name,index)?.spiritCost)) continue;
      const actors = skillActors(gem);
      const minion=gem?.skillTypes?.includes("CreatesMinion") && !actors.has("companion");
      const bonus=ctx.implant && gem?.tier && (gem.requirements?.includes(ctx.implant)??gem.color===ctx.implant)?2:0;
      const level = minion ? clamp(bonus+(ctx.gemLevel || getGroupGemLevel(g,build,ctx.BE,null,gem))+ctx.minionBonus+(ctx.links?.minions?.[g.idx]?.level||0),1,40)
        : Math.min(40,bonus+getGroupGemLevel(g, build, ctx.BE, null, gem));
      let baseSpirit = Math.round(interpolateGemLevelField(gem, level, "spiritCost", false) ?? gem?.spiritCost ?? 0);

      const perCurse = gem?.constantStats?.blasphemy_base_spirit_reservation_per_socketed_curse;
      if (!baseSpirit && perCurse) baseSpirit = perCurse *
        g.supports.filter(name => lookupActiveGem(name, index)?.skillTypes?.includes("AppliesCurse")).length;
      const supports = g.supports.map(name => lookupSupportGem(name, index)).filter(Boolean);
      const supportDetails = supports.filter(s => s.spiritCost).map(s => ({ name:s.name, spiritCost:s.spiritCost }));
      const supportSpirit = supportDetails.reduce((n,s) => n + s.spiritCost, 0);
      if (!poolReservation && !baseSpirit && !supportSpirit && !actors.has("companion") && !gem?.skillTypes?.includes("HasReservation")) continue;
      const mult = supports.reduce((v,s) => v * (1 + (s.reservationMultiplier || 0) / 100), 1);
      const quality = (Number(g.gems[0]?.quality)||0)+(gem?.tier?ctx.gemQuality:0);
      const efficiency=(stats,key)=>Math.trunc(quality*(stats?.find(s=>s.stat===key)?.perQuality||0));
      const qualityBonus=key=>efficiency(gem?.qualityStats,key)+(ctx.advanced?efficiency(gem?.altQualityStats,key):0);
      const qualityEff=qualityBonus("base_reservation_efficiency_+%");
      const spiritEff=qualityBonus("base_spirit_reservation_efficiency_+%");
      rows.push({ idx:g.idx, minionLevel:minion?level:null,multiple:minion && gem.skillTypes.includes("MultipleReservation"), skill:g.activeName, weaponSet:ws, actors, baseSpirit, supportSpirit, supportDetails,
        mult:Math.floor(mult * 1e4 + 1e-8) / 1e4, quality:qualityEff, spiritEff,
        mods:supports.flatMap(s => linkedMods(s, ctx.BE).map(m => ({ ...m, sourceGem:s.name }))), gem });
    }
    return rows;
  }

  function resourceBudget(build, agg, set, pools, ps, scenario, ctx, cache = {}) {
    const fullLife = scenario?.states?.fullLife ?? ctx.pinnedStates?.fullLife ?? scenario?.pinnedStates?.fullLife ??
      ps.pinnedStates?.fullLife ?? build.pinnedStates?.fullLife ??
      (ps.manualOverrides?.fullLife ? !!ps.states?.fullLife : build.pobConfig?.conditionFullLife);
    const minionBonus=(agg.offense.gemLevels.minion||0)+(agg.offense.gemLevels.all||0);
    const implant=agg.mechanics.implantStr?"str":agg.mechanics.implantDex?"dex":agg.mechanics.implantInt?"int":"";
    const gemQuality=agg.utility.skillQuality||0,advanced=!!agg.mechanics.advancedQuality;
    const layout = set + ":" + implant + ":" + gemQuality + ":" + advanced + ":" + minionBonus + ":" + (ctx.links?.issues.map(i=>i.skillIdx+"."+i.socket).join() || "");
    const sources = cache[layout] ||= reservationSources(build, {...ctx,minionBonus,implant,gemQuality,advanced}, set);
    const mods = agg.utility.resourceMods || [];
    // A fast baseline holds one immutable socket layout per set. Include
    // all mutable pool and rate inputs because scratch aggregates are reused.
    const { defence:d, utility:u } = agg;
    const budgets = cache.budgets ||= new Map();
    const key = JSON.stringify([layout,pools,mods,agg.buildContext?.bondLimit,d.lifeRegenFlat,d.lifeRegenPct,d.lifeRegenRate,
      d.lifeRecoup,d.manaRecoup,d.esRecoup,d.recoupSpeed,u.manaRegenRate,agg.mechanics.forgeSkill,
      d.esRechargeRate,d.esRechargeStart,agg.buildContext?.monk?.combo?.rechargeSeconds,!!agg.mechanics?.chaosInoculation,
      ps.target,fullLife,ps.states?.fullLife,ps.manualOverrides?.fullLife,scenario]);
    if (budgets.has(key)) return budgets.get(key);
    const breakdown = [], companions = [], buffs = new Map();
    const flat = {}, percent = {};
    for (const pool of ["life","mana","spirit"]) {
      flat[pool] = amount(mods,"reserveFlat",pool);
      percent[pool] = amount(mods,"reservePct",pool);
    }
    for (const source of sources) {
      const { skill, weaponSet, actors, baseSpirit, supportSpirit, supportDetails, gem } = source;
      const companion = actors.has("companion");
      if (companion) companions.push(skill);
      const local = mods.filter(m => actors.has(m.actor)).concat(source.mods);
      // PoB GlobalEffect applies each named support once per set. Its
      // reservation is still paid on every link, and tiers have distinct names.
      for (const mod of source.mods) {
        if (["regenPct","regen","killPct"].includes(mod.stat))
          buffs.set([mod.sourceGem,mod.stat,mod.resource].join("|"),mod);
      }
      const raw = baseSpirit + supportSpirit;
      const transfer = amount(local,"spiritToLife","life");
      const row = { idx:source.idx, skill, weaponSet, set, companion, baseSpirit, supportSpirit, supportDetails };
      for (const pool of ["spirit","life","mana"]) {
        const perLife=agg.mechanics.lifeEfficiency && gem?.skillTypes?.includes("Buff") ? Math.floor(pools.totalLife/100) : 0;
        const efficiency = multiplier(local,"reservationEfficiency",pool,source.quality+(pool==="spirit"?source.spiritEff+perLife:0));
        const free=agg.mechanics.forgeSkill===skill;
        const scale = free ? 0 : source.mult * multiplier(local,"reservation",pool) / Math.max(0.0001,efficiency);
        const base = pool === "spirit" ? (transfer ? 0 : raw) : gem?.[pool+"ReservationFlat"] || 0;
        const pct = pool === "life" && transfer ? raw * transfer / 100 : gem?.[pool+"ReservationPercent"] || 0;
        const reserved = Math.round(base * scale), reservedPct = r2(pct * scale);
        flat[pool] += reserved;
        percent[pool] += reservedPct;
        if (pool === "spirit") Object.assign(row, { total:reserved, efficiency:r2(efficiency * 100 - 100) });
        if (reservedPct) row[pool+"Pct"] = reservedPct;
        if (reserved && pool !== "spirit") row[pool+"Flat"] = reserved;
      }
      if (source.minionLevel) row.minionLevel=source.minionLevel;
      if (source.multiple && row.total) {
        row.perUnit=row.total;
        flat.spirit-=row.total;
        row.freeUnits=gem.constantStats?.first_X_minions_have_0_base_spirit_reservation||0;
        row.requested=scenario?.minionCounts?.[row.idx] ?? scenario?.minionCounts?.[skill] ??
          build.skillMeta?.[row.idx]?.count ?? build.skillDetails?.[row.idx]?.gems?.[0]?.count;
      }
      if (raw || row.lifePct || row.manaPct || row.lifeFlat || row.manaFlat) breakdown.push(row);
    }
    const { totalSpirit, totalLife, totalMana } = pools;
    const reserved = (pool,max) => flat[pool] + Math.ceil(max * r2(percent[pool]) / 100 - 1e-9);
    // Fixed auras first, then requested skeletons, then fill spare Spirit
    // in group order. A disabled or unfunded group contributes zero units.
    const variable=breakdown.filter(r=>r.perUnit);
    for (const explicit of [true,false]) for (const row of variable) {
      if ((row.requested!=null)!==explicit) continue;
      const available=row.freeUnits+Math.max(0,Math.floor((totalSpirit-reserved("spirit",totalSpirit))/row.perUnit));
      row.count=explicit?Math.min(available,Math.max(0,Math.floor(Number(row.requested)||0))):available;
      row.total=Math.max(0,row.count-row.freeUnits)*row.perUnit;
      flat.spirit+=row.total;
    }
    let bondTotems=0;
    if (agg.mechanics?.ancestralBond && agg.buildContext.groups.some(g=>g.actor==="totem")) {
      // PoB reserves for the imported group count (default one). Planner
      // groups without a count still preview the full affordable limit.
      let requested=scenario?.activeTotems;
      if (requested==null) {
        requested=0;
        for(const g of agg.buildContext.groups) if(g.actor==="totem")
          requested+=build.skillMeta?.[g.idx]?.count ?? build.skillDetails?.[g.idx]?.gems?.[0]?.count ?? Infinity;
      }
      bondTotems=Math.max(0,Math.min(agg.buildContext.bondLimit||0,Math.floor(requested),Math.floor((totalSpirit-reserved("spirit",totalSpirit))/75)));
      flat.spirit+=bondTotems*75;
      if (bondTotems) breakdown.push({skill:"Ancestral Bond",set,total:bondTotems*75,baseSpirit:75});
    }
    const reservedSpirit = reserved("spirit",totalSpirit), freeSpirit = totalSpirit - reservedSpirit;
    const reservedLife = reserved("life",totalLife), reservedMana = reserved("mana",totalMana);
    const companionLimit = amount(mods,"twoCompanions") ? 2 : 1;
    const invalidCompanions = companions.length > companionLimit || new Set(companions).size !== companions.length;
    const result = { set, bondTotems, totalSpirit, totalMana, totalLife, reservedSpirit, freeSpirit, shortfall:Math.max(0,-freeSpirit), overBudget:freeSpirit < 0,
      verdict:freeSpirit < 0 ? "over_budget" : reservedSpirit && freeSpirit < 15 ? "tight" : "ok",
      reservedLife, reservedMana, freeLife:Math.max(0,totalLife-reservedLife), freeMana:Math.max(0,totalMana-reservedMana),
      companions, invalidCompanions, companionLimit, breakdown,
      recovery:recoveryRates(agg, mods.concat([...buffs.values()]), pools, ps, scenario || {}, fullLife) };
    result.recovery.life.cap = result.freeLife;
    result.recovery.mana.cap = result.freeMana;
    budgets.set(key,result);
    return result;
  }

  // Rates are potential recovery, separate from the one-hit EHP pool.
  // PoB CalcDefence 1668–1844 combines regeneration and recovery increases
  // additively. Excess regeneration transfers only in the Full Life state.
  function recoveryRates(agg, mods, pools, ps, scenario, pinnedFullLife) {
    const { utility:u, defence:d } = agg;
    const { totalLife:life, totalMana:mana, totalEs:es, totalArmour, enemyLevel } = pools;
    const flag = stat => !!amount(mods,stat);
    // Normalized playstyles default to false. Only a pin or manual override
    // can negate CI's Full Life condition (CalcDefence.lua 124–127).
    const fullLife = !!(pinnedFullLife ?? (ps.states?.fullLife || agg.mechanics?.chaosInoculation));
    const kills = ps.target === "mapping" ? Math.max(0, Number(scenario.killsPerSec) || 0) : 0;
    const hit = Math.max(0, Number(scenario.hitDamage) || 0), type = scenario.hitType || "physical";
    const recharge = multiplier(mods,"recharge","es",d.esRechargeRate) * 0.125 * (pools.lowEs?1.4:1);
    const delay = (amount(mods,"baseDelay","es") || 4 + amount(mods,"delay","es")) /
      Math.max(0.01,1 + (d.esRechargeStart + amount(mods,"start","es")) / 100);
    const currentDelay=Math.max(0,Math.min(delay,Number(scenario.currentRechargeDelay ?? delay)));
    const reduction=agg.buildContext?.monk?.combo?.rechargeSeconds || 0;
    const out = { killsPerSec:kills, enemyLevel, fullLife, rechargeDelay:r2(delay),
      currentRechargeDelay:r2(Math.max(0,currentDelay-reduction)), hit, hitType:type };
    for (const [pool,max] of [["life",life],["mana",mana],["es",es]]) {
      const onlyLeech = pool === "life" && flag("onlyLifeLeech");
      const cap = pool === "es" ? pools.usableEs ?? (flag("esArmourCap") ? Math.min(es,totalArmour) : es) : max;
      const disabled = cap === 0 || (pool === "mana" && flag("noManaRecovery"));
      const noGains = onlyLeech || disabled || (pool === "mana" && flag("onlyManaRegen"));
      const recovery = onlyLeech ? 1 : multiplier(mods,"recovery",pool);
      const inherent = pool === "mana" && !flag("noBaseManaRegen") ? 4 : 0;
      const base = (pool === "life" ? d.lifeRegenFlat + life*d.lifeRegenPct/100 :
        pool === "mana" ? Math.ceil(life*amount(mods,"manaFromLife",pool)/100) : 0) +
        amount(mods,"regenFlat",pool) + max*(inherent + amount(mods,"regenPct",pool))/100;
      const inc = (pool === "mana" ? u.manaRegenRate : pool === "life" ? d.lifeRegenRate : 0) +
        amount(mods,"recovery",pool,"inc");
      const surge=pools.surge && pool===(pools.surgeLife?"life":"mana") ? 1+.20*pools.surge:1;
      const regen = r1(base * multiplier(mods,"regen",pool,inc) * product(mods,"recovery",pool)*surge);
      const blocked = disabled || onlyLeech || (pool === "life" && flag("noLifeRegen")) || (pool === "es" && flag("noEsRegen"));
      const recoup = p => d[p+"Recoup"] + amount(mods,"recoup",p,type) +
        (["cold","fire","lightning"].includes(type) ? amount(mods,"recoup",p,"elemental") : 0);
      const copied = pool === "es" && flag("copyRecoup") ? recoup("life") : 0;
      const pct = noGains ? 0 : (recoup(pool) + copied) * recovery;
      const prevented = Math.max(0, Number(scenario.preventedDamage) || 0);
      const power = Math.max(0, Number(scenario.monsterPower) || 0);
      const preventedPct = amount(mods,"prevented",pool,type) + power * amount(mods,"preventedPerPower",pool,type);
      const perHit = noGains ? 0 : (hit*pct + prevented*preventedPct*recovery)/100;
      const duration = 8 / Math.max(0.01,multiplier(mods,"recoupSpeed",pool,d.recoupSpeed));
      const recharges = pool === "life" ? flag("swapRecharge") || flag("lifeRecharge") :
        pool === "es" && !flag("swapRecharge") && !flag("noRecharge");
      const onKill = amount(mods,"kill",pool) + max*amount(mods,"killPct",pool)/100;
      // Explicit successful events, never infer a block rate from Parry,
      // incoming DPS or Deflection. Aegis Aurora recovers over four seconds.
      const blocks = Math.max(0,Number(scenario.blocksPerSec)||0);
      const onBlock = noGains ? 0 : pool === "life" ? d.lifeOnBlock || 0 :
        pool === "es" ? totalArmour * (d.esOnBlockPct || 0)/100 : 0;
      out[pool] = { ...(onBlock ? {onBlock,blockPerSec:r2(onBlock*blocks)} : {}), regen:blocked ? 0 : regen, recharge:recharges && !noGains ? r1(max*recharge*recovery) : 0,
        recovery, onKill:noGains ? 0 : onKill, killPerSec:noGains ? 0 : r2(kills*onKill),
        recoupPct:pct, recoupPerHit:r2(perHit), recoupDuration:r2(duration), recoupPerSec:r2(perHit/duration),
        cap, noGains };
    }
    out.transferred = (flag("regenToEs") || (fullLife && flag("excessRegenToEs"))) ? out.life.regen : 0;
    out.life.regen -= out.transferred;
    if (out.es.cap && !flag("noEsRegen")) out.es.regen = r1(out.es.regen + out.transferred);
    out.life.regenOverflow = flag("regenOverflow");
    out.life.leechOverflow = flag("leechOverflow");
    out.life.keepLeech = flag("keepLeech");
    return out;
  }

  function auditSpirit(build, rot, ctx) {
    // A swap may carry a different sceptre without contributing any hits.
    // Price it independently without making manual skills use that weapon.
    const swap = !rot.dualWeaponSets && ctx.BE.hasWeaponSet2Gear(build);
    const fromSet = (key,set) => {
      const r = rot[key]?.defences ? rot[key] : rot, d = r.defences;
      if (swap && d.budget?.set !== set) {
        const opts = { source:r.agg.source, set, playstyle:rot.playstyle, usePlaystyle:true,
          scenario:ctx.options?.scenario, includeConditional:ctx.options?.includeConditional };
        const agg = ctx.BE.aggregate(build,{...opts,_netParser:ctx.options?._netParser});
        return ctx.BE.evaluateDefences(build,agg,rot.playstyle,opts).budget;
      }
      return d.budget?.set === set ? d.budget :
        resourceBudget(build, r.agg, set, d, rot.playstyle, {}, {...ctx,links:d.links});
    };
    const setIInfo = fromSet("set1","I");
    const setIIInfo = !swap && !rot.set2 && setIInfo.breakdown.every(row => row.weaponSet === "both") &&
      !build.skills?.some((g,i) => ctx.BE.resolveSkillWeaponSet(build,i) !== "both")
      ? { ...setIInfo, set:"II", breakdown:setIInfo.breakdown.map(row => ({ ...row, set:"II" })) }
      : fromSet("set2","II");
    const { totalSpirit:totalSpiritI, reservedSpirit:reservedI, freeSpirit:freeI, overBudget:overI } = setIInfo;
    const { totalSpirit:totalSpiritII, reservedSpirit:reservedII, freeSpirit:freeII, overBudget:overII } = setIIInfo;
    const hasDualContext = Boolean(rot.dualWeaponSets);
    const isSplit = ((reservedI > 0 || reservedII > 0) && (reservedI !== reservedII || totalSpiritI !== totalSpiritII ||
      [...setIInfo.breakdown,...setIIInfo.breakdown].some(row => row.weaponSet !== "both"))) ||
      setIInfo.reservedLife !== setIIInfo.reservedLife || setIInfo.reservedMana !== setIIInfo.reservedMana ||
      setIInfo.invalidCompanions !== setIIInfo.invalidCompanions;
    const dominantSet = rot.receipt?.defenceSetUsed || rot.primarySet;
    const primaryInfo = overII && !overI ? setIIInfo : overI && !overII ? setIInfo :
      (dominantSet === "II" && hasDualContext && reservedII) || (!reservedI && reservedII) ? setIIInfo : setIInfo;
    const overBudget = overI || overII;
    const totalSpirit = primaryInfo.totalSpirit;
    const reservedSpirit = primaryInfo.reservedSpirit;
    const freeSpirit = primaryInfo.freeSpirit;
    const breakdown = primaryInfo.breakdown;

    let verdict = "ok";
    if (overBudget) verdict = "over_budget";
    else if (
      (isSplit && ((reservedI > 0 && freeI < 15) || (reservedII > 0 && freeII < 15))) ||
      (!isSplit && reservedSpirit > 0 && freeSpirit < 15)
    ) {
      verdict = "tight";
    }

    const fixes = [];
    if (overBudget) {
      if (isSplit) {
        if (overI) {
          fixes.push(
            `Set I Spirit over budget by ${reservedI - totalSpiritI} (${reservedI}/${totalSpiritI}) — drop a Set I buff or Spirit-cost support`,
          );
        }
        if (overII) {
          fixes.push(
            `Set II Spirit over budget by ${reservedII - totalSpiritII} (${reservedII}/${totalSpiritII}) — drop a Set II buff or Spirit-cost support`,
          );
        }
      } else {
        const deficit = reservedSpirit - totalSpirit;
        fixes.push(
          `Reduce Spirit reservations by at least ${deficit} (drop a persistent buff or Spirit-cost support like Vitality/Clarity/Herbalism)`,
        );
      }
      fixes.push("Add +Spirit on Body Armour, Solar Amulet implicit/prefix, or Sceptre");
    }

    return {
      totalSpirit,
      reservedSpirit,
      freeSpirit,
      overBudget,
      breakdown,
      verdict,
      fixes,
      spiritBySet: {
        I: setIInfo,
        II: setIIInfo,
        isSplit,
      },
    };
  }

  // =========================================================================
  // Pillar 3: Attribute & Level Requirements Audit
  // =========================================================================
  function parseItemBaseName(rawText, bases) {
    if (!rawText || typeof rawText !== "string") return null;
    const lines = rawText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    for (let i = 0; i < Math.min(lines.length, 6); i++) {
      if (bases && Object.prototype.hasOwnProperty.call(bases, lines[i])) {
        return lines[i];
      }
    }
    return null;
  }

  function parseItemDisplayName(rawText) {
    if (!rawText || typeof rawText !== "string") return "Equipped Item";
    const lines = rawText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const filtered = lines.filter(
      (l) => !/^(Rarity:|Item Class:|Crafted:|Prefix:|Suffix:|Unique ID:)/i.test(l),
    );
    return filtered[0] || "Equipped Item";
  }

  function extractItemRequirements(rawText, bases, hasGiantsBlood, reduction=0, weaponReduction=0) {
    const req = { level: 0, str: 0, dex: 0, int: 0 };
    if (!rawText || typeof rawText !== "string") return req;

    const baseName = parseItemBaseName(rawText, bases);
    const baseInfo = baseName && bases ? bases[baseName] : null;

    let reducedAttrReqPct = 0;
    const lines = rawText.split(/\r?\n/);

    for (const rawLine of lines) {
      const line = rawLine.replace(/\{[^}]*\}/g, "").trim();
      if (!line) continue;
      let m;

      // PoB format: LevelReq: 70
      if ((m = line.match(/^LevelReq:\s*(\d+)/i))) {
        req.level = Math.max(req.level, Number(m[1]) || 0);
      }
      // Single-line in-game copy-paste: Requires: Level 65, 134 Str, 42 Dex, 75 Int
      else if (/^Requires[:\s]/i.test(line)) {
        const lm = line.match(/Level\s+(\d+)/i);
        const sm = line.match(/(\d+)\s+Str/i);
        const dm = line.match(/(\d+)\s+Dex/i);
        const im = line.match(/(\d+)\s+Int/i);
        if (lm) req.level = Math.max(req.level, Number(lm[1]) || 0);
        if (sm) req.str = Math.max(req.str, Number(sm[1]) || 0);
        if (dm) req.dex = Math.max(req.dex, Number(dm[1]) || 0);
        if (im) req.int = Math.max(req.int, Number(im[1]) || 0);
      }
      // Multi-line Requirements block: Level: 70 / Str: 134 / Dex: 42 / Int: 20
      else if ((m = line.match(/^Level:\s*(\d+)/i))) {
        req.level = Math.max(req.level, Number(m[1]) || 0);
      } else if ((m = line.match(/^Str(?:ength)?:\s*(\d+)/i))) {
        req.str = Math.max(req.str, Number(m[1]) || 0);
      } else if ((m = line.match(/^Dex(?:terity)?:\s*(\d+)/i))) {
        req.dex = Math.max(req.dex, Number(m[1]) || 0);
      } else if ((m = line.match(/^Int(?:elligence)?:\s*(\d+)/i))) {
        req.int = Math.max(req.int, Number(m[1]) || 0);
      }
      else if (/^Has no Attribute Requirements$/i.test(line)) reducedAttrReqPct=100;
      // Local reduced attribute requirements mod on the item
      else if ((m = line.match(/^([0-9.]+)%\s+reduced\s+Attribute\s+Requirements/i))) {
        reducedAttrReqPct += Number(m[1]) || 0;
      }
    }

    const itemClass = baseInfo?.itemClass || rawText.match(/^Item Class:\s*(.+)$/im)?.[1]?.trim().replace(/s$/i,"");
    const martial = MARTIAL_WEAPON_CLASSES.has(itemClass);
    const global = Math.max(0,100-reduction-(martial ? weaponReduction : 0))*(hasGiantsBlood && martial ? 3 : 1);
    req.level = Math.max(req.level,Number(baseInfo?.reqLevel || 0));
    for (const attr of ["str","dex","int"]) {
      const base = Number(baseInfo?.["req"+attr[0].toUpperCase()+attr.slice(1)] || 0);
      // A copied requirement header already includes the local modifier.
      // PoB floors the local requirement before global reductions and MORE.
      const local = Math.floor(base*Math.max(0,100-reducedAttrReqPct)/100);
      req[attr] = reducedAttrReqPct>=100 ? 0 : Math.floor(Math.max(req[attr],local)*global/100);
    }
    return req;
  }

  function auditRequirements(build, rot, ctx) {
    // Start naked. An item must be equipable before its own attributes,
    // Spirit or granted skills can participate. Recompute after every wave.
    const BE = ctx.BE, level = Number(build.level) || 1;
    const solve = set => {
      const opts = {set, strictSet:true, allowLockedWeaponFallback:true, useRefGear:false,
        playstyle:rot.playstyle, usePlaystyle:true, scenario:ctx.options?.scenario};
      const shared = set === "II" && !BE.hasWeaponSet2Gear(build);
      const requested = Object.entries(build.gear || {}).filter(([slot,raw]) =>
        raw && (!/^(Weapon|Offhand) I{1,3}$/.test(normalizeGearSlot(slot)) ||
          normalizeGearSlot(slot).endsWith(" "+(shared ? "I" : set))));
      const gear = Object.create(null);
      const evaluate = candidate => {
        const agg = BE.aggregate(candidate,ctx.parser ? {...opts,_netParser:ctx.parser} : opts);
        return {agg, defences:BE.evaluateDefences(candidate,agg,rot.playstyle,opts)};
      };
      let current = evaluate({...build,gear});
      const weaponIssue = BE.getEquippedWeapon(build,set,{...opts,agg:current.agg}).weaponIssue;
      const blockedRing = requested.find(([slot])=>normalizeGearSlot(slot)==="Ring III" && !current.agg.mechanics.thirdRing);
      const pending = new Map(requested.filter(([slot])=>slot!==blockedRing?.[0] && normalizeGearSlot(slot)!==weaponIssue?.slot));
      const giant = current.agg.mechanics.giantsBlood;
      let admissionWaves = 0;
      while (pending.size) {
        const {totalStr:str,totalDex:dex,totalInt:int} = current.defences;
        const before = pending.size;
        for (const [slot,raw] of pending) {
          const req = extractItemRequirements(raw,ctx.bases,giant,current.agg.utility.reducedAttributeRequirements,current.agg.utility.weaponRequirements);
          if (normalizeGearSlot(slot)==="Gloves" && current.agg.mechanics.ignoreGloveAttributes) req.str=req.dex=req.int=0;
          if (level < req.level || str < req.str || dex < req.dex || int < req.int) continue;
          gear[slot] = raw;
          pending.delete(slot);
        }
        if (before === pending.size) break;
        admissionWaves++;
        current = evaluate({...build,gear});
      }
      const report = requirementsForSet({...build,gear:Object.fromEntries(requested)},current,ctx,set);
      const unavailable = new Set(report.unmetItems.filter(x=>x.kind==="active_gem").map(x=>x.skillIdx));
      for (const [i,g] of (build.skillDetails || []).entries()) {
        if (/^(Item:|Default Attack)/i.test(g?.source) && g.slot &&
            !Object.keys(gear).some(slot=>normalizeGearSlot(slot)===normalizeGearSlot(g.slot))) unavailable.add(i);
      }
      // Projection only. Keep the requested reservation and unmet rows on
      // the main receipt, including skills that would disappear on swap.
      const projected = {...build,gear,skillDetails:(build.skills || []).map((_,i)=>
        unavailable.has(i) ? {...build.skillDetails?.[i],enabled:false} : build.skillDetails?.[i])};
      const legal = unavailable.size ? evaluate(projected) : current;
      if (blockedRing) {
        report.met=false;
        report.verdict="deficit";
        report.fixes.push("Ring III requires Unfurled Finger.");
        report.unmetItems.push({kind:"slot",slot:blockedRing[0],reason:"Requires Unfurled Finger"});
      }
      if (weaponIssue) {
        report.met = false;
        report.verdict = "deficit";
        report.fixes.push(weaponIssue.reason);
      }
      return {...report, set, weaponIssue, admissionWaves, legalSlots:Object.keys(gear), unavailableSkills:[...unavailable],
        legalSpirit:legal.defences.budget, legalGroups:legal.agg.buildContext.groups,
        linkIssues:current.defences.links?.issues || []};
    };
    const bySet = {I:solve("I"),II:solve("II")};
    const primary = bySet[rot.primarySet] || bySet.I;
    const reports = Object.values(bySet);
    const unmetItems = reports.flatMap(r=>r.unmetItems.map(x=>({...x,set:r.set})));
    const deficits = Object.fromEntries(Object.keys(primary.deficits).map(k=>[k,Math.max(...reports.map(r=>r.deficits[k]))]));
    const met = reports.every(r=>r.met);
    return {...primary,met,verdict:met?"ok":"deficit",bySet,deficits,unmetItems,
      fixes:[...new Set(reports.flatMap(r=>r.fixes))]};
  }

  function requirementsForSet(build, rot, ctx, set) {
    const gemIndex = getGemIndex(ctx.gemCurves);
    const defs = (rot && rot.defences) || {};
    const hasGiantsBlood = Boolean(rot && rot.agg && rot.agg.mechanics && rot.agg.mechanics.giantsBlood);

    const reduction = rot.agg.utility.reducedAttributeRequirements || 0;
    const stats = {
      str: Math.round(Number(defs.totalStr ?? (defs.attributes && defs.attributes.str) ?? 0)),
      dex: Math.round(Number(defs.totalDex ?? (defs.attributes && defs.attributes.dex) ?? 0)),
      int: Math.round(Number(defs.totalInt ?? (defs.attributes && defs.attributes.int) ?? 0)),
      level: Math.max(1, Math.round(Number((build && build.level) || defs.level || 1))),
    };

    const required = { str: 0, dex: 0, int: 0, level: 0 };
    const unmetItems = [];

    // 1. Check all equipped gear items
    const gear = (build && build.gear) || {};
    for (const [slot, rawText] of Object.entries(gear)) {
      if (!rawText || typeof rawText !== "string") continue;
      const itemReq = extractItemRequirements(rawText, ctx.bases, hasGiantsBlood,reduction,rot.agg.utility.weaponRequirements);
      if (normalizeGearSlot(slot)==="Gloves" && rot.agg.mechanics.ignoreGloveAttributes) itemReq.str=itemReq.dex=itemReq.int=0;
      required.level = Math.max(required.level, itemReq.level);
      required.str = Math.max(required.str, itemReq.str);
      required.dex = Math.max(required.dex, itemReq.dex);
      required.int = Math.max(required.int, itemReq.int);

      const itemDeficits = {
        str: Math.max(0, itemReq.str - stats.str),
        dex: Math.max(0, itemReq.dex - stats.dex),
        int: Math.max(0, itemReq.int - stats.int),
        level: Math.max(0, itemReq.level - stats.level),
      };
      if (itemDeficits.str || itemDeficits.dex || itemDeficits.int || itemDeficits.level) {
        unmetItems.push({
          slot,
          name: parseItemDisplayName(rawText),
          kind: "gear",
          required: itemReq,
          deficits: itemDeficits,
        });
      }
    }

    // 2. Check all enabled active & support gems
    const groups = getBuildSkillGroups(build, ctx?.BE);
    const supportColorTotals = { str: 0, dex: 0, int: 0 };

    for (const grp of groups) {
      if (!grp.enabled || ctx.BE.resolveSkillWeaponSet(build,grp.idx) === (set === "II" ? "set1" : "set2")) continue;

      // Active gem requirements (skip Default Attack, item-granted skills, and color:none/tier:0 intrinsic skills)
      if (grp.activeName && !/^(Default Attack|Item:|Thorns)/i.test(grp.source)) {
        const ag = lookupActiveGem(grp.activeName, gemIndex);
        const isIntrinsicOrGranted =
          ag && (ag.color === "none" || !ag.color) && (!ag.tier || Number(ag.tier) === 0);
        if (ag && !isIntrinsicOrGranted) {
          const gemLevel = getGroupGemLevel(grp, build, ctx.BE, null, ag);
          const reqLevel = Math.round(
            Number(interpolateGemLevelField(ag, gemLevel, "reqLevel", false) || 0),
          );
          // CalcTools.getGemStatRequirement uses the requirement weights
          // from Gems.lua. Dual-attribute gems have two separate thresholds.
          const requirement=attr=>{
            if (rot.agg.mechanics.noGemRequirements) return 0;
            const weight=ag.attributeWeights?.[attr]??(ag.attributeWeights?0:ag.color===attr?100:0);
            const raw=Math.round((5+(reqLevel-3)*1.7)*Math.pow(weight/100,.9))+4;
            return raw<8 ? 0 : Math.floor(raw*Math.max(0,100-reduction)/100);
          };
          const gemReq={level:reqLevel,str:requirement("str"),dex:requirement("dex"),int:requirement("int")};

          // CalcPerform applies the highest attribute only to source "Gem".
          // Item requirements and the separate 5-per-support budget stay typed.
          const highest=rot.agg.utility.adaptive ? Math.max(stats.str,stats.dex,stats.int):0;
          if (highest) for(const attr of ["str","dex","int"]) {
            if (highest>=gemReq[attr]) gemReq[attr]=0;
          }

          required.level = Math.max(required.level, gemReq.level);
          required.str = Math.max(required.str, gemReq.str);
          required.dex = Math.max(required.dex, gemReq.dex);
          required.int = Math.max(required.int, gemReq.int);

          const gDeficits = {
            str: Math.max(0, gemReq.str - (highest||stats.str)),
            dex: Math.max(0, gemReq.dex - (highest||stats.dex)),
            int: Math.max(0, gemReq.int - (highest||stats.int)),
            level: Math.max(0, gemReq.level - stats.level),
          };
          if (gDeficits.str || gDeficits.dex || gDeficits.int || gDeficits.level) {
            unmetItems.push({
              slot: `Skill: ${grp.activeName} (Lv ${gemLevel})`,
              name: grp.activeName,
              kind: "active_gem", skillIdx:grp.idx,
              required: gemReq,
              deficits: gDeficits,
            });
          }
        }
      }

    }

    for (const [attr,count] of Object.entries(defs.links?.used || {})) supportColorTotals[attr] = count * 5;

    // Apply cumulative support color attribute thresholds
    for (const attr of ["str", "dex", "int"]) {
      if (supportColorTotals[attr] > 0) {
        required[attr] = Math.max(required[attr], supportColorTotals[attr]);
        if (supportColorTotals[attr] > stats[attr]) {
          unmetItems.push({
            slot: `Support Gems (${attr.toUpperCase()} total)`,
            name: `${supportColorTotals[attr] / 5} ${attr.toUpperCase()} Support Gems`,
            kind: "support_gems",
            required: {
              level: 0,
              str: attr === "str" ? supportColorTotals.str : 0,
              dex: attr === "dex" ? supportColorTotals.dex : 0,
              int: attr === "int" ? supportColorTotals.int : 0,
            },
            deficits: {
              level: 0,
              str: attr === "str" ? supportColorTotals.str - stats.str : 0,
              dex: attr === "dex" ? supportColorTotals.dex - stats.dex : 0,
              int: attr === "int" ? supportColorTotals.int - stats.int : 0,
            },
          });
        }
      }
    }

    const deficits = {
      str: Math.max(0, required.str - stats.str),
      dex: Math.max(0, required.dex - stats.dex),
      int: Math.max(0, required.int - stats.int),
      level: Math.max(0, required.level - stats.level),
    };
    if (rot.agg.utility.adaptive) for (const attr of ["str","dex","int"])
      deficits[attr]=Math.max(0,...unmetItems.map(row=>row.deficits?.[attr]||0));
    const met =
      deficits.str === 0 && deficits.dex === 0 && deficits.int === 0 && deficits.level === 0;

    const fixes = [];
    if (!met) {
      if (deficits.str > 0) {
        fixes.push(`Missing ${deficits.str} Strength — flip travel attribute nodes to Str or roll +Strength on Belt/Ring/Amulet`);
      }
      if (deficits.dex > 0) {
        fixes.push(`Missing ${deficits.dex} Dexterity — flip travel attribute nodes to Dex or roll +Dexterity / +All Attributes on Jewellery`);
      }
      if (deficits.int > 0) {
        fixes.push(`Missing ${deficits.int} Intelligence — flip travel attribute nodes to Int or reduce off-color Int supports/gem level`);
      }
      if (deficits.level > 0) {
        fixes.push(`Character level (${stats.level}) is below item/gem requirement (${required.level})`);
      }
    }

    return {
      stats,
      required,
      deficits,
      unmetItems,
      met,
      verdict: met ? "ok" : "deficit",
      fixes,
    };
  }

  // =========================================================================
  // Pillar 4: Survivability Balance Audit
  // =========================================================================
  function auditSurvivability(rot) {
    const defs = (rot && rot.defences) || {};
    const maxHit = defs.maxHit || {
      phys: 0,
      fire: 0,
      cold: 0,
      lightning: 0,
      chaos: 0,
      min: 0,
      weakestType: "phys",
    };
    const resists = defs.effectiveResists || defs.resists || {
      fire: 0,
      cold: 0,
      lightning: 0,
      chaos: 0,
    };
    const rawEhp = Number(defs.ehp);
    const ehp = Number.isFinite(rawEhp) ? Math.round(rawEhp) : 0;
    const rawMinMaxHit = Number(maxHit.min);
    const minMaxHit = Number.isFinite(rawMinMaxHit) ? Math.round(rawMinMaxHit) : 0;
    const ehpToMaxHitRatio = minMaxHit > 0 && ehp > 0 ? r2(ehp / minMaxHit) : 0;

    const uncappedEleResists = [];
    for (const ele of ["fire", "cold", "lightning"]) {
      const cur = Math.round(Number(resists[ele] ?? 0));
      if (cur < 75) {
        uncappedEleResists.push({
          type: ele,
          current: cur,
          target: 75,
          missing: 75 - cur,
        });
      }
    }

    const isCI = Boolean(rot && rot.agg && rot.agg.mechanics && rot.agg.mechanics.chaosInoculation);
    const chaosRes = Math.round(Number(resists.chaos ?? 0));
    const lowChaosResist = !isCI && chaosRes < 0;
    const glassCannonRisk = minMaxHit > 0 && ehpToMaxHitRatio > 5;
    const level = Number(defs.level || 70);
    const lowPoolThreshold = level >= 65 ? 1800 : level >= 45 ? 1100 : 500;
    const lowMinMaxHit = minMaxHit < lowPoolThreshold;

    const issues = [];
    if (uncappedEleResists.length) {
      const summary = uncappedEleResists
        .map((r) => `${r.type[0].toUpperCase() + r.type.slice(1)} ${r.current}% (-${r.missing}%)`)
        .join(", ");
      issues.push(`Uncapped elemental resists: ${summary}`);
    }
    if (lowChaosResist) {
      issues.push(`Negative Chaos Resistance (${chaosRes}%) risks sudden Chaos one-shots`);
    }
    if (glassCannonRisk) {
      issues.push(
        `Glass-cannon avoidance skew: EHP (${ehp}) is ${ehpToMaxHitRatio}x Min Max Hit (${minMaxHit} ${maxHit.weakestType}) — one unblocked/unevaded hit can one-shot`,
      );
    }
    if (lowMinMaxHit) {
      issues.push(
        `Low worst-case Max Hit (${minMaxHit} ${maxHit.weakestType}) for Lv ${level} — add flat Life/ES and cap resistances`,
      );
    }

    let verdict = "solid";
    const severeResGap = uncappedEleResists.some((r) => r.missing >= 25);
    if (glassCannonRisk || severeResGap || (lowMinMaxHit && uncappedEleResists.length >= 2)) {
      verdict = "fragile";
    } else if (uncappedEleResists.length > 0 || lowChaosResist || lowMinMaxHit) {
      verdict = "gaps";
    }

    return {
      life: Math.round(Number(defs.totalLife ?? defs.life ?? 0)),
      es: Math.round(Number(defs.totalEs ?? defs.es ?? 0)),
      pool: Math.round(Number(defs.pool || 0)),
      ehp,
      maxHit: {
        phys: Number.isFinite(Number(maxHit.phys)) ? Math.round(Number(maxHit.phys)) : 0,
        fire: Number.isFinite(Number(maxHit.fire)) ? Math.round(Number(maxHit.fire)) : 0,
        cold: Number.isFinite(Number(maxHit.cold)) ? Math.round(Number(maxHit.cold)) : 0,
        lightning: Number.isFinite(Number(maxHit.lightning)) ? Math.round(Number(maxHit.lightning)) : 0,
        chaos: maxHit.chaos === Infinity ? Infinity : Number.isFinite(Number(maxHit.chaos)) ? Math.round(Number(maxHit.chaos)) : 0,
        min: minMaxHit,
        weakestType: maxHit.weakestType || "phys",
      },
      resistPenalty: defs.resistPenalty,
      resistSource: defs.resistSource,
      resists: {
        fire: Math.round(Number(resists.fire ?? 0)),
        cold: Math.round(Number(resists.cold ?? 0)),
        lightning: Math.round(Number(resists.lightning ?? 0)),
        chaos: chaosRes,
      },
      uncappedEleResists,
      lowChaosResist,
      ehpToMaxHitRatio,
      glassCannonRisk,
      verdict,
      issues,
    };
  }

  // =========================================================================
  // Pillar 5: Combat Feel & Clunkiness Audit
  // =========================================================================
  function countActiveRotationButtons(build, ctx) {
    const gemIndex = getGemIndex(ctx.gemCurves);
    const groups = getBuildSkillGroups(build, ctx?.BE);
    const activeButtons = [];
    const seen = new Set();

    for (const grp of groups) {
      if (!grp.enabled || grp.isSwap) continue;
      if (!grp.activeName) continue;
      const low = grp.activeName.toLowerCase();
      if (seen.has(low)) continue;
      if (PASSIVE_OR_SYSTEM_SKILL_NAMES.has(low)) continue;
      if (/^(Default Attack|Thorns|Item:)/i.test(grp.source)) continue;

      const ag = lookupActiveGem(grp.activeName, gemIndex);
      if (ag) {
        const spiritCost = Number(ag.spiritCost || 0);
        const types = Array.isArray(ag.skillTypes) ? ag.skillTypes : [];
        const tags = Array.isArray(ag.tags) ? ag.tags : [];
        const isPersistent =
          spiritCost > 0 ||
          types.includes("Persistent") ||
          types.includes("HasReservation") ||
          tags.includes("Persistent");
        if (isPersistent) continue;
      } else if (/^(herald of|cast on|blasphemy|ghost dance|wind dancer|grim feast|archmage|berserk|scavenged plating|magma barrier|overwhelming presence|combat frenzy)/i.test(low)) {
        continue;
      }

      seen.add(low);
      activeButtons.push(grp.activeName);
    }
    return activeButtons;
  }

  function auditFeel(build, rot, audits, ctx) {
    const aggUtil = (rot && rot.agg && rot.agg.utility) || {};
    const breakdown = Array.isArray(rot && rot.breakdown) ? rot.breakdown : [];
    const primaryEval = breakdown[0] && breakdown[0].eval ? breakdown[0].eval : null;

    const moveSpeedPct = Math.round(Number(aggUtil.moveSpeed || 0));
    const rawHps = Number((primaryEval && primaryEval.hitsPerSec) || 0);
    const hitsPerSec = Number.isFinite(rawHps) && rawHps > 0 ? rawHps : 0;
    const actionTimeSec = hitsPerSec > 0 ? r2(1 / hitsPerSec) : 1.0;
    const activeButtons = countActiveRotationButtons(build, ctx);
    const buttonCount = activeButtons.length;

    let moveSpeedRating = "snappy";
    if (moveSpeedPct < 10) moveSpeedRating = "sluggish";
    else if (moveSpeedPct < 25) moveSpeedRating = "moderate";

    let actionSpeedRating = "snappy";
    if (actionTimeSec >= 1.1) actionSpeedRating = "sluggish";
    else if (actionTimeSec >= 0.55) actionSpeedRating = "steady";

    let buttonRating = "smooth";
    if (buttonCount >= 4) buttonRating = "clunky";
    else if (buttonCount === 3) buttonRating = "moderate";

    let feelScore = 100;
    const notes = [];

    if (moveSpeedPct < 10) {
      feelScore -= 16;
      notes.push(`Low Movement Speed (${signedPct(moveSpeedPct)}) — aim for +25–35% Movement Speed boots`);
    } else if (moveSpeedPct < 25) {
      feelScore -= 6;
      notes.push(`Modest Movement Speed (${signedPct(moveSpeedPct)}) — +30–35% MS boots improve clear speed`);
    }

    if (actionTimeSec >= 1.1) {
      feelScore -= 16;
      notes.push(`Sluggish action time (${actionTimeSec}s per use / ${r2(hitsPerSec)}/s) — add Attack/Cast Speed`);
    } else if (actionTimeSec >= 0.75) {
      feelScore -= 5;
    }

    if (buttonCount >= 5) {
      feelScore -= 24;
      notes.push(`Heavy piano rotation (${buttonCount} active buttons: ${activeButtons.slice(0, 5).join(", ")}) feels clunky`);
    } else if (buttonCount === 4) {
      feelScore -= 15;
      notes.push(`4-button active rotation (${activeButtons.join(", ")}) adds mechanical overhead`);
    } else if (buttonCount === 3) {
      feelScore -= 5;
    }

    if (audits.mana.verdict === "oom_risk") feelScore -= 22;
    else if (audits.mana.verdict === "tight") feelScore -= 6;

    if (audits.spirit.verdict === "over_budget") feelScore -= 22;
    else if (audits.spirit.verdict === "tight") feelScore -= 3;

    if (!audits.requirements.met) feelScore -= 22;

    feelScore = clamp(Math.round(feelScore), 0, 100);
    const verdict = feelScore >= 75 ? "smooth" : feelScore >= 50 ? "moderate" : "clunky";

    return {
      score: feelScore,
      verdict,
      moveSpeedPct,
      moveSpeedRating,
      actionTimeSec,
      hitsPerSec: r2(hitsPerSec),
      actionSpeedRating,
      activeButtonCount: buttonCount,
      activeButtons,
      buttonRating,
      notes,
    };
  }

  // =========================================================================
  // Pillar 6: Tag-Graph Missing-Link Enabler <-> Payoff Audit
  // =========================================================================
  let _cachedNodeAtlasTags = null;

  function resolveAtlasTags(data, opts) {
    const candidate = (opts && opts.AtlasTags) || (data && data.AtlasTags) || (root && root.AtlasTags) || null;
    if (candidate && typeof candidate.isReady === "function" && candidate.isReady()) {
      return candidate;
    }
    if (_cachedNodeAtlasTags && _cachedNodeAtlasTags.isReady()) {
      return _cachedNodeAtlasTags;
    }
    if (isNodeEnv()) {
      try {
        const fs = require("node:fs");
        const path = require("node:path");
        const pubDir = __dirname;
        const tagsMod = candidate || require(path.join(pubDir, "tags.js"));
        if (typeof tagsMod.isReady === "function" && !tagsMod.isReady()) {
          const readJson = (rel) => {
            const p = path.join(pubDir, rel);
            return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, "utf8")) : null;
          };
          const glossary = readJson("glossary.json");
          const nodeTags = readJson("node-tags.json");
          const gemTags = readJson(path.join("data", "gem-tags.json"));
          const gearTags = readJson(path.join("data", "gear-tags.json"));
          const tree = (data && data.tree) || readJson("tree.json");
          const gems = (data && data.gems) || readJson("gems.json");
          const items = (data && data.items) || readJson("items.json");
          if (glossary) {
            tagsMod.init({ glossary, nodeTags, gemTags, gearTags, tree, gems, items });
          }
        }
        if (typeof tagsMod.isReady === "function" && tagsMod.isReady()) {
          _cachedNodeAtlasTags = tagsMod;
          return tagsMod;
        }
      } catch {
        return null;
      }
    }
    return null;
  }

  function rankEnablerSuggestions(mechId, rawSugg, build, ctx) {
    const pick = (arr, limit) => (Array.isArray(arr) ? arr.filter(Boolean).slice(0, limit) : []);
    // Prefer higher-tier / clean PoE 2 support gems (e.g. Armour Break III > II > I, Poison III > II > I)
    const cleanSupports = (arr) => {
      const list = Array.isArray(arr) ? arr.slice() : [];
      const rankSup = (name) => {
        const low = String(name).toLowerCase();
        let score = 0;
        if (low.startsWith(mechId.replace(/_/g, " "))) score += 40;
        if (/\biii\b/.test(low)) score += 15;
        else if (/\bii\b/.test(low)) score += 10;
        else if (/\bi\b/.test(low)) score += 5;
        if (/\b(?:armour break|splinter|corrosion|poison|envenom|bleed|lacerate|electrocute|rage|enduring impact|charge profusion|impale|withering touch|cold exposure|fire exposure|lightning exposure|cursed ground|pin)\b/i.test(low)) {
          score += 25;
        }
        return score;
      };
      // Deduplicate support families (keep highest-ranked tier per family)
      list.sort((a, b) => rankSup(b) - rankSup(a) || a.localeCompare(b));
      const seenFam = new Set();
      const out = [];
      for (const s of list) {
        const fam = String(s).toLowerCase().replace(/\s+(?:i|ii|iii|iv|v)$/i, "").trim();
        if (seenFam.has(fam)) continue;
        seenFam.add(fam);
        out.push(s);
        if (out.length >= 4) break;
      }
      return out;
    };

    const cleanSkills = (arr) => {
      const list = Array.isArray(arr) ? arr.slice() : [];
      const rankSk = (name) => {
        const low = String(name).toLowerCase();
        let score = 0;
        if (low.includes(mechId.replace(/_/g, " "))) score += 30;
        if (/\b(?:armour breaker|armour piercing|poisonburst|gas arrow|gas grenade|electrocuting arrow|voltaic mark|despair|sniper's mark|withering presence|combat frenzy|profane ritual|maul|ferocious roar|berserk|frost bomb|herald of)\b/i.test(low)) {
          score += 25;
        }
        return score;
      };
      list.sort((a, b) => rankSk(b) - rankSk(a) || a.localeCompare(b));
      return list.slice(0, 4);
    };

    const supports = cleanSupports(rawSugg && rawSugg.supports);
    const skills = cleanSkills(rawSugg && rawSugg.skills);
    const uniques = pick(rawSugg && rawSugg.uniques, 3);
    const passives = pick(rawSugg && rawSugg.passives, 3);
    return { supports, skills, uniques, passives };
  }

  function auditMissingLinks(build, data, opts = {}) {
    const safeBuild = build && typeof build === "object" ? build : {};
    const tagsApi = resolveAtlasTags(data, opts);
    if (!tagsApi || typeof tagsApi.computeBuildTagSignature !== "function") {
      return [];
    }

    // Merge explicit opts.playstyle if provided (without mutating caller build)
    const effectiveBuild =
      opts && opts.playstyle && !safeBuild.playstyle
        ? { ...safeBuild, playstyle: opts.playstyle }
        : safeBuild;

    const sig = tagsApi.computeBuildTagSignature(effectiveBuild);
    const gaps = Array.isArray(sig && sig.missingEnablers) ? sig.missingEnablers : [];
    if (!gaps.length) return [];

    const out = [];
    for (const gap of gaps) {
      // Pull full enabler candidates directly from the unified Tag Graph
      const enablerEntities =
        typeof tagsApi.getEntitiesByTagRole === "function"
          ? tagsApi.getEntitiesByTagRole(gap.mechanicId, "enabler")
          : null;
      const ranked = rankEnablerSuggestions(
        gap.mechanicId,
        {
          supports: (enablerEntities?.supports || gap.suggestions?.supports || []).filter(
            (s) => tagsApi.unconditionalSupport?.(gap.mechanicId, s) !== false,
          ),
          skills: enablerEntities?.skills || gap.suggestions?.skills || [],
          uniques: enablerEntities?.uniques || gap.suggestions?.uniques || [],
          passives: (enablerEntities?.passives || gap.suggestions?.passives || []).filter(
            (p) => !p.kind || p.kind === "key" || p.kind === "big",
          ),
        },
        effectiveBuild,
        data,
      );

      const payoffNames = (gap.dependents || []).map((d) => d.name).filter(Boolean);
      const uniquePayoffNames = [...new Set(payoffNames)];
      const shownNames =
        uniquePayoffNames.length > 3
          ? `${uniquePayoffNames.slice(0, 3).join(", ")} (+${uniquePayoffNames.length - 3} more)`
          : uniquePayoffNames.join(", ");

      const quickFixes = [];
      for (const sup of ranked.supports.slice(0, 2)) {
        quickFixes.push({
          kind: "support",
          name: sup,
          label: `+ ${sup}`,
          mechanicId: gap.mechanicId,
        });
      }
      for (const sk of ranked.skills.slice(0, 2)) {
        quickFixes.push({
          kind: "skill",
          name: sk,
          label: `+ ${sk}`,
          mechanicId: gap.mechanicId,
        });
      }
      for (const u of ranked.uniques.slice(0, 1)) {
        quickFixes.push({
          kind: "unique",
          name: u,
          label: u,
          mechanicId: gap.mechanicId,
        });
      }

      const fixParts = [];
      if (ranked.supports.length) fixParts.push(`Support: ${ranked.supports.slice(0, 2).join(" / ")}`);
      if (ranked.skills.length) fixParts.push(`Skill: ${ranked.skills.slice(0, 2).join(" / ")}`);
      if (ranked.uniques.length) fixParts.push(`Unique: ${ranked.uniques[0]}`);

      const article = /^[aeiou]/i.test(gap.label || "") ? "an" : "a";
      out.push({
        mechanicId: gap.mechanicId,
        label: gap.label,
        engineCoverage: gap.engineCoverage || "unmodeled",
        reason: gap.reason,
        payoffNames: uniquePayoffNames,
        dependents: gap.dependents || [],
        message: `Missing enabler for ${gap.label}: ${shownNames || "allocated modifiers"} need a source of ${gap.label}`,
        fix: fixParts.length
          ? `Add ${article} ${gap.label} enabler (${fixParts.join(" · ")})`
          : `Add an active skill, support gem, passive, or unique that applies ${gap.label}`,
        suggestions: ranked,
        quickFixes,
      });
    }
    return out;
  }

  // =========================================================================
  // Public API 1: AtlasPlayability.evaluatePlayability(build, data, opts)
  // =========================================================================
  function evaluatePlayability(build, data, opts = {}) {
    const t0 = nowMs();
    const safeBuild = build && typeof build === "object" ? build : {};
    const ctx = resolveContext(data, opts);
    if (!ctx.BE) {
      throw new Error("AtlasPlayability requires BuildEval / AtlasEngine to be initialized.");
    }

    const evalOpts = {
      ...opts,
      useRefGear:
        opts.useRefGear != null
          ? opts.useRefGear
          : Object.keys((safeBuild && safeBuild.gear) || {}).length === 0,
    };
    const rot = opts._rot || ctx.BE.evaluateRotation(safeBuild, evalOpts);

    const mana = rot.resources || auditMana(safeBuild, rot, ctx, opts);
    const spirit = auditSpirit(safeBuild, rot, ctx);
    const requirements = auditRequirements(safeBuild, rot, ctx);
    const survivability = auditSurvivability(rot);
    const feel = auditFeel(safeBuild, rot, { mana, spirit, requirements, survivability }, ctx);
    const missingLinks = auditMissingLinks(safeBuild, data, opts);

    const triggerIssues = [];
    for (const loop of rot.triggerLoops || []) {
      if (loop.bottleneck === "none") continue;
      const name = loop.triggerName + (loop.triggeredSkill && loop.eventKind !== "glory" ? " → " + loop.triggeredSkill : "");
      const rates = r2(loop.rawCastsPerSec) + " raw → " + r2(loop.effectiveCastsPerSec) + " sustained casts/s";
      let message, fix;
      if (loop.bottleneck === "mana") {
        message = "Mana-bottlenecked · Mana stalls in " + r1(loop.secondsToOom) + "s";
        if (loop.cooldownCapped) message += " · Cooldown-capped · Extra Energy wasted";
        fix = rates + ". Recover " + r2(loop.totalManaCostPerSec - loop.manaRecoveryPerSec) + " more Mana/s or reduce skill costs.";
      } else if (loop.bottleneck === "cooldown") {
        message = "Cooldown-capped · Extra Energy wasted";
        fix = rates + ". Add Cooldown Recovery Rate or link a spell with a shorter cooldown.";
      } else if (loop.bottleneck === "spirit") {
        message = "Insufficient Spirit";
        fix = "Free Spirit in Set " + loop.weaponSet + " to enable this trigger.";
      } else if (!loop.triggeredSkill) {
        message = "Missing linked spell";
        fix = "Choose a compatible spell in Skills under " + loop.triggerName + ".";
      } else {
        message = "Missing trigger enabler";
        fix = /minion death/i.test(loop.triggerName) ? "Enter persistent minion deaths/s and relative defensiveness in Skills." :
          loop.eventKind === "kill" ? "Use a melee attack and enter measured kills/s in Skills." :
          "Use a player skill that can " + (loop.eventBreakdown ? "freeze, shock or ignite" :
            ({ hit: "hit in melee", crit: "critically hit", glory: "ignite" }[loop.eventKind] || loop.eventKind)) +
          " in the same Weapon Set. Triggered spells cannot supply Energy.";
      }
      triggerIssues.push({ name, message, fix, bottleneck: loop.bottleneck });
    }

    // Aggregate top-level issues, sorted by severity and capped to top 5 (+ missing-link synergy gaps)
    const issues = [];
    const pushIssue = (severity, pillar, code, message, fix, extra) => {
      issues.push({ severity, pillar, code, message, fix: fix || "", ...(extra || {}) });
    };

    for (const {set,weaponIssue} of Object.values(requirements.bySet)) {
      if (weaponIssue && (set==="I" || ctx.BE.hasWeaponSet2Gear(safeBuild) || !requirements.bySet.I.weaponIssue))
        pushIssue("warning","requirements","incompatible_weapon",weaponIssue.reason,
          weaponIssue.reason.includes("Giant’s Blood") ? "Remove the offhand or allocate Giant’s Blood." :
            "Remove the offhand or equip a compatible weapon.",{weaponIssue});
    }
    const equipped = [...new Set(["I", "II"].flatMap(set => ctx.BE.weaponKinds(safeBuild, set)))];
    const title = kind => kind[0].toUpperCase() + kind.slice(1);
    for (const group of getBuildSkillGroups(safeBuild, ctx.BE)) {
      if (!group.enabled) continue;
      const required = ctx.BE.getSkillRequiredWeapons(group.activeName,"",safeBuild);
      const ev = rot.breakdown.find(row=>row.skillIdx === group.idx)?.eval;
      if (ev?.weaponIssue?.slot) continue;
      if (ev?.weaponIssue) {
        pushIssue("warning","requirements","incompatible_weapon",ev.weaponIssue.reason,
          "Check both weapons in this set.",{skillIdx:group.idx});
        continue;
      }
      if (!required.length || equipped.some(kind => ctx.BE.isWeaponCompatibleWithSkill(kind,required)) ||
          (ev?.profile.tags.isGrenade && rot.agg.mechanics.grenadeMainHand)) continue;
      pushIssue("warning", "requirements", "incompatible_weapon",
        `${group.activeName} requires a ${required.map(title).join(" or ")} (equipped: ${equipped.map(title).join(", ") || "none"})`,
        "Equip a compatible weapon or offhand in either set.", { skillIdx: group.idx });
    }

    for (const issue of rot.linkIssues || []) {
      pushIssue("warning","requirements",issue.code,
        `Set ${issue.set} · ${issue.skill} — ${issue.name} is illegal (${issue.code.replaceAll("_"," ")})`,
        "Review the socket or change support capacity.", {link:issue});
    }
    if (Object.values(requirements.deficits).some(Boolean)) {
      const parts = [];
      if (requirements.deficits.str) parts.push(`-${requirements.deficits.str} Str`);
      if (requirements.deficits.dex) parts.push(`-${requirements.deficits.dex} Dex`);
      if (requirements.deficits.int) parts.push(`-${requirements.deficits.int} Int`);
      if (requirements.deficits.level) parts.push(`-${requirements.deficits.level} Level`);
      pushIssue(
        "critical",
        "requirements",
        "attribute_deficit",
        `Unmet gear/gem requirements (${parts.join(", ")}) on ${requirements.unmetItems.length} item(s)/gem(s)`,
        requirements.fixes[0] || "Fix attribute/level requirements before equipping",
      );
    }

    if (spirit.overBudget) {
      pushIssue(
        "critical",
        "spirit",
        "spirit_over_budget",
        ["I","II"].filter(s => spirit.spiritBySet[s].overBudget).map(s => `Set ${s} needs ${spirit.spiritBySet[s].shortfall} more Spirit`).join(" · "),
        spirit.fixes[0] || "Trim Spirit reservations or add Spirit on gear",
      );
    }

    for (const set of spirit.spiritBySet.isSplit ? ["I","II"] : ["I"]) {
      const b = spirit.spiritBySet[set];
      if (b.invalidCompanions) pushIssue("critical","spirit","companion_limit",
        `Set ${set} has incompatible Companions (${b.companions.join(", ")})`,
        b.companionLimit === 2 ? "Keep at most two different Companion types." : "Keep one Companion or allocate Trusted Kinship.");
      if (b.freeLife === 0 || b.reservedMana > b.totalMana)
        pushIssue("critical","spirit","pool_over_reserved",`Set ${set} exceeds the available Life or Mana pool`, "Reduce reservations.");
    }
    if (mana.lifeCostPerSec && mana.netLifePerSec < 0) pushIssue("warning","mana","life_cost",
      `Life costs exceed sustained recovery by ${-mana.netLifePerSec}/s`, "Reduce Life costs or add recovery.");
    if (mana.verdict === "oom_risk") {
      pushIssue(
        "critical",
        "mana",
        "mana_oom_risk",
        `OOM risk on ${mana.skill}: spends ${mana.costPerSec}/s vs ${r1(mana.regenPerSec + mana.leechPerSec)}/s recovery (OOM in ${mana.timeToOomSec}s)`,
        mana.fixes[0] || "Add Mana Regen, Mana Leech, or Inspiration",
      );
    }

    if (survivability.glassCannonRisk) {
      pushIssue(
        "critical",
        "survivability",
        "glass_cannon",
        `Glass-cannon avoidance skew: EHP ${survivability.ehp} is ${survivability.ehpToMaxHitRatio}x Min Max Hit (${survivability.maxHit.min} ${survivability.maxHit.weakestType})`,
        "Invest in raw Life/ES pool and elemental/physical damage mitigation instead of pure avoidance",
      );
    }

    if (survivability.uncappedEleResists.length) {
      const worstMissing = Math.max(...survivability.uncappedEleResists.map((r) => r.missing));
      const detail = survivability.uncappedEleResists
        .map((r) => `${r.type[0].toUpperCase() + r.type.slice(1)} ${r.current}%`)
        .join(", ");
      pushIssue(
        worstMissing >= 25 ? "critical" : "warning",
        "survivability",
        "uncapped_resists",
        `Uncapped elemental resistances: ${detail}`,
        "Cap Fire, Cold, and Lightning Resistance to 75% via Rare suffixes or Resistance Runes",
      );
    }

    if (survivability.lowChaosResist) {
      pushIssue(
        "warning",
        "survivability",
        "low_chaos_res",
        `Low Chaos Resistance (${survivability.resists.chaos}%)`,
        "Add Chaos Resistance suffixes on Belt, Rings, or Body Armour",
      );
    }

    if (mana.verdict === "tight") {
      pushIssue(
        "warning",
        "mana",
        "mana_tight",
        `Tight mana sustain on ${mana.skill}: ${mana.netManaPerSec}/s net (OOM in ${mana.timeToOomSec}s on sustained bossing)`,
        mana.fixes[0] || "Keep a Mana Flask or add Clarity/Mana Regen",
      );
    }

    if (feel.activeButtonCount >= 4) {
      pushIssue(
        feel.activeButtonCount >= 5 ? "warning" : "info",
        "feel",
        "clunky_rotation",
        `Clunky ${feel.activeButtonCount}-button active rotation (${feel.activeButtons.slice(0, 5).join(", ")})`,
        "Consolidate setup skills or automate via Cast on / Blasphemy where Spirit allows",
      );
    }

    if (feel.moveSpeedPct < 10) {
      pushIssue(
        "warning",
        "feel",
        "low_move_speed",
        `Low Movement Speed (${signedPct(feel.moveSpeedPct)}) slows clear and boss dodging`,
        "Craft or buy Boots with +25–35% increased Movement Speed",
      );
    }

    if (feel.actionTimeSec >= 1.1) {
      pushIssue(
        "warning",
        "feel",
        "slow_action_time",
        `Sluggish attack/cast time (${feel.actionTimeSec}s per use)`,
        "Add Attack/Cast Speed on Gloves, Weapon, Rings, or Rapid Attacks support",
      );
    }

    for (const ml of missingLinks.slice(0, 3)) {
      pushIssue(
        "warning",
        "synergy",
        `missing_enabler_${ml.mechanicId}`,
        ml.message,
        ml.fix,
        {
          mechanicId: ml.mechanicId,
          missingLink: ml,
        },
      );
    }

    const sevRank = { critical: 0, warning: 1, info: 2 };
    issues.sort((a, b) => (sevRank[a.severity] ?? 9) - (sevRank[b.severity] ?? 9));
    const maxIssues = missingLinks.length > 0 ? Math.max(5, 5 + Math.min(2, missingLinks.length)) : 5;
    // Weapon warnings must not displace existing resource or missing-link advice.
    const weaponWarnings = issues.filter(issue => issue.code === "incompatible_weapon").length;
    const topIssues = issues.slice(0, maxIssues + weaponWarnings);

    // Overall score (0-100) combining all 5 pillars
    let score = 100;
    if (!requirements.met) score -= 28;
    if (spirit.overBudget) score -= 28;
    else if (spirit.verdict === "tight") score -= 3;
    if (mana.verdict === "oom_risk") score -= 25;
    else if (mana.verdict === "tight") score -= 7;
    if (survivability.glassCannonRisk) score -= 18;
    for (const ur of survivability.uncappedEleResists) {
      score -= ur.missing >= 25 ? 10 : 5;
    }
    if (survivability.lowChaosResist) score -= 5;
    if (feel.moveSpeedPct < 10) score -= 8;
    if (feel.actionTimeSec >= 1.1) score -= 8;
    if (feel.activeButtonCount >= 5) score -= 12;
    else if (feel.activeButtonCount === 4) score -= 6;
    score = clamp(Math.round(score), 0, 100);

    const grade =
      score >= 90 ? "S" : score >= 80 ? "A" : score >= 68 ? "B" : score >= 52 ? "C" : score >= 35 ? "D" : "F";
    const bricked = !requirements.met || spirit.overBudget;
    const verdict = bricked ? "bricked" : score >= 75 ? "playable" : "needs_fixes";

    const receipt = rot && rot.receipt
      ? {
          ...rot.receipt,
          spiritBySet: spirit.spiritBySet,
        }
      : { spiritBySet: spirit.spiritBySet };

    return {
      score,
      grade,
      verdict,
      buildContext: rot.agg?.buildContext,
      triggerIssues,
      issues: topIssues,
      mana, sustain:mana.sustain,
      spirit,
      spiritBySet: spirit.spiritBySet,
      receipt,
      requirements,
      survivability,
      feel,
      missingLinks,
      meta: {
        name: (safeBuild && safeBuild.name) || "Build",
        cls: (safeBuild && safeBuild.cls) || "",
        asc: (safeBuild && safeBuild.asc) || "",
        level: requirements.stats.level,
        primarySkill: mana.skill,
        computedMs: r2(nowMs() - t0),
      },
    };
  }

  // =========================================================================
  // Rare Affix & Rune/Soul Core Optimizer Helpers
  // =========================================================================
  const AFFIX_SLOT_DIRECT_MAP = Object.assign(Object.create(null), {
    belt: "belt",
    ring: "ring",
    "ring 1": "ring",
    "ring i": "ring",
    ring2: "ring",
    "ring 2": "ring",
    "ring ii": "ring",
    amulet: "amulet",
    helm: "helmet",
    helmet: "helmet",
    body: "body_armour",
    bodyarmour: "body_armour",
    body_armour: "body_armour",
    "body armour": "body_armour",
    "body armor": "body_armour",
    gloves: "gloves",
    boots: "boots",
    shield: "shield",
    focus: "focus",
    quiver: "quiver",
    one_hand_weapon: "one_hand_weapon",
    two_hand_weapon: "two_hand_weapon",
    talisman: "talisman",
    bow: "bow",
    crossbow: "crossbow",
    staff: "staff",
    wand: "wand",
    sceptre: "sceptre",
    jewel: "jewel",
    "jewel 1": "jewel",
    "jewel i": "jewel",
  });

  function normalizeAffixSlot(slot, build, bases, ctx) {
    const low = String(slot || "").toLowerCase().trim();
    if (!low || UNSAFE_KEYS.has(low)) return "ring";
    if (Object.hasOwn(AFFIX_SLOT_DIRECT_MAP, low)) return AFFIX_SLOT_DIRECT_MAP[low];

    const gearSlot = normalizeGearSlot(slot);
    const equippedText = build && build.gear ? build.gear[gearSlot] : null;
    const baseName = parseItemBaseName(equippedText, bases);
    const baseInfo = baseName && bases ? bases[baseName] : null;
    const itemClass = baseInfo ? baseInfo.itemClass : "";

    if (gearSlot === "Offhand I" || low === "offhand" || low === "offhand i" || low === "weapon 2") {
      if (/focus/i.test(itemClass)) return "focus";
      if (/quiver/i.test(itemClass)) return "quiver";
      return "shield";
    }

    if (gearSlot === "Weapon I" || low === "weapon" || low === "weapon 1" || low === "weapon i" || low === "mainhand") {
      if (/talisman/i.test(itemClass)) return "talisman";
      if (/^bow$/i.test(itemClass)) return "bow";
      if (/crossbow/i.test(itemClass)) return "crossbow";
      if (/^staff$/i.test(itemClass)) return "staff";
      if (/wand/i.test(itemClass)) return "wand";
      if (/sceptre/i.test(itemClass)) return "sceptre";
      if (/two hand|quarterstaff/i.test(itemClass)) return "two_hand_weapon";
      if (itemClass) return "one_hand_weapon";

      // Infer from build's primary skill if weapon slot is empty
      const gemIndex = ctx ? getGemIndex(ctx.gemCurves) : null;
      const groups = getBuildSkillGroups(build, ctx?.BE);
      if (gemIndex && groups.length) {
        const primaryGem = lookupActiveGem(groups[0].activeName, gemIndex);
        const wts = primaryGem && Array.isArray(primaryGem.weaponTypes) ? primaryGem.weaponTypes : [];
        const wtStr = wts.join(" ").toLowerCase();
        if (wtStr.includes("talisman")) return "talisman";
        if (wtStr.includes("bow") && !wtStr.includes("crossbow")) return "bow";
        if (wtStr.includes("crossbow")) return "crossbow";
        if (wtStr.includes("quarterstaff") || wtStr.includes("two hand")) return "two_hand_weapon";
        if (primaryGem && primaryGem.skillClass === "Spell") return "wand";
      }
      return "one_hand_weapon";
    }

    return "ring";
  }

  function normalizeRuneSlotKeys(gearSlot, baseInfo) {
    const itemClass = baseInfo && baseInfo.itemClass ? String(baseInfo.itemClass) : "";
    if (gearSlot === "Body armour") return ["body_armour", "armour"];
    if (gearSlot === "Helmet") return ["helmet", "armour"];
    if (gearSlot === "Gloves") return ["gloves", "armour"];
    if (gearSlot === "Boots") return ["boots", "armour"];
    if (gearSlot === "Belt" || gearSlot === "Ring I" || gearSlot === "Ring II" || gearSlot === "Amulet") {
      return [];
    }
    if (gearSlot === "Offhand I" || gearSlot === "Offhand II") {
      if (/focus/i.test(itemClass)) return ["focus", "caster"];
      if (/quiver/i.test(itemClass)) return [];
      if (/tower shield/i.test(itemClass)) return ["tower_shield", "armour"];
      if (/crest shield/i.test(itemClass)) return ["crest_shield", "armour"];
      if (/buckler/i.test(itemClass)) return ["buckler", "armour"];
      if (/targe/i.test(itemClass)) return ["targe", "armour"];
      return ["armour"];
    }
    if (gearSlot === "Weapon I" || gearSlot === "Weapon II") {
      const classMap = Object.assign(Object.create(null), {
        Wand: ["wand", "caster"],
        Staff: ["staff", "caster"],
        Sceptre: ["sceptre", "caster"],
        Talisman: ["talisman", "weapon"],
        Bow: ["bow", "weapon"],
        Crossbow: ["crossbow", "weapon"],
        Quarterstaff: ["quarterstaff", "weapon"],
        "One Hand Mace": ["one_hand_mace", "weapon"],
        "Two Hand Mace": ["two_hand_mace", "weapon"],
        "One Hand Sword": ["one_hand_sword", "weapon"],
        "Two Hand Sword": ["two_hand_sword", "weapon"],
        Spear: ["spear", "weapon"],
        Dagger: ["dagger", "weapon"],
        Trap: ["trap", "weapon"],
      });
      return Object.hasOwn(classMap, itemClass) ? classMap[itemClass] : ["weapon"];
    }
    return [];
  }

  // Deterministically resolve a concrete rolled stat line from an affix's tiers.list for a budget
  // Guarantees strictly monotonic values: endgame >= mid >= league_start!
  function rollRangeInStatLine(statLine, rollFactor) {
    const values = [];
    const concrete = String(statLine || "").replace(
      /\(\s*(-?[0-9.]+)\s*[-–]\s*(-?[0-9.]+)\s*\)/g,
      (_, aStr, bStr) => {
        const a = Number(aStr);
        const b = Number(bStr);
        const lo = Math.min(a, b);
        const hi = Math.max(a, b);
        const isFloat = aStr.includes(".") || bStr.includes(".");
        const raw = lo + (hi - lo) * rollFactor;
        const val = isFloat ? Math.round(raw * 100) / 100 : Math.round(raw);
        values.push(val);
        return String(val);
      },
    );
    // If there were no parenthesized ranges, extract first literal number for monotonic verification
    if (!values.length) {
      const m = concrete.match(/([0-9]+(?:\.[0-9]+)?)/);
      if (m) values.push(Number(m[1]));
    }
    return { text: concrete, values };
  }

  function getTierMidValue(tierObj) {
    if (!tierObj || !Array.isArray(tierObj.stats) || !tierObj.stats.length) return 0;
    const r = rollRangeInStatLine(tierObj.stats[0], 0.5);
    return r.values.length ? r.values.reduce((a, b) => a + b, 0) / r.values.length : 0;
  }

  function pickTierForBudget(sortedTiers, budgetId) {
    // sortedTiers is ordered strongest (index 0, rank 1) -> weakest (index n-1, rank n)
    const n = sortedTiers.length;
    if (!n) return null;

    // 1. Endgame tier: strongest tier with level <= 82 (fallback strongest)
    let endgameIdx = sortedTiers.findIndex((t) => Number(t.level || 0) <= 82);
    if (endgameIdx === -1) endgameIdx = n - 1;

    // 2. Mid tier: >= endgameIdx, prefers rank >= 2 (T2-T3) with level <= 72
    let midIdx = sortedTiers.findIndex(
      (t, idx) => idx >= endgameIdx && Number(t.level || 0) <= 72 && idx + 1 >= Math.min(2, n),
    );
    if (midIdx === -1) {
      midIdx = sortedTiers.findIndex((t, idx) => idx >= endgameIdx && Number(t.level || 0) <= 72);
    }
    if (midIdx === -1) midIdx = Math.min(n - 1, Math.max(endgameIdx, n >= 2 ? 1 : 0));

    // 3. League Start tier: >= midIdx, prefers rank >= 4 (T4-T5) with level <= 55
    let lsIdx = sortedTiers.findIndex(
      (t, idx) => idx >= midIdx && Number(t.level || 0) <= 55 && idx + 1 >= Math.min(4, n),
    );
    if (lsIdx === -1) {
      lsIdx = sortedTiers.findIndex((t, idx) => idx >= midIdx && Number(t.level || 0) <= 55);
    }
    if (lsIdx === -1) lsIdx = n - 1;

    const pickedIdx =
      budgetId === "endgame" ? endgameIdx : budgetId === "league_start" ? lsIdx : midIdx;
    return { tierObj: sortedTiers[pickedIdx], slotTier: pickedIdx + 1 };
  }

  function resolveAffixRoll(affix, budgetId = "mid", slot = null) {
    const safeBudgetId =
      typeof budgetId === "string" && Object.hasOwn(BUDGET_PROFILES, budgetId) ? budgetId : "mid";
    const profile = BUDGET_PROFILES[safeBudgetId];
    const rawList =
      affix && affix.tiers && Array.isArray(affix.tiers.list) ? affix.tiers.list : [];
    if (!rawList.length) return null;

    // Filter to tiers legally rollable on the target slot (e.g. prevents Staff-only +328 Mana on a Belt!)
    const effectiveSlot = slot || (Array.isArray(affix.slots) && affix.slots.length ? affix.slots[0] : null);
    let slotFiltered = effectiveSlot
      ? rawList.filter((t) => !Array.isArray(t.slots) || !t.slots.length || t.slots.includes(effectiveSlot))
      : rawList.slice();
    if (!slotFiltered.length) slotFiltered = rawList.slice();

    // Sort strongest-first by roll magnitude (descending), then ilvl (descending), then tier (ascending)
    const sorted = slotFiltered.slice().sort((a, b) => {
      const va = getTierMidValue(a);
      const vb = getTierMidValue(b);
      if (vb !== va) return vb - va;
      const la = Number(a.level || 0);
      const lb = Number(b.level || 0);
      if (lb !== la) return lb - la;
      return Number(a.tier || 0) - Number(b.tier || 0);
    });

    const picked = pickTierForBudget(sorted, profile.id);
    if (!picked || !picked.tierObj || !Array.isArray(picked.tierObj.stats) || !picked.tierObj.stats.length) {
      return null;
    }

    const chosen = picked.tierObj;
    const rolledLines = [];
    const rollValues = [];
    for (const s of chosen.stats) {
      const r = rollRangeInStatLine(s, profile.rollFactor);
      rolledLines.push(r.text);
      rollValues.push(...r.values);
    }

    return {
      tier: picked.slotTier,
      rawTier: Number(chosen.tier || 1),
      ilvl: Number(chosen.level || 1),
      affixName: chosen.affix || "",
      stats: rolledLines,
      rollValues,
      primaryValue: rollValues.length ? rollValues.reduce((a, b) => a + b, 0) / rollValues.length : 0,
    };
  }

  // Filter legal base-defence affixes for armour/shield/focus bases (PoE 2 base legality)
  function isAffixLegalForBase(affix, affixSlot, baseInfo) {
    if (!affix || !affix.group) return false;
    if (NON_COMBAT_AFFIX_GROUPS.has(affix.group)) return false;

    const armourSlots = new Set(["body_armour", "helmet", "gloves", "boots", "shield", "focus"]);
    if (!armourSlots.has(affixSlot) || !baseInfo) return true;

    const hasArm = Number(baseInfo.armour || 0) > 0;
    const hasEva = Number(baseInfo.evasion || 0) > 0;
    const hasEs = Number(baseInfo.es || 0) > 0;
    const grp = String(affix.group || "");
    const tpl = String(affix.statTemplate || "").toLowerCase();

    // Local armour / evasion / energy shield defence mods require matching base defence
    const isLocalArm = /PhysicalDamageReductionRating|BaseArmour/i.test(grp) || (/armour/.test(tpl) && /increased armour|\+# to armour/.test(tpl));
    const isLocalEva = /EvasionRating|BaseEvasion/i.test(grp) || (/evasion/.test(tpl) && /increased evasion|\+# to evasion/.test(tpl));
    const isLocalEs = /EnergyShield/i.test(grp) && !/recharge|faster start|from equipped/i.test(tpl);

    if (isLocalArm && !isLocalEva && !isLocalEs && !hasArm) return false;
    if (isLocalEva && !isLocalArm && !isLocalEs && !hasEva) return false;
    if (isLocalEs && !isLocalArm && !isLocalEva && !hasEs) return false;
    if (isLocalArm && isLocalEva && !(hasArm && hasEva)) return false;
    if (isLocalArm && isLocalEs && !(hasArm && hasEs)) return false;
    if (isLocalEva && isLocalEs && !(hasEva && hasEs)) return false;

    return true;
  }

  function resolveBaseForSlot(gearSlot, affixSlot, build, bases) {
    const currentRaw = build && build.gear ? build.gear[gearSlot] : null;
    const currentBase = parseItemBaseName(currentRaw, bases);
    if (currentBase && bases && bases[currentBase]) {
      return { baseName: currentBase, baseInfo: bases[currentBase], fromEquipped: true };
    }
    const fallback = Object.hasOwn(DEFAULT_SLOT_BASES, affixSlot)
      ? DEFAULT_SLOT_BASES[affixSlot]
      : "Double Belt";
    if (bases && bases[fallback]) {
      return { baseName: fallback, baseInfo: bases[fallback], fromEquipped: false };
    }
    // Find any matching base in bases.json
    if (bases) {
      for (const [bName, bObj] of Object.entries(bases)) {
        if (bObj && bObj.itemClass && bObj.itemClass.toLowerCase().replace(/\s+/g, "_") === affixSlot) {
          return { baseName: bName, baseInfo: bObj, fromEquipped: false };
        }
      }
    }
    return { baseName: fallback, baseInfo: null, fromEquipped: false };
  }

  function stripPrecomputedHeadersAndRunes(rawText, hasKnownBase) {
    if (!rawText || typeof rawText !== "string") return "";
    const out = [];
    for (const line of rawText.split(/\r?\n/)) {
      const t = line.trim();
      if (!t) continue;
      if (/^Rune:/i.test(t) || /\{rune\}/i.test(t)) continue;
      if (
        hasKnownBase &&
        /^(Armour|Evasion|Energy Shield|Ward|Physical Damage|Elemental Damage|Chaos Damage|Attacks per Second|Critical Hit Chance|Quality):/i.test(
          t,
        )
      ) {
        continue;
      }
      out.push(line);
    }
    return out.join("\n");
  }

  function scoreDelta(swapRes, baseMinMaxHit, metric, extraBonus) {
    const dpsPct = Number(swapRes.dpsPct || 0);
    const ehpPct = Number(swapRes.ehpPct || 0);
    const minMaxHitDelta = Number(swapRes.maxHitDelta ? swapRes.maxHitDelta.min : 0);
    const maxHitPct = (minMaxHitDelta / Math.max(100, baseMinMaxHit)) * 100;

    if (metric === "dps") return r2(dpsPct);
    if (metric === "ehp") return r2(ehpPct);
    if (metric === "max_hit") return r2(maxHitPct + ehpPct * 0.15);
    return r2(dpsPct * 1.0 + ehpPct * 0.55 + maxHitPct * 0.6 + (extraBonus || 0));
  }

  function normalizeRuneFamily(name) {
    return String(name || "")
      .replace(/^(Lesser|Greater|Perfect)\s+/i, "")
      .trim()
      .toLowerCase();
  }

  function rankRunesForSlot(build, gearSlot, baseName, baseInfo, targetItemText, currentBaseRot, budgetProfile, metric, ctx) {
    const runeSlotKeys = normalizeRuneSlotKeys(gearSlot, baseInfo);
    if (!runeSlotKeys.length || !ctx.runes.length) {
      return { socketable: false, evaluatedCount: 0, topRunes: [] };
    }

    // Select highest legal tier per rune family for the chosen budget
    const bestByFamily = new Map();
    for (const r of ctx.runes) {
      if (!r || !r.bySlot) continue;
      if (r.kind !== "rune" && r.kind !== "soul_core") continue;
      if (r.kind === "rune") {
        if (!budgetProfile.runeTiers.has(r.tier)) continue;
        if (Number(r.reqLevel || 0) > budgetProfile.maxRuneReqLevel) continue;
      } else if (r.kind === "soul_core") {
        if (r.tier === "normal" && !budgetProfile.allowSoulCoreNormal) continue;
        if (r.tier === "endgame" && !budgetProfile.allowSoulCoreEndgame) continue;
      }

      // Find first matching slot key in priority order
      let slotEntry = null;
      let matchedKey = null;
      for (const sk of runeSlotKeys) {
        if (r.bySlot[sk] && Array.isArray(r.bySlot[sk].stats) && r.bySlot[sk].stats.length) {
          slotEntry = r.bySlot[sk];
          matchedKey = sk;
          break;
        }
      }
      if (!slotEntry) continue;
      const statsText = slotEntry.stats.join(" ");
      if (FLAVOR_RUNE_RE.test(statsText)) continue;
      if (!COMBAT_STAT_HINT_RE.test(statsText)) continue;
      if (/\bminions?\b/i.test(statsText)) continue;

      const familyKey = r.kind === "soul_core" ? r.id : normalizeRuneFamily(r.name);
      const rank = Object.hasOwn(RUNE_TIER_RANK, r.tier) ? RUNE_TIER_RANK[r.tier] : 0;
      const prev = bestByFamily.get(familyKey);
      if (!prev || rank > prev.rank) {
        bestByFamily.set(familyKey, { rune: r, slotEntry, matchedKey, rank });
      }
    }

    const candidates = [...bestByFamily.values()];
    if (!candidates.length) {
      return { socketable: true, evaluatedCount: 0, topRunes: [] };
    }

    // Prepare clean un-runed item baseline so local runes compute accurately
    const hasKnownBase = Boolean(baseName && ctx.bases && ctx.bases[baseName]);
    const baseItemForRunes = stripPrecomputedHeadersAndRunes(targetItemText, hasKnownBase);
    const evalOpts = {
      useRefGear: false,
      playstyle: currentBaseRot.playstyle,
    };
    const nextGearBase = { ...(build.gear || {}), [gearSlot]: baseItemForRunes };
    const runeBaseRot = ctx.BE.evaluateRotation({ ...build, gear: nextGearBase }, evalOpts);
    const baseMinMaxHit = Number((runeBaseRot.defences && runeBaseRot.defences.maxHit && runeBaseRot.defences.maxHit.min) || 1000);

    const scored = [];
    for (const c of candidates) {
      const runeLines = c.slotEntry.stats.map((s) => `{enchant}{rune}${s}`);
      const itemWithRune = `${baseItemForRunes}\nSockets: S\n${runeLines.join("\n")}`;
      const swapRes = ctx.engine.evaluateItemSwap(build, gearSlot, itemWithRune, {
        _baseRot: runeBaseRot,
        useRefGear: false,
        _skipAilmentDetails: true, _screening: true, _candidate: ctx.passives,
      });
      const minMaxHitDelta = Number((swapRes.maxHitDelta && swapRes.maxHitDelta.min) || 0);
      const sc = scoreDelta(swapRes, baseMinMaxHit, metric, 0);

      scored.push({
        id: c.rune.id,
        name: c.rune.name,
        kind: c.rune.kind,
        tier: c.rune.tier,
        reqLevel: Number(c.rune.reqLevel || 0),
        slotKey: c.matchedKey,
        local: Boolean(c.slotEntry.local),
        stats: c.slotEntry.stats.slice(),
        dpsDelta: swapRes.dpsDelta,
        dpsPct: swapRes.dpsPct,
        ehpDelta: swapRes.ehpDelta,
        ehpPct: swapRes.ehpPct,
        minMaxHitDelta,
        score: sc,
      });
    }

    scored.sort(
      (a, b) =>
        b.score - a.score ||
        b.dpsPct - a.dpsPct ||
        b.ehpPct - a.ehpPct ||
        a.name.localeCompare(b.name),
    );

    return {
      socketable: true,
      evaluatedCount: scored.length,
      topRunes: scored.slice(0, 3),
    };
  }

  function optimizeSingleSlot(build, rawSlot, budgetProfile, metric, limit, currentBaseRot, ctx) {
    const t0 = nowMs();
    const gearSlot = normalizeGearSlot(rawSlot);
    const affixSlot = normalizeAffixSlot(rawSlot, build, ctx.bases, ctx);
    const { baseName, baseInfo } = resolveBaseForSlot(gearSlot, affixSlot, build, ctx.bases);

    const sourceType = affixSlot === "jewel" ? "jewel" : "item";
    const legalAffixes = ctx.affixes.filter(
      (a) =>
        a &&
        a.source === sourceType &&
        Array.isArray(a.slots) &&
        a.slots.includes(affixSlot) &&
        (a.affixType === "prefix" || a.affixType === "suffix") &&
        isAffixLegalForBase(a, affixSlot, baseInfo),
    );

    // Build clean blank template for this slot and pre-compute its baseline once
    const cleanTemplate = `Rarity: RARE\nTarget ${gearSlot}\n${baseName}`;
    const evalOpts = {
      useRefGear: false,
      playstyle: currentBaseRot.playstyle,
    };
    const cleanBuild = { ...build, gear: { ...(build.gear || {}), [gearSlot]: cleanTemplate } };
    const cleanBaseRot = ctx.BE.evaluateRotation(cleanBuild, evalOpts);
    const baseMinMaxHit = Number(
      (cleanBaseRot.defences && cleanBaseRot.defences.maxHit && cleanBaseRot.defences.maxHit.min) || 1000,
    );

    // Evaluate each legal candidate affix with its real budget-tiered roll
    const scoredPrefixes = [];
    const scoredSuffixes = [];

    for (const aff of legalAffixes) {
      const rolled = resolveAffixRoll(aff, budgetProfile.id, affixSlot);
      if (!rolled || !rolled.stats.length) continue;

      const candidateText = `${cleanTemplate}\n${rolled.stats.join("\n")}`;
      const swapRes = ctx.engine.evaluateItemSwap(build, gearSlot, candidateText, {
        _baseRot: cleanBaseRot,
        useRefGear: false,
        _skipAilmentDetails: true, _screening: true, _candidate: ctx.passives,
      });

      // Small practical tie-breaker for Movement Speed on Boots in combined mode
      const isBootsMs =
        metric === "combined" &&
        affixSlot === "boots" &&
        /movement speed/i.test(aff.statTemplate || "");
      const sc = scoreDelta(swapRes, baseMinMaxHit, metric, isBootsMs ? 12 : 0);

      const entry = {
        id: aff.id,
        name: aff.name,
        group: aff.group,
        affixType: aff.affixType,
        tier: rolled.tier,
        ilvl: rolled.ilvl,
        affixName: rolled.affixName,
        stats: rolled.stats,
        rollValues: rolled.rollValues,
        primaryValue: rolled.primaryValue,
        dpsDelta: swapRes.dpsDelta,
        dpsPct: swapRes.dpsPct,
        ehpDelta: swapRes.ehpDelta,
        ehpPct: swapRes.ehpPct,
        minMaxHitDelta: Number((swapRes.maxHitDelta && swapRes.maxHitDelta.min) || 0),
        lifeDelta: swapRes.lifeDelta,
        resistDeltas: swapRes.resistDeltas,
        score: sc,
      };

      if (aff.affixType === "prefix") scoredPrefixes.push(entry);
      else scoredSuffixes.push(entry);
    }

    const cmp = (a, b) =>
      b.score - a.score ||
      b.dpsPct - a.dpsPct ||
      b.ehpPct - a.ehpPct ||
      a.tier - b.tier ||
      a.name.localeCompare(b.name);

    scoredPrefixes.sort(cmp);
    scoredSuffixes.sort(cmp);

    // Deduplicate by affix group (PoE 2 never allows two mods from the same group)
    const dedupeByGroup = (list) => {
      const seen = new Set();
      const out = [];
      for (const item of list) {
        const g = item.group || item.id;
        if (seen.has(g)) continue;
        seen.add(g);
        out.push(item);
      }
      return out;
    };

    const uniquePrefixes = dedupeByGroup(scoredPrefixes);
    const uniqueSuffixes = dedupeByGroup(scoredSuffixes);

    // Choose optimal legal (pCount <= maxPerSide, sCount <= maxPerSide, pCount + sCount === targetModCount) split
    // Jewels in PoE 2 cap at 2 prefixes + 2 suffixes (4 mods max); other rares cap at 3 prefixes + 3 suffixes (6 mods max).
    const maxPerSide = affixSlot === "jewel" ? 2 : 3;
    const targetModCount =
      affixSlot === "jewel" ? Math.min(budgetProfile.modCount, 4) : budgetProfile.modCount;
    let bestSplit = null;
    for (let p = 0; p <= Math.min(maxPerSide, uniquePrefixes.length); p++) {
      const s = targetModCount - p;
      if (s < 0 || s > maxPerSide || s > uniqueSuffixes.length) continue;
      const pSlice = uniquePrefixes.slice(0, p);
      const sSlice = uniqueSuffixes.slice(0, s);
      const sumScore =
        pSlice.reduce((acc, x) => acc + x.score, 0) +
        sSlice.reduce((acc, x) => acc + x.score, 0);
      if (!bestSplit || sumScore > bestSplit.sumScore) {
        bestSplit = { prefixes: pSlice, suffixes: sSlice, sumScore };
      }
    }

    // Fallback if total distinct legal groups < targetModCount
    if (!bestSplit) {
      const pSlice = uniquePrefixes.slice(0, Math.min(maxPerSide, uniquePrefixes.length));
      const sSlice = uniqueSuffixes.slice(0, Math.min(maxPerSide, uniqueSuffixes.length));
      bestSplit = { prefixes: pSlice, suffixes: sSlice, sumScore: 0 };
    }

    const cardPrefixes = bestSplit.prefixes;
    const cardSuffixes = bestSplit.suffixes;
    const cardMods = [...cardPrefixes, ...cardSuffixes];
    const modLines = cardMods.flatMap((m) => m.stats);
    const shoppingCardText = `${cleanTemplate}\n${modLines.join("\n")}`;

    // Simulate the full synthesized Target Rare against the CURRENT equipped item!
    const upgradeSwap = ctx.engine.evaluateItemSwap(build, gearSlot, shoppingCardText, {
      _baseRot: currentBaseRot,
      useRefGear: false,
    });

    // Rank top 3 legal Runes / Soul Cores on the current item (or target rare if slot is empty)
    const currentItemText = build && build.gear && build.gear[gearSlot];
    const runeTargetText = currentItemText || shoppingCardText;
    const runeResult = rankRunesForSlot(
      build,
      gearSlot,
      baseName,
      baseInfo,
      runeTargetText,
      currentBaseRot,
      budgetProfile,
      metric,
      ctx,
    );

    const currentName = currentItemText ? parseItemDisplayName(currentItemText) : null;

    return {
      slot: affixSlot,
      gearSlot,
      baseName,
      currentItem: currentName,
      budget: budgetProfile.id,
      metric,
      evaluatedAffixes: scoredPrefixes.length + scoredSuffixes.length,
      evaluatedRunes: runeResult.evaluatedCount,
      shoppingCard: {
        title: `${budgetProfile.label} Target ${baseName}`,
        baseName,
        budget: budgetProfile.id,
        prefixCount: cardPrefixes.length,
        suffixCount: cardSuffixes.length,
        totalMods: cardMods.length,
        prefixes: cardPrefixes.map((m) => ({
          id: m.id,
          group: m.group,
          tier: m.tier,
          ilvl: m.ilvl,
          stats: m.stats,
          rollValues: m.rollValues,
          primaryValue: m.primaryValue,
          dpsPct: m.dpsPct,
          ehpPct: m.ehpPct,
          minMaxHitDelta: m.minMaxHitDelta,
        })),
        suffixes: cardSuffixes.map((m) => ({
          id: m.id,
          group: m.group,
          tier: m.tier,
          ilvl: m.ilvl,
          stats: m.stats,
          rollValues: m.rollValues,
          primaryValue: m.primaryValue,
          dpsPct: m.dpsPct,
          ehpPct: m.ehpPct,
          minMaxHitDelta: m.minMaxHitDelta,
        })),
        modLines,
        itemText: shoppingCardText,
        upgradeVsCurrent: {
          dpsDelta: upgradeSwap.dpsDelta,
          dpsPct: upgradeSwap.dpsPct,
          ehpDelta: upgradeSwap.ehpDelta,
          ehpPct: upgradeSwap.ehpPct,
          minMaxHitDelta: Number((upgradeSwap.maxHitDelta && upgradeSwap.maxHitDelta.min) || 0),
          maxHitDelta: upgradeSwap.maxHitDelta,
          lifeDelta: upgradeSwap.lifeDelta,
          esDelta: upgradeSwap.esDelta,
          armourDelta: upgradeSwap.armourDelta,
          evasionDelta: upgradeSwap.evasionDelta,
          resistDeltas: upgradeSwap.resistDeltas,
        },
      },
      topPrefixes: uniquePrefixes.slice(0, limit),
      topSuffixes: uniqueSuffixes.slice(0, limit),
      socketable: runeResult.socketable,
      topRunes: runeResult.topRunes,
      computedMs: r2(nowMs() - t0),
    };
  }

  // Pick weakest equipped/key slots when caller omits opts.slot
  function selectWeakestSlots(build, maxSlots) {
    const priorityOrder = ["Ring I", "Belt", "Amulet", "Boots", "Body armour", "Gloves", "Helmet", "Weapon I", "Ring II", "Offhand I"];
    const gear = (build && build.gear) || {};
    const scored = [];
    for (let i = 0; i < priorityOrder.length; i++) {
      const gs = priorityOrder[i];
      const raw = gear[gs];
      if (!raw) {
        // Empty gear slot is high priority to fill
        scored.push({ gearSlot: gs, weakness: 100 - i });
        continue;
      }
      // Prefer replacing low-ilvl Rares/Magics over build-defining Uniques
      const isUnique = /Rarity:\s*UNIQUE/i.test(raw);
      const ilvlM = raw.match(/Item Level:\s*(\d+)/i);
      const ilvl = ilvlM ? Number(ilvlM[1]) : 60;
      const lineCount = raw.split(/\r?\n/).length;
      const weakness = (isUnique ? 10 : 60) + Math.max(0, 80 - ilvl) * 0.5 + (lineCount < 10 ? 15 : 0);
      scored.push({ gearSlot: gs, weakness });
    }
    scored.sort((a, b) => b.weakness - a.weakness);
    return scored.slice(0, maxSlots).map((s) => s.gearSlot);
  }

  // =========================================================================
  // Public API 2: AtlasPlayability.findRareTargets(build, data, opts)
  // =========================================================================
  function findRareTargets(build, data, opts = {}) {
    const t0 = nowMs();
    const safeBuild = build && typeof build === "object" ? build : {};
    const ctx = resolveContext(data, opts);
    if (!ctx.BE || !ctx.engine) {
      throw new Error("AtlasPlayability.findRareTargets requires AtlasEngine & BuildEval.");
    }

    const rawBudget = typeof opts.budget === "string" ? opts.budget.trim().toLowerCase() : "";
    const budgetId = Object.hasOwn(BUDGET_PROFILES, rawBudget) ? rawBudget : "mid";
    const budgetProfile = BUDGET_PROFILES[budgetId];
    const metric =
      opts.metric === "dps" || opts.metric === "ehp" || opts.metric === "max_hit"
        ? opts.metric
        : "combined";
    const limit = clamp(Math.round(Number(opts.limit) || 6), 1, 20);

    const evalOpts = {
      ...opts,
      useRefGear:
        opts.useRefGear != null
          ? opts.useRefGear
          : Object.keys((safeBuild && safeBuild.gear) || {}).length === 0,
    };
    const currentBaseRot = opts._baseRot || ctx.BE.evaluateRotation(safeBuild, evalOpts);

    const targetSlots = opts.slot
      ? [opts.slot]
      : selectWeakestSlots(safeBuild, Math.min(limit, 3));

    // Cache the ordered passive prefix within this scan only. Every
    // affix and rune still parses its own gear and recalculates the rotation.
    ctx.passives = { shared: new Set(safeBuild.ids), parsed: new Map() };
    const results = targetSlots.map((s) =>
      optimizeSingleSlot(safeBuild, s, budgetProfile, metric, limit, currentBaseRot, ctx),
    );

    const totalMs = r2(nowMs() - t0);
    if (opts.slot) {
      return {
        ...results[0],
        slots: results,
        totalComputedMs: totalMs,
      };
    }

    // Sort multi-slot results by combined upgrade impact
    results.sort((a, b) => {
      const ua = a.shoppingCard.upgradeVsCurrent;
      const ub = b.shoppingCard.upgradeVsCurrent;
      const sa = ua.dpsPct + ua.ehpPct * 0.55;
      const sb = ub.dpsPct + ub.ehpPct * 0.55;
      return sb - sa;
    });

    return {
      budget: budgetId,
      metric,
      slots: results,
      computedMs: totalMs,
    };
  }

  return {
    evaluatePlayability,
    findRareTargets,
    auditMana, upfrontLifeCost,
    auditSpirit, resourceBudget,
    inferLegalGemLevel,
    auditRequirements,
    auditSurvivability,
    auditFeel,
    auditMissingLinks,
    normalizeAffixSlot,
    normalizeRuneSlotKeys,
    resolveAffixRoll,
    BUDGET_PROFILES,
  };
});
