// Tree-only comparison. Each endpoint has one shortest path per connected base.
const baseConfig = {
  cold: 65,
  light: 10,
  full: 45,
  combo: 3,
  boss: true,
  companion: false,
  herald: true,
  hit: true,
  shield: false,
  mana: true,
  weight: 35,
  damage: 100,
  speed: 20,
  life: 2500,
  lifePct: 0,
  protect: true,
};
function profile(b) {
  let names = b.skills.flat();
  return {
    ...baseConfig,
    herald: names.includes("Herald of Ice"),
    combo: names.some((s) => /Culmination|Combo Finisher/.test(s)) ? 3 : 0,
    ...b.optimizer,
  };
}
const nodeData = (id, cls) => N[id].v[cls] || N[id].d;
function graph(b) {
  let roots = L.filter(
    (n) => n.k === "start" && (n.c.includes(b.cls) || (n.a && n.a === b.asc)),
  ).map((n) => n.id);
  const valid = (i) => canTraverse(N[i], b, N);
  const reachable = (ids) => treeReachable(b, N, roots, ids);
  const legal = (ids) => reachable(ids).size === ids.size && setsConnected(b, N, roots, ids);
  function routes(used, limit, ascend = false) {
    let q = [...roots, ...used].filter((i) => !!N[i].a === ascend),
      paths = new Map(q.map((i) => [i, []]));
    for (const i of q) {
      const path = paths.get(i);
      if ((ascend ? paidAscendancy(path, N) : path.length) >= limit) continue;
      for (const j of N[i].e)
        if (!paths.has(j) && valid(j) && !!N[j].a === ascend) {
          const parent = N[j].choiceParent;
          if (parent && [...used, ...path].some((id) => N[id].choiceParent === parent)) continue;
          paths.set(j, path.concat(j));
          if (N[j].k !== "key") q.push(j);
        }
    }
    return [...paths.values()].filter((p) => p.length);
  }
  return { reachable, routes, legal };
}
function model(b, c) {
  const rows = new Map();
  function read(i) {
    if (rows.has(i)) return rows.get(i);
    const [name, mods] = nodeData(i, b.cls);
    let r = {
      all: 0,
      cold: 0,
      light: 0,
      phys: 0,
      ele: 0,
      speed: 0,
      life: 0,
      lifePct: 0,
      eva: 0,
      recoup: 0,
      combo: 0,
      pet: 0,
      ally: 0,
      extraCold: 0,
      extraLight: 0,
      skip: [],
    };
    if (name === "Inspiring Ally") r.ally = 1;
    for (const raw of mods) {
      let s = raw.toLowerCase(),
        rate = 1;
      const conditions = [
        [" while on full life", c.full / 100],
        [" while on low life", 0],
        [" while affected by herald of ice", +c.herald],
        [" while affected by a herald", +c.herald],
        [" against rare and unique enemies", +c.boss],
        [" while you have energy shield", +c.shield],
        [" if you've been hit recently", +c.hit],
        [" if you have hit an enemy recently", 1],
        [" while not on low mana", +c.mana],
        [" while your companion is in your presence", +c.companion],
      ];
      for (const [suffix, m] of conditions)
        if (s.endsWith(suffix)) {
          rate *= m;
          s = s.slice(0, -suffix.length);
        }
      if (s.includes("companion damage also apply to you")) continue;
      if (/^\d+% of damage taken recouped as life$/.test(s)) {
        r.recoup += parseFloat(s);
        continue;
      }
      if (/^companions deal \d+% increased damage$/.test(s)) {
        r.pet += Number(s.split(" ")[2].slice(0, -1));
        continue;
      }
      if (/^\+\d+ to maximum life$/.test(s)) {
        r.life += parseFloat(s);
        continue;
      }
      let extra = s.match(
        /^gain (\d+)% of damage as extra (cold|lightning) damage$/,
      );
      if (extra) {
        r[extra[2] === "cold" ? "extraCold" : "extraLight"] += +extra[1];
        continue;
      }
      if (s.includes("8% increased damage per combo consumed")) {
        r.combo += Math.min(40, c.combo * 8);
        continue;
      }
      let m = s.match(/^(\d+)% (increased|reduced) (.+)$/);
      let key =
        m &&
        {
          "attack damage": "all",
          damage: "all",
          "damage with hits": "all",
          "cold damage": "cold",
          "attack cold damage": "cold",
          "cold damage with attacks": "cold",
          "lightning damage": "light",
          "physical damage": "phys",
          "attack physical damage": "phys",
          "elemental damage": "ele",
          "elemental damage with attacks": "ele",
          "attack speed": "speed",
          "skill speed": "speed",
          "maximum life": "lifePct",
          "evasion rating": "eva",
          "armour, evasion and energy shield": "eva",
        }[m[3]];
      if (key && Number.isFinite(rate))
        r[key] += +m[1] * rate * (m[2] === "reduced" ? -1 : 1);
      else r.skip.push(raw);
    }
    rows.set(i, r);
    return r;
  }
  const keys = Object.keys(read(b.ids[0] || L[0].id)).filter(
    (k) => k !== "skip",
  );
  function score(ids, initial) {
    let sum = initial
      ? { ...initial }
      : Object.fromEntries(keys.map((k) => [k, 0]));
    for (const id of ids) {
      let a = read(id);
      for (const k of keys) sum[k] += a[k];
    }
    let cold = c.cold / 100,
      light = c.light / 100,
      phys = 1 - cold - light;
    let base = 100 + c.damage + sum.all + sum.combo + (sum.ally ? sum.pet : 0);
    let hit =
      phys * (base + sum.phys) +
      (cold + sum.extraCold / 100) * (base + sum.cold + sum.ele) +
      (light + sum.extraLight / 100) * (base + sum.light + sum.ele);
    let power = hit * (1 + (sum.speed + c.speed) / 100);
    let hp = (c.life + sum.life) * (1 + (c.lifePct + sum.lifePct) / 100);
    let guard = (hp / c.life) * 100 + sum.eva * 0.2 + sum.recoup * 0.5;
    return { ...sum, power, hp, guard };
  }
  function delta(a, b) {
    const offense = 100 * (b.power / a.power - 1),
      defense = 100 * (b.guard / a.guard - 1);
    return {
      offense,
      defense,
      life: b.hp - a.hp,
      evasion: b.eva - a.eva,
      recoup: b.recoup - a.recoup,
      rank: (offense * (100 - c.weight) + defense * c.weight) / 100,
    };
  }
  return { score, delta, read };
}
function partitionAllocations(b) {
  const { reachable } = graph(b);
  const all = (b.ids || []).filter((id) => N[id]);
  const bonus = [];
  const graphIds = [];
  for (const id of all) {
    if (!N[id].e || N[id].e.size === 0) bonus.push(id);
    else graphIds.push(id);
  }
  const connectedSet = reachable(new Set(graphIds));
  const connected = graphIds.filter((id) => connectedSet.has(id));
  const detached = graphIds.filter((id) => !connectedSet.has(id));
  return { bonus, connected, detached, preserved: bonus.concat(detached) };
}
function applyOptimizerSwap(b, swap) {
  if (!b || !swap || !Array.isArray(swap.cut) || !Array.isArray(swap.add)) {
    return { ok: false, error: "Invalid swap data." };
  }
  const { bonus, detached, preserved } = partitionAllocations(b);
  const bonusSet = new Set(bonus);
  const preservedSet = new Set(preserved);
  const currentSet = new Set(b.ids);
  if (swap.cut.some((id) => !currentSet.has(id) || bonusSet.has(id))) {
    return {
      ok: false,
      error: "Swap no longer matches the current tree. Re-checking swaps.",
    };
  }
  const cutSet = new Set(swap.cut);
  const kept = b.ids.filter((id) => !cutSet.has(id));
  const keptSet = new Set(kept);
  const toAdd = swap.add.filter((id) => N[id] && !keptSet.has(id));
  const nextIds = kept.concat(toAdd);
  const { legal } = graph(b);
  const nextConnected = nextIds.filter((id) => !preservedSet.has(id));
  if (!legal(new Set(nextConnected))) {
    return {
      ok: false,
      error: "Swap would leave disconnected passives. Aborted safely.",
    };
  }
  const notableName = (ids) => {
    const big = ids.find((id) => N[id]?.k === "big" || N[id]?.k === "key");
    const target = big ?? ids.at(-1);
    return target != null ? nodeData(target, b.cls)[0] : "Passive";
  };
  return {
    ok: true,
    nextIds,
    cutCount: swap.cut.length,
    addCount: toAdd.length,
    preservedCount: bonus.length + detached.length,
    removedLabel: notableName(swap.cut),
    addedLabel: notableName(toAdd.length ? toAdd : swap.add),
  };
}
function hasUnifiedEngine() {
  return (
    typeof BuildEval !== "undefined" &&
    typeof BuildEval.getFastBaseline === "function" &&
    typeof BuildEval.evaluateTreeSwapFast === "function"
  );
}

function unmodeledForNodes(ids, cls, playstyle, build) {
  if (!hasUnifiedEngine()) return [];
  const out = [];
  for (const id of ids || []) {
    const rec = BuildEval.getFastNodeDelta(id, cls, playstyle, build, false);
    if (rec && rec.unmodeled && rec.unmodeled.length) {
      out.push(...rec.unmodeled);
    }
  }
  return out;
}

function optimizeBuildUnified(b, c) {
  const { routes, reachable, legal } = graph(b);
  const { bonus, connected, detached, preserved } = partitionAllocations(b);
  const preservedSet = new Set(preserved);
  const weight = Math.max(0, Math.min(100, Number(c?.weight ?? 35)));
  const protect = c?.protect !== false;
  const playstyle = BuildEval.getPlaystyle(b);
  const rawBaseline = BuildEval.getFastBaseline(b, {
    source: "combined",
    playstyle,
    usePlaystyle: true,
  });
  const ctxOptAdjust =
    b?.includeContextInOptimizer === true &&
    typeof AtlasEngine !== "undefined" &&
    AtlasEngine.buildContextOptimizerAdjust
      ? AtlasEngine.buildContextOptimizerAdjust(b, rawBaseline)
      : null;
  const baseline = ctxOptAdjust
    ? { ...rawBaseline, _contextSkillAdjust: ctxOptAdjust }
    : rawBaseline;
  const baseDps = ctxOptAdjust ? ctxOptAdjust.baseCombinedDps : baseline.rotation.dpsRaw;
  const baseEhp = baseline.defences.ehp;
  const rankOf = (dpsPct, ehpPct) =>
    +((dpsPct * (100 - weight) + ehpPct * weight) / 100).toFixed(3);

  const readNode = (id) => {
    const rec = BuildEval.getFastNodeDelta(id, b.cls, playstyle, b, false);
    return {
      skip: (rec?.unmodeled || []).map((u) => u.text),
      unmodeled: rec?.unmodeled || [],
    };
  };

  const makeDelta = (ev, cutIds = []) => {
    const rank = rankOf(ev.dpsDeltaPct, ev.ehpDeltaPct);
    return {
      engine: "pob",
      offense: ev.dpsDeltaPct,
      defense: ev.ehpDeltaPct,
      dpsDelta: ev.dpsDelta,
      dpsDeltaPct: ev.dpsDeltaPct,
      ehpDelta: ev.ehpDelta,
      ehpDeltaPct: ev.ehpDeltaPct,
      life: ev.lifeDelta,
      es: ev.esDelta,
      armour: ev.armourDelta,
      evasion: ev.evasionDelta,
      recoup: 0,
      rank,
      unmodeledRemoved: unmodeledForNodes(cutIds, b.cls, playstyle, b),
    };
  };

  const used = new Set(connected);
  const cuts = [];
  for (const i of connected) {
    if (N[i].a) continue;
    const keep = new Set(used);
    keep.delete(i);
    const left = reachable(keep);
    const cut = connected.filter((j) => !left.has(j));
    if (
      cut.length > 5 ||
      cut.some((j) => N[j].k === "socket" || N[j].k === "key" || N[j].a)
    )
      continue;
    if (
      protect &&
      cut.some(
        (j) =>
          N[j].name === "Attribute" ||
          (N[j].k === "big" && readNode(j).skip.length > 0),
      )
    )
      continue;
    const ev = BuildEval.evaluateTreeSwapFast(baseline, cut, []);
    const loss = makeDelta(ev, cut);
    cuts.push({ cut, loss, left, unit: loss.rank / cut.length });
  }
  cuts.sort((a, b) => b.unit - a.unit || b.cut.length - a.cut.length);

  // Pre-score candidate additions from the current connected tree (grouped by path length 1..5)
  const addBuckets = new Map([[1, []], [2, []], [3, []], [4, []], [5, []]]);
  const allRoutes = routes(used, 5, false);
  for (const add of allRoutes) {
    if (
      add.length < 1 ||
      add.length > 5 ||
      add.some((j) => preservedSet.has(j) || N[j].k === "key" || N[j].k === "socket")
    )
      continue;
    const ev = BuildEval.evaluateTreeSwapFast(baseline, [], add);
    const rScore = rankOf(ev.dpsDeltaPct, ev.ehpDeltaPct);
    if (rScore > -0.5) {
      addBuckets.get(add.length).push({ add, preRank: rScore, end: add.at(-1) });
    }
  }
  for (const [len, list] of addBuckets.entries()) {
    list.sort((a, b) => b.preRank - a.preRank);
    // Deduplicate by endpoint and cap to top 24 per length so combined swaps run in <120ms
    const dedup = [];
    const seenEnd = new Set();
    for (const item of list) {
      if (seenEnd.has(item.end)) continue;
      seenEnd.add(item.end);
      dedup.push(item);
      if (dedup.length >= 24) break;
    }
    addBuckets.set(len, dedup);
  }

  // Evaluate exact combined (cut, add) swaps via the unified engine
  const swaps = [];
  const topCuts = cuts.slice(0, 22);
  for (const { cut, left } of topCuts) {
    const cutSet = new Set(cut);
    const leftRoots = new Set([...left, ...L.filter((n) => n.c.includes(b.cls)).map((n) => n.id)]);
    const candidates = addBuckets.get(cut.length) || [];
    const best = [];
    for (const { add } of candidates) {
      if (add.some((j) => cutSet.has(j))) continue;
      // Ensure add[0] connects to `left` (not only to a node that was cut!)
      let connectsToLeft = false;
      for (const nb of N[add[0]].e) {
        if (leftRoots.has(nb)) {
          connectsToLeft = true;
          break;
        }
      }
      if (!connectsToLeft || !legal(new Set([...left, ...add]))) continue;
      const ev = BuildEval.evaluateTreeSwapFast(baseline, cut, add);
      const gain = makeDelta(ev, cut);
      if (gain.rank > 0.005) {
        const ids = [...left, ...add, ...preserved];
        best.push({ add, cut, ids, gain });
      }
    }
    swaps.push(...best.sort((a, b) => b.gain.rank - a.gain.rank).slice(0, 3));
  }
  swaps.sort((a, b) => b.gain.rank - a.gain.rank);

  // Five lowest-cost removable points using real unified engine
  const five = [];
  const remaining = new Set(used);
  const removedSoFar = [];
  while (five.length < 5) {
    const options = [];
    for (const i of remaining) {
      if (
        N[i].a ||
        N[i].k === "key" ||
        N[i].k === "socket" ||
        (protect &&
          (N[i].name === "Attribute" ||
            (N[i].k === "big" && readNode(i).skip.length > 0)))
      )
        continue;
      const test = new Set(remaining);
      test.delete(i);
      if (!legal(test)) continue;
      const cutList = removedSoFar.concat(i);
      const ev = BuildEval.evaluateTreeSwapFast(baseline, cutList, []);
      options.push({ i, change: makeDelta(ev, cutList) });
    }
    options.sort((x, y) => y.change.rank - x.change.rank);
    if (!options.length) break;
    remaining.delete(options[0].i);
    removedSoFar.push(options[0].i);
    five.push(options[0].i);
  }
  const fiveEv = BuildEval.evaluateTreeSwapFast(baseline, five, []);
  const fiveDelta = makeDelta(fiveEv, five);

  return {
    engine: "pob",
    playstyle,
    label: baseline.rotation.label,
    cuts,
    swaps,
    base: {
      dpsRaw: baseDps,
      dps: baseline.rotation.dps,
      ehp: baseEhp,
      defences: baseline.defences,
      power: baseDps,
      hp: baseline.defences.totalLife,
      guard: baseEhp,
    },
    read: readNode,
    five,
    fiveDelta,
    bonus,
    detached,
  };
}

function optimizeBuild(b, c) {
  if (hasUnifiedEngine()) {
    return optimizeBuildUnified(b, c);
  }
  const { score, delta, read } = model(b, c),
    { routes, reachable, legal } = graph(b),
    { bonus, connected, detached, preserved } = partitionAllocations(b),
    preservedScore = preserved.length ? score(preserved) : null,
    base = score(connected, preservedScore),
    used = new Set(connected),
    cuts = [];
  for (const i of connected) {
    if (N[i].a) continue;
    let keep = new Set(used);
    keep.delete(i);
    let left = reachable(keep),
      cut = connected.filter((j) => !left.has(j));
    if (
      cut.length > 5 ||
      cut.some((j) => N[j].k === "socket" || N[j].k === "key" || N[j].a)
    )
      continue;
    if (
      c.protect &&
      cut.some(
        (j) =>
          N[j].name === "Attribute" ||
          (read(j).skip.length && N[j].k === "big"),
      )
    )
      continue;
    let loss = delta(base, score(left, preservedScore));
    cuts.push({ cut, loss, left, unit: loss.rank / cut.length });
  }
  cuts.sort((a, b) => b.unit - a.unit || b.cut.length - a.cut.length);
  let swaps = [];
  for (const { cut, left } of cuts) {
    let best = [],
      partial = score(left, preservedScore);
    for (let add of routes(left, cut.length)) {
      if (
        add.length !== cut.length ||
        add.some(
          (j) =>
            cut.includes(j) ||
            preserved.includes(j) ||
            N[j].k === "key" ||
            N[j].k === "socket",
        )
      )
        continue;
      if (!legal(new Set([...left, ...add]))) continue;
      let ids = [...left, ...add, ...preserved],
        gain = delta(base, score(add, partial));
      if (gain.rank > 0.001) best.push({ add, cut, ids, gain });
    }
    swaps.push(...best.sort((a, b) => b.gain.rank - a.gain.rank).slice(0, 3));
  }
  swaps.sort((a, b) => b.gain.rank - a.gain.rank);
  let five = [],
    remaining = new Set(used);
  while (five.length < 5) {
    let options = [];
    for (let i of remaining) {
      if (
        N[i].a ||
        N[i].k === "key" ||
        N[i].k === "socket" ||
        (c.protect &&
          (N[i].name === "Attribute" ||
            (N[i].k === "big" && read(i).skip.length)))
      )
        continue;
      let test = new Set(remaining);
      test.delete(i);
      if (!legal(test)) continue;
      options.push({ i, change: delta(base, score(test, preservedScore)) });
    }
    options.sort((x, y) => y.change.rank - x.change.rank);
    if (!options.length) break;
    remaining.delete(options[0].i);
    five.push(options[0].i);
  }
  return {
    cuts,
    swaps,
    base,
    read,
    five,
    fiveDelta: delta(base, score(remaining, preservedScore)),
    bonus,
    detached,
  };
}
function druidPlan(b, c, asc, cls = "Druid") {
  let d = {
    ...structuredClone(b),
    name: b.name + " · " + asc,
    cls,
    asc,
    ids: [],
    // The old class start may be unreachable. Restore only connected branches
    // once the new shared path is known, before comparing or saving the draft.
    set1: [],
    set2: [],
    optimizer: { ...c },
  };
  delete d.source;
  delete d.importedAt;
  const { bonus, connected, detached, preserved } = partitionAllocations(b);
  const preservedSet = new Set(preserved);
  const { routes, reachable } = graph(d);
  const pointBudget = (ascend) => ascend
    ? Math.min(8, paidAscendancy(connected, N))
    : connected.filter((i) => !N[i].a).length;
  const cost = (p, ascend) => ascend ? paidAscendancy(p, N) : p.length;
  function finish() {
    d.ids = [...set, ...preserved.filter((i) => !N[i].a || N[i].a === asc)];
    for (const key of ["set1", "set2"]) {
      const ids = (b[key] || []).filter((id) => !set.has(id) && isWeaponSetEligibleNode(N[id])).slice(0, weaponSetLimit(d));
      const linked = reachable(new Set([...set, ...ids]));
      d[key] = ids.filter((id) => linked.has(id));
    }
    normalizeTreeChoices(d, N);
    return d;
  }
  let set = new Set();
  let targets = new Set(connected.filter((i) => !N[i].a && N[i].k === "big"));

  if (hasUnifiedEngine()) {
    const weight = Math.max(0, Math.min(100, Number(c?.weight ?? 35)));
    const playstyle = BuildEval.getPlaystyle(d);
    const rankOf = (dpsPct, ehpPct) =>
      (dpsPct * (100 - weight) + ehpPct * weight) / 100;
    for (const a of [false, true]) {
      let left = pointBudget(a);
      while (left > 0) {
        const curBuild = { ...d, ids: [...set, ...preserved] };
        const curBase = BuildEval.getFastBaseline(curBuild, {
          source: "combined",
          playstyle,
          usePlaystyle: true,
        });
        let best = -Infinity;
        let pick = null;
        const limit = Math.min(a ? 4 : 6, left);
        for (const p of routes(set, limit, a)) {
          const end = p.at(-1);
          if (
            p.some((i) => N[i].k === "key" || preservedSet.has(i)) ||
            N[end].k === "socket"
          )
            continue;
          const ev = BuildEval.evaluateTreeSwapFast(curBase, [], p);
          const gain = rankOf(ev.dpsDeltaPct, ev.ehpDeltaPct);
          const bonusScore = p.reduce(
            (v, i) =>
              v + (targets.has(i) ? 2.5 : 0) + (a && N[i].k === "big" ? 2 : 0),
            0,
          );
          const rank = (gain + bonusScore) / Math.max(1, cost(p, a));
          if (rank > best) {
            best = rank;
            pick = p;
          }
        }
        if (!pick) break;
        for (const i of pick) set.add(i);
        left -= cost(pick, a);
      }
    }
    return finish();
  }

  let { score, delta } = model(d, c),
    preservedScore = preserved.length ? score(preserved) : null;
  for (const a of [false, true]) {
    let left = pointBudget(a);
    while (left > 0) {
      let base = score(set, preservedScore),
        best = -Infinity,
        pick;
      for (let p of routes(set, Math.min(a ? 4 : 7, left), a)) {
        let end = p.at(-1);
        if (
          p.some((i) => N[i].k === "key" || preservedSet.has(i)) ||
          N[end].k === "socket"
        )
          continue;
        let gain = delta(base, score(p, base)).rank;
        let bonusScore = p.reduce(
          (v, i) =>
            v + (targets.has(i) ? 3 : 0) + (a && N[i].k === "big" ? 2 : 0),
          0,
        );
        let rank = (gain + bonusScore) / Math.max(1, cost(p, a));
        if (rank > best) {
          best = rank;
          pick = p;
        }
      }
      if (!pick) break;
      for (let i of pick) set.add(i);
      left -= cost(pick, a);
    }
  }
  return finish();
}
function matchesFor(b) {
  let text = [...b.skills.flat(), ...b.ids.flatMap((i) => nodeData(i, b.cls))]
    .join(" ")
    .toLowerCase();
  let terms = [
    "werewolf",
    "shapeshift",
    "shred",
    "impale",
    "freeze",
    "cold damage",
    "rage",
    "combo",
    "power charge",
    "recoup",
    "deflection",
    "energy shield recharge",
    "companion",
    "armour break",
    "blind",
    "herald of ice",
    "chill",
    "ignite",
    "poison",
    "bleeding",
    "minions",
    "lightning damage",
    "critical hit",
    "shock",
    "fire damage",
    "stun",
    "evasion",
    "projectile",
    "warcry",
    "spirit",
    "mana",
    "chaos damage",
    "attack speed",
  ].filter((k) => text.includes(k));
  return U.map(([name, type, base, mods], i) => {
    let match = terms.filter((k) =>
      mods.some((m) => m.toLowerCase().includes(k)),
    );
    let points = match.reduce(
      (v, k) =>
        v +
        (/werewolf|combo|shapeshift|impale|recoup|herald of ice/.test(k)
          ? 5
          : /mana|spirit|evasion|attack speed/.test(k)
            ? 1
            : 2),
      0,
    );
    return { name, type, base, mods, i, match, points };
  })
    .filter((x) => x.points)
    .sort((a, b) => b.points - a.points);
}
