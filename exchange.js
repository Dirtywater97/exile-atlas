let classIDs;
async function codec(bytes, pack) {
  const stream = new Blob([bytes])
    .stream()
    .pipeThrough(
      pack
        ? new CompressionStream("deflate")
        : new DecompressionStream("deflate"),
    );
  const reader = stream.getReader(),
    out = [];
  let len = 0;
  while (true) {
    let { done, value } = await reader.read();
    if (done) break;
    len += value.length;
    if (len > 5000000) {
      await reader.cancel();
      throw Error("Build is too large");
    }
    out.push(value);
  }
  return new Uint8Array(await new Blob(out).arrayBuffer());
}
async function pobCode() {
  const [c, a] = B.asc
    ? classIDs[B.asc]
    : [classIDs[T.classes[B.cls][0]][0], ""];
  const variants = Object.entries(B.variants || {})
    .filter(([id, effect]) => B.ids.includes(+id) && N[id]?.effects?.includes(effect))
    .map(([id, effect]) => `<VariantOverride nodeId="${Number(id)}" effectId="${effect}"/>`).join("");
  const wsXml =
    (B.set1?.length || B.set2?.length)
      ? "<WeaponSets>" +
        (B.set1?.length ? '<WeaponSet id="1" nodes="' + B.set1.join(",") + '"/>' : "") +
        (B.set2?.length ? '<WeaponSet id="2" nodes="' + B.set2.join(",") + '"/>' : "") +
        "</WeaponSets>"
      : "";
  const xml =
    '<PathOfBuilding2><Build level="' +
    (Number(B.level) || 100) +
    '" className="' +
    esc(B.cls) +
    '" ascendClassName="' +
    esc(B.asc) +
    '" targetVersion="0_1" mainSocketGroup="1"/><Tree activeSpec="1"><Spec title="Atlas tree" treeVersion="1_0" classInternalId="' +
    c +
    '" ascendancyInternalId="' +
    a +
    '" nodes="' +
    B.ids.join(",") +
    '" masteryEffects=""><Sockets/>' +
    (variants ? `<Overrides>${variants}</Overrides>` : "<Overrides/>") +
    wsXml +
    "</Spec></Tree></PathOfBuilding2>";
  const bytes = await codec(new TextEncoder().encode(xml), true);
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_");
}
async function readBuild(s) {
  if (s.startsWith("{")) return fromCharacter(JSON.parse(s));
  if (!s.startsWith("<") && s.includes("passive-skill-tree/"))
    return validate(readNinja(s));
  if (s.startsWith("http"))
    throw Error("Paste the exported PoB code, not a profile or sharing URL.");
  if (!s.startsWith("<")) {
    if (s.length > 2000000) throw Error("Input too large");
    let bytes = Uint8Array.from(
      atob(s.replaceAll("-", "+").replaceAll("_", "/")),
      (c) => c.charCodeAt(0),
    );
    s = new TextDecoder().decode(await codec(bytes, false));
  }
  let doc = new DOMParser().parseFromString(s, "application/xml");
  let index =
    Number(doc.querySelector("Tree")?.getAttribute("activeSpec") ?? 1);
  let sp = doc.querySelectorAll("Tree > Spec")[index - 1];
  if (doc.querySelector("parsererror") || !sp || !/^(?:\d+(?:,\d+)*,?)?$/.test(sp.getAttribute("nodes")) || sp.getAttribute("treeVersion") !== "1_0")
    throw Error(
      "Expected a PoB 2 tree for 1.0, a poe.ninja tree URL or an Atlas export.",
    );
  let asc = Object.keys(classIDs).find(
    (k) => classIDs[k][1] === sp.getAttribute("ascendancyInternalId"),
  );
  let cls = Object.keys(T.classes).find((c) => T.classes[c].includes(asc));
  if (!asc && !sp.getAttribute("ascendancyInternalId")) {
    asc = "";
    cls = Object.keys(T.classes).find(
      (k) => k === doc.querySelector("Build")?.getAttribute("className"),
    );
  }
  if (!cls)
    throw Error("Select an available ascendancy in PoB before importing.");
  let ids = [
    ...new Set(sp.getAttribute("nodes").split(",").filter(Boolean).map(Number)),
  ].filter((i) => N[i]?.k !== "start");
  return fromPoB(doc, { ...empty("PoB · " + (asc || cls), cls, asc), ids }, sp);
}
function exchange() {
  const hasShare = typeof AtlasCloudSync !== "undefined" && AtlasCloudSync.buildShareUrl;
  modal(
    "Export build",
    (hasShare
      ? '<div class="shareExportBox">' +
        '<h3>Instant Share Link <small>(zero backend · works forever)</small></h3>' +
        '<div class="shareExportRow">' +
        '<input id="shareLinkInput" type="text" readonly value="Generating share link…" aria-label="Shareable build URL" />' +
        btn("Share link", "shareCurrent", "", "gold") +
        "</div></div>"
      : "") +
      "<p>Use Atlas JSON for a complete backup, or copy the passive tree to Path of Building 2. The PoB template uses your imported level or defaults to 100 and excludes skills, equipment and custom attributes.</p>" +
      area("raw", JSON.stringify(B, null, 2)) +
      '<div class="actions">' +
      btn("Download JSON", "exportFile") +
      btn("Copy JSON", "copy", "raw") +
      '</div><h3>PoB 2 tree code</h3><textarea id="pob" readonly>Generating…</textarea>' +
      btn("Copy tree code", "copy", "pob", "gold") +
      input("poe.ninja tree URL · experimental", "ninja", ninjaLink()) +
      btn("Copy URL", "copy", "ninja"),
  );
  if (hasShare) {
    const shareEl = $("#shareLinkInput");
    AtlasCloudSync.buildShareUrl(B)
      .then((u) => {
        if (shareEl) shareEl.value = u;
      })
      .catch((err) => {
        if (shareEl) shareEl.value = err?.message || "Share link unavailable.";
      });
  }
  let el = $("#pob");
  pobCode()
    .then((s) => (el.value = s))
    .catch(() => (el.value = "Compression unsupported in this browser."));
}
function analyze() {
  const rows = B.ids
    .filter((i) => N[i].k === "big" || N[i].k === "key")
    .map((i) => {
      const path = route(i),
        n = N[i];
      let tail = i,
        leg = [i];
      while (leg.length < 100) {
        let parents = [...N[tail].e].filter(
          (j) => active.has(j) && !leg.includes(j),
        );
        if (
          parents.length !== 1 ||
          N[parents[0]].k !== "small" ||
          [...N[parents[0]].e].filter((j) => active.has(j) || roots.includes(j))
            .length !== 2
        )
          break;
        tail = parents[0];
        leg.push(tail);
      }
      let leaf = [...n.e].filter((j) => active.has(j)).length === 1;
      return { n, ids: leaf ? leg : [i], leaf, cost: path.length };
    })
    .filter((r) => r.leaf)
    .sort((a, b) => b.ids.length - a.ids.length);
  content(
    "Branch review",
    "Terminal notables ranked by points you could reclaim back to a junction or another notable. Check attributes and gear requirements before trimming. Changes can be undone on the tree.",
    "<div class=grid>" +
      rows
        .map(
          ({ n, ids }) =>
            "<div class=card><div class=row>" +
            icon(n) +
            "<div><small>" +
            ids.length +
            " points · " +
            (n.a ? "Ascendancy" : "Passive") +
            "</small><h3>" +
            esc(n.name) +
            "</h3></div></div><p>" +
            ids.map((i) => N[i].stats.map(esc).join("<br>")).join("<br>") +
            "</p>" +
            btn("Locate", "node", n.id) +
            btn("Preview cut", "node", ids.at(-1)) +
            "</div>",
        )
        .join("") +
      "</div>",
  );
}

function ninjaLink() {
  const num = (v) => {
    let a = [];
    do {
      let low = v & 127;
      v >>>= 7;
      a.push(low + (v ? 128 : 0));
    } while (v);
    return a;
  };
  const field = (tag, bytes) => [tag, ...num(bytes.length), ...bytes];
  const enc = (s) => Array.from(new TextEncoder().encode(s));
  const bytes = [
    ...field(26, enc(B.asc)),
    ...field(34, B.ids.flatMap(num)),
    ...field(50, enc("basic")),
    58,
    0,
    ...field(66, enc("PassiveTree-1.0")),
  ];
  let v = 0n,
    text = "";
  for (let b of bytes) v = v * 256n + BigInt(b);
  while (v) {
    text =
      "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"[
        Number(v % 58n)
      ] + text;
    v /= 58n;
  }
  return "https://poe.ninja/poe2/passive-skill-tree/" + text;
}
