const gearSlots = {
  Weapon: "Weapon I",
  Offhand: "Offhand I",
  Weapon2: "Weapon II",
  Offhand2: "Offhand II",
  "Weapon 1": "Weapon I",
  "Weapon 2": "Offhand I",
  "Weapon 1 Swap": "Weapon II",
  "Weapon 2 Swap": "Offhand II",
  Helm: "Helmet",
  BodyArmour: "Body armour",
  "Body Armour": "Body armour",
  Ring: "Ring I",
  Ring2: "Ring II",
  "Ring 1": "Ring I",
  "Ring 2": "Ring II",
  "Flask 1": "Flask I",
  "Flask 2": "Flask II",
};

function assignItem(b, key, text) {
  if (!text) return;
  let slot = Object.hasOwn(gearSlots, key)
    ? gearSlots[key]
    : String(key || "Extra gear");
  if (["__proto__", "constructor", "prototype"].includes(slot)) return;
  let s = slot,
    k = 2;
  while (b.gear[s]) s = slot + " " + k++;
  b.gear[s] = String(text);
}
function snapshot(b, level, source) {
  b.level = Math.max(0, Math.min(100, parseInt(level) || 0));
  b.source = source;
  b.importedAt = new Date().toISOString();
  let ids = [...new Set(b.ids.map(Number))];
  b.ids = ids.filter(
    (i) => N[i] && N[i].k !== "start" && (!N[i].a || N[i].a === b.asc),
  );
  let missed = ids.filter((i) => !N[i] || (N[i].a && N[i].a !== b.asc));
  if (ids.length && !b.ids.length)
    throw Error("No compatible passive IDs. Check the tree version.");
  b.importWarnings = [];
  if (missed.length)
    b.importWarnings.push(
      missed.length + " unrecognized or alternate passive allocations skipped.",
    );
  if (!b.ids.length)
    b.importWarnings.push("No allocated passive tree in this snapshot.");
  if (!b.asc)
    b.importWarnings.push(
      "Unascended character. Select an ascendancy under Edit when ready.",
    );
  return validate(b);
}
function fromCharacter(data) {
  if ("ids" in data) return validate(data);
  let c = data.character || data;
  if (!c?.class || !c.name || (!c.passives && !c.skills && !c.equipment))
    throw Error(
      "Use a single PoE 2 character response, a PoB code or Atlas JSON.",
    );
  const clean = (s) => String(s).toLowerCase().replace(/\W/g, "");
  const asc =
    Object.keys(classIDs).find((k) => clean(k) === clean(c.class)) || "";
  const cls = Object.keys(T.classes).find(
    (k) => clean(k) === clean(c.class) || T.classes[k].includes(asc),
  );
  if (!cls) throw Error("Character class not found in the 1.0 snapshot.");
  let b = empty(String(c.name), cls, asc);
  b.league = String(c.league || "");
  b.ids = c.passives?.hashes || [];
  b.skills = (c.skills || [])
    .map((g) =>
      [g, ...(g.socketedItems || [])]
        .map((x) => String(x.typeLine || x.baseType || x.name || ""))
        .filter(Boolean),
    )
    .filter((a) => a.length);
  for (const [i, g] of [
    ...(c.equipment || []),
    ...(c.jewels || []),
  ].entries()) {
    let text = [
      g.name,
      g.typeLine,
      ...(g.properties || []).map(
        (p) => p.name + " " + (p.values || []).map((x) => x[0]).join(", "),
      ),
      ...[
        "enchantMods",
        "implicitMods",
        "explicitMods",
        "runeMods",
        "fracturedMods",
        "craftedMods",
        "mutatedMods",
      ].flatMap((k) => g[k] || []),
    ]
      .filter(Boolean)
      .join("\n");
    assignItem(
      b,
      g.inventoryId === "Flask"
        ? "Flask " + (1 + (+g.x || 0))
        : g.inventoryId || "Jewel " + (i + 1),
      text,
    );
  }
  snapshot(b, c.level, "Character JSON");
  if (Object.keys(c.passives?.specialisations || {}).length)
    b.importWarnings.push(
      "Weapon-specific allocations excluded. Only the main tree is loaded.",
    );
  return b;
}
function fromPoB(doc, b, spec) {
  const attr = (el, key) => el?.getAttribute(key) || "";
  function set(parent, tag, key) {
    let p = doc.querySelector(parent),
      sets = Array.from(p?.querySelectorAll(tag) || []);
    return sets.find((e) => attr(e, "id") === attr(p, key)) || sets[0] || p;
  }
  const items = set("Items", "ItemSet", "activeItemSet"),
    skills = set("Skills", "SkillSet", "activeSkillSet");
  const itemMap = new Map(
    Array.from(doc.querySelectorAll("Items > Item"), (x) => [
      attr(x, "id"),
      x.textContent.trim(),
    ]),
  );
  for (const slot of items?.querySelectorAll("Slot") || [])
    assignItem(b, attr(slot, "name"), itemMap.get(attr(slot, "itemId")));
  const mainGroup = Number(attr(doc.querySelector("Build"), "mainSocketGroup")) || 1;
  let groupIndex = 0, mainSkillIdx = 0;
  for (const group of skills?.querySelectorAll("Skill") || []) {
    groupIndex++;
    if (attr(group, "enabled") === "false") continue;
    const gemName = g => attr(g, "nameSpec") || attr(g, "name") || attr(g, "skillId");
    const gems = Array.from(group.querySelectorAll("Gem"))
      .filter(g => attr(g, "enabled") !== "false" && gemName(g));
    const trigger = typeof AtlasModIR !== "undefined" ? AtlasModIR.triggerIndex(gems.map(gemName)) : -1;
    if (trigger > 0) gems.unshift(...gems.splice(trigger, 1));
    const names = gems.map(gemName);
    if (names.length) {
      const skIdx = b.skills.length;
      if (groupIndex === mainGroup) mainSkillIdx = skIdx;
      b.skills.push(names);
      b.skillDetails ??= [];
      const s1Attr = attr(group, "set1");
      const s2Attr = attr(group, "set2");
      const s1 = s1Attr === "true" ? true : s1Attr === "false" ? false : null;
      const s2 = s2Attr === "true" ? true : s2Attr === "false" ? false : null;
      const slotStr = attr(group, "slot");
      b.skillDetails.push({
        names: [...names],
        source: attr(group, "source"),
        slot: slotStr,
        set1: s1,
        set2: s2,
        gems: gems.map((g) => ({
          name: gemName(g),
          level: attr(g, "level"),
          quality: attr(g, "quality"),
        })),
      });
      if (s1 === true && s2 === false) {
        if (typeof setSkillWeaponSet === "function") setSkillWeaponSet(b, skIdx, "set1");
      } else if (s1 === false && s2 === true) {
        if (typeof setSkillWeaponSet === "function") setSkillWeaponSet(b, skIdx, "set2");
      } else if (/weapon\s*(?:1\s*swap|ii)|offhand\s*ii|swap/i.test(slotStr)) {
        if (typeof setSkillWeaponSet === "function") setSkillWeaponSet(b, skIdx, "set2");
      }
    }
  }
  for (const el of spec.querySelectorAll("VariantOverride")) {
    b.variants ??= {};
    b.variants[Number(attr(el, "nodeId"))] = Number(attr(el, "effectId"));
  }
  const parseWsIds = (raw) =>
    [...new Set(String(raw || "").split(",").filter(Boolean).map(Number))].filter(
      (i) => Number.isInteger(i) && isWeaponSetEligibleNode(N[i]),
    );
  const wsTags = Array.from(spec.querySelectorAll("WeaponSet, NodeSet"));
  const ws1 = [];
  const ws2 = [];
  for (const el of wsTags) {
    const wid = attr(el, "id");
    const nodesStr = attr(el, "nodes");
    if (wid === "1") ws1.push(...parseWsIds(nodesStr));
    else if (wid === "2") ws2.push(...parseWsIds(nodesStr));
  }
  if (!ws1.length && attr(spec, "weaponSet1Nodes")) ws1.push(...parseWsIds(attr(spec, "weaponSet1Nodes")));
  if (!ws2.length && attr(spec, "weaponSet2Nodes")) ws2.push(...parseWsIds(attr(spec, "weaponSet2Nodes")));
  if (ws1.length || ws2.length) {
    const sharedSet = new Set(b.ids || []);
    b.set1 = [...new Set(ws1)].filter((i) => !sharedSet.has(i)).slice(0, 24);
    const blk2 = new Set([...sharedSet, ...b.set1]);
    b.set2 = [...new Set(ws2)].filter((i) => !blk2.has(i)).slice(0, 24);
  }
  b.notes = doc.querySelector("Notes")?.textContent.trim() || "";
  b.name = attr(doc.querySelector("Build"), "characterName") || b.name;
  snapshot(b, attr(doc.querySelector("Build"), "level"), "PoB 2");
  normalizeTreeChoices(b, N);
  for (const socket of spec.querySelectorAll("Sockets > Socket")) {
    const node = Number(attr(socket, "nodeId"));
    if (node && !b.ids.includes(node)) continue;
    assignItem(b, node ? "Jewel " + node : "Jewel", itemMap.get(attr(socket, "itemId")));
  }
  if (b.skills.length) {
    b.playstyle ??= {};
    b.playstyle.rotation = [{ skillIdx: mainSkillIdx, weight: 100 }];
  }
  if (spec.querySelector("WeaponSets, WeaponSet") && !(b.set1?.length || b.set2?.length))
    b.importWarnings.push("Weapon-specific passive points are not separated.");
  return b;
}
function importReview(b) {
  const h =
    "<h3>" +
    esc(b.name) +
    "</h3><p>" +
    esc(
      [b.cls, b.asc, b.level ? "Level " + b.level : "", b.league]
        .filter(Boolean)
        .join(" · "),
    ) +
    '</p><div class="metrics">' +
    metric("Allocations", b.ids.length) +
    metric("Items", Object.keys(b.gear).length) +
    metric("Skill groups", b.skills.length) +
    "</div>";
  modal(
    "Review import",
    h +
      (Array.isArray(b.importWarnings)
        ? b.importWarnings
            .map((w) => "<p class=warn>" + esc(w) + "</p>")
            .join("")
        : "") +
      "<p>This creates a separate snapshot. Your existing builds stay saved.</p>" +
      input("Save as", "snapshotName", b.name) +
      "<button class=gold id=acceptSnapshot>Keep snapshot</button>",
  );
  $("#acceptSnapshot").onclick = () => {
    b.name = $("#snapshotName").value.trim() || b.name;
    importAsNewBuild(b);
  };
}
