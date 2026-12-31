/* Exile Atlas — Canonical PoE 2 Skill & Support Gem Tagging Runtime (PR #45)
 *
 * Standalone runtime module (window.AtlasGemTags) backed by public/data/gem-tags.json.
 * - Exposes getSkillTags(name), getSupportTags(name), findGemsByTag(tagId),
 *   annotateGemText(text), getTagMeta(tagId), and getDisplayTags(name, kind).
 * - Automatically delegates text annotation / cross-domain registry to shared
 *   window.AtlasTags (PR #44) when loaded, and runs 100% standalone with its own
 *   longest-match word-boundary keyword annotator and PoE 2 definition card otherwise.
 */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.AtlasGemTags = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  "use strict";

  const DATA_URL = "data/gem-tags.json";

  // Curated high-signal filter strip tags (used when suggesting popular filters)
  const POPULAR_TAG_IDS = [
    "fire",
    "cold",
    "lightning",
    "physical",
    "chaos",
    "poison",
    "bleed",
    "ignite",
    "freeze",
    "shock",
    "attack",
    "spell",
    "melee",
    "projectile",
    "area_of_effect",
    "minion",
    "rage",
    "glory",
    "armour_break",
    "critical",
    "aftershock",
    "combo",
  ];

  // Longest-match PoE 2 keyword dictionary (surface phrases -> canonical snake_case tagId)
  // Ordered automatically by descending phrase length at compile time.
  const KEYWORD_SYNONYMS = [
    // Multi-word mechanics / statuses / defences / weapons (matched before single words)
    ["Fully Broken Armour", "armour_break"],
    ["Broken Armour", "armour_break"],
    ["Armour Break", "armour_break"],
    ["Heavy Stunned", "heavy_stun"],
    ["Heavy Stuns", "heavy_stun"],
    ["Heavy Stun", "heavy_stun"],
    ["Culling Strike", "culling_strike"],
    ["Ancestrally Boosted", "ancestrally_boosted"],
    ["Consecrated Ground", "consecrated_ground"],
    ["Jagged Ground", "jagged_ground"],
    ["Shocked Ground", "shocked_ground"],
    ["Chilled Ground", "chilled_ground"],
    ["Ignited Ground", "ignited_ground"],
    ["Burning Ground", "ignited_ground"],
    ["Endurance Charges", "endurance_charge"],
    ["Endurance Charge", "endurance_charge"],
    ["Frenzy Charges", "frenzy_charge"],
    ["Frenzy Charge", "frenzy_charge"],
    ["Power Charges", "power_charge"],
    ["Power Charge", "power_charge"],
    ["Energy Shield", "energy_shield"],
    ["Life Regeneration", "life_regeneration"],
    ["Area of Effect", "area_of_effect"],
    ["Critical Damage", "critical"],
    ["Critical Weakness", "critical"],
    ["Critical Strikes", "critical"],
    ["Critical Strike", "critical"],
    ["Critical Hits", "critical"],
    ["Critical Hit", "critical"],
    ["Critically Hit", "critical"],
    ["Two-Handed", "two_handed"],
    ["One-Handed", "one_handed"],
    ["Dual Wielding", "dual_wield"],
    ["Dual Wield", "dual_wield"],
    ["Runic Ward", "ward"],
    ["Active Block", "block"],
    ["Quarterstaves", "quarterstaff"],
    ["Quarterstaff", "quarterstaff"],

    // Ailments (inflected forms)
    ["Electrocuted", "electrocute"],
    ["Electrocute", "electrocute"],
    ["Flammability", "ignite"],
    ["Poisoning", "poison"],
    ["Poisoned", "poison"],
    ["Poisons", "poison"],
    ["Poison", "poison"],
    ["Bleeding", "bleed"],
    ["Bleeds", "bleed"],
    ["Bleed", "bleed"],
    ["Igniting", "ignite"],
    ["Ignited", "ignite"],
    ["Ignites", "ignite"],
    ["Ignite", "ignite"],
    ["Freezing", "freeze"],
    ["Freezes", "freeze"],
    ["Frozen", "freeze"],
    ["Freeze", "freeze"],
    ["Chilling", "chill"],
    ["Chilled", "chill"],
    ["Chills", "chill"],
    ["Chill", "chill"],
    ["Shocking", "shock"],
    ["Shocked", "shock"],
    ["Shocks", "shock"],
    ["Shock", "shock"],
    ["Scorched", "scorch"],
    ["Scorch", "scorch"],
    ["Brittle", "brittle"],
    ["Sapped", "sap"],

    // Mechanics & Statuses
    ["Aftershocks", "aftershock"],
    ["Aftershock", "aftershock"],
    ["Magnitude", "magnitude"],
    ["Presence", "presence"],
    ["Exposure", "exposure"],
    ["Withering", "withered"],
    ["Withered", "withered"],
    ["Wither", "withered"],
    ["Impaling", "impale"],
    ["Impaled", "impale"],
    ["Impales", "impale"],
    ["Impale", "impale"],
    ["Knockback", "knockback"],
    ["Deflection", "deflection"],
    ["Infusions", "infusion"],
    ["Infusion", "infusion"],
    ["Remnants", "remnant"],
    ["Remnant", "remnant"],
    ["Consuming", "consume"],
    ["Consumes", "consume"],
    ["Consumed", "consume"],
    ["Consume", "consume"],
    ["Detonating", "detonate"],
    ["Detonates", "detonate"],
    ["Detonated", "detonate"],
    ["Detonator", "detonate"],
    ["Detonate", "detonate"],
    ["Payoff", "pay_off"],
    ["Blinding", "blind"],
    ["Blinded", "blind"],
    ["Blinds", "blind"],
    ["Blind", "blind"],
    ["Maimed", "maim"],
    ["Maims", "maim"],
    ["Maim", "maim"],
    ["Dazed", "daze"],
    ["Daze", "daze"],
    ["Stunned", "stun"],
    ["Stuns", "stun"],
    ["Stun", "stun"],
    ["Pinned", "pin"],
    ["Pinning", "pin"],
    ["Chaining", "chain"],
    ["Chains", "chain"],
    ["Chain", "chain"],
    ["Piercing", "pierce"],
    ["Pierces", "pierce"],
    ["Pierce", "pierce"],
    ["Forking", "fork"],
    ["Forks", "fork"],
    ["Fork", "fork"],
    ["Recoup", "recoup"],
    ["Leech", "leech"],
    ["Lucky", "lucky"],
    ["Combo", "combo"],
    ["Glory", "glory"],
    ["Rage", "rage"],
    ["Spirit", "spirit"],

    // Damage types
    ["Elemental", "elemental"],
    ["Lightning", "lightning"],
    ["Physical", "physical"],
    ["Chaos", "chaos"],
    ["Cold", "cold"],
    ["Fire", "fire"],

    // Defences
    ["Evasion", "evasion"],
    ["Armour", "armour"],
    ["Block", "block"],

    // Delivery / Skill categories
    ["Channelling", "channeling"],
    ["Channelled", "channeling"],
    ["Channeling", "channeling"],
    ["Projectiles", "projectile"],
    ["Projectile", "projectile"],
    ["Shapeshifting", "shapeshift"],
    ["Shapeshift", "shapeshift"],
    ["Companions", "companion"],
    ["Companion", "companion"],
    ["Offerings", "offering"],
    ["Offering", "offering"],
    ["Warcries", "warcry"],
    ["Warcry", "warcry"],
    ["Heralds", "herald"],
    ["Herald", "herald"],
    ["Banners", "banner"],
    ["Banner", "banner"],
    ["Minions", "minion"],
    ["Minion", "minion"],
    ["Totems", "totem"],
    ["Totem", "totem"],
    ["Curses", "curse"],
    ["Curse", "curse"],
    ["Hazards", "hazard"],
    ["Hazard", "hazard"],
    ["Auras", "aura"],
    ["Aura", "aura"],
    ["Slams", "slam"],
    ["Slam", "slam"],
    ["Strikes", "strike"],
    ["Strike", "strike"],
    ["Melee", "melee"],
    ["Attacks", "attack"],
    ["Attack", "attack"],
    ["Spells", "spell"],
    ["Spell", "spell"],
    ["Traps", "trap"],
    ["Trap", "trap"],
    ["Nova", "nova"],
    ["Duration", "duration"],
    ["Triggered", "trigger"],
    ["Trigger", "trigger"],
    ["Meta", "meta"],
    ["Mana", "mana"],
    ["Life", "life"],
  ];

  function escapeRegex(s) {
    return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function escapeHtml(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  // Compile deterministic longest-match word-boundary regex
  const SORTED_KEYWORDS = KEYWORD_SYNONYMS.slice().sort(
    (a, b) => b[0].length - a[0].length || a[0].localeCompare(b[0]),
  );
  const KEYWORD_TO_TAG = new Map();
  for (const [phrase, tagId] of SORTED_KEYWORDS) {
    KEYWORD_TO_TAG.set(phrase.toLowerCase(), tagId);
  }
  const KEYWORD_REGEX = new RegExp(
    "\\b(" + SORTED_KEYWORDS.map(([p]) => escapeRegex(p)).join("|") + ")\\b",
    "gi",
  );

  // Runtime state
  let data = null;
  let loadPromise = null;
  let skillsLower = new Map();
  let supportsLower = new Map();
  let domainRegistered = false;
  const readyListeners = new Set();

  function rebuildLowerIndexes() {
    skillsLower = new Map();
    supportsLower = new Map();
    if (!data) return;
    for (const name of Object.keys(data.skills || {})) {
      skillsLower.set(name.toLowerCase(), name);
    }
    for (const name of Object.keys(data.supports || {})) {
      supportsLower.set(name.toLowerCase(), name);
    }
  }

  function registerWithAtlasTags() {
    if (domainRegistered || !data) return;
    const shared = root && root.AtlasTags;
    if (!shared) return;
    let registered = false;
    // PR #44 AtlasTags.registerGemTags expects { skills, supports } (without object-valued byTag)
    if (typeof shared.registerGemTags === "function") {
      try {
        shared.registerGemTags({
          version: data.version,
          source: data.source,
          skills: data.skills,
          supports: data.supports,
          byTagRole: data.byTagRole || null,
        });
        registered = true;
      } catch {
        // Non-fatal
      }
    }
    if (typeof shared.registerDomain === "function") {
      try {
        shared.registerDomain("gems", {
          version: data.version,
          source: data.source,
          tags: data.tags,
          skills: data.skills,
          supports: data.supports,
          byTag: data.byTag,
          getSkillTags,
          getSupportTags,
          findGemsByTag,
          annotateGemText,
          renderTagCardHtml,
          triggerFilterByTag,
          triggerHighlightPassivesByTag,
        });
        registered = true;
      } catch {
        // Non-fatal if shared registry shape differs
      }
    }
    if (registered) domainRegistered = true;
  }

  function hydrate(payload) {
    if (!payload || typeof payload !== "object") return false;
    data = payload;
    rebuildLowerIndexes();
    registerWithAtlasTags();
    for (const fn of readyListeners) {
      try {
        fn(data);
      } catch {
        // ignore listener errors
      }
    }
    return true;
  }

  function load(url) {
    if (data) return Promise.resolve(data);
    if (loadPromise) return loadPromise;
    const targetUrl = url || DATA_URL;
    if (typeof fetch !== "function") {
      return Promise.resolve(null);
    }
    loadPromise = fetch(targetUrl, { cache: "no-cache" })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (json && json.skills && json.supports) {
          hydrate(json);
          return data;
        }
        return null;
      })
      .catch(() => {
        loadPromise = null;
        return null;
      });
    return loadPromise;
  }

  function onReady(fn) {
    if (typeof fn !== "function") return;
    if (data) {
      fn(data);
      return;
    }
    readyListeners.add(fn);
  }

  function isReady() {
    return Boolean(data);
  }

  function getData() {
    return data;
  }

  function getTagMeta(tagId) {
    const id = String(tagId || "").trim().toLowerCase();
    if (!id) return null;
    if (data && data.tags && data.tags[id]) return data.tags[id];
    const shared = root && root.AtlasTags;
    if (shared && typeof shared.getTag === "function") {
      const st = shared.getTag(id);
      if (st) return st;
    }
    return {
      id,
      label: id
        .split("_")
        .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ""))
        .join(" "),
      category: "mechanic",
      summary: "Path of Exile 2 canonical mechanic tag.",
    };
  }

  function getSkillTags(name) {
    if (!data || !name) return null;
    const key = String(name).trim();
    if (data.skills[key]) return { name: key, ...data.skills[key] };
    const canon = skillsLower.get(key.toLowerCase());
    if (canon && data.skills[canon]) return { name: canon, ...data.skills[canon] };
    return null;
  }

  function getSupportTags(name) {
    if (!data || !name) return null;
    const key = String(name).trim();
    if (data.supports[key]) return { name: key, ...data.supports[key] };
    const canon = supportsLower.get(key.toLowerCase());
    if (canon && data.supports[canon]) return { name: canon, ...data.supports[canon] };
    return null;
  }

  function getGemTags(name, kindHint) {
    if (kindHint === "support") return getSupportTags(name) || getSkillTags(name);
    if (kindHint === "active") return getSkillTags(name) || getSupportTags(name);
    return getSkillTags(name) || getSupportTags(name);
  }

  function findGemsByTag(tagId) {
    const id = String(tagId || "").trim().toLowerCase();
    const meta = getTagMeta(id);
    if (!data || !id || !data.byTag || !data.byTag[id]) {
      return { tag: meta, skills: [], supports: [], total: 0 };
    }
    const bucket = data.byTag[id];
    const skills = Array.isArray(bucket.skills) ? bucket.skills.slice() : [];
    const supports = Array.isArray(bucket.supports) ? bucket.supports.slice() : [];
    return {
      tag: meta,
      skills,
      supports,
      total: skills.length + supports.length,
    };
  }

  /**
   * Returns concise, high-signal canonical tags balanced across categories for UI chips
   * on skill rows and gem hover tooltips (e.g. Attack · Melee · Cold · Freeze · Sword).
   */
  const PRIMARY_DELIVERY_ORDER = [
    "attack", "spell", "melee", "ranged", "slam", "strike", "projectile",
    "minion", "companion", "totem", "warcry", "herald", "aura", "curse", "mark",
    "meta", "trigger", "channeling", "shapeshift", "trap", "banner", "guard",
    "offering", "blink", "travel", "buff", "area_of_effect", "nova", "hazard",
    "duration", "reservation", "movement",
  ];
  const PRIMARY_AILMENT_ORDER = [
    "freeze", "poison", "bleed", "ignite", "shock", "electrocute", "chill",
    "brittle", "scorch", "sap",
  ];
  const PRIMARY_DAMAGE_ORDER = [
    "fire", "cold", "lightning", "chaos", "physical", "elemental",
  ];

  function getDisplayTags(name, kindHint, maxCount) {
    const cap = Number.isFinite(maxCount) ? maxCount : 6;
    const rec = getGemTags(name, kindHint);
    if (!rec || !Array.isArray(rec.tags) || !rec.tags.length) return [];

    const set = new Set(rec.tags);
    const hasSpecificElement = set.has("fire") || set.has("cold") || set.has("lightning");
    const hasSpecificWeapon = rec.tags.some((t) => {
      const m = getTagMeta(t);
      return m && m.category === "weapon" && t !== "one_handed" && t !== "two_handed" && t !== "dual_wield";
    });

    const filtered = rec.tags.filter((id) => {
      if (id === "elemental" && hasSpecificElement) return false;
      if ((id === "one_handed" || id === "two_handed") && hasSpecificWeapon) return false;
      if (id === "stun" && set.has("heavy_stun")) return false;
      if (id === "movement" && (set.has("travel") || set.has("blink"))) return false;
      return true;
    });
    const pool = filtered.length ? filtered : rec.tags.slice();

    const byCat = { delivery: [], damage: [], ailment: [], weapon: [], mechanic: [], defence: [] };
    for (const id of pool) {
      const m = getTagMeta(id);
      const cat = m?.category || "mechanic";
      if (!byCat[cat]) byCat[cat] = [];
      byCat[cat].push(id);
    }

    const orderBy = (arr, pref) =>
      arr.sort((a, b) => {
        const ia = pref.indexOf(a);
        const ib = pref.indexOf(b);
        const pa = ia === -1 ? 999 : ia;
        const pb = ib === -1 ? 999 : ib;
        return pa - pb || a.localeCompare(b);
      });

    orderBy(byCat.delivery, PRIMARY_DELIVERY_ORDER);
    orderBy(byCat.damage, PRIMARY_DAMAGE_ORDER);
    orderBy(byCat.ailment, PRIMARY_AILMENT_ORDER);
    byCat.weapon.sort();
    byCat.mechanic.sort();
    byCat.defence.sort();

    // Balanced selection: 2 delivery -> 1 damage -> 1 ailment -> 1 weapon -> 1 mechanic/defence -> fill remaining
    const picked = [];
    const seen = new Set();
    const take = (arr, n) => {
      let took = 0;
      for (const id of arr) {
        if (picked.length >= cap || took >= n) break;
        if (seen.has(id)) continue;
        seen.add(id);
        picked.push(id);
        took++;
      }
    };

    take(byCat.delivery, 2);
    take(byCat.damage, 1);
    take(byCat.ailment, 1);
    take(byCat.weapon, 1);
    take(byCat.mechanic, 1);
    take(byCat.defence, 1);
    // Fill any remaining slots up to cap
    take(byCat.damage, 2);
    take(byCat.ailment, 2);
    take(byCat.mechanic, 3);
    take(byCat.delivery, 4);
    take(byCat.weapon, 2);
    take(byCat.defence, 2);

    return picked.slice(0, cap).map((id) => getTagMeta(id));
  }

  function listPopularTags(limit) {
    const cap = Number.isFinite(limit) ? limit : 14;
    return POPULAR_TAG_IDS.slice(0, cap).map((id) => getTagMeta(id));
  }

  /**
   * Standalone safe longest-match word-boundary keyword annotator.
   * Delegates to window.AtlasTags.renderAnnotatedStatLine when PR #44 is loaded.
   * Never corrupts HTML or matches inside attributes/subwords.
   */
  function annotateGemText(text, opts) {
    const raw = String(text == null ? "" : text);
    if (!raw) return "";

    // Upgrade automatically to shared AtlasTags (PR #44) when initialized
    const shared = root && root.AtlasTags;
    if (
      !(opts && opts.forceStandalone) &&
      shared &&
      typeof shared.renderAnnotatedStatLine === "function" &&
      (typeof shared.isReady !== "function" || shared.isReady())
    ) {
      try {
        const rendered = shared.renderAnnotatedStatLine(raw);
        if (typeof rendered === "string" && rendered.length > 0) {
          return rendered;
        }
      } catch {
        // Fallback to standalone annotator below
      }
    }

    KEYWORD_REGEX.lastIndex = 0;
    let out = "";
    let lastIdx = 0;
    let m;
    while ((m = KEYWORD_REGEX.exec(raw)) !== null) {
      const matchText = m[0];
      const idx = m.index;
      const tagId = KEYWORD_TO_TAG.get(matchText.toLowerCase());
      if (!tagId) continue;

      if (idx > lastIdx) {
        out += escapeHtml(raw.slice(lastIdx, idx));
      }
      out +=
        `<span class="ea-kw" data-tag="${escapeHtml(tagId)}" tabindex="0">` +
        escapeHtml(matchText) +
        `</span>`;
      lastIdx = idx + matchText.length;
    }
    if (lastIdx < raw.length) {
      out += escapeHtml(raw.slice(lastIdx));
    }
    return out;
  }

  function renderTagChipsHtml(name, kindHint, opts) {
    const maxCount = (opts && opts.maxCount) || 5;
    const activeTag = (opts && opts.activeTag) || "";
    const compact = Boolean(opts && opts.compact);
    const chips = getDisplayTags(name, kindHint, maxCount);
    if (!chips.length) return "";
    return chips
      .map((t) => {
        const isActive = activeTag && activeTag === t.id;
        return (
          `<button type="button" class="eaTagChip cat-${escapeHtml(t.category || "mechanic")}${compact ? " isCompact" : ""}${isActive ? " on" : ""}" ` +
          `data-ea-tag-filter="${escapeHtml(t.id)}" data-tag="${escapeHtml(t.id)}" ` +
          `title="${escapeHtml(t.label)}: ${escapeHtml(t.summary || "")} (Click to filter)">` +
          escapeHtml(t.label) +
          `</button>`
        );
      })
      .join("");
  }

  function renderTagCardHtml(tagId) {
    const info = findGemsByTag(tagId);
    const meta = info.tag || getTagMeta(tagId);
    if (!meta) return "";
    const cat = meta.category || "mechanic";
    const catLabel = cat[0].toUpperCase() + cat.slice(1);
    const sampleLine = (lbl, list) =>
      list.length
        ? `<div><span>${lbl}:</span> ${list.slice(0, 3).map(escapeHtml).join(", ")}${list.length > 3 ? ` +${list.length - 3}` : ""}</div>`
        : "";
    const samples = sampleLine("Skills", info.skills) + sampleLine("Supports", info.supports);
    return `<div class="eaTagCardInner cat-${escapeHtml(cat)}"><div class="eaTagCardHead"><span class="eaTagCardTitle">${escapeHtml(meta.label)}</span><span class="eaTagCardCat">${escapeHtml(catLabel)}</span></div><div class="eaTagCardBody"><p class="eaTagCardDef">${escapeHtml(meta.summary || "Path of Exile 2 mechanic tag.")}</p><div class="eaTagCardCounts"><span><b>${info.skills.length}</b> Skills</span><span class="eaTagDot" aria-hidden="true">·</span><span><b>${info.supports.length}</b> Supports</span></div>${samples ? `<div class="eaTagCardSamples">${samples}</div>` : ""}<div class="eaTagCardActions"><button type="button" class="eaTagActBtn primary" data-ea-tag-filter="${escapeHtml(meta.id)}">Filter by ${escapeHtml(meta.label)}</button><button type="button" class="eaTagActBtn" data-ea-tag-passives="${escapeHtml(meta.id)}">Highlight passives</button></div></div></div>`;
  }

  function triggerFilterByTag(tagId) {
    const clean = String(tagId || "").trim().toLowerCase();
    if (!clean) return;
    root?.AtlasTags?.popover?.closeAll?.(false);
    if (typeof root?.onAtlasGemTagFilter === "function") root.onAtlasGemTagFilter(clean);
    else if (typeof document !== "undefined") document.dispatchEvent(new CustomEvent("atlas:gem-tag-filter", { detail: { tagId: clean } }));
  }

  function triggerHighlightPassivesByTag(tagId) {
    const clean = String(tagId || "").trim().toLowerCase();
    if (!clean) return;
    root?.AtlasTags?.popover?.closeAll?.(false);
    if (typeof root?.AtlasTags?.highlightPassivesByTag === "function") root.AtlasTags.highlightPassivesByTag(clean);
    else if (typeof root?.onAtlasTagHighlightPassives === "function") root.onAtlasTagHighlightPassives(clean);
    else if (typeof document !== "undefined") document.dispatchEvent(new CustomEvent("atlas:tag-highlight-passives", { detail: { tagId: clean } }));
  }

  if (typeof window !== "undefined" && typeof document !== "undefined") {
    load();
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", registerWithAtlasTags);
    else registerWithAtlasTags();
  }

  return {
    DATA_URL,
    load,
    hydrate,
    onReady,
    isReady,
    getData,
    getTagMeta,
    getSkillTags,
    getSupportTags,
    getGemTags,
    getDisplayTags,
    findGemsByTag,
    listPopularTags,
    annotateGemText,
    renderTagChipsHtml,
    renderTagCardHtml,
    registerWithAtlasTags,
  };
});
