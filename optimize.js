const metric = (label, v) =>
  "<div><small>" + esc(label) + "</small><h3>" + esc(v) + "</h3></div>";
const signed = (n) =>
  (n > 0.004 ? "+" : "") + (Math.abs(n) < 0.005 ? "0" : Number(n.toFixed(2)));
function changes(d, dpsLabel = "DPS") {
  const isPob = d.engine === "pob";
  const rows = isPob
    ? [
        [dpsLabel, d.dpsDeltaPct ?? d.offense, "%", d.dpsDelta],
        ["EHP", d.ehpDeltaPct ?? d.defense, "%", d.ehpDelta],
        ["Life", d.life || 0, "", null],
        ["ES", d.es || 0, "", null],
        ["Armour", d.armour || 0, "", null],
        ["Evasion", d.evasion || 0, "", null],
      ]
    : [
        ["Hit output", d.offense, "%", null],
        ["Defence index", d.defense, "%", null],
        ["Life", d.life, "", null],
        ["Evasion mod", d.evasion, " pp", null],
        ["Recoup", d.recoup, " pp", null],
      ];
  return (
    "<div class=deltas>" +
    rows
      .filter((x, i) => i < 2 || Math.abs(x[1]) > 0.004)
      .map(([label, v, end, absVal]) => {
        const absSub =
          absVal != null && Math.abs(absVal) >= 1
            ? ` <small class="deltaAbs">(${absVal > 0 ? "+" : "−"}${Math.round(Math.abs(absVal)).toLocaleString("en-US")})</small>`
            : "";
        return (
          "<div><small>" +
          esc(label) +
          '</small><b class="' +
          (v < -0.004 ? "neg" : v > 0.004 ? "pos" : "") +
          '">' +
          signed(v) +
          end +
          absSub +
          "</b></div>"
        );
      })
      .join("") +
    "</div>"
  );
}
function unmodeledWarningHtml(d) {
  const list = d?.unmodeledRemoved || [];
  if (!list.length) return "";
  const names = [...new Set(list.map((u) => u.label))].slice(0, 3);
  return (
    `<div class="optUnmodeledWarn">⚠ Removes unmodeled mechanic: <b>${esc(names.join(", "))}</b>` +
    (list.length > names.length ? ` (+${list.length - names.length} more)` : "") +
    `</div>`
  );
}
function pathList(ids, cls = B.cls) {
  return (
    ids
      .map((i) => {
        let [name, mods] = nodeData(i, cls);
        return (
          "<div class=modrow>" +
          icon(N[i]) +
          "<div>" +
          esc(name) +
          "<small>" +
          mods.map(esc).join(" · ") +
          "</small></div></div>"
        );
      })
      .join("") || "None"
  );
}
let optTab = "Swaps",
  optTopState = {
    sortBy: "dps_per_pt",
    maxPoints: 0,
    includeSmall: false,
    nodeOnly: false,
    query: "",
  },
  trial = [],
  swapChoices = [],
  synergyChoices = [],
  synergySkillIdx = 0,
  synergyMechFilter = "all",
  previewSwapIdx = -1,
  previewSynergyIdx = -1,
  previewWsSplitIdx = -1,
  wsSplitChoices = [],
  wsSplitPresets = [],
  wsSplitLastAssignments = [],
  ascCmpChoices = [],
  ascCmpState = { budget: 8, sameClassOnly: false, metric: "combined" },
  cached = null,
  cachedSynergies = null,
  cachedAscCmp = null,
  cachedWsSplit = null;

let synGemCurvesRequested = false;

function formatMechLabel(id) {
  const reg =
    typeof BuildEval !== "undefined" && Array.isArray(BuildEval.MECHANIC_REGISTRY)
      ? BuildEval.MECHANIC_REGISTRY
      : [];
  const found = reg.find((m) => m.id === id);
  if (found) return found.label;
  return String(id || "")
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function applySynergyPackageToBuild(build, pkg, skillIdx) {
  if (!build || !pkg) return { ok: false, error: "Synergy package unavailable." };
  if (pkg.packageSpec) {
    const spec = pkg.packageSpec;
    const replay = AtlasEngine.evaluatePackage(build,spec,{includeProposedBuild:true});
    if (!replay.valid || replay.netPointDelta !== pkg.pointsCost ||
        replay.delta.dpsPct !== pkg.netGain.dpsPct || replay.delta.ehpPct !== pkg.netGain.ehpPct ||
        replay.addedNodes.length !== spec.addNodes.length || replay.removedNodes.length !== spec.removeNodes.length ||
        replay.supportChanges.some((c,i)=>c.added !== spec.swapSupports[i].add ||
          c.removed !== (spec.swapSupports[i].remove || null))) {
      return {ok:false,error:"This package has changed. Refresh Synergies."};
    }
    const next = replay.proposedBuild;
    return {ok:true,nextIds:next.ids,nextSkills:next.skills,nextDetails:next.skillDetails,
      addCount:replay.addedNodes.length,remCount:replay.removedNodes.length,title:pkg.title};
  }
  const addIds = pkg.addedNodes || [], remIds = pkg.removedNodes || [];
  const result = AtlasEngine.evaluatePackage(build, { addNodes: addIds, removeNodes: remIds });
  if (!result.valid || result.addedNodes.length !== addIds.length ||
      result.removedNodes.length !== remIds.length || result.netPointDelta !== pkg.netPointDelta) {
    return { ok: false, error: "Tree changed or package no longer reachable. Refresh Synergies." };
  }
  const nextIds = build.ids.filter((id) => !remIds.includes(id)).concat(addIds);
  const nextSkills = structuredClone(build.skills || []);
  const swap = pkg.supportSwap || {};
  const idx = Number.isInteger(skillIdx) && nextSkills[skillIdx] ? skillIdx : 0;
  let supportNote = "";
  if (nextSkills[idx] && (swap.add || swap.remove)) {
    const grp = nextSkills[idx];
    if (swap.remove) {
      const rPos = grp.findIndex(
        (s, i) => i > 0 && String(s).toLowerCase() === String(swap.remove).toLowerCase(),
      );
      if (rPos > 0) grp.splice(rPos, 1);
    }
    if (swap.add) {
      const hasAlready = grp.some(
        (s, i) => i > 0 && String(s).toLowerCase() === String(swap.add).toLowerCase(),
      );
      if (!hasAlready && AtlasTreeRules.enabledGems({...build,skills:nextSkills},idx).length < 6) {
        grp.push(swap.add);
      }
    }
    supportNote = swap.remove && swap.add
      ? `${swap.remove} → ${swap.add}`
      : swap.add
        ? `+${swap.add}`
        : `−${swap.remove}`;
  }
  return {
    ok: true,
    nextIds,
    nextSkills,
    addCount: addIds.length,
    remCount: remIds.length,
    supportNote,
    title: pkg.title || "Synergy package",
  };
}
function assumptions() {
  let c = profile(B);
  modal(
    "Pathing weights & safeguards",
    "<p>Pathing uses the unified PoE 2 damage &amp; EHP engine together with your active Playstyle (target, skill rotation, combat states, Rage, and custom mechanics). Adjust how much Pathing prioritizes EHP vs DPS below.</p>" +
      '<div class="inputs">' +
      input("Defence (EHP) weight % (0 = pure DPS, 100 = pure EHP)", "optweight", c.weight, "number") +
      "</div>" +
      "<label><input id=optprotect type=checkbox " +
      (c.protect ? "checked" : "") +
      "> Protect attribute travel nodes and unmodeled notables</label>" +
      "<p id=err></p>" +
      '<div class="actions">' +
      btn("Recalculate", "recalc", "", "gold") +
      btn("Edit Playstyle →", "editPlaystyleFromOpt", "", "ghostAct") +
      "</div>",
  );
  $("[data-a=recalc]").onclick = () => {
    const w = Number($("#optweight").value);
    if (!Number.isFinite(w) || w < 0 || w > 100) {
      $("#err").textContent = "Defence weight must be between 0 and 100.";
      return;
    }
    c.weight = Math.round(w);
    c.protect = $("#optprotect").checked;
    B.optimizer = c;
    cached = null;
    persist();
    closeModal();
    optimizeView();
  };
  if ($("[data-a=editPlaystyleFromOpt]")) {
    $("[data-a=editPlaystyleFromOpt]").onclick = () => {
      closeModal();
      if (typeof skillsUI !== "undefined") skillsUI.tab = "playstyle";
      go("Skills");
    };
  }
}
function tryButton(next, label = "Save as copy", cls = "") {
  normalizeWeaponSets(next);
  const { connected, detached } = partitionAllocations(next);
  const original = new Set(partitionAllocations(B).detached);
  if (detached.some((id) => !original.has(id)) ||
      !graph(next).legal(new Set(connected)) || paidAscendancy(next.ids, N) > 8) return "";
  let id = trial.push(next) - 1;
  return btn(label, "trial", id, cls);
}
function variation(cut, add, title) {
  let next = structuredClone(B);
  next.ids = B.ids.filter((i) => !cut.includes(i)).concat(add);
  next.name = B.name + " · " + title;
  next.notes =
    (B.notes || "") +
    "\nAtlas variation. Removed " +
    cut.map((i) => N[i].name).join(", ") +
    (add.length ? ". Added " + add.map((i) => N[i].name).join(", ") : "");
  delete next.source;
  delete next.importedAt;
  return next;
}
function formatSwapBucketCallout(baseBuckets, nextBuckets) {
  if (!baseBuckets || !nextBuckets) return "";
  const defs = [
    ["increased", "Increased"],
    ["speed", "Speed"],
    ["crit", "Crit"],
    ["moreExtra", "More/Extra"],
    ["enemyPen", "Enemy/Pen"],
  ];
  const shifts = [];
  for (const [key, label] of defs) {
    const prev = Number(baseBuckets[key] || 1);
    const next = Number(nextBuckets[key] || 1);
    if (!(prev > 0) || !(next > 0)) continue;
    const relPct = (next / prev - 1) * 100;
    if (Math.abs(relPct) >= 1.2 && Math.abs(next - prev) >= 0.015) {
      shifts.push({ key, label, prev, next, relPct });
    }
  }
  if (!shifts.length) return "";
  const rises = shifts.filter((s) => s.relPct > 0).sort((a, b) => b.relPct - a.relPct);
  const drops = shifts.filter((s) => s.relPct < 0).sort((a, b) => a.relPct - b.relPct);
  const fmtB = (s) => `${s.label} ×${s.prev.toFixed(2)} → ×${s.next.toFixed(2)}`;
  if (rises.length && drops.length) {
    const topDrop = drops[0];
    const topRise = rises[0];
    const satTag =
      baseBuckets.saturatedKey === topDrop.key ? `saturated ${topDrop.label}` : topDrop.label;
    return `Shifts ${satTag} → ${fmtB(topRise)}`;
  }
  if (rises.length) {
    return `Boosts ${rises.slice(0, 2).map(fmtB).join(" · ")}`;
  }
  return `Adjusts ${drops.slice(0, 2).map(fmtB).join(" · ")}`;
}

function computeSwapBucketHint(build, cut, add, gain, baseBuckets, activePs) {
  if (
    !baseBuckets ||
    typeof BuildEval === "undefined" ||
    !BuildEval.evaluateRotation ||
    !BuildEval.computeDamageBuckets
  ) {
    return "";
  }
  const dpsPct = Number(gain?.dpsDeltaPct ?? gain?.offense ?? 0);
  if (Math.abs(dpsPct) < 1) return "";
  const cutSet = new Set(cut || []);
  const kept = (build.ids || []).filter((id) => !cutSet.has(id));
  const keptSet = new Set(kept);
  const nextIds = kept.concat((add || []).filter((id) => !keptSet.has(id)));
  const simBuild = { ...build, ids: nextIds };
  const nextRot = BuildEval.evaluateRotation(simBuild, {
    source: "combined",
    playstyle: activePs,
    usePlaystyle: true,
  });
  const nextBuckets = BuildEval.computeDamageBuckets(nextRot);
  return formatSwapBucketCallout(baseBuckets, nextBuckets);
}

function optimizeView() {
  if (typeof setActiveRenderPanel === "function") setActiveRenderPanel("Optimize");
  trial = [];
  swapChoices = [];
  synergyChoices = [];
  ascCmpChoices = [];
  const c = profile(B);
  const activePs =
    typeof BuildEval !== "undefined" && BuildEval.getPlaystyle
      ? BuildEval.getPlaystyle(B, { set: typeof statsUI !== "undefined" ? statsUI.set : "I" })
      : null;
  const baseFingerprint = JSON.stringify([B.budget, BuildEval.buildFingerprint(B, {
    set:typeof statsUI!=="undefined" ? statsUI.set : "I",
    playstyle:activePs, scenario:typeof statsUI!=="undefined" ? statsUI.scenario : undefined,
  })]);
  const fingerprint = JSON.stringify([baseFingerprint, c]);
  if (previewSwapIdx >= 0 && cached?.key !== fingerprint) clearSwapPreview();
  const validModes = [
    "Swaps",
    "Five cuts",
    "Class test",
    "Top nodes",
    "Synergies",
    "Weapon sets",
    "Ascendancies",
  ];
  if (!validModes.includes(optTab)) optTab = "Swaps";

  const mainTabs = [
    ["Swaps", "Swaps"],
    ["Synergies", "Synergies"],
    ["Weapon sets", "Weapon sets"],
    ["Ascendancies", "Ascendancies"],
  ];

  const needsClassicOpt =
    optTab === "Swaps" || optTab === "Five cuts" || optTab === "Class test";
  if (needsClassicOpt && cached?.key !== fingerprint) {
    cached = { key: fingerprint, result: optimizeBuild(B, c) };
  }
  const r = cached?.key === fingerprint ? cached.result : null;
  const psSummary =
    activePs && typeof BuildEval !== "undefined" && BuildEval.playstyleSummaryChips
      ? BuildEval.playstyleSummaryChips(activePs, B).slice(0, 5).join(" · ")
      : c.boss
        ? "Boss"
        : "Mapping";
  const dpsMetricLabel = r?.label ? `${r.label} DPS` : "DPS";
  const headerDps = r?.base?.dps;
  const headerEhp = r?.base?.ehp;
  let heading =
    '<div class="scenario compactScenario"><div><small>UNIFIED POE 2 ENGINE · ' +
    esc((activePs?.target || (c.boss ? "boss" : "mapping")).toUpperCase()) +
    "</small><h3>" +
    esc(B.name) +
    "</h3><p>" +
    esc(psSummary) +
    (needsClassicOpt ? " · " + c.weight + "% EHP weight" : "") +
    (headerDps ? ` · ${Math.round(headerDps).toLocaleString("en-US")} DPS · ${Math.round(headerEhp).toLocaleString("en-US")} EHP` : "") +
    "</p></div></div>";
  const swapsSubBar = needsClassicOpt
    ? `<div class="subPillBar">` +
      `<div class="subPillGroup" role="tablist" aria-label="Swaps and cuts mode">` +
      [
        ["Swaps", "Swaps"],
        ["Five cuts", "Five cuts"],
        ["Class test", "Class test"],
      ]
        .map(
          ([k, lbl]) =>
            `<button type="button" class="subPillBtn${optTab === k ? " on" : ""}" data-a="optTab" data-v="${esc(k)}">${esc(lbl)}</button>`,
        )
        .join("") +
      `</div>` +
      `<div class="subPillRight">` +
      btn("Playstyle", "openPlaystyle", "", "ghostAct") +
      `</div>` +
      `</div>`
    : "";
  content(
    "Pathing",
    "Compare connected passive routes, coupled synergy packages, and ascendancies using the unified PoB-grade damage & EHP engine.",
    `<div class="panelBar">` +
      `<div class="barGroup" role="tablist" aria-label="Pathing views">` +
      mainTabs
        .map(([k, lbl]) => {
          const isActive = k === "Swaps" ? needsClassicOpt : optTab === k;
          return btn(lbl, "optTab", k, "tabBtn" + (isActive ? " on" : ""));
        })
        .join("") +
      `</div>` +
      `<div class="barGroup">` +
      `<button type="button" class="ghostAct accent" data-a="openRankFinder" title="Open Ranked Node Finder &amp; Power Heatmap">⚡ Top</button>` +
      `<button type="button" class="ghostAct" data-a="configure" title="Optimizer weights &amp; defence balance">⚙</button>` +
      `</div></div>` +
      swapsSubBar +
      `<details id="jewelRanker" class="flowReceipt"><summary>Jewel sockets <span>Rank by radius</span></summary><div class="jewelList"></div></details>` +
      heading +
      (needsClassicOpt
        ? "<details class=method><summary>How Pathing scores swaps</summary><p>Every candidate swap, point cut, and class test is evaluated through the unified PoE 2 engine using your equipped weapon/gear, skill rotation weights, active Playstyle combat states (Shapeshifted, Frozen, Rage, Charges, Ancestral Boost), hit chance, resistances, and effective HP (EHP).</p><p>Swaps rank real Rotation/Skill DPS% and EHP% using your Defence weight slider. Keystones, jewel sockets, permanent campaign quest bonuses, and detached/anointed notables are preserved. Inspect any unmodeled mechanic warnings before applying.</p><div id=omitted></div></details>"
        : "") +
      "<div id=analysis></div>",
  );
  let out = $("#analysis");

  if (optTab === "Top nodes") {
    renderTopNodesTab(out);
    return;
  }
  if (optTab === "Synergies") {
    renderSynergiesTab(out, baseFingerprint);
    return;
  }
  if (optTab === "Ascendancies") {
    renderAscendanciesTab(out, baseFingerprint);
    return;
  }
  if (optTab === "Weapon sets") {
    renderWeaponSetsTab(out, baseFingerprint);
    return;
  }

  if (r.error) {
    out.innerHTML = "<p>" + esc(r.error) + "</p>";
    return;
  }
  const preservedNotes = [];
  if (r.bonus?.length) {
    preservedNotes.push(
      `Preserving ${r.bonus.length} permanent campaign/quest bonus node${r.bonus.length === 1 ? "" : "s"}`,
    );
  }
  if (r.detached?.length) {
    const names = r.detached
      .slice(0, 3)
      .map((i) => nodeData(i, B.cls)[0])
      .join(", ");
    preservedNotes.push(
      `Preserving ${r.detached.length} detached/anointed node${r.detached.length === 1 ? "" : "s"} (${names}${r.detached.length > 3 ? "…" : ""}) outside route search`,
    );
  }
  const preservedBanner = preservedNotes.length
    ? `<p class="mutedSmall">Note: ${esc(preservedNotes.join(" · "))}.</p>`
    : "";
  if (r.read) {
    let skip = [...new Set(B.ids.flatMap((i) => r.read(i).skip))];
    $("#omitted").innerHTML =
      "<small>Unscored lines on this tree (" +
      skip.length +
      ")</small><p>" +
      skip.map(esc).join("<br>") +
      "</p>";
  }
  if (optTab === "Swaps") {
    let choices = r.swaps
      .filter(
        (s, i, a) => a.findIndex((t) => t.add.at(-1) === s.add.at(-1)) === i,
      )
      .slice(0, 10);
    swapChoices = choices;
    if (previewSwapIdx >= choices.length) previewSwapIdx = -1;
    const baseBucketsForSwaps =
      choices.length &&
      typeof BuildEval !== "undefined" &&
      BuildEval.evaluateRotation &&
      BuildEval.computeDamageBuckets
        ? BuildEval.computeDamageBuckets(
            BuildEval.evaluateRotation(B, {
              source: "combined",
              playstyle: activePs,
              usePlaystyle: true,
            }),
          )
        : null;
    out.innerHTML =
      preservedBanner +
      "<p>Checked " +
      r.cuts.length +
      " refundable routes of up to five points. Apply any swap directly to your tree with 1-click Undo, or preview it live on the canvas.</p>" +
      choices
        .map(({ cut, add, gain }, idx) => {
          const bucketHint = computeSwapBucketHint(
            B,
            cut,
            add,
            gain,
            baseBucketsForSwaps,
            activePs,
          );
          return (
            '<article class="card result swapCard' +
            (previewSwapIdx === idx ? " previewing" : "") +
            '" data-swap-idx="' +
            idx +
            '"><small>' +
            add.length +
            " POINT SWAP &nbsp; · &nbsp; " +
            signed(gain.rank) +
            " WEIGHTED SCORE</small><h3>" +
            esc(N[cut[0]].name) +
            " for " +
            esc(N[add.at(-1)].name) +
            "</h3>" +
            changes(gain, dpsMetricLabel) +
            (bucketHint
              ? `<div class="swapBucketHint">${esc(bucketHint)}</div>`
              : "") +
            unmodeledWarningHtml(gain) +
            '<div class="actions swapActs">' +
            btn(
              "Apply swap (−" + cut.length + " / +" + add.length + " pts)",
              "applySwap",
              idx,
              "ghostAct accent",
            ) +
            btn(
              previewSwapIdx === idx ? "Hide preview" : "Preview",
              "previewSwap",
              idx,
              "ghostAct" + (previewSwapIdx === idx ? " on" : ""),
            ) +
            tryButton(
              variation(cut, add, N[add.at(-1)].name),
              "Copy",
              "ghostAct",
            ) +
            btn("Locate", "node", add.at(-1), "ghostAct") +
            "</div><details>" +
            '<summary>Inspect passives</summary><div class="grid"><div><small class=neg>REMOVE</small>' +
            pathList(cut) +
            "</div><div><small class=pos>ADD</small>" +
            pathList(add) +
            "</div></div></details></article>"
          );
        })
        .join("");
    if (!choices.length)
      out.innerHTML +=
        "<p>No positive same-cost swaps found in the search window. Adjust the model or review terminal branches in Stats.</p>";
  }
  if (optTab === "Five cuts") {
    out.innerHTML =
      preservedBanner +
      '<article class="card result"><small>FREE UP TO FIVE POINTS</small><h3>' +
      r.five.length +
      " points reclaimable</h3><p>Each step selects the lowest modeled cost among removable points that keep the remaining tree connected. Read each effect before cutting utility.</p>" +
      changes(r.fiveDelta, dpsMetricLabel) +
      unmodeledWarningHtml(r.fiveDelta) +
      pathList(r.five) +
      '<div class="actions">' +
      (r.five.length
        ? btn(
            "Apply cuts (−" + r.five.length + " pts)",
            "applyCuts",
            "",
            "ghostAct accent",
          ) +
          tryButton(
            variation(r.five, [], "Trimmed"),
            "Save trimmed copy",
            "ghostAct",
          )
        : "") +
      "</div></article>";
  }
  if (optTab === "Class test") {
    let classes = Object.keys(T.classes);
    out.innerHTML =
      preservedBanner +
      "<div class=row>" +
      select(
        "Comparison class",
        "targetClass",
        classes,
        B.cls === "Druid" ? "Monk" : "Druid",
      ) +
      select("Ascendancy", "targetAsc", [], null) +
      "</div><div id=versus></div>";
    function calc() {
      let cls = $("#targetClass").value,
        a = $("#targetAsc").value;
      let alt = druidPlan(B, c, a, cls);
      let gain;
      if (typeof BuildEval !== "undefined" && BuildEval.evaluateRotation) {
        const curRot = BuildEval.evaluateRotation(B, {
          source: "combined",
          playstyle: activePs,
          usePlaystyle: true,
        });
        const altRot = BuildEval.evaluateRotation(alt, {
          source: "combined",
          playstyle: activePs,
          usePlaystyle: true,
        });
        const dpsDeltaPct =
          curRot.dpsRaw > 0
            ? +((altRot.dpsRaw / curRot.dpsRaw - 1) * 100).toFixed(2)
            : 0;
        const ehpDeltaPct =
          curRot.defences.ehp > 0
            ? +((altRot.defences.ehp / curRot.defences.ehp - 1) * 100).toFixed(2)
            : 0;
        gain = {
          engine: "pob",
          offense: dpsDeltaPct,
          defense: ehpDeltaPct,
          dpsDelta: Math.round(altRot.dpsRaw - curRot.dpsRaw),
          dpsDeltaPct,
          ehpDelta: Math.round(altRot.defences.ehp - curRot.defences.ehp),
          ehpDeltaPct,
          life: Math.round(altRot.defences.totalLife - curRot.defences.totalLife),
          es: Math.round(altRot.defences.totalEs - curRot.defences.totalEs),
          armour: Math.round(altRot.defences.totalArmour - curRot.defences.totalArmour),
          evasion: Math.round(altRot.defences.totalEvasion - curRot.defences.totalEvasion),
          rank: +((dpsDeltaPct * (100 - c.weight) + ehpDeltaPct * c.weight) / 100).toFixed(2),
        };
      } else {
        let m = model(alt, c),
          score = m.score(alt.ids);
        gain = m.delta(r.base, score);
      }
      let common = alt.ids.filter(
        (i) => active.has(i) && N[i].k === "big",
      ).length;
      let counts = (b) => {
        const bonuses = b.ids.filter((i) => !N[i].e || N[i].e.size === 0).length;
        return (
          b.ids.filter((i) => !N[i].a && N[i].e?.size > 0).length +
          " passive · " +
          paidAscendancy(b.ids, N) +
          " ascendancy" +
          (bonuses ? " · " + bonuses + " bonus" : "")
        );
      };
      let part = (b) =>
        "<div><h3>" +
        esc(b.asc || b.cls) +
        "</h3><small>" +
        counts(b) +
        "</small>" +
        pathList(
          b.ids.filter((i) => N[i].a && N[i].k === "big"),
          b.cls,
        ) +
        "<details><summary>Main tree notables</summary>" +
        pathList(
          b.ids.filter((i) => !N[i].a && ["big", "key"].includes(N[i].k)),
          b.cls,
        ) +
        "</details></div>";
      $("#versus").innerHTML =
        '<article class="card result"><small>ROUTE ESTIMATE · ' +
        common +
        " SHARED NOTABLES</small><h3>" +
        esc(a) +
        " relative to " +
        esc(B.asc || B.cls) +
        "</h3>" +
        changes(gain, dpsMetricLabel) +
        "<p>Greedy route from the new start with the same point caps. Favors shared notables, skips keystones and does not price unique ascendancy mechanics. Check the actual ascendancy effects below. Gear and skill plans carry over for testing, including links that may require changes.</p>" +
        (["set1", "set2"].some((key) => (B[key] || []).some((i) => !alt[key].includes(i) && !alt.ids.includes(i)))
          ? "<p>Weapon Set branches unreachable from the new start are excluded from the estimate and draft.</p>" : "") +
        tryButton(alt, "Save " + esc(a) + " draft") +
        "<div class=grid>" +
        part(B) +
        part(alt) +
        "</div></article>";
    }
    function populate() {
      let cls = $("#targetClass").value;
      $("#targetAsc").innerHTML = options(
        T.classes[cls],
        cls === "Druid" ? "Shaman" : "Martial Artist",
      );
      calc();
    }
    $("#targetClass").onchange = populate;
    $("#targetAsc").onchange = calc;
    populate();
  }
}

const SHORT_SYN_MECH_LABELS = {
  warcry: "Warcries",
  chill_freeze: "Freeze",
  heavy_stun: "Stun",
  armour_break: "Armour Break",
  crit: "Crit",
  power_charges: "Power",
  frenzy_charges: "Frenzy",
  endurance_charges: "Endurance",
  companions_minions: "Minions",
  crossbow_reload: "Crossbow",
};

function shortMechLabel(id) {
  return SHORT_SYN_MECH_LABELS[id] || formatMechLabel(id);
}

function buildDynamicSynergyChips(pkgs) {
  const relevant = (pkgs || []).filter((p) => p && (p.beatsCurrent !== false));
  const pool = relevant.length ? relevant : (pkgs || []);
  const counts = new Map();
  for (const pkg of pool.slice(0, 6)) {
    const id = String(pkg?.mechanic || "").trim();
    if (!id) continue;
    counts.set(id, (counts.get(id) || 0) + 1);
  }
  const distinct = [...counts.entries()].map(([id, count]) => ({
    id,
    label: shortMechLabel(id),
    count,
  }));
  // Hide filter row completely if fewer than 2 distinct mechanics were discovered
  if (distinct.length < 2) return [];
  return [{ id: "all", label: "All", count: pool.length }, ...distinct];
}

function renderSynergiesTab(out, baseFingerprint) {
  if (typeof AtlasEngine === "undefined" || !AtlasEngine.findSynergyPackages) {
    out.innerHTML = `<p class="mutedSmall">Synergy engine unavailable.</p>`;
    return;
  }
  // Preload datamined gem-curves.json lazily in background so support hover tooltips show exact stats immediately
  if (
    !synGemCurvesRequested &&
    AtlasEngine.hasExtraData &&
    !AtlasEngine.hasExtraData(["gemCurves"]) &&
    AtlasEngine.ensureExtraData
  ) {
    synGemCurvesRequested = true;
    AtlasEngine.ensureExtraData(["gemCurves"]).catch(() => {
      synGemCurvesRequested = false;
    });
  }

  // Discover nearby synergy packages once per build fingerprint,
  // then derive dynamic mechanic filter chips strictly from top relevant discovered packages (zero dead tabs!).
  if (cachedSynergies?.key !== baseFingerprint) {
    // Paint the shell first. A new render replaces #analysis, invalidating
    // this job if the user edits, switches builds or leaves the tab.
    if (out.isConnected && !out.dataset.netReady) {
      out.innerHTML = '<div class="netHeading"><b>Net swaps</b> · Opportunity cost</div>' +
        '<p role="status" class="mutedSmall">Comparing net swaps…</p>';
      requestAnimationFrame(()=>setTimeout(()=>{
        if (!out.isConnected || optTab !== "Synergies") return;
        out.dataset.netReady = "true";
        renderSynergiesTab(out,baseFingerprint);
      },0));
      return;
    }
    cachedSynergies = {
      key: baseFingerprint,
      net: AtlasEngine.optimizeNetSwaps(B,{metric:"dps",budget:10,maxHops:12,limit:26}),
      result: AtlasEngine.findSynergyPackages(B, {
        maxHops: 8,
        limit: 8,
      }),
    };
  }
  const res = cachedSynergies.result;
  const allPkgs = res?.packages || [];
  const dynamicChips = buildDynamicSynergyChips(allPkgs);
  const validMechIds = new Set(dynamicChips.map((c) => c.id));
  if (synergyMechFilter !== "all" && !validMechIds.has(synergyMechFilter)) {
    synergyMechFilter = "all";
  }

  const pkgs =
    synergyMechFilter === "all"
      ? allPkgs
      : allPkgs.filter((p) => p.mechanic === synergyMechFilter);
  const net = cachedSynergies.net;
  const combos = net.recommendations.map(r=>({...r,addedNodes:r.packageSpec.addNodes,removedNodes:r.packageSpec.removeNodes}));
  synergyChoices = [...combos,...pkgs];
  synergySkillIdx = Number.isInteger(res?.skillIdx) ? res.skillIdx : 0;
  if (previewSynergyIdx >= synergyChoices.length) previewSynergyIdx = -1;

  const chipsHtml = dynamicChips.length
    ? `<div class="totFilterCats synMechChips" role="tablist" aria-label="Filter synergy mechanic">` +
      dynamicChips
        .map(
          (c) =>
            `<button class="catChip${synergyMechFilter === c.id ? " on" : ""}" data-a="synMech" data-v="${esc(c.id)}" type="button">${esc(c.label)}</button>`,
        )
        .join("") +
      `</div>`
    : "";

  const fmtPct = (v) => {
    const n = Number(v || 0);
    if (Math.abs(n) < 0.05) return "0%";
    return (n > 0 ? "+" : "−") + Math.abs(n).toFixed(1) + "%";
  };
  const fmtInt = (v) => {
    if (v === Infinity) return "Immune";
    if (v === -Infinity) return "−Immune";
    const n = Math.round(Number(v || 0));
    if (!n) return "0";
    return (n > 0 ? "+" : "−") + Math.abs(n).toLocaleString("en-US");
  };
  const tone = (v) => (v > 0.04 ? "pos" : v < -0.04 ? "neg" : "muted");
  const tipSpan = (gemName, kind = "support") => {
    const clean = String(gemName || "").trim();
    if (!clean) return "";
    return `<span class="gemTipLink" data-gem-tip="${esc(clean)}" data-gem-kind="${kind}">${esc(clean)}</span>`;
  };

  const activeSkName = res?.skillName || "Primary";
  const summaryHtml =
    `<div class="engSummaryStrip">` +
    `<span>Active skill <b class="gemTipLink" data-gem-tip="${esc(activeSkName)}" data-gem-kind="active">${esc(activeSkName)}</b> · ${res?.evaluatedCount || 0} nearby clusters evaluated (≤${res?.maxHops || 8} hops)</span>` +
    `<span class="engMetaMs">${Math.round(res?.computedMs || 0)}ms</span>` +
    `</div>` +
    chipsHtml;

  const header = `<div class="netHeading"><b>Net swaps</b> · Opportunity cost</div>
    <div class="netSub">Full rotation · up to ${net.budget} new points · ${net.maxHops} hops</div>`;
  const netRows = combos.map((r,i)=>netSwapReceiptHtml(r,i,previewSynergyIdx===i,fmtPct,tone)).join("") ||
    `<p class="mutedSmall">${esc(net.warnings?.[0] || "No feasible upgrades in this range.")}</p>`;
  const rowsHtml = pkgs
    .map((pkg, index) => {
      const idx = index + combos.length;
      const mechLbl = formatMechLabel(pkg.mechanic);
      const uptimeChip =
        typeof pkg.derivedUptime === "number" && pkg.derivedUptime > 0 && pkg.derivedUptime <= 1
          ? `<span class="engChip">${Math.round(pkg.derivedUptime * 100)}% uptime</span>`
          : "";
      const swap = pkg.supportSwap || {};
      const skLabel = swap.skillName || pkg.skillName || activeSkName;
      const skHtml = tipSpan(skLabel, "active");
      const swapInnerHtml =
        swap.remove && swap.add
          ? `${skHtml}: Replace ${tipSpan(swap.remove, "support")} → ${tipSpan(swap.add, "support")}`
          : swap.add
            ? `${skHtml}: + ${tipSpan(swap.add, "support")} (open socket ${swap.nextSocket || (swap.socketCount || 0) + 1}/${swap.maxSockets || 5})`
            : swap.remove
              ? `${skHtml}: − ${tipSpan(swap.remove, "support")}`
              : "";
      const swapBadge = swapInnerHtml
        ? `<span class="engChip sup">${swapInnerHtml}</span>`
        : "";
      const pe = pkg.pointExpense || null;
      const ptsLbl =
        pe && pe.kind === "swap" && pe.removedCount > 0
          ? `−${pe.removedCount} / +${pe.addedCount} swap${pe.removedNames?.length ? ` (cut ${pe.removedNames.slice(0, 2).join(", ")}${pe.removedNames.length > 2 ? "…" : ""})` : ""}`
          : `+${pe?.addedCount ?? pkg.pointCost} new pt${(pe?.addedCount ?? pkg.pointCost) === 1 ? "" : "s"}`;
      const opp = pkg.opportunityCost || swap.opportunityCost || null;
      const oppSupHtml = opp?.vsSupport
        ? tipSpan(opp.vsSupport, "support")
        : esc(opp?.vsLabel || "simple link");
      const oppHtml = opp
        ? opp.slotsUsed > 0
          ? `<div class="engUnmodNote">vs. simple link (${oppSupHtml}${opp.baselineLinkPct > 0 ? ` +${opp.baselineLinkPct}%` : ""}): <b class="${tone(opp.netDpsPct)}">${fmtPct(opp.netDpsPct)} net DPS</b>${opp.worthUnlocking ? ` · <span class="pos">worth slot</span>` : opp.netDpsPct < -0.5 ? ` · <span class="neg">skip vs simple</span>` : ""}</div>`
          : `<div class="engUnmodNote">vs. simple link: 0 support slots used (passive cluster only)</div>`
        : "";
      const mhMin = pkg.maxHitDelta?.min;
      const hasMh = Number.isFinite(mhMin) && Math.abs(mhMin) >= 1;
      const anchorId =
        pkg.clusterNodes?.[0]?.id ??
        (pkg.addedNodes?.length ? pkg.addedNodes[pkg.addedNodes.length - 1] : null);
      const isPrev = previewSynergyIdx === idx;
      const warnHtml =
        pkg.warnings && pkg.warnings.length
          ? `<div class="optUnmodeledWarn">${esc(pkg.warnings[0])}</div>`
          : "";
      const nodeNames = (pkg.addedNodes || [])
        .map((id) => N?.[id]?.name)
        .filter(Boolean);

      return (
        `<article class="engRow synRow${pkg.beatsCurrent ? "" : " isLoser"}${isPrev ? " previewing" : ""}" data-syn-idx="${idx}">` +
        `<div class="engRowTop">` +
        `<div class="engRowTitle">` +
        `<b>${esc(pkg.title)}</b>` +
        `<span class="engPts">· ${esc(ptsLbl)}</span>` +
        `<span class="engChip mech">${esc(mechLbl)}</span>` +
        uptimeChip +
        swapBadge +
        (!pkg.beatsCurrent ? `<span class="engChip loser">Below current</span>` : "") +
        `</div>` +
        `</div>` +
        `<div class="engDeltaLine">` +
        `<span class="engDelta ${tone(pkg.dpsPct)}"><b>${fmtPct(pkg.dpsPct)} DPS</b><em>(${fmtPct(pkg.dpsPctPerPoint)}/pt)</em></span>` +
        `<span class="giDot" aria-hidden="true">·</span>` +
        `<span class="engDelta ${tone(pkg.ehpPct)}"><b>${fmtPct(pkg.ehpPct)} EHP</b></span>` +
        (hasMh
          ? `<span class="giDot" aria-hidden="true">·</span><span class="engDelta ${tone(mhMin)}"><b>${fmtInt(mhMin)} Max Hit</b></span>`
          : "") +
        `</div>` +
        `<p class="engWhy">${esc(pkg.why || "")}</p>` +
        oppHtml +
        warnHtml +
        `<div class="engActs">` +
        btn(
          isPrev ? "Hide preview" : "Preview",
          "previewSynergy",
          idx,
          "ghostAct" + (isPrev ? " on" : ""),
        ) +
        btn("Apply package", "applySynergy", idx, "ghostAct accent") +
        (anchorId != null ? btn("Locate", "node", anchorId, "ghostAct") : "") +
        (nodeNames.length
          ? `<span class="engPathHint" title="${esc(nodeNames.join(" → "))}">${esc(nodeNames.slice(0, 3).join(" → "))}${nodeNames.length > 3 ? "…" : ""}</span>`
          : "") +
        `</div>` +
        `</article>`
      );
    })
    .join("");

  out.innerHTML = header + `<div class="engList">${netRows}</div>` +
    `<details class="netRoute"${previewSynergyIdx>=combos.length || synergyMechFilter!=="all" ? " open" : ""}>
      <summary>Explore nearby mechanics</summary>${summaryHtml}<div class="engList">${rowsHtml}</div></details>`;
}

function renderAscendanciesTab(out, baseFingerprint) {
  if (typeof AtlasEngine === "undefined" || !AtlasEngine.compareAscendancies) {
    out.innerHTML = `<p class="mutedSmall">Ascendancy comparator unavailable.</p>`;
    return;
  }
  const { budget, sameClassOnly, metric } = ascCmpState;
  const ascKey = JSON.stringify([baseFingerprint, budget, sameClassOnly, metric]);
  if (cachedAscCmp?.key !== ascKey) {
    cachedAscCmp = {
      key: ascKey,
      result: AtlasEngine.compareAscendancies(B, {
        budget,
        sameClassOnly,
        metric,
        limit: 12,
      }),
    };
  }
  const res = cachedAscCmp.result;
  const ranked = res?.ranked || [];
  ascCmpChoices = ranked;

  const controlsHtml =
    `<div class="panelBar subPanelBar">` +
    `<div class="barGroup" role="group" aria-label="Ascendancy point budget">` +
    btn("4 pts", "ascBudget", "4", "tabBtn" + (budget === 4 ? " on" : "")) +
    btn("8 pts", "ascBudget", "8", "tabBtn" + (budget === 8 ? " on" : "")) +
    `</div>` +
    `<span class="barSep" aria-hidden="true"></span>` +
    `<div class="barGroup" role="group" aria-label="Ascendancy class scope">` +
    btn("Same class", "ascScope", "same", "tabBtn" + (sameClassOnly ? " on" : "")) +
    btn("All 26", "ascScope", "all", "tabBtn" + (!sameClassOnly ? " on" : "")) +
    `</div>` +
    `<span class="barSep" aria-hidden="true"></span>` +
    `<div class="barGroup" role="group" aria-label="Ranking metric">` +
    btn("Combined", "ascMetric", "combined", "tabBtn" + (metric === "combined" ? " on" : "")) +
    btn("DPS", "ascMetric", "dps", "tabBtn" + (metric === "dps" ? " on" : "")) +
    btn("EHP", "ascMetric", "ehp", "tabBtn" + (metric === "ehp" ? " on" : "")) +
    `</div>` +
    `</div>` +
    `<div class="engSummaryStrip">` +
    `<span>Evaluated <b>${res?.totalEvaluated || 0}</b> ascendancies (${budget} pts · vs ${esc(B.asc || "current")})</span>` +
    `<span class="engMetaMs">${Math.round(res?.computedMs || 0)}ms</span>` +
    `</div>`;

  const fmtPct = (v) => {
    const n = Number(v || 0);
    if (Math.abs(n) < 0.05) return "0%";
    return (n > 0 ? "+" : "−") + Math.abs(n).toFixed(1) + "%";
  };
  const fmtInt = (v) => {
    if (v === Infinity) return "Immune";
    if (v === -Infinity) return "−Immune";
    const n = Math.round(Number(v || 0));
    if (!n) return "0";
    return (n > 0 ? "+" : "−") + Math.abs(n).toLocaleString("en-US");
  };
  const tone = (v) => (v > 0.04 ? "pos" : v < -0.04 ? "neg" : "muted");

  const rowsHtml = ranked
    .map((entry, idx) => {
      const isCurrent = entry.ascendancy === B.asc;
      const notables = (entry.bestPath || []).filter((n) => n.notable);
      const pathDisplay = (notables.length ? notables : entry.bestPath || [])
        .map((n) => n.name)
        .filter(Boolean)
        .join(" → ");
      const unmod = (entry.unmodeledNotables || [])
        .slice(0, 3)
        .map((u) => u.name)
        .filter(Boolean);
      const mh = entry.minMaxHitDelta;
      const canSwitch = entry.sameClass && !isCurrent;

      return (
        `<article class="engRow ascRow${isCurrent ? " isCurrent" : ""}">` +
        `<div class="engRowTop">` +
        `<div class="engRowTitle">` +
        `<span class="engRank">#${idx + 1}</span>` +
        `<b>${esc(entry.ascendancy)}</b>` +
        `<span class="engChip">${esc(entry.className)}</span>` +
        (isCurrent ? `<span class="engChip current">Current</span>` : "") +
        `</div>` +
        (canSwitch
          ? btn("Switch & apply path", "applyAscPath", idx, "ghostAct accent")
          : "") +
        `</div>` +
        `<div class="engDeltaLine">` +
        `<span class="engDelta ${tone(entry.dpsPct)}"><b>${fmtPct(entry.dpsPct)} DPS</b></span>` +
        `<span class="giDot" aria-hidden="true">·</span>` +
        `<span class="engDelta ${tone(entry.ehpPct)}"><b>${fmtPct(entry.ehpPct)} EHP</b></span>` +
        `<span class="giDot" aria-hidden="true">·</span>` +
        `<span class="engDelta ${tone(mh)}"><b>${fmtInt(mh)} Min MaxHit</b></span>` +
        `</div>` +
        (pathDisplay
          ? `<div class="engPathLine">${esc(pathDisplay)}</div>`
          : "") +
        (unmod.length
          ? `<div class="engUnmodNote" title="${esc((entry.unmodeledNotables || []).map((u) => `${u.name}: ${u.text}`).join(" · "))}">Unmodeled notables: ${esc(unmod.join(", "))}</div>`
          : "") +
        `</article>`
      );
    })
    .join("");

  out.innerHTML = controlsHtml + `<div class="engList">${rowsHtml}</div>`;
}

function renderWeaponSetsTab(out, baseFingerprint) {
  if (typeof AtlasEngine === "undefined" || !AtlasEngine.optimizeWeaponSets) {
    out.innerHTML = `<p class="mutedSmall">Weapon Set optimizer unavailable.</p>`;
    return;
  }
  const c = profile(B);
  const metric = c.weight >= 65 ? "ehp" : c.weight <= 15 ? "dps" : "combined";
  const wsKey = JSON.stringify([baseFingerprint, metric]);
  if (cachedWsSplit?.key !== wsKey) {
    cachedWsSplit = {
      key: wsKey,
      result: AtlasEngine.optimizeWeaponSets(B, { metric, limit: 6 }),
    };
  }
  const res = cachedWsSplit.result;
  const plans = res?.plans || [];
  wsSplitChoices = plans;
  wsSplitPresets = res?.presets || [];
  wsSplitLastAssignments = res?.skillAssignments || res?.skills || [];
  if (previewWsSplitIdx >= plans.length) previewWsSplitIdx = -1;

  const s1Used = paidSetPoints(B.set1,N);
  const s2Used = paidSetPoints(B.set2,N);
  const cap = weaponSetLimit(B);

  const budgetBarHtml =
    `<div class="wsBudgetBar">` +
    `<div class="wsBudgetPills">` +
    `<span class="wsBadge shared"><i class="wsDot shared"></i>Shared <b>${B.ids.length}</b></span>` +
    `<span class="wsBadge set1"><i class="wsDot set1"></i>Set I <b>${s1Used}/${cap}</b></span>` +
    `<span class="wsBadge set2"><i class="wsDot set2"></i>Set II <b>${s2Used}/${cap}</b></span>` +
    `</div>` +
    `<div class="wsBudgetActs">` +
    btn("Paint Set I", "paintMode", "set1", "ghostAct" + (paintMode === "set1" ? " on" : "")) +
    btn("Paint Set II", "paintMode", "set2", "ghostAct" + (paintMode === "set2" ? " on" : "")) +
    (s1Used || s2Used ? btn("Clear sets", "clearWeaponSets", "", "ghostAct") : "") +
    `</div></div>`;

  const skillsList = res?.skillAssignments || res?.skills || [];
  const skillAssignHtml = skillsList.length
    ? `<div class="wsSkillSection">` +
      `<div class="wsSectionHead"><small>PER-SKILL WEAPON SET ASSIGNMENT</small><span>Assign skills to Set I (ice-blue) vs Set II (ember-red)</span></div>` +
      `<div class="wsSkillGrid">` +
      skillsList
        .map((sk) => {
          const roleLbl = sk.isBuffLike
            ? sk.kind === "warcry"
              ? "Warcry"
              : sk.kind === "curse"
                ? "Curse"
                : sk.kind === "mark"
                  ? "Mark"
                  : sk.kind === "herald"
                    ? "Herald"
                    : "Buff"
            : sk.rotWeight > 0
              ? `Rot ${sk.rotWeight}%`
              : "Damage";
          const curWs =
            typeof getSkillWeaponSet === "function"
              ? getSkillWeaponSet(B, sk.skillIdx)
              : sk.weaponSet || "both";
          return (
            `<div class="wsSkillRow" data-ws-skill="${sk.skillIdx}">` +
            `<div class="wsSkillInfo"><b>${esc(sk.name)}</b><em>${esc(roleLbl)}</em></div>` +
            `<div class="skWsSeg" role="group" aria-label="${esc(sk.name)} Weapon Set">` +
            `<button class="${curWs === "both" ? "on" : ""}" data-a="setSkillWs" data-v="${sk.skillIdx},both" type="button">Both</button>` +
            `<button class="ws1${curWs === "set1" ? " on" : ""}" data-a="setSkillWs" data-v="${sk.skillIdx},set1" type="button">Set I</button>` +
            `<button class="ws2${curWs === "set2" ? " on" : ""}" data-a="setSkillWs" data-v="${sk.skillIdx},set2" type="button">Set II</button>` +
            `</div></div>`
          );
        })
        .join("") +
      `</div></div>`
    : "";

  const presetsHtml = wsSplitPresets.length
    ? `<div class="wsPresetRow">` +
      wsSplitPresets
        .map(
          (p) =>
            `<button class="wsPresetBtn" data-a="applyWsPreset" data-v="${esc(p.id)}" type="button" title="${esc(p.summary)}">` +
            `<b>${esc(p.label)}</b><small>${esc(p.summary)}</small></button>`,
        )
        .join("") +
      `</div>`
    : "";

  if (res?.needsContext) {
    out.innerHTML =
      budgetBarHtml +
      `<section class="wsContextCard">` +
      `<small>CONTEXT NEEDED · WHOLE-BUILD ${cap}-PT SPLIT</small>` +
      `<p class="wsQuestion">${esc(res.question)}</p>` +
      presetsHtml +
      `</section>` +
      skillAssignHtml;
    return;
  }

  const fmtPct = (v) => {
    const n = Number(v || 0);
    if (Math.abs(n) < 0.05) return "0%";
    return (n > 0 ? "+" : "−") + Math.abs(n).toFixed(1) + "%";
  };
  const tone = (v) => (v > 0.04 ? "pos" : v < -0.04 ? "neg" : "muted");

  const summaryHtml =
    `<div class="engSummaryStrip">` +
    `<span>Dual-set split plans · <b>±0 net pts</b> (up to ${cap} Weapon Set pts)</span>` +
    `<span class="engMetaMs">${Math.round(res?.computedMs || 0)}ms</span>` +
    `</div>`;

  const plansHtml = plans.length
    ? `<div class="engList">` +
      plans
        .map((p, idx) => {
          const isPrev = previewWsSplitIdx === idx;
          const formatBranchChip = (ids, names) => {
            const idList = Array.isArray(ids) ? ids : [];
            const notables = idList
              .filter((id) => N?.[id]?.k === "big" || N?.[id]?.k === "key")
              .map((id) => N[id].name)
              .filter(Boolean);
            const fallback = (names || []).filter((nm) => nm && nm !== "Attribute");
            const lead = notables.length ? notables : fallback.length ? fallback : names || [];
            if (!lead.length) return "";
            const uniq = [...new Set(lead)].slice(0, 2).join(", ");
            const extra = Math.max(0, idList.length - Math.min(2, [...new Set(lead)].length));
            return extra > 0 ? `${uniq} (+${extra} travel)` : uniq;
          };
          const s1PreviewNames = formatBranchChip(p.preview?.set1Ids, p.set1Names);
          const s2PreviewNames = formatBranchChip(p.preview?.set2Ids, p.set2Names);
          const anchorId =
            p.preview?.set2Ids?.[p.preview.set2Ids.length - 1] ??
            p.preview?.set1Ids?.[p.preview.set1Ids.length - 1] ??
            null;
          return (
            `<article class="engRow wsPlanRow${isPrev ? " previewing" : ""}" data-ws-plan="${idx}">` +
            `<div class="engRowTop">` +
            `<div class="engRowTitle">` +
            `<b>${esc(p.title)}</b>` +
            `<span class="engPts">· ${p.pointsSwapped}/${cap} set pts · ±0 net</span>` +
            `</div></div>` +
            `<div class="wsChipLine">` +
            (s1PreviewNames
              ? `<span class="engChip ws1">Set I: ${esc(s1PreviewNames)}</span>`
              : "") +
            (s2PreviewNames
              ? `<span class="engChip ws2">Set II: ${esc(s2PreviewNames)}</span>`
              : "") +
            `</div>` +
            `<div class="engDeltaLine">` +
            `<span class="engDelta ${tone(p.rotationDpsPct)}"><b>${fmtPct(p.rotationDpsPct)} Rotation DPS</b></span>` +
            `<span class="giDot" aria-hidden="true">·</span>` +
            `<span class="engDelta ${tone(p.set1DpsPct)}"><b>${fmtPct(p.set1DpsPct)} Set I</b></span>` +
            `<span class="giDot" aria-hidden="true">·</span>` +
            `<span class="engDelta ${tone(p.set2DpsPct)}"><b>${fmtPct(p.set2DpsPct)} Set II</b></span>` +
            (Math.abs(p.ehpPct) >= 0.05 || Math.abs(p.ehpSet2Pct) >= 0.05
              ? `<span class="giDot" aria-hidden="true">·</span><span class="engDelta ${tone(Math.max(p.ehpPct, p.ehpSet2Pct))}"><b>${fmtPct(Math.abs(p.ehpSet2Pct) > Math.abs(p.ehpPct) ? p.ehpSet2Pct : p.ehpPct)} EHP</b></span>`
              : "") +
            `</div>` +
            `<p class="engWhy">${esc(p.why || "")}</p>` +
            `<div class="engActs">` +
            btn(
              isPrev ? "Hide preview" : "Preview",
              "previewWsSplit",
              idx,
              "ghostAct" + (isPrev ? " on" : ""),
            ) +
            btn("Apply split", "applyWsSplit", idx, "ghostAct accent") +
            (anchorId != null ? btn("Locate", "node", anchorId, "ghostAct") : "") +
            `</div></article>`
          );
        })
        .join("") +
      `</div>`
    : `<p class="mutedSmall">${esc(res?.note || "No positive net-zero Weapon Set split found for the current skill assignment. Try another preset or paint Set I / Set II nodes directly on the tree.")}</p>`;

  out.innerHTML =
    budgetBarHtml +
    skillAssignHtml +
    (wsSplitPresets.length
      ? `<details class="wsPresetDetails"><summary>Switch quick-pick role preset</summary>${presetsHtml}</details>`
      : "") +
    summaryHtml +
    plansHtml;
}

function renderTopNodesTab(out) {
  if (typeof AtlasEngine === "undefined" || !AtlasEngine.rankPassiveNodes) {
    out.innerHTML = `<p class="mutedSmall">Ranked Node Finder engine is unavailable.</p>`;
    return;
  }
  const sortOpts = [
    ["dps_per_pt", "DPS / point", "Highest DPS gain per passive point spent"],
    ["dps", "Total DPS", "Highest total DPS gain"],
    ["ehp_per_pt", "EHP / point", "Highest EHP gain per passive point spent"],
    ["ehp", "Total EHP", "Highest total EHP gain"],
    ["max_hit", "Max Hit", "Highest minimum Max Hit increase"],
    ["both", "Both", "Combined DPS + EHP ranking"],
  ];
  const distOpts = [
    [0, "Any"],
    [3, "≤ 3 pts"],
    [6, "≤ 6 pts"],
    [12, "≤ 12 pts"],
  ];

  const renderRows = () => {
    const res = AtlasEngine.rankPassiveNodes(B, {
      sortBy: optTopState.sortBy,
      maxPoints: optTopState.maxPoints || null,
      query: optTopState.query,
      recommendationsOnly: true,
      includeSmall: !!optTopState.includeSmall,
      nodeOnly: !!optTopState.nodeOnly,
      set: typeof statsUI !== "undefined" ? statsUI.set : "I",
      includeConditional:
        typeof statsUI !== "undefined" ? !!statsUI.includeConditional : false,
      gemLevel: typeof statsUI !== "undefined" ? statsUI.gemLevel : null,
      splitOverrides: typeof statsUI !== "undefined" ? statsUI.splitOverrides : null,
      limit: 25,
    });
    const isDpsSort =
      optTopState.sortBy === "dps_per_pt" ||
      optTopState.sortBy === "dps" ||
      optTopState.sortBy === "both";
    const metaEl = out.querySelector("#optTopMeta");
    if (metaEl) {
      metaEl.textContent = `${res.totalMatched} matched · ${Math.max(1, Math.round(res.computedMs || 0))}ms`;
    }
    const listEl = out.querySelector("#optTopList");
    if (!listEl) return;
    if (!res.nodes.length) {
      listEl.innerHTML = `<div class="rfEmpty">${
        optTopState.query
          ? `No unallocated passives match “${esc(optTopState.query)}” within the active filters.`
          : "No positive unallocated passives within this distance filter."
      }</div>`;
      return;
    }
    listEl.innerHTML = res.nodes
      .map((row) => {
        const badge =
          typeof formatRankMetricBadge === "function"
            ? formatRankMetricBadge(row, optTopState.sortBy, !!optTopState.nodeOnly)
            : { primary: `+${Number((row.score || 0).toFixed(1))}`, secondary: "" };
        const distText =
          row.cost == null ? "Anoint" : `${row.cost} pt${row.cost === 1 ? "" : "s"}`;
        const kindCls =
          row.kind === "key" ? "isKey" : row.kind === "big" ? "isBig" : "isSmall";
        const tierCls = row.tier === "S" ? "tierS" : row.tier === "A" ? "tierA" : "";
        const honestNote =
          isDpsSort && row.pathOnlyDps?.note
            ? row.pathOnlyDps.note
            : isDpsSort && row.pathDominatedNote
              ? row.pathDominatedNote
              : "";
        return (
          `<button type="button" class="rfRow ${kindCls}" data-a="optTopLocate" data-v="${row.id}" data-rank-hover="${row.id}" data-rank-path="${esc((row.pathIds || []).join(","))}" title="Click to locate ${esc(row.name)} on tree · Hover to preview path">` +
          `<span class="rfRank ${tierCls}">#${row.rank}</span>` +
          `<span class="rfMain">` +
          `<span class="rfTopLine">` +
          `<b class="rfName">${esc(row.name)}</b>` +
          `<span class="rfDist${row.cost == null ? " anoint" : ""}">${esc(distText)}</span>` +
          `</span>` +
          (row.statSummary ? `<span class="rfStat">${esc(row.statSummary)}</span>` : "") +
          (honestNote ? `<span class="rfPathNote">${esc(honestNote)}</span>` : "") +
          `</span>` +
          `<span class="rfMetrics">` +
          `<b class="rfPrimary${row.score > 0 ? " pos" : row.score < 0 ? " neg" : ""}">${esc(badge.primary)}</b>` +
          (badge.secondary ? `<span class="rfSecondary">${esc(badge.secondary)}</span>` : "") +
          `</span>` +
          `</button>`
        );
      })
      .join("");
  };

  out.innerHTML =
    `<div class="optTopControls">` +
    `<div class="optTopRow">` +
    `<div class="rfSegGroup rfScoreGroup" role="group" aria-label="Pathing top nodes scoring mode">` +
    `<button type="button" class="rfChip${!optTopState.nodeOnly ? " on" : ""}" data-a="optTopScale" data-v="perPoint" title="Gain per point for routes whose final passive improves the selected metric">Per point</button>` +
    `<button type="button" class="rfChip${optTopState.nodeOnly ? " on" : ""}" data-a="optTopScale" data-v="nodeOnly" title="Strength of the notable itself, ignoring travel distance — great for Amulet Anoints">Node only</button>` +
    `</div>` +
    `<input id="optTopQuery" class="optTopSearch" type="text" placeholder="Filter by keyword (e.g. crit, life)…" aria-label="Filter ranked passive nodes" value="${esc(optTopState.query || "")}" autocomplete="off" />` +
    `</div>` +
    `<div class="optTopRow">` +
    `<div class="rfSegGroup" role="group" aria-label="Sort top passive nodes">` +
    sortOpts
      .map(
        ([k, lbl, tip]) =>
          `<button type="button" class="rfChip${optTopState.sortBy === k ? " on" : ""}" data-a="optTopSort" data-v="${k}" title="${esc(tip)}">${esc(lbl)}</button>`,
      )
      .join("") +
    `</div>` +
    `</div>` +
    `<div class="optTopRow">` +
    `<div class="rfSegGroup" role="group" aria-label="Max travel points">` +
    distOpts
      .map(
        ([d, lbl]) =>
          `<button type="button" class="rfChip${Number(optTopState.maxPoints || 0) === d ? " on" : ""}" data-a="optTopDist" data-v="${d}">${esc(lbl)}</button>`,
      )
      .join("") +
    `</div>` +
    `<div class="rfSegGroup" role="group" aria-label="Node scope">` +
    `<button type="button" class="rfChip${!optTopState.includeSmall ? " on" : ""}" data-a="optTopScope" data-v="notables">Notables + Keystones</button>` +
    `<button type="button" class="rfChip${optTopState.includeSmall ? " on" : ""}" data-a="optTopScope" data-v="all">All nodes</button>` +
    `</div>` +
    `</div>` +
    `</div>` +
    `<div class="engSummaryStrip"><span>Ranked unallocated passives · click any node to focus &amp; allocate</span><span id="optTopMeta" class="engMetaMs"></span></div>` +
    `<div id="optTopList" class="optTopList" role="list"></div>`;

  const qInput = out.querySelector("#optTopQuery");
  if (qInput) {
    qInput.oninput = () => {
      optTopState.query = qInput.value;
      renderRows();
    };
  }
  renderRows();
}
