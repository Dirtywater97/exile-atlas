// Compare item lines in isolation. Keep conditional and unmatched text for review.
const Shortlist = (() => {
  const limit = 6;
  const available = b => [...new Set([...Object.keys(b.gear),...slots])];
  const entries = b => (Array.isArray(b.shortlist) ? b.shortlist : [])
    .filter(c => c && ['slot','label','price','text'].every(k => typeof c[k] === 'string')
      && c.text.trim() && c.text.length <= 4500 && available(b).includes(c.slot)).slice(0,limit);
  function add(b, slot, text, label, price) {
    const rows = entries(b);
    text = text.trim();
    if (!available(b).includes(slot) || !text) return 'Choose an equipped slot and paste an item.';
    if (text.length > 4500) return 'Paste one item at a time (up to 4,500 characters).';
    if ([b.gear[slot] || "",...rows.filter(r=>r.slot===slot).map(r=>r.text)]
        .some(t=>t.trim()===text)) return 'Already equipped or saved in this slot.';
    if (rows.length >= limit) return 'Six items saved. Remove one to make space.';
    const name = text.split(/\r?\n/).find(l=>l.trim() && !/^(Item Class|Rarity|Unique ID):|^--/.test(l));
    b.shortlist = [...rows,{slot,text,label:(label.trim() || name || slot).slice(0,65),price:price.trim().slice(0,48)}];
    return '';
  }
  function stats(text) {
    const lines = AtlasAnalysis.norm(text).map(l=>l.replace(/\s+\((implicit|enchant|rune|crafted)\)$/i,''));
    const out = new Map();
    const put = (k,v) => out.set(k,(out.get(k)||0)+Number(v));
    for (const [key,v] of Object.entries(AtlasAnalysis.totals(lines))) {
      put(key+(/Life$|Mana$|Spirit$/i.test(key)?'':' (%)'),v);
    }
    for (const l of lines) {
      let m = l.match(/^([+\d.]+)% (more Spell Damage|increased Critical (?:Hit Chance|Damage Bonus) for Spells)$/i);
      if (m && Number.isFinite(+m[1])) put(m[2]+' (%)',m[1]);
      m = l.match(/^Gain (\d+(?:\.\d+)?)% of (Damage|Elemental Damage|Physical Damage) as Extra (Fire|Lightning|Cold|Chaos|Physical) Damage$/i);
      if (m) put(m[2]+' as extra '+m[3]+' (%)',m[1]);
      m = l.match(/^\+(\d+) to Level of (all(?: \w+){0,3} Skills)$/i);
      if (m) put('Levels · '+m[2],m[1]);
    }
    return out;
  }
  function matrix(texts) {
    const cols = texts.map(stats);
    return [...new Set(cols.flatMap(c=>[...c.keys()]))].map(key=>{
      const values = cols.map(c=>c.get(key)??0);
      return {key,values,deltas:values.map(v=>+(v-values[0]).toFixed(3))};
    });
  }
  function brief(b) {
    return entries(b).map(c=>{
      const changes = matrix([b.gear[c.slot] || "",c.text]).filter(r=>r.deltas[1])
        .map(r=>r.key+' '+(r.deltas[1]>0?'+':'')+r.deltas[1]);
      return ['Unequipped candidate',c.slot,c.label,c.price,changes.join(', ')||'Check raw lines',
        'Full text in build.shortlist'].filter(Boolean).join(' · ');
    }).join('\n');
  }
  return {available,entries,add,matrix,brief,limit};
})();
