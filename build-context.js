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
  const grants = { 52006: "Summon Squire", 7040: "Liberator's Chariot", 39210: "Honourbound Blade" };
  const defaults = Object.freeze({
    powerCharges:0, frenzyCharges:0, enduranceCharges:0,
    hasCompanion: false, companionCount: 0, companionInPresence: false, hasMinions: false,
    nearbyMinionCount: 0, nearbyAllyCount: 0, enemyInPresence: false,
    bloodStance: false, sandStance: false, sandIngrained: false, readyStance: false, stanceChangedRecently: false,
    bannerActive: false, blockedRecently: false, parried: false, parriedRecently:false, deflectedRecently:false, channelling: false, surrounded: false,
    blockedDamage: 0, companionLife: 0, recentAttackCrits: 0, gloryConsumed: 0, honourbound: false,
  });
  const count = n => Number.isFinite(+n) ? Math.max(0, Math.floor(+n)) : 0;
  const template = name => name.replace(/^(Companion|Soul Crystal):\s*\S.*$/, "$1: {0}");
  const isCompanion = name => Object.hasOwn(companions, template(String(name)));
  const placedBanner = /^(War|Defiance|Dread) Banner$/i;
  function buffUptime(name, uptimes) {
    return explicitUptime(name, uptimes) ?? (placedBanner.test(name) ? 100 : undefined);
  }

  function explicitUptime(name, uptimes = {}) {
    const key = Object.hasOwn(uptimes, name) ? name :
      Object.keys(uptimes).find(k => k.toLowerCase() === String(name || "").toLowerCase());
    if (key === undefined) return undefined;
    return Math.max(0, Math.min(100, Number(uptimes[key]) || 0));
  }

  function companionEffects(pets,states) {
    const has = states.hasCompanion;
    const damageable = pets.filter(g => !["Mist Raven", "Manifest Weapon"].includes(g.name));
    const supports = has ? damageable.flatMap(g => g.links) : [];
    const romira = supports.includes("Romira's Requital");
    const loyal = romira || supports.includes("Loyalty");
    const crits = has && pets.some(g => g.links.includes("Viridi's Lead")) ? Math.min(10, states.recentAttackCrits) : 0;
    return { damageable: has && damageable.length > 0, diversionPct: loyal ? 10 : 0,
        lifeMultiplier: loyal ? 0.7 : 1, recoupPct: romira ? 200 : 0,
        critChanceInc: 10 * crits, critBonusInc: 5 * crits };
  }

  // Link validation depends on final attributes. Only companion effects
  // and the socket receipts depend on which supports survived.
  function withLinks(context, links) {
    if (!links || context.legalLinks === links || (!links.issues.length && !context.legalLinks)) return context;
    const groups = context.groups.map(g=>g.idx == null ? g :
      {...g, links:links.groups[g.idx].map(l=>l.name)});
    return {...context,groups,legalLinks:links,
      companion:companionEffects(groups.filter(g=>isCompanion(g.name)),context.states)};
  }

  // Exact tree clauses. Multi-line descriptions are kept separate from
  // their payloads so the line census cannot count headings as effects.
  // Conditions below depend on an event, equipped slot or skill being priced.
  // Preserve them through parsing instead of stripping an unknown suffix.
  const rangedRule = new Map([
    ["gain tailwind on skill use","tailwind"],
    ["companions gain added attack damage equal to 60% of your main hand weapon's damage","companionWeapon"],
    ["-4% to all elemental resistances per non-idol augment in your equipment","idolPenalty"],
    ["benefits from consuming frenzy charges for your skills have 50% chance to be doubled","thrillingChase"],
    ["skills fire an additional projectile","extraProjectile"],
    ["increases and reductions to projectile speed also apply to damage with bows","feathered"],
    ["double the number of your poisons that targets can be affected by at the same time","doublePoison"],
    ["60% of evasion rating also grants elemental damage reduction","sustainable"],
    ["life flask effects are not removed when unreserved life is filled","enduring"],
    ["life flask effects do not queue","noQueue"],
    ["your speed is unaffected by slows","slowImmune"],
    ["cannot be heavy stunned while sprinting","sprintStun"],
    ["40% less movement speed penalty from using skills while moving","runningAssault"],
    ["chance to hit with attacks can exceed 100%","uncappedHit"],
    ["gain additional critical hit chance equal to 25% of excess chance to hit with attacks","excessCrit"],
    ["to 25% of the accuracy rating on the weapon","penetrate"],
    ["25% more damage against enemies with an open weakness","predator"],
    ["40% increased skill speed while an enemy with an open weakness is in your presence","killSpeed"],
    ["20% increased movement speed while an enemy with an open weakness is in your presence","killMovement"],
    ["evasion rating from equipped helmet, gloves and boots is doubled","doublePieces"],
    ["evasion rating from equipped body armour is halved","halfChest"],
    ["life flasks also recover mana","lifeToMana"],
    ["mana flasks also recover life","manaToLife"],
    ["+1 ring slot","thirdRing"],
    ["15% more damage against enemies affected by blood boils","boils"],
    ["elemental damage also contributes to bleeding magnitude","elementalBleed"],
    ["immune to corrupted blood","immuneCorruptedBlood"],
    ["10% increased life recovery rate per 5% missing unreserved life","persistence"],
    ["can instead consume 20% of maximum mana to trigger charms with insufficient charges","mind"],
    ["apply 10 critical weakness to enemies when consuming a mark on them","bullseye"],
    ["+40 to spirit for each of your empty charm slots","emptyCharmSpirit"],
    ["cannot use charms","noCharms"],
  ]);

  function applyRanged(ctx,b,build,ids,sc,stats,runes,gearSet,canonicalSlot) {
    const {mechanics:m,offense:o,defence:d,utility:u}=b, cfg=build.pobConfig || {};
    const tailwind=m.tailwind ? Math.min(10,count(sc.tailwind ?? cfg.multiplierTailwind)) : 0;
    const weakness=sc.openWeakness ?? cfg.conditionEnemyHasOpenWeakness;
    const presence=sc.openWeaknessInPresence ?? cfg.conditionOpenWeaknessEnemyPresence;
    const critWeakness=m.bullseye ? Math.min(10,count(sc.criticalWeakness ??
      (sc.markConsumed ? 10 : cfg.conditionEnemyCriticalWeakness && cfg.enemyCriticalWeaknessStacks))) : 0;
    o.attackSpeed+=2*tailwind;
    o.castSpeed+=2*tailwind;
    u.moveSpeed+=tailwind+(presence && m.killMovement ? 20 : 0);
    d.evasionPct+=10*tailwind;
    if (presence && m.killSpeed) o.skillSpeed+=40;
    if (m.runningAssault) u.movingPenaltyMult=(u.movingPenaltyMult ?? 1)*.6;
    if (m.elementalBleed) m.fireCanBleed=m.coldCanBleed=m.lightningCanBleed=true;
    if (m.persistence) u.resourceMods.push({stat:"recovery",resource:"life",mode:"inc",
      value:10*Math.floor(Math.min(100,Math.max(0,+sc.missingUnreservedLifePct||0))/5)});
    const ranged=ctx.ranged={tailwind,critWeakness,damageMore:(weakness && m.predator ? 1.25 : 1)*(m.boils && sc.bloodBoil ? 1.15 : 1),
      heavyStunImmune:!!(sc.sprinting && m.sprintStun),slowImmune:!!m.slowImmune,
      passivePoints:Number(ids.has(12183))+Number(ids.has(36676)),
      extraFrenzyChance:ids.has(37336) ? .5 : 0,consumedFrenzyEffect:m.thrillingChase?1.5:1,
      companionPct:m.companionWeapon?60:0};
    const path=ids.has(16433) && (build.variants?.[16433] || [12795,57253].find(id=>ids.has(id)));
    if (path===12795 || path===57253) {
      ranged.travelStart=path===12795?"Sorceress":"Warrior";
      ranged.passivePoints+=4;
      u.extraPoints=(u.extraPoints||0)+4;
    }
    // One charge consumption is one trigger opportunity. Do not count the
    // three display lines as three independent attacks.
    if (ids.has(7979)) {
      const data=stats("Elemental Surge"), duration=data.base_skill_effect_duration/1000;
      const n=count(sc.chargesConsumed);
      const stored=(sc.surgeAge||0)<duration ? count(sc.surgeStacks) : 0;
      const stacks=Math.min(data.maximum_number_of_instilling_stacks,stored+n);
      ranged.surge={triggers:n,stacks,duration,avatar:ids.has(42441)};
    }
    if (ids.has(59913)) {
      const data=stats("Called Shots");
      ranged.calledShots={targets:data.deadeye_meta_marks_number_of_enemies_to_mark,
        radius:data.active_skill_base_area_of_effect_radius};
    }
    if (ids.has(30233)) {
      const data=stats("Ritual Sacrifice");
      ranged.sacrifice={duration:data.base_skill_effect_duration/1000,
        lifeCostPct:sc.selfSacrifice ? data["head_hunt_%_life_to_remove_on_self_stab"] : 0};
    }
    if (ids.has(37046)) {
      const data=stats("Blood Boil");
      ranged.boils={interval:data.blood_boil_application_interval_ms/1000,
        delay:data.blood_boil_explosion_delay_ms/1000,
        areaMore:1+count(sc.bloodBoils)*data["blood_boil_explosion_area_+%_final_per_boil"]/100};
    }
    if (ids.has(56489)) {
      let idols=0,other=0;
      for (const [key,text] of Object.entries(build.gear||{})) {
        const slot=canonicalSlot(key);
        if (/^(?:Weapon|Offhand) /.test(slot) && !slot.endsWith(" "+gearSet) ||
            /^(?:Charm|Flask|Jewel)/.test(slot) || slot==="Ring III" && !m.thirdRing) continue;
        for (const [,name] of String(text).matchAll(/^Rune:\s*(.+)$/gm)) {
          const rune=runes?.find(r=>r.name===name.trim());
          if (rune) rune.kind==="idol" ? idols++ : other++;
        }
      }
      ranged.augments={idols,other};
      o.companion+=10*idols;
      if (idols) u.resourceMods.push({stat:"reservationEfficiency",resource:"all",mode:"inc",value:2*idols,actor:"all"});
      if (m.idolPenalty) d.resAllEle-=4*other;
    }
    if (ids.has(46070)) {
      const gift=ids.has(4367), interval=4/(gift?1.5:1);
      const available=Math.min(3,count(sc.owlFeathers ?? (sc.featherSeconds||0)/interval));
      const spent=sc.dodged ? Math.min(available,gift?3:1) : 0;
      const data=stats("Primal Bounty");
      const duration=data.owl_feather_buff_timer_ms/1000;
      const scale=spent && sc.nextProjectile && (sc.secondsSinceDodge||0)<duration ? spent : 0;
      ranged.owl={available,spent,interval,duration,speed:scale*(data["multishot_empowered_projectile_speed_+%"]||0),
        cold:scale*(data["multishot_empowered_damage_%_to_gain_as_cold"]||0)};
      if (ids.has(28254) && sc.soaringGround) {
        d.evasionPct+=data["feathered_ground_evasion_rating_+%"];
        if (ctx.states.fullLife) o.generic+=data["feathered_ground_damage_on_full_life_+%"];
      }
    }
    if (ids.has(41401)) {
      const guidance=ids.has(27773);
      const wisps=Math.min(3,count(sc.vividWisps)+count((sc.metresMoved||0)/10)+Number(guidance && !!sc.stampedeEnded));
      const leaps=Math.min(stats("Vivid Stampede").vivid_stag_cascade_number_of_damaging_areas,count(sc.stagLeaps));
      ranged.stampede={wisps,stags:sc.attacked ? wisps : 0,leaps,tracks:ids.has(28254),
        damageMore:guidance ? 1+.2*leaps : 1,shockMore:guidance ? 1+.2*leaps : 1};
    }
    if (ids.has(62743)) ranged.bear={embrace:ids.has(28254)};
    if (ids.has(39887)) ranged.uniqueBeast={limit:1,movement:30,spiritPeriod:20};
  }

  // Data/Bases/flask.lua, Classes/Item.lua. The belt's "Has N" line
  // supplies slots. There is no implicit slot on a naked character.
  const flaskTiers=["Lesser","Medium","Greater","Grand","Giant","Colossal","Gargantuan","Transcendent","Ultimate"];
  const recoveryBases={
    life:[[50,3],[90,5],[150,4],[260,5],[340,4],[450,4],[710,5],[840,4],[920,3]],
    mana:[[50,2],[70,3],[90,2.5],[110,2.5],[165,3.5],[165,2.5],[185,2],[285,3.5],[310,3]],
  };
  const charmBases={Thawing:[3,40,"Freeze"],Staunching:[3,30,"Bleeding"],Antidote:[3,20,"Poison"],
    Dousing:[3,30,"Ignite"],Grounding:[3,30,"Shock"],Stone:[3,20,"Stun"],Silver:[3,20,"Slows"],
    Ruby:[4,20,"Fire",25],Sapphire:[4,20,"Cold",25],Topaz:[4,20,"Lightning",25],
    Amethyst:[4,30,"Chaos",18],Golden:[1,80,"Rarity",15],Cleansing:[3,20,"Curses"]};

  function consumableMod(line,m) {
    let match;
    const add=(key,n)=>{const f=m.consumableMods??={};f[key]=(f[key]||0)+n;return true;};
    if ((match=line.match(/^(?:has |\+)(\d+) charm slots?$/))) return add("slots",+match[1]);
    if ((match=line.match(/^(life flasks|mana flasks|charms) gain ([\d.]+) charges? per second$/)))
      return add(match[1].split(" ")[0].replace("charms","charm")+"Gen",+match[2]);
    if ((match=line.match(/^charms applied to you have (\d+)% increased effect( per empty charm slot)?$/)))
      return add(match[2]?"perEmpty":"charmEffect",+match[1]);
    if (!(match=line.match(/^(\d+)% (increased|reduced|less|more) (.*)$/))) return false;
    const [,number,mode,stat]=match, n=+number*(mode==="reduced"||mode==="less"?-1:1);
    if (stat==="charm charges gained" && mode==="more") return add("charmMore",n);
    if (/^(?:(?:life|mana|life and mana) )?recovery from flasks$/.test(stat)) {
      for (const type of ["life","mana"]) if (!stat.startsWith(type==="life"?"mana ":"life recovery"))
        add(type+(mode==="more"||mode==="less"?"More":"Recovery"),n);
      return true;
    }
    if (/^(flask|charm) (effect )?duration$/.test(stat)) return add(stat.split(" ")[0]+"Duration",n);
    if (stat==="effect of flasks") return add("flaskEffect",n);
    if (/^(?:(?:life|mana) )?flask recovery (?:rate|speed)$/.test(stat)) return add(stat.split(" ")[0]+"Rate",n);
    if (stat==="flask and charm charges gained") {add("flaskGain",n);return add("charmGain",n);}
    if ((match=stat.match(/^(?:(life|mana) )?(flask|charm) charges (used|gained)(?: from (life|mana) flasks)?$/)))
      return add((match[4]||match[1]||match[2])+(match[3]==="used"?"Used":"Gain"),n);
    return false;
  }

  function applyConsumables(ctx,b,gear,active,sc,parse) {
    const m=b.mechanics,f=m.consumableMods||{};
    const factor=(...keys)=>Math.max(0,1+keys.reduce((n,k)=>n+(f[k]||0),0)/100);
    const header=/Has \d+ Charm Slots?/i.test(gear.Belt) ? 0 : Number(gear.Belt?.match(/Charm Slots:\s*(\d+)/i)?.[1]||0);
    const slots=m.noCharms?0:Math.min(3,(f.slots||0)+header);
    const charmSlots=["Charm I","Charm II","Charm III"];
    const empty=charmSlots.slice(0,slots).filter(slot=>!gear[slot]).length;
    const c=ctx.consumables={slots,empty,life:0,mana:0,items:{},
      charmGain:factor("charmGain")*factor("charmMore"),
      lifeGain:factor("flaskGain","lifeGain"),manaGain:factor("flaskGain","manaGain")};
    const applied=new Set();
    for (const slot of ["Flask I","Flask II","Charm I","Charm II","Charm III"]) {
      const raw=gear[slot];
      if (!raw) continue;
      const charm=slot.startsWith("Charm");
      const type=charm?"charm":slot==="Flask I"?"life":"mana";
      const tier=flaskTiers.findIndex(t=>raw.includes(t+" "+(type==="life"?"Life":"Mana")+" Flask"));
      const name=charm && Object.keys(charmBases).find(k=>raw.includes(k+" Charm"));
      const base=charm?charmBases[name]:recoveryBases[type][tier];
      if (!base) continue;
      const lines=raw.split(/\r?\n/).map(l=>l.trim());
      const local=pattern=>lines.reduce((sum,l)=>{
        const match=l.match(/^([\d.]+)% (increased|reduced|less|more) (.*)$/i);
        return !match||!pattern.test(match[3])?sum:sum+Number(match[1])*(/less|reduced/i.test(match[2])?-1:1);
      },0);
      const quality=1+Number(raw.match(/Quality:\s*\+?(\d+)/i)?.[1]||0)/100;
      const cost=Math.floor((charm?base[1]:10)*(1+local(/^charges (?:per use|used)$/i)/100));
      const used=Math.floor(cost*(charm?factor("charmUsed"):factor("flaskUsed",type+"Used")));
      const baseCapacity=charm?(name==="Golden"?80:40):[60,65,70][tier]||75;
      const capacity=(baseCapacity+Number(raw.match(/^\+(\d+) to Maximum Charges$/im)?.[1]||0))*
        (1+local(/^maximum charges$/i)/100);
      const gain=c[type+"Gain"]+local(/^charges gained$/i)/100;
      const durationLocal=Math.round((charm?base[0]*quality:base[1])*(1+local(/^duration$/i)/100)/
        (1+local(/^recovery (?:speed|rate)$/i)/100)*10)/10;
      const duration=durationLocal*(charm?factor("charmDuration"):factor("flaskDuration")/factor("flaskRate")/factor(type+"Rate"));
      const requested=(sc.activeSlots?.[slot] ?? active?.[slot])===true;
      const insufficient=sc.charges?.[slot]<used;
      const fallback=charm && !!m.mind && insufficient && sc.manaFraction>=.2;
      const legal=!charm || charmSlots.indexOf(slot)<slots;
      const age=sc.secondsSinceUse?.[slot]??0;
      const usedItem=legal && requested && (!insufficient || fallback);
      const on=usedItem && age>=0 && age<duration;
      const item=c.items[slot]={used,capacity,gain,duration,legal,active:on,generatedPerSec:(f[type+"Gen"]||0)*gain,
        manaCostPct:on&&fallback?20:0};
      if (charm) {
        if (!on || applied.has(name)) continue;
        applied.add(name);
        const [, ,buff,pct]=base;
        if (pct) {
          const amount=Math.trunc(pct*(factor("charmEffect")+(empty*(f.perEmpty||0)+local(/^effect$/i))/100));
          if (buff!=="Rarity") parse("+"+amount+"% to "+buff+" Resistance");
          item.buff=buff+" +"+amount+"%";
        } else item.immunity=buff;
        for (const [,pool,pct,other] of raw.matchAll(/Recover (Life|Mana) equal to (\d+)% of (Mana|Life) Flask's Recovery Amount when used/gi)) {
          const flask=c.items[other.toLowerCase()==="life"?"Flask I":"Flask II"];
          item[pool.toLowerCase()+"OnUse"]=(flask?.amount||0)*Number(pct)/100;
        }
        if (/of Chaos damage you prevent when Hit Recouped as Life and Mana/i.test(raw))
          item.recoupEach=.5*count(sc.chaosPrevented);
        if (/Grants Onslaught during effect/i.test(raw)) {
          b.offense.attackSpeed+=20;b.offense.castSpeed+=20;b.offense.warcrySpeed+=20;b.utility.moveSpeed+=10;
        }
        if (/Defend with 200% of Armour during effect/i.test(raw)) m.doubleArmourDefence=true;
        if (/Grants a Power Charge on use/i.test(raw)) item.powerOnUse=1;
        if (/Grants up to your maximum Rage on use/i.test(raw)) item.rageOnUse=b.utility.maxRage;
        if (/Energy Shield Recharge starts on use/i.test(raw)) item.startRecharge=true;
        if (/Lightning Damage of Enemies Hitting you is Unlucky/i.test(raw)) item.unluckyLightning=true;
        continue;
      }
      const instant=/^Instant Recovery$/im.test(raw)?1:Math.min(1,Number(raw.match(/(\d+)% of Recovery applied Instantly/i)?.[1]||0)/100);
      const amount=base[0]*quality*(1+local(/^(?:amount|life|mana) recovered$/i)/100)*
        factor(type+"Recovery")*factor(type+"More")*factor("flaskDuration");
      const persistent=type==="life"&&m.enduring || /Effect is not removed when Unreserved (?:Life|Mana) is Filled/i.test(raw);
      const rate=on && persistent && duration>0 ? amount*(1-instant)/duration*factor("flaskEffect") : 0;
      Object.assign(item,{amount,instant:amount*instant,rate,persistent:!!persistent,queues:!(type==="life"&&m.noQueue)});
      c[type]+=rate;
      if (usedItem && raw.includes("Olroth's Resolve")) {
        item.wardRegen=on ? (+raw.match(/Regenerate ([\d.]+)% of maximum Runic Ward/i)?.[1]||0)/100*(sc.maximumWard||0) : 0;
        const guardSeconds=Number(raw.match(/Gain Guard equal to Current Runic Ward for (\d+) seconds when Effect ends/i)?.[1]||0);
        item.guard=age>=duration && age<duration+guardSeconds ? count(sc.wardAtFlaskEnd ?? sc.currentWard) : 0;
      }
      if (!on) continue;
      // Azmeri Brew is not parsed by 18719539. Keep its mirrored per-use
      // amount separate from PoB's persistent Life/Mana recovery outputs.
      if (type==="life"?m.lifeToMana:m.manaToLife) item.alsoRecovers={pool:type==="life"?"mana":"life",amount};
      if (raw.includes("Melting Maelstrom")) {
        item.chaosPulse=(+raw.match(/deal (\d+)% of Mana spent/i)?.[1]||0)/100*count(sc.manaSpentThreeSeconds);
        item.chaosAtEnd=.25*count(sc.currentMana);
      }
    }
    if (m.emptyCharmSpirit) b.utility.spiritFlat+=40*c.empty;
  }

  const monkRule = new Map([
    ["+1 to spirit for every 8 item energy shield on equipped body armour","spiritFromEs"],
    ["+1 to spirit for every 20 evasion rating on equipped body armour","spiritFromEva"],
    ["physical damage reduction from armour is based on your combined armour and evasion rating","evasionAsArmour"],
    ["critical hits ignore non-negative enemy monster elemental resistances","sunder"],
    ["on freezing enemies create chilled ground","chilledGround"],
    ["25% chance on shocking enemies to created shocked ground","shockedGround"],
    ["trigger elemental expression on melee critical hit","expression"],
    ["when you gain combo, gain an additional combo","additionalCombo"],
    ["-0.2 seconds to current energy shield recharge delay per combo expended when using skills","comboRecharge"],
    ["skills can build and retain combo regardless of weapon set","retainCombo"],
    ["gain combo from all attack hits","attackCombo"],
    ["10% chance when you gain a power charge to gain an additional power charge","extraPower"],
    ["20% increased immobilisation buildup","immobilisation"],
    ["ignore attribute requirements to equip gloves","ignoreGloveAttributes"],
    ["gloves you equip have their base type transformed to fists of stone while equipped, and","stonefist"],
    ["1 helmet socket","helmet"],["2 body armour sockets","body_armour"],
    ["1 gloves socket","gloves"],["1 boots socket","boots"],
    ["100% surpassing chance per enemy power to gain mountain's teachings on immobilising an enemy, up to a maximum of 30","teachings"],
    ["lose a mountain's teaching when you are hit, or when you use or sustain an attack that benefits from mountain's teachings","consumeTeaching"],
    ["chaos resistance is doubled","doubleChaos"],
    ["all flames of chayula that you manifest are purple","purple"],
    ["all flames of chayula that you manifest are blue","blue"],
    ["all flames of chayula that you manifest are red","red"],
    ["chaos damage from hits also contributes to flammability and ignite magnitudes","weaveFire"],
    ["chaos damage from hits also contributes to freeze buildup","weaveCold"],
    ["chaos damage from hits also contributes to shock chance","weaveLightning"],
    ["grants unravelling","unravelling"],
    ["you and your keeper of the flame melee hits grant the other flame training","flameTraining"],
  ]);

  // One spender's ordered events. A gap of six seconds loses the stack
  // (Data/Misc.BaseComboStacksDecayDelayMs). Inputs count landed hits.
  function comboCycle(m,events,cap=10) {
    // StatDescriptions 6072 negates slower on combo_falloff_speed_+%.
    const duration=6/Math.max(.01,1+(m.comboFalloffSpeed || 0)/100);
    let stacks=0, spent=0, last=-Infinity, previous=-Infinity, set, expired=0, lastSpend=0;
    for (const e of events) {
      const time=Number(e.time);
      if (!Number.isFinite(time) || time<previous) continue;
      previous=time;
      // Only the current action can spend Combo or shorten the current delay.
      lastSpend=0;
      if (time-last>=duration || (!m.retainCombo && set && e.set && e.set!==set)) {
        expired+=stacks;
        stacks=0;
      }
      set=e.set || set;
      const gains=count(e.strikes)+(m.attackCombo ? count(e.otherAttackHits) : 0);
      if (gains) {
        stacks=Math.min(cap,stacks+gains*(m.additionalCombo ? 2 : 1));
        last=time;
      }
      if (e.spend && stacks>=count(e.required)) {
        lastSpend=stacks;
        spent+=stacks;
        stacks=0;
      }
    }
    return {stacks,spent,lastSpend,expired,duration,rechargeSeconds:m.comboRecharge ? .2*lastSpend : 0};
  }

  function applyMonk(context,buckets,scenario={},grantStats,fast) {
    const {mechanics:m,offense:o}=buckets;
    const has=id=>context.groups.some(g=>g.evidence.includes("node:"+id));
    const monk=context.monk={hasTrigger:has(52448) || has(17356)};
    if (Array.isArray(scenario.comboEvents)) monk.combo=comboCycle(m,scenario.comboEvents);
    if (m.extraPower) monk.expectedExtraCharges=count(scenario.powerChargesGained)*.1;
    if (m.teachings) {
      const gained=Math.min(30,count(scenario.immobilisedPower));
      monk.teachings=Math.max(0,gained-count(scenario.hitsTaken)-count(scenario.teachingUses));
    }
    if (m.helmet) monk.runeSockets={helmet:1,body_armour:2,gloves:1,boots:1};
    if (m.chilledGround) monk.chilledGrounds=count(scenario.freezes);
    if (m.shockedGround) monk.expectedShockedGrounds=count(scenario.shocks)*.25;
    if (has(64031)) {
      const duration=grantStats("Unbound Avatar").base_skill_effect_duration/1000;
      monk.unbound= scenario.unbound===true && (scenario.unboundElapsed==null ||
        (scenario.unboundElapsed>=0 && scenario.unboundElapsed<duration));
      monk.unboundDuration=duration;
    }
    if (has(34567)) monk.archon=scenario.archonOfChayula===true;
    if (has(1739)) monk.images=count(scenario.hollowChannels)+2*Math.min(count(scenario.hollowChannels),count(scenario.hollowCharges));
    if (has(19370)) monk.bells=Math.min(3,count(scenario.hollowBells));
    if (has(31116)) monk.shadeExplosions=Math.min(count(scenario.dodgeRolls),count(scenario.shadesDestroyedByEnemies));
    if (m.flameTraining && has(18826)) monk.trainingGrants=count(scenario.keeperMeleeHits)+count(scenario.playerMeleeHits);
    if (m.unravelling) monk.unravel=scenario.unravel;
    m.chaosCanIgnite ||= !!m.weaveFire || monk.unravel==="fire";
    if (has(50098)) {
      const active=scenario.purpleFlames || scenario.redFlames || scenario.blueFlames || scenario.untypedFlames;
      const inherent=active && grantStats("Into the Breach")["remnant_effect_+%"];
      const effect=remnantMultiplier(buckets.utility,inherent);
      const colour=["red","blue","purple"].find(k=>m[k]);
      const pickup=k=>colour && k!==colour ? 0 : count(scenario[k+"Flames"])+
        (colour===k ? count(scenario.untypedFlames) : 0);
      const purple=Math.min(10,pickup("purple"));
      const extra=purple*Math.floor(7*effect);
      o.extra.chaos+=extra;
      monk.flames={purple,extra,lifeLeechPct:pickup("red")*Math.floor(20*effect),
        manaLeechPct:pickup("blue")*Math.floor(20*effect),rangeMultiplier:1+buckets.utility.remnantRange/100};
      if (!fast) context.notes=[...context.notes,"Flame pickups require explicit counts. Red and blue leech are per pickup, outside steady recovery."];
    }
  }

  // Each rule represents a specific event, never continuous damage.
  const eventRule = new Map([
    ["hits from your sand disks inflict 1 wind blade","windBlade"],
    ["repeatable attacks have 20% chance to repeat an additional time","repeat"],
    ["projectiles have 50% additional chance to chain","chainChance"],
    ["fissures branch an additional time","branch"],
    ["final strikes can be performed twice in succession","finalStrike"],
    ["20% of blood loss on enemies leeched as life on killing blow","bloodLoss"],
    ["ambushing hits inflict corrupted blood equal to 30% of damage","ambush"],
    ["brinerot arc chains an additional time","chain"],
    ["conduit of the stormy seas creates two conduits","doubleConduit"],
    ["conduit of the stormy seas also triggers brinerot arc when you use a strike within its radius","strikeArc"],
    ["create 3 tempests with 40% less durability","myriad"],
    ["tempests no longer copy projectiles","noCopies"],
    ["tempests destroyed by projectiles trigger icy slam under enemies within their radius","icySlam"],
    ["freeze you inflict can be consumed +1 times before being removed","extraFreeze"],
    ["consuming redblade-forged causes a forged mirage to echo the strike","mirage"],
    ["molten eruptions grant redblade-forged on hit","forge"],
    ["ignites you inflict spread to other enemies that","spread"],
    ["stay within 1.5 metres for 0.5 seconds","spreadRange"],
  ]);
  function applyWarband(choice, rules, events) {
    // Data/Skills/other.lua sets five base chains and ten durability.
    if (choice.effect === 20051) return {...choice,
      conduits:rules.doubleConduit ? 2 : 1, chains:rules.chain ? 6 : 5,
      strikeArcs:rules.strikeArc ? count(events.strikesInConduit) : 0};
    if (choice.effect === 19993) return {...choice,
      tempests:rules.myriad ? 3 : 1, durability:rules.myriad ? 6 : 10, copies:!rules.noCopies,
      icySlams:rules.icySlam ? count(events.tempestsDestroyedByProjectiles) : 0,
      freezeUses:rules.extraFreeze ? 2 : 1};
    return {...choice, mirages:rules.mirage ? count(events.forgedConsumed) : 0,
      forgedOnHit:rules.forge ? count(events.eruptionHits) : 0,
      spread:!!(rules.spread && rules.spreadRange && events.nearbySeconds>=.5 && events.distanceMetres<=1.5)};
  }
  // Counts describe the selected combat window. A share transfers a gain,
  // never a maximum, and Resonance redirects the incoming type exactly once.
  // Static tree text is shared by rotation, gear scans and every path preview.
  const chargeLines = new WeakMap();
  function actorState(build, datasets, scenario, ids, enabled, states, pins, ps, put) {
    const gear = scenario.source==="tree" ? {} : build.companionGear || {};
    const present = enabled.has("Summon Squire") && states.hasCompanion && states.companionInPresence;
    const effects = [];
    const worn = (slot,name) => present && String(gear[slot] || "").split(/\r?\n/).some(line=>line.trim()===name);
    const shares = worn("Gloves","Lochtonial Caress");
    const leer = worn("Helmet","Leer Cast");
    const blind = states.enemyInPresence && worn("Helmet","Sandstorm Visage");
    const lightning = states.enemyInPresence && worn("Body Armour","Doryani's Prototype") &&
      Number.isFinite(scenario.squireLightningResistance) ? scenario.squireLightningResistance : null;
    if (shares) effects.push("Lochtonial Caress shares generated charges");
    if (leer) effects.push("Leer Cast · 50% increased damage");
    if (blind) {
      effects.push("Sandstorm Visage · Blind");
      put("enemyBlinded",true,{name:"Sandstorm Visage",evidence:["companion:Helmet"]},"enemy");
    }
    if (lightning!=null) effects.push("Doryani’s Prototype · "+lightning+"% enemy Lightning Resistance");
    let squire;
    if (enabled.has("Summon Squire") || Object.keys(gear).length || build.skills?.some(g=>Array.isArray(g) && g.includes("Summon Squire"))) {
      const items=Object.entries(gear).filter(([,text])=>typeof text==="string" && text.trim()).map(([slot,text])=>{
        const name=text.split(/\r?\n/).find(l=>l.trim() && !/^(Item Class|Rarity):/i.test(l))?.trim();
        const w=slot==="Weapon" && datasets.weapon?.(text);
        const a=datasets.armour?.(text);
        const eligible=w && /(?:mace|axe|sword|quarterstaff|spear|flail|claw|dagger)(?:2h)?$/.test(w.kind);
        return {slot,name,text,weapon:w ? {kind:w.kind,aps:w.aps,label:w.label,eligible} : undefined,
          armour:a?.armour||0,evasion:a?.evasion||0,es:a?.es||0,block:a?.block||0};
      });
      squire={items,effects,active:present,shares,leer,lightning,level:Math.max(1,build.level-1)};
    }
    const maximum={power:3,frenzy:3,endurance:3}, generated={power:0,frenzy:0,endurance:0};
    const gains=[];
    const allies=ids.has(33979) ? {power:0,frenzy:0,endurance:0} : null;
    const hitters=[...enabled.values()].filter(g=>g.actor==="player" && g.rotating && g.types.includes("Hit"));
    const gain=(type,n,source)=>{
      if (!count(n)) return;
      const to=ids.has(25520) ? {frenzy:"power",power:"endurance",endurance:"frenzy"}[type] : type;
      if (to==="frenzy" && ids.has(37336)) n*=1.5;
      if (allies) { allies[to]+=count(n); return; }
      generated[to]+=count(n);
      gains.push({type,to,count:count(n),source});
    };
    if (enabled.has("Combat Frenzy")) gain("frenzy",scenario.combatFrenzyEvents ??
      Number(!!(states.enemyFrozen || pins.enemyFrozen || pins.enemyPinned || pins.enemyElectrocuted)),"Combat Frenzy");
    if (enabled.has("Siphoning Strike")) gain("power",scenario.shocksConsumed ?? Number(!!pins.enemyShocked),"Siphoning Strike");
    if (enabled.has("Profane Ritual")) gain("power",scenario.corpsesConsumed,"Profane Ritual");
    if (ids.has(59387)) gain("power",scenario.infusionsConsumed,"Infusion of Power");
    if (ids.has(63451)) gain("endurance",scenario.heavyStuns ?? Number(!!states.enemyStunned),"Cranial Impact");
    const lineEffect=(line,label)=>{
      const cap=line.match(/^\+(\d+) to Maximum (Power|Frenzy|Endurance) Charges$/i);
      if (cap) maximum[cap[2].toLowerCase()]+=+cap[1];
      const event=line.match(/^(?:(\d+)% chance to )?gain an? (power|frenzy|endurance) charge on (hit|kill|critical hit|heavy stun)$/i);
      if (event && hitters.some(g=>!/^frenzy$/i.test(event[2]) || !g.links.includes("Ferocity"))) gain(event[2].toLowerCase(),(event[1] || 100)/100*
        scenario[{"hit":"hits","kill":"kills","critical hit":"criticalHits","heavy stun":"heavyStuns"}[event[3].toLowerCase()]],label);
    };
    for (const id of ids) {
      const node=datasets.nodes?.[id];
      if (!node?.d?.[1]) continue;
      if (!chargeLines.has(node)) chargeLines.set(node,node.d[1].filter(line=>/charge/i.test(line)));
      for (const line of chargeLines.get(node)) lineEffect(line,node.d[0]);
    }
    if (scenario.source!=="tree") for (const [slot,text] of Object.entries(build.gear||{})) {
      if (/^Ring (?:3|III)$/i.test(slot) && !ids.has(34785)) continue;
      if (!/charge/i.test(text) || /^(Flask|Charm)/.test(slot) ||
          (/^(Weapon|Offhand) I/.test(slot) && !slot.endsWith(" "+(scenario.lockedGear?"I":scenario.set||"I")))) continue;
      for (const line of String(text).split(/\r?\n/)) lineEffect(line.trim(),slot);
    }
    if (shares) for (const type of Object.keys(maximum)) {
      gain(type,scenario.companionCharges?.[type],"Squire · Lochtonial Caress");
    }
    for (const type of Object.keys(maximum)) {
      const key=type+"Charges", title=type[0].toUpperCase()+type.slice(1);
      if (build.pobConfig?.["use"+title+"Charges"] && !Object.hasOwn(pins,key))
        pins[key]=build.pobConfig["override"+title+"Charges"] ?? maximum[type];
      const sources=gains.filter(g=>g.to===type).map(g=>g.source);
      const pinned=Object.hasOwn(pins,key) || ps.manualOverrides?.[key];
      states[key]=Math.min(maximum[type],count(pinned ? pins[key] ?? ps.states?.[key] : generated[type]));
      if (pinned) pins[key]=states[key];
      put(key,states[key],sources.length ? {name:sources.join(", "),evidence:sources} : null);
    }
    const charges={maximum,gains,resonance:ids.has(25520),spenders:[]};
    if (allies) charges.allies=allies;
    for (const group of enabled.values()) {
      const {name,activeSocket,idx}=group;
      const p=states.powerCharges, f=states.frenzyCharges;
      const quality=Number(build.skillDetails?.[idx]?.gems?.[activeSocket]?.quality)||0;
      const power={name,type:"power",spent:p};
      if (name==="Flicker Strike") charges.spenders.push({...power,additionalStrikes:2*p,repeatSpeed:2.85});
      if (name==="Charged Staff") charges.spenders.push({...power,duration:6*p*(1+quality/100)});
      if (name==="Falling Thunder") charges.spenders.push({...power,projectiles:3*p,
        projectileMultiplier:p ? 2*(1+p*(.5+.015*quality)) : 0});
      if (name==="Barrage") charges.spenders.push({name,type:"frenzy",spent:f,repeats:2+f*(ids.has(23508)?1.5:1),repeatDamage:.5+.0025*quality});
    }
    return {squire,charges};
  }

  function remnantMultiplier(utility,inherent) {
    return 1+(utility.remnantEffect+(inherent||0))/100;
  }

  function totemLimit(stats,u,mechanics,ballista,melee) {
    return stats.non_modifiable_totem_limit ||
      ((stats.base_number_of_totems_allowed || 1)+u.extraTotems+(ballista?u.ballistaLimit:0)+(melee?u.meleeTotems:0))*
      (mechanics.ancestralBond?2:1);
  }

  function applyActorEffects(ctx,buckets,scenario,stats) {
    const {offense:o,utility:u}=buckets;
    if (ctx.squire?.leer) o.generic+=50;
    const skeletons=count(scenario.skeletons ?? ctx.groups.filter(g=>/^Skeletal /.test(g.name)).length);
    const sacrifice=scenario.sacrificeAvailable ?? skeletons>0;
    let maxSoulOffering=0, regulation;
    for (const group of ctx.groups) {
      const {name,links}=group;
      if (group.actor==="totem" && buckets.mechanics.ancestralBond) {
        const limit=totemLimit(stats(group),u,buckets.mechanics,group.types.includes("TotemsAreBallistae"),group.types.includes("Melee"));
        ctx.bondLimit=Math.max(ctx.bondLimit || 0,limit);
      }
      if (/^(Pain|Soul|Bone) Offering$/.test(name)) {
        const data=stats(group);
        const inc=u.offeringEffect+(links.includes("Sacrificial Offering")?30:0)+
          (links.includes("Danse Macabre") && skeletons>=2?30:0);
        const scale=key=>Math.trunc((data[key]||0)*(sacrifice?100+inc:0)/100);
        const buff={name,active:!!sacrifice,increasedEffect:inc,
          speed:scale("pain_offering_attack_and_cast_speed_+%"),damage:scale("pain_offering_damage_+%"),
          spellDamage:scale("power_offering_buff_spell_damage_+%"),taken:scale("bone_offering_damage_taken_+%_final")};
        (ctx.offerings ||= []).push(buff);
        maxSoulOffering=Math.max(maxSoulOffering,buff.spellDamage);
      }
      if (name==="Combat Frenzy")
        ctx.charges.combatFrenzyCooldown=stats(group).skill_combat_frenzy_x_ms_cooldown/1000;
      if (!ctx.spiritBlocked && /^Charge (Regulation|Infusion)$/.test(name)) {
        const data=stats(group,"Charge Regulation");
        if (!regulation || data.level>regulation.level) regulation=data;
      }
      if (/^(Grim Feast|Siphon Elements|Life Remnants|Mana Remnants|Into the Breach)$/.test(name)) {
        const data=stats(group);
        const effect=remnantMultiplier(u,data["remnant_effect_+%"]);
        const range=1+(u.remnantRange+(data["remnant_pickup_range_+%"]||0)+
          (links.includes("Harmonic Remnants II")?60:links.includes("Harmonic Remnants I")?40:0))/100;
        (ctx.remnants ||= []).push({name,effect,range,
          ...(name==="Grim Feast" && {stored:Math.floor(Math.min(data.grim_remnant_max_health_stored,
            count(scenario.minionLife)*.35)*effect+1e-9)}),
          ...(name==="Siphon Elements" && {spawnChance:5})});
      }
    }
    // One Power Offering and one Charge Infusion can affect the player.
    o.spell+=maxSoulOffering;
    if (regulation) {
      const {powerCharges:p,frenzyCharges:f,enduranceCharges:e}=ctx.states;
      const speed=f ? regulation["charge_mastery_skill_speed_+%_with_frenzy_charges"] || 0 : 0;
      o.skillSpeed+=speed;
      o.totemPlacementSpeed+=speed;
      o.warcrySpeed+=speed;
      ctx.charges.infusion={speed,crit:p ? regulation["charge_mastery_crit_chance_+%_with_power_charges"] || 0 : 0,
        defences:e ? regulation["charge_mastery_armour_evasion_energy_shield_+%_final_with_endurance_charges"] || 0 : 0,
        consumeInterval:regulation.consume_frenzy_power_and_endurance_charge_every_x_ms/1000,
        consumedPerInterval:{power:Number(p>0),frenzy:Number(f>0),endurance:Number(e>0)}};
    }
  }

  function gloryCost(gem, level) {
    if (gem?.gloryCost != null) return gem.gloryCost;
    return gem?.glory?.find(p=>p.levels?.[level]?.active_skill_requires_X_glory != null)
      ?.levels[level].active_skill_requires_X_glory ?? null;
  }

  function inferBuildContext(build = {}, datasets = {}, scenario = {}) {
    const ps = scenario.playstyle || build.playstyle || {};
    const selection = scenario.set ?? scenario.weaponSet;
    const set2 = ["II", "set2", 2].includes(selection);
    const set3 = ["III", "set3", 3].includes(selection);
    const set = set3 ? "III" : set2 ? "II" : "I";
    let ids = new Set(scenario.source === "gear" ? [] :
      [...(build.ids || []), ...(build[set3 ? "set3" : set2 ? "set2" : "set1"] || [])].map(Number));
    const nodes = datasets.nodes || datasets.tree?.nodes || {};
    if (build.asc === "Master at Arms" && datasets.rules)
      ids = new Set(datasets.rules.duelistPassives([...ids],build,nodes));
    const choices = [];
    let sandSource;
    const curves = datasets.gemCurves?.gems || datasets.gemCurves || [];
    const enabled = new Map(), sources = new Map(), debuffGroups=[];
    const rotation = new Set((ps.rotation || []).filter(r => r.weight > 0).map(r => r.skillIdx));
    const add = (name, origin, idx, links = [], activeSocket=0, sockets=[]) => {
      if (!name) return;
      if ((name === "Manifest Weapon" || name === "Temper Weapon") && !datasets.hasMeleeWeapon?.()) return;
      if (placedBanner.test(name) && buffUptime(name, ps.buffUptimes) === 0) return;
      const key = template(name);
      const gem = datasets.curve?.(key) ?? curves.find(g => g.name === key && g.gemType !== "support");
      const types = gem?.skillTypes || [];
      const effect = isCompanion(name) ? companions[key] : gem?.grantedEffectId || name;
      const detail = build.skillDetails?.[idx];
      const actor = types.includes("SummonsTotem") ? "totem" : detail?.actor || (isCompanion(name) ? "companion" : types.includes("CreatesMinion") ? "minion" : "player");
      const id = [origin,detail?.groupId ?? effect,actor,set].join(":");
      sources.set(id, { id, actor, set, name, types, links, gloryCost:gloryCost(gem,scenario.gemLevel), activeSocket, sockets, idx, evidence: ["skill:" + effect, origin],
        rotating: !rotation.size || rotation.has(idx) });
      if (!enabled.has(name) || rotation.has(idx)) enabled.set(name,sources.get(id));
    };
    for (const [i, group] of (build.skills || []).entries()) {
      const activeSocket = datasets.activeIndex?.(group) ?? 0;
      const name = group?.[activeSocket], meta = build.skillMeta?.[i] || {}, detail = build.skillDetails?.[i] || {};
      // Manual debuffs persist across swaps. Keep the resolved active
      // socket here so previews need not rescan supports for every path.
      if (name && /(?: Mark$|^(?:Blasphemy|Curse on Block|Hand of Chayula|Despair|Dominate|Elemental Weakness|Enfeeble|Repulsion|Temporal Chains|Vulnerability)$)/.test(name) &&
          detail.enabled!==false && meta.enabled!==false && detail.gems?.[activeSocket]?.enabled!==false)
        debuffGroups.push({i,name,socket:activeSocket});
      const ws = datasets.weaponSet?.(i) || meta.weaponSet || (detail.set1 === false ? "set2" : detail.set2 === false ? "set1" : "both");
      if (!name || (set3 ? !(datasets.thirdSet?.(i) ?? detail.set3) : ws === "set3" || ws === (set2 ? "set1" : "set2")) || detail.enabled === false || meta.enabled === false ||
          detail.gems?.[activeSocket]?.enabled === false || ps.buffUptimes?.[name] === 0) {
        continue;
      }
      if (/^Item:/i.test(detail.source)) {
        const slot = detail.slot || detail.source.split(":").slice(2).join(":");
        if (datasets.legalSlot?.(datasets.slot?.(slot) || slot) === false) continue;
      }
      const off = (meta.disabled || []).map(s => String(s).toLowerCase());
      const sockets = [];
      for (let j=0;j<group.length;j++) {
        const name=group[j];
        if (j!==activeSocket && name && !off.includes(name.toLowerCase()) && detail.gems?.[j]?.enabled!==false)
          sockets.push({i:j,name});
      }
      add(name, "group:" + i, i, sockets.map(s=>s.name), activeSocket, sockets);
    }
    const grant = (line, origin) => {
      const name = line.match(/^Grants Skill:\s*(?:Level (?:\d+|\(\d+-\d+\))\s+)?(.+)$/i)?.[1];
      if (!name) return;
      if (origin.startsWith("node:") && (ps.buffUptimes?.[name]===0 ||
          build.skillDetails?.some(g=>g?.source==="Tree:"+origin.slice(5) &&
            (g.enabled===false || g.gems?.[0]?.enabled===false)))) return;
      // A PoB Item group is the same grant as the matching tooltip line.
      // Keep separate gem groups and grants from different slots intact.
      if (origin.startsWith("gear:") && [...sources.values()].some(g=>{
        const detail = build.skillDetails?.[g.idx];
        if (g.name !== name.trim() || !/^Item:/i.test(detail?.source)) return false;
        const slot = detail.slot || detail.source.split(":").slice(2).join(":");
        return origin === "gear:"+(datasets.slot?.(slot) || slot);
      })) return;
      // A linked tree grant and its Medallion source describe one command.
      if (origin.startsWith("node:") && minionBases[name]?.command && enabled.has(name)) return;
      const normalized=name.trim().replace(/^(Skeletal .+) Minion$/, "$1");
      add(normalized, origin);
      const level=Number(line.match(/Level (\d+)/i)?.[1]);
      if (level && enabled.get(normalized)?.id.startsWith(origin+":")) enabled.get(normalized).level=level;
    };
    for (const id of ids) {
      const node = nodes[id], choice = build.variants?.[id] ??
        (id === 635 ? [...ids].map(i=>nodes[i]?.vr).find(req=>req?.[0]===id)?.[1] : null);
      const variant = node?.effects?.indexOf(choice) ?? -1;
      if (variant >= 0 || node?.choiceParent === 34566 || datasets.rules?.weaponMastery(node))
        choices.push({id,effect:choice,name:node.v?.[variant+1]?.[0] || node.d[0],set});
      if (grants[id]) add(grants[id], "node:" + id);
      else {
        const data = node?.v?.[variant + 1] || node?.v?.[build.cls] || node?.d;
        for (const line of data?.[1] || []) if (line.startsWith("Grants")) grant(line, "node:" + id);
      }
    }
    if (scenario.source !== "tree") for (const [raw, item] of Object.entries(build.gear || {})) {
      const slot = datasets.slot?.(raw) || raw;
      if (/^(Weapon|Offhand) I{1,3}$/.test(slot) && !slot.endsWith(scenario.lockedGear ? " I" : " " + set)) continue;
      if (slot==="Ring III" && !ids.has(34785)) continue;
      if (!/grants skill:|sand-ingrained/i.test(item) || datasets.legalSlot?.(slot) === false) continue;
      if (/^Jewel \d+$/.test(slot) && !ids.has(+slot.slice(6))) continue;
      if (/Flask|Charm/i.test(slot)) continue;
      const sandMod = String(item).match(/^(?:You are|Gain|Grants?) Sand-Ingrained\b.*/im)?.[0];
      if (sandMod) sandSource = {name:sandMod,evidence:["gear:"+slot]};
      for (const line of String(item).split(/\r?\n/)) grant(line.trim(), "gear:" + slot);
    }

    const states = {}, receipts = [], skills = [...sources.values()];
    const cfg = build.pobConfig || {}, imported = {};
    for (const [key,input] of Object.entries({surrounded:"conditionSurrounded",bannerActive:"bannerPlanted",
      stanceChangedRecently:"changedStance",parried:"parryActive",parriedRecently:"conditionParriedRecently",blockedRecently:"conditionBlockedRecently"}))
      if (typeof cfg[input] === "boolean") imported[key] = cfg[input];
    const pins = { ...imported, ...build.pinnedStates, ...ps.pinnedStates, ...scenario.pinnedStates, ...scenario.states };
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
    const n = put("companionCount", override === false ? 0 : new Set(pets.map(g=>g.name)).size || Number(!!override), pet, "companion");
    const has = put("hasCompanion", n > 0, pet, "player", "derived");
    const close = put("companionInPresence", has, has && pet, "companion");
    const any = put("hasMinions", has || minions.length > 0, (has && pet) || minions[0], "player", "derived");
    const nearby = put("nearbyMinionCount", any ? minions.length + (has && close ? n : 0) : 0,
      (has && close && pet) || minions[0], "minion");
    put("nearbyAllyCount", nearby, nearby && ((has && pet) || minions[0]));
    // An old unlabeled proximity snapshot cannot prove an enemy is nearby.
    if (ps.manualOverrides?.inPresence && !Object.hasOwn(pins, "enemyInPresence")) pins.enemyInPresence = !!ps.states?.inPresence;
    for (const [key,input] of Object.entries({enemyStunned:"conditionEnemyHeavyStunned",
      enemyLowLife:"conditionEnemyLowLife",enemyBlinded:"conditionEnemyBlinded",
      enemyShocked:"conditionEnemyShocked",enemyChilled:"conditionEnemyChilled",enemyExposed:"conditionEnemyExposed",
      enemyMoving:"conditionEnemyMoving",bleedAggravated:"conditionBleedAggravated",enemyArmourBroken:"conditionEnemyArmourBroken"})) {
      if (Object.hasOwn(pins,key) || typeof cfg[input] === "boolean") {
        if (!Object.hasOwn(pins,key)) pins[key]=cfg[input];
        put(key,false,null,"enemy");
      }
    }
    put("enemyInPresence", false, null, "enemy");
    put("surrounded", false, null);
    for (const key of ["blockedDamage", "companionLife", "recentAttackCrits", "gloryConsumed", "honourbound"]) {
      put(key, 0, null, key === "companionLife" ? "companion" : "player");
    }
    put("blockedRecently", states.blockedDamage > 0, states.blockedDamage && { name: "Blocked hit", evidence: ["blockedDamage"] });
    const parry = enabled.get("Parry") || ((cfg.parryActive || pins.parried) && datasets.canParry?.()
      ? {name:"Parry",evidence:["weapon:Parry"]} : null);
    // ConfigOptions.lua distinguishes a successful debuff from the recent
    // action. Equipping a weapon alone establishes neither event.
    put("parried", false, null, "enemy");
    put("parriedRecently", states.parried, states.parried && parry);
    put("deflectedRecently", false, null);
    const channel = skills.find(g => g.rotating && (g.types.includes("Channel") || g.types.includes("Channelling") ||
      /^(Arctic Cyclone|Liberator's Chariot)$/.test(g.name)));
    put("channelling", !!channel, channel);

    // Model the successful entry window (Parried / Heavy Stun / Frenzy).
    // Cyclone consumes an existing stance. Only Prowess can enter both.
    const dual = enabled.get("Gladiator's Prowess");
    const entries = skills.filter(g => /^(Bloodied Blade|Sand Scour|Ready Stance)$/.test(g.name));
    const stance = scenario.stance || cfg.bloodSandStance;
    const selected = {BLOOD:"Bloodied Blade",SAND:"Sand Scour",READY:"Ready Stance"}[stance];
    const entry = dual || entries.find(g=>g.name === selected) || entries.find(g => g.rotating) || entries[0];
    if (!dual) {
      if (pins.bloodStance) pins.sandStance = false;
      else if (pins.sandStance) pins.bloodStance = false;
    }
    const blood = put("bloodStance", !!dual || entry?.name === "Bloodied Blade", dual || enabled.get("Bloodied Blade"));
    const sand = put("sandStance", !!dual || entry?.name === "Sand Scour", dual || enabled.get("Sand Scour"));
    const linked = skills.find(g=>g.links.includes("Sand and Death") && g.types.includes("Melee") && g.types.includes("Hit"));
    if (!sandSource && linked) sandSource = {name:"Sand and Death", evidence:[...linked.evidence,"support:Sand and Death"]};
    const ingrained = put("sandIngrained",!!sandSource,sandSource);
    put("sandSkillBonus",sand || ingrained,sand ? entry : sandSource);
    put("readyStance", !!entry || blood || sand, entry);
    const changed = put("stanceChangedRecently", !!entry && states.readyStance, entry);
    const placements = [...enabled.values()].filter(g => placedBanner.test(g.name));
    const placed = placements[0];
    const chariot = enabled.get("Liberator's Chariot");
    const banner = placed || chariot;
    const standard = skills.find(g => g.name.endsWith(" Standard"));
    const banners = chariot ? [...placements,chariot] : placements;
    const active = put("bannerActive", !!banner, banner && {
      name:banners.map(g=>g.name).join(" + "), evidence:banners.flatMap(g=>g.evidence) });
    const warband = choices.find(c=>c.id===635);
    const notes = [];
    if (ingrained && !sand) notes.push("Sand-Ingrained can enable Sand Stance skill bonuses. Consumption and uptime are unknown.");
    if (warband) notes.push(warband.name + " secondary hit damage and overlap are unmodeled.");
    if (ids.has(14460)) notes.push("Oathsworn random Shrine buff is unmodeled.");
    if (standard) notes.push(standard.name + " secondary proc damage is unmodeled.");
    if (enabled.has("Honourbound Blade")) notes.push("Waves of Justice damage and activation timing are unmodeled.");
    if (has && enabled.has("Summon Squire")) notes.push("Squire attack DPS is unmodeled. Player bonuses are included.");
    const actors=actorState(build,datasets,scenario,ids,enabled,states,pins,ps,put);
    // Event projections from tree text. PoB 18719539 has no modifier for
    // these nodes. Keep them out of steady-state damage and flask uptime.
    if (ids.has(46742) && scenario.infusionRemnants) {
      const {fire,cold,lightning}=scenario.infusionRemnants;
      actors.infusionRemnants={fire:count(cold),lightning:count(fire),cold:count(lightning)};
    }
    if (ids.has(11230)) actors.invocations=skills.filter(g=>g.types.includes("Invocation")).map(g=>({
      name:g.name,energy:count(scenario.invocationEnergy)/2,interval:2,gainWhileTriggering:false
    }));
    if (ids.has(33255)) actors.emergencyAid=!!(has && scenario.companionReachedLowLife &&
      scenario.source!=="tree" && Object.entries(build.gear||{}).some(([slot,text])=>
        (datasets.slot?.(slot)||slot)==="Flask I" && /Life Flask/i.test(text)));
    actors.reservingMinions=minions.some(g=>g.types.includes("HasReservation"));
    const aura=enabled.get("Blasphemy");
    if (aura || enabled.has("Charge Regulation") || enabled.has("Charge Infusion")) {
      actors.requiresSpirit=true;
      actors.spiritBlocked=!!scenario.spiritBlocked;
    }
    if (aura) {
      const level=i=>Number(scenario.gemLevel || build.skillDetails?.[aura.idx]?.gems?.[i]?.level ||
        build.skillMeta?.[aura.idx]?.level || 14);
      const effect=(50+Math.floor((level(aura.activeSocket)-1)/2))/100;
      const inRange=states.enemyInPresence && !scenario.spiritBlocked;
      const curses=aura.sockets.filter(s=>datasets.curve?.(s.name)?.skillTypes?.includes("AppliesCurse"));
      actors.blasphemy=curses.filter((s,i)=>curses.findIndex(c=>c.name===s.name)===i)
        .map(({name,i})=>{
          const data=datasets.curve(name).levels?.[level(i)]?.extraStats;
          return {name,effect,uptime:Number(inRange && pins.enemyCursed!==false),
            resistance:-(data?.["base_skill_buff_all_elements_resistance_%_to_apply"] ||
              data?.["base_skill_buff_chaos_damage_resistance_%_to_apply"] || 0)};
        });
      if (actors.blasphemy.length) put("enemyCursed",inRange,aura,"enemy");
    }
    const exposureGroups=skills.filter(g=>g.name==="Frost Bomb" || g.links.some(n=>/^(?:Fire|Cold|Lightning) Exposure$|^Exposing Cry$/.test(n)));
    return { ...actors, states, receipts, notes, choices, warband, groups:skills, debuffGroups, exposureGroups,
      parry: {available:!!parry,active:!!parry && states.parried,baseSeconds:scenario.parryDuration,
        elapsed:scenario.secondsSinceParry ?? 0},
      killsPerSec:ps.target === "mapping" ? Math.max(0,Number(scenario.killsPerSec)||0) : 0, skills: skills.map(g => g.name), channellingSkill: states.channelling && channel?.name,
      companion: companionEffects(pets,states),
      stance: { entry:entry?.name, theopolisSeconds: changed && blood && ids.has(23537) ? 8 : 0,
        sarnSeconds: changed && sand && ids.has(43370) ? 8 : 0,
        cyclone: enabled.get("Arctic Cyclone")?.rotating && states.channelling ? {
          bloodWaveSeconds: blood ? 6 : 0, bloodWaveIntervalMs: blood ? 620 : 0, sandDiskSeconds: states.sandSkillBonus ? 6 : 0, sandDiskIntervalMs: states.sandSkillBonus ? 333 : 0,
        } : null },
      banner: { name: banner?.name, standard: standard?.name, active: active && !!banner,
        chariotActive: active && !!chariot, placed: placed?.name,
        placements:placements.map(({name})=>({name,uptime:buffUptime(name,ps.buffUptimes)})),
        uptime: placed && active ? buffUptime(placed.name, ps.buffUptimes) : 0,
        standardActive: active && !!banner && !!standard, gloryCost: banner ? banner.gloryCost : 0 },
    };
  }

  // CalcDefence.lua 3130–3148, 3653–3660. A total life override is
  // already post-modifier. Unknown life contributes no extra hit pool.
  function protection(context, defence, offence, deflectChance, scenario = {}, maxLife = Infinity) {
    const { states: s, companion: pet } = context;
    // CalcPerform.addFlaskGuard and CalcDefence.lua 3012-15: the
    // strongest live grant wins. Spent Guard is not restored on every hit.
    const blockAge = Math.max(0,scenario.secondsSinceBlock || 0);
    const flaskAge = Math.max(0,scenario.secondsSinceFlask || 0);
    const block = s.blockedRecently && blockAge < 4 ? s.blockedDamage * defence.guardBlockedPct / 100 : 0;
    const recovery=(key,slot)=>{
      const item=context.consumables?.items[slot];
      return item ? item.active ? item.amount : 0 : count(scenario[key]);
    };
    const flask = flaskAge < 4 ? Math.max(recovery("manaFlaskRecovery","Flask II")*(defence.manaFlaskGuard || 0),
      recovery("lifeFlaskRecovery","Flask I")*(defence.lifeFlaskGuard || 0))/100 : 0;
    const wardGuard=context.consumables?.items["Flask I"]?.guard||0;
    const guard = Math.max(0,Math.min(2*maxLife,Math.max(block,flask,wardGuard))-count(scenario.guardSpent));
    const rawLife = s.companionLife * (1 + offence.companionLife / 100) * pet.lifeMultiplier;
    const life = pet.damageable ? count(scenario.totalCompanionLife ?? rawLife) : 0;
    const share = pet.damageable ? Math.min(1, (pet.diversionPct + defence.companionDiversion +
      defence.companionDeflected * deflectChance) / 100) : 0;
    const diverted = Math.min(life, count(scenario.hitDamage) * share);
    // Romira recoups only damage redirected by that support.
    const recoup = share ? diverted * (pet.diversionPct / 100) / share * pet.recoupPct / 100 : 0;
    const totem = defence.totemDiversion && context.groups.some(g=>g.types.includes("SummonsTotem"));
    const totemLife = totem ? count(scenario.totalTotemLife ?? count(scenario.totemLife)*(1+offence.totemLife/100)) : 0;
    return { totemLife, totemShare:totemLife ? defence.totemDiversion/100 : 0, guard, guardSeconds: guard ? 4 - (block >= flask ? blockAge : flaskAge) : 0, life, diversionPct: share * 100, diverted, recoup };
  }

  function hitPool(base, protection) {
    const guarded = base + protection.guard;
    const pool = guarded + Math.min(protection.shadeLife||0,guarded/4);
    const share = protection.diversionPct / 100;
    const afterTotem = pool + (protection.totemLife ? Math.min(protection.totemLife,
      pool * protection.totemShare/(1-protection.totemShare)) : 0);
    return afterTotem + Math.min(protection.life, share >= 1 ? Infinity : afterTotem * share / (1 - share));
  }

  // Player-facing part of act_str.lua BannerPlayer effects. A standard
  // modifies a placed Banner. Its secondary proc requires a separate event.
  function applyKnight(context, buckets, scenario = {}) {
    const { utility: u, offense: o, defence: d } = buckets;
    const { banner, states: s } = context;
    const rules = u.duelistEvents;
    if (context.warband) context.warband = applyWarband(context.warband,rules || {},scenario);
    // Base amounts before mitigation and recovery limits. Count eligible
    // events only, without assuming that a secondary hit overlaps the boss.
    if (rules) {
      const events = context.events = {};
      if (rules.windBlade) events.windBlades = count(scenario.sandDiskHits);
      if (rules.repeat) events.expectedExtraRepeats = count(scenario.repeatableAttacks)*.2;
      if (rules.chainChance) events.expectedExtraChains = count(scenario.projectiles)*.5;
      if (rules.branch) events.extraBranches = count(scenario.branchingFissures);
      if (rules.finalStrike) events.consecutiveFinalStrikes = 2;
      if (rules.bloodLoss) events.baseLifeLeechOnKill = count(scenario.bloodLossOnKill)*.2;
      if (rules.ambush) events.corruptedBloodBase = count(scenario.ambushingHitDamage)*.3;
      if (Object.keys(events).length) context.notes = [...context.notes,
        "Duelist event counts and base amounts exclude secondary DPS and realized leech."];
    }
    const parry = context.parry;
    if (parry) {
      // No base duration is supplied by this revision's Sword Parry.
      const duration = parry.baseSeconds == null ? null :
        (parry.baseSeconds + (o.parryFlat || 0)) * (1 + o.parryDuration/100);
      context.parry = {...parry, duration, extraSeconds:o.parryFlat || 0,
        active:parry.active && (duration == null || parry.elapsed < duration)};
    }
    const onKill = (u.gloryOnKill || 0) * context.killsPerSec;
    context.glory = { onKill, perTwoSeconds: u.gloryPerTwoSeconds,
      perSecond: (onKill + u.gloryPerTwoSeconds / 2) * (1 + u.gloryGen / 100) };
    context.movementPenaltyMultiplier = u.movingPenaltyMult || 1;
    if (context.skills.includes("Honourbound Blade")) {
      context.valour = { perTwoSeconds: s.enemyInPresence && !s.honourbound ? u.valourPerTwoSeconds : 0,
        fromGlory: s.honourbound ? 0 : Math.floor(s.gloryConsumed / 10) * u.valourPerTenGlory,
        costPerStrike: s.honourbound ? 5 : 0 };
    }
    if (!banner.name) return;
    banner.durationInc = u.bannerDuration;
    banner.areaInc = u.bannerArea;
    banner.passiveGloryPerSecond = (onKill + u.gloryPerTwoSeconds / 2 + u.bannerGloryPerSecond) *
      (1 + (u.gloryGen + u.bannerGloryGen) / 100);
    // The mobile Banner can coexist with a placed aura. Only riding grants speed.
    banner.standardCooldownSpeed = banner.chariotActive ? 100 : 0;
    if (banner.chariotActive && context.channellingSkill === "Liberator's Chariot") u.moveSpeed += 30;
    if (!banner.placed) return;
    banner.durationSeconds = 10 * (1 + (u.duration + u.bannerDuration) / 100);
    if (!banner.active) return;
    // Floor the in-game value before averaging it over the scenario. Keep
    // integer resistance caps and scale flask generation in charges/minute.
    for (const {name,uptime} of banner.placements) {
      const aura = base => Math.floor(base * (100 + u.bannerAura) / 100) * uptime / 100;
      if (name === "War Banner") {
        o.bannerAttackMore = aura(25);
        o.attackSpeed += aura(25);
        u.accuracyPct += aura(50);
      } else if (name === "Defiance Banner") {
        d.bannerDefencesMore = aura(30);
        u.moveSpeed += aura(30);
      } else if (name === "Dread Banner") {
        const maxRes = Math.floor(aura(4));
        d.maxResFire += maxRes;
        d.maxResCold += maxRes;
        d.maxResLightning += maxRes;
        banner.ailmentThresholdMore = aura(60);
        banner.flaskChargesPerSecond = aura(30) / 60;
      }
    }
  }

  // PoB 18719539, level 1..40, unmodified main minion skill. Each row
  // contains Life followed by StoredHitMin/Max in types order, before
  // enemy mitigation, crit or player-supplied modifiers. See Wave 11a.
  const minionBases = {
    __proto__: null,
    "Ruzhan, the Blazing Sword": {"command":true,"added":1,"skill":"Ruzhan's Brand","rate":1.6666666666666667,"crit":7,"types":["fire"],"levels":[
      [83,11,16],[150,16,24],[223,22,33],[300,29,44],[382,37,56],[471,46,69],[565,56,85],[665,68,102],[772,81,121],[886,95,143],[1007,112,168],[1135,130,195],[1272,151,226],[1417,173,260],[1571,199,298],[1734,227,341],[1907,259,388],[2091,294,441],[2285,333,500],[2490,376,564],[2708,424,636],[2938,478,716],[3181,536,805],[3438,602,902],[3709,674,1010],[3995,753,1130],[4298,841,1261],[4617,938,1407],[4953,1045,1567],[5308,1162,1744],[5682,1292,1938],[6077,1435,2153],[6492,1592,2389],[6930,1766,2648],[7391,1956,2934],[7876,2165,3248],[8387,2395,3592],[8924,2647,3971],[9489,2925,4387],[10084,3229,4844]]},
    "Kelari, the Tainted Sands": {"command":true,"added":1,"skill":"Kelari's Brutality","rate":0.2,"crit":15,"types":["physical"],"levels":[
      [83,7,11],[150,11,16],[223,15,23],[300,20,30],[382,25,38],[471,31,47],[565,38,58],[665,46,69],[772,55,83],[886,65,97],[1007,76,114],[1135,89,133],[1272,102,154],[1417,118,177],[1571,135,203],[1734,155,232],[1907,176,264],[2091,200,300],[2285,227,340],[2490,256,384],[2708,289,433],[2938,325,487],[3181,365,548],[3438,409,614],[3709,458,688],[3995,513,769],[4298,572,858],[4617,638,957],[4953,711,1067],[5308,791,1187],[5682,880,1319],[6077,977,1465],[6492,1084,1626],[6930,1202,1802],[7391,1331,1997],[7876,1474,2210],[8387,1630,2445],[8924,1802,2703],[9489,1991,2986],[10084,2198,3297]]},
    "Navira, the Last Mirage": {"command":true,"added":1,"skill":"Navira's Embrace","rate":0.0666000666000666,"crit":0,"types":[],"levels":[
      [83],[150],[223],[300],[382],[471],[565],[665],[772],[886],[1007],[1135],[1272],[1417],[1571],[1734],[1907],[2091],[2285],[2490],[2708],[2938],[3181],[3438],[3709],[3995],[4298],[4617],[4953],[5308],[5682],[6077],[6492],[6930],[7391],[7876],[8387],[8924],[9489],[10084]]},
    "Kelari's Malediction": {"command":true,"added":1,"skill":"Sandblast","rate":1,"crit":15,"types":["physical"],"levels":[
      [33,12,18],[60,18,28],[89,26,39],[120,34,51],[152,44,66],[188,55,82],[226,67,101],[266,82,122],[308,98,147],[354,116,174],[402,137,205],[454,160,241],[508,187,280],[566,217,325],[628,250,375],[693,288,432],[762,330,495],[836,377,566],[914,430,645],[996,489,734],[1083,556,833],[1175,630,944],[1272,712,1068],[1375,804,1206],[1483,906,1359],[1598,1020,1530],[1719,1147,1720],[1846,1287,1931],[1981,1444,2166],[2123,1617,2426],[2272,1810,2715],[2430,2024,3036],[2596,2261,3391],[2772,2523,3785],[2956,2814,4222],[3150,3136,4705],[3354,3493,5239],[3569,3887,5831],[3795,4323,6485],[4033,4805,7208]]},

    "Skeletal Warrior": {"added":0.7,"skill":"Basic Attack","rate":1.0,"crit":5,"types":["physical"],"levels":[
      [73,1,3],[132,3,6],[196,4,9],[264,6,12],[336,8,16],[414,11,20],[497,14,26],[585,17,31],[679,20,38],[779,24,45],[886,28,53],[998,33,62],[1119,39,72],[1246,45,83],[1382,51,96],[1525,59,111],[1678,68,126],[1840,77,143],[2010,88,163],[2191,99,185],[2383,112,209],[2585,126,235],[2799,142,264],[3025,160,297],[3263,179,333],[3515,201,374],[3782,224,417],[4062,250,465],[4358,279,519],[4671,311,578],[5000,346,643],[5347,385,715],[5712,427,794],[6098,474,880],[6504,525,976],[6930,582,1081],[7380,644,1196],[7853,712,1324],[8350,787,1463],[8873,870,1616]]},
    "Skeletal Sniper": {"added":1.15,"skill":"Basic Attack","rate":0.66666667,"crit":5,"types":["physical"],"levels":[
      [45,3,5],[82,5,10],[122,8,14],[165,11,20],[210,14,26],[259,18,34],[310,23,43],[365,28,52],[424,33,62],[487,40,74],[553,47,88],[624,55,103],[699,64,119],[779,74,137],[864,85,158],[953,98,182],[1048,111,207],[1150,127,236],[1256,144,269],[1369,164,304],[1489,185,343],[1615,208,387],[1749,234,435],[1890,263,488],[2039,295,548],[2197,330,614],[2363,369,686],[2539,412,765],[2724,459,853],[2919,511,950],[3125,569,1056],[3342,632,1175],[3570,702,1305],[3811,779,1447],[4065,863,1604],[4331,957,1777],[4612,1058,1965],[4908,1171,2175],[5218,1294,2403],[5546,1429,2655]]},
    "Skeletal Arsonist": {"added":0.7,"skill":"Fire Bomb","rate":1.0,"crit":5,"types":["physical","fire"],"levels":[
      [41,0,1,1,2],[74,1,2,2,4],[110,1,3,3,6],[149,2,4,4,8],[189,2,5,6,11],[233,3,6,8,14],[279,4,8,10,18],[329,5,9,12,22],[382,6,11,14,27],[438,7,14,17,31],[498,8,16,20,37],[562,10,19,23,43],[629,12,22,27,50],[701,14,25,31,58],[778,15,29,36,67],[858,18,33,41,78],[943,20,38,48,88],[1035,23,43,54,100],[1130,26,49,62,114],[1232,30,56,69,130],[1340,34,63,78,146],[1454,38,71,88,165],[1574,43,79,99,185],[1701,48,89,112,208],[1835,54,100,125,233],[1977,60,112,141,262],[2127,67,125,157,292],[2285,75,140,175,326],[2452,84,156,195,363],[2627,93,173,218,405],[2813,104,193,242,450],[3008,116,215,270,500],[3213,128,238,299,556],[3430,142,264,332,616],[3659,158,293,368,683],[3898,175,324,407,757],[4151,193,359,451,837],[4417,214,397,498,927],[4696,236,439,551,1024],[4991,261,485,609,1131]]},
    "Skeletal Storm Mage": {"added":1,"skill":"Arc","rate":0.8,"crit":9,"types":["lightning"],"levels":[
      [37,1,11],[67,1,17],[100,1,24],[135,2,32],[172,2,40],[212,3,50],[254,3,61],[299,4,74],[348,5,88],[399,5,103],[453,6,121],[511,7,141],[573,9,163],[638,10,188],[707,11,216],[781,13,246],[859,15,281],[942,17,319],[1029,19,361],[1121,21,408],[1220,24,460],[1323,27,517],[1432,31,581],[1549,34,652],[1670,38,730],[1799,43,816],[1935,48,911],[2080,53,1016],[2231,60,1132],[2391,66,1260],[2559,74,1400],[2737,82,1555],[2924,91,1726],[3121,101,1913],[3329,112,2119],[3548,123,2346],[3778,137,2595],[4020,151,2869],[4275,167,3169],[4542,184,3499]]},
    "Skeletal Frost Mage": {"added":1,"skill":"Ice Shard","rate":0.8,"crit":11,"types":["cold"],"levels":[
      [37,4,6],[67,6,9],[100,9,13],[135,11,17],[172,14,22],[212,18,27],[254,22,32],[299,26,39],[348,30,46],[399,36,54],[453,42,62],[511,48,72],[573,55,83],[638,63,95],[707,72,108],[781,82,123],[859,92,139],[942,104,156],[1029,117,176],[1121,132,198],[1220,148,221],[1323,165,247],[1432,184,276],[1549,205,307],[1670,228,342],[1799,253,380],[1935,281,421],[2080,311,466],[2231,344,516],[2391,380,570],[2559,420,630],[2737,463,695],[2924,510,766],[3121,562,843],[3329,619,928],[3548,680,1020],[3778,747,1121],[4020,820,1231],[4275,900,1350],[4542,987,1481]]},
    "Skeletal Reaver": {"added":0.46,"skill":"Basic Attack","rate":1.20481928,"crit":5,"types":["physical"],"levels":[
      [58,1,2],[105,2,4],[156,3,5],[210,4,8],[267,5,10],[329,7,13],[395,9,17],[465,11,20],[540,13,25],[620,16,29],[704,18,35],[794,22,41],[890,25,47],[991,29,55],[1099,34,63],[1213,39,72],[1334,44,83],[1463,50,94],[1599,57,107],[1743,65,121],[1895,74,137],[2056,83,154],[2226,93,174],[2406,105,195],[2596,118,219],[2796,132,245],[3008,147,274],[3231,164,306],[3467,183,341],[3715,204,380],[3977,227,422],[4253,253,470],[4544,281,522],[4851,311,578],[5173,345,641],[5513,382,711],[5870,423,786],[6246,468,870],[6642,517,961],[7058,571,1062]]},
    "Skeletal Brute": {"added":2.4,"skill":"Basic Attack","rate":0.57142857,"crit":5,"types":["physical"],"levels":[
      [99,6,12],[180,11,21],[267,16,31],[360,23,43],[458,30,56],[565,38,71],[678,48,90],[798,58,109],[926,70,131],[1063,84,156],[1208,99,184],[1362,115,215],[1526,134,249],[1700,154,287],[1885,178,330],[2080,204,380],[2288,233,433],[2509,265,492],[2742,302,561],[2988,342,636],[3249,386,717],[3525,435,808],[3817,488,907],[4125,549,1020],[4450,616,1145],[4794,690,1282],[5157,771,1432],[5540,860,1597],[5943,959,1781],[6369,1068,1984],[6818,1187,2205],[7292,1320,2452],[7790,1466,2723],[8316,1626,3020],[8869,1802,3347],[9451,1997,3709],[10064,2209,4102],[10708,2444,4539],[11386,2701,5016],[12100,2983,5541]]},
    "Skeletal Cleric": {"added":0.65,"skill":"Heal Buff","rate":1.0,"crit":0,"types":[],"levels":[
      [37],[67],[100],[135],[172],[212],[254],[299],[348],[399],[453],[511],[573],[638],[707],[781],[859],[942],[1029],[1121],[1220],[1323],[1432],[1549],[1670],[1799],[1935],[2080],[2231],[2391],[2559],[2737],[2924],[3121],[3329],[3548],[3778],[4020],[4275],[4542]]},
    "Raging Spirits": {"added":0.7,"skill":"Basic Attack","rate":1,"crit":5,"types":["physical","fire"],"levels":[
      [20,1,1,1,2],[37,1,2,2,4],[55,2,2,4,6],[75,2,3,5,8],[95,3,5,7,11],[117,4,6,8,13],[141,5,7,11,17],[166,6,9,13,20],[193,7,11,16,25],[221,8,13,20,29],[251,10,15,23,34],[283,11,17,27,40],[318,13,20,31,47],[354,15,23,36,54],[392,18,27,41,62],[433,20,31,48,71],[476,23,35,54,81],[522,26,40,62,92],[571,30,45,70,106],[622,34,51,80,120],[677,38,58,90,135],[734,44,65,102,152],[795,49,73,113,171],[859,55,82,128,192],[927,62,92,144,216],[998,69,104,161,241],[1074,77,116,180,270],[1154,86,129,200,301],[1238,96,144,223,335],[1327,107,160,249,374],[1420,119,178,277,415],[1519,132,198,308,462],[1623,146,220,342,513],[1732,163,244,379,569],[1847,180,270,420,631],[1969,200,299,465,699],[2096,221,331,515,773],[2231,244,367,570,855],[2372,270,405,630,945],[2521,298,447,696,1044]]},
    "Unearth": {"added":0.75,"skill":"Basic Attack","rate":0.94339623,"crit":5,"types":["physical"],"levels":[
      [29,2,3],[52,3,6],[78,5,9],[105,7,13],[133,9,17],[164,12,22],[197,15,28],[232,18,34],[270,22,40],[310,26,48],[352,30,57],[397,36,67],[445,42,78],[495,48,89],[549,55,103],[606,64,118],[667,72,135],[731,82,154],[799,94,175],[871,107,198],[947,120,224],[1028,135,252],[1113,152,283],[1203,171,318],[1298,192,357],[1398,215,400],[1504,240,447],[1615,268,499],[1733,299,556],[1857,333,620],[1988,371,689],[2126,412,766],[2272,458,851],[2425,508,943],[2586,563,1046],[2756,624,1159],[2935,690,1282],[3123,763,1418],[3321,844,1567],[3529,932,1731]]},
    "Raise Zombie": {"added":0.75,"skill":"Basic Attack","rate":0.8,"crit":5,"types":["physical"],"levels":[
      [58,2,3],[105,3,6],[156,5,9],[210,7,13],[267,9,17],[329,12,22],[395,15,28],[465,18,34],[540,22,40],[620,26,48],[704,30,57],[794,36,67],[890,42,78],[991,48,89],[1099,55,103],[1213,64,118],[1334,72,135],[1463,82,154],[1599,94,175],[1743,107,198],[1895,120,224],[2056,135,252],[2226,152,283],[2406,171,318],[2596,192,357],[2796,215,400],[3008,240,447],[3231,268,499],[3467,299,556],[3715,333,620],[3977,371,689],[4253,412,766],[4544,458,851],[4851,508,943],[5173,563,1046],[5513,624,1159],[5870,690,1282],[6246,763,1418],[6642,844,1567],[7058,932,1731]]},
    "Summon Infernal Hound": {"added":1.25,"skill":"Basic Attack","rate":1.33333333,"crit":5,"types":["physical"],"levels":[
      [73,3,6],[132,6,11],[196,8,16],[264,12,22],[336,15,29],[414,20,37],[497,25,47],[585,30,56],[679,36,68],[779,43,81],[886,51,95],[998,60,112],[1119,70,130],[1246,80,149],[1382,92,172],[1525,106,198],[1678,121,225],[1840,138,256],[2010,157,292],[2191,178,331],[2383,201,373],[2585,226,420],[2799,254,472],[3025,286,531],[3263,321,596],[3515,359,667],[3782,401,745],[4062,448,832],[4358,499,927],[4671,556,1033],[5000,618,1148],[5347,687,1277],[5712,763,1418],[6098,847,1573],[6504,938,1743],[6930,1040,1932],[7380,1150,2136],[7853,1273,2364],[8350,1407,2613],[8873,1554,2886]]},
  };

  // Additional selectable PoB minion actions. Index 1 is the default in
  // minionBases. The remaining order follows Data/Minions.lua. Each row
  // holds unmodified Life and the chosen action's first stored hit range.
  const djinnActions={
    "Ruzhan, the Blazing Sword":[
      {"node":64591,"skill":"Ruzhan's Gambit","rate":0.12470382840753,"crit":0,"types":["fire"],"levels":[
        [83,5,7],[150,7,11],[223,10,15],[300,14,20],[382,17,26],[471,21,32],[565,26,39],[665,32,47],[772,38,56],[886,44,66],[1007,52,78],[1135,60,91],[1272,70,105],[1417,80,121],[1571,92,138],[1734,105,158],[1907,120,180],[2091,136,205],[2285,154,232],[2490,175,262],[2708,197,295],[2938,222,332],[3181,249,373],[3438,279,419],[3709,312,469],[3995,349,524],[4298,390,585],[4617,435,653],[4953,485,727],[5308,539,809],[5682,599,899],[6077,666,999],[6492,739,1108],[6930,819,1229],[7391,907,1361],[7876,1004,1506],[8387,1111,1666],[8924,1228,1842],[9489,1357,2035],[10084,1498,2247]]},
      {"node":25683,"skill":"Ruzhan's Reckoning","rate":0.083250083250083,"crit":7,"types":["fire"],"levels":[
        [83,11,17],[150,17,25],[223,23,35],[300,31,46],[382,40,59],[471,50,74],[565,61,91],[665,74,111],[772,89,133],[886,105,158],[1007,124,186],[1135,145,218],[1272,169,254],[1417,196,295],[1571,227,340],[1734,261,391],[1907,299,449],[2091,342,513],[2285,390,585],[2490,444,666],[2708,504,756],[2938,571,856],[3181,645,968],[3438,729,1093],[3709,821,1232],[3995,925,1387],[4298,1040,1559],[4617,1167,1751],[4953,1309,1963],[5308,1466,2200],[5682,1641,2462],[6077,1835,2752],[6492,2050,3075],[6930,2288,3432],[7391,2552,3828],[7876,2844,4266],[8387,3167,4750],[8924,3524,5287],[9489,3920,5880],[10084,4357,6535]]},
      {"node":14131,"skill":"Ruzhan's Fury","rate":0.14226774790155,"crit":7,"types":["fire"],"levels":[
        [83,4,6],[150,6,8],[223,8,12],[300,10,15],[382,13,20],[471,16,24],[565,20,30],[665,24,36],[772,28,42],[886,33,50],[1007,39,59],[1135,46,68],[1272,53,79],[1417,61,91],[1571,70,104],[1734,80,119],[1907,91,136],[2091,103,154],[2285,116,175],[2490,132,197],[2708,148,223],[2938,167,251],[3181,188,281],[3438,210,316],[3709,236,353],[3995,263,395],[4298,294,441],[4617,328,492],[4953,365,548],[5308,407,610],[5682,452,678],[6077,502,753],[6492,557,836],[6930,618,926],[7391,684,1026],[7876,757,1136],[8387,838,1257],[8924,926,1389],[9489,1023,1535],[10084,1130,1694]]},
    ],
    "Navira, the Last Mirage":[
      {"node":10561,"skill":"Navira's Fracturing","rate":0.1993620414673,"crit":12,"types":["cold"],"levels":[
        [83,58,86],[150,88,131],[223,122,183],[300,162,243],[382,208,311],[471,260,390],[565,319,479],[665,387,581],[772,464,696],[886,551,827],[1007,650,975],[1135,762,1143],[1272,887,1331],[1417,1029,1544],[1571,1188,1782],[1734,1367,2050],[1907,1568,2351],[2091,1792,2688],[2285,2044,3066],[2490,2325,3488],[2708,2639,3959],[2938,2990,4485],[3181,3382,5072],[3438,3818,5727],[3709,4304,6456],[3995,4844,7267],[4298,5446,8169],[4617,6115,9172],[4953,6858,10286],[5308,7682,11524],[5682,8598,12897],[6077,9613,14420],[6492,10739,16108],[6930,11986,17980],[7391,13368,20052],[7876,14898,22347],[8387,16591,24887],[8924,18464,27696],[9489,20536,30803],[10084,22825,34238]]},
      {"node":43426,"skill":"Navira's Well","rate":0.083250083250083,"crit":0,"types":[]},
      {"node":45602,"skill":"Navira's Oasis","rate":0.12470382840753,"crit":0,"types":[]},
    ],
    "Kelari, the Tainted Sands":[
      {"node":23265,"skill":"Kelari's Deception","rate":0.2,"crit":15,"types":["physical"],"levels":[
        [83,20,30],[150,31,46],[223,43,64],[300,57,85],[382,73,109],[471,91,137],[565,112,168],[665,136,204],[772,163,245],[886,194,291],[1007,229,343],[1135,268,402],[1272,312,468],[1417,362,543],[1571,418,627],[1734,481,721],[1907,551,827],[2091,630,945],[2285,719,1078],[2490,817,1226],[2708,928,1392],[2938,1051,1577],[3181,1189,1783],[3438,1342,2013],[3709,1513,2270],[3995,1703,2555],[4298,1915,2872],[4617,2150,3225],[4953,2411,3616],[5308,2701,4051],[5682,3023,4534],[6077,3380,5070],[6492,3776,5663],[6930,4214,6321],[7391,4700,7050],[7876,5238,7857],[8387,5833,8750],[8924,6492,9737],[9489,7220,10830],[10084,8025,12037]]},
      {"node":25653,"skill":"Kelari's Judgement","rate":0.083250083250083,"crit":15,"types":["physical"],"levels":[
        [83,20,30],[150,30,45],[223,42,63],[300,56,84],[382,71,107],[471,89,134],[565,110,165],[665,133,200],[772,160,239],[886,190,284],[1007,224,335],[1135,262,393],[1272,305,458],[1417,354,531],[1571,409,613],[1734,470,705],[1907,539,809],[2091,616,924],[2285,703,1054],[2490,800,1199],[2708,908,1361],[2938,1028,1542],[3181,1163,1744],[3438,1313,1969],[3709,1480,2220],[3995,1666,2499],[4298,1873,2809],[4617,2103,3154],[4953,2358,3537],[5308,2642,3963],[5682,2956,4435],[6077,3306,4958],[6492,3693,5539],[6930,4122,6182],[7391,4597,6895],[7876,5123,7684],[8387,5705,8558],[8924,6349,9524],[9489,7061,10592],[10084,7849,11773]]},
    ],
  };
  function minionAction(name,build,idx) {
    const base=minionBases[name];
    if (!base?.command) return base;
    const selected=build.skillMeta?.[idx]?.skillMinionSkill??build.skillDetails?.[idx]?.gems?.[0]?.skillMinionSkill;
    const action=djinnActions[name]?.[selected-2];
    if (!action || !build.ids?.includes(action.node)) return base;
    return {...base,...action};
  }

  // The summoning gem and the actor's own hit have distinct support
  // targets. A legal spell support on Unearth need not affect its minion.
  function minionTarget(name,build,idx) {
    const base=minionAction(name,build,idx);
    if (!base) return null;
    const types=base.types.length ? ["Minion","Hit"] : ["Minion"];
    if (base.command) {
      types.push("CommandableMinion","Spell");
      if (base.skill!=="Navira's Well") types.push("Area");
      if (base.skill==="Kelari's Brutality" || base.skill==="Ruzhan's Fury") types.push("Projectile");
    }
    else if (/Mage|Cleric/.test(name)) types.push("Spell");
    else if (/Arsonist|Sniper/.test(name)) types.push("Attack","RangedAttack","Projectile");
    else types.push("Attack","Melee");
    if (name==="Skeletal Arsonist") types.push("Area","Grenade");
    if (name==="Skeletal Frost Mage") types.push("Projectile");
    return {skillTypes:types};
  }

  // Compile unconditional actor lines from the 1.0 gem, once per socket
  // group. Both the reservation pass and the actor consume this result.
  function minionSupports(links, target) {
    const fx={level:0,inc:{},more:{},extra:{},flat:{}};
    const add=(obj,k,value)=>obj[k]=(obj[k]||0)+Number(value);
    const multiply=(k,v)=>fx.more[k]=(fx.more[k]??1)*v;
    const spell=target.skillTypes.includes("Spell");
    for (const link of links) {
      if (!link.minion) continue;
      for (const {text} of link.gem.statLines || []) {
        if (!text) continue;
        const line=text.toLowerCase();
        let m;
        if ((m=line.match(/^\+(\d+) to level of supported minion skills$/))) fx.level+=Number(m[1]);
        if (line==="minions from supported skills are gigantic") {
          multiply("life",1.2);
          multiply("damage",1.2);
        }
        if (!/^(minions from supported skills|supported skills|supported spells|supported attacks) /.test(line)) continue;
        if (line.startsWith(spell?"supported attacks ":"supported spells ")) continue;
        const effect=line.replace(/^(minions from supported skills|supported skills|supported spells|supported attacks) /,"");
        if (effect==="cannot deal critical hits") fx.noCrit=true;
        if ((m=effect.match(/^gain (\d+)% of damage as extra (physical|cold|lightning|fire|chaos) damage$/)))
          add(fx.extra,m[2],m[1]);
        if ((m=effect.match(/^(?:deal|have) (\d+) to (\d+) added (physical|cold|lightning|fire|chaos) damage$/))) {
          add(fx.flat,m[3]+"Min",m[1]);
          add(fx.flat,m[3]+"Max",m[2]);
        }
        if ((m=effect.match(/^deal no (elemental|physical|cold|lightning|fire|chaos) damage$/))) multiply(m[1],0);
        if (!(m=effect.match(/^(?:deal|have) (\d+)% (more|less|increased|reduced) (.+)$/))) continue;
        const v=Number(m[1])*(/less|reduced/.test(m[2])?-1:1);
        const key={"hit damage":"damage","damage":"damage","maximum physical hit damage":"maxPhysical",
          "area damage":target.skillTypes.includes("Area") && "damage",
          "spell damage":spell && "damage",
          "projectile damage":target.skillTypes.includes("Projectile") && "damage",
          "maximum life":"life","critical hit chance":"crit","critical damage bonus":"bonus",
          [spell?"cast speed":"attack speed"]:"speed","attack and cast speed":"speed"}[m[3]];
        const kinds=m[3].match(/^((?:elemental|physical|fire|cold|lightning|chaos)(?: and (?:fire|cold|lightning))?) damage$/);
        for (const k of key?[key]:kinds?kinds[1].split(" and "):[]) {
          if (/more|less/.test(m[2])) multiply(k,1+v/100);
          else add(fx.inc,k,v);
        }
      }
    }
    return fx;
  }
  return { minionAction,minionTarget,minionSupports,minionBases, consumableMod,applyConsumables,rangedRule, applyRanged, applyActorEffects, totemLimit, monkRule, applyMonk, eventRule, gloryCost, inferBuildContext, withLinks, explicitUptime, buffUptime, defaults, companions, isCompanion, protection, hitPool, applyKnight };
});
