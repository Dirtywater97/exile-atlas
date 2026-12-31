const btn = (s, a, v = "", k = "") =>
  '<button class="' +
  k +
  '" data-a="' +
  a +
  '" data-v="' +
  esc(v) +
  '">' +
  s +
  "</button>";
const input = (s, id, v = "", type = "text") =>
  "<label>" +
  s +
  '<input type="' +
  type +
  '" id="' +
  id +
  '" value="' +
  esc(v) +
  '"></label>';
const options = (arr, v) =>
  arr
    .map(
      (t) =>
        "<option " + (v === t ? "selected" : "") + ">" + esc(t) + "</option>",
    )
    .join("");
const select = (s, id, arr, v) =>
  "<label>" +
  s +
  '<select id="' +
  id +
  '">' +
  options(arr, v) +
  "</select></label>";
const area = (id, v) => '<textarea id="' + id + '">' + esc(v) + "</textarea>";

// =========================================================================
// Universal PoE 2 Support & Skill Gem Hover Tooltip Resolver & Renderer
// =========================================================================
const GEM_TIP_INTERNAL_ID_RX = /^[a-z0-9_+%,-]+$/;
const GEM_TIP_RPN_TOKENS = new Set([
  "AND",
  "OR",
  "NOT",
  "UsedByProxy",
  "HasUsageCondition",
  "CannotHaveUsageCondition",
  "NoAttackOrCastTime",
  "Triggerable",
  "AttackInPlace",
  "CanCancelActions",
  "PerformsFinalStrike",
]);

function gemTipAttr(name, kind = "support") {
  const clean = String(name || "").trim();
  if (!clean) return "";
  return ` data-gem-tip="${esc(clean)}" data-gem-kind="${kind === "active" ? "active" : "support"}"`;
}

function cleanGemStatText(raw) {
  const s = String(raw || "").replace(/\s+/g, " ").trim();
  if (!s) return [];
  // Never leak raw internal datamined stat IDs (e.g. support_culmination_damage_+%_final)
  if (s.includes("_") && GEM_TIP_INTERNAL_ID_RX.test(s)) return [];
  // PoE 2 gem-curves uses " / " both for line wraps ("to / deal") and separate clauses ("target / Ice Bite grants")
  const parts = s.split(/\s*\/\s*/);
  const out = [];
  for (const part of parts) {
    const p = part.trim();
    if (!p) continue;
    if (out.length && /^[a-z]/.test(p)) {
      out[out.length - 1] = `${out[out.length - 1]} ${p}`;
    } else {
      out.push(p);
    }
  }
  return out;
}

function inferGemColor(curve, tags) {
  const c = String(curve?.color || "").toLowerCase();
  if (c === "str" || c === "dex" || c === "int") return c;
  const tagSet = new Set((tags || []).map((t) => String(t || "").toLowerCase()));
  if (tagSet.has("fire") || tagSet.has("slam") || tagSet.has("warcry") || tagSet.has("physical") || tagSet.has("melee")) {
    return "str";
  }
  if (tagSet.has("cold") || tagSet.has("lightning") || tagSet.has("spell") || tagSet.has("curse") || tagSet.has("minion")) {
    return "int";
  }
  if (tagSet.has("projectile") || tagSet.has("chaos") || tagSet.has("poison") || tagSet.has("bow") || tagSet.has("combo") || tagSet.has("critical")) {
    return "dex";
  }
  return "neutral";
}

function formatSupportsRequirement(desc, curve) {
  const d = String(desc || "").trim();
  const m = d.match(/^Supports\s+([^,.]+?)(?:,\s*(?:causing|granting|giving|making|allowing|increasing|reducing|preventing|but|and\s+causing|which\s+causes)|\.|$)/i);
  if (m && m[1]) {
    const txt = m[1].trim();
    if (txt.length >= 3 && txt.length <= 72) {
      return txt[0].toUpperCase() + txt.slice(1);
    }
  }
  const req = Array.isArray(curve?.requireSkillTypes) ? curve.requireSkillTypes : [];
  const cleanReq = req
    .filter((tok) => tok && !GEM_TIP_RPN_TOKENS.has(tok) && !/^SupportedBy|^SkillConsumes/i.test(tok))
    .map((tok) => tok.replace(/([a-z])([A-Z])/g, "$1 $2"));
  if (cleanReq.length) {
    return cleanReq.slice(0, 3).join(" / ") + " skills";
  }
  return "";
}

function synthesizeFallbackSupportLines(desc, supMeta) {
  const lines = [];
  const d = String(desc || "").replace(/\s+/g, " ").trim();
  if (d) {
    const sentences = d.split(/(?<=\.)\s+/).map((s) => s.trim()).filter(Boolean);
    for (const sent of sentences) {
      lines.push(sent);
    }
  }
  if (!lines.length && supMeta?.effects) {
    const e = supMeta.effects;
    if (e.moreAll) lines.push(`Supported Skills deal ${e.moreAll}% more Damage`);
    if (e.moreElemental) lines.push(`Supported Skills deal ${e.moreElemental}% more Elemental Damage`);
    if (e.morePhysical) lines.push(`Supported Skills deal ${e.morePhysical}% more Physical Damage`);
    if (e.moreMelee) lines.push(`Supported Skills deal ${e.moreMelee}% more Melee Damage`);
    if (e.moreAttackSpeed) lines.push(`Supported Skills have ${e.moreAttackSpeed}% more Attack Speed`);
    if (e.moreCastSpeed) lines.push(`Supported Skills have ${e.moreCastSpeed}% more Cast Speed`);
    if (e.extraCold) lines.push(`Supported Skills gain ${e.extraCold}% of Damage as Extra Cold Damage`);
    if (e.extraFire) lines.push(`Supported Skills gain ${e.extraFire}% of Damage as Extra Fire Damage`);
    if (e.extraLightning) lines.push(`Supported Skills gain ${e.extraLightning}% of Damage as Extra Lightning Damage`);
    if (e.extraChaos) lines.push(`Supported Skills gain ${e.extraChaos}% of Damage as Extra Chaos Damage`);
  }
  return lines;
}

function resolveGemTooltipData(gemName, kindHint = "") {
  const query = String(gemName || "").trim();
  if (!query) return null;
  const low = query.toLowerCase();
  const normHint = kindHint === "support" || kindHint === "active" ? kindHint : "";

  const curve =
    typeof AtlasEngine !== "undefined" && AtlasEngine.getGemCurve
      ? AtlasEngine.getGemCurve(query, normHint)
      : null;
  const supMeta =
    normHint !== "active" && typeof SupportAdvisor !== "undefined" && SupportAdvisor.getMetaByName
      ? SupportAdvisor.getMetaByName(query)
      : null;

  let gemRow = null;
  if (typeof G !== "undefined" && Array.isArray(G)) {
    if (normHint) {
      gemRow =
        G.find(
          (r) =>
            String(r?.[0] || "").toLowerCase() === low &&
            (normHint === "support") === (r[1] === "Support"),
        ) || null;
    }
    if (!gemRow) {
      gemRow = G.find((r) => String(r?.[0] || "").toLowerCase() === low) || null;
    }
  }

  if (!curve && !supMeta && !gemRow) return null;

  const kind =
    normHint ||
    (curve?.gemType === "support"
      ? "support"
      : gemRow?.[1] === "Support"
        ? "support"
        : supMeta && !gemRow
          ? "support"
          : "active");

  const displayName = curve?.name || gemRow?.[0] || supMeta?.name || query;
  const tier = Number(curve?.tier || supMeta?.tier || gemRow?.[3] || 0);
  const rawTags = [];
  if (kind === "support") rawTags.push("Support");
  else if (curve?.skillClass || (gemRow?.[1] && gemRow[1] !== "Support")) {
    rawTags.push(curve?.skillClass || gemRow[1]);
  }
  const tagSources = [
    ...(Array.isArray(curve?.tags) ? curve.tags : []),
    ...(Array.isArray(supMeta?.tags) ? supMeta.tags : []),
    ...String(gemRow?.[2] || "")
      .split(/,\s*/)
      .filter(Boolean),
  ];
  const seenTag = new Set(rawTags.map((t) => t.toLowerCase()));
  for (const tag of tagSources) {
    const clean = String(tag || "").trim();
    if (!clean) continue;
    const tl = clean.toLowerCase();
    if (seenTag.has(tl)) continue;
    seenTag.add(tl);
    rawTags.push(clean);
  }
  const isLineage = Boolean(supMeta?.isLineage || seenTag.has("lineage"));
  const color = inferGemColor(curve, rawTags);
  const description = String(curve?.description || gemRow?.[4] || supMeta?.desc || "").trim();

  const metaProps = [];
  let costMultiplier = null;
  let spiritCost = 0;
  let supportsText = "";

  if (kind === "support") {
    if (curve && Number.isFinite(Number(curve.costMultiplier))) {
      costMultiplier = Number(curve.costMultiplier);
    }
    if (curve && Number.isFinite(Number(curve.spiritCost))) {
      spiritCost = Number(curve.spiritCost);
    }
    if (costMultiplier == null && spiritCost === 0 && supMeta && SupportAdvisor?.getSupportCostInfo) {
      const ci = SupportAdvisor.getSupportCostInfo(supMeta);
      costMultiplier = ci.costMultiplier;
      spiritCost = ci.spiritCost;
    }
    if (spiritCost > 0) {
      metaProps.push({ label: "Reservation", value: `+${spiritCost} Spirit`, accent: "aug" });
    } else if (costMultiplier != null) {
      metaProps.push({
        label: "Cost Multiplier",
        value: `${costMultiplier}%`,
        accent: costMultiplier > 100 ? "aug" : "val",
      });
    }
    supportsText = formatSupportsRequirement(description, curve);
    if (supportsText) {
      metaProps.push({ label: "Supports", value: supportsText, accent: "val" });
    }
  } else {
    // Active skill properties (Spirit / Mana, Cooldown, Base Crit, Effectiveness, Weapon)
    if (curve && Number(curve.spiritCost) > 0) {
      spiritCost = Number(curve.spiritCost);
      metaProps.push({ label: "Reservation", value: `${spiritCost} Spirit`, accent: "aug" });
    } else if (curve?.levels) {
      const lv =
        typeof BuildEval !== "undefined" && typeof B !== "undefined" && B
          ? BuildEval.defaultGemLevel(B)
          : 13;
      const keys = Object.keys(curve.levels)
        .map(Number)
        .filter((k) => Number.isFinite(k) && curve.levels[k]?.manaCost != null)
        .sort((a, b) => a - b);
      if (keys.length) {
        let bestK = keys[0];
        for (const k of keys) if (k <= lv) bestK = k;
        const mana = Number(curve.levels[bestK]?.manaCost) || 0;
        if (mana > 0) metaProps.push({ label: "Mana Cost", value: `${mana} (Lv ${bestK})`, accent: "val" });
      }
    }
    if (curve && Number(curve.cooldown) > 0) {
      metaProps.push({ label: "Cooldown", value: `${curve.cooldown}s`, accent: "val" });
    }
    if (curve && Number(curve.baseCrit) > 0) {
      metaProps.push({ label: "Critical Hit Chance", value: `${curve.baseCrit}%`, accent: "val" });
    }
    if (curve && Number(curve.damageEffectiveness) > 0) {
      metaProps.push({
        label: "Attack Damage",
        value: `${Math.round(Number(curve.damageEffectiveness) * 100)}%`,
        accent: "val",
      });
    }
    if (Array.isArray(curve?.weaponTypes) && curve.weaponTypes.length) {
      metaProps.push({ label: "Requires", value: curve.weaponTypes.slice(0, 3).join(", "), accent: "val" });
    }
  }

  // Exact human-readable stat lines (never raw internal stat keys)
  let statLines = [];
  if (Array.isArray(curve?.statLines) && curve.statLines.length) {
    for (const s of curve.statLines) {
      if (!s || !s.text) continue;
      for (const line of cleanGemStatText(s.text)) {
        if (line && !statLines.includes(line)) statLines.push(line);
      }
    }
  }
  if (!statLines.length && Array.isArray(supMeta?.statLines) && supMeta.statLines.length) {
    for (const raw of supMeta.statLines) {
      for (const line of cleanGemStatText(raw)) {
        if (line && !statLines.includes(line)) statLines.push(line);
      }
    }
  }
  if (!statLines.length && kind === "support") {
    statLines = synthesizeFallbackSupportLines(description, supMeta);
  } else if (!statLines.length && description) {
    statLines = description
      .split(/(?<=\.)\s+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 4);
  }

  // Optional 1-line mechanical caveat / synergy note at bottom
  let note = "";
  if (supMeta?.downsides?.length) {
    note = supMeta.downsides[0];
  } else if (isLineage) {
    note = "Lineage Support — one copy by default, plus any additional copies granted";
  } else if (supMeta?.conflicts?.includes("consumesFreeze")) {
    note = "Payoff support — consumes Freeze on hit";
  } else if (supMeta?.conflicts?.includes("noAilments")) {
    note = "Cannot inflict Elemental Ailments";
  } else if (supMeta?.conflicts?.includes("noCrit")) {
    note = "Cannot deal Critical Hits";
  } else if (supMeta?.effects?.rageSpender) {
    const sp = supMeta.effects.rageSpender;
    note = sp.skipChance
      ? "Spends 10 Rage/use (30% chance to skip) — verify Rage sustain"
      : "Spends 10 Rage/use — bonus does not apply below 10 Rage";
  } else if (supMeta?.effects?.consumesCharge) {
    const chLbl = supMeta.effects.consumesCharge[0].toUpperCase() + supMeta.effects.consumesCharge.slice(1);
    note = `Consumes ${chLbl} Charges on use — requires a ${chLbl} Charge generator`;
  }

  return {
    name: displayName,
    kind,
    color,
    tier,
    isLineage,
    tags: rawTags.slice(0, 7),
    costMultiplier,
    spiritCost,
    supportsText,
    metaProps,
    statLines: (curve?.glory ? [curve.gloryCost ? "Requires " + curve.gloryCost + " Glory" :
      "Glory requirement varies by level", ...statLines] : statLines).slice(0, 7),
    description,
    note,
    hasCurve: Boolean(curve),
  };
}

function annotateGemTextSafe(text) {
  if (typeof AtlasGemTags !== "undefined" && typeof AtlasGemTags.annotateGemText === "function") {
    return AtlasGemTags.annotateGemText(text);
  }
  return esc(text);
}

function renderGemTooltipHtml(data) {
  if (!data) return "";
  const tierBadge = data.isLineage
    ? `<span class="gemTipTier isLineage">Lineage</span>`
    : data.tier > 0
      ? `<span class="gemTipTier">Tier ${data.tier}</span>`
      : data.kind === "active"
        ? `<span class="gemTipTier">Skill</span>`
        : "";
  const canonicalChipsHtml =
    typeof AtlasGemTags !== "undefined" &&
    AtlasGemTags.isReady &&
    AtlasGemTags.isReady() &&
    typeof AtlasGemTags.renderTagChipsHtml === "function"
      ? AtlasGemTags.renderTagChipsHtml(data.name, data.kind, {
          maxCount: 6,
          activeTag: typeof skillsTagFilter !== "undefined" ? skillsTagFilter : "",
          compact: true,
        })
      : "";
  const tagsHtml = canonicalChipsHtml
    ? `<div class="gemTipTagChips" role="group" aria-label="Canonical gem tags">${canonicalChipsHtml}</div>`
    : data.tags.length
      ? `<div class="gemTipTags">${esc(data.tags.join(", "))}</div>`
      : "";
  const propsHtml = data.metaProps.length
    ? `<div class="gemTipProps">` +
      data.metaProps
        .map((p) => {
          const valHtml =
            p.label === "Supports" || p.label === "Requires"
              ? annotateGemTextSafe(p.value)
              : esc(p.value);
          return `<div class="gemTipProp"><span class="gemTipPropLbl">${esc(p.label)}:</span> <span class="gemTipPropVal ${p.accent || "val"}">${valHtml}</span></div>`;
        })
        .join("") +
      `</div>`
    : "";
  const statsHtml = data.statLines.length
    ? `<div class="gemTipStats">` +
      data.statLines.map((l) => `<div class="gemTipStatLine">${annotateGemTextSafe(l)}</div>`).join("") +
      `</div>`
    : "";
  const noteHtml = data.note
    ? `<div class="gemTipNote">${annotateGemTextSafe(data.note)}</div>`
    : "";

  const bodySections = [tagsHtml, propsHtml, statsHtml].filter(Boolean);
  return (
    `<div class="gemTipCard gemColor-${esc(data.color || "neutral")}">` +
    `<div class="gemTipHead">` +
    `<div class="gemTipName">${esc(data.name)}</div>` +
    tierBadge +
    `</div>` +
    `<div class="gemTipBody">` +
    bodySections.join('<div class="gemTipDiv" aria-hidden="true"></div>') +
    noteHtml +
    `</div>` +
    `</div>`
  );
}

function modal(s, h, cls = "") {
  const dlg = $("dialog");
  dlg.className = cls || "";
  dlg.innerHTML =
    btn("×", "close", "", "close") + "<h2>" + esc(s) + "</h2>" + h;
  if (!dlg.open) dlg.showModal();
}
function renderCloudSyncSection() {
  if (typeof AtlasCloudSync === "undefined") return "";
  const ui = typeof cloudUi !== "undefined" ? cloudUi : {};
  const cfg = AtlasCloudSync.getConfig();
  const sess = cfg.configured ? AtlasCloudSync.getSession() : null;
  const st = AtlasCloudSync.getStatus();
  const buildCount = Array.isArray(db?.builds) ? db.builds.length : 0;

  const feedbackHtml =
    (ui.error ? `<div class="cloudMsg err">${esc(ui.error)}</div>` : "") +
    (ui.notice ? `<div class="cloudMsg ok">${esc(ui.notice)}</div>` : "");

  // State 1: Unconfigured (optional collapsible section — zero HUD clutter)
  if (!cfg.configured) {
    return (
      `<details id="cloudSyncPanel" class="cloudPanel"${ui.expanded ? " open" : ""}>` +
      `<summary class="cloudSummary">` +
      `<span class="cloudSummaryLeft"><span class="cloudDot off" aria-hidden="true"></span><span>Cloud Sync <small>(Optional)</small></span></span>` +
      `<span class="cloudSummaryTag">Connect free Supabase project</span>` +
      `</summary>` +
      `<div class="cloudBody">` +
      `<p class="cloudHint">Sync saved builds across PC, laptop &amp; phone for <b>$0</b> on your own Supabase Free project (no credit card). ` +
      `1) Create free project &rarr; 2) Run <code>supabase/schema.sql</code> &rarr; 3) Paste Project URL + Public Anon Key. ` +
      `Guide: <code>docs/CLOUD-SYNC.md</code>.</p>` +
      `<div class="cloudFields">` +
      `<label><span>Project URL</span><input id="cloudUrlInput" type="url" placeholder="https://your-project.supabase.co" value="${esc(ui.urlDraft || "")}" autocomplete="off" /></label>` +
      `<label><span>Public Anon Key <small>(never service_role)</small></span><input id="cloudAnonInput" type="text" placeholder="eyJ... (public anon key)" value="${esc(ui.anonDraft || "")}" autocomplete="off" /></label>` +
      `</div>` +
      `<div class="cloudRow">` +
      btn("Save & Connect", "cloudSaveConfig", "", "gold") +
      `<span class="cloudSubNote">Instant #build= share links work forever without Supabase.</span>` +
      `</div>` +
      feedbackHtml +
      `</div>` +
      `</details>`
    );
  }

  // State 2: Configured & Signed Out
  if (!sess) {
    const oauthBtns = (cfg.oauthProviders || [])
      .map((p) => {
        const label = p === "github" ? "Continue with GitHub" : "Continue with Discord";
        return btn(label, "cloudOAuth", p, "cloudOAuthBtn");
      })
      .join("");
    return (
      `<div id="cloudSyncPanel" class="cloudCard">` +
      `<div class="cloudHead">` +
      `<span class="cloudSummaryLeft"><span class="cloudDot ready" aria-hidden="true"></span><b>Cloud Sync</b><small>Sign in to sync across PC &amp; phone</small></span>` +
      (cfg.source === "local"
        ? `<span class="cloudHeadBtns">${btn(ui.editingConfig ? "Cancel" : "Project", "cloudEditConfig", "", "mini")}${btn("Disconnect", "cloudClearConfig", "", "mini")}</span>`
        : `<span class="cloudBadge">Pre-configured</span>`) +
      `</div>` +
      (ui.editingConfig && cfg.source === "local"
        ? `<div class="cloudFields">` +
          `<label>Project URL<input id="cloudUrlInput" type="url" value="${esc(ui.urlDraft || cfg.supabaseUrl)}" autocomplete="off" /></label>` +
          `<label>Public Anon Key<input id="cloudAnonInput" type="text" value="${esc(ui.anonDraft || cfg.supabaseAnonKey)}" autocomplete="off" /></label>` +
          `<div class="cloudRow">${btn("Save project", "cloudSaveConfig", "", "gold")}</div>` +
          `</div>`
        : `<div class="cloudAuthRow">` +
          `<input id="cloudEmailInput" type="email" placeholder="you@example.com" value="${esc(ui.emailDraft || "")}" aria-label="Email for Magic Link" />` +
          btn(ui.busy ? "Sending…" : "Send magic link", "cloudSendMagicLink", "", "gold") +
          `</div>` +
          (oauthBtns ? `<div class="cloudOAuthRow">${oauthBtns}</div>` : "")) +
      feedbackHtml +
      `</div>`
    );
  }

  // State 3: Signed In
  let statusText = `Cloud synced · ${buildCount} build${buildCount === 1 ? "" : "s"}`;
  let dotCls = "on";
  if (st.state === "syncing" || ui.busy) {
    statusText = "Syncing with cloud…";
    dotCls = "syncing";
  } else if (st.state === "offline") {
    statusText = st.pendingCount
      ? `Offline · ${st.pendingCount} queued`
      : "Offline · saved locally";
    dotCls = "warn";
  } else if (st.state === "paused") {
    statusText = st.pendingCount
      ? `Supabase paused · ${st.pendingCount} queued`
      : "Supabase paused · local safe";
    dotCls = "warn";
  } else if (st.pendingCount > 0) {
    statusText = `Syncing · ${st.pendingCount} pending`;
    dotCls = "ready";
  }

  return (
    `<div id="cloudSyncPanel" class="cloudCard signedIn">` +
    `<div class="cloudHead">` +
    `<span class="cloudEmailBadge"><span class="cloudDot ${dotCls}" aria-hidden="true"></span>${esc(sess.user?.email || "Cloud account")}</span>` +
    `<span class="cloudReceipt">${esc(statusText)}</span>` +
    `</div>` +
    `<div class="cloudRow">` +
    btn(ui.busy ? "Syncing…" : "Sync now", "cloudSyncNow", "", "gold") +
    btn("Sign out", "cloudSignOut") +
    (cfg.source === "local" ? btn("Disconnect", "cloudClearConfig", "", "mini") : "") +
    `</div>` +
    feedbackHtml +
    `</div>`
  );
}

function builds() {
  const isShared = typeof sharedPreview !== "undefined" && Boolean(sharedPreview);
  const previewNotice = isShared
    ? `<div class="buildsPreviewNote">` +
      `<span>Previewing shared build: <b>${esc(sharedPreview.name || B?.name || "Shared Build")}</b> (not saved yet)</span>` +
      btn("Save to My Builds", "saveSharedBuild", "", "gold mini") +
      `</div>`
    : "";

  modal(
    "My builds",
    `<p class="buildsSub">Saved locally in this browser (0ms offline). Use <b>Share</b> for instant zero-backend links, or enable optional free Cloud Sync below.</p>` +
      previewNotice +
      `<div class="buildsList">` +
      db.builds
        .map(
          (b, i) =>
            `<div class="row${!isShared && i === db.index ? " activeBuild" : ""}">` +
            btn(
              esc(b.name) +
                "<small>" +
                esc(b.asc || b.cls) +
                (b.level ? " · Lv " + b.level : "") +
                " · " +
                b.ids.length +
                " points</small>",
              "load",
              i,
              "wide",
            ) +
            btn("Share", "shareBuild", i, "shareRowBtn") +
            btn("Clone", "clone", i) +
            (db.builds.length > 1 ? btn("Delete", "delete", i) : "") +
            "</div>",
        )
        .join("") +
      `</div>` +
      "<div class=actions>" +
      btn("New build", "new", "", "gold") +
      btn("Share link", "shareCurrent") +
      btn("Import", "import") +
      btn("Export", "export") +
      btn("Restore wolf as copy", "wolf") +
      btn("Help & credits", "help") +
      "</div>" +
      renderCloudSyncSection(),
    "buildsDlg",
  );
  const panel = $("#cloudSyncPanel");
  if (panel && panel.tagName === "DETAILS" && typeof cloudUi !== "undefined") {
    panel.addEventListener("toggle", () => {
      cloudUi.expanded = panel.open;
    });
  }
}
function edit(fresh) {
  modal(
    fresh ? "New build" : "Edit build",
    input("Build name", "title", fresh ? "New build" : B.name) +
      select("Class", "cls", Object.keys(T.classes), B.cls) +
      select(
        "Ascendancy",
        "asc",
        B.asc ? T.classes[B.cls] : ["", ...T.classes[B.cls]],
        B.asc,
      ) +
      input("Passive point target", "budget", B.budget, "number") +
      "<p>Changing class resets the tree. Switching ascendancy clears ascendancy points.</p>" +
      btn("Save build", fresh ? "create" : "editSave", "", "gold"),
  );
  $("#cls").onchange = () =>
    ($("#asc").innerHTML = options(T.classes[$("#cls").value]));
}
function stats(b) {
  let totals = {},
    special = [];
  for (let i of b.ids) {
    let n = N[i],
      d = n.v[b.cls] || n.d;
    for (let s of d[1]) {
      let m = s.match(/^\+?(\d+(?:\.\d+)?)(%?) (.+)$/);
      if (
        !m ||
        /while |per |if |against |when |recently|for each|within|every /i.test(
          s,
        )
      ) {
        special.push([s, i]);
        continue;
      }
      let key = m[2] + " " + m[3];
      totals[key] = (totals[key] || 0) + Number(m[1]);
    }
  }
  return { totals, special };
}
const statsUI = {
  tab: "totals",
  source: "tree",
  set: "I",
  skillIdx: "auto",
  gemLevel: null,
  compareTarget: "auto",
  changesOnly: false,
  includeConditional: false,
  category: "all",
  search: "",
  splitOverrides: {},
  contextDrawerOpen: false,
  contextUnmodShowAll: false,
};
const skillsUI = {
  tab: "gems",
};

function resolveStatsSkillSelection(build, ui) {
  const skills = Array.isArray(build?.skills) ? build.skills : [];
  if (!skills.length) return 0;
  const ps =
    typeof BuildEval !== "undefined" && BuildEval.getPlaystyle
      ? BuildEval.getPlaystyle(build)
      : null;
  const rotLen = (ps?.rotation || []).filter(
    (r) => r && r.weight > 0 && r.skillIdx >= 0 && r.skillIdx < skills.length,
  ).length;
  const raw = ui?.skillIdx;
  if (raw === "rotation") return rotLen >= 2 ? "rotation" : ps?.rotation?.[0]?.skillIdx ?? 0;
  if (raw === "auto" || raw == null) {
    if (rotLen >= 2) return "rotation";
    return ps?.rotation?.[0]?.skillIdx ?? 0;
  }
  const n = Number(raw);
  if (Number.isInteger(n) && n >= 0 && n < skills.length) return n;
  return rotLen >= 2 ? "rotation" : 0;
}

function fmtSigned(v, suffix = "") {
  const n = Number(v || 0);
  if (Math.abs(n) < 0.005) return "0" + suffix;
  return (n > 0 ? "+" : "") + Number(n.toFixed(2)) + suffix;
}

function fmtVal(v, suffix = "") {
  const n = Number(v || 0);
  return Number(n.toFixed(2)) + suffix;
}

function fmtNum(v) {
  const n = Number(v || 0);
  if (Math.abs(n) >= 100) return Math.round(n).toLocaleString("en-US");
  return Number(n.toFixed(1)).toLocaleString("en-US");
}

function fmtSignedNum(v) {
  const n = Number(v || 0);
  if (Math.abs(n) < 0.5) return "0";
  return (n > 0 ? "+" : "−") + Math.round(Math.abs(n)).toLocaleString("en-US");
}

function fmtTotalVal(v, suffix = "") {
  const n = Number(v || 0);
  if (Math.abs(n) < 0.005) return "0" + suffix;
  return (n > 0 ? "+" : "") + Number(n.toFixed(2)) + suffix;
}

function renderTotalsSourcesHtml(sources, unit, heading = "") {
  if (!sources || !sources.length) return "";
  // Group identical small passive nodes only if same nodeId isn't duplicated; keep each node clickable
  const rowsHtml = sources
    .map((s) => {
      const kindTag =
        s.kind === "key"
          ? '<span class="srcTag ks">Keystone</span>'
          : s.kind === "big"
            ? '<span class="srcTag not">Notable</span>'
            : s.asc
              ? '<span class="srcTag asc">Asc</span>'
              : s.source === "gear"
                ? '<span class="srcTag gear">Gear</span>'
                : "";
      const valStr =
        s.value != null
          ? `<b class="srcVal">${fmtTotalVal(s.value, unit)}</b>`
          : "";
      const inner =
        `<span class="srcMain">${kindTag}<span class="srcName">${esc(s.label)}</span>` +
        `<small class="srcLine">${esc(s.text)}</small></span>${valStr}`;
      return s.nodeId != null
        ? `<button class="totSrcBtn" data-a="node" data-v="${esc(s.nodeId)}" title="Pan to ${esc(s.label)} on passive tree">${inner}</button>`
        : `<div class="totSrcRow">${inner}</div>`;
    })
    .join("");
  return (
    (heading ? `<div class="totSrcHead">${esc(heading)}</div>` : "") +
    `<div class="totSrcList">${rowsHtml}</div>`
  );
}

const CTX_KIND_LABELS = {
  hit_count: "Hit count",
  more_multiplier: "More ×",
  uptime_override: "Uptime",
  flat_added: "Flat DPS",
  ailment_magnitude: "Ailment ×",
};

const CTX_UNMOD_CAT_LABELS = {
  trigger: "Trigger",
  overlap_shotgun: "Overlap",
  aftershock: "Aftershock",
  conversion: "Conversion",
  conditional_buff: "Buff",
  unique_mechanic: "Unique",
  other: "Mechanic",
};

function computeStatsContextEval(build, totals) {
  if (!build) return null;
  const modIr =
    typeof AtlasModIR !== "undefined" && AtlasModIR
      ? AtlasModIR
      : typeof AtlasEngine !== "undefined" && AtlasEngine.getModIR
        ? AtlasEngine.getModIR()
        : null;
  if (!modIr) return null;
  let buildIR = null;
  try {
    if (typeof AtlasEngine !== "undefined" && AtlasEngine.compileBuildIR) {
      buildIR = AtlasEngine.compileBuildIR(build);
    } else if (typeof modIr.compileBuildIR === "function") {
      buildIR = modIr.compileBuildIR(build, {
        tree: typeof T !== "undefined" ? T : null,
      });
    }
  } catch {
    return null;
  }
  if (!buildIR) return null;
  const off = totals?.offenseSummary || null;
  const df = totals?.defences || null;
  const breakdown = Array.isArray(off?.breakdown) ? off.breakdown : [];
  const totalWeight = breakdown.reduce((s, b) => s + (Number(b?.weight) || 0), 0);
  let aoeSum = 0;
  for (const list of [buildIR.passives, buildIR.items, buildIR.skills]) {
    for (const ent of list || []) {
      for (const eff of ent.effects || []) {
        if (eff.stat === "aoe" && typeof eff.value === "number" && Number.isFinite(eff.value)) {
          aoeSum += eff.value;
        }
      }
    }
  }
  const evalView = {
    dps: Number(off?.dps) || 0,
    ehp: Number(df?.ehp) || 0,
    skill: off?.label || "",
    skills: breakdown.map((b) => ({
      name: b.name,
      weight: Number(b.weight) || 0,
      share: totalWeight > 0 ? (Number(b.weight) || 0) / totalWeight : undefined,
      dps: Number(b.dps) || 0,
    })),
    offence: {
      dps: Number(off?.dps) || 0,
      hitDps: Number(off?.hitDps) || 0,
      hitsPerSec: Number(off?.buckets?.aps) || 0,
    },
    defences: { ehp: Number(df?.ehp) || 0 },
    stats: {
      aoe: 100 + aoeSum,
      attackSpeed: Number(off?.buckets?.aps) || 0,
      dps: Number(off?.dps) || 0,
      ehp: Number(df?.ehp) || 0,
    },
  };
  const assumptions = Array.isArray(build.contextAssumptions) ? build.contextAssumptions : [];
  const proj = modIr.evaluateContextAssumptions(buildIR, evalView, assumptions);
  const staleDetailsByIdx = assumptions.map((a) => {
    try {
      return modIr.checkAssumptionStaleness(a, buildIR, evalView);
    } catch {
      return { stale: false, reasons: [], details: [] };
    }
  });
  return {
    ...proj,
    assumptions,
    unmodeled: buildIR.unmodeled || [],
    staleDetailsByIdx,
    evalStats: evalView.stats,
    bounds: modIr.ASSUMPTION_BOUNDS || {},
  };
}

function renderContextAdjustmentsHtml(build, totals, ui) {
  const ctx = computeStatsContextEval(build, totals);
  if (!ctx) return { stripHtml: "", drawerHtml: "", ctx: null };
  const assumptions = ctx.assumptions;
  const unmodeled = ctx.unmodeled;
  if (!assumptions.length && !unmodeled.length) {
    return { stripHtml: "", drawerHtml: "", ctx };
  }

  const cd = ctx.contextDelta;
  const comb = ctx.combined;
  const isOpen = Boolean(ui?.contextDrawerOpen);
  const deltaTone =
    cd.dpsExpected > 0.5 ? "pos" : cd.dpsExpected < -0.5 ? "neg" : "muted";

  let stripLeftHtml = "";
  if (assumptions.length > 0) {
    const countSub =
      `${cd.activeCount} active` +
      (cd.staleCount > 0 ? ` · <em class="ctxStaleCount">${cd.staleCount} stale</em>` : "");
    stripLeftHtml =
      `<div class="ctxStripMain">` +
      `<span class="ctxStripLabel">Context Adjustments (${countSub}):</span>` +
      `<b class="ctxStripVal ${deltaTone}">${esc(fmtSignedNum(cd.dpsExpected))} est.</b>` +
      `<span class="ctxStripRange">(${esc(fmtSignedNum(cd.dpsLow))} – ${esc(fmtSignedNum(cd.dpsHigh))})</span>` +
      `<span class="ctxStripDot" aria-hidden="true">·</span>` +
      `<span class="ctxStripComb">Combined est: <b>${fmtNum(comb.dpsExpected)}</b></span>` +
      `</div>`;
  } else {
    stripLeftHtml =
      `<div class="ctxStripMain">` +
      `<span class="ctxStripLabel muted">Context Adjustments:</span>` +
      `<span class="ctxStripRange">None active · Verified Engine only</span>` +
      `</div>`;
  }

  const unmodPillHtml =
    unmodeled.length > 0
      ? `<button class="ctxUnmodPill" type="button" data-a="openContextDrawer" title="Inspect detected unmodeled mechanics (0 tokens)">⚠ ${unmodeled.length} unmodeled mechanic${unmodeled.length === 1 ? "" : "s"}</button>`
      : "";
  const inspectBtnHtml =
    `<button class="ghostAct ctxInspectBtn${isOpen ? " on" : ""}" type="button" data-a="toggleContextDrawer" aria-expanded="${isOpen ? "true" : "false"}">${isOpen ? "Hide ▴" : "Inspect / Edit ▾"}</button>`;

  const stripHtml =
    `<div class="totalsContextStrip" aria-label="Context adjustments and unmodeled mechanics">` +
    stripLeftHtml +
    `<div class="ctxStripActs">${unmodPillHtml}${inspectBtnHtml}</div>` +
    `</div>`;

  if (!isOpen) {
    return { stripHtml, drawerHtml: "", ctx };
  }

  const fmtStep = (kind) =>
    kind === "flat_added" ? "50" : kind === "uptime_override" ? "0.05" : "0.05";

  const cardsHtml = assumptions.length
    ? assumptions
        .map((a, idx) => {
          const per = cd.perAssumption[idx] || {};
          const staleInfo = ctx.staleDetailsByIdx[idx] || { stale: false, reasons: [], details: [] };
          const isStale = Boolean(per.stale || staleInfo.stale);
          const isEnabled = a.enabled !== false;
          const kindLbl = CTX_KIND_LABELS[a.kind] || a.kind || "Adjustment";
          const authorRaw = String(a.author || "user").toLowerCase();
          const authorLbl = authorRaw === "agent" ? "Agent" : "User";
          const authorCls = authorRaw === "agent" ? "agent" : "user";
          const bnd = ctx.bounds[a.kind] || { min: 0, max: 1000 };
          const step = fmtStep(a.kind);
          const verifiedBase = ctx.verified.dps || 0;
          const pctExp = verifiedBase > 0 ? (per.dpsExpected / verifiedBase) * 100 : 0;
          const staleReasons = (per.staleReasons?.length ? per.staleReasons : staleInfo.reasons) || [];
          const staleText = (staleInfo.details || []).join(" ") || staleReasons.join(", ");

          let deltaHtml;
          if (isStale) {
            deltaHtml = `<span class="ctxCardDelta isStale" data-ctx-delta="${idx}">Excluded (stale)</span>`;
          } else if (!isEnabled) {
            deltaHtml = `<span class="ctxCardDelta isOff" data-ctx-delta="${idx}">Off</span>`;
          } else {
            const cls = per.dpsExpected > 0.5 ? "pos" : per.dpsExpected < -0.5 ? "neg" : "";
            deltaHtml =
              `<span class="ctxCardDelta ${cls}" data-ctx-delta="${idx}">` +
              `<b>${esc(fmtSignedNum(per.dpsExpected))} DPS</b>` +
              `<em class="ctxDeltaPct">(${esc(fmtSigned(pctExp, "%"))})</em>` +
              `</span>`;
          }

          return (
            `<article class="ctxAssumpCard${isStale ? " isStale" : ""}${!isEnabled ? " isOff" : ""}" data-ctx-card="${idx}">` +
            `<div class="ctxCardTop">` +
            `<label class="ctxToggleWrap" title="${isEnabled ? "Disable assumption" : "Enable assumption"}">` +
            `<input type="checkbox" class="ctxEnableChk" data-ctx-toggle="${idx}" ${isEnabled ? "checked" : ""}>` +
            `</label>` +
            `<div class="ctxCardMeta">` +
            `<b class="ctxCardName">${esc(a.label || "Context adjustment")}</b>` +
            (a.sourceName ? `<span class="ctxSourcePill">${esc(a.sourceName)}</span>` : "") +
            `<span class="ctxKindBadge">${esc(kindLbl)}</span>` +
            `<span class="ctxAuthorBadge ${authorCls}">${esc(authorLbl)}</span>` +
            (isStale
              ? `<span class="ctxStaleBadge" title="${esc(staleText)}">STALE</span>`
              : "") +
            `</div>` +
            `<button class="ctxRemBtn" type="button" data-a="removeContextAssumption" data-v="${idx}" title="Remove assumption" aria-label="Remove ${esc(a.label || "assumption")}">×</button>` +
            `</div>` +
            `<div class="ctxCardRow">` +
            `<div class="ctxRangeInputs">` +
            `<label class="ctxNumField"><span>Low</span><input type="number" step="${step}" min="${bnd.min}" max="${bnd.max}" value="${esc(a.low)}" data-ctx-idx="${idx}" data-ctx-field="low"></label>` +
            `<label class="ctxNumField"><span>Expected</span><input type="number" step="${step}" min="${bnd.min}" max="${bnd.max}" value="${esc(a.expected)}" data-ctx-idx="${idx}" data-ctx-field="expected"></label>` +
            `<label class="ctxNumField"><span>High</span><input type="number" step="${step}" min="${bnd.min}" max="${bnd.max}" value="${esc(a.high)}" data-ctx-idx="${idx}" data-ctx-field="high"></label>` +
            `</div>` +
            deltaHtml +
            `</div>` +
            (a.reason ? `<div class="ctxCardReason">${esc(a.reason)}</div>` : "") +
            (isStale
              ? `<div class="ctxStaleLine">⚠ Stale (${esc(staleReasons.join(", "))}): ${esc(staleText)}</div>`
              : "") +
            `</article>`
          );
        })
        .join("")
    : `<p class="ctxEmptyHint">No active Context Adjustments yet. Use <b>+ Add knob</b> below on any detected unmodeled mechanic, or accept an Agent proposal.</p>`;

  const optInReady = Boolean(ctx.optInOptimizerReady);
  const optInChecked = Boolean(build.includeContextInOptimizer) && optInReady;
  const optInHint = optInChecked
    ? `<span class="ctxOptInPill on">Active in Pathing &amp; Node Finder</span>`
    : cd.staleCount > 0
      ? `<span class="ctxOptInHint warn">Disabled while ${cd.staleCount} assumption${cd.staleCount === 1 ? " is" : "s are"} stale</span>`
      : cd.activeCount === 0
        ? `<span class="ctxOptInHint">Default OFF · enable an assumption to opt in</span>`
        : `<span class="ctxOptInHint">Default OFF · Verified Engine only</span>`;

  const optInBarHtml =
    `<div class="ctxOptInBar">` +
    `<label class="ctxOptInLabel${!optInReady ? " isDisabled" : ""}">` +
    `<input id="ctxOptInToggle" type="checkbox" ${optInChecked ? "checked" : ""} ${!optInReady ? "disabled" : ""}>` +
    `<span>Include approved adjustments in Pathing / Node Finder</span>` +
    `</label>` +
    optInHint +
    `</div>`;

  // Detected Unmodeled Mechanics list (0 tokens)
  const existingKeys = new Set(
    assumptions.map((a) => `${String(a.sourceName || "").toLowerCase()}|${String(a.sourceLine || a.label || "").toLowerCase()}`),
  );
  const maxShow = ui?.contextUnmodShowAll ? unmodeled.length : Math.min(12, unmodeled.length);
  const unmodRowsHtml = unmodeled.length
    ? unmodeled
        .slice(0, maxShow)
        .map((u, uIdx) => {
          const catLbl = CTX_UNMOD_CAT_LABELS[u.category] || u.category || "Mechanic";
          const knob = u.suggestedKnob || { kind: "more_multiplier", label: u.sourceName, defaultRange: [1.05, 1.15, 1.25] };
          const kLbl = CTX_KIND_LABELS[knob.kind] || knob.kind;
          const rng = Array.isArray(knob.defaultRange) ? knob.defaultRange : [1.05, 1.15, 1.25];
          const k1 = `${String(u.sourceName || "").toLowerCase()}|${String(u.line || "").toLowerCase()}`;
          const k2 = `${String(u.sourceName || "").toLowerCase()}|${String(knob.label || "").toLowerCase()}`;
          const alreadyAdded = existingKeys.has(k1) || existingKeys.has(k2);
          return (
            `<div class="ctxUnmodRow">` +
            `<div class="ctxUnmodInfo">` +
            `<div class="ctxUnmodHead">` +
            `<span class="ctxSrcType">${esc(u.sourceType || "mod")}</span>` +
            `<b>${esc(u.sourceName || "Source")}</b>` +
            `<span class="ctxCatPill">${esc(catLbl)}</span>` +
            `<span class="ctxKnobHint">${esc(kLbl)}: ${esc(rng[0])}–${esc(rng[2])}</span>` +
            `</div>` +
            `<div class="ctxUnmodLine">${esc(u.line)}</div>` +
            `</div>` +
            (alreadyAdded
              ? `<span class="ctxAddedTag">Added ✓</span>`
              : `<button class="ghostAct accent ctxAddKnobBtn" type="button" data-a="addUnmodeledKnob" data-v="${uIdx}" title="Create editable Context Adjustment from this mechanic">+ Add knob</button>`) +
            `</div>`
          );
        })
        .join("")
    : `<p class="ctxEmptyHint">No unmodeled mechanics detected on current passives, gear, or supports.</p>`;

  const showAllBtnHtml =
    unmodeled.length > 12
      ? `<button class="ghostAct ctxShowAllBtn" type="button" data-a="toggleContextUnmodAll">${ui?.contextUnmodShowAll ? "Show top 12" : `Show all ${unmodeled.length} detected`}</button>`
      : "";

  const drawerHtml =
    `<section id="contextAdjustmentsDrawer" class="ctxDrawer" aria-label="Context Adjustments and Unmodeled Mechanics">` +
    `<div class="ctxDrawerHead">` +
    `<div><small>CONTEXT ADJUSTMENTS &amp; UNMODELED MECHANICS</small>` +
    `<span class="ctxDrawerSub">Strictly separate from Verified Engine DPS · 0 LLM tokens · live 60fps</span></div>` +
    `<button class="ctxRemBtn" type="button" data-a="toggleContextDrawer" title="Collapse drawer" aria-label="Collapse Context Adjustments">×</button>` +
    `</div>` +
    `<div class="ctxAssumpList">${cardsHtml}</div>` +
    optInBarHtml +
    `<div class="ctxUnmodSec">` +
    `<div class="ctxUnmodSecHead"><small>DETECTED UNMODELED (${unmodeled.length} · 0 TOKENS)</small>${showAllBtnHtml}</div>` +
    `<div class="ctxUnmodList">${unmodRowsHtml}</div>` +
    `</div>` +
    `</section>`;

  return { stripHtml, drawerHtml, ctx };
}

// PR #38: Quiet 3-State Defence Receipt Pill, Hover Comparison Card & Click-to-Override Popover
let _receiptPopoverState = null;

function shortenReceiptWeaponName(name, maxLen = 20) {
  const s = String(name || "").trim();
  if (!s) return "Unarmed";
  if (s.length <= maxLen) return s;
  return s.slice(0, maxLen - 1).trimEnd() + "…";
}

function isReceiptPopoverOpen() {
  const el = typeof document !== "undefined" ? document.getElementById("receiptPopover") : null;
  return Boolean(el && !el.hidden);
}

function hideReceiptHoverCard() {
  const hc = typeof document !== "undefined" ? document.getElementById("receiptHoverCard") : null;
  if (hc) {
    hc.hidden = true;
    hc.innerHTML = "";
  }
}

function closeReceiptPopover() {
  _receiptPopoverState = null;
  const pop = typeof document !== "undefined" ? document.getElementById("receiptPopover") : null;
  if (pop) {
    pop.hidden = true;
    pop.innerHTML = "";
  }
  if (typeof document !== "undefined") {
    document.querySelectorAll("[data-receipt-trigger]").forEach((btnEl) => {
      btnEl.setAttribute("aria-expanded", "false");
    });
  }
}

function positionClampedOverlay(el, anchorRect) {
  if (!el || !anchorRect || typeof window === "undefined") return;
  const vw = window.innerWidth || 1280;
  const vh = window.innerHeight || 800;
  const pad = 8;
  el.style.left = "0px";
  el.style.top = "0px";
  const r = el.getBoundingClientRect();
  const w = r.width || 340;
  const h = r.height || 220;
  let left = anchorRect.left;
  if (left + w > vw - pad) left = vw - w - pad;
  if (left < pad) left = pad;
  let top = anchorRect.bottom + 6;
  if (top + h > vh - pad) {
    const above = anchorRect.top - h - 6;
    top = above >= pad ? above : Math.max(pad, vh - h - pad);
  }
  el.style.left = `${Math.round(left)}px`;
  el.style.top = `${Math.round(top)}px`;
}

function renderReceiptComparisonHtml(receipt, includeOverrides = false) {
  if (!receipt) return "";
  const s1 = receipt.allSets?.I || {
    set: "I",
    sharePct: 100,
    weaponName: "Weapon I",
    offhandName: "",
    ehp: 0,
    maxHitMin: 0,
    weakestType: "phys",
    blockPct: 0,
    spiritReserved: 0,
    spiritTotal: 100,
  };
  const s2 = receipt.allSets?.II || {
    set: "II",
    sharePct: 0,
    weaponName: "Weapon II",
    offhandName: "",
    ehp: 0,
    maxHitMin: 0,
    weakestType: "phys",
    blockPct: 0,
    spiritReserved: 0,
    spiritTotal: 100,
  };
  const used = receipt.defenceSetUsed || "I";
  const autoSet = receipt.autoDefenceSet || receipt.dominantSet || "I";
  const isManual = receipt.defenceSource === "manual";
  const shortTypeMap = { phys: "Phys", physical: "Phys", fire: "Fire", cold: "Cold", lightning: "Light", chaos: "Chaos" };
  const fmtMh = (s) => {
    const v = s.maxHitMin;
    if (v === Infinity) return "Immune";
    const t = shortTypeMap[String(s.weakestType || "phys").toLowerCase()] || "Phys";
    return `${fmtNum(v)} (${t})`;
  };
  const colHtml = (s) => {
    const isAct = used === s.set;
    const wepTxt = s.offhandName
      ? `${shortenReceiptWeaponName(s.weaponName, 16)} + ${shortenReceiptWeaponName(s.offhandName, 12)}`
      : shortenReceiptWeaponName(s.weaponName, 22);
    return (
      `<div class="rpCol${isAct ? " active" : ""}">` +
      `<div class="rpColHead"><span>Set ${s.set}${isAct ? " ●" : ""}</span><span class="rpColShare">${Math.round(s.sharePct || 0)}% rot</span></div>` +
      `<div class="rpRow"><span>Weapon</span><b title="${esc(s.weaponName + (s.offhandName ? " + " + s.offhandName : ""))}">${esc(wepTxt)}</b></div>` +
      `<div class="rpRow"><span>EHP</span><b>${fmtNum(s.ehp || 0)}</b></div>` +
      `<div class="rpRow"><span>Weakest Hit</span><b>${esc(fmtMh(s))}</b></div>` +
      `<div class="rpRow"><span>Block</span><b>${Number(s.blockPct || 0)}%</b></div>` +
      `<div class="rpRow"><span>Spirit</span><b>${s.spiritReserved || 0}/${s.spiritTotal ?? 100}</b></div>` +
      `</div>`
    );
  };

  const warnParts = [];
  if (receipt.mixedSetWarning) warnParts.push(receipt.mixedSetWarning);
  for (const v of receipt.invariants?.violations || []) {
    if (v && v.message) warnParts.push(v.message);
  }
  const warnHtml = warnParts.length
    ? `<div class="rpWarnBanner">⚠ ${esc(warnParts.join(" · "))}</div>`
    : "";

  const crossBuffs = Array.isArray(receipt.crossSetBuffs) ? receipt.crossSetBuffs : [];
  const crossHtml = crossBuffs.length
    ? `<div class="rpCrossNote">Cross-set buffs: ${esc(crossBuffs.map((b) => `${b.name} (Set ${b.sourceSet} → Set ${b.targetSet})`).join(", "))}</div>`
    : "";

  const autoWep = autoSet === "II" ? shortenReceiptWeaponName(s2.weaponName, 18) : shortenReceiptWeaponName(s1.weaponName, 18);
  const w1Short = shortenReceiptWeaponName(s1.weaponName, 20);
  const w2Short = shortenReceiptWeaponName(s2.weaponName, 20);

  const optsHtml = includeOverrides
    ? `<div class="rpOpts" role="menu" aria-label="Defence Weapon Set override">` +
      `<button class="rpOptBtn${!isManual ? " on" : ""}" type="button" data-rp-override="auto">` +
      `<span>Auto (Dominant: Set ${autoSet} · ${esc(autoWep)})</span>` +
      `<span class="rpOptTag">${isManual ? "Reset to Auto" : "Active"}</span>` +
      `</button>` +
      `<button class="rpOptBtn${isManual && used === "I" ? " on" : ""}" type="button" data-rp-override="I">` +
      `<span>Force Set I (${esc(w1Short)})</span>` +
      `<span class="rpOptTag">${isManual && used === "I" ? "Manual" : "Set I"}</span>` +
      `</button>` +
      `<button class="rpOptBtn${isManual && used === "II" ? " on" : ""}" type="button" data-rp-override="II">` +
      `<span>Force Set II (${esc(w2Short)})</span>` +
      `<span class="rpOptTag">${isManual && used === "II" ? "Manual" : "Set II"}</span>` +
      `</button>` +
      `</div>`
    : "";

  return (
    `<div class="rpPopHead">` +
    `<small>DEFENCE SET RECEIPT</small>` +
    `<span class="rpPopState${isManual ? " manual" : ""}">${isManual ? `Manual · Set ${used}` : `Auto · Dominant Set ${autoSet}`}</span>` +
    `</div>` +
    warnHtml +
    crossHtml +
    `<div class="rpCmpGrid">${colHtml(s1)}${colHtml(s2)}</div>` +
    optsHtml
  );
}

function showReceiptHoverCard(anchorEl, receipt) {
  if (!anchorEl || !receipt || typeof document === "undefined") return;
  if (isReceiptPopoverOpen()) return;
  let hc = document.getElementById("receiptHoverCard");
  if (!hc) {
    hc = document.createElement("div");
    hc.id = "receiptHoverCard";
    hc.className = "receiptHoverCard";
    hc.setAttribute("role", "tooltip");
    document.body.appendChild(hc);
  }
  hc.innerHTML = renderReceiptComparisonHtml(receipt, false);
  hc.hidden = false;
  positionClampedOverlay(hc, anchorEl.getBoundingClientRect());
}

function openReceiptPopover(anchorEl, receipt, onSelectOverride) {
  if (!anchorEl || !receipt || typeof document === "undefined") return;
  hideReceiptHoverCard();
  let pop = document.getElementById("receiptPopover");
  if (!pop) {
    pop = document.createElement("div");
    pop.id = "receiptPopover";
    pop.className = "receiptPopover";
    pop.setAttribute("role", "dialog");
    pop.setAttribute("aria-label", "Defence Weapon Set Receipt and Override");
    document.body.appendChild(pop);
  }
  if (!pop.hidden && _receiptPopoverState?.anchor === anchorEl) {
    closeReceiptPopover();
    return;
  }
  _receiptPopoverState = { anchor: anchorEl, receipt };
  pop.innerHTML = renderReceiptComparisonHtml(receipt, true);
  pop.hidden = false;
  anchorEl.setAttribute("aria-expanded", "true");
  positionClampedOverlay(pop, anchorEl.getBoundingClientRect());
  pop.querySelectorAll("[data-rp-override]").forEach((btnEl) => {
    btnEl.onclick = (e) => {
      e.stopPropagation();
      const val = btnEl.dataset.rpOverride;
      const nextOverride = val === "I" || val === "II" ? val : null;
      closeReceiptPopover();
      if (typeof onSelectOverride === "function") onSelectOverride(nextOverride);
    };
  });
}

function renderDefenceReceiptPillHtml(receipt) {
  if (!receipt) return "";
  const used = receipt.defenceSetUsed || "I";
  const isManual = receipt.defenceSource === "manual";
  const hasWarn = Boolean(receipt.mixedSetWarning || (receipt.invariants && !receipt.invariants.ok));
  const combatSets = (receipt.activeSets || []).filter((s) => (s.sharePct || 0) > 0);
  const isTwoSets = combatSets.length >= 2;
  const activeSummary = receipt.allSets?.[used] || receipt.activeSets?.[0] || null;
  const wepShort = shortenReceiptWeaponName(activeSummary?.weaponName || "", 18);

  let label;
  if (isManual) {
    label = isTwoSets
      ? `Manual · Set ${used} · 2 sets`
      : `Manual · Set ${used}${wepShort ? ` · ${wepShort}` : ""}`;
  } else if (isTwoSets) {
    label = `Set ${used} (Dominant) · 2 sets`;
  } else {
    label = `Set ${used}${wepShort ? ` · ${wepShort}` : ""}`;
  }

  const cls = ["receiptPill", isManual ? "manual" : "", hasWarn ? "warn" : ""].filter(Boolean).join(" ");
  const iconHtml = hasWarn
    ? `<span class="rpWarn" aria-hidden="true">⚠</span>`
    : `<span class="rpDot" aria-hidden="true"></span>`;
  const titleHint = hasWarn
    ? `Click to inspect Set I vs Set II & override · ${receipt.mixedSetWarning || receipt.invariants?.violations?.[0]?.message || "Check receipt"}`
    : isManual
      ? `Manual defence override (Set ${used}) — click to inspect or Reset to Auto`
      : `Auto defence set (Set ${used}) — hover to compare Set I vs Set II, click to override`;
  return (
    `<button class="${cls}" type="button" data-receipt-trigger="defence" aria-haspopup="dialog" aria-expanded="false" title="${esc(titleHint)}">` +
    iconHtml +
    `<span class="rpTxt">${esc(label)}</span>` +
    `</button>`
  );
}

function renderAilmentApplicationStripHtml(ail, hitDps = 0, totalDps = 0) {
  if (!ail || typeof ail !== "object") return "";
  const pills = [];
  const fmtHits = (h) => (h >= 10 ? Math.round(h) : Number(h.toFixed(1)));
  const fmtPct1 = (v) => (v >= 10 ? Math.round(v) : Number(v.toFixed(1)));

  // Damaging Ailments (Poison, Bleed, Ignite)
  if (ail.poison && ail.poison.dps > 0.5) {
    const p = ail.poison;
    const stackTxt = p.maxStacks > 1 || p.expectedStacks > 1
      ? ` · ${Number(p.expectedStacks.toFixed(1))}/${p.maxStacks} stacks`
      : "";
    pills.push(
      `<span class="ailPill ail-poison" title="Poison DoT (Chaos · ${fmtPct1(p.chance)}% chance · ×${p.magnitudeMult} mag · ${p.duration}s dur · ${fmtNum(Math.round(p.perStackDps))}/stack)">` +
      `<b>Poison</b> ${fmtNum(Math.round(p.dps))} DPS · ${fmtPct1(p.chance)}%${stackTxt}</span>`,
    );
  }
  if (ail.bleed && ail.bleed.dps > 0.5) {
    const b = ail.bleed;
    const aggTxt = b.aggravatedMult >= 1.99
      ? " · Aggravated"
      : b.aggravatedChance > 0
        ? ` · ${fmtPct1(b.aggravatedChance)}% Aggr.`
        : ` · ${fmtPct1(b.chance)}%`;
    pills.push(
      `<span class="ailPill ail-bleed" title="Bleed DoT (Physical · bypasses Armour · ${fmtPct1(b.chance)}% chance · ×${b.magnitudeMult} mag · ${b.duration}s dur)">` +
      `<b>Bleed</b> ${fmtNum(Math.round(b.dps))} DPS${aggTxt}</span>`,
    );
  }
  if (ail.ignite && ail.ignite.dps > 0.5) {
    const ig = ail.ignite;
    pills.push(
      `<span class="ailPill ail-ignite" title="Ignite DoT (Fire · ${fmtPct1(ig.chance)}% chance from ${fmtPct1(ig.flammability)}% Flammability/hit · ×${ig.magnitudeMult} mag · ${ig.duration}s dur)">` +
      `<b>Ignite</b> ${fmtNum(Math.round(ig.dps))} DPS · ${fmtPct1(ig.chance)}%</span>`,
    );
  }

  // Non-Damaging Ailments & Buildup / Application Chance
  if (ail.shock && ail.shock.chance >= 1) {
    pills.push(
      `<span class="ailPill ail-shock" title="Shock (${fmtPct1(ail.shock.chance)}% chance/hit · +${fmtPct1(ail.shock.effectPct)}% enemy Damage Taken · ×${ail.shock.magnitudeMult} mag · ${ail.shock.duration}s)">` +
      `<b>Shock</b> ${fmtPct1(ail.shock.chance)}% (+${fmtPct1(ail.shock.effectPct)}%)</span>`,
    );
  }
  if (ail.chill && ail.chill.effectPct >= 1) {
    pills.push(
      `<span class="ailPill ail-chill" title="Chill (${fmtPct1(ail.chill.effectPct)}% slow · ×${ail.chill.magnitudeMult} mag · ${ail.chill.duration}s)">` +
      `<b>Chill</b> ${fmtPct1(ail.chill.effectPct)}%</span>`,
    );
  }
  if (ail.freeze && ail.freeze.hitsToTrigger != null && ail.freeze.hitsToTrigger <= 50) {
    pills.push(
      `<span class="ailPill ail-freeze" title="Freeze Buildup (${ail.freeze.buildupPerHitPct}%/hit · ${ail.freeze.secondsToTrigger != null ? ail.freeze.secondsToTrigger + "s" : ""})">` +
      `<b>Freeze</b> ${fmtHits(ail.freeze.hitsToTrigger)} hits</span>`,
    );
  }
  if (ail.electrocute && ail.electrocute.hitsToTrigger != null && ail.electrocute.hitsToTrigger <= 50) {
    pills.push(
      `<span class="ailPill ail-electrocute" title="Electrocute Buildup (${ail.electrocute.buildupPerHitPct}%/hit · ${ail.electrocute.secondsToTrigger != null ? ail.electrocute.secondsToTrigger + "s" : ""})">` +
      `<b>Electrocute</b> ${fmtHits(ail.electrocute.hitsToTrigger)} hits</span>`,
    );
  }
  if (ail.heavyStun && ail.heavyStun.hitsToTrigger != null && ail.heavyStun.hitsToTrigger <= 25) {
    pills.push(
      `<span class="ailPill ail-stun" title="Heavy Stun Buildup (${ail.heavyStun.buildupPerHitPct}%/hit · ${ail.heavyStun.secondsToTrigger != null ? ail.heavyStun.secondsToTrigger + "s" : ""})">` +
      `<b>Heavy Stun</b> ${fmtHits(ail.heavyStun.hitsToTrigger)} hits</span>`,
    );
  }
  if (ail.pin && ail.pin.hitsToTrigger != null && ail.pin.hitsToTrigger <= 50) {
    pills.push(
      `<span class="ailPill ail-pin" title="Pin Buildup (${ail.pin.buildupPerHitPct}%/hit · ${ail.pin.secondsToTrigger != null ? ail.pin.secondsToTrigger + "s" : ""})">` +
      `<b>Pin</b> ${fmtHits(ail.pin.hitsToTrigger)} hits</span>`,
    );
  }
  if (ail.armourBreak && ail.armourBreak.perHit > 0 && ail.armourBreak.hitsToFullBreak != null) {
    pills.push(
      `<span class="ailPill ail-break" title="Armour Break (${fmtNum(Math.round(ail.armourBreak.perHit))} Armour/hit vs ${fmtNum(ail.armourBreak.enemyArmour)} Enemy Armour · ${ail.armourBreak.secondsToFullBreak != null ? ail.armourBreak.secondsToFullBreak + "s" : ""})">` +
      `<b>Armour Break</b> ${fmtHits(ail.armourBreak.hitsToFullBreak)} hits</span>`,
    );
  }

  if (!pills.length) return "";
  const dotDps = Math.round(ail.totalAilmentDps || 0);
  const dotShare = dotDps > 0 && totalDps > 0 ? Math.round((dotDps / totalDps) * 100) : 0;
  const splitHtml =
    dotDps > 0
      ? `<span class="ailSplitMeta">Hit <b>${fmtNum(Math.round(hitDps || 0))}</b> · Ailment DoT <b>${fmtNum(dotDps)} DPS</b>${dotShare > 0 ? ` (${dotShare}%)` : ""}</span>`
      : "";
  return (
    `<div class="totalsAilmentStrip" aria-label="Ailments and application">` +
    `<div class="ailStripHead"><small>AILMENTS &amp; APPLICATION</small>${splitHtml}</div>` +
    `<div class="ailPillRow">${pills.join("")}</div>` +
    `</div>`
  );
}

function renderTriggerReceipt(root, loops) {
  if (!loops?.length) return;
  const rate = n => n > 0 && n < .01 ? n.toPrecision(2) : Number(n.toFixed(2)).toLocaleString("en-US");
  const cards = loops.map(l => {
    const glory = l.eventKind === "glory";
    const event = l.eventBreakdown ? Object.keys(l.eventBreakdown).filter(k => l.eventBreakdown[k].rate).join(" / ") :
      /minion death/i.test(l.triggerName) ? "deaths" : glory ? "ignites" : l.eventKind;
    const status = {
      mana: "Mana stalls in " + rate(l.secondsToOom || 0) + "s", cooldown: "Cooldown-capped",
      no_enabler: l.triggeredSkill ? "Needs enabler" : "Link a spell", spirit: "Needs Spirit",
      none: l.uptimeOverride === 0 && !l.eventsPerSec ? "Paused" : "Mana OK",
    }[l.bottleneck];
    const benefit = glory ? rate(l.cryUptime * 100) + "% uptime · " + rate(l.boostedHitsPerSec) + " boosted hits/s" +
      (l.boostedAttackDamage ? " · +" + rate(l.boostedAttackDps) + " estimated hit DPS" : "") :
      "+" + rate(l.triggeredSpellDps) + " hit DPS" +
      (l.triggeredAilmentDps ? " · +" + rate(l.triggeredAilmentDps) + " ailment DPS" : "");
    const detail = glory ? "Estimated from Ignites. No Glory refill during Kaom." :
      rate(l.energyPerEvent) + " Energy per event · " + rate(l.rawCastsPerSec) + " raw casts/s · " +
      rate(l.totalManaCostPerSec) + " Mana/s vs " + rate(l.manaRecoveryPerSec) + "/s recovered. Triggered hits cannot feed Energy.";
    return '<div class="loopRow" title="' + esc(detail) + '">' +
      '<div class="loopChain"><span><b>' + esc(l.sourceSkill || "No source") + '</b><small>' + rate(l.eventsPerSec) + ' ' + esc(event || l.eventKind) + '/s</small></span>' +
      '<span class="loopArrow">→</span><span><b>' + esc(glory ? "Glory" : l.triggerName) + '</b><small>' + rate(l.energyPerSec) + (glory ? " Glory/s" : " Energy/s") + ' · ' + rate(l.energyThreshold) + ' needed</small></span>' +
      '<span class="loopArrow">→</span><span><b>' + esc(l.triggeredSkill || "Empty socket") + '</b><small>' + rate(l.effectiveCastsPerSec) + ' casts/s</small></span></div>' +
      '<div class="loopFoot"><b class="loopDps">' + benefit + '</b><span class="' + (l.bottleneck === "none" ? "pos" : "warn") + '">' + status + '</span>' +
      '<label>Boss uptime <select data-loop-uptime="' + l.skillIdx + '" aria-label="' + esc(l.triggerName) + ' boss uptime"><option value="">Auto</option>' +
      Array.from({ length: 21 }, (_, n) => '<option value="' + n*5 + '"' + (n*5 === l.uptimeOverride ? " selected" : "") + '>' + n*5 + '%</option>').join("") +
      '</select></label></div></div>';
  });
  root.insertAdjacentHTML("afterbegin", '<section class="loopReceipt"><small>TRIGGER &amp; RESOURCE LOOPS</small>' + cards.join("") + '</section>');
  root.querySelectorAll("[data-loop-uptime]").forEach(el => {
    el.onchange = () => change(() => {
      const i = Number(el.dataset.loopUptime);
      B.skillMeta ||= [];
      const meta = B.skillMeta[i] ||= {};
      if (el.value === "") delete meta.triggerUptime;
      else meta.triggerUptime = Number(el.value);
      BuildEval.invalidateCache();
      invalidatePowerMap();
    });
  });
}

function renderTotalsHtml(totals, ui, otherBuild = null) {
  const hasCmp = !!otherBuild && totals.hasBaseline;
  const sourceDesc =
    totals.source === "tree"
      ? `Tree · ${totals.points.passive} passives${totals.points.ascendancy ? ` + ${totals.points.ascendancy} asc` : ""}`
      : totals.source === "gear"
        ? `Gear · ${totals.itemCount} item${totals.itemCount === 1 ? "" : "s"} · Set ${totals.set}`
        : `Combined · ${totals.points.total} nodes + ${totals.itemCount} item${totals.itemCount === 1 ? "" : "s"} · Set ${totals.set}`;

  const renderChip = (it) => {
    const valStr = fmtTotalVal(it.value, it.unit);
    const deltaCls =
      it.delta > 0.005 ? "pos" : it.delta < -0.005 ? "neg" : "muted";
    const deltaHtml =
      hasCmp && Math.abs(it.delta) >= 0.005
        ? `<em class="chipDelta ${deltaCls}">${fmtSigned(it.delta, it.unit)}</em>`
        : "";
    const toneCls = it.tone ? " " + it.tone : "";
    const tip = it.detail ? ` title="${esc(it.detail)}"` : "";
    return (
      `<span class="totChip${hasCmp && Math.abs(it.delta) >= 0.005 ? " changed" : ""}"${tip}>` +
      `<b class="totChipVal${toneCls}">${esc(valStr)}</b>` +
      `<span class="totChipLbl">${esc(it.label)}</span>` +
      deltaHtml +
      `</span>`
    );
  };

  // Summary Card 1: Damage Gained — clearly split Additive (% Increased Pool) vs Multiplicative Buckets (×)
  const dmgItems = totals.summary.damage.items;
  const additiveDmgItems = dmgItems.filter((it) => String(it.id || "").startsWith("dmg_"));
  const multDmgItems = dmgItems.filter((it) => !String(it.id || "").startsWith("dmg_"));
  const dmgCard =
    `<article class="card totSumCard totDmgSplitCard">` +
    `<div class="totSumHead"><small>DAMAGE GAINED</small><span class="totSumCount">${dmgItems.length}</span></div>` +
    (dmgItems.length
      ? `<div class="totDmgSubGroup">` +
        `<div class="totDmgSubHead"><small>ADDITIVE (% INCREASED POOL)</small><span>${additiveDmgItems.length}</span></div>` +
        (additiveDmgItems.length
          ? `<div class="totChipGrid">${additiveDmgItems.map(renderChip).join("")}</div>`
          : `<p class="totEmpty">No additive % increased damage modifiers.</p>`) +
        `</div>` +
        `<div class="totDmgSubGroup">` +
        `<div class="totDmgSubHead"><small>MULTIPLICATIVE BUCKETS (×)</small><span>${multDmgItems.length}</span></div>` +
        (multDmgItems.length
          ? `<div class="totChipGrid">${multDmgItems.map(renderChip).join("")}</div>`
          : `<p class="totEmpty">No speed, crit, extra, more, or penetration modifiers.</p>`) +
        `</div>`
      : `<p class="totEmpty">No unconditional damage modifiers in ${esc(totals.source)}.</p>`) +
    `</article>`;

  // Summary Card 2: Defences Gained
  const defItems = totals.summary.defence.items;
  const def = totals.agg.defence;
  const missingCore = [];
  if (!def.totalArmourPct && !def.armourFlat) missingCore.push("Armour");
  if (!def.totalEvasionPct && !def.evasionFlat) missingCore.push("Evasion");
  if (!def.totalEsPct && !def.esFlat) missingCore.push("ES");
  if (!def.totalResFire && !def.totalResCold && !def.totalResLightning && !def.resChaos)
    missingCore.push("Res");
  const defCard =
    `<article class="card totSumCard">` +
    `<div class="totSumHead"><small>DEFENCES GAINED</small><span class="totSumCount">${defItems.length}</span></div>` +
    (defItems.length
      ? `<div class="totChipGrid">${defItems.map(renderChip).join("")}</div>`
      : `<p class="totEmpty">No unconditional defence modifiers in ${esc(totals.source)}.</p>`) +
    (missingCore.length
      ? `<div class="totSumNote">0% ${esc(missingCore.join(" · "))} from ${esc(totals.source)}</div>`
      : "") +
    `</article>`;

  // Summary Card 3: Attributes & Resources
  const attrItems = totals.summary.attributes.items;
  const attrCard =
    `<article class="card totSumCard">` +
    `<div class="totSumHead"><small>ATTRIBUTES &amp; RESOURCES</small><span class="totSumCount">${attrItems.length}</span></div>` +
    (attrItems.length
      ? `<div class="totChipGrid">${attrItems.map(renderChip).join("")}</div>`
      : `<p class="totEmpty">No unconditional attribute or resource modifiers.</p>`) +
    `</article>`;

  // Summary Card 4: Mechanics & Utility
  const utilItems = totals.summary.utility.items;
  const ksPills = totals.keystones
    .map(
      (k) =>
        `<button class="totKsPill${k.status === "added" ? " pos" : ""}" data-a="node" data-v="${esc(k.id)}" title="${esc(k.stats.join(" · "))}">◆ ${esc(k.name)}</button>`,
    )
    .join("");
  const removedKsPills = (totals.removedKeystones || [])
    .map(
      (k) =>
        `<button class="totKsPill neg" data-a="node" data-v="${esc(k.id)}" title="Removed keystone: ${esc(k.stats.join(" · "))}">− ${esc(k.name)}</button>`,
    )
    .join("");
  const metaFooterParts = [];
  if (totals.keystones.length)
    metaFooterParts.push(
      `${totals.keystones.length} keystone${totals.keystones.length === 1 ? "" : "s"}`,
    );
  if (totals.specialCount > totals.keystones.length)
    metaFooterParts.push(`${totals.specialCount - totals.keystones.length} special`);
  if (totals.conditionalLineCount)
    metaFooterParts.push(
      `${totals.conditionalLineCount} conditional (${totals.includeConditional ? "incl." : "excl."})`,
    );
  const utilCard =
    `<article class="card totSumCard">` +
    `<div class="totSumHead"><small>MECHANICS &amp; UTILITY</small><span class="totSumCount">${utilItems.length + totals.keystones.length}</span></div>` +
    (utilItems.length || ksPills || removedKsPills
      ? `<div class="totChipGrid">${utilItems.map(renderChip).join("")}${ksPills}${removedKsPills}</div>`
      : `<p class="totEmpty">No mechanics or utility modifiers.</p>`) +
    (metaFooterParts.length
      ? `<div class="totSumNote">${esc(metaFooterParts.join(" · "))}</div>`
      : "") +
    `</article>`;

  // Scope summary strip
  const ptsDeltaHtml = hasCmp
    ? `<span class="totPtsBadge ${totals.pointDelta < 0 ? "pos" : totals.pointDelta > 0 ? "neg" : ""}">vs ${esc(otherBuild.name)} (${fmtSigned(totals.pointDelta)} pts)</span>`
    : "";
  const scopeStrip =
    `<div class="totalsScopeStrip">` +
    `<span class="totalsScopeLabel">${esc(sourceDesc)}</span>` +
    `<div class="totalsScopeRight">` +
    ptsDeltaHtml +
    (totals.conditionalLineCount
      ? `<span class="metaCount">${totals.conditionalLineCount} conditional</span>`
      : "") +
    `</div></div>`;

  // 1-line Playstyle strip jumping straight to Skills -> Playstyle
  const activePsTot =
    totals.offenseSummary?.playstyle ||
    (typeof BuildEval !== "undefined" && typeof B !== "undefined" ? BuildEval.getPlaystyle(B) : null);
  const psTotChips =
    activePsTot && typeof BuildEval !== "undefined" && BuildEval.playstyleSummaryChips
      ? BuildEval.playstyleSummaryChips(activePsTot, typeof B !== "undefined" ? B : null).slice(0, 6)
      : ["Boss"];
  const hit = totals.offenseSummary?.hitReceipt;
  const hitHtml = hit ? `<button type="button" data-a="enemyLevel" class="hitReceipt ${hit.hitChance === 100 ? "capped" : hit.hitChance < 92 ? "low" : ""}"
      title="${esc(hit.name)} · ${hit.targetLabel} · ${hit.accuracy} effective Accuracy vs ${hit.targetEvasion} Evasion at ${hit.enemyDistance / 10} m · Edit enemy level">Hit ${hit.hitChance}% · ${hit.hitChance === 100 ? `Capped (Lv ${hit.enemyLevel})` : `Acc ${hit.accuracy} vs Lv ${hit.enemyLevel} Eva ${hit.targetEvasion}`}</button>` : "";
  const psSummaryStripHtml =
    `<div class="psSummaryStrip totalsPsStrip">${hitHtml}` +
    (totals.defences?.enemyPoiseThreshold ? `<span class="poiseReceipt" title="Freeze, stun, electrocute and pin buildup · Lv ${totals.defences.enemyLevel}">Poise ${fmtNum(totals.defences.enemyPoiseThreshold)} · ${totals.defences.poiseMultiplier}×</span>` : "") +
    `<span class="psSummaryText"><small>PLAYSTYLE:</small> ${esc(psTotChips.join(" · "))}</span>` +
    btn("Edit →", "openPlaystyle", "", "ghostAct psEditLink") +
    `</div>`;

  // Combat Offense Hero, Defence EHP, Deterministic Max Hit, Multiplicative Buckets & Rage Ramp hairline strips
  let ehpStripHtml = "";
  if (totals.defences) {
    const df = totals.defences;
    const bdf = hasCmp ? totals.baselineDefences : null;
    const off = totals.offenseSummary || null;
    const isTreeOnly = totals.source === "tree";
    const dTag = (curV, baseV, unit = "", thresh = 1) => {
      if (!bdf || !Number.isFinite(curV) || !Number.isFinite(baseV)) return "";
      const diff = curV - baseV;
      if (Math.abs(diff) < thresh) return "";
      const cls = diff > 0 ? "pos" : "neg";
      const s = unit ? fmtSigned(diff, unit) : fmtSignedNum(diff);
      return `<em class="chipDelta ${cls}">${esc(s)}</em>`;
    };
    const ehpPctDiff =
      bdf && bdf.ehp > 0 ? +((df.ehp / bdf.ehp - 1) * 100).toFixed(1) : 0;
    const ehpDeltaHtml =
      bdf && Math.abs(ehpPctDiff) >= 0.1
        ? `<em class="chipDelta ${ehpPctDiff > 0 ? "pos" : "neg"}">${fmtSigned(ehpPctDiff, "%")}</em>`
        : "";
    const dpsDeltaHtml =
      hasCmp && off && Math.abs(off.dpsDeltaPct || 0) >= 0.1
        ? `<em class="chipDelta ${off.dpsDeltaPct > 0 ? "pos" : "neg"}">${fmtSigned(off.dpsDeltaPct, "%")}</em>`
        : "";
    const heroDpsCellHtml = off
      ? `<button class="ehpCell ehpDpsBtn" data-a="statTab" data-v="skill" type="button" title="Jump to Skill DPS breakdown (${esc(off.label)} · ${fmtNum(off.dps)} Verified DPS)">` +
        `<small class="ehpDpsHead">${off.isMultiSkill ? "ROTATION DPS" : esc(String(off.label || "SKILL").toUpperCase()) + " DPS"}<span class="verifiedBadge" title="Verified deterministic PoB-parity engine math">VERIFIED</span></small>` +
        `<div><b>${fmtNum(off.dps)}</b>${dpsDeltaHtml}</div>` +
        `<span class="ehpSub">${off.isMultiSkill ? `${off.skillCount} skills →` : "Skill DPS →"}</span>` +
        `</button>`
      : "";
    const fmtTreeRes = (v) => (v > 0 ? `+${v}%` : `${v}%`);
    const resFireTxt = isTreeOnly ? fmtTreeRes(df.res.rawFire || 0) : `${df.res.fire}%`;
    const resColdTxt = isTreeOnly ? fmtTreeRes(df.res.rawCold || 0) : `${df.res.cold}%`;
    const resLightTxt = isTreeOnly ? fmtTreeRes(df.res.rawLightning || 0) : `${df.res.lightning}%`;
    const resChaosTxt = isTreeOnly
      ? fmtTreeRes(df.res.rawChaos || 0)
      : df.maxHit?.chaos === Infinity
        ? "CI"
        : `${df.res.chaos}%`;
    const resPenaltyTag = isTreeOnly ? "Tree gains" : df.resistSource === "Endgame" ? "Endgame −50%" : `${df.resistSource} (${df.resistPenalty}%)`;
    const allDefaultCap =
      df.res.maxFire === 75 &&
      df.res.maxCold === 75 &&
      df.res.maxLightning === 75 &&
      df.res.maxChaos === 75;
    const capShort = allDefaultCap
      ? ""
      : ` · ${df.res.maxFire}/${df.res.maxCold}/${df.res.maxLightning}/${df.res.maxChaos}`;
    const resSub = `${resPenaltyTag}${capShort}`;
    const resCapTitle = `${resPenaltyTag} · Caps ${df.res.maxFire}/${df.res.maxCold}/${df.res.maxLightning}/${df.res.maxChaos}`;

    let maxHitStripHtml = "";
    if (df.maxHit) {
      const mh = df.maxHit;
      const bmh = bdf?.maxHit || null;
      const mhTypes = [
        ["phys", "Phys", "mh-phys"],
        ["fire", "Fire", "mh-fire"],
        ["cold", "Cold", "mh-cold"],
        ["lightning", "Light", "mh-lightning"],
        ["chaos", "Chaos", "mh-chaos"],
      ];
      const weakestLblMap = {
        phys: "Phys",
        fire: "Fire",
        cold: "Cold",
        lightning: "Light",
        chaos: "Chaos",
      };
      const weakestLbl = weakestLblMap[mh.weakestType] || "Phys";
      const mhCells = mhTypes
        .map(([k, lbl, cls]) => {
          const val = mh[k];
          const isImmune = val === Infinity;
          const isWeak = mh.weakestType === k && !isImmune;
          const valStr = isImmune ? "Immune" : fmtNum(val);
          const deltaHtml =
            bmh && !isImmune && Number.isFinite(bmh[k]) ? dTag(val, bmh[k], "", 1) : "";
          return (
            `<div class="mhCell ${cls}${isWeak ? " weakest" : ""}"${isWeak ? ` title="Weakest single-hit threshold (${lbl}: ${valStr})"` : ""}>` +
            `<span class="mhLbl">${lbl}</span>` +
            `<div class="mhValRow"><b>${valStr}</b>${deltaHtml}</div>` +
            `</div>`
          );
        })
        .join("");
      const subParts = [`Unblocked / unevaded`, `Weakest: ${weakestLbl} ${fmtNum(mh.min)}`];
      if (df.armourToElePct > 0) subParts.push(`Ele Armour +${df.armourToElePct}%`);
      if (df.blockPct > 0) subParts.push(`Block ${df.blockPct}%`);
      if (df.deflectionPct > 0) subParts.push(`Deflect ${df.deflectionPct}%`);
      maxHitStripHtml =
        `<div class="totalsMaxHitStrip" aria-label="Deterministic single-hit max hit thresholds">` +
        `<div class="mhTopRow">` +
        `<div class="mhHead"><small>MAX HIT</small></div>` +
        `<div class="mhGrid">${mhCells}</div>` +
        `</div>` +
        `<div class="mhSub">${esc(subParts.join(" · "))}</div>` +
        `</div>`;
    }

    // Multiplicative Damage Buckets Equation Strip
    let bucketsStripHtml = "";
    if (off?.buckets) {
      const bk = off.buckets;
      const starvedSet = new Set(bk.starvedKeys || []);
      const bDefs = [
        ["increased", "Increased", bk.increased, `Additive pool (+${bk.increasedPct}% increased)`],
        ["speed", "Speed", bk.speed, `Action speed (${bk.aps.toFixed(2)} hits/s)`],
        ["crit", "Crit", bk.crit, "Effective Critical Hit multiplier"],
        ["moreExtra", "More/Extra", bk.moreExtra, "Independent More multipliers + Gain as Extra"],
        ["enemyPen", "Enemy/Pen", bk.enemyPen, "Penetration, Exposure, Curses & Enemy Damage Taken"],
      ];
      const bucketTokens = bDefs
        .map(([key, lbl, val, desc]) => {
          const isSat = bk.saturatedKey === key;
          const isStarved = starvedSet.has(key);
          const stateCls = isSat ? " isSat" : isStarved ? " isStarved" : "";
          const stateHint = isSat
            ? " · Most saturated bucket (diminishing returns)"
            : isStarved
              ? " · Starved bucket (high upgrade leverage)"
              : "";
          return (
            `<span class="bkTerm${stateCls}" title="${esc(desc + stateHint)}">` +
            `<span class="bkLbl">${esc(lbl)}</span>` +
            `<b>(×${val.toFixed(2)})</b>` +
            `</span>`
          );
        })
        .join(`<span class="bkOp" aria-hidden="true">×</span>`);
      bucketsStripHtml =
        `<div class="totalsBucketsStrip" aria-label="Multiplicative damage buckets equation">` +
        `<div class="bkHead"><small>DAMAGE BUCKETS</small><span class="bkLegend"><em class="bkDotSat">●</em> Saturated · <em class="bkDotStarved">●</em> High-leverage</span></div>` +
        `<div class="bkEq">` +
        `<span class="bkBase">Base</span><span class="bkOp" aria-hidden="true">×</span>` +
        bucketTokens +
        `<span class="bkOp" aria-hidden="true">=</span>` +
        `<button class="bkTotalBtn" data-a="statTab" data-v="skill" type="button" title="Inspect Skill DPS breakdown">${fmtNum(off.dps)} DPS</button>` +
        `</div>` +
        `</div>`;
    }

    const rr = off?.rageRamp;
    let rageRampHtml = "";
    if (rr?.show) {
      const modes = [["auto", "Auto 0→Cap"], ["cap", "Steady Cap"], ["manual", "Manual"]];
      const detail = rr.hasGenerator
        ? `${rr.secToFull.toFixed(1)}s ramp · ${rr.rageGenPerSec.toFixed(1)} Rage/s`
        : rr.warning;
      const hits = rr.hitsToFull && rr.sources.length === 1
        ? ` · <b>${rr.hitsToFull} hits</b> to full` : "";
      rageRampHtml = `<div class="totalsRageStrip${rr.warning ? " isWarn" : ""}" aria-label="Rage ramp economy">
        <small>RAGE RAMP</small>
        <span class="rageRampText" title="Continuous combat · ${rr.windowSec}s window · +${rr.rageMoreAtCapPct.toFixed(1)}% more attack damage at cap. Between-pack loss excluded.">
          Rage <b>${rr.avgRage.toFixed(1)} / ${rr.maxRage}</b>${rr.mode === "auto" ? " avg" : ""} · ${esc(detail)}${hits}
        </span>
        <div class="rageModes" role="group" aria-label="Rage mode">${modes.map(([mode, label]) =>
          `<button type="button" data-a="rageMode" data-v="${mode}" aria-pressed="${mode === rr.mode}">${label}</button>`).join("")}</div>
        ${rr.mode === "manual" ? `<input aria-label="Manual Rage" id="manualRage" type="range" min="0" max="${rr.maxRage}" value="${rr.avgRage}">` : ""}
      </div>`;
    }
    const ctxRender =
      typeof B !== "undefined" && B
        ? renderContextAdjustmentsHtml(B, totals, ui)
        : { stripHtml: "", drawerHtml: "" };

    const ailmentStripHtml = renderAilmentApplicationStripHtml(
      off?.ailments,
      off?.hitDps || 0,
      off?.dps || 0,
    );

    const receiptPillHtml = renderDefenceReceiptPillHtml(totals.receipt, isTreeOnly);
    ehpStripHtml =
      psSummaryStripHtml + contextReceipts(totals.offenseSummary?.buildContext, true) +
      `<div class="totalsEhpStrip${off ? " hasDps" : ""}" title="PoE 2 EHP (${esc(df.target)} hit ${df.hitSize}${df.usingRefGear ? " · reference gear base" : ""})">` +
      heroDpsCellHtml +
      `<div class="ehpCell ehpPrimary"><small class="ehpHeadRow"><span>EHP</span>${receiptPillHtml}</small><div><b>${fmtNum(df.ehp)}</b>${ehpDeltaHtml}</div><span class="ehpSub">${df.target === "mapping" ? "Mapping" : "Boss"} · Hit ${fmtNum(df.hitSize)}</span></div>` +
      `<div class="ehpCell"><small>LIFE / ES</small><div><b>${fmtNum(df.totalLife)}</b>${dTag(df.totalLife, bdf?.totalLife, "", 1)}${df.totalEs > 0 ? `<span class="ehpSlash">/</span><b class="esVal">${fmtNum(df.totalEs)}</b>${dTag(df.totalEs, bdf?.totalEs, "", 1)}` : ""}</div><span class="ehpSub">Pool ${fmtNum(df.pool)}</span></div>` +
      `<div class="ehpCell"><small>ARMOUR / EVA</small><div><b>${fmtNum(df.totalArmour)}</b><span class="ehpSlash">/</span><b>${fmtNum(df.totalEvasion)}</b><span class="ehpPct">(${df.evadePct}% evade)</span></div>` +
      `<span class="armourReceipt">${df.physDRHit > 0 ? `${df.physDRPct}% Phys DR vs ${fmtNum(df.physDRHit)} ${df.target === "mapping" ? "mapping" : "boss"} hit` : "All Phys shifted"}</span></div>` +
      `<div class="ehpCell"><small>RESISTS</small><div class="ehpResRow">` +
      `<span class="dmg-fire">${resFireTxt}</span>` +
      `<span class="dmg-cold">${resColdTxt}</span>` +
      `<span class="dmg-lightning">${resLightTxt}</span>` +
      `<span class="dmg-chaos">${resChaosTxt}</span>` +
      `</div>${isTreeOnly ? '<span class="ehpSub">Tree gains</span>' :
        `<button type="button" class="ehpSub resistReceipt" data-a="resistPenalty" title="${esc(resCapTitle)} · Edit penalty">${esc(resSub)}</button>`}</div>` +
      `</div>` +
      ctxRender.stripHtml +
      ctxRender.drawerHtml +
      (totals.source === "combined" ? resourceReceipt(df.budget, off?.sustain) : "") +
      defensiveReceipt(df.defensiveFlow) +
      maxHitStripHtml +
      bucketsStripHtml +
      ailmentStripHtml +
      rageRampHtml;
  }

  // Notable diff collapsible (when comparing)
  const notableDiffHtml =
    hasCmp && (totals.addedNotables.length || totals.removedNotables.length)
      ? `<details class="treeDiff totNotableDiff"><summary>Passive notable diff (+${totals.addedNotables.length} added / −${totals.removedNotables.length} removed)</summary>` +
        `<div class="grid">` +
        `<div><small class="pos">ADDED IN CURRENT (${totals.addedNotables.length})</small>` +
        (totals.addedNotables
          .map((n) => btn(esc(n.name), "node", n.id, "wide"))
          .join("") || "<p>None</p>") +
        `</div><div><small class="neg">ONLY IN BASELINE (${totals.removedNotables.length})</small>` +
        (totals.removedNotables
          .map((n) => btn(esc(n.name), "node", n.id, "wide"))
          .join("") || "<p>None</p>") +
        `</div></div></details>`
      : "";

  // Filter rows for Totality Table
  const catCounts = {
    all: totals.rows.length,
    damage: totals.rows.filter((r) => r.category === "damage").length,
    defence: totals.rows.filter((r) => r.category === "defence").length,
    attributes: totals.rows.filter((r) => r.category === "attributes").length,
    utility: totals.rows.filter((r) => r.category === "utility").length,
    conditional: totals.rows.filter((r) => r.conditional).length,
  };

  const activeCat = ui.category || "all";
  const q = String(ui.search || "").trim().toLowerCase();
  const filteredRows = totals.rows.filter((r) => {
    if (activeCat === "conditional") {
      if (!r.conditional) return false;
    } else if (activeCat !== "all" && r.category !== activeCat) {
      return false;
    }
    if (hasCmp && ui.changesOnly) {
      const changedNum = r.current != null && Math.abs(r.delta) >= 0.005;
      const changedSpecial =
        r.current == null &&
        (r.status === "added" ||
          r.status === "removed" ||
          r.detail === "Added" ||
          r.detail === "Removed" ||
          r.sources.length !== (r.baselineSources || []).length);
      if (!changedNum && !changedSpecial) return false;
    }
    if (q) {
      const hay = [
        r.label,
        r.detail || "",
        r.category,
        ...(r.sources || []).map((s) => s.label + " " + s.text),
      ]
        .join(" ")
        .toLowerCase();
      if (!q.split(/\s+/).every((tok) => hay.includes(tok))) return false;
    }
    return true;
  });

  const catLabels = {
    damage: "Damage",
    defence: "Defence",
    attributes: "Attr",
    utility: "Utility",
  };

  const catTabsHtml = [
    ["all", "All"],
    ["damage", "Damage"],
    ["defence", "Defence"],
    ["attributes", "Attributes"],
    ["utility", "Utility"],
    ["conditional", "Conditional"],
  ]
    .map(
      ([k, lbl]) =>
        `<button class="catChip${activeCat === k ? " on" : ""}" data-a="statCat" data-v="${k}">${lbl}<em>${catCounts[k]}</em></button>`,
    )
    .join("");

  const rowsHtml = filteredRows.length
    ? filteredRows
        .map((r) => {
          const isNum = r.current != null;
          const curStr = isNum
            ? fmtTotalVal(r.current, r.unit)
            : r.status === "removed" || r.detail === "Removed"
              ? "—"
              : r.isKeystone
                ? "Keystone"
                : "Active";
          const baseStr = isNum
            ? fmtTotalVal(r.baseline, r.unit)
            : (r.baselineSources || []).length
              ? r.isKeystone
                ? "Keystone"
                : "Active"
              : "—";
          let deltaStr = "—";
          let deltaCls = "muted";
          if (isNum) {
            deltaStr = fmtSigned(r.delta, r.unit);
            deltaCls = r.delta > 0.005 ? "pos" : r.delta < -0.005 ? "neg" : "muted";
          } else if (r.status === "added" || r.detail === "Added") {
            deltaStr = "+Added";
            deltaCls = "pos";
          } else if (r.status === "removed" || r.detail === "Removed") {
            deltaStr = "−Removed";
            deltaCls = "neg";
          }

          const badges = [];
          if (r.isKeystone) badges.push('<span class="pill tag">Keystone</span>');
          else if (r.isSpecial) badges.push('<span class="pill tag">Special</span>');
          if (r.conditional) {
            badges.push(
              `<span class="pill cond">${r.includedInTotals ? "Cond · Incl." : "Conditional"}</span>`,
            );
          }
          const srcCount = (r.sources || []).length;
          const srcCountText = srcCount
            ? `${srcCount} ${srcCount === 1 ? "source" : "sources"}`
            : hasCmp && (r.baselineSources || []).length
              ? `0 current · ${r.baselineSources.length} baseline`
              : "";
          const subLine = [
            activeCat === "all" ? catLabels[r.category] : "",
            r.detail && !r.conditional && r.detail !== "Special effect" ? r.detail : "",
            srcCountText,
          ]
            .filter(Boolean)
            .join(" · ");

          const expandedBody =
            renderTotalsSourcesHtml(r.sources, r.unit) +
            (hasCmp && (r.baselineSources || []).length && (!r.sources.length || Math.abs(r.delta) >= 0.005)
              ? renderTotalsSourcesHtml(
                  r.baselineSources,
                  r.unit,
                  `Baseline (${otherBuild.name})`,
                )
              : "");

          return (
            `<details class="totRowDetails${r.conditional ? " isCond" : ""}${r.isKeystone ? " isKeystone" : ""}">` +
            `<summary class="cmpRow totRow ${hasCmp ? "hasCmp" : ""}">` +
            `<div class="totRowMain">` +
            `<span class="totRowTitle"><span class="totChev" aria-hidden="true">▸</span><span class="totRowLabelWrap"><span>${esc(r.label)}</span>${badges.join("")}</span></span>` +
            (subLine ? `<small>${esc(subLine)}</small>` : "") +
            `</div>` +
            `<b class="${r.conditional && !r.includedInTotals ? "muted" : ""}">${esc(curStr)}</b>` +
            (hasCmp
              ? `<b>${esc(baseStr)}</b><b class="${deltaCls}">${esc(deltaStr)}</b>`
              : "") +
            `</summary>` +
            `<div class="totSources">${expandedBody || '<p class="mutedSmall">No individual source breakdown available.</p>'}</div>` +
            `</details>`
          );
        })
        .join("")
    : `<p class="mutedSmall totEmptyTable">${
        hasCmp && ui.changesOnly
          ? "No changed modifiers match the current filter."
          : q
            ? "No modifiers match that search."
            : "No modifiers in this category."
      }</p>`;

  const tableCard =
    `<article class="card totTableCard">` +
    `<div class="totFilterCats" role="tablist" aria-label="Modifier category">${catTabsHtml}</div>` +
    `<div class="cmpRow cmpHeader ${hasCmp ? "hasCmp" : ""}">` +
    `<span>Modifier <em class="totRowCount">(${filteredRows.length})</em></span>` +
    `<b>Total</b>` +
    (hasCmp ? `<b>Baseline</b><b>Delta</b>` : "") +
    `</div>` +
    `<div class="totRowsWrap">${rowsHtml}</div>` +
    `</article>`;

  return {
    summaryHtml:
      scopeStrip +
      ehpStripHtml +
      `<div class="totalsSummaryGrid">${dmgCard}${defCard}${attrCard}${utilCard}</div>` +
      notableDiffHtml,
    tableHtml: tableCard,
    html:
      scopeStrip +
      ehpStripHtml +
      `<div class="totalsSummaryGrid">${dmgCard}${defCard}${attrCard}${utilCard}</div>` +
      notableDiffHtml +
      tableCard,
  };
}

function contextReceipts(context, compact = false) {
  if (!context) return "";
  const labels = {
    hasCompanion: "Companion", companionInPresence: "In presence", companionCount: "Companions",
    hasMinions: "Minions", nearbyMinionCount: "Nearby minions", nearbyAllyCount: "Nearby allies",
    channelling: "Channelling", parried: "Parried", blockedRecently: "Blocked recently",
    readyStance: "Ready stance", bloodStance: "Blood stance", sandStance: "Sand stance", sandIngrained: "Sand-Ingrained available",
    stanceChangedRecently: "Changed stance", bannerActive: "Banner", enemyInPresence: "Enemy in presence",
    blockedDamage: "Damage blocked", companionLife: "Base companion life", recentAttackCrits: "Recent attack crits",
    gloryConsumed: "Glory spent", honourbound: "Honourbound", surrounded: "Surrounded",
  };
  const { states, receipts, banner, companion, stance, glory, valour } = context;
  const rows = receipts.filter(r => r.source === "manual" || (r.value && r.source === "auto"));
  const priority = ["hasCompanion", "bannerActive", "bloodStance", "sandStance", "channelling", "companionInPresence", "nearbyAllyCount"];
  const visible = priority.map(key => rows.find(r => r.stateKey === key)).filter(Boolean);
  for (const row of rows) if (row.source === "manual" && !visible.includes(row)) visible.push(row);
  const chip = r => {
    const key = r.stateKey, manual = r.source === "manual";
    const title = [r.reason, r.confidence, ...r.evidence, "Click to pin"].join(" · ");
    const value = typeof r.value === "number" ? " " + r.value : r.value ? "" : " off";
    return '<button type="button" data-a="contextPin" data-v="' + key + '" class="contextChip' +
      (manual ? ' pinned' : '') + '" title="' + esc(title) + '">' + labels[key] + value +
      '<span> · ' + (manual ? "Pinned" : "Auto") + (r.source === "auto" ? " (" + esc(r.reason) + ")" : "") + '</span></button>';
  };
  if (compact) return visible.length ? '<div class="contextChips compact">' + chip(visible[0]) +
    '<button type="button" class="contextLink" data-a="openPlaystyle">Playstyle ↗</button></div>' : "";
  const extra = receipts.filter(r => !visible.includes(r));
  const details = [...context.notes];
  if (companion.diversionPct) details.push(companion.diversionPct + "% hit diversion · Enter companion life to include it in max hit.");
  if (banner.standard) details.push(banner.standard + (banner.standardActive ? " active" : " requires a placed Banner"));
  if (glory?.perSecond) details.push(glory.perSecond + " Glory/s from passives");
  if (valour) details.push(valour.perTwoSeconds + " Valour/2s · " + valour.fromGlory + " from Glory spent");
  if (stance.theopolisSeconds) details.push("Champion of Theopolis · 8s");
  if (stance.sarnSeconds) details.push("Champion of Sarn · 8s");
  if (states.bloodStance || states.sandStance) details.push("Assumes successful stance entry.");
  if (states.bannerActive) details.push("Assumes a placed Banner.");
  return '<section class="psSection liveContext"><div class="psHead"><small>BUILD CONTEXT</small>' +
    '<button type="button" data-a="contextAuto" class="contextLink" title="Clear context pins">↺ Auto</button></div>' +
    '<div class="contextChips">' + visible.map(chip).join("") + '</div>' +
    details.map(note => '<div class="contextNote">' + esc(note) + '</div>').join("") +
    '<details><summary>Adjust states and counts</summary><div class="contextChips">' +
    extra.map(chip).join("") + '</div></details></section>';
}

function renderPlaystyleHtml(build, ui) {
  const ps = BuildEval.getPlaystyle(build, { set: ui.set || "I" });
  const rotEval = BuildEval.evaluateRotation(build, {
    source: ui.source || "combined",
    set: ui.set || "I",
    playstyle: ps,
    usePlaystyle: true,
    includeConditional: !!ui.includeConditional,
    gemLevel: ui.gemLevel,
  });
  const skills = Array.isArray(build?.skills) ? build.skills : [];
  const rotMap = new Map((ps.rotation || []).map((r) => [r.skillIdx, r.weight]));
  const summaryChips = BuildEval.playstyleSummaryChips(ps, build);

  // Parsed / active chips strip
  const chipsHtml = summaryChips
    .map((c) => `<span class="psChip on">${esc(c)}</span>`)
    .join("");

  // Section 1: Plain-English Playstyle Compiler
  const descSection =
    `<section class="psSection">` +
    `<div class="psHead"><small>DESCRIBE HOW YOU PLAY</small><span class="psLiveMeta">${esc(rotEval.label)} <b>${fmtNum(rotEval.dps)}</b> DPS · <b>${fmtNum(rotEval.defences.ehp)}</b> EHP</span></div>` +
    `<textarea id="psNotes" class="psTextarea" rows="3" placeholder="e.g. Shapeshifted werewolf in melee. Freeze with Lunar Assault, spam Shred 60%, detonate with Cross Slash 40%, keep 25 Rage, every 2nd Strike is Ancestrally Boosted">${esc(ps.notes || "")}</textarea>` +
    `<div class="psActRow">` +
    `<button id="psApplyText" class="ghostAct accent" type="button">Apply from description</button>` +
    `<button id="psAutoDetect" class="ghostAct" type="button">Auto-detect from build</button>` +
    `</div>` +
    `<div class="psChipRow" id="psCompiledChips">${chipsHtml}</div>` +
    `</section>`;

  // Section 2: Target
  const targetSection =
    `<section class="psSection psInlineSec">` +
    `<div class="psHead"><small>TARGET PROFILE</small><span class="psHint">${ps.target === "mapping" ? "15% ele res · 5% chaos res · lighter hits" : "30% ele res · 15% chaos res · boss hit EHP"}</span></div>` +
    `<div class="psToggleRow">` +
    `<button class="psToggle${ps.target === "boss" && !ps.pinnaclePoise ? " on" : ""}" data-ps-target="boss" type="button">Boss</button>` +
    `<button class="psToggle${ps.target === "boss" && ps.pinnaclePoise ? " on" : ""}" data-ps-target="pinnacle" type="button" title="Use Atlas endgame poise at any level. Enemy level stays separate.">Pinnacle poise · 18.78×</button>` +
    `<button class="psToggle${ps.target === "mapping" ? " on" : ""}" data-ps-target="mapping" type="button">Mapping / Clear</button>` +
    `</div>` +
    `</section>`;

  // Section 3: Skill Rotation Weights (ONLY damaging active skills; Auto 100% largest-remainder OR Free mode)
  const damageSkills = [];
  const buffSkills = [];
  skills.forEach((g, idx) => {
    if (!g || !g[0]) return;
    const role =
      typeof BuildEval.classifySkillRole === "function"
        ? BuildEval.classifySkillRole(g)
        : { isBuffLike: false, kind: "damage", defaultUptime: 0 };
    if (role.isBuffLike) buffSkills.push([g, idx, role]);
    else damageSkills.push([g, idx, role]);
  });

  const rotMode = ps.rotationMode === "free" ? "free" : "auto";
  const rotLocks = ps.rotationLocks && typeof ps.rotationLocks === "object" ? ps.rotationLocks : {};
  const rawWeights = damageSkills.map(([, idx]) => rotMap.get(idx) || 0);
  const rawWeightSum = rawWeights.reduce((a, b) => a + b, 0);

  // In Auto 100% mode, normalize displayed integer weights via largest-remainder so UI ALWAYS sums to 100%
  let displayWeights = rawWeights.slice();
  if (rotMode === "auto" && damageSkills.length > 0 && rawWeightSum !== 100) {
    if (typeof BuildEval.rebalanceRotationWeights === "function") {
      const seedIdx = Math.max(0, rawWeights.findIndex((w) => w > 0));
      const seedVal = rawWeightSum > 0 ? Math.round((rawWeights[seedIdx] / rawWeightSum) * 100) : 100;
      displayWeights = BuildEval.rebalanceRotationWeights(rawWeights, seedIdx, seedVal, []).weights;
    }
  }
  const displayWeightByIdx = new Map(damageSkills.map(([, idx], pos) => [idx, displayWeights[pos] ?? 0]));
  const normPctByIdx = new Map(
    damageSkills.map(([, idx], pos) => [
      idx,
      rawWeightSum > 0 ? Math.round(((rawWeights[pos] || 0) / rawWeightSum) * 100) : 0,
    ]),
  );

  const LOCK_SVG_CLOSED =
    '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.2" y="7.2" width="9.6" height="6.8" rx="1.6" fill="currentColor" fill-opacity=".18"/><path d="M5.2 7.2V5a2.8 2.8 0 0 1 5.6 0v2.2"/></svg>';
  const LOCK_SVG_OPEN =
    '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.2" y="7.2" width="9.6" height="6.8" rx="1.6"/><path d="M5.2 7.2V5a2.8 2.8 0 0 1 5.3-1.2"/></svg>';
  const renderRotRow = (g, idx) => {
    const rawW = rotMap.get(idx) || 0;
    const dispW = rotMode === "free" ? rawW : (displayWeightByIdx.get(idx) ?? 0);
    const normP = normPctByIdx.get(idx) || 0;
    const isLocked = Boolean(rotLocks[String(idx)]);
    const valHtml =
      rotMode === "free"
        ? `${rawW}<em>${normP}%</em>`
        : `${dispW}%`;
    return (
      `<div class="psRotRow${rotMode === "free" ? " isFree" : ""}" data-ps-rot-row="${idx}">` +
      `<span class="psRotName" title="${esc(g[0])}">${esc(g[0])}</span>` +
      `<input type="range" min="0" max="100" step="1" value="${dispW}" data-ps-rot="${idx}" aria-label="${esc(g[0])} rotation weight">` +
      `<b class="psRotVal" data-ps-rot-val="${idx}">${valHtml}</b>` +
      `<button class="psLockBtn${isLocked ? " locked" : ""}" data-ps-lock="${idx}" type="button" aria-pressed="${isLocked ? "true" : "false"}" aria-label="${isLocked ? `Unlock ${esc(g[0])}` : `Lock ${esc(g[0])}`}"${rotMode === "free" ? " disabled" : ""} title="${rotMode === "free" ? "Locking applies in Auto 100% mode" : isLocked ? `Unlock ${esc(g[0])}` : `Lock ${esc(g[0])} weight`}">${isLocked ? LOCK_SVG_CLOSED : LOCK_SVG_OPEN}</button>` +
      `<button class="ghostAct psSoloBtn" data-ps-solo="${idx}" type="button" title="Use 100% ${esc(g[0])}">Solo</button>` +
      `</div>`
    );
  };

  let rotRowsHtml = "";
  if (!damageSkills.length) {
    rotRowsHtml = `<p class="mutedSmall">Add damaging active skills in Skills to configure rotation weights.</p>`;
  } else if (damageSkills.length > 3) {
    const activeDamage = damageSkills.filter(([, idx]) => (rotMode === "free" ? (rotMap.get(idx) || 0) : (displayWeightByIdx.get(idx) || 0)) > 0);
    const inactiveDamage = damageSkills.filter(([, idx]) => (rotMode === "free" ? (rotMap.get(idx) || 0) : (displayWeightByIdx.get(idx) || 0)) === 0);
    const primaryList = activeDamage.length ? activeDamage : damageSkills.slice(0, 1);
    const secondaryList = activeDamage.length ? inactiveDamage : damageSkills.slice(1);
    rotRowsHtml =
      `<div class="psRotList" data-ps-rot-active>${primaryList.map(([g, idx]) => renderRotRow(g, idx)).join("")}</div>` +
      (secondaryList.length
        ? `<details class="psOtherSkills" data-ps-other-skills>` +
          `<summary><span class="psOtherArrow" aria-hidden="true">▸</span> Other skills (${secondaryList.length})</summary>` +
          `<div class="psRotList">${secondaryList.map(([g, idx]) => renderRotRow(g, idx)).join("")}</div>` +
          `</details>`
        : "");
  } else {
    rotRowsHtml = `<div class="psRotList" data-ps-rot-active>${damageSkills.map(([g, idx]) => renderRotRow(g, idx)).join("")}</div>`;
  }

  const rotBreakdownHtml = rotEval.isMultiSkill
    ? `<div class="psRotSummary" data-ps-rot-summary>Rotation DPS: <b>${fmtNum(rotEval.dps)}</b> (${rotEval.breakdown.map((b) => `${b.weight}% ${esc(b.name)} = ${fmtNum(b.contribution)}`).join(" + ")})</div>`
    : `<div class="psRotSummary" data-ps-rot-summary hidden></div>`;

  const rotSection =
    `<section class="psSection" data-ps-rot-section>` +
    `<div class="psHead">` +
    `<small>SKILL ROTATION WEIGHTS</small>` +
    `<div class="psRotModeGroup" role="group" aria-label="Rotation weight balancing mode">` +
    `<button class="psModeSeg${rotMode === "auto" ? " on" : ""}" data-ps-rot-mode="auto" type="button" aria-pressed="${rotMode === "auto" ? "true" : "false"}" title="Dragging one slider auto-rebalances unlocked skills to 100%">Auto 100%</button>` +
    `<button class="psModeSeg${rotMode === "free" ? " on" : ""}" data-ps-rot-mode="free" type="button" aria-pressed="${rotMode === "free" ? "true" : "false"}" title="Set raw 0–100 weights freely; engine normalizes automatically">Free</button>` +
    `</div>` +
    `</div>` +
    rotRowsHtml +
    `<div class="psRotCue" data-ps-rot-cue hidden role="status" aria-live="polite"></div>` +
    rotBreakdownHtml +
    `</section>`;

  // Section 3b: Active Buffs & Warcry Uptimes (independent 0-100% sliders — NEVER steals attack time from rotation!)
  const buffUptimes = ps.buffUptimes || {};
  const kindLabels = {
    warcry: "Warcry",
    buff: "Buff",
    herald: "Herald",
    aura: "Aura",
    persistent: "Persistent",
    curse: "Curse",
    mark: "Mark",
    guard: "Guard",
    meta: "Meta",
  };
  const buffRowsHtml = buffSkills.length
    ? buffSkills
        .map(([g, idx, role]) => {
          const name = g[0];
          const upVal = BuildEval.buffUptime(name, buffUptimes) ?? 0;
          const lv =
            Number(ui.gemLevel) ||
            (typeof BuildEval.getSkillLevelOverride === "function"
              ? BuildEval.getSkillLevelOverride(build, g, idx)
              : 0) ||
            Number(build?.skillDetails?.[idx]?.gems?.[0]?.level) ||
            BuildEval.defaultGemLevel(build);
          const spec =
            typeof BuildEval.getBuffEffectSpec === "function"
              ? BuildEval.getBuffEffectSpec(name, lv, build, ps)
              : { summary: "Active buff" };
          const kindTag = kindLabels[role.kind] || "Buff";
          return (
            `<div class="psBuffRow${upVal > 0 ? " on" : ""}">` +
            `<div class="psBuffInfo">` +
            `<div class="psBuffNameRow"><span class="psRotName">${esc(name)}</span><span class="psBuffTag">${esc(kindTag)}</span></div>` +
            `<small class="psBuffDesc">${esc(spec.summary || "")}</small>` +
            `</div>` +
            `<input type="range" min="0" max="100" step="5" value="${upVal}" data-ps-buff="${esc(name)}" aria-label="${esc(name)} uptime">` +
            `<b class="psRotVal">${upVal}%</b>` +
            `<button class="ghostAct psSoloBtn" data-ps-buff-toggle="${esc(name)}" type="button" title="Toggle ${esc(name)} between 100% and 0%">${upVal >= 100 ? "0%" : "100%"}</button>` +
            `</div>`
          );
        })
        .join("")
    : "";

  const buffSection = buffSkills.length
    ? `<section class="psSection">` +
      `<div class="psHead"><small>ACTIVE BUFFS &amp; WARCRY UPTIMES</small><span class="psHint">Independent 0–100% sliders · boosts active skills without lowering rotation weights</span></div>` +
      `<div class="psBuffList">${buffRowsHtml}</div>` +
      `</section>`
    : "";

  // Section 4: Combat States & Charges / Rage
  const provenance =
    typeof BuildEval.getPlaystyleStateProvenance === "function"
      ? BuildEval.getPlaystyleStateProvenance(build, ps)
      : {};
  const selfStates = BuildEval.PLAYSTYLE_STATE_DEFS.filter((x) => x[2] === "self" && x[3] !== false);
  const enemyStates = BuildEval.PLAYSTYLE_STATE_DEFS.filter((x) => x[2] === "enemy" && x[3] !== false);
  const extraSelfStates = BuildEval.PLAYSTYLE_STATE_DEFS.filter((x) => x[2] === "self" && x[3] === false &&
    !["inPresence", "hasCompanion", "hasMinions"].includes(x[0]));
  const extraEnemyStates = BuildEval.PLAYSTYLE_STATE_DEFS.filter((x) => x[2] === "enemy" && x[3] === false);
  const renderStateChip = ([key, label]) => {
    const val = ps.states[key];
    const isOn = val === true || (typeof val === "number" && val > 0);
    const pct = typeof val === "number" ? (val <= 1 ? Math.round(val * 100) : Math.round(val)) : 100;
    const pctText = typeof val === "number" && val > 0 && pct < 100 ? ` ${pct}%` : "";
    const prov = provenance[key] || null;
    const provBadge =
      isOn && prov && prov.mode === "auto"
        ? `<span class="psProvBadge auto">Auto</span>`
        : isOn && prov && prov.mode === "manual"
          ? `<span class="psProvBadge manual">Manual</span>`
          : "";
    const titleAttr = prov?.tooltip ? ` title="${esc(prov.tooltip)}"` : "";
    const modeCls = isOn && prov ? ` prov-${prov.mode}` : "";
    return `<button class="psToggle${isOn ? " on" : ""}${modeCls}" data-ps-state="${key}" data-ps-mode="${prov?.mode || "off"}"${titleAttr} type="button">${esc(label)}${esc(pctText)}${provBadge}</button>`;
  };
  const extraActiveCount = [...extraSelfStates, ...extraEnemyStates].filter(([key]) => {
    const v = ps.states[key];
    return v === true || (typeof v === "number" && v > 0);
  }).length;
  const moreStatesHtml =
    extraSelfStates.length || extraEnemyStates.length
      ? `<details class="psMoreStates"${extraActiveCount > 0 ? " open" : ""}>` +
        `<summary>More combat states${extraActiveCount > 0 ? ` (${extraActiveCount} active)` : ` (${extraSelfStates.length + extraEnemyStates.length})`}</summary>` +
        (extraEnemyStates.length
          ? `<div class="psSubLabel">More Enemy States</div><div class="psToggleRow">${extraEnemyStates.map(renderStateChip).join("")}</div>`
          : "") +
        (extraSelfStates.length
          ? `<div class="psSubLabel">More Self / Archetype States</div><div class="psToggleRow">${extraSelfStates.map(renderStateChip).join("")}</div>`
          : "") +
        `</details>`
      : "";
  const countersHtml = BuildEval.PLAYSTYLE_COUNTER_DEFS.map(([key, label, min, max]) => {
    const ramp = key === "rage" && rotEval.breakdown.find(row => row.eval.rageRamp)?.eval.rageRamp;
    const val = ramp ? Math.round(ramp.avgRage) : ps.states[key] || 0;
    const prov = provenance[key] || null;
    const provBadge =
      val > 0 && prov && prov.mode === "auto"
        ? ` <span class="psProvBadge auto" title="${esc(prov.tooltip)}">Auto</span>`
        : val > 0 && prov && prov.mode === "manual"
          ? ` <span class="psProvBadge manual" title="${esc(prov.tooltip)}">Manual</span>`
          : "";
    return (
      `<label class="psNumCell"${prov?.tooltip ? ` title="${esc(prov.tooltip)}"` : ""}>` +
      `<span>${esc(label)}${provBadge}</span>` +
      `<input type="number" min="${min}" max="${max}" value="${val}" data-ps-counter="${key}">` +
      `</label>`
    );
  }).join("");

  const statesSection =
    `<section class="psSection">` +
    `<div class="psHead"><small>COMBAT STATES &amp; CHARGES / RAGE</small><span class="psHint">Auto = verified in build · Manual = user override</span></div>` +
    `<div class="psSubLabel">Self</div>` +
    `<div class="psToggleRow">${selfStates.map(renderStateChip).join("")}</div>` +
    `<div class="psSubLabel">Enemy</div>` +
    `<div class="psToggleRow">${enemyStates.map(renderStateChip).join("")}</div>` +
    moreStatesHtml +
    `<div class="psCounterGrid">${countersHtml}</div>` +
    `</section>`;

  // Section 5: Weird / Custom Mechanics + Unmodeled lines
  const unmodeled = (rotEval.unmodeled || []).slice(0, 8);
  const unmodeledHtml = unmodeled.length
    ? `<div class="psUnmodeled"><small>UNMODELED MECHANICS ON BUILD (${rotEval.unmodeled.length})</small>` +
      unmodeled
        .map((u) => `<div class="psUnmodeledRow"><b>${esc(u.label)}</b><span>${esc(u.text)}</span></div>`)
        .join("") +
      `</div>`
    : "";

  const mechSection =
    `<section class="psSection">` +
    `<div class="psHead"><small>WEIRD / CUSTOM MECHANICS</small><span class="psHint">Shotgun overlaps, Ancestral Boost &amp; manual override</span></div>` +
    `<div class="psMechGrid">` +
    `<label class="psNumCell"><span>Overlap hits (1–12)</span><input type="number" min="1" max="12" value="${ps.mechanics.overlapHits}" data-ps-mech="overlapHits"></label>` +
    `<label class="psNumCell"><span>Ancestral Boost %</span><input type="number" min="0" max="100" step="5" value="${ps.mechanics.ancestralBoostUptime}" data-ps-mech="ancestralBoostUptime"></label>` +
    `<label class="psNumCell"><span>Custom More %</span><input type="number" min="-50" max="200" step="5" value="${ps.mechanics.customMorePct}" data-ps-mech="customMorePct"></label>` +
    `</div>` +
    unmodeledHtml +
    `</section>`;

  return `<div class="psWrap">${contextReceipts(rotEval.agg.buildContext)}${descSection}${targetSection}${rotSection}${buffSection}${statesSection}${mechSection}</div>`;
}

const flowLabels = { phys: "Phys", fire: "Fire", cold: "Cold", lightning: "Lightning", chaos: "Chaos" };
const flowNumber = n => n.toLocaleString("en-US", { maximumFractionDigits: 1 });
function flowRow(label, types, note = "", total = null) {
  const parts = Object.entries(types).filter(([, amount]) => amount > 0);
  const color = type => "dmg-" + (type === "phys" ? "physical" : type);
  const bar = parts.map(([type, amount]) =>
    `<span class="${color(type)}" style="flex-grow:${amount}"></span>`).join("");
  const values = parts.map(([type, amount]) =>
    `<span class="${color(type)}">${flowLabels[type]} ${flowNumber(amount)}</span>`).join("");
  return `<div class="flowRow"><div><b>${label}</b>${total == null ? "" : `<strong>${flowNumber(total)}</strong>`}
    <div class="flowBar">${bar}</div></div><div class="flowValues">${values || "0"}</div>
    ${note ? `<small>${esc(note)}</small>` : ""}</div>`;
}

function damageReceipt(flow, name) {
  if (!flow) return "";
  const arrows = list => list.map(x =>
    `${flowNumber(x.pct)}% ${flowLabels[x.from]} → ${flowLabels[x.to]}`).join(" · ");
  const gains = flow.gainSources.map(g =>
    `${flowNumber(g.pct)}% ${g.from} → extra ${flowLabels[g.to]}`).join(" · ");
  const factors = Object.entries(flow.factors).map(([k,f]) =>
    `<p><b>${flowLabels[k]}</b> · Inc ×${f.incMult.toFixed(2)} · More ×${f.moreMult.toFixed(2)}
      · Crit ×${f.critFactor.toFixed(2)} · ${f.hitsPerSec.toFixed(2)}/s · ${flowNumber(100*f.hitChance)}% hit · ${f.overlapHits}× overlap<br>
      ${flowNumber(f.penetration)}% pen · ${flowNumber(100*f.resistanceAfterPen)}% final resist · Res ×${f.resistanceMult.toFixed(2)} · Taken ×${f.takenMult.toFixed(2)}
      ${flow.absolute && f.armourMult != null ? " · Armour ×"+f.armourMult.toFixed(2) : ""}
      ${k === "phys" ? " · Ailment armour DR " + flowNumber(f.ailmentArmourDR*100) + "%" : ""}</p>`).join("");
  return `<details class="flowReceipt"><summary>Damage flow <span>${flowNumber(flow.outputs.hitDps)} Hit DPS</span></summary>
    <div class="flowCaption">${esc(name)} · Average hit · ${flow.manual ? "Manual split" : "Auto"}${flow.estimated ? " · Estimated skill split" : ""}
    <button data-a="editFlowSplit" type="button">Adjust split ↗</button></div>
    ${flowRow("Base", flow.base)}
    ${flowRow("1 · Skill conversion", flow.skillConversion, arrows(flow.skillArrows))}
    ${flowRow("2 · External conversion", flow.externalConversion, flow.manual ? "Manual split replaces both stages" : arrows(flow.externalArrows))}
    ${flowRow("Gain as extra", flow.extraAs, gains)}
    ${flowRow("Scaled DPS", flow.scaled, flow.restrictions.join(" · "))}
    ${flowRow("After mitigation", flow.mitigated, flow.absolute ? "Enemy armour, resists and damage taken" : "Boss-relative resists, penetration and damage taken")}
    ${flowRow("Hit DPS · Rounded", flow.outputs.hitByType, "", flow.outputs.hitDps)}
    <details class="flowFactors"><summary>Factors by final type · ${flowNumber(flow.outputs.ailmentDps)} ailment DPS separately</summary>
      ${factors}${(flow.decisions || []).map(d=>`<p>${esc(d.effect.line)} · ${esc(d.reason.code)} ${esc(d.reason.source || "")}</p>`).join("")}
      ${flow.absolute ? "Physical hits include enemy armour. Attack crits require accuracy confirmation." :
        "Atlas applies enemy armour to ailment inputs separately. Relative mode omits the attack crit accuracy check."}
      Conversion rounds by destination to whole percentages.</details>
  </details>`;
}

function resourceReceipt(budget, sustain) {
  if (!budget || !sustain) return "";
  const { set, breakdown, reservedSpirit, totalSpirit, shortfall, recovery } = budget;
  const remaining = shortfall ? `${shortfall} short` : `${budget.freeSpirit} free`;
  const sign = v => (v > 0 ? "+" : "") + flowNumber(v);
  const rows = breakdown.map(r => {
    const eff = r.efficiency ? ` · ${sign(r.efficiency)}% efficiency` : "";
    const value = r.lifePct ? `${r.lifePct}% Life` : `${r.total} Spirit`;
    return `<div class="resourceItem"><b>${esc(r.skill)}</b><span>${r.baseSpirit + r.supportSpirit} base${eff}</span><strong>${value}</strong></div>`;
  }).join("");
  const rates = [["life","Life"],["mana","Mana"],["es","Energy Shield"]].map(([pool,label]) => {
    const r = sustain[pool];
    const terms = [[r.regen,"regen"],[r.leech,"leech"],[r.onHit,"on hit"],[r.killPerSec,"on kill"],[-r.cost,"cost"]]
      .filter(([v]) => v).map(([v,k]) => sign(v) + " " + k);
    const extra = [r.recoupPct && `${flowNumber(r.recoupPct)}% recoup over ${r.recoupDuration}s`,
      r.recharge && `${flowNumber(r.recharge)}/s recharge after ${recovery.rechargeDelay}s`].filter(Boolean);
    if (pool === "es" && !terms.length && !extra.length) return "";
    return `<div class="resourceItem"><b>${label}</b><span>${terms.join(" · ") || "—"}</span>
      <strong class="${r.net < 0 ? "neg" : "pos"}">${sign(r.net)}/s</strong>
      ${extra.length ? `<small>${extra.join(" · ")} · excluded from net</small>` : ""}</div>`;
  }).join("");
  return `<details class="flowReceipt resourceReceipt"><summary>Reservation &amp; sustain
    <span class="${shortfall ? "neg" : ""}">${reservedSpirit}/${totalSpirit} Spirit · ${remaining}</span></summary>
    <div class="resourceHeading">Set ${set} · Reservation</div>
    ${rows || "<small>No reserving skills on this set</small>"}
    ${budget.invalidCompanions ? '<small class="neg">Companion limit exceeded. Check types and active skills.</small>' : ""}
    ${budget.reservedLife || budget.reservedMana ? `<small>${budget.reservedLife} Life and ${budget.reservedMana} Mana reserved</small>` : ""}
    <div class="resourceHeading">Sustained recovery · per second</div>${rates}
    ${recovery.transferred ? `<small>${recovery.transferred} Life regeneration/s transferred to Energy Shield</small>` : ""}
    <small>Estimated net during the rotation · ${recovery.killsPerSec} kills/s</small></details>`;
}

function defensiveReceipt(flow) {
  if (!flow) return "";
  const m = flow.mitigation, p = flow.poolSplit;
  const labels = { companion: "Companion", guard: "Guard", ward: "Ward", es: "ES", mana: "MoM mana", life: "Life", overkill: "Overkill" };
  const pool = Object.entries(p).filter(([k,v]) => v >= 0.05 || k === "life" ||
    (k === "mana" && flow.manaBeforeLife) || (k === "companion" && flow.diversionPct))
    .map(([k,v]) => `<span>${labels[k]} <b>${flowNumber(v)}</b></span>`).join(" → ");
  const mitigation = Object.keys(flow.takenAs).filter(k => flow.takenAs[k] > 0).map(k =>
    `${flowLabels[k]} DR ${flowNumber(m.armourDR[k]*100)}% vs ${flowNumber(flow.takenAs[k])}` +
      (k === "phys" ? "" : ` / ${m.resist[k]}% resist`)).join(" · ");
  return `<details class="flowReceipt"><summary>Taken-As &amp; Pool flow <span>${flowNumber(flow.incomingHit)} physical hit</span></summary>
    ${flowRow("Taken as", flow.takenAs, mitigation)}
    ${flowRow("After mitigation", m.byType, `${m.enemyElePen}% elemental pen · ${flowNumber(m.deflect*100)}% expected deflection · ×${m.lessTakenMult.toFixed(2)} taken`, m.total)}
    <div class="flowPools">${pool}</div><small>Unblocked hit · ${flowNumber(flow.diversionPct)}% companion diversion, capped by available life · ${flowNumber(flow.esSpent)} ES spent</small>
    <button data-a="openPlaystyle" type="button">Edit combat states ↗</button></details>`;
}

function jewelControls(key) {
  const options = Object.keys(AtlasEngine.jewelRadii);
  return `<div class="jewelControls">${options.slice(0,4).map(k =>
    `<button type="button" data-a="jewelRadius" data-v="${k}" aria-pressed="${key === k}">${k}</button>`).join("")}
    <select data-jewel-options aria-label="Controlled Metamorphosis ring or increased radius">
      <option disabled ${options.slice(0,4).includes(key) ? "selected" : ""}>Ring</option>
      ${options.slice(4).map(k => `<option ${key === k ? "selected" : ""}>${k}</option>`).join("")}
    </select></div>`;
}

function jewelPanel(row, key) {
  const radius = AtlasEngine.jewelRadii[key];
  const size = (radius.inner ? radius.inner + "–" : "") + +radius.outer.toFixed(1);
  return `<header title="Jewel socket #${row.id}">Near ${esc(row.landmark)}<span>${size} units</span></header>
    ${jewelControls(key)}
    <div class="jewelCounts"><span><b>${row.ids.length}</b> passives</span><span><b>${row.notables.length}</b> notables</span><span><b>${row.attributes}</b> attribute nodes</span></div>
    <div>Notables · ${row.allocatedNotables} allocated · ${row.unallocatedNotables} unallocated</div>
    <div class="jewelTags">${row.matches} tag matches${row.tags.length ? " · " + esc(row.tags.slice(0,4).join(" · ")) : ""}</div>`;
}

function renderJewelRanks() {
  const ranker = $("#jewelRanker");
  if (!ranker?.open) return;
  const rows = AtlasEngine.rankJewelSockets(B, jewelRadiusKey);
  ranker.querySelector(".jewelList").innerHTML = jewelControls(jewelRadiusKey) +
    "<small>Ranked by notable count + unallocated notables that raise DPS + fraction of matching passives. Click to preview.</small>" +
    rows.map(r => `<button class="jewelRank" type="button" data-a="jewelLocate" data-v="${r.id}">
      <b title="Jewel socket #${r.id}">${esc(r.landmark)}</b><span>${r.notables.length} notables · ${r.dpsNotables} raise DPS · ${r.matches} matches</span>
      <em>${r.cost ? r.cost + " pts" : "Owned"}</em></button>`).join("");
}

function renderSkillDpsHtml(cmp, otherBuild, ui) {
  const cur = cmp.current;
  const prof = cur.profile;
  const skillKey = prof.name;
  const hasCmp = !!otherBuild;
  const hasDiff = hasCmp && !cmp.isIdentical;

  // Compact Gem Level options (1-20)
  const lvlOpts = Array.from({ length: 20 }, (_, i) => i + 1)
    .map(
      (n) =>
        `<option value="${n}" ${n === cur.gemLevel ? "selected" : ""}>Lvl ${n}</option>`,
    )
    .join("");
  const bonusLvlHtml = cur.bonusGemLevels
    ? `<span class="gemBonusTag" title="Includes +${cur.bonusGemLevels} from gear/tree (+${cur.bonusGemLevels} -> Lvl ${cur.effectiveGemLevel})">+${cur.bonusGemLevels}</span>`
    : "";

  // Inline DPS comparison delta (only shown when comparing & values actually differ)
  let dpsDeltaHtml = "";
  if (hasDiff && (Math.abs(cmp.dpsDelta) >= 1 || Math.abs(cmp.dpsDeltaPct) >= 0.05)) {
    const cls = cmp.dpsDelta > 0 ? "pos" : cmp.dpsDelta < 0 ? "neg" : "muted";
    dpsDeltaHtml = `<span class="dpsDeltaInline ${cls}">${fmtSignedNum(cmp.dpsDelta)} (${fmtSigned(cmp.dpsDeltaPct, "%")})</span>`;
  }

  // Quiet inline deltas for the 4-col stat strip (only when comparing & non-zero)
  const statDelta = (val, fmtFn, threshold = 0.05) => {
    if (!hasDiff || Math.abs(val) < threshold) return "";
    const cls = val > 0 ? "pos" : "neg";
    return `<em class="statDelta ${cls}">${fmtFn(val)}</em>`;
  };

  const critMultPct = Math.round(100 + (cur.effCritBonus || 0));
  const statStripHtml =
    `<div class="skillStatStrip">` +
    `<div class="skillStatCell">` +
    `<small>AVG HIT</small>` +
    `<div><b>${fmtNum(cur.avgHit)}</b>${statDelta(cmp.avgHitDelta, fmtSignedNum, 1)}</div>` +
    `<span class="statSub">${fmtNum(cur.hitMin)}–${fmtNum(cur.hitMax)}</span>` +
    `</div>` +
    `<div class="skillStatCell">` +
    `<small>HIT / S</small>` +
    `<div><b>${cur.hitsPerSec.toFixed(2)}/s</b>${statDelta(cmp.hitsPerSecDelta, (v) => fmtSigned(v, "/s"), 0.01)}</div>` +
    `<span class="statSub">Spd ×${cur.speedFactor.toFixed(2)}</span>` +
    `</div>` +
    `<div class="skillStatCell">` +
    `<small>CRIT</small>` +
    `<div><b>${cur.effCritChance}% × ${critMultPct}%</b>${statDelta(cmp.critChanceDelta, (v) => fmtSigned(v, "%"), 0.05)}</div>` +
    `<span class="statSub">Base ${cur.baseCritChance}%</span>` +
    `</div>` +
    `<div class="skillStatCell">` +
    `<small>EFF. INC.</small>` +
    `<div><b>+${fmtVal(cur.effectiveIncreased, "%")}</b>${statDelta(cmp.effectiveIncDelta, (v) => fmtSigned(v, "%"), 0.5)}</div>` +
    `<span class="statSub">More/Ex ×${cur.moreAndExtraFactor.toFixed(2)}</span>` +
    `</div>` +
    `</div>`;

  // Smart comparison strip inside the Hero Card (zero redundant 8-cell 0% verdict box!)
  let cmpStripHtml = "";
  if (hasCmp) {
    if (cmp.isIdentical) {
      cmpStripHtml =
        `<div class="skillCmpNote">` +
        `<span>Pinned baseline matches current build — click nodes on the tree or pick another build to see live DPS diffs.</span>` +
        `</div>`;
    } else {
      const leadText =
        cmp.winner === "current"
          ? `Current leads by ${fmtSignedNum(cmp.dpsDelta)} DPS (${fmtSigned(cmp.dpsDeltaPct, "%")})`
          : cmp.winner === "baseline"
            ? `${esc(otherBuild.name)} leads by +${fmtNum(Math.abs(cmp.dpsDelta))} DPS (+${Math.abs(cmp.dpsDeltaPct)}%)`
            : `Tied in modeled DPS (${fmtSigned(cmp.dpsDeltaPct, "%")})`;
      const ptsPart =
        cmp.pointDelta !== 0
          ? ` · ${fmtSigned(cmp.pointDelta)} pts${cmp.dpsPerPoint != null ? ` (${fmtSignedNum(cmp.dpsPerPoint)} DPS/pt)` : ""}`
          : " · Same pts";
      const cls =
        cmp.winner === "current" ? "pos" : cmp.winner === "baseline" ? "neg" : "";
      cmpStripHtml =
        `<div class="skillVerdictStrip">` +
        `<span class="skillVerdictText ${cls}">${leadText}<em class="verdictPts">${esc(ptsPart)}</em></span>` +
        btn("View tree &amp; defence diff →", "statTab", "totals", "ghostAct totalsJump") +
        `</div>`;
    }
  }

  // Damage-type split sliders inside Hero Card footer
  const splitHtml = BuildEval.DAMAGE_TYPES.map((dt) => {
    const val = Math.round(prof.split[dt] || 0);
    return (
      `<div class="splitRow">` +
      `<span class="dmgLabel dmg-${dt}">${BuildEval.TYPE_LABELS[dt]}</span>` +
      `<input type="range" min="0" max="100" step="5" value="${val}" data-split="${dt}" aria-label="${BuildEval.TYPE_LABELS[dt]} share">` +
      `<b id="splitVal-${dt}">${val}%</b>` +
      `</div>`
    );
  }).join("");

  // 1. ONE Unified Sleek Skill DPS Hero Card
  const tagLineHtml = prof.displayTags.length
    ? `<div class="skillTagLine">${prof.displayTags.map((t) => `<span class="skillTag">${esc(t)}</span>`).join("")}</div>`
    : "";
  const displayedSupports = cur.requestedLinks || prof.allSupports;
  const supLineHtml =
    `<div class="skillSupLine">` +
    (displayedSupports.length
      ? displayedSupports
          .map((s,i) => {
            const socket = i < (cur.activeSocket || 0) ? i : i+1;
            const issue = cur.linkIssues?.find(x=>x.socket===socket);
            const reason = issue ? "illegal · "+issue.code.replaceAll("_"," ") : !prof.supports.includes(s) ? "muted" : "";
            return `<span class="supTag"${gemTipAttr(s, "support")}><span class="supGlyph" aria-hidden="true">◇</span><span class="gemTipLink">${esc(s)}${reason ? " · "+esc(reason) : ""}</span></span>`;
          })
          .join("")
      : `<span class="supEmpty">No linked supports</span>`) +
    `</div>`;

  const heroCard = (() => {
    const psActive =
      cur.playstyle ||
      (typeof BuildEval !== "undefined" ? BuildEval.defaultPlaystyle() : null);
    const psChips =
      psActive && typeof BuildEval !== "undefined" && BuildEval.playstyleSummaryChips
        ? BuildEval.playstyleSummaryChips(psActive, typeof B !== "undefined" ? B : null).slice(0, 6)
        : ["Boss"];
    const psStrip =
      `<div class="psSummaryStrip">` +
      `<span class="psSummaryText"><small>Playstyle:</small> ${esc(psChips.join(" · "))}</span>` +
      btn("Edit →", "openPlaystyle", "", "ghostAct psEditLink") +
      `</div>`;
    const extraMetaParts = [];
    if (cur.hitChance != null && cur.hitChance < 99.9) extraMetaParts.push(`Hit ${cur.hitChance}%`);
    if (cur.rageMorePct > 0) extraMetaParts.push(`Rage +${cur.rageMorePct}% more`);
    if (cur.ancestralMorePct > 0) extraMetaParts.push(`Ancestral +${cur.ancestralMorePct}% more`);
    if (cur.overlapHits > 1) extraMetaParts.push(`${cur.overlapHits}× overlap`);
    if (cur.ailmentDps?.total > 0) extraMetaParts.push(`+${fmtNum(cur.ailmentDps.total)} Ailment DPS`);
    const extraMetaLine = extraMetaParts.length
      ? `<div class="skillPlaystyleMeta">${esc(extraMetaParts.join(" · "))}</div>`
      : "";
    return (
      psStrip +
      `<article class="card skillHeroCard">` +
      `<div class="skillHeroTop">` +
      `<div class="skillHeroTitle">` +
      `<div class="skillHeroNameRow"><h3 class="gemTipLink"${gemTipAttr(prof.name, "active")}>${esc(prof.name)}</h3><span class="weaponSrcChip" title="${esc(cur.weaponSource)}">${esc(cur.weaponSource)}</span></div>` +
      tagLineHtml +
      supLineHtml +
      `</div>` +
      `<div class="gemLvlControl">` +
      `<select id="statGemLevel" aria-label="Skill gem level">${lvlOpts}</select>` +
      bonusLvlHtml +
      `</div>` +
      `</div>` +
      `<div class="dpsMainRow">` +
      `<div class="dpsPrimary"><strong>${fmtNum(cur.dps)}</strong><span class="dpsUnit">DPS</span></div>` +
      dpsDeltaHtml +
      `</div>` +
      extraMetaLine +
      statStripHtml +
      renderAilmentApplicationStripHtml(cur.ailments, cur.hitDps, cur.dps) +
      `<div class="skillFactorLine">` +
      `<span>Inc ×${(1 + cur.effectiveIncreased / 100).toFixed(2)} · Spd ×${cur.speedFactor.toFixed(2)} · Crit ×${cur.critFactor.toFixed(2)} · More/Ex ×${cur.moreAndExtraFactor.toFixed(2)} · Pen ×${cur.penFactor.toFixed(2)}</span>` +
      `<span>${esc(ui.source.toUpperCase())}${ui.source !== "tree" ? " · SET " + ui.set : ""}</span>` +
      `</div>` +
      cmpStripHtml +
      damageReceipt(cur.damageFlow, prof.name) +
      `<details class="splitDetails" ${prof.overridden ? "open" : ""}>` +
      `<summary>Pre-gain conversion split (${BuildEval.DAMAGE_TYPES.filter((dt) => prof.split[dt] > 0).map((dt) => `${Math.round(prof.split[dt])}% ${BuildEval.TYPE_LABELS[dt]}`).join(" / ")})${prof.overridden ? " · Manual override" : " · Auto-derived"}</summary>` +
      `<div class="splitSliders">${splitHtml}</div>` +
      `<div class="actions">` +
      (prof.overridden ? btn("Reset auto split", "resetSplit", skillKey) : "") +
      `<small>PoE 2 estimate (${cur.gemScaling.kind === "spell" ? `Spell Lvl ${cur.effectiveGemLevel}` : `${cur.gemScaling.effectivenessPct}% attack eff.`} · +100% base crit bonus · ${psActive?.target === "mapping" ? "15% map" : "30% boss"} ele res).</small>` +
      `</div></details>` +
      `</article>`
    );
  })();

  // 2. Wasted / Unused Modifier Warnings (only shown when wasted mods exist)
  const curWasted = cur.wasted || [];
  const baseWasted = hasCmp ? cmp.baseline.wasted || [] : [];
  let wastedCard = "";
  if (curWasted.length || baseWasted.length) {
    wastedCard =
      `<article class="card wastedBox">` +
      `<small class="warn">WASTED / UNUSED MODIFIERS FOR ${esc(prof.name.toUpperCase())}</small>` +
      (curWasted.length
        ? `<ul class="warnList">` +
          curWasted
            .map(
              (w) =>
                `<li><b>+${w.value}${w.unit} ${esc(w.label)}</b> — ${esc(w.reason)}</li>`,
            )
            .join("") +
          `</ul>`
        : `<p class="pos">Current build has no wasted offensive modifiers for ${esc(prof.name)}.</p>`) +
      (hasDiff && baseWasted.length
        ? `<p class="mutedSmall"><b>${esc(otherBuild.name)}</b> also wastes: ${baseWasted.map((w) => `+${w.value}${w.unit} ${esc(w.label)}`).join(" · ")}</p>`
        : "") +
      `</article>`;
  }

  // 3. Modifiers Scaling <Skill> (NO duplicate Effective DPS Score row!)
  let offenseRows = cmp.rows.filter((r) => r.group === "offense" && r.id !== "dpsScore");
  if (hasCmp && ui.changesOnly) {
    offenseRows = offenseRows.filter((r) => Math.abs(r.delta) >= 0.005);
  } else if (!hasDiff) {
    const alwaysKeep = new Set(["effectiveInc", "speed", "critChance", "critDmg"]);
    offenseRows = offenseRows.filter(
      (r) => alwaysKeep.has(r.id) || Math.abs(r.current) >= 0.005,
    );
  }

  const showCmpCols = hasDiff;
  const condList = cur.agg.conditionalByCategory.offense || [];
  const tableRows = offenseRows.length
    ? offenseRows
        .map((r) => {
          const deltaCls =
            r.delta > 0.005 ? "pos" : r.delta < -0.005 ? "neg" : "muted";
          return (
            `<div class="cmpRow ${showCmpCols ? "hasCmp" : ""}">` +
            `<div><span>${esc(r.label)}</span>` +
            (r.detail ? `<small>${esc(r.detail)}</small>` : "") +
            `</div>` +
            `<b>${fmtVal(r.current, r.unit)}</b>` +
            (showCmpCols
              ? `<b>${fmtVal(r.baseline, r.unit)}</b>` +
                `<b class="${deltaCls}">${fmtSigned(r.delta, r.unit)}</b>`
              : "") +
            `</div>`
          );
        })
        .join("")
    : `<p class="mutedSmall">${ui.changesOnly && hasCmp ? "No offense changes for this skill." : "No offense modifiers found."}</p>`;

  const condHtml = condList.length
    ? `<details class="bucketDetails"><summary>Conditional offense modifiers (${condList.length})</summary>` +
      `<div class="rawList">` +
      condList
        .map((c) =>
          c.nodeId != null
            ? btn(
                `<span class="pill cond">Cond</span> ${esc(c.text)}<small>${esc(c.label)} · Tree</small>`,
                "node",
                c.nodeId,
                "wide",
              )
            : `<div class="rawGearRow"><span class="pill cond">Cond</span> ${esc(c.text)}<small>${esc(c.label)} · Gear</small></div>`,
        )
        .join("") +
      `</div></details>`
    : "";

  const offenseCard =
    `<article class="card bucketCard">` +
    `<div class="bucketHead"><div><h3>Modifiers Scaling ${esc(prof.name)}</h3><small>Weighted increased damage, speed, crit, penetration, gain-as-extra and ailments.</small></div>` +
    (condList.length ? `<span class="metaCount">${condList.length} conditional</span>` : "") +
    `</div>` +
    `<div class="cmpRow cmpHeader ${showCmpCols ? "hasCmp" : ""}">` +
    `<span>Modifier</span><b>Current</b>` +
    (showCmpCols ? `<b>Baseline</b><b>Delta</b>` : "") +
    `</div>` +
    tableRows +
    condHtml +
    (!hasDiff
      ? `<div class="verdictFoot">` +
        btn("View full tree totals, defences &amp; attributes →", "statTab", "totals", "ghostAct totalsJump") +
        `</div>`
      : "") +
    `</article>`;

  return heroCard + wastedCard + offenseCard;
}

function renderRotationDpsHtml(cmp, otherBuild, ui) {
  const rot = cmp.current;
  const w = cmp.weighted;
  const hasCmp = !!otherBuild;
  const hasDiff = hasCmp && !cmp.isIdentical;

  const lvlOpts = Array.from({ length: 20 }, (_, i) => i + 1)
    .map(
      (n) =>
        `<option value="${n}" ${n === w.gemLevel ? "selected" : ""}>Lvl ${n}</option>`,
    )
    .join("");

  let dpsDeltaHtml = "";
  if (hasDiff && (Math.abs(cmp.dpsDelta) >= 1 || Math.abs(cmp.dpsDeltaPct) >= 0.05)) {
    const cls = cmp.dpsDelta > 0 ? "pos" : cmp.dpsDelta < 0 ? "neg" : "muted";
    dpsDeltaHtml = `<span class="dpsDeltaInline ${cls}">${fmtSignedNum(cmp.dpsDelta)} (${fmtSigned(cmp.dpsDeltaPct, "%")})</span>`;
  }
  const statDelta = (val, fmtFn, threshold = 0.05) => {
    if (!hasDiff || Math.abs(val) < threshold) return "";
    const cls = val > 0 ? "pos" : "neg";
    return `<em class="statDelta ${cls}">${fmtFn(val)}</em>`;
  };

  const critMultPct = Math.round(100 + (w.effCritBonus || 0));
  const statStripHtml =
    `<div class="skillStatStrip">` +
    `<div class="skillStatCell"><small>AVG HIT</small><div><b>${fmtNum(w.avgHit)}</b>${statDelta(cmp.avgHitDelta, fmtSignedNum, 1)}</div><span class="statSub">${fmtNum(w.hitMin)}–${fmtNum(w.hitMax)}</span></div>` +
    `<div class="skillStatCell"><small>HIT / S</small><div><b>${w.hitsPerSec.toFixed(2)}/s</b>${statDelta(cmp.hitsPerSecDelta, (v) => fmtSigned(v, "/s"), 0.01)}</div><span class="statSub">Spd ×${w.speedFactor.toFixed(2)}</span></div>` +
    `<div class="skillStatCell"><small>CRIT</small><div><b>${w.effCritChance}% × ${critMultPct}%</b>${statDelta(cmp.critChanceDelta, (v) => fmtSigned(v, "%"), 0.05)}</div><span class="statSub">Base ${w.baseCritChance}%</span></div>` +
    `<div class="skillStatCell"><small>EFF. INC.</small><div><b>+${fmtVal(w.effectiveIncreased, "%")}</b>${statDelta(cmp.effectiveIncDelta, (v) => fmtSigned(v, "%"), 0.5)}</div><span class="statSub">More/Ex ×${w.moreAndExtraFactor.toFixed(2)}</span></div>` +
    `</div>`;

  const breakdownStrip =
    `<div class="rotBreakdownStrip" role="list" aria-label="Per-skill rotation contributions">` +
    rot.breakdown
      .map(
        (b) =>
          `<button class="rotSkillChip" data-a="inspectSkillDps" data-v="${b.skillIdx}" title="Inspect ${esc(b.name)} solo breakdown (${fmtNum(b.dps)} solo DPS)">` +
          `<span class="rotChipPct">${b.weight}%</span>` +
          `<span class="rotChipName">${esc(b.name)}</span>` +
          `<b class="rotChipVal">${fmtNum(b.contribution)}</b>` +
          `</button>`,
      )
      .join("") +
    `</div>`;

  const buffFx =
    typeof BuildEval.computeActiveBuffEffects === "function"
      ? BuildEval.computeActiveBuffEffects(typeof B !== "undefined" ? B : null, rot.playstyle, { gemLevel: ui.gemLevel })
      : { activeBuffs: [] };
  const buffLineHtml = buffFx.activeBuffs.length
    ? `<div class="skillPlaystyleMeta">Active buffs: ${esc(buffFx.activeBuffs.map((x) => `${x.name} ${x.uptimePct}%`).join(" · "))}</div>`
    : "";

  const psChips =
    rot.playstyle && typeof BuildEval.playstyleSummaryChips === "function"
      ? BuildEval.playstyleSummaryChips(rot.playstyle, typeof B !== "undefined" ? B : null).slice(0, 6)
      : ["Boss"];
  const psStrip =
    `<div class="psSummaryStrip">` +
    `<span class="psSummaryText"><small>Playstyle:</small> ${esc(psChips.join(" · "))}</span>` +
    btn("Edit →", "openPlaystyle", "", "ghostAct psEditLink") +
    `</div>`;

  let cmpStripHtml = "";
  if (hasCmp) {
    if (cmp.isIdentical) {
      cmpStripHtml = `<div class="skillCmpNote"><span>Pinned baseline matches current build — click nodes on the tree or tweak supports to see live rotation DPS diffs.</span></div>`;
    } else {
      const leadText =
        cmp.winner === "current"
          ? `Current leads by ${fmtSignedNum(cmp.dpsDelta)} Rotation DPS (${fmtSigned(cmp.dpsDeltaPct, "%")})`
          : cmp.winner === "baseline"
            ? `${esc(otherBuild.name)} leads by +${fmtNum(Math.abs(cmp.dpsDelta))} Rotation DPS (+${Math.abs(cmp.dpsDeltaPct)}%)`
            : `Tied in modeled Rotation DPS (${fmtSigned(cmp.dpsDeltaPct, "%")})`;
      const ptsPart =
        cmp.pointDelta !== 0
          ? ` · ${fmtSigned(cmp.pointDelta)} pts${cmp.dpsPerPoint != null ? ` (${fmtSignedNum(cmp.dpsPerPoint)} DPS/pt)` : ""}`
          : " · Same pts";
      const cls = cmp.winner === "current" ? "pos" : cmp.winner === "baseline" ? "neg" : "";
      cmpStripHtml =
        `<div class="skillVerdictStrip">` +
        `<span class="skillVerdictText ${cls}">${leadText}<em class="verdictPts">${esc(ptsPart)}</em></span>` +
        btn("View tree &amp; defence diff →", "statTab", "totals", "ghostAct totalsJump") +
        `</div>`;
    }
  }

  const heroCard =
    psStrip +
    `<article class="card skillHeroCard">` +
    `<div class="skillHeroTop">` +
    `<div class="skillHeroTitle">` +
    `<div class="skillHeroNameRow"><h3>Full Rotation (${rot.breakdown.length} skills)</h3><span class="weaponSrcChip">Whole-build weighted DPS</span></div>` +
    `</div>` +
    `<div class="gemLvlControl"><select id="statGemLevel" aria-label="Skill gem level">${lvlOpts}</select></div>` +
    `</div>` +
    `<div class="dpsMainRow">` +
    `<div class="dpsPrimary"><strong>${fmtNum(rot.dps)}</strong><span class="dpsUnit">ROTATION DPS</span></div>` +
    dpsDeltaHtml +
    `</div>` +
    buffLineHtml +
    breakdownStrip +
    statStripHtml +
    `<div class="skillFactorLine">` +
    `<span>Inc ×${(1 + w.effectiveIncreased / 100).toFixed(2)} · Spd ×${w.speedFactor.toFixed(2)} · Crit ×${w.critFactor.toFixed(2)} · More/Ex ×${w.moreAndExtraFactor.toFixed(2)} · Pen ×${w.penFactor.toFixed(2)}</span>` +
    `<span>${esc(ui.source.toUpperCase())}${ui.source !== "tree" ? " · SET " + ui.set : ""}</span>` +
    `</div>` +
    cmpStripHtml +
    `</article>`;

  let wastedCard = "";
  if (cmp.wasted.length || (hasDiff && cmp.baselineWasted.length)) {
    wastedCard =
      `<article class="card wastedBox">` +
      `<small class="warn">WASTED MODIFIERS (0% OF ROTATION)</small>` +
      (cmp.wasted.length
        ? `<ul class="warnList">${cmp.wasted.map((x) => `<li><b>+${x.value}${x.unit} ${esc(x.label)}</b> — scales 0% of your active rotation</li>`).join("")}</ul>`
        : `<p class="pos">No modifiers wasted across your entire rotation.</p>`) +
      `</article>`;
  }

  let offenseRows = cmp.rows;
  if (hasCmp && ui.changesOnly) {
    offenseRows = offenseRows.filter((r) => Math.abs(r.delta) >= 0.005);
  }
  const showCmpCols = hasDiff;
  const tableRows = offenseRows.length
    ? offenseRows
        .map((r) => {
          const deltaCls = r.delta > 0.005 ? "pos" : r.delta < -0.005 ? "neg" : "muted";
          return (
            `<div class="cmpRow ${showCmpCols ? "hasCmp" : ""}">` +
            `<div><span>${esc(r.label)}</span>${r.detail ? `<small>${esc(r.detail)}</small>` : ""}</div>` +
            `<b>${fmtVal(r.current, r.unit)}</b>` +
            (showCmpCols
              ? `<b>${fmtVal(r.baseline, r.unit)}</b><b class="${deltaCls}">${fmtSigned(r.delta, r.unit)}</b>`
              : "") +
            `</div>`
          );
        })
        .join("")
    : `<p class="mutedSmall">No rotation offense changes.</p>`;

  const offenseCard =
    `<article class="card bucketCard">` +
    `<div class="bucketHead"><div><h3>Modifiers Scaling Full Rotation</h3><small>Weighted across ${rot.breakdown.map((b) => `${b.weight}% ${esc(b.name)}`).join(" · ")}.</small></div></div>` +
    `<div class="cmpRow cmpHeader ${showCmpCols ? "hasCmp" : ""}"><span>Modifier</span><b>Current</b>${showCmpCols ? `<b>Baseline</b><b>Delta</b>` : ""}</div>` +
    tableRows +
    (!hasDiff
      ? `<div class="verdictFoot">${btn("View full tree totals, defences &amp; attributes →", "statTab", "totals", "ghostAct totalsJump")}</div>`
      : "") +
    `</article>`;

  return heroCard + wastedCard + offenseCard;
}

function statsView() {
  if (typeof setActiveRenderPanel === "function") setActiveRenderPanel("Stats");
  if (typeof BuildEval === "undefined") {
    return content("Passive stats", "Evaluator unavailable.", "");
  }
  if (typeof AtlasModIR !== "undefined" && typeof AtlasEngine !== "undefined" &&
      B.skills.some(g => AtlasModIR.triggerKind(g?.[0])) && !AtlasEngine.hasExtraData(["gemCurves"])) {
    AtlasEngine.ensureExtraData(["gemCurves"]).then(() => {
      if (isPanelVisible("Stats") && AtlasEngine.hasExtraData(["gemCurves"])) statsView();
    }).catch(() => {});
  }
  const others = db.builds
    .map((b, idx) => ({ b, idx }))
    .filter(({ idx }) => idx !== db.index);
  const activePsForSel = BuildEval.getPlaystyle(B);
  const rotSkillsCount = (activePsForSel?.rotation || []).filter(
    (r) => r && r.weight > 0 && r.skillIdx >= 0 && r.skillIdx < B.skills.length,
  ).length;
  const resolvedSkillSel = resolveStatsSkillSelection(B, statsUI);

  // Build comparison target options
  const cmpOptions = [{ id: "none", label: "No comparison" }];
  if (db.baseline) {
    cmpOptions.push({
      id: "baseline",
      label: "Pinned baseline · " + db.baseline.name,
      build: db.baseline,
    });
  }
  others.forEach(({ b, idx }, n) => {
    cmpOptions.push({
      id: "build:" + idx,
      label: n + 1 + " · " + b.name,
      build: b,
    });
  });

  if (statsUI.compareTarget === "auto") {
    statsUI.compareTarget = db.baseline ? "baseline" : "none";
  }
  if (!cmpOptions.some((o) => o.id === statsUI.compareTarget)) {
    statsUI.compareTarget = db.baseline ? "baseline" : "none";
  }

  const skillOptions = B.skills.length
    ? [
        ...(rotSkillsCount >= 2
          ? [{ i: "rotation", label: `Full Rotation (${rotSkillsCount} skills)` }]
          : []),
        ...B.skills.map((g, i) => ({
          i: String(i),
          label: g[0] + (g.length > 1 ? " (" + (g.length - 1) + " sup)" : ""),
        })),
      ]
    : [{ i: "0", label: "Generic Attack (no skills added)" }];

  if (statsUI.tab !== "totals" && statsUI.tab !== "skill") statsUI.tab = "totals";
  const isTotals = statsUI.tab === "totals";

  const controlsHtml = isTotals
    ? `<div class="adviceGrid cmpControls totalsControls">` +
      `<label>Filter<input id="totalsSearch" type="search" placeholder="Filter modifiers or nodes…" value="${esc(statsUI.search)}" autocomplete="off"></label>` +
      `<label>Compare against<select id="other">` +
      cmpOptions
        .map(
          (o) =>
            `<option value="${esc(o.id)}" ${o.id === statsUI.compareTarget ? "selected" : ""}>${esc(o.label)}</option>`,
        )
        .join("") +
      `</select></label>` +
      `</div>` +
      `<div class="cmpChecks">` +
      `<label class="inlineCheck"><input id="changesOnly" type="checkbox" ${statsUI.changesOnly ? "checked" : ""}> Changes only</label>` +
      `<label class="inlineCheck"><input id="includeCond" type="checkbox" ${statsUI.includeConditional ? "checked" : ""}> Include conditional</label>` +
      `</div>`
    : `<div class="adviceGrid cmpControls">` +
      `<label>Skill<select id="statSkill">` +
      skillOptions
        .map(
          (o) =>
            `<option value="${esc(o.i)}" ${String(o.i) === String(resolvedSkillSel) ? "selected" : ""}>${esc(o.label)}</option>`,
        )
        .join("") +
      `</select></label>` +
      `<label>Compare against<select id="other">` +
      cmpOptions
        .map(
          (o) =>
            `<option value="${esc(o.id)}" ${o.id === statsUI.compareTarget ? "selected" : ""}>${esc(o.label)}</option>`,
        )
        .join("") +
      `</select></label>` +
      `</div>` +
      `<div class="cmpChecks">` +
      `<label class="inlineCheck"><input id="changesOnly" type="checkbox" ${statsUI.changesOnly ? "checked" : ""}> Changes only</label>` +
      `<label class="inlineCheck"><input id="includeCond" type="checkbox" ${statsUI.includeConditional ? "checked" : ""}> Include conditional</label>` +
      `</div>`;

  content(
    "Stats",
    "Complete passive tree & build totals alongside multiplicative damage buckets, Max Hit, EHP, and focused skill-aware DPS evaluation.",
    `<div class="panelBar statsPanelBar">` +
      `<div class="barGroup" role="tablist" aria-label="Stats view mode">` +
      [
        ["totals", "Totals"],
        ["skill", "Skill DPS"],
      ]
        .map(([k, lbl]) =>
          btn(lbl, "statTab", k, "tabBtn" + (statsUI.tab === k ? " on" : "")),
        )
        .join("") +
      `</div>` +
      `<div class="barGroup statsRightGroup">` +
      `<div class="srcSeg recessedSeg" role="tablist" aria-label="Modifier source">` +
      [
        ["combined", "Combined"],
        ["tree", "Tree"],
        ["gear", "Gear"],
      ]
        .map(([k, lbl]) =>
          btn(lbl, "statSource", k, "srcBtn" + (statsUI.source === k ? " on" : "")),
        )
        .join("") +
      (statsUI.source !== "tree"
        ? `<span class="srcSep" aria-hidden="true"></span>` +
          ["I", "II"]
            .map((s) =>
              btn(s, "statSet", s, "srcBtn setBtn" + (statsUI.set === s ? " on" : "")),
            )
            .join("")
        : "") +
      `</div>` +
      `<button type="button" class="ghostAct accent iconCompact" data-a="pinBaseline" title="${db.baseline ? "Re-pin baseline HUD" : "Pin baseline HUD"}" aria-label="${db.baseline ? "Re-pin baseline" : "Pin baseline"}">` +
      `<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="4.5"/><path d="M8 1.5v2.2M8 12.3v2.2M1.5 8h2.2M12.3 8h2.2"/></svg>` +
      `</button>` +
      (db.baseline
        ? `<button type="button" class="ghostAct iconCompact" data-a="clearBaseline" title="Clear pinned baseline" aria-label="Clear pinned baseline">×</button>`
        : "") +
      `<button type="button" class="ghostAct iconCompact" data-a="analyze" title="Branch costs &amp; efficiency">Branches ↗</button>` +
      `</div>` +
      `</div>` +
      (isTotals
        ? `<div id="totalsTop"></div>` + controlsHtml + `<div id="table"></div>`
        : controlsHtml + `<div id="table"></div>`),
  );

  function renderTable() {
    const selectedCmp = cmpOptions.find((o) => o.id === statsUI.compareTarget);
    const otherBuild = selectedCmp?.build || null;
    const activePlaystyle = BuildEval.getPlaystyle(B);
    const evalOpts = {
      source: statsUI.source,
      set: statsUI.set,
      includeConditional: statsUI.includeConditional,
      playstyle: activePlaystyle,
      usePlaystyle: true,
    };

    if (isTotals) {
      const totals = BuildEval.compareTotals(B, otherBuild, {
        ...evalOpts,
        gemLevel: statsUI.gemLevel,
      });
      const rendered = renderTotalsHtml(totals, statsUI, otherBuild);
      const topEl = $("#totalsTop");
      if (topEl) {
        topEl.innerHTML = rendered.summaryHtml;
        renderTriggerReceipt(topEl, totals.receipt?.triggerLoops);
        const manualRage = topEl.querySelector("#manualRage");
        if (manualRage) manualRage.onchange = () => setRageMode("manual", Number(manualRage.value));
        // Bind live 60fps Context Adjustments controls inside #totalsTop
        const syncContextAfterEdit = (rerenderAll = true) => {
          if (typeof BuildEval !== "undefined" && BuildEval.invalidateCache) BuildEval.invalidateCache();
          if (typeof invalidatePowerMap === "function") invalidatePowerMap();
          if (typeof persist === "function") persist();
          if (typeof AtlasBridge !== "undefined" && AtlasBridge.scheduleSync) AtlasBridge.scheduleSync();
          if (rerenderAll) {
            renderTable();
            if (typeof rerenderOtherOverlays === "function") rerenderOtherOverlays("Stats");
            if (typeof draw === "function" && page === "Tree") draw();
          } else {
            const liveCtx = computeStatsContextEval(B, totals);
            if (!liveCtx) return;
            const cd = liveCtx.contextDelta;
            const stripVal = topEl.querySelector(".ctxStripVal");
            if (stripVal) {
              stripVal.textContent = `${fmtSignedNum(cd.dpsExpected)} est.`;
              stripVal.className = `ctxStripVal ${cd.dpsExpected > 0.5 ? "pos" : cd.dpsExpected < -0.5 ? "neg" : "muted"}`;
            }
            const stripRng = topEl.querySelector(".ctxStripRange");
            if (stripRng && liveCtx.assumptions.length) {
              stripRng.textContent = `(${fmtSignedNum(cd.dpsLow)} – ${fmtSignedNum(cd.dpsHigh)})`;
            }
            const stripComb = topEl.querySelector(".ctxStripComb b");
            if (stripComb) {
              stripComb.textContent = fmtNum(liveCtx.combined.dpsExpected);
            }
            const vBase = liveCtx.verified.dps || 0;
            liveCtx.assumptions.forEach((_, i) => {
              const dEl = topEl.querySelector(`[data-ctx-delta="${i}"]`);
              const per = cd.perAssumption[i];
              if (!dEl || !per || per.stale || !per.enabled) return;
              const pct = vBase > 0 ? (per.dpsExpected / vBase) * 100 : 0;
              dEl.className = `ctxCardDelta ${per.dpsExpected > 0.5 ? "pos" : per.dpsExpected < -0.5 ? "neg" : ""}`;
              dEl.innerHTML = `<b>${esc(fmtSignedNum(per.dpsExpected))} DPS</b><em class="ctxDeltaPct">(${esc(fmtSigned(pct, "%"))})</em>`;
            });
          }
        };

        topEl.querySelectorAll("input[data-ctx-idx][data-ctx-field]").forEach((inp) => {
          const applyVal = (commit) => {
            const idx = Number(inp.dataset.ctxIdx);
            const field = inp.dataset.ctxField;
            if (!Array.isArray(B.contextAssumptions) || !B.contextAssumptions[idx]) return;
            const num = parseFloat(inp.value);
            if (!Number.isFinite(num)) return;
            const cur = { ...B.contextAssumptions[idx] };
            const modIr = typeof AtlasModIR !== "undefined" ? AtlasModIR : null;
            const bnd = modIr?.ASSUMPTION_BOUNDS?.[cur.kind] || { min: 0, max: 100000 };
            const clamped = Math.max(bnd.min, Math.min(bnd.max, num));
            cur[field] = clamped;
            if (field === "low") {
              if (cur.expected < clamped) cur.expected = clamped;
              if (cur.high < cur.expected) cur.high = cur.expected;
            } else if (field === "expected") {
              if (cur.low > clamped) cur.low = clamped;
              if (cur.high < clamped) cur.high = clamped;
            } else if (field === "high") {
              if (cur.expected > clamped) cur.expected = clamped;
              if (cur.low > cur.expected) cur.low = cur.expected;
            }
            if (modIr?.validateAssumption) {
              const chk = modIr.validateAssumption(cur);
              if (!chk.valid) return;
              B.contextAssumptions[idx] = chk.assumption;
            } else {
              B.contextAssumptions[idx] = cur;
            }
            syncContextAfterEdit(commit);
          };
          inp.oninput = () => applyVal(false);
          inp.onchange = () => applyVal(true);
        });

        topEl.querySelectorAll("input[data-ctx-toggle]").forEach((chk) => {
          chk.onchange = () => {
            const idx = Number(chk.dataset.ctxToggle);
            if (!Array.isArray(B.contextAssumptions) || !B.contextAssumptions[idx]) return;
            B.contextAssumptions[idx] = {
              ...B.contextAssumptions[idx],
              enabled: chk.checked,
            };
            syncContextAfterEdit(true);
          };
        });

        const optToggle = topEl.querySelector("#ctxOptInToggle");
        if (optToggle) {
          optToggle.onchange = () => {
            B.includeContextInOptimizer = Boolean(optToggle.checked);
            if (!B.includeContextInOptimizer) delete B.includeContextInOptimizer;
            syncContextAfterEdit(true);
          };
        }

        const receiptBtn = topEl.querySelector('[data-receipt-trigger="defence"]');
        if (receiptBtn && totals.receipt) {
          receiptBtn.onmouseenter = () => showReceiptHoverCard(receiptBtn, totals.receipt);
          receiptBtn.onmouseleave = () => hideReceiptHoverCard();
          receiptBtn.onfocus = () => showReceiptHoverCard(receiptBtn, totals.receipt);
          receiptBtn.onblur = () => hideReceiptHoverCard();
          receiptBtn.onclick = (e) => {
            e.stopPropagation();
            openReceiptPopover(receiptBtn, totals.receipt, (nextOverride) => {
              const curPs = BuildEval.getPlaystyle(B);
              const nextPs = structuredClone(curPs);
              nextPs.defenceSetOverride = nextOverride;
              B.playstyle = BuildEval.normalizePlaystyle(nextPs, B);
              if (BuildEval.invalidateCache) BuildEval.invalidateCache();
              if (typeof invalidatePowerMap === "function") invalidatePowerMap();
              if (typeof invalidateGearDeltaCache === "function") invalidateGearDeltaCache();
              if (typeof cached !== "undefined") cached = null;
              if (typeof persist === "function") persist();
              if (typeof AtlasBridge !== "undefined" && AtlasBridge.scheduleSync) AtlasBridge.scheduleSync();
              renderTable();
              if (typeof renderDiffBar === "function") renderDiffBar();
              if (typeof rerenderOtherOverlays === "function") rerenderOtherOverlays("Stats");
              if (typeof draw === "function" && page === "Tree") draw();
            });
          };
        }
      }
      $("#table").innerHTML = rendered.tableHtml;
      return;
    }

    const curSel = resolveStatsSkillSelection(B, statsUI);
    if (curSel === "rotation" && typeof BuildEval.compareRotations === "function") {
      const rotCmp = BuildEval.compareRotations(B, otherBuild || B, {
        ...evalOpts,
        gemLevel: statsUI.gemLevel,
      });
      $("#table").innerHTML = renderRotationDpsHtml(rotCmp, otherBuild, statsUI);
      renderTriggerReceipt($("#table"), rotCmp.current.triggerLoops);
      if ($("#statGemLevel")) {
        $("#statGemLevel").onchange = (e) => {
          statsUI.gemLevel = Number(e.target.value) || null;
          if (typeof invalidatePowerMap === "function") invalidatePowerMap();
          if (typeof invalidateGearDeltaCache === "function") invalidateGearDeltaCache();
          if (typeof renderDiffBar === "function") renderDiffBar();
          if (typeof draw === "function" && page === "Tree") draw();
          renderTable();
          if (typeof rerenderOtherOverlays === "function") rerenderOtherOverlays("Stats");
        };
      }
      return;
    }

    const skillGroup = B.skills[curSel] || ["Generic Attack"];
    const skillKey = skillGroup[0];
    const overrides = statsUI.splitOverrides[skillKey] || null;
    const cmp = BuildEval.compareBuilds(B, otherBuild || B, skillGroup, {
      ...evalOpts,
      skillIdx: curSel,
      overrides,
      gemLevel: statsUI.gemLevel,
    });
    $("#table").innerHTML = renderSkillDpsHtml(cmp, otherBuild, statsUI);
    if (typeof AtlasModIR !== "undefined" && B.skills.some(g => AtlasModIR.triggerKind(g[0]))) {
      renderTriggerReceipt($("#table"), BuildEval.evaluateRotation(B, { ...evalOpts, gemLevel: statsUI.gemLevel }).triggerLoops);
    }

    if ($("#statGemLevel")) {
      $("#statGemLevel").onchange = (e) => {
        statsUI.gemLevel = Number(e.target.value) || null;
        if (typeof invalidatePowerMap === "function") invalidatePowerMap();
        if (typeof invalidateGearDeltaCache === "function") invalidateGearDeltaCache();
        if (typeof renderDiffBar === "function") renderDiffBar();
        if (typeof draw === "function" && page === "Tree") draw();
        renderTable();
        if (typeof rerenderOtherOverlays === "function") rerenderOtherOverlays("Stats");
      };
    }

    // Bind damage split override sliders
    $("#table")
      .querySelectorAll("input[data-split]")
      .forEach((el) => {
        el.oninput = () => {
          const curSplit = { ...cmp.current.profile.split };
          curSplit[el.dataset.split] = Number(el.value);
          statsUI.splitOverrides[skillKey] = curSplit;
          renderTable();
        };
      });
  }

  if ($("#statSkill")) {
    $("#statSkill").onchange = (e) => {
      const rawV = e.target.value;
      statsUI.skillIdx = rawV === "rotation" ? "rotation" : Number(rawV) || 0;
      if (typeof renderDiffBar === "function") renderDiffBar();
      renderTable();
    };
  }
  if ($("#other")) {
    $("#other").onchange = (e) => {
      statsUI.compareTarget = e.target.value;
      renderTable();
    };
  }
  if ($("#changesOnly")) {
    $("#changesOnly").onchange = (e) => {
      statsUI.changesOnly = e.target.checked;
      renderTable();
    };
  }
  if ($("#includeCond")) {
    $("#includeCond").onchange = (e) => {
      statsUI.includeConditional = e.target.checked;
      if (typeof invalidatePowerMap === "function") invalidatePowerMap();
      if (typeof invalidateGearDeltaCache === "function") invalidateGearDeltaCache();
      if (typeof renderDiffBar === "function") renderDiffBar();
      if (typeof draw === "function" && page === "Tree") draw();
      renderTable();
      if (typeof rerenderOtherOverlays === "function") rerenderOtherOverlays("Stats");
    };
  }
  if ($("#totalsSearch")) {
    $("#totalsSearch").oninput = (e) => {
      statsUI.search = e.target.value;
      renderTable();
    };
  }
  renderTable();
}

let skillsAddOpen = false,
  skillsAddQuery = "",
  skillsTagFilter = "",
  skillPickerIdx = -1,
  skillPickerTag = "",
  skillPickerQuery = "",
  skillPickerShowAll = false,
  skillSwapPending = null,
  skillsGemCurvesRequested = false,
  skillsGemTagsHooked = false;

function gemMatchesCanonicalTag(name, kindHint, tagId) {
  if (!tagId) return true;
  if (typeof AtlasGemTags === "undefined" || !AtlasGemTags.isReady || !AtlasGemTags.isReady()) {
    return true;
  }
  const rec = AtlasGemTags.getGemTags(name, kindHint);
  return Boolean(rec && Array.isArray(rec.tags) && rec.tags.includes(tagId));
}

function collectBuildGemFilterTags(build, limit = 8) {
  if (typeof AtlasGemTags === "undefined" || !AtlasGemTags.isReady || !AtlasGemTags.isReady()) {
    return [];
  }
  const counts = new Map();
  for (const grp of build?.skills || []) {
    if (!grp || !grp[0]) continue;
    const display = AtlasGemTags.getDisplayTags(grp[0], "active", 6);
    for (const t of display) {
      counts.set(t.id, (counts.get(t.id) || 0) + 2);
    }
    for (const sup of grp.slice(1)) {
      const sRec = AtlasGemTags.getSupportTags(sup);
      for (const tid of (sRec?.mechanics || []).slice(0, 3)) {
        counts.set(tid, (counts.get(tid) || 0) + 1);
      }
    }
  }
  const sorted = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([id]) => AtlasGemTags.getTagMeta(id))
    .filter(Boolean);
  if (sorted.length < limit) {
    const seen = new Set(sorted.map((t) => t.id));
    for (const pop of AtlasGemTags.listPopularTags(limit)) {
      if (!seen.has(pop.id)) {
        seen.add(pop.id);
        sorted.push(pop);
      }
      if (sorted.length >= limit) break;
    }
  }
  return sorted.slice(0, limit);
}

function computeSkillCostReadout(build, skillIdx, ev, role, opts = ev || {}) {
  const row = opts.defences?.budget?.breakdown.find(r => r.idx === skillIdx);
  if (row) {
    const label = row.lifePct ? `${row.lifePct}% Life` : `${row.total} Spirit`;
    return { kind:"spirit", label, value:row.total };
  }
  const price = typeof BuildEval !== "undefined" && BuildEval.skillCost?.(build, skillIdx, ev, opts.agg, opts.defences);
  if (!price) {
    // Legacy embeds can load the Skills panel without ModIR or gem curves.
    const perUse = role?.isBuffLike ? 0 : Math.round(8 + (ev?.gemLevel || 13)*1.4);
    const perSec = +(perUse*(ev?.hitsPerSec || 1)).toFixed(1);
    return { kind:"mana", perUse, perSec, label:`~${perSec} Mana/s` };
  }
  const show = (mana,life) => [mana && mana+" Mana",life && life+" Life"].filter(Boolean).join(" + ");
  const perSec = show(price.costPerSec,price.lifeCostPerSec);
  return { kind:"mana", perUse:price.costPerUse, perSec:price.costPerSec, label:perSec ? perSec+"/s" : "Free",
    sub:perSec ? show(price.costPerUse,price.lifeCostPerUse)+"/use" : "Free" };
}

function computeLinkedSupportContribs(build, skillIdx, baseEval, evalOpts) {
  const grp = build?.skills?.[skillIdx] || [];
  if (grp.length <= 1 || typeof BuildEval === "undefined") return [];
  const disabledSet = BuildEval.getDisabledSupportsForGroup
    ? BuildEval.getDisabledSupportsForGroup(build, grp, skillIdx)
    : new Set();
  const baseDps = baseEval?.dpsRaw || 0;
  const out = [];
  for (let j = 1; j < grp.length; j++) {
    const supName = grp[j];
    const isDisabled = disabledSet.has(String(supName || "").toLowerCase());
    let contribPct = 0;
    if (baseDps > 0) {
      const nextDisabled = new Set(disabledSet);
      if (isDisabled) nextDisabled.delete(String(supName).toLowerCase());
      else nextDisabled.add(String(supName).toLowerCase());
      const nextMeta = Array.isArray(build.skillMeta) ? build.skillMeta.slice() : [];
      nextMeta[skillIdx] = { ...(nextMeta[skillIdx] || {}), disabled: [...nextDisabled] };
      const simBuild = { ...build, skillMeta: nextMeta };
      const simEv = BuildEval.evaluateSkill(simBuild, grp, { ...evalOpts, skillIdx });
      if (isDisabled) {
        contribPct = +((simEv.dpsRaw / baseDps - 1) * 100).toFixed(1);
      } else if (simEv.dpsRaw > 0) {
        contribPct = +((baseDps / simEv.dpsRaw - 1) * 100).toFixed(1);
      }
    }
    const meta =
      typeof SupportAdvisor !== "undefined" && SupportAdvisor.getMetaByName
        ? SupportAdvisor.getMetaByName(supName)
        : null;
    const costInfo =
      meta && SupportAdvisor.getSupportCostInfo
        ? SupportAdvisor.getSupportCostInfo(meta)
        : { costMultiplier: 100, spiritCost: 0 };
    out.push({
      linkIdx: j,
      name: supName,
      disabled: isDisabled,
      contribPct,
      costInfo,
    });
  }
  return out;
}

// Use the same enabled sockets and attributes as the engine.
// A triggered active spell and a colourless support consume no attribute.
function supportCapacity(build, defences) {
  const counts = (defences.links || AtlasEngine.getBuildEval().resolveBuildLinks(build,defences,"I")).used;
  return Object.entries(counts).map(([color, used]) => {
    const attribute = defences["total" + color[0].toUpperCase() + color.slice(1)];
    return { color, used, max: Math.floor(attribute / 5) };
  });
}

function capacityStrip(build, defences, set) {
  if (!defences || typeof AtlasEngine === "undefined" || !AtlasEngine.getGemCurve) return "";
  const counts = supportCapacity(build, defences);
  return `<div class="skCapacity" title="Five points per enabled coloured support · Disabled sockets are excluded">
    <span>Support capacity${set ? " · " + set : ""}</span>
    ${counts.map(({color, used, max}) => `<b class="gem-${color}${used > max ? " over" : ""}">${color.toUpperCase()} ${used}/${max}</b>`).join("")}
  </div>`;
}

function gemSocket(name, kind = "support") {
  const color = typeof AtlasEngine !== "undefined" && AtlasEngine.getGemCurve?.(name, kind)?.color;
  return `<span aria-hidden="true" class="gemSocket gem-${color || "none"}">${kind === "active" ? "✦" : "◆"}</span>`;
}

function pickerTagLabel(id) {
  return ({ area_of_effect: "AoE", critical: "Crit", speed: "Speed" })[id] ||
    AtlasGemTags.getTagMeta(id)?.label || id;
}

// PoB 2 CalcTools.lua: postfix operators combine terms, remaining terms are alternatives.
function supportsSkillTypes(active, support) {
  return SupportAdvisor.supportsSkillTypes(active, support);
}

function supportFamilies(name) {
  const curve = AtlasEngine.getGemCurve(name, "support");
  if (curve?.gemFamily) return curve.gemFamily.split(/,\s*/);
  return [SupportAdvisor.getMetaByName(name)?.family || name];
}

function supportConflict(group, name) {
  const families = supportFamilies(name);
  return group.slice(1).some(link => supportFamilies(link).some(id => families.includes(id)));
}

// Use the engine's actual targets (including secondary effects and
// triggered spells). Recommendation heuristics rank, but do not veto links.
function supportSocketCheck(build,i,options) {
  const socketContext = SupportAdvisor.socketContext(build,i,options);
  const {defences,set,extraLineage} = socketContext;
  const group = build.skills[i], skills = build.skills.slice();
  const engine = AtlasEngine.getBuildEval();
  return name => {
    if (supportConflict(group,name)) return "Family in use";
    const curve = AtlasEngine.getGemCurve(name,"support");
    if (curve?.isLineage && SupportAdvisor.lineageInUse(build,i,name,{socketContext})) return "Lineage in use";
    skills[i] = [...group,name];
    const links = engine.resolveBuildLinks({...build,skills},defences,set,extraLineage);
    const issue = links.issues.find(x=>x.skillIdx===i && x.socket===group.length);
    if (issue?.code === "over_capacity") return "Over capacity";
    return links.groups[i].some(l=>l.i===group.length) ? "" : "Incompatible";
  };
}

// Score once per build render. Filter this snapshot locally while typing.
function supportPickerRows(build, i, options, utility) {
  const { allScored } = SupportAdvisor.recommendForSkill(build, i, {
    ...options, includeAll: true, skipEnablerRecipes: true,
  });
  const check = supportSocketCheck(build,i,options);
  const linked = build.skills[i].slice(1);
  return allScored.map(r => {
    const curve = AtlasEngine.getGemCurve(r.name, "support");
    const tags = [...(AtlasGemTags.getSupportTags(r.name)?.tags || [])];
    const stats = (curve?.statLines || []).map(line => line.text);
    if (stats.some(text => /\bspeed\b/i.test(text))) tags.push("speed");
    const search = [r.name, r.meta.desc, ...stats, ...r.meta.tags, ...tags,
      ...tags.map(pickerTagLabel), ...tags.map(id => id.replaceAll("_", " "))].join(" ").toLowerCase();
    const status = linked.includes(r.name) ? "Socketed"
      : check(r.name);
    return { ...r, compatible: !status, status, search, tags, color: curve?.color, dpsGainPct: utility ? 0 : r.dpsGainPct };
  }).sort((a, b) => Number(!!a.status) - Number(!!b.status) ||
    b.dpsGainPct - a.dpsGainPct || a.name.localeCompare(b.name));
}

function filterSupportRows(rows, query, tag, showAll) {
  const q = query.trim().toLowerCase();
  return rows.filter(r => (showAll || r.compatible) &&
    (!tag || r.color === tag || r.tags.includes(tag)) && r.search.includes(q));
}

function supportPickerContents({rows, i, canAdd, contribs}) {
  const tags = new Set(rows.filter(r => r.compatible).flatMap(r => r.tags));
  const common = ["attack", "melee", "spell", "cold", "fire", "lightning", "area_of_effect", "critical", "speed", "rage", "freeze", "bleed", "poison", "minion", "duration"];
  const filters = ["", "str", "dex", "int", ...common.filter(id => tags.delete(id)),
    ...[...tags].sort((a,b) => pickerTagLabel(a).localeCompare(pickerTagLabel(b)))];
  const chips = filters.map(id => {
    const label = !id ? "All" : ["str","dex","int"].includes(id) ? id.toUpperCase() : pickerTagLabel(id);
    return `<button type="button" class="gem-${esc(id)}" data-picker-tag="${esc(id)}" aria-pressed="${skillPickerTag === id}">${esc(label)}</button>`;
  }).join("");
  const matches = filterSupportRows(rows, skillPickerQuery, skillPickerTag, skillPickerShowAll);
  return `<div class="skSupTagStrip" aria-label="Filter supports by tag" role="group">${chips}</div>
    <div class="skPickerList">${matches.map(r => renderRecRow(r, i, canAdd, contribs, true)).join("") ||
      '<p class="mutedSmall">No matches. Clear filters or show all supports.</p>'}</div>`;
}

function renderRecRow(r, skillIdx, canAdd, linkedContribs = [], compact = false) {
  const isNeedsEnabler = r.preconditionStatus === "needs_enabler";
  const impactPill = isNeedsEnabler
    ? `<span class="pill need">${esc(r.preconditionBadge || "Needs Enabler")}</span>`
    : r.dpsGainPct > 0.05
      ? `<span class="pill pos">+${r.dpsGainPct}% DPS</span>`
      : r.dpsGainPct < -0.05
        ? `<span class="pill neg">${r.dpsGainPct}% DPS</span>`
        : `<span class="pill tag">Utility / Enabler</span>`;
  const costBadge =
    r.spiritCost > 0
      ? `<span class="recCost">+${r.spiritCost} Spirit</span>`
      : r.costMultiplier && r.costMultiplier !== 100
        ? `<span class="recCost">Mana ×${(r.costMultiplier / 100).toFixed(2)}</span>`
        : "";
  const tierLabel = r.isLineage ? "Lineage" : r.tier ? "T" + r.tier : "";
  const enabledCueHtml =
    !isNeedsEnabler && Array.isArray(r.enabledBy) && r.enabledBy.length
      ? `<div class="recSourceCue${r.preconditionStatus === "partial" ? " partial" : ""}">Enabled by: ${esc(r.enabledBy.slice(0, 2).join(", "))}${r.preconditionDetail ? ` · ${esc(r.preconditionDetail)}` : ""}</div>`
      : "";
  const recipe = isNeedsEnabler ? (r.enablerRecipe || r.opportunityCost || null) : null;
  const recipeHtml = recipe?.recipeText
    ? `<div class="recRecipe ${!recipe.viable ? "nonviable" : recipe.worthUnlocking ? "win" : "skip"}">${esc(recipe.recipeText)}</div>`
    : "";
  const reasonsHtml = !isNeedsEnabler && r.reasons.length
    ? `<div class="recReasons">${r.reasons.map((x) => `<span class="recReasonChip">${annotateGemTextSafe(x)}</span>`).join("")}</div>`
    : "";
  const warnHtml = !isNeedsEnabler && r.warnings.length
    ? `<div class="recWarn">⚠ ${r.warnings.map((w) => annotateGemTextSafe(w)).join(" · ")}</div>`
    : "";
  const downHtml =
    !isNeedsEnabler && !r.warnings.length && r.downsides.length
      ? `<small class="recDown">Tradeoff: ${r.downsides.map((d) => annotateGemTextSafe(d)).join(" · ")}</small>`
      : "";

  const isSwapOpen =
    !canAdd &&
    skillSwapPending &&
    skillSwapPending.skillIdx === skillIdx &&
    skillSwapPending.gemIndex === r.gemIndex;
  let swapRowHtml = "";
  if (isSwapOpen && linkedContribs.length) {
    const enabledContribs = linkedContribs.filter((c) => !c.disabled);
    const lowest = enabledContribs.length
      ? enabledContribs.reduce((a, b) => (b.contribPct < a.contribPct ? b : a), enabledContribs[0])
      : linkedContribs[0];
    swapRowHtml =
      `<div class="skSwapRow">` +
      `<small>Replace:</small>` +
      linkedContribs
        .map((c) => {
          const isLow = lowest && c.linkIdx === lowest.linkIdx;
          const pctStr =
            c.contribPct > 0.05
              ? ` +${c.contribPct}%`
              : c.contribPct < -0.05
                ? ` ${c.contribPct}%`
                : " Util";
          return (
            `<button class="skSwapChoice${isLow ? " isLowest" : ""}" data-a="applySwapSupport" data-v="${esc(`${skillIdx},${c.linkIdx},${r.gemIndex}`)}"${gemTipAttr(c.name, "support")} type="button">` +
            `${esc(c.name)}<em>${esc(pctStr)}${isLow ? " · lowest" : ""}</em>` +
            `</button>`
          );
        })
        .join("") +
      btn("Cancel", "cancelSwapSupport", "", "ghostAct") +
      `</div>`;
  }

  if (compact) {
    const labels = r.tags.slice(0, 3).map(id => `<small>${esc(pickerTagLabel(id))}</small>`).join("");
    return `<div class="skChoice">
      ${gemSocket(r.name)}
      <div><b${gemTipAttr(r.name, "support")}>${esc(r.name)}</b><div>${labels}</div></div>
      ${r.status ? `<small>${r.status}</small>` : impactPill +
        (canAdd ? btn("+ Socket", "quickAddSupport", skillIdx + "," + r.gemIndex, "ghostAct accent")
          : btn("Swap", "startSwapSupport", skillIdx + "," + r.gemIndex, "ghostAct accent"))}
      ${swapRowHtml}
    </div>`;
  }

  return (
    `<div class="recItem${r.compatible === false ? " isIncompat" : ""}${isNeedsEnabler ? " isNeedsEnabler" : ""}">` +
    `<div class="recTop">` +
    `<div class="recName"><b${gemTipAttr(r.name, "support")}>${esc(r.name)}</b>` +
    (tierLabel ? `<span class="recTier">${tierLabel}</span>` : "") +
    impactPill +
    costBadge +
    `</div>` +
    (canAdd
      ? btn("+ Add", "quickAddSupport", skillIdx + "," + r.gemIndex, "ghostAct accent")
      : btn(isSwapOpen ? "Picking…" : "Swap", "startSwapSupport", skillIdx + "," + r.gemIndex, "ghostAct accent")) +
    `</div>` +
    enabledCueHtml +
    recipeHtml +
    reasonsHtml +
    warnHtml +
    downHtml +
    swapRowHtml +
    `</div>`
  );
}

function wirePlaystyleControls(container, saveFn) {
  if (!container || typeof BuildEval === "undefined") return;
  const activeSet = () => typeof statsUI !== "undefined" ? statsUI.set : "I";
  const readPlaystyle = () => BuildEval.getPlaystyle(B, { set: activeSet() });
  const curPs = readPlaystyle();
  const applyBtn = container.querySelector("#psApplyText");
  if (applyBtn) {
    applyBtn.onclick = () => {
      const text = container.querySelector("#psNotes")?.value || "";
      const compiled = BuildEval.parsePlaystyleText(text, B);
      saveFn(compiled.playstyle);
    };
  }
  const autoBtn = container.querySelector("#psAutoDetect");
  if (autoBtn) {
    autoBtn.onclick = () => {
      delete B.playstyle;
      const inferred = BuildEval.inferPlaystyle(B, { set: activeSet() });
      saveFn(inferred);
    };
  }
  container.querySelectorAll("[data-ps-target]").forEach((el) => {
    el.onclick = () => {
      const next = structuredClone(curPs);
      next.target = el.dataset.psTarget === "mapping" ? "mapping" : "boss";
      next.pinnaclePoise = el.dataset.psTarget === "pinnacle";
      saveFn(next);
    };
  });
  container.querySelectorAll("[data-ps-state]").forEach((el) => {
    el.onclick = () => {
      const key = el.dataset.psState;
      const next = structuredClone(curPs);
      const cur = next.states[key];
      next.states[key] = !(cur === true || (typeof cur === "number" && cur > 0));
      next.manualOverrides = { ...(next.manualOverrides || {}), [key]: true };
      saveFn(next);
    };
  });
  container.querySelectorAll("[data-ps-counter]").forEach((el) => {
    el.onchange = () => {
      const key = el.dataset.psCounter;
      const next = structuredClone(curPs);
      next.states[key] = Number(el.value) || 0;
      if (key === "rage") {
        next.rageMode = "manual";
        if (next.pinnedStates) delete next.pinnedStates.rage;
      }
      next.manualOverrides = { ...(next.manualOverrides || {}), [key]: true };
      saveFn(next);
    };
  });
  container.querySelectorAll("[data-ps-mech]").forEach((el) => {
    el.onchange = () => {
      const key = el.dataset.psMech;
      const next = structuredClone(curPs);
      next.mechanics[key] = Number(el.value) || 0;
      saveFn(next);
    };
  });
  // Auto 100% | Free mode switch
  container.querySelectorAll("[data-ps-rot-mode]").forEach((el) => {
    el.onclick = () => {
      const mode = el.dataset.psRotMode === "free" ? "free" : "auto";
      const next = structuredClone(readPlaystyle());
      next.rotationMode = mode;
      if (mode === "auto" && typeof BuildEval.rebalanceRotationWeights === "function") {
        const dmgIndices = [];
        (B.skills || []).forEach((g, idx) => {
          if (!g || !g[0]) return;
          if (!BuildEval.classifySkillRole(g).isBuffLike) dmgIndices.push(idx);
        });
        if (dmgIndices.length) {
          const map = new Map((next.rotation || []).map((r) => [r.skillIdx, r.weight]));
          const rawW = dmgIndices.map((idx) => map.get(idx) || 0);
          const sum = rawW.reduce((a, b) => a + b, 0);
          const seedPos = Math.max(0, rawW.findIndex((w) => w > 0));
          const seedVal = sum > 0 ? Math.round((rawW[seedPos] / sum) * 100) : 100;
          const reb = BuildEval.rebalanceRotationWeights(rawW, seedPos, seedVal, []);
          next.rotation = dmgIndices
            .map((idx, pos) => ({ skillIdx: idx, weight: reb.weights[pos] }))
            .filter((r) => r.weight > 0);
        }
      }
      saveFn(next);
    };
  });

  // Lock/unlock individual rotation weight sliders
  container.querySelectorAll("[data-ps-lock]").forEach((el) => {
    el.onclick = () => {
      const idx = String(Number(el.dataset.psLock));
      const next = structuredClone(readPlaystyle());
      next.rotationLocks = { ...(next.rotationLocks || {}) };
      if (next.rotationLocks[idx]) delete next.rotationLocks[idx];
      else next.rotationLocks[idx] = true;
      saveFn(next);
    };
  });

  // Live zero-jitter Auto 100% (largest-remainder) & Free rotation sliders
  const rotSliders = [...container.querySelectorAll("[data-ps-rot]")];
  const dmgSkillOrder = rotSliders.map((s) => Number(s.dataset.psRot));
  const cueEl = container.querySelector("[data-ps-rot-cue]");

  const applyPlaystyleRotSlider = (changedSlider, commit) => {
    const idx = Number(changedSlider.dataset.psRot);
    const val = Math.max(0, Math.min(100, Math.round(Number(changedSlider.value) || 0)));
    const livePs = readPlaystyle();
    const next = structuredClone(livePs);
    const rotMode = next.rotationMode === "free" ? "free" : "auto";
    const rotLocks = next.rotationLocks || {};
    const weightMap = new Map((next.rotation || []).map((r) => [r.skillIdx, r.weight]));

    let blockedReason = null;
    if (rotMode === "auto" && typeof BuildEval.rebalanceRotationWeights === "function") {
      const curWeights = dmgSkillOrder.map((si) => weightMap.get(si) || 0);
      const lockedMask = dmgSkillOrder.map((si) => Boolean(rotLocks[String(si)]));
      const pos = dmgSkillOrder.indexOf(idx);
      const reb = BuildEval.rebalanceRotationWeights(curWeights, pos >= 0 ? pos : 0, val, lockedMask);
      blockedReason = reb.blocked ? reb.reason : null;
      next.rotation = dmgSkillOrder
        .map((si, p) => ({ skillIdx: si, weight: reb.weights[p] }))
        .filter((r) => r.weight > 0);
      // In-place zero-jitter DOM sync of ALL sibling sliders & tabular-nums values
      dmgSkillOrder.forEach((si, p) => {
        const w = reb.weights[p];
        const sEl = container.querySelector(`input[data-ps-rot="${si}"]`);
        if (sEl) sEl.value = String(w);
        const vEl = container.querySelector(`[data-ps-rot-val="${si}"]`);
        if (vEl) vEl.textContent = `${w}%`;
      });
    } else {
      if (val > 0) weightMap.set(idx, val);
      else weightMap.delete(idx);
      if (weightMap.size === 0) weightMap.set(idx, 100);
      next.rotation = [...weightMap.entries()].map(([skillIdx, weight]) => ({ skillIdx, weight }));
      const totalRaw = dmgSkillOrder.reduce((a, si) => a + (weightMap.get(si) || 0), 0);
      dmgSkillOrder.forEach((si) => {
        const rawW = weightMap.get(si) || 0;
        const normP = totalRaw > 0 ? Math.round((rawW / totalRaw) * 100) : 0;
        const vEl = container.querySelector(`[data-ps-rot-val="${si}"]`);
        if (vEl) vEl.innerHTML = `${rawW}<em>${normP}%</em>`;
      });
    }

    if (cueEl) {
      if (blockedReason) {
        cueEl.textContent = blockedReason;
        cueEl.hidden = false;
      } else {
        cueEl.hidden = true;
        cueEl.textContent = "";
      }
    }

    if (next.rotation.length >= 2) statsUI.skillIdx = "rotation";
    else if (next.rotation.length === 1) statsUI.skillIdx = next.rotation[0].skillIdx;

    if (commit) {
      // Only full re-render on commit if not blocked (keeps blocked inline cue visible!)
      if (blockedReason) return;
      saveFn(next);
    } else {
      B.playstyle = BuildEval.normalizePlaystyle(next, B);
      if (BuildEval.invalidateCache) BuildEval.invalidateCache();
      const liveRot = BuildEval.evaluateRotation(B, {
        source: statsUI.source || "combined",
        set: statsUI.set || "I",
        playstyle: B.playstyle,
        usePlaystyle: true,
        includeConditional: !!statsUI.includeConditional,
        gemLevel: statsUI.gemLevel,
      });
      const metaEl = container.querySelector(".psLiveMeta");
      if (metaEl) {
        metaEl.innerHTML = `${esc(liveRot.label)} <b>${fmtNum(liveRot.dps)}</b> DPS · <b>${fmtNum(liveRot.defences.ehp)}</b> EHP`;
      }
      const sumEl = container.querySelector("[data-ps-rot-summary]");
      if (sumEl) {
        if (liveRot.isMultiSkill) {
          sumEl.hidden = false;
          sumEl.innerHTML = `Rotation DPS: <b>${fmtNum(liveRot.dps)}</b> (${liveRot.breakdown.map((b) => `${b.weight}% ${esc(b.name)} = ${fmtNum(b.contribution)}`).join(" + ")})`;
        } else {
          sumEl.hidden = true;
        }
      }
      if (typeof renderDiffBar === "function") renderDiffBar();
      if (typeof rerenderOtherOverlays === "function") rerenderOtherOverlays("Skills");
    }
  };

  rotSliders.forEach((el) => {
    el.oninput = () => applyPlaystyleRotSlider(el, false);
    el.onchange = () => applyPlaystyleRotSlider(el, true);
  });

  container.querySelectorAll("[data-ps-solo]").forEach((el) => {
    el.onclick = () => {
      const idx = Number(el.dataset.psSolo);
      const next = structuredClone(readPlaystyle());
      next.rotation = [{ skillIdx: idx, weight: 100 }];
      next.rotationLocks = {};
      statsUI.skillIdx = idx;
      saveFn(next);
    };
  });
  container.querySelectorAll("[data-ps-buff]").forEach((el) => {
    el.onchange = () => {
      const name = el.dataset.psBuff;
      const val = Math.max(0, Math.min(100, Math.round(Number(el.value) || 0)));
      const next = structuredClone(curPs);
      next.buffUptimes = { ...(next.buffUptimes || {}), [name]: val };
      saveFn(next);
    };
  });
  container.querySelectorAll("[data-ps-buff-toggle]").forEach((el) => {
    el.onclick = () => {
      const name = el.dataset.psBuffToggle;
      const next = structuredClone(curPs);
      next.buffUptimes = { ...(next.buffUptimes || {}) };
      const curVal = BuildEval.buffUptime(name, next.buffUptimes) ?? 0;
      next.buffUptimes[name] = curVal >= 100 ? 0 : 100;
      saveFn(next);
    };
  });
}

function renderSkillsGemsBodyHtml(build, opts = {}) {
  const ps =
    typeof BuildEval !== "undefined" && BuildEval.getPlaystyle
      ? BuildEval.getPlaystyle(build)
      : null;
  const evalOpts = {
    source: "combined",
    set: opts.set || (typeof statsUI !== "undefined" ? statsUI.set : "I"),
    includeConditional:
      opts.includeConditional != null
        ? !!opts.includeConditional
        : typeof statsUI !== "undefined"
          ? !!statsUI.includeConditional
          : false,
    playstyle: ps,
    usePlaystyle: true,
    gemLevel: opts.gemLevel ?? (typeof statsUI !== "undefined" ? statsUI.gemLevel : null),
  };
  const agg =
    typeof BuildEval !== "undefined" ? BuildEval.aggregate(build, { ...evalOpts, set: "I" }) : null;
  const defences =
    typeof BuildEval !== "undefined" && agg
      ? BuildEval.evaluateDefences(build, agg, ps, { ...evalOpts, set: "I" })
      : null;
  const hasSet2Context =
    build.skills?.some((g,i) => getSkillWeaponSet(build,i) === "set2") ||
    (build.set2 && build.set2.length > 0) ||
    (typeof BuildEval !== "undefined" && BuildEval.hasWeaponSet2Gear?.(build));
  const aggSet2 =
    hasSet2Context && typeof BuildEval !== "undefined"
      ? BuildEval.aggregate(build, { ...evalOpts, set: "II", allowLockedWeaponFallback: true })
      : agg;
  const defencesSet2 =
    hasSet2Context && typeof BuildEval !== "undefined" && aggSet2
      ? BuildEval.evaluateDefences(build, aggSet2, ps, { ...evalOpts, set: "II", allowLockedWeaponFallback: true })
      : defences;
  const rotEval =
    typeof BuildEval !== "undefined" && BuildEval.evaluateRotation
      ? BuildEval.evaluateRotation(build, {
          ...evalOpts,
          agg: hasSet2Context ? undefined : agg,
          defences: hasSet2Context ? undefined : defences,
        })
      : null;
  const buffContribs =
    typeof BuildEval !== "undefined" && BuildEval.computeBuffDpsContributions && rotEval
      ? BuildEval.computeBuffDpsContributions(build, rotEval, evalOpts)
      : new Map();
  const breakdownByIdx = new Map(
    (rotEval?.breakdown || []).map((b) => [b.skillIdx, b]),
  );
  const rotMap = new Map((ps?.rotation || []).map((r) => [r.skillIdx, r.weight]));
  const activeRotList = (ps?.rotation || []).filter(
    (r) => r && r.weight > 0 && r.skillIdx >= 0 && r.skillIdx < (build.skills || []).length,
  );
  const isSoloRot = activeRotList.length === 1;
  const mainSoloIdx = isSoloRot ? activeRotList[0].skillIdx : -1;

  // Inline + Add skill searchable picker (backed by all 586 PoE 2 active gems)
  const activeTagFilter = String(skillsTagFilter || "").trim().toLowerCase();
  const activeTagMeta =
    activeTagFilter && typeof AtlasGemTags !== "undefined" && AtlasGemTags.getTagMeta
      ? AtlasGemTags.getTagMeta(activeTagFilter)
      : null;
  let addSkillPanelHtml = "";
  if (skillsAddOpen && Array.isArray(G)) {
    const q = skillsAddQuery.trim().toLowerCase();
    const activeGems = G.map((g, k) => [g, k]).filter(
      ([g]) =>
        g[1] !== "Support" &&
        (!activeTagFilter || gemMatchesCanonicalTag(g[0], "active", activeTagFilter)) &&
        (!q || (g[0] + " " + g[1] + " " + g[2] + " " + (g[4] || "")).toLowerCase().includes(q)),
    );
    const slice = activeGems.slice(0, 24);
    addSkillPanelHtml =
      `<section class="skAddPanel">` +
      `<div class="skAddHead">` +
      `<input id="skAddSearch" class="baSearchInput" type="search" placeholder="${activeTagMeta ? `Search ${activeTagMeta.label} active skills…` : "Search 586 PoE 2 active skills (e.g. Shred, Lunar Assault, Volcanic Fissure, Lightning Arrow)…"}" value="${esc(skillsAddQuery)}" autocomplete="off">` +
      btn("Close", "toggleAddSkill", "", "ghostAct") +
      `</div>` +
      `<div class="skAddList">` +
      (slice.length
        ? slice
            .map(([g, k]) => {
              const choiceTags =
                typeof AtlasGemTags !== "undefined" && AtlasGemTags.isReady?.()
                  ? AtlasGemTags.getDisplayTags(g[0], "active", 4)
                      .map((t) => `<span class="eaMiniTag cat-${esc(t.category || "mechanic")}">${esc(t.label)}</span>`)
                      .join("")
                  : esc(g[2]);
              return (
                `<button class="skAddChoice" data-a="quickAddSkill" data-v="${k}"${gemTipAttr(g[0], "active")} type="button">` +
                `<div class="skAddChoiceTop"><b>◆ ${esc(g[0])}</b><span class="skAddCat">${esc(g[1])}</span></div>` +
                `<small class="skAddChoiceTags">${choiceTags}</small>` +
                `</button>`
              );
            })
            .join("")
        : `<p class="mutedSmall">No matching active skills${activeTagMeta ? ` with tag ${esc(activeTagMeta.label)}` : ""}.</p>`) +
      `</div>` +
      (activeGems.length > 24
        ? `<div class="skAddFoot">Showing 24 of ${activeGems.length} matching skills — type to narrow.</div>`
        : "") +
      `</section>`;
  }

  let picker = null;
  let matchedSkillCount = 0;
  const skillCardsHtml = (build.skills || [])
    .map((g, i) => {
      const gemRow = G.find((t) => t[0] === g[0]);
      const role =
        typeof BuildEval !== "undefined" && BuildEval.classifySkillRole
          ? BuildEval.classifySkillRole(g)
          : { role: "damage", kind: "damage", isBuffLike: false };
      const canAdd = AtlasTreeRules.enabledGems(build,i).length < 6;
      const skWs =
        typeof getSkillWeaponSet === "function" ? getSkillWeaponSet(build, i) : "both";
      const grant = typeof BuildEval !== "undefined" && BuildEval.getItemSkillGrant?.(build, g[0]);
      const useSet2 = skWs === "set2";
      const setReason = grant ? `Granted by ${grant.slot}: ${grant.name}`
        : typeof storedSkillWeaponSet === "function" && skWs !== storedSkillWeaponSet(build, i)
          ? `Auto-selected Set ${useSet2 ? "II" : "I"}` : "";
      const skEvalOpts = useSet2
        ? { ...evalOpts, set: "II", allowLockedWeaponFallback: true, agg: aggSet2, defences: defencesSet2, skillIdx: i }
        : { ...evalOpts, set: "I", agg, defences, skillIdx: i };
      const bd = breakdownByIdx.get(i) || null;
      const ev =
        bd?.eval ||
        (typeof BuildEval !== "undefined" && skEvalOpts.agg
          ? BuildEval.evaluateSkill(build, g, skEvalOpts)
          : null);
      const cost = computeSkillCostReadout(build, i, ev, role, skEvalOpts);

      // If a canonical tag filter is active, hide non-matching build skill cards
      if (activeTagFilter) {
        const matchesSkill = gemMatchesCanonicalTag(g[0], "active", activeTagFilter);
        const matchesLinkedSup = g.slice(1).some((s) => gemMatchesCanonicalTag(s, "support", activeTagFilter));
        if (!matchesSkill && !matchesLinkedSup) return "";
      }
      matchedSkillCount++;
      const contribs = computeLinkedSupportContribs(build, i, ev, skEvalOpts);

      const loop = rotEval?.triggerLoops?.find(l => l.skillIdx === i);
      const curLvl = ev?.gemLevel || (typeof BuildEval !== "undefined" ? BuildEval.defaultGemLevel(build) : 13);
      const lvlOpts = Array.from({ length: 20 }, (_, n) => n + 1)
        .map((lv) => `<option value="${lv}" ${lv === curLvl ? "selected" : ""}>Lv ${lv}</option>`)
        .join("");

      const rotW = bd ? bd.weight : rotMap.get(i) || 0;
      const isMain = mainSoloIdx === i;
      const roleChip = role.isBuffLike
        ? `<span class="skRoleTag buff">${esc(role.kind === "warcry" ? "Warcry" : role.kind === "herald" ? "Herald" : role.kind === "aura" ? "Aura" : "Buff")}</span>`
        : isMain
          ? `<span class="skRoleTag main" data-sk-role-tag="${i}">Solo 100%</span>`
          : rotW > 0
            ? `<span class="skRoleTag rot" data-sk-role-tag="${i}">Rot ${rotW}%</span>`
            : `<span class="skRoleTag off" data-sk-role-tag="${i}">0%</span>`;

      let statsStripHtml = "";
      let inlineCtrlHtml = "";
      if (loop) {
        const opts = AtlasEngine.getData().gemCurves.filter(gem =>
          gem === AtlasEngine.getGemCurve(gem.name) && !g.includes(gem.name) &&
          BuildEval.eligibleTriggerSpell(loop.triggerName, gem));
        const input = (field, label) => '<label>' + label + ' <input type="number" min="0" step="any" data-event-rate="' + field +
          '" data-index="' + i + '" value="' + (Number(build.skillMeta?.[i]?.[field]) || 0) + '"></label>';
        inlineCtrlHtml = '<div class="skInlineCtrl loopLinks">' +
          (loop.eventKind === "glory" ? input("enduranceCharges", "Charges consumed") :
            (canAdd ? '<select data-loop-link="' + i + '" aria-label="Link triggered spell"><option value="">+ Link triggered spell</option>' +
              opts.map(gem => '<option>' + esc(gem.name) + '</option>').join("") + '</select>' : "")) +
          (loop.eventKind !== "kill" ? "" : /minion death/i.test(g[0]) ?
            input("deathsPerSec", "Deaths/s") + input("minionDefensivenessPct", "Effective defence %") : input("killsPerSec", "Melee kills/s")) +
          '</div>';
      } else if (role.isBuffLike) {
        const bc = buffContribs.get(i) || { uptimePct: 0, dpsDelta: 0, potentialDpsDelta: 0, hasDpsImpact: false };
        const upPct = bc.uptimePct;
        const spec =
          typeof BuildEval !== "undefined" && BuildEval.getBuffEffectSpec
            ? BuildEval.getBuffEffectSpec(g[0], curLvl, build, ps)
            : { summary: gemRow?.[2] || "Utility" };
        let impactMain = "Defence / Utility";
        let impactCls = "muted";
        let impactSub = upPct > 0 ? `Active at ${upPct}%` : "Inactive";
        if (upPct > 0 && Math.abs(bc.dpsDelta) >= 1) {
          impactMain = `${bc.dpsDelta > 0 ? "+" : "−"}${fmtNum(Math.abs(bc.dpsDelta))} DPS`;
          impactCls = bc.dpsDelta > 0 ? "pos" : "neg";
          impactSub = `at ${upPct}% uptime`;
        } else if (upPct === 0 && Math.abs(bc.potentialDpsDelta) >= 1) {
          impactMain = "0 DPS";
          impactCls = "muted";
          impactSub = `${bc.potentialDpsDelta > 0 ? "+" : "−"}${fmtNum(Math.abs(bc.potentialDpsDelta))} at 100%`;
        }
        statsStripHtml =
          `<div class="skStatStrip skBuffStrip">` +
          `<div class="skStatCell skBuffImpact"><small>LIVE DPS BOOST</small><b class="${impactCls}" data-sk-buff-dps="${i}">${esc(impactMain)}</b><span class="skStatSub" data-sk-buff-sub="${i}">${esc(impactSub)}</span></div>` +
          `<div class="skStatCell skBuffEff"><small>EFFECT</small><b>${annotateGemTextSafe(spec.summary || "Active buff")}</b></div>` +
          `<div class="skStatCell"><small>${cost.kind === "spirit" ? "RESERVED" : "COST"}</small><b>${esc(cost.kind === "spirit" ? cost.label : cost.sub || cost.label)}</b></div>` +
          `</div>`;
        inlineCtrlHtml =
          `<div class="skInlineCtrl skInlineBuff">` +
          `<span class="skCtrlLbl">Uptime %</span>` +
          `<input type="range" class="skRange" min="0" max="100" step="5" value="${upPct}" data-sk-buff="${esc(g[0])}" data-sk-buff-idx="${i}" aria-label="${esc(g[0])} uptime">` +
          `<b class="skCtrlVal" data-sk-buff-val="${i}">${upPct}%</b>` +
          `<button class="ghostAct skSoloBtn${upPct >= 100 ? " on" : ""}" data-sk-buff-toggle="${esc(g[0])}" type="button" title="Toggle ${esc(g[0])} between 100% and 0%">${upPct >= 100 ? "0%" : "100%"}</button>` +
          `</div>`;
      } else if (ev) {
        const spdLbl = ev.profile?.tags?.isSpell && !ev.profile?.tags?.isAttack ? "CAST/S" : "APS";
        const contribVal = bd ? bd.contribution : 0;
        const dpsPrimaryTxt = rotW > 0 ? fmtNum(contribVal) : "0";
        const dpsSubTxt =
          rotW > 0
            ? `of total · ${fmtNum(ev.dps)} solo`
            : `0% of total · ${fmtNum(ev.dps)} solo`;
        statsStripHtml =
          `<div class="skStatStrip">` +
          `<div class="skStatCell skDpsCell"><small>DPS</small><b class="${rotW > 0 ? "" : "muted"}" data-sk-dps-val="${i}">${dpsPrimaryTxt}</b><span class="skStatSub" data-sk-dps-sub="${i}">${esc(dpsSubTxt)}</span></div>` +
          `<div class="skStatCell"><small>AVG HIT</small><b>${fmtNum(ev.avgHit)}</b></div>` +
          `<div class="skStatCell"><small>${spdLbl}</small><b>${ev.hitsPerSec.toFixed(2)}</b></div>` +
          `<div class="skStatCell"><small>${cost.kind === "spirit" ? "RESERVED" : "COST"}</small><b title="${esc(cost.sub || cost.label)}">${esc(cost.label)}</b></div>` +
          `</div>`;
        inlineCtrlHtml =
          `<div class="skInlineCtrl">` +
          `<span class="skCtrlLbl">Rot %</span>` +
          `<input type="range" class="skRange" min="0" max="100" step="5" value="${rotW}" data-sk-rot="${i}" aria-label="${esc(g[0])} rotation weight">` +
          `<b class="skCtrlVal" data-sk-rot-val="${i}">${rotW}%</b>` +
          `<button class="ghostAct skSoloBtn${isMain ? " on" : ""}" data-a="soloSkill" data-v="${i}" type="button" title="Set ${esc(g[0])} to 100% solo (1-button mode)">Solo</button>` +
          `</div>`;
      }

      // Interactive support sockets (5 PoE 2 sockets)
      const supChipsHtml = contribs.length
        ? contribs
            .map((c) => {
              const deltaCls = c.disabled
                ? "muted"
                : c.contribPct > 0.05
                  ? "pos"
                  : c.contribPct < -0.05
                    ? "neg"
                    : "muted";
              const deltaTxt =
                c.contribPct > 0.05
                  ? `+${c.contribPct}%`
                  : c.contribPct < -0.05
                    ? `${c.contribPct}%`
                    : "Util";
              return (
                `<span class="supChip${c.disabled ? " isOff" : ""}">` +
                `<button class="supChipToggle" aria-pressed="${!c.disabled}" data-a="toggleSupport" data-v="${i},${c.linkIdx}"${gemTipAttr(c.name, "support")} type="button" title="${c.disabled ? "Click to re-enable support" : "Click to disable support and see live DPS delta"}">` +
                gemSocket(c.name, AtlasEngine.getGemCurve(c.name, "support")?.gemType) +
                `<span class="supChipName">${esc(c.name)}</span>` +
                `<em class="supChipDelta ${deltaCls}">${c.disabled ? "" : esc(deltaTxt)}</em><span class="skSwitch">${c.disabled ? "Off" : "On"}</span>` +
                `</button>` +
                `<button class="supChipDel" data-a="removeSupport" data-v="${i},${c.linkIdx}" type="button" title="Unequip ${esc(c.name)} · Ctrl+Z to undo" aria-label="Remove ${esc(c.name)}">×</button>` +
                `</span>`
              );
            })
            .join("")
        : "";

      let auditHtml = "";
      let pickerHtml = "";
      let recHtml = "";
      const isPickerOpen = skillPickerIdx === i;

      if (typeof SupportAdvisor !== "undefined" && agg) {
        const audits = SupportAdvisor.auditLinkedSupports(build, i, { ...evalOpts, agg });
        if (audits.length) {
          auditHtml =
            `<div class="linkedAudit">` +
            audits
              .map(
                (a) =>
                  `<div class="recWarn">⚠ <b class="gemTipLink"${gemTipAttr(a.support, "support")}>${esc(a.support)}:</b> ${a.warnings.map((w) => annotateGemTextSafe(w)).join(" · ")}</div>`,
              )
              .join("") +
            `</div>`;
        }

        if (isPickerOpen) {
          const rows = supportPickerRows(build, i, skEvalOpts, role.isBuffLike || !!loop);
          picker = { rows, i, canAdd, contribs };
          pickerHtml = `<div class="skSupPicker">
            <div class="skSupPickerBar">
              <input id="skSupSearch" class="baSearchInput" type="search" placeholder="Search supports by name, stat, or tag..." aria-label="Search supports" value="${esc(skillPickerQuery)}" autocomplete="off">
              <label class="inlineCheck skShowAllLbl"><input id="skSupShowAll" type="checkbox" ${skillPickerShowAll ? "checked" : ""}> Show all supports</label>
            </div>
            <div id="skPickerContents">${supportPickerContents(picker)}</div>
          </div>`;
        } else {
          const res = SupportAdvisor.recommendForSkill(build, i, {
            ...skEvalOpts,
            limit: 8,
          });
          const check = supportSocketCheck(build,i,skEvalOpts);
          const allowed = r => !check(r.name);
          const viableUnlockable = (res.unlockableRecommendations || []).filter(r => r.enablerRecipe?.viable && allowed(r));
          const ready = res.recommendations.filter(allowed);
          if (ready.length || viableUnlockable.length) {
            const top = ready.slice(0, 3);
            const more = ready.slice(3, 8);
            recHtml =
              `<details class="skSuggestions"><summary>Recommended supports</summary><div class="recBox">` +
              `<div class="recHead"><small>RECOMMENDED SUPPORTS · READY NOW</small><em>${esc(res.profile.displayTags.slice(0, 4).join(" · "))}</em></div>` +
              top.map((r) => renderRecRow(r, i, canAdd, contribs)).join("") +
              (more.length
                ? `<details class="recMore"><summary>Show ${more.length} more ready supports</summary>` +
                  more.map((r) => renderRecRow(r, i, canAdd, contribs)).join("") +
                  `</details>`
                : "") +
              (viableUnlockable.length
                ? `<details class="recMore recUnlockable"><summary>Unlockable with enabler (${viableUnlockable.length})</summary>` +
                  viableUnlockable.map((r) => renderRecRow(r, i, canAdd, contribs)).join("") +
                  `</details>`
                : "") +
              `</div></details>`;
          }
        }
      }

      const skillTagChipsHtml =
        typeof AtlasGemTags !== "undefined" &&
        AtlasGemTags.isReady?.() &&
        typeof AtlasGemTags.renderTagChipsHtml === "function"
          ? AtlasGemTags.renderTagChipsHtml(g[0], "active", {
              maxCount: 6,
              activeTag: activeTagFilter,
            })
          : "";

      return (
        `<article class="card skCard" data-sk-idx="${i}">` +
        `<div class="skCardHead">` +
        `<div class="skHeadLeft">` +
        `<button class="skGemBtn" data-a="pick" data-v="${i},0"${gemTipAttr(g[0], "active")} type="button" title="Replace active skill gem">${gemSocket(g[0], "active")}${esc(g[0])}</button>` +
        roleChip +
        `</div>` +
        `<b class="skSoloDps" title="Solo skill DPS" data-solo-dps="${i}">${role.isBuffLike || loop || !ev ? "—" : "DPS " + fmtNum(ev.dps)}</b>` +
        `<div class="skHeadRight">` +
        `<div class="skWsSeg" role="group" aria-label="${esc(g[0])} Weapon Set">` +
        `<button class="${skWs === "both" ? "on" : ""}" data-a="setSkillWs" data-v="${i},both" type="button" title="Use on both Weapon Sets">I+II</button>` +
        `<button class="ws1${skWs === "set1" ? " on" : ""}" data-a="setSkillWs" data-v="${i},set1" type="button" title="Assign to Weapon Set I (ice-blue passives)">I</button>` +
        `<button class="ws2${skWs === "set2" ? " on" : ""}" data-a="setSkillWs" data-v="${i},set2" type="button" title="Assign to Weapon Set II (ember-red passives)">II</button>` +
        `</div>` +
        `<select class="skLvlSel" data-sk-lvl="${i}" aria-label="${esc(g[0])} gem level">${lvlOpts}</select>` +
        `<button class="mini iconBtn ghostIcon skDropBtn" data-a="drop" data-v="${i}" title="Remove ${esc(g[0])}" aria-label="Remove ${esc(g[0])}">×</button>` +
        `</div>` +
        `</div>` +
        (setReason ? `<small>${esc(setReason)}</small>` : "") +
        (skillTagChipsHtml ? `<div class="skTagRow" role="group" aria-label="${esc(g[0])} tags">${skillTagChipsHtml}</div>` : "") +
        statsStripHtml +
        inlineCtrlHtml +
        `<div class="skSocketsRow">${supChipsHtml}
          <button class="skEmpty" data-a="toggleSupPicker" data-v="${i}" aria-expanded="${isPickerOpen}">
            <span class="gemSocket">${isPickerOpen ? "−" : "+"}</span>
            ${isPickerOpen ? "Close picker" : canAdd ? "Empty Socket · Add Support" : "Swap support"}
            <small>${g.length - 1}/5</small>
          </button>
        </div>` +
        pickerHtml +
        auditHtml +
        recHtml +
        `</article>`
      );
    })
    .join("");

  const budgets = rotEval?.receipt?.spiritBySet;
  const spiritText = b => `${b.reservedSpirit}/${b.totalSpirit}${b.shortfall ? " · " + b.shortfall + " short" : ""}`;
  const spiritHtml = budgets ? `<span class="skTotalMeta${budgets.I.overBudget || budgets.II.overBudget ? " neg" : ""}">Spirit <b>${
    budgets.isSplit ? "Set I: " + spiritText(budgets.I) + " · Set II: " + spiritText(budgets.II)
      : spiritText(budgets.I.reservedSpirit ? budgets.I : budgets.II)}</b></span>` : "";
  const rotSubMeta = rotEval
    ? rotEval.isMultiSkill
      ? `${rotEval.breakdown.length} skills weighted`
      : `Solo · ${rotEval.label}`
    : `${(build.skills || []).length} skills`;
  const totalBarHtml =
    `<div class="skTotalBar" aria-label="Total rotation DPS summary">` +
    `<div class="skTotalLeft">` +
    `<div class="skTotalDpsGroup">` +
    `<small>TOTAL ROTATION DPS</small>` +
    `<div class="skTotalDpsRow"><b id="skTotalRotDps">${fmtNum(rotEval?.dps || 0)}</b><span class="skTotalSub" id="skTotalRotMeta">${esc(rotSubMeta)}</span></div>` +
    `</div>` +
    (spiritHtml ? `<span class="skTotalSep" aria-hidden="true"></span>${spiritHtml}` : "") +
    `</div>` +
    `<div class="skTotalRight">` +
    btn(skillsAddOpen ? "Close picker" : "+ Add skill", "toggleAddSkill", "", "ghostAct accent") +
    `</div>` +
    `</div>`;

  // Lightweight single-row Tag filter strip (quiet when idle, rich action pill when active)
  let tagFilterStripHtml = "";
  if (typeof AtlasGemTags !== "undefined" && AtlasGemTags.isReady?.()) {
    if (activeTagFilter && activeTagMeta) {
      const catInfo = AtlasGemTags.findGemsByTag(activeTagFilter);
      tagFilterStripHtml =
        `<div class="skTagFilterBar isActive" role="region" aria-label="Active gem tag filter">` +
        `<span class="skTagActivePill cat-${esc(activeTagMeta.category || "mechanic")}">` +
        `<b>${esc(activeTagMeta.label)}</b>` +
        `<button type="button" class="skTagClearX" data-a="clearGemTagFilter" title="Clear ${esc(activeTagMeta.label)} filter" aria-label="Clear tag filter">×</button>` +
        `</span>` +
        `<span class="skTagFilterMeta">${matchedSkillCount}/${(build.skills || []).length} equipped · ${catInfo.skills.length} skills · ${catInfo.supports.length} supports</span>` +
        `<div class="skTagFilterActs">` +
        (!skillsAddOpen
          ? `<button type="button" class="ghostAct skTagMicroAct" data-a="browseGemTagSkills" data-v="${esc(activeTagFilter)}">Browse ${catInfo.skills.length} skills</button>`
          : "") +
        `<button type="button" class="ghostAct skTagMicroAct" data-ea-tag-passives="${esc(activeTagFilter)}">Highlight passives</button>` +
        `</div>` +
        `</div>`;
    } else {
      const quickTags = collectBuildGemFilterTags(build, 8);
      if (quickTags.length) {
        tagFilterStripHtml =
          `<div class="skTagFilterBar" role="group" aria-label="Filter gems by PoE 2 tag">` +
          `<span class="skTagBarLbl">Tags</span>` +
          `<div class="skTagBarPills">` +
          quickTags
            .map(
              (t) =>
                `<button type="button" class="eaTagChip isCompact cat-${esc(t.category || "mechanic")}" data-ea-tag-filter="${esc(t.id)}" data-tag="${esc(t.id)}" title="${esc(t.label)}: ${esc(t.summary || "")}">${esc(t.label)}</button>`,
            )
            .join("") +
          `</div>` +
          `</div>`;
      }
    }
  }

  const skillListHtml = (build.skills || []).length
    ? skillCardsHtml
      ? `<div class="skList">${skillCardsHtml}</div>`
      : `<div class="skFilterEmpty"><p class="mutedSmall">None of your equipped skills match <b>${esc(activeTagMeta?.label || activeTagFilter)}</b>.</p><div class="skFilterEmptyActs">` +
        btn("Clear filter", "clearGemTagFilter", "", "ghostAct") +
        btn(`Browse ${activeTagMeta?.label || activeTagFilter} skills`, "browseGemTagSkills", activeTagFilter, "ghostAct accent") +
        `</div></div>`
    : `<p class="mutedSmall">No skills added yet. Click <b>+ Add skill</b> above to pick from all 586 PoE 2 active skills.</p>`;

  return {
    picker,
    html:
      capacityStrip(build, evalOpts.set === "II" ? defencesSet2 : defences, hasSet2Context ? evalOpts.set : "") +
      totalBarHtml +
      tagFilterStripHtml +
      addSkillPanelHtml +
      skillListHtml +
      `<h2>Rotation &amp; notes</h2>` +
      area("notes", build.notes),
    rotEval,
    buffContribs,
    evalOpts,
  };
}

function skills() {
  if (typeof setActiveRenderPanel === "function") setActiveRenderPanel("Skills");
  if (
    !skillsGemTagsHooked &&
    typeof AtlasGemTags !== "undefined" &&
    AtlasGemTags.onReady
  ) {
    skillsGemTagsHooked = true;
    AtlasGemTags.onReady(() => {
      const visible =
        typeof isPanelVisible === "function"
          ? isPanelVisible("Skills")
          : drawer === "Skills" || page === "Skills";
      if (visible) skills();
    });
  }
  if (
    !skillsGemCurvesRequested &&
    typeof AtlasEngine !== "undefined" &&
    AtlasEngine.hasExtraData &&
    !AtlasEngine.hasExtraData(["gemCurves"]) &&
    AtlasEngine.ensureExtraData
  ) {
    skillsGemCurvesRequested = true;
    AtlasEngine.ensureExtraData(["gemCurves"])
      .then(() => {
        const visible =
          typeof isPanelVisible === "function"
            ? isPanelVisible("Skills")
            : drawer === "Skills" || page === "Skills";
        if (visible) skills();
      })
      .catch(() => {});
  }

  if (skillsUI.tab !== "gems" && skillsUI.tab !== "playstyle") skillsUI.tab = "gems";
  const isPlaystyleTab = skillsUI.tab === "playstyle";

  const panelBarHtml =
    `<div class="panelBar">` +
    `<div class="barGroup" role="tablist" aria-label="Skills view mode">` +
    [
      ["gems", "Gems"],
      ["playstyle", "Playstyle"],
    ]
      .map(([k, lbl]) =>
        btn(lbl, "skillsTab", k, "tabBtn" + (skillsUI.tab === k ? " on" : "")),
      )
      .join("") +
    `</div>` +
    `<div class="barGroup"><span class="barMeta">${B.skills.length} skill${B.skills.length === 1 ? "" : "s"}</span></div>` +
    `</div>`;

  function savePlaystyleFromSkills(nextPs, rerenderSelf = true) {
    B.playstyle = BuildEval.normalizePlaystyle(nextPs, B);
    if (BuildEval.invalidateCache) BuildEval.invalidateCache();
    if (typeof invalidatePowerMap === "function") invalidatePowerMap();
    if (typeof invalidateGearDeltaCache === "function") invalidateGearDeltaCache();
    if (typeof cached !== "undefined") cached = null;
    persist();
    if (typeof renderDiffBar === "function") renderDiffBar();
    if (typeof draw === "function" && page === "Tree") draw();
    if (rerenderSelf) skills();
    if (typeof rerenderOtherOverlays === "function") rerenderOtherOverlays("Skills");
  }

  if (isPlaystyleTab) {
    content(
      "Skills & playstyle",
      "Describe how you play, toggle combat states, Rage/Charges/Combo, and switch Boss vs Mapping targets.",
      panelBarHtml + `<div id="skillsPlaystyle">${renderPlaystyleHtml(B, statsUI)}</div>`,
    );
    wirePlaystyleControls($("#skillsPlaystyle"), (nextPs) => savePlaystyleFromSkills(nextPs, true));
    return;
  }

  const rendered = renderSkillsGemsBodyHtml(B);
  content(
    "Skills & supports",
    "Tune skill rotation weights, buff uptimes, and linked supports live — watch Total Rotation DPS, Stats, Pathing, and the Tree HUD update.",
    panelBarHtml + rendered.html,
  );

  const rootEl = host();
  // Smooth in-place DOM sync during live slider drag so <input type="range"> never loses focus!
  function syncSkillsLiveDom(nextPs, commitPersist = false) {
    B.playstyle = BuildEval.normalizePlaystyle(nextPs, B);
    if (BuildEval.invalidateCache) BuildEval.invalidateCache();
    if (typeof invalidatePowerMap === "function") invalidatePowerMap();
    if (typeof invalidateGearDeltaCache === "function") invalidateGearDeltaCache();
    if (typeof cached !== "undefined") cached = null;

    const liveOpts = {
      source: "combined",
      set: typeof statsUI !== "undefined" ? statsUI.set : "I",
      includeConditional: typeof statsUI !== "undefined" ? !!statsUI.includeConditional : false,
      playstyle: B.playstyle,
      usePlaystyle: true,
      gemLevel: typeof statsUI !== "undefined" ? statsUI.gemLevel : null,
    };
    const nextRot = BuildEval.evaluateRotation(B, liveOpts);
    const nextBuffs = BuildEval.computeBuffDpsContributions(B, nextRot, liveOpts);
    const bdMap = new Map((nextRot.breakdown || []).map((b) => [b.skillIdx, b]));
    const activeCount = (nextRot.breakdown || []).length;
    const soloIdx = activeCount === 1 ? nextRot.breakdown[0].skillIdx : -1;

    const totEl = rootEl.querySelector("#skTotalRotDps");
    if (totEl) totEl.textContent = fmtNum(nextRot.dps);
    const metaEl = rootEl.querySelector("#skTotalRotMeta");
    if (metaEl) {
      metaEl.textContent = nextRot.isMultiSkill
        ? `${nextRot.breakdown.length} skills weighted`
        : `Solo · ${nextRot.label}`;
    }

    (B.skills || []).forEach((g, idx) => {
      const role = BuildEval.classifySkillRole(g);
      if (role.isBuffLike) {
        const bc = nextBuffs.get(idx);
        if (!bc) return;
        const valEl = rootEl.querySelector(`[data-sk-buff-val="${idx}"]`);
        if (valEl) valEl.textContent = `${bc.uptimePct}%`;
        const dpsEl = rootEl.querySelector(`[data-sk-buff-dps="${idx}"]`);
        const subEl = rootEl.querySelector(`[data-sk-buff-sub="${idx}"]`);
        if (dpsEl && subEl) {
          if (bc.uptimePct > 0 && Math.abs(bc.dpsDelta) >= 1) {
            dpsEl.textContent = `${bc.dpsDelta > 0 ? "+" : "−"}${fmtNum(Math.abs(bc.dpsDelta))} DPS`;
            dpsEl.className = bc.dpsDelta > 0 ? "pos" : "neg";
            subEl.textContent = `at ${bc.uptimePct}% uptime`;
          } else if (bc.uptimePct === 0 && Math.abs(bc.potentialDpsDelta) >= 1) {
            dpsEl.textContent = "0 DPS";
            dpsEl.className = "muted";
            subEl.textContent = `${bc.potentialDpsDelta > 0 ? "+" : "−"}${fmtNum(Math.abs(bc.potentialDpsDelta))} at 100%`;
          } else {
            dpsEl.textContent = "Defence / Utility";
            dpsEl.className = "muted";
            subEl.textContent = bc.uptimePct > 0 ? `Active at ${bc.uptimePct}%` : "Inactive";
          }
        }
        const togBtn = rootEl.querySelector(`button[data-sk-buff-toggle="${CSS.escape(g[0])}"]`);
        if (togBtn) {
          togBtn.textContent = bc.uptimePct >= 100 ? "0%" : "100%";
          togBtn.classList.toggle("on", bc.uptimePct >= 100);
        }
      } else {
        const bd = bdMap.get(idx);
        const normW = bd ? bd.weight : 0;
        const ev =
          bd?.eval ||
          BuildEval.evaluateSkill(B, g, { ...liveOpts, skillIdx: idx });
        const soloDps = rootEl.querySelector(`[data-solo-dps="${idx}"]`);
        if (soloDps && soloDps.textContent !== "—") soloDps.textContent = "DPS " + fmtNum(ev.dps);
        const dpsEl = rootEl.querySelector(`[data-sk-dps-val="${idx}"]`);
        const subEl = rootEl.querySelector(`[data-sk-dps-sub="${idx}"]`);
        const valEl = rootEl.querySelector(`[data-sk-rot-val="${idx}"]`);
        const tagEl = rootEl.querySelector(`[data-sk-role-tag="${idx}"]`);
        const soloBtn = rootEl.querySelector(`button[data-a="soloSkill"][data-v="${idx}"]`);
        if (valEl) valEl.textContent = `${normW}%`;
        if (dpsEl) {
          dpsEl.textContent = normW > 0 ? fmtNum(bd.contribution) : "0";
          dpsEl.classList.toggle("muted", normW === 0);
        }
        if (subEl && ev) {
          subEl.textContent =
            normW > 0
              ? `of total · ${fmtNum(ev.dps)} solo`
              : `0% of total · ${fmtNum(ev.dps)} solo`;
        }
        if (tagEl) {
          tagEl.textContent = soloIdx === idx ? "Solo 100%" : normW > 0 ? `Rot ${normW}%` : "0%";
          tagEl.className = `skRoleTag ${soloIdx === idx ? "main" : normW > 0 ? "rot" : "off"}`;
        }
        if (soloBtn) soloBtn.classList.toggle("on", soloIdx === idx);
      }
    });

    if (typeof renderDiffBar === "function") renderDiffBar();
    if (typeof rerenderOtherOverlays === "function") rerenderOtherOverlays("Skills");
    if (commitPersist) {
      persist();
      if (typeof draw === "function" && page === "Tree") draw();
      if (rendered.picker) return skills();
      // Sync normalized slider thumb positions after pointer release
      (B.skills || []).forEach((g, idx) => {
        const inp = rootEl.querySelector(`input[data-sk-rot="${idx}"]`);
        if (inp) {
          const bd = bdMap.get(idx);
          inp.value = String(bd ? bd.weight : 0);
        }
      });
    }
  }

  // Inline damaging skill Rot % sliders (auto-rebalancing in Auto 100% mode)
  const skRotSliders = [...rootEl.querySelectorAll("input[data-sk-rot]")];
  const skRotOrder = (B.skills || []).flatMap((group, i) =>
    !group?.[0] || BuildEval.classifySkillRole(group).isBuffLike ? [] : [i],
  );
  skRotSliders.forEach((el) => {
    const applyRot = (commit) => {
      const idx = Number(el.dataset.skRot);
      const val = Math.max(0, Math.min(100, Math.round(Number(el.value) || 0)));
      const curPs = BuildEval.getPlaystyle(B);
      const next = structuredClone(curPs);
      const map = new Map((next.rotation || []).map((r) => [r.skillIdx, r.weight]));
      if (next.rotationMode !== "free" && typeof BuildEval.rebalanceRotationWeights === "function" && skRotOrder.length > 0) {
        const curW = skRotOrder.map((si) => map.get(si) || 0);
        const locks = skRotOrder.map((si) => Boolean(next.rotationLocks?.[String(si)]));
        const pos = skRotOrder.indexOf(idx);
        const reb = BuildEval.rebalanceRotationWeights(curW, pos >= 0 ? pos : 0, val, locks);
        next.rotation = skRotOrder
          .map((si, p) => ({ skillIdx: si, weight: reb.weights[p] }))
          .filter((r) => r.weight > 0);
        skRotOrder.forEach((si, p) => {
          const inp = rootEl.querySelector(`input[data-sk-rot="${si}"]`);
          if (inp) inp.value = String(reb.weights[p]);
        });
      } else {
        if (val > 0) map.set(idx, val);
        else map.delete(idx);
        next.rotation = [...map.entries()].map(([skillIdx, weight]) => ({ skillIdx, weight }));
      }
      if (next.rotation.length >= 2) statsUI.skillIdx = "rotation";
      else if (next.rotation.length === 1) statsUI.skillIdx = next.rotation[0].skillIdx;
      syncSkillsLiveDom(next, commit);
    };
    el.oninput = () => applyRot(false);
    el.onchange = () => applyRot(true);
  });

  // Inline Buff / Warcry / Herald Uptime % sliders & quick toggles
  rootEl.querySelectorAll("input[data-sk-buff]").forEach((el) => {
    const applyBuff = (commit) => {
      const name = el.dataset.skBuff;
      const val = Math.max(0, Math.min(100, Math.round(Number(el.value) || 0)));
      const curPs = BuildEval.getPlaystyle(B);
      const next = structuredClone(curPs);
      next.buffUptimes = { ...(next.buffUptimes || {}), [name]: val };
      syncSkillsLiveDom(next, commit);
    };
    el.oninput = () => applyBuff(false);
    el.onchange = () => applyBuff(true);
  });
  rootEl.querySelectorAll("button[data-sk-buff-toggle]").forEach((el) => {
    el.onclick = () => {
      const name = el.dataset.skBuffToggle;
      const curPs = BuildEval.getPlaystyle(B);
      const next = structuredClone(curPs);
      next.buffUptimes = { ...(next.buffUptimes || {}) };
      const curVal = BuildEval.buffUptime(name, next.buffUptimes) ?? 0;
      const nextVal = curVal >= 100 ? 0 : 100;
      next.buffUptimes[name] = nextVal;
      const inp = rootEl.querySelector(`input[data-sk-buff="${CSS.escape(name)}"]`);
      if (inp) inp.value = String(nextVal);
      syncSkillsLiveDom(next, true);
    };
  });

  if ($("#notes")) {
    $("#notes").oninput = (e) => {
      B.notes = e.target.value;
      persist();
    };
  }
  if ($("#skAddSearch")) {
    $("#skAddSearch").oninput = (e) => {
      skillsAddQuery = e.target.value;
      const pos = e.target.selectionStart;
      skills();
      const el = $("#skAddSearch");
      if (el) {
        el.focus();
        if (pos != null) el.setSelectionRange(pos, pos);
      }
    };
  }
  if (rendered.picker) {
    const contents = $("#skPickerContents");
    function refreshPicker() {
      const offset = contents.firstElementChild.scrollTop;
      contents.innerHTML = supportPickerContents(rendered.picker);
      contents.firstElementChild.scrollTop = offset;
    }
    $("#skSupSearch").oninput = e => {
      skillPickerQuery = e.target.value;
      refreshPicker();
    };
    $("#skSupShowAll").onchange = e => {
      skillPickerShowAll = e.target.checked;
      refreshPicker();
    };
    contents.onclick = e => {
      const chip = e.target.closest("[data-picker-tag]");
      if (!chip) return;
      skillPickerTag = skillPickerTag === chip.dataset.pickerTag ? "" : chip.dataset.pickerTag;
      refreshPicker();
      contents.querySelector('[aria-pressed="true"]').focus({preventScroll:true});
    };
  }
  rootEl.querySelectorAll("[data-loop-link]").forEach(el => {
    el.onchange = () => {
      if (el.value) change(() => B.skills[Number(el.dataset.loopLink)].push(el.value));
    };
  });
  rootEl.querySelectorAll("[data-event-rate]").forEach(el => {
    el.onchange = () => change(() => {
      B.skillMeta ||= [];
      const meta = B.skillMeta[Number(el.dataset.index)] ||= {};
      meta[el.dataset.eventRate] = Math.max(0, Number(el.value) || 0);
    });
  });
  rootEl
    .querySelectorAll("select[data-sk-lvl]")
    .forEach((el) => {
      el.onchange = (e) => {
        const idx = Number(el.dataset.skLvl);
        const lv = Math.max(1, Math.min(20, Number(e.target.value) || 13));
        change(() => {
          if (!Array.isArray(B.skillMeta)) B.skillMeta = [];
          B.skillMeta[idx] = { ...(B.skillMeta[idx] || {}), level: lv };
        });
      };
    });
}
function pick(v) {
  const i = Number(v.split(",")[0]);
  const s = B.skills[i]?.[0];
  modal(
    "Active skill",
    (s ? "<h3>" + esc(s) + "</h3><p>" + esc(G.find((t) => t[0] === s)?.[4]) + "</p>" : "") +
      input("Search name, tags or description", "pick") +
      "<div id=choices></div>",
  );

  const filter = () => {
    const q = $("#pick").value.trim().toLowerCase();
    $("#choices").innerHTML = G.map((g, k) => [g, k])
      .filter(([g]) => g[1] !== "Support" && g.join(" ").toLowerCase().includes(q))
      .slice(0, 70)
      .map(([g, k]) => btn(esc(g[0]) + "<small>" + esc(g[2]) + "</small>", "link", i + ",0," + k, "wide"))
      .join("") || "No matches";
  };
  $("#pick").oninput = filter;
  filter();
  $("#pick").focus();
}
let libraryTag = null;
let catalog = "Uniques",
  term = "",
  category = "",
  limit = 45;
function library() {
  let gear = catalog === "Uniques",
    data = gear ? U : G;
  content(
    "Library",
    "Search the 1.0 snapshot by name, tags or modifiers.",
    `<div class="panelBar"><div class="barGroup">` +
      ["Uniques", "Gems"]
        .map((c) => btn(c, "catalog", c, c === catalog ? "tabBtn on" : "tabBtn"))
        .join("") +
      `</div></div><div class="row">` +
      input("Search", "term", term) +
      select(
        "Category",
        "category",
        ["All", ...new Set(data.map((g) => g[1]).sort())],
        category,
      ) +
      "</div><div id=cards></div>",
  );
  function cards() {
    term = $("#term").value;
    category = $("#category").value;
    const tagged = libraryTag && new Set(
      AtlasTags.getTagLinks(libraryTag.id, null, Infinity)[libraryTag.kind].matches.map((m) => m.name),
    );
    let a = data
      .map((g, i) => [g, i])
      .filter(
        ([g]) => tagged
          ? tagged.has(g[0]) && (gear || (g[1] === "Support") === (libraryTag.kind === "supports"))
          : (category === "All" || g[1] === category) &&
          term
            .toLowerCase()
            .split(/\s+/)
            .every((t) => g.join(" ").toLowerCase().includes(t)),
      );
    $("#cards").innerHTML =
      "<p>" +
      a.length +
      " matches</p><div class=" +
      (gear ? "gearGrid" : "grid") +
      ">" +
      a
        .slice(0, limit)
        .map(([g, i]) => {
          if (gear) return renderLibraryUniqueCard(g, i);
          return (
            "<article class=card><small>" +
            esc(g[1]) +
            (g[3] ? " · Tier " + g[3] : "") +
            "</small><h3>" +
            esc(g[0]) +
            "</h3><p>" +
            esc(g[2]) +
            "</p><div class=mods>" +
            esc(g[4]) +
            "</div><div class=barInline>" +
            (g[1] === "Support"
              ? btn("Link to skill", "support", i, "ghostAct accent")
              : btn("Add to build", "add", i, "ghostAct accent")) +
            "</div></article>"
          );
        })
        .join("") +
      "</div>" +
      (a.length > limit ? "<button id=more class=ghostAct>Show more</button>" : "");
    if ($("#more"))
      $("#more").onclick = () => {
        limit += 45;
        cards();
      };
  }
  $("#term").oninput = $("#category").onchange = () => {
    libraryTag = null;
    limit = 45;
    cards();
  };
  cards();
}
const slots = [
  "Weapon I",
  "Offhand I",
  "Weapon II",
  "Offhand II",
  "Helmet",
  "Body armour",
  "Gloves",
  "Boots",
  "Belt",
  "Amulet",
  "Ring I",
  "Ring II",
  "Flask I",
  "Flask II",
  "Jewel I",
  "Jewel II",
];
function resolveRollLine(raw) {
  const s = String(raw || "").trim();
  const roll = s.match(/\{range:([\d.]+)\}/);
  const clean = s.replace(/\{[^}]*\}/g, "").trim();
  if (!roll || !(+roll[1] >= 0 && +roll[1] <= 1)) return clean;
  return clean.replace(/\(([\d.]+)-([\d.]+)\)/g, (_, a, b) => {
    const digits = Math.max(
      ...[a, b].map((x) => x.split(".")[1]?.length || 0),
    );
    return String(
      +(Number(a) + (+b - +a) * Number(roll[1])).toFixed(Math.min(digits, 4)),
    );
  });
}

function parseItemCard(rawText) {
  const lines = String(rawText || "")
    .replace(/\r/g, "")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !/^-{4,}$/.test(l));

  const card = {
    rarity: "",
    itemClass: "",
    name: "",
    base: "",
    ilvl: null,
    reqLevel: null,
    reqStr: null,
    reqDex: null,
    reqInt: null,
    quality: null,
    sockets: null,
    runes: [],
    corrupted: false,
    baseStats: [],
    baseStatRows: [],
    enchants: [],
    grantedSkills: [],
    implicits: [],
    explicits: [],
  };

  const META_SKIP_RX =
    /^(?:Unique ID:|Requirements:|Radius:|Limited to:|Variant:|Selected Variant:|Has Alt Variant:|Catalyst:|CatalystQuality:|Prefix:|Suffix:|ArmourBasePercentile:|EvasionBasePercentile:|EnergyShieldBasePercentile:|Crafted:|Quality \(|Note:)/i;
  const BASE_STAT_RX =
    /^(Armour|Evasion Rating|Energy Shield|Runic Ward|Physical Damage|Elemental Damage|Chaos Damage|Critical Hit Chance|Attacks per Second|Block Chance|Spirit|Weapon Range):\s*(.+)$/i;
  const LOOKS_LIKE_MOD_RX =
    /^(?:[+-]?\d|Adds |Gain |Grants |Trigger |Supported |Allocates |Cannot |Attacks |Spells |Minions |You |Enemies |Your |When |While |If |Every |Socketed |Has )/i;

  let sawImplicitsHeader = false;
  let implicitRemaining = 0;

  for (const raw of lines) {
    let m;
    if ((m = raw.match(/^Rarity:\s*(\w+)/i))) {
      card.rarity = m[1].toUpperCase();
      continue;
    }
    if ((m = raw.match(/^Item Class:\s*(.+)/i))) {
      card.itemClass = m[1].trim();
      continue;
    }
    if ((m = raw.match(/^Item Level:\s*(\d+)/i))) {
      card.ilvl = m[1];
      continue;
    }
    if ((m = raw.match(/^Requires:\s*(.+)/i))) {
      const reqStr = m[1];
      const lm = reqStr.match(/Level\s+(\d+)/i);
      const sm = reqStr.match(/(\d+)\s*Str/i);
      const dm = reqStr.match(/(\d+)\s*Dex/i);
      const im = reqStr.match(/(\d+)\s*Int/i);
      if (lm) card.reqLevel = lm[1];
      if (sm) card.reqStr = sm[1];
      if (dm) card.reqDex = dm[1];
      if (im) card.reqInt = im[1];
      continue;
    }
    if ((m = raw.match(/^(?:LevelReq|Level):\s*(\d+)/i))) {
      card.reqLevel = m[1];
      continue;
    }
    if ((m = raw.match(/^Str:\s*(\d+)/i))) {
      card.reqStr = m[1];
      continue;
    }
    if ((m = raw.match(/^Dex:\s*(\d+)/i))) {
      card.reqDex = m[1];
      continue;
    }
    if ((m = raw.match(/^Int:\s*(\d+)/i))) {
      card.reqInt = m[1];
      continue;
    }
    if ((m = raw.match(/^Quality:\s*\+?(\d+)%?/i))) {
      card.quality = m[1];
      continue;
    }
    if ((m = raw.match(/^Sockets:\s*(.+)/i))) {
      card.sockets = m[1].trim();
      continue;
    }
    if ((m = raw.match(/^Rune:\s*(.+)/i))) {
      card.runes.push(m[1].trim());
      continue;
    }
    if ((m = raw.match(/^Implicits:\s*(\d+)/i))) {
      sawImplicitsHeader = true;
      implicitRemaining = Number(m[1]) || 0;
      continue;
    }
    if (/^Corrupted$/i.test(raw)) {
      card.corrupted = true;
      continue;
    }
    if (META_SKIP_RX.test(raw)) continue;

    if ((m = raw.match(BASE_STAT_RX))) {
      const augmented = /\(augmented\)/i.test(m[2]);
      const val = m[2].replace(/\s*\(augmented\)/gi, "").trim();
      card.baseStats.push(`${m[1]}: ${val}`);
      card.baseStatRows.push({ label: m[1], value: val, augmented });
      continue;
    }

    const isEnchant = /\{(?:enchant|rune)\}/i.test(raw) || /\((?:enchant|rune)\)$/i.test(raw);
    const isCrafted = /\{crafted\}/i.test(raw) || /\(crafted\)$/i.test(raw);
    const isFractured = /\{fractured\}/i.test(raw) || /\(fractured\)$/i.test(raw);
    const isDesecrated = /\{desecrated\}/i.test(raw) || /\(desecrated\)$/i.test(raw);
    const isImplicitTag = /\{implicit\}/i.test(raw) || /\(implicit\)$/i.test(raw);

    const resolved = resolveRollLine(raw)
      .replace(/\s*\((?:implicit|enchant|rune|crafted|fractured|desecrated)\)$/i, "")
      .trim();
    if (!resolved) continue;

    // Header lines (Name & Base Type) appear before Implicits: N and don't have brace tags or look like mods
    const hasBraceTag = /\{[^}]*\}/.test(raw);
    if (!sawImplicitsHeader && !hasBraceTag && !isEnchant && !isImplicitTag && !LOOKS_LIKE_MOD_RX.test(resolved)) {
      if (!card.name) {
        card.name = resolved;
        continue;
      }
      if (!card.base && card.explicits.length === 0 && card.implicits.length === 0 && card.enchants.length === 0) {
        card.base = resolved;
        continue;
      }
    }

    if (isEnchant) {
      card.enchants.push(resolved);
      if (implicitRemaining > 0) implicitRemaining--;
    } else if (/^Grants Skill:/i.test(resolved)) {
      card.grantedSkills.push(resolved);
      if (implicitRemaining > 0) implicitRemaining--;
    } else if (isImplicitTag || implicitRemaining > 0) {
      card.implicits.push(resolved);
      if (implicitRemaining > 0) implicitRemaining--;
    } else {
      card.explicits.push({
        text: resolved,
        kind: isFractured
          ? "fractured"
          : isCrafted
            ? "crafted"
            : isDesecrated
              ? "desecrated"
              : "explicit",
      });
    }
  }

  if (!card.rarity) {
    const knownUnique =
      typeof U !== "undefined" &&
      Array.isArray(U) &&
      card.name &&
      U.some((u) => u[0] === card.name);
    card.rarity = knownUnique ? "UNIQUE" : card.name && card.base ? "RARE" : "NORMAL";
  }
  if (!["UNIQUE", "RARE", "MAGIC", "NORMAL"].includes(card.rarity)) {
    card.rarity = "RARE";
  }
  if (!card.name && card.explicits.length) {
    card.name = "Custom item";
  }
  return card;
}

const POE_FILIGREE_CAP =
  '<svg class="poeCap" viewBox="0 0 36 54" fill="none" aria-hidden="true">' +
  '<path d="M1 1.5h34M1 52.5h34" stroke="currentColor" stroke-opacity="0.9" stroke-width="1.4"/>' +
  '<path d="M1.5 1.5v51" stroke="currentColor" stroke-opacity="0.8" stroke-width="1.3"/>' +
  '<path d="M2 5c7 0 11 4 14 11 3 5.5 7 9 16 11-9 2-13 5.5-16 11-3 7-7 11-14 11" stroke="currentColor" stroke-width="1.45" fill="currentColor" fill-opacity="0.16"/>' +
  '<path d="M2 12c5 0 9 3.5 12 9 2.2 3.5 5 5.2 9.5 6-4.5.8-7.3 2.5-9.5 6-3 5.5-7 9-12 9" stroke="currentColor" stroke-opacity="0.9" stroke-width="1.15" fill="currentColor" fill-opacity="0.12"/>' +
  '<path d="M5 27 11.5 20.5 18 27 11.5 33.5 Z" stroke="currentColor" stroke-width="1.2" fill="currentColor" fill-opacity="0.32"/>' +
  '<circle cx="11.5" cy="27" r="2.2" fill="currentColor"/>' +
  '<circle cx="6.5" cy="11" r="1.4" fill="currentColor" fill-opacity="0.7"/>' +
  '<circle cx="6.5" cy="43" r="1.4" fill="currentColor" fill-opacity="0.7"/>' +
  "</svg>";

const ICON_EDIT_PENCIL =
  '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M11.5 2.5 13.5 4.5 5 13H3v-2l8.5-8.5Z"/>' +
  "</svg>";

function renderItemCardBody(rawText, slotName = "", impactHtml = "") {
  const c = parseItemCard(rawText);
  const rarityCls = "rarity-" + c.rarity.toLowerCase();

  // Summarize runes concisely for socket pips tooltip (keeps tooltip body pure in-game PoE 2)
  let runeSummary = "";
  if (c.runes.length) {
    const counts = new Map();
    for (const r of c.runes) counts.set(r, (counts.get(r) || 0) + 1);
    runeSummary = [...counts.entries()]
      .map(([n, k]) => (k > 1 ? k + "× " + n : n))
      .join(", ");
  }

  // Build authentic centered tooltip sections separated by tapered rarity-colored dividers
  const sections = [];

  // 1. Item Class & Base Properties (Quality, Armour/Evasion/ES/Damage/APS/Crit)
  const propLines = [];
  if (c.itemClass) {
    propLines.push(`<div class="poeClass">${esc(c.itemClass)}</div>`);
  }
  if (c.quality && c.quality !== "0") {
    propLines.push(
      `<div class="poeProp"><span class="poePropLbl">Quality:</span> <span class="poeAug">+${esc(c.quality)}%</span></div>`,
    );
  }
  for (const r of c.baseStatRows) {
    propLines.push(
      `<div class="poeProp"><span class="poePropLbl">${esc(r.label)}:</span> <span class="${r.augmented ? "poeAug" : "poeVal"}">${esc(r.value)}</span></div>`,
    );
  }
  if (propLines.length) {
    sections.push(`<div class="poeSec poeProps">${propLines.join("")}</div>`);
  }

  // 2. Item Level & Requirements
  const reqLines = [];
  if (c.ilvl) {
    reqLines.push(
      `<div class="poeReq"><span class="poePropLbl">Item Level:</span> <span class="poeVal">${esc(c.ilvl)}</span></div>`,
    );
  }
  const reqParts = [];
  if (c.reqLevel) reqParts.push(`<span class="poePropLbl">Level</span> <span class="poeVal">${esc(c.reqLevel)}</span>`);
  if (c.reqStr) reqParts.push(`<span class="poeVal">${esc(c.reqStr)}</span> <span class="poePropLbl">Str</span>`);
  if (c.reqDex) reqParts.push(`<span class="poeVal">${esc(c.reqDex)}</span> <span class="poePropLbl">Dex</span>`);
  if (c.reqInt) reqParts.push(`<span class="poeVal">${esc(c.reqInt)}</span> <span class="poePropLbl">Int</span>`);
  if (reqParts.length) {
    reqLines.push(
      `<div class="poeReq"><span class="poePropLbl">Requires:</span> ${reqParts.join('<span class="poePropLbl">, </span>')}</div>`,
    );
  }
  if (reqLines.length) {
    sections.push(`<div class="poeSec poeReqs">${reqLines.join("")}</div>`);
  }

  // 3. Enchant / Rune Mods (crisp pale ice-cyan right below Requires, matching in-game Surge of the Tide)
  if (c.enchants.length) {
    sections.push(
      `<div class="poeSec poeEnchants"${runeSummary ? ` title="Runes: ${esc(runeSummary)}"` : ""}>${c.enchants.map((t) => `<div>${annotateGearModHtml(t)}</div>`).join("")}</div>`,
    );
  }

  // 4. Granted Skills & Implicits
  if (c.grantedSkills.length) {
    sections.push(
      `<div class="poeSec poeGranted">${c.grantedSkills.map((t) => `<div>${annotateGearModHtml(t)}</div>`).join("")}</div>`,
    );
  }
  if (c.implicits.length) {
    sections.push(
      `<div class="poeSec poeImplicits">${c.implicits.map((t) => `<div>${annotateGearModHtml(t)}</div>`).join("")}</div>`,
    );
  }

  // 5. Explicit / Crafted / Fractured Modifiers
  if (c.explicits.length) {
    sections.push(
      `<div class="poeSec poeExplicit">${c.explicits
        .map((m) => `<div class="mod-${m.kind}">${annotateGearModHtml(m.text)}</div>`)
        .join("")}</div>`,
    );
  }

  // 6. Corrupted tag
  if (c.corrupted) {
    sections.push(`<div class="poeSec poeCorrupted">Corrupted</div>`);
  }

  const runePips = c.runes.length
    ? `<span class="poeRunePips" title="Socketed runes: ${esc(runeSummary)}">${c.runes.map(() => "❖").join("")}</span>`
    : "";

  const tooltip =
    `<div class="poeCard ${rarityCls}">` +
    `<div class="poeBanner">` +
    `<span class="poeCapWrap left">${POE_FILIGREE_CAP}</span>` +
    `<div class="poeBannerText">` +
    `<div class="poeName">${esc(c.name)}</div>` +
    (c.base ? `<div class="poeBase">${esc(c.base)}</div>` : "") +
    `</div>` +
    `<span class="poeCapWrap right">${POE_FILIGREE_CAP}</span>` +
    `</div>` +
    `<div class="poeBody">` +
    sections.join('<div class="poeDiv" aria-hidden="true"></div>') +
    `</div>` +
    `</div>`;

  if (!slotName) return tooltip;
  return (
    `<div class="poeSlotWrap">` +
    `<div class="poeEyebrow"><span class="poeSlotTag">${esc(slotName)}${runePips}</span>` +
    `<button class="poeEditBtn" data-a="gear" data-v="${esc(slotName)}" title="Edit or paste raw item text" aria-label="Edit ${esc(slotName)}">${ICON_EDIT_PENCIL}<span>Edit</span></button></div>` +
    tooltip +
    impactHtml +
    `</div>`
  );
}

const gearSwapCache = new Map();
let gearBaseRotCache = { key: "", rot: null };

function invalidateGearDeltaCache() {
  gearSwapCache.clear();
  gearBaseRotCache = { key: "", rot: null };
  gearRareCache = null;
}

function getGearEvalCachePrefix(build) {
  if (!build) return "";
  const ui=typeof statsUI!=="undefined" ? statsUI : {};
  return BuildEval.buildFingerprint(build,{set:ui.set,includeConditional:ui.includeConditional,
    gemLevel:ui.gemLevel,scenario:ui.scenario,useRefGear:false});
}

function getCachedGearBaseRot(build, prefix) {
  if (gearBaseRotCache.key === prefix && gearBaseRotCache.rot) {
    return gearBaseRotCache.rot;
  }
  if (typeof BuildEval === "undefined" || !BuildEval.evaluateRotation) return null;
  const set = typeof statsUI !== "undefined" ? statsUI.set : "I";
  const includeConditional =
    typeof statsUI !== "undefined" ? !!statsUI.includeConditional : false;
  const gemLevel = typeof statsUI !== "undefined" ? statsUI.gemLevel : null;
  const rot = BuildEval.evaluateRotation(build, {
    source: "combined",
    set,
    includeConditional,
    gemLevel,
    scenario:typeof statsUI!=="undefined" ? statsUI.scenario : undefined,
    usePlaystyle: true,
    useRefGear: false,
  });
  gearBaseRotCache = { key: prefix, rot };
  return rot;
}

function evalGearSwapCached(build, slot, candidate, candidateKey = "") {
  if (!build || typeof AtlasEngine === "undefined" || !AtlasEngine.evaluateItemSwap) {
    return null;
  }
  const prefix = getGearEvalCachePrefix(build);
  const key = JSON.stringify([prefix,slot,candidateKey,candidate]);
  if (gearSwapCache.has(key)) return gearSwapCache.get(key);
  const baseRot = getCachedGearBaseRot(build, prefix);
  const set = typeof statsUI !== "undefined" ? statsUI.set : "I";
  const includeConditional =
    typeof statsUI !== "undefined" ? !!statsUI.includeConditional : false;
  const gemLevel = typeof statsUI !== "undefined" ? statsUI.gemLevel : null;
  const res = AtlasEngine.evaluateItemSwap(build, slot, candidate, {
    source: "combined",
    set,
    includeConditional,
    gemLevel,
    scenario:typeof statsUI!=="undefined" ? statsUI.scenario : undefined,
    useRefGear: false,
    _baseRot: baseRot || undefined,
  });
  if (gearSwapCache.size > 400) gearSwapCache.clear();
  gearSwapCache.set(key, res);
  return res;
}

function computeEquippedSlotImpact(build, slot) {
  const unequip = evalGearSwapCached(build, slot, null, "unequip:" + slot);
  if (!unequip) return null;
  const invertHit = (v) => (v === Infinity ? -Infinity : v === -Infinity ? Infinity : -v);
  const prefix = getGearEvalCachePrefix(build);
  const baseRot = getCachedGearBaseRot(build, prefix);
  const normSlot =
    typeof AtlasEngine !== "undefined" && AtlasEngine.normalizeSlotName
      ? AtlasEngine.normalizeSlotName(slot)
      : slot;
  const unmodeled = (baseRot?.unmodeled || [])
    .filter((u) => u.source === "gear" && (u.label === normSlot || u.label === slot))
    .map((u) => ({ label: u.label, text: u.text }));
  return {
    slot: unequip.slot,
    dpsDelta: -unequip.dpsDelta,
    dpsPct: +(-unequip.dpsPct).toFixed(1),
    ehpDelta: -unequip.ehpDelta,
    ehpPct: +(-unequip.ehpPct).toFixed(1),
    maxHitDelta: {
      phys: invertHit(unequip.maxHitDelta.phys),
      fire: invertHit(unequip.maxHitDelta.fire),
      cold: invertHit(unequip.maxHitDelta.cold),
      lightning: invertHit(unequip.maxHitDelta.lightning),
      chaos: invertHit(unequip.maxHitDelta.chaos),
      min: invertHit(unequip.maxHitDelta.min),
    },
    unmodeled,
  };
}

function renderGearImpactStripHtml(delta, kind = "upgrade") {
  if (!delta) return "";
  const fmtP = (v) => (v > 0 ? "+" : "") + Number(v.toFixed(1)) + "%";
  const parts = [];
  const hasDps = Math.abs(delta.dpsPct) >= 0.05 || Math.abs(delta.dpsDelta) >= 1;
  const hasEhp = Math.abs(delta.ehpPct) >= 0.05 || Math.abs(delta.ehpDelta) >= 1;
  const mhMin = delta.maxHitDelta?.min;
  const ciGain = delta.maxHitDelta?.chaos === Infinity;
  const ciLoss = delta.maxHitDelta?.chaos === -Infinity;
  const hasMh = Number.isFinite(mhMin) && Math.abs(mhMin) >= 1;

  if (hasDps) {
    const cls = delta.dpsPct > 0 ? "pos" : "neg";
    parts.push(`<span class="giMetric ${cls}">${fmtP(delta.dpsPct)} DPS</span>`);
  }
  if (hasEhp) {
    const cls = delta.ehpPct > 0 ? "pos" : "neg";
    parts.push(`<span class="giMetric ${cls}">${fmtP(delta.ehpPct)} EHP</span>`);
  }
  if (ciGain || ciLoss) {
    parts.push(
      `<span class="giMetric ${ciGain ? "pos" : "neg"}">${ciGain ? "Chaos Immune" : "−Chaos Immune"}</span>`,
    );
  } else if (hasMh) {
    const cls = mhMin > 0 ? "pos" : "neg";
    const lbl = kind === "equipped" ? "Min MaxHit" : "Max Hit";
    parts.push(`<span class="giMetric ${cls}">${fmtSignedNum(mhMin)} ${lbl}</span>`);
  }

  const unmodeled = delta.unmodeled || [];
  const unmodTitle = unmodeled.map((u) => u.text).join(" · ");
  const unmodTag = unmodeled.length
    ? `<span class="giUnmodeled" title="${esc(unmodTitle)}">Unmodeled mod</span>`
    : "";

  const label = kind === "equipped" ? '<span class="giLabel">Equipped impact:</span>' : "";
  const body = parts.length
    ? parts.join('<span class="giDot" aria-hidden="true">·</span>')
    : '<span class="giMuted">No direct DPS or EHP change</span>';
  return `<div class="poeImpactStrip gi-${kind}">${label}${body}${unmodTag}</div>`;
}

let gearTab = "Equipped",
  gearUniqueTier = "all",
  gearUniqueSlot = "All slots",
  gearUniqueTargetSlot = null,
  gearUniqueSort = "fit",
  gearUniqueLimit = 30,
  gearTagFilter = "",
  gearRareSlot = "Ring I",
  gearRareBudget = "mid",
  gearRareMetric = "combined",
  gearRareCache = null,
  gearEditingSlot = null;

function annotateGearModHtml(text) {
  if (typeof AtlasGearTags !== "undefined" && typeof AtlasGearTags.annotateGearText === "function") {
    return AtlasGearTags.annotateGearText(text);
  }
  return esc(text);
}

function renderGearTagChipsHtml(tagIds, options = {}) {
  if (typeof AtlasGearTags === "undefined" || typeof AtlasGearTags.renderTagChips !== "function") {
    return "";
  }
  return AtlasGearTags.renderTagChips(tagIds, {
    max: options.max || 4,
    activeTag: gearTagFilter || "",
    action: options.action || "gearFilterTag",
    includeSlotTags: Boolean(options.includeSlotTags),
  });
}

const DEFAULT_QUICK_GEAR_TAGS = [
  "poison",
  "fire",
  "cold",
  "lightning",
  "chaos",
  "spirit",
  "deflection",
  "critical",
  "minion",
  "armour_break",
  "bleed",
  "leech",
];

function getQuickGearFilterTags(ideas = []) {
  if (typeof AtlasGearTags === "undefined" || !AtlasGearTags.isReady()) {
    return DEFAULT_QUICK_GEAR_TAGS.slice(0, 8);
  }
  const counts = new Map();
  for (const idea of (ideas || []).slice(0, 35)) {
    const info = AtlasGearTags.getUniqueTags(idea.name);
    for (const t of info?.mechanics || []) {
      if (["life", "mana", "attributes", "resistance", "rarity", "recently"].includes(t)) continue;
      counts.set(t, (counts.get(t) || 0) + 1);
    }
  }
  const fromBuild = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([id]) => id)
    .slice(0, 4);
  const combined = [...fromBuild];
  for (const t of DEFAULT_QUICK_GEAR_TAGS) {
    if (!combined.includes(t)) combined.push(t);
    if (combined.length >= 9) break;
  }
  if (gearTagFilter && !combined.includes(gearTagFilter)) {
    combined.unshift(gearTagFilter);
  }
  return combined.slice(0, 10);
}

function renderGearTagFilterBarHtml(mode = "uniques", ideas = []) {
  if (typeof AtlasGearTags === "undefined") return "";
  const allTags = AtlasGearTags.getAllTags()
    .slice()
    .sort((a, b) => a.label.localeCompare(b.label));
  const quickTags = getQuickGearFilterTags(ideas);
  const activeMeta = gearTagFilter ? AtlasGearTags.getTagMeta(gearTagFilter) : null;
  const activeFound = gearTagFilter ? AtlasGearTags.findGearByTag(gearTagFilter) : null;

  const activePillHtml = activeMeta
    ? `<span class="gearTagActivePill" data-active-tag="${esc(activeMeta.id)}">` +
      `<span class="gtActLbl">Tag: <b>${esc(activeMeta.label)}</b></span>` +
      `<button type="button" class="gtActClear" data-a="clearGearTagFilter" title="Clear tag filter" aria-label="Clear ${esc(activeMeta.label)} filter">×</button>` +
      `</span>`
    : "";

  const quickPillsHtml = quickTags
    .map((tid) => {
      const m = AtlasGearTags.getTagMeta(tid);
      const isOn = gearTagFilter === tid;
      return (
        `<button type="button" class="gearTagChip cat-${esc(m?.category || "mechanic")}${isOn ? " is-active" : ""}" ` +
        `data-a="gearFilterTag" data-v="${esc(tid)}" data-tag="${esc(tid)}" ` +
        `title="${esc(m?.summary || m?.label || tid)}">${esc(m?.label || tid)}</button>`
      );
    })
    .join("");

  const selectHtml =
    `<label class="uniqueInlineSel gearTagSelWrap"><span>Tag</span>` +
    `<select id="gearTagSel" aria-label="Filter gear by canonical tag">` +
    `<option value="">All tags</option>` +
    allTags
      .map((t) => {
        const c = AtlasGearTags.findGearByTag(t.id).counts;
        const n = mode === "rare" ? c.affixes + c.runes : c.uniques;
        if (!n && t.id !== gearTagFilter) return "";
        return `<option value="${esc(t.id)}" ${t.id === gearTagFilter ? "selected" : ""}>${esc(t.label)} (${n})</option>`;
      })
      .join("") +
    `</select></label>`;

  const crossSummaryHtml =
    activeMeta && activeFound
      ? `<div class="gearTagSummaryBar">` +
        `<span class="gtSumDesc">${esc(activeMeta.summary)}</span>` +
        `<span class="gtSumCounts">` +
        `<b>${activeFound.counts.uniques}</b> Uniques · ` +
        `<b>${activeFound.counts.affixes}</b> Rare Affixes · ` +
        `<b>${activeFound.counts.runes}</b> Runes` +
        `</span>` +
        (mode === "uniques"
          ? `<button type="button" class="ghostAct gtJumpBtn" data-a="gearTagJumpTab" data-v="Rare targets">Rare Affixes &amp; Runes →</button>`
          : `<button type="button" class="ghostAct gtJumpBtn" data-a="gearTagJumpTab" data-v="Unique ideas">Matching Uniques (${activeFound.counts.uniques}) →</button>`) +
        `</div>`
      : "";

  return (
    `<div class="gearTagFilterBar">` +
    `<div class="gearTagFilterRow">` +
    selectHtml +
    activePillHtml +
    `<div class="gearTagQuickList" role="group" aria-label="Quick mechanic tag filters">${quickPillsHtml}</div>` +
    `</div>` +
    crossSummaryHtml +
    `</div>`
  );
}

function renderTaggedRareDiscoveryHtml(tagId, currentGearSlot = "") {
  if (!tagId || typeof AtlasGearTags === "undefined" || !AtlasGearTags.isReady()) return "";
  const data = AtlasGearTags.getData();
  const meta = AtlasGearTags.getTagMeta(tagId);
  const found = AtlasGearTags.findGearByTag(tagId);
  if (!found || (!found.affixes.length && !found.runes.length)) {
    return `<p class="mutedSmall taggedEmptyNote">No Rare Affixes or Runes match tag <b>${esc(meta?.label || tagId)}</b>.</p>`;
  }

  const slotKeyNorm = String(currentGearSlot || "")
    .toLowerCase()
    .replace(/\s+[ivx]+$/i, "")
    .replace(/\s+/g, "_");

  const affixItems = found.affixes
    .map((key) => ({ key, ...(data?.affixes?.[key] || {}) }))
    .filter((a) => a.name || a.statTemplate)
    .sort((a, b) => {
      const aMatch = (a.slots || []).some((s) => s === slotKeyNorm || (slotKeyNorm === "offhand" && (s === "shield" || s === "focus" || s === "quiver")) || (slotKeyNorm === "weapon" && /weapon|bow|crossbow|wand|staff|talisman|sceptre/.test(s))) ? 1 : 0;
      const bMatch = (b.slots || []).some((s) => s === slotKeyNorm || (slotKeyNorm === "offhand" && (s === "shield" || s === "focus" || s === "quiver")) || (slotKeyNorm === "weapon" && /weapon|bow|crossbow|wand|staff|talisman|sceptre/.test(s))) ? 1 : 0;
      return bMatch - aMatch || (a.name || "").localeCompare(b.name || "");
    });

  const runeItems = found.runes
    .map((name) => ({ name, ...(data?.runes?.[name] || {}) }))
    .filter((r) => r.name);

  const affixRowsHtml = affixItems
    .slice(0, 12)
    .map((a) => {
      const slotsText = (a.slots || []).slice(0, 4).map((s) => s.replace(/_/g, " ")).join(", ") + ((a.slots || []).length > 4 ? ` +${a.slots.length - 4}` : "");
      return (
        `<div class="taggedDiscRow">` +
        `<div class="taggedDiscMain">` +
        `<span class="rareModTag">${a.affixType === "prefix" ? "P" : "S"}</span>` +
        `<span class="taggedDiscText">${annotateGearModHtml(a.statTemplate || a.name)}</span>` +
        `</div>` +
        `<span class="taggedDiscSlots">${esc(slotsText)}</span>` +
        `</div>`
      );
    })
    .join("");

  const runeRowsHtml = runeItems
    .slice(0, 8)
    .map((r) => {
      const kindLbl = r.kind === "soul_core" ? "Soul Core" : r.kind === "idol" ? "Idol" : r.kind === "abyssal_eye" ? "Abyssal Eye" : "Rune";
      const slotsText = (r.slotTypes || []).slice(0, 4).map((s) => s.replace(/_/g, " ")).join(", ");
      return (
        `<div class="taggedDiscRow">` +
        `<div class="taggedDiscMain">` +
        `<span class="engChip">${esc(kindLbl)}</span>` +
        `<b>${esc(r.name)}</b>` +
        `</div>` +
        `<span class="taggedDiscSlots">${esc(slotsText)}</span>` +
        `</div>`
      );
    })
    .join("");

  return (
    `<section class="taggedDiscoverySec" aria-label="Rare affixes and runes matching ${esc(meta?.label || tagId)}">` +
    `<div class="engSummaryStrip">` +
    `<span>MATCHING RARE AFFIXES &amp; RUNES · ${esc((meta?.label || tagId).toUpperCase())}</span>` +
    `<span class="engMetaMs">${affixItems.length} affixes · ${runeItems.length} runes</span>` +
    `</div>` +
    (affixRowsHtml
      ? `<div class="taggedDiscGroup"><div class="taggedDiscSub">Rare Affix Families (${affixItems.length})</div>${affixRowsHtml}</div>`
      : "") +
    (runeRowsHtml
      ? `<div class="taggedDiscGroup"><div class="taggedDiscSub">Runes &amp; Soul Cores (${runeItems.length})</div>${runeRowsHtml}</div>`
      : "") +
    `</section>`
  );
}

const CORE_LOADOUT_SLOTS = [
  { key: "Weapon I", label: "Weapon I", uniqueBucket: "Weapon", rareSlot: "Weapon I" },
  { key: "Offhand I", label: "Offhand / Weapon II", uniqueBucket: "Shield", rareSlot: "Offhand I" },
  { key: "Helmet", label: "Helmet", uniqueBucket: "Helmet", rareSlot: "Helmet" },
  { key: "Body armour", label: "Body Armour", uniqueBucket: "Body armour", rareSlot: "Body armour" },
  { key: "Gloves", label: "Gloves", uniqueBucket: "Gloves", rareSlot: "Gloves" },
  { key: "Boots", label: "Boots", uniqueBucket: "Boots", rareSlot: "Boots" },
  { key: "Amulet", label: "Amulet", uniqueBucket: "Amulet", rareSlot: "Amulet" },
  { key: "Ring I", label: "Ring I", uniqueBucket: "Ring", rareSlot: "Ring I" },
  { key: "Ring II", label: "Ring II", uniqueBucket: "Ring", rareSlot: "Ring II" },
  { key: "Belt", label: "Belt", uniqueBucket: "Belt", rareSlot: "Belt" },
];

function gearSlotMeta(slotKey) {
  const canon = typeof canonicalGearSlot === "function" ? canonicalGearSlot(slotKey) : slotKey;
  return (
    CORE_LOADOUT_SLOTS.find((s) => s.key === canon) || {
      key: canon || slotKey,
      label: canon || slotKey,
      uniqueBucket: "All slots",
      rareSlot: "Ring I",
    }
  );
}

const RARE_TARGET_SLOTS = [
  ["Ring I", "Ring I"],
  ["Ring II", "Ring II"],
  ["Amulet", "Amulet"],
  ["Belt", "Belt"],
  ["Weapon I", "Weapon I"],
  ["Helmet", "Helmet"],
  ["Body armour", "Body Armour"],
  ["Gloves", "Gloves"],
  ["Boots", "Boots"],
  ["Offhand I", "Offhand / Shield"],
];

const TRADE_SLOT_CATEGORIES = {
  "ring i": "accessory.ring",
  "ring ii": "accessory.ring",
  ring: "accessory.ring",
  amulet: "accessory.amulet",
  belt: "accessory.belt",
  helmet: "armour.helmet",
  "body armour": "armour.chest",
  body_armour: "armour.chest",
  gloves: "armour.gloves",
  boots: "armour.boots",
  "offhand i": "armour.shield",
  "offhand ii": "armour.shield",
  shield: "armour.shield",
  focus: "armour.focus",
  quiver: "armour.quiver",
  "weapon i": "weapon",
  "weapon ii": "weapon",
  weapon: "weapon",
  "jewel i": "jewel",
  jewel: "jewel",
};

function poe2TradeCategoryFor(slotName, baseName = "") {
  const bInfo =
    baseName && typeof BASES !== "undefined" && BASES?.[baseName] ? BASES[baseName] : null;
  const bType = String(bInfo?.type || "").toLowerCase();
  if (bType === "focus") return "armour.focus";
  if (bType === "quiver") return "armour.quiver";
  if (bType === "shield") return "armour.shield";
  if (bType === "bow") return "weapon.bow";
  if (bType === "crossbow") return "weapon.crossbow";
  if (bType === "wand") return "weapon.wand";
  if (bType === "staff") return "weapon.staff";
  if (bType === "quarterstaff") return "weapon.warstaff";
  if (bType === "sceptre") return "weapon.sceptre";
  if (bType === "spear") return "weapon.spear";
  const key = String(slotName || "").trim().toLowerCase();
  return TRADE_SLOT_CATEGORIES[key] || "weapon";
}

function buildRareTradeUrl(rareResult, league = "Standard") {
  const lg = String(league || "Standard").trim() || "Standard";
  const slot = rareResult?.gearSlot || rareResult?.slot || "Ring I";
  const baseName = rareResult?.baseName || rareResult?.shoppingCard?.baseName || "";
  const category = poe2TradeCategoryFor(slot, baseName);
  const allMods = [
    ...(rareResult?.shoppingCard?.prefixes || []),
    ...(rareResult?.shoppingCard?.suffixes || []),
  ];
  const maxModIlvl = allMods.reduce((mx, m) => Math.max(mx, Number(m?.ilvl || 0)), 0);
  const typeFilters = {
    category: { option: category },
    rarity: { option: "rare" },
  };
  if (maxModIlvl > 1) {
    typeFilters.ilvl = { min: Math.min(82, Math.max(1, maxModIlvl)) };
  }
  const q = {
    status: { option: "online" },
    ...(baseName ? { type: baseName } : {}),
    stats: [{ type: "and", filters: [] }],
    filters: {
      type_filters: {
        filters: typeFilters,
      },
    },
  };
  return (
    "https://www.pathofexile.com/trade2/search/poe2/" +
    encodeURIComponent(lg) +
    "?q=" +
    encodeURIComponent(JSON.stringify({ query: q, sort: { price: "asc" } }))
  );
}

function buildUniqueTradeUrl(uniqueItem, baseOverride = "", league = "Standard") {
  const lg = String(league || "Standard").trim() || "Standard";
  const name = Array.isArray(uniqueItem)
    ? String(uniqueItem[0] || "")
    : String(uniqueItem?.name || uniqueItem?.computed?.name || "");
  const base =
    String(baseOverride || "") ||
    (Array.isArray(uniqueItem)
      ? String(uniqueItem[2] || "")
      : String(uniqueItem?.base || uniqueItem?.computed?.baseName || ""));
  const q = {
    status: { option: "online" },
    ...(name ? { name } : {}),
    ...(base ? { type: base } : {}),
    stats: [{ type: "and", filters: [] }],
  };
  return (
    "https://www.pathofexile.com/trade2/search/poe2/" +
    encodeURIComponent(lg) +
    "?q=" +
    encodeURIComponent(JSON.stringify({ query: q, sort: { price: "asc" } }))
  );
}

const UNIQUE_SLOT_BUCKETS = [
  "All slots",
  "Weapon",
  "Helmet",
  "Body armour",
  "Gloves",
  "Boots",
  "Shield",
  "Amulet",
  "Ring",
  "Belt",
];

function uniqueSlotBucket(slot) {
  const k = String(slot || "").toLowerCase();
  if (
    [
      "sword",
      "mace",
      "staff",
      "talisman",
      "bow",
      "crossbow",
      "wand",
      "sceptre",
      "dagger",
      "axe",
      "claw",
      "flail",
      "spear",
    ].includes(k)
  )
    return "Weapon";
  if (k === "helmet") return "Helmet";
  if (k === "body") return "Body armour";
  if (k === "gloves") return "Gloves";
  if (k === "boots") return "Boots";
  if (k === "shield" || k === "focus" || k === "quiver") return "Shield";
  if (k === "amulet") return "Amulet";
  if (k === "ring") return "Ring";
  if (k === "belt") return "Belt";
  if (k === "flask") return "Flask";
  if (k === "jewel") return "Jewel";
  return k ? k[0].toUpperCase() + k.slice(1) : "Other";
}

function defaultEquipSlotFor(slot) {
  const k = String(slot || "").toLowerCase();
  if (k === "body") return "Body armour";
  if (k === "helmet") return "Helmet";
  if (k === "gloves") return "Gloves";
  if (k === "boots") return "Boots";
  if (k === "belt") return "Belt";
  if (k === "amulet") return "Amulet";
  if (k === "ring") return "Ring I";
  if (k === "shield" || k === "focus" || k === "quiver") return "Offhand I";
  if (k === "flask") return "Flask I";
  if (k === "jewel") return "Jewel I";
  return "Weapon I";
}

function renderUniqueTooltip(item, options = {}) {
  const buildLevel = options.buildLevel ?? (typeof B !== "undefined" ? Number(B?.level) || 65 : 65);
  const c =
    item?.computed ||
    (typeof BuildEval !== "undefined"
      ? BuildEval.computeUniqueStats(item, { buildLevel })
      : null);

  if (!c) {
    const name = Array.isArray(item) ? item[0] : item?.name || "";
    const base = Array.isArray(item) ? item[2] : item?.base || item?.type || "";
    const mods = Array.isArray(item) ? item[3] : item?.mods || [];
    return renderItemCardBody(
      "Rarity: UNIQUE\n" + name + "\n" + base + "\nImplicits: 0\n" + mods.join("\n"),
    );
  }

  const sections = [];

  // 1. Base Class & Computed Defences / Weapon Stats
  const propLines = [];
  if (c.itemClass) {
    propLines.push(`<div class="poeClass">${esc(c.itemClass)}</div>`);
  }
  for (const r of c.statRows) {
    const valHtml = r.html
      ? `<span class="poeVal">${r.html}</span>`
      : `<span class="${r.augmented ? "poeAug" : "poeVal"}">${esc(r.value)}</span>`;
    propLines.push(
      `<div class="poeProp${r.isDps ? " poeDpsRow" : ""}"><span class="poePropLbl">${esc(r.label)}:</span> ${valHtml}</div>`,
    );
  }
  if (propLines.length) {
    sections.push(`<div class="poeSec poeProps">${propLines.join("")}</div>`);
  }

  // 2. Requires: Level XX, YY Str, ZZ Dex, WW Int
  const reqParts = [];
  reqParts.push(
    `<span class="poePropLbl">Level</span> <span class="poeVal">${esc(c.reqLevel)}</span>`,
  );
  const attrCls = c.reqAugmented ? "poeAug" : "poeVal";
  if (c.reqStr)
    reqParts.push(`<span class="${attrCls}">${esc(c.reqStr)}</span> <span class="poePropLbl">Str</span>`);
  if (c.reqDex)
    reqParts.push(`<span class="${attrCls}">${esc(c.reqDex)}</span> <span class="poePropLbl">Dex</span>`);
  if (c.reqInt)
    reqParts.push(`<span class="${attrCls}">${esc(c.reqInt)}</span> <span class="poePropLbl">Int</span>`);
  sections.push(
    `<div class="poeSec poeReqs"><div class="poeReq"><span class="poePropLbl">Requires:</span> ${reqParts.join('<span class="poePropLbl">, </span>')}</div></div>`,
  );

  // 3. Granted Skills & Explicit Unique Modifiers
  const granted = [];
  const explicits = [];
  for (const m of c.cleanMods) {
    if (/^Grants Skill:/i.test(m)) granted.push(m);
    else explicits.push(m);
  }
  if (granted.length) {
    sections.push(
      `<div class="poeSec poeGranted">${granted.map((t) => `<div>${annotateGearModHtml(t)}</div>`).join("")}</div>`,
    );
  }
  if (explicits.length) {
    sections.push(
      `<div class="poeSec poeExplicit">${explicits.map((t) => `<div class="mod-explicit">${annotateGearModHtml(t)}</div>`).join("")}</div>`,
    );
  }

  return (
    `<div class="poeCard rarity-unique">` +
    `<div class="poeBanner">` +
    `<span class="poeCapWrap left">${POE_FILIGREE_CAP}</span>` +
    `<div class="poeBannerText">` +
    `<div class="poeName">${esc(c.name)}</div>` +
    (c.baseName ? `<div class="poeBase">${esc(c.baseName)}</div>` : "") +
    `</div>` +
    `<span class="poeCapWrap right">${POE_FILIGREE_CAP}</span>` +
    `</div>` +
    `<div class="poeBody">` +
    sections.join('<div class="poeDiv" aria-hidden="true"></div>') +
    `</div>` +
    `</div>`
  );
}

function renderLibraryUniqueCard(g, i) {
  const buildLevel = typeof B !== "undefined" ? Number(B?.level) || 65 : 65;
  const c =
    typeof BuildEval !== "undefined"
      ? BuildEval.computeUniqueStats(g, { buildLevel })
      : null;
  const slotLabel = c?.itemClass || g[1];
  const tierChip = c
    ? `<span class="tierChip tier-${c.tier}" title="${esc(c.tierLabel)} · Requires Level ${c.reqLevel}">${esc(c.tierShort)} · Lvl ${c.reqLevel}</span>`
    : "";
  const uTags =
    typeof AtlasGearTags !== "undefined"
      ? AtlasGearTags.getUniqueTags(g[0])?.tags || AtlasGearTags.getItemTags(g).tags
      : [];
  const tagChipsHtml = renderGearTagChipsHtml(uTags, { max: 4 });
  return (
    `<div class="poeSlotWrap">` +
    `<div class="poeEyebrow poeIdeaEyebrow">` +
    `<div class="poeIdeaTop">` +
    `<div class="poeIdeaMeta"><span class="poeSlotTag">${esc(slotLabel)}</span>${tierChip}</div>` +
    `<div class="poeCardActs">` +
    btn("Equip", "equip", i, "ghostAct accent") +
    btn("Trade", "find", i, "ghostAct") +
    `</div>` +
    `</div>` +
    tagChipsHtml +
    `</div>` +
    renderUniqueTooltip(c ? { computed: c } : g, { buildLevel }) +
    `</div>`
  );
}

function renderUniqueIdeaCard(idea, swapDelta = null) {
  const buildLevel = typeof B !== "undefined" ? Number(B?.level) || 65 : 65;
  const c =
    idea.computed ||
    (typeof BuildEval !== "undefined"
      ? BuildEval.computeUniqueStats(idea, { buildLevel })
      : null);
  const slotLabel = c?.itemClass || idea.type;
  const tierChip = c
    ? `<span class="tierChip tier-${c.tier}" title="${esc(c.tierLabel)} · Requires Level ${c.reqLevel}${c.fitsLevel ? "" : ` (above build Lvl ${buildLevel})`}">${esc(c.tierShort)} · Lvl ${c.reqLevel}</span>`
    : "";
  const matchList = idea.match || [];
  const fitLine = matchList.length
    ? `<div class="poeFitReason" title="Matches your build: ${esc(matchList.join(", "))}">Fits: ${esc(matchList.slice(0, 4).join(" · "))}</div>`
    : "";
  let delta = swapDelta || idea.swapDelta || null;
  if (
    !delta &&
    typeof B !== "undefined" &&
    B &&
    typeof AtlasEngine !== "undefined" &&
    AtlasEngine.evaluateItemSwap
  ) {
    const targetSlot = defaultEquipSlotFor(idea.type);
    const rawUnique = typeof U !== "undefined" && U?.[idea.i] ? U[idea.i] : idea;
    delta = evalGearSwapCached(B, targetSlot, rawUnique, "u:" + (idea.i ?? idea.name));
  }
  const tradeUrl = buildUniqueTradeUrl(
    c ? { name: c.name, base: c.baseName } : idea,
    "",
    typeof query !== "undefined" ? query.league : "Standard",
  );
  const deltaStrip = renderGearImpactStripHtml(delta, "upgrade");
  const uName = c?.name || idea.name;
  const uTagInfo =
    typeof AtlasGearTags !== "undefined"
      ? AtlasGearTags.getUniqueTags(uName) || AtlasGearTags.getItemTags(idea)
      : null;
  const tagChipsHtml = renderGearTagChipsHtml(uTagInfo?.tags || [], { max: 4 });
  const tooltip = renderUniqueTooltip(c ? { ...idea, computed: c } : idea, { buildLevel });
  return (
    `<div class="poeSlotWrap">` +
    `<div class="poeEyebrow poeIdeaEyebrow">` +
    `<div class="poeIdeaTop">` +
    `<div class="poeIdeaMeta"><span class="poeSlotTag">${esc(slotLabel)}</span>${tierChip}</div>` +
    `<div class="poeCardActs">` +
    btn("Equip", "equip", idea.i, "ghostAct accent") +
    btn("Compare", "compareUnique", idea.i, "ghostAct") +
    `<a class="ghostAct poeTradeLink" href="${esc(tradeUrl)}" target="_blank" rel="noopener" title="Search ${esc(c?.name || idea.name)} on PoE 2 Trade">Trade ↗</a>` +
    `</div>` +
    `</div>` +
    tagChipsHtml +
    fitLine +
    deltaStrip +
    `</div>` +
    tooltip +
    `</div>`
  );
}

function filterAndSortUniqueIdeas(ideas, options = {}) {
  const buildLevel = Number(options.buildLevel) || 65;
  const tier = options.tier || "all";
  const slot = options.slot || "All slots";
  const sort = options.sort || "fit";
  const build = options.build || (typeof B !== "undefined" ? B : null);

  const enriched = ideas.map((x) => ({
    ...x,
    computed:
      x.computed ||
      (typeof BuildEval !== "undefined"
        ? BuildEval.computeUniqueStats(x, { buildLevel })
        : null),
    slotBucket: x.slotBucket || uniqueSlotBucket(x.type),
  }));

  const slotFiltered = enriched.filter(
    (x) => slot === "All slots" || x.slotBucket === slot,
  );

  const tierCounts = {
    all: slotFiltered.length,
    fits: slotFiltered.filter((x) => x.computed?.fitsLevel).length,
    endgame: slotFiltered.filter((x) => x.computed?.tier === "endgame").length,
    mid: slotFiltered.filter((x) => x.computed?.tier === "mid").length,
    leveling: slotFiltered.filter((x) => x.computed?.tier === "leveling").length,
  };

  let filtered = slotFiltered.filter((x) => {
    if (tier === "all") return true;
    if (tier === "fits") return !!x.computed?.fitsLevel;
    return x.computed?.tier === tier;
  });

  if (
    (sort === "dpsGain" || sort === "ehpGain") &&
    build &&
    typeof AtlasEngine !== "undefined" &&
    AtlasEngine.evaluateItemSwap
  ) {
    // Pre-rank by relevance/power when list is large so swap evaluation stays snappy (<100ms)
    const evalCap = Math.max(30, Number(options.evalCap) || 45);
    const rankedPool = filtered
      .slice()
      .sort(
        (a, b) =>
          b.points - a.points ||
          (b.computed?.powerScore || 0) - (a.computed?.powerScore || 0) ||
          (b.computed?.reqLevel || 1) - (a.computed?.reqLevel || 1),
      );
    const toEval = rankedPool.slice(0, evalCap);
    const rest = rankedPool.slice(evalCap);
    for (const item of toEval) {
      const targetSlot = defaultEquipSlotFor(item.type);
      const rawUnique = typeof U !== "undefined" && U?.[item.i] ? U[item.i] : item;
      item.swapDelta = evalGearSwapCached(
        build,
        targetSlot,
        rawUnique,
        "u:" + (item.i ?? item.name),
      );
    }
    toEval.sort((a, b) => {
      const da = a.swapDelta;
      const db = b.swapDelta;
      if (sort === "dpsGain") {
        return (
          (db?.dpsPct ?? -9999) - (da?.dpsPct ?? -9999) ||
          (db?.dpsDelta ?? -9999) - (da?.dpsDelta ?? -9999) ||
          (db?.ehpPct ?? -9999) - (da?.ehpPct ?? -9999)
        );
      }
      return (
        (db?.ehpPct ?? -9999) - (da?.ehpPct ?? -9999) ||
        (db?.maxHitDelta?.min ?? -9999) - (da?.maxHitDelta?.min ?? -9999) ||
        (db?.dpsPct ?? -9999) - (da?.dpsPct ?? -9999)
      );
    });
    filtered = toEval.concat(rest);
  } else {
    filtered.sort((a, b) => {
      if (sort === "level") {
        return (
          (b.computed?.reqLevel || 1) - (a.computed?.reqLevel || 1) ||
          b.points - a.points
        );
      }
      if (sort === "power") {
        return (
          (b.computed?.powerScore || 0) - (a.computed?.powerScore || 0) ||
          (b.computed?.reqLevel || 1) - (a.computed?.reqLevel || 1) ||
          b.points - a.points
        );
      }
      return (
        b.points - a.points ||
        (b.computed?.reqLevel || 1) - (a.computed?.reqLevel || 1)
      );
    });
  }

  return { enriched, filtered, tierCounts };
}

function formatRareModImpact(m) {
  const parts = [];
  if (Math.abs(m.dpsPct || 0) >= 0.05) {
    const v = Number(m.dpsPct);
    parts.push(`<span class="${v > 0 ? "pos" : "neg"}">${v > 0 ? "+" : "−"}${Math.abs(v).toFixed(2)}% DPS</span>`);
  }
  if (Math.abs(m.ehpPct || 0) >= 0.05) {
    const v = Number(m.ehpPct);
    parts.push(`<span class="${v > 0 ? "pos" : "neg"}">${v > 0 ? "+" : "−"}${Math.abs(v).toFixed(2)}% EHP</span>`);
  }
  if (Number.isFinite(m.minMaxHitDelta) && Math.abs(m.minMaxHitDelta) >= 1) {
    const v = Math.round(m.minMaxHitDelta);
    parts.push(`<span class="${v > 0 ? "pos" : "neg"}">${v > 0 ? "+" : "−"}${Math.abs(v)} Max Hit</span>`);
  }
  return parts.length ? parts.join('<span class="giDot" aria-hidden="true">·</span>') : `<span class="giMuted">Utility</span>`;
}

function renderStatWeights(weights) {
  const column = (list, metric, count) => {
    const rows = list.slice(0, count).map(row => {
      const pct = row[row.metric + "Pct"];
      return `<div class="weightRow" title="${esc(row.mod)} · T${row.tier} · ${esc(row.slots.join(", "))}">
        <span>${esc(row.label)}</span><span class="weightBar"><span style="width:${row.weight}%"></span></span>
        <em>${row.weight}</em><b>${pct > 0 ? "+" : ""}${pct.toFixed(1)}%</b></div>`;
    });
    return `<div><small>${metric} PER T1 ROLL</small>${rows.join("")}</div>`;
  };
  const fixes = weights.fixes.map(f => {
    const stat = f.stat.replace("Res", "").replace(/^./, ch => ch.toUpperCase());
    return `${stat} +${f.amount}${f.kind === "cap" ? "%" : ""}`;
  }).join(" · ");
  const notices = weights.saturation.filter(s => !s.includes("uncapped")).map(s =>
    `<span class="weightNotice">${esc(s)}</span>`).join("");
  return `<section class="statWeights" aria-label="Live build stat weights">
    <div class="weightHeading"><strong>LIVE BUILD STAT WEIGHTS</strong>
      <button class="ghostAct" type="button" id="copyTradeWeights">Copy Trade Weights</button></div>
    <div class="weightGrid">${column(weights.offense, "DPS", 6)}${column(weights.defense, "EHP", 4)}</div>
    <div class="weightFoot"><span>Top weight = 100 per metric</span>${notices}</div>
    ${fixes ? `<div class="weightFixes"><b>Requirements &amp; caps</b> · ${esc(fixes)}</div>` : ""}
  </section>`;
}

function tradeWeightSummary(weights) {
  return ["Exile Atlas · PoE 2 · Relative weights per roll (best = 100)",
    ...[["DPS", weights.offense], ["EHP", weights.defense]].flatMap(([metric, rows]) =>
      [metric, ...rows.filter(row => row.weight > 0).map(row =>
        `${row.weight} · ${row.mod} (T${row.tier}, +${row[row.metric + "Pct"]}% ${metric})`)]),
    ...weights.saturation].join("\n");
}

function renderRareTargetsPane(pane) {
  const budgetTabs = [
    ["league_start", "League start"],
    ["mid", "Mid"],
    ["endgame", "Endgame"],
  ];
  const metricTabs = [
    ["combined", "Combined"],
    ["dps", "DPS"],
    ["ehp", "EHP"],
    ["max_hit", "Max Hit"],
  ];
  const controlsHtml =
    `<div class="rareControls">` +
    `<div class="rareFilterRow">` +
    `<label class="uniqueInlineSel"><span>Slot</span><select id="rareSlotSel" aria-label="Target rare slot">` +
    RARE_TARGET_SLOTS.map(
      ([val, lbl]) =>
        `<option value="${esc(val)}" ${val === gearRareSlot ? "selected" : ""}>${esc(lbl)}</option>`,
    ).join("") +
    `</select></label>` +
    `<div class="rareToggleGroup" role="group" aria-label="Budget tier">` +
    budgetTabs
      .map(([k, lbl]) =>
        btn(lbl, "rareBudget", k, "tabBtn" + (gearRareBudget === k ? " on" : "")),
      )
      .join("") +
    `</div>` +
    `<span class="barSep" aria-hidden="true"></span>` +
    `<div class="rareToggleGroup" role="group" aria-label="Optimization metric">` +
    metricTabs
      .map(([k, lbl]) =>
        btn(lbl, "rareMetric", k, "tabBtn" + (gearRareMetric === k ? " on" : "")),
      )
      .join("") +
    `</div>` +
    `</div>` +
    renderGearTagFilterBarHtml("rare") +
    `</div>`;

  const bindSlotSelect = () => {
    const selEl = $("#rareSlotSel");
    if (selEl) {
      selEl.onchange = (e) => {
        gearRareSlot = e.target.value;
        renderRareTargetsPane(pane);
      };
    }
    const tagSelEl = $("#gearTagSel");
    if (tagSelEl) {
      tagSelEl.onchange = (e) => {
        gearTagFilter = String(e.target.value || "").trim().toLowerCase();
        renderRareTargetsPane(pane);
      };
    }
  };

  if (typeof AtlasEngine === "undefined" || !AtlasEngine.findRareTargets) {
    pane.innerHTML = controlsHtml + `<p class="mutedSmall">Rare optimizer unavailable.</p>`;
    bindSlotSelect();
    return;
  }

  const reqLibs = ["affixes", "runes", "gemCurves"];
  if (AtlasEngine.hasExtraData && !AtlasEngine.hasExtraData(reqLibs)) {
    pane.innerHTML =
      controlsHtml + `<p class="lazyLoadingNote">Loading datamined libraries…</p>`;
    bindSlotSelect();
    AtlasEngine.ensureExtraData(reqLibs)
      .then(() => {
        const visible =
          typeof isPanelVisible === "function"
            ? isPanelVisible("Gear")
            : drawer === "Gear" || page === "Gear";
        if (gearTab === "Rare targets" && visible) {
          const curPane = $("#gearPane");
          if (curPane) renderRareTargetsPane(curPane);
        }
      })
      .catch((err) => {
        const curPane = $("#gearPane");
        if (curPane) {
          curPane.innerHTML =
            controlsHtml +
            `<p class="mutedSmall">Could not load datamined libraries (${esc(err?.message || "error")}).</p>`;
          bindSlotSelect();
        }
      });
    return;
  }

  const cacheKey = `${getGearEvalCachePrefix(B)}||${gearRareSlot}||${gearRareBudget}||${gearRareMetric}`;
  let res;
  if (gearRareCache?.key === cacheKey) {
    res = gearRareCache.result;
  } else {
    res = AtlasEngine.findRareTargets(B, {
      slot: gearRareSlot,
      budget: gearRareBudget,
      metric: gearRareMetric,
    });
    gearRareCache = { key: cacheKey, result: res };
  }

  const card = res.shoppingCard;
  const upg = card?.upgradeVsCurrent || {};
  const tradeUrl = buildRareTradeUrl(
    res,
    typeof query !== "undefined" ? query.league : "Standard",
  );
  const maxIlvl = [...(card?.prefixes || []), ...(card?.suffixes || [])].reduce(
    (mx, m) => Math.max(mx, Number(m?.ilvl || 0)),
    0,
  );
  const budgetIlvl =
    gearRareBudget === "league_start" ? 55 : gearRareBudget === "endgame" ? 82 : 72;
  const targetIlvl = maxIlvl || budgetIlvl;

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

  const diffParts = [
    `<span class="giMetric ${tone(upg.dpsPct)}">${fmtPct(upg.dpsPct)} DPS</span>`,
    `<span class="giMetric ${tone(upg.ehpPct)}">${fmtPct(upg.ehpPct)} EHP</span>`,
  ];
  if (Number.isFinite(upg.minMaxHitDelta) && Math.abs(upg.minMaxHitDelta) >= 1) {
    diffParts.push(
      `<span class="giMetric ${tone(upg.minMaxHitDelta)}">${fmtInt(upg.minMaxHitDelta)} Max Hit</span>`,
    );
  }
  if (upg.lifeDelta) {
    diffParts.push(`<span class="giMetric ${tone(upg.lifeDelta)}">${fmtInt(upg.lifeDelta)} Life</span>`);
  }
  const rd = upg.resistDeltas || {};
  if (rd.fire) diffParts.push(`<span class="giMetric ${tone(rd.fire)}">${rd.fire > 0 ? "+" : ""}${rd.fire}% Fire</span>`);
  if (rd.cold) diffParts.push(`<span class="giMetric ${tone(rd.cold)}">${rd.cold > 0 ? "+" : ""}${rd.cold}% Cold</span>`);
  if (rd.lightning) diffParts.push(`<span class="giMetric ${tone(rd.lightning)}">${rd.lightning > 0 ? "+" : ""}${rd.lightning}% Light</span>`);
  if (rd.chaos) diffParts.push(`<span class="giMetric ${tone(rd.chaos)}">${rd.chaos > 0 ? "+" : ""}${rd.chaos}% Chaos</span>`);

  const renderAffixRows = (mods, kindTag) =>
    mods
      .map(
        (m) =>
          `<div class="rareModRow">` +
          `<div class="rareModText"><span class="rareModTag">${kindTag}·T${m.tier}</span><span>${annotateGearModHtml((m.stats || []).join(" · "))}</span></div>` +
          `<div class="rareModImpact">${formatRareModImpact(m)}</div>` +
          `</div>`,
      )
      .join("");

  const sections = [];
  sections.push(
    `<div class="poeSec poeReqs"><div class="poeReq"><span class="poePropLbl">Target Item Level:</span> <span class="poeVal">${targetIlvl}+</span>` +
      `<span class="poePropLbl"> · </span><span class="poeVal">${card.prefixCount}P / ${card.suffixCount}S</span></div></div>`,
  );
  if (card.prefixes.length) {
    sections.push(
      `<div class="poeSec rareModGroup"><div class="rareGroupLbl">Prefixes (${card.prefixes.length}/3)</div>${renderAffixRows(card.prefixes, "P")}</div>`,
    );
  }
  if (card.suffixes.length) {
    sections.push(
      `<div class="poeSec rareModGroup"><div class="rareGroupLbl">Suffixes (${card.suffixes.length}/3)</div>${renderAffixRows(card.suffixes, "S")}</div>`,
    );
  }

  const rareCardTags =
    typeof AtlasGearTags !== "undefined"
      ? AtlasGearTags.getItemTags(card.itemText || [...(card.prefixes || []), ...(card.suffixes || [])].flatMap((m) => m.stats || []).join("\n"), { slot: res.gearSlot }).tags
      : [];
  const rareTagChipsHtml = renderGearTagChipsHtml(rareCardTags, { max: 5 });

  const cardHtml =
    `<div class="poeSlotWrap rareShopWrap">` +
    `<div class="poeEyebrow poeIdeaEyebrow">` +
    `<div class="poeIdeaTop">` +
    `<div class="poeIdeaMeta">` +
    `<span class="poeSlotTag">${esc(res.gearSlot)}</span>` +
    `<span class="tierChip tier-endgame">${res.currentItem ? "vs " + esc(res.currentItem) : "vs Empty slot"}</span>` +
    `</div>` +
    `<div class="poeCardActs">` +
    btn("Equip target rare", "equipRareTarget", "", "ghostAct accent") +
    btn("Compare", "compareRareTarget", "", "ghostAct") +
    `<a class="ghostAct poeTradeLink" href="${esc(tradeUrl)}" target="_blank" rel="noopener">Search on PoE 2 Trade ↗</a>` +
    `</div>` +
    `</div>` +
    rareTagChipsHtml +
    `<div class="poeImpactStrip gi-upgrade"><span class="giLabel">Total upgrade:</span>${diffParts.join('<span class="giDot" aria-hidden="true">·</span>')}</div>` +
    `</div>` +
    `<div class="poeCard rarity-rare rareShopCard">` +
    `<div class="poeBanner">` +
    `<span class="poeCapWrap left">${POE_FILIGREE_CAP}</span>` +
    `<div class="poeBannerText">` +
    `<div class="poeName">${esc(card.title)}</div>` +
    `<div class="poeBase">${esc(card.baseName)}</div>` +
    `</div>` +
    `<span class="poeCapWrap right">${POE_FILIGREE_CAP}</span>` +
    `</div>` +
    `<div class="poeBody rareShopBody">` +
    sections.join('<div class="poeDiv" aria-hidden="true"></div>') +
    `</div>` +
    `</div>` +
    `</div>`;

  let runesHtml = "";
  if (res.socketable && res.topRunes?.length) {
    runesHtml =
      `<section class="rareRunesSec">` +
      `<div class="engSummaryStrip"><span>TOP SOCKETABLE RUNES &amp; SOUL CORES · ${esc(res.gearSlot)}</span><span class="engMetaMs">${res.evaluatedRunes} checked</span></div>` +
      `<div class="engList">` +
      res.topRunes
        .map((rk, i) => {
          const kindLbl = rk.kind === "soul_core" ? "Soul Core" : "Rune";
          const deltas = [
            Math.abs(rk.dpsPct || 0) >= 0.05
              ? `<span class="engDelta ${tone(rk.dpsPct)}"><b>${fmtPct(rk.dpsPct)} DPS</b></span>`
              : "",
            Math.abs(rk.ehpPct || 0) >= 0.05
              ? `<span class="engDelta ${tone(rk.ehpPct)}"><b>${fmtPct(rk.ehpPct)} EHP</b></span>`
              : "",
            Number.isFinite(rk.minMaxHitDelta) && Math.abs(rk.minMaxHitDelta) >= 1
              ? `<span class="engDelta ${tone(rk.minMaxHitDelta)}"><b>${fmtInt(rk.minMaxHitDelta)} Max Hit</b></span>`
              : "",
          ].filter(Boolean);
          const runeTags =
            typeof AtlasGearTags !== "undefined"
              ? AtlasGearTags.getRuneTags(rk.name)?.tags || AtlasGearTags.tagModLines(rk.stats || [])
              : [];
          const runeChipsHtml = renderGearTagChipsHtml(runeTags, { max: 4 });
          return (
            `<article class="engRow runeRow">` +
            `<div class="engRowTop">` +
            `<div class="engRowTitle">` +
            `<span class="engRank">#${i + 1}</span>` +
            `<b>${esc(rk.name)}</b>` +
            `<span class="engChip">${kindLbl}${rk.tier ? " · " + esc(rk.tier) : ""}</span>` +
            `</div>` +
            `<div class="engDeltaLine">${deltas.join('<span class="giDot" aria-hidden="true">·</span>') || '<span class="giMuted">Utility</span>'}</div>` +
            `</div>` +
            `<div class="runeStatLine">${annotateGearModHtml((rk.stats || []).join(" · "))}</div>` +
            runeChipsHtml +
            `</article>`
          );
        })
        .join("") +
      `</div>` +
      `</section>`;
  } else {
    runesHtml =
      `<p class="mutedSmall rareRuneNote">${esc(res.gearSlot)} has no Rune / Soul Core sockets in PoE 2 (${res.evaluatedAffixes} legal affixes evaluated in ${Math.round(res.computedMs || 0)}ms).</p>`;
  }

  const taggedDiscoveryHtml = gearTagFilter
    ? renderTaggedRareDiscoveryHtml(gearTagFilter, res.gearSlot)
    : "";

  const weights = AtlasEngine.computeBuildStatWeights(B, {
    set: statsUI.set, gemLevel: statsUI.gemLevel, includeConditional: statsUI.includeConditional,
  });
  pane.innerHTML = controlsHtml + renderStatWeights(weights) + taggedDiscoveryHtml + cardHtml + runesHtml;
  pane.querySelector("#copyTradeWeights").onclick = async () => {
    const copied = await copyTextToClipboard(tradeWeightSummary(weights));
    showToast(copied ? "Trade weights copied" : "Clipboard unavailable");
  };
  bindSlotSelect();
}

function renderGearInlineEditorHtml(slotKey, currentText = "") {
  return (
    `<div class="gearInlineEditor">` +
    `<textarea id="gearInlineText" class="gearInlineArea" rows="6" placeholder="Paste Ctrl+C item text from PoE 2 or Trade…">${esc(currentText || "")}</textarea>` +
    `<div class="gearInlineActs">` +
    btn("Apply", "gearInlineSave", slotKey, "ghostAct accent") +
    btn("Cancel", "gearInlineCancel", "", "ghostAct") +
    `</div>` +
    `</div>`
  );
}

function renderCompanionGear(build) {
  if (!build.companionGear && !build.ids?.includes(52006) &&
      !build.skills?.some(g=>Array.isArray(g) && g.includes("Summon Squire"))) return "";
  const receipt=BuildEval.aggregate(build,{usePlaystyle:true}).buildContext.squire;
  if (!receipt) return "";
  const cards=companionSlots.map(slot=>{
    const raw=build.companionGear?.[slot] || "";
    const item=receipt.items.find(i=>i.slot===slot);
    return `<details class="squireSlot"><summary><small>${slot}</small>
      <strong>${item ? esc(item.name) : "+ Paste item"}</strong></summary>
      <textarea aria-label="Squire ${slot}" rows="5" placeholder="Paste item text…">${esc(raw)}</textarea>
      <div>${btn("Apply","companionSave",slot,"ghostAct accent")}
      ${raw ? btn("Clear","companionClear",slot,"ghostAct") : ""}</div></details>`;
  }).join("");
  return `<details class="squireGear" open><summary>Squire / Companion Gear <small>${receipt.items.length} equipped</small></summary>
    <p>${receipt.active ? "In Presence" : "Inactive"} · ${esc(receipt.effects.join(" · ") || "No shared effects")}</p>
    <div class="squireSlots">${cards}</div>
    <p>Non-Talisman melee martial weapons only. Squire attacks are excluded from player DPS.</p></details>`;
}

function renderEquippedLoadoutHtml(build) {
  const gearMap =
    typeof normalizeGearMap === "function"
      ? normalizeGearMap(build?.gear || {})
      : build?.gear || {};
  const coreKeySet = new Set(CORE_LOADOUT_SLOTS.map((s) => s.key));

  const consumables = getCachedGearBaseRot(build,getGearEvalCachePrefix(build))?.agg.buildContext?.consumables;
  const ringAllowed=build.ids?.includes(34785);
  const renderSlotCard = (slotDef, rawText, isExtra = false) => {
    const item=consumables?.items[slotDef.key];
    const blocked=slotDef.key==="Ring III" && !ringAllowed;
    const detail=blocked ? "Inactive · Requires Unfurled Finger" : item ?
      !item.legal ? "Inactive · No available charm slot" :
      [item.active?"Active":"Inactive",item.used+" of "+item.capacity+" charges",+item.duration.toFixed(2)+" s",
        item.amount && +item.amount.toFixed(1)+" recovery",item.rate && +item.rate.toFixed(1)+"/s",
        item.buff||item.immunity].filter(Boolean).join(" · ") : "";
    const filled = Boolean(rawText && String(rawText).trim());
    const isEditing = gearEditingSlot === slotDef.key;
    if (filled) {
      const impact = computeEquippedSlotImpact(build, slotDef.key);
      const impactHtml = renderGearImpactStripHtml(impact, "equipped");
      const parsed = parseItemCard(rawText);
      const runePips = parsed.runes.length
        ? `<span class="poeRunePips" title="Socketed runes">${parsed.runes.map(() => "❖").join("")}</span>`
        : "";
      const itemTagInfo =
        typeof AtlasGearTags !== "undefined"
          ? AtlasGearTags.getItemTags(rawText, { slot: slotDef.key })
          : null;
      const itemTagChipsHtml = renderGearTagChipsHtml(itemTagInfo?.tags || [], { max: 4 });
      return (
        `<div class="poeSlotWrap gearSlotFilled" data-gear-slot="${esc(slotDef.key)}">` +
        `<div class="poeEyebrow">` +
        `<span class="poeSlotTag">${esc(slotDef.label)}${runePips}</span>` +
        `<div class="poeCardActs">` +
        (item?.legal ? btn(item.active?"Deactivate":"Activate","toggleConsumable",slotDef.key,"ghostAct") : "") +
        btn(isEditing ? "Close" : "Edit / Paste", "gearInlineEdit", slotDef.key, "ghostAct") +
        (!isExtra ? btn("Swap unique", "gearPickUnique", slotDef.key, "ghostAct") : "") +
        btn("Clear", "gearClearSlot", slotDef.key, "ghostAct") +
        `</div>` +
        `</div>` +
        (detail ? `<p class="gearSlotStatus">${esc(detail)}</p>` : "") +
        itemTagChipsHtml +
        (isEditing ? renderGearInlineEditorHtml(slotDef.key, rawText) : "") +
        renderItemCardBody(rawText) +
        impactHtml +
        `</div>`
      );
    }

    return (
      `<div class="emptySlotCard${isEditing ? " isEditing" : ""}" data-gear-slot="${esc(slotDef.key)}">` +
      `<div class="emptySlotRow">` +
      `<div class="emptySlotInfo"><span class="poeSlotTag">${esc(slotDef.label)}</span><span class="emptySlotMuted">· Empty</span></div>` +
      `<div class="poeCardActs">` +
      btn(isEditing ? "Close" : "Paste item", "gearInlineEdit", slotDef.key, "ghostAct accent") +
      btn("Pick unique", "gearPickUnique", slotDef.key, "ghostAct") +
      btn("Target rare", "gearTargetRare", slotDef.key, "ghostAct") +
      `</div>` +
      `</div>` +
      (isEditing ? renderGearInlineEditorHtml(slotDef.key, "") : "") +
      `</div>`
    );
  };

  const coreCardsHtml = CORE_LOADOUT_SLOTS.map((slotDef) =>
    renderSlotCard(slotDef, gearMap[slotDef.key] || "", false),
  ).join("");

  // Preserve any extra equipped slots (Weapon Swap II, Flasks/Charms, Jewels) below so zero items ever disappear
  const extraKeys = Object.keys(gearMap).filter(
    (k) => !coreKeySet.has(k) && gearMap[k] && String(gearMap[k]).trim(),
  );
  const swapKeys = extraKeys.filter((k) => /^(Weapon|Offhand) II$/i.test(k));
  const flaskKeys = extraKeys.filter((k) => /^(Flask|Charm)/i.test(k));
  const otherKeys = extraKeys.filter((k) => k!=="Ring III" && !swapKeys.includes(k) && !flaskKeys.includes(k));

  const renderExtraSection = (title, keys) =>
    keys.length
      ? `<div class="gearExtraHead"><small>${esc(title)} (${keys.length})</small></div>` +
        `<div class="gearGrid">${keys
          .map((k) => renderSlotCard({ key: k, label: k, uniqueBucket: "All slots", rareSlot: "Ring I" }, gearMap[k], true))
          .join("")}</div>`
      : "";

  return (
    renderCompanionGear(build) +
    `<div class="gearLoadoutList">${coreCardsHtml}</div>` +
    (ringAllowed || gearMap["Ring III"] ? renderSlotCard({key:"Ring III",label:"Ring III"},gearMap["Ring III"],true) : "") +
    renderExtraSection("WEAPON SWAP II", swapKeys) +
    renderExtraSection("FLASKS & CHARMS", flaskKeys) +
    renderExtraSection("JEWELS & EXTRA", otherKeys)
  );
}

function gear() {
  if (typeof setActiveRenderPanel === "function") setActiveRenderPanel("Gear");
  if (typeof normalizeGearMap === "function") {
    B.gear = normalizeGearMap(B.gear || {});
  }
  const ideas = typeof matchesFor === "function" ? matchesFor(B) : [];
  const tabs = [
    ["Equipped", "Equipped"],
    ["Rare targets", "Rare targets"],
    ["Unique ideas", "Unique ideas"],
    ["Compare", "Compare"],
  ];

  content(
    "Equipment",
    "All 10 PoE 2 equipment slots with inline paste, unique picker, rare target cards, and live DPS / EHP / Max Hit deltas.",
    `<div class="panelBar">` +
      `<div class="barGroup" role="tablist" aria-label="Gear views">` +
      tabs
        .map(([k, lbl]) =>
          btn(lbl, "gearTab", k, "tabBtn" + (gearTab === k ? " on" : "")),
        )
        .join("") +
      `</div>` +
      `<div class="barGroup">` +
      btn("Library ↗", "go", "Library", "ghostAct") +
      `</div></div>` +
      `<div id="gearPane"></div>`,
  );

  const pane = $("#gearPane");
  if (!pane) return;

  if (gearTab === "Rare targets") {
    renderRareTargetsPane(pane);
    return;
  }

  if (gearTab === "Compare" && typeof GearCompare !== "undefined") {
    GearCompare.view(pane);
    return;
  }

  if (gearTab === "Unique ideas") {
    const buildLevel = Number(B.level) || 65;

    const getCandidateIdeas = () => {
      if (!gearTagFilter || typeof AtlasGearTags === "undefined" || !AtlasGearTags.isReady()) {
        return ideas;
      }
      const matchSet = new Set(AtlasGearTags.findGearByTag(gearTagFilter).uniques || []);
      const ideaByIdx = new Map(ideas.map((x) => [x.i, x]));
      const tagged = [];
      for (let i = 0; i < (typeof U !== "undefined" ? U.length : 0); i++) {
        const u = U[i];
        if (!u || !matchSet.has(u[0])) continue;
        const existing = ideaByIdx.get(i);
        if (existing) {
          tagged.push(existing);
        } else {
          tagged.push({
            i,
            name: u[0],
            type: u[1],
            base: u[2],
            mods: u[3] || [],
            match: [],
            points: 0,
          });
        }
      }
      return tagged;
    };

    const drawIdeas = () => {
      const candidateIdeas = getCandidateIdeas();
      const extraBuckets = [...new Set(candidateIdeas.map((x) => uniqueSlotBucket(x.type)))].filter(
        (b) => !UNIQUE_SLOT_BUCKETS.includes(b),
      );
      const slotOpts = [...UNIQUE_SLOT_BUCKETS, ...extraBuckets.sort()];
      if (!slotOpts.includes(gearUniqueSlot)) gearUniqueSlot = "All slots";

      const { filtered, tierCounts } = filterAndSortUniqueIdeas(candidateIdeas, {
        buildLevel,
        tier: gearUniqueTier,
        slot: gearUniqueSlot,
        sort: gearUniqueSort,
        build: B,
      });

      const tierTabsHtml = [
        ["all", "All", "All matched uniques"],
        ["fits", "Fits my level", `Requires Level ≤ ${buildLevel}`],
        ["endgame", "Endgame", "Requires Level 60+"],
        ["mid", "Mid", "Requires Level 36–59"],
        ["leveling", "Leveling", "Requires Level 1–35"],
      ]
        .map(
          ([k, lbl, tip]) =>
            `<button class="catChip${gearUniqueTier === k ? " on" : ""}" data-a="uniqueTier" data-v="${k}" title="${esc(tip)}">${esc(lbl)}<em>${tierCounts[k]}</em></button>`,
        )
        .join("");

      const sortOpts = [
        ["fit", "Relevance"],
        ["dpsGain", "DPS gain"],
        ["ehpGain", "EHP gain"],
        ["level", "Highest level"],
        ["power", "Highest Defence / DPS"],
      ];

      const visibleSlice = filtered.slice(0, gearUniqueLimit);
      const targetBanner = gearUniqueTargetSlot
        ? `<div class="gearTargetBanner"><span>Picking unique for <b>${esc(gearSlotMeta(gearUniqueTargetSlot).label)}</b></span>${btn("Clear target", "clearUniqueTarget", "", "ghostAct")}</div>`
        : "";

      pane.innerHTML =
        targetBanner +
        `<div class="uniqueFilterStrip">` +
        `<div class="totFilterCats uniqueTierTabs" role="tablist" aria-label="Unique level tier">${tierTabsHtml}</div>` +
        `<div class="uniqueSelectRow">` +
        `<label class="uniqueInlineSel"><span>Slot</span><select id="gearUniqueSlot" aria-label="Filter by slot">` +
        slotOpts
          .map(
            (k) =>
              `<option value="${esc(k)}" ${k === gearUniqueSlot ? "selected" : ""}>${esc(k)}</option>`,
          )
          .join("") +
        `</select></label>` +
        `<label class="uniqueInlineSel"><span>Sort</span><select id="gearUniqueSort" aria-label="Sort uniques">` +
        sortOpts
          .map(
            ([k, lbl]) =>
              `<option value="${k}" ${k === gearUniqueSort ? "selected" : ""}>${esc(lbl)}</option>`,
          )
          .join("") +
        `</select></label>` +
        `<span class="barMeta uniqueCountMeta">${filtered.length} match${filtered.length === 1 ? "" : "es"} · Lvl ${buildLevel}</span>` +
        `</div>` +
        renderGearTagFilterBarHtml("uniques", ideas) +
        `</div>` +
        `<div id="gearUniqueList">` +
        (filtered.length
          ? `<div class="gearGrid">` +
            visibleSlice.map((idea) => renderUniqueIdeaCard(idea, idea.swapDelta)).join("") +
            `</div>` +
            (filtered.length > gearUniqueLimit
              ? `<div class="uniqueMoreWrap"><button id="gearUniqueMore" class="ghostAct">Show more (${filtered.length - gearUniqueLimit} remaining)</button></div>`
              : "")
          : `<p class="mutedSmall">${candidateIdeas.length ? "No uniques match this tier and slot filter." : gearTagFilter ? `No uniques found for tag "${esc(gearTagFilter)}".` : "Add skills or passives to discover build-fitting uniques."}</p>`) +
        `</div>`;

      $("#gearUniqueSlot").onchange = (e) => {
        gearUniqueSlot = e.target.value;
        gearUniqueTargetSlot = null;
        gearUniqueLimit = 30;
        drawIdeas();
      };
      $("#gearUniqueSort").onchange = (e) => {
        gearUniqueSort = e.target.value;
        gearUniqueLimit = 30;
        drawIdeas();
      };
      if ($("#gearTagSel")) {
        $("#gearTagSel").onchange = (e) => {
          gearTagFilter = String(e.target.value || "").trim().toLowerCase();
          gearUniqueLimit = 30;
          drawIdeas();
        };
      }
      if ($("#gearUniqueMore")) {
        $("#gearUniqueMore").onclick = () => {
          gearUniqueLimit += 30;
          drawIdeas();
        };
      }
    };

    drawIdeas();
    return;
  }

  pane.innerHTML = renderEquippedLoadoutHtml(B);
  if (gearEditingSlot && $("#gearInlineText")) {
    $("#gearInlineText").focus();
  }
}
function equip(k, item) {
  modal(
    "Equip item",
    select("Slot", "slot", [...new Set([...slots, k])], k) +
      area("item", item) +
      btn("Save item", "saveItem", "", "gold") +
      btn("Clear", "clearItem"),
  );
}
let query = { name: "", base: "", league: "Standard" };
function trade() {
  content(
    "Trade desk",
    "Live listings open on official PoE 2 Trade. Paste listings here to filter, compare by currency and price, or try them in your build.",
    "<div class=card>" +
      input("League", "league", query.league) +
      "<div class=row>" +
      input("Unique name", "unique", query.name) +
      input("Base type", "base", query.base) +
      "</div><div class=actions>" +
      btn("Open official Trade", "tradeOpen", "", "gold") +
      btn("Save search", "saveSearch") +
      btn("Browse items", "go", "Library") +
      "</div></div><div class=actions>" +
      db.searches
        .map(
          (s, i) =>
            btn(
              esc(s.name || s.base) + " · " + esc(s.league),
              "loadSearch",
              i,
            ) + btn("×", "deleteSearch", i),
        )
        .join("") +
      "</div><h2>Listing comparison</h2>" +
      btn("+ Paste listing", "paste") +
      input("Filter by item, currency or mod", "filterListings") +
      "<div class=grid id=listings></div>",
  );
  let filter = () =>
    ($("#listings").innerHTML =
      db.listings
        .map((s, i) => [s, i])
        .filter(([s]) =>
          JSON.stringify(s)
            .toLowerCase()
            .includes($("#filterListings").value.toLowerCase()),
        )
        .sort(
          ([a], [b]) =>
            a.currency.localeCompare(b.currency) || a.price - b.price,
        )
        .map(
          ([s, i]) =>
            "<div class=card><h3>" +
            esc(s.price) +
            " " +
            esc(s.currency) +
            "</h3><p class=pre>" +
            esc(s.text) +
            "</p>" +
            btn("Equip", "equipListing", i) +
            btn("Remove", "removeListing", i) +
            "</div>",
        )
        .join("") || "<p>No matching saved listings.</p>");
  $("#filterListings").oninput = filter;
  filter();
}
function readSearch() {
  query = {
    league: $("#league").value.trim() || "Standard",
    name: $("#unique").value.trim(),
    base: $("#base").value.trim(),
  };
}
function openTrade() {
  readSearch();
  let q = {
    status: { option: "online" },
    stats: [{ type: "and", filters: [] }],
  };
  if (query.name) q.name = query.name;
  if (query.base) q.type = query.base;
  window.open(
    "https://www.pathofexile.com/trade2/search/poe2/" +
      encodeURIComponent(query.league) +
      (q.name || q.type
        ? "?q=" +
          encodeURIComponent(
            JSON.stringify({ query: q, sort: { price: "asc" } }),
          )
        : ""),
    "_blank",
    "noopener",
  );
}
const defaults = {
  name: "Frostfang",
  bases: "Talisman, Quarterstaff",
  currency: "Divine Orb, Exalted Orb, Mirror of Kalandra",
  color: "#7bdfef",
  sound: true,
  mode: "Show everything",
  level: 65,
};
function filterText(f) {
  let clean = (v) =>
    v
      .split(",")
      .map((s) => s.replace(/["\r\n\\]/g, "").trim())
      .filter(Boolean)
      .map((s) => '"' + s + '"')
      .join(" ");
  let rgb = f.color
    .match(/[0-9a-f]{2}/gi)
    .map((s) => parseInt(s, 16))
    .join(" ");
  function show(test, color, sound = false) {
    return (
      "Show\n    " +
      test +
      "\n    SetTextColor " +
      color +
      "\n    SetBorderColor " +
      color +
      "\n    SetBackgroundColor 12 16 24 235\n    SetFontSize 42\n" +
      (sound ? "    PlayAlertSound 6 200\n" : "") +
      "\n"
    );
  }
  let text = "# Exile Atlas | PoE 2\n\n";
  if (clean(f.currency))
    text += show("BaseType " + clean(f.currency), "255 222 131", f.sound);
  text += show("Rarity Unique", "242 152 86");
  if (clean(f.bases)) text += show("BaseType " + clean(f.bases), rgb);
  if (f.mode !== "Show everything")
    text +=
      'Hide\n    Class == "Gloves" "Boots" "Helmets" "Body Armours" "Shields"\n    AreaLevel >= ' +
      f.level +
      "\n    Rarity " +
      (f.mode.includes("magic") ? "<= Magic" : "Normal") +
      "\n\n";
  return text + "Show\n";
}
function filters() {
  let f = db.filter;
  content(
    "Loot filters",
    "Highlight gear and currency first. Optional hiding applies to gloves, boots, helmets, body armours and shields only.",
    "<div class=grid><div class=card>" +
      input("Filter name", "fname", f.name) +
      input("Base type fragments · comma separated", "bases", f.bases) +
      input("Priority currency · comma separated", "currency", f.currency) +
      select(
        "Strictness",
        "mode",
        [
          "Show everything",
          "Hide normal equipment",
          "Hide normal & magic equipment",
        ],
        f.mode,
      ) +
      input("Start hiding at area level", "level", f.level, "number") +
      input("Gear highlight", "color", f.color, "color") +
      "<label><input id=sound type=checkbox " +
      (f.sound ? "checked" : "") +
      "> Currency sound</label><div class=actions>" +
      btn("Download .filter", "download", "", "gold") +
      btn("Copy rules", "copy", "rules") +
      "</div></div><div><div id=loot></div><textarea readonly id=rules></textarea></div></div><p>On Windows save in Documents / My Games / Path of Exile 2. Select the filter under Options › Game › Item Filter and check for in-game validation errors.</p>",
  );
  function redraw() {
    let f = (db.filter = {
      name: $("#fname").value,
      bases: $("#bases").value,
      currency: $("#currency").value,
      mode: $("#mode").value,
      color: $("#color").value,
      level: Math.min(100, Math.max(1, Math.floor(+$("#level").value))),
      sound: $("#sound").checked,
    });
    $("#loot").innerHTML = [
      [f.currency, "#ffde83"],
      ["Unique item", "#f29856"],
      [f.bases, f.color],
    ]
      .filter((a) => a[0].trim())
      .map(
        ([s, c]) =>
          '<span style="color:' + c + '">' + esc(s.split(",")[0]) + "</span>",
      )
      .join("");
    $("#rules").value = filterText(f);
    persist();
  }
  (typeof host === "function" ? host() : $("#page")).oninput = redraw;
  redraw();
}

// =========================================================================
// Paste-Anywhere Instant Loot / Trade Verdict (Ctrl+V on Tree)
// =========================================================================
let lootVerdictState = null;

function isEditableTarget(el) {
  if (!el || typeof el !== "object") return false;
  const tag = String(el.tagName || "").toUpperCase();
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (el.isContentEditable) return true;
  if (typeof el.closest === "function" && el.closest('[contenteditable="true"], [contenteditable=""]')) {
    return true;
  }
  return false;
}

function looksLikePoeItemText(rawText) {
  const txt = String(rawText || "").trim();
  if (!txt || txt.length < 18) return false;
  if (/^\s*(?:<\?xml|<PathOfBuilding|\{)/i.test(txt)) return false;
  const lines = txt.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) return false;
  if (/^Rarity:\s*(Normal|Magic|Rare|Unique)/im.test(txt)) return true;
  if (/^Item Class:\s*.+/im.test(txt)) return true;
  if (lines.length >= 4 && lines.some((l) => /^-{4,}$/.test(l))) return true;
  return false;
}

function slotInfoFromTypeKeyword(rawType) {
  const k = String(rawType || "").trim().toLowerCase();
  if (!k) return null;
  if (/\brings?\b/.test(k)) return { slot: "Ring I", alternates: ["Ring I", "Ring II"] };
  if (/\bamulets?\b/.test(k)) return { slot: "Amulet", alternates: [] };
  if (/\bbelts?\b/.test(k)) return { slot: "Belt", alternates: [] };
  if (/\bhelmets?\b|\bhelm\b/.test(k)) return { slot: "Helmet", alternates: [] };
  if (/\bbody\s*armou?rs?\b/.test(k)) return { slot: "Body armour", alternates: [] };
  if (/\bgloves?\b/.test(k)) return { slot: "Gloves", alternates: [] };
  if (/\bboots?\b/.test(k)) return { slot: "Boots", alternates: [] };
  if (/\bshields?\b|\bbucklers?\b|\bfocus\b|\bfoci\b|\bquivers?\b/.test(k)) {
    return { slot: "Offhand I", alternates: ["Offhand I", "Offhand II"] };
  }
  if (/\bflasks?\b/.test(k)) return { slot: "Flask I", alternates: ["Flask I", "Flask II"] };
  if (/\bjewels?\b/.test(k)) return { slot: "Jewel I", alternates: [] };
  if (
    /\b(weapon|sword|axe|mace|bow|crossbow|wand|staff|staves|quarterstaff|quarterstaves|sceptre|spear|dagger|claw|flail|talisman)\b/.test(
      k,
    )
  ) {
    return { slot: "Weapon I", alternates: ["Weapon I", "Weapon II"] };
  }
  return null;
}

function detectLootSlotCandidates(rawText) {
  const txt = String(rawText || "");
  const clsMatch = txt.match(/^Item Class:\s*(.+)$/im);
  if (clsMatch) {
    const hit = slotInfoFromTypeKeyword(clsMatch[1]);
    if (hit) return hit;
  }

  // Try matching parsed base type or any header line against BASES
  const parsed = typeof parseItemCard === "function" ? parseItemCard(txt) : null;
  const basesObj = typeof BASES !== "undefined" && BASES ? BASES : {};
  const candidates = [];
  if (parsed?.base) candidates.push(parsed.base);
  if (parsed?.name) candidates.push(parsed.name);
  for (const line of txt.split(/\r?\n/).slice(0, 8)) {
    const clean = line.trim();
    if (clean && !clean.includes(":") && !/^-{3,}$/.test(clean)) candidates.push(clean);
  }
  for (const cand of candidates) {
    const info = basesObj[cand];
    if (info?.type) {
      const hit = slotInfoFromTypeKeyword(info.type);
      if (hit) return hit;
    }
    const directHit = slotInfoFromTypeKeyword(cand);
    if (directHit) return directHit;
  }

  if (/^Block chance:/im.test(txt)) {
    return { slot: "Offhand I", alternates: ["Offhand I", "Offhand II"] };
  }
  if (/^(Physical Damage|Elemental Damage|Attacks per Second):/im.test(txt)) {
    return { slot: "Weapon I", alternates: ["Weapon I", "Weapon II"] };
  }
  return { slot: "Weapon I", alternates: ["Weapon I", "Weapon II"] };
}

function evaluatePastedLootVerdict(build, rawText, slotOverride = "") {
  const detected = detectLootSlotCandidates(rawText);
  const slot = slotOverride || detected.slot;
  const alternates = detected.alternates;
  if (!build || typeof AtlasEngine === "undefined" || !AtlasEngine.evaluateItemSwap) {
    return { slot, alternates, rawText, swap: null, diffs: [] };
  }
  const set = typeof statsUI !== "undefined" ? statsUI.set : "I";
  const includeConditional =
    typeof statsUI !== "undefined" ? !!statsUI.includeConditional : false;
  const gemLevel = typeof statsUI !== "undefined" ? statsUI.gemLevel : null;
  const BE = AtlasEngine.getBuildEval ? AtlasEngine.getBuildEval() : typeof BuildEval !== "undefined" ? BuildEval : null;
  const baseRot =
    BE && BE.evaluateRotation
      ? BE.evaluateRotation(build, {
          source: "combined",
          set,
          includeConditional,
          gemLevel,
          usePlaystyle: true,
          useRefGear: false,
        })
      : null;
  const swap = AtlasEngine.evaluateItemSwap(build, slot, rawText, {
    source: "combined",
    set,
    includeConditional,
    gemLevel,
    useRefGear: false,
    _baseRot: baseRot || undefined,
  });

  const diffs = [];
  const baseRes = baseRot?.defences?.effectiveResists || null;
  const rd = swap?.resistDeltas || {};
  const resEntries = [
    ["fire", "Fire Res"],
    ["cold", "Cold Res"],
    ["lightning", "Lightning Res"],
    ["chaos", "Chaos Res"],
  ];
  for (const [k, lbl] of resEntries) {
    const d = Number(rd[k] || 0);
    if (Math.abs(d) >= 1) {
      if (baseRes && Number.isFinite(baseRes[k])) {
        const before = Math.round(baseRes[k]);
        const after = before + d;
        diffs.push({ label: `${lbl} ${before}% → ${after}%`, tone: d > 0 ? "pos" : "neg" });
      } else {
        diffs.push({ label: `${lbl} ${d > 0 ? "+" : ""}${d}%`, tone: d > 0 ? "pos" : "neg" });
      }
    }
  }
  if (swap?.lifeDelta) {
    diffs.push({
      label: `Life ${swap.lifeDelta > 0 ? "+" : "−"}${Math.abs(swap.lifeDelta)}`,
      tone: swap.lifeDelta > 0 ? "pos" : "neg",
    });
  }
  if (swap?.esDelta) {
    diffs.push({
      label: `ES ${swap.esDelta > 0 ? "+" : "−"}${Math.abs(swap.esDelta)}`,
      tone: swap.esDelta > 0 ? "pos" : "neg",
    });
  }
  if (swap?.armourDelta) {
    diffs.push({
      label: `Armour ${swap.armourDelta > 0 ? "+" : "−"}${Math.abs(swap.armourDelta)}`,
      tone: swap.armourDelta > 0 ? "pos" : "neg",
    });
  }
  if (swap?.evasionDelta) {
    diffs.push({
      label: `Evasion ${swap.evasionDelta > 0 ? "+" : "−"}${Math.abs(swap.evasionDelta)}`,
      tone: swap.evasionDelta > 0 ? "pos" : "neg",
    });
  }

  return { slot, alternates, rawText, swap, diffs };
}

function renderLootVerdict() {
  const el = $("#lootVerdict");
  if (!el) return;
  if (!lootVerdictState) {
    el.hidden = true;
    el.innerHTML = "";
    return;
  }
  const { slot, alternates, rawText, swap, diffs } = lootVerdictState;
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
  const tone = (v) => (v === Infinity || v > 0.04 ? "pos" : v === -Infinity || v < -0.04 ? "neg" : "muted");

  const altHtml =
    alternates && alternates.length > 1
      ? `<div class="lvSlotFlip" role="group" aria-label="Target slot">` +
        alternates
          .map((s) =>
            btn(s, "lootVerdictSlot", s, "lvSlotBtn" + (s === slot ? " on" : "")),
          )
          .join("") +
        `</div>`
      : "";

  const mhMin = swap?.maxHitDelta?.min;
  const mhStr =
    swap?.maxHitDelta?.chaos === Infinity
      ? "Chaos Immune"
      : fmtInt(mhMin);
  const mhTone =
    swap?.maxHitDelta?.chaos === Infinity ? "pos" : tone(mhMin);

  const diffsHtml = diffs.length
    ? `<div class="lvDiffChips">${diffs
        .slice(0, 6)
        .map((d) => `<span class="engChip ${d.tone}">${esc(d.label)}</span>`)
        .join("")}</div>`
    : "";

  const unmodHtml =
    swap?.unmodeled?.length
      ? `<div class="lvUnmod">Unmodeled: ${esc(swap.unmodeled.slice(0, 2).map((u) => u.text).join(" · "))}</div>`
      : "";

  el.hidden = false;
  el.innerHTML =
    `<div class="lvHead">` +
    `<div class="lvHeadLeft">` +
    `<span class="lvEyebrow">LOOT VERDICT · ${esc(slot)}</span>` +
    altHtml +
    `</div>` +
    `<button class="mini iconBtn ghostIcon" data-a="closeLootVerdict" title="Close (Esc)" aria-label="Close item verdict">×</button>` +
    `</div>` +
    (swap
      ? `<div class="lvDeltas">` +
        `<div class="lvStat"><small>DPS</small><b class="${tone(swap.dpsPct)}">${fmtPct(swap.dpsPct)}</b><em>${fmtInt(swap.dpsDelta)}</em></div>` +
        `<div class="lvStat"><small>EHP</small><b class="${tone(swap.ehpPct)}">${fmtPct(swap.ehpPct)}</b><em>${fmtInt(swap.ehpDelta)}</em></div>` +
        `<div class="lvStat"><small>MIN MAX HIT</small><b class="${mhTone}">${esc(mhStr)}</b><em>${swap.currentName ? "vs " + esc(swap.currentName) : "vs Empty"}</em></div>` +
        `</div>` +
        diffsHtml +
        unmodHtml
      : "") +
    `<div class="lvCardWrap">${renderItemCardBody(rawText)}</div>` +
    `<div class="lvActs">` +
    btn(`Equip to ${esc(slot)}`, "equipLootVerdict", "", "ghostAct accent") +
    btn("Compare in Gear", "compareLootVerdict", "", "ghostAct") +
    btn("Dismiss", "closeLootVerdict", "", "ghostAct") +
    `</div>`;
}

function openLootVerdict(rawText, slotOverride = "") {
  if (!rawText || typeof B === "undefined" || !B) return false;
  lootVerdictState = evaluatePastedLootVerdict(B, rawText, slotOverride);
  if (page !== "Tree") {
    page = "Tree";
    render();
  }
  renderLootVerdict();
  return true;
}

function closeLootVerdict() {
  if (!lootVerdictState) return;
  lootVerdictState = null;
  renderLootVerdict();
}

// The route and its costs are supplied by the engine. Tooltips continue to
// resolve individual gems and passives against the current allocation.
function netSwapReceiptHtml(row, idx, previewing, fmtPct, tone) {
  const {netGain:net,bestNoSwapBaseline:best,opportunityAdvantage:adv,packageSpec:pkg} = row;
  const link = pkg.swapSupports[0];
  const cuts = row.displaced.nodesRemoved.map(n=>n.name);
  const kind = {support_swap_combo:"Support + passives",tree_pivot:"Tree pivot",
    passive_bundle:"Passive bundle",extended_horizon:"Extended horizon"}[row.kind];
  const gem = link ? `<span class="gemTipLink" data-gem-tip="${esc(link.add)}" data-gem-kind="support">${esc(link.add)}</span>` : "";
  const prefix = link && (link.remove ? "Replace " + link.remove + " → " : "Link ");
  const title = link && row.title.startsWith(prefix + link.add)
    ? esc(prefix) + gem + esc(row.title.slice(prefix.length + link.add.length)) : esc(row.title);
  const resource = value => Number.isFinite(value) ? value : "—";
  const n = row.travelCost;
  const price = `+${n} allocated` + (cuts.length ? ` · −${cuts.length} refunded` : "");
  const label = best.nodeNames.at(-1) || "Keep current tree";
  return `<article class="engRow synRow netSwap${previewing ? " previewing" : ""}" data-syn-idx="${idx}">
    <div class="netMeta"><span>${kind}</span><span>${price}</span></div>
    <div class="engRowTitle"><b>${title}</b></div>
    <div class="netScores">
      <span>Net gain<b class="${tone(net.dpsPct)}">${fmtPct(net.dpsPct)} DPS</b></span>
      <span>Same-budget no-swap<b>${fmtPct(best.dpsPct)} · ${best.pointsCost} ${best.pointsCost === 1 ? "pt" : "pts"}</b></span>
      <span>Opportunity advantage<b class="${tone(adv.dpsPct)}">${fmtPct(adv.dpsPct)} over no-swap</b></span>
    </div>
    <div class="netCompare">${adv.dpsPct<0 ? "Prefer" : "Compared with"} <b>${esc(label)}</b> · Net EHP ${fmtPct(net.ehpPct)}</div>
    <details class="netRoute"${previewing ? " open" : ""}><summary>Path and costs</summary>
      ${cuts.length ? `<div>Refund · ${esc(cuts.join(" · "))}</div>` : ""}
      <div>Allocate · ${esc(row.summary)}</div>
      ${best.nodeIds.length ? `<div>No-swap · ${esc(best.nodeNames.join(" → "))}</div>` : ""}
      <div>${resource(row.candidate.freeSpirit)} free Spirit · ${resource(row.candidate.netMana)} net Mana/s</div>
    </details>
    ${row.warnings.length ? `<div class="optUnmodeledWarn">${esc(row.warnings.join(" "))}</div>` : ""}
    <div class="engActs">${btn(previewing ? "Hide preview" : "Preview","previewSynergy",idx,"ghostAct"+(previewing?" on":""))}
      ${btn("Apply package","applySynergy",idx,"ghostAct accent")}${btn("Locate","node",pkg.addNodes.at(-1),"ghostAct")}</div>
  </article>`;
}
