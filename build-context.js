// PoE 2 1.0, PoB 2 18719539. No build cache: grants and pins are scenario-local.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.AtlasBuildContext = api;
})(globalThis, function () {
  "use strict";

  /**
   * @typedef {{stateKey:string, value:boolean|number, source:"auto"|"manual"|"default",
   * reason:string, evidence:string[], actor:"player"|"companion"|"minion"|"enemy",
   * confidence:"derived"|"assumed"|"manual"}} StateReceipt
   */
  // SkillType.CreatesCompanion, including effects with no normal gem.
  const companions = Object.freeze({
    "Summon Squire": "SquireCompanionPlayer", "Rhoa Mount": "RhoaMountPlayer",
    "Azmerian Wolf": "SummonAzmerianWolfPlayer", "Wolf Pack": "WolfPackPlayer",
    "Werewolf Pack": "WerewolfPackPlayer", "Wild Protector": "WildProtectorPlayer",
    "Companion: {0}": "SummonBeastPlayer", "Manifest Weapon": "ManifestWeaponPlayer",
    "Cackling Companions": "HyenaCacklePlayer", "Dead Ringer": "DeadRingerPlayer",
    "Demon Magus": "DemonMagusPlayer", "Keeper of the Flame": "ChayulaClonePlayer",
    "Mist Raven": "SummonMistRavenPlayer", "Soul Crystal: {0}": "SoulCrystalPlayer",
    "Spirit Vessel": "SpiritVesselPlayer",
  });
  const standards = ["Maraketh", "Karui", "Vaal", "Ezomyte", "Kalguuran"];
  const grants = { 52006: "Summon Squire", 7040: "Liberator's Chariot", 39210: "Honourbound Blade" };
  const defaults = Object.freeze({
    hasCompanion: false, companionCount: 0, companionInPresence: false, hasMinions: false,
    nearbyMinionCount: 0, nearbyAllyCount: 0, enemyInPresence: false,
    bloodStance: false, sandStance: false, readyStance: false, stanceChangedRecently: false,
    bannerActive: false, blockedRecently: false, parried: false, channelling: false, surrounded: false,
    blockedDamage: 0, companionLife: 0, recentAttackCrits: 0, gloryConsumed: 0, honourbound: false,
  });
  const count = n => Number.isFinite(+n) ? Math.max(0, Math.floor(+n)) : 0;
  const template = name => name.replace(/^(Companion|Soul Crystal):\s*\S.*$/, "$1: {0}");
  const isCompanion = name => Object.hasOwn(companions, template(String(name)));
  const placedBanner = /^(War|Defiance|Dread) Banner$/i;
  function buffUptime(name, uptimes = {}) {
    const key = Object.hasOwn(uptimes, name) ? name :
      Object.keys(uptimes).find(k => k.toLowerCase() === name.toLowerCase());
    if (key === undefined) return placedBanner.test(name) ? 100 : undefined;
    return Math.max(0, Math.min(100, Number(uptimes[key]) || 0));
  }

  function inferBuildContext(build = {}, datasets = {}, scenario = {}) {
    const ps = scenario.playstyle || build.playstyle || {};
    const set2 = ["II", "set2", 2].includes(scenario.set ?? scenario.weaponSet);
    const ids = new Set(scenario.source === "gear" ? [] :
      [...(build.ids || []), ...(build[set2 ? "set2" : "set1"] || [])].map(Number));
    const nodes = datasets.nodes || datasets.tree?.nodes || {};
    const curves = datasets.gemCurves?.gems || datasets.gemCurves || [];
    const enabled = new Map(), disabled = new Set();
    const rotation = new Set((ps.rotation || []).filter(r => r.weight > 0).map(r => r.skillIdx));
    const add = (name, origin, idx, links = []) => {
      if (!name || (idx == null && disabled.has(name))) return;
      if (placedBanner.test(name) && buffUptime(name, ps.buffUptimes) === 0) return;
      const existing = enabled.get(name);
      if (existing) { existing.evidence.push(origin); return; }
      const key = template(name);
      const gem = datasets.curve?.(key) ?? curves.find(g => g.name === key && g.gemType !== "support");
      const types = gem?.skillTypes || [];
      const effect = isCompanion(name) ? companions[key] : gem?.grantedEffectId || name;
      enabled.set(name, { name, types, links, idx, evidence: ["skill:" + effect, origin],
        rotating: !rotation.size || rotation.has(idx) });
    };
    for (const [i, group] of (build.skills || []).entries()) {
      const name = group?.[0], meta = build.skillMeta?.[i] || {}, detail = build.skillDetails?.[i] || {};
      const ws = datasets.weaponSet?.(i) || meta.weaponSet || (detail.set1 === false ? "set2" : detail.set2 === false ? "set1" : "both");
      if (!name || ws === (set2 ? "set1" : "set2") || detail.enabled === false || meta.enabled === false ||
          detail.gems?.[0]?.enabled === false || ps.buffUptimes?.[name] === 0) {
        disabled.add(name);
        continue;
      }
      const off = (meta.disabled || []).map(s => String(s).toLowerCase());
      const links = group.filter((s, j) => j && s && !off.includes(s.toLowerCase()) && detail.gems?.[j]?.enabled !== false);
      add(name, "group:" + i, i, links);
    }
    const grant = (line, origin) => {
      const name = line.match(/^Grants Skill:\s*(?:Level (?:\d+|\(\d+-\d+\))\s+)?(.+)$/i)?.[1];
      if (name) add(name.trim(), origin);
    };
    for (const id of ids) {
      const node = nodes[id], choice = build.variants?.[id];
      const variant = node?.effects?.indexOf(choice) ?? -1;
      if (grants[id]) add(grants[id], "node:" + id);
      else if (id === 36189) {
        const index = variant >= 0 ? variant : [20710, 21650, 44073, 55212, 4106].indexOf(choice);
        if (index >= 0) add(standards[index] + " Standard", "node:36189/" + choice);
      } else {
        const data = node?.v?.[variant + 1] || node?.v?.[build.cls] || node?.d;
        for (const line of data?.[1] || []) if (line.startsWith("Grants")) grant(line, "node:" + id);
      }
    }
    if (scenario.source !== "tree") for (const [raw, item] of Object.entries(build.gear || {})) {
      const slot = datasets.slot?.(raw) || raw;
      if (/^(Weapon|Offhand) II?$/.test(slot) && !slot.endsWith(set2 ? " II" : " I")) continue;
      if (/^Jewel \d+$/.test(slot) && !ids.has(+slot.slice(6))) continue;
      if (/Flask|Charm/i.test(slot) || !/grants skill:/i.test(item)) continue;
      for (const line of String(item).split(/\r?\n/)) grant(line.trim(), "gear:" + slot);
    }

    const states = {}, receipts = [], skills = [...enabled.values()];
    const pins = { ...build.pinnedStates, ...ps.pinnedStates, ...scenario.pinnedStates, ...scenario.states };
    function put(stateKey, auto, src, actor = "player", confidence = "assumed") {
      const fromPin = Object.hasOwn(pins, stateKey);
      const manual = fromPin || ps.manualOverrides?.[stateKey] === true;
      const value = manual ? (fromPin ? pins[stateKey] : ps.states?.[stateKey]) : auto;
      states[stateKey] = typeof defaults[stateKey] === "number" ? count(value) : !!value;
      /** @type {StateReceipt} */
      const receipt = { stateKey, actor, value: states[stateKey],
        source: manual ? "manual" : src ? "auto" : "default",
        confidence: manual ? "manual" : src ? confidence : "assumed",
        reason: src?.name || (manual ? "Playstyle" : "No active source"),
        evidence: manual ? ["pin:" + stateKey, ...(src?.evidence || [])] : src?.evidence || [] };
      receipts.push(receipt);
      return receipt.value;
    }
    const pets = skills.filter(g => isCompanion(g.name));
    const minions = skills.filter(g => !isCompanion(g.name) && g.name !== "Tame Beast" &&
      (g.types.includes("CreatesMinion") || /^(Skeletal |Raise Zombie|Spectre: )/.test(g.name)));
    const override = pins.hasCompanion ?? (ps.manualOverrides?.hasCompanion ? ps.states?.hasCompanion : undefined);
    const pet = pets[0] || (override || pins.companionCount > 0
      ? { name: "Companion scenario", evidence: ["pin:" + (override ? "hasCompanion" : "companionCount")] } : null);
    const n = put("companionCount", override === false ? 0 : pets.length || Number(!!override), pet, "companion");
    const has = put("hasCompanion", n > 0, pet, "player", "derived");
    const close = put("companionInPresence", has, has && pet, "companion");
    const any = put("hasMinions", has || minions.length > 0, (has && pet) || minions[0], "player", "derived");
    const nearby = put("nearbyMinionCount", any ? minions.length + (has && close ? n : 0) : 0,
      (has && close && pet) || minions[0], "minion");
    put("nearbyAllyCount", nearby, nearby && ((has && pet) || minions[0]));
    // An old unlabeled proximity snapshot cannot prove an enemy is nearby.
    if (ps.manualOverrides?.inPresence && !Object.hasOwn(pins, "enemyInPresence")) pins.enemyInPresence = !!ps.states?.inPresence;
    put("enemyInPresence", false, null, "enemy");
    put("surrounded", false, null);
    for (const key of ["blockedDamage", "companionLife", "recentAttackCrits", "gloryConsumed", "honourbound"]) {
      put(key, 0, null, key === "companionLife" ? "companion" : "player");
    }
    put("blockedRecently", states.blockedDamage > 0, states.blockedDamage && { name: "Blocked hit", evidence: ["blockedDamage"] });
    const parry = enabled.get("Parry");
    put("parried", !!parry, parry, "enemy");
    const channel = skills.find(g => g.rotating && (g.types.includes("Channel") || g.types.includes("Channelling") ||
      /^(Arctic Cyclone|Liberator's Chariot)$/.test(g.name)));
    put("channelling", !!channel, channel);

    // Model the successful entry window (Parried / Heavy Stun / Frenzy).
    // Cyclone consumes an existing stance. Only Prowess can enter both.
    const dual = enabled.get("Gladiator's Prowess");
    const entries = skills.filter(g => /^(Bloodied Blade|Sand Scour|Ready Stance)$/.test(g.name));
    const entry = dual || entries.find(g => g.rotating) || entries[0];
    const blood = put("bloodStance", !!dual || entry?.name === "Bloodied Blade", dual || enabled.get("Bloodied Blade"));
    const sand = put("sandStance", !!dual || entry?.name === "Sand Scour", dual || enabled.get("Sand Scour"));
    put("readyStance", !!entry || blood || sand, entry);
    const changed = put("stanceChangedRecently", !!entry && states.readyStance, entry);
    const placed = skills.find(g => placedBanner.test(g.name));
    const chariot = enabled.get("Liberator's Chariot");
    const banner = placed || chariot;
    const standard = skills.find(g => g.name.endsWith(" Standard"));
    const active = put("bannerActive", !!banner, placed && chariot
      ? { name: placed.name + " + " + chariot.name, evidence: [...placed.evidence, ...chariot.evidence] }
      : banner);
    const damageable = pets.filter(g => !["Mist Raven", "Manifest Weapon"].includes(g.name));
    const supports = has ? damageable.flatMap(g => g.links) : [];
    const romira = supports.includes("Romira's Requital");
    const loyal = romira || supports.includes("Loyalty");
    const crits = has && pets.some(g => g.links.includes("Viridi's Lead")) ? Math.min(10, states.recentAttackCrits) : 0;
    const notes = [];
    if (has && enabled.has("Summon Squire")) notes.push("Squire attack DPS is unmodeled. Player bonuses are included.");
    return { states, receipts, notes, skills: skills.map(g => g.name), channellingSkill: states.channelling && channel?.name,
      companion: { damageable: has && damageable.length > 0, diversionPct: loyal ? 10 : 0,
        lifeMultiplier: loyal ? 0.7 : 1, recoupPct: romira ? 200 : 0,
        critChanceInc: 10 * crits, critBonusInc: 5 * crits },
      stance: { theopolisSeconds: changed && blood && ids.has(23537) ? 8 : 0,
        sarnSeconds: changed && sand && ids.has(43370) ? 8 : 0,
        cyclone: enabled.get("Arctic Cyclone")?.rotating && states.channelling ? {
          bloodWaveSeconds: blood ? 6 : 0, bloodWaveIntervalMs: blood ? 620 : 0, sandDiskSeconds: sand ? 6 : 0, sandDiskIntervalMs: sand ? 333 : 0,
        } : null },
      banner: { name: banner?.name, standard: standard?.name, active: active && !!banner,
        chariotActive: active && !!chariot, placed: placed?.name,
        uptime: placed && active ? buffUptime(placed.name, ps.buffUptimes) : 0,
        standardActive: active && !!standard, gloryCost: banner ? 100 : 0 },
    };
  }

  // CalcDefence.lua 3130–3148, 3653–3660. A total life override is
  // already post-modifier. Unknown life contributes no extra hit pool.
  function protection(context, defence, offence, deflectChance, scenario = {}) {
    const { states: s, companion: pet } = context;
    const guard = s.blockedRecently ? s.blockedDamage * defence.guardBlockedPct / 100 : 0;
    const rawLife = s.companionLife * (1 + offence.companionLife / 100) * pet.lifeMultiplier;
    const life = pet.damageable ? count(scenario.totalCompanionLife ?? rawLife) : 0;
    const share = pet.damageable ? Math.min(1, (pet.diversionPct + defence.companionDiversion +
      defence.companionDeflected * deflectChance) / 100) : 0;
    const diverted = Math.min(life, count(scenario.hitDamage) * share);
    // Romira recoups only damage redirected by that support.
    const recoup = share ? diverted * (pet.diversionPct / 100) / share * pet.recoupPct / 100 : 0;
    return { guard, guardSeconds: guard ? 4 : 0, life, diversionPct: share * 100, diverted, recoup };
  }

  function hitPool(base, protection) {
    const pool = base + protection.guard;
    const share = protection.diversionPct / 100;
    return pool + Math.min(protection.life, share >= 1 ? Infinity : pool * share / (1 - share));
  }

  // Player-facing part of act_str.lua BannerPlayer effects. A standard
  // modifies a placed Banner. Its secondary proc requires a separate event.
  function applyKnight(context, buckets) {
    const { utility: u, offense: o, defence: d } = buckets;
    const { banner, states: s } = context;
    context.glory = { perTwoSeconds: u.gloryPerTwoSeconds,
      perSecond: u.gloryPerTwoSeconds / 2 * (1 + u.gloryGen / 100) };
    if (context.skills.includes("Honourbound Blade")) {
      context.valour = { perTwoSeconds: s.enemyInPresence && !s.honourbound ? u.valourPerTwoSeconds : 0,
        fromGlory: s.honourbound ? 0 : Math.floor(s.gloryConsumed / 10) * u.valourPerTenGlory,
        costPerStrike: s.honourbound ? 5 : 0 };
    }
    if (!banner.name) return;
    banner.durationInc = u.bannerDuration;
    banner.areaInc = u.bannerArea;
    banner.passiveGloryPerSecond = (u.gloryPerTwoSeconds / 2 + u.bannerGloryPerSecond) *
      (1 + (u.gloryGen + u.bannerGloryGen) / 100);
    // The mobile Banner can coexist with a placed aura. Only riding grants speed.
    banner.standardCooldownSpeed = banner.chariotActive ? 100 : 0;
    if (banner.chariotActive && context.channellingSkill === "Liberator's Chariot") u.moveSpeed += 30;
    if (!banner.placed) return;
    banner.durationSeconds = 10 * (1 + (u.duration + u.bannerDuration) / 100);
    if (!banner.active) return;
    // Floor the in-game value before averaging it over the scenario. Keep
    // integer resistance caps and scale flask generation in charges/minute.
    const aura = base => Math.floor(base * (100 + u.bannerAura) / 100) * banner.uptime / 100;
    if (banner.name === "War Banner") {
      o.bannerAttackMore = aura(25);
      o.attackSpeed += aura(25);
      u.accuracyPct += aura(50);
    } else if (banner.name === "Defiance Banner") {
      d.bannerDefencesMore = aura(30);
      u.moveSpeed += aura(30);
    } else if (banner.name === "Dread Banner") {
      const maxRes = Math.floor(aura(4));
      d.maxResFire += maxRes;
      d.maxResCold += maxRes;
      d.maxResLightning += maxRes;
      banner.ailmentThresholdMore = aura(60);
      banner.flaskChargesPerSecond = aura(30) / 60;
    }
  }

  return { inferBuildContext, buffUptime, defaults, companions, isCompanion, protection, hitPool, applyKnight };
});
