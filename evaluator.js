// Skill-aware modifier aggregation, weighted DPS evaluation, and build/path comparison.
// Patch 1.0 reference model; keeps deterministic unconditional math distinct from conditional effects.
const BuildEval = (() => {
  // Resolve intrinsics once. The Node VM otherwise crosses its global proxy
  // on every lookup in the thousands of evaluations in a cold heatmap.
  const { Math, Number, Object, Array, String, Map, Set, WeakMap, JSON, Boolean, RegExp, parseInt, parseFloat } = globalThis;
  const passiveForBuild = (node, build) => typeof AtlasTreeRules !== "undefined"
    ? AtlasTreeRules.passiveData(node, build) : node.v?.[build.cls] || node.d;
  const BASE_CRIT_CHANCE = 0.07; // 7% model baseline crit chance
  const BASE_CRIT_BONUS = 1.0; // +100% PoE 2 base critical damage bonus (2.0x crit)
  const BASE_BOSS_ELE_RES = 0.3; // 30% baseline boss elemental resistance
  const BASE_BOSS_CHAOS_RES = 0.15; // 15% baseline boss chaos resistance
  const DAMAGE_TYPES = ["physical", "fire", "cold", "lightning", "chaos"];
  const TYPE_LABELS = {
    physical: "Physical",
    fire: "Fire",
    cold: "Cold",
    lightning: "Lightning",
    chaos: "Chaos",
  };

  // Exact PoE 2 1.0 Monster Tables & Ailment Constants (grounded in PathOfBuilding-PoE2 Data/Misc.lua & Modules/Data.lua)
  const MONSTER_ACCURACY_TABLE = [
    32, 35, 39, 43, 48, 52, 57, 62, 67, 72, 78, 84, 90, 96, 103, 110, 117, 124, 132, 140,
    149, 158, 167, 176, 186, 196, 207, 218, 230, 242, 254, 267, 281, 295, 309, 325, 340, 356, 373, 391,
    409, 428, 447, 468, 489, 511, 533, 557, 581, 606, 632, 659, 688, 717, 747, 778, 810, 844, 878, 914,
    951, 990, 1030, 1071, 1114, 1158, 1204, 1251, 1300, 1351, 1403, 1457, 1514, 1572, 1632, 1694, 1758, 1824, 1893, 1964,
    2038, 2114, 2192, 2273, 2357, 2444, 2534, 2626, 2722, 2821, 2923, 3029, 3138, 3251, 3368, 3488, 3613, 3741, 3874, 4011,
  ];
  const MONSTER_DAMAGE_TABLE = [
    9.16, 10.26, 11.39, 12.57, 13.78, 15.03, 16.32, 17.65, 19.02, 20.44, 21.9, 23.41, 24.97, 26.57, 28.23, 29.93, 31.69, 33.5, 35.37, 37.29,
    39.27, 41.31, 43.41, 45.57, 47.8, 50.09, 52.45, 54.88, 57.37, 59.94, 62.59, 65.31, 68.1, 70.98, 73.94, 76.98, 80.11, 83.32, 86.63, 90.02,
    93.51, 97.1, 100.79, 104.57, 108.46, 112.46, 116.57, 120.78, 125.12, 129.56, 134.13, 138.82, 143.64, 148.58, 153.66, 158.87, 164.21, 169.7, 175.34, 181.12,
    187.05, 193.14, 199.38, 205.79, 212.36, 219.11, 226.03, 233.12, 240.4, 247.86, 255.52, 263.37, 271.42, 279.68, 288.14, 296.82, 305.72, 314.84, 324.19, 333.78,
    343.6, 353.67, 364, 374.58, 385.42, 396.53, 407.92, 419.58, 431.54, 443.79, 456.34, 469.2, 482.38, 495.87, 509.7, 523.86, 538.37, 553.23, 568.46, 584.05,
  ];
  const MONSTER_EVASION_TABLE = [
    24, 30, 36, 43, 49, 56, 63, 70, 77, 84, 91, 98, 105, 113, 120, 128, 136, 144, 152, 160,
    168, 176, 185, 193, 202, 211, 220, 229, 238, 247, 257, 266, 276, 286, 296, 306, 316, 326, 337, 347,
    358, 369, 380, 391, 403, 414, 426, 438, 449, 462, 474, 486, 499, 511, 524, 537, 551, 564, 578, 591,
    605, 619, 634, 648, 663, 677, 692, 708, 723, 738, 754, 770, 786, 803, 819, 836, 853, 870, 887, 905,
    923, 941, 959, 977, 996, 1015, 1034, 1053, 1073, 1093, 1113, 1133, 1154, 1174, 1195, 1217, 1238, 1260, 1282, 1304,
  ];
  const MONSTER_ARMOUR_TABLE = [
    3, 6, 8, 10, 13, 16, 19, 22, 26, 30, 34, 39, 43, 49, 54, 60, 67, 73, 81, 89,
    97, 106, 116, 126, 137, 149, 161, 174, 189, 204, 220, 237, 255, 274, 295, 317, 340, 364, 391, 418,
    448, 479, 512, 547, 585, 624, 666, 711, 758, 808, 861, 917, 976, 1039, 1105, 1176, 1250, 1329, 1412, 1500,
    1594, 1692, 1796, 1906, 2023, 2146, 2276, 2413, 2558, 2712, 2874, 3044, 3225, 3416, 3617, 3829, 4053, 4290, 4540, 4803,
    5081, 5375, 5684, 6011, 6355, 6718, 7101, 7505, 7930, 8379, 8852, 9351, 9877, 10431, 11015, 11630, 12279, 12962, 13682, 14441,
  ];
  const MONSTER_AILMENT_THRESHOLD_TABLE = [
    15, 20, 24, 28, 34, 39, 46, 52, 60, 70, 81, 95, 110, 126, 144, 171, 193, 218, 245, 275,
    306, 340, 376, 413, 455, 497, 543, 590, 641, 695, 752, 812, 874, 950, 1033, 1123, 1220, 1326, 1442, 1568,
    1705, 1854, 2015, 2192, 2384, 2564, 2757, 2966, 3188, 3426, 3681, 3955, 4247, 4560, 4895, 5254, 5638, 6049, 6489, 6959,
    7462, 8001, 8576, 9193, 9649, 10228, 10841, 11492, 12181, 18272, 19369, 20531, 21763, 23068, 34602, 36679, 38879, 41212, 43685, 65527,
    68415, 71303, 74191, 77079, 79967, 82855, 85743, 88631, 91519, 94407, 97295, 100183, 103071, 105959, 108847, 111735, 114623, 117511, 120399, 123287,
  ];
  const MONSTER_POISE_THRESHOLD_TABLE = [
    30, 40, 48, 57, 67, 79, 93, 106, 122, 142, 165, 192, 220, 254, 290, 344, 390, 437, 488, 542,
    599, 659, 724, 791, 862, 937, 1015, 1097, 1183, 1273, 1367, 1464, 1567, 1660, 1758, 1864, 1976, 2093, 2219, 2352,
    2494, 2644, 2804, 2971, 3150, 3369, 3598, 3846, 4109, 4387, 4685, 5002, 5338, 5697, 6078, 6485, 6915, 7377, 7866, 8386,
    8940, 9528, 10153, 10819, 26703, 28651, 30662, 32890, 35192, 53405, 57263, 61392, 65810, 70537, 106973, 114630, 122820, 131580, 140949, 213635,
    225270, 236905, 248540, 260175, 271810, 283445, 295080, 306715, 318350, 329985, 341620, 353255, 364890, 376525, 388160, 399795, 411430, 423065, 434700, 446335,
  ];
  const IMPALE_STORAGE = 0.30;
  const BROKEN_ARMOUR_TAKEN = 0.25;
  const CRIMSON_BLEED_SECONDS = 1;
  const POE2_AILMENT_CONST = Object.freeze({
    POISON_PERCENT_BASE: 0.2, // 1200%/min = 20%/s
    POISON_DURATION_BASE: 4, // BasePoisonDuration = 4s
    BLEED_PERCENT_BASE: 0.3, // 1800%/min = 30%/s
    BLEED_DURATION_BASE: 8, // BaseBleedingDuration = 8s
    IGNITE_PERCENT_BASE: 0.2, // 1200%/min = 20%/s
    IGNITE_DURATION_BASE: 5, // BaseIgniteDuration = 5s
    IGNITE_CHANCE_MULT: 20, // IgniteChanceMultiplier = 20
    BASE_FLAMMABILITY_DURATION: 8, // BaseFlammabilityDuration = 8s
    SHOCK_CHANCE_MULT: 25, // ShockChanceMultiplier = 25
    BASE_SHOCK_MAGNITUDE: 20, // BaseShockMagnitude = 20%
    BASE_SHOCK_DURATION: 8, // BaseShockDuration = 8s
    SHOCK_MAX: 100,
    CHILL_EFFECT_MULT: 100, // ChillEffectMultiplier = 100
    CHILL_MAX_EFFECT: 50, // ChillMaxEffect = 50%
    BASE_CHILL_DURATION: 8, // BaseChillDuration = 8s
    FREEZE_DAMAGE_SCALE: 2.1, // FreezeDamageScale
    ELECTROCUTE_DAMAGE_SCALE: 1.7, // ElectrocuteDamageScale
    HEAVY_STUN_DAMAGE_SCALE: 0.58, // HeavyStunDamageScale
    PIN_DAMAGE_SCALE: 4.2, // PinDamageScale
    MELEE_STUN_MORE: 1.5, // +50% more Heavy Stun buildup for Melee hits
    PHYSICAL_STUN_MORE: 1.5, // +50% more Heavy Stun buildup for Physical hits
    BOSS_POISE_MULT: 18.78, // (1 + 5.0) Unique * (1 + 2.13) Map Boss
    DOT_DPS_CAP: 35791394, // (2^31 - 1) / 60
  });

  const AILMENT_MOD_HINT_RX =
    /poison|bleed|ignit|flammab|shock|chill|freez|electrocut|stun|pin|ailment|break|aggravat|on you/;
  const r2Fast = (v) => Math.round((v || 0) * 100) / 100;
  const r1Fast = (v) => Math.round((v || 0) * 10) / 10;
  function solveDamagingAilmentHelper(
    hitRate,
    effCritChance,
    critMultRatio,
    chanceOnHit,
    chanceOnCrit,
    srcMin,
    srcMax,
    percentBase,
    durationBase,
    durationMod,
    rateMod,
    magMult,
    maxStacks,
    dotRes,
    dotTakenInc,
  ) {
    const ch = chanceOnHit * (1 - effCritChance) + chanceOnCrit * effCritChance;
    const dur = (durationBase * Math.max(0.05, durationMod)) / Math.max(0.05, rateMod);
    if (!(ch > 0) || !(srcMax > 0) || !(magMult > 0)) {
      return { chance: 0, duration: dur, maxStacks, rawStacks: 0, expectedStacks: 0, perStackDps: 0, dps: 0, totalDamage: 0 };
    }
    const rawStacks = hitRate * (ch / 100) * dur;
    const expectedStacks = Math.min(maxStacks, rawStacks);
    const stackPotential = maxStacks > 0 ? rawStacks / maxStacks : 0;
    const rollAvg =
      stackPotential > 1
        ? (rawStacks - (maxStacks - 1) / 2) / (rawStacks + 1)
        : 0.5;
    const hAvg = srcMin + (srcMax - srcMin) * rollAvg;
    const cAvg = hAvg * critMultRatio;
    const ailCritChance =
      effCritChance > 0
        ? 1 - Math.pow(1 - effCritChance, Math.max(stackPotential, 1))
        : 0;
    const cFromHit = chanceOnHit * (1 - ailCritChance);
    const cFromCrit = chanceOnCrit * ailCritChance;
    const cSum = cFromHit + cFromCrit;
    const weightedSrc = cSum > 0 ? (hAvg * cFromHit + cAvg * cFromCrit) / cSum : 0;
    const baseVal = weightedSrc * percentBase * magMult;
    // CalcOffence.lua applicationVal uses one roll, independent of overlapping stacks.
    const application = (srcMin + srcMax) / 2 *
      (chanceOnHit * (1 - effCritChance) + chanceOnCrit * effCritChance * critMultRatio) / ch;
    const effMult = Math.max(0, 1 - Math.min(0.75, Math.max(-2, dotRes))) * (1 + dotTakenInc);
    const perStackDps = baseVal * rateMod * effMult;
    const dpsVal = Math.min(POE2_AILMENT_CONST.DOT_DPS_CAP, perStackDps * expectedStacks);
    return {
      // CalcOffence 5725 reports the chance for the winning roll after
      // crit weighting. Stack counts still use the application chance.
      chance: ch, rollChance:cSum,
      duration: dur,
      maxStacks,
      expectedStacks, rawStacks,
      perStackDps,
      dps: dpsVal,
      unmitigatedDamage: application * percentBase * magMult * rateMod * dur,
      totalDamage: dpsVal * dur,
    };
  }
  function makeBuildupHelper(pct, hitRate) {
    if (!(pct > 0)) return { buildupPerHitPct: 0, hitsToTrigger: null, secondsToTrigger: null };
    const hits = 100 / pct;
    const secs = hitRate > 0 ? hits / hitRate : null;
    return {
      buildupPerHitPct: r2Fast(pct),
      hitsToTrigger: r2Fast(hits),
      secondsToTrigger: secs != null ? r2Fast(secs) : null,
    };
  }

  const CONDITIONAL_RX =
    /\b(?:while|per|if|against|when|recently|for each|within|every|in your presence|on full life|on low life|on kill|on hit|on critical|after \d|if you've|if you have|you've killed|you have killed|you've crit|dealt a critical|been hit|haven't been hit|not on low|surrounded|stationary|moving|channelling|shapeshifted|wielding|dual wielding|equipped|consumed|expended|empowered attacks?|broken armour|bleeding|ignited|shocked|frozen|chilled|poisoned|blinded|stunned|pinned|maimed|electrocuted|marked|cursed|exposed|low life|full life|ally|allies|minion|totem|herald|archon|banner|flask|charge|combo|rage|darkness|stealth)\b/i;

  const SKIP_GEAR_LINE_RX =
    /^(?:Rarity:|Item Class:|Unique ID:|Implicits?:|Requirements?:|Requires:|Level:|LevelReq:|Str:|Dex:|Int:|Sockets:|Rune:|Charm Slots:|Item Level:|Quality:|Armour:|Evasion(?: Rating)?:|Energy Shield:|Runic Ward:|Ward:|Block Chance:|Spirit:|Physical Damage:|Elemental Damage:|Chaos Damage:|Critical Hit Chance:|Attacks per Second:|Weapon Range:|Crafted:|Prefix:|Suffix:|Variant:|Selected Variant:|Has Alt Variant:|Radius:|Limited to:|ArmourBasePercentile:|EvasionBasePercentile:|EnergyShieldBasePercentile:|Corrupted$|--------|\{)/i;

  // PoE 2 1.0 weapon base archetypes (min, max base physical damage, base APS, base Crit %)
  const WEAPON_SPECIFIC_BASES = [
    ["lumbering talisman", { min: 55, max: 83, aps: 1.1, crit: 5.0, kind: "talisman" }],
    ["changeling talisman", { min: 44, max: 72, aps: 1.25, crit: 6.0, kind: "talisman" }],
    ["primal talisman", { min: 50, max: 78, aps: 1.2, crit: 6.0, kind: "talisman" }],
    ["feral talisman", { min: 46, max: 74, aps: 1.3, crit: 6.5, kind: "talisman" }],
    ["barrier quarterstaff", { min: 46, max: 84, aps: 1.35, crit: 10.0, kind: "quarterstaff" }],
    ["aeonic quarterstaff", { min: 48, max: 88, aps: 1.4, crit: 10.0, kind: "quarterstaff" }],
    ["slicing quarterstaff", { min: 44, max: 82, aps: 1.45, crit: 10.5, kind: "quarterstaff" }],
    ["gothic quarterstaff", { min: 46, max: 86, aps: 1.4, crit: 11.5, kind: "quarterstaff" }],
  ];

  const WEAPON_CLASS_BASES = [
    [/\btalisman\b/i, { min: 48, max: 76, aps: 1.25, crit: 6.0, kind: "talisman" }],
    [/\bquarterstaff\b|\bwarstaff\b/i, { min: 44, max: 82, aps: 1.4, crit: 10.0, kind: "quarterstaff" }],
    [/\btwo hand mace\b|\bgreathammer\b|\bgreatclub\b|\bmaul\b/i, { min: 64, max: 108, aps: 1.05, crit: 5.0, kind: "mace2h" }],
    [/\bmace\b|\bclub\b|\bmorning star\b|\bhammer\b/i, { min: 34, max: 58, aps: 1.25, crit: 5.0, kind: "mace" }],
    [/\bcrossbow\b|\barbalest\b/i, { min: 46, max: 86, aps: 1.55, crit: 5.0, kind: "crossbow" }],
    [/\bbow\b/i, { min: 38, max: 72, aps: 1.25, crit: 5.0, kind: "bow" }],
    [/\bspear\b/i, { min: 32, max: 62, aps: 1.5, crit: 6.5, kind: "spear" }],
    [/\btwo hand sword\b|\bgreatsword\b|\blongsword\b/i, { min: 52, max: 94, aps: 1.25, crit: 6.0, kind: "sword2h" }],
    [/\bsword\b|\brapier\b|\bsabre\b|\bblade\b/i, { min: 32, max: 58, aps: 1.45, crit: 6.5, kind: "sword" }],
    [/\btwo hand axe\b|\bgreataxe\b/i, { min: 58, max: 102, aps: 1.15, crit: 5.0, kind: "axe2h" }],
    [/\baxe\b|\bcleaver\b/i, { min: 34, max: 62, aps: 1.35, crit: 5.0, kind: "axe" }],
    [/\bdagger\b|\bkris\b/i, { min: 26, max: 52, aps: 1.55, crit: 11.0, kind: "dagger" }],
    [/\bclaw\b/i, { min: 28, max: 56, aps: 1.55, crit: 8.0, kind: "claw" }],
    [/\bflail\b/i, { min: 32, max: 60, aps: 1.35, crit: 8.0, kind: "flail" }],
    [/\bwand\b/i, { min: 22, max: 42, aps: 1.4, crit: 7.0, kind: "wand", isCaster: true }],
    [/\bsceptre\b/i, { min: 24, max: 44, aps: 1.3, crit: 7.0, kind: "sceptre", isCaster: true }],
    [/\bstaff\b/i, { min: 34, max: 64, aps: 1.25, crit: 7.5, kind: "staff", isCaster: true }],
  ];

  const NON_WEAPON_OFFHAND_RX = /\b(?:shield|buckler|focus|quiver)\b/i;

  const ARMOUR_ITEM_CLASSES = new Set([
    "Helmet",
    "Body Armour",
    "Gloves",
    "Boots",
    "Tower Shield",
    "Crest Shield",
    "Targe",
    "Buckler",
    "Focus",
    "Shield",
  ]);

  const SLOT_TO_ITEM_CLASS = {
    helmet: "Helmet",
    body: "Body Armour",
    gloves: "Gloves",
    boots: "Boots",
    shield: "Shield",
    focus: "Focus",
    quiver: "Quiver",
    amulet: "Amulet",
    ring: "Ring",
    belt: "Belt",
    flask: "Flask",
    jewel: "Jewel",
    wand: "Wand",
    sceptre: "Sceptre",
    staff: "Staff",
    talisman: "Talisman",
    bow: "Bow",
    crossbow: "Crossbow",
    sword: "Sword",
    mace: "Mace",
    dagger: "Dagger",
  };

  // =========================================================================
  // Unified Data-Driven Mechanic Registry (All 6 PoE 2 1.0 Tree Quadrants)
  // =========================================================================
  const MECHANIC_REGISTRY = [
    {
      id: "impale",
      label: "Impale",
      legacyKey: "impale",
      aliases: ["impales", "impaling"],
      category: "debuff",
      stateKey: null,
      uptimeKey: "impaleChance",
      baseDurationSec: 8,
      synergyEligible: true,
      matchRx: /\bimpale/i,
      excludeRx: null,
      enablerPatterns: [/\bimpale(?:s|d|ing)?\b.*on hit|\bchance.*to impale|\bcritical hits impale|\bhits with .*impale|\bimpale support/i],
      spenderPatterns: [/\bextract(?:s|ed|ing)?\b.*impale|\bexcision\b/i],
      payoffPatterns: [/\bimpale magnitude|\bmaximum impales|\bextract.*additional impale|\bextracted impale/i],
      preferredSupportTags: ["impale"],
      supportMatchPatterns: [/\bimpale|\bexcision|\bcrystalline shards/i],
      preferredSupports: ["Impale", "Excision", "Crystalline Shards"],
    },
    {
      id: "daze",
      label: "Daze",
      legacyKey: "daze",
      aliases: ["dazed", "dazing"],
      category: "debuff",
      stateKey: "enemyDazed",
      uptimeKey: "enemyDazed",
      baseDurationSec: 8,
      synergyEligible: true,
      matchRx: /\bdaz(?:e|ed|es|ing)\b/i,
      excludeRx: /daze you/i,
      enablerPatterns: [/\bchance.*to daze|\bdazes? on hit|\bhits daze|\bdaze on crit|\bconcussive spells|\bopening move/i],
      spenderPatterns: [/\bconsum(?:e|ing|ed)\b.*daze/i],
      payoffPatterns: [/\bagainst dazed|\bmagnitude of daze|\bdaze magnitude|\bdaze duration/i],
      preferredSupportTags: ["daze"],
      supportMatchPatterns: [/\bdaze\b|\bconcussive spells|\bopening move/i],
      preferredSupports: ["Daze", "Concussive Spells", "Opening Move"],
    },
    {
      id: "blind",
      label: "Blind",
      legacyKey: "blind",
      aliases: ["blinded", "blinding"],
      category: "debuff",
      stateKey: "enemyBlinded",
      uptimeKey: "enemyBlinded",
      baseDurationSec: 4,
      synergyEligible: true,
      matchRx: /\bblind(?:ed|ing|s)?\b/i,
      excludeRx: /^cannot be blinded|immune to blind|blind on you/i,
      enablerPatterns: [/\bchance.*to blind|\bblind(?:s|ing)? enemies|\bare blinded|\bsurprise attack|\bcatha's brilliance/i],
      spenderPatterns: [/\bblindside\b/i],
      payoffPatterns: [/\bblind effect|\bblind duration|\bagainst blinded|\bper blinded|\bblinded by you|\bblindside|\bblinding potency/i],
      preferredSupportTags: ["blind"],
      supportMatchPatterns: [/\bblind|\bsurprise attack|\bcatha's brilliance/i],
      preferredSupports: ["Surprise Attack", "Blindside", "Blinding Potency"],
      payoffSupports: ["Blindside", "Blinding Potency"],
    },
    {
      id: "armour_break",
      label: "Broken Armour",
      legacyKey: "armourBreak",
      aliases: ["armourbreak", "broken_armour", "broken armour", "fully_broken_armour", "armour break"],
      category: "debuff",
      stateKey: "enemyArmourBroken",
      uptimeKey: "enemyArmourBroken",
      baseDurationSec: 12,
      synergyEligible: true,
      matchRx: /armour break|broken armour|break(?:s|ing)? (?:\d+% increased )?armour/i,
      excludeRx: /reduced armour break taken/i,
      enablerPatterns: [/\bbreak(?:s|ing)? armour|\barmour break\b|\bbrittle armour|\bcorrosion|\buruk's smelting|\bbreachlord's rift|\bsplinter/i],
      spenderPatterns: [/\bconsum(?:e|ing|ed)\b.*broken armour|\bexploit weakness|\bbattershout|\barmour implosion/i],
      payoffPatterns: [/\beffect of fully broken armour|\barmour break effect|\barmour break duration|\bagainst (?:enemies with )?(?:fully )?broken armour|\bfully broken armour you inflict (?:also )?increases|\bbreak \d+% increased armour/i],
      preferredSupportTags: ["armourBreak"],
      supportMatchPatterns: [/armour break|brittle armour|armour demolisher|corrosion|uruk's smelting|exploit weakness|breachlord's rift/i],
      preferredSupports: ["Armour Break III", "Armour Break II", "Armour Break", "Brittle Armour", "Armour Demolisher II", "Armour Demolisher I", "Corrosion", "Uruk's Smelting", "Exploit Weakness"],
    },
    {
      id: "combo",
      label: "Combo",
      legacyKey: "combo",
      aliases: ["culmination"],
      category: "charge_resource",
      stateKey: null,
      uptimeKey: "effectiveCombo",
      baseDurationSec: 6,
      synergyEligible: true,
      matchRx: /\bcombo\b/i,
      excludeRx: null,
      enablerPatterns: [/\bbuild an additional combo|\bgain an additional combo|\bcombo gain|\bpracticed combo/i],
      spenderPatterns: [/\bexpend(?:s|ing)?\b.*combo|\bconsum(?:e|ing|ed)\b.*combo|\bculmination|\bcombo finisher|\bailith's chimes|\bgarukhan's resolve/i],
      payoffPatterns: [/\bper combo consumed|\bcombo gain|\bbuild an additional combo|\bmore .*per combo/i],
      preferredSupportTags: ["combo"],
      supportMatchPatterns: [/culmination|combo finisher|practiced combo|ailith's chimes|garukhan's resolve/i],
      preferredSupports: ["Culmination II", "Culmination I", "Combo Finisher II", "Combo Finisher I", "Practiced Combo"],
    },
    {
      id: "bleed",
      label: "Bleed",
      legacyKey: "bleed",
      aliases: ["bleeding"],
      category: "ailment",
      stateKey: "enemyBleeding",
      uptimeKey: "enemyBleeding",
      baseDurationSec: POE2_AILMENT_CONST.BLEED_DURATION_BASE,
      synergyEligible: true,
      matchRx: /\bbleed(?:ing|s)?\b/i,
      excludeRx: /bleeding on you|immune to bleeding|cannot be inflicted with bleeding|remove bleeding on you|cannot inflict bleeding on you/i,
      enablerPatterns: [/\bchance to inflict bleeding|\binflict(?:s|ing)? bleeding|\bbleed (?:i|ii|iii)\b/i],
      spenderPatterns: [/\bconsum(?:e|ing|ed)\b.*bleeding|\bbloodlust\b|\baggravate/i],
      payoffPatterns: [/\bmagnitude of bleeding|\bbleeding magnitude|\bbleeding duration|\bbleeding you inflict deals damage|\bagainst bleeding|\bkilled a bleeding/i],
      preferredSupportTags: ["bleed"],
      supportMatchPatterns: [/\bbleed\b|\bbloodlust|\bdeep cuts/i],
      preferredSupports: ["Bleed III", "Bleed II", "Bleed I", "Deep Cuts II", "Bloodlust", "Bleed IV"],
    },
    {
      id: "poison",
      label: "Poison",
      legacyKey: "poison",
      aliases: ["poisoned", "poisoning"],
      category: "ailment",
      stateKey: "enemyPoisoned",
      uptimeKey: "enemyPoisoned",
      baseDurationSec: POE2_AILMENT_CONST.POISON_DURATION_BASE,
      synergyEligible: true,
      matchRx: /\bpoison(?:ed|ing|s)?\b/i,
      excludeRx: /poison on you|immune to poison|remove poison on you/i,
      enablerPatterns: [/\bchance to poison|\binflict(?:s|ing)? poison|\bpoison (?:i|ii|iii)\b/i],
      spenderPatterns: [/\bconsum(?:e|ing|ed)\b.*poison|\bdetonat/i],
      payoffPatterns: [/\bmagnitude of poison|\bpoison magnitude|\bpoison duration|\bpoisons? you inflict deal|\bagainst poisoned|\bdeadly poison/i],
      preferredSupportTags: ["poison"],
      supportMatchPatterns: [/\bpoison\b|\bdeadly poison|\bcorrosion/i],
      preferredSupports: ["Poison III", "Poison II", "Poison I", "Deadly Poison II", "Deadly Poison I", "Corrosion"],
    },
    {
      id: "ignite",
      label: "Ignite",
      legacyKey: "ignite",
      aliases: ["ignited", "igniting", "flammability", "burning"],
      category: "ailment",
      stateKey: "enemyIgnited",
      uptimeKey: "enemyIgnited",
      baseDurationSec: 4,
      synergyEligible: true,
      matchRx: /\bignit(?:e|ed|es|ing)\b|\bflammability\b/i,
      excludeRx: /ignite on you|ignites? inflicted on you|immune to ignite|remove ignite/i,
      enablerPatterns: [/\binflict(?:s|ing)? ignite|\bflammability|\bignite (?:i|ii|iii)\b|\bherald of ash/i],
      spenderPatterns: [/\bconsum(?:e|ing|ed)\b.*ignite|\bimmolate\b|\bcombustion\b/i],
      payoffPatterns: [/\bmagnitude of ignite|\bignite magnitude|\bignite duration|\bignites? you inflict deal|\bagainst ignited|\bsearing flame|\bimmolate/i],
      preferredSupportTags: ["ignite"],
      supportMatchPatterns: [/\bignite|\bsearing flame|\bimmolate|\bfire exposure|\bcombustion/i],
      preferredSupports: ["Ignite III", "Ignite II", "Ignite I", "Immolate", "Fire Exposure", "Searing Flame III"],
    },
    {
      id: "shock",
      label: "Shock",
      legacyKey: "shock",
      aliases: ["shocked", "shocking"],
      category: "ailment",
      stateKey: "enemyShocked",
      uptimeKey: "enemyShocked",
      baseDurationSec: POE2_AILMENT_CONST.BASE_SHOCK_DURATION,
      synergyEligible: true,
      matchRx: /\bshock(?:ed|ing|s)?\b/i,
      excludeRx: /aftershock|reduced (?:effect|duration) of shock on you|immune to shock|remove shock/i,
      enablerPatterns: [/\bchance to shock|\binflict(?:s|ing)? shock|\bshock conduction|\bherald of thunder|\bshocked ground/i],
      spenderPatterns: [/\bconsum(?:e|ing|ed)\b.*shock|\binnervate\b/i],
      payoffPatterns: [/\bmagnitude of shock|\bshock magnitude|\bshock duration|\bagainst shocked|\bamplification|\boveramplification/i],
      preferredSupportTags: ["shock"],
      supportMatchPatterns: [/\bshock\b|\bamplification|\boveramplification|\bshock conduction|\blightning exposure|\binnervate/i],
      preferredSupports: ["Shock", "Overamplification", "Amplification", "Shock Conduction II", "Shock Conduction I", "Lightning Exposure", "Innervate"],
    },
    {
      id: "electrocute",
      label: "Electrocute",
      legacyKey: "electrocute",
      aliases: ["electrocuted", "electrocution"],
      category: "ailment",
      stateKey: "enemyElectrocuted",
      uptimeKey: "enemyElectrocuted",
      baseDurationSec: 5,
      synergyEligible: true,
      matchRx: /\belectrocut(?:e|ed|es|ing|ion)\b/i,
      excludeRx: /cannot be electrocuted/i,
      enablerPatterns: [/\belectrocute(?:s|ing)? targets|\belectrocute buildup|\bcontributes to electrocution|\bvoltaic mark|\beonyr's thunder/i],
      spenderPatterns: [/\bconsum(?:e|ing|ed)\b.*electrocute|\bneural overload/i],
      payoffPatterns: [/\bagainst electrocuted|\benemies you electrocute|\belectrocution duration|\belectrocute buildup|\bprolonged electrocution/i],
      preferredSupportTags: ["electrocute"],
      supportMatchPatterns: [/electrocute|electrocution|eonyr's thunder|neural overload|breachlord's rift/i],
      preferredSupports: ["Electrocute", "Eonyr's Thunder", "Neural Overload", "Prolonged Electrocution", "Breachlord's Rift"],
    },
    {
      id: "chill_freeze",
      label: "Chill & Freeze",
      legacyKey: "freeze",
      aliases: ["freeze", "frozen", "chill", "chilled"],
      category: "ailment",
      stateKey: "enemyFrozen",
      uptimeKey: "enemyFrozen",
      baseDurationSec: 4,
      synergyEligible: true,
      matchRx: /\bfreez(?:e|es|ing)\b|\bfrozen\b|\bchill(?:ed|ing|s)?\b/i,
      excludeRx: /freeze threshold|freeze duration on you|chill on you|remove chill|immune to (?:freeze|chill)/i,
      enablerPatterns: [/\bfreeze buildup|\binflict(?:s|ing)? (?:freeze|chill)|\bherald of ice|\bdeep freeze|\bfreezing mark/i],
      spenderPatterns: [/\bconsum(?:e|ing|ed)\b.*freeze|\bbiting frost/i],
      payoffPatterns: [/\bagainst (?:frozen|chilled)|\benemies frozen by you|\bfreeze buildup|\bmagnitude of chill|\bchill magnitude|\bice bite|\bbiting frost/i],
      preferredSupportTags: ["freeze", "chill"],
      supportMatchPatterns: [/\bfreeze|\bbiting frost|\bice bite|\bcold exposure|\bdeep freeze/i],
      preferredSupports: ["Ice Bite II", "Ice Bite I", "Biting Frost II", "Biting Frost I", "Cold Exposure", "Freeze", "Deep Freeze"],
    },
    {
      id: "pin",
      label: "Pin",
      legacyKey: "pin",
      aliases: ["pinned", "pinning"],
      category: "debuff",
      stateKey: "enemyPinned",
      uptimeKey: "enemyPinned",
      baseDurationSec: 4,
      synergyEligible: true,
      matchRx: /\bpinn(?:ed|ing)\b|\bpin\b/i,
      excludeRx: /immune to pin|cannot be pinned/i,
      enablerPatterns: [/\bbuilds? pin|\bchance.*to pin|\bpin targets|\bpin (?:ii|iii)\b|\bbreaking pin|\bsitting duck/i],
      spenderPatterns: [/\bconsum(?:e|ing|ed)\b.*pin|\bbone shrapnel/i],
      payoffPatterns: [/\bagainst pinned|\benemies pinned by you|\bpin buildup|\bpin duration|\bpinned an enemy|\bpinned enemy/i],
      preferredSupportTags: ["pin"],
      supportMatchPatterns: [/\bpin\b|\bpinned\b|\bbreaking pin|\bsitting duck|\blockdown/i],
      preferredSupports: ["Sitting Duck", "Breaking Pin", "Pin II", "Pin III", "Pin", "Lockdown", "Pinned"],
    },
    {
      id: "maim",
      label: "Maim",
      legacyKey: "maim",
      aliases: ["maimed", "maiming"],
      category: "debuff",
      stateKey: "enemyMaimed",
      uptimeKey: "enemyMaimed",
      baseDurationSec: 4,
      synergyEligible: true,
      matchRx: /\bmaim(?:ed|ing|s)?\b/i,
      excludeRx: /immune to maim|inflict maim on you/i,
      enablerPatterns: [/\bchance.*to maim|\bmaim(?:s|ing)? (?:targets|enemies)|\bare maimed|\bbrambleslam/i],
      spenderPatterns: [/\bconsum(?:e|ing|ed)\b.*maim|\bundermine/i],
      payoffPatterns: [/\bagainst maimed/i],
      preferredSupportTags: ["maim"],
      supportMatchPatterns: [/\bmaim\b|\bundermine|\bbrambleslam/i],
      preferredSupports: ["Maim", "Undermine", "Brambleslam"],
    },
    {
      id: "heavy_stun",
      label: "Heavy Stun",
      legacyKey: "heavyStun",
      aliases: ["stun", "stunned", "crushing"],
      category: "debuff",
      stateKey: "enemyStunned",
      uptimeKey: "enemyStunned",
      baseDurationSec: 4,
      synergyEligible: true,
      matchRx: /\bheavy stun|\bstun buildup|\bagainst (?:heavy )?stunned|\bcrushing blow/i,
      excludeRx: /stun threshold|stun recovery|avoid being stunned|been heavy stunned recently/i,
      enablerPatterns: [/\bstun buildup|\bheavy stun(?:s|ning)?|\bcrushing blow|\bbrink|\bruthless|\bseismic cry/i],
      spenderPatterns: [/\bconsum(?:e|ing|ed)\b.*stun|\bboneshatter|\bretaliate|\boverpowering fury|\bimpact shockwave/i],
      payoffPatterns: [/\bagainst (?:heavy )?stunned|\bstun buildup|\bcrushing blow/i],
      preferredSupportTags: ["stun"],
      supportMatchPatterns: [/\bbrink|\bruthless|\bretaliate|\boverpowering fury|\bimpact shockwave|\benduring impact/i],
      preferredSupports: ["Retaliate II", "Retaliate I", "Ruthless", "Overpowering Fury", "Brink II", "Brink I", "Enduring Impact II"],
    },
    {
      id: "exposure",
      label: "Exposure",
      legacyKey: "exposure",
      aliases: ["exposed"],
      category: "debuff",
      stateKey: "enemyExposed",
      uptimeKey: "enemyExposed",
      baseDurationSec: 4,
      synergyEligible: true,
      matchRx: /\bexpos(?:ed|ure)\b/i,
      excludeRx: /immune to exposure/i,
      enablerPatterns: [/\binflict(?:s|ing)? exposure|\bhave exposure|\bapply exposure|\b(?:fire|cold|lightning) exposure|\bexposing cry/i],
      spenderPatterns: [],
      payoffPatterns: [/\bexposure effect|\bexposure you inflict|\bagainst enemies with exposure|\bagainst exposed|\bpotent exposure/i],
      preferredSupportTags: ["exposure"],
      supportMatchPatterns: [/exposure|exposing cry|potent exposure/i],
      preferredSupports: ["Cold Exposure", "Fire Exposure", "Lightning Exposure", "Exposing Cry", "Potent Exposure"],
    },
    {
      id: "curse",
      label: "Curses",
      legacyKey: "curse",
      aliases: ["cursed", "curses", "hex"],
      category: "debuff",
      stateKey: "enemyCursed",
      uptimeKey: "enemyCursed",
      baseDurationSec: 8,
      synergyEligible: true,
      matchRx: /\bcurs(?:e|ed|es|ing)\b|\bhex\b/i,
      excludeRx: /curses? on you|remove a curse|curse.*reflected/i,
      enablerPatterns: [/\bcurse all targets|\bcurse enemies|\bcursed ground|\bcurse on block/i],
      spenderPatterns: [/\bimpending doom|\bimminent doom|\bhex bloom/i],
      payoffPatterns: [/\bcurse magnitude|\beffect of (?:your )?curses|\bcurse duration|\badditional curse|\benemies you curse|\bagainst cursed|\bheightened curse/i],
      preferredSupportTags: ["curse"],
      supportMatchPatterns: [/curse|hex|doom/i],
      preferredSupports: ["Heightened Curse", "Cursed Ground", "Focused Curse", "Hex Bloom", "Impending Doom"],
    },
    {
      id: "mark",
      label: "Marks",
      legacyKey: "mark",
      aliases: ["marked", "marks"],
      category: "debuff",
      stateKey: "enemyMarked",
      uptimeKey: "enemyMarked",
      baseDurationSec: 8,
      synergyEligible: true,
      matchRx: /\bmark(?:ed|s|ing)?\b/i,
      excludeRx: /\bremnant/i,
      enablerPatterns: [/\bmark a target|\bpredator's mark|\bsniper's mark|\bvoltaic mark|\bfreezing mark|\bassassin's mark|\bbloodhound's mark/i],
      spenderPatterns: [/\bmark.*activat|\bconsum(?:e|ing|ed)\b.*mark/i],
      payoffPatterns: [/\beffect of (?:your )?mark|\bagainst marked|\benemies you mark|\bused a mark recently|\bmark skills have/i],
      preferredSupportTags: ["mark"],
      supportMatchPatterns: [/\bmark for death|\beternal mark|\bcharged mark|\bmark of siphoning/i],
      preferredSupports: ["Mark for Death II", "Mark for Death I", "Eternal Mark", "Charged Mark"],
    },
    {
      id: "warcry",
      label: "Warcries & Empowered Attacks",
      legacyKey: "warcry",
      aliases: ["warcries", "empowered", "empowered_attacks"],
      category: "combat_state",
      stateKey: "warcryRecently",
      uptimeKey: "warcryRecently",
      baseDurationSec: 4,
      synergyEligible: true,
      matchRx: /\bwarcry|\bwarcries|\bempowered attack/i,
      excludeRx: null,
      enablerPatterns: [/\bperform a warcry|\bempower(?:s|ing)? (?:subsequent|an additional|your)|\b(?:infernal|seismic|fortifying|ancestral) cry/i],
      spenderPatterns: [/\benraged warcry|\bbattershout/i],
      payoffPatterns: [/\bempowered attacks (?:deal|gain|have)|\bwarcry (?:speed|cooldown|duration|damage)|\bused a warcry recently|\bdifferent warcry/i],
      preferredSupportTags: ["warcry"],
      supportMatchPatterns: [/cry\b|warcry|empowered|overpowering fury|battershout/i],
      preferredSupports: ["Enraged Warcry II", "Enraged Warcry I", "Raging Cry", "Exposing Cry", "Overpowering Fury"],
    },
    {
      id: "rage",
      label: "Rage",
      legacyKey: "rage",
      aliases: ["berserk"],
      category: "charge_resource",
      stateKey: null,
      counterKey: "rage",
      uptimeKey: "rage",
      baseDurationSec: 4,
      synergyEligible: true,
      matchRx: /\brage\b/i,
      excludeRx: /no rage effect/i,
      enablerPatterns: [/\bgain \d+ rage|\bgrant(?:s|ing)? (?:you )?rage|\brage (?:i|ii|iii)\b|\braging cry/i],
      spenderPatterns: [/\brageforged|\bspend rage|\benraged warcry/i],
      payoffPatterns: [/\bmaximum rage|\bevery .*rage also grants|\bwhile you have rage|\bper rage|\brageforged/i],
      preferredSupportTags: ["rage"],
      supportMatchPatterns: [/\brage\b|\brageforged|\braging cry|\benraged warcry/i],
      preferredSupports: ["Rage III", "Rage II", "Rage I", "Rageforged II", "Rageforged I", "Raging Cry"],
    },
    {
      id: "power_charges",
      label: "Power Charges",
      legacyKey: "powerCharges",
      aliases: ["power_charge", "power charge", "charges"],
      category: "charge_resource",
      stateKey: null,
      counterKey: "powerCharges",
      uptimeKey: "powerCharges",
      baseDurationSec: 10,
      synergyEligible: true,
      matchRx: /\bpower charge/i,
      excludeRx: null,
      enablerPatterns: [/\bgain a power charge|\bgrant.*power charge|\badditional power charge|\bcharge profusion|\bailith's chimes/i],
      spenderPatterns: [/\bconsum(?:e|ed|ing) (?:a |all your )?power charge|\babiding hex/i],
      payoffPatterns: [/\bper power charge|\bmaximum power charge|\bpower charge duration|\bconsumed a power charge|\bgained a power charge/i],
      preferredSupportTags: ["power", "charges"],
      supportMatchPatterns: [/power charge|charge profusion|ailith's chimes|perpetual charge/i],
      preferredSupports: ["Charge Profusion II", "Charge Profusion I", "Ailith's Chimes", "Perpetual Charge"],
    },
    {
      id: "frenzy_charges",
      label: "Frenzy Charges",
      legacyKey: "frenzyCharges",
      aliases: ["frenzy_charge", "frenzy charge"],
      category: "charge_resource",
      stateKey: null,
      counterKey: "frenzyCharges",
      uptimeKey: "frenzyCharges",
      baseDurationSec: 10,
      synergyEligible: true,
      matchRx: /\bfrenzy charge/i,
      excludeRx: null,
      enablerPatterns: [/\bgain a frenzy charge|\bgrant.*frenzy charge|\badditional frenzy charge|\bcombat frenzy|\bcharge profusion/i],
      spenderPatterns: [/\bconsum(?:e|ed|ing) (?:a |all your )?frenzy charge|\bspent a frenzy charge|\bferocity\b/i],
      payoffPatterns: [/\bper frenzy charge|\bmaximum frenzy charge|\bfrenzy charge duration|\bconsumed a frenzy charge|\bspent a frenzy charge/i],
      preferredSupportTags: ["frenzy", "charges"],
      supportMatchPatterns: [/frenzy charge|ferocity|charge profusion|perpetual charge/i],
      preferredSupports: ["Ferocity", "Charge Profusion II", "Charge Profusion I", "Perpetual Charge"],
    },
    {
      id: "endurance_charges",
      label: "Endurance Charges",
      legacyKey: "enduranceCharges",
      aliases: ["endurance_charge", "endurance charge"],
      category: "charge_resource",
      stateKey: null,
      counterKey: "enduranceCharges",
      uptimeKey: "enduranceCharges",
      baseDurationSec: 10,
      synergyEligible: true,
      matchRx: /\bendurance charge/i,
      excludeRx: null,
      enablerPatterns: [/\bgain an? endurance charge|\bgrant.*endurance charge|\badditional endurance charge|\benduring impact|\barmour break/i],
      spenderPatterns: [/\bconsum(?:e|ed|ing) (?:an? |all your )?endurance charge|\bjagged ground|\bngamahu's fire/i],
      payoffPatterns: [/\bper endurance charge|\bmaximum endurance charge|\bendurance charge duration|\bconsumed an endurance charge/i],
      preferredSupportTags: ["endurance", "charges"],
      supportMatchPatterns: [/endurance charge|enduring impact|charge profusion|jagged ground|perpetual charge/i],
      preferredSupports: ["Enduring Impact II", "Enduring Impact I", "Charge Profusion II", "Jagged Ground"],
    },
    {
      id: "crit",
      label: "Critical Hits",
      legacyKey: "crit",
      aliases: ["critical"],
      category: "archetype",
      stateKey: "critRecently",
      uptimeKey: "critRecently",
      baseDurationSec: 4,
      synergyEligible: true,
      matchRx: /\bcritical\b|\bcrit\b/i,
      excludeRx: /reduced extra damage from critical|less extra damage from critical|never deal critical/i,
      enablerPatterns: [/\bcritical hit chance|\bguaranteed critical|\bbase critical|\bpinpoint critical/i],
      spenderPatterns: [/\bon critical hit|\bif you(?:'ve| have) (?:dealt a )?crit/i],
      payoffPatterns: [/\bcritical (?:spell |attack )?damage bonus|\bcritical hit chance|\bsupercritical|\bpinpoint critical/i],
      preferredSupportTags: ["crit"],
      supportMatchPatterns: [/critical|crit\b|blindside|garukhan's resolve|find weakness/i],
      preferredSupports: ["Supercritical", "Pinpoint Critical", "Inexorable Critical", "Find Weakness", "Blazing Critical"],
    },
    {
      id: "presence",
      label: "Presence",
      legacyKey: "presence",
      aliases: ["in_presence"],
      category: "combat_state",
      stateKey: "inPresence",
      uptimeKey: "inPresence",
      baseDurationSec: 0,
      synergyEligible: false,
      matchRx: /\bin your presence\b|\bpresence area\b/i,
      excludeRx: null,
      enablerPatterns: [/\bpresence area of effect/i],
      spenderPatterns: [],
      payoffPatterns: [/\bin your presence\b/i],
      preferredSupportTags: [],
      supportMatchPatterns: [/presence/i],
      preferredSupports: [],
    },
    {
      id: "companions_minions",
      label: "Companions & Minions",
      legacyKey: "companions",
      aliases: ["companion", "companions", "minion", "minions"],
      category: "archetype",
      stateKey: "hasCompanion",
      uptimeKey: "hasCompanion",
      baseDurationSec: 0,
      synergyEligible: false,
      matchRx: /\bcompanion|\bminion/i,
      excludeRx: null,
      enablerPatterns: [/\bsummon\b.*(?:companion|minion|wolf|skeleton)|\bsummon squire/i],
      spenderPatterns: [/\boffering/i],
      payoffPatterns: [/\bcompanion damage|\bwhile your companion|\bminions deal|\bminions have|\bfor each minion/i],
      preferredSupportTags: ["minion"],
      supportMatchPatterns: [/minion|companion|feeding frenzy|hulking minions|bidding/i],
      preferredSupports: ["Feeding Frenzy II", "Feeding Frenzy I", "Hulking Minions", "Bidding II"],
    },
    {
      id: "crossbow_reload",
      label: "Crossbow & Reload",
      legacyKey: "crossbow",
      aliases: ["crossbow", "reload", "bolts"],
      category: "archetype",
      stateKey: "reloadedRecently",
      uptimeKey: "reloadedRecently",
      baseDurationSec: 4,
      synergyEligible: false,
      matchRx: /\bcrossbow|\breload|\bbolt\b|\bammunition/i,
      excludeRx: null,
      enablerPatterns: [/\breload(?:ed|ing)?\b|\bdouble barrel|\bauto reload|\bnimble reload/i],
      spenderPatterns: [/\bfresh clip|\brapid clip/i],
      payoffPatterns: [/\bwith crossbows|\bcrossbow reload|\bbolt speed|\breloaded recently/i],
      preferredSupportTags: ["crossbow", "reload"],
      supportMatchPatterns: [/crossbow|reload|clip|barrel|ammo/i],
      preferredSupports: ["Rapid Clip", "Fresh Clip", "Double Barrel III", "Double Barrel II", "Nimble Reload"],
    },
    {
      id: "shapeshift",
      label: "Shapeshift",
      legacyKey: "shapeshift",
      aliases: ["shapeshifted", "animal_form"],
      category: "archetype",
      stateKey: "shapeshifted",
      uptimeKey: "shapeshifted",
      baseDurationSec: 0,
      synergyEligible: false,
      matchRx: /\bshapeshift|\banimal form/i,
      excludeRx: null,
      enablerPatterns: [/\bshapeshift into\b/i],
      spenderPatterns: [],
      payoffPatterns: [/\bwhile shapeshifted|\bshapeshifted to an animal form/i],
      preferredSupportTags: [],
      supportMatchPatterns: [/shapeshift/i],
      preferredSupports: [],
    },
    {
      id: "consecrated_ground",
      label: "Consecrated & Elemental Ground",
      legacyKey: "consecratedGround",
      aliases: ["consecrated", "ground"],
      category: "combat_state",
      stateKey: "onConsecratedGround",
      uptimeKey: "onConsecratedGround",
      baseDurationSec: 4,
      synergyEligible: false,
      matchRx: /\bconsecrated ground|\bshocked ground|\bchilled ground|\bignited ground/i,
      excludeRx: null,
      enablerPatterns: [/\bcreate consecrated ground|\bholy descent/i],
      spenderPatterns: [],
      payoffPatterns: [/\bwhile on (?:consecrated|shocked|chilled|ignited) ground/i],
      preferredSupportTags: [],
      supportMatchPatterns: [/consecrated|holy descent/i],
      preferredSupports: ["Holy Descent"],
    },
  ];

  const MECHANIC_REGISTRY_MAP = Object.fromEntries(MECHANIC_REGISTRY.map((m) => [m.id, m]));

  // =========================================================================
  // Playstyle & Rotation Context (B.playstyle + Plain-English Compiler)
  // =========================================================================
  const PLAYSTYLE_STATE_DEFS = [
    // Primary Self quick-toggles (shown directly)
    ["shapeshifted", "Shapeshifted", "self"],
    ["meleeRange", "Melee range", "self"],
    ["moving", "Moving", "self"],
    ["hitRecently", "Hit recently", "self"],
    ["critRecently", "Crit recently", "self"],
    ["killedRecently", "Killed recently", "self"],
    ["fullLife", "Full Life", "self"],
    ["lowLife", "Low Life", "self"],
    ["fullEs", "Full ES", "self"],
    // Extra Self combat states (tucked in collapsible <details>More combat states</details>)
    ["warcryRecently", "Warcry recently", "self", false],
    ["inPresence", "In Presence", "self", false],
    ["hasCompanion", "Has Companion", "self", false],
    ["hasMinions", "Has Minions", "self", false],
    ["reloadedRecently", "Reloaded recently", "self", false],
    ["onConsecratedGround", "Consecrated Ground", "self", false],
    ["lowEs", "Low ES", "self", false],
    // Primary Enemy quick-toggles (shown directly)
    ["enemyFrozen", "Frozen", "enemy"],
    ["enemyChilled", "Chilled", "enemy"],
    ["enemyShocked", "Shocked", "enemy"],
    ["enemyIgnited", "Ignited", "enemy"],
    ["enemyArmourBroken", "Armour broken", "enemy"],
    ["enemyStunned", "Heavy stunned", "enemy"],
    ["enemyBlinded", "Blinded", "enemy"],
    ["enemyDazed", "Dazed", "enemy"],
    ["enemyMaimed", "Maimed", "enemy"],
    ["enemyLowLife", "Enemy low life", "enemy"],
    // Extra Enemy combat states (tucked in collapsible <details>More combat states</details>)
    ["enemyPinned", "Pinned", "enemy", false],
    ["enemyElectrocuted", "Electrocuted", "enemy", false],
    ["enemyMarked", "Marked", "enemy", false],
    ["enemyCursed", "Cursed", "enemy", false],
    ["enemyExposed", "Exposed", "enemy", false],
    ["enemyMoving", "Target moving", "enemy", false],
    ["enemyBleeding", "Bleeding", "enemy", false],
    ["enemyPoisoned", "Poisoned", "enemy", false],
  ];

  const PLAYSTYLE_COUNTER_DEFS = [
    ["rage", "Rage", 0, 100],
    ["witherStacks", "Withered", 0, 10],
    ["powerCharges", "Power Charges", 0, 6],
    ["frenzyCharges", "Frenzy Charges", 0, 6],
    ["enduranceCharges", "Endurance Charges", 0, 6],
    ["combo", "Combo", 0, 20],
  ];

  const evalCanonicalGearSlot = slot => typeof AtlasTreeRules !== "undefined"
    ? AtlasTreeRules.canonicalGearSlot(slot) : String(slot || "").trim();

  function findSkillMetaEntry(build, skillGroup, skillIdx = null) {
    const metaList = Array.isArray(build?.skillMeta) ? build.skillMeta : null;
    if (!metaList || !metaList.length) return null;
    if (skillIdx != null && Number.isInteger(skillIdx) && skillIdx >= 0) {
      return metaList[skillIdx] || null;
    }
    const skills = Array.isArray(build?.skills) ? build.skills : [];
    if (Array.isArray(skillGroup)) {
      const refIdx = skills.indexOf(skillGroup);
      if (refIdx >= 0) return metaList[refIdx] || null;
      const nameLow = String(skillGroup[0] || "").toLowerCase();
      const byExact = skills.findIndex(
        (g) =>
          Array.isArray(g) &&
          g.length === skillGroup.length &&
          String(g[0] || "").toLowerCase() === nameLow &&
          g.every((s, idx) => s === skillGroup[idx]),
      );
      if (byExact >= 0 && metaList[byExact]) return metaList[byExact];
      const byName = skills.findIndex(
        (g) => Array.isArray(g) && String(g[0] || "").toLowerCase() === nameLow,
      );
      if (byName >= 0 && metaList[byName]) return metaList[byName];
    } else if (typeof skillGroup === "string") {
      const nameLow = skillGroup.toLowerCase();
      const byName = skills.findIndex(
        (g) => Array.isArray(g) && String(g[0] || "").toLowerCase() === nameLow,
      );
      if (byName >= 0 && metaList[byName]) return metaList[byName];
    }
    return null;
  }

  function getDisabledSupportsForGroup(build, skillGroup, skillIdx = null) {
    const meta = findSkillMetaEntry(build, skillGroup, skillIdx);
    const out = new Set();
    if (meta && Array.isArray(meta.disabled)) {
      for (const s of meta.disabled) {
        const clean = String(s || "").trim();
        if (clean) out.add(clean.toLowerCase());
      }
    }
    return out;
  }

  function getSkillLevelOverride(build, skillGroup, skillIdx = null) {
    const meta = findSkillMetaEntry(build, skillGroup, skillIdx);
    const lv = Number(meta?.level);
    return Number.isFinite(lv) && lv >= 1 ? Math.min(20, Math.max(1, Math.round(lv))) : 0;
  }

  // Classify active skills into Damage (Rotation weights) vs Buff / Warcry / Aura / Herald / Persistent / Guard / Curse / Mark / Meta
  const BUFF_ONLY_TAGS = new Set([
    "Buff",
    "Warcry",
    "Aura",
    "Herald",
    "Persistent",
    "Guard",
    "Curse",
    "Banner",
  ]);
  const ACTIVE_HIGH_UPTIME_BUFFS = new Set([
    "lunar blessing",
    "charged staff",
    "arctic howl",
    "blood rage",
    "demon form",
    "unbound avatar",
  ]);

  function classifySkillRole(skillGroupOrName) {
    const name = Array.isArray(skillGroupOrName)
      ? String(skillGroupOrName[0] || "").trim()
      : String(skillGroupOrName || "").trim();
    if (!name) return { role: "damage", kind: "damage", isBuffLike: false, defaultUptime: 0 };
    const gem = findActiveGem(name);
    const category = gem ? String(gem[1] || "") : "";
    const tagList = gem
      ? String(gem[2] || "")
          .split(/,\s*/)
          .filter(Boolean)
      : [];
    const tagSet = new Set([category, ...tagList]);
    if (/^(Punch|Unarmed Strike)$/i.test(name)) for (const tag of ["Melee","Strike","Area"]) tagSet.add(tag);

    let isBuffLike = false;
    let kind = "damage";

    if (category === "Buff" || category === "Warcry" || category === "Mark" || category === "Meta" || category === "Banner" || category === "Guard" || category === "Curse") {
      isBuffLike = true;
    } else {
      for (const t of BUFF_ONLY_TAGS) {
        if (tagSet.has(t)) {
          isBuffLike = true;
          break;
        }
      }
      // Pure Mark/Meta skills are utility/buff unless they are direct melee/strike/slam/projectile attacks (e.g. Pounce, Hand of Chayula)
      if (!isBuffLike && (tagSet.has("Mark") || tagSet.has("Meta"))) {
        const isDirectAttack =
          category === "Attack" &&
          (tagSet.has("Melee") || tagSet.has("Strike") || tagSet.has("Slam") || tagSet.has("Projectile"));
        if (!isDirectAttack) isBuffLike = true;
      }
    }

    if (!isBuffLike) {
      return { role: "damage", kind: "damage", isBuffLike: false, defaultUptime: 0 };
    }

    if (tagSet.has("Herald")) kind = "herald";
    else if (tagSet.has("Aura")) kind = "aura";
    else if (tagSet.has("Warcry")) kind = "warcry";
    else if (tagSet.has("Persistent")) kind = "persistent";
    else if (tagSet.has("Curse")) kind = "curse";
    else if (tagSet.has("Mark")) kind = "mark";
    else if (tagSet.has("Guard")) kind = "guard";
    else if (tagSet.has("Meta")) kind = "meta";
    else kind = "buff";

    const low = name.toLowerCase();
    let defaultUptime = 50;
    if (tagSet.has("Persistent") || tagSet.has("Aura") || tagSet.has("Herald")) {
      defaultUptime = 100;
    } else if (ACTIVE_HIGH_UPTIME_BUFFS.has(low)) {
      defaultUptime = 100;
    } else if (kind === "warcry" || kind === "buff") {
      defaultUptime = 50;
    } else if (kind === "curse" || kind === "mark") {
      defaultUptime = 80;
    } else {
      defaultUptime = 100;
    }

    return { role: "buff", kind, isBuffLike: true, defaultUptime };
  }

  function isBuffOrUtilitySkill(skillGroupOrName) {
    return classifySkillRole(skillGroupOrName).isBuffLike;
  }

  function lookupBuffGemCurveStat(skillName, gemLevel, statKey) {
    try {
      const curves =
        typeof AtlasEngine !== "undefined" &&
        AtlasEngine.getGemCurve &&
        AtlasEngine.getGemCurve(skillName);
      if (curves && curves.levels && typeof curves.levels === "object") {
        const lv = Math.max(1, Math.min(25, Math.round(Number(gemLevel) || 15)));
        const exact=Number(curves.levels[lv]?.extraStats?.[statKey]);
        if (Number.isFinite(exact)) return exact;
        const pts = [];
        for (const [k, obj] of Object.entries(curves.levels)) {
          const nk = Number(k);
          const v = obj?.extraStats?.[statKey];
          if (Number.isFinite(nk) && Number.isFinite(Number(v))) pts.push([nk, Number(v)]);
        }
        if (pts.length) {
          pts.sort((a, b) => a[0] - b[0]);
          for (const [k, v] of pts) if (k === lv) return v;
          if (lv < pts[0][0]) return pts[0][1];
          const last = pts[pts.length - 1];
          if (lv > last[0]) return last[1];
          for (let i = 0; i < pts.length - 1; i++) {
            const [l1, v1] = pts[i];
            const [l2, v2] = pts[i + 1];
            if (lv >= l1 && lv <= l2) {
              return Math.round(v1 + ((v2 - v1) * (lv - l1)) / Math.max(1, l2 - l1));
            }
          }
        }
      }
    } catch {}
    return null;
  }

  function getBuffEffectSpec(skillName, gemLevel = 15, build = null, playstyle = null) {
    const name = String(skillName || "").trim();
    const low = name.toLowerCase();
    const lv = Math.max(1, Math.min(25, Math.round(Number(gemLevel) || 15)));

    if (low === "lunar blessing") {
      const gainCold =
        lookupBuffGemCurveStat(name, lv, "wolf_lunar_blessing_all_damage_%_to_gain_as_cold_damage") ??
        (39 + lv);
      return {
        extraAttackCold: gainCold,
        moreWerewolfMeleePct: 15,
        summary: `+${gainCold}% Extra Cold + Moonbeams`,
      };
    }
    if (low === "infernal cry") {
      const gainFire =
        lookupBuffGemCurveStat(name, lv, "infernal_cry_exerted_attack_all_damage_%_to_gain_as_fire_%") ??
        (29 + lv);
      return {
        extraMeleeFire: gainFire,
        summary: `+${gainFire}% Extra Fire on Melee`,
      };
    }
    if (low === "ferocious roar") {
      const brk =
        lookupBuffGemCurveStat(name, lv, "warcry_grant_break_X_armour_on_hit") ??
        Math.round(40 * Math.pow(lv / 5, 2.2));
      return {
        moreMeleeAttackPct: 18,
        summary: `+18% Empowered Melee · Break ${brk} Armour`,
      };
    }
    if (low === "seismic cry") {
      return {
        summary: "One additional Aftershock per empowered Slam after a Heavy Stun",
      };
    }
    if (low === "ancestral cry") {
      return {
        moreStrikeSlamPct: 20,
        extraMeleeFire: 15,
        summary: `+20% Ancestral Strike/Slam · +15% Extra Fire`,
      };
    }
    if (low === "mantra of destruction") {
      const gainChaos =
        lookupBuffGemCurveStat(name, lv, "mantra_of_destruction_grant_all_damage_%_to_gain_as_chaos_with_attacks") ??
        (49 + lv);
      return {
        extraAttackChaos: gainChaos,
        summary: `+${gainChaos}% Extra Chaos on Attacks`,
      };
    }
    if (low === "charged staff") {
      const minPer =
        lookupBuffGemCurveStat(name, lv, "charged_staff_attack_minimum_added_lightning_damage_per_stack") ??
        Math.max(1, Math.round(lv * 0.15));
      const maxPer =
        lookupBuffGemCurveStat(name, lv, "charged_staff_attack_maximum_added_lightning_damage_per_stack") ??
        Math.max(2, Math.round(lv * 0.9));
      const stacks = Math.max(0, Math.min(6, Number(playstyle?.states?.powerCharges) || 0));
      const flatMin = Math.round(minPer * stacks);
      const flatMax = Math.round(maxPer * stacks);
      return {
        flatAttackLightMin: flatMin,
        flatAttackLightMax: flatMax,
        moreAttackPct: 0,
        summary: `+${flatMin}–${flatMax} Light to Attacks (${stacks} stacks)`,
      };
    }
    if (low === "berserk") {
      const rageEff =
        lookupBuffGemCurveStat(name, lv, "skill_base_rage_effect_+%_to_apply") ??
        (39 + lv);
      return {
        rageEffectPct: rageEff,
        summary: `+${rageEff}% Rage Effect`,
      };
    }
    if (low === "herald of ash") {
      return {
        extraAttackFire: 8,
        summary: `+8% Extra Fire · Overkill Ignite AoE`,
      };
    }
    if (low === "herald of ice") {
      return {
        incColdPct: 10,
        extraAttackCold: 6,
        summary: `+6% Extra Cold · +10% Cold · Shatter AoE`,
      };
    }
    if (low === "herald of thunder") {
      return {
        extraAttackLightning: 8,
        summary: `+8% Extra Lightning · Shock Bolts`,
      };
    }
    if (low === "herald of chayula") {
      const decay =
        lookupBuffGemCurveStat(name, lv, "skill_grants_apply_X_decay_on_hit_with_non_herald_attacks") ??
        Math.round(4 + lv * 4.5);
      return {
        extraAttackChaos: 6,
        decayDps: decay,
        summary: `+6% Extra Chaos · ${decay} Decay DoT`,
      };
    }
    if (low === "overwhelming presence") {
      const thr =
        Math.abs(
          lookupBuffGemCurveStat(name, lv, "skill_overwhelming_pressure_aura_enemy_ailment_threshold_+%_final") ??
            (14 + Math.round(lv * 0.55)),
        );
      return {
        incAilmentAndStunPct: thr,
        summary: `−${thr}% Enemy Ailment & Stun Threshold`,
      };
    }
    if (low === "scavenged plating") {
      return {
        moreArmourPct: 30,
        summary: `+30% More Armour (10 stacks) + Thorns`,
      };
    }
    if (low === "magma barrier") {
      const blk = 12 + lv;
      return {
        magmaBlockInc: blk,
        summary: `+${blk}% inc. Block Chance (Shield)`,
      };
    }
    if (low === "into the breach") {
      return {
        extraAttackChaos: 12,
        summary: `+12% Extra Chaos · Breach Flames`,
      };
    }
    if (low === "ghost dance") {
      return {
        ehpRecoveryPct: 6,
        summary: `Ghost Shrouds · +6% EHP Recovery`,
      };
    }
    if (low === "arctic howl") {
      return {
        extraAttackCold: 20,
        summary: `+20% Extra Cold on Empowered Attack`,
      };
    }
    if (low === "blood rage") {
      return {
        incAttackSpeedPct: 15,
        summary: `+15% Attack Speed · Frenzy on Kill`,
      };
    }
    return { summary: "Active buff / utility" };
  }

  function computeActiveBuffEffects(build, playstyle, options = {}) {
    const out = {
      extraAttack: { physical: 0, fire: 0, cold: 0, lightning: 0, chaos: 0 },
      extraMelee: { physical: 0, fire: 0, cold: 0, lightning: 0, chaos: 0 },
      flatAttackMin: { physical: 0, fire: 0, cold: 0, lightning: 0, chaos: 0 },
      flatAttackMax: { physical: 0, fire: 0, cold: 0, lightning: 0, chaos: 0 },
      incColdPct: 0,
      incAttackSpeedPct: 0,
      accuracyPct: 0,
      moreAttackPct: 0,
      moreMeleeAttackPct: 0,
      moreWerewolfMeleePct: 0,
      moreSlamPct: 0,
      moreStrikeSlamPct: 0,
      rageEffectPct: 0,
      decayDps: 0,
      moreArmourPct: 0,
      magmaBlockInc: null,
      ehpRecoveryPct: 0,
      activeBuffs: [],
    };
    if (!playstyle || !playstyle.buffUptimes || typeof playstyle.buffUptimes !== "object") {
      return out;
    }
    const skills = Array.isArray(build?.skills) ? build.skills : [];
    const seen = new Set(), uptimes=new Map();
    for (const [key,value] of Object.entries(playstyle.buffUptimes)) {
      const low=key.toLowerCase();
      if (!uptimes.has(low)) uptimes.set(low,value);
    }
    for (let i = 0; i < skills.length; i++) {
      const grp = skills[i];
      const name = String(grp?.[0] || "").trim();
      if (!name) continue;
      const low = name.toLowerCase();
      if (seen.has(low)) continue;
      seen.add(low);
      const rawPct=Object.hasOwn(playstyle.buffUptimes,name) ? playstyle.buffUptimes[name] : uptimes.get(low);
      if (rawPct == null) continue;
      const pct = Math.max(0, Math.min(100, Math.round(Number(rawPct) || 0)));
      const u = pct / 100;
      const lv =
        Number(options.gemLevel) ||
        getSkillLevelOverride(build, grp, i) ||
        Number(build?.skillDetails?.[i]?.gems?.[0]?.level) ||
        defaultGemLevel(build);
      const spec = getBuffEffectSpec(name, lv, build, playstyle);
      if (low === "magma barrier") {
        out.magmaBlockInc = Math.round((spec.magmaBlockInc || 0) * u);
      }
      if (u <= 0) continue;
      // sup_dex.lua Precision is a global effect of an active persistent buff.
      if (grp.includes("Precision I") || grp.includes("Precision II")) {
        const gem = findActiveGem(name);
        if (gem && /\bPersistent\b/.test(gem[2])) {
          out.accuracyPct = Math.max(out.accuracyPct, (grp.includes("Precision II") ? 50 : 30) * u);
        }
      }
      if (spec.extraAttackCold) out.extraAttack.cold += spec.extraAttackCold * u;
      if (spec.extraAttackFire) out.extraAttack.fire += spec.extraAttackFire * u;
      if (spec.extraAttackLightning) out.extraAttack.lightning += spec.extraAttackLightning * u;
      if (spec.extraAttackChaos) out.extraAttack.chaos += spec.extraAttackChaos * u;
      if (low === "infernal cry" || low === "seismic cry") {
        if (build.skillMeta?.[i]?.enabled !== false && build.skillDetails?.[i]?.enabled !== false &&
            build.skillDetails?.[i]?.gems?.[0]?.enabled !== false) {
          const quality = Number(build.skillMeta?.[i]?.quality ?? build.skillDetails?.[i]?.gems?.[0]?.quality) || 0;
          out[low === "infernal cry" ? "infernal" : "seismic"] = {uptime:u, quality, gain:spec.extraMeleeFire};
        }
      } else if (spec.extraMeleeFire) out.extraMelee.fire += spec.extraMeleeFire * u;
      if (spec.flatAttackLightMin) out.flatAttackMin.lightning += spec.flatAttackLightMin * u;
      if (spec.flatAttackLightMax) out.flatAttackMax.lightning += spec.flatAttackLightMax * u;
      if (spec.incColdPct) out.incColdPct += spec.incColdPct * u;
      if (spec.incAttackSpeedPct) out.incAttackSpeedPct += spec.incAttackSpeedPct * u;
      if (spec.moreAttackPct) out.moreAttackPct += spec.moreAttackPct * u;
      if (spec.moreMeleeAttackPct) out.moreMeleeAttackPct += spec.moreMeleeAttackPct * u;
      if (spec.moreWerewolfMeleePct) out.moreWerewolfMeleePct += spec.moreWerewolfMeleePct * u;
      if (spec.moreSlamPct) out.moreSlamPct += spec.moreSlamPct * u;
      if (spec.moreStrikeSlamPct) out.moreStrikeSlamPct += spec.moreStrikeSlamPct * u;
      if (spec.rageEffectPct) out.rageEffectPct += spec.rageEffectPct * u;
      if (spec.decayDps) out.decayDps += spec.decayDps * u;
      if (spec.moreArmourPct) out.moreArmourPct += spec.moreArmourPct * u;
      if (spec.ehpRecoveryPct) out.ehpRecoveryPct += spec.ehpRecoveryPct * u;
      out.activeBuffs.push({ name, uptimePct: pct, summary: spec.summary });
    }
    return out;
  }

  function stateUptime(val) {
    if (typeof val === "boolean") return val ? 1 : 0;
    const n = Number(val);
    if (!Number.isFinite(n) || n <= 0) return 0;
    if (n <= 1) return n;
    return Math.min(1, n / 100);
  }

  const contextFields = Object.entries(AtlasBuildContext.defaults);
  function defaultPlaystyle() {
    return {
      notes: "",
      target: "boss",
      rageMode: "auto",
      resistPenalty: null,
      enemyElePen: 0,
      impaleExtractor: false,
      defenceSetOverride: null,
      rotationMode: "auto",
      rotationLocks: {},
      rotation: [{ skillIdx: 0, weight: 100 }],
      buffUptimes: {},
      states: {
        shapeshifted: false,
        meleeRange: false,
        moving: false,
        hitRecently: false,
        critRecently: false,
        killedRecently: false,
        fullLife: false,
        lowLife: false,
        fullEs: false,
        lowEs: false,
        warcryRecently: false,
        inPresence: false,
        hasCompanion: false, companionCount: 0, companionInPresence: false,
        hasMinions: false, nearbyMinionCount: 0, nearbyAllyCount: 0, enemyInPresence: false,
        bloodStance: false, sandStance: false, readyStance: false, stanceChangedRecently: false,
        blockedRecently: false, parried: false, channelling: false, bannerActive: false, surrounded: false,
        blockedDamage: 0, companionLife: 0, recentAttackCrits: 0, gloryConsumed: 0, honourbound: false,
        reloadedRecently: false,
        onConsecratedGround: false,
        enemyFrozen: false,
        enemyChilled: false,
        enemyShocked: false,
        enemyIgnited: false,
        enemyArmourBroken: false,
        enemyStunned: false,
        enemyBlinded: false,
        enemyDazed: false,
        enemyMaimed: false,
        enemyPinned: false,
        enemyElectrocuted: false,
        enemyMarked: false,
        enemyExposed: false,
        enemyCursed: false,
        enemyMoving: false,
        enemyBleeding: false,
        enemyPoisoned: false,
        enemyLowLife: false,
        witherStacks: 0,
        rage: 0,
        powerCharges: 0,
        frenzyCharges: 0,
        enduranceCharges: 0,
        combo: 0,
      },
      mechanics: {
        overlapHits: 1,
        ancestralBoostUptime: 0,
        customMorePct: 0,
        impaleExtractor: false,
      },
      manualOverrides: {},
    };
  }

  function normalizePlaystyle(raw, build = null) {
    const base = defaultPlaystyle();
    if (!raw || typeof raw !== "object") return base;
    const target =
      raw.target === "mapping"
        ? "mapping"
        : raw.target === "campaign"
          ? "campaign"
          : "boss";
    const resistPenalty =
      raw.resistPenalty != null && Number.isFinite(Number(raw.resistPenalty))
        ? Math.max(-60, Math.min(0, Math.round(Number(raw.resistPenalty))))
        : null;
    const enemyElePen =
      raw.enemyElePen != null && Number.isFinite(Number(raw.enemyElePen))
        ? Math.max(0, Math.min(30, Number(raw.enemyElePen)))
        : 0;
    const impaleExtractor = !!(raw.impaleExtractor || raw.mechanics?.impaleExtractor);
    const defenceSetOverride =
      raw.defenceSetOverride === "I" || raw.defenceSetOverride === "II"
        ? raw.defenceSetOverride
        : null;
    const rotationMode = raw.rotationMode === "free" ? "free" : "auto";
    const rotationLocks = {};
    if (raw.rotationLocks && typeof raw.rotationLocks === "object") {
      for (const [lk, lv] of Object.entries(raw.rotationLocks)) {
        if (lk === "__proto__" || lk === "constructor" || lk === "prototype") continue;
        const idx = Number(lk);
        if (Number.isInteger(idx) && idx >= 0 && lv === true) {
          rotationLocks[String(idx)] = true;
        }
      }
    }
    const enemyLevels = {};
    for (const key of ["boss", "mapping", "campaign"]) {
      const level = raw.enemyLevels?.[key];
      if (level === "auto" || (Number.isInteger(level) && level >= 1 && level <= 85)) enemyLevels[key] = level;
    }
    const out = {
      ...(Object.keys(enemyLevels).length ? { enemyLevels } : {}),
      ...(raw.pinnaclePoise || raw.target === "pinnacle" ? { pinnaclePoise: true } : {}),
      notes: typeof raw.notes === "string" ? raw.notes : "",
      target,
      // Old saves with an explicitly pinned counter keep that override.
      rageMode: raw.rageMode === "cap" ? "cap" :
        raw.rageMode === "manual" || raw.manualOverrides?.rage === true || Object.hasOwn(raw.pinnedStates || {}, "rage") ? "manual" : "auto",
      resistPenalty,
      enemyElePen,
      impaleExtractor,
      defenceSetOverride,
      rotationMode,
      rotationLocks,
      rotation: [],
      buffUptimes: {},
      states: { ...base.states },
      mechanics: { ...base.mechanics, impaleExtractor },
      manualOverrides: {},
    };
    const skillCount = Array.isArray(build?.skills) ? build.skills.length : 0;
    if (Array.isArray(raw.rotation) && raw.rotation.length) {
      const seen = new Set();
      for (const r of raw.rotation) {
        const idx = Math.max(0, Math.floor(Number(r?.skillIdx) || 0));
        const weight = Math.max(0, Math.min(100, Number(r?.weight) || 0));
        if (weight <= 0 || seen.has(idx)) continue;
        if (skillCount > 0 && idx >= skillCount) continue;
        seen.add(idx);
        out.rotation.push({ skillIdx: idx, weight: Math.round(weight) });
      }
    }
    if (!out.rotation.length) {
      let firstDmgIdx = 0;
      if (skillCount > 0) {
        const found = build.skills.findIndex((g) => g?.[0] && !isBuffOrUtilitySkill(g));
        if (found >= 0) firstDmgIdx = found;
      }
      out.rotation = [{ skillIdx: firstDmgIdx, weight: 100 }];
    }
    if (raw.buffUptimes && typeof raw.buffUptimes === "object") {
      for (const [k, v] of Object.entries(raw.buffUptimes)) {
        const cleanKey = String(k || "").trim();
        if (!cleanKey || cleanKey === "__proto__" || cleanKey === "constructor" || cleanKey === "prototype") continue;
        const pct = Math.max(0, Math.min(100, Math.round(Number(v) || 0)));
        out.buffUptimes[cleanKey] = pct;
      }
    }
    const rs = raw.states || {};
    for (const [key] of PLAYSTYLE_STATE_DEFS) {
      if (key in rs) {
        const v = rs[key];
        if (typeof v === "boolean") out.states[key] = v;
        else {
          const num = Number(v);
          if (!Number.isFinite(num) || num <= 0) {
            out.states[key] = false;
          } else if (num < 1) {
            out.states[key] = +Math.max(0, Math.min(1, num)).toFixed(4);
          } else if (num === 1) {
            out.states[key] = true;
          } else {
            const pct = Math.max(0, Math.min(100, Math.round(num)));
            out.states[key] = pct >= 100 ? true : pct;
          }
        }
      }
    }
    for (const [key, , min, max] of PLAYSTYLE_COUNTER_DEFS) {
      if (key in rs) {
        out.states[key] = Math.max(min, Math.min(max, Math.round(Number(rs[key]) || 0)));
      }
    }
    for (const [key, initial] of contextFields) {
      if (Object.hasOwn(rs, key)) out.states[key] = typeof initial === "number" ? Math.max(0, Math.floor(+rs[key] || 0)) : !!rs[key];
    }
    if (raw.pinnedStates) out.pinnedStates = { ...raw.pinnedStates };
    // An automatic counter in a saved build is only a snapshot. Resolve the
    // actual stack count after collecting this candidate's generation and cap.
    if (out.rageMode === "auto") out.states.rage = 0;
    else if (Object.hasOwn(raw.pinnedStates || {}, "rage")) out.states.rage = Math.max(0, +raw.pinnedStates.rage || 0);
    const rm = raw.mechanics || {};
    out.mechanics.overlapHits = Math.max(
      1,
      Math.min(12, Math.round(Number(rm.overlapHits) || 1)),
    );
    out.mechanics.ancestralBoostUptime = Math.max(
      0,
      Math.min(100, Math.round(Number(rm.ancestralBoostUptime) || 0)),
    );
    out.mechanics.customMorePct = Math.max(
      -50,
      Math.min(200, Math.round(Number(rm.customMorePct) || 0)),
    );
    out.mechanics.impaleExtractor = impaleExtractor;
    if (raw.manualOverrides && typeof raw.manualOverrides === "object") {
      for (const [mk, mv] of Object.entries(raw.manualOverrides)) {
        if (!mk || mk === "__proto__" || mk === "constructor" || mk === "prototype") continue;
        if (mv === true) out.manualOverrides[mk] = true;
      }
    }
    return out;
  }

  /**
   * Pure largest-remainder rotation slider rebalancer for Auto 100% mode.
   * Guarantees integer weights in [0, 100] summing to EXACTLY 100 with zero NaNs
   * and zero division-by-zero when peer weights are 0%.
   */
  function rebalanceRotationWeights(weights, changedIdx, newValue, lockedMask = []) {
    const raw = Array.isArray(weights) ? weights : [];
    const n = raw.length;
    if (n === 0) return { weights: [], blocked: false, reason: null };
    const clean = raw.map((w) => {
      const num = Number(w);
      return Number.isFinite(num) && num > 0 ? num : 0;
    });
    const locks = clean.map((_, i) => Boolean(lockedMask && lockedMask[i]));
    if (n === 1) {
      return { weights: [100], blocked: false, reason: null };
    }
    const ci = Number.isInteger(changedIdx) && changedIdx >= 0 && changedIdx < n ? changedIdx : 0;
    const rawTarget = Number(newValue);
    const targetVal = Number.isFinite(rawTarget) ? Math.max(0, Math.min(100, Math.round(rawTarget))) : 0;

    // Distribute an integer total across `indices` proportionally to `basis`, using largest-remainder rounding
    const distributeLR = (indices, totalInt, basisArr) => {
      const res = new Map();
      if (!indices.length) return res;
      const safeTotal = Math.max(0, Math.round(totalInt));
      let basisSum = 0;
      for (const idx of indices) basisSum += Math.max(0, basisArr[idx] || 0);
      const quotas = indices.map((idx) => {
        const q = basisSum > 0 ? (Math.max(0, basisArr[idx] || 0) / basisSum) * safeTotal : safeTotal / indices.length;
        const fl = Math.floor(q);
        return { idx, fl, rem: q - fl, prev: Math.max(0, basisArr[idx] || 0) };
      });
      let floorSum = 0;
      for (const item of quotas) {
        floorSum += item.fl;
        res.set(item.idx, item.fl);
      }
      let deficit = safeTotal - floorSum;
      if (deficit > 0) {
        quotas.sort((a, b) => b.rem - a.rem || b.prev - a.prev || a.idx - b.idx);
        for (let k = 0; k < deficit && k < quotas.length; k++) {
          const id = quotas[k].idx;
          res.set(id, (res.get(id) || 0) + 1);
        }
      }
      return res;
    };

    const otherLocked = [];
    const otherUnlocked = [];
    for (let i = 0; i < n; i++) {
      if (i === ci) continue;
      if (locks[i]) otherLocked.push(i);
      else otherUnlocked.push(i);
    }

    // Clamp other locked weights to sum <= 100 cleanly
    let rawLockedSum = 0;
    const lockedVals = new Map();
    for (const idx of otherLocked) {
      const v = Math.max(0, Math.min(100, Math.round(clean[idx])));
      lockedVals.set(idx, v);
      rawLockedSum += v;
    }
    if (rawLockedSum > 100) {
      const scaled = distributeLR(otherLocked, 100, clean);
      rawLockedSum = 100;
      for (const [k, v] of scaled.entries()) lockedVals.set(k, v);
    }

    // If no other unlocked skill can absorb the change, preserve current valid 100% balance and report blocked cue
    if (otherUnlocked.length === 0) {
      const out = new Array(n).fill(0);
      for (const [k, v] of lockedVals.entries()) out[k] = v;
      out[ci] = Math.max(0, 100 - rawLockedSum);
      const actuallyChanged = targetVal !== out[ci];
      return {
        weights: out,
        blocked: actuallyChanged,
        reason: actuallyChanged ? "Unlock another skill or switch to Free" : null,
      };
    }

    const maxForChanged = Math.max(0, 100 - rawLockedSum);
    const v = Math.max(0, Math.min(maxForChanged, targetVal));
    const remaining = Math.max(0, 100 - rawLockedSum - v);
    const dist = distributeLR(otherUnlocked, remaining, clean);

    const out = new Array(n).fill(0);
    for (const [k, lv] of lockedVals.entries()) out[k] = lv;
    for (const [k, uv] of dist.entries()) out[k] = uv;
    out[ci] = v;

    // Final safety guarantee: exact sum === 100
    let sum = out.reduce((a, b) => a + b, 0);
    if (sum !== 100) {
      const adjIdx = otherUnlocked[0] ?? ci;
      out[adjIdx] = Math.max(0, out[adjIdx] + (100 - sum));
    }
    return {
      weights: out,
      blocked: false,
      reason: null,
    };
  }

  function parsePlaystyleText(text, build = null) {
    const rawText = String(text || "").trim();
    const ps = defaultPlaystyle();
    ps.notes = rawText;
    const chips = [];
    if (!rawText) return { playstyle: ps, chips, appliedCount: 0 };
    const low = rawText.toLowerCase();

    // 1. Target
    if (/\b(?:mapping|clear(?:ing)?|maps|trash|packs|white mobs)\b/i.test(low)) {
      ps.target = "mapping";
      chips.push({ kind: "target", key: "target", label: "Mapping", value: "mapping" });
    } else if (/\b(?:boss(?:es|ing)?|pinnacle|uber|single[- ]?target|rare and unique|unique enemy)\b/i.test(low)) {
      ps.target = "boss";
      if (/\b(?:pinnacle|uber)\b/i.test(low)) ps.pinnaclePoise = true;
      chips.push({ kind: "target", key: "target", label: "Boss", value: "boss" });
    }

    // 2. Skill Rotation weights (damage skills) & Active Buff / Warcry Uptimes
    const skills = Array.isArray(build?.skills) ? build.skills : [];
    const rotFound = [];
    if (skills.length) {
      const escRx = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const indexed = skills
        .map((g, idx) => ({
          idx,
          name: String(g?.[0] || "").trim(),
          role: classifySkillRole(g),
        }))
        .filter((x) => x.name)
        .sort((a, b) => b.name.length - a.name.length);
      for (const sk of indexed) {
        const nameRx = escRx(sk.name);
        if (sk.role.isBuffLike) {
          // Match "keep Lunar Blessing up 100%", "Lunar Blessing 80% uptime", "80% Lunar Blessing", "Lunar Blessing off", "keep Lunar Blessing up"
          const afterM = rawText.match(
            new RegExp(nameRx + "\\s*(?:up|uptime|at|for|to|:|=|\\()?\\s*(?:up\\s+)?(\\d{1,3})\\s*%", "i"),
          );
          const beforeM = rawText.match(
            new RegExp("(\\d{1,3})\\s*%\\s*(?:uptime\\s+)?(?:on\\s+|with\\s+|of\\s+)?" + nameRx, "i"),
          );
          const offM = rawText.match(
            new RegExp("(?:no\\s+|without\\s+|disable\\s+|drop\\s+)" + nameRx + "|" + nameRx + "\\s*(?:off|0%|disabled)", "i"),
          );
          const alwaysM = rawText.match(
            new RegExp("(?:keep|maintain|always(?:\\s+keep)?|100%\\s+)\\s*" + nameRx + "(?:\\s+up)?", "i"),
          );
          let pct = null;
          if (offM) pct = 0;
          else if (afterM || beforeM) pct = Math.max(0, Math.min(100, Number((afterM || beforeM)[1])));
          else if (alwaysM) pct = 100;
          if (pct != null) {
            ps.buffUptimes[sk.name] = pct;
            chips.push({
              kind: "buff",
              key: `buff:${sk.name}`,
              label: `${sk.name} ${pct}%`,
              value: pct,
            });
          }
          continue;
        }
        // Match "<Skill> 60%" or "<Skill> (60%)" or "<Skill> at/for 60%" or "60% <Skill>"
        const afterM = rawText.match(
          new RegExp(nameRx + "\\s*(?:at|for|to|:|=|\\()?\\s*(\\d{1,3})\\s*%", "i"),
        );
        const beforeM = rawText.match(
          new RegExp("(\\d{1,3})\\s*%\\s*(?:of\\s+)?(?:time\\s+)?(?:on\\s+|with\\s+)?" + nameRx, "i"),
        );
        const m = afterM || beforeM;
        if (m) {
          const w = Math.max(1, Math.min(100, Number(m[1])));
          rotFound.push({ skillIdx: sk.idx, name: sk.name, weight: w });
        }
      }
      // Also support "60/40 Shred and Cross Slash" or "70/30 Shred / Cross Slash"
      if (!rotFound.length) {
        const ratioM = rawText.match(/(\d{1,2})\s*\/\s*(\d{1,2})\s+([^.,;]+)/i);
        if (ratioM) {
          const w1 = Number(ratioM[1]);
          const w2 = Number(ratioM[2]);
          const phrase = ratioM[3].toLowerCase();
          const mentioned = indexed
            .filter((sk) => !sk.role.isBuffLike)
            .map((sk) => ({ ...sk, pos: phrase.indexOf(sk.name.toLowerCase()) }))
            .filter((sk) => sk.pos >= 0)
            .sort((a, b) => a.pos - b.pos);
          if (mentioned.length >= 2 && w1 + w2 > 0) {
            rotFound.push({ skillIdx: mentioned[0].idx, name: mentioned[0].name, weight: w1 });
            rotFound.push({ skillIdx: mentioned[1].idx, name: mentioned[1].name, weight: w2 });
          }
        }
      }
    }
    if (rotFound.length) {
      const totalW = rotFound.reduce((a, r) => a + r.weight, 0);
      ps.rotation = rotFound
        .map((r) => ({
          skillIdx: r.skillIdx,
          weight: Math.max(1, Math.round((r.weight / totalW) * 100)),
        }))
        .sort((a, b) => b.weight - a.weight || a.skillIdx - b.skillIdx);
      // Ensure weights sum cleanly to 100
      const sum = ps.rotation.reduce((a, r) => a + r.weight, 0);
      if (sum !== 100 && ps.rotation.length) ps.rotation[0].weight += 100 - sum;
      for (const r of ps.rotation) {
        const nm = skills[r.skillIdx]?.[0] || `Skill ${r.skillIdx + 1}`;
        chips.push({
          kind: "rotation",
          key: `rot:${r.skillIdx}`,
          label: `${r.weight}% ${nm}`,
          value: r.weight,
        });
      }
    }

    // 3. Boolean / Uptime states
    const stateRules = [
      ["shapeshifted", "Shapeshifted", /\b(?:shapeshift(?:ed|ing)?|werewolf|wolf form|bear form|wyvern form|animal form|beast form)\b/i, /\b(?:human form|not shapeshifted)\b/i],
      ["meleeRange", "Melee range", /\b(?:in melee|melee range|close range|point blank|face[- ]?tank)\b/i, /\b(?:ranged|at range|far away)\b/i],
      ["moving", "Moving", /\b(?:while moving|always moving|keep moving|stutter[- ]?step|on the move|moving)\b/i, /\b(?:stationary|standing still|not moving)\b/i],
      ["hitRecently", "Hit recently", /\b(?:hit recently|hitting recently|been hit recently|take hits)\b/i, /\b(?:never hit|not hit recently|haven'?t been hit)\b/i],
      ["critRecently", "Crit recently", /\b(?:crit(?:ting|ted|ical(?: hit)?)? recently|consistent crits?|high crit|always crit)\b/i, /\b(?:non[- ]?crit|no crit|never crit)\b/i],
      ["killedRecently", "Killed recently", /\b(?:kill(?:ed|ing)? recently|on kill|clearing packs)\b/i, null],
      ["fullLife", "Full Life", /\b(?:full life|on full hp)\b/i, /\b(?:not on full life)\b/i],
      ["lowLife", "Low Life", /\b(?:low life|on low hp|pain attunement)\b/i, /\b(?:enemy (?:on )?low life|enemies (?:on )?low life)\b/i],
      ["fullEs", "Full ES", /\b(?:full (?:es|energy shield))\b/i, null],
      ["lowEs", "Low ES", /\b(?:low (?:es|energy shield))\b/i, /\b(?:not on low (?:es|energy shield))\b/i],
      ["warcryRecently", "Warcry recently", /\b(?:warcry|warcries|empowered attacks?|used a warcry)\b/i, null],
      ["enemyInPresence", "Enemy in Presence", /(?:\b(?:enem(?:y|ies)|boss) (?:is |are )?in |(?:^|[,;.])\s*in )(?:(?:my|your) )?presence\b|\benemy presence\b/i,
        /\b(?:(?:no|without) (?:an? )?enem(?:y|ies) (?:in (?:(?:my|your) )?)?presence|not in (?:(?:my|your) )?presence)\b/i],
      ["hasCompanion", "Has Companion", /\bcompanions?\b/i,
        /\b(?:no|without|not (?:using|with)|don'?t have|do not have) (?:an? |any )?companions?\b/i],
      ["hasMinions", "Has Minions", /\b(?:minions?|summons?|skeletons?)\b/i, null],
      ["reloadedRecently", "Reloaded recently", /\b(?:reload(?:ed|ing)?|crossbow bolts?)\b/i, null],
      ["onConsecratedGround", "Consecrated Ground", /\b(?:consecrated ground)\b/i, null],
      ["enemyFrozen", "Frozen", /\b(?:freez(?:e|ing|es)|frozen)\b/i, null],
      ["enemyChilled", "Chilled", /\b(?:chill(?:ed|ing|s)?)\b/i, null],
      ["enemyShocked", "Shocked", /\b(?:shock(?:ed|ing|s)?)\b/i, null],
      ["enemyIgnited", "Ignited", /\b(?:ignit(?:e|ed|ing|es)|burning|burn enemies)\b/i, null],
      ["enemyArmourBroken", "Armour broken", /\b(?:armour[- ]?break|broken armour|break(?:ing|s)? armour|fully broken armour|sundered armour)\b/i, null],
      ["enemyStunned", "Heavy stunned", /\b(?:heavy stun(?:ned|ning)?|stun(?:ned|ning)? enemies|stun(?:ned)? boss)\b/i, null],
      ["enemyBlinded", "Blinded", /\b(?:blind(?:ed|ing|s)?)\b/i, /\b(?:cannot be blinded|not blinded)\b/i],
      ["enemyDazed", "Dazed", /\b(?:daz(?:e|ed|ing|es))\b/i, /\b(?:not dazed)\b/i],
      ["enemyMaimed", "Maimed", /\b(?:maim(?:ed|ing|s)?)\b/i, /\b(?:not maimed|immune to maim)\b/i],
      ["enemyPinned", "Pinned", /\b(?:pinn(?:ed|ing)|pin enemies)\b/i, /\b(?:not pinned)\b/i],
      ["enemyElectrocuted", "Electrocuted", /\b(?:electrocut(?:e|ed|ing|ion))\b/i, /\b(?:not electrocuted)\b/i],
      ["enemyMarked", "Marked", /\b(?:mark(?:ed|ing)?(?: enemies| boss)?|sniper's mark|voltaic mark|freezing mark|assassin's mark)\b/i, /\b(?:not marked)\b/i],
      ["enemyExposed", "Exposed", /\b(?:expos(?:ed|ure))\b/i, null],
      ["enemyCursed", "Cursed", /\b(?:curs(?:ed|ing)|hexed)\b/i, null],
      ["enemyBleeding", "Bleeding", /\b(?:bleed(?:ing|s)?)\b/i, /\b(?:not bleeding|immune to bleeding)\b/i],
      ["enemyPoisoned", "Poisoned", /\b(?:poison(?:ed|ing|s)?)\b/i, /\b(?:not poisoned|immune to poison)\b/i],
      ["enemyLowLife", "Enemy low life", /\b(?:enemy (?:on )?low life|enemies (?:on )?low life|cull(?:ing)?|execute)\b/i, null],
    ];

    for (const [key, label, posRx, negRx] of stateRules) {
      const negated = negRx?.test(rawText);
      if (negated && Object.hasOwn(AtlasBuildContext.defaults, key)) {
        ps.states[key] = false;
        ps.manualOverrides[key] = true;
        chips.push({ kind: "state", key, label: label + " off", value: false });
      } else if (posRx.test(rawText) && !negated) {
        // Optional uptime percentage immediately before/after the keyword
        const pctBefore = rawText.match(
          new RegExp("(\\d{1,3})%\\s*(?:uptime\\s+)?(?:" + posRx.source + ")", "i"),
        );
        const pctAfter = rawText.match(
          new RegExp("(?:" + posRx.source + ")\\s*(?:uptime\\s*)?(\\d{1,3})%", "i"),
        );
        const pm = pctBefore || pctAfter;
        const pct = pm ? Math.max(1, Math.min(100, Number(pm[1]))) : 100;
        ps.states[key] = pct >= 100 ? true : pct;
        if (Object.hasOwn(AtlasBuildContext.defaults, key)) ps.manualOverrides[key] = true;
        chips.push({
          kind: "state",
          key,
          label: pct < 100 ? `${label} ${pct}%` : label,
          value: ps.states[key],
        });
      }
    }

    // 4. Counters / Stacks
    const counterRules = [
      ["rage", "Rage", 0, 100, /\b(?:keep|at|with|have|maintain|stack(?:ing)?|around|~)?\s*(\d{1,2})\s*rage\b|\brage\s*(?:at|of|=|:)?\s*(\d{1,2})\b/i, /\b(?:max|full)\s+rage\b/i, 30],
      ["witherStacks", "Withered", 0, 10, /\b(\d{1,2})\s*(?:stacks?\s+of\s+)?wither(?:ed)?\b|\bwither(?:ed)?\s*(?:stacks?\s*)?(?:at|of|=|:)?\s*(\d{1,2})\b/i, /\b(?:max|full)\s+wither(?:ed)?\b/i, 10],
      ["powerCharges", "Power Charges", 0, 6, /\b(\d)\s*power charges?\b|\bpower charges?\s*(?:at|of|=|:)?\s*(\d)\b/i, /\b(?:max|full)\s+power charges?\b/i, 3],
      ["frenzyCharges", "Frenzy Charges", 0, 6, /\b(\d)\s*frenzy charges?\b|\bfrenzy charges?\s*(?:at|of|=|:)?\s*(\d)\b/i, /\b(?:max|full)\s+frenzy charges?\b/i, 3],
      ["enduranceCharges", "Endurance Charges", 0, 6, /\b(\d)\s*endurance charges?\b|\bendurance charges?\s*(?:at|of|=|:)?\s*(\d)\b/i, /\b(?:max|full)\s+endurance charges?\b/i, 3],
      ["combo", "Combo", 0, 20, /\b(\d{1,2})\s*combo\b|\bcombo\s*(?:at|of|=|:)?\s*(\d{1,2})\b/i, null, 0],
    ];
    for (const [key, label, min, max, numRx, maxRx, maxDef] of counterRules) {
      const m = rawText.match(numRx);
      let val = 0;
      if (m) {
        val = Math.max(min, Math.min(max, Number(m[1] || m[2]) || 0));
      } else if (maxRx && maxRx.test(rawText)) {
        val = maxDef;
      }
      if (val > 0) {
        ps.states[key] = val;
        if (key === "rage") ps.rageMode = m ? "manual" : "cap";
        chips.push({ kind: "counter", key, label: `${label} ${val}`, value: val });
      }
    }

    // 5. Weird / Non-Standard Mechanics
    // Ancestral Boost uptime
    let ancPct = 0;
    const ancNumM =
      rawText.match(/(\d{1,3})%\s*ancestral(?:ly)?\s*boost/i) ||
      rawText.match(/ancestral(?:ly)?\s*boost(?:ed)?\s*(?:uptime\s*)?(\d{1,3})%/i);
    if (ancNumM) {
      ancPct = Math.max(0, Math.min(100, Number(ancNumM[1]) || 0));
    } else if (/every\s+(?:2nd|second)\s+(?:strike|slam|attack|skill|hit)[^.,;]*ancestral|ancestrally\s+boosted[^.,;]*every\s+(?:2nd|second)/i.test(rawText)) {
      ancPct = 50;
    } else if (/every\s+(?:3rd|third)\s+(?:strike|slam|attack|skill|hit)[^.,;]*ancestral/i.test(rawText)) {
      ancPct = 33;
    } else if (/every\s+(?:4th|fourth)\s+(?:strike|slam|attack|skill|hit)[^.,;]*ancestral/i.test(rawText)) {
      ancPct = 25;
    } else if (/always\s+ancestrally\s+boosted/i.test(rawText)) {
      ancPct = 100;
    }
    if (ancPct > 0) {
      ps.mechanics.ancestralBoostUptime = ancPct;
      chips.push({
        kind: "mechanic",
        key: "ancestralBoostUptime",
        label: `Ancestral Boost ${ancPct}%`,
        value: ancPct,
      });
    }

    // Overlap hits (Frost Wall shotgunning, AoE overlaps, etc.)
    const ovM =
      rawText.match(/\b(\d{1,2})\s*(?:x|×)?\s*(?:overlap(?:s|ping)?|shotgun(?:ning)?|crystal(?:s)?|proj(?:ectile)?\s*hits?|hits?\s*overlap)/i) ||
      rawText.match(/\boverlap(?:s|ping)?\s*(?:hits?\s*)?(?:of\s*|=|:)?\s*(\d{1,2})\b/i);
    if (ovM) {
      const ov = Math.max(1, Math.min(12, Number(ovM[1]) || 1));
      if (ov > 1) {
        ps.mechanics.overlapHits = ov;
        chips.push({ kind: "mechanic", key: "overlapHits", label: `${ov}× Overlap`, value: ov });
      }
    }

    // Custom More %
    const cmM = rawText.match(/([+-]?\d{1,3})%\s*(?:custom\s+)?more\s*(?:damage|dps|override)/i);
    if (cmM) {
      const cm = Math.max(-50, Math.min(200, Number(cmM[1]) || 0));
      if (cm !== 0) {
        ps.mechanics.customMorePct = cm;
        chips.push({
          kind: "mechanic",
          key: "customMorePct",
          label: `${cm > 0 ? "+" : ""}${cm}% Custom More`,
          value: cm,
        });
      }
    }

    return { playstyle: ps, chips, appliedCount: chips.length };
  }

  // =========================================================================
  // Compound Skill-Tag Gating & Auto-Truth Precondition Source Detection
  // =========================================================================
  const SKILL_TAG_ALIASES = {
    shapeshift: "Shapeshift",
    shapeshifted: "Shapeshift",
    werewolf: "Werewolf",
    wolf: "Werewolf",
    bear: "Bear",
    wyvern: "Wyvern",
    slam: "Slam",
    slams: "Slam",
    strike: "Strike",
    strikes: "Strike",
    melee: "Melee",
    attack: "Attack",
    attacks: "Attack",
    spell: "Spell",
    spells: "Spell",
    projectile: "Projectile",
    projectiles: "Projectile",
    aoe: "AoE",
    area: "AoE",
    bow: "Bow",
    bows: "Bow",
    quarterstaff: "Quarterstaff",
    quarterstaves: "Quarterstaff",
    mace: "Mace",
    maces: "Mace",
    crossbow: "Crossbow",
    crossbows: "Crossbow",
    sword: "Sword",
    swords: "Sword",
    axe: "Axe",
    axes: "Axe",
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
    sceptre: "Sceptre", sceptres: "Sceptre",
    talisman: "Talisman", talismans: "Talisman", shields: "Shield",
    staff: "Staff",
    staves: "Staff",
    warcry: "Warcry",
    warcries: "Warcry",
    totem: "Totem",
    totems: "Totem",
    minion: "Minion",
    minions: "Minion",
    companion: "Companion",
    companions: "Companion",
    channelling: "Channelling",
    plant: "Plant",
    plants: "Plant",
    storm: "Storm",
    banner: "Banner",
    banners: "Banner",
    trap: "Trap",
    traps: "Trap",
    grenade: "Grenade",
    grenades: "Grenade",
    curse: "Curse",
    curses: "Curse",
    mark: "Mark",
    marks: "Mark",
    hazard: "Hazard",
    hazards: "Hazard",
    shield: "Shield",
    fire: "Fire",
    cold: "Cold",
    lightning: "Lightning",
    physical: "Physical",
    chaos: "Chaos",
    elemental: "Elemental",
  };

  const SPECIFIC_SINGLE_GATED_TAGS = new Set([
    "Shapeshift",
    "Werewolf",
    "Bear",
    "Wyvern",
    "Bow",
    "Quarterstaff",
    "Mace",
    "Crossbow",
    "Sword",
    "Axe",
    "Spear",
    "Flail",
    "Claw",
    "Dagger",
    "Wand",
    "Staff",
    "Sceptre",
    "Shield",
    "Talisman",
    "Plant",
    "Storm",
    "Banner",
    "Trap",
    "Grenade",
    "Hazard",
  ]);

  const WEAPON_TAG_KIND_MAP = {
    Bow: "bow",
    Quarterstaff: "quarterstaff",
    Mace: "mace",
    Crossbow: "crossbow",
    Sword: "sword",
    Axe: "axe",
    Spear: "spear",
    Flail: "flail",
    Claw: "claw",
    Dagger: "dagger",
    Wand: "wand",
    Staff: "staff",
    Sceptre: "sceptre",
    Talisman: "talisman",
    Shield: "shield",
  };

  const SKILL_TAG_WORD_RX =
    "(?:shapeshift|werewolf|bear|wyvern|melee|attack|spell|projectile|strike|slam|aoe|area|bow|quarterstaff|quarterstaves|mace|crossbow|sword|axe|spear|flail|claw|dagger|wand|staff|staves|sceptre|talisman|warcry|totem|minion|channelling|plant|storm|banner|trap|grenade|curse|mark|hazard|shield|fire|cold|lightning|physical|chaos|elemental)";
  const SKILL_PHRASE_PREP_RX = new RegExp(
    `(?:for|with|from|to)\\s+((?:${SKILL_TAG_WORD_RX}\\s+)+)skills?\\b`,
    "i",
  );
  const SKILL_PHRASE_LEAD_RX = new RegExp(
    `^((?:${SKILL_TAG_WORD_RX}\\s+)+)skills?\\b`,
    "i",
  );
  const WEAPON_WITH_RX =
    /\bwith\s+(bows?|quarterstaves|quarterstaff|maces?|crossbows?|swords?|axes?|spears?|flails?|claws?|daggers?|wands?|staffs?|staves|shields?|sceptres?|talismans?)\b/i;

  function extractSkillTagGate(line) {
    const raw = String(line || "").trim();
    if (!raw) return [];
    const low = raw.toLowerCase();
    const out = [];
    const pushTag = (tok) => {
      const canon = SKILL_TAG_ALIASES[String(tok || "").toLowerCase()];
      if (canon && !out.includes(canon)) out.push(canon);
    };
    const m1 = low.match(SKILL_PHRASE_PREP_RX);
    if (m1) {
      for (const tok of m1[1].trim().split(/\s+/)) pushTag(tok);
    }
    const m2 = !out.length ? low.match(SKILL_PHRASE_LEAD_RX) : null;
    if (m2) {
      for (const tok of m2[1].trim().split(/\s+/)) pushTag(tok);
    }
    if (!out.length) {
      const mw = low.match(WEAPON_WITH_RX);
      if (mw) pushTag(mw[1]);
    }
    if (/\bwhile shapeshifted\b|\bshapeshifted to an animal form\b/i.test(low)) {
      pushTag("shapeshift");
    }
    return out;
  }

  function extractPassiveTagGates(lines) {
    const arr = Array.isArray(lines) ? lines : [lines];
    const gates = [];
    for (const ln of arr) {
      const g = extractSkillTagGate(ln);
      if (g.length) gates.push({ line: String(ln || ""), tags: g });
    }
    return gates;
  }

  function getSkillCurveTags(skillName) {
    try {
      if (typeof AtlasEngine !== "undefined" && AtlasEngine.getGemCurve) {
        const c = AtlasEngine.getGemCurve(skillName);
        if (Array.isArray(c?.tags)) return c.tags;
      }
    } catch {}
    return [];
  }

  // Imported base classes use "Two Hand Mace", while the fallback catalogue
  // uses "mace2h". Keep the public kind intact and compare normalized families.
  function weaponFamily(kind) {
    return String(kind || "").toLowerCase().replace(/^(one|two) hand /, "").replace(/[12]h$/, "");
  }

  // PoE 2 1.0, PoB 1c42e596 Data/Skills/{act_*,other}.lua weaponTypes,
  // grouped by family and checked against data/gem-tags.json. PoB Staff
  // means Quarterstaff for attacks. Keep the older Galvanic Shards name.
  const martialMelee = Object.freeze(["axe","claw","dagger","flail","mace","quarterstaff","spear","sword","talisman"]);
  const requiredBySkill = new Map();
  for (const [families, names] of [
    [["spear"], [
      "Blood Hunt", "Cull the Weak", "Disengage", "Elemental Sundering", "Explosive Spear", "Fangs of Frost",
      "Glacial Lance", "Lightning Spear", "Primal Strikes", "Rake", "Rapid Assault", "Shattering Spite",
      "Righteous Descent", "Spear Stab", "Spear Throw", "Spear of Solaris", "Spearfield", "Storm Lance", "Tasalio's Charge",
      "Thunderous Leap", "Twister", "Whirling Slash", "Whirlwind Lance", "Wind Serpent's Fury",
    ]],
    [["bow"], [
      "Blazing Vortex", "Bow Shot", "Detonating Arrow", "Electrocuting Arrow", "Escape Shot", "Freezing Salvo",
      "Gas Arrow", "Ice Shot", "Lightning Arrow", "Lightning Rod", "Magnetic Salvo", "Perfect Squall",
      "Phantasmal Arrow", "Poisonburst Arrow", "Rain of Arrows", "Shockchain Arrow", "Snipe", "Spiral Volley",
      "Stormcaller Arrow", "Tornado Shot", "Toxic Growth", "Vine Arrow",
    ]],
    [["axe", "bow", "claw", "crossbow", "dagger", "flail", "mace", "quarterstaff", "spear", "sword", "talisman"], [
      "Archon of Chayula", "Chayula's Will", "Dreamer's Wrath", "Falling Blade", "Gale Force", "Guillotine",
      "Herald of Ash", "Herald of Blood", "Herald of Chayula", "Herald of Ice", "Herald of Plague",
      "Herald of Thunder", "Maligaro's Extraction", "Rain of Blades", "Shockwave Slam", "Shockwave Totem",
      "Wind Dancer",
    ]],
    [["bow", "crossbow", "spear"], [
      "Mirage Deadeye", "Projected Mirage", "Toxic Domain", "Toxic Pustule",
    ]],
    [["quarterstaff"], [
      "Charged Shockwave", "Crushing Fear", "Falling Thunder", "Flicker Strike", "Freezing Explosion",
      "Frozen Locus", "Gathering Storm", "Glacial Cascade", "Hand of Chayula", "Ice Strike", "Killing Palm",
      "Quarterstaff Strike", "Redirection", "Shattering Palm", "Siphoning Strike", "Staggering Palm",
      "Storm Wave", "Tempest Bell", "Tempest Flurry", "Vaulting Impact", "Wave of Frost", "Whirling Assault",
      "Wind Blast",
    ]],
    [["dagger"], [
      "Batwing Brume", "Blade Vortex", "Blade of Night", "Cobra Lash", "Dagger Stab", "Duplicity",
      "Ethereal Knives", "Nightmare", "Pestilent Volley", "Shade Dash", "Shadow Assault", "Shadow Extraction",
      "Shroud", "Viper Strike", "Viper's Bite", "Whirling Blades",
    ]],
    [martialMelee, [
      "Fist of Kalguur", "Hollow Focus", "Hollow Form", "Jagged Edge", "Manifest Weapon",
    ]],
    [["mace"], [
      "Ancestral Warrior Totem", "Anchor Drop", "Armour Breaker", "Boneshatter", "Earthquake",
      "Earthshatter", "Forge Hammer", "Hammer of the Gods",
      "Leap Slam", "Mace Strike", "Molten Blast", "Molten Forge", "Perfect Strike", "Rolling Slam",
      "Stampede", "Starborn Onslaught", "Sunder", "Supercharged Slam", "Volcanic Fissure",
    ]],
    [["talisman"], [
      "Arctic Howl", "Ferocious Roar", "Lunar Blessing",
      "Cross Slash", "Devour", "Feral Invocation", "Flame Breath", "Furious Slam", "Fury of the Mountain",
      "Lunar Assault", "Maul", "Meteors", "Molten Crash", "Moonbeam", "Oil Barrage", "Pounce", "Rampage",
      "Rend", "Rolling Magma", "Savage Fury", "Shred", "Stormhunt", "Stormshroud", "Walking Calamity",
      "Wing Blast",
    ]],
    [["crossbow"], [
      "Armour Piercing Rounds", "Artillery", "Artillery Ballista", "Ballista Bolt", "Basic Bolt",
      "Cluster Grenade", "Compose Requiem", "Crossbow Shot", "Emergency Reload", "Explosive Grenade",
      "Explosive Shot", "Flash Grenade", "Fragmentation Rounds", "Galvanic Rounds", "Galvanic Shards",
      "Gas Grenade", "Glacial Bolt", "Graven Stakes", "Grenade", "Hailstorm Rounds", "High Velocity Rounds",
      "Ice Shards", "Incendiary Shot", "Kinetic Overload", "Load Armour Piercing Rounds", "Load Explosive Shot",
      "Load Fragmentation Rounds", "Load Galvanic Rounds", "Load Glacial Bolt", "Load Graven Stakes",
      "Load Hailstorm Rounds", "Load High Velocity Rounds", "Load Ice Shards", "Load Incendiary Shot",
      "Load Permafrost Bolts", "Load Plasma Blast", "Load Rapid Shot", "Load Shockburst Shards",
      "Load Siege Cascade", "Load Stormblast Bolts", "Mortar Cannon", "Oil Grenade", "Permafrost Bolts",
      "Plasma Blast", "Rapid Shot", "Requiem", "Shard Scavenger", "Shockburst Shards", "Siege Ballista",
      "Siege Cascade", "Stormblast Bolts", "Sulphite Grenade", "Voltaic Grenade",
    ]],
    [["shield"], [
      "Arcane Parry", "Arcane Wave", "Embrace The Fall", "Magma Barrier", "Magma Spray",
      "Raise Shield", "Resonating Shield", "Shield Charge", "Shield Wall",
      "Shield Throw", "Shield Wave", "Soaring Midnight", "Styrn's Ferocity",
    ]],
    [["sword"], [
      "Arctic Cyclone", "Blade Conduit", "Blade Plunge", "Bloodied Blade", "Buried Blade", "Charged Slash",
      "Cyclone", "Earthrend", "Engage", "Eviscerate", "Fangs of Agnar", "Floating Sword Projectile",
      "Gladiator's Prowess", "Haemorrhage", "Infernal Step", "Perfect Draw", "Perforate", "Rain of Steel",
      "Ready Stance", "Rending Dash", "Sand Scour", "Sandblast", "Seething Metal", "Siege of Sands",
      "Skewer", "Sword Slash", "Tear Through Reality", "Wind Wave", "Worldcutter",
    ]],
    [["axe", "claw", "dagger", "flail", "mace", "quarterstaff", "spear", "sword"], [
      "Brinerot Arc", "Combust", "Conduit of the Stormy Seas", "Forge of the Molten One", "Hollow Resonance",
      "Ice Burst", "Living Bolt", "Molten Eruption", "Redblade Flare", "Temper Weapon", "Tempest of the Snowy Peaks",
    ]],
    [["axe", "bow", "claw", "crossbow", "dagger", "flail", "mace", "quarterstaff", "spear", "sword"], [
      "Voltaic Barrier", "Voltaic Beam",
    ]],
    [["shield", "sword", "dagger"], ["Parry"]],
  ]) {
    for (const name of names) requiredBySkill.set(name.toLowerCase(), Object.freeze(families));
  }

  let feralTree, feralNode;
  function hasFeral(build) {
    if (typeof N !== "undefined" && N && N !== feralTree) {
      feralTree = N;
      feralNode = Object.values(N).find(n=>n.k==="key" && n.d[0]==="Feral")?.id;
    }
    const gear = build?.gear;
    const amulet = gear?.Amulet || Object.entries(gear || {}).find(([slot])=>evalCanonicalGearSlot(slot)==="Amulet")?.[1];
    return !!(build?.equipmentRules & 32) || /^(?:Feral|Allocates Feral)$/im.test(amulet || "") ||
      build?.questMods?.includes("Feral") || build?.keystones?.includes("Feral") ||
      (feralNode != null && build?.ids?.includes(feralNode));
  }

  function getSkillRequiredWeapons(skillName, skillDesc = "", build) {
    const known = requiredBySkill.get(String(skillName || "").trim().toLowerCase());
    if (known?.includes("talisman") && build && hasFeral(build) && isShapeshiftSkillGroup([skillName]))
      return martialMelee;
    if (known) return known;
    // Only trust explicit requirements. Flavour text may mention other weapons.
    const requirement = String(skillDesc).match(/\brequires? (?:an? )?(?:one.hand(?:ed)? |two.hand(?:ed)? )?(sword|mace|axe|spear|quarterstaff|crossbow|bow|talisman|shield|flail|dagger|claw|wand|staff|sceptre)\b/i);
    return requirement ? [requirement[1].toLowerCase()] : [];
  }

  function isWeaponCompatibleWithSkill(kind, required) {
    return !required.length || required.includes(weaponFamily(kind));
  }

  function weaponApplies(prof, weapon, family) {
    if (!prof?.tags?.isAttack || prof.tags.isSpell || prof.tags.isWarcry) return false;
    if (/Concoction$|^(Crackling|Gelid) Palm$/i.test(prof.name)) return false;
    const equipped = family === "shield" ? weapon?.hasShield
      : weapon?.isRealWeapon && weaponFamily(weapon.kind) === family;
    return !!equipped && isWeaponCompatibleWithSkill(family, getSkillRequiredWeapons(prof.name, prof.desc, weapon));
  }

  // Rotations, receipts and optimizer candidates repeatedly inspect the same
  // four slots. Compare tooltip values so in-place edits invalidate the cache.
  let lastLoadout;
  function skillLoadout(build) {
    const gear = build?.gear || {};
    const giantKey = equipmentRules(build,"I") + 64*equipmentRules(build,"II");
    if (lastLoadout?.gear === gear && lastLoadout.giantKey === giantKey) {
      let index = 0;
      for (const key in gear) {
        if (lastLoadout.keys[index] !== key || lastLoadout.values[index] !== gear[key]) {
          index = -1;
          break;
        }
        index++;
      }
      if (index === lastLoadout.keys.length) return lastLoadout;
    }
    const slots = {};
    for (const key in gear) {
      const slot = evalCanonicalGearSlot(key);
      if (/^(Weapon|Offhand) I{1,3}$/.test(slot)) slots[slot] = build.gear[key];
    }
    const snapshot = { gear, giantKey, keys: Object.keys(gear), values: Object.values(gear) };
    const prev = lastLoadout?.slots;
    if (prev && lastLoadout.giantKey === giantKey && prev["Weapon I"] === slots["Weapon I"] && prev["Weapon II"] === slots["Weapon II"]
        && prev["Offhand I"] === slots["Offhand I"] && prev["Offhand II"] === slots["Offhand II"] &&
        prev["Weapon III"] === slots["Weapon III"] && prev["Offhand III"] === slots["Offhand III"]) {
      return Object.assign(lastLoadout, snapshot);
    }
    const grants = new Map();
    for (const [slot, raw] of Object.entries(slots)) {
      if (slot.startsWith("Offhand ") && getEquippedWeapon(build,slot.slice(8)).weaponIssue) continue;
      for (const match of String(raw).matchAll(/Grants Skill:\s*Level\s+\d+\s+([^\r\n]+)/gi)) {
        const key = match[1].trim().toLowerCase();
        const set = slot.endsWith(" III") ? "set3" : slot.endsWith(" II") ? "set2" : "set1";
        const ambiguous = grants.has(key) && grants.get(key)?.set !== set;
        grants.set(key, ambiguous ? null : { set, slot, name: getGearDisplayName(build, slot) });
      }
    }
    const kinds = set => {
      const weapon = getEquippedWeapon(build, set);
      return [...(weapon.dualWield ? [weaponFamily(weapon.mainHand.kind),weaponFamily(weapon.offHand.kind)] :
        [weapon.isRealWeapon && weaponFamily(weapon.kind)]), weapon.hasShield && "shield"].filter(Boolean);
    };
    lastLoadout = { ...snapshot, slots, grants, I: kinds("I"), II: kinds("II"), hasSwap: hasWeaponSet2Gear(build) };
    return lastLoadout;
  }

  function getItemSkillGrant(build, skillName) {
    return skillLoadout(build).grants.get(String(skillName || "").trim().toLowerCase()) || null;
  }

  function getItemGrantedSkillSet(build, skillName) {
    return getItemSkillGrant(build, skillName)?.set || null;
  }

  function weaponKinds(build, set) {
    return skillLoadout(build)[set].slice();
  }

  function resolveSkillWeaponSet(build, idx, name = build?.skills?.[idx]?.[0]) {
    const loadout = skillLoadout(build);
    const pinned = loadout.grants.get(String(name || "").trim().toLowerCase());
    if (pinned && (/^Item:/i.test(build.skillDetails?.[idx]?.source) ||
        !build.skills?.some((g,i)=>i !== idx && g[0] === name))) return pinned.set;
    const assigned = assignedSkillWeaponSet(build, idx);
    if (assigned === "set3") return assigned;
    const required = getSkillRequiredWeapons(name, findActiveGem(name)?.[4],build);
    if (!required.length) return assigned;
    const matches = (set) => loadout[set].some(kind => required.includes(kind));
    const first = matches("I");
    // Locked swap slots use the same weapon with a separate passive tree.
    if (first && assigned === "set2" && !loadout.hasSwap) return assigned;
    const second = matches("II");
    return first === second ? assigned : first ? "set1" : "set2";
  }

  function doesSkillMatchTags(prof, weapon, reqTags, playstyle = null) {
    if (!Array.isArray(reqTags) || !reqTags.length) return true;
    if (!prof) return false;
    const t = prof.tags || {};
    const st = playstyle?.states || {};
    const manual = playstyle?.manualOverrides || {};
    if (!prof._tagSetLow) {
      prof._tagSetLow = new Set([
        ...(prof.gemTags || []).map((x) => String(x).toLowerCase()),
        ...getSkillCurveTags(prof.name).map((x) => String(x).toLowerCase()),
      ]);
    }
    const tagSet = prof._tagSetLow;
    const descLow = String(prof.desc || "").toLowerCase();


    for (const tag of reqTags) {
      const low = String(tag || "").toLowerCase();
      if (tag === "Shapeshift") {
        const isShape = Boolean(t.isShapeshift || t.isWerewolf || t.isBear || t.isWyvern || tagSet.has("shapeshift") || tagSet.has("werewolf") || tagSet.has("bear") || tagSet.has("wyvern"));
        const manualOn = Boolean(manual.shapeshifted && stateUptime(st.shapeshifted) > 0);
        if (!isShape && !manualOn) return false;
      } else if (tag === "Werewolf") {
        if (!t.isWerewolf && !tagSet.has("werewolf")) return false;
      } else if (tag === "Bear") {
        if (!t.isBear && !tagSet.has("bear")) return false;
      } else if (tag === "Wyvern") {
        if (!t.isWyvern && !tagSet.has("wyvern")) return false;
      } else if (tag === "Slam") {
        if (!t.isSlam && !tagSet.has("slam")) return false;
      } else if (tag === "Strike") {
        if (!t.isStrike && !tagSet.has("strike")) return false;
      } else if (tag === "Melee") {
        if (!t.isMelee && !tagSet.has("melee")) return false;
      } else if (tag === "Attack") {
        if (!t.isAttack && !tagSet.has("attack")) return false;
      } else if (tag === "Spell") {
        if (!t.isSpell && !tagSet.has("spell")) return false;
      } else if (tag === "Projectile") {
        if (!t.isProjectile && !tagSet.has("projectile")) return false;
      } else if (tag === "AoE") {
        if (!t.isAoE && !tagSet.has("aoe")) return false;
      } else if (tag === "Warcry") {
        if (!t.isWarcry && !tagSet.has("warcry")) return false;
      } else if (tag === "Totem") {
        if (!t.isTotem && !tagSet.has("totem")) return false;
      } else if (tag === "Minion") {
        if (!t.isMinion && !tagSet.has("minion")) return false;
      } else if (tag === "Companion") {
        if (!tagSet.has("companion") && !/companion/i.test(`${prof.name} ${descLow}`)) return false;
      } else if (tag === "Channelling") {
        if (!t.isChannelling && !tagSet.has("channelling")) return false;
      } else if (tag === "Plant") {
        if (!t.isPlant && !tagSet.has("plant")) return false;
      } else if (tag === "Storm") {
        if (!t.isStorm && !tagSet.has("storm")) return false;
      } else if (tag === "Banner") {
        if (!t.isBanner && !tagSet.has("banner")) return false;
      } else if (tag === "Trap") {
        if (!t.isTrap && !tagSet.has("trap")) return false;
      } else if (tag === "Grenade") {
        if (!t.isGrenade && !tagSet.has("grenade")) return false;
      } else if (tag === "Curse") {
        if (!t.isCurse && !tagSet.has("curse")) return false;
      } else if (tag === "Mark") {
        if (!t.isMark && !tagSet.has("mark")) return false;
      } else if (tag === "Hazard") {
        if (!t.isHazard && !tagSet.has("hazard")) return false;
      } else if (tag in WEAPON_TAG_KIND_MAP) {
        if (!weaponApplies(prof, weapon, WEAPON_TAG_KIND_MAP[tag])) return false;
      } else if (tag === "Elemental") {
        const s = prof.split || {};
        if (!((s.fire || 0) + (s.cold || 0) + (s.lightning || 0) > 0 || tagSet.has("fire") || tagSet.has("cold") || tagSet.has("lightning"))) return false;
      } else if (["Fire", "Cold", "Lightning", "Physical", "Chaos"].includes(tag)) {
        if (!tagSet.has(low) && !((prof.split || {})[low] > 0)) return false;
      }
    }
    return true;
  }

  function isShapeshiftSkillGroup(grp) {
    if (!Array.isArray(grp) || !grp[0]) return false;
    const activeName = String(grp[0] || "");
    const gem = findActiveGem(activeName);
    const tagsLow = gem ? String(gem[2] || "").toLowerCase() : "";
    return loopData?.getGemCurve(activeName,"active")?.skillTypes?.includes("Shapeshift") ??
      /\b(?:shapeshift|werewolf|bear|wyvern)\b/.test(tagsLow);
  }

  function supportExclusions(supports) {
    const flags = new Set(supports.flatMap((s) => s?.conflicts || []));
    // SupportAdvisor's noAilments flag specifically means elemental ailments.
    if (flags.has("noAilments")) {
      for (const name of ["noIgnite", "noShock", "noFreeze", "noChill"]) flags.add(name);
    }
    return flags;
  }

  function detectBuildPreconditionSources(build, options = {}) {
    const emptyMap = () => ({
      armour_break: [],
      freeze: [],
      cold_hit: [],
      chill: [],
      shock: [],
      lightning_hit: [],
      ignite: [],
      fire_hit: [],
      heavy_stun: [],
      stun_buildup: [],
      rage_gen: [],
      combo_gen: [],
      frenzy_gen: [],
      power_gen: [],
      endurance_gen: [],
      any_charge: [],
      blind: [],
      daze: [],
      bleed: [],
      poison: [],
      pin: [],
      maim: [],
      curse: [],
      mark: [],
      electrocute: [],
      exposure: [],
      wither: [],
      shapeshifted: [],
      meleeRange: [],
    });
    const sources = emptyMap();
    const bySkill = {};
    if (!build || typeof build !== "object") {
      return {
        sources,
        bySkill,
        rageEconomy: { rageGenPerSec: 0, sources: [], hasLunarBlessing: false },
        chargeGenerators: { power: false, frenzy: false, endurance: false, any: false, sources: { power: [], frenzy: [], endurance: [] } },
      };
    }

    const add = (bucket, key, label) => {
      if (!bucket[key]) bucket[key] = [];
      if (label && !bucket[key].includes(label)) bucket[key].push(label);
    };

    const agg = options.agg || aggregate(build, { source: options.source || "combined", set: options.set || "I", usePlaystyle: false, _candidate:options._candidate });
    const o = agg.offense || {};
    const mech = agg.mechanics || {};
    const set = options.set || agg.set || "I";
    const weapon =
      options._equippedWeapon !== undefined
        ? options._equippedWeapon
        : getEquippedWeapon(build, set, options.allowLockedWeaponFallback ? { allowLockedWeaponFallback: true } : undefined);
    const precondCache = options.skipEconomy ? _precondFastCache : _precondSourcesCache;
    const activePs = options.playstyle || build.playstyle || null;
    const precondKey = JSON.stringify([
      build.cls, build.level, build.skills, build.skillMeta, set, weapon?.damage, weapon?.kind,
      o.flatAttackMax, o.flatSpellMax, o.extraPhysical, o.extraElemental, o.irEffects,
      activePs?.buffUptimes, activePs?.states?.enemyMarked,
      o.extra, o.extraAttack, o.extraSpell, o.conversions, o.blindChance, o.dazeChance,
      o.bleedChance, o.poisonChance, o.stunBuildup, o.maimChance, o.pinChance,
      o.exposureFire, o.exposureCold, o.exposureLightning, o.exposureElemental,
      // Hot support checks skip the economy and need only source flags.
      options.skipEconomy ? [mech.armourBreakSource, mech.avatarOfFire, mech.blindAura,
        mech.blindNearMark, mech.blindOnHitSource, mech.dazeOnHitSource, mech.exposurePresence,
        mech.maimOnArmourBreak, mech.pinSource, ...Object.values(agg.rawByCategory || {}).flatMap(rows=>rows.filter(r=>
          /contributes? to|can (?:freeze|chill|shock|ignite)|hits always|ground|chilling presence|blueflame|break.*armour/i.test(r.text)).map(r=>r.text))] : mech,
      !options.skipEconomy && [build.gear, build.ids, build.set1, build.set2, build.skillDetails, activePs,
        options.scenario, options.enemyLevel, options.enemyDistance, options.enemyEvasion, options.overrides, options.splitOverrides,
        weapon?.aps, options.generatorAps, o.attackSpeed, o.skillSpeed, agg.utility?.maxRage],
    ]);
    const precondHit = precondCache.get(precondKey);
    if (precondHit) return precondHit;

    const skills = Array.isArray(build.skills) ? build.skills : [];

    // Check active buff skills (like Lunar Blessing granting Cold damage to melee attacks)
    let buffExtraCold = 0;
    let buffExtraFire = 0;
    let buffExtraLightning = 0;
    const buffColdSources = [];
    const buffFireSources = [];
    const buffLightSources = [];
    for (let gi = 0; gi < skills.length; gi++) {
      const grp = skills[gi];
      const name = String(grp?.[0] || "").trim();
      if (!name) continue;
      const role = classifySkillRole(grp);
      if (!role.isBuffLike) continue;
      let up = role.defaultUptime;
      if (activePs?.buffUptimes && Object.hasOwn(activePs.buffUptimes, name)) {
        up = Number(activePs.buffUptimes[name]) || 0;
      }
      if (up <= 0) continue;
      const spec = getBuffEffectSpec(name, defaultGemLevel(build), build, activePs);
      const scale = up / 100;
      const exC = ((spec?.extraAttack?.cold || 0) + (spec?.extraMelee?.cold || 0)) * scale;
      const exF = ((spec?.extraAttack?.fire || 0) + (spec?.extraMelee?.fire || 0)) * scale;
      const exL = ((spec?.extraAttack?.lightning || 0) + (spec?.extraMelee?.lightning || 0)) * scale;
      if (exC > 0) { buffExtraCold += exC; buffColdSources.push(`${name} (Cold buff)`); }
      if (exF > 0) { buffExtraFire += exF; buffFireSources.push(`${name} (Fire buff)`); }
      if (exL > 0) { buffExtraLightning += exL; buffLightSources.push(`${name} (Lightning buff)`); }
    }

    // Collect raw tree & gear lines for explicit mechanic enablers ("contributes to Freeze/Shock/Ignite", Armour Break, etc.)
    const allRawEntries = [
      ...(agg.rawByCategory?.offense || []),
      ...(agg.rawByCategory?.defence || []),
      ...(agg.rawByCategory?.utility || []),
    ];
    let globalCanFreeze = false;
    let globalCanChill = false;
    let globalCanShock = false;
    let globalCanIgnite = false;
    const globalFreezeLabels = [];
    const globalChillLabels = [];
    const globalShockLabels = [];
    const globalIgniteLabels = [];

    for (const entry of allRawEntries) {
      const text = String(entry.text || "");
      const low = text.toLowerCase();
      const lbl = entry.label || "Tree/Gear";
      if (/contributes? to freeze|all damage (?:from hits )?can freeze|hits always freeze/.test(low)) {
        globalCanFreeze = true;
        globalCanChill = true;
        globalFreezeLabels.push(`${lbl} (Freeze)`);
        add(sources, "freeze", `${lbl} (Freeze)`);
        add(sources, "chill", `${lbl} (Chill)`);
        add(sources, "cold_hit", `${lbl} (Freeze)`);
      }
      if (/contributes? to chill|all damage (?:from hits )?can chill|chilling presence|chilled ground/.test(low)) {
        globalCanChill = true;
        globalChillLabels.push(`${lbl} (Chill)`);
        add(sources, "chill", `${lbl} (Chill)`);
      }
      if (/contributes? to shock|all damage (?:from hits )?can shock|hits always shock|shocked ground/.test(low)) {
        globalCanShock = true;
        globalShockLabels.push(`${lbl} (Shock)`);
        add(sources, "shock", `${lbl} (Shock)`);
        add(sources, "lightning_hit", `${lbl} (Shock)`);
      }
      if (/contributes? to ignite|all damage (?:from hits )?can ignite|hits always ignite|ignited ground|blueflame/.test(low)) {
        globalCanIgnite = true;
        globalIgniteLabels.push(`${lbl} (Ignite)`);
        add(sources, "ignite", `${lbl} (Ignite)`);
        add(sources, "fire_hit", `${lbl} (Ignite)`);
      }
      if (
        /(?:break(?:s|ing)? armour equal to|hits break armour|breaks? (?:enemy |target(?:'s)? )?armour on|fully breaks? armour)/.test(low) &&
        !/reduced armour break|against enemies with|cannot break|preventing.*breaking|consume.*broken armour/.test(low)
      ) {
        add(sources, "armour_break", `${lbl} (Armour Break)`);
      }
    }

    if (mech.armourBreakSource) add(sources, "armour_break", "Tree/Gear (Armour Break)");
    if (mech.avatarOfFire) {
      add(sources, "fire_hit", "Avatar of Fire");
      if (!skills.length) add(sources, "ignite", "Avatar of Fire");
    }
    if (o.blindChance > 0 || mech.blindAura || mech.blindOnHitSource) {
      add(sources, "blind", o.blindChance > 0 ? `Tree/Gear (+${o.blindChance}% Blind)` : "Tree/Gear (Blind)");
    }
    if (o.dazeChance > 0 || mech.dazeOnHitSource) {
      add(sources, "daze", o.dazeChance > 0 ? `Tree/Gear (+${o.dazeChance}% Daze)` : "Tree/Gear (Daze)");
    }
    if (o.maimChance > 0) add(sources, "maim", `Tree/Gear (+${o.maimChance}% Maim)`);
    if (o.pinChance > 0 || mech.pinSource) add(sources, "pin", "Tree/Gear (Pin)");
    if (o.bleedChance > 0 && !skills.length) add(sources, "bleed", `Tree/Gear (+${o.bleedChance}% Bleed)`);
    if (o.poisonChance > 0 && !skills.length) add(sources, "poison", `Tree/Gear (+${o.poisonChance}% Poison)`);
    if (mech.exposurePresence || o.exposureFire > 0 || o.exposureCold > 0 || o.exposureLightning > 0 || o.exposureElemental > 0) {
      add(sources, "exposure", "Tree/Gear (Exposure)");
    }
    if ((o.stunBuildup || 0) >= 25) {
      add(sources, "stun_buildup", `Tree/Gear (+${o.stunBuildup}% Stun Buildup)`);
      add(sources, "heavy_stun", `Tree/Gear (+${o.stunBuildup}% Stun Buildup)`);
    }

    // Track melee attack skills for Combo generation check
    const meleeAttackIndices = [];
    const skillProfiles = [];
    for (let gi = 0; gi < skills.length; gi++) {
      const grp = skills[gi];
      if (!Array.isArray(grp) || !grp[0]) {
        skillProfiles.push(null);
        continue;
      }
      const prof = deriveSkillProfile(grp, build, agg);
      skillProfiles.push(prof);
      const role = classifySkillRole(grp);
      if (!role.isBuffLike && prof.tags.isMelee && prof.tags.isAttack) {
        meleeAttackIndices.push({ idx: gi, name: prof.name, isStrike: prof.tags.isStrike });
      }
    }

    // Scan each skill group for per-skill and build-wide verified sources
    for (let gi = 0; gi < skills.length; gi++) {
      const grp = skills[gi];
      const prof = skillProfiles[gi];
      if (!grp || !prof) continue;
      const activeName = String(grp[0] || "");
      const gem = findActiveGem(activeName);
      const tagsStr = gem ? String(gem[2] || "") : "";
      const tagsLow = tagsStr.toLowerCase();
      const descStr = gem ? String(gem[4] || "") : "";
      const descLow = descStr.toLowerCase();
      const disabled = getDisabledSupportsForGroup(build, grp, gi);
      const enabledSups = grp.slice(1).filter((s) => s && !disabled.has(String(s).toLowerCase()));
      const role = classifySkillRole(grp);

      const sk = {
        cold_hit: [],
        freeze: [],
        chill: [],
        lightning_hit: [],
        shock: [],
        fire_hit: [],
        ignite: [],
        armour_break: [],
        heavy_stun: [],
        stun_buildup: [],
        combo_gen: [],
        blind: [],
        daze: [],
        bleed: [],
        poison: [],
        pin: [],
        maim: [],
        electrocute: [],
        physical_hit: false,
      };
      bySkill[gi] = sk;

      const supMetas = enabledSups.map((sn) => ({
        name: sn,
        low: String(sn).toLowerCase(),
        meta: typeof SupportAdvisor !== "undefined" && SupportAdvisor.getMetaByName ? SupportAdvisor.getMetaByName(sn, true) : null,
      }));
      const onlyPhys = supMetas.some((x) => x.meta?.effects?.onlyPhysical);
      const exclusions = supportExclusions(prof.supportEffects);
      const noArmourBreak = exclusions.has("noArmourBreak");
      const noIgnite = exclusions.has("noIgnite");
      const noShock = exclusions.has("noShock");
      const noPoison = exclusions.has("noPoison");
      const noBleed = exclusions.has("noBleed");
      const noBlind = exclusions.has("noBlind");

      // Unconditional extra elemental from linked supports (excluding conditional payoffs Ice Bite / Innervate / Immolate!)
      const hasUncondExtraCold = supMetas.some((x) => {
        if (/^ice bite/i.test(x.name)) return false;
        return (x.meta?.effects?.extraCold || 0) > 0 || x.meta?.effects?.allExtraAsCold;
      });
      const hasUncondExtraLight = supMetas.some((x) => {
        if (/^innervate$/i.test(x.name)) return false;
        return (x.meta?.effects?.extraLightning || 0) > 0;
      });
      const hasUncondExtraFire = supMetas.some((x) => {
        if (/^immolate$/i.test(x.name)) return false;
        return (x.meta?.effects?.extraFire || 0) > 0;
      });

      // Presence only. Match the hit calculation's order: scoped additions,
      // conversion, then extra damage from eligible source types.
      const attack = prof.tags.isAttack;
      const flat = attack ? o.flatAttackMax : o.flatSpellMax;
      const gearDamage = {};
      for (const dt of DAMAGE_TYPES) {
        gearDamage[dt] = (flat?.[dt] || 0) + (attack ? weapon?.damage?.[dt]?.max || 0 : 0);
      }
      Object.assign(gearDamage, applyConversions(gearDamage, prof.conversionPlan));
      const hasBase = (dt) => gearDamage[dt] > 0 || (!attack && prof.split[dt] > 0);
      const elemental = hasBase("cold") || hasBase("fire") || hasBase("lightning");
      const hasAdded = (dt) => gearDamage[dt] > 0 || o.extra?.[dt] > 0 ||
        (hasBase("physical") && o.extraPhysical?.[dt] > 0) || (elemental && o.extraElemental?.[dt] > 0) ||
        o.irEffects?.some(e => e.to === dt && !gainFields[e.from] && e.value > 0 &&
          (e.from === "non-chaos" ? elemental || hasBase("physical") : hasBase(e.from))) ||
        (attack ? o.extraAttack?.[dt] > 0 : o.extraSpell?.[dt] > 0);
      const hasPhys = !mech.avatarOfFire && (hasBase("physical") || hasAdded("physical"));
      sk.physical_hit = hasPhys;
      const hasChaos = !mech.avatarOfFire && !onlyPhys && (hasBase("chaos") || hasAdded("chaos"));
      if (prof.tags.isHit && !noBleed && hasPhys && o.bleedChance > 0) {
        add(sources, "bleed", "Tree/Gear (+" + o.bleedChance + "% Bleed)");
      }
      if (prof.tags.isHit && !noPoison && (hasPhys || hasChaos) && o.poisonChance > 0) {
        add(sources, "poison", "Tree/Gear (+" + o.poisonChance + "% Poison)");
      }

      // Cold / Freeze / Chill on this skill
      const hasSkillCold =
        !mech.avatarOfFire &&
        !onlyPhys &&
        ((prof.split.cold || 0) > 0 ||
          /\bcold\b/.test(tagsLow) ||
          /herald of ice|lunar assault|frostbolt|frostflame|ice nova|glacial|frost bomb|eye of winter|freezing/i.test(activeName));
      const hasGearOrBuffCold =
        !mech.avatarOfFire &&
        !onlyPhys &&
        (hasAdded("cold") || (attack && buffExtraCold > 0) ||
          hasUncondExtraCold);

      if (hasSkillCold) {
        const lbl = `${activeName} (Cold/Freeze)`;
        add(sk, "cold_hit", lbl);
        add(sources, "cold_hit", lbl);
        if (!exclusions.has("noChill")) { add(sk, "chill", lbl); add(sources, "chill", lbl); }
        if (!exclusions.has("noFreeze")) { add(sk, "freeze", lbl); add(sources, "freeze", lbl); }
      } else if (hasGearOrBuffCold) {
        const lbl =
          buffColdSources[0] ||
          (hasUncondExtraCold ? `Cold support on ${activeName}` : weapon?.damage?.cold?.max > 0 ? "Weapon (Cold damage)" : "Tree/Gear (Cold damage)");
        add(sk, "cold_hit", lbl);
        add(sources, "cold_hit", lbl);
        if (!exclusions.has("noChill")) { add(sk, "chill", lbl); add(sources, "chill", lbl); }
        if (!exclusions.has("noFreeze")) { add(sk, "freeze", lbl); add(sources, "freeze", lbl); }
      }
      if (globalCanFreeze && !exclusions.has("noFreeze")) {
        for (const l of globalFreezeLabels) {
          add(sk, "freeze", l);
          add(sk, "chill", l);
          add(sk, "cold_hit", l);
        }
      } else if (globalCanChill && !exclusions.has("noChill")) {
        for (const l of globalChillLabels) add(sk, "chill", l);
      }

      // Lightning / Shock on this skill
      const hasSkillLight =
        !mech.avatarOfFire &&
        !onlyPhys &&
        ((prof.split.lightning || 0) > 0 ||
          /\blightning\b/.test(tagsLow) ||
          /herald of thunder|shocked ground/i.test(`${activeName} ${descLow}`));
      const hasGearOrBuffLight =
        !mech.avatarOfFire &&
        !onlyPhys &&
        (hasAdded("lightning") || (attack && buffExtraLightning > 0) ||
          hasUncondExtraLight);
      if (hasSkillLight) {
        const lbl = `${activeName} (Lightning/Shock)`;
        add(sk, "lightning_hit", lbl);
        add(sources, "lightning_hit", lbl);
        if (!noShock) {
          add(sk, "shock", lbl);
          add(sources, "shock", lbl);
        }
      } else if (hasGearOrBuffLight) {
        const lbl =
          buffLightSources[0] ||
          (hasUncondExtraLight ? `Lightning support on ${activeName}` : weapon?.damage?.lightning?.max > 0 ? "Weapon (Lightning damage)" : "Tree/Gear (Lightning damage)");
        add(sk, "lightning_hit", lbl);
        add(sources, "lightning_hit", lbl);
        if (!noShock) {
          add(sk, "shock", lbl);
          add(sources, "shock", lbl);
        }
      }
      if (globalCanShock && !noShock) {
        for (const l of globalShockLabels) {
          add(sk, "shock", l);
          add(sk, "lightning_hit", l);
        }
      }

      // Fire / Ignite on this skill
      const hasSkillFire =
        !onlyPhys &&
        (mech.avatarOfFire ||
          (prof.split.fire || 0) > 0 ||
          /\bfire\b/.test(tagsLow) ||
          /herald of ash|ignited ground|burning ground/i.test(`${activeName} ${descLow}`));
      const hasGearOrBuffFire =
        !onlyPhys &&
        (hasAdded("fire") || (attack && buffExtraFire > 0) ||
          hasUncondExtraFire);
      if (hasSkillFire) {
        const lbl = `${activeName} (Fire/Ignite)`;
        add(sk, "fire_hit", lbl);
        add(sources, "fire_hit", lbl);
        if (!noIgnite) {
          add(sk, "ignite", lbl);
          add(sources, "ignite", lbl);
        }
      } else if (hasGearOrBuffFire) {
        const lbl =
          buffFireSources[0] ||
          (hasUncondExtraFire ? `Fire support on ${activeName}` : weapon?.damage?.fire?.max > 0 ? "Weapon (Fire damage)" : "Tree/Gear (Fire damage)");
        add(sk, "fire_hit", lbl);
        add(sources, "fire_hit", lbl);
        if (!noIgnite) {
          add(sk, "ignite", lbl);
          add(sources, "ignite", lbl);
        }
      }
      if (globalCanIgnite && !noIgnite) {
        for (const l of globalIgniteLabels) {
          add(sk, "ignite", l);
          add(sk, "fire_hit", l);
        }
      }

      // Armour Break active skill check (strictly excluding consume/prevent/payoff wording)
      if (
        !noArmourBreak &&
        (/^(?:armour breaker|resonating shield|sunder|high velocity rounds)$/i.test(activeName) ||
          (/(?:break|breaks|breaking|weaken(?:s|ing)?|lose|sunder)s?\s+(?:their\s+|enemy\s+|target(?:'s)?\s+)?armour/i.test(descLow) &&
            !/consume.*broken armour|cannot break armour|preventing.*breaking armour|against.*broken armour/i.test(descLow)))
      ) {
        const lbl = `${activeName} (Armour Break)`;
        add(sk, "armour_break", lbl);
        add(sources, "armour_break", lbl);
      }

      // Heavy Stun / Stun Buildup active skill check
      if (
        /\bslam\b/.test(tagsLow) ||
        /heavy stun|primed for stun|crushing blow/.test(descLow) ||
        /^(?:boneshatter|rolling slam|stampede|earthshatter|sunder|leap slam|vaulting impact|shield charge|hammer of the gods|supercharged slam)$/i.test(activeName)
      ) {
        const lbl = `${activeName} (Heavy Stun)`;
        add(sk, "heavy_stun", lbl);
        add(sk, "stun_buildup", lbl);
        add(sources, "heavy_stun", lbl);
        add(sources, "stun_buildup", lbl);
      }

      // Blind / Daze / Bleed / Poison / Pin / Maim / Electrocute / Curse / Mark / Exposure / Wither active skills
      if (!noBlind && /\bblind(?:s|ing)?\b/.test(descLow) && !/cannot.*blind|against blinded/.test(descLow)) {
        add(sk, "blind", `${activeName} (Blind)`);
        add(sources, "blind", `${activeName} (Blind)`);
      }
      if (/\bdaz(?:e|es|ing)\b/.test(descLow) && !/daze you|against dazed/.test(descLow)) {
        add(sk, "daze", `${activeName} (Daze)`);
        add(sources, "daze", `${activeName} (Daze)`);
      }
      if (!noBleed && hasPhys && /(?:inflict(?:s|ing)?|causes?)\s+bleed|\bbleeding\b/.test(descLow) && !/against bleeding|cannot.*bleed|preventing.*bleed/.test(descLow)) {
        add(sk, "bleed", `${activeName} (Bleed)`);
        add(sources, "bleed", `${activeName} (Bleed)`);
      }
      if (!noPoison && (hasPhys || hasChaos) && /(?:inflict(?:s|ing)?|causes?)\s+poison|poison(?:s|ing)?\s+(?:enemies|targets)/.test(descLow) && !/against poisoned/.test(descLow)) {
        add(sk, "poison", `${activeName} (Poison)`);
        add(sources, "poison", `${activeName} (Poison)`);
      }
      if (/\bpin(?:s|ning)?\s+(?:enemies|targets)|\bpinned\b/.test(descLow) && !/against pinned/.test(descLow)) {
        add(sk, "pin", `${activeName} (Pin)`);
        add(sources, "pin", `${activeName} (Pin)`);
      }
      if (/\bmaim(?:s|ing)?\b/.test(descLow) && !/against maimed/.test(descLow)) {
        add(sk, "maim", `${activeName} (Maim)`);
        add(sources, "maim", `${activeName} (Maim)`);
      }
      if (/\belectrocut(?:e|es|ing|ion)\b/.test(descLow) && !/against electrocuted/.test(descLow)) {
        add(sk, "electrocute", `${activeName} (Electrocute)`);
        add(sources, "electrocute", `${activeName} (Electrocute)`);
      }
      if (/\bcurse\b/.test(tagsLow) || /^(?:despair|elemental weakness|enfeeble|temporal chains|vulnerability|flammability|hypothermia|conductivity)$/i.test(activeName)) {
        add(sources, "curse", `${activeName} (Curse)`);
      }
      if ((/\bmark\b/.test(tagsLow) || /\bmark\b/i.test(activeName)) && resolveBuffUptimeForSkill(activeName, role, activePs) > 0) {
        add(sources, "mark", `${activeName} (Mark)`);
      }
      if (/\bexpos(?:ure|es)\b/.test(descLow)) {
        add(sources, "exposure", `${activeName} (Exposure)`);
      }
      if (/\bwither/.test(descLow) || /\bwither/i.test(activeName)) {
        add(sources, "wither", `${activeName} (Wither)`);
      }
      if (!role.isBuffLike && prof.tags.isMelee) {
        add(sources, "meleeRange", `${activeName} (Melee)`);
      }
      if (!role.isBuffLike && isShapeshiftSkillGroup(grp)) {
        add(sources, "shapeshifted", `${activeName} (Shapeshift)`);
      }

      // Linked enabled supports enablers (strictly excluding payoff supports!)
      for (const { name: supName, low: supLow, meta } of supMetas) {
        const e = meta?.effects || {};
        if (
          !noArmourBreak &&
          (e.enablesArmourBreak ||
            /^(?:armour break(?:\s+(?:ii|iii))?|splinter|armour demolisher(?:\s+(?:i|ii))?|corrosion|brittle armour|breachlord's rift|uruk's smelting|uul-netol's embrace|breaking pin)$/i.test(supName))
        ) {
          const needsPhys = /^(?:armour break(?:\s+(?:ii|iii))?|splinter|armour demolisher(?:\s+(?:i|ii))?|uruk's smelting|breaking pin)$/i.test(supName);
          const needsCold = /^brittle armour$/i.test(supName);
          const needsPoison = /^corrosion$/i.test(supName);
          const validSup =
            (!needsPhys || hasPhys) &&
            (!needsCold || sk.cold_hit.length > 0) &&
            (!needsPoison || hasPhys || hasChaos);
          if (validSup) {
            const lbl = `${supName} (on ${activeName})`;
            add(sk, "armour_break", lbl);
            add(sources, "armour_break", lbl);
          }
        }
        if (!noBlind && (e.enablesBlind || e.blindChance || e.blindAura || supLow === "surprise attack" || /^blind(\s+(i|ii))?$/.test(supLow))) {
          const lbl = `${supName} (on ${activeName})`;
          add(sk, "blind", lbl);
          add(sources, "blind", lbl);
        }
        if (e.enablesDaze || e.dazeChance || e.dazeOnCrit || supLow === "daze") {
          if (!(supLow === "daze" && !hasPhys)) {
            const lbl = `${supName} (on ${activeName})`;
            add(sk, "daze", lbl);
            add(sources, "daze", lbl);
          }
        }
        if (!noBleed && (e.enablesBleed || e.bleedChance) && hasPhys) {
          const lbl = `${supName} (on ${activeName})`;
          add(sk, "bleed", lbl);
          add(sources, "bleed", lbl);
        }
        if (!noPoison && (e.enablesPoison || e.poisonChance) && (hasPhys || hasChaos)) {
          const lbl = `${supName} (on ${activeName})`;
          add(sk, "poison", lbl);
          add(sources, "poison", lbl);
        }
        if ((e.enablesPin || /^pin(\s+(ii|iii))?$|breaking pin|sitting duck/i.test(supLow)) && hasPhys) {
          const lbl = `${supName} (on ${activeName})`;
          add(sk, "pin", lbl);
          add(sources, "pin", lbl);
        }
        if (e.enablesMaim || e.maimChance || supLow === "maim" || supLow === "brambleslam") {
          const lbl = `${supName} (on ${activeName})`;
          add(sk, "maim", lbl);
          add(sources, "maim", lbl);
        }
        if ((e.enablesElectrocute || /^electrocute$|eonyr's thunder|neural overload/i.test(supLow)) && sk.lightning_hit.length > 0) {
          const lbl = `${supName} (on ${activeName})`;
          add(sk, "electrocute", lbl);
          add(sources, "electrocute", lbl);
        }
        if (e.stunBuildup || /^brink\b|^ruthless$|^overpower$/i.test(supLow)) {
          const lbl = `${supName} (on ${activeName})`;
          add(sk, "stun_buildup", lbl);
          add(sk, "heavy_stun", lbl);
          add(sources, "stun_buildup", lbl);
          add(sources, "heavy_stun", lbl);
        }
        if (e.enablesExposure || e.exposureFire || e.exposureCold || e.exposureLightning || e.exposureElemental) {
          const okExp =
            supLow === "cold exposure" ? sk.cold_hit.length > 0 :
            supLow === "fire exposure" ? sk.fire_hit.length > 0 :
            supLow === "lightning exposure" ? sk.lightning_hit.length > 0 : true;
          if (okExp) add(sources, "exposure", `${supName} (on ${activeName})`);
        }
        if (e.enablesCurse || /cursed ground/i.test(supLow)) {
          add(sources, "curse", `${supName} (on ${activeName})`);
        }
      }

      // Combo generator check per skill: needs another melee attack in build OR melee strike itself
      if (prof.tags.isMelee && prof.tags.isAttack) {
        const otherMelees = meleeAttackIndices.filter((m) => m.idx !== gi);
        if (otherMelees.length > 0) {
          const lbl = `Melee Strikes (${otherMelees.slice(0, 2).map((m) => m.name).join(", ")})`;
          add(sk, "combo_gen", lbl);
          add(sources, "combo_gen", lbl);
        } else if (prof.tags.isStrike) {
          const lbl = `Melee Strike (${activeName})`;
          add(sk, "combo_gen", lbl);
          add(sources, "combo_gen", lbl);
        }
      }
    }

    if (mech.blindNearMark && (stateUptime(activePs?.states?.enemyMarked) || sources.mark.length)) {
      add(sources, "blind", "Unsight (near marked enemies)");
    }

    // Maim on Armour Break passive only triggers if build actually breaks Armour
    if (mech.maimOnArmourBreak && sources.armour_break.length > 0) {
      add(sources, "maim", "Punctured Lung (Maim on Armour Break)");
    }

    // Verified Rage economy & Charge generators (skipped when caller only needs non-economy preconditions on hot paths)
    const rageEconomy = options.skipEconomy
      ? { rageGenPerSec: 0, sources: [], hasLunarBlessing: false }
      : computeRageEconomy(build, agg, activePs || defaultPlaystyle(), {
          ...options,
          _equippedWeapon: weapon,
        });
    if (rageEconomy.rageGenPerSec > 0 && !rageEconomy.sparseIgnites) {
      for (const rs of rageEconomy.sources || []) {
        const rateStr = rs.ratePerSec > 0 ? ` (+${rs.ratePerSec} Rage/s)` : "";
        add(sources, "rage_gen", `${rs.label}${rateStr}`);
      }
      if (!sources.rage_gen.length) {
        add(sources, "rage_gen", `Rage gen (+${rageEconomy.rageGenPerSec} Rage/s)`);
      }
    }

    const chargeGenerators = options.skipEconomy
      ? { power: false, frenzy: false, endurance: false, any: false, sources: { power: [], frenzy: [], endurance: [] } }
      : detectChargeGenerators(build, agg, activePs || defaultPlaystyle());
    for (const cType of ["power", "frenzy", "endurance"]) {
      const key = `${cType}_gen`;
      for (const lbl of chargeGenerators.sources?.[cType] || []) {
        add(sources, key, lbl);
        add(sources, "any_charge", lbl);
      }
    }

    const precondOut = {
      sources,
      bySkill,
      rageEconomy,
      chargeGenerators,
      agg,
      weapon,
    };
    if (precondCache.size > 32) precondCache.clear();
    precondCache.set(precondKey, precondOut);
    return precondOut;
  }

  let _inferPlaystyleCache = new Map();
  let _precondSourcesCache = new Map();
  let _precondFastCache = new Map();
  function inferBasePlaystyle(build, parserCache) {
    const ps = defaultPlaystyle();
    if (!build || typeof build !== "object") return ps;
    const cacheKey = JSON.stringify([
      build.cls || "",
      build.asc || "",
      build.ids || [],
      build.set1 || [],
      build.set2 || [],
      build.skills || [],
      build.skillMeta || null, build.skillDetails, build.variants,
      build.gear || {},
      build.notes || "",
    ]);
    const hit = _inferPlaystyleCache.get(cacheKey);
    if (hit) {
      return {
        ...hit,
        rotation: hit.rotation.map((r) => ({ ...r })),
        buffUptimes: { ...hit.buffUptimes },
        states: { ...hit.states },
        mechanics: { ...hit.mechanics },
        manualOverrides: { ...(hit.manualOverrides || {}) },
      };
    }
    const skills = Array.isArray(build.skills) ? build.skills : [];

    // Auto-seed Active Buff & Warcry Uptimes first so damage buffs (e.g. Lunar Blessing) are visible to source detection
    const damageCandidates = [];
    for (let i = 0; i < skills.length; i++) {
      const grp = skills[i];
      const name = String(grp?.[0] || "").trim();
      if (!name) continue;
      const role = classifySkillRole(grp);
      if (role.isBuffLike) {
        if (!Object.hasOwn(ps.buffUptimes, name)) {
          ps.buffUptimes[name] = role.defaultUptime;
        }
      } else {
        const disabled = getDisabledSupportsForGroup(build, grp, i);
        const activeSupCount = grp.slice(1).filter((s) => s && !disabled.has(String(s).toLowerCase())).length;
        damageCandidates.push({ skillIdx: i, name, activeSupCount });
      }
    }

    // If notes contain explicit playstyle hints, blend rotation/buffs/overlap/ancestral softly
    let explicitRotFromNotes = false;
    let notesParsed = null;
    if (typeof build.notes === "string" && build.notes.trim()) {
      notesParsed = parsePlaystyleText(build.notes, build);
      if (notesParsed.playstyle.rotation.length > 1) {
        ps.rotation = notesParsed.playstyle.rotation;
        explicitRotFromNotes = true;
      }
      if (notesParsed.playstyle.buffUptimes && Object.keys(notesParsed.playstyle.buffUptimes).length) {
        Object.assign(ps.buffUptimes, notesParsed.playstyle.buffUptimes);
      }
      if (notesParsed.playstyle.mechanics.ancestralBoostUptime > 0) {
        ps.mechanics.ancestralBoostUptime = notesParsed.playstyle.mechanics.ancestralBoostUptime;
      }
      if (notesParsed.playstyle.mechanics.overlapHits > 1) {
        ps.mechanics.overlapHits = notesParsed.playstyle.mechanics.overlapHits;
      }
    }

    // Smart whole-build multi-skill rotation auto-seeding (NEVER includes buff/warcry/aura/herald skills!)
    if (!explicitRotFromNotes && damageCandidates.length) {
      const linked = damageCandidates.filter((c) => c.activeSupCount > 0);
      if (linked.length >= 2) {
        const top = linked
          .slice()
          .sort((a, b) => b.activeSupCount - a.activeSupCount || a.skillIdx - b.skillIdx)
          .slice(0, 4);
        const rawSum = top.reduce((a, c) => a + (1 + c.activeSupCount), 0);
        const seeded = top.map((c) => ({
          skillIdx: c.skillIdx,
          weight: Math.max(5, Math.round((((1 + c.activeSupCount) / rawSum) * 100) / 5) * 5),
        }));
        const sum = seeded.reduce((a, r) => a + r.weight, 0);
        if (sum !== 100 && seeded.length) seeded[0].weight += 100 - sum;
        ps.rotation = seeded;
      } else if (linked.length === 1) {
        ps.rotation = [{ skillIdx: linked[0].skillIdx, weight: 100 }];
      } else {
        ps.rotation = [{ skillIdx: damageCandidates[0].skillIdx, weight: 100 }];
      }
    } else if (skills.length && !ps.rotation.length) {
      ps.rotation = [{ skillIdx: 0, weight: 100 }];
    }

    // Auto-Truth verified source detection (NEVER blindly enables ailments, Armour Break, Blind/Daze/Stun, Rage, or Shapeshifted!)
    const det = detectBuildPreconditionSources(build, { playstyle: ps, _candidate:parserCache, skipEconomy:true });
    const src = det.sources;

    // Shapeshifted ONLY if an active Shapeshift / Bear / Werewolf / Wyvern skill is actually in the active rotation!
    const rotIndices = new Set((ps.rotation || []).filter((r) => (r.weight || 0) > 0).map((r) => r.skillIdx));
    const hasShapeshiftInRotation = [...rotIndices].some((idx) => isShapeshiftSkillGroup(skills[idx]));
    if (hasShapeshiftInRotation) ps.states.shapeshifted = true;

    const hasMeleeInRotation = [...rotIndices].some((idx) => {
      const grp = skills[idx];
      if (!grp?.[0]) return false;
      const g = findActiveGem(grp[0]);
      const tl = g ? String(g[2] || "").toLowerCase() : "";
      return /\bmelee\b|\bstrike\b|\bslam\b/.test(tl);
    });
    if (hasMeleeInRotation) ps.states.meleeRange = true;

    // Strict Auto-Truth enemy states & counters: ONLY enabled when verified build sources exist
    if (src.freeze.length > 0) ps.states.enemyFrozen = true;
    if (src.chill.length > 0 || src.freeze.length > 0) ps.states.enemyChilled = true;
    if (src.shock.length > 0) ps.states.enemyShocked = true;
    if (src.ignite.length > 0) ps.states.enemyIgnited = true;
    if (src.armour_break.length > 0) ps.states.enemyArmourBroken = true;
    if (src.blind.length > 0) ps.states.enemyBlinded = true;
    if (src.daze.length > 0) ps.states.enemyDazed = true;
    // A buildup source alone does not establish a Heavy Stun window.
    if (notesParsed?.playstyle?.states?.rage > 0) {
      ps.states.rage = notesParsed.playstyle.states.rage;
      ps.rageMode = notesParsed.playstyle.rageMode;
    }
    if (src.wither.length > 0) ps.states.witherStacks = 5;

    if (_inferPlaystyleCache.size > 24) _inferPlaystyleCache.clear();
    _inferPlaystyleCache.set(cacheKey, {
      ...ps,
      rotation: ps.rotation.map((r) => ({ ...r })),
      buffUptimes: { ...ps.buffUptimes },
      states: { ...ps.states },
      mechanics: { ...ps.mechanics },
      manualOverrides: { ...(ps.manualOverrides || {}) },
    });
    return ps;
  }

  const STATE_TO_SOURCE_KEYS = {
    enemyFrozen: ["freeze"],
    enemyChilled: ["chill", "freeze"],
    enemyShocked: ["shock"],
    enemyIgnited: ["ignite"],
    enemyArmourBroken: ["armour_break"],
    enemyBlinded: ["blind"],
    enemyDazed: ["daze"],
    enemyStunned: ["heavy_stun", "stun_buildup"],
    enemyBleeding: ["bleed"],
    enemyPoisoned: ["poison"],
    enemyPinned: ["pin"],
    enemyMaimed: ["maim"],
    enemyElectrocuted: ["electrocute"],
    enemyExposed: ["exposure"],
    enemyCursed: ["curse"],
    enemyMarked: ["mark"],
    shapeshifted: ["shapeshifted"],
    meleeRange: ["meleeRange"],
    rage: ["rage_gen"],
    powerCharges: ["power_gen"],
    frenzyCharges: ["frenzy_gen"],
    enduranceCharges: ["endurance_gen"],
    witherStacks: ["wither"],
    combo: ["combo_gen"],
  };

  function getPlaystyleStateProvenance(build, playstyle, options = {}) {
    const ps = playstyle ? normalizePlaystyle(playstyle, build) : getPlaystyle(build, options);
    const det = options._precondSources || detectBuildPreconditionSources(build, { ...options, playstyle: ps });
    const src = det.sources || {};
    const manual = ps.manualOverrides || {};
    const skills = Array.isArray(build?.skills) ? build.skills : [];
    const rotIndices = new Set((ps.rotation || []).filter((r) => (r.weight || 0) > 0).map((r) => r.skillIdx));

    const out = {};
    const allKeys = [
      ...PLAYSTYLE_STATE_DEFS.map(([k]) => k),
      ...PLAYSTYLE_COUNTER_DEFS.map(([k]) => k),
    ];
    for (const key of allKeys) {
      const val = ps.states[key];
      const active = val === true || (typeof val === "number" && val > 0);
      const srcKeys = STATE_TO_SOURCE_KEYS[key] || [];
      let foundSources = [];
      for (const sk of srcKeys) {
        for (const s of src[sk] || []) {
          if (!foundSources.includes(s)) foundSources.push(s);
        }
      }
      // For shapeshifted, restrict auto sources to skills actually in active rotation
      if (key === "shapeshifted") {
        foundSources = [...rotIndices]
          .filter((idx) => isShapeshiftSkillGroup(skills[idx]))
          .map((idx) => `${skills[idx][0]} (Shapeshift)`);
      }
      const verified = foundSources.length > 0;
      const isManual = Boolean(manual[key]) || (active && !verified);
      let mode = "off";
      let tooltip = verified ? `Available from ${foundSources.slice(0, 2).join(", ")}` : "Not detected in build";
      if (active) {
        if (isManual) {
          mode = "manual";
          tooltip = verified
            ? `Manual override (also in build: ${foundSources[0]})`
            : "Manual override (no verified source in build — party play / testing)";
        } else {
          mode = "auto";
          tooltip = `Auto · From ${foundSources.slice(0, 3).join(", ")}`;
        }
      }
      out[key] = {
        active,
        mode,
        verified,
        sources: foundSources,
        tooltip,
      };
    }
    return out;
  }

  function buildContext(build, options = {}) {
    const scenario = options.scenario || {};
    return AtlasBuildContext.inferBuildContext(build, {
      nodes: typeof N === "undefined" ? {} : N,
      hasMeleeWeapon:()=>{
        if (options.source === "tree") return false;
        const weapon = getEquippedWeapon(build,options.set || "I",options);
        return weapon.isRealWeapon && /^(claw|dagger|flail|axe|mace|sword|spear|quarterstaff)$/.test(weaponFamily(weapon.kind));
      },
      canParry:()=>{
        if (options.source === "tree") return false;
        const weapon = getEquippedWeapon(build,options.set || "I",options);
        return weapon.hasBuckler || (weapon.dualWield ? weaponFamily(weapon.offHand.kind) === "sword" :
          weapon.hands === 2 && weaponFamily(weapon.kind) === "sword");
      },
      rules: typeof AtlasTreeRules !== "undefined" ? AtlasTreeRules : null, curve: loopData?.getGemCurve,
      weapon:parseWeaponStats,armour:parseArmourStats,
      legalSlot:slot=>!slot.startsWith("Offhand ") || !getEquippedWeapon(build,options.set || "I",options).weaponIssue,
      activeIndex, thirdSet: i=>usesThirdSet(build,i),
      slot: evalCanonicalGearSlot, weaponSet: i => resolveSkillWeaponSet(build, i),
    }, { ...scenario, spiritBlocked:options._spiritBlocked, gemLevel:options.gemLevel, set: options.set || scenario.set, source: options.source,
      lockedGear: options.allowLockedWeaponFallback && !hasWeaponSet2Gear(build),
      playstyle: options.playstyle || build?.playstyle,
      pinnedStates: { ...scenario.pinnedStates, ...options.pinnedStates } });
  }

  function getPlaystyle(build, options = {}) {
    const raw = options.playstyle || build?.playstyle;
    const ps = raw ? normalizePlaystyle(raw, build) : inferBasePlaystyle(build);
    const context = buildContext(build, { ...options, playstyle: ps });
    Object.assign(ps.states, context.states);
    if (context.blasphemy) {
      const agg=aggregate(build,{...options,playstyle:ps,usePlaystyle:true,_context:context,_contextSet:options.set || "I"});
      ps.states.enemyCursed=agg.buildContext.states.enemyCursed;
    }
    return ps;
  }

  function inferPlaystyle(build, options = {}) {
    return getPlaystyle(build, { ...options, playstyle: inferBasePlaystyle(build) });
  }

  function pinContext(ps, key, value) {
    if (!Object.hasOwn(AtlasBuildContext.defaults, key)) return ps;
    return { ...ps, states: { ...ps.states, [key]: value },
      pinnedStates: { ...ps.pinnedStates, [key]: value } };
  }

  function resetContext(ps) {
    const manualOverrides = { ...ps.manualOverrides };
    const pinnedStates = { ...ps.pinnedStates };
    for (const key in AtlasBuildContext.defaults) {
      delete manualOverrides[key];
      delete pinnedStates[key];
    }
    delete manualOverrides.inPresence;
    return { ...ps, states: { ...ps.states, ...AtlasBuildContext.defaults, inPresence: false }, pinnedStates, manualOverrides };
  }

  function playstyleSummaryChips(ps, build = null) {
    const p = normalizePlaystyle(ps, build);
    const out = [p.target === "mapping" ? "Mapping" : "Boss"];
    const skills = Array.isArray(build?.skills) ? build.skills : [];
    if (p.rotation.length > 1) {
      out.push(
        p.rotation
          .map((r) => `${r.weight}% ${skills[r.skillIdx]?.[0] || `Skill ${r.skillIdx + 1}`}`)
          .join(" / "),
      );
    }
    if (p.buffUptimes && typeof p.buffUptimes === "object") {
      const skillNamesLow = new Set(skills.map((g) => String(g?.[0] || "").toLowerCase()));
      for (const [bName, bPct] of Object.entries(p.buffUptimes)) {
        if (Number(bPct) > 0 && (!skillNamesLow.size || skillNamesLow.has(bName.toLowerCase()))) {
          out.push(`${bName} ${Math.round(Number(bPct))}%`);
        }
      }
    }
    for (const [key, label] of PLAYSTYLE_STATE_DEFS) {
      const v = p.states[key];
      if (v === true) out.push(label);
      else if (typeof v === "number" && v > 0) {
        const pct = v <= 1 ? Math.round(v * 100) : Math.round(v);
        out.push(pct >= 100 ? label : `${label} ${pct}%`);
      }
    }
    for (const [key, label] of PLAYSTYLE_COUNTER_DEFS) {
      const v = p.states[key];
      if (v > 0 && (key !== "rage" || p.rageMode === "manual")) out.push(`${label} ${v}`);
    }
    if (p.mechanics.overlapHits > 1) out.push(`${p.mechanics.overlapHits}× Overlap`);
    if (p.mechanics.ancestralBoostUptime > 0)
      out.push(`Ancestral ${p.mechanics.ancestralBoostUptime}%`);
    if (p.mechanics.customMorePct !== 0)
      out.push(
        `${p.mechanics.customMorePct > 0 ? "+" : ""}${p.mechanics.customMorePct}% More`,
      );
    return out;
  }

  // =========================================================================
  // Local Armour Defence Parser (avoids double-counting local armour mods)
  // =========================================================================
  const LOCAL_ARMOUR_MOD_RX =
    /^(?:\+\d+(?:\.\d+)? to (?:armour|evasion rating|maximum energy shield|armour and evasion rating|armour and maximum energy shield|evasion rating and maximum energy shield)|\+\d+(?:\.\d+)?% to block chance|[+-]?\d+(?:\.\d+)?% (?:increased|reduced) (?:armour|evasion rating|energy shield|armour and evasion(?: rating)?|armour and (?:maximum )?energy shield|evasion(?: rating)? and (?:maximum )?energy shield|armour, evasion and energy shield|block chance))$/i;

  function isLocalArmourModLine(line) {
    const clean = resolveMidpointRolls(line).trim().toLowerCase();
    return LOCAL_ARMOUR_MOD_RX.test(clean);
  }

  function parseArmourStats(rawText) {
    if (!rawText || !String(rawText).trim()) return null;
    const rawLines = String(rawText)
      .replace(/\r/g, "")
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l && !/^-{4,}$/.test(l));
    if (!rawLines.length) return null;

    let itemClass = "";
    let name = "";
    let base = "";
    let quality = 0;
    let sawImplicits = false;
    let explicitArmour = null;
    let explicitEvasion = null;
    let explicitEs = null;
    let explicitWard = null;
    let explicitBlock = null;

    let flatArm = 0, flatEva = 0, flatEs = 0, flatBlk = 0;
    let incArm = 0, incEva = 0, incEs = 0, incBlk = 0;

    const LOOKS_LIKE_MOD_RX =
      /^(?:[+-]?\d|\([\d.]+-[\d.]+\)|bonded:|adds |gain |grants |trigger |supported |allocates |cannot |attacks |spells |minions |you |enemies |your |when |while |if |every |socketed |has |requires |regenerate )/i;

    for (const raw of rawLines) {
      let m;
      if ((m = raw.match(/^Item Class:\s*(.+)/i))) { itemClass = m[1].trim(); continue; }
      if ((m = raw.match(/^Quality:\s*\+?(\d+(?:\.\d+)?)%?/i))) { quality = Number(m[1]) || 0; continue; }
      if ((m = raw.match(/^Implicits:\s*(\d+)/i))) { sawImplicits = true; continue; }
      if ((m = raw.match(/^Armour:\s*(\d+)/i))) { explicitArmour = Number(m[1]); continue; }
      if ((m = raw.match(/^Evasion(?: Rating)?:\s*(\d+)/i))) { explicitEvasion = Number(m[1]); continue; }
      if ((m = raw.match(/^Energy Shield:\s*(\d+)/i))) { explicitEs = Number(m[1]); continue; }
      if ((m = raw.match(/^Ward:\s*(\d+)/i))) { explicitWard = Number(m[1]); continue; }
      if ((m = raw.match(/^Block Chance:\s*(\d+(?:\.\d+)?)%/i))) { explicitBlock = Number(m[1]); continue; }
      if (SKIP_GEAR_LINE_RX.test(raw) && !/^\{/.test(raw)) continue;

      const resolved = resolveMidpointRolls(normLines(raw)[0] || "")
        .replace(/\s*\((?:implicit|enchant|rune|crafted|fractured|desecrated)\)$/i, "")
        .trim();
      if (!resolved || /^bonded:/i.test(resolved)) continue;

      const hasBrace = /\{[^}]*\}/.test(raw);
      if (!sawImplicits && !hasBrace && !LOOKS_LIKE_MOD_RX.test(resolved)) {
        if (!name) { name = resolved; continue; }
        if (!base) { base = resolved; continue; }
      }

      const s = resolved.toLowerCase();
      if ((m = s.match(/^\+(\d+(?:\.\d+)?) to armour$/))) flatArm += +m[1];
      else if ((m = s.match(/^\+(\d+(?:\.\d+)?) to evasion rating$/))) flatEva += +m[1];
      else if ((m = s.match(/^\+(\d+(?:\.\d+)?) to maximum energy shield$/))) flatEs += +m[1];
      else if ((m = s.match(/^\+(\d+(?:\.\d+)?) to armour and evasion rating$/))) { flatArm += +m[1]; flatEva += +m[1]; }
      else if ((m = s.match(/^\+(\d+(?:\.\d+)?) to armour and maximum energy shield$/))) { flatArm += +m[1]; flatEs += +m[1]; }
      else if ((m = s.match(/^\+(\d+(?:\.\d+)?) to evasion rating and maximum energy shield$/))) { flatEva += +m[1]; flatEs += +m[1]; }
      else if ((m = s.match(/^\+(\d+(?:\.\d+)?)% to block chance$/))) flatBlk += +m[1];
      else if ((m = s.match(/^(\d+(?:\.\d+)?)% (increased|reduced) armour$/))) incArm += (m[2] === "reduced" ? -1 : 1) * +m[1];
      else if ((m = s.match(/^(\d+(?:\.\d+)?)% (increased|reduced) evasion rating$/))) incEva += (m[2] === "reduced" ? -1 : 1) * +m[1];
      else if ((m = s.match(/^(\d+(?:\.\d+)?)% (increased|reduced) energy shield$/))) incEs += (m[2] === "reduced" ? -1 : 1) * +m[1];
      else if ((m = s.match(/^(\d+(?:\.\d+)?)% (increased|reduced) block chance$/))) incBlk += (m[2] === "reduced" ? -1 : 1) * +m[1];
      else if ((m = s.match(/^(\d+(?:\.\d+)?)% (increased|reduced) (armour and evasion(?: rating)?|armour and (?:maximum )?energy shield|evasion(?: rating)? and (?:maximum )?energy shield|armour, evasion and energy shield)$/))) {
        const v = (m[2] === "reduced" ? -1 : 1) * +m[1];
        if (m[3].includes("armour")) incArm += v;
        if (m[3].includes("evasion")) incEva += v;
        if (m[3].includes("energy shield")) incEs += v;
      }
    }

    const baseEntry = lookupBase(base) || lookupBase(name);
    const baseIsArmour = !!(
      baseEntry &&
      (ARMOUR_ITEM_CLASSES.has(baseEntry.itemClass) ||
        baseEntry.armour ||
        baseEntry.evasion ||
        baseEntry.energyShield ||
        baseEntry.ward ||
        baseEntry.block)
    );
    const hasExplicit =
      explicitArmour != null ||
      explicitEvasion != null ||
      explicitEs != null ||
      explicitWard != null ||
      explicitBlock != null;
    if (!baseIsArmour && !hasExplicit) return null;

    const qMult = 1 + quality / 100;
    const armour =
      explicitArmour != null
        ? explicitArmour
        : (baseEntry?.armour || 0) + flatArm > 0
          ? Math.round(((baseEntry?.armour || 0) + flatArm) * Math.max(0, 1 + incArm / 100) * qMult)
          : 0;
    const evasion =
      explicitEvasion != null
        ? explicitEvasion
        : (baseEntry?.evasion || 0) + flatEva > 0
          ? Math.round(((baseEntry?.evasion || 0) + flatEva) * Math.max(0, 1 + incEva / 100) * qMult)
          : 0;
    const es =
      explicitEs != null
        ? explicitEs
        : (baseEntry?.energyShield || 0) + flatEs > 0
          ? Math.round(((baseEntry?.energyShield || 0) + flatEs) * Math.max(0, 1 + incEs / 100) * qMult)
          : 0;
    const ward =
      explicitWard != null
        ? explicitWard
        : baseEntry?.ward
          ? Math.round(baseEntry.ward * qMult)
          : 0;
    const block =
      explicitBlock != null
        ? explicitBlock
        : (baseEntry?.block || 0) + flatBlk > 0
          ? Math.round(((baseEntry?.block || 0) + flatBlk) * Math.max(0, 1 + incBlk / 100))
          : 0;

    return {
      hasRealBase: true,
      armour,
      evasion,
      es,
      ward,
      block,
      itemClass: baseEntry?.itemClass || itemClass,
    };
  }

  function hasWeaponSet2Gear(build) {
    for (const [rawSlot, rawText] of Object.entries(build?.gear || {})) {
      if (!rawText || !String(rawText).trim()) continue;
      const slot = evalCanonicalGearSlot(rawSlot);
      if (slot === "Weapon II" || slot === "Offhand II") return true;
    }
    return false;
  }

  function assignedSkillWeaponSet(build, skillIdx) {
    if (!build || !Number.isInteger(skillIdx) || skillIdx < 0) return "both";
    const metaWs = build.skillMeta?.[skillIdx]?.weaponSet;
    if (metaWs === "set1" || metaWs === "set2" || metaWs === "set3" || metaWs === "both") return metaWs;
    const directWs = build.skills?.[skillIdx]?.weaponSet;
    if (directWs === "set1" || directWs === "set2" || directWs === "set3" || directWs === "both") return directWs;
    const det = build.skillDetails?.[skillIdx];
    if (det) {
      if (det.set3 && !det.set1 && !det.set2) return "set3";
      if (det.set1 !== false && det.set2 === false) return "set1";
      if (det.set1 === false && det.set2 !== false) return "set2";
      const slot = String(det.slot || "");
      if (/weapon\s*(?:1\s*swap|ii)|offhand\s*ii|swap/i.test(slot)) return "set2";
    }
    return "both";
  }

  function usesThirdSet(build,i) {
    const assignment = build.skillMeta?.[i]?.weaponSet || build.skills?.[i]?.weaponSet;
    if (assignment) return assignment==="set3" || assignment==="both";
    return build.skillDetails?.[i]?.set3 === true || resolveSkillWeaponSet(build,i)==="set3";
  }

  function getEquippedArmourDefences(build, set = "I", opts = {}) {
    const effSet =
      set === "II" && opts?.allowLockedWeaponFallback && !hasWeaponSet2Gear(build)
        ? "I"
        : set;
    let armour = 0,
      evasion = 0,
      es = 0,
      ward = 0,
      block = 0,
      pieces = 0,
      limbEvasion = 0, bodyArmour = 0, bodyEvasion = 0, bodyEs = 0, focusEs = 0,
      shieldArmour = 0,
      shieldBlock = 0,
      hasShield = false;
    for (const [rawSlot, rawText] of Object.entries(build?.gear || {})) {
      const slot = evalCanonicalGearSlot(rawSlot);
      if (!rawText || !String(rawText).trim() || /(?:Flask|Charm|Ring|Amulet|Belt|Jewel)/i.test(slot))
        continue;
      if (/^(Weapon|Offhand) I{1,3}$/.test(slot) && !slot.endsWith(" " + effSet)) continue;
      if (/^Weapon I{1,3}$/.test(slot)) continue;
      if (slot.startsWith("Offhand ") && getEquippedWeapon(build,set,opts).weaponIssue) continue;
      // Data/Bases/gloves.lua, Fists of Stone. Explicit transformations
      // have no translation table in this snapshot.
      if (slot==="Gloves" && opts.agg?.mechanics.stonefist) {
        const half=Math.floor((build.level || 1)/2);
        evasion+=3*half;
        es+=half;
        pieces++;
        continue;
      }
      const parsed = parseArmourStats(rawText);
      if (parsed && parsed.hasRealBase) {
        armour += parsed.armour;
        evasion += parsed.evasion;
        if (/^(Helmet|Gloves|Boots)$/i.test(slot)) limbEvasion+=parsed.evasion;
        es += parsed.es;
        if (slot.startsWith("Offhand ") && isFocus(rawText)) focusEs+=parsed.es;
        ward += parsed.ward || 0;
        block += parsed.block;
        pieces++;
        if (/^body/i.test(slot) || parsed.itemClass === "Body Armour") {
          bodyArmour += parsed.armour;
          bodyEvasion += parsed.evasion;
          bodyEs += parsed.es;
        }
        if (
          /^offhand/i.test(slot) ||
          /shield|buckler|targe/i.test(parsed.itemClass || "")
        ) {
          if (/shield|buckler|targe/i.test(parsed.itemClass || "") || parsed.block > 0) {
            hasShield = true;
            shieldArmour += parsed.armour;
            shieldBlock = Math.max(shieldBlock, parsed.block);
          }
        }
      }
    }
    return {
      equipmentRules:equipmentRules(build,set,opts.agg?.mechanics),
      armour,
      evasion,
      es,
      ward,
      block,
      pieces,
      limbEvasion, bodyArmour, bodyEvasion, bodyEs, focusEs,
      shieldArmour,
      shieldBlock,
      hasShield,
    };
  }

  let _basesLowerCache = null;
  let _basesLowerRef = null;

  function getBasesMap(basesMap) {
    if (basesMap && typeof basesMap === "object") return basesMap;
    if (typeof BASES !== "undefined" && BASES && typeof BASES === "object") return BASES;
    return null;
  }

  function lookupBase(name, basesMap) {
    const map = getBasesMap(basesMap);
    if (!map || !name) return null;
    const key = String(name).trim();
    if (!key) return null;
    if (Object.hasOwn(map, key)) return map[key];
    if (_basesLowerRef !== map) {
      _basesLowerRef = map;
      _basesLowerCache = new Map();
      for (const k of Object.keys(map)) _basesLowerCache.set(k.toLowerCase(), map[k]);
    }
    return _basesLowerCache.get(key.toLowerCase()) || null;
  }

  function parseRollRange(token) {
    const s = String(token || "").trim().replace(/^\(|\)$/g, "");
    const m = s.match(/^(-?\d+(?:\.\d+)?)\s*-\s*(-?\d+(?:\.\d+)?)$/);
    if (m) {
      const a = Number(m[1]);
      const b = Number(m[2]);
      return { min: Math.min(a, b), max: Math.max(a, b) };
    }
    const n = Number(s);
    const val = Number.isFinite(n) ? n : 0;
    return { min: val, max: val };
  }

  function fmtStatRange(min, max, decimals = 0) {
    const lo = decimals > 0 ? Number(min.toFixed(decimals)) : Math.round(min);
    const hi = decimals > 0 ? Number(max.toFixed(decimals)) : Math.round(max);
    const f = (v) => (decimals > 0 ? v.toFixed(decimals) : String(v));
    return lo === hi ? f(lo) : `${f(lo)}–${f(hi)}`;
  }

  function fmtDmgRange(lowMin, highMin, lowMax, highMax) {
    const minAvg = Math.round((lowMin + highMin) / 2);
    const maxAvg = Math.round((lowMax + highMax) / 2);
    return `${minAvg}–${maxAvg}`;
  }

  function resolveUniqueBase(item, basesMap) {
    const map = getBasesMap(basesMap);
    const isArr = Array.isArray(item);
    const name = isArr ? item[0] : item?.name || "";
    const slot = isArr ? item[1] : item?.type || item?.slot || "";
    const rawBase = String(isArr ? item[2] : item?.base || "").trim();
    const rawMods = Array.isArray(isArr ? item[3] : item?.mods)
      ? (isArr ? item[3] : item.mods)
      : [];

    let baseName = rawBase;
    let baseData = lookupBase(baseName, map);
    let skipLeading = 0;

    if (!baseData && map) {
      let matched = null;
      for (let i = 0; i < rawMods.length; i++) {
        const cand = String(rawMods[i] || "").trim();
        if (lookupBase(cand, map)) {
          matched = cand;
          skipLeading = i + 1;
        } else {
          break;
        }
      }
      if (matched) {
        baseName = matched;
        baseData = lookupBase(matched, map);
      } else {
        const stripped = rawBase.replace(/^\{[^}]*\}/, "").trim();
        const found = lookupBase(stripped, map);
        if (found) {
          baseName = stripped;
          baseData = found;
        }
      }
    }

    let explicitReqLevel = 0;
    const cleanMods = [];
    for (let i = skipLeading; i < rawMods.length; i++) {
      const line = String(rawMods[i] || "").trim();
      if (!line) continue;
      const reqM = line.match(/^Requires Level (\d+)$/i);
      if (reqM) {
        explicitReqLevel = Math.max(explicitReqLevel, Number(reqM[1]) || 0);
        continue;
      }
      if (/^(?:Base Type Id:|Has Alt Variant|Selected Variant Group:|Variant:|Version:|League:|Source:)/i.test(line)) {
        continue;
      }
      cleanMods.push(line);
    }

    return {
      name,
      slot,
      baseName,
      baseData,
      cleanMods,
      explicitReqLevel,
    };
  }

  function dedupeLocalModLines(lines, matcher) {
    // Some PoB unique exports include legacy & current variant lines for the same local stat;
    // keep the latest occurrence per normalized template to reflect PoE 2 1.0 values.
    const lastIdx = new Map();
    const parsed = lines.map((line, idx) => {
      const hit = matcher(line);
      if (hit) lastIdx.set(hit.templateKey, idx);
      return { line, hit };
    });
    return parsed
      .filter((entry, idx) => entry.hit && lastIdx.get(entry.hit.templateKey) === idx)
      .map((entry) => entry.hit);
  }

  function classifyLevelTier(reqLevel, buildLevel = 65) {
    const lvl = Math.max(1, Number(reqLevel) || 1);
    const charLvl = Math.max(1, Number(buildLevel) || 65);
    const tier = lvl >= 60 ? "endgame" : lvl >= 36 ? "mid" : "leveling";
    const tierLabel = tier === "endgame" ? "Endgame" : tier === "mid" ? "Mid-game" : "Leveling";
    const tierShort = tier === "endgame" ? "Endgame" : tier === "mid" ? "Mid" : "Leveling";
    return {
      tier,
      tierLabel,
      tierShort,
      fitsLevel: lvl <= charLvl,
    };
  }

  function computeUniqueStats(item, options = {}) {
    const resolved = resolveUniqueBase(item, options.bases);
    const { name, slot, baseName, baseData, cleanMods, explicitReqLevel } = resolved;
    const itemClass =
      baseData?.itemClass || SLOT_TO_ITEM_CLASS[String(slot || "").toLowerCase()] || String(slot || "");

    const baseReqLevel = Math.max(1, Number(baseData?.reqLevel) || 1);
    const reqLevel = Math.max(baseReqLevel, explicitReqLevel || 0);

    let reqStr = Number(baseData?.reqStr) || 0;
    let reqDex = Number(baseData?.reqDex) || 0;
    let reqInt = Number(baseData?.reqInt) || 0;
    let reqAttrMult = 1;
    let noAttrReqs = false;
    let reqAugmented = false;

    for (const line of cleanMods) {
      if (/^has no attribute requirements$/i.test(line)) {
        noAttrReqs = true;
        reqAugmented = true;
      } else {
        const am = line.match(/^(\(?\d+(?:-\d+)?\)?)% (reduced|increased) attribute requirements$/i);
        if (am) {
          const r = parseRollRange(am[1]);
          const pct = (r.min + r.max) / 2;
          reqAttrMult += (am[2].toLowerCase() === "reduced" ? -pct : pct) / 100;
          reqAugmented = true;
        }
      }
    }
    if (noAttrReqs) {
      reqStr = 0;
      reqDex = 0;
      reqInt = 0;
    } else if (reqAttrMult !== 1) {
      const mult = Math.max(0, reqAttrMult);
      reqStr = Math.round(reqStr * mult);
      reqDex = Math.round(reqDex * mult);
      reqInt = Math.round(reqInt * mult);
    }

    const isArmourBase = !!(
      ARMOUR_ITEM_CLASSES.has(itemClass) ||
      (baseData &&
        (baseData.armour ||
          baseData.evasion ||
          baseData.energyShield ||
          baseData.block ||
          baseData.ward))
    );
    const isWeaponBase = !!(
      baseData &&
      baseData.physMin != null &&
      baseData.physMax != null &&
      baseData.aps != null
    );
    const hasBaseSpirit = !!(baseData && baseData.spirit > 0);
    const canHaveLocalBlock = isArmourBase || itemClass === "Quarterstaff";

    const addRange = (acc, r, sign = 1) => {
      if (sign >= 0) {
        acc.min += r.min;
        acc.max += r.max;
      } else {
        acc.min -= r.max;
        acc.max -= r.min;
      }
    };

    const statRows = [];
    let armour = null;
    let evasion = null;
    let energyShield = null;
    let block = null;
    let ward = null;
    let spirit = null;
    let weapon = null;

    // 1. Local Defence / Block / Spirit computation
    if (isArmourBase || canHaveLocalBlock || hasBaseSpirit) {
      const defHits = dedupeLocalModLines(cleanMods, (line) => {
        const s = line.trim();
        let m;
        if (isArmourBase) {
          if ((m = s.match(/^\+(\(?\d+(?:-\d+)?\)?) to armour$/i)))
            return { kind: "flatArmour", r: parseRollRange(m[1]), templateKey: "flatArmour" };
          if ((m = s.match(/^\+(\(?\d+(?:-\d+)?\)?) to evasion rating$/i)))
            return { kind: "flatEvasion", r: parseRollRange(m[1]), templateKey: "flatEvasion" };
          if ((m = s.match(/^\+(\(?\d+(?:-\d+)?\)?) to maximum energy shield$/i)))
            return { kind: "flatEs", r: parseRollRange(m[1]), templateKey: "flatEs" };
          if ((m = s.match(/^\+(\(?\d+(?:-\d+)?\)?) to armour and evasion rating$/i)))
            return { kind: "flatArmEva", r: parseRollRange(m[1]), templateKey: "flatArmEva" };
          if ((m = s.match(/^\+(\(?\d+(?:-\d+)?\)?) to armour and maximum energy shield$/i)))
            return { kind: "flatArmEs", r: parseRollRange(m[1]), templateKey: "flatArmEs" };
          if ((m = s.match(/^\+(\(?\d+(?:-\d+)?\)?) to evasion rating and maximum energy shield$/i)))
            return { kind: "flatEvaEs", r: parseRollRange(m[1]), templateKey: "flatEvaEs" };
          if ((m = s.match(/^(\(?\d+(?:-\d+)?\)?)% (increased|reduced) armour$/i)))
            return {
              kind: "incArmour",
              r: parseRollRange(m[1]),
              sign: m[2].toLowerCase() === "reduced" ? -1 : 1,
              templateKey: `incArmour:${m[2].toLowerCase()}`,
            };
          if ((m = s.match(/^(\(?\d+(?:-\d+)?\)?)% (increased|reduced) evasion rating$/i)))
            return {
              kind: "incEvasion",
              r: parseRollRange(m[1]),
              sign: m[2].toLowerCase() === "reduced" ? -1 : 1,
              templateKey: `incEvasion:${m[2].toLowerCase()}`,
            };
          if ((m = s.match(/^(\(?\d+(?:-\d+)?\)?)% (increased|reduced) energy shield$/i)))
            return {
              kind: "incEs",
              r: parseRollRange(m[1]),
              sign: m[2].toLowerCase() === "reduced" ? -1 : 1,
              templateKey: `incEs:${m[2].toLowerCase()}`,
            };
          if (
            (m = s.match(
              /^(\(?\d+(?:-\d+)?\)?)% (increased|reduced) (armour and evasion|armour and energy shield|evasion and energy shield|armour, evasion and energy shield)$/i,
            ))
          ) {
            const combo = m[3].toLowerCase();
            return {
              kind: "incCombo",
              combo,
              r: parseRollRange(m[1]),
              sign: m[2].toLowerCase() === "reduced" ? -1 : 1,
              templateKey: `incCombo:${m[2].toLowerCase()}:${combo}`,
            };
          }
        }
        if (canHaveLocalBlock) {
          if ((m = s.match(/^\+(\(?\d+(?:\.\d+)?(?:-\d+(?:\.\d+)?)?\)?)% to block chance$/i)))
            return { kind: "flatBlock", r: parseRollRange(m[1]), templateKey: "flatBlock" };
          if ((m = s.match(/^(\(?\d+(?:-\d+)?\)?)% (increased|reduced) block chance$/i)))
            return {
              kind: "incBlock",
              r: parseRollRange(m[1]),
              sign: m[2].toLowerCase() === "reduced" ? -1 : 1,
              templateKey: `incBlock:${m[2].toLowerCase()}`,
            };
        }
        if (hasBaseSpirit) {
          if ((m = s.match(/^\+(\(?\d+(?:-\d+)?\)?) to spirit$/i)))
            return { kind: "flatSpirit", r: parseRollRange(m[1]), templateKey: "flatSpirit" };
          if ((m = s.match(/^(\(?\d+(?:-\d+)?\)?)% (increased|reduced) spirit$/i)))
            return {
              kind: "incSpirit",
              r: parseRollRange(m[1]),
              sign: m[2].toLowerCase() === "reduced" ? -1 : 1,
              templateKey: `incSpirit:${m[2].toLowerCase()}`,
            };
        }
        return null;
      });

      const flatArm = { min: 0, max: 0 };
      const flatEva = { min: 0, max: 0 };
      const flatEs = { min: 0, max: 0 };
      const flatBlk = { min: 0, max: 0 };
      const flatSp = { min: 0, max: 0 };
      const incArm = { min: 0, max: 0 };
      const incEva = { min: 0, max: 0 };
      const incEs = { min: 0, max: 0 };
      const incBlk = { min: 0, max: 0 };
      const incSp = { min: 0, max: 0 };

      for (const h of defHits) {
        if (h.kind === "flatArmour") addRange(flatArm, h.r);
        else if (h.kind === "flatEvasion") addRange(flatEva, h.r);
        else if (h.kind === "flatEs") addRange(flatEs, h.r);
        else if (h.kind === "flatArmEva") {
          addRange(flatArm, h.r);
          addRange(flatEva, h.r);
        } else if (h.kind === "flatArmEs") {
          addRange(flatArm, h.r);
          addRange(flatEs, h.r);
        } else if (h.kind === "flatEvaEs") {
          addRange(flatEva, h.r);
          addRange(flatEs, h.r);
        } else if (h.kind === "flatBlock") addRange(flatBlk, h.r);
        else if (h.kind === "flatSpirit") addRange(flatSp, h.r);
        else if (h.kind === "incArmour") addRange(incArm, h.r, h.sign);
        else if (h.kind === "incEvasion") addRange(incEva, h.r, h.sign);
        else if (h.kind === "incEs") addRange(incEs, h.r, h.sign);
        else if (h.kind === "incBlock") addRange(incBlk, h.r, h.sign);
        else if (h.kind === "incSpirit") addRange(incSp, h.r, h.sign);
        else if (h.kind === "incCombo") {
          if (h.combo.includes("armour")) addRange(incArm, h.r, h.sign);
          if (h.combo.includes("evasion")) addRange(incEva, h.r, h.sign);
          if (h.combo.includes("energy shield")) addRange(incEs, h.r, h.sign);
        }
      }

      const calcDef = (baseVal, flat, inc) => {
        const b = Number(baseVal) || 0;
        if (b + flat.max <= 0) return null;
        const augmented = flat.min !== 0 || flat.max !== 0 || inc.min !== 0 || inc.max !== 0;
        const min = Math.max(0, Math.round((b + flat.min) * Math.max(0, 1 + inc.min / 100)));
        const max = Math.max(0, Math.round((b + flat.max) * Math.max(0, 1 + inc.max / 100)));
        return {
          base: b,
          min: Math.min(min, max),
          max: Math.max(min, max),
          avg: Math.round((min + max) / 2),
          augmented,
        };
      };

      if (canHaveLocalBlock) {
        block = calcDef(baseData?.block || 0, flatBlk, incBlk);
        if (block && block.max > 0) {
          statRows.push({
            label: "Block Chance",
            value: fmtStatRange(block.min, block.max, 0) + "%",
            augmented: block.augmented,
          });
        }
      }
      if (isArmourBase) {
        armour = calcDef(baseData?.armour || 0, flatArm, incArm);
        evasion = calcDef(baseData?.evasion || 0, flatEva, incEva);
        energyShield = calcDef(baseData?.energyShield || 0, flatEs, incEs);
        if (baseData?.ward) {
          ward = {
            base: baseData.ward,
            min: baseData.ward,
            max: baseData.ward,
            avg: baseData.ward,
            augmented: false,
          };
        }
        if (armour && armour.max > 0) {
          statRows.push({
            label: "Armour",
            value: fmtStatRange(armour.min, armour.max, 0),
            augmented: armour.augmented,
          });
        }
        if (evasion && evasion.max > 0) {
          statRows.push({
            label: "Evasion Rating",
            value: fmtStatRange(evasion.min, evasion.max, 0),
            augmented: evasion.augmented,
          });
        }
        if (energyShield && energyShield.max > 0) {
          statRows.push({
            label: "Energy Shield",
            value: fmtStatRange(energyShield.min, energyShield.max, 0),
            augmented: energyShield.augmented,
          });
        }
        if (ward && ward.max > 0) {
          statRows.push({
            label: "Ward",
            value: fmtStatRange(ward.min, ward.max, 0),
            augmented: false,
          });
        }
      }
      if (hasBaseSpirit) {
        spirit = calcDef(baseData.spirit, flatSp, incSp);
        if (spirit) {
          statRows.push({
            label: "Spirit",
            value: fmtStatRange(spirit.min, spirit.max, 0),
            augmented: spirit.augmented,
          });
        }
      }
    }

    // 2. Local Weapon Stats & DPS computation
    if (isWeaponBase) {
      const wepHits = dedupeLocalModLines(cleanMods, (line) => {
        const s = line.trim();
        let m;
        if ((m = s.match(/^(\(?[\d.]+(?:-[\d.]+)?\)?)% (increased|reduced) physical damage$/i))) {
          return {
            kind: "incPhys",
            r: parseRollRange(m[1]),
            sign: m[2].toLowerCase() === "reduced" ? -1 : 1,
            templateKey: `incPhys:${m[2].toLowerCase()}`,
          };
        }
        if ((m = s.match(/^(\(?[\d.]+(?:-[\d.]+)?\)?)% (increased|reduced) attack speed$/i))) {
          return {
            kind: "incAps",
            r: parseRollRange(m[1]),
            sign: m[2].toLowerCase() === "reduced" ? -1 : 1,
            templateKey: `incAps:${m[2].toLowerCase()}`,
          };
        }
        if ((m = s.match(/^\+(\(?[\d.]+(?:-[\d.]+)?\)?)% to critical hit chance$/i))) {
          return {
            kind: "flatCrit",
            r: parseRollRange(m[1]),
            templateKey: "flatCrit",
          };
        }
        if ((m = s.match(/^(\(?[\d.]+(?:-[\d.]+)?\)?)% (increased|reduced) critical hit chance$/i))) {
          return {
            kind: "incCrit",
            r: parseRollRange(m[1]),
            sign: m[2].toLowerCase() === "reduced" ? -1 : 1,
            templateKey: `incCrit:${m[2].toLowerCase()}`,
          };
        }
        if (
          (m = s.match(
            /^adds (\(?[\d.]+(?:-[\d.]+)?\)?) to (\(?[\d.]+(?:-[\d.]+)?\)?) (physical|fire|cold|lightning|chaos) damage$/i,
          ))
        ) {
          const dt = m[3].toLowerCase();
          return {
            kind: "flatDmg",
            dt,
            minR: parseRollRange(m[1]),
            maxR: parseRollRange(m[2]),
            templateKey: `flatDmg:${dt}`,
          };
        }
        return null;
      });

      const incPhys = { min: 0, max: 0 };
      const incAps = { min: 0, max: 0 };
      const incCrit = { min: 0, max: 0 };
      const flatCrit = { min: 0, max: 0 };
      const flatDmg = {
        physical: { lowMin: 0, highMin: 0, lowMax: 0, highMax: 0, augmented: false },
        fire: {
          lowMin: baseData.fireMin || 0,
          highMin: baseData.fireMin || 0,
          lowMax: baseData.fireMax || 0,
          highMax: baseData.fireMax || 0,
          augmented: false,
        },
        cold: {
          lowMin: baseData.coldMin || 0,
          highMin: baseData.coldMin || 0,
          lowMax: baseData.coldMax || 0,
          highMax: baseData.coldMax || 0,
          augmented: false,
        },
        lightning: {
          lowMin: baseData.lightningMin || 0,
          highMin: baseData.lightningMin || 0,
          lowMax: baseData.lightningMax || 0,
          highMax: baseData.lightningMax || 0,
          augmented: false,
        },
        chaos: {
          lowMin: baseData.chaosMin || 0,
          highMin: baseData.chaosMin || 0,
          lowMax: baseData.chaosMax || 0,
          highMax: baseData.chaosMax || 0,
          augmented: false,
        },
      };

      for (const h of wepHits) {
        if (h.kind === "incPhys") addRange(incPhys, h.r, h.sign);
        else if (h.kind === "incAps") addRange(incAps, h.r, h.sign);
        else if (h.kind === "incCrit") addRange(incCrit, h.r, h.sign);
        else if (h.kind === "flatCrit") addRange(flatCrit, h.r);
        else if (h.kind === "flatDmg") {
          flatDmg[h.dt].lowMin += h.minR.min;
          flatDmg[h.dt].highMin += h.minR.max;
          flatDmg[h.dt].lowMax += h.maxR.min;
          flatDmg[h.dt].highMax += h.maxR.max;
          flatDmg[h.dt].augmented = true;
        }
      }

      const physAug =
        flatDmg.physical.augmented || incPhys.min !== 0 || incPhys.max !== 0;
      const phys = {
        lowMin: Math.round((baseData.physMin + flatDmg.physical.lowMin) * Math.max(0.1, 1 + incPhys.min / 100)),
        lowMax: Math.round((baseData.physMax + flatDmg.physical.lowMax) * Math.max(0.1, 1 + incPhys.min / 100)),
        highMin: Math.round((baseData.physMin + flatDmg.physical.highMin) * Math.max(0.1, 1 + incPhys.max / 100)),
        highMax: Math.round((baseData.physMax + flatDmg.physical.highMax) * Math.max(0.1, 1 + incPhys.max / 100)),
        augmented: physAug,
      };

      const apsAug = incAps.min !== 0 || incAps.max !== 0;
      const aps = {
        base: baseData.aps,
        min: +Math.max(0.2, baseData.aps * (1 + incAps.min / 100)).toFixed(2),
        max: +Math.max(0.2, baseData.aps * (1 + incAps.max / 100)).toFixed(2),
        augmented: apsAug,
      };

      const baseCrit = baseData.crit || 5;
      const critAug =
        flatCrit.min !== 0 || flatCrit.max !== 0 || incCrit.min !== 0 || incCrit.max !== 0;
      const crit = {
        base: baseCrit,
        min: +Math.max(0, (baseCrit + flatCrit.min) * (1 + incCrit.min / 100)).toFixed(2),
        max: +Math.max(0, (baseCrit + flatCrit.max) * (1 + incCrit.max / 100)).toFixed(2),
        augmented: critAug,
      };

      const sumAvgLow =
        (phys.lowMin + phys.lowMax) / 2 +
        (["fire", "cold", "lightning", "chaos"].reduce(
          (a, dt) => a + (flatDmg[dt].lowMin + flatDmg[dt].lowMax) / 2,
          0,
        ));
      const sumAvgHigh =
        (phys.highMin + phys.highMax) / 2 +
        (["fire", "cold", "lightning", "chaos"].reduce(
          (a, dt) => a + (flatDmg[dt].highMin + flatDmg[dt].highMax) / 2,
          0,
        ));

      const dpsMin = Math.round(sumAvgLow * aps.min);
      const dpsMax = Math.round(sumAvgHigh * aps.max);
      const pdpsMin = Math.round(((phys.lowMin + phys.lowMax) / 2) * aps.min);
      const pdpsMax = Math.round(((phys.highMin + phys.highMax) / 2) * aps.max);
      const edpsMin = Math.round(
        (["fire", "cold", "lightning"].reduce(
          (a, dt) => a + (flatDmg[dt].lowMin + flatDmg[dt].lowMax) / 2,
          0,
        )) * aps.min,
      );
      const edpsMax = Math.round(
        (["fire", "cold", "lightning"].reduce(
          (a, dt) => a + (flatDmg[dt].highMin + flatDmg[dt].highMax) / 2,
          0,
        )) * aps.max,
      );

      weapon = {
        phys,
        fire: flatDmg.fire,
        cold: flatDmg.cold,
        lightning: flatDmg.lightning,
        chaos: flatDmg.chaos,
        aps,
        crit,
        dps: {
          min: Math.min(dpsMin, dpsMax),
          max: Math.max(dpsMin, dpsMax),
          avg: Math.round((dpsMin + dpsMax) / 2),
        },
        pdps: { min: Math.min(pdpsMin, pdpsMax), max: Math.max(pdpsMin, pdpsMax) },
        edps: { min: Math.min(edpsMin, edpsMax), max: Math.max(edpsMin, edpsMax) },
      };

      if (phys.highMax > 0) {
        statRows.push({
          label: "Physical Damage",
          value: fmtDmgRange(phys.lowMin, phys.highMin, phys.lowMax, phys.highMax),
          augmented: phys.augmented,
        });
      }

      const eleParts = [];
      const eleHtmlParts = [];
      for (const dt of ["fire", "cold", "lightning"]) {
        const d = flatDmg[dt];
        if (d.highMax > 0) {
          const txt = fmtDmgRange(d.lowMin, d.highMin, d.lowMax, d.highMax);
          eleParts.push(txt);
          eleHtmlParts.push(`<span class="dmg-${dt}">${txt}</span>`);
        }
      }
      if (eleParts.length) {
        statRows.push({
          label: "Elemental Damage",
          value: eleParts.join(", "),
          html: eleHtmlParts.join(", "),
          augmented: true,
        });
      }
      if (flatDmg.chaos.highMax > 0) {
        const txt = fmtDmgRange(
          flatDmg.chaos.lowMin,
          flatDmg.chaos.highMin,
          flatDmg.chaos.lowMax,
          flatDmg.chaos.highMax,
        );
        statRows.push({
          label: "Chaos Damage",
          value: txt,
          html: `<span class="dmg-chaos">${txt}</span>`,
          augmented: flatDmg.chaos.augmented,
        });
      }
      statRows.push({
        label: "Critical Hit Chance",
        value: fmtStatRange(crit.min, crit.max, 2) + "%",
        augmented: crit.augmented,
      });
      statRows.push({
        label: "Attacks per Second",
        value: fmtStatRange(aps.min, aps.max, 2),
        augmented: aps.augmented,
      });
      statRows.push({
        label: "Weapon DPS",
        value: fmtStatRange(weapon.dps.min, weapon.dps.max, 0),
        augmented: phys.augmented || aps.augmented || eleParts.length > 0 || flatDmg.chaos.augmented,
        isDps: true,
      });
    }

    const totalDefence =
      (armour?.avg || 0) + (evasion?.avg || 0) + Math.round((energyShield?.avg || 0) * 2.5);
    const powerScore = weapon ? weapon.dps.avg : totalDefence || (spirit?.avg || 0);
    const tierInfo = classifyLevelTier(reqLevel, options.buildLevel);

    return {
      name,
      slot,
      baseName,
      itemClass,
      hasBaseData: !!baseData,
      reqLevel,
      reqStr,
      reqDex,
      reqInt,
      reqAugmented,
      armour,
      evasion,
      energyShield,
      block,
      ward,
      spirit,
      weapon,
      totalDefence,
      powerScore,
      statRows,
      cleanMods,
      ...tierInfo,
    };
  }

  function formatUniqueAsItemText(item, options = {}) {
    const c = computeUniqueStats(item, options);
    const lines = ["Rarity: UNIQUE"];
    if (c.itemClass) lines.push("Item Class: " + c.itemClass);
    lines.push(c.name);
    if (c.baseName) lines.push(c.baseName);
    for (const row of c.statRows) {
      if (row.isDps) continue;
      const midVal = row.value.replace(/\(?(?:\b)?(\d+(?:\.\d+)?)\s*–\s*(\d+(?:\.\d+)?)\)?/g, (_, a, b) => {
        const dec = Math.max(a.split(".")[1]?.length || 0, b.split(".")[1]?.length || 0);
        const mid = (Number(a) + Number(b)) / 2;
        return dec > 0 ? mid.toFixed(dec) : String(Math.round(mid));
      });
      lines.push(row.label + ": " + midVal + (row.augmented ? " (augmented)" : ""));
    }
    const reqParts = [];
    if (c.reqLevel) reqParts.push("Level " + c.reqLevel);
    if (c.reqStr) reqParts.push(c.reqStr + " Str");
    if (c.reqDex) reqParts.push(c.reqDex + " Dex");
    if (c.reqInt) reqParts.push(c.reqInt + " Int");
    if (reqParts.length) lines.push("Requires: " + reqParts.join(", "));
    lines.push("Implicits: 0");
    lines.push(...c.cleanMods);
    return lines.join("\n");
  }

  const LOCAL_WEAPON_MOD_RX =
    /^(?:[+-]?\d+(?:\.\d+)?% (?:increased|reduced) (?:physical damage|attack speed|critical hit chance)|adds \d+(?:\.\d+)? to \d+(?:\.\d+)? (?:physical|fire|cold|lightning|chaos) damage|\+\d+(?:\.\d+)?% to critical hit chance)$/i;

  function resolveMidpointRolls(line) {
    return String(line || "").replace(/\(([\d.]+)-([\d.]+)\)/g, (_, a, b) =>
      String(+((Number(a) + Number(b)) / 2).toFixed(2)),
    );
  }

  function isLocalWeaponModLine(line) {
    const clean = resolveMidpointRolls(line).trim().toLowerCase();
    return LOCAL_WEAPON_MOD_RX.test(clean);
  }

  function parseWeaponStats(rawText) {
    if (!rawText || !String(rawText).trim()) return null;
    const rawLines = String(rawText)
      .replace(/\r/g, "")
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l && !/^-{4,}$/.test(l));
    if (!rawLines.length) return null;

    let itemClass = "";
    let name = "";
    let base = "";
    let quality = 0;
    let sawImplicits = false;
    let implicitRem = 0;

    let explicitPhys = null;
    const namedElements = {};
    let explicitEleRanges = [];
    let explicitChaos = null;
    let explicitAps = null;
    let explicitCrit = null;

    let localIncPhys = 0;
    let localIncAps = 0;
    let localIncCrit = 0;
    let localFlatCrit = 0;
    const localFlat = {
      physical: { min: 0, max: 0 },
      fire: { min: 0, max: 0 },
      cold: { min: 0, max: 0 },
      lightning: { min: 0, max: 0 },
      chaos: { min: 0, max: 0 },
    };

    const LOOKS_LIKE_MOD_RX =
      /^(?:[+-]?\d|\([\d.]+-[\d.]+\)|adds |gain |grants |trigger |supported |allocates |cannot |attacks |spells |minions |you |enemies |your |when |while |if |every |socketed |has |requires )/i;

    for (const raw of rawLines) {
      let m;
      if (/^Rarity:\s*\w+/i.test(raw)) {
        continue;
      }
      if ((m = raw.match(/^Item Class:\s*(.+)/i))) {
        itemClass = m[1].trim();
        continue;
      }
      if ((m = raw.match(/^Quality:\s*\+?(\d+(?:\.\d+)?)%?/i))) {
        quality = Number(m[1]) || 0;
        continue;
      }
      if ((m = raw.match(/^Implicits:\s*(\d+)/i))) {
        sawImplicits = true;
        implicitRem = Number(m[1]) || 0;
        continue;
      }
      if ((m = raw.match(/^Physical Damage:\s*(\d+(?:\.\d+)?)\s*[-–]\s*(\d+(?:\.\d+)?)/i))) {
        explicitPhys = { min: Number(m[1]), max: Number(m[2]) };
        continue;
      }
      if ((m = raw.match(/^(Fire|Cold|Lightning) Damage:\s*(\d+(?:\.\d+)?)\s*[-–]\s*(\d+(?:\.\d+)?)/i))) {
        namedElements[m[1].toLowerCase()] = { min: Number(m[2]), max: Number(m[3]) };
        continue;
      }
      if ((m = raw.match(/^Elemental Damage:\s*(.+)$/i))) {
        const matches = [...m[1].matchAll(/(\d+(?:\.\d+)?)\s*[-–]\s*(\d+(?:\.\d+)?)/g)];
        explicitEleRanges = matches.map((x) => ({ min: Number(x[1]), max: Number(x[2]) }));
        continue;
      }
      if ((m = raw.match(/^Chaos Damage:\s*(\d+(?:\.\d+)?)\s*[-–]\s*(\d+(?:\.\d+)?)/i))) {
        explicitChaos = { min: Number(m[1]), max: Number(m[2]) };
        continue;
      }
      if ((m = raw.match(/^Attacks per Second:\s*(\d+(?:\.\d+)?)/i))) {
        explicitAps = Number(m[1]);
        continue;
      }
      if ((m = raw.match(/^Critical Hit Chance:\s*(\d+(?:\.\d+)?)%/i))) {
        explicitCrit = Number(m[1]);
        continue;
      }
      if (SKIP_GEAR_LINE_RX.test(raw) && !/^\{/.test(raw)) continue;

      const resolvedList = normLines(raw);
      const resolved = resolveMidpointRolls(resolvedList[0] || "")
        .replace(/\s*\((?:implicit|enchant|rune|crafted|fractured|desecrated)\)$/i, "")
        .trim();
      if (!resolved) continue;

      const hasBrace = /\{[^}]*\}/.test(raw);
      if (!sawImplicits && !hasBrace && !LOOKS_LIKE_MOD_RX.test(resolved)) {
        if (!name) {
          name = resolved;
          continue;
        }
        if (!base) {
          base = resolved;
          continue;
        }
      }
      if (implicitRem > 0) implicitRem--;

      const s = resolved.toLowerCase();
      if ((m = s.match(/^([+-]?\d+(?:\.\d+)?)% (increased|reduced) physical damage$/))) {
        localIncPhys += (m[2] === "reduced" ? -1 : 1) * Number(m[1]);
      } else if ((m = s.match(/^([+-]?\d+(?:\.\d+)?)% (increased|reduced) attack speed$/))) {
        localIncAps += (m[2] === "reduced" ? -1 : 1) * Number(m[1]);
      } else if ((m = s.match(/^adds (\d+(?:\.\d+)?) to (\d+(?:\.\d+)?) (physical|fire|cold|lightning|chaos) damage$/))) {
        localFlat[m[3]].min += Number(m[1]);
        localFlat[m[3]].max += Number(m[2]);
      } else if ((m = s.match(/^\+(\d+(?:\.\d+)?)% to critical hit chance$/))) {
        localFlatCrit += Number(m[1]);
      } else if ((m = s.match(/^([+-]?\d+(?:\.\d+)?)% (increased|reduced) critical hit chance$/))) {
        localIncCrit += (m[2] === "reduced" ? -1 : 1) * Number(m[1]);
      }
    }

    const headerHay = `${itemClass} ${base} ${name}`.toLowerCase();
    if (NON_WEAPON_OFFHAND_RX.test(headerHay) && !explicitPhys && !explicitAps) {
      return null;
    }

    let arch = null;
    const baseEntry = lookupBase(base) || lookupBase(name);
    if (baseEntry && baseEntry.physMin != null && baseEntry.aps != null) {
      arch = {
        min: baseEntry.physMin,
        max: baseEntry.physMax,
        aps: baseEntry.aps,
        crit: baseEntry.crit || 5.0,
        kind: String(baseEntry.itemClass || "weapon").toLowerCase(),
        fireMin: baseEntry.fireMin || 0,
        fireMax: baseEntry.fireMax || 0,
        coldMin: baseEntry.coldMin || 0,
        coldMax: baseEntry.coldMax || 0,
        lightningMin: baseEntry.lightningMin || 0,
        lightningMax: baseEntry.lightningMax || 0,
        chaosMin: baseEntry.chaosMin || 0,
        chaosMax: baseEntry.chaosMax || 0,
      };
    }
    if (!arch) {
      for (const [key, spec] of WEAPON_SPECIFIC_BASES) {
        if (headerHay.includes(key)) {
          arch = spec;
          break;
        }
      }
    }
    if (!arch) {
      // The base/class takes precedence over a rare item's display name.
      for (const header of [itemClass, base, name]) {
        arch = WEAPON_CLASS_BASES.find(([rx]) => rx.test(header))?.[1];
        if (arch) break;
      }
    }

    const hasExplicitStats = !!(explicitPhys || explicitEleRanges.length || Object.keys(namedElements).length || explicitChaos || explicitAps);
    const isRealWeapon = hasExplicitStats || !!arch;
    if (!isRealWeapon) {
      return null;
    }

    const baseArch = arch || { min: 45, max: 75, aps: 1.3, crit: 5.0, kind: "weapon" };
    const physDamage = explicitPhys
      ? { min: explicitPhys.min, max: explicitPhys.max }
      : {
          min: Math.round(
            (baseArch.min + localFlat.physical.min) *
              Math.max(0.1, 1 + localIncPhys / 100) *
              (1 + quality / 100),
          ),
          max: Math.round(
            (baseArch.max + localFlat.physical.max) *
              Math.max(0.1, 1 + localIncPhys / 100) *
              (1 + quality / 100),
          ),
        };

    const damage = {
      physical: physDamage,
      fire: {
        min: (baseArch.fireMin || 0) + localFlat.fire.min,
        max: (baseArch.fireMax || 0) + localFlat.fire.max,
      },
      cold: {
        min: (baseArch.coldMin || 0) + localFlat.cold.min,
        max: (baseArch.coldMax || 0) + localFlat.cold.max,
      },
      lightning: {
        min: (baseArch.lightningMin || 0) + localFlat.lightning.min,
        max: (baseArch.lightningMax || 0) + localFlat.lightning.max,
      },
      chaos: explicitChaos
        ? { ...explicitChaos }
        : {
            min: (baseArch.chaosMin || 0) + localFlat.chaos.min,
            max: (baseArch.chaosMax || 0) + localFlat.chaos.max,
          },
    };

    // Named tooltip headers already include local modifiers. Unlabelled
    // Elemental Damage ranges retain the existing fire/cold/lightning order.
    Object.assign(damage, namedElements);
    if (explicitEleRanges.length) {
      const eleFlatSum =
        localFlat.fire.max + localFlat.cold.max + localFlat.lightning.max;
      if (eleFlatSum <= 0 && !Object.keys(namedElements).length) {
        const eleTypes = ["fire", "cold", "lightning"];
        explicitEleRanges.forEach((rng, idx) => {
          const dt = eleTypes[idx % 3];
          damage[dt] = rng;
        });
      }
    }

    const aps = +(
      explicitAps != null
        ? explicitAps
        : Math.max(0.4, baseArch.aps * (1 + localIncAps / 100))
    ).toFixed(2);

    const critChance = +(
      explicitCrit != null
        ? explicitCrit
        : Math.max(1, (baseArch.crit + localFlatCrit) * (1 + localIncCrit / 100))
    ).toFixed(2);

    const totalMin = Math.round(
      DAMAGE_TYPES.reduce((a, dt) => a + (damage[dt].min || 0), 0),
    );
    const totalMax = Math.round(
      DAMAGE_TYPES.reduce((a, dt) => a + (damage[dt].max || 0), 0),
    );
    const labelName = name || base || itemClass || "Equipped Weapon";
    return {
      isRealWeapon: true,
      name: labelName,
      base: base || itemClass || "",
      kind: baseArch.kind,
      reloadTime: baseEntry?.reloadTime,
      hands: /^two hand |2h$|^(?:bow|crossbow|quarterstaff|staff|talisman)$/.test(baseArch.kind) ? 2
        : /^one hand |1h$|^(?:mace|axe|sword|dagger|claw|spear|flail|wand|sceptre)$/.test(baseArch.kind) ? 1 : 0,
      isCaster: !!baseArch.isCaster,
      hasExplicitStats,
      damage,
      totalMin,
      totalMax,
      avgDamage: +((totalMin + totalMax) / 2).toFixed(1),
      aps,
      critChance,
      quality,
      label: `${labelName} (${totalMin}–${totalMax}, ${aps} APS)`,
    };
  }

  // CalcSetup.lua permits a second item beside a two-handed martial
  // sword, axe or mace only with Giant's Blood. Keep the requested gear.
  function hasGiantsBlood(build,set) {
    return !!(build?.ids?.includes(32349) || build?.[set==="III" ? "set3" : set==="II" ? "set2" : "set1"]?.includes(32349));
  }

  function hasInstrumentsOfPower(build,set) {
    return build?.ids?.includes(20701) || build?.[set==="III"?"set3":set==="II"?"set2":"set1"]?.includes(20701);
  }

  // Only the base line identifies a Focus. A rare name and the rest of
  // the tooltip can independently contain the word "Focus".
  function isFocus(raw) {
    if (!raw) return false;
    const lines=String(raw).trim().split(/\r?\n/,4);
    const first=/^Item Class:/i.test(lines[0]) ? 1 : 0;
    const rarity=lines[first]?.match(/^Rarity:\s*(\w+)/i)?.[1];
    const base=lines[first+(!rarity?0:/^(rare|unique)$/i.test(rarity)?2:1)]?.trim();
    const type=lookupBase(base)?.itemClass;
    return type ? type==="Focus" : /\bfocus\b/i.test(base) && !/\b(?:shield|quiver|buckler|targe)\b/i.test(base);
  }

  // Data/Misc.lua hollowPalmAddedPhys by effective gem level (1..40).
  const palmDamage=[[11,17],[18,27],[27,41],[37,55],[47,70],[57,86],[67,100],[78,117],[88,132],[99,148],
    [109,164],[114,171],[118,177],[128,192],[138,207],[146,219],[155,233],[164,245],[172,258],[180,270],
    [187,281],[194,291],[200,300],[207,310],[213,320],[219,329],[226,339],[232,348],[239,358],[245,367],
    [251,377],[258,387],[264,396],[270,405],[276,415],[283,424],[289,434],[295,443],[302,452],[308,462]];

  function equipmentRules(build, set, mech) {
    const giant = mech?.giantsBlood ?? hasGiantsBlood(build,set);
    const archery = mech?.arcaneArchery ?? (build?.ids?.includes(55208) ||
      build?.[set==="III" ? "set3" : set==="II" ? "set2" : "set1"]?.includes(55208));
    return (hasFeral(build) ? 32 : 0) | (giant ? 1 : 0) | (archery ? 2 : 0) | (mech?.stonefist ? 4 : 0) |
      ((mech?.staffFocus || hasInstrumentsOfPower(build,set)) ? 8 : 0) |
      (build?.ids?.includes(61942) || build?.[set==="III"?"set3":set==="II"?"set2":"set1"]?.includes(61942) ? 16 : 0);
  }

  function requiresGiantsBlood(weapon) {
    return weapon?.hands===2 && ["axe","sword","mace"].includes(weaponFamily(weapon.kind));
  }

  function getEquippedWeapon(build, set = "I", opts = {}) {
    const effSet =
      set === "II" && opts?.allowLockedWeaponFallback && !hasWeaponSet2Gear(build)
        ? "I"
        : set;
    let mainRaw = build?.gear?.["Weapon " + effSet];
    let offRaw = build?.gear?.["Offhand " + effSet];
    if (!mainRaw || !offRaw) {
      for (const [rawSlot, rawText] of Object.entries(build?.gear || {})) {
        if (!rawText || !String(rawText).trim()) continue;
        const canon = evalCanonicalGearSlot(rawSlot);
        if (!mainRaw && canon === "Weapon " + effSet) mainRaw = rawText;
        if (!offRaw && canon === "Offhand " + effSet) offRaw = rawText;
      }
    }
    const rules = equipmentRules(build,set,opts.agg?.mechanics);
    const main = parseWeaponStats(mainRaw);
    const off = parseWeaponStats(offRaw);
    const offHeader = String(offRaw || "").split(/\r?\n/, 4).join(" ");
    const bowPair = main?.kind === "bow" &&
      ((!off && /\bquivers?\b/i.test(offHeader)) || ((rules & 2) && off?.kind === "wand"));
    const permitsSecond = weapon => (rules & 1) && requiresGiantsBlood(weapon);
    const staffFocus=(rules&8) && main?.kind==="staff" && isFocus(offRaw);
    const wilds=(rules&16) && main?.kind==="talisman" && off?.kind==="sceptre" && !/rarity: (unique|relic)/i.test(offRaw);
    const dualWield = main && off && !main.isCaster && !off.isCaster;
    const feralDual = (rules & 32) && dualWield && !bowPair && !wilds;
    const blocked = feralDual || (/\bquivers?\b/i.test(offHeader) && !bowPair) || (main?.hands === 2 && offRaw && !bowPair && !staffFocus && !wilds && !permitsSecond(main)) ||
      (off?.hands === 2 && !permitsSecond(off));
    if (blocked) {
      const reason = feralDual ? " cannot use this offhand. Feral prevents dual wielding." : requiresGiantsBlood(main) || requiresGiantsBlood(off)
        ? " requires Giant’s Blood to equip this two-handed weapon combination."
        : " cannot equip this offhand with a two-handed weapon.";
      return {...(main || getEquippedWeapon({...build,gear:{}},set)),equipmentRules:rules,
        mainHand:main,hasShield:false,weaponIssue:{
          code:"incompatible_weapon",slot:"Offhand "+effSet,set,reason:"Set "+set+reason}};
    }
    if (dualWield) {
      // No synthetic damage or crit roll. The summary carries the main
      // weapon and the unmodified alternating cadence for utility previews.
      return { ...main, equipmentRules:rules, dualWield:true, mainHand:main, offHand:off,
        hands:main.hands === off.hands ? main.hands : null,
        kind:main.kind === off.kind ? main.kind : "dual",
        aps:2 / (1/main.aps + 1/off.aps),
        name:main.name+" + "+off.name, label:main.label+" + "+off.label };
    }
    const armour = offRaw && !off ? parseArmourStats(offRaw) : null;
    const hasShield = !!(armour?.block || /\b(?:shields?|bucklers?|targes?)\b/i.test(armour?.itemClass || offHeader));
    const hasBuckler = armour?.itemClass === "Buckler";
    if (main) return { ...main, equipmentRules:rules, mainHand:main, hasShield, hasBuckler };
    if (off) return { ...off, equipmentRules:rules, offHand:off, hasShield };

    // Modules/Data.lua unarmedWeaponData. Keep the planner reference
    // for empty builds without an unarmed attack.
    const punch=build?.skills?.some((g,i)=>/^(Punch|Unarmed Strike)$/i.test(g?.[0]) && build.skillDetails?.[i]?.enabled!==false);
    if (punch) {
      const max=build.cls==="Warrior" ? 8 : /^(Duelist|Mercenary|Druid)$/.test(build.cls) ? 6 : 5;
      const damage=Object.fromEntries(DAMAGE_TYPES.map(t=>[t,{min:0,max:0}]));
      damage.physical={min:2,max};
      return {equipmentRules:rules,isRealWeapon:false,kind:"unarmed",name:"Unarmed",label:"Unarmed",
        hasShield,hasBuckler,damage,totalMin:2,totalMax:max,avgDamage:(2+max)/2,aps:1.65,critChance:5};
    }

    // Clean PoE 2 reference weapon when no weapon is equipped
    const lvl = Number(build?.level) || 68;
    const lvlScale = Math.max(0.35, Math.min(1.4, 0.35 + (lvl / 68) * 0.65));
    const min = Math.round(130 * lvlScale);
    const max = Math.round(210 * lvlScale);
    return {
      equipmentRules:rules, isRealWeapon: false,
      hasShield, hasBuckler,
      name: "Reference weapon",
      damage: {
        physical: { min, max },
        fire: { min: 0, max: 0 },
        cold: { min: 0, max: 0 },
        lightning: { min: 0, max: 0 },
        chaos: { min: 0, max: 0 },
      },
      totalMin: min,
      totalMax: max,
      avgDamage: +((min + max) / 2).toFixed(1),
      aps: 1.3,
      critChance: 7.0,
      label: `Reference weapon (no Weapon ${set} equipped)`,
    };
  }

  function defaultGemLevel(build) {
    const lvl = Number(build?.level);
    if (lvl > 0) return Math.min(20, Math.max(1, Math.round(lvl / 4)));
    return 18;
  }

  // PoB 2 18719539 act_str.lua, Arctic Cyclone levels 1–40.
  const CYCLONE_EFFECTIVENESS = [18, 20, 22, 24, 26, 28, 29, 31, 33, 34, 36, 38, 40, 42, 44, 46, 48, 51, 53, 56, 59, 62, 65, 68, 72, 75, 79, 83, 87, 91, 96, 101, 106, 111, 117, 123, 129, 135, 142, 149];
  // Estimates fill gaps even with curves loaded (including shield bases).
  // For spells, addedEff drives added damage even if fallback effectivenessPct remains.
  const ESTIMATED_ATTACK_SCALING = {
    shred: { eff18: 2.15, speedMult: 1.05 },
    "lunar assault": { eff18: 2.4, speedMult: 0.95 },
    "cross slash": { eff18: 3.1, speedMult: 0.85 },
    rend: { eff18: 2.35, speedMult: 1.0 },
    pounce: { eff18: 2.8, speedMult: 0.8 },
    "rolling slam": { eff18: 3.4, speedMult: 0.7 },
    stampede: { eff18: 3.2, speedMult: 0.75 },
    "ice strike": { eff18: 2.25, speedMult: 1.1 },
    "tempest flurry": { eff18: 1.85, speedMult: 1.3 },
    "lightning arrow": { eff18: 2.1, speedMult: 1.0 },
    "gas arrow": { eff18: 1.95, speedMult: 1.0 },
    "shield wall": { eff18: 1.0, speedMult: 1.0, isShieldAttack: true, shieldBaseAps: 1.0, shieldBaseCrit: 5.0, flatPerArmour: 0.16, baseMin7: 42, baseMax7: 64 },
    "shield charge": { eff18: 1.0, speedMult: 1.0, isShieldAttack: true, shieldBaseAps: 1.0, shieldBaseCrit: 5.0, flatPerArmour: 0.15, baseMin7: 38, baseMax7: 58 },
    "resonating shield": { eff18: 1.0, speedMult: 1.0, isShieldAttack: true, shieldBaseAps: 1.5, shieldBaseCrit: 5.0, flatPerArmour: 0.1, baseMin7: 22, baseMax7: 34 },
  };

  const ESTIMATED_SPELL_SCALING = {
    firebolt: { avg18: 280, castTime: 0.65, crit: 9.0, addedEff: 1.0 },
    spark: { avg18: 260, castTime: 0.65, crit: 9.0, addedEff: 0.85 },
    "ember fusillade": { avg18: 270, castTime: 0.65, crit: 9.0, addedEff: 0.9 },
    arc: { avg18: 390, castTime: 0.75, crit: 10.0, addedEff: 1.15 },
    "ice nova": { avg18: 380, castTime: 0.75, crit: 10.0, addedEff: 1.1 },
    frostbolt: { avg18: 360, castTime: 0.75, crit: 9.0, addedEff: 1.1 },
    comet: { avg18: 720, castTime: 1.15, crit: 10.0, addedEff: 1.6 },
    flameblast: { avg18: 680, castTime: 1.0, crit: 9.0, addedEff: 1.5 },
  };

  function getSkillGemScaling(prof, effectiveLevel, gem = loopData?.getGemCurve(prof.name, "active"), part) {
    if (!gem || gem.gemType !== "active") return estimatedGemScaling(prof, effectiveLevel);
    let byLevel = loopScalingCache.get(gem);
    if (!byLevel) loopScalingCache.set(gem, byLevel = new Map());
    const key = effectiveLevel + ":" + (part || 0);
    if (!byLevel.has(key)) byLevel.set(key, interpolateLoopScaling(gem, effectiveLevel, prof, part));
    return byLevel.get(key);
  }

  function estimatedGemScaling(prof, effectiveLevel) {
    const lvl = Math.max(1, Number(effectiveLevel) || 18);
    const key = String(prof.name || "").toLowerCase();
    const t = prof.tags || {};
    if (key === "arctic cyclone") {
      const effectivenessPct = CYCLONE_EFFECTIVENESS[Math.min(40, Math.round(lvl)) - 1];
      return { kind: "attack", effectivenessPct, effectiveness: effectivenessPct / 100, speedMult: 3.3 };
    }

    if (t.isSpell && !t.isAttack) {
      const base =
        ESTIMATED_SPELL_SCALING[key] ||
        (t.isPayoff || t.isCooldown
          ? { avg18: 520, castTime: 0.95, crit: 10.0, addedEff: 1.35 }
          : t.isRepeatable
            ? { avg18: 290, castTime: 0.68, crit: 9.0, addedEff: 1.0 }
            : { avg18: 340, castTime: 0.75, crit: 9.0, addedEff: 1.0 });
      // PoE 2 spell base damage scales ~11.5% multiplicatively per gem level
      const avg = base.avg18 * Math.pow(1.115, lvl - 18);
      return {
        kind: "spell",
        baseMin: +(avg * 0.82).toFixed(2),
        baseMax: +(avg * 1.18).toFixed(2),
        baseAvg: +avg.toFixed(2),
        baseHitsPerSec: +(1 / base.castTime).toFixed(3),
        baseCrit: base.crit,
        addedEff: base.addedEff,
        effectivenessPct: Math.round(base.addedEff * 100),
      };
    }

    const base =
      ESTIMATED_ATTACK_SCALING[key] ||
      (t.isSlam
        ? { eff18: 3.1, speedMult: 0.75 }
        : t.isStrike
          ? { eff18: 2.25, speedMult: 1.0 }
          : t.isProjectile
            ? { eff18: 2.05, speedMult: 1.0 }
            : { eff18: 2.2, speedMult: 1.0 });
    if (base.isShieldAttack) {
      // PoE 2 Shield Attacks scale base physical damage from Shield Armour + gem level
      const lvlFactor = Math.pow(1.06, lvl - 7);
      return {
        kind: "shieldAttack",
        effectiveness: 1.0,
        effectivenessPct: 100,
        speedMult: base.speedMult,
        baseHitsPerSec: base.shieldBaseAps,
        baseCrit: base.shieldBaseCrit,
        flatPerArmour: +(base.flatPerArmour * lvlFactor).toFixed(4),
        baseMin: +(base.baseMin7 * lvlFactor).toFixed(2),
        baseMax: +(base.baseMax7 * lvlFactor).toFixed(2),
      };
    }
    // PoE 2 attack effectiveness scales ~4.5% multiplicatively per gem level
    const eff = base.eff18 * Math.pow(1.045, lvl - 18);
    return {
      kind: "attack",
      effectiveness: +eff.toFixed(4),
      effectivenessPct: Math.round(eff * 100),
      speedMult: base.speedMult,
    };
  }

  function normLines(text) {
    if (typeof AtlasAnalysis !== "undefined" && AtlasAnalysis.norm) {
      return AtlasAnalysis.norm(text);
    }
    return String(text || "")
      .replace(/\r/g, "")
      .split("\n")
      .map((l) => l.replace(/\{[^}]*\}/g, "").trim())
      .filter(Boolean);
  }

  const EQUIPMENT_UNCONDITIONAL_RX =
    /(?:armour|evasion|energy shield|defences) from equipped (?:body armour|helmet|gloves|boots|shield)|base chance to block from equipped shield/i;

  const UNCONDITIONAL_MECHANIC_RX =
    /^(?:[+-]?\d+(?:\.\d+)?% (?:increased|reduced) (?:effect of fully broken armour|armour break effect|armour break duration|blind effect|blind duration|daze duration|magnitude of daze|daze magnitude|impale magnitude|magnitude of impales inflicted with spells|combo gain|pin buildup|pin duration|exposure effect|electrocute buildup|electrocution duration|bleeding duration|poison duration|ignite duration(?: on enemies)?|shock duration(?: on enemies)?|chill(?: and freeze)? duration(?: on enemies)?|freeze duration(?: on enemies)?|magnitude of bleeding(?: you inflict)?|bleeding magnitude|bleed magnitude|magnitude of poisons?(?: you inflict)?|poison magnitude|magnitude of ignites?(?: you inflict)?|ignite magnitude|flammability magnitude|magnitude of shock(?: you inflict)?|shock magnitude|effect of lightning ailments|magnitude of chill(?: you inflict)?|chill magnitude|chill effect|effect of cold ailments|magnitude of ailments(?: you inflict)?|magnitude of damaging ailments(?: you inflict)?|magnitude of non-damaging ailments(?: you inflict)?|effect of non-damaging ailments(?: you inflict)?|chance to inflict (?:bleeding|ailments|elemental ailments)|chance to (?:poison|bleed|ignite|shock)(?: on hit)?|shock chance|ignite chance|poison chance|bleed chance|duration of (?:damaging ailments|ailments|elemental ailments|ignite, shock and chill)(?: on enemies| you inflict)?|curse magnitudes?|effect of (?:your )?curses|curse duration|area of effect of curses|effect of your mark skills|warcry (?:speed|cooldown recovery rate|duration)|damage with warcries|totem (?:damage|life|duration|placement speed)|thorns damage|crossbow reload speed|bolt speed|damage with (?:crossbows|two handed weapons|one handed weapons|bows|maces|quarterstaves|spears|swords|axes|daggers|claws|flails|wands|staves|sceptres|plant skills|ambushing skills)|attack speed with (?:crossbows|two handed weapons|one handed weapons|bows|maces|quarterstaves|spears|swords|axes|daggers|claws|flails)|critical damage bonus with (?:crossbows|two handed weapons|one handed weapons|bows|maces|quarterstaves|spears|swords|axes|daggers|claws|flails)|stun buildup(?: with (?:maces|projectiles|quarterstaves|melee damage))?|projectile stun buildup|freeze buildup(?: with (?:quarterstaves|bows|maces|melee damage))?|(?:endurance, frenzy and power|power|frenzy|endurance) charge duration|slowing potency of debuffs on you|effect of curses on you|magnitude of (?:ignite|bleeding|poison) on you|effect of (?:chill|shock|non-damaging ailments) on you|(?:shock|freeze|ignite|chill|bleeding|poison) duration on you|armour break taken|stun recovery|freeze threshold|speed of recoup effects|effect of arcane surge on you|projectile speed|flask (?:charges gained|effect duration)|life flask charges gained|(?:life|mana) recovery from flasks|glory generation|parried debuff (?:magnitude|duration)|reservation efficiency of (?:herald|companion|non-minion) skills|armour, evasion and energy shield from equipped shield|movement speed penalty from using skills while moving)|[+-]?\d+(?:\.\d+)?% (?:more|less) (?:impale magnitude|magnitude of (?:bleeding|bleed|poisons?|ignites?|shock|chill|ailments|damaging ailments|non-damaging ailments)(?: you inflict)?|(?:bleeding|bleed|poison|ignite|shock|chill|ailment) magnitude|(?:poison|bleeding|bleed|ignite|shock|chill|freeze|ailment) duration(?: on enemies)?|(?:freeze|electrocute|stun|heavy stun|pin) buildup|flammability magnitude|chance to (?:shock|ignite|poison|inflict bleeding)|armour break)|targets can be affected by \+?\d+ of your poisons at the same time|\+\d+ to maximum (?:number of )?poisons|targets can be affected by an additional poison|(?:hits have |attacks have )?\d+(?:\.\d+)?% chance to (?:poison(?: on hit)?|inflict bleeding(?: on hit)?|bleed(?: on hit)?|ignite|shock)|(?:attacks have |hits have )?\d+(?:\.\d+)?% chance to aggravate bleeding(?: on targets you hit(?: with attacks)?)?|\d+(?:\.\d+)?% chance for bleeding to be aggravated|break armour equal to \d+(?:\.\d+)?% of (?:physical )?(?:hit )?damage(?: dealt)?|break \d+(?:\.\d+)?%? (?:increased|reduced|more|less)? ?armour|(?:all|your|fire|cold|lightning|physical|chaos) damage(?: from (?:hits|attacks|spells))? (?:can (?:inflict )?(?:poison|bleed(?:ing)?|ignite|shock|freeze|chill|electrocute|pin)|contributes? to (?:flammability and )?(?:ignite|flammability|poison|bleed(?:ing)?|electrocute|freeze|chill|shock))|regenerate \d+(?:\.\d+)?%? (?:of (?:your )?maximum )?(?:life|mana|rage) per second|\+\d+ to maximum (?:rage|power charges|frenzy charges|endurance charges)|gain \d+(?:\.\d+)? rage (?:on (?:melee |attack |melee axe )?hit|when hit by an enemy)|(?:bleeding|bleeds?|ignites?|poisons?|damaging ailments?) (?:you inflict )?deals? damage \d+(?:\.\d+)?% (?:faster|slower)|\d+(?:\.\d+)?% faster curse activation|you can apply an additional curse|mark skills have \d+(?:\.\d+)?% increased (?:skill effect duration|use speed|mana cost efficiency)|(?:warcry|spell|fragment) skills have \d+(?:\.\d+)?% increased (?:area of effect|freeze buildup)|(?:minions|companions) (?:deal|have|gain) .+|increases and reductions to companion damage also apply to you|meta skills gain \d+(?:\.\d+)?% increased energy|add \d+(?:\.\d+)?% of maximum energy shield to your (?:stun|ailment) threshold|\d+(?:\.\d+)?% of (?:elemental )?damage(?: taken)? (?:is )?(?:taken from mana before life|recouped as (?:life|energy shield|mana))|fully broken armour you inflict (?:also increases|increases all) .+|you can apply \+\d+ maximum impales(?: on targets)?|\+\d+ to maximum impales(?: on an enemy)?|\d+(?:\.\d+)?% (?:surpassing )?chance to extract an additional impale|extract (?:an|\d+) additional impales?|\d+(?:\.\d+)?% chance to build an additional combo on hit|when you gain combo, gain an additional combo|skills lose combo \d+(?:\.\d+)?% slower|(?:attacks have |hits have )?\d+(?:\.\d+)?% chance (?:for attacks )?to (?:blind|daze|impale|maim|pin)(?: enemies)?(?: on hit)?|dazes on hit|hits with (?:empowered attacks|this weapon) impale.*|critical hits impale|treat cold damage as though it was physical for determining impale magnitude|enemies in your presence are blinded|enemies near enemies you mark are blinded|blind enemies .+ while blocking|enemies blinded by you have \d+(?:\.\d+)?% reduced critical hit chance|enemies you fully armour break are maimed|exposure you inflict lowers resistances by an additional \d+(?:\.\d+)?%|enemies in your presence have exposure|critical hits break \d+(?:\.\d+)?% increased armour|projectile damage builds pin|physical spell critical hits build pin|enemies you (?:electrocute|mark|curse) (?:have|take) .+|enemies pinned by you deal \d+(?:\.\d+)?% reduced damage|hits ignore physical damage reduction of pinned enemy monsters|bleeding you inflict is aggravated)$/i;

  // Tree candidates share thousands of identical clauses. Only cache
  // classification, never a gate's value for a particular build.
  const conditionalText = new Map();
  function isConditional(line) {
    if (conditionalText.has(line)) return conditionalText.get(line);
    const result = classifyConditional(line);
    if (conditionalText.size >= 16384) conditionalText.clear();
    conditionalText.set(line, result);
    return result;
  }

  const rageHitLine = /^(?:gain|grants?) (\d+(?:\.\d+)?) rage on (?:(melee|attack|melee axe) )?hit$/i;
  const rageEventLine = /^gain (\d+(?:\.\d+)?) rage (when hit by an enemy|when your hit ignites a target|when you summon a totem|on kill|when you kill an enemy)$/i;
  // Only Conviction has a hit-roll implementation. Never strip the
  // condition from other Lucky text and parse it as ordinary damage.
  const unsupportedLucky = line => /\blucky\b/i.test(line) && !/^physical damage with hits is lucky$/i.test(line);
  // Keep state-dependent clauses intact until their resource pool, target
  // or trigger is known. Avoid stripping a condition into a global bonus.
  const casterRules=new Map([
    ["you have arcane surge","surge"],
    ["20% increased effect of arcane surge on you per ten percent missing mana","forceOfWill"],
    ["arcane surge grants more life regeneration rate instead of mana regeneration rate","surgeLife"],
    ["all damage from hits contributes to shock chance","allShock"],
    ["all damage from hits contributes to chill magnitude","allChill"],
    ["targets can be affected by two of your shocks at the same time","twoShocks"],
    ["targets can be affected by two of your chills at the same time","twoChills"],
    ["your chills can slow targets by up to a maximum of 35%","chillCap"],
    ["+2 to limit for elemental skills","squalls"],
    ["trigger elemental storm on critical hit with spells","tempestCaller"],
    ["take 30% less damage","phasedForm"],
    ["40% more energy shield recharge rate while on low energy shield","lowEsRecharge"],
    ["60% of your current energy shield is added to your armour for","sacredRituals"],
    ["you can equip a focus while wielding a staff","staffFocus"],
    ["50% reduced bonuses gained from equipped focus","halfFocus"],
    ["15% less maximum life","lessLife"],
    ["15% less maximum mana","lessMana"],
    ["hit damage is taken from mana before life if your current mana is higher than your current life","harmony"],
    ["enemy critical hit chance against you is unlucky","unluckyEnemyCrit"],
    ["inevitable critical hits","inevitableCrit"],
    ["increases and reductions to mana regeneration rate also apply to rage regeneration rate","manaToRage"],
    ["skills have +5 to rage cost","rageCost"],
    ["no inherent loss of rage","noRageLoss"],
    ["10% less elemental damage taken","lessElemental"],
    ["10% less damage taken of each elemental damage type per matching adaptation","adapt"],
    ["double adaptation effect","doubleAdapt"],
    ["gain the benefits of bonded modifiers on runes and idols","bonded"],
    ["enemies in your presence are slowed by 20%","apex"],
    ["cascadable spells have 20% chance to echo","echo"],
    ["repeatable spells have 20% chance to repeat an additional time","repeat"],
  ]);
  const incomingCritReduction=/^hits against you have (\d+(?:\.\d+)?)% reduced critical damage bonus$/i;
  // Keep per-stat modifiers intact until the effective set's pools and
  // attributes are known. These flags are scoped again at the skill.
  const keystoneRules = new Map([
    ["cannot be light stunned","stunImmune"],
    ["modifiers which add a percentage of maximum energy shield to your stun or ailment threshold add a percentage of maximum mana to your stun or ailment threshold instead","manaThreshold"],
    ["take 50% less damage over time if you've started taking damage over time in the past second","heartstopper"],
    ["base maximum nightguard is 100","nightguard"],
    ["chance to evade is unlucky","unluckyEvade"],
    ["chance to deflect is lucky","luckyDeflect"],
    ["100% more maximum rage","doubleRage"],
    ["storm and plant spells:","wildsurge"],
    ["take 30% less damage from hits while dodge rolling","bulwark"],
    ["you deal no damage over time","noDot"],
    ["hits against you have 50% more critical damage bonus","painAttunement"],
    ["can attack as though using a quarterstaff while both of your hand slots are empty","hollowPalm"],
    ["fire spells convert 100% of fire damage to chaos damage","blackflame"],
    ["chance to block damage is lucky","luckyBlock"],
    ["increases and reductions to spell damage also apply to attacks","spellToAttack"],
    ["critical hits ignore enemy monster lightning resistance","ignoreLightningCrit"],
    ["skill gems have no attribute requirements","noGemRequirements"],
    ["your critical hit chance cannot be rerolled","noCritReroll"],
  ]);
  const perStat = new Map([
    ["1% increased attack speed per 20 dexterity","dexSpeed20"],
    ["1% increased attack speed per 10 dexterity","dexSpeed10"],
    ["adds 1 to 10 lightning damage to attacks per 20 intelligence","intLightning"],
    ["10% increased weapon damage per 10 strength","strWeapon"],
    ["1% increased area of effect for attacks per 10 intelligence","intArea"],
    ["non-channelling skills have 1% increased spell critical hit chance per 100 maximum life","lifeCrit"],
    ["non-channelling skills deal 7% increased spell damage per 100 maximum life","lifeSpell"],
    ["1% increased spirit reservation efficiency of buff skills per 100 maximum life","lifeEfficiency"],
  ]);
  const directRules=new Map([...casterRules,...keystoneRules,...perStat]);
  function classifyConditional(line) {
    if (/^\d+% increased energy shield from equipped focus$/i.test(line)) return false;
    if (directRules.has(line.toLowerCase())) return false;
    if (ascendancyRules.has(line.toLowerCase())) return false;
    if (incomingCritReduction.test(line)) return false;
    if (/^(?:[1-9]\d*% chance to )?inflict (fire|cold|lightning) exposure on hit$/i.test(line) || /^gain 10% of damage as extra damage of a random element$/i.test(line)) return false;
    if (line==="30% increased maximum Energy Shield if you've consumed a Power Charge Recently") return false;
    if (witchRules.has(line.toLowerCase()) || /^(?:Minions |\+\d+ to Level of all Minion Skills$)/i.test(line) && !/ (?:if|while|when|for each|per) /i.test(line)) return false;
    if (/^gain (?:\w+ charges instead of \w+ charges|a power charge when you consume an elemental infusion|an endurance charge when you heavy stun a rare or unique enemy)$/i.test(line)) return false;
    if (/^(?:\+\d+ to ballista totem limit|your totem limit is doubled|totems reserve 75 spirit each|no charge requirement for placing totems)$/i.test(line)) return false;
    if (/^(?:body armour grants |every second slam skill you use yourself|every third slam skill that|gain a stack of jade every second|warcries (?:explode corpses|do not expend)|trigger ancestral spirits when|\+200 to armour for each connected|30% of damage from hits is taken from your nearest)/i.test(line)) return false;
    if (unsupportedLucky(line)) return false;
    if (AtlasBuildContext.rangedRule.has(line.toLowerCase()) ||
        /bonuses gained from equipped (?:quiver|rings|amulet)|^projectiles deal .*metres|^.+ (?:flask|charm)(?:s| and charm)? (?:effect|charges)|^.+ recovery from flasks$|^.+ charm slots?$|^(?:life |mana )?flasks? gain .* charges per second|^charms (?:applied|gain)|^.+surpassing chance to fire an additional/i.test(line)) return false;
    if (AtlasBuildContext.monkRule.has(line.toLowerCase())) return false;
    if (AtlasBuildContext.eventRule.has(line.toLowerCase())) return false;
    if (/^(?:base bleeding duration is 1 second|30% less effects of rage|targets you electrocute are shocked|20% less movement speed penalty from using skills while moving|gain added (?:fire|cold|lightning) attack damage equal to|deflect hits you take if|deflecting grants a frenzy|generate [0-9]+ glory when|using a mana flask grants guard|life flasks applied to you grant guard|recover (?:[0-9]+ life|energy shield equal to).*when you block|[0-9]+ life gained when you block|prevent 0.5% of life loss from hits|[0-9]+% less amount of life leeched while on full life)/i.test(line)) return false;
    if (/^Grants Skill: |^You can equip a Wand while wielding a Bow$/i.test(line)) return false;
    // Hit/kill events and full-pool transfers are gated at recovery time.
    if (loopData?.ir.resourceModifier(line)) return false;
    if (/^(?:enemies in your presence (?:are blinded|have exposure)|gain champion of (?:theopolis|sarn) for 8 seconds when you enter a (?:blood|sand) stance)$/i.test(line)) return true;
    if (/^(?:skills which require glory generate|banner skills have|banners gain|\d+% increased glory generation for banner skills|gain guard for 4 seconds equal to|gain 4 valour|\d+% of damage from (?:deflected )?hits is taken from (?:your )?damageable companion)/i.test(line)) return false;
    // Dual wielding is evaluated on the attack's weapon, never stripped as uptime.
    if (/attack speed while dual wielding$/i.test(line)) return false;
    // The event is parsed as data. Its rate is gated in computeRageEconomy.
    if (/^(?:no rage effect|(?:your hits |hits )?cannot ignite)$/i.test(line) || rageHitLine.test(line) || rageEventLine.test(line)) return false;
    if (!CONDITIONAL_RX.test(line)) return false;
    if (EQUIPMENT_UNCONDITIONAL_RX.test(line)) return false;
    if (UNCONDITIONAL_MECHANIC_RX.test(String(line || "").trim())) return false;
    return true;
  }

  function classifyCategory(line) {
    const s = line.toLowerCase();
    if (
      /enemies .*resistance|damage penetrates|enemy .*resistance|against enemies/.test(
        s,
      )
    ) {
      return "offense";
    }
    if (
      /armour|evasion|energy shield|defences|maximum life|life regen|life recovery|recoup|leech|resistance|block|deflection|stun threshold|ailment threshold|ward|damage (?:is )?taken|mitigat/.test(
        s,
      ) &&
      !/break .*armour|armour break/.test(s)
    ) {
      return "defence";
    }
    if (
      /damage|attack speed|cast speed|skill speed|warcry speed|critical|penetrat|exposure|ignite|shock|chill|freeze|bleed|poison|ailment|flammability|as extra|converted to|stun buildup|armour break|break .*armour|impale|combo|rage|level of .*skill|accuracy/.test(
        s,
      )
    ) {
      return "offense";
    }
    return "utility";
  }

  function emptyBuckets() {
    return {
      offense: {
        // Increased damage buckets
        generic: 0,
        attack: 0,
        spell: 0,
        melee: 0,
        projectile: 0,
        area: 0,
        strike: 0,
        slam: 0,
        hit: 0,
        dot: 0,
        minion: 0,
        channelling: 0,
        warcry: 0,
        totem: 0,
        companion: 0,
        bannerAttackMore: 0,
        companionAppliesToYou: false,
        physical: 0,
        fire: 0,
        cold: 0,
        lightning: 0,
        chaos: 0,
        elemental: 0,
        attackPhysical: 0,
        firePerRage: 0,
        attackFire: 0,
        attackCold: 0,
        attackLightning: 0,
        attackChaos: 0,
        attackElemental: 0,
        attackArea: 0,
        spellPhysical: 0,
        spellFire: 0,
        spellCold: 0,
        spellLightning: 0,
        spellChaos: 0,
        spellElemental: 0,
        spellArea: 0,
        meleePhysical: 0,
        projectilePhysical: 0,
        // More multipliers (multiplicative list of { value, scope, source })
        more: [],
        // Compound / specific skill-tag gated passive modifiers ({ reqTags, kind, value })
        gatedMods: [],
        // Speed
        attackSpeed: 0,
        castSpeed: 0,
        skillSpeed: 0,
        warcrySpeed: 0,
        // Crit
        critChance: 0,
        spellCritChance: 0,
        attackCritChance: 0,
        meleeCritChance: 0,
        critDamage: 0,
        spellCritDamage: 0,
        attackCritDamage: 0,
        // Penetration & Exposure
        penFire: 0,
        penCold: 0,
        penLightning: 0,
        penElemental: 0,
        penPhysical: 0,
        penChaos: 0,
        exposureFire: 0,
        exposureCold: 0,
        exposureLightning: 0,
        exposureElemental: 0,
        // DoT & Ailments & Conditional Mechanics
        igniteMag: 0,
        shockMag: 0,
        chillMag: 0,
        freezeBuildup: 0,
        bleedMag: 0,
        poisonMag: 0,
        ailmentMag: 0,
        damagingAilmentMag: 0,
        nonDamagingAilmentMag: 0,
        ailmentDuration: 0,
        damagingAilmentDuration: 0,
        poisonDuration: 0,
        bleedDuration: 0,
        igniteDuration: 0,
        shockDuration: 0,
        chillDuration: 0,
        freezeDuration: 0,
        maxPoisons: 0,
        bleedAggravateChance: 0,
        flammabilityMag: 0,
        shockChance: 0,
        bleedChance: 0,
        poisonChance: 0,
        incPoisonChance: 0,
        incBleedChance: 0,
        stunBuildup: 0,
        armourBreak: 0,
        armourBreakFlat: 0,
        armourBreakPctOfHit: 0,
        incBrokenArmourEffect: 0,
        armourBreakDuration: 0,
        blindChance: 0,
        incBlindEffect: 0,
        incBlindDuration: 0,
        dazeChance: 0,
        incDazeMag: 0,
        incDazeDuration: 0,
        impaleChance: 0,
        incImpaleMag: 0,
        incSpellImpaleMag: 0,
        moreImpaleMag: 0,
        maxImpales: 0,
        extraImpaleExtract: 0,
        extraComboChance: 0,
        incComboGain: 0,
        maimChance: 0,
        pinChance: 0,
        pinBuildup: 0,
        pinDuration: 0,
        electrocuteBuildup: 0,
        electrocuteDuration: 0,
        exposureEffect: 0,
        exposureEffectFire: 0,
        exposureEffectCold: 0,
        exposureEffectLightning: 0,
        exposureExtra: 0,
        curseEffect: 0,
        curseDuration: 0,
        curseAoe: 0,
        curseActivation: 0,
        markEffect: 0,
        markDuration: 0,
        markSpeed: 0,
        ailmentChance: 0,
        bleedFaster: 0,
        igniteFaster: 0,
        poisonFaster: 0,
        damagingAilmentFaster: 0,
        moreBleedMag: 0,
        moreIgniteMag: 0,
        morePoisonMag: 0,
        moreShockMag: 0,
        moreChillMag: 0,
        moreAilmentMag: 0,
        moreDamagingAilmentMag: 0,
        moreNonDamagingAilmentMag: 0,
        warcryCdr: 0,
        warcryDuration: 0,
        warcryAoe: 0,
        empoweredAttackDmg: 0,
        empoweredExtraFire: 0,
        empoweredExtraCold: 0,
        empoweredExtraLightning: 0,
        empoweredExtraPhysical: 0,
        empoweredStunBuildup: 0,
        crossbowDmg: 0,
        crossbowSpeed: 0,
        crossbowCritDmg: 0,
        crossbowReloadSpeed: 0,
        boltSpeed: 0,
        twoHandDmg: 0,
        oneHandDmg: 0,
        weaponSpecificDmg: 0,
        weaponSpecificSpeed: 0,
        weaponSpecificCritDmg: 0,
        thornsDmg: 0,
        totemAttack:0,totemCast:0,grenadeDamage:0,
        totemLife: 0,
        totemDuration: 0,
        totemPlacementSpeed: 0,
        minionLife: 0,
        minionSpeed: 0,
        companionLife: 0,
        companionSpeed: 0,
        parryMag: 0,
        parryDuration: 0,
        irEffects: [],
        // Gain % as Extra
        extra: { physical: 0, fire: 0, cold: 0, lightning: 0, chaos: 0 },
        extraAttack: { physical: 0, fire: 0, cold: 0, lightning: 0, chaos: 0 },
        extraPhysical: { physical: 0, fire: 0, cold: 0, lightning: 0, chaos: 0 },
        extraElemental: { physical: 0, fire: 0, cold: 0, lightning: 0, chaos: 0 },
        extraSpell: { physical: 0, fire: 0, cold: 0, lightning: 0, chaos: 0 },
        // Conversions
        conversions: [],
        // Flat added damage (avg from gear) + attack/spell min/max tracking
        flatDamage: { physical: 0, fire: 0, cold: 0, lightning: 0, chaos: 0 },
        flatAttackMin: { physical: 0, fire: 0, cold: 0, lightning: 0, chaos: 0 },
        flatAttackMax: { physical: 0, fire: 0, cold: 0, lightning: 0, chaos: 0 },
        flatSpellMin: { physical: 0, fire: 0, cold: 0, lightning: 0, chaos: 0 },
        flatSpellMax: { physical: 0, fire: 0, cold: 0, lightning: 0, chaos: 0 },
        // Gem levels
        gemLevels: {
          all: 0,
          attack: 0,
          melee: 0,
          projectile: 0,
          spell: 0,
          physical: 0,
          fire: 0,
          cold: 0,
          lightning: 0,
          chaos: 0,
          minion: 0,
        },
      },
      defence: {
        // Pure, hybrid & global percentages (never double-counted)
        armourPct: 0,
        evasionPct: 0,
        esPct: 0,
        armourEvasionPct: 0,
        armourEsPct: 0,
        evasionEsPct: 0,
        allDefencesPct: 0,
        // Rolled-up totals computed after parsing
        totalArmourPct: 0,
        totalEvasionPct: 0,
        totalEsPct: 0,
        // Flat defences
        armourFlat: 0,
        evasionFlat: 0,
        esFlat: 0,
        // Life & Recovery
        lifeFlat: 0,
        lifePct: 0,
        lifeRegenPct: 0,
        lifeRegenFlat: 0,
        lifeRegenRate: 0,
        lifeRecoup: 0,
        lifeLeech: 0,
        // Resistances
        resFire: 0,
        resCold: 0,
        resLightning: 0,
        resChaos: 0,
        resAllEle: 0,
        totalResFire: 0,
        totalResCold: 0,
        totalResLightning: 0,
        maxResFire: 0,
        maxResFireOnly: 0,
        maxResCold: 0,
        maxResLightning: 0,
        maxResChaos: 0,
        // Other defences
        blockChance: 0,
        blockChanceFlat: 0,
        maxBlockChance: 0,
        esRechargeRate: 0,
        esRechargeStart: 0,
        deflection: 0,
        deflectionRatingFlat: 0,
        deflectionRatingPct: 0,
        companionDiversion: 0, companionDeflected: 0, guardBlockedPct: 0, bannerDefencesMore: 0,
        deflectDrBonus: 0,
        stunThreshold: 0,
        ailmentThreshold: 0,
        armourToEle: 0,
        armourToFire: 0,
        armourToCold: 0,
        armourToLightning: 0,
        bodyArmourInc: 0, focusEsInc: 0,
        manaAsArmourPct: 0,
        flatPDR: 0,
        lessDmgTaken: 0,
        physTakenAsFire: 0,
        physTakenAsCold: 0,
        physTakenAsLightning: 0,
        physTakenAsChaos: 0,
        slowPotencyRed: 0,
        curseEffectOnYouRed: 0,
        esRecoup: 0,
        manaRecoup: 0,
        recoupSpeed: 0,
        esToStunThreshold: 0,
        esToAilmentThreshold: 0,
        dmgTakenFromManaPct: 0,
        esBypassPct: 0,
        stunRecovery: 0,
        freezeThreshold: 0,
        igniteRedOnYou: 0,
        chillRedOnYou: 0,
        shockRedOnYou: 0,
        shieldDefencesInc: 0,
      },
      utility: {
        extraLineage: 0,
        str: 0,
        dex: 0,
        int: 0,
        allAttr: 0,
        pierceChance: 0,
        anyAttr: 0,
        reducedAttributeRequirements: 0,
        totalStr: 0,
        totalDex: 0,
        totalInt: 0,
        attrPct: 0,
        manaFlat: 0,
        manaPct: 0,
        manaRegenRate: 0,
        manaCostEfficiency: 0, manaCostPct: 0,
        manaLeech: 0,
        spiritFlat: 0,
        spiritPct: 0, remnantEffect: 0, remnantRange: 0,
        offeringEffect:0,grenadeCdr:0,grenadeDetonation:0,grenadeUses:0,extraTotems:0,ballistaLimit:0,meleeTotems:0,
        moveSpeed: 0,
        aoe: 0,
        attackAoe: 0,
        spellAoe: 0,
        duration: 0,
        metaEnergyMoreMult: 1, triggerCooldownRecovery: 0,
        energyRefundChance: 0, triggeredSpellDamage: 0, metaReservationEfficiency: 0,
        maximumGlory: 0, maximumGloryPct: 0,
        ancestralCryDuration: 0, boostedAttackDamage: 0,
        cooldownRecovery: 0,
        accuracyPct: 0,
        accuracyFlat: 0,
        accuracyMore: 1,
        accuracyPenalty: 0,
        maxRage: 0,
        maxPowerCharges: 0,
        maxFrenzyCharges: 0,
        maxEnduranceCharges: 0,
        chargeDuration: 0,
        powerChargeDuration: 0,
        frenzyChargeDuration: 0,
        enduranceChargeDuration: 0,
        projSpeed: 0,
        flaskRecovery: 0,
        flaskCharges: 0,
        flaskDuration: 0,
        gloryGen: 0, gloryPerTwoSeconds: 0, valourPerTwoSeconds: 0, valourPerTenGlory: 0,
        bannerDuration: 0, bannerArea: 0, bannerAura: 0, bannerGloryGen: 0, bannerGloryPerSecond: 0,
        metaEnergy: 0,
        arcaneSurgeEffect: 0,
        resourceMods: [], gearSpirit: 0,
        curseLimit: 0,
        presenceAoe: 0,
      },
      mechanics: {
        cannotEvade: false,
        doubleAccuracy: false,
        handAccuracy: null,
        noAccuracyPenalty: false,
        enemyEvasionPct: 0,
        neverCrit: false,
        ironReflexes: false,
        chaosInoculation: false,
        giantsBlood: false, arcaneArchery: false, eldritchBattery: false,
        avatarOfFire: false,
        noMana: false,
        mindOverMatter: false,
        ancestralAutoHalf: false,
        noRageEffect: false,
        frozenColdResPenalty: 0,
        renlysTraining: 0,
        coalStoker: false,
        extraFirePerBlock: 0,
        incDmgPerBlock: 0,
        shieldAttackInc: 0,
        brokenArmourAppliesFire: false,
        brokenArmourAppliesCold: false,
        brokenArmourAppliesLightning: false,
        brokenArmourAppliesAll: false,
        armourBreakSource: false,
        blindOnHitSource: false,
        blindNearMark: false,
        blindAura: false,
        blindedEnemyReducedCrit: 0,
        dazeOnHitSource: false,
        impaleOnHitSource: false,
        impaleColdAsPhys: false,
        impaleExtractedDmg: 0,
        impaleExtractedMag: 0,
        impalePinnedMag: 0,
        comboDmgPerConsumed: 0,
        comboDmgCap: 0,
        maimOnArmourBreak: false,
        pinSource: false,
        pinEnemyDmgRed: 0,
        pinIgnorePdr: false,
        exposurePresence: false,
        electrocuteTakenPct: 0,
        markTakenPct: 0,
        markEnemyAccRed: 0,
        curseChaosResPen: 0,
        bleedAggravated: false,
        allCanPoison: false,
        fireCanPoison: false,
        coldCanPoison: false,
        lightningCanPoison: false,
        allCanBleed: false,
        fireCanBleed: false,
        coldCanBleed: false,
        lightningCanBleed: false,
        chaosCanBleed: false,
        allCanIgnite: false,
        physicalCanIgnite: false,
        coldCanIgnite: false,
        lightningCanIgnite: false,
        chaosCanIgnite: false,
        lightningCanElectrocute: false,
        allCanElectrocute: false,
        physicalCanPin: false,
        allCanPin: false,
        igniteToChaos: false,
        cannotPoison: false,
        cannotBleed: false,
        cannotIgnite: false,
        cannotShock: false,
        cannotFreeze: false,
        cannotChill: false,
        cannotHeavyStun: false,
        rageOnHit: 0,
        rageOnHitByScope: { all: 0, attack: 0, melee: 0, "melee axe": 0 },
        rageWhenHit: 0,
        hasRagePayoff: false,
        rageOnIgnite: 0,
        rageOnTotemSummon: 0,
        rageOnKill: 0,
        rageRegenPct: 0,
        rageRegenFlat: 0,
        powerChargeSource: false,
        frenzyChargeSource: false,
        enduranceChargeSource: false,
      },
    };
  }

  function stripCondition(s) {
    return s
      .replace(
        /\s+(?:while|if|when|against|for each|per|within|every|after \d).*$/i,
        "",
      )
      .trim();
  }

  function parseKnightModifier(s, d, u, k) {
    let m;
    if ((m = s.match(/^(\d+)% of damage from (deflected )?hits is taken from (?:your )?damageable companion's life before you$/))) {
      d[m[2] ? "companionDeflected" : "companionDiversion"] += +m[1] * k;
      return "defence";
    }
    if ((m = s.match(/^gain guard for 4 seconds equal to (\d+)% of damage blocked$/))) {
      d.guardBlockedPct += +m[1] * k;
      return "defence";
    }
    if ((m = s.match(/^banner skills have (\d+)% increased (duration|area of effect|aura magnitudes)$/))) {
      u[m[2] === "duration" ? "bannerDuration" : m[2] === "area of effect" ? "bannerArea" : "bannerAura"] += +m[1] * k;
      return "utility";
    }
    if ((m = s.match(/^(\d+)% increased glory generation for banner skills$/))) {
      u.bannerGloryGen += +m[1] * k;
      return "utility";
    }
    if ((m = s.match(/^banners gain (\d+) glory per second$/))) {
      u.bannerGloryPerSecond += +m[1] * k;
      return "utility";
    }
    if ((m = s.match(/^gain (\d+) valour (every 2 seconds while a rare or unique monster is in your presence|per 10 glory consumed)$/))) {
      u[m[2].startsWith("every") ? "valourPerTwoSeconds" : "valourPerTenGlory"] += +m[1] * k;
      return "utility";
    }
  }

  const gainFields = { all:"extra", physical:"extraPhysical", elemental:"extraElemental", attack:"extraAttack", spell:"extraSpell" };
  const effectDecision = (effect, status, code, source) => ({ effect, status, reason:{ code, ...(source && {source}) } });

  // A complete plan owns the entire line, including zeroes. The legacy
  // parser runs only when the shared compiler has no executable plan.
  function applyModIrEffects(entry, buckets, scale) {
    const ir = loopData?.ir || (typeof AtlasModIR !== "undefined" && AtlasModIR);
    if (!ir || !/attack speed (?:while|with)|damage as extra/i.test(entry.text)) return false;
    const plan = ir.compileStatLine(entry.text, {
      sourceType:entry.source, sourceName:entry.label, sourceId:entry.nodeId,
      set:entry.set, hand:entry.weaponHand, line:entry.original || entry.text,
    }).effects;
    if (!plan.length || !plan.every(e => e.executable)) return false;
    for (const effect of plan) {
      effect.value *= scale;
      if (entry.original) {
        effect.dependencies.push("condition");
        effect.predicate = { ...effect.predicate, clause:entry.original, rate:scale };
      }
      const field = gainFields[effect.from];
      if (field) buckets.offense[field][effect.to] += effect.value;
      // Weapon and converted source ranges are available only per skill.
      buckets.offense.irEffects.push(effect);
    }
    return true;
  }

  // Numeric clauses here stay separate from grants (which can be disabled)
  // and from skills whose tooltips have no executable PoB modifier.
  const witchRules = new Map([
    ["base critical hit chance for spells is 15%","sunderFlesh"],
    ["gain additional maximum life equal to 100% of the item energy shield on equipped body armour","crimsonPower"],
    ["your life cannot change while you have energy shield","eternalLife"],
    ["10% of damage taken bypasses energy shield","soullessBypass"],
    ["while you are not on low mana, you and allies in your presence have unholy might","conduit"],
    ["lose 5% of maximum mana per second","manaLoss"],
    ["4% increased magnitude of unholy might buffs you grant per 100 maximum mana","blackenedHeart"],
    ["50% more mana cost of skills if you have no energy shield","phylactery"],
    ["spells for which this sacrifice was fully made deal 30% more damage","empowerment"],
    ["spells which do not already consume power charges consume a power charge if able to deal 40% more damage","priceOfPower"],
    ["curses you inflict have infinite duration","infiniteCurse"],
    ["double activation delay of curses","doubleDelay"],
    ["withered you inflict also increases chaos hit damage taken","witheredHits"],
    ["withered you inflict also increased chaos hit damage taken","witheredHits"],
    ["demonflame has no maximum","masteredDarkness"],
    ["summon 2 additional infernal hounds","loyalPack"],
    ["targets cursed by you have at least 15% of life reserved","whispersLife"],
    ["targets cursed by you have 100% reduced life regeneration rate","whispersRegen"],
  ]);
  function witchModifier(text, b, scale) {
    const {offense:o,defence:d,mechanics:m,utility:u}=b;
    const rule=witchRules.get(text);
    // Both Atziri's Disdain and Soulless Form contribute BASE bypass.
    if (rule==="soullessBypass") { d.esBypassPct+=10*scale; return "defence"; }
    if (rule) { m[rule]=true; return "utility"; }
    if (text==="25% of life loss from hits is prevented, then that much life is lost over 4 seconds instead") {
      m.graspingWounds=true; d.delayedLife=.25; d.delaySeconds=4; return "defence";
    }
    let match=text.match(/^(\d+)% of (cold|lightning) damage taken as fire damage$/);
    if (match) {
      const key=match[2]+"AsFire";
      d[key]=(d[key]||0)+Number(match[1])*scale; return "defence";
    }
    if (text==="you can apply an additional mark") {u.markLimit=(u.markLimit||0)+1;return "utility";}
    if ((match=text.match(/^([+-]?\d+)% (increased|reduced) (?:mark effect|effect of your marks|mark magnitudes)$/))) {
      o.markEffect+=Number(match[1])*scale*(match[2]==="reduced"?-1:1);return "offense";
    }
    if ((match=text.match(/^\+(\d+) to level of all minion skills$/))) {
      o.gemLevels.minion+=Number(match[1])*scale;return "offense";
    }
    const actor=text.match(/^(minions|allies in your presence) (?:have|deal|gain) (.+)$/);
    if (!actor) return null;
    const line=actor[2].replace(/added (attack|spell) (\w+) damage$/, "added $2 damage to $1s"),a=actor[1]==="minions"?"minion":"presence";
    const add=(key,v)=>{o[a+key]=(o[a+key]||0)+Number(v)*scale;};
    if ((match=line.match(/^(\d+)% (increased|reduced) (damage|attack and cast speed|cast speed|attack speed|maximum life|critical hit chance|critical damage bonus)$/))) {
      const key={"damage":"","attack and cast speed":"Speed","cast speed":"Cast","attack speed":"AttackSpeed",
        "maximum life":"Life","critical hit chance":"Crit","critical damage bonus":"Bonus"}[match[3]];
      add(key,+match[1]*(match[2]==="reduced"?-1:1));
    } else if ((match=line.match(/^(\d+)% (increased|reduced) (spell|attack|physical|elemental|fire|cold|lightning|chaos) damage( with attack skills)?$/))) {
      const scope=match[3][0].toUpperCase()+match[3].slice(1);
      add(scope+(match[4]?"WithAttacks":""),Number(match[1])*(match[2]==="reduced"?-1:1));
    } else if ((match=line.match(/^([+-]?\d+) to maximum life$/))) {
      add("FlatLife",match[1]);
    } else if ((match=line.match(/^(\d+)% of damage as extra (physical|fire|cold|lightning|chaos) damage$/))) {
      add("Extra"+match[2],match[1]);
    } else if ((match=line.match(/^\+(\d+)% to (maximum )?(fire|cold|lightning|chaos) resistances?$/))) {
      add(match[3]+(match[2]?"Cap":"Res"),match[1]);
    } else if ((match=line.match(/^\+([\d.]+)% to (?:all )?(elemental resistances|chaos resistance|critical hit chance|critical (?:hit )?damage bonus)$/))) {
      add(match[2].startsWith("elemental")?"Ele":match[2].startsWith("chaos")?"ChaosResist":match[2].endsWith("chance")?"BaseCrit":"Bonus",match[1]);
    } else if ((match=line.match(/^(\d+) to (\d+) (?:added )?(physical|fire|cold|lightning|chaos) damage(?: (?:with|to) (attacks|spells))?$/))) {
      const key=match[3]+(match[4]||"");
      add(key+"Min",match[1]);add(key+"Max",match[2]);
    } else return null;
    return "offense";
  }

  function witchState(build,agg,scenario,life,mana,es) {
    const m=agg.mechanics, cfg=build.pobConfig||{}, skills=agg.buildContext?.skills||[];
    if (!m.conduit && !m.empowerment && !m.eternalLife && !m.phylactery && !m.priceOfPower && !m.manaLoss &&
        !skills.includes("Demon Form") && !skills.includes("Life Remnants") && !skills.includes("Pyromantic Pact"))
      return {unholy:0,stacks:null,cast:0,lifeDegen:0,manaDegen:0,sacrifice:0,lifeLocked:false,
        moreManaCost:false,price:false,pactFire:0,pactCost:0,remnant:0};
    const low=scenario.lowMana ?? cfg.conditionLowMana ?? (scenario.currentMana<=mana*.35);
    const unholy=m.conduit && !low ? 30*(1+(m.blackenedHeart?4*Math.floor(mana/100):0)/100):0;
    const shield=es>0 && (scenario.haveEnergyShield ?? cfg.conditionHaveEnergyShield ?? true);
    const sacrifice=m.empowerment && shield && (scenario.eldritchEmpowermentSacrifice ?? cfg.eldritchEmpowermentSacrifice);
    const grant=name=>{
      const g=loopData?.getGemCurve(name);
      return g?.levels[loopData.playability.inferLegalGemLevel(g,build.level)]?.extraStats;
    };
    const stacks=life>1 && skills.includes("Demon Form") && (scenario.inDemonForm ?? cfg.inDemonForm ?? false)
      ? Math.min(m.masteredDarkness?Infinity:10,Math.max(0,Math.floor(scenario.demonFormStacks ?? cfg.demonFormStacks ?? 10))) : null;
    const demon=stacks!=null && grant("Demon Form");
    const pact=skills.includes("Pyromantic Pact") && scenario.pyromanticPact !== false && grant("Pyromantic Pact");
    const high=scenario.highMana?2:1;
    return {unholy,stacks,cast:demon?.["demon_form_grants_cast_speed_+%"]||0,
      lifeDegen:demon?stacks*demon.demon_form_life_loss_per_minute_per_stack/60:0,manaDegen:m.manaLoss?mana*.05:0,
      sacrifice:sacrifice?es*.05:0,lifeLocked:!!(m.eternalLife && shield),moreManaCost:!!(m.phylactery && !shield),
      price:!!(m.priceOfPower && scenario.spendPowerCharge && scenario.powerCharges>=1),
      pactFire:pact?4*high*Math.floor(Math.max(0,Math.min(mana,scenario.currentMana??mana))/100):0,
      pactCost:pact?Math.floor(mana*high*pact.pyromantic_pact_max_mana_permyriad_to_add_to_non_channelled_spell_mana_cost/10000):0,
      remnant:skills.includes("Life Remnants")?grant("Life Remnants")?.life_remnants_gain_per_globe||0:0};
  }

  // One set of target slots shared by manual casts and all delivery skills.
  // PoB 18719539 CalcPerform: compare each source after its own
  // scaling and integer floor. Frost Bomb has a direct all-element debuff.
  function exposureSources(build,agg,ps,options,links,debuffs) {
    const cfg=build.pobConfig||{},sc=options.scenario||{},groups=agg.buildContext?.exposureGroups;
    const pin=sc.states?.enemyExposed??sc.pinnedStates?.enemyExposed??options.pinnedStates?.enemyExposed??
      build.pinnedStates?.enemyExposed??ps.pinnedStates?.enemyExposed;
    debuffs.exposureBlocked=pin===false || pin===0;
    if (debuffs.exposureBlocked) return [];
    const sources=[];
    const typed=sc.exposure||{};
    const on=type=>typed[type.toLowerCase()]??cfg["conditionEnemy"+type+"Exposure"];
    for (const type of ["Fire","Cold","Lightning"]) {
      const enabled=on(type);
      if (typed[type.toLowerCase()] || agg.mechanics["nearby"+type]) sources.push([type,30,0]);
      else if (agg.mechanics["expose"+type] && (enabled??pin??ps.states?.enemyExposed))
        sources.push([type,30,0]);
    }
    for (const group of groups||[]) {
      const names=links?.groups?.[group.idx]?.map(l=>l.name)??group.links;
      const local=names.includes("Potent Exposure")?30:0;
      if (group.name==="Frost Bomb") sources.push(["Elemental",30,local]);
      for (const name of names) {
        const type=name==="Exposing Cry"?"Elemental":name.match(/^(Cold|Fire|Lightning) Exposure$/)?.[1];
        if (!type) continue;
        const required={Cold:"enemyFrozen",Lightning:"enemyShocked",Fire:"enemyIgnited"}[type];
        const applied=sc.states?.[required]??sc.pinnedStates?.[required]??build.pinnedStates?.[required]??ps.states?.[required];
        if (on(type)??pin??(ps.states?.enemyExposed || applied)) sources.push([type,30,local]);
      }
    }
    return sources;
  }
  // Prefer explicit priorities, then the strongest active copy, then socket order.
  function targetDebuffs(build,agg,ps,options,budget,links) {
    const o=agg.offense,u=agg.utility,m=agg.mechanics,sc=options.scenario||{},ctx=agg.buildContext;
    const curseLimit=Math.max(0,1+u.curseLimit),markLimit=Math.max(0,1+(u.markLimit||0));
    if (!ctx?.debuffGroups?.length) return {curseLimit,markLimit,curses:[],marks:[],elemental:0,chaos:0,
      armour:0,enemyDamage:1,crit:0,cold:0,lightning:0,lifeReservedPct:0,regenReductionPct:0};
    const candidates=[];
    function add(name,idx,socket,source,mult=1) {
      const gem=loopData?.getGemCurve(name);
      const mark=gem?.skillTypes?.includes("Mark");
      // Before gem curves load, retain the existing approximate resistance
      // preview for the two current resistance curses only.
      const preview=!gem && (name==="Elemental Weakness" || name==="Despair");
      if (!preview && !mark && !gem?.skillTypes?.includes("AppliesCurse")) return;
      const state=mark?"enemyMarked":"enemyCursed";
      if ((sc.states?.[state] ?? build.pinnedStates?.[state] ?? sc.pinnedStates?.[state] ?? options.pinnedStates?.[state] ?? ps.pinnedStates?.[state] ??
          (ps.manualOverrides?.[state] || (source==="manual" && ps.buffUptimes?.[name]==null &&
            build.playstyle?.states?.[state]!=null) ? ps.states[state] : true))===false) return;
      const detail=build.skillDetails?.[idx]?.gems?.[socket];
      const level=options.gemLevel || Number(detail?.level || build.skillMeta?.[idx]?.level) || defaultGemLevel(build);
      const stats=preview?{[name==="Despair"?"base_skill_buff_chaos_damage_resistance_%_to_apply":
        "base_skill_buff_all_elements_resistance_%_to_apply"]:-50}:{...gem.constantStats,...gem.levels[level]?.extraStats};
      for (const q of gem?.qualityStats||[]) stats[q.stat]=(stats[q.stat]||0)+Math.floor(q.perQuality*(+detail?.quality||0));
      const linkedEffect=(links?.groups?.[idx]||[]).reduce((sum,l)=>
        sum+(SupportAdvisor.getMetaByName(l.name)?.effects?.curseEffect||0),0);
      const inc=mark?o.markEffect:o.curseEffect+(stats["curse_effect_+%"]||0)+linkedEffect;
      const effect=Math.max(0,1+inc/100)*mult*(!mark && ps.target!=="mapping"?.5:1);
      const scale=key=>Math.round(Math.abs(stats[key]||0)*effect);
      const uptime=stateUptime(ps.buffUptimes?.[name]??100);
      if (!uptime || !effect) return;
      candidates.push({name,source,mark,level,effect,uptime,preview,priority:sc.debuffPriority?.[name]||0,
        elemental:scale("base_skill_buff_all_elements_resistance_%_to_apply"),chaos:scale("base_skill_buff_chaos_damage_resistance_%_to_apply"),
        damage:scale("base_skill_buff_damage_+%_final_to_apply"),armour:scale("base_skill_buff_total_armour_-_to_grant"),
        slow:scale("base_skill_debuff_action_speed_+%_final_to_inflict"),expiration:scale("base_temporal_chains_other_buff_time_passed_+%_to_apply"),
        // CalcPerform scales CurseEffect. MarkEffect is displayed separately
        // by CalcOffence and does not change Sniper’s target crit bonus.
        crit:stats.enemy_additional_critical_strike_multiplier_against_self||0,
        lightning:stats["thaumaturgist_mark_damage_buff_damage_%_to_gain_as_lightning"]||0,
        cold:stats["freezing_mark_damage_buff_damage_%_to_gain_as_cold"]||0,
        freeze:scale("freezing_mark_hit_damage_freeze_multiplier_+%_final"),electrocute:scale("thaumaturgist_mark_hit_damage_electrocute_multiplier_+%"),
        bleedBuildup:scale("hunters_mark_%_of_phys_damage_over_time_as_build_up"),
        duration:!mark && m.infiniteCurse?Infinity:(stats.base_skill_effect_duration||0)/1000,
        delay:(stats.curse_delay_duration_ms||0)*(m.doubleDelay?2:1)/1000});
    }
    for (const {i,socket,name} of ctx.debuffGroups) {
      if (!["Blasphemy","Curse on Block","Hand of Chayula"].includes(name)) {
        add(name,i,socket,"manual");continue;
      }
      const group=ctx?.groups.find(x=>x.idx===i);
      if (!group || (name!=="Hand of Chayula" && budget?.overBudget)) continue;
      for(const s of group.sockets) {
        if (links?.issues.some(x=>x.skillIdx===i && x.socket===s.i)) continue;
        const aura=ctx.blasphemy?.find(c=>c.name===s.name);
        if (name==="Blasphemy" ? aura?.uptime : name==="Curse on Block" ? sc.blocksPerSec>0 : sc.handOfChayulaHit)
          add(s.name,i,s.i,name,name==="Blasphemy"?aura.effect:1);
      }
    }
    const copies=new Map();
    for (const c of candidates) {
      const current=copies.get(c.name);
      if (!current || c.source==="Blasphemy" || current.source!=="Blasphemy" &&
          c.effect*c.level*c.uptime>current.effect*current.level*current.uptime) copies.set(c.name,c);
    }
    const unique=[...copies.values()].sort((a,b)=>b.priority-a.priority || b.uptime-a.uptime);
    const marks=unique.filter(x=>x.mark).slice(0,markLimit),curses=unique.filter(x=>!x.mark).slice(0,curseLimit);
    const sum=(key,rows=curses)=>rows.reduce((v,x)=>v+x[key]*x.uptime,0);
    return {curseLimit,markLimit,curses,marks,elemental:sum("elemental"),chaos:sum("chaos"),armour:sum("armour"),
      enemyDamage:1-sum("damage")/100,crit:sum("crit",marks),cold:sum("cold",marks),lightning:sum("lightning",marks),
      lifeReservedPct:curses.length && m.whispersLife?15:0,regenReductionPct:curses.length && m.whispersRegen?100:0};
  }
  function actorShares(flow) {
    if (!flow) return {}; // Fast and screening evaluations omit the damage breakdown.
    const total = DAMAGE_TYPES.reduce((sum,type)=>sum+flow.scaled[flowKey(type)],0);
    return Object.fromEntries(DAMAGE_TYPES.map(type=>[type,
      total ? +(100*flow.scaled[flowKey(type)]/total).toFixed(1) : 0]));
  }
  function actorFlow() {
    const base=flowTypes(()=>0);
    return {base,skillConversion:base,externalConversion:base,skillArrows:[],externalArrows:[],gainSources:[],
      gained:{...base},extraAs:{...base},scaled:{...base},mitigated:{...base},factors:{},
      outputs:{hitDps:0,hitByType:{...base},ailmentDps:0}};
  }
  function enemyArmourAfterBreak(enemyArmour,breakAmount,armourBrokenUp,mech) {
    return breakAmount ? Math.max(mech.breakBelowZero ? -enemyArmour : 0,enemyArmour-breakAmount)
      : enemyArmour * (1 - armourBrokenUp * (mech.breakBelowZero ? 2 : 1));
  }

  function enemyExposure(out,o,mech,debuffs,st,expUp) {
    const curse=debuffs.elemental;
    out.physical=0;
    out.fire=out.cold=out.lightning=0;
    const sources=debuffs.sources;
    if (!debuffs.exposureBlocked && (sources?.length || mech.exposurePresence || (expUp && !sources))) {
      // Floor each element independently even for all-element sources.
      const apply=(type,value,local,uptime)=>{
        const scale=effect=>Math.max(0,Math.floor((value+o.exposureExtra)*
          (1+(o.exposureEffect+effect+local)/100)*debuffs.exposureScale))*uptime;
        if (type==="Fire" || type==="Elemental") out.fire=Math.max(out.fire,scale(o.exposureEffectFire));
        if (type==="Cold" || type==="Elemental") out.cold=Math.max(out.cold,scale(o.exposureEffectCold));
        if (type==="Lightning" || type==="Elemental") out.lightning=Math.max(out.lightning,scale(o.exposureEffectLightning));
      };
      if (mech.exposurePresence || (expUp && !sources)) apply("Elemental",30,0,mech.exposurePresence?1:expUp);
      if (sources) for (const [type,value,local] of sources) apply(type,value,local,1);
    }
    out.fire+=curse;
    out.cold+=curse+(mech.frozenColdResPenalty||0)+o.exposureCold;
    out.lightning+=curse;
    out.chaos=debuffs.chaos+(mech.curseChaosResPen||0)*(debuffs.curses.length?1:stateUptime(st.enemyCursed));
    return out;
  }

  function shockCount(mech,sc,cfg) {
    return mech.twoShocks?Math.max(0,Math.min(2,Math.floor(sc.shockStacks??cfg?.ShockStacks??1))):1;
  }
  function shockMagnitude(mult,cfg) {
    return Math.min(POE2_AILMENT_CONST.SHOCK_MAX,Math.max(POE2_AILMENT_CONST.BASE_SHOCK_MAGNITUDE*mult,
      cfg?.conditionEnemyShocked ? cfg.conditionShockEffect||0 : 0));
  }

  function minionActor(name,idx,build,agg,d,options,level,quality=0) {
    const base=AtlasBuildContext.minionAction(name,build,idx);
    if (!base) return null;
    const o=agg.offense,sc=options.scenario||{},b=d.budget;
    const reserved=idx==null?null:b?.breakdown.find(x=>x.idx===idx);
    const links=d.links?.minions?.[idx];
    const inc=k=>links?.inc[k]||0, more=k=>links?.more[k]??1;
    level=Math.max(1,Math.min(40,reserved?.minionLevel??(level+(links?.level||0))));
    const stats=base.levels[level-1],curve=loopData.getGemCurve(name);
    const requested=sc.minionCounts?.[idx]??sc.minionCounts?.[name]??build.skillMeta?.[idx]?.count;
    const limit=name==="Skeletal Warrior"?2:name==="Raging Spirits"?10+Math.floor(quality/10):name==="Raise Zombie"?10:
      name==="Unearth"?curve.levels[level].extraStats.base_number_of_skeletal_constructs_allowed:
      name==="Summon Infernal Hound" && agg.mechanics.loyalPack?3:1;
    const active=idx==null || agg.buildContext.groups.some(g=>g.idx===idx && g.name===name);
    // The PoB main minion action is a per-command comparison. Tree
    // ownership alone supplies no command rate to a steady-state rotation.
    const count=!active || base.command && !sc.commandRates?.[name] ? 0 : reserved?.count ?? (reserved && b.overBudget ? 0 :
      Math.max(0,Math.min(limit,Math.floor(requested??(name==="Summon Infernal Hound" || name==="Skeletal Warrior"?limit:1)))));
    const presence=sc.minionsInPresence!==false;
    const mod=key=>(o["minion"+key]||0)+(presence?o["presence"+key]||0:0)-
      (!presence && !key?o.allyDamage||0:0);
    const offering=agg.buildContext?.offerings?.find(x=>x.name==="Pain Offering" && x.active);
    const spell=base.command || /Mage|Cleric/.test(name);
    const sharedWeapon=presence && !spell && agg.mechanics.watch && getEquippedWeapon(build,agg.set,options).mainHand;
    const speed=mod("Speed")+mod(spell?"Cast":"AttackSpeed")+(offering?.speed||0);
    const rate=base.command && base.rate<1?base.rate:base.rate*Math.max(0,1+(speed+inc("speed"))/100)*more("speed");
    const crit=links?.noCrit?0:Math.min(100,(base.crit+mod("BaseCrit"))*(1+(mod("Crit")+inc("crit"))/100)*more("crit"));
    const bonus=(1+(mod("Bonus")+inc("bonus")+(base.skill==="Sandblast"?50:0))/100)*more("bonus")+d.debuffs.crit/100;
    const q=key=>Math.floor(quality*(curve.qualityStats?.find(x=>x.stat===key)?.perQuality||0));
    // The base table already excludes Life converted to ES. Apply the
    // same Data/Minions.lua conversion to flat additions before scaling.
    const lifeShare=/^Skeletal (?:Storm Mage|Frost Mage|Cleric)$/.test(name)?.85:name==="Skeletal Arsonist"?.9:1;
    const life=Math.round((stats[0]+mod("FlatLife")*lifeShare)*(1+(mod("Life")+inc("life"))/100)*more("life")*(1+q("active_skill_minion_life_+%_final")/100));
    const resists={};
    const ranges={};
    const totals=[0,0];
    let hit=0;
    const st={...agg.playstyle?.states};
    const cfg=build.pobConfig;
    if (cfg?.conditionEnemyShocked!=null) st.enemyShocked=cfg.conditionEnemyShocked;
    if (cfg?.multiplierWitheredStackCount!=null) st.witherStacks=cfg.multiplierWitheredStackCount;
    Object.assign(st,build.pinnedStates,agg.playstyle?.pinnedStates,options.pinnedStates,sc.pinnedStates,sc.states);
    const mech=agg.mechanics;
    const enemyArmour=Math.max(0,(options.enemyArmour??MONSTER_ARMOUR_TABLE[(options.enemyLevel||d.enemyLevel||80)-1])-d.debuffs.armour);
    const amount=Math.max(0,sc.armourBreakAmount??build.pobConfig?.multiplierArmourBreak??0);
    const broken=amount?0:stateUptime(st.enemyArmourBroken);
    const armour=enemyArmourAfterBreak(enemyArmour,amount,broken,mech);
    // CalcPerform applies Fully Broken Armour to the shared enemy once
    // per actor. Only the player's application inherits the player's effect.
    const effBrokenArmour=broken*BROKEN_ARMOUR_TAKEN*(2+(o.incBrokenArmourEffect||0)/100);
    const mapping=agg.playstyle?.target==="mapping";
    const expByType=enemyExposure({},o,mech,d.debuffs,st,stateUptime(st.enemyExposed));
    let shock=0;
    if (st.enemyShocked) {
      let mult=1+((o.shockMag||0)+(o.nonDamagingAilmentMag||0)+(o.ailmentMag||0))/100;
      for (const m of o.more) if (m.scope==="shock_mag" || m.scope==="non_damaging_ailment_mag" || m.scope==="ailment_mag")
        mult*=Math.max(.05,1+m.value/100);
      shock=stateUptime(st.enemyShocked)*Math.floor(shockMagnitude(mult,cfg)+1e-9)*shockCount(mech,sc,cfg)/100;
    }
    // In 1.0 Withered normally affects only DoT. Chaos hits need the
    // separate WitheredAddsChaosHitDamageTaken flag (CalcPerform).
    const wither=mech.witheredHits ? Math.min(10,Math.max(0,Number(st.witherStacks)||0))*.05 : 0;
    for (const type of DAMAGE_TYPES) {
      if (type!=="physical") {
        const innate=type==="lightning" && name==="Skeletal Storm Mage" || type==="cold" && name==="Skeletal Frost Mage" ||
          type==="fire" && /Arsonist|Infernal Hound/.test(name);
        resists[type]=Math.min(75+mod(type+"Cap"),(innate?50:0)+mod(type==="chaos"?"ChaosResist":"Ele")+mod(type+"Res"));
      }
      const index=base.types.indexOf(type);
      const range=["Min","Max"].map((end,i)=>{
        const flat=t=>base.added*((sharedWeapon?Math.round(sharedWeapon.damage[t][end.toLowerCase()]*.25):0)+mod(t+end)+mod(t+(spell?"spells":"attacks")+end)+(links?.flat[t+end]||0));
        // Fire Bomb converts 70% before scaling. Recombine its two stored
        // ranges to avoid rounding a second time on the physical remainder.
        if (name==="Skeletal Arsonist" && (type==="physical" || type==="fire")) {
          const phys=stats[1+i]+stats[3+i]+flat("physical");
          return type==="physical"?phys*.3:phys*.7+flat("fire");
        }
        return (index<0?0:stats[1+2*index+i])+flat(type);
      });
      totals[0]+=range[0];totals[1]+=range[1];
      ranges[type]=range;
    }
    const flow=options._fast || options._screening?null:actorFlow();
    const damage=mod("")+mod(spell?"Spell":"Attack")+(offering?.damage||0)+inc("damage");
    const scoped=key=>mod(key)+(spell?0:mod(key+"WithAttacks"));
    const uniqueMore=base.skill==="Sandblast" && !mapping ? 1.4 : 1;
    const common=uniqueMore*more("damage")*(1+q("active_skill_minion_damage_+%_final")/100);
    for (const type of DAMAGE_TYPES) {
      const ele=type!=="physical" && type!=="chaos";
      const increase=damage+scoped(type[0].toUpperCase()+type.slice(1))+inc(type)+(ele?scoped("Elemental")+inc("elemental"):0);
      const factor=common*more(type)*(ele?more("elemental"):1)*Math.max(0,1+increase/100);
      const extra=(mod("Extra"+type)+(links?.extra[type]||0)+(type==="chaos" && presence?d.witch.unholy:0))/100;
      const avg=ranges[type].reduce((v,n,i)=>v+Math.round((n+totals[i]*extra)*factor*(type==="physical" && i?more("maxPhysical"):1)),0)/2;
      const key=flowKey(type);
      if (flow) {
        flow.base[key]=(ranges[type][0]+ranges[type][1])/2;
        flow.gained[key]=(totals[0]+totals[1])*extra/2;
        flow.extraAs[key]=flow.base[key]+flow.gained[key];
        flow.scaled[key]=avg;
      }
      if (!avg || base.skill==="Heal Buff") continue;
      const imported=mapping===(cfg?.enemyIsBoss==="None") ? cfg?.[enemyResistKeys[type]] : undefined;
      const resist=type==="lightning" && agg.buildContext?.squire?.lightning!=null ? agg.buildContext.squire.lightning :
        (options.enemyResist?.[type]??imported??(type==="chaos"?0:mapping?15:30))-expByType[type];
      const takenMult=1+shock+(type==="physical"?effBrokenArmour:type==="chaos"?wither:0);
      const taken=n=>n*takenMult*(1-(type==="physical"?Math.min(.75,armour/(Math.abs(armour)+10*n)):resist/100));
      const value=taken(avg)*(1-crit/100)+taken(avg*(1+bonus))*crit/100;
      hit+=value;
      if (flow) flow.mitigated[key]=value*rate*count;
    }
    const unitDps=hit*rate;
    const totalDps=base.command?hit*count*Math.min(rate,Math.max(0,sc.commandRates?.[name]||0)):unitDps*count;
    if (flow) {
      flow.outputs.hitDps=Math.round(+totalDps.toFixed(2));
      flow.outputs.hitByType=displayDpsParts(flow.mitigated,flow.outputs.hitDps);
    }
    return {name,idx,damageFlow:flow,skill:base.skill,level,life,resists,rate,crit,bonus,unitDps,count,totalDps,
      spiritPerUnit:reserved?.perUnit||0,spirit:reserved?.total||0,requested,enabled:count>0};
  }

  // Unconditional, non-weapon gear text is identical on many tree paths.
  // Cache only grammar misses. Conditional and hand-local clauses, and the
  // IR pass above the legacy fallback, still run against the current build.
  const legacyGearMisses=new Set();
  function parseModifier(entry, buckets, stripCond = false, scale = 1) {
    // Equipment suffixes repeat on every structural candidate. Flat
    // additions have no conditions or conversions. Preserve hand-local
    // accuracy and all special cases in the general parser.
    if (!stripCond && !entry.weaponHand && entry.text[0]==="+" && scale===1) {
      const flat=flatModifier(entry.text.toLowerCase(),entry,buckets.defence,buckets.utility,1);
      if (flat) return flat;
    }
    const lower=entry.text.toLowerCase();
    if (/^(?:you )?cannot recover energy shield to above (?:armour|evasion rating)$/.test(lower)) {
      buckets.mechanics[lower.endsWith("armour")?"armourEsCap":"evasionEsCap"]=true;
      return "defence";
    }
    if (/^\d+% increased energy shield from equipped focus$/.test(lower)) {
      buckets.defence.focusEsInc+=parseInt(lower)*scale;
      return "defence";
    }
    const flag=directRules.get(lower);
    let roll;
    if (lower.startsWith("gain ") && (roll=lower.match(/^gain (\d+)% of maximum (life|mana) as extra maximum energy shield$/))) {
      const key=roll[2]+"GainEs";
      buckets.defence[key]=(buckets.defence[key]||0)+Number(roll[1]);
      return "defence";
    }
    if (lower.endsWith("converted to energy shield") && (roll=lower.match(/^(\d+)% of maximum life converted to energy shield$/))) {
      buckets.defence.lifeToEs=Number(roll[1]);
      return "defence";
    }
    if (lower.startsWith("your ") && (roll=lower.match(/^your critical damage bonus is (\d+)%$/))) {
      buckets.mechanics.fixedCritBonus=Number(roll[1])/100;
      return "offense";
    }
    if (lower.startsWith("skills ") && (roll=lower.match(/^skills have (-[\d.]+) seconds to cooldown$/))) {
      buckets.utility.cooldownFlat=Number(roll[1]);
      return "utility";
    }
    if (lower.endsWith("and energy shield") && (roll=lower.match(/^(\d+)% (increased|reduced) global armour, evasion and energy shield$/))) {
      buckets.defence.allDefencesPct+=(roll[2]==="reduced"?-1:1)*Number(roll[1]);
      return "defence";
    }
    if (flag==="wildsurge") buckets.utility.wildsurge=true;
    if (flag) { buckets.mechanics[flag]=true; return "utility"; }
    const exposure=entry.text.match(/^(?:(?:[1-9]\d*% chance to )?inflict (Fire|Cold|Lightning) Exposure on Hit|Nearby Enemies have (Fire|Cold|Lightning) Exposure)$/i);
    if (exposure) {
      const raw=exposure[1]||exposure[2], type=raw[0].toUpperCase()+raw.slice(1).toLowerCase();
      buckets.mechanics[(exposure[2]?"nearby":"expose")+type]=true;
      return "offense";
    }
    if (entry.text==="Gain 10% of Damage as Extra Damage of a random Element") {
      for (const type of ["fire","cold","lightning"]) buckets.offense.extra[type]+=10/3;
      return "offense";
    }
    if (unsupportedLucky(entry.text)) return null;
    if (applyModIrEffects(entry, buckets, scale)) return "offense";
    // The include-conditional preview may assume a known predicate is on.
    // It must never turn an unknown suffix into an unconditional effect.
    if (stripCond && /attack speed (?:with|while)|damage as extra/i.test(entry.text)) {
      const clause = evaluateConditionClause(entry.text.toLowerCase(), defaultPlaystyle(), null, true);
      if (!clause.matched) return null;
      const core = { ...entry, original:entry.text, text:clause.core };
      return applyModIrEffects(core, buckets, scale) ? "offense" : parseLegacyModifier(core, buckets, false, scale);
    }
    if (entry.source==="gear" && !entry.weaponHand && !stripCond && scale===1 && !entry.original) {
      if (legacyGearMisses.has(entry.text)) return null;
      const result=parseLegacyModifier(entry,buckets);
      if (!result) {
        if (legacyGearMisses.size>=4096) legacyGearMisses.clear();
        legacyGearMisses.add(entry.text);
      }
      return result;
    }
    return parseLegacyModifier(entry, buckets, stripCond, scale);
  }

  function shadowCompareModifier(text) {
    const legacy = emptyBuckets(), current = emptyBuckets();
    const entry = { text, source:"probe" };
    const handled = applyModIrEffects(entry, current, 1);
    parseLegacyModifier(entry, legacy);
    const effects = current.offense.irEffects;
    const same = JSON.stringify({ ...current.offense, irEffects:[] }) === JSON.stringify(legacy.offense);
    return { handled, effects, same, current:current.offense, legacy:legacy.offense };
  }

  // Resolve exact flat stats before the longer mechanic and condition
  // checks. These lines dominate equipment on repeated passive previews.
  function flatModifier(s,entry,d,u,k) {
    let m;
    m = s.match(/^([+-]?\d+(?:\.\d+)?)(%?) to (.+)$/);
    if (m) {
      const val = +m[1] * k;
      const pct = m[2] === "%";
      const rest = m[3];
      if (pct) {
        if (rest === "fire resistance") {
          d.resFire += val;
          return "defence";
        }
        if (rest === "cold resistance") {
          d.resCold += val;
          return "defence";
        }
        if (rest === "lightning resistance") {
          d.resLightning += val;
          return "defence";
        }
        if (rest === "chaos resistance") {
          d.resChaos += val;
          return "defence";
        }
        if (rest === "all elemental resistances") {
          d.resAllEle += val;
          return "defence";
        }
        if (rest === "maximum fire resistance") {
          d.maxResFire += val;
          // Keep FireResistMax separate from shared ElementalResistMax
          // for conversion, while retaining the aggregate for stat rows.
          d.maxResFireOnly += val;
          return "defence";
        }
        if (rest === "maximum cold resistance") {
          d.maxResCold += val;
          return "defence";
        }
        if (rest === "maximum lightning resistance") {
          d.maxResLightning += val;
          return "defence";
        }
        if (rest === "maximum chaos resistance") {
          d.maxResChaos += val;
          return "defence";
        }
        if (rest === "all maximum elemental resistances") {
          d.maxResFire += val;
          d.maxResCold += val;
          d.maxResLightning += val;
          return "defence";
        }
        if (rest === "fire and cold resistances") {
          d.resFire += val;
          d.resCold += val;
          return "defence";
        }
        if (rest === "fire and lightning resistances") {
          d.resFire += val;
          d.resLightning += val;
          return "defence";
        }
        if (rest === "cold and lightning resistances") {
          d.resCold += val;
          d.resLightning += val;
          return "defence";
        }
        if (rest === "block chance") {
          d.blockChanceFlat += val;
          return "defence";
        }
        if (rest === "maximum block chance") {
          d.maxBlockChance += val;
          return "defence";
        }
      } else {
        if (rest === "deflection rating") {
          d.deflectionRatingFlat += val;
          return "defence";
        }
        if (rest === "maximum life") {
          d.lifeFlat += val;
          return "defence";
        }
        if (rest === "armour") {
          d.armourFlat += val;
          return "defence";
        }
        if (rest === "evasion rating") {
          d.evasionFlat += val;
          return "defence";
        }
        if (rest === "maximum energy shield") {
          d.esFlat += val;
          return "defence";
        }
        if (rest === "strength") {
          u.str += val;
          return "utility";
        }
        if (rest === "dexterity") {
          u.dex += val;
          return "utility";
        }
        if (rest === "intelligence") {
          u.int += val;
          return "utility";
        }
        if (rest === "all attributes") {
          u.allAttr += val;
          return "utility";
        }
        if (rest === "any attribute") {
          u.anyAttr += val;
          return "utility";
        }
        if (rest === "strength and dexterity") {
          u.str += val;
          u.dex += val;
          return "utility";
        }
        if (rest === "strength and intelligence") {
          u.str += val;
          u.int += val;
          return "utility";
        }
        if (rest === "dexterity and intelligence") {
          u.dex += val;
          u.int += val;
          return "utility";
        }
        if (rest === "maximum mana") {
          u.manaFlat += val;
          return "utility";
        }
        if (rest === "spirit") {
          u.spiritFlat += val;
          if (entry.source === "gear") u.gearSpirit += val;
          return "utility";
        }
        if (rest === "accuracy rating" || rest === "global accuracy rating") {
          u.accuracyFlat += val;
          return "utility";
        }
        if (rest === "maximum rage") {
          u.maxRage += val;
          return "utility";
        }
        if (rest === "maximum power charges") {
          u.maxPowerCharges += val;
          return "utility";
        }
        if (rest === "maximum frenzy charges") {
          u.maxFrenzyCharges += val;
          return "utility";
        }
        if (rest === "maximum endurance charges") {
          u.maxEnduranceCharges += val;
          return "utility";
        }
      }
    }
  }

  // Scope clauses individually so grants, penalties, and coloured bonuses
  // remain distinguishable in the audit and in source attribution.
  const ascendancyRules = new Map([
    ["grants skill: virtuous barrier","virtuousBarrier"],
    ["you have stolen sight while a blinded enemy is in your presence","stolenSight"],
    ["50% less armour and evasion rating", "wardPenalty"],
    ["grants skill: sorcery ward", "sorceryWard"],
    ["sorcery ward's barrier can also take physical and chaos damage from hits", "ablution"],
    ["culling strike", "cull"],
    ["enemies regain 10% of concentration every second if they haven't lost concentration in the past 5 seconds", "concentrationRecovery"],
    ["enemies have maximum concentration equal to 30% of their maximum life", "concentrationLife"],
    ["break enemy concentration on hit equal to 100% of damage dealt", "witchbane"],
    ["deal up to 40% more damage to enemies based on their missing concentration", "noMercy"],
    ["decimating strike", "decimate"],
    ["10% chance for enemies you kill to explode, dealing 100%", "zealous"],
    ["blue: skills have 30% less cost", "blueCost"],
    ["red: hits against you have no critical damage bonus", "redCrit"],
    ["green: 40% less movement speed penalty from using skills while moving", "greenMovement"],
    ["+1% to maximum lightning resistance per 3 green support gems socketed", "lightningInfusion"],
    ["+1% to maximum cold resistance per 3 blue support gems socketed", "coldInfusion"],
    ["+1% to maximum fire resistance per 3 red support gems socketed", "fireInfusion"],
    ["skills have 20% increased critical hit chance per connected blue support gem", "blueCrit"],
    ["skills deal 20% increased damage per connected red support gem", "redDamage"],
    ["skills have 6% increased skill speed per connected green support gem", "greenSpeed"],
    ["gem quality grants socketed skills an additional effect", "advancedQuality"],
    ["gain deflection rating equal to 20% of armour", "armourDeflection"],
    ["gain 100% of evasion rating as extra ailment threshold", "evasionThreshold"],
    ["maximum chance to evade is 50%", "evadeCap"],
    ["defend with 200% of armour", "stayLight"],
    ["enemies have an accuracy penalty against you based on distance", "distanceAccuracy"],
    ["maximum physical damage reduction is 50%", "pdrCap"],
    ["to 25% of your main hand weapon's damage", "watch"],
    ["40% more immobilisation buildup", "immobilise"],
    ["banners gain 5 glory per second", "bannerGlory"],
    ["skills can store up to double their maximum glory", "doubleGlory"],
    ["non-instant skills with cooldowns have +1 cooldown use", "expertPlanning"],
    ["non-persistent area fire skills are detonators", "fireDetonator"],
    ["skills detonated by detonators deal 20% more damage", "leaveNoTrace"],
    ["+2 to maximum runic ward per 5 energy shield on equipped body armour", "forgeEs"],
    ["+1 to maximum runic ward per 5 armour and evasion on equipped body armour", "forgeArmour"],
    ["chosen skill has 100% increased runic ward cost efficiency and no base reservation", "forgeSkill"],
    ["20% of damage from hits is taken from your nearest shade's life before you", "scapegoat"],
    ["non-necrotic poison you inflict has 50% chance to be re-inflicted as necrotic poison after expiring, with an unscalable duration of 16 seconds", "necrotic"],
    ["cannot inflict non-necrotic poison on targets already inflicted with non-necrotic poison", "lethalVenom"],
    ["chaos area damage dealt when extracting impales inflicts neurotoxin", "neurotoxin"],
    ["impales inflicted are spectral", "spectralImpales"],
    ["100 passive skill points become weapon set skill points", "weaponMaster"],
    ["20% increased damage with ambushing skills", "ambush"],
    ["4% increased movement speed while in stealth", "stealthMovement"],
    ["enemies within 10 metres have 15% reduced stealth detection range", "stealthDetection"],
    ["skills that consume darkness count as consuming 8% increased amount of darkness", "darknessEffect"],
    ["regenerate 3 darkness per second", "darkFortune"],
    ["darkness remnants you create also grant 5 shadowcloak", "shadowcloak"],
    ["shades have 20% increased maximum life", "shadeLife"],
    ["banner skills have 16% increased area of effect", "bannerArea"],
    ["trigger dart traps when one of your hazards detonate", "dartTraps"],
    ["pinned enemies cannot perform actions", "pinLock"],
    ["totems you place grant embankment auras", "embankment"],
    ["gain 1 killstreak per power of slain enemies", "killstreak"],
    ["gain 1 reaper's touch per power of slain rare or unique enemies", "reaper"],
    ["+2 to level of all skills with a strength requirement", "implantStr"],
    ["+2 to level of all skills with a dexterity requirement", "implantDex"],
    ["+2 to level of all skills with an intelligence requirement", "implantInt"],
    ["deflected hits do not break stealth", "veil"],
    ["deflect all hits while in stealth", "elusiveShade"],
  ]);

  function parseLegacyModifier(entry, buckets, stripCond = false, scale = 1) {
    const raw = entry.text.trim();
    const rawLow = raw.toLowerCase();
    const s = stripCond ? stripCondition(rawLow) : rawLow;
    const o = buckets.offense;
    const d = buckets.defence;
    const u = buckets.utility;
    const mech = buckets.mechanics;
    const k = Number.isFinite(scale) ? scale : 1;
    if (k === 0) return null;
    const ascRule=ascendancyRules.get(s);
    if (ascRule) {
      mech[ascRule]=true;
      return classifyCategory(s);
    }
    if (s==="20% less attributes") {u.lessAttributes=true;return "utility";}
    if (s==="inherent bonuses gained from attributes are doubled") {u.doubledAttributes=true;return "utility";}
    if (s==="attribute requirements of gems can be satisified by your highest attribute") {u.adaptive=true;return "utility";}
    if (s==="+2% to quality of all skills") {u.skillQuality=(u.skillQuality||0)+2*k;return "utility";}
    if (s==="skills used by totems have 30% more skill speed") {mech.cannons=true;return "offense";}
    if (s==="20% increased hazard damage") {o.hazard=(o.hazard||0)+20*k;return "offense";}
    if (s==="detonator skills have 10% increased area of effect") {u.detonatorArea=(u.detonatorArea||0)+10*k;return "utility";}
    if (s==="5% increased maximum runic ward") {d.wardPct=(d.wardPct||0)+5*k;return "defence";}
    if (/^\+\d+ to maximum runic ward$/.test(s)) {d.wardFlat=(d.wardFlat||0)+parseInt(s)*k;return "defence";}
    if (/^loads? (?:an|\d+) additional bolts?$/.test(s)) {o.extraBolts=(o.extraBolts||0)+(parseInt(s.split(" ")[1])||1)*k;return "offense";}
    if (/^\d+% increased reload speed$/.test(s)) {o.crossbowReloadSpeed+=parseInt(s)*k;return "offense";}
    if (/^\d+% chance to not expend ammunition$/.test(s)) {o.saveBolt=(o.saveBolt||0)+parseInt(s)*k;return "offense";}
    if (/^\d+% chance when you reload a crossbow to be immediate$/.test(s)) {o.instantReload=(o.instantReload||0)+parseInt(s)*k;return "offense";}
    // Classes/Item.lua scopes unqualified weapon accuracy (including
    // implicits) to that hand. Global lines continue through normal parsing.
    if (entry.weaponHand && /^(?:[+-]?\d+ to accuracy rating|\d+% (?:increased|reduced|more|less) accuracy rating|hits (?:can't|cannot) be evaded|always hits|has no accuracy penalty from range)$/.test(s)) {
      const hands = mech.handAccuracy ||= {};
      const hand = hands[entry.weaponHand] ||= { flat: 0, inc: 0, more: 1 };
      if (s.includes(" to ")) hand.flat += parseFloat(s) * k;
      else if (s.includes("%")) {
        const value = parseFloat(s) * k * (/reduced|less/.test(s) ? -1 : 1);
        if (/more|less/.test(s)) hand.more *= 1 + value / 100;
        else hand.inc += value;
      } else if (s.includes("penalty")) hand.noPenalty = true;
      else hand.alwaysHits = true;
      return "utility";
    }
    if (s[0]==="+" || s.includes(" to ")) {
      const flat=flatModifier(s,entry,d,u,k);
      if (flat) return flat;
    }
    if (rawLow==="30% increased maximum energy shield if you've consumed a power charge recently") {
      mech.consumedPowerEs=true;
      return "defence";
    }
    if (witchRules.has(rawLow) || /^(?:minions |allies in your presence |you can apply an additional mark|\+\d+ to level of all minion|\d+% of (?:cold damage|lightning damage|life loss)|\d+% (?:increased|reduced) (?:mark|effect of your marks))/.test(rawLow)) {
      const kind=witchModifier(rawLow,buckets,k);
      if (kind) return kind;
    }
    if (entry.nodeId===25520 || entry.nodeId===59387 || entry.nodeId===63451 && rawLow.startsWith("gain an endurance"))
      return "utility";
    if (/totem|grenade|offering/.test(rawLow)) {
      const n=Number(rawLow.match(/\d+/)?.[0])*(rawLow.includes("reduced")?-1:1)*k;
      if (/^offering skills have \d+% increased buff effect$/.test(rawLow)) {u.offeringEffect+=n;return "utility";}
      if (/^\d+% (increased|reduced) grenade detonation time$/.test(rawLow)) {u.grenadeDetonation+=n;return "utility";}
      if (/^\d+% increased cooldown recovery rate for grenade skills$/.test(rawLow)) {u.grenadeCdr+=n;return "utility";}
      if (/^grenade skills have \+\d+ cooldown use/.test(rawLow)) {u.grenadeUses+=n;return "utility";}
      if (/^\d+% (increased|reduced) grenade damage$/.test(rawLow)) {o.grenadeDamage+=n;return "offense";}
      if (/^spells cast by totems have \d+% increased cast speed$/.test(rawLow)) {o.totemCast+=n;return "offense";}
      if (/^attacks used by totems have \d+% increased attack speed$/.test(rawLow)) {o.totemAttack+=n;return "offense";}
      if (/^\+\d+ to ballista totem limit$/.test(rawLow)) {u.ballistaLimit+=n;return "utility";}
      if (/^\+\d+ to maximum number of summoned totems which use melee attacks$/.test(rawLow)) {u.meleeTotems+=n;return "utility";}
      if (/^\+\d+ to maximum number of summoned totems$/.test(rawLow)) {u.extraTotems+=n;return "utility";}
      if (entry.nodeId===45202 || rawLow==="your totem limit is doubled") {mech.ancestralBond=true;return "utility";}
    }
    // Grants and timed buffs are applied exactly once by build-context.
    if (raw.startsWith("Grants Skill: ")) {
      // Presence of a skill source is separate from simulating the skill.
      // Only suppress the missing-effect warning for modeled context grants.
      const name = raw.slice("Grants Skill: ".length);
      const modeled = AtlasBuildContext.isCompanion(name) ||
        /^(?:Honourbound Blade|Liberator's Chariot|Bloodied Blade|Sand Scour|Gladiator's Prowess|Ready Stance|Parry)$| (?:Banner|Standard)$/.test(name) ||
        loopData?.getGemCurve(name)?.skillTypes?.includes("CreatesMinion");
      return modeled ? "utility" : null;
    }
    let m;

    if (/flask|charm/.test(rawLow) && AtlasBuildContext.consumableMod(rawLow,mech)) return "utility";
    const rangedKey=AtlasBuildContext.rangedRule.get(rawLow);
    if (rangedKey) {
      if (rangedKey==="extraProjectile") mech.projectiles=(mech.projectiles||0)+1;
      else mech[rangedKey]=true;
      return "utility";
    }
    if ((m=rawLow.match(/^(\d+)% increased bonuses gained from equipped (quiver|rings and amulets|rings|amulet)$/))) {
      if (m[2]==="quiver") mech.quiverEffect=(mech.quiverEffect||0)+ +m[1];
      if (m[2].includes("rings")) mech.ringEffect=(mech.ringEffect||0)+ +m[1];
      if (m[2].includes("amulet")) mech.amuletEffect=(mech.amuletEffect||0)+ +m[1];
      return "utility";
    }
    if ((m=rawLow.match(/^projectiles deal (\d+)% more hit damage to targets in the first ([\d.]+) metres .* reach (\d+)% after (\d+) metres$/))) {
      mech.ramp={start:+m[2]*10,end:+m[4]*10,near:+m[1],far:+m[3]};
      return "offense";
    }
    if ((m=rawLow.match(/^(?:(bow attacks|skills|attacks|this weapon) (?:fire|fires) |adds |fires )?(an|\d+) additional (arrow|projectile)s?$/))) {
      const field=m[3]==="arrow" || m[1]==="bow attacks" ? "arrows" : m[1]==="attacks" ? "attackProjectiles" : "projectiles";
      mech[field]=(mech[field]||0)+(+m[2]||1);
      return "utility";
    }
    if ((m=rawLow.match(/^(bow attacks have )?\+(\d+)% surpassing chance to fire an additional (projectile|arrow)$/))) {
      const field=m[1]||m[3]==="arrow" ? "arrows":"projectiles";
      mech[field]=(mech[field]||0)+ +m[2]/100;
      return "utility";
    }
    if ((m=rawLow.match(/^projectiles (pierce|chain|split towards) \+?(an additional|\d+)(?: additional)? (?:times?|targets?)$/))) {
      mech[m[1]]=(mech[m[1]]||0)+(+m[2]||1); return "utility";
    }
    if (rawLow==="projectiles fork" || rawLow==="projectiles pierce all targets") {
      mech[rawLow==="projectiles fork"?"fork":"pierceAll"]=true;return "utility";
    }
    if ((m=rawLow.match(/^\+([\d.]+)% to (?:global )?critical hit chance$/))) {
      o.baseCritFlat=(o.baseCritFlat||0)+ +m[1]*k; return "offense";
    }
    // Smith ItemCondition applies to the payload, including resource modifiers.
    // Keep the original line and its gate in the receipt.
    if (rawLow.startsWith("body armour grants ")) {
      const payload = raw.slice("Body Armour grants ".length);
      return parseModifier({ ...entry, text: payload }, buckets, false, k);
    }
    // CalcDefence sums BlockEffect across the shield and Turtle Charm.
    if ((m = rawLow.match(/^you take (\d+(?:\.\d+)?)% of damage from blocked hits$/))) {
      d.blockedTaken = Math.min(1, (d.blockedTaken || 0) + Number(m[1]) * k / 100);
      return "defence";
    }
    switch (rawLow) {
      case "50% increased effect of small passive skills":
        mech.smallPassiveEffect = 50; return "utility";
      case "50% more armour from equipped body armour":
        mech.bodyArmourMore = .5; return "defence";
      case "15% more maximum life":
        mech.lifeMore = .15; return "defence";
      case "slam skills have 8% increased area of effect":
        o.slamArea = (o.slamArea || 0) + 8*k; return "offense";
      case "your hits are crushing blows":
        mech.crushingBlows = true; return "offense";
      case "every third slam skill that doesn't create fissures which you use yourself causes 3 additional aftershocks ahead and to each side of the initial area":
        mech.mountainSplitter = true; return "offense";
      case "you can break enemy armour to below 0":
        mech.breakBelowZero = true; return "offense";
      case "maximum block chance is 75%":
        mech.blockCap = .75; return "defence";
      case "gain a stack of jade every second":
        mech.jade = true; return "defence";
      case "warcries do not expend their cooldown when used":
        mech.freeWarcry = true; return "utility";
      case "warcries explode corpses dealing 25% of their life as physical damage":
        mech.corpseLifePct = 25; return "offense";

      case "trigger ancestral spirits when you summon a totem":
        mech.ancestralSpirits = true; return "utility";
      case "30% of damage from hits is taken from your nearest totem's life before you":
        d.totemDiversion = 30; return "defence";
      case "can only use a normal body armour":
        mech.normalBodyOnly = true; return "utility";
      case "+200 to armour for each connected notable passive skill allocated":
        mech.armourPerForge = 200; return "defence";
      case "modifiers to maximum fire resistance also grant maximum cold and lightning resistance":
        mech.forgedInFlame = true; return "defence";
      case "+100% of armour also applies to chaos damage":
        d.armourToChaos = 100; return "defence";
      case "unaffected by damaging ailments":
        mech.unaffectedDamagingAilments = true; return "defence";
    }
    if ((m=s.match(incomingCritReduction))) {
      mech.reduceCritExtraDamage=Math.min(100,(mech.reduceCritExtraDamage||0)+Number(m[1])*k);
      return "defence";
    }
    if (rawLow.startsWith("remnants ")) {
      if ((m=rawLow.match(/^remnants you create have (\d+)% increased effect$/))) {
        u.remnantEffect+=Number(m[1])*k;
        return "utility";
      }
      if ((m=rawLow.match(/^remnants can be collected from (\d+)% further away$/))) {
        u.remnantRange+=Number(m[1])*k;
        return "utility";
      }
    }
    if (rawLow.endsWith("evasion rating") && (m=rawLow.match(/^(\d+(?:\.\d+)?)% (more|less) evasion rating$/))) {
      mech.evasionMult=(mech.evasionMult ?? 1)*Math.max(0,1+(m[2]==="less"?-1:1)*Number(m[1])*k/100);
      return "defence";
    }
    const rule = AtlasBuildContext.monkRule.get(rawLow);
    if (rule) {
      mech[rule]=true;
      if (rule==="additionalCombo") o.extraComboChance+=100*k;
      if (rule==="immobilisation") {
        o.stunBuildup+=20*k;
        o.freezeBuildup+=20*k;
        o.pinBuildup+=20*k;
        o.electrocuteBuildup+=20*k;
      }
      return "utility";
    }
    const event = AtlasBuildContext.eventRule.get(s);
    if (event) {
      (u.duelistEvents ||= {})[event] = true;
      return "utility";
    }
    // Complete clauses only. Event inputs are evaluated per set after
    // aggregation, so an inactive window cannot leak into a passive preview.
    if ((m = s.match(/^martial weapons have (\d+)% reduced attribute requirements$/))) {
      u.weaponRequirements = (u.weaponRequirements || 0) + +m[1]*k;
      return "utility";
    }
    if ((m = s.match(/^parried(?: debuff)? lasts for an additional \+([\d.]+) seconds?$/))) {
      o.parryFlat = (o.parryFlat || 0) + +m[1]*k;
      return "offense";
    }
    if ((m = s.match(/^(?:recover (\d+) life when you block|(\d+) life gained when you block)$/))) {
      d.lifeOnBlock = (d.lifeOnBlock || 0) + Number(m[1] || m[2])*k;
      return "defence";
    }
    if ((m = s.match(/^gain added (fire|cold|lightning) attack damage equal to (\d+)% of thrown weapon's \1 damage$/))) {
      o.thrown = {type:m[1],pct:+m[2]}; return "offense";
    }
    switch (s) {
      case "20% less movement speed penalty from using skills while moving":
        u.movingPenaltyMult = .8; return "utility";
      case "base bleeding duration is 1 second":
        mech.bleedDurationBase = CRIMSON_BLEED_SECONDS; return "offense";
      case "cold damage from hits also contributes to flammability and ignite magnitudes":
        mech.coldCanIgnite = true; return "offense";
      case "physical damage with hits is lucky":
        mech.luckyPhysical = true; return "offense";
      case "targets you electrocute are shocked":
        mech.shockOnElectrocute = true; return "offense";
      case "lightning damage from hits contributes to electrocution buildup":
        mech.lightningCanElectrocute = true; return "offense";
      case "lightning damage from hits does not contribute to shock chance":
        mech.noLightningShock = true; return "offense";
      case "using a mana flask grants guard equal to 100% of flask's recovery amount for 4 seconds":
        d.manaFlaskGuard = 100; return "defence";
      case "life flasks applied to you grant guard for 4 seconds equal to 8% of the life recovery they apply":
        d.lifeFlaskGuard = 8; return "defence";
      case "recover energy shield equal to 2% of armour over 4 seconds when you block":
        d.esOnBlockPct = 2; return "defence";
      case "parried enemies take more spell damage instead of more attack damage":
        mech.parrySpells = true; return "offense";
      case "deflect hits you take if you haven't deflected recently":
        mech.firstDeflect = true; return "defence";
      case "deflecting grants a frenzy charge if you haven't deflected recently":
        mech.frenzyOnDeflect = true; return "utility";
      case "80% less amount of life leeched while on full life":
        d.fullLifeLeechLess = 80; return "defence";
      case "30% less effects of rage":
        o.lessRageEffect = 30; return "offense";
      case "prevent 0.5% of life loss from hits per rage, up to a maximum of 50%, then lose":
        mech.restraint = true; return "defence";
      case "that much life over 4 seconds":
        d.delaySeconds = 4; return "defence";
      case "attacks gain added physical damage equal to 15% of their life cost":
        o.lifeCostAsPhys = 15; return "offense";
      case "generate 1 glory when you kill an enemy":
        u.gloryOnKill = 1; return "utility";
      case "grants 1 passive skill point":
        u.extraPoints = (u.extraPoints || 0) + 1; return "utility";
      case "6 passive skill points become weapon set skill points":
        u.weaponSetPoints = 6; return "utility";
      case "gain an additional weapon set":
        u.extraWeaponSet = 1; return "utility";
      case "warcries empower an additional attack":
        u.extraEmpowered = (u.extraEmpowered || 0) + 1; return "utility";
    }
    const resource = loopData?.ir.resourceModifier(s);
    if (resource) {
      // Preserve existing numeric fields for comparisons and the Stats breakdown.
      const { stat, mode, actor, resource: pool } = resource;
      const value = resource.value * k;
      if (stat === "eldritchBattery") {
        mech.eldritchBattery = true;
        return "defence";
      }
      if (stat === "recoup" && pool === "all" && mode === "any") {
        d.lifeRecoup += value;
        d.manaRecoup += value;
        d.esRecoup += value;
        return "defence";
      }
      const legacy = actor === "all" && !resource.linked && ({
        recharge: mode === "inc" && pool === "es" && "esRechargeRate",
        start: mode === "inc" && pool === "es" && "esRechargeStart",
        regenFlat: mode === "base" && pool === "life" && "lifeRegenFlat",
        regenPct: mode === "base" && pool === "life" && "lifeRegenPct",
        regen: mode === "inc" && pool !== "life and mana" && pool + "RegenRate",
        recoup: mode === "any" && pool + "Recoup",
        leechAmount: mode === "inc" && pool + "Leech",
        costEfficiency: mode === "inc" && pool === "mana" && "manaCostEfficiency",
        cost: mode === "inc" && pool === "mana" && "manaCostPct",
      })[stat];
      if (legacy && Object.hasOwn(d, legacy)) { d[legacy] += value; return "defence"; }
      if (legacy && Object.hasOwn(u, legacy)) { u[legacy] += value; return "utility"; }
      u.resourceMods.push({ ...resource, value });
      return "utility";
    }
    if (loopData && /energy|glory|trigger|ancestral|reservation/.test(s)) {
      const mod = loopData.ir.triggerModifier(s);
      if (mod && mod.stat !== "triggerLink") {
        const key = mod.stat === "metaEnergyGain" ? "metaEnergy" : mod.stat === "gloryGeneration" ? "gloryGen" : mod.stat;
        if (key === "metaEnergyMore") u.metaEnergyMoreMult *= 1 + mod.value * k / 100;
        else u[key] += mod.value * k;
        return "utility";
      }
    }
    if (/banner|guard for|valour|damageable companion/.test(s)) {
      const knight = parseKnightModifier(s, d, u, k);
      if (knight) return knight;
    }
    if (s.includes("companion damage also apply to you")) {
      o.companionAppliesToYou = true;
      return "offense";
    }
    if (s.includes("accuracy")) {
      if ((m = s.match(/^(\d+)% (more|less) (?:global )?accuracy rating$/))) {
        u.accuracyMore *= 1 + (m[2] === "less" ? -1 : 1) * Number(m[1]) * k / 100;
        return "utility";
      }
      if ((m = s.match(/^(\d+)% (increased|reduced) penalty to accuracy rating at range$/))) {
        u.accuracyPenalty += (m[2] === "reduced" ? -1 : 1) * Number(m[1]) * k;
        return "utility";
      }
      if ((m = s.match(/^(\d+)% (increased|reduced) accuracy rating with (bows|spears|quarterstaves|swords|(?:one handed |two handed )?melee weapons)$/))) {
        o.gatedMods.push({ kind: "accuracy", weapon: m[3], value: (m[2] === "reduced" ? -1 : 1) * Number(m[1]) * k });
        return "offense";
      }
    }
    // Compound & specific skill-tag gated passive lines (e.g. "Shapeshift Slam Skills", "Mace Slam Skills", "Bow Skills")
    if (
      Array.isArray(o.gatedMods) &&
      (s.includes("skill") || s.includes("with ") || s.includes("shapeshift") || s.includes("aftershock"))
    ) {
      const afterM = s.match(/^(\d+(?:\.\d+)?)%\s+(?:surpassing\s+)?chance\s+for\s+(.+?)\s+skills?\b.*to cause an aftershock$/);
      if (afterM) {
        const reqTags = extractSkillTagGate(s);
        if (reqTags.length) {
          o.gatedMods.push({ reqTags, kind: "aftershock", selfOnly:s.includes("yourself"), value: +(Number(afterM[1]) * k).toFixed(3), label: entry.label });
          return "offense";
        }
      }
      const lineTags = extractSkillTagGate(s);
      const isCompoundOrSpecific =
        lineTags.length >= 2 || (lineTags.length === 1 && SPECIFIC_SINGLE_GATED_TAGS.has(lineTags[0]));
      if (isCompoundOrSpecific) {
        const dmgLead = s.match(/skills?\s+deal\s+(\d+(?:\.\d+)?)%\s+(increased|reduced|more|less)\s+(?:attack\s+|melee\s+|spell\s+|area\s+|hit\s+)?damage$/);
        const dmgTrail = s.match(/^(\d+(?:\.\d+)?)%\s+(increased|reduced|more|less)\s+(?:attack\s+|melee\s+|spell\s+|area\s+|hit\s+|physical\s+|fire\s+|cold\s+|lightning\s+|elemental\s+|chaos\s+)?damage\s+(?:with|for)\s+/);
        const spdM = s.match(/^(\d+(?:\.\d+)?)%\s+(increased|reduced)\s+(attack|cast|skill)\s+speed\s+(?:with|for)\s+/);
        const critCM = s.match(/^(\d+(?:\.\d+)?)%\s+(increased|reduced)\s+critical\s+(?:hit\s+|strike\s+)?chance\s+(?:with|for)\s+/);
        const critDM = s.match(/^(\d+(?:\.\d+)?)%\s+(increased|reduced)\s+critical\s+damage\s+bonus\s+(?:with|for)\s+/);
        const signOf = (w) => (w === "reduced" || w === "less" ? -1 : 1);
        if (dmgLead) {
          const val = Number(dmgLead[1]) * signOf(dmgLead[2]) * k;
          const kind = dmgLead[2] === "more" || dmgLead[2] === "less" ? "more" : "inc";
          o.gatedMods.push({ reqTags: lineTags, kind, value: +val.toFixed(3), label: entry.label });
          return "offense";
        }
        if (dmgTrail) {
          const val = Number(dmgTrail[1]) * signOf(dmgTrail[2]) * k;
          const kind = dmgTrail[2] === "more" || dmgTrail[2] === "less" ? "more" : "inc";
          o.gatedMods.push({ reqTags: lineTags, kind, value: +val.toFixed(3), label: entry.label });
          return "offense";
        }
        if (spdM) {
          const val = Number(spdM[1]) * signOf(spdM[2]) * k;
          const kind = spdM[3] === "attack" ? "attackSpeed" : spdM[3] === "cast" ? "castSpeed" : "skillSpeed";
          o.gatedMods.push({ reqTags: lineTags, kind, value: +val.toFixed(3), label: entry.label });
          return "offense";
        }
        if (critCM) {
          const val = Number(critCM[1]) * signOf(critCM[2]) * k;
          o.gatedMods.push({ reqTags: lineTags, kind: "critChance", value: +val.toFixed(3), label: entry.label });
          return "offense";
        }
        if (critDM) {
          const val = Number(critDM[1]) * signOf(critDM[2]) * k;
          o.gatedMods.push({ reqTags: lineTags, kind: "critDamage", value: +val.toFixed(3), label: entry.label });
          return "offense";
        }
      }
    }
    const c0 = rawLow.charCodeAt(0);
    if (c0 === 43 && rawLow.includes("poison") && (m = rawLow.match(/^\+(\d+) to maximum (?:number of )?poisons$/))) {
      o.maxPoisons += +m[1] * k;
      return "offense";
    }
    if (mech && c0 >= 97 && c0 <= 122 && !rawLow.startsWith("adds ")) {
      if (/^never deal critical hits$/.test(rawLow)) {
        mech.neverCrit = true;
        return "offense";
      }
      if (rawLow === "you have no accuracy penalty at distance") {
        mech.noAccuracyPenalty = true;
        return "offense";
      }
      // PoE 2 1.0 Resolute Technique doubles Accuracy and prevents crits.
      if (rawLow === "accuracy rating is doubled") {
        mech.doubleAccuracy = true;
        return "offense";
      }
      if ((m = rawLow.match(/^enemies have (\d+)% (increased|reduced) evasion(?: rating)?$/))) {
        mech.enemyEvasionPct += (m[2] === "reduced" ? -1 : 1) * Number(m[1]) * k;
        return "offense";
      }
      if (/^(?:your )?(?:hits|attacks) (?:can't|cannot) be evaded$/.test(rawLow)) {
        mech.cannotEvade = true;
        return "offense";
      }
      if (/^converts all evasion rating to armour$/.test(rawLow)) {
        mech.ironReflexes = true;
        return "defence";
      }
      if (/^maximum life (?:is|becomes) 1$/.test(rawLow) || /^immune to chaos damage\b/.test(rawLow)) {
        mech.chaosInoculation = true;
        return "defence";
      }
      if (rawLow === "you can equip a wand while wielding a bow") {
        mech.arcaneArchery = true;
        return "utility";
      }
      if (/^inherent life granted by strength is halved$/.test(rawLow)) {
        mech.giantsBlood = true;
        return "defence";
      }
      if (/^deal no non-fire damage$/.test(rawLow)) {
        mech.avatarOfFire = true;
        return "offense";
      }
      if (rawLow === "you have no mana") {
        mech.noMana = true;
        return "defence";
      }
      if (/^all damage is taken from mana before life$/.test(rawLow)) {
        mech.mindOverMatter = true;
        return "defence";
      }
      if (/^every second (?:slam|strike|attack) skill you use yourself is ancestrally boosted$/.test(rawLow)) {
        mech.ancestralAutoHalf = true;
        return "offense";
      }
      if ((m = rawLow.match(/^equipment and skill gems have (\d+)% reduced attribute requirements$/))) {
        u.reducedAttributeRequirements += Number(m[1])*k;
        return "utility";
      }
      const lineage = rawLow.match(/^you can socket (an|\d+) additional cop(?:y|ies) of each lineage support gem, in different skills$/);
      if (lineage) {
        u.extraLineage += (Number(lineage[1]) || 1) * k;
        return "utility";
      }
      if (rawLow === "you can use grenade skills with any main hand martial weapon") {
        mech.grenadeMainHand = true;
        return "offense";
      }
      if (/^no rage effect$/.test(rawLow)) {
        mech.noRageEffect = true;
        return "offense";
      }
      if ((m = rawLow.match(/^gain (\d+(?:\.\d+)?)% base chance to block from equipped shield/))) {
        mech.renlysTraining = Math.max(mech.renlysTraining || 0, +m[1]);
        return "defence";
      }
      if (/^modifiers to fire resistance also grant cold and lightning resistance at 50%/.test(rawLow)) {
        mech.coalStoker = true;
        return "defence";
      }
      // PoE 2 1.0 Conditional / Derived Mechanics (Broken Armour, Blind, Daze, Impale, Combo, Maim, Pin, Exposure)
      if (/^fully broken armour you inflict also increases fire damage taken from hits$/.test(rawLow)) {
        mech.brokenArmourAppliesFire = true;
        return "offense";
      }
      if (/^fully broken armour you inflict also increases cold and lightning damage taken from hits$/.test(rawLow)) {
        mech.brokenArmourAppliesCold = true;
        mech.brokenArmourAppliesLightning = true;
        return "offense";
      }
      if (/^fully broken armour you inflict also increases cold damage taken from hits$/.test(rawLow)) {
        mech.brokenArmourAppliesCold = true;
        return "offense";
      }
      if (/^fully broken armour you inflict also increases lightning damage taken from hits$/.test(rawLow)) {
        mech.brokenArmourAppliesLightning = true;
        return "offense";
      }
      if (/^fully broken armour you inflict also increases elemental damage taken from hits$/.test(rawLow)) {
        mech.brokenArmourAppliesFire = true;
        mech.brokenArmourAppliesCold = true;
        mech.brokenArmourAppliesLightning = true;
        return "offense";
      }
      if (/^fully broken armour you inflict increases all damage taken from hits(?: instead)?$/.test(rawLow)) {
        mech.brokenArmourAppliesAll = true;
        return "offense";
      }
      if (rawLow === "enemies near enemies you mark are blinded") {
        mech.blindNearMark = true;
        return "defence";
      }
      if (rawLow === "enemies in your presence are blinded") {
        mech.blindAura = true;
        mech.blindOnHitSource = true;
        return "defence";
      }
      if (/^blind enemies .+ while blocking$|^blind (?:chilled )?enemies on hit$/.test(rawLow)) {
        mech.blindOnHitSource = true;
        return "defence";
      }
      if ((m = rawLow.match(/^enemies blinded by you have (\d+(?:\.\d+)?)% reduced critical hit chance$/))) {
        mech.blindedEnemyReducedCrit += +m[1] * k;
        return "defence";
      }
      if (/^dazes on hit$|^hits daze enemies/.test(rawLow)) {
        mech.dazeOnHitSource = true;
        o.dazeChance += 100 * k;
        return "offense";
      }
      if (rawLow === "hits with empowered attacks impale") {
        mech.empoweredImpale = true;
        return "offense";
      }
      if (rawLow === "critical hits impale") {
        mech.critImpale = true;
        return "offense";
      }
      if (/^hits with this weapon impale/.test(rawLow)) {
        mech.impaleOnHitSource = true;
        return "offense";
      }
      if (/^treat cold damage as though it was physical for determining impale magnitude$/.test(rawLow)) {
        mech.impaleColdAsPhys = true;
        return "offense";
      }
      if (/^enemies you fully armour break are maimed$/.test(rawLow)) {
        mech.maimOnArmourBreak = true;
        return "offense";
      }
      if (/^projectile damage builds pin$|^physical spell critical hits build pin$/.test(rawLow)) {
        mech.pinSource = true;
        if (rawLow==="projectile damage builds pin") mech.projectilePin=true;
        return "offense";
      }
      if (/^enemies in your presence have exposure$/.test(rawLow)) {
        mech.exposurePresence = true;
        return "offense";
      }
      if ((m = rawLow.match(/^enemies you electrocute have (\d+(?:\.\d+)?)% increased damage taken$/))) {
        mech.electrocuteTakenPct += +m[1] * k;
        return "offense";
      }
      if ((m = rawLow.match(/^enemies you mark take (\d+(?:\.\d+)?)% increased damage$/))) {
        mech.markTakenPct += +m[1] * k;
        return "offense";
      }
      if ((m = rawLow.match(/^enemies you mark have (\d+(?:\.\d+)?)% reduced accuracy rating$/))) {
        mech.markEnemyAccRed += +m[1] * k;
        return "defence";
      }
      if ((m = rawLow.match(/^enemies you curse have -(\d+(?:\.\d+)?)% to chaos resistance$/))) {
        mech.curseChaosResPen += +m[1] * k;
        return "offense";
      }
      if ((m = rawLow.match(/^enemies pinned by you deal (\d+(?:\.\d+)?)% reduced damage$/))) {
        mech.pinEnemyDmgRed += +m[1] * k;
        return "defence";
      }
      if (/^hits ignore physical damage reduction of pinned enemy monsters$/.test(rawLow)) {
        mech.pinIgnorePdr = true;
        return "offense";
      }
      if (rawLow.includes("bleed") && /^bleeding you inflict(?:\s+on\s+.+?)?\s+is aggravated$/.test(rawLow)) {
        mech.bleedAggravated = true;
        return "offense";
      }
      if (rawLow.includes("poison")) {
        if ((m = rawLow.match(/^targets can be affected by \+?(\d+) of your poisons at the same time$|^\+(\d+) to maximum (?:number of )?poisons$/))) {
          o.maxPoisons += +(m[1] || m[2]) * k;
          return "offense";
        }
        if (/^targets can be affected by an additional poison$/.test(rawLow)) {
          o.maxPoisons += 1 * k;
          return "offense";
        }
      }
      if ((rawLow.includes("can ") || rawLow.includes("contribut")) && (m = rawLow.match(/^(?:all|your|(fire|cold|lightning|physical|chaos)) damage(?: from (?:hits|attacks|spells|[a-z]+ spells))? (?:can (?:inflict )?(poison|bleed(?:ing)?|ignite|electrocute|pin)|contributes? to (?:flammability and )?(ignite|flammability|poison|bleed(?:ing)?|electrocute|electrocution|pin))$/))) {
        const dt = m[1] || "all";
        const tgt = m[2] || m[3] || "";
        if (tgt.startsWith("poison")) {
          if (dt === "all") mech.allCanPoison = true;
          else if (dt === "fire") mech.fireCanPoison = true;
          else if (dt === "cold") mech.coldCanPoison = true;
          else if (dt === "lightning") mech.lightningCanPoison = true;
        } else if (tgt.startsWith("bleed")) {
          if (dt === "all") mech.allCanBleed = true;
          else if (dt === "fire") mech.fireCanBleed = true;
          else if (dt === "cold") mech.coldCanBleed = true;
          else if (dt === "lightning") mech.lightningCanBleed = true;
          else if (dt === "chaos") mech.chaosCanBleed = true;
        } else if (tgt.startsWith("ignit") || tgt.startsWith("flamm")) {
          if (dt === "all") mech.allCanIgnite = true;
          else if (dt === "physical") mech.physicalCanIgnite = true;
          else if (dt === "cold") mech.coldCanIgnite = true;
          else if (dt === "lightning") mech.lightningCanIgnite = true;
          else if (dt === "chaos") mech.chaosCanIgnite = true;
        } else if (tgt.startsWith("electro")) {
          if (dt === "all") mech.allCanElectrocute = true;
          else mech.lightningCanElectrocute = true;
        } else if (tgt === "pin") {
          if (dt === "all") mech.allCanPin = true;
          else mech.physicalCanPin = true;
          mech.pinSource = true;
        }
        return "offense";
      }
      if (rawLow.includes("ignite") && /^ignite(?:s)? deals? chaos damage instead of fire damage$/.test(rawLow)) {
        mech.igniteToChaos = true;
        return "offense";
      }
      if (/^(?:your hits |hits )?cannot ignite$/.test(rawLow)) {
        mech.cannotIgnite = true;
        return "offense";
      }
      if (rawLow.includes("rage")) {
        if ((m = rawLow.match(rageHitLine))) {
          mech.rageOnHitByScope[m[2] || "all"] += +m[1] * k;
          mech.rageOnHit += +m[1] * k;
          return "offense";
        }
        if ((m = rawLow.match(rageEventLine))) {
          const key = m[2] === "when hit by an enemy" ? "rageWhenHit" :
            m[2] === "when your hit ignites a target" ? "rageOnIgnite" :
            m[2] === "when you summon a totem" ? "rageOnTotemSummon" : "rageOnKill";
          mech[key] += +m[1] * k;
          return "offense";
        }
        if ((m = rawLow.match(/^regenerate (\d+(?:\.\d+)?)% of (?:your )?maximum rage per second$/))) {
          mech.rageRegenPct += +m[1] * k;
          return "offense";
        }
        if ((m = rawLow.match(/^regenerate (\d+(?:\.\d+)?) rage per second$/))) {
          mech.rageRegenFlat += +m[1] * k;
          return "offense";
        }
      }

      if ((m=rawLow.match(/^skills lose combo (\d+(?:\.\d+)?)% (slower|faster)$/))) {
        mech.comboFalloffSpeed=(mech.comboFalloffSpeed || 0)+(m[2]==="slower"?-1:1)*Number(m[1])*k;
        return "utility";
      }
    }

    // PoE 2 1.0 Mechanic Numeric Lines (guarded by fast keyword pre-check for O(1) skip on non-ailment lines)
    if (s.includes("impale") && (m = s.match(/^(\d+(?:\.\d+)?)% (more|less) impale magnitude$/))) {
      o.moreImpaleMag += (m[2] === "less" ? -1 : 1) * +m[1] * k;
      return "offense";
    }
    if (AILMENT_MOD_HINT_RX.test(s)) {
      if ((m = s.match(/^(\d+(?:\.\d+)?)% (more|less) (?:magnitude|effect) of (bleeding|bleed|ignites?|poisons?|shock|chill|ailments|damaging ailments|non-damaging ailments)(?: you inflict)?$/)) ||
          (m = s.match(/^(\d+(?:\.\d+)?)% (more|less) (bleeding|bleed|ignite|poison|shock|chill|ailment|damaging ailment|non-damaging ailment) magnitude$/))) {
        const sign = m[2] === "less" ? -1 : 1;
        const val = +(sign * +m[1] * k).toFixed(3);
        const tgt = m[3];
        let scope = "ailment_mag";
        if (tgt.startsWith("bleed")) {
          scope = "bleed_mag";
          o.moreBleedMag += val;
        } else if (tgt.startsWith("ignit")) {
          scope = "ignite_mag";
          o.moreIgniteMag += val;
        } else if (tgt.startsWith("poison")) {
          scope = "poison_mag";
          o.morePoisonMag += val;
        } else if (tgt === "shock") {
          scope = "shock_mag";
          o.moreShockMag += val;
        } else if (tgt === "chill") {
          scope = "chill_mag";
          o.moreChillMag += val;
        } else if (tgt.startsWith("damaging")) {
          scope = "damaging_ailment_mag";
          o.moreDamagingAilmentMag += val;
        } else if (tgt.startsWith("non-damaging")) {
          scope = "non_damaging_ailment_mag";
          o.moreNonDamagingAilmentMag += val;
        } else {
          scope = "ailment_mag";
          o.moreAilmentMag += val;
        }
        o.more.push({ value: val, scope, source: entry.label, nodeId: entry.nodeId, text: entry.text });
        return "offense";
      }
      if ((m = s.match(/^(\d+(?:\.\d+)?)% (more|less) (poison|bleeding|bleed|ignite|shock|chill|freeze|ailment) duration(?: on enemies)?$/))) {
        const sign = m[2] === "less" ? -1 : 1;
        const val = +(sign * +m[1] * k).toFixed(3);
        const tgt = m[3];
        const scope = tgt.startsWith("poison") ? "poison_dur" : tgt.startsWith("bleed") ? "bleed_dur" : tgt.startsWith("ignit") ? "ignite_dur" : "ailment_dur";
        o.more.push({ value: val, scope, source: entry.label, nodeId: entry.nodeId, text: entry.text });
        return "offense";
      }
      if ((m = s.match(/^(\d+(?:\.\d+)?)% (more|less) (?:(?:melee|projectile|heavy) )?(freeze|electrocute|electrocution|stun|heavy stun|pin) buildup(?: with critical hits)?$/))) {
        const sign = m[2] === "less" ? -1 : 1;
        const val = +(sign * +m[1] * k).toFixed(3);
        const tgt = m[3];
        const scope = tgt === "freeze" ? "freeze_buildup" : tgt.startsWith("electro") ? "electrocute_buildup" : tgt === "pin" ? "pin_buildup" : "stun_buildup";
        o.more.push({ value: val, scope, source: entry.label, nodeId: entry.nodeId, text: entry.text });
        return "offense";
      }
      if ((m = s.match(/^(\d+(?:\.\d+)?)% (more|less) (?:chance to (shock|ignite|poison|inflict bleeding)|flammability magnitude)$/))) {
        const sign = m[2] === "less" ? -1 : 1;
        const val = +(sign * +m[1] * k).toFixed(3);
        const tgt = m[3] || "ignite";
        const scope = tgt === "shock" ? "shock_chance" : tgt === "ignite" ? "flammability_mag" : tgt === "poison" ? "poison_chance" : "bleed_chance";
        o.more.push({ value: val, scope, source: entry.label, nodeId: entry.nodeId, text: entry.text });
        return "offense";
      }
      if ((m = s.match(/^(bleeding|bleeds?|ignites?|poisons?|damaging ailments?) (?:you inflict )?deals? damage (\d+(?:\.\d+)?)% (faster|slower)$/))) {
        const sign = m[3] === "slower" ? -1 : 1;
        const val = sign * +m[2] * k;
        const tgt = m[1];
        if (tgt.startsWith("bleed")) o.bleedFaster += val;
        else if (tgt.startsWith("ignite")) o.igniteFaster += val;
        else if (tgt.startsWith("poison")) o.poisonFaster += val;
        else o.damagingAilmentFaster += val;
        return "offense";
      }
      if ((m = s.match(/^(?:attacks have |hits have )?(\d+(?:\.\d+)?)% chance to (poison(?: on hit)?|inflict bleeding(?: on hit)?|bleed(?: on hit)?)$/))) {
        if (m[2].startsWith("poison")) o.poisonChance += +m[1] * k;
        else o.bleedChance += +m[1] * k;
        return "offense";
      }
      if ((m = s.match(/^(?:attacks have |hits have )?(\d+(?:\.\d+)?)% chance (?:to aggravate bleeding(?: on targets you hit(?: with attacks)?)?|for bleeding to be aggravated)$/))) {
        o.bleedAggravateChance += +m[1] * k;
        return "offense";
      }
      if ((m = s.match(/^break armour equal to (\d+(?:\.\d+)?)% of (?:physical )?(?:hit )?damage(?: dealt)?$/))) {
        if (s.includes("physical")) o.armourBreakPctOfHit += +m[1] * k;
        else o.breakAllHits = (o.breakAllHits || 0) + +m[1]*k;
        mech.armourBreakSource = true;
        return "offense";
      }
      if ((m = s.match(/^break (\d+(?:\.\d+)?) armour$/))) {
        o.armourBreakFlat += +m[1] * k;
        mech.armourBreakSource = true;
        return "offense";
      }
      if ((m = s.match(/^break (\d+(?:\.\d+)?)% (more|less) armour$|^(\d+(?:\.\d+)?)% (more|less) armour break$/))) {
        const val = +(((m[2] || m[4]) === "less" ? -1 : 1) * +(m[1] || m[3]) * k).toFixed(3);
        o.more.push({ value: val, scope: "armour_break", source: entry.label, nodeId: entry.nodeId, text: entry.text });
        return "offense";
      }
      if (!s.endsWith("arcane surge on you") && /^\d+(?:\.\d+)?% (?:increased|reduced) (?:effect|magnitude|duration) of .+ on you$|^\d+(?:\.\d+)?% reduced armour break taken$/.test(s)) {
        return "defence";
      }
    }
    if ((m = s.match(/^(\d+(?:\.\d+)?)% faster curse activation$/))) {
      o.curseActivation += +m[1] * k;
      return "offense";
    }
    if (/^you can apply an additional curse$/.test(s)) {
      u.curseLimit += 1 * k;
      return "offense";
    }
    if ((m = s.match(/^mark skills have (\d+(?:\.\d+)?)% increased (skill effect duration|use speed|mana cost efficiency)$/))) {
      if (m[2] === "skill effect duration") o.markDuration += +m[1] * k;
      else if (m[2] === "use speed") o.markSpeed += +m[1] * k;
      else u.manaCostEfficiency += +m[1] * 0.25 * k;
      return "utility";
    }
    if ((m = s.match(/^warcry skills have (\d+(?:\.\d+)?)% increased area of effect$/))) {
      o.warcryAoe += +m[1] * k;
      return "utility";
    }
    if ((m = s.match(/^spell skills have (\d+(?:\.\d+)?)% increased area of effect$/))) {
      u.spellAoe += +m[1] * k;
      return "utility";
    }
    if ((m = s.match(/^fragment skills have (\d+(?:\.\d+)?)% increased freeze buildup$/))) {
      o.freezeBuildup += +m[1] * k;
      return "offense";
    }
    if ((m = s.match(/^minions have (\d+(?:\.\d+)?)% (increased|reduced) maximum life$/))) {
      o.minionLife += (m[2] === "reduced" ? -1 : 1) * +m[1] * k;
      return "utility";
    }
    if ((m = s.match(/^minions have (\d+(?:\.\d+)?)% (increased|reduced) attack(?: and cast)? speed$/))) {
      o.minionSpeed += (m[2] === "reduced" ? -1 : 1) * +m[1] * k;
      return "offense";
    }
    if ((m = s.match(/^companions have (\d+(?:\.\d+)?)% (increased|reduced) maximum life$/))) {
      o.companionLife += (m[2] === "reduced" ? -1 : 1) * +m[1] * k;
      return "utility";
    }
    if ((m = s.match(/^companions have (\d+(?:\.\d+)?)% (increased|reduced) (?:attack speed|movement speed|area of effect)$/))) {
      o.companionSpeed += (m[2] === "reduced" ? -1 : 1) * +m[1] * k;
      return "utility";
    }
    if ((m = s.match(/^companions (?:have \+\d+% to all elemental resistances|gain \d+(?:\.\d+)?% damage as extra \w+ damage)$/))) {
      return "utility";
    }
    if ((m = s.match(/^meta skills gain (\d+(?:\.\d+)?)% increased energy$/))) {
      u.metaEnergy += +m[1] * k;
      return "utility";
    }
    if ((m = s.match(/^add (\d+(?:\.\d+)?)% of maximum energy shield to your (stun|ailment) threshold$/))) {
      if (m[2] === "stun") d.esToStunThreshold += +m[1] * k;
      else d.esToAilmentThreshold += +m[1] * k;
      return "defence";
    }
    if ((m = s.match(/^(\d+(?:\.\d+)?)% of (?:elemental )?damage(?: taken)? (?:is )?taken from mana before life$/))) {
      if (s.includes("elemental")) d.elementalManaPct=(d.elementalManaPct||0)+ +m[1]*k;
      else d.dmgTakenFromManaPct += +m[1] * k;
      return "defence";
    }
    if ((m = s.match(/^(\d+(?:\.\d+)?)% of (?:elemental )?damage taken recouped as (life|energy shield|mana)$/))) {
      if (m[2] === "life") d.lifeRecoup += +m[1] * k;
      else if (m[2] === "energy shield") d.esRecoup += +m[1] * k;
      else d.manaRecoup += +m[1] * k;
      return "defence";
    }
    if ((m = s.match(/^regenerate (\d+(?:\.\d+)?)% (?:of maximum )?mana per second$/))) {
      u.manaRegenRate += +m[1] * k;
      return "utility";
    }
    if ((m = s.match(/^(?:you can apply )?\+(\d+) (?:to )?maximum impales(?: on (?:targets|an enemy))?$/))) {
      o.maxImpales += +m[1] * k;
      return "offense";
    }
    if ((m = s.match(/^(\d+(?:\.\d+)?)% (?:surpassing )?chance to extract an additional impale$/))) {
      o.extraImpaleExtract += (+m[1] / 100) * k;
      return "offense";
    }
    if ((m = s.match(/^extract (?:(an)|(\d+)) additional impales?$/))) {
      o.extraImpaleExtract += (m[1] ? 1 : +m[2]) * k;
      return "offense";
    }
    if ((m = s.match(/^(\d+(?:\.\d+)?)% chance to build an additional combo on hit$/))) {
      o.extraComboChance += +m[1] * k;
      return "offense";
    }
    if ((m = s.match(/^(?:attacks have |hits have )?(\d+(?:\.\d+)?)% chance (?:for attacks )?to blind(?: enemies)?(?: on hit)?$/))) {
      o.blindChance += +m[1] * k;
      return "offense";
    }
    if ((m = s.match(/^(?:attacks have |hits have )?(\d+(?:\.\d+)?)% chance (?:for attacks )?to daze(?: enemies)?(?: on hit)?$/))) {
      o.dazeChance += +m[1] * k;
      return "offense";
    }
    if ((m = s.match(/^(?:attacks have |hits have )?(\d+(?:\.\d+)?)% chance (?:for attacks )?to impale(?: enemies)?(?: on hit)?$/))) {
      o.impaleChance += +m[1] * k;
      return "offense";
    }
    if ((m = s.match(/^(?:attacks have |hits have )?(\d+(?:\.\d+)?)% chance (?:for attacks )?to maim(?: enemies)?(?: on hit)?$/))) {
      o.maimChance += +m[1] * k;
      return "offense";
    }
    if ((m = s.match(/^(?:attacks have |hits have )?(\d+(?:\.\d+)?)% chance (?:for attacks )?to pin(?: enemies)?(?: on hit)?$/))) {
      o.pinChance += +m[1] * k;
      return "offense";
    }
    if ((m = s.match(/^critical hits break (\d+(?:\.\d+)?)% (increased|reduced) armour$/))) {
      o.armourBreak += (m[2] === "reduced" ? -1 : 1) * +m[1] * 0.5 * k;
      return "offense";
    }
    if ((m = s.match(/^exposure you inflict lowers resistances by an additional (\d+(?:\.\d+)?)%$/))) {
      o.exposureExtra += +m[1] * k;
      return "offense";
    }

    // 1. Gain X% of Damage as Extra Y
    m = s.match(
      /^gain (\d+(?:\.\d+)?)% of (?:(attack|spell|physical|elemental) )?damage as extra (physical|fire|cold|lightning|chaos) damage$/,
    );
    if (m) {
      const val = +m[1] * k;
      const scope = m[2] || "all";
      const type = m[3];
      if (scope === "attack") o.extraAttack[type] += val;
      else if (scope === "spell") o.extraSpell[type] += val;
      else if (scope === "physical") o.extraPhysical[type] += val;
      else if (scope === "elemental") o.extraElemental[type] += val;
      else o.extra[type] += val;
      return "offense";
    }

    // External conversions share one simultaneous budget per source.
    m = s.match(
      /^(\d+(?:\.\d+)?)% of (?:(physical|fire|cold|lightning|chaos|elemental|non-chaos) )?damage converted to (physical|fire|cold|lightning|chaos) damage$/,
    );
    if (m) {
      const [, amount, scope, to] = m;
      for (const from of DAMAGE_TYPES) {
        const eligible = !scope || scope === from ||
          (scope === "non-chaos" && from !== "chaos") ||
          (scope === "elemental" && from !== "physical" && from !== "chaos");
        if (eligible) o.conversions.push({ from, to, pct: +amount * k });
      }
      return "offense";
    }

    // 3. X% more/less Damage
    m = s.match(
      /^(\d+(?:\.\d+)?)% (more|less) (?:(spell|attack|melee|projectile|area|physical|fire|cold|lightning|chaos|elemental|minion|damage over time) )?damage$/,
    );
    if (m) {
      const sign = m[2] === "less" ? -1 : 1;
      o.more.push({
        value: +(sign * +m[1] * k).toFixed(3),
        scope: m[3] || "all",
        source: entry.label,
        nodeId: entry.nodeId,
        text: entry.text,
      });
      return "offense";
    }

    // 4. Penetration
    m = s.match(
      /^(?:(attack|spell) )?damage penetrates (\d+(?:\.\d+)?)% (?:of enemy )?(fire|cold|lightning|elemental|physical|chaos) resistances?$/,
    );
    if (m) {
      const val = +m[2] * k;
      const t = m[3];
      if (t === "fire") o.penFire += val;
      else if (t === "cold") o.penCold += val;
      else if (t === "lightning") o.penLightning += val;
      else if (t === "elemental") o.penElemental += val;
      else if (t === "physical") o.penPhysical += val;
      else if (t === "chaos") o.penChaos += val;
      return "offense";
    }

    // 5. Adds X to Y <type> Damage (gear)
    m = s.match(
      /^adds (\d+(?:\.\d+)?) to (\d+(?:\.\d+)?) (physical|fire|cold|lightning|chaos) damage(?: to (attacks|spells))?$/,
    );
    if (m) {
      const lo = +m[1] * k;
      const hi = +m[2] * k;
      const dt = m[3];
      const scope = m[4] || "all";
      o.flatDamage[dt] += (lo + hi) / 2;
      if (scope === "attacks" || scope === "all") {
        o.flatAttackMin[dt] += lo;
        o.flatAttackMax[dt] += hi;
      }
      if (scope === "spells" || scope === "all") {
        o.flatSpellMin[dt] += lo;
        o.flatSpellMax[dt] += hi;
      }
      return "offense";
    }

    // 6. +X to Level of all ... Skills
    m = s.match(
      /^\+(\d+) to level of all (?:(attack|melee|projectile|spell|physical|fire|cold|lightning|chaos|minion)(?: (spell|attack))? )?skills$/,
    );
    if (m) {
      const val = +m[1] * k;
      const key = m[2] || "all";
      if (key in o.gemLevels) o.gemLevels[key] += val;
      else o.gemLevels.all += val;
      return "offense";
    }

    // 7. Minions / Companions / Channelling / Empowered Attacks deal X% increased Damage
    m = s.match(/^minions deal (\d+(?:\.\d+)?)% (increased|reduced) damage$/);
    if (m) {
      o.minion += (m[2] === "reduced" ? -1 : 1) * +m[1] * k;
      return "offense";
    }
    m = s.match(
      /^companions deal (\d+(?:\.\d+)?)% (increased|reduced) damage$/,
    );
    if (m) {
      o.companion += (m[2] === "reduced" ? -1 : 1) * +m[1] * k;
      return "offense";
    }
    m = s.match(
      /^channelling skills deal (\d+(?:\.\d+)?)% (increased|reduced) damage$/,
    );
    if (m) {
      o.channelling += (m[2] === "reduced" ? -1 : 1) * +m[1] * k;
      return "offense";
    }
    m = s.match(
      /^break (\d+(?:\.\d+)?)% (increased|reduced) armour$/,
    );
    if (m) {
      o.armourBreak += (m[2] === "reduced" ? -1 : 1) * +m[1] * k;
      return "offense";
    }

    // 8. Recoup / Regeneration / Armour to Ele
    m = s.match(/^(\d+(?:\.\d+)?)% of damage taken recouped as life$/);
    if (m) {
      d.lifeRecoup += +m[1] * k;
      return "defence";
    }
    m = s.match(/^regenerate (\d+(?:\.\d+)?)% of maximum life per second$/);
    if (m) {
      d.lifeRegenPct += +m[1] * k;
      return "defence";
    }
    m = s.match(/^regenerate (\d+(?:\.\d+)?) life per second$/);
    if (m) {
      d.lifeRegenFlat += +m[1] * k;
      return "defence";
    }
    m = s.match(/^\+?(\d+(?:\.\d+)?)% of armour also applies to (elemental|fire|cold|lightning) damage$/);
    if (m) {
      const val = +m[1] * k;
      if (m[2] === "elemental") d.armourToEle += val;
      else if (m[2] === "fire") d.armourToFire += val;
      else if (m[2] === "cold") d.armourToCold += val;
      else if (m[2] === "lightning") d.armourToLightning += val;
      return "defence";
    }
    m = s.match(/^(\d+(?:\.\d+)?)% (increased|reduced) armour from equipped body armour$/);
    if (m) {
      d.bodyArmourInc += (m[2] === "reduced" ? -1 : 1) * +m[1] * k;
      return "defence";
    }
    m = s.match(/^gain (\d+(?:\.\d+)?)% of maximum mana as armour$/);
    if (m) {
      d.manaAsArmourPct += +m[1] * k;
      return "defence";
    }
    m = s.match(/^(\d+(?:\.\d+)?)% of physical damage (?:from hits )?taken as (fire|cold|lightning|chaos) damage$/);
    if (m) {
      const val = +m[1] * k;
      if (m[2] === "fire") d.physTakenAsFire += val;
      else if (m[2] === "cold") d.physTakenAsCold += val;
      else if (m[2] === "lightning") d.physTakenAsLightning += val;
      else if (m[2] === "chaos") d.physTakenAsChaos += val;
      return "defence";
    }
    m = s.match(/^(\d+(?:\.\d+)?)% additional physical damage reduction$/);
    if (m) {
      d.flatPDR += +m[1] * k;
      return "defence";
    }
    m = s.match(/^(\d+(?:\.\d+)?)% (less|more) damage taken$/);
    if (m) {
      d.lessDmgTaken += (m[2] === "less" ? 1 : -1) * +m[1] * k;
      return "defence";
    }
    m = s.match(/^(\d+(?:\.\d+)?)% faster start of energy shield recharge$/);
    if (m) {
      d.esRechargeStart += +m[1] * k;
      return "defence";
    }
    m = s.match(
      /^gain deflection rating equal to (\d+(?:\.\d+)?)% of evasion rating$/,
    );
    if (m) {
      d.deflection += +m[1] * k;
      return "defence";
    }
    m = s.match(/^\+?(\d+(?:\.\d+)?)% to (?:deflection damage reduction|damage prevented by deflection)$/);
    if (m) {
      d.deflectDrBonus += +m[1] * k;
      return "defence";
    }

    // 10. Percentage "X% increased/reduced ..."
    m = s.match(/^([+-]?\d+(?:\.\d+)?)% (increased|reduced) (.+)$/);
    if (m) {
      const val = (m[2] === "reduced" ? -1 : 1) * +m[1] * k;
      const rest = m[3];
      if (rest === "deflection rating") {
        d.deflectionRatingPct += val;
        return "defence";
      }

      // Damage map
      const dmgMap = {
        damage: "generic",
        "damage with hits": "hit",
        "damage over time": "dot",
        "attack damage": "attack",
        "spell damage": "spell",
        "melee damage": "melee",
        "projectile damage": "projectile",
        "area damage": "area",
        "strike damage": "strike",
        "slam damage": "slam",
        "warcry damage": "warcry",
        "damage with warcries": "warcry",
        "totem damage": "totem",
        "minion damage": "minion",
        "thorns damage": "thornsDmg",
        "damage with crossbows": "crossbowDmg",
        "damage with two handed weapons": "twoHandDmg",
        "damage with one handed weapons": "oneHandDmg",
        "physical damage": "physical",
        "fire damage": "fire",
        "cold damage": "cold",
        "lightning damage": "lightning",
        "chaos damage": "chaos",
        "elemental damage": "elemental",
        "attack physical damage": "attackPhysical",
        "physical damage with attacks": "attackPhysical",
        "attack fire damage": "attackFire",
        "fire damage with attacks": "attackFire",
        "attack cold damage": "attackCold",
        "cold damage with attacks": "attackCold",
        "attack lightning damage": "attackLightning",
        "lightning damage with attacks": "attackLightning",
        "attack chaos damage": "attackChaos",
        "chaos damage with attacks": "attackChaos",
        "elemental damage with attacks": "attackElemental",
        "attack elemental damage": "attackElemental",
        "attack area damage": "attackArea",
        "spell physical damage": "spellPhysical",
        "spell fire damage": "spellFire",
        "spell cold damage": "spellCold",
        "spell lightning damage": "spellLightning",
        "spell chaos damage": "spellChaos",
        "spell elemental damage": "spellElemental",
        "spell area damage": "spellArea",
        "melee physical damage": "meleePhysical",
        "projectile physical damage": "projectilePhysical",
      };
      if (rest in dmgMap) {
        o[dmgMap[rest]] += val;
        return "offense";
      }

      // Speed
      if (rest === "attack speed") {
        o.attackSpeed += val;
        return "offense";
      }
      if (rest === "cast speed") {
        o.castSpeed += val;
        return "offense";
      }
      if (rest === "skill speed" || rest === "attack and cast speed") {
        o.skillSpeed += val;
        return "offense";
      }
      if (rest === "warcry speed") {
        o.warcrySpeed += val;
        return "offense";
      }
      if (rest === "warcry cooldown recovery rate") {
        o.warcryCdr += val;
        return "utility";
      }
      if (rest === "warcry duration") {
        o.warcryDuration += val;
        return "utility";
      }
      if (rest === "attack speed with crossbows") {
        o.crossbowSpeed += val;
        return "offense";
      }
      if (rest === "critical damage bonus with crossbows") {
        o.crossbowCritDmg += val;
        return "offense";
      }
      if (rest === "crossbow reload speed") {
        o.crossbowReloadSpeed += val;
        return "offense";
      }
      if (rest === "bolt speed") {
        o.boltSpeed += val;
        return "utility";
      }
      if (/^(?:damage|attack speed|critical damage bonus) with (?:bows|maces|quarterstaves|spears|swords|axes|daggers|claws|flails|wands|staves|sceptres|plant skills|ambushing skills)$/.test(rest)) {
        if (rest.startsWith("damage")) o.weaponSpecificDmg += val;
        else if (rest.startsWith("attack speed")) o.weaponSpecificSpeed += val;
        else o.weaponSpecificCritDmg += val;
        return "offense";
      }
      if (rest === "totem life") {
        o.totemLife += val;
        return "utility";
      }
      if (rest === "totem duration") {
        o.totemDuration += val;
        return "utility";
      }
      if (rest === "totem placement speed") {
        o.totemPlacementSpeed += val;
        return "utility";
      }
      if (rest === "parried debuff magnitude") {
        o.parryMag += val;
        return "offense";
      }
      if (rest === "parried debuff duration") {
        o.parryDuration += val;
        return "utility";
      }

      // Crit
      if (rest === "critical hit chance") {
        o.critChance += val;
        return "offense";
      }
      if (
        rest === "critical hit chance for spells" ||
        rest === "spell critical hit chance"
      ) {
        o.spellCritChance += val;
        return "offense";
      }
      if (
        rest === "critical hit chance for attacks" ||
        rest === "attack critical hit chance"
      ) {
        o.attackCritChance += val;
        return "offense";
      }
      if (rest === "melee critical hit chance") {
        o.meleeCritChance += val;
        return "offense";
      }
      if (rest === "critical damage bonus") {
        o.critDamage += val;
        return "offense";
      }
      if (
        rest === "critical spell damage bonus" ||
        rest === "critical damage bonus for spells"
      ) {
        o.spellCritDamage += val;
        return "offense";
      }
      if (
        rest === "critical damage bonus for attack damage" ||
        rest === "critical attack damage bonus"
      ) {
        o.attackCritDamage += val;
        return "offense";
      }

      // Ailments & Buildup
      if (rest === "ignite magnitude" || rest === "magnitude of ignite you inflict" || rest === "magnitude of ignite" || rest === "magnitude of ignites you inflict") {
        o.igniteMag += val;
        return "offense";
      }
      if (rest === "flammability magnitude" || rest === "chance to ignite" || rest === "ignite chance") {
        o.flammabilityMag += val;
        return "offense";
      }
      if (
        rest === "magnitude of shock you inflict" ||
        rest === "magnitude of shock" ||
        rest === "shock magnitude" ||
        rest === "effect of lightning ailments"
      ) {
        o.shockMag += val;
        return "offense";
      }
      if (rest === "chance to shock" || rest === "shock chance") {
        o.shockChance += val;
        return "offense";
      }
      if (
        rest === "magnitude of chill you inflict" ||
        rest === "magnitude of chill" ||
        rest === "chill magnitude" ||
        rest === "chill effect" ||
        rest === "effect of cold ailments"
      ) {
        o.chillMag += val;
        return "offense";
      }
      if (rest === "freeze buildup" || rest === "freeze buildup with quarterstaves" || rest === "freeze buildup with bows" || rest === "freeze buildup with maces") {
        o.freezeBuildup += val;
        return "offense";
      }
      if (
        rest === "magnitude of bleeding you inflict" ||
        rest === "magnitude of bleeding" ||
        rest === "bleeding magnitude" ||
        rest === "bleed magnitude"
      ) {
        o.bleedMag += val;
        return "offense";
      }
      if (rest === "chance to inflict bleeding" || rest === "chance to bleed" || rest === "bleed chance") {
        o.incBleedChance += val;
        return "offense";
      }
      if (
        rest === "magnitude of poison you inflict" ||
        rest === "magnitude of poisons you inflict" ||
        rest === "magnitude of poison" ||
        rest === "magnitude of poisons" ||
        rest === "poison magnitude"
      ) {
        o.poisonMag += val;
        return "offense";
      }
      if (rest === "chance to poison on hit" || rest === "chance to poison" || rest === "poison chance") {
        o.incPoisonChance += val;
        return "offense";
      }
      if (rest === "magnitude of ailments you inflict" || rest === "magnitude of ailments") {
        o.ailmentMag += val;
        return "offense";
      }
      if (
        rest === "magnitude of damaging ailments you inflict" ||
        rest === "magnitude of damaging ailments"
      ) {
        o.damagingAilmentMag += val;
        return "offense";
      }
      if (
        rest === "magnitude of non-damaging ailments you inflict" ||
        rest === "magnitude of non-damaging ailments" ||
        rest === "effect of non-damaging ailments" ||
        rest === "effect of non-damaging ailments you inflict"
      ) {
        o.nonDamagingAilmentMag += val;
        return "offense";
      }
      if (
        rest === "effect of fully broken armour" ||
        rest === "armour break effect"
      ) {
        o.incBrokenArmourEffect += val;
        return "offense";
      }
      if (rest === "armour break duration") {
        o.armourBreakDuration += val;
        return "offense";
      }
      if (rest === "blind effect") {
        o.incBlindEffect += val;
        return "offense";
      }
      if (rest === "blind duration") {
        o.incBlindDuration += val;
        return "offense";
      }
      if (rest === "magnitude of daze" || rest === "daze magnitude") {
        o.incDazeMag += val;
        return "offense";
      }
      if (rest === "daze duration") {
        o.incDazeDuration += val;
        return "offense";
      }
      if (rest === "impale magnitude") {
        o.incImpaleMag += val;
        return "offense";
      }
      if (rest === "magnitude of impales inflicted with spells") {
        o.incSpellImpaleMag += val;
        return "offense";
      }
      if (rest === "combo gain") {
        o.incComboGain += val;
        return "offense";
      }
      if (rest === "pin buildup") {
        o.pinBuildup += val;
        return "offense";
      }
      if (rest === "pin duration") {
        o.pinDuration += val;
        return "offense";
      }
      if (rest === "electrocute buildup") {
        o.electrocuteBuildup += val;
        return "offense";
      }
      if (rest === "electrocution duration") {
        o.electrocuteDuration += val;
        return "offense";
      }
      if ((m=rest.match(/^(fire|cold|lightning) exposure effect$/))) {
        o["exposureEffect"+m[1][0].toUpperCase()+m[1].slice(1)] += val;
        return "offense";
      }
      if (rest === "exposure effect") {
        o.exposureEffect += val;
        return "offense";
      }
      if (rest === "curse magnitudes" || rest === "curse magnitude" || rest === "effect of curses" || rest === "effect of your curses") {
        o.curseEffect += val;
        return "offense";
      }
      if (rest === "curse duration") {
        o.curseDuration += val;
        return "utility";
      }
      if (rest === "area of effect of curses") {
        o.curseAoe += val;
        return "utility";
      }
      if (rest === "effect of your mark skills" || rest === "effect of marks") {
        o.markEffect += val;
        return "offense";
      }
      if (rest === "chance to inflict ailments" || rest === "chance to inflict elemental ailments" || rest === "elemental ailment application") {
        o.ailmentChance += val;
        return "offense";
      }
      if (rest === "poison duration" || rest === "duration of poisons you inflict") {
        o.poisonDuration += val;
        return "offense";
      }
      if (rest === "bleeding duration" || rest === "bleed duration" || rest === "duration of bleeding on enemies") {
        o.bleedDuration += val;
        return "offense";
      }
      if (rest === "ignite duration" || rest === "ignite duration on enemies") {
        o.igniteDuration += val;
        return "offense";
      }
      if (rest === "shock duration" || rest === "shock duration on enemies") {
        o.shockDuration += val;
        return "offense";
      }
      if (rest === "chill duration" || rest === "chill duration on enemies") {
        o.chillDuration += val;
        return "offense";
      }
      if (rest === "chill and freeze duration on enemies") {
        o.chillDuration += val;
        o.freezeDuration += val;
        return "offense";
      }
      if (rest === "freeze duration" || rest === "freeze duration on enemies") {
        o.freezeDuration += val;
        return "offense";
      }
      if (rest === "duration of damaging ailments on enemies" || rest === "damaging ailment duration") {
        o.damagingAilmentDuration += val;
        return "offense";
      }
      if (
        rest === "duration of ailments" ||
        rest === "duration of ailments you inflict" ||
        rest === "duration of ailments on enemies" ||
        rest === "duration of elemental ailments on enemies" ||
        rest === "duration of ignite, shock and chill on enemies" ||
        rest === "ailment duration"
      ) {
        o.ailmentDuration += val;
        return "offense";
      }
      if (
        rest === "stun buildup" ||
        rest === "heavy stun buildup" ||
        rest === "stun buildup with maces" ||
        rest === "stun buildup with quarterstaves" ||
        rest === "stun buildup with melee damage" ||
        rest === "projectile stun buildup"
      ) {
        o.stunBuildup += val;
        return "offense";
      }
      if (rest === "armour break") {
        o.armourBreak += val;
        return "offense";
      }

      // Defences — clean pure / hybrid / global separation (zero double-counting)
      if (rest === "armour") {
        d.armourPct += val;
        return "defence";
      }
      if (rest === "evasion rating" || rest === "evasion") {
        d.evasionPct += val;
        return "defence";
      }
      if (rest === "maximum energy shield" || rest === "energy shield") {
        d.esPct += val;
        return "defence";
      }
      if (
        rest === "armour and evasion rating" ||
        rest === "armour and evasion"
      ) {
        d.armourEvasionPct += val;
        return "defence";
      }
      if (
        rest === "armour and energy shield" ||
        rest === "armour and maximum energy shield"
      ) {
        d.armourEsPct += val;
        return "defence";
      }
      if (
        rest === "evasion and energy shield" ||
        rest === "evasion rating and energy shield" ||
        rest === "evasion rating and maximum energy shield"
      ) {
        d.evasionEsPct += val;
        return "defence";
      }
      if (
        rest === "armour, evasion and energy shield" ||
        rest === "defences" ||
        rest === "global defences"
      ) {
        d.allDefencesPct += val;
        return "defence";
      }
      if (rest === "maximum life") {
        d.lifePct += val;
        return "defence";
      }
      if (rest === "maximum life, mana and energy shield") {
        d.lifePct += val;
        u.manaPct += val;
        d.esPct += val;
        return "defence";
      }
      if (rest === "life regeneration rate" || rest === "life recovery rate") {
        d.lifeRegenRate += val;
        return "defence";
      }
      if (rest === "amount of life leeched") {
        d.lifeLeech += val;
        return "defence";
      }
      if (rest === "block chance") {
        d.blockChance += val;
        return "defence";
      }
      if (rest === "energy shield recharge rate") {
        d.esRechargeRate += val;
        return "defence";
      }
      if (rest === "stun threshold") {
        d.stunThreshold += val;
        return "defence";
      }
      if (rest === "elemental ailment threshold" || rest === "ailment threshold") {
        d.ailmentThreshold += val;
        return "defence";
      }
      if (rest === "slowing potency of debuffs on you") {
        d.slowPotencyRed -= val;
        return "defence";
      }
      if (rest === "effect of curses on you") {
        d.curseEffectOnYouRed -= val;
        return "defence";
      }
      if (rest === "magnitude of ignite on you") {
        d.igniteRedOnYou -= val;
        return "defence";
      }
      if (rest === "effect of chill on you" || rest === "freeze duration on you") {
        d.chillRedOnYou -= val;
        return "defence";
      }
      if (rest === "effect of shock on you" || rest === "shock duration on you") {
        d.shockRedOnYou -= val;
        return "defence";
      }
      if (rest === "stun recovery") {
        d.stunRecovery += val;
        return "defence";
      }
      if (rest === "freeze threshold") {
        d.freezeThreshold += val;
        return "defence";
      }
      if (rest === "speed of recoup effects") {
        d.recoupSpeed += val;
        return "defence";
      }
      if (rest === "armour, evasion and energy shield from equipped shield") {
        d.shieldDefencesInc += val;
        return "defence";
      }

      // Utility & Attributes
      if (rest === "strength" || rest === "dexterity" || rest === "intelligence") {
        const key = rest.slice(0, 3) + "Pct";
        u[key] = (u[key] || 0) + val;
        return "utility";
      }
      if (rest === "attributes") {
        u.attrPct += val;
        return "utility";
      }
      if (rest === "maximum mana") {
        u.manaPct += val;
        return "utility";
      }
      if (rest === "mana regeneration rate") {
        u.manaRegenRate += val;
        return "utility";
      }
      if (rest === "mana cost efficiency" || rest === "cost efficiency") {
        u.manaCostEfficiency += val;
        return "utility";
      }
      if (rest === "amount of mana leeched") {
        u.manaLeech += val;
        return "utility";
      }
      if (rest === "spirit") {
        u.spiritPct += val;
        return "utility";
      }
      if (rest === "movement speed") {
        u.moveSpeed += val;
        return "utility";
      }
      if (rest === "area of effect") {
        u.aoe += val;
        return "utility";
      }
      if (rest === "area of effect for attacks") {
        u.attackAoe += val;
        return "utility";
      }
      if (rest === "area of effect for spells") {
        u.spellAoe += val;
        return "utility";
      }
      if (rest === "skill effect duration") {
        u.duration += val;
        return "utility";
      }
      if (rest === "cooldown recovery rate") {
        u.cooldownRecovery += val;
        return "utility";
      }
      if (rest === "accuracy rating" || rest === "global accuracy rating") {
        u.accuracyPct += val;
        return "utility";
      }
      if (rest === "presence area of effect") {
        u.presenceAoe += val;
        return "utility";
      }
      if (rest === "endurance, frenzy and power charge duration") {
        u.chargeDuration += val;
        return "utility";
      }
      if (rest === "power charge duration") {
        u.powerChargeDuration += val;
        return "utility";
      }
      if (rest === "frenzy charge duration") {
        u.frenzyChargeDuration += val;
        return "utility";
      }
      if (rest === "endurance charge duration") {
        u.enduranceChargeDuration += val;
        return "utility";
      }
      if (rest === "projectile speed") {
        u.projSpeed += val;
        return "utility";
      }
      if (rest === "life recovery from flasks" || rest === "mana recovery from flasks") {
        u.flaskRecovery += val;
        return "utility";
      }
      if (rest === "flask charges gained" || rest === "life flask charges gained") {
        u.flaskCharges += val;
        return "utility";
      }
      if (rest === "flask effect duration") {
        u.flaskDuration += val;
        return "utility";
      }
      if (rest === "glory generation") {
        u.gloryGen += val;
        return "utility";
      }
      if (rest === "effect of arcane surge on you") {
        u.arcaneSurgeEffect += val;
        return "utility";
      }
      if (rest === "movement speed penalty from using skills while moving") {
        u.moveSpeed -= val * 0.25;
        return "utility";
      }
    }

    return null;
  }

  function evaluateConditionClause(rawLow, playstyle, build, preview = false) {
    if (!playstyle) return { matched: false, rate: 0 };
    const st = playstyle.states || {};
    const skills = Array.isArray(build?.skills) ? build.skills.flat().map((x) => String(x || "").toLowerCase()) : [];

    const hasChargeConsumer = (chargeType) => {
      if (st.consumedChargeRecently) return true;
      const skillFlat = Array.isArray(build?.skills) ? build.skills : [];
      for (const grp of skillFlat) {
        if (!Array.isArray(grp) || !grp.length) continue;
        for (const nm of grp) {
          const low = String(nm || "").toLowerCase();
          if (chargeType === "power" && /falling thunder|flicker strike|abiding hex|creeping chill|charge infusion|perpetual charge/.test(low)) return true;
          if (chargeType === "frenzy" && /ferocity|quench|storm lance|barrage|charge infusion|perpetual charge/.test(low)) return true;
          if (chargeType === "endurance" && /jagged ground|ngamahu's fire|ancestral cry|charge infusion|perpetual charge/.test(low)) return true;
        }
      }
      return false;
    };
    let rem = rawLow;
    let rate = 1;
    let hits = 0;
    let requiresShapeshift = false;
    const isManualShapeshift = Boolean(playstyle?.manualOverrides?.shapeshifted);

    const distance = playstyle.enemyDistance ?? build?.pobConfig?.enemyDistance ?? 20;
    const suffixRules = [
      [/\s+(?:on targets|against enemies) within (\d+(?:\.\d+)?)\s*(?:metres?|m)$/, m=>Number(distance<=10*m[1])],
      [/\s+against enemies further than (\d+(?:\.\d+)?)\s*(?:metres?|m)$/, m=>Number(distance>10*m[1])],
      [/\s+within (\d+(?:\.\d+)?)m distance of you$/, m=>Number(distance<=10*m[1])],
      [/\s+if you(?:'ve| have) successfully parried recently$/, () => stateUptime(st.parriedRecently)],
      [/\s+while channelling$/, () => stateUptime(st.channelling)],
      [/\s+while in blood stance$/, () => stateUptime(st.bloodStance)],
      [/\s+while in sand stance$/, () => stateUptime(st.sandStance)],
      [/\s+if you have used a skill from ready stance recently$/, () => stateUptime(st.readyStance && st.stanceChangedRecently)],
      [/\s+if you(?:'ve| have) blocked recently$/, () => stateUptime(st.blockedRecently)],
      [/\s+while surrounded$/, () => stateUptime(st.surrounded)],
      [/\s+while a single rare or unique enemy is in your presence$/, () => st.surrounded ? 0 : stateUptime(st.enemyInPresence)],
      [/\s+while shapeshifted$/, () => { if (!isManualShapeshift) requiresShapeshift = true; return stateUptime(st.shapeshifted); }],
      [/\s+if you(?:'ve| have) shapeshifted to an animal form recently$/, () => { if (!isManualShapeshift) requiresShapeshift = true; return stateUptime(st.shapeshifted); }],
      [/\s+while moving$/, () => stateUptime(st.moving)],
      [/\s+(?:in melee range|at close range)$/, () => stateUptime(st.meleeRange)],
      [/\s+if you(?:'ve| have) hit an enemy recently$/, () => stateUptime(st.hitRecently)],
      [/\s+if you(?:'ve| have) been (?:heavy )?hit(?: by an enemy)? recently$/, () => stateUptime(st.hitRecently)],
      [/\s+if you(?:'ve| have) been heavy stunned recently$/, () => stateUptime(st.hitRecently)],
      [/\s+if you(?:'ve| have) dealt a critical hit recently$/, () => stateUptime(st.critRecently)],
      [/\s+if you(?:'ve| have) crit(?:ted)? recently$/, () => stateUptime(st.critRecently)],
      [/\s+if you(?:'ve| have) killed recently$/, () => stateUptime(st.killedRecently)],
      [/\s+if you(?:'ve| have) killed a bleeding enemy recently$/, () => stateUptime(st.enemyBleeding) * stateUptime(st.killedRecently)],
      [/\s+if you(?:'ve| have) consumed bleeding recently$/, () => stateUptime(st.enemyBleeding)],
      [/\s+if you(?:'ve| have) chilled an enemy recently$/, () => Math.max(stateUptime(st.enemyChilled), stateUptime(st.enemyFrozen))],
      [/\s+if you(?:'ve| have) pinned an enemy recently$/, () => stateUptime(st.enemyPinned)],
      [/\s+if you(?:'ve| have) used a mark recently$/, () => stateUptime(st.enemyMarked)],
      [/\s+if you(?:'ve| have) used a warcry recently$/, () => stateUptime(st.warcryRecently)],
      [/\s+for each different warcry you(?:'ve| have) used recently$/, () => stateUptime(st.warcryRecently)],
      [/\s+if you(?:'ve| have) reloaded recently$/, () => stateUptime(st.reloadedRecently)],
      [/\s+if you(?:'ve| have) (?:consumed|spent) a power charge (?:recently|in the past 8 seconds)$/, () => ((st.powerCharges || 0) > 0 && hasChargeConsumer("power") ? 1 : 0)],
      [/\s+if you(?:'ve| have) gained a power charge (?:recently|in the past 8 seconds)$/, () => ((st.powerCharges || 0) > 0 ? 1 : 0)],
      [/\s+if you(?:'ve| have) (?:consumed|spent) a frenzy charge (?:recently|in the past 8 seconds)$/, () => ((st.frenzyCharges || 0) > 0 && hasChargeConsumer("frenzy") ? 1 : 0)],
      [/\s+if you(?:'ve| have) gained a frenzy charge (?:recently|in the past 8 seconds)$/, () => ((st.frenzyCharges || 0) > 0 ? 1 : 0)],
      [/\s+if you(?:'ve| have) (?:consumed|spent) an endurance charge (?:recently|in the past 8 seconds)$/, () => ((st.enduranceCharges || 0) > 0 && hasChargeConsumer("endurance") ? 1 : 0)],
      [/\s+if you(?:'ve| have) gained an endurance charge (?:recently|in the past 8 seconds)$/, () => ((st.enduranceCharges || 0) > 0 ? 1 : 0)],
      [/\s+while (?:your companion is|you have a companion) in your presence$/, () => stateUptime(st.hasCompanion && st.companionInPresence)],
      [/\s+while you have arcane surge$/, () => Number(!!playstyle.arcaneSurge)],
      [/\s+while you have a totem$/, () => Number(preview || !!playstyle.haveTotem)],
      [/\s+while you have a companion$/, () => stateUptime(st.hasCompanion)],
      [/\s+while you have an ally in your presence$/, () => Number(st.nearbyAllyCount > 0)],
      [/\s+while (?:a rare or unique enemy is )?in your presence$/, () => stateUptime(st.enemyInPresence)],
      [/\s+while in presence$/, () => stateUptime(st.enemyInPresence)],
      [/\s+while on consecrated ground$/, () => stateUptime(st.onConsecratedGround)],
      [/\s+while on shocked ground$/, () => Math.max(stateUptime(st.onConsecratedGround), stateUptime(st.enemyShocked))],
      [/\s+while on chilled ground$/, () => Math.max(stateUptime(st.onConsecratedGround), stateUptime(st.enemyChilled))],
      [/\s+while on ignited ground$/, () => Math.max(stateUptime(st.onConsecratedGround), stateUptime(st.enemyIgnited))],
      [/\s+(?:while|when) on full life$/, () => stateUptime(st.fullLife)],
      [/\s+(?:while|when) on low life$/, () => stateUptime(st.lowLife)],
      [/\s+(?:while|when) not on full life$/, () => (stateUptime(st.fullLife) > 0 ? 0 : 1)],
      [/\s+(?:while|when) on full energy shield$/, () => stateUptime(st.fullEs)],
      [/\s+(?:while|when) on low energy shield$/, () => stateUptime(st.lowEs)],
      [/\s+(?:while|when) not on low energy shield$/, () => 1 - stateUptime(st.lowEs)],
      [/\s+while you have rage$/, () => (st.rage > 0 ? 1 : 0)],
      [/\s+against frozen (?:enemies|targets)$/, () => stateUptime(st.enemyFrozen)],
      [/\s+against chilled (?:enemies|targets)$/, () => Math.max(stateUptime(st.enemyChilled), stateUptime(st.enemyFrozen))],
      [/\s+against shocked (?:enemies|targets)$/, () => stateUptime(st.enemyShocked)],
      [/\s+against electrocuted (?:enemies|targets)$/, () => stateUptime(st.enemyElectrocuted)],
      [/\s+against ignited (?:enemies|targets)$/, () => stateUptime(st.enemyIgnited)],
      [/\s+against bleeding (?:enemies|targets)$/, () => stateUptime(st.enemyBleeding)],
      [/\s+against poisoned (?:enemies|targets)$/, () => stateUptime(st.enemyPoisoned)],
      [/\s+against (?:enemies with fully broken armour|armour broken enemies)$/, () => stateUptime(st.enemyArmourBroken)],
      [/\s+against (?:heavy )?stunned (?:enemies|targets)$/, () => stateUptime(st.enemyStunned)],
      [/\s+against blinded (?:enemies|targets)$/, () => stateUptime(st.enemyBlinded)],
      [/\s+against dazed (?:enemies|targets)$/, () => stateUptime(st.enemyDazed)],
      [/\s+against maimed (?:enemies|targets)$/, () => stateUptime(st.enemyMaimed)],
      [/\s+against pinned (?:enemies|targets)$/, () => stateUptime(st.enemyPinned)],
      [/\s+against (?:marked enemies|marked targets|enemies you mark)$/, () => stateUptime(st.enemyMarked)],
      [/\s+against (?:enemies with exposure|exposed enemies|exposed targets)$/, () => stateUptime(st.enemyExposed)],
      [/\s+against (?:cursed enemies|cursed targets|enemies you curse)$/, () => stateUptime(st.enemyCursed)],
      [/\s+against immobilised (?:enemies|targets)$/, () => Math.max(stateUptime(st.enemyFrozen), stateUptime(st.enemyStunned), stateUptime(st.enemyPinned), stateUptime(st.enemyElectrocuted))],
      [/\s+against enemies(?: that are)? on low life$/, () => stateUptime(st.enemyLowLife)],
      [/\s+against (?:rare and )?unique enemies$/, () => +(playstyle.enemyRarity ? ["rare","unique"].includes(playstyle.enemyRarity) : playstyle.target === "boss")],
      [/\s+while affected by herald of ice$/, () => (skills.includes("herald of ice") ? 1 : 0)],
      [/\s+while affected by herald of thunder$/, () => (skills.includes("herald of thunder") ? 1 : 0)],
      [/\s+while affected by herald of ash$/, () => (skills.includes("herald of ash") ? 1 : 0)],
      [/\s+while affected by a herald$/, () => (skills.some((x) => x.startsWith("herald of ")) ? 1 : 0)],
    ];

    // The all-conditions preview assumes a single stack. No automatic
    // uptime or stack count is available for these predicates.
    if (preview) suffixRules.push([/\s+(?:while (?:leeching|holding a shield|not on low mana)|per sacrificial flame|per enemy killed recently, up to a maximum of \d+%)$/, () => 1]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const [rx, fn] of suffixRules) {
        const match = rx.exec(rem);
        if (match) {
          rate *= fn(match);
          rem = rem.replace(rx, "").trim();
          hits++;
          changed = true;
          break;
        }
      }
    }

    if (hits > 0) {
      rem = rem.replace(/^(\d+% increased (?:melee|projectile) damage) with hits$/, "$1");
      return { matched: true, rate, core: rem, requiresShapeshift };
    }
    return { matched: false, rate: 0, core: rem, requiresShapeshift: false };
  }

  function parseConditionalModifier(entry, buckets, playstyle, build) {
    if (!playstyle) return null;
    const raw = entry.text.trim();
    const rawLow = raw.toLowerCase();
    const st = playstyle.states || {};
    const mech = playstyle.mechanics || {};
    let m;

    if (/^gain champion of (?:theopolis|sarn) for 8 seconds when you enter a (blood|sand) stance$/.test(rawLow)) {
      const active = st.stanceChangedRecently && (rawLow.includes("blood") ? st.bloodStance : st.sandStance);
      return { matched: true, rate: Number(!!active), cat: active ? "utility" : null };
    }
    if (/^enemies in your presence (?:are blinded|have exposure)$/.test(rawLow)) {
      const rate = Number(!!st.enemyInPresence);
      return { matched: true, rate, cat: rate ? parseModifier(entry, buckets) : null };
    }

    // 1. "Every (N) Rage also grants (you) X% (increased|more) <stat>"
    m = rawLow.match(
      /^every (?:(\d+|five|ten) )?rage also grants (?:you )?(\d+(?:\.\d+)?)% (increased|reduced|more|less) (.+)$/,
    );
    if (m) {
      const divWord = m[1];
      const div = !divWord ? 1 : divWord === "five" ? 5 : divWord === "ten" ? 10 : Number(divWord) || 1;
      // A Fire payoff can change its own Ignite chance. Keep the coefficient
      // until the skill has solved generation, including any spender drain.
      if (div === 1 && m[3] === "increased" && m[4] === "fire damage") {
        buckets.offense.firePerRage += +m[2];
        return { cat: "offense", rate: 1, matched: true };
      }
      buckets.mechanics.hasRagePayoff = true;
      const stacks = Math.floor((st.rage || 0) / div);
      if (stacks <= 0) return { cat: null, rate: 0, matched: true };
      const synth = `${m[2]}% ${m[3]} ${m[4]}`;
      const cat = parseModifier({ ...entry, text: synth }, buckets, false, stacks);
      return { cat, rate: stacks, matched: true };
    }

    // 2. "... per Power / Frenzy / Endurance Charge / Rage"
    m = rawLow.match(/^(.+?)\s+per (power charge|frenzy charge|endurance charge|rage)$/);
    if (m?.[2] === "rage" || rawLow.endsWith(" while you have rage")) buckets.mechanics.hasRagePayoff = true;
    if (m) {
      const stacks =
        m[2] === "power charge"
          ? st.powerCharges || 0
          : m[2] === "frenzy charge"
            ? st.frenzyCharges || 0
            : m[2] === "endurance charge"
              ? st.enduranceCharges || 0
              : st.rage || 0;
      if (stacks <= 0) return { cat: null, rate: 0, matched: true };
      const cat = parseModifier({ ...entry, text: m[1] }, buckets, false, stacks);
      return { cat, rate: stacks, matched: true };
    }

    // 3. "Skills deal X% increased Damage per Combo consumed, up to Y%"
    // Stored in mechanics so evaluateSkill applies it using either manual st.combo OR derived effectiveCombo!
    m = rawLow.match(/^skills deal (\d+(?:\.\d+)?)% increased damage per combo consumed(?:, up to (\d+(?:\.\d+)?)%)?$/);
    if (m) {
      const perStack = Number(m[1]);
      const cap = m[2] ? Number(m[2]) : Infinity;
      if (buckets.mechanics) {
        buckets.mechanics.comboDmgPerConsumed = (buckets.mechanics.comboDmgPerConsumed || 0) + perStack;
        buckets.mechanics.comboDmgCap = Number.isFinite(cap)
          ? (buckets.mechanics.comboDmgCap || 0) + cap
          : Infinity;
      }
      return { cat: "offense", rate: 1, matched: true };
    }

    // 3b. Conditional Impale / Blinded-in-Presence lines
    m = rawLow.match(/^(\d+(?:\.\d+)?)% increased physical damage per blinded enemy in your presence$/);
    if (m) {
      const up = stateUptime(st.enemyBlinded) * stateUptime(st.enemyInPresence);
      if (up <= 0) return { cat: null, rate: 0, matched: true };
      buckets.offense.physical += Number(m[1]) * up;
      return { cat: "offense", rate: up, matched: true };
    }
    m = rawLow.match(/^(\d+(?:\.\d+)?)% increased damage if your hits have extracted impale in the past 8 seconds$/);
    if (m && buckets.mechanics) {
      buckets.mechanics.impaleExtractedDmg = (buckets.mechanics.impaleExtractedDmg || 0) + Number(m[1]);
      return { cat: "offense", rate: 1, matched: true };
    }
    m = rawLow.match(/^(\d+(?:\.\d+)?)% increased impale magnitude per impale you have extracted in the past 8 seconds(?:, up to (\d+(?:\.\d+)?)%)?$/);
    if (m && buckets.mechanics) {
      const cap = m[2] ? Number(m[2]) : Number(m[1]) * 10;
      buckets.mechanics.impaleExtractedMag = {per:Number(m[1]),cap};
      return { cat: "offense", rate: 1, matched: true };
    }
    m = rawLow.match(/^impales inflicted on targets pinned by you have (\d+(?:\.\d+)?)% increased magnitude$/);
    if (m && buckets.mechanics) {
      const up = stateUptime(st.enemyPinned);
      if (up <= 0) return { cat: null, rate: 0, matched: true };
      buckets.mechanics.impalePinnedMag = (buckets.mechanics.impalePinnedMag || 0) + Number(m[1]) * up;
      return { cat: "offense", rate: up, matched: true };
    }

    // Warcry uptime and remaining empowers are separate. Price each
    // eligible use once its speed, proxy status and cry are known.
    m = rawLow.match(/^empowered attacks deal (\d+(?:\.\d+)?)% (increased|more) damage$/);
    if (m) {
      if (m[2] === "more") buckets.offense.empoweredMore = (buckets.offense.empoweredMore || 1)*(1+Number(m[1])/100);
      else buckets.offense.empoweredAttackDmg += Number(m[1]);
      return { cat: "offense", rate: 1, matched: true };
    }
    m = rawLow.match(/^empowered attacks gain (\d+(?:\.\d+)?)% of damage as extra (physical|fire|cold|lightning|chaos) damage$/);
    if (m) {
      const key = "empoweredExtra"+m[2][0].toUpperCase()+m[2].slice(1);
      buckets.offense[key] = (buckets.offense[key] || 0)+Number(m[1]);
      return { cat: "offense", rate: 1, matched: true };
    }
    m = rawLow.match(/^empowered attacks have (\d+(?:\.\d+)?)% increased stun buildup$/);
    if (m) {
      buckets.offense.empoweredStunBuildup += Number(m[1]);
      return { cat: "offense", rate: 1, matched: true };
    }
    m = rawLow.match(/^skills that have consumed a (power|frenzy|endurance) charge gain (\d+(?:\.\d+)?)% of damage as extra (physical|fire|cold|lightning|chaos) damage$/);
    if (m) {
      const hasCh =
        m[1] === "power" ? (st.powerCharges || 0) > 0 : m[1] === "frenzy" ? (st.frenzyCharges || 0) > 0 : (st.enduranceCharges || 0) > 0;
      if (!hasCh) return { cat: null, rate: 0, matched: true };
      buckets.offense.extra[m[3]] += Number(m[2]);
      return { cat: "offense", rate: 1, matched: true };
    }
    m = rawLow.match(/^(\d+(?:\.\d+)?)% increased critical damage bonus for each enemy you(?:'ve| have) pinned in the past 8 seconds(?:, up to (\d+(?:\.\d+)?)%)?$/);
    if (m) {
      const up = stateUptime(st.enemyPinned);
      if (up <= 0) return { cat: null, rate: 0, matched: true };
      const stacks = playstyle.target === "mapping" ? 3 : 1;
      const cap = m[2] ? Number(m[2]) : Infinity;
      buckets.offense.critDamage += Math.min(cap, Number(m[1]) * stacks) * up;
      return { cat: "offense", rate: up, matched: true };
    }
    m = rawLow.match(/^(\d+(?:\.\d+)?)% increased attack damage for each minion in your presence(?:, up to a maximum of (\d+(?:\.\d+)?)%)?$/);
    if (m) {
      const up = Number(st.nearbyMinionCount > 0);
      if (up <= 0) return { cat: null, rate: 0, matched: true };
      const cap = m[2] ? Number(m[2]) : Infinity;
      buckets.offense.attack += Math.min(cap, Number(m[1]) * st.nearbyMinionCount) * up;
      return { cat: "offense", rate: up, matched: true };
    }
    if (rawLow.startsWith("allies in your presence ")) {
      if (!(st.nearbyAllyCount>0)) return {cat:null,rate:0,matched:true};
      const cat=witchModifier(rawLow,buckets,1);
      if (cat) {
        // Preserve the established companion aggregate while the separate
        // presence bucket allows an out-of-range minion to opt out.
        if (/deal \d+% increased damage$/.test(rawLow)) {
          const amount=Number(rawLow.match(/\d+/)[0]);
          buckets.offense.minion+=amount;
          buckets.offense.presence-=amount;
          buckets.offense.allyDamage=(buckets.offense.allyDamage||0)+amount;
        }
        return {cat,rate:1,matched:true};
      }
    }
    m = rawLow.match(/^(projectiles|attacks|hits) deal (\d+(?:\.\d+)?)% (increased|more) damage (.+)$/);
    if (m) {
      const scopeWord = m[1] === "projectiles" ? "projectile" : m[1] === "attacks" ? "attack" : "damage with hits";
      const synth = m[1] === "hits"
        ? `${m[2]}% ${m[3]} damage with hits ${m[4]}`
        : `${m[2]}% ${m[3]} ${scopeWord} damage ${m[4]}`;
      const subEval = evaluateConditionClause(synth, playstyle, build);
      if (subEval.matched) {
        if (subEval.rate <= 0) return { cat: null, rate: 0, matched: true };
        const cat = parseModifier({ ...entry, text: subEval.core }, buckets, false, subEval.rate);
        return { cat, rate: subEval.rate, matched: true };
      }
    }
    m = rawLow.match(/^(\d+(?:\.\d+)?)% (increased|more) damage (against .+) with maces$/);
    if (m) {
      const subEval = evaluateConditionClause(`${m[1]}% ${m[2]} damage ${m[3]}`, playstyle, build);
      if (subEval.matched) {
        if (subEval.rate <= 0) return { cat: null, rate: 0, matched: true };
        buckets.offense.gatedMods.push({
          reqTags: ["Attack", "Mace"], kind: m[2] === "more" ? "more" : "inc",
          value: Number(m[1]) * subEval.rate, label: entry.label,
        });
        return { cat: "offense", rate: subEval.rate, matched: true };
      }
    }

    // 4. "Ancestrally Boosted Attacks deal X% increased Damage"
    m = rawLow.match(/^ancestrally boosted attacks deal (\d+(?:\.\d+)?)% (increased|more) damage$/);
    if (m) {
      const up = (mech.ancestralBoostUptime || 0) / 100;
      if (up <= 0) return { cat: null, rate: 0, matched: true };
      if (m[2] === "more") {
        buckets.offense.more.push({
          value: +(Number(m[1]) * up).toFixed(3),
          scope: "attack",
          source: entry.label,
          nodeId: entry.nodeId,
          text: entry.text,
        });
      } else {
        buckets.offense.attack += Number(m[1]) * up;
      }
      return { cat: "offense", rate: up, matched: true };
    }

    // 5. "Enemies Frozen by you have -X% to Cold Resistance"
    m = rawLow.match(/^enemies frozen by you have -(\d+(?:\.\d+)?)% to cold resistance$/);
    if (m) {
      const up = stateUptime(st.enemyFrozen);
      if (up <= 0) return { cat: null, rate: 0, matched: true };
      if (buckets.mechanics) buckets.mechanics.frozenColdResPenalty += Number(m[1]) * up;
      else buckets.offense.exposureCold += Number(m[1]) * up;
      return { cat: "offense", rate: up, matched: true };
    }

    // 5b. Equipment-bound scaling ("per 1% Chance to Block", "while holding a Shield")
    m = rawLow.match(/^gain (\d+(?:\.\d+)?)% of damage as fire damage per 1% chance to block$/);
    if (m && buckets.mechanics) {
      buckets.mechanics.extraFirePerBlock = (buckets.mechanics.extraFirePerBlock || 0) + Number(m[1]);
      return { cat: "offense", rate: 1, matched: true };
    }
    m = rawLow.match(/^(\d+(?:\.\d+)?)% increased damage per 1% chance to block$/);
    if (m && buckets.mechanics) {
      buckets.mechanics.incDmgPerBlock = (buckets.mechanics.incDmgPerBlock || 0) + Number(m[1]);
      return { cat: "offense", rate: 1, matched: true };
    }
    m = rawLow.match(/^attack skills deal (\d+(?:\.\d+)?)% increased damage while holding a shield$/);
    if (m && buckets.mechanics) {
      buckets.mechanics.shieldAttackInc = (buckets.mechanics.shieldAttackInc || 0) + Number(m[1]);
      return { cat: "offense", rate: 1, matched: true };
    }

    // 6. Standard conditional suffix clauses ("while Shapeshifted", "against Frozen Enemies", etc.)
    const evalClause = evaluateConditionClause(rawLow, playstyle, build);
    if (evalClause.matched) {
      const pierce = evalClause.core.match(/^(\d+)% chance for projectiles to pierce enemies$/);
      if (pierce) {
        buckets.utility.pierceChance += Number(pierce[1])*evalClause.rate;
        return {cat:"utility",matched:true,rate:evalClause.rate};
      }
      if (evalClause.rate <= 0) return { cat: null, rate: 0, matched: true };
      if (evalClause.requiresShapeshift && Array.isArray(buckets.offense?.gatedMods)) {
        const tmp = emptyBuckets();
        const cat = parseModifier({ ...entry, original:entry.text, text: evalClause.core }, tmp, false, evalClause.rate);
        if (cat === "offense") {
          const to = tmp.offense;
          if (to.irEffects.length) return null; // no skill-specific Shapeshift plan yet
          const incSum =
            (to.generic || 0) + (to.attack || 0) + (to.melee || 0) + (to.spell || 0) +
            (to.area || 0) + (to.strike || 0) + (to.slam || 0) + (to.hit || 0) +
            (to.physical || 0) + (to.fire || 0) + (to.cold || 0) + (to.lightning || 0) + (to.elemental || 0) + (to.chaos || 0);
          if (incSum) buckets.offense.gatedMods.push({ reqTags: ["Shapeshift"], kind: "inc", value: +incSum.toFixed(3), label: entry.label });
          if (to.attackSpeed) buckets.offense.gatedMods.push({ reqTags: ["Shapeshift"], kind: "attackSpeed", value: +to.attackSpeed.toFixed(3), label: entry.label });
          if (to.castSpeed) buckets.offense.gatedMods.push({ reqTags: ["Shapeshift"], kind: "castSpeed", value: +to.castSpeed.toFixed(3), label: entry.label });
          if (to.skillSpeed) buckets.offense.gatedMods.push({ reqTags: ["Shapeshift"], kind: "skillSpeed", value: +to.skillSpeed.toFixed(3), label: entry.label });
          if (to.critChance || to.attackCritChance || to.meleeCritChance) {
            buckets.offense.gatedMods.push({ reqTags: ["Shapeshift"], kind: "critChance", value: +((to.critChance || 0) + (to.attackCritChance || 0) + (to.meleeCritChance || 0)).toFixed(3), label: entry.label });
          }
          if (to.critDamage || to.attackCritDamage) {
            buckets.offense.gatedMods.push({ reqTags: ["Shapeshift"], kind: "critDamage", value: +((to.critDamage || 0) + (to.attackCritDamage || 0)).toFixed(3), label: entry.label });
          }
          for (const gm of to.more || []) {
            buckets.offense.gatedMods.push({ reqTags: ["Shapeshift"], kind: "more", value: gm.value, label: entry.label });
          }
          for (const gm of to.gatedMods || []) {
            const merged = gm.reqTags.includes("Shapeshift") ? gm.reqTags : ["Shapeshift", ...gm.reqTags];
            buckets.offense.gatedMods.push({ ...gm, reqTags: merged });
          }
          return { cat: "offense", rate: evalClause.rate, matched: true };
        }
        // Non-offense while shapeshifted (e.g. armour/evasion/regen) parses normally into defence/utility
        const cat2 = parseModifier({ ...entry, original:entry.text, text: evalClause.core }, buckets, false, evalClause.rate);
        return { cat: cat2, rate: evalClause.rate, matched: true };
      }
      const cat = parseModifier({ ...entry, original:entry.text, text: evalClause.core }, buckets, false, evalClause.rate);
      return { cat, rate: evalClause.rate, matched: true };
    }
    return null;
  }

  function classifyTotalsCategory(line) {
    const s = String(line || "").toLowerCase();
    if (
      /enemies .*resistance|damage penetrates|enemy .*resistance|against enemies/.test(
        s,
      )
    ) {
      return "damage";
    }
    if (
      /armour|evasion|energy shield|defences|maximum life|life regen|life recovery|recoup|life leech|amount of life leeched|resistance|block|deflection|stun threshold|ailment threshold|ward|damage (?:is )?taken|mitigat|effect of curses on you|slowing potency/.test(
        s,
      ) &&
      !/break .*armour|armour break/.test(s)
    ) {
      return "defence";
    }
    if (
      /\b(?:strength|dexterity|intelligence|attributes?|any attribute|maximum mana|mana regen|mana recovery|mana cost|cost efficiency|mana leeched|mana leech|spirit|movement speed|accuracy rating)\b/.test(
        s,
      ) &&
      !/damage|critical|attack speed|cast speed|skill speed/.test(s)
    ) {
      return "attributes";
    }
    if (
      /freeze|chill|ignite|flammability|shock|bleed|poison|ailment|armour break|break .*armour|stun buildup|immobilis|blind|pin |combo|rage|charge|glory|area of effect|skill effect duration|cooldown recovery|projectile speed|curse magnitude|aura|presence|debuff|companion.*life|minion.*life|aftershock|arcane surge|energy\b/.test(
        s,
      ) &&
      !/increased (?:physical|fire|cold|lightning|chaos|elemental|attack|spell|melee|projectile|area|strike|slam|hit|minion|companion|warcry|totem|channelling)? ?damage/.test(
        s,
      )
    ) {
      return "utility";
    }
    if (
      /damage|attack speed|cast speed|skill speed|warcry speed|critical|penetrat|exposure|as extra|converted to|level of .*skill|thorns/.test(
        s,
      )
    ) {
      return "damage";
    }
    return "utility";
  }

  function uniqueValidNodeIds(ids) {
    if (!Array.isArray(ids) || !ids.length) return [];
    const seen = new Set();
    const out = [];
    for (let i = 0; i < ids.length; i++) {
      const id = Number(ids[i]);
      if (Number.isInteger(id) && !seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
    }
    return out;
  }

  function rollupAggTotals(agg, round = false) {
    const d = agg.defence;
    const u = agg.utility;
    const fin = round ? (v) => +v.toFixed(2) : (v) => v;
    d.totalArmourPct = fin(d.armourPct + d.armourEvasionPct + d.armourEsPct + d.allDefencesPct);
    d.totalEvasionPct = fin(d.evasionPct + d.armourEvasionPct + d.evasionEsPct + d.allDefencesPct);
    d.totalEsPct = fin(d.esPct + d.armourEsPct + d.evasionEsPct + d.allDefencesPct);
    d.totalResFire = fin(d.resFire + d.resAllEle);
    d.totalResCold = fin(d.resCold + d.resAllEle);
    d.totalResLightning = fin(d.resLightning + d.resAllEle);
    u.totalStr = fin(u.str + u.allAttr);
    u.totalDex = fin(u.dex + u.allAttr);
    u.totalInt = fin(u.int + u.allAttr);
  }

  function formatArmourDetail(d) {
    return [
      d.armourPct ? `${d.armourPct}% pure` : "",
      d.armourEvasionPct ? `${d.armourEvasionPct}% Arm/Eva` : "",
      d.armourEsPct ? `${d.armourEsPct}% Arm/ES` : "",
      d.allDefencesPct ? `${d.allDefencesPct}% global Def` : "",
    ]
      .filter(Boolean)
      .join(" + ");
  }

  function formatEvasionDetail(d) {
    return [
      d.evasionPct ? `${d.evasionPct}% pure` : "",
      d.armourEvasionPct ? `${d.armourEvasionPct}% Arm/Eva` : "",
      d.evasionEsPct ? `${d.evasionEsPct}% Eva/ES` : "",
      d.allDefencesPct ? `${d.allDefencesPct}% global Def` : "",
    ]
      .filter(Boolean)
      .join(" + ");
  }

  function formatEsDetail(d) {
    return [
      d.esPct ? `${d.esPct}% pure` : "",
      d.armourEsPct ? `${d.armourEsPct}% Arm/ES` : "",
      d.evasionEsPct ? `${d.evasionEsPct}% Eva/ES` : "",
      d.allDefencesPct ? `${d.allDefencesPct}% global Def` : "",
    ]
      .filter(Boolean)
      .join(" + ");
  }

  function subMaxHit(a, b) {
    if (a === Infinity && b === Infinity) return 0;
    if (a === Infinity) return Infinity;
    if (b === Infinity) return -Infinity;
    return Math.round((Number(a) || 0) - (Number(b) || 0));
  }

  function getEffectiveNodeIds(build, set = "I") {
    const shared = Array.isArray(build?.ids) ? build.ids : [];
    const s = String(set || "I").toUpperCase();
    if (build?.asc === "Master at Arms" && typeof AtlasTreeRules !== "undefined") {
      const third = ["III","SET3","3"].includes(s);
      const branch = s === "SHARED" || (third && !shared.includes(50042)) ? [] :
        build[third ? "set3" : ["II","SET2","2"].includes(s) ? "set2" : "set1"];
      return AtlasTreeRules.duelistPassives(uniqueValidNodeIds(shared.concat(branch || [])),build,N);
    }
    if (s === "SHARED") return uniqueValidNodeIds(shared);
    if (s === "II" || s === "SET2" || s === "2") {
      const set2 = Array.isArray(build?.set2) ? build.set2 : [];
      return set2.length ? uniqueValidNodeIds(shared.concat(set2)) : uniqueValidNodeIds(shared);
    }
    const set1 = Array.isArray(build?.set1) ? build.set1 : [];
    return set1.length ? uniqueValidNodeIds(shared.concat(set1)) : uniqueValidNodeIds(shared);
  }

  // CalcSetup.buildModListForNode and ModStore.ScaleAddMod. Attribute
  // choices retain their original node type. Do not scale gate thresholds.
  function hulkingEligible(node) {
    // Empty Masteries and disconnected campaign rewards also serialize as small.
    return node.k === "small" && !node.a && node.d[0] !== "Attribute" && node.d[1].length > 0 && (node.e.size ?? node.e.length) > 0;
  }
  function passiveMagnitude(node, text, hulking) {
    if (!hulking || !hulkingEligible(node)) return text;
    const scale = value => {
      const precision = /regenerate .*%|to critical hit chance/i.test(text) ? 100 : value.includes(".") ? 10 : 1;
      const x = Number(value) * 1.5;
      return String(precision === 1 ? Math.trunc(x) : Math.floor(x * precision + 1e-9) / precision);
    };
    return /^Adds \d+ to \d+/.test(text) ? text.replace(/\d+/g,scale) : text.replace(/\d+(?:\.\d+)?/,scale);
  }

  function smithBody(build) {
    const body = Object.entries(build.gear || {}).find(([slot])=>evalCanonicalGearSlot(slot).toLowerCase()==="body armour")?.[1];
    return /^Rarity:\s*Normal\s*$/im.test(body || "");
  }

  // Reuse only the parsed item lines, never the conditional evaluation.
  // Keying by slot keeps local Accuracy on its own hand across weapon swaps.
  const gearLinesBySlot = new Map();
  // Local Sceptre affixes never scale character or chest Spirit. Emit one
  // gear line so Grace can suppress the complete item, including Quality.
  // The Atlas Quality factor is an explicit projection. PoB 18719539
  // Classes/Item.lua:2680 only applies local flat and increased Spirit.
  const localSpiritPct=/^([+]?\d+)% (increased|reduced) Spirit$/i;
  const localSpiritFlat=/^([+-]?\d+) to Spirit$/i;
  function sceptreSpirit(weapon,lines) {
    let base=(lookupBase(weapon.base) || lookupBase(weapon.name))?.spirit ?? 0;
    let flat=0, inc=0;
    for (const raw of lines) {
      const line=resolveMidpointRolls(raw);
      let m;
      if ((m=line.match(/^Spirit:\s*(\d+)/i))) {
        if (/\(augmented\)/i.test(line)) return +m[1];
        base=+m[1];
      } else if ((m=line.match(localSpiritFlat))) flat+=+m[1];
      else if ((m=line.match(localSpiritPct))) inc+=(m[2].toLowerCase()==="increased"?1:-1)*Number(m[1]);
    }
    return Math.round((base+flat)*(1+inc/100)*(1+weapon.quality/100));
  }

  // PoB ScaleAddMod scales the roll, including both ends of a damage range.
  // Preserve structural values (skill levels, sockets) and condition thresholds.
  function scaleItemBonus(text,pct) {
    if (/^(?:grants? (?:skill|level)\b|allocates?\b|has \d+ charm|requires?\b|cannot\b|anoint)|\b(?:socketed|triggers?|supported by)\b/i.test(text)) return text;
    const precise=/to (?:global )?critical hit chance|regenerate .*%|\bleech(?:ed)?\b/i.test(text);
    const scale=n=>{
      const decimals=precise ? 2 : Number(n)%1 ? 1 : 0;
      const power=10**decimals;
      if (pct<0) return String(Math.trunc(Number(n)*(1+pct/100)*power+1e-9)/power);
      const extra=Math.trunc(Number(n)*pct*power/100+1e-9)/power;
      const digits=Math.max(decimals,n.split(".")[1]?.length||0);
      return String(Number((Number(n)+extra).toFixed(digits)));
    };
    return text.replace(/\d+(?:\.\d+)?(?: to \d+(?:\.\d+)?)?/,roll=>roll.split(" to ").map(scale).join(" to "));
  }

  function collectEntries(build, options = {}) {
    const source = options.source || "combined";
    const set = options.set || "I";
    const gearSet =
      set === "II" && options.allowLockedWeaponFallback && !hasWeaponSet2Gear(build)
        ? "I"
        : set;
    const entries = [];
    let itemCount = 0;
    const uniqueIds = options._effectiveIds || getEffectiveNodeIds(build, set);
    const allocatedSet = new Set(uniqueIds);

    if (source === "combined" || source === "tree") {
      const ov = build.attrOverrides || null;
      const ovStr = ov && Array.isArray(ov.str) ? new Set(ov.str) : null;
      const ovDex = ov && Array.isArray(ov.dex) ? new Set(ov.dex) : null;
      const ovInt = ov && Array.isArray(ov.int) ? new Set(ov.int) : null;

      for (const id of uniqueIds) {
        const node = typeof N !== "undefined" && N[id];
        if (!node) continue;
        const data = passiveForBuild(node, build);
        const name = data ? data[0] : node.name;
        const lines = data ? data[1] : node.stats || [];
        for (const rawText of lines) {
          let text = passiveMagnitude(node,rawText,allocatedSet.has(30115));
          if (ov && /^\+(\d+) to any attribute$/i.test(text)) {
            const val = text.match(/^\+(\d+)/)[1];
            const travel=allocatedSet.has(46454) && ["damage","defences","cost"].findIndex(key=>ov[key]?.includes(id));
            if (travel!==false && travel>=0 && node.v?.[4+travel]) text=node.v[4+travel][1][0];
            else if (ovStr?.has(id)) text = `+${val} to Strength`;
            else if (ovDex?.has(id)) text = `+${val} to Dexterity`;
            else if (ovInt?.has(id)) text = `+${val} to Intelligence`;
          }
          entries.push({
            text,
            source: "tree",
            label: name,
            nodeId: id,
            kind: node.k,
            asc: !!node.a,
          });
        }
      }
      if (Array.isArray(build.questMods)) {
        for (const qText of build.questMods) {
          const clean = String(qText || "").trim();
          if (!clean) continue;
          entries.push({
            text: clean,
            source: "tree",
            label: "Quest reward",
            nodeId: null,
            kind: "quest",
            asc: false,
          });
        }
      }
    }

    const gearStart=entries.length;
    if (source === "combined" || source === "gear") {
      for (const [rawSlot, rawText] of Object.entries(build.gear || {})) {
        const slot = evalCanonicalGearSlot(rawSlot);
        if (!rawText || !String(rawText).trim() || /(?:Flask|Charm)/i.test(slot))
          continue;
        if (/^(Weapon|Offhand) I{1,3}$/.test(slot) && !slot.endsWith(" " + gearSet))
          continue;
        if (slot==="Ring III" && !allocatedSet.has(34785)) continue;
        if (slot.startsWith("Offhand ")) {
          const cached = options._equippedWeapon;
          const weapon = cached?.equipmentRules === equipmentRules(build,set) ? cached : getEquippedWeapon(build,set,options);
          if (weapon.weaponIssue) continue;
        }
        // Skip socketed jewels whose tree node ID is NOT allocated in build.ids
        const jewelM = slot.match(/^Jewel\s+(\d+)$/i);
        if (jewelM && typeof N !== "undefined") {
          const jNodeId = Number(jewelM[1]);
          if (N[jNodeId] && !allocatedSet.has(jNodeId)) continue;
          if (jNodeId===17788 && (/rarity: unique/i.test(rawText) || !/^(?:Ruby|Emerald|Sapphire)$/mi.test(rawText))) continue;
        }
        itemCount++;
        const cached = gearLinesBySlot.get(slot);
        if (cached && cached.text === rawText && cached.bases === getBasesMap()) {
          for (const line of cached.lines) entries.push({ ...line });
          continue;
        }
        const start = entries.length;
        const isWeaponSlot = /^(Weapon|Offhand) I{1,3}$/.test(slot);
        const isQuiver=slot==="Offhand "+gearSet && /\bquiver\b/i.test(rawText);
        const parsedWeapon = isWeaponSlot ? parseWeaponStats(rawText) : null;
        const isArmourSlot = !isWeaponSlot || (slot.startsWith("Offhand") && !parsedWeapon?.isRealWeapon);
        const parsedArmour = isArmourSlot ? parseArmourStats(rawText) : null;
        const rawGearLines = normLines(rawText);
        const sceptre=parsedWeapon?.kind==="sceptre";
        if (sceptre) {
          const spirit=sceptreSpirit(parsedWeapon,rawGearLines);
          if (spirit) entries.push({text:"+"+spirit+" to Spirit",source:"gear",label:slot,nodeId:null});
        }
        const hasStructuredHeader = rawGearLines.some((l) => /^(?:Rarity:|Implicits?:|Item Class:)/i.test(l));
        const looksLikeModRx =
          /^(?:[+-]?\d|Adds |Gain |Grants |Trigger |Supported |Allocates |Cannot |Attacks |Spells |Minions |Allies |You |Enemies |Your |When |While |If |Every |Socketed |Has |Bonded:|Convert |Chaos |Physical |Elemental |Fire |Cold |Lightning |Critical |Hit |Hits |Armour |Evasion |Energy |Life |Mana |Spirit |Block |Damage |Skills |Projectiles |Bleeding |Ignite |Freeze |Shock |Poison |Chill |Curse |Flask |Charm )/i;
        let sawImplicitsHdr = false;
        let skippedHeaders = 0;
        for (const rawLine of rawGearLines) {
          if (/^Implicits?:/i.test(rawLine)) {
            sawImplicitsHdr = true;
            continue;
          }
          let line = resolveMidpointRolls(rawLine);
          if (/ per Socket filled$/i.test(line)) {
            const filled=rawGearLines.filter(l=>/^Rune:\s*\S/i.test(l)).length;
            if (!filled) continue;
            line=line.replace(/ per Socket filled$/i,"").replace(/\d+(?:\.\d+)?/,n=>String(Number(n)*filled));
          }
          if (SKIP_GEAR_LINE_RX.test(line)) continue;
          if (sceptre && (localSpiritPct.test(line) || localSpiritFlat.test(line))) continue;
          // Skip item Name & Base Type title lines in structured PoB/in-game item blocks
          if (
            hasStructuredHeader &&
            !sawImplicitsHdr &&
            skippedHeaders < 2 &&
            !looksLikeModRx.test(line) &&
            !/\d/.test(line)
          ) {
            skippedHeaders++;
            continue;
          }
          // Never double-count local weapon/armour mods already baked into parsed base stats
          if (parsedWeapon?.isRealWeapon && isLocalWeaponModLine(line)) continue;
          if (parsedArmour?.hasRealBase && isLocalArmourModLine(line)) continue;
          entries.push({
            text: line,
            isQuiver,
            weaponHand: parsedWeapon?.isRealWeapon ? (slot.startsWith("Offhand") ? "off" : "main") : null,
            source: "gear",
            label: slot,
            nodeId: null,
          });
        }
        if (typeof rawText === "string") {
          if (gearLinesBySlot.size >= 64) gearLinesBySlot.clear();
          gearLinesBySlot.set(slot, { text: rawText, bases: getBasesMap(), lines: entries.slice(start).map(line => ({ ...line })) });
        }
      }
    }
    // Transfer the amulet's stats to the summoned actor. A modifier
    // targeting its own minions does not buff that actor again.
    if (allocatedSet.has(39935)) for (const e of entries) if (e.label==="Amulet" && e.source==="gear") {
      e.original=e.text;
      // Use the same actor grammar as ordinary minion modifiers. Keep
      // nested minion bonuses scoped away from the equipped actor.
      e.text="Minions have "+e.text.replace(/^Adds /i,"");
    }
    // Mirror raw rolls before amplification. Ring III neither supplies
    // nor receives a mirror. The destination side owns the bonus.
    const sides={};
    for (let i=gearStart;i<entries.length;i++) {
      const e=entries[i];
      if (e.text==="Reflects opposite Ring" && (e.label==="Ring I" || e.label==="Ring II")) {
        const other=e.label==="Ring I"?"Ring II":"Ring I";
        for (const line of entries.filter(l=>l.label===other && !/^(Reflects opposite Ring|Mirrored)$|socketed/i.test(l.text)))
          entries.push({...line,label:e.label});
      }
      const side=e.text.match(/^(\d+)% increased bonuses gained from (left|right) Equipped Ring$/i);
      if (side) sides[side[2].toLowerCase()==="left"?"Ring I":"Ring II"]=+side[1];
    }
    if (allocatedSet.has(55208)) {
      for (const [key,item] of Object.entries(build.gear||{})) {
        const slot=evalCanonicalGearSlot(key);
        if ((slot!=="Weapon "+gearSet && slot!=="Offhand "+gearSet) || parseWeaponStats(item)?.kind!=="wand") continue;
        for(const e of entries) if(e.source==="gear" && e.label===slot) {
          e.original=e.text;
          e.text=scaleItemBonus(e.text,-50);
        }
      }
    }
    // Scale after reading the unmodified slot cache. PoB ModStore truncates
    // integer modifiers independently, including both ends of added damage.
    const scalesItem=/^\d+% increased bonuses gained from equipped (?:quiver|rings and amulets|rings|amulet)$/i;
    if (sides["Ring I"] || sides["Ring II"] || entries.some(e=>scalesItem.test(e.text))) {
      const bonus={mechanics:{}};
      for (const entry of entries) if (scalesItem.test(entry.text))
        parseLegacyModifier(entry,bonus);
      for (const entry of entries) {
        if (entry.source!=="gear") continue;
        const slot=entry.label;
        const pct=slot.startsWith("Ring ") ? (bonus.mechanics.ringEffect||0)+(sides[slot]||0) : slot==="Amulet" ? bonus.mechanics.amuletEffect :
          entry.isQuiver ? bonus.mechanics.quiverEffect : 0;
        if (!pct) continue;
        const scaled=scaleItemBonus(entry.text,pct);
        if (scaled!==entry.text) {
          entry.original=entry.text;
          entry.text=scaled;
        }
      }
    }
    if (source!=="tree" && (set==="III" ? hasInstrumentsOfPower(build,set) : allocatedSet.has(20701))) {
      const focus=Object.keys(build.gear||{}).find(k=>evalCanonicalGearSlot(k)==="Offhand "+gearSet && isFocus(build.gear[k]));
      if (focus) for (const e of entries) if (e.source==="gear" && e.label==="Offhand "+gearSet) {
        e.original=e.text;
        e.text=scaleItemBonus(e.text,-50);
      }
    }
    entries.itemCount = itemCount;
    return entries;
  }

  function resolveActivePlaystyle(build, options = {}) {
    if (options.usePlaystyle === false) return null;
    if (options._fast && options.agg?.playstyle) return options.agg.playstyle;
    if (options._contextSet === options.agg?.set && options._context && options.playstyle) return options.playstyle;
    if (options.agg?.playstyle && options.playstyle) {
      return { ...options.playstyle, states: { ...options.playstyle.states, ...options.agg.buildContext?.states } };
    }
    if (options.playstyle || build?.playstyle || options.usePlaystyle) return getPlaystyle(build, options);
    return null;
  }

  function canPlaceTotem(owner,payload,mech,states) {
    if (owner!=="Spell Totem" && owner!=="Ancestral Warrior Totem") return true;
    return !!payload && (mech.ancestralBond ||
      (states.enduranceCharges||0)+(owner==="Spell Totem"?states.powerCharges||0:0)>=3);
  }

  function aggregate(build, options = {}) {
    const source = options.source || "combined";
    const set = options.set || "I";
    const includeConditional = !!options.includeConditional;
    const raw = options.playstyle || build?.playstyle;
    const playstyle = options.usePlaystyle === false ? null : options._contextSet === set && raw ? raw : raw ? normalizePlaystyle(raw, build)
      : options.usePlaystyle ? inferBasePlaystyle(build) : defaultPlaystyle();
    let context = options._contextSet === set && options._context
      ? { ...options._context, banner: { ...options._context.banner } } : buildContext(build, { ...options, playstyle });
    if (playstyle && playstyle !== raw) Object.assign(playstyle.states, context.states);
    const conditionalPs = options._resolvedRage == null ? (playstyle && {...playstyle}) :
      { ...playstyle, states: { ...playstyle.states, rage: options._resolvedRage } };
    if (conditionalPs) {
      conditionalPs.enemyRarity = options.scenario?.enemyRarity;
      conditionalPs.enemyDistance = attackTarget(build,playstyle,options).distance;
      conditionalPs.haveTotem=(options.scenario?.activeTotems ?? build.pobConfig?.conditionHaveTotem ??
        options._haveTotem ?? context.groups.some(g=>g.actor==="totem" && g.rotating))>0;
    }
    let buckets = emptyBuckets();
    const bucketSources = new Map();
    let currentEntry = null;
    let currentCond = false;

    const recordBucketSource = (key, value) => {
      if (!currentEntry || !value) return;
      if (!bucketSources.has(key)) bucketSources.set(key, []);
      bucketSources.get(key).push({
        source: currentEntry.source,
        label: currentEntry.label,
        nodeId: currentEntry.nodeId,
        kind: currentEntry.kind || null,
        asc: !!currentEntry.asc,
        value: +Number(value).toFixed(3),
        text: currentEntry.text,
        conditional: currentCond,
      });
    };

    const wrapNumeric = (prefix, obj) =>
      new Proxy(obj, {
        set(target, prop, value) {
          const prev = target[prop];
          target[prop] = value;
          if (typeof value === "number" && typeof prev === "number") {
            const diff = +(value - prev).toFixed(4);
            if (diff !== 0) recordBucketSource(prefix + "." + String(prop), diff);
          }
          return true;
        },
      });

    // Hover batches and internal derivation read raw lines and buckets,
    // but never render grouped totals or per-stat inspection rows.
    const screening = options._screening || options._insideDerive || options._candidate || options._netParser;
    let parseView = buckets;
    if (!screening) {
      const trackedBuckets = {
        offense: wrapNumeric("offense", buckets.offense),
        defence: wrapNumeric("defence", buckets.defence),
        utility: wrapNumeric("utility", buckets.utility),
      };
      const trackedNested = {
        extra: wrapNumeric("offense.extra", buckets.offense.extra),
        extraAttack: wrapNumeric("offense.extraAttack", buckets.offense.extraAttack),
        extraPhysical: wrapNumeric("offense.extraPhysical", buckets.offense.extraPhysical),
        extraElemental: wrapNumeric("offense.extraElemental", buckets.offense.extraElemental),
        extraSpell: wrapNumeric("offense.extraSpell", buckets.offense.extraSpell),
        flatDamage: wrapNumeric("offense.flatDamage", buckets.offense.flatDamage),
        gemLevels: wrapNumeric("offense.gemLevels", buckets.offense.gemLevels),
      };
      parseView = {
        offense: new Proxy(trackedBuckets.offense, {
          get(target, prop) {
            if (prop in trackedNested) return trackedNested[prop];
            return target[prop];
          },
        }),
        defence: trackedBuckets.defence,
        utility: trackedBuckets.utility,
        mechanics: buckets.mechanics,
      };
    }
    const uniqueIds = getEffectiveNodeIds(build, set);
    const entries = collectEntries(build, {
      source, set, _effectiveIds:uniqueIds,
      _equippedWeapon:options._equippedWeapon,
      allowLockedWeaponFallback: !!options.allowLockedWeaponFallback,
    });
    if (conditionalPs && (uniqueIds.includes(8867) || (options.scenario?.arcaneSurge??build.pobConfig?.buffArcaneSurge)))
      conditionalPs.arcaneSurge=true;
    // Global stat probes use the same modifier parser without adding a gear
    // slot (which would disable the empty-build reference gear baseline).
    if (options.statProbe) entries.push({ text: options.statProbe, source: "gear", label: "Stat probe" });
    const rawByCategory = { offense: [], defence: [], utility: [] };
    const conditionalByCategory = { offense: [], defence: [], utility: [] };
    const rawGrouped = { offense: new Map(), defence: new Map(), utility: new Map() };
    const notableNames = [];
    const unmodeled = [];

    let hasRanged=false;
    let hasMonk=build.cls==="Monk";
    for (const id of uniqueIds) {
      const node = typeof N !== "undefined" && N[id];
      if (!node) continue;
      if (!hasRanged && node.a && ["Deadeye","Pathfinder","Amazon","Ritualist","Spirit Walker"].includes(node.a)) hasRanged=true;
      if (node.a && !hasMonk) hasMonk=node.a==="Invoker" || node.a==="Acolyte of Chayula" || node.a==="Martial Artist";
      if (node.k === "big" || node.k === "key") {
        const data = passiveForBuild(node, build);
        notableNames.push({ id, name: data ? data[0] : node.name, stats: data ? data[1] : node.stats || [], kind: node.k, asc: !!node.a });
      }
    }

    if (source!=="gear" && uniqueIds.includes(39552) && options.scenario?.tattoos) {
      for (const [slot,limit] of Object.entries({helmet:1,body_armour:2,gloves:1,boots:1})) {
        const ids=options.scenario.tattoos[slot];
        if (!Array.isArray(ids)) continue;
        for (const id of ids.slice(0,limit)) {
          const rune=loopData?.runes?.find(r=>r.kind==="rune" && r.id===id && r.reqLevel<=build.level);
          const mod=rune?.bySlot[slot] || rune?.bySlot.armour;
          if (!mod || mod.local) {
            unmodeled.push({nodeId:39552,label:"Runic Meridians",text:"Unsupported tattoo in "+slot+": "+id});
            continue;
          }
          for (const text of mod.stats) entries.push({text,source:"tree",label:rune.name,nodeId:39552});
        }
      }
    }
    const normalBody = source !== "tree" && uniqueIds.includes(9988) && smithBody(build);
    const forgeCount = normalBody ? uniqueIds.filter(id=>N[id]?.k==="big" && N[9988].e.has(id)).length : 0;
    const isBondedActive =
      !!options.bondedActive || source!=="gear" && uniqueIds.includes(42253);

    // Candidate allocations append additions after the surviving shared
    // passives. Memoize that exact ordered parser prefix per baseline and
    // resolved condition input. Re-run context, suffix, rollups and rotation.
    const prefix = options._candidate || options._netParser || options._capturePrefix;
    let prefixKey, end = 0;
    if (prefix && source !== "gear") {
      while (end < entries.length && prefix.shared.has(entries[end].nodeId)) end++;
      if (end) prefixKey = JSON.stringify([set, isBondedActive, conditionalPs, includeConditional,
        uniqueIds.includes(30115), uniqueIds.includes(46454), normalBody, forgeCount,
        build.ids.filter(id => prefix.shared.has(id))]);
    }
    const saved = (options._candidate || options._netParser) && prefixKey && prefix.parsed.get(prefixKey);
    if (saved) {
      const { offense, defence, utility, mechanics } = cloneAggFast(saved.buckets);
      parseView = buckets = { offense, defence, utility, mechanics };
      for (const cat in rawByCategory) {
        rawByCategory[cat] = saved.raw[cat].slice();
        conditionalByCategory[cat] = saved.conditional[cat].slice();
      }
      unmodeled.push(...saved.unmodeled);
    }
    for (let index = saved ? end : 0; index <= entries.length; index++) {
      if (!saved && prefixKey && index === end && prefix.parsed.size < 64) {
        const copy = rows => ({ offense:rows.offense.slice(), defence:rows.defence.slice(), utility:rows.utility.slice() });
        prefix.parsed.set(prefixKey, { buckets:cloneAggFast(buckets), raw:copy(rawByCategory),
          conditional:copy(conditionalByCategory), unmodeled:unmodeled.slice() });
      }
      if (index === entries.length) break;
      const entry = entries[index];
      if (entry.label==="Jewel 17788") entry.text=scaleItemBonus(entry.text,100);
      const bondedM = entry.text.match(/^Bonded:\s*(.+)$/i);
      const isBondedLine = !!bondedM;
      const forge = entry.text.startsWith("Body Armour grants ");
      const cond = forge || (isBondedLine ? !isBondedActive : isConditional(entry.text));
      let cat = null;
      let activeRate = 0;
      let condMatched = false;
      entry.set = set;
      currentEntry = entry;
      currentCond = cond;
      if (forge) {
        condMatched = true;
        if (normalBody) cat = parseModifier(entry, parseView);
        activeRate = cat ? 1 : 0;
      } else if (isBondedLine) {
        const inner = { ...entry, text: bondedM[1].trim() };
        if (isBondedActive) {
          cat = parseModifier(inner, parseView, includeConditional, 1);
          activeRate = cat ? 1 : 0;
          condMatched = true;
        } else {
          // Recognized Shaman-only Bonded rune modifier (inactive on non-Shaman builds)
          condMatched = true;
          activeRate = 0;
        }
      } else if (!cond) {
        cat = parseModifier(entry, parseView, false, 1);
        activeRate = cat ? 1 : 0;
      } else if (includeConditional) {
        cat = parseModifier(entry, parseView, true, 1);
        activeRate = cat ? 1 : 0;
        condMatched = !!cat;
      } else if (playstyle) {
        const res = parseConditionalModifier(entry, parseView, conditionalPs, build);
        if (res) {
          condMatched = res.matched;
          cat = res.cat;
          activeRate = res.rate || 0;
        }
      } else {
        // Equipment-bound scaling (e.g. Chernobog's Pillar / Lay Siege / Shield Damage) still parses even without playstyle
        const res = parseConditionalModifier(entry, parseView, defaultPlaystyle(), build);
        if (res && res.rate > 0 && /chance to block|holding a shield/i.test(entry.text)) {
          condMatched = res.matched;
          cat = res.cat;
          activeRate = res.rate;
        }
      }
      if (entry.text.startsWith("+200 to Armour for each Connected") && buckets.mechanics.armourPerForge) {
        parseView.defence.armourFlat += buckets.mechanics.armourPerForge * forgeCount;
        activeRate = forgeCount ? 1 : 0;
      }
      if (entry.nodeId === 9988 && buckets.mechanics.normalBodyOnly && !normalBody && !entry.text.startsWith("+200"))
        unmodeled.push({...entry,text:"Smith’s Masterwork requires Normal Body Armour. Forging is inactive."});
      if (entry.nodeId === 47184 || entry.nodeId === 39411 && entry.text.startsWith("Grants"))
        unmodeled.push({...entry,text:entry.label+" summons are resolved without estimating their attack DPS."});
      currentEntry = null;
      currentCond = false;

      const finalCat = cat || classifyCategory(entry.text);
      const item = {
        ...entry,
        category: finalCat,
        totalsCategory: screening ? null : classifyTotalsCategory(entry.text),
        conditional: cond,
        parsed: !!cat,
        activeRate,
        condMatched,
      };
      if (!cat && /attack speed (?:with|while)|damage as extra/i.test(entry.text)) {
        item.decision = effectDecision(null, condMatched ? "skipped" : "blocked", condMatched ? "inactive" : "unresolved");
      }
      rawByCategory[finalCat].push(item);
      if (cond) {
        conditionalByCategory[finalCat].push(item);
      }
      // Track unmodeled mechanical lines on notables/keystones (and non-numeric lines)
      const missingGearScale = entry.source === "gear" &&
        /per \d+ (?:strength|dexterity|intelligence)$|global armour, evasion and energy shield$/i.test(entry.text);
      if (!cat && (missingGearScale || !condMatched || activeRate > 0)) {
        const isSmallAttr = entry.kind === "small" && /^choose|^attribute/i.test(entry.text);
        if (!isSmallAttr && (cond || unsupportedLucky(entry.text) || missingGearScale || entry.kind === "key" || entry.kind === "big" || !/^[+-]?\d/.test(entry.text))) {
          unmodeled.push({
            nodeId: entry.nodeId,
            label: entry.label,
            kind: entry.kind || (entry.source === "gear" ? "gear" : "small"),
            text: entry.text,
            source: entry.source,
          });
        }
      }
      if (screening) continue;
      // Group identical numeric lines for raw inspection
      const gm = entry.text.match(/^([+-]?\d+(?:\.\d+)?)(%?) (.+)$/);
      const groupKey = gm ? `${cond ? "[Cond] " : ""}${gm[2]} ${gm[3]}` : `${cond ? "[Cond] " : ""}${entry.text}`;
      const map = rawGrouped[finalCat];
      if (!map.has(groupKey)) {
        map.set(groupKey, {
          key: groupKey,
          label: gm ? gm[3] : entry.text,
          unit: gm ? gm[2] : "",
          value: gm ? Number(gm[1]) : null,
          count: 1,
          conditional: cond,
          sources: [{ source: entry.source, label: entry.label, nodeId: entry.nodeId }],
        });
      } else {
        const rec = map.get(groupKey);
        if (gm && rec.value != null) rec.value = +(rec.value + Number(gm[1])).toFixed(3);
        rec.count += 1;
        rec.sources.push({ source: entry.source, label: entry.label, nodeId: entry.nodeId });
      }
    }


    if (source!=="gear" && (hasMonk || options.scenario?.comboEvents)) {
      const cfg=build.pobConfig;
      const sc=cfg ? {unbound:cfg.Unbound,purpleFlames:cfg.purpleFlameStacks,
        unravel:cfg.conditionUnravelling?.toLowerCase(),...options.scenario} : options.scenario;
      AtlasBuildContext.applyMonk(context,buckets,sc,name=>{
        const gem=loopData?.getGemCurve(name,"active");
        const lv=gem && loopData.playability.inferLegalGemLevel(gem,build.level);
        return gem?.levels?.[lv]?.extraStats || {};
      },screening || options._fast);
    }
    // Inactive items have no score effect except for empty-slot bonuses.
    const skipItems=screening && !buckets.mechanics.emptyCharmSpirit &&
      !build.activeSlots && !options.scenario?.activeSlots;
    if (!skipItems && (buckets.mechanics.consumableMods || buckets.mechanics.emptyCharmSpirit ||
        source!=="tree" && Object.keys(build.gear||{}).some(k=>/^(?:Charm|Flask)/i.test(k)))) {
      const gear=source==="tree"?{}:Object.fromEntries(Object.entries(build.gear||{}).map(([slot,text])=>[evalCanonicalGearSlot(slot),text]));
      AtlasBuildContext.applyConsumables(context,buckets,gear,build.activeSlots,options.scenario||{},
        text=>parseModifier({text,source:"gear",label:"Active charm"},buckets));
    }
    if (source!=="gear" && hasRanged) {
      AtlasBuildContext.applyRanged(context,buckets,build,new Set(uniqueIds),options.scenario||{},name=>{
        const gem=loopData?.getGemCurve(name,"active");
        const level=options.gemLevel || (gem && loopData.playability.inferLegalGemLevel(gem,build.level));
        return {...gem?.constantStats,...gem?.levels?.[level]?.extraStats};
      },loopData?.runes,set,evalCanonicalGearSlot);
      if (context.ranged.companionPct) {
        const w=getEquippedWeapon(build,set,options);
        context.ranged.companionAdded=Object.fromEntries(DAMAGE_TYPES.map(type=>{
          const range=w.mainHand?.damage[type];
          return [type,range ? [range.min,range.max].map(v=>v*context.ranged.companionPct/100) : [0,0]];
        }));
      }
    }
    AtlasBuildContext.applyActorEffects(context,buckets,options.scenario || {},(group,name=group.name)=>{
      const gem=loopData?.getGemCurve(name,"active");
      const level=options.gemLevel || build.skillMeta?.[group.idx]?.level ||
        build.skillDetails?.[group.idx]?.gems?.[group.activeSocket]?.level || defaultGemLevel(build);
      return {...gem?.constantStats,...gem?.levels?.[level]?.extraStats,level};
    });
    if (playstyle) AtlasBuildContext.applyKnight(context, buckets, options.scenario);
    if (buckets.mechanics.armourPerForge) context.masterwork = {normalBody,forgeCount,armour:forgeCount*buckets.mechanics.armourPerForge};
    if (buckets.mechanics.corpseLifePct || buckets.mechanics.ancestralSpirits || uniqueIds.includes(60298)) {
      const sc = options.scenario || {};
      context.warrior = {
        corpsePhysical: buckets.mechanics.corpseLifePct && context.groups.some(g=>g.types.includes("Warcry")) ?
          Math.max(0,Number(sc.explodedCorpseLife)||0)*buckets.mechanics.corpseLifePct/100 : 0,
        spiritTriggers: buckets.mechanics.ancestralSpirits && context.groups.some(g=>g.types.includes("SummonsTotem")) ?
          Math.max(0,Math.floor(sc.totemsSummoned || 0)) : 0,
        temperEmpowers: context.skills.includes("Temper Weapon") ? Math.max(0,Math.min(12,3*Math.floor(sc.temperStrikes || 0))-Math.max(0,Math.floor(sc.temperUses || 0))) : 0,
      };
    }
    // Honour disabled tree skills and resolve the selected Forge variant
    // from the same group as the reservation and Ward cost.
    const grantActive = name => context.groups.some(g=>g.name===name);
    if (buckets.mechanics.forgeSkill)
      buckets.mechanics.forgeSkill=context.groups.find(g=>g.id.startsWith("node:15622:"))?.name;
    if (buckets.mechanics.sorceryWard && !grantActive("Sorcery Ward")) buckets.mechanics.sorceryWard=false;
    if (buckets.mechanics.virtuousBarrier && grantActive("Virtuous Barrier")) {
      // CalcSetup seeds three of each. Count each socketed active once,
      // even when the gem supplies several attacks or a command.
      const motes=context.motes={str:3,dex:3,int:3};
      for (const group of context.groups) {
        if (group.idx==null) continue;
        const gem=loopData?.getGemCurve(group.name,"active");
        if (!gem?.tier) continue;
        const req=gem.requirements||[gem.color];
        for (const key of req) if (key in motes) motes[key]+=req.length===1?2:1;
      }
      const d=buckets.defence;
      d.lifePct+=2*motes.str;
      d.armourPct+=5*motes.dex;
      d.evasionPct+=5*motes.dex;
      d.esPct+=5*motes.dex;
      d.lifeRegenRate+=5*motes.int;
      buckets.utility.manaRegenRate+=5*motes.int;
    }
    if (buckets.mechanics.stolenSight && conditionalPs?.states.enemyBlinded && conditionalPs.states.enemyInPresence) {
      // Data/Misc StolenSightBuff constants, with explicit presence.
      buckets.mechanics.evasionMult=(buckets.mechanics.evasionMult??1)*1.2;
      buckets.utility.accuracyMore*=1.2;
      buckets.offense.critChance+=30;
    }
    // Data/Skills/act_{str,int}.lua supplies a distinct aura per totem.
    // The scenario identifies placed totems in range. Duplicates do not
    // stack, and a missing or disabled group cannot supply an aura.
    if (buckets.mechanics.embankment && options.scenario?.activeEmbankments) {
      const o=buckets.offense, u=buckets.utility;
      const auras=buckets.mechanics.activeEmbankments=[];
      for (const name of new Set(options.scenario.activeEmbankments)) {
        if (!grantActive(name)) continue;
        switch(name) {
          case "Dark Effigy": o.dot+=40; break;
          case "Ancestral Warrior Totem": u.gloryGen+=40; break;
          case "Artillery Ballista": o.skillSpeed+=20; o.totemPlacementSpeed+=20; break;
          case "Mortar Cannon": o.extra.fire+=25; break;
          case "Shockwave Totem": u.aoe+=30; break;
          case "Siege Ballista": buckets.mechanics.siegeAura=true; break;
          case "Spell Totem": o.critChance+=50; break;
          default: continue;
        }
        auras.push(name);
      }
    }
    const thrown = buckets.offense.thrown;
    if (thrown && context.warband) {
      // The thrown weapon is unavailable. Its typed ranges must be supplied
      // separately, never double-count the active hand as a thrown weapon.
      const range = options.scenario?.thrownWeapon?.[thrown.type];
      if (range?.min >= 0 && range.max >= range.min) {
        buckets.offense.flatAttackMin[thrown.type] += range.min * thrown.pct/100;
        buckets.offense.flatAttackMax[thrown.type] += range.max * thrown.pct/100;
      }
    }
    if (buckets.mechanics.restraint) buckets.defence.delayedLife =
      Math.min(.5,.005 * Math.max(0,conditionalPs?.states?.rage || 0));
    // Roll up defence, resistance, and attribute totals cleanly
    rollupAggTotals(buckets, true);

    if (build.skills?.some(g=>g.length>1)) {
      const {links} = attributesAndLinks(build,buckets.utility,options,set);
      context = AtlasBuildContext.withLinks(context,links);
    }
    const ascendancyIds = uniqueIds.filter((i) => typeof N !== "undefined" && N[i]?.a);
    const ascPoints = ascendancyIds.filter((i) => !N[i].isFreeAllocate).length;
    const passivePoints = uniqueIds.length - ascendancyIds.length;

    const result = {
      source,
      set,
      includeConditional,
      playstyle,
      buildContext: context,
      itemCount: entries.itemCount || 0,
      ...buckets,
      bucketSources,
      rawByCategory,
      conditionalByCategory,
      rawGrouped: {
        offense: [...rawGrouped.offense.values()],
        defence: [...rawGrouped.defence.values()],
        utility: [...rawGrouped.utility.values()],
      },
      notables: notableNames,
      unmodeled,
      points: {
        total: passivePoints + ascPoints,
        ...(buckets.utility.extraWeaponSet || buckets.utility.extraPoints ? {
          weaponSets:2 + (buckets.utility.extraWeaponSet || 0),
          sharedAdjustment:(buckets.utility.extraPoints || 0) - (buckets.utility.weaponSetPoints || 0),
          setAdjustment:buckets.utility.weaponSetPoints || 0,
        } : {}),
        passive: passivePoints,
        ascendancy: ascPoints,
        shared: uniqueValidNodeIds(build?.ids).length,
        set1: uniqueValidNodeIds(build?.set1).length,
        set2: uniqueValidNodeIds(build?.set2).length,
      },
    };
    // Spirit depends on the complete aggregate (including equipment, links and
    // Life conversions). Reparse blocked auras once so conditional modifiers,
    // defences and receipts all see the same state.
    if (context.requiresSpirit && !context.spiritBlocked &&
        evaluateDefences(build,result,playstyle,{...options,_fast:true}).budget?.overBudget) {
      return aggregate(build,{...options,_spiritBlocked:true,_context:null,_contextSet:null});
    }
    // Meta payloads require charges and Ancestral Bond requires unreserved Spirit.
    // Resolve the default after gear, socket legality and reservations are known.
    if (conditionalPs?.haveTotem && options._haveTotem==null && options.scenario?.activeTotems==null &&
        build.pobConfig?.conditionHaveTotem==null && (result.mechanics.ancestralBond ||
          context.groups.some(g=>g.name==="Spell Totem" || g.name==="Ancestral Warrior Totem"))) {
      const {links,budget}=evaluateDefences(build,result,playstyle,{...options,_fast:true});
      const available=(!result.mechanics.ancestralBond || budget?.bondTotems>0) &&
        context.groups.some(g=>g.rotating && g.actor==="totem" && canPlaceTotem(g.name,
          links?.groups[g.idx]?.some(link=>link.gem?.gemType==="active" &&
            SupportAdvisor.canSocketActiveInMeta(loopData.getGemCurve(g.name,"active"),link.gem)),
          result.mechanics,context.states));
      if (!available) return aggregate(build,{...options,_haveTotem:false});
    }
    // Check the rounded reservation after all Life modifiers. Don't reuse
    // a derived state across a refund or override an explicit false pin.
    if (playstyle && !options._resolvedLowLife && !playstyle.states.lowLife &&
        result.utility.resourceMods.some(m=>m.resource==="life" && /^reserve/.test(m.stat))) {
      const pin = options.scenario?.states?.lowLife ?? options.scenario?.pinnedStates?.lowLife ??
        options.pinnedStates?.lowLife ?? playstyle.pinnedStates?.lowLife ?? build.pinnedStates?.lowLife ??
        (playstyle.manualOverrides?.lowLife ? playstyle.states.lowLife : undefined);
      if (pin == null) {
        const {totalLife,budget}=evaluateDefences(build,result,playstyle,{...options,_fast:true});
        if (totalLife>1 && budget?.freeLife<=totalLife*.35)
          return aggregate(build,{...options,_resolvedLowLife:true,_context:null,_contextSet:null,
            playstyle:{...playstyle,states:{...playstyle.states,lowLife:true}}});
      }
    }
    // Payoffs can precede generators in the tree or on a different item.
    // Resolve them once against the complete pre-payoff skill and cap.
    if (playstyle && options._resolvedRage == null && (result.mechanics.hasRagePayoff || result.mechanics.restraint)) {
      const ramp = computeRageRamp(build, result, playstyle, options);
      const resolved = ramp.avgRage === playstyle.states.rage ? result :
        aggregate(build, { ...options, playstyle, _resolvedRage: ramp.avgRage });
      if (resolved.mechanics.restraint && ramp.mode === "auto" && ramp.hasGenerator)
        resolved.mechanics.restraintRamp = true;
      return resolved;
    }
    return result;
  }

  // =========================================================================
  // PoE 2 1.0 Defence, Deterministic Max Hit & EHP Engine
  // Calibrated against Path of Building 2 (LuaJIT) CalcDefence.lua
  // =========================================================================
  const CLASS_BASE_ATTRS = {
    Warrior: { str: 15, dex: 7, int: 7, arm: 3200, eva: 200, es: 0 },
    Monk: { str: 7, dex: 11, int: 11, arm: 200, eva: 2200, es: 220 },
    Ranger: { str: 7, dex: 15, int: 7, arm: 200, eva: 3200, es: 80 },
    Huntress: { str: 7, dex: 15, int: 7, arm: 300, eva: 3000, es: 80 },
    Mercenary: { str: 11, dex: 11, int: 7, arm: 1800, eva: 1800, es: 0 },
    Duelist: { str: 11, dex: 11, int: 7, arm: 1800, eva: 1800, es: 0 },
    Shadow: { str: 7, dex: 11, int: 11, arm: 200, eva: 2200, es: 220 },
    Witch: { str: 7, dex: 7, int: 15, arm: 0, eva: 200, es: 360 },
    Sorceress: { str: 7, dex: 7, int: 15, arm: 0, eva: 150, es: 380 },
    Druid: { str: 11, dex: 7, int: 11, arm: 2200, eva: 200, es: 220 },
  };

  /**
   * Closed-form PoE 2 Armour Max Hit solver:
   * Solves H * (1 - min(0.90, flatPDR + armour / (armour + 10 * H))) * lessTaken = pool
   * where `lessTaken` is the multiplicative post-armour factor (e.g. (1 - res) * damageTakenMult).
   */
  function solveArmourMaxHit(pool, armour, flatPDR = 0, lessTaken = 1) {
    if (!Number.isFinite(pool) || pool <= 0) return 0;
    const lt = Math.max(0.01, Number(lessTaken) || 1);
    const target = pool / lt;
    const pdr = Math.max(0, Math.min(0.9, Number(flatPDR) || 0));
    const arm = Math.max(0, Number(armour) || 0);
    if (pdr >= 0.9) return target / 0.1;
    if (arm <= 0) return target / (1 - pdr);
    const a = 1 - pdr;
    // Quadratic: (10*a)*H^2 + (-pdr*arm - 10*target)*H - target*arm = 0
    const A = 10 * a;
    const B = -pdr * arm - 10 * target;
    const C = -target * arm;
    const H = (-B + Math.sqrt(Math.max(0, B * B - 4 * A * C))) / (2 * A);
    const pdrAtH = pdr + arm / (arm + 10 * H);
    if (pdrAtH > 0.9) return target / 0.1;
    return H;
  }

  const _FAST_EMPTY_EQUIPPED = {
    armour: 0,
    evasion: 0,
    es: 0,
    ward: 0,
    block: 0,
    pieces: 0,
    bodyArmour: 0,
    shieldArmour: 0,
    shieldBlock: 0,
    hasShield: false,
  };

  const hitOrder = ["phys", "lightning", "cold", "fire", "chaos"];
  function drainDefensivePools(byType, pools, protection) {
    // CalcDefence.lua 535–631. Shared ally and Guard pools are consumed in
    // damage order. ES and mana run in reverse order, chaos costs 2 ES.
    const poolSplit = { companion: 0, guard: 0, ward: 0, es: 0, mana: 0, life: 0, overkill: 0, esSpent: 0 };
    const remaining = { ...byType };
    for (const type of hitOrder) {
      const ally = Math.min(protection.life - poolSplit.companion, remaining[type] * protection.diversionPct / 100);
      poolSplit.companion += ally;
      remaining[type] -= ally;
      if (protection.totemLife) {
        const amount = Math.min(protection.totemLife - (poolSplit.totem || 0), remaining[type] * protection.totemShare);
        poolSplit.totem = (poolSplit.totem || 0) + amount;
        remaining[type] -= amount;
      }
      if (protection.shadeLife) {
        const amount=Math.min(protection.shadeLife-(poolSplit.shade||0),remaining[type]*.2);
        remaining[type]-=amount;
        poolSplit.shade=(poolSplit.shade||0)+amount;
      }
      if (protection.sharedWard || (protection.elementalWard && type!=="phys" && type!=="chaos")) {
        const amount=Math.min(protection.sorceryWard-(poolSplit.sorceryWard||0),remaining[type]);
        remaining[type]-=amount;
        poolSplit.sorceryWard=(poolSplit.sorceryWard||0)+amount;
      }
      const guard = Math.min(protection.guard - poolSplit.guard, remaining[type]);
      poolSplit.guard += guard;
      remaining[type] -= guard;
    }
    for (let i = hitOrder.length - 1; i >= 0; i--) {
      const type = hitOrder[i];
      let damage = remaining[type];
      const ward = Math.min(pools.ward - poolSplit.ward, damage);
      poolSplit.ward += ward;
      damage -= ward;
      const cost = type === "chaos" ? 2 : 1;
      const fraction=type==="phys" || type==="chaos" ? pools.shared : pools.elemental;
      let available=(pools.es-poolSplit.esSpent)/cost;
      if (pools.bypass && !pools.eternal) {
        const lifeLeft=pools.life-poolSplit.life;
        const backing=lifeLeft+Math.min(pools.mana-poolSplit.mana,fraction===1?Infinity:lifeLeft*fraction/(1-fraction));
        available=Math.min(available,backing*(1/pools.bypass-1/cost));
      }
      const es = Math.min(available, damage*(1-pools.bypass));
      poolSplit.esSpent += es * cost;
      poolSplit.es += es;
      damage -= es;
      if (pools.eternal && pools.bypass && available > 0) {
        const prevented=pools.bypass === 1 ? damage : Math.min(damage,es*pools.bypass/(1-pools.bypass));
        poolSplit.eternal=(poolSplit.eternal||0)+prevented;
        damage-=prevented;
      }
      const mana = Math.min(pools.mana - poolSplit.mana, damage*fraction);
      poolSplit.mana += mana;
      damage -= mana;
      const life = Math.min(pools.life - poolSplit.life, damage);
      poolSplit.life += life;
      poolSplit.overkill += damage - life;
    }
    return poolSplit;
  }

  function resolveBuildLinks(build,defences,set,extraLineage=0) {
    const {totalStr:str,totalDex:dex,totalInt:int} = defences;
    return SupportAdvisor.resolveLinks(build,loopData.getGemCurve,{str,dex,int},
      set,triggerIndex,eligibleTriggerSpell,1+extraLineage);
  }

  function attributesAndLinks(build,u,options,set) {
    const clsBase = CLASS_BASE_ATTRS[build?.cls] || {str:10,dex:10,int:10};
    // Total Attributes (exact PoE 2 base + tree/gear + unassigned travel split softly when no attrOverrides)
    const anySplit = build?.attrOverrides ? 0 : Math.round((u.anyAttr || 0) / 3);
    const less = u.lessAttributes ? 0.8 : 1;
    const resolve = (base, flat, pct) => {
      const multiplier = Math.max(0, 1 + ((u.attrPct || 0) + (pct || 0)) / 100);
      return Math.max(0, Math.round(less * (base + (flat || 0) + anySplit) * multiplier));
    };
    const totalStr = resolve(clsBase.str, u.totalStr, u.strPct);
    const totalDex = resolve(clsBase.dex, u.totalDex, u.dexPct);
    const totalInt = resolve(clsBase.int, u.totalInt, u.intPct);

    let links = null;
    if (loopData && typeof SupportAdvisor !== "undefined" && build.skills?.some(g=>g.length>1)) {
      const cache = options._resourceCache || {};
      const key = [set,u.extraLineage,Math.floor(totalStr/5),Math.floor(totalDex/5),Math.floor(totalInt/5)].join("/");
      links = cache[key] ||= resolveBuildLinks(build,{totalStr,totalDex,totalInt},set,u.extraLineage);
    }
    return {totalStr,totalDex,totalInt,links};
  }

  function evaluateDefences(build, agg, playstyle = null, options = {}) {
    const ps = playstyle || resolveActivePlaystyle(build, options) || defaultPlaystyle();
    const d = agg.defence;
    const u = agg.utility;
    const mech = agg.mechanics || {};
    const set = options.set || agg.set || "I";
    const level = Math.max(1, Math.min(100, Number(build?.level) || 68));
    const clsBase = CLASS_BASE_ATTRS[build?.cls] || { str: 10, dex: 10, int: 10, arm: 1500, eva: 1500, es: 160 };

    // Atlas level bands are estimates. PoB 2 18719539 ConfigOptions.lua
    // defines -10 per act through Act 6 and -60 endgame. Keep Atlas maps at -50.
    const act = level < 16 ? 1 : level < 31 ? 2 : level < 46 ? 3 : level < 56 ? 4 : level < 65 ? 5 : 6;
    const custom = [options.resistPenalty, ps.resistPenalty].find(v => v != null && Number.isFinite(Number(v)));
    const imported = build?.pobConfig?.resistancePenalty;
    const campaign = ps.target === "campaign";
    const resistPenalty = custom != null ? Number(custom)
      : options.source === "tree" ? 0
      : Number.isFinite(imported) ? imported
      : campaign ? 0 : (1 - act) * 10;
    const resistSource = custom != null ? "Override" : Number.isFinite(imported) ? "PoB"
      : campaign ? "Campaign" : act === 6 ? "Endgame" : "Act " + act;
    const enemyElePen =
      options.enemyElePen != null && Number.isFinite(Number(options.enemyElePen))
        ? Math.max(0, Number(options.enemyElePen))
        : Number(ps.enemyElePen) || 0;

    // Campaign permanent quest baselines (Act 1 Candlemass +20 Life, Interlude +5% Life/Mana, Spirit bosses 100)
    const applyCampaign = options.includeCampaignQuests !== false && options.source !== "tree";
    const campaignLifeFlat = applyCampaign && level >= 15 ? 20 : 0;
    const campaignLifePct = applyCampaign && resistPenalty < 0 && level >= 60 ? 5 : 0;
    const campaignManaPct = applyCampaign && resistPenalty < 0 && level >= 60 ? 5 : 0;
    const baseSpirit = applyCampaign
      ? level >= 55
        ? 100
        : level >= 35
          ? 60
          : level >= 15
            ? 30
            : 0
      : 0;

    const {totalStr,totalDex,totalInt,links} = attributesAndLinks(build,u,options,set);
    // Giant's Blood halves the Life bonus per point of Strength.
    const inherent=u.doubledAttributes?2:1;
    const strLife = inherent * totalStr * (mech.giantsBlood ? 1 : 2);
    // CalcSetup counts socket colours globally, including ties. Integrated
    // Efficiency below uses the current skill's accepted supports instead.
    const colours=links?.used;
    const most=colours && (mech.redCrit || mech.blueCost || mech.greenMovement) && Math.max(colours.str,colours.dex,colours.int);
    const gemStudded=most ? {red:mech.redCrit && colours.str===most,green:mech.greenMovement && colours.dex===most,blue:mech.blueCost && colours.int===most}:null;
    const infusion=(colour,enabled)=>enabled && colours ? Math.floor(colours[colour]/3):0;
    // Equipped armour bases (or smooth class-appropriate reference when no armour is equipped)
    const equipped =
      options.source === "tree"
        ? _FAST_EMPTY_EQUIPPED
        : options._equippedArmour?.equipmentRules === equipmentRules(build,set,mech)
          ? options._equippedArmour
          : getEquippedArmourDefences(build, set, {agg,allowLockedWeaponFallback:!!options.allowLockedWeaponFallback});
    const rawLife = (mech.crimsonPower?equipped.bodyEs||0:0) + 28 + 12 * (level - 1) + campaignLifeFlat + strLife + (d.lifeFlat || 0);
    const lifeBeforeCI = Math.max(
          1,
          Math.round(rawLife * (1-(d.lifeToEs||0)/100) * Math.max(0.1, 1 + ((d.lifePct || 0) + campaignLifePct) / 100) * (1 + (mech.lifeMore || 0)) * (mech.lessLife?.85:1)),
        );

    // Total Mana & Spirit: PoE 2 1.0 base 34 + 4*(level-1) + Int*2 + flat Mana
    const resources = u.resourceMods || [];
    const totalLife = mech.chaosInoculation ? 1 : lifeBeforeCI;
    const perLife = pool => resources.reduce((sum, m) => sum +
      (m.stat === "perLife" && m.resource === pool ? Math.floor((pool==="es"?totalLife:lifeBeforeCI) / m.value) : 0), 0);
    const chestSpirit=(mech.spiritFromEs ? Math.floor((equipped.bodyEs || 0)/8) : 0)+
      (mech.spiritFromEva ? Math.floor((equipped.bodyEvasion || 0)/20) : 0);
    const gearLoss = resources.some(m => m.stat === "noGearSpirit") ? u.gearSpirit : 0;
    const spiritMult = resources.reduce((v,m) => m.stat === "pool" ? v * (1 + m.value / 100) : v, 1);
    const totalSpirit = resources.some(m => m.stat === "noSpirit") ? 0 : Math.max(0, Math.round(
      (baseSpirit + perLife("spirit") + u.spiritFlat + chestSpirit - gearLoss) * (1 + u.spiritPct / 100) * spiritMult));

    const usingRefGear =
      equipped.pieces === 0 &&
      (d.armourFlat || 0) === 0 &&
      (d.evasionFlat || 0) === 0 &&
      (d.esFlat || 0) === 0 &&
      options.useRefGear !== false &&
      (options._hasGear != null ? !options._hasGear : Object.keys(build?.gear || {}).length === 0);
    const lvlScale = Math.max(0.25, Math.min(1.4, level / 68));
    const baseEs =
      (usingRefGear ? Math.round(clsBase.es * lvlScale) : equipped.es) + (d.esFlat || 0) + perLife("es");
    // CalcDefence: conversion precedes destination scaling. Global
    // increased ES does not apply to the Mana received from base ES.
    const rawMana = (mech.eldritchBattery ? baseEs : 0) + perLife("mana") + 34 + 4 * (level - 1) + totalInt * 2 * inherent + (u.manaFlat || 0);
    const totalMana = mech.noMana ? 0 : Math.max(
      0,
      Math.round(rawMana * Math.max(0.1, 1 + ((u.manaPct || 0) + campaignManaPct) / 100) * (mech.lessMana?.85:1)),
    );
    const manaAsArmour = totalMana * ((d.manaAsArmourPct || 0) / 100);
    const baseArmour =
      (usingRefGear ? Math.round(clsBase.arm * lvlScale) : equipped.armour) +
      (d.armourFlat || 0) +
      manaAsArmour;
    // Data/Misc.lua base_evasion_rating also converts under Iron Reflexes.
    const charBaseEva = 7;
    const baseEvasion =
      (usingRefGear ? Math.round(clsBase.eva * lvlScale) : equipped.evasion) +
      charBaseEva + (d.evasionFlat || 0);
    const forgedWard=(mech.forgeArmour ? Math.floor(((equipped.bodyArmour||0)+(equipped.bodyEvasion||0))/5):0)+
      (mech.forgeEs ? 2*Math.floor((equipped.bodyEs||0)/5):0);
    const totalWard=Math.max(0,Math.round(((equipped.ward||0)+(d.wardFlat||0)+forgedWard)*(1+(d.wardPct||0)/100)));

    const buffFx =
      options._buffEffects ||
      (ps && ps.buffUptimes && Object.keys(ps.buffUptimes).length
        ? computeActiveBuffEffects(build, ps, options)
        : null);
    // Sturdy Metal: "80% increased Armour from Equipped Body Armour" adds +bodyArmourInc% specifically to Body Armour
    const bodyArmBonus = equipped.bodyArmour * ((d.bodyArmourInc || 0) / 100 +
      (mech.bodyArmourMore || 0) * (1 + ((d.totalArmourPct || 0) + (d.bodyArmourInc || 0)) / 100));
    const wardPenalty=mech.wardPenalty ? .5 : 1;
    const scavengedArmMult = wardPenalty*(buffFx && buffFx.moreArmourPct > 0 ? 1 + buffFx.moreArmourPct / 100 : 1);
    let totalArmour;
    let totalEvasion;
    // CalcDefence converts base Evasion, then scales only the destination.
    // The connected Monk has 1590 Armour with Protect both on and off.
    if (mech.ironReflexes) {
      totalArmour = Math.max(
        0,
        Math.round(
          ((baseArmour + baseEvasion) *
            Math.max(0, 1 + (d.totalArmourPct || 0) / 100) +
            bodyArmBonus) *
            scavengedArmMult,
        ),
      );
      totalEvasion = 0;
    } else {
      totalArmour = Math.max(
        0,
        Math.round(
          (baseArmour * Math.max(0, 1 + (d.totalArmourPct || 0) / 100) + bodyArmBonus) *
            scavengedArmMult,
        ),
      );
      // Slot-specific MORE applies only to evasion left after conversion.
      const slotEvasion=baseEvasion+(mech.doublePieces ? equipped.limbEvasion||0 : 0)
        -(mech.halfChest ? (equipped.bodyEvasion||0)/2 : 0);
      totalEvasion = Math.max(
        0,
        Math.round(wardPenalty * slotEvasion * Math.max(0, 1 + (d.totalEvasionPct || 0) / 100) * (mech.evasionMult ?? 1)),
      );
    }
    if (d.bannerDefencesMore) {
      totalArmour = Math.round(totalArmour * (1 + d.bannerDefencesMore / 100));
      totalEvasion = Math.round(totalEvasion * (1 + d.bannerDefencesMore / 100));
    }
    const regulation=1+(agg.buildContext?.charges?.infusion?.defences||0)/100;
    totalArmour=Math.round(totalArmour*regulation);
    totalEvasion=Math.round(totalEvasion*regulation);
    const powerEs=mech.consumedPowerEs && options.scenario?.consumedPowerChargeRecently?30:0;
    // CalcDefence processes ES before Mana and Life. Converted base ES
    // can feed Mana, then the gained ES remains on the destination.
    const gainedEs = Math.round((mech.noMana?0:rawMana)*(d.manaGainEs||0)/100) +
      Math.round((mech.chaosInoculation?1:rawLife)*((d.lifeToEs||0)+(d.lifeGainEs||0))/100);
    const focusBonus=mech.eldritchBattery || usingRefGear ? 0 : (equipped.focusEs||0)*d.focusEsInc/100;
    const totalEs = Math.max(0, Math.round(regulation * (focusBonus +
      ((mech.eldritchBattery?0:baseEs)+gainedEs) * Math.max(0, 1 + ((d.totalEsPct || 0)+powerEs) / 100))));
    const usableEs=Math.min(totalEs,mech.armourEsCap?totalArmour:Infinity,mech.evasionEsCap?totalEvasion:Infinity);

    // PoE 2 Armour Physical Mitigation: min(0.90, flatPDR + armour / (armour + 10 * hitSize))
    const isBoss = ps.target !== "mapping";
    const enemy = attackTarget(build, ps, options);
    // Keep Atlas's calibrated incoming-hit and accuracy estimates for automatic
    // targets. Explicit targets share the level used for offensive hit chance.
    const incomingLevel = enemy.overridden ? enemy.enemyLevel : level;
    // ConfigOptions standard Boss profile. CalcDefence uses an average
    // critical hit contribution for EHP and a separate max-hit solver.
    const standardBoss=isBoss && build.pobConfig?.enemyIsBoss==="Boss";
    // PoB's saved default Pinnacle profile has incoming hit placeholders
    // but no selected enemy level. Keep the native Atlas target independent.
    const pinnacle=isBoss && !enemy.overridden && !build.pobConfig?.enemyIsBoss && build.pobConfig?.enemyPhysicalDamage>0;
    const pobHits=standardBoss || pinnacle;
    const hitSize = pinnacle ? build.pobConfig.enemyPhysicalDamage : standardBoss ? Math.round(MONSTER_DAMAGE_TABLE[enemy.enemyLevel-1]*1.5*4/4.4) : isBoss ? Math.round(320 + incomingLevel * 9) : Math.round(160 + incomingLevel * 5);
    const flatPDR = Math.max(0, Math.min(0.9, (d.flatPDR || 0) / 100));
    const armourDefMult=1+(mech.stayLight?1:0)+(mech.doubleArmourDefence?1:0);
    const effectiveArmour=totalArmour*armourDefMult;
    const physicalArmour=effectiveArmour+(mech.evasionAsArmour ? totalEvasion : 0)+
      (mech.sacredRituals?.6*Math.max(0,options.scenario?.currentEnergyShield??totalEs):0);
    // Exact PoE 2 1.0 Evasion & Deflection formulas (including Blind's -20% enemy Accuracy & Mark accuracy reduction)
    const blindUpDef = ps ? stateUptime(ps.states?.enemyBlinded) : 0;
    const blindEffMultDef = Math.max(0, 1 + (agg.offense?.incBlindEffect || 0) / 100);
    const blindAccRed = Math.min(0.9, 0.2 * blindEffMultDef) * blindUpDef;
    const markUpDef = ps ? stateUptime(ps.states?.enemyMarked) : 0;
    const markAccRed =
      markUpDef > 0 && (mech.markEnemyAccRed || 0) > 0
        ? Math.min(0.5, ((mech.markEnemyAccRed || 0) / 100) * (1 + (agg.offense?.markEffect || 0) / 100)) * markUpDef
        : 0;
    const totalAccRed = Math.min(0.9, blindAccRed + markAccRed);
    const baseEnemyAcc = pinnacle ? MONSTER_ACCURACY_TABLE[82-1] : standardBoss ? MONSTER_ACCURACY_TABLE[enemy.enemyLevel-1] : isBoss ? 260 + incomingLevel * 14 : 180 + incomingLevel * 10;
    const rawAccuracy=baseEnemyAcc*(1-totalAccRed);
    const enemyAcc=mech.distanceAccuracy ? Math.floor(Math.round(rawAccuracy)*(1-.009*Math.max(0,Math.min(100,enemy.distance-20)))):rawAccuracy;
    let evadeChance = Math.min(mech.evadeCap ? .5 : .95,
      (100-Math.round(100*(1-.95*totalEvasion/(totalEvasion+4*Math.round(enemyAcc)))))/100);
    if (mech.unluckyEvade) evadeChance*=evadeChance;
    const blindCritReduction=(mech.blindedEnemyReducedCrit||0)*blindUpDef;
    const critReduction=gemStudded?.red?100:mech.reduceCritExtraDamage||0;
    const incomingCrit=pobHits ? 1+.015*(1-blindCritReduction/100)*(mech.unluckyEnemyCrit?.05:1)*(1-evadeChance)*(1-critReduction/100) : 1;
    const physHit=hitSize*incomingCrit;
    // Normalize impossible over-budget scenarios so an incoming hit cannot grow.
    const fireShift = Math.max(0, d.physTakenAsFire || 0), coldShift = Math.max(0, d.physTakenAsCold || 0);
    const lightShift = Math.max(0, d.physTakenAsLightning || 0), chaosShift = Math.max(0, d.physTakenAsChaos || 0);
    const shiftPct = fireShift + coldShift + lightShift + chaosShift;
    const shiftBudget = Math.max(100, shiftPct);
    const sFire = fireShift / shiftBudget;
    const sCold = coldShift / shiftBudget;
    const sLight = lightShift / shiftBudget;
    const sChaos = chaosShift / shiftBudget;
    const sTotal = shiftPct / shiftBudget;

    // Native profiles use the unsplit reference hit while any physical damage remains.
    const physDRHit = sTotal === 1 ? 0 : physHit * (pobHits ? 1 - sTotal : 1);
    const physArmDR = physDRHit > 0 ? physicalArmour / (physicalArmour + 10 * physDRHit) : 0;
    const physDR = physDRHit > 0
      ? Math.min(mech.pdrCap ? .5 : .9, flatPDR + (pobHits ? Math.round(100 * physArmDR) / 100 : physArmDR))
      : 0;
    // CalcDefence scales only the rating gained from defences and
    // rounds the complementary chance before applying the 95% cap.
    const gainedDeflection = (mech.armourDeflection ? totalArmour * .2 : 0) + totalEvasion * d.deflection / 100;
    const deflectionRating = d.deflectionRatingFlat + gainedDeflection * Math.max(0, 100 + d.deflectionRatingPct) / 100;
    const firstDeflect = mech.firstDeflect && !agg.buildContext?.states.deflectedRecently;
    let deflectionChance = mech.elusiveShade && options.scenario?.stealth ? 1 :
      deflectionRating < 1 ? 0 : Math.max(0, Math.min(95,
        100 - Math.round(enemyAcc / (enemyAcc + .12 * deflectionRating) * 150 - 50))) / 100;
    if (mech.luckyDeflect) deflectionChance=1-(1-deflectionChance)**2;
    const deflectDR = Math.min(0.8, 0.4 * (1+(agg.buildContext?.ranged?.tailwind||0)/100) + (d.deflectDrBonus || 0) / 100);

    // Resistances (raw, penalized, capped at Max Res, plus overcap)
    // Smith of Kitava "Coal Stoker": modifiers to Fire Res also grant Cold & Lightning Res at 50%
    const rawFire = Math.round(d.totalResFire || 0);
    // PoB's -50 endgame preset combines -60 Base with +10 from the
    // campaign. CalcDefence converts all FireResist sources except Base.
    const campaignFire = build.pobConfig?.explicitTargetInputs && resistPenalty === -50 ? 10 : 0;
    const coalBonus = mech.coalStoker ? (d.resFire + campaignFire) * .5 : 0;
    const fireInfusion = infusion("str",mech.fireInfusion);
    const forged = mech.forgedInFlame ? d.maxResFireOnly + fireInfusion : 0;
    const rawCold = (d.totalResCold || 0) + coalBonus;
    const rawLightning = (d.totalResLightning || 0) + coalBonus;
    const rawChaos = Math.round(d.resChaos || 0)*(mech.doubleChaos ? 2 : 1);

    const maxFire = Math.min(90, 75 + fireInfusion + (d.maxResFire || 0));
    const maxCold = Math.min(90, 75 + infusion("int",mech.coldInfusion) + (d.maxResCold || 0) + forged);
    const maxLightning = Math.min(90, 75 + infusion("dex",mech.lightningInfusion) + (d.maxResLightning || 0) + forged);
    const maxChaos = Math.min(90, 75 + (d.maxResChaos || 0));

    const uncappedFire = rawFire + resistPenalty;
    // CalcDefence uses modf on the penalized total, including odd Fire rolls.
    const uncappedCold = Math.trunc(rawCold + resistPenalty);
    const uncappedLightning = Math.trunc(rawLightning + resistPenalty);
    const uncappedChaos = rawChaos; // PoE 2 Chaos starts at 0% (no act penalty)

    const clampRes = (v, cap) => Math.max(-100, Math.min(cap, Math.round(v)));
    const fireRes = clampRes(uncappedFire, maxFire);
    const coldRes = clampRes(uncappedCold, maxCold);
    const lightningRes = clampRes(uncappedLightning, maxLightning);
    const chaosRes = mech.chaosInoculation ? 100 : clampRes(uncappedChaos, maxChaos);

    const overcapResists = options._fast
      ? null
      : {
          fire: Math.max(0, Math.round(uncappedFire - maxFire)),
          cold: Math.max(0, Math.round(uncappedCold - maxCold)),
          lightning: Math.max(0, Math.round(uncappedLightning - maxLightning)),
          chaos: mech.chaosInoculation ? 0 : Math.max(0, Math.round(uncappedChaos - maxChaos)),
        };

    // PoE 2 1.0 Block Chance: multiplicative on base shield block (or Renly's Training 35%), capped at 50% + maxBlock
    const baseShieldBlock = equipped.hasShield
      ? mech.renlysTraining > 0
        ? mech.renlysTraining
        : equipped.shieldBlock
      : equipped.block;
    let magmaBarrierBlockInc = 0;
    if (buffFx && buffFx.magmaBlockInc != null && equipped.hasShield) {
      magmaBarrierBlockInc = buffFx.magmaBlockInc;
    } else if (options._magmaBarrierBlockInc != null) {
      magmaBarrierBlockInc = options._magmaBarrierBlockInc;
    } else {
      const magmaGrpIdx = (build?.skills || []).findIndex(
        (g) => String(g?.[0] || "").toLowerCase() === "magma barrier",
      );
      if (magmaGrpIdx >= 0 && equipped.hasShield) {
        const detailLvl =
          Number(build?.skillDetails?.[magmaGrpIdx]?.gems?.[0]?.level) || defaultGemLevel(build);
        magmaBarrierBlockInc = 12 + detailLvl;
      }
    }
    const maxBlock = mech.blockCap ?? Math.min(0.75, (50 + (d.maxBlockChance || 0)) / 100);
    const rawBlockPct =
      (baseShieldBlock + (d.blockChanceFlat || 0)) *
      Math.max(0, 1 + ((d.blockChance || 0) + magmaBarrierBlockInc) / 100);
    const blockChance = Math.min(maxBlock, Math.max(0, Math.round(rawBlockPct) / 100));

    // The Lucky roll only affects the melee component of PoB’s four-way average.
    const effectiveBlock=blockChance+(mech.luckyBlock?blockChance*(1-blockChance)/4:0);
    const activeContext = agg.buildContext && AtlasBuildContext.withLinks(agg.buildContext,links);
    const protection = AtlasBuildContext.protection(activeContext || buildContext(build, options),
      d, agg.offense, deflectionChance, options.scenario, totalLife);
    // Encase in Jade is a one-use Guard preview, never a persistent pool.
    if (mech.jade) {
      const scenario = options.scenario || {};
      const canGain = !protection.guard && !scenario.hasGuard;
      const stacks = Math.max(0,Math.floor(scenario.jadeStacks ?? (canGain ? scenario.secondsWithoutGuard : 0) ?? 0));
      protection.jade = {stacks, guardPerStackPct:6, guard: Math.min(2*totalLife,
        Math.floor(stacks * totalLife * .06)), canGain};
    }
    if (mech.unaffectedDamagingAilments) protection.damagingAilmentTakenMult = 0;
    if (critReduction) protection.critExtraDamageReductionPct=critReduction;
    if (blindCritReduction) protection.blindCritReduction=blindCritReduction;
    // other.lua SorceryWardPlayer. A single pool is shared across types.
    const barrier=mech.sorceryWard ? Math.max(0,Math.min(5000,Math.round((totalArmour+totalEvasion)*.30))-
      Math.max(0,options.scenario?.sorceryWardSpent||0)):0;
    if (barrier) {
      protection.sorceryWard=barrier;
      if (mech.ablution) protection.sharedWard=barrier;
      else protection.elementalWard=barrier;
    }
    if (mech.scapegoat && options.scenario?.shadeLife>0) protection.shadeLife=options.scenario.shadeLife*(mech.shadeLife?1.2:1);
    // The opening Deflect is conditional. It cannot protect every hit in
    // a steady-state stream and never raises unconditional Max Hit.
    if (mech.heartstopper && options.scenario?.secondsTakingDot>=0)
      protection.dotTakenMult=options.scenario.secondsTakingDot<1 ? .5 : 1.5;
    protection.enemyCritMultiplierMore=mech.painAttunement?1.5:1;
    protection.firstDeflectPct = firstDeflect ? 100 : 0;
    protection.frenzyOnDeflect = firstDeflect && mech.frenzyOnDeflect ? 1 : 0;
    // Gear screening consumes only DPS and hit pools. Keep reservations in
    // that path whenever they can change a pool or block a trigger.
    const cfg=build.pobConfig,sc=options.scenario;
    let surge=0;
    if (mech.surge || (sc?.arcaneSurge??cfg?.buffArcaneSurge)) {
      // Force of Will is absent from PoB's mod list beyond diversion.
      // Use complete 10% missing bands only with an explicit current pool.
      const missing=mech.forceOfWill && totalMana && Number.isFinite(sc?.currentMana) ?
        Math.min(10,Math.max(0,Math.floor(10*(totalMana-sc.currentMana)/totalMana))):0;
      surge=Math.max(0,1+(u.arcaneSurgeEffect+20*missing)/100);
    }
    const lowEs=mech.lowEsRecharge && (sc?.lowEnergyShield??cfg?.conditionLowEnergyShield??
      (totalEs>0 && sc?.currentEnergyShield<=totalEs*.35));
    const sockets = options._resourceCache || {};
    const needBudget = agg.buildContext?.reservingMinions || mech.ancestralBond || agg.buildContext?.requiresSpirit || (!options._screening && !options._scoreOnly) || resources.some(m => /^reserve/.test(m.stat)) ||
      (sockets.affectsScore ??= build.skills?.some(g => triggerIndex(g) >= 0 || Array.isArray(g) && g.some(name => {
        const curve = loopData?.getGemCurve(name);
        return curve?.lifeReservationFlat || curve?.manaReservationFlat || curve?.lifeReservationPercent ||
          curve?.manaReservationPercent || curve?.statLines?.some(l => loopData.ir.resourceModifier(l.text)?.stat === "spiritToLife");
      })));
    const budget = needBudget ? loopData?.playability.resourceBudget(build, agg, set,
      { totalLife, totalMana, totalSpirit, totalEs, usableEs, totalArmour, enemyLevel: enemy.enemyLevel,
        ...(surge?{surge,surgeLife:!!mech.surgeLife}:{}),...(lowEs?{lowEs:true}:{}) },
      ps, options.scenario, { links, gemLevel:options.gemLevel, pinnedStates:options.pinnedStates, BE: BuildEval, gemCurves: loopData.gemCurves }, sockets) : null;
    const witch=witchState(build,agg,options.scenario||{},totalLife,totalMana,totalEs);
    const debuffs=targetDebuffs(build,agg,ps,options,budget,links);
    debuffs.surge=surge;
    debuffs.exposureScale = ps.target !== "mapping" && cfg?.enemyIsBoss !== "None" ? 0.5 : 1;
    if (agg.buildContext?.exposureGroups?.length || cfg?.conditionEnemyFireExposure || cfg?.conditionEnemyLightningExposure ||
        cfg?.conditionEnemyColdExposure || sc?.exposure || mech.exposeFire || mech.exposeCold || mech.exposeLightning ||
        mech.nearbyFire || mech.nearbyLightning || mech.nearbyCold || mech.exposurePresence)
      debuffs.sources=exposureSources(build,agg,ps,options,links,debuffs);
    if (mech.apex && agg.buildContext?.states.enemyInPresence) debuffs.slow=20;
    const life = budget?.freeLife ?? totalLife, mana = budget?.freeMana ?? totalMana;
    const hitLife = life / (1 - (d.delayedLife || 0));
    // A larger maximum Mana pool alone cannot establish this hit condition.
    const harmony=mech.harmony && Number.isFinite(sc?.currentMana) && Number.isFinite(sc?.currentLife) &&
      sc.currentMana>sc.currentLife;
    const shared=mech.mindOverMatter || harmony ? 1 : Math.min(1,d.dmgTakenFromManaPct/100);
    const elemental=Math.min(1,shared+(d.elementalManaPct||0)/100);
    // Each diverted point consumes actual Mana. Partial diversion can
    // only absorb the corresponding share before the Life pool runs out.
    const manaPool=f=>f===1?mana:Math.min(mana,life*f/(1-f));
    const bypass=Math.min(1,Math.max(0,d.esBypassPct/100));
    const protectedEs=(amount,backing)=>mech.eternalLife && bypass<1 ? amount/(1-bypass) :
      bypass ? Math.min(amount,backing*(1-bypass)/bypass) : amount;
    // Aegis and Ward are spent before bypass. Only Life and the available
    // mana for this damage type can back the remaining Energy Shield.
    const poolFor=(hp,fraction,es,ward=0)=>{
      const backing=hp+manaPool(fraction);
      return AtlasBuildContext.hitPool((protection.sharedWard||0)+ward+totalWard+backing+protectedEs(es,backing),protection);
    };
    const pool=poolFor(life,shared,usableEs);
    const chaosPool=poolFor(life,shared,usableEs*.5);
    const chaosEsPenalty = !pobHits && !mech.chaosInoculation && usableEs>0 && pool>0
      ? pool/Math.max(1,chaosPool) : 1;
    const pinUpDef = ps ? stateUptime(ps.states?.enemyPinned) : 0;
    const pinDmgRed =
      pinUpDef > 0 && (mech.pinEnemyDmgRed || 0) > 0
        ? Math.min(0.5, ((mech.pinEnemyDmgRed || 0) / 100) * pinUpDef)
        : 0;
    const lessTakenMult = Math.max(0.1, (1 - (d.lessDmgTaken || 0) / 100) * (1 - pinDmgRed)) * (mech.phasedForm?.7:1) * (mech.bulwark && (sc?.inDodgeRoll??cfg?.conditionInDodgeRoll)?.7:1);
    const adapt=type=>mech.adapt?Math.max(0,1-.1*(mech.doubleAdapt?2:1)*Math.max(0,Math.floor(options.scenario?.adaptations?.[type]||0))):1;
    const eleMult=lessTakenMult*(mech.lessElemental?.9:1);
    const effFireTakenMult = Math.max(0.01, (1 - (fireRes - enemyElePen) / 100) * eleMult * adapt("fire"));
    const effColdTakenMult = Math.max(0.01, (1 - (coldRes - enemyElePen) / 100) * eleMult * adapt("cold"));
    const effLightTakenMult = Math.max(
      0.01,
      (1 - (lightningRes - enemyElePen) / 100) * eleMult * adapt("lightning"),
    );
    const effChaosTakenMult = mech.chaosInoculation
      ? 0
      : Math.max(0.01, (1 - chaosRes / 100) * lessTakenMult);

    // PoE 2 Elemental Armour (applies to incoming elemental hits before resistances, matching PoB 2 LuaJIT)
    const fromEva=mech.sustainable ? totalEvasion*.6 : 0;
    const eleArmFire = fromEva +
      (effectiveArmour * ((d.armourToEle || 0) + (d.armourToFire || 0))) / 100;
    const eleArmCold = fromEva +
      (effectiveArmour * ((d.armourToEle || 0) + (d.armourToCold || 0))) / 100;
    const eleArmLight = fromEva +
      (effectiveArmour * ((d.armourToEle || 0) + (d.armourToLightning || 0))) / 100;

    // Effective HP (EHP): averages over PoB 2 enemy damage profile + Evade + Block + Deflection
    const armourReduction=(rating,share)=>{
      if (!rating) return 0;
      const dr=rating/(rating+10*(pobHits?physHit:hitSize)*share);
      return Math.min(.9,pobHits?Math.round(100*dr)/100:dr);
    };
    // CalcDefence combines the incoming damage of each type before applying armour.
    const coldAsFire=Math.min(1,(d.coldAsFire||0)/100),lightAsFire=Math.min(1,(d.lightningAsFire||0)/100);
    const fireArmDR=armourReduction(eleArmFire,1+(pobHits?sFire+coldAsFire+lightAsFire:0));
    const coldArmDR=armourReduction(eleArmCold,1+(pobHits?sCold-coldAsFire:0));
    const lightArmDR=armourReduction(eleArmLight,1+(pobHits?sLight-lightAsFire:0));

    const chaosArmour = effectiveArmour * (d.armourToChaos || 0) / 100;
    const chaosTaken = mech.chaosInoculation ? 0 : effChaosTakenMult * chaosEsPenalty *
      (1 - armourReduction(chaosArmour,.4+(pobHits?sChaos:0)));
    const physBaseTaken = (1 - physDR) * lessTakenMult;
    const physTaken =
      sTotal > 0
        ? Math.max(0, 1 - sTotal) * physBaseTaken +
          sFire * (1 - fireArmDR) * effFireTakenMult +
          sCold * (1 - coldArmDR) * effColdTakenMult +
          sLight * (1 - lightArmDR) * effLightTakenMult +
          sChaos * chaosTaken
        : physBaseTaken;
    const fireTaken = (1 - fireArmDR) * effFireTakenMult;
    const coldTaken = (1-coldAsFire)*(1 - coldArmDR) * effColdTakenMult+coldAsFire*fireTaken;
    const lightningTaken = (1-lightAsFire)*(1 - lightArmDR) * effLightTakenMult+lightAsFire*fireTaken;

    const wP = 965 / 4246;
    const wE = 965 / 4246;
    const wC = 386 / 4246;
    const avgHitTaken =
      wP * physTaken + wE * fireTaken + wE * coldTaken + wE * lightningTaken + wC * chaosTaken;
    const avoidMult =
      (1 - evadeChance * (pobHits ? 1 : .75)) *
      (1 - effectiveBlock * (1 - (d.blockedTaken || 0))) *
      (1 - deflectionChance * deflectDR);
    const avgMitigationFactor = Math.max(0.02, avgHitTaken * avoidMult * incomingCrit);
    const ghostDanceMult =
      buffFx && buffFx.ehpRecoveryPct > 0 && totalEvasion > 0 && totalEs > 0
        ? 1 + buffFx.ehpRecoveryPct / 100
        : 1;
    // CalcDefence.reducePoolsByDamage processes Chaos first at double
    // ES cost on every hit. Count whole hits, then the hit breaking ES.
    const ehpLife=mech.graspingWounds?hitLife:life;
    const elementShare=avgHitTaken>0?(fireTaken+coldTaken+lightningTaken)*wE/avgHitTaken:0;
    const fraction=shared+elementShare*(elemental-shared);
    let ehpEs=usableEs;
    if (pobHits && usableEs>0 && chaosTaken>0 && bypass<1) {
      const chaosHit=physHit*(.4+sChaos)*chaosTaken*(1-bypass);
      const esPerHit=physHit*4.4*avgHitTaken*(1-bypass)+chaosHit;
      const fullHits=Math.floor(usableEs/esPerHit);
      const chaosDrain=fullHits*chaosHit+Math.min((usableEs-fullHits*esPerHit)/2,chaosHit);
      ehpEs-=chaosDrain;
    }
    // CalcDefence drains elemental hits before physical hits and credits
    // the absorbed part of the lethal hit. Elemental Mana can back ES even
    // when CI leaves a single Life for the physical slice.
    const wardEhp=Math.min(protection.elementalWard||0,
      Math.max(physHit*4.4*avgHitTaken,pool/Math.max(.0001,1-elementShare))*elementShare);
    let effectivePool=ehpLife===life && fraction===shared && !wardEhp && ehpEs===usableEs ? pool :
      poolFor(ehpLife,fraction,ehpEs,wardEhp);
    if (bypass && (elemental>shared || barrier) && usableEs && !mech.eternalLife) {
      // Ward can leave ES for a second Chaos hit. Elemental Mana can
      // back ES before the physical slice reaches Life. Reuse the
      // max-hit drain and retain the estimate above for very long fights.
      const incoming={phys:physHit*(1-sTotal)*physBaseTaken,fire:physHit*(1+sFire)*fireTaken,
        cold:physHit*(1+sCold)*coldTaken,lightning:physHit*(1+sLight)*lightningTaken,
        chaos:physHit*(.4+sChaos)*chaosTaken};
      const remaining={life:ehpLife,es:usableEs,bypass,ward:totalWard,mana,shared,elemental};
      const layers={...protection};
      let absorbed=0;
      for (let i=0;i<100;i++) {
        const spent=drainDefensivePools(incoming,remaining,layers);
        absorbed+=spent.life+spent.mana+spent.es+spent.ward+spent.guard+spent.companion+
          (spent.totem||0)+(spent.shade||0)+(spent.sorceryWard||0);
        remaining.life-=spent.life;
        if (remaining.life<=0 || spent.overkill>0) { effectivePool=absorbed; break; }
        remaining.es-=spent.esSpent;
        remaining.mana-=spent.mana;
        remaining.ward-=spent.ward;
        layers.guard-=spent.guard;
        layers.life-=spent.companion;
        if (layers.totemLife) layers.totemLife-=spent.totem||0;
        if (layers.shadeLife) layers.shadeLife-=spent.shade||0;
        if (layers.sorceryWard) layers.sorceryWard-=spent.sorceryWard||0;
      }
    }
    const survival=effectivePool/avgMitigationFactor/Math.max(.01,debuffs.enemyDamage);
    const ehp = Math.round((standardBoss && mech.graspingWounds && !bypass ?
      Math.max(survival,hitSize*4.4):survival)*ghostDanceMult);

    if ((options._fast && !options._fastMaxHit) || options._ehpOnly) {
      return {
        level,
        hasShield: equipped.hasShield,
        shieldArmour: equipped.shieldArmour,
        links, gemStudded, witch, debuffs, totalStr, totalInt, totalMana, totalSpirit, totalDex, totalLife, totalEs, totalArmour, totalEvasion, budget, recovery: budget?.recovery,
        blockPct: blockChance * 100,
        ehp,
      };
    }

    // Deterministic Max Hit (unblocked, unevaded worst-case single hit before death)
    // (chaosPool is computed above alongside pool for 2x Chaos-to-ES scaling)

    const pools = { life:hitLife, es: usableEs, bypass, eternal:mech.eternalLife, ward: totalWard, mana, shared, elemental };
    // Unshifted physical damage has a closed-form solution.
    const delayedCapacity = hitLife - life;
    const hitPool = delayedCapacity ? poolFor(hitLife,shared,usableEs) : pool;
    const chaosHitPool = delayedCapacity ? poolFor(hitLife,shared,usableEs*.5) : chaosPool;
    let maxHitPhysRaw = solveArmourMaxHit(hitPool, physicalArmour, flatPDR, lessTakenMult);
    if (mech.pdrCap) maxHitPhysRaw=Math.min(maxHitPhysRaw,2*hitPool/lessTakenMult);
    // CalcDefence floors the armour quadratic before conversion smoothing.
    if (standardBoss && !sTotal && physicalArmour>0) maxHitPhysRaw=Math.floor(maxHitPhysRaw);
    // Use the very same split and per-slice armour as the physical Max Hit
    // solver. Only the receipt models expected deflection on a landed hit.
    function physDamageTakenAt(hit, trace) {
      const byType = {};
      function take(type, fraction, armour, reduction, mult) {
        const amount = hit * fraction;
        const dr = Math.min(type==="phys" && mech.pdrCap ? .5 : .9, reduction + (armour > 0 ? armour / (armour + 10 * amount) : 0));
        // CalcDefence.lua takenHitFromDamage rounds each mitigated type
        // before pool depletion (two halves of a 1569 hit each cost 785).
        const taken = Math.round(amount * (1 - dr) * mult);
        byType[type] = trace ? taken * (1 - trace.mitigation.deflect) : taken;
        if (trace) {
          trace.takenAs[type] = amount;
          trace.mitigation.armourDR[type] = dr;
        }
      }
      take("phys", 1 - sTotal, physicalArmour, flatPDR, lessTakenMult);
      take("lightning", sLight, eleArmLight, 0, effLightTakenMult);
      take("cold", sCold, eleArmCold, 0, effColdTakenMult);
      take("fire", sFire, eleArmFire, 0, effFireTakenMult);
      take("chaos", sChaos, chaosArmour, 0, effChaosTakenMult);
      return byType;
    }
    if (sChaos === 1 && effChaosTakenMult === 0) {
      maxHitPhysRaw = Infinity;
    } else if (sTotal > 0 && pool > 0) {
      const survives = hit => drainDefensivePools(physDamageTakenAt(hit), pools, protection).overkill === 0;
      maxHitPhysRaw = lastSurvivingHit(survives,maxHitPhysRaw);
    }
    function lastSurvivingHit(survives,estimate) {
      const limit = Number.MAX_SAFE_INTEGER;
      let lo = 0, hi = Math.min(limit, Math.ceil(Math.max(1, hitPool, estimate)));
      while (hi < limit && survives(hi)) hi = Math.min(limit, hi * 2);
      while (hi - lo > 1) {
        const mid = lo + Math.floor((hi - lo) / 2);
        if (survives(mid)) lo = mid;
        else hi = mid;
      }
      return lo;
    }
    const elePool=elemental===shared && !protection.elementalWard ? hitPool :
      poolFor(hitLife,elemental,usableEs,protection.elementalWard);
    function elementalMaxHit(shift,armour,mult) {
      const estimate=solveArmourMaxHit(elePool,armour,0,(1-shift)*mult+shift*effFireTakenMult);
      if (!shift || !(armour || eleArmFire)) return estimate;
      // Armour is nonlinear in the incoming amount of each damage type.
      const slice=(n,a,m)=>Math.round(n*m*(1-(a>0 ? Math.min(.9,a/(a+10*n)) : 0)));
      return lastSurvivingHit(hit=>slice(hit*(1-shift),armour,mult)+slice(hit*shift,eleArmFire,effFireTakenMult)<=elePool,estimate);
    }

    const maxHitFireRaw = solveArmourMaxHit(elePool, eleArmFire, 0, effFireTakenMult);
    const maxHitColdRaw = elementalMaxHit(coldAsFire,eleArmCold,effColdTakenMult);
    const maxHitLightRaw = elementalMaxHit(lightAsFire,eleArmLight,effLightTakenMult);
    const maxHitChaosRaw = mech.chaosInoculation
      ? Infinity
      : solveArmourMaxHit(chaosHitPool, chaosArmour, 0, effChaosTakenMult);

    const maxHit = {
      phys: Math.round(maxHitPhysRaw),
      fire: Math.round(maxHitFireRaw),
      cold: Math.round(maxHitColdRaw),
      lightning: Math.round(maxHitLightRaw),
      chaos: mech.chaosInoculation ? Infinity : Math.round(maxHitChaosRaw),
      min: 0,
      weakestType: "phys",
    };
    const maxHitEntries = [
      ["phys", maxHit.phys],
      ["fire", maxHit.fire],
      ["cold", maxHit.cold],
      ["lightning", maxHit.lightning],
      ["chaos", maxHit.chaos],
    ];
    let minVal = Infinity;
    let weakestType = "phys";
    for (const [k, v] of maxHitEntries) {
      if (v < minVal) {
        minVal = v;
        weakestType = k;
      }
    }
    maxHit.min = Number.isFinite(minVal) ? minVal : 0;
    maxHit.weakestType = weakestType;

    if (options._fast) {
      return {
        level,
        hasShield: equipped.hasShield,
        shieldArmour: equipped.shieldArmour,
        links, gemStudded, witch, debuffs, totalStr, totalInt, totalMana, totalSpirit, totalDex, totalLife, totalEs, totalArmour, totalEvasion, budget, recovery: budget?.recovery,
        blockPct: blockChance * 100,
        ehp,
        maxHit,
      };
    }

    const rawResists = {
      fire: rawFire,
      cold: rawCold,
      lightning: rawLightning,
      chaos: rawChaos,
    };
    const effectiveResists = {
      fire: fireRes,
      cold: coldRes,
      lightning: lightningRes,
      chaos: chaosRes,
    };
    const maxResists = {
      fire: maxFire,
      cold: maxCold,
      lightning: maxLightning,
      chaos: maxChaos,
    };

    const rawIncoming = options.scenario?.incomingHit;
    const incomingHit = Number.isFinite(rawIncoming) ? Math.max(0, rawIncoming) : hitSize;
    const defensiveFlow = {
      incomingHit, takenAs: {}, energyShieldBypassPct:bypass*100,
      mitigation: { armourDR: {}, resist: effectiveResists, enemyElePen, lessTakenMult,
        deflect: deflectionChance * deflectDR },
      diversionPct: protection.diversionPct, manaBeforeLife: shared>0, sharedManaFraction:shared, elementalManaFraction:elemental,
    };
    defensiveFlow.mitigation.byType = physDamageTakenAt(incomingHit, defensiveFlow);
    const { byType } = defensiveFlow.mitigation;
    defensiveFlow.mitigation.total = Object.values(byType).reduce((a, b) => a + b, 0);
    const { esSpent, ...poolSplit } = drainDefensivePools(byType, pools, protection);
    defensiveFlow.esSpent = esSpent;
    if (d.delayedLife && d.delaySeconds) {
      const delayed = poolSplit.life * d.delayedLife;
      poolSplit.life -= delayed;
      defensiveFlow.delayedLife = {amount:delayed,perSecond:delayed/d.delaySeconds};
    }
    if (mech.phasedForm) defensiveFlow.delayedHit={seconds:4,amount:defensiveFlow.mitigation.total*3/7};
    defensiveFlow.poolSplit = poolSplit;

    return {
      level,
      target: ps.target,
      defensiveFlow, witch, debuffs, links, budget, recovery: budget?.recovery,
      hitSize,
      enemyAcc,
      resistSource,
      enemyLevel: enemy.enemyLevel,
      poiseMultiplier: enemy.poiseMultiplier,
      enemyPoiseThreshold: enemy.poiseThreshold,
      usingRefGear,
      hasShield: equipped.hasShield,
      shieldArmour: equipped.shieldArmour,
      totalStr,
      totalDex,
      totalInt,
      totalLife,
      totalEs,
      nightguard:mech.nightguard?100+10*level:0,
      totalWard,gemStudded,movingPenaltyMult:(u.movingPenaltyMult||1)*(gemStudded?.green?.6:1),
      extraStunThreshold:Math.round((mech.manaThreshold?totalMana:totalEs)*d.esToStunThreshold/100),
      ailmentThreshold:Math.round(totalLife/2+(mech.manaThreshold?totalMana:totalEs)*d.esToAilmentThreshold/100+(mech.evasionThreshold?totalEvasion:0)),
      totalMana,
      totalSpirit,
      pool,
      totalArmour,
      totalEvasion,
      physDRHit,
      physDRPct: +(physDR * 100).toFixed(1),
      evadePct: +(evadeChance * 100).toFixed(mech.unluckyEvade ? 2 : 1),
      blockPct: +(blockChance * 100).toFixed(1),
      deflectionPct: +(deflectionChance * 100).toFixed(mech.luckyDeflect ? 2 : 1),
      deflectionRating,
      deflectDRPct: Math.round(deflectDR * 100),
      armourToElePct: Math.round(d.armourToEle || 0),
      resistPenalty,
      enemyElePen,
      rawResists,
      effectiveResists,
      overcapResists,
      maxResists,
      res: {
        fire: fireRes,
        cold: coldRes,
        lightning: lightningRes,
        chaos: chaosRes,
        rawFire,
        rawCold,
        rawLightning,
        rawChaos,
        maxFire,
        maxCold,
        maxLightning,
        maxChaos,
        penalty: resistPenalty,
      },
      avgMitigationFactor: +avgMitigationFactor.toFixed(4),
      ehp,
      maxHit,
      protection,
      maxHitPhys: maxHit.phys,
      maxHitEle: Math.round((maxHit.fire + maxHit.cold + maxHit.lightning) / 3),
      ...(options._fast
        ? {}
        : {
            receipt: {
              defenceSetUsed: set,
              weaponName: getGearDisplayName(build, "Weapon " + set, !!options.allowLockedWeaponFallback),
              offhandName: getGearDisplayName(build, "Offhand " + set, !!options.allowLockedWeaponFallback),
              ehp,
              maxHitMin: maxHit.min,
              weakestType: maxHit.weakestType,
              blockPct: +(blockChance * 100).toFixed(1),
              spiritTotal: totalSpirit,
            },
          }),
    };
  }

  let _activeGemMap = null;
  let _activeGemSrc = null;

  function findActiveGem(name) {
    if (typeof G === "undefined" || !Array.isArray(G) || !name) return null;
    if (_activeGemSrc !== G || !_activeGemMap) {
      const m = new Map();
      for (let i = 0; i < G.length; i++) {
        const g = G[i];
        if (g[1] === "Support") continue;
        const prev = m.get(g[0]);
        if (!prev || (String(prev[2]).includes("Trigger") && !String(g[2]).includes("Trigger"))) {
          m.set(g[0], g);
        }
      }
      _activeGemMap = m;
      _activeGemSrc = G;
    }
    return _activeGemMap.get(name) || null;
  }

  function normalizeSplit(split) {
    const out = {};
    let sum = 0;
    for (const t of DAMAGE_TYPES) {
      const v = Math.max(0, Number(split?.[t]) || 0);
      out[t] = v;
      sum += v;
    }
    if (sum <= 0) {
      return { physical: 100, fire: 0, cold: 0, lightning: 0, chaos: 0 };
    }
    for (const t of DAMAGE_TYPES) {
      out[t] = +(out[t] * (100 / sum)).toFixed(2);
    }
    return out;
  }

  const flowKey = type => type === "physical" ? "phys" : type;
  function flowTypes(value) {
    return Object.fromEntries(DAMAGE_TYPES.map(t => [flowKey(t), value(t)]));
  }

  // PoB 2 18719539 CalcOffence.lua processDamageConversion. Each source
  // spends its own budget simultaneously. Never feed a sibling conversion.
  function conversionRows(mods) {
    const rows = {};
    for (const { from, to, pct } of mods) {
      // Self-conversion competes for the same source budget. Normalise
      // it with other destinations before retaining the source remainder.
      if (!(pct > 0) || !DAMAGE_TYPES.includes(from) || !DAMAGE_TYPES.includes(to)) continue;
      const row = rows[from] ||= {};
      row[to] = (row[to] || 0) + pct;
    }
    for (const row of Object.values(rows)) {
      const divisor = Math.max(100, Object.values(row).reduce((a,b) => a+b, 0));
      for (const to in row) row[to] /= divisor;
    }
    return rows;
  }

  // Compile once per profile for ranges, presence tests and fast scoring.
  // PoB stores each combined destination as a whole percent, leaving the
  // remainder at source. Keep full precision on the intermediate stage.
  function conversionPlan(skillMods, externalMods) {
    const skill = conversionRows(skillMods), external = conversionRows(externalMods);
    const rounding = [];
    for (const from of new Set([...Object.keys(skill), ...Object.keys(external)])) {
      const basis = Object.fromEntries(DAMAGE_TYPES.map(t => [t, Number(t === from)]));
      const result = convertDamage(convertDamage(basis, skill), external);
      let converted = 0;
      for (const to of DAMAGE_TYPES) {
        if (to === from) continue;
        const fraction = Math.round(result[to] * 100 + 1e-9) / 100;
        converted += fraction;
        if (Math.abs(fraction - result[to]) > 1e-10) rounding.push({ from, to, delta: fraction - result[to] });
      }
      // PoB rounds explicit self-conversion independently, then retains
      // any unused whole percent. A 17/17/17/50 split can sum to 101%.
      const unspent = row => row ? Math.max(0,1-Object.values(row).reduce((a,b)=>a+b,0)) : 1;
      const untouched=unspent(skill[from])*unspent(external[from]);
      const returned=Math.round((result[from]-untouched)*100+1e-9)/100;
      const delta = Math.max(returned, 1 - converted) - result[from];
      if (Math.abs(delta) > 1e-10) rounding.push({ from, to: from, delta });
    }
    return { skill, external, rounding };
  }

  function applyConversions(input, plan, trace, endpoint) {
    const first = convertDamage(input, plan.skill);
    if (trace) trace[endpoint] = first;
    const final = convertDamage(first, plan.external);
    for (const { from, to, delta } of plan.rounding) {
      final[to] = Math.max(0, final[to] + input[from] * delta);
    }
    return final;
  }

  function convertDamage(input, rows) {
    const out = { ...input };
    for (const from in rows) {
      let rest = 1;
      for (const to in rows[from]) {
        const fraction = rows[from][to];
        rest -= fraction;
        out[to] = (out[to] || 0) + (input[from] || 0) * fraction;
      }
      out[from] -= (input[from] || 0) * Math.min(1, 1 - rest);
    }
    return out;
  }

  function conversionArrows(input, rows) {
    const arrows = [];
    for (const from in rows) {
      if (!input[flowKey(from)]) continue;
      for (const to in rows[from]) {
        if (from===to) continue;
        arrows.push({ from: flowKey(from), to: flowKey(to), pct: rows[from][to] * 100 });
      }
    }
    return arrows;
  }

  // Apportion only the displayed rounding remainder. The unrounded values
  // live in mitigated and are the summands of hitDpsRaw.
  function displayDpsParts(values, hitDps) {
    const keys = Object.keys(values);
    const units = Object.fromEntries(keys.map(k => [k, Math.round(values[k] * 10)]));
    const left = Math.round(hitDps * 10) - Object.values(units).reduce((a,b) => a+b, 0);
    // Distribute tenths where they introduce the least rounding error.
    const step = Math.sign(left);
    for (let i = 0; i < Math.abs(left); i++) {
      const error = key => (values[key] * 10 - units[key]) * step;
      const next = keys.filter(k => values[k] > 0 && (step > 0 || units[k] > 0))
        .reduce((a,b) => error(b) > error(a) ? b : a);
      units[next] += step;
    }
    return Object.fromEntries(keys.map(k => [k, units[k] / 10]));
  }

  function deriveSkillProfile(skillGroup, build, agg, overrides = null, skillIdx = null) {
    const group = Array.isArray(skillGroup)
      ? skillGroup
      : typeof skillGroup === "string"
        ? [skillGroup]
        : [];
    const primary = activeIndex(group);
    const name = group[primary] || "Generic Attack";
    const allSupports = primary ? group.filter((_,i)=>i!==primary) : group.slice(1);
    const disabledSet = getDisabledSupportsForGroup(build, group, skillIdx);
    const supports = disabledSet.size
      ? allSupports.filter((s) => !disabledSet.has(String(s || "").toLowerCase()))
      : allSupports;
    const disabledSupports = disabledSet.size
      ? allSupports.filter((s) => disabledSet.has(String(s || "").toLowerCase()))
      : [];
    const gem = findActiveGem(name);
    const category = gem ? gem[1] : "Attack";
    const tagList = gem
      ? String(gem[2])
          .split(/,\s*/)
          .filter(Boolean)
      : [];
    const desc = gem ? String(gem[4] || "") : "";
    const tagSet = new Set([category, ...tagList]);
    const descLow = desc.toLowerCase();

    const tags = {
      isAttack: tagSet.has("Attack") || category === "Attack",
      isSpell: tagSet.has("Spell") || category === "Spell",
      isMelee: tagSet.has("Melee"),
      isProjectile: tagSet.has("Projectile"),
      isAoE: tagSet.has("AoE"),
      isStrike: tagSet.has("Strike"),
      isSlam: tagSet.has("Slam"),
      isMinion: tagSet.has("Minion") || category === "Minion",
      isWarcry: tagSet.has("Warcry") || category === "Warcry",
      isChannelling: tagSet.has("Channelling") || category === "Channelling",
      isTotem: tagSet.has("Totem") || category === "Totem",
      isDuration: tagSet.has("Duration"),
      isCurse: tagSet.has("Curse"),
      isMark: tagSet.has("Mark") || category === "Mark",
      isBuff: tagSet.has("Buff") || category === "Buff",
      isPersistent: tagSet.has("Persistent"),
      isHerald: tagSet.has("Herald"),
      isShapeshift: tagSet.has("Shapeshift"),
      isWerewolf: tagSet.has("Werewolf"),
      isWyvern: tagSet.has("Wyvern"),
      isBear: tagSet.has("Bear"),
      isTriggered: tagSet.has("Trigger") && !tagSet.has("Strike") && !tagSet.has("Slam") && !tagSet.has("Warcry"),
      isPayoff: tagSet.has("Payoff"),
      isFragment: tagSet.has("Fragment"),
      isGrenade: tagSet.has("Grenade"),
      isTrap: tagSet.has("Trap") || category === "Trap",
      isStorm: tagSet.has("Storm"),
      isPlant: tagSet.has("Plant"),
      isBanner: tagSet.has("Banner") || category === "Banner",
      isRepeatable: tagSet.has("Repeatable"),
      isChaining: tagSet.has("Chaining"),
      isAmmunition: tagSet.has("Ammunition"),
      isAura: tagSet.has("Aura"),
      isHazard: tagSet.has("Hazard"),
      isRemnant: tagSet.has("Remnant"),
      isMeta: tagSet.has("Meta") || category === "Meta",
      isCombo:
        /combo/i.test(desc) ||
        supports.some((s) => /Culmination|Combo/i.test(s)),
      isCooldown: /cooldown/i.test(desc),
      isDoT:
        /damage over time|burning|poison|bleeding|bleed|ignite|decay/i.test(
          descLow,
        ) &&
        !/cannot inflict/i.test(descLow),
      isHit: true,
    };

    // Pure non-hitting skills (Curses, Marks, non-Herald Persistent Buffs, Auras, pure DoT without hit)
    if (
      (tags.isCurse ||
        tags.isMark ||
        tags.isAura ||
        (tags.isPersistent && !tags.isHerald && !tags.isAttack && !tags.isSpell)) &&
      !/deal(?:s|ing)? .*damage|hit/i.test(descLow)
    ) {
      tags.isHit = false;
    }

    // Derive initial damage-type split from gem tags & description
    const taggedTypes = [];
    if (tagSet.has("Physical")) taggedTypes.push("physical");
    if (tagSet.has("Fire")) taggedTypes.push("fire");
    if (tagSet.has("Cold")) taggedTypes.push("cold");
    if (tagSet.has("Lightning")) taggedTypes.push("lightning");
    if (tagSet.has("Chaos")) taggedTypes.push("chaos");

    const baseSplit = { physical: 0, fire: 0, cold: 0, lightning: 0, chaos: 0 };
    // PoB 2 18719539 Data/Skills/act_str.lua, Arctic Cyclone stat set 1.
    if (name.toLowerCase() === "arctic cyclone") {
      baseSplit.physical = baseSplit.cold = 50;
    } else if (taggedTypes.length === 0) {
      if (tags.isAttack) baseSplit.physical = 100;
      else if (/fire|burn|ignite|ember|flame/i.test(descLow)) baseSplit.fire = 100;
      else if (/cold|ice|frost|freeze/i.test(descLow)) baseSplit.cold = 100;
      else if (/lightning|shock|storm|arc/i.test(descLow)) baseSplit.lightning = 100;
      else if (/chaos|poison|wither|blight/i.test(descLow)) baseSplit.chaos = 100;
      else baseSplit.physical = 100;
    } else if (tags.isAttack && taggedTypes.length === 1 && taggedTypes[0] !== "physical") {
      // PoE 2 elemental weapon attacks typically convert a majority (e.g. 60%-80%) of weapon Physical damage
      const convMatch = descLow.match(/(\d+)% of physical damage converted to (fire|cold|lightning|chaos)/);
      if (convMatch) {
        const pct = Math.min(100, +convMatch[1]);
        baseSplit[convMatch[2]] = pct;
        baseSplit.physical = 100 - pct;
      } else {
        // Default PoE 2 elemental attack conversion estimate: 70% element / 30% physical (overridable via sliders)
        baseSplit[taggedTypes[0]] = 70;
        baseSplit.physical = 30;
      }
    } else {
      const share = 100 / taggedTypes.length;
      for (const t of taggedTypes) baseSplit[t] = share;
    }

    // Collect support effects if SupportAdvisor is loaded
    const supportEffects = [];
    const conversions = [...(agg?.offense?.conversions || [])];
    if (typeof SupportAdvisor !== "undefined" && SupportAdvisor.getMetaByName) {
      for (const supName of supports) {
        const meta = SupportAdvisor.getMetaByName(supName, true);
        if (meta) {
          supportEffects.push(meta);
          if (meta.effects?.conversions) conversions.push(...meta.effects.conversions);
        }
      }
    }

    // Prefer explicit PoB curve stats, retaining the legacy skill-only split as fallback.
    // Attack splits represent conversion of physical damage, never flat elements.
    const attackCurve=tags.isAttack && loopData?.getGemCurve(name,"active");
    const strikePart=["Tempest Flurry","Explosive Spear","Fangs of Frost"].includes(name) && Number(build?.skillMeta?.[skillIdx]?.statSetIndex ?? build?.skillDetails?.[skillIdx]?.gems?.[0]?.statSetIndex);
    const constantStats = (strikePart && attackCurve?.statSets?.find(s=>s.index===strikePart)?.constantStats) || attackCurve?.constantStats;
    const explicit = DAMAGE_TYPES.slice(1).flatMap(to => {
      const pct = constantStats?.["active_skill_base_physical_damage_%_to_convert_to_" + to];
      return pct > 0 ? [{ from: "physical", to, pct }] : [];
    });
    const skillConversions = explicit.length ? explicit : tags.isAttack && !attackCurve?.constantStats?.flask_throw_base_charges_used ? DAMAGE_TYPES.slice(1)
      .filter(to => baseSplit[to] > 0)
      .map(to => ({ from: "physical", to, pct: baseSplit[to] })) : [];
    const plan = conversionPlan(skillConversions, conversions);
    const origin = tags.isAttack ? normalizeSplit({ physical: 100 }) : baseSplit;
    if (explicit.length) Object.assign(baseSplit, convertDamage(origin, plan.skill));
    // Apply conversions from tree/gear/supports
    // The gem split describes physical weapon damage or the spell's base hit.
    // Other damage ranges are added by type once the equipped set and level are known.
    let split = normalizeSplit(applyConversions(origin, plan));
    const autoSplit = { ...split };
    const overridden = !!(overrides && DAMAGE_TYPES.some((t) => overrides[t] != null));
    if (overridden) {
      split = normalizeSplit(overrides);
    }

    const displayTags = [];
    if (tags.isAttack) displayTags.push("Attack");
    if (tags.isSpell) displayTags.push("Spell");
    if (tags.isMelee) displayTags.push("Melee");
    if (tags.isProjectile) displayTags.push("Projectile");
    if (tags.isAoE) displayTags.push("AoE");
    if (tags.isStrike) displayTags.push("Strike");
    if (tags.isSlam) displayTags.push("Slam");
    if (tags.isMinion) displayTags.push("Minion");
    if (tags.isWarcry) displayTags.push("Warcry");
    if (tags.isChannelling) displayTags.push("Channelling");
    if (tags.isTotem) displayTags.push("Totem");
    if (tags.isHit) displayTags.push("Hit");
    if (tags.isDoT) displayTags.push("DoT");
    if (tags.isDuration) displayTags.push("Duration");
    if (tags.isCombo) displayTags.push("Combo");

    return {
      name,
      supports,
      allSupports,
      disabledSupports,
      category,
      gemTags: tagList,
      desc,
      tags,
      displayTags,
      split,
      autoSplit,
      baseSplit,
      skillConversions,
      estimatedConversion: !explicit.length && skillConversions.length > 0 &&
        name !== "Arctic Cyclone" && !/damage converted to/i.test(desc),
      conversionPlan: plan,
      conversions,
      overridden,
      supportEffects,
      _descFlags: {
        comboSpender: /expend|consume|spend.*combo/i.test(desc),
        bleedSelf: /bleed/i.test(desc),
        bleedAlways: /always inflict bleeding|always bleed/i.test(desc),
        poisonSelf: /poison/i.test(desc),
        poisonAlways: /always poison|poisons? enemies/i.test(desc),
        electrocuteSelf: /electrocut/i.test(desc),
        pinSelf: /\bpinn(?:ing|ed)\b|\bpin\s+targets/i.test(desc),
        armourBreakSelf: /(?:break|breaks|breaking|sunder).{0,20}armour/i.test(desc) && !/consume.*broken armour/i.test(desc),
      },
    };
  }

  // Data/Misc.lua ImpalePercentage and ImpaleMaximumStacks. CalcOffence
  // zeroes the old PoE 1 chance fields, so match landed events ourselves.
  const innateImpale = name => loopData?.getGemCurve(name,"active")?.constantStats?.inflict_impale_X_times_on_hit || 0;
  function settleImpales(rows, playstyle, options) {
    const weight = row => row.weightExact / 100;
    const rate = key => rows.reduce((sum,row)=>sum+(row.eval.impale?.[key] || 0)*weight(row),0);
    const generation = rate("generation");
    if (!generation) return null;
    const self = rate("capacity");
    const sc = options.scenario || {};
    const companion = playstyle.states.hasCompanion ? Math.max(0,Number(sc.companionAttackHitsPerSec)||0) : 0;
    const ally = Math.max(0,Number(sc.allyAttackHitsPerSec)||0);
    const extracted = Math.min(generation,self+companion+ally);
    const efficiency = extracted/generation;
    let dps = 0;
    for (const row of rows) {
      const ev = row.eval;
      if (!ev.impale?.generation) continue;
      const raw = ev.impale.potential * efficiency;
      ev.impaleExtractionEff = +efficiency.toFixed(4);
      ev.impaleDpsRaw = r2Fast(raw);
      ev.impaleDps = Math.round(raw);
      ev.dpsRaw = r2Fast(ev.dpsRaw + ev.impaleDpsRaw);
      ev.dps = Math.round(ev.dpsRaw);
      row.dpsRaw = ev.dpsRaw;
      row.dps = ev.dps;
      row.contribution = Math.round(ev.dpsRaw*weight(row));
      if (extracted && ev.wasted) ev.wasted = ev.wasted.filter(w=>w.label !== "Impale (unextracted)");
      dps += ev.impaleDpsRaw * weight(row);
    }
    return {generation,self,companion,ally,extracted,efficiency,dps};
  }

  function applyAutoDerivedPlaystyle(build, playstyle, options = {}) {
    if (!options.autoDeriveUptimes || options._insideDerive) return playstyle;
    const derived = deriveMechanics(build, { ...options, playstyle, autoDeriveUptimes: false, _insideDerive: true });
    const next = { ...playstyle, states: { ...playstyle.states } };
    const pinned = { ...next.manualOverrides, ...next.pinnedStates, ...options.pinnedStates,
      ...options.scenario?.states, ...build.pinnedStates };
    if (typeof build.pobConfig?.conditionEnemyShocked==="boolean") pinned.enemyShocked=true;
    if (typeof build.pobConfig?.conditionEnemyArmourBroken === "boolean") pinned.enemyArmourBroken = true;
    const strictAutoKeys = [
      "enemyBlinded",
      "enemyDazed",
      "enemyArmourBroken",
      "enemyMaimed",
      "enemyPinned",
      "enemyElectrocuted",
    ];
    for (const k of strictAutoKeys) {
      if (Object.hasOwn(pinned, k)) continue;
      const u = derived.uptimes[k] || 0;
      next.states[k] = u >= 0.999 ? true : u > 0 ? +u.toFixed(4) : false;
    }
    // For ailments, debuffs & combat states driven by MECHANIC_REGISTRY, raise uptime when newly enabled
    // without stripping an explicit user-configured true toggle.
    const additiveAutoKeys = [
      "enemyShocked",
      "enemyFrozen",
      "enemyIgnited",
      "enemyBleeding",
      "enemyPoisoned",
      "enemyExposed",
      "enemyCursed",
      "enemyMarked",
      "enemyStunned",
      "warcryRecently",
      "reloadedRecently",
    ];
    for (const k of additiveAutoKeys) {
      if (Object.hasOwn(pinned, k)) continue;
      const u = derived.uptimes[k] || 0;
      if (u > 0 && stateUptime(next.states[k]) < u) {
        next.states[k] = u >= 0.999 ? true : +u.toFixed(4);
      }
    }
    // Auto-populate charge counters when build gains a generator and user didn't pin counter
    for (const [ck, uKey] of [
      ["powerCharges", "powerCharges"],
      ["frenzyCharges", "frenzyCharges"],
      ["enduranceCharges", "enduranceCharges"],
    ]) {
      if (Object.hasOwn(pinned, ck)) continue;
      const derivedVal = derived.uptimes[uKey] || 0;
      if (derivedVal > (next.states[ck] || 0)) {
        next.states[ck] = derivedVal;
      }
    }
    return next;
  }

  const _FS = {
    typeInc: { physical: 0, fire: 0, cold: 0, lightning: 0, chaos: 0 },
    typedMin: {},
    typedMax: {},
    baseWeights: { physical: 0, fire: 0, cold: 0, lightning: 0, chaos: 0 },
    extraFracs: { physical: 0, fire: 0, cold: 0, lightning: 0, chaos: 0 },
    typeMoreMult: { physical: 1, fire: 1, cold: 1, lightning: 1, chaos: 1 },
    effectiveShares: { physical: 0, fire: 0, cold: 0, lightning: 0, chaos: 0 },
    penByType: { physical: 0, fire: 0, cold: 0, lightning: 0, chaos: 0 },
    expByType: { physical: 0, fire: 0, cold: 0, lightning: 0, chaos: 0 },
    resMultByType: { physical: 1, fire: 1, cold: 1, lightning: 1, chaos: 1 },
    actualAfterPenByType: { physical: 0, fire: 0, cold: 0, lightning: 0, chaos: 0 },
    hitAvgByType: { physical: 0, fire: 0, cold: 0, lightning: 0, chaos: 0 },
    preMitMinByType: { physical: 0, fire: 0, cold: 0, lightning: 0, chaos: 0 },
    preMitMaxByType: { physical: 0, fire: 0, cold: 0, lightning: 0, chaos: 0 },
    actualPostHitAvgByType: { physical: 0, fire: 0, cold: 0, lightning: 0, chaos: 0 },
    brokenAppliesTo: { physical: true, fire: false, cold: false, lightning: false, chaos: false },
  };

  // =========================================================================
  // Resource Economy Helpers: Rage Sustain (Rageforged I/II) & Charge Generators
  // =========================================================================
  function isGenuineRageGeneratorSkill(activeName, descLow) {
    const lowName = String(activeName || "").toLowerCase().trim();
    if (
      lowName === "maul" ||
      lowName === "eternal rage" ||
      lowName === "ferocious roar" ||
      lowName === "sanguine revelry" ||
      lowName === "walking calamity"
    ) {
      return true;
    }
    if (
      lowName === "lunar blessing" ||
      lowName === "berserk" ||
      lowName === "blood rage" ||
      lowName === "barrage" ||
      /mirage/.test(lowName)
    ) {
      return false;
    }
    return /(?:generat(?:e|es|ing)|grant(?:s|ing)?|gain(?:s|ing)?|regenerat(?:e|es|ing))\s+(?:you\s+)?(?:\d+\s+)?rage\b/.test(
      descLow || "",
    ) && !/(?:spend|consume|offer)(?:s|ing)?\s+(?:all\s+)?(?:your\s+)?rage/.test(descLow || "");
  }

  function computeRageEconomy(build, agg, playstyle, options = {}) {
    const mech = agg?.mechanics || {};
    const o = agg?.offense || {};
    const maxRage = (30 + (agg?.utility?.maxRage || 0)) * (mech.doubleRage?2:1);
    const sources = [];
    let rageGenPerSec = 0;
    let hasLunarBlessing = false;

    const set = options.set || agg?.set || "I";
    const weapon =
      options._equippedWeapon !== undefined
        ? options._equippedWeapon
        : getEquippedWeapon(build, set, options.allowLockedWeaponFallback ? { allowLockedWeaponFallback: true } : undefined);
    const baseAtkSpeedFactor = Math.max(
      0.2,
      1 + ((o.skillSpeed || 0) + (o.attackSpeed || 0)) / 100,
    );
    const estGenAps = options.generatorAps > 0
      ? Number(options.generatorAps)
      : Math.max(0.5, (weapon?.aps || 1.4) * baseAtkSpeedFactor);

    const skills = Array.isArray(build?.skills) ? build.skills : [];
    const rotList = Array.isArray(playstyle?.rotation) ? playstyle.rotation : [];
    const totalWeight = rotList.reduce((sum, row) => sum + Math.max(0, row.weight || 0), 0);
    const shareOf = idx => totalWeight
      ? Math.max(0, rotList.find(row => row.skillIdx === idx)?.weight || 0) / totalWeight
      : 1 / Math.max(1, skills.length);
    // Each event can grant all applicable per-hit bonuses, at most twice per second.
    const enabled = (idx) => build.skillMeta?.[idx]?.enabled !== false &&
      build.skillDetails?.[idx]?.enabled !== false && build.skillDetails?.[idx]?.gems?.[0]?.enabled !== false &&
      (!agg?.buildContext || agg.buildContext.groups.some(g=>g.idx === idx));
    const enabledLinks = (group, idx) => {
      const legal = options.defences?.links?.groups[idx];
      if (legal) return legal.map(l=>l.name);
      const disabled = getDisabledSupportsForGroup(build, group, idx);
      return group.slice(1).filter((name, j) => name && !disabled.has(String(name).toLowerCase()) &&
        build.skillDetails?.[idx]?.gems?.[j + 1]?.enabled !== false);
    };
    // A scalar heatmap pass keeps groups, weapon set and conversions
    // fixed. Reuse only the static profile, never the hit or Ignite roll.
    const profiles = options._rageProfiles;
    const profileFor = idx => {
      if (profiles?.has(idx)) return profiles.get(idx);
      const profile=deriveSkillProfile(skills[idx],build,agg,undefined,idx);
      profiles?.set(idx,profile);
      return profile;
    };
    const reuseProfiles = profiles && !options.overrides && !options.splitOverrides;
    const probe = (idx, ignite) => evaluateSkill(build, reuseProfiles ? profileFor(idx) : idx, {
      skillIdx:idx,
      set, agg, playstyle, defences: options.defences, gemLevel: options.gemLevel, _equippedWeapon: weapon,
      _buffEffects: options._buffEffects, _rageRateOnly: !ignite, _rageIgniteOnly: ignite,
      enemyLevel: options.enemyLevel, enemyDistance: options.enemyDistance, enemyResist:options.enemyResist, enemyEvasion: options.enemyEvasion,
      enemyEvasionPct: options.enemyEvasionPct, cannotBeEvaded: options.cannotBeEvaded,
      overrides: options.splitOverrides?.[skills[idx][0]] || options.overrides,
    });
    const rateOf = options.rateOf || (idx => options.generatorAps || probe(idx, false));
    const hitRate = idx => Math.min(2, rateOf(idx));
    let perHitRate = 0;
    let linkedPerHit = 0;
    // Enemy hits have no assumed cadence and never supply offensive Rage.
    let passivePerHit = 0;
    let igniteEvents = 0;
    if (mech.rageOnHit || mech.rageOnIgnite) {
      const scoped = mech.rageOnHitByScope;
      let perHit = 0;
      for (const [idx, group] of skills.entries()) {
        if (!shareOf(idx) || !enabled(idx)) continue;
        const profile = profileFor(idx);
        const tags = profile.tags;
        if (!tags.isHit || tags.isTotem || tags.isMinion) continue;
        const share = shareOf(idx);
        let gain = scoped?.all ?? mech.rageOnHit;
        if (tags.isAttack && scoped) {
          gain += scoped.attack;
          if (tags.isMelee) gain += scoped.melee + (weaponApplies(profile, weapon, "axe") ? scoped["melee axe"] : 0);
        }
        perHit += gain * share;
        if (gain) perHitRate += gain * share * hitRate(idx);
        if (mech.rageOnIgnite && !mech.cannotIgnite) {
          // Use the ailment solver before Rage feedback. A rare Ignite rolls
          // on each landed hit, not just the first two attacks per second.
          const { hits, chance } = probe(idx, true);
          const always = gain || (tags.isAttack && tags.isMelee &&
            (group[0] === "Maul" || enabledLinks(group, idx).some(name => /^Rage I{1,3}$/i.test(name))));
          igniteEvents += share * (always ? Math.min(2, hits) * chance : Math.min(2, hits * chance));
        }
      }
      passivePerHit = perHit;
      const rate = perHitRate;
      rageGenPerSec += rate;
      if (rate) sources.push({ label: "Tree/Gear Rage on eligible hits", ratePerSec: rate });
    }
    const eventRate = (label, amount, frequency) => {
      const ratePerSec = amount * Math.max(0, Number(frequency) || 0);
      if (!ratePerSec) return;
      rageGenPerSec += ratePerSec;
      sources.push({ label, ratePerSec });
    };
    eventRate("Rage on Ignite", mech.rageOnIgnite, igniteEvents);
    const scenario = options.scenario;
    if (mech.rageOnTotemSummon && scenario?.totemSummonsPerSec &&
        skills.some((g, idx) => enabled(idx) && deriveSkillProfile(g, build, agg).tags.isTotem)) {
      eventRate("Rage on Totem summon", mech.rageOnTotemSummon, scenario.totemSummonsPerSec);
    }
    if (playstyle?.target === "mapping") eventRate("Rage on Kill", mech.rageOnKill, scenario?.killsPerSec);
    if ((mech.rageRegenPct || 0) > 0) {
      const rate = mech.rageRegenPct * maxRage / 100 * (mech.manaToRage?1+agg.utility.manaRegenRate/100:1);
      rageGenPerSec += rate;
      sources.push({ label: `Tree/Gear (${mech.rageRegenPct}% max Rage/s)`, ratePerSec: rate });
    }
    if ((mech.rageRegenFlat || 0) > 0) {
      const rate = mech.rageRegenFlat;
      rageGenPerSec += rate;
      sources.push({ label: `Tree/Gear (${rate} Rage/s)`, ratePerSec: rate });
    }

    // 2. Scan active skills & linked supports across build
    const buffUptimes = playstyle?.buffUptimes || {};

    for (let gi = 0; gi < skills.length; gi++) {
      const grp = skills[gi];
      if (!Array.isArray(grp) || !grp.length) continue;
      const activeName = String(grp[0] || "").trim();
      const lowName = activeName.toLowerCase();

      if (!enabled(gi)) continue;
      // Detect Lunar Blessing conflict (spends all Rage to extend duration)
      if (lowName === "lunar blessing") {
        let up = 100;
        for (const [bk, bv] of Object.entries(buffUptimes)) {
          if (bk.toLowerCase() === "lunar blessing") {
            up = Number(bv) || 0;
            break;
          }
        }
        if (up > 0) hasLunarBlessing = true;
      }

      // Most skills have no Rage links. Avoid allocating support filters
      // for every skill on every item and passive comparison.
      const enabledSups = grp.some((name, j) => j && /^(?:rage i{1,3}|raging cry)$/i.test(name))
        ? enabledLinks(grp, gi) : [];
      // A single spender may alternate with a linked generator outside the DPS rotation.
      const genShare = rotList.length <= 1 && options.alternateGenerator ? 1 : shareOf(gi);

      // Active skill innate Rage generation
      const gem = findActiveGem(activeName);
      const descLow = gem ? String(gem[4] || "").toLowerCase() : "";
      if (lowName === "maul") {
        const rate = genShare ? 3 * hitRate(gi) * genShare : 0;
        if (genShare) linkedPerHit = Math.max(linkedPerHit, 3);
        rageGenPerSec += rate;
        sources.push({ label: "Skill: Maul (+3 Rage/hit)", ratePerSec: rate });
      } else if (lowName === "eternal rage") {
        rageGenPerSec += 5;
        sources.push({ label: "Buff: Eternal Rage", ratePerSec: 5 });
      } else if (lowName === "ferocious roar") {
        rageGenPerSec += 4;
        sources.push({ label: "Warcry: Ferocious Roar", ratePerSec: 4 });
      } else if (lowName === "sanguine revelry" || lowName === "walking calamity") {
        rageGenPerSec += 3;
        sources.push({ label: `Skill: ${activeName}`, ratePerSec: 3 });
      } else if (isGenuineRageGeneratorSkill(activeName, descLow)) {
        rageGenPerSec += 2;
        sources.push({ label: `Skill: ${activeName}`, ratePerSec: 2 });
      }

      // Linked supports (Rage I/II/III, Raging Cry)
      for (const supName of enabledSups) {
        const sLow = String(supName || "").toLowerCase().trim();
        if (sLow === "rage i" || sLow === "rage ii" || sLow === "rage iii") {
          // Exact PoE 2 1.0 datamined gem-curves.json values: Rage I = 3, Rage II = 5, Rage III = 5 Rage on Melee Hit
          const perHit = SupportAdvisor.getMetaByName(supName).effects.ragePerHit;
          const tags = profileFor(gi).tags;
          if (!genShare || !tags.isAttack || !tags.isMelee || !tags.isHit || tags.isTotem || tags.isMinion) continue;
          linkedPerHit = Math.max(linkedPerHit, perHit + (lowName === "maul" ? 3 : 0));
          const rate = perHit * hitRate(gi) * genShare;
          rageGenPerSec += rate;
          sources.push({ label: `${supName} on ${activeName} (+${perHit}/hit)`, ratePerSec: rate });
        } else if (sLow === "raging cry") {
          rageGenPerSec += 3.5;
          sources.push({ label: `Raging Cry on ${activeName}`, ratePerSec: 3.5 });
        }
      }
    }

    return {
      rageGenPerSec,
      // A lone Ignite source with mean gaps beyond PoB 1.0's 2s loss
      // delay has a gross rate, but we assume no sustained stacks.
      sparseIgnites: igniteEvents > 0 && igniteEvents < 0.5 && rageGenPerSec === igniteEvents * mech.rageOnIgnite,
      ragePerHit: passivePerHit + linkedPerHit,
      maxRage,
      hasLunarBlessing,
      passivePerHit,
      genAps: +estGenAps.toFixed(2),
      sources,
    };
  }

  function getSkillCooldownSec(prof) {
    const name = String(prof?.name || "").trim();
    const low = name.toLowerCase();
    try {
      const curve =
        typeof AtlasEngine !== "undefined" && AtlasEngine.getGemCurve
          ? AtlasEngine.getGemCurve(name, "active")
          : null;
      if (curve && Number(curve.cooldown) > 0) return Number(curve.cooldown);
    } catch {}
    // Known PoE 2 cooldown fallbacks before gem-curves loads
    if (low === "cross slash") return 2;
    if (prof?.tags?.isCooldown) return 2.5;
    return 0;
  }

  function evaluateRageforgedSustain(build, prof, supMeta, agg, playstyle, skillAps, options = {}) {
    const sp = supMeta?.effects?.rageSpender || { costPerUse: 10, moreDmg: 35, skipChance: 0 };
    const isII = (sp.skipChance || 0) > 0 || /ii$/i.test(String(supMeta?.name || ""));
    const avgCostPerUse = (sp.costPerUse || 10) * (1 - (sp.skipChance ?? (isII ? 0.3 : 0)));
    const econ = options.ramp || computeRageRamp(build, agg, playstyle, options);
    const aps = Math.max(0.1, Number(skillAps) || 1.0);

    // Rotation weight for this skill (slower/secondary finishers burn proportionally less Rage/s)
    const rot = Array.isArray(playstyle?.rotation) ? playstyle.rotation : [];
    const skills = Array.isArray(build?.skills) ? build.skills : [];
    const profLow = String(prof?.name || "").toLowerCase();
    let rotEntry = null;
    if (options.skillIdx != null && Number.isInteger(options.skillIdx)) {
      rotEntry = rot.find((r) => r.skillIdx === options.skillIdx) || null;
    }
    if (!rotEntry && profLow) {
      rotEntry =
        rot.find((r) => String(skills[r.skillIdx]?.[0] || "").toLowerCase() === profLow) || null;
    }
    let rotationWeightForSkill = 1.0;
    if (rotEntry) {
      rotationWeightForSkill = Math.max(0.15, (Number(rotEntry.weight) || 0) / 100);
    } else if (rot.length > 0) {
      // Secondary/finisher skill not carrying the main rotation weight
      rotationWeightForSkill = 0.2;
    }

    const cooldownSec = getSkillCooldownSec(prof);
    let effectiveUseRate = aps * Math.max(0.15, rotationWeightForSkill);
    if (cooldownSec > 0) {
      effectiveUseRate = Math.min(effectiveUseRate, 1 / cooldownSec);
    } else if (prof?.tags?.isDuration && !prof?.tags?.isStrike && !prof?.tags?.isChannelling && rot.length <= 1 && skills.length > 1) {
      // Duration-based setup/shatter attacks (e.g. Shield Wall) alternate with shatter/generator skills
      effectiveUseRate *= 0.72;
    }
    const rageBurnPerSec = +(avgCostPerUse * effectiveUseRate).toFixed(2);
    const rageGenPerSec = econ.hasGenerator ? econ.rageGenPerSec : 0;

    if (rageGenPerSec <= 0) {
      return {
        ...econ,
        avgCostPerUse,
        effectiveUseRate: +effectiveUseRate.toFixed(2),
        rageBurnPerSec,
        triggerRatio: 0,
        effectiveMoreDmg: 0,
        drainedRageCap: null,
        poolDrainMult: 1,
        sustained: false,
      };
    }

    if (rageGenPerSec >= rageBurnPerSec) {
      return {
        ...econ,
        avgCostPerUse,
        effectiveUseRate: +effectiveUseRate.toFixed(2),
        rageBurnPerSec,
        triggerRatio: 1,
        effectiveMoreDmg: sp.moreDmg || 35,
        drainedRageCap: null,
        poolDrainMult: 1,
        sustained: true,
      };
    }

    const triggerRatio = Math.max(0, Math.min(1, rageGenPerSec / Math.max(0.01, rageBurnPerSec)));
    const effectiveMoreDmg = +((sp.moreDmg || 35) * triggerRatio).toFixed(2);
    const mech = agg?.mechanics || {};
    const baseRage = econ.avgRage;
    let drainedRageCap = null;
    let poolDrainMult = 1;

    if (prof?.tags?.isAttack && !mech.noRageEffect && baseRage > 5) {
      // Spending Rage faster than generating pulls average Rage stack down toward ~5,
      // forfeiting inherent 1% more Attack Damage per Rage
      drainedRageCap = +(5 + (baseRage - 5) * triggerRatio).toFixed(2);
    }

    return {
      ...econ,
      avgCostPerUse,
      effectiveUseRate: +effectiveUseRate.toFixed(2),
      rageBurnPerSec,
      triggerRatio: +triggerRatio.toFixed(3),
      effectiveMoreDmg,
      drainedRageCap,
      poolDrainMult,
      sustained: false,
    };
  }

  function detectChargeGenerators(build, agg, playstyle) {
    const mech = agg?.mechanics || {};
    const sources = { power: [], frenzy: [], endurance: [] };
    const add = (kind, label) => {
      if (label && !sources[kind].includes(label)) sources[kind].push(label);
    };

    if (agg?.buildContext?.charges) {
      for (const type of Object.keys(sources)) {
        sources[type]=agg.buildContext.charges.gains.filter(g=>g.to===type).map(g=>g.source);
        if (agg.buildContext.states[type+"Charges"]>0 && !sources[type].length) add(type,"Playstyle");
      }
    } else {
      if (mech.powerChargeSource) add("power", "Tree/Gear");
      if (mech.frenzyChargeSource) add("frenzy", "Tree/Gear");
      if (mech.enduranceChargeSource) add("endurance", "Tree/Gear");

      // Scan raw lines from tree/gear for charge generators
      const rawEntries = [
        ...(agg?.rawByCategory?.offense || []),
        ...(agg?.rawByCategory?.defence || []),
        ...(agg?.rawByCategory?.utility || []),
        ...(agg?.conditionalByCategory?.offense || []),
        ...(agg?.conditionalByCategory?.defence || []),
        ...(agg?.conditionalByCategory?.utility || []),
      ];
      for (const entry of rawEntries) {
        const low = String(entry?.text || "").toLowerCase();
        if (!low.includes("charge") || low.includes("instead of")) continue;
        if (/(?:gain|grant).{0,25}power charge/.test(low)) add("power", entry.label || "Tree/Gear");
        if (/(?:gain|grant).{0,25}frenzy charge/.test(low)) add("frenzy", entry.label || "Tree/Gear");
        if (/(?:gain|grant).{0,25}endurance charge/.test(low)) add("endurance", entry.label || "Tree/Gear");
      }

      // Scan active skills & linked supports
      const skills = Array.isArray(build?.skills) ? build.skills : [];
      for (let gi = 0; gi < skills.length; gi++) {
        const grp = skills[gi];
        if (!Array.isArray(grp) || !grp.length) continue;
        const activeName = String(grp[0] || "").trim();
        const gem = findActiveGem(activeName);
        const descLow = gem ? String(gem[4] || "").toLowerCase() : "";
        if (/(?:grant|gain).{0,30}power charge/.test(descLow) || /profane ritual|killing palm|siphoning strike|lingering illusion/i.test(activeName)) {
          add("power", `Skill: ${activeName}`);
        }
        if (/(?:grant|gain).{0,30}frenzy charge/.test(descLow) || /combat frenzy|blood rage|cull the weak/i.test(activeName)) {
          add("frenzy", `Skill: ${activeName}`);
        }
        if (/(?:grant|gain).{0,30}endurance charge/.test(descLow) || /magma barrier|resonating shield/i.test(activeName)) {
          add("endurance", `Skill: ${activeName}`);
        }

        const disabled = getDisabledSupportsForGroup(build, grp, gi);
        for (const supName of grp.slice(1)) {
          if (!supName || disabled.has(String(supName).toLowerCase())) continue;
          const sLow = String(supName).toLowerCase();
          if (/ailith's chimes|profane|power charge on/i.test(sLow)) add("power", `Support: ${supName}`);
          if (/frenzied riposte/i.test(sLow)) add("frenzy", `Support: ${supName}`);
          if (/enduring impact|armour break\b/i.test(sLow)) add("endurance", `Support: ${supName}`);
        }
      }
    }
    const power = sources.power.length > 0;
    const frenzy = sources.frenzy.length > 0;
    const endurance = sources.endurance.length > 0;
    return { power, frenzy, endurance, any: power || frenzy || endurance, sources };
  }

  const PRECOND_TO_STATE = {
    armour_break: "enemyArmourBroken",
    freeze: "enemyFrozen",
    cold_hit: "enemyFrozen",
    chill: "enemyChilled",
    shock: "enemyShocked",
    lightning_hit: "enemyShocked",
    ignite: "enemyIgnited",
    fire_hit: "enemyIgnited",
    heavy_stun: "enemyStunned",
    stun_buildup: "enemyStunned",
    blind: "enemyBlinded",
    daze: "enemyDazed",
    bleed: "enemyBleeding",
    poison: "enemyPoisoned",
    pin: "enemyPinned",
    maim: "enemyMaimed",
    curse: "enemyCursed",
    mark: "enemyMarked",
    electrocute: "enemyElectrocuted",
    exposure: "enemyExposed",
    rage_gen: "rage",
    combo_gen: "combo",
    frenzy_gen: "frenzyCharges",
    power_gen: "powerCharges",
    endurance_gen: "enduranceCharges",
  };

  const PRECOND_MISSING_LABEL = {
    armour_break: "Fully Broken Armour",
    freeze: "Cold damage / Freeze source",
    cold_hit: "Cold damage / Freeze source",
    chill: "Chill / Cold source",
    shock: "Lightning damage / Shock source",
    lightning_hit: "Lightning damage / Shock source",
    ignite: "Fire damage / Ignite source",
    fire_hit: "Fire damage / Ignite source",
    heavy_stun: "Heavy Stun / Stun buildup source",
    stun_buildup: "Stun buildup source",
    rage_gen: "Rage generator",
    combo_gen: "Melee Combo generator",
    frenzy_gen: "Frenzy Charge generator",
    power_gen: "Power Charge generator",
    endurance_gen: "Endurance Charge generator",
    any_charge: "Active Charge generator",
    blind: "Blind source",
    daze: "Daze source",
    bleed: "Bleeding source",
    poison: "Poison source",
    pin: "Pin source",
    maim: "Maim source",
    curse: "Curse skill / source",
    mark: "Mark skill / source",
    electrocute: "Electrocute source",
    exposure: "Exposure source",
  };

  function isSupportPreconditionMet(sup, build, prof, agg, playstyle, options = {}) {
    const preconds = Array.isArray(sup?.preconditions) ? sup.preconditions : [];
    if (!preconds.length) {
      return { met: true, status: "ready", enabledBy: [], missing: [], missingIds: [] };
    }
    const ps = playstyle || defaultPlaystyle();
    const st = ps.states || {};
    const manual = ps.manualOverrides || {};
    const det =
      options._precondSources ||
      detectBuildPreconditionSources(build, {
        agg,
        playstyle: ps,
        set: options.set || agg?.set || "I",
        _equippedWeapon: options._equippedWeapon,
      });
    const src = det.sources || {};
    const skIdx =
      options.skillIdx != null && options.skillIdx >= 0
        ? options.skillIdx
        : Array.isArray(build?.skills)
          ? build.skills.findIndex((g) => String(g?.[0] || "").toLowerCase() === String(prof?.name || "").toLowerCase())
          : -1;
    const skSrc = skIdx >= 0 && det.bySkill?.[skIdx] ? det.bySkill[skIdx] : null;

    const enabledBy = [];
    const missing = [];
    const missingIds = [];
    let partial = false;

    for (const rawP of preconds) {
      const id = typeof rawP === "string" ? rawP : rawP.id;
      const scope = (typeof rawP === "object" && rawP.scope) || "build";
      const stKey = PRECOND_TO_STATE[id] || null;
      const manualFlag = stKey ? Boolean(manual[stKey]) : false;
      const stateVal = stKey ? st[stKey] : false;
      const stateActive = stateVal === true || (typeof stateVal === "number" && stateVal > 0);

      // Collect matching verified sources
      let verified = [];
      if (scope === "skill" && skSrc) {
        if (id === "freeze" || id === "cold_hit") {
          verified = [...new Set([...(skSrc.freeze || []), ...(skSrc.cold_hit || [])])];
        } else if (id === "shock" || id === "lightning_hit") {
          verified = [...new Set([...(skSrc.shock || []), ...(skSrc.lightning_hit || [])])];
        } else if (id === "ignite" || id === "fire_hit") {
          verified = [...new Set([...(skSrc.ignite || []), ...(skSrc.fire_hit || [])])];
        } else {
          verified = [...(skSrc[id] || [])];
        }
      } else {
        if (id === "chill") {
          verified = [...new Set([...(src.chill || []), ...(src.freeze || [])])];
        } else if (id === "freeze" || id === "cold_hit") {
          verified = [...new Set([...(src.freeze || []), ...(src.cold_hit || [])])];
        } else if (id === "shock" || id === "lightning_hit") {
          verified = [...new Set([...(src.shock || []), ...(src.lightning_hit || [])])];
        } else if (id === "ignite" || id === "fire_hit") {
          verified = [...new Set([...(src.ignite || []), ...(src.fire_hit || [])])];
        } else if (id === "heavy_stun" || id === "stun_buildup") {
          verified = [...new Set([...(src.heavy_stun || []), ...(src.stun_buildup || [])])];
        } else if (id === "any_charge") {
          verified = [...(src.any_charge || [])];
        } else {
          verified = [...(src[id] || [])];
        }
      }

      // Special check: if support prevents the supported skill from applying this mechanic (e.g. Exploit Weakness noArmourBreak),
      // exclude sources that ONLY exist on the exact same skill unless another skill/passive/gear provides it
      const conflicts = Array.isArray(sup.conflicts) ? sup.conflicts : [];
      if (scope === "build" && prof?.name && verified.length) {
        const selfSuffix = `(on ${prof.name})`.toLowerCase();
        const selfPrefix = `${prof.name} (`.toLowerCase();
        const selfBlocked =
          (id === "armour_break" && conflicts.includes("noArmourBreak")) ||
          (id === "ignite" && conflicts.includes("noIgnite")) ||
          (id === "bleed" && conflicts.includes("noBleed")) ||
          (id === "freeze" && conflicts.includes("noFreeze")) ||
          (id === "blind" && conflicts.includes("noBlind"));
        if (selfBlocked) {
          const otherSources = verified.filter((v) => {
            const vl = String(v).toLowerCase();
            return !vl.endsWith(selfSuffix) && !vl.startsWith(selfPrefix);
          });
          verified = otherSources;
        }
      }

      // Evaluate met vs unmet
      let ok = false;
      if (manualFlag) {
        if (stateActive) {
          ok = true;
          enabledBy.push("Manual Playstyle override");
        } else {
          ok = false;
        }
      } else if (id === "any_charge") {
        const anySt = (st.powerCharges || 0) > 0 || (st.frenzyCharges || 0) > 0 || (st.enduranceCharges || 0) > 0;
        if (verified.length > 0) {
          ok = true;
          enabledBy.push(...verified.slice(0, 2));
        } else if (anySt) {
          ok = true;
          enabledBy.push("Manual Playstyle override");
        }
      } else if (verified.length > 0) {
        ok = true;
        enabledBy.push(...verified.slice(0, 2));
      } else if (scope === "build" && stateActive) {
        ok = true;
        enabledBy.push("Manual Playstyle override");
      }

      if (!ok) {
        missingIds.push(id);
        missing.push(PRECOND_MISSING_LABEL[id] || id);
      }
    }

    const met = missingIds.length === 0;
    const status = !met ? "needs_enabler" : partial ? "partial" : "ready";
    return {
      met,
      status,
      enabledBy: [...new Set(enabledBy)],
      missing: [...new Set(missing)],
      missingIds: [...new Set(missingIds)],
    };
  }

  function skillLevelBonus(prof, o) {
    const t = prof.tags;
    const gl = o.gemLevels || {};
    let bonusGemLevels = gl.all || 0;
    if (t.isAttack) bonusGemLevels += gl.attack || 0;
    if (t.isMelee) bonusGemLevels += gl.melee || 0;
    if (t.isProjectile) bonusGemLevels += gl.projectile || 0;
    if (t.isSpell) bonusGemLevels += gl.spell || 0;
    if (t.isMinion) bonusGemLevels += gl.minion || 0;
    for (const dt of DAMAGE_TYPES) {
      if (((prof.split[dt] || 0) / 100) > 0 && gl[dt]) bonusGemLevels += gl[dt];
    }
    return bonusGemLevels;
  }

  // PoB 2 18719539 ConfigOptions / ConfigTab. Atlas Boss means standard
  // boss by default. An imported target is scoped to its own profile.
  const enemyResistKeys = {fire:"enemyFireResist",cold:"enemyColdResist",lightning:"enemyLightningResist",chaos:"enemyChaosResist"};
  function attackTarget(build, ps, options = {}) {
    const config = build?.pobConfig || {};
    const profile = ps.target || "boss";
    const local = ps.enemyLevels?.[profile];
    const automatic = Math.min(85, Math.max(1, Math.round(Number(build?.level) || 68)));
    // Old saves lost Input vs Placeholder provenance. Recognize the default
    // Pinnacle pair and ordinary auto-filled table pairs without rewriting saves.
    const legacy = !config.explicitTargetInputs && (
      (config.enemyLevel === 82 && config.enemyEvasion === 1175) ||
      (config.enemyLevel > 0 && MONSTER_EVASION_TABLE[config.enemyLevel - 1] === config.enemyEvasion)
    );
    const matchesImport = profile === (config.enemyIsBoss === "None" ? "mapping" : "boss");
    const hasImport = matchesImport && !legacy && (config.enemyLevel != null || config.enemyEvasion != null);
    const imported = options.enemyLevel == null && local == null && hasImport;
    const level = Number(options.enemyLevel ?? local ?? (imported ? config.enemyLevel : null)) || automatic;
    const special = imported && config.enemyLevel && ["Pinnacle", "Uber"].includes(config.enemyIsBoss);
    const enemyLevel = Math.min(85, Math.max(special ? 82 : 1, Math.round(level)));
    const label = special ? config.enemyIsBoss : profile === "boss" ? "Boss" : profile === "mapping" ? "Mapping" : "Campaign";
    // Modules/Data.lua bossStats means for this snapshot, in percent.
    const scale = special ? (label === "Uber" ? 116.57142857143 : 124.90909090909) / 100 : 1;
    const customEvasion = options.enemyEvasion ?? (imported ? config.enemyEvasion : null);
    const evasion = Number.isFinite(customEvasion) ? Math.max(0, customEvasion)
      : Math.round(MONSTER_EVASION_TABLE[enemyLevel - 1] * scale);
    // PoB configuration measures distance in decimetres, default 2 m.
    const distance = Math.max(0, Number(options.enemyDistance ?? config.enemyDistance ?? 20));
    // PoB ConfigOptions: Unique +500% more, Map Boss +213% more.
    // Atlas uses Unique alone below 80 and keeps its historical 18.78x
    // endgame/Pinnacle approximation (PoB Xesht uses +838% instead).
    const pinnacle = profile === "boss" && (ps.pinnaclePoise || ["Pinnacle", "Uber"].includes(config.enemyIsBoss));
    const poiseMultiplier = profile === "mapping" ? 1
      : pinnacle || automatic >= 80 ? POE2_AILMENT_CONST.BOSS_POISE_MULT : 6;
    const poiseThreshold = Math.floor(MONSTER_POISE_THRESHOLD_TABLE[enemyLevel - 1] * poiseMultiplier);
    const overridden = options.enemyLevel != null || Number.isInteger(local) || (imported && config.enemyLevel != null);
    return { enemyLevel, label, evasion, distance, matchesImport, hasImport, automatic, overridden, poiseMultiplier, poiseThreshold };
  }

  // A count is a clear statistic. Only an explicit skill-specific repeat
  // model changes the single-target rate.
  function projectileReceipt(prof,m,curve,inc,bow,sc,states,ranged,level,utility) {
    const links=prof.supports||[];
    const has=name=>links.includes(name);
    const base=curve?.levels?.[level]?.extraStats?.base_number_of_projectiles || curve?.constantStats?.base_number_of_projectiles || 1;
    const extra=(m.projectiles||0)+(bow?m.arrows||0:0)+(prof.tags.isAttack?m.attackProjectiles||0:0)+
      (has("Multishot I")||has("Multishot II")||has("Hyrri's Draw")?2:0)+(has("Burst Nova")?6:0);
    const flags=curve?.projectileFlags||[];
    const single=curve?.skillTypes?.includes("ProjectilesNumberModifiersNotApplied") || flags.includes("cannot_fire_additional_projectiles");
    const cannot=kind=>flags.includes("base_projectiles_cannot_"+kind)||flags.includes("projectiles_cannot_"+kind);
    const speed=(1+inc/100)*(has("Heavy Projectiles I") ? .75 : has("Heavy Projectiles II") ? .7 : 1)*(has("Hyrri's Draw") ? .8 : 1);
    const split=(m["split towards"]||0)+(prof.name==="Lightning Spear" && states.frenzyCharges>0 ?
      curve?.constantStats?.lightning_spear_additional_number_to_split_when_charged||0:0);
    return {count:single?1:base+extra,speed,split:cannot("split")?0:split,
      pierce:cannot("pierce")?0:m.pierce||0,pierceAll:!cannot("pierce") && (!!m.pierceAll||has("Pierce III")||flags.includes("projectiles_pierce_all_targets")||prof.name==="Explosive Spear"),
      pierceChance:cannot("pierce")?0:(utility.pierceChance||0)+(has("Pierce I")||has("Pierce II")?100:0),
      chains:cannot("chain")?0:(m.chain||0)+(has("Chain I")?1:has("Chain II")||has("Chain III")?2:0),
      fork:!cannot("fork") && (!!m.fork||has("Fork")),nova:has("Nova Projectiles")||has("Burst Nova")};
  }

  function chanceToHit(accuracy, evasion) {
    const raw = accuracy * 1.25 / (accuracy + evasion * 0.3 || 1) * 100;
    return Math.min(100, Math.max(5, Math.round(raw)));
  }

  // CalcOffence.lua combines attack times. Each weapon keeps its own
  // conversion, accuracy, critical rolls, mitigation and on-hit cadence.
  function evaluateHands(build, prof, options, weapon) {
    const detail = build.skillDetails?.[options.skillIdx]?.gems?.[0];
    const imported = detail?.name === prof.name && loopData?.getGemCurve(detail.skillId,"active");
    const dualDefault = !imported?.skillTypes?.includes("DualWieldOnly") && loopData?.getGemCurve("dual:"+prof.name,"active");
    const curve = dualDefault || options._loopGem || imported || loopData?.getGemCurve(prof.name,"active");
    const grenade = prof.tags.isGrenade && options.agg.mechanics.grenadeMainHand;
    const hands = ["main","off"].filter(hand => {
      if (grenade) return hand === "main";
      const w = weapon[hand+"Hand"];
      return !(hand === "off" && curve?.skillTypes?.includes("MainHandOnly")) &&
        weaponApplies(prof,w,weaponFamily(w.kind));
    });
    if (!hands.length && !getSkillRequiredWeapons(prof.name,prof.desc,build).length) return null;
    // Evaluate a zero-rate preview for a completely incompatible pair.
    const noMatch = !hands.length;
    if (noMatch) hands.push("main");
    const unavailable = noMatch || hands.length === 1 && !grenade && !curve?.skillTypes?.includes("MainHandOnly");
    // CalcActiveSkill rejects a known incompatible weapon even if the
    // other hand matches. Preserve the eligible hand on the receipt.
    const simultaneous = hands.length === 2 && curve?.doubleHitsWhenDualWielding;
    const handMode = hands.length === 1 ? "restricted" : simultaneous ? "simultaneous" : "alternating";
    const opts = hands.map(hand => ({...options, _hand:hand, _dualDefault:dualDefault,
      _handCount:hands.length,
      _equippedWeapon:weapon[hand+"Hand"], _isCrossbowWeapon:undefined}));
    const rates = opts.map(o=>evaluateSkill(build,prof,{...o,_rageRateOnly:true}));
    const uses = unavailable ? 0 : hands.length / rates.reduce((n,r)=>n+1/r,0);
    const eventRate = simultaneous ? uses : uses/hands.length;
    if (options._rageRateOnly) return eventRate*hands.length;
    if (options._comboOnly) return evaluateSkill(build,prof,{...opts[0],_eventRate:eventRate});
    const events = opts.map(o=>evaluateSkill(build,prof,{...o,_eventRate:eventRate}));
    // Each hand rolls at global speed. Include zero-chance hands in the
    // hit-weighted chance, including the Rage probe (CalcOffence 6324).
    const sum = fn => events.reduce((n,e)=>n+fn(e),0);
    const mean = fn => sum(fn)/events.length;
    if (options._rageIgniteOnly) {
      const hits = sum(e=>e.hits);
      return { hits, chance:sum(e=>e.hits*e.chance)/(hits||1) };
    }
    const result = {...events[0],handMode};
    if (unavailable) result.weaponIssue = {code:"ineligible",reason:"Both weapons must be usable with "+prof.name};
    if (options._loopGem) {
      const data = result.eventData = {...result.eventData};
      for (const k of ["hitRate","critRate"]) data[k] = sum(e=>e.eventData[k]);
      for (const k of ["combined","crit","postHit","shock","freeze","ignite","igniteDamage"])
        data[k] = sum(e=>e.eventData[k]*e.eventData.hitRate)/(data.hitRate||1);
      return result;
    }
    const dots = {};
    result.damagingAilments = {};
    result.ailmentDps = {};
    result.ailmentDpsRaw = result.handDots.decayDps;
    for (const kind of ["ignite","bleed","poison"]) {
      // CalcOffence 6324–6329 uses the strongest single roll, but
      // CombinedDPS uses TotalPoisonDPS for stacking poison. Both
      // alternating and double-hit skills average the per-hand totals.
      const rolls = events.map(e=>e.handDots[kind]);
      const best = rolls.reduce((a,b)=>(a?.dps||0)>(b?.dps||0) ? a : b);
      const limit = best?.maxStacks || 1;
      const stackable = kind==="poison" && limit>1;
      const dps = stackable ? mean(e=>e.handDots.poison?.dps || 0) : best?.dps || 0;
      const stacks = stackable ? mean(e=>e.handDots.poison?.expectedStacks || 0) : best?.expectedStacks || 0;
      dots[kind] = {dps,stacks,limit};
      result.damagingAilments[kind] = dps;
      result.ailmentDps[kind] = Math.round(dps);
      result.ailmentDpsRaw += dps;
    }
    delete result.handDots;
    result.ailmentDps.total = Math.round(result.ailmentDpsRaw);
    result.hitDpsRaw = r2Fast(sum(e=>e.hitDpsRaw));
    if (events.some(e=>e.impale)) {
      result.impale = {generation:sum(e=>e.impale?.generation || 0),capacity:sum(e=>e.impale?.capacity || 0),
        potential:sum(e=>e.impale?.potential || 0),maxStacks:20+options.agg.offense.maxImpales};
      result.potentialImpaleDps = Math.round(result.impale.potential);
    }
    result.impaleDpsRaw = r2Fast(sum(e=>e.impaleDpsRaw));
    result.dpsRaw = r2Fast(result.hitDpsRaw+result.ailmentDpsRaw+result.impaleDpsRaw);
    result.hitRate = sum(e=>e.hitRate || 0);
    result.usesPerSec = uses;
    result.hitsPerSec = r2Fast(eventRate*hands.length);
    if (result.resourceHits) result.resourceHits = flowTypes(dt=>sum(e=>e.resourceHits[flowKey(dt)]||0));
    if (options._fast || options._swapScore) return result;
    result.handEvents = noMatch ? [] : events.map((e,i)=>({hand:hands[i],rate:eventRate,hitRate:e.hitRate,
      hitChance:e.hitChance,accuracy:e.accuracy,critChance:e.effCritChance,hitDpsRaw:e.hitDpsRaw,
      weapon:e.weapon.name,damageFlow:e.damageFlow}));
    result.weapon = weapon;
    result.weaponSource = hands.map(h=>weapon[h+"Hand"].name).join(" + ");
    for (const k of ["applicableSpeed","accuracy","hitChance","avgHit","hitMin","hitMax","effCritChance","effectiveCritChance"])
      result[k] = mean(e=>e[k]);
    result.effectDecisions = events[0].effectDecisions.map((decision,i)=>{
      const decisions = events.map(e=>e.effectDecisions[i]);
      return {...(decisions.find(d=>d.status==="applied") || decision),
        hands:decisions.map((d,j)=>({hand:hands[j],reason:d.reason}))};
    });
    result.dps = Math.round(result.dpsRaw);
    result.hitDps = Math.round(result.hitDpsRaw);
    result.impaleDps = Math.round(result.impaleDpsRaw);
    const flow = result.damageFlow = {...result.damageFlow,decisions:result.effectDecisions};
    for (const k of ["base","skillConversion","externalConversion","extraAs","gained","scaled","mitigated"])
      flow[k] = flowTypes(dt=>(["scaled","mitigated"].includes(k) ? sum : mean)(e=>e.damageFlow[k][flowKey(dt)]));
    flow.outputs = {hitDps:result.hitDps,hitByType:displayDpsParts(flow.mitigated,result.hitDps),ailmentDps:result.ailmentDps.total};
    if (result.ailments) {
      const a = result.ailments = aggregateRotationAilments(events.map(e=>({eval:e,weight:e.hitRate})));
      const weighted = fn => sum(e=>e.hitRate*fn(e.ailments))/(result.hitRate||1);
      for (const k of ["freeze","electrocute","heavyStun","pin"]) {
        const pct = weighted(x=>x[k].rawPct);
        a[k] = {...a[k],...makeBuildupHelper(pct,result.hitRate),rawPct:pct};
      }
      // CalcOffence 5954 overwrites the global raw probe on each pass.
      // Preserve that oracle value alongside the hit-weighted timing.
      const guaranteed = sum(e=>e.ailments.heavyStun.triggersOnHit ? e.hitRate : 0);
      if (guaranteed>0) Object.assign(a.heavyStun,{triggersOnHit:true,
        hitsToTrigger:r2Fast(result.hitRate/guaranteed),secondsToTrigger:r2Fast(1/guaranteed)});
      a.heavyStun.weightedPct = a.heavyStun.rawPct;
      a.heavyStun.rawPct = events.at(-1).ailments.heavyStun.rawPct;
      a.ignite.chance = r2Fast(weighted(x=>x.ignite.chance));
      for (const k of ["shock","chill"]) for (const stat of Object.keys(a[k]))
        a[k][stat] = r2Fast(weighted(x=>x[k][stat]));
      const perHit = weighted(x=>x.armourBreak.perHit);
      const hits = perHit && result.hitRate ? a.armourBreak.enemyArmour/perHit : null;
      a.armourBreak = {...a.armourBreak,perHit:r1Fast(perHit),hitsToFullBreak:hits && r2Fast(hits),
        secondsToFullBreak:hits && r2Fast(hits/result.hitRate)};
      for (const [kind,{dps,stacks,limit}] of Object.entries(dots)) {
        const row = result.ailments[kind];
        row.dps = dps;
        row.totalDamage = r2Fast(dps*row.duration);
        if (kind === "poison") Object.assign(row,{maxStacks:limit,expectedStacks:r2Fast(stacks),
          perStackDps:stacks ? r2Fast(dps/stacks) : 0});
      }
      result.ailments.totalAilmentDps = result.ailmentDpsRaw;
    }
    return result;
  }

  // Scratch arrays gain and lose immutable effects on each heatmap path.
  // Give each effect a rotation-local ID to avoid serializing its complete
  // provenance once per attack, trigger source and candidate.
  function rageEffectIds(cache,effects) {
    return effects.map(effect=>{
      if (!cache.has(effect)) cache.set(effect,cache.size);
      return cache.get(effect);
    });
  }

  // Secondary effects have separate levels in PoB 18719539 (act_str/act_int).
  // The last table indexes monsterAllyLifeTable at minionLevelTable[level].
  const proxyCurves = {
    "Shockwave Totem":[0.25,0.27,0.3,0.33,0.35,0.38,0.4,0.42,0.44,0.46,0.48,0.5,0.52,0.54,0.56,0.58,0.6,0.62,0.64,0.66,0.68,0.7,0.73,0.75,0.78,0.8,0.83,0.86,0.88,0.91,0.94,0.98,1.01,1.04,1.08,1.11,1.15,1.19,1.23,1.27],
    "Artillery Ballista":[0.18,0.2,0.22,0.24,0.26,0.27,0.29,0.31,0.32,0.34,0.36,0.37,0.39,0.41,0.42,0.44,0.46,0.48,0.5,0.52,0.54,0.57,0.59,0.62,0.64,0.67,0.7,0.73,0.76,0.79,0.82,0.86,0.89,0.93,0.97,1.01,1.05,1.1,1.14,1.19],
    "Dark Effigy":[[2,4],[3,6],[4,8],[6,10],[7,13],[9,16],[10,19],[12,23],[15,27],[17,32],[20,37],[23,43],[27,50],[31,58],[36,66],[41,76],[47,87],[53,99],[61,113],[69,128],[79,146],[89,166],[101,188],[115,214],[131,243],[149,276],[169,313],[192,356],[218,405],[248,460],[282,523],[321,595],[365,678],[416,772],[474,881],[541,1005],[618,1148],[707,1312],[809,1502],[926,1720]],
    "Siege Ballista":[0.3,0.33,0.36,0.4,0.43,0.46,0.49,0.52,0.54,0.57,0.59,0.62,0.65,0.68,0.71,0.74,0.77,0.8,0.84,0.87,0.91,0.94,0.98,1.03,1.07,1.11,1.16,1.21,1.26,1.31,1.37,1.43,1.49,1.55,1.61,1.68,1.75,1.83,1.9,1.98],
    life:[83,150,223,300,382,471,565,665,772,886,1007,1135,1272,1417,1571,1734,1907,2091,2285,2490,2708,2938,3181,3438,3709,3995,4298,4617,4953,5308,5682,6077,6492,6930,7391,7876,8387,8924,9489,10084],
  };
  function proxyScaling(name,level,base) {
    const row=proxyCurves[name]?.[level-1];
    if (!row) return base;
    if (Array.isArray(row)) return {...base,ranges:{chaos:row},baseMin:row[0],baseMax:row[1],
      baseAvg:(row[0]+row[1])/2,baseHitsPerSec:1,baseCrit:7,addedEff:1};
    return {...base,effectiveness:row,effectivenessPct:row*100,speedMult:name==="Shockwave Totem"?.5:.25};
  }

  function evaluateSkill(build, skillOrProfile, options = {}) {
    let resolvedSkillIdx =
      options.skillIdx != null && Number.isInteger(options.skillIdx) && options.skillIdx >= 0
        ? options.skillIdx
        : null;
    let skillInput = skillOrProfile;
    if (
      typeof skillOrProfile === "number" &&
      Number.isInteger(skillOrProfile) &&
      skillOrProfile >= 0
    ) {
      resolvedSkillIdx = skillOrProfile;
      skillInput = build?.skills?.[skillOrProfile] || ["Generic Attack"];
    } else if (!options._fast && resolvedSkillIdx == null && Array.isArray(build?.skills)) {
      if (Array.isArray(skillOrProfile)) {
        const exactIdx = build.skills.indexOf(skillOrProfile);
        if (exactIdx >= 0) {
          resolvedSkillIdx = exactIdx;
        } else if (skillOrProfile[0]) {
          const low = String(skillOrProfile[0]).toLowerCase();
          const byName = build.skills.findIndex((g) => String(g?.[0] || "").toLowerCase() === low);
          if (byName >= 0) resolvedSkillIdx = byName;
        }
      } else if (typeof skillOrProfile === "string") {
        const low = skillOrProfile.toLowerCase();
        const byName = build.skills.findIndex((g) => String(g?.[0] || "").toLowerCase() === low);
        if (byName >= 0) resolvedSkillIdx = byName;
      } else if (skillOrProfile && skillOrProfile.name) {
        const low = String(skillOrProfile.name).toLowerCase();
        const byName = build.skills.findIndex((g) => String(g?.[0] || "").toLowerCase() === low);
        if (byName >= 0) resolvedSkillIdx = byName;
      }
    }

    if (
      !options._fast &&
      !options.set &&
      !options.strictSet &&
      resolvedSkillIdx != null &&
      resolveSkillWeaponSet(build, resolvedSkillIdx) === "set2"
    ) {
      const hasSet2 =
        hasWeaponSet2Gear(build) ||
        (Array.isArray(build?.set2) && build.set2.length > 0);
      if (hasSet2) {
        const needsReAgg = options.agg && options.agg.set !== "II";
        options = {
          ...options,
          skillIdx: resolvedSkillIdx,
          set: "II",
          allowLockedWeaponFallback: options.allowLockedWeaponFallback ?? true,
          ...(needsReAgg
            ? {
                agg: undefined,
                defences: undefined,
                _equippedWeapon: undefined,
                _equippedArmour: undefined,
                _precondSources: undefined,
                _magmaBarrierBlockInc: undefined,
              }
            : {}),
        };
      }
    } else if (!options._fast && resolvedSkillIdx != null && options.skillIdx == null) {
      options = { ...options, skillIdx: resolvedSkillIdx };
    }

    let playstyle = resolveActivePlaystyle(build, options);
    if (options.autoDeriveUptimes && !options._insideDerive) {
      playstyle = applyAutoDerivedPlaystyle(build, playstyle, options);
    }
    // Standalone skill probes can supply explicit charge counts without
    // persisting them as pins on the saved character.
    if (!options.agg && options.playstyle && options.playstyle!==build.playstyle && !options._context) {
      const pinnedStates={...options.pinnedStates};
      for (const key of ["powerCharges","frenzyCharges","enduranceCharges"])
        if (options.playstyle.states?.[key]>0) pinnedStates[key] ??= options.playstyle.states[key];
      options={...options,pinnedStates};
    }
    const agg = options.agg || aggregate(build, { ...options, playstyle });
    if (agg.playstyle && (agg.buildContext?.blasphemy || agg.playstyle.states.lowLife)) playstyle=agg.playstyle;
    let prof = skillInput;
    if (!prof?.tags || !prof.split) {
      // Group metadata and disabled supports are fixed within a baseline.
      // Conversion is the only passive input to deriveSkillProfile.
      const profiles = options._candidate?.profiles;
      const key = profiles && JSON.stringify([resolvedSkillIdx, skillInput, agg.offense.conversions, options.overrides]);
      prof = profiles?.get(key);
      if (!prof) {
        prof = deriveSkillProfile(skillInput, build, agg, options.overrides, resolvedSkillIdx);
        profiles?.set(key, prof);
      }
    }
    const o = agg.offense;
    const mech = agg.mechanics || {};
    let t = prof.tags;
    const ps = playstyle || defaultPlaystyle();
    const st = ps.states || {};
    const psMech = ps.mechanics || {};
    // Defences (supplies blockPct, hasShield, shieldArmour, and totalDex for Accuracy)
    const defences = options.defences || evaluateDefences(build, agg, playstyle, options);

    const legalLinks = !options._loopGem && defences.links?.groups[resolvedSkillIdx];
    const linkIssues = defences.links?.issues.filter(i=>i.skillIdx === resolvedSkillIdx) || [];
    if (legalLinks && (legalLinks.length !== prof.supports.length || legalLinks.some((l,j)=>l.name !== prof.supports[j]))) {
      const profiles = options._candidate?.profiles;
      const group = [prof.name,...legalLinks.map(l=>l.name)];
      const key = profiles && JSON.stringify(["legal",resolvedSkillIdx,group,agg.offense.conversions,options.overrides]);
      const requested = prof.allSupports;
      prof = profiles?.get(key) || deriveSkillProfile(group,build,agg,options.overrides,resolvedSkillIdx);
      prof.allSupports = requested;
      profiles?.set(key,prof);
    }

    const ownerSocket=activeIndex(build.skills?.[resolvedSkillIdx]);
    const owner=build.skills?.[resolvedSkillIdx]?.[ownerSocket] || prof.name;
    const isMetaTotem=owner==="Spell Totem" || owner==="Ancestral Warrior Totem";
    const payload=isMetaTotem && legalLinks?.find(l=>l.gem?.gemType==="active" &&
      SupportAdvisor.canSocketActiveInMeta(loopData.getGemCurve(owner,"active"),l.gem));
    if (payload) {
      const group=[payload.name,...legalLinks.filter(l=>l.gem?.gemType==="support").map(l=>l.name)];
      const inner=deriveSkillProfile(group,build,agg);
      t={...inner.tags,isTotem:true};
      prof={...inner,tags:t};
    }
    const set = options.set || agg.set || "I";
    const cachedWeapon = options._equippedWeapon;
    let weapon = cachedWeapon && (options._hand || cachedWeapon.equipmentRules === equipmentRules(build,set,mech))
      ? cachedWeapon : getEquippedWeapon(build,set,{...options,agg});
    if (weapon.dualWield && !options._hand && t.isAttack && !t.isSpell && !t.isTotem) {
      const result = evaluateHands(build,prof,{...options,agg,defences,playstyle,skillIdx:resolvedSkillIdx},weapon);
      if (result != null) return result;
    }

    // Aggregate support numeric contributions (cached on prof when no hypothetical extraSupport)
    let supData = !options.extraSupport && prof._supCache ? prof._supCache : null;
    if (!supData) {
      const activeSupports = [...(prof.supportEffects || [])];
      if (options.extraSupport) activeSupports.push(options.extraSupport);
      let supIncCommon = 0;
      const supIncType = { physical: 0, fire: 0, cold: 0, lightning: 0, chaos: 0 };
      const supMoreAll = [];
      const supMoreType = { physical: [], fire: [], cold: [], lightning: [], chaos: [] };
      let supSpeedMore = 1;
      let supExtraBolts=0, supReloadSpeedInc=0, supReloadSpeedMore=1, supSaveBolt=0;
      let supSpeedInc = 0;
      let supCritChanceInc = 0;
      let supCritChanceMore = 1;
      let supCritDmgInc = 0;
      let supCritDmgMore = 1;
      const supPen = { physical: 0, fire: 0, cold: 0, lightning: 0, chaos: 0 };
      const supExtra = { physical: 0, fire: 0, cold: 0, lightning: 0, chaos: 0 };
      let supCannotCrit = false;
      let dealOnlyPhysical = false;
      let convertAllExtraToCold = false;
      let supIncBrokenArmourEffect = 0;
      const supBrokenArmourApplies = { fire: false, cold: false, lightning: false };
      let supIncShockMag = 0;
      let supIncBlindEffect = 0;
      let supBlindCondCritChance = 0;
      let supBlindCondCritDmg = 0;
      let supImpaleChance = 0;
      let supCannotExtractImpale = false, secondaryImpales = 0;
      let supExtraImpaleExtract = 0;
      let supComboSpender = false;
      let supMorePerCombo = 0;
      let supMaxCombo = 10;
      let supExtraComboChance = 0;
      let supBleedChance = 0;
      let supPoisonChance = 0;
      let supFlammabilityMag = 0;
      let supShockChance = 0;
      let supMoreShockChance = 1;
      let supIncChillMag = 0;
      let supFreezeBuildup = 0;
      let supElectrocuteBuildup = 0;
      let supPinBuildup = 0;
      let supIncArmourBreak = 0;
      let supArmourBreakPctOfHit = 0;
      let supEnablesElectrocute = false;
      let supEnablesPin = false;
      let supEnablesArmourBreak = false;
      let supMorePoisonMag = 1;
      let supMoreBleedMag = 1;
      let supMoreIgniteMag = 1;
      let supMoreShockMag = 1;
      let supMoreChillMag = 1;
      let supMarkEffect = 0;
      let supPinPhysTaken = 0;
      let supStunBuildup = 0;
      const supRageSpenders = [];
      const supChargeSpenders = [];
      const supConditional = [];
      let supRequiresAnyCharge = false;
      let heightenedAccuracy = false, overreach = false;
      let ruthless, speedBelowMaxRage=0, morePoisonVsBleeding=0;

      for (const sup of activeSupports) {
        if (/^Heightened Accuracy (I|II)$/.test(sup.name)) heightenedAccuracy = true;
        if (sup.name === "Overreach" && t.isAoE) overreach = true;
        const e = sup.effects || {};
        if (e.ruthlessEvery) ruthless=e;
        if (e.speedBelowMaxRage) speedBelowMaxRage+=e.speedBelowMaxRage;
        if (e.morePoisonVsBleeding) morePoisonVsBleeding+=e.morePoisonVsBleeding;
        if (e.rageSpender) {
          supRageSpenders.push(sup);
          continue;
        }
        if (e.chargeSpender) {
          supChargeSpenders.push(sup);
          continue;
        }
        if (e.requiresAnyCharge) {
          supRequiresAnyCharge = true;
          supChargeSpenders.push(sup);
          continue;
        }
        if (Array.isArray(sup.preconditions) && sup.preconditions.length > 0) {
          supConditional.push(sup);
          continue;
        }
        if (e.cannotCrit) supCannotCrit = true;
        if (e.onlyPhysical) dealOnlyPhysical = true;
        if (e.allExtraAsCold) convertAllExtraToCold = true;
        if (e.extraBolts) supExtraBolts += e.extraBolts;
        if (e.reloadSpeedInc) supReloadSpeedInc += e.reloadSpeedInc;
        if (e.moreReloadSpeed) supReloadSpeedMore *= 1 + e.moreReloadSpeed / 100;
        if (e.saveBolt) supSaveBolt += e.saveBolt;
        if (e.moreAll) supMoreAll.push(e.moreAll);
        if (e.moreAttack && t.isAttack) supMoreAll.push(e.moreAttack);
        if (e.moreSpell && t.isSpell) supMoreAll.push(e.moreSpell);
        if (e.moreMelee && t.isMelee) supMoreAll.push(e.moreMelee);
        if (e.moreArea && t.isAoE) supMoreAll.push(e.moreArea);
        if (e.moreProjectile && t.isProjectile) supMoreAll.push(e.moreProjectile);
        if (e.moreElemental) {
          supMoreType.fire.push(e.moreElemental);
          supMoreType.cold.push(e.moreElemental);
          supMoreType.lightning.push(e.moreElemental);
        }
        for (const dt of DAMAGE_TYPES) {
          const cap = dt[0].toUpperCase() + dt.slice(1);
          if (e["more" + cap]) supMoreType[dt].push(e["more" + cap]);
          if (e["inc" + cap]) supIncType[dt] += e["inc" + cap];
          if (e["extra" + cap]) supExtra[dt] += e["extra" + cap];
          if (e["pen" + cap]) supPen[dt] += e["pen" + cap];
        }
        if (e.penElemental) {
          supPen.fire += e.penElemental;
          supPen.cold += e.penElemental;
          supPen.lightning += e.penElemental;
        }
        if (e.incAll) supIncCommon += e.incAll;
        if (e.moreSpeed) supSpeedMore *= 1 + e.moreSpeed / 100;
        if (e.moreAttackSpeed && t.isAttack) supSpeedMore *= 1 + e.moreAttackSpeed / 100;
        if (e.moreCastSpeed && t.isSpell) supSpeedMore *= 1 + e.moreCastSpeed / 100;
        if (e.incSpeed) supSpeedInc += e.incSpeed;
        if (e.incCritChance) supCritChanceInc += e.incCritChance;
        if (e.moreCritChance) supCritChanceMore *= 1 + e.moreCritChance / 100;
        if (e.incCritDamage) supCritDmgInc += e.incCritDamage;
        if (e.moreCritDamage) supCritDmgMore *= 1 + e.moreCritDamage / 100;
        if (e.gemLevel) {
          supMoreAll.push(e.gemLevel * 10);
        }
        if (e.incBrokenArmourEffect) supIncBrokenArmourEffect += e.incBrokenArmourEffect;
        if (e.brokenArmourAppliesFire) supBrokenArmourApplies.fire = true;
        if (e.brokenArmourAppliesCold) supBrokenArmourApplies.cold = true;
        if (e.brokenArmourAppliesLightning) supBrokenArmourApplies.lightning = true;
        if (e.incShockMag) supIncShockMag += e.incShockMag;
        if (e.incBlindEffect) supIncBlindEffect += e.incBlindEffect;
        if (e.blindConditionalCritChance) supBlindCondCritChance += e.blindConditionalCritChance;
        if (e.blindConditionalCritDamage) supBlindCondCritDmg += e.blindConditionalCritDamage;
        if (e.impaleChance) supImpaleChance += e.impaleChance;
        if (e.secondaryImpales) secondaryImpales += e.secondaryImpales;
        if (e.cannotExtractImpale) supCannotExtractImpale = true;
        if (e.extraImpaleExtract) supExtraImpaleExtract += e.extraImpaleExtract;
        if (e.comboSpender) supComboSpender = true;
        if (e.morePerCombo) supMorePerCombo += e.morePerCombo;
        if (e.maxCombo) supMaxCombo = Math.max(supMaxCombo, e.maxCombo);
        if (e.extraComboChance) supExtraComboChance += e.extraComboChance;
        if (e.bleedChance) supBleedChance += e.bleedChance;
        if (e.poisonChance) supPoisonChance += e.poisonChance;
        if (e.flammabilityMag) supFlammabilityMag += e.flammabilityMag;
        if (e.shockChance) supShockChance += e.shockChance;
        if (e.moreShockChance) supMoreShockChance *= Math.max(0.05, 1 + e.moreShockChance / 100);
        if (e.incChillMag) supIncChillMag += e.incChillMag;
        if (e.freezeBuildup) supFreezeBuildup += e.freezeBuildup;
        if (e.electrocuteBuildup) supElectrocuteBuildup += e.electrocuteBuildup;
        if (e.pinBuildup) supPinBuildup += e.pinBuildup;
        if (e.incArmourBreak) supIncArmourBreak += e.incArmourBreak;
        if (e.armourBreakPctOfHit) supArmourBreakPctOfHit += e.armourBreakPctOfHit;
        if (e.enablesElectrocute) supEnablesElectrocute = true;
        if (e.enablesPin) supEnablesPin = true;
        if (e.enablesArmourBreak) supEnablesArmourBreak = true;
        if (e.morePoisonMag) supMorePoisonMag *= Math.max(0.05, 1 + e.morePoisonMag / 100);
        if (e.moreBleedMag) supMoreBleedMag *= Math.max(0.05, 1 + e.moreBleedMag / 100);
        if (e.moreShockMag) supMoreShockMag *= Math.max(0.05, 1 + e.moreShockMag / 100);
        if (e.moreChillMag) supMoreChillMag *= Math.max(0.05, 1 + e.moreChillMag / 100);
        if (e.markEffect) supMarkEffect += e.markEffect;
        if (e.pinPhysTaken) supPinPhysTaken += e.pinPhysTaken;
        if (e.stunBuildup) supStunBuildup += e.stunBuildup;
        if (e.incShockMag) supIncShockMagEff += e.incShockMag;
        if (e.moreIgniteMag) supMoreIgniteMag *= Math.max(0.05, 1 + e.moreIgniteMag / 100);
      }
      let supMoreAllMult = 1;
      for (let si = 0; si < supMoreAll.length; si++) {
        supMoreAllMult *= Math.max(0.05, 1 + supMoreAll[si] / 100);
      }
      const supMoreTypeMult = { physical: 1, fire: 1, cold: 1, lightning: 1, chaos: 1 };
      for (let di = 0; di < 5; di++) {
        const dt = DAMAGE_TYPES[di];
        const arr = supMoreType[dt];
        for (let si = 0; si < arr.length; si++) {
          supMoreTypeMult[dt] *= Math.max(0.05, 1 + arr[si] / 100);
        }
      }
      supData = {
        ruthless, speedBelowMaxRage, morePoisonVsBleeding,
        supExtraBolts, supReloadSpeedInc, supReloadSpeedMore, supSaveBolt,
        supIncCommon,
        supIncType,
        supMoreAll,
        supMoreType,
        supMoreAllMult,
        supMoreTypeMult,
        supSpeedMore,
        supSpeedInc,
        supCritChanceInc,
        supCritChanceMore,
        supCritDmgInc,
        supCritDmgMore,
        supPen,
        supExtra,
        supCannotCrit,
        dealOnlyPhysical,
        convertAllExtraToCold,
        supIncBrokenArmourEffect,
        supBrokenArmourApplies,
        supIncShockMag,
        supIncBlindEffect,
        supBlindCondCritChance,
        supBlindCondCritDmg,
        supImpaleChance,
        supCannotExtractImpale,secondaryImpales,
        supExtraImpaleExtract,
        supComboSpender,
        supMorePerCombo,
        supMaxCombo,
        supExtraComboChance,
        supBleedChance,
        supPoisonChance,
        supFlammabilityMag,
        supShockChance,
        supMoreShockChance,
        supIncChillMag,
        supFreezeBuildup,
        supElectrocuteBuildup,
        supPinBuildup,
        supIncArmourBreak,
        supArmourBreakPctOfHit,
        supEnablesElectrocute,
        supEnablesPin,
        supEnablesArmourBreak,
        supMorePoisonMag,
        supMoreBleedMag,
        supMoreIgniteMag,
        supMoreShockMag,
        supMoreChillMag,
        supMarkEffect,
        supPinPhysTaken,
        supStunBuildup,
        supRageSpenders,
        supChargeSpenders,
        supConditional,
        supRequiresAnyCharge, heightenedAccuracy, overreach,
      };
      supData.conflicts = supportExclusions(activeSupports);
      if (!options.extraSupport) prof._supCache = supData;
    }
    const {
      supExtraBolts, supReloadSpeedInc, supReloadSpeedMore, supSaveBolt,
      supIncCommon: baseSupIncCommon,
      supIncType: baseSupIncType,
      supSpeedMore: baseSupSpeedMore,
      supSpeedInc: baseSupSpeedInc,
      supCritChanceInc: baseSupCritChanceInc,
      supCritChanceMore: baseSupCritChanceMore,
      supCritDmgInc: baseSupCritDmgInc,
      supCritDmgMore: baseSupCritDmgMore,
      supPen,
      supExtra: baseSupExtra,
      dealOnlyPhysical,
      convertAllExtraToCold,
      supIncBrokenArmourEffect,
      supBrokenArmourApplies,
      supIncShockMag,
      supIncBlindEffect,
      supBlindCondCritChance: baseSupBlindCondCritChance,
      supBlindCondCritDmg: baseSupBlindCondCritDmg,
      supImpaleChance,
      supExtraImpaleExtract,
      supComboSpender: baseSupComboSpender,
      supMorePerCombo: baseSupMorePerCombo,
      supMaxCombo: baseSupMaxCombo,
      supExtraComboChance,
      supBleedChance,
      supPoisonChance,
      supFlammabilityMag: baseSupFlammabilityMag,
      supShockChance: baseSupShockChance,
      supMoreShockChance: baseSupMoreShockChance,
      supIncChillMag: baseSupIncChillMag,
      supFreezeBuildup: baseSupFreezeBuildup,
      supElectrocuteBuildup: baseSupElectrocuteBuildup,
      supPinBuildup: baseSupPinBuildup,
      supIncArmourBreak: baseSupIncArmourBreak,
      supArmourBreakPctOfHit: baseSupArmourBreakPctOfHit,
      supEnablesElectrocute: baseSupEnablesElectrocute,
      supEnablesPin: baseSupEnablesPin,
      supEnablesArmourBreak: baseSupEnablesArmourBreak,
      supMorePoisonMag: baseSupMorePoisonMag,
      supMoreBleedMag: baseSupMoreBleedMag,
      supMoreIgniteMag: baseSupMoreIgniteMag,
      supMoreShockMag: baseSupMoreShockMag,
      supMoreChillMag: baseSupMoreChillMag,
      supMarkEffect,
      supPinPhysTaken,
      supStunBuildup: baseSupStunBuildup,
      supRageSpenders,
      supChargeSpenders,
      supConditional,
    } = supData;
    const hasSupCond = supConditional && supConditional.length > 0;
    let supIncCommon = baseSupIncCommon;
    const supIncType = hasSupCond ? { ...baseSupIncType } : baseSupIncType;
    let supExtra = hasSupCond ? { ...baseSupExtra } : baseSupExtra;
    let supSpeedMore = baseSupSpeedMore;
    let supSpeedInc = baseSupSpeedInc;
    let supCritChanceInc = baseSupCritChanceInc;
    let supCritChanceMore = baseSupCritChanceMore;
    let supCritDmgInc = baseSupCritDmgInc;
    let supCritDmgMore = baseSupCritDmgMore;
    let supBlindCondCritChance = baseSupBlindCondCritChance;
    let supBlindCondCritDmg = baseSupBlindCondCritDmg;
    let supComboSpender = baseSupComboSpender;
    let supMorePerCombo = baseSupMorePerCombo;
    let supMaxCombo = baseSupMaxCombo;
    let supStunBuildup = baseSupStunBuildup;
    let supFlammabilityMag = baseSupFlammabilityMag || 0;
    let supShockChance = baseSupShockChance || 0;
    let supMoreShockChance = baseSupMoreShockChance || 1;
    let supIncChillMag = baseSupIncChillMag || 0;
    let supFreezeBuildup = baseSupFreezeBuildup || 0;
    let supElectrocuteBuildup = baseSupElectrocuteBuildup || 0;
    let supPinBuildup = baseSupPinBuildup || 0;
    let supIncArmourBreak = baseSupIncArmourBreak || 0;
    let supArmourBreakPctOfHit = baseSupArmourBreakPctOfHit || 0;
    let supEnablesElectrocute = !!baseSupEnablesElectrocute;
    let supEnablesPin = !!baseSupEnablesPin;
    let supEnablesArmourBreak = !!baseSupEnablesArmourBreak;
    let supMorePoisonMag = baseSupMorePoisonMag || 1;
    const supportState=(key,config)=>options.scenario?.states?.[key] ?? options.pinnedStates?.[key] ??
      options.scenario?.pinnedStates?.[key] ?? ps.pinnedStates?.[key] ?? build.pinnedStates?.[key] ??
      (ps.manualOverrides?.[key] ? st[key] : build.pobConfig?.[config] ?? st[key]);
    if (supData.morePoisonVsBleeding)
      supMorePoisonMag*=1+supData.morePoisonVsBleeding*stateUptime(supportState("enemyBleeding","conditionEnemyBleeding"))/100;
    // Ice Bite grants a timed player buff once, even with several linked sources.
    const sinceFreeze=options.scenario?.secondsSinceFreeze;
    if (sinceFreeze!=null || build.pobConfig?.conditionFrozenEnemyRecently || ps.buffUptimes?.["Ice Bite"]) {
      let buff=options.extraSupport?.effects?.iceBite;
      for (const group of defences.links?.groups || []) {
        for (const link of group) {
          const candidate=SupportAdvisor.getMetaByName(link.name)?.effects?.iceBite;
          if (candidate && (!buff || candidate.extraCold>buff.extraCold)) buff=candidate;
        }
      }
      if (buff) {
        const seconds=ps.target==="boss"?buff.uniqueDuration:buff.duration;
        const uptime=sinceFreeze!=null ? Number(sinceFreeze>=0 && sinceFreeze<seconds) : stateUptime(ps.buffUptimes?.["Ice Bite"]??100);
        supExtra={...supExtra,cold:supExtra.cold+buff.extraCold*uptime};
      }
    }
    let supMoreBleedMag = baseSupMoreBleedMag || 1;
    let supMoreIgniteMag = baseSupMoreIgniteMag || 1;
    let supMoreShockMag = baseSupMoreShockMag || 1;
    let supMoreChillMag = baseSupMoreChillMag || 1;
    let supIncShockMagEff = supIncShockMag || 0;
    let supCondMoreMult = 1;
    let supCondTypeMoreMult = null;
    const cannotCrit = !!mech.neverCrit || supData.supCannotCrit;

    // Guard precondition-gated conditional/payoff supports (Exploit Weakness, Ice Bite, Biting Frost, Immolate, Innervate, etc.)
    // Unmet preconditions evaluate to 0% conditional damage bonus so they NEVER falsely outrank real earned supports!
    if (hasSupCond) {
      supCondTypeMoreMult = { physical: 1, fire: 1, cold: 1, lightning: 1, chaos: 1 };
      const needsEcon = supConditional.some((s) =>
        (s.preconditions || []).some((p) => {
          const pid = typeof p === "string" ? p : p.id;
          return pid === "rage_gen" || pid === "frenzy_gen" || pid === "power_gen" || pid === "endurance_gen" || pid === "any_charge";
        }),
      );
      const precondCtx =
        options._precondSources ||
        detectBuildPreconditionSources(build, {
          agg,
          playstyle: ps,
          set: options.set || agg.set || "I",
          _equippedWeapon: options._equippedWeapon,
          // Pre-Rage hit and Ignite probes cannot depend on the Rage
          // economy they are computing (e.g. Rageforged + Rage on Ignite).
          skipEconomy: !needsEcon || options._rageRateOnly || options._rageIgniteOnly,
        });
      const skIdxForCond =
        options.skillIdx != null && options.skillIdx >= 0
          ? options.skillIdx
          : Array.isArray(build?.skills)
            ? build.skills.findIndex((g) => String(g?.[0] || "").toLowerCase() === String(prof.name || "").toLowerCase())
            : -1;
      const metCache = options._fast && precondCtx ? (precondCtx._metCache || (precondCtx._metCache = new Map())) : null;
      for (const sup of supConditional) {
        const mcKey = metCache ? `${sup.name}:${skIdxForCond}` : null;
        let check = mcKey ? metCache.get(mcKey) : null;
        if (!check) {
          check = isSupportPreconditionMet(sup, build, prof, agg, ps, {
            ...options,
            skillIdx: skIdxForCond,
            _precondSources: precondCtx,
          });
          if (mcKey) metCache.set(mcKey, check);
        }
        const e = sup.effects || {};
        // A potential source alone cannot pay a consume-on-hit modifier.
        let uptime=1;
        if (e.consumesBrokenArmour) {
          if ((options.scenario?.armourBreakAmount ?? build.pobConfig?.multiplierArmourBreak ?? 0)>0) continue;
          uptime=stateUptime(supportState("enemyArmourBroken","conditionEnemyArmourBroken"));
        } else if (e.consumesFreeze) uptime=stateUptime(supportState("enemyFrozen","conditionEnemyFrozen"));
        else if (!check.met) continue;
        if (e.moreAll) supCondMoreMult *= Math.max(0.05, 1 + e.moreAll * uptime / 100);
        if (e.moreAttack && t.isAttack) supCondMoreMult *= Math.max(0.05, 1 + e.moreAttack / 100);
        if (e.moreSpell && t.isSpell) supCondMoreMult *= Math.max(0.05, 1 + e.moreSpell / 100);
        if (e.moreMelee && t.isMelee) supCondMoreMult *= Math.max(0.05, 1 + e.moreMelee / 100);
        if (e.moreArea && t.isAoE) supCondMoreMult *= Math.max(0.05, 1 + e.moreArea / 100);
        if (e.moreProjectile && t.isProjectile) supCondMoreMult *= Math.max(0.05, 1 + e.moreProjectile / 100);
        if (e.moreElemental) {
          const mf = Math.max(0.05, 1 + e.moreElemental / 100);
          supCondTypeMoreMult.fire *= mf;
          supCondTypeMoreMult.cold *= mf;
          supCondTypeMoreMult.lightning *= mf;
        }
        for (const dt of DAMAGE_TYPES) {
          const cap = dt[0].toUpperCase() + dt.slice(1);
          if (e["more" + cap]) supCondTypeMoreMult[dt] *= Math.max(0.05, 1 + e["more" + cap] / 100);
          if (e["inc" + cap]) supIncType[dt] += e["inc" + cap];
          if (e["extra" + cap]) supExtra[dt] += e["extra" + cap];
        }
        if (e.incAll) supIncCommon += e.incAll;
        if (e.moreSpeed) supSpeedMore *= 1 + e.moreSpeed / 100;
        if (e.moreAttackSpeed && t.isAttack) supSpeedMore *= 1 + e.moreAttackSpeed / 100;
        if (e.moreCastSpeed && t.isSpell) supSpeedMore *= 1 + e.moreCastSpeed / 100;
        if (e.incSpeed) supSpeedInc += e.incSpeed;
        if (e.incCritChance) supCritChanceInc += e.incCritChance;
        if (e.moreCritChance) supCritChanceMore *= 1 + e.moreCritChance / 100;
        if (e.incCritDamage) supCritDmgInc += e.incCritDamage;
        if (e.moreCritDamage) supCritDmgMore *= 1 + e.moreCritDamage / 100;
        if (e.blindConditionalCritChance) supBlindCondCritChance += e.blindConditionalCritChance;
        if (e.blindConditionalCritDamage) supBlindCondCritDmg += e.blindConditionalCritDamage;
        if (e.comboSpender) supComboSpender = true;
        if (e.morePerCombo) supMorePerCombo += e.morePerCombo;
        if (e.maxCombo) supMaxCombo = Math.max(supMaxCombo, e.maxCombo);
        if (e.stunBuildup) supStunBuildup += e.stunBuildup;
        if (e.incShockMag) supIncShockMagEff += e.incShockMag;
        if (e.incChillMag) supIncChillMag += e.incChillMag;
        if (e.flammabilityMag) supFlammabilityMag += e.flammabilityMag;
        if (e.shockChance) supShockChance += e.shockChance;
        if (e.moreShockChance) supMoreShockChance *= Math.max(0.05, 1 + e.moreShockChance / 100);
        if (e.freezeBuildup) supFreezeBuildup += e.freezeBuildup;
        if (e.electrocuteBuildup) supElectrocuteBuildup += e.electrocuteBuildup;
        if (e.pinBuildup) supPinBuildup += e.pinBuildup;
        if (e.incArmourBreak) supIncArmourBreak += e.incArmourBreak;
        if (e.armourBreakPctOfHit) supArmourBreakPctOfHit += e.armourBreakPctOfHit;
        if (e.enablesElectrocute) supEnablesElectrocute = true;
        if (e.enablesPin) supEnablesPin = true;
        if (e.enablesArmourBreak) supEnablesArmourBreak = true;
        if (e.morePoisonMag) supMorePoisonMag *= Math.max(0.05, 1 + e.morePoisonMag / 100);
        if (e.moreBleedMag) supMoreBleedMag *= Math.max(0.05, 1 + e.moreBleedMag / 100);
        if (e.moreIgniteMag) supMoreIgniteMag *= Math.max(0.05, 1 + e.moreIgniteMag / 100);
        if (e.moreShockMag) supMoreShockMag *= Math.max(0.05, 1 + e.moreShockMag / 100);
        if (e.moreChillMag) supMoreChillMag *= Math.max(0.05, 1 + e.moreChillMag / 100);
      }
    }

    // Guard charge-consuming supports (Ferocity, Potential, Charge Inhibitor, etc.)
    // A typed spend requires a whole charge after redirection and manual overrides.
    let supChargeMoreMult = 1, chargeSpend;
    if (supChargeSpenders && supChargeSpenders.length > 0) {
      const chargeGen = supData.supRequiresAnyCharge && detectChargeGenerators(build, agg, ps);
      for (const sup of supChargeSpenders) {
        const e = sup.effects || {};
        if (e.requiresAnyCharge) {
          const hasAny =
            chargeGen.any ||
            (st.powerCharges || 0) > 0 ||
            (st.frenzyCharges || 0) > 0 ||
            (st.enduranceCharges || 0) > 0;
          if (hasAny && e.moreAll) {
            supChargeMoreMult *= Math.max(0.05, 1 + e.moreAll / 100);
          }
          continue;
        }
        const cs = e.chargeSpender;
        if (!cs) continue;
        const stKey =
          cs.type === "frenzy"
            ? "frenzyCharges"
            : cs.type === "power"
              ? "powerCharges"
              : "enduranceCharges";
        const hasCharge = (agg.buildContext?.states?.[stKey] ?? st[stKey] ?? 0) >= 1;
        if (!hasCharge) continue;
        chargeSpend={support:sup.name,type:cs.type,spent:1};
        if (cs.moreSpeed) supSpeedMore *= 1 + cs.moreSpeed / 100;
        if (cs.moreAttackSpeed && t.isAttack) supSpeedMore *= 1 + cs.moreAttackSpeed / 100;
        if (cs.moreCritChance) supCritChanceMore *= 1 + cs.moreCritChance / 100;
        if (cs.moreAll) supChargeMoreMult *= Math.max(0.05, 1 + cs.moreAll / 100);
      }
    }

    const isCrossbowWeapon =
      options._isCrossbowWeapon != null
        ? options._isCrossbowWeapon
        : weaponApplies(prof, weapon, "crossbow");
    const buffFx =
      options._buffEffects !== undefined
        ? options._buffEffects
        : playstyle && ps.buffUptimes && Object.keys(ps.buffUptimes).length
          ? computeActiveBuffEffects(build, ps, options)
          : null;

    // Evaluate compound & specific skill-tag gated passive modifiers against this skill's real tags
    let aftershockChance = 0, selfAftershockChance = 0;
    let gatedInc = 0;
    let gatedMoreMult = 1;
    let gatedSpeed = 0;
    const effectDecisions = options._fast ? null : [];
    const forbids = (loopData?.ir || globalThis.AtlasModIR)?.scopedForbids?.(mech,prof.supportEffects,resolvedSkillIdx,set) || [];
    for (const effect of o.irEffects) {
      if (effect.stat !== "attack_speed") continue;
      const ir = loopData?.ir || AtlasModIR;
      const eligible = weaponApplies(prof,weapon,weaponFamily(weapon.kind)) &&
        ir.matchesWeapon(effect,weapon,!!options._hand);
      if (eligible) gatedSpeed += effect.value;
      effectDecisions?.push(effectDecision(effect, eligible ? "applied" : "skipped", eligible ? "weapon" : "ineligible"));
    }
    let gatedCritChance = 0;
    let gatedCritDamage = 0;
    let gatedAccuracy = 0;
    if (Array.isArray(o.gatedMods) && o.gatedMods.length > 0) {
      for (let gi = 0; gi < o.gatedMods.length; gi++) {
        const gm = o.gatedMods[gi];
        if (!doesSkillMatchTags(prof, weapon, gm.reqTags, ps)) continue;
        if (gm.kind === "accuracy") {
          const family = weaponFamily(weapon?.kind);
          const melee = ["sword", "axe", "mace", "spear", "quarterstaff", "dagger", "claw", "flail"].includes(family);
          const match = gm.weapon.endsWith("melee weapons")
            ? melee && (!gm.weapon.includes("handed") || weapon.hands === (gm.weapon.startsWith("one") ? 1 : 2))
            : family === (gm.weapon === "quarterstaves" ? "quarterstaff" : gm.weapon.slice(0, -1));
          if (match && weaponApplies(prof, weapon, family)) gatedAccuracy += gm.value;
        } else if (gm.kind === "aftershock") {
          if (gm.selfOnly) selfAftershockChance += gm.value;
          else aftershockChance += gm.value;
        } else if (gm.kind === "inc") gatedInc += gm.value;
        else if (gm.kind === "more") gatedMoreMult *= Math.max(0.05, 1 + gm.value / 100);
        else if (gm.kind === "skillSpeed") gatedSpeed += gm.value;
        else if (gm.kind === "attackSpeed" && t.isAttack) gatedSpeed += gm.value;
        else if (gm.kind === "castSpeed" && t.isSpell) gatedSpeed += gm.value;
        else if (gm.kind === "critChance") gatedCritChance += gm.value;
        else if (gm.kind === "critDamage") gatedCritDamage += gm.value;
      }
    }

    const hollow=mech.hollowPalm && t.isAttack && !weapon.isRealWeapon && !weapon.hasShield &&
      !build.gear?.["Weapon "+set] && !build.gear?.["Offhand "+set] &&
      getSkillRequiredWeapons(prof.name,prof.desc,build).includes("quarterstaff");
    if (hollow) {
      const armour=getEquippedArmourDefences(build,set,{agg});
      supSpeedMore*=1+Math.floor(armour.evasion/75)/100;
      weapon={...weapon,kind:"unarmed",aps:1.65,critChance:5+.1*Math.floor(armour.es/10),label:"Hollow Palm"};
    }
    // Precompute Speed, Weapon & Gem Scaling (needed for Combo cycle & Impale DPS)
    if (supData.speedBelowMaxRage && t.isAttack) {
      const max=(30+(agg.utility.maxRage||0))*(mech.doubleRage?2:1);
      const rage=ps.rageMode==="cap" ? max : supportState("rage","multiplierRage") ?? 0;
      if (rage<max) supSpeedInc+=supData.speedBelowMaxRage;
    }
    let applicableSpeed = o.skillSpeed + supSpeedInc + gatedSpeed + (t.isSpell?defences.witch.cast:0);
    if (t.isAttack) {
      applicableSpeed += (mech.dexSpeed20?Math.floor(defences.totalDex/20):0) +
        (mech.dexSpeed10?Math.floor(defences.totalDex/10):0) + o.attackSpeed +
        (isCrossbowWeapon ? o.crossbowSpeed || 0 : 0) +
        (buffFx ? buffFx.incAttackSpeedPct || 0 : 0);
    }
    if (t.isSpell) applicableSpeed += o.castSpeed+15*defences.debuffs.surge;
    if (t.isTotem) applicableSpeed+=t.isSpell ? o.totemCast : o.totemAttack;
    if (owner==="Spell Totem") supSpeedMore*=.75;
    if (prof.name==="Flicker Strike" && st.powerCharges>0) {
      const repeats=2*st.powerCharges;
      supSpeedMore*=(1+repeats)/(1+repeats/2.85);
    }
    if (t.isMinion && !t.isSpell) applicableSpeed+=agg.buildContext?.offerings?.find(b=>b.name==="Pain Offering")?.speed || 0;
    const activeSocket = payload ? payload.i : ownerSocket;
    const detailGem = build.skillDetails?.[resolvedSkillIdx]?.gems?.[activeSocket];
    const metaGem = build.skillMeta?.[resolvedSkillIdx];
    const identified = detailGem?.name === prof.name && loopData?.getGemCurve(detailGem.skillId, "active");
    const punch=/^(Punch|Unarmed Strike)$/i.test(prof.name);
    const curve = options._dualDefault || options._loopGem || identified || loopData?.getGemCurve(punch ? "Quarterstaff Strike" : prof.name, "active");
    const socketed=curve?.tier>0 && curve.color!=="none";
    const quality = (Number(options._quality ?? metaGem?.quality ?? detailGem?.quality) || 0)+(socketed?agg.utility.skillQuality||0:0);
    const alt=socketed && mech.advancedQuality && curve.altQualityStats;
    const qualityStat = key => quality * (curve?.qualityStats?.find(q => q.stat === key)?.perQuality || 0)+
      (alt?Math.trunc(quality*(alt.find(q=>q.stat===key)?.perQuality||0)):0);
    let connectedDamage=0;
    if ((mech.redDamage || mech.greenSpeed || mech.blueCrit) && legalLinks) for (const link of legalLinks) {
      if (link.gem?.gemType!=="support") continue;
      if (mech.blueCrit && link.gem.color==="int") supCritChanceInc+=20;
      if (mech.redDamage && link.gem.color==="str") connectedDamage+=20;
      if (mech.greenSpeed && link.gem.color==="dex") applicableSpeed+=6;
    }
    if (t.isTotem && mech.cannons) supSpeedMore*=1.3;
    if (t.isAttack) supSpeedMore *= 1 + qualityStat("active_skill_attack_speed_+%_final") / 100;
    if (t.isSpell) supSpeedMore *= 1 + qualityStat("active_skill_cast_speed_+%_final") / 100;
    applicableSpeed += qualityStat(t.isSpell ? "cast_speed_+%" : "attack_speed_+%");
    const speedFactor = +Math.max(0.2, (1 + applicableSpeed / 100) * supSpeedMore).toFixed(4);

    let baseGemLevel = options._baseGemLevel || 0;
    if (!baseGemLevel) {
      let importedGemLevel = 0;
      if (!options.gemLevel) {
        const metaLvl = getSkillLevelOverride(
          build,
          Array.isArray(skillInput) ? skillInput : prof.name,
          resolvedSkillIdx,
        );
        if (metaLvl > 0) {
          importedGemLevel = metaLvl;
        } else if (Array.isArray(build?.skillDetails)) {
          const detail = resolvedSkillIdx != null ? build.skillDetails[resolvedSkillIdx] : build.skillDetails.find(
            (d) =>
              String(d?.names?.[0] || "").toLowerCase() === String(prof.name || "").toLowerCase(),
          );
          const lvlNum = Number(detail?.gems?.[activeSocket]?.level);
          if (lvlNum > 0) importedGemLevel = lvlNum;
        }
      }
      baseGemLevel = Math.min(
        20,
        Math.max(
          1,
          Math.round(Number(options.gemLevel) || importedGemLevel || defaultGemLevel(build)),
        ),
      );
    }
    if (!punch && !hollow && curve?.id?.startsWith("PlayerDefault") && curve.color === "none" && curve.tier === 0)
      baseGemLevel = loopData.playability.inferLegalGemLevel(curve,build.level);
    if (punch && curve && !detailGem?.level && !metaGem?.level && !options.gemLevel)
      baseGemLevel=loopData.playability.inferLegalGemLevel(curve,build.level);
    const implant=mech.implantStr?"str":mech.implantDex?"dex":mech.implantInt?"int":null;
    const bonusGemLevels = skillLevelBonus(prof, o)+(socketed && implant &&
      (curve.requirements?.includes(implant) ?? curve.color===implant)?2:0);
    const effectiveGemLevel = Math.max(1, baseGemLevel + bonusGemLevels);
    const spectre=/^(?:Bind Spectre|Spectre:)/i.test(prof.name);
    const summon=AtlasBuildContext.minionBases[prof.name];
    const playerHit=prof.name==="Unearth" && options.scenario?.unearthActor!=="minion";
    // Private rate probes describe player events. Actor hits cannot
    // generate player Combo, per-hit Rage or Rage on Ignite.
    if (spectre || (summon && !playerHit)) {
      if (options._comboOnly) return {isComboSpender:false,effectiveCombo:0,comboPerHit:0};
      if (options._rageRateOnly) return 0;
      if (options._rageIgniteOnly) return {hits:0,chance:0};
    }
    if (spectre || (summon && !curve)) {
      const damageFlow=actorFlow();
      return {profile:prof,agg,defences,linkIssues,damageFlow,effectiveShares:actorShares(damageFlow),gemLevel:baseGemLevel,bonusGemLevels,effectiveGemLevel,hitDpsRaw:0,dpsRaw:0,dps:0,hitDps:0,
        hitRate:0,hitsPerSec:0,usesPerSec:0,ailmentDps:{total:0},warnings:["Missing minion actor data for "+prof.name]};
    }
    if (summon) {
      const minion=minionActor(prof.name,resolvedSkillIdx,build,agg,defences,options,effectiveGemLevel,quality);
      if (!playerHit) {
        const raw=+minion.totalDps.toFixed(2);
        return {profile:prof,agg,defences,linkIssues,minion,damageFlow:minion.damageFlow,effectiveShares:actorShares(minion.damageFlow),
          gemLevel:baseGemLevel,bonusGemLevels,effectiveGemLevel:minion.level,
          hitDpsRaw:raw,dpsRaw:raw,dps:Math.round(raw),hitDps:Math.round(raw),hitRate:0,hitsPerSec:0,usesPerSec:0,
          effCritChance:minion.crit,effCritBonus:minion.bonus*100,ailmentDps:{total:0},warnings:[]};
      }
      // Unearth's own bone hit is a player spell. Constructs are separate.
      t={...t,isMinion:false};
      prof={...prof,tags:t,constructs:minion};
    }
    const statSet = Number(options._statSet ?? metaGem?.statSetIndex ?? detailGem?.statSetIndex);
    const scaling = getSkillGemScaling(prof, effectiveGemLevel, curve,statSet);
    const gemScaling=t.isTotem ? proxyScaling(owner,effectiveGemLevel,scaling) : scaling;
    const u=agg.utility;
    // The 1.0 main-hand stat lines add to Ranger unarmed damage. No
    // reference weapon, quiver or equipped weapon contributes these rolls.
    let concoction;
    if (curve?.constantStats?.flask_throw_base_charges_used) {
      const cost=curve.constantStats.flask_throw_base_charges_used;
      const selected=agg.buildContext?.groups.some(g=>g.name===prof.name && g.evidence.includes("node:57141"));
      const available=options.scenario?.charges?.["Flask II"];
      const granted=!!selected && !weapon.isRealWeapon;
      const damage={};
      for (const type of DAMAGE_TYPES) {
        const [min,max]=curve.levels[effectiveGemLevel]?.baseDamage?.[type]||[0,0];
        damage[type]={min,max};
      }
      weapon={...weapon,damage,kind:"concoction",aps:1000/curve.constantStats.main_hand_base_weapon_attack_duration_ms,critChance:curve.baseCrit,label:prof.name};
      concoction={cost,granted,uses:available==null?null:Math.max(0,Math.floor(available/cost))};
    }
    let totem;
    if (t.isTotem || isMetaTotem) {
      const parent=loopData.getGemCurve(owner,"active");
      const level=Math.min(40,Number(options.gemLevel || metaGem?.level ||
        build.skillDetails?.[resolvedSkillIdx]?.gems?.[ownerSocket]?.level || effectiveGemLevel));
      const stats={...parent?.constantStats,...parent?.levels?.[level]?.extraStats};
      const ballista=parent?.skillTypes?.includes("TotemsAreBallistae");
      const activeTotemLimit=AtlasBuildContext.totemLimit(stats,u,mech,ballista,t.isMelee);
      const requested=Math.max(0,Math.floor(options.scenario?.activeTotems ?? activeTotemLimit));
      const placeable=canPlaceTotem(owner,payload,mech,st);
      const available=mech.ancestralBond ? defences.budget?.bondTotems || 0 : activeTotemLimit;
      const active=placeable ? Math.min(requested,available,activeTotemLimit) : 0;
      const placementTime=.6/Math.max(.01,1+o.totemPlacementSpeed/100);
      const duration=(stats.base_totem_duration||0)/1000*(1+(o.totemDuration+u.duration)/100);
      const life=Math.round(Math.floor((proxyCurves.life[level-1]||0)*(ballista?.65:owner==="Ancestral Warrior Totem"?1.2:1))*(1+o.totemLife/100));
      totem={owner,skill:payload?.name || parent?.additionalGrantedEffects?.[0]?.id,activeTotemLimit,active,
        placementTime,duration,life,placementRate:duration ? Math.min(active/duration,1/placementTime) : 0};
    }
    const firingSpeed = gemScaling.speedMult + (socketed && mech.advancedQuality ?
      Math.trunc(quality*(curve.firingSpeedPerAltQuality||0))/100 : 0);
    const estBaseHps =
      gemScaling.kind === "spell" || (gemScaling.kind === "shieldAttack" && defences.hasShield)
        ? gemScaling.baseHitsPerSec
        : firingSpeed / (1 / weapon.aps + (gemScaling.additionalAttackTime || 0) / gemScaling.speedMult);
    const cooldown = prof.supports?.includes("Burst Nova") ? 4 : gemScaling.cooldown || 0;
    const recovery = agg.utility.cooldownRecovery + qualityStat("base_cooldown_speed_+%") + (t.isGrenade?u.grenadeCdr:0);
    // CalcOffence.calcSkillCooldown applies the Temporalis floor after
    // recovery. Skills storing extra uses recharge without tick rounding.
    const additionalCooldownUses=mech.expertPlanning && cooldown>0 && !curve?.skillTypes?.includes("Instant")?1:0;
    const grenadeUses=t.isGrenade ? ({"Cluster Grenade":1,"Flash Grenade":1,"Gas Grenade":4}[prof.name] || 3)+u.grenadeUses : 0;
    const recoveredCooldown=cooldown>0 ? Math.max(.1,(cooldown+(u.cooldownFlat||0))/Math.max(.01,1+recovery/100)) : 0;
    const castCooldown=grenadeUses>1 || additionalCooldownUses ? recoveredCooldown : Math.ceil(recoveredCooldown/.033)*.033;
    // CalcOffence excludes Grenade from crossbow ammunition reloads.
    const grenade=t.isGrenade && {
      fuse:(curve?.statSets?.find(s=>s.index===(statSet || 1))?.constantStats?.base_skill_detonation_time ??
        curve?.statSets?.[0]?.constantStats?.base_skill_detonation_time ??
        curve?.constantStats?.base_skill_detonation_time ?? 0)/1000*Math.max(0,1+u.grenadeDetonation/100),
      duration:(curve?.constantStats?.base_skill_effect_duration || curve?.constantStats?.base_secondary_skill_effect_duration || 0)/1000*(1+u.duration/100),
      cooldown:castCooldown,
      charges:grenadeUses,
      reload:false,payloads:1,
    };
    const dualSpeed = options._hand ? 1 + (curve?.constantStats?.["active_skill_attack_speed_+%_final_while_dual_wielding"] || 0)/100 : 1;
    const invalidGrenade=t.isGrenade && !isCrossbowWeapon && !(mech.grenadeMainHand && weapon.isRealWeapon &&
      /^(axe|bow|claw|dagger|flail|mace|quarterstaff|spear|sword|talisman)$/.test(weaponFamily(weapon.kind)));
    let estHitsPerSec = invalidGrenade || concoction && (!concoction.granted || concoction.uses===0) ? 0 : options._eventRate ?? Math.min(estBaseHps * speedFactor * dualSpeed,
      curve?.minChannelTimeMs ? 1000/curve.minChannelTimeMs : Infinity, castCooldown ? 1/castCooldown : Infinity);
    let ammunition;
    if (weapon.reloadTime && isCrossbowWeapon && !t.isGrenade && curve?.skillTypes.includes("CrossbowAmmoSkill")) {
      const stats=curve.constantStats;
      const base=curve.levels[Math.min(40,effectiveGemLevel)]?.extraStats?.base_number_of_crossbow_bolts ?? stats?.base_number_of_crossbow_bolts;
      if (base) {
        const bolts=Math.max(1,base+Math.floor(qualityStat("base_number_of_crossbow_bolts"))+(o.extraBolts||0)+supExtraBolts);
        // CalcOffence combines INC Speed and ReloadSpeed before MORE.
        const increased = applicableSpeed + o.crossbowReloadSpeed + supReloadSpeedInc;
        const reloadStat = "active_skill_reload_speed_+%_final";
        const skillReload = 1 + ((stats?.[reloadStat]||0) + qualityStat(reloadStat)) / 100;
        const reload = weapon.reloadTime / (Math.max(.01,1+increased/100) * supSpeedMore * supReloadSpeedMore * skillReload);
        const spent = Math.max(0,1-((o.saveBolt||0)+supSaveBolt)/100) / bolts;
        const rate=estHitsPerSec;
        estHitsPerSec=rate/(1+rate*reload*spent*Math.max(0,1-(o.instantReload||0)/100));
        ammunition={bolts,reload,rate,reloadsPerSecond:estHitsPerSec*spent};
      }
    }
    if (totem && mech.cannons) {
      totem.requiresProjectile=true;
      estHitsPerSec=Math.min(estHitsPerSec,Math.max(0,options.scenario?.attackProjectileRate||0));
    }
    if (options._rageRateOnly) return estHitsPerSec;

    // PoE 2 1.0 Combo generation & spender cycle scaling (Chakra of Rhythm / Culmination I & II)
    const finisher=supComboSpender && prof.supportEffects?.find(s=>s.effects?.comboRequired)?.effects;
    const comboRequired=finisher?.comboRequired || (prof.name==="Tempest Bell" ? 4 :
      prof.name==="Mantra of Destruction" ? 8-Math.floor(quality/20) : 0);
    const isComboSpender =
      comboRequired>0 || supComboSpender || (t.isCombo && (prof._descFlags ? prof._descFlags.comboSpender : /expend|consume|spend.*combo/i.test(prof.desc || "")));
    const comboPerHit =
      (1 + ((o.extraComboChance || 0) + supExtraComboChance) / 100) *
      (1 + (o.incComboGain || 0) / 100);
    const spenderMaxCombo = comboRequired || supMaxCombo || 10;
    let effectiveCombo = 0, comboCadence = 1;
    if (isComboSpender) {
      const event=agg.buildContext?.monk?.combo;
      const pin=options.pinnedStates?.combo ?? ps.pinnedStates?.combo ?? build.pobConfig?.multiplierCombo;
      if (event || pin!=null) {
        effectiveCombo=Math.min(spenderMaxCombo,event ? event.lastSpend || event.stacks : Math.max(0,Number(pin)||0));
      } else if (st.combo > 0 && !options.autoDeriveUptimes && !options.autoDeriveCombo) {
        effectiveCombo = Math.min(spenderMaxCombo, st.combo);
      } else {
        // Estimate hits per cycle from APS. Timed events and expiry live in build-context.
        let baseGenHits = Math.max(3, Math.min(6, estHitsPerSec * 2.2));
        const selfRotWeight =
          options._selfRotWeight != null
            ? options._selfRotWeight
            : Array.isArray(ps.rotation) && ps.rotation.length > 1 && Array.isArray(build?.skills)
              ? (ps.rotation.find(
                  (r) => String(build.skills[r.skillIdx]?.[0] || "").toLowerCase() === String(prof.name || "").toLowerCase(),
                )?.weight ?? 100)
              : 100;
        if (selfRotWeight > 0 && selfRotWeight < 100) {
          const otherWeight = 100 - selfRotWeight;
          baseGenHits = Math.max(2.5, Math.min(7, (otherWeight / Math.max(10, selfRotWeight)) * 2.5));
        }
        effectiveCombo = Math.min(spenderMaxCombo, baseGenHits * comboPerHit);
        // Fractional automatic estimates describe a cycle, not a failed
        // use. A slower generator stretches the time to the next spend.
        if (comboRequired && !finisher && effectiveCombo<comboRequired) {
          comboCadence=effectiveCombo/comboRequired;
          effectiveCombo=comboRequired;
        }
        if (!options._fast) effectiveCombo = +effectiveCombo.toFixed(2);
      }
    } else if (st.combo > 0 && !options.autoDeriveUptimes) {
      effectiveCombo = st.combo;
    }

    if (options._comboOnly) return {isComboSpender,effectiveCombo,comboPerHit};
    const sc = options.scenario || {};
    const proxy = t.isTotem || t.isMinion || t.isTrap || t.isTriggered || t.isPersistent ||
      options._triggerRate != null || sc.selfUse === false || curve?.skillTypes?.some(x =>
        /^(Triggered|UsedByProxy|OtherThingUsesSkill|Totem|Vaal|Minion)$/.test(x));
    const melee = t.isAttack && t.isMelee && t.isHit && !proxy && !t.isWarcry;
    const slam = melee && t.isSlam && !sc.isAftershock && (!curve || curve.skillTypes?.includes("Hit"));
    const secondRolling = prof.name === "Rolling Slam" && Number(metaGem?.statSetIndex ?? detailGem?.statSetIndex) === 3;
    // CalcOffence 3645–67, one charge per eligible use, independent of
    // hit chance, overlapping hits and aftershocks. Explicit uptime is a cap.
    const hasCry = buffFx?.seismic || buffFx?.infernal;
    const power = hasCry ? Math.min(50,Math.max(0,sc.monsterPower ?? build.pobConfig?.multiplierWarcryPower ?? 20)) : 0;
    const empowers = power ? Math.max(1,Math.floor(power/10)) + (agg.utility.extraEmpowered || 0) : 0;
    // CalcOffence.calcSkillCooldown rounds up to the next 33 ms server tick.
    const cryRecovery = Math.max(.01,1+(o.warcryCdr + (agg.utility.cooldownRecovery || 0))/100);
    const crySpeed = Math.max(.01,1+(o.warcrySpeed + (o.skillSpeed || 0))/100);
    const cycle = (mech.freeWarcry ? 0 : Math.ceil(8/cryRecovery/.033)*.033) + .8/crySpeed;
    const cries = hasCry ? Math.min(1/cycle,Math.max(0,sc.warcriesPerSec ?? Infinity)) : 0;
    const coverage = (buff,rate) => buff && rate>0 ? Math.min(buff.uptime,empowers*cries/rate) : 0;
    const seismic = slam && (st.enemyStunned || sc.seismicHeavyStun) ?
      coverage(buffFx?.seismic,sc.slamUsesPerSec ?? estHitsPerSec) : 0;
    const infernal = melee ? coverage(buffFx?.infernal,sc.meleeUsesPerSec ?? estHitsPerSec) : 0;
    const empowered = sc.empoweredAttack == null ? Math.max(infernal,seismic) : Number(melee && !!sc.empoweredAttack);
    // Impale extractor detection (PoE 2 1.0: Impaling hits cannot extract their own Impales)
    const totalImpaleChance = (o.impaleChance || 0) + supImpaleChance +
      (innateImpale(prof.name) || (t.isAttack && mech.impaleOnHitSource) ? 100 :
        mech.empoweredImpale && t.isAttack ? empowered * 100 : 0);
    const impaleChanceFrac = Math.min(1, Math.max(0, totalImpaleChance / 100));
    const extractedRecently = Math.max(0,Number(sc.impalesExtractedRecently) || 0);

    // 1. Applicable common increased damage
    const hazardDamage=curve?.skillTypes?.includes("Hazard")?o.hazard||0:0;
    const detonator=curve?.skillTypes?.includes("Detonator") || (mech.fireDetonator && t.isAoE &&
      curve?.skillTypes?.includes("Fire") && !curve.skillTypes.includes("Persistent"));
    const detonatorArea=detonator?u.detonatorArea||0:0;

    const rarity=options.scenario?.enemyRarity ?? (ps.target==="boss"?"unique":build.pobConfig?.conditionEnemyRareOrUnique?"rare":"normal");
    const cullPct=t.isHit && mech.cull ? ({unique:5,rare:10,magic:20,normal:35}[rarity]||0):0;
    let commonInc = connectedDamage + hazardDamage + (options._triggerIncrease || 0) + o.generic + supIncCommon + gatedInc + (o.companionAppliesToYou ? o.companion : 0);
    if (empowered) commonInc += empowered*o.empoweredAttackDmg;
    if (effectiveCombo > 0 && mech.comboDmgPerConsumed > 0) {
      const cap = mech.comboDmgCap > 0 ? mech.comboDmgCap : Infinity;
      commonInc += Math.min(cap, effectiveCombo * mech.comboDmgPerConsumed);
    }
    if (extractedRecently && mech.impaleExtractedDmg > 0) {
      commonInc += mech.impaleExtractedDmg;
    }
    if (mech.incDmgPerBlock && defences.blockPct > 0) {
      commonInc += defences.blockPct * mech.incDmgPerBlock;
    }
    if (t.isAttack && mech.shieldAttackInc && defences.hasShield) {
      commonInc += mech.shieldAttackInc;
    }
    if (mech.ambush && options.scenario?.ambushingSkills?.includes(prof.name)) commonInc+=20;
    if (t.isHit) commonInc += o.hit;
    if (t.isDoT && !t.isHit) commonInc += o.dot;
    if (t.isAttack) {
      if (weaponApplies(prof, weapon, weaponFamily(weapon.kind))) {
        commonInc += weapon.hands === 2 ? o.twoHandDmg : weapon.hands === 1 ? o.oneHandDmg : 0;
      }
      commonInc += o.attack + (isCrossbowWeapon ? o.crossbowDmg || 0 : 0);
      if (t.isAoE) commonInc += o.attackArea;
    }
    if (t.isSpell) {
      commonInc += o.spell;
      if (mech.lifeSpell && !t.isChannelling) commonInc += 7*Math.floor(defences.totalLife/100);
      if (t.isAoE) commonInc += o.spellArea;
    }
    if (t.isMelee) commonInc += o.melee;
    const ranged=agg.buildContext?.ranged;
    const bowAttack=t.isAttack && weapon.kind==="bow";
    const ballistics=t.isProjectile && prof.supports?.includes("Ballistics");
    const projectileInc=agg.utility.projSpeed+(ballistics?40:0)+(prof.supports?.includes("Projectile Acceleration")?40:0)+
      (prof.supports?.includes("Phasing")?40:0)+(t.isProjectile ? ranged?.owl?.speed||0 : 0);
    if (t.isProjectile) commonInc += o.projectile;
    if (ballistics) commonInc+=projectileInc;
    if (t.isHit && bowAttack && mech.feathered) commonInc+=projectileInc;
    if (t.isAoE) commonInc += o.area;
    if (t.isStrike) commonInc += o.strike;
    if (t.isSlam) commonInc += o.slam;
    if (t.isMinion && !t.isSpell) commonInc += o.minion;
    if (t.isAttack) {
      if (mech.spellToAttack) commonInc+=o.spell;
      if (mech.strWeapon && weapon.isRealWeapon) commonInc+=10*Math.floor(defences.totalStr/10);
    }
    if (t.isChannelling) commonInc += o.channelling;
    if (t.isWarcry) commonInc += o.warcry;
    if (t.isTotem) commonInc += o.totem;
    if (t.isGrenade) commonInc+=o.grenadeDamage;
    if (t.isMinion && !t.isSpell) commonInc+=agg.buildContext?.offerings?.find(b=>b.name==="Pain Offering")?.damage || 0;

    // 2. Per-type increased damage
    const isFast = !!options._fast;
    const typeInc = isFast ? _FS.typeInc : {};
    typeInc.physical =
      o.physical +
      supIncType.physical +
      (t.isAttack ? o.attackPhysical : 0) +
      (t.isSpell ? o.spellPhysical : 0) +
      (t.isMelee ? o.meleePhysical : 0) +
      (t.isProjectile ? o.projectilePhysical : 0);
    typeInc.fire =
      o.fire +
      o.elemental +
      supIncType.fire +
      (t.isAttack ? o.attackFire + o.attackElemental : 0) +
      (t.isSpell ? o.spellFire + o.spellElemental : 0);
    typeInc.cold =
      o.cold +
      o.elemental +
      supIncType.cold +
      (buffFx ? buffFx.incColdPct || 0 : 0) +
      (t.isAttack ? o.attackCold + o.attackElemental : 0) +
      (t.isSpell ? o.spellCold + o.spellElemental : 0);
    typeInc.lightning =
      o.lightning +
      o.elemental +
      supIncType.lightning +
      (t.isAttack ? o.attackLightning + o.attackElemental : 0) +
      (t.isSpell ? o.spellLightning + o.spellElemental : 0);
    typeInc.chaos =
      o.chaos +
      supIncType.chaos +
      (t.isAttack ? o.attackChaos : 0) +
      (t.isSpell ? o.spellChaos : 0);

    // 3. Apply the gem's physical split to physical weapon damage only. Preserve
    // each other range (including scoped flat additions) through conversion.
    const isSpellBase = gemScaling.kind === "spell";
    const isShieldBase = gemScaling.kind === "shieldAttack" && defences.hasShield;
    const usesWeapon = !isSpellBase && !isShieldBase;
    const shieldBonus = isShieldBase ? (defences.shieldArmour || 0) * (gemScaling.flatPerArmour || 0.5) : 0;
    const addedEff = usesWeapon ? gemScaling.effectiveness : isSpellBase ? gemScaling.addedEff : 1;
    const flatMin = isSpellBase ? o.flatSpellMin : o.flatAttackMin;
    const flatMax = isSpellBase ? o.flatSpellMax : o.flatAttackMax;
    const rawSplit = prof.baseSplit || prof.split;
    const blackflame=mech.blackflame && t.isSpell && curve?.skillTypes?.includes("Fire");
    const plan = blackflame ? conversionPlan(prof.skillConversions||[],[...prof.conversions||[],{from:"fire",to:"chaos",pct:100}]) :
      prof.conversionPlan || conversionPlan(prof.skillConversions || [], prof.conversions || []);
    const lifeAdded = o.lifeCostAsPhys && t.isAttack && loopData ? Math.floor(o.lifeCostAsPhys/100 *
      loopData.playability.upfrontLifeCost(prof,effectiveGemLevel,agg.utility,defences,
        {BE:BuildEval,gemCurves:loopData.gemCurves})) : 0;
    const penetrate=usesWeapon && t.isAttack && mech.penetrate && weapon.isRealWeapon && !curve?.skillTypes?.includes("NonWeaponAttack") ?
      (mech.handAccuracy?.[options._hand || "main"]?.flat||0)*.25 : 0;
    // CalcActiveSkill adds the level roll to class unarmed damage.
    const palm=hollow && palmDamage[Math.max(1,Math.min(40,effectiveGemLevel))-1];
    const unarmedMax=build.cls==="Warrior"?8:/^(Duelist|Mercenary|Druid)$/.test(build.cls)?6:5;
    const baseMin = usesWeapon
      ? ((palm?2+palm[0]:weapon.damage.physical.min) + flatMin.physical + penetrate + lifeAdded) * addedEff
      : gemScaling.baseMin + shieldBonus * 0.85;
    const baseMax = usesWeapon
      ? ((palm?unarmedMax+palm[1]:weapon.damage.physical.max) + flatMax.physical + penetrate + lifeAdded) * addedEff
      : gemScaling.baseMax + shieldBonus * 1.15;
    let typedMin = isFast ? _FS.typedMin : {};
    let typedMax = isFast ? _FS.typedMax : {};
    let totalMin = 0, totalMax = 0;
    const useBuff = usesWeapon && t.isAttack && !t.isHerald && buffFx;
    for (const dt of DAMAGE_TYPES) {
      const part = t.isAttack ? Number(dt === "physical") : (rawSplit[dt] || 0) / 100;
      const range = usesWeapon && dt !== "physical" ? weapon.damage[dt] : null;
      const useFlat = !usesWeapon || dt !== "physical";
      typedMin[dt] = (gemScaling.ranges ? gemScaling.ranges[dt]?.[0] || 0 : baseMin * part) + addedEff * ((range?.min || 0) +
        (useFlat ? flatMin[dt] : 0) + (useBuff ? buffFx.flatAttackMin[dt] || 0 : 0));
      typedMax[dt] = (gemScaling.ranges ? gemScaling.ranges[dt]?.[1] || 0 : baseMax * part) + addedEff * ((range?.max || 0) +
        (useFlat ? flatMax[dt] : 0) + (useBuff ? buffFx.flatAttackMax[dt] || 0 : 0));
      if (dt==="lightning" && mech.intLightning && usesWeapon && t.isAttack) {
        const added=addedEff*Math.floor(defences.totalInt/20);
        typedMin[dt]+=added;
        typedMax[dt]+=10*added;
      }
      totalMin += typedMin[dt];
      totalMax += typedMax[dt];
    }
    const damageFlow = isFast || options._swapScore ? null : {
      base: flowTypes(dt => (typedMin[dt] + typedMax[dt]) / 2),
      manual: prof.overridden,
      estimated: !prof.overridden && prof.estimatedConversion,
      gainSources: [], factors: {}, scaled: {}, mitigated: {},
    };
    const intermediate = damageFlow && {};
    if (prof.overridden) {
      for (const dt of DAMAGE_TYPES) {
        typedMin[dt] = totalMin * prof.split[dt] / 100;
        typedMax[dt] = totalMax * prof.split[dt] / 100;
      }
    } else {
      typedMin = applyConversions(typedMin, plan, intermediate, "min");
      typedMax = applyConversions(typedMax, plan, intermediate, "max");
      totalMin = totalMax = 0;
      for (const dt of DAMAGE_TYPES) {
        totalMin += typedMin[dt];
        totalMax += typedMax[dt];
      }
    }
    if (damageFlow) {
      damageFlow.skillConversion = prof.overridden ? damageFlow.base :
        flowTypes(dt => (intermediate.min[dt] + intermediate.max[dt]) / 2);
      damageFlow.skillArrows = prof.overridden ? [] : conversionArrows(damageFlow.base, plan.skill);
      damageFlow.externalArrows = prof.overridden ? [] : conversionArrows(damageFlow.skillConversion, plan.external);
      damageFlow.externalConversion = flowTypes(dt => (typedMin[dt] + typedMax[dt]) / 2);
    }
    const baseWeights = isFast ? _FS.baseWeights : {};
    const extraFracs = isFast ? _FS.extraFracs : {};
    const rangeSum = totalMin + totalMax || 1;
    // PoB 2 tree 1_0, CalcOffence.lua calcGainedDamage uses post-conversion
    // sources before any gained damage, so extras cannot feed one another.
    const physMin = typedMin.physical, physMax = typedMax.physical;
    const eleMin = typedMin.fire + typedMin.cold + typedMin.lightning;
    const eleMax = typedMax.fire + typedMax.cold + typedMax.lightning;
    // Capture every typed source before the first destination is mutated.
    const typedGains = [];
    for (const effect of o.irEffects) {
      if (effect.stat !== "gain_extra") continue;
      const { from, to, value } = effect;
      const eligible = from === "attack" ? t.isAttack : from === "spell" ? t.isSpell : true;
      const range = (typed, total, ele) => from === "non-chaos" ? total - typed.chaos :
        from === "elemental" ? ele : typed[from] ?? total;
      const min = range(typedMin, totalMin, eleMin), max = range(typedMax, totalMax, eleMax);
      const dest = convertAllExtraToCold ? "cold" : to;
      const forbidden = forbids.find(f=>f.stage==="damage" && f.only !== dest);
      const reason = !eligible ? "ineligible" : forbidden ? "forbidden" : !(min + max) || !value ? "validZero" : "convertedSource";
      effectDecisions?.push(effectDecision(effect, !eligible ? "skipped" : forbidden ? "blocked" : "applied", reason, forbidden?.source));
      if (!gainFields[from] && min + max) {
        typedGains.push({ to, min:min * value, max:max * value });
        damageFlow?.gainSources.push({ from:TYPE_LABELS[from] || "Non-Chaos", to:flowKey(dest), pct:value });
      }
    }
    let extraColdMin = 0, extraColdMax = 0;
    for (let di = 0; di < 5; di++) {
      const dt = DAMAGE_TYPES[di];
      baseWeights[dt] = (typedMin[dt] + typedMax[dt]) / rangeSum;
      let ex = (o.extra[dt] || 0) + (supExtra[dt] || 0);
      if (dt==="chaos") ex+=defences.witch.unholy;
      if (dt==="fire" && t.isSpell && !t.isChannelling) ex+=defences.witch.pactFire;
      if (dt==="cold" || dt==="lightning") ex+=defences.debuffs[dt];
      if (t.isProjectile && dt==="cold") ex+=ranged?.owl?.cold||0;
      if (dt === "cold" && prof.name === "Arctic Cyclone") {
        ex += curve?.levels?.[effectiveGemLevel]?.extraStats?.["active_skill_base_all_damage_%_to_gain_as_cold"] ??
          (16 + Math.min(effectiveGemLevel, 30) * 4 + Math.max(0, Math.min(40, effectiveGemLevel) - 30) * 2);
      }
      if (t.isAttack) {
        ex += o.extraAttack[dt] || 0;
        if (empowered) ex += empowered*(o["empoweredExtra"+dt[0].toUpperCase()+dt.slice(1)] || 0);
        if (buffFx && !t.isHerald) {
          ex += buffFx.extraAttack[dt] || 0;
          if (t.isMelee) ex += buffFx.extraMelee[dt] || 0;
          if (dt === "fire" && infernal) ex += infernal * (buffFx.infernal.gain + buffFx.infernal.quality*.5);
        }
      }
      if (t.isSpell) ex += o.extraSpell[dt] || 0;
      if (dt === "fire" && mech.extraFirePerBlock && defences.blockPct > 0) {
        ex += defences.blockPct * mech.extraFirePerBlock;
      }
      let gainMin = 0, gainMax = 0;
      for (const gain of typedGains) if (gain.to === dt) {
        gainMin += gain.min;
        gainMax += gain.max;
      }
      const addMin = (gainMin + totalMin * ex + physMin * o.extraPhysical[dt] + eleMin * o.extraElemental[dt]) / 100;
      const addMax = (gainMax + totalMax * ex + physMax * o.extraPhysical[dt] + eleMax * o.extraElemental[dt]) / 100;
      extraFracs[dt] = (addMin + addMax) / rangeSum;
      if (damageFlow && addMin + addMax > 0) {
        const to = convertAllExtraToCold ? "cold" : flowKey(dt);
        if (ex) damageFlow.gainSources.push({ from: "All", to, pct: ex });
        if (physMin + physMax && o.extraPhysical[dt]) {
          damageFlow.gainSources.push({ from: "Phys", to, pct: o.extraPhysical[dt] });
        }
        if (eleMin + eleMax && o.extraElemental[dt]) {
          damageFlow.gainSources.push({ from: "Elemental", to, pct: o.extraElemental[dt] });
        }
      }
      if (convertAllExtraToCold) {
        extraColdMin += addMin;
        extraColdMax += addMax;
      } else {
        typedMin[dt] += addMin;
        typedMax[dt] += addMax;
      }
    }

    if (convertAllExtraToCold) {
      typedMin.cold += extraColdMin;
      typedMax.cold += extraColdMax;
      const totalEx = extraFracs.physical + extraFracs.fire + extraFracs.cold + extraFracs.lightning + extraFracs.chaos;
      extraFracs.physical = 0;
      extraFracs.fire = 0;
      extraFracs.cold = totalEx;
      extraFracs.lightning = 0;
      extraFracs.chaos = 0;
    }

    if (damageFlow) {
      damageFlow.extraAs = flowTypes(dt => (typedMin[dt] + typedMax[dt]) / 2);
      damageFlow.gained = flowTypes(dt => extraFracs[dt] * rangeSum / 2);
      damageFlow.restrictions = forbids.map(f=>f.source + " · " + f.reason);
      damageFlow.decisions = effectDecisions;
      damageFlow.linkIssues = linkIssues;
    }
    if (dealOnlyPhysical) {
      baseWeights.fire = baseWeights.cold = baseWeights.lightning = baseWeights.chaos = 0;
      extraFracs.fire = extraFracs.cold = extraFracs.lightning = extraFracs.chaos = 0;
    }
    if (mech.avatarOfFire) {
      baseWeights.physical = baseWeights.cold = baseWeights.lightning = baseWeights.chaos = 0;
      extraFracs.physical = extraFracs.cold = extraFracs.lightning = extraFracs.chaos = 0;
    }

    // Also include gear/tree `more` multipliers + Playstyle PoE 2 mechanics (Rage, Ancestral Boost, Custom More)
    const w=defences.witch;
    const witchMore=t.isSpell ? (1+.03*(w.stacks||0))*(w.sacrifice?1.3:1)*
      (w.price && !curve?.skillTypes?.includes("SkillConsumesPowerChargesOnUse")?1.4:1):1;
    let commonMoreMult = witchMore*(t.isAttack ? 1 + o.bannerAttackMore / 100 : 1) * (options._triggerMore ?? 1) * (supData.supMoreAllMult || 1) * supChargeMoreMult * supCondMoreMult * gatedMoreMult;
    const target = attackTarget(build, ps, options);
    if (t.isAttack && prof.supportEffects?.length) {
      const far=prof.supportEffects.find(s=>s.effects?.farAttack)?.effects.farAttack;
      if (far) commonMoreMult*=1+Math.round(far*Math.min(1,Math.max(0,target.distance-35)/35))/100;
    }
    const wildsurge=mech.wildsurge && t.isSpell && curve?.skillTypes?.some(type=>type==="Storm" || type==="Plant");
    if (wildsurge) commonMoreMult*=1.5;
    commonMoreMult*=ranged?.damageMore ?? 1;
    if (mech.noMercy && mech.witchbane)
      commonMoreMult*=1+.004*Math.max(0,Math.min(100,options.scenario?.missingConcentrationPct||0));
    if (mech.siegeAura && (options.scenario?.enemyImmobilised || ps.states?.enemyFrozen ||
        ps.states?.enemyPinned || ps.states?.enemyStunned || ps.states?.enemyElectrocuted)) commonMoreMult*=1.25;
    if (mech.leaveNoTrace && options.scenario?.detonatedSkills?.includes(prof.name)) commonMoreMult*=1.2;
    if (prof.name==="Vivid Stampede") commonMoreMult*=ranged?.stampede?.damageMore ?? 1;
    if (t.isProjectile && t.isHit && mech.ramp) {
      const {near,far,start,end}=mech.ramp;
      commonMoreMult*=1+Math.round(near+(far-near)*Math.max(0,Math.min(1,(target.distance-start)/(end-start))))/100;
    }
    if (empowered && o.empoweredMore) commonMoreMult *= 1+empowered*(o.empoweredMore-1);
    if (ammunition) for (const link of legalLinks || []) {
      const seconds=link.name==="Rapid Clip"?4:link.name==="Fresh Clip"?8:0;
      if (!seconds) continue;
      const bolts=build.pobConfig?.["multiplierBoltsReloadedPer"+seconds+"Seconds"] ??
        Math.floor(ammunition.bolts*ammunition.reloadsPerSecond*seconds);
      commonMoreMult *= 1 + bolts*(seconds===4?2:1)/100;
    }
    if (options._hand) commonMoreMult *= 1 + (curve?.constantStats?.["active_skill_damage_+%_final_while_dual_wielding"] || 0)/100;
    const typeMoreMult = isFast ? _FS.typeMoreMult : {};
    if (secondRolling) commonMoreMult *= 1 + .5 * stateUptime(st.enemyStunned);
    const smt = supData.supMoreTypeMult;
    typeMoreMult.physical = (smt ? smt.physical : 1) * (supCondTypeMoreMult ? supCondTypeMoreMult.physical : 1);
    typeMoreMult.fire = (smt ? smt.fire : 1) * (supCondTypeMoreMult ? supCondTypeMoreMult.fire : 1);
    typeMoreMult.cold = (smt ? smt.cold : 1) * (supCondTypeMoreMult ? supCondTypeMoreMult.cold : 1);
    typeMoreMult.lightning = (smt ? smt.lightning : 1) * (supCondTypeMoreMult ? supCondTypeMoreMult.lightning : 1);
    typeMoreMult.chaos = (smt ? smt.chaos : 1) * (supCondTypeMoreMult ? supCondTypeMoreMult.chaos : 1);
    if (agg.buildContext?.monk?.unbound) {
      typeMoreMult.fire*=1.5;
      typeMoreMult.cold*=1.5;
      typeMoreMult.lightning*=1.5;
    }
    if (agg.buildContext?.monk?.archon) {
      typeMoreMult.physical*=1.2;
      typeMoreMult.chaos*=1.2;
    }
    let morePoisonMagMult = supMorePoisonMag;
    let moreBleedMagMult = supMoreBleedMag;
    let moreIgniteMagMult = supMoreIgniteMag;
    let moreShockMagMult = supMoreShockMag;
    let moreChillMagMult = supMoreChillMag;
    let moreAilmentMagMult = 1;
    let moreDamagingAilmentMagMult = 1;
    let moreNonDamagingAilmentMagMult = 1;
    let morePoisonDurMult = 1;
    let moreBleedDurMult = 1;
    let moreIgniteDurMult = 1;
    let moreAilmentDurMult = 1;
    let moreFreezeBuildupMult = mech.immobilise ? 1.4 : 1;
    let moreElectrocuteBuildupMult = mech.immobilise ? 1.4 : 1;
    let moreStunBuildupMult = mech.immobilise ? 1.4 : 1;
    if (supData.ruthless && sc.skillUse>0 && sc.skillUse%supData.ruthless.ruthlessEvery===0)
      moreStunBuildupMult*=1+supData.ruthless.ruthlessStunMore/100;
    let morePinBuildupMult = mech.immobilise ? 1.4 : 1;
    let moreArmourBreakMult = 1;
    let moreFlammabilityMult = 1;
    let moreShockChanceMult = supMoreShockChance;
    let morePoisonChanceMult = 1;
    let moreBleedChanceMult = 1;
    let seenMorePoisonMag = false;
    let seenMoreBleedMag = false;
    let seenMoreIgniteMag = false;
    for (let mi = 0; mi < o.more.length; mi++) {
      const m = o.more[mi];
      const f = Math.max(0.05, 1 + m.value / 100);
      if (m.scope === "all") commonMoreMult *= f;
      else if (m.scope === "attack" && t.isAttack) commonMoreMult *= f;
      else if (m.scope === "spell" && t.isSpell) commonMoreMult *= f;
      else if (m.scope === "melee" && t.isMelee) commonMoreMult *= f;
      else if (m.scope === "projectile" && t.isProjectile) commonMoreMult *= f;
      else if (m.scope === "area" && t.isAoE) commonMoreMult *= f;
      else if (m.scope === "minion" && t.isMinion) commonMoreMult *= f;
      else if (m.scope === "elemental") {
        typeMoreMult.fire *= f;
        typeMoreMult.cold *= f;
        typeMoreMult.lightning *= f;
      } else if (m.scope in typeMoreMult) {
        typeMoreMult[m.scope] *= f;
      } else if (m.scope === "poison_mag") {
        morePoisonMagMult *= f;
        seenMorePoisonMag = true;
      } else if (m.scope === "bleed_mag") {
        moreBleedMagMult *= f;
        seenMoreBleedMag = true;
      } else if (m.scope === "ignite_mag") {
        moreIgniteMagMult *= f;
        seenMoreIgniteMag = true;
      } else if (m.scope === "shock_mag") moreShockMagMult *= f;
      else if (m.scope === "chill_mag") moreChillMagMult *= f;
      else if (m.scope === "ailment_mag") moreAilmentMagMult *= f;
      else if (m.scope === "damaging_ailment_mag") moreDamagingAilmentMagMult *= f;
      else if (m.scope === "non_damaging_ailment_mag") moreNonDamagingAilmentMagMult *= f;
      else if (m.scope === "poison_dur") morePoisonDurMult *= f;
      else if (m.scope === "bleed_dur") moreBleedDurMult *= f;
      else if (m.scope === "ignite_dur") moreIgniteDurMult *= f;
      else if (m.scope === "ailment_dur") moreAilmentDurMult *= f;
      else if (m.scope === "freeze_buildup") moreFreezeBuildupMult *= f;
      else if (m.scope === "electrocute_buildup") moreElectrocuteBuildupMult *= f;
      else if (m.scope === "stun_buildup") moreStunBuildupMult *= f;
      else if (m.scope === "pin_buildup") morePinBuildupMult *= f;
      else if (m.scope === "armour_break") moreArmourBreakMult *= f;
      else if (m.scope === "flammability_mag") moreFlammabilityMult *= f;
      else if (m.scope === "shock_chance") moreShockChanceMult *= f;
      else if (m.scope === "poison_chance") morePoisonChanceMult *= f;
      else if (m.scope === "bleed_chance") moreBleedChanceMult *= f;
    }
    if (!seenMorePoisonMag && o.morePoisonMag) morePoisonMagMult *= Math.max(0.05, 1 + o.morePoisonMag / 100);
    if (!seenMoreBleedMag && o.moreBleedMag) moreBleedMagMult *= Math.max(0.05, 1 + o.moreBleedMag / 100);
    if (!seenMoreIgniteMag && o.moreIgniteMag) moreIgniteMagMult *= Math.max(0.05, 1 + o.moreIgniteMag / 100);

    let rageRamp = null;
    if (!options._rageIgniteOnly && (t.isAttack || o.firePerRage) && options.usePlaystyle !== false && (st.rage || ps.rageMode !== "auto" || agg.utility?.maxRage ||
        options.pinnedStates?.rage != null || options.scenario?.states?.rage != null ||
        options.scenario?.pinnedStates?.rage != null || build.pinnedStates?.rage != null ||
        mech.rageOnHit || mech.rageOnIgnite || mech.rageOnTotemSummon || mech.rageOnKill || mech.rageRegenFlat || mech.rageRegenPct ||
        supRageSpenders.length || build.skills?.some(hasRageSkill))) {
      // One cache per rotation or per fast weapon-set baseline. A batch
      // mutates its aggregate in place, so include speed and cap inputs.
      // Ignite depends on the entire hit calculation, including the candidate.
      const cache = mech.rageOnIgnite ? null : options._rageCache;
      const spender = supRageSpenders.length > 0 && ps.rotation.length === 1 && ps.rotation[0].skillIdx === resolvedSkillIdx;
      const key = cache && JSON.stringify([options.set, spender ? resolvedSkillIdx : -1,
        o.skillSpeed, o.attackSpeed, o.castSpeed, o.crossbowSpeed, o.gemLevels, rageEffectIds(cache,o.irEffects), agg.utility.cooldownRecovery,
        rageEffectIds(cache,o.gatedMods), agg.utility?.maxRage, mech.rageOnHitByScope, mech.rageWhenHit,
        mech.rageRegenFlat, mech.rageRegenPct, mech.noRageEffect]);
      rageRamp = cache?.get(key);
      if (!rageRamp) {
        const rateOf = idx => {
          if (options.generatorAps > 0 || idx === resolvedSkillIdx) return options.generatorAps || estHitsPerSec;
          const aps = evaluateSkill(build, options._rageProfiles?.get(idx) || idx, {
            skillIdx:idx, set: options.set, agg, defences, playstyle, gemLevel: options.gemLevel,
            _buffEffects: buffFx, _equippedWeapon: weapon, _rageRateOnly: true,
          });
          // Model a single spender alternating with one generator hit per attack.
          return spender ? Math.min(aps, estHitsPerSec) : aps;
        };
        rageRamp = computeRageRamp(build, agg, ps, {
          ...options, defences, _equippedWeapon: weapon, _buffEffects: buffFx,
          generatorAps: options.generatorAps || estHitsPerSec, rateOf, alternateGenerator: spender,
        });
        if (cache) cache.set(key, rageRamp);
      }
    }
    let rageMorePct = 0;
    let rageforgedSustain = null;
    let drainedRageOverride = null;
    if (!options._rageIgniteOnly && supRageSpenders && supRageSpenders.length > 0) {
      for (const rfSup of supRageSpenders) {
        const sus = evaluateRageforgedSustain(build, prof, rfSup, agg, ps, estHitsPerSec, {
          ...options, ramp: rageRamp,
          _equippedWeapon: weapon,
        });
        rageforgedSustain = sus;
        if (sus.effectiveMoreDmg > 0) {
          commonMoreMult *= 1 + sus.effectiveMoreDmg / 100;
        }
        if (sus.drainedRageCap != null) {
          drainedRageOverride =
            drainedRageOverride == null
              ? sus.drainedRageCap
              : Math.min(drainedRageOverride, sus.drainedRageCap);
        }
        if (sus.poolDrainMult < 1) {
          commonMoreMult *= sus.poolDrainMult;
        }
      }
    }
    let ancestralMorePct = 0;
    let customMorePct = 0;
    const comboBlocked=effectiveCombo<comboRequired;
    let comboMorePct = finisher && !comboBlocked ? finisher.finisherMore : 0;
    if (comboMorePct) commonMoreMult*=1+comboMorePct/100;
    let overlapHits = 1;
    if (effectiveCombo > 0 && supMorePerCombo > 0) {
      comboMorePct = options._fast
        ? effectiveCombo * supMorePerCombo
        : +(effectiveCombo * supMorePerCombo).toFixed(2);
      commonMoreMult *= Math.max(0.05, 1 + comboMorePct / 100);
    }
    if (rageRamp && !mech.noRageEffect && t.isAttack) {
      // PoE 2 Rage: 1% more Attack Damage per Rage (multiplied by Berserk Rage Effect when active, unless No Rage Effect)
      if (drainedRageOverride != null) rageRamp = { ...rageRamp, avgRage: Math.min(rageRamp.avgRage, drainedRageOverride) };
      rageMorePct = rageRamp.avgRage * (1 + (buffFx?.rageEffectPct || 0) / 100) * (1 - (o.lessRageEffect || 0)/100);
      commonMoreMult *= Math.max(0.05, 1 + rageMorePct / 100);
    }
    if (rageRamp && !mech.noRageEffect && o.firePerRage) typeInc.fire += o.firePerRage * Math.floor(rageRamp.avgRage);
    if (playstyle) {
      // Active Buff & Warcry Uptime More Multipliers (Lunar Blessing Moonbeams, Ferocious Roar, Seismic/Ancestral Cry, Charged Staff)
      if (buffFx && t.isAttack && !t.isHerald) {
        if (buffFx.moreAttackPct > 0) commonMoreMult *= 1 + buffFx.moreAttackPct / 100;
        if (t.isMelee && buffFx.moreMeleeAttackPct > 0) commonMoreMult *= 1 + buffFx.moreMeleeAttackPct / 100;
        if (t.isMelee && t.isWerewolf && buffFx.moreWerewolfMeleePct > 0) {
          commonMoreMult *= 1 + buffFx.moreWerewolfMeleePct / 100;
        }
        if (t.isSlam && buffFx.moreSlamPct > 0) commonMoreMult *= 1 + buffFx.moreSlamPct / 100;
        if ((t.isSlam || t.isStrike) && buffFx.moreStrikeSlamPct > 0) {
          commonMoreMult *= 1 + buffFx.moreStrikeSlamPct / 100;
        }
      }
      // The manual legacy boost is separate from the Titan self-use counter.
      if (psMech.ancestralBoostUptime > 0 && t.isAttack)
        ancestralMorePct = 20 * psMech.ancestralBoostUptime / 100;
      else if (slam) {
        const fist = prof.supportEffects?.find(s=>s.effects?.ancestralInterval)?.effects;
        const everySecond = mech.ancestralAutoHalf ? (sc.slamUse > 0 ? Number(sc.slamUse%2===0) : .5) : 0;
        const interval = fist && estHitsPerSec ? 1/(estHitsPerSec*fist.ancestralInterval) : 0;
        ancestralMorePct = 30 * (fist?.doubleBoost ? 2 : 1) * Math.min(1,everySecond + interval);
      }
      if (ancestralMorePct) commonMoreMult *= 1 + ancestralMorePct/100;
      if (psMech.customMorePct) {
        customMorePct = psMech.customMorePct;
        commonMoreMult *= Math.max(0.05, 1 + customMorePct / 100);
      }
      overlapHits = Math.max(1, Math.min(12, Number(psMech.overlapHits) || 1));
    }

    // Combine per-type share * (1 + inc/100) * typeMoreMult
    let totalBaseWeight = 0;
    let totalRawSlice = 0;
    let hitBeforeCommonMore = 0;
    let weightedIncNumer = 0;
    let typeMoreWeighted = 0;
    const effectiveShares = isFast ? _FS.effectiveShares : {};

    for (let di = 0; di < 5; di++) {
      const dt = DAMAGE_TYPES[di];
      const slice = baseWeights[dt] + extraFracs[dt];
      totalBaseWeight += baseWeights[dt];
      totalRawSlice += slice;
      const tMore = typeMoreMult[dt];
      const incForSlice = commonInc + typeInc[dt];
      weightedIncNumer += slice * incForSlice;
      typeMoreWeighted += slice * tMore;
      hitBeforeCommonMore += slice * Math.max(0.1, 1 + incForSlice / 100) * tMore;
    }

    const effectiveIncreased =
      totalRawSlice > 0
        ? isFast
          ? weightedIncNumer / totalRawSlice
          : +(weightedIncNumer / totalRawSlice).toFixed(2)
        : 0;
    for (let di = 0; di < 5; di++) {
      const dt = DAMAGE_TYPES[di];
      const sh = totalRawSlice > 0 ? ((baseWeights[dt] + extraFracs[dt]) / totalRawSlice) * 100 : 0;
      effectiveShares[dt] = isFast ? sh : +sh.toFixed(1);
    }

    // Extra factor relative to 1.0 base skill (accounts for Brutality zeroing non-phys too)
    const extraFactor = totalRawSlice;
    const avgTypeMore = totalRawSlice > 0 ? typeMoreWeighted / totalRawSlice : 1;
    const moreAndExtraFactor = options._fast
      ? extraFactor * commonMoreMult * avgTypeMore
      : +(extraFactor * commonMoreMult * avgTypeMore).toFixed(4);

    // 4 & 5. Crit Factor (grounded in equipped weapon base crit for Attacks, or skill gem base crit for Spells)
    const _su = options._stUp || null;
    const blindUp = _su ? _su.enemyBlinded : playstyle ? stateUptime(st.enemyBlinded) : 0;
    const blindEffMult = Math.max(0, 1 + ((o.incBlindEffect || 0) + supIncBlindEffect) / 100);
    const blindReduction = Math.min(0.9, 0.2 * blindEffMult) * blindUp;
    const dazeUp = _su ? _su.enemyDazed : playstyle ? stateUptime(st.enemyDazed) : 0;
    const effStunBuildupRaw =
      (1 + ((o.stunBuildup || 0) + supStunBuildup + empowered*o.empoweredStunBuildup) / 100) *
      (1 + 0.5 * (1 + (o.incDazeMag || 0) / 100) * dazeUp);
    const effStunBuildupMult = options._fast ? effStunBuildupRaw : +effStunBuildupRaw.toFixed(3);

    let modelBaseCrit =
      gemScaling.kind === "spell" || gemScaling.kind === "shieldAttack"
        ? gemScaling.baseCrit / 100
        : concoction || weapon.isRealWeapon || weapon.kind==="unarmed"
          ? weapon.critChance / 100
          : BASE_CRIT_CHANCE;

    if (t.isSpell && mech.sunderFlesh) modelBaseCrit=.15;
    let applicableCritChance = o.critChance + supCritChanceInc + gatedCritChance;
    let applicableCritDamage = o.critDamage + supCritDmgInc + gatedCritDamage;
    supCritChanceMore*=1+supBlindCondCritChance*blindUp/100;
    supCritDmgMore*=1+supBlindCondCritDmg*blindUp/100;
    if (t.isSpell) {
      applicableCritChance += o.spellCritChance + (mech.lifeCrit && !t.isChannelling?Math.floor(defences.totalLife/100):0);
      applicableCritDamage += o.spellCritDamage;
    }
    if (t.isAttack) {
      applicableCritChance += o.attackCritChance;
      applicableCritDamage += o.attackCritDamage + (isCrossbowWeapon ? o.crossbowCritDmg || 0 : 0);
    }
    if (t.isMelee) applicableCritChance += o.meleeCritChance;
    applicableCritChance += agg.buildContext?.charges?.infusion?.crit || 0;

    let critFactor = 1;
    let effCritChance = 0;
    let effCritBonus = 0;
    if (!cannotCrit && t.isHit) {
      effCritChance = Math.min(
        1,
        Math.max(0, modelBaseCrit * (1 + applicableCritChance / 100) * supCritChanceMore),
      );
      effCritBonus = Math.max(
        0,
        BASE_CRIT_BONUS * (1 + applicableCritDamage / 100) * supCritDmgMore + defences.debuffs.crit/100,
      );
      if (mech.fixedCritBonus!=null) effCritBonus=mech.fixedCritBonus;
      if (mech.inevitableCrit && !mech.noCritReroll && effCritChance>0) {
        // CalcOffence 4073: only rerolls zero and one retain any bonus.
        effCritBonus*=Math.round(100*effCritChance*(1+.5*(1-effCritChance)))/100;
        effCritChance=1;
      }
      // The fast and full paths must round at the same stage, including
      // fixed critical damage bonuses with fractional crit chance.
      critFactor = +(1 + effCritChance * effCritBonus).toFixed(4);
    }

    // 6. Penetration, Exposure, Enemy Resists, Accuracy/Hit Chance & Enemy Debuffs
    // In PoE 2: Exposure can push resistance negative; Penetration cannot push below 0%.
    const isMapping = playstyle && ps.target === "mapping";
    // Preserve Atlas's relative planner scale for builds without a PoB enemy
    // selection. Explicit standard bosses use CalcOffence effective damage.
    const absolute = options.enemyMitigation != null ? options.enemyMitigation === "absolute" :
      !isMapping && build.pobConfig?.enemyIsBoss === "Boss";

    const targetEleRes = isMapping ? 0.15 : BASE_BOSS_ELE_RES;
    const targetChaosRes = isMapping ? 0.05 : absolute ? 0 : BASE_BOSS_CHAOS_RES;

    const penByType = isFast ? _FS.penByType : {};
    penByType.physical = o.penPhysical + supPen.physical;
    penByType.fire = o.penFire + o.penElemental + supPen.fire;
    penByType.cold = o.penCold + o.penElemental + supPen.cold;
    penByType.lightning = o.penLightning + o.penElemental + supPen.lightning;
    penByType.chaos = o.penChaos + supPen.chaos;
    const expUp = _su ? _su.enemyExposed : playstyle ? stateUptime(st.enemyExposed) : 0;
    const expByType = enemyExposure(isFast ? _FS.expByType : {},o,mech,defences.debuffs,st,expUp);

    const resistance = type => {
      if (type==="lightning" && agg.buildContext?.squire?.lightning!=null) return agg.buildContext.squire.lightning/100;
      const configured = options.enemyResist?.[type] ?? (target.matchesImport ? build.pobConfig?.[enemyResistKeys[type]] : undefined);
      return Number.isFinite(configured) ? configured/100 : type === "chaos" ? targetChaosRes : targetEleRes;
    };
    const resMultByType = isFast ? _FS.resMultByType : {};
    const actualAfterPenByType = isFast ? _FS.actualAfterPenByType : {};
    let penFactor = 1;
    if (totalRawSlice > 0 && t.isHit) {
      let weightedPen = 0;
      for (let di = 0; di < 5; di++) {
        const dt = DAMAGE_TYPES[di];
        const baseRes =
          dt === "physical" ? 0 : resistance(dt);
        const isDoryani = dt === "lightning" && agg.buildContext?.squire?.lightning != null;
        const afterExp = isDoryani ? baseRes : baseRes - expByType[dt] / 100;
        const afterPen =
          afterExp > 0 ? Math.max(0, afterExp - penByType[dt] / 100) : afterExp;
        actualAfterPenByType[dt] = afterPen;
        // Relative to baseline boss res for clean mapping vs boss DPS improvement
        const refRes = dt === "physical" ? 0 : dt === "chaos" ? BASE_BOSS_CHAOS_RES : BASE_BOSS_ELE_RES;
        const mult = (1 - afterPen) / (absolute ? 1 : 1 - refRes);
        resMultByType[dt] = mult;
        const share = (baseWeights[dt] + extraFracs[dt]) / totalRawSlice;
        if (share > 0) weightedPen += share * mult;
      }
      penFactor = isFast ? weightedPen : +weightedPen.toFixed(4);
    } else {
      resMultByType.physical = resMultByType.fire = resMultByType.cold = resMultByType.lightning = resMultByType.chaos = 1;
      actualAfterPenByType.physical = 0;
      for (const type in enemyResistKeys) actualAfterPenByType[type] = resistance(type);
    }

    // PoE 2 1.0 Accuracy vs Target Evasion (Spells & Cannot-be-Evaded always 100%)
    // Blind lowers enemy Evasion by 20% * (1 + incBlindEffect/100) * uptime, raising Hit Chance!
    const { enemyLevel } = target;
    let accuracy = null;
    let targetEvasion = null;
    let hitChancePct = 100;
    if (t.isAttack && t.isHit) {
      const u = agg.utility;
      const base = 6 * (defences.totalDex * (u.doubledAttributes?2:1) + defences.level - 1) + u.accuracyFlat;
      const more = u.accuracyMore * (mech.doubleAccuracy ? 2 : 1) *
        (supData.heightenedAccuracy ? 1.5 : 1) * (supData.overreach && target.distance <= 20 ? 0.2 : 1);
      const evasionMod = 1 + ((mech.enemyEvasionPct || 0) + (options.enemyEvasionPct || 0)) / 100;
      targetEvasion = Math.max(0, Math.round(target.evasion * evasionMod * (1 - blindReduction)));
      // CalcOffence floors once before range falloff and again afterwards.
      const penalty = Math.floor(90 * (1 + u.accuracyPenalty / 100));
      const falloff = 1 - Math.min(70, Math.max(0, target.distance - 20)) / 70 * penalty / 100;
      const handAccuracy = hand => {
        const rating = Math.floor((base + (hand?.flat || 0)) *
          (1 + (u.accuracyPct + gatedAccuracy + (buffFx?.accuracyPct || 0) + (hand?.inc || 0)) / 100) * (more * (hand?.more ?? 1)));
        return Math.max(0, Math.floor(rating * (mech.noAccuracyPenalty || hand?.noPenalty ? 1 : falloff)));
      };
      const hit = (rating, hand) => curve?.alwaysHits || mech.cannotEvade || agg.buildContext?.parry?.active || options.cannotBeEvaded || hand?.alwaysHits
        ? 100 : chanceToHit(rating, targetEvasion);
      const hands = mech.handAccuracy;
      const hand = hands?.[options._hand || "main"];
      accuracy = handAccuracy(hand);
      hitChancePct = hit(accuracy, hand);
    }
    const excessHit=mech.uncappedHit && accuracy!=null ?
      Math.max(0,Math.round(125*accuracy/(accuracy+.3*targetEvasion||1))-100) : 0;
    const flatCrit=(mech.excessCrit ? .25*excessHit : 0)+(o.baseCritFlat||0);
    // CalcOffence adds the enemy's SelfCritChance after scaling our base.
    const enemyCrit=(ranged?.critWeakness||0)/100;
    if ((flatCrit || enemyCrit) && !cannotCrit && t.isHit) {
      modelBaseCrit+=flatCrit/100;
      effCritChance=Math.min(1,Math.max(0,modelBaseCrit*(1+applicableCritChance/100)*supCritChanceMore+enemyCrit));
      critFactor=1+effCritChance*effCritBonus;
    }
    const hitChance = hitChancePct / 100;
    if (absolute && t.isAttack) {
      effCritChance *= hitChance;
      critFactor = 1 + effCritChance * effCritBonus;
    }

    // PoE 2 1.0 Enemy damage-taken debuffs (additive across Shock, Fully Broken Armour, Withered)
    // Shock Magnitude (Non-Damaging Ailment Magnitude): base 20% * (1 + inc/100) * more, capped at 100%
    const shockUp = Math.max(_su ? _su.enemyShocked : playstyle ? stateUptime(st.enemyShocked) : 0,
      mech.shockOnElectrocute ? stateUptime(st.enemyElectrocuted) : 0);
    const shockMagInc =
      (o.shockMag || 0) + (gemScaling.strikeStats?.["shock_effect_+%"] || 0) +
      (o.nonDamagingAilmentMag || 0) +
      (o.ailmentMag || 0) +
      supIncShockMagEff;
    const shockMagMult = Math.max(
      0,
      (1 + shockMagInc / 100) *
        moreShockMagMult * (prof.name==="Vivid Stampede" ? ranged?.stampede?.shockMore ?? 1 : 1) *
        moreNonDamagingAilmentMagMult *
        moreAilmentMagMult,
    );
    const shockStacks=shockCount(mech,sc,build.pobConfig);
    const shockEffectBasePct=shockMagnitude(shockMagMult,build.pobConfig);
    const effShock = shockUp > 0 ? Math.floor(shockEffectBasePct+1e-9)*shockStacks/100*shockUp : 0;
    const shockTakenPct = effShock * 100;
    const shockMult = 1 + effShock;
    const enemyArmour = Math.max(0,(options.enemyArmour ?? MONSTER_ARMOUR_TABLE[enemyLevel - 1])-defences.debuffs.armour);
    const breakAmount = Math.max(0, sc.armourBreakAmount ?? build.pobConfig?.multiplierArmourBreak ?? 0);
    const armourBrokenUp = breakAmount ? 0 : _su ? _su.enemyArmourBroken : playstyle ? stateUptime(st.enemyArmourBroken) : 0;
    const effBrokenArmour =
      armourBrokenUp > 0
        ? BROKEN_ARMOUR_TAKEN * (1 + ((o.incBrokenArmourEffect || 0) + supIncBrokenArmourEffect) / 100) * armourBrokenUp
        : 0;
    const brokenArmourTakenPct = effBrokenArmour * 100;
    const brokenAppliesTo = isFast ? _FS.brokenAppliesTo : {};
    brokenAppliesTo.physical = true;
    brokenAppliesTo.fire = !!(mech.brokenArmourAppliesFire || mech.brokenArmourAppliesAll || supBrokenArmourApplies.fire);
    brokenAppliesTo.cold = !!(mech.brokenArmourAppliesCold || mech.brokenArmourAppliesAll || supBrokenArmourApplies.cold);
    brokenAppliesTo.lightning = !!(mech.brokenArmourAppliesLightning || mech.brokenArmourAppliesAll || supBrokenArmourApplies.lightning);
    brokenAppliesTo.chaos = !!mech.brokenArmourAppliesAll;
    const witherStacks = playstyle ? Math.max(0, Math.min(10,
      Number(ps.pinnedStates?.witherStacks ?? build.pobConfig?.multiplierWitheredStackCount ?? st.witherStacks) || 0)) : 0;
    const elecUp = _su ? _su.enemyElectrocuted : playstyle ? stateUptime(st.enemyElectrocuted) : 0;
    const effElectrocuteTaken = elecUp > 0 && (mech.electrocuteTakenPct || 0) > 0 ? ((mech.electrocuteTakenPct || 0) / 100) * elecUp : 0;
    const markUp = _su ? _su.enemyMarked : playstyle ? stateUptime(st.enemyMarked) : 0;
    const markEffMult = Math.max(0, 1 + ((o.markEffect || 0) + supMarkEffect) / 100);
    const effMarkTaken = markUp > 0 && (mech.markTakenPct || 0) > 0 ? ((mech.markTakenPct || 0) / 100) * markEffMult * markUp : 0;
    const pinUp = _su ? _su.enemyPinned : playstyle ? stateUptime(st.enemyPinned) : 0;
    const effPinPhysTaken = pinUp > 0 && supPinPhysTaken > 0 ? (supPinPhysTaken / 100) * pinUp : 0;

    // 7. Scale each converted range independently before mitigation.
    const weaponSource = isFast ? "" : isSpellBase
      ? `Spell · Lvl ${effectiveGemLevel}${bonusGemLevels ? ` (${baseGemLevel}+${bonusGemLevels})` : ""}`
      : isShieldBase ? `Shield (${defences.shieldArmour} Armour) · Lvl ${effectiveGemLevel}` : weapon.label;

    const wrongFormWeapon = weapon.isRealWeapon && t.isShapeshift && !isWeaponCompatibleWithSkill(weapon.kind,getSkillRequiredWeapons(prof.name,prof.desc,build));
    const invalidHand=wrongFormWeapon || (punch ? weapon.kind!=="unarmed" :
      weapon.kind==="unarmed" && !hollow && !isWeaponCompatibleWithSkill("unarmed",getSkillRequiredWeapons(prof.name,prof.desc,build)));
    const hitsPerSecRaw = invalidHand || comboBlocked || prof.name === "Summon Squire" ? 0 : estHitsPerSec*comboCadence;
    if (totem) {
      totem.speed=hitsPerSecRaw;
      overlapHits=totem.active;
    }
    if (grenade) {
      grenade.cadence=hitsPerSecRaw;
      overlapHits=1;
    }
    const seals=t.isSpell && curve?.castTime && prof.supports.includes("Unleash") ?
      {maximum:2,cooldown:curve.castTime*2,repeatDamage:.5} : null;
    if (seals) {
      seals.repeatsPerSecond=1/seals.cooldown;
      seals.more=Math.round(10000*seals.repeatsPerSecond/(speedFactor/curve.castTime*1.1)*seals.repeatDamage)/10000;
    }
    // Aftershocks are extra hit events. Surpassing chance may exceed
    // 100%. Mountain Splitter has its own non-fissure use counter.
    const eligible = t.isSlam && t.isHit && !t.isWarcry && !t.isPersistent && !sc.isAftershock &&
      (!curve || curve.skillTypes?.includes("Hit"));
    const fissure = curve?.skillTypes?.includes("CreatesFissure") || sc.createsFissures;
    if (eligible) {
      aftershockChance += qualityStat("slam_aftershock_chance_%");
      if (slam) aftershockChance += selfAftershockChance + (prof.supportEffects || []).reduce((v,s)=>v+(s.effects?.aftershockChance || 0),0);
    } else aftershockChance = 0;
    const thirdUse = sc.nonFissureSlamUse ?? sc.slamUse;
    const mountain = eligible && slam && !fissure && mech.mountainSplitter ?
      (thirdUse > 0 ? (thirdUse%3===0 ? 3 : 0) : 1) : 0;
    const overlap = Math.max(0,Math.min(1,sc.aftershockOverlap ?? 1));
    const sideOverlap = Math.max(0,Math.min(1,sc.mountainOverlap ?? 0));
    const natural = aftershockChance/100*overlap + mountain*sideOverlap;
    const seismicHits = eligible ? seismic*overlap : 0;
    const aftershocksPerUse = natural + seismicHits;
    const shockScale = 1 + (curve?.constantStats?.["active_skill_aftershock_damage_+%_final"] || 0)/100;
    const shockDamage = shockScale * (natural + seismicHits*(1+(buffFx?.seismic?.quality || 0)*.005));
    const interval=curve?.constantStats?.twister_hit_interval_ms ||
      Math.max(curve?.constantStats?.lightning_storm_hit_frequency_ms||0,curve?.constantStats?.lightning_storm_hit_prevention_duration_ms||0);
    const initialRate = (interval && hitsPerSecRaw ? 1000/interval : hitsPerSecRaw) * hitChance * overlapHits;
    // CalcOffence 1260 passes the repeat factor as a MORE percentage
    // (truncated by ModStore), not as a count of hits on one enemy.
    const barrage=curve?.skillTypes?.includes("Barrageable") && !curve.skillTypes.includes("ProjectilesNumberModifiersNotApplied") &&
      agg.buildContext?.charges?.spenders.find(x=>x.name==="Barrage");
    const repeatPct=barrage ? 100*barrage.repeats*barrage.repeatDamage : 0;
    // IncineratePlayer uses its fake hit only for the damaging ailment.
    const hitDpsRate = prof.name==="Incinerate" ? 0 : initialRate * (1 + shockDamage) * (1+(seals?.more||0)) * (1+repeatPct/100);
    const impact = !isFast && { selfSlam:slam,aftershockChance,aftershocksPerUse,shockScale,
      mountain, seismic, infernal, empowered, empowers, criesPerSecond:cries, ancestralMorePct,
      areaInc:slam ? o.slamArea || 0 : 0, initialRate };
    const resourceHits = options._priceMana ? {} : null;
    // Preserve separate noncritical and critical post-mitigation ranges
    // for the strongest overlapping leech instance (CalcOffence.lua).
    const leechRolls = absolute && !options._hand && (!isFast || options._priceMana) &&
      agg.utility.resourceMods.some(m=>m.stat==="leech") ? {chance:effCritChance,types:{}} : null;
    let hitDpsRaw = 0;
    let scaledMin = 0;
    let scaledMax = 0;
    let physPreMitHit = 0;
    let preMitSum = 0;
    let enemyPenWeighted = 0;
    const enemyAilmentThreshold = MONSTER_AILMENT_THRESHOLD_TABLE[enemyLevel - 1];
    const enemyPoiseThreshold = target.poiseThreshold;
    const hitAvgByType = isFast ? _FS.hitAvgByType : {};
    const preMitMinByType = isFast ? _FS.preMitMinByType : {};
    const preMitMaxByType = isFast ? _FS.preMitMaxByType : {};
    const actualPostHitAvgByType = isFast ? _FS.actualPostHitAvgByType : {};
    hitAvgByType.physical = hitAvgByType.fire = hitAvgByType.cold = hitAvgByType.lightning = hitAvgByType.chaos = 0;
    preMitMinByType.physical = preMitMinByType.fire = preMitMinByType.cold = preMitMinByType.lightning = preMitMinByType.chaos = 0;
    preMitMaxByType.physical = preMitMaxByType.fire = preMitMaxByType.cold = preMitMaxByType.lightning = preMitMaxByType.chaos = 0;
    actualPostHitAvgByType.physical = actualPostHitAvgByType.fire = actualPostHitAvgByType.cold = actualPostHitAvgByType.lightning = actualPostHitAvgByType.chaos = 0;
    for (let di = 0; di < 5; di++) {
      const dt = DAMAGE_TYPES[di];
      const slice = baseWeights[dt] + extraFracs[dt];
      const key = flowKey(dt);
      if (damageFlow) damageFlow.scaled[key] = damageFlow.mitigated[key] = 0;
      if (slice <= 0) continue;
      const tMore = typeMoreMult[dt];
      const incMult = Math.max(0.1, 1 + (commonInc + typeInc[dt]) / 100);
      const preMitMult = incMult * tMore * commonMoreMult;
      const dtIncTaken =
        effShock +
        effElectrocuteTaken +
        effMarkTaken +
        (brokenAppliesTo[dt] ? effBrokenArmour : 0) +
        (dt === "physical" ? effPinPhysTaken : 0) +
        (dt === "chaos" && mech.witheredHits ? witherStacks * 0.05 : 0);
      // SkillStatMap.base_skill_applies_parry is MORE damage taken,
      // scoped to attacks. It is never a passive chance to block.
      const parried = agg.buildContext?.parry?.active && (mech.parrySpells ? t.isSpell : t.isAttack);
      const dtDebuff = (1 + dtIncTaken) * (parried ? 1 + Math.floor(50 * (1 + o.parryMag / 100))/100 : 1);
      const pMin = absolute ? Math.round(typedMin[dt] * preMitMult) : typedMin[dt] * preMitMult;
      const pMax = absolute ? Math.round(typedMax[dt] * preMitMult) : typedMax[dt] * preMitMult;
      // PoE 2 uses the hit after damage modifiers for both ailment chance and magnitude.
      preMitMinByType[dt] = pMin;
      preMitMaxByType[dt] = pMax;
      // CalcOffence.lua 4441, expected maximum of two rolls.
      const pAvg = dt === "physical" && mech.luckyPhysical ? (pMin + 2*pMax)/3 : (pMin + pMax) / 2;
      const effArm = enemyArmourAfterBreak(enemyArmour,breakAmount,armourBrokenUp,mech);
      const armourDR = hit => dt === "physical" && hit > 0 && effArm !== 0 ?
        Math.min(.75, effArm / (Math.abs(effArm) + 10 * hit)) : 0;
      const armRed = armourDR(pAvg);
      actualPostHitAvgByType[dt] = pAvg * (1 - armRed) * Math.max(0, 1 - actualAfterPenByType[dt]) * dtDebuff;
      // Armour is evaluated separately for normal and critical rolls.
      const crit = 1 + effCritBonus;
      const armourMult = (absolute || effArm < 0) && armRed ?
        ((1 - effCritChance)*(1 - armRed) + effCritChance*crit*(1 - armourDR(pAvg*crit))) / critFactor : 1;
      // CalcOffence.calcHitResist runs per roll, after exposure and
      // before penetration. Sunder leaves negative resistance alone.
      const ignore=mech.ignoreLightningCrit && dt==="lightning" || mech.sunder && dt!=="physical" && dt!=="chaos" && actualAfterPenByType[dt]>=0;
      const critRes=ignore ? 1/(absolute ? 1 : 1-BASE_BOSS_ELE_RES) : resMultByType[dt];
      const weightedRes=ignore ? resMultByType[dt]+(critRes-resMultByType[dt])*effCritChance*crit/critFactor : resMultByType[dt];
      const mult = weightedRes * armourMult * dtDebuff;
      if (!isFast) {
        preMitSum += slice * preMitMult;
        enemyPenWeighted += slice * preMitMult * mult;
      }
      scaledMin += pMin * mult;
      scaledMax += pMax * mult;
      hitAvgByType[dt] = pAvg * mult * critFactor;
      const scaledDps = pAvg * critFactor * hitDpsRate;
      // Reduced Aftershock hits see a different Armour reduction.
      let contribution = scaledDps * mult;
      if (shockDamage && shockScale !== 1 && armRed && (absolute || effArm < 0)) {
        const hit = pAvg*shockScale;
        const afterArmour = (1-effCritChance)*(1-armourDR(hit)) + effCritChance*crit*(1-armourDR(hit*crit));
        contribution = initialRate*pAvg*resMultByType[dt]*dtDebuff*(critFactor*armourMult+shockDamage*afterArmour);
      }
      hitDpsRaw += contribution;
      if (resourceHits) resourceHits[key] = contribution;
      if (leechRolls) {
        const normal = resMultByType[dt] * dtDebuff * (1-armRed);
        const critical = critRes * dtDebuff * crit * (1-armourDR(pAvg*crit));
        leechRolls.types[key] = [pMin*normal,pMax*normal,pMin*critical,pMax*critical];
      }
      if (damageFlow) {
        damageFlow.scaled[key] = scaledDps;
        damageFlow.mitigated[key] = contribution;
        damageFlow.factors[key] = { incMult, moreMult: tMore * commonMoreMult, critFactor,
          hitsPerSec: hitsPerSecRaw, hitChance, overlapHits, resistanceAfterPen: actualAfterPenByType[dt],
          penetration: penByType[dt], resistanceMult: weightedRes, normalResMult:resMultByType[dt], criticalResMult:critRes, takenMult: dtDebuff,
          armourMult, enemyArmour:effArm, ailmentArmourDR: armRed };
      }
      if (dt === "physical" || (dt === "cold" && mech.impaleColdAsPhys)) {
        physPreMitHit += pAvg * critFactor;
      }
    }
    const enemyPenFactor = !isFast
      ? preMitSum > 0
        ? +(enemyPenWeighted / preMitSum).toFixed(4)
        : penFactor
      : penFactor;

    const hitMinRaw = scaledMin * critFactor;
    const hitMaxRaw = scaledMax * critFactor;
    const avgHitRaw = mech.luckyPhysical ?
      DAMAGE_TYPES.reduce((sum,type)=>sum+hitAvgByType[type],0) : (hitMinRaw + hitMaxRaw) / 2;


    // Price the storage and extraction capacity separately. Rotation shares
    // and both hands must be known before spending any stored damage.
    const impaleDps = 0;
    let impale = null;
    if (t.isHit && (t.isAttack || impaleChanceFrac || mech.critImpale || supData.secondaryImpales) &&
        !t.isWarcry && !t.isMinion && !t.isPersistent && (!curve || curve.skillTypes?.includes("Hit")) &&
        !/^(minion|companion|ally)$/i.test(build.skillDetails?.[resolvedSkillIdx]?.actor || "") &&
        build.skillMeta?.[resolvedSkillIdx]?.enabled !== false &&
        build.skillDetails?.[resolvedSkillIdx]?.enabled !== false && detailGem?.enabled !== false && metaGem?.enabled !== false &&
        (!t.isAttack || isWeaponCompatibleWithSkill(weapon.kind,getSkillRequiredWeapons(prof.name,prof.desc,build)))) {
      const chance = impaleChanceFrac + (mech.critImpale ? (1-impaleChanceFrac)*effCritChance : 0);
      // Triggered blades and crystal explosions do not cause the parent
      // strike to Impale. Require an actual landed secondary hit and roll.
      const secondary = supData.secondaryImpales && sc.secondaryImpalePhysicalHit>0 ?
        supData.secondaryImpales*Math.max(0,Number(sc.secondaryImpaleHitsPerSec)||0) : 0;
      const generation = secondary + (physPreMitHit>0 ? initialRate * (1+aftershocksPerUse) * chance : 0);
      const recent = mech.impaleExtractedMag;
      const mag = (o.incImpaleMag || 0) + (t.isSpell ? o.incSpellImpaleMag || 0 : 0) +
        (mech.impalePinnedMag || 0) * stateUptime(st.enemyPinned) +
        (recent ? Math.min(recent.cap,extractedRecently*recent.per) : 0);
      const critOnly = mech.critImpale ? (1-impaleChanceFrac)*effCritChance*(1+effCritBonus)/critFactor : 0;
      const potential = IMPALE_STORAGE * (physPreMitHit * (impaleChanceFrac+critOnly) * hitDpsRate +
        (secondary ? secondary*sc.secondaryImpalePhysicalHit : 0)) *
        Math.max(0,1+mag/100) * Math.max(0,1+o.moreImpaleMag/100);
      const nonImpaling = 1 - Math.min(1,Math.max(0,chance));
      const capacity = t.isAttack && !proxy && !supData.supCannotExtractImpale ?
        initialRate*(1+aftershocksPerUse)*nonImpaling*(1+o.extraImpaleExtract+supExtraImpaleExtract) : 0;
      impale = {generation,capacity,potential,maxStacks:20+o.maxImpales,
        ...(supData.secondaryImpales ? {secondary,secondaryPerHit:supData.secondaryImpales} : {})};
    }
    const potentialImpaleDps = impale?.potential || 0;

    // PoB 2 1.0 Damaging Ailment DoT & Application/Buildup Engine (grounded in CalcOffence.lua L5334-6184)
    const critMultRatio = cannotCrit ? 1 : 1 + effCritBonus;
    const hitRate = options._triggerRate ?? (initialRate * (1 + aftershocksPerUse));
    // CalcOffence applies its double-hit DPS multiplier to stack
    // potential, not to damage per instance or the number of available slots.
    const ailmentRate = hitRate * (options._handCount || 1);
    const commonAilMagInc = (o.ailmentMag || 0) + (o.damagingAilmentMag || 0);
    const commonDamagingMoreMult = moreDamagingAilmentMagMult * moreAilmentMagMult;
    const commonDotTakenBase = effShock + effElectrocuteTaken + effMarkTaken;

    let igniteDps = 0;
    let bleedDps = 0;
    let poisonDps = 0;
    const maxPoisons = mech.lethalVenom ? 1 : Math.max(1, Math.round(1 + (o.maxPoisons || 0))) * (mech.doublePoison ? 2 : 1);
    let poisonRes = null;
    let bleedRes = null;
    let igniteRes = null;
    let poisonMagMult = 1;
    let bleedMagMult = 1;
    let bleedAggChance = 0;
    let bleedAggMult = 1;
    let igniteMagMult = 1;
    let igniteSingleFlamm = 0;

    if (t.isHit && !mech.noDot) {
      // 1. POISON (20% of pre-mitigation Phys+Chaos hit/s, 4s base duration, Chaos DoT, stackable via +maxPoisons)
      let pSrcMin = preMitMinByType.physical + preMitMinByType.chaos;
      let pSrcMax = preMitMaxByType.physical + preMitMaxByType.chaos;
      if (mech.fireCanPoison || mech.allCanPoison) { pSrcMin += preMitMinByType.fire; pSrcMax += preMitMaxByType.fire; }
      if (mech.coldCanPoison || mech.allCanPoison) { pSrcMin += preMitMinByType.cold; pSrcMax += preMitMaxByType.cold; }
      if (mech.lightningCanPoison || mech.allCanPoison) { pSrcMin += preMitMinByType.lightning; pSrcMax += preMitMaxByType.lightning; }
      const poisonSelf = prof._descFlags ? prof._descFlags.poisonSelf : /poison/i.test(prof.desc || "");
      const poisonAlways = prof._descFlags ? prof._descFlags.poisonAlways : /always poison|poisons? enemies/i.test(prof.desc || "");
      const basePoisonChance =
        (o.poisonChance || 0) +
        supPoisonChance +
        (poisonSelf ? (poisonAlways ? 100 : 50) : 0);
      const effPoisonChance = (mech.cannotPoison || supData.conflicts.has("noPoison"))
        ? 0
        : Math.min(
            100,
            basePoisonChance *
              Math.max(0, 1 + ((o.incPoisonChance || 0) + (o.ailmentChance || 0)) / 100) *
              morePoisonChanceMult,
          );
      poisonMagMult = Math.max(
        0,
        (1 + ((o.poisonMag || 0) + commonAilMagInc) / 100) *
          morePoisonMagMult *
          commonDamagingMoreMult,
      );
      if (effPoisonChance > 0 && pSrcMax > 0) {
        const poisonDurMod =
          Math.max(
            0.05,
            1 + ((o.poisonDuration || 0) + (o.damagingAilmentDuration || 0) + (o.ailmentDuration || 0)) / 100,
          ) *
          morePoisonDurMult *
          moreAilmentDurMult;
        const poisonRateMod = Math.max(
          0.05,
          1 + ((o.poisonFaster || 0) + (o.damagingAilmentFaster || 0)) / 100,
        );
        const chaosDotRes = resistance("chaos") - (expByType.chaos || 0) / 100;
        const chaosDotTaken = commonDotTakenBase + witherStacks * 0.05;
        poisonRes = solveDamagingAilmentHelper(
          ailmentRate,
          effCritChance,
          critMultRatio,
          effPoisonChance,
          effPoisonChance,
          pSrcMin,
          pSrcMax,
          POE2_AILMENT_CONST.POISON_PERCENT_BASE,
          POE2_AILMENT_CONST.POISON_DURATION_BASE,
          poisonDurMod,
          poisonRateMod,
          poisonMagMult,
          maxPoisons,
          chaosDotRes,
          chaosDotTaken,
        );
        poisonDps = poisonRes.dps;
      }

      // 2. BLEED & AGGRAVATED BLEED (30% of pre-mitigation Phys hit/s, 8s base duration, bypasses Armour, 2x Aggravated/Moving)
      let bSrcMin = preMitMinByType.physical;
      let bSrcMax = preMitMaxByType.physical;
      if (mech.fireCanBleed || mech.allCanBleed) { bSrcMin += preMitMinByType.fire; bSrcMax += preMitMaxByType.fire; }
      if (mech.coldCanBleed || mech.allCanBleed) { bSrcMin += preMitMinByType.cold; bSrcMax += preMitMaxByType.cold; }
      if (mech.lightningCanBleed || mech.allCanBleed) { bSrcMin += preMitMinByType.lightning; bSrcMax += preMitMaxByType.lightning; }
      if (mech.chaosCanBleed || mech.allCanBleed) { bSrcMin += preMitMinByType.chaos; bSrcMax += preMitMaxByType.chaos; }
      const bleedSelf = prof._descFlags ? prof._descFlags.bleedSelf : /bleed/i.test(prof.desc || "");
      const bleedAlways = prof._descFlags ? prof._descFlags.bleedAlways : /always inflict bleeding|always bleed/i.test(prof.desc || "");
      // Perforate's Strikes have no innate Bleed. Only the Drill and
      // Blood Waves inflict it (PoB PerforatePlayer stat sets 2 and 3).
      const innateBleed = prof.name==="Rake" || prof.name==="Bleeding Concoction" ? (curve?.constantStats?.["base_chance_to_inflict_bleeding_%"]||0) : (prof.name==="Perforate" ? (statSet===2 || statSet===3 ? 100 : 0) :
        bleedSelf ? (bleedAlways ? 100 : 50) : 0);
      const baseBleedChance = (o.bleedChance || 0) + supBleedChance + innateBleed;
      const effBleedChance = (mech.cannotBleed || supData.conflicts.has("noBleed"))
        ? 0
        : Math.min(
            100,
            baseBleedChance *
              Math.max(0, 1 + ((o.incBleedChance || 0) + (o.ailmentChance || 0)) / 100) *
              moreBleedChanceMult,
          );
      bleedAggChance = mech.bleedAggravated || st.bleedAggravated
        ? 100
        : Math.min(100, Math.max(0, o.bleedAggravateChance || 0));
      const movingUp = _su ? _su.enemyMoving : playstyle ? stateUptime(st.enemyMoving) : 0;
      bleedAggMult = mech.bleedAggravated
        ? 2
        : Math.max(1 + bleedAggChance / 100, 1 + movingUp);
      bleedMagMult = Math.max(
        0,
        (1 + ((o.bleedMag || 0) + commonAilMagInc) / 100) *
          moreBleedMagMult * (prof.name==="Perforate" && statSet===2 ? 5 : 1) *
          commonDamagingMoreMult *
          bleedAggMult,
      );
      // DoT bypasses enemy Armour in PoE 2 (only flat enemy PDR = 0 applies)
      if (effBleedChance > 0 && bSrcMax > 0) {
        const bleedDurMod =
          Math.max(
            0.05,
            1 + ((o.bleedDuration || 0) + (o.damagingAilmentDuration || 0) + (o.ailmentDuration || 0)) / 100,
          ) *
          moreBleedDurMult *
          moreAilmentDurMult;
        const bleedRateMod = Math.max(
          0.05,
          1 + ((o.bleedFaster || 0) + (o.damagingAilmentFaster || 0)) / 100,
        );
        bleedRes = solveDamagingAilmentHelper(
          ailmentRate,
          effCritChance,
          critMultRatio,
          effBleedChance,
          effBleedChance,
          bSrcMin,
          bSrcMax,
          POE2_AILMENT_CONST.BLEED_PERCENT_BASE,
          mech.bleedDurationBase || POE2_AILMENT_CONST.BLEED_DURATION_BASE,
          bleedDurMod,
          bleedRateMod,
          bleedMagMult,
          1,
          0,
          commonDotTakenBase,
        );
        bleedDps = bleedRes.dps;
      }

      // 3. IGNITE (PoE 2 Flammability / Ailment Threshold chance, 20% of pre-mitigation Fire hit/s, 5s base duration)
      const anyIgnite = mech.allCanIgnite || agg.buildContext?.monk?.unbound;
      let iSrcMin = preMitMinByType.fire;
      let iSrcMax = preMitMaxByType.fire;
      if (mech.physicalCanIgnite || anyIgnite) { iSrcMin += preMitMinByType.physical; iSrcMax += preMitMaxByType.physical; }
      if (mech.coldCanIgnite || anyIgnite) { iSrcMin += preMitMinByType.cold; iSrcMax += preMitMaxByType.cold; }
      if (mech.lightningCanIgnite || anyIgnite) { iSrcMin += preMitMinByType.lightning; iSrcMax += preMitMaxByType.lightning; }
      if (blackflame || mech.chaosCanIgnite || anyIgnite) { iSrcMin += preMitMinByType.chaos; iSrcMax += preMitMaxByType.chaos; }
      igniteMagMult = Math.max(
        0,
        (1 + ((o.igniteMag || 0) + commonAilMagInc) / 100) *
          moreIgniteMagMult *
          commonDamagingMoreMult,
      );
      if (iSrcMax > 0 && !(mech.cannotIgnite || supData.conflicts.has("noIgnite"))) {
        const iHitAvg = (iSrcMin + iSrcMax) / 2;
        const iCritAvg = iHitAvg * critMultRatio;
        const flammMult =
          Math.max(0, 1 + ((o.flammabilityMag || 0) + (o.ailmentChance || 0) + supFlammabilityMag) / 100) *
          moreFlammabilityMult;
        const hitFlamm = (iHitAvg / enemyAilmentThreshold) * POE2_AILMENT_CONST.IGNITE_CHANCE_MULT * flammMult;
        const critFlamm = (iCritAvg / enemyAilmentThreshold) * POE2_AILMENT_CONST.IGNITE_CHANCE_MULT * flammMult;
        igniteSingleFlamm = hitFlamm * (1 - effCritChance) + critFlamm * effCritChance;
        const otherFlamm =
          igniteSingleFlamm * Math.max(ailmentRate * POE2_AILMENT_CONST.BASE_FLAMMABILITY_DURATION - 1, 0);
        const ignChanceOnHit = Math.min(100, hitFlamm + otherFlamm);
        const ignChanceOnCrit = Math.min(100, critFlamm + otherFlamm);
        if (ignChanceOnHit > 0 || ignChanceOnCrit > 0) {
          const igniteDurMod =
            Math.max(
              0.05,
              1 + ((o.igniteDuration || 0) + (o.damagingAilmentDuration || 0) + (o.ailmentDuration || 0)) / 100,
            ) *
            moreIgniteDurMult *
            moreAilmentDurMult;
          const igniteRateMod = Math.max(
            0.05,
            1 + ((o.igniteFaster || 0) + (o.damagingAilmentFaster || 0)) / 100,
          );
          const ignDotRes = blackflame || mech.igniteToChaos
            ? resistance("chaos") - (expByType.chaos || 0) / 100
            : resistance("fire") - (expByType.fire || 0) / 100;
          const ignDotTaken = commonDotTakenBase + (blackflame || mech.igniteToChaos ? witherStacks * 0.05 : 0);
          igniteRes = solveDamagingAilmentHelper(
            ailmentRate,
            effCritChance,
            critMultRatio,
            ignChanceOnHit,
            ignChanceOnCrit,
            iSrcMin,
            iSrcMax,
            POE2_AILMENT_CONST.IGNITE_PERCENT_BASE,
            POE2_AILMENT_CONST.IGNITE_DURATION_BASE,
            igniteDurMod,
            igniteRateMod,
            igniteMagMult,
            1,
            ignDotRes,
            ignDotTaken,
          );
          igniteDps = igniteRes.dps;
        }
      }
    }

    const igniteChance = (options._hand ? igniteRes?.rollChance : igniteRes?.chance) || 0;
    if (options._rageIgniteOnly) return { hits: hitRate, chance: igniteChance / 100 };
    const decayDps = !mech.noDot && buffFx && t.isAttack && t.isHit && !t.isHerald ? buffFx.decayDps || 0 : 0;
    const handDots = options._hand && {ignite:igniteRes,bleed:bleedRes,poison:poisonRes,decayDps};
    const ailmentDpsTotal = igniteDps + bleedDps + poisonDps + decayDps;
    if (totem) {
      totem.perTotemHitDps=totem.active ? hitDpsRaw/totem.active : 0;
      totem.totalHitDps=hitDpsRaw;
    }
    const dpsRaw = hitDpsRaw + ailmentDpsTotal + impaleDps;

    // Tree swap ranking consumes only the rounded rotation components.
    // Stop after the exact hit, Impale and DoT math for non-trigger scores.
    if (options._swapScore && !options._loopGem) {
      return { profile:prof, impale, handDots, dpsRaw:+dpsRaw.toFixed(2), hitDpsRaw:+hitDpsRaw.toFixed(2),
        impaleDpsRaw:+impaleDps.toFixed(2), ailmentDps:{ total:Math.round(ailmentDpsTotal) } };
    }
    let fastSource;
    if (options._fast && !options._loopGem) {
      // As in full evaluation, round each hand before summing a dual attack.
      const result = { impale, dpsRaw, hitDpsRaw:handDots ? +hitDpsRaw.toFixed(2) : hitDpsRaw,
        impaleDpsRaw:handDots ? +impaleDps.toFixed(2) : impaleDps, handDots, ailmentDpsRaw: ailmentDpsTotal };
      if (options._priceMana) Object.assign(result, {
        damagingAilments: { ignite: igniteDps, poison: poisonDps, bleed: bleedDps }, profile: prof, gemLevel: baseGemLevel, bonusGemLevels,
        effectiveGemLevel, ammunition, totem, hitRate, usesPerSec:totem?.placementRate ?? hitsPerSecRaw, resourceHits, leechRolls, hitsPerSec: +hitsPerSecRaw.toFixed(2), effectiveShares: { physical: baseWeights.physical * 100 } });
      // Preserve trigger inputs from this hit while the typed ranges are
      // available. Hands and custom cycles need a separate source evaluation.
      if (!options._collectTriggerEvents || options._hand || options.overrides || isComboSpender ||
          !curve || !t.isHit || options._skipAilmentDetails) return result;
      fastSource=result;
    }

    // 4. Non-Damaging Ailments & Buildup / Application Chance (full eval mode)
    let ailments = null;
    let eventData;
    if (!options._skipAilmentDetails) {
      const postCritBase=dt=>mech.sunder && actualAfterPenByType[dt]>0 && actualAfterPenByType[dt]<1 ?
        actualPostHitAvgByType[dt]/(1-actualAfterPenByType[dt]) : actualPostHitAvgByType[dt];
      const chaosShock=mech.weaveLightning || agg.buildContext?.monk?.unravel==="lightning" ? actualPostHitAvgByType.chaos : 0;
      const allHit=mech.allShock || mech.allChill ? DAMAGE_TYPES.reduce((v,t)=>v+actualPostHitAvgByType[t],0):0;
      const allCrit=mech.allShock || mech.allChill ? DAMAGE_TYPES.reduce((v,t)=>v+postCritBase(t),0)*critMultRatio:0;
      const postHitLight = mech.allShock?allHit:(mech.noLightningShock ? 0 : actualPostHitAvgByType.lightning)+chaosShock;
      const postCritLight = mech.allShock?allCrit:((mech.noLightningShock ? 0 : postCritBase("lightning"))+chaosShock)*critMultRatio;
      const shockChanceMult =
        Math.max(0, 1 + ((o.shockChance || 0) + (o.ailmentChance || 0) + supShockChance) / 100) *
        moreShockChanceMult * (1 + (qualityStat("active_skill_shock_chance_+%_final") +
          (gemScaling.strikeStats?.["active_skill_shock_chance_+%_final"] || 0)) / 100);
      const shockChanceOnHit =
        t.isHit && !(mech.cannotShock || supData.conflicts.has("noShock")) && postHitLight > 0
          ? Math.min(100, (postHitLight / enemyAilmentThreshold) * POE2_AILMENT_CONST.SHOCK_CHANCE_MULT * shockChanceMult)
          : 0;
      const shockChanceOnCrit =
        t.isHit && !(mech.cannotShock || supData.conflicts.has("noShock")) && postCritLight > 0
          ? Math.min(100, (postCritLight / enemyAilmentThreshold) * POE2_AILMENT_CONST.SHOCK_CHANCE_MULT * shockChanceMult)
          : 0;
      const shockChancePct = shockChanceOnHit * (1 - effCritChance) + shockChanceOnCrit * effCritChance;
      const shockDuration =
        POE2_AILMENT_CONST.BASE_SHOCK_DURATION *
        Math.max(0.05, 1 + ((o.shockDuration || 0) + (o.ailmentDuration || 0)) / 100) *
        moreAilmentDurMult;

      const postAvgCold = actualPostHitAvgByType.cold*(1-effCritChance)+postCritBase("cold")*effCritChance*critMultRatio;
      const freezeHit=postAvgCold+(mech.weaveCold || agg.buildContext?.monk?.unravel==="cold" ? actualPostHitAvgByType.chaos*critFactor : 0);
      const chillMagInc =
        (o.chillMag || 0) + (o.nonDamagingAilmentMag || 0) + (o.ailmentMag || 0) + supIncChillMag;
      const chillMagMult = Math.max(
        0,
        (1 + chillMagInc / 100) * moreChillMagMult * moreNonDamagingAilmentMagMult * moreAilmentMagMult,
      );
      const chillMinThresh = enemyAilmentThreshold / POE2_AILMENT_CONST.CHILL_EFFECT_MULT;
      const chillHit=mech.allChill?allHit*(1-effCritChance)+allCrit*effCritChance:postAvgCold;
      const chillCap=mech.chillCap?35:POE2_AILMENT_CONST.CHILL_MAX_EFFECT;
      const chillStacks=mech.twoChills?Math.max(0,Math.min(2,Math.floor(sc.chillStacks??build.pobConfig?.ChillStacks??1))):1;
      const chillEffectPct =
        t.isHit && !(mech.cannotChill || supData.conflicts.has("noChill")) && chillHit > chillMinThresh
          ? Math.min(
              chillCap,
              POE2_AILMENT_CONST.CHILL_EFFECT_MULT * (chillHit / enemyAilmentThreshold) * chillMagMult,
            )
          : 0;
      const chillDuration =
        POE2_AILMENT_CONST.BASE_CHILL_DURATION *
        Math.max(0.05, 1 + ((o.chillDuration || 0) + (o.ailmentDuration || 0)) / 100) *
        moreAilmentDurMult;

      const freezeInc = (o.freezeBuildup || 0) + (o.nonDamagingAilmentMag || 0) + supFreezeBuildup;
      const freezeBuildupPct =
        t.isHit && !(mech.cannotFreeze || supData.conflicts.has("noFreeze")) && freezeHit > 0
          ? freezeHit *
            (POE2_AILMENT_CONST.FREEZE_DAMAGE_SCALE / enemyPoiseThreshold) *
            Math.max(0, 1 + freezeInc / 100) *
            moreFreezeBuildupMult *
            moreNonDamagingAilmentMagMult *
            100
          : 0;

      if (options._loopGem || fastSource) {
        const preHit = DAMAGE_TYPES.reduce((sum, dt) => sum + (preMitMinByType[dt] + preMitMaxByType[dt]) / 2, 0);
        eventData = {
          damagingAilments: {
            ignite: igniteRes && { ...igniteRes, flammability: igniteSingleFlamm, magnitudeMult: igniteMagMult },
            poison: poisonRes && { ...poisonRes, magnitudeMult: poisonMagMult },
            bleed: bleedRes && { ...bleedRes, magnitudeMult: bleedMagMult,
              aggravatedChance: bleedAggChance, aggravatedMult: bleedAggMult },
          },
          hitRate, enemyAilmentThreshold, critRate: hitRate * effCritChance,
          combined: preHit * critFactor, crit: preHit * critMultRatio,
          ignite: igniteRes?.chance || 0, igniteDamage: igniteRes?.unmitigatedDamage || 0,
          shock: shockChancePct, freeze: freezeBuildupPct,
          postHit: DAMAGE_TYPES.reduce((sum, dt) => sum + actualPostHitAvgByType[dt], 0) * critFactor,
        };
        if (fastSource) {
          fastSource.eventData=eventData;
          fastSource.eventCurve=curve;
          return fastSource;
        }
        return { eventData, hitDpsRaw, profile: prof, gemLevel: baseGemLevel, bonusGemLevels, effectiveGemLevel, hasBaseDamage: !!gemScaling.ranges };
      }
      const postAvgPhys = absolute ? hitAvgByType.physical : actualPostHitAvgByType.physical * critFactor;
      const postAvgFire = actualPostHitAvgByType.fire*(1-effCritChance)+postCritBase("fire")*effCritChance*critMultRatio;
      const postAvgLight = actualPostHitAvgByType.lightning*(1-effCritChance)+postCritBase("lightning")*effCritChance*critMultRatio;
      const postAvgChaos = actualPostHitAvgByType.chaos * critFactor;
      const postAvgAll = postAvgPhys + postAvgFire + postAvgCold + postAvgLight + postAvgChaos;

      const canElectrocute =
        !!(
          mech.lightningCanElectrocute ||
          mech.allCanElectrocute ||
          supEnablesElectrocute ||
          (prof._descFlags ? prof._descFlags.electrocuteSelf : /electrocut/i.test(prof.desc || ""))
        );
      const elecDmg = mech.allCanElectrocute ? postAvgAll : postAvgLight;
      const electrocuteBuildupPct =
        t.isHit && canElectrocute && elecDmg > 0
          ? elecDmg *
            (POE2_AILMENT_CONST.ELECTROCUTE_DAMAGE_SCALE / enemyPoiseThreshold) *
            Math.max(0, 1 + ((o.electrocuteBuildup || 0) + supElectrocuteBuildup) / 100) *
            moreElectrocuteBuildupMult *
            100
          : 0;

      const stunSourceDmg =
        postAvgPhys * POE2_AILMENT_CONST.PHYSICAL_STUN_MORE + postAvgFire + postAvgLight + postAvgChaos;
      const meleeStunMult = t.isMelee ? POE2_AILMENT_CONST.MELEE_STUN_MORE : 1;
      const heavyStunBuildupPct =
        t.isHit && !mech.cannotHeavyStun && stunSourceDmg > 0
          ? stunSourceDmg *
            (POE2_AILMENT_CONST.HEAVY_STUN_DAMAGE_SCALE / enemyPoiseThreshold) *
            effStunBuildupRaw *
            meleeStunMult * (secondRolling ? 1 : 1 + (curve?.constantStats?.["active_skill_hit_damage_stun_multiplier_+%_final"] || 0)/100) *
            moreStunBuildupMult *
            100
          : 0;

      const canPin =
        !!(
          (mech.pinSource && (!mech.projectilePin || t.isProjectile)) ||
          mech.physicalCanPin ||
          mech.allCanPin ||
          supEnablesPin ||
          (prof._descFlags ? prof._descFlags.pinSelf : /\bpinn(?:ing|ed)\b|\bpin\s+targets/i.test(prof.desc || ""))
        );
      const pinDmg = mech.allCanPin || (mech.projectilePin && t.isProjectile) ? postAvgAll : postAvgPhys;
      const pinBuildupPct =
        t.isHit && canPin && pinDmg > 0
          ? pinDmg *
            (POE2_AILMENT_CONST.PIN_DAMAGE_SCALE / enemyPoiseThreshold) *
            Math.max(0, 1 + ((o.pinBuildup || 0) + supPinBuildup) / 100) *
            morePinBuildupMult *
            100
          : 0;

      const abSkillSelf = prof._descFlags ? prof._descFlags.armourBreakSelf : (/(?:break|breaks|breaking|sunder).{0,20}armour/i.test(prof.desc || "") && !/consume.*broken armour/i.test(prof.desc || ""));
      const abEnabled =
        t.isHit && !supData.conflicts.has("noArmourBreak") &&
        ((o.armourBreakFlat || 0) > 0 ||
          (o.armourBreakPctOfHit || 0) > 0 ||
          supArmourBreakPctOfHit > 0 ||
          mech.armourBreakSource ||
          supEnablesArmourBreak ||
          abSkillSelf);
      const abPctOfHit =
        (o.armourBreakPctOfHit || 0) + supArmourBreakPctOfHit > 0
          ? (o.armourBreakPctOfHit || 0) + supArmourBreakPctOfHit
          : abEnabled && !o.breakAllHits && (o.armourBreakFlat || 0) <= 0
            ? 20
            : 0;
      const abMult = Math.max(0, 1 + ((o.armourBreak || 0) + supIncArmourBreak) / 100) * moreArmourBreakMult;
      const abBasePerHit = (o.armourBreakFlat || 0) + postAvgPhys * (abPctOfHit / 100) + postAvgAll * (o.breakAllHits || 0)/100;
      const abPerHit = abEnabled && abBasePerHit > 0 ? abBasePerHit * abMult : 0;
      const abHits = abPerHit > 0 ? enemyArmour / abPerHit : null;
      const abSecs = abHits != null && hitRate > 0 ? abHits / hitRate : null;

      const crushing = !!(mech.crushingBlows && t.isHit && !mech.cannotHeavyStun);
      const triggersOnHit = !!(crushing && sc.primedForStun && hitRate>0);
      ailments = {
        poison: {
          chance: r2Fast(poisonRes?.chance || 0),
          magnitudeMult: r2Fast(poisonMagMult),
          duration: r2Fast(poisonRes?.duration || POE2_AILMENT_CONST.POISON_DURATION_BASE),
          maxStacks: maxPoisons,
          expectedStacks: r2Fast(poisonRes?.expectedStacks || 0),
          perStackDps: r2Fast(poisonRes?.perStackDps || 0),
          dps: r2Fast(poisonDps),
          totalDamage: r2Fast(poisonRes?.totalDamage || 0),
        },
        bleed: {
          chance: r2Fast(bleedRes?.chance || 0),
          magnitudeMult: r2Fast(bleedMagMult),
          duration: r2Fast(bleedRes?.duration || mech.bleedDurationBase || POE2_AILMENT_CONST.BLEED_DURATION_BASE),
          aggravatedChance: r1Fast(bleedAggChance),
          aggravatedMult: r2Fast(bleedAggMult),
          dps: r2Fast(bleedDps),
          totalDamage: r2Fast(bleedRes?.totalDamage || 0),
        },
        ignite: {
          chance: r2Fast(igniteChance),
          flammability: r2Fast(igniteSingleFlamm),
          magnitudeMult: r2Fast(igniteMagMult),
          duration: r2Fast(igniteRes?.duration || POE2_AILMENT_CONST.IGNITE_DURATION_BASE),
          dps: r2Fast(igniteDps),
          totalDamage: r2Fast(igniteRes?.totalDamage || 0),
        },
        totalAilmentDps: ailmentDpsTotal,
        shock: {
          // Preserve sub-tenth-percent chances when comparing small hits against bosses.
          chance: shockChancePct < .1 ? +shockChancePct.toFixed(5) : r2Fast(shockChancePct),
          rawChance:shockChancePct, stacks:shockStacks,
          effectPct: r2Fast(shockEffectBasePct),
          magnitudeMult: r2Fast(shockMagMult),
          duration: r2Fast(shockDuration),
        },
        chill: {
          effectPct: r2Fast(chillEffectPct), stacks:chillStacks, cap:chillCap,
          configuredMagnitude:Math.floor(Math.min(chillCap,Math.max(30*chillMagMult,build.pobConfig?.conditionEnemyChilledEffect||0)))*chillStacks,
          magnitudeMult: r2Fast(chillMagMult),
          duration: r2Fast(chillDuration),
        },
        freeze: {...makeBuildupHelper(freezeBuildupPct, hitRate),rawPct:freezeBuildupPct},
        electrocute: {...makeBuildupHelper(electrocuteBuildupPct, hitRate),rawPct:electrocuteBuildupPct},
        heavyStun: { ...makeBuildupHelper(heavyStunBuildupPct, hitRate), threshold:enemyPoiseThreshold, rawPct:heavyStunBuildupPct,
          crushing, triggersOnHit, ...(triggersOnHit ? {hitsToTrigger:1,secondsToTrigger:r2Fast(1/hitRate)} : {}) },
        pin: {...makeBuildupHelper(pinBuildupPct, hitRate),rawPct:pinBuildupPct,canPin,more:morePinBuildupMult},
        armourBreak: {
          perHit: r1Fast(abPerHit),
          enemyArmour,
          hitsToFullBreak: abHits != null ? r2Fast(abHits) : null,
          secondsToFullBreak: abSecs != null ? r2Fast(abSecs) : null,
        },
        enemyLevel,
        enemyAilmentThreshold,
        enemyPoiseThreshold,
      };
    }

    const hitMin = Math.round(hitMinRaw);
    const hitMax = Math.round(hitMaxRaw);
    const avgHit = avgHitRaw >= 100 ? Math.round(avgHitRaw) : +avgHitRaw.toFixed(1);
    const hitsPerSec = +hitsPerSecRaw.toFixed(2);
    const hitDps = hitDpsRaw >= 100 ? Math.round(hitDpsRaw) : +hitDpsRaw.toFixed(1);
    const dps = dpsRaw >= 100 ? Math.round(dpsRaw) : +dpsRaw.toFixed(1);

    // Backwards-compatible relative score (100 = unscaled baseline)
    const dpsScore = +(
      100 *
      hitBeforeCommonMore *
      commonMoreMult *
      speedFactor *
      critFactor *
      penFactor *
      hitChance *
      shockMult *
      overlapHits
    ).toFixed(2);

    // 8. Wasted / Unused Modifier Warnings
    const wasted = [];
    const warn = (label, value, unit, reason) => {
      if (value) wasted.push({ label, value: +value.toFixed(2), unit, reason });
    };

    if (!t.isSpell) {
      warn("increased Spell Damage", o.spell, "%", `${prof.name} is not a Spell`);
      warn("increased Cast Speed", o.castSpeed, "%", `${prof.name} does not use Cast Speed`);
      warn("increased Spell Critical Hit Chance", o.spellCritChance, "%", `${prof.name} is not a Spell`);
      warn("increased Critical Spell Damage Bonus", o.spellCritDamage, "%", `${prof.name} is not a Spell`);
    }
    if (!t.isAttack) {
      warn("increased Attack Damage", o.attack, "%", `${prof.name} is not an Attack`);
      warn("increased Attack Speed", o.attackSpeed, "%", `${prof.name} does not use Attack Speed`);
      warn("increased Attack Physical Damage", o.attackPhysical, "%", `${prof.name} is not an Attack`);
      warn("increased Attack Elemental Damage", o.attackElemental, "%", `${prof.name} is not an Attack`);
    }
    if (!t.isMelee) {
      warn("increased Melee Damage", o.melee, "%", `${prof.name} is not a Melee skill`);
      warn("increased Melee Physical Damage", o.meleePhysical, "%", `${prof.name} is not a Melee skill`);
    }
    if (!t.isProjectile) {
      warn("increased Projectile Damage", o.projectile, "%", `${prof.name} is not a Projectile skill`);
    }
    if (!t.isAoE) {
      warn("increased Area Damage", o.area, "%", `${prof.name} is not an Area skill`);
      warn("increased Attack Area Damage", o.attackArea, "%", `${prof.name} is not an Area skill`);
    }
    if (!t.isMinion) {
      warn("Minions deal increased Damage", o.minion, "%", `${prof.name} is not a Minion skill`);
    }
    if (cannotCrit) {
      warn(
        "increased Critical Hit Chance",
        applicableCritChance,
        "%",
        "Critical hits forbidden by " + (forbids.find(f=>f.stage==="crit")?.source || "linked support"),
      );
      warn(
        "increased Critical Damage Bonus",
        applicableCritDamage,
        "%",
        "Critical hits forbidden by " + (forbids.find(f=>f.stage==="crit")?.source || "linked support"),
      );
    }

    // Zero-share damage types
    for (const dt of DAMAGE_TYPES) {
      const share = baseWeights[dt] + extraFracs[dt];
      if (share <= 0) {
        const directMod =
          o[dt] +
          (t.isAttack ? o["attack" + dt[0].toUpperCase() + dt.slice(1)] || 0 : 0) +
          (t.isSpell ? o["spell" + dt[0].toUpperCase() + dt.slice(1)] || 0 : 0);
        if (directMod > 0) {
          warn(
            `increased ${TYPE_LABELS[dt]} Damage`,
            directMod,
            "%",
            dealOnlyPhysical && dt !== "physical"
              ? "Forbidden by " + forbids.find(f=>f.only==="physical")?.source
              : `0% applied (${TYPE_LABELS[dt]} share is 0% for ${prof.name})`,
          );
        }
        const directPen = o["pen" + dt[0].toUpperCase() + dt.slice(1)] || 0;
        if (directPen > 0) {
          warn(
            `${TYPE_LABELS[dt]} Penetration`,
            directPen,
            "%",
            `0% applied (${TYPE_LABELS[dt]} share is 0% for ${prof.name})`,
          );
        }
      }
    }
    // Check Elemental Damage wasted when 0% elemental share
    const eleShare =
      baseWeights.fire +
      baseWeights.cold +
      baseWeights.lightning +
      extraFracs.fire +
      extraFracs.cold +
      extraFracs.lightning;
    if (eleShare <= 0) {
      const eleMod =
        o.elemental +
        (t.isAttack ? o.attackElemental : 0) +
        (t.isSpell ? o.spellElemental : 0);
      if (eleMod > 0) {
        warn(
          "increased Elemental Damage",
          eleMod,
          "%",
          dealOnlyPhysical
            ? "Forbidden by " + forbids.find(f=>f.only==="physical")?.source
            : `0% applied (0% Elemental damage share for ${prof.name})`,
        );
      }
      if (o.penElemental > 0) {
        warn(
          "Elemental Penetration",
          o.penElemental,
          "%",
          `0% applied (0% Elemental damage share for ${prof.name})`,
        );
      }
    }

    if (potentialImpaleDps > 0) {
      warn(
        "Impale (unextracted)",
        Math.round(potentialImpaleDps),
        " potential DPS",
        "Impale requires a second non-Impaling attack/companion hit to extract",
      );
    }
    if (!isComboSpender && ((o.extraComboChance || 0) > 0 || (o.incComboGain || 0) > 0)) {
      warn(
        "Combo generation",
        (o.extraComboChance || 0) + (o.incComboGain || 0),
        "%",
        "No Combo spender skill or Culmination support slotted",
      );
    }

    const requestedGroup = build.skills?.[resolvedSkillIdx];
    return {
      profile: prof,
      agg,
      playstyle,
      defences,
      dps,
      dpsRaw: +dpsRaw.toFixed(2),
      handDots, ailmentDpsRaw:ailmentDpsTotal,
      impact, weaponIssue:weapon.weaponIssue,
      activeSocket,
      requestedLinks:activeSocket ? requestedGroup.filter((_,i)=>i!==activeSocket) : prof.allSupports,
      ammunition,cullPct,detonatorArea,hazardDamage,additionalCooldownUses,quality,
      durationMultiplier:wildsurge?.25:1,
      attackArea:t.isAttack && mech.intArea ? Math.floor(defences.totalInt/10) : 0,
      extraQuality:alt?Object.fromEntries(alt.map(q=>[q.stat,Math.trunc(quality*q.perQuality)])):undefined,
      totem,grenade,seals,forbids,chargeSpend, linkIssues, leechRolls, hitRate, usesPerSec:totem?.placementRate ?? hitsPerSecRaw, mitigation:absolute ? "absolute" : "relative",
      effectDecisions,
      damageFlow: { ...damageFlow, absolute, outputs: { hitByType: displayDpsParts(damageFlow.mitigated, hitDps),
        hitDps, ailmentDps: Math.round(ailmentDpsTotal) } },
      hitDps,
      hitDpsRaw: +hitDpsRaw.toFixed(2),
      impaleDps: Math.round(impaleDps),
      impaleDpsRaw: +impaleDps.toFixed(2),
      potentialImpaleDps: Math.round(potentialImpaleDps),
      impale, impaleExtractionEff: 0,
      damagingAilments: { ignite: igniteDps, poison: poisonDps, bleed: bleedDps },
      ailmentDps: {
        ignite: Math.round(igniteDps),
        bleed: Math.round(bleedDps),
        poison: Math.round(poisonDps),
        total: Math.round(ailmentDpsTotal),
      },
      ailments,
      avgHit,
      hitMin,
      hitMax,
      hitsPerSec,
      projectiles:t.isProjectile ? projectileReceipt(prof,mech,curve,projectileInc,bowAttack,sc,st,ranged,effectiveGemLevel,agg.utility) : null,
      concoction, repeatPct, penetrate, excessHit, maxPoisons, poisonDuration:poisonRes?.duration,
      hitChance: hitChancePct,
      enemyLevel, targetLabel: target.label, enemyDistance: target.distance,
      resistanceReduction:expByType,
      elementalLimitBonus:mech.squalls && curve?.skillTypes?.some(t=>["Fire","Cold","Lightning"].includes(t))?2:0,
      repeatChance:mech.repeat && curve?.skillTypes?.includes("Multicastable")?20:0,
      echoChance:mech.echo && curve?.skillTypes?.includes("Cascadable")?20:0,
      accuracy,
      targetEvasion,
      rageRamp,
      rageMorePct,
      rageforgedSustain,
      ancestralMorePct,
      customMorePct,
      comboMorePct, comboRequired, comboBlocked, comboCadence,
      comboPerHit: +comboPerHit.toFixed(3),
      effectiveCombo,
      overlapHits,
      shockTakenPct: +shockTakenPct.toFixed(1),
      brokenArmourTakenPct: +brokenArmourTakenPct.toFixed(1),
      blindReductionPct: +(blindReduction * 100).toFixed(1),
      effStunBuildupMult,
      witherStacks,
      baseCritChance: +(modelBaseCrit * 100).toFixed(2),
      gemLevel: baseGemLevel,
      bonusGemLevels,
      effectiveGemLevel,
      gemScaling,
      weapon,
      weaponSource,
      dpsScore,
      effectiveIncreased,
      commonInc: +commonInc.toFixed(2),
      typeInc,
      effectiveShares,
      applicableSpeed: +applicableSpeed.toFixed(2),
      speedFactor,
      applicableCritChance: +applicableCritChance.toFixed(2),
      applicableCritDamage: +applicableCritDamage.toFixed(2),
      effCritChance: +(effCritChance * 100).toFixed(2),
      effCritBonus: +(effCritBonus * 100).toFixed(1),
      effectiveCritChance: +(effCritChance * 100).toFixed(2),
      effectiveCritBonus: +(effCritBonus * 100).toFixed(1),
      critFactor,
      moreAndExtraFactor,
      commonMoreMult: +commonMoreMult.toFixed(4),
      extraTotalPct: +((extraFactor - totalBaseWeight) * 100).toFixed(1),
      penFactor,
      enemyPenFactor,
      penByType,
      wasted,
      unmodeled: agg.unmodeled || [],
      cannotCrit,
      dealOnlyPhysical,
    };
  }

  // =========================================================================
  // Auto-Derived Enabler <-> Payoff Uptime Engine (Data-Driven via MECHANIC_REGISTRY)
  // =========================================================================
  const registryByText = new Map();
  function registryFacts(text) {
    if (registryByText.has(text)) return registryByText.get(text);
    const facts = [];
    for (const def of MECHANIC_REGISTRY) {
      if (!def.matchRx.test(text) || def.excludeRx?.test(text)) continue;
      const provides = def.id !== "combo" && def.id !== "companions_minions" &&
        def.enablerPatterns?.some(rx => rx.test(text));
      const payoff = def.payoffPatterns?.some(rx => rx.test(text));
      if (provides || payoff) facts.push({ id: def.id, provides, payoff });
    }
    if (registryByText.size >= 8192) registryByText.clear();
    registryByText.set(text, facts);
    return facts;
  }

  function deriveMechanics(build, options = {}) {
    const playstyle = options._insideDerive ? options.playstyle : getPlaystyle(build, options);
    const agg = options.agg || aggregate(build, { ...options, playstyle, usePlaystyle: true });
    const o = agg.offense;
    const mech = agg.mechanics || {};
    const skills = Array.isArray(build?.skills) && build.skills.length ? build.skills : [];
    const targetIdx =
      options.skillIdx != null && skills[options.skillIdx]
        ? options.skillIdx
        : playstyle.rotation?.[0]?.skillIdx ?? 0;
    const primaryGroup = skills[targetIdx] || skills[0] || ["Generic Attack"];
    const cache = options._comparisonProfiles;
    const conversions = cache && JSON.stringify(o.conversions);
    if (cache && !cache.has(conversions)) cache.set(conversions, new Map());
    const profiles = cache?.get(conversions);
    function profile(group, overrides) {
      if (profiles && !overrides && profiles.has(group)) return profiles.get(group);
      const result = deriveSkillProfile(group, build, agg, overrides);
      if (profiles && !overrides) profiles.set(group, result);
      return result;
    }
    const primaryProf = profile(primaryGroup, options.overrides);
    const set = options.set || agg.set || "I";
    const weapon =
      options._equippedWeapon !== undefined
        ? options._equippedWeapon
        : getEquippedWeapon(build, set, options.allowLockedWeaponFallback ? { allowLockedWeaponFallback: true } : undefined);
    const t = primaryProf.tags;

    // Effective APS of primary skill for chance-on-hit uptime formula
    let supSpeedMore = 1;
    let supSpeedInc = 0;
    for (const sup of primaryProf.supportEffects || []) {
      const e = sup.effects || {};
      if (e.moreSpeed) supSpeedMore *= 1 + e.moreSpeed / 100;
      if (e.moreAttackSpeed && t.isAttack) supSpeedMore *= 1 + e.moreAttackSpeed / 100;
      if (e.moreCastSpeed && t.isSpell) supSpeedMore *= 1 + e.moreCastSpeed / 100;
      if (e.incSpeed) supSpeedInc += e.incSpeed;
    }
    const isCrossbowWeapon = weaponApplies(primaryProf, weapon, "crossbow");
    let appSpeed = (o.skillSpeed || 0) + supSpeedInc;
    if (t.isAttack) appSpeed += (o.attackSpeed || 0) + (isCrossbowWeapon ? o.crossbowSpeed || 0 : 0);
    if (t.isSpell) appSpeed += o.castSpeed || 0;
    const speedFactor = Math.max(0.2, (1 + appSpeed / 100) * supSpeedMore);
    const baseGemLevel = Math.min(20, Math.max(1, Math.round(Number(options.gemLevel) || defaultGemLevel(build))));
    const gemScaling = getSkillGemScaling(primaryProf, baseGemLevel);
    const baseAps =
      gemScaling.kind === "spell" || gemScaling.kind === "shieldAttack"
        ? gemScaling.baseHitsPerSec
        : weapon.aps * gemScaling.speedMult;
    const aps = +(Math.max(0.2, baseAps * speedFactor)).toFixed(2);
    const primaryExclusions = supportExclusions(primaryProf.supportEffects);
    const primOnlyPhys = (primaryProf.supportEffects || []).some((s) => s.effects?.onlyPhysical);
    const physShare = mech.avatarOfFire ? 0 : primaryProf.split.physical || 0;
    const fireShare = primOnlyPhys ? 0 : mech.avatarOfFire ? 100 : primaryProf.split.fire || 0;
    const coldShare = mech.avatarOfFire || primOnlyPhys ? 0 : primaryProf.split.cold || 0;
    const lightShare = mech.avatarOfFire || primOnlyPhys ? 0 : primaryProf.split.lightning || 0;
    const chaosShare = mech.avatarOfFire || primOnlyPhys ? 0 : primaryProf.split.chaos || 0;

    // Initialize sources & payoffs from MECHANIC_REGISTRY (keeping legacy keys aliased cleanly)
    const sources = {};
    const payoffs = {};
    const regKeyFor = (idOrLegacy) => {
      const def = MECHANIC_REGISTRY_MAP[idOrLegacy];
      return def ? def.legacyKey || def.id : idOrLegacy;
    };
    const keySet = new Set();
    for (const def of MECHANIC_REGISTRY) {
      const k = def.legacyKey || def.id;
      keySet.add(k);
      if (!sources[k]) sources[k] = [];
      if (!payoffs[k]) payoffs[k] = [];
    }
    if (!sources.charges) sources.charges = [];
    if (!payoffs.charges) payoffs.charges = [];

    const addSource = (k, label) => {
      const rk = regKeyFor(k);
      if (!sources[rk]) sources[rk] = [];
      if (label && !sources[rk].includes(label)) sources[rk].push(label);
      if (["powerCharges", "frenzyCharges", "enduranceCharges"].includes(rk)) {
        if (label && !sources.charges.includes(label)) sources.charges.push(label);
      }
    };
    const addPayoff = (k, label) => {
      const rk = regKeyFor(k);
      if (!payoffs[rk]) payoffs[rk] = [];
      if (label && !payoffs[rk].includes(label)) payoffs[rk].push(label);
      if (["powerCharges", "frenzyCharges", "enduranceCharges"].includes(rk)) {
        if (label && !payoffs.charges.includes(label)) payoffs.charges.push(label);
      }
    };

    let blindChanceSum = o.blindChance || 0;
    let blindGuaranteed = !!mech.blindAura || !!mech.blindOnHitSource;
    let dazeChanceSum = o.dazeChance || 0;
    let dazeGuaranteed = !!mech.dazeOnHitSource;
    let armourBreakEnabled = !!mech.armourBreakSource;
    let impaleChanceSum = (o.impaleChance || 0) + (mech.impaleOnHitSource ? 100 : 0);
    let maimChanceSum = o.maimChance || 0;
    let maimGuaranteed = false;
    let pinChanceSum = o.pinChance || 0;
    let pinGuaranteed = !!mech.pinSource;
    let electrocuteChanceSum = 0;
    let electrocuteGuaranteed = false;
    let shockChanceSum = o.shockChance || 0;
    let shockGuaranteed = false;
    let freezeGuaranteed = false;
    let igniteGuaranteed = false;
    let bleedChanceSum = o.bleedChance || 0;
    let poisonChanceSum = o.poisonChance || 0;
    let exposureEnabled = !!mech.exposurePresence || o.exposureFire > 0 || o.exposureCold > 0 || o.exposureLightning > 0 || o.exposureElemental > 0;
    let curseEnabled = false;
    let markEnabled = false;
    let warcryEnabled = false;

    let hasCrossbowDetected = isCrossbowWeapon;
    // Applying derived states consumes neither the Rage ramp nor the Combo
    // receipt. The subsequent rotation still computes both on its final state.
    const statesOnly = options._insideDerive && options._netParser;
    const rage = statesOnly ? null : computeRageRamp(build, agg, playstyle, options);
    if (rage?.hasGenerator) for (const src of rage.sources) if (src.ratePerSec > 0) addSource("rage", src.label);
    const combo = statesOnly ? null : evaluateSkill(build,primaryProf,{...options,skillIdx:targetIdx,playstyle,agg,set,_comboOnly:true});
    const comboSpenderPresent = combo?.isComboSpender;
    if (comboSpenderPresent) addSource("combo", "Spender: "+primaryProf.name);

    // 1. Scan active skills & linked supports across the entire build
    for (let gi = 0; gi < skills.length; gi++) {
      const grp = skills[gi];
      if (!Array.isArray(grp) || !grp.length) continue;
      const activeName = String(grp[0] || "");
      const gem = findActiveGem(activeName);
      const desc = gem ? String(gem[4] || "") : "";
      const descLow = desc.toLowerCase();
      const catLow = gem ? String(gem[1] || "").toLowerCase() : "";
      const tagsLow = gem ? String(gem[2] || "").toLowerCase() : "";
      const fullActiveLow = `${activeName.toLowerCase()} ${catLow} ${tagsLow} ${descLow}`;
      const isPrimary = gi === targetIdx;
      const gProf = isPrimary ? primaryProf : profile(grp);
      const excluded = isPrimary ? primaryExclusions : supportExclusions(gProf.supportEffects);
      const gOnlyPhys = (gProf.supportEffects || []).some((s) => s.effects?.onlyPhysical);
      const gPhys = mech.avatarOfFire ? 0 : gProf.split.physical || 0;
      const gFire = mech.avatarOfFire ? 100 : gOnlyPhys ? 0 : (gProf.split.fire || 0) + (o.extra?.fire || 0) + (o.extraAttack?.fire || 0) + (o.extraSpell?.fire || 0);
      const gLight =
        mech.avatarOfFire || gOnlyPhys
          ? 0
          : (gProf.split.lightning || 0) + (o.extra?.lightning || 0) + (o.extraAttack?.lightning || 0) + (o.extraSpell?.lightning || 0);
      const gCold =
        mech.avatarOfFire || gOnlyPhys
          ? 0
          : (gProf.split.cold || 0) + (o.extra?.cold || 0) + (o.extraAttack?.cold || 0) + (o.extraSpell?.cold || 0);
      const gChaos =
        mech.avatarOfFire || gOnlyPhys
          ? 0
          : (gProf.split.chaos || 0) + (o.extra?.chaos || 0) + (o.extraAttack?.chaos || 0) + (o.extraSpell?.chaos || 0);

      // Active skill innate enablers across all 6 quadrants
      if (/\bblind(?:s|ing|ed)?\b/.test(descLow) && !/cannot.*blind/.test(descLow)) {
        addSource("blind", `Skill: ${activeName}`);
        blindGuaranteed = true;
      }
      if (/\bdaz(?:e|es|ing)\b/.test(descLow) && !/daze you/.test(descLow)) {
        addSource("daze", `Skill: ${activeName}`);
        dazeGuaranteed = true;
      }
      if (/(?:break|breaks|breaking|sunder).{0,20}armour/.test(descLow) && !/consume.*broken armour/.test(descLow)) {
        addSource("armour_break", `Skill: ${activeName}`);
        armourBreakEnabled = true;
      }
      if (innateImpale(activeName)) {
        addSource("impale", `Skill: ${activeName}`);
        if (isPrimary) impaleChanceSum += 100;
      }
      if (/\bcombo\b/.test(descLow) && /expend|consume|spend/.test(descLow)) {
        addSource("combo", `Spender: ${activeName}`);
      }
      if (/\bmaim(?:s|ing)?\b/.test(descLow)) {
        addSource("maim", `Skill: ${activeName}`);
        maimGuaranteed = true;
      }
      if (/\bpinn(?:ing|ed)\b|\bpin\s+targets/.test(descLow)) {
        addSource("pin", `Skill: ${activeName}`);
        pinGuaranteed = true;
      }
      if (/\belectrocut(?:e|es|ing|ion)\b/.test(descLow)) {
        addSource("electrocute", `Skill: ${activeName}`);
        electrocuteGuaranteed = true;
      }
      if (!excluded.has("noShock") && (/\bshock(?:s|ing)?\b|shocked ground/.test(descLow) || /herald of thunder/i.test(activeName))) {
        addSource("shock", `Skill: ${activeName}`);
        shockGuaranteed = true;
      }
      if (!excluded.has("noFreeze") && (/\bfreez(?:e|es|ing)\b/.test(descLow) || /herald of ice/i.test(activeName))) {
        addSource("chill_freeze", `Skill: ${activeName}`);
        freezeGuaranteed = true;
      }
      if (!excluded.has("noIgnite") && (/\bignit(?:e|es|ing)\b/.test(descLow) || /herald of ash/i.test(activeName))) {
        addSource("ignite", `Skill: ${activeName}`);
        igniteGuaranteed = true;
      }
      if (!excluded.has("noBleed") && (/\bbleed(?:s|ing)?\b/.test(descLow))) {
        addSource("bleed", `Skill: ${activeName}`);
        bleedChanceSum += 50;
      }
      if (!excluded.has("noPoison") && (/\bpoison(?:s|ing)?\b/.test(descLow))) {
        addSource("poison", `Skill: ${activeName}`);
        poisonChanceSum += 50;
      }
      if (/\bexpos(?:ure|es)\b/.test(descLow)) {
        addSource("exposure", `Skill: ${activeName}`);
        exposureEnabled = true;
      }
      if (/\bcurse\b/.test(tagsLow) || /^(?:despair|elemental weakness|enfeeble|temporal chains|vulnerability|flammability|hypothermia|conductivity)$/i.test(activeName)) {
        addSource("curse", `Skill: ${activeName}`);
        curseEnabled = true;
      }
      if ((/\bmark\b/.test(tagsLow) || /\bmark\b/i.test(activeName) || /predator's mark/i.test(descLow)) &&
          resolveBuffUptimeForSkill(activeName, classifySkillRole(grp), playstyle) > 0) {
        addSource("mark", `Skill: ${activeName}`);
        markEnabled = true;
      }
      if (/\bwarcry\b/.test(tagsLow) || /\bcry\b/i.test(activeName)) {
        addSource("warcry", `Skill: ${activeName}`);
        warcryEnabled = true;
      }
      if (/\bheavy stun|\bprimed for stun|\bslam\b/.test(fullActiveLow)) {
        addSource("heavy_stun", `Skill: ${activeName}`);
      }
      if (/\bammunition\b|\bcrossbow\b|\bbolt\b/.test(fullActiveLow)) {
        addSource("crossbow_reload", `Skill: ${activeName}`);
        hasCrossbowDetected = true;
      }
      if (/\bshapeshift\b/.test(fullActiveLow)) {
        addSource("shapeshift", `Skill: ${activeName}`);
      }
      if (/(?:grant|gain).{0,30}power charge/.test(descLow)) {
        addSource("power_charges", `Skill: ${activeName}`);
      }
      if (/(?:grant|gain).{0,30}frenzy charge/.test(descLow)) {
        addSource("frenzy_charges", `Skill: ${activeName}`);
      }
      if (/(?:grant|gain).{0,30}endurance charge/.test(descLow)) {
        addSource("endurance_charges", `Skill: ${activeName}`);
      }

      // Linked supports — data-driven + PoE 2 damage-share eligibility checks
      for (const supName of gProf.supports) {
        const meta =
          typeof SupportAdvisor !== "undefined" && SupportAdvisor.getMetaByName
            ? SupportAdvisor.getMetaByName(supName, true)
            : null;
        const e = meta?.effects || {};
        const supLow = String(supName || "").toLowerCase();

        if (e.enablesBlind || e.blindChance || e.blindAura || supLow === "surprise attack" || /^blind(\s+(i|ii))?$/.test(supLow)) {
          addSource("blind", `Support: ${supName}`);
          if (e.blindAura) blindGuaranteed = true;
          else if (supLow === "surprise attack") {
            blindChanceSum += playstyle.target === "mapping" ? 40 : 12;
          } else {
            blindChanceSum += e.blindChance || 25;
          }
        }
        if (e.incBlindEffect || e.blindConditionalCritChance || supLow === "blindside" || supLow === "blinding potency") {
          addPayoff("blind", `Support: ${supName}`);
        }
        if (e.enablesDaze || e.dazeChance || e.dazeOnCrit || supLow === "daze") {
          if (!(supLow === "daze" && gPhys <= 0)) {
            addSource("daze", `Support: ${supName}`);
            const pDaze =
              supLow === "daze"
                ? Math.min(100, Math.max(22, Math.round(gPhys * 0.65)))
                : e.dazeOnCrit
                  ? 25
                  : e.dazeChance || 40;
            dazeChanceSum += pDaze;
          }
        }
        if (e.enablesArmourBreak || /armour break|brittle armour|corrosion|splinter|uruk's smelting|uul-netol|breaking pin/i.test(supName)) {
          const needsPhys = /armour break|splinter|uruk's smelting|breaking pin/i.test(supName);
          if (!needsPhys || gPhys > 0) {
            addSource("armour_break", `Support: ${supName}`);
            armourBreakEnabled = true;
          }
        }
        if (e.incBrokenArmourEffect || /exploit weakness|armour demolisher|armour implosion|armour explosion|battershout/i.test(supName)) {
          addPayoff("armour_break", `Support: ${supName}`);
        }
        if (e.impaleChance || e.secondaryImpales || supLow === "impale") {
          addSource("impale", `Support: ${supName}`);
          if (isPrimary && !e.secondaryImpales) impaleChanceSum += e.impaleChance || 100;
        }
        if (e.extraImpaleExtract || supLow === "excision") {
          addPayoff("impale", `Support: ${supName}`);
        }
        if (e.comboSpender || /culmination|combo finisher|ailith's chimes|vruun|garukhan's resolve/i.test(supName)) {
          addSource("combo", `Support: ${supName}`);
        }
        if (e.extraComboChance || /practiced combo/i.test(supName)) {
          addPayoff("combo", `Support: ${supName}`);
        }
        if (e.enablesMaim || e.maimChance || supLow === "maim" || supLow === "brambleslam") {
          addSource("maim", `Support: ${supName}`);
          maimChanceSum += e.maimChance || 100;
        }
        if (e.enablesPin || /^pin(\s+(ii|iii))?$|breaking pin|sitting duck/i.test(supLow)) {
          if (gPhys > 0) {
            addSource("pin", `Support: ${supName}`);
            pinGuaranteed = true;
          }
        }
        if (e.pinBuildup || e.pinDuration || e.pinPhysTaken || supLow === "lockdown" || supLow === "pinned") {
          addPayoff("pin", `Support: ${supName}`);
        }
        if (e.enablesElectrocute || /^electrocute$|eonyr's thunder|neural overload/i.test(supLow)) {
          if (gLight > 0) {
            addSource("electrocute", `Support: ${supName}`);
            electrocuteGuaranteed = true;
            electrocuteChanceSum += 60;
          }
        }
        if (e.electrocuteBuildup || e.electrocuteDuration || /prolonged electrocution/i.test(supLow)) {
          addPayoff("electrocute", `Support: ${supName}`);
        }
        if (!excluded.has("noShock") && (e.enablesShock || e.shockChance || supLow === "shock")) {
          if (gLight > 0) {
            addSource("shock", `Support: ${supName}`);
            shockChanceSum += e.shockChance || 50;
            shockGuaranteed = true;
          }
        }
        if (e.incShockMag || /amplification/i.test(supName)) {
          addPayoff("shock", `Support: ${supName}`);
        }
        if (e.enablesExposure || e.exposureFire || e.exposureCold || e.exposureLightning || e.exposureElemental) {
          const canApplyExp =
            supLow === "cold exposure" ? gCold > 0 :
            supLow === "fire exposure" ? gFire > 0 :
            supLow === "lightning exposure" ? gLight > 0 : true;
          if (canApplyExp) {
            addSource("exposure", `Support: ${supName}`);
            exposureEnabled = true;
          }
        }
        if (e.exposureEffect || supLow === "potent exposure") {
          addPayoff("exposure", `Support: ${supName}`);
        }
        if (e.enablesCurse || e.curseEffect || /curse|hex|doom/i.test(supLow)) {
          if (e.enablesCurse || /cursed ground/i.test(supLow)) {
            addSource("curse", `Support: ${supName}`);
            curseEnabled = true;
          } else {
            addPayoff("curse", `Support: ${supName}`);
          }
        }
        if (e.markEffect || /mark for death|eternal mark|charged mark/i.test(supLow)) {
          addPayoff("mark", `Support: ${supName}`);
        }
        if (!excluded.has("noBleed") && (e.enablesBleed || e.bleedChance)) {
          if (gPhys > 0) {
            addSource("bleed", `Support: ${supName}`);
            bleedChanceSum += e.bleedChance || 25;
          }
        }
        if (supLow === "bloodlust" || supLow === "bleed iv" || /deep cuts/i.test(supLow)) {
          addPayoff("bleed", `Support: ${supName}`);
        }
        if (!excluded.has("noPoison") && (e.enablesPoison || e.poisonChance)) {
          if (gPhys + gChaos > 0) {
            addSource("poison", `Support: ${supName}`);
            poisonChanceSum += e.poisonChance || 25;
          }
        }
        if (/deadly poison|escalating poison/i.test(supLow)) {
          addPayoff("poison", `Support: ${supName}`);
        }
        if (/rageforged|enraged warcry/i.test(supName)) addPayoff("rage", `Support: ${supName}`);
        if (!excluded.has("noFreeze") && (e.enablesFreeze || /^freeze$|deep freeze/i.test(supLow))) {
          if (gCold > 0) {
            addSource("chill_freeze", `Support: ${supName}`);
            freezeGuaranteed = true;
          }
        }
        if (/biting frost|ice bite/i.test(supName)) addPayoff("chill_freeze", `Support: ${supName}`);
        if (!excluded.has("noIgnite") && (e.enablesIgnite || /^ignite\s+(i|ii|iii)$/i.test(supLow))) {
          if (gFire > 0) {
            addSource("ignite", `Support: ${supName}`);
            igniteGuaranteed = true;
          }
        }
        if (/immolate|searing flame|combustion/i.test(supName)) addPayoff("ignite", `Support: ${supName}`);
        if (e.stunBuildup || /brink|ruthless|retaliate|overpowering fury/i.test(supLow)) {
          addSource("heavy_stun", `Support: ${supName}`);
        }
        if (/ailith's chimes|charge profusion/i.test(supName)) {
          addSource("power_charges", `Support: ${supName}`);
        }
        if (/ferocity|charge profusion/i.test(supName)) {
          if (/ferocity/i.test(supName)) addPayoff("frenzy_charges", `Support: ${supName}`);
          else {
            addSource("frenzy_charges", `Support: ${supName}`);
          }
        }
        if (e.grantsEnduranceCharge || /enduring impact|armour break\b/i.test(supName)) {
          addSource("endurance_charges", `Support: ${supName}`);
        }
        if (/fresh clip|rapid clip|double barrel|nimble reload/i.test(supName)) {
          addPayoff("crossbow_reload", `Support: ${supName}`);
        }
      }
    }

    // Damage-share innate ailment capability on primary skill
    if (!primaryExclusions.has("noShock") && lightShare >= 15) addSource("shock", `${primaryProf.name} (${Math.round(lightShare)}% Lightning)`);
    if (!primaryExclusions.has("noFreeze") && coldShare >= 15) addSource("chill_freeze", `${primaryProf.name} (${Math.round(coldShare)}% Cold)`);
    if (!primaryExclusions.has("noIgnite") && fireShare >= 15) addSource("ignite", `${primaryProf.name} (${Math.round(fireShare)}% Fire)`);

    // 2. Passives & Gear enablers + payoffs (buckets + registry pattern scan over allRawEntries)
    if (o.blindChance > 0) addSource("blind", `Tree/Gear (+${o.blindChance}% Blind chance)`);
    if (mech.blindAura || mech.blindOnHitSource) addSource("blind", "Tree/Gear Blind source");
    if (o.dazeChance > 0 || mech.dazeOnHitSource) addSource("daze", `Tree/Gear (+${o.dazeChance || 100}% Daze chance)`);
    if (o.impaleChance > 0 || mech.impaleOnHitSource) addSource("impale", "Tree/Gear Impale source");
    if (o.maimChance > 0) addSource("maim", `Tree/Gear (+${o.maimChance}% Maim chance)`);
    if (mech.maimOnArmourBreak && armourBreakEnabled) {
      addSource("maim", "Punctured Lung (Maim on Armour Break)");
      maimGuaranteed = true;
    }
    if (o.pinChance > 0 || mech.pinSource) addSource("pin", "Tree/Gear Pin source");
    if (mech.exposurePresence) {
      addSource("exposure", "Tree/Gear Exposure in Presence");
      exposureEnabled = true;
    }
    if (o.shockChance > 0) addSource("shock", `Tree/Gear (+${o.shockChance}% Shock chance)`);
    if (o.bleedChance > 0) addSource("bleed", `Tree/Gear (+${o.bleedChance}% Bleed chance)`);
    if (o.poisonChance > 0) addSource("poison", `Tree/Gear (+${o.poisonChance}% Poison chance)`);

    // Payoffs from aggregated numeric buckets
    if (o.incBlindEffect > 0) addPayoff("blind", `+${o.incBlindEffect}% Blind Effect`);
    if (mech.blindedEnemyReducedCrit > 0) addPayoff("blind", `Blinded enemies -${mech.blindedEnemyReducedCrit}% Crit`);
    if (o.incDazeMag > 0) addPayoff("daze", `+${o.incDazeMag}% Daze Magnitude`);
    if (o.incDazeDuration > 0) addPayoff("daze", `+${o.incDazeDuration}% Daze Duration`);
    if (o.incBrokenArmourEffect > 0) addPayoff("armour_break", `+${o.incBrokenArmourEffect}% Broken Armour Effect`);
    if (mech.brokenArmourAppliesFire) addPayoff("armour_break", "Broken Armour applies to Fire");
    if (mech.brokenArmourAppliesCold) addPayoff("armour_break", "Broken Armour applies to Cold");
    if (mech.brokenArmourAppliesLightning) addPayoff("armour_break", "Broken Armour applies to Lightning");
    if (mech.brokenArmourAppliesAll) addPayoff("armour_break", "Broken Armour applies to All Damage");
    if (o.incImpaleMag > 0) addPayoff("impale", `+${o.incImpaleMag}% Impale Magnitude`);
    if (o.moreImpaleMag > 0) addPayoff("impale", `+${o.moreImpaleMag}% More Impale Magnitude`);
    if (o.maxImpales > 0) addPayoff("impale", `+${o.maxImpales} Max Impales`);
    if (o.extraImpaleExtract > 0) addPayoff("impale", `+${Math.round(o.extraImpaleExtract * 100)}% extra Impale extract`);
    if (mech.impaleExtractedDmg > 0) addPayoff("impale", `+${mech.impaleExtractedDmg}% Dmg after Impale extract`);
    if (mech.impaleExtractedMag) addPayoff("impale", `+${mech.impaleExtractedMag.per}% Impale Magnitude per extraction`);
    if (o.extraComboChance > 0) addPayoff("combo", `+${o.extraComboChance}% extra Combo on Hit`);
    if (o.incComboGain > 0) addPayoff("combo", `+${o.incComboGain}% Combo gain`);
    if (mech.comboDmgPerConsumed > 0) addPayoff("combo", `+${mech.comboDmgPerConsumed}% Dmg per Combo consumed`);
    if (o.shockMag > 0) addPayoff("shock", `+${o.shockMag}% Shock Magnitude`);
    if (o.electrocuteBuildup > 0) addPayoff("electrocute", `+${o.electrocuteBuildup}% Electrocute Buildup`);
    if (mech.electrocuteTakenPct > 0) addPayoff("electrocute", `Electrocuted enemies +${mech.electrocuteTakenPct}% Damage taken`);
    if (o.freezeBuildup > 0) addPayoff("chill_freeze", `+${o.freezeBuildup}% Freeze Buildup`);
    if (o.igniteMag > 0 || o.igniteFaster > 0) addPayoff("ignite", `+${o.igniteMag || o.igniteFaster}% Ignite scaling`);
    if (o.bleedMag > 0 || o.bleedFaster > 0 || mech.bleedAggravated) addPayoff("bleed", `+${o.bleedMag || o.bleedFaster || 100}% Bleed scaling`);
    if (o.poisonMag > 0 || o.poisonFaster > 0) addPayoff("poison", `+${o.poisonMag || o.poisonFaster}% Poison scaling`);
    if (o.exposureEffect > 0 || o.exposureExtra > 0) addPayoff("exposure", `+${o.exposureEffect || o.exposureExtra}% Exposure scaling`);
    if (o.curseEffect > 0 || mech.curseChaosResPen > 0 || (agg.utility?.curseLimit || 0) > 0) addPayoff("curse", `+${o.curseEffect || mech.curseChaosResPen || 1}% Curse scaling`);
    if (o.markEffect > 0 || mech.markTakenPct > 0 || mech.markEnemyAccRed > 0) addPayoff("mark", `+${o.markEffect || mech.markTakenPct || mech.markEnemyAccRed}% Mark scaling`);
    if (o.warcrySpeed > 0 || o.warcryCdr > 0 || o.empoweredAttackDmg > 0) addPayoff("warcry", "Warcry / Empowered Attack scaling");
    if ((agg.utility?.maxRage || 0) > 0) addPayoff("rage", `+${agg.utility.maxRage} Max Rage`);
    if ((agg.utility?.maxPowerCharges || 0) > 0) addPayoff("power_charges", `+${agg.utility.maxPowerCharges} Max Power Charges`);
    if ((agg.utility?.maxFrenzyCharges || 0) > 0) addPayoff("frenzy_charges", `+${agg.utility.maxFrenzyCharges} Max Frenzy Charges`);
    if ((agg.utility?.maxEnduranceCharges || 0) > 0) addPayoff("endurance_charges", `+${agg.utility.maxEnduranceCharges} Max Endurance Charges`);
    if (o.pinBuildup > 0 || mech.pinEnemyDmgRed > 0 || mech.pinIgnorePdr) addPayoff("pin", `+${o.pinBuildup || mech.pinEnemyDmgRed || 100}% Pin scaling`);
    if (o.crossbowDmg > 0 || o.crossbowReloadSpeed > 0) addPayoff("crossbow_reload", "Crossbow / Reload scaling");

    // Data-driven scan over all allocated raw lines via MECHANIC_REGISTRY patterns
    const allRawEntries = [
      ...(agg.rawByCategory?.offense || []),
      ...(agg.rawByCategory?.defence || []),
      ...(agg.rawByCategory?.utility || []),
    ];
    if (!statesOnly) for (const entry of allRawEntries) {
      const text = String(entry.text || "");
      const lbl = `${entry.label}: ${text}`;
      for (const def of registryFacts(text)) {
        if (def.provides && def.id !== "rage") {
          addSource(def.id, lbl);
        }
        if (def.payoff) {
          addPayoff(def.id, lbl);
        }
      }
    }

    // 3. Compute chance-on-hit uptimes driven by MECHANIC_REGISTRY baseDurationSec:
    //    uptime = 1 - (1 - clamp(p, 0, 1)) ^ max(1, aps * duration)
    const chanceUptime = (pct, durSec) => {
      const p = Math.min(1, Math.max(0, pct / 100));
      if (p <= 0) return 0;
      if (p >= 1) return 1;
      const hitsInWindow = Math.max(1, aps * Math.max(0.5, durSec));
      return +(1 - Math.pow(1 - p, hitsInWindow)).toFixed(4);
    };

    const durOf = (id, fallback) => MECHANIC_REGISTRY_MAP[id]?.baseDurationSec || fallback;
    const blindDur = durOf("blind", 4) * Math.max(0.2, 1 + (o.incBlindDuration || 0) / 100);
    const dazeDur = durOf("daze", 8) * Math.max(0.2, 1 + (o.incDazeDuration || 0) / 100);
    const maimDur = durOf("maim", 4);
    const pinDur = durOf("pin", 4) * Math.max(0.2, 1 + (o.pinDuration || 0) / 100);
    const electrocuteDur = durOf("electrocute", 5) * Math.max(0.2, 1 + (o.electrocuteDuration || 0) / 100);
    const bleedDur = (mech.bleedDurationBase || POE2_AILMENT_CONST.BLEED_DURATION_BASE) * Math.max(0.2, 1 + (o.ailmentDuration || 0) / 100);
    const poisonDur = POE2_AILMENT_CONST.POISON_DURATION_BASE * Math.max(0.2, 1 + (o.ailmentDuration || 0) / 100);

    const enemyBlinded = blindGuaranteed || (mech.blindNearMark && markEnabled) ? 1 : chanceUptime(blindChanceSum, blindDur);
    const enemyDazed = dazeGuaranteed ? 1 : chanceUptime(dazeChanceSum, dazeDur);
    const enemyMaimed = maimGuaranteed ? 1 : chanceUptime(maimChanceSum, maimDur);
    const enemyPinned = pinGuaranteed ? 1 : chanceUptime(pinChanceSum, pinDur);
    const enemyElectrocuted = electrocuteGuaranteed ? 1 : chanceUptime(electrocuteChanceSum, electrocuteDur);
    const enemyArmourBroken = armourBreakEnabled ? 1 : 0;
    const enemyShocked = shockGuaranteed
      ? 1
      : primaryExclusions.has("noShock") ? 0 : lightShare >= 15
        ? chanceUptime(Math.max(25, shockChanceSum), POE2_AILMENT_CONST.BASE_SHOCK_DURATION)
        : chanceUptime(shockChanceSum, POE2_AILMENT_CONST.BASE_SHOCK_DURATION);
    const enemyFrozen = freezeGuaranteed ? 1 : !primaryExclusions.has("noFreeze") && coldShare >= 25 ? 0.5 : 0;
    const enemyIgnited = igniteGuaranteed ? 1 : !primaryExclusions.has("noIgnite") && fireShare >= 25 ? 0.75 : 0;
    const enemyBleeding = !primaryExclusions.has("noBleed") && physShare > 0 ? chanceUptime(bleedChanceSum, bleedDur) : 0;
    const enemyPoisoned = !primaryExclusions.has("noPoison") && physShare + chaosShare > 0 ? chanceUptime(poisonChanceSum, poisonDur) : 0;
    const enemyExposed = exposureEnabled ? 1 : 0;
    const enemyCursed = curseEnabled ? 1 : 0;
    const enemyMarked = markEnabled ? 1 : 0;
    const enemyStunned = stateUptime(playstyle.states?.enemyStunned);
    const warcryRecently = warcryEnabled ? 0.6 : 0;
    const context = agg.buildContext || buildContext(build, options);
    const hasCompanion = +context.states.hasCompanion;
    const hasMinions = +context.states.hasMinions;
    if (hasCompanion || hasMinions) addSource("companions_minions", context.receipts.find(r => r.stateKey === (hasCompanion ? "hasCompanion" : "hasMinions")).reason);
    const reloadedRecently = hasCrossbowDetected ? 0.75 : 0;

    const impaleChance = +Math.min(1, Math.max(0, impaleChanceSum / 100)).toFixed(4);
    const extractorInfo = {present:false};
    if (!options._insideDerive && (sources.impale?.length || impaleChance)) {
      const result = evaluateRotation(build,{...options,playstyle,autoDeriveUptimes:false,_insideDerive:true,_screening:true});
      extractorInfo.present = result.receipt.impale?.extracted > 0;
    }
    const comboPerHit = combo && +combo.comboPerHit.toFixed(3);
    const effectiveCombo = comboSpenderPresent ? combo.effectiveCombo : 0;

    const uptimes = {
      enemyBlinded,
      enemyDazed,
      enemyArmourBroken,
      enemyMaimed,
      enemyPinned,
      enemyElectrocuted,
      enemyShocked,
      enemyFrozen,
      enemyIgnited,
      enemyBleeding,
      enemyPoisoned,
      enemyExposed,
      enemyCursed,
      enemyMarked,
      enemyStunned,
      warcryRecently,
      hasCompanion,
      hasMinions,
      reloadedRecently,
      impaleChance,
      impaleExtractorPresent: extractorInfo.present,
      comboPerHit,
      comboSpenderPresent,
      effectiveCombo,
      rage: rage?.avgRage,
      powerCharges: context.states.powerCharges,
      frenzyCharges: context.states.frenzyCharges,
      enduranceCharges: context.states.enduranceCharges,
    };

    if (options._insideDerive) return {uptimes};

    // 4. Data-driven Orphaned Payoffs & Unused Enablers Audit across MECHANIC_REGISTRY
    const orphanedPayoffs = [];
    const unusedEnablers = [];
    const auditUnusedSet = new Set([
      "blind",
      "daze",
      "armour_break",
      "impale",
      "maim",
      "pin",
      "electrocute",
      "combo",
      "exposure",
      "curse",
      "mark",
    ]);
    for (const def of MECHANIC_REGISTRY) {
      if (["crit", "presence", "shapeshift", "consecrated_ground"].includes(def.id)) continue;
      const rk = def.legacyKey || def.id;
      const srcList = sources[rk] || [];
      const payList = payoffs[rk] || [];
      const hasSrc = srcList.length > 0;
      const hasPay = payList.length > 0;
      if (hasPay && !hasSrc) {
        const msg =
          def.id === "combo"
            ? `You have ${payList.slice(0, 2).join(", ")}, but no Combo spender skill or Culmination support`
            : `You have ${payList.slice(0, 2).join(", ")}, but 0 ${def.label} enabler sources`;
        orphanedPayoffs.push({
          mechanic: rk,
          registryId: def.id,
          label: def.label,
          reason: msg,
          payoffs: payList.slice(0, 6),
        });
      }
      if (def.id === "impale" && hasSrc && !extractorInfo.present) {
        orphanedPayoffs.push({
          mechanic: "impale_extractor",
          registryId: "impale",
          label: "Impale Extraction",
          reason: "Impale needs a landed generator hit and a separate non-Impaling attack, companion or ally extraction rate",
          payoffs: srcList.slice(0, 4),
        });
      }
      if (hasSrc && !hasPay && auditUnusedSet.has(def.id)) {
        unusedEnablers.push({
          mechanic: rk,
          registryId: def.id,
          label: def.label,
          reason: `${def.label} is enabled (${srcList[0]}), with no ${def.label} payoff passives or supports`,
          sources: srcList.slice(0, 4),
        });
      }
    }

    return {
      skillIdx: targetIdx,
      skillName: primaryProf.name,
      aps,
      sources,
      uptimes,
      payoffs,
      orphanedPayoffs,
      unusedEnablers,
    };
  }

  function getGearDisplayName(build, slotName, allowFallback = false) {
    if (!build || !build.gear) return "";
    let raw = build.gear[slotName];
    if (!raw) {
      for (const [k, v] of Object.entries(build.gear)) {
        if (!v || !String(v).trim()) continue;
        if (evalCanonicalGearSlot(k) === slotName) {
          raw = v;
          break;
        }
      }
    }
    if (!raw && allowFallback && slotName.endsWith(" II") && !hasWeaponSet2Gear(build)) {
      return getGearDisplayName(build, slotName.replace(/ II$/, " I"), false);
    }
    if (!raw || typeof raw !== "string") return "";
    const lines = raw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !/^-{3,}$/.test(l) && !/^(Item Class|Rarity|Unique ID|Item Level|Quality|Sockets|LevelReq|Implicits|Variant|Selected Variant|Crafted|Prefix|Suffix|Armour|Evasion|Energy Shield|Physical Damage|Elemental Damage|Chaos Damage|Critical Hit|Attacks per Second|Block Chance|Spirit|Weapon Range|Requirements|Requires):/i.test(l));
    return lines[0] || "";
  }

  function resolveBuffUptimeForSkill(skillName, role, playstyle) {
    const uptimes = playstyle?.buffUptimes || {};
    const low = String(skillName || "").toLowerCase();
    const explicit = AtlasBuildContext.explicitUptime(skillName, uptimes);
    if (explicit !== undefined) return explicit;
    // Not explicitly configured in buffUptimes: check role default or active combat state
    if (role?.defaultUptime > 0) return role.defaultUptime;
    const st = playstyle?.states || {};
    if (role?.kind === "curse" && stateUptime(st.enemyCursed) > 0) return Math.round(stateUptime(st.enemyCursed) * 100);
    if (role?.kind === "mark" && stateUptime(st.enemyMarked) > 0) return Math.round(stateUptime(st.enemyMarked) * 100);
    if (role?.kind === "warcry" && stateUptime(st.warcryRecently) > 0) return Math.round(stateUptime(st.warcryRecently) * 100);
    if (/armour\s*break|sunder|splinter|shatter|corrosion/i.test(low) && stateUptime(st.enemyArmourBroken) > 0) {
      return Math.round(stateUptime(st.enemyArmourBroken) * 100);
    }
    if (role?.isBuffLike) return 100;
    return 0;
  }

  function getCrossSetUtilityFlags(build, playstyle = null, sourceWs = "set2") {
    const skills = Array.isArray(build?.skills) ? build.skills : [];
    const rotMap = new Map(((playstyle && playstyle.rotation) || []).map((r) => [r.skillIdx, Number(r.weight) || 0]));
    let hasCurse = false;
    let hasMark = false;
    let hasWarcry = false;
    let hasBuff = false;
    let hasArmourBreak = false;
    const entries = [];
    for (let i = 0; i < skills.length; i++) {
      if (resolveSkillWeaponSet(build, i) !== sourceWs) continue;
      const grp = skills[i];
      if (!Array.isArray(grp) || !grp[0]) continue;
      const name = String(grp[0]).trim();
      const r = classifySkillRole(grp);
      const isArmourBreakSkill =
        /armour\s*break|armour\s*demolish|splinter|corrosion|earthshatter|sunder|vulnerability/i.test(name) ||
        grp.slice(1).some((s) => /splinter|corrosion|armour\s*break|brittle\s*armour|exploit\s*weakness/i.test(String(s || "")));
      const rotWeight = rotMap.get(i) || 0;
      const uptimePct = r.isBuffLike
        ? resolveBuffUptimeForSkill(name, r, playstyle)
        : isArmourBreakSkill
          ? Math.max(rotWeight, resolveBuffUptimeForSkill(name, r, playstyle))
          : 0;
      if (uptimePct <= 0) continue;

      let matchedKind = null;
      if (r.kind === "curse") {
        hasCurse = true;
        matchedKind = "curse";
      } else if (r.kind === "mark") {
        hasMark = true;
        matchedKind = "mark";
      } else if (r.kind === "warcry") {
        hasWarcry = true;
        matchedKind = "warcry";
      } else if (r.isBuffLike) {
        hasBuff = true;
        matchedKind = r.kind || "buff";
      }
      if (isArmourBreakSkill) {
        hasArmourBreak = true;
        if (!matchedKind) matchedKind = "armour_break";
      }
      if (matchedKind) {
        entries.push({
          skillIdx: i,
          name,
          kind: matchedKind,
          sourceSet: sourceWs === "set2" ? "II" : "I",
          targetSet: sourceWs === "set2" ? "I" : "II",
          uptimePct,
        });
      }
    }
    return {
      hasSet2Curse: hasCurse,
      hasSet2Mark: hasMark,
      hasSet2Warcry: hasWarcry,
      hasSet2Buff: hasBuff,
      hasCurse,
      hasMark,
      hasWarcry,
      hasBuff,
      hasArmourBreak,
      entries,
      any: hasCurse || hasMark || hasWarcry || hasBuff || hasArmourBreak,
    };
  }

  // Utilities retain their source set bonuses in either direction.
  function applyCrossSetUtilitySnapshotToOffense(targetOff, sourceOff, flags) {
    if (!flags || !flags.any || !targetOff || !sourceOff) return false;
    let patched = false;
    const hasCurse = flags.hasCurse ?? flags.hasSet2Curse;
    const hasMark = flags.hasMark ?? flags.hasSet2Mark;
    const hasWarcry = flags.hasWarcry ?? flags.hasSet2Warcry;
    const hasBuff = flags.hasBuff ?? flags.hasSet2Buff;
    const hasArmourBreak = Boolean(flags.hasArmourBreak);
    if (hasCurse && (sourceOff.curseEffect || 0) > (targetOff.curseEffect || 0)) {
      targetOff.curseEffect = sourceOff.curseEffect;
      patched = true;
    }
    if (hasMark && (sourceOff.markEffect || 0) > (targetOff.markEffect || 0)) {
      targetOff.markEffect = sourceOff.markEffect;
      patched = true;
    }
    if ((hasCurse || hasWarcry || hasBuff) && (sourceOff.exposureEffect || 0) > (targetOff.exposureEffect || 0)) {
      targetOff.exposureEffect = sourceOff.exposureEffect;
      patched = true;
    }
    if ((hasCurse || hasWarcry || hasBuff) && (sourceOff.exposureExtra || 0) > (targetOff.exposureExtra || 0)) {
      targetOff.exposureExtra = sourceOff.exposureExtra;
      patched = true;
    }
    if (hasWarcry) {
      if ((sourceOff.empoweredAttackDmg || 0) > (targetOff.empoweredAttackDmg || 0)) {
        targetOff.empoweredAttackDmg = sourceOff.empoweredAttackDmg;
        patched = true;
      }
      if ((sourceOff.empoweredExtraFire || 0) > (targetOff.empoweredExtraFire || 0)) {
        targetOff.empoweredExtraFire = sourceOff.empoweredExtraFire;
        patched = true;
      }
      if ((sourceOff.empoweredExtraCold || 0) > (targetOff.empoweredExtraCold || 0)) {
        targetOff.empoweredExtraCold = sourceOff.empoweredExtraCold;
        patched = true;
      }
      if ((sourceOff.empoweredExtraLightning || 0) > (targetOff.empoweredExtraLightning || 0)) {
        targetOff.empoweredExtraLightning = sourceOff.empoweredExtraLightning;
        patched = true;
      }
      if ((sourceOff.empoweredExtraPhysical || 0) > (targetOff.empoweredExtraPhysical || 0)) {
        targetOff.empoweredExtraPhysical = sourceOff.empoweredExtraPhysical;
        patched = true;
      }
    }
    if (hasArmourBreak || hasWarcry) {
      if ((sourceOff.incBrokenArmourEffect || 0) > (targetOff.incBrokenArmourEffect || 0)) {
        targetOff.incBrokenArmourEffect = sourceOff.incBrokenArmourEffect;
        patched = true;
      }
      if ((sourceOff.armourBreak || 0) > (targetOff.armourBreak || 0)) {
        targetOff.armourBreak = sourceOff.armourBreak;
        patched = true;
      }
    }
    return patched;
  }

  function isStrictlyNonNegativePassive(node, cls) {
    if (!node || node.k === "key" || node.k === "start") return false;
    const data = (node.v && cls && node.v[cls]) || node.d;
    const lines = data ? data[1] || [] : node.stats || [];
    if (!lines.length) return true;
    const tradeoffRx =
      /\b(?:reduced|less|cannot|can't|lose|loses|instead|converts?|shifted|taken as|halved|doubled|zero|no longer|penalty|minus|your .+ is 0|maximum .+ is|damage taken|sacrifice|drain|costs? life)\b|^-\d/i;
    for (const line of lines) {
      if (tradeoffRx.test(String(line || ""))) return false;
    }
    return true;
  }

  /**
   * Build the canonical EvalReceipt emitted by evaluateRotation, compareTotals,
   * evaluatePlayability, and evaluateNodeDelta.
   */
  function buildEvalReceipt(params = {}) {
    const {
      build,
      breakdown = [],
      set1SharePct = 0,
      set2SharePct = 0,
      def1 = null,
      def2 = null,
      dominantSet = "I",
      autoDefenceSet = "I",
      defenceSetUsed = "I",
      defenceSource = "auto",
      crossSetBuffs = [],
      paintModeScored = null,
      extraViolations = [],
      spiritBySet = null,
    } = params;

    const makeSetSummary = (setCode, sharePct, def) => {
      const isII = setCode === "II";
      const allowFb = isII;
      const weaponName = getGearDisplayName(build, "Weapon " + setCode, allowFb) ||
        (def?.usingRefGear ? "Reference weapon" : "Unarmed");
      const offhandName = getGearDisplayName(build, "Offhand " + setCode, allowFb) || "";
      const spInfo = spiritBySet?.[setCode] || null;
      return {
        set: setCode,
        sharePct: +Number(sharePct || 0).toFixed(1),
        weaponName,
        offhandName,
        ehp: def ? Math.round(def.ehp || 0) : 0,
        maxHitMin: def && def.maxHit ? (Number.isFinite(def.maxHit.min) ? Math.round(def.maxHit.min) : def.maxHit.min) : 0,
        weakestType: def?.maxHit?.weakestType || "phys",
        blockPct: def ? +(def.blockPct || 0) : 0,
        spiritReserved: spInfo?.reservedSpirit ?? def?.budget?.reservedSpirit ?? 0,
        spiritTotal: spInfo ? spInfo.totalSpirit : (def ? Math.round(def.totalSpirit || 0) : 100),
      };
    };

    const sumI = makeSetSummary("I", set1SharePct, def1 || def2);
    const sumII = makeSetSummary("II", set2SharePct, def2 || def1);
    const hasSet1CrossBuff = crossSetBuffs.some((b) => b.sourceSet === "I");
    const hasSet2CrossBuff = crossSetBuffs.some((b) => b.sourceSet === "II");
    const activeSets = [];
    const sumIII = params.def3 && makeSetSummary("III",100,params.def3);
    if (sumIII) activeSets.push(sumIII);
    if (sumI.sharePct > 0 || hasSet1CrossBuff) activeSets.push(sumI);
    if (sumII.sharePct > 0 || hasSet2CrossBuff) activeSets.push(sumII);
    if (!activeSets.length) activeSets.push(defenceSetUsed === "II" ? sumII : sumI);

    // mixedSetWarning: ONLY non-null when BOTH Set I and Set II have >0% active combat share
    // AND one active set's weakest Max Hit is >= 30% lower than the other.
    let mixedSetWarning = null;
    if (sumI.sharePct > 0 && sumII.sharePct > 0 && def1?.maxHit && def2?.maxHit) {
      const mh1 = def1.maxHit.min;
      const mh2 = def2.maxHit.min;
      if (Number.isFinite(mh1) && Number.isFinite(mh2) && mh1 > 0 && mh2 > 0) {
        const hi = Math.max(mh1, mh2);
        const lo = Math.min(mh1, mh2);
        const gap = (hi - lo) / hi;
        if (gap >= 0.3) {
          const pct = Math.round(gap * 100);
          const lowSet = mh1 < mh2 ? sumI : sumII;
          const highSet = mh1 < mh2 ? sumII : sumI;
          const lowLbl = lowSet.offhandName
            ? `${lowSet.weaponName} + ${lowSet.offhandName}`
            : lowSet.weaponName;
          const highLbl = highSet.offhandName
            ? `${highSet.weaponName} + ${highSet.offhandName}`
            : highSet.weaponName;
          mixedSetWarning = `Set ${lowSet.set} (${lowLbl}) Max Hit is ${pct}% lower than Set ${highSet.set} (${highLbl})`;
        }
      }
    }

    // Lightweight algebraic sanity invariants
    const violations = Array.isArray(extraViolations) ? extraViolations.slice() : [];
    if (Array.isArray(breakdown) && breakdown.length > 0) {
      let weightSumExact = 0;
      let hasNaNWeight = false;
      for (const b of breakdown) {
        const w = b.weightExact ?? b.weight;
        if (!Number.isFinite(w) || w < 0) hasNaNWeight = true;
        else weightSumExact += w;

        const assigned = b.assignedWeaponSet || resolveSkillWeaponSet(build, b.skillIdx);
        if ((assigned === "set1" || assigned === "set2") && b.weaponSet && b.weaponSet !== assigned) {
          violations.push({
            code: "weapon_set_mismatch",
            message: `${b.name || "Skill"} assigned to ${assigned} but evaluated on ${b.weaponSet}`,
            detail: { skillIdx: b.skillIdx, assigned, evaluated: b.weaponSet },
          });
        }
      }
      if (hasNaNWeight || Math.abs(weightSumExact - 100) > 0.5) {
        violations.push({
          code: "rotation_weight_sum",
          message: `Rotation weights did not normalize to 100% (got ${hasNaNWeight ? "NaN" : weightSumExact.toFixed(2)}%)`,
          detail: { weightSumExact, hasNaNWeight },
        });
      }
    }

    return {
      activeSets,
      allSets: sumIII ? {III:sumIII} : { I: sumI, II: sumII },
      dominantSet,
      autoDefenceSet,
      defenceSetUsed,
      defenceSource,
      mixedSetWarning,
      crossSetBuffs: crossSetBuffs.slice(),
      paintModeScored,
      invariants: {
        ok: violations.length === 0,
        violations,
      },
    };
  }

  function aggregateRotationAilments(entries) {
    if (!Array.isArray(entries) || !entries.length) return null;
    if (entries.length === 1 && entries[0]?.eval?.ailments) {
      return entries[0].eval.ailments;
    }
    const r2 = (v) => +Number(v || 0).toFixed(2);
    const r1 = (v) => +Number(v || 0).toFixed(1);
    let wSum = 0;
    for (const e of entries) wSum += e.weightExact ?? e.weight ?? 0;
    if (!(wSum > 0)) wSum = 100;

    let pDps = 0, pTot = 0, pChance = 0, pMag = 0, pDur = 0, pMax = 1, pExp = 0, pPer = 0, pW = 0;
    let bDps = 0, bTot = 0, bChance = 0, bMag = 0, bDur = 0, bAggCh = 0, bAggM = 1, bW = 0;
    let iDps = 0, iTot = 0, iChance = 0, iFlamm = 0, iMag = 0, iDur = 0, iW = 0;
    let totalAilDps = 0;
    let shChance = 0, shEff = 0, shMag = 1, shDur = 8;
    let chEff = 0, chMag = 1, chDur = 8;
    let bestFreeze = { buildupPerHitPct: 0, hitsToTrigger: null, secondsToTrigger: null };
    let bestElec = { buildupPerHitPct: 0, hitsToTrigger: null, secondsToTrigger: null };
    let bestStun = { buildupPerHitPct: 0, hitsToTrigger: null, secondsToTrigger: null };
    let bestPin = { buildupPerHitPct: 0, hitsToTrigger: null, secondsToTrigger: null };
    let bestAb = { perHit: 0, enemyArmour: 0, hitsToFullBreak: null, secondsToFullBreak: null };
    let enemyLevel = 80, enemyAilmentThreshold = 65527, enemyPoiseThreshold = 213635;

    for (const e of entries) {
      const a = e.eval?.ailments;
      if (!a) continue;
      const w = (e.weightExact ?? e.weight ?? 0) / wSum;
      enemyLevel = a.enemyLevel;
      enemyAilmentThreshold = a.enemyAilmentThreshold;
      enemyPoiseThreshold = a.enemyPoiseThreshold;
      totalAilDps += (a.totalAilmentDps || 0) * w;

      pDps += (a.poison.dps || 0) * w;
      pTot += (a.poison.totalDamage || 0) * w;
      if (a.poison.chance > 0) {
        pChance += a.poison.chance * w;
        pMag += a.poison.magnitudeMult * w;
        pDur += a.poison.duration * w;
        pMax = Math.max(pMax, a.poison.maxStacks || 1);
        pExp += a.poison.expectedStacks * w;
        pPer += a.poison.perStackDps * w;
        pW += w;
      }

      bDps += (a.bleed.dps || 0) * w;
      bTot += (a.bleed.totalDamage || 0) * w;
      if (a.bleed.chance > 0) {
        bChance += a.bleed.chance * w;
        bMag += a.bleed.magnitudeMult * w;
        bDur += a.bleed.duration * w;
        bAggCh = Math.max(bAggCh, a.bleed.aggravatedChance || 0);
        bAggM = Math.max(bAggM, a.bleed.aggravatedMult || 1);
        bW += w;
      }

      iDps += (a.ignite.dps || 0) * w;
      iTot += (a.ignite.totalDamage || 0) * w;
      if (a.ignite.chance > 0) {
        iChance += a.ignite.chance * w;
        iFlamm += a.ignite.flammability * w;
        iMag += a.ignite.magnitudeMult * w;
        iDur += a.ignite.duration * w;
        iW += w;
      }

      if (a.shock.chance > shChance) {
        shChance = a.shock.chance;
        shEff = a.shock.effectPct;
        shMag = a.shock.magnitudeMult;
        shDur = a.shock.duration;
      } else if (shEff === 0 && a.shock.effectPct > 0) {
        shEff = a.shock.effectPct;
        shMag = a.shock.magnitudeMult;
        shDur = a.shock.duration;
      }
      if (a.chill.effectPct > chEff) {
        chEff = a.chill.effectPct;
        chMag = a.chill.magnitudeMult;
        chDur = a.chill.duration;
      } else if (chMag === 1 && a.chill.magnitudeMult !== 1) {
        chMag = a.chill.magnitudeMult;
      }
      if ((a.freeze.buildupPerHitPct || 0) > bestFreeze.buildupPerHitPct) bestFreeze = a.freeze;
      if ((a.electrocute.buildupPerHitPct || 0) > bestElec.buildupPerHitPct) bestElec = a.electrocute;
      if ((a.heavyStun.buildupPerHitPct || 0) > bestStun.buildupPerHitPct) bestStun = a.heavyStun;
      if ((a.pin.buildupPerHitPct || 0) > bestPin.buildupPerHitPct) bestPin = a.pin;
      if ((a.armourBreak.perHit || 0) > bestAb.perHit) bestAb = a.armourBreak;
    }

    return {
      poison: {
        chance: pW > 0 ? r2(pChance / pW) : 0,
        magnitudeMult: pW > 0 ? r2(pMag / pW) : 1,
        duration: pW > 0 ? r2(pDur / pW) : POE2_AILMENT_CONST.POISON_DURATION_BASE,
        maxStacks: pMax,
        expectedStacks: pW > 0 ? r2(pExp / pW) : 0,
        perStackDps: pW > 0 ? r2(pPer / pW) : 0,
        dps: r2(pDps),
        totalDamage: r2(pTot),
      },
      bleed: {
        chance: bW > 0 ? r2(bChance / bW) : 0,
        magnitudeMult: bW > 0 ? r2(bMag / bW) : 1,
        duration: bW > 0 ? r2(bDur / bW) : POE2_AILMENT_CONST.BLEED_DURATION_BASE,
        aggravatedChance: r1(bAggCh),
        aggravatedMult: r2(bAggM),
        dps: r2(bDps),
        totalDamage: r2(bTot),
      },
      ignite: {
        chance: iW > 0 ? r2(iChance / iW) : 0,
        flammability: iW > 0 ? r2(iFlamm / iW) : 0,
        magnitudeMult: iW > 0 ? r2(iMag / iW) : 1,
        duration: iW > 0 ? r2(iDur / iW) : POE2_AILMENT_CONST.IGNITE_DURATION_BASE,
        dps: r2(iDps),
        totalDamage: r2(iTot),
      },
      totalAilmentDps: r2(totalAilDps),
      shock: { chance: r2(shChance), effectPct: r2(shEff), magnitudeMult: r2(shMag), duration: r2(shDur) },
      chill: { effectPct: r2(chEff), magnitudeMult: r2(chMag), duration: r2(chDur) },
      freeze: bestFreeze,
      electrocute: bestElec,
      heavyStun: bestStun,
      pin: bestPin,
      armourBreak: bestAb,
      enemyLevel,
      enemyAilmentThreshold,
      enemyPoiseThreshold,
    };
  }

  // Painting the first set-specific node must use the same weapon selection
  // on both sides of the comparison, even before the build has a split tree.
  function rotationSetPolicy(build, playstyle, rot, options) {
    if (options.set === "III") return {useDualEval:false, manualDefOverride:null};
    const hasDualTree =
      (Array.isArray(build?.set1) && build.set1.length > 0) ||
      (Array.isArray(build?.set2) && build.set2.length > 0);
    const hasSet2SkillInRot = rot.some(r => resolveSkillWeaponSet(build,r.skillIdx) === "set2");
    const set2UtilFlags = getCrossSetUtilityFlags(build, playstyle, "set2");
    const set1UtilFlags = getCrossSetUtilityFlags(build, playstyle, "set1");
    const hasSet2Gear = hasWeaponSet2Gear(build);
    const manualDefOverride =
      playstyle.defenceSetOverride === "I" || playstyle.defenceSetOverride === "II"
        ? playstyle.defenceSetOverride
        : null;
    const hasActiveCrossSetSwap =
      (set2UtilFlags.any && (hasDualTree || hasSet2Gear)) ||
      (set1UtilFlags.any && hasSet2SkillInRot);
    const useDualEval =
      !options.strictSet &&
      (hasDualTree ||
        hasSet2SkillInRot ||
        hasActiveCrossSetSwap ||
        manualDefOverride === "II" ||
        ["set1", "set2"].includes(options.paintMode || options.weaponSet) ||
        (options.includeAllSets === true && hasSet2Gear));

    return { useDualEval, set1UtilFlags, set2UtilFlags, manualDefOverride };
  }

  // PoB 2 1_0, 18719539. Keep the datamined curves and Playability's cost
  // model shared between the browser and the engine's isolated Node VM.
  let loopData;
  function configureTriggerLoops(data) {
    loopData = data.ir?.triggerKind && data.playability ? data : null;
    invalidateCache();
  }

  const loopScalingCache = new WeakMap();
  function interpolateLoopScaling(gem, level, profile, part) {
    const fallback = estimatedGemScaling(profile, level);
    const phase = gem.statSets?.find(s => s.index === part);
    const levels = Object.keys(gem.levels || {}).map(Number).sort((a, b) => a - b);
    const a = levels.filter(n => n <= level).pop() ?? levels[0];
    const b = levels.find(n => n >= level) ?? a;
    const lo = phase?.levels?.[a] || gem.levels?.[a], hi = phase?.levels?.[b] || gem.levels?.[b];
    const timing = {
      cooldown: gem.levels?.[a]?.cooldown ?? gem.cooldown ?? 0,
      additionalAttackTime: gem.levels?.[a]?.additionalAttackTime ?? gem.additionalAttackTime ?? 0,
      part: phase?.label || gem.statSets?.[0]?.label,
    };
    const interpolate = (x, y) => a === b || !x || !y ? x : x * Math.pow(y / x, (level - a) / (b - a));
    if (fallback.kind === "attack" && lo?.damageEffectiveness) {
      const effectiveness = interpolate(lo.damageEffectiveness, hi.damageEffectiveness);
      if (gem.id==="IceStrike" || gem.id==="TempestFlurry") timing.strikeStats=phase?.constantStats;
      const stageSpeed=1+(timing.strikeStats?.["supplementary_stat_container_attack_speed_+%_final"] || 0)/100;
      return { ...fallback, ...timing, effectiveness, effectivenessPct:Math.round(effectiveness*100),
        speedMult:stageSpeed*(1 + (gem.attackSpeedMult || 0)/100) };
    }
    const interval=gem.constantStats?.tornado_base_damage_interval_ms;
    const castTime=gem.castTime || interval/1000;
    if (fallback.kind !== "spell" || !lo?.baseDamage || !castTime) return { ...fallback, ...timing };
    const ranges = {};
    for (const [type, range] of Object.entries(lo.baseDamage)) {
      ranges[type] = range.map((v, i) => Math.round(interpolate(v, hi.baseDamage?.[type]?.[i])));
    }
    const sum = i => Object.values(ranges).reduce((n,r) => n+r[i], 0);
    return { ...fallback, ...timing, ranges, baseMin:sum(0), baseMax:sum(1), baseAvg:(sum(0)+sum(1))/2, baseHitsPerSec: 1 / castTime,
      // The exported baseEffectiveness already scales the spell's base ranges.
      addedEff: 1, baseCrit: lo.baseCrit ?? phase?.baseCrit ?? gem.baseCrit ?? (interval?0:fallback.baseCrit) };
  }

  // CalcTriggers.calcFreezeRate: ignore hits while frozen and skip runs of
  // identical hits between penalty expiries. Measure the last 32 of 64 cycles.
  function freezeEvents(rate, buildup, duration) {
    if (!(rate > 0 && buildup > 0)) return 0;
    // If the first penalty has expired by the next Freeze, every
    // subsequent cycle is identical and one cycle gives the exact mean.
    let hit = 0, start = 0;
    const expiry = [];
    for (let i = 0; i < 64; i++) {
      if (i === 32) start = hit;
      expiry.push(hit + 14 * rate);
      hit += Math.max(1, Math.ceil(duration * rate - 1e-9));
      let remaining = 100;
      while (true) {
        while (expiry.length && expiry[0] <= hit + 1e-9) expiry.shift();
        const gain = buildup / (1 + 5 * expiry.length);
        const needed = Math.ceil(remaining / gain - 1e-9);
        const available = expiry.length ? Math.ceil(expiry[0] - hit - 1e-9) : Infinity;
        if (needed <= available) {
          hit += needed - 1;
          break;
        }
        remaining -= available * gain;
        hit += available;
      }
      if (i === 0 && hit >= 14 * rate) return rate / hit;
    }
    return 32 * rate / (hit - start);
  }

  function triggerIndex(group) {
    return loopData?.ir.triggerIndex(group) ?? -1;
  }

  // Active socket selection depends only on the ordered gem names and
  // curve lookup. Editors can mutate a group in place between previews.
  const activeSockets=new WeakMap();
  function activeIndex(group,trigger,getCurve=loopData?.getGemCurve) {
    if (!loopData || !Array.isArray(group)) return 0;
    if (group.length<2 && trigger==null) return 0;
    const saved=trigger==null && activeSockets.get(group);
    if (saved && saved.getCurve===getCurve && saved.names.length===group.length &&
        group.every((g,i)=>(g?.name || g)===saved.names[i])) return saved.index;
    const index=loopData.ir.activeIndex(group,g=>SupportAdvisor.getMetaSocketRule(
      SupportAdvisor.activeCurve(g?.name || g,getCurve)),trigger);
    if (trigger==null) activeSockets.set(group,{names:group.map(g=>g?.name || g),index,getCurve});
    return index;
  }

  function skillSet(build,idx) {
    const ws = resolveSkillWeaponSet(build,idx,build.skills?.[idx]?.[activeIndex(build.skills?.[idx])]);
    return ws==="set3" ? "III" : ws==="set2" ? "II" : "I";
  }

  function eligibleTriggerSpell(name, gem) {
    const active = SupportAdvisor.activeCurve(name,loopData.getGemCurve);
    if (SupportAdvisor.getMetaSocketRule(active)) return SupportAdvisor.canSocketActiveInMeta(active,gem);
    const t = gem?.skillTypes || [];
    return t.includes("Spell") && t.includes("Triggerable") && !t.includes("InbuiltTrigger") && !t.includes("Triggered");
  }

  // CalcTriggers.lua discards overflow, including after each independent
  // half-cost refund. All linked spells share one Energy pool.
  function eventsToTrigger(costs, energy, refund) {
    if (!energy) return Infinity;
    if (!refund) return Math.ceil(costs.reduce((sum, cost) => sum + cost, 0) / energy - 1e-9);
    let outcomes = [[0, 1]];
    for (const cost of costs) {
      outcomes = outcomes.flatMap(([spent, p]) =>
        [[spent + cost, p * (1 - refund)], [spent + cost / 2, p * refund]]);
    }
    return outcomes.reduce((sum, [spent, p]) => sum + p * Math.ceil(spent / energy - 1e-9), 0);
  }

  function loopEvents(kind, ev, power, meta, u) {
    const d = ev?.eventData;
    const hits = d?.hitRate || 0;
    const melee = ev?.profile.tags.isMelee && ev.profile.tags.isAttack;
    const igniteRate = hits * (d?.ignite || 0) / 100;
    if (kind === "glory") return { rate: igniteRate, gain: power };
    if (kind==="block") return {rate:meta.blocksPerSec ?? (meta.incomingHitsPerSec||0)*meta.blockPct/100,gain:25};
    if (kind==="dodge") {
      const move=Math.max(0,meta.movementSpeedMod ?? 1);
      const metres=Math.floor((meta.rollDistance ?? 4.6)*Math.sqrt(move)+1e-9);
      return {rate:metres*(meta.rollsPerSec ?? Math.sqrt(move*(meta.rollSpeedMod ?? 1))),gain:2};
    }
    if (kind==="barrier") return {rate:meta.esHitsPerSec||0,gain:(meta.esDamagePerHit||0)/10};
    if (kind==="slinger") return {rate:ev?.profile.tags.isSpell ? meta.castRate : 0,gain:20*meta.baseCastTime};
    if (kind==="stun" || kind==="reaper") {
      if (kind==="reaper") return {rate:melee ? Math.min(hits,meta.killsPerSec||0) : 0,gain:30*power};
      const heavy=meta.heavyStunsPerSec||0,light=meta.stunsPerSec||0;
      return {rate:melee ? Math.min(hits,heavy+light) : 0,gain:power*(10*heavy+2*light)/(heavy+light||1)};
    }
    if (kind === "kill") {
      // No simulated kills in PoB. Require measured rates and, for persistent
      // minions, effective relative defensiveness including any level penalty.
      return meta.death
        ? { rate: meta.deathsPerSec || 0, gain: (meta.minionDefensivenessPct || 0) / 2 }
        : { rate: melee ? Math.min(hits, meta.killsPerSec || 0) : 0, gain: 3 * power };
    }
    if (!d) return { rate: 0, gain: 0 };
    const scaled = damage => power * Math.min(1, damage / d.enemyAilmentThreshold);
    if (kind === "crit") return { rate: d.critRate, gain: scaled(d.crit) };
    if (kind === "hit") return { rate: melee ? hits : 0, gain: scaled(3 * d.combined) };
    const events = {
      ignite: { rate: igniteRate, gain: scaled(d.igniteDamage) },
      shock: { rate: hits * d.shock / 100, gain: power },
      freeze: { rate: freezeEvents(hits, d.freeze, 4 * (1 + u.freezeDuration / 100)), gain: 10 * power },
    };
    if (kind !== "ailment") return events[kind];
    const sorted = Object.keys(events).sort((a,b) => events[b].rate - events[a].rate);
    const rate = sorted.reduce((sum, k) => sum + events[k].rate, 0);
    const energy = sorted.reduce((sum, k) => sum + events[k].rate * events[k].gain, 0);
    return { rate, gain: rate ? energy / rate : 0, kind: sorted[0], events };
  }

  // CalcTriggers.lua 682-685 and 948-977. These are secondary attacks,
  // separate from both the manual rotation and linked spell loops.
  function monkTriggers(build,rotation,options) {
    const out=[];
    for (const [name,node] of [["Elemental Expression",52448],["Hollow Resonance",17356]]) {
      const expression=node===52448;
      let best;
      for (const b of rotation.breakdown) {
        const {agg,defences}=rotation[b.weaponSet] || rotation;
        const ctx=agg.buildContext;
        if (!ctx.groups.some(g=>g.evidence.includes("node:"+node)) ||
            !ctx.groups.some(g=>g.idx===b.skillIdx && g.actor==="player")) continue;
        const e=b.eval,t=e.profile.tags;
        if (!t.isHit || t.isTotem || t.isMinion || t.isTrap || b.name===name ||
            (expression && !(t.isMelee && t.isAttack))) continue;
        const rate=e.usesPerSec*b.weightExact/100;
        const chance=e.effCritChance/100*(e.mitigation!=="absolute" && t.isAttack ? e.hitChance/100 : 1);
        if (rate*chance>0 && (!best || rate*chance>best.rate*best.chance))
          best={b,agg,defences,rate,chance};
      }
      if (!best) continue;
      const {b,agg,defences:d,rate,chance}=best;
      const gem=loopData.getGemCurve(name,"active");
      if (!gem) continue;
      const level=loopData.playability.inferLegalGemLevel(gem,build.level);
      const base=gem.levels[level];
      const recovery=Math.max(.01,1+(agg.utility.cooldownRecovery+agg.utility.triggerCooldownRecovery)/100);
      const cooldown=expression ? Math.ceil(base.cooldown/recovery/.033)*.033 : base.cooldown/recovery;
      const perSecond=expression ? rate/(Math.max(0,Math.ceil(cooldown*rate-1e-9)-1)+1/chance) : Math.min(1/cooldown,rate*chance);
      const attributes=d.totalStr+d.totalInt+d.totalDex;
      const parts=[];
      for (const [i,type,stat] of expression ? [[2,"fire",d.totalStr],[3,"cold",d.totalInt],[4,"lightning",d.totalDex]] : [[1,"physical",1]]) {
        const frequency=perSecond*(expression ? attributes ? stat/attributes : 1/3 : 1);
        const prof=deriveSkillProfile([name],build,agg);
        if (expression) {
          prof.conversionPlan=conversionPlan([{from:"physical",to:type,pct:100}],prof.conversions || []);
          prof.tags={...prof.tags,isAoE:i===2,isProjectile:i===3};
        }
        const ev=evaluateSkill(build,prof,{...options,agg,defences:d,playstyle:rotation.playstyle,
          set:agg.set,_loopGem:gem,_baseGemLevel:level,_quality:0,_statSet:i,
          _eventRate:frequency,_triggerRate:frequency,_fast:true});
        parts.push({type,frequency,hitDps:ev.hitDpsRaw});
      }
      out.push({name,source:b.name,cooldown,perSecond,parts,manaPerSecond:perSecond*(base.manaCost || 0)});
    }
    return out;
  }

  // Project gated grants separately from steady-state hit DPS and EHP.
  // The unselected Elemental Storm stat set in PoB has no damage.
  function casterGrants(build,rotation,options) {
    const out=[],sc=options.scenario||{};
    for (const group of rotation.agg.buildContext.groups) {
      if (!group.evidence.some(s=>s.startsWith("node:"))) continue;
      const name=group.name,gem=loopData.getGemCurve(name,"active");
      if (!gem || AtlasBuildContext.minionBases[name]) continue;
      const level=loopData.playability.inferLegalGemLevel(gem,build.level);
      const row=gem.levels[level],stats={...gem.constantStats,...row?.extraStats};
      const u=rotation.agg.utility;
      const recovery=Math.max(.01,1+u.cooldownRecovery/100);
      const item={name,level,mana:row?.manaCost||0,cooldown:Math.ceil((row?.cooldown||0)/recovery/.033)*.033,
        duration:Math.ceil((stats.base_skill_effect_duration||0)*(1+u.duration/100)/33)*.033};
      if (name==="Temporal Rift") item.history=stats.temporal_rift_snapshot_interval*stats.temporal_rift_maximum_snapshots/1000;
      if (name==="Moment of Vulnerability") item.sharedPct=stats["time_rip_damage_share_%"];
      if (name==="Inevitable Agony") item.recordedPct=stats["curse_pain_synchronisation_base_recorded_damage_%_to_apply"];
      if (name==="Align Fate") item.interval=stats.base_cooldown_modifiable_repeat_interval_ms/1000/recovery;
      if (stats.unleash_the_elements_base_trigger_frequency_ms)
        item.interval=stats.unleash_the_elements_base_trigger_frequency_ms/1000;
      if (gem.glory) {
        item.glory=AtlasBuildContext.gloryCost(gem,level);
        item.ready=item.glory == null ? null : (sc.glory||0)>=item.glory;
      }
      if (name==="Elemental Storm") {
        item.perSecond=0;
        item.hitDps=0;
        for (const b of rotation.breakdown) {
          const e=b.eval,t=e.profile.tags;
          const {agg,defences}=rotation[b.weaponSet]||rotation;
          const hit=e.damageFlow?.outputs?.hitByType;
          if (!agg.mechanics.tempestCaller || !t.isSpell || !t.isHit || t.isTotem || e.minion || b.name===name ||
              !hit || !(hit.fire+hit.cold+hit.lightning>0)) continue;
          const rate=e.usesPerSec*b.weightExact/100,chance=e.effCritChance/100;
          if (!(chance>0 && rate>0)) continue;
          const speed=1+(agg.utility.cooldownRecovery+agg.utility.triggerCooldownRecovery)/100;
          const cooldown=Math.ceil(row.cooldown/Math.max(.01,speed)/.033)*.033;
          const perSecond=rate/(Math.max(0,Math.ceil(cooldown*rate-1e-9)-1)+1/chance);
          if (perSecond<=item.perSecond) continue;
          const overlaps=item.duration*perSecond;
          Object.assign(item,{source:b.name,cooldown,perSecond,overlaps,manaPerSecond:item.mana*perSecond});
          const part=gem.statSets.find(s=>s.label.toLowerCase()===sc.stormElement);
          if (!part) continue;
          const prof=deriveSkillProfile([name],build,agg);
          const ev=evaluateSkill(build,prof,{...options,agg,defences,playstyle:rotation.playstyle,
            set:agg.set,_loopGem:gem,_baseGemLevel:level,_quality:0,_statSet:part.index,
            _eventRate:overlaps*1000/stats.tornado_base_damage_interval_ms,_triggerRate:perSecond,_fast:true});
          item.hitDps=ev.hitDpsRaw;
          item.element=sc.stormElement;
        }
      }
      out.push(item);
    }
    return out;
  }

  function calculateTriggerLoops(build, rotation, options, cache = {}) {
    const { ir, playability, getGemCurve, gemCurves } = loopData;
    const ctx = { BE: BuildEval, gemCurves };
    const spirit = rotation.receipt?.spiritBySet;
    const loops = [], entries = [];
    const curves = cache.curves ||= new Map();
    function curve(name) {
      if (!curves.has(name)) curves.set(name, getGemCurve(name));
      return curves.get(name);
    }
    const optionsBySet = {};
    const skillOptions = (ws) => {
      if (optionsBySet[ws]) return optionsBySet[ws];
      const set = ws === "set3" ? "III" : ws === "set2" ? "II" : "I";
      const { agg, defences } = rotation[ws] || rotation;
      return optionsBySet[ws] = { ...options, set, agg, defences, playstyle: rotation.playstyle, usePlaystyle: true,
        _fast: true, autoDeriveUptimes: false, _skipAilmentDetails: false,
        _equippedWeapon: (options.set === set && options._equippedWeapon) || getEquippedWeapon(build, set, { allowLockedWeaponFallback: set === "II" }),
        overrides: null };
    };
    // DAG roots are exclusively player-used rotation entries. Linked spells
    // are leaves even when their damage could inflict another ailment.
    const sources = [];
    for (const b of rotation.breakdown) {
      const source = build.skillDetails?.[b.skillIdx]?.gems?.[0];
      const gem = (source?.name === b.name && curve(source.skillId)) || curve(b.name);
      if (!gem || ir.triggerKind(b.name) || !b.eval.profile.tags.isHit ||
          build.skillDetails?.[b.skillIdx]?.enabled === false || build.skillDetails?.[b.skillIdx]?.gems?.[0]?.enabled === false ||
          b.eval.profile.tags.isTotem || gem.skillTypes?.some(t => /^(Triggered|InbuiltTrigger|UsedByProxy|OtherThingUsesSkill|Totem|Trap|Mine|Minion)$/.test(t))) continue;
      // CalcSetup.getGrantedSkillLevel: default attacks scale with character
      // level even if XML carries a higher level on the weapon skill.
      const sourceLevel = gem.id?.startsWith("PlayerDefault")
        ? (cache["sourceLevel:" + b.skillIdx] ??= playability.inferLegalGemLevel(gem, build.level)) : b.eval.gemLevel;
      const ev = b.eval.eventCurve===gem && b.eval.gemLevel===sourceLevel ? b.eval :
        evaluateSkill(build, b.eval.profile, { ...skillOptions(b.weaponSet),
        skillIdx: b.skillIdx, _baseGemLevel: sourceLevel, _loopGem: gem });
      const energyScale = 1 + (gem.constantStats?.["active_skill_energy_generated_+%_final"] || 0) / 100;
      sources.push({ ...b, ev, energyScale });
    }
    for (const [index, group] of build.skills.entries()) {
      const metaIndex = ir.triggerIndex(group);
      if (metaIndex < 0) continue;
      const triggerName = group[metaIndex], kind = ir.triggerKind(triggerName);
      const details = build.skillDetails?.[index];
      if (!kind || details?.enabled === false || details?.gems?.[metaIndex]?.enabled === false) continue;
      const meta = {...options.scenario,...build.skillMeta?.[index]};
      if (meta.enabled===false) continue;
      const independent=/minion death/i.test(triggerName) || kind==="block" || kind==="dodge" || kind==="barrier";
      const invocation=curve(triggerName)?.constantStats?.generic_ongoing_trigger_maximum_energy;
      const third = rotation.primarySet==="III";
      const ws = third ? "set3" : resolveSkillWeaponSet(build,index);
      if (third ? !usesThirdSet(build,index) : ws==="set3") continue;
      const glory = kind === "glory", death = /minion death/i.test(triggerName);
      const level = Math.max(1, Math.min(40, Number(options.gemLevel || meta.level || details?.gems?.[metaIndex]?.level) || defaultGemLevel(build)));
      const quality = Number(details?.gems?.[metaIndex]?.quality) || 0;
      const uptimeOverride = meta.triggerUptime == null ? null : Math.max(0, Math.min(100, Number(meta.triggerUptime) || 0));
      const uptime = rotation.playstyle.target === "boss" ? (uptimeOverride ?? 100) / 100 : 1;
      const disabled = getDisabledSupportsForGroup(build, group, index);
      const links = (skillOptions(ws).defences.links?.groups[index] || group.map((name, i) => ({ name: String(name || ""), i, gem: curve(name) })))
        .filter(l => l.i !== metaIndex && !disabled.has(l.name.toLowerCase()) && details?.gems?.[l.i]?.enabled !== false)
        .slice(0, 5);
      const supports = links.filter(l => l.gem?.gemType === "support");
      const spellSupports = supports.filter(({ gem }) => !gem.excludeSkillTypes?.includes("Triggered") &&
        !gem.requireSkillTypes?.some(t => t === "GeneratesEnergy" || t === "Meta"));
      const supportStat = stat => supports.reduce((sum, s) => sum + (s.gem.statLines?.find(l => l.stat === stat)?.value || 0), 0);
      const spells = glory ? [{ name: "Ancestral Cry", i: metaIndex, gem: curve("Ancestral Cry") }]
        : links.filter(l => eligibleTriggerSpell(triggerName, l.gem));
      const addedMs = supportStat("total_cast_time_+_ms");
      const requiredGlory = glory && AtlasBuildContext.gloryCost(spells[0].gem);
      if (glory && !requiredGlory) continue;
      const costs = glory ? [requiredGlory] : spells.map(l => Math.max(0, 100 * l.gem.castTime + addedMs / 5));
      const energyThreshold = costs.reduce((a,b) => a + b, 0);
      const supportRefund = supportStat("trigger_skills_refund_half_energy_spent_chance_%");
      let best;
      const candidates = independent ? [] : sources.filter(b => ws === "both" || ws === b.weaponSet);
      for (const b of candidates.length ? candidates : [null]) {
        const weaponSet = b?.weaponSet || (ws === "both" ? (rotation.primarySet === "II" ? "set2" : "set1") : ws);
        const opts = skillOptions(weaponSet);
        const { utility: u, offense } = opts.agg;
        const event = loopEvents(kind, b?.ev, Number(meta.monsterPower) || 20, { ...meta, death,
          movementSpeedMod:meta.movementSpeedMod ?? Math.max(.1,1+(u.moveSpeed || 0)/100),
          blockPct:opts.defences.blockPct || 0,castRate:b?.eval.usesPerSec || 0,baseCastTime:curve(b?.name)?.castTime || 0 }, offense);
        const metaGem = curve(triggerName) || curve(kind === "crit" ? "Cast on Critical" :
          kind === "hit" ? "Fire Spell on Hit" : "Cast on Elemental Ailment");
        const qualityScale = metaGem?.qualityStats?.find(s => s.stat === "energy_generated_+%")?.perQuality || 0;
        const levelInc = metaGem?.levels?.[level]?.extraStats?.["energy_generated_+%"] ?? 0;
        const mult = glory ? 1 + u.gloryGen / 100 :
          (1 + (levelInc + qualityScale * quality + u.metaEnergy + supportStat("energy_generated_+%")) / 100) *
          u.metaEnergyMoreMult * (kind === "kill" ? 1 : b?.energyScale ?? 1);
        const energyPerEvent = Math.min(invocation || Infinity,Math.max(0, Math.floor(event.gain * mult * 100 + 1e-9) / 100));
        const eventsPerSec = Math.max(0, event.rate * uptime * (death ? 1 : (b?.weightExact ?? 100) / 100));
        const refund = glory ? 0 : Math.min(1, (supportRefund + u.energyRefundChance) / 100);
        const events = invocation ? (energyThreshold>invocation || !energyPerEvent ? Infinity :
          energyThreshold*(1-refund/2)/energyPerEvent) : eventsToTrigger(costs, energyPerEvent, refund);
        const passive = glory ? opts.agg.buildContext.glory.perSecond : 0;
        const raw = (events > 0 ? eventsPerSec / events : 0) + (glory ? passive / costs[0] : 0);
        if (!best || raw > best.raw) best = { b, event, opts, raw, eventsPerSec, energyPerEvent };
      }
      const { b, event, opts, raw, eventsPerSec, energyPerEvent } = best;
      const u = opts.agg.utility;
      const duration = glory ? 8 * (1 + (u.ancestralCryDuration + u.duration + opts.agg.offense.warcryDuration) / 100) *
        (1 + (0.5 + quality / 100) * Math.max(0, Number(meta.enduranceCharges) || 0)) : 0;
      // Planner assumption: no Glory refill during Kaom. Manual Cry immediately
      // after refill. Storage modifiers do not change the 100 Glory cost.
      const rawCastsPerSec = glory && raw ? 1 / (duration + 0.8 / Math.max(.01, 1 + opts.agg.offense.warcrySpeed / 100) + 1 / raw) : raw;
      for (const link of spells.length ? spells : [null]) {
        const gem = link?.gem;
        const free = kind === "hit";
        const target = gem && SupportAdvisor.supportedTypes({...gem,skillTypes:[...gem.skillTypes,"Triggered"]},spellSupports);
        const applicable = spellSupports.filter(s=>target && SupportAdvisor.supportsSkillTypes(target,s.gem));
        const profileKey = index + ":" + link?.i + ":" + opts.set + ":" + applicable.map(l=>l.i).join();
        const profile = gem && (cache[profileKey] ||= deriveSkillProfile([link.name, ...applicable.map(l => l.name)], build, opts.agg));
        // Price supports first. Evaluate damage only once the shared Mana
        // budget, cooldown and uptime have determined the actual hit rate.
        const gemLevel = Number(options.gemLevel || details?.gems?.[link?.i]?.level) || level;
        const spellOpts = {
          ...opts, _loopGem: gem, _baseGemLevel: gemLevel, _quality:details?.gems?.[link?.i]?.quality,
          _triggerIncrease: u.triggeredSpellDamage + (free ? level * (/^fire spell/i.test(triggerName) ? 20 : 10) : 0),
          _triggerMore: kind === "crit" ? 0.8 : kind === "kill" && !death ? 1.5 : 1,
        };
        const cooldown = Math.max(gem?.cooldown || 0, kind === "kill" && !death ? 0.2 : 0);
        const qualityCdr = gem?.qualityStats?.find(s => s.stat === "base_cooldown_speed_+%")?.perQuality || 0;
        const recovery = u.cooldownRecovery + u.triggerCooldownRecovery +
          qualityCdr * (Number(details?.gems?.[link?.i]?.quality) || 0) + supportStat("support_cooldown_reduction_cooldown_recovery_+%");
        const ticks = Math.ceil(cooldown / Math.max(0.01, 1 + recovery / 100) / 0.033);
        const invocationCap=invocation && energyThreshold ? Math.floor(invocation/energyThreshold)/
          (Math.ceil((curve(triggerName).cooldown || .2)/Math.max(.01,1+u.cooldownRecovery/100)/.033)*.033) : Infinity;
        const cap = ticks || Number.isFinite(invocationCap) ? Math.min(invocationCap,ticks ? 1/(ticks*.033) : Infinity) : null;
        const blocked = !glory && !free && (opts.defences.budget || spirit?.[opts.set])?.overBudget;
        const rate = blocked ? 0 : Math.min(rawCastsPerSec, cap ?? Infinity);
        entries.push({ name: link?.name, weaponSet:opts.set === "III" ? "set3" : opts.set === "II" ? "set2" : "set1", free: free || !gem, spellOpts,
          eval: profile && { profile, gemLevel, bonusGemLevels: skillLevelBonus(profile, opts.agg.offense) } });
        loops.push({
          id: index + ":" + (link?.i || 0), skillIdx: index, triggerName,
          eventKind: event.kind || kind, eventBreakdown: event.events, sourceSkill: death ? "Persistent minions" : b?.name || null,
          triggeredSkill: link?.name || null, energyPerEvent, eventsPerSec, energyPerSec: eventsPerSec * energyPerEvent + (glory ? opts.agg.buildContext.glory.perSecond : 0),
          energyThreshold, capacity:invocation, rawCastsPerSec, cooldownCapCastsPerSec: cap, effectiveCastsPerSec: rate,
          hit: 0, uptimeOverride, isCycleGuarded: true, weaponSet: opts.set,
          cooldownCapped: !blocked && cap !== null && rawCastsPerSec > cap,
          bottleneck: !link ? "no_enabler" : blocked ? "spirit" : !raw && uptime ? "no_enabler" :
            cap && raw > cap ? "cooldown" : "none",
          ...(glory ? { duration, passiveGloryPerSecond: opts.agg.buildContext.glory.perSecond, maximumGlory:null, maximumGloryBonus:u.maximumGlory, maximumGloryPct:u.maximumGloryPct,
            boostedAttackDamage: u.boostedAttackDamage } : {}),
        });
      }
    }

    const mana = playability.auditMana(build, rotation, ctx, { triggerEntries: entries, loopCache: cache });
    let demand = mana.primaryCostPerSec;
    loops.forEach((loop, i) => {
      loop.lifeCostPerSec = mana.triggerLifeCosts[i] * loop.effectiveCastsPerSec;
      loop.manaCostPerSec = mana.triggerCosts[i] * loop.effectiveCastsPerSec;
      demand += loop.manaCostPerSec;
    });
    // Duty cycle of the entire rotation, with leech only during active time.
    const gains = mana.sustain.mana.total - mana.regenPerSec;
    const factor = demand > gains ? Math.min(1, mana.regenPerSec / (demand - gains)) : 1;
    for (const [i, loop] of loops.entries()) {
      const { spellOpts, eval: priced } = entries[i];
      loop.manaRecoveryPerSec = mana.sustain.mana.total;
      loop.primaryManaCostPerSec = mana.primaryCostPerSec;
      loop.totalManaCostPerSec = demand;
      loop.secondsToOom = factor < 1 ? mana.maxMana / (demand - loop.manaRecoveryPerSec) : null;
      if (factor < 1 && loop.effectiveCastsPerSec > 0) loop.bottleneck = "mana";
      loop.effectiveCastsPerSec *= factor;
      loop.manaSustainedCastsPerSec = loop.sustainedCastsPerSec = loop.effectiveCastsPerSec;
      loop.triggeredAilmentDps = 0;
      loop.boostedAttackDps = 0;
      if (loop.eventKind !== "glory" && spellOpts._loopGem?.skillTypes.includes("Hit")) {
        const ev = evaluateSkill(build, priced.profile, { ...spellOpts, _triggerRate: loop.effectiveCastsPerSec });
        if (ev.hasBaseDamage) {
          loop.hit = ev.eventData.postHit;
          loop.ailments = ev.eventData.damagingAilments;
        }
      }
      loop.triggeredSpellDps = loop.hit * loop.effectiveCastsPerSec;
      if (loop.eventKind === "glory") {
        loop.cryUptime = loop.duration * loop.effectiveCastsPerSec;
        loop.boostedHitsPerSec = 0;
        for (const b of sources) {
          const t = b.ev.profile.tags;
          if (!t.isMelee || !(t.isStrike || t.isSlam) || (b.weaponSet === "set2" ? "II" : "I") !== loop.weaponSet) continue;
          const share = b.weightExact / 100 * loop.cryUptime;
          loop.boostedHitsPerSec += b.ev.eventData.hitRate * share;
          if (!loop.boostedAttackDamage || !share) continue;
          // Price only the incremental increased damage. Both evaluations
          // already include any manual Ancestral Boost more multiplier.
          const boosted = evaluateSkill(build, b.eval.profile, { ...skillOptions(b.weaponSet),
            skillIdx: b.skillIdx, _baseGemLevel: b.eval.gemLevel, _triggerIncrease: loop.boostedAttackDamage });
          loop.boostedAttackDps += Math.max(0, boosted.hitDpsRaw - b.eval.hitDpsRaw) * share;
        }
      }
    }
    // Compare sustained DPS for each ailment. Credit only the winning
    // link's excess over the manual rotation, independent of socket order.
    for (const type of ["ignite", "bleed", "poison"]) {
      const manual = rotation.breakdown.reduce((sum, b) =>
        sum + (b.eval.damagingAilments?.[type] || 0) * b.weightExact / 100, 0);
      let winner, best = manual;
      for (const loop of loops) {
        const dps = loop.ailments?.[type]?.dps || 0;
        if (dps > best) { best = dps; winner = loop; }
      }
      if (winner) {
        winner.triggeredAilmentDps += best - manual;
        winner.ailments[type].addedDps = best - manual;
      }
    }
    return loops;
  }

  function loopContribution(loop) {
    return loop.triggeredSpellDps + loop.triggeredAilmentDps + loop.boostedAttackDps;
  }

  // These events require inputs PoB does not supply in its sustained DPS.
  // A kill, a detonation or a stealth window is never inferred from ownership.
  function ascendancyEvents(rotation,build,options) {
    const {agg,defences:d}=rotation, m=agg.mechanics, sc=options.scenario||{};
    const events={};
    const amount=k=>Math.max(0,Number(sc[k])||0);
    // Grants that produce commands, temporary windows or random outcomes
    // expose their inputs separately from the sustained player rotation.
    for (const group of agg.buildContext.groups) {
      if (!group.id.startsWith("node:")) continue;
      const gem=loopData?.getGemCurve(group.name);
      if (!gem) continue;
      const level=group.level||options.gemLevel||loopData.playability.inferLegalGemLevel(gem,build.level);
      const row=gem.levels?.[level], stats=gem.constantStats||{}, extra=row?.extraStats||{};
      if (group.name===m.forgeSkill) {
        const base=row?.otherCost?.Ward||0;
        events.forge={name:group.name,level,baseWardCost:base,wardCost:Math.round(base/2),reservation:0};
      }
      switch (group.name) {
        case "Supporting Fire":
          events.artillery={commandsPerSecond:amount("supportingFireRate"),
            increasedDamage:Math.floor(d.totalStr/stats["minion_1%_damage_+%_per_X_player_strength"]),
            increasedArea:Math.floor(d.totalDex/stats["minion_1%_area_of_effect_+%_per_X_player_dexterity"])};
          break;
        case "Bloodstalker":
          if (sc.killedPrey) events.preyLifeRecovered=Math.round(d.totalLife*stats["bloodstalker_%_maximum_life_recovered_on_marked_kill"]/100);
          break;
        case "Assassin's Mark":
          if (sc.assassinsMarkActivated) events.criticalWeakness=stats.apply_X_critical_weakness_when_your_marks_activate;
          break;
        case "Into The Shadows":
          if (sc.stealth) events.graceSeconds=stats.skill_stealth_grace_period_override_ms/1000;
          break;
        case "Dart Traps":
          if (m.dartTraps) events.darts=amount("hazardDetonations")*stats.base_number_of_projectiles;
          break;
        case "Izaro's Prototype":
          events.prototype={duration:stats.base_totem_duration/1000,limit:stats.base_number_of_totems_allowed};
          break;
        case "Cadigan's Masterwork":
          events.masterworkChances=[1,2,3].map(n=>extra["ascendancy_cadigans_masterwork_chance_%_for_"+n+(n===1?"_mod":"_mods")]);
          break;
      }
    }
    if (m.witchbane) {
      const maximum=.3*amount("enemyMaximumLife");
      events.concentration={maximum,broken:Math.min(maximum,amount("hitDamage")),
        recovered:Math.min(maximum,.1*maximum*Math.max(0,amount("secondsSinceBreak")-5))};
    }
    if (m.decimate && sc.enemyFullLife) events.decimatingStrike=true;
    if (m.zealous && sc.killedEnemy) events.explosion={chance:sc.undeadOrDemon?20:10,physical:amount("enemyMaximumLife")};
    if (m.bannerGlory) events.bannerGlory=Math.min(2*amount("maximumGlory"),5*amount("bannerSeconds"));
    if (m.bannerArea) events.bannerAreaPct=16;
    if (m.pinLock && sc.states?.enemyPinned) events.preventActions=true;
    if (m.embankment) events.embankmentAuras=m.activeEmbankments||[];
    if (m.killstreak) events.killstreak=amount("slainPower");
    if (m.reaper) events.reapersTouch=amount("slainRareOrUniquePower");
    if (m.darknessEffect) events.darknessConsumed=1.08*amount("darknessConsumed");
    if (m.darkFortune) events.darknessPerSecond=3;
    if (m.shadowcloak) events.shadowcloak=5*amount("darknessRemnants");
    if (m.stealthDetection && sc.enemyDistanceMetres<=10) events.detectionRangeReduction=15;
    if (sc.stealth && m.stealthMovement) events.movementSpeedPct=4;
    if (sc.stealth && m.veil && sc.deflectedHit) events.preserveStealth=true;
    if (m.necrotic && sc.poisonExpired) events.necroticPoison={chance:50,duration:16};
    if (m.spectralImpales) events.spectralImpales=amount("impalesInflicted");
    if (m.neurotoxin && sc.extractedImpales && sc.chaosAreaDamage) events.neurotoxin=true;
    if (m.dartTraps) events.dartTrapTriggers=amount("hazardDetonations");
    return events;
  }

  function evaluateRotation(build, options = {}) {
    if (options.playstyle && options.playstyle!==build.playstyle && !options.agg && !options._candidate) {
      const pinnedStates={...options.pinnedStates};
      for (const key of ["powerCharges","frenzyCharges","enduranceCharges"])
        if (options.playstyle.states?.[key]>0) pinnedStates[key] ??= options.playstyle.states[key];
      options={...options,pinnedStates};
    }
    const raw = options.playstyle || build?.playstyle;
    let playstyle = raw ? normalizePlaystyle(raw, build) : inferBasePlaystyle(build, options._candidate);
    const context = options.agg?.buildContext || buildContext(build, { ...options, playstyle });
    Object.assign(playstyle.states, context.states);
    options = { ...options, _context: context, _contextSet: options.set || "I" };
    if (options.autoDeriveUptimes && !options._insideDerive) {
      playstyle = applyAutoDerivedPlaystyle(build, playstyle, options);
    }
    const skills = Array.isArray(build?.skills) && build.skills.length ? build.skills : [["Generic Attack"]];
    const validRot = (playstyle.rotation || [])
      .filter((r) => r && r.weight > 0 && r.skillIdx >= 0 && r.skillIdx < skills.length);
    const hasLoops = loopData?.gemCurves?.length && skills.some(g => triggerIndex(g) >= 0);
    if (hasLoops) {
      // Share equipment and buffs across manual skills, event sources and
      // linked spells within this evaluation only. A gear swap gets new data.
      options = { ...options, set: options.set || "I",
        _buffEffects: options._buffEffects ?? computeActiveBuffEffects(build, playstyle, options) };
      if (!options._equippedWeapon) options._equippedWeapon = getEquippedWeapon(build, options.set,
        { allowLockedWeaponFallback: !!options.allowLockedWeaponFallback });
    }
    let rot = validRot.length ? validRot : [{ skillIdx: 0, weight: 100 }];
    const third = options.set === "III";
    // A requested third set is an isolated preview. Keep the original
    // skill indices so gem levels, supports and costs follow the same group.
    const inSet = i => third ? usesThirdSet(build,i) : resolveSkillWeaponSet(build,i)!=="set3";
    if (third || build.ids?.includes(50042)) {
      rot = rot.filter(r=>inSet(r.skillIdx));
      if (!rot.length) {
        const first = skills.findIndex((g,i)=>inSet(i) && !classifySkillRole(g).isBuffLike);
        if (first>=0) rot=[{skillIdx:first,weight:100}];
      }
    }
    if (hasLoops) {
      rot = rot.filter(r => triggerIndex(skills[r.skillIdx]) < 0);
      if (!rot.length) {
        const first = skills.findIndex((g,i) => inSet(i) && triggerIndex(g) < 0 && !classifySkillRole(g).isBuffLike);
        if (first >= 0) rot = [{ skillIdx: first, weight: 100 }];
      }
    }
    options = { ...options, _rageCache: new Map() };
    function includeLoops(rotation) {
      rotation.receipt.impale = settleImpales(rotation.breakdown,playstyle,options);
      const ctx = loopData && { BE: BuildEval, gemCurves: loopData.gemCurves, options };
      if (ctx && !options._screening) {
        const bySet = third ? {III:rotation.defences.budget} : loopData.playability.auditSpirit(build, rotation, ctx).spiritBySet;
        rotation.receipt.spiritBySet = bySet;
        for (const set of Object.keys(rotation.receipt.allSets)) Object.assign(rotation.receipt.allSets[set], {
          spiritReserved:bySet[set].reservedSpirit, spiritTotal:bySet[set].totalSpirit, spiritShortfall:bySet[set].shortfall });
      }
      const sockets = options._resourceCache;
      const loops = hasLoops ? calculateTriggerLoops(build, rotation, options, sockets && {
        curves:sockets.curves ||= new Map(), prices:sockets.prices ||= new Map(), groups:sockets.groups
      }) : [];
      if (ctx && !options._screening && rotation.agg?.buildContext?.monk) {
        const enabled=rotation.agg.buildContext.monk.hasTrigger || rotation.set1?.agg?.buildContext?.monk?.hasTrigger ||
          rotation.set2?.agg?.buildContext?.monk?.hasTrigger;
        rotation.receipt.monkTriggers=enabled ? monkTriggers(build,rotation,options) : [];
      }
      rotation.receipt.triggerLoops = loops;
      const context=rotation.agg.buildContext;
      rotation.receipt.debuffs=rotation.defences.debuffs;
      rotation.receipt.witch=rotation.defences.witch;
      if (!options._screening && (build.cls==="Mercenary" || build.cls==="Shadow"))
        rotation.receipt.events=ascendancyEvents(rotation,build,options);
      if (!options._screening && (build.cls==="Sorceress" || build.cls==="Druid"))
        rotation.receipt.casterGrants=casterGrants(build,rotation,options);
      const minions=rotation.breakdown.flatMap(({eval:e})=>e.minion?[e.minion]:e.profile?.constructs?[e.profile.constructs]:[]);
      if (!options._screening) for(const group of context.groups) {
        const name=group.name;
        if (!AtlasBuildContext.minionBases[name] || minions.some(a=>a.name===name && a.idx===group.idx)) continue;
        const gem=loopData?.getGemCurve(name), gl=rotation.agg.offense.gemLevels;
        if (!gem) continue;
        const level=group.level || Number(build.skillDetails?.[group.idx]?.gems?.[0]?.level) ||
          (group.idx==null ? loopData.playability.inferLegalGemLevel(gem,build.level) : options.gemLevel||defaultGemLevel(build));
        const quality=build.skillMeta?.[group.idx]?.quality ?? build.skillDetails?.[group.idx]?.gems?.[group.activeSocket]?.quality;
        minions.push(minionActor(name,group.idx,build,rotation.agg,rotation.defences,options,level+gl.minion+gl.all,quality));
      }
      rotation.receipt.actors={minions,squire:context.squire,charges:context.charges,offerings:context.offerings,
        remnants:context.remnants,blasphemy:context.blasphemy,
        proxies:rotation.breakdown.flatMap(({eval:e})=>e.totem?[e.totem]:e.grenade?[e.grenade]:[])};
      const ailments = options._skipAilmentDetails ? null : aggregateRotationAilments(rotation.breakdown);
      const linkIssues = [rotation.set1,rotation.set2].filter(Boolean).flatMap(s=>s.defences.links?.issues || []);
      if (!rotation.set1) linkIssues.push(...(rotation.defences.links?.issues || []));
      rotation.receipt.linkIssues = linkIssues;
      const totals = { linkIssues, triggerLoops: loops, triggeredSpellDps: 0, triggeredAilmentDps: 0, boostedAttackDps: 0,
        ailments: ailments && loops.length ? { ...ailments } : ailments };
      for (const loop of loops) {
        totals.triggeredSpellDps += loop.triggeredSpellDps;
        totals.triggeredAilmentDps += loop.triggeredAilmentDps;
        totals.boostedAttackDps += loop.boostedAttackDps;
        if (!totals.ailments || !loop.triggeredAilmentDps) continue;
        for (const [type, result] of Object.entries(loop.ailments)) {
          if (!result?.addedDps) continue;
          totals.ailments[type] = { ...result, dps: r2Fast(result.dps) };
        }
        totals.ailments.totalAilmentDps = r2Fast(ailments.totalAilmentDps + totals.triggeredAilmentDps);
      }
      if (ctx && !options._screening) {
        totals.resources = loopData.playability.auditMana(build, { ...rotation, triggerLoops:loops }, ctx);
        totals.sustain = totals.resources.sustain;
      }
      return totals;
    }
    const weightSum = rot.reduce((a, r) => a + r.weight, 0) || 100;

    const { useDualEval, set1UtilFlags, set2UtilFlags, manualDefOverride } =
      rotationSetPolicy(build, playstyle, rot, options);

    if (!useDualEval) {
      const agg = options.agg || aggregate(build, { ...options, playstyle, usePlaystyle: true });
      if (agg.playstyle && (agg.buildContext?.blasphemy || agg.playstyle.states.lowLife)) playstyle=agg.playstyle;
      if (options._screening && options._buffEffects===undefined && Object.keys(playstyle.buffUptimes).length)
        options._buffEffects=computeActiveBuffEffects(build,playstyle,options);
      const defences = options.defences || evaluateDefences(build, agg, playstyle, options);
      const hasCondSupInRot =
        !options._precondSources &&
        typeof SupportAdvisor !== "undefined" &&
        SupportAdvisor.getMetaByName &&
        rot.some((r) => {
          const g = skills[r.skillIdx];
          if (!Array.isArray(g) || g.length <= 1) return false;
          for (let si = 1; si < g.length; si++) {
            const m = SupportAdvisor.getMetaByName(g[si], true);
            if (m && Array.isArray(m.preconditions) && m.preconditions.length > 0) return true;
          }
          return false;
        });
      const sharedPrecond =
        options._precondSources ||
        (hasCondSupInRot ? detectBuildPreconditionSources(build, { ...options, agg, playstyle, skipEconomy: true }) : null);
      const breakdown = [];
      let totalDps = 0;
      let totalHitDps = 0;
      let totalAilmentDps = 0;
      const singleSetCode = third ? "III" : options.set === "II" ? "II" : "I";
      const singleWsKey = third ? "set3" : singleSetCode === "II" ? "set2" : "set1";
      for (const r of rot) {
        const normW = (r.weight / weightSum) * 100;
        const skillGroup = skills[r.skillIdx] || ["Generic Attack"];
        const ev = evaluateSkill(build, skillGroup, {
          ...options,
          skillIdx: r.skillIdx,
          autoDeriveUptimes: false,
          agg,
          defences,
          playstyle,
          usePlaystyle: true,
          ...(sharedPrecond ? { _precondSources: sharedPrecond } : {}),
          overrides: options.splitOverrides?.[skillGroup[0]] || options.overrides || null,
        });
        const contrib = ev.dpsRaw * (normW / 100);
        totalDps += contrib;
        totalHitDps += ev.hitDpsRaw * (normW / 100);
        totalAilmentDps += (ev.ailmentDps?.total || 0) * (normW / 100);
        const assignedWs = third ? "set3" : resolveSkillWeaponSet(build, r.skillIdx);
        breakdown.push({
          skillIdx: r.skillIdx,
          name: ev.profile.name,
          weaponSet: assignedWs === "both" ? singleWsKey : assignedWs,
          assignedWeaponSet: assignedWs,
          weight: Math.round(normW),
          weightExact: normW,
          dps: ev.dps,
          dpsRaw: ev.dpsRaw,
          contribution: Math.round(contrib),
          eval: ev,
        });
      }
      const isMultiSkill = breakdown.length > 1;
      const receipt = buildEvalReceipt({
        build,
        breakdown,
        set1SharePct: singleSetCode === "I" ? 100 : 0,
        set2SharePct: singleSetCode === "II" ? 100 : 0,
        def1: singleSetCode === "I" ? defences : null,
        def2: singleSetCode === "II" ? defences : null,
        def3: third ? defences : null,
        dominantSet: singleSetCode,
        autoDefenceSet: singleSetCode,
        defenceSetUsed: manualDefOverride || singleSetCode,
        defenceSource: manualDefOverride ? "manual" : "auto",
        crossSetBuffs: [],
        paintModeScored: options.paintMode || options.weaponSet || null,
      });
      const trigger = includeLoops({ breakdown, playstyle, defences, agg, receipt, primarySet: singleSetCode });
      const totalImpaleDps = receipt.impale?.dps || 0;
      totalDps += totalImpaleDps + loopContribution(trigger);
      totalHitDps += trigger.triggeredSpellDps + trigger.boostedAttackDps;
      totalAilmentDps += trigger.triggeredAilmentDps;
      return {
        ...trigger,
        dps: totalDps >= 100 ? Math.round(totalDps) : +totalDps.toFixed(1),
        dpsRaw: +totalDps.toFixed(2),
        hitDps: totalHitDps >= 100 ? Math.round(totalHitDps) : +totalHitDps.toFixed(1),
        ailmentDps: Math.round(totalAilmentDps),
        impaleDps: Math.round(totalImpaleDps),
        isMultiSkill,
        dualWeaponSets: false,
        primarySet: singleSetCode,
        label: isMultiSkill ? "Rotation" : breakdown[0]?.name || "Skill",
        breakdown,
        defences,
        playstyle,
        agg,
        receipt,
        unmodeled: agg.unmodeled || [],
      };
    }

    // Dual Weapon Set evaluation: Shared + Set I vs Shared + Set II
    const opts1 = {
      ...options,
      set: "I",
      playstyle,
      usePlaystyle: true,
      agg: undefined,
      defences: undefined,
      _equippedWeapon: undefined,
      _equippedArmour: undefined,
      _precondSources: undefined,
      _magmaBarrierBlockInc: undefined,
    };
    const opts2 = {
      ...options,
      set: "II",
      allowLockedWeaponFallback: true,
      playstyle,
      usePlaystyle: true,
      agg: undefined,
      defences: undefined,
      _equippedWeapon: undefined,
      _equippedArmour: undefined,
      _precondSources: undefined,
      _magmaBarrierBlockInc: undefined,
    };
    const agg1Raw = aggregate(build, opts1);
    const agg2Raw = aggregate(build, opts2);


    // PoE 2 Cross-Set Snapshotting (CalcSetup.lua L2633-2672):
    // Active buffs/warcries/curses/marks/armour-break assigned to Set II retain Set II passives
    // during Set I's DPS window, and symmetrically Set I buffs retain Set I passives during Set II's window.
    let agg1 = agg1Raw;
    let agg2 = agg2Raw;
    const activeCrossBuffs = [];
    if (set2UtilFlags && set2UtilFlags.any) {
      const nextOff1 = { ...agg1Raw.offense };
      if (applyCrossSetUtilitySnapshotToOffense(nextOff1, agg2Raw.offense, set2UtilFlags)) {
        agg1 = { ...agg1Raw, offense: nextOff1 };
      }
      activeCrossBuffs.push(...set2UtilFlags.entries);
    }
    if (set1UtilFlags && set1UtilFlags.any) {
      const nextOff2 = { ...agg2Raw.offense };
      if (applyCrossSetUtilitySnapshotToOffense(nextOff2, agg1Raw.offense, set1UtilFlags)) {
        agg2 = { ...agg2Raw, offense: nextOff2 };
      }
      activeCrossBuffs.push(...set1UtilFlags.entries);
    }

    const def1 = evaluateDefences(build,agg1,playstyle,opts1);
    const def2 = evaluateDefences(build,agg2,playstyle,opts2);
    const breakdown = [];
    let totalDps = 0;
    let totalHitDps = 0;
    let totalAilmentDps = 0;
    let set1WeightedDps = 0,
      set1WeightSum = 0;
    let set2WeightedDps = 0,
      set2WeightSum = 0;

    for (const r of rot) {
      const normW = (r.weight / weightSum) * 100;
      const skillGroup = skills[r.skillIdx] || ["Generic Attack"];
      const ws = resolveSkillWeaponSet(build, r.skillIdx);
      const ov = options.splitOverrides?.[skillGroup[0]] || options.overrides || null;

      let ev;
      let usedSet;
      if (ws === "set1") {
        ev = evaluateSkill(build, skillGroup, {
          ...opts1,
          skillIdx: r.skillIdx,
          autoDeriveUptimes: false,
          agg: agg1,
          defences: def1,
          overrides: ov,
        });
        usedSet = "set1";
      } else if (ws === "set2") {
        ev = evaluateSkill(build, skillGroup, {
          ...opts2,
          skillIdx: r.skillIdx,
          autoDeriveUptimes: false,
          agg: agg2,
          defences: def2,
          overrides: ov,
        });
        usedSet = "set2";
      } else {
        const ev1 = evaluateSkill(build, skillGroup, {
          ...opts1,
          skillIdx: r.skillIdx,
          autoDeriveUptimes: false,
          agg: agg1,
          defences: def1,
          overrides: ov,
        });
        const ev2 = evaluateSkill(build, skillGroup, {
          ...opts2,
          skillIdx: r.skillIdx,
          autoDeriveUptimes: false,
          agg: agg2,
          defences: def2,
          overrides: ov,
        });
        if (ev2.dpsRaw > ev1.dpsRaw + 0.01) {
          ev = ev2;
          usedSet = "set2";
        } else {
          ev = ev1;
          usedSet = "set1";
        }
      }

      const contrib = ev.dpsRaw * (normW / 100);
      totalDps += contrib;
      totalHitDps += ev.hitDpsRaw * (normW / 100);
      totalAilmentDps += (ev.ailmentDps?.total || 0) * (normW / 100);
      if (usedSet === "set2") {
        set2WeightedDps += contrib;
        set2WeightSum += normW;
      } else {
        set1WeightedDps += contrib;
        set1WeightSum += normW;
      }
      breakdown.push({
        skillIdx: r.skillIdx,
        name: ev.profile.name,
        weaponSet: usedSet,
        assignedWeaponSet: ws,
        weight: Math.round(normW),
        weightExact: normW,
        dps: ev.dps,
        dpsRaw: ev.dpsRaw,
        contribution: Math.round(contrib),
        eval: ev,
      });
    }

    const autoDefenceSet = set2WeightSum > set1WeightSum ? "II" : "I";
    const defenceSource = manualDefOverride ? "manual" : "auto";
    const activeSetPref = manualDefOverride
      ? manualDefOverride
      : options.weaponSet === "set1" || options.paintMode === "set1"
        ? "I"
        : options.weaponSet === "set2" || options.paintMode === "set2"
          ? "II"
          : options.set === "II" && set2WeightSum === 0 && set1WeightSum === 0
            ? "II"
            : autoDefenceSet;
    const primaryAgg = activeSetPref === "II" ? agg2 : agg1;
    const primaryDef = activeSetPref === "II" ? def2 : def1;
    if (primaryAgg.buildContext?.blasphemy) playstyle=primaryAgg.playstyle;
    const isMultiSkill = breakdown.length > 1;
    // Only record cross-set buffs that actually target an active damage set (or when both sets are used)
    const relevantCrossBuffs = activeCrossBuffs.filter(
      (b) => (b.targetSet === "I" && set1WeightSum > 0) || (b.targetSet === "II" && set2WeightSum > 0),
    );
    const receipt = buildEvalReceipt({
      build,
      breakdown,
      set1SharePct: set1WeightSum,
      set2SharePct: set2WeightSum,
      def1,
      def2,
      dominantSet: autoDefenceSet,
      autoDefenceSet,
      defenceSetUsed: activeSetPref,
      defenceSource,
      crossSetBuffs: relevantCrossBuffs,
      paintModeScored: options.paintMode || options.weaponSet || null,
    });
    const trigger = includeLoops({ breakdown, playstyle, defences: primaryDef, agg: primaryAgg, receipt,
      primarySet: activeSetPref, set1: { agg: agg1, defences: def1 }, set2: { agg: agg2, defences: def2 } });
    const totalImpaleDps = receipt.impale?.dps || 0;
    totalDps += totalImpaleDps + loopContribution(trigger);
    totalHitDps += trigger.triggeredSpellDps + trigger.boostedAttackDps;
    totalAilmentDps += trigger.triggeredAilmentDps;
    return {
      ...trigger,
      dps: totalDps >= 100 ? Math.round(totalDps) : +totalDps.toFixed(1),
      dpsRaw: +totalDps.toFixed(2),
      hitDps: totalHitDps >= 100 ? Math.round(totalHitDps) : +totalHitDps.toFixed(1),
      ailmentDps: Math.round(totalAilmentDps),
      impaleDps: Math.round(totalImpaleDps),
      isMultiSkill,
      dualWeaponSets: true,
      primarySet: activeSetPref,
      label: isMultiSkill ? "Rotation" : breakdown[0]?.name || "Skill",
      breakdown,
      defences: primaryDef,
      playstyle,
      agg: primaryAgg,
      receipt,
      set1: {
        agg: agg1,
        rawAgg: agg1Raw,
        defences: def1,
        dpsRaw: set1WeightSum > 0 ? +(set1WeightedDps / (set1WeightSum / 100)).toFixed(2) : 0,
      },
      set2: {
        agg: agg2,
        rawAgg: agg2Raw,
        defences: def2,
        dpsRaw: set2WeightSum > 0 ? +(set2WeightedDps / (set2WeightSum / 100)).toFixed(2) : 0,
      },
      unmodeled: primaryAgg.unmodeled || [],
    };
  }

  function compareRotations(currentBuild, baselineBuild, options = {}) {
    const curRot = evaluateRotation(currentBuild, { ...options, usePlaystyle: true });
    const baseRot = evaluateRotation(baselineBuild, {
      ...options,
      playstyle: curRot.playstyle,
      usePlaystyle: true,
    });
    const weightedAvg = (rot, fn) => {
      const sumW = rot.breakdown.reduce((a, b) => a + b.weight, 0) || 100;
      return rot.breakdown.reduce((a, b) => a + fn(b.eval) * (b.weight / sumW), 0);
    };
    const wCur = {
      dps: curRot.dps,
      dpsRaw: curRot.dpsRaw,
      avgHit: Math.round(weightedAvg(curRot, (e) => e.avgHit || 0)),
      hitMin: Math.round(weightedAvg(curRot, (e) => e.hitMin || 0)),
      hitMax: Math.round(weightedAvg(curRot, (e) => e.hitMax || 0)),
      hitsPerSec: +weightedAvg(curRot, (e) => e.hitsPerSec || 0).toFixed(2),
      speedFactor: +weightedAvg(curRot, (e) => e.speedFactor || 1).toFixed(2),
      effCritChance: +weightedAvg(curRot, (e) => e.effCritChance || 0).toFixed(1),
      effCritBonus: Math.round(weightedAvg(curRot, (e) => e.effCritBonus || 100)),
      baseCritChance: +weightedAvg(curRot, (e) => e.baseCritChance || 5).toFixed(1),
      effectiveIncreased: +weightedAvg(curRot, (e) => e.effectiveIncreased || 0).toFixed(1),
      applicableSpeed: +weightedAvg(curRot, (e) => e.applicableSpeed || 0).toFixed(1),
      applicableCritChance: +weightedAvg(curRot, (e) => e.applicableCritChance || 0).toFixed(1),
      applicableCritDamage: +weightedAvg(curRot, (e) => e.applicableCritDamage || 0).toFixed(1),
      moreAndExtraFactor: +weightedAvg(curRot, (e) => e.moreAndExtraFactor || 1).toFixed(2),
      critFactor: +weightedAvg(curRot, (e) => e.critFactor || 1).toFixed(2),
      penFactor: +weightedAvg(curRot, (e) => e.penFactor || 1).toFixed(2),
      extraTotalPct: +weightedAvg(curRot, (e) => e.extraTotalPct || 0).toFixed(1),
      gemLevel: curRot.breakdown[0]?.eval?.gemLevel || defaultGemLevel(currentBuild),
      effectiveGemLevel: curRot.breakdown[0]?.eval?.effectiveGemLevel || defaultGemLevel(currentBuild),
      bonusGemLevels: curRot.breakdown[0]?.eval?.bonusGemLevels || 0,
    };
    const wBase = {
      dps: baseRot.dps,
      dpsRaw: baseRot.dpsRaw,
      avgHit: Math.round(weightedAvg(baseRot, (e) => e.avgHit || 0)),
      hitsPerSec: +weightedAvg(baseRot, (e) => e.hitsPerSec || 0).toFixed(2),
      effCritChance: +weightedAvg(baseRot, (e) => e.effCritChance || 0).toFixed(1),
      effectiveIncreased: +weightedAvg(baseRot, (e) => e.effectiveIncreased || 0).toFixed(1),
      applicableSpeed: +weightedAvg(baseRot, (e) => e.applicableSpeed || 0).toFixed(1),
      applicableCritChance: +weightedAvg(baseRot, (e) => e.applicableCritChance || 0).toFixed(1),
      applicableCritDamage: +weightedAvg(baseRot, (e) => e.applicableCritDamage || 0).toFixed(1),
      extraTotalPct: +weightedAvg(baseRot, (e) => e.extraTotalPct || 0).toFixed(1),
    };
    const dpsDelta = Math.round(curRot.dpsRaw - baseRot.dpsRaw);
    const dpsDeltaPct =
      baseRot.dpsRaw > 0 ? +((curRot.dpsRaw / baseRot.dpsRaw - 1) * 100).toFixed(2) : 0;
    const pointDelta = curRot.agg.points.total - baseRot.agg.points.total;
    const dpsPerPoint = pointDelta !== 0 ? Math.round(dpsDelta / Math.abs(pointDelta)) : null;

    // A modifier is wasted across the full rotation ONLY if wasted on EVERY active rotation skill
    const intersectWasted = (rot) => {
      if (!rot.breakdown.length) return [];
      const first = rot.breakdown[0]?.eval?.wasted || [];
      return first.filter((w) =>
        rot.breakdown.every((b) => (b.eval?.wasted || []).some((x) => x.label === w.label)),
      );
    };
    const curWasted = intersectWasted(curRot);
    const baseWasted = intersectWasted(baseRot);

    const row = (id, label, cur, bas, unit = "", detail = "") => ({
      group: "offense",
      id,
      label,
      current: +Number(cur || 0).toFixed(2),
      baseline: +Number(bas || 0).toFixed(2),
      delta: +(Number(cur || 0) - Number(bas || 0)).toFixed(2),
      unit,
      detail,
    });
    const totalPen = (rot) =>
      +weightedAvg(
        rot,
        (ev) =>
          (ev.penByType?.fire || 0) * ((ev.effectiveShares?.fire || 0) / 100) +
          (ev.penByType?.cold || 0) * ((ev.effectiveShares?.cold || 0) / 100) +
          (ev.penByType?.lightning || 0) * ((ev.effectiveShares?.lightning || 0) / 100) +
          (ev.penByType?.chaos || 0) * ((ev.effectiveShares?.chaos || 0) / 100),
      ).toFixed(2);
    const rows = [
      row("effectiveInc", "Rotation-weighted Increased Damage", wCur.effectiveIncreased, wBase.effectiveIncreased, "%", "Weighted across active rotation skills"),
      row("speed", "Rotation-weighted Attack / Cast Speed", wCur.applicableSpeed, wBase.applicableSpeed, "%"),
      row("critChance", "Increased Crit Chance (weighted)", wCur.applicableCritChance, wBase.applicableCritChance, "%", `Weighted crit: ${wCur.effCritChance}%`),
      row("critDmg", "Increased Crit Damage Bonus", wCur.applicableCritDamage, wBase.applicableCritDamage, "%", `Weighted bonus: +${wCur.effCritBonus}%`),
      row("pen", "Weighted Penetration", totalPen(curRot), totalPen(baseRot), "%", `Res factor ×${wCur.penFactor}`),
      row("extra", "Gain % as Extra Damage", wCur.extraTotalPct, wBase.extraTotalPct, "%"),
    ];
    const isIdentical =
      Math.abs(dpsDelta) < 1 &&
      Math.abs(dpsDeltaPct) < 0.05 &&
      pointDelta === 0 &&
      currentBuild === baselineBuild;

    return {
      isRotation: true,
      current: curRot,
      baseline: baseRot,
      weighted: wCur,
      baselineWeighted: wBase,
      dpsDelta,
      dpsDeltaPct,
      avgHitDelta: wCur.avgHit - wBase.avgHit,
      hitsPerSecDelta: +(wCur.hitsPerSec - wBase.hitsPerSec).toFixed(2),
      critChanceDelta: +(wCur.effCritChance - wBase.effCritChance).toFixed(2),
      effectiveIncDelta: +(wCur.effectiveIncreased - wBase.effectiveIncreased).toFixed(1),
      pointDelta,
      dpsPerPoint,
      winner: dpsDeltaPct > 0.05 ? "current" : dpsDeltaPct < -0.05 ? "baseline" : "tie",
      isIdentical,
      wasted: curWasted,
      baselineWasted: baseWasted,
      rows,
    };
  }

  function compareBuilds(currentBuild, baselineBuild, skillOrProfile, options = {}) {
    const currEval = evaluateSkill(currentBuild, skillOrProfile, options);
    // Use the exact same skill profile (and manual split overrides!) on baseline for apples-to-apples path comparison
    const baseAgg = aggregate(baselineBuild, options);
    const baseEval = evaluateSkill(baselineBuild, currEval.profile, {
      ...options,
      agg: baseAgg,
    });

    const dpsDelta = Math.round(currEval.dpsRaw - baseEval.dpsRaw);
    const dpsDeltaPct =
      baseEval.dpsRaw > 0
        ? +((currEval.dpsRaw / baseEval.dpsRaw - 1) * 100).toFixed(2)
        : 0;
    const avgHitDelta = Math.round(currEval.avgHit - baseEval.avgHit);
    const hitsPerSecDelta = +(currEval.hitsPerSec - baseEval.hitsPerSec).toFixed(2);
    const critChanceDelta = +(currEval.effCritChance - baseEval.effCritChance).toFixed(2);
    const pointDelta =
      currEval.agg.points.total - baseEval.agg.points.total;
    const passiveDelta =
      currEval.agg.points.passive - baseEval.agg.points.passive;
    const efficiency =
      pointDelta !== 0 ? +(dpsDeltaPct / Math.abs(pointDelta)).toFixed(2) : null;
    const dpsPerPoint =
      pointDelta !== 0 ? Math.round(dpsDelta / Math.abs(pointDelta)) : null;

    // Key bucket rows for side-by-side table
    const row = (group, id, label, cur, bas, unit = "", detail = "") => ({
      group,
      id,
      label,
      current: +Number(cur || 0).toFixed(2),
      baseline: +Number(bas || 0).toFixed(2),
      delta: +(Number(cur || 0) - Number(bas || 0)).toFixed(2),
      unit,
      detail,
    });

    const cd = currEval.agg.defence;
    const bd = baseEval.agg.defence;
    const cu = currEval.agg.utility;
    const bu = baseEval.agg.utility;
    const co = currEval.agg.offense;
    const bo = baseEval.agg.offense;

    const armourDetail = formatArmourDetail;
    const evaDetail = formatEvasionDetail;
    const esDetail = formatEsDetail;

    const totalAilment = (o) =>
      o.igniteMag +
      o.shockMag +
      o.chillMag +
      o.freezeBuildup +
      o.bleedMag +
      o.poisonMag +
      o.ailmentMag;

    const totalPen = (ev) =>
      +(
        ev.penByType.fire * (ev.effectiveShares.fire / 100) +
        ev.penByType.cold * (ev.effectiveShares.cold / 100) +
        ev.penByType.lightning * (ev.effectiveShares.lightning / 100) +
        ev.penByType.chaos * (ev.effectiveShares.chaos / 100)
      ).toFixed(2);

    const rows = [
      // Offense
      row(
        "offense",
        "dpsScore",
        "Effective DPS Score",
        currEval.dpsScore,
        baseEval.dpsScore,
        "",
        "Relative score (100 = unscaled baseline)",
      ),
      row(
        "offense",
        "effectiveInc",
        `Effective increased Damage (${currEval.profile.name})`,
        currEval.effectiveIncreased,
        baseEval.effectiveIncreased,
        "%",
        "Weighted by skill tags & damage split",
      ),
      row(
        "offense",
        "speed",
        currEval.profile.tags.isSpell && !currEval.profile.tags.isAttack
          ? "Cast + Skill Speed"
          : "Attack + Skill Speed",
        currEval.applicableSpeed,
        baseEval.applicableSpeed,
        "%",
      ),
      row(
        "offense",
        "critChance",
        "Increased Crit Chance (applicable)",
        currEval.applicableCritChance,
        baseEval.applicableCritChance,
        "%",
        `Modeled crit: ${currEval.effCritChance}%`,
      ),
      row(
        "offense",
        "critDmg",
        "Increased Crit Damage Bonus",
        currEval.applicableCritDamage,
        baseEval.applicableCritDamage,
        "%",
        `Modeled bonus: +${currEval.effCritBonus}%`,
      ),
      row(
        "offense",
        "pen",
        "Weighted Penetration",
        totalPen(currEval),
        totalPen(baseEval),
        "%",
        `Res factor ×${currEval.penFactor}`,
      ),
      row(
        "offense",
        "extra",
        "Gain % as Extra Damage",
        currEval.extraTotalPct,
        baseEval.extraTotalPct,
        "%",
      ),
      row(
        "offense",
        "ailment",
        "Ailment Magnitude & Buildup",
        totalAilment(co),
        totalAilment(bo),
        "%",
        [
          co.freezeBuildup ? `${co.freezeBuildup}% Freeze` : "",
          co.igniteMag ? `${co.igniteMag}% Ignite` : "",
          co.shockMag ? `${co.shockMag}% Shock` : "",
          co.bleedMag ? `${co.bleedMag}% Bleed` : "",
          co.poisonMag ? `${co.poisonMag}% Poison` : "",
          co.ailmentMag ? `${co.ailmentMag}% All` : "",
        ]
          .filter(Boolean)
          .join(" · "),
      ),
      // Defence
      row("defence", "armourPct", "Total % increased Armour", cd.totalArmourPct, bd.totalArmourPct, "%", armourDetail(cd)),
      row("defence", "evasionPct", "Total % increased Evasion", cd.totalEvasionPct, bd.totalEvasionPct, "%", evaDetail(cd)),
      row("defence", "esPct", "Total % increased Energy Shield", cd.totalEsPct, bd.totalEsPct, "%", esDetail(cd)),
      row("defence", "lifeFlat", "Flat maximum Life", cd.lifeFlat, bd.lifeFlat, ""),
      row("defence", "lifePct", "% increased maximum Life", cd.lifePct, bd.lifePct, "%"),
      row("defence", "resFire", "Fire Resistance", cd.totalResFire, bd.totalResFire, "%", cd.resAllEle ? `Includes +${cd.resAllEle}% All Ele` : ""),
      row("defence", "resCold", "Cold Resistance", cd.totalResCold, bd.totalResCold, "%", cd.resAllEle ? `Includes +${cd.resAllEle}% All Ele` : ""),
      row("defence", "resLightning", "Lightning Resistance", cd.totalResLightning, bd.totalResLightning, "%", cd.resAllEle ? `Includes +${cd.resAllEle}% All Ele` : ""),
      row("defence", "resChaos", "Chaos Resistance", cd.resChaos, bd.resChaos, "%"),
      row("defence", "block", "Block Chance", cd.blockChance, bd.blockChance, "%"),
      row("defence", "recovery", "Life Recoup + Regen %", cd.lifeRecoup + cd.lifeRegenPct, bd.lifeRecoup + bd.lifeRegenPct, "%", [cd.lifeRecoup ? `${cd.lifeRecoup}% recoup` : "", cd.lifeRegenPct ? `${cd.lifeRegenPct}% regen/s` : "", cd.lifeLeech ? `${cd.lifeLeech}% inc. leech` : ""].filter(Boolean).join(" · ")),
      row("defence", "esRecharge", "ES Recharge Start / Rate", cd.esRechargeStart + cd.esRechargeRate, bd.esRechargeStart + bd.esRechargeRate, "%"),
      // Attributes & Utility
      row("utility", "str", "Strength", currEval.defences.totalStr, baseEval.defences.totalStr, ""),
      row("utility", "dex", "Dexterity", currEval.defences.totalDex, baseEval.defences.totalDex, ""),
      row("utility", "int", "Intelligence", currEval.defences.totalInt, baseEval.defences.totalInt, ""),
      row("utility", "anyAttr", "Unassigned Attributes (+5 nodes)", cu.anyAttr, bu.anyAttr, ""),
      row("utility", "manaFlat", "Maximum Mana", cu.manaFlat, bu.manaFlat, ""),
      row("utility", "manaRegen", "Mana Regeneration Rate", cu.manaRegenRate, bu.manaRegenRate, "%"),
      row("utility", "spirit", "Spirit", cu.spiritFlat, bu.spiritFlat, ""),
      row("utility", "moveSpeed", "Movement Speed", cu.moveSpeed, bu.moveSpeed, "%"),
      row("utility", "aoe", "Area of Effect", cu.aoe + (currEval.profile.tags.isAttack ? cu.attackAoe : cu.spellAoe), bu.aoe + (currEval.profile.tags.isAttack ? bu.attackAoe : bu.spellAoe), "%"),
      row("utility", "duration", "Skill Effect Duration", cu.duration, bu.duration, "%"),
      row("utility", "cdr", "Cooldown Recovery Rate", cu.cooldownRecovery, bu.cooldownRecovery, "%"),
    ];

    // Notable diff
    const baseIds = new Set(baselineBuild.ids || []);
    const currIds = new Set(currentBuild.ids || []);
    const addedNotables = currEval.agg.notables.filter((n) => !baseIds.has(n.id));
    const removedNotables = baseEval.agg.notables.filter((n) => !currIds.has(n.id));

    // Build concise verdict explaining WHY one path wins
    const reasons = [];
    const incDiff = +(currEval.effectiveIncreased - baseEval.effectiveIncreased).toFixed(1);
    const spdDiff = +(currEval.applicableSpeed - baseEval.applicableSpeed).toFixed(1);
    const critDiff = +((currEval.critFactor / baseEval.critFactor - 1) * 100).toFixed(1);
    const moreDiff = +((currEval.moreAndExtraFactor / (baseEval.moreAndExtraFactor || 1) - 1) * 100).toFixed(1);
    const penDiff = +((currEval.penFactor / baseEval.penFactor - 1) * 100).toFixed(1);

    if (Math.abs(incDiff) >= 1)
      reasons.push(`${incDiff > 0 ? "+" : ""}${incDiff}% effective increased damage`);
    if (Math.abs(spdDiff) >= 1)
      reasons.push(`${spdDiff > 0 ? "+" : ""}${spdDiff}% speed`);
    if (Math.abs(critDiff) >= 0.5)
      reasons.push(`${critDiff > 0 ? "+" : ""}${critDiff}% crit output`);
    if (Math.abs(moreDiff) >= 0.5)
      reasons.push(`${moreDiff > 0 ? "+" : ""}${moreDiff}% more/extra scaling`);
    if (Math.abs(penDiff) >= 0.5)
      reasons.push(`${penDiff > 0 ? "+" : ""}${penDiff}% penetration scaling`);

    const winner =
      Math.abs(dpsDeltaPct) < 0.25
        ? "tie"
        : dpsDeltaPct > 0
          ? "current"
          : "baseline";
    let verdict;
    if (winner === "tie") {
      verdict = `Roughly tied in modeled DPS for ${currEval.profile.name} (${dpsDeltaPct >= 0 ? "+" : ""}${dpsDeltaPct}%${pointDelta ? `, ${pointDelta > 0 ? "+" : ""}${pointDelta} pts` : ""}). Check Totals for defences and full tree breakdown.`;
    } else if (winner === "current") {
      verdict = `Current wins by +${dpsDeltaPct}% modeled DPS for ${currEval.profile.name}${pointDelta !== 0 ? ` (${pointDelta > 0 ? "+" : ""}${pointDelta} pts)` : " (same points)"}${reasons.length ? ` — driven by ${reasons.slice(0, 3).join(", ")}` : ""}.`;
    } else {
      verdict = `${baselineBuild.name || "Baseline"} leads by +${Math.abs(dpsDeltaPct)}% modeled DPS for ${currEval.profile.name}${pointDelta !== 0 ? ` (current uses ${pointDelta > 0 ? "+" : ""}${pointDelta} pts)` : " (same points)"}${reasons.length ? ` — key deltas: ${reasons.slice(0, 3).join(", ")}` : ""}.`;
    }
    if (currEval.wasted.length && winner !== "current") {
      verdict += ` Current wastes ${currEval.wasted[0].value}${currEval.wasted[0].unit} ${currEval.wasted[0].label}.`;
    } else if (baseEval.wasted.length && winner === "current") {
      verdict += ` Baseline wastes ${baseEval.wasted[0].value}${baseEval.wasted[0].unit} ${baseEval.wasted[0].label}.`;
    }

    const effectiveIncDelta = +(currEval.effectiveIncreased - baseEval.effectiveIncreased).toFixed(2);
    const speedDelta = +(currEval.applicableSpeed - baseEval.applicableSpeed).toFixed(2);
    const critDeltaPct = +((currEval.critFactor / (baseEval.critFactor || 1) - 1) * 100).toFixed(2);
    const moreExtraDeltaPct = +((currEval.moreAndExtraFactor / (baseEval.moreAndExtraFactor || 1) - 1) * 100).toFixed(2);
    const penDeltaPct = +((currEval.penFactor / (baseEval.penFactor || 1) - 1) * 100).toFixed(2);

    const skillVerdictMetrics = [
      { id: "dps", label: "Net DPS", value: dpsDeltaPct, unit: "%", invert: false },
      { id: "effectiveInc", label: "Effective Inc.", value: effectiveIncDelta, unit: "%", invert: false },
      { id: "speed", label: "Speed", value: speedDelta, unit: "%", invert: false },
      { id: "crit", label: "Crit", value: critDeltaPct, unit: "%", invert: false },
      { id: "moreExtra", label: "More / Extra", value: moreExtraDeltaPct, unit: "%", invert: false },
      { id: "pen", label: "Pen", value: penDeltaPct, unit: "%", invert: false },
      { id: "points", label: "Points", value: pointDelta, unit: "", invert: true },
      {
        id: "efficiency",
        label: "DPS / pt",
        value: efficiency,
        text: efficiency != null ? `${dpsDeltaPct >= 0 ? "+" : ""}${efficiency}% / pt` : "Same pts",
        unit: "",
        invert: false,
      },
    ];

    const armourDelta = +(cd.totalArmourPct - bd.totalArmourPct).toFixed(1);
    const evasionDelta = +(cd.totalEvasionPct - bd.totalEvasionPct).toFixed(1);
    const esDelta = +(cd.totalEsPct - bd.totalEsPct).toFixed(1);
    const lifeFlatDelta = +(cd.lifeFlat - bd.lifeFlat).toFixed(0);
    const lifePctDelta = +(cd.lifePct - bd.lifePct).toFixed(1);
    const curDef = currEval.defences;
    const baseDef = baseEval.defences;
    const ehpDelta = curDef && baseDef ? Math.round(curDef.ehp - baseDef.ehp) : 0;
    const ehpDeltaPct =
      curDef && baseDef && baseDef.ehp > 0
        ? +((curDef.ehp / baseDef.ehp - 1) * 100).toFixed(2)
        : 0;
    const totalLifeDelta = curDef && baseDef ? Math.round(curDef.totalLife - baseDef.totalLife) : 0;
    const isIdentical =
      pointDelta === 0 &&
      Math.abs(dpsDelta) < 1 &&
      Math.abs(dpsDeltaPct) < 0.05 &&
      Math.abs(ehpDelta) < 1 &&
      Math.abs(armourDelta) < 0.05 &&
      Math.abs(evasionDelta) < 0.05 &&
      Math.abs(esDelta) < 0.05 &&
      Math.abs(lifeFlatDelta) < 0.5 &&
      Math.abs(lifePctDelta) < 0.05 &&
      addedNotables.length === 0 &&
      removedNotables.length === 0 &&
      rows.every((r) => Math.abs(r.delta) < 0.005);

    return {
      current: currEval,
      baseline: baseEval,
      dpsDelta,
      dpsDeltaPct,
      ehpDelta,
      ehpDeltaPct,
      totalLifeDelta,
      avgHitDelta,
      hitsPerSecDelta,
      critChanceDelta,
      effectiveIncDelta,
      speedDelta,
      critDeltaPct,
      moreExtraDeltaPct,
      penDeltaPct,
      pointDelta,
      passiveDelta,
      efficiency,
      dpsPerPoint,
      isIdentical,
      skillVerdictMetrics,
      armourDelta,
      evasionDelta,
      esDelta,
      lifeFlatDelta,
      lifePctDelta,
      rows,
      addedNotables,
      removedNotables,
      winner,
      verdict,
    };
  }

  function mergeBucketSources(agg, keys) {
    const out = [];
    for (const k of keys) {
      const list = agg?.bucketSources?.get(k);
      if (list) out.push(...list);
    }
    // Sort notables/keystones first, then larger contributions
    return out.sort((a, b) => {
      const ak = a.kind === "key" ? 2 : a.kind === "big" ? 1 : 0;
      const bk = b.kind === "key" ? 2 : b.kind === "big" ? 1 : 0;
      return bk - ak || Math.abs(b.value || 0) - Math.abs(a.value || 0) || String(a.label).localeCompare(String(b.label));
    });
  }

  function extractNumericPattern(text) {
    const s = String(text || "").trim();
    // Standard leading number: "+15% increased Fire Damage" or "20% increased Immobilisation Buildup"
    let m = s.match(/^([+-]?\d+(?:\.\d+)?)(%?)\s+(.+)$/);
    if (m) {
      return {
        key: `${m[2]} ${m[3]}`.toLowerCase(),
        label: m[3],
        unit: m[2],
        value: Number(m[1]),
      };
    }
    // Embedded single number: "Companions have 12% increased maximum Life" or "Add 10% of maximum Energy Shield..."
    m = s.match(/^([^0-9+-]+?)\s+([+-]?\d+(?:\.\d+)?)(%?)\s+(.+)$/);
    if (m && !/\d/.test(m[4])) {
      const pattern = `${m[1]} #${m[3]} ${m[4]}`;
      return {
        key: pattern.toLowerCase(),
        label: `${m[1]} … ${m[4]}`,
        unit: m[3],
        value: Number(m[2]),
      };
    }
    return null;
  }

  function collectRollupExtras(agg, predicate) {
    const map = new Map();
    const allItems = [
      ...(agg.rawByCategory.offense || []),
      ...(agg.rawByCategory.defence || []),
      ...(agg.rawByCategory.utility || []),
    ];
    for (const item of allItems) {
      if (!predicate(item)) continue;
      const num = extractNumericPattern(item.text);
      const cat = item.totalsCategory || classifyTotalsCategory(item.text);
      const key = num
        ? `${item.conditional ? "cond:" : "raw:"}${cat}:${num.key}`
        : `${item.conditional ? "cond:" : "spec:"}${cat}:${item.text.toLowerCase()}`;
      if (!map.has(key)) {
        map.set(key, {
          key,
          category: cat,
          label: num ? num.label : item.text,
          unit: num ? num.unit : "",
          value: num ? num.value : null,
          conditional: !!item.conditional,
          isSpecial: !num && !item.conditional,
          sources: [],
        });
      }
      const rec = map.get(key);
      if (num && rec.value != null && rec.sources.length > 0) {
        rec.value = +(rec.value + num.value).toFixed(3);
      }
      rec.sources.push({
        source: item.source,
        label: item.label,
        nodeId: item.nodeId,
        kind: item.kind || null,
        asc: !!item.asc,
        value: num ? num.value : null,
        text: item.text,
        conditional: !!item.conditional,
      });
    }
    return map;
  }

  function computeDamageBuckets(rotOrSkillEval) {
    if (!rotOrSkillEval) {
      return {
        increased: 1,
        increasedPct: 0,
        speed: 1,
        aps: 1,
        crit: 1,
        moreExtra: 1,
        enemyPen: 1,
        dps: 0,
        dpsRaw: 0,
        saturatedKey: null,
        starvedKeys: [],
      };
    }
    const items = Array.isArray(rotOrSkillEval.breakdown) && rotOrSkillEval.breakdown.length
      ? rotOrSkillEval.breakdown.map((b) => ({ w: b.weight || 0, ev: b.eval }))
      : [{ w: 100, ev: rotOrSkillEval }];
    const sumW = items.reduce((a, x) => a + (x.w || 0), 0) || 100;
    const wAvg = (fn, defVal = 1) =>
      items.reduce((a, x) => a + (x.ev ? fn(x.ev) : defVal) * ((x.w || 0) / sumW), 0);

    const increasedPct = +wAvg((e) => e.effectiveIncreased || 0, 0).toFixed(1);
    const increased = +(1 + increasedPct / 100).toFixed(2);
    const speed = +wAvg((e) => e.speedFactor || 1, 1).toFixed(2);
    const aps = +wAvg((e) => e.hitsPerSec || 1, 1).toFixed(2);
    const crit = +wAvg((e) => e.critFactor || 1, 1).toFixed(2);
    const moreExtra = +wAvg((e) => e.moreAndExtraFactor || 1, 1).toFixed(2);
    const enemyPen = +wAvg((e) => e.enemyPenFactor ?? e.penFactor ?? 1, 1).toFixed(2);

    const entries = [
      ["increased", increased],
      ["speed", speed],
      ["crit", crit],
      ["moreExtra", moreExtra],
      ["enemyPen", enemyPen],
    ];
    let saturatedKey = null;
    let maxVal = 1.35;
    for (const [k, v] of entries) {
      if (v > maxVal) {
        maxVal = v;
        saturatedKey = k;
      }
    }
    const starvedKeys = entries
      .filter(([k, v]) => k !== saturatedKey && v <= 1.12)
      .map(([k]) => k);

    return {
      increased,
      increasedPct,
      speed,
      aps,
      crit,
      moreExtra,
      enemyPen,
      dps: rotOrSkillEval.dps || 0,
      dpsRaw: rotOrSkillEval.dpsRaw || 0,
      saturatedKey,
      starvedKeys,
    };
  }

  function hasRageSkill(group) {
    return Array.isArray(group) && group.some(name => /^(?:rage (?:i|ii|iii)|raging cry|maul|eternal rage|ferocious roar|sanguine revelry|walking calamity)$/i.test(name));
  }

  function computeRageRamp(build, agg, playstyle, options = {}) {
    const econ = computeRageEconomy(build, agg, playstyle, options);
    const { maxRage, ragePerHit, rageGenPerSec } = econ;
    const windowSec = playstyle?.target === "mapping" ? 6 : 15;
    const hasGenerator = rageGenPerSec > 0 && !econ.sparseIgnites;
    const secToFull = hasGenerator ? maxRage / rageGenPerSec : null;
    const pinned = options.scenario?.states?.rage ?? options.pinnedStates?.rage ?? options.scenario?.pinnedStates?.rage ??
      playstyle?.pinnedStates?.rage ?? build?.pinnedStates?.rage ?? build?.pobConfig?.multiplierRage;
    const manual = Math.min(maxRage, Math.max(0, Number(pinned ?? playstyle?.states?.rage) || 0));
    const mode = pinned != null || playstyle?.manualOverrides?.rage ? "manual" : playstyle?.rageMode || "auto";
    // Area under min(rate * t, cap) over a continuous combat window.
    const avgRage = mode === "cap" ? maxRage : mode === "manual" ? manual : !hasGenerator ? 0 :
      secToFull <= windowSec ? maxRage * (1 - secToFull / (2 * windowSec)) : rageGenPerSec * windowSec / 2;
    const show = maxRage > 30 || rageGenPerSec > 0 || manual > 0 || mode !== "auto";
    const buffFx = options._buffEffects !== undefined ? options._buffEffects :
      computeActiveBuffEffects(build, playstyle, options);
    const mult = agg?.mechanics?.noRageEffect ? 0 : 1 + (buffFx?.rageEffectPct || 0) / 100;
    return {
      ...econ, mode, show, avgRage, windowSec, secToFull, hasGenerator,
      costPerUse:agg.mechanics.rageCost?5:0,noInherentLoss:!!agg.mechanics.noRageLoss,
      regen:Math.round(avgRage*(agg.mechanics.rageRegenPct||0)/10*(agg.mechanics.manaToRage?1+agg.utility.manaRegenRate/100:1))/10,
      baseMaxRage: 30, bonusMaxRage: maxRage - 30,
      rageMoreAtCapPct: maxRage * mult, aps: econ.genAps,
      hitsToFull: ragePerHit > 0 ? Math.ceil(maxRage / ragePerHit) : null,
      warning: econ.sparseIgnites ? "Ignites too infrequent for sustained Rage (" + rageGenPerSec.toFixed(3) + " Rage/s)" :
        show && !hasGenerator ? "No Rage generator linked" : "",
    };
  }

  function computeBuffDpsContributions(build, rotEval, options = {}) {
    const out = new Map();
    const skills = Array.isArray(build?.skills) ? build.skills : [];
    if (!skills.length || !rotEval) return out;
    const ps = rotEval.playstyle || getPlaystyle(build, options);
    const upMap = ps.buffUptimes || {};
    const baseDpsRaw = rotEval.dpsRaw || 0;
    const reusedOpts = {
      ...options,
      usePlaystyle: true,
      autoDeriveUptimes: false,
      // A buff may enable other gates (Companion presence, Banner auras).
      agg: undefined, defences: undefined,
    };

    for (let i = 0; i < skills.length; i++) {
      const grp = skills[i];
      if (!grp || !grp[0]) continue;
      const role = classifySkillRole(grp);
      if (!role.isBuffLike) continue;
      const name = grp[0];
      const low = name.toLowerCase();
      let uptimePct = 0;
      let matchKey = name;
      if (Object.hasOwn(upMap, name)) {
        uptimePct = Number(upMap[name]) || 0;
      } else {
        for (const [k, v] of Object.entries(upMap)) {
          if (k.toLowerCase() === low) {
            uptimePct = Number(v) || 0;
            matchKey = k;
            break;
          }
        }
      }

      const nextWith = (val) => {
        const nextUptimes = { ...upMap };
        delete nextUptimes[matchKey];
        nextUptimes[name] = val;
        return evaluateRotation(build, {
          ...reusedOpts,
          playstyle: { ...ps, buffUptimes: nextUptimes },
        });
      };

      let dpsDelta = 0;
      let potentialDpsDelta;
      if (uptimePct > 0) {
        const zeroRot = nextWith(0);
        dpsDelta = Math.round(baseDpsRaw - (zeroRot?.dpsRaw || 0));
        if (uptimePct < 100) {
          const fullRot = nextWith(100);
          potentialDpsDelta = Math.round((fullRot?.dpsRaw || 0) - (zeroRot?.dpsRaw || 0));
        } else {
          potentialDpsDelta = dpsDelta;
        }
      } else {
        const fullRot = nextWith(100);
        potentialDpsDelta = Math.round((fullRot?.dpsRaw || 0) - baseDpsRaw);
      }

      out.set(i, {
        name,
        uptimePct,
        dpsDelta,
        potentialDpsDelta,
        hasDpsImpact: Math.abs(dpsDelta) >= 1 || Math.abs(potentialDpsDelta) >= 1,
      });
    }
    return out;
  }

  function compareTotals(currentBuild, baselineBuild = null, options = {}) {
    const source = options.source || "tree";
    const set = options.set || "I";
    const includeConditional = !!options.includeConditional;
    const evalOpts = {
      source, set, includeConditional, enemyLevel: options.enemyLevel,
      resistPenalty: options.resistPenalty, playstyle: options.playstyle,
    };

    const cur = aggregate(currentBuild, evalOpts);
    const hasBaseline = !!baselineBuild;
    const base = hasBaseline ? aggregate(baselineBuild, evalOpts) : null;

    const co = cur.offense;
    const bo = base ? base.offense : null;
    const cd = cur.defence;
    const bd = base ? base.defence : null;
    const cu = cur.utility;
    const bu = base ? base.utility : null;

    const armourDetail = formatArmourDetail;
    const evaDetail = formatEvasionDetail;
    const esDetail = formatEsDetail;

    const scopedExtra = (o, dt) => o.irEffects.filter(e => e.to === dt && !gainFields[e.from]);
    const totalExtra = (o, dt) =>
      +((o.extra[dt] || 0) + (o.extraAttack[dt] || 0) + (o.extraSpell[dt] || 0) +
        (o.extraPhysical[dt] || 0) + (o.extraElemental[dt] || 0) + scopedExtra(o, dt).reduce((sum,e) => sum + e.value, 0)).toFixed(2);
    const extraDetail = (o, dt) =>
      [
        ...scopedExtra(o, dt).map(e => e.value + "% of " + e.from),
        o.extraPhysical[dt] ? String(o.extraPhysical[dt]) + "% of physical" : "",
        o.extraElemental[dt] ? String(o.extraElemental[dt]) + "% of elemental" : "",
        o.extra[dt] ? `${o.extra[dt]}% all` : "",
        o.extraAttack[dt] ? `${o.extraAttack[dt]}% attack` : "",
        o.extraSpell[dt] ? `${o.extraSpell[dt]}% spell` : "",
      ]
        .filter(Boolean)
        .join(" + ");

    const rows = [];
    const summaryMap = { damage: [], defence: [], attributes: [], utility: [] };

    const addBucketRow = ({
      id,
      category,
      label,
      shortLabel,
      curVal,
      baseVal = 0,
      unit = "%",
      detail = "",
      sourceKeys = [],
      summary = true,
      tone = "",
    }) => {
      const cNum = +Number(curVal || 0).toFixed(2);
      const bNum = hasBaseline ? +Number(baseVal || 0).toFixed(2) : 0;
      const delta = hasBaseline ? +(cNum - bNum).toFixed(2) : 0;
      if (Math.abs(cNum) < 0.005 && (!hasBaseline || Math.abs(bNum) < 0.005)) {
        return;
      }
      const rec = {
        id,
        category,
        label,
        shortLabel: shortLabel || label,
        unit,
        current: cNum,
        baseline: bNum,
        delta,
        conditional: false,
        includedInTotals: true,
        isKeystone: false,
        isSpecial: false,
        detail,
        tone,
        sources: mergeBucketSources(cur, sourceKeys),
        baselineSources: base ? mergeBucketSources(base, sourceKeys) : [],
      };
      rows.push(rec);
      if (summary) {
        summaryMap[category].push({
          id,
          label: shortLabel || label,
          value: cNum,
          baseline: bNum,
          delta,
          unit,
          detail,
          tone,
        });
      }
    };

    // 1. DAMAGE GAINED (every allocated damage type & offense bucket in totality)
    const dmgDefs = [
      ["generic", "increased Damage", "Generic Dmg", ""],
      ["physical", "increased Physical Damage", "Physical", "dmg-physical"],
      ["fire", "increased Fire Damage", "Fire", "dmg-fire"],
      ["cold", "increased Cold Damage", "Cold", "dmg-cold"],
      ["lightning", "increased Lightning Damage", "Lightning", "dmg-lightning"],
      ["chaos", "increased Chaos Damage", "Chaos", "dmg-chaos"],
      ["elemental", "increased Elemental Damage", "Elemental", ""],
      ["attack", "increased Attack Damage", "Attack", ""],
      ["spell", "increased Spell Damage", "Spell", ""],
      ["melee", "increased Melee Damage", "Melee", ""],
      ["projectile", "increased Projectile Damage", "Projectile", ""],
      ["area", "increased Area Damage", "Area", ""],
      ["strike", "increased Strike Damage", "Strike", ""],
      ["slam", "increased Slam Damage", "Slam", ""],
      ["hit", "increased Damage with Hits", "Hit Dmg", ""],
      ["dot", "increased Damage over Time", "DoT", ""],
      ["attackPhysical", "increased Attack Physical Damage", "Attack Phys", "dmg-physical"],
      ["attackFire", "increased Attack Fire Damage", "Attack Fire", "dmg-fire"],
      ["attackCold", "increased Attack Cold Damage", "Attack Cold", "dmg-cold"],
      ["attackLightning", "increased Attack Lightning Damage", "Attack Light", "dmg-lightning"],
      ["attackChaos", "increased Attack Chaos Damage", "Attack Chaos", "dmg-chaos"],
      ["attackElemental", "increased Attack Elemental Damage", "Attack Ele", ""],
      ["attackArea", "increased Attack Area Damage", "Attack Area", ""],
      ["spellPhysical", "increased Spell Physical Damage", "Spell Phys", "dmg-physical"],
      ["spellFire", "increased Spell Fire Damage", "Spell Fire", "dmg-fire"],
      ["spellCold", "increased Spell Cold Damage", "Spell Cold", "dmg-cold"],
      ["spellLightning", "increased Spell Lightning Damage", "Spell Light", "dmg-lightning"],
      ["spellChaos", "increased Spell Chaos Damage", "Spell Chaos", "dmg-chaos"],
      ["spellElemental", "increased Spell Elemental Damage", "Spell Ele", ""],
      ["spellArea", "increased Spell Area Damage", "Spell Area", ""],
      ["meleePhysical", "increased Melee Physical Damage", "Melee Phys", "dmg-physical"],
      ["projectilePhysical", "increased Projectile Physical Damage", "Proj Phys", "dmg-physical"],
      ["minion", "Minions deal increased Damage", "Minion", ""],
      ["companion", "Companions deal increased Damage", "Companion", ""],
      ["channelling", "Channelling Skills deal increased Damage", "Channelling", ""],
      ["warcry", "increased Warcry Damage", "Warcry", ""],
      ["totem", "increased Totem Damage", "Totem", ""],
    ];
    for (const [k, label, shortLabel, tone] of dmgDefs) {
      const detail =
        k === "companion" && co.companionAppliesToYou ? "Applies to you" : "";
      addBucketRow({
        id: "dmg_" + k,
        category: "damage",
        label,
        shortLabel,
        curVal: co[k],
        baseVal: bo ? bo[k] : 0,
        unit: "%",
        detail,
        sourceKeys: ["offense." + k],
        tone,
      });
    }

    // Speed, Crit, Penetration, Exposure, Gain as Extra, Gem Levels, Flat Added
    const offScaleDefs = [
      ["attackSpeed", "increased Attack Speed", "Attack Speed"],
      ["castSpeed", "increased Cast Speed", "Cast Speed"],
      ["skillSpeed", "increased Skill Speed", "Skill Speed"],
      ["warcrySpeed", "increased Warcry Speed", "Warcry Speed"],
      ["critChance", "increased Critical Hit Chance", "Crit Chance"],
      ["attackCritChance", "increased Attack Critical Hit Chance", "Attack Crit"],
      ["spellCritChance", "increased Spell Critical Hit Chance", "Spell Crit"],
      ["meleeCritChance", "increased Melee Critical Hit Chance", "Melee Crit"],
      ["critDamage", "increased Critical Damage Bonus", "Crit Bonus"],
      ["attackCritDamage", "increased Attack Critical Damage Bonus", "Atk Crit Bonus"],
      ["spellCritDamage", "increased Spell Critical Damage Bonus", "Spell Crit Bonus"],
      ["penElemental", "Elemental Penetration", "Ele Pen"],
      ["penFire", "Fire Penetration", "Fire Pen"],
      ["penCold", "Cold Penetration", "Cold Pen"],
      ["penLightning", "Lightning Penetration", "Light Pen"],
      ["penPhysical", "Physical Penetration", "Phys Pen"],
      ["penChaos", "Chaos Penetration", "Chaos Pen"],
      ["exposureElemental", "Elemental Exposure", "Ele Exposure"],
      ["exposureFire", "Fire Exposure", "Fire Exposure"],
      ["exposureCold", "Cold Exposure", "Cold Exposure"],
      ["exposureLightning", "Lightning Exposure", "Light Exposure"],
    ];
    for (const [k, label, shortLabel] of offScaleDefs) {
      addBucketRow({
        id: "off_" + k,
        category: "damage",
        label,
        shortLabel,
        curVal: co[k],
        baseVal: bo ? bo[k] : 0,
        unit: "%",
        sourceKeys: ["offense." + k],
      });
    }
    for (const dt of DAMAGE_TYPES) {
      addBucketRow({
        id: "extra_" + dt,
        category: "damage",
        label: `Gain % of Damage as Extra ${TYPE_LABELS[dt]}`,
        shortLabel: `Extra ${TYPE_LABELS[dt]}`,
        curVal: totalExtra(co, dt),
        baseVal: bo ? totalExtra(bo, dt) : 0,
        unit: "%",
        detail: extraDetail(co, dt),
        sourceKeys: [
          "offense.extra." + dt,
          "offense.extraPhysical." + dt,
          "offense.extraElemental." + dt,
          "offense.extraAttack." + dt,
          "offense.extraSpell." + dt,
        ],
        tone: "dmg-" + dt,
      });
    }
    for (const dt of DAMAGE_TYPES) {
      addBucketRow({
        id: "flat_" + dt,
        category: "damage",
        label: `Avg Flat Added ${TYPE_LABELS[dt]} Damage`,
        shortLabel: `Flat ${TYPE_LABELS[dt]}`,
        curVal: co.flatDamage[dt],
        baseVal: bo ? bo.flatDamage[dt] : 0,
        unit: "",
        sourceKeys: ["offense.flatDamage." + dt],
        tone: "dmg-" + dt,
      });
    }
    for (const [gk, glabel] of [
      ["all", "+Level to All Skills"],
      ["attack", "+Level to Attack Skills"],
      ["melee", "+Level to Melee Skills"],
      ["projectile", "+Level to Projectile Skills"],
      ["spell", "+Level to Spell Skills"],
      ["physical", "+Level to Physical Skills"],
      ["fire", "+Level to Fire Skills"],
      ["cold", "+Level to Cold Skills"],
      ["lightning", "+Level to Lightning Skills"],
      ["chaos", "+Level to Chaos Skills"],
      ["minion", "+Level to Minion Skills"],
    ]) {
      addBucketRow({
        id: "gemlvl_" + gk,
        category: "damage",
        label: glabel,
        shortLabel: glabel.replace("+Level to ", "+Lvl "),
        curVal: co.gemLevels[gk],
        baseVal: bo ? bo.gemLevels[gk] : 0,
        unit: "",
        sourceKeys: ["offense.gemLevels." + gk],
      });
    }
    if (co.more.length || (bo && bo.more.length)) {
      const moreSum = (arr) =>
        +(arr || []).reduce((acc, m) => acc + (m.value || 0), 0).toFixed(2);
      const cMore = moreSum(co.more);
      const bMore = bo ? moreSum(bo.more) : 0;
      rows.push({
        id: "off_more",
        category: "damage",
        label: "More / Less Damage Multipliers",
        shortLabel: "More Dmg",
        unit: "%",
        current: cMore,
        baseline: bMore,
        delta: hasBaseline ? +(cMore - bMore).toFixed(2) : 0,
        conditional: false,
        includedInTotals: true,
        isKeystone: false,
        isSpecial: false,
        detail: co.more.map((m) => `${m.value > 0 ? "+" : ""}${m.value}% ${m.scope}`).join(" · "),
        sources: co.more.map((m) => ({
          source: m.nodeId != null ? "tree" : "gear",
          label: m.source,
          nodeId: m.nodeId ?? null,
          value: m.value,
          text: m.text || `${m.value}% more ${m.scope} damage`,
          conditional: false,
        })),
        baselineSources: [],
      });
      summaryMap.damage.push({
        id: "off_more",
        label: "More Dmg",
        value: cMore,
        baseline: bMore,
        delta: hasBaseline ? +(cMore - bMore).toFixed(2) : 0,
        unit: "%",
      });
    }

    // 2. DEFENCES GAINED (rolled-up without double-counting)
    addBucketRow({
      id: "def_armourPct",
      category: "defence",
      label: "Total % increased Armour",
      shortLabel: "Armour %",
      curVal: cd.totalArmourPct,
      baseVal: bd ? bd.totalArmourPct : 0,
      unit: "%",
      detail: armourDetail(cd),
      sourceKeys: [
        "defence.armourPct",
        "defence.armourEvasionPct",
        "defence.armourEsPct",
        "defence.allDefencesPct",
      ],
    });
    addBucketRow({
      id: "def_evasionPct",
      category: "defence",
      label: "Total % increased Evasion",
      shortLabel: "Evasion %",
      curVal: cd.totalEvasionPct,
      baseVal: bd ? bd.totalEvasionPct : 0,
      unit: "%",
      detail: evaDetail(cd),
      sourceKeys: [
        "defence.evasionPct",
        "defence.armourEvasionPct",
        "defence.evasionEsPct",
        "defence.allDefencesPct",
      ],
    });
    addBucketRow({
      id: "def_esPct",
      category: "defence",
      label: "Total % increased Energy Shield",
      shortLabel: "Energy Shield %",
      curVal: cd.totalEsPct,
      baseVal: bd ? bd.totalEsPct : 0,
      unit: "%",
      detail: esDetail(cd),
      sourceKeys: [
        "defence.esPct",
        "defence.armourEsPct",
        "defence.evasionEsPct",
        "defence.allDefencesPct",
      ],
    });
    addBucketRow({
      id: "def_armourFlat",
      category: "defence",
      label: "Flat Armour",
      shortLabel: "Armour flat",
      curVal: cd.armourFlat,
      baseVal: bd ? bd.armourFlat : 0,
      unit: "",
      sourceKeys: ["defence.armourFlat"],
    });
    addBucketRow({
      id: "def_evasionFlat",
      category: "defence",
      label: "Flat Evasion Rating",
      shortLabel: "Evasion flat",
      curVal: cd.evasionFlat,
      baseVal: bd ? bd.evasionFlat : 0,
      unit: "",
      sourceKeys: ["defence.evasionFlat"],
    });
    addBucketRow({
      id: "def_esFlat",
      category: "defence",
      label: "Flat Maximum Energy Shield",
      shortLabel: "ES flat",
      curVal: cd.esFlat,
      baseVal: bd ? bd.esFlat : 0,
      unit: "",
      sourceKeys: ["defence.esFlat"],
    });
    addBucketRow({
      id: "def_lifePct",
      category: "defence",
      label: "% increased Maximum Life",
      shortLabel: "Life %",
      curVal: cd.lifePct,
      baseVal: bd ? bd.lifePct : 0,
      unit: "%",
      sourceKeys: ["defence.lifePct"],
    });
    addBucketRow({
      id: "def_lifeFlat",
      category: "defence",
      label: "Flat Maximum Life",
      shortLabel: "Life flat",
      curVal: cd.lifeFlat,
      baseVal: bd ? bd.lifeFlat : 0,
      unit: "",
      sourceKeys: ["defence.lifeFlat"],
    });
    addBucketRow({
      id: "def_resFire",
      category: "defence",
      label: "Fire Resistance",
      shortLabel: "Fire Res",
      curVal: cd.totalResFire,
      baseVal: bd ? bd.totalResFire : 0,
      unit: "%",
      detail: cd.resAllEle ? `Includes +${cd.resAllEle}% All Ele` : "",
      sourceKeys: ["defence.resFire", "defence.resAllEle"],
      tone: "dmg-fire",
    });
    addBucketRow({
      id: "def_resCold",
      category: "defence",
      label: "Cold Resistance",
      shortLabel: "Cold Res",
      curVal: cd.totalResCold,
      baseVal: bd ? bd.totalResCold : 0,
      unit: "%",
      detail: cd.resAllEle ? `Includes +${cd.resAllEle}% All Ele` : "",
      sourceKeys: ["defence.resCold", "defence.resAllEle"],
      tone: "dmg-cold",
    });
    addBucketRow({
      id: "def_resLightning",
      category: "defence",
      label: "Lightning Resistance",
      shortLabel: "Light Res",
      curVal: cd.totalResLightning,
      baseVal: bd ? bd.totalResLightning : 0,
      unit: "%",
      detail: cd.resAllEle ? `Includes +${cd.resAllEle}% All Ele` : "",
      sourceKeys: ["defence.resLightning", "defence.resAllEle"],
      tone: "dmg-lightning",
    });
    addBucketRow({
      id: "def_resChaos",
      category: "defence",
      label: "Chaos Resistance",
      shortLabel: "Chaos Res",
      curVal: cd.resChaos,
      baseVal: bd ? bd.resChaos : 0,
      unit: "%",
      sourceKeys: ["defence.resChaos"],
      tone: "dmg-chaos",
    });
    for (const [k, label, shortLabel, unit = "%"] of [
      ["maxResFire", "Maximum Fire Resistance", "Max Fire Res"],
      ["maxResCold", "Maximum Cold Resistance", "Max Cold Res"],
      ["maxResLightning", "Maximum Lightning Resistance", "Max Light Res"],
      ["maxResChaos", "Maximum Chaos Resistance", "Max Chaos Res"],
      ["blockChance", "Block Chance", "Block"],
      ["deflection", "Deflection (% of Evasion)", "Deflection"],
      ["stunThreshold", "increased Stun Threshold", "Stun Thresh."],
      ["ailmentThreshold", "increased Ailment Threshold", "Ailment Thresh."],
      ["armourToEle", "Armour applies to Elemental", "Armour → Ele"],
      ["lifeRecoup", "Damage Recouped as Life", "Life Recoup"],
      ["lifeRegenPct", "Life Regenerated per second %", "Life Regen %"],
      ["lifeRegenFlat", "Life Regenerated per second", "Life Regen", ""],
      ["lifeRegenRate", "increased Life Recovery / Regen Rate", "Life Recovery"],
      ["lifeLeech", "increased Life Leech", "Life Leech"],
      ["esRechargeStart", "Faster Start of ES Recharge", "ES Recharge Start"],
      ["esRechargeRate", "increased ES Recharge Rate", "ES Recharge Rate"],
    ]) {
      addBucketRow({
        id: "def_" + k,
        category: "defence",
        label,
        shortLabel,
        curVal: cd[k],
        baseVal: bd ? bd[k] : 0,
        unit,
        sourceKeys: ["defence." + k],
      });
    }

    const curDef = evaluateDefences(currentBuild, cur, cur.playstyle, evalOpts);
    const baseDef = hasBaseline ? evaluateDefences(baselineBuild, base, base.playstyle, evalOpts) : null;

    // Offense hero summary, multiplicative damage buckets, and Rage ramp for Stats -> Totals
    const activePlaystyle = options.playstyle
      ? normalizePlaystyle(options.playstyle, currentBuild)
      : getPlaystyle(currentBuild, options);
    const rotOpts = {
      source,
      set,
      includeConditional,
      includeAllSets: true,
      enemyLevel: options.enemyLevel,
      enemyDistance: options.enemyDistance, enemyResist:options.enemyResist,
      enemyEvasion: options.enemyEvasion,
      enemyEvasionPct: options.enemyEvasionPct,
      cannotBeEvaded: options.cannotBeEvaded,
      playstyle: activePlaystyle,
      usePlaystyle: true,
      gemLevel: options.gemLevel || null,
    };
    const curRot = evaluateRotation(currentBuild, rotOpts);
    const baseRot = hasBaseline
      ? evaluateRotation(baselineBuild, { ...rotOpts, playstyle: curRot.playstyle })
      : null;
    const resolvedCurDef =
      !options.strictSet && curRot.defences ? curRot.defences : curDef;
    const resolvedBaseDef =
      hasBaseline && !options.strictSet && baseRot?.defences
        ? baseRot.defences
        : baseDef;

    // 3. ATTRIBUTES & RESOURCES — use the same resolved set as the defence receipt.
    for (const label of ["Strength", "Dexterity", "Intelligence"]) {
      const key = label.slice(0, 3), stat = key.toLowerCase();
      addBucketRow({
        id: "attr_" + stat, category: "attributes", label, unit: "",
        curVal: resolvedCurDef["total" + key],
        baseVal: resolvedBaseDef?.["total" + key],
        sourceKeys: ["utility." + stat, "utility.allAttr", "utility.attrPct", "utility." + stat + "Pct"],
      });
    }
    for (const [k, label, shortLabel, unit = ""] of [
      ["anyAttr", "Unassigned Attributes (+5 travel nodes)", "Any Attr", ""],
      ["attrPct", "increased Attributes", "Attributes %", "%"],
      ["manaFlat", "Maximum Mana", "Mana flat", ""],
      ["manaPct", "% increased Maximum Mana", "Mana %", "%"],
      ["manaRegenRate", "Mana Regeneration Rate", "Mana Regen", "%"],
      ["manaCostEfficiency", "Mana Cost Efficiency", "Cost Eff.", "%"],
      ["manaLeech", "increased Mana Leech", "Mana Leech", "%"],
      ["spiritFlat", "Spirit", "Spirit", ""],
      ["spiritPct", "% increased Spirit", "Spirit %", "%"],
      ["moveSpeed", "Movement Speed", "Move Speed", "%"],
      ["accuracyPct", "increased Accuracy Rating", "Accuracy %", "%"],
      ["accuracyFlat", "Flat Accuracy Rating", "Accuracy", ""],
    ]) {
      addBucketRow({
        id: "attr_" + k,
        category: "attributes",
        label,
        shortLabel,
        curVal: cu[k],
        baseVal: bu ? bu[k] : 0,
        unit,
        sourceKeys: ["utility." + k],
      });
    }

    // 4. MECHANICS & UTILITY (Ailments, Stun/Break, Charges, AoE, Duration, CDR)
    for (const [k, label, shortLabel] of [
      ["freezeBuildup", "Freeze Buildup", "Freeze"],
      ["chillMag", "Chill Magnitude", "Chill"],
      ["igniteMag", "Ignite Magnitude", "Ignite"],
      ["flammabilityMag", "Flammability Magnitude", "Flammability"],
      ["shockMag", "Shock Magnitude", "Shock Mag"],
      ["shockChance", "Chance to Shock", "Shock Chance"],
      ["bleedMag", "Bleeding Magnitude", "Bleed Mag"],
      ["bleedChance", "Chance to Inflict Bleeding", "Bleed Chance"],
      ["poisonMag", "Poison Magnitude", "Poison Mag"],
      ["poisonChance", "Chance to Poison", "Poison Chance"],
      ["ailmentMag", "Ailment Magnitude", "Ailment Mag"],
      ["ailmentDuration", "Ailment Duration", "Ailment Dur"],
      ["armourBreak", "Increased Armour Break", "Armour Break"],
      ["stunBuildup", "Stun Buildup", "Stun Buildup"],
    ]) {
      addBucketRow({
        id: "mech_" + k,
        category: "utility",
        label,
        shortLabel,
        curVal: co[k],
        baseVal: bo ? bo[k] : 0,
        unit: "%",
        sourceKeys: ["offense." + k],
      });
    }
    for (const [k, label, shortLabel, unit = "%"] of [
      ["aoe", "Area of Effect", "AoE", "%"],
      ["attackAoe", "Attack Area of Effect", "Attack AoE", "%"],
      ["spellAoe", "Spell Area of Effect", "Spell AoE", "%"],
      ["presenceAoe", "Presence Area of Effect", "Presence AoE", "%"],
      ["duration", "Skill Effect Duration", "Duration", "%"],
      ["cooldownRecovery", "Cooldown Recovery Rate", "Cooldown Rec.", "%"],
      ["maxRage", "Maximum Rage", "Max Rage", ""],
    ]) {
      addBucketRow({
        id: "util_" + k,
        category: "utility",
        label,
        shortLabel,
        curVal: cu[k],
        baseVal: bu ? bu[k] : 0,
        unit,
        sourceKeys: ["utility." + k],
      });
    }

    // 5. Unparsed unconditional numeric & special effects (nothing hidden!)
    const curKeystoneIds = new Set(
      cur.notables.filter((n) => n.kind === "key").map((n) => n.id),
    );
    const baseKeystoneIds = new Set(
      (base?.notables || []).filter((n) => n.kind === "key").map((n) => n.id),
    );

    const curUnparsed = collectRollupExtras(
      cur,
      (item) => !item.parsed && !item.conditional && !curKeystoneIds.has(item.nodeId),
    );
    const baseUnparsed = base
      ? collectRollupExtras(
          base,
          (item) => !item.parsed && !item.conditional && !baseKeystoneIds.has(item.nodeId),
        )
      : new Map();
    const allUnparsedKeys = new Set([...curUnparsed.keys(), ...baseUnparsed.keys()]);
    let unparsedSpecialCount = 0;
    for (const key of allUnparsedKeys) {
      const cRec = curUnparsed.get(key);
      const bRec = baseUnparsed.get(key);
      const sample = cRec || bRec;
      const cVal = cRec ? cRec.value : sample.value != null ? 0 : null;
      const bVal = bRec ? bRec.value : sample.value != null ? 0 : null;
      const delta =
        hasBaseline && cVal != null && bVal != null
          ? +(cVal - bVal).toFixed(2)
          : 0;
      if (sample.isSpecial) unparsedSpecialCount++;
      rows.push({
        id: "raw_" + key,
        category: sample.category,
        label: sample.label,
        shortLabel: sample.label,
        unit: sample.unit,
        current: cVal,
        baseline: hasBaseline ? bVal : 0,
        delta,
        conditional: false,
        includedInTotals: true,
        isKeystone: false,
        isSpecial: !!sample.isSpecial,
        detail: sample.isSpecial ? "Special effect" : "",
        sources: cRec ? cRec.sources : [],
        baselineSources: bRec ? bRec.sources : [],
      });
    }

    // Companion damage applies to you (parsed boolean special effect)
    if (co.companionAppliesToYou || (bo && bo.companionAppliesToYou)) {
      unparsedSpecialCount++;
      const compLines = (cur.rawByCategory.offense || []).filter((i) =>
        i.text.toLowerCase().includes("companion damage also apply to you"),
      );
      const baseCompLines = base
        ? (base.rawByCategory.offense || []).filter((i) =>
            i.text.toLowerCase().includes("companion damage also apply to you"),
          )
        : [];
      rows.push({
        id: "spec_companionApplies",
        category: "utility",
        label: "Increases and Reductions to Companion Damage also apply to you",
        shortLabel: "Companion Dmg → You",
        unit: "",
        current: null,
        baseline: null,
        delta: 0,
        conditional: false,
        includedInTotals: true,
        isKeystone: false,
        isSpecial: true,
        detail: co.companionAppliesToYou
          ? hasBaseline && !bo?.companionAppliesToYou
            ? "Added"
            : "Active mechanic"
          : "Removed",
        sources: compLines.map((i) => ({
          source: i.source,
          label: i.label,
          nodeId: i.nodeId,
          kind: i.kind,
          asc: i.asc,
          value: null,
          text: i.text,
          conditional: false,
        })),
        baselineSources: baseCompLines.map((i) => ({
          source: i.source,
          label: i.label,
          nodeId: i.nodeId,
          kind: i.kind,
          asc: i.asc,
          value: null,
          text: i.text,
          conditional: false,
        })),
      });
    }

    // 6. Conditional modifiers (grouped cleanly under their category with Conditional badge)
    const curCond = collectRollupExtras(cur, (item) => !!item.conditional);
    const baseCond = base
      ? collectRollupExtras(base, (item) => !!item.conditional)
      : new Map();
    const allCondKeys = new Set([...curCond.keys(), ...baseCond.keys()]);
    let conditionalRowCount = 0;
    for (const key of allCondKeys) {
      const cRec = curCond.get(key);
      const bRec = baseCond.get(key);
      const sample = cRec || bRec;
      const cVal = cRec ? cRec.value : sample.value != null ? 0 : null;
      const bVal = bRec ? bRec.value : sample.value != null ? 0 : null;
      const delta =
        hasBaseline && cVal != null && bVal != null
          ? +(cVal - bVal).toFixed(2)
          : 0;
      conditionalRowCount++;
      rows.push({
        id: "cond_" + key,
        category: sample.category,
        label: sample.label,
        shortLabel: sample.label,
        unit: sample.unit,
        current: cVal,
        baseline: hasBaseline ? bVal : 0,
        delta,
        conditional: true,
        includedInTotals: includeConditional,
        isKeystone: false,
        isSpecial: false,
        detail: includeConditional
          ? "Included in sums"
          : "Excluded from sums",
        sources: cRec ? cRec.sources : [],
        baselineSources: bRec ? bRec.sources : [],
      });
    }

    // 7. Keystones & Notable Diff
    const currentKeystones = cur.notables
      .filter((n) => n.kind === "key")
      .map((n) => ({
        ...n,
        status: hasBaseline && !baseKeystoneIds.has(n.id) ? "added" : "same",
      }));
    const removedKeystones = base
      ? base.notables
          .filter((n) => n.kind === "key" && !curKeystoneIds.has(n.id))
          .map((n) => ({ ...n, status: "removed" }))
      : [];

    for (const ks of [...currentKeystones, ...removedKeystones]) {
      rows.push({
        id: "keystone_" + ks.id,
        category: "utility",
        label: ks.name,
        shortLabel: ks.name,
        unit: "",
        current: null,
        baseline: null,
        delta: 0,
        conditional: false,
        includedInTotals: true,
        isKeystone: true,
        isSpecial: true,
        status: ks.status,
        detail: ks.stats.join(" · "),
        sources:
          ks.status === "removed"
            ? []
            : [
                {
                  source: "tree",
                  label: ks.name,
                  nodeId: ks.id,
                  kind: "key",
                  asc: ks.asc,
                  value: null,
                  text: ks.stats.join(" · "),
                  conditional: false,
                },
              ],
        baselineSources:
          ks.status === "added"
            ? []
            : [
                {
                  source: "tree",
                  label: ks.name,
                  nodeId: ks.id,
                  kind: "key",
                  asc: ks.asc,
                  value: null,
                  text: ks.stats.join(" · "),
                  conditional: false,
                },
              ],
      });
    }

    const baseIds = new Set(baselineBuild?.ids || []);
    const currIds = new Set(currentBuild?.ids || []);
    const addedNotables = hasBaseline
      ? cur.notables.filter((n) => !baseIds.has(n.id))
      : [];
    const removedNotables = hasBaseline
      ? base.notables.filter((n) => !currIds.has(n.id))
      : [];

    const conditionalLineCount =
      cur.conditionalByCategory.offense.length +
      cur.conditionalByCategory.defence.length +
      cur.conditionalByCategory.utility.length;

    const dmgTypeOrder = new Map(
      [
        ["dmg_", 0],
        ["off_attackSpeed", 1],
        ["off_castSpeed", 1],
        ["off_skillSpeed", 1],
        ["off_warcrySpeed", 1],
        ["off_crit", 2],
        ["off_attackCrit", 2],
        ["off_spellCrit", 2],
        ["off_meleeCrit", 2],
        ["off_pen", 3],
        ["off_exposure", 3],
        ["extra_", 4],
        ["off_more", 5],
        ["gemlvl_", 6],
        ["flat_", 7],
      ],
    );
    const dmgGroupRank = (id) => {
      for (const [prefix, rank] of dmgTypeOrder.entries()) {
        if (id.startsWith(prefix)) return rank;
      }
      return 8;
    };
    summaryMap.damage.sort(
      (a, b) =>
        dmgGroupRank(a.id) - dmgGroupRank(b.id) ||
        Math.abs(b.value) - Math.abs(a.value),
    );

    const summary = {
      damage: {
        id: "damage",
        title: "Damage Gained",
        items: summaryMap.damage,
      },
      defence: {
        id: "defence",
        title: "Defences Gained",
        items: summaryMap.defence,
      },
      attributes: {
        id: "attributes",
        title: "Attributes & Resources",
        items: summaryMap.attributes,
      },
      utility: {
        id: "utility",
        title: "Mechanics & Utility",
        items: summaryMap.utility,
        keystones: currentKeystones,
        removedKeystones,
        conditionalCount: conditionalLineCount,
        specialCount: currentKeystones.length + unparsedSpecialCount,
      },
    };

    const buckets = computeDamageBuckets(curRot);
    const dpsDelta = baseRot ? Math.round(curRot.dpsRaw - baseRot.dpsRaw) : 0;
    const dpsDeltaPct =
      baseRot && baseRot.dpsRaw > 0
        ? +((curRot.dpsRaw / baseRot.dpsRaw - 1) * 100).toFixed(1)
        : 0;
    const attacks = curRot.breakdown.filter(row => row.eval.accuracy != null);
    const attack = attacks.slice().sort((a, b) => a.eval.hitChance - b.eval.hitChance)[0];
    const rageRamp = attacks.find(row => row.eval.rageRamp?.show)?.eval.rageRamp || { show: false };
    const offenseSummary = {
      buildContext: curRot.agg.buildContext, sustain:curRot.sustain,
      hitReceipt: attack && { name: attack.name, accuracy: attack.eval.accuracy,
        enemyLevel: attack.eval.enemyLevel, targetLabel: attack.eval.targetLabel, enemyDistance: attack.eval.enemyDistance,
        hitChance: attack.eval.hitChance, targetEvasion: attack.eval.targetEvasion },
      dps: curRot.dps,
      dpsRaw: curRot.dpsRaw,
      hitDps: curRot.hitDps,
      ailmentDps: curRot.ailmentDps || 0,
      ailments: curRot.ailments || null,
      baselineDps: baseRot ? baseRot.dps : 0,
      dpsDelta,
      dpsDeltaPct,
      label: curRot.label,
      isMultiSkill: curRot.isMultiSkill,
      skillCount: curRot.breakdown.length,
      breakdown: (curRot.breakdown || []).map((b) => ({
        name: b.name,
        weight: b.weight,
        dps: b.dpsRaw ?? b.dps,
      })),
      buckets,
      rageRamp,
      playstyle: activePlaystyle,
    };

    return {
      source,
      set: curRot.receipt?.defenceSetUsed || set,
      includeConditional,
      hasBaseline,
      points: cur.points,
      baselinePoints: base ? base.points : null,
      pointDelta: hasBaseline ? cur.points.total - base.points.total : 0,
      itemCount: cur.itemCount,
      defences: resolvedCurDef,
      baselineDefences: resolvedBaseDef,
      receipt: curRot.receipt || null,
      offenseSummary,
      summary,
      rows,
      keystones: currentKeystones,
      removedKeystones,
      addedNotables,
      removedNotables,
      conditionalLineCount,
      conditionalRowCount,
      specialCount: currentKeystones.length + unparsedSpecialCount,
      agg: cur,
      baselineAgg: base,
    };
  }

  function buildTotals(build, options = {}) {
    return compareTotals(build, null, options);
  }

  // =========================================================================
  // Fast Incremental Engine & Memoized Node Hover / Optimizer Cache (<5ms!)
  // =========================================================================
  const _nodeParseCache = new Map();
  let _fastBaselineCache = null;
  // Set optimization alternates between two strict baselines. Retain only
  // completed scores, keyed by all baseline inputs, never mutable aggregates.
  const strictScores = new Map();
  const _hoverDeltaCache = new Map();
  let _hoverCacheFp = "";

  function invalidateCache() {
    _fastBaselineCache = null;
    strictScores.clear();
    _nodeParseCache.clear();
    _hoverDeltaCache.clear();
    gearLinesBySlot.clear();
    _hoverCacheFp = "";
    _inferPlaystyleCache.clear();
    _precondSourcesCache.clear();
    _precondFastCache.clear();
  }

  function playstyleCondSig(ps, build) {
    const p = ps || defaultPlaystyle();
    const skills = (build?.skills || []).map((g) => g?.[0] || "").join(",");
    return JSON.stringify([p.target, p.states, p.mechanics, skills]);
  }

  function buildFingerprint(build, options = {}) {
    const ps = options.playstyle ? normalizePlaystyle(options.playstyle, build) : getPlaystyle(build, options);
    return JSON.stringify([
      build?.cls || "",
      build?.asc || "",
      build?.level || 0,
      build?.ids || [],
      build?.variants || null,
      build?.set1 || [],
      build?.set2 || [],
      build?.set3, build?.pobConfig, build?.source, !!options.includeSustain,
      typeof AtlasTreeRules==="undefined" ? build?.companionGear : AtlasTreeRules.companionItems(build?.companionGear),
      build?.skills || [],
      build?.skillMeta || null,
      build?.skillDetails || null,
      options.impaleExtractor ?? null,
      options.extraSupport ?? null,
      options.generatorAps ?? null,
      options.autoDeriveCombo ?? false,
      options.autoDeriveUptimes ?? false,
      build?.pinnedStates, options.pinnedStates ?? null, options.scenario,
      options.enemyMitigation, options.enemyArmour, options.enemyLevel ?? null, options.enemyDistance,
      options.enemyResist, options.enemyEvasion, options.enemyEvasionPct, options.cannotBeEvaded,
      options.overrides ?? null,
      options.includeAllSets ?? null,
      options.weaponSet || "shared",
      build?.gear || {},build?.activeSlots,
      build?.attrOverrides || null,
      build?.questMods || null, build?.notes, options.statProbe,
      // An explicit playstyle and a coincidentally identical inferred one
      // can diverge after a passive grants a skill or changes eligibility.
      build?.playstyle, options.playstyle, ps,
      options.source || "combined",
      options.set || "I",
      !!options.strictSet,
      !!options.allowLockedWeaponFallback,
      options.paintMode || options.weaponSet || "shared",
      options.gemLevel || null,
      !!options.includeConditional,
      options.skillIdx ?? null,
      options.splitOverrides || null,
      options.resistPenalty ?? null,
      options.enemyElePen ?? null,
      options.useRefGear ?? null,
      options.includeCampaignQuests ?? null,
      options.bondedActive ?? null,
      Boolean(build?.includeContextInOptimizer),
      build?.includeContextInOptimizer ? (build?.contextAssumptions || null) : null,
    ]);
  }

  function getNodeParseMap(cls, playstyle, build, includeConditional = false) {
    const choices = JSON.stringify([
      playstyle?.enemyDistance,build?.pobConfig?.enemyDistance,build?.variants, build?.ids?.includes(30115),
      build?.attrOverrides,
      Object.keys(build?.gear || {}).filter((slot) => /^Jewel /i.test(evalCanonicalGearSlot(slot))),
    ]);
    const condKey = choices + `${cls}:${includeConditional ? "1" : "0"}:${playstyleCondSig(playstyle, build)}`;
    let map = _nodeParseCache.get(condKey);
    if (!map) {
      if (_nodeParseCache.size > 8) _nodeParseCache.clear();
      map = new Map();
      _nodeParseCache.set(condKey, map);
    }
    return map;
  }

  const _FAST_ANY_ATTR_5 = {
    nodeId: -1,
    offNums: [],
    extraNums: [],
    defNums: [],
    utilNums: [["anyAttr", 5]],
    moreList: null,
    frozenPen: 0,
    extraFirePerBlock: 0,
    incDmgPerBlock: 0,
    shieldAttackInc: 0,
    hasComplex: false,
    unmodeled: [],
  };
  const _FAST_EMPTY_NODE = {
    nodeId: -1,
    offNums: [],
    extraNums: [],
    defNums: [],
    utilNums: [],
    moreList: null,
    frozenPen: 0,
    extraFirePerBlock: 0,
    incDmgPerBlock: 0,
    shieldAttackInc: 0,
    hasComplex: false,
    unmodeled: [],
  };

  // The grammar restricts the operation. Also check every bucket shape:
  // Conversions, dynamic conditions and flags require a full rebuild.
  const scalarAddition = /^(?:remnants can be collected from \d+% further away|gain \d+(?:\.\d+)?% of (?:physical|elemental|fire|cold|lightning|chaos) damage as extra (?:physical|fire|cold|lightning|chaos) damage|add \d+% of maximum energy shield to your (?:stun|ailment) threshold|damage penetrates \d+(?:\.\d+)?% (?:of enemy )?(?:fire|cold|lightning|elemental) resistances?|[+-]?\d+(?:\.\d+)?(?:% to | to )(?:[a-z ]+)|(?:[a-z ]+ )?[+-]?\d+(?:\.\d+)?% (?:increased|reduced|faster) [a-z ]+|gain deflection rating equal to \d+(?:\.\d+)?% of evasion rating|\+?\d+(?:\.\d+)?% of armour also applies to [a-z]+ damage|\d+(?:\.\d+)?% of damage taken recouped as (?:life|mana)|(?:poisons?|bleeding|ignites?) you inflict deal damage \d+(?:\.\d+)?% faster|meta skills gain \d+(?:\.\d+)?% increased energy)$/i;
  // These lines only add to scalar buckets or append a scoped modifier.
  // Dynamic users of those buckets are checked against each active set below.
  const fixedConditionAddition = /^(?:(?:attack skills deal |allies in your presence deal )?\d+% increased (?:attack )?damage (?:while (?:holding a shield|your companion is in your presence|you have an ally in your presence)|against bleeding enemies)|allies in your presence deal \d+% increased damage|\d+% increased armour, evasion and energy shield while your companion is in your presence)$/i;
  const scopedAddition = /^(?:\d+% surpassing chance for (?:mace |shapeshift )?slam skills you use yourself to cause an aftershock|\d+% increased (?:armour, evasion and energy shield from equipped shield|melee damage with hits on targets within \d+ metres|glory generation for banner skills)|banner skills have \d+% increased (?:duration|area of effect|aura magnitudes)|\d+% chance to build an additional combo on hit|you can apply \+\d+ maximum impales on targets|\d+% surpassing chance to extract an additional impale|ancestrally boosted attacks deal \d+% increased damage|\d+% increased area of effect of ancestrally boosted attacks)$/i;
  const defaultsForDelta = emptyBuckets();
  function sameDefaults(value, initial) {
    if (!initial || !value) return false;
    for (const key in value) if (value[key] !== initial[key] &&
        !(typeof value[key] === "object" && sameDefaults(value[key],initial[key]))) return false;
    return true;
  }
  function scalarBucketsOnly(buckets) {
    // These scalar mechanics have explicit apply and rollback handlers.
    // Check every other mechanical field against the empty template.
    const mech = buckets.mechanics;
    for (const key of Object.keys(mech)) {
      if (key==="shieldAttackInc" || key==="rageOnHit" || key==="rageOnHitByScope") continue;
      const initial = defaultsForDelta.mechanics[key];
      if (mech[key]!==initial && !(typeof mech[key]==="object" && sameDefaults(mech[key],initial))) return false;
    }
    for (const section of ["offense","utility","defence"]) {
      const initial = defaultsForDelta[section], next = buckets[section];
      for (const key of Object.keys(next)) {
        const value = next[key];
        if (value === initial[key] || (initial[key] === 0 && Number.isFinite(value))) continue;
        if (Array.isArray(value) && (!value.length || key === "gatedMods" || key === "irEffects" ||
            (key === "resourceMods" && value.every(m=>/^(?:cost|convertCost|leech|regen|recoup|recharge|start|kill)/.test(m.stat))))) continue;
        if (section==="offense" && (key==="extraPhysical" || key==="extraElemental" || key==="extra") &&
            Object.values(value).every(Number.isFinite)) continue;
        if (typeof value === "object" && sameDefaults(value,initial[key])) continue;
        return false;
      }
    }
    return true;
  }

  function getFastNodeDelta(nodeId, cls, playstyle, build, includeConditional = false, cachedMap = null) {
    const map = cachedMap || getNodeParseMap(cls, playstyle, build, includeConditional);
    if (map.has(nodeId)) return map.get(nodeId);

    const node = typeof N !== "undefined" && N[nodeId];
    if (!node) {
      const unknown = { ..._FAST_EMPTY_NODE, hasComplex:true };
      map.set(nodeId, unknown);
      return unknown;
    }
    const fastData = node.effects && build ? passiveForBuild(node, build) : node.v?.[cls] || node.d;
    // Socket gear and imported attribute choices depend on this build. The
    // map is partitioned by both inputs before the direct batch lookup.
    if (node.k === "socket" && Object.keys(build?.gear || {}).some((slot) => evalCanonicalGearSlot(slot) === "Jewel " + nodeId)) {
      const rec = { ..._FAST_EMPTY_NODE, hasComplex: true };
      map.set(nodeId, rec);
      return rec;
    }
    const override = build?.attrOverrides;
    const choice = override?.str?.includes(nodeId) ? "Strength" : override?.dex?.includes(nodeId)
      ? "Dexterity" : override?.int?.includes(nodeId) ? "Intelligence" : null;
    const fastLines = (fastData ? fastData[1] : node.stats || []).map((line) => {
      const text = passiveMagnitude(node,line,build?.ids?.includes(30115));
      return choice ? text.replace(/^(\+\d+ to )any attribute$/i, "$1" + choice) : text;
    });
    const overrideActive = (node.d?.[0]==="Attribute" && ["damage","defences","cost"].some(k=>override?.[k]?.includes(nodeId))) ||
      (node.k==="big" && ["Deadeye","Pathfinder","Amazon","Ritualist","Spirit Walker"].includes(node.a)) || (node.k==="big" && ["Invoker","Martial Artist","Acolyte of Chayula"].includes(node.a)) || nodeId === 30115 || node.a === "Smith of Kitava" && node.k === "big" || node.a === "Master at Arms" || node.choiceParent || node.effects || build?.variants?.[nodeId];
    if (!overrideActive && !choice && fastLines.length === 1 && fastLines[0] === "+5 to any Attribute") {
      map.set(nodeId, _FAST_ANY_ATTR_5);
      return _FAST_ANY_ATTR_5;
    }

    // Many small passives repeat verbatim. Share only immutable scalar
    // plans with no source identity, predicates or receipt attached.
    const key = !overrideActive && node.k==="small" && !node.a && fastLines.length===1 ? fastLines[0] : null;
    if (key && map.scalars?.has(key)) {
      const rec = {...map.scalars.get(key),nodeId};
      map.set(nodeId,rec);
      return rec;
    }
    const buckets = emptyBuckets();
    const unmodeled = [];
    let hasComplex = !!overrideActive || (!fastLines.length && node.k !== "socket");
    let modeled = false, conditional = false;
    const consumables={};

    if (node) {
      const data = fastData;
      const name = data ? data[0] : node.name;
      for (const text of fastLines) {
        const entry = { text, source: "tree", label: name, nodeId, kind: node.k, asc: !!node.a };
        // Keep mixed passives additive for score-only previews when no flask
        // or charm is enabled. The other lines must still be evaluated.
        if (/flask|charm/i.test(text) && AtlasBuildContext.consumableMod(text.toLowerCase(),consumables)) continue;
        const cond = isConditional(text);
        if (cond) conditional = true;
        if (/while you have (?:arcane surge|a totem)/i.test(text)) hasComplex=true;
        let cat = null;
        let condMatched = false;
        if (!cond) {
          cat = parseModifier(entry, buckets, false, 1);
        } else if (includeConditional) {
          cat = parseModifier(entry, buckets, true, 1);
          condMatched = !!cat;
        } else if (playstyle) {
          const res = parseConditionalModifier(entry, buckets, playstyle, build);
          if (res) {
            cat = res.cat;
            condMatched = res.matched;
          }
        }
        if (cat || /ancestrally boosted/i.test(text)) modeled = true;
        // Inert text still appears in warnings. Grants and direct context
        // readers must rebuild even if the numeric parser wrote nothing.
        // Fixed playstyle predicates have already been evaluated above.
        // Dynamic or structural predicates still require context resolution.
        if (!rageHitLine.test(text) && !/^\+\d+ to maximum rage(?: while shapeshifted)?$/i.test(text) &&
            !fixedConditionAddition.test(text) && !scopedAddition.test(text) && (/grants? skill:|ancestrally boosted|ignited ground|\b(?:banner|valour|rage|companion|allies)\b/i.test(text) ||
            (cat && !scalarAddition.test(text) && !loopData?.ir.resourceModifier(text.toLowerCase())))) hasComplex = true;
        if (!cat && !condMatched) {
          const isSmallAttr = node.k === "small" && /^choose|^attribute/i.test(text);
          if (!isSmallAttr && (cond || unsupportedLucky(text) || node.k === "key" || node.k === "big" || !/^[+-]?\d/.test(text))) {
            unmodeled.push({ nodeId, label: name, kind: node.k, text });
          }
        }
      }
    }

    // Extract only non-zero numeric keys for O(k) fast addition/subtraction!
    const offNums = [];
    for (const k in buckets.offense) {
      const v = buckets.offense[k];
      if (typeof v === "number" && v !== 0) offNums.push([k, v]);
    }
    const extraNums = [];
    for (const sub of ["extra", "extraAttack", "extraPhysical", "extraElemental", "extraSpell", "flatDamage", "flatAttackMin", "flatAttackMax", "flatSpellMin", "flatSpellMax", "gemLevels"]) {
      for (const k in buckets.offense[sub]) {
        const v = buckets.offense[sub][k];
        if (typeof v === "number" && v !== 0) extraNums.push([sub, k, v]);
      }
    }
    const defNums = [];
    for (const k in buckets.defence) {
      const v = buckets.defence[k];
      if (typeof v === "number" && v !== 0) defNums.push([k, v]);
    }
    const utilNums = [];
    for (const k in buckets.utility) {
      const v = buckets.utility[k];
      // Multipliers cannot be undone by the additive utility delta path.
      if (k === "metaEnergyMoreMult" || k === "accuracyMore") {
        if (v !== 1) hasComplex = true;
        continue;
      }
      if (typeof v === "number" && v !== 0) utilNums.push([k, v]);
    }
    const moreList = buckets.offense.more.length ? buckets.offense.more.slice() : null;
    const gatedList = buckets.offense.gatedMods.length ? buckets.offense.gatedMods.slice() : null;
    const frozenPen = buckets.mechanics.frozenColdResPenalty || 0;
    const extraFirePerBlock = buckets.mechanics.extraFirePerBlock || 0;
    const incDmgPerBlock = buckets.mechanics.incDmgPerBlock || 0;
    const shieldAttackInc = buckets.mechanics.shieldAttackInc || 0;
    const rageGains = buckets.mechanics.rageOnHit ?
      Object.entries(buckets.mechanics.rageOnHitByScope).filter(([,gain])=>gain) : null;

    // These mechanics have receipts but no offensive or defensive score.
    // Preserve the full path for details, sustain, and conditional previews.
    const scoreInert = !overrideActive && node.k==="small" && fastLines.length>0 &&
      fastLines.every(line=>/^(?:minions have \+\d+% to all elemental resistances|gain \d+ rage when hit by an enemy|inherent (?:rage loss starts \d+ seconds? later|loss of rage is \d+% slower)|enemies blinded by you have \d+% reduced critical hit chance|remnants can be collected from \d+% further away|add \d+% of maximum energy shield to your (?:stun|ailment) threshold)$/i.test(line));
    const killOnly = buckets.utility.resourceMods.length && buckets.utility.resourceMods.every(m=>/^kill/.test(m.stat));
    const rec = {
      nodeId,
      offNums,
      extraNums,
      defNums,
      utilNums,
      irEffects:buckets.offense.irEffects.length ? buckets.offense.irEffects : null,
      resources: buckets.utility.resourceMods.length ? buckets.utility.resourceMods : null,
      moreList,
      gatedList,
      frozenPen,
      extraFirePerBlock,
      incDmgPerBlock,
      shieldAttackInc, rageGains,
      modeled, conditional,
      requiresTotem: !overrideActive && fastLines.length>0 && fastLines.every(line=>/ while you have a totem$/i.test(line)),
      hasComplex: hasComplex || (node.k==="big" && ["Infernalist","Blood Mage","Lich","Stormweaver","Chronomancer","Disciple of Varashta","Shaman","Oracle"].includes(node.a)) || !scalarBucketsOnly(buckets) || [33979,39935,61942,55208,25520,45202,59387,63451,52006,5663,21537,65204].includes(+nodeId) ||
        utilNums.some(([key])=>["grenadeCdr","offeringEffect","extraTotems","ballistaLimit","meleeTotems"].includes(key)),
      killOnly,scoreInert,
      pureDefence: !rageGains && !shieldAttackInc && !buckets.offense.irEffects.length && !buckets.utility.resourceMods.length && !offNums.length && !extraNums.length && !moreList && !gatedList && !utilNums.length &&
        !defNums.some(([key]) => /life|mana|spirit|block|armour|evasion|esFlat|totalEs|focusEs/i.test(key)),
      unmodeled,
    };
    if (consumables.consumableMods) {
      if (!consumables.consumableMods.slots && !rec.hasComplex) rec.inactiveDelta=modeled ? {...rec} : _FAST_EMPTY_NODE;
      // Charge gain and recovery are sustain-only. Duration can also
      // change the score if previewing an aged flask or charm.
      rec.recoveryOnly=Object.keys(consumables.consumableMods).every(k=>/^(?:life|mana|flask)(?:Gain|Recovery|Duration)$/.test(k));
      rec.hasComplex=true;
      rec.modeled=true;
    }
    if (key && !rec.hasComplex && !conditional && !rec.irEffects && !rec.resources && !moreList && !gatedList && !unmodeled.length)
      (map.scalars ||= new Map()).set(key,rec);
    map.set(nodeId, rec);
    return rec;
  }

  function cloneAggFast(agg) {
    return {
      source: agg.source,
      set: agg.set,
      includeConditional: agg.includeConditional,
      playstyle: agg.playstyle,
      buildContext: agg.buildContext,
      itemCount: agg.itemCount,
      offense: {
        ...agg.offense,
        more: agg.offense.more.slice(),
        irEffects: agg.offense.irEffects.slice(),
        gatedMods: (agg.offense.gatedMods || []).slice(),
        conversions: agg.offense.conversions.slice(),
        extra: { ...agg.offense.extra },
        extraAttack: { ...agg.offense.extraAttack },
        extraPhysical: { ...agg.offense.extraPhysical },
        extraElemental: { ...agg.offense.extraElemental },
        extraSpell: { ...agg.offense.extraSpell },
        flatDamage: { ...agg.offense.flatDamage },
        flatAttackMin: { ...agg.offense.flatAttackMin },
        flatAttackMax: { ...agg.offense.flatAttackMax },
        flatSpellMin: { ...agg.offense.flatSpellMin },
        flatSpellMax: { ...agg.offense.flatSpellMax },
        gemLevels: { ...agg.offense.gemLevels },
      },
      defence: { ...agg.defence },
      utility: { ...agg.utility, resourceMods: agg.utility.resourceMods.slice() },
      mechanics: { ...(agg.mechanics || {}),
        ...(agg.mechanics?.consumableMods ? {consumableMods:{...agg.mechanics.consumableMods}} : {}),
        ...(agg.mechanics?.rageOnHitByScope ? { rageOnHitByScope:{ ...agg.mechanics.rageOnHitByScope } } : {}) },
      unmodeled: agg.unmodeled || [],
      points: { ...agg.points },
    };
  }

  function rollupAggTotalsFast(agg) {
    rollupAggTotals(agg, false);
  }

  // A new cap or speed can change already allocated per-Rage bonuses.
  function offensiveOrDefensiveDelta(rec) {
    return rec.hasComplex || rec.offNums.length || rec.extraNums.length || rec.defNums.length ||
      rec.utilNums.length || rec.irEffects || rec.moreList || rec.gatedList;
  }

  function needsContextRebuild(agg, rec) {
    if (!agg) return false;
    if (rec.resources?.some(m=>m.resource==="life" && /^reserve/.test(m.stat))) return true;
    // Spirit can switch an aura and all its conditional modifiers on or off.
    if (agg.buildContext?.requiresSpirit &&
        (rec.resources || rec.utilNums.some(([key])=>key==="spiritFlat" || key==="spiritPct") ||
         agg.utility.resourceMods.some(m=>m.stat==="perLife" && m.resource==="spirit"))) return true;
    if (agg.buildContext?.banner?.name && rec.utilNums.some(([key])=>key.startsWith("banner"))) return true;
    const flames = agg.buildContext?.monk?.flames;
    if (flames && (flames.purple || flames.lifeLeechPct || flames.manaLeechPct) &&
        rec.utilNums.some(([key])=>key==="remnantEffect")) return true;
    if (agg.buildContext?.parry?.baseSeconds != null && rec.offNums.some(([k])=>k==="parryDuration" || k==="parryFlat")) return true;
    if (rec.rageGains && (agg.mechanics.hasRagePayoff || agg.mechanics.restraint)) return true;
    // Restraint needs the Rage ramp only if a generator can change it.
    if (!agg.mechanics.hasRagePayoff && !agg.mechanics.restraintRamp &&
        !(agg.mechanics.restraint && agg.mechanics.rageOnIgnite)) return false;
    return (rec.gatedList || rec.irEffects ||
      (agg.mechanics.manaToRage && rec.utilNums.some(([k])=>k==="manaRegenRate")) ||
      rec.utilNums.some(([k]) => /rage|cooldown|accuracy|dex|anyAttr|allAttr|attrPct/i.test(k)) ||
      rec.offNums.some(([k]) => /speed|crit|ignite/i.test(k)) ||
      (agg.mechanics.rageOnIgnite && (rec.shieldAttackInc || rec.offNums.length || rec.extraNums.length || rec.moreList)));
  }

  function applyNodeDeltasToAgg(baseAgg, addIds, removeIds, cls, playstyle, build, includeConditional = false) {
    if (baseAgg.source === "gear") return baseAgg;
    const map = getNodeParseMap(cls, playstyle, build, includeConditional);
    const delta = id => getFastNodeDelta(id, cls, playstyle, build, includeConditional, map);
    const addRecs = (addIds || []).map(delta);
    const remRecs = (removeIds || []).map(delta);
    if (
      addRecs.some((r) => r.hasComplex || needsContextRebuild(baseAgg, r)) ||
      remRecs.some((r) => r.hasComplex || r.irEffects || r.resources || r.moreList || r.gatedList || needsContextRebuild(baseAgg, r))
    ) {
      return null; // Caller falls back to exact full aggregate for complex keystones/conversions/removed-more
    }
    return applyParsedDeltas(baseAgg,addRecs,remRecs);
  }

  function adjustRageGains(mech,gains,sign) {
    for (const [scope,gain] of gains) {
      mech.rageOnHit += sign*gain;
      mech.rageOnHitByScope[scope] += sign*gain;
    }
  }

  function applyParsedDeltas(baseAgg,addRecs,remRecs) {
    const next = cloneAggFast(baseAgg);
    const applyRec = (rec, sign) => {
      for (const [k, v] of rec.offNums) next.offense[k] += sign * v;
      for (const [sub, k, v] of rec.extraNums) next.offense[sub][k] += sign * v;
      for (const [k, v] of rec.defNums) next.defence[k] += sign * v;
      for (const [k, v] of rec.utilNums) next.utility[k] += sign * v;
      if (rec.irEffects) next.offense.irEffects.push(...rec.irEffects);
      if (rec.resources) next.utility.resourceMods.push(...rec.resources);
      if (sign > 0 && rec.moreList) {
        for (const m of rec.moreList) next.offense.more.push(m);
      }
      if (sign > 0 && rec.gatedList) {
        for (const g of rec.gatedList) next.offense.gatedMods.push(g);
      }
      if (rec.frozenPen) next.mechanics.frozenColdResPenalty = (next.mechanics.frozenColdResPenalty || 0) + sign * rec.frozenPen;
      if (rec.extraFirePerBlock) next.mechanics.extraFirePerBlock = (next.mechanics.extraFirePerBlock || 0) + sign * rec.extraFirePerBlock;
      if (rec.incDmgPerBlock) next.mechanics.incDmgPerBlock = (next.mechanics.incDmgPerBlock || 0) + sign * rec.incDmgPerBlock;
      if (rec.rageGains) adjustRageGains(next.mechanics,rec.rageGains,sign);
      if (rec.shieldAttackInc) next.mechanics.shieldAttackInc = (next.mechanics.shieldAttackInc || 0) + sign * rec.shieldAttackInc;
    };
    for (const r of addRecs) applyRec(r, 1);
    for (const r of remRecs) applyRec(r, -1);
    rollupAggTotalsFast(next);
    return next;
  }

  function buildSetFastContext(
    build,
    setCode,
    playstyle,
    baseEvalOpts,
    sharedFast,
    existingAgg = null,
    existingDef = null,
    allowFallback = false,
  ) {
    const setOpts = {
      ...baseEvalOpts,
      set: setCode,
      allowLockedWeaponFallback: !!allowFallback,
    };
    const agg = existingAgg || aggregate(build, setOpts);
    const _equippedArmour =
      setOpts.source === "tree"
        ? null
        : getEquippedArmourDefences(
            build,
            setCode,
            { agg, allowLockedWeaponFallback:!!allowFallback },
          );
    const _equippedWeapon = getEquippedWeapon(
      build,
      setCode,
      allowFallback ? { allowLockedWeaponFallback: true } : undefined,
    );
    const _magmaBarrierBlockInc =
      sharedFast.magmaIdx >= 0 && _equippedArmour?.hasShield ? sharedFast.magmaBlockVal : 0;
    const _precondSources = detectBuildPreconditionSources(build, {
      ...setOpts,
      agg,
      playstyle,
      _equippedWeapon,
    });
    const evalOpts = {
      ...setOpts,
      _equippedArmour,
      _equippedWeapon,
      _magmaBarrierBlockInc,
      _rageCache: new Map(),
      _rageProfiles: new Map(),
      _buffEffects: sharedFast._buffEffects,
      _stUp: sharedFast._stUp,
      _precondSources,
      _hasGear: sharedFast._hasGear,
    };
    const defences = existingDef || evaluateDefences(build, agg, playstyle, evalOpts);
    return {
      set: setCode,
      agg,
      defences,
      evalOpts,
      _equippedArmour,
      _equippedWeapon,
    };
  }

  function getFastBaseline(build, options = {}) {
    const fp = buildFingerprint(build, options);
    if (_fastBaselineCache && _fastBaselineCache.fp === fp) {
      return _fastBaselineCache;
    }
    let playstyle = getPlaystyle(build, options);
    if (options.autoDeriveUptimes) playstyle = applyAutoDerivedPlaystyle(build, playstyle, options);
    playstyle = {...playstyle,enemyDistance:attackTarget(build,playstyle,options).distance};
    const parserCache = { shared:new Set(build.ids), parsed:new Map(), profiles:new Map() };
    const evalOpts = {
      _capturePrefix:parserCache,
      // Seed the same immutable link layouts the additive path compares
      // by identity, so a defence-only path does not reprice offense.
      _resourceCache:{},
      enemyMitigation:options.enemyMitigation, enemyArmour:options.enemyArmour,
      statProbe:options.statProbe,
      source: options.source || "combined",
      set: options.set || "I",
      strictSet: !!options.strictSet,
      allowLockedWeaponFallback: !!options.allowLockedWeaponFallback,
      weaponSet: options.weaponSet || null,
      paintMode: options.paintMode || null,
      includeAllSets: options.includeAllSets,
      enemyLevel: options.enemyLevel,
      enemyDistance: options.enemyDistance, enemyResist:options.enemyResist,
      enemyEvasion: options.enemyEvasion,
      enemyEvasionPct: options.enemyEvasionPct,
      cannotBeEvaded: options.cannotBeEvaded,
      extraSupport: options.extraSupport,
      generatorAps: options.generatorAps,
      autoDeriveCombo: options.autoDeriveCombo,
      pinnedStates: options.pinnedStates, scenario: options.scenario,
      includeConditional: !!options.includeConditional,
      gemLevel: options.gemLevel || null,
      playstyle,
      usePlaystyle: true,
      splitOverrides: options.splitOverrides || null,
      ...(options.overrides ? { overrides: options.overrides } : {}),
      ...(options.resistPenalty != null ? { resistPenalty: options.resistPenalty } : {}),
      ...(options.enemyElePen != null ? { enemyElePen: options.enemyElePen } : {}),
      ...(options.useRefGear != null ? { useRefGear: options.useRefGear } : {}),
      ...(options.includeCampaignQuests != null
        ? { includeCampaignQuests: options.includeCampaignQuests }
        : {}),
      ...(options.bondedActive != null ? { bondedActive: options.bondedActive } : {}),
      ...(options.impaleExtractor != null ? { impaleExtractor: options.impaleExtractor } : {}),
    };

    const magmaIdx = (build?.skills || []).findIndex(
      (g) => String(g?.[0] || "").toLowerCase() === "magma barrier",
    );
    const magmaBlockVal =
      magmaIdx >= 0
        ? 12 + (Number(build?.skillDetails?.[magmaIdx]?.gems?.[0]?.level) || defaultGemLevel(build))
        : 0;
    const _buffEffects =
      playstyle && playstyle.buffUptimes && Object.keys(playstyle.buffUptimes).length
        ? computeActiveBuffEffects(build, playstyle, evalOpts)
        : null;
    const _stUp = {
      enemyBlinded: stateUptime(playstyle?.states?.enemyBlinded),
      enemyDazed: stateUptime(playstyle?.states?.enemyDazed),
      enemyExposed: stateUptime(playstyle?.states?.enemyExposed),
      enemyCursed: stateUptime(playstyle?.states?.enemyCursed),
      enemyShocked: stateUptime(playstyle?.states?.enemyShocked),
      enemyArmourBroken: stateUptime(playstyle?.states?.enemyArmourBroken),
      enemyElectrocuted: stateUptime(playstyle?.states?.enemyElectrocuted),
      enemyMarked: stateUptime(playstyle?.states?.enemyMarked),
      enemyPinned: stateUptime(playstyle?.states?.enemyPinned),
      enemyIgnited: stateUptime(playstyle?.states?.enemyIgnited),
      enemyBleeding: stateUptime(playstyle?.states?.enemyBleeding),
      enemyPoisoned: stateUptime(playstyle?.states?.enemyPoisoned),
      enemyMoving: stateUptime(playstyle?.states?.enemyMoving),
    };
    const sharedFast = {
      magmaIdx,
      magmaBlockVal,
      _buffEffects,
      _stUp,
      _hasGear: Object.keys(build?.gear || {}).length > 0,
    };

    const skills = Array.isArray(build?.skills) && build.skills.length ? build.skills : [["Generic Attack"]];
    const validRot = (playstyle.rotation || []).filter(
      (r) => r && r.weight > 0 && r.skillIdx >= 0 && r.skillIdx < skills.length,
    );
    const rot = validRot.length ? validRot : [{ skillIdx: 0, weight: 100 }];
    const requestedPaint = options.paintMode || options.weaponSet || null;
    const { useDualEval, set1UtilFlags: set1UtilityFlags, set2UtilFlags: set2UtilityFlags } =
      rotationSetPolicy(build, playstyle, rot, evalOpts);

    let rotation;
    let setCtxI = null;
    let setCtxII = null;
    let primarySet = evalOpts.set === "II" ? "II" : "I";

    if (useDualEval) {
      rotation = evaluateRotation(build, {
        ...evalOpts,
        _buffEffects,
        _stUp,
        _hasGear: sharedFast._hasGear,
      });
      setCtxI = buildSetFastContext(
        build,
        "I",
        playstyle,
        evalOpts,
        sharedFast,
        rotation.set1?.rawAgg || null,
        rotation.set1?.defences || null,
        false,
      );
      setCtxII = buildSetFastContext(
        build,
        "II",
        playstyle,
        evalOpts,
        sharedFast,
        rotation.set2?.rawAgg || null,
        rotation.set2?.defences || null,
        true,
      );
      primarySet = rotation.primarySet || (evalOpts.set === "II" ? "II" : "I");
    } else {
      const singleCtx = buildSetFastContext(
        build,
        primarySet,
        playstyle,
        evalOpts,
        sharedFast,
        null,
        null,
        !!evalOpts.allowLockedWeaponFallback,
      );
      if (primarySet === "II") setCtxII = singleCtx;
      else setCtxI = singleCtx;
      rotation = evaluateRotation(build, {
        ...singleCtx.evalOpts,
        agg: singleCtx.agg,
        defences: singleCtx.defences,
      });
    }

    const primaryCtx = primarySet === "II" && setCtxII ? setCtxII : setCtxI || setCtxII;
    const dualWeaponSets = Boolean(setCtxI && setCtxII);
    const sets = { I: setCtxI, II: setCtxII };

    // Pre-derive skill profiles & gem scaling with per-set weapon metadata so incremental evals match baseline with 0% drift
    const profiles = rotation.breakdown.map((b) => {
      const pSet = dualWeaponSets ? (b.weaponSet === "set2" ? "II" : "I") : primarySet;
      const pCtx = pSet === "II" && setCtxII ? setCtxII : setCtxI || primaryCtx;
      const isCrossbowWeaponI = weaponApplies(b.eval.profile, setCtxI?._equippedWeapon, "crossbow");
      const isCrossbowWeaponII = weaponApplies(b.eval.profile, setCtxII?._equippedWeapon, "crossbow");
      const skName = build?.skills?.[b.skillIdx]?.[0] || b.eval.profile.name;
      const overrides = evalOpts.splitOverrides?.[skName] || evalOpts.overrides || null;
      const profileFor = (ctx) => !ctx || ctx === pCtx ? b.eval.profile
        : deriveSkillProfile(skills[b.skillIdx], build, ctx.agg, overrides);
      return {
        skillIdx: b.skillIdx,
        set: pSet,
        assignedWeaponSet: b.assignedWeaponSet || b.weaponSet || "both",
        weight: b.weight,
        weightExact: b.weightExact ?? b.weight,
        overrides,
        profileI: profileFor(setCtxI),
        profileII: profileFor(setCtxII),
        profile: b.eval.profile,
        baseGemLevel: b.eval.gemLevel,
        effectiveGemLevel: b.eval.effectiveGemLevel,
        gemScaling: b.eval.gemScaling,
        isCrossbowWeapon: pSet === "II" ? isCrossbowWeaponII : isCrossbowWeaponI,
        isCrossbowWeaponI,
        isCrossbowWeaponII,
      };
    });

    const hasBothSetSkills =
      dualWeaponSets && profiles.some((p) => p.assignedWeaponSet === "both");
    const usesSet1 = Boolean(
      setCtxI &&
        (primarySet === "I" ||
          hasBothSetSkills ||
          profiles.some((p) => p.set === "I") ||
          requestedPaint === "set1" ||
          (dualWeaponSets && set1UtilityFlags.any)),
    );
    const usesSet2 = Boolean(
      setCtxII &&
        (primarySet === "II" ||
          hasBothSetSkills ||
          profiles.some((p) => p.set === "II") ||
          requestedPaint === "set2" ||
          (dualWeaponSets && set2UtilityFlags.any && usesSet1)),
    );

    const nodeParseMap = getNodeParseMap(
      build.cls,
      playstyle,
      build,
      evalOpts.includeConditional,
    );
    let scores = {};
    if (options.strictSet) {
      if (strictScores.size >= 4 && !strictScores.has(fp)) strictScores.clear();
      if (!strictScores.has(fp)) strictScores.set(fp, {});
      scores = strictScores.get(fp);
    }
    _fastBaselineCache = {
      candidateCaches:scores, includeSustain:!!options.includeSustain,
      socketCache: evalOpts._resourceCache,
      fp,
      build,
      playstyle,
      evalOpts: primaryCtx.evalOpts,
      candidateOptions: options,
      parserCache,
      agg: primaryCtx.agg,
      defences: primaryCtx.defences,
      sets,
      primarySet,
      dualWeaponSets,
      usesSet1,
      usesSet2,
      hasBothSetSkills,
      set2UtilityFlags: dualWeaponSets && set2UtilityFlags.any ? set2UtilityFlags : null,
      set1UtilityFlags: dualWeaponSets && set1UtilityFlags.any ? set1UtilityFlags : null,
      rotation,
      profiles,
      nodeParseMap,
    };
    return _fastBaselineCache;
  }

  function evaluateAggWithBaseline(baseline, aggOrMap, fastMode = false, includeMaxHit = false) {
    const {
      build,
      playstyle,
      profiles,
      sets,
      primarySet,
      dualWeaponSets,
      set2UtilityFlags,
      set1UtilityFlags,
    } = baseline;
    const ctxAdj = baseline._contextSkillAdjust || null;
    const isSetMap =
      aggOrMap &&
      typeof aggOrMap === "object" &&
      !aggOrMap.offense &&
      (Object.hasOwn(aggOrMap, "I") || Object.hasOwn(aggOrMap, "II"));

    const setCtxI = sets?.I || null;
    const setCtxII = sets?.II || null;
    let aggI = isSetMap
      ? aggOrMap.I !== undefined
        ? aggOrMap.I
        : setCtxI?.agg || null
      : primarySet === "I"
        ? aggOrMap
        : setCtxI?.agg || null;
    let aggII = isSetMap
      ? aggOrMap.II !== undefined
        ? aggOrMap.II
        : setCtxII?.agg || null
      : primarySet === "II"
        ? aggOrMap
        : setCtxII?.agg || null;

    const rawI = aggI;
    if (dualWeaponSets && set2UtilityFlags?.any && aggI && aggII) {
      const nextOff = { ...aggI.offense };
      if (applyCrossSetUtilitySnapshotToOffense(nextOff, aggII.offense, set2UtilityFlags)) {
        aggI = { ...aggI, offense: nextOff };
      }
    }
    if (dualWeaponSets && set1UtilityFlags?.any && aggI && aggII) {
      const nextOff = { ...aggII.offense };
      if (applyCrossSetUtilitySnapshotToOffense(nextOff, rawI.offense, set1UtilityFlags)) {
        aggII = { ...aggII, offense: nextOff };
      }
    }

    const withLoops = baseline.rotation.triggerLoops?.length > 0;
    const price = (!fastMode && !baseline.swapScore) || baseline.includeSustain;
    // Batch evaluation can share the manual hit with a matching trigger source.
    const computeDefForSet = (ctx, agg) => {
      if (!ctx || !agg) return null;
      // A refund can remove the last cross-set magnitude bonus. The raw
      // aggregate is then unchanged but its cached debuffs still include it.
      if (agg === ctx.agg && baseline.build === build && !(dualWeaponSets &&
          (set1UtilityFlags?.hasCurse || set2UtilityFlags?.hasCurse ||
           set1UtilityFlags?.hasMark || set2UtilityFlags?.hasMark))) return ctx.defences;
      const dOpts = fastMode ? { ...ctx.evalOpts, _fast: true, _fastMaxHit: includeMaxHit, _scoreOnly:!price, _resourceCache:(baseline.socketCache ||= {}) } : ctx.evalOpts;
      return evaluateDefences(build, agg, playstyle, dOpts);
    };

    const defI = setCtxI && aggI ? computeDefForSet(setCtxI, aggI) : null;
    const defII = setCtxII && aggII ? computeDefForSet(setCtxII, aggII) : null;
    const primaryDef = primarySet === "II" ? defII || defI : defI || defII;

    const skOptsI =
      setCtxI && aggI
        ? {
            ...setCtxI.evalOpts,
            agg: aggI,
            defences: defI,
            playstyle,
            ...(fastMode ? { _fast: true } : {}),
          }
        : null;
    const skOptsII =
      setCtxII && aggII
        ? {
            ...setCtxII.evalOpts,
            agg: aggII,
            defences: defII,
            playstyle,
            ...(fastMode ? { _fast: true } : {}),
          }
        : null;

    const weightSum = profiles.reduce((a, p) => a + (p.weightExact ?? p.weight), 0) || 100;
    let totalDps = 0;
    const evalEntries = withLoops || price ? [] : null;
    for (let pi = 0; pi < profiles.length; pi++) {
      const p = profiles[pi];
      const runWithOpts = (baseOpts, isXbow) => {
        const group = build.skills?.[p.skillIdx] || ["Generic Attack"];
        const profile = baseline.rebuildProfiles
          ? deriveSkillProfile(group, build, baseOpts.agg, p.overrides)
          : baseOpts.set === "II" ? p.profileII : p.profileI;
        // These options are local to one set in this evaluation. Reuse
        // them across the synchronous skill loop instead of spreading a
        // large object for every skill and every heatmap candidate.
        baseOpts._priceMana=withLoops || price;
        baseOpts._collectTriggerEvents=fastMode && withLoops;
        baseOpts._swapScore=baseline.swapScore;
        baseOpts.skillIdx=p.skillIdx;
        baseOpts.overrides=p.overrides || null;
        baseOpts._baseGemLevel=p.baseGemLevel;
        baseOpts._isCrossbowWeapon=isXbow;
        baseOpts._selfRotWeight=p.weight;
        return evaluateSkill(build,profile,baseOpts);
      };
      let ev;
      if (p.assignedWeaponSet === "both" && dualWeaponSets && skOptsI && skOptsII) {
        const ev1 = runWithOpts(skOptsI, p.isCrossbowWeaponI);
        const ev2 = runWithOpts(skOptsII, p.isCrossbowWeaponII);
        ev = ev2.dpsRaw > ev1.dpsRaw + 0.01 ? ev2 : ev1;
        if (evalEntries) ev._usedSet = ev === ev2 ? "set2" : "set1";
      } else if (p.set === "II" && skOptsII) {
        ev = runWithOpts(skOptsII, p.isCrossbowWeaponII);
      } else if (skOptsI) {
        ev = runWithOpts(skOptsI, p.isCrossbowWeaponI);
      } else {
        ev = runWithOpts(skOptsII, p.isCrossbowWeaponII);
      }
      if (evalEntries) evalEntries.push({ skillIdx: p.skillIdx, name: ev.profile.name, weaponSet: ev._usedSet || (p.set === "II" ? "set2" : "set1"), weight: p.weight, weightExact: p.weightExact ?? p.weight, eval: ev });
      // Full rotation rounds each manual skill before adding trigger damage.
      let skDps = withLoops && fastMode ? +ev.dpsRaw.toFixed(2) : ev.dpsRaw;
      if (ctxAdj && ctxAdj.skills && ctxAdj.skills[pi]) {
        const adj = ctxAdj.skills[pi];
        const ail = ev.ailmentDpsRaw ?? (ev.ailmentDps?.total || 0);
        const nonAil = Math.max(0, ev.dpsRaw - ail);
        skDps = nonAil * adj.hitMult + ail * adj.ailmentMult;
      }
      totalDps += skDps * ((p.weightExact ?? p.weight) / weightSum);
    }
    const candidate = { breakdown:evalEntries, playstyle, defences:primaryDef, primarySet,
      agg:primarySet === "II" ? aggII : aggI,
      set1:{ agg:aggI, defences:defI }, set2:{ agg:aggII, defences:defII } };
    if (withLoops) {
      const loops = calculateTriggerLoops(build, candidate, (primarySet === "II" ? setCtxII : setCtxI).evalOpts, fastMode ? (baseline.loopCache ||= {}) : {});
      candidate.triggerLoops = loops;
      totalDps += loops.reduce((sum, loop) => sum + loopContribution(loop), 0);
    }
    if (ctxAdj && ctxAdj.flatTotal) {
      totalDps = Math.max(0, totalDps + ctxAdj.flatTotal);
    }
    return {
      dpsRaw: ctxAdj && fastMode ? totalDps : +totalDps.toFixed(2),
      dps: totalDps >= 100 ? Math.round(totalDps) : +totalDps.toFixed(1),
      breakdown: evalEntries,
      triggerLoops:candidate.triggerLoops,
      sustain:price ? loopData?.playability.auditMana(build,candidate,{ BE:BuildEval,gemCurves:loopData.gemCurves }).sustain : undefined,
      ailments: !fastMode && evalEntries ? aggregateRotationAilments(evalEntries) : null,
      defences: primaryDef,
      set1Defences: defI,
      set2Defences: defII,
    };
  }

  function applyNodeDeltasToBaseline(
    baseline,
    addIds = [],
    remIds = [],
    wsMode = "shared",
    fastMode = false,
    includeMaxHit = false,
  ) {
    const { build, playstyle, sets, evalOpts } = baseline;
    const applyToI = Boolean(sets?.I && wsMode !== "set2");
    const applyToII = Boolean(sets?.II && wsMode !== "set1");
    let nextAggI = sets?.I?.agg || null;
    let nextAggII = sets?.II?.agg || null;
    const changesHands = [32349,55208,61942].some(id=>addIds.includes(id) || remIds.includes(id));
    let needsFallback = changesHands || baseline.exactRebuild || needsFullRotation(baseline) || new Set(addIds).size !== addIds.length;

    // Promoting an existing set passive changes only the opposite set.
    // A multiple-choice option also replaces its allocated sibling.
    if (wsMode === "shared" && addIds.length) {
      for (const id of addIds) {
        const parent = N[id]?.choiceParent;
        if (!parent) continue;
        const old = build.ids.find((i) => i !== id && N[i]?.choiceParent === parent);
        if (old && !remIds.includes(old)) remIds = remIds.concat(old);
      }
    }
    const allocated = build[wsMode === "shared" ? "ids" : wsMode] || [];
    if (addIds.some(id => allocated.includes(id) || (wsMode !== "shared" && build.ids?.includes(id)) || N[id]?.choiceParent ||
      (wsMode === "shared" && (build.set1?.includes(id) || build.set2?.includes(id)))) ||
      remIds.some(id => !allocated.includes(id))) needsFallback = true;
    const newFor = (ids) => wsMode === "shared" && ids?.length
      ? addIds.filter((id) => !ids.includes(id)) : addIds;
    if (applyToI && !needsFallback) {
      const fastI = applyNodeDeltasToAgg(
        sets.I.agg,
        newFor(build.set1),
        remIds,
        build.cls,
        sets.I.agg.playstyle || playstyle,
        build,
        !!evalOpts?.includeConditional,
      );
      if (fastI) nextAggI = fastI;
      else needsFallback = true;
    }
    if (applyToII && !needsFallback) {
      const fastII = applyNodeDeltasToAgg(
        sets.II.agg,
        newFor(build.set2),
        remIds,
        build.cls,
        sets.II.agg.playstyle || playstyle,
        build,
        !!evalOpts?.includeConditional,
      );
      if (fastII) nextAggII = fastII;
      else needsFallback = true;
    }

    if (!needsFallback) {
      return evaluateAggWithBaseline(baseline, { I: nextAggI, II: nextAggII }, fastMode, includeMaxHit);
    }

    const remSet = new Set(remIds || []);
    const targetKey = wsMode === "set1" ? "set1" : wsMode === "set2" ? "set2" : "ids";
    const baseArr = Array.isArray(build[targetKey]) ? build[targetKey] : [];
    const nextArr = (remSet.size ? baseArr.filter((id) => !remSet.has(id)) : baseArr.slice()).concat(
      addIds || [],
    );
    const nextBuild = { ...build, [targetKey]: nextArr };
    if (wsMode === "shared") {
      for (const key of ["set1", "set2"]) {
        nextBuild[key] = (build[key] || []).filter((id) => !addIds.includes(id));
      }
    }
    // Rebuild context, preconditions, buffs and Rage. Single-set candidates
    // share parsed item headers only while hand eligibility is unchanged.
    // A shared keystone still previews the painted weapon set. Dropping
    // the paint here can switch a locked Set II preview to single-set DPS.
    const previewMode = baseline.previewMode || (wsMode === "shared" &&
      (baseline.candidateOptions.paintMode || baseline.candidateOptions.weaponSet)) || wsMode;
    const rot = evaluateRotation(nextBuild, { ...baseline.candidateOptions,
      ...(!changesHands && !baseline.dualWeaponSets && wsMode === "shared" ? {
        _equippedArmour:evalOpts._equippedArmour, _equippedWeapon:evalOpts._equippedWeapon,
      } : {}),
      ...(baseline.screenOnly ? { _screening:true, _ehpOnly:!includeMaxHit, _skipAilmentDetails:true } : {}),
      ...(baseline.swapScore ? { _swapScore:true, _skipAilmentDetails:true, _screening:true } : {}),
      paintMode:previewMode, weaponSet:previewMode, _candidate:baseline.parserCache, _resourceCache:baseline.socketCache });
    const adj = baseline._contextSkillAdjust;
    if (adj) {
      let total = (adj.flatTotal || 0) + (rot.triggeredSpellDps || 0) + (rot.triggeredAilmentDps || 0) + (rot.boostedAttackDps || 0);
      for (const [i, row] of rot.breakdown.entries()) {
        const mult = adj.skills?.[i];
        const ail = row.eval.ailmentDpsRaw ?? row.eval.ailmentDps?.total ?? 0;
        const dps = mult ? Math.max(0,row.eval.dpsRaw - ail) * mult.hitMult + ail * mult.ailmentMult : row.eval.dpsRaw;
        total += dps * (row.weightExact ?? row.weight) / 100;
      }
      rot.dpsRaw = Math.max(0,total);
    }
    return { ...rot, set1Defences:rot.set1?.defences, set2Defences:rot.set2?.defences };
  }

  function needsFullRotation(baseline) {
    const opts = baseline.candidateOptions;
    return baseline.includeSustain || !!baseline.rotation.receipt?.impale ||
      opts.autoDeriveUptimes || opts.autoDeriveCombo || opts.overrides || opts.splitOverrides;
  }

  // Attribute the same weighted rows used to price the rotation. Keep group
  // identity across swaps, duplicate skill names and changes of dominant set.
  function passiveAttribution(before, after, nodeId, build, mode = "shared") {
    const changes = new Map(), blockers = [];
    const lines = N[nodeId] ? passiveForBuild(N[nodeId], build)?.[1] || [] : [];
    for (const [rotation, sign] of [[before,-1],[after,1]]) {
      for (const row of rotation.breakdown || []) {
        const ev = row.eval, weight = row.weightExact ?? row.weight;
        const set = row.weaponSet === "set3" ? "III" : row.weaponSet === "set2" ? "II" : "I";
        if (!weight || !ev) continue;
        const id = row.skillIdx;
        const result = changes.get(id) || { skillIdx:id, name:row.name, dps:0, bleed:0, ignite:0, poison:0 };
        result.weight = weight;
        result.set = set;
        result.dps += sign * ev.dpsRaw * weight / 100;
        for (const type of ["bleed","ignite","poison"])
          result[type] += sign * (ev.damagingAilments?.[type] ?? ev.ailments?.[type]?.dps ?? 0) * weight / 100;
        changes.set(id,result);
        if (sign > 0 || (mode !== "shared" && mode !== row.weaponSet)) continue;
        // Forbids belong to the evaluated link/set. Match the destination
        // of a gain, never the type it was gained from.
        for (const rule of ev.forbids || []) {
          if (!lines.some(line => {
            if (rule.stage === "crit") return /critical (?:hit|damage)/i.test(line);
            if (rule.stage === "rageEffect") return /(?:gain|regenerate|maximum|effects? of).*\brage\b/i.test(line);
            if (rule.stage !== "damage") return false;
            const target = line.split(/as extra |converted to /i).at(-1);
            return rule.only === "physical" ? /\b(?:elemental|fire|cold|lightning|chaos) damage|ignite/i.test(target)
              : /\b(?:physical|cold|lightning|chaos) damage|bleed|poison|impale/i.test(target);
          })) continue;
          blockers.push({source:rule.source,scope:rule.scope,skillIdx:id,name:row.name,set});
        }
      }
      for (const loop of rotation.triggerLoops || []) {
        const key = "trigger:"+loop.id;
        const item = changes.get(key) || {name:loop.triggeredSkill || loop.triggerName, set:loop.weaponSet, trigger:true, dps:0};
        item.dps += sign * loopContribution(loop);
        changes.set(key,item);
      }
    }
    const attribution = [...changes.values()].filter(r=>Math.abs(r.dps)>=.005)
      .sort((a,b)=>Math.abs(b.dps)-Math.abs(a.dps)).map(r=>{
        for (const key of ["dps","bleed","ignite","poison"]) if (key in r)
          r[key] = key === "dps" && Math.abs(r[key]) < .5 ? +r[key].toPrecision(2) : Math.round(r[key]);
        return r;
      });
    return {attribution,blockers};
  }

  function candidateDetails(rotation, defences) {
    return {
      components:rotation.breakdown.map(({skillIdx,eval:ev}) => ({
        skillIdx, hit:ev.hitDpsRaw, ailments:ev.damagingAilments, impale:ev.impaleDpsRaw,
        reasons:ev.effectDecisions?.map(d => [d.effect.line,d.status,d.reason.code]),
      })),
      triggers:rotation.triggerLoops?.map(l => [l.triggeredSpellDps,l.triggeredAilmentDps,l.boostedAttackDps]) || [],
      context:rotation.agg?.buildContext?.receipts,
      maxHit:defences.maxHit,
      reservation: { life:defences.budget?.reservedLife, mana:defences.budget?.reservedMana, spirit:defences.budget?.reservedSpirit },
    };
  }

  function applyRecsInPlaceFast(scratch, recs) {
    let touchedOff = false;
    let touchedDef = false;
    let touchedUtil = false;
    let touchedAccOrRage = false;
    for (let i = 0; i < recs.length; i++) {
      const rec = recs[i];
      if (rec.offNums.length) {
        touchedOff = true;
        for (let j = 0; j < rec.offNums.length; j++) {
          const ok = rec.offNums[j][0];
          scratch.offense[ok] += rec.offNums[j][1];
          if (ok === "incBlindEffect" || ok === "curseEffect" || ok === "markEffect" || ok === "companionLife") touchedDef = true;
        }
      }
      if (rec.extraNums.length) {
        touchedOff = true;
        for (let j = 0; j < rec.extraNums.length; j++) {
          scratch.offense[rec.extraNums[j][0]][rec.extraNums[j][1]] += rec.extraNums[j][2];
        }
      }
      if (rec.defNums.length) {
        touchedDef = true;
        for (let j = 0; j < rec.defNums.length; j++) {
          scratch.defence[rec.defNums[j][0]] += rec.defNums[j][1];
        }
      }
      if (rec.irEffects) {
        touchedOff = true;
        scratch.offense.irEffects.push(...rec.irEffects);
      }
      if (rec.resources) {
        touchedDef = touchedUtil = true;
        if (scratch.offense.lifeCostAsPhys) touchedOff = true;
        scratch.utility.resourceMods.push(...rec.resources);
      }
      if (rec.utilNums.length) {
        touchedUtil = true;
        for (let j = 0; j < rec.utilNums.length; j++) {
          const uk = rec.utilNums[j][0];
          scratch.utility[uk] += rec.utilNums[j][1];
          if (uk === "curseLimit" || uk === "markLimit") touchedDef = touchedOff = true;
          if ((uk === "manaRegenRate" && scratch.mechanics.manaToRage) ||
              uk === "projSpeed" || uk.startsWith("accuracy") || uk === "maxRage" || uk === "cooldownRecovery" ||
              uk === "maxPowerCharges" || uk === "maxFrenzyCharges" || uk === "maxEnduranceCharges") {
            touchedAccOrRage = true;
          }
        }
      }
      if (rec.moreList) {
        touchedOff = true;
        for (let j = 0; j < rec.moreList.length; j++) scratch.offense.more.push(rec.moreList[j]);
      }
      if (rec.gatedList) {
        touchedOff = true;
        for (let j = 0; j < rec.gatedList.length; j++) scratch.offense.gatedMods.push(rec.gatedList[j]);
      }
      if (rec.frozenPen) {
        touchedOff = true;
        scratch.mechanics.frozenColdResPenalty = (scratch.mechanics.frozenColdResPenalty || 0) + rec.frozenPen;
      }
      if (rec.extraFirePerBlock) {
        touchedOff = true;
        scratch.mechanics.extraFirePerBlock = (scratch.mechanics.extraFirePerBlock || 0) + rec.extraFirePerBlock;
      }
      if (rec.incDmgPerBlock) {
        touchedOff = true;
        scratch.mechanics.incDmgPerBlock = (scratch.mechanics.incDmgPerBlock || 0) + rec.incDmgPerBlock;
      }
      if (rec.rageGains) {
        touchedOff = true;
        adjustRageGains(scratch.mechanics,rec.rageGains,1);
      }
      if (rec.shieldAttackInc) {
        touchedOff = true;
        scratch.mechanics.shieldAttackInc = (scratch.mechanics.shieldAttackInc || 0) + rec.shieldAttackInc;
      }
    }
    return { touchedOff, touchedDef, touchedUtil, touchedAccOrRage };
  }

  function revertRecsInPlaceFast(scratch, recs, baseMoreLen, baseGatedLen) {
    for (let i = 0; i < recs.length; i++) {
      const rec = recs[i];
      for (let j = 0; j < rec.offNums.length; j++) scratch.offense[rec.offNums[j][0]] -= rec.offNums[j][1];
      for (let j = 0; j < rec.extraNums.length; j++) {
        scratch.offense[rec.extraNums[j][0]][rec.extraNums[j][1]] -= rec.extraNums[j][2];
      }
      for (let j = 0; j < rec.defNums.length; j++) scratch.defence[rec.defNums[j][0]] -= rec.defNums[j][1];
      if (rec.irEffects) scratch.offense.irEffects.length -= rec.irEffects.length;
      if (rec.resources) scratch.utility.resourceMods.length -= rec.resources.length;
      for (let j = 0; j < rec.utilNums.length; j++) scratch.utility[rec.utilNums[j][0]] -= rec.utilNums[j][1];
      if (rec.frozenPen) scratch.mechanics.frozenColdResPenalty -= rec.frozenPen;
      if (rec.extraFirePerBlock) scratch.mechanics.extraFirePerBlock -= rec.extraFirePerBlock;
      if (rec.incDmgPerBlock) scratch.mechanics.incDmgPerBlock -= rec.incDmgPerBlock;
      if (rec.rageGains) adjustRageGains(scratch.mechanics,rec.rageGains,-1);
      if (rec.shieldAttackInc) scratch.mechanics.shieldAttackInc -= rec.shieldAttackInc;
    }
    if (scratch.offense.more.length !== baseMoreLen) {
      scratch.offense.more.length = baseMoreLen;
    }
    if (scratch.offense.gatedMods.length !== baseGatedLen) {
      scratch.offense.gatedMods.length = baseGatedLen;
    }
  }

  function additivePlanKey(rec) {
    return JSON.stringify([rec.offNums,rec.extraNums,rec.defNums,rec.utilNums,rec.gatedList,
      rec.irEffects,rec.resources,rec.shieldAttackInc,rec.rageGains,rec.moreList,rec.frozenPen,rec.extraFirePerBlock,rec.incDmgPerBlock]);
  }

  function defenceChangesOffence(next, base) {
    // Score-only previews omit the budget when reservations cannot affect DPS.
    return next.debuffs?.surge!==base.debuffs?.surge || next.witch?.unholy!==base.witch?.unholy || next.witch?.pactFire!==base.witch?.pactFire ||
      next.witch?.sacrifice!==base.witch?.sacrifice || next.debuffs?.curseLimit!==base.debuffs?.curseLimit ||
      next.debuffs?.markLimit!==base.debuffs?.markLimit ||
      next.totalStr!==base.totalStr || next.totalInt!==base.totalInt || next.totalLife!==base.totalLife ||
      next.totalMana!==base.totalMana || next.totalEs!==base.totalEs ||
      next.totalArmour!==base.totalArmour || next.totalEvasion!==base.totalEvasion ||
      next.totalDex !== base.totalDex || next.shieldArmour !== base.shieldArmour ||
      next.blockPct !== base.blockPct || (next.budget != null &&
        (next.budget.breakdown?.some(r=>r.perUnit && r.count!==base.budget?.breakdown?.find(x=>x.idx===r.idx)?.count) ||
         next.budget.bondTotems !== base.budget?.bondTotems ||
         next.budget.overBudget !== base.budget?.overBudget));
  }

  /**
   * Batch evaluator for BFS node power maps. Complex candidates require full rebuilds.
   * The scalar fast path applies and reverts path deltas on reusable per-set aggregates.
   */
  function evaluateNodePathsBatch(baseline, pathEntries, batchOpts = {}) {
    // Heatmaps consume scores only. A caller requesting receipts reuses the
    // exact candidate breakdown, including swaps and triggered groups.
    if (batchOpts.includeAttribution && !batchOpts.includeDetails)
      batchOpts = {...batchOpts,includeDetails:true};
    const {
      build,
      playstyle,
      evalOpts,
      nodeParseMap,
      sets,
      primarySet,
      dualWeaponSets,
      usesSet1,
      usesSet2,
      set2UtilityFlags,
      set1UtilityFlags,
    } = baseline;
    const ctxAdj = baseline._contextSkillAdjust || null;
    const rawPaint = batchOpts?.paintMode || batchOpts?.weaponSet || evalOpts.paintMode || evalOpts.weaponSet || "shared";
    const wsMode = rawPaint === "set1" || rawPaint === "set2" ? rawPaint : "shared";
    // A painted batch may mix local nodes and global keystones. Partition
    // once and merge in caller order without changing the preview pool.
    if (wsMode !== "shared" && pathEntries.some(([id])=>N[id]?.k==="key")) {
      const global=[], local=[];
      for (const entry of pathEntries) (N[entry[0]]?.k==="key" ? global : local).push(entry);
      const shared=evaluateNodePathsBatch(baseline,global,{...batchOpts,paintMode:"shared",weaponSet:"shared",previewMode:wsMode});
      if (!local.length) return shared;
      const painted=evaluateNodePathsBatch(baseline,local,batchOpts);
      let i=0,j=0;
      return pathEntries.map(([id])=>N[id]?.k==="key" ? shared[i++] : painted[j++]);
    }
    if (wsMode !== "shared" && !dualWeaponSets && !evalOpts.strictSet) {
      const split = getFastBaseline(build, { ...baseline.candidateOptions, paintMode:wsMode, weaponSet:wsMode });
      return evaluateNodePathsBatch(ctxAdj ? { ...split, _contextSkillAdjust:ctxAdj } : split, pathEntries, batchOpts);
    }
    const setCtxI = sets?.I || null;
    const setCtxII = sets?.II || null;
    // A single baseline can score both weapon sets. Paint changes the
    // recovery pool, while each skill still pays on its assigned set.
    const preview = batchOpts.previewMode || wsMode;
    const sustainSet = preview === "set2" && setCtxII ? "II" :
      preview === "set1" && setCtxI ? "I" : primarySet;
    const activeSet1 = Boolean((usesSet1 || wsMode === "set1") && setCtxI);
    const activeSet2 = Boolean((usesSet2 || wsMode === "set2") && setCtxII);
    const applyToI = activeSet1 && wsMode !== "set2";
    const applyToII = activeSet2 && wsMode !== "set1";

    const baseDps = ctxAdj ? ctxAdj.baseCombinedDps : baseline.rotation.dpsRaw;
    const refBaseDef = sets?.[sustainSet]?.defences || baseline.defences;
    let baseSustain = sustainSet === primarySet ? baseline.rotation.sustain : null;
    function withBaseResources(row) {
      if (batchOpts.includeSustain && loopData) {
        if (!row.sustain) {
          const selected = sets[sustainSet];
          baseSustain ||= loopData.playability.auditMana(build, {
            ...baseline.rotation, primarySet:sustainSet, agg:selected.agg, defences:refBaseDef,
          }, { BE:BuildEval, gemCurves:loopData.gemCurves }).sustain;
          row.sustain = baseSustain;
        }
        row.reservedSpirit ??= refBaseDef.budget?.reservedSpirit;
        row.totalSpirit ??= refBaseDef.totalSpirit;
      }
      return row;
    }
    const baseEhp = refBaseDef.ehp;
    const wantMaxHit = Boolean(batchOpts && batchOpts.includeMaxHit);
    const baseMaxHitMin = wantMaxHit ? (refBaseDef.maxHit?.min ?? 0) : 0;

    const scratchI = activeSet1 ? cloneAggFast(setCtxI.agg) : null;
    const scratchII = activeSet2 ? cloneAggFast(setCtxII.agg) : null;
    const baseMoreLenI = scratchI ? scratchI.offense.more.length : 0;
    const baseGatedLenI = scratchI ? scratchI.offense.gatedMods.length : 0;
    const baseMoreLenII = scratchII ? scratchII.offense.more.length : 0;
    const baseGatedLenII = scratchII ? scratchII.offense.gatedMods.length : 0;

    const allocated = new Set(build[wsMode === "shared" ? "ids" : wsMode] || []);
    const unallocated = id=>!allocated.has(id) && (wsMode==="shared" || !build.ids?.includes(id));
    const out = new Array(pathEntries.length);
    if (evalOpts.source === "gear" || (!applyToI && !applyToII)) {
      for (let idx = 0; idx < pathEntries.length; idx++) {
        const [nid, pathIds] = pathEntries[idx];
        out[idx] = withBaseResources({ id: nid, cost: pathIds.filter(unallocated).length, dpsDeltaPct: 0, ehpDeltaPct: 0, maxHitDelta: 0,
          ...(batchOpts.includeDetails ? {attribution:[],blockers:[]} : {}) });
      }
      return out;
    }

    const defOptsFastI = setCtxI
      ? wantMaxHit
        ? { ...setCtxI.evalOpts, _fast: true, _fastMaxHit: true }
        : { ...setCtxI.evalOpts, _fast: true }
      : null;
    const defOptsFastII = setCtxII
      ? wantMaxHit
        ? { ...setCtxII.evalOpts, _fast: true, _fastMaxHit: true }
        : { ...setCtxII.evalOpts, _fast: true }
      : null;
    for (const opts of [defOptsFastI,defOptsFastII]) if (opts) {
      opts._resourceCache = baseline.socketCache ||= {};
      opts._scoreOnly = !batchOpts.includeSustain;
    }
    const skOptsFastI = setCtxI
      ? { ...setCtxI.evalOpts, agg: scratchI || setCtxI.agg, defences: setCtxI.defences, playstyle, _fast: true }
      : null;
    const skOptsFastII = setCtxII
      ? { ...setCtxII.evalOpts, agg: scratchII || setCtxII.agg, defences: setCtxII.defences, playstyle, _fast: true }
      : null;

    const anyAttrOnlyCache = new Map();

    const profiles = baseline.profiles;
    const price = !!(batchOpts.includeSustain || batchOpts.includeDetails);
    const triggers = baseline.rotation.triggerLoops?.length > 0;
    const exact = needsFullRotation(baseline) || price;
    const pricedBaseline = { ...baseline, previewMode:preview, primarySet:sustainSet, includeSustain:price, exactRebuild:true,
      screenOnly:!price, swapScore:!price && !triggers && !dualWeaponSets && !ctxAdj && !baseline.candidateOptions.autoDeriveUptimes };
    const cacheKey = [wsMode, sustainSet, !!ctxAdj, !!batchOpts.includeSustain, !!batchOpts.includeDetails].join(":");
    const complexCache = (baseline.candidateCaches ||= {})[cacheKey] ||= new Map();
    const scoreCache = (baseline.scoreCaches ||= {})[cacheKey + ":" + wantMaxHit] ||= new Map();
    // Intern the immutable additive plan once per baseline. Paths often
    // share long prefixes and allocating their full JSON dominates cold maps.
    const plans = baseline.scorePlans ||= new Map();
    const planIds = baseline.scorePlanIds ||= new WeakMap();
    const planId = rec => {
      let id = planIds.get(rec);
      if (id === undefined) {
        const key = additivePlanKey(rec);
        if (!plans.has(key)) plans.set(key,plans.size);
        id=plans.get(key);
        planIds.set(rec,id);
      }
      return id;
    };
    // Score-only equivalence for ordinary small nodes with identical
    // lines. Never collapse allocation identity for receipts, swaps,
    // variants, mastery choices or nodes already in another pool.
    const scoreId = id => {
      const n=N[id];
      return n?.k==="small" && !n.a && !n.effects && !n.choiceParent && n.d?.[1] && !n.v?.[build.cls] &&
        !build.set1?.includes(id) && !build.set2?.includes(id) && !build.set3?.includes(id) &&
        !/any attribute/i.test(n.d[1].join()) ? n.d[1] : id;
    };
    const sc=evalOpts.scenario||{}, cfg=build.pobConfig||{};
    const haveTotem=(sc.activeTotems ?? cfg.conditionHaveTotem ??
      baseline.rotation.breakdown.some(row=>row.eval.totem?.active>0))>0;
    // A requested item can cross its charge or duration threshold on this path.
    const inactiveConsumables = !Object.values(build.activeSlots||{}).some(Boolean) &&
      !Object.values(sc.activeSlots||{}).some(Boolean);
    const inactiveMarginal = id => {
      // A single passive cannot turn these explicit events or items on.
      // Multi-node paths may unlock another source and always rebuild.
      switch(id) {
        // Standalone, score-only additions. Keep full rebuilds for paths,
        // receipts and trigger loops where a resource change can matter.
        // Event receipts alone do not change a one-node DPS or EHP score.
        case 8272: case 17646: case 37078: case 10371: case 32560:
        case 29307: case 10414: case 25344: case 40007: case 63282: return true;
        case 3704: case 46535: return !(sc.missingConcentrationPct > 0);
        case 6935: return !setCtxI?.agg.mechanics.sorceryWard && !setCtxII?.agg.mechanics.sorceryWard;
        case 4086: return !sc.activeEmbankments?.length;
        case 53108: case 30803: case 42845: case 61973: return true;
        case 60377: case 1226: return !(sc.shadeLife>0);
        case 52001: return !sc.detonatedSkills?.length;
        case 43555: case 56451: return !baseline.rotation.breakdown.some(row=>
          loopData?.getGemCurve(row.eval.profile?.name)?.skillTypes?.includes("Hazard"));
        case 13317: case 49902: return !setCtxI?.defences.totalWard && !setCtxII?.defences.totalWard;
        case 30998: return !sc.ambushingSkills?.length;
        case 16249: return !baseline.rotation.breakdown.some(row=>row.eval.minion);
        case 2516: return !sc.spendPowerCharge || !(sc.powerCharges>=1);
        case 2995: return !sc.consumedPowerChargeRecently;
        case 58932: return !(sc.eldritchEmpowermentSacrifice ?? cfg.eldritchEmpowermentSacrifice);
        case 2877: return !setCtxI?.agg.mechanics.conduit && !setCtxII?.agg.mechanics.conduit;
        case 61267: return !(sc.inDemonForm ?? cfg.inDemonForm);
        case 10694: return ![setCtxI,setCtxII].some(ctx=>ctx?.agg.buildContext?.skills.includes("Summon Infernal Hound"));
        case 27667: return true; // Target reservation and reduced regen are receipts only.
        case 30: return !(sc.tailwind ?? cfg.multiplierTailwind);
        case 55796: return !(sc.openWeakness ?? cfg.conditionEnemyHasOpenWeakness);
        case 35187: return !(sc.openWeaknessInPresence ?? cfg.conditionOpenWeaknessEnemyPresence);
        case 24226: return !(sc.criticalWeakness || sc.markConsumed || cfg.conditionEnemyCriticalWeakness);
        case 34785: return !Object.keys(build.gear||{}).some(k=>evalCanonicalGearSlot(k)==="Ring III");
        case 47312: case 41619: case 18280: return !build.activeSlots && !sc.activeSlots;
        case 12183: case 36676: case 12033: case 24868: case 61991: return true;
        default: return false;
      }
    };
    const splitContext = dualWeaponSets && Object.keys(AtlasBuildContext.defaults).some(
      key => setCtxI?.agg.playstyle?.states[key] !== setCtxII?.agg.playstyle?.states[key]);

    for (let idx = 0; idx < pathEntries.length; idx++) {
      const [nid, requested, cuts=[]] = pathEntries[idx];
      // Add paths are idempotent. Only explicit cuts can refund nodes.
      const pathIds = requested.filter(unallocated);
      const adds = pathIds;
      let hasComplex = exact || cuts.length > 0 || new Set(pathIds).size !== pathIds.length;
      let onlyAnyAttr = true;
      let anyAttrSum = 0;
      const recs = new Array(pathIds.length);
      for (let i = 0; i < pathIds.length; i++) {
        const pid = pathIds[i];
        let rec =
          nodeParseMap.get(pid) ||
          getFastNodeDelta(
            pid,
            build.cls,
            playstyle,
            build,
            evalOpts.includeConditional,
            nodeParseMap,
          );
        if (!price && !exact && !evalOpts.includeConditional && (inactiveConsumables || (rec.recoveryOnly && !triggers && !sc.secondsSinceUse)) && rec.inactiveDelta)
          rec=rec.inactiveDelta;
        if (!price && !exact && !evalOpts.includeConditional &&
            (rec.scoreInert || (rec.requiresTotem && !haveTotem) || (!triggers && !cuts.length && pathIds.length===1 && inactiveMarginal(pid)) || (rec.killOnly && playstyle.target==="boss" && !offensiveOrDefensiveDelta(rec)))) {
          recs[i] = _FAST_EMPTY_NODE;
          continue;
        }
        recs[i] = rec;
        if ((splitContext && rec.conditional) || rec.hasComplex || needsContextRebuild(setCtxI?.agg, rec) || needsContextRebuild(setCtxII?.agg, rec) ||
            (wsMode === "shared" &&
            (N[pid]?.choiceParent || build.set1?.includes(pid) || build.set2?.includes(pid)))) {
          hasComplex = true;
        }
        if (onlyAnyAttr) {
          if (rec === _FAST_ANY_ATTR_5) {
            anyAttrSum += 5;
          } else if (rec !== _FAST_EMPTY_NODE) {
            onlyAnyAttr = false;
          }
        }
      }

      // Equivalent additive paths (including empty, fixed-condition nodes)
      // share scores. Structural edits retain their allocation identity.
      let scoreKey = "";
      if (!hasComplex) {
        scoreKey = "/";
        for (const rec of recs) if (rec.modeled || rec === _FAST_ANY_ATTR_5) scoreKey += planId(rec)+"/";
      }
      if (batchOpts.stats) {
        const kind = hasComplex ? "exact" : "additive";
        batchOpts.stats[kind] = (batchOpts.stats[kind] || 0) + 1;
      }
      if (scoreKey && scoreCache.has(scoreKey)) {
        out[idx] = {...scoreCache.get(scoreKey),id:nid,cost:pathIds.length};
        continue;
      }
      // Trigger rates and Mana duty cycle depend on more than the
      // manual skill. Reprice them from the changed buckets without
      // reparsing the entire tree, items and playstyle.
      if (!hasComplex && triggers && recs.some(rec=>!rec.pureDefence)) {
        const aggI = applyToI ? applyParsedDeltas(setCtxI.agg,recs,[]) : setCtxI?.agg;
        const aggII = applyToII ? applyParsedDeltas(setCtxII.agg,recs,[]) : setCtxII?.agg;
        const result = evaluateAggWithBaseline(baseline,{I:aggI,II:aggII},true,wantMaxHit);
        const d = sustainSet === "II" ? result.set2Defences : result.set1Defences;
        out[idx] = {id:nid,cost:pathIds.length,
          dpsDeltaPct:baseDps ? +((result.dpsRaw/baseDps-1)*100).toFixed(2) : 0,
          ehpDeltaPct:baseEhp ? +((d.ehp/baseEhp-1)*100).toFixed(2) : 0,
          maxHitDelta:wantMaxHit ? subMaxHit(d.maxHit?.min ?? 0,baseMaxHitMin) : 0};
        scoreCache.set(scoreKey,out[idx]);
        continue;
      }
      if (onlyAnyAttr && !hasComplex && !batchOpts.includeSustain) {
        if (anyAttrSum === 0) {
          out[idx] = { id: nid, cost: pathIds.length, dpsDeltaPct: 0, ehpDeltaPct: 0, maxHitDelta: 0 };
          continue;
        }
        const cached = anyAttrOnlyCache.get(anyAttrSum);
        if (cached) {
          out[idx] = {
            id: nid,
            cost: pathIds.length,
            dpsDeltaPct: cached.dpsDeltaPct,
            ehpDeltaPct: cached.ehpDeltaPct,
            maxHitDelta: cached.maxHitDelta,
          };
          continue;
        }
      }

      if (hasComplex) {
        const cKey = !price && !cuts.length && !exact
          ? Number(wantMaxHit)+":"+JSON.stringify(adds.map(scoreId))
          : (batchOpts.includeDetails ? nid + ":" : "") + Number(wantMaxHit) + ":" + adds.join(",") + "/" + cuts.join(",");
        let cHit = complexCache.get(cKey);
        if (!cHit) {
          const res = applyNodeDeltasToBaseline(pricedBaseline, adds, cuts, wsMode, false, wantMaxHit);
          const cDef =
            preview === "set1"
              ? res.set1Defences || res.defences
              : preview === "set2"
                ? res.set2Defences || res.defences
                : res.defences;
          cHit = {
            dpsDeltaPct: baseDps > 0 ? Math.round((res.dpsRaw / baseDps - 1) * 10000) / 100 : 0,
            ehpDeltaPct: baseEhp > 0 ? Math.round((cDef.ehp / baseEhp - 1) * 10000) / 100 : 0,
            sustain:res.sustain, totalSpirit:cDef.totalSpirit, reservedSpirit:cDef.budget?.reservedSpirit,
            ...(batchOpts.includeDetails ? { details:candidateDetails(res,cDef),
              ...passiveAttribution(baseline.rotation,res,nid,build,wsMode) } : {}),
            maxHitDelta: wantMaxHit ? subMaxHit(cDef.maxHit?.min ?? 0, baseMaxHitMin) : 0,
          };
          complexCache.set(cKey, cHit);
        }
        if (batchOpts.stats && !cHit.dpsDeltaPct && !cHit.ehpDeltaPct && !cHit.maxHitDelta)
          batchOpts.stats.zeroExact = (batchOpts.stats.zeroExact || 0) + 1;
        out[idx] = {
          id: nid,
          cost: pathIds.length,
          ...cHit,
        };
        continue;
      }

      // Apply deltas in-place to whichever set(s) are affected
      let touchedOff = false;
      let touchedDef = false;
      let touchedUtil = false;
      let touchedAccOrRage = false;
      if (applyToI) {
        const fl = applyRecsInPlaceFast(scratchI, recs);
        touchedOff = fl.touchedOff;
        touchedDef = fl.touchedDef;
        touchedUtil = fl.touchedUtil;
        touchedAccOrRage = fl.touchedAccOrRage;
      }
      if (applyToII) {
        const fl = applyRecsInPlaceFast(scratchII, recs);
        if (fl.touchedOff) touchedOff = true;
        if (fl.touchedDef) touchedDef = true;
        if (fl.touchedUtil) touchedUtil = true;
        if (fl.touchedAccOrRage) touchedAccOrRage = true;
      }

      if (!touchedOff && !touchedDef && !touchedUtil) {
        out[idx] = { id: nid, cost: pathIds.length, dpsDeltaPct: 0, ehpDeltaPct: 0, maxHitDelta: 0 };
        continue;
      }

      if (applyToI) rollupAggTotalsFast(scratchI);
      if (applyToII) rollupAggTotalsFast(scratchII);

      const snapFields = (o) => [
        o.curseEffect,
        o.markEffect,
        o.exposureEffect,
        o.exposureExtra,
        o.empoweredAttackDmg,
        o.empoweredExtraFire,
        o.empoweredExtraCold,
        o.empoweredExtraLightning,
        o.empoweredExtraPhysical,
        o.incBrokenArmourEffect,
        o.armourBreak,
      ];
      const restoreFields = (o, snap) => {
        o.curseEffect = snap[0];
        o.markEffect = snap[1];
        o.exposureEffect = snap[2];
        o.exposureExtra = snap[3];
        o.empoweredAttackDmg = snap[4];
        o.empoweredExtraFire = snap[5];
        o.empoweredExtraCold = snap[6];
        o.empoweredExtraLightning = snap[7];
        o.empoweredExtraPhysical = snap[8];
        o.incBrokenArmourEffect = snap[9];
        o.armourBreak = snap[10];
      };
      let savedSnapI = null;
      let savedSnapII = null;
      const rawOffI = set1UtilityFlags?.any && set2UtilityFlags?.any && scratchI ? { ...scratchI.offense } : scratchI?.offense;
      if (set2UtilityFlags?.any && scratchI && scratchII) {
        savedSnapI = snapFields(scratchI.offense);
        if (applyCrossSetUtilitySnapshotToOffense(scratchI.offense, scratchII.offense, set2UtilityFlags)) {
          touchedOff = true;
        }
      }
      if (set1UtilityFlags?.any && scratchI && scratchII) {
        savedSnapII = snapFields(scratchII.offense);
        if (applyCrossSetUtilitySnapshotToOffense(scratchII.offense, rawOffI, set1UtilityFlags)) {
          touchedOff = true;
        }
      }

      const needDef = touchedDef || touchedUtil;
      const defI =
        applyToI && needDef
          ? evaluateDefences(build, scratchI, playstyle, defOptsFastI)
          : setCtxI?.defences || null;
      const defII =
        applyToII && needDef
          ? evaluateDefences(build, scratchII, playstyle, defOptsFastII)
          : setCtxII?.defences || null;
      const primaryDef = sustainSet === "II" ? defII || defI : defI || defII;

      // A capacity crossing changes both damage and companion effects.
      // Rebase on the original context for every row, including refunds.
      const linksI = applyToI && defI.links !== setCtxI.defences.links;
      const linksII = applyToII && defII.links !== setCtxII.defences.links;
      if (applyToI) scratchI.buildContext = linksI ? AtlasBuildContext.withLinks(setCtxI.agg.buildContext,defI.links) : setCtxI.agg.buildContext;
      if (applyToII) scratchII.buildContext = linksII ? AtlasBuildContext.withLinks(setCtxII.agg.buildContext,defII.links) : setCtxII.agg.buildContext;
      const defChangedOff = linksI || linksII || needDef &&
        ((applyToI && defenceChangesOffence(defI,setCtxI.defences)) ||
         (applyToII && defenceChangesOffence(defII,setCtxII.defences)));

      const needOff = touchedOff || touchedAccOrRage || defChangedOff;
      let nextDps = baseDps;
      if (needOff) {
        let total = 0;
        if (skOptsFastI) skOptsFastI.defences = defI;
        if (skOptsFastII) skOptsFastII.defences = defII;
        for (let pi = 0; pi < profiles.length; pi++) {
          const p = profiles[pi];
          const w = p.weightExact ?? p.weight;
          const prepOpts = (optsObj, isXbow) => {
            optsObj.skillIdx = p.skillIdx;
            optsObj.overrides = p.overrides || null;
            optsObj._baseGemLevel = p.baseGemLevel;
            optsObj._isCrossbowWeapon = isXbow;
            optsObj._selfRotWeight = p.weight;
            return optsObj;
          };
          let ev;
          if (p.assignedWeaponSet === "both" && dualWeaponSets && skOptsFastI && skOptsFastII) {
            const ev1 = evaluateSkill(build, p.profileI, prepOpts(skOptsFastI, p.isCrossbowWeaponI));
            const ev2 = evaluateSkill(build, p.profileII, prepOpts(skOptsFastII, p.isCrossbowWeaponII));
            ev = ev2.dpsRaw > ev1.dpsRaw + 0.01 ? ev2 : ev1;

          } else if (p.set === "II" && skOptsFastII) {
            ev = evaluateSkill(build, p.profileII, prepOpts(skOptsFastII, p.isCrossbowWeaponII));
          } else if (skOptsFastI) {
            ev = evaluateSkill(build, p.profileI, prepOpts(skOptsFastI, p.isCrossbowWeaponI));
          } else {
            ev = evaluateSkill(build, p.profileII, prepOpts(skOptsFastII, p.isCrossbowWeaponII));
          }
          let skDps = ctxAdj ? ev.dpsRaw : +ev.dpsRaw.toFixed(2);
          if (ctxAdj && ctxAdj.skills && ctxAdj.skills[pi]) {
            const adj = ctxAdj.skills[pi];
            const ail = ev.ailmentDpsRaw ?? 0;
            const nonAil = Math.max(0, ev.dpsRaw - ail);
            skDps = nonAil * adj.hitMult + ail * adj.ailmentMult;
          }
          // Profiles already carry normalized percentages. Match the full
          // rotation's multiplication order at half-cent boundaries.
          total += skDps * (w / 100);
        }
        nextDps = total;
        if (ctxAdj && ctxAdj.flatTotal) {
          nextDps = Math.max(0, nextDps + ctxAdj.flatTotal);
        }
      }

      // Match evaluateRotation precision so unchanged low DPS cannot rank as +0.01%.
      if (!ctxAdj) nextDps = +nextDps.toFixed(2);
      const dpsDeltaPct = baseDps > 0 ? Math.round((nextDps / baseDps - 1) * 10000) / 100 || 0 : 0;
      const ehpDeltaPct = baseEhp > 0 ? Math.round((primaryDef.ehp / baseEhp - 1) * 10000) / 100 || 0 : 0;
      const maxHitDelta = wantMaxHit && needDef ? subMaxHit(primaryDef.maxHit?.min ?? 0, baseMaxHitMin) : 0;
      if (onlyAnyAttr) {
        anyAttrOnlyCache.set(anyAttrSum, { dpsDeltaPct, ehpDeltaPct, maxHitDelta });
      }
      out[idx] = {
        id: nid,
        cost: pathIds.length,
        dpsDeltaPct,
        ehpDeltaPct,
        maxHitDelta,
      };

      scoreCache.set(scoreKey,out[idx]);
      // Revert deltas in-place
      if (savedSnapI) restoreFields(scratchI.offense, savedSnapI);
      if (savedSnapII) restoreFields(scratchII.offense, savedSnapII);
      if (applyToI) revertRecsInPlaceFast(scratchI, recs, baseMoreLenI, baseGatedLenI);
      if (applyToII) revertRecsInPlaceFast(scratchII, recs, baseMoreLenII, baseGatedLenII);
    }
    if (batchOpts.includeSustain) for (const row of out) withBaseResources(row);
    return out;
  }

  function evaluateNodeDelta(build, nodeId, routeIds, options = {}) {
    if (!build || !nodeId || !Array.isArray(routeIds) || !routeIds.length) return null;
    const rawPaint = options.paintMode || options.weaponSet || "shared";
    const preview = rawPaint === "set1" || rawPaint === "set2" ? rawPaint : "shared";
    const wsMode = N[nodeId]?.k === "key" ? "shared" : preview;
    const baseline = getFastBaseline(build, { ...options, paintMode: preview, weaponSet: preview });
    if (_hoverCacheFp !== baseline.fp) {
      _hoverDeltaCache.clear();
      _hoverCacheFp = baseline.fp;
    }
    const cacheKey = `${wsMode}:${nodeId}:${routeIds.join(",")}` + ":" + (options.cutIds || []) + ":" + !!(options.includeDetails || options.includeSustain) + ":" + !!options.includeDetails;
    if (_hoverDeltaCache.has(cacheKey)) return _hoverDeltaCache.get(cacheKey);

    const activeSet = new Set(
      wsMode === "set1"
        ? build.set1 || []
        : wsMode === "set2"
          ? build.set2 || []
          : build.ids || [],
    );
    const removing = activeSet.has(nodeId);
    const addIds = removing ? [] : routeIds;
    const remIds = removing ? routeIds : options.cutIds || [];

    // Check for unmodeled mechanics on any node in routeIds
    const unmodeledLines = [];
    for (const id of routeIds) {
      const rec = getFastNodeDelta(id, build.cls, baseline.playstyle, build, !!options.includeConditional);
      if (rec.unmodeled.length) unmodeledLines.push(...rec.unmodeled);
    }

    const needsExactBrandNewSplit = wsMode !== "shared" && !baseline.dualWeaponSets;

    let nextResult, nextEntries;
    let baseEntries = baseline.rotation.breakdown;
    let baseDps = baseline.rotation.dpsRaw;
    let bDef = baseline.defences;

    if (needsExactBrandNewSplit) {
      const remSet = new Set(remIds);
      const nextBuild = {
        ...build,
        ids: Array.isArray(build.ids) ? build.ids.slice() : [],
        set1: Array.isArray(build.set1) ? build.set1.slice() : [],
        set2: Array.isArray(build.set2) ? build.set2.slice() : [],
      };
      const targetKey = wsMode === "set1" ? "set1" : "set2";
      nextBuild[targetKey] = removing
        ? nextBuild[targetKey].filter((id) => !remSet.has(id))
        : nextBuild[targetKey].concat(addIds);
      const evalSet = wsMode === "set2" ? "II" : "I";
      const nextRot = evaluateRotation(nextBuild, {
        ...baseline.evalOpts,
        set: evalSet,
        weaponSet: wsMode,
        agg: undefined,
        defences: undefined,
        _equippedWeapon: undefined,
        _equippedArmour: undefined,
        _precondSources: undefined,
        _magmaBarrierBlockInc: undefined,
      });
      nextEntries = nextRot.breakdown;
      if (wsMode === "set2") {
        const baseRot2 = evaluateRotation(build, {
          ...baseline.evalOpts,
          set: "II",
          weaponSet: "set2",
          agg: undefined,
          defences: undefined,
          _equippedWeapon: undefined,
          _equippedArmour: undefined,
          _precondSources: undefined,
          _magmaBarrierBlockInc: undefined,
        });
        baseEntries = baseRot2.breakdown;
        baseDps = baseRot2.dpsRaw;
        bDef = baseRot2.set2?.defences || baseRot2.defences;
        nextResult = {
          agg:nextRot.agg, triggerLoops:nextRot.triggerLoops, sustain:nextRot.sustain, dpsRaw: nextRot.dpsRaw,
          ailments: nextRot.ailments || null,
          defences: nextRot.set2?.defences || nextRot.defences,
        };
      } else {
        nextResult = {
          agg:nextRot.agg, triggerLoops:nextRot.triggerLoops, sustain:nextRot.sustain, dpsRaw: nextRot.dpsRaw,
          ailments: nextRot.ailments || null,
          defences: nextRot.set1?.defences || nextRot.defences,
        };
      }
    } else {
      const res = applyNodeDeltasToBaseline(options.includeDetails || options.includeSustain ? { ...baseline, previewMode:preview, includeSustain:true } : baseline, addIds, remIds, wsMode, false);
      nextEntries = res.breakdown;
      if (preview === "set2" && baseline.sets?.II) {
        bDef = baseline.sets.II.defences;
        nextResult = { agg:res.agg, triggerLoops:res.triggerLoops, sustain:res.sustain, dpsRaw: res.dpsRaw, ailments: res.ailments || null, defences: res.set2Defences || res.defences };
      } else if (preview === "set1" && baseline.sets?.I) {
        bDef = baseline.sets.I.defences;
        nextResult = { agg:res.agg, triggerLoops:res.triggerLoops, sustain:res.sustain, dpsRaw: res.dpsRaw, ailments: res.ailments || null, defences: res.set1Defences || res.defences };
      } else {
        nextResult = res;
      }
    }
    // Compare the same rotation skill on both sides. Prefer the largest
    // changed chance, even when another attack remains the least accurate.
    let hitDelta = null;
    const attacks = baseEntries.filter(row => row.eval.accuracy != null);
    for (const row of attacks) {
      const after = nextEntries?.find(entry => entry.skillIdx === row.skillIdx)?.eval;
      if (after?.accuracy == null) continue;
      const before = row.eval;
      if (before.hitChance === after.hitChance && before.accuracy === after.accuracy) continue;
      if (hitDelta && Math.abs(hitDelta.after - hitDelta.before) >= Math.abs(after.hitChance - before.hitChance)) continue;
      hitDelta = { before: before.hitChance, after: after.hitChance, level: before.enemyLevel,
        target: before.targetLabel, skill: row.name, multiple: attacks.length > 1 };
    }
    if (hitDelta && hitDelta.before === hitDelta.after &&
        (hitDelta.before !== 100 || !attacks.every(row => row.eval.hitChance === 100))) hitDelta = null;
    if (hitDelta && hitDelta.after > hitDelta.before && baseline.playstyle.target === "boss") {
      // Evaluate Mapping once per baseline, with its own target overrides,
      // conditionals and weapon sets. Never infer a cap from character level.
      if (baseline.mappingCapped == null) {
        const mapping = evaluateRotation(build, {
          ...options, enemyLevel: undefined, enemyEvasion: undefined, enemyEvasionPct: undefined,
          playstyle: { ...baseline.playstyle, target: "mapping" },
        }).breakdown.filter(row => row.eval.accuracy != null);
        baseline.mappingCapped = mapping.length > 0 && mapping.every(row => row.eval.hitChance === 100);
      }
      hitDelta.bossOnly = baseline.mappingCapped;
    }
    const nextDps = nextResult.dpsRaw;
    const dpsDelta = Math.round(nextDps - baseDps);
    const dpsDeltaPct = baseDps > 0 ? +((nextDps / baseDps - 1) * 100).toFixed(2) : 0;

    // Ailment DoT & Application/Buildup deltas for passive hover tooltips
    const bAil = baseline.rotation?.ailments || null;
    const nAil = nextResult.ailments || null;
    const ailmentDpsDelta =
      bAil && nAil ? Math.round((nAil.totalAilmentDps || 0) - (bAil.totalAilmentDps || 0)) : 0;
    const ailmentDeltas =
      bAil && nAil
        ? {
            totalDps: ailmentDpsDelta,
            poisonDps: Math.round((nAil.poison.dps || 0) - (bAil.poison.dps || 0)),
            bleedDps: Math.round((nAil.bleed.dps || 0) - (bAil.bleed.dps || 0)),
            igniteDps: Math.round((nAil.ignite.dps || 0) - (bAil.ignite.dps || 0)),
            shockChanceDelta: +((nAil.shock.chance || 0) - (bAil.shock.chance || 0)).toFixed(1),
            shockEffectBefore: bAil.shock.effectPct || 0,
            shockEffectAfter: nAil.shock.effectPct || 0,
            shockEffectDelta: +((nAil.shock.effectPct || 0) - (bAil.shock.effectPct || 0)).toFixed(1),
            chillEffectBefore: bAil.chill.effectPct || 0,
            chillEffectAfter: nAil.chill.effectPct || 0,
            chillEffectDelta: +((nAil.chill.effectPct || 0) - (bAil.chill.effectPct || 0)).toFixed(1),
            freeze: {
              buildupDeltaPct: +((nAil.freeze.buildupPerHitPct || 0) - (bAil.freeze.buildupPerHitPct || 0)).toFixed(2),
              hitsBefore: bAil.freeze.hitsToTrigger,
              hitsAfter: nAil.freeze.hitsToTrigger,
            },
            electrocute: {
              buildupDeltaPct: +((nAil.electrocute.buildupPerHitPct || 0) - (bAil.electrocute.buildupPerHitPct || 0)).toFixed(2),
              hitsBefore: bAil.electrocute.hitsToTrigger,
              hitsAfter: nAil.electrocute.hitsToTrigger,
            },
            heavyStun: {
              buildupDeltaPct: +((nAil.heavyStun.buildupPerHitPct || 0) - (bAil.heavyStun.buildupPerHitPct || 0)).toFixed(2),
              hitsBefore: bAil.heavyStun.hitsToTrigger,
              hitsAfter: nAil.heavyStun.hitsToTrigger,
            },
            pin: {
              buildupDeltaPct: +((nAil.pin.buildupPerHitPct || 0) - (bAil.pin.buildupPerHitPct || 0)).toFixed(2),
              hitsBefore: bAil.pin.hitsToTrigger,
              hitsAfter: nAil.pin.hitsToTrigger,
            },
            armourBreak: {
              perHitDelta: +((nAil.armourBreak.perHit || 0) - (bAil.armourBreak.perHit || 0)).toFixed(1),
              hitsBefore: bAil.armourBreak.hitsToFullBreak,
              hitsAfter: nAil.armourBreak.hitsToFullBreak,
            },
          }
        : null;

    const nDef = nextResult.defences;
    const ehpDelta = Math.round(nDef.ehp - bDef.ehp);
    const ehpDeltaPct = bDef.ehp > 0 ? +((nDef.ehp / bDef.ehp - 1) * 100).toFixed(2) : 0;
    const lifeDelta = Math.round(nDef.totalLife - bDef.totalLife);
    const esDelta = Math.round(nDef.totalEs - bDef.totalEs);
    const armourDelta = Math.round(nDef.totalArmour - bDef.totalArmour);
    const evasionDelta = Math.round(nDef.totalEvasion - bDef.totalEvasion);
    const resDeltas = {
      fire: nDef.res.fire - bDef.res.fire,
      cold: nDef.res.cold - bDef.res.cold,
      lightning: nDef.res.lightning - bDef.res.lightning,
      chaos: nDef.res.chaos - bDef.res.chaos,
    };
    const maxHitDelta = {
      phys: subMaxHit(nDef.maxHit.phys, bDef.maxHit.phys),
      fire: subMaxHit(nDef.maxHit.fire, bDef.maxHit.fire),
      cold: subMaxHit(nDef.maxHit.cold, bDef.maxHit.cold),
      lightning: subMaxHit(nDef.maxHit.lightning, bDef.maxHit.lightning),
      chaos: subMaxHit(nDef.maxHit.chaos, bDef.maxHit.chaos),
      min: subMaxHit(nDef.maxHit.min, bDef.maxHit.min),
    };
    const pts = N[nodeId]?.a && typeof AtlasTreeRules !== "undefined"
      ? AtlasTreeRules.ascPathCost(build, routeIds, N) : routeIds.length;
    const dpsPctPerPt = pts > 0 ? +(dpsDeltaPct / pts).toFixed(2) : 0;
    const ehpPctPerPt = pts > 0 ? +(ehpDeltaPct / pts).toFixed(2) : 0;

    // Hover Tooltip Clarity: detect tag-gate mismatch on target notable/keystone + path-only multi-pt DPS
    let tagMismatch = null;
    let pathOnlyDps = null;
    let endpoint = null, travel = null;
    const targetNodeObj = typeof N !== "undefined" ? N[nodeId] : null;
    if (targetNodeObj) {
      const tData = passiveForBuild(targetNodeObj, build);
      const tLines = tData ? tData[1] : targetNodeObj.stats || [];
      if (tLines.length && (targetNodeObj.k === "big" || targetNodeObj.k === "key")) {
        const gates = extractPassiveTagGates(tLines);
        if (gates.length > 0) {
          const rotEntries = (baseline.rotation?.breakdown || [])
            .filter((b) => b.eval?.profile)
            .map((b) => {
              const pSet = baseline.dualWeaponSets
                ? b.weaponSet === "set2"
                  ? "II"
                  : "I"
                : baseline.primarySet;
              const wep =
                baseline.sets?.[pSet]?._equippedWeapon ||
                getEquippedWeapon(build, pSet, pSet === "II" ? { allowLockedWeaponFallback: true } : undefined);
              return { profile: b.eval.profile, weapon: wep };
            });
          const activeEntries = rotEntries.length
            ? rotEntries
            : [
                {
                  profile: deriveSkillProfile(build.skills?.[0] || ["Generic Attack"], build, baseline.agg),
                  weapon:
                    baseline.evalOpts?._equippedWeapon ||
                    getEquippedWeapon(build, baseline.primarySet || "I"),
                },
              ];
          const unmatchedGates = gates.filter(
            (g) => !activeEntries.some((ae) => doesSkillMatchTags(ae.profile, ae.weapon, g.tags, baseline.playstyle)),
          );
          if (unmatchedGates.length === gates.length) {
            const reqTags = unmatchedGates[0].tags;
            const skName = baseline.rotation?.isMultiSkill
              ? baseline.rotation.label
              : activeEntries[0]?.profile?.name || baseline.rotation?.label || "active skill";
            tagMismatch = {
              requiredTags: reqTags,
              skillLabel: skName,
              text: `Requires ${reqTags.join(" + ")} (0% on ${skName})`,
            };
          }
        }
      }
      if (!removing && routeIds.length > 1) {
        const prefix = routeIds.filter(id => id !== nodeId);
        [endpoint, travel] = evaluateNodePathsBatch(baseline,
          [[nodeId, [nodeId]], [prefix.at(-1), prefix]], { paintMode: wsMode });
        const targetOnlyDpsPct = endpoint.dpsDeltaPct;
        if (Math.abs(dpsDeltaPct) >= 0.05 && Math.abs(targetOnlyDpsPct) < 0.05) {
          const pathCount = pts - 1;
          pathOnlyDps = {
            pathNodeCount: pathCount,
            targetDpsPct: targetOnlyDpsPct,
            note: `(from ${pathCount} path node${pathCount === 1 ? "" : "s"}; notable 0%)`,
          };
        }
      }
    }

    // Lightweight monotonicity sanity invariant for strictly non-negative passive routes
    const deltaViolations = [];
    if (!removing && typeof N !== "undefined" && !N[nodeId]?.choiceParent && routeIds.length > 0) {
      const allNonNeg = routeIds.every((rid) => isStrictlyNonNegativePassive(N[rid], build.cls));
      if (allNonNeg && (dpsDeltaPct < -0.05 || ehpDeltaPct < -0.05)) {
        deltaViolations.push({
          code: "monotonicity_violation",
          message: `Non-negative passive route produced negative delta (DPS ${dpsDeltaPct}%, EHP ${ehpDeltaPct}%)`,
          detail: { nodeId, routeIds, dpsDeltaPct, ehpDeltaPct, paintModeScored: wsMode },
        });
      }
    }
    const baseReceipt = baseline.rotation?.receipt || null;
    const mergedViolations = [
      ...(baseReceipt?.invariants?.violations || []),
      ...deltaViolations,
    ];
    const setScored = wsMode === "set2" ? "II" : wsMode === "set1" ? "I" : (baseReceipt?.defenceSetUsed || baseline.primarySet || "I");
    const deltaReceipt = baseReceipt
      ? {
          ...baseReceipt,
          paintModeScored: wsMode,
          setScored,
          invariants: {
            ok: mergedViolations.length === 0,
            violations: mergedViolations,
          },
        }
      : {
          paintModeScored: wsMode,
          setScored,
          dominantSet: setScored,
          defenceSetUsed: setScored,
          defenceSource: "auto",
          invariants: {
            ok: mergedViolations.length === 0,
            violations: mergedViolations,
          },
        };

    const out = {
      nodeId,
      removing,
      points: pts,
      label: baseline.rotation.label,
      isMultiSkill: baseline.rotation.isMultiSkill,
      paintModeScored: wsMode,
      setScored,
      ...(options.includeDetails ? { details:candidateDetails({ ...nextResult,breakdown:nextEntries },nDef) } : {}),
      receipt: deltaReceipt, sustain:nextResult.sustain, totalSpirit:nDef.totalSpirit, reservedSpirit:nDef.budget?.reservedSpirit,
      ...passiveAttribution(baseline.rotation,{breakdown:nextEntries,triggerLoops:nextResult.triggerLoops},nodeId,build,wsMode),
      hitDelta,
      dpsDelta,
      dpsDeltaPct,
      dpsPctPerPt,
      ailmentDpsDelta,
      ailmentDeltas,
      ehpDelta,
      ehpDeltaPct,
      ehpPctPerPt,
      maxHitDelta,
      lifeDelta,
      esDelta,
      armourDelta,
      evasionDelta,
      resDeltas,
      hasUnmodeled: unmodeledLines.length > 0,
      unmodeledLines,
      tagMismatch,
      endpoint, travel,
      pathOnlyDps,
    };
    _hoverDeltaCache.set(cacheKey, out);
    return out;
  }

  function evaluateTreeSwapFast(baseline, cutIds = [], addIds = [], opts = {}) {
    const wsMode=opts.wsMode || "shared";
    const includeSustain=!!(opts.includeSustain || baseline.includeSustain);
    const scores = baseline.candidateCaches;
    const cache = scores[baseline._contextSkillAdjust ? "contextSwaps" : "swaps"] ||= new Map();
    const key = [wsMode,includeSustain,cutIds.join(","),addIds.join(",")].join("/");
    if (cache.has(key)) return cache.get(key);
    const scoreOnly = !includeSustain && wsMode==="shared" && !baseline.rotation.triggerLoops?.length && !baseline.dualWeaponSets &&
      !baseline._contextSkillAdjust && !baseline.candidateOptions.autoDeriveUptimes;
    const nextResult = applyNodeDeltasToBaseline({...baseline,includeSustain,swapScore:scoreOnly,
      exactRebuild:wsMode!=="shared"},addIds,cutIds,wsMode,false);
    const baseDps = baseline._contextSkillAdjust
      ? baseline._contextSkillAdjust.baseCombinedDps
      : baseline.rotation.dpsRaw;
    const baseEhp = baseline.defences.ehp;
    const dpsDeltaPct = baseDps > 0 ? +((nextResult.dpsRaw / baseDps - 1) * 100).toFixed(2) : 0;
    const ehpDeltaPct = baseEhp > 0 ? +((nextResult.defences.ehp / baseEhp - 1) * 100).toFixed(2) : 0;
    const result = {
      dpsRaw: nextResult.dpsRaw,
      dpsDelta: Math.round(nextResult.dpsRaw - baseDps),
      dpsDeltaPct,
      ehp: nextResult.defences.ehp,
      ehpDelta: Math.round(nextResult.defences.ehp - baseEhp),
      ehpDeltaPct,
      lifeDelta: Math.round(nextResult.defences.totalLife - baseline.defences.totalLife),
      esDelta: Math.round(nextResult.defences.totalEs - baseline.defences.totalEs),
      armourDelta: Math.round(nextResult.defences.totalArmour - baseline.defences.totalArmour),
      evasionDelta: Math.round(nextResult.defences.totalEvasion - baseline.defences.totalEvasion),
      defences: nextResult.defences,
      ...(includeSustain && {sustain:nextResult.sustain,totalSpirit:nextResult.defences.totalSpirit,
        reservedSpirit:nextResult.defences.budget?.reservedSpirit}),
    };
    if (cache.size >= 2048) cache.clear();
    cache.set(key, result);
    return result;
  }

  function applyNodeDeltasFast(baseline, addIds = [], remIds = [], setCode = null) {
    if (!baseline || !baseline.agg) return null;
    const { build, playstyle, evalOpts, sets } = baseline;
    const targetAgg = setCode && sets?.[setCode]?.agg ? sets[setCode].agg : baseline.agg;
    return applyNodeDeltasToAgg(
      targetAgg,
      addIds,
      remIds,
      build.cls,
      playstyle,
      build,
      !!evalOpts?.includeConditional,
    );
  }

  return {
    MECHANIC_REGISTRY,
    MECHANIC_REGISTRY_MAP,
    DAMAGE_TYPES,
    TYPE_LABELS,
    BASE_CRIT_CHANCE,
    BASE_CRIT_BONUS,
    configureTriggerLoops, resolveBuildLinks, eligibleTriggerSpell, shadowCompareModifier,
    skillCost(build, skillIdx, ev, agg, defences) {
      if (!loopData || !ev || !agg || !defences) return null;
      return loopData.playability.auditMana(build, { agg, defences, breakdown:[{ skillIdx, eval:ev }] },
        { BE: BuildEval, gemCurves:loopData.gemCurves });
    },
    resourceModifier: text => loopData?.ir.resourceModifier(text),
    triggerIndex, activeIndex, skillSet,
    BASE_BOSS_ELE_RES,
    POE2_AILMENT_CONST, IMPALE_STORAGE, BROKEN_ARMOUR_TAKEN, CRIMSON_BLEED_SECONDS,
    PLAYSTYLE_STATE_DEFS,
    PLAYSTYLE_COUNTER_DEFS,
    stateUptime,
    defaultPlaystyle,
    buildContext, pinContext, resetContext, buffUptime: AtlasBuildContext.buffUptime,
    normalizePlaystyle,
    attackTarget,
    rebalanceRotationWeights,
    buildEvalReceipt,
    inferPlaystyle,
    detectBuildPreconditionSources,
    getPlaystyleStateProvenance,
    extractPassiveTagGates,
    doesSkillMatchTags,
    isSupportPreconditionMet,
    getPlaystyle,
    parsePlaystyleText,
    playstyleSummaryChips,
    parseArmourStats,
    getEquippedArmourDefences,
    lookupBase,
    resolveUniqueBase,
    classifyLevelTier,
    computeUniqueStats,
    formatUniqueAsItemText,
    parseWeaponStats,
    getEquippedWeapon,
    requiresGiantsBlood,
    defaultGemLevel,
    getSkillGemScaling,
    getEffectiveNodeIds,
    hulkingEligible,
    getSkillWeaponSet: resolveSkillWeaponSet,
    resolveSkillWeaponSet, usesThirdSet, getSkillRequiredWeapons, isWeaponCompatibleWithSkill, martialMelee,
    getItemGrantedSkillSet, getItemSkillGrant, weaponKinds,
    hasWeaponSet2Gear,
    aggregate,
    solveArmourMaxHit,
    drainDefensivePools, conversionRows, convertDamage,
    evaluateDefences,
    deriveSkillProfile,
    deriveMechanics,
    computeRageEconomy,
    computeRageRamp,
    computeDamageBuckets,
    computeBuffDpsContributions,
    evaluateRageforgedSustain,
    detectChargeGenerators,
    evaluateSkill,
    evaluateRotation,
    compareBuilds,
    compareRotations,
    classifySkillRole,
    isBuffOrUtilitySkill,
    computeActiveBuffEffects,
    getBuffEffectSpec,
    getDisabledSupportsForGroup,
    getSkillLevelOverride,
    evalCanonicalGearSlot,
    buildTotals,
    compareTotals,
    classifyTotalsCategory,
    isConditional,
    buildFingerprint,
    getFastNodeDelta,
    getFastBaseline,
    applyNodeDeltasFast,
    passiveAttribution,
    evaluateNodeDelta,
    evaluateTreeSwapFast,
    evaluateNodePathsBatch,
    invalidateCache,
  };
})();
