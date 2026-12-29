const Insights = (() => {
  const A = AtlasAnalysis,
    tabNames = [
      "Playability",
      "Build-arounds",
      "Review",
      "Compare",
    ];
  let tab = 0,
    paths = [],
    set = "I",
    baQuery = "",
    baEdgeType = "",
    baMode = "direct",
    playCache = null;
  const card = (k, h, body) =>
    "<article><small>" +
    esc(k) +
    "</small><h3>" +
    esc(h) +
    "</h3>" +
    body +
    "</article>";
  const list = (xs) =>
    xs.length
      ? "<ul>" +
        xs
          .map(
            (x) =>
              "<li>" +
              (typeof AtlasTags !== "undefined" && AtlasTags.isReady && AtlasTags.isReady()
                ? AtlasTags.renderAnnotatedStatLine(x)
                : esc(x)) +
              "</li>",
          )
          .join("") +
        "</ul>"
      : "<p>None found.</p>";
  const format = (o) =>
    Object.entries(o).map(
      ([k, v]) => v + (/Life$|Mana$|Spirit$/.test(k) ? "" : "%") + " " + k,
    );
  function view() {
    if (typeof setActiveRenderPanel === "function") setActiveRenderPanel("Insights");
    content(
      "Build audit",
      esc(B.name) +
        " · " +
        esc(B.cls) +
        " · " +
        esc(B.asc || "Unascended") +
        " · Atlas " +
        A.patch,
      '<section class="lab insight"><div class="panelBar"><div class="barGroup" role="tablist">' +
        tabNames
          .map((n, i) =>
            btn(n, "insightTab", i, "tabBtn" + (tab === i ? " on" : "")),
          )
          .join("") +
        '</div></div><div id="insightBody"></div></section>',
    );
    const views = [playabilityView, buildAroundsView, review, bench];
    const safeTab = tab >= 0 && tab < views.length ? tab : 0;
    tab = safeTab;
    views[safeTab]($("#insightBody"));
  }
  function inferBuildConcepts(build) {
    const picked = [];
    const push = (id, lbl) => {
      if (!picked.some((x) => x[0] === id)) picked.push([id, lbl]);
    };
    let agg = null;
    try {
      if (typeof BuildEval !== "undefined" && BuildEval.evaluateRotation) {
        const rot = BuildEval.evaluateRotation(build, { source: "combined", usePlaystyle: true });
        agg = rot?.primary?.agg || null;
        const shares = rot?.primary?.effectiveShares || {};
        const dmgOrder = [
          ["cold", "Cold"],
          ["fire", "Fire"],
          ["lightning", "Lightning"],
          ["chaos", "Chaos"],
          ["physical", "Physical"],
        ].sort((a, b) => (shares[b[0]] || 0) - (shares[a[0]] || 0));
        for (const [k, lbl] of dmgOrder) {
          if ((shares[k] || 0) >= 15) push(k, lbl);
        }
        const def = rot?.defences || {};
        if ((def.blockPct || 0) >= 15) push("block", "Block");
        if ((def.totalEs || 0) >= 400) push("energy_shield", "ES");
        if ((def.totalArmour || 0) >= 1500) push("armour", "Armour");
        if ((def.totalEvasion || 0) >= 1500) push("evasion", "Evasion");
      }
    } catch {}
    // Derive from build's actual skills & linked supports
    const skillText = (build?.skills || []).flat().join(" ").toLowerCase();
    if (/freeze|lunar|ice|frost|cold/.test(skillText)) push("freeze", "Freeze");
    if (/culmination|combo|tempest|shred/.test(skillText)) push("combo", "Combo");
    if (/ignite|flame|ash|fire/.test(skillText)) push("ignite", "Ignite");
    if (/shock|thunder|lightning|arc/.test(skillText)) push("shock", "Shock");
    if (/bleed/.test(skillText)) push("bleed", "Bleed");
    if (/impale/.test(skillText)) push("impale", "Impale");
    if (/poison|wither/.test(skillText)) push("poison", "Poison");
    if (/armour break|brittle armour|splinter/.test(skillText)) push("armour_break", "Armour Break");
    if (/\brage\b|maul|ferocious roar/.test(skillText)) push("rage", "Rage");
    // Derive from allocated tree mechanics (SupportAdvisor.extractTreeMechanics)
    try {
      if (agg && typeof SupportAdvisor !== "undefined" && SupportAdvisor.extractTreeMechanics) {
        const tm = SupportAdvisor.extractTreeMechanics(build, agg);
        const mapLabel = {
          freeze: "Freeze",
          ignite: "Ignite",
          shock: "Shock",
          bleed: "Bleed",
          poison: "Poison",
          crit: "Crit",
          rage: "Rage",
          combo: "Combo",
          armourBreak: "Armour Break",
          impale: "Impale",
          warcry: "Warcry",
          minion: "Minion",
          mana: "Mana",
        };
        const sortedTree = Object.entries(tm)
          .filter(([k, v]) => Object.hasOwn(mapLabel, k) && (v?.strength || 0) >= 15)
          .sort((a, b) => (b[1].strength || 0) - (a[1].strength || 0));
        for (const [k] of sortedTree) {
          push(k === "armourBreak" ? "armour_break" : k, mapLabel[k]);
        }
      }
    } catch {}
    // Strict cap of 5 relevant chips — never dump unrelated fallback mechanics
    return picked.slice(0, 5);
  }

  function playabilityView(el) {
    if (typeof AtlasEngine === "undefined" || !AtlasEngine.evaluatePlayability) {
      el.innerHTML = `<p class="mutedSmall">Playability engine unavailable.</p>`;
      return;
    }
    if (AtlasEngine.hasExtraData && !AtlasEngine.hasExtraData(["gemCurves"])) {
      el.innerHTML = `<p class="lazyLoadingNote">Loading datamined libraries…</p>`;
      AtlasEngine.ensureExtraData(["gemCurves"])
        .then(() => {
          const visible =
            typeof isPanelVisible === "function"
              ? isPanelVisible("Insights")
              : drawer === "Insights" || page === "Insights";
          if (tab === 0 && visible) {
            const body = $("#insightBody");
            if (body) playabilityView(body);
          }
        })
        .catch((err) => {
          const body = $("#insightBody");
          if (body) {
            body.innerHTML = `<p class="mutedSmall">Could not load gem curves (${esc(err?.message || "error")}).</p>`;
          }
        });
      return;
    }

    const cacheKey = JSON.stringify([B.cls, B.asc, B.level || 0, B.ids, B.set1 || [], B.set2 || [], B.skills, B.skillMeta || null, B.skillDetails || null, B.gear, B.playstyle || null]);
    let res;
    if (playCache?.key === cacheKey) {
      res = playCache.result;
    } else {
      res = AtlasEngine.evaluatePlayability(B);
      playCache = { key: cacheKey, result: res };
    }

    const m = res.mana || {};
    const sp = res.spirit || {};
    const req = res.requirements || {};
    const feel = res.feel || {};
    const surv = res.survivability || {};
    const missingLinks = Array.isArray(res.missingLinks) ? res.missingLinks : [];
    const issues = (res.issues || []).filter((i) => i.pillar !== "synergy");

    const gradeTone =
      res.verdict === "bricked" || res.score < 52
        ? "neg"
        : res.score >= 75
          ? "pos"
          : "warn";
    const verdictLabel =
      res.verdict === "bricked"
        ? "Bricked"
        : res.verdict === "playable"
          ? "Playable"
          : "Needs fixes";

    const manaLabel =
      m.verdict === "smooth" ? "Smooth" : m.verdict === "tight" ? "Tight" : "OOM risk";
    const manaTone =
      m.verdict === "smooth" ? "pos" : m.verdict === "tight" ? "warn" : "neg";
    const totalRecov = +((m.regenPerSec || 0) + (m.leechPerSec || 0)).toFixed(1);

    const spBySet = sp.spiritBySet || res.spiritBySet || null;
    const isSplitSpirit = Boolean(spBySet && spBySet.isSplit);
    const spiritTone = sp.overBudget ? "neg" : sp.freeSpirit >= 30 ? "pos" : "warn";
    const spiritSub = isSplitSpirit
      ? sp.overBudget
        ? `Over budget (${spBySet.I.overBudget ? "Set I" : ""}${spBySet.I.overBudget && spBySet.II.overBudget ? " & " : ""}${spBySet.II.overBudget ? "Set II" : ""})`
        : `Set I ${spBySet.I.freeSpirit} free · Set II ${spBySet.II.freeSpirit} free`
      : sp.overBudget
        ? `${Math.abs(sp.freeSpirit)} over budget`
        : `${sp.freeSpirit} free`;
    const spiritHeroValHtml = isSplitSpirit
      ? `<b class="${spiritTone} playSplitSpirit">Set I: ${spBySet.I.reservedSpirit}/${spBySet.I.totalSpirit} · Set II: ${spBySet.II.reservedSpirit}/${spBySet.II.totalSpirit}</b>`
      : `<b class="${spiritTone}">${sp.reservedSpirit || 0} / ${sp.totalSpirit || 100}</b>`;

    const reqDefParts = [];
    if (req.deficits?.str) reqDefParts.push(`−${req.deficits.str} Str`);
    if (req.deficits?.dex) reqDefParts.push(`−${req.deficits.dex} Dex`);
    if (req.deficits?.int) reqDefParts.push(`−${req.deficits.int} Int`);
    if (req.deficits?.level) reqDefParts.push(`−${req.deficits.level} Lvl`);
    const reqLabel = req.met ? "OK" : reqDefParts.join(" · ");
    const reqTone = req.met ? "pos" : "neg";

    const feelTone =
      feel.verdict === "smooth" ? "pos" : feel.verdict === "moderate" ? "warn" : "neg";
    const msStr = `${(feel.moveSpeedPct || 0) >= 0 ? "+" : ""}${feel.moveSpeedPct || 0}% MS`;

    // Hero + 4-pillar hairline strip
    const heroHtml =
      `<div class="playHero">` +
      `<div class="playScoreHead">` +
      `<div class="playScoreMain">` +
      `<span class="playScoreNum ${gradeTone}">${res.score}<em> / 100</em></span>` +
      `<span class="playGrade ${gradeTone}">Grade ${esc(res.grade)}</span>` +
      `<span class="engChip playVerdict ${gradeTone}">${esc(verdictLabel)}</span>` +
      `</div>` +
      `<span class="engMetaMs">${esc(res.meta?.primarySkill || "Primary")} · Lvl ${res.meta?.level || 65}</span>` +
      `</div>` +
      `<div class="playPillars">` +
      `<div class="playCell"><small>MANA</small><b class="${manaTone}">${esc(manaLabel)}</b><span class="ehpSub">${m.costPerSec || 0}/s vs ${totalRecov}/s</span></div>` +
      `<div class="playCell"><small>SPIRIT</small>${spiritHeroValHtml}<span class="ehpSub">${esc(spiritSub)}</span></div>` +
      `<div class="playCell"><small>REQS</small><b class="${reqTone}">${esc(reqLabel)}</b><span class="ehpSub">${req.stats?.str || 0} Str · ${req.stats?.dex || 0} Dex · ${req.stats?.int || 0} Int</span></div>` +
      `<div class="playCell"><small>FEEL</small><b class="${feelTone}">${esc(msStr)} · ${feel.actionTimeSec || 0}s</b><span class="ehpSub">${feel.activeButtonCount || 0} active btn${feel.activeButtonCount === 1 ? "" : "s"} · ${esc(feel.verdict || "smooth")}</span></div>` +
      `</div>` +
      `</div>`;

    // Spirit Breakdown section
    const totalSp = Math.max(1, sp.totalSpirit || 100);
    const fillPct = Math.min(100, Math.round(((sp.reservedSpirit || 0) / totalSp) * 100));
    const displayBreakdown = isSplitSpirit
      ? (() => {
          const merged = [];
          const seen = new Map();
          for (const row of spBySet.I.breakdown || []) {
            const k = `${row.skill}|${row.weaponSet || "both"}`;
            seen.set(k, row);
            merged.push(row);
          }
          for (const row of spBySet.II.breakdown || []) {
            const k = `${row.skill}|${row.weaponSet || "both"}`;
            if (!seen.has(k)) merged.push(row);
          }
          return merged;
        })()
      : sp.breakdown || [];
    const spiritRows = displayBreakdown.length
      ? displayBreakdown
          .map((row) => {
            const supPart = row.supportSpirit
              ? ` <span class="playMuted">(base ${row.baseSpirit} + ${row.supportSpirit} supports)</span>`
              : "";
            const wsTag = isSplitSpirit
              ? `<span class="playSetChip">${row.weaponSet === "set1" ? "Set I" : row.weaponSet === "set2" ? "Set II" : "Both"}</span>`
              : "";
            return (
              `<div class="playKvRow">` +
              `<span>${esc(row.skill)}${supPart}${wsTag}</span>` +
              `<b>${row.total} Spirit</b>` +
              `</div>`
            );
          })
          .join("")
      : `<p class="mutedSmall">No Spirit-reserving persistent skills active.</p>`;
    const freeSpiritCallout =
      !sp.overBudget && sp.freeSpirit >= 30
        ? `<div class="playFreeNote">✦ ${sp.freeSpirit} unused free Spirit — room for another Herald, aura, or persistent support.</div>`
        : sp.overBudget
          ? `<div class="optUnmodeledWarn">⚠ Over Spirit budget by ${Math.abs(sp.freeSpirit)} — disable a persistent buff or add Spirit on Amulet / Body / Sceptre.</div>`
          : "";
    const spiritHeadSummary = isSplitSpirit
      ? `<b>Set I: ${spBySet.I.reservedSpirit}/${spBySet.I.totalSpirit} · Set II: ${spBySet.II.reservedSpirit}/${spBySet.II.totalSpirit}</b>`
      : `<b>${sp.reservedSpirit || 0}</b> / ${sp.totalSpirit || 100} reserved (${esc(spiritSub)})`;
    const spiritSec =
      `<section class="playSec">` +
      `<div class="playSecHead"><small>SPIRIT BREAKDOWN</small><span>${spiritHeadSummary}</span></div>` +
      `<div class="spiritBarTrack" role="progressbar" aria-valuenow="${sp.reservedSpirit || 0}" aria-valuemin="0" aria-valuemax="${sp.totalSpirit || 100}">` +
      `<div class="spiritBarFill${sp.overBudget ? " over" : ""}" style="width:${fillPct}%"></div>` +
      `</div>` +
      `<div class="playKvList">${spiritRows}</div>` +
      freeSpiritCallout +
      `</section>`;

    // Mana Sustain section
    const oomTxt =
      m.sustainable || m.timeToOomSec === Infinity || !Number.isFinite(m.timeToOomSec)
        ? "∞ Sustained"
        : `${m.timeToOomSec}s`;
    const rCost = value => +Number(value || 0).toFixed(2);
    const manaSec =
      `<section class="playSec">` +
      `<div class="playSecHead"><small>MANA SUSTAIN · ${esc(m.skill || "PRIMARY")}</small><span>Max Mana <b>${m.maxMana || 0}</b>${m.gemLevel ? ` · Gem Lv ${m.gemLevel}` : ""}</span></div>` +
      `<div class="playPillars">` +
      `<div class="playCell"><small>COST / USE</small><b>${m.costPerUse || 0}</b><span class="ehpSub">×${m.costMultiplier || 1} support mult</span></div>` +
      `<div class="playCell"><small>COST / SEC</small><b>${rCost(m.costPerSec)}/s</b><span class="ehpSub">${m.triggerCostPerSec ? rCost(m.triggerCostPerSec) + " from triggers" : (feel.hitsPerSec || 0) + " uses/s"}</span></div>` +
      `<div class="playCell"><small>RECOVERY / SEC</small><b class="pos">${totalRecov}/s</b><span class="ehpSub">${m.regenPerSec || 0} regen${m.leechPerSec ? ` + ${m.leechPerSec} leech` : ""}</span></div>` +
      `<div class="playCell"><small>TIME TO OOM</small><b class="${manaTone}">${esc(oomTxt)}</b><span class="ehpSub">${m.netManaPerSec >= 0 ? "+" : ""}${m.netManaPerSec || 0}/s net</span></div>` +
      `</div>` +
      (m.mappingNote ? `<div class="playFreeNote">${esc(m.mappingNote)}</div>` : "") +
      `</section>`;

    // Actionable Fixes section
    const issuesHtml = issues.length
      ? `<div class="engList">` +
        issues
          .map((iss) => {
            const sevCls =
              iss.severity === "critical" ? "neg" : iss.severity === "warning" ? "warn" : "muted";
            const sevLbl =
              iss.severity === "critical"
                ? "Critical"
                : iss.severity === "warning"
                  ? "Warning"
                  : "Note";
            return (
              `<article class="engRow playIssueRow">` +
              `<div class="engRowTop">` +
              `<div class="engRowTitle">` +
              `<span class="engChip playSev ${sevCls}">${sevLbl}</span>` +
              `<span class="engChip">${esc(iss.pillar)}</span>` +
              `<b>${esc(iss.message)}</b>` +
              `</div>` +
              `</div>` +
              (iss.fix ? `<div class="playFixLine">Fix: ${esc(iss.fix)}</div>` : "") +
              `</article>`
            );
          })
          .join("") +
        `</div>`
      : res.triggerIssues?.length ? "" : `<p class="playFreeNote">✦ No playability blockers detected across Mana, Spirit, Requirements, Survivability, or Feel.</p>`;

    const survNote =
      surv.uncappedEleResists?.length
        ? `<div class="playSecMeta">Uncapped resists: ${surv.uncappedEleResists.map((r) => `${r.type[0].toUpperCase() + r.type.slice(1)} ${r.current}%`).join(" · ")}</div>`
        : "";

    const fixesSec =
      `<section class="playSec">` +
      `<div class="playSecHead"><small>ACTIONABLE FIXES (${issues.length})</small>${survNote}</div>` +
      issuesHtml +
      `</section>`;

    // Missing-Link Enabler <-> Payoff section (Tag Graph)
    const missingLinksSec = missingLinks.length
      ? `<section class="playSec" id="playMissingLinksSec">` +
        `<div class="playSecHead"><small>MISSING-LINK ENABLER GAPS (${missingLinks.length})</small><span class="playSecMeta">Directional Tag Graph audit</span></div>` +
        `<div class="engList">` +
        missingLinks
          .map((ml) => {
            const covInfo =
              typeof AtlasTags !== "undefined" && AtlasTags.getTagCoverage
                ? AtlasTags.getTagCoverage(ml.mechanicId)
                : null;
            const covBadge = covInfo
              ? `<span class="ea-tag-cov" data-cov="${esc(covInfo.coverage)}" title="${esc(covInfo.description)}">${esc(covInfo.label)}</span>`
              : "";
            const quickBtns = (ml.quickFixes || [])
              .map((qf) => {
                if (qf.kind === "support") {
                  return `<button type="button" class="playEnablerBtn kind-support" data-a="applyMissingSupport" data-v="${esc(qf.name)}" title="Add ${esc(qf.name)} support gem to primary skill">+ Support: ${esc(qf.name)}</button>`;
                }
                if (qf.kind === "skill") {
                  return `<button type="button" class="playEnablerBtn kind-skill" data-a="applyMissingSkill" data-v="${esc(qf.name)}" title="Add ${esc(qf.name)} active skill to build">+ Skill: ${esc(qf.name)}</button>`;
                }
                return `<button type="button" class="playEnablerBtn kind-unique" data-a="openMissingUnique" data-v="${esc(qf.name)}" title="Inspect ${esc(qf.name)} in Library">Unique: ${esc(qf.name)}</button>`;
              })
              .join("");
            const tagPill = `<span class="ea-kw playEnablerTagLink" data-tag="${esc(ml.mechanicId)}" title="Inspect ${esc(ml.label)} definition &amp; engine coverage">${esc(ml.label)}</span>`;
            return (
              `<article class="engRow playIssueRow playMissingRow" data-missing-mechanic="${esc(ml.mechanicId)}">` +
              `<div class="engRowTop">` +
              `<div class="engRowTitle">` +
              `<span class="engChip playSev warn">Missing Enabler</span>` +
              tagPill +
              covBadge +
              `<b>${esc(ml.message)}</b>` +
              `</div>` +
              `</div>` +
              `<div class="playFixLine">${esc(ml.fix)}</div>` +
              (quickBtns
                ? `<div class="playMissingActions"><span class="playMissingLbl">1-click enablers:</span>${quickBtns}</div>`
                : "") +
              `</article>`
            );
          })
          .join("") +
        `</div>` +
        `</section>`
      : "";

    el.innerHTML =
      heroHtml +
      (res.triggerIssues?.length ? '<section class="loopReceipt loopAudit"><small>TRIGGER &amp; RESOURCE LOOPS</small>' +
        res.triggerIssues.map(issue => '<div class="loopRow"><div class="loopFoot"><b>' + esc(issue.name) +
          '</b><span class="warn">' + esc(issue.message) + '</span></div><p>' + esc(issue.fix) + '</p></div>').join("") +
        '</section>' : "") +
      missingLinksSec +
      spiritSec +
      manaSec +
      (issues.length || !res.triggerIssues?.length ? fixesSec : "") +
      `<section class="playSec"><div id="auditSessionRecap"></div></section>`;
    const recapEl = el.querySelector("#auditSessionRecap");
    if (recapEl) loadSessionRecap(recapEl);
  }

  const BA_EDGE_TYPES = [
    ["", "All"],
    ["stat_bridge", "Stat bridges"],
    ["conversion", "Conversions"],
    ["gain_extra", "Gain as extra"],
    ["ailment_bridge", "Ailment bridges"],
    ["trigger_meta", "Triggers"],
    ["consume_payoff", "Consumers"],
    ["rule_override", "Rule overrides"],
  ];

  const BA_EDGE_LABELS = Object.fromEntries(BA_EDGE_TYPES);

  function buildAroundsView(el) {
    if (typeof AtlasEngine === "undefined" || !AtlasEngine.searchLibrary) {
      el.innerHTML = `<p class="mutedSmall">Build-around graph unavailable.</p>`;
      return;
    }
    const starters = inferBuildConcepts(B);
    const defaultChainConcept = starters[0]?.[0] || "cold";

    const controlsHtml =
      `<div class="baControls">` +
      `<div class="baTopRow">` +
      `<input type="search" id="baSearch" class="baSearchInput" value="${esc(baQuery)}" placeholder="Search uniques, keystones, concepts (e.g. cold, block, mana, ignite)…" aria-label="Search build-around interactions" autocomplete="off">` +
      `<div class="rareToggleGroup" role="group" aria-label="Search mode">` +
      btn("Direct", "baMode", "direct", "tabBtn" + (baMode === "direct" ? " on" : "")) +
      btn("2-Hop Chains", "baMode", "chains", "tabBtn" + (baMode === "chains" ? " on" : "")) +
      `</div>` +
      `</div>` +
      (starters.length
        ? `<div class="baStarterRow">` +
          `<span class="baLbl">Build concepts:</span>` +
          starters
            .map(
              ([id, lbl]) =>
                `<button class="catChip${baQuery.trim().toLowerCase() === id || baQuery.trim().toLowerCase() === lbl.toLowerCase() ? " on" : ""}" data-a="baConcept" data-v="${esc(id)}" type="button">${esc(lbl)}</button>`,
            )
            .join("") +
          `</div>`
        : "") +
      `<div class="totFilterCats baEdgeChips" role="tablist" aria-label="Interaction edge type">` +
      BA_EDGE_TYPES.map(
        ([k, lbl]) =>
          `<button class="catChip${baEdgeType === k ? " on" : ""}" data-a="baEdge" data-v="${esc(k)}" type="button">${esc(lbl)}</button>`,
      ).join("") +
      `</div>` +
      `</div>` +
      `<div id="baResults"></div>`;

    el.innerHTML = controlsHtml;

    const resultsEl = $("#baResults");
    const searchEl = $("#baSearch");

    const renderResults = () => {
      if (!resultsEl) return;
      if (AtlasEngine.hasExtraData && !AtlasEngine.hasExtraData(["interactions"])) {
        resultsEl.innerHTML = `<p class="lazyLoadingNote">Loading datamined libraries…</p>`;
        AtlasEngine.ensureExtraData(["interactions"])
          .then(() => {
            const visible =
              typeof isPanelVisible === "function"
                ? isPanelVisible("Insights")
                : drawer === "Insights" || page === "Insights";
            if (tab === 1 && visible) {
              renderResults();
            }
          })
          .catch((err) => {
            if (resultsEl) {
              resultsEl.innerHTML = `<p class="mutedSmall">Could not load interaction graph (${esc(err?.message || "error")}).</p>`;
            }
          });
        return;
      }

      const fmtConcept = (c) => String(c || "").replace(/_/g, " ");
      const kindBadge = (k) => {
        const map = {
          unique: "Unique",
          keystone: "Keystone",
          ascendancy: "Ascendancy",
          notable: "Notable",
          support: "Support",
          rune: "Rune",
          gem: "Gem",
        };
        return `<span class="engChip baKind baKind-${esc(k)}">${esc(map[k] || k)}</span>`;
      };

      const srcNameHtml = (kind, name) => {
        if (kind === "support" || kind === "gem") {
          const gk = kind === "support" ? "support" : "active";
          return `<b class="gemTipLink" data-gem-tip="${esc(name)}" data-gem-kind="${gk}">${esc(name)}</b>`;
        }
        return `<b>${esc(name)}</b>`;
      };

      if (baMode === "chains") {
        const concept = baQuery.trim() || defaultChainConcept;
        const res = AtlasEngine.searchLibrary({
          kind: "interactions",
          chains: true,
          from: concept,
          ...(baEdgeType ? { edgeType: baEdgeType } : {}),
          limit: 10,
        });
        const chains = res?.chains || [];
        const summary =
          `<div class="engSummaryStrip">` +
          `<span>2-Hop Chains from <b>${esc(fmtConcept(res?.concept || concept))}</b> · ${res?.total || 0} valid chains found</span>` +
          `</div>`;
        if (!chains.length) {
          resultsEl.innerHTML =
            summary +
            `<p class="mutedSmall">No 2-hop chains match "${esc(concept)}"${baEdgeType ? ` with edge type ${esc(BA_EDGE_LABELS[baEdgeType] || baEdgeType)}` : ""}. Try clicking a build concept chip above (e.g. Cold, Block, Mana, Fire).</p>`;
          return;
        }
        resultsEl.innerHTML =
          summary +
          `<div class="engList">` +
          chains
            .map((ch) => {
              const pol = ch.polarity === "defensive" ? "Defensive" : "Offensive";
              const polCls = ch.polarity === "defensive" ? "def" : "off";
              const arrow =
                ch.bridge === ch.concept
                  ? `${fmtConcept(ch.concept)} → ${fmtConcept(ch.target)}`
                  : `${fmtConcept(ch.concept)} → ${fmtConcept(ch.bridge)} → ${fmtConcept(ch.target)}`;
              return (
                `<article class="engRow baChainRow">` +
                `<div class="engRowTop">` +
                `<div class="engRowTitle">` +
                `<span class="baBridge">${esc(arrow)}</span>` +
                `<span class="engChip baPol-${polCls}">${pol}</span>` +
                `</div>` +
                `</div>` +
                `<div class="baHop"><span class="baHopNum">1</span>${kindBadge(ch.hop1.sourceKind)}${srcNameHtml(ch.hop1.sourceKind, ch.hop1.sourceName)}<span class="baHopLine">${esc(ch.hop1.line)}</span></div>` +
                `<div class="baHop"><span class="baHopNum">2</span>${kindBadge(ch.hop2.sourceKind)}${srcNameHtml(ch.hop2.sourceKind, ch.hop2.sourceName)}<span class="baHopLine">${esc(ch.hop2.line)}</span></div>` +
                `</article>`
              );
            })
            .join("") +
          `</div>`;
        return;
      }

      const res = AtlasEngine.searchLibrary({
        kind: "interactions",
        query: baQuery.trim(),
        ...(baEdgeType ? { edgeType: baEdgeType } : {}),
        limit: 16,
      });
      const items = res?.items || [];
      const summary =
        `<div class="engSummaryStrip">` +
        `<span>Showing <b>${items.length}</b> of ${res?.total || 0} PoE 2 build-around interactions</span>` +
        `</div>`;
      if (!items.length) {
        resultsEl.innerHTML =
          summary +
          `<p class="mutedSmall">No interactions match that filter. Clear the search or pick another concept chip.</p>`;
        return;
      }
      resultsEl.innerHTML =
        summary +
        `<div class="engList">` +
        items
          .map((e) => {
            const fromTxt = (e.from || []).slice(0, 3).map(fmtConcept).join(", ");
            const toTxt = (e.to || []).slice(0, 3).map(fmtConcept).join(", ");
            const sub = e.ascendancy || e.slot || "";
            return (
              `<article class="engRow baRow">` +
              `<div class="engRowTop">` +
              `<div class="engRowTitle">` +
              kindBadge(e.sourceKind) +
              srcNameHtml(e.sourceKind, e.sourceName) +
              (sub ? `<span class="engPts">· ${esc(sub)}</span>` : "") +
              `<span class="engChip">${esc(BA_EDGE_LABELS[e.edgeType] || e.edgeType)}</span>` +
              `</div>` +
              `<span class="baBridge">${esc(fromTxt)} → ${esc(toTxt)}</span>` +
              `</div>` +
              `<div class="baLine">${esc(e.line)}</div>` +
              `</article>`
            );
          })
          .join("") +
        `</div>`;
    };

    if (searchEl) {
      searchEl.oninput = (e) => {
        baQuery = e.target.value;
        renderResults();
      };
    }
    renderResults();
  }

  function formatRecapTime(ts) {
    if (!ts) return "";
    try {
      const d = new Date(ts);
      if (Number.isNaN(d.getTime())) return "";
      return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    } catch {
      return "";
    }
  }

  function renderSessionRecapMarkup(summary) {
    if (!summary || !summary.ok) {
      return (
        `<section class="sessionRecapCard" aria-label="Session Recap">` +
        `<div class="srHead"><div class="srHeadLeft"><span class="srTitle">Session Recap · Client.txt</span></div></div>` +
        `<p class="srEmptyHint">Session recap activates automatically when running against the local workstation server and desktop overlay.</p>` +
        `</section>`
      );
    }
    const deaths = Number(summary.totalDeaths || 0);
    const zonesVisited = Number(summary.zonesVisited || 0);
    const levelsCount = Array.isArray(summary.levelsGained) ? summary.levelsGained.length : 0;
    const corr = summary.correlation || null;
    const weakLabel = corr?.weakestMaxHit
      ? `${typeof corr.weakestMaxHit.value === "number" ? corr.weakestMaxHit.value.toLocaleString("en-US") : corr.weakestMaxHit.value} (${corr.weakestMaxHit.type})`
      : "—";

    if (!summary.totalEvents) {
      return (
        `<section class="sessionRecapCard" aria-label="Session Recap">` +
        `<div class="srHead">` +
        `<div class="srHeadLeft"><span class="srTitle">Session Recap · Client.txt</span></div>` +
        `</div>` +
        `<p class="srEmptyHint">No session events recorded yet. Run the desktop overlay (<code>overlay/start-windows.ps1</code> or <code>overlay/start-linux.sh</code>) to silently log PoE 2 zones, level-ups, and hideout death recaps.</p>` +
        `</section>`
      );
    }

    const byZoneHtml =
      Array.isArray(summary.deathsByZone) && summary.deathsByZone.length
        ? `<div class="srZonesRow">${summary.deathsByZone
            .slice(0, 6)
            .map(
              (z) =>
                `<span class="srDeathZoneChip">${esc(z.zone)} ×${Number(z.count || 0)}</span>`,
            )
            .join("")}</div>`
        : "";

    const recentHtml =
      Array.isArray(summary.recentDeaths) && summary.recentDeaths.length
        ? `<ul class="srRecentList">${summary.recentDeaths
            .slice(0, 6)
            .map(
              (d) =>
                `<li><span><b>${esc(d.zone || "Unknown Zone")}</b>${d.character ? ` · ${esc(d.character)}` : ""} — ${esc(d.detail || "slain")}</span>` +
                `<span class="srRecentTime">${esc(formatRecapTime(d.timestamp))}</span></li>`,
            )
            .join("")}</ul>`
        : "";

    const corrHtml = corr?.hint
      ? `<div class="srCorrelation"><b>Defense correlation (${esc(corr.buildName || B.name)}):</b> ${esc(corr.hint)}</div>`
      : "";

    return (
      `<section class="sessionRecapCard" aria-label="Session Recap">` +
      `<div class="srHead">` +
      `<div class="srHeadLeft">` +
      `<span class="srTitle">Session Recap · Client.txt</span>` +
      (summary.currentZone ? `<span class="srZonePill">Last zone: ${esc(summary.currentZone)}</span>` : "") +
      `</div>` +
      btn("Clear", "clearSessionRecap", "", "mini ghostAct") +
      `</div>` +
      `<div class="srMetrics">` +
      `<div class="srMetric"><small>Deaths</small><b class="${deaths > 0 ? "danger" : "pos"}">${deaths}</b></div>` +
      `<div class="srMetric"><small>Zones Visited</small><b>${zonesVisited}</b></div>` +
      `<div class="srMetric"><small>Levels Gained</small><b class="${levelsCount > 0 ? "pos" : ""}">${levelsCount > 0 ? "+" + levelsCount : "0"}</b></div>` +
      `<div class="srMetric"><small>Weakest Max Hit</small><b>${esc(weakLabel)}</b></div>` +
      `</div>` +
      byZoneHtml +
      recentHtml +
      corrHtml +
      `</section>`
    );
  }

  async function loadSessionRecap(targetEl) {
    if (!targetEl || typeof fetch !== "function" || typeof window === "undefined" || window.location?.protocol === "file:") return;
    try {
      const res = await fetch("/api/session/summary", { cache: "no-store" });
      if (!res.ok) {
        targetEl.innerHTML = renderSessionRecapMarkup(null);
        return;
      }
      const data = await res.json();
      if (targetEl.isConnected) {
        targetEl.innerHTML = renderSessionRecapMarkup(data);
      }
    } catch {
      if (targetEl.isConnected) {
        targetEl.innerHTML = renderSessionRecapMarkup(null);
      }
    }
  }

  function review(el) {
    const a = A.assess(B, set);
    let modIrSummaryHtml = "";
    try {
      if (typeof AtlasEngine !== "undefined" && AtlasEngine.getUnmodeledMechanics) {
        const unmod = AtlasEngine.getUnmodeledMechanics(B);
        const activeAssumps = Array.isArray(B.contextAssumptions)
          ? B.contextAssumptions.filter((x) => x && x.enabled !== false).length
          : 0;
        if (unmod.count > 0 || activeAssumps > 0) {
          modIrSummaryHtml =
            `<div class="auditModIrStrip">` +
            `<span class="auditModIrText"><b>ModIR Detector:</b> ${unmod.count} unmodeled mechanic${unmod.count === 1 ? "" : "s"} detected` +
            (activeAssumps > 0 ? ` · ${activeAssumps} Context Adjustment${activeAssumps === 1 ? "" : "s"} active` : "") +
            `</span>` +
            btn("Context Adjustments &amp; Unmodeled →", "openContextAdjustments", "", "ghostAct accent") +
            `</div>`;
        }
      }
    } catch {}
    el.innerHTML =
      '<div class="barInline">' +
      btn("Set I", "insightSet", "I", "ghostAct" + (set === "I" ? " accent" : "")) +
      btn("Set II", "insightSet", "II", "ghostAct" + (set === "II" ? " accent" : "")) +
      '<span class="barSep" aria-hidden="true"></span>' +
      btn("Share context ↗", "context", "", "ghostAct") +
      "</div>" +
      modIrSummaryHtml +
      "<p>Gear follows the selected set. Skill groups include both sets and may be inactive. Checks use the bundled 1.0 reference. Confirm other patches in game.</p>" +
      a.rows
        .map((x) =>
          card(
            x.kind,
            x.title,
            "<p>" +
              esc(x.detail) +
              "</p>" +
              (x.ref
                ? '<a target="_blank" rel="noopener" href="https://poe2db.tw/us/' +
                  x.ref +
                  '">Check source ↗</a> '
                : "") +
              btn("Log test", "insightTest", a.rows.indexOf(x)),
          ),
        )
        .join("") +
      card(
        "Gear dependencies",
        "Granted skills and special modifiers",
        list(a.grants.map((x) => x.slot + " · " + x.line)),
      ) +
      '<div class="adviceGrid">' +
      card("Tree", "Passive modifiers", list(format(a.tree))) +
      card("Gear · " + set, "Item modifiers", list(format(a.gear))) +
      "</div><p>Partial sums of simple lines only. Local and global item modifiers can differ. Excludes flask and charm effects. PoB roll estimates use the exported ranges.</p>";
  }
  function tree(el) {
    const modes = [
      "Fire spell",
      "Physical melee",
      "Cold attack",
      "Shared damage",
    ];
    const fire = B.skills.some((g) =>
      G.some(
        (row) =>
          row[0] === g[0] && row[1] === "Spell" && row[2].includes("Fire"),
      ),
    );
    el.innerHTML =
      '<div class="adviceGrid">' +
      select("Damage profile", "pathKind", modes, fire ? modes[0] : modes[1]) +
      select(
        "Maximum new points",
        "pathCost",
        ["2", "3", "4", "5", "6", "8", "10"],
        "5",
      ) +
      '</div><p>Ranks nearby notables by matching unconditional increased damage per new point, including travel. Shared counts only generic damage. Excludes speed, ailments, more multipliers and conditional bonuses. One shortest route per notable. Check requirements before spending.</p><div id="suggestions"></div>';
    const draw = () => {
      paths = Bench.pathOptions(B, $("#pathKind").value, +$("#pathCost").value);
      $("#suggestions").innerHTML =
        paths
          .map(({ p, bonus, per }, i) =>
            card(
              p.length +
                " pts · +" +
                bonus +
                "% increased · " +
                per.toFixed(1) +
                "% / pt",
              N[p.at(-1)].name,
              "<p>" +
                esc(p.map((id) => N[id].name).join(" → ")) +
                "</p>" +
                list(p.flatMap((id) => N[id].stats)) +
                '<div class="actions">' +
                btn("Show on tree", "node", p.at(-1)) +
                btn("Try in a copy", "insightPath", i) +
                "</div>",
            ),
          )
          .join("") ||
        "<p>No matching route in this budget. Try a wider range.</p>";
    };
    $("#pathKind").onchange = $("#pathCost").onchange = draw;
    draw();
  }
  function bench(el) {
    el.innerHTML =
      '<div id=benchmark></div><p>For Oracle, enter actual crit chance before rerolls and the full bonus (a 3× crit means 200%). The model halves the bonus per retry and assumes independent rolls without Lucky. This compares hit damage only. Leave crit fields blank for measured tests.</p><p>Use the same target and test conditions for both runs. Count landed hits and completed casts. Use average damage including crits. Blank values stay unknown. These inputs are stored locally with this build and included when shared.</p><div class="adviceGrid">' +
      ["A", "B"]
        .map((k) =>
          card(
            "Run " + k,
            B.bench?.[k]?.label || "Add measurements",
            '<div id="result' +
              k +
              '"></div>' +
              input("Setup and target", "run" + k, B.bench?.[k]?.label || "") +
              Bench.fields
                .map(([key, title]) =>
                  input(title, key + k, B.bench?.[k]?.[key] ?? "", "number"),
                )
                .join(""),
          ),
        )
        .join("") +
      "</div><p>Combined DPS sums only the two measured sources. Avoid double counting. Blessing assumes 5 s + 0.2 s per Rage before increased duration. Mana assumes constant rates.</p>";
    const compare = () => {
      const results = Bench.compare(B);
      $("#benchmark").innerHTML = results.length
        ? card("B minus A", "Run differences", list(results))
        : "";
    };
    compare();
    for (const k of ["A", "B"]) {
      const draw = () => {
        const x = { label: $("#run" + k).value.slice(0, 160) };
        for (const [key] of Bench.fields) {
          const v = $("#" + key + k).value;
          if (v !== "" && +v >= 0) x[key] = +v;
        }
        $("#result" + k).innerHTML =
          '<div class="metrics">' +
          Object.entries(Bench.compute(x))
            .map(([label, v]) => metric(label, v))
            .join("") +
          "</div>";
        return x;
      };
      const changeRun = () => {
        B.bench = { ...B.bench, [k]: draw() };
        compare();
        persist();
      };
      $("#run" + k).oninput = changeRun;
      for (const [key] of Bench.fields) {
        const e = $("#" + key + k);
        e.min = 0;
        e.step = "any";
        e.oninput = changeRun;
      }
      draw();
    }
  }
  function ascend(el) {
    el.innerHTML =
      "<p>Compare ascendancy text and shortest point costs from each start. Costs are independent. A trial copy keeps your regular tree and clears previous ascendancy picks. Verify exclusive branches in game.</p>" +
      T.classes[B.cls]
        .map((cls) => {
          const g = graph({ ...B, asc: cls });
          const routes = g
            .routes(new Set(), 8, true)
            .filter((p) => N[p.at(-1)].k === "big");
          return card(
            cls === B.asc ? "Current" : "Alternative",
            cls,
            btn("Try " + esc(cls) + " in a copy", "insightAsc", cls) +
              routes
                .map(
                  (p) =>
                    "<details><summary>" +
                    p.length +
                    " pts · " +
                    esc(N[p.at(-1)].name) +
                    "</summary>" +
                    list(p.flatMap((i) => N[i].stats)) +
                    "</details>",
                )
                .join(""),
          );
        })
        .join("");
  }
  function trial(build) {
    build.advice = { ...build.advice, stage: "Experiment", readings: "" };
    delete build.bench;
    build.source = "Local experiment";
    delete build.importedAt;
    build.importWarnings = [];
    addBuild(build);
  }
  return {
    view,
    actions: {
      insightTab: (i) => {
        const next = +i;
        tab = Number.isInteger(next) && next >= 0 && next < tabNames.length ? next : 0;
        view();
      },
      baMode: (v) => {
        baMode = v === "chains" ? "chains" : "direct";
        view();
      },
      baEdge: (v) => {
        baEdgeType = v || "";
        view();
      },
      baConcept: (v) => {
        baQuery = v || "";
        view();
      },
      insightSet: (k) => {
        set = k;
        view();
      },
      insightTest: (i) => {
        const row = A.assess(B, set).rows[i];
        Lab.actions.labTestRecord(row);
      },
      insightPath: (i) => {
        const p = paths[i].p;
        trial(variation([], p, N[p.at(-1)].name));
      },
      compareGear: () => {
        if (typeof gearTab !== "undefined") gearTab = "Compare";
        go("Gear");
      },
      pinItem: GearCompare.pin,
      dropItem: GearCompare.drop,
      trialSaved: i => trial(GearCompare.copy(i)),
      insightGear: () => {
        const b = GearCompare.copy();
        if (b) trial(b);
      },
      insightAsc: (cls) => {
        const b = variation(
          B.ids.filter((i) => N[i].a),
          [],
          cls,
        );
        b.asc = cls;
        trial(b);
      },
      clearSessionRecap: async () => {
        try {
          await fetch("/api/session/events", { method: "DELETE", cache: "no-store" });
        } catch {}
        const recapEl = $("#auditSessionRecap");
        if (recapEl) loadSessionRecap(recapEl);
      },
      applyMissingSupport: (supName) => {
        const clean = String(supName || "").trim();
        if (!clean || typeof B === "undefined" || !B) return;
        const matches = (s) => String(s).toLowerCase() === clean.toLowerCase();
        const enabled = () => B.skills?.[0]?.slice(1).some(matches) &&
          !B.skillMeta?.[0]?.disabled?.some(matches);
        if (enabled()) return;
        const doApply = () => {
          if (!Array.isArray(B.skills) || !B.skills.length) B.skills = [["Default Attack"]];
          const primary = B.skills[0];
          if (!primary.slice(1).some(matches)) primary.push(clean);
          const meta = B.skillMeta?.[0];
          if (Array.isArray(meta?.disabled)) meta.disabled = meta.disabled.filter((s) => !matches(s));
        };
        if (typeof change === "function") {
          change(doApply);
        } else {
          doApply();
          if (typeof persist === "function") persist();
        }
        playCache = null;
        if (enabled() && typeof showToast === "function") {
          showToast(`Added ${clean} support to ${B.skills?.[0]?.[0] || "primary skill"}`, false);
        }
        view();
      },
      applyMissingSkill: (skillName) => {
        const clean = String(skillName || "").trim();
        if (!clean || typeof B === "undefined" || !B) return;
        const doApply = () => {
          if (!Array.isArray(B.skills)) B.skills = [];
          if (!B.skills.some((g) => Array.isArray(g) && String(g[0] || "").toLowerCase() === clean.toLowerCase())) {
            B.skills.push([clean]);
          }
        };
        if (typeof change === "function") {
          change(doApply);
        } else {
          doApply();
          if (typeof persist === "function") persist();
        }
        playCache = null;
        if (typeof showToast === "function") {
          showToast(`Added ${clean} skill to build`, false);
        }
        view();
      },
      openMissingUnique: (uniqueName) => {
        const clean = String(uniqueName || "").trim();
        if (!clean) return;
        if (typeof catalog !== "undefined") catalog = "Uniques";
        if (typeof term !== "undefined") term = clean;
        if (typeof openOverlay === "function") openOverlay("Library", { resetScroll: true });
        else if (typeof go === "function") go("Library");
      },
    },
  };
})();
