// Measured scenarios. No inferred crit rolls, hidden trigger ownership or mana costs.
const Bench = (() => {
  const fields = [
    ["seconds", "Test length (s)"],
    ["crit", "First-roll crit chance (%)"],
    ["bonus", "Crit bonus above a normal hit (%)"],
    ["hits", "Main hits landed"],
    ["mean", "Mean damage per hit incl. crits"],
    ["triggers", "Triggered casts observed"],
    ["spell", "Mean total damage per trigger"],
    ["cost", "Mana per trigger"],
    ["base", "Other mana spent per second"],
    ["regen", "Mana recovered per second"],
    ["mana", "Usable mana at start"],
    ["uptime", "Buff active (s)"],
    ["charges", "Charges gained"],
    ["spent", "Charges spent"],
    ["rage", "Rage spent on one Blessing"],
    ["duration", "Increased duration (%)"],
  ];
  const fmt = (n) => Number(n.toFixed(2));
  function compute(x) {
    const ok = (k) => Number.isFinite(x[k]) && x[k] >= 0;
    const r = {};
    if (ok("crit") && ok("bonus") && x.crit <= 100) {
      const p = x.crit / 100, bonus = x.bonus / 100;
      const normal = 1 + p * bonus;
      // Each missed first roll halves the remaining bonus on every retry.
      const forced = 1 + bonus * (2*p / (1+p));
      r["Normal mean hit ×"] = fmt(normal);
      if (p > 0) {
        r["Forced Outcome mean hit ×"] = fmt(forced);
        r["Forced Outcome uplift (%)"] = fmt((forced/normal-1)*100);
      }
    }
    if (!ok("seconds") || !x.seconds) return r;
    const t = x.seconds;
    if (ok("hits")) r["Hits / s"] = fmt(x.hits / t);
    if (ok("triggers")) r["Triggers / s"] = fmt(x.triggers / t);
    if (ok("hits") && ok("mean")) r["Main DPS"] = fmt((x.hits * x.mean) / t);
    if (ok("triggers") && ok("spell"))
      r["Trigger DPS"] = fmt((x.triggers * x.spell) / t);
    if ("Main DPS" in r && "Trigger DPS" in r)
      r["Combined DPS"] = fmt((x.hits * x.mean + x.triggers * x.spell) / t);
    if (ok("triggers") && ok("cost")) {
      const burn = (x.triggers * x.cost) / t;
      r["Trigger mana / s"] = fmt(burn);
      if (ok("base") && ok("regen")) {
        const net = x.regen - x.base - burn;
        r["Net mana / s"] = fmt(net);
        if (net < 0 && ok("mana")) r["Seconds to empty"] = fmt(x.mana / -net);
      }
    }
    if (ok("uptime"))
      r["Buff uptime"] =
        x.uptime > t ? "Check duration" : fmt((x.uptime / t) * 100) + "%";
    if (ok("charges") && ok("spent"))
      r["Net charges / s"] = fmt((x.charges - x.spent) / t);
    if (ok("rage") && ok("duration"))
      r["Blessing (s)"] = fmt((5 + x.rage * 0.2) * (1 + x.duration / 100));
    return r;
  }
  function compare(b) {
    const a = compute(b.bench?.A || {}),
      z = compute(b.bench?.B || {});
    return Object.keys(a)
      .filter((k) => Number.isFinite(a[k]) && Number.isFinite(z[k]))
      .map((k) => {
        const d = fmt(z[k] - a[k]);
        return (
          k +
          " " +
          (d > 0 ? "+" : "") +
          d +
          (a[k] > 0 && k !== "Net mana / s"
            ? " (" + (d > 0 ? "+" : "") + fmt((d * 100) / a[k]) + "%)"
            : "")
        );
      });
  }
  function pathOptions(b, mode, limit) {
    const g = graph(b),
      used = g.reachable(new Set(b.ids)),
      pass = (i) => nodeData(i, b.cls);
    const keys = {
      "Fire spell": ["Fire", "Spell", "Elemental"],
      "Physical melee": ["Physical", "Melee", "Attack"],
      "Cold attack": ["Attack", "Cold", "Elemental"],
      "Shared damage": [],
    };
    const valid = new Set([
      "increased Damage",
      ...keys[mode].map((k) => "increased " + k + " Damage"),
    ]);
    const score = (p) =>
      Object.entries(AtlasAnalysis.totals(p.flatMap((i) => pass(i)[1]))).reduce(
        (s, [k, v]) => s + (valid.has(k) ? v : 0),
        0,
      );
    const locked =
      b.asc === "Oracle" && b.ids.includes(5571)
        ? new Set()
        : new Set([12683, 4873, 12610, 49153, 61471, 61977, 15580]);
    return g
      .routes(used, limit)
      .filter(
        (p) =>
          N[p.at(-1)].k === "big" &&
          !p.some(
            (i) =>
              locked.has(i) ||
              b.ids.includes(i) ||
              N[i].a ||
              pass(i)[1].some((l) => /Unseen Path|Timeless Jewel/.test(l)),
          ),
      )
      .map((p) => ({ p, bonus: score(p), per: score(p) / p.length }))
      .filter((x) => x.bonus > 0)
      .sort((a, b) => b.per - a.per || a.p.length - b.p.length)
      .slice(0, 6);
  }
  function describe(b) {
    return ["A", "B"]
      .flatMap((k) => {
        const x = b.bench?.[k];
        return x && Object.keys(x).length
          ? [
              "Manual scenario " +
                k +
                " • " +
                JSON.stringify(x) +
                " • Derived " +
                JSON.stringify(compute(x)),
            ]
          : [];
      })
      .join("\n");
  }
  return { compute, compare, fields, pathOptions, describe };
})();
