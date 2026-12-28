const GearCompare = (() => {
  let slot;
  let rootEl = null;
  const q = (sel) => (rootEl && rootEl.isConnected && rootEl.querySelector(sel)) || $(sel);
  function table(items) {
    const rows = Shortlist.matrix(items.map(c=>c.text));
    if(!rows.length) return '<p>No numeric lines recognized. Inspect the raw items below.</p>';
    const th = items.map(c=>'<th scope="col">'+esc(c.label)+'<small>'+esc(c.price)+'</small></th>').join('');
    const body = rows.map(({key,values,deltas})=>{
      const cells = values.map((v,i)=>{
        const d = deltas[i];
        return '<td>'+Number(v.toFixed(3))+(d ? '<small class="'+(d>0?'rise':'fall')+'">'+(d>0?'+':'')+d+'</small>':'')+'</td>';
      }).join('');
      return '<tr><th scope="row">'+esc(key)+'</th>'+cells+'</tr>';
    }).join('');
    return '<div class="swapTable" tabindex="0" aria-label="Item comparison"><table><thead><tr><th>Item modifiers</th>'+th+'</tr></thead><tbody>'+body+'</tbody></table></div>';
  }
  function view(el) {
    rootEl = el;
    const slots = Shortlist.available(B);
    if(!slots.includes(slot)) slot=slots[0];
    const labels=db.listings.map((s,i)=>[i+1,s.price,s.currency,s.text.split('\n')[0]].join(' · '));
    el.innerHTML='<div class="adviceGrid">'+select('Equipped slot','cmpSlot',slots,slot)+
      select('Saved trade listing','cmpListing',['Paste manually',...labels],'Paste manually')+
      '</div><label>Paste one copied item from the game or trade'+area('candidate','')+'</label>'+
      '<div class="adviceGrid">'+input('Label (optional)','cmpLabel')+input('Price or note (optional)','cmpPrice')+'</div>'+
      '<div class="actions">'+btn('Save to shortlist','pinItem','','gold')+btn('Try paste in a copy','insightGear')+
      '</div><p role="status" id="cmpStatus"></p><div id="cmpOutput"></div>';
    q('#cmpSlot').onchange=()=>{slot=q('#cmpSlot').value;draw()};
    q('#cmpListing').onchange=e=>{
      const item=db.listings[e.target.selectedIndex-1];
      q('#candidate').value=item?.text||'';
      q('#cmpPrice').value=item?item.price+' '+item.currency:'';
      q('#cmpLabel').value='';
      draw();
    };
    q('#candidate').oninput=()=>{
      if(q('#cmpListing').selectedIndex){q('#cmpListing').selectedIndex=0;q('#cmpPrice').value=''}
      draw();
    };
    draw();
  }
  function renderEngineBanner(slotName, candidateText) {
    if (!candidateText || typeof AtlasEngine === "undefined" || !AtlasEngine.evaluateItemSwap) {
      return "";
    }
    const swap = AtlasEngine.evaluateItemSwap(B, slotName, candidateText, {
      source: "combined",
      set: typeof statsUI !== "undefined" ? statsUI.set : "I",
      includeConditional:
        typeof statsUI !== "undefined" ? !!statsUI.includeConditional : false,
      gemLevel: typeof statsUI !== "undefined" ? statsUI.gemLevel : null,
      useRefGear: false,
    });
    if (!swap) return "";
    const fmtInt = (v) => {
      if (v === Infinity) return "Immune";
      if (v === -Infinity) return "−Immune";
      const n = Math.round(Number(v) || 0);
      if (!n) return "0";
      return (n > 0 ? "+" : "−") + Math.abs(n).toLocaleString("en-US");
    };
    const fmtPct = (v) => {
      const n = Number(v) || 0;
      if (Math.abs(n) < 0.05) return "0%";
      return (n > 0 ? "+" : "") + Number(n.toFixed(1)) + "%";
    };
    const clsOf = (v) => (v === Infinity || v > 0.04 ? "pos" : v === -Infinity || v < -0.04 ? "neg" : "muted");

    const mh = swap.maxHitDelta || {};
    const mhItems = [
      ["Phys", mh.phys, "mh-phys"],
      ["Fire", mh.fire, "mh-fire"],
      ["Cold", mh.cold, "mh-cold"],
      ["Light", mh.lightning, "mh-lightning"],
      ["Chaos", mh.chaos, "mh-chaos"],
    ]
      .map(
        ([lbl, val, tcls]) =>
          `<span class="cmpMhItem ${tcls}"><em>${lbl}</em> <b class="${clsOf(val)}">${fmtInt(val)}</b></span>`,
      )
      .join("");

    const defChips = [];
    if (swap.lifeDelta) defChips.push(`<span class="${clsOf(swap.lifeDelta)}">${fmtInt(swap.lifeDelta)} Life</span>`);
    if (swap.esDelta) defChips.push(`<span class="${clsOf(swap.esDelta)}">${fmtInt(swap.esDelta)} ES</span>`);
    if (swap.armourDelta) defChips.push(`<span class="${clsOf(swap.armourDelta)}">${fmtInt(swap.armourDelta)} Armour</span>`);
    if (swap.evasionDelta) defChips.push(`<span class="${clsOf(swap.evasionDelta)}">${fmtInt(swap.evasionDelta)} Evasion</span>`);
    const rd = swap.resistDeltas || {};
    if (rd.fire) defChips.push(`<span class="${clsOf(rd.fire)}">${rd.fire > 0 ? "+" : ""}${rd.fire}% Fire</span>`);
    if (rd.cold) defChips.push(`<span class="${clsOf(rd.cold)}">${rd.cold > 0 ? "+" : ""}${rd.cold}% Cold</span>`);
    if (rd.lightning) defChips.push(`<span class="${clsOf(rd.lightning)}">${rd.lightning > 0 ? "+" : ""}${rd.lightning}% Light</span>`);
    if (rd.chaos) defChips.push(`<span class="${clsOf(rd.chaos)}">${rd.chaos > 0 ? "+" : ""}${rd.chaos}% Chaos</span>`);

    const unmodHtml =
      swap.unmodeled && swap.unmodeled.length
        ? `<div class="cmpUnmodLine">Unmodeled mod: ${esc(swap.unmodeled.map((u) => u.text).join(" · "))}</div>`
        : "";

    return (
      `<div class="cmpEngineBanner" aria-label="Unified engine swap comparison">` +
      `<div class="cmpEngineHead">` +
      `<small>ENGINE SWAP DIFF · ${esc(swap.slot)}</small>` +
      `<span class="cmpEngineSub">${swap.currentName ? `vs ${esc(swap.currentName)}` : "vs Empty slot"}</span>` +
      `</div>` +
      `<div class="cmpEnginePrimary">` +
      `<div class="cmpEngCell"><small>DPS Δ</small><b class="${clsOf(swap.dpsPct)}">${fmtPct(swap.dpsPct)}</b><em>(${fmtInt(swap.dpsDelta)})</em></div>` +
      `<div class="cmpEngCell"><small>EHP Δ</small><b class="${clsOf(swap.ehpPct)}">${fmtPct(swap.ehpPct)}</b><em>(${fmtInt(swap.ehpDelta)})</em></div>` +
      `</div>` +
      `<div class="cmpEngineRow"><small>MAX HIT Δ</small><div class="cmpMhRow">${mhItems}</div></div>` +
      (defChips.length
        ? `<div class="cmpEngineRow"><small>DEFENCES Δ</small><div class="cmpDefRow">${defChips.join('<span class="giDot" aria-hidden="true">·</span>')}</div></div>`
        : "") +
      unmodHtml +
      `</div>`
    );
  }
  function draw(message='') {
    const all=Shortlist.entries(B);
    const candEl = q('#candidate');
    const outEl = q('#cmpOutput');
    if (!candEl || !outEl) return;
    const raw=candEl.value.trim();
    const items=[{label:B.gear[slot]?'Equipped':'Empty slot',text:B.gear[slot] || '',price:slot}];
    if(raw) items.push({label:'Preview',text:raw,price:'Unsaved'});
    all.forEach((c,i)=>{if(c.slot===slot)items.push({...c,i})});
    if (q('#cmpStatus')) q('#cmpStatus').textContent=message;
    const engineBanner = raw ? renderEngineBanner(slot, raw) : "";
    const sideBySideHtml =
      raw && typeof renderItemCardBody === "function"
        ? `<div class="cmpSideBySide">` +
          `<div class="cmpSideCol"><small class="cmpSideHead">EQUIPPED · ${esc(slot)}</small>` +
          (items[0].text
            ? renderItemCardBody(items[0].text)
            : `<p class="mutedSmall">Empty slot</p>`) +
          `</div>` +
          `<div class="cmpSideCol"><small class="cmpSideHead">CANDIDATE PREVIEW</small>` +
          renderItemCardBody(raw) +
          `</div></div>`
        : "";
    outEl.innerHTML =
      engineBanner +
      sideBySideHtml +
      '<article><small>SHORTLIST · '+all.length+' / '+Shortlist.limit+' ACROSS ALL SLOTS</small>'+
      '<h3>'+esc(slot)+' · '+(items.length-1-(raw?1:0))+' saved</h3>'+
      '<p>Changes are relative to equipped gear. Zero means no matching line. Check conditional effects, requirements and slot compatibility below.</p>'+
      table(items)+'<p>Saved locally with this build. ✦ Agent → Agent &amp; Brief includes the shortlist.</p></article>'+
      items.map((c,j)=>{
        const d=AtlasAnalysis.delta(items[0].text,c.text);
        const group=(title,lines)=>lines.length?'<h4>'+title+'</h4><ul>'+lines.map(l=>'<li>'+esc(l)+'</li>').join('')+'</ul>':'';
        return '<article class="swapItem"><h3>'+esc(c.label)+'</h3><small>'+esc(c.price)+'</small>'+
          (c.i!=null?'<div class="actions">'+btn('Try in a copy','trialSaved',c.i)+btn('Remove','dropItem',c.i)+'</div>':'')+
          (j?'<details '+(c.i==null?'open':'')+'><summary>Review changed lines</summary>'+
          group('Stat changes',d.differences)+group('Removed or changed',d.lost)+group('Added or changed',d.added)+'</details>':'')+
          (c.text && typeof renderItemCardBody==='function'
            ? '<div class="cmpCardPreview">'+renderItemCardBody(c.text)+'</div><details><summary>Raw item text</summary><pre>'+esc(c.text)+'</pre></details>'
            : '<details><summary>Full item text</summary><pre>'+esc(c.text)+'</pre></details>')+
          '</article>';
      }).join('');
  }
  function pin(){
    const error=Shortlist.add(B,slot,q('#candidate').value,q('#cmpLabel').value,q('#cmpPrice').value);
    if(error){if (q('#cmpStatus')) q('#cmpStatus').textContent=error;return}
    persist();
    for(const id of ['candidate','cmpPrice','cmpLabel']) if (q('#'+id)) q('#'+id).value='';
    if (q('#cmpListing')) q('#cmpListing').selectedIndex=0;
    draw('Saved. Paste another item to compare.');
  }
  function drop(i){
    B.shortlist=Shortlist.entries(B).filter((c,n)=>n!==+i);
    persist();draw('Removed from shortlist.');
  }
  function copy(i) {
    const c=i==null?{slot,text:q('#candidate').value.trim(),label:slot}:Shortlist.entries(B)[+i];
    if(!c?.text){if (q('#cmpStatus')) q('#cmpStatus').textContent='Paste an item first.';return}
    const b=structuredClone(B);
    b.gear[c.slot]=c.text;
    b.name+=' · '+c.label+' trial';
    b.shortlist=Shortlist.entries(B).filter(x=>x.slot!==c.slot||x.text!==c.text);
    return b;
  }
  function setSlotAndCandidate(targetSlot, text, label = "") {
    const available = Shortlist.available(B);
    slot = available.includes(targetSlot) ? targetSlot : available[0];
    if (q("#cmpSlot")) q("#cmpSlot").value = slot;
    if (q("#candidate")) q("#candidate").value = text || "";
    if (q("#cmpLabel")) q("#cmpLabel").value = label || "";
    if (q("#cmpPrice")) q("#cmpPrice").value = "";
    if (q("#cmpListing")) q("#cmpListing").selectedIndex = 0;
    if (q("#cmpOutput")) draw();
  }
  return {view,pin,drop,copy,setSlotAndCandidate,renderEngineBanner};
})();
