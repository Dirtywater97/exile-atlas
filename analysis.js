// A deliberately narrow parser. Only whole, unconditional modifier lines are added.
const AtlasAnalysis = (() => {
  const patch = "1.0";
  const norm = (s) =>
    String(s)
      .replace(/\r/g, "")
      .split("\n")
      .map((line) => {
        const roll = line.match(/\{range:([\d.]+)\}/);
        const clean = line.replace(/\{[^}]*\}/g, "").trim();
        if (!roll || !(+roll[1] >= 0 && +roll[1] <= 1)) return clean;
        return clean.replace(/\(([\d.]+)-([\d.]+)\)/g, (_, a, b) => {
          const digits = Math.max(
            ...[a, b].map((x) => x.split(".")[1]?.length || 0),
          );
          return String(
            +(Number(a) + (+b - +a) * Number(roll[1])).toFixed(
              Math.min(digits, 4),
            ),
          );
        });
      })
      .filter(Boolean);
  const mods =
    /^([+-]?\d+(?:\.\d+)?)%? (increased (?:Fire|Spell|Area|Attack|Elemental|Physical|Cold|Lightning|Minion|Projectile|Melee|Critical|Critical Hit|Critical Spell)? ?Damage(?: Bonus)?|increased (?:Cast Speed|Attack Speed|Mana Regeneration Rate|Critical Hit Chance|Skill Effect Duration)|to (?:maximum Life|maximum Mana|Spirit|all Elemental Resistances|Fire Resistance|Cold Resistance|Lightning Resistance|Chaos Resistance))$/i;
  function totals(lines) {
    const out = {};
    for (const line of lines) {
      const m = line.match(mods);
      if (m) out[m[2]] = (out[m[2]] || 0) + Number(m[1]);
    }
    return out;
  }
  function delta(old, newer) {
    const a = norm(old),
      b = norm(newer),
      left = totals(a),
      right = totals(b);
    const differences = Array.from(
      new Set([...Object.keys(left), ...Object.keys(right)]),
    ).flatMap((k) => {
      let d = (right[k] || 0) - (left[k] || 0);
      return d
        ? [
            (d > 0 ? "+" : "") +
              Number(d.toFixed(2)) +
              (/Life$|Mana$|Spirit$/.test(k) ? "" : "%") +
              " " +
              k,
          ]
        : [];
    });
    const rest = (x, y) =>
      x.filter(
        (l) =>
          !y.includes(l) &&
          !mods.test(l) &&
          !/^Unique ID:|^Rarity:|^Implicits:|^--------/.test(l),
      );
    return { differences, lost: rest(a, b), added: rest(b, a) };
  }
  function inventory(b, set) {
    return Object.entries(b.gear)
      .filter(
        ([slot]) =>
          !/(?:Flask|Charm)/i.test(slot) &&
          (!/^(Weapon|Offhand) II?$/.test(slot) || slot.endsWith(" " + set)),
      )
      .flatMap(([slot, s]) => norm(s).map((line) => ({ slot, line })));
  }
  function assess(b, set = "I") {
    const items = inventory(b, set),
      lines = items.map((x) => x.line),
      skills = b.skills.map((g) => g[0]),
      has = (s) => skills.includes(s);
    const nodes = b.ids.filter((i) => N[i]).map((i) => N[i].v[b.cls] || N[i].d);
    const passives = nodes.flatMap((n) => n[1]),
      tree = totals(passives);
    const grants = items.filter((x) =>
      /^(Grants Skill|Trigger |Grants Level|Gain no inherent|Gain .* as Extra|[\d.]+% more )/i.test(
        x.line,
      ),
    );
    const rows = [];
    const add = (kind, title, detail, ref = "") =>
      rows.push({ kind, title, detail, ref });
    if (b.advice?.patch && !/^1\.0(?:\.|$)/.test(b.advice.patch))
      add(
        "Check",
        "Patch mismatch",
        "Atlas rules target 1.0. Verify every interaction on your patch.",
      );
    if (
      b.asc === "Oracle" &&
      !b.ids.includes(5571) &&
      b.ids.some((i) =>
        [12683, 4873, 12610, 49153, 61471, 61977, 15580].includes(i),
      )
    )
      add(
        "Check",
        "Missing Oracle prerequisite",
        "Power of the Storm and Comradery routes require The Unseen Path.",
        "The_Unseen_Path",
      );
    if (!b.asc)
      add(
        "Build",
        "Unascended",
        "Only allocated passives are counted. Ascendancy ideas are future options.",
      );
    if (lines.includes("Dusk Vigil")) {
      add(
        "Gear",
        "The staff supplies a trigger",
        "Casting a spell triggers Ember Fusillade. Check the staff-granted group before moving supports or comparing weapons. Losing a granted spell is a separate cost from losing damage modifiers.",
        "Dusk_Vigil",
      );
      if (
        has("Ember Fusillade") &&
        passives.some((x) => /increased Skill Effect Duration/.test(x))
      )
        add(
          "Test",
          "Measure time to first volley",
          "Your tree adds duration. Ember Fusillade resets its launch timer when recast. Compare one cast and sustained casting with the same supports. Check the actual triggered variant before cutting duration.",
          "Ember_Fusillade",
        );
    }
    for (const name of new Set(skills)) {
      const count = skills.filter((s) => s === name).length;
      if (count > 1)
        add(
          "Check",
          name + " appears " + count + " times",
          "Check group sources in game. Repeated names can represent granted and socketed variants. No duplicate damage has been assumed.",
        );
    }
    if (has("Spirits of Solerai"))
      add(
        "Mechanic",
        "Spiritfire is a spell",
        "Fire spells manifest spirits that cast your Spiritfire. Do not count their hits as player triggers without an energy test. Disable other damage sources and compare the meter before and after the summoning hit.",
        "Spirits_of_Solerai",
      );
    if (has("Raging Spirits"))
      add(
        "Mechanic",
        "Separate minion attacks",
        "Keep personal spell damage out of the Raging Spirits attack estimate.",
        "Raging_Spirits",
      );
    if (has("Sanguine Revelry"))
      add(
        "Check",
        "Is there a bleed source?",
        "Sanguine Revelry requires bleeding enemies. Check whether remnants appear in this setup before relying on it for Rage or recovery. Listed skills can be inactive.",
        "Sanguine_Revelry",
      );
    if (lines.includes("Enfolding Dawn"))
      add(
        "Gear",
        "Check Spirit before a body swap",
        "Enfolding Dawn grants 100 Spirit and removes the inherent Intelligence bonus. Compare actual free Spirit and mana after the swap.",
        "Enfolding_Dawn",
      );
    if (lines.includes("Keelhaul"))
      add(
        "Gear",
        "Flask timing matters",
        "Keelhaul triggers Geyser on flask use. Its reduced flask recovery rates affect the timing of recovery. Measure mana over a sustained boss window.",
        "Keelhaul",
      );
    const linked = (...names) => b.skills.some(group => names.every(n => group.includes(n)));
    if (linked("Elemental Discharge")) {
      add("Mechanic", "Separate ailment sources from consumption",
        "Elemental Discharge prevents its linked spell from inflicting Ignite, Shock or Freeze. Identify another source for each element. Compare boss hits per second with actual explosions per second.",
        "Elemental_Discharge");
      if (linked("Snap","Elemental Discharge"))
        add("Check","Snap already consumes ailments","Move Elemental Discharge to a hitting spell without inherent ailment consumption.","Elemental_Discharge");
      if (linked("Thunderstorm","Elemental Discharge") && lines.includes("Radiant Grief"))
        add("Test","Isolate Radiance against one boss","Cast one storm within Radiance range. Disable other damage sources and record repeated fire explosions on one target. Compare without the helmet. Pack clear alone cannot establish reapplication speed.","Radiance");
    }
    for (const meta of ["Cast on Critical","Cast on Elemental Ailment"]) {
      if (linked(meta))
        add("Mechanic","Check the source of energy","Direct effects of triggered skills cannot supply energy. Record which manual skill starts the sequence and test trigger interval on a lone boss.","Energy");
      for (const manual of ["Expand","Morgana's Tempest"]) {
        if (linked(meta,manual))
          add("Check",manual+" requires manual casting","Review "+meta+" links. Use "+manual+" with a self-cast spell instead.",manual==="Expand"?"Expand":"Morganas_Tempest");
      }
    }
    if (linked("Thunderstorm") && nodes.some(n=>n[0]==="Wildsurge Incantation"))
      add("Test","Separate pack cost from boss sustain","Wildsurge halves cost and quarters duration. With no other duration changes a 12-second storm lasts 3 seconds. Maintaining uninterrupted coverage costs twice as much mana per second. Compare actual casts in equal time windows.","Wildsurge_Incantation");
    if (has("Cast on Critical"))
      add(
        "Mechanic",
        "Check energy per second",
        "Critical hits grant energy based on enemy power and the hit relative to the ailment threshold. Compare triggers on the same target. Avoid assuming every secondary effect qualifies.",
        "Cast_on_Critical",
      );
    if (nodes.some((n) => n[0] === "Forced Outcome"))
      add(
        "Mechanic",
        "Critical frequency and damage differ",
        "Each missed roll reduces the critical damage bonus by 50% on this patch. Use a measured average hit.",
        "Forced_Outcome",
      );
    if (has("Lunar Blessing"))
      add(
        "Test",
        "Measure Rage after spending",
        "Track time to refill after activation. A full Rage multiplier and a fresh extended Blessing should not both be assumed throughout the fight.",
        "Lunar_Blessing",
      );
    if (has("Sandblast"))
      add(
        "Test",
        "Check the secondary set",
        "Activate Sandblast and swap. Record whether it remains active, duration and additional triggers per second against one target.",
        "Sandblast",
      );
    if (has("Shred") && has("Frost Wall"))
      add(
        "Test",
        "Separate fragment sources",
        "Try Shred against an unfrozen target with and without the wall. Record whether destroying crystals produces fragments.",
        "Shred",
      );
    if (b.skills.some((g) => g.includes("Impale")))
      add(
        "Mechanic",
        "Keep an extraction hit",
        "A hit able to apply Impale cannot also extract it. Check the other attack before spending on additional extraction.",
        "Impale",
      );
    if (
      b.skills.some(
        (g) => g.includes("Brutality I") || g.includes("Brutality II"),
      ) &&
      lines.some((l) => /as Extra Fire/.test(l))
    )
      add(
        "Check",
        "Review Brutality links",
        "Check the linked skill’s elemental restrictions before counting extra fire.",
      );
    for (const w of b.importWarnings || [])
      if (!/Unascended/.test(w)) add("Import", "Importer warning", String(w));
    return { tree, gear: totals(lines), grants, rows };
  }
  function brief(b) {
    const sets = Object.keys(b.gear).some((k) =>
      /^(Weapon|Offhand) II$/.test(k),
    )
      ? ["I", "II"]
      : ["I"];
    return [
      "Atlas " +
        patch +
        " checks • conditional effects and unparsed modifiers excluded from totals. PoB rolls interpolated. Verify skill ownership in game.",
      ...sets.map((set) => {
        const a = assess(b, set);
        return [
          "Set " + set,
          set === "I" ? "Passive subtotals " + JSON.stringify(a.tree) : "",
          "Item subtotals " + JSON.stringify(a.gear),
          ...a.grants.map((x) => x.slot + " · " + x.line),
          ...a.rows
            .filter((x) => set === "I" || x.kind === "Gear")
            .map((x) => x.kind + " · " + x.title + " — " + x.detail),
        ]
          .filter(Boolean)
          .join("\n");
      }),
    ].join("\n");
  }
  return { patch, norm, totals, delta, assess, brief };
})();
