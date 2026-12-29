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

  const SLOT_TO_GEAR_SLOT = Object.assign(Object.create(null), {
    weapon: "Weapon I",
    "weapon 1": "Weapon I",
    "weapon i": "Weapon I",
    mainhand: "Weapon I",
    one_hand_weapon: "Weapon I",
    two_hand_weapon: "Weapon I",
    talisman: "Weapon I",
    bow: "Weapon I",
    crossbow: "Weapon I",
    staff: "Weapon I",
    wand: "Weapon I",
    sceptre: "Weapon I",
    offhand: "Offhand I",
    "weapon 2": "Offhand I",
    "offhand i": "Offhand I",
    shield: "Offhand I",
    focus: "Offhand I",
    quiver: "Offhand I",
    weapon2: "Weapon II",
    "weapon ii": "Weapon II",
    offhand2: "Offhand II",
    "offhand ii": "Offhand II",
    helm: "Helmet",
    helmet: "Helmet",
    body: "Body armour",
    bodyarmour: "Body armour",
    body_armour: "Body armour",
    "body armour": "Body armour",
    "body armor": "Body armour",
    gloves: "Gloves",
    boots: "Boots",
    amulet: "Amulet",
    ring: "Ring I",
    "ring 1": "Ring I",
    "ring i": "Ring I",
    ring2: "Ring II",
    "ring 2": "Ring II",
    "ring ii": "Ring II",
    belt: "Belt",
    jewel: "Jewel I",
    "jewel 1": "Jewel I",
    "jewel i": "Jewel I",
  });

  const CANONICAL_GEAR_SLOTS = new Set([
    "Weapon I",
    "Offhand I",
    "Weapon II",
    "Offhand II",
    "Helmet",
    "Body armour",
    "Gloves",
    "Boots",
    "Amulet",
    "Ring I",
    "Ring II",
    "Belt",
    "Jewel I",
  ]);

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
    if (Object.hasOwn(SLOT_TO_GEAR_SLOT, low)) return SLOT_TO_GEAR_SLOT[low];
    if (CANONICAL_GEAR_SLOTS.has(trimmed)) return trimmed;
    return "Ring I";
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
      const activeIdx = Math.max(0, BE?.triggerIndex?.(grp) ?? 0);
      const enabled = det?.enabled !== false && det?.gems?.[activeIdx]?.enabled !== false;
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

  // Extra gear and support effects for Mana regen, leech and Mana on kill.
  function collectExtraManaMods(build, rot, groups) {
    const out = {
      flatManaRegen: 0,
      physAttackManaLeechPct: 0,
      allAttackManaLeechPct: 0,
      manaOnKill: 0,
      clarityRegenPct: 0,
    };

    const lines = [];
    const gear = (build && build.gear) || {};
    for (const [slot, raw] of Object.entries(gear)) {
      if (!raw || typeof raw !== "string") continue;
      if (/^(Weapon II|Offhand II|Flask|Charm)/i.test(slot)) continue;
      for (const line of raw.split(/\r?\n/)) {
        if (!/mana/i.test(line)) continue;
        const clean = line
          .replace(/\{[^}]*\}/g, "")
          .replace(/\(\s*([0-9.]+)\s*[-–]\s*([0-9.]+)\s*\)/g, (_, a, b) => String((+a + +b) / 2))
          .trim();
        if (clean) lines.push(clean);
      }
    }

    const unmodeled = (rot && rot.unmodeled) || (rot && rot.agg && rot.agg.unmodeled) || [];
    for (const u of unmodeled) {
      if (u?.text && /mana/i.test(u.text)) lines.push(String(u.text));
    }

    const seen = new Set();
    for (const line of lines) {
      const low = line.toLowerCase();
      // Avoid double counting identical lines from gear + unmodeled
      const dedupeKey = low;
      let m;

      if ((m = low.match(/^regenerate\s+([0-9.]+)\s+mana\s+per\s+second/))) {
        if (!seen.has("flat:" + dedupeKey)) {
          out.flatManaRegen += Number(m[1]) || 0;
          seen.add("flat:" + dedupeKey);
        }
      } else if (
        (m = low.match(/leech(?:es)?\s+([0-9.]+)%\s+of\s+physical\s+(?:attack\s+)?damage\s+as\s+mana/)) ||
        (m = low.match(/([0-9.]+)%\s+of\s+physical\s+(?:attack\s+)?damage\s+leeched\s+as\s+mana/))
      ) {
        if (!seen.has("pleech:" + dedupeKey)) {
          out.physAttackManaLeechPct += Number(m[1]) || 0;
          seen.add("pleech:" + dedupeKey);
        }
      } else if (
        (m = low.match(/leech(?:es)?\s+([0-9.]+)%\s+of\s+(?:attack\s+|elemental\s+)?damage\s+as\s+mana/)) ||
        (m = low.match(/([0-9.]+)%\s+of\s+(?:attack\s+|elemental\s+)?damage\s+leeched\s+as\s+mana/))
      ) {
        if (!seen.has("aleech:" + dedupeKey)) {
          out.allAttackManaLeechPct += Number(m[1]) || 0;
          seen.add("aleech:" + dedupeKey);
        }
      } else if ((m = low.match(/gain\s+([0-9.]+)\s+mana\s+per\s+enemy\s+killed/))) {
        if (!seen.has("mok:" + dedupeKey)) {
          out.manaOnKill += Number(m[1]) || 0;
          seen.add("mok:" + dedupeKey);
        }
      }
    }

    // Check Clarity I / II persistent support in enabled skill groups
    let clarityPct = 0;
    for (const grp of groups) {
      if (!grp.enabled || grp.isSwap) continue;
      for (const s of grp.supports) {
        if (/^clarity\s+ii$/i.test(s)) clarityPct = Math.max(clarityPct, 50);
        else if (/^clarity(?:\s+i)?$/i.test(s)) clarityPct = Math.max(clarityPct, 30);
      }
    }
    out.clarityRegenPct = clarityPct;
    return out;
  }

  // =========================================================================
  // Pillar 1: Mana Sustain Audit
  // =========================================================================
  function auditMana(build, rot, ctx, opts = {}) {
    const gemIndex = getGemIndex(ctx.gemCurves);
    const defs = (rot && rot.defences) || {};
    const aggUtil = (rot && rot.agg && rot.agg.utility) || {};
    const breakdown = Array.isArray(rot && rot.breakdown) ? rot.breakdown : [];
    const cache = opts.loopCache || {};
    const groups = cache.groups ||= getBuildSkillGroups(build, ctx?.BE);
    // Direct cost modifiers live in utility, so a cached socket/gear scan
    // cannot retain the baseline's Mana cost when testing another path.
    const extraMods = cache.extraMods ||= collectExtraManaMods(build, rot, groups);

    const maxMana = Math.max(0, Number(defs.totalMana ?? defs.mana ?? 0) || 0);
    const costEfficiencyPct = Number(aggUtil.manaCostEfficiency || 0);
    const netDirectCostMult = Math.max(
      0.1,
      1 + (aggUtil.manaCostPct || 0) / 100,
    );
    const efficiencyDivisor = Math.max(0.25, 1 + costEfficiencyPct / 100);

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
        (ev && ev.profile && Array.isArray(ev.profile.supports) && ev.profile.supports) ||
        (grp && grp.supports) ||
        [];

      let supportMult = 1;
      const supportCostMults = [];
      let hasInspiration = false;
      let paysLife = false;
      for (const sName of supports) {
        const sg = lookupSupportGem(sName, gemIndex);
        if (sg?.statLines?.some(l => l.stat === "base_skill_cost_life_instead_of_mana_%" && l.value >= 100)) paysLife = true;
        let multPct = sg && Number.isFinite(Number(sg.costMultiplier)) ? Number(sg.costMultiplier) : 100;
        // Handle Inspiration support's reduced cost stat line if present
        if (/^inspiration/i.test(sName)) {
          hasInspiration = true;
          const costLine = sg && Array.isArray(sg.statLines)
            ? sg.statLines.find((sl) => /cost_efficiency|mana_cost/i.test(sl.stat || ""))
            : null;
          if (costLine && Number.isFinite(Number(costLine.value)) && multPct === 100) {
            // Inspiration in PoE 2 grants Cost Efficiency or reduced cost
            multPct = Math.max(50, 100 - Math.abs(Number(costLine.value)));
          }
        }
        supportMult *= multPct / 100;
        supportCostMults.push({ name: sName, costMultiplier: multPct });
      }

      const rawHitsPerSec = Number(ev && ev.hitsPerSec) || 1;
      const gemCooldown =
        (gem && interpolateGemLevelField(gem, gemLevel, "cooldown", false)) ||
        (gem && Number(gem.cooldown)) ||
        0;
      const cdrMult = 1 + Math.max(0, Number(aggUtil.cooldownRecovery || 0)) / 100;
      const effCooldown = gemCooldown > 0 ? gemCooldown / cdrMult : 0;
      const usesPerSec = effCooldown > 0 ? Math.min(rawHitsPerSec, 1 / effCooldown) : rawHitsPerSec;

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
      } else {
        // Graceful fallback for custom/unlisted active skill
        const isSpell = Boolean(ev && ev.profile && ev.profile.isSpell);
        baseManaCost = isSpell ? 8 + gemLevel * 2.2 : 6 + gemLevel * 1.5;
        estimatedBaseCost = true;
      }

      let costPerUse = 0;
      let costPerSec = 0;
      if (!paysLife && isChanneledPerMin) {
        costPerSec = (baseManaCost * supportMult * netDirectCostMult) / efficiencyDivisor;
        costPerUse = usesPerSec > 0 ? costPerSec / usesPerSec : costPerSec;
      } else if (!paysLife) {
        const rawCost = (baseManaCost * supportMult * netDirectCostMult) / efficiencyDivisor;
        costPerUse = baseManaCost > 0 ? Math.max(1, Math.round(rawCost)) : 0;
        costPerSec = costPerUse * usesPerSec;
      }

      return {
        skill: skillName,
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
        weight: entry && Number.isFinite(Number(entry.weight)) ? Number(entry.weight) : 100,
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
    const triggerCosts = (opts.triggerEntries || []).map((entry) =>
      entry.free ? 0 : computeSkillMana(entry, { levelOverride: entry.eval.gemLevel }).costPerUse);
    const triggerCostPerSec = (rot?.triggerLoops || []).reduce((sum, loop) => sum + loop.manaCostPerSec, 0);
    const costPerSec = primaryCostPerSec + triggerCostPerSec;

    // Total mana regeneration per second (PoE 2 base = 4% max mana / sec)
    const incManaRegenPct =
      Number(aggUtil.manaRegenRate || 0) + Number(extraMods.clarityRegenPct || 0);
    const baseManaRegen = maxMana * 0.04;
    const regenPerSec = r2(
      (baseManaRegen + extraMods.flatManaRegen) * Math.max(0, 1 + incManaRegenPct / 100),
    );

    // Mana leech estimate for attack skills (conservative PoE 2 boss leech resistance factor 0.35, capped at 20% maxMana/s)
    let leechPerSec = 0;
    if (primary.isAttack && primary.hitDps > 0) {
      const incLeechMult = 1 + Math.max(0, Number(aggUtil.manaLeech || 0)) / 100;
      const physDps = primary.hitDps * clamp(primary.physShare / 100, 0, 1);
      const rawPhysLeech = physDps * (extraMods.physAttackManaLeechPct / 100);
      const rawAllLeech = primary.hitDps * (extraMods.allAttackManaLeechPct / 100);
      const rawTotal = (rawPhysLeech + rawAllLeech) * incLeechMult * 0.35;
      leechPerSec = r2(Math.min(maxMana * 0.2, rawTotal));
    }

    const netManaPerSec = r2(regenPerSec + leechPerSec - costPerSec);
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
      if (extraMods.clarityRegenPct < 30) {
        fixes.push("Link Clarity I (10 Spirit, +30% Mana Regen) or Clarity II (20 Spirit, +50%) to a persistent buff");
      }
      if (primary.isAttack && primary.physShare >= 25 && extraMods.physAttackManaLeechPct === 0) {
        fixes.push("Add a Physical Attack Damage Leeched as Mana suffix on Ring, Gloves, or Weapon");
      }
      if (primary.costMultiplier >= 1.35 && !primary.hasInspiration) {
        fixes.push("Swap a high-cost-multiplier support for Inspiration or invest in Mana Cost Efficiency");
      }
      if (incManaRegenPct < 50) {
        fixes.push("Roll +% increased Mana Regeneration Rate on Rings/Amulet or allocate mana regen passives");
      }
      if (extraMods.manaOnKill > 0) {
        fixes.push(
          `Mapping is aided by +${extraMods.manaOnKill} Mana on Kill, but bring an upgraded Mana Flask for bosses`,
        );
      } else {
        fixes.push("Keep an upgraded Mana Flask for sustained single-target boss windows");
      }
    }

    return {
      triggerCosts, primaryCostPerSec, triggerCostPerSec,
      skill: primary.skill,
      gemLevel: primary.gemLevel,
      maxMana: Math.round(maxMana),
      costPerUse: primary.costPerUse,
      usesPerSec: primary.usesPerSec,
      costMultiplier: primary.costMultiplier,
      costEfficiencyPct: r1(costEfficiencyPct),
      costPerSec,
      regenPerSec,
      leechPerSec,
      manaOnKill: Math.round(extraMods.manaOnKill),
      netManaPerSec,
      timeToOomSec,
      sustainable,
      verdict,
      estimatedBaseCost: primary.estimatedBaseCost,
      mappingNote:
        extraMods.manaOnKill > 0
          ? `+${Math.round(extraMods.manaOnKill)} Mana on Kill helps clear packs (not counted toward boss sustain)`
          : null,
      rotationSkills: rotationSkills.map((rs) => ({
        skill: rs.skill,
        gemLevel: rs.gemLevel,
        costPerUse: rs.costPerUse,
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
  function extractSpiritResEfficiency(agg) {
    let heraldResEff = 0;
    let generalResEff = 0;
    const rawGrouped = (agg && agg.rawGrouped) || null;
    if (rawGrouped && typeof rawGrouped === "object") {
      for (const bucket of Object.values(rawGrouped)) {
        if (!Array.isArray(bucket)) continue;
        for (const item of bucket) {
          const low = String(item && item.text ? item.text : item || "").toLowerCase();
          let m;
          if ((m = low.match(/([0-9.]+)%\s+increased\s+reservation\s+efficiency\s+of\s+herald\s+skills/))) {
            heraldResEff += Number(m[1]) || 0;
          } else if ((m = low.match(/^([0-9.]+)%\s+increased\s+(?:spirit\s+)?reservation\s+efficiency(?:\s+of\s+non-minion\s+skills)?$/))) {
            generalResEff += Number(m[1]) || 0;
          }
        }
      }
    }
    return { heraldResEff, generalResEff, metaResEff: agg?.utility?.metaReservationEfficiency || 0 };
  }

  function auditSpirit(build, rot, ctx, cache = {}) {
    const gemIndex = getGemIndex(ctx.gemCurves);
    const defs = (rot && rot.defences) || {};
    const defsI = (rot && rot.set1 && rot.set1.defences) || defs;
    const defsII = (rot && rot.set2 && rot.set2.defences) || defsI;
    const totalSpiritI = Math.max(0, Math.round(Number(defsI.totalSpirit ?? defsI.spirit ?? 100)));
    const totalSpiritII = Math.max(0, Math.round(Number(defsII.totalSpirit ?? defsII.spirit ?? totalSpiritI)));
    const effI = extractSpiritResEfficiency((rot && rot.set1 && rot.set1.agg) || (rot && rot.agg));
    const effII = extractSpiritResEfficiency((rot && rot.set2 && rot.set2.agg) || (rot && rot.agg));
    const groups = cache.groups ||= getBuildSkillGroups(build, ctx.BE);

    const breakdownI = [];
    const breakdownII = [];
    const seenKeysI = new Set();
    const seenKeysII = new Set();
    let hasExclusiveSet1 = false;
    let hasExclusiveSet2 = false;

    for (const grp of groups) {
      if (!grp.enabled) continue;
      if (!grp.activeName) continue;
      // Legacy swap-slot item duplicates without explicit weaponSet are handled on Set II only
      const ws = ctx.BE.resolveSkillWeaponSet(build, grp.idx, grp.activeName);

      const activeGem = lookupActiveGem(grp.activeName, gemIndex) ||
        (/^cast on (freeze|shock|ignite)$/i.test(grp.activeName) ? lookupActiveGem("Cast on Elemental Ailment", gemIndex) :
          /^cast on crit$/i.test(grp.activeName) ? lookupActiveGem("Cast on Critical", gemIndex) : null);
      const gemLevel = getGroupGemLevel(grp, build, ctx.BE, null, activeGem);

      let baseSpirit = 0;
      if (activeGem) {
        const levelSpirit = interpolateGemLevelField(activeGem, gemLevel, "spiritCost", false);
        baseSpirit =
          levelSpirit != null
            ? Math.round(levelSpirit)
            : Math.round(Number(activeGem.spiritCost || 0));

        // Special case: Blasphemy reserves 60 Spirit per socketed Curse gem
        if (
          baseSpirit === 0 &&
          activeGem.constantStats &&
          activeGem.constantStats.blasphemy_base_spirit_reservation_per_socketed_curse
        ) {
          const perCurse = Number(
            activeGem.constantStats.blasphemy_base_spirit_reservation_per_socketed_curse,
          );
          let curseCount = 0;
          for (const sName of grp.supports) {
            const cg = lookupActiveGem(sName, gemIndex);
            if (cg && Array.isArray(cg.tags) && cg.tags.includes("Curse")) curseCount++;
          }
          baseSpirit = perCurse * Math.max(1, curseCount);
        }
      }

      // Sum linked persistent support Spirit costs & reservation multipliers
      let supportSpirit = 0;
      let resMultDeltaPct = 0;
      const supportDetails = [];
      for (const sName of grp.supports) {
        const sg = lookupSupportGem(sName, gemIndex);
        if (!sg) continue;
        const sSpirit = Math.round(Number(sg.spiritCost || 0));
        if (sSpirit > 0) {
          supportSpirit += sSpirit;
          supportDetails.push({ name: sName, spiritCost: sSpirit });
        }
        if (Number.isFinite(Number(sg.reservationMultiplier)) && Number(sg.reservationMultiplier) !== 0) {
          resMultDeltaPct += Number(sg.reservationMultiplier);
        }
      }

      if (baseSpirit <= 0 && supportSpirit <= 0) continue;

      const isHerald =
        /^herald\s+of\s+/i.test(grp.activeName) ||
        Boolean(activeGem && Array.isArray(activeGem.tags) && activeGem.tags.includes("Herald"));
      const dedupeKey = grp.activeName.toLowerCase() + "|" + grp.supports.join(",").toLowerCase();

      const pushToSet = (targetArr, seenSet, effObj, setTag) => {
        if (seenSet.has(dedupeKey) && grp.source) return;
        seenSet.add(dedupeKey);
        const quality = /^cast on /i.test(grp.activeName) ? Number(grp.gems?.[0]?.quality) || 0 : 0;
        const qualityEff = activeGem?.qualityStats?.find(s => s.stat === "base_reservation_efficiency_+%")?.perQuality || 0;
        const effPct = effObj.generalResEff + (isHerald ? effObj.heraldResEff : 0) +
          (activeGem?.skillTypes?.includes("Meta") ? effObj.metaResEff : 0) + quality * qualityEff;
        const effBase =
          baseSpirit > 0
            ? Math.round((baseSpirit * (1 + resMultDeltaPct / 100)) / (1 + effPct / 100))
            : 0;
        const total = Math.max(0, effBase + supportSpirit);
        targetArr.push({
          skill: grp.activeName,
          weaponSet: ws,
          set: setTag,
          baseSpirit: effBase,
          supportSpirit,
          supportDetails,
          total,
        });
      };

      if (ws === "set1") {
        hasExclusiveSet1 = true;
        pushToSet(breakdownI, seenKeysI, effI, "I");
      } else if (ws === "set2") {
        hasExclusiveSet2 = true;
        pushToSet(breakdownII, seenKeysII, effII, "II");
      } else {
        pushToSet(breakdownI, seenKeysI, effI, "I");
        pushToSet(breakdownII, seenKeysII, effII, "II");
      }
    }

    const reservedI = breakdownI.reduce((sum, item) => sum + item.total, 0);
    const freeI = totalSpiritI - reservedI;
    const overI = reservedI > totalSpiritI;

    const reservedII = breakdownII.reduce((sum, item) => sum + item.total, 0);
    const freeII = totalSpiritII - reservedII;
    const overII = reservedII > totalSpiritII;

    const setIInfo = {
      totalSpirit: totalSpiritI,
      reservedSpirit: reservedI,
      freeSpirit: freeI,
      overBudget: overI,
      verdict: overI ? "over_budget" : reservedI > 0 && freeI < 15 ? "tight" : "ok",
      breakdown: breakdownI,
    };
    const setIIInfo = {
      totalSpirit: totalSpiritII,
      reservedSpirit: reservedII,
      freeSpirit: freeII,
      overBudget: overII,
      verdict: overII ? "over_budget" : reservedII > 0 && freeII < 15 ? "tight" : "ok",
      breakdown: breakdownII,
    };

    const hasDualContext = Boolean(rot && rot.dualWeaponSets);
    const isSplit = Boolean(
      (hasExclusiveSet1 && hasExclusiveSet2) ||
        ((hasExclusiveSet1 || hasExclusiveSet2) && reservedI > 0 && reservedII > 0) ||
        (hasDualContext && totalSpiritI !== totalSpiritII && (reservedI > 0 || reservedII > 0)),
    );

    const dominantSet = (rot && (rot.receipt?.defenceSetUsed || rot.primarySet)) === "II" ? "II" : "I";
    const onlySet2Reserves = !isSplit && reservedI === 0 && reservedII > 0 && hasExclusiveSet2;
    const primaryInfo = isSplit
      ? overII && !overI
        ? setIIInfo
        : overI && !overII
          ? setIInfo
          : dominantSet === "II"
            ? setIIInfo
            : setIInfo
      : onlySet2Reserves
        ? setIIInfo
        : dominantSet === "II" && hasDualContext
          ? setIIInfo
          : setIInfo;

    const overBudget = isSplit ? overI || overII : primaryInfo.overBudget;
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

  function extractItemRequirements(rawText, bases, hasGiantsBlood) {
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
      // Local reduced attribute requirements mod on the item
      else if ((m = line.match(/([0-9.]+)%\s+reduced\s+Attribute\s+Requirements/i))) {
        reducedAttrReqPct += Number(m[1]) || 0;
      }
    }

    if (baseInfo) {
      const redMult = Math.max(0, 1 - reducedAttrReqPct / 100);
      const gbMult =
        hasGiantsBlood && MARTIAL_WEAPON_CLASSES.has(baseInfo.itemClass) ? 3 : 1;
      req.level = Math.max(req.level, Number(baseInfo.reqLevel || 0));
      req.str = Math.max(req.str, Math.round(Number(baseInfo.reqStr || 0) * redMult * gbMult));
      req.dex = Math.max(req.dex, Math.round(Number(baseInfo.reqDex || 0) * redMult * gbMult));
      req.int = Math.max(req.int, Math.round(Number(baseInfo.reqInt || 0) * redMult * gbMult));
    }

    return req;
  }

  function auditRequirements(build, rot, ctx) {
    const gemIndex = getGemIndex(ctx.gemCurves);
    const defs = (rot && rot.defences) || {};
    const hasGiantsBlood = Boolean(rot && rot.agg && rot.agg.mechanics && rot.agg.mechanics.giantsBlood);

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
      if (/^(Weapon II|Offhand II)/i.test(slot)) continue;
      const itemReq = extractItemRequirements(rawText, ctx.bases, hasGiantsBlood);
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
      if (!grp.enabled || grp.isSwap) continue;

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
          // Calibrated PoE 2 1.0 single-attribute active gem scaling (~1.75x reqLevel; matches Lv14~102, Lv20~158)
          const reqAttr = reqLevel > 1 ? Math.round(reqLevel * 1.75) : 0;
          const gemReq = {
            level: reqLevel,
            str: ag.color === "str" ? reqAttr : 0,
            dex: ag.color === "dex" ? reqAttr : 0,
            int: ag.color === "int" ? reqAttr : 0,
          };

          required.level = Math.max(required.level, gemReq.level);
          required.str = Math.max(required.str, gemReq.str);
          required.dex = Math.max(required.dex, gemReq.dex);
          required.int = Math.max(required.int, gemReq.int);

          const gDeficits = {
            str: Math.max(0, gemReq.str - stats.str),
            dex: Math.max(0, gemReq.dex - stats.dex),
            int: Math.max(0, gemReq.int - stats.int),
            level: Math.max(0, gemReq.level - stats.level),
          };
          if (gDeficits.str || gDeficits.dex || gDeficits.int || gDeficits.level) {
            unmetItems.push({
              slot: `Skill: ${grp.activeName} (Lv ${gemLevel})`,
              name: grp.activeName,
              kind: "active_gem",
              required: gemReq,
              deficits: gDeficits,
            });
          }
        }
      }

      // PoE 2 support gems: +5 attribute requirement per equipped support of each color
      for (const sName of grp.supports) {
        const sg = lookupSupportGem(sName, gemIndex);
        if (sg && (sg.color === "str" || sg.color === "dex" || sg.color === "int")) {
          supportColorTotals[sg.color] += 5;
        }
      }
    }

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

    const mana = auditMana(safeBuild, rot, ctx, opts);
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

    const equipped = [...new Set(["I", "II"].flatMap(set => ctx.BE.weaponKinds(safeBuild, set)))];
    const title = kind => kind[0].toUpperCase() + kind.slice(1);
    for (const group of getBuildSkillGroups(safeBuild, ctx.BE)) {
      if (!group.enabled) continue;
      const required = ctx.BE.getSkillRequiredWeapons(group.activeName);
      if (!required.length || equipped.some(kind => required.includes(kind))) continue;
      pushIssue("warning", "requirements", "incompatible_weapon",
        `${group.activeName} requires a ${required.map(title).join(" or ")} (equipped: ${equipped.map(title).join(", ") || "none"})`,
        "Equip a compatible weapon or offhand in either set.", { skillIdx: group.idx });
    }

    if (!requirements.met) {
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
        `Spirit over budget: ${spirit.reservedSpirit} reserved vs ${spirit.totalSpirit} total (${spirit.freeSpirit} free)`,
        spirit.fixes[0] || "Trim Spirit reservations or add Spirit on gear",
      );
    }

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
      mana,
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
        _skipAilmentDetails: true, _screening: true,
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
        _skipAilmentDetails: true, _screening: true,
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
    auditMana,
    auditSpirit,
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
