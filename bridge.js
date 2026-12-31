// Local Workstation Bridge client for Exile Atlas.
// Quietly syncs the active build to /api/bridge/sync and polls /api/bridge/proposals
// when running against server/dev-server.mjs. Disables silently with zero console errors
// on static hosting where /api/bridge/* is unavailable.
const AtlasBridge = (() => {
  const SYNC_DEBOUNCE_MS = 400;
  const POLL_INTERVAL_MS = 600;

  let initialized = false;
  let available = false;
  let disabled = false;
  let syncTimer = null;
  let pollTimer = null;
  let lastSyncedSig = "";
  let retrySync = false;
  const pushKey = "lastSeenExternalBuildPushId";
  let lastSeenExternalBuildPushId = null;
  try { lastSeenExternalBuildPushId = localStorage.getItem(pushKey); } catch {}
  let polling = null;
  let lastSeenAutoLevelBumpAt = null;
  let proposals = [];
  let activeIdx = 0;
  let previewingId = null;

  function canUseBridge() {
    if (disabled) return false;
    if (typeof window === "undefined" || typeof fetch !== "function") return false;
    if (window.location?.protocol === "file:") {
      disabled = true;
      return false;
    }
    return true;
  }

  function disableSilently() {
    disabled = true;
    available = false;
    clearTimeout(syncTimer);
    clearInterval(pollTimer);
    syncTimer = null;
    pollTimer = null;
    proposals = [];
    renderBar();
  }

  function buildPayload() {
    if (typeof B === "undefined" || !B) return null;
    const allBuilds =
      typeof db !== "undefined" && Array.isArray(db?.builds) ? db.builds : [B];
    return {
      activeBuild: B,
      seenExternalBuildPushId: lastSeenExternalBuildPushId,
      seenLevelBump: lastSeenAutoLevelBumpAt,
      buildNames: allBuilds.map((b) => String(b?.name || "Untitled")),
      builds: allBuilds,
    };
  }

  function payloadSignature(payload) {
    if (!payload) return "";
    try {
      return JSON.stringify([payload.activeBuild, payload.buildNames, payload.builds]);
    } catch {
      return String(Date.now());
    }
  }

  async function syncNow(force = false) {
    if (!canUseBridge() || (initialized && !available)) return false;
    const payload = buildPayload();
    if (!payload) return false;
    const sig = payloadSignature(payload);
    if (!force && sig === lastSyncedSig && available) return true;
    try {
      const res = await fetch("/api/bridge/sync", {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (res.status === 409) {
        await pollProposals();
        return false;
      }
      if (!res.ok) {
        retrySync = true;
        if (res.status === 404 || res.status === 405 || res.status === 501) {
          disableSilently();
        }
        return false;
      }
      const data = await res.json().catch(() => null);
      if (!data || data.ok !== true) { retrySync = true; return false; }
      retrySync = false;
      available = true;
      if (payload.seenExternalBuildPushId === lastSeenExternalBuildPushId) lastSyncedSig = sig;
      if (data.proposalCount > 0) {
        pollProposals();
      }
      return true;
    } catch {
      retrySync = true;
      return false;
    }
  }

  function scheduleSync() {
    if (!canUseBridge() || (!available && initialized && disabled)) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => {
      syncNow(false);
    }, SYNC_DEBOUNCE_MS);
  }

  function pollProposals() {
    if (!canUseBridge()) return;
    // A manual pull and the timer must wait for the same response.
    return polling ??= readProposals().finally(() => { polling = null; });
  }

  async function readProposals() {
    try {
      const res = await fetch("/api/bridge/proposals", { cache: "no-store" });
      if (!res.ok) {
        if (res.status === 404 || res.status === 405 || res.status === 501) {
          disableSilently();
        }
        return;
      }
      const data = await res.json().catch(() => null);
      if (!data || !Array.isArray(data.proposals)) {
        return;
      }
      const push = data.lastExternalBuildPush;
      if (typeof push?.id === "string" && push.id && push.id !== lastSeenExternalBuildPushId &&
          window.applyExternalBridgeBuildPush?.(push)) {
        lastSeenExternalBuildPushId = push.id;
        // The browser may have retained newer local points than the incoming save.
        if (["ids", "set1", "set2", "set3"].some(pool => B[pool]?.some(id => !push.build[pool]?.includes(id)))) {
          lastSyncedSig = "";
          scheduleSync();
        } else lastSyncedSig = payloadSignature(buildPayload());
        try { localStorage.setItem(pushKey, push.id); } catch {}
      }
      if (
        data.lastAutoLevelBump &&
        matchesTarget(data.lastAutoLevelBump.buildId, data.lastAutoLevelBump.buildName) &&
        data.lastAutoLevelBump.at &&
        data.lastAutoLevelBump.at !== lastSeenAutoLevelBumpAt
      ) {
        lastSeenAutoLevelBumpAt = data.lastAutoLevelBump.at;
        const toLvl = Number(data.lastAutoLevelBump.to) || 0;
        if (typeof B !== "undefined" && B && toLvl > (Number(B.level) || 0)) {
          if (typeof applySilentAutoLevelBump === "function") {
            applySilentAutoLevelBump(data.lastAutoLevelBump);
          } else {
            B.level = toLvl;
          }
          const updatedPayload = buildPayload();
          if (updatedPayload) lastSyncedSig = payloadSignature(updatedPayload);
        }
      }
      const next = data.proposals.filter((p) => p && p.status === "pending" && targetsCurrentBuild(p));
      const prevIds = proposals.map((p) => p.id).join(",");
      const nextIds = next.map((p) => p.id).join(",");
      proposals = next;
      if (activeIdx >= proposals.length) activeIdx = Math.max(0, proposals.length - 1);
      if (previewingId && !proposals.some((p) => p.id === previewingId)) {
        previewingId = null;
        if (typeof clearSwapPreview === "function") clearSwapPreview();
      }
      if (prevIds !== nextIds || proposals.length > 0) {
        renderBar();
      }
      return true;
    } catch {
      // Retry transient disconnects without posting a stale startup snapshot.
      return false;
    }
  }

  async function pollAndRetry() {
    if (await pollProposals() && retrySync) await syncNow(true);
  }

  function startPolling() {
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = setInterval(() => {
      if (!available) pullBeforeSync();
      else if (document.visibilityState !== "hidden") pollAndRetry();
    }, POLL_INTERVAL_MS);
  }

  function matchesTarget(id, name) {
    if (typeof B === "undefined" || !B) return false;
    return id ? id === B.buildId : Boolean(name && name === B.name);
  }

  function targetsCurrentBuild(p) {
    return matchesTarget(p.targetBuildId || p.proposedBuild?.buildId, p.targetBuildName || p.proposedBuild?.name);
  }

  function selectProposal(id) {
    const p = id === undefined ? currentProposal() : proposals.find(p => p.id === id);
    return p && targetsCurrentBuild(p) ? p : null;
  }

  function currentProposal() {
    if (!proposals.length) return null;
    if (activeIdx < 0 || activeIdx >= proposals.length) activeIdx = 0;
    return proposals[activeIdx] || null;
  }

  function formatSignedPct(v) {
    const n = Number(v);
    if (!Number.isFinite(n) || Math.abs(n) < 0.05) return "";
    return `${n > 0 ? "+" : ""}${Number(n.toFixed(1))}%`;
  }

  function formatSignedInt(v) {
    const n = Math.round(Number(v));
    if (!Number.isFinite(n) || Math.abs(n) < 1) return "";
    return `${n > 0 ? "+" : "−"}${Math.abs(n).toLocaleString("en-US")}`;
  }

  function diffChipsHtml(proposal) {
    const d = proposal?.diff || {};
    const ch = proposal?.changes || {};
    const chips = [];
    const swaps = Array.isArray(ch.supportSwaps) ? ch.supportSwaps : [];
    for (const sw of swaps.slice(0, 2)) {
      if (!sw || typeof sw !== "object") continue;
      const rem = sw.remove ? String(sw.remove).trim() : "";
      const add = sw.add ? String(sw.add).trim() : "";
      const remHtml = rem
        ? `<span class="gemTipLink" data-gem-tip="${esc(rem)}" data-gem-kind="support">${esc(rem)}</span>`
        : "";
      const addHtml = add
        ? `<span class="gemTipLink" data-gem-tip="${esc(add)}" data-gem-kind="support">${esc(add)}</span>`
        : "";
      const lblHtml =
        remHtml && addHtml
          ? `${remHtml} → ${addHtml}`
          : addHtml
            ? `+${addHtml}`
            : remHtml
              ? `−${remHtml}`
              : "";
      if (lblHtml) {
        chips.push(`<span class="apChip swap">${lblHtml}</span>`);
      }
    }
    if (swaps.length > 2) {
      chips.push(`<span class="apChip neutral">+${swaps.length - 2} links</span>`);
    }
    const addCount = Array.isArray(ch.addNodes) ? ch.addNodes.length : 0;
    const remCount = Array.isArray(ch.removeNodes) ? ch.removeNodes.length : 0;
    if (addCount || remCount) {
      const ptLabel =
        remCount && addCount
          ? `−${remCount} / +${addCount} pts`
          : addCount
            ? `+${addCount} pts`
            : `−${remCount} pts`;
      chips.push(`<span class="apChip neutral">${esc(ptLabel)}</span>`);
    }
    const dpsStr = formatSignedPct(d.dpsPct);
    if (dpsStr) {
      chips.push(
        `<span class="apChip ${d.dpsPct > 0 ? "pos" : "neg"}">${esc(dpsStr)} DPS</span>`,
      );
    }
    const ehpStr = formatSignedPct(d.ehpPct);
    if (ehpStr) {
      chips.push(
        `<span class="apChip ${d.ehpPct > 0 ? "pos" : "neg"}">${esc(ehpStr)} EHP</span>`,
      );
    }
    const mh = d.maxHitMinDelta ?? d.maxHitDelta?.min;
    const mhStr = formatSignedInt(mh);
    if (mhStr) {
      chips.push(
        `<span class="apChip ${mh > 0 ? "pos" : "neg"}">${esc(mhStr)} Max Hit</span>`,
      );
    }
    if (ch.itemSwaps && Object.keys(ch.itemSwaps).length) {
      const n = Object.keys(ch.itemSwaps).length;
      chips.push(`<span class="apChip neutral">${n} Gear</span>`);
    }
    if (ch.playstyle) {
      chips.push(`<span class="apChip neutral">Playstyle</span>`);
    }
    if (Array.isArray(ch.contextAssumptions) && ch.contextAssumptions.length) {
      const n = ch.contextAssumptions.length;
      chips.push(
        `<span class="apChip ctx">+${n} context assumption${n === 1 ? "" : "s"}</span>`,
      );
      if (d.contextDelta && Number.isFinite(Number(d.contextDelta.dpsExpected))) {
        const cStr = formatSignedInt(d.contextDelta.dpsExpected);
        if (cStr) {
          chips.push(
            `<span class="apChip ctxDelta">Context ${esc(cStr)} est.</span>`,
          );
        }
      }
    }
    return chips.join('<span class="apDot" aria-hidden="true">·</span>');
  }

  function renderBar() {
    const el = typeof $ === "function" ? $("#agentProposal") : null;
    if (!el) return;
    const isTree = typeof page === "undefined" || page === "Tree";
    const prop = selectProposal();
    if (!prop || !isTree) {
      el.hidden = true;
      el.innerHTML = "";
      return;
    }

    const tipEl = $("#tip");
    const tipVisible = Boolean(tipEl && tipEl.innerHTML.trim());
    el.classList.toggle("aboveTip", tipVisible);

    const hasTreeDiff =
      (Array.isArray(prop.changes?.addNodes) && prop.changes.addNodes.length > 0) ||
      (Array.isArray(prop.changes?.removeNodes) && prop.changes.removeNodes.length > 0);
    const isPreviewing = previewingId === prop.id;
    const pagerHtml =
      proposals.length > 1
        ? `<span class="apPager">` +
          `<button class="apIconBtn" data-a="bridgePrev" title="Previous proposal" aria-label="Previous proposal">‹</button>` +
          `<span>${activeIdx + 1}/${proposals.length}</span>` +
          `<button class="apIconBtn" data-a="bridgeNext" title="Next proposal" aria-label="Next proposal">›</button>` +
          `</span>`
        : "";
    const chipsHtml = diffChipsHtml(prop);
    const reasonHtml = prop.reason
      ? `<div class="apReason" title="${esc(prop.reason)}">${esc(prop.reason)}</div>`
      : "";

    el.hidden = false;
    el.innerHTML =
      `<div class="apMain">` +
      `<div class="apHead">` +
      `<span class="apBadge"><span class="apSparkle" aria-hidden="true">✦</span>Agent</span>` +
      `<b class="apTitle" title="${esc(prop.title)}">${esc(prop.title)}</b>` +
      pagerHtml +
      `</div>` +
      (chipsHtml ? `<div class="apChips">${chipsHtml}</div>` : "") +
      reasonHtml +
      `</div>` +
      `<div class="apActs">` +
      (hasTreeDiff
        ? `<button class="ghostAct apBtn${isPreviewing ? " on" : ""}" data-a="bridgePreview" data-v="${esc(prop.id)}" title="Highlight added nodes green and removed nodes red on the passive tree">${isPreviewing ? "Hide" : "Preview"}</button>`
        : "") +
      `<button class="ghostAct accent apBtn" data-a="bridgeApply" data-v="${esc(prop.id)}" title="Apply this proposal with 1-click Undo">Apply</button>` +
      `<button class="apDismiss" data-a="bridgeDismiss" data-v="${esc(prop.id)}" title="Dismiss proposal" aria-label="Dismiss proposal">×</button>` +
      `</div>`;
  }

  function togglePreview(id) {
    const prop = selectProposal(id);
    if (!prop) return;
    if (previewingId === prop.id) {
      previewingId = null;
      if (typeof clearSwapPreview === "function") clearSwapPreview();
      renderBar();
      return;
    }
    const rem = Array.isArray(prop.changes?.removeNodes) ? prop.changes.removeNodes : [];
    const add = Array.isArray(prop.changes?.addNodes) ? prop.changes.addNodes : [];
    previewingId = prop.id;
    if (typeof setSwapPreview === "function") {
      setSwapPreview(rem, add, true);
    }
    renderBar();
  }

  async function resolveRemote(id, status) {
    try {
      await fetch(`/api/bridge/proposals/${encodeURIComponent(id)}/resolve`, {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
    } catch {
      // Quietly ignore if server stopped
    }
  }

  async function applyProposal(id) {
    const prop = selectProposal(id);
    if (!prop || typeof B === "undefined" || !B) return;

    if (previewingId === prop.id) {
      previewingId = null;
    }
    if (typeof clearSwapPreview === "function") clearSwapPreview();

    const ch = prop.changes || {};
    const rem = Array.isArray(ch.removeNodes) ? ch.removeNodes.map(Number) : [];
    const add = Array.isArray(ch.addNodes) ? ch.addNodes.map(Number) : [];

    change(() => {
      if (rem.length || add.length) {
        const remSet = new Set(
          rem.filter((nid) => typeof N === "undefined" || !N[nid] || (N[nid].e && N[nid].e.size > 0)),
        );
        const pool = ["set1","set2"].includes(ch.wsMode) ? ch.wsMode : "ids";
        const kept = [...new Set(Array.isArray(B[pool]) ? B[pool] : [])].filter((nid) => !remSet.has(nid));
        const keptSet = new Set(kept);
        const toAdd = [];
        for (const nid of add) {
          if (!Number.isInteger(nid) || keptSet.has(nid)) continue;
          if (typeof N !== "undefined" && !N[nid]) continue;
          keptSet.add(nid);
          toAdd.push(nid);
        }
        B[pool] = kept.concat(toAdd);
        if (pool === "ids") {
          for (const key of ["set1","set2","set3"]) {
            if (B[key]) B[key] = B[key].filter(id=>!keptSet.has(id));
          }
        }
      }

      if (Array.isArray(ch.supportSwaps) && ch.supportSwaps.length) {
        B.skills = Array.isArray(B.skills) ? B.skills : [];
        if (!B.skills.length) B.skills.push(["Generic Attack"]);
        for (const sw of ch.supportSwaps) {
          if (!sw || typeof sw !== "object") continue;
          const reqIdx =
            sw.skillIdx != null && Number.isFinite(Number(sw.skillIdx))
              ? Math.max(0, Math.floor(Number(sw.skillIdx)))
              : 0;
          const skIdx = Math.min(reqIdx, B.skills.length - 1);
          const grp = Array.isArray(B.skills[skIdx]) ? B.skills[skIdx].slice() : [String(B.skills[skIdx] || "Generic Attack")];
          let removed = null, added = null;
          if (sw.remove) {
            const remLow = String(sw.remove).trim().toLowerCase();
            const pos = grp.findIndex((s, i) => i > 0 && String(s).toLowerCase() === remLow);
            if (pos > 0) removed = grp.splice(pos, 1)[0];
          }
          if (sw.add) {
            const addName = String(sw.add).trim();
            const addLow = addName.toLowerCase();
            const exists = grp.some((s, i) => i > 0 && String(s).toLowerCase() === addLow);
            if (!exists) { added = addName; grp.push(addName); }
          }
          B.skills[skIdx] = grp;
          if (B.skillDetails?.[skIdx]) AtlasTreeRules.updateSupportDetails(B, skIdx, removed, added);
        }
      }

      if (ch.playstyle && typeof ch.playstyle === "object") {
        const patch = structuredClone(ch.playstyle);
        const merged = { ...B.playstyle, ...patch };
        for (const key of Object.keys(patch)) {
          if (key === "__proto__" || key === "constructor" || key === "prototype") continue;
          if (patch[key] && typeof patch[key] === "object" && !Array.isArray(patch[key])) {
            merged[key] = { ...B.playstyle?.[key], ...patch[key] };
          }
        }
        B.playstyle = merged;
      }

      if (ch.itemSwaps && typeof ch.itemSwaps === "object") {
        B.gear = B.gear || {};
        for (const [slot, val] of Object.entries(ch.itemSwaps)) {
          if (slot === "__proto__" || slot === "constructor" || slot === "prototype") continue;
          const text = typeof val === "string" ? val : val?.text ?? val?.rawText ?? "";
          if (slot.startsWith("Companion:")) {
            const key=slot.slice(10);
            updateCompanionSlot(B,key,text);
            continue;
          }
          replaceGearSlot(B,slot,text,val?.active);
        }
      }

      if (Array.isArray(ch.contextAssumptions) && ch.contextAssumptions.length) {
        const existing = Array.isArray(B.contextAssumptions)
          ? B.contextAssumptions.slice()
          : [];
        for (const raw of ch.contextAssumptions) {
          if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
          let clean = raw;
          if (typeof AtlasModIR !== "undefined" && AtlasModIR.validateAssumption) {
            const chk = AtlasModIR.validateAssumption(raw);
            if (!chk.valid) continue;
            clean = chk.assumption;
          }
          const idx = existing.findIndex((e) => e && e.id === clean.id);
          if (idx >= 0) existing[idx] = clean;
          else existing.push(clean);
        }
        B.contextAssumptions = existing;
      }
    });

    proposals = proposals.filter((p) => p.id !== prop.id);
    if (activeIdx >= proposals.length) activeIdx = Math.max(0, proposals.length - 1);
    renderBar();
    await resolveRemote(prop.id, "applied");
    syncNow(true);
    if (typeof showToast === "function") {
      showToast(`Applied agent proposal: ${prop.title}`, true);
    }
  }

  async function dismissProposal(id) {
    const prop = selectProposal(id);
    if (!prop) return;
    if (previewingId === prop.id) {
      previewingId = null;
      if (typeof clearSwapPreview === "function") clearSwapPreview();
    }
    proposals = proposals.filter((p) => p.id !== prop.id);
    if (activeIdx >= proposals.length) activeIdx = Math.max(0, proposals.length - 1);
    renderBar();
    await resolveRemote(prop.id, "dismissed");
  }

  function stepProposal(delta) {
    if (proposals.length <= 1) return;
    if (previewingId) {
      previewingId = null;
      if (typeof clearSwapPreview === "function") clearSwapPreview();
    }
    activeIdx = (activeIdx + delta + proposals.length) % proposals.length;
    renderBar();
  }

  async function pullBeforeSync() {
    if (await pollProposals()) {
      available = true;
      await syncNow(true);
    }
  }

  async function init() {
    if (initialized) return;
    initialized = true;
    if (typeof window !== "undefined" && window.EXILE_OVERLAY_STANDALONE) return;
    const barEl = typeof $ === "function" ? $("#agentProposal") : null;
    if (barEl) {
      for (const ev of ["pointerdown", "wheel"]) {
        barEl.addEventListener(ev, (e) => e.stopPropagation());
      }
    }
    if (!canUseBridge()) return;
    await pullBeforeSync();
    if (!disabled) startPolling();
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible" && available) {
          pollAndRetry();
        }
      });
    }
    if (typeof window !== "undefined") {
      window.addEventListener("focus", () => {
        if (available) pollProposals();
      });
    }
  }

  return {
    init,
    scheduleSync,
    syncNow,
    pollProposals,
    renderBar,
    isAvailable: () => available,
    getProposals: () => proposals.slice(),
    actions: {
      bridgePreview: (id) => togglePreview(id),
      bridgeApply: (id) => applyProposal(id),
      bridgeDismiss: (id) => dismissProposal(id),
      bridgePrev: () => stepProposal(-1),
      bridgeNext: () => stepProposal(1),
    },
  };
})();
