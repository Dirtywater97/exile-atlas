// Structured PoE 2 1.0 support gem metadata & tree-aware recommendation engine.
// Self-contained: parses all support entries from G (gems.json) deterministically and
// pairs them with curated numeric estimates (clearly labeled) and tree-synergy scoring.
const SupportAdvisor = (() => {
  // Curated PoE 2 1.0 support effect parameters (keyed by exact gem name).
  // Values represent approximate PoE 2 1.0 modeled magnitudes for relative ranking.
  const CURATED = {
    // Elemental & Generic Hit Damage
    "Elemental Armament I": { effects: { moreElemental: 20 }, synergies: ["fire", "cold", "lightning", "attack"] },
    "Elemental Armament II": { effects: { moreElemental: 25 }, synergies: ["fire", "cold", "lightning", "attack"] },
    "Elemental Confluence": { effects: { moreElemental: 20 }, synergies: ["fire", "cold", "lightning", "attack"], conflicts: ["noAilments"] },
    "Elemental Focus": { effects: { moreElemental: 25 }, synergies: ["fire", "cold", "lightning"], conflicts: ["noAilments"] },
    "Elemental Penetration": { effects: { penElemental: 18 }, synergies: ["fire", "cold", "lightning", "pen"] },
    "Fire Penetration II": { effects: { penFire: 30 }, synergies: ["fire", "pen"] },
    "Cold Attunement": { effects: { extraCold: 20, moreFire: -20, moreLightning: -20 }, synergies: ["cold"], conflicts: ["lessFireLightning"] },
    "Fire Attunement": { effects: { extraFire: 25, moreCold: -50, moreLightning: -50 }, synergies: ["fire"], conflicts: ["lessColdLightning"] },
    "Lightning Attunement": { effects: { extraLightning: 20, moreCold: -20, moreFire: -20 }, synergies: ["lightning"], conflicts: ["lessColdFire"] },
    "Chaos Attunement": { effects: { extraChaos: 20 }, synergies: ["chaos"] },
    "Embitter": { effects: { allExtraAsCold: true }, synergies: ["cold", "extra"] },
    "Concentrated Area": { effects: { moreArea: 30 }, synergies: ["aoe"], downsides: ["Smaller AoE"] },
    "Close Combat I": { effects: { moreMelee: 22 }, synergies: ["melee", "attack"] },
    "Close Combat II": { effects: { moreMelee: 28 }, synergies: ["melee", "attack"] },
    "Heavy Swing": { effects: { morePhysical: 35, moreAttackSpeed: -10 }, synergies: ["physical", "melee"], downsides: ["10% less Attack Speed"] },
    // PoB 2 18719539 separates Steel Infusion's ranked gems from Pure Brutality.
    "Brutality I": { effects: { extraPhysical: 25, moreElemental: -50 }, synergies: ["physical"], conflicts: ["lessElemental"] },
    "Brutality II": { effects: { extraPhysical: 30, moreElemental: -50 }, synergies: ["physical"], conflicts: ["lessElemental"] },
    "Pure Brutality": { effects: { morePhysical: 30, onlyPhysical: true }, synergies: ["physical"], conflicts: ["onlyPhysical"] },
    "Heft": { effects: { morePhysical: 15 }, synergies: ["physical"] },
    "Deliberation": { effects: { moreAll: 20 }, synergies: ["attack", "spell"], downsides: ["Slower movement while using"] },
    "Stoicism I": { effects: { moreAll: 16 }, synergies: ["attack"] },
    "Stoicism II": { effects: { moreAll: 22 }, synergies: ["attack"] },
    "Longshot I": { effects: { farAttack: 25 }, synergies: ["projectile"] },
    "Longshot II": { effects: { farAttack: 35 }, synergies: ["projectile"] },
    "Heavy Projectiles I": { effects: { moreProjectile: 10 }, synergies: ["projectile"], downsides: ["Slower projectile speed"] },
    "Heavy Projectiles II": { effects: { moreProjectile: 15 }, synergies: ["projectile"], downsides: ["Slower projectile speed"] },

    // Speed Supports
    "Rapid Attacks I": { effects: { incSpeed: 15 }, synergies: ["attack", "speed"] },
    "Rapid Attacks II": { effects: { incSpeed: 20 }, synergies: ["attack", "speed"] },
    "Frantic Rapid Attacks": { effects: { incSpeed: 35, moreAll: -50 }, synergies: ["attack", "speed"], downsides: ["Less damage per hit"] },
    "Rapid Casting I": { effects: { incSpeed: 15 }, synergies: ["spell", "speed"] },
    "Rapid Casting II": { effects: { incSpeed: 20 }, synergies: ["spell", "speed"] },
    "Shifting Rapid Casting": { effects: { moreCastSpeed: 24 }, synergies: ["spell", "speed"] },
    "Considered Casting": { effects: { moreSpell: 35, moreCastSpeed: -15 }, synergies: ["spell"], downsides: ["15% less Cast Speed"] },
    "Spell Echo": { effects: { moreSpell: 28 }, synergies: ["spell", "aoe"] },
    "Unleash": { effects: {}, synergies: ["spell"] },
    "Arcane Surge": { effects: { }, synergies: ["spell", "mana"] },

    // Crit Supports
    "Controlled Destruction": { effects: { moreSpell: 30, cannotCrit: true }, synergies: ["spell"], conflicts: ["noCrit"] },
    "Supercritical": { effects: { moreCritDamage: 65, moreCritChance: -20 }, synergies: ["crit"], conflicts: ["lessCritChance"] },
    "Pinpoint Critical": { effects: { moreCritChance: 60, moreCritDamage: -25 }, synergies: ["crit"], conflicts: ["lessCritDamage"] },
    "Inexorable Critical": { effects: { incCritChance: 100 }, synergies: ["crit"] },
    "Excise": { effects: { moreCritChance: 40 }, synergies: ["crit", "cooldown"], downsides: ["Adds Cooldown"] },
    "Find Weakness": { effects: { incCritChance: 50 }, synergies: ["crit"] },
    "Blindside": { effects: { blindConditionalCritChance: 15, blindConditionalCritDamage: 15, cannotBlind: true }, synergies: ["crit", "blind"], conflicts: ["noBlind"], preconditions: [{ id: "blind" }] },
    "Blinding Potency": { effects: { incBlindEffect: 50 }, synergies: ["blind"], preconditions: [{ id: "blind" }] },
    "Surprise Attack": { effects: { blindChance: 40, enablesBlind: true }, synergies: ["blind"] },
    "Catha's Brilliance": { effects: { blindAura: true, enablesBlind: true }, synergies: ["blind", "minion", "ignite"] },
    "Daze": { effects: { dazeChance: 100, enablesDaze: true }, synergies: ["daze", "physical", "attack"] },
    "Concussive Spells": { effects: { dazeOnCrit: true, enablesDaze: true }, synergies: ["daze", "physical", "spell", "crit"] },
    "Opening Move": { effects: { dazeChance: 40, enablesDaze: true }, synergies: ["daze"] },
    "Maim": { effects: { maimChance: 100, enablesMaim: true }, synergies: ["maim", "attack"] },
    "Pin": { effects: { enablesPin: true, pinBuildup: 50 }, synergies: ["pin", "physical"] },
    "Pin II": { effects: { enablesPin: true, pinBuildup: 50 }, synergies: ["pin", "physical", "crit"] },
    "Pin III": { effects: { enablesPin: true, pinBuildup: 30, pinDuration: 50 }, synergies: ["pin", "physical"] },
    "Breaking Pin": { effects: { enablesArmourBreak: true, enablesPin: true }, synergies: ["pin", "armourBreak", "physical"], preconditions: [{ id: "pin" }] },
    "Sitting Duck": { effects: { enablesPin: true, pinPhysTaken: 20 }, synergies: ["pin", "physical"], preconditions: [{ id: "pin" }] },
    "Pinned": { effects: { pinDuration: 40 }, synergies: ["pin", "physical"], preconditions: [{ id: "pin" }] },
    "Lockdown": { effects: { pinBuildup: 60 }, synergies: ["pin", "physical"], preconditions: [{ id: "pin" }] },
    "Electrocute": { effects: { enablesElectrocute: true, electrocuteBuildup: 40 }, synergies: ["electrocute", "lightning"], preconditions: [{ id: "lightning_hit", scope: "skill" }] },
    "Eonyr's Thunder": { effects: { enablesElectrocute: true, electrocuteBuildup: 50 }, synergies: ["electrocute", "lightning"], preconditions: [{ id: "lightning_hit", scope: "skill" }] },
    "Prolonged Electrocution": { effects: { electrocuteDuration: 40 }, synergies: ["electrocute", "lightning"], preconditions: [{ id: "electrocute" }] },
    "Neural Overload": { effects: { enablesElectrocute: true, electrocuteBuildup: 30 }, synergies: ["electrocute", "lightning", "mark"], preconditions: [{ id: "lightning_hit", scope: "skill" }] },
    "Amplification": { effects: { incShockMag: 30 }, synergies: ["shock", "lightning"], preconditions: [{ id: "shock" }] },
    "Overamplification": { effects: { incShockMag: 45 }, synergies: ["shock", "lightning"], preconditions: [{ id: "shock" }] },
    "Potent Exposure": { effects: { exposureEffect: 30 }, synergies: ["exposure", "spell"], preconditions: [{ id: "exposure" }] },
    "Exposing Cry": { effects: { enablesExposure: true, exposureElemental: 20 }, synergies: ["exposure", "warcry"] },
    "Heightened Curse": { effects: { curseEffect: 25 }, synergies: ["curse"], preconditions: [{ id: "curse" }] },
    "Cursed Ground": { effects: { enablesCurse: true }, synergies: ["curse", "aoe"] },
    "Mark for Death I": { effects: { markEffect: 20, incBrokenArmourEffect: 20 }, synergies: ["mark", "armourBreak", "physical"], preconditions: [{ id: "mark" }] },
    "Mark for Death II": { effects: { markEffect: 30, incBrokenArmourEffect: 30 }, synergies: ["mark", "armourBreak", "physical"], preconditions: [{ id: "mark" }] },
    "Eternal Mark": { effects: { markEffect: 15 }, synergies: ["mark"], preconditions: [{ id: "mark" }] },
    "Raging Cry": { effects: { enablesRage: true }, synergies: ["warcry", "rage"] },
    "Enraged Warcry I": { effects: { moreAll: 20 }, synergies: ["warcry", "rage"], preconditions: [{ id: "rage_gen" }] },
    "Enraged Warcry II": { effects: { moreAll: 28 }, synergies: ["warcry", "rage"], preconditions: [{ id: "rage_gen" }] },
    "Ferocity": { effects: { chargeSpender: { type: "frenzy", moreSpeed: 40 }, consumesCharge: "frenzy", consumesFrenzyCharge: true }, synergies: ["frenzy", "charges", "attack"], preconditions: [{ id: "frenzy_gen" }] },
    "Charge Inhibitor": { effects: { requiresAnyCharge: true, moreAll: 15 }, synergies: ["charges", "power", "frenzy", "endurance"], preconditions: [{ id: "any_charge" }] },
    "Enduring Impact I": { effects: { grantsEnduranceCharge: true }, synergies: ["endurance", "charges", "stun"], preconditions: [{ id: "heavy_stun" }] },
    "Enduring Impact II": { effects: { grantsEnduranceCharge: true }, synergies: ["endurance", "charges", "stun"], preconditions: [{ id: "heavy_stun" }] },
    "Charge Profusion I": { effects: { extraChargeChance: 30 }, synergies: ["charges", "power", "frenzy", "endurance"] },
    "Charge Profusion II": { effects: { extraChargeChance: 50 }, synergies: ["charges", "power", "frenzy", "endurance"] },
    "Brink I": { effects: { stunBuildup: 40 }, synergies: ["stun", "melee"] },
    "Brink II": { effects: { stunBuildup: 60 }, synergies: ["stun", "melee"] },
    "Ruthless": { effects: { ruthlessEvery: 5, ruthlessStunMore: 500 }, synergies: ["stun", "attack"] },
    "Retaliate I": { effects: { moreMelee: 22 }, synergies: ["stun", "melee"], preconditions: [{ id: "heavy_stun" }] },
    "Retaliate II": { effects: { moreMelee: 28, stunBuildup: 25 }, synergies: ["stun", "melee"], preconditions: [{ id: "heavy_stun" }] },
    // PoB 18719539 sup_str.lua uses different windows in the stat keys
    // and their mappings. Even an explicit reload history gives no MORE.
    "Fresh Clip": { effects: {}, synergies: ["crossbow", "reload", "projectile"] },
    "Rapid Clip": { effects: {}, synergies: ["crossbow", "reload", "projectile"] },
    "Double Barrel I": { effects: { extraBolts:1, moreReloadSpeed:-30 }, synergies: ["crossbow", "reload", "projectile"] },
    "Double Barrel II": { effects: { extraBolts:1, moreReloadSpeed:-20 }, synergies: ["crossbow", "reload", "projectile"] },
    "Double Barrel III": { effects: { extraBolts:1 }, synergies: ["crossbow", "reload", "projectile"] },
    "Nimble Reload": { effects: { reloadSpeedInc:60 }, synergies: ["crossbow", "reload", "projectile"] },
    "Ammo Conservation I": { effects: { saveBolt:20 }, synergies: ["crossbow", "reload"] },
    "Ammo Conservation II": { effects: { saveBolt:25 }, synergies: ["crossbow", "reload"] },
    "Measured Ammo Conservation": { effects: { saveBolt:35, moreReloadSpeed:-20 }, synergies: ["crossbow", "reload"] },
    "Streamlined Rounds": { effects: { extraBolts:5, moreAttackSpeed:50, moreAll:-50, moreReloadSpeed:-30 }, synergies: ["crossbow", "reload", "projectile"] },
    "Blazing Critical": { effects: { extraFire: 15 }, synergies: ["crit", "fire", "attack"] },
    "Garukhan's Resolve": { effects: { moreCritChance: 45, comboSpender: true }, synergies: ["crit", "combo", "attack"], preconditions: [{ id: "combo_gen", scope: "skill" }] },

    // Conditional / Payoff / Ailment Supports
    "Biting Frost I": { effects: { moreAll: 40, consumesFreeze: true }, synergies: ["freeze", "cold"], conflicts: ["consumesFreeze", "noFreeze"], preconditions: [{ id: "freeze" }] },
    "Biting Frost II": { effects: { moreAll: 40 }, synergies: ["freeze", "cold", "chill"], conflicts: ["consumesFreeze"], preconditions: [{ id: "freeze" }] },
    "Ice Bite I": { effects: { iceBite: { extraCold: 25, duration: 6, uniqueDuration: 9 } }, synergies: ["freeze", "cold"], preconditions: [{ id: "freeze", scope: "skill" }] },
    "Ice Bite II": { effects: { iceBite: { extraCold: 30, duration: 6, uniqueDuration: 9 } }, synergies: ["freeze", "cold"], preconditions: [{ id: "freeze", scope: "skill" }] },
    "Freeze": { effects: { enablesFreeze: true, freezeBuildup: 50 }, synergies: ["freeze", "cold"], preconditions: [{ id: "cold_hit", scope: "skill" }] },
    "Deep Freeze": { effects: { enablesFreeze: true }, synergies: ["freeze", "cold", "duration"], preconditions: [{ id: "cold_hit", scope: "skill" }] },
    "Cold Exposure": { effects: { enablesExposure: true, exposureCold: 20 }, synergies: ["exposure", "freeze", "cold"], preconditions: [{ id: "cold_hit", scope: "skill" }] },
    "Fire Exposure": { effects: { enablesExposure: true, exposureFire: 20 }, synergies: ["exposure", "ignite", "fire"], preconditions: [{ id: "fire_hit", scope: "skill" }] },
    "Lightning Exposure": { effects: { enablesExposure: true, exposureLightning: 20 }, synergies: ["exposure", "shock", "lightning"], preconditions: [{ id: "lightning_hit", scope: "skill" }] },
    "Innervate": { effects: { extraLightning: 25 }, synergies: ["shock", "lightning"], preconditions: [{ id: "shock", scope: "skill" }] },
    "Immolate": { effects: { extraFire: 28 }, synergies: ["ignite", "fire", "attack"], conflicts: ["noIgnite"], preconditions: [{ id: "ignite" }] },
    "Execute I": { effects: { moreAll: 14 }, synergies: ["hit"] },
    "Execute II": { effects: { moreAll: 20 }, synergies: ["hit"] },
    "Execute III": { effects: { moreAll: 26 }, synergies: ["hit"] },
    "Exploit Weakness": { effects: { moreAll: 40, consumesBrokenArmour: true }, synergies: ["armourBreak", "physical"], conflicts: ["noArmourBreak"], preconditions: [{ id: "armour_break" }] },
    "Armour Break": { effects: { enablesArmourBreak: true }, synergies: ["armourBreak", "physical", "endurance"] },
    "Armour Break II": { effects: { enablesArmourBreak: true, incArmourBreak: 30 }, synergies: ["armourBreak", "physical", "endurance"] },
    "Armour Break III": { effects: { enablesArmourBreak: true, incArmourBreak: 40 }, synergies: ["armourBreak", "physical", "endurance"] },
    "Armour Demolisher I": { effects: { incArmourBreak: 30, incBrokenArmourEffect: 15 }, synergies: ["armourBreak", "physical"], preconditions: [{ id: "armour_break" }] },
    "Armour Demolisher II": { effects: { incArmourBreak: 45, incBrokenArmourEffect: 25 }, synergies: ["armourBreak", "physical"], preconditions: [{ id: "armour_break" }] },
    "Brittle Armour": { effects: { enablesArmourBreak: true, brokenArmourAppliesCold: true }, synergies: ["armourBreak", "physical", "cold", "freeze"], preconditions: [{ id: "freeze", scope: "skill" }] },
    "Breachlord's Rift": { effects: { enablesArmourBreak: true, brokenArmourAppliesCold: true, brokenArmourAppliesLightning: true }, synergies: ["armourBreak", "cold", "lightning", "freeze", "shock"] },
    "Corrosion": { effects: { enablesArmourBreak: true }, synergies: ["armourBreak", "poison", "physical", "chaos"], preconditions: [{ id: "poison" }] },
    "Uruk's Smelting": { effects: { enablesArmourBreak: true, incBrokenArmourEffect: 25 }, synergies: ["armourBreak", "physical"] },
    "Armour Explosion": { effects: {}, synergies: ["armourBreak", "fire", "aoe"], preconditions: [{ id: "armour_break" }] },
    "Armour Implosion": { effects: { moreAll: 18 }, synergies: ["armourBreak", "aoe"], conflicts: ["noArmourBreak"], preconditions: [{ id: "armour_break" }] },
    "Overpowering Fury": { effects: { extraPhysical: 20 }, synergies: ["stun", "physical", "warcry"], preconditions: [{ id: "heavy_stun" }] },
    "Rage I": { effects: { enablesRage: true, ragePerHit: 3 }, synergies: ["rage", "melee", "attack"] },
    "Rage II": { effects: { enablesRage: true, ragePerHit: 5 }, synergies: ["rage", "melee", "attack"] },
    "Rage III": { effects: { enablesRage: true, ragePerHit: 5, speedBelowMaxRage: 10 }, synergies: ["rage", "melee", "attack"] },
    "Rageforged I": { effects: { rageSpender: { costPerUse: 10, moreDmg: 35, skipChance: 0 } }, synergies: ["rage"], preconditions: [{ id: "rage_gen" }] },
    "Rageforged II": { effects: { rageSpender: { costPerUse: 10, moreDmg: 35, skipChance: 0.3 } }, synergies: ["rage"], preconditions: [{ id: "rage_gen" }] },
    "Culmination I": { effects: { comboSpender: true, morePerCombo: 3, maxCombo: 10 }, synergies: ["combo", "melee"], preconditions: [{ id: "combo_gen", scope: "skill" }] },
    "Culmination II": { effects: { comboSpender: true, morePerCombo: 4, maxCombo: 10 }, synergies: ["combo", "melee"], preconditions: [{ id: "combo_gen", scope: "skill" }] },
    "Combo Finisher I": { effects: { comboSpender: true, comboRequired: 6, finisherMore: 40 }, synergies: ["combo", "melee", "strike"], preconditions: [{ id: "combo_gen", scope: "skill" }] },
    "Combo Finisher II": { effects: { comboSpender: true, comboRequired: 8, finisherMore: 50 }, synergies: ["combo", "melee", "strike"], preconditions: [{ id: "combo_gen", scope: "skill" }] },
    "Practiced Combo": { effects: { extraComboChance: 50 }, synergies: ["combo", "melee", "strike"] },
    "Ailith's Chimes": { effects: {}, synergies: ["combo", "power"] },
    "Impale": { effects: { impaleChance: 100, cannotExtractImpale: true }, synergies: ["impale", "physical", "attack"] },
    "Impaling Blade II": { effects: { secondaryImpales: 1 }, synergies: ["impale", "physical", "attack"] },
    "Impaling Blade III": { effects: { secondaryImpales: 3 }, synergies: ["impale", "physical", "attack"] },
    "Excision": { effects: { extraImpaleExtract: 1 }, synergies: ["impale", "physical", "attack"] },
    "Crystalline Shards": { effects: { secondaryImpales: 1 }, synergies: ["impale", "cold", "physical"] },
    "Zenith I": { effects: { moreSpell: 30 }, synergies: ["spell", "mana"] },
    "Zenith II": { effects: { moreSpell: 30 }, synergies: ["spell", "mana"] },
    "Hourglass": { effects: { moreAll: 35 }, synergies: ["cooldown"], conflicts: ["addsCooldown"], downsides: ["Adds long Cooldown (burst only)"] },

    // DoT & Ailment Specialists
    "Searing Flame I": { effects: { moreAll: -10, moreIgniteMag: 50 }, synergies: ["ignite", "fire"], conflicts: ["lessHitDamage"], preconditions: [] },
    "Searing Flame II": { effects: { moreAll: -20, moreIgniteMag: 75 }, synergies: ["ignite", "fire"], conflicts: ["lessHitDamage"], preconditions: [{ id: "ignite" }] },
    "Searing Flame III": { effects: { moreAll: -40, moreIgniteMag: 150 }, synergies: ["ignite", "fire"], conflicts: ["lessHitDamage"], preconditions: [{ id: "ignite" }] },
    "Ignite I": { effects: { enablesIgnite: true, flammabilityMag: 25 }, synergies: ["ignite", "fire"], preconditions: [{ id: "fire_hit", scope: "skill" }] },
    "Ignite II": { effects: { enablesIgnite: true, flammabilityMag: 50 }, synergies: ["ignite", "fire"], preconditions: [{ id: "fire_hit", scope: "skill" }] },
    "Ignite III": { effects: { enablesIgnite: true, flammabilityMag: 75 }, synergies: ["ignite", "fire"], preconditions: [{ id: "fire_hit", scope: "skill" }] },
    "Deadly Poison I": { effects: { moreAll: -25, morePoisonMag: 75 }, synergies: ["poison", "chaos"], conflicts: ["lessHitDamage"], preconditions: [{ id: "poison" }] },
    "Deadly Poison II": { effects: { moreAll: -30, morePoisonMag: 100 }, synergies: ["poison", "chaos"], conflicts: ["lessHitDamage"], preconditions: [{ id: "poison" }] },
    "Deep Cuts I": { effects: { moreAll: -25, moreBleedMag: 75 }, synergies: ["bleed", "physical"], conflicts: ["lessHitDamage"], preconditions: [{ id: "bleed" }] },
    "Deep Cuts II": { effects: { moreAll: -30, moreBleedMag: 100 }, synergies: ["bleed", "physical"], conflicts: ["lessHitDamage"], preconditions: [{ id: "bleed" }] },
    "Bleed I": { effects: { bleedChance: 50, enablesBleed: true }, synergies: ["bleed", "physical"], preconditions: [] },
    "Bleed II": { effects: { bleedChance: 75, enablesBleed: true }, synergies: ["bleed", "physical"], preconditions: [] },
    "Bleed III": { effects: { bleedChance: 100, enablesBleed: true }, synergies: ["bleed", "physical"], preconditions: [] },
    "Bleed IV": { effects: { morePhysical: 25 }, synergies: ["bleed", "physical", "melee"], conflicts: ["noBleed"], preconditions: [{ id: "bleed" }] },
    "Bloodlust": { effects: { moreMelee: 28 }, synergies: ["bleed", "melee", "physical"], conflicts: ["noBleed"], preconditions: [{ id: "bleed" }] },
    "Poison I": { effects: { poisonChance: 40, enablesPoison: true }, synergies: ["poison", "chaos"], preconditions: [] },
    "Poison II": { effects: { poisonChance: 60, enablesPoison: true }, synergies: ["poison", "chaos"], preconditions: [] },
    "Poison III": { effects: { poisonChance: 60, morePoisonVsBleeding: 20, enablesPoison: true }, synergies: ["poison", "chaos"], preconditions: [] },
    "Swift Affliction I": { effects: { moreAll: 20 }, synergies: ["dot", "duration"] },
    "Swift Affliction II": { effects: { moreAll: 28 }, synergies: ["dot", "duration"] },
    "Shock": { effects: { moreShockChance: 100, enablesShock: true }, synergies: ["shock", "lightning"] },
    "Shock Conduction I": { effects: { enablesShock: true }, synergies: ["shock", "lightning", "aoe"] },
    "Shock Conduction II": { effects: { enablesShock: true }, synergies: ["shock", "lightning", "aoe"] },

    // Mastery (+1 Gem Level)
    "Fire Mastery": { effects: { gemLevel: 1 }, synergies: ["fire"] },
    "Cold Mastery": { effects: { gemLevel: 1 }, synergies: ["cold"] },
    "Lightning Mastery": { effects: { gemLevel: 1 }, synergies: ["lightning"] },
    "Physical Mastery": { effects: { gemLevel: 1 }, synergies: ["physical"] },
    "Chaos Mastery": { effects: { gemLevel: 1 }, synergies: ["chaos"] },

    // Lineage Extra Chaos Hybrids
    "Tul's Stillness": { effects: { extraChaos: 22 }, synergies: ["cold", "freeze", "chaos"] },
    "Esh's Radiance": { effects: { extraChaos: 22 }, synergies: ["lightning", "shock", "chaos"] },
    "Xoph's Pyre": { effects: { extraChaos: 22 }, synergies: ["fire", "ignite", "chaos"] },
    "Uul-Netol's Embrace": { effects: { extraChaos: 22, enablesArmourBreak: true }, synergies: ["physical", "armourBreak", "chaos"] },
    "Esh's Prowess": { effects: { gemLevel: 1 }, synergies: ["lightning"] },

    // Slams, Minions, Heralds, Projectiles, Utility
    "Aftershock I": { effects: { aftershockChance: 25 }, synergies: ["slam", "melee"] },
    "Aftershock II": { effects: { aftershockChance: 35 }, synergies: ["slam", "melee"] },
    "Fist of War I": { effects: { ancestralInterval: 6 }, synergies: ["slam", "melee"] },
    "Fist of War II": { effects: { ancestralInterval: 4 }, synergies: ["slam", "melee"] },
    "Fist of War III": { effects: { ancestralInterval: 10, doubleBoost:true }, synergies: ["slam", "melee"] },
    "Deadly Herald": { effects: { moreAll: 28 }, synergies: ["herald"] },
    "Feeding Frenzy I": { effects: { moreAll: 22 }, synergies: ["minion"] },
    "Feeding Frenzy II": { effects: { moreAll: 30 }, synergies: ["minion"] },
    "Hulking Minions": { effects: { moreAll: 25 }, synergies: ["minion"] },
    "Bidding I": { effects: { moreAll: 18 }, synergies: ["minion"] },
    "Bidding II": { effects: { moreAll: 26 }, synergies: ["minion"] },
    "Magnified Area I": { effects: {}, synergies: ["aoe"] },
    "Magnified Area II": { effects: {}, synergies: ["aoe"] },
    "Prolonged Duration I": { effects: {}, synergies: ["duration"] },
    "Prolonged Duration II": { effects: {}, synergies: ["duration"] },
    "Fork": { effects: {}, synergies: ["projectile"] },
    "Chain I": { effects: {}, synergies: ["projectile"] },
    "Chain II": { effects: {}, synergies: ["projectile"] },
    "Chain III": { effects: {}, synergies: ["projectile"] },
    "Burst Nova": { effects: { moreAll: -50 }, synergies: ["projectile"] },
    "Hyrri's Draw": { effects: { moreSpeed: -20 }, synergies: ["projectile"] },
    "Multishot I": { effects: { moreAll: -35, moreSpeed: -20 }, synergies: ["projectile"], downsides: ["Less damage & speed per projectile"] },
    "Multishot II": { effects: { moreAll: -25, moreSpeed: -20 }, synergies: ["projectile"], downsides: ["Less damage & speed per projectile"] },
    "Wildshards I": { effects: {}, synergies: ["projectile", "spell"] },
    "Wildshards II": { effects: {}, synergies: ["projectile", "spell"] },
    "Life Leech I": { effects: {}, synergies: ["leech", "physical", "attack"] },
    "Life Leech II": { effects: {}, synergies: ["leech", "physical", "attack"] },
    "Life Leech III": { effects: {}, synergies: ["leech", "physical", "attack"] },
    "Burgeon I": { effects: { moreAll: 22 }, synergies: ["channelling"] },
    "Burgeon II": { effects: { moreAll: 30 }, synergies: ["channelling"] },
  };

  let cache = null;
  let lowCache = null;
  let cacheSource = null;

  const REQ_TAG_KEYS = [
    "isAttack",
    "isSpell",
    "isMelee",
    "isProjectile",
    "isAoE",
    "isStrike",
    "isSlam",
    "isWarcry",
    "isPersistent",
    "isHerald",
    "isCurse",
    "isMark",
    "isMinion",
    "isTotem",
    "isTrap",
    "isGrenade",
    "isStorm",
    "isPlant",
    "isBanner",
    "isChannelling",
    "isDuration",
    "isCooldown",
    "isRepeatable",
    "isAmmunition",
    "isMeta",
    "isRemnant",
    "isHazard",
    "isFragment",
    "isCombo",
    "isHit",
    "isDoT",
  ];

  const EXCL_TAG_KEYS = [
    "isMinion",
    "isMelee",
    "isTriggered",
    "isTotem",
    "isPersistent",
    "isCooldown",
  ];

  function familyName(name) {
    return String(name || "")
      .replace(/\s+(?:I|II|III|IV|V)$/, "")
      .replace(/^Pure\s+/, "")
      .trim();
  }

  function parseSupportRow(row, gemIndex) {
    const [name, , tagStr, tier, desc = ""] = row;
    const tags = String(tagStr || "")
      .split(/,\s*/)
      .filter(Boolean);
    const d = desc.toLowerCase();
    const firstSentence = (desc.split(".")[0] || "").toLowerCase();
    const curated = CURATED[name];

    // Compatibility requirements parsed from first sentence & gem tags
    const req = {};
    const excl = {};

    if (/supports persistent buff skills/i.test(firstSentence)) req.isPersistent = true;
    else if (/supports herald skills/i.test(firstSentence)) req.isHerald = true;
    else if (/supports curse/i.test(firstSentence)) req.isCurse = true;
    else if (/supports mark skills/i.test(firstSentence)) req.isMark = true;
    else if (/supports warcries/i.test(firstSentence)) req.isWarcry = true;
    else if (/supports banner skills/i.test(firstSentence)) req.isBanner = true;
    else if (/supports trap skills/i.test(firstSentence)) req.isTrap = true;
    else if (/supports grenade skills/i.test(firstSentence)) req.isGrenade = true;
    else if (/supports storm skills/i.test(firstSentence)) req.isStorm = true;
    else if (/supports plant skills/i.test(firstSentence)) req.isPlant = true;
    else if (/supports channelling skills/i.test(firstSentence)) req.isChannelling = true;
    else if (/supports (?:skills which create |damageable )?totem/i.test(firstSentence)) req.isTotem = true;
    else if (/supports (?:minion skills|skills which (?:create|summon) .*minion)/i.test(firstSentence)) req.isMinion = true;
    else if (/supports companion skills/i.test(firstSentence)) req.isMinion = true;
    else if (/supports meta skills/i.test(firstSentence)) req.isMeta = true;
    else if (/supports crossbow ammunition/i.test(firstSentence)) req.isAmmunition = true;
    else if (/supports crossbow skills/i.test(firstSentence)) req.isAmmunition = true;
    else if (/supports skills which create remnants/i.test(firstSentence)) req.isRemnant = true;
    else if (/supports skills which create hazards/i.test(firstSentence)) req.isHazard = true;
    else if (/supports blocking skills/i.test(firstSentence)) req.isBlocking = true;
    else if (/supports offering skills/i.test(firstSentence)) req.isOffering = true;
    else if (/supports buried blade/i.test(firstSentence)) req.isUnsupportedSpecial = true;
    else if (/supports skills which create ice crystals/i.test(firstSentence)) req.isFragment = true;
    else if (/supports skills that create walls/i.test(firstSentence)) req.isWall = true;
    else if (/supports skills which create fissures/i.test(firstSentence)) req.isFissure = true;
    else if (/supports skills which can expend combo/i.test(firstSentence)) req.isCombo = true;
    else if (/supports infusible spells/i.test(firstSentence)) { req.isSpell = true; req.isInfusible = true; }
    else if (/supports repeatable spells/i.test(firstSentence)) { req.isSpell = true; req.isRepeatable = true; }
    else if (/supports cascadable spells/i.test(firstSentence)) { req.isSpell = true; req.isAoE = true; }
    else if (/supports projectile spells/i.test(firstSentence)) { req.isSpell = true; req.isProjectile = true; }
    else if (/supports bow attacks/i.test(firstSentence)) { req.isAttack = true; req.isProjectile = true; excl.isMelee = true; }
    else if (/supports slams/i.test(firstSentence)) { req.isAttack = true; req.isSlam = true; }
    else if (/supports (?:melee )?strikes/i.test(firstSentence)) { req.isAttack = true; req.isStrike = true; }
    else if (/supports melee attack/i.test(firstSentence)) { req.isAttack = true; req.isMelee = true; }
    else if (/supports attacks and warcries/i.test(firstSentence)) { req.anyOf = ["isAttack", "isWarcry"]; }
    else if (/supports attacks/i.test(firstSentence)) { req.isAttack = true; }
    else if (/supports (?:any )?spell/i.test(firstSentence)) { req.isSpell = true; }
    else if (/supports projectile skills/i.test(firstSentence)) { req.isProjectile = true; }
    else if (/supports any skill with an area of effect/i.test(firstSentence)) { req.isAoE = true; }
    else if (/supports any skill with a duration/i.test(firstSentence)) { req.isDuration = true; }
    else if (/supports .*with a cooldown|supports .*which have a cooldown/i.test(firstSentence)) { req.isCooldown = true; }
    else if (/supports (fire|cold|lightning|physical|chaos) skills/i.test(firstSentence)) {
      const em = firstSentence.match(/supports (fire|cold|lightning|physical|chaos) skills/);
      if (em) req.damageType = em[1];
    } else if (/supports skills which generate charges/i.test(firstSentence)) req.generatesCharges = true;
    else if (/supports skills which have a limit/i.test(firstSentence)) req.hasLimit = true;
    else if (/supports skills .*leap into the air/i.test(firstSentence)) req.isLeap = true;
    else if (/supports skills .*perfectly timing/i.test(firstSentence)) req.isPerfectTiming = true;
    else if (/supports skills that can be used while moving/i.test(firstSentence)) req.isHit = true;

    if (/that hits?|which hits?|which cause damaging hits|which can damage targets with hits/i.test(firstSentence)) {
      req.isHit = true;
    }
    if (/that deals? (?:non-ailment )?damage over time/i.test(firstSentence)) {
      req.isDoT = true;
    }
    if (/that deals? damage|damaging skill/i.test(firstSentence) && !req.isHit && !req.isDoT) {
      req.dealsDamage = true;
    }

    // Exclusions
    if (/cannot support skills used by minions|does not support skills used by minions/i.test(d)) {
      excl.isMinion = true;
    }
    if (/you use yourself|you cast yourself/i.test(firstSentence)) {
      excl.isTriggered = true;
      excl.isMinion = true;
      excl.isTotem = true;
    }
    if (/cannot support skills which reserve spirit/i.test(d)) {
      excl.isPersistent = true;
    }
    if (/cannot support skills that already consume freeze/i.test(d)) {
      excl.consumesFreeze = true;
    }
    if (/cannot support skills which already consume elemental ailments/i.test(d)) {
      excl.consumesAilments = true;
    }
    if (/cannot support skills that consume broken armour/i.test(d)) {
      excl.consumesBrokenArmour = true;
    }
    if (/cannot support skills which already gain combo/i.test(d)) {
      excl.gainsCombo = true;
    }
    if (/cannot support skills which already consume power charges/i.test(d)) {
      excl.consumesPowerCharges = true;
    }
    if (/cannot support skills with a cooldown/i.test(d)) {
      excl.isCooldown = true;
    }

    // Mechanic synergy tags derived deterministically from description & gem tags
    const synSet = new Set(curated?.synergies || []);
    const addIf = (rx, key) => { if (rx.test(d)) synSet.add(key); };
    addIf(/freeze|frozen|shatter/, "freeze");
    addIf(/chill/, "chill");
    addIf(/ignite|ignited|burning/, "ignite");
    addIf(/shock|electrocut/, "shock");
    addIf(/bleed/, "bleed");
    addIf(/poison/, "poison");
    addIf(/armour break|break .*armour|broken armour/, "armourBreak");
    addIf(/stun/, "stun");
    addIf(/endurance charge/, "endurance");
    addIf(/frenzy charge/, "frenzy");
    addIf(/power charge/, "power");
    addIf(/\bcombo\b/, "combo");
    addIf(/\brage\b/, "rage");
    addIf(/warcry|warcries/, "warcry");
    addIf(/critical/, "crit");
    addIf(/impale/, "impale");
    addIf(/\bdaze/, "daze");
    addIf(/\bblind/, "blind");
    addIf(/\bmaim/, "maim");
    addIf(/\bpin(?:ned|ning)?\b/, "pin");
    addIf(/leech/, "leech");
    addIf(/energy shield/, "es");
    addIf(/\bmana\b/, "mana");
    addIf(/area of effect|area damage/, "aoe");
    addIf(/projectile/, "projectile");
    addIf(/melee/, "melee");
    addIf(/\bspell/, "spell");
    addIf(/\battack/, "attack");
    addIf(/channelling/, "channelling");
    addIf(/cooldown/, "cooldown");
    addIf(/duration/, "duration");
    addIf(/minion/, "minion");
    addIf(/penetrat|ignore .*resistance|exposure/, "pen");
    for (const tag of tags) {
      const low = tag.toLowerCase();
      if (["physical", "fire", "cold", "lightning", "chaos", "aoe", "projectile", "melee", "spell", "attack", "minion", "duration", "warcry", "channelling", "slam", "strike", "herald"].includes(low)) {
        synSet.add(low);
      }
    }

    // Conflict / downside flags derived from description + curated
    const conflictSet = new Set(curated?.conflicts || []);
    if (/unable to inflict elemental ailments|cannot themselves inflict elemental ailments/i.test(d)) conflictSet.add("noAilments");
    if (/preventing them from dealing critical hits|cannot deal critical/i.test(d)) conflictSet.add("noCrit");
    if (/at the expense of all other damage types/i.test(d)) conflictSet.add("onlyPhysical");
    if (/consume their freeze/i.test(d)) conflictSet.add("consumesFreeze");
    if (/consume elemental ailments/i.test(d)) conflictSet.add("consumesAilments");
    if (/unable to ignite|cannot .*ignite/i.test(d)) conflictSet.add("noIgnite");
    if (/preventing it from inflicting shock|cannot .*shock/i.test(d)) conflictSet.add("noShock");
    if (/preventing (?:it|them) from (?:inflicting )?bleed|unable to inflict bleeding/i.test(d)) conflictSet.add("noBleed");
    if (/preventing it from breaking armour/i.test(d)) conflictSet.add("noArmourBreak");
    if (/less critical hit chance/i.test(d)) conflictSet.add("lessCritChance");
    if (/less damage with critical hits/i.test(d)) conflictSet.add("lessCritDamage");
    if (/its hits to deal less damage|deal less damage but inflict more potent/i.test(d)) conflictSet.add("lessHitDamage");

    // Numeric effects: curated first, else deterministic conservative estimate for uncurated "more" supports
    let effects = curated ? { ...curated.effects } : {};
    let modeled = curated
      ? Object.keys(curated.effects).length > 0
        ? "numeric"
        : "synergy"
      : "synergy";

    if (!curated) {
      const tierVal = tier >= 5 ? 24 : tier === 4 ? 20 : tier === 3 ? 16 : tier === 2 ? 14 : 12;
      if (/deal more elemental damage/i.test(d)) {
        effects.moreElemental = tierVal;
        modeled = "estimated";
      } else if (/deal more physical damage/i.test(d)) {
        effects.morePhysical = tierVal;
        modeled = "estimated";
      } else if (/deal more chaos damage/i.test(d)) {
        effects.moreChaos = tierVal;
        modeled = "estimated";
      } else if (/deal more damage/i.test(d) && !/less damage|damage over time/i.test(d)) {
        effects.moreAll = Math.round(tierVal * 0.85);
        modeled = "estimated";
      }
      if (/attack faster/i.test(d)) {
        effects.moreAttackSpeed = tierVal;
        modeled = "estimated";
      }
      if (/cast faster/i.test(d)) {
        effects.moreCastSpeed = tierVal;
        modeled = "estimated";
      }
      if (conflictSet.has("onlyPhysical")) effects.onlyPhysical = true;
      if (conflictSet.has("noCrit")) effects.cannotCrit = true;
    }

    // Detect charge-consuming supports deterministically from description
    if (!effects.consumesCharge && !/cannot consume charges/i.test(d)) {
      if (/consume(?:s|ing)? (?:a |all your )?frenzy charge/i.test(d)) effects.consumesCharge = "frenzy";
      else if (/consume(?:s|ing)? (?:a |all your )?power charge/i.test(d)) effects.consumesCharge = "power";
      else if (/consume(?:s|ing)? (?:an? |all your )?endurance charge/i.test(d)) effects.consumesCharge = "endurance";
    }

    // Declarative preconditions: curated first, then deterministic regex auto-detection from description & gem-curves stat lines
    const preconditions = detectPreconditionsFromText(name, desc, curated);

    const downsides = [...(curated?.downsides || [])];
    if (conflictSet.has("noAilments") && !downsides.length) downsides.push("Cannot inflict Elemental Ailments");
    if (conflictSet.has("noCrit") && !downsides.length) downsides.push("Cannot deal Critical Hits");
    if (conflictSet.has("onlyPhysical") && !downsides.length) downsides.push("No non-Physical damage");

    return {
      name,
      family: familyName(name),
      gemIndex,
      tier: Number(tier) || 0,
      isLineage: tags.includes("Lineage"),
      tags,
      desc,
      req,
      excl,
      effects,
      preconditions,
      modeled,
      synergies: [...synSet],
      conflicts: [...conflictSet],
      downsides,
    };
  }

  function detectPreconditionsFromText(name, desc, curated = null) {
    if (curated && Array.isArray(curated.preconditions)) {
      return curated.preconditions.map((p) => (typeof p === "string" ? { id: p } : { ...p }));
    }
    const list = [];
    const seen = new Set();
    const addP = (id, scope = "build") => {
      const k = `${id}:${scope}`;
      if (!seen.has(k)) {
        seen.add(k);
        list.push(scope === "skill" ? { id, scope } : { id });
      }
    };
    let statText = "";
    try {
      const curve =
        typeof AtlasEngine !== "undefined" && AtlasEngine.getGemCurve
          ? AtlasEngine.getGemCurve(name)
          : null;
      if (Array.isArray(curve?.statLines)) statText = curve.statLines.join(" ");
    } catch {}
    const txt = `${desc || ""} ${statText}`.toLowerCase();
    if (!txt.trim()) return list;

    if (/against (?:targets|enemies) with (?:fully )?broken armour|consume(?:s|ing)? (?:fully )?broken armour|hit an enemy with fully broken armour|when they fully break an enemy's armour/.test(txt)) {
      addP("armour_break");
    }
    if (/freezing a target with supported skills/.test(txt)) {
      addP("freeze", "skill");
    } else if (/against frozen|to frozen targets|consume(?:s|ing)? (?:their )?freeze|consuming freeze/.test(txt)) {
      addP("freeze");
    }
    if (/shocking or electrocuting targets with supported skills/.test(txt)) {
      addP("shock", "skill");
    } else if (/against shocked|consume(?:s|ing)? shock/.test(txt)) {
      addP("shock");
    }
    if (/against electrocuted/.test(txt)) addP("electrocute");
    if (/against ignited|consume(?:s|ing)? ignite|when igniting with them/.test(txt)) addP("ignite");
    if (/against bleeding|killing a bleeding target|on hitting a bleeding target|on bleeding targets/.test(txt)) addP("bleed");
    if (/against poisoned|enemies it poisons/.test(txt)) addP("poison");
    if (/against blinded|killing a blinded/.test(txt)) addP("blind");
    if (/against dazed/.test(txt)) addP("daze");
    if (/against pinned|when supported skills pin/.test(txt)) addP("pin");
    if (/against maimed/.test(txt)) addP("maim");
    if (/heavily stunning a target|heavy stunning a target|while you have heavy stun|when they heavy stun/.test(txt)) addP("heavy_stun");
    if (/spend(?:s|ing)? rage|while you have .*rage/.test(txt)) addP("rage_gen");
    if (!/cannot consume charges/.test(txt)) {
      if (/consume(?:s|ing)? (?:a |all your )?frenzy charge/.test(txt)) addP("frenzy_gen");
      if (/consume(?:s|ing)? (?:a |all your )?power charge/.test(txt)) addP("power_gen");
      if (/consume(?:s|ing)? (?:an? |all your )?endurance charge/.test(txt)) addP("endurance_gen");
    }
    if (/if you have a charge/.test(txt)) addP("any_charge");
    if (/cannot be used until enough combo|gain combo when you successfully strike/.test(txt)) {
      addP("combo_gen", "skill");
    }
    return list;
  }

  function buildCatalog() {
    if (typeof G === "undefined" || !Array.isArray(G)) return new Map();
    if (cache && cacheSource === G) return cache;
    const map = new Map();
    const lowMap = new Map();
    for (let k = 0; k < G.length; k++) {
      const row = G[k];
      if (row[1] !== "Support") continue;
      // Keep first occurrence if duplicate name exists in gems.json
      if (!map.has(row[0])) {
        const parsed = parseSupportRow(row, k);
        map.set(row[0], parsed);
        lowMap.set(String(row[0]).toLowerCase(), parsed);
      }
    }
    cache = map;
    lowCache = lowMap;
    cacheSource = G;
    return map;
  }

  // Synthetic fallback metadata for common PoE 2 support shorthand/aliases not present verbatim in gems.json
  const ALIAS_META = {
    blind: {
      name: "Blind",
      family: "Blind",
      gemIndex: -1,
      tier: 1,
      isLineage: false,
      tags: ["Support"],
      desc: "Supports any Skill that Hits, granting 25% chance to Blind enemies on Hit.",
      statLines: [
        "Supported Skills have 25% chance to Blind enemies on Hit",
        "Blinded enemies have 20% less Accuracy and Evasion",
      ],
      req: { isHit: true },
      excl: {},
      effects: { blindChance: 25, enablesBlind: true },
      modeled: "numeric",
      synergies: ["blind"],
      conflicts: [],
      downsides: [],
    },
    "blind i": {
      name: "Blind I",
      family: "Blind",
      gemIndex: -1,
      tier: 1,
      isLineage: false,
      tags: ["Support"],
      desc: "Supports any Skill that Hits, granting 20% chance to Blind enemies on Hit.",
      statLines: [
        "Supported Skills have 20% chance to Blind enemies on Hit",
        "Blinded enemies have 20% less Accuracy and Evasion",
      ],
      req: { isHit: true },
      excl: {},
      effects: { blindChance: 20, enablesBlind: true },
      modeled: "numeric",
      synergies: ["blind"],
      conflicts: [],
      downsides: [],
    },
    "blind ii": {
      name: "Blind II",
      family: "Blind",
      gemIndex: -1,
      tier: 3,
      isLineage: false,
      tags: ["Support"],
      desc: "Supports any Skill that Hits, granting 30% chance to Blind enemies on Hit.",
      statLines: [
        "Supported Skills have 30% chance to Blind enemies on Hit",
        "Blinded enemies have 20% less Accuracy and Evasion",
      ],
      req: { isHit: true },
      excl: {},
      effects: { blindChance: 30, enablesBlind: true },
      modeled: "numeric",
      synergies: ["blind"],
      conflicts: [],
      downsides: [],
    },
    potential: {
      name: "Potential",
      family: "Potential",
      gemIndex: -1,
      tier: 2,
      isLineage: false,
      tags: ["Support", "Critical"],
      desc: "Supports Skills that you use yourself. Supported Skills consume a Power Charge on use if possible to gain 30% more Critical Hit Chance.",
      statLines: [
        "Supported Skills consume a Power Charge on use if possible",
        "Supported Skills have 30% more Critical Hit Chance if they consumed a Power Charge",
      ],
      req: { isHit: true },
      excl: { isTriggered: true, isMinion: true, isTotem: true },
      effects: { chargeSpender: { type: "power", moreCritChance: 30 }, consumesCharge: "power" },
      preconditions: [{ id: "power_gen" }],
      modeled: "numeric",
      synergies: ["power", "charges", "crit"],
      conflicts: [],
      downsides: ["Consumes Power Charges on use"],
    },
    splinter: {
      name: "Splinter",
      family: "Armour Break",
      gemIndex: -1,
      tier: 1,
      isLineage: false,
      tags: ["Physical", "Support"],
      desc: "Supports any Skill that Hits, causing Physical damage dealt to Break Armour.",
      statLines: [
        "Supported Skills Break Armour equal to a portion of Physical Damage dealt",
      ],
      req: { isHit: true },
      excl: {},
      effects: { enablesArmourBreak: true },
      modeled: "numeric",
      synergies: ["armourBreak", "physical"],
      conflicts: [],
      downsides: [],
    },
  };

  function getMetaByName(name, legacy = false) {
    const cat = buildCatalog();
    if (cat.has(name)) return cat.get(name);
    const low = String(name || "").trim().toLowerCase();
    if (!low) return null;
    if (lowCache && lowCache.has(low)) return lowCache.get(low);
    if (legacy && Object.hasOwn(ALIAS_META, low)) return ALIAS_META[low];
    return null;
  }

  function getAllMeta() {
    return [...buildCatalog().values()];
  }

  function getSupportCostInfo(meta) {
    let costMultiplier = 100;
    let spiritCost = 0;
    let loaded = false;
    try {
      const curve =
        typeof AtlasEngine !== "undefined" &&
        AtlasEngine.getGemCurve &&
        AtlasEngine.getGemCurve(meta.name);
      if (curve) {
        loaded = true;
        if (Number.isFinite(Number(curve.costMultiplier))) {
          costMultiplier = Number(curve.costMultiplier);
        }
        if (Number.isFinite(Number(curve.spiritCost))) {
          spiritCost = Number(curve.spiritCost);
        }
      }
    } catch {}
    // Fallback heuristic if gem-curves.json isn't loaded yet
    if (!loaded) {
      if (meta.req?.isPersistent || meta.tags?.includes("Persistent")) {
        spiritCost = meta.tier >= 3 ? 15 : 10;
      } else if (meta.effects && Object.keys(meta.effects).length > 0) {
        costMultiplier = 120;
      }
    }
    return { costMultiplier, spiritCost };
  }

  // CalcTools.lua evaluates postfix clauses. Remaining terms are alternatives.
  function matchesSkillTypes(tokens, types) {
    const stack = [];
    for (const token of tokens || []) {
      if (token === "NOT") stack.push(!stack.pop());
      else if (token === "AND" || token === "OR") {
        const right = stack.pop(), left = stack.pop();
        stack.push(token === "AND" ? left && right : left || right);
      } else stack.push(types.includes(token));
    }
    return stack.some(Boolean);
  }

  function supportsSkillTypes(active, support) {
    const types = active?.skillTypes;
    if (!types?.length || !support) return true;
    // CalcTools.lua tests exclusions against the summoning skill even
    // when the minion's own action supplies the required skill types.
    return !matchesSkillTypes(support.excludeSkillTypes, active.summonTypes || types) &&
      (!support.requireSkillTypes?.length || matchesSkillTypes(support.requireSkillTypes, types));
  }

  function activeCurve(name, getCurve) {
    const key = String(name || "").replace(/^(Companion|Soul Crystal):\s*\S.*$/i,"$1: {0}")
      .replace(/^cast on (?:freeze|shock|ignite)$/i,"Cast on Elemental Ailment")
      .replace(/^cast on crit$/i,"Cast on Critical");
    return getCurve(key,"active");
  }

  function getMetaSocketRule(curve) {
    const rule = curve?.additionalGrantedEffects?.find(e=>e.support);
    if (!rule) return null;
    const {id,requireSkillTypes=[],excludeSkillTypes=[],addSkillTypes=[]} = rule;
    const describe = types => types.some(t=>["AND","OR","NOT"].includes(t))
      ? types.join(" ")+" (postfix)" : types.join(" or ");
    const summary = "Requires "+(describe(requireSkillTypes) || "any skill")+
      (excludeSkillTypes.length ? ". Excludes "+describe(excludeSkillTypes) : "");
    return {id,requireSkillTypes,excludeSkillTypes,addSkillTypes,summary};
  }

  function canSocketActiveInMeta(active, gem) {
    const rule = getMetaSocketRule(active);
    return !!(rule && gem?.gemType!=="support" && gem?.skillTypes?.length && supportsSkillTypes(gem,rule));
  }

  // CalcActiveSkill.lua checks every granted effect independently.
  // Check a whole wave against the same types. Hourglass adds Cooldown,
  // which would otherwise suppress Hit and Run only in one socket order.
  function supportedTypes(target, links) {
    if (!target?.skillTypes?.length) return target;
    const types = new Set(target.skillTypes);
    const result = {...target,skillTypes:[...types]};
    while (true) {
      const size = types.size;
      for (const {gem} of links) {
        if (!gem?.addSkillTypes?.length || !supportsSkillTypes(result,gem)) continue;
        for (const type of gem.addSkillTypes) types.add(type);
      }
      if (types.size === size) return result;
      result.skillTypes = [...types];
    }
  }

  // Hard socket rules only. A support can be legal even if the advisor
  // cannot score it or the current rotation cannot meet its condition.
  function resolveLinks(build, getCurve, attributes, set, triggerIndex, eligibleSpell, maxLineage=1) {
    const used = {str:0,dex:0,int:0}, lineage = new Map(), issues = [], minions = [];
    const groups = (build.skills || []).map((group, idx) => {
      const details = build.skillDetails?.[idx], meta = build.skillMeta?.[idx];
      const triggerSocket = triggerIndex(group);
      const activeIndex = BuildEval.activeIndex(group,triggerSocket,getCurve);
      const primary = group[activeIndex];
      const active = activeCurve(primary,getCurve);
      const accepted = [], disabled = new Set((meta?.disabled || []).map(s => s.toLowerCase()));
      const reject = (link, code, status="illegal") => issues.push({ status, code, set, skillIdx:idx,
        skill:group[activeIndex], socket:link.i, name:link.name });
      if (details?.enabled === false || meta?.enabled === false || details?.gems?.[activeIndex]?.enabled===false) return accepted;
      const trigger = triggerSocket >= 0;
      const effects = active?.additionalGrantedEffects || [];
      const metaLink = getMetaSocketRule(active);
      const targets = [active,...effects.filter(effect=>!effect.support && effect.skillTypes.length)];
      const actor = AtlasBuildContext.minionTarget(primary,build,idx);
      if (actor) targets.push({...actor,summonTypes:active?.skillTypes});
      for (const [i,name] of group.entries()) {
        if (i === activeIndex || !name) continue;
        const gem = getCurve(name,"support"), socket = details?.gems?.[i];
        const link = { i, name, gem };
        const support = gem?.gemType === "support";
        // Disabled gems have no supportEffect in CalcSetup. In an overfull
        // import attribute the excess to the later enabled sockets.
        if (disabled.has(name.toLowerCase()) || socket?.enabled === false) continue;
        const color = support && gem.color;
        const over = Object.hasOwn(used,color) && 5 * ++used[color] > attributes[color];
        if (over) {
          // CalcSetup retains an imported minion support with an attribute
          // warning. New sockets still have to fit the available capacity.
          const imported=actor && build.source==="PoB 2" && socket?.skillId && socket.skillId===gem.grantedEffectId;
          reject(link,"over_capacity",imported?"warning":"illegal");
          if (!imported) continue;
        }
        if (!support) {
          const target = activeCurve(name,getCurve);
          const legal = metaLink ? canSocketActiveInMeta(active,target)
            : trigger ? eligibleSpell(primary,target) : !target;
          if (!legal) reject(link,"incompatible_skill_type");
          else {
            accepted.push({...link,gem:target});
            if (target) {
              const added = metaLink?.addSkillTypes || (trigger ? ["Triggered"] : []);
              targets.push({...target,skillTypes:[...new Set([...target.skillTypes,...added])]});
            }
          }
          continue;
        }
        if (gem.isLineage && lineage.get(gem.id) >= maxLineage) { reject(link,"duplicate_family"); continue; }
        const families = gem.gemFamily?.split(/,\s*/) || [];
        const conflicts = accepted.filter(other=>other.gem?.id === gem.id ||
          other.gem?.gemFamily?.split(/,\s*/).some(f=>families.includes(f)));
        // CalcSetup.addBestSupport prefers level, then quality for the
        // same effect. Different ranks sharing a family replace in order.
        const rank = j => Number(details?.gems?.[j]?.level || 1)*1000 + Number(details?.gems?.[j]?.quality || 0);
        if (conflicts.some(other=>other.gem.id === gem.id && rank(other.i) >= rank(i))) {
          reject(link,"duplicate_family");
          continue;
        }
        for (const other of conflicts) {
          reject(other,"duplicate_family");
          accepted.splice(accepted.indexOf(other),1);
        }
        accepted.push(link);
      }
      const typed = accepted.some(l=>l.gem?.addSkillTypes?.length)
        ? targets.map(target=>supportedTypes(target,accepted)) : targets;
      for (let i=accepted.length-1;i>=0;i--) {
        const link = accepted[i];
        if (link.gem?.gemType !== "support") continue;
        if (actor) link.minion = supportsSkillTypes(typed[typed.length-1],link.gem) ||
          (link.gem.requireSkillTypes?.some(t=>t==="CreatesMinion" || t==="Minion") && supportsSkillTypes(typed[0],link.gem));
        if (!typed.some(target=>supportsSkillTypes(target,link.gem))) {
          reject(link,"incompatible_skill_type");
          accepted.splice(i,1);
        }
      }
      if (actor && accepted.length) minions[idx]=AtlasBuildContext.minionSupports(accepted,actor);
      for (const {gem} of accepted) if (gem?.isLineage)
        lineage.set(gem.id,(lineage.get(gem.id) || 0)+1);
      return accepted;
    });
    return {groups,issues,used,minions};
  }

  function socketContext(build,idx,options={}) {
    const set = options.set || BuildEval.skillSet(build,idx);
    const opts = {...options,set,allowLockedWeaponFallback:true};
    const agg = options.agg || BuildEval.aggregate(build,opts);
    const defences = options.defences || BuildEval.evaluateDefences(build,agg,options.playstyle,opts);
    return {set,defences,extraLineage:agg.utility.extraLineage};
  }

  function lineageInUse(build,idx,name,options={}) {
    if (!build.skills.some((g,i)=>i!==idx && g.slice(1).includes(name))) return false;
    const {defences,extraLineage} = options.socketContext || socketContext(build,idx,options);
    const used = defences.links?.groups.filter((links,i)=>i!==idx && links.some(l=>l.name===name)).length || 0;
    return used >= 1+extraLineage;
  }

  function isCompatible(meta, skillProfile, build, skillGroupIndex = -1, opts = {}) {
    if (["Loyalty", "Romira's Requital", "Viridi's Lead"].includes(meta.name)) {
      if (!AtlasBuildContext.isCompanion(skillProfile.name)) return false;
      if (meta.name !== "Viridi's Lead" && ["Manifest Weapon", "Mist Raven"].includes(skillProfile.name)) return false;
    }
    const t = skillProfile.tags;
    if (t.isShapeshift && build?.gear) {
      const required = BuildEval.getSkillRequiredWeapons(skillProfile.name,skillProfile.desc,build);
      const weapon = BuildEval.getEquippedWeapon(build,opts.set || BuildEval.skillSet(build,skillGroupIndex),{allowLockedWeaponFallback:true});
      if (weapon.weaponIssue || weapon.isRealWeapon && !BuildEval.isWeaponCompatibleWithSkill(weapon.kind,required)) return false;
    }
    const descLow = (skillProfile.desc || "").toLowerCase();
    const r = meta.req;
    const x = meta.excl;

    // Exclude already linked (exact name or same support family) on this skill (unless replacing a specific support)
    const linked = (opts.ignoreLinked ? [] : (skillProfile.allSupports || skillProfile.supports || [])).filter(
      (s) => !opts.replacingName || s !== opts.replacingName,
    );
    if (linked.includes(meta.name)) return false;
    if (linked.some((s) => familyName(s) === meta.family)) return false;

    if (meta.isLineage && build?.skills && skillGroupIndex >= 0 &&
        lineageInUse(build,skillGroupIndex,meta.name,opts)) return false;

    // Unsupported niche archetype filters
    if (r.isUnsupportedSpecial || r.isBlocking || r.isOffering || r.isWall || r.isFissure || r.isPerfectTiming || r.isLeap || r.isInfusible || r.generatesCharges || r.hasLimit) {
      return false;
    }

    // Positive requirements
    if (r.anyOf && !r.anyOf.some((k) => t[k])) return false;
    for (let i = 0; i < REQ_TAG_KEYS.length; i++) {
      const key = REQ_TAG_KEYS[i];
      if (r[key] && !t[key]) return false;
    }
    if (r.dealsDamage && !t.isHit && !t.isDoT) return false;
    if (r.damageType) {
      const cap = r.damageType[0].toUpperCase() + r.damageType.slice(1);
      if (!skillProfile.gemTags.includes(cap) && (skillProfile.split[r.damageType] || 0) <= 0) {
        return false;
      }
    }

    // Exclusions
    for (let i = 0; i < EXCL_TAG_KEYS.length; i++) {
      const key = EXCL_TAG_KEYS[i];
      if (x[key] && t[key]) return false;
    }
    if (x.consumesFreeze && /consume.*freeze/i.test(descLow)) return false;
    if (x.consumesAilments && /consume.*ailment/i.test(descLow)) return false;
    if (x.consumesBrokenArmour && /consume.*broken armour/i.test(descLow)) return false;
    if (x.gainsCombo && /gain.*combo/i.test(descLow)) return false;
    if (x.consumesPowerCharges && /consume.*power charge/i.test(descLow)) return false;

    return true;
  }

  function extractTreeMechanics(build, agg) {
    const mechs = {};
    const add = (key, strength, reason) => {
      if (!mechs[key]) mechs[key] = { strength: 0, reasons: [] };
      mechs[key].strength += strength;
      if (reason && !mechs[key].reasons.includes(reason)) {
        mechs[key].reasons.push(reason);
      }
    };

    if (!agg?.offense) return mechs;
    const o = agg.offense;
    const d = agg.defence;
    const u = agg.utility;

    // From parsed numeric buckets
    if (o.freezeBuildup > 0) add("freeze", Math.min(35, o.freezeBuildup * 0.5), `+${o.freezeBuildup}% Freeze Buildup`);
    if (o.chillMag > 0) add("chill", Math.min(25, o.chillMag * 0.5), `+${o.chillMag}% Chill Magnitude`);
    if (o.igniteMag > 0 || o.flammabilityMag > 0)
      add("ignite", Math.min(35, (o.igniteMag + o.flammabilityMag) * 0.5), `+${o.igniteMag + o.flammabilityMag}% Ignite/Flammability`);
    if (o.shockMag > 0 || o.shockChance > 0)
      add("shock", Math.min(35, (o.shockMag + o.shockChance) * 0.4), `+${o.shockMag + o.shockChance}% Shock scaling`);
    if (o.bleedMag > 0 || o.bleedChance > 0)
      add("bleed", Math.min(35, (o.bleedMag + o.bleedChance) * 0.5), `+${o.bleedMag + o.bleedChance}% Bleed scaling`);
    if (o.poisonMag > 0 || o.poisonChance > 0)
      add("poison", Math.min(35, (o.poisonMag + o.poisonChance) * 0.5), `+${o.poisonMag + o.poisonChance}% Poison scaling`);
    if (o.armourBreak > 0) add("armourBreak", Math.min(30, o.armourBreak * 0.5), `+${o.armourBreak}% Armour Break`);
    if (o.stunBuildup > 0) add("stun", Math.min(30, o.stunBuildup * 0.5), `+${o.stunBuildup}% Stun Buildup`);

    const totalCrit = o.critChance + o.spellCritChance + o.attackCritChance + o.critDamage + o.spellCritDamage + o.attackCritDamage;
    if (totalCrit > 0) add("crit", Math.min(40, totalCrit * 0.25), `+${totalCrit}% Crit Chance/Bonus`);

    if (o.cold + o.attackCold + o.spellCold > 0) add("cold", 15, `+${o.cold + o.attackCold + o.spellCold}% Cold Damage`);
    if (o.fire + o.attackFire + o.spellFire > 0) add("fire", 15, `+${o.fire + o.attackFire + o.spellFire}% Fire Damage`);
    if (o.lightning + o.attackLightning + o.spellLightning > 0) add("lightning", 15, `+${o.lightning + o.attackLightning + o.spellLightning}% Lightning Damage`);
    if (o.physical + o.attackPhysical + o.meleePhysical > 0) add("physical", 15, `+${o.physical + o.attackPhysical + o.meleePhysical}% Physical Damage`);
    if (o.chaos + o.attackChaos + o.spellChaos > 0) add("chaos", 15, `+${o.chaos + o.attackChaos + o.spellChaos}% Chaos Damage`);
    if (u.aoe + u.attackAoe + u.spellAoe > 0) add("aoe", 14, `+${u.aoe + u.attackAoe + u.spellAoe}% AoE`);
    if (u.duration > 0) add("duration", 14, `+${u.duration}% Skill Duration`);
    if (u.maxRage > 0) add("rage", 20, `+${u.maxRage} Maximum Rage`);
    if (u.manaRegenRate + u.manaFlat > 40) add("mana", 12, `Mana investment (+${u.manaRegenRate}% regen)`);
    if (d.lifeLeech > 0) add("leech", 14, `+${d.lifeLeech}% Life Leech`);
    if (d.totalEsPct > 30) add("es", 12, `+${d.totalEsPct}% Energy Shield`);
    if (o.minion > 0) add("minion", 25, `+${o.minion}% Minion Damage`);
    if (o.channelling > 0) add("channelling", 20, `+${o.channelling}% Channelling Damage`);
    if (o.warcry > 0 || o.warcrySpeed > 0) add("warcry", 20, `Warcry passives`);
    if (u.cooldownRecovery > 0) add("cooldown", 14, `+${u.cooldownRecovery}% Cooldown Recovery`);

    const totalExtra = Object.values(o.extra).reduce((a, b) => a + b, 0) + Object.values(o.extraAttack).reduce((a, b) => a + b, 0) + Object.values(o.extraSpell).reduce((a, b) => a + b, 0);
    if (totalExtra > 0) add("extra", 22, `+${totalExtra}% Gain as Extra`);

    // Scan allocated notables (and all allocated node text) for mechanic keywords with concrete notable names!
    const patterns = [
      ["freeze", /freeze|frozen|shatter/i],
      ["chill", /\bchill/i],
      ["ignite", /ignite|flammability|burning/i],
      ["shock", /\bshock|electrocut/i],
      ["bleed", /bleed/i],
      ["poison", /poison/i],
      ["armourBreak", /armour break|break .*armour|broken armour/i],
      ["stun", /\bstun buildup|heavy stun/i],
      ["crit", /critical hit|critical damage|critical spell/i],
      ["rage", /\brage\b/i],
      ["combo", /\bcombo\b/i],
      ["power", /power charge/i],
      ["frenzy", /frenzy charge/i],
      ["endurance", /endurance charge/i],
      ["warcry", /warcry|warcries/i],
      ["impale", /impale/i],
      ["blind", /\bblind/i],
      ["herald", /\bherald\b/i],
      ["leech", /leech/i],
      ["minion", /minion/i],
      ["slam", /\bslam\b|aftershock/i],
      ["projectile", /projectile/i],
      ["channelling", /channelling/i],
      ["pen", /penetrates|exposure/i],
    ];

    for (const notable of agg.notables || []) {
      const text = [notable.name, ...(notable.stats || [])].join(" ");
      for (const [key, rx] of patterns) {
        if (rx.test(text)) {
          add(key, 12, `Notable: ${notable.name}`);
        }
      }
    }

    return mechs;
  }

  function detectAntiSynergies(meta, skillProfile, treeMechs, agg, baseEval, ctx = {}) {
    const shares = baseEval?.effectiveShares || {};
    const warnings = [];
    const conflicts = new Set(meta.conflicts || []);
    const o = agg.offense;
    const e = meta.effects || {};
    const build = ctx.build || null;
    const playstyle = ctx.playstyle || baseEval?.playstyle || null;

    // 1. Elemental Focus / Elemental Confluence vs Ailment pathing
    if (conflicts.has("noAilments")) {
      const ailmentHits = [];
      for (const k of ["freeze", "ignite", "shock", "chill"]) {
        if (treeMechs[k]) ailmentHits.push(`${k[0].toUpperCase() + k.slice(1)} (${treeMechs[k].reasons[0]})`);
      }
      if (ailmentHits.length) {
        warnings.push(`Blocks Elemental Ailments — conflicts with your tree's ${ailmentHits.slice(0, 2).join(" & ")}`);
      }
      const eleShare =
        (shares.fire || 0) +
        (shares.cold || 0) +
        (shares.lightning || 0);
      if (eleShare < 15) {
        warnings.push(`Skill has only ${eleShare.toFixed(0)}% Elemental share — Elemental Focus adds little damage`);
      }
    }

    // 2. Brutality vs Elemental/Chaos damage or conversion
    if (conflicts.has("lessElemental") &&
        (shares.fire + shares.cold + shares.lightning > 0 ||
          o.fire + o.cold + o.lightning + o.elemental > 0)) {
      warnings.push("50% less Elemental damage. Chaos damage is unaffected.");
    }
    if (conflicts.has("onlyPhysical")) {
      const nonPhysShare = 100 - (shares.physical || 0);
      if (nonPhysShare >= 15) {
        warnings.push(`Zeroes all Elemental/Chaos damage — loses ${nonPhysShare.toFixed(0)}% of ${skillProfile.name}'s current damage split`);
      }
      const eleTree = o.fire + o.cold + o.lightning + o.elemental + o.chaos + o.attackCold + o.attackFire + o.attackLightning + o.attackElemental;
      if (eleTree > 0) {
        warnings.push(`Wastes +${eleTree}% Elemental/Chaos Damage from your tree/gear`);
      }
      const extraNonPhys =
        o.extra.fire + o.extra.cold + o.extra.lightning + o.extra.chaos +
        o.extraAttack.fire + o.extraAttack.cold + o.extraAttack.lightning + o.extraAttack.chaos;
      if (extraNonPhys > 0) {
        warnings.push(`Disables +${extraNonPhys}% Gain as Extra Elemental/Chaos damage`);
      }
    }

    // 3. Controlled Destruction vs Crit pathing
    if (conflicts.has("noCrit") && treeMechs.crit) {
      warnings.push(`Prevents Critical Hits — conflicts with your Crit tree (${treeMechs.crit.reasons[0]})`);
    }

    // 4. Biting Frost consuming Freeze
    if (conflicts.has("consumesFreeze") && treeMechs.freeze && skillProfile.name === "Lunar Assault") {
      warnings.push(`Consumes Freeze on hit — better on a payoff skill than your primary Freeze applicator`);
    }

    // 5. Immolate preventing Ignite on Ignite tree
    if (conflicts.has("noIgnite") && treeMechs.ignite) {
      warnings.push(`Prevents this skill from Igniting — requires another Ignite source (${treeMechs.ignite.reasons[0]})`);
    }

    // 6. Exploit Weakness preventing Armour Break
    if (conflicts.has("noArmourBreak") && treeMechs.armourBreak) {
      warnings.push(`Cannot Break Armour itself — keep another Armour Break source in your rotation`);
    }

    // 7. Bloodlust / Bleed IV preventing Bleeding
    if (conflicts.has("noBleed") && treeMechs.bleed) {
      warnings.push(`Cannot inflict Bleeding itself — needs a separate Bleed applicator`);
    }

    // 8. DoT supports penalizing Hit damage when tree isn't invested in that DoT
    if (conflicts.has("lessHitDamage")) {
      const hasDotFocus =
        (meta.synergies.includes("ignite") && treeMechs.ignite) ||
        (meta.synergies.includes("poison") && treeMechs.poison) ||
        (meta.synergies.includes("bleed") && treeMechs.bleed);
      if (!hasDotFocus) {
        warnings.push(`Reduces Hit damage — your tree has minimal matching DoT investment`);
      }
    }

    // 9. Attunements penalizing active elements
    if (conflicts.has("lessFireLightning") && (shares.fire + shares.lightning >= 25)) {
      warnings.push(`Reduces Fire & Lightning damage (${(shares.fire + shares.lightning).toFixed(0)}% of skill share)`);
    }
    if (conflicts.has("lessColdLightning") && (shares.cold + shares.lightning >= 25)) {
      warnings.push(`Reduces Cold & Lightning damage (${(shares.cold + shares.lightning).toFixed(0)}% of skill share)`);
    }
    if (conflicts.has("lessColdFire") && (shares.cold + shares.fire >= 25)) {
      warnings.push(`Reduces Cold & Fire damage (${(shares.cold + shares.fire).toFixed(0)}% of skill share)`);
    }

    // 10. Hourglass / Cooldown-adding support on spammable skills
    if (conflicts.has("addsCooldown") && !skillProfile.tags.isCooldown) {
      warnings.push(`Adds a long Cooldown — hurts sustained DPS on spammable skills like ${skillProfile.name}`);
    }

    // 11. Rageforged I/II Rage economy sustain check (PoE 2 1.0: spends 10 Rage/use for 35% more)
    if (e.rageSpender && typeof BuildEval !== "undefined" && BuildEval.evaluateRageforgedSustain) {
      const sus = BuildEval.evaluateRageforgedSustain(
        build,
        skillProfile,
        meta,
        agg,
        playstyle,
        baseEval?.hitsPerSec || 1.5,
        { skillIdx: ctx.skillIdx },
      );
      if (sus.rageGenPerSec <= 0) {
        warnings.push(`Needs 10 Rage/use — no Rage generator found in build`);
      } else if (sus.rageGenPerSec < sus.rageBurnPerSec) {
        const upPct = Math.round(sus.triggerRatio * 100);
        warnings.push(
          `Unsustained Rage burn (${sus.rageBurnPerSec.toFixed(1)}/s vs ${sus.rageGenPerSec.toFixed(1)}/s gen — ${upPct}% uptime & drains Rage pool)`,
        );
      }
      if (sus.hasLunarBlessing) {
        warnings.push(`Conflicts with Lunar Blessing — Lunar Blessing spends all Rage to extend duration`);
      }
    }

    // 12. Charge-consuming supports (Ferocity, Potential, Abiding Hex, Jagged Ground, etc.) generator check
    const chargeType = e.chargeSpender?.type || e.consumesCharge || (e.requiresAnyCharge ? "any" : null);
    if (chargeType && typeof BuildEval !== "undefined" && BuildEval.detectChargeGenerators) {
      const gen = BuildEval.detectChargeGenerators(build, agg, playstyle);
      const st = playstyle?.states || {};
      if (chargeType === "any") {
        const hasPlaystyleCharge =
          (st.frenzyCharges || 0) > 0 || (st.powerCharges || 0) > 0 || (st.enduranceCharges || 0) > 0;
        if (!gen.any && !hasPlaystyleCharge) {
          warnings.push(`Requires active Charges — no Charge generator detected`);
        }
      } else {
        const stateKey =
          chargeType === "frenzy"
            ? "frenzyCharges"
            : chargeType === "power"
              ? "powerCharges"
              : "enduranceCharges";
        const label = chargeType[0].toUpperCase() + chargeType.slice(1);
        if (!gen[chargeType] && !(st[stateKey] > 0)) {
          warnings.push(`Consumes ${label} Charges — no ${label} Charge generator detected`);
        }
      }
    }

    return warnings;
  }

  const PRECOND_BADGE_LABELS = {
    armour_break: "Needs Armour Break",
    freeze: "Needs Freeze",
    cold_hit: "Needs Cold / Freeze",
    chill: "Needs Chill",
    shock: "Needs Shock",
    lightning_hit: "Needs Lightning / Shock",
    ignite: "Needs Ignite",
    fire_hit: "Needs Fire / Ignite",
    heavy_stun: "Needs Heavy Stun",
    stun_buildup: "Needs Stun Buildup",
    rage_gen: "Needs Rage",
    combo_gen: "Needs Combo",
    frenzy_gen: "Needs Frenzy Charges",
    power_gen: "Needs Power Charges",
    endurance_gen: "Needs Endurance Charges",
    any_charge: "Needs Charges",
    blind: "Needs Blind",
    daze: "Needs Daze",
    bleed: "Needs Bleed",
    poison: "Needs Poison",
    pin: "Needs Pin",
    maim: "Needs Maim",
    curse: "Needs Curse",
    mark: "Needs Mark",
    electrocute: "Needs Electrocute",
    exposure: "Needs Exposure",
  };

  const PRECOND_UNLOCK_STATE = {
    armour_break: ["enemyArmourBroken", true],
    freeze: ["enemyFrozen", true],
    cold_hit: ["enemyFrozen", true],
    chill: ["enemyChilled", true],
    shock: ["enemyShocked", true],
    lightning_hit: ["enemyShocked", true],
    ignite: ["enemyIgnited", true],
    fire_hit: ["enemyIgnited", true],
    heavy_stun: ["enemyStunned", true],
    stun_buildup: ["enemyStunned", true],
    blind: ["enemyBlinded", true],
    daze: ["enemyDazed", true],
    bleed: ["enemyBleeding", true],
    poison: ["enemyPoisoned", true],
    pin: ["enemyPinned", true],
    maim: ["enemyMaimed", true],
    curse: ["enemyCursed", true],
    mark: ["enemyMarked", true],
    electrocute: ["enemyElectrocuted", true],
    exposure: ["enemyExposed", true],
    rage_gen: ["rage", 20],
    frenzy_gen: ["frenzyCharges", 3],
    power_gen: ["powerCharges", 3],
    endurance_gen: ["enduranceCharges", 3],
    any_charge: ["powerCharges", 3],
    combo_gen: ["combo", 6],
  };

  const ENABLER_SUPPORT_CANDIDATES = {
    armour_break: ["Armour Break II", "Armour Break III", "Uruk's Smelting", "Corrosion"],
    rage_gen: ["Rage III", "Rage II", "Rage I", "Raging Cry"],
    bleed: ["Bleed III", "Bleed II", "Bleed I"],
    blind: ["Surprise Attack"],
    daze: ["Daze", "Opening Move", "Concussive Spells"],
    heavy_stun: ["Ruthless", "Brink II", "Brink I"],
    stun_buildup: ["Ruthless", "Brink II", "Brink I"],
    pin: ["Pin III", "Pin II", "Pin"],
    maim: ["Maim"],
    poison: ["Poison III", "Poison II", "Poison I"],
    endurance_gen: ["Armour Break II", "Enduring Impact II"],
    power_gen: ["Ailith's Chimes"],
    exposure: ["Cold Exposure", "Fire Exposure", "Lightning Exposure", "Exposing Cry"],
    electrocute: ["Electrocute"],
  };

  const PASSIVE_ENABLER_RX = {
    armour_break: /(?:break(?:s|ing)? armour equal to|hits break armour|fully breaks? armour)/i,
    blind: /(?:blind(?:s|ing)? .*on hit|in your presence are blinded)/i,
    daze: /(?:dazes on hit|hits daze)/i,
    rage_gen: /(?:gain \d+ rage on|regenerate \d+%? .*rage)/i,
    bleed: /chance to inflict bleeding/i,
    poison: /chance to poison/i,
    pin: /(?:builds? pin|chance to pin)/i,
    maim: /chance to maim/i,
  };

  function getEffectivePreconditions(meta) {
    if (!meta) return [];
    if (!meta._curvePrecondChecked && typeof AtlasEngine !== "undefined" && AtlasEngine.getGemCurve) {
      const curve = AtlasEngine.getGemCurve(meta.name);
      if (curve) {
        meta._curvePrecondChecked = true;
        if (!CURATED[meta.name]) {
          const detected = detectPreconditionsFromText(meta.name, meta.desc, null);
          if (detected.length) meta.preconditions = detected;
        }
      }
    }
    return Array.isArray(meta.preconditions) ? meta.preconditions : [];
  }

  function verifySupportPreconditions(build, skillIndexOrGroup, supportNameOrMeta, options = {}) {
    const meta =
      typeof supportNameOrMeta === "string"
        ? getMetaByName(supportNameOrMeta)
        : supportNameOrMeta;
    if (!meta) {
      return {
        support: String(supportNameOrMeta || ""),
        status: "ready",
        met: true,
        conditional: false,
        enabledBy: [],
        missing: [],
        missingIds: [],
        badgeLabel: "",
        detail: null,
      };
    }
    const preconds = getEffectivePreconditions(meta);
    if (!preconds.length) {
      return {
        support: meta.name,
        status: "ready",
        met: true,
        conditional: false,
        enabledBy: [],
        missing: [],
        missingIds: [],
        badgeLabel: "",
        detail: null,
      };
    }
    const skillIndex = typeof skillIndexOrGroup === "number" ? skillIndexOrGroup : (options.skillIdx ?? -1);
    const group =
      skillIndex >= 0 && Array.isArray(build?.skills)
        ? build.skills[skillIndex]
        : Array.isArray(skillIndexOrGroup)
          ? skillIndexOrGroup
          : build?.skills?.[0] || ["Generic Attack"];
    const ps = options.playstyle || (typeof BuildEval !== "undefined" && BuildEval.getPlaystyle ? BuildEval.getPlaystyle(build, options) : null);
    const evalOpts = { ...options, skillIdx: skillIndex, ...(ps ? { playstyle: ps, usePlaystyle: true } : {}) };
    const agg = options.agg || (typeof BuildEval !== "undefined" ? BuildEval.aggregate(build, evalOpts) : null);
    const prof = options.prof || (typeof BuildEval !== "undefined" ? BuildEval.deriveSkillProfile(group, build, agg, options.overrides) : null);
    const precondSources =
      options._precondSources ||
      (typeof BuildEval !== "undefined" && BuildEval.detectBuildPreconditionSources
        ? BuildEval.detectBuildPreconditionSources(build, { ...evalOpts, agg, playstyle: ps })
        : null);

    // Special unified integration for Rageforged I/II (burn vs gen + pool drain from PR #23)
    if (meta.effects?.rageSpender && typeof BuildEval !== "undefined" && BuildEval.evaluateRageforgedSustain) {
      const baseHps = options.hitsPerSec || options.baseEval?.hitsPerSec || 1.5;
      const sus = BuildEval.evaluateRageforgedSustain(build, prof, meta, agg, ps, baseHps, { skillIdx: skillIndex });
      const manualRage = Boolean(ps?.manualOverrides?.rage && (ps?.states?.rage || 0) >= 10);
      const genLabels = precondSources?.sources?.rage_gen || [];
      if (sus.rageGenPerSec <= 0 && !manualRage) {
        return {
          support: meta.name,
          status: "needs_enabler",
          met: false,
          conditional: true,
          enabledBy: [],
          missing: ["Rage generator"],
          missingIds: ["rage_gen"],
          badgeLabel: "Needs Rage",
          detail: "Needs 10 Rage/use — no Rage generator in build",
        };
      }
      if (sus.rageGenPerSec > 0 && sus.rageGenPerSec < sus.rageBurnPerSec) {
        const upPct = Math.round(sus.triggerRatio * 100);
        return {
          support: meta.name,
          status: "partial",
          met: true,
          conditional: true,
          enabledBy: genLabels.length ? genLabels.slice(0, 2) : [`Rage gen (${sus.rageGenPerSec.toFixed(1)}/s)`],
          missing: [],
          missingIds: [],
          badgeLabel: `Partial Rage (${upPct}%)`,
          detail: `${upPct}% uptime (${sus.rageGenPerSec.toFixed(1)}/s gen vs ${sus.rageBurnPerSec.toFixed(1)}/s burn)`,
        };
      }
      return {
        support: meta.name,
        status: "ready",
        met: true,
        conditional: true,
        enabledBy: genLabels.length ? genLabels.slice(0, 2) : ["Manual Playstyle override"],
        missing: [],
        missingIds: [],
        badgeLabel: "",
        detail: null,
      };
    }

    const res =
      typeof BuildEval !== "undefined" && BuildEval.isSupportPreconditionMet
        ? BuildEval.isSupportPreconditionMet(meta, build, prof, agg, ps, {
            ...evalOpts,
            _precondSources: precondSources,
          })
        : { met: true, status: "ready", enabledBy: [], missing: [], missingIds: [] };

    const firstMiss = res.missingIds[0] || "";
    const badgeLabel = res.met ? "" : PRECOND_BADGE_LABELS[firstMiss] || `Needs ${res.missing[0] || "Enabler"}`;
    return {
      support: meta.name,
      status: res.status,
      met: res.met,
      conditional: true,
      enabledBy: res.enabledBy || [],
      missing: res.missing || [],
      missingIds: res.missingIds || [],
      badgeLabel,
      detail: null,
    };
  }

  function findNearbyPassiveEnabler(build, missingId, maxHops = 4) {
    const rx = PASSIVE_ENABLER_RX[missingId];
    if (!rx || typeof N === "undefined" || !Array.isArray(build?.ids) || !build.ids.length) return null;
    const starts = Object.values(N).filter((n) => n.k === "start" && n.c?.includes(build.cls)).map((n) => n.id);
    const paths = AtlasTreeRules.allocationPaths(build, N, starts, "shared", false, null, maxHops);
    let best = null;
    for (const [nodeId, path] of paths) {
      const node = N[nodeId];
      if (node.k !== "big" && node.k !== "key") continue;
      const [name, lines] = node.v?.[build.cls] || node.d;
      const text = lines.join(" ; ");
      if (rx.test(text) && !/reduced armour break|cannot break/i.test(text)) {
        if (!best || path.length < best.points) best = { nodeId, name, path, points: path.length };
      }
    }
    return best;
  }

  function findEnablerRecipe(build, skillIndexOrGroup, supportNameOrMeta, options = {}) {
    const meta =
      typeof supportNameOrMeta === "string"
        ? getMetaByName(supportNameOrMeta)
        : supportNameOrMeta;
    if (!meta || typeof BuildEval === "undefined") {
      return {
        viable: false,
        recipeText: "Not viable on this build",
        slotsUsed: 0,
        passivePointsUsed: 0,
        rawPackageDpsPct: 0,
        baselineGenericDpsPct: 0,
        netVsSimpleLinksPct: 0,
        worthUnlocking: false,
      };
    }

    const skillIndex = typeof skillIndexOrGroup === "number" ? skillIndexOrGroup : (options.skillIdx ?? 0);
    const skills = Array.isArray(build?.skills) ? build.skills : [];
    const targetGroup = skills[skillIndex] || (Array.isArray(skillIndexOrGroup) ? skillIndexOrGroup : ["Generic Attack"]);
    const ps = options.playstyle || BuildEval.getPlaystyle(build, options);
    const evalOpts = { ...options, skillIdx: skillIndex, playstyle: ps, usePlaystyle: true };
    const agg = options.agg || BuildEval.aggregate(build, evalOpts);
    const prof = options.prof || BuildEval.deriveSkillProfile(targetGroup, build, agg, options.overrides);
    const precondSources =
      options._precondSources ||
      BuildEval.detectBuildPreconditionSources(build, { ...evalOpts, agg, playstyle: ps });

    const verification =
      options._verification ||
      verifySupportPreconditions(build, skillIndex, meta, {
        ...evalOpts,
        agg,
        prof,
        _precondSources: precondSources,
      });

    if (verification.met) {
      return {
        viable: true,
        alreadyReady: true,
        recipeText: verification.enabledBy.length ? `Already enabled by ${verification.enabledBy[0]}` : "Ready now",
        slotsUsed: 1,
        passivePointsUsed: 0,
        rawPackageDpsPct: 0,
        baselineGenericDpsPct: 0,
        netVsSimpleLinksPct: 0,
        worthUnlocking: true,
      };
    }

    const missingId = verification.missingIds[0] || "";
    const conflicts = new Set(meta.conflicts || []);
    const onlyPhys = (prof.supportEffects || []).some((s) => s.effects?.onlyPhysical);
    const mech = agg.mechanics || {};

    // Honest non-viability checks: elemental ailment payoffs on builds with 0% of that element
    if (missingId === "freeze" || missingId === "cold_hit" || missingId === "chill") {
      const hasAnyCold = (precondSources.sources.cold_hit || []).length > 0;
      if (!hasAnyCold || onlyPhys || mech.avatarOfFire) {
        return {
          viable: false,
          missingId,
          missingLabel: verification.missing[0] || "Cold damage / Freeze source",
          recipeText: "Not viable on this build — no Cold damage / Freeze source (requires build pivot)",
          slotsUsed: 0,
          passivePointsUsed: 0,
          rawPackageDpsPct: 0,
          baselineGenericDpsPct: 0,
          netVsSimpleLinksPct: 0,
          worthUnlocking: false,
        };
      }
    }
    if (missingId === "ignite" || missingId === "fire_hit") {
      const hasAnyFire = (precondSources.sources.fire_hit || []).length > 0;
      if (!hasAnyFire || onlyPhys) {
        return {
          viable: false,
          missingId,
          missingLabel: verification.missing[0] || "Fire damage / Ignite source",
          recipeText: "Not viable on this build — no Fire damage / Ignite source (requires build pivot)",
          slotsUsed: 0,
          passivePointsUsed: 0,
          rawPackageDpsPct: 0,
          baselineGenericDpsPct: 0,
          netVsSimpleLinksPct: 0,
          worthUnlocking: false,
        };
      }
    }
    if (missingId === "shock" || missingId === "lightning_hit" || missingId === "electrocute") {
      const hasAnyLight = (precondSources.sources.lightning_hit || []).length > 0;
      if (!hasAnyLight || onlyPhys || mech.avatarOfFire) {
        return {
          viable: false,
          missingId,
          missingLabel: verification.missing[0] || "Lightning damage / Shock source",
          recipeText: "Not viable on this build — no Lightning damage / Shock source (requires build pivot)",
          slotsUsed: 0,
          passivePointsUsed: 0,
          rawPackageDpsPct: 0,
          baselineGenericDpsPct: 0,
          netVsSimpleLinksPct: 0,
          worthUnlocking: false,
        };
      }
    }
    if (missingId === "frenzy_gen" || missingId === "curse" || missingId === "mark" || missingId === "combo_gen" || missingId === "any_charge") {
      return {
        viable: false,
        missingId,
        missingLabel: verification.missing[0] || missingId,
        recipeText: `Not viable on this build — requires ${verification.missing[0] || missingId}`,
        slotsUsed: 0,
        passivePointsUsed: 0,
        rawPackageDpsPct: 0,
        baselineGenericDpsPct: 0,
        netVsSimpleLinksPct: 0,
        worthUnlocking: false,
      };
    }

    // Collect candidate unlock recipes: (A) Enabler support on compatible skill, (B) Nearby passive notable <= 4 hops
    const recipes = [];
    const mustUseOtherSkill =
      (missingId === "armour_break" && conflicts.has("noArmourBreak")) ||
      (missingId === "ignite" && conflicts.has("noIgnite")) ||
      (missingId === "bleed" && conflicts.has("noBleed")) ||
      (missingId === "blind" && conflicts.has("noBlind"));

    const enablerNames = ENABLER_SUPPORT_CANDIDATES[missingId] || [];
    if (enablerNames.length) {
      // Score candidate skills for slotting the enabler support
      const skillOrder = [];
      for (let gi = 0; gi < skills.length; gi++) {
        if (mustUseOtherSkill && gi === skillIndex) continue;
        const g = skills[gi];
        if (!Array.isArray(g) || !g[0]) continue;
        const role = BuildEval.classifySkillRole(g);
        if (role.isBuffLike && missingId !== "rage_gen") continue;
        const gProf = gi === skillIndex ? prof : BuildEval.deriveSkillProfile(g, build, agg);
        const gSkSrc = precondSources.bySkill?.[gi];
        // Physical enablers need physical hit on the enabler skill
        if (["armour_break", "bleed", "pin", "daze"].includes(missingId) && gSkSrc && !gSkSrc.physical_hit) continue;
        if (missingId === "poison" && gSkSrc && !gSkSrc.physical_hit && (gProf.split.chaos || 0) <= 0) continue;
        skillOrder.push({ idx: gi, grp: g, prof: gProf, openSockets: Math.max(0, 5 - (g.length - 1)) });
      }
      // Prefer other skills first when available (so we don't crowd the primary skill), with open sockets
      skillOrder.sort((a, b) => {
        const aOther = a.idx !== skillIndex ? 1 : 0;
        const bOther = b.idx !== skillIndex ? 1 : 0;
        return bOther - aOther || b.openSockets - a.openSockets || a.idx - b.idx;
      });
      for (const sk of skillOrder) {
        for (const enName of enablerNames) {
          const enMeta = getMetaByName(enName);
          if (!enMeta) continue;
          if (enName === "Corrosion" && (precondSources.sources.poison || []).length === 0) continue;
          if (!isCompatible(enMeta, sk.prof, build, sk.idx)) continue;
          recipes.push({
            kind: "support",
            enablerSupport: enMeta.name,
            enablerMeta: enMeta,
            enablerSkillIdx: sk.idx,
            enablerSkillName: sk.grp[0],
            slotsUsed: 2,
            passivePointsUsed: 0,
            passiveNode: null,
          });
          break; // Best compatible enabler support for this skill
        }
        if (recipes.length >= 2) break;
      }
    }

    const nearbyPassive = findNearbyPassiveEnabler(build, missingId, 4);
    if (nearbyPassive) {
      recipes.push({
        kind: "passive",
        enablerSupport: null,
        enablerMeta: null,
        enablerSkillIdx: -1,
        enablerSkillName: null,
        slotsUsed: 1,
        passivePointsUsed: nearbyPassive.points,
        passiveNode: nearbyPassive,
      });
    }

    if (!recipes.length) {
      return {
        viable: false,
        missingId,
        missingLabel: verification.missing[0] || missingId,
        recipeText: `Not viable on this build — no compatible ${verification.missing[0] || missingId} enabler found`,
        slotsUsed: 0,
        passivePointsUsed: 0,
        rawPackageDpsPct: 0,
        baselineGenericDpsPct: 0,
        netVsSimpleLinksPct: 0,
        worthUnlocking: false,
      };
    }

    // Build Ready-Now unconditional baseline support pool for apples-to-apples K-slot opportunity-cost comparison
    const readyPool = Array.isArray(options._readySupports)
      ? options._readySupports
      : getTopReadyUnconditionalSupports(build, skillIndex, { ...evalOpts, agg, prof, _precondSources: precondSources });

    const cloneForSim = (srcBuild) => ({
      ...srcBuild,
      ids: Array.isArray(srcBuild.ids) ? srcBuild.ids.slice() : [],
      skills: (srcBuild.skills || []).map((g) => (Array.isArray(g) ? g.slice() : g)),
    });

    const rotWeights = new Map((ps.rotation || []).map((r) => [r.skillIdx, r.weight]));
    const evalMetric = (simBuild, simPs, useRot) => {
      if (useRot) {
        const r = BuildEval.evaluateRotation(simBuild, {
          source: options.source || "combined",
          set: options.set || agg.set || "I",
          playstyle: simPs,
          usePlaystyle: true,
          gemLevel: options.gemLevel,
        });
        return r.dpsRaw || 0;
      }
      const ev = BuildEval.evaluateSkill(simBuild, simBuild.skills[skillIndex] || targetGroup, {
        source: options.source || "combined",
        set: options.set || agg.set || "I",
        skillIdx: skillIndex,
        playstyle: simPs,
        usePlaystyle: true,
        gemLevel: options.gemLevel,
      });
      return ev.dpsRaw || 0;
    };

    const baseSkillDps = options.baseEval?.dpsRaw || evalMetric(build, ps, false);
    const baseRotDps =
      options._baseRotDps ||
      BuildEval.evaluateRotation(build, {
        source: options.source || "combined",
        set: options.set || agg.set || "I",
        playstyle: ps,
        usePlaystyle: true,
        gemLevel: options.gemLevel,
      }).dpsRaw ||
      baseSkillDps;

    const unlockStatePair = PRECOND_UNLOCK_STATE[missingId] || null;
    let bestOutcome = null;

    for (const rec of recipes) {
      const enablerInRot = rec.kind === "support" && rec.enablerSkillIdx !== skillIndex && (rotWeights.get(rec.enablerSkillIdx) || 0) > 0;
      const useRot = enablerInRot;
      const baseDps = useRot ? baseRotDps : baseSkillDps;
      if (baseDps <= 0) continue;

      // 1. Evaluate Unlock Recipe Package
      const simUnlock = cloneForSim(build);
      if (simUnlock.skills[skillIndex]) {
        simUnlock.skills[skillIndex].push(meta.name);
      }
      if (rec.kind === "support" && rec.enablerSupport && simUnlock.skills[rec.enablerSkillIdx]) {
        simUnlock.skills[rec.enablerSkillIdx].push(rec.enablerSupport);
      }
      if (rec.kind === "passive" && rec.passiveNode?.path?.length) {
        const idSet = new Set(simUnlock.ids);
        for (const nid of rec.passiveNode.path) idSet.add(nid);
        simUnlock.ids = [...idSet];
      }
      const unlockPs = BuildEval.normalizePlaystyle(ps, simUnlock);
      if (unlockStatePair) {
        const [stKey, stVal] = unlockStatePair;
        unlockPs.states[stKey] = stVal;
      }
      const unlockDps = evalMetric(simUnlock, unlockPs, useRot);
      const rawPackageDpsPct = +((unlockDps / baseDps - 1) * 100).toFixed(1);

      // 2. Evaluate Baseline: fill those EXACT SAME K support slots with top Ready-Now simple supports!
      const simBase = cloneForSim(build);
      const baselineSupports = [];
      if (useRot && rec.kind === "support" && rec.enablerSkillIdx !== skillIndex) {
        // 1 Ready-Now support on targetSkill + 1 Ready-Now support on enablerSkill
        if (readyPool[0] && simBase.skills[skillIndex]) {
          simBase.skills[skillIndex].push(readyPool[0].name);
          baselineSupports.push(`${readyPool[0].name} (on ${targetGroup[0]})`);
        }
        const enReady = getTopReadyUnconditionalSupports(build, rec.enablerSkillIdx, {
          ...evalOpts,
          skillIdx: rec.enablerSkillIdx,
          agg,
          _precondSources: precondSources,
          limit: 2,
        });
        const pickEn = enReady.find((x) => !x.isLineage || x.name !== readyPool[0]?.name) || enReady[0];
        if (pickEn && simBase.skills[rec.enablerSkillIdx]) {
          simBase.skills[rec.enablerSkillIdx].push(pickEn.name);
          baselineSupports.push(`${pickEn.name} (on ${rec.enablerSkillName})`);
        }
      } else {
        // Fill K slots on targetSkill with top K Ready-Now supports (distinct families)
        const chosenFams = new Set();
        for (const cand of readyPool) {
          if (chosenFams.has(cand.family)) continue;
          if (baselineSupports.length >= rec.slotsUsed) break;
          chosenFams.add(cand.family);
          if (simBase.skills[skillIndex]) simBase.skills[skillIndex].push(cand.name);
          baselineSupports.push(cand.name);
        }
      }
      const baselineDps = evalMetric(simBase, ps, useRot);
      const baselineGenericDpsPct = +((baselineDps / baseDps - 1) * 100).toFixed(1);

      // Exact multiplicative slot opportunity-cost ratio: ((1 + raw/100) / (1 + base/100) - 1) * 100
      const netVsSimpleLinksPct = +(
        ((1 + rawPackageDpsPct / 100) / Math.max(0.01, 1 + baselineGenericDpsPct / 100) - 1) *
        100
      ).toFixed(1);
      const worthUnlocking = netVsSimpleLinksPct > 2;
      const signed = (v) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(1)}%`;
      const verdictTag = worthUnlocking ? "net win!" : "skip";
      const slotsWord = `${rec.slotsUsed} slot${rec.slotsUsed === 1 ? "" : "s"}`;
      const simpleWord = `${rec.slotsUsed} simple support${rec.slotsUsed === 1 ? "" : "s"}`;
      const recipeHead =
        rec.kind === "passive"
          ? `Unlock via ${rec.passiveNode.name} (${rec.passivePointsUsed} pt${rec.passivePointsUsed === 1 ? "" : "s"}) + ${meta.name} (${slotsWord})`
          : rec.enablerSkillIdx === skillIndex
            ? `Unlock via ${rec.enablerSupport} + ${meta.name} (${slotsWord})`
            : `Unlock via ${rec.enablerSupport} (on ${rec.enablerSkillName}) + ${meta.name} (${slotsWord})`;
      const recipeText =
        `${recipeHead}: ${signed(rawPackageDpsPct)} raw vs ${signed(baselineGenericDpsPct)} from ${simpleWord} (${signed(netVsSimpleLinksPct)} net — ${verdictTag})`;

      const outcome = {
        viable: true,
        kind: rec.kind,
        missingId,
        missingLabel: verification.missing[0] || missingId,
        enablerSupport: rec.enablerSupport,
        enablerSkillIdx: rec.enablerSkillIdx,
        enablerSkillName: rec.enablerSkillName,
        passiveNode: rec.passiveNode,
        slotsUsed: rec.slotsUsed,
        passivePointsUsed: rec.passivePointsUsed,
        rawPackageDpsPct,
        baselineGenericDpsPct,
        netVsSimpleLinksPct,
        worthUnlocking,
        baselineSupports,
        recipeText,
      };
      if (!bestOutcome || outcome.netVsSimpleLinksPct > bestOutcome.netVsSimpleLinksPct) {
        bestOutcome = outcome;
      }
    }

    return (
      bestOutcome || {
        viable: false,
        missingId,
        missingLabel: verification.missing[0] || missingId,
        recipeText: "Not viable on this build",
        slotsUsed: 0,
        passivePointsUsed: 0,
        rawPackageDpsPct: 0,
        baselineGenericDpsPct: 0,
        netVsSimpleLinksPct: 0,
        worthUnlocking: false,
      }
    );
  }

  function getTopReadyUnconditionalSupports(build, skillIdx, options = {}) {
    const group = build?.skills?.[skillIdx];
    if (!group || !group.length || typeof BuildEval === "undefined") return [];
    const ps = options.playstyle || BuildEval.getPlaystyle(build, options);
    const evalOpts = { ...options, skillIdx, playstyle: ps, usePlaystyle: true };
    const agg = options.agg || BuildEval.aggregate(build, evalOpts);
    const prof = options.prof || BuildEval.deriveSkillProfile(group, build, agg);
    const baseEval = options.baseEval || BuildEval.evaluateSkill(build, prof, { ...evalOpts, agg });
    const precondSources = options._precondSources || BuildEval.detectBuildPreconditionSources(build, { ...evalOpts, agg, playstyle: ps });
    const treeMechs = extractTreeMechanics(build, agg);
    const allSupports = getAllMeta();
    const out = [];
    for (const meta of allSupports) {
      if (meta.modeled === "synergy") continue;
      if (!isCompatible(meta, prof, build, skillIdx)) continue;
      const pre = verifySupportPreconditions(build, skillIdx, meta, {
        ...evalOpts,
        agg,
        prof,
        baseEval,
        _precondSources: precondSources,
      });
      if (pre.status !== "ready") continue;
      const warnings = detectAntiSynergies(meta, prof, treeMechs, agg, baseEval, {
        build,
        playstyle: ps,
        skillIdx,
      });
      if (warnings.length) continue;
      const simEval = BuildEval.evaluateSkill(build, prof, {
        ...evalOpts,
        agg,
        extraSupport: meta,
        _precondSources: precondSources,
      });
      const dpsGainPct = baseEval.dpsRaw > 0 ? +((simEval.dpsRaw / baseEval.dpsRaw - 1) * 100).toFixed(1) : 0;
      if (dpsGainPct <= 0) continue;
      out.push({ name: meta.name, family: meta.family, isLineage: meta.isLineage, dpsGainPct, meta });
    }
    out.sort((a, b) => b.dpsGainPct - a.dpsGainPct || a.name.localeCompare(b.name));
    const seen = new Set();
    const dedup = [];
    const lim = options.limit || 4;
    for (const item of out) {
      if (seen.has(item.family)) continue;
      seen.add(item.family);
      dedup.push(item);
      if (dedup.length >= lim) break;
    }
    return dedup;
  }

  function auditLinkedSupports(build, skillIndexOrGroup, options = {}) {
    const skillIndex = typeof skillIndexOrGroup === "number" ? skillIndexOrGroup : -1;
    const group =
      skillIndex >= 0
        ? build?.skills?.[skillIndex]
        : skillIndexOrGroup;
    if (!group || group.length < 2) return [];
    const ps = options.playstyle || (typeof BuildEval.getPlaystyle === "function" ? BuildEval.getPlaystyle(build, options) : null);
    const evalOpts = { ...options, skillIdx: skillIndex >= 0 ? skillIndex : options.skillIdx, ...(ps ? { playstyle: ps, usePlaystyle: true } : {}) };
    const agg = options.agg || BuildEval.aggregate(build, evalOpts);
    const prof = BuildEval.deriveSkillProfile(group, build, agg, options.overrides);
    const precondSources =
      options._precondSources ||
      (BuildEval.detectBuildPreconditionSources
        ? BuildEval.detectBuildPreconditionSources(build, { ...evalOpts, agg, playstyle: ps })
        : null);
    const baseEval = BuildEval.evaluateSkill(build, prof, { ...evalOpts, agg, _precondSources: precondSources });
    const treeMechs = extractTreeMechanics(build, agg);

    const out = [];
    for (const supName of group.slice(1)) {
      const meta = getMetaByName(supName, true);
      if (!meta) continue;
      const warnings = detectAntiSynergies(meta, prof, treeMechs, agg, baseEval, {
        build,
        playstyle: baseEval.playstyle,
        skillIdx: skillIndex >= 0 ? skillIndex : options.skillIdx,
      });
      const pre = verifySupportPreconditions(build, skillIndex >= 0 ? skillIndex : group, meta, {
        ...evalOpts,
        agg,
        prof,
        baseEval,
        _precondSources: precondSources,
      });
      if (pre.status === "needs_enabler" && !warnings.some((w) => /needs |no .*generator|no .*source/i.test(w))) {
        warnings.unshift(`${pre.badgeLabel} — missing ${pre.missing.join(", ")} (0% conditional bonus)`);
      }
      if (warnings.length) out.push({ support: supName, warnings, precondition: pre });
    }
    return out;
  }

  function recommendForSkill(build, skillIndexOrGroup, options = {}) {
    const skillIndex = typeof skillIndexOrGroup === "number" ? skillIndexOrGroup : -1;
    const group =
      skillIndex >= 0 ? build?.skills?.[skillIndex] : skillIndexOrGroup;
    if (!group || !group.length) {
      return { profile: null, recommendations: [], unlockableRecommendations: [], treeMechs: {} };
    }

    const usePs = options.usePlaystyle !== false && typeof BuildEval.getPlaystyle === "function";
    const ps = usePs ? (options.playstyle || BuildEval.getPlaystyle(build, options)) : null;
    const evalOpts = {
      ...options,
      skillIdx: skillIndex >= 0 ? skillIndex : options.skillIdx,
      ...(ps ? { playstyle: ps, usePlaystyle: true } : {}),
    };
    const agg = options.agg || BuildEval.aggregate(build, evalOpts);
    const prof = BuildEval.deriveSkillProfile(group, build, agg, options.overrides);
    const precondSources =
      options._precondSources ||
      (BuildEval.detectBuildPreconditionSources
        ? BuildEval.detectBuildPreconditionSources(build, { ...evalOpts, agg, playstyle: ps })
        : null);
    const baseEval = BuildEval.evaluateSkill(build, prof, { ...evalOpts, agg, _precondSources: precondSources });
    const treeMechs = extractTreeMechanics(build, agg);
    const allSupports = getAllMeta();
    const limit = options.limit || 8;
    const includeAntiSynergy = !!options.includeAntiSynergy;
    const includeAll = !!options.includeAll;
    const includeNeedsEnabler = !!options.includeNeedsEnabler;

    const readyScored = [];
    const unlockableCandidates = [];
    const allScored = [];

    for (const meta of allSupports) {
      const compat = isCompatible(meta, prof, build, skillIndex,evalOpts);
      if (!compat && !includeAll) continue;

      const precond = verifySupportPreconditions(build, skillIndex >= 0 ? skillIndex : group, meta, {
        ...evalOpts,
        agg,
        prof,
        baseEval,
        _precondSources: precondSources,
      });

      // Simulate exact live DPS delta using BuildEval on top of current tree + gear + playstyle + existing links
      // CRITICAL ENGINE RULE: needs_enabler supports evaluate to 0% conditional bonus standalone!
      let dpsGainPct = 0;
      let dpsDelta = 0;
      if (compat && meta.modeled !== "synergy" && baseEval.dpsRaw > 0) {
        if (precond.status !== "needs_enabler") {
          const simEval = BuildEval.evaluateSkill(build, prof, {
            ...evalOpts,
            agg,
            extraSupport: meta,
            _precondSources: precondSources,
          });
          dpsDelta = Math.round(simEval.dpsRaw - baseEval.dpsRaw);
          dpsGainPct = +((simEval.dpsRaw / baseEval.dpsRaw - 1) * 100).toFixed(1);
        }
      }

      const costInfo = getSupportCostInfo(meta);

      // Tree mechanic synergy matching with concrete reasons
      let synergyScore = 0;
      const fitReasons = [];
      for (const syn of meta.synergies) {
        if (treeMechs[syn]) {
          const weight = ["attack", "spell", "melee"].includes(syn) ? 0.3 : 0.7;
          synergyScore += Math.min(18, treeMechs[syn].strength * weight);
          for (const reason of treeMechs[syn].reasons.slice(0, 2)) {
            if (!fitReasons.includes(reason)) fitReasons.push(reason);
          }
        }
      }

      // Diminishing-return awareness: when tree already stacks heavy % increased, highlight multiplicative scaling!
      if (baseEval.effectiveIncreased >= 120 && dpsGainPct >= 12) {
        const incRounded = Math.round(baseEval.effectiveIncreased);
        if (meta.effects.moreAttackSpeed || meta.effects.moreCastSpeed) {
          fitReasons.unshift(`Multiplies +${incRounded}% inc. dmg`);
        } else if (meta.effects.penElemental || meta.effects.penFire || meta.effects.penCold || meta.effects.penLightning || meta.effects.exposureCold || meta.effects.exposureFire || meta.effects.exposureLightning) {
          fitReasons.unshift(`Pen multiplies +${incRounded}% inc. dmg`);
        } else if (meta.effects.extraCold || meta.effects.extraFire || meta.effects.extraLightning || meta.effects.extraChaos) {
          fitReasons.unshift(`Extra scales w/ +${incRounded}% inc.`);
        } else if (meta.effects.moreAll || meta.effects.moreElemental || meta.effects.morePhysical || meta.effects.moreMelee || meta.effects.moreSpell || meta.effects.moreArea) {
          fitReasons.unshift(`More × on +${incRounded}% inc. dmg`);
        }
      }

      // Check anti-synergies
      const warnings = detectAntiSynergies(meta, prof, treeMechs, agg, baseEval, {
        build,
        playstyle: ps || baseEval.playstyle,
        skillIdx: skillIndex >= 0 ? skillIndex : options.skillIdx,
      });
      if (!compat) {
        warnings.unshift(`Incompatible with ${prof.name}`);
      }

      // Estimate potential upside magnitude for sorting Tier 2 unlockable candidates
      const eff = meta.effects || {};
      const potentialMag =
        (eff.moreAll || 0) +
        (eff.moreMelee || 0) +
        (eff.moreAttack || 0) +
        (eff.moreSpell || 0) +
        (eff.morePhysical || 0) +
        (eff.moreElemental || 0) +
        (eff.extraCold || 0) +
        (eff.extraFire || 0) +
        (eff.extraLightning || 0) +
        (eff.extraPhysical || 0) +
        (eff.rageSpender?.moreDmg || 0) +
        (eff.chargeSpender?.moreSpeed || 0) +
        (eff.chargeSpender?.moreCritChance ? eff.chargeSpender.moreCritChance * 0.4 : 0) +
        (eff.blindConditionalCritChance ? 22 : 0) +
        (eff.morePerCombo ? eff.morePerCombo * 5 : 0);

      // Compute composite ranking score
      let score = dpsGainPct * 2.2 + Math.min(35, synergyScore);
      if (meta.modeled === "numeric") score += 4;
      if (meta.isLineage) score -= 2;
      if (warnings.length) score -= warnings.length * 45;
      if (!compat) score -= 120;
      if (precond.status === "needs_enabler") score -= 80;

      const entry = {
        meta,
        name: meta.name,
        family: meta.family,
        gemIndex: meta.gemIndex,
        tier: meta.tier,
        isLineage: meta.isLineage,
        compatible: compat,
        modeled: meta.modeled,
        dpsGainPct,
        dpsDelta,
        costMultiplier: costInfo.costMultiplier,
        spiritCost: costInfo.spiritCost,
        synergyScore: +synergyScore.toFixed(1),
        score: +score.toFixed(1),
        reasons: fitReasons.slice(0, 3),
        warnings,
        downsides: meta.downsides,
        preconditionStatus: precond.status,
        enabledBy: precond.enabledBy,
        missing: precond.missing,
        missingIds: precond.missingIds,
        preconditionBadge: precond.badgeLabel,
        preconditionDetail: precond.detail,
        opportunityCost: null,
        enablerRecipe: null,
        _potentialMag: potentialMag,
      };

      if (precond.status === "needs_enabler") {
        if (compat && (potentialMag >= 14 || synergyScore >= 12 || includeAll)) {
          unlockableCandidates.push(entry);
        }
        if (includeAll || includeNeedsEnabler || includeAntiSynergy) {
          allScored.push(entry);
        }
        continue;
      }

      if (!includeAll && dpsGainPct <= 0 && synergyScore < 8 && !warnings.length) continue;
      if (!includeAntiSynergy && !includeAll && warnings.length && score < 0) continue;

      readyScored.push(entry);
      allScored.push(entry);
    }

    // Tier 1: Ready Now sorted by real earned DPS% & composite score, deduplicated by family
    readyScored.sort((a, b) => b.score - a.score || b.dpsGainPct - a.dpsGainPct || a.name.localeCompare(b.name));
    const seenFamily = new Set();
    const deduped = [];
    for (const item of readyScored) {
      if (seenFamily.has(item.family)) continue;
      seenFamily.add(item.family);
      deduped.push(item);
      if (deduped.length >= limit) break;
    }

    // Tier 2: Unlockable with enabler (top deduplicated high-upside candidates enriched with Slot Opportunity-Cost Recipes)
    unlockableCandidates.sort((a, b) => b._potentialMag - a._potentialMag || b.synergyScore - a.synergyScore || a.name.localeCompare(b.name));
    const seenUnlockFam = new Set();
    const unlockableList = [];
    const readyBaselinePool = readyScored.filter((r) => r.compatible && r.preconditionStatus === "ready" && !r.warnings.length && r.dpsGainPct > 0);
    const baseRotDps =
      unlockableCandidates.length > 0 && options.skipEnablerRecipes !== true
        ? BuildEval.evaluateRotation(build, {
            source: options.source || "combined",
            set: options.set || agg.set || "I",
            playstyle: ps || BuildEval.getPlaystyle(build, options),
            usePlaystyle: true,
            gemLevel: options.gemLevel,
          }).dpsRaw
        : baseEval.dpsRaw;

    const unlockLimit = Math.min(8, Math.max(4, limit));
    for (const item of unlockableCandidates) {
      if (seenUnlockFam.has(item.family)) continue;
      seenUnlockFam.add(item.family);
      if (options.skipEnablerRecipes !== true) {
        const recipe = findEnablerRecipe(build, skillIndex >= 0 ? skillIndex : group, item.meta, {
          ...evalOpts,
          agg,
          prof,
          baseEval,
          _baseRotDps: baseRotDps,
          _precondSources: precondSources,
          _readySupports: readyBaselinePool,
          _verification: {
            support: item.name,
            status: item.preconditionStatus,
            met: false,
            conditional: true,
            enabledBy: item.enabledBy,
            missing: item.missing,
            missingIds: item.missingIds,
            badgeLabel: item.preconditionBadge,
            detail: item.preconditionDetail,
          },
        });
        item.enablerRecipe = recipe;
        item.opportunityCost = recipe;
      }
      unlockableList.push(item);
      if (unlockableList.length >= unlockLimit) break;
    }
    // Sort Tier 2: viable & worthUnlocking first, then viable by netVsSimpleLinksPct, then non-viable
    unlockableList.sort(
      (a, b) =>
        (b.enablerRecipe?.viable ? 1 : 0) - (a.enablerRecipe?.viable ? 1 : 0) ||
        (b.enablerRecipe?.worthUnlocking ? 1 : 0) - (a.enablerRecipe?.worthUnlocking ? 1 : 0) ||
        (b.enablerRecipe?.netVsSimpleLinksPct ?? -999) - (a.enablerRecipe?.netVsSimpleLinksPct ?? -999) ||
        b._potentialMag - a._potentialMag,
    );

    allScored.sort((a, b) => b.score - a.score || b.dpsGainPct - a.dpsGainPct || a.name.localeCompare(b.name));

    return {
      profile: prof,
      baseEval,
      treeMechs,
      recommendations: deduped,
      unlockableRecommendations: unlockableList,
      allScored,
    };
  }

  return {
    CURATED,
    getMetaByName,
    getAllMeta,
    getSupportCostInfo,
    activeCurve, getMetaSocketRule, canSocketActiveInMeta,
    isCompatible, resolveLinks, socketContext, lineageInUse, supportedTypes, supportsSkillTypes, matchesSkillTypes,
    extractTreeMechanics,
    detectAntiSynergies,
    verifySupportPreconditions,
    findEnablerRecipe,
    auditLinkedSupports,
    recommendForSkill,
  };
})();
