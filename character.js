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
  "Ring 3": "Ring III",
  "Ring 2": "Ring II",
  "Charm 1": "Charm I",
  "Charm 2": "Charm II",
  "Charm 3": "Charm III",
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
