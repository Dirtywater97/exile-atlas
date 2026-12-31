const $ = (s) => document.querySelector(s),
  esc = (v) =>
    String(v ?? "").replace(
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
let T,
  N,
  L,
  G,
  U,
  BASES = {},
  db,
  B,
  active,
  activeSet1 = new Set(),
  activeSet2 = new Set(),
  paintMode = "shared",
  roots,
  past = [],
  future = [],
  modelRev = 0,
  modelEpoch = 0,
  page = "Tree";
const committedModelResults = new WeakSet();
const WEAPON_SET_CAP = 24;
function empty(name, cls, asc) {
  return {
    name,
    cls,
    asc,
    ids: [],
    set1: [],
    set2: [],
    skills: [],
    gear: {},
    notes: "",
    budget: 123,
  };
}
function wolf() {
  return {
    ...empty("Frostfang Wolf", "Monk", "Martial Artist"),
    ids: T.ids.slice(),
    skills: [
      ["Shred", "Impaling Blade III"],
      ["Lunar Assault", "Brittle Armour"],
      ["Cross Slash", "Culmination II", "Ailith's Chimes"],
      ["Rend"],
      ["Lunar Blessing"],
      ["Pounce"],
      ["Ghost Dance"],
      ["Herald of Ice"],
    ],
    notes:
      "Experimental links. Freeze with Lunar Assault, build fragments with Shred, detonate with Cross Slash. Check Resonance before spending Power Charges on Rend.",
  };
}
function initTree() {
  N = T.nodes;
  L = Object.values(N);
  T.classes.Witch = T.classes.Witch.filter((a) => a !== "Abyssal Lich");
  for (let n of L) n.e = new Set(n.e.filter((i) => i !== n.id && N[i]));
  for (let n of L) for (let i of n.e) N[i].e.add(n.id);
}
const GEAR_SLOT_ALIASES = Object.assign(Object.create(null), {
  weapon: "Weapon I",
  body_armour: "Body armour", jewel: "Jewel I", "jewel 1": "Jewel I", "jewel i": "Jewel I",
  weapon1: "Weapon I",
  "weapon 1": "Weapon I",
  "weapon i": "Weapon I",
  mainhand: "Weapon I",
  "main hand": "Weapon I",
  offhand: "Offhand I",
  offhand1: "Offhand I",
  "offhand 1": "Offhand I",
  "offhand i": "Offhand I",
  "weapon 2": "Offhand I",
  shield: "Offhand I",
  focus: "Offhand I",
  quiver: "Offhand I",
  "weapon 1 set 3": "Weapon III",
  "weapon 2 set 3": "Offhand III",
  weapon2: "Weapon II",
  "weapon 1 swap": "Weapon II",
  "weapon swap 1": "Weapon II",
  "weapon ii": "Weapon II",
  offhand2: "Offhand II",
  "offhand 2": "Offhand II",
  "weapon 2 swap": "Offhand II",
  "weapon swap 2": "Offhand II",
  "offhand ii": "Offhand II",
  helm: "Helmet",
  helmet: "Helmet",
  head: "Helmet",
  body: "Body armour",
  bodyarmour: "Body armour",
  bodyarmor: "Body armour",
  "body armour": "Body armour",
  "body armor": "Body armour",
  chest: "Body armour",
  gloves: "Gloves",
  hands: "Gloves",
  boots: "Boots",
  feet: "Boots",
  amulet: "Amulet",
  neck: "Amulet",
  ring: "Ring I",
  ring1: "Ring I",
  "ring 1": "Ring I",
  "ring i": "Ring I",
  "left ring": "Ring I",
  "ring left": "Ring I",
  ring3: "Ring III",
  "ring 3": "Ring III",
  "ring iii": "Ring III",
  ring2: "Ring II",
  "ring 2": "Ring II",
  "ring ii": "Ring II",
  "right ring": "Ring II",
  "ring right": "Ring II",
  belt: "Belt",
  waist: "Belt",
  "flask 1": "Flask I",
  "flask i": "Flask I",
  "flask 2": "Flask II",
  "flask ii": "Flask II",
  "flask 3": "Flask III",
  "flask iii": "Flask III",
  "flask 4": "Flask IV",
  "flask iv": "Flask IV",
  "flask 5": "Flask V",
  "flask v": "Flask V",
  charm: "Charm I",
  "charm 1": "Charm I",
  "charm i": "Charm I",
  "charm 2": "Charm II",
  "charm ii": "Charm II",
  "charm 3": "Charm III",
  "charm iii": "Charm III",
});
function canonicalGearSlot(rawSlot) {
  const s = String(rawSlot || "").trim();
  if (!s) return "";
  if (["__proto__", "constructor", "prototype"].includes(s)) return "";
  const low = s.toLowerCase();
  if (Object.hasOwn(GEAR_SLOT_ALIASES, low)) return GEAR_SLOT_ALIASES[low];
  return s;
}
// Callers own the gear map. Activity can still be shared with a simulation's
// baseline, so copy it only when this specific consumable changes.
function replaceGearSlot(build, rawSlot, text, active) {
  const slot=canonicalGearSlot(rawSlot);
  if (!slot) return;
  const gear=build.gear ||= {};
  if (/^(?:Flask (?:I{1,3}|IV|V)|Charm I{1,3})$/.test(slot)) {
    const previous=gear[slot] ?? gear[Object.keys(gear).find(k=>canonicalGearSlot(k)===slot)];
    const same=text && String(previous||"").trim()===text.trim();
    const flags={...build.activeSlots};
    const aliases=Object.keys(flags).filter(k=>canonicalGearSlot(k)===slot);
    const keep=active ?? (same && aliases.some(k=>flags[k]===true));
    for (const k of aliases) delete flags[k];
    for (const k of Object.keys(gear)) if (canonicalGearSlot(k)===slot) delete gear[k];
    if (text && keep===true) flags[slot]=true;
    else delete flags[slot];
    if (Object.keys(flags).length) build.activeSlots=flags;
    else delete build.activeSlots;
  }
  if (rawSlot!==slot) delete gear[rawSlot];
  if (text) gear[slot]=text;
  else delete gear[slot];
}
function normalizeGearMap(gear) {
  const out = {};
  if (!gear || typeof gear !== "object") return out;
  // Pass 1: preserve already-canonical keys first so they take precedence over stale aliases
  const entries = Object.entries(gear);
  for (const [k, v] of entries) {
    if (typeof v !== "string" || !v.trim()) continue;
    const canon = canonicalGearSlot(k);
    if (!canon) continue;
    if (k === canon && !out[canon]) out[canon] = v;
  }
  // Pass 2: migrate alias keys into canonical slots without losing any item
  for (const [k, v] of entries) {
    if (typeof v !== "string" || !v.trim()) continue;
    const canon = canonicalGearSlot(k);
    if (!canon) continue;
    if (!out[canon]) {
      out[canon] = v;
    } else if (out[canon].trim() !== v.trim()) {
      // Never silently drop a distinct item: try paired slot if available, else preserve under unique key
      if (canon === "Ring I" && !out["Ring II"]) out["Ring II"] = v;
      else if (canon === "Weapon I" && !out["Weapon II"]) out["Weapon II"] = v;
      else if (canon === "Offhand I" && !out["Offhand II"]) out["Offhand II"] = v;
      else if (!out[k]) out[k] = v;
    }
  }
  return out;
}
function normalizeWeaponSetValue(v) {
  const s = String(v || "").trim().toLowerCase();
  if (s === "set1" || s === "1" || s === "i") return "set1";
  if (s === "set3" || s === "3" || s === "iii") return "set3";
  if (s === "set2" || s === "2" || s === "ii") return "set2";
  return "both";
}
function weaponMastery(n) {
  return n?.a === "Master at Arms" && !!n.isFreeAllocate;
}
// Modules/Build.lua adds the converted passives to each set's cap.
function weaponSetLimit(b) {
  return WEAPON_SET_CAP + (b.ids?.includes(8272) ? 100 : 0) + (b.ids?.includes(50042) ? 6 : 0);
}
function paidSetPoints(pool, nodes) {
  return (pool || []).filter(i=>!weaponMastery(nodes[i])).length;
}
function isWeaponSetEligibleNode(n) {
  if (weaponMastery(n)) return true;
  return Boolean(
    n &&
      !n.a &&
      n.k !== "start" &&
      n.k !== "socket" &&
      n.k !== "key" &&
      !n.oi &&
      !(n.name || n.d?.[0] || "").endsWith(" Mastery"),
  );
}
// PoB 2 PassiveSpec:Save lists every allocated node in Spec.nodes and
// identifies the weapon-specific subsets with WeaponSet1 through WeaponSet3.
// Older Atlas exports use separate lists outside the shared allocation.
function pobPassivePools(ids, nodes, tags, attrs) {
  const allocated = new Set(ids);
  const parse = raw => String(raw || "").split(",").filter(Boolean).map(Number)
    .filter(id => isWeaponSetEligibleNode(nodes[id]));
  const separate = [...tags("WeaponSet"), ...tags("NodeSet")];
  const assigned = new Set();
  const result = {};
  // Consume stale native subsets even after a refund. Their entries in
  // the union must never fall through to the shared tree.
  for (const id of ["1","2","3"]) {
    const native = tags("WeaponSet" + id).flatMap(tag => parse(tag.nodes)).filter(n => allocated.has(n));
    const legacy = separate.filter(tag => tag.id === id)
      .flatMap(tag => parse(tag.nodes));
    const extra = legacy.length ? legacy : parse(attrs["weaponSet" + id + "Nodes"]);
    const pool = [];
    for (const n of new Set([...native, ...extra.filter(n => !allocated.has(n))])) {
      if (assigned.has(n)) continue;
      assigned.add(n);
      if (id !== "3" || allocated.has(50042)) pool.push(n);
    }
    if (id !== "3" || pool.length) result["set" + id] = pool;
  }
  const b = { ...result, ids: ids.filter(n => !assigned.has(n)) };
  for (const key of ["set1","set2","set3"]) if (b[key])
    b[key] = limitWeaponSet(b,b[key],nodes);
  return b;
}

// Pure tree rules shared by the browser, optimizer and headless engine.
// Pass nodes explicitly so proposals never depend on the selected UI build.
function passiveSpend(b, nodes) {
  return (b.ids || []).filter((i) => !nodes[i]?.a).length +
    Math.max(...[b.set1,b.set2,b.ids?.includes(50042) ? b.set3 : null].map(pool => pool?.filter(i=>!nodes[i]?.isFreeAllocate).length || 0));
}
function paidAscendancy(ids, nodes) {
  return ids.filter((i) => nodes[i]?.a && !nodes[i].isFreeAllocate).length;
}
function ascPathCost(b, path, nodes) {
  const added = paidAscendancy(path, nodes);
  const replaced = path.filter((id) => nodes[id]?.choiceParent &&
    b.ids.some((i) => i !== id && nodes[i]?.choiceParent === nodes[id].choiceParent));
  return added - replaced.length;
}
function variantEffect(b, parent, nodes) {
  // Older imports encode a Warband only through an allocated child.
  const linked = nodes[parent]?.isMultipleChoice && b.ids?.findLast(id=>nodes[parent].effects?.includes(id));
  if (linked) return linked;
  const selected = b.variants?.[parent];
  if (selected && nodes[parent]?.effects?.includes(selected)) return selected;
  for (const i of b.ids || []) {
    const req = nodes[i]?.vr;
    if (req && req[0] === parent && req[1] != null) return req[1];
  }
  return null;
}
function variantVisible(n, b, nodes) {
  return !n.vr || n.vr[1] === variantEffect(b, n.vr[0], nodes);
}
function passiveData(n, b) {
  const child = n.isMultipleChoice && n.effects && b.ids?.findLast(id=>n.effects.includes(id));
  const variant = n.effects?.indexOf(child || b.variants?.[n.id]) ?? -1;
  return (variant >= 0 && n.v[variant + 1]) || n.v?.[b.cls] || n.d;
}
// Keep option names out of the stat parser until a choice is active.
function passiveDisplay(n, b) {
  const data = passiveData(n,b);
  if (!n.effects || data !== n.d) return data;
  return [data[0], [...data[1], ...Object.values(n.v).map(([name])=>"Choose " + name)], data[2]];
}
function canTraverse(n, b, nodes) {
  return !!n && n.k !== "start" && !n.oi && (!n.a || n.a === b.asc) &&
    (!n.vr || (n.vr[1] != null && variantVisible(n, b, nodes))) &&
    !((n.v?.[b.cls] || n.d)?.[0] || "").endsWith(" Mastery");
}
// Keep a single active culture and mastery, including when callers bypass
// XML import and supply stale choices directly to the evaluator.
function duelistPassives(ids, b, nodes) {
  const culture = ids.findLast(i=>nodes[i]?.choiceParent === 34566);
  const mastery = ids.includes(50042) && ids.findLast(i=>weaponMastery(nodes[i]));
  return ids.filter(id=>{
    const node = nodes[id];
    if (node?.vr) return node.vr[1] != null && ids.includes(node.vr[0]) && variantVisible(node,b,nodes);
    if (node?.choiceParent === 34566) return id === culture && ids.includes(34566);
    return !weaponMastery(node) || id === mastery;
  });
}
function normalizeTreeChoices(b, nodes) {
  if (!b.ids.includes(50042) || !Array.isArray(b.set3)) delete b.set3;
  if (b.asc === "Master at Arms") {
    for (const key of ["set1","set2","set3"]) if (b[key]?.length) {
      const chosen = b.ids.includes(50042) && b[key].findLast(id=>weaponMastery(nodes[id]));
      b[key] = b[key].filter(id=>!weaponMastery(nodes[id]) || id === chosen);
    }
  }
  if (!b.set3?.length) delete b.set3;
  const choices = new Map();
  const variants = {};
  for (const id of b.ids) {
    const n = nodes[id];
    if (n?.choiceParent) choices.set(n.choiceParent, id);
    if (n?.effects) {
      const effect = variantEffect(b, id, nodes);
      if (effect != null) variants[id] = effect;
    }
  }
  b.ids = b.ids.filter((id) => {
    const n = nodes[id];
    return (!n?.choiceParent || choices.get(n.choiceParent) === id) &&
      (!n?.vr || (n.vr[1] != null && variants[n.vr[0]] === n.vr[1]));
  });
  if (Object.keys(variants).length) b.variants = variants;
  else delete b.variants;
}
function treeReachable(b, nodes, starts, pool) {
  const queue = starts.slice(), seen = new Set();
  for (const i of queue) {
    for (const j of nodes[i].e) {
      if (!pool.has(j) || seen.has(j) || !canTraverse(nodes[j], b, nodes)) continue;
      queue.push(j);
      seen.add(j);
    }
  }
  return seen;
}
// On a cap reduction, keep the connected prefix in root-first order.
// Import order can place a bridge after all of its descendants.
function limitWeaponSet(b,pool,nodes) {
  const limit = weaponSetLimit(b);
  if (paidSetPoints(pool,nodes) <= limit) return pool;
  const starts = Object.values(nodes).filter(n=>n.k==="start" &&
    (!b.cls || n.c?.includes(b.cls) || (n.a && n.a===b.asc))).map(n=>n.id);
  const reached = treeReachable(b,nodes,starts,new Set([...b.ids,...pool]));
  const owned = new Set(pool);
  const keep = new Set([...reached].filter(i=>owned.has(i) && !weaponMastery(nodes[i])).slice(0,limit));
  return pool.filter(i=>keep.has(i) || (b.ids.includes(50042) && weaponMastery(nodes[i])));
}
function setsConnected(b, nodes, starts, shared) {
  if (b.set3?.length && !shared.has(50042)) return false;
  for (const key of ["set1", "set2", "set3"]) {
    const branch = b[key] || [];
    if (!branch.length) continue;
    const seen = treeReachable(b, nodes, starts, new Set([...shared, ...branch]));
    if (branch.some((id) => !seen.has(id))) return false;
  }
  return true;
}
// One deterministic, root-first BFS for canvas, hover, ranking and scoring.
// Detached grants retain their stats but cannot seed a route.
function allocationPaths(b, nodes, starts, mode, includeAsc, target = null, limit = Infinity) {
  const painted = mode === "set1" || mode === "set2";
  const owned = new Set([...(b.ids || []), ...(painted ? b[mode] || [] : [])]);
  const blocked = new Set(painted ? b[mode === "set1" ? "set2" : "set1"] || [] : []);
  if (painted) for (const id of b.set3 || []) blocked.add(id);
  const connected = treeReachable(b, nodes, starts, owned);
  const queue = [...starts, ...[...owned].filter((i) => connected.has(i))]
    .filter((i) => !nodes[i].a || (!painted && includeAsc));
  const paths = new Map(), seen = new Set(queue);
  if (painted && connected.has(50042)) {
    for (const id of nodes[50042].e) if (weaponMastery(nodes[id]) && !owned.has(id) && !blocked.has(id))
      paths.set(id,[id]);
  }
  for (const i of queue) {
    const path = paths.get(i) || [];
    if (path.length >= limit) continue;
    for (const j of nodes[i].e) {
      const n = nodes[j];
      if (seen.has(j) || !canTraverse(n, b, nodes) || !!n.a !== !!nodes[i].a) continue;
      if (!painted && weaponMastery(n)) continue;
      if (painted && (!isWeaponSetEligibleNode(n) || blocked.has(j))) continue;
      seen.add(j);
      paths.set(j, owned.has(j) ? path : path.concat(j));
      if (j === target) return paths;
      if (n.k !== "key") queue.push(j);
    }
  }
  for (const i of owned) paths.delete(i);
  return paths;
}
function treeRoute(b, nodes, starts, id, mode) {
  const n = nodes[id];
  if (!n || n.k === "start") return [];
  const painted = mode === "set1" || mode === "set2";
  const own = new Set(b[painted ? mode : "ids"] || []);
  if (!own.has(id)) {
    if ((painted && b.ids?.includes(id)) || !canTraverse(n, b, nodes)) return [];
    return allocationPaths(b, nodes, starts, mode, !!n.a, id).get(id) || [];
  }
  const keep = new Set([...(b.ids || []), ...own]);
  keep.delete(id);
  const seen = treeReachable(b, nodes, starts, keep);
  const cut = [id];
  seen.add(id);
  for (const i of cut) {
    for (const j of nodes[i].e) {
      if (own.has(j) && !seen.has(j)) {
        seen.add(j);
        cut.push(j);
      }
    }
  }
  return cut;
}
// The snapshot is only a paint reference. All edits and estimates use the ordinary pools.
const passivePools = [
  ["ids", "liveIds", "plannedIds"],
  ["set1", "liveSet1", "plannedSet1"],
  ["set2", "liveSet2", "plannedSet2"],
  ["set3", "liveSet3", "plannedSet3"],
];
function captureLiveTree(b) {
  for (const [pool, live] of passivePools) b[live] = Array.isArray(b[pool]) ? b[pool].slice() : [];
  return b;
}
function migratePassiveTree(b, nodes = N) {
  if (!Array.isArray(b?.ids)) return b;
  if (!Array.isArray(b.liveIds) && (b.syncSource || /^PoB 2\b/i.test(b.source || ""))) {
    captureLiveTree(b);
  }
  if (Array.isArray(b.liveIds)) {
    for (const [, live] of passivePools) if (!Array.isArray(b[live])) b[live] = [];
  }
  if (!passivePools.some(([, , key]) => key in b) && !("treeViewMode" in b) && !b.plannedVariants) return b;
  const used = new Set(passivePools.flatMap(([pool]) => b[pool] || []));
  for (const [pool, , key] of passivePools) {
    const added = [];
    for (const id of Array.isArray(b[key]) ? b[key] : []) {
      if (!Number.isInteger(id) || used.has(id) || (nodes && !nodes[id])) continue;
      used.add(id);
      added.push(id);
    }
    if (added.length) b[pool] = (Array.isArray(b[pool]) ? b[pool] : []).concat(added);
    delete b[key];
  }
  if (b.plannedVariants) b.variants = { ...b.plannedVariants, ...b.variants };
  delete b.plannedVariants;
  delete b.treeViewMode;
  delete b.legacyTreePending;
  return b;
}

// A bridge push can already include local additions. Keep its snapshot separate
// and give incoming allocations priority when a point moves between pools.
function retainLocalPassives(previous, incoming, nodes = N) {
  const old = migratePassiveTree({ ...previous }, nodes);
  if (!Array.isArray(incoming.liveIds)) captureLiveTree(incoming);
  if (!nodes || old.cls !== incoming.cls || !Array.isArray(old.liveIds)) return;
  const used = new Set(passivePools.flatMap(([pool]) => incoming[pool] || []));
  const choices = new Set((incoming.ids || []).map(id => nodes[id]?.choiceParent).filter(Boolean));
  const added = new Set();
  for (const [pool, live] of passivePools) {
    const owned = new Set(old[live] || []);
    for (const id of old[pool] || []) {
      if (owned.has(id) || used.has(id) || !nodes[id] || choices.has(nodes[id].choiceParent)) continue;
      if (pool === "set3" && !incoming.ids.includes(50042)) continue;
      if (pool !== "ids" && ((!weaponMastery(nodes[id]) && paidSetPoints(incoming[pool],nodes) >= weaponSetLimit(incoming)) || !isWeaponSetEligibleNode(nodes[id]))) continue;
      (incoming[pool] ??= []).push(id);
      used.add(id);
      added.add(id);
      if (old.variants?.[id] != null) (incoming.variants ??= {})[id] = old.variants[id];
    }
  }
  if (!added.size) return;
  normalizeTreeChoices(incoming, nodes);
  const starts = Object.values(nodes).filter(n => n.k === "start" &&
    (n.c?.includes(incoming.cls) || (n.a && n.a === incoming.asc))).map(n => n.id);
  for (const [pool] of passivePools) {
    if (!incoming[pool]?.length) continue;
    const reached = treeReachable(incoming, nodes, starts, new Set([...incoming.ids, ...incoming[pool]]));
    incoming[pool] = incoming[pool].filter(id => !added.has(id) || reached.has(id));
  }
}

// Prefer full watcher paths, then stable IDs, then paths relative to Builds.
// Older watchers sent a basename alongside the absolute path, losing the
// patch folder. Never let a matching display name override conflicting paths.
function syncPath(value) {
  const path = String(value || "").replace(/\\/g, "/");
  return /^(?:[a-z]:\/|\/\/)/i.test(path) ? path.toLowerCase() : path;
}
function syncedBuildRank(saved, incoming, source = incoming.syncSource) {
  if (!saved) return 0;
  const a = saved.syncSource, b = source;
  const left = syncPath(a?.sourcePath || a?.path), right = syncPath(b?.sourcePath || b?.path);
  if (left && right) return left === right ? 4 : 0;
  if (saved.buildId && saved.buildId === incoming.buildId) return 3;
  if (a?.url && b?.url) return a.url === b.url ? 3 : 0;
  const first = syncPath(a?.relPath || a?.filename), second = syncPath(b?.relPath || b?.filename);
  if (first && second) {
    const full = left || right;
    const relative = left ? second : first;
    if (full && relative.includes("/") && !(left ? a : b).relPath) {
      const suffix = /^[a-z]:\/|^\/\//i.test(full) ? relative.toLowerCase() : relative;
      return full.endsWith("/" + suffix) ? 2 : 0;
    }
    return first === second ? 2 : 0;
  }
  const name = String(saved.name || "").trim().toLowerCase();
  return name && name === String(incoming.name || "").trim().toLowerCase() ? 1 : 0;
}

// PoB 18719539 has no Squire item set. Never merge these slots into player gear.
const companionSlots = Object.freeze(["Weapon","Offhand","Helmet","Body Armour","Gloves","Boots","Belt","Amulet","Ring 1","Ring 2"]);
function companionItems(items) {
  return Object.fromEntries(companionSlots.filter(key=>typeof items?.[key]==="string" && items[key].trim())
    .map(key=>[key,items[key].trim()]));
}
// A missing or empty Atlas extension is a native refresh, not a request to clear slots.
function setCompanionGear(build, items, fallback) {
  let gear = companionItems(items);
  if (!Object.keys(gear).length && fallback) gear = companionItems(fallback);
  if (Object.keys(gear).length) build.companionGear = gear;
  else delete build.companionGear;
}
function updateCompanionSlot(build, slot, text) {
  if (companionSlots.includes(slot))
    setCompanionGear(build, {...build.companionGear, [slot]:text});
}
// PoB can retain muted swap gems in both arrays or in metadata only.
function enabledGems(build, idx) {
  const group = build.skills[idx], gems = build.skillDetails?.[idx]?.gems;
  const disabled = build.skillMeta?.[idx]?.disabled || [];
  return group.filter((name,i) => {
    const gem = gems?.[i];
    const detail = gem?.name && gem.name !== name ? gems.find(g=>g?.name===name && g.enabled!==false)
      || gems.find(g=>g?.name===name) : gem;
    return detail?.enabled !== false && !disabled.some(d=>d.toLowerCase()===name.toLowerCase());
  });
}
function updateSupportDetails(build, idx, removed, added) {
  const details = build.skillDetails?.[idx];
  if (!details) return;
  build.skillDetails = build.skillDetails.slice();
  const names = build.skills[idx].slice();
  const next = build.skillDetails[idx] = { ...details, names };
  if (!Array.isArray(details.gems)) return;
  next.gems = details.gems.slice();
  if (removed) {
    const matches = g => g?.name === removed;
    let pos = next.gems.findIndex(g=>matches(g) && g.enabled!==false);
    if (pos < 0) pos = next.gems.findIndex(matches);
    if (pos >= 0) next.gems.splice(pos, 1);
  }
  if (added) next.gems.push({ name:added, enabled:true });
}
const AtlasTreeRules = {
  enabledGems, updateSupportDetails,
  companionSlots, companionItems, setCompanionGear, updateCompanionSlot,
  canonicalGearSlot, replaceGearSlot, matchSkillGroups, mergedSkillMeta, applyImportedSkillSets,
  captureLiveTree, migratePassiveTree, retainLocalPassives, pobPassivePools, syncedBuildRank, mergeSyncedBuild,
  passiveSpend, paidAscendancy, ascPathCost, isWeaponSetEligibleNode, variantVisible, normalizeTreeChoices,
  normalizeWeaponSets, passiveData, passiveDisplay, duelistPassives, weaponMastery, paidSetPoints, weaponSetLimit, canTraverse, treeReachable, setsConnected, allocationPaths, treeRoute,
};
if (typeof module === "object" && module.exports) module.exports = AtlasTreeRules;

function getSkillWeaponSet(build, idx) {
  if (typeof BuildEval !== "undefined" && BuildEval.resolveSkillWeaponSet) {
    return BuildEval.resolveSkillWeaponSet(build, idx);
  }
  return storedSkillWeaponSet(build, idx);
}

function storedSkillWeaponSet(build, idx) {
  if (!build || !Number.isInteger(idx) || idx < 0) return "both";
  const metaWs = build.skillMeta?.[idx]?.weaponSet;
  if (metaWs === "set1" || metaWs === "set2" || metaWs === "set3" || metaWs === "both") return metaWs;
  const directWs = build.skills?.[idx]?.weaponSet;
  if (directWs === "set1" || directWs === "set2" || directWs === "set3" || directWs === "both") return directWs;
  const det = build.skillDetails?.[idx];
  if (det) {
    if (det.set3 && !det.set1 && !det.set2) return "set3";
    if (det.set1 === true && det.set2 === false) return "set1";
    if (det.set1 === false && det.set2 === true) return "set2";
    const slot = String(det.slot || "");
    if (/weapon\s*(?:1\s*swap|ii)|offhand\s*ii|swap/i.test(slot)) return "set2";
  }
  return "both";
}
function setSkillWeaponSet(build, idx, ws) {
  if (!build || !Number.isInteger(idx) || idx < 0) return "both";
  const norm = normalizeWeaponSetValue(ws);
  if (!Array.isArray(build.skillMeta)) build.skillMeta = [];
  build.skillMeta[idx] = { ...(build.skillMeta[idx] || {}), weaponSet: norm };
  return norm;
}
function normalizeWeaponSets(b, nodes = typeof N === "undefined" ? null : N) {
  if (!b || typeof b !== "object") return;
  const shared = new Set(Array.isArray(b.ids) ? b.ids : []);
  const cleanSet = (raw, blocked) => {
    const out = [];
    const seen = new Set();
    for (const rawId of Array.isArray(raw) ? raw : []) {
      const id = Number(rawId);
      if (!Number.isInteger(id) || seen.has(id) || blocked.has(id)) continue;
      if (nodes && !isWeaponSetEligibleNode(nodes[id])) continue;
      seen.add(id);
      out.push(id);
    }
    return nodes ? limitWeaponSet(b,out,nodes) : out.slice(0,weaponSetLimit(b));
  };
  b.set1 = cleanSet(b.set1, shared);
  const blocked2 = new Set([...shared, ...b.set1]);
  b.set2 = cleanSet(b.set2, blocked2);
  if (b.set3?.length && shared.has(50042)) b.set3 = cleanSet(b.set3,new Set([...blocked2,...b.set2]));
  if (!shared.has(50042) || !b.set3?.length) delete b.set3;
  if (Array.isArray(b.skills)) {
    for (let i = 0; i < b.skills.length; i++) {
      const directWs = b.skills[i]?.weaponSet;
      if (
        (directWs === "set1" || directWs === "set2" || directWs === "set3" || directWs === "both") &&
        (!b.skillMeta?.[i] || !b.skillMeta[i].weaponSet)
      ) {
        setSkillWeaponSet(b, i, directWs);
      }
    }
  }
}
function pruneOrphanedWeaponSetNodes(b) {
  AtlasModel.pruneOrphanedSets(b, typeof N === "undefined" ? null : N, typeof roots === "undefined" ? null : roots);
}
function canMoveSharedNodeToSet(id, targetMode) {
  if (!B || !active?.has(id)) return false;
  return AtlasModel.canMoveSharedToSet(B, typeof N === "undefined" ? null : N, typeof roots === "undefined" ? null : roots, id, targetMode);
}
function sync() {
  if (B) AtlasModel.normalizeBuild(B, N);
  if (typeof BuildEval !== "undefined" && BuildEval.invalidateCache) BuildEval.invalidateCache();
  if (typeof invalidatePowerMap === "function") invalidatePowerMap();
  if (typeof invalidateGearDeltaCache === "function") invalidateGearDeltaCache();
  active = new Set(B.ids);
  activeSet1 = new Set(B.set1 || []);
  activeSet2 = new Set(B.set2 || []);
  roots = [];
  for (let n of L) {
    [n.name, n.stats, n.icon] = passiveDisplay(n, B);
    if (n.c.length) n.name = n.c.includes(B.cls) ? B.cls : n.c.join(" / ");
    if (n.k === "start" && (n.c.includes(B.cls) || (n.a && n.a === B.asc)))
      roots.push(n.id);
  }
  if (typeof refreshTreeContext === "function") refreshTreeContext();
}
function routeForMode(id, mode = paintMode) {
  return treeRoute(B, N, roots, id, mode);
}
function route(id) {
  return routeForMode(id, "shared");
}
const _persistedBuildHashes = new Map();
function persist(opts) {
  if (typeof sharedPreview !== "undefined" && sharedPreview) {
    sharedPreview.build = B;
    return;
  }
  const touchBuild = !opts || opts.touchBuild !== false;
  if (touchBuild && B && typeof AtlasCloudSync !== "undefined" && AtlasCloudSync.computePayloadHash) {
    const needsId = !B.buildId;
    if (needsId && AtlasCloudSync.generateBuildId) B.buildId = AtlasCloudSync.generateBuildId();
    const curHash = AtlasCloudSync.computePayloadHash(B);
    const prevHash = _persistedBuildHashes.get(B.buildId);
    if (needsId || prevHash === undefined || prevHash !== curHash) {
      AtlasCloudSync.markBuildDirty(B);
      _persistedBuildHashes.set(B.buildId, curHash);
    }
  }
  db.builds[db.index] = B;
  try {
    localStorage.setItem("atlas-v1", JSON.stringify(db));
  } catch {
    alert("Browser storage unavailable. Export before leaving.");
  }
  if (typeof AtlasBridge !== "undefined" && AtlasBridge.scheduleSync) {
    AtlasBridge.scheduleSync();
  }
  if (touchBuild && typeof scheduleCloudSync === "function") {
    scheduleCloudSync();
  }
}
function update() {
  sync();
  persist();
  render();
}
function modelStateSnapshot() {
  return { build: B, past, future, rev: modelRev, epoch: modelEpoch, maxHistory: AtlasModel.HISTORY_LIMIT };
}
function commitModelResult(res) {
  if (!res?.ok || !res.state || committedModelResults.has(res)) return false;
  if (res.baseRev !== modelRev) return false;
  if (res.epoch != null && res.epoch !== modelEpoch) return false;
  committedModelResults.add(res);
  B = res.state.build;
  past = res.state.past;
  future = res.state.future;
  modelRev = res.state.rev;
  update();
  return true;
}
function change(fn) {
  past.push(structuredClone(B));
  if (past.length > 50) past.shift();
  future = [];
  if (typeof modelRev === "number") modelRev++;
  fn();
  update();
}
function resetBuildEditingState() {
  past = [];
  future = [];
  modelRev = 0;
  modelEpoch++;
  sel = null;
  preview = [];
  if (typeof skillSwapPending !== "undefined") skillSwapPending = null;
  if (typeof skillPickerIdx !== "undefined") skillPickerIdx = -1;
  if (typeof clearSwapPreview === "function") clearSwapPreview();
  if (typeof closeAscPicker === "function") closeAscPicker();
}
function step(a, b) {
  if (a.length) {
    b.push(B);
    B = a.pop();
    if (typeof modelRev === "number") modelRev++;
    update();
  }
}
function download(name, text) {
  let a = document.createElement("a");
  a.download = name;
  a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function readNinja(s) {
  let str = s
      .split("passive-skill-tree/")
      .pop()
      .split(/[?#\s]/)[0],
    b = 0n,
    a = [],
    p = 0;
  if (str.length > 6000) throw Error("Tree too long");
  for (let c of str) {
    let i =
      "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz".indexOf(c);
    if (i < 0) throw Error("Invalid tree link");
    b = b * 58n + BigInt(i);
  }
  while (b) {
    a.push(Number(b & 255n));
    b >>= 8n;
  }
  a.reverse();
  function num() {
    let v = 0;
    for (let i = 0; i < 35 && p < a.length; i += 7) {
      let x = a[p++];
      v += (x & 127) * 2 ** i;
      if (x < 128) return v;
    }
    throw Error("Invalid tree encoding");
  }
  let asc = "",
    ver = "",
    ids = [];
  while (p < a.length) {
    let tag = num();
    if (tag % 8 === 0) {
      num();
      continue;
    }
    if (tag % 8 !== 2) throw Error("Unsupported tree format");
    let len = num(),
      end = p + len;
    if (end > a.length) throw Error("Incomplete tree");
    if (tag === 34) {
      while (p < end) ids.push(num());
    } else {
      let txt = new TextDecoder().decode(new Uint8Array(a.slice(p, end)));
      if (tag === 26) asc = txt;
      if (tag === 66) ver = txt;
      p = end;
    }
  }
  let cls = Object.keys(T.classes).find((k) => T.classes[k].includes(asc));
  if (!cls || !ids.length || (ver && !ver.endsWith("-1.0")))
    throw Error("Use a PoE 2 v1.0 passive link with ascendancy.");
  return { ...empty("Imported " + asc, cls, asc), ids: [...new Set(ids)] };
}
function validate(b) {
  if (
    !b ||
    !Object.hasOwn(T.classes, b.cls) ||
    (b.asc !== "" && !T.classes[b.cls].includes(b.asc)) ||
    !Array.isArray(b.ids) ||
    b.ids.some((i) => !Number.isInteger(i) || !N[i]) ||
    !Array.isArray(b.skills) ||
    !b.skills.every(
      (g) => Array.isArray(g) && g.every((s) => typeof s === "string"),
    ) ||
    !b.gear ||
    typeof b.gear !== "object" ||
    typeof b.name !== "string"
  )
    throw Error("Invalid Atlas build");
  const out = {
    ...b,
    set1: Array.isArray(b.set1) ? b.set1.slice() : [],
    set2: Array.isArray(b.set2) ? b.set2.slice() : [],
    gear: normalizeGearMap(b.gear),
    budget: Number(b.budget) || 123,
  };
  if (b.companionGear) setCompanionGear(out,b.companionGear);
  migratePassiveTree(out);
  normalizeTreeChoices(out, N);
  normalizeWeaponSets(out);
  if (out.playstyle && typeof out.playstyle !== "object") delete out.playstyle;
  if (Array.isArray(out.contextAssumptions)) {
    out.contextAssumptions = out.contextAssumptions
      .filter((a) => a && typeof a === "object" && !Array.isArray(a))
      .map((a) => {
        if (typeof AtlasModIR !== "undefined" && AtlasModIR.validateAssumption) {
          const chk = AtlasModIR.validateAssumption(a);
          return chk.valid ? chk.assumption : null;
        }
        return { ...a };
      })
      .filter(Boolean);
    if (!out.contextAssumptions.length) delete out.contextAssumptions;
  } else if ("contextAssumptions" in out) {
    delete out.contextAssumptions;
  }
  if (out.includeContextInOptimizer === true) {
    out.includeContextInOptimizer = true;
  } else {
    delete out.includeContextInOptimizer;
  }
  if (
    out.syncSource &&
    (typeof out.syncSource !== "object" ||
      !["pob-local", "browser-folder", "bld-pob-watch", "pobb.in", "poe.ninja"].includes(
        out.syncSource.kind,
      ))
  ) {
    delete out.syncSource;
  }
  return out;
}

function syncSourceLabel(src) {
  if (!src || typeof src !== "object") return "";
  if (src.kind === "browser-folder") {
    const file = src.relPath || src.filename || "";
    const folder = src.folderName || "";
    if (folder && file) return `${folder} (${file})`;
    if (file) return `Linked Folder (${file})`;
    return folder || "Linked Folder";
  }
  if (src.kind === "pob-local") {
    return src.filename ? `PoB 2 Local (${src.filename})` : "PoB 2 Local";
  }
  if (src.kind === "bld-pob-watch") {
    return src.filename ? `PoB 2 Watch (${src.filename})` : "PoB 2 Watch";
  }
  if (src.kind === "pobb.in") {
    return src.url ? src.url.replace(/^https?:\/\//i, "") : "pobb.in";
  }
  if (src.kind === "poe.ninja") {
    if (src.url) {
      const m = src.url.match(/\/character\/[^/]+\/([^/?#]+)/i);
      if (m) return `poe.ninja (${decodeURIComponent(m[1])})`;
      return src.url.replace(/^https?:\/\//i, "");
    }
    return "poe.ninja";
  }
  return "";
}

function matchSkillGroups(prevSkills,nextSkills) {
  // Reserve all matching skills before considering a positional fallback.
  // Only transfer locks between matching skills, never to a replacement.
  const skillKey = (group) => String(group?.[0] || "").trim().toLowerCase();
  const reserved = new Set();
  const matched = prevSkills.map((group) => {
    const key = skillKey(group);
    const idx = key ? nextSkills.findIndex((g, i) => !reserved.has(i) && skillKey(g) === key) : -1;
    if (idx >= 0) reserved.add(idx);
    return idx;
  });
  return {matched,reserved};
}

function applyImportedSkillSets(build) {
  if (!Array.isArray(build.skillMeta) && Array.isArray(build.skillDetails)) {
    const meta=build.skillDetails.map((_,i)=>{
      const weaponSet=storedSkillWeaponSet(build,i);
      return weaponSet==="both" ? null : {weaponSet};
    });
    if (meta.some(Boolean)) build.skillMeta=meta;
  }
}

function mergedSkillMeta(prev,next,matched) {
  const meta=Array.isArray(next.skillMeta)?structuredClone(next.skillMeta):[];
  for (let i=0;i<next.skills.length;i++) {
    const incoming=storedSkillWeaponSet(next,i);
    const previous=storedSkillWeaponSet(prev,matched.indexOf(i));
    // Set III is an imported preview only. Never carry it into a later
    // two-set snapshot, or overwrite an explicit III with a manual I/II.
    const ws=incoming==="set3" ? incoming :
      previous==="set1" || previous==="set2" ? previous : incoming;
    if (ws!=="both") meta[i]={...meta[i],weaponSet:ws};
  }
  return meta.some(m=>m && Object.keys(m).length) ? meta : null;
}

function mergeSyncedBuild(current, incoming, syncSource = null, {
  nodes = N, resolveWeaponSet = getSkillWeaponSet, preservePlaystyle = true,
} = {}) {
  const prev = current && typeof current === "object" ? current : empty("Build", "Warrior", "");
  const next = incoming && typeof incoming === "object" ? incoming : {};
  const merged = migratePassiveTree(structuredClone(prev), nodes);

  const prevLevel = Number(prev.level) || 0;
  const nextLevel = Number(next.level) || 0;
  const prevIds = Array.isArray(prev.ids) ? prev.ids : [];
  const nextIds = Array.isArray(next.ids) ? next.ids : prevIds;
  const prevGear = normalizeGearMap(prev.gear || {});
  const nextGear = normalizeGearMap(next.gear || {});
  const prevSkills = Array.isArray(prev.skills) ? prev.skills : [];
  const nextSkills = Array.isArray(next.skills) ? next.skills : [];

  const {matched,reserved}=matchSkillGroups(prevSkills,nextSkills);
  let preservedPlaystyle = null;
  if (preservePlaystyle && prev.playstyle && typeof prev.playstyle === "object") {
    preservedPlaystyle = structuredClone(prev.playstyle);
    if (Array.isArray(preservedPlaystyle.rotation)) {
      const remapped = [];
      for (const entry of preservedPlaystyle.rotation) {
        if (!entry || typeof entry !== "object") continue;
        const oldIdx = Number(entry.skillIdx);
        let targetIdx = matched[oldIdx] ?? -1;
        if (targetIdx < 0 && Number.isInteger(oldIdx) && oldIdx >= 0 && oldIdx < nextSkills.length && !reserved.has(oldIdx)) {
          targetIdx = oldIdx;
        }
        if (targetIdx >= 0) remapped.push({ ...entry, skillIdx: targetIdx });
      }
      preservedPlaystyle.rotation = remapped.length || !nextSkills.length ? remapped : [{ skillIdx: 0, weight: 100 }];
    }
    if (preservedPlaystyle.rotationLocks && typeof preservedPlaystyle.rotationLocks === "object") {
      const remappedLocks = {};
      for (const [k, v] of Object.entries(preservedPlaystyle.rotationLocks)) {
        if (v === true && matched[k] >= 0) remappedLocks[matched[k]] = true;
      }
      preservedPlaystyle.rotationLocks = remappedLocks;
    }
  }

  // Apply live character data from incoming snapshot
  const useIncomingName =
    typeof next.name === "string" &&
    next.name.trim() &&
    (!prev.name || !/^PoB · /.test(next.name));
  if (useIncomingName) merged.name = next.name.trim();
  if (next.cls) merged.cls = next.cls;
  if (next.asc !== undefined) merged.asc = next.asc;
  if (nextLevel) merged.level = nextLevel;
  if (next.league) merged.league = next.league;
  merged.ids = nextIds.slice();
  merged.set1 = Array.isArray(next.set1) ? next.set1.slice() : [];
  merged.set2 = Array.isArray(next.set2) ? next.set2.slice() : [];
  if (Array.isArray(next.set3)) merged.set3 = next.set3.slice();
  else delete merged.set3;
  if (next.variants) merged.variants = { ...next.variants };
  else delete merged.variants;
  if (Array.isArray(next.liveIds) || syncSource || next.syncSource || next.source === "PoB 2") {
    for (const [, live] of passivePools) merged[live] = Array.isArray(next[live]) ? next[live].slice() : undefined;
    retainLocalPassives(prev, merged, nodes);
  }
  merged.gear = nextGear;
  if (next.activeSlots) merged.activeSlots = {...next.activeSlots};
  else delete merged.activeSlots;
  if (next.companionGear || prev.companionGear)
    setCompanionGear(merged,next.companionGear,prev.companionGear);
  merged.skills = nextSkills.map((g) => (Array.isArray(g) ? g.slice() : [String(g || "")]));
  if (Array.isArray(next.skillDetails)) {
    merged.skillDetails = structuredClone(next.skillDetails);
  } else {
    delete merged.skillDetails;
  }
  const snapshot=Array.isArray(next.liveIds) || /^PoB 2/.test(next.source||"") ||
    ["pob-local","browser-folder","bld-pob-watch","pobb.in"].includes((syncSource||next.syncSource)?.kind);
  for (const key of ["attrOverrides","questMods","pobConfig","_pobStats"]) {
    if (key==="questMods" ? Array.isArray(next[key]) : next[key] && typeof next[key]==="object")
      merged[key]=structuredClone(next[key]);
    else if (snapshot) delete merged[key];
  }
  if (typeof next.notes === "string" && next.notes.trim()) {
    merged.notes = next.notes;
  }
  if (next.source) merged.source = next.source;
  merged.importedAt = next.importedAt || syncSource?.syncedAt || next.syncSource?.syncedAt || prev.importedAt;

  // Preserve custom playstyle if the user had one; otherwise adopt incoming default playstyle
  if (preservedPlaystyle) {
    merged.playstyle = preservedPlaystyle;
  } else if (next.playstyle && typeof next.playstyle === "object") {
    merged.playstyle = structuredClone(next.playstyle);
  } else delete merged.playstyle;

  const nextMeta=mergedSkillMeta(preservePlaystyle ? prev : {},{...next,skills:nextSkills},matched);
  // Resolve against the merged gear after restoring the player's matching choices.
  const changedWeapons = ["Weapon I", "Weapon II", "Offhand I", "Offhand II"]
    .some(slot => prevGear[slot] !== nextGear[slot]);
  if (changedWeapons && nextMeta) {
    merged.skillMeta = nextMeta;
    nextMeta.forEach((meta, i) => {
      if (meta?.weaponSet && meta.weaponSet!=="set3") meta.weaponSet = resolveWeaponSet(merged, i);
    });
  }
  if (nextMeta) merged.skillMeta = nextMeta;
  else delete merged.skillMeta;

  const resolvedSource = syncSource || next.syncSource || prev.syncSource || null;
  if (resolvedSource && typeof resolvedSource === "object") {
    merged.syncSource = {
      ...resolvedSource,
      syncedAt: resolvedSource.syncedAt || merged.importedAt,
    };
  }

  if (nodes) normalizeTreeChoices(merged, nodes);
  normalizeWeaponSets(merged, nodes);

  // Build concise human-readable diff summary
  // A move between pools refunds one point and spends one in its new pool.
  let passivesAdded = 0, passivesRemoved = 0;
  for (const [pool, live] of passivePools) {
    const before = new Set(prev[pool] || []);
    const after = new Set(merged[pool] || []);
    for (const id of after) if (!before.has(id)) passivesAdded++;
    for (const id of before) if (!after.has(id)) passivesRemoved++;
    // Count promotions and refunds already made locally exactly once.
    if (Array.isArray(prev[live]) && Array.isArray(merged[live])) {
      const wasLive = new Set(prev[live]), nowLive = new Set(merged[live]);
      for (const id of nowLive) if (!wasLive.has(id) && before.has(id)) passivesAdded++;
      for (const id of wasLive) if (!nowLive.has(id) && !before.has(id)) passivesRemoved++;
    }
  }

  const allSlots = new Set([...Object.keys(prevGear), ...Object.keys(merged.gear || {})]);
  let gearChanged = 0;
  for (const sl of allSlots) {
    if (String(prevGear[sl] || "").trim() !== String(merged.gear?.[sl] || "").trim()) {
      gearChanged++;
    }
  }
  const companionBefore=companionItems(prev.companionGear), companionAfter=companionItems(merged.companionGear);
  for (const key of companionSlots) if (companionBefore[key]!==companionAfter[key]) gearChanged++;
  const flags=new Set([...Object.keys(prev.activeSlots||{}),...Object.keys(merged.activeSlots||{})]);
  for (const key of flags) if (!!prev.activeSlots?.[key]!==!!merged.activeSlots?.[key] &&
      prevGear[key]===merged.gear?.[key]) gearChanged++;
  const skillState=b=>JSON.stringify([b.skills||[],b.skillDetails,b.skillMeta]);
  const skillsChanged = skillState(prev)!==skillState(merged);
  const config=b=>JSON.stringify([b.questMods||[],b.attrOverrides||{},b.pobConfig||{}]);
  const configChanged=config(prev)!==config(merged);

  const parts = [];
  if (merged.level && prevLevel && merged.level !== prevLevel) {
    parts.push(`Lv ${prevLevel} → ${merged.level}`);
  } else if (merged.level && !prevLevel) {
    parts.push(`Lv ${merged.level}`);
  }
  if (passivesAdded && passivesRemoved) {
    parts.push(`+${passivesAdded}/−${passivesRemoved} passives`);
  } else if (passivesAdded) {
    parts.push(`+${passivesAdded} passive${passivesAdded === 1 ? "" : "s"}`);
  } else if (passivesRemoved) {
    parts.push(`−${passivesRemoved} passive${passivesRemoved === 1 ? "" : "s"}`);
  }
  if (gearChanged) {
    parts.push(`${gearChanged} gear updated`);
  }
  if (configChanged) parts.push("configuration updated");
  if (skillsChanged) {
    parts.push(`skills updated`);
  }

  const summary =
    `Synced ${merged.name}` +
    (parts.length ? ` · ${parts.join(" · ")}` : " · up to date");

  return {
    build: merged,
    preservedPlaystyle: !!preservedPlaystyle,
    diff: {
      levelFrom: prevLevel,
      levelTo: merged.level || 0,
      passivesAdded,
      passivesRemoved,
      gearChanged,
      skillsChanged, configChanged,
    },
    summary,
  };
}

const AtlasModel = (() => {
  const HISTORY_LIMIT = 50;
  const ASC_POINT_CAP = 8;
  const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);
  const limitOf = (s) => (Number.isInteger(s?.maxHistory) && s.maxHistory > 0 ? s.maxHistory : HISTORY_LIMIT);
  const frame = (build, past, future, rev, maxHistory, epoch = null) => ({ build, past, future, rev, maxHistory, epoch });
  const fail = (state, reason, extra) => ({ ok: false, reason, state, build: state.build, rev: state.rev, baseRev: state.rev, epoch: state.epoch ?? null, ...extra });
  const stale = (state, rev) => rev != null && rev !== state.rev;
  const trimPast = (arr, limit) => (arr.length > limit ? arr.slice(arr.length - limit) : arr);

  function startsForBuild(b, nodes) {
    if (!b || !nodes) return [];
    const out = [];
    for (const n of Object.values(nodes)) {
      if (n?.k === "start" && (n.c?.includes(b.cls) || (n.a && n.a === b.asc))) out.push(n.id);
    }
    return out;
  }

  const rootIdsOf = (b, nodes, starts) => (Array.isArray(starts) ? starts : startsForBuild(b, nodes));

  function isWeaponSetOverCap(b, nodes, id, path, mode) {
    if ((mode !== "set1" && mode !== "set2") || !path?.length || !b || !nodes) return false;
    const own = Array.isArray(b[mode]) ? b[mode] : [];
    return !own.includes(id) && paidSetPoints([...own, ...path], nodes) > weaponSetLimit(b);
  }

  const ascPointsUsed = (b, nodes) => (b && nodes ? paidAscendancy(b.ids || [], nodes) : 0);

  function isAscOverCap(b, nodes, id, path) {
    return Boolean(b && nodes && path?.length && !(b.ids || []).includes(id) && ascPointsUsed(b, nodes) + ascPathCost(b, path, nodes) > ASC_POINT_CAP);
  }

  function pruneOrphanedSets(b, nodes, starts) {
    if (!b || !nodes) return b;
    const roots = rootIdsOf(b, nodes, starts);
    const shared = new Set(b.ids || []);
    const keep = (ids) => {
      if (!ids?.length) return [];
      const seen = treeReachable(b, nodes, roots, new Set([...shared, ...ids]));
      return ids.filter((id) => seen.has(id));
    };
    b.set1 = keep(b.set1);
    b.set2 = keep(b.set2);
    if (b.set3?.length && shared.has(50042)) b.set3 = keep(b.set3);
    if (!shared.has(50042) || !b.set3?.length) delete b.set3;
    return b;
  }

  function canMoveSharedToSet(b, nodes, starts, id, targetMode) {
    if (!b || !nodes?.[id] || !(b.ids || []).includes(id) || (targetMode !== "set1" && targetMode !== "set2")) return false;
    if (!isWeaponSetEligibleNode(nodes[id])) return false;
    const targetArr = b[targetMode] || [];
    const otherArr = b[targetMode === "set1" ? "set2" : "set1"] || [];
    if (paidSetPoints(targetArr, nodes) >= weaponSetLimit(b)) return false;
    const roots = rootIdsOf(b, nodes, starts);
    const nextShared = new Set((b.ids || []).filter((i) => i !== id));
    const connected = (pool) => {
      const seen = treeReachable(b, nodes, roots, pool);
      for (const x of pool) if (nodes[x]?.e?.size && !seen.has(x)) return false;
      return true;
    };
    return (
      connected(nextShared) &&
      (!otherArr.length || connected(new Set([...nextShared, ...otherArr]))) &&
      (!b.set3?.length || connected(new Set([...nextShared, ...b.set3])))
    );
  }

  function normalizeBuild(b, nodes, starts, { pruneSets = false } = {}) {
    if (!b || typeof b !== "object") return b;
    b.gear = b.gear && typeof b.gear === "object" ? normalizeGearMap(b.gear) : {};
    migratePassiveTree(b, nodes);
    if (nodes) normalizeTreeChoices(b, nodes);
    if (pruneSets && nodes) pruneOrphanedSets(b, nodes, starts);
    normalizeWeaponSets(b, nodes);
    return b;
  }

  function createState(build, { nodes = null, starts = null, maxHistory = HISTORY_LIMIT, rev = 0, past = [], future = [], epoch = null } = {}) {
    const b = structuredClone(build);
    if (nodes) normalizeBuild(b, nodes, starts);
    const limit = limitOf({ maxHistory });
    const cloneHist = (arr) => (Array.isArray(arr) ? trimPast(arr, limit).map((s) => structuredClone(s)) : []);
    return frame(b, cloneHist(past), cloneHist(future), Number.isInteger(rev) && rev >= 0 ? rev : 0, limit, epoch);
  }

  function commit(state, nextBuild, { nodes = null, starts = null, expectedRev = null, recordHistory = true, pruneSets = false, normalize = true, extra = null } = {}) {
    if (stale(state, expectedRev)) return fail(state, "stale_revision");
    const limit = limitOf(state);
    const next = structuredClone(nextBuild);
    if (normalize) normalizeBuild(next, nodes, starts, { pruneSets });
    else if (pruneSets && nodes) pruneOrphanedSets(next, nodes, starts);
    const nextPast = recordHistory ? trimPast(state.past.concat([structuredClone(state.build)]), limit) : trimPast(state.past.slice(), limit);
    const nextState = frame(next, nextPast, [], state.rev + 1, limit, state.epoch ?? null);
    return { ok: true, state: nextState, build: next, rev: nextState.rev, baseRev: state.rev, epoch: state.epoch ?? null, ...extra };
  }

  function applyRoute(state, nodes, { id, mode = "shared", starts = null, expectedIds = null, expectedRev = null } = {}) {
    if (stale(state, expectedRev)) return fail(state, "stale_revision");
    if (!state?.build || !nodes?.[id]) return fail(state, "invalid_node");
    const roots = rootIdsOf(state.build, nodes, starts);
    const path = treeRoute(state.build, nodes, roots, id, mode);
    if (!path.length) return fail(state, "no_route", { path });
    if (Array.isArray(expectedIds) && (expectedIds.length !== path.length || expectedIds.some((x, i) => x !== path[i]))) {
      return fail(state, "stale_route", { path });
    }
    const isSet = mode === "set1" || mode === "set2";
    const pool = isSet ? mode : "ids";
    const b = state.build;
    const cur = Array.isArray(b[pool]) ? b[pool] : [];
    const remove = cur.includes(id);
    if (!remove && (isSet ? isWeaponSetOverCap(b, nodes, id, path, mode) : isAscOverCap(b, nodes, id, path))) {
      return fail(state, isSet ? "weapon_set_cap" : "asc_cap", { path, mode: isSet ? mode : "shared" });
    }
    const next = structuredClone(b);
    next[pool] = remove ? cur.filter((i) => !path.includes(i)) : cur.concat(path);
    return commit(state, next, {
      nodes,
      starts: roots,
      pruneSets: !isSet && remove,
      extra: { action: remove ? "refund" : "allocate", path, mode: isSet ? mode : "shared" },
    });
  }

  function moveSharedToSet(state, nodes, { id, targetMode, starts = null, expectedRev = null } = {}) {
    if (stale(state, expectedRev)) return fail(state, "stale_revision");
    const nid = Number(id);
    if (!Number.isInteger(nid) || (targetMode !== "set1" && targetMode !== "set2")) return fail(state, "invalid_move");
    const roots = rootIdsOf(state.build, nodes, starts);
    if (!canMoveSharedToSet(state.build, nodes, roots, nid, targetMode)) return fail(state, "move_blocked");
    const next = structuredClone(state.build);
    next.ids = (next.ids || []).filter((i) => i !== nid);
    next[targetMode] = (next[targetMode] || []).concat(nid);
    return commit(state, next, { nodes, starts: roots, extra: { action: "move", id: nid, mode: targetMode } });
  }

  function chooseVariant(state, nodes, { parent, effect, mode = "shared", starts = null, expectedRev = null } = {}) {
    if (stale(state, expectedRev)) return fail(state, "stale_revision");
    const b = state.build;
    const node = nodes?.[parent];
    if (!node || node.a !== b.asc || !node.effects?.includes(effect) || mode !== "shared") return fail(state, "invalid_variant");
    const roots = rootIdsOf(b, nodes, starts);
    const hasParent = (b.ids || []).includes(parent);
    const path = hasParent ? [] : treeRoute(b, nodes, roots, parent, "shared");
    if (!hasParent && (!path.length || isAscOverCap(b, nodes, parent, path))) return fail(state, "asc_cap", { path });
    const next = structuredClone(b);
    next.ids = (next.ids || []).concat(path);
    if (nodes[effect]?.choiceParent === parent) next.ids = next.ids.filter((i) => nodes[i]?.choiceParent !== parent).concat(effect);
    next.variants = { ...next.variants, [parent]: effect };
    return commit(state, next, { nodes, starts: roots, pruneSets: true, extra: { action: "variant", parent, effect, path } });
  }

  function applyProposal(state, nodes, changes, { starts = null, expectedRev = null, validateAssumption = null } = {}) {
    if (stale(state, expectedRev)) return fail(state, "stale_revision");
    const ch = changes && typeof changes === "object" ? changes : {};
    const hadSet3 = Array.isArray(state.build?.set3);
    const next = structuredClone(state.build);
    const rem = Array.isArray(ch.removeNodes) ? ch.removeNodes.map(Number) : [];
    const add = Array.isArray(ch.addNodes) ? ch.addNodes.map(Number) : [];
    const roots = nodes ? rootIdsOf(next, nodes, starts) : [];
    if (rem.length || add.length) {
      const remSet = new Set(rem.filter((nid) => !nodes?.[nid] || nodes[nid].e?.size > 0));
      const pool = ch.wsMode === "set1" || ch.wsMode === "set2" ? ch.wsMode : "ids";
      const isSet = pool !== "ids";
      const ALL_POOLS = ["ids", "set1", "set2", "set3"];
      if (isSet) {
        const occupied = new Set(ALL_POOLS.filter((k) => k !== pool).flatMap((k) => next[k] || []));
        for (const nid of add) {
          if (occupied.has(nid)) return fail(state, "pool_overlap");
          if (nodes && (!nodes[nid] || !isWeaponSetEligibleNode(nodes[nid]))) return fail(state, "invalid_node");
        }
      }
      const kept = [...new Set(Array.isArray(next[pool]) ? next[pool] : [])].filter((nid) => !remSet.has(nid));
      const keptSet = new Set(kept);
      for (const nid of add) {
        if (Number.isInteger(nid) && !keptSet.has(nid) && (!nodes || nodes[nid])) {
          keptSet.add(nid);
          kept.push(nid);
        }
      }
      next[pool] = kept;
      if (!isSet) {
        for (const key of ["set1", "set2", "set3"]) if (next[key]) next[key] = next[key].filter((id) => !keptSet.has(id));
        if (!keptSet.has(50042)) delete next.set3;
      }
      if (nodes) {
        normalizeTreeChoices(next, nodes);
        if (isSet && paidSetPoints(next[pool], nodes) > weaponSetLimit(next)) return fail(state, "weapon_set_cap");
        if (!isSet && ascPointsUsed(next, nodes) > ASC_POINT_CAP && ascPointsUsed(next, nodes) > ascPointsUsed(state.build, nodes)) {
          return fail(state, "asc_cap");
        }
        if (!roots.length) {
          if (ALL_POOLS.some((k) => next[k]?.length)) return fail(state, "disconnected");
        } else {
          const hasEdge = (id) => nodes[id]?.e?.size > 0;
          const poolOf = (b, k) => new Set(k === "ids" ? b.ids || [] : [...(b.ids || []), ...(b[k] || [])]);
          for (const key of ALL_POOLS) {
            const arr = next[key];
            if (!arr?.length) continue;
            const beforeSeen = treeReachable(state.build, nodes, roots, poolOf(state.build, key));
            const preDead = new Set((state.build[key] || []).filter((id) => hasEdge(id) && !beforeSeen.has(id)));
            const afterSeen = treeReachable(next, nodes, roots, poolOf(next, key));
            if (
              (key === pool && add.some((nid) => hasEdge(nid) && !afterSeen.has(nid))) ||
              arr.some((id) => hasEdge(id) && !preDead.has(id) && !afterSeen.has(id))
            ) {
              return fail(state, "disconnected");
            }
          }
        }
      }
    }
    if (Array.isArray(ch.supportSwaps) && ch.supportSwaps.length) {
      next.skills = Array.isArray(next.skills) && next.skills.length ? next.skills : [["Generic Attack"]];
      for (const sw of ch.supportSwaps) {
        if (!sw || typeof sw !== "object") continue;
        const req = Number.isFinite(Number(sw.skillIdx)) ? Math.max(0, Math.floor(Number(sw.skillIdx))) : 0;
        const idx = Math.min(req, next.skills.length - 1);
        const grp = Array.isArray(next.skills[idx]) ? next.skills[idx].slice() : [String(next.skills[idx] || "Generic Attack")];
        let removed = null, added = null;
        if (sw.remove) {
          const pos = grp.findIndex((s, i) => i > 0 && String(s).toLowerCase() === String(sw.remove).trim().toLowerCase());
          if (pos > 0) removed = grp.splice(pos, 1)[0];
        }
        if (sw.add) {
          const name = String(sw.add).trim();
          if (!grp.some((s, i) => i > 0 && String(s).toLowerCase() === name.toLowerCase())) {
            added = name;
            grp.push(name);
          }
        }
        next.skills[idx] = grp;
        if (next.skillDetails?.[idx]) updateSupportDetails(next, idx, removed, added);
      }
    }
    if (ch.playstyle && typeof ch.playstyle === "object") {
      const patch = structuredClone(ch.playstyle);
      const merged = { ...next.playstyle, ...patch };
      for (const key of Object.keys(patch)) {
        if (!UNSAFE_KEYS.has(key) && patch[key] && typeof patch[key] === "object" && !Array.isArray(patch[key])) {
          merged[key] = { ...next.playstyle?.[key], ...patch[key] };
        }
      }
      next.playstyle = merged;
    }
    if (ch.itemSwaps && typeof ch.itemSwaps === "object") {
      next.gear = next.gear || {};
      for (const [slot, val] of Object.entries(ch.itemSwaps)) {
        if (UNSAFE_KEYS.has(slot)) continue;
        const text = typeof val === "string" ? val : val?.text ?? val?.rawText ?? "";
        if (slot.startsWith("Companion:")) updateCompanionSlot(next, slot.slice(10), text);
        else replaceGearSlot(next, slot, text, val?.active);
      }
    }
    if (Array.isArray(ch.contextAssumptions) && ch.contextAssumptions.length) {
      const list = Array.isArray(next.contextAssumptions) ? next.contextAssumptions.slice() : [];
      for (const raw of ch.contextAssumptions) {
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
        const clean = typeof validateAssumption === "function" ? validateAssumption(raw) : { valid: true, assumption: raw };
        if (!clean.valid) continue;
        const idx = list.findIndex((e) => e && e.id === clean.assumption.id);
        if (idx >= 0) list[idx] = clean.assumption;
        else list.push(clean.assumption);
      }
      next.contextAssumptions = list;
    }
    const res = commit(state, next, {
      nodes,
      starts: roots.length ? roots : null,
      pruneSets: Boolean(nodes && roots.length),
      normalize: true,
      extra: { action: "proposal" },
    });
    if (res.ok && hadSet3 && res.build.ids?.includes(50042) && !res.build.set3) res.build.set3 = [];
    return res;
  }

  function stepHistory(state, isUndo, { expectedRev = null } = {}) {
    if (stale(state, expectedRev)) return fail(state, "stale_revision");
    const src = isUndo ? state.past : state.future;
    if (!src.length) return fail(state, isUndo ? "empty_history" : "empty_future");
    const limit = limitOf(state);
    const nextBuild = structuredClone(src[src.length - 1]);
    const cur = structuredClone(state.build);
    const nextPast = isUndo ? trimPast(state.past.slice(0, -1), limit) : trimPast(state.past.concat([cur]), limit);
    const nextFuture = isUndo ? trimPast(state.future.concat([cur]), limit) : trimPast(state.future.slice(0, -1), limit);
    const nextState = frame(nextBuild, nextPast, nextFuture, state.rev + 1, limit, state.epoch ?? null);
    return { ok: true, state: nextState, build: nextBuild, rev: nextState.rev, baseRev: state.rev, epoch: state.epoch ?? null, action: isUndo ? "undo" : "redo" };
  }

  const undo = (state, opts) => stepHistory(state, true, opts);
  const redo = (state, opts) => stepHistory(state, false, opts);

  function restore(state, snapshot, { nodes = null, starts = null, expectedRev = null, recordHistory = true } = {}) {
    if (stale(state, expectedRev)) return fail(state, "stale_revision");
    if (!snapshot || typeof snapshot !== "object") return fail(state, "invalid_snapshot");
    return commit(state, snapshot, { nodes, starts, recordHistory, normalize: Boolean(nodes), extra: { action: "restore" } });
  }

  function mergeSync(state, nodes, incoming, syncSource = null, opts = {}) {
    if (stale(state, opts.expectedRev ?? null)) return fail(state, "stale_revision");
    const merge = mergeSyncedBuild(state.build, incoming, syncSource, { ...opts, nodes });
    return commit(state, merge.build, {
      nodes,
      starts: opts.starts ?? null,
      recordHistory: opts.recordHistory !== false,
      normalize: Boolean(nodes),
      extra: { action: "merge_sync", merge },
    });
  }

  function buildPobXml(b, nodes, classes, classIds) {
    const [c, a] = b.asc ? classIds[b.asc] : [classIds[classes[b.cls][0]][0], ""];
    const variants = Object.entries(b.variants || {})
      .filter(([id, effect]) => (b.ids || []).includes(+id) && nodes[id]?.effects?.includes(effect))
      .map(([id, effect]) => `<VariantOverride nodeId="${Number(id)}" effectId="${effect}"/>`)
      .join("");
    const pools = [b.set1 || [], b.set2 || [], (b.ids || []).includes(50042) ? b.set3 || [] : []];
    const wsXml = pools.map((pool, i) => (pool.length ? `<WeaponSet${i + 1} nodes="${pool.join(",")}"/>` : "")).join("");
    const eq = b.companionGear ? Object.entries(companionItems(b.companionGear)) : [];
    const compXml = eq.length ? `<AtlasCompanion>${eq.map(([s, t]) => `<Equipment slot="${s}">${esc(t)}</Equipment>`).join("")}</AtlasCompanion>` : "";
    const allNodes = [...new Set([...(b.ids || []), ...pools.flat()])].join(",");
    return `<PathOfBuilding2><Build level="${Number(b.level) || 100}" className="${esc(b.cls)}" ascendClassName="${esc(b.asc)}" targetVersion="0_1" mainSocketGroup="1"/><Tree activeSpec="1"><Spec title="Atlas tree" treeVersion="1_0" classInternalId="${c}" ascendancyInternalId="${a}" nodes="${allNodes}" masteryEffects=""><Sockets/>${variants ? `<Overrides>${variants}</Overrides>` : "<Overrides/>"}${wsXml}</Spec></Tree>${compXml}</PathOfBuilding2>`;
  }

  return Object.freeze({
    HISTORY_LIMIT,
    ASC_POINT_CAP,
    startsForBuild,
    isWeaponSetOverCap,
    ascPointsUsed,
    isAscOverCap,
    pruneOrphanedSets,
    canMoveSharedToSet,
    normalizeBuild,
    createState,
    commit,
    applyRoute,
    moveSharedToSet,
    chooseVariant,
    applyProposal,
    undo,
    redo,
    restore,
    mergeSync,
    buildPobXml,
  });
})();
AtlasTreeRules.AtlasModel = AtlasModel;
