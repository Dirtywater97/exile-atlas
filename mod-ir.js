// Exile Atlas Unified ModIR Compiler, Unmodeled-Line Detector & Typed ContextAssumption Engine.
// Zero-DOM UMD module: works identically in Browser (window.AtlasModIR) and Node.js (require('./public/mod-ir.js')).
// Never mutates caller inputs (build, baseEval, datasets, assumptions).
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root && typeof root === "object") {
    root.AtlasModIR = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

  // =========================================================================
  // 1. Canonical PoE 2 Tag Taxonomy & Normalization
  // =========================================================================

  const CANONICAL_TAG_ALIASES = Object.assign(Object.create(null), {
    // Delivery / Skill categories
    attack: "Attack",
    attacks: "Attack",
    spell: "Spell",
    spells: "Spell",
    caster: "Spell",
    melee: "Melee",
    projectile: "Projectile",
    projectiles: "Projectile",
    aoe: "AoE",
    "ao e": "AoE",
    ao_e: "AoE",
    area: "AoE",
    "area of effect": "AoE",
    slam: "Slam",
    slams: "Slam",
    strike: "Strike",
    strikes: "Strike",
    channelling: "Channelling",
    channeling: "Channelling",
    channel: "Channelling",
    channelled: "Channelling",
    channeled: "Channelling",
    buff: "Buff",
    buffs: "Buff",
    warcry: "Warcry",
    warcries: "Warcry",
    aura: "Aura",
    auras: "Aura",
    curse: "Curse",
    curses: "Curse",
    mark: "Mark",
    marks: "Mark",
    minion: "Minion",
    minions: "Minion",
    companion: "Companion",
    companions: "Companion",
    totem: "Totem",
    totems: "Totem",
    trap: "Trap",
    traps: "Trap",
    mine: "Mine",
    mines: "Mine",
    trigger: "Trigger",
    triggered: "Trigger",
    triggerable: "Trigger",
    travel: "Travel",
    movement: "Movement",
    duration: "Duration",
    payoff: "Payoff",
    detonator: "Detonator",
    hazard: "Hazard",
    hazards: "Hazard",
    banner: "Banner",
    banners: "Banner",
    command: "Command",
    chaining: "Chaining",
    chain: "Chaining",
    chains: "Chaining",
    nova: "Nova",
    grenade: "Grenade",
    grenades: "Grenade",
    plant: "Plant",
    plants: "Plant",
    storm: "Storm",
    storms: "Storm",
    bone: "Bone",
    sustained: "Sustained",
    persistent: "Persistent",
    meta: "Meta",
    invocation: "Invocation",
    orb: "Orb",
    herald: "Herald",
    link: "Link",
    wind: "Wind",
    remnant: "Remnant",
    ammunition: "Ammunition",
    staged: "Staged",
    stages: "Staged",
    repeatable: "Repeatable",
    conditional: "Conditional",
    undead: "Undead",
    pack: "Pack",
    fragment: "Fragment",
    lineage: "Lineage",
    merging: "Merging",
    active_blocking: "Active Blocking",
    "active blocking": "Active Blocking",
    activeblock: "Active Blocking",

    // Shapeshift / Animal forms
    shapeshift: "Shapeshift",
    shapeshifted: "Shapeshift",
    shapeshifting: "Shapeshift",
    bear: "Bear",
    wolf: "Wolf",
    werewolf: "Wolf",
    wyvern: "Wyvern",

    // Damage types
    fire: "Fire",
    cold: "Cold",
    lightning: "Lightning",
    chaos: "Chaos",
    physical: "Physical",
    phys: "Physical",
    elemental: "Elemental",
    ele: "Elemental",
    "damage over time": "Damage Over Time",
    damage_over_time: "Damage Over Time",
    damageovertime: "Damage Over Time",
    dot: "Damage Over Time",
    hit: "Hit",

    // Weapon & Equipment tags
    mace: "Mace",
    maces: "Mace",
    "one hand mace": "Mace",
    "two hand mace": "Mace",
    axe: "Axe",
    axes: "Axe",
    "one hand axe": "Axe",
    "two hand axe": "Axe",
    sword: "Sword",
    swords: "Sword",
    "one hand sword": "Sword",
    "two hand sword": "Sword",
    quarterstaff: "Quarterstaff",
    quarterstaves: "Quarterstaff",
    staff: "Staff",
    staves: "Staff",
    bow: "Bow",
    bows: "Bow",
    crossbow: "Crossbow",
    crossbows: "Crossbow",
    spear: "Spear",
    spears: "Spear",
    flail: "Flail",
    flails: "Flail",
    claw: "Claw",
    claws: "Claw",
    dagger: "Dagger",
    daggers: "Dagger",
    wand: "Wand",
    wands: "Wand",
    sceptre: "Sceptre",
    sceptres: "Sceptre",
    talisman: "Talisman",
    talismans: "Talisman",
    shield: "Shield",
    shields: "Shield",
    "any shield": "Shield",
    "armoured shield": "Shield",
    shieldskill: "Shield",
    buckler: "Shield",
    focus: "Focus",
    quiver: "Quiver",
    "two handed": "Two Handed",
    "two-handed": "Two Handed",
    twohanded: "Two Handed",
    two_handed: "Two Handed",
    "two hand": "Two Handed",
    "one handed": "One Handed",
    "one-handed": "One Handed",
    onehanded: "One Handed",
    one_handed: "One Handed",
    "one hand": "One Handed",
    "dual wield": "Dual Wield",
    dualwield: "Dual Wield",
    dual_wield: "Dual Wield",
    unarmed: "Unarmed",
    weapon: "Weapon",

    // Defences / Resources / Ailments
    armour: "Armour",
    armor: "Armour",
    evasion: "Evasion",
    "energy shield": "Energy Shield",
    energy_shield: "Energy Shield",
    es: "Energy Shield",
    life: "Life",
    mana: "Mana",
    spirit: "Spirit",
    block: "Block",
    deflection: "Deflection",
    rage: "Rage",
    combo: "Combo",
    critical: "Critical",
    crit: "Critical",
    ailment: "Ailment",
    bleed: "Bleed",
    bleeding: "Bleed",
    ignite: "Ignite",
    burning: "Ignite",
    chill: "Chill",
    freeze: "Freeze",
    shock: "Shock",
    poison: "Poison",
    blind: "Blind",
    daze: "Daze",
    impale: "Impale",
    electrocute: "Electrocute",
    wither: "Wither",
    pin: "Pin",
    stun: "Stun",
    "heavy stun": "Heavy Stun",
    thorns: "Thorns",
    flask: "Flask",
    charm: "Charm",
    jewel: "Jewel",
    rune: "Rune",
    gloves: "Gloves",
    boots: "Boots",
    helmet: "Helmet",
    "body armour": "Body Armour",
    amulet: "Amulet",
    ring: "Ring",
    belt: "Belt",
  });

  const WEAPON_TAG_SET = new Set([
    "Mace",
    "Axe",
    "Sword",
    "Quarterstaff",
    "Staff",
    "Bow",
    "Crossbow",
    "Spear",
    "Flail",
    "Claw",
    "Dagger",
    "Wand",
    "Sceptre",
    "Talisman",
    "Shield",
    "Focus",
    "Quiver",
    "Two Handed",
    "One Handed",
    "Dual Wield",
    "Unarmed",
  ]);

  const DAMAGE_TYPE_SET = new Set([
    "Physical",
    "Fire",
    "Cold",
    "Lightning",
    "Chaos",
    "Elemental",
  ]);

  const SHAPESHIFT_FORM_TAGS = new Set(["Bear", "Wolf", "Wyvern"]);

  // Item class labels supplement the player's canonical slot aliases.
  const SLOT_ALIASES = Object.assign(Object.create(null), {
    helmets:"Helmet", "body armours":"Body armour", amulets:"Amulet",
    rings:"Ring I", belts:"Belt", flask:"Flask I", jewels:"Jewel",
  });

  const SKILL_TYPE_BOOLEAN_OPS = new Set(["NOT", "AND", "OR", ""]);

  const _tagDatasetCache = new WeakMap();

  function getExternalTagMap(tagsData) {
    if (!tagsData || typeof tagsData !== "object") return null;
    if (_tagDatasetCache.has(tagsData)) return _tagDatasetCache.get(tagsData);
    const list = Array.isArray(tagsData)
      ? tagsData
      : Array.isArray(tagsData.tags)
        ? tagsData.tags
        : [];
    const map = Object.create(null);
    for (const entry of list) {
      if (!entry || typeof entry !== "object") continue;
      const id = String(entry.id || "").trim().toLowerCase();
      const label = String(entry.label || "").trim();
      if (!label) continue;
      const canon = CANONICAL_TAG_ALIASES[id] || CANONICAL_TAG_ALIASES[label.toLowerCase()] || label;
      if (id && !UNSAFE_KEYS.has(id)) map[id] = canon;
      const lKey = label.toLowerCase();
      if (lKey && !UNSAFE_KEYS.has(lKey)) map[lKey] = canon;
      const compact = id.replace(/_/g, "");
      if (compact && !UNSAFE_KEYS.has(compact)) map[compact] = canon;
    }
    _tagDatasetCache.set(tagsData, map);
    return map;
  }

  function normalizeSingleTag(raw, extMap) {
    if (raw == null) return null;
    let s = String(raw).trim();
    if (!s) return null;
    if (SKILL_TYPE_BOOLEAN_OPS.has(s)) return null;
    if (/^SupportedBy/i.test(s)) return null;
    const low = s.toLowerCase().replace(/\s+/g, " ");
    const snake = low.replace(/[\s-]+/g, "_");
    const compact = low.replace(/[\s_-]+/g, "");
    if (Object.prototype.hasOwnProperty.call(CANONICAL_TAG_ALIASES, low)) {
      return CANONICAL_TAG_ALIASES[low];
    }
    if (Object.prototype.hasOwnProperty.call(CANONICAL_TAG_ALIASES, snake)) {
      return CANONICAL_TAG_ALIASES[snake];
    }
    if (Object.prototype.hasOwnProperty.call(CANONICAL_TAG_ALIASES, compact)) {
      return CANONICAL_TAG_ALIASES[compact];
    }
    if (extMap) {
      if (Object.prototype.hasOwnProperty.call(extMap, low)) return extMap[low];
      if (Object.prototype.hasOwnProperty.call(extMap, snake)) return extMap[snake];
      if (Object.prototype.hasOwnProperty.call(extMap, compact)) return extMap[compact];
    }
    // CamelCase -> Title Case fallback (e.g. "TwoHandMace" -> skip or title)
    if (s.includes("_")) {
      return s
        .split("_")
        .filter(Boolean)
        .map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase())
        .join(" ");
    }
    return s[0].toUpperCase() + s.slice(1);
  }

  function normalizeTags(rawTags, tagsData) {
    if (!rawTags) return [];
    const extMap = getExternalTagMap(tagsData);
    let list;
    if (typeof rawTags === "string") {
      list = rawTags.split(/[,|;/]+/).map((s) => s.trim());
    } else if (rawTags instanceof Set) {
      list = Array.from(rawTags);
    } else if (Array.isArray(rawTags)) {
      list = rawTags;
    } else {
      return [];
    }
    const out = [];
    const seen = new Set();
    for (const item of list) {
      const canon = normalizeSingleTag(item, extMap);
      if (canon && !seen.has(canon)) {
        seen.add(canon);
        out.push(canon);
      }
    }
    return out;
  }

  function expandWeaponTypeTags(rawType) {
    const s = String(rawType || "").trim();
    if (!s || /^none$/i.test(s)) return [];
    const low = s.toLowerCase();
    const out = [];
    if (/two[\s-]?hand/.test(low)) out.push("Two Handed");
    if (/one[\s-]?hand/.test(low)) out.push("One Handed");
    if (/quarterstaff|quarterstaves/.test(low)) {
      out.push("Quarterstaff", "Two Handed");
    } else if (/warstaff|staff|staves/.test(low)) {
      out.push("Staff", "Two Handed");
    } else if (/mace|maul|hammer|club|sledge|morningstar/.test(low)) {
      out.push("Mace");
    } else if (/greataxe|axe|hatchet|cleaver/.test(low)) {
      out.push("Axe");
      if (/greataxe/.test(low)) out.push("Two Handed");
    } else if (/greatsword|longsword|sword|blade/.test(low)) {
      out.push("Sword");
      if (/greatsword/.test(low)) out.push("Two Handed");
    } else if (/crossbow/.test(low)) {
      out.push("Crossbow", "Two Handed");
    } else if (/\bbow\b|warbow|shortbow|longbow/.test(low)) {
      out.push("Bow", "Two Handed");
    } else if (/talisman/.test(low)) {
      out.push("Talisman", "Shapeshift");
    } else if (/spear|glaive|lance/.test(low)) {
      out.push("Spear", "One Handed");
    } else if (/flail/.test(low)) {
      out.push("Flail", "One Handed");
    } else if (/claw/.test(low)) {
      out.push("Claw", "One Handed");
    } else if (/dagger/.test(low)) {
      out.push("Dagger", "One Handed");
    } else if (/wand/.test(low)) {
      out.push("Wand", "One Handed");
    } else if (/sceptre/.test(low)) {
      out.push("Sceptre", "One Handed");
    } else if (/shield|buckler|targe/.test(low)) {
      out.push("Shield");
    } else if (/focus/.test(low)) {
      out.push("Focus");
    } else if (/quiver/.test(low)) {
      out.push("Quiver");
    }
    return uniqueArr(out);
  }

  function uniqueArr(arr) {
    if (!arr || !arr.length) return [];
    const out = [];
    const seen = new Set();
    for (const v of arr) {
      if (v != null && v !== "" && !seen.has(v)) {
        seen.add(v);
        out.push(v);
      }
    }
    return out;
  }

  function round2(n) {
    return Math.round(n * 100) / 100;
  }

  function slugId(prefix, name) {
    const clean = String(name || "unknown")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_|_$/g, "");
    return prefix ? `${prefix}:${clean || "unknown"}` : clean || "unknown";
  }

  function emptyRequires() {
    return {
      skillTags: [],
      weaponTags: [],
      states: [],
      resources: [],
    };
  }

  function mergeRequires(target, src) {
    if (!src) return target;
    target.skillTags = uniqueArr([...target.skillTags, ...(src.skillTags || [])]);
    target.weaponTags = uniqueArr([...target.weaponTags, ...(src.weaponTags || [])]);
    target.states = uniqueArr([...target.states, ...(src.states || [])]);
    target.resources = uniqueArr([...target.resources, ...(src.resources || [])]);
    return target;
  }

  // =========================================================================
  // 2. Stat Line Pre-processing, Number Normalization & Scope/Condition Parsing
  // =========================================================================

  // Replace PoE roll ranges like "(120-160)" or "(-1-1)" or "(1.5-2.5)" with midpoint.
  function normalizeRollRanges(str) {
    return str.replace(/\((-?\d+(?:\.\d+)?)\s*(?:-|–|to)\s*(-?\d+(?:\.\d+)?)\)/gi, (_, a, b) => {
      const avg = (parseFloat(a) + parseFloat(b)) / 2;
      return String(Number.isInteger(avg) ? avg : round2(avg));
    });
  }

  function stripPobTags(line) {
    let s = String(line || "").trim();
    // Strip PoB bracket metadata tags like {variant:1}, {range:0.5}, {crafted}, {fractured}, {tags:...}, {rune}, {enchant}
    while (s.charCodeAt(0) === 123 && /^\{[^}]+\}\s*/.test(s)) {
      s = s.replace(/^\{[^}]+\}\s*/, "");
    }
    // Strip PoE 2 bonded rune prefix ("Bonded: +20 to maximum Life")
    if (/^Bonded:\s+/i.test(s)) {
      s = s.replace(/^Bonded:\s+/i, "");
    }
    // Strip trailing PoE 2 Ctrl+C tags like (implicit), (enchant), (rune), (fractured), (crafted), (augmented), (desecrated)
    if (s.charCodeAt(s.length - 1) === 41) {
      s = s.replace(/\s*\((?:implicit|enchant|rune|fractured|crafted|augmented|desecrated|mutated|scourge)\)\s*$/i, "");
    }
    return s.trim();
  }

  const FLAVOR_OR_META_RX = new RegExp(
    "^(?:" +
      "-{3,}" +
      "|Item Class:" +
      "|Rarity:" +
      "|Quality:" +
      "|Item Level:" +
      "|LevelReq:" +
      "|Requires(?:\\s+Level|\\s+Str|\\s+Dex|\\s+Int|:)" +
      "|Requirements:" +
      "|Level:" +
      "|Str:" +
      "|Dex:" +
      "|Int:" +
      "|Sockets:" +
      "|Rune Sockets:" +
      "|Rune:" +
      "|Implicits:" +
      "|Unique ID:" +
      "|Variant:" +
      "|Selected Variant:" +
      "|Has Alt Variant:" +
      "|League:" +
      "|Radius:" +
      "|Limited to:" +
      "|Prefix:" +
      "|Suffix:" +
      "|Crafted:" +
      "|Note:" +
      "|Place into an allocated" +
      "|Right click to" +
      "|Hold Ctrl" +
      "|Corrupted$" +
      "|Mirrored$" +
      "|Unidentified$" +
      "|Unmodifiable$" +
      "|Split$" +
      "|Extra gore$" +
      "|Has no Sockets$" +
      "|Can have \\d+ additional" +
      "|You can apply an additional" +
      "|\\([^)]+\\)$" +
      ")",
    "i",
  );

  function isIgnoredLine(line) {
    const s = stripPobTags(line);
    if (!s) return true;
    if (FLAVOR_OR_META_RX.test(s)) return true;
    return false;
  }

  // Compound skill tag vocabulary for phrase extraction
  const SCOPE_TAG_WORD_STR =
    "(?:shapeshift|shapeshifted|werewolf|wolf|bear|wyvern|melee|attack|attacks|spell|spells|projectile|projectiles|strike|strikes|slam|slams|aoe|area|bow|bows|quarterstaff|quarterstaves|mace|maces|crossbow|crossbows|sword|swords|axe|axes|spear|spears|flail|flails|claw|claws|dagger|daggers|wand|wands|staff|staves|sceptre|sceptres|talisman|talismans|warcry|warcries|totem|totems|minion|minions|companion|companions|channelling|channelled|plant|plants|storm|storms|banner|banners|trap|traps|grenade|grenades|curse|curses|mark|marks|hazard|hazards|shield|shields|detonator|command|trigger|triggered|buff|aura|herald|fire|cold|lightning|physical|chaos|elemental)";

  const COMPOUND_SKILL_PHRASE_RX = new RegExp(
    `(?:(?:for|with|from|to|of)\\s+)?((?:${SCOPE_TAG_WORD_STR}\\s+)+)(?:skills?|attacks?|spells?|projectiles?|strikes?|slams?|warcries|totems?|minions?|companions?|traps?|grenades?|curses?|marks?|hazards?|banners?)\\b`,
    "gi",
  );

  const FAST_SCOPE_HINT_RX = /(?:skill|attack|spell|projectile|strike|slam|warcry|warcries|totem|minion|companion|trap|grenade|curse|mark|hazard|banner|melee|area|shapeshift|bear|wolf|wyvern|two[\s-]?hand|one[\s-]?hand|dual|mace|axe|sword|bow|crossbow|quarterstaff|quarterstaves|staff|staves|spear|flail|claw|dagger|wand|sceptre|talisman|shield|focus|quiver|unarmed)/i;
  const FAST_CONDITION_HINT_RX = /(?:in your presence|stance|while|when on|against|if you|recently|per |every |in bear|in (?:were)?wolf|in wyvern|within |empowered|spend|consume|expend)/i;
  const FAST_PROVIDES_HINT_RX = /(?:rage|armour|ignite|flammability|shock|chill|freeze|bleed|poison|blind|daze|impale|wither|exposure|electrocute|pin|charge|combo|tailwind|onslaught|arcane surge|unholy might|leech|culling|spend|consume|expend|lose|infusion|corpse)/i;

  const WEAPON_PHRASE_RX =
    /\b(?:with|wielding|using|equipped|holding)\s+(?:a\s+|an\s+|two[\s-]?handed\s+|one[\s-]?handed\s+)?(maces?|axes?|swords?|bows?|crossbows?|quarterstaves|quarterstaff|staves|staff|spears?|flails?|claws?|daggers?|wands?|sceptres?|talismans?|shields?|focus(?:es)?|quivers?)\b/i;

  const CONDITION_RULES = [
    [/companion is in your presence/i, "companion_in_presence", "companionInPresence"],
    [/(?:allies|an ally) in your presence/i, "ally_in_presence", "nearbyAllyCount"],
    [/each minion in your presence/i, "minion_in_presence", "nearbyMinionCount"],
    [/(?:enemies|enemy is|monster is) in your presence/i, "enemy_in_presence", "enemyInPresence"],
    [/\bblood stance\b/i, "blood_stance", "bloodStance"],
    [/\bsand stance\b/i, "sand_stance", "sandStance"],
    [/\bready stance\b/i, "ready_stance", "readyStance"],
    [/\bwhile channelling\b/i, "channelling", "channelling"],
    [/\bwhile surrounded\b/i, "surrounded", "surrounded"],
    [/\bblocked recently\b/i, "blocked_recently", "blockedRecently"],
    [/\bwhile shapeshifted\b|\bif you(?:'ve| have) shapeshifted/i, "while_shapeshifted", "shapeshifted"],
    [/\bin bear form\b/i, "in_bear_form", "shapeshifted"],
    [/\bin (?:were)?wolf form\b/i, "in_wolf_form", "shapeshifted"],
    [/\bin wyvern form\b/i, "in_wyvern_form", "shapeshifted"],
    [/\bagainst frozen (?:enemies|targets)\b/i, "vs_frozen", "frozen"],
    [/\bagainst chilled enemies\b/i, "vs_chilled", "chilled"],
    [/\bagainst shocked enemies\b/i, "vs_shocked", "shocked"],
    [/\bagainst ignited enemies\b|\bagainst burning enemies\b/i, "vs_ignited", "ignited"],
    [/\bagainst bleeding enemies\b/i, "vs_bleeding", "bleeding"],
    [/\bagainst poisoned enemies\b/i, "vs_poisoned", "poisoned"],
    [/\bagainst blinded enemies\b/i, "vs_blinded", "blinded"],
    [/\bagainst dazed enemies\b/i, "vs_dazed", "dazed"],
    [/\bagainst (?:heavy )?stunned enemies\b/i, "vs_stunned", "heavy_stunned"],
    [/\bagainst immobilised enemies\b/i, "vs_immobilised", "immobilised"],
    [/\bagainst enemies with (?:fully )?broken armour\b|\bagainst armour broken enemies\b/i, "vs_armour_broken", "armour_broken"],
    [/\bagainst enemies affected by (?:an? )?elemental ailments?\b/i, "vs_elemental_ailment", "elemental_ailment"],
    [/\bagainst enemies affected by (?:an? )?ailments?\b/i, "vs_ailment", "ailment"],
    [/\bagainst rare or unique enemies\b|\bagainst unique enemies\b/i, "vs_unique", null],
    [/\b(?:while|when) on low life\b/i, "low_life", "low_life"],
    [/\b(?:while|when) on full life\b/i, "full_life", "full_life"],
    [/\bwhile on low mana\b/i, "low_mana", "low_mana"],
    [/\bwhile on full energy shield\b/i, "full_es", "full_es"],
    [/\bwhile you have energy shield\b/i, "has_es", "has_es"],
    [/\bwhile leeching\b/i, "while_leeching", "leeching"],
    [/\bwhile moving\b/i, "while_moving", null],
    [/\bwhile stationary\b/i, "while_stationary", null],
    [/\bwhile surrounded\b/i, "surrounded", null],
    [/\bwhile you have a totem\b|\bif you(?:'ve| have) summoned a totem recently\b/i, "has_totem", "totem"],
    [/\bwhile at maximum rage\b|\bwhile you have (?:at least \d+ )?rage\b/i, "has_rage", "rage"],
    [/\bwith empowered attacks\b/i, "empowered", "empowered_attack"],
    [/\bif you(?:'ve| have) blocked recently\b/i, "blocked_recently", "block"],
    [/\bif you(?:'ve| have) been hit recently\b/i, "hit_recently", null],
    [/\bif you(?:'ve| have) dealt a critical hit recently\b/i, "crit_recently", null],
    [/\bif you(?:'ve| have) killed recently\b/i, "killed_recently", null],
    [/\bif you(?:'ve| have) used a warcry recently\b/i, "warcry_recently", null],
    [/\bif you(?:'ve| have) consumed a (power|frenzy|endurance) charge/i, "consumed_charge", null],
    [/\brecently\b/i, "recently", null],
    [/\bper rage\b|\bevery rage\b/i, "per_rage", "rage"],
    [/\bper power charge\b/i, "per_power_charge", "power_charge"],
    [/\bper frenzy charge\b/i, "per_frenzy_charge", "frenzy_charge"],
    [/\bper endurance charge\b/i, "per_endurance_charge", "endurance_charge"],
    [/\bper combo\b/i, "per_combo", "combo"],
    [/\bwithin \d+(?:\.\d+)? metres?\b/i, "close_range", null],
  ];

  function extractScopeAndWeaponTags(cleanLine) {
    if (!FAST_SCOPE_HINT_RX.test(cleanLine)) {
      return { scopeTags: [], weaponTags: [], skillGateTags: [] };
    }
    const scopeTags = [];
    const weaponTags = [];
    const skillGateTags = [];
    const low = cleanLine.toLowerCase();

    // 1. Compound phrases ending in Skills / Attacks / Spells / Strikes / Slams / etc.
    COMPOUND_SKILL_PHRASE_RX.lastIndex = 0;
    let m;
    while ((m = COMPOUND_SKILL_PHRASE_RX.exec(cleanLine)) !== null) {
      const full = m[0];
      const prefixWords = m[1].trim().split(/\s+/);
      const tailMatch = full.match(
        /(skills?|attacks?|spells?|projectiles?|strikes?|slams?|warcries|totems?|minions?|companions?|traps?|grenades?|curses?|marks?|hazards?|banners?)$/i,
      );
      const tailWord = tailMatch ? tailMatch[1].toLowerCase() : "";
      const collected = [];
      for (const w of prefixWords) {
        const norm = normalizeSingleTag(w);
        if (norm) collected.push(norm);
      }
      if (tailWord && !/^skills?$/.test(tailWord)) {
        const normTail = normalizeSingleTag(tailWord);
        if (normTail) collected.push(normTail);
      }
      for (const t of collected) {
        if (WEAPON_TAG_SET.has(t)) {
          weaponTags.push(t);
          if (/skills?$/i.test(tailWord) || collected.length > 1) {
            scopeTags.push(t);
          }
        } else {
          scopeTags.push(t);
        }
        skillGateTags.push(t);
      }
    }

    // 2. Explicit weapon phrases: "with Two Handed Melee Weapons", "with Bows", "while wielding a Quarterstaff", "from Equipped Shield/Focus"
    if (/\btwo[\s-]?handed\b/.test(low)) weaponTags.push("Two Handed");
    if (/\bone[\s-]?handed\b/.test(low)) weaponTags.push("One Handed");
    if (/\bdual[\s-]?wield/.test(low)) weaponTags.push("Dual Wield");
    const wm = low.match(WEAPON_PHRASE_RX);
    if (wm) {
      const wTag = normalizeSingleTag(wm[1] === "focuses" ? "focus" : wm[1]);
      if (wTag) weaponTags.push(wTag);
    }
    if (low.includes("from equipped shield")) weaponTags.push("Shield");
    if (low.includes("from equipped focus")) weaponTags.push("Focus");
    if (low.includes("with unarmed") || low.includes("while unarmed")) weaponTags.push("Unarmed");

    // 3. Explicit single delivery keywords when not captured by compound phrase
    if (low.includes("melee") && !scopeTags.includes("Melee")) {
      if (/\bmelee\s+(?:damage|hit|attack|critical|weapon|skill|strike|slam)/.test(low)) {
        scopeTags.push("Melee");
      }
    }
    if (/\bfor attacks\b|\bto attacks\b|\battack damage\b|\battack speed\b|\battack critical/.test(low)) {
      if (!scopeTags.includes("Attack")) scopeTags.push("Attack");
    }
    if (/\bfor spells\b|\bto spells\b|\bspell damage\b|\bcast speed\b|\bspell critical/.test(low)) {
      if (!scopeTags.includes("Spell")) scopeTags.push("Spell");
    }
    if (/\bprojectile\s+(?:damage|speed|attack|skill)/.test(low)) {
      if (!scopeTags.includes("Projectile")) scopeTags.push("Projectile");
    }
    if (/\barea damage\b|\barea skills?\b/.test(low)) {
      if (!scopeTags.includes("AoE")) scopeTags.push("AoE");
    }
    if (/\bminions?\s+(?:deal|have|gain)/.test(low) || /\bminion\s+(?:damage|life|speed|attack|cast|critical|resistance)/.test(low)) {
      if (!scopeTags.includes("Minion")) scopeTags.push("Minion");
    }
    if (/\bcompanions?\s+(?:deal|have|gain)/.test(low) || /\bcompanion\s+(?:damage|life|speed)/.test(low)) {
      if (!scopeTags.includes("Companion")) scopeTags.push("Companion");
    }
    if (/\btotems?\s+(?:deal|have|gain)/.test(low) || /\btotem\s+(?:damage|life|placement|duration)/.test(low)) {
      if (!scopeTags.includes("Totem")) scopeTags.push("Totem");
    }
    if (/\bwarcr(?:y|ies)\b/.test(low) && !low.includes("used a warcry recently")) {
      if (!scopeTags.includes("Warcry")) scopeTags.push("Warcry");
    }
    if (low.includes("while shapeshifted") || low.includes("in animal form")) {
      if (!scopeTags.includes("Shapeshift")) scopeTags.push("Shapeshift");
    }
    if (low.includes("in bear form")) scopeTags.push("Shapeshift", "Bear");
    if (/\bin (?:were)?wolf form\b/.test(low)) scopeTags.push("Shapeshift", "Wolf");
    if (low.includes("in wyvern form")) scopeTags.push("Shapeshift", "Wyvern");

    const dedupScope = uniqueArr(scopeTags);
    const dedupWeapon = uniqueArr(weaponTags);
    const dedupGate = uniqueArr(
      skillGateTags.filter((t) => !WEAPON_TAG_SET.has(t) || dedupScope.includes(t)),
    );

    return {
      scopeTags: dedupScope,
      weaponTags: dedupWeapon,
      skillGateTags: dedupGate,
    };
  }

  function extractConditionAndStates(cleanLine) {
    if (!FAST_CONDITION_HINT_RX.test(cleanLine)) {
      return { condition: null, states: [], resources: [] };
    }
    const low = cleanLine.toLowerCase();
    let condition = null;
    const states = [];
    const resources = [];

    for (let i = 0; i < CONDITION_RULES.length; i++) {
      const rule = CONDITION_RULES[i];
      if (rule[0].test(low)) {
        if (!condition) condition = rule[1];
        if (rule[2]) states.push(rule[2]);
      }
    }

    const rageSpend = low.match(/(?:spend|consume|consumes)\s+(\d+)\s+rage\b/);
    if (rageSpend) resources.push(`rage_spend:${rageSpend[1]}`);
    const chargeSpend = low.match(/(?:consume|consumes|expend|expends)\s+(?:a|an|all|\d+)\s+(power|frenzy|endurance)\s+charges?\b/);
    if (chargeSpend) resources.push(`${chargeSpend[1]}_charge_spend:1`);

    return {
      condition,
      states: uniqueArr(states),
      resources: uniqueArr(resources),
    };
  }

  function extractProvidesAndConsumes(cleanLine) {
    if (!FAST_PROVIDES_HINT_RX.test(cleanLine)) {
      return { provides: [], consumes: [] };
    }
    const low = cleanLine.toLowerCase();
    const provides = [];
    const consumes = [];

    // Provides (generators, enablers, ailments inflicted)
    // Event-specific sources require a separate rate in the evaluator.
    if (/^(?:gain|grants?) \d+(?:\.\d+)? rage on (?:(?:melee|attack|melee axe) )?hit$/i.test(low)) {
      provides.push("rage_gen");
    }
    if (/\bbreak(?:s|ing)?\s+(?:\d+%?\s+)?(?:more\s+|increased\s+)?armour\b|\barmour\s+break\b|\bfully\s+break\s+armour\b/i.test(low)) {
      provides.push("armour_break");
    }
    if (/(?:chance\s+to|inflict|inflicts|always|causes?|apply|applies)\s+(?:\d+%?\s+)?(?:an?\s+)?ignite\b|\bflammability\s+magnitude\b/i.test(low)) {
      provides.push("ignite");
    }
    if (/(?:chance\s+to|inflict|inflicts|always|causes?|apply|applies)\s+(?:\d+%?\s+)?shock\b/i.test(low)) {
      provides.push("shock");
    }
    if (/(?:chance\s+to|inflict|inflicts|always|causes?|apply|applies)\s+(?:\d+%?\s+)?chill\b|\bchilling\s+ground\b/i.test(low)) {
      provides.push("chill");
    }
    if (/(?:chance\s+to|inflict|inflicts|always|causes?|apply|applies)\s+(?:\d+%?\s+)?freeze\b|\bfreeze\s+buildup\b/i.test(low)) {
      provides.push("freeze");
    }
    if (/(?:chance\s+to|inflict|inflicts|always|causes?|apply|applies)\s+(?:\d+%?\s+)?bleed(?:ing)?\b/i.test(low)) {
      provides.push("bleed");
    }
    if (/(?:chance\s+to|inflict|inflicts|always|causes?|apply|applies)\s+(?:\d+%?\s+)?poison\b/i.test(low)) {
      provides.push("poison");
    }
    if (/(?:chance\s+to|inflict|inflicts|always|causes?|apply|applies)\s+(?:\d+%?\s+)?blind\b/i.test(low)) {
      provides.push("blind");
    }
    if (/(?:chance\s+to|inflict|inflicts|always|causes?|apply|applies)\s+(?:\d+%?\s+)?daze\b|\bdaze\s+buildup\b/i.test(low)) {
      provides.push("daze");
    }
    if (/(?:chance\s+to|inflict|inflicts|always|causes?|apply|applies)\s+(?:\d+%?\s+)?impale\b/i.test(low)) {
      provides.push("impale");
    }
    if (/(?:chance\s+to|inflict|inflicts|always|causes?|apply|applies)\s+(?:\d+%?\s+)?wither(?:ed)?\b/i.test(low)) {
      provides.push("wither");
    }
    if (/(?:chance\s+to|inflict|inflicts|always|causes?|apply|applies)\s+(?:\d+%?\s+)?(?:fire|cold|lightning|elemental)?\s*exposure\b/i.test(low)) {
      provides.push("exposure");
    }
    if (/(?:chance\s+to|inflict|inflicts|always|causes?|apply|applies)\s+(?:\d+%?\s+)?electrocute\b|\belectrocute\s+buildup\b/i.test(low)) {
      provides.push("electrocute");
    }
    if (/(?:chance\s+to|inflict|inflicts|always|causes?|apply|applies)\s+(?:\d+%?\s+)?pin\b|\bpin\s+buildup\b/i.test(low)) {
      provides.push("pin");
    }
    if (/(?:gain|grant|grants)\s+(?:an?\s+|additional\s+|\d+\s+)?power\s+charge/i.test(low)) {
      provides.push("power_charge");
    }
    if (/(?:gain|grant|grants)\s+(?:an?\s+|additional\s+|\d+\s+)?frenzy\s+charge/i.test(low)) {
      provides.push("frenzy_charge");
    }
    if (/(?:gain|grant|grants)\s+(?:an?\s+|additional\s+|\d+\s+)?endurance\s+charge/i.test(low)) {
      provides.push("endurance_charge");
    }
    if (/(?:grant|gain)\s+(?:an?\s+)?additional\s+(?:random\s+)?charge\b/i.test(low)) {
      provides.push("power_charge", "frenzy_charge", "endurance_charge");
    }
    if (/(?:build|gain)\s+(?:an?\s+additional\s+|up\s+to\s+\d+\s+)?combo\b/i.test(low)) {
      provides.push("combo");
    }
    if (/\bgain\s+tailwind\b/i.test(low)) provides.push("tailwind");
    if (/\bgain\s+onslaught\b/i.test(low)) provides.push("onslaught");
    if (/\bgain\s+arcane\s+surge\b/i.test(low)) provides.push("arcane_surge");
    if (/\bgain\s+unholy\s+might\b/i.test(low)) provides.push("unholy_might");
    if (/\bleeched\s+as\s+life\b/i.test(low)) provides.push("life_leech");
    if (/\bleeched\s+as\s+mana\b/i.test(low)) provides.push("mana_leech");
    if (/\bculling\s+strike\b/i.test(low)) provides.push("culling_strike");

    // Consumes (spenders / payoffs)
    if (/(?:spend|spends|consume|consumes|expend|expends|lose|loses)\s+(?:all\s+|\d+\s+)?rage\b/i.test(low)) {
      consumes.push("rage");
    }
    if (/(?:consume|consumes|expend|expends|spend|spends)\s+(?:a|an|all|\d+)?\s*power\s+charges?\b/i.test(low)) {
      consumes.push("power_charge");
    }
    if (/(?:consume|consumes|expend|expends|spend|spends)\s+(?:a|an|all|\d+)?\s*frenzy\s+charges?\b/i.test(low)) {
      consumes.push("frenzy_charge");
    }
    if (/(?:consume|consumes|expend|expends|spend|spends)\s+(?:a|an|all|\d+)?\s*endurance\s+charges?\b/i.test(low)) {
      consumes.push("endurance_charge");
    }
    if (/(?:consume|consumes|expend|expends|per)\s+(?:all\s+)?combo(?:\s+(?:consumed|expended))?\b/i.test(low) && /(?:consume|expend)/i.test(low)) {
      consumes.push("combo");
    }
    if (/(?:consume|consumes)\s+(?:fully\s+)?broken\s+armour\b/i.test(low)) {
      consumes.push("armour_break");
    }
    if (/(?:consume|consumes)\s+freeze\b/i.test(low)) consumes.push("freeze");
    if (/(?:consume|consumes)\s+shock\b/i.test(low)) consumes.push("shock");
    if (/(?:consume|consumes)\s+ignite\b/i.test(low)) consumes.push("ignite");
    if (/(?:consume|consumes)\s+bleed\b/i.test(low)) consumes.push("bleed");
    if (/(?:consume|consumes)\s+poison\b/i.test(low)) consumes.push("poison");
    if (/(?:consume|consumes)\s+daze\b/i.test(low)) consumes.push("daze");
    if (/(?:consume|consumes)\s+(?:an?\s+)?infusion\b/i.test(low)) consumes.push("infusion");
    if (/(?:consume|consumes)\s+(?:a\s+)?corpse\b/i.test(low)) consumes.push("corpse");

    return {
      provides: uniqueArr(provides),
      consumes: uniqueArr(consumes),
    };
  }

  function extractDamageTypes(str) {
    const low = String(str || "").toLowerCase();
    const out = [];
    if (/\bphysical\b/.test(low)) out.push("Physical");
    if (/\bfire\b/.test(low)) out.push("Fire");
    if (/\bcold\b/.test(low)) out.push("Cold");
    if (/\blightning\b/.test(low)) out.push("Lightning");
    if (/\bchaos\b/.test(low)) out.push("Chaos");
    if (/\belemental\b/.test(low)) out.push("Elemental");
    return out.length ? uniqueArr(out) : ["All"];
  }

  // =========================================================================
  // 3. Unmodeled Line Classifier & Suggested Knob Generator
  // =========================================================================

  function classifyUnmodeledLine(rawLine, context) {
    const s = stripPobTags(rawLine);
    const low = s.toLowerCase();
    const sourceType = context?.sourceType || "passive";
    const sourceId = String(context?.sourceId || "");
    const sourceName = String(context?.sourceName || "");

    // Extract leading percentage if present to craft realistic defaultRange
    const pctMatch = s.match(/(\d+(?:\.\d+)?)%/);
    const pctVal = pctMatch ? parseFloat(pctMatch[1]) : null;

    if (/\baftershock\b|\bfissures?\s+to\s+branch\b|\beruption\b|\bseismic\b/i.test(low)) {
      const bonus = pctVal != null ? Math.min(2.0, pctVal / 100) : 0.2;
      return {
        sourceType,
        sourceId,
        sourceName,
        line: s,
        category: "aftershock",
        suggestedKnob: {
          kind: "more_multiplier",
          label: "Aftershock / Fissure overlap multiplier",
          defaultRange: [1.0, round2(1 + bonus), round2(1 + bonus * 1.5)],
        },
      };
    }

    if (/\btrigger(?:s|ed)?\b|\bcast on\b|\binvok(?:e|ed|es|ing|ation)\b|\bcasts?\s+.*\s+(?:on|when)\b|\bon\s+(?:hit|crit|kill|block|dodge|ailment|freeze|shock|ignite|stun)\b.*\b(?:cast|trigger|release|fire|create|spawn)\b/i.test(low)) {
      return {
        sourceType,
        sourceId,
        sourceName,
        line: s,
        category: "trigger",
        suggestedKnob: {
          kind: "more_multiplier",
          label: "Triggered skill DPS contribution",
          defaultRange: [1.05, 1.2, 1.45],
        },
      };
    }

    if (
      /\bprojectiles?\s+(?:fork|chain|split|pierce|return|fire\s+in\s+a\s+nova)\b|\badditional\s+projectiles?\b|\bchains?\s+an\s+additional\b|\bforks?\b|\bsplits?\b|\bevery\s+\d+(?:st|nd|rd|th)\s+(?:strike|hit|attack|cast|use|slam)\b|\bper\s+leap\b|\boverlap/i.test(
        low,
      )
    ) {
      return {
        sourceType,
        sourceId,
        sourceName,
        line: s,
        category: "overlap_shotgun",
        suggestedKnob: {
          kind: "hit_count",
          label: "Overlap / multi-hit count",
          defaultRange: [1, 2, 3],
        },
      };
    }

    if (
      /\bdeals?\s+(?:chaos|fire|cold|lightning|physical)\s+damage\s+instead\s+of\b|\bcontributes?\s+to\s+(?:flammability|ignite|freeze|chill|shock|bleed|poison|electrocute)\b|\bconverted\s+to\b|\binstead\s+of\s+(?:fire|cold|lightning|physical|chaos)\b/i.test(
        low,
      )
    ) {
      return {
        sourceType,
        sourceId,
        sourceName,
        line: s,
        category: "conversion",
        suggestedKnob: {
          kind: "ailment_magnitude",
          label: "Cross-element / ailment conversion scaling",
          defaultRange: [1.0, 1.25, 1.5],
        },
      };
    }

    if (
      /\b(?:gain|grant|grants)\s+(?:onslaught|tailwind|arcane surge|unholy might|adrenaline|overencumbrance|owl feathers|fortify)\b|\bwhen\s+you\b|\bif\s+you(?:'ve| have)\b|\bwhile\s+.*\b(?:gain|deal|have)\b|\bper\s+(?:rage|charge|combo|ally|enemy|totem|minion|fissure|stack|ailment)\b|\bon\s+(?:killing\s+blow|kill|hit|crit|block|dodge)\b|\bopening\s+blows?\b|\bvampirically\s+boosted\b/i.test(
        low,
      )
    ) {
      return {
        sourceType,
        sourceId,
        sourceName,
        line: s,
        category: "conditional_buff",
        suggestedKnob: {
          kind: "uptime_override",
          label: "Conditional buff uptime",
          defaultRange: [0.25, 0.6, 1.0],
        },
      };
    }

    if (
      sourceType === "unique" ||
      context?.isKeystone ||
      /\binstead\s+of\b|\bunaffected\s+by\b|\bavoids?\s+all\s+hits\b|\bdoes\s+not\s+expire\b|\bnever\b|\balways\b|\bcannot\b|\binflict\s+\d+\s+[a-z]+\b|\byour\s+(?:hits|speed|critical|damage|skills|strikes)\b/i.test(
        low,
      )
    ) {
      return {
        sourceType,
        sourceId,
        sourceName,
        line: s,
        category: "unique_mechanic",
        suggestedKnob: {
          kind: "more_multiplier",
          label: "Unique / Keystone mechanic multiplier",
          defaultRange: [1.0, 1.15, 1.35],
        },
      };
    }

    return {
      sourceType,
      sourceId,
      sourceName,
      line: s,
      category: "other",
      suggestedKnob: {
        kind: "more_multiplier",
        label: "Unmodeled mechanic multiplier",
        defaultRange: [1.0, 1.1, 1.25],
      },
    };
  }

  // =========================================================================
  // 4. compileStatLine(line, context)
  // =========================================================================

  function makeEffect(stat, bucket, value, scopeTags, damageTypes, condition, rawLine) {
    return {
      stat,
      bucket,
      value,
      scopeTags: uniqueArr(scopeTags || []),
      damageTypes: damageTypes && damageTypes.length ? uniqueArr(damageTypes) : ["All"],
      condition: condition || null,
      rawLine,
    };
  }

  // Names are the bundled PoE 2 1.0 names plus PoB aliases. The old single
  // ailment names restrict Cast on Elemental Ailment to the named event.
  const triggerKinds = new Map([
    ["fire spell on hit", "hit"], ["fire spell on melee hit", "hit"],
    ["thundergod's wrath", "hit"], ["cast on critical", "crit"], ["cast on crit", "crit"],
    ["cast on elemental ailment", "ailment"], ["cast on ignite", "ignite"],
    ["cast on freeze", "freeze"], ["cast on shock", "shock"],
    ["cast on block","block"],["curse on block","block"],["cast on dodge","dodge"],
    ["cast on melee stun","stun"],["spellslinger","slinger"],["elemental invocation","ailment"],
    ["barrier invocation","barrier"],["reaper's invocation","reaper"],
    ["cast on melee kill", "kill"], ["cast on minion death", "kill"], ["ancestral cry", "glory"],
  ]);

  function triggerKind(name) {
    return triggerKinds.get(String(name || "").trim().toLowerCase());
  }

  function triggerIndex(group) {
    if (!Array.isArray(group)) return -1;
    // Ferocious Roar owns the sockets. Its linked Ancestral Cry is a
    // triggered Warcry, not a separate Glory loop.
    const meta = group.findIndex(g=>(g?.name || g) === "Ferocious Roar");
    return meta >= 0 ? meta : group.findIndex(g => triggerKind(g?.name || g));
  }

  // PoE 2 1.0, PoB 18719539 ModParser. The actor classifies the skill
  // reserving the player's pool. Linked modifiers never enter the global list.
  const resourceFlags = new Map(Object.entries({
    "you can have two companions of different types": "twoCompanions",
    "convert 100% of maximum energy shield to maximum mana": "eldritchBattery",
    "you have no spirit": "noSpirit",
    "has no spirit": "noSpirit",
    "cannot gain spirit from equipment": "noGearSpirit",
    "you have no life regeneration": "noLifeRegen",
    "life recovery from regeneration is not applied": "noLifeRegen",
    "no inherent mana regeneration": "noBaseManaRegen",
    "no mana recovery": "noManaRecovery",
    "mana recovery other than regeneration cannot recover mana": "onlyManaRegen",
    "cannot recover life other than from leech": "onlyLifeLeech",
    "life regeneration is applied to energy shield instead": "regenToEs",
    "excess life recovery from regeneration is applied to energy shield": "excessRegenToEs",
    "excess life recovery from leech is applied to energy shield": "excessLeechToEs",
    "life leech is converted to energy shield leech": "leechToEs",
    "damage taken recouped as life is also recouped as energy shield": "copyRecoup",
    "life recharges instead of energy shield": "swapRecharge",
    "life recharges": "lifeRecharge",
    "energy shield does not recharge": "noRecharge",
    "you cannot recover energy shield from regeneration": "noEsRegen",
    "you cannot recover energy shield to above armour": "esArmourCap",
    "life leech effects are not removed when unreserved life is filled": "keepLeech",
    "life leeched by supported skills is not removed at full life": "keepLeech",
    "life leech can overflow maximum life": "leechOverflow",
    "life regeneration can overflow maximum life": "regenOverflow",
    "mana leech from supported skills recovers based on elemental damage types instead of physical damage": "elementalManaOnly",
  }));
  const resourceCache = new Map();
  function resourceModifier(text) {
    if (!resourceCache.has(text)) {
      if (resourceCache.size >= 16384) resourceCache.clear();
      resourceCache.set(text,parseResource(text));
    }
    return resourceCache.get(text);
  }
  function parseResource(text) {
    if (!/maximum life|maximum energy shield to maximum mana|reserv|cost|spirit|recoup|regen|recharge|recover|leech|on kill|enemy (?:hit|killed)|on hit|two companions/i.test(text)) return null;
    const s = text.trim().toLowerCase().replace(/\s+\/\s+/g, " ");
    const row = (stat, resource = "all", value = 1, mode = "base", actor = "all") =>
      ({ stat, resource: resource.replace("energy shield", "es"), value, mode, actor, linked: s.includes("supported skill") });
    const rate = (stat, resource, n, kind, actor) => row(stat, resource,
      +n * (/less|reduced|slower/.test(kind) ? -1 : 1), /more|less/.test(kind) ? "more" : "inc", actor);
    if (resourceFlags.has(s)) return row(resourceFlags.get(s));
    let m;
    // ModParser.lua uses distinct minion and CreatesUndeadMinion tags.
    // "Spirit Reservation of Minion Skills" does not match that stat.
    if ((m=s.match(/^(undead )?minions have (\d+)% reduced reservation$/)))
      return rate("reservation","all",m[2],"reduced",m[1]?"undead":"minion");
    if ((m=s.match(/^(\d+)% increased reservation efficiency of skills which create undead minions$/)))
      return rate("reservationEfficiency","all",m[1],"increased","undead");
    if (/^\d+% reduced spirit reservation of minion skills$/.test(s)) return null;
    if ((m = s.match(/^([+-]?[\d.]+)% (increased|reduced|less|more) (?:(spirit|life|mana) )?(reservation|cost)( efficiency)?(?: of (?:(herald|companion|non-companion|non-minion|minion|meta) skills|skills|(attacks|curses)))?$/)))
      return rate(m[4] + (m[5] ? "Efficiency" : ""), m[3], m[1], m[2], m[6] || m[7]?.slice(0,-1));
    if ((m = s.match(/^(persistent buffs|non-minion skills|supported skills|meta skills|mark skills) have (\d+)% (more|less|increased|reduced) (?:(mana|life|spirit) )?(cost|reservation)( efficiency)?$/)))
      return rate(m[5] + (m[6] ? "Efficiency" : ""), m[4], m[2], m[3], s.startsWith("supported") ? "all" : m[1].split(" ")[0]);
    if (s === "skills reserve 50% less spirit") return row("reservation", "spirit", -50, "more");
    if (s === "mana costs are doubled") return row("cost", "mana", 100, "more");
    if (s === "skill mana costs converted to life costs" || s === "supported skills have mana costs converted to life costs")
      return row("convertCost", "mana", 100);
    if ((m = s.match(/^([\d.]+)% of (skill|spell) mana costs? converted to life costs?$/)))
      return row("convertCost", "mana", +m[1], "base", m[2] === "spell" ? "spell" : "all");
    if ((m = s.match(/^skills gain (\d+)% of mana cost as extra life cost$/))) return row("extraCost", "life", +m[1]);
    if (s === "skills gain a base life cost equal to base mana cost") return row("extraCost", "life", 100);
    if ((m = s.match(/^(attacks|non-channelling spells) cost an additional (\d+)% of your maximum (mana|life)$/)))
      return row("poolCost", m[3], +m[2], "base", m[1] === "attacks" ? "attack" : "nonChannelSpell");
    if ((m = s.match(/^([+-]\d+) to (?:total )?(mana|life) cost of skills$/))) return row("flatCost", m[2], +m[1]);
    if ((m = s.match(/^reserves? (\d+)(%)? (?:of )?(life|mana|spirit)$/))) return row(m[2] ? "reservePct" : "reserveFlat", m[3], +m[1]);
    if ((m = s.match(/^supported skills reserve a percentage of your maximum life equal to (\d+)% of base spirit reservation$/)))
      return row("spiritToLife", "life", +m[1]);
    if ((m = s.match(/^(\d+)% (more|less) spirit$/))) return rate("pool", "spirit", m[1], m[2]);
    if ((m = s.match(/^\+1 to maximum (spirit|energy shield|mana) per (\d+) maximum life$/))) return row("perLife", m[1], +m[2]);
    if ((m = s.match(/^([\d.]+) (life|mana|energy shield) regeneration per second$/))) return row("regenFlat", m[2], +m[1]);
    if ((m = s.match(/^regenerate ([\d.]+)(%)? (?:of (?:your )?maximum )?(life|mana|energy shield) per second(?: while a supported skill is active)?$/)))
      return row(m[2] ? "regenPct" : "regenFlat", m[3], +m[1]);
    if ((m = s.match(/^regenerate mana equal to (\d+)% of maximum life per second$/))) return row("manaFromLife", "mana", +m[1]);
    if ((m = s.match(/^([\d.]+)% (increased|reduced|more|less) (life and mana|life|mana|energy shield) (regeneration rate|recovery rate|recharge rate|recoup speed)(?: while a supported skill is active)?$/)))
      return rate(({ "regeneration rate":"regen", "recovery rate":"recovery", "recharge rate":"recharge", "recoup speed":"recoupSpeed" })[m[4]], m[3], m[1], m[2]);
    if ((m = s.match(/^([\d.]+)% (faster|slower) start of energy shield recharge$/))) return rate("start", "es", m[1], m[2]);
    if ((m = s.match(/^([+-]\d+) seconds? to base energy shield recharge delay$/))) return row("delay", "es", +m[1]);
    if ((m = s.match(/^your base energy shield recharge delay is (\d+) seconds$/))) return row("baseDelay", "es", +m[1]);
    if ((m = s.match(/^([\d.]+)% of damage taken recouped as life, mana and energy shield$/)))
      return row("recoup", "all", +m[1], "any");
    if (s === "5% of physical damage prevented recouped as energy shield per monster power")
      return row("preventedPerPower", "es", 5, "physical");
    if ((m = s.match(/^([\d.]+)% of (?:(physical|elemental|fire|cold|lightning|chaos) )?damage (taken|prevented) recouped as (life|mana|energy shield)$/)))
      return row(m[3] === "taken" ? "recoup" : "prevented", m[4], +m[1], m[2] || "any");
    if ((m = s.match(/^(recover|lose) ([\d.]+)% of maximum (life|mana) on kill$/)))
      return row("killPct", m[3], +m[2] * (m[1] === "lose" ? -1 : 1));
    if ((m = s.match(/^(\d+)% of maximum life recovered on kill while a supported skill is active$/))) return row("killPct", "life", +m[1]);
    if ((m = s.match(/^(gain|lose|recover) ([\d.]+) (life|mana) (?:per enemy (killed|hit)|on (kill|hit))( with attacks)?$/)))
      return row((m[4] || m[5]) === "hit" ? "hit" : "kill", m[3], +m[2] * (m[1] === "lose" ? -1 : 1), "base", m[6] ? "attack" : "all");
    if ((m = s.match(/^(?:leech(?:es)? )?([\d.]+)% of (?:(physical|elemental) )?(?:(attack|spell) )?damage(?: from supported skills| leeched)? as (life|mana)$/)))
      return row("leech", m[4], +m[1], m[2] || "any", m[3] || (s.startsWith("leeches") ? "attack" : "all"));
    if ((m = s.match(/^([\d.]+)% (increased|reduced|more|less) amount of (life|mana) leeched$/))) return rate("leechAmount", m[3], m[1], m[2]);
    if ((m = s.match(/^leech (life|mana) (\d+)% (faster|slower|less quickly)$/))) return rate("leechRate", m[1], m[2], m[3]);
    if ((m = s.match(/^(?:(\d+)% of )?(?:(life|mana|life and mana) )?leech is instant$/))) return row("instant", m[2], +(m[1] || 100));
    if ((m = s.match(/^(?:(life|mana) )?leech recovers based on (?:your )?(cold|fire|lightning|chaos|elemental) damage as well as physical damage$/)))
      return row("leechType", m[1], 1, m[2]);
    return null;
  }

  function triggerModifier(line) {
    const s = line.trim().toLowerCase();
    let m;
    if ((m = s.match(/^skills which require glory generate (\d+) glory every 2 seconds$/)))
      return { stat: "gloryPerTwoSeconds", value: +m[1] };
    if ((m = s.match(/^(\d+)% chance for trigger skills to refund half of energy spent$/)))
      return { stat: "energyRefundChance", value: +m[1] };
    if ((m = s.match(/^triggered spells deal (\d+)% (increased|reduced) spell damage$/)))
      return { stat: "triggeredSpellDamage", value: +m[1] * (m[2] === "reduced" ? -1 : 1) };
    if ((m = s.match(/^meta skills have (\d+)% (increased|reduced) (?:spirit )?reservation efficiency$/)))
      return { stat: "metaReservationEfficiency", value: +m[1] * (m[2] === "reduced" ? -1 : 1) };
    if ((m = s.match(/^meta skills gain (\d+(?:\.\d+)?)% (increased|reduced|more|less) energy$/)) ||
        (m = s.match(/^(\d+(?:\.\d+)?)% (increased|reduced|more|less) (?:meta (?:skill )?energy gain|trigger energy(?: gain)?|energy generated|energy gained)$/))) {
      return { stat: /more|less/.test(m[2]) ? "metaEnergyMore" : "metaEnergyGain", value: Number(m[1]) * (/less|reduced/.test(m[2]) ? -1 : 1) };
    }
    if ((m = s.match(/^(\d+)% (increased|reduced) (trigger cooldown recovery rate|cooldown recovery rate (?:for|of) triggered (?:skills|spells)|glory generation|maximum glory|ancestral cry duration)$/))) {
      const stat = m[3] === "glory generation" ? "gloryGeneration" : m[3] === "maximum glory" ? "maximumGloryPct" :
        m[3] === "ancestral cry duration" ? "ancestralCryDuration" : "triggerCooldownRecovery";
      return { stat, value: Number(m[1]) * (m[2] === "reduced" ? -1 : 1) };
    }
    if ((m = s.match(/^\+?(\d+) to maximum glory$/))) return { stat: "maximumGlory", value: +m[1] };
    if (s === "skills can store up to double their maximum glory") return { stat: "maximumGloryPct", value: 100 };
    if ((m = s.match(/^ancestrally boosted attacks deal (\d+)% increased damage$/))) return { stat: "boostedAttackDamage", value: +m[1] };
    if ((m = s.match(/^(?:grants? (?:level \d+ (?:skill:? )?)?)?(.+?)(?: skill)?$/)) && triggerKind(m[1])) {
      return { stat: "triggerLink", value: 1, eventKind: triggerKind(m[1]), triggerName: m[1] };
    }
    return null;
  }

  // Only complete clauses get an executable plan. A partial text match can
  // still be recognized by the descriptive IR below, but cannot write stats.
  const plans = new Map();
  function effectPlan(line) {
    const text = line.toLowerCase();
    if (plans.has(text)) return plans.get(text);
    let plan = null;
    const gain = text.match(/^(?:(attacks|spells) )?gain (\d+(?:\.\d+)?)% of (?:(attack|spell|physical|fire|cold|lightning|chaos|elemental|non-chaos) )?damage as extra (physical|fire|cold|lightning|chaos) damage$/);
    const speed = text.match(/^(\d+(?:\.\d+)?)% (increased|reduced) attack speed (?:while (dual wielding)|with (bows|crossbows|axes|swords|maces|daggers|claws|flails|spears|quarterstaves|(?:one|two) handed (?:melee )?weapons))$/);
    if (gain && !(gain[1] && gain[3])) {
      const from = gain[3] || gain[1]?.slice(0,-1) || "all";
      plan = { stat:"gain_extra", bucket:"extra", value:+gain[2], from, to:gain[4],
        predicate:{ kind:"source", from }, dependencies:["skill", "convertedDamage"] };
    } else if (speed) {
      const weapon = speed[3] || speed[4];
      plan = { stat:"attack_speed", bucket:"speed", value:+speed[1] * (speed[2] === "reduced" ? -1 : 1),
        predicate:{ kind:"weapon", weapon }, dependencies:["set", "weapon", "skill"] };
    }
    if (plans.size >= 4096) plans.clear();
    plans.set(text, plan);
    return plan;
  }

  function compileStatLine(line, context = {}) {
    const result = parseStatLine(line, context);
    const req = result.requires;
    for (const e of result.effects) {
      e.source = context.source ?? { type:context.sourceType, id:context.sourceId, name:context.sourceName };
      e.line = context.line ?? e.rawLine;
      e.actor = context.actor ?? e.actor ?? e.scopeTags.find(t => ["Companion","Minion","Ally","Totem"].includes(t)) ?? "Player";
      e.set = context.set ?? "shared";
      e.hand = context.hand ?? null;
      e.skillPart = context.skillPart ?? null;
      e.predicate ??= e.condition ? { kind:"condition", condition:e.condition } : null;
      e.dependencies ??= ["unknown", ...req.states, ...req.resources, ...req.weaponTags, ...req.skillTags];
    }
    return result;
  }

  function parseStatLine(line, context) {
    const rawLine = String(line || "").trim();
    const req = emptyRequires();
    if (!rawLine || isIgnoredLine(rawLine)) {
      return {
        effects: [],
        provides: [],
        consumes: [],
        requires: req,
        unmodeled: null,
      };
    }

    const stripped = stripPobTags(rawLine);
    const norm = normalizeRollRanges(stripped);
    const low = norm.toLowerCase();

    const { scopeTags, weaponTags, skillGateTags } = extractScopeAndWeaponTags(norm);
    const { condition, states, resources } = extractConditionAndStates(norm);
    const { provides, consumes } = extractProvidesAndConsumes(norm);

    req.skillTags = uniqueArr([...skillGateTags]);
    req.weaponTags = uniqueArr([...weaponTags]);
    req.states = uniqueArr([...states]);
    req.resources = uniqueArr([...resources]);

    const effects = [];
    const plan = (low.includes("attack speed") || low.includes("as extra")) && effectPlan(norm);
    if (plan) {
      const tags = plan.bucket === "speed" || plan.from === "attack" ? ["Attack"] : plan.from === "spell" ? ["Spell"] : [];
      const effect = makeEffect(plan.stat, plan.bucket, plan.value, tags, plan.to ? [normalizeSingleTag(plan.to)] : ["All"], null, rawLine);
      Object.assign(effect, plan, { predicate:{ ...plan.predicate }, dependencies:plan.dependencies.slice(), executable:true });
      return { effects:[effect], provides, consumes, requires:req, unmodeled:null };
    }
    // Keep ally and linked Companion effects out of player stat buckets.
    if (/^allies in your presence /.test(low)) scopeTags.push("Ally");
    if (/^companions (?:deal|have|gain) /.test(low)) scopeTags.push("Companion");
    const scoped = (stat, value, actor, gate = condition) => ({
      effects: [makeEffect(stat, "mechanic", value, [actor], ["All"], gate, rawLine)],
      provides, consumes, requires: req, unmodeled: null,
    });
    if (low === "feral") return scoped("feral",1,"Player");
    if (/^(?:you are|gain|grants?) sand-ingrained\b/.test(low)) {
      provides.push("sand_ingrained");
      return scoped("sandIngrained",1,"Player");
    }
    if (/^gain champion of (theopolis|sarn) for 8 seconds when you enter a (blood|sand) stance$/.test(low)) {
      req.states.push("stanceChangedRecently");
      return scoped(low.includes("blood") ? "theopolisSeconds" : "sarnSeconds", 8, "Player");
    }
    if (["Loyalty", "Romira's Requital", "Viridi's Lead"].includes(context.sourceName)) {
      req.states.push("hasCompanion");
      if (low === "minions from supported skills have 30% less maximum life")
        return scoped("companionLifeLess", 30, "Companion", "supported_companion");
      if (low === "10% of damage you take from hits is taken from supported companions' life before you")
        return scoped("companionDiversion", 10, "Companion", "supported_companion");
      if (low === "you recoup 200% of damage taken from supported minions' life this way as life")
        return scoped("divertedRecoup", 200, "Player", "supported_companion");
      if (/^companions from supported skills have .*critical.*recently with an attack/.test(low)) {
        req.states.push("recentAttackCrits");
        return low.includes("chance") ? scoped("companionCritChancePerCrit", 10, "Companion", "recent_attack_crits")
          : scoped("companionCritBonusPerCrit", 5, "Companion", "recent_attack_crits");
      }
    }
    const resource = resourceModifier(low);
    if (resource) {
      const effect = makeEffect(resource.stat, "resource", resource.value, scopeTags, ["All"], condition, rawLine);
      const stat = resource.actor === "meta" && resource.stat === "reservationEfficiency" ? "metaReservationEfficiency" : resource.stat;
      // Public IR consumers use the event and unit on recovery effects.
      const event = resource.stat === "killPct" ? { stat:resource.resource + "_on_kill", unit:"percent_max", event:"kill" } : {};
      return { effects: [{ ...effect, ...resource, stat, ...event }], provides, consumes, requires: req, unmodeled: null };
    }
    const trigger = triggerModifier(low);
    if (trigger) {
      const effect = makeEffect(trigger.stat, "mechanic", trigger.value, scopeTags, ["All"], condition, rawLine);
      return { effects: [{ ...effect, ...trigger }], provides, consumes, requires: req, unmodeled: null };
    }
    let forceUnmodeled = false;

    // -----------------------------------------------------------------------
    // Complex / inherently unmodeled mechanics checked BEFORE generic regexes
    // so we don't falsely treat "Every 3rd Strike deals 50% more Damage" or
    // "Ignite deals Chaos Damage instead of Fire Damage" as simple flat/inc mods.
    // -----------------------------------------------------------------------
    const isComplexUnmodeled =
      /^enemies\b.*\bdeal\s+\d+(?:\.\d+)?%\s+(?:reduced|increased|more|less)\s+damage\b/i.test(low) ||
      /\binstead\s+of\b/i.test(low) ||
      (/\bcontributes?\s+to\s+(?:flammability|ignite|freeze|chill|shock|bleed|poison|electrocute)/i.test(low) &&
        !/^(?:all|your|fire|cold|lightning|physical|chaos)\s+damage(?:\s+from\s+(?:hits|attacks|spells|fire\s+spells|cold\s+spells|lightning\s+spells))?\s+contributes?\s+to\s+(?:flammability|ignite|poison|bleed|electrocute|freeze|chill|shock)/i.test(low)) ||
      /\bprojectiles?\s+(?:fork|chain|split|return|fire\s+in\s+a\s+nova)\b/i.test(low) ||
      /\bchains?\s+an\s+additional\s+time\b/i.test(low) ||
      /\bevery\s+\d+(?:st|nd|rd|th)\s+(?:strike|hit|attack|cast|use|slam)\b/i.test(low) ||
      /\btrigger(?:s|ed)?\b.*\bon\s+(?:hit|crit|kill|block|dodge|ailment|freeze|shock|ignite|stun)\b/i.test(low) ||
      /\bdoes\s+not\s+expire\b/i.test(low) ||
      /\bavoids?\s+all\s+hits\b/i.test(low) ||
      /\bunaffected\s+by\b/i.test(low) ||
      /\bfissures?\s+to\s+branch\b/i.test(low) ||
      /\binflict\s+\d+\s+[a-z]+\s+[a-z]+\b/i.test(low);

    // 1. Aftershock chance (e.g. Echoes of Ferocity: "15% Surpassing chance for Shapeshift Slam Skills you use yourself to cause an Aftershock")
    let m = norm.match(
      /^(\+?-?\d+(?:\.\d+)?)%\s+(?:(surpassing)\s+)?chance\s+(?:for\s+.*?\s+)?to\s+(?:cause|create)\s+an?\s+aftershock\b/i,
    );
    if (m) {
      const val = parseFloat(m[1]);
      effects.push(
        makeEffect("aftershock_chance", "mechanic", val, scopeTags, ["All"], condition, rawLine),
      );
      // Earthbreaker's ordinary overlap is already priced in evaluateSkill.
      forceUnmodeled = !(context.sourceType === "passive" && String(context.sourceId) === "42275");
    }

    // 2. Grants Skill line (modeled utility)
    if (!effects.length && !isComplexUnmodeled) {
      m = norm.match(/^Grants\s+Skill:\s*(?:Level\s+(\d+(?:\.\d+)?)\s+)?(.+)$/i);
      if (m) {
        effects.push(
          makeEffect("grants_skill", "utility", m[1] ? parseFloat(m[1]) : 1, scopeTags, ["All"], condition, rawLine),
        );
      }
    }

    // 3. Base item property lines (if passed directly or via compileItem)
    if (!effects.length && !isComplexUnmodeled) {
      m = norm.match(/^Physical Damage:\s*(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)/i);
      if (m) {
        effects.push(
          makeEffect("flat_phys", "flat", [parseFloat(m[1]), parseFloat(m[2])], scopeTags, ["Physical"], condition, rawLine),
        );
      }
      m = !effects.length && norm.match(/^Chaos Damage:\s*(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)/i);
      if (m) {
        effects.push(
          makeEffect("flat_chaos", "flat", [parseFloat(m[1]), parseFloat(m[2])], scopeTags, ["Chaos"], condition, rawLine),
        );
      }
      m = !effects.length && norm.match(/^Elemental Damage:\s*(.+)$/i);
      if (m) {
        const pairs = [...m[1].matchAll(/(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)/g)];
        for (const p of pairs) {
          effects.push(
            makeEffect("flat_ele", "flat", [parseFloat(p[1]), parseFloat(p[2])], scopeTags, ["Elemental"], condition, rawLine),
          );
        }
      }
      m = !effects.length && norm.match(/^Critical (?:Hit|Strike) Chance:\s*(\d+(?:\.\d+)?)%/i);
      if (m) {
        effects.push(makeEffect("base_crit_chance", "crit", parseFloat(m[1]), scopeTags, ["All"], condition, rawLine));
      }
      m = !effects.length && norm.match(/^Attacks per Second:\s*(\d+(?:\.\d+)?)/i);
      if (m) {
        effects.push(makeEffect("base_aps", "speed", parseFloat(m[1]), scopeTags, ["Attack"], condition, rawLine));
      }
      m = !effects.length && norm.match(/^Armour:\s*(\d+(?:\.\d+)?)/i);
      if (m) {
        effects.push(makeEffect("armour", "defence", parseFloat(m[1]), scopeTags, ["All"], condition, rawLine));
      }
      m = !effects.length && norm.match(/^Evasion(?: Rating)?:\s*(\d+(?:\.\d+)?)/i);
      if (m) {
        effects.push(makeEffect("evasion", "defence", parseFloat(m[1]), scopeTags, ["All"], condition, rawLine));
      }
      m = !effects.length && norm.match(/^Energy Shield:\s*(\d+(?:\.\d+)?)/i);
      if (m) {
        effects.push(makeEffect("max_es", "defence", parseFloat(m[1]), scopeTags, ["All"], condition, rawLine));
      }
      m = !effects.length && norm.match(/^(?:Chance to Block|Block Chance):\s*(\d+(?:\.\d+)?)%/i);
      if (m) {
        effects.push(makeEffect("block_chance", "defence", parseFloat(m[1]), scopeTags, ["All"], condition, rawLine));
      }
      m = !effects.length && norm.match(/^Spirit:\s*(\d+(?:\.\d+)?)/i);
      if (m) {
        effects.push(makeEffect("spirit", "resource", parseFloat(m[1]), scopeTags, ["All"], condition, rawLine));
      }
      m = !effects.length && norm.match(/^(?:Weapon Range|Reload Time):\s*(\d+(?:\.\d+)?)/i);
      if (m) {
        effects.push(makeEffect("weapon_utility", "utility", parseFloat(m[1]), scopeTags, ["All"], condition, rawLine));
      }
    }

    // 4. Flat Added Damage: "Adds X to Y <Type> Damage [to Attacks/Spells/...]"
    if (!effects.length && !isComplexUnmodeled) {
      m = norm.match(
        /(?:Adds\s+|grants\s+)?(\d+(?:\.\d+)?)\s+to\s+(\d+(?:\.\d+)?)\s+(?:Added\s+)?(Physical|Fire|Cold|Lightning|Chaos)\s+Damage\b/i,
      );
      if (m && !/\bthorns\b/i.test(low)) {
        const dt = normalizeSingleTag(m[3]);
        const statMap = {
          Physical: "flat_phys",
          Fire: "flat_fire",
          Cold: "flat_cold",
          Lightning: "flat_lightning",
          Chaos: "flat_chaos",
        };
        effects.push(
          makeEffect(
            statMap[dt] || "flat_phys",
            "flat",
            [parseFloat(m[1]), parseFloat(m[2])],
            scopeTags,
            [dt],
            condition,
            rawLine,
          ),
        );
      }
    }

    // 5. Gain X% of [Type] Damage as Extra [Type] Damage (including "random Element")
    if (!effects.length && !isComplexUnmodeled) {
      m = norm.match(
        /Gain\s+(\d+(?:\.\d+)?)%\s+of\s+(?:(Physical|Fire|Cold|Lightning|Chaos|Elemental)\s+)?Damage\s+as\s+Extra\s+(?:(Physical|Fire|Cold|Lightning|Chaos|Elemental)\s+Damage|Damage\s+of\s+a\s+random\s+Element)\b/i,
      );
      if (m) {
        const targetType = m[3] ? normalizeSingleTag(m[3]) : "Elemental";
        effects.push(
          makeEffect("gain_extra", "extra", parseFloat(m[1]), scopeTags, [targetType], condition, rawLine),
        );
      }
    }

    // 6. Damage Conversion: "X% of Fire Damage Converted to Cold Damage" or "Fire Spells Convert 100% of Fire Damage to Chaos Damage"
    if (!effects.length && !isComplexUnmodeled) {
      m = norm.match(
        /(\d+(?:\.\d+)?)%\s+of\s+(Physical|Fire|Cold|Lightning|Chaos|Elemental)\s+Damage\s+(?:is\s+)?Converted\s+to\s+(Physical|Fire|Cold|Lightning|Chaos|Elemental)\s+Damage\b/i,
      );
      if (!m) {
        m = norm.match(
          /Convert(?:s)?\s+(\d+(?:\.\d+)?)%\s+of\s+(Physical|Fire|Cold|Lightning|Chaos|Elemental)\s+Damage\s+to\s+(Physical|Fire|Cold|Lightning|Chaos|Elemental)\s+Damage\b/i,
        );
      }
      if (m) {
        const fromT = normalizeSingleTag(m[2]);
        const toT = normalizeSingleTag(m[3]);
        effects.push(
          makeEffect("conversion", "mechanic", parseFloat(m[1]), scopeTags, [fromT, toT], condition, rawLine),
        );
      }
    }

    // 7. Damage Taken As: "X% of Physical Damage taken as Fire/Cold/Lightning/Chaos Damage"
    if (!effects.length && !isComplexUnmodeled) {
      m = norm.match(
        /(\d+(?:\.\d+)?)%\s+of\s+(Physical|Fire|Cold|Lightning|Chaos|Elemental)\s+Damage\s+(?:from\s+Hits\s+)?taken\s+as\s+(Physical|Fire|Cold|Lightning|Chaos|Elemental)\s+Damage\b/i,
      );
      if (m) {
        effects.push(
          makeEffect(
            "phys_taken_as",
            "defence",
            parseFloat(m[1]),
            scopeTags,
            [normalizeSingleTag(m[2]), normalizeSingleTag(m[3])],
            condition,
            rawLine,
          ),
        );
      }
    }

    // 8. Penetration: "Damage Penetrates X% [Elemental/Fire/Cold/Lightning/Chaos] Resistance"
    if (!effects.length && !isComplexUnmodeled) {
      m = norm.match(
        /Penetrates?\s+(\d+(?:\.\d+)?)%\s+(?:of\s+Enemy\s+)?(Fire|Cold|Lightning|Elemental|Chaos)?\s*Resistances?\b/i,
      );
      if (m) {
        const dt = m[2] ? [normalizeSingleTag(m[2])] : ["Elemental"];
        effects.push(
          makeEffect("penetration", "penetration", parseFloat(m[1]), scopeTags, dt, condition, rawLine),
        );
      }
    }

    // 9. More / Less Damage (including support text "Supported Skills ... deal X% more/less ... Damage")
    if (!effects.length && !isComplexUnmodeled) {
      m = norm.match(
        /(?:^|\bdeal\s+|\bhave\s+|\bwith\s+)(\d+(?:\.\d+)?)%\s+(more|less)\s+(?:([A-Za-z\s]{0,36}?)\s+)?Damage\b/i,
      );
      if (m && !/\bdamage\s+taken\b/i.test(low)) {
        const sign = m[2].toLowerCase() === "less" ? -1 : 1;
        const val = sign * parseFloat(m[1]);
        const dTypes = extractDamageTypes(m[3] || norm);
        const effScope = uniqueArr([...scopeTags]);
        if (m[3]) {
          for (const w of m[3].trim().split(/\s+/)) {
            const nt = normalizeSingleTag(w);
            if (nt && !DAMAGE_TYPE_SET.has(nt) && !/^(with|hits|ailments|over|time)$/i.test(w)) {
              if (!effScope.includes(nt)) effScope.push(nt);
            }
          }
        }
        effects.push(makeEffect("more_damage", "more", val, effScope, dTypes, condition, rawLine));
      }
    }

    // 10. Rage: Max Rage, Rage on Hit, Rage Regen/Loss
    if (!effects.length && !isComplexUnmodeled) {
      m = norm.match(/^([+-]?\d+(?:\.\d+)?)\s+to\s+Maximum\s+Rage\b/i);
      if (m) {
        effects.push(makeEffect("max_rage", "resource", parseFloat(m[1]), scopeTags, ["All"], condition, rawLine));
      }
      m = !effects.length && norm.match(/(?:Gain|Grant|Grants)\s+(\d+(?:\.\d+)?)\s+Rage\s+on\s+(?:(Melee|Attack)\s+)?Hit\b/i);
      if (m) {
        const sTags = m[2] ? uniqueArr([...scopeTags, normalizeSingleTag(m[2])]) : scopeTags;
        effects.push(makeEffect("rage_on_hit", "resource", parseFloat(m[1]), sTags, ["All"], condition, rawLine));
      }
      m = !effects.length && norm.match(/(?:Regenerate\s+(\d+(?:\.\d+)?)\s+Rage\s+per\s+second|Inherent\s+loss\s+of\s+Rage\s+is\s+(\d+(?:\.\d+)?)%\s+slower|(\d+(?:\.\d+)?)%\s+(?:increased|reduced)\s+Rage\s+(?:Regeneration|Effect|Gained))/i);
      if (m) {
        const val = parseFloat(m[1] || m[2] || m[3]);
        effects.push(makeEffect("rage_sustain", "resource", val, scopeTags, ["All"], condition, rawLine));
      }
    }

    // 11. Critical Hit Chance & Critical Damage Bonus
    if (!effects.length && !isComplexUnmodeled) {
      m = norm.match(/^([+-]?\d+(?:\.\d+)?)%\s+to\s+Critical\s+(?:Hit|Strike)\s+Chance\b/i);
      if (m) {
        effects.push(makeEffect("base_crit_chance", "crit", parseFloat(m[1]), scopeTags, ["All"], condition, rawLine));
      }
      m = !effects.length && norm.match(/(\d+(?:\.\d+)?)%\s+(increased|reduced|more|less)\s+(?:[A-Za-z\s]{0,24}\s+)?Critical\s+(?:Hit|Strike)\s+Chance\b/i);
      if (m) {
        const sign = /reduced|less/i.test(m[2]) ? -1 : 1;
        effects.push(makeEffect("crit_chance", "crit", sign * parseFloat(m[1]), scopeTags, ["All"], condition, rawLine));
      }
      m = !effects.length && norm.match(/(?:^([+-]?\d+(?:\.\d+)?)%\s+to\s+|(\d+(?:\.\d+)?)%\s+(increased|reduced|more|less)\s+)Critical\s+Damage\s+Bonus\b/i);
      if (m) {
        const sign = m[3] && /reduced|less/i.test(m[3]) ? -1 : 1;
        const val = parseFloat(m[1] || m[2]);
        effects.push(makeEffect("crit_damage", "crit", sign * val, scopeTags, ["All"], condition, rawLine));
      }
    }

    // 12. Speeds: Attack Speed, Cast Speed, Skill Speed, Movement Speed, Cooldown Recovery, Reload/Warcry Speed
    if (!effects.length && !isComplexUnmodeled) {
      m = norm.match(/(\d+(?:\.\d+)?)%\s+(increased|reduced|more|less)\s+Attack\s+and\s+Cast\s+Speed\b/i);
      if (m) {
        const sign = /reduced|less/i.test(m[2]) ? -1 : 1;
        const v = sign * parseFloat(m[1]);
        const shared = scopeTags.filter((tag) => tag !== "Attack" && tag !== "Spell");
        effects.push(makeEffect("attack_speed", "speed", v, uniqueArr([...shared, "Attack"]), ["All"], condition, rawLine));
        effects.push(makeEffect("cast_speed", "speed", v, uniqueArr([...shared, "Spell"]), ["All"], condition, rawLine));
      }
      m = !effects.length && norm.match(/(\d+(?:\.\d+)?)%\s+(increased|reduced|more|less)\s+(?:[A-Za-z\s]{0,20}\s+)?Attack\s+Speed\b/i);
      if (m) {
        const sign = /reduced|less/i.test(m[2]) ? -1 : 1;
        effects.push(makeEffect("attack_speed", "speed", sign * parseFloat(m[1]), scopeTags, ["All"], condition, rawLine));
      }
      m = !effects.length && norm.match(/(\d+(?:\.\d+)?)%\s+(increased|reduced|more|less)\s+(?:[A-Za-z\s]{0,20}\s+)?Cast\s+Speed\b/i);
      if (m) {
        const sign = /reduced|less/i.test(m[2]) ? -1 : 1;
        effects.push(makeEffect("cast_speed", "speed", sign * parseFloat(m[1]), scopeTags, ["All"], condition, rawLine));
      }
      m = !effects.length && norm.match(/(\d+(?:\.\d+)?)%\s+(increased|reduced|more|less)\s+(?:[A-Za-z\s]{0,20}\s+)?Skill\s+Speed\b/i);
      if (m) {
        const sign = /reduced|less/i.test(m[2]) ? -1 : 1;
        effects.push(makeEffect("skill_speed", "speed", sign * parseFloat(m[1]), scopeTags, ["All"], condition, rawLine));
      }
      m = !effects.length && norm.match(/(\d+(?:\.\d+)?)%\s+(increased|reduced|more|less)\s+Movement\s+Speed\b/i);
      if (m) {
        const sign = /reduced|less/i.test(m[2]) ? -1 : 1;
        effects.push(makeEffect("movement_speed", "speed", sign * parseFloat(m[1]), scopeTags, ["All"], condition, rawLine));
      }
      m = !effects.length && norm.match(/(\d+(?:\.\d+)?)%\s+(increased|reduced)\s+(?:Cooldown\s+Recovery\s+Rate|(?:Crossbow\s+)?Reload\s+Speed|Warcry\s+Speed|Totem\s+Placement\s+Speed|Curse\s+Activation\s+Speed)\b/i);
      if (m) {
        const sign = /reduced/i.test(m[2]) ? -1 : 1;
        effects.push(makeEffect("cooldown_recovery", "speed", sign * parseFloat(m[1]), scopeTags, ["All"], condition, rawLine));
      }
    }

    // 13. Resistances (Single, Dual, All Elemental, Max Res)
    if (!effects.length && !isComplexUnmodeled) {
      m = norm.match(/^([+-]?\d+(?:\.\d+)?)%\s+to\s+Maximum\s+(Fire|Cold|Lightning|Chaos|all\s+Elemental)\s+Resistances?\b/i);
      if (m) {
        const val = parseFloat(m[1]);
        const target = m[2].toLowerCase();
        const stat = target.includes("all") ? "max_all_res" : `max_${target === "lightning" ? "light" : target}_res`;
        effects.push(makeEffect(stat, "defence", val, scopeTags, ["All"], condition, rawLine));
      }
      m = !effects.length && norm.match(/^([+-]?\d+(?:\.\d+)?)%\s+to\s+all\s+Elemental\s+Resistances?\b/i);
      if (m) {
        effects.push(makeEffect("all_res", "defence", parseFloat(m[1]), scopeTags, ["Elemental"], condition, rawLine));
      }
      m = !effects.length && norm.match(/^([+-]?\d+(?:\.\d+)?)%\s+to\s+(Fire|Cold|Lightning|Chaos)\s+and\s+(Fire|Cold|Lightning|Chaos)\s+Resistances?\b/i);
      if (m) {
        const val = parseFloat(m[1]);
        for (const r of [m[2].toLowerCase(), m[3].toLowerCase()]) {
          const stat = `${r === "lightning" ? "light" : r}_res`;
          effects.push(makeEffect(stat, "defence", val, scopeTags, [normalizeSingleTag(r)], condition, rawLine));
        }
      }
      m = !effects.length && norm.match(/^([+-]?\d+(?:\.\d+)?)%\s+to\s+(Fire|Cold|Lightning|Chaos)\s+Resistance\b/i);
      if (m) {
        const r = m[2].toLowerCase();
        const stat = `${r === "lightning" ? "light" : r}_res`;
        effects.push(makeEffect(stat, "defence", parseFloat(m[1]), scopeTags, [normalizeSingleTag(r)], condition, rawLine));
      }
    }

    // 14. Attributes (+X to Strength / Dexterity / Intelligence / all Attributes / Dual Attributes / % inc Attributes)
    if (!effects.length && !isComplexUnmodeled) {
      m = norm.match(/^([+-]?\d+(?:\.\d+)?)\s+to\s+all\s+Attributes\b/i);
      if (m) {
        effects.push(makeEffect("attribute", "resource", parseFloat(m[1]), scopeTags, ["All"], condition, rawLine));
      }
      m = !effects.length && norm.match(/^([+-]?\d+(?:\.\d+)?)\s+to\s+(Strength|Dexterity|Intelligence)\s+and\s+(Strength|Dexterity|Intelligence)\b/i);
      if (m) {
        const val = parseFloat(m[1]);
        effects.push(makeEffect("attribute", "resource", val, scopeTags, ["All"], condition, rawLine));
        effects.push(makeEffect("attribute", "resource", val, scopeTags, ["All"], condition, rawLine));
      }
      m = !effects.length && norm.match(/^([+-]?\d+(?:\.\d+)?)\s+to\s+(Strength|Dexterity|Intelligence)\b/i);
      if (m) {
        effects.push(makeEffect("attribute", "resource", parseFloat(m[1]), scopeTags, ["All"], condition, rawLine));
      }
      m = !effects.length && norm.match(/^(\d+(?:\.\d+)?)%\s+(increased|reduced)\s+(Strength|Dexterity|Intelligence|Attributes)\b/i);
      if (m) {
        const sign = /reduced/i.test(m[2]) ? -1 : 1;
        const target = /^attributes$/i.test(m[3]) ? "all" : m[3].slice(0, 3).toLowerCase();
        effects.push({ ...makeEffect("inc_attribute", "resource", sign * parseFloat(m[1]), scopeTags, ["All"], condition, rawLine), target });
      }
    }

    // 15. Life, Mana, Spirit, Energy Shield, Armour, Evasion, Defences, Block, Deflection, Regen, Leech, Recoup
    if (!effects.length && !isComplexUnmodeled) {
      m = norm.match(/^([+-]?\d+(?:\.\d+)?)\s+to\s+maximum\s+Life\b/i);
      if (m) effects.push(makeEffect("max_life", "defence", parseFloat(m[1]), scopeTags, ["All"], condition, rawLine));

      m = !effects.length && norm.match(/(\d+(?:\.\d+)?)%\s+(increased|reduced|more|less)\s+maximum\s+Life\b/i);
      if (m) {
        const sign = /reduced|less/i.test(m[2]) ? -1 : 1;
        const value = sign * parseFloat(m[1]);
        effects.push(makeEffect("inc_life", "defence", value, scopeTags, ["All"], condition, rawLine));
        if (/maximum Life, Mana and Energy Shield/i.test(norm)) {
          effects.push(makeEffect("inc_mana", "resource", value, scopeTags, ["All"], condition, rawLine));
          effects.push(makeEffect("max_es", "defence", value, scopeTags, ["All"], condition, rawLine));
        }
      }

      m = !effects.length && norm.match(/^([+-]?\d+(?:\.\d+)?)\s+to\s+maximum\s+Energy\s+Shield\b/i);
      if (m) effects.push(makeEffect("max_es", "defence", parseFloat(m[1]), scopeTags, ["All"], condition, rawLine));

      m = !effects.length && norm.match(/^([+-]?\d+(?:\.\d+)?)\s+to\s+Armour\b/i);
      if (m) effects.push(makeEffect("armour", "defence", parseFloat(m[1]), scopeTags, ["All"], condition, rawLine));

      m = !effects.length && norm.match(/^([+-]?\d+(?:\.\d+)?)\s+to\s+Evasion(?:\s+Rating)?\b/i);
      if (m) effects.push(makeEffect("evasion", "defence", parseFloat(m[1]), scopeTags, ["All"], condition, rawLine));

      // Multi-defence % increases: "Armour, Evasion and Energy Shield", "Armour and Energy Shield", "Evasion and Energy Shield", "Armour and Evasion", "Global Defences"
      m = !effects.length && norm.match(/(\d+(?:\.\d+)?)%\s+(increased|reduced|more|less)\s+(Armour,\s*Evasion\s+and\s+Energy\s+Shield|Armour\s+and\s+Evasion(?:\s+Rating)?|Armour\s+and\s+Energy\s+Shield|Evasion(?:\s+Rating)?\s+and\s+Energy\s+Shield|Global\s+Defences|Defences\s+from\s+Equipped\s+[A-Za-z]+|maximum\s+Energy\s+Shield|Energy\s+Shield|Armour|Evasion(?:\s+Rating)?)\b/i);
      if (m && !/\barmour\s+break\b|\barmour\s+broken\b|\bbreak\s+\d+(?:\.\d+)?%\s+(?:increased|reduced|more|less)\s+armour\b|\brecharge\b/i.test(low)) {
        const sign = /reduced|less/i.test(m[2]) ? -1 : 1;
        const val = sign * parseFloat(m[1]);
        const target = m[3].toLowerCase();
        if (target.includes("armour") || target.includes("defence")) {
          effects.push(makeEffect("armour", "defence", val, scopeTags, ["All"], condition, rawLine));
        }
        if (target.includes("evasion") || target.includes("defence")) {
          effects.push(makeEffect("evasion", "defence", val, scopeTags, ["All"], condition, rawLine));
        }
        if (target.includes("energy shield") || target.includes("defence")) {
          effects.push(makeEffect("max_es", "defence", val, scopeTags, ["All"], condition, rawLine));
        }
      }

      // Mana & Spirit
      m = !effects.length && norm.match(/^([+-]?\d+(?:\.\d+)?)\s+to\s+maximum\s+Mana\b/i);
      if (m) effects.push(makeEffect("max_mana", "resource", parseFloat(m[1]), scopeTags, ["All"], condition, rawLine));

      m = !effects.length && norm.match(/(\d+(?:\.\d+)?)%\s+(increased|reduced)\s+maximum\s+Mana\b/i);
      if (m) {
        const sign = /reduced/i.test(m[2]) ? -1 : 1;
        effects.push(makeEffect("inc_mana", "resource", sign * parseFloat(m[1]), scopeTags, ["All"], condition, rawLine));
      }

      m = !effects.length && norm.match(/^([+-]?\d+(?:\.\d+)?)\s+to\s+Spirit\b/i);
      if (m) effects.push(makeEffect("spirit", "resource", parseFloat(m[1]), scopeTags, ["All"], condition, rawLine));

      m = !effects.length && norm.match(/(\d+(?:\.\d+)?)%\s+(increased|reduced)\s+(?:Mana\s+Regeneration\s+Rate|Spirit|Spirit\s+Reservation\s+Efficiency)\b/i);
      if (m) {
        const sign = /reduced/i.test(m[2]) ? -1 : 1;
        const stat = /spirit/i.test(m[0]) ? "spirit" : "mana_regen";
        effects.push(makeEffect(stat, "resource", sign * parseFloat(m[1]), scopeTags, ["All"], condition, rawLine));
      }

      m = !effects.length && norm.match(/Regenerate\s+(\d+(?:\.\d+)?)(%?)\s+(?:of\s+)?(Life|Mana|Energy\s+Shield)\s+per\s+second\b/i);
      if (m) {
        const target = m[3].toLowerCase();
        const stat = target === "mana" ? "mana_regen" : target === "life" ? "life_regen" : "es_regen";
        const bucket = target === "mana" ? "resource" : "defence";
        effects.push(makeEffect(stat, bucket, parseFloat(m[1]), scopeTags, ["All"], condition, rawLine));
      }

      m = !effects.length && norm.match(/(\d+(?:\.\d+)?)%\s+(increased|reduced|faster)\s+(?:Life\s+Regeneration\s+rate|Energy\s+Shield\s+Recharge\s+Rate|start\s+of\s+Energy\s+Shield\s+Recharge)\b/i);
      if (m) {
        const sign = /reduced/i.test(m[2]) ? -1 : 1;
        const stat = /life/i.test(m[0]) ? "life_regen" : "es_recharge";
        effects.push(makeEffect(stat, "defence", sign * parseFloat(m[1]), scopeTags, ["All"], condition, rawLine));
      }

      // Block / Deflection / Stun & Ailment Threshold / Recoup / Armour applies to Elemental
      m = !effects.length && norm.match(/(?:^([+-]?\d+(?:\.\d+)?)%\s+to\s+|(\d+(?:\.\d+)?)%\s+(increased|reduced)\s+)Block\s+Chance\b/i);
      if (m) {
        const sign = m[3] && /reduced/i.test(m[3]) ? -1 : 1;
        effects.push(makeEffect("block_chance", "defence", sign * parseFloat(m[1] || m[2]), scopeTags, ["All"], condition, rawLine));
      }

      m = !effects.length && norm.match(/(\d+(?:\.\d+)?)%\s+(?:increased|reduced)\s+(?:Deflection\s+Rating|Stun\s+Threshold|(?:Elemental\s+)?Ailment\s+Threshold|Freeze\s+Threshold)\b/i);
      if (m) {
        const sign = /reduced/i.test(m[0]) ? -1 : 1;
        const stat = /deflection/i.test(m[0]) ? "deflection" : /stun/i.test(m[0]) ? "stun_threshold" : "ailment_threshold";
        effects.push(makeEffect(stat, "defence", sign * parseFloat(m[1]), scopeTags, ["All"], condition, rawLine));
      }

      m = !effects.length && norm.match(/Gain\s+Deflection\s+Rating\s+equal\s+to\s+(\d+(?:\.\d+)?)%\s+of\s+Evasion/i);
      if (m) {
        effects.push(makeEffect("deflection", "defence", parseFloat(m[1]), scopeTags, ["All"], condition, rawLine));
      }

      m = !effects.length && norm.match(/^([+-]?\d+(?:\.\d+)?)\s+to\s+(?:Stun|Ailment|Elemental\s+Ailment)\s+Threshold\b/i);
      if (m) {
        effects.push(makeEffect(/ailment/i.test(m[0]) ? "ailment_threshold" : "stun_threshold", "defence", parseFloat(m[1]), scopeTags, ["All"], condition, rawLine));
      }

      m = !effects.length && norm.match(/(\d+(?:\.\d+)?)%\s+of\s+Damage\s+Taken\s+Recouped\s+as\s+(Life|Mana|Energy\s+Shield)\b/i);
      if (m) {
        effects.push(makeEffect("recoup", "defence", parseFloat(m[1]), scopeTags, ["All"], condition, rawLine));
      }

      m = !effects.length && norm.match(/(\d+(?:\.\d+)?)%\s+of\s+Armour\s+also\s+applies\s+to\s+(Elemental|Fire|Cold|Lightning|Chaos)\s+Damage\b/i);
      if (m) {
        effects.push(makeEffect("armour_applies_to_ele", "defence", parseFloat(m[1]), scopeTags, [normalizeSingleTag(m[2])], condition, rawLine));
      }
    }

    // 16. Increased / Reduced Damage (broad PoE 2 phrasing: "X% increased [Type/Scope] Damage [with Hits/Ailments/over Time]")
    if (!effects.length && !isComplexUnmodeled) {
      m = norm.match(
        /(\d+(?:\.\d+)?)%\s+(increased|reduced)\s+(?:([A-Za-z\s]{0,36}?)\s+)?Damage\b/i,
      );
      if (m && !/\bdamage\s+taken\b|\bthorns\b/i.test(low)) {
        const sign = m[2].toLowerCase() === "reduced" ? -1 : 1;
        const val = sign * parseFloat(m[1]);
        const dTypes = extractDamageTypes(m[3] || norm);
        const effScope = uniqueArr([...scopeTags]);
        if (m[3]) {
          for (const w of m[3].trim().split(/\s+/)) {
            const nt = normalizeSingleTag(w);
            if (nt && !DAMAGE_TYPE_SET.has(nt) && !/^(with|hits|ailments|over|time|global)$/i.test(w)) {
              if (!effScope.includes(nt)) effScope.push(nt);
            }
          }
        }
        effects.push(makeEffect("inc_damage", "increased", val, effScope, dTypes, condition, rawLine));
      }
    }

    // 17. Accuracy, Gem Levels, Typed PoE 2 Ailment & Buildup Lowering, Armour Break, Costs, Leech, Charges, AoE, Duration, Utility
    if (!effects.length && !isComplexUnmodeled) {
      m = norm.match(/^([+-]?\d+(?:\.\d+)?)\s+to\s+Accuracy\s+Rating\b/i);
      if (m) effects.push(makeEffect("flat_accuracy", "utility", parseFloat(m[1]), scopeTags, ["All"], condition, rawLine));

      m = !effects.length && norm.match(/(\d+(?:\.\d+)?)%\s+(increased|reduced)\s+(?:Global\s+)?Accuracy\s+Rating\b/i);
      if (m) {
        const sign = /reduced/i.test(m[2]) ? -1 : 1;
        effects.push(makeEffect("inc_accuracy", "utility", sign * parseFloat(m[1]), scopeTags, ["All"], condition, rawLine));
      }

      m = !effects.length && norm.match(/^([+-]?\d+(?:\.\d+)?)\s+to\s+Level\s+of\s+all\s+(.+?)\s+Skills\b/i);
      if (m) {
        const extra = normalizeTags(m[2].split(/\s+/));
        effects.push(makeEffect("gem_level", "utility", parseFloat(m[1]), uniqueArr([...scopeTags, ...extra]), extractDamageTypes(m[2]), condition, rawLine));
      }

      // Defensive ailment/armour-break mitigation on self ("on you" / "taken") — never mix into offensive ailment pools
      const hasAilmentHint = !effects.length && /poison|bleed|ignit|flammab|shock|chill|freez|electrocut|stun|pin|ailment|armour|aggravat|broken/i.test(low);
      const isSelfAilmentDef = hasAilmentHint && /\bon\s+you\b|\binflicted\s+on\s+you\b|\barmour\s+break\s+taken\b/i.test(low);
      if (hasAilmentHint && isSelfAilmentDef) {
        m = norm.match(/(\d+(?:\.\d+)?)%\s+(increased|reduced|more|less)\s+(?:Magnitude|Effect|Duration)\s+of\s+.+\bon\s+you\b|(\d+(?:\.\d+)?)%\s+(reduced|increased)\s+Armour\s+Break\s+taken\b/i);
        if (m) {
          const val = parseFloat(m[1] || m[3]);
          const sign = /reduced|less/i.test(m[2] || m[4] || "") ? -1 : 1;
          effects.push(makeEffect("ailment_mitigation", "defence", sign * val, scopeTags, ["All"], condition, rawLine));
        }
      }

      // 17a. Poison Max Stacks (e.g. Stacking Toxins: "Targets can be affected by +1 of your Poisons at the same time")
      if (hasAilmentHint && !effects.length && !isSelfAilmentDef) {
        m = norm.match(/Targets\s+can\s+be\s+affected\s+by\s+\+?(\d+)\s+(?:additional\s+)?of\s+your\s+Poisons\s+at\s+the\s+same\s+time|\+(\d+)\s+to\s+maximum\s+(?:number\s+of\s+)?Poisons\b|Targets\s+can\s+be\s+affected\s+by\s+an\s+additional\s+Poison\b/i);
        if (m) {
          const val = m[1] ? parseFloat(m[1]) : m[2] ? parseFloat(m[2]) : 1;
          effects.push(makeEffect("max_poisons", "mechanic", val, scopeTags, ["Chaos", "Physical"], condition, rawLine));
        }
      }

      // 17b. Aggravated Bleed (guaranteed & chance)
      if (hasAilmentHint && !effects.length && !isSelfAilmentDef) {
        if (/^Bleeding\s+you\s+inflict(?:\s+on\s+.+?)?\s+is\s+Aggravated\b/i.test(norm)) {
          effects.push(makeEffect("bleed_aggravated", "mechanic", 100, scopeTags, ["Physical"], condition, rawLine));
        } else if ((m = norm.match(/(\d+(?:\.\d+)?)%\s+chance\s+(?:to\s+Aggravate\s+Bleeding|for\s+Bleeding\s+to\s+be\s+Aggravated)\b/i))) {
          effects.push(makeEffect("bleed_aggravate_chance", "mechanic", parseFloat(m[1]), scopeTags, ["Physical"], condition, rawLine));
        }
      }

      // 17c. Cross-damage-type Ailment / Buildup Enablement ("All/Fire/Cold/Lightning/Physical/Chaos Damage can Poison/Bleed/Ignite/Electrocute/Pin")
      if (hasAilmentHint && !effects.length && !isSelfAilmentDef) {
        m = norm.match(/^(?:All|Your|(Fire|Cold|Lightning|Physical|Chaos))\s+Damage(?:\s+from\s+(?:Hits|Attacks|Spells|[A-Za-z]+\s+Spells))?\s+(?:can\s+(?:inflict\s+)?(Poison|Bleed(?:ing)?|Ignite|Shock|Freeze|Chill|Electrocute|Pin)|contributes?\s+to\s+(?:Flammability\s+and\s+)?(Ignite|Flammability|Poison|Bleed(?:ing)?|Electrocute|Freeze|Chill|Shock))/i);
        if (m) {
          const dt = m[1] ? [normalizeSingleTag(m[1])] : ["All"];
          const rawTgt = (m[2] || m[3] || "").toLowerCase();
          const stat = rawTgt.startsWith("poison")
            ? "can_poison"
            : rawTgt.startsWith("bleed")
              ? "can_bleed"
              : rawTgt.startsWith("ignit") || rawTgt.startsWith("flamm")
                ? "can_ignite"
                : rawTgt.startsWith("electro")
                  ? "can_electrocute"
                  : rawTgt.startsWith("pin")
                    ? "can_pin"
                    : rawTgt.startsWith("shock")
                      ? "can_shock"
                      : rawTgt.startsWith("freez")
                        ? "can_freeze"
                        : "can_chill";
          effects.push(makeEffect(stat, "mechanic", 1, scopeTags, dt, condition, rawLine));
        } else if (/\bbuilds?\s+Pin\b/i.test(norm)) {
          effects.push(makeEffect("can_pin", "mechanic", 1, scopeTags, extractDamageTypes(norm), condition, rawLine));
        }
      }

      // 17d. Damaging Ailments deal Damage X% faster/slower
      if (hasAilmentHint && !effects.length && !isSelfAilmentDef) {
        m = norm.match(/(Poisons?|Bleeds?|Bleeding|Ignites?|Damaging\s+Ailments?)\s+(?:you\s+inflict\s+|from\s+Supported\s+Skills\s+)?deals?\s+Damage\s+(\d+(?:\.\d+)?)%\s+(faster|slower)\b/i);
        if (m) {
          const sign = /slower/i.test(m[3]) ? -1 : 1;
          const val = sign * parseFloat(m[2]);
          const tgt = m[1].toLowerCase();
          const stat = tgt.startsWith("poison")
            ? "poison_faster"
            : tgt.startsWith("bleed")
              ? "bleed_faster"
              : tgt.startsWith("ignit")
                ? "ignite_faster"
                : "damaging_ailment_faster";
          const dTypes = tgt.startsWith("poison")
            ? ["Chaos"]
            : tgt.startsWith("bleed")
              ? ["Physical"]
              : tgt.startsWith("ignit")
                ? ["Fire"]
                : ["All"];
          effects.push(makeEffect(stat, "mechanic", val, scopeTags, dTypes, condition, rawLine));
        }
      }

      // 17e. Typed Ailment Magnitude (Damaging + Non-Damaging + Generic, both increased/reduced AND more/less)
      if (hasAilmentHint && !effects.length && !isSelfAilmentDef) {
        m = norm.match(/(\d+(?:\.\d+)?)%\s+(increased|reduced|more|less)\s+(?:(Magnitude|Effect)\s+of\s+(Poison|Poisons|Bleeding|Bleed|Ignite|Ignites|Shock|Chill|Damaging\s+Ailments?|Non-Damaging\s+Ailments?|Ailments?|Elemental\s+Ailments?|Lightning\s+Ailments?|Cold\s+Ailments?|Fire\s+Ailments?|Flammability|Curse|Wither|Exposure|Aura|Blind|Daze|Impale|Fully\s+Broken\s+Armour)(?:\s+you\s+inflict)?|(Poison|Bleed(?:ing)?|Ignite|Shock|Chill|Flammability|Ailment|Damaging\s+Ailment|Non-Damaging\s+Ailment|Curse|Wither|Exposure|Aura|Blind|Daze|Impale|Armour\s+Break)\s+(Magnitude|Effect))\b/i);
        if (m) {
          const isMore = /more|less/i.test(m[2]);
          const sign = /reduced|less/i.test(m[2]) ? -1 : 1;
          const val = sign * parseFloat(m[1]);
          const bucket = isMore ? "more" : "increased";
          const rawKind = (m[4] || m[5] || "").toLowerCase().trim();
          let stat = "ailment_magnitude";
          let dTypes = extractDamageTypes(norm);
          if (rawKind.startsWith("poison")) {
            stat = "poison_magnitude";
            dTypes = ["Chaos", "Physical"];
          } else if (rawKind.startsWith("bleed")) {
            stat = "bleed_magnitude";
            dTypes = ["Physical"];
          } else if (rawKind.startsWith("ignit") || rawKind.startsWith("fire ailment")) {
            stat = "ignite_magnitude";
            dTypes = ["Fire"];
          } else if (rawKind === "flammability") {
            stat = "flammability_magnitude";
            dTypes = ["Fire"];
          } else if (rawKind === "shock" || rawKind.startsWith("lightning ailment")) {
            stat = "shock_magnitude";
            dTypes = ["Lightning"];
          } else if (rawKind === "chill" || rawKind.startsWith("cold ailment")) {
            stat = "chill_magnitude";
            dTypes = ["Cold"];
          } else if (rawKind.startsWith("damaging ailment")) {
            stat = "damaging_ailment_magnitude";
            dTypes = ["All"];
          } else if (rawKind.startsWith("non-damaging ailment")) {
            stat = "non_damaging_ailment_magnitude";
            dTypes = ["All"];
          } else if (rawKind.startsWith("ailment") || rawKind.startsWith("elemental ailment")) {
            stat = "ailment_magnitude";
            dTypes = rawKind.startsWith("elemental") ? ["Elemental"] : ["All"];
          } else if (rawKind.includes("broken armour") || rawKind === "armour break") {
            stat = "broken_armour_effect";
            dTypes = ["Physical"];
          }
          effects.push(makeEffect(stat, bucket, val, scopeTags, dTypes, condition, rawLine));
        }
      }

      // 17f. Typed Ailment Chance (Poison, Bleed, Ignite, Shock, Generic Ailments)
      if (hasAilmentHint && !effects.length && !isSelfAilmentDef) {
        m = norm.match(/(\d+(?:\.\d+)?)%\s+(?:(increased|reduced|more|less)\s+)?(?:chance\s+to\s+(?:inflict\s+|cause\s+)?(Poison|Bleed(?:ing)?|Ignite|Shock|Ailments?|Elemental\s+Ailments?|Blind|Daze|Maim|Pin|Impale|Electrocute)|(Shock|Ignite|Bleed(?:ing)?|Poison|Ailment)\s+Chance)\b/i);
        if (m) {
          const modWord = (m[2] || "").toLowerCase();
          const sign = /reduced|less/i.test(modWord) ? -1 : 1;
          const bucket = /more|less/i.test(modWord) ? "more" : /increased|reduced/i.test(modWord) ? "increased" : "mechanic";
          const tgt = (m[3] || m[4] || "").toLowerCase();
          let stat = "ailment_chance";
          let dTypes = extractDamageTypes(norm);
          if (tgt.startsWith("poison")) {
            stat = "poison_chance";
            dTypes = ["Chaos", "Physical"];
          } else if (tgt.startsWith("bleed")) {
            stat = "bleed_chance";
            dTypes = ["Physical"];
          } else if (tgt.startsWith("ignit")) {
            stat = "ignite_chance";
            dTypes = ["Fire"];
          } else if (tgt.startsWith("shock")) {
            stat = "shock_chance";
            dTypes = ["Lightning"];
          } else if (tgt.startsWith("ailment") || tgt.startsWith("elemental")) {
            stat = "ailment_chance";
          } else {
            stat = "ailment_buildup";
          }
          effects.push(makeEffect(stat, bucket, sign * parseFloat(m[1]), scopeTags, dTypes, condition, rawLine));
        }
      }

      // 17g. Typed Buildup (Freeze, Electrocute, Stun / Heavy Stun, Pin, Immobilisation)
      if (hasAilmentHint && !effects.length && !isSelfAilmentDef) {
        m = norm.match(/(\d+(?:\.\d+)?)%\s+(increased|reduced|more|less)\s+(?:(?:Projectile|Melee|Totem|Heavy|Attack|Spell)\s+)?(Freeze|Electrocute|Electrocution|Stun|Heavy\s+Stun|Pin|Immobilisation|Daze)\s+Buildup\b/i);
        if (m) {
          const isMore = /more|less/i.test(m[2]);
          const sign = /reduced|less/i.test(m[2]) ? -1 : 1;
          const bucket = isMore ? "more" : "increased";
          const tgt = m[3].toLowerCase();
          let stat = "ailment_buildup";
          let dTypes = ["All"];
          if (tgt === "freeze") {
            stat = "freeze_buildup";
            dTypes = ["Cold"];
          } else if (tgt.startsWith("electro")) {
            stat = "electrocute_buildup";
            dTypes = ["Lightning"];
          } else if (tgt.includes("stun")) {
            stat = "stun_buildup";
            dTypes = ["Physical"];
          } else if (tgt === "pin") {
            stat = "pin_buildup";
            dTypes = ["Physical"];
          }
          effects.push(makeEffect(stat, bucket, sign * parseFloat(m[1]), scopeTags, dTypes, condition, rawLine));
        }
      }

      // 17h. Armour Break (% increased/more Armour Break, Break X% of Hit Damage, Break X Armour, Armour Break Duration)
      if (hasAilmentHint && !effects.length && !isSelfAilmentDef) {
        m = norm.match(/Break\s+(\d+(?:\.\d+)?)%\s+(increased|reduced|more|less)\s+Armour\b|(\d+(?:\.\d+)?)%\s+(increased|reduced|more|less)\s+Armour\s+Break(?!\s+Duration)\b|Break\s+Armour\s+equal\s+to\s+(\d+(?:\.\d+)?)%\s+of\s+(?:Physical\s+)?(?:Hit\s+)?Damage\b|Break\s+(\d+(?:\.\d+)?)\s+Armour\b/i);
        if (m) {
          const val = parseFloat(m[1] || m[3] || m[5] || m[6]);
          const modWord = (m[2] || m[4] || "").toLowerCase();
          const sign = /reduced|less/i.test(modWord) ? -1 : 1;
          const bucket = /more|less/i.test(modWord) ? "more" : /increased|reduced/i.test(modWord) ? "increased" : "mechanic";
          const stat = m[5] ? "armour_break_pct_hit" : m[6] ? "armour_break_flat" : "armour_break";
          effects.push(makeEffect(stat, bucket, sign * val, scopeTags, ["Physical"], condition, rawLine));
        }
      }

      // 17i. Typed Ailment Duration (Poison, Bleed, Ignite, Shock, Chill, Freeze, Damaging Ailments, Generic Ailments)
      if (hasAilmentHint && !effects.length && !isSelfAilmentDef) {
        m = norm.match(/(\d+(?:\.\d+)?)%\s+(increased|reduced|more|less)\s+(?:Duration\s+of\s+(Poisons?|Bleed(?:ing)?|Ignites?|Shock|Chill|Freeze|Damaging\s+Ailments?|Elemental\s+Ailments?|Ailments?|Ignite,\s*Shock\s+and\s+Chill)(?:\s+you\s+inflict|\s+on\s+Enemies)?|(Poison|Bleed(?:ing)?|Ignite|Shock|Chill(?:\s+and\s+Freeze)?|Freeze|Electrocution|Pin|Armour\s+Break|Ailment|Damaging\s+Ailment)\s+Duration(?:\s+on\s+Enemies)?)\b/i);
        if (m) {
          const isMore = /more|less/i.test(m[2]);
          const sign = /reduced|less/i.test(m[2]) ? -1 : 1;
          const bucket = isMore ? "more" : "increased";
          const tgt = (m[3] || m[4] || "").toLowerCase();
          let stat = "ailment_duration";
          let dTypes = ["All"];
          if (tgt.startsWith("poison")) {
            stat = "poison_duration";
            dTypes = ["Chaos", "Physical"];
          } else if (tgt.startsWith("bleed")) {
            stat = "bleed_duration";
            dTypes = ["Physical"];
          } else if (tgt === "ignite" || tgt === "ignites") {
            stat = "ignite_duration";
            dTypes = ["Fire"];
          } else if (tgt === "shock") {
            stat = "shock_duration";
            dTypes = ["Lightning"];
          } else if (tgt.startsWith("chill")) {
            stat = "chill_duration";
            dTypes = ["Cold"];
          } else if (tgt === "freeze") {
            stat = "freeze_duration";
            dTypes = ["Cold"];
          } else if (tgt.startsWith("damaging")) {
            stat = "damaging_ailment_duration";
          } else if (tgt.startsWith("electroc")) {
            stat = "electrocute_duration";
            dTypes = ["Lightning"];
          } else if (tgt === "pin") {
            stat = "pin_duration";
            dTypes = ["Physical"];
          } else if (tgt === "armour break") {
            stat = "armour_break_duration";
            dTypes = ["Physical"];
          }
          effects.push(makeEffect(stat, bucket, sign * parseFloat(m[1]), scopeTags, dTypes, condition, rawLine));
        }
      }

      m = !effects.length && norm.match(/Add\s+(\d+(?:\.\d+)?)%\s+of\s+maximum\s+Energy\s+Shield\s+to\s+your\s+(?:Stun|Ailment)\s+Threshold\b/i);
      if (m) {
        effects.push(makeEffect(/ailment/i.test(m[0]) ? "ailment_threshold" : "stun_threshold", "defence", parseFloat(m[1]), scopeTags, ["All"], condition, rawLine));
      }

      m = !effects.length && norm.match(/(\d+(?:\.\d+)?)%\s+(increased|reduced|more|less)\s+(?:[A-Za-z\s-]{0,24}\s+)?Area\s+of\s+Effect\b/i);
      if (m) {
        const sign = /reduced|less/i.test(m[2]) ? -1 : 1;
        effects.push(makeEffect("aoe", "utility", sign * parseFloat(m[1]), scopeTags, ["All"], condition, rawLine));
      }

      m = !effects.length && norm.match(/(\d+(?:\.\d+)?)%\s+(increased|reduced|more|less)\s+(?:[A-Za-z\s-]{0,24}\s+)?Duration\b/i);
      if (m) {
        const sign = /reduced|less/i.test(m[2]) ? -1 : 1;
        effects.push(makeEffect("duration", "utility", sign * parseFloat(m[1]), scopeTags, ["All"], condition, rawLine));
      }

      m = !effects.length && norm.match(/(\d+(?:\.\d+)?)%\s+(increased|reduced|more|less)\s+(?:(?:Mana|Life)\s+Cost(?:\s+Efficiency)?|Reservation\s+Efficiency)\b/i);
      if (m) {
        const sign = /reduced|less/i.test(m[2]) ? -1 : 1;
        effects.push(makeEffect("cost_efficiency", "resource", sign * parseFloat(m[1]), scopeTags, ["All"], condition, rawLine));
      }

      m = !effects.length && norm.match(/Recover\s+(\d+(?:\.\d+)?)%\s+of\s+maximum\s+(Life|Mana|Energy\s+Shield)\s+on\s+(Kill|Block|Hit)\b/i);
      if (m) {
        const kind = /shield/i.test(m[2]) ? "es" : m[2].toLowerCase();
        const event = m[3].toLowerCase();
        effects.push({
          ...makeEffect(kind + "_on_" + event, "resource", parseFloat(m[1]), scopeTags, ["All"], condition, rawLine),
          unit: "percent_max", event,
        });
      }

      m = !effects.length && norm.match(/(?:(\d+(?:\.\d+)?)%\s+of\s+(?:[A-Za-z\s]+\s+)?Damage\s+Leeched\s+as\s+(Life|Mana)|(\d+(?:\.\d+)?)%\s+(?:increased|reduced)\s+(?:amount\s+of\s+)?(?:Life|Mana)\s+Leeched)/i);
      if (m) {
        effects.push(makeEffect("leech", "resource", parseFloat(m[1] || m[3]), scopeTags, ["All"], condition, rawLine));
      }

      m = !effects.length && norm.match(/(?:Gain\s+(\d+(?:\.\d+)?)\s+(Life|Mana)\s+(?:per\s+Enemy\s+Killed|on\s+Hit)|(\d+(?:\.\d+)?)\s+(Life|Mana)\s+gained\s+(?:per\s+enemy\s+killed|on\s+Hit))/i);
      if (m) {
        const kind = (m[2] || m[4] || "").toLowerCase();
        effects.push(makeEffect(kind + (/killed/i.test(m[0]) ? "_on_kill" : "_on_hit"), "resource", parseFloat(m[1] || m[3]), scopeTags, ["All"], condition, rawLine));
      }

      m = !effects.length && norm.match(/^([+-]?\d+(?:\.\d+)?)\s+to\s+Maximum\s+(Power|Frenzy|Endurance)\s+Charges?\b/i);
      if (m) {
        effects.push(makeEffect("max_charges", "resource", parseFloat(m[1]), scopeTags, ["All"], condition, rawLine));
      }

      m = !effects.length && norm.match(/(\d+(?:\.\d+)?)%\s+(increased|reduced)\s+(?:Life\s+Flask|Mana\s+Flask|Flask|Charm)\s+(?:Charges\s+gained|Recovery|Effect|Duration)\b/i);
      if (m) {
        const sign = /reduced/i.test(m[2]) ? -1 : 1;
        effects.push(makeEffect("flask_utility", "utility", sign * parseFloat(m[1]), scopeTags, ["All"], condition, rawLine));
      }

      m = !effects.length && norm.match(/(\d+(?:\.\d+)?)%\s+(increased|reduced)\s+(?:Projectile\s+Speed|Item\s+Rarity|Light\s+Radius|Minion\s+Maximum\s+Life|Totem\s+Life|Presence\s+Area|Thorns\s+Damage)\b/i);
      if (m) {
        const sign = /reduced/i.test(m[2]) ? -1 : 1;
        effects.push(makeEffect("utility", "utility", sign * parseFloat(m[1]), scopeTags, ["All"], condition, rawLine));
      }

      m = !effects.length && norm.match(/(\d+(?:\.\d+)?)\s+to\s+(\d+(?:\.\d+)?)\s+(?:Physical\s+)?Thorns\s+damage\b/i);
      if (m) {
        effects.push(makeEffect("thorns", "defence", [parseFloat(m[1]), parseFloat(m[2])], scopeTags, ["Physical"], condition, rawLine));
      }
    }

    if (weaponTags.length > 0 && effects.length > 0) {
      for (const eff of effects) {
        if (
          eff.bucket === "flat" ||
          eff.bucket === "increased" ||
          eff.bucket === "more" ||
          eff.bucket === "speed" ||
          eff.bucket === "crit" ||
          eff.bucket === "penetration" ||
          eff.bucket === "extra" ||
          eff.bucket === "mechanic"
        ) {
          eff.scopeTags = uniqueArr([...eff.scopeTags, ...weaponTags]);
        }
      }
    }

    const unmodeled =
      forceUnmodeled || effects.length === 0
        ? classifyUnmodeledLine(rawLine, context)
        : null;

    return {
      effects,
      provides,
      consumes,
      requires: req,
      unmodeled,
    };
  }

  // =========================================================================
  // 5. compilePassiveNode(node)
  // =========================================================================

  function compilePassiveNode(node, tagsData) {
    if (!node || typeof node !== "object") {
      return {
        entityType: "passive",
        id: "passive:unknown",
        name: "Unknown Passive",
        tags: [],
        effects: [],
        provides: [],
        consumes: [],
        requires: emptyRequires(),
        unmodeled: [],
      };
    }

    const id = String(node.id ?? node.hash ?? node.name ?? node.n ?? "unknown");
    const name = String(
      (Array.isArray(node.d) ? node.d[0] : null) ??
        node.name ??
        node.n ??
        `Node ${id}`,
    );
    const rawStats = Array.isArray(node.d) && Array.isArray(node.d[1])
      ? node.d[1]
      : Array.isArray(node.stats)
        ? node.stats
        : Array.isArray(node.s)
          ? node.s
          : [];
    const kind = String(node.k || node.kind || "small");
    const isKeystone = kind === "key" || kind === "keystone";

    const effects = [];
    const provides = [];
    const consumes = [];
    const requires = emptyRequires();
    const unmodeled = [];
    const tagBag = [];

    for (const line of rawStats) {
      const parsed = compileStatLine(line, {
        sourceType: "passive",
        sourceId: id,
        sourceName: name,
        set:node.set,
        isKeystone,
      });
      effects.push(...parsed.effects);
      provides.push(...parsed.provides);
      consumes.push(...parsed.consumes);
      mergeRequires(requires, parsed.requires);
      if (parsed.unmodeled) unmodeled.push(parsed.unmodeled);
      for (const eff of parsed.effects) {
        tagBag.push(...eff.scopeTags);
        for (const dt of eff.damageTypes) {
          if (dt !== "All") tagBag.push(dt);
        }
      }
      tagBag.push(...parsed.requires.skillTags, ...parsed.requires.weaponTags);
    }

    return {
      entityType: "passive",
      id,
      name,
      tags: normalizeTags(tagBag, tagsData),
      effects,
      provides: uniqueArr(provides),
      consumes: uniqueArr(consumes),
      requires,
      unmodeled,
    };
  }

  // =========================================================================
  // 6. Gem Index Cache, compileSupport & compileSkillGroup
  // =========================================================================

  const _gemIndexCache = new WeakMap();

  function getGemIndex(gemCurvesData) {
    if (!gemCurvesData || typeof gemCurvesData !== "object") return null;
    if (_gemIndexCache.has(gemCurvesData)) return _gemIndexCache.get(gemCurvesData);
    const list = Array.isArray(gemCurvesData)
      ? gemCurvesData
      : Array.isArray(gemCurvesData.gems)
        ? gemCurvesData.gems
        : Object.values(gemCurvesData);
    const byName = new Map();
    const byId = new Map();
    for (const g of list) {
      if (!g || typeof g !== "object") continue;
      const nm = String(g.name || "").trim();
      const id = String(g.id || "").trim();
      if (nm) {
        const key = nm.toLowerCase();
        if (!byName.has(key)) byName.set(key, g);
        // Also index stripped Roman numeral base name fallback only if not already occupied
      }
      if (id) byId.set(id.toLowerCase(), g);
    }
    const index = { byName, byId };
    _gemIndexCache.set(gemCurvesData, index);
    return index;
  }

  function lookupGem(nameOrObj, gemCurvesData) {
    if (!nameOrObj) return null;
    if (typeof nameOrObj === "object" && !Array.isArray(nameOrObj)) return nameOrObj;
    const rawName = Array.isArray(nameOrObj) ? String(nameOrObj[0] || "") : String(nameOrObj);
    const idx = getGemIndex(gemCurvesData);
    if (!idx) return null;
    const key = rawName.trim().toLowerCase();
    return (
      idx.byName.get(key) ||
      idx.byId.get(key) ||
      idx.byName.get(key.replace(/\s+support$/i, "")) ||
      null
    );
  }

  function extractSkillTypeSignals(gemMeta) {
    const provides = [];
    const consumes = [];
    const skillTypes = Array.isArray(gemMeta?.skillTypes) ? gemMeta.skillTypes : [];
    const constStats = gemMeta?.constantStats && typeof gemMeta.constantStats === "object"
      ? Object.keys(gemMeta.constantStats)
      : [];
    const statIds = Array.isArray(gemMeta?.statLines)
      ? gemMeta.statLines.map((s) => String(s?.stat || "")).join(" ")
      : "";
    const allTokens = `${skillTypes.join(" ")} ${constStats.join(" ")} ${statIds}`.toLowerCase();

    // SkillType & constantStats -> canonical provides
    if (skillTypes.some((t) => /^(Bear|Wolf|Werewolf|Wyvern|Shapeshift)$/i.test(t))) {
      provides.push("shapeshifted");
    }
    if (/armour_broken|armour_break/i.test(allTokens)) provides.push("armour_break");
    if (/empowersotherskill/i.test(allTokens)) provides.push("empowered_attack");
    if (/causesburning|ignite_chance|flammability/i.test(allTokens)) provides.push("ignite");
    if (/chillingarea|chill_effect|nonhitchill/i.test(allTokens)) provides.push("chill");
    if (/freeze_multiplier|freeze_buildup/i.test(allTokens)) provides.push("freeze");
    if (/shock_chance|shock_effect/i.test(allTokens)) provides.push("shock");
    if (/appliesbleed|bleed_chance/i.test(allTokens)) provides.push("bleed");
    if (/appliespoison|poison_chance/i.test(allTokens)) provides.push("poison");
    if (/activeblock|block_chance/i.test(allTokens)) provides.push("block");
    if (/generatescharges/i.test(allTokens)) {
      if (/power/i.test(allTokens)) provides.push("power_charge");
      if (/frenzy/i.test(allTokens)) provides.push("frenzy_charge");
      if (/endurance|igneous|magma/i.test(allTokens)) provides.push("endurance_charge");
      if (!/power|frenzy|endurance|igneous|magma/i.test(allTokens)) {
        provides.push("endurance_charge");
      }
    }
    if (/gain_x_rage|rage_on/i.test(allTokens)) provides.push("rage_gen");
    if (/combostacking|combo_stacks/i.test(allTokens)) provides.push("combo");

    // SkillType & statIds -> canonical consumes
    if (/consumesrage|rageforged_consumes/i.test(allTokens)) consumes.push("rage");
    if (/consumesfullybrokenarmour/i.test(allTokens)) consumes.push("armour_break");
    if (/consumespowercharges/i.test(allTokens)) consumes.push("power_charge");
    if (/consumesfrenzycharges/i.test(allTokens)) consumes.push("frenzy_charge");
    if (/consumesendurancecharges/i.test(allTokens)) consumes.push("endurance_charge");
    if (/skillconsumesfreeze/i.test(allTokens)) consumes.push("freeze");
    if (/skillconsumesshock/i.test(allTokens)) consumes.push("shock");
    if (/skillconsumesignite/i.test(allTokens)) consumes.push("ignite");
    if (/skillconsumesbleeding/i.test(allTokens)) consumes.push("bleed");
    if (/skillconsumespoison/i.test(allTokens)) consumes.push("poison");
    if (/skillconsumesdazed/i.test(allTokens)) consumes.push("daze");
    if (/consumesinfusion/i.test(allTokens)) consumes.push("infusion");
    if (/culmination|combo_expended/i.test(allTokens)) consumes.push("combo");

    return {
      provides: uniqueArr(provides),
      consumes: uniqueArr(consumes),
    };
  }

  // Split PoB/gem-curves support text using " / " cleanly:
  // "Supported Skills spend 10 Rage if possible to / deal 35% more Damage" -> single joined sentence
  // "Supported Skills can gain up to 10 Combo / Supported Skills expend all Combo on use" -> two lines
  function splitGemStatText(rawText) {
    const s = String(rawText || "").trim();
    if (!s) return [];
    const parts = s.split(/\s*\/\s*/).map((p) => p.trim()).filter(Boolean);
    if (parts.length <= 1) return parts;
    const merged = [];
    for (const p of parts) {
      if (
        merged.length > 0 &&
        !/^(?:Supported\s+Skills|Ignites?|Hits?|Attacks?|Spells?|Enemies|Gain|Grants?|Cannot|Triggers?|Projectiles?|[+-]?\d)/i.test(
          p,
        )
      ) {
        merged[merged.length - 1] = `${merged[merged.length - 1]} ${p}`.replace(/\s+/g, " ");
      } else {
        merged.push(p);
      }
    }
    return merged;
  }

  function extractRequireSkillTags(requireSkillTypes) {
    if (!Array.isArray(requireSkillTypes)) return [];
    const out = [];
    for (const t of requireSkillTypes) {
      if (!t || SKILL_TYPE_BOOLEAN_OPS.has(t) || /^SupportedBy/i.test(t)) continue;
      if (/^(?:Hit|DamageOverTime|GeneratesCharges|HasReservation|UsableWhileMoving|Triggerable|Totemable|Multicastable|Cascadable|Invokable|AttackInPlace)$/i.test(t)) {
        continue;
      }
      const norm = normalizeSingleTag(t);
      if (norm) out.push(norm);
    }
    return uniqueArr(out);
  }

  function compileSupport(supportNameOrMeta, gemCurvesData, tagsData) {
    const meta = lookupGem(supportNameOrMeta, gemCurvesData);
    const isTuple = Array.isArray(supportNameOrMeta);
    const name = String(
      meta?.name ||
        (isTuple ? supportNameOrMeta[0] : typeof supportNameOrMeta === "string" ? supportNameOrMeta : supportNameOrMeta?.name) ||
        "Unknown Support",
    );
    const id = String(meta?.id || slugId("support", name));

    const rawTags = [];
    if (Array.isArray(meta?.tags)) rawTags.push(...meta.tags);
    if (isTuple && typeof supportNameOrMeta[2] === "string") {
      rawTags.push(...supportNameOrMeta[2].split(/,\s*/));
    }
    const tags = normalizeTags(rawTags, tagsData);

    const effects = [];
    const provides = [];
    const consumes = [];
    const requires = emptyRequires();
    const unmodeled = [];

    if (meta?.requireSkillTypes) {
      requires.skillTags = uniqueArr([...requires.skillTags, ...extractRequireSkillTags(meta.requireSkillTypes)]);
    }

    const signals = extractSkillTypeSignals(meta);
    provides.push(...signals.provides);
    consumes.push(...signals.consumes);

    const statLines = Array.isArray(meta?.statLines) ? meta.statLines : [];
    for (const entry of statLines) {
      const text = typeof entry === "string" ? entry : entry?.text || "";
      const splitLines = splitGemStatText(text);
      for (const line of splitLines) {
        const parsed = compileStatLine(line, {
          sourceType: "support",
          sourceId: id,
          sourceName: name,
        });
        effects.push(...parsed.effects);
        provides.push(...parsed.provides);
        consumes.push(...parsed.consumes);
        mergeRequires(requires, parsed.requires);
        if (parsed.unmodeled) unmodeled.push(parsed.unmodeled);
      }
    }

    return {
      entityType: "support",
      id,
      name,
      tags,
      effects,
      provides: uniqueArr(provides),
      consumes: uniqueArr(consumes),
      requires,
      unmodeled,
    };
  }

  // Trigger detection remains separate. Non-trigger Meta gems own their
  // sockets but must never start an energy loop.
  function activeIndex(group,hasMetaRule,trigger=triggerIndex(group)) {
    if (trigger>=0) return trigger;
    if (!Array.isArray(group) || group.length<2) return 0;
    return Math.max(0,group.findIndex(hasMetaRule));
  }

  function primarySocket(group,curves) {
    return activeIndex(group,g=>lookupGem(g,curves)?.additionalGrantedEffects?.some(e=>e.support));
  }

  function compileSkillGroup(skillGroup, gemCurvesData, tagsData) {
    let activeRef = null;
    let supportRefs = [];

    if (Array.isArray(skillGroup)) {
      const primary = primarySocket(skillGroup,gemCurvesData);
      activeRef = skillGroup[primary] || null;
      supportRefs = skillGroup.filter((g, i) => g && i !== primary);
    } else if (skillGroup && typeof skillGroup === "object") {
      if (skillGroup.gemType === "active" || skillGroup.grantedEffectId || skillGroup.skillClass) {
        activeRef = skillGroup;
        supportRefs = Array.isArray(skillGroup.supports) ? skillGroup.supports : [];
      } else {
        activeRef = skillGroup.active || skillGroup.skill || skillGroup.name || null;
        supportRefs = Array.isArray(skillGroup.supports) ? skillGroup.supports : [];
      }
    } else if (typeof skillGroup === "string") {
      activeRef = skillGroup;
    }

    const activeMeta = lookupGem(activeRef, gemCurvesData);
    const activeName = String(
      activeMeta?.name ||
        (typeof activeRef === "string" ? activeRef : activeRef?.name) ||
        "Unknown Skill",
    );
    const id = String(activeMeta?.id || slugId("skill", activeName));

    const tagBag = [];
    if (Array.isArray(activeMeta?.tags)) tagBag.push(...activeMeta.tags);
    if (activeMeta?.skillClass) tagBag.push(activeMeta.skillClass);
    if (Array.isArray(activeMeta?.skillTypes)) {
      for (const st of activeMeta.skillTypes) {
        const low = String(st || "").toLowerCase();
        if (
          Object.prototype.hasOwnProperty.call(CANONICAL_TAG_ALIASES, low) ||
          /^(Attack|Spell|Melee|Projectile|Area|Slam|Strike|Shapeshift|Bear|Wolf|Werewolf|Wyvern|Fire|Cold|Lightning|Chaos|Physical|Minion|Totem|Trap|Trigger|Channel|Buff|Warcry|Aura|Curse|Mark|Duration|Nova|Travel|Movement|ShieldSkill|Hazard|Banner|Companion|Payoff|Detonator)$/i.test(
            st,
          )
        ) {
          tagBag.push(st);
        }
      }
    }
    if (Array.isArray(activeRef?.tags)) tagBag.push(...activeRef.tags);

    const effects = [];
    const provides = [];
    const consumes = [];
    const requires = emptyRequires();
    const unmodeled = [];

    // Weapon requirements from active gem
    if (Array.isArray(activeMeta?.weaponTypes)) {
      for (const wt of activeMeta.weaponTypes) {
        requires.weaponTags.push(...expandWeaponTypeTags(wt));
      }
    }
    if (Array.isArray(activeRef?.weaponTags)) {
      requires.weaponTags.push(...normalizeTags(activeRef.weaponTags, tagsData));
    }

    const signals = extractSkillTypeSignals(activeMeta);
    provides.push(...signals.provides);
    consumes.push(...signals.consumes);

    // Active gem statLines (if any)
    if (Array.isArray(activeMeta?.statLines)) {
      for (const entry of activeMeta.statLines) {
        const text = typeof entry === "string" ? entry : entry?.text || "";
        for (const line of splitGemStatText(text)) {
          const parsed = compileStatLine(line, {
            sourceType: "skill",
            sourceId: id,
            sourceName: activeName,
            set:skillGroup?.weaponSet, skillPart:skillGroup?.skillPart,
          });
          effects.push(...parsed.effects);
          provides.push(...parsed.provides);
          consumes.push(...parsed.consumes);
          mergeRequires(requires, parsed.requires);
          if (parsed.unmodeled) unmodeled.push(parsed.unmodeled);
        }
      }
    }

    // Compile linked supports & union tags / provides / consumes / effects / unmodeled
    const compiledSupports = [];
    const eventKind = triggerKind(activeName);
    const triggeredSkills = [];
    for (const supRef of supportRefs) {
      const link = eventKind && lookupGem(supRef, gemCurvesData);
      if (link && link.gemType === "active") {
        triggeredSkills.push(link.name);
        continue;
      }
      const supIR = compileSupport(supRef, gemCurvesData, tagsData);
      compiledSupports.push(supIR);
      effects.push(...supIR.effects);
      provides.push(...supIR.provides);
      consumes.push(...supIR.consumes);
      // Merge support resource requirements (not overwriting active weapon requirements)
      requires.resources = uniqueArr([...requires.resources, ...supIR.requires.resources]);
      requires.states = uniqueArr([...requires.states, ...supIR.requires.states]);
      unmodeled.push(...supIR.unmodeled);
      // Supports that add damage/trigger/buff tags can enrich skill tags cleanly (exclude generic Conditional)
      for (const t of supIR.tags) {
        if (t === "Trigger" || t === "Duration") tagBag.push(t);
      }
    }

    const normalizedTags = normalizeTags(tagBag, tagsData);
    // Ensure animal form tags imply Shapeshift
    if (normalizedTags.some((t) => SHAPESHIFT_FORM_TAGS.has(t)) && !normalizedTags.includes("Shapeshift")) {
      normalizedTags.push("Shapeshift");
      provides.push("shapeshifted");
    }

    requires.weaponTags = uniqueArr(requires.weaponTags);

    return {
      entityType: "skill",
      id,
      name: activeName,
      tags: normalizedTags,
      effects,
      provides: uniqueArr(provides),
      consumes: uniqueArr(consumes),
      requires,
      unmodeled,
      supports: compiledSupports,
      ...(eventKind ? { trigger: { eventKind, triggerName: activeName, triggeredSkills } } : {}),
    };
  }

  // =========================================================================
  // 7. compileItem(itemObjOrText, affixesData)
  // =========================================================================

  function normalizeSlot(raw) {
    if (!raw) return undefined;
    const low = String(raw).trim().toLowerCase();
    if (UNSAFE_KEYS.has(low)) return undefined;
    if (Object.prototype.hasOwnProperty.call(SLOT_ALIASES, low)) {
      return SLOT_ALIASES[low];
    }
    const rules=typeof AtlasTreeRules!=="undefined" ? AtlasTreeRules :
      typeof require==="function" ? require("./model.js") : null;
    return rules ? rules.canonicalGearSlot(raw) : String(raw).trim();
  }

  function inferSlotFromClassOrBase(itemClass, baseType) {
    const s = `${itemClass || ""} ${baseType || ""}`.toLowerCase();
    if (!s.trim()) return undefined;
    if (/helmet|helm|cap|mask|crown|tiara|visor|circlet|greathelm/.test(s)) return "Helmet";
    if (/body armour|body armor|cuirass|raiment|garb|robe|plate|mail|coat|jacket|mantle|vestments/.test(s)) return "Body armour";
    if (/gloves|gauntlets|mitts|wraps|cuffs|bracers/.test(s)) return "Gloves";
    if (/boots|greaves|sabatons|shoes|sandals|leggings|cuisses/.test(s)) return "Boots";
    if (/amulet|talisman/.test(s) && !/alpha talisman|ashbark|voltfang|wildwood|wingbeat|vicious talisman/.test(s)) {
      if (/amulet/.test(s)) return "Amulet";
    }
    if (/amulet/.test(s)) return "Amulet";
    if (/ring|signet/.test(s)) return "Ring I";
    if (/belt|sash|chain/.test(s) && !/chainmail/.test(s)) return "Belt";
    if (/shield|buckler|targe|focus|quiver/.test(s)) return "Offhand I";
    if (/charm/.test(s)) return "Charm I";
    if (/flask/.test(s)) return "Flask I";
    if (/jewel/.test(s)) return "Jewel";
    if (/mace|maul|club|sledge|hammer|axe|sword|blade|bow|crossbow|quarterstaff|staff|wand|sceptre|spear|flail|claw|dagger|talisman/.test(s)) {
      return "Weapon I";
    }
    return undefined;
  }

  function parseRawItemText(text, slotHint) {
    const lines = String(text || "")
      .replace(/\r\n/g, "\n")
      .split("\n")
      .map((l) => l.trim());

    let itemClass = "";
    let rarity = "Rare";
    let name = "";
    let baseType = "";
    const modLines = [];
    const headerLines = [];

    // Separate sections by "--------" if Ctrl+C format, otherwise parse PoB sequential format
    const hasSeparators = lines.some((l) => /^-{3,}$/.test(l));
    let inHeaderNameBlock = true;
    const nameCandidates = [];

    for (const line of lines) {
      if (!line) continue;
      if (/^-{3,}$/.test(line)) {
        inHeaderNameBlock = false;
        continue;
      }
      if (/^Item Class:\s*/i.test(line)) {
        itemClass = line.replace(/^Item Class:\s*/i, "").trim();
        continue;
      }
      if (/^Rarity:\s*/i.test(line)) {
        rarity = line.replace(/^Rarity:\s*/i, "").trim();
        continue;
      }
      // Check if it's a property line (Weapon stats, Armour, Requirements, Item Level, Quality, Sockets, Implicits)
      if (
        /^(?:Physical Damage|Elemental Damage|Chaos Damage|Critical (?:Hit|Strike) Chance|Attacks per Second|Armour|Evasion(?: Rating)?|Energy Shield|Chance to Block|Block Chance|Spirit|Weapon Range|Reload Time):/i.test(
          line,
        )
      ) {
        inHeaderNameBlock = false;
        headerLines.push(line);
        continue;
      }
      if (FLAVOR_OR_META_RX.test(stripPobTags(line))) {
        if (/^(?:Item Level|Quality|LevelReq|Requires|Implicits|Sockets|Unique ID|Variant):/i.test(line)) {
          inHeaderNameBlock = false;
        }
        continue;
      }

      if (inHeaderNameBlock && nameCandidates.length < 2 && !/[+%0-9]/.test(line)) {
        nameCandidates.push(line);
        if (!hasSeparators && nameCandidates.length >= 2) {
          inHeaderNameBlock = false;
        }
        continue;
      }

      inHeaderNameBlock = false;
      modLines.push(line);
    }

    if (nameCandidates.length >= 2) {
      name = nameCandidates[0];
      baseType = nameCandidates[1];
    } else if (nameCandidates.length === 1) {
      name = nameCandidates[0];
      baseType = nameCandidates[0];
    } else {
      name = slotHint || "Item";
    }

    const entityType = /^unique$/i.test(rarity) ? "unique" : "item";
    const slot = normalizeSlot(slotHint) || inferSlotFromClassOrBase(itemClass, baseType);

    return {
      entityType,
      name,
      baseType,
      itemClass,
      rarity,
      slot,
      lines: [...headerLines, ...modLines],
    };
  }

  function compileItem(itemObjOrText, affixesData, opts = {}) {
    const slotHint = opts?.slot || undefined;
    const tagsData = opts?.tagsData || undefined;
    let entityType = "item";
    let id = "";
    let name = "Unknown Item";
    let baseType = "";
    let itemClass = "";
    let slot = normalizeSlot(slotHint);
    let lines = [];
    const extraTags = [];

    if (typeof itemObjOrText === "string") {
      const parsed = parseRawItemText(itemObjOrText, slotHint);
      entityType = parsed.entityType;
      name = parsed.name;
      baseType = parsed.baseType;
      itemClass = parsed.itemClass;
      slot = parsed.slot || slot;
      lines = parsed.lines;
      id = slugId(entityType, name);
    } else if (Array.isArray(itemObjOrText)) {
      // public/items.json unique tuple: [name, slot, baseType, [mod1, mod2, ...]]
      entityType = "unique";
      name = String(itemObjOrText[0] || "Unknown Unique");
      slot = normalizeSlot(itemObjOrText[1]) || slot;
      baseType = String(itemObjOrText[2] || "");
      lines = Array.isArray(itemObjOrText[3]) ? itemObjOrText[3] : [];
      id = slugId("unique", name);
    } else if (itemObjOrText && typeof itemObjOrText === "object") {
      const obj = itemObjOrText;
      if (obj.kind === "rune" || obj.entityType === "rune" || obj.bySlot) {
        entityType = "rune";
        name = String(obj.name || "Unknown Rune");
        id = String(obj.id || slugId("rune", name));
        if (Array.isArray(obj.tags)) extraTags.push(...obj.tags);
        if (obj.bySlot && typeof obj.bySlot === "object") {
          const targetSlotKey = slotHint && obj.bySlot[slotHint] ? slotHint : null;
          const slotEntries = targetSlotKey ? [obj.bySlot[targetSlotKey]] : Object.values(obj.bySlot);
          for (const se of slotEntries) {
            if (Array.isArray(se?.stats)) lines.push(...se.stats);
            if (Array.isArray(se?.bonded)) lines.push(...se.bonded);
          }
        }
      } else {
        entityType =
          obj.entityType === "unique" || /^unique$/i.test(String(obj.rarity || ""))
            ? "unique"
            : "item";
        name = String(obj.name || obj.baseType || obj.base || "Unknown Item");
        baseType = String(obj.baseType || obj.base || "");
        itemClass = String(obj.itemClass || "");
        slot = normalizeSlot(obj.slot || slotHint) || inferSlotFromClassOrBase(itemClass, baseType);
        id = String(obj.id || slugId(entityType, name));

        // Base item numeric stats (e.g. bases.json entries)
        if (typeof obj.physMin === "number" && typeof obj.physMax === "number") {
          lines.push(`Physical Damage: ${obj.physMin}-${obj.physMax}`);
        }
        if (typeof obj.aps === "number") lines.push(`Attacks per Second: ${obj.aps}`);
        if (typeof obj.crit === "number") lines.push(`Critical Hit Chance: ${obj.crit}%`);
        if (typeof obj.armour === "number") lines.push(`Armour: ${obj.armour}`);
        if (typeof obj.evasion === "number") lines.push(`Evasion Rating: ${obj.evasion}`);
        if (typeof obj.es === "number" || typeof obj.energyShield === "number") {
          lines.push(`Energy Shield: ${obj.es ?? obj.energyShield}`);
        }
        if (typeof obj.block === "number") lines.push(`Block Chance: ${obj.block}%`);

        if (typeof obj.rawText === "string" || typeof obj.text === "string") {
          const parsed = parseRawItemText(obj.rawText || obj.text, slot);
          if (!baseType) baseType = parsed.baseType;
          if (!itemClass) itemClass = parsed.itemClass;
          if (!slot) slot = parsed.slot;
          lines.push(...parsed.lines);
        }

        for (const k of [
          "implicits",
          "implicitMods",
          "enchantMods",
          "enchants",
          "runeMods",
          "runes",
          "fracturedMods",
          "explicits",
          "explicitMods",
          "craftedMods",
          "mods",
          "stats",
          "lines",
        ]) {
          if (Array.isArray(obj[k])) lines.push(...obj[k]);
        }
        if (Array.isArray(obj.tags)) extraTags.push(...obj.tags);
      }
    }

    const effects = [];
    const provides = [];
    const consumes = [];
    const requires = emptyRequires();
    const unmodeled = [];
    const tagBag = [...extraTags];

    // Base weapon & slot tags
    const baseWeaponTags = uniqueArr([
      ...expandWeaponTypeTags(itemClass),
      ...expandWeaponTypeTags(baseType),
    ]);
    tagBag.push(...baseWeaponTags);
    if (baseWeaponTags.length && !/Shield|Focus|Quiver/.test(baseWeaponTags[0])) {
      tagBag.push("Weapon");
    }
    if (slot) {
      const slotTag = normalizeSingleTag(slot.replace(/\s+[IV0-9]+$/, ""));
      if (slotTag && slotTag !== "Weapon" && slotTag !== "Offhand") tagBag.push(slotTag);
    }

    for (const line of lines) {
      const parsed = compileStatLine(line, {
        sourceType: entityType === "rune" ? "item" : entityType,
        sourceId: id,
        sourceName: name,
        set:opts.set ?? slot?.match(/ (II?)$/)?.[1],
        hand:opts.hand ?? (/^Weapon /.test(slot) ? "main" : /^Offhand /.test(slot) ? "off" : null),
      });
      effects.push(...parsed.effects);
      provides.push(...parsed.provides);
      consumes.push(...parsed.consumes);
      mergeRequires(requires, parsed.requires);
      if (parsed.unmodeled) unmodeled.push(parsed.unmodeled);
      for (const eff of parsed.effects) {
        tagBag.push(...eff.scopeTags);
        for (const dt of eff.damageTypes) {
          if (dt !== "All") tagBag.push(dt);
        }
        if (eff.stat === "armour") tagBag.push("Armour");
        if (eff.stat === "evasion") tagBag.push("Evasion");
        if (eff.stat === "max_es") tagBag.push("Energy Shield");
      }
    }

    // Optional enrichment from affixesData when explicitly provided
    if (affixesData && typeof affixesData === "object") {
      const affList = Array.isArray(affixesData)
        ? affixesData
        : Array.isArray(affixesData.affixes)
          ? affixesData.affixes
          : null;
      if (affList && slot) {
        const slotKey = slot.toLowerCase().replace(/\s+[iv0-9]+$/i, "").replace(/\s+/g, "_");
        if (slotKey && slotKey.length > 1) {
          // Fast metadata check without O(N*M) scan
          tagBag.push(slotKey);
        }
      }
    }

    const result = {
      entityType,
      id,
      name,
      tags: normalizeTags(tagBag, tagsData),
      effects,
      provides: uniqueArr(provides),
      consumes: uniqueArr(consumes),
      requires,
      unmodeled,
    };
    if (slot) result.slot = slot;
    if (baseType) result.baseType = baseType;
    return result;
  }

  // =========================================================================
  // 8. doesEffectApplyToSkill(effect, skillIR, buildContext)
  // =========================================================================

  function matchesWeapon(effect, weapon, dual = weapon?.dualWield) {
    if (!weapon?.isRealWeapon) return false;
    if (weapon.mainHand && weapon.offHand)
      return matchesWeapon(effect, weapon.mainHand, dual) || matchesWeapon(effect, weapon.offHand, dual);
    const gate = effect.predicate.weapon;
    const family = String(weapon.kind).toLowerCase().replace(/^(one|two) hand /, "").replace(/[12]h$/, "");
    if (gate === "dual wielding") return !!dual;
    if (gate.endsWith("weapons")) {
      const melee = ["sword","axe","mace","spear","quarterstaff","dagger","claw","flail"].includes(family);
      return weapon.hands === (gate.startsWith("one") ? 1 : 2) && (!gate.includes("melee") || melee);
    }
    return family === (gate === "quarterstaves" ? "quarterstaff" : gate.slice(0,-1));
  }

  // Replacement scope is reconstructed for the current skill, never
  // accumulated on a rotation-wide bucket from a different link.
  function scopedForbids(mechanics, supports, skillIdx, set) {
    const rules = [];
    const add = (source,stage,reason,only,scope="global") =>
      rules.push({source,stage,reason,only,scope,set,skillIdx:scope==="link" ? skillIdx : null});
    if (mechanics.avatarOfFire) add("Avatar of Fire","damage","Fire only","fire");
    if (mechanics.neverCrit) add("Resolute Technique","crit","Critical hits forbidden");
    if (mechanics.chaosInoculation) add("Chaos Inoculation","incoming","Chaos damage and bleeding immune, Life fixed at 1");
    if (mechanics.noMana) add("Blood Magic","cost","Mana costs paid with Life");
    if (mechanics.noRageEffect) add("Primal Hunger","rageEffect","Inherent Rage bonus forbidden");
    for (const s of supports || []) {
      if (s.effects?.onlyPhysical) add(s.name,"damage","Physical only","physical","link");
      if (s.effects?.cannotCrit) add(s.name,"crit","Critical hits forbidden",null,"link");
    }
    return rules;
  }

  function doesEffectApplyToSkill(effect, skillIR, buildContext = {}) {
    if (!effect || typeof effect !== "object" || !skillIR || typeof skillIR !== "object") {
      return false;
    }

    if (effect.skillIndex != null && effect.skillIndex !== skillIR.skillIndex) return false;
    if (effect.set && effect.set !== "shared" && buildContext.set && effect.set !== buildContext.set) return false;
    if (effect.hand && buildContext.hand && effect.hand !== buildContext.hand) return false;
    if (effect.skillPart && skillIR.skillPart && effect.skillPart !== skillIR.skillPart) return false;
    if (effect.predicate?.kind === "weapon") {
      const weapons = buildContext.weapon ? [buildContext.weapon] : (buildContext.weaponTags || skillIR.requires?.weaponTags || [])
        .map(kind => ({ kind, isRealWeapon:true, dualWield:kind === "Dual Wield" }));
      if (!weapons.some(w => matchesWeapon(effect, w))) return false;
    }
    const hasScope = Array.isArray(effect.scopeTags) && effect.scopeTags.length > 0;
    const rawReqWeapons = effect.weaponTags || effect.requires?.weaponTags;
    const hasWeaponGate = Array.isArray(rawReqWeapons) && rawReqWeapons.length > 0;
    const hasStateCheck = Boolean(buildContext?.states && typeof buildContext.states === "object" && effect.condition);
    const hasDmgCheck = Boolean(
      Array.isArray(buildContext?.skillDamageTypes) &&
        buildContext.skillDamageTypes.length > 0 &&
        Array.isArray(effect.damageTypes) &&
        effect.damageTypes.length > 0 &&
        !effect.damageTypes.includes("All") &&
        (effect.bucket === "increased" || effect.bucket === "more" || effect.bucket === "penetration"),
    );

    if (!hasScope && !hasWeaponGate && !hasStateCheck && !hasDmgCheck) {
      return true;
    }

    const rawSkillTags = normalizeTags(skillIR.tags || []);
    const skillTagSet = new Set(rawSkillTags);

    // Implied canonical tag hierarchy (strictly sound PoE 2 rules)
    if (rawSkillTags.some((t) => SHAPESHIFT_FORM_TAGS.has(t))) {
      skillTagSet.add("Shapeshift");
    }
    if (skillTagSet.has("Fire") || skillTagSet.has("Cold") || skillTagSet.has("Lightning")) {
      skillTagSet.add("Elemental");
    }

    const skillWeaponTags = new Set(
      normalizeTags([
        ...(skillIR.requires?.weaponTags || []),
        ...rawSkillTags.filter((t) => WEAPON_TAG_SET.has(t)),
      ]),
    );
    const buildWeaponTags = new Set(normalizeTags(buildContext?.weaponTags || []));
    const allWeaponTags = new Set([...skillWeaponTags, ...buildWeaponTags]);

    // 1. Compound AND check on effect.scopeTags
    if (hasScope) {
      const scopeTags = normalizeTags(effect.scopeTags);
      for (const reqTag of scopeTags) {
        if (WEAPON_TAG_SET.has(reqTag)) {
          // Weapon tag gate: must match skill's weaponTags, skill's tags, or equipped weapon tags
          if (!skillTagSet.has(reqTag) && !allWeaponTags.has(reqTag)) {
            return false;
          }
          // If buildContext explicitly specifies equipped weaponTags, require equipped weapon match too
          if (buildWeaponTags.size > 0 && !buildWeaponTags.has(reqTag) && !skillTagSet.has(reqTag)) {
            return false;
          }
        } else {
          if (!skillTagSet.has(reqTag)) {
            return false;
          }
        }
      }
    }

    // 2. Explicit weaponTags gate on effect (if present)
    if (hasWeaponGate) {
      const reqWeaponTags = normalizeTags(rawReqWeapons);
      for (const wTag of reqWeaponTags) {
        if (buildWeaponTags.size > 0) {
          if (!buildWeaponTags.has(wTag)) return false;
        } else if (!allWeaponTags.has(wTag) && !skillTagSet.has(wTag)) {
          return false;
        }
      }
    }

    // 3. Combat state gate check (when buildContext.states is explicitly provided)
    if (hasStateCheck) {
      const states = buildContext.states;
      const condStateMap = {
        while_shapeshifted: "shapeshifted",
        in_bear_form: "shapeshifted",
        in_wolf_form: "shapeshifted",
        in_wyvern_form: "shapeshifted",
        vs_frozen: "frozen",
        vs_chilled: "chilled",
        vs_shocked: "shocked",
        vs_ignited: "ignited",
        vs_bleeding: "bleeding",
        vs_poisoned: "poisoned",
        vs_blinded: "blinded",
        vs_dazed: "dazed",
        vs_stunned: "heavy_stunned",
        vs_armour_broken: "armour_broken",
        low_life: "low_life",
        full_life: "full_life",
        has_rage: "rage",
        per_rage: "rage",
        empowered: "empowered_attack",
      };
      const reqState = effect.condition ? condStateMap[effect.condition] : null;
      if (reqState) {
        if (Object.prototype.hasOwnProperty.call(states, reqState)) {
          const val = states[reqState];
          if (val === false || val === 0) return false;
        } else if (buildContext.strictStates) {
          return false;
        }
      }
    }

    // 4. Optional explicit skill damage-type restriction when caller provides buildContext.skillDamageTypes
    if (hasDmgCheck) {
      const sDmg = new Set(normalizeTags(buildContext.skillDamageTypes));
      if (sDmg.has("Fire") || sDmg.has("Cold") || sDmg.has("Lightning")) sDmg.add("Elemental");
      const hasOverlap = effect.damageTypes.some((dt) => sDmg.has(dt));
      if (!hasOverlap) return false;
    }

    return true;
  }

  // =========================================================================
  // 9. compileBuildIR(build, datasets)
  // =========================================================================

  function nowMs() {
    if (typeof performance !== "undefined" && typeof performance.now === "function") {
      return performance.now();
    }
    return Date.now();
  }

  const UNMODELED_PRIORITY = Object.assign(Object.create(null), {
    unique_mechanic: 100,
    conversion: 90,
    aftershock: 85,
    overlap_shotgun: 80,
    trigger: 75,
    conditional_buff: 50,
    other: 25,
  });

  function compileBuildIR(build, datasets = {}) {
    const t0 = nowMs();
    const safeBuild = build && typeof build === "object" ? build : {};
    const treeNodes =
      datasets?.nodes ||
      datasets?.tree?.nodes ||
      null;
    const gemCurvesData = datasets?.gemCurves || datasets?.gemCurvesData || null;
    const affixesData = datasets?.affixes || null;
    const tagsData = datasets?.tags || null;

    // 1. Compile allocated passive nodes
    const passives = [];
    const rules = datasets.rules || (typeof AtlasTreeRules !== "undefined" ? AtlasTreeRules :
      typeof require === "function" ? require("./model.js") : null);
    for (const pool of ["ids", "set1", "set2", "set3"]) {
      const ids = [...(safeBuild.ids || []), ...(pool==="ids" ? [] : safeBuild[pool] || [])];
      const usable = rules && treeNodes ? rules.duelistPassives(ids,safeBuild,treeNodes) : ids;
      for (const rawId of Array.isArray(safeBuild[pool]) ? safeBuild[pool] : []) {
        const node = treeNodes?.[rawId];
        if (!node) continue;
        const variant = rules?.passiveData(node,safeBuild) || node.v?.[safeBuild.cls];
        const passive = compilePassiveNode(variant ? { ...node, d: variant } : node, tagsData);
        passive.weaponSet = pool === "ids" ? "shared" : pool;
        passive.usable = usable.includes(rawId) && (pool!=="set3" || ids.includes(50042));
        passives.push(passive);
      }
    }

    // 2. Compile active skill groups & collect supports
    const skills = [];
    const supports = [];
    const seenSupportKey = new Set();
    const rawSkills = Array.isArray(safeBuild.skills) ? safeBuild.skills : [];
    for (let i = 0; i < rawSkills.length; i++) {
      const grp = rawSkills[i];
      if (!grp || (Array.isArray(grp) && grp.length === 0)) continue;
      const disabled = safeBuild.skillMeta?.[i]?.disabled;
      const excluded = new Set(Array.isArray(disabled) ? disabled.map((s) => String(s).trim().toLowerCase()) : []);
      const primary = primarySocket(grp,gemCurvesData);
      const enabled = Array.isArray(grp) ? grp.filter((s,j)=>j===primary ||
        (safeBuild.skillDetails?.[i]?.gems?.[j]?.enabled!==false && !excluded.has(String(s).trim().toLowerCase()))) : grp;
      const skillIR = compileSkillGroup(enabled, gemCurvesData, tagsData);
      skillIR.skillIndex = i;
      skillIR.groupId = safeBuild.skillDetails?.[i]?.groupId ?? String(i);
      skillIR.id = skillIR.id + "@" + i;
      for (const support of skillIR.supports || []) {
        support.skillIndex = i;
        for (const effect of support.effects || []) effect.skillIndex = i;
      }
      skills.push(skillIR);
      for (const sup of skillIR.supports || []) {
        const key = `${sup.id}@${i}`;
        if (!seenSupportKey.has(key)) {
          seenSupportKey.add(key);
          supports.push(sup);
        }
      }
    }

    // 3. Compile equipped items
    const items = [];
    const weaponTagBag = [];
    const gear = safeBuild.gear && typeof safeBuild.gear === "object" ? safeBuild.gear : {};
    for (const [slotKey, itemVal] of Object.entries(gear)) {
      if (UNSAFE_KEYS.has(slotKey.trim().toLowerCase()) || !itemVal) continue;
      const itemIR = compileItem(itemVal, affixesData, { slot: slotKey, tagsData });
      items.push(itemIR);
      if (/^(?:Weapon I|Offhand I)$/.test(itemIR.slot)) {
        for (const t of itemIR.tags) {
          if (WEAPON_TAG_SET.has(t)) weaponTagBag.push(t);
        }
      }
    }
    const weaponTags = uniqueArr(weaponTagBag);

    // 4. Aggregate provides & consumes with exact provenance
    const provides = Object.create(null);
    const consumes = Object.create(null);

    function recordProvenance(map, key, entry) {
      if (!key || UNSAFE_KEYS.has(key)) return;
      if (!map[key]) map[key] = [];
      // Avoid exact duplicate source+key
      const dup = map[key].some(
        (e) => e.sourceType === entry.sourceType && e.sourceId === entry.sourceId && e.slot === entry.slot,
      );
      if (!dup) map[key].push(entry);
    }

    for (const sk of skills) {
      for (const p of sk.provides) {
        recordProvenance(provides, p, {
          sourceType: "skill",
          sourceId: sk.id,
          sourceName: sk.name,
        });
      }
      for (const c of sk.consumes) {
        recordProvenance(consumes, c, {
          sourceType: "skill",
          sourceId: sk.id,
          sourceName: sk.name,
        });
      }
    }

    for (const node of passives) {
      for (const p of node.provides) {
        recordProvenance(provides, p, {
          sourceType: "passive",
          sourceId: node.id,
          sourceName: node.name,
          weaponSet: node.weaponSet,
        });
      }
      for (const c of node.consumes) {
        recordProvenance(consumes, c, {
          sourceType: "passive",
          sourceId: node.id,
          sourceName: node.name,
          weaponSet: node.weaponSet,
        });
      }
    }

    for (const item of items) {
      for (const p of item.provides) {
        recordProvenance(provides, p, {
          sourceType: item.entityType,
          sourceId: item.id,
          sourceName: item.name,
          slot: item.slot,
        });
      }
      for (const c of item.consumes) {
        recordProvenance(consumes, c, {
          sourceType: item.entityType,
          sourceId: item.id,
          sourceName: item.name,
          slot: item.slot,
        });
      }
    }

    // 5. Deduplicate, tag affected skills, and prioritize all unmodeled lines
    const unmodeledMap = new Map();
    const buildCtx = { weaponTags };
    const allSkillNames = uniqueArr(skills.map((s) => s.name));

    function collectUnmodeled(entity, explicitSkillName) {
      for (const u of entity.unmodeled || []) {
        const dedupKey = `${u.sourceType}|${u.sourceId}|${u.line.toLowerCase()}`;
        if (unmodeledMap.has(dedupKey)) continue;

        let affectedSkills;
        if (explicitSkillName) {
          affectedSkills = [explicitSkillName];
        } else {
          const lineScope = extractScopeAndWeaponTags(u.line);
          if (lineScope.scopeTags.length === 0 && lineScope.weaponTags.length === 0) {
            affectedSkills = allSkillNames;
          } else {
            const probeEffect = {
              scopeTags: lineScope.scopeTags,
              weaponTags: lineScope.weaponTags,
            };
            affectedSkills = [];
            for (const sk of skills) {
              if (doesEffectApplyToSkill(probeEffect, sk, buildCtx)) {
                affectedSkills.push(sk.name);
              }
            }
            affectedSkills = uniqueArr(affectedSkills);
          }
        }

        const basePriority = UNMODELED_PRIORITY[u.category] || 25;
        const skillBoost = affectedSkills.length > 0 ? 10 : 0;
        const uniqueBoost = u.sourceType === "unique" ? 15 : 0;

        unmodeledMap.set(dedupKey, {
          ...u,
          affectedSkills,
          priority: basePriority + skillBoost + uniqueBoost,
        });
      }
    }

    for (const item of items) collectUnmodeled(item, null);
    for (const node of passives) collectUnmodeled(node, null);
    for (const sk of skills) collectUnmodeled(sk, sk.name);

    const unmodeled = Array.from(unmodeledMap.values()).sort((a, b) => {
      if (b.priority !== a.priority) return b.priority - a.priority;
      return a.sourceName.localeCompare(b.sourceName) || a.line.localeCompare(b.line);
    });

    const totalEffects =
      passives.reduce((s, e) => s + e.effects.length, 0) +
      skills.reduce((s, e) => s + e.effects.length, 0) +
      items.reduce((s, e) => s + e.effects.length, 0);

    return {
      buildName: String(safeBuild.name || "Untitled Build"),
      cls: String(safeBuild.cls || ""),
      asc: String(safeBuild.asc || ""),
      level: Number(safeBuild.level) || 0,
      skills,
      passives,
      supports,
      items,
      weaponTags,
      provides: Object.assign({}, provides),
      consumes: Object.assign({}, consumes),
      unmodeled,
      stats: {
        totalEntities: passives.length + skills.length + items.length,
        totalEffects,
        totalUnmodeled: unmodeled.length,
        compileMs: round2(nowMs() - t0),
      },
    };
  }

  // =========================================================================
  // 10. Typed, Bounded ContextAssumption Engine (Split Deterministic vs Context)
  // =========================================================================

  const VALID_ASSUMPTION_KINDS = [
    "hit_count",
    "more_multiplier",
    "uptime_override",
    "flat_added",
    "ailment_magnitude",
  ];

  // Safe bounds (clamp range) and hard bounds (reject unbounded/extreme outliers)
  const ASSUMPTION_BOUNDS = Object.freeze({
    hit_count: Object.freeze({ min: 0.1, max: 50, hardMin: 0.05, hardMax: 200 }),
    more_multiplier: Object.freeze({ min: 0.1, max: 10, hardMin: 0.01, hardMax: 25 }),
    uptime_override: Object.freeze({ min: 0, max: 1, hardMin: 0, hardMax: 1 }),
    flat_added: Object.freeze({ min: 0, max: 100000, hardMin: 0, hardMax: 500000 }),
    ailment_magnitude: Object.freeze({ min: 0.1, max: 10, hardMin: 0.05, hardMax: 25 }),
  });

  const FORBIDDEN_ASSUMPTION_KEYS = new Set([
    "code",
    "eval",
    "fn",
    "func",
    "function",
    "formula",
    "script",
    "dpsOverride",
    "rawDps",
    "overrideDps",
    "__proto__",
    "constructor",
    "prototype",
  ]);

  const CODE_INJECTION_RX = /(?:<script\b|javascript:|eval\s*\(|new\s+Function\b|\bFunction\s*\(|=>\s*\{|\bprocess\.env\b|\brequire\s*\()/i;

  function validateAssumption(assumption, opts = {}) {
    const errors = [];
    const warnings = [];
    let clamped = false;

    if (!assumption || typeof assumption !== "object" || Array.isArray(assumption)) {
      return { valid: false, assumption: null, clamped: false, warnings, errors: ["Assumption must be a plain object."] };
    }

    // Reject prototype pollution / arbitrary code / prose-only DPS override fields
    for (const k of Object.keys(assumption)) {
      if (FORBIDDEN_ASSUMPTION_KEYS.has(k)) {
        errors.push(`Forbidden field "${k}": arbitrary code or direct DPS overrides are rejected.`);
      }
      if (typeof assumption[k] === "function") {
        errors.push(`Field "${k}" cannot be a function.`);
      }
      if (typeof assumption[k] === "string" && CODE_INJECTION_RX.test(assumption[k])) {
        errors.push(`Field "${k}" contains disallowed executable/script content.`);
      }
    }

    const kind = assumption.kind;
    if (typeof kind !== "string" || !VALID_ASSUMPTION_KINDS.includes(kind)) {
      errors.push(`Invalid kind "${String(kind)}". Must be one of: ${VALID_ASSUMPTION_KINDS.join(", ")}.`);
    }

    const label = typeof assumption.label === "string" ? assumption.label.trim() : "";
    if (!label) {
      errors.push("Assumption must include a non-empty string label.");
    }

    const rawLow = assumption.low;
    const rawExpected = assumption.expected;
    const rawHigh = assumption.high;

    if (
      typeof rawLow !== "number" ||
      typeof rawExpected !== "number" ||
      typeof rawHigh !== "number" ||
      !Number.isFinite(rawLow) ||
      !Number.isFinite(rawExpected) ||
      !Number.isFinite(rawHigh)
    ) {
      errors.push("Fields low, expected, and high must all be finite numbers.");
    } else {
      if (rawLow > rawExpected || rawExpected > rawHigh || rawLow > rawHigh) {
        errors.push(`Bounds must satisfy low <= expected <= high (got [${rawLow}, ${rawExpected}, ${rawHigh}]).`);
      }
    }

    if (errors.length > 0) {
      return { valid: false, assumption: null, clamped: false, warnings, errors };
    }

    const bounds = ASSUMPTION_BOUNDS[kind];
    const strictBounds = Boolean(opts.strictBounds);

    function checkAndClamp(val, fieldName) {
      if (strictBounds && (val < bounds.min || val > bounds.max)) {
        errors.push(`${fieldName} (${val}) out of strict bounds [${bounds.min}, ${bounds.max}] for ${kind}.`);
        return val;
      }
      if (val < bounds.hardMin || val > bounds.hardMax) {
        errors.push(`${fieldName} (${val}) exceeds hard safe bounds [${bounds.hardMin}, ${bounds.hardMax}] for ${kind}.`);
        return val;
      }
      if (val < bounds.min) {
        clamped = true;
        warnings.push(`${fieldName} clamped from ${val} to ${bounds.min} for ${kind}.`);
        return bounds.min;
      }
      if (val > bounds.max) {
        clamped = true;
        warnings.push(`${fieldName} clamped from ${val} to ${bounds.max} for ${kind}.`);
        return bounds.max;
      }
      return val;
    }

    const low = checkAndClamp(rawLow, "low");
    const expected = checkAndClamp(rawExpected, "expected");
    const high = checkAndClamp(rawHigh, "high");

    if (errors.length > 0) {
      return { valid: false, assumption: null, clamped: false, warnings, errors };
    }

    // Validate optional numeric fields cleanly
    const baselineHits =
      assumption.baselineHits !== undefined ? Number(assumption.baselineHits) : 1;
    if (!Number.isFinite(baselineHits) || baselineHits <= 0) {
      return { valid: false, assumption: null, clamped: false, warnings, errors: ["baselineHits must be a positive finite number."] };
    }

    if (kind === "hit_count" && high / baselineHits > bounds.hardMax) {
      return { valid: false, assumption: null, clamped: false, warnings, errors: ["Effective hit ratio exceeds safe bounds."] };
    }

    const effectMultiplier =
      assumption.effectMultiplier !== undefined ? Number(assumption.effectMultiplier) : 1.25;
    if (!Number.isFinite(effectMultiplier) || effectMultiplier <= 0 || effectMultiplier > 10) {
      return { valid: false, assumption: null, clamped: false, warnings, errors: ["effectMultiplier must be in (0, 10]."] };
    }

    const baseUptime =
      assumption.baseUptime !== undefined ? Number(assumption.baseUptime) : 0;
    if (!Number.isFinite(baseUptime) || baseUptime < 0 || baseUptime > 1) {
      return { valid: false, assumption: null, clamped: false, warnings, errors: ["baseUptime must be in [0, 1]."] };
    }

    const thresholdPct =
      assumption.thresholdPct !== undefined ? Number(assumption.thresholdPct) : 25;
    if (!Number.isFinite(thresholdPct) || thresholdPct <= 0 || thresholdPct > 500) {
      return { valid: false, assumption: null, clamped: false, warnings, errors: ["thresholdPct must be in (0, 500]."] };
    }

    const normalized = {
      id: String(assumption.id || slugId("assumption", label)),
      kind,
      label,
      author: String(assumption.author || "user"),
      enabled: assumption.enabled !== false,
      reason: String(assumption.reason || ""),
      targetSkill: assumption.targetSkill ? String(assumption.targetSkill) : null,
      sourceType: assumption.sourceType ? String(assumption.sourceType) : null,
      sourceId: assumption.sourceId != null ? String(assumption.sourceId) : null,
      sourceName: assumption.sourceName ? String(assumption.sourceName) : null,
      low,
      expected,
      high,
      baselineHits,
      effectMultiplier,
      baseUptime,
      ailmentShare:
        assumption.ailmentShare !== undefined && Number.isFinite(Number(assumption.ailmentShare))
          ? Math.max(0, Math.min(1, Number(assumption.ailmentShare)))
          : undefined,
      baselineStats:
        assumption.baselineStats && typeof assumption.baselineStats === "object"
          ? { ...assumption.baselineStats }
          : null,
      thresholdPct,
    };

    return { valid: true, assumption: normalized, clamped, warnings, errors: [] };
  }

  function extractWatchedStat(statName, buildIR, baseEval) {
    const k = String(statName || "").trim();
    if (!k || UNSAFE_KEYS.has(k)) return undefined;
    const low = k.toLowerCase();

    // Direct lookup in baseEval.stats or baseEval
    if (baseEval?.stats && typeof baseEval.stats === "object") {
      if (typeof baseEval.stats[k] === "number" && Number.isFinite(baseEval.stats[k])) return baseEval.stats[k];
      if (typeof baseEval.stats[low] === "number" && Number.isFinite(baseEval.stats[low])) return baseEval.stats[low];
    }
    if (baseEval && typeof baseEval[k] === "number" && Number.isFinite(baseEval[k])) return baseEval[k];
    if (baseEval?.offence && typeof baseEval.offence[k] === "number" && Number.isFinite(baseEval.offence[k])) return baseEval.offence[k];
    if (baseEval?.defences && typeof baseEval.defences[k] === "number" && Number.isFinite(baseEval.defences[k])) return baseEval.defences[k];

    // Common aliases
    if (low === "aoe" || low === "areaofeffect" || low === "area") {
      if (typeof baseEval?.aoe === "number") return baseEval.aoe;
      if (typeof baseEval?.offence?.aoe === "number") return baseEval.offence.aoe;
      if (typeof baseEval?.stats?.aoe === "number") return baseEval.stats.aoe;
      // Fallback: sum AoE % effects from buildIR
      if (buildIR) {
        let aoePct = 0;
        for (const list of [buildIR.passives, buildIR.items, buildIR.skills]) {
          for (const ent of list || []) {
            for (const eff of ent.effects || []) {
              if (eff.stat === "aoe" && typeof eff.value === "number") aoePct += eff.value;
            }
          }
        }
        return 100 + aoePct;
      }
    }
    if (low === "attackspeed" || low === "aps" || low === "hitspersec" || low === "speed") {
      return baseEval?.hitsPerSec ?? baseEval?.offence?.hitsPerSec ?? baseEval?.attackSpeed;
    }
    if (low === "dps" || low === "basedps") {
      return baseEval?.dps ?? baseEval?.rotation?.dps ?? baseEval?.offence?.dps;
    }
    if (low === "ehp") {
      return baseEval?.ehp ?? baseEval?.defences?.ehp;
    }
    return undefined;
  }

  function checkAssumptionStaleness(assumption, buildIR, baseEval) {
    const reasons = [];
    const details = [];
    if (!assumption || typeof assumption !== "object") {
      return { stale: false, reasons, details };
    }

    const safeIR = buildIR && typeof buildIR === "object" ? buildIR : null;

    // 1. skill_removed check
    const targetSkill = assumption.targetSkill || assumption.skill || assumption.skillName;
    if (targetSkill && safeIR && Array.isArray(safeIR.skills)) {
      const targetLow = String(targetSkill).trim().toLowerCase();
      const foundInIR = safeIR.skills.some(
        (s) => String(s?.name || "").trim().toLowerCase() === targetLow,
      );
      const foundInEval =
        (baseEval?.skill && String(baseEval.skill).trim().toLowerCase() === targetLow) ||
        (baseEval?.offence?.skill && String(baseEval.offence.skill).trim().toLowerCase() === targetLow) ||
        (Array.isArray(baseEval?.skills) &&
          baseEval.skills.some((s) => String(s?.name || s?.skill || "").trim().toLowerCase() === targetLow));
      if (!foundInIR && !foundInEval) {
        reasons.push("skill_removed");
        details.push(`Referenced skill "${targetSkill}" is no longer in the build.`);
      }
    }

    // 2. source_removed check
    const sourceId = assumption.sourceId != null ? String(assumption.sourceId).trim().toLowerCase() : "";
    const sourceName = assumption.sourceName ? String(assumption.sourceName).trim().toLowerCase() : "";
    const sourceType = assumption.sourceType ? String(assumption.sourceType).trim().toLowerCase() : "";

    if ((sourceId || sourceName) && safeIR) {
      let pools;
      if (sourceType === "passive") pools = [safeIR.passives || []];
      else if (sourceType === "item" || sourceType === "unique" || sourceType === "rune") pools = [safeIR.items || []];
      else if (sourceType === "support") pools = [safeIR.supports || []];
      else if (sourceType === "skill") pools = [safeIR.skills || []];
      else pools = [safeIR.passives || [], safeIR.items || [], safeIR.supports || [], safeIR.skills || []];

      const foundSource = pools.some((list) =>
        list.some((ent) => {
          if (!ent) return false;
          const idMatch = sourceId && String(ent.id || "").trim().toLowerCase() === sourceId;
          const nameMatch = sourceName && String(ent.name || "").trim().toLowerCase() === sourceName;
          if (sourceId && (sourceType === "passive" || ent.entityType === "passive")) return Boolean(idMatch);
          return Boolean(idMatch || nameMatch);
        }),
      );
      if (!foundSource) {
        reasons.push("source_removed");
        details.push(`Referenced source "${assumption.sourceName || assumption.sourceId}" is no longer present on the build.`);
      }
    }

    // 3. stat_drifted check
    const baselineStats = assumption.baselineStats || assumption.watchStats || null;
    const thresholdPct =
      typeof assumption.thresholdPct === "number" && Number.isFinite(assumption.thresholdPct)
        ? assumption.thresholdPct
        : 25;

    if (baselineStats && typeof baselineStats === "object") {
      for (const [statKey, baseVal] of Object.entries(baselineStats)) {
        if (UNSAFE_KEYS.has(statKey) || typeof baseVal !== "number" || !Number.isFinite(baseVal)) {
          continue;
        }
        const currentVal = extractWatchedStat(statKey, safeIR, baseEval);
        if (typeof currentVal !== "number" || !Number.isFinite(currentVal)) {
          if (!reasons.includes("stat_unavailable")) reasons.push("stat_unavailable");
          details.push("Watched metric unavailable: " + statKey);
          continue;
        }
        const denom = Math.abs(baseVal) > 1e-9 ? Math.abs(baseVal) : 1;
        const driftPct = (Math.abs(currentVal - baseVal) / denom) * 100;
        if (driftPct > thresholdPct) {
          if (!reasons.includes("stat_drifted")) reasons.push("stat_drifted");
          details.push(
            `Stat "${statKey}" drifted by ${round2(driftPct)}% (${baseVal} -> ${currentVal}, threshold ${thresholdPct}%).`,
          );
        }
      }
    }

    return {
      stale: reasons.length > 0,
      reasons,
      details,
    };
  }

  // Normalize once so the display and optimizer use the same skill weights.
  // The display total is rounded, while the optimizer compares raw skill DPS.
  function contextRotation(baseEval, verifiedDps) {
    const list = baseEval.skills ?? baseEval.rotation?.breakdown ?? baseEval.offence?.skills;
    const supplied = Array.isArray(list);
    const rows = supplied && list.length ? list : [baseEval];
    const weights = rows.map((s) => Math.max(0, Number(s.share ?? s.weightExact ?? s.weight ?? 1) || 0));
    const sum = weights.reduce((a, b) => a + b, 0) || 1;
    return rows.map((s, i) => {
      const dps = Number(s.dpsRaw ?? s.dps ?? verifiedDps) || 0;
      const recorded = s.ailmentDps ?? s.eval?.ailmentDps?.total ?? baseEval.offence?.ailmentDps;
      const ailment = Number(recorded?.total ?? recorded ?? dps * (baseEval.ailmentShare || 0)) || 0;
      return {
        name: String(s.name || s.skill || baseEval.offence?.skill || "").trim().toLowerCase(),
        unrestricted: !supplied,
        share: weights[i] / sum,
        dps,
        ailment: Math.max(0, Math.min(dps, ailment)),
      };
    });
  }

  function resolveSkillRotationShare(targetSkill, row) {
    if (!targetSkill || row.unrestricted || row.name === targetSkill.trim().toLowerCase()) return row.share;
    return 0;
  }

  function computeAssumptionMultiplier(norm, val) {
    if (norm.kind === "hit_count") {
      const ratio = val / norm.baselineHits;
      return Number.isFinite(ratio) && ratio <= ASSUMPTION_BOUNDS.hit_count.hardMax ? ratio : 1;
    }
    if (norm.kind === "uptime_override") {
      const baseFactor = 1 + (norm.effectMultiplier - 1) * norm.baseUptime;
      const newFactor = 1 + (norm.effectMultiplier - 1) * val;
      return baseFactor > 0 ? newFactor / baseFactor : 1;
    }
    return val;
  }

  function evaluateContextAssumptions(buildIR, baseEval, assumptions = [], options = {}) {
    const safeEval = baseEval && typeof baseEval === "object" ? baseEval : {};
    const rawDps = Number(
      safeEval.dps ?? safeEval.rotation?.dps ?? safeEval.offence?.dps ?? 0,
    );
    const verifiedDps = Number.isFinite(rawDps) && rawDps > 0 ? rawDps : 0;
    const rawEhp = Number(
      safeEval.ehp ?? safeEval.defences?.ehp ?? 0,
    );
    const verifiedEhp = Number.isFinite(rawEhp) && rawEhp > 0 ? rawEhp : 0;

    const list = Array.isArray(assumptions) ? assumptions : [];
    const perAssumption = [];

    const rotation = contextRotation(safeEval, verifiedDps);
    const rawTotal = rotation.reduce((sum, row) => sum + row.share * row.dps, 0);
    const scale = rawTotal > 0 ? verifiedDps / rawTotal : 1;
    const scenarios = ["low", "expected", "high"].map((key) => ({
      key, flat: 0, skills: rotation.map(() => ({ hitMult: 1, ailmentMult: 1 })),
    }));
    let activeCount = 0;
    let staleCount = 0;

    for (const raw of list) {
      const check = validateAssumption(raw);
      if (!check.valid) {
        perAssumption.push({
          id: String(raw?.id || "invalid"),
          label: String(raw?.label || "Invalid assumption"),
          author: String(raw?.author || "unknown"),
          enabled: false,
          stale: false,
          staleReasons: [],
          invalid: true,
          errors: check.errors,
          dpsLow: 0,
          dpsExpected: 0,
          dpsHigh: 0,
          reason: String(raw?.reason || check.errors.join("; ")),
        });
        continue;
      }

      const norm = check.assumption;
      const staleCheck = checkAssumptionStaleness(norm, buildIR, safeEval);

      if (!norm.enabled) {
        perAssumption.push({
          id: norm.id,
          label: norm.label,
          author: norm.author,
          enabled: false,
          stale: staleCheck.stale,
          staleReasons: staleCheck.reasons,
          dpsLow: 0,
          dpsExpected: 0,
          dpsHigh: 0,
          reason: norm.reason,
        });
        continue;
      }

      if (staleCheck.stale) {
        staleCount += 1;
        perAssumption.push({
          id: norm.id,
          label: norm.label,
          author: norm.author,
          enabled: true,
          stale: true,
          staleReasons: staleCheck.reasons,
          dpsLow: 0,
          dpsExpected: 0,
          dpsHigh: 0,
          reason: norm.reason,
        });
        continue;
      }

      activeCount += 1;
      const [itemDpsLow, itemDpsExpected, itemDpsHigh] = scenarios.map((scenario) => {
        const value = norm[scenario.key];
        let delta = 0;
        for (const [i, row] of rotation.entries()) {
          const share = resolveSkillRotationShare(norm.targetSkill, row);
          if (!share) continue;
          if (norm.kind === "flat_added") {
            scenario.flat += value * share;
            delta += value * share;
            continue;
          }
          const mult = computeAssumptionMultiplier(norm, value);
          const adj = scenario.skills[i];
          const onlyAilments = norm.kind === "ailment_magnitude";
          if (!onlyAilments) adj.hitMult *= mult;
          adj.ailmentMult *= mult;
          delta += (onlyAilments ? row.ailment : row.dps * scale) * share * (mult - 1);
        }
        return delta;
      });

      perAssumption.push({
        id: norm.id,
        label: norm.label,
        author: norm.author,
        enabled: true,
        stale: false,
        staleReasons: [],
        dpsLow: round2(itemDpsLow),
        dpsExpected: round2(itemDpsExpected),
        dpsHigh: round2(itemDpsHigh),
        reason: norm.reason,
      });
    }

    function project(scenario, factor) {
      let total = scenario.flat;
      for (const [i, row] of rotation.entries()) {
        const adj = scenario.skills[i];
        const nonAilment = row.dps * factor - row.ailment;
        total += row.share * (nonAilment * adj.hitMult + row.ailment * adj.ailmentMult);
      }
      return Math.max(0, total);
    }
    const [combinedLow, combinedExpected, combinedHigh] = scenarios.map((s) => project(s, scale));
    const expected = scenarios[1];
    const baseCombinedDps = project(expected, 1);
    const optimizerAdjust = options.optimizer && Number.isFinite(baseCombinedDps) && baseCombinedDps > 0
      ? { skills: expected.skills, flatTotal: expected.flat, baseCombinedDps }
      : null;

    const dpsLow = combinedLow - verifiedDps;
    const dpsExpected = combinedExpected - verifiedDps;
    const dpsHigh = combinedHigh - verifiedDps;

    const pctDenom = verifiedDps > 0 ? verifiedDps : 0;
    const dpsPctLow = pctDenom > 0 ? (dpsLow / pctDenom) * 100 : 0;
    const dpsPctExpected = pctDenom > 0 ? (dpsExpected / pctDenom) * 100 : 0;
    const dpsPctHigh = pctDenom > 0 ? (dpsHigh / pctDenom) * 100 : 0;

    return {
      verified: {
        dps: verifiedDps,
        ehp: verifiedEhp,
      },
      contextDelta: {
        dpsLow: round2(dpsLow),
        dpsExpected: round2(dpsExpected),
        dpsHigh: round2(dpsHigh),
        dpsPctLow: round2(dpsPctLow),
        dpsPctExpected: round2(dpsPctExpected),
        dpsPctHigh: round2(dpsPctHigh),
        activeCount,
        staleCount,
        perAssumption,
      },
      combined: {
        dpsLow: round2(combinedLow),
        dpsExpected: round2(combinedExpected),
        dpsHigh: round2(combinedHigh),
      },
      optInOptimizerReady: activeCount > 0 && staleCount === 0,
      ...(options.optimizer ? { optimizerAdjust } : {}),
    };
  }

  return {
    VALID_ASSUMPTION_KINDS,
    ASSUMPTION_BOUNDS,
    normalizeTags,
    triggerModifier, resourceModifier,
    triggerKind,
    triggerIndex, activeIndex,
    compileStatLine, matchesWeapon, scopedForbids,
    compilePassiveNode,
    compileSkillGroup,
    compileSupport,
    compileItem,
    doesEffectApplyToSkill,
    compileBuildIR,
    validateAssumption,
    checkAssumptionStaleness,
    evaluateContextAssumptions,
  };
});
