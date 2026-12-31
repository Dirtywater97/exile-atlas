// Exile Atlas Web Overlay Mode Controller
// Supports ?overlay=workstation|1|verdict|ask|toast in both Electron & standalone browsers.
const AtlasOverlay = (() => {
  const params = new URLSearchParams(window.location.search || "");
  const rawMode = String(params.get("overlay") || "").trim().toLowerCase();
  const demoMode = params.get("demo") === "1" || params.get("demo") === "true";

  const mode =
    rawMode === "1" || rawMode === "workstation"
      ? "workstation"
      : rawMode === "verdict" || rawMode === "ask" || rawMode === "toast"
        ? rawMode
        : "";

  const isStandalone = mode === "verdict" || mode === "ask" || mode === "toast";

  // Expose immediately so bridge.js / app.js can coordinate cleanly before DOM ready
  window.EXILE_OVERLAY_MODE = mode;
  window.EXILE_OVERLAY_STANDALONE = isStandalone;

  if (mode) {
    document.documentElement.classList.add(`overlay-mode-${mode}`);
    if (mode === "workstation") {
      document.documentElement.classList.add("overlay-workstation");
    } else {
      document.documentElement.classList.add("overlay-standalone");
    }
  }

  const DEMO_RARE_ITEM = [
    "Item Class: Rings",
    "Rarity: Rare",
    "Storm Coil",
    "Sapphire Ring",
    "--------",
    "Requirements:",
    "Level: 62",
    "--------",
    "Item Level: 81",
    "--------",
    "+28% to Cold Resistance (implicit)",
    "--------",
    "Adds 14 to 26 Cold damage to Attacks",
    "+118 to maximum Life",
    "+38% to Fire Resistance",
    "+34% to Lightning Resistance",
  ].join("\n");

  const ATTACH_STORAGE_KEY = "exile-atlas-overlay-pending-item";

  function escapeHtml(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function fmtPct(v) {
    const n = Number(v || 0);
    if (Math.abs(n) < 0.05) return "0%";
    return `${n > 0 ? "+" : "−"}${Math.abs(n).toFixed(1)}%`;
  }

  function fmtInt(v) {
    if (v === Infinity) return "Immune";
    if (v === -Infinity) return "−Immune";
    const n = Math.round(Number(v || 0));
    if (!n) return "0";
    return `${n > 0 ? "+" : "−"}${Math.abs(n).toLocaleString("en-US")}`;
  }

  function deltaTone(v) {
    if (v === Infinity || v > 0.04) return "pos";
    if (v === -Infinity || v < -0.04) return "neg";
    return "muted";
  }

  function hideOverlayWindow() {
    if (window.exileOverlay && typeof window.exileOverlay.hide === "function") {
      window.exileOverlay.hide();
      return true;
    }
    return false;
  }

  function ensureRoot() {
    let root = document.getElementById("overlayRoot");
    if (!root) {
      root = document.createElement("div");
      root.id = "overlayRoot";
      document.body.appendChild(root);
    }
    return root;
  }

  function looksLikeItem(txt) {
    const s = String(txt || "").trim();
    if (s.length < 18) return false;
    if (/^\s*(?:<\?xml|<PathOfBuilding|\{)/i.test(s)) return false;
    return (
      /^Rarity:\s*(Normal|Magic|Rare|Unique)/im.test(s) ||
      /^Item Class:\s*.+/im.test(s) ||
      (s.split(/\r?\n/).length >= 4 && /^-{4,}$/m.test(s))
    );
  }

  // ==========================================================================
  // Mode 1: Workstation Overlay (?overlay=1 | ?overlay=workstation)
  // ==========================================================================
  function initWorkstationMode() {
    document.body.classList.add("overlay-workstation");
    const barRight = document.querySelector("#topbar .barRight");
    if (barRight && !document.getElementById("ovHideBtn")) {
      const btn = document.createElement("button");
      btn.id = "ovHideBtn";
      btn.type = "button";
      btn.className = "ovHidePill";
      btn.title = "Hide overlay back to PoE 2 (Esc)";
      btn.innerHTML = "<kbd>Esc</kbd> Hide";
      btn.addEventListener("click", () => {
        if (!hideOverlayWindow() && typeof showToast === "function") {
          showToast("Press Alt+E in the desktop overlay to toggle visibility", false);
        }
      });
      barRight.appendChild(btn);
    }

    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      const dlg = document.querySelector("dialog");
      if (dlg?.open) return;
      if (typeof lootVerdictState !== "undefined" && lootVerdictState) return;
      if (typeof overlayWindows !== "undefined" && overlayWindows.length > 0) return;
      if (typeof moreOpen !== "undefined" && moreOpen) return;
      if (typeof powerMenuOpen !== "undefined" && powerMenuOpen) return;
      if (typeof ascPickerOpen !== "undefined" && ascPickerOpen) return;
      hideOverlayWindow();
    });
  }

  // ==========================================================================
  // Mode 2: Standalone Loot + Crafting Verdict Card (?overlay=verdict)
  // ==========================================================================
  function initVerdictMode() {
    document.body.classList.add("overlay-standalone", "overlay-mode-verdict");
    const root = ensureRoot();

    let state = {
      rawText: "",
      slotOverride: "",
      loading: false,
      error: "",
      statusNote: "",
      data: null,
    };

    function verdictBadgeMeta(verdict) {
      if (verdict === "UPGRADE") return { cls: "upgrade", label: "UPGRADE" };
      if (verdict === "CRAFTABLE BASE") return { cls: "craftable", label: "CRAFTABLE BASE" };
      if (verdict === "SIDEGRADE") return { cls: "sidegrade", label: "SIDEGRADE" };
      if (verdict === "UNIQUE BUILD-AROUND") return { cls: "unique", label: "UNIQUE BUILD-AROUND" };
      return { cls: "vendor", label: "VENDOR" };
    }

    let verdictSequence = 0;
    async function evaluateItem(rawText, slotOverride = "") {
      const request = ++verdictSequence;
      state = {
        ...state,
        rawText,
        data: null,
        slotOverride,
        loading: true,
        error: "",
        statusNote: "",
      };
      renderVerdict();
      try {
        const res = await fetch("/api/overlay/verdict", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          cache: "no-store",
          body: JSON.stringify({
            itemText: rawText,
            ...(slotOverride ? { slot: slotOverride } : {}),
          }),
        });
        const data = await res.json();
        if (request !== verdictSequence) return;
        if (!res.ok || !data?.ok) {
          state = {
            ...state,
            loading: false,
            error: data?.error || `Server error (${res.status})`,
            data: null,
          };
        } else {
          state = { ...state, loading: false, error: "", data };
        }
      } catch (err) {
        if (request !== verdictSequence) return;
        state = {
          ...state,
          loading: false,
          error: err?.message || "Could not reach Exile Atlas server",
          data: null,
        };
      }
      renderVerdict();
    }

    async function equipCurrentItem() {
      if (!state.data?.ok || !state.rawText) return;
      const slot = state.data.swap.slot;
      const itemName = state.data.item.name;
      const request = verdictSequence;
      const text = state.rawText;
      const target = state.data.build;
      const matches = b => b && (target.buildId ? b.buildId === target.buildId : b.name === target.name);
      try {
        const current = await fetch("/api/bridge/state", { cache: "no-store" });
        if (!current.ok) throw new Error(`Bridge HTTP ${current.status}`);
        if (!matches((await current.json()).activeBuild)) throw new Error("Active build changed");
        if (request !== verdictSequence) return;
        const saved = await fetch("/api/bridge/equip", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ target, slot, text }),
        });
        if (!saved.ok || !(await saved.json()).ok) throw new Error(`Equip HTTP ${saved.status}`);
        if (typeof B !== "undefined" && matches(B) && typeof change === "function") {
          change(() => {
            B.gear = { ...B.gear, [slot]: text };
          });
        }
        if (request !== verdictSequence) return;
        state.statusNote = `Equipped ${itemName} to ${slot} and synced to build.`;
      } catch (err) {
        if (request !== verdictSequence) return;
        state.statusNote = `Equip failed: ${err?.message || "bridge offline"}`;
      }
      renderVerdict();
    }

    function openAskWithItem() {
      if (state.rawText) {
        try {
          sessionStorage.setItem(ATTACH_STORAGE_KEY, state.rawText);
        } catch {}
      }
      if (window.exileOverlay && typeof window.exileOverlay.openAsk === "function") {
        window.exileOverlay.openAsk(state.rawText || "");
      } else {
        window.location.href = "?overlay=ask";
      }
    }

    function renderVerdict() {
      if (state.loading && !state.data) {
        root.innerHTML =
          `<div class="ovCard ovVerdictCard">` +
          `<div class="ovHeader"><div class="ovTitleWrap"><span class="ovBrandMark">✦ Exile Atlas · Loot Verdict</span><h3 class="ovItemName">Evaluating item…</h3></div>` +
          `<button class="ovCloseBtn" data-ov="close" title="Close (Esc)" aria-label="Close">×</button></div>` +
          `<div class="ovEmptyState">Computing exact AtlasEngine DPS/EHP deltas and datamined crafting odds…</div>` +
          `</div>`;
        return;
      }

      if (!state.data) {
        root.innerHTML =
          `<div class="ovCard ovVerdictCard">` +
          `<div class="ovHeader"><div class="ovTitleWrap"><span class="ovBrandMark">✦ Exile Atlas · Loot Verdict</span><h3 class="ovItemName">Ready for PoE 2 Item</h3></div>` +
          `<button class="ovCloseBtn" data-ov="close" title="Close (Esc)" aria-label="Close">×</button></div>` +
          `<div class="ovEmptyState">${
            state.error
              ? `<p style="color:#f58f8f;margin-bottom:8px">${escapeHtml(state.error)}</p>`
              : ""
          }Hover an item in PoE 2 and press <b>Ctrl+C</b>, then <b>Alt+D</b>. You can also paste here with <b>Ctrl+V</b>.</div>` +
          `</div>`;
        return;
      }

      const { item, swap, crafting, verdict, guidance, build, tagMatch } = state.data;
      const rarityClass = `rarity-${String(item.rarity || "rare").toLowerCase()}`;
      const badge = verdictBadgeMeta(verdict);

      const altHtml =
        Array.isArray(item.alternates) && item.alternates.length > 1
          ? `<div class="ovSlotSwitch" role="group" aria-label="Target slot">${item.alternates
              .map(
                (s) =>
                  `<button class="ovSlotBtn${s === swap.slot ? " on" : ""}" data-ov="slot" data-v="${escapeHtml(s)}">${escapeHtml(s)}</button>`,
              )
              .join("")}</div>`
          : `<span class="ovSlotBadge">${escapeHtml(swap.slot)}</span>`;

      const shiftChips = [];
      for (const [k, lbl] of [
        ["fire", "Fire"],
        ["cold", "Cold"],
        ["lightning", "Light"],
        ["chaos", "Chaos"],
      ]) {
        const d = Number(swap.resistDeltas?.[k] || 0);
        if (Math.abs(d) >= 1) {
          shiftChips.push({
            label: `${lbl} ${d > 0 ? "+" : "−"}${Math.abs(d)}%`,
            tone: d > 0 ? "pos" : "neg",
          });
        }
      }
      if (swap.lifeDelta) {
        shiftChips.push({ label: `Life ${fmtInt(swap.lifeDelta)}`, tone: deltaTone(swap.lifeDelta) });
      }
      if (swap.esDelta) {
        shiftChips.push({ label: `ES ${fmtInt(swap.esDelta)}`, tone: deltaTone(swap.esDelta) });
      }
      if (swap.spiritDelta) {
        shiftChips.push({ label: `Spirit ${fmtInt(swap.spiritDelta)}`, tone: deltaTone(swap.spiritDelta) });
      }
      for (const [ak, albl] of [
        ["str", "Str"],
        ["dex", "Dex"],
        ["int", "Int"],
      ]) {
        const av = Number(swap.attributeDelta?.[ak] || 0);
        if (Math.abs(av) >= 1) {
          shiftChips.push({ label: `${albl} ${fmtInt(av)}`, tone: deltaTone(av) });
        }
      }

      let affixPillsHtml = "";
      if (crafting.corrupted) {
        affixPillsHtml = `<span class="ovAffixPill corrupt">Corrupted</span>`;
      } else if (crafting.mirrored) {
        affixPillsHtml = `<span class="ovAffixPill corrupt">Mirrored</span>`;
      } else if (crafting.rarity === "Unique") {
        affixPillsHtml = `<span class="ovAffixPill full">Unique · Fixed Mods</span>`;
      } else if (crafting.rarity === "Normal") {
        affixPillsHtml = `<span class="ovAffixPill">Normal Base · Craftable</span>`;
      } else {
        const pCls = crafting.openPrefixes > 0 ? "" : " full";
        const sCls = crafting.openSuffixes > 0 ? "" : " full";
        affixPillsHtml =
          `<span class="ovAffixPill${pCls}">${crafting.prefixesUsed}/${crafting.maxPrefixes} Prefixes</span>` +
          `<span class="ovAffixPill${sCls}">${crafting.suffixesUsed}/${crafting.maxSuffixes} Suffixes</span>`;
      }

      const best = state.data.topWeights?.[0];
      const weightHint = best ? `<div class="ovGuidance" title="${escapeHtml(best.mod)}">
        T${best.tier} ${escapeHtml(best.affixType)} · ${escapeHtml(best.label)} · +${best[best.metric + "Pct"].toFixed(1)}% ${best.metric.toUpperCase()}</div>` : "";
      const maxOdd = Math.max(
        1,
        ...(crafting.topTargets || []).map((t) => Number(t.chancePct) || 0),
      );
      const oddsHtml =
        crafting.craftable && crafting.topTargets?.length
          ? `<div class="ovOddsList">${crafting.topTargets
              .slice(0, 5)
              .map((t) => {
                const barW = Math.max(6, Math.min(100, Math.round((t.chancePct / maxOdd) * 100)));
                const isSuf = t.affixType === "suffix";
                return (
                  `<div class="ovOddRow" title="${escapeHtml(t.bestRoll || t.reason || "")}">` +
                  `<span class="ovOddKind${isSuf ? " suffix" : ""}">${isSuf ? "S" : "P"}</span>` +
                  `<div class="ovOddMain">` +
                  `<div class="ovOddName"><span>${escapeHtml(t.name)}</span></div>` +
                  `<div class="ovOddBarTrack"><div class="ovOddBarFill" style="width:${barW}%"></div></div>` +
                  `</div>` +
                  `<span class="ovOddPct">${Number(t.chancePct).toFixed(1)}%</span>` +
                  `</div>`
                );
              })
              .join("")}</div>`
          : "";

      const matchedTags = Array.isArray(tagMatch?.matchedTags) ? tagMatch.matchedTags : [];
      const tagMatchHtml = matchedTags.length
        ? `<div class="ovTagMatchBox" aria-label="Build Tag Signature Match">` +
          `<div class="ovTagMatchHead">` +
          `<span class="ovTagMatchTitle">Build Tag Match</span>` +
          (tagMatch.relevanceNote
            ? `<span class="ovTagMatchNote${Math.abs(Number(swap.dpsPct || 0)) < 0.05 ? " is-zero-dps" : ""}">${escapeHtml(tagMatch.relevanceNote)}</span>`
            : "") +
          `</div>` +
          `<div class="ovTagMatchPills">${matchedTags
            .slice(0, 6)
            .map(
              (t) =>
                `<span class="ovTagPill" data-cov="${escapeHtml(t.engineCoverage || "unmodeled")}" title="${escapeHtml(t.category || "Mechanic")} · ${escapeHtml(t.engineCoverage || "unmodeled")}">${escapeHtml(t.label)}</span>`,
            )
            .join("")}</div>` +
          `</div>`
        : "";

      const mhMin = swap.maxHitDelta?.min;
      const mhStr = swap.maxHitDelta?.chaos === Infinity ? "Immune" : fmtInt(mhMin);
      const mhTone = swap.maxHitDelta?.chaos === Infinity ? "pos" : deltaTone(mhMin);

      root.innerHTML =
        `<article class="ovCard ovVerdictCard ${rarityClass}" role="dialog" aria-label="In-game Loot Verdict">` +
        `<div class="ovHeader">` +
        `<div class="ovTitleWrap">` +
        `<div class="ovEyebrowRow"><span class="ovBrandMark">✦ Exile Atlas</span>${altHtml}<span class="ovSlotBadge">${escapeHtml(build?.name || "Active Build")}</span></div>` +
        `<h3 class="ovItemName ${rarityClass}">${escapeHtml(item.name)}</h3>` +
        `<div class="ovItemMeta">${escapeHtml(item.base !== item.name ? item.base : item.itemClass || item.rarity)}${item.itemLevel ? ` · iLvl ${item.itemLevel}` : ""}${swap.replacedItem ? ` · vs ${escapeHtml(swap.replacedItem)}` : " · vs Empty"}</div>` +
        `</div>` +
        `<button class="ovCloseBtn" data-ov="close" title="Close (Esc)" aria-label="Close">×</button>` +
        `</div>` +
        `<div class="ovBody">` +
        `<div class="ovDeltaGrid">` +
        `<div class="ovStatCell"><small>Rotation DPS Δ</small><span class="ovStatVal ${deltaTone(swap.dpsPct)}">${escapeHtml(fmtPct(swap.dpsPct))}</span><span class="ovStatSub">${escapeHtml(fmtInt(swap.dpsDelta))} DPS</span></div>` +
        `<div class="ovStatCell"><small>EHP Δ</small><span class="ovStatVal ${deltaTone(swap.ehpPct)}">${escapeHtml(fmtPct(swap.ehpPct))}</span><span class="ovStatSub">${escapeHtml(fmtInt(swap.ehpDelta))} EHP</span></div>` +
        `<div class="ovStatCell"><small>Max Hit Δ</small><span class="ovStatVal ${mhTone}">${escapeHtml(mhStr)}</span><span class="ovStatSub">Weakest hit</span></div>` +
        `</div>` +
        (shiftChips.length
          ? `<div class="ovChipRow">${shiftChips
              .slice(0, 6)
              .map((c) => `<span class="ovMiniChip ${c.tone}">${escapeHtml(c.label)}</span>`)
              .join("")}</div>`
          : "") +
        tagMatchHtml +
        `<div class="ovCraftBox">` +
        `<div class="ovCraftHead"><span class="ovCraftTitle">Open Affixes</span><div class="ovAffixPills">${affixPillsHtml}</div></div>` +
        weightHint + oddsHtml +
        `</div>` +
        `<div class="ovVerdictRow">` +
        `<span class="ovVerdictPill ${badge.cls}">${escapeHtml(badge.label)}</span>` +
        `<span class="ovGuidance">${escapeHtml(guidance)}</span>` +
        `</div>` +
        `</div>` +
        (state.statusNote ? `<div class="ovStatusNote" role="status">${escapeHtml(state.statusNote)}</div>` : "") +
        `<div class="ovActions">` +
        `<button class="ovBtnPrimary" data-ov="equip">Equip in Build</button>` +
        `<button class="ovBtnGhost" data-ov="ask">Ask Agent (Alt+A)</button>` +
        `<span class="ovSpacer"></span>` +
        `<button class="ovBtnGhost" data-ov="close">Close (Esc)</button>` +
        `</div>` +
        `</article>`;
    }

    root.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-ov]");
      if (!btn) return;
      const act = btn.dataset.ov;
      if (act === "slot" && state.rawText) {
        evaluateItem(state.rawText, btn.dataset.v || "");
      } else if (act === "equip") {
        equipCurrentItem();
      } else if (act === "ask") {
        openAskWithItem();
      } else if (act === "close") {
        if (!hideOverlayWindow()) {
          verdictSequence++;
          state = { rawText: "", slotOverride: "", loading: false, error: "", statusNote: "", data: null };
          renderVerdict();
        }
      }
    });

    window.addEventListener("paste", (e) => {
      const text = e.clipboardData?.getData("text/plain") || "";
      if (looksLikeItem(text)) {
        e.preventDefault();
        evaluateItem(text);
      }
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        hideOverlayWindow();
      }
    });

    if (window.exileOverlay && typeof window.exileOverlay.onVerdictItem === "function") {
      window.exileOverlay.onVerdictItem((payload) => {
        const raw = typeof payload === "string" ? payload : payload?.itemText || "";
        if (raw) return evaluateItem(raw, payload?.slot || "");
        ++verdictSequence;
        state = { rawText: "", data: null, loading: false, error: "", statusNote: "", slotOverride: "" };
        renderVerdict();
      });
    }

    renderVerdict();
    if (demoMode) {
      evaluateItem(DEMO_RARE_ITEM);
    }
  }

  // ==========================================================================
  // Mode 3: Standalone Quick-Ask Drawer (?overlay=ask)
  // ==========================================================================
  function initAskMode() {
    document.body.classList.add("overlay-standalone", "overlay-mode-ask");
    const root = ensureRoot();

    let state = {
      buildName: "Active Build",
      backends: [
        { id: "engine", label: "Instant Engine", available: true, detail: "Offline AtlasEngine synthesis (<100ms)" },
        { id: "orca", label: "Maya (Orca)", available: false, detail: "Requires Gnosis Orca connection — using Instant Engine locally" },
        { id: "cli", label: "BYO CLI/API", available: false, detail: "" },
      ],
      selectedBackend: "engine",
      userSelectedBackend: false,
      healthLoaded: false,
      itemText: "",
      itemSummary: null,
      question: "",
      loading: false,
      answer: null,
      error: "",
    };

    function syncLiveQuestionFromDom() {
      const liveInput = document.getElementById("ovAskInput");
      if (liveInput && typeof liveInput.value === "string") {
        state.question = liveInput.value;
      }
    }

    async function loadHealth() {
      try {
        const res = await fetch("/api/overlay/health", { cache: "no-store" });
        if (!res.ok) return;
        const data = await res.json();
        syncLiveQuestionFromDom();
        if (data?.activeBuildName) state.buildName = data.activeBuildName;
        if (Array.isArray(data?.askBackendsAvailable)) {
          const orca = data.askBackendsAvailable.find((b) => b.id === "orca");
          const cli = data.askBackendsAvailable.find((b) => b.id === "cli");
          const api = data.askBackendsAvailable.find((b) => b.id === "api");
          const byoId = api?.available ? "api" : "cli";
          state.backends = [
            {
              id: "engine",
              label: "Instant Engine",
              available: true,
              detail: "Offline AtlasEngine synthesis (<100ms)",
            },
            {
              id: "orca",
              label: orca?.label || "Maya (Orca)",
              available: Boolean(orca?.available),
              detail:
                orca?.detail ||
                (orca?.available
                  ? "Connected — instant verdict + live Orca dispatch"
                  : "Requires Gnosis Orca connection — using Instant Engine locally"),
            },
            {
              id: byoId,
              label: api?.available ? "BYO API" : cli?.available ? "BYO CLI" : "BYO CLI/API",
              available: Boolean(cli?.available || api?.available),
              detail: api?.available ? api.detail || "" : cli?.detail || "",
            },
          ];
          if (!demoMode && !state.userSelectedBackend && data.defaultAskBackend) {
            state.selectedBackend = data.defaultAskBackend;
          }
        }
        state.healthLoaded = true;
        renderAsk();
      } catch {
        // Offline fallback keeps Instant Engine selected
      }
    }

    async function attachItem(rawText) {
      const trimmed = String(rawText || "").trim();
      if (!trimmed || !looksLikeItem(trimmed)) return;
      syncLiveQuestionFromDom();
      state.itemText = trimmed;
      state.itemSummary = { name: "Evaluating item…", detail: "" };
      renderAsk();
      try {
        const res = await fetch("/api/overlay/verdict", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          cache: "no-store",
          body: JSON.stringify({ itemText: trimmed }),
        });
        const data = await res.json();
        if (state.itemText !== trimmed) return;
        syncLiveQuestionFromDom();
        if (data?.ok) {
          const openCount = (data.crafting?.openPrefixes || 0) + (data.crafting?.openSuffixes || 0);
          const affixPart = data.crafting?.corrupted
            ? "Corrupted"
            : `${openCount} open affix${openCount === 1 ? "" : "es"}`;
          state.itemSummary = {
            name: data.item.name,
            detail: `${fmtPct(data.swap.dpsPct)} DPS · ${affixPart}`,
          };
        } else {
          state.itemSummary = { name: "Attached PoE 2 Item", detail: "Ready" };
        }
      } catch {
        if (state.itemText !== trimmed) return;
        syncLiveQuestionFromDom();
        state.itemSummary = { name: "Attached PoE 2 Item", detail: "Ready" };
      }
      renderAsk();
    }

    function scrollAnswerIntoView() {
      requestAnimationFrame(() => {
        const box = document.querySelector(".ovAnswerBox");
        if (box && typeof box.scrollIntoView === "function") {
          box.scrollIntoView({ block: "nearest" });
        }
      });
    }

    async function submitAsk(promptText) {
      const liveVal = document.getElementById("ovAskInput")?.value;
      const q = String(promptText ?? liveVal ?? state.question ?? "").trim();
      if (!q) {
        state.question = "";
        state.error = "Type a question or click one of the quick prompts above.";
        state.answer = null;
        renderAsk();
        scrollAnswerIntoView();
        return;
      }
      state.question = q;
      state.loading = true;
      state.error = "";
      renderAsk();
      try {
        const res = await fetch("/api/overlay/ask", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          cache: "no-store",
          body: JSON.stringify({
            question: q,
            backend: state.selectedBackend,
            ...(state.itemText ? { itemText: state.itemText } : {}),
          }),
        });
        const data = await res.json();
        if (!res.ok || !data?.ok) {
          state.error = data?.error || `Request failed (${res.status})`;
          state.answer = null;
        } else {
          state.answer = data;
          if (data.buildDigest?.name) {
            state.buildName = `${data.buildDigest.name} · Lv ${data.buildDigest.level}`;
          }
        }
      } catch (err) {
        state.error = err?.message || "Could not reach Exile Atlas server";
        state.answer = null;
      }
      state.loading = false;
      renderAsk();
      scrollAnswerIntoView();
    }

    function renderAsk() {
      const prevInput = document.getElementById("ovAskInput");
      const wasFocused = document.activeElement === prevInput;
      const prevSelStart = wasFocused && prevInput ? prevInput.selectionStart : null;
      const prevSelEnd = wasFocused && prevInput ? prevInput.selectionEnd : null;
      const chipHtml = state.itemText
        ? `<div class="ovAttachChip" id="ovAttachChip">` +
          `<span class="ovAttachText">📎 ${escapeHtml(state.itemSummary?.name || "PoE 2 Item")}${
            state.itemSummary?.detail ? ` (${escapeHtml(state.itemSummary.detail)})` : ""
          }</span>` +
          `<button class="ovAttachRemove" data-ask="removeItem" title="Remove attached item" aria-label="Remove attached item">×</button>` +
          `</div>`
        : `<div class="ovBackendHint">To attach an item, hover it in PoE 2 and press Ctrl+C, then Alt+A. Or paste here with Ctrl+V.</div>`;

      const backendBtns = state.backends
        .map(
          (b) =>
            `<button type="button" class="ovBackendBtn${state.selectedBackend === b.id ? " on" : ""}${!b.available && b.id !== "engine" ? " offline" : ""}" data-ask="backend" data-v="${escapeHtml(b.id)}" title="${escapeHtml(b.detail || b.label)}">${escapeHtml(b.label)}</button>`,
        )
        .join("");

      const orcaBackend = state.backends.find((b) => b.id === "orca");
      const advisorStatusHtml = !orcaBackend?.available
        ? `<div class="ovBackendHint" id="ovBackendHint" role="status"><span class="ovHintDot off"></span><span><b>${escapeHtml(orcaBackend?.label || "Maya (Orca)")}:</b> Requires Gnosis Orca connection — using Instant Engine locally</span></div>`
        : state.selectedBackend === "orca"
          ? `<div class="ovBackendHint connected" id="ovBackendHint" role="status"><span class="ovHintDot on"></span><span><b>${escapeHtml(orcaBackend.label)}:</b> Connected — instant verdict + live Orca dispatch</span></div>`
          : "";

      const answerHtml = state.loading
        ? `<div class="ovAnswerBox"><div class="ovAnswerMeta"><span>Evaluating against AtlasEngine…</span></div></div>`
        : state.error
          ? `<div class="ovAnswerBox"><div class="ovAnswerText ovAnswerError">${escapeHtml(state.error)}</div></div>`
          : state.answer
            ? `<div class="ovAnswerBox">` +
              `<div class="ovAnswerMeta">` +
              `<span>Backend: <b>${escapeHtml(state.answer.backend)}</b></span>` +
              (state.answer.dispatchedTo
                ? `<span class="ovDispatchedBadge">Dispatched → ${escapeHtml(state.answer.dispatchedTo)}</span>`
                : state.answer.dispatched === false && state.answer.dispatchError
                  ? `<span class="ovFallbackBadge">Instant Engine Locally</span>`
                  : `<span>Deterministic · &lt;100ms</span>`) +
              `</div>` +
              `<div class="ovAnswerText">${escapeHtml(state.answer.answer)}</div>` +
              (state.answer.note ? `<div class="ovAnswerNote">${escapeHtml(state.answer.note)}</div>` : "") +
              `</div>`
            : "";

      root.innerHTML =
        `<article class="ovCard ovAskCard" role="dialog" aria-label="In-game Quick Ask">` +
        `<div class="ovHeader">` +
        `<div class="ovTitleWrap">` +
        `<div class="ovEyebrowRow"><span class="ovBrandMark">✦ Quick Ask</span><span class="ovBuildBadge">${escapeHtml(state.buildName)}</span></div>` +
        `</div>` +
        `<button class="ovCloseBtn" data-ask="close" title="Close (Esc)" aria-label="Close">×</button>` +
        `</div>` +
        `<div class="ovBody">` +
        chipHtml +
        `<div class="ovQuickPrompts">` +
        `<button type="button" class="ovQuickBtn" data-ask="quick" data-v="Craft or vendor?">Craft or vendor?</button>` +
        `<button type="button" class="ovQuickBtn" data-ask="quick" data-v="Upgrade over equipped?">Upgrade over equipped?</button>` +
        `<button type="button" class="ovQuickBtn" data-ask="quick" data-v="Biggest defense hole?">Biggest defense hole?</button>` +
        `</div>` +
        `<div class="ovBackendBar"><span class="ovCraftTitle">Advisor</span><div class="ovBackendSeg" role="group" aria-label="Quick-Ask backend">${backendBtns}</div></div>` +
        advisorStatusHtml +
        `<div class="ovAskForm">` +
        `<textarea id="ovAskInput" class="ovAskInput" placeholder="Ask about your build or paste a PoE 2 item (Ctrl+V)…">${escapeHtml(state.question)}</textarea>` +
        `<button type="button" class="ovBtnPrimary ovAskSubmit" data-ask="submit"${state.loading ? " disabled" : ""}>Ask</button>` +
        `</div>` +
        answerHtml +
        `</div>` +
        `</article>`;

      const nextInput = document.getElementById("ovAskInput");
      if (nextInput) {
        nextInput.addEventListener("input", (e) => {
          state.question = e.target.value;
        });
        nextInput.addEventListener("keydown", (e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            submitAsk(nextInput.value);
          } else if (e.key === "Escape") {
            hideOverlayWindow();
          }
        });
        nextInput.addEventListener("paste", (e) => {
          const pasted = e.clipboardData?.getData("text/plain") || "";
          if (looksLikeItem(pasted)) {
            e.preventDefault();
            attachItem(pasted);
          }
        });
        if (wasFocused) {
          nextInput.focus();
          const endPos = nextInput.value.length;
          const s = typeof prevSelStart === "number" ? Math.min(prevSelStart, endPos) : endPos;
          const en = typeof prevSelEnd === "number" ? Math.min(prevSelEnd, endPos) : endPos;
          nextInput.setSelectionRange(s, en);
        }
      }
    }

    root.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-ask]");
      if (!btn) return;
      const act = btn.dataset.ask;
      if (act === "removeItem") {
        syncLiveQuestionFromDom();
        state.itemText = "";
        state.itemSummary = null;
        renderAsk();
      } else if (act === "quick") {
        const prompt = btn.dataset.v || "";
        submitAsk(prompt);
      } else if (act === "backend") {
        syncLiveQuestionFromDom();
        state.selectedBackend = btn.dataset.v || "engine";
        state.userSelectedBackend = true;
        renderAsk();
      } else if (act === "submit") {
        submitAsk();
      } else if (act === "close") {
        hideOverlayWindow();
      }
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") hideOverlayWindow();
    });

    if (window.exileOverlay && typeof window.exileOverlay.onAskContext === "function") {
      window.exileOverlay.onAskContext((payload) => {
        const raw = typeof payload === "string" ? payload : payload?.itemText || "";
        if (raw && looksLikeItem(raw)) {
          attachItem(raw);
        } else {
          syncLiveQuestionFromDom();
          state.itemText = "";
          state.itemSummary = null;
          renderAsk();
        }
        setTimeout(() => document.getElementById("ovAskInput")?.focus(), 40);
      });
    }

    renderAsk();
    loadHealth();

    // Check pending item from Verdict card or demo mode
    let pending = "";
    try {
      pending = sessionStorage.getItem(ATTACH_STORAGE_KEY) || "";
      if (pending) sessionStorage.removeItem(ATTACH_STORAGE_KEY);
    } catch {}

    if (pending && looksLikeItem(pending)) {
      attachItem(pending);
    } else if (demoMode) {
      state.selectedBackend = "engine";
      attachItem(DEMO_RARE_ITEM).then(() => {
        submitAsk("Craft or vendor?");
      });
    }
  }

  // ==========================================================================
  // Mode 4: Subtle Click-Through Level-Up Toast (?overlay=toast)
  // ==========================================================================
  function initToastMode() {
    document.body.classList.add("overlay-standalone", "overlay-mode-toast");
    const root = ensureRoot();

    function showLevelToast(payload) {
      const level = payload?.level || Number(params.get("level")) || 69;
      const point = payload?.point || payload?.points?.[0] || null;
      const name = point?.name || "Next Passive";
      const deltaStr =
        point && Math.abs(Number(point.dpsPct || 0)) >= 0.05
          ? `${fmtPct(point.dpsPct)} DPS`
          : point && Math.abs(Number(point.ehpPct || 0)) >= 0.05
            ? `${fmtPct(point.ehpPct)} EHP`
            : "";

      root.innerHTML =
        `<div class="ovToastPill" id="ovToastPill" role="status">` +
        `<span class="ovToastLvl">Lv ${escapeHtml(level)}</span>` +
        `<span>· Next best point: <b>${escapeHtml(name)}</b>${deltaStr ? ` <span class="ovToastDelta">(${escapeHtml(deltaStr)})</span>` : ""}</span>` +
        `<span class="ovToastHint">· Alt+E to view</span>` +
        `</div>`;
      requestAnimationFrame(() => {
        document.getElementById("ovToastPill")?.classList.add("show");
      });
    }

    if (window.exileOverlay && typeof window.exileOverlay.onLevelUpToast === "function") {
      window.exileOverlay.onLevelUpToast((payload) => showLevelToast(payload));
    }

    if (demoMode || params.get("level")) {
      fetch("/api/overlay/next-point?limit=1", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          showLevelToast({
            level: Number(params.get("level")) || (data?.level ? data.level + 1 : 69),
            point: data?.points?.[0] || null,
          });
        })
        .catch(() => showLevelToast({ level: Number(params.get("level")) || 69 }));
    }
  }

  function init() {
    if (!mode) return;
    if (mode === "workstation") initWorkstationMode();
    else if (mode === "verdict") initVerdictMode();
    else if (mode === "ask") initAskMode();
    else if (mode === "toast") initToastMode();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

  return {
    mode,
    isStandalone,
    DEMO_RARE_ITEM,
  };
})();
